const express = require('express');
const {
  createBillHandler,
  updateBillHandler,
  deleteBillHandler,
  listBillsHandler,
} = require('../controllers/billController');
const { authenticateToken } = require('../middlewares/authMiddleware');

const router = express.Router();

router.get('/', authenticateToken, listBillsHandler);
router.post('/', authenticateToken, createBillHandler);
router.put('/:id', authenticateToken, updateBillHandler);
router.delete('/:id', authenticateToken, deleteBillHandler);

module.exports = router;
