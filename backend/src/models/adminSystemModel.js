const { getPool } = require('../config/database');

let tablesEnsured = false;

async function ensureAdminSystemTables() {
  if (tablesEnsured) return;
  const pool = await getPool();

  // 1. Bảng nhật ký hoạt động & kiểm duyệt Admin/AI
  await pool.query(`
    CREATE TABLE IF NOT EXISTS admin_audit_logs (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      admin_id BIGINT NULL,
      admin_name VARCHAR(150) DEFAULT 'Admin',
      action_type VARCHAR(60) NOT NULL,
      target_type VARCHAR(40) NOT NULL,
      target_id VARCHAR(64) NULL,
      target_label VARCHAR(255) NULL,
      details TEXT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_audit_action (action_type),
      INDEX idx_audit_target (target_type, target_id),
      INDEX idx_audit_created (created_at)
    )
  `);

  // 2. Bảng danh mục loại phòng hệ thống (room_types)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS room_types (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(150) NOT NULL,
      code VARCHAR(80) NOT NULL UNIQUE,
      description VARCHAR(255) NULL,
      is_active TINYINT(1) NOT NULL DEFAULT 1,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  // Tự động di chuyển dữ liệu từ bảng cũ admin_catalog_items (nếu tồn tại) sang room_types và dọn bảng cũ
  try {
    const [oldTables] = await pool.query("SHOW TABLES LIKE 'admin_catalog_items'");
    if (oldTables.length > 0) {
      await pool.query(`
        INSERT IGNORE INTO room_types (name, code, description, is_active)
        SELECT name, code, extra_info, is_active
        FROM admin_catalog_items
        WHERE category_type = 'room_type' AND code IS NOT NULL AND code != ''
      `);
      await pool.query('DROP TABLE IF EXISTS admin_catalog_items');
    }
  } catch {
    // Bỏ qua nếu đã di chuyển trước đó
  }

  // 3. Bổ sung cột is_locked vào bảng users để hỗ trợ khóa/mở khóa tài khoản
  try {
    await pool.query('ALTER TABLE users ADD COLUMN is_locked TINYINT(1) NOT NULL DEFAULT 0');
  } catch {
    // Cột đã tồn tại
  }

  // 4. Mở rộng cột status của posts để hỗ trợ đầy đủ trạng thái kiểm duyệt
  try {
    await pool.query("ALTER TABLE posts MODIFY COLUMN status VARCHAR(32) NOT NULL DEFAULT 'pending'");
  } catch {
    // Bỏ qua nếu đã là VARCHAR hoặc không cần sửa
  }

  // 5. Seed dữ liệu danh mục loại phòng chuẩn nếu bảng đang trống
  const [countRows] = await pool.query('SELECT COUNT(*) AS cnt FROM room_types');
  if (Number(countRows[0]?.cnt || 0) === 0) {
    const seedItems = [
      ['Phòng trọ', 'private', 'Phòng trọ khép kín tiêu chuẩn'],
      ['Căn hộ mini', 'studio', 'Căn hộ mini đầy đủ nội thất'],
      ['Nhà nguyên căn', 'house', 'Nhà nguyên căn cho gia đình hoặc nhóm'],
      ['Phòng ở ghép', 'shared', 'Phòng ở ghép tiết kiệm cho sinh viên'],
    ];

    await pool.query(
      `INSERT IGNORE INTO room_types (name, code, description) VALUES ?`,
      [seedItems]
    );
  }

  tablesEnsured = true;
}

async function logAdminAction({
  adminId = null,
  adminName = 'Admin',
  actionType,
  targetType,
  targetId = null,
  targetLabel = null,
  details = null,
}) {
  try {
    await ensureAdminSystemTables();
    const pool = await getPool();
    await pool.query(
      `INSERT INTO admin_audit_logs (admin_id, admin_name, action_type, target_type, target_id, target_label, details)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        adminId,
        adminName || 'Admin',
        actionType,
        targetType,
        targetId !== null && targetId !== undefined ? String(targetId) : null,
        targetLabel || null,
        details || null,
      ]
    );
  } catch (err) {
    console.warn('Could not write admin audit log:', err.message);
  }
}

module.exports = {
  ensureAdminSystemTables,
  logAdminAction,
};
