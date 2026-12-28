const { getPool } = require('../config/database');
const { extractDaNangDistrict } = require('../utils/districtHelper');

async function ensureHousesTable() {
  const pool = await getPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS boarding_houses (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      landlord_id BIGINT NOT NULL,
      name VARCHAR(150) NOT NULL,
      address VARCHAR(255) NOT NULL,
      image_url LONGTEXT DEFAULT NULL,
      description TEXT DEFAULT NULL,
      city VARCHAR(100) NOT NULL DEFAULT 'Đà Nẵng',
      district VARCHAR(100) DEFAULT NULL,
      ward VARCHAR(100) DEFAULT NULL,
      latitude DECIMAL(10, 8) DEFAULT NULL,
      longitude DECIMAL(11, 8) DEFAULT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB AUTO_INCREMENT=300001 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
}

async function createHouse({ landlordId, name, address, city, district, description }) {
  await ensureHousesTable();
  const pool = await getPool();
  const resolvedDistrict = district || extractDaNangDistrict(address);
  const [result] = await pool.query(
    'INSERT INTO boarding_houses (landlord_id, name, address, city, district, description) VALUES (?, ?, ?, ?, ?, ?)',
    [landlordId, name, address, city, resolvedDistrict, description || null]
  );

  return {
    id: result.insertId,
    landlordId,
    name,
    address,
    city,
    district: resolvedDistrict,
    description,
  };
}

async function findHouseById(id) {
  await ensureHousesTable();
  const pool = await getPool();
  const [rows] = await pool.query('SELECT * FROM boarding_houses WHERE id = ?', [id]);
  if (rows.length === 0) {
    return null;
  }

  const row = rows[0];
  return {
    id: row.id,
    landlordId: row.landlord_id,
    name: row.name,
    address: row.address,
    city: row.city,
    district: row.district || extractDaNangDistrict(row.address),
    description: row.description,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function findHousesByLandlord(landlordId) {
  await ensureHousesTable();
  const pool = await getPool();
  const [rows] = await pool.query('SELECT * FROM boarding_houses WHERE landlord_id = ?', [landlordId]);
  return rows.map((row) => ({
    id: row.id,
    landlordId: row.landlord_id,
    name: row.name,
    address: row.address,
    city: row.city,
    district: row.district || extractDaNangDistrict(row.address),
    description: row.description,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
}

async function updateHouse(id, updates) {
  await ensureHousesTable();
  const pool = await getPool();
  const fields = [];
  const values = [];

  if (updates.name) {
    fields.push('name = ?');
    values.push(updates.name);
  }
  if (updates.address) {
    fields.push('address = ?');
    values.push(updates.address);
    if (!updates.district) {
      fields.push('district = ?');
      values.push(extractDaNangDistrict(updates.address));
    }
  }
  if (updates.city) {
    fields.push('city = ?');
    values.push(updates.city);
  }
  if (updates.district) {
    fields.push('district = ?');
    values.push(updates.district);
  }
  if (updates.description !== undefined) {
    fields.push('description = ?');
    values.push(updates.description);
  }

  if (fields.length === 0) {
    return await findHouseById(id);
  }

  values.push(id);
  await pool.query(`UPDATE boarding_houses SET ${fields.join(', ')} WHERE id = ?`, values);
  return await findHouseById(id);
}

async function deleteHouse(id) {
  await ensureHousesTable();
  const pool = await getPool();
  try {
    await pool.query('DELETE FROM house_utility_settings WHERE house_id = ?', [id]);
  } catch (e) {}
  await pool.query('DELETE FROM boarding_houses WHERE id = ?', [id]);
}

async function ensureHouseUtilitySettingsTable() {
  const pool = await getPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS house_utility_settings (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      house_id BIGINT NOT NULL UNIQUE,
      electric_rate DECIMAL(10,2) DEFAULT 3500.00,
      water_rate DECIMAL(10,2) DEFAULT 15000.00,
      water_unit VARCHAR(16) DEFAULT 'm3',
      internet_fee DECIMAL(10,2) DEFAULT 100000.00,
      trash_fee DECIMAL(10,2) DEFAULT 30000.00,
      internet_unit VARCHAR(16) DEFAULT 'room',
      trash_unit VARCHAR(16) DEFAULT 'room',
      payment_due_day INT DEFAULT 25,
      notification_prefs TEXT DEFAULT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_house_id (house_id)
    )
  `);
  try {
    await pool.query('ALTER TABLE house_utility_settings ADD COLUMN payment_due_day INT DEFAULT 25');
  } catch (e) {
    // Column already exists
  }
  try {
    await pool.query('ALTER TABLE house_utility_settings ADD COLUMN notification_prefs TEXT DEFAULT NULL');
  } catch (e) {
    // Column already exists
  }
  try {
    await pool.query("ALTER TABLE house_utility_settings ADD COLUMN water_unit VARCHAR(16) DEFAULT 'm3'");
  } catch (e) {
    // Column already exists
  }
  try {
    await pool.query("ALTER TABLE house_utility_settings ADD COLUMN internet_unit VARCHAR(16) DEFAULT 'room'");
  } catch (e) {
    // Column already exists
  }
  try {
    await pool.query("ALTER TABLE house_utility_settings ADD COLUMN trash_unit VARCHAR(16) DEFAULT 'room'");
  } catch (e) {
    // Column already exists
  }
}

async function getHouseUtilitySettings(houseId) {
  await ensureHouseUtilitySettingsTable();
  const pool = await getPool();
  const [rows] = await pool.query(
    'SELECT * FROM house_utility_settings WHERE house_id = ?',
    [houseId]
  );
  if (rows.length === 0) {
    return {
      houseId: Number(houseId),
      electricRate: 3500,
      waterRate: 15000,
      waterUnit: 'm3',
      internetFee: 100000,
      trashFee: 30000,
      internetUnit: 'room',
      trashUnit: 'room',
      paymentDueDay: 25,
      notificationPrefs: null,
    };
  }
  const r = rows[0];
  let parsedPrefs = null;
  if (r.notification_prefs) {
    try {
      parsedPrefs = typeof r.notification_prefs === 'string'
        ? JSON.parse(r.notification_prefs)
        : r.notification_prefs;
    } catch {
      parsedPrefs = null;
    }
  }
  return {
    id: r.id,
    houseId: r.house_id,
    electricRate: r.electric_rate != null ? Number(r.electric_rate) : 3500,
    waterRate: r.water_rate != null ? Number(r.water_rate) : 15000,
    waterUnit: r.water_unit === 'person' ? 'person' : 'm3',
    internetFee: r.internet_fee != null ? Number(r.internet_fee) : 100000,
    trashFee: r.trash_fee != null ? Number(r.trash_fee) : 30000,
    internetUnit: r.internet_unit === 'person' ? 'person' : 'room',
    trashUnit: r.trash_unit === 'person' ? 'person' : 'room',
    paymentDueDay: r.payment_due_day != null ? Number(r.payment_due_day) : 25,
    notificationPrefs: parsedPrefs,
    updatedAt: r.updated_at,
  };
}

async function saveHouseUtilitySettings(houseId, settings) {
  await ensureHouseUtilitySettingsTable();
  const pool = await getPool();
  const current = await getHouseUtilitySettings(houseId);

  const electricRate = settings.electricRate !== undefined ? Number(settings.electricRate) : current.electricRate;
  const waterRate = settings.waterRate !== undefined ? Number(settings.waterRate) : current.waterRate;
  const waterUnit = settings.waterUnit !== undefined
    ? (settings.waterUnit === 'person' ? 'person' : 'm3')
    : current.waterUnit;
  const internetFee = settings.internetFee !== undefined ? Number(settings.internetFee) : current.internetFee;
  const trashFee = settings.trashFee !== undefined ? Number(settings.trashFee) : current.trashFee;
  const internetUnit = settings.internetUnit !== undefined
    ? (settings.internetUnit === 'person' ? 'person' : 'room')
    : current.internetUnit;
  const trashUnit = settings.trashUnit !== undefined
    ? (settings.trashUnit === 'person' ? 'person' : 'room')
    : current.trashUnit;
  const rawDueDay = settings.paymentDueDay !== undefined ? Number(settings.paymentDueDay) : current.paymentDueDay;
  const paymentDueDay = Math.min(31, Math.max(1, isNaN(rawDueDay) ? 25 : Math.floor(rawDueDay)));

  const nextPrefs = settings.notificationPrefs !== undefined
    ? settings.notificationPrefs
    : current.notificationPrefs;
  const prefsJson = nextPrefs ? JSON.stringify(nextPrefs) : null;

  await pool.query(
    `INSERT INTO house_utility_settings (house_id, electric_rate, water_rate, water_unit, internet_fee, trash_fee, internet_unit, trash_unit, payment_due_day, notification_prefs)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       electric_rate = VALUES(electric_rate),
       water_rate = VALUES(water_rate),
       water_unit = VALUES(water_unit),
       internet_fee = VALUES(internet_fee),
       trash_fee = VALUES(trash_fee),
       internet_unit = VALUES(internet_unit),
       trash_unit = VALUES(trash_unit),
       payment_due_day = VALUES(payment_due_day),
       notification_prefs = VALUES(notification_prefs),
       updated_at = CURRENT_TIMESTAMP`,
    [houseId, electricRate, waterRate, waterUnit, internetFee, trashFee, internetUnit, trashUnit, paymentDueDay, prefsJson]
  );

  return await getHouseUtilitySettings(houseId);
}

async function listAllHouses(filters = {}) {
  await ensureHousesTable();
  const pool = await getPool();

  let query = `
    SELECT h.*, 
           COUNT(r.id) AS total_rooms,
           u.full_name AS owner_name, u.email AS owner_email, u.phone AS owner_phone
    FROM boarding_houses h
    LEFT JOIN rooms r ON h.id = r.boarding_house_id
    LEFT JOIN landlords l ON h.landlord_id = l.id
    LEFT JOIN users u ON l.user_id = u.id
    WHERE 1=1
  `;
  const values = [];

  if (filters.userId) {
    query += ' AND l.user_id = ?';
    values.push(filters.userId);
  } else if (filters.landlordId) {
    query += ' AND h.landlord_id = ?';
    values.push(filters.landlordId);
  }

  query += ' GROUP BY h.id ORDER BY h.id ASC';

  const [rows] = await pool.query(query, values);
  return rows.map((row) => ({
    id: String(row.id),
    name: row.name,
    address: row.address,
    city: row.city,
    district: row.district || extractDaNangDistrict(row.address),
    description: row.description || '',
    totalRooms: Number(row.total_rooms) || 0,
    ownerName: row.owner_name || 'Chủ trọ',
    ownerEmail: row.owner_email || 'nam.owner@example.com',
    ownerPhone: row.owner_phone || '0905 888 999',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
}

module.exports = {
  createHouse,
  findHouseById,
  findHousesByLandlord,
  listAllHouses,
  updateHouse,
  deleteHouse,
  getHouseUtilitySettings,
  saveHouseUtilitySettings,
};
