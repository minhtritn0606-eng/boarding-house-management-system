# 🏠 Boarding House Management System

> Hệ thống đa nền tảng quản lý nhà trọ & tìm kiếm phòng trọ tích hợp AI tự chủ (Self-hosted Computer Vision & Vietnamese NLP).

- 📘 [Tài liệu Kiến trúc & Chức năng chi tiết (PROJECT_DOCUMENTATION.md)](docs/project/PROJECT_DOCUMENTATION.md)
- 📝 [Báo cáo rà soát dự án (PROJECT_REVIEW_REPORT.md)](docs/project/PROJECT_REVIEW_REPORT.md)

---

## 🎯 Tổng quan hệ thống

Hệ thống kết nối đồng bộ giữa **Website (Người thuê & Quản trị viên)**, **Mobile App (Chủ trọ)**, **Backend RESTful API**, **MySQL Database** và **AI Microservice tự huấn luyện (không phụ thuộc API thương mại bên thứ 3)**:

- **🌐 Website (`web/`):** Tìm kiếm & lọc phòng trọ đa tiêu chí, bản đồ tương tác Leaflet, lưu phòng, so sánh phòng, đặt lịch xem phòng, đăng tin (kiểm duyệt tự động `RuleEngine-v5.0` + chống trùng ảnh SHA-256), Chatbot AI tìm phòng đa lượt & trang Quản trị (Admin Dashboard).
- **📱 Mobile App (`mobile/`):** Quản lý nhà trọ, phòng, đơn giá điện/nước (hỗ trợ nước theo `m³` hoặc theo đầu người), khách thuê, hợp đồng, lịch hẹn, hóa đơn điện nước + ảnh biên lai + **VietQR & Webhook thanh toán**, **Quét ảnh công tơ điện hàng loạt bằng AI** (tự tối ưu kích thước ảnh `≤ 1280px` trước khi gửi), và **Trợ lý AI Chủ trọ** với thao tác nhanh 1 chạm (Gọi điện, Mở Zalo, Đánh dấu đã thu tiền).
- **⚙️ Backend (`backend/`):** Node.js + Express 5 RESTful API, xác thực JWT + phân quyền (`tenant`, `landlord`, `admin`), SSE thông báo thời gian thực, động cơ kiểm duyệt bài đăng đa tầng `RuleEngine-v5.0`.
- **🤖 AI Microservice (`ai-service/`):** Python FastAPI chạy 100% cục bộ gồm 2 mô-đun AI tự huấn luyện:
  1. **Chatbot NLP tiếng Việt:** Phân loại 8 ý định bằng `Char-ngram TF-IDF (2–5) + CalibratedLinearSVC` (345 mẫu sạch — **Repeated 5×5 CV Accuracy `90.80% ± 2.66%`**, **Holdout Accuracy `91.30%`**, **Macro-F1 `91.42%`**) kết hợp xếp hạng phòng theo độ tương đồng Cosine.
  2. **Nhận diện Công tơ điện 3 giai đoạn (`Adaptive Hybrid v3.3`):**
     - *Stage 1:* `YOLOv8n-Region` v3 (`models/meter_region.onnx`, 70 epoch) khoanh vùng `meter_reading` và `room_label`.
     - *Stage 2 (Định tuyến Lai Thích nghi + Đa luồng):* OpenCV (`Deskew` xoay thẳng + lọc ô đỏ thập phân `HSV` + `CLAHE`) phân loại **Công tơ điện tử LCD 7-đoạn** (`YOLOv8n-Digit` **11 lớp `0..9, .`**, `mAP@0.5 = 94.48%`, lọc trùng `x-overlap` & phát hiện sót số `x-gap`) và **Công tơ cơ con lăn / Nhãn số phòng** (`PaddleOCR TextRecognition` rec-only + Early-Stopping), xử lý song song đa luồng `ThreadPoolExecutor`.
     - *Stage 3:* Kết hợp **Top-2 xác suất chữ số** với chỉ số tháng trước (`oldElectric`), hỗ trợ **công tơ quay vòng (`999xx → 000xx`)**, và khớp phòng tối ưu toàn cục bằng thuật toán **Hungarian (`linear_sum_assignment`)**.

---

## 🛠️ Công nghệ sử dụng

| Thành phần | Công nghệ chính |
| :--- | :--- |
| **Website (`web/`)** | React 19, TypeScript, Vite 8, React Router v6, Leaflet Map |
| **Mobile (`mobile/`)** | React Native, Expo, TypeScript, Expo Image Picker / Image Manipulator / Notifications / ViewShot |
| **Backend (`backend/`)** | Node.js, Express 5, MySQL (`mysql2`), JWT, Bcrypt, Nodemailer |
| **AI Service (`ai-service/`)** | Python 3.11+, FastAPI, Uvicorn, scikit-learn, SciPy, ONNX Runtime, OpenCV, PaddleOCR, Ultralytics YOLOv8n |
| **Database (`database/`)** | MySQL (`database/schema.sql`) |

---

## 📂 Cấu trúc thư mục

