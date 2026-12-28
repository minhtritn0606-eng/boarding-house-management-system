const express = require('express');
const {
  createContractHandler,
  cancelContractHandler,
  listContractsHandler,
} = require('../controllers/contractController');
const { authenticateToken, authorizeRoles } = require('../middlewares/authMiddleware');

const router = express.Router();
const requireLandlordOrAdmin = authorizeRoles('landlord', 'admin');

router.get('/', authenticateToken, requireLandlordOrAdmin, listContractsHandler);
router.post('/', authenticateToken, requireLandlordOrAdmin, createContractHandler);
router.post('/:id/cancel', authenticateToken, requireLandlordOrAdmin, cancelContractHandler);

module.exports = router;
