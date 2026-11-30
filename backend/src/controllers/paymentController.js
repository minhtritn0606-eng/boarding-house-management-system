const { getPool } = require('../config/database');
const paymentModel = require('../models/paymentModel');
const { getBillById } = require('../models/billModel');

const DEFAULT_SECURE_TOKEN = process.env.CASSO_SECURE_TOKEN || 'nhatro_secret_token_2026';

// 1. Webhook nhận biến động số dư từ Casso.vn
async function handleCassoWebhook(req, res) {
  try {
    const secureToken = req.headers['secure-token'];

    // Kiểm tra token bảo mật nếu môi trường có đặt
    if (process.env.CASSO_SECURE_TOKEN && secureToken !== process.env.CASSO_SECURE_TOKEN) {
      console.warn('Casso Webhook Unauthorized: Invalid secure-token');
      return res.status(401).json({ error: 1, message: 'Invalid secure-token' });
    }

    const { data } = req.body;
    if (!Array.isArray(data) || data.length === 0) {
      return res.json({ error: 0, message: 'No data to process' });
    }

    const results = [];
    for (const record of data) {
      const result = await paymentModel.processCassoRecord(record);
      results.push(result);
    }

    return res.json({
      error: 0,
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

    // Tạo mã payment_code nếu chưa có
    let paymentCode = bill.payment_code;
    if (!paymentCode) {
      paymentCode = paymentModel.generateBillPaymentCode({
        id: bill.id,
        roomNumber: bill.room_title || `P.${bill.room_id}`,
        month: new Date(bill.month).getMonth() + 1,
        year: new Date(bill.month).getFullYear(),
      });

      // Lưu mã vào CSDL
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
    const houseId = req.params.houseId || 1;
    const settings = await paymentModel.getHouseBankingSettings(Number(houseId));
    return res.json({ error: 0, settings });
  } catch (error) {
    return res.status(500).json({ error: 1, message: error.message });
  }
}

// 4. Lưu/Cập nhật thông tin tài khoản ngân hàng nhà trọ
async function updateHouseBanking(req, res) {
  try {
    const houseId = req.params.houseId || 1;
    const { bankName, bankAccount, bankHolderName, bankBin } = req.body;

    const updated = await paymentModel.saveHouseBankingSettings(Number(houseId), {
      bankName,
      bankAccount,
      bankHolderName,
      bankBin,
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

// 5. Xem lịch sử giao dịch chuyển khoản gần đây
async function listTransactions(req, res) {
  try {
    const limit = Number(req.query.limit) || 20;
    const transactions = await paymentModel.listRecentTransactions(limit);
    return res.json({ error: 0, transactions });
  } catch (error) {
    return res.status(500).json({ error: 1, message: error.message });
  }
}

// 6. Endpoint giả lập Webhook để thử nghiệm gạch nợ tự động (Test Mode)
async function simulateWebhook(req, res) {
  try {
    const { billId, amount, description } = req.body;
    let paymentCode = 'HDTEST';
    let targetAmount = Number(amount) || 2500000;

    if (billId) {
      const pool = await getPool();
      const [bills] = await pool.query('SELECT * FROM utility_bills WHERE id = ?', [billId]);
      if (bills.length > 0) {
        paymentCode = bills[0].payment_code || paymentModel.generateBillPaymentCode({
          id: bills[0].id,
          month: new Date(bills[0].month).getMonth() + 1,
        });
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
  handleCassoWebhook,
  getBillPaymentQr,
  getHouseBanking,
  updateHouseBanking,
  listTransactions,
  simulateWebhook,
};
