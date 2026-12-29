"""
Pipeline 3 giai đoạn tự chủ (Self-hosted Computer Vision) đọc Số phòng & Chỉ số điện (v3.3):
- Giai đoạn 1 (Object Detection — YOLOv8n-Region ONNX):
    Khoanh vùng độc lập `0: meter_reading` (dãy số điện) và `1: room_label` (số phòng).
- Giai đoạn 2 (Tiền xử lý OpenCV + Định tuyến Lai Thích nghi):
    + Công tơ ĐIỆN TỬ LCD 7-đoạn: ưu tiên YOLOv8n-Digit ONNX (11 lớp 0..9, '.') + lọc x-overlap/x-gap + Top-2.
    + Công tơ CƠ CON LĂN & nhãn số phòng: OpenCV (Deskew + HSV + CLAHE) + PaddleOCR TextRecognition (rec-only).
- Giai đoạn 3 (Hậu xử lý & Nghiệp vụ — xem `postprocess.py`):
    Đối chiếu chỉ số tháng trước (oldElectric), hỗ trợ công tơ quay vòng & khớp phòng tối ưu Hungarian.
"""
from collections.abc import Mapping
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

# Nạp paddleocr đúng 1 lần duy nhất để tránh lỗi PDX reinitialization trên PaddleOCR v3 / Linux
PaddleOCR = None
TextRecognition = None
try:
    import paddleocr as _paddleocr_mod

    PaddleOCR = getattr(_paddleocr_mod, "PaddleOCR", None)
    TextRecognition = getattr(_paddleocr_mod, "TextRecognition", None)
except Exception as _paddle_import_err:
    print(f"[MeterOCR] Không thể nạp paddleocr (sẽ chạy bằng YOLOv8n-Digit): {_paddle_import_err}")

from .preprocess import (
    _crop_box,
    _decode_base64_image,
    _encode_crop_to_data_url,
    _pad_and_upscale,
    build_ocr_variants,
    classify_meter_type,
    deskew_roi,
    pad_roi_for_digits,
    preprocess_roi_clahe,
    strip_red_decimal_tail,
)
from .postprocess import (
    OCR_DIGIT_CONFUSION,
    _build_top2_digit_candidates,
    _detect_digit_x_gap,
    _filter_x_overlap_dets,
    _reading_plausibility_for_room,
    _solve_optimal_room_assignment,
    clean_meter_reading,
    compute_meter_delta,
    levenshtein_distance,
    linear_sum_assignment,
    match_batch_to_rooms,
    normalize_room_code,
    select_reading_with_previous_meter,
)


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
