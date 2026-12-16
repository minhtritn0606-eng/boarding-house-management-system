const { getPool } = require('../config/database');
const paymentModel = require('../models/paymentModel');
const { isAdmin, checkBillOwnership, checkHouseOwnership } = require('../utils/ownershipHelper');

// Chuẩn hóa payload Webhook từ SePay, Casso V1 (mảng) hoặc Casso V2 (object) về cùng 1 format
function normalizeWebhookRecords(body = {}) {
  // 1. SePay format: { id, transferType: 'in', transferAmount, content, transactionDate, accountNumber }
  if (body.transferAmount !== undefined || body.content !== undefined) {
    if (body.transferType && String(body.transferType).toLowerCase() !== 'in') {
      return [];
    }
    return [
      {
        id: body.id || Math.floor(Date.now() / 1000),
        amount: Number(body.transferAmount || body.amount || 0),
        description: body.content || body.description || '',
        when: body.transactionDate || body.when || new Date().toISOString(),
        bank_sub_acc_id: body.accountNumber || body.subAccount || null,
      },
    ];
  }

  // 2. Casso V1 format: { data: [ { id, amount, description, when, bank_sub_acc_id } ] }
  if (Array.isArray(body.data)) {
    return body.data;
  }

  // 3. Casso V2 format: { data: { id, amount, description, transactionDateTime, accountNumber } }
  if (body.data && typeof body.data === 'object') {
    const d = body.data;
    return [
      {
        id: d.id || Math.floor(Date.now() / 1000),
        amount: Number(d.amount || 0),
        description: d.description || '',
        when: d.transactionDateTime || d.when || new Date().toISOString(),
        bank_sub_acc_id: d.accountNumber || d.bank_sub_acc_id || null,
      },
    ];
  }

  return [];
}

function extractIncomingWebhookToken(req) {
  const cassoToken = req.headers['secure-token'];
  if (cassoToken) return String(cassoToken).trim();

  const authHeader = req.headers['authorization'];
  if (authHeader) {
    const raw = String(authHeader).trim();
    const match = raw.match(/^(?:Apikey|Bearer)\s+(.+)$/i);
    return match ? match[1].trim() : raw;
  }
  return '';
}

// 1a. Webhook đa nhà trọ (SePay / Casso V1 & V2): POST /api/payments/webhook/:houseId
async function handleHouseWebhook(req, res) {
  try {
    const houseId = Number(req.params.houseId);
    if (!houseId) {
      return res.status(400).json({ error: 1, message: 'houseId không hợp lệ' });
    }

    const banking = await paymentModel.getHouseBankingSettings(houseId);
    const expectedSecret = banking.webhookSecret || process.env.CASSO_SECURE_TOKEN || '';
    if (expectedSecret) {
      const incomingToken = extractIncomingWebhookToken(req);
      if (incomingToken !== expectedSecret) {
        console.warn(`Webhook Unauthorized for house #${houseId}`);
        return res.status(401).json({ error: 1, message: 'Invalid webhook secret / API key' });
      }
    }

    const records = normalizeWebhookRecords(req.body);
    if (records.length === 0) {
      return res.json({ error: 0, success: true, message: 'No incoming credit transactions to process' });
    }

    const results = [];
    for (const record of records) {
      const result = await paymentModel.processCassoRecord(record, houseId);
      results.push(result);
    }

    return res.json({
      error: 0,
      success: true,
      message: 'House webhook processed successfully',
      houseId,
      count: results.length,
      results,
    });
  } catch (error) {
    console.error('Error handling house webhook:', error);
    return res.status(500).json({ error: 1, message: error.message });
  }
}

