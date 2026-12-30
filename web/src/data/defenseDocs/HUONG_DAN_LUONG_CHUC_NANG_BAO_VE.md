# Tài Liệu Hiểu Sâu Kiến Trúc & Luồng Chức Năng Dự Án (Chuẩn Bị Bảo Vệ Đồ Án)

> **Dự án:** Hệ thống Quản lý Nhà trọ & Sàn Tìm phòng trọ Thông minh tích hợp AI (*Boarding House Management System*)  
> **Production URL:** Web `https://boardinghouse.me` · API `https://api.boardinghouse.me/api` · Mobile Android `.apk`  
> **Mục tiêu tài liệu:** Giúp bạn nắm chắc **từng chức năng gồm những file nào, dữ liệu đi qua những tầng nào, thuật toán/nghiệp vụ xử lý ra sao** để tự tin trả lời mọi câu hỏi kỹ thuật của Hội đồng bảo vệ.

---

## 1. Tổng Quan Kiến Trúc Hệ Thống & Cơ Sở Dữ Liệu

### 1.1. Kiến trúc 5 thành phần (Microservice + Docker Production)

```mermaid
flowchart LR
    U["Khách thuê / Người đăng bài / Admin (Trình duyệt)"] -->|"HTTPS :443"| C["Caddy Reverse Proxy + Static Web (React 19 + Vite)"]
    M["Chủ trọ (Mobile Android APK - React Native Expo)"] -->|"HTTPS /api"| C
    SP["SePay / Casso Webhook"] -->|"POST /api/payments/webhook/:houseId"| C
    C -->|"HTTP nội bộ :5000 (flush_interval -1 cho SSE)"| B["Backend API (Node.js 20 + Express 5)"]
    B -->|"MySQL2 Pool :3306"| DB[("MySQL 8.0 - boarding_house_db (23 bảng)")]
    B -->|"HTTP nội bộ :8000"| AI["AI Service (Python 3.11 + FastAPI + YOLOv8n ONNX + PaddleOCR + scikit-learn)"]
    B -.->|"HTTPS"| EXPO["Expo Push API (Thông báo Mobile)"]
```

### 1.2. Tư duy thiết kế cốt lõi (Rất hay bị Hội đồng hỏi)
1. **Tách biệt 2 không gian dữ liệu `posts` (Sàn tìm phòng công khai) và `rooms` (Phòng vận hành nội bộ):**
   - `posts` lưu tin đăng quảng cáo trên Website (có điểm rủi ro AI, trạng thái kiểm duyệt, nhiều ảnh `post_images`, tiện ích `post_amenities`, lượt xem). Cả vai trò `poster` (người đăng bài) và `landlord` (chủ trọ) đều có thể đăng tin.
   - `rooms` lưu phòng vật lý thực tế thuộc từng dãy trọ `boarding_houses` (số phòng, tầng, giá phòng, đơn giá điện/nước/internet/rác, **chỉ số công tơ điện/nước ban đầu**, trạng thái `available`/`rented`). Chỉ `landlord` (và `admin`) được truy cập vận hành.
2. **Phân quyền 3 vai trò (RBAC):**
   - `poster` (Người đăng bài): Đăng/sửa/xóa tin trên Web, nhận lịch hẹn xem phòng — **bị chặn 403** ở toàn bộ API vận hành nhà trọ/phòng/khách/hợp đồng/hóa đơn và **không tạo cơ sở trọ ảo** trong `boarding_houses`.
   - `landlord` (Chủ nhà trọ): Sử dụng đầy đủ cả Web lẫn Mobile App quản lý đa dãy trọ, phòng, khách, hợp đồng, hóa đơn, AI quét công tơ, VietQR tự động.
   - `admin` (Quản trị viên): Truy cập `/admin` duyệt tài khoản, duyệt bài đăng/AI, quản lý danh mục động (`room_types`, `amenities`), xem audit logs & thống kê toàn hệ thống.
3. **Quy ước ID nghiệp vụ & Chuẩn hóa CSDL (1NF/3NF):**
   - `database.js` tự thiết lập `AUTO_INCREMENT`: `users` từ `100001`, `landlords` từ `200001`, `boarding_houses` từ `300001`, `posts` từ `400001`.
   - Tiện ích được chuẩn hóa qua bảng trung gian `amenities` ↔ `post_amenities` / `room_amenities` (không lưu chuỗi tự do khó lọc); người ở ghép tách sang `tenant_roommates`; đơn giá & ngân hàng tách sang `house_utility_settings` và `house_banking_settings`.

### 1.3. Bản đồ nhanh 4 thư mục mã nguồn
| Thư mục | Công nghệ | Vai trò chính |
|---|---|---|
| `backend/src/` | Node.js, Express 5, `mysql2`, `bcrypt`, `jsonwebtoken`, `nodemailer`, `sharp` | Toàn bộ REST API, bảo mật JWT/RBAC, SSE realtime, AI kiểm duyệt tin (SHA-256 + Perceptual `dHash`), Webhook thanh toán |
| `web/src/` | React 19, TypeScript, Vite, React Router, Leaflet | Sàn tìm phòng công khai, Chatbot AI, đăng/quản lý tin, lịch hẹn, Cổng quản trị Admin |
| `mobile/src/` | React Native, Expo, TypeScript | Ứng dụng vận hành dành cho Chủ trọ (Đa dãy trọ, Phòng, Khách/Hợp đồng, Hóa đơn + AI OCR, VietQR, Trợ lý AI) |
| `ai-service/` | Python 3.11, FastAPI, ONNXRuntime, OpenCV, PaddleOCR, scikit-learn, SciPy | Microservice AI tự chủ 100%: Chatbot NLP v2.0 + Quét công tơ điện hàng loạt v3.3 |

---

## 2. Luồng Chức Năng 1: Xác Thực, Đăng Ký, Phê Duyệt & Phân Quyền

### File tham gia
- **Web:** `web/src/pages/LoginPage.tsx`, `web/src/pages/SettingsPage.tsx`, `web/src/context/AuthContext.tsx`, `web/src/services/api.ts`, `web/src/components/PasswordEyeIcon.tsx`
- **Mobile:** `mobile/src/screens/AuthScreen.tsx`, `mobile/src/screens/SettingsScreen.tsx`, `mobile/src/context/AuthContext.tsx`, `mobile/src/services/api.ts`
- **Backend:** `backend/src/routes/authRoutes.js`, `backend/src/controllers/authController.js`, `backend/src/models/userModel.js`, `backend/src/middlewares/authMiddleware.js`, `backend/src/utils/ownershipHelper.js`, `backend/src/utils/userResolver.js`, `backend/src/services/emailService.js`
- **Bảng CSDL:** `users`, `landlords`, `boarding_houses`

