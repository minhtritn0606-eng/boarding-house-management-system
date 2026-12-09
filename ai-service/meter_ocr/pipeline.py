"""
Pipeline 3 giai đoạn tự chủ (Self-hosted Computer Vision) đọc Số phòng & Chỉ số điện:
- Giai đoạn 1 (Object Detection - YOLOv8n ONNX):
    Khoanh vùng 2 lớp đối tượng độc lập:
      0: room_label    (Số phòng viết tay bằng bút lông hoặc nhãn dán)
      1: meter_reading (Dãy chữ số chỉ số điện phần nguyên, loại trừ ô đỏ 1/10)
- Giai đoạn 2 (Tiền xử lý OpenCV + PaddleOCR):
    Cắt ROI -> chuyển ảnh xám -> cân bằng tương phản cục bộ CLAHE (giảm bóng lóa mặt kính)
    -> nhận diện ký tự bằng PaddleOCR (Recognition).
- Giai đoạn 3 (Hậu xử lý & Kiểm tra nghiệp vụ):
    Chuẩn hóa Regex + sửa lỗi nhầm ký tự OCR (O->0, I/l->1, S->5, B->8)
    -> Khớp mờ (Fuzzy Matching - Levenshtein Distance) với danh sách phòng trong CSDL
    -> Kiểm tra tính hợp lệ (Sanity Check) so với chỉ số tháng trước.
"""
import base64
import io
import os
import re
from typing import Any, Dict, List, Optional, Tuple

# Tắt OneDNN/MKLDNN của PaddlePaddle trên Windows để tránh lỗi PIR ConvertPirAttribute2RuntimeAttribute
os.environ.setdefault("FLAGS_use_mkldnn", "0")
os.environ.setdefault("FLAGS_enable_mkldnn", "0")
os.environ.setdefault("PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK", "True")

import numpy as np

try:
    from PIL import Image
except ImportError:
    Image = None

try:
    import cv2
except ImportError:
    cv2 = None

try:
    import onnxruntime as ort
except ImportError:
    ort = None

try:
    from paddleocr import PaddleOCR
except ImportError:
    PaddleOCR = None


OCR_DIGIT_CONFUSION = str.maketrans(
    {
        "O": "0",
        "o": "0",
        "D": "0",
        "Q": "0",
        "I": "1",
        "l": "1",
        "|": "1",
        "Z": "2",
        "S": "5",
        "s": "5",
        "G": "6",
        "B": "8",
    }
)


def normalize_room_code(raw: str) -> str:
    """Chuẩn hóa mã phòng: bỏ tiền tố 'P.', 'Phòng', 'Room' và sửa lỗi nhầm chữ/số OCR."""
    text = str(raw or "").strip().upper()
    if not text:
        return ""
    text = re.sub(r"^(PHONG|PHÒNG|ROOM|P\.?)\s*", "", text)
    # Nếu chuỗi chứa ít nhất 1 chữ số, sửa các ký tự hay bị OCR đọc nhầm thành số (VD: 1O1 -> 101)
    if re.search(r"\d", text):
        text = text.translate(OCR_DIGIT_CONFUSION)
    text = re.sub(r"[^A-Z0-9]", "", text)
    return text


def clean_meter_reading(raw: str) -> Tuple[Optional[int], str]:
    """Chuẩn hóa chỉ số điện phần nguyên: sửa lỗi nhầm OCR, bỏ phần thập phân sau dấu chấm/phẩy."""
    text = str(raw or "").strip()
    if not text:
        return None, ""
    # Loại bỏ đơn vị kWh nếu bị dính vào vùng cắt
    text = re.sub(r"kwh", "", text, flags=re.IGNORECASE).strip()
    # Nếu có dấu thập phân (VD: 02198.2 hoặc 02198,2), chỉ giữ phần nguyên phía trước
    if "." in text or "," in text:
        text = re.split(r"[.,]", text)[0]
    mapped = text.translate(OCR_DIGIT_CONFUSION)
    digits = re.sub(r"[^0-9]", "", mapped)
    if not digits:
        return None, ""
    return int(digits), digits


