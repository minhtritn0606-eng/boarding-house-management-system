# TÀI LIỆU MÔ TẢ CHI TIẾT CÁC SƠ ĐỒ, LƯU ĐỒ VÀ BIỂU ĐỒ BÁO CÁO ĐỒ ÁN TỐT NGHIỆP

> **Đề tài:** Xây dựng Hệ thống Quản lý và Tìm kiếm Phòng trọ Thông minh Đa Nền tảng (*Boarding House Management System*)  
> **Mục đích tài liệu:** Cung cấp đặc tả đầy đủ (bố cục, thành phần, luồng dữ liệu, nhánh điều kiện, số liệu gốc và mã Mermaid chuẩn) cho toàn bộ **11 hình kỹ thuật** trong báo cáo (**Hình 2.1 – Hình 2.7** ở Chương 2 và **Hình 3.7 – Hình 3.10** ở Chương 3) để đưa vào các công cụ vẽ chuyên dụng như **Draw.io (diagrams.net)**, **Mermaid Live**, **Eraser.io**, **dbdiagram.io**, **Whimsical**, **Lucidchart**, **Figma**, **Canva**, **Napkin AI** hoặc **Excel/Matplotlib**.

---

## 0. Quy chuẩn thiết kế chung cho toàn bộ hình trong báo cáo

- **Kích thước & độ phân giải:** Khổ giấy A4 chuẩn VKU (vùng nội dung rộng tối đa `16 cm`). Xuất định dạng **PNG 300 DPI** hoặc **SVG vector**; kích cỡ chữ trong hình khi đặt vào Word tương đương `9–11 pt` (đọc rõ khi in, không chữ siêu nhỏ).
- **Phông chữ đề xuất:** `Times New Roman` (đồng nhất văn bản) hoặc `Segoe UI` / `Inter` / `Roboto` (hiện đại, rõ dấu tiếng Việt).
- **Bảng màu học thuật đồng nhất (nền trắng `#FFFFFF`, viền mảnh sắc nét):**
  - **Xanh dương (`#1D4ED8` / nền `#EFF6FF`):** Tầng Giao diện người dùng, Tài khoản & Chủ trọ, luồng thông tin chính.
  - **Xanh ngọc/lá (`#047857` / nền `#ECFDF5`):** Tầng Backend, Cơ sở/Phòng/Bài đăng, trạng thái Hợp lệ / Đạt yêu cầu.
  - **Cam/Vàng đậm (`#B45309` / nền `#FFFBEB`):** Dịch vụ AI độc lập, Hóa đơn/Thanh toán, trạng thái Cảnh báo / Chờ duyệt.
  - **Tím (`#6D28D9` / nền `#F5F3FF`):** Nhóm Khách thuê & Hợp đồng, Phân khúc khách hàng.
  - **Đỏ (`#B91C1C` / nền `#FEF2F2`):** Từ chối truy cập (HTTP 400/401/403/404), Rủi ro cao, Cơ cấu chi phí.
  - **Xám đậm (`#334155` / nền `#F8FAFC`):** Tương tác/Nhật ký quản trị, Tích hợp ngoài, Chú thích.
- **Quy ước hình khối chuẩn ISO 5807 cho các lưu đồ (`Hình 2.3` – `Hình 2.7`):**
  - **Hình viên thuốc / Oval:** Điểm Bắt đầu và Kết thúc.
  - **Hình chữ nhật bo góc:** Bước xử lý / gọi dịch vụ / lưu cơ sở dữ liệu.
  - **Hình thoi:** Điểm rẽ nhánh điều kiện (ghi rõ nhãn `Đúng` / `Sai` hoặc `Có` / `Không`).
  - **Khung chữ nhật nét liền/nét đứt:** Gom nhóm giai đoạn hoặc phân hệ xử lý.
  - **Mũi tên nét liền:** Luồng chính hoặc khóa ngoại (FK); **Mũi tên nét đứt:** Luồng dự phòng (fallback), luồng song song hoặc tham chiếu lô-gic.
- **Lưu ý thuật ngữ đồng nhất với báo cáo:** Dùng *"công tơ điện"* (không dùng *"đồng hồ điện"*), *"21 bảng dữ liệu quan hệ"* (không gắn nhãn `1NF`), *"đề xuất ghép mã phòng"* (không dùng *"tự ghép mã phòng"*), *"băm mật khẩu bằng Bcrypt"* (không dùng *"mã hóa mật khẩu"*).

---

## CHƯƠNG 2 — KIẾN TRÚC, CƠ SỞ DỮ LIỆU VÀ 5 LƯU ĐỒ GIẢI PHÁP

---

### Hình 2.1. Sơ đồ kiến trúc tổng thể hệ thống

- **Loại sơ đồ:** Sơ đồ kiến trúc phân tầng (Layered System Architecture Diagram).
- **Khuyến nghị bố cục:** Khổ ngang (tỷ lệ `4:3` hoặc `16:11`), chia thành 4 khối tầng từ trên xuống dưới, riêng hàng 3 đặt **Dịch vụ AI độc lập** (trái) song song với **Tầng dữ liệu MySQL** (phải) để thể hiện rõ AI Microservice **không phải tầng trung gian bắt buộc** mà chỉ được Backend gọi chọn lọc cho 2 tác vụ. Hàng dưới cùng là dải **Tích hợp ngoài**.
- **Chi tiết nội dung từng khối:**
  1. **Tầng 1 — Tầng giao diện người dùng (Presentation Layer):** gồm 3 khối đặt ngang nhau:
     - *Website Người tìm phòng & Chủ nhà trọ* (`React 19 · TypeScript · Vite · Context API`): Tìm kiếm, lọc đa tiêu chí, so sánh bài đăng, bản đồ tương tác `Leaflet/OpenStreetMap`, bản đồ nhúng & liên kết chỉ đường `Google Maps`, đặt lịch xem phòng không cần đăng nhập, Chatbot tiếng Việt, đăng và quản lý bài đăng.
     - *Bảng điều khiển Quản trị (Admin Dashboard)* (`React 19 · TypeScript · React Router DOM`): 8 phân mục (Tổng quan hệ thống, Duyệt tài khoản, Trung tâm thông báo, Người dùng & Phân quyền, Cơ sở & Dãy trọ, Bài đăng & Kiểm duyệt AI, Danh mục phòng & Tiện ích, Hệ thống & Nhật ký).
     - *Ứng dụng di động Chủ nhà trọ* (`React Native · Expo · TypeScript · Context API`): Tổng quan tỷ lệ lấp đầy và doanh thu, quản lý nhiều dãy trọ, phòng vật lý, khách thuê chính, người ở ghép, hợp đồng, lịch hẹn, quét lô 1–30 ảnh công tơ điện OCR, lập hóa đơn kèm ảnh biên lai VietQR và Trợ lý chủ nhà trọ.
  2. **Giao tiếp Tầng 1 ↔ Tầng 2 (3 mũi tên 2 chiều):**
     - Website ↔ Backend: `RESTful API (HTTP/JSON + JWT)` và `Server-Sent Events (SSE)` đẩy cập nhật một chiều.
     - Admin Dashboard ↔ Backend: `RESTful API (Admin Routes + JWT)` và `SSE` cập nhật kiểm duyệt.
     - Mobile App ↔ Backend: `RESTful API (HTTP/JSON + JWT)`, tải lô ảnh công tơ điện và nhận `Expo Push`.
  3. **Tầng 2 — Tầng xử lý nghiệp vụ (Backend Application Layer — Node.js & Express 5):**
     - *Thanh Tầng trung gian bảo mật (Middlewares):* Xác thực chữ ký JWT · Kiểm tra khóa (`users.is_locked`) · Phân quyền RBAC (`admin` / `landlord` / `poster`) · Cô lập dữ liệu (`ownershipHelper.js` theo `landlord_id`) · `Bcrypt & CORS`.
     - *Khối trái — 13 Nhóm tuyến RESTful API & Controllers:* `/api/auth`, `/api/houses`, `/api/rooms`, `/api/posts`, `/api/tenants`, `/api/contracts`, `/api/bills`, `/api/payments`, `/api/appointments`, `/api/notifications`, `/api/chatbot`, `/api/landlord-ai`, `/api/admin`.
     - *Khối phải — Tầng dịch vụ lõi (Backend Services):*
       - `aiModeratorService (RuleEngine-v5.0)`: Kiểm duyệt 6 nhóm luật chạy trực tiếp tại Backend (SHA-256 Base64/URL, địa chỉ, lệch giá, tần suất 10 phút / Sørensen–Dice 24h, chất lượng, Regex 4 nhóm).
       - `realtimeService`: Hub SSE một chiều kèm tín hiệu `: ping` 25 giây.
       - `pushNotificationService & emailService`: Expo Push (`timeout 5.000 ms`) & Nodemailer SMTP.
       - `localAiService`: Giao tiếp HTTP nội bộ tới dịch vụ AI (`timeout 3.000 ms` cho Chatbot / `120.000 ms` cho OCR lô) kèm dự phòng ngoại tuyến.
  4. **Tầng 3 (trái) — Dịch vụ AI độc lập (AI Microservice — Python & FastAPI, chạy cục bộ CPU):**
     - *Mũi tên kết nối từ Backend (nét cam nổi bật):* `HTTP/JSON nội bộ — Chỉ gọi cho Chatbot & OCR công tơ` (`/health`, `/api/ai/chat-analyze`, `/api/ai/batch-read-meters`).
     - *Mô-đun 1 — NLP Chatbot tìm phòng (`SelfTrained-NLP-v1.0`):* Chuẩn hóa tiếng Việt song song có dấu + không dấu; `Char-ngram TF-IDF (2–5)` + `Calibrated LinearSVC` (tuyển chọn qua `Repeated 5×5 Stratified CV` trên 276 mẫu train, đánh giá `Holdout 69 mẫu độc lập`, huấn luyện triển khai trên 345 mẫu); xếp hạng bài đăng bằng `Cosine Similarity (TF-IDF 1–2 gram)`.
     - *Mô-đun 2 — Thị giác máy tính nhận dạng công tơ điện lai thích nghi (`Adaptive Hybrid v3.1`):* `YOLOv8n-Region ONNX (640×640)` → `OpenCV (Deskew / HSV cắt ô đỏ / CLAHE)` → định tuyến thích nghi `LCD` (`YOLOv8n-Digit 320×320`, 10 lớp) vs `công tơ cơ` (`PaddleOCR` đa biến thể) → bầu chọn theo chỉ số cũ (`oldElectric`) & ghép mờ `Levenshtein`.
  5. **Tầng 4 (phải) — Tầng lưu trữ dữ liệu (MySQL 8.0+ / InnoDB — 21 bảng dữ liệu quan hệ):**
     - *Mũi tên kết nối từ Backend:* `mysql2/promise Connection Pool (CRUD & RuleEngine-v5.0)` — `Prepared Statements · Giao dịch ACID · Ràng buộc khóa ngoại`.
     - Liệt kê 5 nhóm nghiệp vụ: Tài khoản & Chủ trọ (2), Cơ sở, Phòng & Bài đăng (8), Khách thuê & Hợp đồng (3), Cấu hình, Hóa đơn & Thanh toán (5), Tương tác & Giám sát (3).
     - Ghi chú chân khối: *21 bảng dữ liệu quan hệ · Động cơ InnoDB · Bộ mã `utf8mb4` · Tách biệt `rooms` (phòng vật lý) và `posts` (bài đăng) · Cột `post_images.image_hash` (SHA-256, `idx_post_images_hash`).*
  6. **Dải đáy — Tích hợp ngoài (External Integrations — khung nét đứt):** `OpenStreetMap (Map Tiles)` · `Google Maps (Nhúng & Chỉ đường)` · `Expo Push API` · `SMTP Server (Nodemailer)` · `VietQR & Webhook (Chuẩn bị đối soát SePay/Casso)`.

