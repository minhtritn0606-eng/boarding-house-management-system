"""
Script huấn luyện và thực nghiệm mô hình AI Chatbot phân loại ý định tiếng Việt
cho hệ thống Boarding House Management:
- Tiền xử lý tiếng Việt song song có dấu + không dấu (normalize_vi_text)
- Khử trùng lặp câu mẫu chống rò rỉ dữ liệu (Data Leakage)
- Thực nghiệm 5-Fold Stratified Cross-Validation + tập Holdout Test 80/20
  so sánh 3 thuật toán trên đặc trưng Char-ngram TF-IDF (2–5):
    1. Multinomial Naive Bayes
    2. Logistic Regression (class_weight='balanced')
    3. Calibrated LinearSVC (class_weight='balanced')
- Lưu mô hình tốt nhất vào models/intent_model.joblib và toàn bộ chỉ số vào models/metrics.json
"""
import json
import os
import unicodedata
from datetime import datetime

import joblib
import numpy as np
from sklearn.calibration import CalibratedClassifierCV
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    accuracy_score,
    classification_report,
    confusion_matrix,
    f1_score,
)
from sklearn.model_selection import StratifiedKFold, cross_validate, train_test_split
from sklearn.naive_bayes import MultinomialNB
from sklearn.pipeline import Pipeline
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


def load_intent_dataset():
    path = os.path.join(DATASET_DIR, "chatbot_intents.json")
    with open(path, "r", encoding="utf-8") as f:
        data = json.load(f)

    texts = []
    labels = []
    seen = set()
    per_intent_counts = {}
    raw_total = 0

    for item in data["intents"]:
        tag = item["tag"]
        per_intent_counts[tag] = 0
        for pattern in item["patterns"]:
            raw_total += 1
            norm = normalize_vi_text(pattern)
            if not norm.strip() or norm in seen:
                continue
            seen.add(norm)
            texts.append(norm)
            labels.append(tag)
            per_intent_counts[tag] += 1

    return texts, labels, per_intent_counts, raw_total


def build_candidate_pipelines():
    return {
        "MultinomialNB": Pipeline(
            steps=[
                ("tfidf", TfidfVectorizer(analyzer="char_wb", ngram_range=(2, 5), min_df=1)),
                ("clf", MultinomialNB(alpha=0.3)),
            ]
        ),
        "LogisticRegression": Pipeline(
            steps=[
                ("tfidf", TfidfVectorizer(analyzer="char_wb", ngram_range=(2, 5), min_df=1)),
                ("clf", LogisticRegression(C=4.0, class_weight="balanced", max_iter=1000, random_state=42)),
            ]
        ),
        "CalibratedLinearSVC": Pipeline(
            steps=[
                ("tfidf", TfidfVectorizer(analyzer="char_wb", ngram_range=(2, 5), min_df=1)),
                (
                    "clf",
                    CalibratedClassifierCV(
                        LinearSVC(C=1.2, class_weight="balanced", random_state=42),
                        cv=3,
                    ),
                ),
            ]
        ),
    }


