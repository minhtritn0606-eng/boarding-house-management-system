const { getPool } = require('../config/database');
const { emitToUser } = require('../services/realtimeService');
const { isValidExpoPushToken, sendExpoPushMessages } = require('../services/pushNotificationService');

/**
 * Đảm bảo bảng notifications tồn tại và có các cột cần thiết
 */
async function ensureNotificationsTable() {
  const pool = await getPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS notifications (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      user_id BIGINT NOT NULL,
      boarding_house_id BIGINT DEFAULT NULL,
      title VARCHAR(150) NOT NULL,
      message TEXT NOT NULL,
      type VARCHAR(50) DEFAULT 'system',
      link VARCHAR(255) DEFAULT NULL,
      is_read BOOLEAN DEFAULT FALSE,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_notifications_user_read (user_id, is_read),
      INDEX idx_notifications_house (boarding_house_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  try {
    await pool.query(`ALTER TABLE notifications ADD COLUMN type VARCHAR(50) DEFAULT 'system'`);
  } catch (e) {
    // Column already exists
  }

  try {
    await pool.query(`ALTER TABLE notifications ADD COLUMN link VARCHAR(255) DEFAULT NULL`);
  } catch (e) {
    // Column already exists
  }

  try {
    await pool.query(
      `ALTER TABLE notifications ADD COLUMN boarding_house_id BIGINT DEFAULT NULL AFTER user_id`
    );
  } catch (e) {
    // Column already exists
  }
}

/**
 * Thêm một thông báo mới cho người dùng (boardingHouseId = null là thông báo chung toàn tài khoản)
 */
async function createNotification({
  userId,
  title,
  message,
  type = 'system',
  link = null,
  boardingHouseId = null,
}) {
  if (!userId || !title || !message) return null;
  try {
    await ensureNotificationsTable();
    const pool = await getPool();
    const normalizedHouseId =
      boardingHouseId != null && !isNaN(Number(boardingHouseId)) ? Number(boardingHouseId) : null;
    const [res] = await pool.query(
      `INSERT INTO notifications (user_id, boarding_house_id, title, message, type, link, is_read) VALUES (?, ?, ?, ?, ?, ?, FALSE)`,
      [userId, normalizedHouseId, title, message, type, link]
    );
    emitToUser(userId, 'notification', {
      id: res.insertId,
      boardingHouseId: normalizedHouseId,
      title,
      message,
      type,
      link,
    });

    // Đẩy Expo Push Notification tới các thiết bị Mobile của người dùng (chạy ngầm không chặn response)
    getUserPushTokens(userId)
      .then((tokens) => {
        if (tokens.length === 0) return null;
        return sendExpoPushMessages(tokens, {
          title,
          body: message,
          data: { notificationId: res.insertId, boardingHouseId: normalizedHouseId, type, link },
        });
      })
      .then((pushRes) => {
        if (pushRes?.invalidTokens?.length) {
          return Promise.all(pushRes.invalidTokens.map((t) => unregisterPushToken(userId, t)));
        }
      })
      .catch(() => {});

    return res.insertId;
  } catch (error) {
    console.error('Lỗi khi tạo thông báo:', error.message);
    return null;
  }
}

/**
 * Lấy danh sách thông báo của người dùng (kèm thông tin dãy trọ nếu là thông báo riêng dãy)
 */
async function getUserNotifications(userId, limit = 30) {
  await ensureNotificationsTable();
  const pool = await getPool();
  const [rows] = await pool.query(
    `SELECT n.id, n.user_id, n.boarding_house_id, bh.name AS house_name,
            n.title, n.message, n.type, n.link, n.is_read, n.created_at
     FROM notifications n
     LEFT JOIN boarding_houses bh ON n.boarding_house_id = bh.id
     WHERE n.user_id = ?
     ORDER BY n.created_at DESC
     LIMIT ?`,
    [userId, Number(limit)]
  );
  return rows;
}

/**
 * Đánh dấu một thông báo đã đọc
 */
async function markNotificationAsRead(id, userId) {
  await ensureNotificationsTable();
  const pool = await getPool();
  await pool.query(
    `UPDATE notifications SET is_read = TRUE WHERE id = ? AND user_id = ?`,
    [id, userId]
  );
}

/**
 * Đánh dấu tất cả thông báo của người dùng là đã đọc
 */
async function markAllNotificationsAsRead(userId) {
  await ensureNotificationsTable();
  const pool = await getPool();
  await pool.query(
    `UPDATE notifications SET is_read = TRUE WHERE user_id = ?`,
    [userId]
  );
}

/**
 * Đếm số lượng thông báo chưa đọc
 */
async function getUnreadCount(userId) {
  await ensureNotificationsTable();
  const pool = await getPool();
  const [rows] = await pool.query(
    `SELECT COUNT(*) AS count FROM notifications WHERE user_id = ? AND is_read = FALSE`,
    [userId]
  );
  return rows[0]?.count || 0;
}

/**
 * Xóa một thông báo theo id và user_id
 */
async function deleteNotification(id, userId) {
  await ensureNotificationsTable();
  const pool = await getPool();
  const [res] = await pool.query(
    `DELETE FROM notifications WHERE id = ? AND user_id = ?`,
    [id, userId]
  );
  return res.affectedRows > 0;
}

/**
 * Tìm user_id của chủ sở hữu bài đăng
 */
async function getLandlordUserIdByPostId(postId) {
  const pool = await getPool();
  const [rows] = await pool.query(
    `SELECT l.user_id, p.title 
     FROM posts p 
     JOIN landlords l ON p.landlord_id = l.id 
     WHERE p.id = ?`,
    [postId]
  );
  if (rows.length > 0) {
    return { userId: rows[0].user_id, postTitle: rows[0].title };
  }
  return null;
}

/**
 * Đảm bảo bảng user_push_tokens tồn tại để lưu Expo Push Token của các thiết bị Mobile
 */
async function ensurePushTokensTable() {
  const pool = await getPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS user_push_tokens (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      user_id BIGINT NOT NULL,
      token VARCHAR(255) NOT NULL UNIQUE,
      platform VARCHAR(30) DEFAULT 'unknown',
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_push_tokens_user (user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
}

async function registerPushToken(userId, token, platform = 'unknown') {
  if (!userId || !isValidExpoPushToken(token)) return false;
  await ensurePushTokensTable();
  const pool = await getPool();
  await pool.query(
    `INSERT INTO user_push_tokens (user_id, token, platform)
     VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE user_id = VALUES(user_id), platform = VALUES(platform), updated_at = CURRENT_TIMESTAMP`,
    [userId, token.trim(), String(platform || 'unknown').slice(0, 30)]
  );
  return true;
}

async function unregisterPushToken(userId, token) {
  if (!token) return false;
  await ensurePushTokensTable();
  const pool = await getPool();
  await pool.query(`DELETE FROM user_push_tokens WHERE user_id = ? AND token = ?`, [userId, token.trim()]);
  return true;
}

async function getUserPushTokens(userId) {
  if (!userId) return [];
  try {
    await ensurePushTokensTable();
    const pool = await getPool();
    const [rows] = await pool.query(`SELECT token FROM user_push_tokens WHERE user_id = ?`, [userId]);
    return rows.map((r) => r.token).filter(Boolean);
  } catch {
    return [];
  }
}

module.exports = {
  ensureNotificationsTable,
  ensurePushTokensTable,
  createNotification,
  getUserNotifications,
  markNotificationAsRead,
  markAllNotificationsAsRead,
  getUnreadCount,
  deleteNotification,
  getLandlordUserIdByPostId,
  registerPushToken,
  unregisterPushToken,
  getUserPushTokens,
};