def levenshtein_distance(a: str, b: str) -> int:
    if a == b:
        return 0
    if not a:
        return len(b)
    if not b:
        return len(a)
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        curr = [i]
        for j, cb in enumerate(b, 1):
            cost = 0 if ca == cb else 1
            curr.append(min(curr[-1] + 1, prev[j] + 1, prev[j - 1] + cost))
        prev = curr
    return prev[-1]


def _decode_base64_image(image_b64: str):
    if Image is None:
        raise RuntimeError("Thiếu thư viện Pillow (pip install pillow)")
    clean = str(image_b64 or "").strip()
    if "," in clean and clean.lower().startswith("data:image"):
        clean = clean.split(",", 1)[1]
    raw_bytes = base64.b64decode(clean)
    return Image.open(io.BytesIO(raw_bytes)).convert("RGB")


def _encode_crop_to_data_url(pil_img, max_width: int = 240) -> str:
    if pil_img is None:
        return ""
    w, h = pil_img.size
    if w > max_width and w > 0:
        ratio = max_width / float(w)
        pil_img = pil_img.resize((max_width, max(1, int(h * ratio))))
    buf = io.BytesIO()
    pil_img.save(buf, format="JPEG", quality=80)
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/jpeg;base64,{b64}"


def _letterbox(img_np: np.ndarray, target_size: int = 640) -> Tuple[np.ndarray, float, Tuple[int, int]]:
    h, w = img_np.shape[:2]
    scale = min(target_size / h, target_size / w)
    new_w, new_h = int(round(w * scale)), int(round(h * scale))
    pil_resized = Image.fromarray(img_np).resize((new_w, new_h))
    canvas = np.full((target_size, target_size, 3), 114, dtype=np.uint8)
    pad_x = (target_size - new_w) // 2
    pad_y = (target_size - new_h) // 2
    canvas[pad_y : pad_y + new_h, pad_x : pad_x + new_w] = np.asarray(pil_resized)
    return canvas, scale, (pad_x, pad_y)


def _nms(boxes: np.ndarray, scores: np.ndarray, iou_thresh: float = 0.45) -> List[int]:
    if len(boxes) == 0:
        return []
    x1, y1, x2, y2 = boxes[:, 0], boxes[:, 1], boxes[:, 2], boxes[:, 3]
    areas = np.maximum(0.0, x2 - x1) * np.maximum(0.0, y2 - y1)
    order = scores.argsort()[::-1]
    keep = []
    while order.size > 0:
        i = int(order[0])
        keep.append(i)
        if order.size == 1:
            break
        xx1 = np.maximum(x1[i], x1[order[1:]])
        yy1 = np.maximum(y1[i], y1[order[1:]])
        xx2 = np.minimum(x2[i], x2[order[1:]])
        yy2 = np.minimum(y2[i], y2[order[1:]])
        inter = np.maximum(0.0, xx2 - xx1) * np.maximum(0.0, yy2 - yy1)
        iou = inter / np.maximum(1e-6, areas[i] + areas[order[1:]] - inter)
        order = order[1:][iou <= iou_thresh]
    return keep


