"""
FastAPI AI Microservice tự huấn luyện cho hệ thống Boarding House Management
Chạy độc lập 100% cục bộ (không phụ thuộc Gemini/OpenAI API):
- POST /api/ai/predict-price : Dự đoán giá thuê thị trường Đà Nẵng
- POST /api/ai/moderate      : Kiểm duyệt tin đăng (Spam/Lừa đảo + Phát hiện phá giá ML)
- POST /api/ai/chat-analyze  : Phân loại ý định tiếng Việt + Tìm phòng tương đồng ngữ nghĩa (TF-IDF Cosine)
"""
import json
import os
import unicodedata
from typing import Any, Dict, List, Optional

import joblib
import pandas as pd
from fastapi import FastAPI
from pydantic import BaseModel
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity
from meter_ocr import BatchMeterOcrPipeline, match_batch_to_rooms

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
MODELS_DIR = os.path.join(BASE_DIR, "models")

app = FastAPI(title="Boarding House Self-Trained AI Service", version="1.0.0")


def normalize_vi_text(text: str) -> str:
    text = str(text or "").strip().lower()
    nfkd = unicodedata.normalize("NFD", text)
    no_accent = "".join(c for c in nfkd if unicodedata.category(c) != "Mn").replace("đ", "d")
    return f"{text} {no_accent}"


def load_models():
    price_path = os.path.join(MODELS_DIR, "price_model.joblib")
    spam_path = os.path.join(MODELS_DIR, "spam_model.joblib")
    intent_path = os.path.join(MODELS_DIR, "intent_model.joblib")
    metrics_path = os.path.join(MODELS_DIR, "metrics.json")

    if not (os.path.exists(price_path) and os.path.exists(spam_path) and os.path.exists(intent_path)):
        import train

        train.main()

    price_model = joblib.load(price_path)
    spam_model = joblib.load(spam_path)
    intent_model = joblib.load(intent_path)
    metrics = {}
    if os.path.exists(metrics_path):
        with open(metrics_path, "r", encoding="utf-8") as f:
            metrics = json.load(f)
    return price_model, spam_model, intent_model, metrics


price_model, spam_model, intent_model, model_metrics = load_models()
meter_ocr_pipeline = BatchMeterOcrPipeline(MODELS_DIR)


class PricePredictRequest(BaseModel):
    district: str = "Liên Chiểu"
    roomType: str = "private"
    area: float = 20.0
    amenities: Any = ""


class ModerateRequest(BaseModel):
    title: str = ""
    description: str = ""
    price: float = 0.0
    area: float = 20.0
    district: str = "Liên Chiểu"
    roomType: str = "private"
    amenities: Any = ""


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


def extract_price_features(district: str, room_type: str, area: float, amenities: Any) -> pd.DataFrame:
    if isinstance(amenities, list):
        am_list = [str(a).strip() for a in amenities if str(a).strip()]
        am_text = " ".join(am_list).lower()
    else:
        am_text = str(amenities or "").lower()
        am_list = [x.strip() for x in am_text.split(",") if x.strip()]

    norm_am = normalize_vi_text(am_text)
    has_ac = 1 if ("dieu hoa" in norm_am or "may lanh" in norm_am) else 0
    has_mezzanine = 1 if "gac lung" in norm_am else 0
    has_fridge = 1 if "tu lanh" in norm_am else 0
    has_washer = 1 if "may giat" in norm_am else 0

    clean_district = (district or "Liên Chiểu").strip()
    clean_room_type = (room_type or "private").strip().lower()

    return pd.DataFrame(
        [
            {
                "district": clean_district,
                "room_type": clean_room_type,
                "area": max(8.0, float(area or 20.0)),
                "amenities_count": max(1, len(am_list)),
                "has_ac": has_ac,
                "has_mezzanine": has_mezzanine,
                "has_fridge": has_fridge,
                "has_washer": has_washer,
            }
        ]
    )


