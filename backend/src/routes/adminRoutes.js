const express = require('express');
const {
  getAdminStats,
  getAllUsers,
  getPendingUsers,
  updateUserApproval,
  updateUserRole,
  deleteUser,
  getAllHousesAdmin,
  getAllRoomsAdmin,
  toggleRoomPublishAdmin,
  approvePostAdmin,
  rejectPostAdmin,
  recheckPostAIAdmin,
  deleteRoomAdmin,
  getAllBillsAdmin,
} = require('../controllers/adminController');
const {
  getAdminAnalytics,
  getUserDetailAdmin,
  updateUserInfoAdmin,
  toggleUserLockAdmin,
  getPhysicalRoomsAdmin,
  updatePhysicalRoomAdmin,
  getPostDetailAdmin,
  requestPostRevisionAdmin,
  updatePostModerationStatusAdmin,
  getCatalogItemsAdmin,
  createCatalogItemAdmin,
  updateCatalogItemAdmin,
  deleteCatalogItemAdmin,
  getAuditLogsAdmin,
  broadcastSystemNotificationAdmin,
  getAdminNotifications,
} = require('../controllers/adminExtendedController');
const { authenticateToken, authorizeRoles } = require('../middlewares/authMiddleware');

const router = express.Router();

// Bảo vệ toàn bộ tuyến Admin bằng xác thực JWT & phân quyền Admin
router.use(authenticateToken, authorizeRoles('admin'));

// 1. Thống kê tổng quan & Biểu đồ phân tích
router.get('/stats', getAdminStats);
router.get('/analytics', getAdminAnalytics);

// 2. Quản lý người dùng & Phê duyệt tài khoản
router.get('/users', getAllUsers);
router.get('/users/:id/detail', getUserDetailAdmin);
router.put('/users/:id', updateUserInfoAdmin);
router.patch('/users/:id/lock', toggleUserLockAdmin);
router.get('/pending-users', getPendingUsers);
router.patch('/users/:id/approval', updateUserApproval);
router.put('/users/:id/approval', updateUserApproval);
router.put('/users/:id/role', updateUserRole);
router.delete('/users/:id', deleteUser);

// 3. Quản lý Cơ sở / Dãy trọ & Phòng trọ vật lý
router.get('/houses', getAllHousesAdmin);
router.get('/physical-rooms', getPhysicalRoomsAdmin);
router.put('/physical-rooms/:id', updatePhysicalRoomAdmin);

// 4. Quản lý bài đăng & Kiểm duyệt AI
router.get('/rooms', getAllRoomsAdmin);
router.get('/posts/:id/detail', getPostDetailAdmin);
router.patch('/rooms/:id/toggle-publish', toggleRoomPublishAdmin);
router.post('/rooms/:id/approve', approvePostAdmin);
router.post('/rooms/:id/reject', rejectPostAdmin);
router.post('/rooms/:id/request-revision', requestPostRevisionAdmin);
router.patch('/rooms/:id/moderation-status', updatePostModerationStatusAdmin);
router.post('/rooms/:id/recheck-ai', recheckPostAIAdmin);
router.delete('/rooms/:id', deleteRoomAdmin);

// 5. Quản lý Danh mục phòng, Tiện ích & Khu vực Đà Nẵng
router.get('/catalog', getCatalogItemsAdmin);
router.post('/catalog', createCatalogItemAdmin);
router.put('/catalog/:id', updateCatalogItemAdmin);
router.delete('/catalog/:id', deleteCatalogItemAdmin);

// 6. Nhật ký hoạt động & Thông báo hệ thống
router.get('/audit-logs', getAuditLogsAdmin);
router.post('/broadcast-notification', broadcastSystemNotificationAdmin);
router.get('/notifications', getAdminNotifications);

// 7. Hóa đơn tổng hợp (giữ tương thích API cũ)
router.get('/bills', getAllBillsAdmin);

module.exports = router;
