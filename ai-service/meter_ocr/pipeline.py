"""
2-Stage Self-Trained Meter & Handwritten Room Number OCR Pipeline (YOLOv8 -> ONNX)
- Stage 1 (Region Detector): Phát hiện 2 vùng trên ảnh công tơ:
    0: room_label    (Số phòng viết tay bằng bút lông / dán nhãn)
    1: meter_display (Màn hình dãy số công tơ điện cơ hoặc điện tử)
- Stage 2 (Digit Detector): Phát hiện chữ số 0..9 trong từng vùng cắt và sắp xếp trái -> phải.
- Stage 3 (Smart Matcher): Chuẩn hóa số phòng, khớp gần đúng với danh sách phòng thật và kiểm tra chỉ số cũ.
"""
import base64
import io
import os
import re
from typing import Any, Dict, List, Optional, Tuple

import numpy as np

try:
    from PIL import Image
except ImportError:
    Image = None

try:
    import onnxruntime as ort
except ImportError:
    ort = None


def normalize_room_code(raw: str) -> str:
    """Chuẩn hóa số phòng: 'P.101', 'Phòng 101', 'p101' -> '101' (giữ chữ nếu phòng dạng A101)."""
    text = str(raw or "").strip().upper()
    if not text:
        return ""
    text = re.sub(r"^(PHONG|PHÒNG|ROOM|P\.?)\s*", "", text)
    text = re.sub(r"[^A-Z0-9]", "", text)
    return text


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
    conf_thresh: float = 0.35,
    iou_thresh: float = 0.45,
) -> List[Dict[str, Any]]:
    """Chạy suy luận YOLOv8 ONNX [1, 4+num_classes, N] và trả danh sách box theo tọa độ ảnh gốc."""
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
        preds = preds.T  # [N, 4 + num_classes]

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
    results = []
    for idx in keep:
        bx1, by1, bx2, by2 = boxes[idx].tolist()
        results.append(
            {
                "class_id": int(class_ids[idx]),
                "confidence": float(confs[idx]),
                "box": [int(bx1), int(by1), int(bx2), int(by2)],
                "x_center": (bx1 + bx2) / 2.0,
            }
        )
    return results


def _decode_digits_from_detections(detections: List[Dict[str, Any]]) -> Tuple[str, float]:
    """Sắp xếp các chữ số 0..9 từ trái sang phải và ghép thành chuỗi."""
    valid = [d for d in detections if 0 <= d["class_id"] <= 9]
    if not valid:
        return "", 0.0
    valid.sort(key=lambda d: d["x_center"])
    digits = "".join(str(d["class_id"]) for d in valid)
    avg_conf = sum(d["confidence"] for d in valid) / len(valid)
    return digits, round(avg_conf, 3)


def _crop_box(pil_img, box: List[int], pad_ratio: float = 0.08):
    w, h = pil_img.size
    x1, y1, x2, y2 = box
    pad_x = int((x2 - x1) * pad_ratio)
    pad_y = int((y2 - y1) * pad_ratio)
    return pil_img.crop(
        (max(0, x1 - pad_x), max(0, y1 - pad_y), min(w, x2 + pad_x), min(h, y2 + pad_y))
    )


