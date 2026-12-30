const { getPool } = require('../config/database');
const { syncPostAmenities } = require('./amenityModel');
const { computeImageHash, computePerceptualHash, computeImageHashes } = require('../utils/imageHash');

let _postImagesHashEnsured = false;

async function insertPostImage(pool, postId, imageUrl, isPrimary) {
  const { sha256, dhash } = await computeImageHashes(imageUrl);
  try {
    await pool.query(
      'INSERT INTO post_images (post_id, image_url, image_hash, image_dhash, is_primary) VALUES (?, ?, ?, ?, ?)',
      [postId, imageUrl, sha256, dhash, isPrimary]
    );
  } catch (err) {
    // Fallback nếu CSDL cũ chưa có cột image_dhash
    await pool.query(
      'INSERT INTO post_images (post_id, image_url, image_hash, is_primary) VALUES (?, ?, ?, ?)',
      [postId, imageUrl, sha256, isPrimary]
    );
  }
}

async function ensurePostsTable() {
  const pool = await getPool();

  await pool.query(`
    CREATE TABLE IF NOT EXISTS posts (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      landlord_id BIGINT NOT NULL,
      boarding_house_id BIGINT NULL,
      title VARCHAR(255) NOT NULL,
      description TEXT,
      price DECIMAL(12,2) NOT NULL,
      area DECIMAL(8,2) DEFAULT 20.0,
      room_type VARCHAR(50) DEFAULT 'private',
      address VARCHAR(255) NOT NULL,
      city VARCHAR(100) NOT NULL DEFAULT 'Đà Nẵng',
      district VARCHAR(100) DEFAULT NULL,
      latitude DECIMAL(10,8) DEFAULT NULL,
      longitude DECIMAL(11,8) DEFAULT NULL,
      amenities TEXT DEFAULT NULL,
      contact_phone VARCHAR(20) DEFAULT NULL,
      contact_name VARCHAR(100) DEFAULT NULL,
      status VARCHAR(50) NOT NULL DEFAULT 'active',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      CONSTRAINT fk_posts_landlord FOREIGN KEY (landlord_id) REFERENCES landlords(id) ON DELETE CASCADE,
      CONSTRAINT fk_posts_house FOREIGN KEY (boarding_house_id) REFERENCES boarding_houses(id) ON DELETE SET NULL
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS post_images (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      post_id BIGINT NOT NULL,
      image_url LONGTEXT NOT NULL,
      image_hash VARCHAR(64) DEFAULT NULL,
      image_dhash CHAR(16) DEFAULT NULL,
      is_primary BOOLEAN DEFAULT FALSE,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_post_images_hash (image_hash),
      INDEX idx_post_images_dhash (image_dhash),
      CONSTRAINT fk_post_images_post FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE
    )
  `);

  // Tự động bổ sung cột image_hash (SHA-256), image_dhash (Perceptual dHash 64-bit) và backfill ảnh cũ (1 lần mỗi phiên chạy)
  if (!_postImagesHashEnsured) {
    try {
      const [hashCol] = await pool.query(
        `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'post_images' AND COLUMN_NAME = 'image_hash'`
      );
      if (hashCol.length === 0) {
        await pool.query('ALTER TABLE post_images ADD COLUMN image_hash VARCHAR(64) DEFAULT NULL');
        try {
          await pool.query('ALTER TABLE post_images ADD INDEX idx_post_images_hash (image_hash)');
        } catch {}
      }

      const [dhashCol] = await pool.query(
        `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'post_images' AND COLUMN_NAME = 'image_dhash'`
      );
      if (dhashCol.length === 0) {
        await pool.query('ALTER TABLE post_images ADD COLUMN image_dhash CHAR(16) DEFAULT NULL');
        try {
          await pool.query('ALTER TABLE post_images ADD INDEX idx_post_images_dhash (image_dhash)');
        } catch {}
      }

      const [unhashedRows] = await pool.query(
        'SELECT id, image_url FROM post_images WHERE image_hash IS NULL LIMIT 500'
      );
      for (const row of unhashedRows) {
        const h = computeImageHash(row.image_url);
        if (h) {
          await pool.query('UPDATE post_images SET image_hash = ? WHERE id = ?', [h, row.id]);
        }
      }

      const [undhashedRows] = await pool.query(
        "SELECT id, image_url FROM post_images WHERE image_dhash IS NULL AND image_url LIKE 'data:image/%' LIMIT 500"
      );
      for (const row of undhashedRows) {
        const dh = await computePerceptualHash(row.image_url);
        if (dh) {
          await pool.query('UPDATE post_images SET image_dhash = ? WHERE id = ?', [dh, row.id]);
        }
      }

      _postImagesHashEnsured = true;
    } catch (e) { }
  }

  // Đảm bảo các cột AI kiểm duyệt và thống kê lượt quan tâm tồn tại trong bảng posts
  const aiCols = [
    { name: 'ai_risk_score', type: 'INT DEFAULT 0' },
    { name: 'ai_review_status', type: "VARCHAR(50) DEFAULT 'approved'" },
    { name: 'ai_flags', type: 'TEXT DEFAULT NULL' },
    { name: 'ai_summary', type: 'TEXT DEFAULT NULL' },
    { name: 'view_count', type: 'INT DEFAULT 0' },
  ];
  for (const c of aiCols) {
    try {
      const [exist] = await pool.query(
        `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'posts' AND COLUMN_NAME = ?`,
        [c.name]
      );
      if (exist.length === 0) {
        await pool.query(`ALTER TABLE posts ADD COLUMN ${c.name} ${c.type}`);
      }
    } catch (e) { }
  }

  // Tự động sao chép các bài đăng mẫu sẵn có sang bảng posts nếu bảng posts đang trống
  try {
    const [countRows] = await pool.query('SELECT COUNT(*) AS total FROM posts');
    if (countRows[0].total === 0) {
      const [sampleRooms] = await pool.query(`
        SELECT r.id, r.boarding_house_id, r.title, r.description, r.price, r.area, r.room_type,
               h.landlord_id, h.address, h.city, h.district, h.latitude, h.longitude,
               r.amenities, u.phone AS contact_phone, u.full_name AS contact_name, r.created_at
        FROM rooms r
        JOIN boarding_houses h ON r.boarding_house_id = h.id
        JOIN landlords l ON h.landlord_id = l.id
        JOIN users u ON l.user_id = u.id
        WHERE r.id IN (103, 202, 302, 401, 402, 501, 601)
      `);

      for (const row of sampleRooms) {
        const [pRes] = await pool.query(
          `INSERT INTO posts (id, landlord_id, boarding_house_id, title, description, price, area, room_type, address, city, district, latitude, longitude, amenities, contact_phone, contact_name, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
          [
            row.id,
            row.landlord_id,
            row.boarding_house_id,
            row.title,
            row.description,
            row.price,
            row.area || 20,
            row.room_type || 'private',
            row.address,
            row.city || 'Đà Nẵng',
            row.district || 'Liên Chiểu',
            row.latitude,
            row.longitude,
            row.amenities,
            row.contact_phone || '',
            row.contact_name || 'Chủ trọ',
            row.created_at || new Date(),
          ]
        );

        const newPostId = pRes.insertId || row.id;

        // Copy images
        const [images] = await pool.query('SELECT image_url, is_primary FROM room_images WHERE room_id = ?', [row.id]);
        for (const img of images) {
          await insertPostImage(pool, newPostId, img.image_url, img.is_primary);
        }
      }
    }
  } catch (seedErr) {
    console.warn('Lỗi tự động khởi tạo dữ liệu mẫu cho bảng posts:', seedErr.message);
  }
}

let _hasPostAmenitiesCol = null;
async function hasPostAmenitiesCol(pool) {
  if (_hasPostAmenitiesCol !== null) return _hasPostAmenitiesCol;
  try {
    const [cols] = await pool.query("SHOW COLUMNS FROM posts LIKE 'amenities'");
    _hasPostAmenitiesCol = cols.length > 0;
  } catch (e) {
    _hasPostAmenitiesCol = false;
  }
  return _hasPostAmenitiesCol;
}

async function createPost({
  landlordId,
  boardingHouseId = null,
  title,
  description = '',
  price,
  area = 20,
  roomType = 'private',
  address,
  city = 'Đà Nẵng',
  district = '',
  latitude = null,
  longitude = null,
  amenities = '',
  contactPhone = '',
  contactName = '',
  images = [],
  aiRiskScore = 0,
  aiReviewStatus = 'approved',
  aiFlags = [],
  aiSummary = '',
  status = 'active',
}) {
  await ensurePostsTable();
  const pool = await getPool();
  const hasAmenitiesCol = await hasPostAmenitiesCol(pool);

  let res;
  if (hasAmenitiesCol) {
    [res] = await pool.query(
      `INSERT INTO posts 
       (landlord_id, boarding_house_id, title, description, price, area, room_type, address, city, district, latitude, longitude, amenities, contact_phone, contact_name, ai_risk_score, ai_review_status, ai_flags, ai_summary, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        landlordId,
        boardingHouseId,
        title,
        description,
        price,
        area,
        roomType,
        address,
        city,
        district || null,
        latitude,
        longitude,
        Array.isArray(amenities) ? amenities.join(', ') : amenities,
        contactPhone,
        contactName,
        aiRiskScore,
        aiReviewStatus,
        JSON.stringify(aiFlags || []),
        aiSummary,
        status,
      ]
    );
  } else {
    [res] = await pool.query(
      `INSERT INTO posts 
       (landlord_id, boarding_house_id, title, description, price, area, room_type, address, city, district, latitude, longitude, contact_phone, contact_name, ai_risk_score, ai_review_status, ai_flags, ai_summary, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        landlordId,
        boardingHouseId,
        title,
        description,
        price,
        area,
        roomType,
        address,
        city,
        district || null,
        latitude,
        longitude,
        contactPhone,
        contactName,
        aiRiskScore,
        aiReviewStatus,
        JSON.stringify(aiFlags || []),
        aiSummary,
        status,
      ]
    );
  }

  const postId = res.insertId;

  if (Array.isArray(images) && images.length > 0) {
    for (let i = 0; i < images.length; i++) {
      try {
        await insertPostImage(pool, postId, images[i], i === 0);
      } catch (imgErr) {
        console.error('Lỗi lưu ảnh bài đăng:', imgErr.message);
      }
    }
  }

  if (amenities) {
    await syncPostAmenities(postId, amenities).catch(() => {});
  }

  return await findPostById(postId);
}

function parseAiFlags(rawFlags) {
  if (!rawFlags) return [];
  if (Array.isArray(rawFlags)) return rawFlags;
  if (typeof rawFlags === 'string') {
    const trimmed = rawFlags.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        return Array.isArray(parsed) ? parsed : [String(parsed)];
      } catch {
        return [trimmed];
      }
    }
    return [trimmed];
  }
  return [String(rawFlags)];
}

async function findPostById(id) {
  await ensurePostsTable();
  const pool = await getPool();

  const [rows] = await pool.query(
    `SELECT p.*,
            (SELECT COUNT(*) FROM viewing_requests vr WHERE vr.room_id = p.id) AS appointment_count,
            h.name AS house_name,
            u.full_name AS owner_name, u.email AS owner_email, u.phone AS owner_phone
     FROM posts p
     LEFT JOIN boarding_houses h ON p.boarding_house_id = h.id
     LEFT JOIN landlords l ON p.landlord_id = l.id
     LEFT JOIN users u ON l.user_id = u.id
     WHERE p.id = ?`,
    [id]
  );

  if (rows.length === 0) return null;

  const row = rows[0];
  const [imgRows] = await pool.query(
    'SELECT image_url, is_primary FROM post_images WHERE post_id = ? ORDER BY is_primary DESC, id ASC',
    [id]
  );

  const defaultImages = [
    'https://images.unsplash.com/photo-1522771739844-6a9f6d5f14af?w=800',
    'https://images.unsplash.com/photo-1502672260266-1c1ef2d93688?w=800',
  ];

  const images = imgRows.length > 0 ? imgRows.map((r) => r.image_url) : defaultImages;

  // Lấy tiện ích trực tiếp từ bảng quan hệ chuẩn hóa post_amenities
  let relAmenities = [];
  try {
    const [aRows] = await pool.query(
      'SELECT a.name FROM post_amenities pa JOIN amenities a ON pa.amenity_id = a.id WHERE pa.post_id = ? ORDER BY a.id ASC',
      [id]
    );
    if (aRows.length > 0) {
      relAmenities = aRows.map((r) => r.name);
    }
  } catch (e) {}

  const finalAmenities = relAmenities.length > 0
    ? relAmenities
    : (row.amenities ? row.amenities.split(',').map((s) => s.trim()).filter(Boolean) : ['Wifi tốc độ cao', 'Điều hòa']);

  return {
    id: row.id,
    boardingHouseId: row.boarding_house_id,
    title: row.title,
    description: row.description || '',
    price: Number(row.price),
    area: Number(row.area) || 20,
    roomType: row.room_type || 'private',
    address: row.address,
    city: row.city || 'Đà Nẵng',
    district: row.district || '',
    latitude: row.latitude != null ? Number(row.latitude) : undefined,
    longitude: row.longitude != null ? Number(row.longitude) : undefined,
    amenities: finalAmenities,
    contact: row.contact_phone || row.owner_phone || '',
    contactPhone: row.contact_phone || row.owner_phone || '',
    contactName: row.contact_name || row.owner_name || 'Chủ trọ',
    ownerName: row.contact_name || row.owner_name || 'Chủ trọ',
    ownerEmail: row.owner_email || '',
    status: row.status || 'active',
    aiRiskScore: row.ai_risk_score != null ? Number(row.ai_risk_score) : 0,
    aiReviewStatus: row.ai_review_status || 'approved',
    aiFlags: parseAiFlags(row.ai_flags),
    aiSummary: row.ai_summary || '',
    viewCount: Number(row.view_count || 0),
    appointmentCount: Number(row.appointment_count || 0),
    images,
    postedDate: row.created_at ? new Date(row.created_at).toISOString().split('T')[0] : '2026-08-01',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function listPosts(filters = {}) {
  await ensurePostsTable();
  const pool = await getPool();

  let query = `
    SELECT p.*,
           (SELECT COUNT(*) FROM viewing_requests vr WHERE vr.room_id = p.id) AS appointment_count,
           h.name AS house_name,
           u.full_name AS owner_name, u.email AS owner_email, u.phone AS owner_phone
    FROM posts p
    LEFT JOIN boarding_houses h ON p.boarding_house_id = h.id
    LEFT JOIN landlords l ON p.landlord_id = l.id
    LEFT JOIN users u ON l.user_id = u.id
    WHERE 1=1
  `;
  const values = [];

  // Khi tìm kiếm bài đăng công khai (Web)
  if (filters.status && filters.status !== 'all') {
    query += ' AND LOWER(p.status) = ?';
    values.push(filters.status.toLowerCase());
  }
  if (!filters.includeUnpublished) {
    // Mặc định khách xem chỉ thấy các bài đang hoạt động ('active' / 'available') VÀ đã được duyệt ('approved')
    query += " AND (p.status = 'active' OR p.status = 'available') AND (p.ai_review_status IS NULL OR p.ai_review_status = 'approved')";
  }

  if (filters.search) {
    query += ' AND (LOWER(p.title) LIKE ? OR LOWER(p.description) LIKE ? OR LOWER(p.address) LIKE ?)';
    const term = `%${filters.search.toLowerCase()}%`;
    values.push(term, term, term);
  }

  if (filters.city && filters.city !== 'all') {
    query += ' AND (LOWER(p.city) LIKE ? OR LOWER(p.address) LIKE ?)';
    values.push(`%${filters.city.toLowerCase()}%`, `%${filters.city.toLowerCase()}%`);
  }

  if (filters.district) {
    query += ' AND LOWER(p.district) LIKE ?';
    values.push(`%${filters.district.toLowerCase()}%`);
  }

  if (filters.minPrice !== undefined) {
    query += ' AND p.price >= ?';
    values.push(Number(filters.minPrice));
  }

  if (filters.maxPrice !== undefined) {
    query += ' AND p.price <= ?';
    values.push(Number(filters.maxPrice));
  }

  if (filters.roomType && filters.roomType !== 'all') {
    query += ' AND LOWER(p.room_type) = ?';
    values.push(filters.roomType.toLowerCase());
  }

  if (filters.userId) {
    query += ' AND l.user_id = ?';
    values.push(filters.userId);
  } else if (filters.landlordId) {
    query += ' AND p.landlord_id = ?';
    values.push(filters.landlordId);
  } else if (filters.ownerEmail) {
    query += ' AND LOWER(u.email) = ?';
    values.push(filters.ownerEmail.toLowerCase());
  }

  query += ' ORDER BY p.id DESC';

  const [rows] = await pool.query(query, values);

  let allImages = [];
  try {
    const [imgRows] = await pool.query('SELECT post_id, image_url FROM post_images ORDER BY is_primary DESC, id ASC');
    allImages = imgRows;
  } catch (e) { }

  let allRelAmenities = [];
  try {
    const [paRows] = await pool.query('SELECT pa.post_id, a.name FROM post_amenities pa JOIN amenities a ON pa.amenity_id = a.id ORDER BY a.id ASC');
    allRelAmenities = paRows;
  } catch (e) { }

  const defaultImages = [
    'https://images.unsplash.com/photo-1522771739844-6a9f6d5f14af?w=800',
    'https://images.unsplash.com/photo-1502672260266-1c1ef2d93688?w=800',
  ];

  return rows.map((row) => {
    const postImgs = allImages.filter((img) => img.post_id === row.id).map((img) => img.image_url);
    const postAms = allRelAmenities.filter((a) => a.post_id === row.id).map((a) => a.name);
    const itemAmenities = postAms.length > 0 ? postAms : (row.amenities ? row.amenities.split(',').map((s) => s.trim()).filter(Boolean) : ['Wifi tốc độ cao', 'Điều hòa']);

    return {
      id: row.id,
      boardingHouseId: row.boarding_house_id,
      title: row.title,
      description: row.description || '',
      price: Number(row.price),
      area: Number(row.area) || 20,
      roomType: row.room_type || 'private',
      address: row.address,
      city: row.city || 'Đà Nẵng',
      district: row.district || '',
      latitude: row.latitude != null ? Number(row.latitude) : undefined,
      longitude: row.longitude != null ? Number(row.longitude) : undefined,
      amenities: itemAmenities,
      contact: row.contact_phone || row.owner_phone || '',
      contactPhone: row.contact_phone || row.owner_phone || '',
      contactName: row.contact_name || row.owner_name || 'Chủ trọ',
      ownerName: row.contact_name || row.owner_name || 'Chủ trọ',
      ownerEmail: row.owner_email || '',
      status: row.status || 'active',
      aiRiskScore: row.ai_risk_score != null ? Number(row.ai_risk_score) : 0,
      aiReviewStatus: row.ai_review_status || 'approved',
      aiFlags: parseAiFlags(row.ai_flags),
      aiSummary: row.ai_summary || '',
      viewCount: Number(row.view_count || 0),
      appointmentCount: Number(row.appointment_count || 0),
      images: postImgs.length > 0 ? postImgs : defaultImages,
      postedDate: row.created_at ? new Date(row.created_at).toISOString().split('T')[0] : '2026-08-01',
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  });
}

async function updatePost(id, updates) {
  await ensurePostsTable();
  const pool = await getPool();

  const fields = [];
  const values = [];

  if (updates.title) { fields.push('title = ?'); values.push(updates.title); }
  if (updates.description !== undefined) { fields.push('description = ?'); values.push(updates.description); }
  if (updates.price !== undefined) { fields.push('price = ?'); values.push(updates.price); }
  if (updates.area !== undefined) { fields.push('area = ?'); values.push(updates.area); }
  if (updates.roomType) { fields.push('room_type = ?'); values.push(updates.roomType); }
  if (updates.address) { fields.push('address = ?'); values.push(updates.address); }
  if (updates.city) { fields.push('city = ?'); values.push(updates.city); }
  if (updates.district !== undefined) { fields.push('district = ?'); values.push(updates.district); }
  if (updates.latitude !== undefined) { fields.push('latitude = ?'); values.push(updates.latitude); }
  if (updates.longitude !== undefined) { fields.push('longitude = ?'); values.push(updates.longitude); }
  if (updates.amenities !== undefined) {
    const hasAmenitiesCol = await hasPostAmenitiesCol(pool);
    if (hasAmenitiesCol) {
      fields.push('amenities = ?');
      values.push(Array.isArray(updates.amenities) ? updates.amenities.join(', ') : updates.amenities);
    }
  }
  const newPhone = updates.contactPhone !== undefined ? updates.contactPhone : updates.contact;
  if (newPhone !== undefined) { fields.push('contact_phone = ?'); values.push(newPhone); }
  const newName = updates.contactName !== undefined ? updates.contactName : updates.ownerName;
  if (newName !== undefined) { fields.push('contact_name = ?'); values.push(newName); }
  if (updates.status) { fields.push('status = ?'); values.push(updates.status); }
  if (updates.aiRiskScore !== undefined) { fields.push('ai_risk_score = ?'); values.push(Number(updates.aiRiskScore)); }
  if (updates.aiReviewStatus !== undefined) { fields.push('ai_review_status = ?'); values.push(updates.aiReviewStatus); }
  if (updates.aiFlags !== undefined) {
    fields.push('ai_flags = ?');
    values.push(typeof updates.aiFlags === 'string' ? updates.aiFlags : JSON.stringify(updates.aiFlags || []));
  }
  if (updates.aiSummary !== undefined) { fields.push('ai_summary = ?'); values.push(updates.aiSummary); }

  if (fields.length > 0) {
    values.push(id);
    await pool.query(`UPDATE posts SET ${fields.join(', ')} WHERE id = ?`, values);
  }

  if (Array.isArray(updates.images)) {
    try {
      await pool.query('DELETE FROM post_images WHERE post_id = ?', [id]);
      for (let i = 0; i < updates.images.length; i++) {
        await insertPostImage(pool, id, updates.images[i], i === 0);
      }
    } catch (e) {
      console.warn('Lỗi cập nhật ảnh bài đăng:', e.message);
    }
  }

  if (updates.amenities !== undefined) {
    await syncPostAmenities(id, updates.amenities).catch(() => {});
  }

  return await findPostById(id);
}

async function deletePost(id) {
  await ensurePostsTable();
  const pool = await getPool();
  try {
    await pool.query('DELETE FROM viewing_requests WHERE room_id = ?', [id]);
  } catch (e) { }
  await pool.query('DELETE FROM posts WHERE id = ?', [id]);
}

async function incrementViewCount(id) {
  await ensurePostsTable();
  const pool = await getPool();
  await pool.query('UPDATE posts SET view_count = COALESCE(view_count, 0) + 1 WHERE id = ?', [id]);
}

module.exports = {
  ensurePostsTable,
  parseAiFlags,
  createPost,
  findPostById,
  listPosts,
  updatePost,
  deletePost,
  incrementViewCount,
};
