const express = require('express');
const {
  streamNotificationsHandler,
  getNotificationsHandler,
  markAsReadHandler,
  markAllAsReadHandler,
  deleteNotificationHandler,
  registerPushTokenHandler,
  unregisterPushTokenHandler,
} = require('../controllers/notificationController');
const { authenticateToken } = require('../middlewares/authMiddleware');

const router = express.Router();

router.get('/stream', authenticateToken, streamNotificationsHandler);
router.post('/push-token', authenticateToken, registerPushTokenHandler);
router.delete('/push-token', authenticateToken, unregisterPushTokenHandler);
router.get('/', authenticateToken, getNotificationsHandler);
router.put('/read-all', authenticateToken, markAllAsReadHandler);
router.put('/:id/read', authenticateToken, markAsReadHandler);
router.delete('/:id', authenticateToken, deleteNotificationHandler);

module.exports = router;
