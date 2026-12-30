export type Tone = 'client' | 'backend' | 'ai' | 'db' | 'success' | 'danger' | 'neutral'

interface DiagramNode {
  badge?: string
  title: string
  detail?: string
  tone: Tone
}

type DiagramStep =
  | { kind: 'node'; node: DiagramNode }
  | { kind: 'row'; nodes: DiagramNode[] }
  | { kind: 'arrow'; label?: string; dashed?: boolean }
  | {
      kind: 'branch'
      question: string
      branches: Array<{
        condition: string
        tone: Tone
        title: string
        detail: string
      }>
    }

export interface FlowDiagramSpec {
  id: string
  number: string
  title: string
  subtitle: string
  steps: DiagramStep[]
  takeaway: string
}

export const ALL_FLOW_DIAGRAMS: FlowDiagramSpec[] = [
  {
    id: 'architecture',
    number: 'Sơ đồ 01',
    title: 'Kiến trúc tổng thể 4 tầng & Production Cloud',
    subtitle: 'Triển khai Docker Compose trên Azure VPS (boardinghouse.me) — tách biệt AI CPU độc lập',
    steps: [
      {
        kind: 'row',
        nodes: [
          { badge: 'WEB', title: 'Website & Admin', detail: 'React 19 · TS · Leaflet', tone: 'client' },
          { badge: 'MOBILE', title: 'App Chủ trọ APK', detail: 'React Native · Expo', tone: 'client' },
          { badge: 'NGÂN HÀNG', title: 'SePay / Casso', detail: 'Webhook giao dịch', tone: 'neutral' },
        ],
      },
      { kind: 'arrow', label: 'HTTPS :443 (Let’s Encrypt tự động · Giới hạn upload 55MB)' },
      {
        kind: 'node',
        node: {
          badge: 'REVERSE PROXY',
          title: 'Caddy Server (Container 1)',
          detail: 'Phục vụ Web tĩnh boardinghouse.me & chuyển tiếp api.boardinghouse.me (flush_interval -1 cho SSE)',
          tone: 'client',
        },
      },
      { kind: 'arrow', label: 'HTTP nội bộ mạng Docker :5000 (đóng cổng ra internet)' },
      {
        kind: 'node',
        node: {
          badge: 'BACKEND',
          title: 'Node.js 20 + Express 5 (Container 2)',
          detail: '13 nhóm REST API · JWT/RBAC/IDOR · RuleEngine-v5.0 (SHA-256 + dHash) · SSE & Expo Push · Trợ lý Chủ trọ',
          tone: 'backend',
        },
      },
      { kind: 'arrow', label: 'Phân tách rõ: CRUD/Kiểm duyệt gọi thẳng DB — Chỉ Chatbot & OCR gọi AI Service' },
      {
        kind: 'row',
        nodes: [
          {
            badge: 'DATABASE :3306',
            title: 'MySQL 8.0 / InnoDB (Container 3)',
            detail: '21 bảng chuẩn hóa · utf8mb4 · ACID · Index SHA-256 & dHash',
            tone: 'db',
          },
          {
            badge: 'AI SERVICE :8000',
            title: 'Python FastAPI CPU (Container 4)',
            detail: 'Chatbot NLP v2.0 (1.67 ms) · Batch Meter OCR v3.3 (1–30 ảnh)',
            tone: 'ai',
          },
        ],
      },
    ],
    takeaway: 'Điểm ăn điểm: AI tắt không làm sập Web/Mobile; không tốn phí API AI thương mại; chỉ mở đúng cổng 80/443 qua Caddy.',
  },
  {
    id: 'auth',
    number: 'Sơ đồ 02',
    title: 'Xác thực, Phê duyệt tài khoản, RBAC & Chống IDOR',
    subtitle: 'Bảo vệ dữ liệu đa chủ trọ (Multi-tenant) từ bước đăng ký đến từng API request',
    steps: [
      {
        kind: 'node',
        node: {
          badge: 'BƯỚC 1',
          title: 'Đăng ký tài khoản (POST /api/auth/register)',
          detail: 'Kiểm tra mật khẩu (≥8 ký tự, chữ+số) · Chặn đăng ký role admin · Băm Bcrypt (cost 10) · Bọc MySQL Transaction',
          tone: 'client',
        },
      },
      {
        kind: 'branch',
        question: 'Phân nhánh theo vai trò đăng ký',
        branches: [
          {
            condition: 'Vai trò Poster',
            tone: 'neutral',
            title: 'Chỉ tạo bản ghi users',
            detail: 'Trạng thái pending · KHÔNG tạo landlords hay cơ sở trọ ảo trong boarding_houses',
          },
          {
            condition: 'Vai trò Landlord',
            tone: 'backend',
            title: 'Tạo users → landlords → boarding_houses',
            detail: 'Ràng buộc UNIQUE(user_id) · Tự tách quận Đà Nẵng · Lỗi bất kỳ bước nào sẽ ROLLBACK',
          },
        ],
      },
      { kind: 'arrow', label: 'Admin duyệt (approved) → Đăng nhập cấp JWT Token (7 ngày)' },
      {
        kind: 'node',
        node: {
          badge: 'MỌI API BẢO VỆ',
          title: '3 Lớp khóa Middleware trên từng Request',
          detail: '1. authenticateToken: Giải mã JWT + truy vấn nóng users.is_locked (khóa → chặn ngay 401 ACCOUNT_LOCKED)\n2. authorizeRoles: Chặn poster gọi API vận hành (403) & chặn non-admin vào /api/admin\n3. ownershipHelper (7 hàm): Đối chiếu chủ sở hữu landlord_id theo req.user.id (chặn IDOR → 403/404)',
          tone: 'danger',
        },
      },
    ],
    takeaway: 'Khắc phục nhược điểm JWT không thu hồi được: luôn kiểm tra nóng is_locked trong MySQL ở mỗi request.',
  },
  {
    id: 'booking',
    number: 'Sơ đồ 03',
    title: 'Tìm phòng, Đặt lịch xem phòng & Thông báo Realtime',
    subtitle: 'Kết nối liền mạch từ khách tìm phòng (không cần đăng nhập) đến chủ trọ trên Web & Mobile',
    steps: [
      {
        kind: 'node',
        node: {
          badge: 'KHÁCH TÌM PHÒNG',
          title: 'Tìm kiếm · Lọc đa tiêu chí · Bản đồ Leaflet · So sánh 3 phòng',
          detail: 'GET /api/posts luôn ép lọc cứng status=active & ai_review_status=approved (chặn lọt bài chờ duyệt)',
          tone: 'client',
        },
      },
      { kind: 'arrow', label: 'Khách chọn ngày, khung giờ & gửi POST /api/appointments (không cần login)' },
      {
        kind: 'node',
        node: {
          badge: 'BACKEND + MYSQL',
          title: 'Lưu lịch hẹn (pending) & Lưu thông báo bền vững',
          detail: 'Tra chủ bài đăng → INSERT viewing_requests → INSERT notifications (boarding_house_id = NULL, phạm vi toàn tài khoản)',
          tone: 'db',
        },
      },
      {
        kind: 'branch',
        question: 'Đẩy thông báo đa kênh song song ngay lập tức',
        branches: [
          {
            condition: 'Kênh Web (SSE)',
            tone: 'backend',
            title: 'GET /api/notifications/stream',
            detail: '1 kết nối dài hạn (: ping 25s) thay vì 360–720 lần polling/giờ · Chuông nhảy số tức thì',
          },
          {
            condition: 'Kênh Mobile',
            tone: 'ai',
            title: 'Expo Push + Đồng bộ App',
            detail: 'Gửi Expo Push (timeout 5s) + đồng bộ định kỳ 15s & khi quay lại app',
          },
        ],
      },
      { kind: 'arrow', label: 'Chủ trọ xác nhận / hoàn thành / hủy (PATCH /api/appointments/:id/status)' },
      {
        kind: 'node',
        node: {
          badge: 'VÒNG ĐỜI LỊCH HẸN',
          title: 'pending  →  confirmed  →  completed  (hoặc cancelled)',
          detail: 'Mọi cập nhật đều qua checkAppointmentOwnership chống sửa lịch của chủ trọ khác',
          tone: 'success',
        },
      },
    ],
    takeaway: 'Luôn lưu notifications vào MySQL TRƯỚC khi bắn SSE/Push → kể cả chủ trọ ngoại tuyến, mở lại vẫn không mất thông báo.',
  },
  {
    id: 'moderation',
    number: 'Sơ đồ 04',
    title: 'Kiểm duyệt bài đăng tự động (RuleEngine-v5.0)',
    subtitle: 'Chạy 100% trong Backend (1,35–32,11 ms) — Trùng ảnh 2 lớp SHA-256 + Perceptual dHash',
    steps: [
      {
        kind: 'node',
        node: {
          badge: 'ĐẦU VÀO',
          title: 'Tạo bài / Sửa bài / Quét lại AI',
          detail: 'Nén ảnh trên trình duyệt (imageCompressor.ts) · Ghim tọa độ Leaflet · Xác định user_id gốc',
          tone: 'client',
        },
      },
      { kind: 'arrow', label: 'Nhóm 1 — Kiểm tra trùng lặp hình ảnh 2 lớp (imageHash.js)' },
      {
        kind: 'branch',
        question: 'Kiểm tra ảnh so với các tài khoản khác trong post_images',
        branches: [
          {
            condition: 'Lớp 1: Exact Match',
            tone: 'backend',
            title: 'SHA-256 + Index (idx_post_images_hash)',
            detail: 'Băm nhị phân Base64 hoặc URL chuẩn hóa (< 1 ms). Khớp → +40 điểm ngay.',
          },
          {
            condition: 'Lớp 2 (nếu Lớp 1 không trùng)',
            tone: 'ai',
            title: 'Perceptual dHash 64-bit (sharp)',
            detail: 'Lưới xám 9×8 · Lọc ảnh đơn sắc (< 4) · Hamming ≤ 8 (≥ 87,5%) → bắt ảnh resize/nén lại (+40 điểm).',
          },
        ],
      },
      { kind: 'arrow', label: 'Cộng dồn tiếp 5 nhóm luật còn lại (tối đa 100 điểm)' },
      {
        kind: 'node',
        node: {
          badge: 'NHÓM 2 → 6',
          title: '5 Nhóm luật ngữ cảnh & ngôn ngữ tiếng Việt',
          detail: '• Trùng địa chỉ khác tài khoản (+30)   • Phá giá <50% TB quận (+35) / >3.5× (+15)\n• Spam ≥3 bài/10p (+35) & Trùng >85% 24h Sørensen–Dice (+35)\n• Chất lượng: mô tả <25 ký tự, IN HOA ≥75%, thiếu ảnh, diện tích vô lý (+15–20)\n• 5 Regex không dấu (lừa cọc ck/stk, STK ngân hàng, tuyển CTV, link lạ) (+30–40)',
          tone: 'backend',
        },
      },
      {
        kind: 'branch',
        question: 'Định tuyến Human-in-the-Loop (Không bao giờ tự xóa bài)',
        branches: [
          {
            condition: 'Điểm < 30 & 0 cờ',
            tone: 'success',
            title: 'Tự động duyệt (active)',
            detail: 'Hiển thị công khai ngay lập tức lên sàn tìm phòng',
          },
          {
            condition: 'Điểm ≥ 30 hoặc ≥ 1 cờ',
            tone: 'ai',
            title: 'Chờ duyệt (pending)',
            detail: 'Đưa vào hàng chờ Admin kèm danh sách cờ cảnh báo rõ ràng',
          },
          {
            condition: 'Điểm ≥ 70 & ≥ 2 cờ',
            tone: 'danger',
            title: 'Rủi ro cao (needs_review)',
            detail: 'Gắn cảnh báo ưu tiên cho Admin xem xét (ghi admin_audit_logs)',
          },
        ],
      },
    ],
    takeaway: 'Kiến trúc 2 tầng SHA-256 → dHash vừa tận dụng B-Tree Index cho trùng tuyệt đối, vừa chống lách bằng nén/resize ảnh, lại độc lập 100% với AI Service.',
  },
  {
    id: 'chatbot',
    number: 'Sơ đồ 05',
    title: 'Chatbot Tìm phòng Tiếng Việt (SelfTrained-NLP-v2.0)',
    subtitle: '560 mẫu sạch · 9 ý định · Quy trình Leak-Free (93,37% CV Macro-F1 · 1,67 ms CPU)',
    steps: [
      {
        kind: 'node',
        node: {
          badge: 'NGƯỜI DÙNG',
          title: 'Nhập câu hỏi tiếng Việt tự nhiên (có dấu hoặc thiếu dấu)',
          detail: 'VD: "tim phong 2tr5 gan bach khoa co dieu hoa" hoặc "tìm mới" hoặc "thời tiết hôm nay?"',
          tone: 'client',
        },
      },
      { kind: 'arrow', label: 'Backend (chatbotController.js) trích xuất thực thể & gộp ngữ cảnh đa lượt' },
      {
        kind: 'node',
        node: {
          badge: 'BACKEND + AI SERVICE',
          title: 'Phân loại 9 ý định & Xếp hạng phòng (Timeout 3s–6s)',
          detail: 'Song song có dấu + không dấu → FeatureUnion (Word 1–2 + Char-wb 2–5 TF-IDF) → Logistic Regression (9 ý định) + Cosine Similarity xếp hạng Top 5 phòng',
          tone: 'ai',
        },
      },
      {
        kind: 'branch',
        question: 'Định tuyến phản hồi an toàn (ngưỡng tự tin ≥ 0.45)',
        branches: [
          {
            condition: 'Lệnh "tìm mới"',
            tone: 'neutral',
            title: 'Reset bộ lọc (context = {})',
            detail: 'Đặt lại ngữ cảnh sạch, KHÔNG xả danh sách phòng chung',
          },
          {
            condition: 'out_of_scope',
            tone: 'danger',
            title: 'Từ chối lịch sự câu ngoài lề',
            detail: 'F1 = 91,67% · Chặn tuyệt đối việc trả phòng ngẫu nhiên',
          },
          {
            condition: 'search_room / FAQ / Fallback',
            tone: 'success',
            title: 'Lọc cứng MySQL + Xếp hạng Cosine',
            detail: 'Trả lời trực tiếp hoặc hiện tối đa 5 thẻ phòng thật + link lọc; AI tắt tự fallback từ khóa',
          },
        ],
      },
    ],
    takeaway: 'Tuyển chọn Logistic Regression dựa hoàn toàn trên CV 5×5 của 448 mẫu Train (không nhìn 112 mẫu Holdout) để đảm bảo chuẩn khoa học Leak-Free.',
  },
  {
    id: 'ocr',
    number: 'Sơ đồ 06',
    title: 'Quét ảnh công tơ điện hàng loạt 3 giai đoạn (Adaptive Hybrid v3.3)',
    subtitle: 'Xử lý 1–30 ảnh/lần trên CPU (~493,6 ms/ảnh đa luồng · 20/20 độ phủ · nhanh gấp >11×)',
    steps: [
      {
        kind: 'node',
        node: {
          badge: 'MOBILE',
          title: 'Chọn 1–30 ảnh công tơ → Tự resize 1280px (JPEG 0.72)',
          detail: 'Giảm dung lượng 4–5×, giải phóng bitmap tránh tràn RAM → Gửi kèm danh sách phòng & oldElectric',
          tone: 'client',
        },
      },
      { kind: 'arrow', label: 'POST /api/ai/batch-read-meters (ThreadPoolExecutor 2–4 luồng)' },
      {
        kind: 'node',
        node: {
          badge: 'STAGE 1',
          title: 'YOLOv8n-Region ONNX (640×640 · 2 lớp · mAP@0.5 = 97,92%)',
          detail: 'Khoanh độc lập meter_reading & room_label · Ảnh tối tự chạy CLAHE (CIE LAB) fallback conf=0.15',
          tone: 'ai',
        },
      },
      { kind: 'arrow', label: 'STAGE 2a (OpenCV): Deskew (HoughLinesP) → Cắt ô đỏ thập phân (HSV) → Phân loại công tơ' },
      {
        kind: 'branch',
        question: 'STAGE 2b — Định tuyến Lai Thích Nghi (classify_meter_type)',
        branches: [
          {
            condition: 'LCD 7-đoạn (nền sáng ≥ 95)',
            tone: 'backend',
            title: 'YOLOv8n-Digit 11 lớp (0–9, ".")',
            detail: 'ONNX CPU 92,96% mAP (~39,6 ms) · Lọc x-overlap >55% · Kiểm tra x-gap · Lưu Top-2 sửa 1↔7, 5↔6, 8↔9',
          },
          {
            condition: 'Công tơ Cơ (có ô đỏ / tối < 95)',
            tone: 'ai',
            title: 'PaddleOCR TextRecognition (rec-only)',
            detail: 'Invert + CLAHE + Multi-Variant Voting + Early-Stop (≥0,92) giảm 15× thời gian + YOLO phụ trợ',
          },
        ],
      },
      { kind: 'arrow', label: 'STAGE 3 (postprocess.py) — Ghép phòng toàn cục & Bầu chọn chỉ số' },
      {
        kind: 'node',
        node: {
          badge: 'STAGE 3 + XÁC NHẬN',
          title: 'Thuật toán Hungarian + Đối chiếu oldElectric + Quay vòng 999xx→000xx',
          detail: 'Gán tối ưu 1-1 ảnh↔phòng (giữ tiền tố B201, Levenshtein ≤1) · Trả ảnh crop phòng & số điện để chủ trọ XÁC NHẬN bằng mắt trước khi tạo hóa đơn',
          tone: 'success',
        },
      },
    ],
    takeaway: 'Luôn trả ảnh crop để chủ trọ xác nhận (Human-in-the-Loop) — AI không bao giờ tự ý xuất hóa đơn sai tiền cho khách.',
  },
  {
    id: 'billing',
    number: 'Sơ đồ 07',
    title: 'Quản lý Đa dãy trọ, Phòng vật lý & Lập hóa đơn an toàn',
    subtitle: 'Kế thừa chỉ số công tơ ban đầu + Chặn quên nhập nước theo m³ sau khi quét điện AI',
    steps: [
      {
        kind: 'node',
        node: {
          badge: 'ĐA DÃY TRỌ',
          title: 'Chọn dãy trọ đang làm việc (activeHouseId)',
          detail: '≥2 dãy hiện màn hình chọn dãy khi đăng nhập · Chuyển nhanh/thêm dãy ở Cài đặt · Chặn xóa dãy duy nhất hoặc đang có khách',
          tone: 'client',
        },
      },
      { kind: 'arrow', label: 'Cấu hình đơn giá dãy (house_utility_settings) & tạo phòng (rooms)' },
      {
        kind: 'node',
        node: {
          badge: 'PHÒNG & HỢP ĐỒNG',
          title: 'Khai báo chỉ số điện/nước ban đầu & Hợp đồng thuê',
          detail: 'Lưu initial_electric_meter, initial_water_meter · Tạo hợp đồng tự chuyển phòng available → rented; trả phòng → available',
          tone: 'backend',
        },
      },
      { kind: 'arrow', label: 'Cuối tháng chốt hóa đơn: Lấy chỉ số cũ (hóa đơn trước HOẶC chỉ số ban đầu kỳ 1)' },
      {
        kind: 'branch',
        question: 'Kiểm soát chỉ số nước sau khi quét AI công tơ điện',
        branches: [
          {
            condition: 'Tính nước theo người (person)',
            tone: 'success',
            title: 'Tự nhân theo (1 + số người ở ghép)',
            detail: 'Sau khi AI điền số điện có thể xác nhận lập hóa đơn ngay',
          },
          {
            condition: 'Tính nước theo khối (m³)',
            tone: 'danger',
            title: 'Bắt buộc nhập chỉ số nước mới',
            detail: 'Tô cảnh báo các phòng thiếu nước · Chặn tạo hóa đơn 0 m³ · Khóa new ≥ old ở cả Mobile & Backend',
          },
        ],
      },
      { kind: 'arrow', label: 'Tự tính tiền phòng + điện + nước + internet + rác → Lưu utility_bills (unpaid)' },
      {
        kind: 'node',
        node: {
          badge: 'HOÀN TẤT',
          title: 'Xuất phiếu thu hình ảnh kèm VietQR & Gửi Zalo',
          detail: 'Không cho ghi đè hóa đơn đã thanh toán (paid) để bảo vệ lịch sử tài chính',
          tone: 'db',
        },
      },
    ],
    takeaway: 'Giải quyết triệt để 2 lỗi thực tế: hóa đơn kỳ đầu không còn bắt đầu từ 0 và không thể vô tình xuất hóa đơn 0 m³ nước.',
  },
  {
    id: 'vietqr',
    number: 'Sơ đồ 08',
    title: 'Thanh toán VietQR & Đối soát Tự động Webhook',
    subtitle: 'Chuẩn hóa đồng thời SePay, Casso V1 & Casso V2 — Chống cộng trùng giao dịch (Idempotency)',
    steps: [
      {
        kind: 'node',
        node: {
          badge: 'CẤU HÌNH',
          title: 'Chủ trọ cấu hình ngân hàng riêng từng dãy (house_banking_settings)',
          detail: 'Mã BIN, số tài khoản, tên chủ TK & webhook_secret · Chưa cấu hình → KHÔNG sinh QR mẫu tránh chuyển nhầm',
          tone: 'client',
        },
      },
      { kind: 'arrow', label: 'GET /api/payments/qr/:billId → Sinh mã hóa đơn duy nhất (VD: HD101T12B15) + ảnh VietQR' },
      {
        kind: 'node',
        node: {
          badge: 'KHÁCH CHUYỂN KHOẢN',
          title: 'Khách quét mã VietQR → SePay/Casso gọi POST /api/payments/webhook/:houseId',
          detail: 'Điền sẵn số tiền & nội dung chuyển khoản chứa mã hóa đơn',
          tone: 'ai',
        },
      },
      { kind: 'arrow', label: '4 Bước kiểm tra bảo mật & đối soát tại paymentController.js' },
      {
        kind: 'node',
        node: {
          badge: 'BẢO MẬT & IDEMPOTENCY',
          title: '1. Kiểm tra webhook_secret (sai → 401)  →  2. Chuẩn hóa SePay/Casso (bỏ tiền ra)\n3. Lưu payment_transactions khóa UNIQUE(casso_id) (chống bắn lặp webhook)\n4. Khớp mã hóa đơn & số tiền → Cập nhật utility_bills = paid + INSERT payments',
          detail: 'Đồng thời bắn thông báo (type = payment) → Màn hình QR trên Mobile (polling 5s) tự đóng và báo "Đã nhận thanh toán"',
          tone: 'success',
        },
      },
    ],
    takeaway: 'Cần nói trung thực trước Hội đồng: MVP đã hoàn thiện VietQR, phiếu thu, xác nhận tay và khung Webhook (test pass 4/4), sẵn sàng gắn tài khoản ngân hàng thương mại thật.',
  },
  {
    id: 'landlord-ai',
    number: 'Sơ đồ 09',
    title: 'Trợ lý AI Chủ trọ trên Mobile (Landlord Assistant)',
    subtitle: 'Hỏi đáp số liệu vận hành theo thời gian thực — 0% ảo giác số liệu',
    steps: [
      {
        kind: 'node',
        node: {
          badge: 'MOBILE APP',
          title: 'Chủ trọ hỏi bằng tiếng Việt (VD: "Tháng này phòng nào chưa đóng tiền?")',
          detail: 'Gửi POST /api/landlord-ai/ask kèm JWT + boardingHouseId của dãy đang mở + prevContext',
          tone: 'client',
        },
      },
      { kind: 'arrow', label: 'landlordAiController.js (Chạy ngay trong Backend — không gọi AI Service)' },
      {
        kind: 'node',
        node: {
          badge: 'TÁCH THỰC THỂ',
          title: 'Bỏ dấu tiếng Việt & Trích xuất ngữ cảnh hỏi đáp',
          detail: 'Thời gian (tháng này, tháng trước, hôm nay, ngày mai, DD/MM) · Số phòng (P101) · Tầng · Tên/SĐT khách thuê',
          tone: 'backend',
        },
      },
      { kind: 'arrow', label: 'Truy vấn SQL cô lập tuyệt đối theo req.user.id & boardingHouseId' },
      {
        kind: 'node',
        node: {
          badge: 'TRẢ LỜI CHÍNH XÁC 100%',
          title: 'Tách bạch rõ 3 chỉ số kế toán & Trạng thái vận hành',
          detail: 'Tổng giá trị hóa đơn đã lập · Doanh thu thực thu (paid) · Công nợ chưa đóng (unpaid) · Phòng trống & Lịch hẹn sắp tới',
          tone: 'success',
        },
      },
    ],
    takeaway: 'Khác với Chatbot tìm phòng công khai trên Web, Trợ lý Chủ trọ dùng SQL trực tiếp cô lập theo dãy trọ đang chọn nên số tiền không bao giờ sai lệch.',
  },
  {
    id: 'admin',
    number: 'Sơ đồ 10',
    title: 'Cổng Quản trị Hệ thống (Admin Portal — 8 Phân hệ)',
    subtitle: 'Kiểm soát toàn bộ tài khoản, bài đăng nghi vấn, danh mục động & nhật ký kiểm toán',
    steps: [
      {
        kind: 'node',
        node: {
          badge: 'BẢO VỆ TUYỆT ĐỐI',
          title: 'Khóa cứng /api/admin/* bằng authenticateToken + authorizeRoles("admin")',
          detail: 'Giao diện hỗ trợ cả máy tính lẫn điện thoại (sidebar thu gọn thành drawer trượt ở ≤ 960px)',
          tone: 'danger',
        },
      },
      {
        kind: 'row',
        nodes: [
          { badge: 'TỔNG QUAN', title: 'KPI & Biểu đồ', detail: 'Tỷ lệ duyệt tròn 100% · Trạng thái AI /health', tone: 'client' },
          { badge: 'TÀI KHOẢN', title: 'Duyệt & Khóa nóng', detail: 'Duyệt hồ sơ mới · Khóa thu hồi phiên ngay', tone: 'backend' },
          { badge: 'BÀI ĐĂNG', title: 'Kiểm duyệt AI', detail: 'Xem điểm rủi ro, cờ & trùng ảnh SHA-256/dHash', tone: 'ai' },
        ],
      },
      { kind: 'arrow', label: 'Mọi thao tác quản trị đồng bộ tức thì sang Web/Mobile & ghi nhật ký' },
      {
        kind: 'row',
        nodes: [
          { badge: 'DANH MỤC ĐỘNG', title: 'room_types & amenities', detail: 'Sửa trực tiếp MySQL (không bị seed ghi đè, chống cache)', tone: 'db' },
          { badge: 'KIỂM TOÁN', title: 'admin_audit_logs', detail: 'Ghi đủ admin_id, action, User #<id>, thời gian (không lưu mật khẩu/OTP)', tone: 'success' },
        ],
      },
    ],
    takeaway: 'Đảm bảo tính minh bạch và truy vết: mọi quyết định duyệt/từ chối/khóa tài khoản hay sửa danh mục của Admin đều có nhật ký kiểm toán đầy đủ.',
  },
]

