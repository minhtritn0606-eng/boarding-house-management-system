require('dotenv').config();
const mysql = require('mysql2/promise');

let pool = null;

async function getPool() {
  if (!pool) {
    const host = process.env.DB_HOST || 'localhost';
    const user = process.env.DB_USER || 'root';
    const password = process.env.DB_PASSWORD || '';
    const database = process.env.DB_NAME || 'boarding_house_db';
    const port = Number(process.env.DB_PORT || 3306);
    const useSsl = String(process.env.DB_SSL || '').toLowerCase() === 'true';

    pool = mysql.createPool({
      host,
      user,
      password,
      database,
      port,
      waitForConnections: true,
      connectionLimit: 10,
      queueLimit: 0,
      ...(useSsl ? { ssl: { rejectUnauthorized: false } } : {}),
    });
  }

  return pool;
}

async function testConnection() {
  try {
    const connection = await getPool();
    await connection.query('SELECT 1');

    return {
      connected: true,
      database: process.env.DB_NAME || 'boarding_house_db',
    };
  } catch (error) {
    return {
      connected: false,
      error: error.message,
    };
  }
}

async function ensureProfessionalIdSequences() {
  const targets = [
    { table: 'users', startId: 100001 },
    { table: 'landlords', startId: 200001 },
    { table: 'boarding_houses', startId: 300001 },
    { table: 'posts', startId: 400001 },
  ];
  try {
    const connection = await getPool();
    for (const { table, startId } of targets) {
      try {
        await connection.query(`ALTER TABLE ${table} AUTO_INCREMENT = ${startId}`);
      } catch (err) {
        console.warn(`[DB] Không thể cập nhật AUTO_INCREMENT cho bảng ${table}:`, err.message);
      }
    }
  } catch (err) {
    console.warn('[DB] Bỏ qua ensureProfessionalIdSequences:', err.message);
  }
}

async function ensureLandlordsUniqueConstraint() {
  try {
    const connection = await getPool();
    const [indexes] = await connection.query(
      `SELECT INDEX_NAME
       FROM INFORMATION_SCHEMA.STATISTICS
       WHERE TABLE_SCHEMA = DATABASE()
         AND TABLE_NAME = 'landlords'
         AND COLUMN_NAME = 'user_id'
         AND NON_UNIQUE = 0
       LIMIT 1`
    );
    if (indexes.length > 0) {
      return;
    }

    // Nếu CSDL cũ lỡ có nhiều bản ghi landlords cho cùng 1 user_id, gộp an toàn về bản ghi cũ nhất trước khi thêm UNIQUE
    const [dups] = await connection.query(
      `SELECT user_id, MIN(id) AS keep_id
       FROM landlords
       GROUP BY user_id
       HAVING COUNT(*) > 1`
    );
    const childTables = ['boarding_houses', 'posts', 'contracts', 'tenants', 'utility_bills', 'viewing_requests'];
    for (const dup of dups) {
      const [extraRows] = await connection.query(
        'SELECT id FROM landlords WHERE user_id = ? AND id <> ?',
        [dup.user_id, dup.keep_id]
      );
      for (const extra of extraRows) {
        for (const tbl of childTables) {
          try {
            await connection.query(`UPDATE ${tbl} SET landlord_id = ? WHERE landlord_id = ?`, [
              dup.keep_id,
              extra.id,
            ]);
          } catch {}
        }
        await connection.query('DELETE FROM landlords WHERE id = ?', [extra.id]);
      }
    }

    await connection.query('ALTER TABLE landlords ADD UNIQUE KEY uq_landlords_user_id (user_id)');
  } catch (err) {
    console.warn('[DB] Bỏ qua ensureLandlordsUniqueConstraint:', err.message);
  }
}

async function closePool() {
  if (pool) {
    await pool.end();
    pool = null;
  }
}

module.exports = {
  getPool,
  testConnection,
  ensureProfessionalIdSequences,
  ensureLandlordsUniqueConstraint,
  closePool,
};