def train_intent_model():
    texts, labels, per_intent_counts, raw_total = load_intent_dataset()
    unique_labels = sorted(list(set(labels)))

    print(
        f"[Intent Dataset] Raw={raw_total} | Unique={len(texts)} | Intents={len(unique_labels)}"
    )
    print(f"   Per-intent counts: {per_intent_counts}")

    # 1. Thực nghiệm 5-Fold Stratified Cross-Validation (đáng tin cậy cho tập vài trăm mẫu)
    skf = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)

    # 2. Tập Holdout 80/20 có phân tầng để xuất báo cáo từng lớp & Confusion Matrix
    X_train, X_test, y_train, y_test = train_test_split(
        texts, labels, test_size=0.2, random_state=42, stratify=labels
    )

    candidates = build_candidate_pipelines()
    benchmark = {}
    best_name = None
    best_score_key = (-1.0, -1.0)

    print(f"\n[Benchmark 5-Fold Stratified CV + Holdout 80/20 (Train={len(X_train)}, Test={len(X_test)})]")
    for name, pipe in candidates.items():
        cv_res = cross_validate(
            pipe,
            texts,
            labels,
            cv=skf,
            scoring=["accuracy", "f1_macro"],
            n_jobs=1,
        )
        cv_acc_mean = float(np.mean(cv_res["test_accuracy"]))
        cv_acc_std = float(np.std(cv_res["test_accuracy"]))
        cv_f1_mean = float(np.mean(cv_res["test_f1_macro"]))
        cv_f1_std = float(np.std(cv_res["test_f1_macro"]))

        # Đánh giá thêm trên Holdout Test 20%
        pipe.fit(X_train, y_train)
        preds = pipe.predict(X_test)
        holdout_acc = float(accuracy_score(y_test, preds))
        holdout_macro_f1 = float(f1_score(y_test, preds, average="macro", zero_division=0))
        holdout_weighted_f1 = float(f1_score(y_test, preds, average="weighted", zero_division=0))
        cm = confusion_matrix(y_test, preds, labels=unique_labels).tolist()
        cls_report = classification_report(
            y_test, preds, labels=unique_labels, output_dict=True, zero_division=0
        )

        benchmark[name] = {
            "cv5_accuracy_mean": round(cv_acc_mean, 4),
            "cv5_accuracy_std": round(cv_acc_std, 4),
            "cv5_macro_f1_mean": round(cv_f1_mean, 4),
            "cv5_macro_f1_std": round(cv_f1_std, 4),
            "holdout_accuracy": round(holdout_acc, 4),
            "holdout_macro_f1": round(holdout_macro_f1, 4),
            "holdout_weighted_f1": round(holdout_weighted_f1, 4),
            "confusion_matrix_labels": unique_labels,
            "confusion_matrix": cm,
            "per_class_f1": {
                lbl: round(float(cls_report[lbl]["f1-score"]), 4) for lbl in unique_labels
            },
        }

        print(
            f"   - {name:20s} | 5-Fold Acc: {cv_acc_mean*100:5.2f}% ± {cv_acc_std*100:4.2f}% "
            f"| 5-Fold Macro-F1: {cv_f1_mean*100:5.2f}% ± {cv_f1_std*100:4.2f}% "
            f"| Holdout Acc: {holdout_acc*100:5.2f}% | Holdout Macro-F1: {holdout_macro_f1*100:5.2f}%"
        )

        # Chọn mô hình có 5-Fold Macro-F1 cao nhất (hòa thì ưu tiên 5-Fold Accuracy)
        key = (round(cv_f1_mean, 4), round(cv_acc_mean, 4))
        if key > best_score_key:
            best_score_key = key
            best_name = name

    # Huấn luyện mô hình thắng cuộc trên 100% tập dữ liệu sạch để phục vụ Production
    final_pipeline = build_candidate_pipelines()[best_name]
    final_pipeline.fit(texts, labels)
    out_path = os.path.join(MODELS_DIR, "intent_model.joblib")
    joblib.dump(final_pipeline, out_path)

    best_info = benchmark[best_name]
    print(f"\n=> Selected Best Intent Model: {best_name} (saved -> {out_path})")
    print(f"   Per-class Holdout F1 ({best_name}): {best_info['per_class_f1']}")

    return {
        "algorithm": f"Char-ngram TF-IDF (2-5) + {best_name}",
        "selected_model": best_name,
        "dataset_size": int(len(texts)),
        "raw_patterns": int(raw_total),
        "num_intents": int(len(unique_labels)),
        "per_intent_counts": per_intent_counts,
        "train_size_holdout": int(len(X_train)),
        "test_size_holdout": int(len(X_test)),
        "cv5_accuracy_mean": best_info["cv5_accuracy_mean"],
        "cv5_accuracy_std": best_info["cv5_accuracy_std"],
        "cv5_macro_f1_mean": best_info["cv5_macro_f1_mean"],
        "cv5_macro_f1_std": best_info["cv5_macro_f1_std"],
        "accuracy": best_info["holdout_accuracy"],
        "macro_f1": best_info["holdout_macro_f1"],
        "weighted_f1": best_info["holdout_weighted_f1"],
        "per_class_f1": best_info["per_class_f1"],
        "confusion_matrix_labels": unique_labels,
        "confusion_matrix": best_info["confusion_matrix"],
        "benchmark": benchmark,
    }


def main():
    print("=== HUAN LUYEN & THUC NGHIEM MO HINH CHATBOT NLP (BOARDING HOUSE) ===")
    metrics = {
        "trained_at": datetime.now().isoformat(),
        "intent_model": train_intent_model(),
    }
    metrics_path = os.path.join(MODELS_DIR, "metrics.json")
    with open(metrics_path, "w", encoding="utf-8") as f:
        json.dump(metrics, f, ensure_ascii=False, indent=2)
    print(f"Saved evaluation metrics -> {metrics_path}")


if __name__ == "__main__":
    main()
