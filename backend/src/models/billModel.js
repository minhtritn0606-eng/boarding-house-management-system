const { getPool } = require('../config/database');

async function ensureBillsTable() {
  const pool = await getPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS utility_bills (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      bill_number VARCHAR(50),
      room_id BIGINT NOT NULL,
      tenant_id BIGINT NOT NULL,
      landlord_id BIGINT NULL,
      month DATE NOT NULL,
      room_fee DECIMAL(12,2) DEFAULT 0.00,
      old_electric_meter INT DEFAULT 0,
      new_electric_meter INT DEFAULT 0,
      electricity_units INT DEFAULT 0,
      electric_rate DECIMAL(10,2) DEFAULT 3500.00,
      electricity_amount DECIMAL(12,2) DEFAULT 0.00,
      old_water_meter INT DEFAULT 0,
      new_water_meter INT DEFAULT 0,
      water_units INT DEFAULT 0,
      water_rate DECIMAL(10,2) DEFAULT 15000.00,
      water_amount DECIMAL(12,2) DEFAULT 0.00,
      internet_fee DECIMAL(10,2) DEFAULT 100000.00,
      trash_fee DECIMAL(10,2) DEFAULT 30000.00,
      service_fee DECIMAL(12,2) DEFAULT 0.00,
      other_fee DECIMAL(12,2) DEFAULT 0.00,
      other_fee_note VARCHAR(255),
      total_amount DECIMAL(12,2) NOT NULL,
      status VARCHAR(50) NOT NULL DEFAULT 'unpaid',
      payment_method VARCHAR(50),
      due_date DATE,
      paid_at TIMESTAMP NULL,
      note TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )
  `);
}

async function createBill(data) {
  await ensureBillsTable();
  const pool = await getPool();

  let targetRoomId = null;
  let targetTenantId = null;

  if (data.roomId && !isNaN(Number(data.roomId))) {
    targetRoomId = Number(data.roomId);
  } else if (data.roomNumber) {
    const cleanNum = String(data.roomNumber).replace(/[^\d]/g, '');
    const houseFilterSql = data.boardingHouseId ? 'AND h.id = ?' : '';
    const roomParams = [
      data.landlordId || 1,
      data.landlordId || 1,
      ...(data.boardingHouseId ? [Number(data.boardingHouseId)] : []),
      `%${String(data.roomNumber).toLowerCase()}%`,
      cleanNum || 0,
    ];
    const [matchingRooms] = await pool.query(
      `SELECT r.id FROM rooms r
       LEFT JOIN boarding_houses h ON r.boarding_house_id = h.id
       WHERE (h.landlord_id = ? OR ? IS NULL)
         ${houseFilterSql}
         AND (LOWER(r.title) LIKE ? OR r.id = ?)
       LIMIT 1`,
      roomParams
    );
    if (matchingRooms.length > 0) {
      targetRoomId = matchingRooms[0].id;
    }
  }

  if (data.tenantId && !isNaN(Number(data.tenantId))) {
    targetTenantId = Number(data.tenantId);
  } else if (targetRoomId) {
    const [contracts] = await pool.query(
      "SELECT tenant_id FROM contracts WHERE room_id = ? AND status = 'active' LIMIT 1",
      [targetRoomId]
    );
    if (contracts.length > 0) {
      targetTenantId = contracts[0].tenant_id;
    }
  }

  if (!targetTenantId && (data.tenantPhone || data.tenantName)) {
    const [tenants] = await pool.query(
      "SELECT id FROM tenants WHERE (phone = ? OR full_name LIKE ?) LIMIT 1",
      [data.tenantPhone || '', `%${data.tenantName || ''}%`]
    );
    if (tenants.length > 0) {
      targetTenantId = tenants[0].id;
    }
  }

  // Fallback trong phạm vi đúng chủ trọ (không bao giờ gán nhầm phòng/khách của chủ trọ khác)
  if (!targetRoomId && data.landlordId) {
    const fallbackParams = [Number(data.landlordId)];
    let fallbackSql =
      'SELECT r.id FROM rooms r JOIN boarding_houses h ON r.boarding_house_id = h.id WHERE h.landlord_id = ?';
    if (data.boardingHouseId) {
      fallbackSql += ' AND h.id = ?';
      fallbackParams.push(Number(data.boardingHouseId));
    }
    fallbackSql += ' ORDER BY r.id ASC LIMIT 1';
    const [firstRoom] = await pool.query(fallbackSql, fallbackParams);
    if (firstRoom.length > 0) targetRoomId = firstRoom[0].id;
  }
  if (!targetTenantId && data.landlordId) {
    const [firstTenant] = await pool.query(
      'SELECT id FROM tenants WHERE landlord_id = ? ORDER BY id ASC LIMIT 1',
      [Number(data.landlordId)]
    );
    if (firstTenant.length > 0) targetTenantId = firstTenant[0].id;
  }

  let monthVal = data.month;
  if (data.year && data.month && !String(data.month).includes('-')) {
    monthVal = `${data.year}-${String(data.month).padStart(2, '0')}-01`;
  } else if (!monthVal) {
    monthVal = '2026-08-01';
  }

  const billNumber = data.billNumber || `BILL-${Date.now().toString().slice(-6)}`;
  const elUnits = data.electricityUnits !== undefined ? Number(data.electricityUnits) : Math.max(0, (Number(data.newElectricMeter) || 0) - (Number(data.oldElectricMeter) || 0));
  const elRate = Number(data.electricRate) || 3500;
  const elAmt = data.electricityAmount !== undefined ? Number(data.electricityAmount) : elUnits * elRate;

  const wUnits = data.waterUnits !== undefined ? Number(data.waterUnits) : Math.max(0, (Number(data.newWaterMeter) || 0) - (Number(data.oldWaterMeter) || 0));
  const wRate = Number(data.waterRate) || 15000;
  const wAmt = data.waterAmount !== undefined ? Number(data.waterAmount) : wUnits * wRate;

  const rFee = Number(data.roomFee) || 0;
  const netFee = Number(data.internetFee) || 0;
  const trFee = Number(data.trashFee) || 0;
  const oFee = Number(data.otherFee) || 0;
  const totAmt = data.totalAmount ? Number(data.totalAmount) : (rFee + elAmt + wAmt + netFee + trFee + oFee);

  const [result] = await pool.query(
    `INSERT INTO utility_bills (
      bill_number, room_id, tenant_id, landlord_id, month,
      room_fee, old_electric_meter, new_electric_meter, electricity_units, electric_rate, electricity_amount,
      old_water_meter, new_water_meter, water_units, water_rate, water_amount,
      internet_fee, trash_fee, other_fee, other_fee_note, total_amount, status, due_date, note
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      billNumber,
      targetRoomId,
      targetTenantId,
      data.landlordId || 1,
      monthVal,
      rFee,
      Number(data.oldElectricMeter) || 0,
      Number(data.newElectricMeter) || 0,
      elUnits,
      elRate,
      elAmt,
      Number(data.oldWaterMeter) || 0,
      Number(data.newWaterMeter) || 0,
      wUnits,
      wRate,
      wAmt,
      netFee,
      trFee,
      oFee,
      data.otherFeeNote || null,
      totAmt,
      data.status || 'unpaid',
      data.dueDate || '2026-08-25',
      data.note || null,
    ]
  );

  return await findBillById(result.insertId);
}

