const express = require('express');
const router = express.Router();
const paymentController = require('../controllers/paymentController');
const { authenticateToken } = require('../middlewares/authMiddleware');

// Webhook chính thức nhận từ Casso.vn (tương thích ngược) & Multi-tenant SePay/Casso theo từng nhà trọ
router.post('/casso-webhook', paymentController.handleCassoWebhook);
router.post('/webhook/:houseId', paymentController.handleHouseWebhook);

// Lấy thông tin mã VietQR của hóa đơn
router.get('/qr/:billId', authenticateToken, paymentController.getBillPaymentQr);

// Cấu hình tài khoản ngân hàng nhà trọ
router.get('/banking/:houseId', authenticateToken, paymentController.getHouseBanking);
router.put('/banking/:houseId', authenticateToken, paymentController.updateHouseBanking);

// Lịch sử giao dịch ngân hàng
router.get('/transactions', authenticateToken, paymentController.listTransactions);

// Thử nghiệm giả lập webhook (Test Mode)
router.post('/simulate-webhook', authenticateToken, paymentController.simulateWebhook);

module.exports = router;
