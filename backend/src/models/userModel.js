const bcrypt = require('bcrypt');
const { getPool } = require('../config/database');
const { ensureLandlordRecord } = require('../utils/userResolver');
const { extractDaNangDistrict } = require('../utils/districtHelper');

const inMemoryUsers = [];

function toPublicUser(user) {
  const { password, password_hash, ...safeUser } = user;
  return safeUser;
}

async function ensureUsersTable() {
  try {
    const pool = await getPool();
    await pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id BIGINT AUTO_INCREMENT PRIMARY KEY,
        full_name VARCHAR(100) NOT NULL,
        email VARCHAR(100) NOT NULL UNIQUE,
        password_hash VARCHAR(255) NOT NULL,
        phone VARCHAR(20) DEFAULT NULL,
        role ENUM('admin', 'landlord', 'poster') NOT NULL DEFAULT 'poster',
        approval_status ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
        approved_at TIMESTAMP NULL DEFAULT NULL,
        rejection_reason VARCHAR(255) DEFAULT NULL,
        is_locked TINYINT(1) NOT NULL DEFAULT 0,
        avatar VARCHAR(255) DEFAULT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB AUTO_INCREMENT=100001 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // Tự động kiểm tra và bổ sung cột nếu bảng users đã tồn tại từ bản cũ
    try {
      await pool.query(`
        ALTER TABLE users 
        ADD COLUMN approval_status VARCHAR(50) NOT NULL DEFAULT 'pending' AFTER role
      `);
    } catch (colErr) {
      // Bỏ qua nếu cột đã tồn tại
    }

    try {
      await pool.query(`
        ALTER TABLE users 
        ADD COLUMN approved_at TIMESTAMP NULL DEFAULT NULL AFTER approval_status
      `);
    } catch (colErr) {}

    try {
      await pool.query(`
        ALTER TABLE users 
        ADD COLUMN rejection_reason VARCHAR(255) NULL DEFAULT NULL AFTER approved_at
      `);
    } catch (colErr) {}

    try {
      await pool.query(`
        ALTER TABLE users
        ADD COLUMN is_locked TINYINT(1) NOT NULL DEFAULT 0 AFTER rejection_reason
      `);
    } catch (colErr) {}

    return true;
  } catch (error) {
    return false;
  }
}

async function createUser({ fullName, email, password, phone, role = 'poster', approvalStatus = null, propertyName = null, propertyAddress = null, propertyImage = null }) {
  const normalizedEmail = email.toLowerCase();
  const hashedPassword = await bcrypt.hash(password, 10);

  // Mặc định tài khoản admin được duyệt ngay, còn landlord/poster chờ duyệt
  const status = approvalStatus || (role === 'admin' ? 'approved' : 'pending');
  const approvedAt = status === 'approved' ? new Date() : null;

  const dbReady = await ensureUsersTable();
  if (dbReady) {
    const pool = await getPool();
    const supportsTransaction = typeof pool.getConnection === 'function';
    const conn = supportsTransaction ? await pool.getConnection() : pool;
    let txStarted = false;

    try {
      if (supportsTransaction) {
        await conn.beginTransaction();
        txStarted = true;
      }

      const [result] = await conn.query(
        'INSERT INTO users (full_name, email, password_hash, phone, role, approval_status, approved_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [fullName, normalizedEmail, hashedPassword, phone || null, role, status, approvedAt]
      );

      const userId = result.insertId;

      // Chuẩn hóa CSDL: Tạo đồng bộ users -> landlords -> boarding_houses trong cùng 1 transaction cho vai trò landlord
      if (role === 'landlord') {
        const houseName = propertyName || `Nhà trọ ${fullName}`;
        const houseAddress = propertyAddress || 'TP. Đà Nẵng';
        const houseDistrict = extractDaNangDistrict(houseAddress);
        const landlordId = await ensureLandlordRecord(conn, {
          userId,
          companyName: houseName,
          address: houseAddress,
        });

        if (propertyName || propertyAddress) {
          await conn.query(
            'INSERT INTO boarding_houses (landlord_id, name, address, image_url, city, district) VALUES (?, ?, ?, ?, ?, ?)',
            [landlordId, houseName, houseAddress, propertyImage || null, 'Đà Nẵng', houseDistrict]
          );
        }
      }

      if (txStarted) {
        await conn.commit();
      }

      return {
        id: userId,
        fullName,
        email: normalizedEmail,
        phone,
        role,
        propertyName,
        propertyAddress,
        propertyImage,
        approval_status: status,
        approved_at: approvedAt,
        password: hashedPassword,
        password_hash: hashedPassword,
      };
    } catch (error) {
      if (txStarted) {
        try {
          await conn.rollback();
        } catch {}
      }
      throw error;
    } finally {
      if (supportsTransaction && typeof conn.release === 'function') {
        conn.release();
      }
    }
  }

  const user = {
    id: Date.now(),
    fullName,
    email: normalizedEmail,
    phone,
    password: hashedPassword,
    password_hash: hashedPassword,
    role,
    propertyName,
    propertyAddress,
    propertyImage,
    approval_status: status,
    approved_at: approvedAt,
    rejection_reason: null,
  };

  inMemoryUsers.push(user);
  return user;
}