def _run_yolov8_onnx(
    session,
    pil_img,
    img_size: int = 640,
    conf_thresh: float = 0.30,
    iou_thresh: float = 0.45,
) -> List[Dict[str, Any]]:
    input_meta = session.get_inputs()[0]
    input_name = input_meta.name
    shape = getattr(input_meta, "shape", None)
    if shape and len(shape) == 4 and isinstance(shape[2], int) and shape[2] > 0:
        img_size = shape[2]

    img_np = np.asarray(pil_img)
    orig_h, orig_w = img_np.shape[:2]
    canvas, scale, (pad_x, pad_y) = _letterbox(img_np, img_size)

    blob = canvas.astype(np.float32) / 255.0
    blob = np.transpose(blob, (2, 0, 1))[None, ...]

    outputs = session.run(None, {input_name: blob})[0]
    preds = outputs[0]
    if preds.shape[0] < preds.shape[1]:
        preds = preds.T

    if preds.shape[1] < 5:
        return []

    xywh = preds[:, :4]
    class_scores = preds[:, 4:]
    class_ids = np.argmax(class_scores, axis=1)
    confs = class_scores[np.arange(len(preds)), class_ids]

    mask = confs >= conf_thresh
    if not np.any(mask):
        return []

    xywh = xywh[mask]
    confs = confs[mask]
    class_ids = class_ids[mask]

    cx, cy, bw, bh = xywh[:, 0], xywh[:, 1], xywh[:, 2], xywh[:, 3]
    x1 = np.clip((cx - bw / 2 - pad_x) / scale, 0, orig_w)
    y1 = np.clip((cy - bh / 2 - pad_y) / scale, 0, orig_h)
    x2 = np.clip((cx + bw / 2 - pad_x) / scale, 0, orig_w)
    y2 = np.clip((cy + bh / 2 - pad_y) / scale, 0, orig_h)
    boxes = np.stack([x1, y1, x2, y2], axis=1)

    keep = _nms(boxes, confs, iou_thresh)
    return [
        {
            "class_id": int(class_ids[idx]),
            "confidence": float(confs[idx]),
            "box": [int(v) for v in boxes[idx].tolist()],
            "x_center": float((boxes[idx][0] + boxes[idx][2]) / 2.0),
        }
        for idx in keep
    ]


def _crop_box(pil_img, box: List[int], pad_ratio: float = 0.06):
    w, h = pil_img.size
    x1, y1, x2, y2 = box
    pad_x = int((x2 - x1) * pad_ratio)
    pad_y = int((y2 - y1) * pad_ratio)
    return pil_img.crop(
        (max(0, x1 - pad_x), max(0, y1 - pad_y), min(w, x2 + pad_x), min(h, y2 + pad_y))
    )


def _pad_and_upscale(img_bgr: np.ndarray, target_h: int = 96, pad: int = 28) -> np.ndarray:
    h, w = img_bgr.shape[:2]
    if h > 0 and h < target_h:
        scale = target_h / float(h)
        img_bgr = cv2.resize(img_bgr, (max(1, int(w * scale)), target_h), interpolation=cv2.INTER_CUBIC)
    border_val = [245, 245, 245] if img_bgr.ndim == 3 else 245
    return cv2.copyMakeBorder(img_bgr, pad, pad, pad, pad, cv2.BORDER_CONSTANT, value=border_val)