const TONE_CLASS: Record<Tone, string> = {
  client: 'dd-tone-client',
  backend: 'dd-tone-backend',
  ai: 'dd-tone-ai',
  db: 'dd-tone-db',
  success: 'dd-tone-success',
  danger: 'dd-tone-danger',
  neutral: 'dd-tone-neutral',
}

export function FlowDiagramCard({ spec }: { spec: FlowDiagramSpec }) {
  return (
    <section id={`diagram-${spec.id}`} className="dd-fcard">
      <div className="dd-fcard-head">
        <span className="dd-fcard-num">{spec.number}</span>
        <div>
          <h3 className="dd-fcard-title">{spec.title}</h3>
          <p className="dd-fcard-sub">{spec.subtitle}</p>
        </div>
      </div>

      <div className="dd-fcard-body">
        {spec.steps.map((step, idx) => {
          if (step.kind === 'node') {
            return (
              <div key={idx} className={`dd-fnode ${TONE_CLASS[step.node.tone]}`}>
                {step.node.badge && <div className="dd-fnode-badge">{step.node.badge}</div>}
                <div className="dd-fnode-title">{step.node.title}</div>
                {step.node.detail && <div className="dd-fnode-detail">{step.node.detail}</div>}
              </div>
            )
          }

          if (step.kind === 'row') {
            return (
              <div
                key={idx}
                className={`dd-frow ${step.nodes.length === 2 ? 'dd-frow--2' : 'dd-frow--3'}`}
              >
                {step.nodes.map((n, nIdx) => (
                  <div key={nIdx} className={`dd-fnode dd-fnode--compact ${TONE_CLASS[n.tone]}`}>
                    {n.badge && <div className="dd-fnode-badge">{n.badge}</div>}
                    <div className="dd-fnode-title">{n.title}</div>
                    {n.detail && <div className="dd-fnode-detail">{n.detail}</div>}
                  </div>
                ))}
              </div>
            )
          }

          if (step.kind === 'arrow') {
            return (
              <div key={idx} className="dd-farrow">
                <div className="dd-farrow-line" />
                {step.label && <span className="dd-farrow-label">{step.label}</span>}
                <span className="dd-farrow-head">▼</span>
              </div>
            )
          }

          return (
            <div key={idx} className="dd-fbranch">
              <div className="dd-fbranch-q">◆ {step.question}</div>
              <div
                className={`dd-fbranch-grid ${
                  step.branches.length === 3 ? 'dd-fbranch-grid--3' : 'dd-fbranch-grid--2'
                }`}
              >
                {step.branches.map((br, bIdx) => (
                  <div key={bIdx} className={`dd-fnode dd-fnode--compact ${TONE_CLASS[br.tone]}`}>
                    <div className="dd-fnode-badge">{br.condition}</div>
                    <div className="dd-fnode-title">{br.title}</div>
                    <div className="dd-fnode-detail">{br.detail}</div>
                  </div>
                ))}
              </div>
            </div>
          )
        })}
      </div>

      <div className="dd-fcard-takeaway">
        <strong>Chốt ý bảo vệ:</strong> {spec.takeaway}
      </div>
    </section>
  )
}

