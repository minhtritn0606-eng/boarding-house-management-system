const express = require('express');
const {
  createTenantHandler,
  updateTenantHandler,
  deleteTenantHandler,
  listTenantsHandler,
} = require('../controllers/tenantController');
const { authenticateToken, authorizeRoles } = require('../middlewares/authMiddleware');

const router = express.Router();
const requireLandlordOrAdmin = authorizeRoles('landlord', 'admin');

router.get('/', authenticateToken, requireLandlordOrAdmin, listTenantsHandler);
router.post('/', authenticateToken, requireLandlordOrAdmin, createTenantHandler);
router.put('/:id', authenticateToken, requireLandlordOrAdmin, updateTenantHandler);
router.delete('/:id', authenticateToken, requireLandlordOrAdmin, deleteTenantHandler);

module.exports = router;
