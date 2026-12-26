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

try:
    from scipy.optimize import linear_sum_assignment
except ImportError:
    linear_sum_assignment = None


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
    masked_scores = class_scores[mask]

    # Lưu thêm lớp xác suất cao thứ 2 (Top-2) phục vụ sửa nhầm nét ở Stage 2/3 (VD: 1<->7, 5<->6, 8<->9)
    if masked_scores.shape[1] >= 2:
        top2_idx = np.argpartition(masked_scores, -2, axis=1)[:, -2:]
        row_idx = np.arange(len(masked_scores))
        s0 = masked_scores[row_idx, top2_idx[:, 0]]
        s1 = masked_scores[row_idx, top2_idx[:, 1]]
        alt_class_ids = np.where(s0 >= s1, top2_idx[:, 1], top2_idx[:, 0])
        alt_confs = np.where(s0 >= s1, s1, s0)
    else:
        alt_class_ids = None
        alt_confs = None

    cx, cy, bw, bh = xywh[:, 0], xywh[:, 1], xywh[:, 2], xywh[:, 3]
    x1 = np.clip((cx - bw / 2 - pad_x) / scale, 0, orig_w)
    y1 = np.clip((cy - bh / 2 - pad_y) / scale, 0, orig_h)
    x2 = np.clip((cx + bw / 2 - pad_x) / scale, 0, orig_w)
    y2 = np.clip((cy + bh / 2 - pad_y) / scale, 0, orig_h)
    boxes = np.stack([x1, y1, x2, y2], axis=1)

    keep = _nms(boxes, confs, iou_thresh)
    results: List[Dict[str, Any]] = []
    for idx in keep:
        item: Dict[str, Any] = {
            "class_id": int(class_ids[idx]),
            "confidence": float(confs[idx]),
            "box": [int(v) for v in boxes[idx].tolist()],
            "x_center": float((boxes[idx][0] + boxes[idx][2]) / 2.0),
        }
        if alt_class_ids is not None and alt_confs is not None:
            item["alt_class_id"] = int(alt_class_ids[idx])
            item["alt_confidence"] = float(alt_confs[idx])
        results.append(item)
    return results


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


def _filter_x_overlap_dets(
    dets: List[Dict[str, Any]],
    digit_classes: List[str],
    dot_labels: set,
    overlap_thresh: float = 0.55,
) -> List[Dict[str, Any]]:
    """
    Lọc trùng hình học theo trục ngang (x-overlap > 55%):
    Loại bỏ các box chữ số đè chồng lên cùng một vị trí chữ số mà 2D NMS chưa loại hết,
    ưu tiên giữ box có confidence cao hơn. Không loại dấu chấm thập phân.
    """
    if len(dets) <= 1:
        return list(dets)

    def _is_dot(d: Dict[str, Any]) -> bool:
        cid = d["class_id"]
        lbl = (digit_classes[cid] if 0 <= cid < len(digit_classes) else str(cid)).lower()
        return lbl in dot_labels

    # Sắp xếp giảm dần theo độ tin cậy để luôn giữ box chắc chắn nhất
    ordered = sorted(dets, key=lambda d: float(d.get("confidence", 0.0)), reverse=True)
    kept: List[Dict[str, Any]] = []
    for cand in ordered:
        c_is_dot = _is_dot(cand)
        cx1, _, cx2, _ = cand["box"]
        cw = max(1.0, float(cx2 - cx1))
        duplicate = False
        for prev in kept:
            if c_is_dot != _is_dot(prev):
                continue
            px1, _, px2, _ = prev["box"]
            pw = max(1.0, float(px2 - px1))
            inter_x = max(0.0, min(float(cx2), float(px2)) - max(float(cx1), float(px1)))
            if inter_x / min(cw, pw) > overlap_thresh:
                duplicate = True
                break
        if not duplicate:
            kept.append(cand)
    return kept