export function getEmbeddedDiagramForMermaid(code: string): FlowDiagramSpec | null {
  if (code.includes('Caddy Reverse Proxy') || code.includes('SePay / Casso Webhook')) {
    return ALL_FLOW_DIAGRAMS.find((d) => d.id === 'architecture') || null
  }
  if (code.includes('YOLOv8n-Region ONNX') || code.includes('GIAI ĐOẠN 1')) {
    return ALL_FLOW_DIAGRAMS.find((d) => d.id === 'ocr') || null
  }
  if (code.includes('BE_IN') || code.includes('Fallback lọc theo luật từ khóa')) {
    return {
      id: 'ai-ecosystem',
      number: 'Sơ đồ AI',
      title: 'Phối hợp 4 mô-đun AI & Cơ chế chịu lỗi (Fallback)',
      subtitle: 'RuleEngine & Trợ lý Chủ trọ chạy thẳng trong Backend — AI Service tắt không làm sập hệ thống',
      steps: [
        {
          kind: 'row',
          nodes: [
            { badge: 'WEB', title: 'Website (React 19)', detail: 'POST /posts · /chatbot/message', tone: 'client' },
            { badge: 'MOBILE', title: 'Mobile APK (Expo)', detail: 'POST /batch-scan-meters · /landlord-ai', tone: 'client' },
          ],
        },
        { kind: 'arrow', label: 'Đi qua Backend API (Node.js / Express 5)' },
        {
          kind: 'row',
          nodes: [
            { badge: 'TRONG BACKEND', title: 'RuleEngine-v5.0', detail: '6 luật + SHA-256 & dHash · 0 phụ thuộc AI Service', tone: 'backend' },
            { badge: 'TRONG BACKEND', title: 'Landlord Assistant', detail: 'SQL cô lập theo JWT & boardingHouseId', tone: 'backend' },
          ],
        },
        { kind: 'arrow', label: 'Chỉ 2 tác vụ nặng gọi HTTP nội bộ :8000 sang Python FastAPI (CPU)' },
        {
          kind: 'branch',
          question: 'Chế độ hoạt động & dự phòng khi AI Service ngoại tuyến / quá thời gian',
          branches: [
            {
              condition: 'Chatbot (Timeout 6s)',
              tone: 'ai',
              title: 'NLP v2.0 (intent_model.joblib)',
              detail: 'Nếu offline / conf < 0.45 → Tự chuyển sang Fallback lọc từ khóa, web chạy bình thường',
            },
            {
              condition: 'Quét công tơ (Timeout 120s)',
              tone: 'success',
              title: 'Meter OCR v3.3 (YOLOv8n + PaddleOCR)',
              detail: 'Nếu offline → Trả aiOffline=true để chủ trọ nhập tay an toàn',
            },
          ],
        },
      ],
      takeaway: 'Tách biệt rõ tính toán ML/CV sang Python, giữ toàn bộ CRUD và kiểm duyệt ổn định trong Node.js.',
    }
  }
  return null
}