### Cách thức hoạt động chi tiết
1. **Đăng ký (`POST /api/auth/register`):**
   - Kiểm tra mật khẩu chuẩn: tối thiểu 8 ký tự, chứa cả chữ và số, không chứa khoảng trắng, khớp xác nhận; chặn tuyệt đối đăng ký `role = 'admin'`.
   - Băm mật khẩu bằng **`bcrypt`** (cost 10).
   - Toàn bộ quá trình tạo tài khoản trong `userModel.createUser()` được bọc trong **MySQL Transaction (`BEGIN` / `COMMIT` / `ROLLBACK`)**:
     - Nếu đăng ký **`poster`**: chỉ `INSERT` vào `users` (trạng thái `approval_status = 'pending'`), **không** tạo `landlords` hay `boarding_houses`.
     - Nếu đăng ký **`landlord`**: bắt buộc có tên & địa chỉ cơ sở trọ; tạo `users` → tạo `landlords` (có ràng buộc `UNIQUE(user_id)` chống race condition) → tạo cơ sở đầu tiên trong `boarding_houses` (tự nhận diện quận Đà Nẵng qua `districtHelper.extractDaNangDistrict()`). Nếu lỗi ở bất kỳ bước nào sẽ `ROLLBACK` sạch toàn bộ.
2. **Phê duyệt tài khoản (`PATCH /api/admin/users/:id/approval`):**
   - Tài khoản mới ở trạng thái `pending` chưa thể đăng nhập cho đến khi Admin phê duyệt (`approved`) hoặc từ chối (`rejected`). Khi duyệt lại chủ trọ đã có cơ sở trọ, hệ thống không ghi đè hàng loạt `boarding_houses` hiện có.
3. **Đăng nhập (`POST /api/auth/login`):**
   - Kiểm tra `email` tồn tại → kiểm tra `is_locked` (nếu bị khóa trả mã lỗi `ACCOUNT_LOCKED`) → kiểm tra `approval_status === 'approved'` → so khớp mật khẩu bằng `bcrypt.compare` (từ chối mật khẩu plain-text mặc định).
   - Ký **JWT Token** chứa `{ id, email, role, fullName }` và trả về client (Web lưu `localStorage`, Mobile lưu trong `AuthContext` + `AsyncStorage` và đính kèm `Authorization: Bearer <token>` ở mọi request).
4. **Kiểm soát truy cập ở mỗi Request:**
   - `authenticateToken` (`authMiddleware.js`): Giải mã JWT **và truy vấn lại DB** kiểm tra tài khoản có bị khóa nóng (`is_locked = 1`) không — nếu Admin vừa khóa, phiên đang mở trên Web/Mobile bị thu hồi ngay lập tức (`401 ACCOUNT_LOCKED`).
   - `authorizeRoles(...)`: Chặn `poster` gọi các API quản lý nhà trọ/phòng/khách/hợp đồng/hóa đơn (`403 Forbidden`), chặn non-admin gọi `/api/admin/*`.
   - `ownershipHelper.js`: Chống lỗi **IDOR** (sửa/xóa tài nguyên của chủ trọ khác) cho từng đối tượng (`checkHouseOwnership`, `checkRoomOwnership`, `checkBillOwnership`, `checkPostOwnership`, `checkAppointmentOwnership`, `checkTenantOwnership`, `checkContractOwnership`).
5. **Quên mật khẩu & Đổi mật khẩu:**
   - `POST /api/auth/forgot-password` sinh mã OTP 6 số có thời hạn gửi qua Gmail SMTP (`emailService.js`) → `POST /api/auth/reset-password` xác thực OTP và cập nhật hash `bcrypt` mới.

---

## 3. Luồng Chức Năng 2: Sàn Tìm Phòng, Bản Đồ, So Sánh & Đặt Lịch Xem Phòng (Web)

### File tham gia
- **Web:** `web/src/pages/HomePage.tsx`, `web/src/pages/ListingPage.tsx`, `web/src/pages/DetailPage.tsx`, `web/src/components/RoomCard.tsx`, `web/src/components/InteractiveRoomMap.tsx`, `web/src/components/CompareRoomsModal.tsx`, `web/src/components/AppointmentBookingForm.tsx`, `web/src/context/RoomContext.tsx`, `web/src/context/SavedRoomsContext.tsx`, `web/src/utils/roomTypes.ts`
- **Backend:** `backend/src/routes/postRoutes.js`, `backend/src/controllers/postController.js`, `backend/src/models/postModel.js`, `backend/src/routes/appointmentRoutes.js`, `backend/src/controllers/appointmentController.js`, `backend/src/models/appointmentModel.js`
- **Bảng CSDL:** `posts`, `post_images`, `post_amenities`, `amenities`, `room_types`, `viewing_requests`, `notifications`

### Cách thức hoạt động chi tiết
1. **Hiển thị danh sách phòng công khai (`GET /api/posts`):**
   - Route công khai luôn **ép lọc cứng** `status = 'active'` và `ai_review_status = 'approved'` (kể cả khi kẻ xấu cố truyền `?status=pending` trên URL) để bài chờ duyệt/bị từ chối không bao giờ lọt ra sàn.
   - Danh mục loại phòng (`GET /api/posts/room-types/list`) và tiện ích (`GET /api/posts/amenities/list`, có `Cache-Control: no-store`) đọc trực tiếp từ CSDL.
2. **Tìm kiếm, Lọc, Bản đồ & So sánh (`ListingPage.tsx`):**
   - Lọc theo từ khóa, khoảng giá, quận/huyện Đà Nẵng, diện tích tối thiểu, loại phòng, nhiều tiện ích cùng lúc, sắp xếp (mới nhất / giá tăng / giá giảm / diện tích lớn) và lọc tin đã lưu (`SavedRoomsContext`).
   - **Chế độ Bản đồ (`InteractiveRoomMap.tsx`):** Dùng Leaflet + OpenStreetMap hiển thị marker từng phòng theo tọa độ `(latitude, longitude)` và popup xem nhanh.
   - **So sánh phòng (`CompareRoomsModal.tsx`):** Cho chọn tối đa 3 phòng, hiển thị thanh so sánh nổi màu sáng ở đáy màn hình, mở bảng đối chiếu song song giá thuê, diện tích, khu vực, loại phòng và toàn bộ tiện ích.
3. **Xem chi tiết & Tăng lượt xem (`DetailPage.tsx`):**
   - Gọi `GET /api/posts/:id` tải gallery ảnh, mô tả, tiện ích, thông tin chủ trọ, vị trí bản đồ + nút **Chỉ đường từ vị trí của tôi** / **Mở trên Google Maps**.
   - Gọi `POST /api/posts/:id/track-view` tăng `view_count` (không còn tính chỉ số "lượt liên hệ" ảo).
