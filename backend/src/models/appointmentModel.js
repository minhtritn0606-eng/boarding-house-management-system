const { getPool } = require('../config/database');

async function ensureAppointmentsTable() {
  const pool = await getPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS viewing_requests (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      room_id BIGINT NOT NULL,
      landlord_id BIGINT,
      visitor_name VARCHAR(150) NOT NULL,
      phone VARCHAR(30) NOT NULL,
      viewing_date DATE NOT NULL,
      viewing_time VARCHAR(50) NOT NULL,
      note TEXT,
      status VARCHAR(50) NOT NULL DEFAULT 'pending',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )
  `);

  try {
    await pool.query('ALTER TABLE viewing_requests DROP FOREIGN KEY fk_viewing_requests_room');
  } catch (e) {
    // ignore if not exists
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS notifications (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      user_id BIGINT NOT NULL,
      title VARCHAR(150) NOT NULL,
      message TEXT NOT NULL,
      is_read BOOLEAN DEFAULT FALSE,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);
}

async function createAppointment({ roomId, visitorName, phone, viewingDate, viewingTime, note }) {
  await ensureAppointmentsTable();
  const pool = await getPool();

  // 1. Kiểm tra xem roomId có phải là bài đăng (Post) trên Website không
  let landlordId = null;
  let landlordUserId = null;
  let roomTitle = 'Phòng trọ';

  try {
    const [postRows] = await pool.query(
      `SELECT p.id, p.title, p.landlord_id, 
              COALESCE(l.user_id, u.id, p.landlord_id) AS landlord_user_id
       FROM posts p
       LEFT JOIN landlords l ON p.landlord_id = l.id
       LEFT JOIN users u ON (l.user_id = u.id OR u.phone = p.contact_phone)
       WHERE p.id = ?`,
      [roomId]
    );
    if (postRows.length > 0) {
      landlordId = postRows[0].landlord_id;
      landlordUserId = postRows[0].landlord_user_id;
      roomTitle = postRows[0].title;
    }
  } catch (e) {
    console.warn('Lỗi tìm bài đăng theo roomId:', e.message);
  }

  // 2. Dự phòng kiểm tra bảng rooms nếu không tìm thấy trong posts
  if (!landlordUserId) {
    try {
      const [roomRows] = await pool.query(
        `SELECT r.id, r.title, h.landlord_id, l.user_id AS landlord_user_id, h.address AS house_address
         FROM rooms r
         LEFT JOIN boarding_houses h ON r.boarding_house_id = h.id
         LEFT JOIN landlords l ON h.landlord_id = l.id
         WHERE r.id = ?`,
        [roomId]
      );
      if (roomRows.length > 0) {
        landlordId = roomRows[0].landlord_id;
        landlordUserId = roomRows[0].landlord_user_id;
        roomTitle = roomRows[0].title;
      }
    } catch (e) {}
  }

  const [result] = await pool.query(
    `INSERT INTO viewing_requests (room_id, landlord_id, visitor_name, phone, viewing_date, viewing_time, note, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')`,
    [roomId, landlordId, visitorName, phone, viewingDate, viewingTime, note || null]
  );

  const appointmentId = result.insertId;

  // Gửi thông báo đến chủ trọ
  if (landlordUserId) {
    try {
      const { createNotification } = require('./notificationModel');
      const noteText = note && note.trim() ? ` Ghi chú: ${note.trim()}` : '';
      await createNotification({
        userId: landlordUserId,
        title: 'Lịch hẹn xem phòng mới',
        message: `Khách hàng ${visitorName} (SĐT: ${phone}) vừa đặt lịch xem phòng "${roomTitle}" vào ngày ${viewingDate} (${viewingTime}).${noteText}`,
        type: 'appointment',
        link: '/my-rooms',
      });
    } catch (e) {
      console.warn('Could not insert notification:', e.message);
    }
  }

  return await getAppointmentById(appointmentId);
}

async function getAppointmentById(id) {
  await ensureAppointmentsTable();
  const pool = await getPool();
  const [rows] = await pool.query(
    `SELECT v.*, 
            COALESCE(p.title, r.title, 'Phòng trọ') AS room_title,
            COALESCE(p.price, r.price, 0) AS room_price,
            COALESCE(h.name, p.title, 'Dãy trọ') AS house_name,
            COALESCE(p.address, h.address, '') AS house_address
     FROM viewing_requests v
     LEFT JOIN posts p ON v.room_id = p.id
     LEFT JOIN rooms r ON v.room_id = r.id
     LEFT JOIN boarding_houses h ON r.boarding_house_id = h.id
     WHERE v.id = ?`,
    [id]
  );
  if (rows.length === 0) return null;
  return formatAppointmentRow(rows[0]);
}