@app.get("/health")
def health():
    return {
        "status": "ok",
        "service": "Boarding House Self-Trained AI Service",
        "models_loaded": True,
        "metrics": model_metrics,
    }


@app.post("/api/ai/predict-price")
def predict_price(req: PricePredictRequest):
    df = extract_price_features(req.district, req.roomType, req.area, req.amenities)
    pred = float(price_model.predict(df)[0])
    rounded = int(round(pred / 50000) * 50000)
    return {
        "predictedPrice": rounded,
        "suggestedMin": int(round((rounded * 0.85) / 50000) * 50000),
        "suggestedMax": int(round((rounded * 1.15) / 50000) * 50000),
        "model": "RandomForestRegressor (Self-Trained)",
    }


@app.post("/api/ai/moderate")
def moderate_post(req: ModerateRequest):
    flags: List[str] = []
    additional_risk = 0

    # 1. Dự đoán giá thị trường bằng RandomForestRegressor
    df = extract_price_features(req.district, req.roomType, req.area, req.amenities)
    predicted_price = float(price_model.predict(df)[0])
    actual_price = float(req.price or 0)
    price_deviation_pct = 0.0

    if predicted_price > 0 and actual_price > 0:
        price_deviation_pct = ((actual_price - predicted_price) / predicted_price) * 100.0
        if actual_price < predicted_price * 0.45:
            additional_risk += 35
            flags.append(
                f"Mô hình AI dự đoán giá thị trường ~{predicted_price:,.0f}đ, giá đăng thấp bất thường ({price_deviation_pct:.0f}%)"
            )
        elif actual_price < predicted_price * 0.65:
            additional_risk += 18
            flags.append(
                f"Giá đăng thấp hơn khá nhiều so với mức dự đoán AI (~{predicted_price:,.0f}đ)"
            )

    # 2. Phân loại nội dung spam / lừa đảo bằng TF-IDF + LogisticRegression
    combined_text = f"{req.title} {req.description}".strip()
    norm_text = normalize_vi_text(combined_text)
    spam_proba = float(spam_model.predict_proba([norm_text])[0][1])

    if spam_proba >= 0.75:
        additional_risk += 40
        flags.append(f"Mô hình NLP phát hiện dấu hiệu tin rác / lừa đảo cao ({spam_proba * 100:.0f}%)")
    elif spam_proba >= 0.55:
        additional_risk += 20
        flags.append(f"Mô hình NLP cảnh báo nội dung cần kiểm duyệt ({spam_proba * 100:.0f}%)")

    summary = (
        "; ".join(flags)
        if flags
        else f"Mô hình AI tự huấn luyện đánh giá hợp lệ (giá dự đoán ~{predicted_price:,.0f}đ, xác suất spam {spam_proba * 100:.1f}%)."
    )

    return {
        "predictedPrice": int(round(predicted_price / 50000) * 50000),
        "priceDeviationPct": round(price_deviation_pct, 1),
        "spamProbability": round(spam_proba, 4),
        "additionalRiskScore": min(60, additional_risk),
        "flags": flags,
        "summary": summary,
        "modelVersion": "SelfTrained-ML-v1.0 (RandomForest + TF-IDF LogReg)",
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


@app.post("/api/ai/batch-read-meters")
def batch_read_meters(req: BatchMeterReadRequest):
    raw_results = [meter_ocr_pipeline.read_single_image(img) for img in req.images[:30]]
    rooms_payload = [
        {"id": r.id, "roomNumber": r.roomNumber, "oldElectric": r.oldElectric}
        for r in req.rooms
    ]
    matched = match_batch_to_rooms(raw_results, rooms_payload)
    return {
        "modelsReady": meter_ocr_pipeline.is_ready,
        "aiOffline": False,
        "total": len(matched),
        "matchedCount": sum(1 for m in matched if m["status"] == "matched"),
        "results": matched,
        "modelVersion": "SelfTrained-YOLOv8n + OpenCV-CLAHE + PaddleOCR v2.0",
    }
