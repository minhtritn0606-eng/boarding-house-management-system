const { getPool } = require('../config/database');

function isAdmin(req) {
  return req.user?.role === 'admin';
}

async function checkOwnership(req, sql, params) {
  if (!req.user?.id) {
    return { exists: true, allowed: false };
  }
  const pool = await getPool();
  const [rows] = await pool.query(sql, params);
  if (rows.length === 0) {
    return { exists: false, allowed: false };
  }
  if (isAdmin(req)) {
    return { exists: true, allowed: true };
  }
  const ownerUserId = rows[0].user_id;
  return {
    exists: true,
    allowed: ownerUserId != null && Number(ownerUserId) === Number(req.user.id),
  };
}

async function checkPostOwnership(req, postId) {
  return checkOwnership(
    req,
    `SELECT l.user_id
     FROM posts p
     LEFT JOIN landlords l ON p.landlord_id = l.id
     WHERE p.id = ?
     LIMIT 1`,
    [postId]
  );
}

async function checkAppointmentOwnership(req, appointmentId) {
  return checkOwnership(
    req,
    `SELECT l.user_id
     FROM viewing_requests v
     LEFT JOIN posts p ON v.room_id = p.id
     LEFT JOIN rooms r ON v.room_id = r.id
     LEFT JOIN boarding_houses h ON r.boarding_house_id = h.id
     LEFT JOIN landlords l ON l.id = COALESCE(p.landlord_id, v.landlord_id, h.landlord_id)
     WHERE v.id = ?
     LIMIT 1`,
    [appointmentId]
  );
}

async function checkHouseOwnership(req, houseId) {
  return checkOwnership(
    req,
    `SELECT l.user_id
     FROM boarding_houses h
     LEFT JOIN landlords l ON h.landlord_id = l.id
     WHERE h.id = ?
     LIMIT 1`,
    [houseId]
  );
}

async function checkRoomOwnership(req, roomId) {
  return checkOwnership(
    req,
    `SELECT l.user_id
     FROM rooms r
     LEFT JOIN boarding_houses h ON r.boarding_house_id = h.id
     LEFT JOIN landlords l ON h.landlord_id = l.id
     WHERE r.id = ?
     LIMIT 1`,
    [roomId]
  );
}

async function checkTenantOwnership(req, tenantId) {
  return checkOwnership(
    req,
    `SELECT l.user_id
     FROM tenants t
     LEFT JOIN landlords l ON t.landlord_id = l.id
     WHERE t.id = ?
     LIMIT 1`,
    [tenantId]
  );
}

async function checkBillOwnership(req, billId) {
  return checkOwnership(
    req,
    `SELECT l.user_id
     FROM utility_bills b
     LEFT JOIN landlords l ON b.landlord_id = l.id
     WHERE b.id = ?
     LIMIT 1`,
    [billId]
  );
}

async function checkContractOwnership(req, contractId) {
  return checkOwnership(
    req,
    `SELECT l.user_id
     FROM contracts c
     LEFT JOIN rooms r ON c.room_id = r.id
     LEFT JOIN boarding_houses h ON r.boarding_house_id = h.id
     LEFT JOIN landlords l ON h.landlord_id = l.id
     WHERE c.id = ?
     LIMIT 1`,
    [contractId]
  );
}

module.exports = {
  isAdmin,
  checkPostOwnership,
  checkAppointmentOwnership,
  checkHouseOwnership,
  checkRoomOwnership,
  checkTenantOwnership,
  checkBillOwnership,
  checkContractOwnership,
};
