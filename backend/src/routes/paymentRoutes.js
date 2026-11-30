const express = require('express');
const router = express.Router();
const paymentController = require('../controllers/paymentController');

// Webhook chính thức nhận từ Casso.vn
router.post('/casso-webhook', paymentController.handleCassoWebhook);

// Lấy thông tin mã VietQR của hóa đơn
router.get('/qr/:billId', paymentController.getBillPaymentQr);

// Cấu hình tài khoản ngân hàng nhà trọ
router.get('/banking/:houseId', paymentController.getHouseBanking);
router.put('/banking/:houseId', paymentController.updateHouseBanking);

// Lịch sử giao dịch ngân hàng
router.get('/transactions', paymentController.listTransactions);

// Thử nghiệm giả lập webhook (Test Mode)
router.post('/simulate-webhook', paymentController.simulateWebhook);

module.exports = router;
