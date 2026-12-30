const { getPool } = require('../config/database');
const { ensureAdminSystemTables, logAdminAction } = require('../models/adminSystemModel');
const { createNotification, getLandlordUserIdByPostId } = require('../models/notificationModel');
const { emitToUser } = require('../services/realtimeService');
const {
  DHASH_MAX_HAMMING_DISTANCE,
  computeImageHash,
  computePerceptualHash,
  findPerceptualMatches,
} = require('../utils/imageHash');
const { ensureLandlordRecord } = require('../utils/userResolver');

const AI_SERVICE_URL = (process.env.AI_SERVICE_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '');

async function probeLocalAiServiceHealth() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch(`${AI_SERVICE_URL}/health`, { signal: controller.signal });
    if (!res.ok) return { online: false, meterOcr: null };
    const data = await res.json();
    return {
      online: Boolean(data?.status === 'ok'),
      meterOcr: data?.meter_ocr || null,
    };
  } catch {
    return { online: false, meterOcr: null };
  } finally {
    clearTimeout(timer);
  }
}

function getAdminActor(req) {
  return {
    adminId: req.user?.id || null,
    adminName: req.user?.fullName || req.user?.email || 'Admin',
  };
}

/**
 * 4.1. Thống kê biểu đồ chuyên sâu cho Dashboard Admin
 */
async function getAdminAnalytics(req, res) {
  try {
    await ensureAdminSystemTables();
    const pool = await getPool();

    // 1. Bài đăng theo 6 tháng gần nhất
    const [postsMonthlyRows] = await pool.query(`
      SELECT DATE_FORMAT(created_at, '%Y-%m') AS ym, COUNT(*) AS total
      FROM posts
      WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL 6 MONTH)
      GROUP BY ym
      ORDER BY ym ASC
    `);

    // 2. Người dùng đăng ký theo 6 tháng gần nhất
    const [usersMonthlyRows] = await pool.query(`
      SELECT DATE_FORMAT(created_at, '%Y-%m') AS ym, COUNT(*) AS total
      FROM users
      WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL 6 MONTH)
      GROUP BY ym
      ORDER BY ym ASC
    `);

    // Build 6-month continuous series
    const now = new Date();
    const monthKeys = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      monthKeys.push({ ym, label: `T${d.getMonth() + 1}/${String(d.getFullYear()).slice(-2)}` });
    }
    const postMap = new Map(postsMonthlyRows.map((r) => [r.ym, Number(r.total) || 0]));
    const userMap = new Map(usersMonthlyRows.map((r) => [r.ym, Number(r.total) || 0]));
    const postsByMonth = monthKeys.map((m) => ({ ...m, count: postMap.get(m.ym) || 0 }));
    const usersByMonth = monthKeys.map((m) => ({ ...m, count: userMap.get(m.ym) || 0 }));

    // 3. Số lượng phòng trọ / bài đăng theo 7 Quận/Huyện TP. Đà Nẵng
    const DA_NANG_DISTRICTS = [
      { label: 'Quận Hải Châu', keywords: ['hai chau'] },
      { label: 'Quận Thanh Khê', keywords: ['thanh khe'] },
      { label: 'Quận Liên Chiểu', keywords: ['lien chieu'] },
      { label: 'Quận Sơn Trà', keywords: ['son tra'] },
      { label: 'Quận Ngũ Hành Sơn', keywords: ['ngu hanh son'] },
      { label: 'Quận Cẩm Lệ', keywords: ['cam le'] },
      { label: 'Huyện Hòa Vang', keywords: ['hoa vang'] },
    ];
    const normalizeText = (s) =>
      String(s || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .replace(/Đ/g, 'D')
        .toLowerCase();

    const [postLocRows] = await pool.query('SELECT district, address FROM posts');
    const districtCounts = new Map(DA_NANG_DISTRICTS.map((d) => [d.label, 0]));
    let otherDistrictCount = 0;

    for (const row of postLocRows) {
      const text = `${normalizeText(row.district)} ${normalizeText(row.address)}`;
      const matched = DA_NANG_DISTRICTS.find((d) => d.keywords.some((kw) => text.includes(kw)));
      if (matched) {
        districtCounts.set(matched.label, (districtCounts.get(matched.label) || 0) + 1);
      } else {
        otherDistrictCount += 1;
      }
    }

    const roomsByDistrict = Array.from(districtCounts.entries())
      .map(([district, count]) => ({ district, count }))
      .sort((a, b) => b.count - a.count);

    if (otherDistrictCount > 0) {
      roomsByDistrict.push({ district: 'Khu vực khác', count: otherDistrictCount });
    }

    // 4. Phân bố giá thuê phòng
    const [priceDistRows] = await pool.query(`
      SELECT
        SUM(CASE WHEN price < 2000000 THEN 1 ELSE 0 END) AS under_2m,
        SUM(CASE WHEN price >= 2000000 AND price < 3000000 THEN 1 ELSE 0 END) AS from_2m_3m,
        SUM(CASE WHEN price >= 3000000 AND price < 5000000 THEN 1 ELSE 0 END) AS from_3m_5m,
        SUM(CASE WHEN price >= 5000000 THEN 1 ELSE 0 END) AS over_5m
      FROM posts
    `);
    const pd = priceDistRows[0] || {};
    const priceDistribution = [
      { label: 'Dưới 2 triệu', count: Number(pd.under_2m) || 0 },
      { label: '2 – 3 triệu', count: Number(pd.from_2m_3m) || 0 },
      { label: '3 – 5 triệu', count: Number(pd.from_3m_5m) || 0 },
      { label: 'Trên 5 triệu', count: Number(pd.over_5m) || 0 },
    ];

    // 5. Tỷ lệ trạng thái kiểm duyệt bài đăng (các nhóm loại trừ lẫn nhau, không đếm trùng)
    const [statusRows] = await pool.query(`
      SELECT
        SUM(CASE WHEN status IN ('active', 'available') AND (ai_review_status IS NULL OR ai_review_status != 'pending_review') THEN 1 ELSE 0 END) AS approved,
        SUM(CASE WHEN status = 'pending' AND (ai_review_status IS NULL OR ai_review_status != 'pending_review') THEN 1 ELSE 0 END) AS pending,
        SUM(CASE WHEN status IN ('needs_review', 'needs_revision') OR (status NOT IN ('rejected', 'hidden', 'expired', 'rented') AND ai_review_status = 'pending_review') THEN 1 ELSE 0 END) AS needs_review,
        SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END) AS rejected,
        SUM(CASE WHEN status = 'hidden' THEN 1 ELSE 0 END) AS hidden,
        SUM(CASE WHEN status = 'expired' THEN 1 ELSE 0 END) AS expired,
        SUM(CASE WHEN status = 'rented' THEN 1 ELSE 0 END) AS rented
      FROM posts
    `);

    const aiHealth = await probeLocalAiServiceHealth();
    const liveMeterOcrModel =
      aiHealth.meterOcr?.model_version ||
      'YOLOv8n-Region + Adaptive Hybrid v3.3 (YOLOv8n-Digit 11 lớp / PaddleOCR TextRecognition)';

    return res.status(200).json({
      postsByMonth,
      usersByMonth,
      roomsByDistrict,
      priceDistribution,
      postStatusBreakdown: statusRows[0] || {},
      aiModelInfo: {
        version: 'RuleEngine-v5.0',
        moderationMode: 'Bộ luật đa tầng (DB Heuristic + Regex + SHA-256 & Perceptual dHash)',
        chatbotModel: 'SelfTrained-NLP-v2.0 (Logistic Regression · Word+Char TF-IDF · 9 ý định)',
        meterOcrModel: liveMeterOcrModel,
        aiServiceOnline: aiHealth.online,
        meterOcrStatus: aiHealth.meterOcr,
        checks: [
          'Kiểm tra trùng lặp ảnh 2 lớp: tuyệt đối (SHA-256 + URL) và thị giác (Perceptual dHash 64-bit, Hamming ≤ 8)',
          'Phân tích giá thuê bất thường so với mặt bằng quận/huyện Đà Nẵng',
          'Phát hiện trùng địa chỉ giữa các tài khoản khác nhau',
          'Chống spam tần suất (10 phút) & trùng nội dung > 85% trong 24 giờ (Sørensen–Dice)',
          'Kiểm tra chất lượng & độ đầy đủ thông tin bài đăng (mô tả, IN HOA, diện tích, ảnh)',
          'Bộ luật Regex tiếng Việt không dấu 4 nhóm (lừa cọc/CK, STK, spam CTV, link lạ)',
        ],
      },
    });
  } catch (error) {
    console.error('Error fetching admin analytics:', error);
    return res.status(500).json({ message: 'Không thể tải dữ liệu biểu đồ phân tích', error: error.message });
  }
}

