"""
Unit tests cho các tối ưu tốc độ Meter OCR:
1. _load_models: ưu tiên PaddleOCR TextRecognition (rec-only), fallback tắt 3 model thừa
   (use_doc_orientation_classify=False, use_doc_unwarping=False, use_textline_orientation=False).
2. _run_paddle_on_bgr & _extract_paddle_texts_scores: hỗ trợ TextRecognition (v3),
   PaddleOCR.predict (v3), PaddleOCR.ocr (v2) và đảm bảo thread-safe bằng _paddle_lock.
3. _recognize_meter_candidates: early-stopping khi đọc đủ 4-5 chữ số với confidence >= 0.92.
4. batch_read_meters (app.py): chạy đa luồng ThreadPoolExecutor cho batch 20-30 ảnh,
   bảo toàn đúng thứ tự ảnh và xử lý lỗi từng ảnh độc lập.
"""
import importlib
import os
import sys
import threading
import time
import types
import unittest
from unittest.mock import MagicMock, patch

AI_SERVICE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if AI_SERVICE_DIR not in sys.path:
    sys.path.insert(0, AI_SERVICE_DIR)

try:
    import numpy as np
except ImportError:  # pragma: no cover - fallback nhẹ khi chạy test ở môi trường chưa cài numpy
    class _MiniArray:
        def __init__(self, shape=(40, 120, 3)):
            self.shape = shape
            self.ndim = len(shape)
            self.size = shape[0] * shape[1] * (shape[2] if len(shape) > 2 else 1)

    np = types.SimpleNamespace(
        ndarray=_MiniArray,
        uint8=int,
        float32=float,
        asarray=lambda x: x if isinstance(x, _MiniArray) else _MiniArray(),
        ascontiguousarray=lambda x: x,
        mean=lambda x: 128.0,
        zeros=lambda shape, dtype=None: _MiniArray(shape),
    )
    sys.modules["numpy"] = np

from meter_ocr import pipeline as meter_pipeline


class _DummyTextRecResultObj:
    def __init__(self, text: str, score: float):
        self.json = {"res": {"rec_text": text, "rec_score": score}}


