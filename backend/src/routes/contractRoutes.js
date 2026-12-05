const express = require('express');
const {
  createContractHandler,
  cancelContractHandler,
  listContractsHandler,
} = require('../controllers/contractController');
const { authenticateToken } = require('../middlewares/authMiddleware');

const router = express.Router();

router.get('/', authenticateToken, listContractsHandler);
router.post('/', authenticateToken, createContractHandler);
router.post('/:id/cancel', authenticateToken, cancelContractHandler);

module.exports = router;