- **Mã Mermaid mẫu (dán vào Draw.io / Mermaid Live / Eraser.io):**
```mermaid
flowchart TB
    subgraph L1["1. TẦNG GIAO DIỆN NGƯỜI DÙNG (PRESENTATION LAYER)"]
        direction LR
        WEB["Website Người tìm phòng & Chủ nhà trọ\nReact 19 · TypeScript · Vite\nLọc đa tiêu chí, So sánh, Leaflet/OSM,\nĐặt lịch, Chatbot, Đăng tin"]
        ADM["Bảng điều khiển Quản trị (8 phân mục)\nReact 19 · React Router DOM\nTổng quan, Duyệt TK, Thông báo, Người dùng,\nCơ sở, Kiểm duyệt AI, Danh mục, Nhật ký"]
        MOB["Ứng dụng di động Chủ nhà trọ\nReact Native · Expo · TypeScript\nDãy trọ, Phòng, Khách thuê, Người ở ghép,\nHợp đồng, Quét lô OCR, VietQR, Trợ lý"]
    end

    subgraph L2["2. TẦNG XỬ LÝ NGHIỆP VỤ (BACKEND — NODE.JS & EXPRESS 5 :5000)"]
        direction TB
        MW["Tầng trung gian bảo mật (Middlewares)\nJWT · Kiểm tra users.is_locked · RBAC (admin/landlord/poster) · ownershipHelper (7 tài nguyên) · Bcrypt & CORS"]
        subgraph L2Body[" "]
            direction LR
            API["13 Nhóm tuyến RESTful API\n/api/auth, /houses, /rooms, /posts,\n/tenants, /contracts, /bills, /payments,\n/appointments, /notifications,\n/chatbot, /landlord-ai, /admin"]
            SVC["Dịch vụ lõi Backend\n• aiModeratorService (RuleEngine-v5.0)\n• realtimeService (SSE : ping 25s)\n• pushNotificationService & emailService\n• localAiService (Timeout & Fallback)"]
        end
        MW --> API
        API <--> SVC
    end

    subgraph L3["3. DỊCH VỤ AI ĐỘC LẬP (PYTHON & FASTAPI :8000 — CPU CỤC BỘ)"]
        direction TB
        NLP["Mô-đun 1: Chatbot NLP (SelfTrained-NLP-v1.0)\nChar-ngram TF-IDF (2–5) + Calibrated LinearSVC\n8 ý định (276 train / 69 Holdout) · Cosine TF-IDF"]
        OCR["Mô-đun 2: OCR công tơ lai thích nghi (v3.1)\nYOLOv8n-Region → OpenCV (Deskew/HSV/CLAHE)\nLCD: YOLOv8n-Digit (10 lớp) | Cơ: PaddleOCR\nBầu chọn oldElectric · Levenshtein"]
    end

    subgraph L4["4. TẦNG DỮ LIỆU (MYSQL 8.0+ / INNODB — 21 BẢNG DỮ LIỆU QUAN HỆ)"]
        direction TB
        DB["boarding_house_db (utf8mb4 · ACID · FK)\n1. Tài khoản & Chủ trọ (2)\n2. Cơ sở, Phòng & Bài đăng (8 · tách rooms/posts · image_hash)\n3. Khách thuê & Hợp đồng (3)\n4. Cấu hình, Hóa đơn & Thanh toán (5)\n5. Tương tác & Giám sát (3)"]
    end

    EXT["TÍCH HỢP NGOÀI: OpenStreetMap · Google Maps (Nhúng/Chỉ đường) · Expo Push API · SMTP (Nodemailer) · VietQR & Webhook SePay/Casso"]

    WEB <-->|"RESTful API + JWT / SSE"| L2
    ADM <-->|"Admin API + JWT / SSE"| L2
    MOB <-->|"RESTful API + JWT / Lô OCR / Expo Push"| L2

    SVC <-->|"HTTP nội bộ — Chỉ gọi Chatbot (3s) & OCR (120s)"| L3
    L2 <-->|"mysql2/promise Pool (CRUD & RuleEngine-v5.0)"| L4
    L2 -.->|"Gọi dịch vụ ngoài"| EXT
    L1 -.->|"Bản đồ / Chỉ đường"| EXT
```

---

### Hình 2.2. Sơ đồ thực thể – kết hợp (ERD) của cơ sở dữ liệu

