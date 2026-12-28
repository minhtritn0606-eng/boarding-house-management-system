const express = require('express');
const {
  createHouseHandler,
  updateHouseHandler,
  deleteHouseHandler,
  listHousesHandler,
  getHouseUtilitiesHandler,
  saveHouseUtilitiesHandler,
} = require('../controllers/houseController');
const { authenticateToken, authorizeRoles } = require('../middlewares/authMiddleware');

const router = express.Router();
const requireLandlordOrAdmin = authorizeRoles('landlord', 'admin');

router.get('/', authenticateToken, requireLandlordOrAdmin, listHousesHandler);
router.post('/', authenticateToken, requireLandlordOrAdmin, createHouseHandler);
router.get('/:id/utilities', authenticateToken, requireLandlordOrAdmin, getHouseUtilitiesHandler);
router.put('/:id/utilities', authenticateToken, requireLandlordOrAdmin, saveHouseUtilitiesHandler);
router.post('/:id/utilities', authenticateToken, requireLandlordOrAdmin, saveHouseUtilitiesHandler);
router.put('/:id', authenticateToken, requireLandlordOrAdmin, updateHouseHandler);
router.delete('/:id', authenticateToken, requireLandlordOrAdmin, deleteHouseHandler);

module.exports = router;