class BatchMeterOcrPipeline:
    """Pipeline 2 giai đoạn đọc số phòng viết tay + chỉ số công tơ điện."""

    def __init__(self, models_dir: str):
        self.models_dir = models_dir
        self.region_model_path = os.path.join(models_dir, "meter_region.onnx")
        self.digits_model_path = os.path.join(models_dir, "meter_digits.onnx")
        self.region_session = None
        self.digits_session = None
        self._load_sessions()

    def _load_sessions(self):
        if ort is None:
            return
        if os.path.exists(self.region_model_path):
            try:
                self.region_session = ort.InferenceSession(
                    self.region_model_path, providers=["CPUExecutionProvider"]
                )
            except Exception as err:
                print(f"[MeterOCR] Lỗi tải meter_region.onnx: {err}")
        if os.path.exists(self.digits_model_path):
            try:
                self.digits_session = ort.InferenceSession(
                    self.digits_model_path, providers=["CPUExecutionProvider"]
                )
            except Exception as err:
                print(f"[MeterOCR] Lỗi tải meter_digits.onnx: {err}")

    @property
    def is_ready(self) -> bool:
        return self.region_session is not None and self.digits_session is not None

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
                "warning": "Chưa cài đặt thư viện Pillow trên ai-service.",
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

        if not self.is_ready:
            return {
                "detectedRoomCode": "",
                "roomConfidence": 0.0,
                "detectedReading": None,
                "readingRaw": "",
                "readingConfidence": 0.0,
                "roomCrop": "",
                "meterCrop": "",
                "warning": "Chưa có file trọng số tự train (models/meter_region.onnx & models/meter_digits.onnx). Vui lòng chọn phòng và nhập số điện thủ công hoặc huấn luyện mô hình theo METER_TRAINING_GUIDE.md.",
            }

        # Giai đoạn 1: Tìm vùng số phòng (class 0) và vùng màn hình công tơ (class 1)
        regions = _run_yolov8_onnx(self.region_session, pil_img, conf_thresh=0.3)
        room_boxes = [r for r in regions if r["class_id"] == 0]
        meter_boxes = [r for r in regions if r["class_id"] == 1]

        room_code = ""
        room_conf = 0.0
        room_crop_url = ""
        if room_boxes:
            best_room = max(room_boxes, key=lambda r: r["confidence"])
            crop = _crop_box(pil_img, best_room["box"])
            room_crop_url = _encode_crop_to_data_url(crop, max_width=200)
            room_digits = _run_yolov8_onnx(self.digits_session, crop, conf_thresh=0.35)
            room_code, room_conf = _decode_digits_from_detections(room_digits)

        reading_raw = ""
        reading_conf = 0.0
        meter_crop_url = ""
        if meter_boxes:
            best_meter = max(meter_boxes, key=lambda r: r["confidence"])
            crop = _crop_box(pil_img, best_meter["box"])
            meter_crop_url = _encode_crop_to_data_url(crop, max_width=260)
            meter_digits = _run_yolov8_onnx(self.digits_session, crop, conf_thresh=0.35)
            reading_raw, reading_conf = _decode_digits_from_detections(meter_digits)

        detected_reading = int(reading_raw) if reading_raw.isdigit() else None
        return {
            "detectedRoomCode": normalize_room_code(room_code),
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
    Khớp danh sách kết quả OCR với danh sách phòng thực tế của nhà trọ:
    - Ưu tiên khớp chính xác mã phòng chuẩn hóa
    - Dự phòng khớp gần đúng (Levenshtein <= 1) nếu chữ viết tay hơi mờ
    - Kiểm tra hậu kiểm: chỉ số mới < chỉ số cũ, tăng đột biến > 1000 kWh, trùng phòng
    """
    normalized_rooms = []
    for r in rooms or []:
        norm_code = normalize_room_code(r.get("roomNumber") or r.get("room_number") or "")
        normalized_rooms.append(
            {
                "id": r.get("id"),
                "roomNumber": str(r.get("roomNumber") or r.get("room_number") or ""),
                "normCode": norm_code,
                "oldElectric": float(r.get("oldElectric") or 0),
            }
        )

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
            # 1. Khớp chính xác
            for r in normalized_rooms:
                if r["normCode"] == detected_code:
                    matched_room = r
                    match_type = "exact"
                    break

            # 2. Khớp gần đúng (sai lệch tối đa 1 ký tự) trong các phòng chưa được khớp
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
                        f"Khớp gần đúng từ '{detected_code}' sang phòng {matched_room['roomNumber']} — vui lòng kiểm tra lại."
                    )

        if matched_room:
            if matched_room["id"] in used_room_ids:
                warnings.append(f"Phòng {matched_room['roomNumber']} xuất hiện nhiều hơn 1 ảnh trong đợt quét.")
            used_room_ids.add(matched_room["id"])

            old_e = matched_room["oldElectric"]
            if reading is not None:
                if reading < old_e:
                    warnings.append(
                        f"Chỉ số mới ({reading}) nhỏ hơn chỉ số cũ ({int(old_e)})."
                    )
                elif (reading - old_e) > 1000:
                    warnings.append(
                        f"Mức tiêu thụ tăng cao bất thường (+{int(reading - old_e)} kWh)."
                    )
            else:
                warnings.append("Chưa đọc được chỉ số công tơ điện.")
        else:
            if not warnings:
                warnings.append("Chưa nhận diện được số phòng khớp với danh sách nhà trọ.")

        if item.get("readingConfidence", 0) > 0 and item["readingConfidence"] < 0.7:
            warnings.append("Độ tin cậy nhận diện chữ số chưa cao (< 70%).")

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
