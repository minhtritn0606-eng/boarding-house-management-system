"""
Giai đoạn 2a — Tiền xử lý ảnh ROI bằng OpenCV & Phân loại loại công tơ:
- Giải mã / mã hóa ảnh Base64 và cắt khung ROI
- Tự động xoay thẳng góc nghiêng (HoughLinesP Deskew)
- Cắt bỏ ô chữ số thập phân màu đỏ 1/10 kWh (phân đoạn màu HSV)
- Tăng cường tương phản cục bộ (CLAHE), đảo màu công tơ cơ nền đen, nối nét LCD 7-đoạn
- Phân loại công tơ cơ con lăn vs công tơ điện tử LCD 7-đoạn phục vụ Định tuyến Lai Thích nghi
"""
import base64
import io
from typing import List, Optional, Tuple

import numpy as np

try:
    from PIL import Image
except ImportError:
    Image = None

try:
    import cv2
except ImportError:
    cv2 = None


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