def preprocess_roi_clahe(
    pil_crop,
    invert: bool = False,
    sharpen: bool = False,
    connect_segments: bool = False,
    binary: bool = False,
) -> np.ndarray:
    """
    Giai đoạn 2a: Tiền xử lý ROI bằng OpenCV
    - Phóng to chiều cao >= 96px giúp nét mảnh (số 1, số 7) rõ ràng
    - CLAHE giảm bóng lóa mặt kính
    - invert=True: đảo màu công tơ cơ nền đen chữ trắng -> chữ đen nền trắng
    - connect_segments=True: làm liền khe hở nhỏ giữa các thanh chữ số LCD 7-đoạn (EVN, GELEX)
    - Thêm viền trắng rộng (28px) để PaddleOCR không cắt mất chữ số đầu/cuối
    """
    rgb = np.asarray(pil_crop)
    if cv2 is None:
        return rgb[:, :, ::-1] if rgb.ndim == 3 else rgb

    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)

    h, w = gray.shape[:2]
    target_h = 96
    if h > 0 and h < target_h:
        scale = target_h / float(h)
        gray = cv2.resize(gray, (max(1, int(w * scale)), target_h), interpolation=cv2.INTER_CUBIC)

    clahe = cv2.createCLAHE(clipLimit=2.8, tileGridSize=(8, 8))
    enhanced = clahe.apply(gray)

    if invert:
        enhanced = 255 - enhanced

    if sharpen:
        blur = cv2.GaussianBlur(enhanced, (0, 0), 1.1)
        enhanced = cv2.addWeighted(enhanced, 1.65, blur, -0.65, 0)

    if binary:
        _, enhanced = cv2.threshold(enhanced, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
        # Đảm bảo chữ màu tối trên nền sáng
        if float(np.mean(enhanced)) < 127.0:
            enhanced = 255 - enhanced

    if connect_segments:
        # Làm dày nhẹ nét chữ tối (erode trên nền trắng) để nối liền các khe hở giữa 7 đoạn LCD
        kernel = np.ones((3, 3), np.uint8)
        enhanced = cv2.erode(enhanced, kernel, iterations=1)

    pad = 28
    border_val = int(np.percentile(enhanced, 92)) if enhanced.size else 245
    enhanced = cv2.copyMakeBorder(
        enhanced, pad, pad, pad, pad, cv2.BORDER_CONSTANT, value=max(210, border_val)
    )

    return cv2.cvtColor(enhanced, cv2.COLOR_GRAY2BGR)


def build_ocr_variants(pil_crop, is_meter_reading: bool = False) -> List[np.ndarray]:
    """Sinh các biến thể tiền xử lý OpenCV tối ưu cho LCD 7-đoạn, công tơ cơ nền đen và chữ viết tay."""
    rgb = np.asarray(pil_crop)
    if cv2 is None:
        return [rgb[:, :, ::-1] if rgb.ndim == 3 else rgb]

    mean_luma = float(np.mean(rgb)) if rgb.size else 128.0
    is_dark_bg = mean_luma < 122.0
    raw_bgr_padded = _pad_and_upscale(cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR), target_h=96, pad=28)

    variants: List[np.ndarray] = []
    if is_meter_reading and is_dark_bg:
        # Công tơ cơ nền đen chữ trắng (EMIC CV140)
        variants.append(preprocess_roi_clahe(pil_crop, invert=True, sharpen=True))
        variants.append(preprocess_roi_clahe(pil_crop, invert=True, binary=True, connect_segments=True))
        variants.append(raw_bgr_padded)
    elif is_meter_reading:
        # Công tơ điện tử LCD 7-đoạn (EVN DTZ15D, GELEX CE-38)
        variants.append(preprocess_roi_clahe(pil_crop, connect_segments=True, sharpen=True))
        variants.append(preprocess_roi_clahe(pil_crop, binary=True, connect_segments=True))
        variants.append(raw_bgr_padded)
    else:
        # Nhãn số phòng viết tay
        variants.append(raw_bgr_padded)
        variants.append(preprocess_roi_clahe(pil_crop, sharpen=True))

    return variants


