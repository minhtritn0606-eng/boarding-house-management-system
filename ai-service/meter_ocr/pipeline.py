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
from collections.abc import Mapping
import io
import json
import os
import re
import threading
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

try:
    from paddleocr import TextRecognition
except ImportError:
    TextRecognition = None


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


def _pad_and_upscale(
    img_bgr: np.ndarray,
    target_h: int = 96,
    pad: int = 28,
    pad_y: Optional[int] = None,
    replicate_border: bool = False,
) -> np.ndarray:
    h, w = img_bgr.shape[:2]
    if h > 0 and h < target_h:
        scale = target_h / float(h)
        img_bgr = cv2.resize(img_bgr, (max(1, int(w * scale)), target_h), interpolation=cv2.INTER_CUBIC)
    py = pad if pad_y is None else pad_y
    if replicate_border:
        return cv2.copyMakeBorder(img_bgr, py, py, pad, pad, cv2.BORDER_REPLICATE)
    border_val = [245, 245, 245] if img_bgr.ndim == 3 else 245
    return cv2.copyMakeBorder(img_bgr, py, py, pad, pad, cv2.BORDER_CONSTANT, value=border_val)


def deskew_roi(pil_crop):
    """
    Cải tiến Nhóm A (2): Tự động ước lượng góc nghiêng ROI bằng HoughLinesP và xoay thẳng về 0°.
    Giúp hạn chế lỗi OCR nhầm số (1 <-> 7) hoặc mất chữ số cuối khi chụp công tơ ở góc xéo.
    """
    if cv2 is None or pil_crop is None:
        return pil_crop, 0.0
    rgb = np.asarray(pil_crop)
    if rgb.ndim < 2:
        return pil_crop, 0.0
    h, w = rgb.shape[:2]
    if w < 36 or h < 16:
        return pil_crop, 0.0

    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY) if rgb.ndim == 3 else rgb
    edges = cv2.Canny(gray, 50, 150)
    lines = cv2.HoughLinesP(
        edges,
        rho=1,
        theta=np.pi / 180.0,
        threshold=24,
        minLineLength=max(16, int(w * 0.25)),
        maxLineGap=8,
    )
    if lines is None or len(lines) == 0:
        return pil_crop, 0.0

    angles: List[float] = []
    weights: List[float] = []
    for line in lines:
        x1, y1, x2, y2 = line[0]
        dx = float(x2 - x1)
        dy = float(y2 - y1)
        length = float(np.hypot(dx, dy))
        if length < 12.0 or abs(dx) < 1e-3:
            continue
        angle = float(np.degrees(np.arctan2(dy, dx)))
        if -22.0 <= angle <= 22.0:
            angles.append(angle)
            weights.append(length)

    if not angles:
        return pil_crop, 0.0

    # Trung vị có trọng số theo độ dài đoạn thẳng để chống nhiễu nét chữ
    order = np.argsort(angles)
    sorted_angles = np.array(angles)[order]
    sorted_weights = np.array(weights)[order]
    cum_w = np.cumsum(sorted_weights)
    median_idx = int(np.searchsorted(cum_w, cum_w[-1] * 0.5))
    skew_angle = float(sorted_angles[min(median_idx, len(sorted_angles) - 1)])

    if abs(skew_angle) < 1.5 or abs(skew_angle) > 20.0:
        return pil_crop, 0.0

    center = (w / 2.0, h / 2.0)
    rot_mat = cv2.getRotationMatrix2D(center, skew_angle, 1.0)
    rotated = cv2.warpAffine(
        rgb,
        rot_mat,
        (w, h),
        flags=cv2.INTER_CUBIC,
        borderMode=cv2.BORDER_REPLICATE,
    )
    return Image.fromarray(rotated), round(skew_angle, 2)


def strip_red_decimal_tail(pil_crop):
    """
    Cải tiến Nhóm A (1): Phát hiện và cắt bỏ ô chữ số hàng thập phân màu đỏ (1/10 kWh)
    ở mép phải (~28% bề rộng) trên công tơ cơ bằng phân đoạn màu HSV.
    """
    if cv2 is None or pil_crop is None:
        return pil_crop, False
    rgb = np.asarray(pil_crop)
    if rgb.ndim != 3:
        return pil_crop, False
    h, w = rgb.shape[:2]
    if w < 45 or h < 14:
        return pil_crop, False

    hsv = cv2.cvtColor(rgb, cv2.COLOR_RGB2HSV)
    # Dải đỏ trong không gian HSV OpenCV (H: 0..179): [0..12] và [166..179]
    mask1 = cv2.inRange(hsv, np.array([0, 75, 45]), np.array([12, 255, 255]))
    mask2 = cv2.inRange(hsv, np.array([166, 75, 45]), np.array([179, 255, 255]))
    red_mask = cv2.bitwise_or(mask1, mask2)

    # Khử nhiễu chấm đỏ nhỏ rải rác
    kernel = np.ones((2, 2), np.uint8)
    red_mask = cv2.morphologyEx(red_mask, cv2.MORPH_OPEN, kernel)

    tail_start = int(w * 0.68)
    tail_mask = red_mask[:, tail_start:]
    tail_red_ratio = float(np.count_nonzero(tail_mask)) / float(max(1, tail_mask.size))
    if tail_red_ratio < 0.045:
        return pil_crop, False

    col_ratios = (red_mask > 0).mean(axis=0)
    # Tìm cột đầu tiên ở vùng đuôi bên phải có mật độ màu đỏ rõ rệt (khung/chữ số đỏ)
    cut_x = None
    min_run = max(2, int(w * 0.02))
    run = 0
    for x in range(tail_start, w):
        if col_ratios[x] >= 0.12:
            run += 1
            if run >= min_run:
                cut_x = x - min_run + 1
                break
        else:
            run = 0

    if cut_x is not None and cut_x >= int(w * 0.60):
        safe_x = max(int(w * 0.58), cut_x - 2)
        return pil_crop.crop((0, 0, safe_x, h)), True

    return pil_crop, False


