# BÁO CÁO ĐÁNH GIÁ TỔNG THỂ DỰ ÁN (PROJECT REVIEW REPORT)
## Hệ Thống Quản Lý Nhà Trọ & Tìm Kiếm Phòng Trọ Đa Nền Tảng (Boarding House Management System)

- **Ngày đánh giá:** 22/12/2026
- **Tác giả đồ án:** Phạm Minh Trí — Kỹ thuật Phần mềm, VKU
- **Phạm vi rà soát:** Toàn bộ mã nguồn (`web/`, `mobile/`, `backend/`, `ai-service/`, `database/`), kiến trúc hệ thống, mô hình AI tự huấn luyện, bảo mật và kiểm thử.

---

## 1. Tóm tắt điều hành (Executive Summary)

**Boarding House Management System** là hệ thống đa nền tảng hoàn chỉnh gồm **4 phân hệ độc lập** (**Website React/TS**, **Mobile App React Native/Expo**, **Backend Node.js/Express 5**, và **AI Microservice Python/FastAPI**) dùng chung cơ sở dữ liệu **MySQL**.

Điểm nổi bật nhất của dự án là định hướng **tự chủ hoàn toàn về AI (100% Self-hosted, không phụ thuộc API trả phí bên thứ 3 như Gemini/OpenAI)**, kết hợp chặt chẽ giữa **Thị giác máy tính (Computer Vision)** cho nghiệp vụ quét chỉ số công tơ điện hàng loạt, **Xử lý ngôn ngữ tự nhiên tiếng Việt (Vietnamese NLP)** cho Chatbot tìm phòng Web, và **Hệ chuyên gia dựa trên luật (`RuleEngine-v5.0`, `Rule-based NLU`)** cho kiểm duyệt bài đăng và trợ lý quản lý tài chính của chủ trọ.

### Quy mô mã nguồn thực tế

| Phân hệ | Công nghệ chính | Số file nguồn | Số dòng code (LOC) | Trạng thái kiểm thử |
| :--- | :--- | :---: | :---: | :--- |
| **`backend/src/`** | Node.js, Express 5, MySQL2, JWT, Bcrypt | 50 | 11,486 | — |
| **`backend/tests/`** | `node --test` (Unit & Integration) | 4 | 486 | **17/17 Pass** |
| **`web/src/`** | React 19, TypeScript, Vite 8, Leaflet | 47 | 24,111 | **`tsc -b && vite build` Pass** |
| **`mobile/src/`** | React Native, Expo, TypeScript | 30 | 20,481 | **`tsc --noEmit` 0 lỗi** |
| **`ai-service/`** | Python, FastAPI, ONNX Runtime, YOLOv8n, PaddleOCR, scikit-learn | 5 (+ 2 Notebooks) | 1,617 | **`py_compile` 0 lỗi/0 cảnh báo** |
| **`database/`** | MySQL (`schema.sql` + migrations) | 3 | 601 | Đồng bộ schema |
| **Tổng cộng** | **4 phân hệ + CSDL** | **139+ file** | **~58,782 dòng** | **Sẵn sàng demo & bảo vệ** |

---

## 2. Đánh giá Kiến trúc Hệ thống (System Architecture)

Hệ thống áp dụng kiến trúc **Client – Backend REST API – AI Microservice – MySQL Database** tách biệt rõ ràng trách nhiệm, dễ mở rộng và không bị khóa vào dịch vụ đám mây trả phí:

