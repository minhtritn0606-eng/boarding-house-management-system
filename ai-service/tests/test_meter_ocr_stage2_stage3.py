"""
Unit tests cho 4 cải tiến Stage 2 & Stage 3 Meter OCR (v3.3):
1. Lọc trùng hình học x-overlap (> 55%) & phát hiện khoảng trống x-gap (dx > 1.7 * median_dx)
   tự động gọi PaddleOCR dự phòng khi YOLOv8n-Digit bị sót chữ số.
2. Lưu Top-2 xác suất chữ số từ meter_digits.onnx và kết hợp oldElectric sửa chữ số mơ hồ.
3. Hỗ trợ công tơ quay vòng (rollover: 999xx -> 000xx và 99xx -> 00xx) trong tính delta & bầu chọn.
4. Khớp phòng tối ưu toàn cục bằng thuật toán Hungarian (scipy.optimize.linear_sum_assignment)
   thay thế khớp tham lam, đồng thời bảo toàn cảnh báo trùng phòng khi tải ảnh trùng thật.
"""
import os
import sys
import threading
import unittest
from unittest.mock import MagicMock, patch

import numpy as np
from PIL import Image

AI_SERVICE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if AI_SERVICE_DIR not in sys.path:
    sys.path.insert(0, AI_SERVICE_DIR)

from meter_ocr import pipeline as meter_pipeline
from meter_ocr import postprocess as meter_postprocess


def _make_blank_pipeline(digit_session=None, region_session=None, ocr_engine=None):
    p = object.__new__(meter_pipeline.BatchMeterOcrPipeline)
    p.models_dir = "/tmp"
    p.region_model_path = "/tmp/meter_region.onnx"
    p.digit_model_path = "/tmp/meter_digits.onnx"
    p.digit_classes_path = "/tmp/meter_digits_classes.json"
    p.region_session = region_session
    p.digit_session = digit_session
    p.digit_classes = [str(i) for i in range(10)]
    p.ocr_engine = ocr_engine
    p.ocr_mode = "text_recognition" if ocr_engine is not None else "none"
    p._paddle_lock = threading.Lock()
    return p