- **Loại sơ đồ:** Sơ đồ thực thể – kết hợp (Entity–Relationship Diagram — Crow's Foot / `1 — N` / `1 — 1`).
- **Khuyến nghị công cụ tốt nhất:** **dbdiagram.io** hoặc **Draw.io** (khổ ngang lớn `16:11` hoặc `3:2`, chia màu theo 5 nhóm nghiệp vụ).
- **Quy ước đường nối quan trọng:**
  - **Đường nét liền (`1 — N` hoặc `1 — 1`):** Ràng buộc khóa ngoại (FK) thực thi trực tiếp tại tầng MySQL/InnoDB.
  - **Đường nét đứt (`1 - - N`):** Tham chiếu lô-gic ở tầng ứng dụng (áp dụng cho `admin_audit_logs`, `viewing_requests`, `room_types` để không mất dấu vết lịch sử).
- **Danh sách đầy đủ 21 bảng và cột chính theo 5 nhóm nghiệp vụ:**
  1. **Nhóm Tài khoản & Chủ trọ (2 bảng — màu xanh dương):**
     - `users`: `PK id`, `full_name`, `UQ email`, `password_hash`, `phone`, `role (admin/landlord/poster)`, `approval_status`, `is_locked`, `created_at`
     - `landlords`: `PK id`, `FK user_id → users.id`, `company_name`, `address`, `identity_number`, `created_at`
  2. **Nhóm Cơ sở, Phòng & Bài đăng (8 bảng — màu xanh lá):**
     - `boarding_houses`: `PK id`, `FK landlord_id → landlords.id`, `name`, `address`, `city`, `district`, `ward`, `latitude`, `longitude`, `description`
     - `rooms` *(Phòng vật lý)*: `PK id`, `FK boarding_house_id → boarding_houses.id`, `title`, `floor`, `price`, `area`, `room_type`, `status`, `is_published`, `electric_rate`, `water_rate`, `internet_fee`, `trash_fee`
     - `posts` *(Bài đăng Website — tách biệt `rooms`)*: `PK id`, `FK landlord_id → landlords.id`, `FK boarding_house_id → boarding_houses.id`, `title`, `description`, `price`, `area`, `room_type`, `address`, `district`, `lat/lng`, `status`, `view_count`, `contact_clicks`, `ai_risk_score`, `ai_review_status`, `ai_flags`, `ai_summary`
     - `post_images`: `PK id`, `FK post_id → posts.id`, `image_url`, `IDX image_hash (VARCHAR(64) SHA-256)`, `is_primary`, `created_at`
     - `room_types`: `PK id`, `name`, `UQ code`, `description`, `is_active` *(tham chiếu lô-gic với `posts.room_type` / `rooms.room_type`)*
     - `amenities`: `PK id`, `UQ name`, `UQ code`, `icon`
     - `room_amenities` *(bảng nối N–N)*: `PK/FK room_id → rooms.id`, `PK/FK amenity_id → amenities.id`, `created_at`
     - `post_amenities` *(bảng nối N–N)*: `PK/FK post_id → posts.id`, `PK/FK amenity_id → amenities.id`, `created_at`
  3. **Nhóm Khách thuê & Hợp đồng (3 bảng — màu tím):**
     - `tenants`: `PK id`, `FK user_id → users.id`, `FK landlord_id → landlords.id`, `full_name`, `phone`, `email`, `id_card`, `hometown`, `job`, `emergency_contact`
     - `tenant_roommates` *(bảng tách người ở ghép)*: `PK id`, `FK tenant_id → tenants.id`, `name`, `phone`, `id_card`, `hometown`
     - `contracts`: `PK id`, `contract_number`, `FK room_id → rooms.id`, `FK tenant_id → tenants.id`, `FK landlord_id → landlords.id`, `start_date`, `end_date`, `deposit_amount`, `rent_amount`, `status`
  4. **Nhóm Cấu hình, Hóa đơn & Thanh toán (5 bảng — màu cam):**
     - `house_utility_settings` *(quan hệ 1–1)*: `PK id`, `UQ/FK house_id → boarding_houses.id`, `electric_rate`, `water_rate`, `internet_fee`, `trash_fee`, `internet_unit`, `trash_unit`, `payment_due_day`, `notification_prefs`
     - `house_banking_settings` *(quan hệ 1–1)*: `PK id`, `UQ/FK house_id → boarding_houses.id`, `bank_bin`, `bank_name`, `bank_account`, `bank_holder_name`, `webhook_secret`
     - `utility_bills`: `PK id`, `bill_number`, `month`, `FK room_id → rooms.id`, `FK tenant_id → tenants.id`, `landlord_id`, `room_fee`, `old/new_electric_meter`, `old/new_water_meter`, `internet_fee`, `trash_fee`, `other_fee`, `total_amount`, `paid_amount`, `status`, `payment_code`, `qr_url`
     - `payments`: `PK id`, `FK bill_id → utility_bills.id`, `FK tenant_id → tenants.id`, `amount`, `payment_method`, `payment_date`, `status`
     - `payment_transactions`: `PK id`, `UQ casso_id`, `FK bill_id → utility_bills.id`, `payment_code`, `amount`, `description`, `transaction_time`
  5. **Nhóm Tương tác & Giám sát (3 bảng — màu xám đậm):**
     - `viewing_requests`: `PK id`, `room_id (ref)`, `landlord_id (ref)`, `visitor_name`, `phone`, `viewing_date`, `viewing_time`, `status`, `note`
     - `notifications`: `PK id`, `FK user_id → users.id`, `title`, `message`, `type`, `link`, `is_read`, `created_at`
     - `admin_audit_logs`: `PK id`, `admin_id (ref)`, `admin_name`, `action_type`, `target_type`, `target_id`, `details`, `created_at`

- **Mã Mermaid ERD chuẩn (dán vào Mermaid Live / Draw.io):**
```mermaid
erDiagram
    users ||--o{ landlords : "1:N"
    users ||--o{ notifications : "1:N"
    users ||--o{ tenants : "1:N (user_id)"
    users ||..o{ admin_audit_logs : "ref (admin_id)"

    landlords ||--o{ boarding_houses : "1:N"
    landlords ||--o{ posts : "1:N"
    landlords ||--o{ tenants : "1:N"
    landlords ||--o{ contracts : "1:N"
    landlords ||..o{ viewing_requests : "ref"

    boarding_houses ||--|| house_utility_settings : "1:1"
    boarding_houses ||--|| house_banking_settings : "1:1"
    boarding_houses ||--o{ rooms : "1:N"
    boarding_houses ||--o{ posts : "1:N"

    posts ||--o{ post_images : "1:N (image_hash SHA-256)"
    posts ||--o{ post_amenities : "1:N"
    amenities ||--o{ post_amenities : "1:N"
    room_types ||..o{ posts : "ref (room_type)"

    rooms ||--o{ room_amenities : "1:N"
    amenities ||--o{ room_amenities : "1:N"
    rooms ||--o{ contracts : "1:N"
    rooms ||--o{ utility_bills : "1:N"
    rooms ||..o{ viewing_requests : "ref"

    tenants ||--o{ tenant_roommates : "1:N"
    tenants ||--o{ contracts : "1:N"
    tenants ||--o{ utility_bills : "1:N"
    tenants ||--o{ payments : "1:N"

    utility_bills ||--o{ payments : "1:N"
    utility_bills ||--o{ payment_transactions : "1:N (UQ casso_id)"
```

---

### Hình 2.3. Lưu đồ bộ máy hỗ trợ kiểm duyệt bài đăng tự động (`RuleEngine-v5.0`)

- **Loại sơ đồ:** Lưu đồ thuật toán (Flowchart — top-down).
- **Khuyến nghị bố cục:** Dọc (`4:5`), phần giữa chia thành 1 khung lớn gồm **6 ô nhóm luật** (lưới 3 cột × 2 hàng) chạy tuần tự trong Backend Node.js (`aiModeratorService.js`), sau đó hợp nhất điểm và đi qua 2 hình thoi quyết định theo nguyên tắc *human-in-the-loop* (không tự xóa bài).
- **Chi tiết chính xác các bước và ngưỡng:**
  1. **Bắt đầu:** Nhận bài đăng (Tạo mới / Cập nhật / Kiểm tra lại) & xác định `currentUserId` qua bảng `landlords`.
  2. **Khối 6 nhóm luật cộng dồn điểm rủi ro `S_db` ngay tại Backend:**
     - *Nhóm 1 — Đối chiếu ảnh (`computeImageHash` SHA-256):* Base64 giải mã nhị phân rồi băm SHA-256; URL bỏ tham số cache tạm (`t, ts, v, _, cb, cache`) rồi băm SHA-256 chuỗi URL (đối chiếu tham chiếu, không tải ảnh gốc). Trùng tài khoản khác (`l.user_id ≠ currentUserId`) → `+40 điểm` & gắn cờ.
     - *Nhóm 2 — Trùng địa chỉ giữa tài khoản khác:* Khi `|address| > 5` ký tự, so `LOWER(TRIM(address))`. Trùng tài khoản khác → `+30 điểm` & gắn cờ.
     - *Nhóm 3 — Lệch giá so với mặt bằng CSDL:* Tính giá trung bình `P̄` các bài `active` cùng `room_type` & `district`/`city` khi `count_posts ≥ 2`. Giá `< 0,5·P̄` → `+35 điểm`; giá `> 3,5·P̄` → `+15 điểm`.
     - *Nhóm 4 — Chống spam tần suất & trùng văn bản:* `≥ 3` bài cùng tài khoản trong `10 phút` → `+35 điểm`; so `Sørensen–Dice` trên bigram ký tự với tối đa `10` bài trong `24 giờ` gần nhất, nếu `≥ 0,85` → `+35 điểm`.
     - *Nhóm 5 — Kiểm tra chất lượng dữ liệu:* Mô tả `< 25` ký tự (`+20`); không có ảnh (`+15`); tỷ lệ chữ IN HOA `≥ 75%` với `≥ 20` chữ cái (`+20`); diện tích `< 6 m²` hoặc phòng đơn `private > 150 m²` (`+20`).
     - *Nhóm 6 — Bộ luật Regex tiếng Việt (4 nhóm, đã chuẩn hóa NFD, `đ→d`, `c.k→ck`, `s.t.k→stk`):* A1 lừa cọc/phí xem (`+35`), A2 viết tắt `ck/stk` (`+40`), B chèn STK 7–16 chữ số (`+30`), C spam tuyển CTV/vay/cờ bạc (`+40`), D link rút gọn/ký tự rác (`+30`).
  3. **Tổng hợp & Khử trùng cờ:** `F = RemoveDuplicates(flags)`, `S_total = min(100, S_db)` *(không tự động xóa bài đăng)*.
  4. **Hình thoi 1:** `S_total ≥ 70 và |F| ≥ 2 ?`
     - `Đúng` → **Mức rủi ro cao (Ưu tiên duyệt):** `ai_review_status = 'pending_review'`, `status = 'needs_review'`.
     - `Sai` → **Hình thoi 2:** `S_total ≥ 30 hoặc |F| ≥ 1 ?`
       - `Đúng` → **Mức nghi vấn (Chờ duyệt):** `ai_review_status = 'pending_review'`, `status = 'pending'`.
       - `Sai` → **Hợp lệ (Đủ điều kiện hiển thị):** `ai_review_status = 'approved'`, `status = 'active'`.
  5. **Lưu kết quả:** Ghi `ai_risk_score`, `ai_review_status`, `ai_flags`, `ai_summary`, `status` vào bảng `posts` → **Kết thúc** (trả JSON qua API).

- **Mã Mermaid mẫu:**
```mermaid
flowchart TD
    S(["BẮT ĐẦU: Nhận bài đăng (Tạo mới / Cập nhật / Kiểm tra lại) & xác định user_id"])
    subgraph R["BỘ MÁY KIỂM DUYỆT ĐA CHIỀU TẠI BACKEND (RuleEngine-v5.0 — S_db)"]
        direction LR
        R1["1. Đối chiếu ảnh (SHA-256)\nBase64: nhị phân | URL: bỏ cache\nTrùng TK khác: +40 điểm"]
        R2["2. Trùng địa chỉ TK khác\n|addr| > 5, LOWER(TRIM)\nTrùng hoàn toàn: +30 điểm"]
        R3["3. Lệch giá (count >= 2)\nGiá < 0,5·P̄: +35 điểm\nGiá > 3,5·P̄: +15 điểm"]
        R4["4. Spam & Sørensen–Dice\n>= 3 bài/10 phút: +35 điểm\nDice >= 0,85 (24h, <=10 bài): +35"]
        R5["5. Chất lượng dữ liệu\nMô tả <25 (+20) · Không ảnh (+15)\nIN HOA >=75% (+20) · DT lỗi (+20)"]
        R6["6. Regex tiếng Việt (4 nhóm)\nA1 cọc (+35) · A2 ck/stk (+40)\nB STK (+30) · C spam (+40) · D rác (+30)"]
    end
    AGG["Tổng hợp & Khử trùng cờ (Human-in-the-loop)\nF = RemoveDuplicates(flags) | S_total = min(100, S_db)\nKhông tự động xóa bài đăng"]
    D1{"S_total >= 70\nvà |F| >= 2 ?"}
    D2{"S_total >= 30\nhoặc |F| >= 1 ?"}
    H["Mức rủi ro cao (Ưu tiên duyệt)\nai_review_status = 'pending_review'\nstatus = 'needs_review'"]
    M["Mức nghi vấn (Chờ duyệt)\nai_review_status = 'pending_review'\nstatus = 'pending'"]
    OK["Hợp lệ (Hiển thị công khai)\nai_review_status = 'approved'\nstatus = 'active'"]
    SAVE["Lưu vào bảng posts (ai_risk_score, ai_review_status, ai_flags, ai_summary, status)"]
    E(["KẾT THÚC: Trả kết quả kiểm duyệt về API"])

    S --> R --> AGG --> D1
    D1 -->|"Đúng"| H --> SAVE
    D1 -->|"Sai"| D2
    D2 -->|"Đúng"| M --> SAVE
    D2 -->|"Sai"| OK --> SAVE
    SAVE --> E
```

---

### Hình 2.4. Lưu đồ xử lý ngôn ngữ tự nhiên của Chatbot tìm kiếm phòng trọ

- **Loại sơ đồ:** Lưu đồ xử lý đa tầng kết hợp rẽ nhánh AI & dự phòng (Flowchart — top-down).
- **Khuyến nghị bố cục:** Dọc (`4:5`), làm nổi bật khung cam **Gọi dịch vụ AI nội bộ (`POST /api/ai/chat-analyze`, timeout 3.000 ms)** và nhánh dự phòng (fallback) khi AI ngoại tuyến hoặc `confidence < 0,45`.
- **Chi tiết các bước:**
  1. **Bắt đầu:** Nhận `message`, `currentPostId` (tùy chọn), `prevContext` từ Website (`POST /api/chatbot/message`).
  2. **Truy vấn dữ liệu thực:** Lấy danh sách bài đăng đang hiển thị từ MySQL (`posts WHERE status = 'active'`) và xác định `currentPost` (nếu người dùng đang xem trang chi tiết phòng).
  3. **Trích xuất tiêu chí & Hợp nhất ngữ cảnh nhiều lượt:** `analyzeQuery` rút trích quận/địa danh, khoảng giá, diện tích, loại phòng, tiện ích, lệnh xóa lọc; `mergeCriteriaWithContext` hợp nhất với `prevContext` (hoặc lập khoảng giá `[0,7·P, 1,3·P]` khi hỏi phòng tương tự `currentPost`).
  4. **Khối Dịch vụ AI nội bộ (`/api/ai/chat-analyze` — Timeout `3.000 ms`):**
     - *Song song 1 — Phân loại 8 nhóm ý định:* Chuẩn hóa tiếng Việt song song → `Char-ngram TF-IDF (2–5)` + `Calibrated LinearSVC (cv = 3)` → trả `intent` & `confidence`.
     - *Song song 2 — Xếp hạng tương đồng văn bản:* `TF-IDF (1–2 gram)` + `Cosine Similarity` → chọn tối đa 5 bài có `Sim > 0,03` (`rankedPostIds`).
  5. **Hình thoi 1:** `Dịch vụ AI phản hồi hợp lệ và confidence ≥ 0,45 ?`
     - `Không (Dự phòng quy tắc)` → nhảy thẳng sang bước **Lọc tiêu chí cấu trúc (`applyCriteriaFilter`)**.
     - `Có` → **Hình thoi 2:** `Ý định là search_room hay nhóm Hỏi đáp / Phòng hiện tại?`
       - *Nhánh 7 nhóm Hỏi đáp (`greeting`, `ask_current_room`, `ask_contact_booking`, `ask_deposit_contract`, `ask_utilities`, `ask_create_post`, `ask_thanks_bye`):* Phản hồi trực tiếp theo ý định (riêng `ask_current_room` đọc thông tin `currentPost`, nếu chưa mở phòng thì nhắc chọn phòng).
       - *Nhánh `search_room`:* Chạy `applyCriteriaFilter` lọc theo tiêu chí cấu trúc đã hợp nhất → Xếp hạng ưu tiên theo `rankedPostIds` (nếu không có thì lấy 5 bài đầu) → Đóng gói `replyText`, tối đa 5 thẻ `suggestedPosts`, `nextContext` và `filterUrl`.
  6. **Kết thúc:** Trả JSON về giao diện Chatbot Website.

- **Mã Mermaid mẫu:**
```mermaid
flowchart TD
    S(["BẮT ĐẦU: Nhận message, currentPostId, prevContext"])
    Q1["Truy vấn MySQL: posts WHERE status = 'active'\nXác định bài đăng hiện tại (currentPost) nếu có"]
    Q2["Trích xuất tiêu chí & Hợp nhất ngữ cảnh nhiều lượt\nanalyzeQuery + mergeCriteriaWithContext\n(Quận, giá, diện tích, tiện ích, phòng tương tự [0,7P..1,3P])"]
    subgraph AI["GỌI DỊCH VỤ AI NỘI BỘ (/api/ai/chat-analyze — Timeout 3.000 ms)"]
        direction LR
        AI1["Phân loại 8 nhóm ý định\nChar-ngram TF-IDF (2–5) + Calibrated LinearSVC\nTrả về intent & confidence"]
        AI2["Xếp hạng tương đồng (Top-5)\nTF-IDF (1–2 gram) + Cosine Similarity\nChọn tối đa 5 bài có Sim > 0,03 (rankedPostIds)"]
    end
    D1{"AI phản hồi và\nconfidence >= 0,45 ?"}
    D2{"Ý định là\nsearch_room ?"}
    FAQ["Phản hồi trực tiếp 7 nhóm ý định\n• greeting / 5 nhóm FAQ: trả lời hướng dẫn\n• ask_current_room: đọc chi tiết currentPost"]
    FLT["Lọc tiêu chí cấu trúc (applyCriteriaFilter)\nLọc theo khoảng giá, quận, diện tích, loại phòng, tiện ích"]
    RNK["Xếp hạng ưu tiên trên tập đã lọc\nƯu tiên thứ tự rankedPostIds (tối đa 5 thẻ bài đăng)"]
    PACK["Đóng gói replyText, suggestedPosts (<=5), nextContext & filterUrl"]
    E(["KẾT THÚC: Trả kết quả JSON về Chatbot Website"])

    S --> Q1 --> Q2 --> AI --> D1
    D1 -->|"Không (Dự phòng quy tắc)"| FLT
    D1 -->|"Có"| D2
    D2 -->|"Không (7 nhóm hỏi đáp)"| FAQ --> E
    D2 -->|"Có (search_room)"| FLT --> RNK --> PACK --> E
```

---

### Hình 2.5. Lưu đồ quy trình thị giác máy tính lai thích nghi nhận dạng chỉ số công tơ điện theo lô (`Adaptive Hybrid v3.1`)

- **Loại sơ đồ:** Lưu đồ đa giai đoạn có phân nhánh thích nghi (Multi-stage Adaptive Pipeline Flowchart).
- **Khuyến nghị bố cục:** Dọc lớn (`3:4`), chia rõ 3 khối giai đoạn màu xanh dương (`Giai đoạn 1`), vàng/cam (`Giai đoạn 2`) và xanh lá (`Giai đoạn 3`), kèm nhánh ngoại lệ ở đầu (HTTP 400 & dự phòng ngoại tuyến) và hộp xác nhận trực quan của chủ nhà trọ ở cuối.
- **Chi tiết chính xác các bước:**
  1. **Bắt đầu:** Nhận lô ảnh Base64 và danh sách phòng vật lý kèm chỉ số điện cũ (`oldElectric`) tại `POST /api/bills/batch-scan-meters`.
  2. **Kiểm tra đầu vào (`batchScanMetersHandler`):** `1 ≤ số ảnh ≤ 30 ?` → `Sai` trả **HTTP 400 (Validation Error)**.
  3. **Kiểm tra trạng thái dịch vụ AI:** `Dịch vụ AI & mô hình sẵn sàng ?` → `Không` trả chế độ **Dự phòng ngoại tuyến (`aiOffline = true`)** với trạng thái `needs_review` để chủ nhà trọ nhập tay trực tiếp.
  4. **Giai đoạn 1 — Phát hiện vùng quan tâm (`YOLOv8n-Region ONNX`, CPU):**
     - Giải mã RGB → Letterbox `640 × 640` (đệm xám 114) → suy luận `meter_region.onnx` (`conf = 0,25`, `NMS IoU = 0,45`) cho 2 lớp: Lớp 0 (`meter_reading`) và Lớp 1 (`room_label`).
     - *Hình thoi:* `Tìm thấy khung lớp 0 (meter_reading) ?` → `Không`: chạy 1 lượt dự phòng duy nhất với `CLAHE (clipLimit = 3,0, lưới 8×8)` trên kênh `L` không gian `CIE LAB`, suy luận lại ở `conf = 0,15`.
     - Cắt vùng ROI khung tin cậy cao nhất mỗi lớp (+`6%` lề).
  5. **Giai đoạn 2 — Tiền xử lý OpenCV & Định tuyến lai thích nghi (`Adaptive Hybrid v3.1`):**
     - *Nhánh trái (`room_label`):* `deskew_roi` (Canny + HoughLinesP) → OpenCV → `PaddleOCR` → `normalize_room_code`.
     - *Nhánh phải (`meter_reading`):* `deskew_roi` (xoay thẳng khi `1,5° ≤ |θ| ≤ 20°`) → `strip_red_decimal_tail` (mặt nạ đỏ HSV ở 32% mép phải cắt ô 1/10 kWh) → `classify_meter_type` (`red_stripped` hoặc độ sáng `μ < 95` → `mechanical_roller`; ngược lại → `electronic_lcd`).
     - *Hình thoi phân loại:* `Loại công tơ là electronic_lcd ?`
       - `Đúng (LCD):` Ưu tiên `YOLOv8n-Digit ONNX (meter_digits.onnx, 320×320, 10 lớp '0'–'9')` đệm viền 25% (`conf = 0,22`, `IoU = 0,42`), lọc hàng ngang chính; dự phòng 1 lượt không đệm; chỉ gọi thêm `PaddleOCR` khi thiếu số, độ dài ngoài 4–5 chữ số hoặc `conf < 0,72` (`yolov8_digit` / `hybrid_lcd_paddle`).
       - `Sai (Công tơ cơ):` Ưu tiên `OpenCV + PaddleOCR đa biến thể` (3 biến thể: phóng to ≥96 px, đảo sáng `255−I`, CLAHE 2,8, Otsu, `erode 3×3`, viền sáng 28 px; bầu chọn đồng thuận) + chạy phụ trợ 1 lượt `YOLOv8n-Digit` (`pad = 0`, `conf = 0,32`, trọng số 1) gom ứng viên chéo (`paddleocr` / `hybrid_mech_paddle`).
  6. **Giai đoạn 3 — Đề xuất ghép phòng, Bầu chọn theo chỉ số cũ & Gắn trạng thái:**
     - *Đề xuất ghép mã phòng:* ưu tiên ghép chính xác (`exact`) trên toàn bộ phòng; nếu chưa khớp (`m ≥ 2`), ghép mờ `Levenshtein (d ≤ 1)` trên phòng chưa dùng.
     - *Bầu chọn theo `oldElectric`:* `Score = 1,2·votes + conf + bonus(Δ) − pen_trim` (có xét ứng viên lược `floor(v/10)` khi `v − E_old > 1.000` và `v ≥ 100`). Cảnh báo nếu `E_new < E_old`, tăng `> 1.000 kWh` hoặc `conf < 0,70`.
     - *Gắn trạng thái:* `matched`, `warning`, hoặc `needs_review`.
  7. **Xác nhận trực quan bắt buộc (Human-in-the-loop):** Hiển thị ảnh cắt, kết quả đề xuất và cảnh báo trên ứng dụng di động để chủ nhà trọ kiểm tra, chỉnh sửa và xác nhận → **Kết thúc** (chuyển sang lập hóa đơn).

- **Mã Mermaid mẫu:**
```mermaid
flowchart TD
    S(["BẮT ĐẦU: Nhận lô ảnh Base64 & danh sách phòng (oldElectric)"])
    D0{"1 <= số ảnh <= 30 ?"}
    ERR400["Từ chối — HTTP 400 (Validation Error)"]
    DAI{"Dịch vụ AI & mô hình\nsẵn sàng ?"}
    OFF["Dự phòng ngoại tuyến (aiOffline = true)\nTrả trạng thái needs_review để nhập tay"]

    subgraph G1["GIAI ĐOẠN 1: PHÁT HIỆN VÙNG QUAN TÂM (YOLOv8n-Region ONNX — CPU)"]
        Y1["Letterbox 640x640 → suy luận ONNX\n(conf=0,25, NMS IoU=0,45)\nLớp 0: meter_reading | Lớp 1: room_label"]
        D1{"Tìm thấy lớp 0\n(meter_reading) ?"}
        CL["Lượt dự phòng CLAHE (3,0; 8x8) trên CIE LAB\nSuy luận lại ở conf = 0,15 · Cắt ROI (+6% lề)"]
        Y1 --> D1
        D1 -->|"Không"| CL
    end

    subgraph G2["GIAI ĐOẠN 2: TIỀN XỬ LÝ OPENCV & ĐỊNH TUYẾN LAI THÍCH NGHI (v3.1)"]
        RL["Nhánh room_label:\ndeskew_roi → PaddleOCR → normalize_room_code"]
        PREP["Nhánh meter_reading:\ndeskew_roi (1,5°..20°) → HSV cắt ô đỏ (32% phải)\nclassify_meter_type (red_stripped hoặc μ < 95)"]
        D2{"Loại công tơ:\nelectronic_lcd ?"}
        LCD["Nhánh LCD: Ưu tiên YOLOv8n-Digit (320x320, 10 lớp)\nĐệm 25% (conf=0,22, IoU=0,42); chỉ gọi thêm PaddleOCR\nkhi ngoài 4–5 số hoặc conf < 0,72"]
        MECH["Nhánh Công tơ cơ: Ưu tiên OpenCV + PaddleOCR 3 biến thể\n(255-I, CLAHE 2,8, Otsu, erode 3x3) + bầu chọn;\nchạy phụ trợ YOLOv8n-Digit (conf=0,32) gom ứng viên"]
        PREP --> D2
        D2 -->|"Đúng (LCD)"| LCD
        D2 -->|"Sai (Cơ)"| MECH
    end

    subgraph G3["GIAI ĐOẠN 3: ĐỀ XUẤT GHÉP PHÒNG, BẦU CHỌN & GẮN TRẠNG THÁI"]
        G3A["1. Đề xuất ghép phòng: Exact trước; chưa khớp (m>=2) → Levenshtein (d<=1)\n2. Bầu chọn theo oldElectric: Score = 1,2·votes + conf + bonus(Δ) - pen_trim\n3. Gắn trạng thái: matched / warning / needs_review"]
    end

    CONF["Hiển thị ảnh cắt đối chiếu & kết quả đề xuất trên Ứng dụng di động\nChủ nhà trọ kiểm tra, chỉnh sửa và XÁC NHẬN bắt buộc"]
    E(["KẾT THÚC: Chuyển dữ liệu đã xác nhận sang lập hóa đơn"])

    S --> D0
    D0 -->|"Sai"| ERR400
    D0 -->|"Đúng"| DAI
    DAI -->|"Không"| OFF --> CONF
    DAI -->|"Có"| G1
    D1 -->|"Có"| RL
    D1 -->|"Có"| PREP
    CL --> RL
    CL --> PREP
    RL --> G3
    LCD --> G3
    MECH --> G3
    G3 --> CONF --> E
```

---

### Hình 2.6. Lưu đồ quy trình xác thực, phân quyền và cô lập dữ liệu chủ nhà trọ

- **Loại sơ đồ:** Lưu đồ kiểm soát truy cập nhiều lớp (Security / Access Control Flowchart).
- **Khuyến nghị bố cục:** Dọc (`4:5`), đi tuần tự qua 4 lớp rào chắn bảo mật (`JWT` → `MySQL is_locked` → `RBAC` → `Cô lập dữ liệu 7 hàm ownershipHelper.js`), nhánh từ chối (màu đỏ) lệch sang phải với đúng mã trạng thái HTTP (`401`, `403`, `404`).
- **Chi tiết các bước:**
  1. **Bắt đầu:** Client gửi yêu cầu HTTP tới tuyến API có bảo vệ.
  2. **Trích xuất JWT (`authenticateToken`):** Đọc tiêu đề `Authorization: Bearer <token>` (riêng tuyến SSE `/api/notifications/stream` hỗ trợ `query.token`).
  3. **Hình thoi 1:** `Token tồn tại, chữ ký và thời hạn JWT hợp lệ ?`
     - `Không` → **Từ chối — HTTP 401 Unauthorized** (`TOKEN_MISSING` hoặc `TOKEN_INVALID_OR_EXPIRED`).
  4. **Hình thoi 2:** `Kiểm tra trực tiếp MySQL (users): Tồn tại & is_locked = 0 ?`
     - `Không` → **Vô hiệu hóa phiên tức thời — HTTP 401** (`ACCOUNT_NOT_FOUND` hoặc `ACCOUNT_LOCKED`, chặn ngay dù JWT vẫn còn hạn).
  5. **Hình thoi 3:** `Kiểm tra phân quyền RBAC (authorizeRoles): req.user.role được phép ?`
     - `Sai` → **Không đủ quyền — HTTP 403 Forbidden** (`ROLE_FORBIDDEN`, ví dụ tài khoản thường gọi `/api/admin/*`).
  6. **Khung Cô lập dữ liệu (Data Isolation):**
     - *Hình thoi 4:* `Thao tác trên bản ghi cụ thể và role ≠ 'admin' ?`
       - `Không` → Nhánh truy vấn danh sách (lọc bắt buộc theo `req.user.id`), tạo mới (Backend tự xác định `landlord_id` từ `req.user.id`), hoặc `admin` (toàn quyền quản trị).
       - `Có` → *Hình thoi 5:* `ownershipHelper.js (7 hàm: checkHouseOwnership, checkRoomOwnership, checkPostOwnership, checkTenantOwnership, checkContractOwnership, checkBillOwnership, checkAppointmentOwnership): Tồn tại & ownerUserId == req.user.id ?`
         - `Không` → **Chặn truy cập chéo:** **HTTP 404** nếu bản ghi không tồn tại; **HTTP 403** nếu khác chủ sở hữu.
  7. **Thực thi Controller nghiệp vụ & trả phản hồi thành công (HTTP 200 / 201)** → **Kết thúc**.

- **Mã Mermaid mẫu:**
```mermaid
flowchart TD
    S(["BẮT ĐẦU: Client gửi yêu cầu HTTP tới tuyến API có bảo vệ"])
    EX["Trích xuất JWT (authenticateToken)\nĐọc Authorization: Bearer (token)\n(riêng SSE /api/notifications/stream hỗ trợ query.token)"]
    D1{"Token tồn tại, chữ ký\nvà thời hạn hợp lệ ?"}
    E1["Từ chối — HTTP 401 Unauthorized\nTOKEN_MISSING / TOKEN_INVALID_OR_EXPIRED"]
    D2{"Kiểm tra MySQL (users):\nTồn tại & is_locked = 0 ?"}
    E2["Vô hiệu hóa phiên tức thời — HTTP 401\nACCOUNT_NOT_FOUND / ACCOUNT_LOCKED"]
    D3{"Kiểm tra RBAC (authorizeRoles):\nreq.user.role được phép ?"}
    E3["Không đủ quyền — HTTP 403 Forbidden\nROLE_FORBIDDEN"]

    subgraph ISO["CÔ LẬP DỮ LIỆU CHỦ NHÀ TRỌ (DATA ISOLATION)"]
        D4{"Thao tác bản ghi cụ thể\nvà role != 'admin' ?"}
        LIST["• Danh sách: lọc bắt buộc theo req.user.id\n• Tạo mới: Backend tự xác định landlord_id\n• Admin: toàn quyền quản trị"]
        D5{"ownershipHelper.js (7 hàm):\nTồn tại & ownerUserId == req.user.id ?"}
        E4["Chặn truy cập chéo\nHTTP 404 (Không tồn tại) / HTTP 403 (Khác chủ sở hữu)"]
    end

    OK["Thực thi Controller nghiệp vụ & trả HTTP 200 / 201"]
    E(["KẾT THÚC"])

    S --> EX --> D1
    D1 -->|"Không"| E1
    D1 -->|"Hợp lệ"| D2
    D2 -->|"Không"| E2
    D2 -->|"Hoạt động"| D3
    D3 -->|"Sai"| E3
    D3 -->|"Đúng"| D4
    D4 -->|"Không"| LIST --> OK
    D4 -->|"Có"| D5
    D5 -->|"Không"| E4
    D5 -->|"Hợp lệ"| OK --> E
```

---

### Hình 2.7. Lưu đồ quy trình đặt lịch xem phòng, thông báo đa kênh và nhật ký quản trị

- **Loại sơ đồ:** Lưu đồ quy trình nghiệp vụ kết hợp máy trạng thái & luồng song song (Process + State Lifecycle Diagram).
- **Khuyến nghị bố cục:** Dọc (`4:5`), chia làm 3 vùng rõ: (1) Đầu vào đặt lịch công khai → (2) **Trung tâm phân phối thông báo đa kênh** (lưu MySQL trước → tỏa ra 3 kênh ngang `SSE`, `Expo Push`, `Email`) → (3) Hàng dưới đặt **Vòng đời lịch hẹn 4 trạng thái** (trái) song song với **Luồng Nhật ký quản trị `admin_audit_logs`** (phải).
- **Chi tiết các bước:**
  1. **Đặt lịch xem phòng công khai (`POST /api/appointments`, không cần đăng nhập):** Kiểm tra trường bắt buộc (`roomId`, `visitorName`, `phone`, `viewingDate`, `viewingTime`; thiếu → HTTP 400), tra cứu chủ trọ từ `posts` (dự phòng `rooms`), lưu `viewing_requests` với `status = 'pending'`.
  2. **Trung tâm phân phối thông báo đa kênh (`notificationModel.createNotification`):**
     - *Bước 1 (Bắt buộc trước):* Lưu bền vững vào MySQL bảng `notifications` (`is_read = FALSE`), độc lập với chuyển phát ngoài để người dùng luôn tra cứu lại được khi ngoại tuyến.
     - *3 Kênh chuyển phát song song:*
       - **Kênh 1 — Website (SSE, `realtimeService`):** Kết nối `GET /api/notifications/stream`, quản lý qua `Map<userId, Set>` & `adminClients`, gửi `: ping` mỗi `25 giây`, đẩy sự kiện `notification` tức thời và giải phóng khi đóng tab.
       - **Kênh 2 — Mobile (`Expo Push`):** Chạy bất đồng bộ không chặn phản hồi API, `timeout 5.000 ms`, tự động hủy đăng ký token khi Expo trả `DeviceNotRegistered`.
       - **Kênh 3 — Email (`Nodemailer SMTP`):** Dùng cho sự kiện duyệt tài khoản, thông báo hóa đơn hoặc mã OTP khôi phục mật khẩu (có chế độ mô phỏng khi chưa cấu hình SMTP).
  3. **Vòng đời lịch hẹn (bảo vệ bởi `checkAppointmentOwnership`):**
     - `pending` (Chờ xác nhận) → `confirmed` (Đã xác nhận / đổi giờ) → `completed` (Hoàn tất xem phòng).
     - Cả `pending` và `confirmed` đều có nhánh chuyển sang `cancelled` (Đã hủy hẹn).
  4. **Luồng song song — Nhật ký quản trị (`logAdminAction → admin_audit_logs`):** Kích hoạt khi Quản trị viên duyệt/khóa/đổi vai trò tài khoản, duyệt/từ chối/xóa bài đăng, cập nhật danh mục hoặc phát thông báo hệ thống; ghi `admin_id`, `admin_name`, `action_type`, `target_type`, `target_id`, `details` (không lưu mật khẩu, OTP hay JWT).

- **Mã Mermaid mẫu:**
```mermaid
flowchart TD
    S(["BẮT ĐẦU: Người tìm phòng gửi POST /api/appointments (Không cần đăng nhập)"])
    V["Kiểm tra trường bắt buộc (thiếu → HTTP 400)\nTra cứu chủ sở hữu từ posts (dự phòng rooms)\nLưu viewing_requests (status = 'pending')"]

    subgraph NOTIF["TRUNG TÂM PHÂN PHỐI THÔNG BÁO ĐA KÊNH (createNotification)"]
        DB["Bước 1 — Lưu bền vững vào MySQL (bảng notifications, is_read = FALSE)\nĐộc lập với kết quả chuyển phát bên ngoài"]
        K1["Kênh 1 — Website (SSE)\nGET /api/notifications/stream\nMap(userId, Set) · : ping mỗi 25s"]
        K2["Kênh 2 — Mobile (Expo Push)\nBất đồng bộ · timeout 5.000 ms\nTự xóa token lỗi DeviceNotRegistered"]
        K3["Kênh 3 — Email (Nodemailer)\nSMTP duyệt tài khoản, hóa đơn, OTP\n(Chế độ mô phỏng khi thiếu SMTP)"]
        DB --> K1
        DB --> K2
        DB -.->|"Sự kiện hồ sơ / OTP"| K3
    end

    subgraph LIFE["VÒNG ĐỜI LỊCH HẸN (checkAppointmentOwnership)"]
        direction LR
        P["pending\n(Chờ xác nhận)"] --> C["confirmed\n(Đã xác nhận)"] --> D["completed\n(Hoàn tất)"]
        P -.-> X["cancelled\n(Đã hủy)"]
        C -.-> X
    end

    subgraph AUDIT["LUỒNG SONG SONG: NHẬT KÝ QUẢN TRỊ"]
        A1["Quản trị viên thao tác trọng yếu\n(Duyệt/khóa TK, duyệt/xóa bài, danh mục)"]
        A2["logAdminAction → admin_audit_logs\n(Không lưu mật khẩu, OTP hay JWT)"]
        A1 --> A2
    end

    E(["KẾT THÚC: Cập nhật trạng thái, thông báo & nhật ký"])

    S --> V --> NOTIF
    K1 --> LIFE
    K2 --> LIFE
    LIFE --> E
    AUDIT --> E
```

---

## CHƯƠNG 3 — 3 BIỂU ĐỒ SỐ LIỆU THỰC NGHIỆM VÀ BUSINESS MODEL CANVAS

> **Lưu ý riêng cho `Hình 3.1` – `Hình 3.6`:** Đây là 6 hình **ảnh chụp màn hình thực tế** của Website (`:5173`) và Ứng dụng di động (Expo), không dùng công cụ vẽ sơ đồ. Mỗi hình chỉ nên gồm 1–2 ảnh rõ chữ (không ghép nhiều màn hình nhỏ làm khó đọc).

---

### Hình 3.7. Kết quả so sánh ba mô hình phân loại ý định Chatbot và F1 từng lớp

- **Loại biểu đồ:** Biểu đồ ghép 2 khung song song (Side-by-side 2-Panel Bar Chart), khổ ngang (`16:8` hoặc `2:1`).
- **Nguồn dữ liệu xác thực:** `ai-service/models/metrics.json` (quy trình không rò rỉ dữ liệu: tách `345` mẫu trước thành `276` train / `69` Holdout độc lập).
- **Khung trái (a) — Biểu đồ cột nhóm (Grouped Bar Chart, trục Y từ `75%` đến `100%`, kèm thanh sai số `±1 std` cho 2 cột CV):**

| Thuật toán (Char-ngram TF-IDF 2–5) | CV 5×5 Accuracy (276 train) | CV 5×5 Macro-F1 (276 train) | Holdout Macro-F1 (69 test) | Ghi chú hiển thị |
| :--- | :---: | :---: | :---: | :--- |
| Multinomial NB (`alpha = 0,3`) | `85,79% ± 4,72%` | `85,48% ± 5,09%` | `85,79%` | Cột màu chuẩn |
| Logistic Regression (`C = 4,0`) | `90,21% ± 2,78%` | `90,33% ± 2,87%` | `90,40%` | Cột màu chuẩn |
| **Calibrated LinearSVC (`C = 1,2`) [Chọn]** | **`90,80% ± 2,66%`** | **`90,88% ± 2,76%`** | **`91,42%`** | Tô khung nền xanh nhạt nổi bật |

- **Khung phải (b) — Biểu đồ cột ngang (Horizontal Bar Chart, trục X từ `0%` đến `100%`, kèm đường đứt dọc tham chiếu `Macro-F1 = 91,42%`, nhãn số màu trắng nằm trong đầu thanh để không đè đường tham chiếu):**
  - Thẻ tóm tắt phía trên: `Holdout Acc: 91,30% (63/69)` | `Macro-F1: 91,42% | Weighted-F1: 91,23%`.

| Nhóm ý định (`Calibrated LinearSVC`) | Số mẫu Holdout (`n`) | F1-score Holdout |
| :--- | :---: | :---: |
| `ask_deposit_contract` | 8 | `100,00%` |
| `ask_thanks_bye` | 8 | `100,00%` |
| `ask_utilities` | 8 | `94,12%` |
| `ask_current_room` | 8 | `93,33%` |
| `search_room` | 13 | `88,89%` |
| `ask_contact_booking` | 8 | `87,50%` |
| `greeting` | 8 | `87,50%` |
| `ask_create_post` | 8 | `80,00%` |

- **Chú thích chân hình:** *Thanh sai số ở hình (a) biểu diễn ±1 độ lệch chuẩn qua 25 lượt kiểm định chéo trên 276 mẫu train (không phải khoảng tin cậy độc lập); kết quả Holdout đo trên mô hình học từ 276 mẫu.*

---

### Hình 3.8. Diễn biến hàm mất mát và các chỉ số phát hiện của `YOLOv8n-Region` qua 40 epoch

- **Loại biểu đồ:** Biểu đồ đường ghép 2 khung song song (2-Panel Line Chart), khổ ngang (`16:7,5`).
- **Nguồn dữ liệu xác thực:** `ai-service/runs_meter/meter_region/results.csv` (`617` ảnh train, `23` ảnh valid — chỉ đánh giá lớp `meter_reading`).
- **Khung trái (a) — Hàm mất mát (`Loss`, trục X: Epoch `1 → 40`, trục Y: `0,0 → 4,2`):**
  - 4 đường: `train/box_loss`, `val/box_loss`, `train/cls_loss`, `val/cls_loss`.
  - Mốc giá trị tiêu biểu (Epoch 1 → Epoch 10 → Epoch 27 `best.pt` → Epoch 40):
    - `train/box_loss`: `1,75` → `1,15` → `0,91` → `0,59`
    - `val/box_loss`: `2,02` → `1,35` → `0,98` → `0,98`
    - `train/cls_loss`: `4,06` → `0,76` → `0,54` → `0,34`
    - `val/cls_loss`: `3,48` → `0,85` → `0,49` → `0,46`
- **Khung phải (b) — Chỉ số phát hiện (`Metrics`, trục X: Epoch `1 → 40`, trục Y: `0,2 → 1,05`):**
  - 4 đường: `Precision`, `Recall`, `mAP@0.5`, `mAP@0.5:0.95`.
  - Đánh dấu đường đứt dọc nổi bật tại **Epoch 27 (`best.pt`)**: `Precision = 99,51%`, `Recall = 100,00%`, `mAP@0.5 = 100,00%`, **`mAP@0.5:0.95 = 77,10%` (đỉnh)**.
  - Mốc Epoch 1 → Epoch 14 → Epoch 27 (`best.pt`) → Epoch 40:
    - `mAP@0.5`: `0,794` → `1,000` → `1,000` → `1,000`
    - `mAP@0.5:0.95`: `0,319` → `0,754` → `0,771` → `0,722`
- **Ghi chú:** *Tập kiểm định (23 ảnh) hiện chỉ có nhãn lớp `meter_reading`, chưa có nhãn lớp `room_label`.* (Khi vẽ bằng Excel/Python, đọc trực tiếp 40 dòng từ tệp `ai-service/runs_meter/meter_region/results.csv` để đường cong mượt và chính xác từng epoch.)

---

### Hình 3.9. Độ chính xác `AP@0.5` từng chữ số của `meter_digits.onnx` và so sánh 3 chế độ đọc công tơ

- **Loại biểu đồ:** Biểu đồ ghép 2 khung song song (2-Panel Chart), khổ ngang (`16:7,5`).
- **Khung trái (a) — Biểu đồ cột đứng `AP@0.5` theo 10 lớp chữ số `'0'..'9'` (trục Y: `70% → 100%`, đường đứt ngang `mAP@0.5 = 88,11%`):**
  - Thẻ tóm tắt trên: `mAP@0.5: 88,11% | F1@0.25: 85,37%` và `CPU: 13,33 ms/ảnh (P95: 18,91 ms)` trên `188` ảnh test (`1.183` khung chữ số).

| Lớp chữ số | `'0'` | `'1'` | `'2'` | `'3'` | `'4'` | `'5'` | `'6'` | `'7'` | `'8'` | `'9'` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **`AP@0.5` (%)** | `90,20` | `91,24` | `91,07` | `90,20` | `89,76` | `84,35` | `87,67` | `93,54` | `82,90` | `80,17` |

- **Khung phải (b) — Hai biểu đồ thanh ngang xếp chồng trên tập `15` ảnh công tơ thực tế (LCD + Công tơ cơ):**

| Chế độ thực thi | Độ phủ trích xuất (`n = 15`) | Thời gian CPU TB (`ms/ảnh`) | Ghi chú hiển thị |
| :--- | :---: | :---: | :--- |
| `YOLOv8n-Digit` (đệm 25%) | `11/15 (73,3%)` | `40,1 ms` | Bỏ sót 4 công tơ cơ nền tối |
| `PaddleOCR` (3 biến thể) | `15/15 (100,0%)` | `7.410,9 ms` | Độ phủ 100%, chậm ~185× trên CPU |
| **`Adaptive Hybrid v3.1` (Toàn chuỗi)** | **`15/15 (100,0%)`** | **`5.948,9 ms`** | **Độ phủ 100%, giảm ~19,7% thời gian** |

- **Hộp nhận xét nhỏ phía dưới khung (b):** *Trên tập 15 ảnh thử nghiệm, `Adaptive Hybrid v3.1` đạt độ phủ trích xuất 15/15 như `PaddleOCR` và rút ngắn ~19,7% thời gian toàn chuỗi nhờ định tuyến ảnh LCD sang `YOLOv8n-Digit`.*

---

### Hình 3.10. Mô hình Business Model Canvas đề xuất cho hệ thống

- **Loại sơ đồ:** Lưới chuẩn **Business Model Canvas 9 ô** (Osterwalder & Pigneur, 2010), khổ ngang (`16:9`).
- **Bố cục lưới 9 ô chuẩn:**
  - *Hàng trên (5 cột bằng nhau):* Cột 1 (`8. Đối tác chủ chốt` — cao hết hàng trên); Cột 2 chia đôi dọc (`7. Hoạt động chủ chốt` trên / `6. Nguồn lực chủ chốt` dưới); Cột 3 (`2. Giải pháp giá trị` — cao hết hàng trên); Cột 4 chia đôi dọc (`4. Quan hệ khách hàng` trên / `3. Kênh phân phối` dưới); Cột 5 (`1. Phân khúc khách hàng` — cao hết hàng trên).
  - *Hàng dưới (2 cột bằng nhau):* Trái (`9. Cơ cấu chi phí`) | Phải (`5. Dòng doanh thu`).
- **Nội dung chính xác từng ô (đánh số thứ tự thiết kế 1 → 9):**
  1. **Phân khúc khách hàng (Customer Segments):**
     - Người tìm phòng: sinh viên đại học, cao đẳng và người lao động tại đô thị (trọng tâm ban đầu tại Đà Nẵng).
     - Chủ nhà trọ quy mô nhỏ và vừa (5–50 phòng) đang dùng sổ giấy hoặc bảng tính rời rạc.
     - Người đăng tin và đơn vị quản lý nhiều dãy phòng / căn hộ mini cần công cụ tập trung.
  2. **Giải pháp giá trị (Value Propositions):**
     - Liên kết tìm kiếm phòng trọ và quản lý vận hành sau cho thuê trên cùng cơ sở dữ liệu thống nhất.
     - Tìm phòng qua bản đồ `Leaflet/OpenStreetMap`, lọc đa tiêu chí, so sánh phòng và đặt lịch không cần đăng nhập.
     - Trợ lý Chatbot tiếng Việt đa lượt và sàng lọc tin đăng bất thường bằng `RuleEngine-v5.0`.
     - Số hóa quản lý nhiều dãy trọ, phòng vật lý, khách thuê, người ở ghép, hợp đồng và công nợ trên di động.
     - Quét lô 1–30 ảnh công tơ điện (`Adaptive Hybrid v3.1` kèm ảnh cắt đối chiếu), tính hóa đơn và xuất biên lai VietQR.
  3. **Kênh phân phối (Channels):**
     - Website tìm kiếm, đăng tin và bảng điều khiển quản trị trực tuyến.
     - Ứng dụng di động Android và iOS cho chủ nhà trọ.
     - Mạng xã hội, hội nhóm sinh viên và tiếp cận trực tiếp khu nhà trọ tại Đà Nẵng.
  4. **Quan hệ khách hàng (Customer Relationships):**
     - Tự phục vụ trực tuyến trên Website và ứng dụng di động.
     - Hỗ trợ tra cứu nhanh qua Chatbot tìm phòng và Trợ lý chủ nhà trọ.
     - Thông báo đa kênh (`SSE`, `Expo Push`, `Email`) và hỗ trợ trực tiếp trong giai đoạn thí điểm.
  5. **Dòng doanh thu (Revenue Streams):**
     - Mô hình *Freemium*: miễn phí gói quản lý cơ bản cho chủ trọ nhỏ (≤10 phòng) nhằm mở rộng tập người dùng.
     - Gói thuê bao SaaS trả phí theo tháng/năm (Pro/Business) cho chủ trọ quy mô vừa trở lên (hạn mức quét công tơ cao, nhiều cơ sở, báo cáo tài chính).
     - Phí dịch vụ đẩy tin, ưu tiên hiển thị vào mùa cao điểm nhập học.
     - Chia sẻ doanh thu dịch vụ bổ trợ (chuyển phòng, Internet, bảo trì) ở giai đoạn mở rộng.
  6. **Nguồn lực chủ chốt (Key Resources):**
     - Đội ngũ kỹ thuật phát triển phần mềm và vận hành hệ thống.
     - Mã nguồn đa nền tảng và dịch vụ AI cục bộ trên CPU giảm phụ thuộc phí API AI thương mại.
     - Cơ sở dữ liệu phòng trọ, lịch sử vận hành và tập mẫu huấn luyện tích lũy.
  7. **Hoạt động chủ chốt (Key Activities):**
     - Phát triển, bảo trì Website, ứng dụng di động, máy chủ API và dịch vụ AI cục bộ.
     - Tinh chỉnh luật `RuleEngine-v5.0` và tái huấn luyện Chatbot NLP, OCR công tơ điện.
     - Kiểm duyệt nội dung tin đăng và mở rộng mạng lưới chủ nhà trọ địa phương.
  8. **Đối tác chủ chốt (Key Partners):**
     - Các trường đại học, cao đẳng và cộng đồng sinh viên tại Đà Nẵng.
     - Nhà cung cấp hạ tầng máy chủ đám mây, lưu trữ ảnh và dịch vụ thư/thông báo đẩy.
     - Cổng trung gian đối soát giao dịch ngân hàng (`SePay`, `Casso`) cho giai đoạn đối soát tự động.
     - Đơn vị dịch vụ tiện ích địa phương (vận chuyển, Internet, sửa chữa điện nước).
  9. **Cơ cấu chi phí (Cost Structure):**
     - Hạ tầng máy chủ đám mây, cơ sở dữ liệu MySQL, lưu trữ ảnh, tên miền và chứng chỉ HTTPS.
     - Phát triển sản phẩm, bảo trì kỹ thuật, kiểm duyệt nội dung và hỗ trợ thí điểm.
     - Thu thập, gán nhãn dữ liệu thực địa để mở rộng Chatbot NLP, nhãn `room_label` và đồng hồ nước.
     - Truyền thông địa phương và thu hút người dùng ban đầu (tiết giảm nhờ AI cục bộ và `OpenStreetMap`).

---

## PHỤ LỤC — GỢI Ý CHỌN CÔNG CỤ VẼ PHÙ HỢP CHO TỪNG NHÓM HÌNH

| Nhóm hình | Công cụ khuyến nghị tốt nhất | Cách dùng nhanh từ tài liệu này |
| :--- | :--- | :--- |
| **Hình 2.1** (Kiến trúc) & **Hình 2.3–2.7** (5 Lưu đồ) | **Draw.io (diagrams.net)** hoặc **Eraser.io / Mermaid Live** | Vào Draw.io → `Arrange → Insert → Advanced → Mermaid`, dán khối mã `mermaid` tương ứng rồi kéo căn chỉnh đều khoảng cách và xuất PNG 300 DPI. |
| **Hình 2.2** (ERD 21 bảng) | **dbdiagram.io** hoặc **Draw.io** | Dùng danh sách 21 bảng + khóa `PK/FK/UQ/IDX` ở mục `Hình 2.2`, tô màu tiêu đề theo 5 nhóm nghiệp vụ, giữ nét liền cho FK và nét đứt cho tham chiếu lô-gic. |
| **Hình 3.7 – Hình 3.9** (Biểu đồ số liệu) | **Python (Matplotlib)**, **Excel** hoặc **Flourish / Canva Charts** | Dán trực tiếp các bảng số liệu đã xác thực (và tệp `ai-service/runs_meter/meter_region/results.csv` cho `Hình 3.8`), giữ đúng 2 khung (a)/(b) và chú thích học thuật. |
| **Hình 3.10** (Business Model Canvas) | **Canva**, **Figma**, **Miro** hoặc **Draw.io** | Chọn template *Business Model Canvas* khổ ngang `16:9` và dán đúng 9 mục đánh số (1)–(9). |