// 1b. Webhook chung nhận từ Casso.vn / SePay (tương thích ngược)
async function handleCassoWebhook(req, res) {
  try {
    const incomingToken = extractIncomingWebhookToken(req);

    // Kiểm tra token bảo mật nếu môi trường có đặt
    if (process.env.CASSO_SECURE_TOKEN && incomingToken !== process.env.CASSO_SECURE_TOKEN) {
      console.warn('Casso Webhook Unauthorized: Invalid secure-token');
      return res.status(401).json({ error: 1, message: 'Invalid secure-token' });
    }

    const records = normalizeWebhookRecords(req.body);
    if (records.length === 0) {
      return res.json({ error: 0, success: true, message: 'No data to process' });
    }

    const results = [];
    for (const record of records) {
      const result = await paymentModel.processCassoRecord(record);
      results.push(result);
    }

    return res.json({
      error: 0,
      success: true,
      message: 'Webhook processed successfully',
      count: results.length,
      results,
    });
  } catch (error) {
    console.error('Error handling Casso webhook:', error);
    return res.status(500).json({ error: 1, message: error.message });
  }
}

// 2. Lấy thông tin mã VietQR động của một hóa đơn cụ thể
async function getBillPaymentQr(req, res) {
  try {
    const { billId } = req.params;
    const ownership = await checkBillOwnership(req, Number(billId));
    if (!ownership.exists) {
      return res.status(404).json({ error: 1, message: 'Không tìm thấy hóa đơn' });
    }
    if (!ownership.allowed) {
      return res.status(403).json({ error: 1, message: 'Bạn không có quyền xem mã QR hóa đơn này' });
    }

    const pool = await getPool();

    const [bills] = await pool.query(
      `SELECT b.*, r.title AS room_title, r.boarding_house_id, h.name AS house_name, u.full_name AS tenant_name
       FROM utility_bills b
       LEFT JOIN rooms r ON b.room_id = r.id
       LEFT JOIN boarding_houses h ON r.boarding_house_id = h.id
       LEFT JOIN tenants t ON b.tenant_id = t.id
       LEFT JOIN users u ON t.user_id = u.id
       WHERE b.id = ? LIMIT 1`,
      [billId]
    );

    if (bills.length === 0) {
      return res.status(404).json({ error: 1, message: 'Không tìm thấy hóa đơn' });
    }

    const bill = bills[0];
    const houseId = bill.boarding_house_id || 1;
    const banking = await paymentModel.getHouseBankingSettings(houseId);

    // Tạo mới hoặc chuẩn hóa mã payment_code (chỉ gồm chữ + số, loại bỏ dấu '_' để tránh ngân hàng xóa ký tự đặc biệt làm lệch webhook)
    let paymentCode = String(bill.payment_code || '').trim();
    if (!paymentCode || /[^A-Za-z0-9]/.test(paymentCode)) {
      paymentCode = paymentModel.generateBillPaymentCode({
        id: bill.id,
        roomNumber: bill.room_title || `P.${bill.room_id}`,
        month: new Date(bill.month).getMonth() + 1,
        year: new Date(bill.month).getFullYear(),
      });

      // Lưu mã chuẩn hóa vào CSDL
      await pool.query('UPDATE utility_bills SET payment_code = ? WHERE id = ?', [paymentCode, bill.id]);
    }

    const qrUrl = paymentModel.buildVietQrUrl({
      bankBin: banking.bankBin,
      bankAccount: banking.bankAccount,
      bankHolderName: banking.bankHolderName,
      amount: bill.total_amount,
      paymentCode: paymentCode,
    });

    return res.json({
      error: 0,
      billId: Number(bill.id),
      roomNumber: bill.room_title || `P.${bill.room_id}`,
      totalAmount: Number(bill.total_amount),
      status: bill.status,
      paymentCode,
      qrUrl,
      banking,
    });
  } catch (error) {
    console.error('Error getBillPaymentQr:', error);
    return res.status(500).json({ error: 1, message: error.message });
  }
}

// 3. Lấy thông tin tài khoản ngân hàng của nhà trọ
async function getHouseBanking(req, res) {
  try {
    const houseId = Number(req.params.houseId) || 1;
    const ownership = await checkHouseOwnership(req, houseId);
    if (!ownership.exists) {
      return res.status(404).json({ error: 1, message: 'Không tìm thấy nhà trọ' });
    }
    if (!ownership.allowed) {
      return res.status(403).json({ error: 1, message: 'Bạn không có quyền xem thông tin ngân hàng của nhà trọ này' });
    }
    const settings = await paymentModel.getHouseBankingSettings(houseId);
    return res.json({ error: 0, settings });
  } catch (error) {
    return res.status(500).json({ error: 1, message: error.message });
  }
}

