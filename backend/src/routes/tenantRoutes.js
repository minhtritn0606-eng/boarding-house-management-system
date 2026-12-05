const express = require('express');
const {
  createTenantHandler,
  updateTenantHandler,
  deleteTenantHandler,
  listTenantsHandler,
} = require('../controllers/tenantController');
const { authenticateToken } = require('../middlewares/authMiddleware');

const router = express.Router();

router.get('/', authenticateToken, listTenantsHandler);
router.post('/', authenticateToken, createTenantHandler);
router.put('/:id', authenticateToken, updateTenantHandler);
router.delete('/:id', authenticateToken, deleteTenantHandler);

module.exports = router;
