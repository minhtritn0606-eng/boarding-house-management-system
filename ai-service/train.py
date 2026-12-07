"""
Script huấn luyện và đánh giá 3 mô hình AI tự xây dựng cho hệ thống Boarding House:
1. Mô hình dự đoán giá thuê phòng trọ Đà Nẵng (RandomForestRegressor)
2. Mô hình phân loại bài đăng hợp lệ vs spam/lừa đảo (TF-IDF + LogisticRegression)
3. Mô hình phân loại ý định Chatbot tiếng Việt (Char-ngram TF-IDF + Calibrated LinearSVC)
"""
import json
import os
import unicodedata
from datetime import datetime

import joblib
import pandas as pd
from sklearn.calibration import CalibratedClassifierCV
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import RandomForestRegressor
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    accuracy_score,
    f1_score,
    mean_absolute_error,
    precision_score,
    r2_score,
    recall_score,
    root_mean_squared_error,
)
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder
from sklearn.svm import LinearSVC

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATASET_DIR = os.path.join(BASE_DIR, "dataset")
MODELS_DIR = os.path.join(BASE_DIR, "models")
os.makedirs(MODELS_DIR, exist_ok=True)


def normalize_vi_text(text: str) -> str:
    text = str(text or "").strip().lower()
    # Giữ nguyên bản có dấu + bổ sung bản không dấu để mô hình hiểu cả 2 cách gõ
    nfkd = unicodedata.normalize("NFD", text)
    no_accent = "".join(c for c in nfkd if unicodedata.category(c) != "Mn").replace("đ", "d")
    return f"{text} {no_accent}"


def ensure_datasets():
    price_csv = os.path.join(DATASET_DIR, "room_prices_danang.csv")
    mod_csv = os.path.join(DATASET_DIR, "moderation_posts.csv")
    if not os.path.exists(price_csv) or not os.path.exists(mod_csv):
        from dataset.build_datasets import build_moderation_dataset, build_price_dataset

        build_price_dataset()
        build_moderation_dataset()


def train_price_model():
    df = pd.read_csv(os.path.join(DATASET_DIR, "room_prices_danang.csv"))
    features = [
        "district",
        "room_type",
        "area",
        "amenities_count",
        "has_ac",
        "has_mezzanine",
        "has_fridge",
        "has_washer",
    ]
    X = df[features]
    y = df["price"]

    X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42)

    preprocessor = ColumnTransformer(
        transformers=[
            ("cat", OneHotEncoder(handle_unknown="ignore"), ["district", "room_type"]),
            (
                "num",
                "passthrough",
                ["area", "amenities_count", "has_ac", "has_mezzanine", "has_fridge", "has_washer"],
            ),
        ]
    )

    pipeline = Pipeline(
        steps=[
            ("preprocessor", preprocessor),
            ("regressor", RandomForestRegressor(n_estimators=180, max_depth=14, random_state=42)),
        ]
    )
    pipeline.fit(X_train, y_train)
    preds = pipeline.predict(X_test)

    mae = float(mean_absolute_error(y_test, preds))
    rmse = float(root_mean_squared_error(y_test, preds))
    r2 = float(r2_score(y_test, preds))

    out_path = os.path.join(MODELS_DIR, "price_model.joblib")
    joblib.dump(pipeline, out_path)

    print(f"[1/3] Price Model (RandomForest) -> MAE: {mae:,.0f} VND | RMSE: {rmse:,.0f} VND | R2: {r2:.4f}")
    return {
        "algorithm": "RandomForestRegressor",
        "dataset_size": int(len(df)),
        "mae_vnd": round(mae),
        "rmse_vnd": round(rmse),
        "r2_score": round(r2, 4),
    }


def train_spam_model():
    df = pd.read_csv(os.path.join(DATASET_DIR, "moderation_posts.csv"))
    X = df["text"].apply(normalize_vi_text)
    y = df["label"]

    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.2, random_state=42, stratify=y
    )

    pipeline = Pipeline(
        steps=[
            ("tfidf", TfidfVectorizer(ngram_range=(1, 2), min_df=1, max_features=6000)),
            ("clf", LogisticRegression(C=3.0, max_iter=1000, random_state=42)),
        ]
    )
    pipeline.fit(X_train, y_train)
    preds = pipeline.predict(X_test)

    acc = float(accuracy_score(y_test, preds))
    prec = float(precision_score(y_test, preds, zero_division=0))
    rec = float(recall_score(y_test, preds, zero_division=0))
    f1 = float(f1_score(y_test, preds, zero_division=0))

    out_path = os.path.join(MODELS_DIR, "spam_model.joblib")
    joblib.dump(pipeline, out_path)

    print(f"[2/3] Spam/Scam Model (TF-IDF + LogReg) -> Acc: {acc:.4f} | Prec: {prec:.4f} | Rec: {rec:.4f} | F1: {f1:.4f}")
    return {
        "algorithm": "TF-IDF + LogisticRegression",
        "dataset_size": int(len(df)),
        "accuracy": round(acc, 4),
        "precision": round(prec, 4),
        "recall": round(rec, 4),
        "f1_score": round(f1, 4),
    }


def train_intent_model():
    with open(os.path.join(DATASET_DIR, "chatbot_intents.json"), "r", encoding="utf-8") as f:
        data = json.load(f)

    texts = []
    labels = []
    for item in data["intents"]:
        tag = item["tag"]
        for pattern in item["patterns"]:
            texts.append(normalize_vi_text(pattern))
            labels.append(tag)

    X_train, X_test, y_train, y_test = train_test_split(
        texts, labels, test_size=0.2, random_state=42, stratify=labels
    )

    base_svm = LinearSVC(C=1.5, random_state=42)
    pipeline = Pipeline(
        steps=[
            ("tfidf", TfidfVectorizer(analyzer="char_wb", ngram_range=(2, 5), min_df=1)),
            ("clf", CalibratedClassifierCV(base_svm, cv=3)),
        ]
    )
    pipeline.fit(X_train, y_train)
    preds = pipeline.predict(X_test)

    acc = float(accuracy_score(y_test, preds))
    f1 = float(f1_score(y_test, preds, average="macro", zero_division=0))

    # Refit trên toàn bộ tập dữ liệu để đạt độ phủ tối đa khi chạy production
    pipeline.fit(texts, labels)
    out_path = os.path.join(MODELS_DIR, "intent_model.joblib")
    joblib.dump(pipeline, out_path)

    print(f"[3/3] Intent Model (Char TF-IDF + LinearSVC) -> Test Acc: {acc:.4f} | Macro F1: {f1:.4f} ({len(set(labels))} intents)")
    return {
        "algorithm": "Char-ngram TF-IDF + Calibrated LinearSVC",
        "dataset_size": int(len(texts)),
        "num_intents": int(len(set(labels))),
        "accuracy": round(acc, 4),
        "macro_f1": round(f1, 4),
    }


def main():
    print("=== HUAN LUYEN MO HINH AI TU XAY DUNG (BOARDING HOUSE) ===")
    ensure_datasets()
    metrics = {
        "trained_at": datetime.now().isoformat(),
        "price_model": train_price_model(),
        "spam_model": train_spam_model(),
        "intent_model": train_intent_model(),
    }
    metrics_path = os.path.join(MODELS_DIR, "metrics.json")
    with open(metrics_path, "w", encoding="utf-8") as f:
        json.dump(metrics, f, ensure_ascii=False, indent=2)
    print(f"Saved evaluation metrics -> {metrics_path}")


if __name__ == "__main__":
    main()