/**
 * 4.2. Xem chi tiết người dùng + lịch sử đăng bài & hoạt động
 */
async function getUserDetailAdmin(req, res) {
  try {
    await ensureAdminSystemTables();
    const pool = await getPool();
    const userId = Number(req.params.id);

    const [users] = await pool.query(
      `SELECT u.id, u.full_name, u.email, u.phone, u.role, u.approval_status, u.approved_at,
              u.rejection_reason, u.is_locked, u.avatar, u.created_at
       FROM users u WHERE u.id = ? LIMIT 1`,
      [userId]
    );
    if (users.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy người dùng' });
    }

    const [houses] = await pool.query(
      `SELECT bh.id, bh.name, bh.address, bh.district, bh.city,
              (SELECT COUNT(*) FROM rooms r WHERE r.boarding_house_id = bh.id) AS rooms_count
       FROM boarding_houses bh
       JOIN landlords l ON bh.landlord_id = l.id
       WHERE l.user_id = ?
       ORDER BY bh.id DESC`,
      [userId]
    );

    const [posts] = await pool.query(
      `SELECT p.id, p.title, p.price, p.area, p.district, p.status, p.ai_risk_score, p.created_at
       FROM posts p
       JOIN landlords l ON p.landlord_id = l.id
       WHERE l.user_id = ?
       ORDER BY p.id DESC
       LIMIT 20`,
      [userId]
    );

    const [logs] = await pool.query(
      `SELECT * FROM admin_audit_logs
       WHERE (target_type = 'user' AND target_id = ?) OR admin_id = ?
       ORDER BY id DESC
       LIMIT 15`,
      [String(userId), userId]
    );

    return res.status(200).json({
      user: users[0],
      houses,
      posts,
      activityLogs: logs,
    });
  } catch (error) {
    console.error('Error fetching user detail:', error);
    return res.status(500).json({ message: 'Không thể lấy chi tiết người dùng', error: error.message });
  }
}

/**
 * 4.2. Chỉnh sửa thông tin người dùng
 */
async function updateUserInfoAdmin(req, res) {
  try {
    await ensureAdminSystemTables();
    const pool = await getPool();
    const userId = Number(req.params.id);
    const { fullName, phone, role } = req.body || {};

    if (!fullName || !String(fullName).trim()) {
      return res.status(400).json({ message: 'Họ và tên không được để trống' });
    }

    const updates = ['full_name = ?', 'phone = ?'];
    const params = [String(fullName).trim(), phone ? String(phone).trim() : null];

    const validRoles = ['admin', 'landlord', 'poster'];
    if (role && validRoles.includes(role)) {
      if (req.user && req.user.id === userId && role !== 'admin') {
        return res.status(400).json({ message: 'Không thể tự hạ quyền Admin của chính mình' });
      }
      updates.push('role = ?');
      params.push(role);
    }

    params.push(userId);
    await pool.query(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, params);

    if (role === 'landlord') {
      await ensureLandlordRecord(pool, {
        userId,
        companyName: String(fullName).trim() || 'Chủ trọ',
        address: 'TP. Đà Nẵng',
      });
    }

    const actor = getAdminActor(req);
    await logAdminAction({
      ...actor,
      actionType: 'update_user',
      targetType: 'user',
      targetId: userId,
      targetLabel: `User #${userId}`,
      details: `Cập nhật thông tin tài khoản #${userId} (SĐT: ${phone || '—'}, vai trò: ${role || 'giữ nguyên'})`,
    });

    return res.status(200).json({ message: 'Đã cập nhật thông tin người dùng thành công', userId });
  } catch (error) {
    console.error('Error updating user info:', error);
    return res.status(500).json({ message: 'Không thể cập nhật thông tin người dùng', error: error.message });
  }
}

