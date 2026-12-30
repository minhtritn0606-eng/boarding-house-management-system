# Tài Liệu Chuyên Sâu Các Mô Hình AI & Hệ Thống Thông Minh Trong Dự Án (Ôn Bảo Vệ Đồ Án Tốt Nghiệp)

> **Dự án:** Hệ thống Hỗ trợ Quản lý và Tìm kiếm Phòng trọ (*Development of a Rental Room Management and Search Support System*)  
> **Sinh viên:** Phạm Minh Trí – `22IT313` (22SE1) · **GVHD:** ThS. Lê Viết Trường  
> **Mục tiêu tài liệu:** Tổng hợp **đầy đủ, chính xác 100% theo mã nguồn thực tế** toàn bộ kiến trúc, thuật toán, công thức toán học, siêu tham số, quy trình huấn luyện, số liệu đánh giá và **15 câu hỏi phản biện chuyên sâu về AI** để bạn trình bày thật tự tin trước Hội đồng.

---

## 1. Tổng Quan 4 Mô-đun AI & Tự Động Hóa Trong Hệ Thống

Hệ thống không dùng một API AI thương mại bên ngoài nào (như Gemini hay OpenAI) mà **tự chủ hoàn toàn 100% trên CPU**, phân bổ thành **4 mô-đun thông minh** đặt đúng vị trí kiến trúc để tối ưu độ trễ, chi phí và khả năng chịu lỗi:

| # | Mô-đun | Tên phiên bản | Nơi thực thi | Bản chất kỹ thuật | Tốc độ thực tế (CPU) |
|---|---|---|---|---|---|
| **1** | **Chatbot Tìm phòng tiếng Việt** | `SelfTrained-NLP-v2.0` | `ai-service` (Python / FastAPI) + `backend` | Học có giám sát (`Word+Char TF-IDF` + `Logistic Regression`, 9 ý định) + Xếp hạng `Cosine Similarity` + Trích xuất thực thể tiếng Việt | **1,67 ms / câu** |
| **2** | **Quét ảnh công tơ điện hàng loạt (1–30 ảnh)** | `Adaptive Hybrid v3.3` | `ai-service` (Python / FastAPI) | Thị giác máy tính 3 giai đoạn: `YOLOv8n-Region ONNX` → OpenCV + Lai thích nghi (`YOLOv8n-Digit 11 lớp` / `PaddleOCR TextRecognition rec-only`) → `Hungarian` + Rollover | **493,6 ms / ảnh** *(4 luồng batch)* |
| **3** | **Kiểm duyệt bài đăng tự động** | `RuleEngine-v5.0` | Trực tiếp trong `backend` (Node.js) | Hệ chuyên gia 6 nhóm luật + **Trùng ảnh 2 lớp (`SHA-256` & `Perceptual dHash 64-bit` qua `sharp`)** + `Sørensen–Dice` + Regex tiếng Việt | **1,35 – 32,11 ms / bài** |
| **4** | **Trợ lý AI Chủ trọ (Mobile)** | `Landlord Assistant` | Trực tiếp trong `backend` (Node.js) | Trích xuất thực thể thời gian/phòng/khách + Tổng hợp SQL thời gian thực cô lập theo `JWT` & `boardingHouseId` | **< 40 ms / câu** |

### Kiến trúc phối hợp & Cơ chế chịu lỗi (Fault Tolerance)

```mermaid
flowchart LR
    WEB["Website (React 19)"] -->|"POST /api/posts\nPOST /api/chatbot/message"| BE["Backend API (Node.js / Express 5)"]
    MOB["Mobile APK (Expo)"] -->|"POST /api/bills/batch-scan-meters\nPOST /api/landlord-ai/ask"| BE

    subgraph BE_IN["Xử lý trực tiếp trong Backend (Không phụ thuộc AI Service)"]
        R["RuleEngine-v5.0\n(6 nhóm luật + SHA-256 & dHash)"]
        LA["Landlord Assistant\n(SQL cô lập theo dãy trọ)"]
    end

    BE --> R
    BE --> LA
    BE -->|"MySQL2 Pool"| DB[("MySQL 8.0\n(21 bảng)")]

    BE -->|"HTTP nội bộ :8000\nTimeout 3.000 ms"| AI1["Chatbot NLP v2.0\n(intent_model.joblib)"]
    BE -->|"HTTP nội bộ :8000\nTimeout 120.000 ms"| AI2["Meter OCR v3.3\n(YOLOv8n ONNX + PaddleOCR)"]

    AI1 -.->|"Nếu offline / timeout / conf < 0.45"| FB1["Fallback lọc theo luật từ khóa"]
    AI2 -.->|"Nếu offline / timeout"| FB2["Trả aiOffline=true → Nhập tay an toàn"]
```

**3 lý do thiết kế rất "ăn điểm" khi trình bày:**
1. **Chi phí API = 0 đồng:** Không phụ thuộc hạn mức (quota) hay phí gọi API theo token/ảnh của Gemini/OpenAI — rất phù hợp mô hình Freemium cho nhà trọ nhỏ và vừa.
2. **Tách biệt rõ khối lượng tính toán:** Node.js xử lý I/O nhanh + kiểm duyệt bài đăng (`RuleEngine-v5.0`); Python/FastAPI chuyên trách tính toán ma trận ML & Computer Vision, không bao giờ làm nghẽn Event Loop của Backend.
3. **Chịu lỗi (Graceful Degradation):** Nếu `ai-service` tạm dừng để bảo trì, đăng bài vẫn kiểm duyệt bình thường (`RuleEngine-v5.0`), Chatbot chuyển sang lọc từ khóa dự phòng, và lập hóa đơn vẫn cho nhập chỉ số tay bình thường.

---

## 2. Mô Hình AI #1: Chatbot Tìm Phòng Tiếng Việt (`SelfTrained-NLP-v2.0`)