async function findBillById(id) {
  await ensureBillsTable();
  const pool = await getPool();
  const [rows] = await pool.query(
    `SELECT b.*, 
            r.title AS room_title, r.price AS room_price,
            h.id AS boarding_house_id, h.name AS house_name, h.address AS house_address,
            t.full_name AS tenant_name, t.phone AS tenant_phone
     FROM utility_bills b
     LEFT JOIN rooms r ON b.room_id = r.id
     LEFT JOIN boarding_houses h ON r.boarding_house_id = h.id
     LEFT JOIN tenants t ON b.tenant_id = t.id
     WHERE b.id = ?`,
    [id]
  );
  if (rows.length === 0) return null;
  return formatBillRow(rows[0]);
}

async function listBills(filters = {}) {
  await ensureBillsTable();
  const pool = await getPool();

  let query = `
    SELECT b.*, 
           r.title AS room_title, r.price AS room_price,
           h.id AS boarding_house_id, h.name AS house_name, h.address AS house_address,
           t.full_name AS tenant_name, t.phone AS tenant_phone
    FROM utility_bills b
    LEFT JOIN rooms r ON b.room_id = r.id
    LEFT JOIN boarding_houses h ON r.boarding_house_id = h.id
    LEFT JOIN tenants t ON b.tenant_id = t.id
    LEFT JOIN landlords l ON b.landlord_id = l.id
    WHERE 1=1
  `;
  const values = [];

  if (filters.userId) {
    query += ' AND l.user_id = ?';
    values.push(filters.userId);
  } else if (filters.landlordId) {
    query += ' AND b.landlord_id = ?';
    values.push(filters.landlordId);
  }

  if (filters.status) {
    query += ' AND b.status = ?';
    values.push(filters.status);
  }

  query += ' ORDER BY b.id DESC';
  const [rows] = await pool.query(query, values);
  return rows.map(formatBillRow);
}