/**
 * 4.2. Khóa / Mở khóa tài khoản người dùng
 */
async function toggleUserLockAdmin(req, res) {
  try {
    await ensureAdminSystemTables();
    const pool = await getPool();
    const userId = Number(req.params.id);

    if (req.user && req.user.id === userId) {
      return res.status(400).json({ message: 'Không thể tự khóa tài khoản Admin đang đăng nhập' });
    }

    const [rows] = await pool.query('SELECT id, full_name, is_locked FROM users WHERE id = ?', [userId]);
    if (rows.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy người dùng' });
    }

    const nextLocked = Number(rows[0].is_locked) === 1 ? 0 : 1;
    await pool.query('UPDATE users SET is_locked = ? WHERE id = ?', [nextLocked, userId]);

    if (nextLocked === 1) {
      emitToUser(userId, 'account_locked', {
        code: 'ACCOUNT_LOCKED',
        message: 'Tài khoản của bạn đã bị Quản trị viên tạm khóa. Phiên đăng nhập đã kết thúc.',
      });
    }

    const actor = getAdminActor(req);
    await logAdminAction({
      ...actor,
      actionType: nextLocked ? 'lock_user' : 'unlock_user',
      targetType: 'user',
      targetId: userId,
      targetLabel: `User #${userId}`,
      details: nextLocked ? 'Khóa tài khoản người dùng' : 'Mở khóa tài khoản người dùng',
    });

    return res.status(200).json({
      message: nextLocked ? `Đã khóa tài khoản ${rows[0].full_name}` : `Đã mở khóa tài khoản ${rows[0].full_name}`,
      userId,
      isLocked: Boolean(nextLocked),
    });
  } catch (error) {
    console.error('Error toggling user lock:', error);
    return res.status(500).json({ message: 'Không thể cập nhật trạng thái khóa tài khoản', error: error.message });
  }
}

/**
 * 4.3. Quản lý Phòng trọ vật lý (từ bảng rooms)
 */
async function getPhysicalRoomsAdmin(req, res) {
  try {
    await ensureAdminSystemTables();
    const pool = await getPool();
    const { search, status, houseId, limit = 100, offset = 0 } = req.query;

    let query = `
      SELECT
        r.id,
        r.title,
        r.price,
        r.area,
        r.floor,
        r.room_type,
        r.status,
        r.boarding_house_id,
        r.created_at,
        bh.name AS house_name,
        bh.address AS house_address,
        bh.district AS house_district,
        bh.city AS house_city,
        u.full_name AS landlord_name,
        u.phone AS landlord_phone,
        u.email AS landlord_email,
        (SELECT COUNT(*) FROM posts p WHERE p.boarding_house_id = r.boarding_house_id) AS related_posts_count,
        (SELECT p.id FROM posts p WHERE p.boarding_house_id = r.boarding_house_id ORDER BY p.id DESC LIMIT 1) AS latest_post_id,
        (SELECT MAX(COALESCE(p.ai_risk_score, 0)) FROM posts p WHERE p.boarding_house_id = r.boarding_house_id) AS max_ai_risk
      FROM rooms r
      LEFT JOIN boarding_houses bh ON r.boarding_house_id = bh.id
      LEFT JOIN landlords l ON bh.landlord_id = l.id
      LEFT JOIN users u ON l.user_id = u.id
      WHERE 1=1
    `;
    const params = [];

    if (search) {
      query += ` AND (r.title LIKE ? OR bh.name LIKE ? OR bh.address LIKE ? OR u.full_name LIKE ?)`;
      const s = `%${search}%`;
      params.push(s, s, s, s);
    }

    if (houseId && houseId !== 'all') {
      query += ` AND r.boarding_house_id = ?`;
      params.push(Number(houseId));
    }

    if (status && status !== 'all') {
      query += ` AND r.status = ?`;
      params.push(status);
    }

    query += ` ORDER BY r.id DESC LIMIT ? OFFSET ?`;
    params.push(Number(limit), Number(offset));

    const [rooms] = await pool.query(query, params);
    return res.status(200).json({ rooms });
  } catch (error) {
    console.error('Error fetching physical rooms for admin:', error);
    return res.status(500).json({ message: 'Không thể lấy danh sách phòng trọ', error: error.message });
  }
}

/**
 * 4.3. Cập nhật thông tin phòng trọ vật lý bởi Admin
 */
async function updatePhysicalRoomAdmin(req, res) {
  try {
    await ensureAdminSystemTables();
    const pool = await getPool();
    const roomId = Number(req.params.id);
    const { title, price, area, status } = req.body || {};

    if (!title || !String(title).trim()) {
      return res.status(400).json({ message: 'Tên phòng không được để trống' });
    }

    const numPrice = Number(price);
    const numArea = Number(area);
    if (isNaN(numPrice) || numPrice < 0) {
      return res.status(400).json({ message: 'Giá thuê không hợp lệ' });
    }

    const allowedStatuses = ['available', 'rented', 'inactive', 'maintenance'];
    const safeStatus = allowedStatuses.includes(status) ? status : 'available';

    try {
      await pool.query("ALTER TABLE rooms MODIFY COLUMN status VARCHAR(32) NOT NULL DEFAULT 'available'");
    } catch {}

    await pool.query(
      'UPDATE rooms SET title = ?, price = ?, area = ?, status = ? WHERE id = ?',
      [String(title).trim(), numPrice, isNaN(numArea) ? 20 : numArea, safeStatus, roomId]
    );

    const actor = getAdminActor(req);
    await logAdminAction({
      ...actor,
      actionType: 'update_room',
      targetType: 'room',
      targetId: roomId,
      targetLabel: String(title).trim(),
      details: `Cập nhật phòng #${roomId}: giá ${numPrice.toLocaleString('vi-VN')}đ, diện tích ${numArea}m², trạng thái ${safeStatus}`,
    });

    return res.status(200).json({ message: 'Đã cập nhật thông tin phòng trọ thành công', roomId });
  } catch (error) {
    console.error('Error updating physical room:', error);
    return res.status(500).json({ message: 'Không thể cập nhật phòng trọ', error: error.message });
  }
}

