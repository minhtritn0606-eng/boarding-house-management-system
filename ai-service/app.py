"""
FastAPI AI Microservice tự huấn luyện cho hệ thống Boarding House Management
Chạy độc lập 100% cục bộ (không phụ thuộc Gemini/OpenAI API):
- GET  /health                   : Kiểm tra trạng thái nạp mô hình NLP & Meter OCR
- POST /api/ai/chat-analyze      : Phân loại ý định tiếng Việt (CalibratedLinearSVC) + Xếp hạng phòng (TF-IDF Cosine)
- POST /api/ai/batch-read-meters : Đọc chỉ số điện & mã phòng hàng loạt (YOLOv8n-Region + Adaptive Hybrid YOLOv8n-Digit / PaddleOCR)
"""
from concurrent.futures import ThreadPoolExecutor
import json
import os
import re
import time
import unicodedata
from typing import Any, Dict, List

import joblib
from fastapi import FastAPI
from pydantic import BaseModel
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity
from sklearn.pipeline import FeatureUnion
from meter_ocr import BatchMeterOcrPipeline, match_batch_to_rooms

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
MODELS_DIR = os.path.join(BASE_DIR, "models")


def _resolve_batch_workers() -> int:
    raw = os.environ.get("METER_OCR_WORKERS", "").strip()
    if raw.isdigit() and int(raw) >= 1:
        return min(8, int(raw))
    return max(2, min(4, os.cpu_count() or 2))


BATCH_OCR_WORKERS = _resolve_batch_workers()

app = FastAPI(title="Boarding House Self-Trained AI Service", version="1.0.0")


def normalize_vi_text(text: str) -> str:
    cleaned = re.sub(r"[^\w\s.,]", " ", str(text or "").strip().lower())
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    nfkd = unicodedata.normalize("NFD", cleaned)
    no_accent = "".join(c for c in nfkd if unicodedata.category(c) != "Mn").replace("đ", "d")
    return f"{cleaned} {no_accent}".strip()


def load_models():
    intent_path = os.path.join(MODELS_DIR, "intent_model.joblib")
    metrics_path = os.path.join(MODELS_DIR, "metrics.json")

    if not os.path.exists(intent_path):
        import train

        train.main()

    intent_model = joblib.load(intent_path)
    metrics = {}
    if os.path.exists(metrics_path):
        with open(metrics_path, "r", encoding="utf-8") as f:
            metrics = json.load(f)
    return intent_model, metrics


intent_model, model_metrics = load_models()
meter_ocr_pipeline = BatchMeterOcrPipeline(MODELS_DIR)


class ChatRoomItem(BaseModel):
    id: int
    title: str = ""
    description: str = ""
    price: float = 0.0
    area: float = 20.0
    district: str = ""
    address: str = ""
    amenities: str = ""


class ChatAnalyzeRequest(BaseModel):
    message: str
    rooms: List[ChatRoomItem] = []
    topK: int = 5


def _build_meter_ocr_model_version() -> str:
    paddle_tag = (
        "PaddleOCR-TextRecognition"
        if meter_ocr_pipeline.ocr_mode == "text_recognition"
        else "PaddleOCR"
    )
    if meter_ocr_pipeline.digit_session is not None:
        n_cls = len(meter_ocr_pipeline.digit_classes)
        return f"SelfTrained-YOLOv8n-Region + Adaptive Hybrid (YOLOv8n-Digit {n_cls} lớp / {paddle_tag}) v3.3"
    return f"SelfTrained-YOLOv8n + OpenCV-CLAHE + {paddle_tag} v2.1"


@app.get("/health")
def health():
    return {
        "status": "ok",
        "service": "Boarding House Self-Trained AI Service",
        "models_loaded": True,
        "meter_ocr": {
            "region_ready": meter_ocr_pipeline.region_session is not None,
            "digit_ready": meter_ocr_pipeline.digit_session is not None,
            "digit_classes_count": len(meter_ocr_pipeline.digit_classes),
            "paddle_ready": meter_ocr_pipeline.ocr_engine is not None,
            "paddle_mode": meter_ocr_pipeline.ocr_mode,
            "batch_workers": BATCH_OCR_WORKERS,
            "model_version": _build_meter_ocr_model_version(),
        },
        "metrics": model_metrics,
    }


