const {
  createTenant,
  listTenants,
  updateTenant,
  deleteTenant,
} = require('../models/tenantModel');

const { getPool } = require('../config/database');
const { isAdmin, checkTenantOwnership } = require('../utils/ownershipHelper');

async function createTenantHandler(req, res) {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ message: 'Vui lòng đăng nhập để thêm khách thuê' });
    }
    const pool = await getPool();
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

    const {
      fullName,
      name,
      email,
      phone,
      idCard,
      identityNumber,
      hometown,
      job,
      emergencyContact,
      note,
      notes,
      roomId,
      roomNumber,
      rentStartDate,
      rentEndDate,
      deposit,
      monthlyRent,
      roommates,
    } = req.body;

    const tenantName = fullName || name;
    if (!tenantName) {
      return res.status(400).json({ message: 'Họ tên khách thuê là bắt buộc' });
    }

    const tenant = await createTenant({
      landlordId,
      fullName: tenantName,
      email,
      phone: phone || '0905 111 222',
      idCard: idCard || identityNumber,
      identityNumber: identityNumber || idCard,
      hometown,
      job,
      emergencyContact,
      note: note || notes,
      roomId,
      roomNumber,
      rentStartDate,
      rentEndDate,
      deposit,
      monthlyRent,
      roommates,
    });

    return res.status(201).json({ message: 'Tenant added successfully', tenant });
  } catch (error) {
    return res.status(500).json({ message: 'Could not add tenant', error: error.message });
  }
}

async function updateTenantHandler(req, res) {
  try {
    const tenantId = Number(req.params.id);
    const ownership = await checkTenantOwnership(req, tenantId);
    if (!ownership.exists) {
      return res.status(404).json({ message: 'Tenant not found' });
    }
    if (!ownership.allowed) {
      return res.status(403).json({ message: 'Bạn không có quyền chỉnh sửa khách thuê này' });
    }

    const updatedTenant = await updateTenant(tenantId, req.body);
    return res.status(200).json({ message: 'Tenant updated successfully', tenant: updatedTenant });
  } catch (error) {
    return res.status(500).json({ message: 'Could not update tenant', error: error.message });
  }
}

async function deleteTenantHandler(req, res) {
  try {
    const tenantId = Number(req.params.id);
    const ownership = await checkTenantOwnership(req, tenantId);
    if (!ownership.exists) {
      return res.status(404).json({ message: 'Tenant not found' });
    }
    if (!ownership.allowed) {
      return res.status(403).json({ message: 'Bạn không có quyền xóa khách thuê này' });
    }

    await deleteTenant(tenantId);
    return res.status(200).json({ message: 'Tenant deleted successfully' });
  } catch (error) {
    return res.status(500).json({ message: 'Could not delete tenant', error: error.message });
  }
}

async function listTenantsHandler(req, res) {
  try {
    const userId = isAdmin(req) ? (req.query.userId || undefined) : req.user.id;
    const tenants = await listTenants({ ...req.query, userId });
    return res.status(200).json({ tenants });
  } catch (error) {
    return res.status(500).json({ message: 'Could not fetch tenants', error: error.message });
  }
}

module.exports = {
  createTenantHandler,
  updateTenantHandler,
  deleteTenantHandler,
  listTenantsHandler,
};
