const express = require('express');
const {
  createRoomHandler,
  updateRoomHandler,
  deleteRoomHandler,
  publishRoomHandler,
  getRoomDetailsHandler,
  listPublishedRoomsHandler,
} = require('../controllers/roomController');
const { authenticateToken, optionalAuth, authorizeRoles } = require('../middlewares/authMiddleware');

const router = express.Router();
const requireLandlordOrAdmin = authorizeRoles('landlord', 'admin');

router.get('/', optionalAuth, listPublishedRoomsHandler);
router.get('/:id', getRoomDetailsHandler);
router.post('/', authenticateToken, requireLandlordOrAdmin, createRoomHandler);
router.put('/:id', authenticateToken, requireLandlordOrAdmin, updateRoomHandler);
router.delete('/:id', authenticateToken, requireLandlordOrAdmin, deleteRoomHandler);
router.post('/:id/publish', authenticateToken, requireLandlordOrAdmin, publishRoomHandler);

module.exports = router;