class BatchMeterOcrPipeline:
    """Pipeline 2 giai đoạn: YOLOv8n ONNX (Region) + OpenCV CLAHE + PaddleOCR (Recognition)."""

    def __init__(self, models_dir: str):
        self.models_dir = models_dir
        self.region_model_path = os.path.join(models_dir, "meter_region.onnx")
        self.region_session = None
        self.ocr_engine = None
        self._load_models()

    def _load_models(self):
        if ort is not None and os.path.exists(self.region_model_path):
            try:
                self.region_session = ort.InferenceSession(
                    self.region_model_path, providers=["CPUExecutionProvider"]
                )
            except Exception as err:
                print(f"[MeterOCR] Lỗi tải meter_region.onnx: {err}")

        if PaddleOCR is not None:
            for kwargs in (
                {"lang": "en", "enable_mkldnn": False, "device": "cpu"},
                {"lang": "en", "enable_mkldnn": False},
                {"use_angle_cls": False, "lang": "en", "enable_mkldnn": False, "show_log": False},
                {"lang": "en"},
            ):
                try:
                    self.ocr_engine = PaddleOCR(**kwargs)
                    break
                except Exception as err:
                    print(f"[MeterOCR] Thử khởi tạo PaddleOCR({kwargs}) thất bại: {err}")

    @property
    def is_ready(self) -> bool:
        return self.region_session is not None and self.ocr_engine is not None

    def _run_paddle_on_bgr(self, bgr_img: np.ndarray) -> Tuple[str, float]:
        if self.ocr_engine is None:
            return "", 0.0
        try:
            res = self.ocr_engine.ocr(bgr_img, det=False, rec=True, cls=False)
            texts, scores = [], []
            if isinstance(res, list):
                for line in res:
                    if not line:
                        continue
                    items = line if isinstance(line, list) else [line]
                    for item in items:
                        if isinstance(item, (list, tuple)) and len(item) == 2 and isinstance(item[0], str):
                            texts.append(item[0])
                            scores.append(float(item[1]))
            if texts:
                return "".join(texts), round(sum(scores) / len(scores), 3)
        except Exception:
            pass

        try:
            res = self.ocr_engine.ocr(bgr_img)
            texts, scores = [], []
            if isinstance(res, list):
                for entry in res:
                    if isinstance(entry, dict):
                        for t, s in zip(entry.get("rec_texts", []), entry.get("rec_scores", [])):
                            texts.append(str(t))
                            scores.append(float(s))
                    elif isinstance(entry, list):
                        for item in entry:
                            if isinstance(item, (list, tuple)) and len(item) >= 2 and isinstance(item[1], (list, tuple)):
                                texts.append(str(item[1][0]))
                                scores.append(float(item[1][1]))
            if texts:
                return "".join(texts), round(sum(scores) / len(scores), 3)
        except Exception as err:
            print(f"[PaddleOCR] Lỗi suy luận ROI: {err}")
        return "", 0.0

    def _recognize_crop_with_paddle(self, pil_crop, is_meter_reading: bool = False) -> Tuple[str, float]:
        if self.ocr_engine is None:
            return "", 0.0

        variants = build_ocr_variants(pil_crop, is_meter_reading=is_meter_reading)
        best_text, best_score, best_digits_len = "", 0.0, -1

        for bgr_img in variants:
            raw_text, conf = self._run_paddle_on_bgr(bgr_img)
            if not raw_text:
                continue
            if is_meter_reading:
                val, digits = clean_meter_reading(raw_text)
                if val is not None:
                    # Ưu tiên biến thể đọc được nhiều chữ số nhất (VD: 5 số thay vì 2 số) và độ tin cậy cao
                    if len(digits) > best_digits_len or (len(digits) == best_digits_len and conf > best_score):
                        best_text, best_score, best_digits_len = raw_text, conf, len(digits)
                    if len(digits) >= 4 and conf >= 0.72:
                        break
            else:
                norm = normalize_room_code(raw_text)
                if norm:
                    if len(norm) > best_digits_len or (len(norm) == best_digits_len and conf > best_score):
                        best_text, best_score, best_digits_len = raw_text, conf, len(norm)
                    if len(norm) >= 2 and conf >= 0.72:
                        break

        return best_text, best_score

    def read_single_image(self, image_b64: str) -> Dict[str, Any]:
        if Image is None:
            return {
                "detectedRoomCode": "",
                "roomConfidence": 0.0,
                "detectedReading": None,
                "readingRaw": "",
                "readingConfidence": 0.0,
                "roomCrop": "",
                "meterCrop": "",
                "warning": "Thiếu thư viện Pillow trên ai-service.",
            }

        try:
            pil_img = _decode_base64_image(image_b64)
        except Exception as err:
            return {
                "detectedRoomCode": "",
                "roomConfidence": 0.0,
                "detectedReading": None,
                "readingRaw": "",
                "readingConfidence": 0.0,
                "roomCrop": "",
                "meterCrop": "",
                "warning": f"Ảnh không hợp lệ: {err}",
            }

        if self.region_session is None:
            return {
                "detectedRoomCode": "",
                "roomConfidence": 0.0,
                "detectedReading": None,
                "readingRaw": "",
                "readingConfidence": 0.0,
                "roomCrop": "",
                "meterCrop": "",
                "warning": "Chưa có file trọng số YOLOv8n (models/meter_region.onnx). Vui lòng chạy train_region.py.",
            }

        if self.ocr_engine is None:
            return {
                "detectedRoomCode": "",
                "roomConfidence": 0.0,
                "detectedReading": None,
                "readingRaw": "",
                "readingConfidence": 0.0,
                "roomCrop": "",
                "meterCrop": "",
                "warning": "Chưa cài đặt PaddleOCR (pip install paddlepaddle paddleocr).",
            }

        # Giai đoạn 1: YOLOv8n khoanh vùng theo data.yaml (0: meter_reading, 1: room_label)
        regions = _run_yolov8_onnx(self.region_session, pil_img, conf_thresh=0.25)
        meter_boxes = [r for r in regions if r["class_id"] == 0]
        room_boxes = [r for r in regions if r["class_id"] == 1]

        # Nếu ảnh tối/mờ khiến YOLOv8n chưa thấy vùng meter_reading, chạy thêm 1 lượt trên ảnh đã tăng tương phản CLAHE
        if not meter_boxes and cv2 is not None:
            rgb_np = np.asarray(pil_img)
            lab = cv2.cvtColor(rgb_np, cv2.COLOR_RGB2LAB)
            l_ch, a_ch, b_ch = cv2.split(lab)
            l_eq = cv2.createCLAHE(clipLimit=3.0, tileGridSize=(8, 8)).apply(l_ch)
            enhanced_pil = Image.fromarray(cv2.cvtColor(cv2.merge((l_eq, a_ch, b_ch)), cv2.COLOR_LAB2RGB))
            alt_regions = _run_yolov8_onnx(self.region_session, enhanced_pil, conf_thresh=0.15)
            meter_boxes = [r for r in alt_regions if r["class_id"] == 0]
            if not room_boxes:
                room_boxes = [r for r in alt_regions if r["class_id"] == 1]

        room_code = ""
        room_conf = 0.0
        room_crop_url = ""
        if room_boxes:
            best_room = max(room_boxes, key=lambda r: r["confidence"])
            crop = _crop_box(pil_img, best_room["box"])
            room_crop_url = _encode_crop_to_data_url(crop, max_width=200)
            raw_room, room_conf = self._recognize_crop_with_paddle(crop, is_meter_reading=False)
            room_code = normalize_room_code(raw_room)

        detected_reading = None
        reading_raw = ""
        reading_conf = 0.0
        meter_crop_url = ""
        if meter_boxes:
            best_meter = max(meter_boxes, key=lambda r: r["confidence"])
            crop = _crop_box(pil_img, best_meter["box"])
            meter_crop_url = _encode_crop_to_data_url(crop, max_width=260)
            raw_reading, reading_conf = self._recognize_crop_with_paddle(crop, is_meter_reading=True)
            detected_reading, reading_raw = clean_meter_reading(raw_reading)

        return {
            "detectedRoomCode": room_code,
            "roomConfidence": room_conf,
            "detectedReading": detected_reading,
            "readingRaw": reading_raw,
            "readingConfidence": reading_conf,
            "roomCrop": room_crop_url,
            "meterCrop": meter_crop_url,
            "warning": None,
        }


