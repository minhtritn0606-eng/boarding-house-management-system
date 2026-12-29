"""
Script huấn luyện và thực nghiệm mô hình AI Chatbot phân loại ý định tiếng Việt
cho hệ thống Boarding House Management (quy trình không rò rỉ dữ liệu - Leak-Free):
- Tiền xử lý tiếng Việt song song có dấu + không dấu (normalize_vi_text)
- Khử trùng lặp theo chuỗi không dấu chống rò rỉ dữ liệu (Data Leakage)
- Nâng cấp đặc trưng FeatureUnion: kết hợp Word n-gram TF-IDF (1-2) + Char-wb n-gram TF-IDF (2-5)
- Bước 1: Tách tập dữ liệu sạch 80/20 có phân tầng TRƯỚC khi tuyển chọn mô hình
- Bước 2: Chạy Repeated 5-Fold Stratified CV (5 folds × 5 repeats = 25 folds)
  CHỈ trên tập huấn luyện (80%) để so sánh và chọn thuật toán tốt nhất trong 3 mô hình:
    1. Multinomial Naive Bayes
    2. Logistic Regression (class_weight='balanced')
    3. Calibrated LinearSVC (class_weight='balanced')
- Bước 3: Đánh giá mô hình huấn luyện trên 80% MỘT LẦN trên tập Holdout 20% độc lập
- Bước 4: Huấn luyện lại đường ống thắng cuộc trên 100% tập sạch để triển khai (models/intent_model.joblib)
"""
import json
import os
import re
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
from sklearn.model_selection import RepeatedStratifiedKFold, cross_validate, train_test_split
from sklearn.naive_bayes import MultinomialNB
from sklearn.pipeline import FeatureUnion, Pipeline
from sklearn.svm import LinearSVC

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATASET_DIR = os.path.join(BASE_DIR, "dataset")
MODELS_DIR = os.path.join(BASE_DIR, "models")
os.makedirs(MODELS_DIR, exist_ok=True)


def strip_vi_accents(text: str) -> str:
    text = str(text or "").strip().lower()
    nfkd = unicodedata.normalize("NFD", text)
    no_accent = "".join(c for c in nfkd if unicodedata.category(c) != "Mn").replace("đ", "d")
    no_accent = re.sub(r"[^\w\s.,]", " ", no_accent)
    return re.sub(r"\s+", " ", no_accent).strip()


def normalize_vi_text(text: str) -> str:
    cleaned = re.sub(r"[^\w\s.,]", " ", str(text or "").strip().lower())
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    no_accent = strip_vi_accents(cleaned)
    return f"{cleaned} {no_accent}".strip()


def load_intent_dataset():
    path = os.path.join(DATASET_DIR, "chatbot_intents.json")
    with open(path, "r", encoding="utf-8") as f:
        data = json.load(f)

    texts = []
    labels = []
    seen_canonical = set()
    per_intent_counts = {}
    raw_total = 0

    for item in data["intents"]:
        tag = item["tag"]
        per_intent_counts[tag] = 0
        for pattern in item["patterns"]:
            raw_total += 1
            canonical = strip_vi_accents(pattern)
            if not canonical or canonical in seen_canonical:
                continue
            seen_canonical.add(canonical)
            texts.append(normalize_vi_text(pattern))
            labels.append(tag)
            per_intent_counts[tag] += 1

    return texts, labels, per_intent_counts, raw_total


def build_feature_union():
    return FeatureUnion(
        transformer_list=[
            (
                "word_tfidf",
                TfidfVectorizer(
                    analyzer="word",
                    ngram_range=(1, 2),
                    sublinear_tf=True,
                    min_df=1,
                    token_pattern=r"(?u)\b\w+\b",
                ),
            ),
            (
                "char_tfidf",
                TfidfVectorizer(
                    analyzer="char_wb",
                    ngram_range=(2, 5),
                    sublinear_tf=True,
                    min_df=1,
                ),
            ),
        ],
        transformer_weights={"word_tfidf": 1.15, "char_tfidf": 1.0},
    )


