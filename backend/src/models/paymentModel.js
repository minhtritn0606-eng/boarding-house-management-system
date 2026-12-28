const { getPool } = require('../config/database');
const { createNotification } = require('./notificationModel');

// Helper kiểm tra và thêm cột nếu chưa có (idempotent)
async function ensureColumnExists(pool, table, column, definition) {
  const [cols] = await pool.query(
    `SELECT COLUMN_NAME FROM information_schema.COLUMNS 
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [table, column]
  );
  if (cols.length === 0) {
    try {
      await pool.query(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    } catch (e) {
      // Bỏ qua nếu cột đã tồn tại
    }
  }
}

// Bảng cấu hình ngân hàng của nhà trọ
async function ensureHouseBankingSettingsTable() {
  const pool = await getPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS house_banking_settings (
      id INT AUTO_INCREMENT PRIMARY KEY,
      house_id INT NOT NULL UNIQUE,
      bank_bin VARCHAR(20) DEFAULT '',
      bank_name VARCHAR(100) DEFAULT '',
      bank_account VARCHAR(50) DEFAULT '',
      bank_holder_name VARCHAR(150) DEFAULT '',
      webhook_secret VARCHAR(120) DEFAULT NULL,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )
  `);

  await ensureColumnExists(pool, 'house_banking_settings', 'webhook_secret', 'VARCHAR(120) NULL');

  // Đảm bảo bảng utility_bills có các cột phục vụ QR & đối soát
  await ensureColumnExists(pool, 'utility_bills', 'payment_code', 'VARCHAR(50) NULL');
  await ensureColumnExists(pool, 'utility_bills', 'paid_amount', 'DECIMAL(12,2) DEFAULT 0.00');
  await ensureColumnExists(pool, 'utility_bills', 'transaction_id', 'VARCHAR(100) NULL');
  await ensureColumnExists(pool, 'utility_bills', 'qr_code_url', 'TEXT NULL');

  // Tự động chuẩn hóa các mã payment_code cũ còn chứa dấu '_' sang dạng chỉ gồm chữ + số
  try {
    await pool.query(
      "UPDATE utility_bills SET payment_code = REPLACE(payment_code, '_', '') WHERE payment_code LIKE '%\\_%'"
    );
  } catch {
    // Bỏ qua nếu không thể cập nhật
  }
}