4. **Đặt lịch xem phòng (`POST /api/appointments`):**
   - Khách (không cần đăng nhập) nhập họ tên, SĐT, ngày, giờ, ghi chú tại `AppointmentBookingForm.tsx`.
   - `appointmentModel.createAppointment()` tra cứu chủ bài đăng (`landlord_id`, `landlord_user_id`), lưu vào `viewing_requests` với `status = 'pending'`, đồng thời gọi `createNotification()` gửi thông báo `type = 'appointment'` (phạm vi toàn tài khoản `boarding_house_id = NULL`) tới chủ trọ.
   - Chủ trọ nhận thông báo realtime trên cả Web (`MyRoomsPage` → `AppointmentsWorkspace.tsx`) lẫn Mobile (`AppointmentsScreen.tsx`), có thể bấm xác nhận (`confirmed`), hoàn thành (`completed`) hoặc hủy (`cancelled`) qua `PATCH /api/appointments/:id/status`.

---

## 4. Luồng Chức Năng 3: Đăng Tin, Sửa Tin & AI Kiểm Duyệt Nội Dung (AI Moderation)

### File tham gia
- **Web:** `web/src/pages/CreateRoomPage.tsx`, `web/src/pages/EditRoomPage.tsx`, `web/src/pages/MyRoomsPage.tsx`, `web/src/components/LocationPicker.tsx`, `web/src/utils/imageCompressor.ts`
- **Backend:** `backend/src/controllers/postController.js`, `backend/src/models/postModel.js`, `backend/src/models/amenityModel.js`, `backend/src/services/aiModeratorService.js`, `backend/src/utils/imageHash.js`, `backend/src/utils/districtHelper.js`
- **Bảng CSDL:** `posts`, `post_images`, `post_amenities`, `amenities`

### Cách thức hoạt động chi tiết
1. **Nén ảnh & chọn vị trí phía Client (`CreateRoomPage.tsx` / `EditRoomPage.tsx`):**
   - Người dùng chọn tối đa 10 ảnh → `imageCompressor.ts` nén & resize ảnh trên trình duyệt thành Base64 nhẹ trước khi gửi JSON.
   - Chọn vị trí thực tế trên bản đồ bằng `LocationPicker.tsx` lấy `(latitude, longitude)`.
2. **Động cơ AI Kiểm duyệt Nội dung (`aiModeratorService.js` — `RuleEngine-v5.0`):**
   Mỗi khi tạo tin (`POST /api/posts`), sửa tin (`PUT /api/posts/:id`) hoặc quét lại AI (`POST /api/posts/:id/recheck-ai`), hệ thống chạy kiểm tra đa tầng ngay trong Backend (độc lập hoàn toàn với `ai-service`) để tính **điểm rủi ro `riskScore` (0 → 100)** và danh sách cờ cảnh báo `ai_flags`:
   - **Phát hiện phá giá / giá ảo theo khu vực Đà Nẵng:** So sánh giá bài đăng với mặt bằng giá trung bình thực tế theo từng quận/loại phòng trong CSDL.
   - **Chống trùng ảnh 2 lớp (`imageHash.js` — SHA-256 + Perceptual `dHash` 64-bit):**
     - **Lớp 1 — Trùng tuyệt đối (`SHA-256`):** Băm nội dung nhị phân ảnh Base64 (tự bỏ tiền tố MIME `data:image/...;base64,`) hoặc chuẩn hóa URL bỏ tham số rác (`?t=`, `?v=`...), truy vấn siêu nhanh qua index `idx_post_images_hash` trên `post_images.image_hash` của tài khoản khác (`+40` điểm).
     - **Lớp 2 — Trùng thị giác (`Perceptual dHash 64-bit` qua `sharp`):** Nếu Lớp 1 chưa phát hiện trùng tuyệt đối, ảnh Base64 được tự chuẩn hóa xoay EXIF, loại kênh alpha, thu về lưới xám `9×8` (có bộ lọc ảnh đơn sắc tương phản `< 4` tránh dương tính giả) và mã hóa 64 bit (`image_dhash CHAR(16)`). So khoảng cách **Hamming `<= 8` bit** (tương đồng thị giác `>= 87,5%`) với ảnh của người đăng khác để bắt cả ảnh đã **resize, nén lại JPEG/WebP, chỉnh nhẹ độ sáng/màu hoặc cắt viền nhẹ** (`+40` điểm, ghi rõ `%` tương đồng và khoảng cách Hamming `X/64`).
   - **RuleEngine chống lừa cọc & spam:** Phát hiện cụm từ lừa cọc viết tắt (`ck vào stk`, `cọc giữ chỗ trước`...), tuyển CTV, spam tần suất (đăng liên tiếp trong 10 phút), trùng nội dung > 85% trong 24 giờ (`Sørensen–Dice`), tiêu đề viết IN HOA toàn bộ, mô tả quá ngắn, diện tích bất hợp lý hoặc thiếu ảnh.
3. **Quyết định tự động (Human-in-the-Loop):**
   - Rủi ro thấp → Tự động duyệt (`ai_review_status = 'approved'`, `status = 'active'`), hiển thị ngay lên sàn tìm phòng.
   - Rủi ro trung bình / có dấu hiệu nghi vấn → Gắn cờ chờ Admin duyệt (`ai_review_status = 'pending_review'`, `status = 'pending'`).
   - Rủi ro cao (`>= 70` điểm kèm `>= 2` cờ) → Gắn trạng thái `needs_review` ưu tiên Admin xử lý (không tự xóa bài); khi Admin từ chối / yêu cầu chỉnh sửa (`rejected` / `needs_revision`), chủ tin có thể vào `MyRoomsPage` sửa lại nội dung rồi gửi duyệt lại.
4. **Lưu dữ liệu đồng bộ & Hiển thị bằng chứng cho Admin:**
   - Ghi bảng `posts`, lưu đồng thời `image_hash` (SHA-256) và `image_dhash` (Perceptual `dHash` 64-bit) vào `post_images` (`postModel.js` tự động `ALTER TABLE` + backfill 1 lần cho ảnh cũ khi khởi động), và gọi `amenityModel.syncPostAmenities()` ánh xạ tiện ích sang `post_amenities`.
   - Khi Admin mở chi tiết bài đăng (`adminExtendedController.js` → `AdminPostDetailModal.tsx`), hệ thống hiển thị rõ từng bài trùng ảnh kèm phân loại **Trùng tuyệt đối (SHA-256)** hoặc **Tương đồng thị giác X% (Perceptual `dHash`)**.

---

## 5. Luồng Chức Năng 4: AI Chatbot Tư Vấn Tìm Phòng Tiếng Việt (NLP v2.0)

