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

  // 2. Bảng danh mục hệ thống (Loại phòng, Tiện ích, Khu vực Đà Nẵng)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS admin_catalog_items (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      category_type ENUM('room_type', 'amenity', 'location') NOT NULL,
      name VARCHAR(150) NOT NULL,
      code VARCHAR(80) NULL,
      parent_name VARCHAR(150) NULL,
      extra_info VARCHAR(255) NULL,
      is_active TINYINT(1) NOT NULL DEFAULT 1,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_catalog_type (category_type)
    )
  `);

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

  // 5. Seed dữ liệu chuẩn Đà Nẵng nếu bảng danh mục đang trống
  const [countRows] = await pool.query('SELECT COUNT(*) AS cnt FROM admin_catalog_items');
  if (Number(countRows[0]?.cnt || 0) === 0) {
    const seedItems = [
      // Danh mục phòng
      ['room_type', 'Phòng trọ', 'private', null, 'Phòng trọ khép kín tiêu chuẩn'],
      ['room_type', 'Căn hộ mini', 'studio', null, 'Căn hộ mini đầy đủ nội thất'],
      ['room_type', 'Nhà nguyên căn', 'house', null, 'Nhà nguyên căn cho gia đình hoặc nhóm'],
      ['room_type', 'Phòng ở ghép', 'shared', null, 'Phòng ở ghép tiết kiệm cho sinh viên'],
      // Danh mục tiện ích
      ['amenity', 'Máy lạnh', 'ac', null, 'Điều hòa nhiệt độ'],
      ['amenity', 'Máy giặt', 'washer', null, 'Máy giặt chung hoặc riêng'],
      ['amenity', 'Wifi', 'wifi', null, 'Internet tốc độ cao'],
      ['amenity', 'Nhà vệ sinh riêng', 'private_wc', null, 'Khép kín trong phòng'],
      ['amenity', 'Chỗ để xe', 'parking', null, 'Khu vực để xe an toàn'],
      ['amenity', 'Nội thất', 'furniture', null, 'Giường, tủ, bàn học cơ bản'],
      // Khu vực Đà Nẵng
      ['location', 'Quận Hải Châu', 'hai-chau', 'TP. Đà Nẵng', 'Hải Châu 1, Hải Châu 2, Thạch Thang, Hòa Cường Bắc, Hòa Cường Nam'],
      ['location', 'Quận Thanh Khê', 'thanh-khe', 'TP. Đà Nẵng', 'Thanh Khê Đông, Thanh Khê Tây, An Khê, Hòa Khê, Vĩnh Trung'],
      ['location', 'Quận Liên Chiểu', 'lien-chieu', 'TP. Đà Nẵng', 'Hòa Khánh Bắc, Hòa Khánh Nam, Hòa Minh, Hòa Hiệp Bắc, Hòa Hiệp Nam'],
      ['location', 'Quận Sơn Trà', 'son-tra', 'TP. Đà Nẵng', 'An Hải Bắc, An Hải Tây, An Hải Đông, Phước Mỹ, Mân Thái, Thọ Quang'],
      ['location', 'Quận Ngũ Hành Sơn', 'ngu-hanh-son', 'TP. Đà Nẵng', 'Mỹ An, Khuê Mỹ, Hòa Hải, Hòa Quý'],
      ['location', 'Quận Cẩm Lệ', 'cam-le', 'TP. Đà Nẵng', 'Khuê Trung, Hòa Thọ Đông, Hòa Thọ Tây, Hòa An, Hòa Phát, Hòa Xuân'],
      ['location', 'Huyện Hòa Vang', 'hoa-vang', 'TP. Đà Nẵng', 'Hòa Châu, Hòa Tiến, Hòa Phước, Hòa Phong, Hòa Nhơn'],
    ];

    await pool.query(
      `INSERT INTO admin_catalog_items (category_type, name, code, parent_name, extra_info) VALUES ?`,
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