class TestPaddleOcrOptimizations(unittest.TestCase):
    def _make_blank_pipeline(self, ocr_mode="text_recognition", ocr_engine=None):
        p = object.__new__(meter_pipeline.BatchMeterOcrPipeline)
        p.models_dir = "/tmp"
        p.region_model_path = "/tmp/meter_region.onnx"
        p.digit_model_path = "/tmp/meter_digits.onnx"
        p.digit_classes_path = "/tmp/meter_digits_classes.json"
        p.region_session = None
        p.digit_session = None
        p.digit_classes = [str(i) for i in range(10)]
        p.ocr_engine = ocr_engine
        p.ocr_mode = ocr_mode
        p._paddle_lock = threading.Lock()
        return p

    def test_load_models_prefers_text_recognition(self):
        captured_rec_kwargs = []
        captured_paddle_kwargs = []

        class FakeTextRecognition:
            def __init__(self, **kwargs):
                captured_rec_kwargs.append(kwargs)

        class FakePaddleOCR:
            def __init__(self, **kwargs):
                captured_paddle_kwargs.append(kwargs)

        with patch.object(meter_pipeline, "ort", None), \
             patch.object(meter_pipeline, "TextRecognition", FakeTextRecognition), \
             patch.object(meter_pipeline, "PaddleOCR", FakePaddleOCR), \
             patch.dict(os.environ, {"PADDLE_OCR_MODE": "rec_only", "PADDLE_REC_MODEL_NAME": ""}, clear=False):
            p = meter_pipeline.BatchMeterOcrPipeline("/tmp/nonexistent_models")

        self.assertEqual(p.ocr_mode, "text_recognition")
        self.assertIsInstance(p.ocr_engine, FakeTextRecognition)
        self.assertEqual(len(captured_paddle_kwargs), 0, "Không được khởi tạo PaddleOCR khi TextRecognition đã nạp thành công")
        self.assertEqual(captured_rec_kwargs[0]["device"], "cpu")
        self.assertIs(captured_rec_kwargs[0]["enable_mkldnn"], False)
        self.assertIn("cpu_threads", captured_rec_kwargs[0])

    def test_load_models_passes_custom_rec_model_name(self):
        captured = []

        class FakeTextRecognition:
            def __init__(self, **kwargs):
                captured.append(kwargs)

        with patch.object(meter_pipeline, "ort", None), \
             patch.object(meter_pipeline, "TextRecognition", FakeTextRecognition), \
             patch.object(meter_pipeline, "PaddleOCR", None), \
             patch.dict(os.environ, {"PADDLE_OCR_MODE": "rec_only", "PADDLE_REC_MODEL_NAME": "PP-OCRv6_small_rec"}, clear=False):
            p = meter_pipeline.BatchMeterOcrPipeline("/tmp/nonexistent_models")

        self.assertEqual(p.ocr_mode, "text_recognition")
        self.assertEqual(captured[0]["model_name"], "PP-OCRv6_small_rec")

    def test_load_models_fallback_disables_three_unnecessary_models(self):
        captured_paddle_kwargs = []

        class FakePaddleOCRv3:
            def __init__(self, **kwargs):
                captured_paddle_kwargs.append(kwargs)

        with patch.object(meter_pipeline, "ort", None), \
             patch.object(meter_pipeline, "TextRecognition", None), \
             patch.object(meter_pipeline, "PaddleOCR", FakePaddleOCRv3), \
             patch.dict(os.environ, {"PADDLE_OCR_MODE": "rec_only", "PADDLE_REC_MODEL_NAME": ""}, clear=False):
            p = meter_pipeline.BatchMeterOcrPipeline("/tmp/nonexistent_models")

        self.assertEqual(p.ocr_mode, "paddle_ocr")
        self.assertIsInstance(p.ocr_engine, FakePaddleOCRv3)
        kw = captured_paddle_kwargs[0]
        self.assertIs(kw["use_doc_orientation_classify"], False)
        self.assertIs(kw["use_doc_unwarping"], False)
        self.assertIs(kw["use_textline_orientation"], False)
        self.assertIs(kw["enable_mkldnn"], False)

    def test_load_models_fallback_to_paddleocr_v2_on_type_error(self):
        captured = []

        class FakePaddleOCRv2:
            def __init__(self, **kwargs):
                captured.append(kwargs)
                if "use_doc_orientation_classify" in kwargs:
                    raise TypeError("unexpected keyword argument 'use_doc_orientation_classify'")

        with patch.object(meter_pipeline, "ort", None), \
             patch.object(meter_pipeline, "TextRecognition", None), \
             patch.object(meter_pipeline, "PaddleOCR", FakePaddleOCRv2), \
             patch.dict(os.environ, {"PADDLE_OCR_MODE": "pipeline", "PADDLE_REC_MODEL_NAME": ""}, clear=False):
            p = meter_pipeline.BatchMeterOcrPipeline("/tmp/nonexistent_models")

        self.assertEqual(p.ocr_mode, "paddle_ocr")
        self.assertIs(captured[-1]["use_angle_cls"], False)

    def test_extract_paddle_texts_scores_all_formats(self):
        # 1. TextRecognition v3 dict
        t, s = meter_pipeline._extract_paddle_texts_scores([{"rec_text": "81110", "rec_score": 0.985}])
        self.assertEqual((t, s), (["81110"], [0.985]))

        # 2. TextRecognition v3 object with .json
        t, s = meter_pipeline._extract_paddle_texts_scores([_DummyTextRecResultObj("02796", 0.991)])
        self.assertEqual((t, s), (["02796"], [0.991]))

        # 3. PaddleOCR v3 predict()
        t, s = meter_pipeline._extract_paddle_texts_scores([{"rec_texts": ["96", "901"], "rec_scores": [0.98, 0.96]}])
        self.assertEqual((t, s), (["96", "901"], [0.98, 0.96]))

        # 4. PaddleOCR v2 ocr(det=False)
        t, s = meter_pipeline._extract_paddle_texts_scores([[("22386", 0.97)]])
        self.assertEqual((t, s), (["22386"], [0.97]))

        # 5. PaddleOCR v2 ocr(det=True)
        t, s = meter_pipeline._extract_paddle_texts_scores([[[[[0, 0], [10, 0], [10, 10], [0, 10]], ("00355", 0.99)]]])
        self.assertEqual((t, s), (["00355"], [0.99]))

    def test_run_paddle_on_bgr_text_recognition_and_thread_safety(self):
        active_calls = 0
        overlap_detected = False

        class FakeNonThreadSafeTextRec:
            def predict(self, input=None, batch_size=1):
                nonlocal active_calls, overlap_detected
                active_calls += 1
                if active_calls > 1:
                    overlap_detected = True
                time.sleep(0.02)
                active_calls -= 1
                return [{"rec_text": "05676", "rec_score": 0.976}]

        p = self._make_blank_pipeline("text_recognition", FakeNonThreadSafeTextRec())
        dummy_img = np.zeros((40, 120, 3), dtype=np.uint8)
        results = []

        def worker():
            results.append(p._run_paddle_on_bgr(dummy_img))

        threads = [threading.Thread(target=worker) for _ in range(6)]
        for th in threads:
            th.start()
        for th in threads:
            th.join()

        self.assertFalse(overlap_detected, "_paddle_lock phải ngăn chạy đè trên cùng instance PaddleOCR")
        self.assertEqual(len(results), 6)
        for text, conf in results:
            self.assertEqual(text, "05676")
            self.assertAlmostEqual(conf, 0.976, places=3)

    def test_early_stopping_triggers_on_4_to_5_digits_and_high_conf(self):
        p = self._make_blank_pipeline("text_recognition", MagicMock())
        dummy_variants = [
            np.zeros((40, 120, 3), dtype=np.uint8),
            np.zeros((40, 120, 3), dtype=np.uint8),
            np.zeros((40, 120, 3), dtype=np.uint8),
        ]

        # Biến thể 1 đạt 5 chữ số với conf=0.95 >= 0.92 -> phải dừng sau đúng 1 lần gọi
        with patch.object(meter_pipeline, "build_ocr_variants", return_value=dummy_variants) as mock_var, \
             patch.object(p, "_run_paddle_on_bgr", side_effect=[("81110", 0.95), ("81110", 0.94), ("81110", 0.90)]) as mock_run:
            val, digits, conf, cands = p._recognize_meter_candidates(object())

        mock_var.assert_called_once()
        self.assertTrue(mock_var.call_args.kwargs.get("rec_only"))
        self.assertEqual(mock_run.call_count, 1)
        self.assertEqual(val, 81110)
        self.assertEqual(digits, "81110")
        self.assertAlmostEqual(conf, 0.95, places=3)
        self.assertEqual(len(cands), 1)

        # Biến thể 1 đạt 4 chữ số với conf=0.92 đúng ngưỡng -> dừng sau 1 lần gọi
        with patch.object(meter_pipeline, "build_ocr_variants", return_value=dummy_variants), \
             patch.object(p, "_run_paddle_on_bgr", side_effect=[("1007", 0.92), ("1007", 0.88), ("1007", 0.85)]) as mock_run:
            val, digits, conf, _ = p._recognize_meter_candidates(object())
        self.assertEqual(mock_run.call_count, 1)
        self.assertEqual((val, digits), (1007, "1007"))

    def test_early_stopping_does_not_trigger_on_low_conf_or_bad_length(self):
        p = self._make_blank_pipeline("text_recognition", MagicMock())
        dummy_variants = [
            np.zeros((40, 120, 3), dtype=np.uint8),
            np.zeros((40, 120, 3), dtype=np.uint8),
            np.zeros((40, 120, 3), dtype=np.uint8),
        ]

        # Confidence < 0.92 -> chạy đủ cả 3 biến thể để bầu chọn
        with patch.object(meter_pipeline, "build_ocr_variants", return_value=dummy_variants), \
             patch.object(p, "_run_paddle_on_bgr", side_effect=[("81110", 0.89), ("81110", 0.88), ("81118", 0.85)]) as mock_run:
            val, digits, conf, cands = p._recognize_meter_candidates(object())
        self.assertEqual(mock_run.call_count, 3)
        self.assertEqual(val, 81110)
        self.assertEqual(cands[0]["votes"], 2)

        # Độ dài 3 chữ số hoặc 6 chữ số dù conf=0.99 -> không early-stop để tìm bản 4-5 chữ số
        with patch.object(meter_pipeline, "build_ocr_variants", return_value=dummy_variants), \
             patch.object(p, "_run_paddle_on_bgr", side_effect=[("109", 0.99), ("969012", 0.99), ("96901", 0.95)]) as mock_run:
            val, digits, conf, _ = p._recognize_meter_candidates(object())
        self.assertEqual(mock_run.call_count, 3)
        self.assertEqual((val, digits), (96901, "96901"))

    def test_batch_read_meters_multithreaded_order_speed_and_error_isolation(self):
        # Stub joblib/sklearn nếu môi trường test không cài các thư viện NLP
        stubs = {}
        if "joblib" not in sys.modules:
            fake_joblib = types.ModuleType("joblib")
            fake_joblib.load = lambda path: MagicMock()
            stubs["joblib"] = fake_joblib
        if "sklearn" not in sys.modules:
            fake_sk = types.ModuleType("sklearn")
            fake_fe = types.ModuleType("sklearn.feature_extraction")
            fake_text = types.ModuleType("sklearn.feature_extraction.text")
            fake_text.TfidfVectorizer = MagicMock
            fake_metrics = types.ModuleType("sklearn.metrics")
            fake_pw = types.ModuleType("sklearn.metrics.pairwise")
            fake_pw.cosine_similarity = MagicMock()
            stubs.update({
                "sklearn": fake_sk,
                "sklearn.feature_extraction": fake_fe,
                "sklearn.feature_extraction.text": fake_text,
                "sklearn.metrics": fake_metrics,
                "sklearn.metrics.pairwise": fake_pw,
            })

        with patch.dict(sys.modules, stubs), \
             patch.object(meter_pipeline, "ort", None), \
             patch.object(meter_pipeline, "TextRecognition", None), \
             patch.object(meter_pipeline, "PaddleOCR", None):
            if "app" in sys.modules:
                ai_app = importlib.reload(sys.modules["app"])
            else:
                ai_app = importlib.import_module("app")

        n_images = 24
        per_image_delay = 0.04
        worker_threads_used = set()

        def fake_read_single(img_b64: str):
            worker_threads_used.add(threading.get_ident())
            time.sleep(per_image_delay)
            idx = int(img_b64.split("_")[1])
            if idx == 7:
                raise RuntimeError("corrupt frame")
            room_code = str(101 + idx)
            reading = 1000 + idx * 10
            return {
                "detectedRoomCode": room_code,
                "roomConfidence": 0.99,
                "detectedReading": reading,
                "readingRaw": str(reading),
                "readingConfidence": 0.96,
                "readingCandidates": [],
                "readingEngine": "paddleocr",
                "meterType": "mechanical_roller",
                "redDecimalStripped": False,
                "deskewAngle": 0.0,
                "roomCrop": "",
                "meterCrop": "",
                "warning": None,
            }

        ai_app.BATCH_OCR_WORKERS = 4
        ai_app.meter_ocr_pipeline.ocr_mode = "text_recognition"
        ai_app.meter_ocr_pipeline.ocr_engine = MagicMock()
        ai_app.meter_ocr_pipeline.region_session = MagicMock()

        req = ai_app.BatchMeterReadRequest(
            images=[f"img_{i}" for i in range(n_images)],
            rooms=[
                ai_app.BatchMeterRoomItem(id=i + 1, roomNumber=f"P{101 + i}", oldElectric=950 + i * 10)
                for i in range(n_images)
            ],
        )

        with patch.object(ai_app.meter_ocr_pipeline, "read_single_image", side_effect=fake_read_single):
            t0 = time.perf_counter()
            resp = ai_app.batch_read_meters(req)
            elapsed = time.perf_counter() - t0

        self.assertEqual(resp["total"], n_images)
        self.assertEqual(resp["matchedCount"], n_images - 1)
        self.assertGreater(len(worker_threads_used), 1, "Phải thực thi trên nhiều luồng ThreadPoolExecutor")
        # Tuần tự sẽ mất >= 24 * 0.04 = 0.96s; với 4 luồng phải nhanh hơn rõ rệt (< 0.65s)
        self.assertLess(elapsed, n_images * per_image_delay * 0.7)
        self.assertIn("PaddleOCR-TextRecognition", resp["modelVersion"])
        self.assertIn("processingMs", resp)

        # Kiểm tra đúng thứ tự và cô lập lỗi ở ảnh index=7
        for i, item in enumerate(resp["results"]):
            self.assertEqual(item["index"], i)
            if i == 7:
                self.assertEqual(item["status"], "needs_review")
                self.assertTrue(any("corrupt frame" in w for w in item["warnings"]))
            else:
                self.assertEqual(item["matchedRoomNumber"], f"P{101 + i}")
                self.assertEqual(item["detectedReading"], 1000 + i * 10)
                self.assertEqual(item["status"], "matched")

        health_res = ai_app.health()
        self.assertEqual(health_res["meter_ocr"]["paddle_mode"], "text_recognition")
        self.assertEqual(health_res["meter_ocr"]["batch_workers"], 4)


if __name__ == "__main__":
    unittest.main(verbosity=2)