### File tham gia
- **Web:** `web/src/components/ChatBot.tsx`
- **Backend:** `backend/src/routes/chatbotRoutes.js`, `backend/src/controllers/chatbotController.js`, `backend/src/services/localAiService.js`
- **AI Service:** `ai-service/app.py`, `ai-service/train.py`, `ai-service/dataset/chatbot_intents.json`, `ai-service/models/intent_model.joblib`, `ai-service/models/metrics.json`

### Cách thức hoạt động chi tiết
1. **Mô hình AI tự huấn luyện (`ai-service/train.py`):**
   - Bộ dữ liệu `chatbot_intents.json` gồm **560 mẫu (sau khử trùng không dấu)** trên **9 lớp ý định** (`greeting`, `search_room`, `ask_current_room`, `ask_contact_booking`, `ask_deposit_contract`, `ask_utilities`, `ask_create_post`, `ask_thanks_bye`, `out_of_scope`), kết hợp luật nhận diện lệnh đặt lại bộ lọc (*"tìm mới"*, *"xóa bộ lọc"*) ngay tại `chatbotController.js`.
   - Tiền xử lý tiếng Việt song song **có dấu + không dấu** (`normalize_vi_text`) để hiểu cả câu gõ thiếu dấu (*"tim phong 2tr5 ngu hanh son"*).
   - Quy trình huấn luyện **chống rò rỉ dữ liệu (Leak-Free)**: khử trùng lặp không dấu → chia Holdout 80/20 phân tầng (448 train / 112 test) → chạy **Repeated 5-Fold Stratified CV (25 folds)** trên tập 80% so sánh 3 thuật toán (*MultinomialNB*, *Logistic Regression*, *Calibrated LinearSVC*) với đặc trưng **`FeatureUnion` (Word n-gram 1–2 + Char-wb n-gram 2–5 TF-IDF)** → chọn **Logistic Regression** (CV Macro-F1 = **93,37%**, Holdout Accuracy = **90,18%**) xuất ra `intent_model.joblib`.
2. **Luồng xử lý 1 câu chat thực tế (`POST /api/chatbot/message`):**
   - `ChatBot.tsx` gửi `{ message, context }` (ngữ cảnh bộ lọc các lượt trước) lên `chatbotController.js`.
   - `chatbotController.js` tải danh sách phòng đang hiển thị (`active` + `approved`) từ MySQL, sau đó gọi nội bộ sang `ai-service` (`POST http://ai-service:8000/api/ai/chat-analyze` qua `localAiService.js`).
   - `ai-service` trả về: `intent`, `confidence`, `secondIntent`, và danh sách `rankedRoomIds` được xếp hạng bằng **Word+Char TF-IDF Cosine Similarity**.
   - **Nếu `intent === 'out_of_scope'`** (VD: *"Hôm nay thời tiết thế nào"*, *"Viết code Java"*): Bot từ chối lịch sự và **không trả phòng ngẫu nhiên**.
   - **Nếu `intent === 'reset_filter'`** (VD: *"tìm mới"*, *"xóa bộ lọc"*): Trả `context = {}` và câu nhắc tiêu chí mới, **không xả toàn bộ danh sách phòng chung**.
   - **Nếu là truy vấn tìm phòng:** Bộ phân tích thực thể tiếng Việt trong `chatbotController.js` trích xuất giá tự nhiên (*"2tr5"*, *"2 triệu rưỡi"*, *"dưới 3tr"*, *"trên 4 triệu"*, *"tầm 2tr"*), quận/tên đường Đà Nẵng, diện tích, loại phòng, tiện ích đồng nghĩa (`AMENITY_SYNONYMS`), và tiêu chí sắp xếp (`rẻ nhất`, `rộng nhất`). Kết hợp lọc cứng SQL/JS + xếp hạng ngữ nghĩa TF-IDF rồi trả về top phòng kèm thẻ phòng bấm xem trực tiếp.
   - **Cơ chế dự phòng (Graceful Fallback):** Nếu vì lý do nào đó `ai-service` tạm ngoại tuyến, `chatbotController.js` vẫn tự phân loại theo luật từ khóa để người dùng không bị lỗi trắng màn hình.

---

## 6. Luồng Chức Năng 5: Quản Lý Đa Dãy Trọ, Phòng Vật Lý, Khách Thuê & Hợp Đồng (Mobile)

### File tham gia
- **Mobile:** `mobile/src/screens/HomeScreen.tsx`, `mobile/src/screens/HouseSelectScreen.tsx`, `mobile/src/components/HouseSwitcherModal.tsx`, `mobile/src/screens/RoomsScreen.tsx`, `mobile/src/screens/TenantsScreen.tsx`, `mobile/src/screens/SettingsScreen.tsx`, `mobile/src/context/RoomContext.tsx`, `mobile/src/context/TenantContext.tsx`, `mobile/src/utils/roomTypes.ts`
- **Backend:** `backend/src/routes/houseRoutes.js`, `houseController.js`, `houseModel.js`; `roomRoutes.js`, `roomController.js`, `roomModel.js`; `tenantRoutes.js`, `tenantController.js`, `tenantModel.js`; `contractRoutes.js`, `contractController.js`, `contractModel.js`; `amenityModel.js`
- **Bảng CSDL:** `boarding_houses`, `house_utility_settings`, `rooms`, `room_amenities`, `amenities`, `room_types`, `tenants`, `tenant_roommates`, `contracts`

### Cách thức hoạt động chi tiết
1. **Kiến trúc Đa dãy trọ (Multi-House):**
   - Một chủ trọ (`landlord`) có thể sở hữu nhiều dãy trọ khác nhau trong `boarding_houses`.
   - Sau khi đăng nhập Mobile: nếu chủ trọ có **≥ 2 dãy trọ**, ứng dụng hiển thị màn hình chọn dãy toàn trang `HouseSelectScreen.tsx` (kiểu chọn tài khoản Facebook) để chọn ngay cơ sở muốn thao tác.
   - Bên trong ứng dụng, có thể mở `HouseSwitcherModal.tsx` (kiểu chuyển tài khoản TikTok ở Cài đặt / Header) để chuyển nhanh dãy trọ hoặc **thêm dãy trọ mới** (`POST /api/houses`). Mọi Context (`RoomContext`, `TenantContext`, `BillContext`, `HomeScreen` thống kê, `LandlordAiModal`) đều tự động lọc theo `activeHouseId`.
   - Chặn xóa dãy trọ duy nhất còn lại hoặc dãy đang có phòng cho thuê (`houseController.deleteHouseHandler`).