### 2.1. Các tệp mã nguồn & trọng số liên quan
- **Huấn luyện & đánh giá:** [ai-service/train.py](file:///c:/Users/ASUS/boarding-house-management-system/ai-service/train.py)
- **Tập dữ liệu:** [ai-service/dataset/chatbot_intents.json](file:///c:/Users/ASUS/boarding-house-management-system/ai-service/dataset/chatbot_intents.json)
- **Mô hình đã xuất & báo cáo chỉ số:** `ai-service/models/intent_model.joblib`, [ai-service/models/metrics.json](file:///c:/Users/ASUS/boarding-house-management-system/ai-service/models/metrics.json)
- **API suy luận:** [ai-service/app.py](file:///c:/Users/ASUS/boarding-house-management-system/ai-service/app.py) (`POST /api/ai/chat-analyze`)
- **Điều phối nghiệp vụ & trích xuất thực thể:** [backend/src/controllers/chatbotController.js](file:///c:/Users/ASUS/boarding-house-management-system/backend/src/controllers/chatbotController.js)

### 2.2. Dữ liệu huấn luyện & Tiền xử lý tiếng Việt
- **Dữ liệu gốc:** 565 mẫu câu thoại tiếng Việt thực tế tại Đà Nẵng.
- **Khử trùng lặp không dấu (`strip_vi_accents`):** Chuyển Unicode NFD, xóa toàn bộ dấu thanh (`Mn`), đổi `đ → d`, xóa ký tự đặc biệt rồi khử trùng lặp → thu được **560 mẫu sạch duy nhất** trên **9 lớp ý định**:

| STT | Lớp ý định (`tag`) | Số mẫu | Vai trò nghiệp vụ |
|---|---|---|---|
| 1 | `search_room` | 106 | Tìm phòng theo quận, đường, giá, diện tích, tiện ích |
| 2 | `out_of_scope` | 65 | Câu hỏi ngoài phạm vi (thời tiết, lập trình, bóng đá, lịch sử...) → **Chặn trả phòng ngẫu nhiên** |
| 3 | `ask_contact_booking` | 58 | Hỏi cách đặt lịch xem phòng, gọi điện, liên hệ chủ trọ |
| 4 | `ask_create_post` | 58 | Hỏi cách đăng tin cho thuê, duyệt tài khoản chủ trọ |
| 5 | `ask_current_room` | 58 | Hỏi chi tiết ngay về phòng đang mở xem (`currentPost`) |
| 6 | `ask_utilities` | 55 | Hỏi giá điện, nước, wifi, gửi xe, giờ giấc |
| 7 | `ask_deposit_contract` | 54 | Hỏi tiền cọc, hợp đồng thuê, quy định trả phòng |
| 8 | `greeting` | 53 | Chào hỏi, bắt đầu hội thoại |
| 9 | `ask_thanks_bye` | 53 | Cảm ơn, tạm biệt |
| | **Tổng cộng** | **560** | *(Lệnh `"tìm mới"` / `"xóa bộ lọc"` được xử lý riêng thành nhánh `reset_filter` tại Backend)* |

- **Biểu diễn song song có dấu + không dấu (`normalize_vi_text`):**
  - Mỗi câu đầu vào được ghép thành chuỗi `"{câu_có_dấu} {câu_không_dấu}"`.
  - **Ví dụ:** `"Tìm phòng 2tr5 gần Bách Khoa"` → `"tìm phòng 2tr5 gần bách khoa tim phong 2tr5 gan bach khoa"`.
  - **Tác dụng:** Dù người dùng gõ đủ dấu, thiếu dấu hay gõ tắt tiếng Việt, vector đặc trưng vẫn khớp chính xác.

### 2.3. Kỹ thuật trích xuất đặc trưng (`FeatureUnion` Word + Char-wb TF-IDF)
Thay vì chỉ dùng từ đơn (bag-of-words), mô hình kết hợp 2 bộ biến đổi TF-IDF song song trong `sklearn.pipeline.FeatureUnion`:
1. **`word_tfidf` (trọng số `1.15`):** `analyzer="word"`, `ngram_range=(1, 2)`, `sublinear_tf=True` → nắm bắt cụm từ ngữ nghĩa 1–2 chữ (*"điều hòa"*, *"đặt lịch"*, *"tiền cọc"*, *"phòng trọ"*).
2. **`char_tfidf` (trọng số `1.00`):** `analyzer="char_wb"`, `ngram_range=(2, 5)`, `sublinear_tf=True` → cắt chuỗi 2–5 ký tự trong ranh giới từ, cực mạnh khi gặp **lỗi chính tả, từ viết tắt** (*"khu vuc"*, *"2tr5"*, *"dhbk"*, *"phong tro"*).

Trọng số TF-IDF có nén log (`sublinear_tf=True`) giảm ảnh hưởng của từ lặp nhiều lần:
$$\text{TF-IDF}(t, d) = \big(1 + \ln \text{tf}(t, d)\big) \times \left(\ln \frac{1 + N}{1 + \text{df}(t)} + 1\right)$$

### 2.4. Quy trình huấn luyện & Đánh giá Chống Rò Rỉ Dữ Liệu (Leak-Free Protocol)
Đây là điểm khoa học rất mạnh của đồ án:
1. **Bước 1 — Khử trùng lặp không dấu trước khi chia:** Đảm bảo không có chuyện bản có dấu nằm ở tập Train còn bản không dấu của cùng câu đó lọt vào tập Test.
2. **Bước 2 — Tách Holdout 80/20 phân tầng TRƯỚC khi chọn mô hình:** `train_test_split(..., test_size=0.2, random_state=42, stratify=labels)` → **448 mẫu Train** và **112 mẫu Holdout độc lập** (khóa kín hoàn toàn).
3. **Bước 3 — Tuyển chọn mô hình CHỈ trên 448 mẫu Train:** Chạy **Repeated 5-Fold Stratified Cross-Validation (`5 folds × 5 repeats = 25 folds`)** để so sánh khách quan 3 thuật toán tuyến tính:
   - `MultinomialNB(alpha=0.25)`
   - `LogisticRegression(C=4.0, class_weight="balanced", max_iter=1000)`
   - `CalibratedClassifierCV(LinearSVC(C=1.0, class_weight="balanced"), cv=3)` *(hiệu chuẩn Platt scaling để xuất xác suất)*
4. **Bước 4 — Đánh giá 1 lần trên 112 mẫu Holdout & Refit triển khai:** Đánh giá mô hình thắng cuộc trên tập Holdout, sau đó huấn luyện lại đường ống thắng cuộc trên toàn bộ **560 mẫu** để xuất `models/intent_model.joblib`.

### 2.5. Kết quả thực nghiệm (Giả thuyết H2)

| Thuật toán (`Word 1–2 + Char-wb 2–5 TF-IDF`) | CV 5×5 Accuracy (448 train) | CV 5×5 Macro-F1 (448 train) | Holdout Acc (112 test) | Holdout Macro-F1 | Holdout Weighted-F1 |
|---|---|---|---|---|---|
| Multinomial Naive Bayes (`alpha = 0.25`) | 87,54% ± 2,92% | 86,85% ± 3,12% | 80,36% (90/112) | 78,98% | 79,26% |
| **Logistic Regression (`C = 4.0, balanced`) [Được chọn]** | **93,30% ± 2,34%** | **93,37% ± 2,39%** | **90,18% (101/112)** | **89,62%** | **90,09%** |
| Calibrated LinearSVC (`C = 1.0, cv = 3`) | 93,08% ± 2,37% | 93,09% ± 2,56% | 91,96% (103/112) | 91,56% | 91,89% |

- **F1-score từng lớp của Logistic Regression trên 112 mẫu Holdout:**
  - `greeting`: **100,00%** · `ask_thanks_bye`: **100,00%** · `search_room`: **95,45%** · `out_of_scope`: **91,67%** · `ask_utilities`: **88,00%** · `ask_contact_booking`: **85,71%** · `ask_deposit_contract`: **85,71%** · `ask_current_room`: **80,00%** · `ask_create_post`: **80,00%**.
- **Phân tích 11 lỗi nhầm trên 112 Holdout:** Chủ yếu do chồng lấp từ vựng tự nhiên tiếng Việt (VD: *"giá này đã bao gồm điện nước chưa"* giao thoa `ask_current_room` và `ask_utilities`, hay *"lịch sử chiến thắng điện biên phủ"* chứa chữ `"điện"` giao thoa `out_of_scope` và `ask_utilities`).
- **Tốc độ suy luận CPU:** Trung bình **1,67 ms / câu** (đo trên `20 × 112 = 2.240` lượt chạy liên tiếp — nhanh hơn gấp **>2×** so với bản v1.0).

### 2.6. Xếp hạng phòng ngữ nghĩa & Luồng xử lý thực tế
Khi `POST /api/chatbot/message` được gọi:
1. **Xếp hạng ngữ nghĩa (trong `ai-service/app.py`):**
   - Mỗi phòng đang `active` + `approved` được ghép văn bản có **nhân đôi trọng số các trường quan trọng** (`title ×2`, `district ×2`, `address ×2`, `amenities ×2`, cộng `description`, `price`, `area`).
   - Biến đổi bằng `FeatureUnion` (`word 1–2` trọng số `1.3` + `char_wb 3–5` trọng số `0.7`) rồi tính **Độ tương đồng Cosine** với câu hỏi:
     $$\text{Sim}(\vec{q}, \vec{d}_i) = \frac{\vec{q} \cdot \vec{d}_i}{\|\vec{q}\|_2 \cdot \|\vec{d}_i\|_2}$$
   - Chỉ giữ phòng có điểm `> 0.04`, lấy Top 5 `rankedRoomIds`.
2. **Định tuyến thông minh & Trích xuất thực thể (trong `chatbotController.js`):**
   - Chỉ chấp nhận nhánh AI khi xác suất dự đoán **`confidence >= 0.45`**.
   - **Ngăn trả phòng nhầm:** Lệnh thuần đặt lại (*"tìm mới"*, *"xóa bộ lọc"*) trả `context = {}` và lời nhắc tiêu chí, không xả danh sách phòng; câu hỏi `out_of_scope` từ chối lịch sự và không trả phòng ngẫu nhiên.
   - **Trích xuất thực thể tiếng Việt tự nhiên:** Hiểu giá viết tắt (*"2tr5"*, *"2 triệu rưỡi"*, *"dưới 3tr"*, *"trên 4 triệu"*, *"tầm 2tr"*), 7 quận/huyện Đà Nẵng, tên đường động, diện tích, 4 loại phòng (gồm cả nhà nguyên căn), 14 nhóm tiện ích đồng nghĩa, và sắp xếp (*"rẻ nhất"*, *"rộng nhất"*, *"mới nhất"*).
   - **Nhớ ngữ cảnh đa lượt (`mergeCriteriaWithContext`):** Lượt 1 hỏi *"Phòng Liên Chiểu"* → Lượt 2 hỏi *"Dưới 2tr5 có điều hòa"* → Bot tự gộp cả 3 điều kiện (Liên Chiểu + `≤ 2,5tr` + điều hòa).

---

## 3. Mô Hình AI #2: Quét Công Tơ Điện Hàng Loạt (`Adaptive Hybrid v3.3`)

Đây là mô-đun **kỹ thuật sâu nhất và ấn tượng nhất** của đồ án, giải quyết bài toán thực tế: nhà trọ Việt Nam dùng lẫn lộn cả **công tơ điện tử LCD 7-đoạn** (chữ đen nền sáng) lẫn **công tơ cơ con lăn** (chữ trắng nền đen, có ô chữ số màu đỏ `1/10 kWh` ở mép phải), chụp bằng điện thoại hay bị nghiêng, tối hoặc lóa kính.

### 3.1. Các tệp mã nguồn & trọng số liên quan
- **Mobile tiền xử lý:** [mobile/src/components/BatchMeterScanModal.tsx](file:///c:/Users/ASUS/boarding-house-management-system/mobile/src/components/BatchMeterScanModal.tsx) (giới hạn 1–30 ảnh, tự resize cạnh dài `1280px`, JPEG `0.72` để nhẹ băng thông & không tràn RAM)
- **Endpoint Batch đa luồng:** [ai-service/app.py](file:///c:/Users/ASUS/boarding-house-management-system/ai-service/app.py) (`POST /api/ai/batch-read-meters`)
- **Đường ống 3 giai đoạn:**
  - [ai-service/meter_ocr/pipeline.py](file:///c:/Users/ASUS/boarding-house-management-system/ai-service/meter_ocr/pipeline.py) (Giai đoạn 1 + Định tuyến Lai Thích nghi Giai đoạn 2b)
  - [ai-service/meter_ocr/preprocess.py](file:///c:/Users/ASUS/boarding-house-management-system/ai-service/meter_ocr/preprocess.py) (Giai đoạn 2a — OpenCV & Phân loại công tơ)
  - [ai-service/meter_ocr/postprocess.py](file:///c:/Users/ASUS/boarding-house-management-system/ai-service/meter_ocr/postprocess.py) (Giai đoạn 2b lọc hình học + Giai đoạn 3 Hungarian & Rollover)
- **Trọng số ONNX:** `ai-service/models/meter_region.onnx`, `ai-service/models/meter_digits.onnx`, [ai-service/models/meter_digits_classes.json](file:///c:/Users/ASUS/boarding-house-management-system/ai-service/models/meter_digits_classes.json)

### 3.2. Sơ đồ đường ống 3 giai đoạn (`Adaptive Hybrid v3.3`)

```mermaid
flowchart TD
    IN["1–30 ảnh công tơ từ Mobile\n(Resize 1280px · ThreadPoolExecutor 2–4 luồng)"] --> S1["GIAI ĐOẠN 1: YOLOv8n-Region ONNX (640×640)\nKhoanh 2 lớp: meter_reading & room_label\n(Nếu tối/mờ → CLAHE LAB fallback conf=0.15)"]

    S1 --> RL["ROI nhãn phòng (room_label)\nDeskew → PaddleOCR TextRec\nChuẩn hóa giữ tiền tố (B201, P101)"]
    S1 --> MR["ROI dãy số điện (meter_reading)"]

    MR --> S2A["GIAI ĐOẠN 2a: OpenCV (preprocess.py)\n1. Deskew (Canny + HoughLinesP)\n2. Cắt ô đỏ 1/10 kWh (HSV 32% mép phải)\n3. classify_meter_type()"]

    S2A -->|"Nền sáng (mean_luma >= 95)\n& không ô đỏ → LCD"| LCD["NHÁNH 1: Công tơ LCD 7-đoạn\nYOLOv8n-Digit ONNX 11 lớp (0..9, '.')\n+ Pad 25% + x-overlap > 55% + x-gap + Top-2\n(Chỉ gọi PaddleOCR nếu <4 số / conf<0.72 / x-gap)"]
    S2A -->|"Có ô đỏ HOẶC\nmean_luma < 95 → CƠ"| MECH["NHÁNH 2: Công tơ cơ con lăn\nOpenCV (Invert + CLAHE + Sharpen)\n→ PaddleOCR TextRecognition (rec-only)\n+ Multi-Variant Voting + Early-Stop (>=0.92)\n+ YOLOv8n-Digit phụ trợ"]

    RL --> S3
    LCD --> S3
    MECH --> S3

    S3["GIAI ĐOẠN 3: Hậu xử lý & Khớp phòng (postprocess.py)\n1. Thuật toán Hungarian (scipy linear_sum_assignment) + Levenshtein <= 1\n2. Bầu chọn ứng viên theo oldElectric + Top-2 + Công tơ quay vòng (999xx→000xx)\n3. Trả ảnh crop + cảnh báo → Chủ trọ XÁC NHẬN bằng mắt trước khi lập hóa đơn"]
```

### 3.3. Chi tiết kỹ thuật từng giai đoạn

#### Giai đoạn 1 — Phát hiện vùng (`YOLOv8n-Region ONNX`)
- **Mô hình:** YOLOv8n (phiên bản nhẹ nhất dòng YOLOv8) xuất định dạng mở **ONNX**, suy luận trực tiếp trên CPU bằng `ONNX Runtime` (`CPUExecutionProvider`).
- **Tiền xử lý đầu vào:** Letterbox về `640 × 640` giữ đúng tỷ lệ khung hình (đệm viền màu xám `114`), chuẩn hóa pixel về `[0, 1]`.
- **2 lớp nhận diện:** `0: meter_reading` (dãy số điện kWh) và `1: room_label` (nhãn số phòng viết tay/dán trên công tơ).
- **Ngưỡng:** `conf_thresh = 0.25`, NMS `iou_thresh = 0.45`.
- **CLAHE Fallback (chống ảnh thiếu sáng):** Nếu lượt đầu không tìm thấy `meter_reading`, hệ thống tự chuyển ảnh sang không gian màu **CIE LAB**, tăng cường tương phản kênh độ sáng `L` bằng `CLAHE(clipLimit=3.0, tileGridSize=(8,8))` và chạy lại ở ngưỡng `conf_thresh = 0.15`.
- **Dữ liệu & Kết quả huấn luyện:** **862 ảnh** (`768 train / 48 valid / 46 test`), huấn luyện **70 epochs** (có đủ cả nhãn `meter_reading` và `room_label` ở cả 3 tập). Tại checkpoint tốt nhất (`epoch 60`):
  - **Precision = 97,79%** · **Recall = 98,98%** · **mAP@0.5 = 97,92%** · **Peak mAP@0.5:0.95 = 79,97%**.

#### Giai đoạn 2a — Tiền xử lý OpenCV & Phân loại tự động (`preprocess.py`)
1. **Xoay thẳng ROI nghiêng (`deskew_roi`):** Dùng `Canny(50, 150)` + `HoughLinesP` tìm các đường thẳng nghiêng trong khoảng `[-22°, +22°]`, tính **trung vị có trọng số theo độ dài đoạn thẳng** (chống nhiễu nét chữ); nếu góc lệch trong `[1.5°, 20°]` thì xoay thẳng về `0°` bằng `warpAffine` nội suy `INTER_CUBIC`.
2. **Cắt bỏ ô thập phân màu đỏ 1/10 kWh (`strip_red_decimal_tail`):** Công tơ cơ Việt Nam có ô số cuối màu đỏ là phần thập phân (nếu đọc nhầm vào phần nguyên sẽ nhân 10 lần tiền điện!). Hệ thống chuyển sang không gian **HSV**, lọc dải màu đỏ (`H ∈ [0..12] ∪ [166..179]`, `S ≥ 75`, `V ≥ 45`), khử nhiễu bằng phép mở hình thái (`MORPH_OPEN`), kiểm tra 32% mép phải (`tail_start = 0.68w`) — nếu mật độ màu đỏ `≥ 4,5%` thì tự động cắt bỏ sạch phần đuôi đỏ!
3. **Phân loại tự động (`classify_meter_type`):**
   - Nếu có ô đỏ thập phân **HOẶC** độ sáng trung bình `mean_luma < 95` → **`mechanical_roller`** (công tơ cơ con lăn).
   - Ngược lại (`mean_luma ≥ 95`, không ô đỏ) → **`electronic_lcd`** (công tơ điện tử LCD 7-đoạn).
4. **Tạo biến thể ảnh tối ưu (`build_ocr_variants`):** Phóng to chiều cao tối thiểu `96px`, áp dụng `CLAHE(2.8)`, đảo màu nền đen (`invert=True`) cho công tơ cơ, làm sắc nét (`Unsharp Mask`), nhị phân hóa `Otsu`, và nối liền khe hở nét LCD 7-đoạn bằng `cv2.erode(3×3)`.

#### Giai đoạn 2b — Định tuyến Lai Thích Nghi (`pipeline.py` & `postprocess.py`)
*Tại sao phải dùng mô hình Lai?* Vì thực nghiệm cho thấy:
- **PaddleOCR** đọc tốt chữ in/viết tay và công tơ cơ, nhưng rất hay nhận nhầm chữ số **LCD 7-đoạn** bị đứt nét (và ở bản v3.1 chạy cả detector tốn 6–8 giây/ảnh!).
- **YOLOv8n-Digit tự huấn luyện** đọc chữ số LCD 7-đoạn cực nhanh (~39,6 ms CPU) và chuẩn xác, nhưng yếu hơn trên công tơ cơ nền đen cũ/mờ.

Do đó, `Adaptive Hybrid v3.3` định tuyến thông minh theo loại công tơ:
- **Nhánh 1 — Công tơ LCD (`electronic_lcd`):**
  - Chạy trước **`YOLOv8n-Digit ONNX` (11 lớp: `'0'`–`'9'` và dấu thập phân `'.'`, input `416×416`)**, có đệm viền `25%` (`BORDER_REPLICATE`) tránh mất số sát mép, `conf_thresh = 0.22`.
  - Áp dụng **3 kỹ thuật hậu kiểm hình học & xác suất** trong `postprocess.py`:
    1. **Lọc chồng lấp trục X (`_filter_x_overlap_dets`):** Nếu 2 khung chữ số đè nhau theo chiều ngang `> 55%`, chỉ giữ khung có `confidence` cao hơn (không loại dấu `.`).
    2. **Phát hiện khe trống mất chữ số (`_detect_digit_x_gap`):** Nếu khoảng cách tâm giữa 2 chữ số kề nhau `dx > 1,7 × median_dx` (dấu hiệu YOLO bị sót 1 chữ số ở giữa!) → lập tức gọi PaddleOCR kiểm chứng chéo!
    3. **Sinh ứng viên Top-2 (`_build_top2_digit_candidates`):** Trong `_run_yolov8_onnx`, ngoài lớp xác suất cao nhất (`Top-1`), hệ thống lưu thêm lớp cao thứ nhì (`Top-2`). Tại các chữ số mơ hồ (`conf < 0.85`, `alt_conf ≥ 0.08`, `alt_conf ≥ 12% conf`), sinh tối đa 3 chuỗi ứng viên thay thế (chuyên trị nhầm nét `1↔7`, `5↔6`, `8↔9`) để Stage 3 đối chiếu với chỉ số tháng trước!
  - Chỉ gọi bổ sung PaddleOCR khi số chữ số không nằm trong `4–5`, `conf < 0.72`, hoặc phát hiện `x-gap`.
- **Nhánh 2 — Công tơ cơ & Nhãn số phòng (`mechanical_roller`):**
  - Chạy **`PaddleOCR TextRecognition` ở chế độ `rec-only`** (tắt hoàn toàn 3 mô hình phụ không cần thiết: phát hiện khung văn bản `det`, phân loại hướng trang `orientation`, làm phẳng trang `unwarping` — vì YOLOv8n-Region + OpenCV Deskew đã cắt và xoay thẳng ROI xong rồi!).
  - Kết hợp **Multi-Variant Voting** trên các biến thể OpenCV + **Early-Stopping**: dừng vòng lặp ngay lập tức khi biến thể đầu đọc đủ `4–5` chữ số với độ tin cậy `>= 0.92` (giúp tăng tốc PaddleOCR lên **~14,5×–15,6×**!).
  - Chạy thêm `YOLOv8n-Digit` làm ứng viên phụ trợ cho Stage 3.
- **Tăng tốc Batch đa luồng:** Sử dụng `ThreadPoolExecutor` (`2–4 workers`, đọc từ `METER_OCR_WORKERS`), bảo vệ lời gọi PaddleOCR bằng `threading.Lock()`, giữ nguyên thứ tự ảnh trả về và cô lập lỗi từng ảnh.

#### Giai đoạn 3 — Khớp Phòng Toàn Cục & Kiểm Chứng Chỉ Số (`postprocess.py`)
1. **Chuẩn hóa mã phòng giữ tiền tố chữ cái (`normalize_room_code`):** Bỏ tiền tố `"Phòng"`, `"Room"`, `"P."`, sửa lỗi nhầm OCR (`O/D/Q → 0`, `I/l/| → 1`, `Z → 2`, `S → 5`, `G → 6`, `B → 8`) khi chuỗi có số, đồng thời **giữ nguyên ký tự tòa/dãy** như `B201`, `S102` (không xóa chữ cái như bản cũ).
2. **Ghép phòng tối ưu toàn cục bằng thuật toán Hungarian (`_solve_optimal_room_assignment`):**
   - Dùng `scipy.optimize.linear_sum_assignment` trên ma trận chi phí kích thước $N \times (M + N)$ ($N$ ảnh, $M$ phòng thật, cộng $N$ cột giả với `UNMATCHED_COST = 100` để không ép ghép ảnh lỗi vào phòng sai).
   - **Hàm chi phí:**
     - Khớp chính xác mã phòng: $\text{cost} = 0 - 2 \cdot \text{conf}_{\text{room}}$ (`-1.5` nếu chỉ số điện hợp lý với phòng đó, `+1.0` nếu bất hợp lý).
     - Khớp mờ (khoảng cách `Levenshtein == 1`, dài `≥ 2`): $\text{cost} = 10 - \text{conf}_{\text{room}}$ (`-2.0` nếu hợp lý, `+1.5` nếu bất hợp lý).
     - **Chống ghép nhầm ảnh chụp trùng:** Nếu mã phòng đọc được đã khớp 1 phòng thật trong DB mà chủ trọ vô tình chụp 2 ảnh cùng phòng đó, hệ thống chặn không cho ảnh thứ 2 nhảy sang phòng bên cạnh nếu chỉ số điện không bất hợp lý và `conf ≥ 0.85` → báo rõ cảnh báo *"Phòng X bị trùng trong đợt quét"*.
3. **Bầu chọn chỉ số theo tháng trước (`select_reading_with_previous_meter`) & Công tơ quay vòng (`compute_meter_delta`):**
   - Hỗ trợ **công tơ quay vòng (Rollover)**: 5 chữ số (`98500..99999 → 00000..01500`, modulo `100.000`) và 4 chữ số (`9500..9999 → 0000..01000`, modulo `10.000`).
   - Hỗ trợ **tự lược chữ số thập phân bị đọc thừa** (`v // 10` khi `v - old_electric > 1000`).
   - **Công thức chấm điểm từng ứng viên $c$:**
     $$\text{Score}(c) = 1{,}2 \cdot v_c + p_c + \text{bonus}(\Delta) - \text{pen}_{\text{trim}}$$
     Trong đó:
     - $\text{bonus}(\Delta) = +12{,}0$ (nếu $0 \le \Delta \le 600$ kWh; $+11{,}5$ nếu quay vòng), $+9{,}5$ (nếu $600 < \Delta \le 1500$ kWh), $-6{,}0$ (nếu $\Delta < 0$), $-3{,}0$ (nếu $\Delta > 1500$ kWh).
     - $\text{pen}_{\text{trim}} = 0{,}3$ nếu sinh từ phép lược chữ số cuối `v // 10`.
   - **Xác nhận bắt buộc (Human-in-the-Loop):** Trả kèm 2 ảnh cắt thực tế (`roomCrop`, `meterCrop`), danh sách `warnings` (âm, tăng `> 1000 kWh`, `conf < 70%`, khớp mờ, quay vòng) và trạng thái `matched` / `warning` / `needs_review` để chủ trọ đối chiếu bằng mắt trước khi bấm lập hóa đơn.

### 3.4. Kết quả thực nghiệm (Giả thuyết H3)
- **Tập huấn luyện YOLOv8n-Digit (11 lớp `'0'..'9', '.'`):** **8.080 ảnh** (`6.654 train / 951 valid / 475 test`, **44.414** hộp chữ số), huấn luyện 80 epochs trên Google Colab Tesla T4.

| Thành phần / Chế độ đánh giá | Tập kiểm chuẩn | Độ chính xác / Độ phủ | Thời gian xử lý (CPU) |
|---|---|---|---|
| **Stage 1: `YOLOv8n-Region` (2 lớp)** | 862 ảnh (`48 valid / 46 test`) | `mAP@0.5 = 97,92%` · `Peak mAP@0.5:0.95 = 79,97%` (`P = 97,79%`, `R = 98,98%`) | — |
| **Stage 2: `YOLOv8n-Digit` PyTorch (11 lớp)** | 469 ảnh test (2.615 box) | `mAP@0.5 = 94,48%` · `mAP@0.5:0.95 = 66,16%` · lớp `'.'` = `91,06%` | `1,7 ms` *(Colab T4 GPU)* |
| **Stage 2: `meter_digits.onnx` triển khai (11 lớp)** | 475 ảnh test (2.615 box) | **`mAP@0.5 = 92,96%`** · `F1@0.25 = 90,94%` · **mọi lớp > 90,6%** | **39,60 ms / ảnh** *(P95: 58,16 ms)* |
| **Chế độ 1:** Chỉ `YOLOv8n-Digit` 11 lớp (pad 25%) | 20 ảnh thực tế (LCD + Cơ) | Phủ nhận diện: **19/20 (95,0%)** *(tăng từ 73,3% ở v3.1)* | 89,9 ms / ảnh |
| **Chế độ 2:** `PaddleOCR TextRecognition` (`rec-only` + early-stop) | 20 ảnh thực tế (LCD + Cơ) | Phủ nhận diện: **20/20 (100,0%)** | 510,9 ms / ảnh *(nhanh hơn ~15× v3.1)* |
| **Chế độ 3:** `Adaptive Hybrid v3.3` (1 luồng) | 20 ảnh thực tế (LCD + Cơ) | Phủ nhận diện: **20/20 (100,0%)** | 525,6 ms / ảnh *(nhanh hơn ~11,5× v3.1)* |
| **Chế độ 4:** **`Adaptive Hybrid v3.3` (Batch 4 luồng)** | **20 ảnh thực tế (LCD + Cơ)** | **Phủ nhận diện: 20/20 (100,0%)**, giữ thứ tự & cô lập lỗi | **493,6 ms / ảnh** *(>11× so với 6.242 ms ở v3.1)* |

---

## 4. Hệ Chuyên Gia #3: Kiểm Duyệt Bài Đăng Đa Tầng (`RuleEngine-v5.0`)

### 4.1. Các tệp mã nguồn liên quan
- [backend/src/services/aiModeratorService.js](file:///c:/Users/ASUS/boarding-house-management-system/backend/src/services/aiModeratorService.js) (động cơ 6 nhóm luật)
- [backend/src/utils/imageHash.js](file:///c:/Users/ASUS/boarding-house-management-system/backend/src/utils/imageHash.js) (băm ảnh 2 lớp `SHA-256` + `Perceptual dHash 64-bit` qua `sharp`)
- [backend/src/models/postModel.js](file:///c:/Users/ASUS/boarding-house-management-system/backend/src/models/postModel.js) (tự động `ALTER TABLE` + backfill `image_hash` & `image_dhash`)
- [backend/src/controllers/adminExtendedController.js](file:///c:/Users/ASUS/boarding-house-management-system/backend/src/controllers/adminExtendedController.js) & [AdminPostDetailModal.tsx](file:///c:/Users/ASUS/boarding-house-management-system/web/src/components/admin/AdminPostDetailModal.tsx) (hiển thị bằng chứng trùng ảnh cho Admin)

### 4.2. Chi tiết 6 nhóm luật & Điểm rủi ro (`0 – 100`)

| Nhóm | Tiêu chí kiểm tra | Cơ chế kỹ thuật chi tiết | Điểm cộng |
|---|---|---|---|
| **1** | **Trùng lặp ảnh 2 lớp** | **Lớp 1 (`SHA-256`):** Băm nhị phân Base64 (đã giải mã bỏ MIME) hoặc URL chuẩn hóa (bỏ `?t=`, `?v=`...), truy vấn cực nhanh bằng B-Tree Index `idx_post_images_hash`.<br>**Lớp 2 (`Perceptual dHash 64-bit` qua `sharp`):** Chạy khi Lớp 1 chưa phát hiện trùng. Tự xoay EXIF (`.rotate()`) → bỏ alpha nền trắng → chuyển ảnh xám → thu về lưới **`9×8`** (72 pixel) → lọc ảnh đơn sắc (`max - min < 4` tránh dương tính giả) → so từng cặp pixel liền kề theo chiều ngang `p(x,y) > p(x+1,y)` tạo chuỗi **64 bit (`CHAR(16)` hex)** lưu `image_dhash`. So **khoảng cách Hamming `≤ 8` bit** (tương đồng thị giác **`≥ 87,5%`**) bằng phép `BigInt XOR` + đếm bit Kernighan → **bắt cả ảnh đã resize, nén lại JPEG/WebP, chỉnh nhẹ độ sáng/màu, cắt viền nhẹ**. | **+40** |
| **2** | **Trùng địa chỉ khác tài khoản** | Chuẩn hóa `LOWER(TRIM(address))` (dài `> 5` ký tự), đối chiếu các bài đăng của `user_id` khác. | **+30** |
| **3** | **Phá giá / Giá bất thường** | Tính giá trung bình $\bar{P}$ các bài `active` cùng `room_type` + `district` (khi `count ≥ 2`). Phạt nếu $P < 0{,}5\bar{P}$ (**+35**) hoặc $P > 3{,}5\bar{P}$ (**+15**). | **+35 / +15** |
| **4** | **Spam tần suất & Trùng nội dung** | **(4A)** Đăng `≥ 3` bài trong 10 phút (**+35**).<br>**(4B)** So tối đa 10 bài gần nhất trong 24h bằng **hệ số Sørensen–Dice** trên tập multiset bigram ký tự không dấu: $\text{Sim}_{\text{Dice}}(a,b) = \frac{2|B(a)\cap B(b)|}{(|a|-1)+(|b|-1)} \ge 0{,}85$ (**+35**). | **+35 / +35** |
| **5** | **Chất lượng bài đăng** | Mô tả `< 25` ký tự (**+20**); không có ảnh (**+15**); chữ IN HOA `≥ 75%` với `≥ 20` chữ cái (**+20**); diện tích vô lý `< 6 m²` hoặc phòng đơn `> 150 m²` (**+20**). | **+15 → +20** |
| **6** | **5 bộ luật Regex tiếng Việt không dấu** | Chuẩn hóa không dấu + gộp kiểu lách luật (`c.k`, `c-k → ck`; `s.t.k → stk`). Bắt: **(A1)** đòi cọc/phí xem phòng (+35), **(A2)** viết tắt `ck`/`stk` (+40), **(B)** chèn số tài khoản 7–16 số (+30), **(C)** spam tuyển CTV/vay tiền/cờ bạc (+40), **(D)** link rút gọn `bit.ly`/`t.me` hoặc ký tự rác (+30). | **+30 → +40** |

### 4.3. Tổng hợp quyết định (Human-in-the-Loop — Không tự xóa bài)
$$S_{\text{total}} = \min\big(100,\; S_{\text{img}} + S_{\text{addr}} + S_{\text{price}} + S_{\text{spam}} + S_{\text{qual}} + S_{\text{regex}}\big)$$
- $S_{\text{total}} < 30$ và $|F| = 0$ → **Tự động duyệt** (`approved` / `active`).
- $S_{\text{total}} \ge 30$ hoặc $|F| \ge 1$ → **Chờ kiểm duyệt** (`pending_review` / `pending`).
- $S_{\text{total}} \ge 70$ và $|F| \ge 2$ → **Rủi ro cao ưu tiên xử lý** (`pending_review` / `needs_review`).
- **Kết quả kiểm thử H1 (`postModeration.test.js`):** **7 / 7 test case PASS (100%)**, thời gian thực thi **`1,35 – 32,11 ms / case`** ngay trong Backend (bao gồm cả test ảnh PNG thật bị resize + nén JPEG + chỉnh độ sáng kiểm chứng lớp `dHash`).

---

## 5. Mô-đun #4: Trợ Lý AI Chủ Trọ Trên Mobile (`Landlord Assistant`)

- **Tệp mã nguồn:** [backend/src/controllers/landlordAiController.js](file:///c:/Users/ASUS/boarding-house-management-system/backend/src/controllers/landlordAiController.js), [mobile/src/components/LandlordAiModal.tsx](file:///c:/Users/ASUS/boarding-house-management-system/mobile/src/components/LandlordAiModal.tsx)
- **Cơ chế hoạt động:**
  1. Nhận `{ question, boardingHouseId, context }` kèm JWT → lấy `userId` tuyệt đối từ `req.user.id` và **lọc chặt dữ liệu theo đúng dãy trọ đang chọn (`boardingHouseId`)** (không gộp nhầm số liệu các dãy khác).
  2. Chuẩn hóa bỏ dấu (`removeAccents`) và tách thực thể:
     - **Thời gian:** `"tháng này"`, `"tháng trước"`, `"tháng 11"`, `"cả năm"`, `"hôm nay"`, `"ngày mai"`, `"tuần này"`, `"DD/MM/YYYY"`, kèm ngữ cảnh kế thừa lượt trước (`prevContext.lastMonth`).
     - **Đối tượng:** Số phòng (`P101`, `phòng 202`), số tầng (`tầng 2`), tên hoặc SĐT khách thuê (`findTenantByNameOrPhone`).
  3. Truy vấn tổng hợp trực tiếp từ MySQL và **tách bạch 3 con số kế toán** để không bị nhầm lẫn:
     - Tổng giá trị hóa đơn đã lập.
     - Doanh thu thực thu (`status = 'paid'`).
     - Công nợ còn thiếu (`status = 'unpaid'`).
- **Ưu điểm:** Số liệu chính xác tuyệt đối 100% theo CSDL thời gian thực (không bao giờ bị ảo giác số liệu như LLM sinh văn bản tự do!).

---

## 6. Bảng "Số Liệu Phải Nhớ" Trước Khi Bước Vào Phòng Bảo Vệ

| Hạng mục | Con số chính xác cần nhớ |
|---|---|
| **Tổng test tự động toàn hệ thống** | **69 / 69 PASS (100%)** (`46 Backend` + `23 AI Service`) |
| **Chatbot NLP v2.0 — Dữ liệu & Lớp** | **560 mẫu sạch** (khử trùng không dấu từ 565) · **9 ý định** (gồm `out_of_scope`) · chia **448 Train / 112 Holdout** |
| **Chatbot NLP v2.0 — Thuật toán & Điểm** | **Logistic Regression** (`Word 1–2 + Char-wb 2–5 TF-IDF`) · CV 5×5 Macro-F1 = **93,37% ± 2,39%** · Holdout Acc = **90,18%** (`search_room` F1 = **95,45%**, `out_of_scope` F1 = **91,67%**) · CPU **1,67 ms/câu** |
| **OCR Stage 1 (`YOLOv8n-Region`)** | **862 ảnh**, 2 lớp (`meter_reading`, `room_label`), 70 epochs → **mAP@0.5 = 97,92%**, **peak mAP@0.5:0.95 = 79,97%** |
| **OCR Stage 2 (`YOLOv8n-Digit`)** | **8.080 ảnh** (44.414 boxes), **11 lớp** (`0–9` và `.`) → PyTorch GPU **94,48%**, ONNX CPU **92,96% mAP@0.5** (**39,6 ms/ảnh**) |
| **OCR End-to-End (`Adaptive Hybrid v3.3`)** | 20 ảnh thực tế (LCD + Cơ): độ phủ **20/20 (100%)**, tốc độ **525,6 ms** (1 luồng) / **493,6 ms** (4 luồng) — **nhanh gấp >11×** so với v3.1 (6.242 ms) |
| **Kiểm duyệt (`RuleEngine-v5.0`)** | **6 nhóm luật** · Trùng ảnh 2 lớp: **SHA-256** + **Perceptual `dHash` 64-bit** (`9×8`, **Hamming ≤ 8** ≈ **≥ 87,5%**) · **7/7 PASS** · **1,35–32,11 ms/case** |
| **Triển khai Production** | **Azure Ubuntu 24.04 VPS** (`Standard_B2als_v2`, 2 vCPU / 4 GB RAM) · **Docker Compose** (4 container) · **Caddy HTTPS** (`boardinghouse.me`) + **Android `.apk`** |

---

## 7. 15 Câu Hỏi Phản Biện Chuyên Sâu Về AI & Gợi Ý Trả Lời Ăn Điểm

### Câu 1: Tại sao không gọi API của ChatGPT / Gemini / GPT-4o Vision cho nhanh mà lại tự huấn luyện model?
> **Trả lời:** Có 3 lý do thực tế gắn với bài toán kinh doanh nhà trọ vừa và nhỏ:
> 1. **Chi phí vận hành = 0:** Quét 20–30 ảnh công tơ mỗi tháng cho hàng trăm nhà trọ hoặc chat tìm phòng qua LLM/Vision API tính phí theo từng lượt sẽ phá vỡ mô hình Freemium giá rẻ (39k–99k/tháng).
> 2. **Tốc độ & tính kiểm soát:** Mô hình tự chủ chạy ONNX/Scikit-learn cục bộ trên CPU cho độ trễ chỉ `1,67 ms` cho Chatbot và `~0,49 s/ảnh` cho OCR, đồng thời không gửi ảnh giấy tờ/hóa đơn/dữ liệu phòng trọ ra bên thứ ba.
> 3. **Không ảo giác dữ liệu (Zero Hallucination):** Chatbot chỉ gợi ý phòng lấy từ MySQL thật; Trợ lý chủ trọ tính tổng tiền/công nợ bằng SQL thật thay vì để LLM tự cộng dễ sai số.

---

### Câu 2: Trong Bảng 12 Chatbot, `Calibrated LinearSVC` đạt Holdout `91,96%` cao hơn `Logistic Regression` (`90,18%`). Tại sao hệ thống vẫn chọn `Logistic Regression`? *(Câu hỏi phân loại sinh viên giỏi!)*
> **Trả lời:** Vì quy trình thực nghiệm tuân thủ nghiêm ngặt nguyên tắc **chống rò rỉ dữ liệu (Leak-Free)**:
> - Tập Holdout 112 mẫu được **khóa kín** chỉ dùng để kiểm tra cuối cùng một lần duy nhất.
> - Việc tuyển chọn mô hình phải dựa **hoàn toàn trên tập huấn luyện 448 mẫu** bằng **Repeated 5-Fold Stratified CV (25 folds)** để giảm phương sai ngẫu nhiên. Trên 25 folds này, **Logistic Regression đạt CV Macro-F1 cao nhất (`93,37% ± 2,39%`)** so với LinearSVC (`93,09% ± 2,56%`), đồng thời Logistic Regression xuất xác suất hậu nghiệm trực tiếp (softmax) mượt hơn mà không cần tầng hiệu chuẩn phụ. Nếu quay lại chọn LinearSVC sau khi đã nhìn thấy điểm Holdout thì sẽ mắc lỗi **Test-Set Leakage (tối ưu trên tập kiểm tra)**.

---

### Câu 3: Tại sao Chatbot dùng `FeatureUnion (Word + Char-wb TF-IDF)` mà không fine-tune PhoBERT hay Transformer?
> **Trả lời:** Tập dữ liệu nghiệp vụ phòng trọ Đà Nẵng hiện có **560 câu ngắn** (5–15 từ) trên 9 ý định đóng, chạy trên VPS **chỉ có 2 vCPU / 4 GB RAM không có GPU**.
> - PhoBERT yêu cầu ~500 MB–1 GB RAM, độ trễ CPU ~80–200 ms/câu và rất dễ overfitting trên tập < 1.000 mẫu.
> - Trong khi đó, kết hợp **Word n-gram (1–2)** (bắt cụm từ ngữ nghĩa) + **Char-wb n-gram (2–5)** (chống thiếu dấu, viết tắt tiếng Việt) + **Logistic Regression** chỉ tốn vài MB RAM, đạt **93,37% CV Macro-F1** và chạy **1,67 ms/câu** trên CPU. Khi mở rộng quy mô dữ liệu lớn hơn ở giai đoạn sau, hệ thống đã tách sẵn `ai-service` để dễ dàng thay bằng mô hình embedding tiếng Việt nhẹ.

---

### Câu 4: Tại sao phải khử trùng lặp theo chuỗi **không dấu** trước khi tách Train/Test 80/20?
> **Trả lời:** Trong dữ liệu tiếng Việt, nếu có 2 câu *"Tìm phòng gần Bách Khoa"* và *"tim phong gan bach khoa"*, nếu chỉ khử trùng lặp chuỗi gốc thì một câu có thể rơi vào tập Train, câu còn lại rơi vào tập Test. Khi chuẩn hóa song song có dấu + không dấu, mô hình sẽ "nhìn thấy đề thi trước" gây **rò rỉ dữ liệu (Data Leakage)** và thổi phồng độ chính xác ảo. Khử trùng lặp theo chuỗi không dấu trước khi tách 80/20 đảm bảo tập Holdout 112 mẫu là hoàn toàn mới mẻ.

---

### Câu 5: Nếu người dùng hỏi câu ngoài lề (VD: *"Thời tiết hôm nay sao?"*) hoặc bấm *"Tìm mới"* thì Chatbot xử lý thế nào?
> **Trả lời:** Bản v2.0 có 2 lớp bảo vệ:
> 1. Lớp ý định **`out_of_scope`** (65 mẫu huấn luyện, Holdout F1 = **91,67%**) kết hợp hàm kiểm tra tín hiệu tìm phòng (`hasExplicitRoomSearchSignal`) giúp Bot từ chối lịch sự, nhắc lại phạm vi hỗ trợ phòng trọ và **tuyệt đối không trả danh sách phòng ngẫu nhiên**.
> 2. Lệnh đặt lại thuần (*"tìm mới"*, *"xóa bộ lọc"*) được bắt riêng tại `chatbotController.js`, trả về `context = {}` và câu gợi ý nhập tiêu chí mới mà không xả danh sách phòng chung.

---

### Câu 6: Tại sao OCR công tơ điện lại dùng mô hình Lai (`YOLOv8n-Digit` + `PaddleOCR`) thay vì dùng 1 trong 2?
> **Trả lời:** Vì 2 loại công tơ phổ biến ở Việt Nam có đặc tính thị giác trái ngược nhau:
> - **Công tơ điện tử LCD 7-đoạn:** Chữ số đứt nét theo 7 thanh, PaddleOCR nhận dạng chữ thông thường hay đọc nhầm hoặc đứt số; ngược lại `YOLOv8n-Digit` 11 lớp tự huấn luyện trên 8.080 ảnh đạt **92,96% mAP@0.5 ONNX CPU** và chỉ tốn **~39,6 ms/ảnh**.
> - **Công tơ cơ con lăn & nhãn phòng viết tay:** Nền đen, phản quang, chữ số quay nửa vòng và chữ viết tay chủ trọ rất đa dạng — `PaddleOCR TextRecognition` mạnh hơn rõ rệt.
> - Do đó, bộ phân loại `classify_meter_type()` tự định tuyến sang đúng động cơ tối ưu cho từng ảnh, đồng thời giữ động cơ còn lại làm đối chiếu/dự phòng → đạt **20/20 (100%)** độ phủ trên cả hai loại công tơ.

---

### Câu 7: Nhờ đâu mà `Adaptive Hybrid v3.3` nhanh hơn gấp hơn 11 lần so với bản v3.1 (từ ~6,2 giây xuống ~0,49 giây/ảnh)?
> **Trả lời:** Nhờ **4 tối ưu kỹ thuật cốt lõi**:
> 1. Chuyển PaddleOCR sang chế độ **`TextRecognition` (`rec-only`)**, tắt hoàn toàn 3 mô hình nặng thừa thãi (Text Detection, Orientation Classification, Unwarping) vì YOLOv8n-Region + OpenCV Deskew đã cắt và xoay thẳng ROI rồi.
> 2. Áp dụng **Early-Stopping** trong vòng lặp đa biến thể: dừng ngay khi biến thể đầu đọc đủ 4–5 chữ số với độ tin cậy `≥ 0,92`.
> 3. Định tuyến công tơ LCD chạy thẳng **`YOLOv8n-Digit ONNX`** (~40 ms) mà không gọi PaddleOCR khi kết quả đã đủ 4–5 chữ số, `conf ≥ 0,72` và không có khe trống `x-gap`.
> 4. Chạy song song **Batch 4 luồng (`ThreadPoolExecutor`)** trên CPU (cô lập lock cho PaddleOCR), đưa thời gian hiệu dụng xuống **493,6 ms/ảnh**.

---

### Câu 8: Nếu ảnh chụp công tơ bị nghiêng hoặc có ô số thập phân màu đỏ (1/10 kWh) thì xử lý thế nào?
> **Trả lời:** Ngay ở Giai đoạn 2a (`preprocess.py`):
> - **Góc nghiêng:** `deskew_roi()` dùng `Canny + HoughLinesP` lấy trung vị góc nghiêng có trọng số độ dài đoạn thẳng, tự xoay thẳng về `0°` khi nghiêng từ `1,5°` đến `20°`.
> - **Ô thập phân đỏ:** `strip_red_decimal_tail()` phân đoạn dải màu đỏ trong không gian **HSV** ở 32% mép phải để cắt bỏ ô `1/10 kWh` trước khi OCR. Ngoài ra, nếu công tơ điện tử có dấu chấm `.` (VD `02198.2`), mô hình 11 lớp nhận diện được trực tiếp lớp `'.'` và chỉ lấy phần nguyên trước dấu chấm; cuối cùng Stage 3 vẫn có thêm bước tự lược `v // 10` nếu giá trị vượt `+1000 kWh` so với tháng trước.

---

### Câu 9: Thuật toán Hungarian trong Stage 3 giải quyết vấn đề gì so với ghép tham lam (Greedy)?
> **Trả lời:** Khi quét hàng loạt 20–30 ảnh, giả sử ảnh 1 đọc mờ mã phòng khớp được cả `P101` và `P102`, còn ảnh 2 chỉ khớp được `P101`. Nếu dùng **Greedy** (ảnh nào đến trước lấy trước), ảnh 1 chiếm mất `P101` khiến ảnh 2 không còn phòng để ghép!
> - **Thuật toán Hungarian (`scipy.optimize.linear_sum_assignment`)** tối ưu **tổng chi phí toàn cục** trên toàn bộ lô ảnh kết hợp khoảng cách Levenshtein `≤ 1` + độ tin cậy OCR + tính hợp lý của chỉ số điện so với `oldElectric` từng phòng.
> - Hơn nữa, ma trận chi phí mở rộng kích thước $N \times (M + N)$ (có cột giả `UNMATCHED_COST = 100`) và luật kiểm tra mã phòng gốc giúp **không ép ghép ảnh chụp trùng hoặc ảnh lỗi sang phòng khác**.

---

### Câu 10: Nếu công tơ bị quay vòng (VD `99980 → 00050`) hoặc chữ số bị nhầm nét (`1` thành `7`, `5` thành `6`) thì AI xử lý ra sao?
> **Trả lời:**
> - **Sửa nhầm nét bằng Top-2:** `_run_yolov8_onnx()` lưu cả lớp xác suất cao nhất (`Top-1`) và cao thứ nhì (`Top-2`). Với những chữ số mơ hồ (`conf < 0,85`), `_build_top2_digit_candidates()` sinh thêm ứng viên thay thế rồi Stage 3 đối chiếu với `oldElectric` tháng trước để chọn giá trị có lượng tiêu thụ hợp lý nhất (`0..600 kWh`).
> - **Quay vòng công tơ:** `compute_meter_delta()` tự phát hiện bước nhảy qua mốc `99999 → 00000` (5 số) và `9999 → 0000` (4 số) để tính đúng số kWh tiêu thụ thay vì báo lỗi chỉ số âm, đồng thời gắn cờ cảnh báo để chủ trọ xác nhận lại.

---

### Câu 11: Tại sao chống trùng ảnh lại thiết kế 2 lớp (`SHA-256` + `Perceptual dHash`) thay vì chỉ dùng 1 lớp `dHash`?
> **Trả lời:** Thiết kế **2 tầng (Fast-path Exact → Perceptual)** tối ưu cả tốc độ, bảo mật lẫn độ chính xác:
> 1. **Lớp 1 (`SHA-256`):** Tận dụng **B-Tree Index (`idx_post_images_hash`)** của MySQL để bắt trùng tuyệt đối 100% trong `< 1 ms` và xử lý luôn các ảnh dạng URL ngoài (không cần tải URL về server, tránh lỗ hổng **SSRF**).
> 2. **Lớp 2 (`Perceptual dHash 64-bit` qua `sharp`):** Chỉ chạy khi Lớp 1 không trùng; thu nhỏ ảnh Base64 về lưới xám `9×8`, so độ sáng ngang tạo mã 64 bit (`image_dhash`) và tính **khoảng cách Hamming `≤ 8` bit (tương đồng `≥ 87,5%`)** để bắt kẻ gian tải ảnh về **đổi kích thước, nén lại JPEG/WebP, chỉnh nhẹ sáng hay cắt viền nhẹ**.
> 3. **Cả 2 lớp chạy trực tiếp trong Backend Node.js** nên `RuleEngine-v5.0` hoàn toàn độc lập với `ai-service`.

---

### Câu 12: Tại sao chọn ngưỡng `Hamming ≤ 8` và phải lọc ảnh đơn sắc (`max - min < 4`)? `dHash` còn hạn chế gì?
> **Trả lời:**
> - Với mã 64 bit, khoảng cách `Hamming ≤ 8` tương đương độ tương đồng thị giác **`≥ 87,5%`**: đủ rộng để bắt ảnh nén lại (`d = 0..2`), đổi kích thước (`d = 0..3`), chỉnh sáng/cắt nhẹ (`d = 3..7`), nhưng đủ chặt để không báo nhầm giữa 2 phòng trọ khác nhau.
> - **Lọc ảnh đơn sắc (`max - min < 4`):** Vì một bức ảnh trắng trơn hay đen kịt có mọi pixel bằng nhau nên phép so sánh `p(x) > p(x+1)` luôn cho `0000000000000000`, dễ gây dương tính giả; trả về `null` giúp loại bỏ hoàn toàn lỗi này.
> - **Hạn chế trung thực:** `dHash` theo chiều ngang chưa kháng được ảnh bị **lật gương, xoay 90°/180° hoặc cắt ghép quá nặng** — hướng mở rộng sau MVP là bổ sung vector nhúng thị giác (visual embeddings) bất biến với phép xoay.

---

### Câu 13: Tại sao trên 20 ảnh công tơ thực tế chỉ báo "độ phủ trích xuất 20/20" mà không khẳng định 100% chính xác tuyệt đối ngoài thực tế?
> **Trả lời:** Đây là điểm thể hiện **tính trung thực khoa học** của báo cáo:
> - Độ chính xác mức từng ký tự đã được đo chuẩn hóa trên tập test **475 ảnh / 2.615 hộp ký tự** (`ONNX CPU mAP@0.5 = 92,96%`, `F1@0.25 = 90,94%`).
> - Còn 20 ảnh công tơ thực tế dùng để so sánh **tốc độ CPU và khả năng đọc được chỉ số trên cả LCD lẫn cơ** giữa 4 chế độ. Vì mẫu 20 ảnh chưa đủ lớn để đại diện cho mọi điều kiện chụp thực địa (mờ nặng, lóa sáng gắt, chữ viết tay xấu), báo cáo không thổi phồng số liệu mà quy định **bắt buộc hiển thị ảnh crop để chủ trọ xác nhận bằng mắt (Human-in-the-Loop)** trước khi sinh hóa đơn, đồng thời xếp việc đo CER/Exact Match trên tập thực địa lớn vào kế hoạch thử nghiệm 10–15 nhà trọ sau MVP.

---

### Câu 14: Làm sao đảm bảo hệ thống AI không bao giờ tính sai tiền điện/nước cho khách thuê?
> **Trả lời:** Hệ thống có **4 lớp khóa an toàn nghiệp vụ**:
> 1. AI OCR **không tự động tạo hóa đơn** — chỉ điền gợi ý kèm ảnh cắt vùng số phòng & chỉ số điện để chủ trọ rà soát/chỉnh sửa trước khi xác nhận.
> 2. Với dãy trọ tính nước theo **`m³`**, sau khi AI điền xong số điện, giao diện tự tô cảnh báo và **chặn không cho tạo hóa đơn 0 m³** khi chưa nhập chỉ số nước mới.
> 3. Hóa đơn kỳ đầu tự kế thừa **chỉ số ban đầu (`initial_electric_meter`, `initial_water_meter`)** khai báo khi tạo phòng thay vì mặc định `0`.
> 4. Cả Mobile và Backend (`validateBillMeterReadings`) đều khóa điều kiện `chỉ số mới ≥ chỉ số cũ` và không cho ghi đè hóa đơn đã thanh toán (`paid`).

---

### Câu 15: Nếu mở rộng lên 100.000 tin đăng và nhiều người dùng đồng thời thì phần AI cần nâng cấp gì?
> **Trả lời:** Kiến trúc tách mô-đun hiện tại cho phép nâng cấp từng thành phần mà không viết lại hệ thống:
> 1. **Kiểm duyệt ảnh:** Bổ sung chỉ mục tìm kiếm gần đúng (BK-Tree hoặc LSH / Vector Index) cho `image_dhash` thay vì quét tuyến tính khi số ảnh vượt hàng trăm nghìn, và chuyển lưu ảnh từ Base64 MySQL sang Object Storage (S3/R2).
> 2. **Chatbot NLP:** Lưu đệm (cache) ma trận TF-IDF bài đăng trên Redis thay vì dựng lại mỗi request, bổ sung dữ liệu câu hỏi thực tế ngoài Đà Nẵng và nâng cấp lên mô hình embedding tiếng Việt nhẹ.
> 3. **OCR Công tơ:** Mở rộng tập dữ liệu gán nhãn cho **đồng hồ nước cơ**, tách hàng đợi xử lý bất đồng bộ (Celery/Redis Queue) và chạy `ai-service` đa replica khi lưu lượng cuối tháng tăng cao.