class TestXOverlapAndXGap(unittest.TestCase):
    def test_filter_x_overlap_removes_duplicate_digit_keeps_higher_conf(self):
        digit_classes = [str(i) for i in range(10)] + ["."]
        dot_labels = {".", ",", "-", "dot", "point", "decimal"}
        # 5 chữ số 0-2-1-9-8 + 1 box đúp trên vị trí chữ số '1' (chồng ngang > 55%, nhưng chiều cao lệch nên 2D NMS có thể bỏ sót)
        dets = [
            {"class_id": 0, "confidence": 0.92, "box": [10, 20, 34, 70], "x_center": 22.0},
            {"class_id": 2, "confidence": 0.91, "box": [38, 20, 62, 70], "x_center": 50.0},
            {"class_id": 1, "confidence": 0.88, "box": [66, 20, 90, 70], "x_center": 78.0},
            {"class_id": 7, "confidence": 0.54, "box": [70, 5, 88, 35], "x_center": 79.0},  # đúp ngang > 55%
            {"class_id": 9, "confidence": 0.90, "box": [94, 20, 118, 70], "x_center": 106.0},
            {"class_id": 8, "confidence": 0.89, "box": [122, 20, 146, 70], "x_center": 134.0},
            {"class_id": 10, "confidence": 0.80, "box": [144, 60, 150, 68], "x_center": 147.0},  # dấu chấm
        ]

        kept = meter_pipeline._filter_x_overlap_dets(dets, digit_classes, dot_labels, overlap_thresh=0.55)
        kept_sorted = sorted(kept, key=lambda d: d["x_center"])
        kept_labels = [digit_classes[d["class_id"]] for d in kept_sorted]
        self.assertEqual(kept_labels, ["0", "2", "1", "9", "8", "."])

    def test_detect_digit_x_gap_cases(self):
        # 5 chữ số đều khoảng cách dx=30 -> không có gap
        even_dets = [
            {"x_center": float(20 + i * 30), "box": [10 + i * 30, 10, 30 + i * 30, 60]}
            for i in range(5)
        ]
        self.assertFalse(meter_pipeline._detect_digit_x_gap(even_dets, gap_ratio=1.7))

        # Sót chữ số ở giữa: x_center = [20, 50, 110, 140] -> dxs = [30, 60, 30], 60 > 1.7 * 30
        gapped_dets = [
            {"x_center": 20.0, "box": [10, 10, 30, 60]},
            {"x_center": 50.0, "box": [40, 10, 60, 60]},
            {"x_center": 110.0, "box": [100, 10, 120, 60]},
            {"x_center": 140.0, "box": [130, 10, 150, 60]},
        ]
        self.assertTrue(meter_pipeline._detect_digit_x_gap(gapped_dets, gap_ratio=1.7))

        # Trường hợp 2 chữ số cách quá xa (> 2.4 * median_width) -> có gap
        two_far = [
            {"x_center": 20.0, "box": [10, 10, 30, 60]},
            {"x_center": 95.0, "box": [85, 10, 105, 60]},
        ]
        self.assertTrue(meter_pipeline._detect_digit_x_gap(two_far, gap_ratio=1.7))

        # Trường hợp 2 chữ số liền nhau bình thường -> không có gap
        two_near = [
            {"x_center": 20.0, "box": [10, 10, 30, 60]},
            {"x_center": 48.0, "box": [38, 10, 58, 60]},
        ]
        self.assertFalse(meter_pipeline._detect_digit_x_gap(two_near, gap_ratio=1.7))

    def test_read_single_image_triggers_paddle_fallback_when_yolo_has_x_gap(self):
        p = _make_blank_pipeline(
            digit_session=MagicMock(),
            region_session=MagicMock(),
            ocr_engine=MagicMock(),
        )
        bright_img = Image.new("RGB", (300, 120), color=(220, 225, 220))
        fake_regions = [{"class_id": 0, "confidence": 0.96, "box": [10, 10, 290, 110], "x_center": 150.0}]
        # YOLOv8n-Digit đọc được 4 chữ số độ tin cậy cao 0.91 nhưng bị x-gap (selectedHasGap=True)
        yolo_gapped_cands = [
            {
                "value": 298,
                "digits": "0298",
                "raw": "0298",
                "votes": 2,
                "confidence": 0.91,
                "avgConfidence": 0.91,
                "engine": "yolov8_digit",
                "hasGap": True,
                "selectedHasGap": True,
            }
        ]
        paddle_cands = [
            {
                "value": 2198,
                "digits": "02198",
                "raw": "02198",
                "votes": 2,
                "confidence": 0.95,
                "avgConfidence": 0.94,
            }
        ]

        with patch.object(meter_pipeline, "_decode_base64_image", return_value=bright_img), \
             patch.object(meter_pipeline, "_run_yolov8_onnx", return_value=fake_regions), \
             patch.object(p, "_recognize_meter_with_yolo_digits", return_value=(298, "0298", 0.91, yolo_gapped_cands)), \
             patch.object(p, "_recognize_meter_candidates", return_value=(2198, "02198", 0.95, paddle_cands)) as mock_paddle:
            res = p.read_single_image("dummy_b64")

        mock_paddle.assert_called_once()
        self.assertEqual(res["detectedReading"], 2198)
        self.assertEqual(res["readingRaw"], "02198")
        self.assertEqual(res["readingEngine"], "hybrid_lcd_paddle")