def _detect_digit_x_gap(digit_dets: List[Dict[str, Any]], gap_ratio: float = 1.7) -> bool:
    """
    Phát hiện khoảng trống bất thường giữa các chữ số liền kề (dx > 1.7 * median_dx),
    dấu hiệu cho thấy YOLOv8n-Digit bị sót chữ số ở giữa cần gọi engine dự phòng.
    """
    if len(digit_dets) < 2:
        return False

    dxs = [
        float(digit_dets[i + 1]["x_center"]) - float(digit_dets[i]["x_center"])
        for i in range(len(digit_dets) - 1)
    ]
    if len(dxs) >= 2:
        med_dx = float(np.median(dxs))
        if med_dx > 1.0 and any(dx > gap_ratio * med_dx for dx in dxs):
            return True
        return False

    # Trường hợp chỉ đọc được đúng 2 chữ số: so sánh khoảng cách tâm với độ rộng trung bình của chữ số
    widths = [max(1.0, float(d["box"][2] - d["box"][0])) for d in digit_dets]
    med_w = float(np.median(widths))
    return med_w > 1.0 and dxs[0] > 2.4 * med_w


def _build_top2_digit_candidates(
    char_entries: List[Tuple[str, float, Optional[str], float]],
    base_digits_str: str,
    max_alternatives: int = 3,
) -> List[Dict[str, Any]]:
    """
    Sinh các ứng viên thay thế từ Top-2 xác suất chữ số ở những vị trí mơ hồ
    (conf < 0.85, alt_conf >= 0.08 và >= 12% conf chính — hiệu chuẩn theo đầu ra sigmoid YOLOv8)
    để Stage 3 đối chiếu với chỉ số tháng trước (oldElectric).
    """
    if not char_entries or not base_digits_str:
        return []

    ambiguous_positions: List[Tuple[float, int, str, float]] = []
    for idx, (dig, conf, alt_dig, alt_conf) in enumerate(char_entries):
        if (
            alt_dig
            and alt_dig != dig
            and conf < 0.85
            and alt_conf >= 0.08
            and alt_conf >= conf * 0.12
        ):
            margin = max(0.0, conf - alt_conf)
            ambiguous_positions.append((margin, idx, alt_dig, alt_conf))

    if not ambiguous_positions:
        return []

    # Ưu tiên vị trí có hiệu xác suất (Top1 - Top2) nhỏ nhất (mơ hồ nhất)
    ambiguous_positions.sort(key=lambda item: item[0])

    base_val = int(base_digits_str)
    seen_vals = {base_val}
    alt_candidates: List[Dict[str, Any]] = []

    def _emit_variant(replacements: List[Tuple[int, str, float]]):
        chars = [e[0] for e in char_entries]
        confs = [e[1] for e in char_entries]
        for pos, new_dig, new_conf in replacements:
            chars[pos] = new_dig
            confs[pos] = new_conf
        alt_str = "".join(chars)
        alt_val = int(alt_str)
        if alt_val in seen_vals:
            return
        seen_vals.add(alt_val)
        avg_c = round(sum(confs) / float(len(confs)), 3)
        alt_candidates.append(
            {
                "value": alt_val,
                "digits": alt_str,
                "raw": alt_str,
                "votes": 1,
                "confidence": avg_c,
                "avgConfidence": avg_c,
                "engine": "yolov8_digit_top2",
            }
        )

    # 1. Thay thế đơn lẻ ở các vị trí mơ hồ nhất
    for _, pos, alt_dig, alt_conf in ambiguous_positions[:max_alternatives]:
        _emit_variant([(pos, alt_dig, alt_conf)])

    # 2. Nếu có 2 vị trí rất sát nút (margin <= 0.25) và còn slot, sinh thêm tổ hợp đôi
    if len(ambiguous_positions) >= 2 and len(alt_candidates) < max_alternatives:
        m0, p0, d0, c0 = ambiguous_positions[0]
        m1, p1, d1, c1 = ambiguous_positions[1]
        if m0 <= 0.25 and m1 <= 0.25:
            _emit_variant([(p0, d0, c0), (p1, d1, c1)])

    return alt_candidates[:max_alternatives]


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
    ) -> Tuple[Optional[int], str, float, Dict[str, Any]]:
        empty_meta: Dict[str, Any] = {"has_gap": False, "alt_candidates": []}
        dets = _run_yolov8_onnx(
            self.digit_session,
            pil_crop,
            img_size=320,
            conf_thresh=conf_thresh,
            iou_thresh=iou_thresh,
        )
        if not dets:
            return None, "", 0.0, empty_meta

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

        # Cải tiến 1a: Lọc trùng hình học x-overlap (> 55%) để tránh đọc đúp chữ số
        row_dets = _filter_x_overlap_dets(row_dets, self.digit_classes, dot_labels, overlap_thresh=0.55)
        row_dets.sort(key=lambda d: d["x_center"])

        char_entries: List[Tuple[str, float, Optional[str], float]] = []
        kept_digit_dets: List[Dict[str, Any]] = []
        for d in row_dets:
            cid = d["class_id"]
            label = self.digit_classes[cid] if 0 <= cid < len(self.digit_classes) else str(cid)
            if label.lower() in dot_labels:
                # Dừng trước phần thập phân (khi đã đọc được ít nhất 2 chữ số phần nguyên)
                if len(char_entries) >= 2:
                    break
                continue
            digit_only = re.sub(r"[^0-9]", "", label)
            if len(digit_only) == 1:
                alt_digit: Optional[str] = None
                alt_conf = 0.0
                alt_cid = d.get("alt_class_id")
                if alt_cid is not None:
                    alt_label = (
                        self.digit_classes[int(alt_cid)]
                        if 0 <= int(alt_cid) < len(self.digit_classes)
                        else str(alt_cid)
                    )
                    if alt_label.lower() not in dot_labels:
                        alt_only = re.sub(r"[^0-9]", "", alt_label)
                        if len(alt_only) == 1:
                            alt_digit = alt_only
                            alt_conf = float(d.get("alt_confidence", 0.0))
                char_entries.append((digit_only, float(d["confidence"]), alt_digit, alt_conf))
                kept_digit_dets.append(d)

        if not char_entries:
            return None, "", 0.0, empty_meta

        digits_str = "".join(e[0] for e in char_entries)
        avg_conf = round(sum(e[1] for e in char_entries) / float(len(char_entries)), 3)
        # Cải tiến 1b: Phát hiện khoảng trống x-gap bất thường (sót chữ số ở giữa)
        has_gap = _detect_digit_x_gap(kept_digit_dets, gap_ratio=1.7)
        # Cải tiến 2: Sinh ứng viên thay thế từ Top-2 xác suất chữ số
        alt_candidates = _build_top2_digit_candidates(char_entries, digits_str)
        return int(digits_str), digits_str, avg_conf, {"has_gap": has_gap, "alt_candidates": alt_candidates}

    def _recognize_meter_with_yolo_digits(
        self,
        pil_crop,
        pad_ratio: float = 0.25,
        conf_thresh: float = 0.25,
        vote_weight: int = 2,
    ) -> Tuple[Optional[int], str, float, List[Dict[str, Any]]]:
        """
        Stage 2 chuyên biệt cho LCD 7-đoạn: Đọc từng chữ số 0..9 trên ROI meter_reading bằng YOLOv8n-Digit ONNX.
        Tích hợp lọc x-overlap (>55%), phát hiện khoảng trống x-gap (>1.7x median_dx) và sinh ứng viên Top-2 xác suất.
        """
        if self.digit_session is None or pil_crop is None:
            return None, "", 0.0, []

        padded_crop = pad_roi_for_digits(pil_crop, pad_ratio=pad_ratio) if pad_ratio > 0 else pil_crop
        val, digits_str, avg_conf, meta = self._run_yolo_digits_once(padded_crop, conf_thresh=conf_thresh)
        has_gap = bool(meta.get("has_gap", False))

        candidates: List[Dict[str, Any]] = []
        seen_vals = set()
        if val is not None:
            seen_vals.add(val)
            candidates.append(
                {
                    "value": val,
                    "digits": digits_str,
                    "raw": digits_str,
                    "votes": vote_weight,
                    "confidence": avg_conf,
                    "avgConfidence": avg_conf,
                    "engine": "yolov8_digit",
                    "hasGap": has_gap,
                }
            )
            for alt_c in meta.get("alt_candidates", []):
                if alt_c["value"] not in seen_vals:
                    seen_vals.add(alt_c["value"])
                    candidates.append(alt_c)

        # Nếu lượt có đệm đọc chưa đủ 4–5 chữ số, độ tin cậy < 0.72, hoặc có khoảng trống x-gap -> thử thêm lượt không đệm (~17ms)
        if pad_ratio > 0 and (val is None or not (4 <= len(digits_str) <= 5) or avg_conf < 0.72 or has_gap):
            v2, d2, c2, meta2 = self._run_yolo_digits_once(pil_crop, conf_thresh=max(0.30, conf_thresh))
            has_gap2 = bool(meta2.get("has_gap", False))
            if v2 is not None:
                if v2 not in seen_vals:
                    seen_vals.add(v2)
                    candidates.append(
                        {
                            "value": v2,
                            "digits": d2,
                            "raw": d2,
                            "votes": max(1, vote_weight - 1),
                            "confidence": c2,
                            "avgConfidence": c2,
                            "engine": "yolov8_digit_raw",
                            "hasGap": has_gap2,
                        }
                    )
                else:
                    for existing in candidates:
                        if existing["value"] == v2:
                            existing["votes"] += 1
                            if c2 > existing["confidence"]:
                                existing["confidence"] = c2
                                existing["avgConfidence"] = c2
                            if not has_gap2:
                                existing["hasGap"] = False
                            break
                for alt_c in meta2.get("alt_candidates", []):
                    if alt_c["value"] not in seen_vals:
                        seen_vals.add(alt_c["value"])
                        candidates.append(alt_c)

                # Ưu tiên bản không bị x-gap, có 4–5 chữ số (chuẩn công tơ 1 pha) và độ tin cậy cao hơn
                def _score(d_s: str, cf: float, gap_flag: bool) -> Tuple[int, int, float]:
                    no_gap = 0 if gap_flag else 1
                    in_range = 2 if (4 <= len(d_s) <= 5) else (1 if len(d_s) == 6 else 0)
                    return (no_gap, in_range, cf)

                if val is None or _score(d2, c2, has_gap2) > _score(digits_str, avg_conf, has_gap):
                    val, digits_str, avg_conf, has_gap = v2, d2, c2, has_gap2

        # Đồng bộ cờ hasGap của lựa chọn chính lên đầu danh sách để read_single_image quyết định gọi PaddleOCR
        for c in candidates:
            if c.get("value") == val:
                c["selectedHasGap"] = has_gap
                break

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

                # Chỉ gọi thêm PaddleOCR nếu YOLOv8n-Digit chưa đủ 4–5 chữ số, độ tin cậy < 0.72, hoặc phát hiện khe trống x-gap
                selected_has_gap = any(c.get("selectedHasGap") for c in y_cands)
                need_paddle_check = (
                    self.ocr_engine is not None
                    and (
                        detected_reading is None
                        or not (4 <= len(reading_raw) <= 5)
                        or reading_conf < 0.72
                        or selected_has_gap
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
                        # Ưu tiên PaddleOCR nếu YOLO bị x-gap (sót chữ số) hoặc Paddle đọc đầy đủ hơn với độ tin cậy vượt trội
                        if (
                            (selected_has_gap and 4 <= len(p_raw) <= 5 and len(p_raw) > len(reading_raw) and p_conf >= 0.75)
                            or (len(reading_raw) < 4 and len(p_raw) >= 4)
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


def compute_meter_delta(old_electric: float, new_reading: int) -> Tuple[float, bool]:
    """
    Tính lượng điện tiêu thụ (kWh) giữa chỉ số mới và chỉ số tháng trước,
    hỗ trợ phát hiện công tơ quay vòng (rollover):
    - Công tơ 5 chữ số: 98500..99999 -> 00000..01500 (modulus 100000)
    - Công tơ 4 chữ số:  9500..9999  -> 0000..01000  (modulus 10000)
    Trả về (delta_kwh, is_rollover).
    """
    delta = float(new_reading) - float(old_electric)
    if delta >= 0:
        return delta, False

    if 98500.0 <= old_electric <= 99999.0 and 0 <= new_reading <= 1500:
        rollover_delta = (100000.0 - float(old_electric)) + float(new_reading)
        if 0.0 < rollover_delta <= 1500.0:
            return rollover_delta, True

    if 9500.0 <= old_electric <= 9999.0 and 0 <= new_reading <= 1000:
        rollover_delta = (10000.0 - float(old_electric)) + float(new_reading)
        if 0.0 < rollover_delta <= 1000.0:
            return rollover_delta, True

    return delta, False


def select_reading_with_previous_meter(
    default_reading: Optional[int],
    default_conf: float,
    candidates: List[Dict[str, Any]],
    old_electric: float,
) -> Tuple[Optional[int], float, Optional[str]]:
    """
    Giai đoạn 3: Bầu chọn ứng viên OCR (bao gồm đa biến thể PaddleOCR + Top-2 xác suất chữ số YOLOv8n-Digit)
    kết hợp ràng buộc chỉ số điện tháng trước (old_electric) và hỗ trợ công tơ quay vòng (999xx -> 000xx).
    """
    if old_electric <= 0:
        return default_reading, default_conf, None

    expanded: List[Dict[str, Any]] = []
    seen_vals: Dict[int, int] = {}

    def _add(
        val: int,
        votes: int,
        conf: float,
        engine: str = "",
        trimmed_from: Optional[int] = None,
    ):
        if val in seen_vals:
            # Gộp thêm độ tin cậy/phiếu nếu trùng giá trị từ nguồn khác (trừ trường hợp đã cộng)
            existing = expanded[seen_vals[val]]
            if conf > existing["confidence"]:
                existing["confidence"] = conf
            if votes > existing["votes"]:
                existing["votes"] = votes
            return
        seen_vals[val] = len(expanded)
        expanded.append(
            {
                "value": val,
                "votes": votes,
                "confidence": conf,
                "engine": engine,
                "trimmedFrom": trimmed_from,
            }
        )

    for c in candidates or []:
        v = c.get("value")
        if v is None:
            continue
        eng = str(c.get("engine") or "")
        _add(int(v), int(c.get("votes", 1)), float(c.get("confidence", default_conf)), engine=eng)
        if int(v) - old_electric > 1000 and int(v) >= 100:
            _add(
                int(v) // 10,
                int(c.get("votes", 1)),
                float(c.get("confidence", default_conf)),
                engine=eng,
                trimmed_from=int(v),
            )

    if default_reading is not None:
        _add(int(default_reading), 1, float(default_conf), engine="default")
        if int(default_reading) - old_electric > 1000 and int(default_reading) >= 100:
            _add(
                int(default_reading) // 10,
                1,
                float(default_conf),
                engine="default",
                trimmed_from=int(default_reading),
            )

    if not expanded:
        return default_reading, default_conf, None

    def _score_candidate(cand: Dict[str, Any]) -> float:
        delta, is_rollover = compute_meter_delta(old_electric, cand["value"])
        score = cand["votes"] * 1.2 + cand["confidence"]
        if 0 <= delta <= 600:
            score += 11.5 if is_rollover else 12.0
        elif 600 < delta <= 1500:
            score += 9.0 if is_rollover else 9.5
        elif delta < 0:
            score -= 6.0
        else:
            score -= 3.0
        if cand["trimmedFrom"] is not None:
            score -= 0.3
        return score

    best = max(expanded, key=_score_candidate)
    best_val = best["value"]
    best_score = _score_candidate(best)
    best_delta, best_rollover = compute_meter_delta(old_electric, best_val)
    best_is_plausible = 0.0 <= best_delta <= 1500.0

    if default_reading is not None:
        default_delta, default_rollover = compute_meter_delta(old_electric, int(default_reading))
        default_is_plausible = 0.0 <= default_delta <= 1000.0
        default_cand = expanded[seen_vals[int(default_reading)]]
        default_score = _score_candidate(default_cand)
    else:
        default_delta, default_rollover = -1.0, False
        default_is_plausible = False
        default_score = -999.0

    # Đổi sang ứng viên tốt hơn khi:
    # (1) Giá trị mặc định bất hợp lý (âm không quay vòng hoặc > +1000 kWh) còn ứng viên tốt nhất hợp lý; HOẶC
    # (2) Giá trị mặc định tăng cao bất thường (600..1000 kWh) còn ứng viên thay thế nằm mức sinh hoạt (0..400 kWh) & thắng điểm rõ rệt
    should_replace = False
    if best_val != default_reading and best_is_plausible:
        if not default_is_plausible:
            should_replace = True
        elif (
            not default_rollover
            and 600.0 < default_delta <= 1000.0
            and 0.0 <= best_delta <= 400.0
            and best["confidence"] >= 0.50
            and best_score >= default_score + 1.0
        ):
            should_replace = True

    if should_replace:
        if best["trimmedFrom"] is not None:
            note = f"Đã tự lược chữ số thập phân cuối ({best['trimmedFrom']} -> {best_val}) theo chỉ số cũ."
        elif best_rollover:
            note = f"Đã chọn ứng viên quay vòng công tơ ({default_reading} -> {best_val}, +{int(best_delta)} kWh) theo chỉ số cũ."
        elif best["engine"] == "yolov8_digit_top2":
            note = f"Đã sửa chữ số mơ hồ theo Top-2 xác suất & chỉ số cũ ({default_reading} -> {best_val})."
        else:
            note = f"Đã chọn ứng viên OCR khớp chỉ số cũ ({default_reading} -> {best_val}) từ bầu chọn đa biến thể."
        return best_val, round(best["confidence"], 3), note

    return default_reading, default_conf, None


def _reading_plausibility_for_room(item: Dict[str, Any], old_electric: float) -> str:
    if old_electric <= 0:
        return "none"
    vals: List[int] = []
    if item.get("detectedReading") is not None:
        vals.append(int(item["detectedReading"]))
    for c in item.get("readingCandidates") or []:
        if c.get("value") is not None:
            vals.append(int(c["value"]))
    if not vals:
        return "none"
    for v in vals:
        delta, _ = compute_meter_delta(old_electric, v)
        if 0.0 <= delta <= 1500.0:
            return "plausible"
        if v - old_electric > 1000.0 and v >= 100:
            d_trim, _ = compute_meter_delta(old_electric, v // 10)
            if 0.0 <= d_trim <= 1500.0:
                return "plausible"
    return "implausible"


def _solve_optimal_room_assignment(
    ocr_results: List[Dict[str, Any]],
    normalized_rooms: List[Dict[str, Any]],
) -> Dict[int, Tuple[int, str]]:
    """
    Giải bài toán gán tối ưu toàn cục ảnh <-> phòng bằng thuật toán Hungarian (scipy.optimize.linear_sum_assignment).
    Trả về dict: image_idx -> (room_idx, match_type).
    """
    n_imgs = len(ocr_results)
    n_rooms = len(normalized_rooms)
    if n_imgs == 0 or n_rooms == 0:
        return {}

    INF_COST = 10000.0
    UNMATCHED_COST = 100.0

    # Ma trận chi phí kích thước N x (M + N): M cột phòng thật + N cột giả cho phép ảnh không khớp phòng nào
    cost_matrix = np.full((n_imgs, n_rooms + n_imgs), INF_COST, dtype=np.float64)
    match_types: Dict[Tuple[int, int], str] = {}

    # Lập chỉ mục phòng theo normCode để phân biệt trùng mã phòng thật với nhãn OCR đọc nhầm
    exact_rooms_by_code: Dict[str, List[int]] = {}
    for j, r in enumerate(normalized_rooms):
        r_code = r["normCode"]
        if r_code:
            exact_rooms_by_code.setdefault(r_code, []).append(j)

    for i, item in enumerate(ocr_results):
        cost_matrix[i, n_rooms + i] = UNMATCHED_COST
        detected_code = normalize_room_code(item.get("detectedRoomCode") or "")
        if not detected_code:
            continue
        room_conf = min(1.0, max(0.0, float(item.get("roomConfidence") or 0.0)))
        exact_indices = exact_rooms_by_code.get(detected_code, [])
        has_exact_in_db = len(exact_indices) > 0
        exact_all_implausible = has_exact_in_db and all(
            _reading_plausibility_for_room(item, normalized_rooms[ej]["oldElectric"]) == "implausible"
            for ej in exact_indices
        )

        for j, r in enumerate(normalized_rooms):
            r_code = r["normCode"]
            if not r_code:
                continue

            if detected_code == r_code:
                plaus = _reading_plausibility_for_room(item, r["oldElectric"])
                cost = 0.0 - room_conf * 2.0
                if plaus == "plausible":
                    cost -= 1.5
                elif plaus == "implausible":
                    cost += 1.0
                cost_matrix[i, j] = cost
                match_types[(i, j)] = "exact"
            elif len(detected_code) >= 2 and levenshtein_distance(detected_code, r_code) == 1:
                plaus = _reading_plausibility_for_room(item, r["oldElectric"])
                # Nếu detected_code khớp chính xác một phòng trong CSDL, chỉ cho phép chuyển sang khớp mờ
                # phòng lân cận khi chỉ số điện khớp hợp lý với phòng lân cận VÀ (chỉ số bất hợp lý với phòng gốc
                # hoặc nhãn phòng đọc kém tin cậy < 0.85) — tránh gán nhầm ảnh chụp trùng sang phòng khác.
                if has_exact_in_db and not (
                    plaus == "plausible" and (exact_all_implausible or room_conf < 0.85)
                ):
                    continue
                cost = 10.0 - room_conf * 1.0
                if plaus == "plausible":
                    cost -= 2.0
                elif plaus == "implausible":
                    cost += 1.5
                cost_matrix[i, j] = cost
                match_types[(i, j)] = "fuzzy"

    assignments: Dict[int, Tuple[int, str]] = {}
    if linear_sum_assignment is not None:
        row_ind, col_ind = linear_sum_assignment(cost_matrix)
        for i, j in zip(row_ind.tolist(), col_ind.tolist()):
            if j < n_rooms and cost_matrix[i, j] < UNMATCHED_COST and (i, j) in match_types:
                assignments[i] = (j, match_types[(i, j)])
        return assignments

    # Fallback khi môi trường không có scipy: chọn theo cặp chi phí tăng dần (global best-first)
    pairs = sorted(
        [(float(cost_matrix[i, j]), i, j) for (i, j) in match_types.keys()],
        key=lambda x: x[0],
    )
    used_imgs = set()
    used_rooms = set()
    for cost, i, j in pairs:
        if cost >= UNMATCHED_COST or i in used_imgs or j in used_rooms:
            continue
        assignments[i] = (j, match_types[(i, j)])
        used_imgs.add(i)
        used_rooms.add(j)
    return assignments


def match_batch_to_rooms(
    ocr_results: List[Dict[str, Any]],
    rooms: List[Dict[str, Any]],
) -> List[Dict[str, Any]]:
    """
    Giai đoạn 3: Khớp phòng tối ưu toàn cục (Hungarian Algorithm + Levenshtein <= 1)
    & Kiểm tra nghiệp vụ (Sanity Check, Top-2 sửa số, hỗ trợ công tơ quay vòng).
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

    optimal_assignments = _solve_optimal_room_assignment(ocr_results, normalized_rooms)
    assigned_room_codes = {
        normalized_rooms[room_idx]["normCode"]: normalized_rooms[room_idx]["roomNumber"]
        for _, (room_idx, _) in optimal_assignments.items()
    }
    matched_output = []

    for idx, item in enumerate(ocr_results):
        detected_code = normalize_room_code(item.get("detectedRoomCode") or "")
        reading = item.get("detectedReading")
        warnings = []
        if item.get("warning"):
            warnings.append(item["warning"])

        matched_room = None
        match_type = "none"
        if idx in optimal_assignments:
            room_idx, match_type = optimal_assignments[idx]
            matched_room = normalized_rooms[room_idx]
            if match_type == "fuzzy":
                warnings.append(
                    f"Khớp mờ từ '{detected_code}' sang phòng {matched_room['roomNumber']} — vui lòng kiểm tra lại."
                )

        if matched_room:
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
                delta, is_rollover = compute_meter_delta(old_e, int(reading))
                if is_rollover:
                    if not guided_note or "quay vòng" not in guided_note:
                        warnings.append(
                            f"Phát hiện công tơ quay vòng (từ {int(old_e)} sang {reading}, ước tính +{int(delta)} kWh) — vui lòng xác nhận lại."
                        )
                elif delta < 0:
                    warnings.append(f"Chỉ số mới ({reading}) nhỏ hơn chỉ số cũ ({int(old_e)}).")
                elif delta > 1000:
                    warnings.append(f"Tiêu thụ tăng cao bất thường (+{int(delta)} kWh).")
            else:
                warnings.append("Chưa đọc được chỉ số công tơ điện.")
        else:
            reading_conf = item.get("readingConfidence", 0.0)
            if detected_code and detected_code in assigned_room_codes:
                warnings.append(f"Phòng {assigned_room_codes[detected_code]} bị trùng trong đợt quét.")
            elif not warnings:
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