2. **Cấu hình đơn giá sinh hoạt theo từng dãy trọ (`GET/PUT /api/houses/:id/utilities`):**
   - Lưu trong `house_utility_settings`: đơn giá điện (`/kWh`), nước (`m³` hoặc `person`), internet (`room` hoặc `person`, hỗ trợ đặt `0` miễn phí mà không bị ép về mặc định), rác (`room` hoặc `person`), ngày hạn nộp tiền hàng tháng (`payment_due_day`).
3. **Quản lý Phòng vật lý (`RoomsScreen.tsx` ↔ `/api/rooms`):**
   - Khi mở form Thêm/Sửa phòng, ứng dụng tải danh mục **loại phòng (`room_types`)** và **tiện ích (`amenities`)** mới nhất trực tiếp từ MySQL (chống cache bằng `?_t=...` + `Cache-Control: no-store`).
   - Hỗ trợ thiết lập giá phòng, đơn giá dịch vụ riêng cho từng phòng (nếu khác mặc định dãy), và **chỉ số công tơ điện/nước ban đầu** (`initial_electric_meter`, `initial_water_meter` — validation số không âm ở `roomController.js`) để hóa đơn kỳ đầu không bị tính từ 0.
4. **Quản lý Khách thuê & Hợp đồng (`TenantsScreen.tsx` ↔ `/api/tenants` & `/api/contracts`):**
   - Thêm khách đứng tên hợp đồng (họ tên, SĐT, CCCD, quê quán, ngày vào, tiền cọc, tiền phòng thỏa thuận) và danh sách người ở ghép (`tenant_roommates`).
   - Khi tạo hợp đồng mới (`POST /api/contracts`), hệ thống tự động đổi trạng thái phòng từ `available` → `rented`.
   - Khi trả phòng / thanh lý hợp đồng (`POST /api/contracts/:id/cancel`), cập nhật hợp đồng thành `ended` và tự động trả phòng về `available`.

---

## 7. Luồng Chức Năng 6: Lập Hóa Đơn & AI Quét Công Tơ Điện Hàng Loạt v3.3

### File tham gia
- **Mobile:** `mobile/src/screens/BillsScreen.tsx`, `mobile/src/components/BatchMeterScanModal.tsx`, `mobile/src/components/BillReceiptImageModal.tsx`, `mobile/src/components/BatchSendBillsModal.tsx`, `mobile/src/context/BillContext.tsx`
- **Backend:** `backend/src/routes/billRoutes.js`, `backend/src/controllers/billController.js`, `backend/src/models/billModel.js`, `backend/src/services/localAiService.js`
- **AI Service:** `ai-service/app.py`, `ai-service/meter_ocr/pipeline.py`, `ai-service/meter_ocr/preprocess.py`, `ai-service/meter_ocr/postprocess.py`, `ai-service/models/meter_region.onnx`, `ai-service/models/meter_digits.onnx`, `ai-service/models/meter_digits_classes.json`
- **Bảng CSDL:** `utility_bills`, `rooms`, `contracts`, `house_utility_settings`

### Cách thức hoạt động chi tiết

#### 7.1. Luồng AI Quét Công Tơ Điện Hàng Loạt (Adaptive Hybrid Pipeline v3.3)
1. **Tiền xử lý tối ưu băng thông & RAM trên Mobile (`BatchMeterScanModal.tsx`):**
   - Chủ trọ chọn 1–30 ảnh công tơ điện cùng lúc từ camera/thư viện.
   - Ứng dụng dùng `expo-image-manipulator` tự động resize cạnh dài về tối đa **`1280px`**, nén JPEG chất lượng `0.72` (giảm dung lượng gấp 4–5 lần để tránh chạm giới hạn 50MB và tránh tràn RAM), sau đó giải phóng ngay native bitmap handle (`rendered.release()`).
   - Gửi danh sách ảnh Base64 kèm danh sách phòng chưa lập hóa đơn (`{ id, roomNumber, oldElectric }`) lên `POST /api/bills/batch-scan-meters` → Backend chuyển tiếp sang `POST http://ai-service:8000/api/ai/batch-read-meters` (chạy đa luồng `ThreadPoolExecutor` giới hạn 2 worker).
2. **Giai đoạn 1 — Phát hiện vùng (`YOLOv8n-Region ONNX` — `meter_region.onnx`):**
   - Khoanh vùng độc lập 2 lớp trên mỗi ảnh: `0: meter_reading` (ô hiển thị chỉ số kWh) và `1: room_label` (nhãn số phòng viết tay/dán trên công tơ).
3. **Giai đoạn 2 — Tiền xử lý OpenCV & Định tuyến Lai Thích nghi (`pipeline.py` + `preprocess.py`):**
   - Hàm `classify_meter_type()` tự động phân loại công tơ ảnh cắt được là **Công tơ điện tử LCD 7-đoạn** hay **Công tơ cơ con lăn**:
     - **Công tơ LCD:** Ưu tiên mô hình tự huấn luyện **`YOLOv8n-Digit ONNX` (11 lớp: `0`–`9` và `.`, mAP@50 Test = 94,5%)**, kết hợp lọc chồng lấp tọa độ `x`, tách khoảng trống `x-gap`, và lưu **Top-2 ứng viên mỗi chữ số** để sửa nhầm nét (`1↔7`, `5↔6`, `8↔9`).
     - **Công tơ cơ con lăn & Nhãn số phòng:** Áp dụng OpenCV (`deskew_roi` cân nghiêng, tách ô thập phân đỏ `strip_red_decimal_tail`, HSV, CLAHE) rồi đọc bằng **`PaddleOCR TextRecognition` (chế độ `rec-only`)**.
   - Luôn kết hợp ứng viên chéo giữa 2 động cơ để đạt độ chính xác tối đa.
4. **Giai đoạn 3 — Hậu xử lý & Khớp phòng tối ưu (`postprocess.py`):**
   - Đối chiếu ứng viên chỉ số điện với `oldElectric` tháng trước (loại số vô lý nhỏ hơn số cũ, hỗ trợ công tơ quay vòng 9999 → 000x).
   - Giải bài toán ghép cặp tối ưu 1-1 giữa danh sách ảnh quét và danh sách phòng bằng **thuật toán Hungarian (`scipy.optimize.linear_sum_assignment`)** kết hợp khoảng cách Levenshtein trên mã phòng + tính hợp lý của chỉ số điện.
5. **Rà soát & Điền vào bảng chốt chỉ số (`BillsScreen.tsx`):**
   - Trả về tóm tắt (*Xử lý X ảnh trong Y giây • Khớp Z/X phòng*) cùng ảnh crop vùng số phòng & chỉ số để chủ trọ kiểm tra/sửa nhanh nếu có cảnh báo, rồi bấm áp dụng đổ thẳng vào bảng chốt hàng loạt.

