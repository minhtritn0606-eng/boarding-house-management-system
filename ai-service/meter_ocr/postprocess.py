"""
Giai đoạn 2b & Giai đoạn 3 — Lọc hình học chữ số, Hậu xử lý & Khớp phòng tối ưu:
- Chuẩn hóa mã phòng, chỉ số điện & khoảng cách Levenshtein
- Lọc trùng hình học theo trục ngang (x-overlap > 55%) & phát hiện sót chữ số (x-gap > 1.7x median_dx)
- Sinh ứng viên thay thế từ Top-2 xác suất chữ số (hiệu chuẩn theo đầu ra sigmoid YOLOv8)
- Hỗ trợ công tơ quay vòng (5 chữ số 999xx -> 000xx và 4 chữ số 99xx -> 00xx)
- Bầu chọn chỉ số điện theo ràng buộc chỉ số tháng trước (oldElectric)
- Khớp phòng tối ưu toàn cục bằng thuật toán Hungarian (scipy.optimize.linear_sum_assignment)
"""
import re
from typing import Any, Dict, List, Optional, Tuple

import numpy as np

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
