const express = require('express');
const {
  createBillHandler,
  updateBillHandler,
  deleteBillHandler,
  listBillsHandler,
  batchScanMetersHandler,
} = require('../controllers/billController');
const { authenticateToken } = require('../middlewares/authMiddleware');

const router = express.Router();

router.post('/batch-scan-meters', authenticateToken, batchScanMetersHandler);
router.get('/', authenticateToken, listBillsHandler);
router.post('/', authenticateToken, createBillHandler);
router.put('/:id', authenticateToken, updateBillHandler);
router.delete('/:id', authenticateToken, deleteBillHandler);

module.exports = router;