#### 7.2. Luồng nghiệp vụ Lập hóa đơn & Kiểm soát chỉ số nước
- **Kế thừa chỉ số cũ chuẩn:** Nếu phòng đã có hóa đơn kỳ trước → lấy `lastBill.newElectricMeter` / `lastBill.newWaterMeter`. Nếu là hóa đơn **kỳ đầu tiên** → tự lấy `room.initialElectricMeter` / `room.initialWaterMeter` (tự truyền luôn vào `oldElectric` của AI OCR).
- **Chặn quên nhập số nước khi tính theo `m³`:**
  - Nếu dãy trọ cấu hình `waterUnit === 'person'`: nước tự nhân theo số người ở (1 + số người ở ghép), sau khi quét AI điện có thể bấm lưu ngay.
  - Nếu dãy trọ cấu hình `waterUnit === 'm3'`: sau khi AI điền số điện, các phòng còn trống ô nước được viền vàng cảnh báo nhẹ + dòng nhắc *"Đã có số điện • Vui lòng nhập chỉ số nước mới"*, nút chân modal báo *"Còn thiếu số nước (X phòng)"* và chặn tạo hóa đơn 0 m³ (cả lập lẻ lẫn lập hàng loạt).
- **Kiểm tra 2 tầng:** Chặn `newElectricMeter < oldElectricMeter` và `newWaterMeter < oldWaterMeter` ở cả Mobile và Backend (`validateBillMeterReadings` trong `billController.js` trả HTTP `400`).
- **Xuất phiếu thu & Gửi Zalo:** `BillReceiptImageModal.tsx` kết xuất phiếu thu hóa đơn dạng ảnh đẹp tích hợp mã **VietQR động**, hỗ trợ chia sẻ từng phòng hoặc gửi hàng loạt qua `BatchSendBillsModal.tsx`.

---

## 8. Luồng Chức Năng 7: Thanh Toán VietQR & Đối Soát Tự Động Webhook (SePay / Casso)

### File tham gia
- **Mobile:** `mobile/src/screens/SettingsScreen.tsx` (cấu hình ngân hàng & `webhook_secret`), `mobile/src/screens/BillsScreen.tsx` (mở mã QR + polling 5s kiểm tra thanh toán), `mobile/src/components/BillReceiptImageModal.tsx`
- **Backend:** `backend/src/routes/paymentRoutes.js`, `backend/src/controllers/paymentController.js`, `backend/src/models/paymentModel.js`, `backend/src/models/notificationModel.js`, `backend/src/services/realtimeService.js`
- **Bảng CSDL:** `house_banking_settings`, `payment_transactions`, `payments`, `utility_bills`, `notifications`

### Cách thức hoạt động chi tiết
1. **Cấu hình ngân hàng độc lập từng dãy trọ (`PUT /api/payments/banking/:houseId`):**
   - Chủ trọ chọn ngân hàng (mã BIN), nhập số tài khoản, tên chủ tài khoản và mã bảo mật `webhook_secret` lưu vào `house_banking_settings`.
   - Nếu dãy trọ chưa cấu hình ngân hàng, `getHouseBankingSettings()` trả chuỗi rỗng và **tuyệt đối không sinh mã QR mẫu** để tránh chuyển khoản nhầm.
2. **Tạo mã VietQR động cho từng hóa đơn (`GET /api/payments/qr/:billId`):**
   - Sinh mã nội dung chuyển khoản chuẩn duy nhất cho hóa đơn (VD: `HD101T12B501`) và tạo URL ảnh VietQR (`img.vietqr.io`) điền sẵn số tiền + nội dung chuyển khoản.
3. **Nhận Webhook đối soát tự động (`POST /api/payments/webhook/:houseId`):**
   - Khi khách thuê quét mã QR chuyển khoản, dịch vụ trung gian ngân hàng (**SePay** hoặc **Casso V1/V2**) bắn HTTP POST chứa thông tin giao dịch vào `https://api.boardinghouse.me/api/payments/webhook/:houseId`.
   - `paymentController.js` thực hiện lần lượt:
     1. Trích xuất và đối chiếu token bảo mật từ Header (`Authorization: Apikey ...` / `Secure-Token`) với `webhook_secret` của dãy trọ → sai trả `401 Unauthorized`.
     2. Chuẩn hóa payload từ cả 3 định dạng (SePay, Casso V1, Casso V2) và bỏ qua giao dịch tiền ra (`amount <= 0`).
     3. Ghi vào `payment_transactions` với khóa `UNIQUE(casso_id)` để **chống xử lý trùng lặp (Idempotency)** nếu webhook bị bắn lại.
     4. Tách mã hóa đơn trong nội dung chuyển khoản → đối chiếu số tiền → tự động cập nhật `utility_bills.status = 'paid'`, `payment_method = 'banking'`, `paid_date = CURDATE()`, ghi lịch sử vào bảng `payments`.
     5. Gọi `createNotification({ userId, boardingHouseId, type: 'payment', ... })` → thông báo tức thì cho chủ trọ; màn hình QR trên Mobile (`BillsScreen.tsx` polling 5s) tự đóng và hiện toast *"Đã nhận thanh toán tự động"*.

---

## 9. Luồng Chức Năng 8: Trợ Lý AI Chủ Trọ Trên Mobile

### File tham gia
- **Mobile:** `mobile/src/components/LandlordAiModal.tsx`
- **Backend:** `backend/src/routes/landlordAiRoutes.js`, `backend/src/controllers/landlordAiController.js`
- **Bảng CSDL:** `rooms`, `utility_bills`, `tenants`, `viewing_requests`

### Cách thức hoạt động chi tiết
- Nút nổi AI trên ứng dụng Mobile gửi `{ question, boardingHouseId: activeHouseId }` lên `POST /api/landlord-ai/ask`.
- `landlordAiController.js` truy vấn dữ liệu thời gian thực (phòng trống, phòng đang thuê, hóa đơn chưa thu/quá hạn tháng hiện tại, tổng doanh thu, hợp đồng sắp hết hạn, lịch hẹn) và **lọc chặt theo đúng `boardingHouseId` dãy trọ đang mở**, không gộp nhầm dữ liệu các dãy khác.
- Phân tích câu hỏi tiếng Việt (VD: *"Tháng này còn phòng nào chưa đóng tiền?"*, *"Còn mấy phòng trống?"*, *"Doanh thu tháng này bao nhiêu?"*) và trả về câu trả lời ngắn gọn, chính xác kèm số liệu trực tiếp từ MySQL.

---

## 10. Luồng Chức Năng 9: Hệ Thống Thông Báo Phân Tầng & Realtime (SSE + Mobile)

