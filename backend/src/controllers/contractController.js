const {
  createContract,
  cancelContract,
} = require('../models/contractModel');
const { findRoomById } = require('../models/roomModel');
const { findTenantById } = require('../models/tenantModel');
const { getPool } = require('../config/database');
const { resolveValidUser } = require('../utils/userResolver');
const { isAdmin, checkContractOwnership } = require('../utils/ownershipHelper');

async function createContractHandler(req, res) {
  try {
    const pool = await getPool();
    const currentUser = await resolveValidUser(pool, req.user);
    const userId = currentUser.id;
    const [landlords] = await pool.query('SELECT id FROM landlords WHERE user_id = ?', [userId]);
    let landlordId;
    if (landlords.length > 0) {
      landlordId = landlords[0].id;
    } else {
      const [lRes] = await pool.query(
        'INSERT INTO landlords (user_id, company_name, address) VALUES (?, ?, ?)',
        [userId, 'Chủ trọ', 'Đà Nẵng']
      );
      landlordId = lRes.insertId;
    }

    const { tenantId, roomId, startDate, endDate, rentAmount } = req.body;

    if (!tenantId || !roomId || !startDate || !endDate || rentAmount === undefined) {
      return res.status(400).json({ message: 'tenantId, roomId, startDate, endDate, and rentAmount are required' });
    }

    const room = await findRoomById(Number(roomId));
    if (!room) {
      return res.status(404).json({ message: 'Room not found' });
    }

    const tenant = await findTenantById(Number(tenantId));
    if (!tenant) {
      return res.status(404).json({ message: 'Tenant not found' });
    }

    const contract = await createContract({
      landlordId,
      tenantId: Number(tenantId),
      roomId: Number(roomId),
      startDate,
      endDate,
      rentAmount,
    });
    return res.status(201).json({ message: 'Contract created successfully', contract });
  } catch (error) {
    return res.status(500).json({ message: 'Could not create contract', error: error.message });
  }
}

async function cancelContractHandler(req, res) {
  try {
    const contractId = Number(req.params.id);
    const ownership = await checkContractOwnership(req, contractId);
    if (!ownership.exists) {
      return res.status(404).json({ message: 'Contract not found' });
    }
    if (!ownership.allowed) {
      return res.status(403).json({ message: 'Bạn không có quyền hủy hợp đồng này' });
    }

    const cancelled = await cancelContract(contractId);
    return res.status(200).json({ message: 'Contract cancelled successfully', contract: cancelled });
  } catch (error) {
    return res.status(500).json({ message: 'Could not cancel contract', error: error.message });
  }
}

async function listContractsHandler(req, res) {
  try {
    const pool = await getPool();
    let sql = `
      SELECT c.*, 
             r.title AS room_title, r.price AS room_price,
             t.full_name AS tenant_name, t.phone AS tenant_phone,
             h.name AS house_name
      FROM contracts c
      LEFT JOIN rooms r ON c.room_id = r.id
      LEFT JOIN tenants t ON c.tenant_id = t.id
      LEFT JOIN boarding_houses h ON r.boarding_house_id = h.id
      LEFT JOIN landlords l ON h.landlord_id = l.id
      WHERE 1=1
    `;
    const params = [];
    if (!isAdmin(req)) {
      sql += ' AND l.user_id = ?';
      params.push(req.user.id);
    }
    sql += ' ORDER BY c.id DESC';
    const [rows] = await pool.query(sql, params);
    return res.status(200).json({ contracts: rows });
  } catch (error) {
    return res.status(500).json({ message: 'Could not fetch contracts', error: error.message });
  }
}

module.exports = {
  createContractHandler,
  cancelContractHandler,
  listContractsHandler,
};
