const express = require('express');
const {
  createPostHandler,
  listPostsHandler,
  getPostDetailsHandler,
  updatePostHandler,
  deletePostHandler,
  recheckPostAIHandler,
  trackPostViewHandler,
  trackPostContactHandler,
  listAmenitiesHandler,
  listRoomTypesHandler,
} = require('../controllers/postController');
const { authenticateToken, optionalAuth } = require('../middlewares/authMiddleware');

const router = express.Router();

// Danh mục tiện ích & loại phòng chuẩn từ CSDL
router.get('/amenities/list', listAmenitiesHandler);
router.get('/room-types/list', listRoomTypesHandler);

router.get('/', optionalAuth, listPostsHandler);
router.get('/:id', optionalAuth, getPostDetailsHandler);
router.post('/:id/track-view', trackPostViewHandler);
router.post('/:id/track-contact', trackPostContactHandler);

router.post('/', authenticateToken, createPostHandler);
router.put('/:id', authenticateToken, updatePostHandler);
router.delete('/:id', authenticateToken, deletePostHandler);
router.post('/:id/recheck-ai', authenticateToken, recheckPostAIHandler);

module.exports = router;