def build_candidate_pipelines():
    return {
        "MultinomialNB": Pipeline(
            steps=[
                ("features", build_feature_union()),
                ("clf", MultinomialNB(alpha=0.25)),
            ]
        ),
        "LogisticRegression": Pipeline(
            steps=[
                ("features", build_feature_union()),
                ("clf", LogisticRegression(C=4.0, class_weight="balanced", max_iter=1000, random_state=42)),
            ]
        ),
        "CalibratedLinearSVC": Pipeline(
            steps=[
                ("features", build_feature_union()),
                (
                    "clf",
                    CalibratedClassifierCV(
                        LinearSVC(C=1.0, class_weight="balanced", random_state=42),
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
        f"[Intent Dataset] Raw={raw_total} | Unique(Accent-Dedup)={len(texts)} | Intents={len(unique_labels)}"
    )
    print(f"   Per-intent counts: {per_intent_counts}")

    # 1. Tách Holdout 80/20 có phân tầng TRƯỚC khi chạy CV (chống rò rỉ tập Holdout vào khâu chọn mô hình)
    X_train, X_test, y_train, y_test = train_test_split(
        texts, labels, test_size=0.2, random_state=42, stratify=labels
    )

    # 2. Thực nghiệm Repeated 5-Fold Stratified CV (5x5 = 25 folds) CHỈ trên tập huấn luyện 80%
    rskf = RepeatedStratifiedKFold(n_splits=5, n_repeats=5, random_state=42)

    candidates = build_candidate_pipelines()
    benchmark = {}
    best_name = None
    best_score_key = (-1.0, -1.0)

    print(
        f"\n[Leak-Free Benchmark: Repeated 5x5 Stratified CV trên Train={len(X_train)} "
        f"+ Holdout độc lập Test={len(X_test)}]"
    )
    for name, pipe in candidates.items():
        cv_res = cross_validate(
            pipe,
            X_train,
            y_train,
            cv=rskf,
            scoring=["accuracy", "f1_macro"],
            n_jobs=1,
        )
        cv_acc_mean = float(np.mean(cv_res["test_accuracy"]))
        cv_acc_std = float(np.std(cv_res["test_accuracy"]))
        cv_f1_mean = float(np.mean(cv_res["test_f1_macro"]))
        cv_f1_std = float(np.std(cv_res["test_f1_macro"]))

        # Đánh giá trên tập Holdout 20% độc lập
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
            "cv_protocol": f"RepeatedStratifiedKFold(5x5) on X_train ({len(X_train)} samples)",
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
            f"   - {name:20s} | CV5x5({len(X_train)}) Acc: {cv_acc_mean*100:5.2f}% ± {cv_acc_std*100:4.2f}% "
            f"| CV5x5({len(X_train)}) Macro-F1: {cv_f1_mean*100:5.2f}% ± {cv_f1_std*100:4.2f}% "
            f"| Holdout({len(X_test)}) Acc: {holdout_acc*100:5.2f}% | Holdout Macro-F1: {holdout_macro_f1*100:5.2f}%"
        )

        # Chọn mô hình có CV5x5 Macro-F1 trên tập Train cao nhất (hòa thì ưu tiên CV5x5 Accuracy)
        key = (round(cv_f1_mean, 4), round(cv_acc_mean, 4))
        if key > best_score_key:
            best_score_key = key
            best_name = name

    # Huấn luyện lại đường ống thắng cuộc trên 100% tập sạch để phục vụ triển khai (Production)
    final_pipeline = build_candidate_pipelines()[best_name]
    final_pipeline.fit(texts, labels)
    out_path = os.path.join(MODELS_DIR, "intent_model.joblib")
    joblib.dump(final_pipeline, out_path)

    best_info = benchmark[best_name]
    print(f"\n=> Selected Best Intent Model (by Train-only CV5x5): {best_name} (saved -> {out_path})")
    print(f"   Per-class Holdout F1 ({best_name}): {best_info['per_class_f1']}")

    return {
        "algorithm": f"FeatureUnion(Word 1-2 + Char-wb 2-5 TF-IDF) + {best_name}",
        "selected_model": best_name,
        "evaluation_protocol": (
            f"Accent-dedup -> Split 80/20 first -> RepeatedStratifiedKFold(5x5) on {len(X_train)} train "
            f"-> 1x Holdout on {len(X_test)} test -> Refit {len(texts)} for production"
        ),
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
    print("=== HUAN LUYEN & THUC NGHIEM MO HINH CHATBOT NLP v2.0 (BOARDING HOUSE) ===")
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
