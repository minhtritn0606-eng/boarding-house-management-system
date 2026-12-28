const express = require('express');
const {
  createBillHandler,
  updateBillHandler,
  deleteBillHandler,
  listBillsHandler,
  batchScanMetersHandler,
} = require('../controllers/billController');
const { authenticateToken, authorizeRoles } = require('../middlewares/authMiddleware');

const router = express.Router();
const requireLandlordOrAdmin = authorizeRoles('landlord', 'admin');

router.post('/batch-scan-meters', authenticateToken, requireLandlordOrAdmin, batchScanMetersHandler);
router.get('/', authenticateToken, requireLandlordOrAdmin, listBillsHandler);
router.post('/', authenticateToken, requireLandlordOrAdmin, createBillHandler);
router.put('/:id', authenticateToken, requireLandlordOrAdmin, updateBillHandler);
router.delete('/:id', authenticateToken, requireLandlordOrAdmin, deleteBillHandler);

module.exports = router;
