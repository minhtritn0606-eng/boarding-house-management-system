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
const { optionalAuth } = require('../middlewares/authMiddleware');

const router = express.Router();

// Danh mục tiện ích & loại phòng chuẩn từ CSDL
router.get('/amenities/list', listAmenitiesHandler);
router.get('/room-types/list', listRoomTypesHandler);

router.get('/', optionalAuth, listPostsHandler);
router.get('/:id', optionalAuth, getPostDetailsHandler);
router.post('/:id/track-view', trackPostViewHandler);
router.post('/:id/track-contact', trackPostContactHandler);

router.post('/', optionalAuth, createPostHandler);
router.put('/:id', optionalAuth, updatePostHandler);
router.delete('/:id', optionalAuth, deletePostHandler);
router.post('/:id/recheck-ai', optionalAuth, recheckPostAIHandler);

module.exports = router;