```text
boarding-house-management-system/
├── ai-service/                         # Microservice AI (FastAPI)
│   ├── app.py                          # REST API: /health, /api/ai/chat-analyze, /api/ai/batch-read-meters
│   ├── train.py                        # Huấn luyện & đánh giá Chatbot NLP
│   ├── requirements.txt                # Thư viện Python runtime
│   ├── dataset/
│   │   └── chatbot_intents.json        # Tập dữ liệu ý định Chatbot tiếng Việt (345 mẫu)
│   ├── meter_ocr/
│   │   ├── preprocess.py               # Giai đoạn 2a: OpenCV (Deskew, HSV cắt ô đỏ, CLAHE, phân loại công tơ)
│   │   ├── pipeline.py                 # Điều phối Stage 1 & Stage 2 (YOLOv8n ONNX + PaddleOCR TextRecognition)
│   │   ├── postprocess.py              # Giai đoạn 2b & 3: x-overlap/x-gap, Top-2, quay vòng, khớp phòng Hungarian
│   │   └── train_region.py             # Script huấn luyện Stage 1 cục bộ
│   ├── models/                         # Trọng số triển khai (.onnx, .joblib, classes.json, metrics.json)
│   ├── notebooks/                      # Toàn bộ Jupyter Notebook huấn luyện (Colab/Local) & vẽ biểu đồ báo cáo
│   └── tests/                          # Bộ unit test tự động Meter OCR (unittest)
├── backend/                            # Node.js Express 5 REST API + RuleEngine-v5.0
│   ├── .env.example                    # Biến môi trường mẫu
│   ├── src/                            # Kiến trúc MVC: config, routes, controllers, models, services, middlewares, utils
│   └── tests/                          # Bộ kiểm thử tự động (node --test)
├── web/                                # Website React + TypeScript + Vite
│   ├── .env.example
│   └── src/
├── mobile/                             # Ứng dụng di động Chủ trọ (React Native Expo)
│   ├── .env.example
│   └── src/
├── database/
│   └── schema.sql                      # Lược đồ MySQL chuẩn hợp nhất
├── docs/                               # Tài liệu dự án (project/), báo cáo Word (reports/) & biểu đồ (figures*/)
├── start-all.ps1                       # Script khởi chạy toàn bộ hệ thống bằng 1 lệnh (Windows)
└── README.md
```

---

## 🚀 Hướng dẫn cài đặt & khởi chạy

### 1. Cài đặt lần đầu

1. **Khởi tạo MySQL Database & biến môi trường:**
   Import file `database/schema.sql` vào MySQL, sao chép `backend/.env.example` thành `backend/.env` rồi điền thông tin kết nối DB, `JWT_SECRET` và `AI_SERVICE_URL=http://127.0.0.1:8000`.

2. **Cài đặt thư viện Node.js:**
   ```powershell
   cd backend; npm install
   cd ..\web; npm install
   cd ..\mobile; npm install
   ```

3. **Cài đặt môi trường Python cho AI Service:**
   ```powershell
   cd ai-service
   python -m venv .venv
   .\.venv\Scripts\pip.exe install -r requirements.txt
   ```

---

### 2. Chạy toàn bộ hệ thống bằng 1 lệnh (Windows PowerShell)

Từ thư mục gốc dự án:

```powershell
# Khởi chạy đồng thời AI Service (:8000) + Backend (:5000) + Web (:5173)
.\start-all.ps1

# Khởi chạy đầy đủ kèm Mobile App (Expo)
.\start-all.ps1 -WithMobile
```

Kiểm tra nhanh trạng thái AI Service sau khi khởi động:
- `http://localhost:8000/health` → xác nhận `models_loaded: true` và `meter_ocr` (`region_ready`, `digit_ready`, `paddle_ready` đều `true`).

### 3. Hoặc chạy thủ công từng dịch vụ

```powershell
# Terminal 1 — AI Service (cổng 8000)
cd ai-service
.\.venv\Scripts\uvicorn.exe app:app --host 0.0.0.0 --port 8000

# Terminal 2 — Backend API (cổng 5000)
cd backend
npm run dev

# Terminal 3 — Website (cổng 5173)
cd web
npm run dev

# Terminal 4 — Mobile App (Expo)
cd mobile
npx expo start
```

---

## 🧪 Kiểm thử & Huấn luyện lại mô hình

```powershell
# Chạy bộ test Backend (19 bài test: kiểm duyệt RuleEngine-v5.0, auth, webhook, chatbot)
cd backend; npm test

# Chạy bộ test AI Service (21 bài test: tối ưu PaddleOCR, x-overlap/x-gap, Top-2, quay vòng, Hungarian)
cd ai-service; .\.venv\Scripts\python.exe -m unittest discover -s tests -v

# Kiểm tra build TypeScript Website
cd web; npm run build

# Kiểm tra TypeScript Mobile App
cd mobile; npx tsc --noEmit

# Huấn luyện lại Chatbot NLP & xuất lại models/metrics.json
cd ai-service; .\.venv\Scripts\python.exe train.py
```

---

## 👨‍💻 Tác giả

**Phạm Minh Trí** — Sinh viên Kỹ thuật Phần mềm  
Trường Đại học Công nghệ Thông tin và Truyền thông Việt - Hàn (VKU)