def preprocess_roi_clahe(
    pil_crop,
    invert: bool = False,
    sharpen: bool = False,
    connect_segments: bool = False,
    binary: bool = False,
    pad_x: int = 28,
    pad_y: int = 28,
) -> np.ndarray:
    """
    Giai đoạn 2a: Tiền xử lý ROI bằng OpenCV
    - Phóng to chiều cao >= 96px giúp nét mảnh (số 1, số 7) rõ ràng
    - CLAHE giảm bóng lóa mặt kính
    - invert=True: đảo màu công tơ cơ nền đen chữ trắng -> chữ đen nền trắng
    - connect_segments=True: làm liền khe hở nhỏ giữa các thanh chữ số LCD 7-đoạn (EVN, GELEX)
    - Thêm viền trắng (gọn cho TextRecognition rec-only hoặc rộng 28px cho detector) để không cắt mất số đầu/cuối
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

    border_val = int(np.percentile(enhanced, 92)) if enhanced.size else 245
    enhanced = cv2.copyMakeBorder(
        enhanced, pad_y, pad_y, pad_x, pad_x, cv2.BORDER_CONSTANT, value=max(210, border_val)
    )

    return cv2.cvtColor(enhanced, cv2.COLOR_GRAY2BGR)


def build_ocr_variants(pil_crop, is_meter_reading: bool = False, rec_only: bool = False) -> List[np.ndarray]:
    """Sinh các biến thể tiền xử lý OpenCV tối ưu cho LCD 7-đoạn, công tơ cơ nền đen và chữ viết tay."""
    rgb = np.asarray(pil_crop)
    if cv2 is None:
        return [rgb[:, :, ::-1] if rgb.ndim == 3 else rgb]

    mean_luma = float(np.mean(rgb)) if rgb.size else 128.0
    is_dark_bg = mean_luma < 122.0
    pad_x = 12 if rec_only else 28
    pad_y = 6 if rec_only else 28
    raw_bgr_padded = _pad_and_upscale(
        cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR),
        target_h=96,
        pad=pad_x,
        pad_y=pad_y,
        replicate_border=rec_only,
    )

    variants: List[np.ndarray] = []
    if is_meter_reading and is_dark_bg:
        # Công tơ cơ nền đen chữ trắng (EMIC CV140)
        variants.append(preprocess_roi_clahe(pil_crop, invert=True, sharpen=True, pad_x=pad_x, pad_y=pad_y))
        variants.append(
            preprocess_roi_clahe(pil_crop, invert=True, binary=True, connect_segments=True, pad_x=pad_x, pad_y=pad_y)
        )
        variants.append(raw_bgr_padded)
    elif is_meter_reading:
        # Công tơ điện tử LCD 7-đoạn (EVN DTZ15D, GELEX CE-38)
        variants.append(preprocess_roi_clahe(pil_crop, connect_segments=True, sharpen=True, pad_x=pad_x, pad_y=pad_y))
        variants.append(preprocess_roi_clahe(pil_crop, binary=True, connect_segments=True, pad_x=pad_x, pad_y=pad_y))
        variants.append(raw_bgr_padded)
    else:
        # Nhãn số phòng viết tay
        variants.append(raw_bgr_padded)
        variants.append(preprocess_roi_clahe(pil_crop, sharpen=True, pad_x=pad_x, pad_y=pad_y))

    return variants


def pad_roi_for_digits(pil_crop, pad_ratio: float = 0.25):
    """Đệm viền nhẹ xung quanh ảnh ROI bằng BORDER_REPLICATE giúp YOLOv8n-Digit không bị mất chữ số sát mép."""
    if pil_crop is None or pad_ratio <= 0 or cv2 is None or Image is None:
        return pil_crop
    arr = np.asarray(pil_crop)
    if arr.size == 0:
        return pil_crop
    h, w = arr.shape[:2]
    py = max(8, int(round(h * pad_ratio)))
    px = max(8, int(round(w * pad_ratio)))
    padded = cv2.copyMakeBorder(arr, py, py, px, px, cv2.BORDER_REPLICATE)
    return Image.fromarray(padded)


def classify_meter_type(pil_crop, red_stripped: bool = False) -> Tuple[str, float]:
    """
    Phân loại nhanh loại công tơ từ ROI đã cắt để Định tuyến Lai Thích nghi (Adaptive Dual-Engine Routing):
    - 'mechanical_roller': Công tơ cơ con lăn (có khung đỏ thập phân hoặc nền đen tối mean_luma < 95)
    - 'electronic_lcd'   : Công tơ điện tử màn hình LCD 7-đoạn (nền sáng mean_luma >= 95, không khung đỏ)
    """
    if pil_crop is None:
        return "unknown", 0.0
    rgb = np.asarray(pil_crop)
    mean_luma = float(np.mean(rgb)) if rgb.size else 128.0
    if red_stripped or mean_luma < 95.0:
        return "mechanical_roller", round(mean_luma, 1)
    return "electronic_lcd", round(mean_luma, 1)


def _create_ort_session(model_path: str):
    if ort is None or not os.path.exists(model_path):
        return None
    sess_opts = None
    if hasattr(ort, "SessionOptions"):
        try:
            sess_opts = ort.SessionOptions()
            raw_threads = os.environ.get("ONNX_INTRA_THREADS", "").strip()
            if raw_threads.isdigit() and int(raw_threads) >= 1:
                intra = int(raw_threads)
            else:
                intra = max(1, min(4, (os.cpu_count() or 4) // 2))
            sess_opts.intra_op_num_threads = intra
            sess_opts.inter_op_num_threads = 1
        except Exception:
            sess_opts = None
    if sess_opts is not None:
        return ort.InferenceSession(model_path, sess_options=sess_opts, providers=["CPUExecutionProvider"])
    return ort.InferenceSession(model_path, providers=["CPUExecutionProvider"])


def _extract_paddle_texts_scores(res: Any) -> Tuple[List[str], List[float]]:
    """Trích xuất (texts, scores) thống nhất cho TextRecognition (v3), PaddleOCR.predict (v3) và PaddleOCR.ocr (v2)."""
    texts: List[str] = []
    scores: List[float] = []

    def _visit(node: Any):
        if node is None:
            return
        if isinstance(node, Mapping):
            if "rec_text" in node:
                ts = str(node.get("rec_text") or "").strip()
                if ts:
                    texts.append(ts)
                    scores.append(float(node.get("rec_score") or 0.0))
                return
            if "rec_texts" in node:
                rec_texts = node.get("rec_texts") or []
                rec_scores = node.get("rec_scores") or []
                for idx, t in enumerate(rec_texts):
                    ts = str(t or "").strip()
                    if ts:
                        texts.append(ts)
                        sc = float(rec_scores[idx]) if idx < len(rec_scores) else 0.0
                        scores.append(sc)
                return
            nested = node.get("res")
            if isinstance(nested, Mapping):
                _visit(nested)
            return

        if hasattr(node, "json"):
            jdata = getattr(node, "json", None)
            if isinstance(jdata, Mapping):
                _visit(jdata)
                return

        if isinstance(node, (list, tuple)):
            # PaddleOCR v2 (det=False): (text, score)
            if len(node) == 2 and isinstance(node[0], str) and isinstance(node[1], (int, float)):
                ts = node[0].strip()
                if ts:
                    texts.append(ts)
                    scores.append(float(node[1]))
                return
            # PaddleOCR v2 (det=True): [box, (text, score)]
            if (
                len(node) >= 2
                and isinstance(node[1], (list, tuple))
                and len(node[1]) == 2
                and isinstance(node[1][0], str)
                and isinstance(node[1][1], (int, float))
            ):
                ts = node[1][0].strip()
                if ts:
                    texts.append(ts)
                    scores.append(float(node[1][1]))
                return
            for child in node:
                _visit(child)
            return

        if hasattr(node, "__iter__") and not isinstance(node, (str, bytes)):
            for child in node:
                _visit(child)

    _visit(res)
    return texts, scores


class BatchMeterOcrPipeline:
    """
    Pipeline Computer Vision tự chủ với Định tuyến Lai Thích nghi (Adaptive Dual-Engine Routing):
    - Stage 1: YOLOv8n ONNX (meter_region.onnx) khoanh vùng meter_reading & room_label
    - Stage 2 (Đọc số điện thích nghi):
        + Công tơ ĐIỆN TỬ LCD 7-đoạn (nền sáng): Ưu tiên YOLOv8n-Digit ONNX (+ padding viền 25%, ~17ms/ảnh)
        + Công tơ CƠ CON LĂN (nền đen/ô đỏ)    : Ưu tiên OpenCV (Deskew + HSV + Invert + CLAHE) + PaddleOCR TextRecognition (rec-only)
        + Luôn kết hợp ứng viên chéo giữa 2 động cơ để bầu chọn với chỉ số điện tháng cũ (oldElectric)
    - Stage 2 (Nhãn số phòng viết tay): OpenCV Deskew + PaddleOCR TextRecognition (rec-only)
    """

    def __init__(self, models_dir: str):
        self.models_dir = models_dir
        self.region_model_path = os.path.join(models_dir, "meter_region.onnx")
        self.digit_model_path = os.path.join(models_dir, "meter_digits.onnx")
        self.digit_classes_path = os.path.join(models_dir, "meter_digits_classes.json")
        self.region_session = None
        self.digit_session = None
        self.digit_classes: List[str] = [str(i) for i in range(10)]
        self.ocr_engine = None
        self.ocr_mode: str = "none"
        # PaddlePaddle predictor không an toàn đa luồng trên cùng instance; khóa lại khi chạy ThreadPoolExecutor
        self._paddle_lock = threading.Lock()
        self._load_models()

    def _load_models(self):
        if ort is not None and os.path.exists(self.region_model_path):
            try:
                self.region_session = _create_ort_session(self.region_model_path)
            except Exception as err:
                print(f"[MeterOCR] Lỗi tải meter_region.onnx: {err}")

        if ort is not None and os.path.exists(self.digit_model_path):
            try:
                self.digit_session = _create_ort_session(self.digit_model_path)
                if os.path.exists(self.digit_classes_path):
                    with open(self.digit_classes_path, "r", encoding="utf-8") as f:
                        loaded = json.load(f)
                        if isinstance(loaded, list) and len(loaded) >= 10:
                            self.digit_classes = [str(x).strip() for x in loaded]
                print(f"[MeterOCR] Đã nạp Stage 2 YOLOv8n-Digit ONNX ({len(self.digit_classes)} lớp).")
            except Exception as err:
                print(f"[MeterOCR] Lỗi tải meter_digits.onnx: {err}")

        paddle_mode = os.environ.get("PADDLE_OCR_MODE", "rec_only").strip().lower()
        rec_model_name = os.environ.get("PADDLE_REC_MODEL_NAME", "").strip()
        raw_paddle_threads = os.environ.get("PADDLE_CPU_THREADS", "").strip()
        if raw_paddle_threads.isdigit() and int(raw_paddle_threads) >= 1:
            paddle_cpu_threads = int(raw_paddle_threads)
        else:
            paddle_cpu_threads = max(2, min(4, os.cpu_count() or 4))

        # Ưu tiên nạp trực tiếp TextRecognition (chỉ chạy đúng model nhận dạng chữ vì Stage 1 YOLO đã cắt sẵn ROI)
        if TextRecognition is not None and paddle_mode != "pipeline":
            base_rec_kwargs: List[Dict[str, Any]] = [
                {"device": "cpu", "enable_mkldnn": False, "cpu_threads": paddle_cpu_threads},
                {"device": "cpu", "enable_mkldnn": False},
                {"enable_mkldnn": False},
                {},
            ]
            rec_kwargs_list = (
                [{"model_name": rec_model_name, **kw} for kw in base_rec_kwargs] + base_rec_kwargs
                if rec_model_name
                else base_rec_kwargs
            )
            for kwargs in rec_kwargs_list:
                try:
                    self.ocr_engine = TextRecognition(**kwargs)
                    self.ocr_mode = "text_recognition"
                    print(f"[MeterOCR] Đã nạp PaddleOCR TextRecognition (rec-only, kwargs={kwargs}).")
                    break
                except Exception as err:
                    print(f"[MeterOCR] Thử khởi tạo TextRecognition({kwargs}) thất bại: {err}")

        # Fallback sang PaddleOCR pipeline nhưng tắt hẳn 3 model tiền xử lý thừa (doc_ori, UVDoc, textline_ori)
        if self.ocr_engine is None and PaddleOCR is not None:
            v3_fast_base: Dict[str, Any] = {
                "lang": "en",
                "use_doc_orientation_classify": False,
                "use_doc_unwarping": False,
                "use_textline_orientation": False,
                "enable_mkldnn": False,
            }
            v3_with_rec = (
                {**v3_fast_base, "text_recognition_model_name": rec_model_name}
                if rec_model_name
                else v3_fast_base
            )
            paddle_kwargs_list: List[Dict[str, Any]] = []
            if rec_model_name:
                paddle_kwargs_list.extend(
                    [
                        {**v3_with_rec, "device": "cpu", "cpu_threads": paddle_cpu_threads},
                        {**v3_with_rec, "device": "cpu"},
                    ]
                )
            paddle_kwargs_list.extend(
                [
                    {**v3_fast_base, "device": "cpu", "cpu_threads": paddle_cpu_threads},
                    {**v3_fast_base, "device": "cpu"},
                    v3_fast_base,
                    # Tương thích ngược PaddleOCR v2.x
                    {"use_angle_cls": False, "lang": "en", "enable_mkldnn": False, "show_log": False},
                    {"lang": "en", "enable_mkldnn": False},
                    {"lang": "en"},
                ]
            )
            for kwargs in paddle_kwargs_list:
                try:
                    self.ocr_engine = PaddleOCR(**kwargs)
                    self.ocr_mode = "paddle_ocr"
                    print(f"[MeterOCR] Đã nạp PaddleOCR pipeline rút gọn (kwargs={kwargs}).")
                    break
                except Exception as err:
                    print(f"[MeterOCR] Thử khởi tạo PaddleOCR({kwargs}) thất bại: {err}")

    @property
    def is_ready(self) -> bool:
        return self.region_session is not None and (
            self.digit_session is not None or self.ocr_engine is not None
        )

    def _run_yolo_digits_once(
        self, pil_crop, conf_thresh: float = 0.25, iou_thresh: float = 0.42
    ) -> Tuple[Optional[int], str, float]:
        dets = _run_yolov8_onnx(
            self.digit_session,
            pil_crop,
            img_size=320,
            conf_thresh=conf_thresh,
            iou_thresh=iou_thresh,
        )
        if not dets:
            return None, "", 0.0

        # Lọc các box quá nhỏ hoặc lệch hẳn hàng ngang chính (giữ lại dấu chấm thập phân nếu dataset có)
        # Lưu ý: Một số dataset Roboflow đặt tên lớp dấu chấm thập phân là '-'
        dot_labels = {".", ",", "-", "dot", "point", "decimal"}
        digit_heights = []
        digit_y_centers = []
        for d in dets:
            cid = d["class_id"]
            lbl = (self.digit_classes[cid] if 0 <= cid < len(self.digit_classes) else str(cid)).lower()
            if lbl not in dot_labels:
                digit_heights.append(max(1, d["box"][3] - d["box"][1]))
                digit_y_centers.append((d["box"][1] + d["box"][3]) / 2.0)

        med_h = float(np.median(digit_heights)) if digit_heights else 1.0
        med_y = float(np.median(digit_y_centers)) if digit_y_centers else 0.0

        row_dets = []
        for d in dets:
            cid = d["class_id"]
            lbl = (self.digit_classes[cid] if 0 <= cid < len(self.digit_classes) else str(cid)).lower()
            bh = max(1, d["box"][3] - d["box"][1])
            yc = (d["box"][1] + d["box"][3]) / 2.0
            if lbl in dot_labels:
                if abs(yc - med_y) <= max(med_h * 1.05, 18.0):
                    row_dets.append(d)
            elif bh >= med_h * 0.35 and abs(yc - med_y) <= max(med_h * 0.85, 12.0):
                row_dets.append(d)

        if not row_dets:
            row_dets = dets

        row_dets.sort(key=lambda d: d["x_center"])

        chars: List[str] = []
        confs: List[float] = []
        for d in row_dets:
            cid = d["class_id"]
            label = self.digit_classes[cid] if 0 <= cid < len(self.digit_classes) else str(cid)
            if label.lower() in dot_labels:
                # Dừng trước phần thập phân (khi đã đọc được ít nhất 2 chữ số phần nguyên)
                if len(chars) >= 2:
                    break
                continue
            digit_only = re.sub(r"[^0-9]", "", label)
            if len(digit_only) == 1:
                chars.append(digit_only)
                confs.append(float(d["confidence"]))

        if not chars:
            return None, "", 0.0

        digits_str = "".join(chars)
        return int(digits_str), digits_str, round(sum(confs) / float(len(confs)), 3)

    def _recognize_meter_with_yolo_digits(
        self,
        pil_crop,
        pad_ratio: float = 0.25,
        conf_thresh: float = 0.25,
        vote_weight: int = 2,
    ) -> Tuple[Optional[int], str, float, List[Dict[str, Any]]]:
        """
        Stage 2 chuyên biệt cho LCD 7-đoạn: Đọc từng chữ số 0..9 trên ROI meter_reading bằng YOLOv8n-Digit ONNX.
        Mặc định thêm đệm viền 25% (pad_roi_for_digits) để chống mất số sát mép cắt từ Stage 1,
        và thử thêm 1 lượt không đệm (~17ms) nếu lượt đầu chưa đủ chắc chắn.
        """
        if self.digit_session is None or pil_crop is None:
            return None, "", 0.0, []

        padded_crop = pad_roi_for_digits(pil_crop, pad_ratio=pad_ratio) if pad_ratio > 0 else pil_crop
        val, digits_str, avg_conf = self._run_yolo_digits_once(padded_crop, conf_thresh=conf_thresh)

        candidates: List[Dict[str, Any]] = []
        if val is not None:
            candidates.append(
                {
                    "value": val,
                    "digits": digits_str,
                    "raw": digits_str,
                    "votes": vote_weight,
                    "confidence": avg_conf,
                    "avgConfidence": avg_conf,
                    "engine": "yolov8_digit",
                }
            )

        # Nếu lượt có đệm đọc chưa đủ 4–5 chữ số hoặc độ tin cậy < 0.72, thử thêm lượt ảnh gốc không đệm (~17ms)
        if pad_ratio > 0 and (val is None or not (4 <= len(digits_str) <= 5) or avg_conf < 0.72):
            v2, d2, c2 = self._run_yolo_digits_once(pil_crop, conf_thresh=max(0.30, conf_thresh))
            if v2 is not None:
                if all(c["value"] != v2 for c in candidates):
                    candidates.append(
                        {
                            "value": v2,
                            "digits": d2,
                            "raw": d2,
                            "votes": max(1, vote_weight - 1),
                            "confidence": c2,
                            "avgConfidence": c2,
                            "engine": "yolov8_digit_raw",
                        }
                    )
                # Ưu tiên bản có 4–5 chữ số (chuẩn công tơ 1 pha) và độ tin cậy cao hơn
                def _score(d_s: str, cf: float) -> Tuple[int, float]:
                    in_range = 2 if (4 <= len(d_s) <= 5) else (1 if len(d_s) == 6 else 0)
                    return (in_range, cf)

                if val is None or _score(d2, c2) > _score(digits_str, avg_conf):
                    val, digits_str, avg_conf = v2, d2, c2

        return val, digits_str, avg_conf, candidates

    def _run_paddle_on_bgr(self, bgr_img: np.ndarray) -> Tuple[str, float]:
        if self.ocr_engine is None:
            return "", 0.0

        img = np.ascontiguousarray(bgr_img)
        with self._paddle_lock:
            # Nhánh ưu tiên: TextRecognition (rec-only, bỏ hoàn toàn bước detection & 3 model tiền xử lý thừa)
            if self.ocr_mode == "text_recognition" or (
                hasattr(self.ocr_engine, "predict") and not hasattr(self.ocr_engine, "ocr")
            ):
                try:
                    try:
                        res = self.ocr_engine.predict(input=img, batch_size=1)
                    except TypeError:
                        res = self.ocr_engine.predict(img)
                    texts, scores = _extract_paddle_texts_scores(res)
                    if texts:
                        return "".join(texts), round(sum(scores) / len(scores), 3)
                    return "", 0.0
                except Exception as err:
                    print(f"[PaddleOCR-TextRecognition] Lỗi suy luận ROI: {err}")
                    return "", 0.0

            # Nhánh fallback PaddleOCR v3.x: gọi trực tiếp predict() thay vì ocr(..., det=False) bị lỗi chữ ký
            if hasattr(self.ocr_engine, "predict"):
                try:
                    res = self.ocr_engine.predict(img)
                    texts, scores = _extract_paddle_texts_scores(res)
                    if texts:
                        return "".join(texts), round(sum(scores) / len(scores), 3)
                    return "", 0.0
                except Exception as err:
                    print(f"[PaddleOCR-v3] Lỗi predict ROI, thử fallback ocr(): {err}")

            # Nhánh tương thích ngược PaddleOCR v2.x: ưu tiên rec-only (det=False) trước
            if hasattr(self.ocr_engine, "ocr"):
                try:
                    res = self.ocr_engine.ocr(img, det=False, rec=True, cls=False)
                    texts, scores = _extract_paddle_texts_scores(res)
                    if texts:
                        return "".join(texts), round(sum(scores) / len(scores), 3)
                except Exception:
                    pass

                try:
                    res = self.ocr_engine.ocr(img)
                    texts, scores = _extract_paddle_texts_scores(res)
                    if texts:
                        return "".join(texts), round(sum(scores) / len(scores), 3)
                except Exception as err:
                    print(f"[PaddleOCR] Lỗi suy luận ROI: {err}")
        return "", 0.0

    def _recognize_meter_candidates(
        self, pil_crop, early_stop_conf: float = 0.92
    ) -> Tuple[Optional[int], str, float, List[Dict[str, Any]]]:
        """
        Cải tiến Nhóm A (3): Chạy PaddleOCR trên các biến thể tiền xử lý (sau khi Deskew + HSV cắt ô đỏ)
        để bầu chọn đa biến thể (Multi-Variant Voting), kết hợp Early-Stopping khi biến thể đọc đủ 4–5 chữ số
        với độ tin cậy >= 0.92 để tránh chạy dư các biến thể còn lại.
        """
        if self.ocr_engine is None:
            return None, "", 0.0, []

        rec_only = self.ocr_mode == "text_recognition"
        variants = build_ocr_variants(pil_crop, is_meter_reading=True, rec_only=rec_only)
        bucket: Dict[int, Dict[str, Any]] = {}

        for bgr_img in variants:
            raw_text, conf = self._run_paddle_on_bgr(bgr_img)
            if not raw_text:
                continue
            val, digits = clean_meter_reading(raw_text)
            if val is None:
                continue

            entry = bucket.get(val)
            if entry is None:
                bucket[val] = {
                    "value": val,
                    "digits": digits,
                    "raw": raw_text,
                    "votes": 1,
                    "maxConf": float(conf),
                    "confSum": float(conf),
                }
            else:
                entry["votes"] += 1
                entry["confSum"] += float(conf)
                if conf > entry["maxConf"]:
                    entry["maxConf"] = float(conf)
                    entry["raw"] = raw_text
                    if len(digits) > len(entry["digits"]):
                        entry["digits"] = digits

            # Early-stopping: nếu đọc đủ 4–5 chữ số với độ tin cậy >= 0.92 thì dừng ngay
            if 4 <= len(digits) <= 5 and float(conf) >= early_stop_conf:
                break

        if not bucket:
            return None, "", 0.0, []

        candidates = []
        for entry in bucket.values():
            avg_conf = entry["confSum"] / float(entry["votes"])
            candidates.append(
                {
                    "value": entry["value"],
                    "digits": entry["digits"],
                    "raw": entry["raw"],
                    "votes": entry["votes"],
                    "confidence": round(entry["maxConf"], 3),
                    "avgConfidence": round(avg_conf, 3),
                }
            )

        # Bầu chọn: ưu tiên đồng thuận nhiều biến thể, số lượng chữ số hợp lý (4–5 chữ số), và độ tin cậy cao
        def _vote_rank(c: Dict[str, Any]):
            dlen = len(c["digits"])
            ideal_len = 2 if 4 <= dlen <= 5 else (1 if dlen == 3 else 0)
            return (c["votes"], ideal_len, dlen, c["confidence"])

        candidates.sort(key=_vote_rank, reverse=True)
        top = candidates[0]
        return top["value"], top["digits"], top["confidence"], candidates

    def _recognize_crop_with_paddle(self, pil_crop, is_meter_reading: bool = False) -> Tuple[str, float]:
        if self.ocr_engine is None:
            return "", 0.0

        rec_only = self.ocr_mode == "text_recognition"
        variants = build_ocr_variants(pil_crop, is_meter_reading=is_meter_reading, rec_only=rec_only)
        best_text, best_score, best_digits_len = "", 0.0, -1

        for bgr_img in variants:
            raw_text, conf = self._run_paddle_on_bgr(bgr_img)
            if not raw_text:
                continue
            if is_meter_reading:
                val, digits = clean_meter_reading(raw_text)
                if val is not None:
                    if len(digits) > best_digits_len or (len(digits) == best_digits_len and conf > best_score):
                        best_text, best_score, best_digits_len = raw_text, conf, len(digits)
                    if 4 <= len(digits) <= 5 and conf >= 0.92:
                        break
            else:
                norm = normalize_room_code(raw_text)
                if norm:
                    if len(norm) > best_digits_len or (len(norm) == best_digits_len and conf > best_score):
                        best_text, best_score, best_digits_len = raw_text, conf, len(norm)
                    if len(norm) >= 2 and conf >= 0.72:
                        break

        return best_text, best_score

    def _error_result(self, warning: str) -> Dict[str, Any]:
        return {
            "detectedRoomCode": "",
            "roomConfidence": 0.0,
            "detectedReading": None,
            "readingRaw": "",
            "readingConfidence": 0.0,
            "readingCandidates": [],
            "readingEngine": "none",
            "meterType": "unknown",
            "redDecimalStripped": False,
            "deskewAngle": 0.0,
            "roomCrop": "",
            "meterCrop": "",
            "warning": warning,
        }

    def read_single_image(self, image_b64: str) -> Dict[str, Any]:
        if Image is None:
            return self._error_result("Thiếu thư viện Pillow trên ai-service.")

        try:
            pil_img = _decode_base64_image(image_b64)
        except Exception as err:
            return self._error_result(f"Ảnh không hợp lệ: {err}")

        if self.region_session is None:
            return self._error_result(
                "Chưa có file trọng số YOLOv8n (models/meter_region.onnx). Vui lòng chạy train_region.py."
            )

        if self.digit_session is None and self.ocr_engine is None:
            return self._error_result(
                "Chưa có mô hình đọc số (meter_digits.onnx hoặc PaddleOCR). Vui lòng kiểm tra cấu hình."
            )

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
            crop_deskewed, _ = deskew_roi(crop)
            room_crop_url = _encode_crop_to_data_url(crop_deskewed, max_width=200)
            raw_room, room_conf = self._recognize_crop_with_paddle(crop_deskewed, is_meter_reading=False)
            room_code = normalize_room_code(raw_room)

        detected_reading = None
        reading_raw = ""
        reading_conf = 0.0
        reading_candidates: List[Dict[str, Any]] = []
        reading_engine = "none"
        meter_type = "unknown"
        meter_crop_url = ""
        red_stripped = False
        deskew_angle = 0.0
        if meter_boxes:
            best_meter = max(meter_boxes, key=lambda r: r["confidence"])
            crop = _crop_box(pil_img, best_meter["box"])
            # Xoay thẳng ROI nghiêng -> Cắt bỏ ô đỏ thập phân (công tơ cơ)
            crop_straight, deskew_angle = deskew_roi(crop)
            crop_clean, red_stripped = strip_red_decimal_tail(crop_straight)
            meter_crop_url = _encode_crop_to_data_url(crop_clean, max_width=260)

            # Định tuyến Lai Thích nghi (Adaptive Dual-Engine Routing) theo đặc trưng ảnh ROI
            meter_type, _ = classify_meter_type(crop_clean, red_stripped=red_stripped)

            if meter_type == "electronic_lcd" and self.digit_session is not None:
                # NHÁNH 1 — Công tơ ĐIỆN TỬ LCD 7-đoạn (nền sáng): Ưu tiên YOLOv8n-Digit (+ đệm viền 25%, ~17ms)
                y_val, y_raw, y_conf, y_cands = self._recognize_meter_with_yolo_digits(
                    crop_clean, pad_ratio=0.25, conf_thresh=0.22, vote_weight=2
                )
                if y_val is not None:
                    detected_reading, reading_raw, reading_conf = y_val, y_raw, y_conf
                    reading_candidates.extend(y_cands)
                    reading_engine = "yolov8_digit"

                # Chỉ gọi thêm PaddleOCR nếu YOLOv8n-Digit chưa đủ 4–5 chữ số hoặc độ tin cậy < 0.72
                need_paddle_check = (
                    self.ocr_engine is not None
                    and (
                        detected_reading is None
                        or not (4 <= len(reading_raw) <= 5)
                        or reading_conf < 0.72
                    )
                )
                if need_paddle_check:
                    p_val, p_raw, p_conf, p_cands = self._recognize_meter_candidates(crop_clean)
                    if p_cands:
                        reading_candidates.extend(p_cands)
                    if detected_reading is None and p_val is not None:
                        detected_reading, reading_raw, reading_conf = p_val, p_raw, p_conf
                        reading_engine = "paddleocr"
                    elif detected_reading is not None and p_val is not None:
                        # Ưu tiên PaddleOCR nếu nó đọc đủ 4–5 chữ số với độ tin cậy vượt trội rõ rệt
                        if (
                            (len(reading_raw) < 4 and len(p_raw) >= 4)
                            or (4 <= len(p_raw) <= 5 and p_conf >= reading_conf + 0.12)
                        ):
                            detected_reading, reading_raw, reading_conf = p_val, p_raw, p_conf
                        reading_engine = "hybrid_lcd_paddle"
            else:
                # NHÁNH 2 — Công tơ CƠ CON LĂN (nền đen/ô đỏ) hoặc chưa có meter_digits.onnx:
                # Ưu tiên PaddleOCR + OpenCV (Đảo nền đen + CLAHE + Multi-Variant Voting)
                if self.ocr_engine is not None:
                    p_val, p_raw, p_conf, p_cands = self._recognize_meter_candidates(crop_clean)
                    if p_val is None and red_stripped:
                        p_val, p_raw, p_conf, p_cands = self._recognize_meter_candidates(crop_straight)
                        if p_val is not None:
                            red_stripped = False
                    if p_val is not None:
                        detected_reading, reading_raw, reading_conf = p_val, p_raw, p_conf
                        reading_candidates.extend(p_cands)
                        reading_engine = "paddleocr"

                # Chạy thêm YOLOv8n-Digit (~15ms) làm ứng viên phụ trợ (đối chiếu chỉ số tháng cũ & dự phòng)
                if self.digit_session is not None:
                    y_val, y_raw, y_conf, y_cands = self._recognize_meter_with_yolo_digits(
                        crop_clean, pad_ratio=0.0, conf_thresh=0.32, vote_weight=1
                    )
                    if y_cands:
                        reading_candidates.extend(y_cands)
                    if detected_reading is None and y_val is not None:
                        detected_reading, reading_raw, reading_conf = y_val, y_raw, y_conf
                        reading_engine = "yolov8_digit"
                    elif detected_reading is not None and y_val is not None:
                        reading_engine = "hybrid_mech_paddle"

        return {
            "detectedRoomCode": room_code,
            "roomConfidence": room_conf,
            "detectedReading": detected_reading,
            "readingRaw": reading_raw,
            "readingConfidence": reading_conf,
            "readingCandidates": reading_candidates,
            "readingEngine": reading_engine,
            "meterType": meter_type,
            "redDecimalStripped": red_stripped,
            "deskewAngle": deskew_angle,
            "roomCrop": room_crop_url,
            "meterCrop": meter_crop_url,
            "warning": None,
        }


def select_reading_with_previous_meter(
    default_reading: Optional[int],
    default_conf: float,
    candidates: List[Dict[str, Any]],
    old_electric: float,
) -> Tuple[Optional[int], float, Optional[str]]:
    """
    Cải tiến Nhóm A (3): Bầu chọn ứng viên OCR kết hợp ràng buộc chỉ số điện tháng trước (old_electric).
    Ưu tiên ứng viên hợp lý trong khoảng [old_electric, old_electric + 1500] cùng số phiếu đồng thuận đa biến thể.
    """
    if old_electric <= 0:
        return default_reading, default_conf, None

    expanded: List[Dict[str, Any]] = []
    seen_vals = set()

    def _add(val: int, votes: int, conf: float, trimmed_from: Optional[int] = None):
        if val in seen_vals:
            return
        seen_vals.add(val)
        expanded.append(
            {
                "value": val,
                "votes": votes,
                "confidence": conf,
                "trimmedFrom": trimmed_from,
            }
        )

    for c in candidates or []:
        v = c.get("value")
        if v is None:
            continue
        _add(int(v), int(c.get("votes", 1)), float(c.get("confidence", default_conf)))
        if int(v) - old_electric > 1000 and int(v) >= 100:
            _add(int(v) // 10, int(c.get("votes", 1)), float(c.get("confidence", default_conf)), trimmed_from=int(v))

    if default_reading is not None:
        _add(int(default_reading), 1, float(default_conf))
        if int(default_reading) - old_electric > 1000 and int(default_reading) >= 100:
            _add(int(default_reading) // 10, 1, float(default_conf), trimmed_from=int(default_reading))

    if not expanded:
        return default_reading, default_conf, None

    def _score_candidate(cand: Dict[str, Any]) -> float:
        delta = cand["value"] - old_electric
        score = cand["votes"] * 1.2 + cand["confidence"]
        if 0 <= delta <= 600:
            score += 12.0
        elif 600 < delta <= 1500:
            score += 9.5
        elif delta < 0:
            score -= 6.0
        else:
            score -= 3.0
        if cand["trimmedFrom"] is not None:
            score -= 0.3
        return score

    best = max(expanded, key=_score_candidate)
    best_val = best["value"]

    # Chỉ thay đổi default_reading khi ứng viên tốt hơn nằm trong khoảng hợp lý [old, old + 1500]
    default_is_plausible = default_reading is not None and 0 <= (default_reading - old_electric) <= 1000
    best_is_plausible = 0 <= (best_val - old_electric) <= 1500

    if best_val != default_reading and best_is_plausible and not default_is_plausible:
        if best["trimmedFrom"] is not None:
            note = f"Đã tự lược chữ số thập phân cuối ({best['trimmedFrom']} -> {best_val}) theo chỉ số cũ."
        else:
            note = f"Đã chọn ứng viên OCR khớp chỉ số cũ ({default_reading} -> {best_val}) từ bầu chọn đa biến thể."
        return best_val, round(best["confidence"], 3), note

    return default_reading, default_conf, None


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
            reading_conf = item.get("readingConfidence", 0.0)
            reading, reading_conf, guided_note = select_reading_with_previous_meter(
                reading,
                reading_conf,
                item.get("readingCandidates") or [],
                old_e,
            )
            if guided_note:
                warnings.append(guided_note)

            if reading is not None:
                if reading < old_e:
                    warnings.append(f"Chỉ số mới ({reading}) nhỏ hơn chỉ số cũ ({int(old_e)}).")
                elif (reading - old_e) > 1000:
                    warnings.append(f"Tiêu thụ tăng cao bất thường (+{int(reading - old_e)} kWh).")
            else:
                warnings.append("Chưa đọc được chỉ số công tơ điện.")
        else:
            reading_conf = item.get("readingConfidence", 0.0)
            if not warnings:
                warnings.append("Chưa nhận diện được số phòng khớp với danh sách nhà trọ.")

        if reading_conf > 0 and reading_conf < 0.7:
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
                "readingRaw": str(reading) if reading is not None else item.get("readingRaw", ""),
                "readingConfidence": reading_conf,
                "readingEngine": item.get("readingEngine", "none"),
                "meterType": item.get("meterType", "unknown"),
                "roomCrop": item.get("roomCrop", ""),
                "meterCrop": item.get("meterCrop", ""),
                "status": status,
                "warnings": warnings,
            }
        )

    return matched_output
