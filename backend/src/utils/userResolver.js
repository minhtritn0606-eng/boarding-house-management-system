/**
 * Xác thực tài khoản đang đăng nhập tồn tại hợp lệ trong CSDL MySQL
 * Tránh lỗi foreign key constraint (fk_landlords_user) và tuyệt đối KHÔNG tự fallback sang tài khoản khác
 */
async function resolveValidUser(pool, userPayload) {
  if (!userPayload || (!userPayload.id && !userPayload.email)) {
    return null;
  }

  // 1. Kiểm tra ID từ token nếu có
  if (userPayload.id) {
    try {
      const [uRows] = await pool.query(
        'SELECT id, phone, full_name, email, role FROM users WHERE id = ? LIMIT 1',
        [userPayload.id]
      );
      if (uRows.length > 0) return uRows[0];
    } catch {}
  }

  // 2. Thử tìm bằng email từ token
  if (userPayload.email) {
    try {
      const [uRows] = await pool.query(
        'SELECT id, phone, full_name, email, role FROM users WHERE LOWER(email) = ? LIMIT 1',
        [String(userPayload.email).toLowerCase()]
      );
      if (uRows.length > 0) return uRows[0];
    } catch {}
  }

  return null;
}

/**
 * Tìm hoặc tạo duy nhất 1 bản ghi landlords cho user_id (chống trùng lặp khi có race condition với UNIQUE(user_id))
 */
async function ensureLandlordRecord(db, { userId, companyName = 'Chủ trọ', address = 'TP. Đà Nẵng' }) {
  const [existing] = await db.query('SELECT id FROM landlords WHERE user_id = ? ORDER BY id ASC LIMIT 1', [userId]);
  if (existing.length > 0) {
    return existing[0].id;
  }

  try {
    const [lRes] = await db.query(
      'INSERT INTO landlords (user_id, company_name, address) VALUES (?, ?, ?)',
      [userId, companyName || 'Chủ trọ', address || 'TP. Đà Nẵng']
    );
    return lRes.insertId;
  } catch (err) {
    if (err && (err.code === 'ER_DUP_ENTRY' || err.errno === 1062)) {
      const [retry] = await db.query('SELECT id FROM landlords WHERE user_id = ? ORDER BY id ASC LIMIT 1', [userId]);
      if (retry.length > 0) {
        return retry[0].id;
      }
    }
    throw err;
  }
}

module.exports = {
  resolveValidUser,
  ensureLandlordRecord,
};
