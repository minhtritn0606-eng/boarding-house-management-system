# Giải Thích Chi Tiết Từng File Train, Dữ Liệu & Xử Lý Của Các Mô Hình AI

> **Mục đích tài liệu:** Nếu Hội đồng mở trực tiếp mã nguồn (VS Code / GitHub) và hỏi *"File này dùng để làm gì? Hàm nào train? Hàm nào chạy dự đoán? Đầu vào – đầu ra đi qua những file nào?"*, tài liệu này giúp bạn **trả lời vanh vách từng tệp tin và từng hàm chính** trong toàn bộ dự án.  
> **Xem kèm:** [MO_TA_CHI_TIET_CAC_MODEL_AI_BAO_VE.md](file:///c:/Users/ASUS/boarding-house-management-system/docs/project/MO_TA_CHI_TIET_CAC_MODEL_AI_BAO_VE.md) *(lý thuyết thuật toán, công thức toán & 15 câu hỏi phản biện)*.

---

## 1. Bản Đồ Cây Thư Mục Toàn Bộ Mã Nguồn AI

```text
boarding-house-management-system/
├── ai-service/                                    # Microservice AI chạy độc lập (Python 3.11 + FastAPI, CPU)
│   ├── app.py                                     # [XỬ LÝ CHÍNH] FastAPI server: /health, /chat-analyze, /batch-read-meters
│   ├── train.py                                   # [TRAIN] Huấn luyện & đánh giá Leak-Free Chatbot NLP v2.0
│   ├── yolov8n.pt                                 # [PRETRAINED] Trọng số gốc YOLOv8n (COCO) làm nền transfer learning
│   ├── Dockerfile & requirements.txt              # Đóng gói container Linux (ONNXRuntime, OpenCV, PaddleOCR, SciPy...)
│   │
│   ├── dataset/                                   # [DỮ LIỆU HUẤN LUYỆN]
│   │   ├── chatbot_intents.json                   # 565 mẫu gốc (560 sạch) · 9 ý định tiếng Việt
│   │   ├── meter_region/                          # 862 ảnh · 2 lớp (meter_reading, room_label) + data.yaml
│   │   └── meter_digits/                          # 8.080 ảnh · 11 lớp ('.', '0'..'9') + data.yaml
│   │
│   ├── models/                                    # [TRỌNG SỐ ĐÃ HUẤN LUYỆN — DÙNG KHI CHẠY THẬT]
│   │   ├── intent_model.joblib                    # Mô hình Chatbot NLP v2.0 (Word+Char TF-IDF + LogisticRegression)
│   │   ├── metrics.json                           # Toàn bộ kết quả CV 5×5, Holdout, Confusion Matrix của 3 model Chatbot
│   │   ├── meter_region.onnx                      # Trọng số Stage 1 YOLOv8n-Region (2 lớp, 12.7 MB)
│   │   ├── meter_digits.onnx                      # Trọng số Stage 2 YOLOv8n-Digit (11 lớp, 12.6 MB)
│   │   └── meter_digits_classes.json              # Ánh xạ thứ tự chỉ số lớp ['0'..'9', '.'] cho meter_digits.onnx
│   │
│   ├── meter_ocr/                                 # [XỬ LÝ + TRAIN] Gói Computer Vision 3 giai đoạn v3.3
│   │   ├── __init__.py                            # Re-export BatchMeterOcrPipeline và match_batch_to_rooms
│   │   ├── train_region.py                        # [TRAIN] Script huấn luyện Stage 1 YOLOv8n-Region trên máy cục bộ
│   │   ├── preprocess.py                          # [XỬ LÝ STAGE 2a] OpenCV Deskew, cắt ô đỏ HSV, CLAHE, phân loại công tơ
│   │   ├── pipeline.py                            # [XỬ LÝ STAGE 1 & 2b] ONNX YOLOv8n + Định tuyến Lai + PaddleOCR rec-only
│   │   └── postprocess.py                         # [XỬ LÝ STAGE 2b & 3] x-overlap, x-gap, Top-2, Rollover & Hungarian
│   │
│   ├── notebooks/                                 # [TRAIN TRÊN COLAB GPU & VẼ BIỂU ĐỒ BÁO CÁO]
│   │   ├── Train_And_Evaluate_Chatbot_NLP.ipynb   # Notebook huấn luyện & vẽ biểu đồ Chatbot NLP
│   │   ├── Train_Meter_Region_Colab.ipynb         # Notebook train Stage 1 YOLOv8n-Region trên Google Colab T4
│   │   ├── Train_Meter_Digits_Colab.ipynb         # Notebook train Stage 2 YOLOv8n-Digit (11 lớp) trên Colab T4
│   │   ├── Train_And_Evaluate_Meter_OCR.ipynb     # Đánh giá tổng thể pipeline OCR công tơ điện
│   │   ├── Train_And_Evaluate_Meter_Digits.ipynb  # Đánh giá chi tiết mô hình nhận diện chữ số
│   │   └── Evaluate_And_Plot_Report_Charts.ipynb  # Read-Only: tái lập chính xác Hình 3.7, 3.8, 3.9 trong báo cáo
│   │
│   └── tests/                                     # [KIỂM THỬ TỰ ĐỘNG AI — 23 TEST CASE]
│       ├── test_chatbot_nlp.py                    # 2 test kiểm tra 9 ý định & out_of_scope
│       ├── test_meter_ocr_optimizations.py        # 9 test PaddleOCR rec-only, Early-Stopping & Batch đa luồng
│       └── test_meter_ocr_stage2_stage3.py        # 12 test x-overlap/x-gap, Top-2, Rollover & thuật toán Hungarian
│
├── backend/src/                                   # [CẦU NỐI AI + KIỂM DUYỆT + TRỢ LÝ CHỦ TRỌ] (Node.js)
│   ├── services/localAiService.js                 # HTTP client gọi ai-service (timeout 6s / 120s, tự bắt lỗi offline)
│   ├── services/aiModeratorService.js             # [XỬ LÝ] RuleEngine-v5.0 (6 nhóm luật kiểm duyệt bài đăng)
│   ├── utils/imageHash.js                         # [XỬ LÝ] Băm ảnh 2 lớp: SHA-256 + Perceptual dHash 64-bit (sharp)
│   ├── models/postModel.js                        # Tự động tạo/backfill cột image_hash & image_dhash trong MySQL
│   ├── controllers/chatbotController.js           # [XỬ LÝ] Trích thực thể VN, gộp ngữ cảnh, gọi AI & lọc phòng
│   ├── controllers/billController.js              # [XỬ LÝ] batchScanMetersHandler (kiểm tra 1–30 ảnh, kế thừa chỉ số cũ)
│   └── controllers/landlordAiController.js        # [XỬ LÝ] Trợ lý AI chủ trọ lọc chặt theo JWT & boardingHouseId
│
└── web/ & mobile/                                 # [GIAO DIỆN GỌI & HIỂN THỊ KẾT QUẢ AI]
    ├── web/src/components/ChatBot.tsx             # Cửa sổ chat tìm phòng trên Website
    ├── web/src/components/admin/AdminPostDetailModal.tsx # Hiển thị điểm rủi ro, cờ vi phạm & trùng ảnh SHA-256/dHash
    ├── mobile/src/components/BatchMeterScanModal.tsx     # Chọn 1–30 ảnh, resize 1280px, hiện ảnh crop xác nhận
    └── mobile/src/components/LandlordAiModal.tsx         # Trợ lý AI hỏi đáp vận hành cho chủ trọ trên Mobile
```

---

## 2. Chi Tiết Các File Huấn Luyện (Train), Dữ Liệu & Trọng Số

### 2.1. Huấn luyện Chatbot NLP v2.0

#### 1) [ai-service/dataset/chatbot_intents.json](file:///c:/Users/ASUS/boarding-house-management-system/ai-service/dataset/chatbot_intents.json)
- **Vai trò:** Kho dữ liệu gán nhãn đầu vào cho bộ phân loại ý định.
- **Cấu trúc:** Mảng `intents`, mỗi phần tử gồm `tag` (tên lớp ý định) và `patterns` (danh sách câu mẫu tiếng Việt có dấu + không dấu, tổng 565 mẫu gốc → sau khử trùng không dấu còn **560 mẫu** trên **9 lớp** gồm cả `out_of_scope`).

#### 2) [ai-service/train.py](file:///c:/Users/ASUS/boarding-house-management-system/ai-service/train.py) *(Script huấn luyện chính — chạy trực tiếp bằng Python)*
| Hàm trong `train.py` | Chức năng cụ thể |
|---|---|
| `strip_vi_accents(text)` | Chuẩn hóa Unicode NFD, xóa toàn bộ dấu thanh tiếng Việt, đổi `đ → d`, xóa ký tự thừa — dùng làm khóa khử trùng lặp không dấu. |
| `normalize_vi_text(text)` | Ghép song song `"{câu_có_dấu} {câu_không_dấu}"` để mô hình học được cả văn bản chuẩn lẫn câu gõ thiếu dấu. |
| `load_intent_dataset()` | Đọc `chatbot_intents.json`, lọc trùng theo `strip_vi_accents` để **chống rò rỉ dữ liệu (Data Leakage)** giữa bản có dấu và không dấu. |
| `build_feature_union()` | Dựng `FeatureUnion` gồm `word_tfidf` (n-gram 1–2, trọng số `1.15`, `sublinear_tf=True`) + `char_tfidf` (`char_wb` 2–5, trọng số `1.0`). |
| `build_candidate_pipelines()` | Tạo 3 pipeline ứng viên: `MultinomialNB(alpha=0.25)`, `LogisticRegression(C=4.0, balanced)`, `CalibratedClassifierCV(LinearSVC(C=1.0, balanced), cv=3)`. |
| `train_intent_model()` | Thực thi quy trình **Leak-Free 4 bước**: (1) Chia Holdout 80/20 phân tầng (`448/112`) trước → (2) Chạy `RepeatedStratifiedKFold(5×5)` chỉ trên 448 mẫu train → (3) Chấm 1 lần trên 112 Holdout, lưu Confusion Matrix & Per-class F1 → (4) Refit mô hình thắng cuộc (**Logistic Regression**) trên toàn bộ 560 mẫu và xuất ra `models/intent_model.joblib` + `models/metrics.json`. |

- **Cách chạy train lại:**
  ```bash
  .\ai-service\.venv\Scripts\python.exe ai-service/train.py
  ```

---

### 2.2. Huấn luyện Stage 1 — Phát Hiện Vùng Công Tơ (`YOLOv8n-Region`)

#### 1) [ai-service/dataset/meter_region/data.yaml](file:///c:/Users/ASUS/boarding-house-management-system/ai-service/dataset/meter_region/data.yaml)
- **Vai trò:** File cấu hình dataset định dạng YOLO (xuất từ Roboflow project `electric-meter-jhrqe-mha2p` v3).
- **Nội dung:** Đường dẫn `train/valid/test` (**862 ảnh**: 768 train / 48 valid / 46 test), `nc: 2`, `names: ['meter_reading', 'room_label']`.

#### 2) [ai-service/meter_ocr/train_region.py](file:///c:/Users/ASUS/boarding-house-management-system/ai-service/meter_ocr/train_region.py) *(Script train cục bộ)*
- **Luồng xử lý chi tiết:**
  1. Đọc tham số CLI (`--data`, `--epochs`, `--imgsz 640`, `--batch 8`).
  2. Nạp trọng số nền `ai-service/yolov8n.pt` (Transfer Learning từ bộ COCO).
  3. Gọi `model.train(..., fliplr=0.0, project="runs_meter", name="meter_region")`.
     - **Chi tiết rất hay bị hỏi:** *Tại sao phải đặt `fliplr=0.0` (tắt lật ngang ảnh khi augment)?* → Vì lật ngang gương sẽ đảo ngược thứ tự chữ số và mặt chữ số trên công tơ (`1234 → 4321` bị lật ngược nét), làm sai lệch phân bố thực tế!
  4. Chấm điểm `best.pt` trên cả tập `valid` và `test` (`mAP@50`, `Precision`, `Recall`).
  5. Xuất định dạng nhẹ chạy CPU bằng `best_model.export(format="onnx", imgsz=640, simplify=True)` rồi copy thẳng vào `ai-service/models/meter_region.onnx`.

#### 3) [ai-service/notebooks/Train_Meter_Region_Colab.ipynb](file:///c:/Users/ASUS/boarding-house-management-system/ai-service/notebooks/Train_Meter_Region_Colab.ipynb)
- Phiên bản chạy trên **Google Colab GPU Tesla T4** với **70 epochs** để huấn luyện nhanh bộ 862 ảnh và xuất ra trọng số `meter_region.onnx` đang dùng trong production (`mAP@0.5 = 97,92%`, `peak mAP@0.5:0.95 = 79,97%`).

---

### 2.3. Huấn luyện Stage 2 — Nhận Diện Chữ Số Công Tơ (`YOLOv8n-Digit` 11 lớp)

#### 1) [ai-service/dataset/meter_digits/data.yaml](file:///c:/Users/ASUS/boarding-house-management-system/ai-service/dataset/meter_digits/data.yaml)
- **Vai trò:** Cấu hình dataset chữ số 7-đoạn (Roboflow project `seven-segment-digits-uptcy-ejbqm` v1).
- **Nội dung:** **8.080 ảnh** (`6.654 train / 951 valid / 475 test`, **44.414 hộp nhãn**), `nc: 11`, gồm 10 chữ số `'0'..'9'` và dấu thập phân `'.'`.

#### 2) [ai-service/notebooks/Train_Meter_Digits_Colab.ipynb](file:///c:/Users/ASUS/boarding-house-management-system/ai-service/notebooks/Train_Meter_Digits_Colab.ipynb)
- **Vai trò:** Notebook chính huấn luyện Stage 2 trên **Google Colab GPU T4** (80 epochs, kích thước đầu vào `imgsz=416`, `fliplr=0.0`).
- **Đầu ra bắt buộc gồm 2 file đi cặp với nhau:**
  1. `ai-service/models/meter_digits.onnx` — trọng số ONNX chạy CPU (~39,6 ms/ảnh).
  2. [ai-service/models/meter_digits_classes.json](file:///c:/Users/ASUS/boarding-house-management-system/ai-service/models/meter_digits_classes.json) — danh sách ánh xạ chính xác `class_id → ký tự` (`["0", "1", ..., "9", "."]`) để khi `pipeline.py` đọc ra `class_id = 10` biết chắc đó là dấu `'.'` chứ không bao giờ bị lệch nhãn giữa các lần train!

---

### 2.4. Các Notebook Đánh Giá & Sinh Biểu Đồ Báo Cáo (`ai-service/notebooks/`)

| Tên file Notebook | Vai trò cụ thể |
|---|---|
| `Train_And_Evaluate_Chatbot_NLP.ipynb` | Chạy benchmark 3 thuật toán Chatbot, xuất biểu đồ phân bố tập dữ liệu, learning curve và confusion matrix. |
| `Train_And_Evaluate_Meter_OCR.ipynb` | Chạy thực nghiệm so sánh 4 chế độ OCR trên 20 ảnh công tơ thực tế (tốc độ CPU & độ phủ nhận diện). |
| `Train_And_Evaluate_Meter_Digits.ipynb` | Đánh giá trực tiếp `meter_digits.onnx` trên 475 ảnh test (AP@0.5 từng chữ số `'0'..'9'` và `'.'`). |
| `Evaluate_And_Plot_Report_Charts.ipynb` | **Chế độ chỉ đọc (Read-Only):** Không sửa trọng số, chỉ đọc `metrics.json`, `results.csv` và chạy suy luận để sinh đúng các hình biểu đồ **Figure 3.7, 3.8, 3.9** trong báo cáo tốt nghiệp. |

---

## 3. Chi Tiết Các File Xử Lý Khi Hệ Thống Chạy Thật (Runtime)

### 3.1. Microservice AI (`ai-service/` — Python FastAPI)

#### 1) [ai-service/app.py](file:///c:/Users/ASUS/boarding-house-management-system/ai-service/app.py) — Cổng vào API AI
- **Khi khởi động container:**
  - `load_models()` nạp sẵn `intent_model.joblib` & `metrics.json` vào RAM (nếu chưa có tự gọi `train.main()`).
  - Khởi tạo `meter_ocr_pipeline = BatchMeterOcrPipeline(MODELS_DIR)` nạp sẵn `meter_region.onnx`, `meter_digits.onnx` và `PaddleOCR TextRecognition` vào RAM để mọi request sau chạy tức thì (không bị tải lại model).
- **3 Endpoint nội bộ:**
  - `GET /health`: Báo trạng thái sẵn sàng của cả 3 thành phần (`region_ready`, `digit_ready`, `paddle_ready`, `paddle_mode`, `batch_workers`, `model_version`) — Admin Dashboard gọi endpoint này để hiển thị trạng thái AI realtime.
  - `POST /api/ai/chat-analyze`:
    1. Chuẩn hóa câu hỏi bằng `normalize_vi_text()`.
    2. Gọi `intent_model.predict_proba()` lấy `intent`, `confidence`, `secondIntent`, `secondConfidence`.
    3. Nếu có danh sách `rooms`, dựng `FeatureUnion` (`word 1–2` trọng số `1.3` + `char_wb 3–5` trọng số `0.7`) trên văn bản phòng đã nhân đôi trọng số tiêu đề/quận/địa chỉ/tiện ích → tính `cosine_similarity` → lọc điểm `> 0.04` → trả về Top `K` (`rankedRoomIds`).
  - `POST /api/ai/batch-read-meters`:
    1. Cắt tối đa `30` ảnh (`req.images[:30]`).
    2. Chạy song song từng ảnh qua `ThreadPoolExecutor(max_workers=BATCH_OCR_WORKERS)` (mặc định 2–4 luồng) dùng `_read_single_image_safe()` để **cô lập lỗi từng ảnh** và **giữ đúng thứ tự đầu vào**.
    3. Gọi `match_batch_to_rooms(raw_results, rooms_payload)` để ghép phòng toàn cục (Hungarian) & kiểm tra chỉ số cũ, rồi trả kết quả kèm `processingMs`.

#### 2) [ai-service/meter_ocr/preprocess.py](file:///c:/Users/ASUS/boarding-house-management-system/ai-service/meter_ocr/preprocess.py) — Tiền xử lý ảnh OpenCV (Stage 2a)
| Hàm chính | Đầu vào → Đầu ra & Logic xử lý |
|---|---|
| `_decode_base64_image()` / `_encode_crop_to_data_url()` | Giải mã Base64 sang ảnh `PIL RGB` và nén ảnh crop ROI (max width `200–260px`, JPEG 80) gửi về Mobile cho chủ trọ kiểm tra bằng mắt. |
| `_crop_box(pil_img, box, pad_ratio=0.06)` | Cắt vùng hộp chữ nhật YOLO kèm mở rộng viền 6% để không xén mất nét chữ sát mép. |
| `deskew_roi(pil_crop)` | Dùng `Canny(50,150)` + `HoughLinesP` ước lượng góc nghiêng (trung vị có trọng số chiều dài đoạn thẳng trong `[-22°, +22°]`); nếu nghiêng `1.5°..20°` thì xoay thẳng về `0°`. |
| `strip_red_decimal_tail(pil_crop)` | Chuyển ảnh sang không gian **HSV**, lọc dải màu đỏ ở 32% mép phải (`0.68w..w`), khử nhiễu `MORPH_OPEN`; nếu mật độ đỏ `≥ 4,5%` thì cắt bỏ ô thập phân đỏ `1/10 kWh`. |
| `classify_meter_type(pil_crop, red_stripped)` | Nếu đã cắt ô đỏ **hoặc** `mean_luma < 95` → `'mechanical_roller'` (công tơ cơ); ngược lại → `'electronic_lcd'` (công tơ điện tử LCD). |
| `preprocess_roi_clahe(...)` | Phóng to `h >= 96px` (`INTER_CUBIC`), cân bằng tương phản cục bộ `CLAHE(2.8)`, tùy chọn đảo màu `invert=True` (nền đen công tơ cơ), làm sắc nét `sharpen`, nhị phân `Otsu`, và nối nét LCD 7-đoạn `erode(3×3)`. |
| `build_ocr_variants(pil_crop, ...)` | Sinh danh sách 2–3 biến thể ảnh tối ưu riêng cho công tơ cơ nền đen, công tơ LCD nền sáng, và nhãn số phòng viết tay. |
| `pad_roi_for_digits(pil_crop, pad_ratio=0.25)` | Đệm viền `25%` bằng `BORDER_REPLICATE` cho `YOLOv8n-Digit` tránh bị khuất chữ số đầu/cuối. |

#### 3) [ai-service/meter_ocr/pipeline.py](file:///c:/Users/ASUS/boarding-house-management-system/ai-service/meter_ocr/pipeline.py) — Điều phối suy luận Stage 1 & Stage 2b
| Hàm / Phương thức chính | Logic xử lý cụ thể |
|---|---|
| `_letterbox()` & `_nms()` | Chuẩn hóa kích thước ảnh vuông giữ tỷ lệ (viền xám 114) và thuật toán Non-Maximum Suppression lọc khung trùng lặp (IoU `0.45`). |
| `_run_yolov8_onnx(session, pil_img, ...)` | Chạy suy luận `ONNX Runtime` thuần NumPy (không cần PyTorch nặng khi chạy thật!). Đặc biệt: **trích song song cả `Top-1` (`class_id`, `confidence`) và `Top-2` (`alt_class_id`, `alt_confidence`)** cho mọi chữ số! |
| `BatchMeterOcrPipeline._load_models()` | Nạp `meter_region.onnx`, `meter_digits.onnx` + `meter_digits_classes.json`, và ưu tiên nạp **`PaddleOCR TextRecognition` (`rec-only`)** (tự tương thích fallback sang PaddleOCR v3/v2 nếu môi trường khác). Lưu ý: chỉ `import paddleocr` đúng 1 lần ở đầu file để tránh lỗi `PDX reinitialization` trên Linux Docker. |
| `_run_yolo_digits_once()` | Chạy `meter_digits.onnx`, lọc các box lệch hàng ngang chính, gọi `_filter_x_overlap_dets` (`> 55%`), sắp xếp từ trái sang phải theo `x_center`, dừng trước dấu thập phân `'.'`, kiểm tra `_detect_digit_x_gap` (`> 1.7×`), và sinh ứng viên Top-2 qua `_build_top2_digit_candidates`. |
| `_recognize_meter_with_yolo_digits()` | Chạy lượt có đệm viền `25%`; nếu chưa đủ `4–5` số, `conf < 0.72` hoặc có `x-gap`, chạy thêm lượt không đệm (~17 ms) rồi chọn bản tốt hơn. |
| `_run_paddle_on_bgr()` | Bảo vệ lời gọi PaddleOCR bằng `with self._paddle_lock:` để an toàn đa luồng khi chạy `ThreadPoolExecutor`. |
| `_recognize_meter_candidates()` | Chạy `PaddleOCR` trên các biến thể OpenCV, gom phiếu bầu (**Multi-Variant Voting**) và kích hoạt **Early-Stopping** ngay khi đọc đủ `4–5` chữ số với `conf ≥ 0.92`. |
| `read_single_image(image_b64)` | Hàm tổng hợp xử lý 1 ảnh trọn vẹn: Stage 1 `YOLOv8n-Region` (+ CLAHE LAB fallback nếu tối) → cắt & đọc `room_label` → cắt `meter_reading`, `deskew_roi`, `strip_red_decimal_tail`, `classify_meter_type` → định tuyến nhánh LCD (`YOLOv8n-Digit` ưu tiên) hoặc nhánh Cơ (`PaddleOCR` ưu tiên) → trả về JSON đầy đủ gồm `detectedRoomCode`, `detectedReading`, `readingCandidates`, `roomCrop`, `meterCrop`. |

#### 4) [ai-service/meter_ocr/postprocess.py](file:///c:/Users/ASUS/boarding-house-management-system/ai-service/meter_ocr/postprocess.py) — Lọc hình học, Bầu chọn & Khớp phòng (Stage 3)
| Hàm chính | Vai trò cụ thể |
|---|---|
| `normalize_room_code(raw)` | Bỏ tiền tố `Phòng/Room/P.`, sửa nhầm OCR (`O→0`, `I/l→1`, `S→5`, `B→8`) khi có chữ số, **giữ nguyên tiền tố dãy** như `B201`, `S102`. |
| `clean_meter_reading(raw)` | Bỏ chữ `kWh`, cắt bỏ phần sau dấu `.` hoặc `,`, sửa nhầm chữ/số và trích phần nguyên. |
| `_filter_x_overlap_dets()` | Lọc trùng 2 khung chữ số đè nhau theo trục ngang `> 55%` (giữ khung `confidence` cao hơn, không loại dấu chấm). |
| `_detect_digit_x_gap()` | Phát hiện khe hở bất thường `dx > 1.7 × median_dx` giữa 2 chữ số liền kề (báo hiệu YOLO bị sót chữ số ở giữa). |
| `_build_top2_digit_candidates()` | Ở các chữ số mơ hồ (`conf < 0.85`, `alt_conf ≥ 0.08`, `alt_conf ≥ 12% conf`), sinh tối đa 3 ứng viên thay thế (đơn lẻ hoặc tổ hợp đôi) sửa lỗi nhầm nét `1↔7`, `5↔6`, `8↔9`. |
| `compute_meter_delta(old, new)` | Tính lượng kWh tiêu thụ và tự nhận diện **công tơ quay vòng** 5 chữ số (`98500..99999 → 00000..01500`) và 4 chữ số (`9500..9999 → 0000..01000`). |
| `select_reading_with_previous_meter()` | Chấm điểm tất cả ứng viên (PaddleOCR đa biến thể + YOLO Top-2 + phiên bản lược chữ số cuối `v // 10`) theo công thức `1.2·votes + conf + bonus(Δ) - pen_trim` để tự chọn chỉ số hợp lý nhất với `oldElectric`. |
| `_solve_optimal_room_assignment()` | Dựng ma trận chi phí $N \times (M+N)$ (kết hợp khớp chính xác, khớp mờ `Levenshtein == 1`, độ tin cậy nhãn phòng, tính hợp lý chỉ số điện & chống gán nhầm ảnh trùng) rồi giải bằng **thuật toán Hungarian (`scipy.optimize.linear_sum_assignment`)** (có fallback best-first nếu thiếu `scipy`). |
| `match_batch_to_rooms()` | Điều phối trọn bộ Stage 3 cho cả lô ảnh: gọi Hungarian → gọi `select_reading_with_previous_meter` → gắn cảnh báo (khớp mờ, quay vòng, âm, `> 1000 kWh`, `conf < 70%`, trùng phòng) → phân loại trạng thái `matched` / `warning` / `needs_review`. |

---

### 3.2. Các File Xử Lý AI Phía Backend (`backend/src/` — Node.js)

#### 1) [backend/src/services/localAiService.js](file:///c:/Users/ASUS/boarding-house-management-system/backend/src/services/localAiService.js) — Cầu nối HTTP sang `ai-service`
- `postJson(path, body, timeoutMs)`: Gọi `fetch` nội bộ tới `AI_SERVICE_URL` (`http://ai-service:8000` trên Docker hoặc `http://127.0.0.1:8000` ở local) kèm `AbortController` giới hạn thời gian.
- `analyzeChatWithLocalAI({ message, rooms, topK })`: Nén gọn thông tin phòng (cắt mô tả 300 ký tự), gửi sang `/api/ai/chat-analyze` (timeout mặc định `AI_CHAT_TIMEOUT_MS`), lỗi/timeout trả `null` để `chatbotController.js` tự chuyển sang Fallback.
- `batchReadMetersWithLocalAI({ images, rooms })`: Gửi lô 1–30 ảnh sang `/api/ai/batch-read-meters` với timeout `120.000 ms` (2 phút).

#### 2) [backend/src/controllers/chatbotController.js](file:///c:/Users/ASUS/boarding-house-management-system/backend/src/controllers/chatbotController.js) — Nghiệp vụ Chatbot Tìm phòng
- `analyzeQuery(rawText)`: Bộ tách thực thể tiếng Việt (giá viết tắt qua `normalizePriceNumber`: `"2tr5"`, `"2 triệu rưỡi"`, `"dưới 3tr"`, `"trên 4tr"`, `"tầm 2tr"`; 7 quận Đà Nẵng; tên đường; diện tích; 4 loại phòng; 14 nhóm tiện ích; tiêu chí sắp xếp; phát hiện lệnh `"tìm mới"` `reset_filter`).
- `hasExplicitRoomSearchSignal()`: Kiểm tra câu có thực sự mang ý định tìm phòng hay không để chặn trả phòng bừa khi gặp câu ngoài lề.
- `mergeCriteriaWithContext()`: Gộp điều kiện giữa các lượt hội thoại (nhớ ngữ cảnh đa lượt).
- `applyCriteriaFilter()` & `sortRoomsByCriteria()`: Lọc cứng danh sách phòng từ MySQL theo đúng mọi tiêu chí người dùng đã yêu cầu.
- `handleChatbotMessage(req, res)`: Luồng chính — gọi `analyzeChatWithLocalAI()`, kiểm tra `confidence ≥ 0.45`, xử lý nhánh `out_of_scope` / `reset_filter` / hỏi đáp FAQ / tìm phòng (kết hợp lọc cứng + thứ tự `rankedRoomIds` Cosine), trả về tối đa 5 thẻ phòng + `nextContext` + `filterUrl`.

#### 3) [backend/src/utils/imageHash.js](file:///c:/Users/ASUS/boarding-house-management-system/backend/src/utils/imageHash.js) — Băm ảnh 2 lớp (SHA-256 + Perceptual `dHash`)
| Hàm trong `imageHash.js` | Chức năng cụ thể |
|---|---|
| `extractImageBuffer(imageInput)` | Giải mã chuỗi Base64 Data URL sang `Buffer` nhị phân (không tải URL ngoài để chống SSRF). |
| `computeImageHash(imageInput)` | **Lớp 1 (SHA-256):** Băm SHA-256 (64 ký tự hex) từ `Buffer` ảnh hoặc từ URL đã xóa tham số cache-buster (`t, ts, v, _, cb, cache`). |
| `computePerceptualHash(imageInput)` | **Lớp 2 (Perceptual `dHash` 64-bit qua `sharp`):** `.rotate()` (chuẩn hóa xoay EXIF) → `.flatten('#ffffff').removeAlpha()` → `.greyscale()` → `.resize(9, 8, { fit: 'fill' })` → lọc ảnh đơn sắc (`max - min < 4`) → so từng cặp pixel ngang `p(x,y) > p(x+1,y)` tạo chuỗi hex 16 ký tự (`CHAR(16)`). |
| `computeImageHashes(imageInput)` | Tính đồng thời `{ sha256, dhash }` khi lưu ảnh trong `postModel.js`. |
| `hammingDistanceHex(hexA, hexB)` | Tính số bit khác nhau (`0..64`) bằng `BigInt XOR` + vòng lặp Brian Kernighan. |
| `dhashSimilarityPercent(distance)` | Quy đổi khoảng cách Hamming sang phần trăm tương đồng thị giác: `Math.round(((64 - d) / 64) * 100)`. |
| `findPerceptualMatches(...)` | Tìm các bài đăng của tài khoản khác có `Hamming ≤ 8` (`DHASH_MAX_HAMMING_DISTANCE`), sắp theo khoảng cách tăng dần. |

#### 4) [backend/src/services/aiModeratorService.js](file:///c:/Users/ASUS/boarding-house-management-system/backend/src/services/aiModeratorService.js) — Kiểm duyệt 6 nhóm luật (`RuleEngine-v5.0`)
- `normalizeVietnameseForRules(raw)`: Bỏ dấu tiếng Việt và gộp các biến thể lách luật (`c.k`, `c-k → ck`; `s.t.k → stk`).
- `computeTextSimilarity(rawA, rawB)`: Tính độ tương đồng văn bản theo **hệ số Sørensen–Dice** trên tập multiset bigram ký tự (`0.0 → 1.0`).
- `moderatePost(postData)`: Chạy tuần tự 6 nhóm luật (Nhóm 1 trùng ảnh 2 lớp `SHA-256` → `dHash`, Nhóm 2 trùng địa chỉ, Nhóm 3 lệch giá theo quận, Nhóm 4 spam 10 phút & trùng nội dung 24h, Nhóm 5 chất lượng dữ liệu, Nhóm 6 bộ luật Regex 4 nhóm), giới hạn `riskScore` trong `[0, 100]` và trả về `{ riskScore, reviewStatus, postStatus, flags, summary, modelVersion }`.

#### 5) [backend/src/controllers/billController.js](file:///c:/Users/ASUS/boarding-house-management-system/backend/src/controllers/billController.js) (`batchScanMetersHandler`) & [backend/src/controllers/landlordAiController.js](file:///c:/Users/ASUS/boarding-house-management-system/backend/src/controllers/landlordAiController.js)
- **`batchScanMetersHandler`:** Kiểm tra số lượng 1–30 ảnh (sai trả HTTP `400`), nạp danh sách phòng đang thuê kèm `oldElectric` (tự lấy hóa đơn gần nhất hoặc `initial_electric_meter`), gọi `batchReadMetersWithLocalAI()`, nếu `ai-service` ngoại tuyến thì trả về payload fallback (`aiOffline: true`, `status: 'needs_review'`) để chủ trọ tự nhập tay.
- **`askLandlordAssistantHandler` (`landlordAiController.js`):** Dùng `extractTimeContext`, `extractRoomNumber`, `extractFloorNumber`, `findTenantByNameOrPhone` để phân tích câu hỏi vận hành và tổng hợp trực tiếp từ MySQL theo đúng `req.user.id` + `boardingHouseId`.

---

## 4. Các File Kiểm Thử Tự Động Của Riêng Phần AI (34 / 69 Test Case)

| File test | Số test | Kiểm chứng nội dung gì |
|---|---|---|
| [ai-service/tests/test_chatbot_nlp.py](file:///c:/Users/ASUS/boarding-house-management-system/ai-service/tests/test_chatbot_nlp.py) | **2** | Xác nhận đủ 9 lớp ý định (có `out_of_scope`) và phân loại đúng câu trong/ngoài phạm vi. |
| [ai-service/tests/test_meter_ocr_optimizations.py](file:///c:/Users/ASUS/boarding-house-management-system/ai-service/tests/test_meter_ocr_optimizations.py) | **9** | Nạp `TextRecognition rec-only`, fallback v3/v2, tắt 3 model thừa, Early-Stopping (`≥ 0.92`), thread-safety `_paddle_lock`, chạy Batch đa luồng giữ thứ tự & cô lập lỗi. |
| [ai-service/tests/test_meter_ocr_stage2_stage3.py](file:///c:/Users/ASUS/boarding-house-management-system/ai-service/tests/test_meter_ocr_stage2_stage3.py) | **12** | Lọc `x-overlap > 55%`, phát hiện `x-gap > 1.7×` gọi Paddle fallback, trích & bầu chọn Top-2 xác suất chữ số, quay vòng công tơ 4/5 số, ghép phòng tối ưu Hungarian & cảnh báo ảnh trùng phòng. |
| [backend/tests/postModeration.test.js](file:///c:/Users/ASUS/boarding-house-management-system/backend/tests/postModeration.test.js) | **7** | Toàn bộ 6 nhóm luật `RuleEngine-v5.0` + kiểm thử trùng ảnh 2 lớp (`SHA-256` + `sharp Perceptual dHash` trên ảnh PNG thật bị resize/nén JPEG/đổi sáng, tách biệt ảnh khác, lọc ảnh đơn sắc). |
| [backend/tests/apiIntegration.test.js](file:///c:/Users/ASUS/boarding-house-management-system/backend/tests/apiIntegration.test.js) | **4** *(trong 6)* | Kiểm thử tích hợp Chatbot v2.0: giá `"trên 4 triệu"`, `"2tr5"`, `"2 triệu rưỡi"`, chặn `out_of_scope`, và lệnh `"tìm mới"` chỉ đặt lại `context = {}`. |

---

## 5. Bộ Lệnh Chạy Lại Train & Test Nhanh (Nếu Hội Đồng Muốn Xem Trực Tiếp)

```powershell
# 1. Huấn luyện lại Chatbot NLP v2.0 (Leak-Free CV 5x5 + Holdout + xuất intent_model.joblib & metrics.json)
.\ai-service\.venv\Scripts\python.exe ai-service/train.py

# 2. Huấn luyện lại Stage 1 YOLOv8n-Region cục bộ (nếu cần)
.\ai-service\.venv\Scripts\python.exe ai-service/meter_ocr/train_region.py --epochs 30 --batch 8

# 3. Chạy toàn bộ 23 unit test của AI Service (~1 giây)
.\ai-service\.venv\Scripts\python.exe -m unittest discover -s ai-service/tests -v

# 4. Chạy toàn bộ 46 unit test của Backend (gồm RuleEngine SHA-256 + dHash & Chatbot v2.0, ~2.6 giây)
npm --prefix backend test
```
