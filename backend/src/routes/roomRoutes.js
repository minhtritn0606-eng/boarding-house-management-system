const express = require('express');
const {
  createRoomHandler,
  updateRoomHandler,
  deleteRoomHandler,
  publishRoomHandler,
  getRoomDetailsHandler,
  listPublishedRoomsHandler,
} = require('../controllers/roomController');
const { authenticateToken, optionalAuth } = require('../middlewares/authMiddleware');

const router = express.Router();

router.get('/', optionalAuth, listPublishedRoomsHandler);
router.get('/:id', getRoomDetailsHandler);
router.post('/', authenticateToken, createRoomHandler);
router.put('/:id', authenticateToken, updateRoomHandler);
router.delete('/:id', authenticateToken, deleteRoomHandler);
router.post('/:id/publish', authenticateToken, publishRoomHandler);

module.exports = router;