/**
 * 4.4 & 5. Xem chi tiết đầy đủ bài đăng + Phân tích AI (Giá tham chiếu + Ảnh trùng lặp) + Lịch sử kiểm duyệt
 */
async function getPostDetailAdmin(req, res) {
  try {
    await ensureAdminSystemTables();
    const pool = await getPool();
    const postId = Number(req.params.id);

    const [rows] = await pool.query(
      `SELECT p.*,
              COALESCE(bh.name, 'Nhà trọ') AS house_name,
              COALESCE(p.contact_name, u.full_name, 'Chủ trọ') AS landlord_name,
              u.email AS landlord_email,
              COALESCE(p.contact_phone, u.phone) AS landlord_phone
       FROM posts p
       LEFT JOIN boarding_houses bh ON p.boarding_house_id = bh.id
       LEFT JOIN landlords l ON p.landlord_id = l.id
       LEFT JOIN users u ON l.user_id = u.id
       WHERE p.id = ? LIMIT 1`,
      [postId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy bài đăng' });
    }

    const post = rows[0];
    const [imageRows] = await pool.query(
      'SELECT id, image_url, is_primary FROM post_images WHERE post_id = ? ORDER BY is_primary DESC, id ASC',
      [postId]
    );
    const images = imageRows.map((i) => i.image_url);

    // 1. Phân tích giá tham chiếu thực tế trong khu vực
    let priceAnalysis = {
      postPrice: Number(post.price) || 0,
      referenceAvgPrice: null,
      sampleCount: 0,
      deviationPercent: null,
      assessment: 'Chưa đủ dữ liệu tham chiếu cùng khu vực',
    };

    try {
      const [refRows] = await pool.query(
        `SELECT AVG(price) AS avg_price, COUNT(*) AS cnt
         FROM posts
         WHERE id != ? AND status = 'active' AND (district = ? OR city = ?)`,
        [postId, post.district || '', post.city || 'Đà Nẵng']
      );
      if (refRows.length > 0 && Number(refRows[0].cnt) > 0 && refRows[0].avg_price) {
        const avg = Math.round(Number(refRows[0].avg_price));
        const dev = Math.round(((priceAnalysis.postPrice - avg) / avg) * 100);
        priceAnalysis = {
          postPrice: priceAnalysis.postPrice,
          referenceAvgPrice: avg,
          sampleCount: Number(refRows[0].cnt),
          deviationPercent: dev,
          assessment:
            dev < -45
              ? 'Thấp bất thường so với giá tham chiếu (nghi vấn phá giá / tin ảo)'
              : dev > 150
              ? 'Cao hơn đáng kể so với mặt bằng khu vực'
              : 'Mức giá nằm trong khoảng hợp lý của khu vực',
        };
      }
    } catch {}

    // 2. Kiểm tra ảnh trùng lặp 2 lớp với các bài đăng khác (SHA-256/URL + Perceptual dHash 64-bit)
    let duplicateImages = [];
    if (images.length > 0) {
      const imageHashes = Array.from(new Set(images.map(computeImageHash).filter(Boolean)));
      const urlPlaceholders = images.map(() => '?').join(',');
      try {
        if (imageHashes.length > 0) {
          const hashPlaceholders = imageHashes.map(() => '?').join(',');
          const [dupRows] = await pool.query(
            `SELECT p.id AS post_id, p.title, pi.image_url, COALESCE(p.contact_name, u.full_name) AS poster_name
             FROM post_images pi
             JOIN posts p ON pi.post_id = p.id
             LEFT JOIN landlords l ON p.landlord_id = l.id
             LEFT JOIN users u ON l.user_id = u.id
             WHERE (pi.image_hash IN (${hashPlaceholders}) OR pi.image_url IN (${urlPlaceholders})) AND p.id != ?
             LIMIT 5`,
            [...imageHashes, ...images, postId]
          );
          duplicateImages = dupRows.map((r) => ({
            ...r,
            match_type: 'exact',
            similarity_percent: 100,
            hamming_distance: 0,
          }));
        } else {
          const [dupRows] = await pool.query(
            `SELECT p.id AS post_id, p.title, pi.image_url, COALESCE(p.contact_name, u.full_name) AS poster_name
             FROM post_images pi
             JOIN posts p ON pi.post_id = p.id
             LEFT JOIN landlords l ON p.landlord_id = l.id
             LEFT JOIN users u ON l.user_id = u.id
             WHERE pi.image_url IN (${urlPlaceholders}) AND p.id != ?
             LIMIT 5`,
            [...images, postId]
          );
          duplicateImages = dupRows.map((r) => ({
            ...r,
            match_type: 'exact',
            similarity_percent: 100,
            hamming_distance: 0,
          }));
        }
      } catch {
        try {
          const [dupRows] = await pool.query(
            `SELECT p.id AS post_id, p.title, pi.image_url, COALESCE(p.contact_name, u.full_name) AS poster_name
             FROM post_images pi
             JOIN posts p ON pi.post_id = p.id
             LEFT JOIN landlords l ON p.landlord_id = l.id
             LEFT JOIN users u ON l.user_id = u.id
             WHERE pi.image_url IN (${urlPlaceholders}) AND p.id != ?
             LIMIT 5`,
            [...images, postId]
          );
          duplicateImages = dupRows.map((r) => ({
            ...r,
            match_type: 'exact',
            similarity_percent: 100,
            hamming_distance: 0,
          }));
        } catch {}
      }

      // Lớp 2: Bổ sung các bài trùng ảnh thị giác (Perceptual dHash) chưa có trong danh sách trùng tuyệt đối
      if (duplicateImages.length < 5) {
        try {
          const computedDhashes = await Promise.all(images.map((img) => computePerceptualHash(img)));
          const imageDhashes = Array.from(new Set(computedDhashes.filter(Boolean)));
          if (imageDhashes.length > 0) {
            const [candidateRows] = await pool.query(
              `SELECT p.id AS post_id, p.title, pi.image_dhash, COALESCE(p.contact_name, u.full_name) AS poster_name
               FROM post_images pi
               JOIN posts p ON pi.post_id = p.id
               LEFT JOIN landlords l ON p.landlord_id = l.id
               LEFT JOIN users u ON l.user_id = u.id
               WHERE pi.image_dhash IS NOT NULL AND p.id != ?`,
              [postId]
            );
            const seenPostIds = new Set(duplicateImages.map((d) => String(d.post_id)));
            const perceptualMatches = findPerceptualMatches(
              imageDhashes,
              candidateRows.filter((r) => !seenPostIds.has(String(r.post_id))),
              DHASH_MAX_HAMMING_DISTANCE,
              5 - duplicateImages.length
            );
            for (const m of perceptualMatches) {
              duplicateImages.push({
                post_id: m.row.post_id,
                title: m.row.title,
                poster_name: m.row.poster_name,
                match_type: 'perceptual',
                similarity_percent: m.similarityPercent,
                hamming_distance: m.distance,
              });
            }
          }
        } catch {}
      }
    }

    // 3. Lịch sử kiểm duyệt bài đăng
    const [history] = await pool.query(
      `SELECT * FROM admin_audit_logs
       WHERE target_type = 'post' AND target_id = ?
       ORDER BY id DESC LIMIT 20`,
      [String(postId)]
    );

    let parsedFlags = [];
    if (post.ai_flags) {
      try {
        parsedFlags = typeof post.ai_flags === 'string'
          ? (post.ai_flags.startsWith('[') ? JSON.parse(post.ai_flags) : [post.ai_flags])
          : post.ai_flags;
      } catch {
        parsedFlags = [String(post.ai_flags)];
      }
    }

    return res.status(200).json({
      post: {
        ...post,
        images,
        ai_flags: parsedFlags,
      },
      aiAnalysis: {
        riskScore: Number(post.ai_risk_score) || 0,
        reviewStatus: post.ai_review_status || 'approved',
        summary: post.ai_summary || '',
        flags: parsedFlags,
        priceAnalysis,
        duplicateImages,
        modelVersion: 'RuleEngine-v5.0 (DB Heuristic + SHA-256 & Perceptual dHash + Rate-Limit + Quality + Regex)',
      },
      moderationHistory: history,
    });
  } catch (error) {
    console.error('Error fetching post detail:', error);
    return res.status(500).json({ message: 'Không thể lấy chi tiết bài đăng', error: error.message });
  }
}

/**
 * 4.4. Yêu cầu người đăng bài chỉnh sửa bài đăng (needs_revision)
 */
async function requestPostRevisionAdmin(req, res) {
  try {
    await ensureAdminSystemTables();
    const pool = await getPool();
    const postId = Number(req.params.id);
    const reason = String(req.body?.reason || '').trim() || 'Vui lòng bổ sung/chỉnh sửa thông tin bài đăng cho đầy đủ và chính xác.';

    await pool.query(
      "UPDATE posts SET status = 'needs_revision', ai_review_status = 'pending_review', ai_summary = ? WHERE id = ?",
      [reason, postId]
    );

    const ownerInfo = await getLandlordUserIdByPostId(postId).catch(() => null);
    if (ownerInfo?.userId) {
      await createNotification({
        userId: ownerInfo.userId,
        title: 'Yêu cầu chỉnh sửa bài đăng',
        message: `Bài đăng "${ownerInfo.postTitle}" cần chỉnh sửa trước khi duyệt. Nội dung từ Quản trị viên: ${reason}`,
        type: 'pending',
        link: `/my-rooms`,
      }).catch(() => {});
    }

    const actor = getAdminActor(req);
    await logAdminAction({
      ...actor,
      actionType: 'request_revision',
      targetType: 'post',
      targetId: postId,
      targetLabel: ownerInfo?.postTitle || `Bài đăng #${postId}`,
      details: reason,
    });

    return res.status(200).json({ message: 'Đã gửi yêu cầu chỉnh sửa tới người đăng bài', postId });
  } catch (error) {
    console.error('Error requesting revision:', error);
    return res.status(500).json({ message: 'Không thể gửi yêu cầu chỉnh sửa', error: error.message });
  }
}

/**
 * 4.4. Chuyển bài đăng sang trạng thái Cần xem xét (needs_review) hoặc Ẩn (hidden) và gửi thông báo tới người đăng bài
 */
async function updatePostModerationStatusAdmin(req, res) {
  try {
    await ensureAdminSystemTables();
    const pool = await getPool();
    const postId = Number(req.params.id);
    const { status, note } = req.body || {};

    const allowed = ['pending', 'active', 'rejected', 'needs_review', 'needs_revision', 'hidden', 'expired', 'rented'];
    if (!allowed.includes(status)) {
      return res.status(400).json({ message: 'Trạng thái bài đăng không hợp lệ' });
    }

    const aiReviewStatus =
      status === 'active' || status === 'hidden' || status === 'expired' || status === 'rented'
        ? 'approved'
        : status === 'rejected'
        ? 'rejected'
        : 'pending_review';

    const cleanNote = String(note || '').trim();

    await pool.query(
      'UPDATE posts SET status = ?, ai_review_status = ?, ai_summary = COALESCE(NULLIF(?, \'\'), ai_summary) WHERE id = ?',
      [status, aiReviewStatus, cleanNote, postId]
    );

    const ownerInfo = await getLandlordUserIdByPostId(postId).catch(() => null);
    if (ownerInfo?.userId) {
      const notifMeta =
        status === 'hidden'
          ? {
              title: 'Bài đăng đã bị tạm ẩn',
              type: 'rejected',
              body: `Bài đăng "${ownerInfo.postTitle}" đã được Quản trị viên tạm ẩn khỏi sàn.${cleanNote ? ` Lý do: ${cleanNote}` : ''}`,
            }
          : status === 'needs_review'
          ? {
              title: 'Bài đăng đang được xem xét thêm',
              type: 'pending',
              body: `Bài đăng "${ownerInfo.postTitle}" đã được chuyển sang trạng thái Cần xem xét.${cleanNote ? ` Ghi chú từ Quản trị viên: ${cleanNote}` : ''}`,
            }
          : status === 'expired'
          ? {
              title: 'Bài đăng đã hết hạn hiển thị',
              type: 'system',
              body: `Bài đăng "${ownerInfo.postTitle}" đã được đánh dấu hết hạn.${cleanNote ? ` Ghi chú: ${cleanNote}` : ''}`,
            }
          : null;

      if (notifMeta) {
        await createNotification({
          userId: ownerInfo.userId,
          title: notifMeta.title,
          message: notifMeta.body,
          type: notifMeta.type,
          link: `/my-rooms`,
        }).catch(() => {});
      }
    }

    const actor = getAdminActor(req);
    await logAdminAction({
      ...actor,
      actionType: `post_status_${status}`,
      targetType: 'post',
      targetId: postId,
      targetLabel: ownerInfo?.postTitle || `Bài đăng #${postId}`,
      details: cleanNote || `Chuyển trạng thái bài đăng sang "${status}"`,
    });

    return res.status(200).json({
      message: 'Đã cập nhật trạng thái và gửi thông báo tới người đăng bài',
      postId,
      status,
    });
  } catch (error) {
    console.error('Error updating post moderation status:', error);
    return res.status(500).json({ message: 'Không thể cập nhật trạng thái bài đăng', error: error.message });
  }
}

/**
 * 4.5. Quản lý Danh mục phòng, Tiện ích & Khu vực Đà Nẵng (đồng bộ trực tiếp CSDL thật)
 */
const ROOM_TYPE_LABEL_MAP = {
  private: { name: 'Phòng trọ', extra: 'Phòng trọ khép kín tiêu chuẩn' },
  shared: { name: 'Phòng ở ghép', extra: 'Phòng ở ghép tiết kiệm cho sinh viên' },
  studio: { name: 'Căn hộ mini', extra: 'Căn hộ mini đầy đủ nội thất' },
  standard: { name: 'Phòng tiêu chuẩn', extra: 'Phòng trọ tiêu chuẩn trong dãy trọ' },
  apartment: { name: 'Căn hộ', extra: 'Căn hộ chung cư / dịch vụ' },
  house: { name: 'Nhà nguyên căn', extra: 'Nhà nguyên căn cho gia đình hoặc nhóm' },
};

function toSlugCode(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || `item_${Date.now()}`;
}

async function getCatalogItemsAdmin(req, res) {
  try {
    await ensureAdminSystemTables();
    const pool = await getPool();
    const { type } = req.query;

    // 1. Danh mục tiện ích: đọc trực tiếp từ bảng `amenities` thật trong CSDL (24+ tiện ích)
    if (type === 'amenity') {
      const [rows] = await pool.query(`
        SELECT
          a.id,
          'amenity' AS category_type,
          a.name,
          a.code,
          NULL AS parent_name,
          a.icon,
          (SELECT COUNT(*) FROM post_amenities pa WHERE pa.amenity_id = a.id) AS posts_count,
          (SELECT COUNT(*) FROM room_amenities ra WHERE ra.amenity_id = a.id) AS rooms_count,
          1 AS is_active,
          a.created_at
        FROM amenities a
        ORDER BY a.id ASC
      `);
      const items = rows.map((r) => ({
        ...r,
        extra_info: `Đang dùng ở ${Number(r.posts_count || 0)} bài đăng · ${Number(r.rooms_count || 0)} phòng`,
      }));
      return res.status(200).json({ items });
    }

    // 2. Danh mục phòng: đọc trực tiếp từ bảng `room_types` và đồng bộ mã room_type đang có trong `posts` & `rooms`
    if (type === 'room_type' || !type) {
      // Lấy các mã room_type thực tế từ posts & rooms (ép đồng nhất collation để tránh lỗi MySQL 8)
      const [distinctRows] = await pool.query(`
        SELECT DISTINCT CAST(room_type AS CHAR) COLLATE utf8mb4_unicode_ci AS code FROM posts WHERE room_type IS NOT NULL AND room_type != ''
        UNION
        SELECT DISTINCT CAST(room_type AS CHAR) COLLATE utf8mb4_unicode_ci AS code FROM rooms WHERE room_type IS NOT NULL AND room_type != ''
      `);

      const codesToEnsure = new Set(['private', 'shared', 'studio', 'house']);
      distinctRows.forEach((r) => {
        if (r.code) codesToEnsure.add(String(r.code).trim());
      });

      const [existing] = await pool.query('SELECT code FROM room_types');
      const existingCodes = new Set(existing.map((e) => e.code));

      for (const rtCode of codesToEnsure) {
        if (!existingCodes.has(rtCode)) {
          const meta = ROOM_TYPE_LABEL_MAP[rtCode] || {
            name: rtCode,
            extra: 'Loại phòng từ cơ sở dữ liệu',
          };
          await pool.query(
            `INSERT IGNORE INTO room_types (name, code, description) VALUES (?, ?, ?)`,
            [meta.name, rtCode, meta.extra]
          );
        }
      }

      const [rows] = await pool.query(`
        SELECT
          c.id,
          'room_type' AS category_type,
          c.name,
          c.code,
          c.description AS extra_info,
          c.is_active,
          c.created_at,
          (SELECT COUNT(*) FROM posts p WHERE p.room_type COLLATE utf8mb4_unicode_ci = c.code COLLATE utf8mb4_unicode_ci) AS posts_count,
          (SELECT COUNT(*) FROM rooms r WHERE r.room_type COLLATE utf8mb4_unicode_ci = c.code COLLATE utf8mb4_unicode_ci) AS rooms_count
        FROM room_types c
        ORDER BY c.id ASC
      `);
      const items = rows.map((r) => ({
        ...r,
        extra_info: r.extra_info
          ? `${r.extra_info} (${Number(r.posts_count || 0)} bài đăng · ${Number(r.rooms_count || 0)} phòng)`
          : `${Number(r.posts_count || 0)} bài đăng · ${Number(r.rooms_count || 0)} phòng`,
      }));
      return res.status(200).json({ items });
    }

    return res.status(200).json({ items: [] });
  } catch (error) {
    return res.status(500).json({ message: 'Không thể tải danh mục hệ thống', error: error.message });
  }
}

async function createCatalogItemAdmin(req, res) {
  try {
    await ensureAdminSystemTables();
    const pool = await getPool();
    const { categoryType, name, code, parentName, extraInfo } = req.body || {};

    if (!['room_type', 'amenity'].includes(categoryType)) {
      return res.status(400).json({ message: 'Loại danh mục không hợp lệ (chỉ hỗ trợ room_type hoặc amenity)' });
    }
    if (categoryType && !['room_type', 'amenity'].includes(categoryType)) {
      return res.status(400).json({ message: 'Loại danh mục không hợp lệ (chỉ hỗ trợ room_type hoặc amenity)' });
    }
    if (!name || !String(name).trim()) {
      return res.status(400).json({ message: 'Tên mục không được để trống' });
    }

    const cleanName = String(name).trim();
    const cleanCode = code && String(code).trim() ? String(code).trim() : toSlugCode(cleanName);

    let insertId;
    if (categoryType === 'amenity') {
      try {
        const [result] = await pool.query(
          `INSERT INTO amenities (name, code, icon) VALUES (?, ?, ?)`,
          [cleanName, cleanCode, 'check-circle']
        );
        insertId = result.insertId;
      } catch (err) {
        if (err.code === 'ER_DUP_ENTRY') {
          return res.status(400).json({ message: 'Tên hoặc mã tiện ích đã tồn tại trong CSDL' });
        }
        throw err;
      }
    } else {
      try {
        const [result] = await pool.query(
          `INSERT INTO room_types (name, code, description) VALUES (?, ?, ?)`,
          [cleanName, cleanCode, extraInfo ? String(extraInfo).trim() : null]
        );
        insertId = result.insertId;
      } catch (err) {
        if (err.code === 'ER_DUP_ENTRY') {
          return res.status(400).json({ message: 'Mã loại phòng này đã tồn tại trong CSDL' });
        }
        throw err;
      }
    }

    const actor = getAdminActor(req);
    await logAdminAction({
      ...actor,
      actionType: 'create_catalog',
      targetType: 'catalog',
      targetId: insertId,
      targetLabel: cleanName,
      details: `Thêm mới danh mục (${categoryType}): ${cleanName}`,
    });

    return res.status(201).json({ message: 'Đã thêm danh mục mới thành công', id: insertId });
  } catch (error) {
    return res.status(500).json({ message: 'Không thể thêm danh mục', error: error.message });
  }
}

async function updateCatalogItemAdmin(req, res) {
  try {
    await ensureAdminSystemTables();
    const pool = await getPool();
    const id = Number(req.params.id);
    const { categoryType, name, code, parentName, extraInfo, isActive } = req.body || {};

    if (categoryType && !['room_type', 'amenity'].includes(categoryType)) {
      return res.status(400).json({ message: 'Loại danh mục không hợp lệ (chỉ hỗ trợ room_type hoặc amenity)' });
    }
    if (!name || !String(name).trim()) {
      return res.status(400).json({ message: 'Tên mục không được để trống' });
    }

    const cleanName = String(name).trim();
    const cleanCode = code && String(code).trim() ? String(code).trim() : null;

    if (categoryType === 'amenity') {
      try {
        await pool.query(
          `UPDATE amenities
           SET name = ?, code = COALESCE(?, code)
           WHERE id = ?`,
          [cleanName, cleanCode, id]
        );
      } catch (err) {
        if (err.code === 'ER_DUP_ENTRY') {
          return res.status(400).json({ message: 'Tên hoặc mã tiện ích đã tồn tại trong CSDL' });
        }
        throw err;
      }
    } else {
      try {
        await pool.query(
          `UPDATE room_types
           SET name = ?, code = COALESCE(?, code), description = ?, is_active = ?
           WHERE id = ?`,
          [
            cleanName,
            cleanCode,
            extraInfo ? String(extraInfo).trim() : null,
            isActive === false || isActive === 0 ? 0 : 1,
            id,
          ]
        );
      } catch (err) {
        if (err.code === 'ER_DUP_ENTRY') {
          return res.status(400).json({ message: 'Mã loại phòng này đã tồn tại trong CSDL' });
        }
        throw err;
      }
    }

    const actor = getAdminActor(req);
    await logAdminAction({
      ...actor,
      actionType: 'update_catalog',
      targetType: 'catalog',
      targetId: id,
      targetLabel: cleanName,
      details: `Cập nhật mục danh mục (${categoryType || 'catalog'}) #${id}`,
    });

    return res.status(200).json({ message: 'Đã cập nhật danh mục thành công', id });
  } catch (error) {
    return res.status(500).json({ message: 'Không thể cập nhật danh mục', error: error.message });
  }
}

async function deleteCatalogItemAdmin(req, res) {
  try {
    await ensureAdminSystemTables();
    const pool = await getPool();
    const id = Number(req.params.id);
    const categoryType = req.query.type || req.body?.categoryType;

    if (categoryType && !['room_type', 'amenity'].includes(categoryType)) {
      return res.status(400).json({ message: 'Loại danh mục không hợp lệ (chỉ hỗ trợ room_type hoặc amenity)' });
    }

    if (categoryType === 'amenity') {
      await pool.query('DELETE FROM amenities WHERE id = ?', [id]);
    } else {
      await pool.query('DELETE FROM room_types WHERE id = ?', [id]);
    }

    const actor = getAdminActor(req);
    await logAdminAction({
      ...actor,
      actionType: 'delete_catalog',
      targetType: 'catalog',
      targetId: id,
      details: `Xóa mục danh mục (${categoryType || 'catalog'}) #${id}`,
    });

    return res.status(200).json({ message: 'Đã xóa danh mục thành công', id });
  } catch (error) {
    return res.status(500).json({ message: 'Không thể xóa danh mục', error: error.message });
  }
}

/**
 * 4.6. Nhật ký hoạt động & Kiểm duyệt Admin / AI
 */
async function getAuditLogsAdmin(req, res) {
  try {
    await ensureAdminSystemTables();
    const pool = await getPool();
    const { targetType, limit = 200, offset = 0 } = req.query;

    let query = 'SELECT * FROM admin_audit_logs WHERE 1=1';
    const params = [];
    if (targetType && targetType !== 'all') {
      query += ' AND target_type = ?';
      params.push(targetType);
    }
    query += ' ORDER BY id DESC LIMIT ? OFFSET ?';
    params.push(Number(limit), Number(offset));

    const [logs] = await pool.query(query, params);
    return res.status(200).json({ logs });
  } catch (error) {
    return res.status(500).json({ message: 'Không thể tải nhật ký hoạt động', error: error.message });
  }
}

/**
 * 4.6. Gửi thông báo hệ thống tới người dùng
 */
async function broadcastSystemNotificationAdmin(req, res) {
  try {
    await ensureAdminSystemTables();
    const pool = await getPool();
    const { title, message, targetRole = 'all' } = req.body || {};

    if (!title || !String(title).trim() || !message || !String(message).trim()) {
      return res.status(400).json({ message: 'Vui lòng nhập đầy đủ tiêu đề và nội dung thông báo' });
    }

    let userQuery = 'SELECT id FROM users WHERE 1=1';
    const params = [];
    if (targetRole && targetRole !== 'all') {
      userQuery += ' AND role = ?';
      params.push(targetRole);
    }
    const [targetUsers] = await pool.query(userQuery, params);

    for (const u of targetUsers) {
      await createNotification({
        userId: u.id,
        title: String(title).trim(),
        message: String(message).trim(),
        type: 'system',
        link: null,
      }).catch(() => {});
    }

    const actor = getAdminActor(req);
    await logAdminAction({
      ...actor,
      actionType: 'broadcast_notification',
      targetType: 'system',
      targetLabel: String(title).trim(),
      details: `Gửi thông báo tới ${targetUsers.length} tài khoản (nhóm: ${targetRole})`,
    });

    return res.status(200).json({
      message: `Đã gửi thông báo hệ thống tới ${targetUsers.length} người dùng`,
      recipientCount: targetUsers.length,
    });
  } catch (error) {
    return res.status(500).json({ message: 'Không thể gửi thông báo hệ thống', error: error.message });
  }
}

/**
 * 4.7. Chuông thông báo cho Admin (tài khoản mới đăng ký chờ duyệt + bài đăng cần kiểm tra / cảnh báo AI)
 */
async function getAdminNotifications(req, res) {
  try {
    const pool = await getPool();
    const items = [];

    // 1. Tài khoản mới đăng ký chờ duyệt
    const [pendingUsers] = await pool.query(`
      SELECT id, full_name, email, role, created_at
      FROM users
      WHERE approval_status = 'pending'
      ORDER BY id DESC
      LIMIT 20
    `);

    for (const u of pendingUsers) {
      const roleLabel = u.role === 'landlord' ? 'Chủ trọ' : u.role === 'poster' ? 'Người đăng bài' : 'Người dùng';
      items.push({
        id: `user_pending_${u.id}`,
        category: 'user_registration',
        type: 'pending',
        title: `${roleLabel} mới đăng ký chờ duyệt`,
        message: `${u.full_name || u.email} (${u.email}) vừa đăng ký tài khoản và đang chờ phê duyệt.`,
        createdAt: u.created_at,
        targetTab: 'approvals',
        userId: u.id,
      });
    }

    // 2. Bài đăng chờ duyệt hoặc đang chờ Admin kiểm tra cảnh báo AI (bỏ qua bài đã duyệt / từ chối / ẩn / hết hạn / đã thuê)
    try {
      const [flaggedPosts] = await pool.query(`
        SELECT id, title, price, district, status, ai_review_status, COALESCE(ai_risk_score, 0) AS ai_risk_score, created_at
        FROM posts
        WHERE status IN ('pending', 'needs_review', 'needs_revision')
           OR (status NOT IN ('rejected', 'hidden', 'expired', 'rented') AND ai_review_status = 'pending_review')
        ORDER BY id DESC
        LIMIT 25
      `);

      for (const p of flaggedPosts) {
        const risk = Number(p.ai_risk_score || 0);
        const isAiAlert = risk >= 30 || p.ai_review_status === 'pending_review';
        items.push({
          id: `post_review_${p.id}_${p.status}_${risk}`,
          category: 'post_review',
          type: risk >= 70 ? 'rejected' : 'pending',
          title: isAiAlert ? `Cảnh báo kiểm duyệt bài đăng #${p.id} (Điểm ${risk})` : `Bài đăng #${p.id} cần kiểm duyệt`,
          message: `"${p.title}"${p.district ? ` • ${p.district}` : ''} đang chờ Admin kiểm tra.`,
          createdAt: p.created_at,
          targetTab: 'rooms',
          postId: p.id,
        });
      }
    } catch {}

    // Sắp xếp mới nhất lên đầu
    items.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());

    return res.status(200).json({
      items,
      summary: {
        total: items.length,
        pendingUsers: pendingUsers.length,
        pendingPosts: items.filter((i) => i.category === 'post_review').length,
      },
    });
  } catch (error) {
    console.error('Error fetching admin notifications:', error);
    return res.status(500).json({ message: 'Không thể tải thông báo quản trị', error: error.message });
  }
}

module.exports = {
  getAdminAnalytics,
  getUserDetailAdmin,
  updateUserInfoAdmin,
  toggleUserLockAdmin,
  getPhysicalRoomsAdmin,
  updatePhysicalRoomAdmin,
  getPostDetailAdmin,
  requestPostRevisionAdmin,
  updatePostModerationStatusAdmin,
  getCatalogItemsAdmin,
  createCatalogItemAdmin,
  updateCatalogItemAdmin,
  deleteCatalogItemAdmin,
  getAuditLogsAdmin,
  broadcastSystemNotificationAdmin,
  getAdminNotifications,
};