async function listAppointments({ landlordId, userId, roomId, status }) {
  await ensureAppointmentsTable();
  const pool = await getPool();

  let query = `
    SELECT v.*, 
           COALESCE(p.title, r.title, 'Phòng trọ') AS room_title,
           COALESCE(p.price, r.price, 0) AS room_price,
           COALESCE(h.name, p.title, 'Dãy trọ') AS house_name,
           COALESCE(p.address, h.address, '') AS house_address,
           u.full_name AS landlord_name, u.phone AS landlord_phone
    FROM viewing_requests v
    LEFT JOIN posts p ON v.room_id = p.id
    LEFT JOIN rooms r ON v.room_id = r.id
    LEFT JOIN boarding_houses h ON r.boarding_house_id = h.id
    LEFT JOIN landlords l ON l.id = COALESCE(p.landlord_id, v.landlord_id, h.landlord_id)
    LEFT JOIN users u ON l.user_id = u.id
    WHERE 1=1
  `;
  const values = [];

  if (userId) {
    query += ` AND (
      l.user_id = ? 
      OR u.id = ? 
      OR v.landlord_id = ? 
      OR v.landlord_id IN (SELECT id FROM landlords WHERE user_id = ?)
    )`;
    values.push(userId, userId, userId, userId);
  } else if (landlordId) {
    query += ' AND (l.id = ? OR v.landlord_id = ?)';
    values.push(landlordId, landlordId);
  }

  if (roomId) {
    query += ' AND v.room_id = ?';
    values.push(roomId);
  }

  if (status && status !== 'all') {
    query += ' AND v.status = ?';
    values.push(status);
  }

  query += ' ORDER BY v.created_at DESC';

  const [rows] = await pool.query(query, values);

  const uniqueRows = [];
  const seenIds = new Set();
  for (const row of rows) {
    if (!seenIds.has(row.id)) {
      seenIds.add(row.id);
      uniqueRows.push(row);
    }
  }

  return uniqueRows.map(formatAppointmentRow);
}

async function updateAppointmentStatus(id, status, extra = {}) {
  await ensureAppointmentsTable();
  const pool = await getPool();
  const fields = ['status = ?'];
  const values = [status];

  if (extra.viewingDate && typeof extra.viewingDate === 'string' && extra.viewingDate.trim()) {
    fields.push('viewing_date = ?');
    values.push(extra.viewingDate.trim());
  }
  if (extra.viewingTime && typeof extra.viewingTime === 'string' && extra.viewingTime.trim()) {
    fields.push('viewing_time = ?');
    values.push(extra.viewingTime.trim());
  }
  if (extra.note !== undefined && extra.note !== null) {
    fields.push('note = ?');
    values.push(String(extra.note).trim());
  }

  values.push(id);
  await pool.query(`UPDATE viewing_requests SET ${fields.join(', ')} WHERE id = ?`, values);
  return await getAppointmentById(id);
}

async function deleteAppointment(id) {
  await ensureAppointmentsTable();
  const pool = await getPool();
  await pool.query('DELETE FROM viewing_requests WHERE id = ?', [id]);
}

function formatViewingDate(val) {
  if (!val) return '';
  if (typeof val === 'string') return val.split('T')[0];
  if (val instanceof Date) {
    const year = val.getFullYear();
    const month = String(val.getMonth() + 1).padStart(2, '0');
    const day = String(val.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
  return String(val);
}

function formatAppointmentRow(row) {
  return {
    id: row.id,
    roomId: row.room_id,
    roomTitle: row.room_title || 'Phòng trọ',
    roomPrice: row.room_price ? Number(row.room_price) : 0,
    houseName: row.house_name || 'Dãy trọ',
    houseAddress: row.house_address || '',
    visitorName: row.visitor_name,
    phone: row.phone,
    viewingDate: formatViewingDate(row.viewing_date),
    viewingTime: row.viewing_time,
    note: row.note || '',
    status: row.status || 'pending',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

module.exports = {
  ensureAppointmentsTable,
  createAppointment,
  getAppointmentById,
  listAppointments,
  updateAppointmentStatus,
  deleteAppointment,
};