async function findUserByEmail(email) {
  const normalizedEmail = email.toLowerCase();

  const dbReady = await ensureUsersTable();
  if (dbReady) {
    try {
      const pool = await getPool();
      const [rows] = await pool.query(
        `SELECT u.*, 
                bh.name AS property_name, 
                bh.address AS property_address, 
                bh.image_url AS property_image
         FROM users u
         LEFT JOIN landlords l ON u.id = l.user_id
         LEFT JOIN boarding_houses bh ON l.id = bh.landlord_id
         WHERE LOWER(u.email) = ?
         ORDER BY bh.id ASC
         LIMIT 1`,
        [normalizedEmail]
      );
      if (rows.length > 0) {
        const row = rows[0];
        return {
          id: row.id,
          fullName: row.full_name,
          email: row.email,
          phone: row.phone,
          password: row.password_hash || row.password,
          password_hash: row.password_hash || row.password,
          role: row.role,
          propertyName: row.property_name,
          propertyAddress: row.property_address,
          propertyImage: row.property_image,
          // Mặc định các tài khoản admin hoặc tài khoản cũ chưa có status coi như approved
          approval_status: row.approval_status || (row.role === 'admin' ? 'approved' : 'approved'),
          approved_at: row.approved_at,
          rejection_reason: row.rejection_reason,
          is_locked: Number(row.is_locked || 0),
        };
      }
    } catch (error) {
      console.warn('Database find user failed:', error.message);
    }
  }

  return inMemoryUsers.find((user) => user.email === normalizedEmail) || null;
}

async function findUserById(id) {
  const dbReady = await ensureUsersTable();
  if (dbReady) {
    try {
      const pool = await getPool();
      const [rows] = await pool.query(
        `SELECT u.*, 
                bh.name AS property_name, 
                bh.address AS property_address, 
                bh.image_url AS property_image
         FROM users u
         LEFT JOIN landlords l ON u.id = l.user_id
         LEFT JOIN boarding_houses bh ON l.id = bh.landlord_id
         WHERE u.id = ?
         ORDER BY bh.id ASC
         LIMIT 1`,
        [id]
      );
      if (rows.length > 0) {
        const row = rows[0];
        return {
          id: row.id,
          fullName: row.full_name,
          email: row.email,
          phone: row.phone,
          role: row.role,
          propertyName: row.property_name,
          propertyAddress: row.property_address,
          propertyImage: row.property_image,
          approval_status: row.approval_status || 'approved',
          approved_at: row.approved_at,
          rejection_reason: row.rejection_reason,
        };
      }
    } catch (error) {
      console.warn('Database find user by ID failed:', error.message);
    }
  }

  return inMemoryUsers.find((user) => String(user.id) === String(id)) || null;
}

async function updateUserApprovalStatus(userId, status, reason = null) {
  const dbReady = await ensureUsersTable();
  if (dbReady) {
    try {
      const pool = await getPool();
      const approvedAt = status === 'approved' ? new Date() : null;
      await pool.query(
        'UPDATE users SET approval_status = ?, approved_at = ?, rejection_reason = ? WHERE id = ?',
        [status, approvedAt, reason || null, userId]
      );
      return true;
    } catch (error) {
      console.warn('Database update approval status failed:', error.message);
    }
  }

  const memUser = inMemoryUsers.find((u) => String(u.id) === String(userId));
  if (memUser) {
    memUser.approval_status = status;
    memUser.approved_at = status === 'approved' ? new Date() : null;
    memUser.rejection_reason = reason;
    return true;
  }
  return false;
}

async function getPendingUsers() {
  const dbReady = await ensureUsersTable();
  if (dbReady) {
    try {
      const pool = await getPool();
      const [rows] = await pool.query(
        `SELECT u.id, u.full_name, u.email, u.phone, u.role, 
                (SELECT bh.name FROM boarding_houses bh JOIN landlords l ON bh.landlord_id = l.id WHERE l.user_id = u.id ORDER BY bh.id ASC LIMIT 1) AS property_name, 
                (SELECT bh.address FROM boarding_houses bh JOIN landlords l ON bh.landlord_id = l.id WHERE l.user_id = u.id ORDER BY bh.id ASC LIMIT 1) AS property_address, 
                (SELECT bh.image_url FROM boarding_houses bh JOIN landlords l ON bh.landlord_id = l.id WHERE l.user_id = u.id ORDER BY bh.id ASC LIMIT 1) AS property_image, 
                u.approval_status, u.created_at 
         FROM users u
         WHERE u.approval_status = 'pending' 
         ORDER BY u.id DESC`
      );
      return rows;
    } catch (error) {
      console.warn('Database get pending users failed:', error.message);
    }
  }

  return inMemoryUsers.filter((u) => u.approval_status === 'pending');
}

module.exports = {
  createUser,
  findUserByEmail,
  findUserById,
  updateUserApprovalStatus,
  getPendingUsers,
  toPublicUser,
};