```mermaid
flowchart TB
    subgraph Clients["Tầng Giao diện (Clients)"]
        W["Website (React 19 + TS + Vite + Leaflet)<br/>Người thuê, Người đăng bài, Admin"]
        M["Mobile App (React Native + Expo + TS)<br/>Chủ trọ quản lý vận hành"]
    end

    subgraph Core["Tầng Nghiệp vụ (Backend - Port 5000)"]
        B["Node.js + Express 5 REST API<br/>JWT Auth, RBAC, SSE Realtime, VietQR Webhook<br/>RuleEngine-v5.0 (Kiểm duyệt) & Rule-based NLU (Trợ lý Mobile)"]
    end

    subgraph AI["Tầng AI Tự Chủ (AI Microservice - Port 8000)"]
        NLP["Chatbot NLP (CalibratedLinearSVC + TF-IDF Cosine)"]
        CV["Meter OCR Adaptive Hybrid v3.1<br/>YOLOv8n-Region + YOLOv8n-Digit / PaddleOCR"]
    end

    subgraph DB["Tầng Dữ liệu"]
        SQL[("MySQL Database<br/>users, landlords, boarding_houses, rooms, posts,<br/>post_images, tenants, contracts, utility_bills, viewing_requests...")]
    end

    W <-->|"REST API + SSE"| B
    M <-->|"REST API + Push"| B
    B <-->|"HTTP JSON (Local)"| NLP
    B <-->|"HTTP JSON (Base64)"| CV
    B <-->|"mysql2 Pool"| SQL
```