// 4. Lưu/Cập nhật thông tin tài khoản ngân hàng nhà trọ
async function updateHouseBanking(req, res) {
  try {
    const houseId = Number(req.params.houseId || 1);
    const ownership = await checkHouseOwnership(req, houseId);
    if (!ownership.exists) {
      return res.status(404).json({ error: 1, message: 'Không tìm thấy cơ sở nhà trọ' });
    }
    if (!ownership.allowed) {
      return res.status(403).json({ error: 1, message: 'Bạn không có quyền thay đổi tài khoản ngân hàng cơ sở này' });
    }

    const { bankName, bankAccount, bankHolderName, bankBin, webhookSecret } = req.body;

    const updated = await paymentModel.saveHouseBankingSettings(houseId, {
      bankName,
      bankAccount,
      bankHolderName,
      bankBin,
      webhookSecret,
    });

    return res.json({
      error: 0,
      message: 'Cập nhật thông tin ngân hàng thành công',
      settings: updated,
    });
  } catch (error) {
    return res.status(500).json({ error: 1, message: error.message });
  }
}

// 5. Xem lịch sử giao dịch chuyển khoản gần đây (lọc theo chủ trọ đang đăng nhập)
async function listTransactions(req, res) {
  try {
    const limit = Number(req.query.limit) || 30;
    const scopedUserId = isAdmin(req) ? null : req.user?.id;
    const transactions = await paymentModel.listRecentTransactions(limit, scopedUserId);
    return res.json({ error: 0, transactions });
  } catch (error) {
    return res.status(500).json({ error: 1, message: error.message });
  }
}

// 6. Endpoint giả lập Webhook để thử nghiệm gạch nợ tự động (Test Mode)
async function simulateWebhook(req, res) {
  try {
    const { billId, amount, description } = req.body;
    if (billId) {
      const ownership = await checkBillOwnership(req, Number(billId));
      if (!ownership.exists) {
        return res.status(404).json({ error: 1, message: 'Không tìm thấy hóa đơn' });
      }
      if (!ownership.allowed) {
        return res.status(403).json({ error: 1, message: 'Bạn không có quyền thao tác trên hóa đơn này' });
      }
    }
    let paymentCode = 'HDTEST';
    let targetAmount = Number(amount) || 2500000;

    if (billId) {
      const pool = await getPool();
      const [bills] = await pool.query('SELECT * FROM utility_bills WHERE id = ?', [billId]);
      if (bills.length > 0) {
        const rawCode = bills[0].payment_code || paymentModel.generateBillPaymentCode({
          id: bills[0].id,
          month: new Date(bills[0].month).getMonth() + 1,
        });
        paymentCode = String(rawCode).replace(/[^A-Za-z0-9]/g, '').toUpperCase();
        targetAmount = amount ? Number(amount) : Number(bills[0].total_amount);
      }
    }

    const fakeCassoId = Math.floor(Date.now() / 1000);
    const fakeRecord = {
      id: fakeCassoId,
      amount: targetAmount,
      description: description || `TEST CHUYEN TIEN ${paymentCode}`,
      when: new Date().toISOString().replace('T', ' ').slice(0, 19),
      bank_sub_acc_id: '0905888999',
    };

    const result = await paymentModel.processCassoRecord(fakeRecord);

    return res.json({
      error: 0,
      message: 'Simulated webhook processed successfully',
      simulatedRecord: fakeRecord,
      result,
    });
  } catch (error) {
    return res.status(500).json({ error: 1, message: error.message });
  }
}

module.exports = {
  normalizeWebhookRecords,
  extractIncomingWebhookToken,
  handleHouseWebhook,
  handleCassoWebhook,
  getBillPaymentQr,
  getHouseBanking,
  updateHouseBanking,
  listTransactions,
  simulateWebhook,
};
