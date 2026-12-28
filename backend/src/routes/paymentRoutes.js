const express = require('express');
const router = express.Router();
const paymentController = require('../controllers/paymentController');
const { authenticateToken, authorizeRoles } = require('../middlewares/authMiddleware');
const requireLandlordOrAdmin = authorizeRoles('landlord', 'admin');

// Webhook chính thức nhận từ Casso.vn (tương thích ngược) & Multi-tenant SePay/Casso theo từng nhà trọ
router.post('/casso-webhook', paymentController.handleCassoWebhook);
router.post('/webhook/:houseId', paymentController.handleHouseWebhook);

// Lấy thông tin mã VietQR của hóa đơn
router.get('/qr/:billId', authenticateToken, requireLandlordOrAdmin, paymentController.getBillPaymentQr);

// Cấu hình tài khoản ngân hàng nhà trọ
router.get('/banking/:houseId', authenticateToken, requireLandlordOrAdmin, paymentController.getHouseBanking);
router.put('/banking/:houseId', authenticateToken, requireLandlordOrAdmin, paymentController.updateHouseBanking);

// Lịch sử giao dịch ngân hàng
router.get('/transactions', authenticateToken, requireLandlordOrAdmin, paymentController.listTransactions);

// Thử nghiệm giả lập webhook (Test Mode)
router.post('/simulate-webhook', authenticateToken, requireLandlordOrAdmin, paymentController.simulateWebhook);

module.exports = router;