def match_batch_to_rooms(
    ocr_results: List[Dict[str, Any]],
    rooms: List[Dict[str, Any]],
) -> List[Dict[str, Any]]:
    """
    Giai đoạn 3: Khớp mờ (Fuzzy Matching - Levenshtein <= 1) & Kiểm tra nghiệp vụ (Sanity Check)
    """
    normalized_rooms = [
        {
            "id": r.get("id"),
            "roomNumber": str(r.get("roomNumber") or r.get("room_number") or ""),
            "normCode": normalize_room_code(r.get("roomNumber") or r.get("room_number") or ""),
            "oldElectric": float(r.get("oldElectric") or 0),
        }
        for r in (rooms or [])
    ]

    used_room_ids = set()
    matched_output = []

    for idx, item in enumerate(ocr_results):
        detected_code = normalize_room_code(item.get("detectedRoomCode") or "")
        reading = item.get("detectedReading")
        warnings = []
        if item.get("warning"):
            warnings.append(item["warning"])

        matched_room = None
        match_type = "none"

        if detected_code:
            for r in normalized_rooms:
                if r["normCode"] == detected_code:
                    matched_room = r
                    match_type = "exact"
                    break

            if matched_room is None and len(detected_code) >= 2:
                candidates = []
                for r in normalized_rooms:
                    if not r["normCode"] or r["id"] in used_room_ids:
                        continue
                    dist = levenshtein_distance(detected_code, r["normCode"])
                    if dist <= 1:
                        candidates.append((dist, r))
                if candidates:
                    candidates.sort(key=lambda x: x[0])
                    matched_room = candidates[0][1]
                    match_type = "fuzzy"
                    warnings.append(
                        f"Khớp mờ từ '{detected_code}' sang phòng {matched_room['roomNumber']} — vui lòng kiểm tra lại."
                    )

        if matched_room:
            if matched_room["id"] in used_room_ids:
                warnings.append(f"Phòng {matched_room['roomNumber']} bị trùng trong đợt quét.")
            used_room_ids.add(matched_room["id"])

            old_e = matched_room["oldElectric"]
            if reading is not None:
                # Tự sửa trường hợp đồng hồ điện tử có 1 chữ số thập phân (VD: 02198.2 bị đọc thiếu dấu chấm thành 21982)
                if old_e > 0 and (reading - old_e) > 1000:
                    trimmed = reading // 10
                    if old_e <= trimmed <= old_e + 1000:
                        reading = trimmed
                        warnings.append(
                            f"Đã tự lược chữ số thập phân cuối ({item.get('detectedReading')} -> {trimmed}) theo chỉ số cũ."
                        )

                if reading < old_e:
                    warnings.append(f"Chỉ số mới ({reading}) nhỏ hơn chỉ số cũ ({int(old_e)}).")
                elif (reading - old_e) > 1000:
                    warnings.append(f"Tiêu thụ tăng cao bất thường (+{int(reading - old_e)} kWh).")
            else:
                warnings.append("Chưa đọc được chỉ số công tơ điện.")
        else:
            if not warnings:
                warnings.append("Chưa nhận diện được số phòng khớp với danh sách nhà trọ.")

        if item.get("readingConfidence", 0) > 0 and item["readingConfidence"] < 0.7:
            warnings.append("Độ tin cậy OCR chưa cao (< 70%).")

        status = "matched"
        if not matched_room or reading is None:
            status = "needs_review"
        elif warnings:
            status = "warning"

        matched_output.append(
            {
                "index": idx,
                "matchedRoomId": matched_room["id"] if matched_room else None,
                "matchedRoomNumber": matched_room["roomNumber"] if matched_room else "",
                "oldElectric": int(matched_room["oldElectric"]) if matched_room else 0,
                "matchType": match_type,
                "detectedRoomCode": detected_code,
                "roomConfidence": item.get("roomConfidence", 0.0),
                "detectedReading": reading,
                "readingRaw": item.get("readingRaw", ""),
                "readingConfidence": item.get("readingConfidence", 0.0),
                "roomCrop": item.get("roomCrop", ""),
                "meterCrop": item.get("meterCrop", ""),
                "status": status,
                "warnings": warnings,
            }
        )

    return matched_output