function parseRoomNumber(title, roomId) {
  if (!title) return roomId ? `P.${roomId}` : 'P.101';
  const t = String(title).trim();

  // 1. Format "SốPhòng - Tiêu đề" (VD: "201 - Phòng 201", "P.101 - Studio", "Ps2 - Q")
  if (t.includes(' - ')) {
    const prefix = t.split(' - ')[0].trim();
    const stripped = prefix.replace(/^Phòng\s+/i, '').trim();
    if (stripped) return stripped;
    if (prefix) return prefix;
  }

  // 2. Format "Phòng 101", "P.102", "Phòng A1"
  const prefixMatch = t.match(/^(?:Phòng\s*)?([A-Za-z0-9._-]+)/i);
  if (prefixMatch && prefixMatch[1]) {
    return prefixMatch[1].trim();
  }

  if (t.length <= 15) {
    return t;
  }

  return roomId ? `P.${roomId}` : t.slice(0, 15);
}

function formatBillRow(row) {
  const monthDate = row.month ? new Date(row.month) : new Date('2026-08-01');
  const roomNum = parseRoomNumber(row.room_title, row.room_id);

  return {
    id: String(row.id),
    billNumber: row.bill_number || `BILL-${row.id}`,
    roomId: row.room_id,
    roomNumber: roomNum,
    roomTitle: row.room_title || '',
    boardingHouseId: row.boarding_house_id != null ? String(row.boarding_house_id) : undefined,
    houseName: row.house_name || '',
    tenantName: row.tenant_name || 'Khách thuê',
    tenantPhone: row.tenant_phone || '0905 888 999',
    month: monthDate.getMonth() + 1,
    year: monthDate.getFullYear(),
    roomFee: row.room_fee != null ? Number(row.room_fee) : 2500000,
    oldElectricMeter: row.old_electric_meter || 0,
    newElectricMeter: row.new_electric_meter || 0,
    electricUsage: row.electricity_units || Math.max(0, (row.new_electric_meter || 0) - (row.old_electric_meter || 0)),
    electricRate: row.electric_rate != null ? Number(row.electric_rate) : 3500,
    electricAmount: row.electricity_amount != null ? Number(row.electricity_amount) : 0,
    oldWaterMeter: row.old_water_meter || 0,
    newWaterMeter: row.new_water_meter || 0,
    waterUsage: row.water_units || Math.max(0, (row.new_water_meter || 0) - (row.old_water_meter || 0)),
    waterRate: row.water_rate != null ? Number(row.water_rate) : 15000,
    waterAmount: row.water_amount != null ? Number(row.water_amount) : 0,
    internetFee: row.internet_fee != null ? Number(row.internet_fee) : 0,
    trashFee: row.trash_fee != null ? Number(row.trash_fee) : 0,
    otherFee: row.other_fee != null ? Number(row.other_fee) : 0,
    otherFeeNote: row.other_fee_note || '',
    totalAmount: row.total_amount != null ? Number(row.total_amount) : 0,
    status: row.status || 'unpaid',
    dueDate: row.due_date ? new Date(row.due_date).toISOString().split('T')[0] : '2026-08-25',
    paidDate: row.paid_at ? new Date(row.paid_at).toISOString().split('T')[0] : undefined,
    paymentMethod: row.payment_method || undefined,
    note: row.note || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function updateBill(id, updates) {
  await ensureBillsTable();
  const pool = await getPool();
  const fields = [];
  const values = [];

  if (updates.status) {
    fields.push('status = ?');
    values.push(updates.status);
    if (updates.status === 'paid') {
      fields.push('paid_at = CURRENT_TIMESTAMP');
    } else {
      fields.push('paid_at = NULL');
    }
  }
  if (updates.paymentMethod !== undefined) {
    fields.push('payment_method = ?');
    values.push(updates.paymentMethod || null);
  }
  if (updates.roomFee !== undefined) {
    fields.push('room_fee = ?');
    values.push(Number(updates.roomFee) || 0);
  }
  if (updates.oldElectricMeter !== undefined) {
    fields.push('old_electric_meter = ?');
    values.push(Number(updates.oldElectricMeter) || 0);
  }
  if (updates.newElectricMeter !== undefined) {
    fields.push('new_electric_meter = ?');
    values.push(Number(updates.newElectricMeter) || 0);
  }
  if (updates.electricityUnits !== undefined || updates.electricUsage !== undefined) {
    fields.push('electricity_units = ?');
    values.push(Number(updates.electricityUnits ?? updates.electricUsage) || 0);
  }
  if (updates.electricRate !== undefined) {
    fields.push('electric_rate = ?');
    values.push(Number(updates.electricRate) || 0);
  }
  if (updates.electricityAmount !== undefined || updates.electricAmount !== undefined) {
    fields.push('electricity_amount = ?');
    values.push(Number(updates.electricityAmount ?? updates.electricAmount) || 0);
  }
  if (updates.oldWaterMeter !== undefined) {
    fields.push('old_water_meter = ?');
    values.push(Number(updates.oldWaterMeter) || 0);
  }
  if (updates.newWaterMeter !== undefined) {
    fields.push('new_water_meter = ?');
    values.push(Number(updates.newWaterMeter) || 0);
  }
  if (updates.waterUnits !== undefined || updates.waterUsage !== undefined) {
    fields.push('water_units = ?');
    values.push(Number(updates.waterUnits ?? updates.waterUsage) || 0);
  }
  if (updates.waterRate !== undefined) {
    fields.push('water_rate = ?');
    values.push(Number(updates.waterRate) || 0);
  }
  if (updates.waterAmount !== undefined) {
    fields.push('water_amount = ?');
    values.push(Number(updates.waterAmount) || 0);
  }
  if (updates.internetFee !== undefined) {
    fields.push('internet_fee = ?');
    values.push(Number(updates.internetFee) || 0);
  }
  if (updates.trashFee !== undefined) {
    fields.push('trash_fee = ?');
    values.push(Number(updates.trashFee) || 0);
  }
  if (updates.otherFee !== undefined) {
    fields.push('other_fee = ?');
    values.push(Number(updates.otherFee) || 0);
  }
  if (updates.otherFeeNote !== undefined) {
    fields.push('other_fee_note = ?');
    values.push(updates.otherFeeNote || null);
  }
  if (updates.dueDate !== undefined) {
    fields.push('due_date = ?');
    values.push(updates.dueDate || null);
  }
  if (updates.totalAmount !== undefined) {
    fields.push('total_amount = ?');
    values.push(Number(updates.totalAmount) || 0);
  }
  if (updates.note !== undefined) {
    fields.push('note = ?');
    values.push(updates.note || null);
  }

  if (fields.length > 0) {
    values.push(id);
    await pool.query(`UPDATE utility_bills SET ${fields.join(', ')} WHERE id = ?`, values);
  }

  return await findBillById(id);
}

async function deleteBill(id) {
  await ensureBillsTable();
  const pool = await getPool();
  await pool.query('DELETE FROM utility_bills WHERE id = ?', [id]);
}

module.exports = {
  createBill,
  findBillById,
  listBills,
  updateBill,
  deleteBill,
};