@app.post("/api/ai/chat-analyze")
def analyze_chat(req: ChatAnalyzeRequest):
    norm_query = normalize_vi_text(req.message)

    # 1. Phân loại ý định bằng Word+Char TF-IDF + Calibrated LinearSVC (v2.0, 9 lớp gồm out_of_scope)
    probs = intent_model.predict_proba([norm_query])[0]
    classes = list(intent_model.classes_)
    sorted_indices = probs.argsort()[::-1]
    best_idx = int(sorted_indices[0])
    second_idx = int(sorted_indices[1]) if len(sorted_indices) > 1 else best_idx
    intent = str(classes[best_idx])
    confidence = float(probs[best_idx])
    second_intent = str(classes[second_idx])
    second_confidence = float(probs[second_idx])

    # 2. Xếp hạng phòng tương đồng ngữ nghĩa bằng Word + Char-wb TF-IDF Cosine (ưu tiên tiêu đề, địa chỉ, tiện ích)
    ranked_room_ids: List[int] = []
    ranked_scores: Dict[int, float] = {}
    if req.rooms:
        corpus = [
            normalize_vi_text(
                f"{r.title} {r.title} {r.district} {r.district} {r.address} {r.address} "
                f"{r.amenities} {r.amenities} {r.description} {int(r.price)} {int(r.area)}m2"
            )
            for r in req.rooms
        ]
        try:
            ranker = FeatureUnion(
                transformer_list=[
                    ("word", TfidfVectorizer(analyzer="word", ngram_range=(1, 2), sublinear_tf=True, min_df=1)),
                    ("char", TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5), sublinear_tf=True, min_df=1)),
                ],
                transformer_weights={"word": 1.3, "char": 0.7},
            )
            matrix = ranker.fit_transform(corpus + [norm_query])
            sims = cosine_similarity(matrix[-1], matrix[:-1])[0]
            scored = sorted(
                [(req.rooms[i].id, float(sims[i])) for i in range(len(req.rooms))],
                key=lambda x: x[1],
                reverse=True,
            )
            for rid, score in scored[: req.topK]:
                if score > 0.04:
                    ranked_room_ids.append(rid)
                    ranked_scores[rid] = round(score, 4)
        except Exception:
            ranked_room_ids = []

    selected_model = (model_metrics.get("intent_model") or {}).get("selected_model", "CalibratedLinearSVC")
    return {
        "intent": intent,
        "confidence": round(confidence, 4),
        "secondIntent": second_intent,
        "secondConfidence": round(second_confidence, 4),
        "rankedRoomIds": ranked_room_ids,
        "rankedScores": ranked_scores,
        "modelVersion": f"SelfTrained-NLP-v2.0 (Word+Char TF-IDF {selected_model} + Semantic Ranking)",
    }


class BatchMeterRoomItem(BaseModel):
    id: Any
    roomNumber: str = ""
    oldElectric: float = 0.0


class BatchMeterReadRequest(BaseModel):
    images: List[str] = []
    rooms: List[BatchMeterRoomItem] = []


def _read_single_image_safe(image_b64: str) -> Dict[str, Any]:
    try:
        return meter_ocr_pipeline.read_single_image(image_b64)
    except Exception as err:
        return meter_ocr_pipeline._error_result(f"Lỗi xử lý ảnh công tơ: {err}")


@app.post("/api/ai/batch-read-meters")
def batch_read_meters(req: BatchMeterReadRequest):
    t0 = time.perf_counter()
    images = req.images[:30]
    if len(images) <= 1:
        raw_results = [_read_single_image_safe(img) for img in images]
    else:
        max_workers = min(BATCH_OCR_WORKERS, len(images))
        with ThreadPoolExecutor(max_workers=max_workers) as executor:
            raw_results = list(executor.map(_read_single_image_safe, images))

    rooms_payload = [
        {"id": r.id, "roomNumber": r.roomNumber, "oldElectric": r.oldElectric}
        for r in req.rooms
    ]
    matched = match_batch_to_rooms(raw_results, rooms_payload)
    model_version = _build_meter_ocr_model_version()
    return {
        "modelsReady": meter_ocr_pipeline.is_ready,
        "aiOffline": False,
        "total": len(matched),
        "matchedCount": sum(1 for m in matched if m["status"] == "matched"),
        "processingMs": round((time.perf_counter() - t0) * 1000.0, 1),
        "results": matched,
        "modelVersion": model_version,
    }