**Nhận xét kiến trúc:**
- **Ưu điểm:** Tách riêng `ai-service` (Python FastAPI) khỏi `backend` (Node.js) là quyết định thiết kế rất chuẩn kỹ thuật, giúp mỗi dịch vụ dùng đúng hệ sinh thái tốt nhất (Python cho AI/CV, Node.js cho REST/Realtime) và có cơ chế dự phòng (*graceful fallback*) nếu `ai-service` tạm dừng.
- **Khởi chạy thuận tiện:** Có sẵn script 1 lệnh [start-all.ps1](file:///c:/Users/ASUS/boarding-house-management-system/start-all.ps1) mở đồng thời các dịch vụ cùng lúc.

---

## 3. Đánh giá Chi tiết 4 Thành phần Thông minh & AI

Một điểm mạnh lớn về tính **trung thực khoa học** của dự án là phân tách rõ ràng đâu là **AI/ML tự huấn luyện** và đâu là **Hệ chuyên gia dựa trên luật (Rule-based)** tùy theo đặc thù nghiệp vụ:

| Tính năng | Công nghệ thực tế | Dữ liệu huấn luyện | Kết quả thực nghiệm / Kiểm chứng |
| :--- | :--- | :--- | :--- |
| **1. Quét công tơ điện hàng loạt (Mobile)** | **Deep Learning / Computer Vision** (`YOLOv8n-Region` + `Adaptive Hybrid v3.1`: `YOLOv8n-Digit` / `PaddleOCR`) | 2 bộ dữ liệu ảnh công tơ thật (Roboflow Universe + ảnh công tơ VN) | **Stage 2 `YOLOv8n-Digit`:** đọc chuẩn `02198` trên công tơ điện tử LCD GELEX CE-38 (~17 ms/ảnh); **Adaptive Hybrid:** tự định tuyến `electronic_lcd` → `YOLOv8n-Digit` (+ padding 25%) và `mechanical_roller` → `PaddleOCR + OpenCV (Deskew/HSV/CLAHE)` |
| **2. Chatbot tìm phòng (Website)** | **Machine Learning NLP** (`Char-ngram TF-IDF (2–5)` + `CalibratedLinearSVC` + `Cosine Similarity`) | [chatbot_intents.json](file:///c:/Users/ASUS/boarding-house-management-system/ai-service/dataset/chatbot_intents.json): **345 câu tiếng Việt duy nhất** (8 ý định) | **5-Fold Stratified CV:** `90.43% ± 4.36%` Acc, `90.33% ± 4.56%` Macro-F1; **Holdout 80/20 (276/69):** `91.30%` Acc, `91.42%` Macro-F1 (vượt `LogisticRegression` `89.57%` và `MultinomialNB` `85.80%`) |
| **3. Kiểm duyệt bài đăng tự động (Backend/Admin)** | **Hệ luật đa tầng `RuleEngine-v5.0`** (Regex tiếng Việt 4 nhóm + DB Price Heuristic + Rate-limit 10 phút + Sørensen–Dice 24h + SHA-256 trùng ảnh) | Không dùng ML (luật tường minh + đối chiếu MySQL) | **Pass 100%** bộ test kiểm duyệt tự động (lừa cọc viết tắt `ck/stk`, spam tần suất, trùng nội dung, trùng ảnh SHA-256, chất lượng bài đăng) |
| **4. Trợ lý Chủ trọ (Mobile)** | **Rule-based NLU** (~18 nhóm ý định nghiệp vụ + Regex thực thể + truy vấn MySQL trực tiếp) | Không dùng ML (dữ liệu thật từ MySQL) | Độ chính xác số liệu tài chính **100%** (không ảo giác), phản hồi `< 50 ms`, hỗ trợ nút hành động 1 chạm (`Zalo`, `Gọi điện`, `Đánh dấu đã thu`, `Xác nhận lịch hẹn`) |

### Đánh giá chuyên sâu phần AI
- **Điểm cộng nổi bật:**
  - Quy trình đánh giá Chatbot NLP tách bạch hoàn toàn tập train/test (khử trùng lặp, 5-Fold Stratified CV + Holdout 80/20, sau đó mới refit 100% để deploy) — tránh hoàn toàn *Data Leakage*.
  - Thực nghiệm Meter OCR đã phát hiện và xử lý trực tiếp bài toán thực tế **Domain Shift** giữa công tơ cơ con lăn (nền đen, chữ trắng) và công tơ điện tử LCD 7-đoạn (nền sáng, chữ đen) bằng kiến trúc **Định tuyến Lai Thích nghi (`Adaptive Dual-Engine Routing`)** kết hợp hậu xử lý đối chiếu chỉ số tháng trước (`oldElectric`) và khớp mờ số phòng (`Levenshtein`).
  - Toàn bộ giao diện Admin ([AdminSystemTab.tsx](file:///c:/Users/ASUS/boarding-house-management-system/web/src/components/admin/AdminSystemTab.tsx), [AdminPostDetailModal.tsx](file:///c:/Users/ASUS/boarding-house-management-system/web/src/components/admin/AdminPostDetailModal.tsx)) đã đồng bộ hoàn toàn với `RuleEngine-v5.0` và kiểm tra trực tiếp `/health` của `ai-service`.

---

## 4. Đánh giá Các Phân hệ Chức năng

### 4.1. Website (`web/`) — Người thuê, Người đăng bài & Admin
- **Người tìm phòng:** Tìm kiếm & lọc 1 hàng gọn gàng (giá, quận Đà Nẵng, diện tích, loại phòng, tiện ích, sắp xếp, phòng đã lưu), bản đồ tương tác Leaflet hiển thị ghim phòng và thanh danh sách tối ưu, so sánh phòng, lưu phòng, đặt lịch xem phòng không rườm rà, Chatbot tìm phòng đa lượt có thể kéo đổi kích thước, đồng bộ URL `/rooms?...` và lưu phiên `sessionStorage`.
- **Quản trị viên (Admin Dashboard):** 8 phân hệ quản trị đầy đủ (Tổng quan KPI & biểu đồ phân bố Đà Nẵng, Duyệt tài khoản + email, Trung tâm thông báo, Người dùng & phân quyền, Cơ sở & dãy trọ, Bài đăng & Kiểm duyệt tự động `RuleEngine-v5.0`, Danh mục tiện ích/loại phòng, Hệ thống & Nhật ký Audit Log).

### 4.2. Mobile App (`mobile/`) — Chủ trọ
- Quản lý dãy trọ, phòng, tiện ích phòng, khách thuê, hợp đồng và lịch hẹn xem phòng.
- **Chốt điện nước & Hóa đơn thông minh:** Hỗ trợ đơn giá nước linh hoạt theo **`m³` hoặc theo đầu người** (đồng bộ hiển thị với Internet/Rác trên mọi màn hình và biên lai), quét ảnh công tơ điện hàng loạt bằng AI, xuất ảnh biên lai và gửi hàng loạt.
- **Thanh toán tự động VietQR & Webhook:** Mã nội dung chuyển khoản chuẩn hóa không chứa dấu `_` (tránh ngân hàng tự lọc ký tự làm mất khớp webhook), hỗ trợ chuẩn SePay & Casso kèm xác thực `webhook_secret` theo từng nhà trọ.
- **Trợ lý Chủ trọ:** Tra cứu doanh thu, so sánh tháng, phòng nợ tiền, phòng dùng điện/nước cao nhất, thao tác nhanh 1 chạm.

### 4.3. Backend & Bảo mật (`backend/`)
- Xác thực JWT + kiểm tra trạng thái khóa tài khoản (`ACCOUNT_LOCKED`) ngay tại middleware.
- Phân quyền rõ ràng (`admin`, `landlord`, `tenant`), kiểm tra quyền sở hữu tài nguyên (*ownership check*) trên nhà trọ, phòng, hóa đơn, thanh toán.
- Bảo vệ webhook thanh toán bằng token bí mật từng nhà trọ; ngăn đăng ký trái phép vai trò `admin`.
- Chống SQL Injection bằng parameterized queries (`mysql2/promise`).

---

## 5. Điểm mạnh & Hạn chế cần lưu ý (Strengths & Limitations)

### Điểm mạnh nổi bật
1. **Tính hoàn thiện cao & đồng bộ xuyên suốt:** Cả 4 phân hệ (`Web`, `Mobile`, `Backend`, `AI Service`) hoạt động gắn kết thực tế, không phải giao diện tĩnh hay dữ liệu giả.
2. **Giải quyết đúng bài toán thực tế tại Việt Nam:** Từ địa danh Đà Nẵng, công tơ cơ EMIC & điện tử GELEX, tiền nước theo đầu người, đến mã VietQR không dấu `_` và luật bắt lừa cọc viết tắt (`ck`, `stk`).
3. **Mã nguồn sạch & có kiểm thử tự động:** Đã rà soát dọn sạch mô hình cũ/mã chết, có 17 test tự động Backend Pass 100%, TypeScript build sạch cả Web và Mobile.
4. **Tư duy kỹ thuật trung thực:** Chọn đúng công cụ cho từng bài toán (DL cho ảnh công tơ, ML cho ý định Chatbot Web, Rule-based cho tài chính & kiểm duyệt).

### Hạn chế hiện tại & Hướng phát triển (Future Work — rất tốt để đưa vào Chương kết luận)
1. **Quy mô tập dữ liệu Chatbot NLP (345 câu):** Đủ tốt cho bài toán 8 ý định cố định (~90.4% 5-Fold CV), nhưng để xử lý ngôn ngữ tự nhiên đa dạng hơn ngoài thực tế, cần thu thập thêm lịch sử hội thoại thật và định kỳ gán nhãn bổ sung lên 1.000+ câu.
2. **Điều kiện chụp ảnh công tơ thực địa:** Khi mặt kính công tơ bị lóa đèn flash quá mạnh, quá tối hoặc góc chụp quá nghiêng (> 25°), độ chính xác OCR vẫn có thể giảm — hướng phát triển là fine-tune thêm bằng ảnh chụp thực địa nhiều dòng công tơ Việt Nam hơn và thêm khung hướng dẫn căn chỉnh (*camera overlay guide*) trên App Mobile.
3. **Độ phủ kiểm thử & DevOps:** Hiện mới có 17 test cho Backend; chưa có automated UI/E2E test (Playwright/Detox) cho Web/Mobile và chưa đóng gói **Docker Compose** để triển khai 1 lệnh lên máy chủ Linux/Cloud.
4. **Hiệu năng AI Service trên CPU:** Khi quét đồng thời 20–30 ảnh công tơ cơ (phải chạy nhánh PaddleOCR), thời gian xử lý trên CPU vẫn mất vài giây — hướng phát triển là triển khai hàng đợi bất đồng bộ (Celery/Redis) hoặc chạy ONNX/Paddle trên GPU máy chủ.

---

## 6. Đánh giá Tổng hợp theo Tiêu chí Đồ án Tốt nghiệp

| Tiêu chí đánh giá | Mức độ đạt được | Nhận xét ngắn gọn |
| :--- | :---: | :--- |
| **Kiến trúc & Thiết kế hệ thống** | **9.5 / 10** | Phân tách 4 tầng rõ ràng, REST + SSE + Microservice AI độc lập |
| **Độ hoàn thiện chức năng (Web + Mobile)** | **9.2 / 10** | Đầy đủ vòng đời tìm phòng → đặt lịch → hợp đồng → chốt điện nước → hóa đơn VietQR → quản trị |
| **Chất lượng & Tính khoa học của AI** | **9.0 / 10** | Tự huấn luyện 100%, có thực nghiệm 5-Fold CV, so sánh 3 thuật toán & phân tích Domain Shift |
| **Bảo mật, Chất lượng code & Kiểm thử** | **9.0 / 10** | JWT + RBAC + Ownership + Webhook secret + 17/17 tests Pass + TypeScript 0 lỗi |
| **Trải nghiệm người dùng (UI/UX)** | **8.8 / 10** | Giao diện tối giản, đồng bộ, có bản đồ tương tác, chatbot kéo đổi kích thước & nút 1 chạm |
| **Tài liệu & Sẵn sàng bàn giao** | **9.2 / 10** | `README.md`, `start-all.ps1`, `.gitignore` chuẩn, notebooks thực nghiệm đầy đủ |

---

## 7. Checklist Chuẩn bị Demo & Bảo vệ (Defense Readiness)

1. **Khởi chạy trước giờ bảo vệ:** Chạy `.\start-all.ps1 -WithMobile` và kiểm tra `http://localhost:8000/health` hiện `models_loaded: true` cùng `region_ready`, `digit_ready`, `paddle_ready` đều `true`.
2. **Kịch bản demo gợi ý (6–8 phút):**
   - *Phút 1–2 (Web Người thuê):* Lọc phòng + bản đồ + hỏi Chatbot AI 2 lượt nối tiếp (VD: *"Tìm phòng dưới 2.5 triệu ở Ngũ Hành Sơn"* → *"Có điều hòa không?"*).
   - *Phút 3–4 (Web Đăng bài & Admin):* Đăng 1 tin chứa dấu hiệu lừa cọc (`ck vào stk`) → mở Admin thấy ngay cảnh báo `RuleEngine-v5.0` & điểm rủi ro, mở tab Hệ thống xem trạng thái dịch vụ AI nội bộ.
   - *Phút 5–7 (Mobile Chủ trọ):* Quét ảnh công tơ điện hàng loạt (1 ảnh công tơ cơ + 1 ảnh công tơ điện tử LCD) → tạo hóa đơn kèm VietQR → hỏi Trợ lý Chủ trọ doanh thu / phòng chưa đóng tiền và thử nút thao tác nhanh.
3. **3 câu hỏi phản biện dễ gặp nhất (đã có sẵn số liệu trả lời):**
   - *"Chatbot NLP chỉ có 345 câu có bị học vẹt (overfit) không?"* → Đã khử trùng lặp, đánh giá tách biệt bằng **5-Fold Stratified CV (`90.43% ± 4.36%`)** và **Holdout 80/20 (276/69 → `91.30%`)**, chỉ refit 100% sau khi đã chốt kết quả đánh giá.
   - *"Tại sao không dùng 1 mô hình YOLOv8n-Digit cho mọi công tơ?"* → Thực nghiệm đối chứng cho thấy **Domain Shift** giữa công tơ điện tử LCD (nền sáng) và công tơ cơ con lăn (nền đen), nên đề xuất **Adaptive Dual-Engine Routing** tận dụng ưu điểm của cả hai.
   - *"Tại sao bỏ ML ở kiểm duyệt bài đăng và không dùng ML ở Chatbot Mobile?"* → Kiểm duyệt chuyển sang `RuleEngine-v5.0` (SHA-256 + Rate-limit + Sørensen–Dice + Regex) để minh bạch lý do chặn, không phụ thuộc dữ liệu giả; Chatbot Mobile liên quan trực tiếp số liệu tiền bạc nên dùng Rule-based NLU + SQL đảm bảo chính xác 100%, không ảo giác.
