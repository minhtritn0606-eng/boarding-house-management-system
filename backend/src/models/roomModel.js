const { getPool } = require('../config/database');
const { syncRoomAmenities } = require('./amenityModel');

async function ensureRoomsTable() {
  const pool = await getPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS rooms (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      boarding_house_id BIGINT NOT NULL,
      title VARCHAR(255) NOT NULL,
      description TEXT,
      price DECIMAL(12,2) NOT NULL,
      area DECIMAL(8,2) DEFAULT NULL,
      floor INT DEFAULT 1,
      room_type VARCHAR(100) NOT NULL DEFAULT 'standard',
      status VARCHAR(50) NOT NULL DEFAULT 'available',
      is_published BOOLEAN NOT NULL DEFAULT TRUE,
      available_from DATE DEFAULT NULL,
      amenities TEXT DEFAULT NULL,
      note TEXT DEFAULT NULL,
      electric_rate DECIMAL(10,2) DEFAULT NULL,
      water_rate DECIMAL(10,2) DEFAULT NULL,
      internet_fee DECIMAL(10,2) DEFAULT NULL,
      trash_fee DECIMAL(10,2) DEFAULT NULL,
      initial_electric_meter INT NOT NULL DEFAULT 0,
      initial_water_meter INT NOT NULL DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )
  `);

  try {
    const [cols] = await pool.query("SHOW COLUMNS FROM rooms LIKE 'electric_rate'");
    if (cols.length === 0) {
      await pool.query(`
        ALTER TABLE rooms
        ADD COLUMN electric_rate DECIMAL(10,2) DEFAULT NULL,
        ADD COLUMN water_rate DECIMAL(10,2) DEFAULT NULL,
        ADD COLUMN internet_fee DECIMAL(10,2) DEFAULT NULL,
        ADD COLUMN trash_fee DECIMAL(10,2) DEFAULT NULL
      `);
    }
  } catch (err) {}

  try {
    const [meterCols] = await pool.query("SHOW COLUMNS FROM rooms LIKE 'initial_electric_meter'");
    if (meterCols.length === 0) {
      await pool.query(`
        ALTER TABLE rooms
        ADD COLUMN initial_electric_meter INT NOT NULL DEFAULT 0,
        ADD COLUMN initial_water_meter INT NOT NULL DEFAULT 0
      `);
    }
  } catch (err) {}
  // Table rooms is ensured for internal management
}

let _hasRoomAmenitiesCol = null;
async function hasRoomAmenitiesCol(pool) {
  if (_hasRoomAmenitiesCol !== null) return _hasRoomAmenitiesCol;
  try {
    const [cols] = await pool.query("SHOW COLUMNS FROM rooms LIKE 'amenities'");
    _hasRoomAmenitiesCol = cols.length > 0;
  } catch (e) {
    _hasRoomAmenitiesCol = false;
  }
  return _hasRoomAmenitiesCol;
}

async function createRoom({
  boardingHouseId,
  title,
  description,
  price,
  roomType = 'standard',
  area,
  floor = 1,
  amenities,
  images = [],
  isPublished = false,
  electricRate = null,
  waterRate = null,
  internetFee = null,
  trashFee = null,
  initialElectricMeter = 0,
  initialWaterMeter = 0,
}) {
  await ensureRoomsTable();
  const pool = await getPool();
  const hasAmenitiesCol = await hasRoomAmenitiesCol(pool);
  const safeInitElectric = Math.max(0, Math.round(Number(initialElectricMeter) || 0));
  const safeInitWater = Math.max(0, Math.round(Number(initialWaterMeter) || 0));

  let result;
  if (hasAmenitiesCol) {
    [result] = await pool.query(
      `INSERT INTO rooms (
        boarding_house_id, title, description, price, room_type, area, floor, amenities, is_published,
        electric_rate, water_rate, internet_fee, trash_fee, initial_electric_meter, initial_water_meter
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        boardingHouseId,
        title,
        description || null,
        price,
        roomType,
        area || null,
        floor || 1,
        Array.isArray(amenities) ? amenities.join(', ') : amenities || null,
        isPublished ? 1 : 0,
        electricRate != null ? Number(electricRate) : null,
        waterRate != null ? Number(waterRate) : null,
        internetFee != null ? Number(internetFee) : null,
        trashFee != null ? Number(trashFee) : null,
        safeInitElectric,
        safeInitWater,
      ]
    );
  } else {
    [result] = await pool.query(
      `INSERT INTO rooms (
        boarding_house_id, title, description, price, room_type, area, floor, is_published,
        electric_rate, water_rate, internet_fee, trash_fee, initial_electric_meter, initial_water_meter
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        boardingHouseId,
        title,
        description || null,
        price,
        roomType,
        area || null,
        floor || 1,
        isPublished ? 1 : 0,
        electricRate != null ? Number(electricRate) : null,
        waterRate != null ? Number(waterRate) : null,
        internetFee != null ? Number(internetFee) : null,
        trashFee != null ? Number(trashFee) : null,
        safeInitElectric,
        safeInitWater,
      ]
    );
  }

  const roomId = result.insertId;

  if (amenities) {
    await syncRoomAmenities(roomId, amenities).catch(() => {});
  }

  return await findRoomById(roomId);
}

async function findRoomById(id) {
  await ensureRoomsTable();
  const pool = await getPool();
  const [rows] = await pool.query(
    `SELECT r.*, 
            h.name AS house_name, h.address AS house_address, h.city AS house_city, h.district AS house_district,
            h.latitude AS latitude, h.longitude AS longitude,
            u.full_name AS owner_name, u.email AS owner_email, u.phone AS owner_phone,
            t.id AS tenant_id, t.full_name AS tenant_name, t.phone AS tenant_phone
     FROM rooms r 
     LEFT JOIN boarding_houses h ON r.boarding_house_id = h.id 
     LEFT JOIN landlords l ON h.landlord_id = l.id
     LEFT JOIN users u ON l.user_id = u.id
     LEFT JOIN contracts c ON r.id = c.room_id AND c.status = 'active'
     LEFT JOIN tenants t ON c.tenant_id = t.id
     WHERE r.id = ?`,
    [id]
  );
  if (rows.length === 0) {
    return null;
  }

  const row = rows[0];

  const images = [];

  // Lấy tiện ích trực tiếp từ bảng chuẩn hóa room_amenities
  let relAmenities = [];
  try {
    const [aRows] = await pool.query(
      'SELECT a.name FROM room_amenities ra JOIN amenities a ON ra.amenity_id = a.id WHERE ra.room_id = ? ORDER BY a.id ASC',
      [id]
    );
    if (aRows.length > 0) {
      relAmenities = aRows.map((r) => r.name);
    }
  } catch (e) {}

  const finalAmenities = relAmenities.length > 0
    ? relAmenities
    : (row.amenities ? row.amenities.split(',').map((s) => s.trim()).filter(Boolean) : []);

  return {
    id: row.id,
    boardingHouseId: row.boarding_house_id,
    title: row.title,
    description: row.description || '',
    price: Number(row.price),
    roomType: row.room_type || 'private',
    status: row.status || 'available',
    isPublished: Boolean(row.is_published),
    houseName: row.house_name || 'Dãy trọ chính',
    address: row.house_address || 'Đà Nẵng',
    city: row.house_city || 'Đà Nẵng',
    district: row.house_district || 'Liên Chiểu',
    latitude: row.latitude != null ? Number(row.latitude) : undefined,
    longitude: row.longitude != null ? Number(row.longitude) : undefined,
    area: Number(row.area) || 20,
    floor: row.floor || 1,
    amenities: finalAmenities,
    ownerName: row.owner_name || 'Chủ trọ',
    ownerEmail: row.owner_email || 'nam.owner@example.com',
    contact: row.owner_phone || '0905 888 999',
    tenantId: row.tenant_id ? String(row.tenant_id) : undefined,
    tenantName: row.tenant_name || (row.status === 'rented' ? 'Khách thuê' : undefined),
    tenantPhone: row.tenant_phone || undefined,
    images,
    electricRate: row.electric_rate != null ? Number(row.electric_rate) : undefined,
    waterRate: row.water_rate != null ? Number(row.water_rate) : undefined,
    internetFee: row.internet_fee != null ? Number(row.internet_fee) : undefined,
    trashFee: row.trash_fee != null ? Number(row.trash_fee) : undefined,
    initialElectricMeter: row.initial_electric_meter != null ? Number(row.initial_electric_meter) : 0,
    initialWaterMeter: row.initial_water_meter != null ? Number(row.initial_water_meter) : 0,
    postedDate: row.created_at ? new Date(row.created_at).toISOString().split('T')[0] : '2026-08-01',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function updateRoom(id, updates) {
  await ensureRoomsTable();
  const pool = await getPool();
  const fields = [];
  const values = [];

  if (updates.title) {
    fields.push('title = ?');
    values.push(updates.title);
  }
  if (updates.description !== undefined || updates.note !== undefined) {
    fields.push('description = ?');
    values.push(updates.description !== undefined ? updates.description : updates.note);
  }
  if (updates.price !== undefined) {
    fields.push('price = ?');
    values.push(updates.price);
  }
  if (updates.roomType) {
    fields.push('room_type = ?');
    values.push(updates.roomType);
  }
  if (updates.status) {
    fields.push('status = ?');
    values.push(updates.status);

    if (updates.status === 'available') {
      try {
        await pool.query("UPDATE contracts SET status = 'cancelled' WHERE room_id = ? AND status = 'active'", [id]);
      } catch (err) {
        console.warn('Could not cancel active contracts for available room:', err.message);
      }
    }
  }
  if (updates.isPublished !== undefined) {
    fields.push('is_published = ?');
    values.push(updates.isPublished);
  }
  if (updates.area !== undefined) {
    fields.push('area = ?');
    values.push(updates.area);
  }
  if (updates.floor !== undefined) {
    fields.push('floor = ?');
    values.push(updates.floor);
  }
  if (updates.electricRate !== undefined) {
    fields.push('electric_rate = ?');
    values.push(updates.electricRate != null ? Number(updates.electricRate) : null);
  }
  if (updates.waterRate !== undefined) {
    fields.push('water_rate = ?');
    values.push(updates.waterRate != null ? Number(updates.waterRate) : null);
  }
  if (updates.internetFee !== undefined) {
    fields.push('internet_fee = ?');
    values.push(updates.internetFee != null ? Number(updates.internetFee) : null);
  }
  if (updates.trashFee !== undefined) {
    fields.push('trash_fee = ?');
    values.push(updates.trashFee != null ? Number(updates.trashFee) : null);
  }
  if (updates.initialElectricMeter !== undefined) {
    fields.push('initial_electric_meter = ?');
    values.push(Math.max(0, Math.round(Number(updates.initialElectricMeter) || 0)));
  }
  if (updates.initialWaterMeter !== undefined) {
    fields.push('initial_water_meter = ?');
    values.push(Math.max(0, Math.round(Number(updates.initialWaterMeter) || 0)));
  }
  if (updates.amenities !== undefined) {
    const hasAmenitiesCol = await hasRoomAmenitiesCol(pool);
    if (hasAmenitiesCol) {
      fields.push('amenities = ?');
      values.push(Array.isArray(updates.amenities) ? updates.amenities.join(', ') : updates.amenities);
    }
  }

  if (fields.length > 0) {
    values.push(id);
    await pool.query(`UPDATE rooms SET ${fields.join(', ')} WHERE id = ?`, values);
  }

  if (updates.amenities !== undefined) {
    await syncRoomAmenities(id, updates.amenities).catch(() => {});
  }



  // Cập nhật địa chỉ / quận / thành phố / tọa độ cho nhà trọ liên kết nếu có
  if (updates.address || updates.district || updates.city || updates.latitude !== undefined || updates.longitude !== undefined) {
    try {
      const [rRows] = await pool.query('SELECT boarding_house_id FROM rooms WHERE id = ?', [id]);
      if (rRows.length > 0 && rRows[0].boarding_house_id) {
        const bId = rRows[0].boarding_house_id;
        const bFields = [];
        const bVals = [];
        if (updates.address) { bFields.push('address = ?'); bVals.push(updates.address); }
        if (updates.district) { bFields.push('district = ?'); bVals.push(updates.district); }
        if (updates.city) { bFields.push('city = ?'); bVals.push(updates.city); }
        if (updates.latitude !== undefined) { bFields.push('latitude = ?'); bVals.push(updates.latitude); }
        if (updates.longitude !== undefined) { bFields.push('longitude = ?'); bVals.push(updates.longitude); }
        if (bFields.length > 0) {
          bVals.push(bId);
          await pool.query(`UPDATE boarding_houses SET ${bFields.join(', ')} WHERE id = ?`, bVals);
        }
      }
    } catch (e) {
      console.warn('Could not update boarding house address info:', e.message);
    }
  }

  return await findRoomById(id);
}

async function deleteRoom(id) {
  await ensureRoomsTable();
  const pool = await getPool();
  try {
    await pool.query('DELETE FROM viewing_requests WHERE room_id = ?', [id]);
  } catch (e) {}
  await pool.query('DELETE FROM rooms WHERE id = ?', [id]);
}

async function listPublishedRooms(filters = {}) {
  await ensureRoomsTable();
  const pool = await getPool();

  let query = `
    SELECT r.*, 
           h.name AS house_name, h.address AS house_address, h.city AS house_city, h.district AS house_district,
           h.latitude AS latitude, h.longitude AS longitude,
           u.full_name AS owner_name, u.email AS owner_email, u.phone AS owner_phone,
           t.id AS tenant_id, t.full_name AS tenant_name, t.phone AS tenant_phone
    FROM rooms r
    LEFT JOIN boarding_houses h ON r.boarding_house_id = h.id
    LEFT JOIN landlords l ON h.landlord_id = l.id
    LEFT JOIN users u ON l.user_id = u.id
    LEFT JOIN contracts c ON r.id = c.room_id AND c.status = 'active'
    LEFT JOIN tenants t ON c.tenant_id = t.id
    WHERE 1=1
  `;
  const values = [];

  // 1. Phân biệt ngữ cảnh: BÀI ĐĂNG CÔNG KHAI (Web) vs QUẢN LÝ NỘI BỘ (Mobile/Chủ trọ)
  if (filters.isPublic) {
    // Chỉ lấy phòng được CHỦ TRỌ BẬT ĐĂNG TIN CÔNG KHAI và ĐANG CÒN TRỐNG
    query += ' AND r.is_published = 1 AND r.status = "available"';
  } else if (filters.published !== undefined) {
    query += ' AND r.is_published = ?';
    values.push(filters.published ? 1 : 0);
  }

  if (filters.search) {
    query += ' AND (LOWER(r.title) LIKE ? OR LOWER(r.description) LIKE ? OR LOWER(h.name) LIKE ? OR LOWER(h.address) LIKE ?)';
    const searchTerm = `%${filters.search.toLowerCase()}%`;
    values.push(searchTerm, searchTerm, searchTerm, searchTerm);
  }

  if (filters.city && filters.city !== 'all') {
    query += ' AND (LOWER(h.city) LIKE ? OR LOWER(h.address) LIKE ?)';
    values.push(`%${filters.city.toLowerCase()}%`, `%${filters.city.toLowerCase()}%`);
  }

  if (filters.minPrice !== undefined) {
    query += ' AND r.price >= ?';
    values.push(Number(filters.minPrice));
  }

  if (filters.maxPrice !== undefined) {
    query += ' AND r.price <= ?';
    values.push(Number(filters.maxPrice));
  }

  if (filters.roomType && filters.roomType !== 'all') {
    query += ' AND LOWER(r.room_type) = ?';
    values.push(filters.roomType.toLowerCase());
  }

  if (filters.status && filters.status !== 'all') {
    query += ' AND LOWER(r.status) = ?';
    values.push(filters.status.toLowerCase());
  }

  if (filters.userId) {
    query += ' AND (l.user_id = ?)';
    values.push(filters.userId);
  } else if (filters.landlordId) {
    query += ' AND (h.landlord_id = ?)';
    values.push(filters.landlordId);
  } else if (filters.ownerEmail) {
    query += ' AND (LOWER(u.email) = ?)';
    values.push(filters.ownerEmail.toLowerCase());
  }

  query += ' ORDER BY r.id ASC';

  const [rows] = await pool.query(query, values);

  let allRelAmenities = [];
  try {
    const [raRows] = await pool.query('SELECT ra.room_id, a.name FROM room_amenities ra JOIN amenities a ON ra.amenity_id = a.id ORDER BY a.id ASC');
    allRelAmenities = raRows;
  } catch (e) { }

  return rows.map((row) => {
    const roomAms = allRelAmenities.filter((a) => a.room_id === row.id).map((a) => a.name);
    const itemAmenities = roomAms.length > 0 ? roomAms : (row.amenities ? row.amenities.split(',').map((s) => s.trim()).filter(Boolean) : ['Wifi', 'Nóng lạnh']);

    return {
      id: row.id,
      boardingHouseId: row.boarding_house_id,
      title: row.title,
      description: row.description || '',
      price: Number(row.price),
      roomType: row.room_type || 'private',
      status: row.status || 'available',
      isPublished: Boolean(row.is_published),
      houseName: row.house_name || 'Dãy trọ chính',
      address: row.house_address || `${row.house_name || 'Dãy trọ'}, ${row.house_city || 'Đà Nẵng'}`,
      city: row.house_city || 'Đà Nẵng',
      district: row.house_district || 'Liên Chiểu',
      latitude: row.latitude != null ? Number(row.latitude) : undefined,
      longitude: row.longitude != null ? Number(row.longitude) : undefined,
      area: Number(row.area) || 20,
      floor: row.floor || 1,
      amenities: itemAmenities,
      ownerName: row.owner_name || 'Anh Nam',
      ownerEmail: row.owner_email || 'nam.owner@example.com',
      contact: row.owner_phone || '0905 888 999',
      tenantId: row.tenant_id ? String(row.tenant_id) : undefined,
      tenantName: row.tenant_name || (row.status === 'rented' ? 'Khách thuê' : undefined),
      tenantPhone: row.tenant_phone || undefined,
      images: [],
      electricRate: row.electric_rate != null ? Number(row.electric_rate) : undefined,
      waterRate: row.water_rate != null ? Number(row.water_rate) : undefined,
      internetFee: row.internet_fee != null ? Number(row.internet_fee) : undefined,
      trashFee: row.trash_fee != null ? Number(row.trash_fee) : undefined,
      initialElectricMeter: row.initial_electric_meter != null ? Number(row.initial_electric_meter) : 0,
      initialWaterMeter: row.initial_water_meter != null ? Number(row.initial_water_meter) : 0,
      postedDate: row.created_at ? new Date(row.created_at).toISOString().split('T')[0] : '2026-08-01',
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  });
}

module.exports = {
  createRoom,
  findRoomById,
  updateRoom,
  deleteRoom,
  listPublishedRooms,
};
