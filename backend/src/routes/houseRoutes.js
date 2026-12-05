const express = require('express');
const {
  createHouseHandler,
  updateHouseHandler,
  deleteHouseHandler,
  listHousesHandler,
  getHouseUtilitiesHandler,
  saveHouseUtilitiesHandler,
} = require('../controllers/houseController');
const { authenticateToken, optionalAuth } = require('../middlewares/authMiddleware');

const router = express.Router();

router.get('/', optionalAuth, listHousesHandler);
router.post('/', authenticateToken, createHouseHandler);
router.get('/:id/utilities', authenticateToken, getHouseUtilitiesHandler);
router.put('/:id/utilities', authenticateToken, saveHouseUtilitiesHandler);
router.post('/:id/utilities', authenticateToken, saveHouseUtilitiesHandler);
router.put('/:id', authenticateToken, updateHouseHandler);
router.delete('/:id', authenticateToken, deleteHouseHandler);

module.exports = router;