### File tham gia
- **Backend:** `backend/src/routes/notificationRoutes.js`, `backend/src/controllers/notificationController.js`, `backend/src/models/notificationModel.js`, `backend/src/services/realtimeService.js`, `backend/src/services/pushNotificationService.js`
- **Web:** `web/src/components/NotificationBell.tsx`, `web/src/pages/NotificationsPage.tsx`
- **Mobile:** `mobile/src/context/NotificationContext.tsx`, `mobile/src/components/NotificationBellButton.tsx`, `mobile/src/components/NotificationsModal.tsx`, `mobile/src/services/pushNotifications.ts`
- **Bảng CSDL:** `notifications`, `user_push_tokens`, `house_utility_settings`

### Cách thức hoạt động chi tiết
1. **Phân tầng phạm vi thông báo (`scope`):**
   - **Thông báo chung toàn tài khoản (`boarding_house_id = NULL`, `scope = 'global'`):** Lịch hẹn xem phòng mới, duyệt/từ chối bài đăng, thông báo hệ thống từ Admin → luôn hiển thị ở mọi dãy trọ.
   - **Thông báo riêng từng dãy trọ (`boarding_house_id = <id>`, `scope = 'house'`):** Thanh toán hóa đơn VietQR, nhắc hóa đơn quá hạn, nhắc chốt điện nước, nhắc hợp đồng sắp hết hạn → gắn nhãn tên dãy (`house_name`) và có tab chuyển **Dãy hiện tại / Tất cả dãy** + nút chuyển nhanh sang đúng dãy đó.
2. **Đẩy Realtime Web bằng SSE (`GET /api/notifications/stream`):**
   - `realtimeService.js` duy trì map kết nối `Map<userId, Set<Response>>` kèm header `Content-Type: text/event-stream`, `X-Accel-Buffering: no` (và `flush_interval -1` trên Caddy Production) + heartbeat mỗi 25 giây. Khi có sự kiện mới, `emitToUser(userId, 'notification', payload)` đẩy ngay xuống trình duyệt mà không cần F5.
3. **Thông báo thông minh trên Mobile (`NotificationContext.tsx`):**
   - Kết hợp 2 nguồn: Thông báo từ Server (tự đồng bộ định kỳ mỗi 15 giây + khi quay lại app qua `AppState`) và **Nhắc nhở vận hành tự động** (hóa đơn quá hạn, đến ngày chốt điện nước, hợp đồng sắp hết hạn, lịch hẹn ngày mai lúc 22:00).
   - Trạng thái bật/tắt cài đặt thông báo, đã đọc và đã xóa của nhắc nhở tự động được đồng bộ về CSDL ở dãy gốc (`anchorHouseId`) để nhất quán khi chuyển qua lại giữa các dãy trọ.
   - Hạ tầng **Expo Push Notifications** (`pushNotifications.ts` + `pushNotificationService.js` + `user_push_tokens`) đã sẵn sàng gửi push ngoài ứng dụng ngay khi cấu hình khóa Firebase FCM V1.

---

## 11. Luồng Chức Năng 10: Cổng Quản Trị Hệ Thống (Admin Portal)

### File tham gia
- **Web:** `web/src/pages/AdminDashboardPage.tsx`, `web/src/styles/admin.css`, và 10 thành phần trong `web/src/components/admin/`:
  - `AdminOverviewTab.tsx` (Tổng quan + biểu đồ + trạng thái AI realtime)
  - `AdminApprovalsTab.tsx` (Phê duyệt hồ sơ đăng ký mới)
  - `AdminUsersTab.tsx` + `AdminUserDetailModal.tsx` (Quản lý người dùng, khóa/mở khóa, nâng vai trò)
  - `AdminHousesTab.tsx` (Quản lý cơ sở nhà trọ & phòng vật lý)
  - `AdminPostsTab.tsx` + `AdminPostDetailModal.tsx` (Kiểm duyệt bài đăng & AI Moderation)
  - `AdminCatalogTab.tsx` (Quản lý danh mục động Loại phòng & Tiện ích)
  - `AdminSystemTab.tsx` (Phát thông báo hệ thống + Nhật ký Audit Log)
  - `AdminNotificationsTab.tsx` + `AdminNotificationBell.tsx` (Trung tâm thông báo Admin)
  - `AdminShared.tsx` (Chuẩn hóa nhãn/trạng thái dùng chung)
- **Backend:** `backend/src/routes/adminRoutes.js`, `backend/src/controllers/adminController.js`, `backend/src/controllers/adminExtendedController.js`, `backend/src/models/adminSystemModel.js`, `backend/src/models/amenityModel.js`
- **Bảng CSDL:** Toàn bộ bảng nghiệp vụ + `admin_audit_logs`, `room_types`, `amenities`

### Cách thức hoạt động chi tiết
- Toàn bộ route `/api/admin/*` được khóa cứng bằng `router.use(authenticateToken, authorizeRoles('admin'))`; giao diện hỗ trợ đầy đủ cả màn hình máy tính lẫn điện thoại (sidebar tự thu gọn thành drawer trượt ở `<= 960px` trong `AdminDashboardPage.tsx` & `admin.css`).
- **Tổng quan & Biểu đồ (`GET /api/admin/stats`, `GET /api/admin/analytics`):** Thống kê 1-1 nhất quán tổng số bài đăng (`approved + pending/flagged + rejected`), làm tròn phần trăm tổng đúng 100% (thuật toán *Largest Remainder*), và gọi trực tiếp `GET http://ai-service:8000/health` hiển thị trạng thái thực tế của AI OCR v3.3 + Chatbot NLP v2.0 + `RuleEngine-v5.0` (SHA-256 & Perceptual `dHash`).
- **Quản lý Danh mục động (`GET/POST/PUT/DELETE /api/admin/catalog`):**
  - Thêm/sửa/xóa `room_types` và `amenities` trực tiếp trong MySQL (đồng bộ collation `utf8mb4_unicode_ci` an toàn cho MySQL 8 và không bao giờ bị seed mặc định ghi đè lại).
  - Thay đổi trên Admin phản ánh ngay lập tức sang form đăng tin Web, bộ lọc tìm phòng và form thêm/sửa phòng trên Mobile.
- **Nhật ký kiểm toán (`admin_audit_logs`):** Mọi hành động quan trọng của Admin (duyệt/từ chối tài khoản, khóa người dùng, duyệt/từ chối/yêu cầu sửa bài, quét lại AI, sửa danh mục, phát thông báo) đều tự động ghi nhật ký kèm `admin_id`, `action_type`, `target_type`, `target_id` (đối tượng người dùng hiển thị chuẩn `User #<id>`), và thời gian.

---

## 12. Bộ Câu Hỏi Hội Đồng Thường Hỏi & Gợi Ý Trả Lời Ăn Điểm

