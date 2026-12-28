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
import time
import unicodedata
from typing import Any, Dict, List

import joblib
from fastapi import FastAPI
from pydantic import BaseModel
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity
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
    text = str(text or "").strip().lower()
    nfkd = unicodedata.normalize("NFD", text)
    no_accent = "".join(c for c in nfkd if unicodedata.category(c) != "Mn").replace("đ", "d")
    return f"{text} {no_accent}"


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

    # 1. Phân loại ý định bằng Calibrated LinearSVC
    probs = intent_model.predict_proba([norm_query])[0]
    classes = list(intent_model.classes_)
    best_idx = int(probs.argmax())
    intent = str(classes[best_idx])
    confidence = float(probs[best_idx])

    # 2. Xếp hạng phòng tương đồng ngữ nghĩa bằng TF-IDF + Cosine Similarity
    ranked_room_ids: List[int] = []
    if req.rooms:
        corpus = [
            normalize_vi_text(
                f"{r.title} {r.description} {r.district} {r.address} {r.amenities} {int(r.price)} {int(r.area)}m2"
            )
            for r in req.rooms
        ]
        try:
            vec = TfidfVectorizer(ngram_range=(1, 2), min_df=1)
            matrix = vec.fit_transform(corpus + [norm_query])
            sims = cosine_similarity(matrix[-1], matrix[:-1])[0]
            scored = sorted(
                [(req.rooms[i].id, float(sims[i])) for i in range(len(req.rooms))],
                key=lambda x: x[1],
                reverse=True,
            )
            ranked_room_ids = [rid for rid, score in scored[: req.topK] if score > 0.03]
        except Exception:
            ranked_room_ids = []

    return {
        "intent": intent,
        "confidence": round(confidence, 4),
        "rankedRoomIds": ranked_room_ids,
        "modelVersion": "SelfTrained-NLP-v1.0 (Char-TFIDF LinearSVC + Cosine Similarity)",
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