class TestTop2DigitProbabilities(unittest.TestCase):
    def test_run_yolov8_onnx_extracts_top2_class_and_confidence(self):
        # Tensor đầu ra ONNX chuẩn YOLOv8: [1, 4 + 10, N] (N > 14 như [1, 14, 2100])
        out = np.zeros((1, 14, 20), dtype=np.float32)
        # Box 0: tâm (100, 160), w=40, h=80 -> Top1 lớp 7 (0.68), Top2 lớp 1 (0.34)
        out[0, :4, 0] = [100.0, 160.0, 40.0, 80.0]
        out[0, 4 + 7, 0] = 0.68
        out[0, 4 + 1, 0] = 0.34
        # Box 1: tâm (200, 160), w=40, h=80 -> Top1 lớp 9 (0.94), Top2 lớp 8 (0.06)
        out[0, :4, 1] = [200.0, 160.0, 40.0, 80.0]
        out[0, 4 + 9, 1] = 0.94
        out[0, 4 + 8, 1] = 0.06

        fake_meta = MagicMock()
        fake_meta.name = "images"
        fake_meta.shape = [1, 3, 320, 320]
        fake_session = MagicMock()
        fake_session.get_inputs.return_value = [fake_meta]
        fake_session.run.return_value = [out]

        pil_img = Image.new("RGB", (320, 320), color=(200, 200, 200))
        dets = meter_pipeline._run_yolov8_onnx(fake_session, pil_img, img_size=320, conf_thresh=0.25)
        dets.sort(key=lambda d: d["x_center"])

        self.assertEqual(len(dets), 2)
        self.assertEqual(dets[0]["class_id"], 7)
        self.assertAlmostEqual(dets[0]["confidence"], 0.68, places=2)
        self.assertEqual(dets[0]["alt_class_id"], 1)
        self.assertAlmostEqual(dets[0]["alt_confidence"], 0.34, places=2)
        self.assertEqual(dets[1]["class_id"], 9)
        self.assertEqual(dets[1]["alt_class_id"], 8)
        self.assertAlmostEqual(dets[1]["alt_confidence"], 0.06, places=2)

    def test_run_yolo_digits_once_generates_top2_candidates(self):
        p = _make_blank_pipeline(digit_session=MagicMock())
        # 02798 trong đó chữ số thứ 3 (7) mơ hồ với 1 (conf=0.66, alt=0.33), kèm 1 box trùng ngang cần lọc bỏ
        fake_dets = [
            {"class_id": 0, "confidence": 0.94, "alt_class_id": 8, "alt_confidence": 0.04, "box": [10, 20, 34, 70], "x_center": 22.0},
            {"class_id": 2, "confidence": 0.92, "alt_class_id": 7, "alt_confidence": 0.05, "box": [40, 20, 64, 70], "x_center": 52.0},
            {"class_id": 7, "confidence": 0.66, "alt_class_id": 1, "alt_confidence": 0.33, "box": [70, 20, 94, 70], "x_center": 82.0},
            {"class_id": 7, "confidence": 0.41, "alt_class_id": 1, "alt_confidence": 0.20, "box": [74, 22, 92, 66], "x_center": 83.0},
            {"class_id": 9, "confidence": 0.91, "alt_class_id": 8, "alt_confidence": 0.08, "box": [100, 20, 124, 70], "x_center": 112.0},
            {"class_id": 8, "confidence": 0.90, "alt_class_id": 0, "alt_confidence": 0.07, "box": [130, 20, 154, 70], "x_center": 142.0},
        ]

        with patch.object(meter_pipeline, "_run_yolov8_onnx", return_value=fake_dets):
            val, digits_str, avg_conf, meta = p._run_yolo_digits_once(Image.new("RGB", (180, 90)))

        self.assertEqual(val, 2798)
        self.assertEqual(digits_str, "02798")
        self.assertFalse(meta["has_gap"])
        alt_vals = [c["value"] for c in meta["alt_candidates"]]
        self.assertIn(2198, alt_vals)
        self.assertEqual(meta["alt_candidates"][0]["engine"], "yolov8_digit_top2")

    def test_select_reading_corrects_ambiguous_digit_using_top2_and_old_electric(self):
        # Trường hợp 1: Nhầm 1 -> 7 khiến delta = +678 kWh (vùng nghi ngờ 600..1000), Top-2 có 2198 (+78 kWh)
        cands = [
            {"value": 2798, "digits": "02798", "votes": 2, "confidence": 0.72, "engine": "yolov8_digit"},
            {"value": 2198, "digits": "02198", "votes": 1, "confidence": 0.65, "engine": "yolov8_digit_top2"},
        ]
        val, conf, note = meter_pipeline.select_reading_with_previous_meter(2798, 0.72, cands, old_electric=2120)
        self.assertEqual(val, 2198)
        self.assertIsNotNone(note)
        self.assertIn("Top-2", note)

        # Trường hợp 2: Nhầm 1 -> 0 khiến 2098 < old_electric (2120), Top-2 có 2198 (+78 kWh)
        cands_neg = [
            {"value": 2098, "digits": "02098", "votes": 2, "confidence": 0.74, "engine": "yolov8_digit"},
            {"value": 2198, "digits": "02198", "votes": 1, "confidence": 0.62, "engine": "yolov8_digit_top2"},
        ]
        val2, _, note2 = meter_pipeline.select_reading_with_previous_meter(2098, 0.74, cands_neg, old_electric=2120)
        self.assertEqual(val2, 2198)
        self.assertIsNotNone(note2)

        # Trường hợp 3: Giá trị mặc định đã hợp lý (2198, +78 kWh) -> giữ nguyên
        cands_ok = [
            {"value": 2198, "digits": "02198", "votes": 2, "confidence": 0.82, "engine": "yolov8_digit"},
            {"value": 2798, "digits": "02798", "votes": 1, "confidence": 0.60, "engine": "yolov8_digit_top2"},
        ]
        val3, _, note3 = meter_pipeline.select_reading_with_previous_meter(2198, 0.82, cands_ok, old_electric=2120)
        self.assertEqual(val3, 2198)
        self.assertIsNone(note3)