| # | Câu hỏi Hội đồng hay đặt | Hướng trả lời ngắn gọn, đúng kỹ thuật |
|---|---|---|
| **1** | **Tại sao lại tách riêng 2 bảng `posts` và `rooms` mà không dùng chung 1 bảng?** | Vì nghiệp vụ khác hẳn nhau: `rooms` là phòng vật lý cố định của dãy trọ (gắn hợp đồng, khách thuê, công tơ điện/nước, hóa đơn hàng tháng); còn `posts` là tin rao quảng cáo trên sàn (1 phòng có thể đăng/ẩn/sửa nhiều tin, có điểm rủi ro AI, lượt xem, và cả vai trò `poster` không sở hữu dãy trọ vẫn đăng tin được). Tách 2 bảng giúp không làm bẩn dữ liệu vận hành và không tạo nhà trọ ảo. |
| **2** | **AI Quét công tơ điện hoạt động thế nào? Tại sao dùng mô hình lai thay vì chỉ dùng PaddleOCR?** | Pipeline gồm 3 giai đoạn tự chủ: (1) **YOLOv8n-Region ONNX** tách riêng vùng chỉ số điện và vùng số phòng; (2) **Định tuyến Lai Thích nghi** — công tơ điện tử LCD 7-đoạn đọc bằng **YOLOv8n-Digit 11 lớp** tự huấn luyện (mAP@50 Test = **94,5%**, rất nhanh ~17ms/ảnh, vì PaddleOCR hay nhận nhầm chữ số LCD 7-đoạn), còn công tơ cơ con lăn & số phòng viết tay dùng **OpenCV (Deskew/HSV/CLAHE) + PaddleOCR TextRecognition**; (3) **Hậu xử lý** đối chiếu chỉ số cũ tháng trước + ghép phòng tối ưu bằng thuật toán **Hungarian** để không bị ghép nhầm phòng khi quét 20–30 ảnh cùng lúc. |
| **3** | **Nếu chủ trọ quét ảnh công tơ điện cho dãy trọ tính nước theo m³ thì xử lý thế nào để không sai tiền nước?** | Khi dãy trọ cấu hình `waterUnit = 'm3'`, hệ thống không cho tự gán `newWater = oldWater` (0 m³). Sau khi AI tự điền số điện mới, giao diện tự tô cảnh báo các phòng còn thiếu số nước và chặn lập hóa đơn cho đến khi nhập đủ chỉ số nước mới; đồng thời cả Mobile và Backend đều kiểm tra `new >= old`. Với hóa đơn kỳ đầu, hệ thống lấy chỉ số ban đầu (`initial_electric_meter`, `initial_water_meter`) khai báo lúc tạo phòng thay vì mặc định 0. |
| **4** | **Chatbot AI tự huấn luyện như thế nào? Làm sao tránh trả lời sai câu hỏi ngoài lề?** | Huấn luyện bằng Python (`scikit-learn`) theo quy trình **Leak-Free**: chuẩn hóa tiếng Việt có dấu + không dấu, khử trùng lặp không dấu trước khi chia 80/20 (448/112 trên 560 mẫu), dùng đặc trưng kết hợp **Word + Char-wb TF-IDF** và đánh giá **Repeated 5-Fold CV** chọn thuật toán tối ưu (**Logistic Regression**, CV Macro-F1 = **93,37%**, Holdout Acc = **90,18%**) cho **9 lớp ý định** — trong đó có lớp `out_of_scope` chặn câu hỏi ngoài phạm vi không trả phòng ngẫu nhiên, cộng luật `"tìm mới"` chỉ đặt lại bộ lọc ngữ cảnh. |
| **5** | **Làm sao chống gian lận tin đăng ảo, trùng ảnh (kể cả khi đổi kích thước/nén lại) và phá giá?** | `aiModeratorService.js` (`RuleEngine-v5.0`) chạy độc lập trong Backend chấm điểm rủi ro 0–100: so giá với trung bình thực tế theo quận Đà Nẵng trong DB; kiểm tra **trùng ảnh 2 lớp (`imageHash.js`)** — **Lớp 1 (`SHA-256`)** bắt trùng tuyệt đối/URL cực nhanh qua index `idx_post_images_hash`, **Lớp 2 (`Perceptual dHash 64-bit` bằng `sharp`)** thu về lưới xám `9×8` và so **khoảng cách Hamming `<= 8` bit** (tương đồng `>= 87,5%`) để bắt cả ảnh đã resize, nén lại JPEG/WebP, chỉnh nhẹ sáng hay cắt viền nhẹ (kèm lọc ảnh đơn sắc tránh dương tính giả); cộng RuleEngine bắt từ khóa lừa cọc, spam tần suất 10 phút và trùng nội dung 24 giờ (`Sørensen–Dice`). Tin vượt ngưỡng rủi ro tự động chuyển sang hàng chờ Admin duyệt (Human-in-the-Loop). |
| **6** | **Thanh toán tự động VietQR bảo mật và chống cộng trùng giao dịch bằng cách nào?** | Mỗi dãy trọ có `webhook_secret` riêng (`house_banking_settings`), Endpoint `/api/payments/webhook/:houseId` xác thực token qua HTTP Header trước khi xử lý; mỗi giao dịch ngân hàng lưu mã `casso_id` với ràng buộc **`UNIQUE`** trong `payment_transactions` (Idempotency) nên dù Webhook gửi lặp lại nhiều lần cũng chỉ đánh dấu thanh toán hóa đơn đúng 1 lần. |
| **7** | **Hệ thống bảo vệ dữ liệu đa chủ trọ (Multi-tenant) và khóa tài khoản ra sao?** | Mọi API quản trị/vận hành đều qua `authenticateToken` (kiểm tra JWT + trạng thái `is_locked` thời gian thực trong DB), `authorizeRoles` (chặn `poster` vào API `landlord` và chặn non-admin vào `/admin`), và `ownershipHelper.js` đối chiếu chủ sở hữu `landlord_id` cho từng nhà/phòng/hóa đơn/khách thuê để chặn tuyệt đối lỗi IDOR. |
| **8** | **Hệ thống triển khai Production thực tế như thế nào?** | Triển khai trọn gói bằng **Docker Compose** trên **VPS Ubuntu (Azure, 2 vCPU / 4 GB RAM)** gồm 4 container trong mạng nội bộ riêng (`mysql:8.0`, `ai-service`, `backend`, `caddy`). Chỉ mở cổng `80/443` qua **Caddy Reverse Proxy** tự cấp chứng chỉ HTTPS Let's Encrypt cho `boardinghouse.me` và `api.boardinghouse.me` (đóng hoàn toàn cổng `3306`, `5000`, `8000` ra internet). Ứng dụng Mobile được đóng gói file **Android `.apk`** qua Expo EAS kết nối trực tiếp HTTPS tới server. |