// Bảng lưu lịch sử giao dịch Webhook (Casso / VietQR)
async function ensurePaymentTables() {
  await ensureHouseBankingSettingsTable();
  const pool = await getPool();

  await pool.query(`
    CREATE TABLE IF NOT EXISTS payment_transactions (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      casso_id BIGINT UNIQUE NOT NULL,
      bill_id BIGINT NULL,
      payment_code VARCHAR(50) NULL,
      amount DECIMAL(12,2) NOT NULL,
      description TEXT NOT NULL,
      bank_sub_acc_id VARCHAR(50) NULL,
      transaction_time DATETIME NOT NULL,
      raw_payload JSON NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);
}

// Map tên ngân hàng sang mã BIN VietQR
const BANK_BIN_MAP = {
  'MB': '970422',
  'MB BANK': '970422',
  'MBBANK': '970422',
  'VIETCOMBANK': '970436',
  'VCB': '970436',
  'TECHCOMBANK': '970407',
  'TCB': '970407',
  'ACB': '970416',
  'VPBANK': '970432',
  'VPB': '970432',
  'BIDV': '970418',
  'VIETINBANK': '970415',
  'CTG': '970415',
  'TPBANK': '970423',
  'TPB': '970423',
  'AGRIBANK': '970405',
  'VIB': '970441',
  'HDBANK': '970437',
  'SACOMBANK': '970403',
  'STB': '970403',
  'OCB': '970448',
  'SHB': '970443',
};

function resolveBankBin(bankNameOrBin) {
  if (!bankNameOrBin) return '970422';
  const clean = String(bankNameOrBin).trim().toUpperCase();
  if (/^\d{6}$/.test(clean)) return clean;
  return BANK_BIN_MAP[clean] || '970422';
}

// Lấy cài đặt tài khoản ngân hàng của nhà trọ
async function getHouseBankingSettings(houseId = 1) {
  await ensureHouseBankingSettingsTable();
  const pool = await getPool();
  const [rows] = await pool.query(
    'SELECT * FROM house_banking_settings WHERE house_id = ?',
    [houseId]
  );

  if (rows.length === 0) {
    return {
      houseId: Number(houseId),
      bankBin: '',
      bankName: '',
      bankAccount: '',
      bankHolderName: '',
      webhookSecret: '',
    };
  }

  const r = rows[0];
  return {
    id: r.id,
    houseId: r.house_id,
    bankBin: r.bank_bin || '',
    bankName: r.bank_name || '',
    bankAccount: r.bank_account || '',
    bankHolderName: r.bank_holder_name || '',
    webhookSecret: r.webhook_secret || '',
    updatedAt: r.updated_at,
  };
}

// Cập nhật cài đặt ngân hàng của nhà trọ
async function saveHouseBankingSettings(houseId = 1, data = {}) {
  await ensureHouseBankingSettingsTable();
  const pool = await getPool();

  const bankName = data.bankName ? String(data.bankName).trim() : '';
  const bankBin = data.bankBin
    ? String(data.bankBin).trim()
    : bankName
      ? resolveBankBin(bankName)
      : '';
  const bankAccount = data.bankAccount ? String(data.bankAccount).trim() : '';
  const bankHolderName = data.bankHolderName ? String(data.bankHolderName).trim().toUpperCase() : '';
  const webhookSecret = data.webhookSecret !== undefined ? String(data.webhookSecret || '').trim() || null : null;

  await pool.query(
    `INSERT INTO house_banking_settings (house_id, bank_bin, bank_name, bank_account, bank_holder_name, webhook_secret)
     VALUES (?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       bank_bin = VALUES(bank_bin),
       bank_name = VALUES(bank_name),
       bank_account = VALUES(bank_account),
       bank_holder_name = VALUES(bank_holder_name),
       webhook_secret = VALUES(webhook_secret),
       updated_at = CURRENT_TIMESTAMP`,
    [houseId, bankBin, bankName, bankAccount, bankHolderName, webhookSecret]
  );

  return await getHouseBankingSettings(houseId);
}

// Sinh mã định danh thanh toán duy nhất chỉ gồm chữ + số (chuẩn NAPAS 247, không chứa ký tự đặc biệt như '_')
function generateBillPaymentCode(bill) {
  const roomClean = String(bill.roomNumber || bill.roomId || '101').replace(/[^\d]/g, '') || '101';
  const month = String(bill.month || new Date().getMonth() + 1);
  const billIdPart = bill.id ? String(bill.id) : '';
  return `HD${roomClean}T${month}${billIdPart ? `B${billIdPart}` : ''}`;
}

// Sinh đường dẫn mã VietQR động chuẩn NAPAS (trả về chuỗi rỗng nếu chưa cấu hình số tài khoản)
function buildVietQrUrl({ bankBin, bankAccount, bankHolderName, amount, paymentCode }) {
  const cleanAccount = String(bankAccount || '').replace(/\s+/g, '');
  if (!cleanAccount) return '';
  const bin = resolveBankBin(bankBin);
  const acc = encodeURIComponent(cleanAccount);
  const amt = Math.round(Number(amount) || 0);
  const cleanCode = String(paymentCode || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  const code = encodeURIComponent(cleanCode);
  const name = encodeURIComponent(String(bankHolderName || '').trim().toUpperCase());

  return `https://img.vietqr.io/image/${bin}-${acc}-compact2.png?amount=${amt}&addInfo=${code}&accountName=${name}`;
}

// Xử lý 1 bản ghi giao dịch từ Webhook Casso / SePay (hỗ trợ giới hạn theo houseId để tránh gạch nhầm giữa các chủ trọ)
async function processCassoRecord(record, scopedHouseId = null) {
  await ensurePaymentTables();
  const pool = await getPool();

  const cassoId = Number(record.id) || Math.floor(Date.now() / 1000);
  const amount = Number(record.amount) || 0;
  const description = String(record.description || '').trim();
  const transactionTime = record.when ? new Date(record.when) : new Date();
  const bankSubAccId = record.bank_sub_acc_id || record.subAccount || null;

  // 1. Chống xử lý trùng lặp giao dịch (Idempotency)
  const [existing] = await pool.query(
    'SELECT id FROM payment_transactions WHERE casso_id = ?',
    [cassoId]
  );
  if (existing.length > 0) {
    return { status: 'already_processed', cassoId };
  }

  // 2. Tìm mã thanh toán trong nội dung chuyển khoản
  // Hỗ trợ cả mã chuẩn chữ+số (HD101T12B15) lẫn trường hợp ngân hàng/người dùng chèn khoảng trắng hoặc xóa '_' (HD 101 T12 B15 / HD101T12 15)
  const upperDesc = description.toUpperCase();
  const match =
    upperDesc.match(/HD[\s_-]*\d+[\s_-]*T\d+(?:[\s_-]*B?\d+)?/) ||
    upperDesc.match(/HD[A-Z0-9_]+(?:\s+\d+)?/) ||
    upperDesc.match(/TRO[A-Z0-9_]+(?:\s+\d+)?/);
  let matchedBill = null;
  let detectedCode = match ? match[0].trim() : null;
  const compactDetectedCode = detectedCode ? detectedCode.replace(/[^A-Z0-9]/g, '') : null;
  const baseDetectedCode = detectedCode ? detectedCode.split(/\s+/)[0].replace(/[^A-Z0-9]/g, '') : null;
  const houseClause = scopedHouseId ? ' AND r.boarding_house_id = ?' : '';

  if (detectedCode) {
    const queryParams = scopedHouseId
      ? [detectedCode, compactDetectedCode, baseDetectedCode, detectedCode, Number(scopedHouseId)]
      : [detectedCode, compactDetectedCode, baseDetectedCode, detectedCode];
    const [bills] = await pool.query(
      `SELECT b.*, r.title AS room_title, r.boarding_house_id, h.name AS house_name, l.user_id AS landlord_user_id
       FROM utility_bills b
       LEFT JOIN rooms r ON b.room_id = r.id
       LEFT JOIN boarding_houses h ON r.boarding_house_id = h.id
       LEFT JOIN landlords l ON b.landlord_id = l.id
       WHERE (
         b.payment_code = ?
         OR REPLACE(REPLACE(REPLACE(UPPER(COALESCE(b.payment_code, '')), '_', ''), '-', ''), ' ', '') = ?
         OR REPLACE(REPLACE(REPLACE(UPPER(COALESCE(b.payment_code, '')), '_', ''), '-', ''), ' ', '') = ?
         OR b.bill_number = ?
       )
         AND b.status != 'paid'${houseClause}
       ORDER BY b.id DESC LIMIT 1`,
      queryParams
    );

    if (bills.length > 0) {
      matchedBill = bills[0];
    }
  }

  // Nếu chưa tìm thấy mã cụ thể, thử trích xuất số phòng từ nội dung (ưu tiên giới hạn theo houseId)
  if (!matchedBill) {
    const roomMatch = upperDesc.match(/P[\s\.]?(\d{2,4})/) || upperDesc.match(/PHONG[\s\.]?(\d{2,4})/);
    if (roomMatch) {
      const roomNum = roomMatch[1];
      const queryParams = scopedHouseId ? [`%${roomNum}%`, roomNum, Number(scopedHouseId)] : [`%${roomNum}%`, roomNum];
      const [bills] = await pool.query(
        `SELECT b.*, r.title AS room_title, r.boarding_house_id, h.name AS house_name, l.user_id AS landlord_user_id
         FROM utility_bills b
         LEFT JOIN rooms r ON b.room_id = r.id
         LEFT JOIN boarding_houses h ON r.boarding_house_id = h.id
         LEFT JOIN landlords l ON b.landlord_id = l.id
         WHERE (LOWER(r.title) LIKE ? OR b.room_id = ?)
           AND b.status != 'paid'${houseClause}
         ORDER BY b.id DESC LIMIT 1`,
        queryParams
      );
      if (bills.length > 0) {
        matchedBill = bills[0];
        detectedCode = detectedCode || `AUTO_MATCH_P${roomNum}`;
      }
    }
  }

  // 3. Nếu tìm thấy hóa đơn và số tiền chuyển >= số tiền cần thu
  let billUpdated = false;
  if (matchedBill && amount >= (Number(matchedBill.total_amount) - 1000)) { // Cho phép dung sai 1000đ
    await pool.query(
      `UPDATE utility_bills 
       SET status = 'paid', 
           paid_at = ?, 
           payment_method = 'banking', 
           paid_amount = ?,
           transaction_id = ?
       WHERE id = ?`,
      [transactionTime, amount, String(cassoId), matchedBill.id]
    );
    billUpdated = true;

    // Tự động gửi thông báo nhận tiền cho chủ trọ (gắn đúng boarding_house_id)
    if (matchedBill.landlord_user_id) {
      try {
        const roomLabel = matchedBill.room_title || `Phòng #${matchedBill.room_id}`;
        const housePrefix = matchedBill.house_name ? `[${matchedBill.house_name}] ` : '';
        await createNotification({
          userId: matchedBill.landlord_user_id,
          boardingHouseId: matchedBill.boarding_house_id || scopedHouseId || null,
          title: 'Đã nhận thanh toán chuyển khoản',
          message: `${housePrefix}${roomLabel} vừa thanh toán ${amount.toLocaleString('vi-VN')}đ (mã ${detectedCode || matchedBill.payment_code || matchedBill.id}). Hệ thống đã tự động gạch nợ hóa đơn.`,
          type: 'payment',
          link: null,
        });
      } catch (notifErr) {
        console.warn('Lỗi tạo thông báo thanh toán:', notifErr.message);
      }
    }
  }

  // 4. Lưu lại lịch sử giao dịch ngân hàng
  await pool.query(
    `INSERT INTO payment_transactions (casso_id, bill_id, payment_code, amount, description, bank_sub_acc_id, transaction_time, raw_payload)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      cassoId,
      matchedBill ? matchedBill.id : null,
      detectedCode,
      amount,
      description,
      bankSubAccId,
      transactionTime,
      JSON.stringify(record),
    ]
  );

  return {
    status: 'success',
    cassoId,
    billUpdated,
    matchedBillId: matchedBill ? matchedBill.id : null,
    amount,
  };
}

// Lấy danh sách giao dịch gần đây (lọc theo userId của chủ trọ nếu không phải admin)
async function listRecentTransactions(limit = 20, userId = null) {
  await ensurePaymentTables();
  const pool = await getPool();
  if (userId) {
    const [rows] = await pool.query(
      `SELECT DISTINCT t.*, b.month, b.total_amount AS bill_total, r.title AS room_title
       FROM payment_transactions t
       LEFT JOIN utility_bills b ON t.bill_id = b.id
       LEFT JOIN rooms r ON b.room_id = r.id
       LEFT JOIN landlords l ON b.landlord_id = l.id
       LEFT JOIN house_banking_settings hbs ON hbs.bank_account = t.bank_sub_acc_id
       LEFT JOIN boarding_houses bh ON hbs.house_id = bh.id
       LEFT JOIN landlords l2 ON bh.landlord_id = l2.id
       WHERE l.user_id = ? OR l2.user_id = ?
       ORDER BY t.transaction_time DESC LIMIT ?`,
      [Number(userId), Number(userId), Number(limit)]
    );
    return rows;
  }

  const [rows] = await pool.query(
    `SELECT t.*, b.month, b.total_amount AS bill_total, r.title AS room_title
     FROM payment_transactions t
     LEFT JOIN utility_bills b ON t.bill_id = b.id
     LEFT JOIN rooms r ON b.room_id = r.id
     ORDER BY t.transaction_time DESC LIMIT ?`,
    [Number(limit)]
  );
  return rows;
}

module.exports = {
  ensurePaymentTables,
  getHouseBankingSettings,
  saveHouseBankingSettings,
  generateBillPaymentCode,
  buildVietQrUrl,
  processCassoRecord,
  listRecentTransactions,
  resolveBankBin,
};