class TestMeterRollover(unittest.TestCase):
    def test_compute_meter_delta_handles_5_digit_and_4_digit_rollover(self):
        # Công tơ 5 chữ số quay vòng 99920 -> 00065 (+145 kWh)
        self.assertEqual(meter_pipeline.compute_meter_delta(99920, 65), (145.0, True))
        self.assertEqual(meter_pipeline.compute_meter_delta(99990, 0), (10.0, True))
        # Công tơ 4 chữ số quay vòng 9940 -> 0080 (+140 kWh)
        self.assertEqual(meter_pipeline.compute_meter_delta(9940, 80), (140.0, True))
        # Giảm bất thường ở giữa dải (KHÔNG phải quay vòng)
        self.assertEqual(meter_pipeline.compute_meter_delta(5000, 4900), (-100.0, False))
        # Tiêu thụ bình thường
        self.assertEqual(meter_pipeline.compute_meter_delta(1200, 1350), (150.0, False))

    def test_select_reading_and_match_batch_with_rollover(self):
        # Ứng viên quay vòng 00065 phải được chọn thay vì giá trị đọc lỗi 9865
        cands = [
            {"value": 9865, "digits": "09865", "votes": 1, "confidence": 0.70, "engine": "yolov8_digit"},
            {"value": 65, "digits": "00065", "votes": 1, "confidence": 0.90, "engine": "paddleocr"},
        ]
        val, _, note = meter_pipeline.select_reading_with_previous_meter(9865, 0.70, cands, old_electric=99920)
        self.assertEqual(val, 65)
        self.assertIsNotNone(note)
        self.assertIn("quay vòng", note)

        # Kiểm tra match_batch_to_rooms không báo lỗi 'nhỏ hơn chỉ số cũ' mà báo cảnh báo xác nhận quay vòng
        rooms = [{"id": 1, "roomNumber": "P101", "oldElectric": 99920}]
        ocr_results = [
            {
                "detectedRoomCode": "101",
                "roomConfidence": 0.96,
                "detectedReading": 65,
                "readingRaw": "00065",
                "readingConfidence": 0.94,
                "readingCandidates": [],
                "readingEngine": "yolov8_digit",
                "meterType": "electronic_lcd",
            }
        ]
        matched = meter_pipeline.match_batch_to_rooms(ocr_results, rooms)
        self.assertEqual(matched[0]["matchedRoomNumber"], "P101")
        self.assertEqual(matched[0]["detectedReading"], 65)
        self.assertEqual(matched[0]["status"], "warning")
        self.assertTrue(any("quay vòng" in w and "+145 kWh" in w for w in matched[0]["warnings"]))
        self.assertFalse(any("nhỏ hơn chỉ số cũ" in w for w in matched[0]["warnings"]))


class TestHungarianRoomMatching(unittest.TestCase):
    def test_hungarian_resolves_greedy_collision_globally(self):
        # Tình huống điển hình làm thuật toán tham lam (Greedy) gán sai cả 2 phòng:
        # Ảnh 0 là phòng 102 (chỉ số 2580) nhưng nhãn mờ đọc nhầm thành "101" (conf=0.55)
        # Ảnh 1 là phòng 101 thật (chỉ số 1090, conf=0.98)
        rooms = [
            {"id": 1, "roomNumber": "P101", "oldElectric": 1000},
            {"id": 2, "roomNumber": "P102", "oldElectric": 2500},
        ]
        ocr_results = [
            {
                "detectedRoomCode": "101",
                "roomConfidence": 0.55,
                "detectedReading": 2580,
                "readingRaw": "02580",
                "readingConfidence": 0.93,
                "readingCandidates": [],
                "readingEngine": "yolov8_digit",
                "meterType": "electronic_lcd",
            },
            {
                "detectedRoomCode": "101",
                "roomConfidence": 0.98,
                "detectedReading": 1090,
                "readingRaw": "01090",
                "readingConfidence": 0.95,
                "readingCandidates": [],
                "readingEngine": "yolov8_digit",
                "meterType": "electronic_lcd",
            },
        ]

        res = meter_pipeline.match_batch_to_rooms(ocr_results, rooms)
        self.assertEqual(res[0]["matchedRoomNumber"], "P102")
        self.assertEqual(res[0]["matchType"], "fuzzy")
        self.assertEqual(res[0]["detectedReading"], 2580)

        self.assertEqual(res[1]["matchedRoomNumber"], "P101")
        self.assertEqual(res[1]["matchType"], "exact")
        self.assertEqual(res[1]["detectedReading"], 1090)
        self.assertEqual(res[1]["status"], "matched")

    def test_hungarian_preserves_duplicate_warning_on_true_duplicate_photo(self):
        # Người dùng chụp/tải trùng 2 ảnh của cùng phòng P101 khi P102 cũng có trong CSDL
        rooms = [
            {"id": 1, "roomNumber": "P101", "oldElectric": 1000},
            {"id": 2, "roomNumber": "P102", "oldElectric": 1200},
        ]
        ocr_results = [
            {
                "detectedRoomCode": "101",
                "roomConfidence": 0.95,
                "detectedReading": 1050,
                "readingRaw": "01050",
                "readingConfidence": 0.95,
                "readingCandidates": [],
                "readingEngine": "yolov8_digit",
                "meterType": "electronic_lcd",
            },
            {
                "detectedRoomCode": "101",
                "roomConfidence": 0.92,
                "detectedReading": 1050,
                "readingRaw": "01050",
                "readingConfidence": 0.94,
                "readingCandidates": [],
                "readingEngine": "yolov8_digit",
                "meterType": "electronic_lcd",
            },
        ]

        res = meter_pipeline.match_batch_to_rooms(ocr_results, rooms)
        self.assertEqual(res[0]["matchedRoomNumber"], "P101")
        self.assertEqual(res[0]["status"], "matched")
        # Ảnh 1 phải bị để trống (needs_review) và báo trùng phòng P101, không bị gán nhầm sang P102
        self.assertEqual(res[1]["matchedRoomNumber"], "")
        self.assertEqual(res[1]["status"], "needs_review")
        self.assertTrue(any("P101 bị trùng" in w for w in res[1]["warnings"]))

    def test_hungarian_assigns_two_ambiguous_fuzzy_rooms_using_old_electric(self):
        rooms = [
            {"id": 1, "roomNumber": "P101", "oldElectric": 1000},
            {"id": 2, "roomNumber": "P102", "oldElectric": 2500},
        ]
        # Cả 2 ảnh đều bị mờ chữ số cuối thành "108" (khoảng cách Levenshtein = 1 tới cả 101 và 102)
        ocr_results = [
            {
                "detectedRoomCode": "108",
                "roomConfidence": 0.80,
                "detectedReading": 2560,
                "readingRaw": "02560",
                "readingConfidence": 0.94,
                "readingCandidates": [],
            },
            {
                "detectedRoomCode": "108",
                "roomConfidence": 0.80,
                "detectedReading": 1060,
                "readingRaw": "01060",
                "readingConfidence": 0.94,
                "readingCandidates": [],
            },
        ]
        res = meter_pipeline.match_batch_to_rooms(ocr_results, rooms)
        self.assertEqual(res[0]["matchedRoomNumber"], "P102")
        self.assertEqual(res[1]["matchedRoomNumber"], "P101")

    def test_fallback_without_scipy_still_resolves_greedy_collision(self):
        rooms = [
            {"id": 1, "roomNumber": "P101", "oldElectric": 1000},
            {"id": 2, "roomNumber": "P102", "oldElectric": 2500},
        ]
        ocr_results = [
            {
                "detectedRoomCode": "101",
                "roomConfidence": 0.55,
                "detectedReading": 2580,
                "readingRaw": "02580",
                "readingConfidence": 0.93,
                "readingCandidates": [],
            },
            {
                "detectedRoomCode": "101",
                "roomConfidence": 0.98,
                "detectedReading": 1090,
                "readingRaw": "01090",
                "readingConfidence": 0.95,
                "readingCandidates": [],
            },
        ]
        with patch.object(meter_postprocess, "linear_sum_assignment", None):
            res = meter_pipeline.match_batch_to_rooms(ocr_results, rooms)
        self.assertEqual(res[0]["matchedRoomNumber"], "P102")
        self.assertEqual(res[1]["matchedRoomNumber"], "P101")


if __name__ == "__main__":
    unittest.main(verbosity=2)
