const {
  getUserNotifications,
  markNotificationAsRead,
  markAllNotificationsAsRead,
  getUnreadCount,
  deleteNotification,
  registerPushToken,
  unregisterPushToken,
} = require('../models/notificationModel');
const { registerSseClient } = require('../services/realtimeService');
const { isValidExpoPushToken } = require('../services/pushNotificationService');

/**
 * Mở luồng Server-Sent Events (SSE) cho người dùng đã xác thực
 */
function streamNotificationsHandler(req, res) {
  const userId = req.user?.id;
  if (!userId) {
    return res.status(401).json({ message: 'Vui lòng đăng nhập' });
  }
  registerSseClient({
    userId,
    role: req.user?.role,
    req,
    res,
  });
}

/**
 * Lấy danh sách thông báo và số lượng chưa đọc của người dùng hiện tại
 */
async function getNotificationsHandler(req, res) {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ message: 'Vui lòng đăng nhập để xem thông báo' });
    }

    const limit = req.query.limit ? Number(req.query.limit) : 30;
    const notifications = await getUserNotifications(userId, limit);
    const unreadCount = await getUnreadCount(userId);

    return res.status(200).json({
      notifications,
      unreadCount,
    });
  } catch (error) {
    console.error('Lỗi lấy danh sách thông báo:', error);
    return res.status(500).json({ message: 'Không thể tải thông báo', error: error.message });
  }
}

/**
 * Đánh dấu một thông báo là đã đọc
 */
async function markAsReadHandler(req, res) {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ message: 'Vui lòng đăng nhập' });
    }

    const notificationId = Number(req.params.id);
    await markNotificationAsRead(notificationId, userId);
    const unreadCount = await getUnreadCount(userId);

    return res.status(200).json({ message: 'Đã đánh dấu đã đọc', unreadCount });
  } catch (error) {
    return res.status(500).json({ message: 'Lỗi khi cập nhật thông báo', error: error.message });
  }
}

/**
 * Đánh dấu tất cả thông báo là đã đọc
 */
async function markAllAsReadHandler(req, res) {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ message: 'Vui lòng đăng nhập' });
    }

    await markAllNotificationsAsRead(userId);

    return res.status(200).json({ message: 'Đã đánh dấu tất cả thông báo là đã đọc', unreadCount: 0 });
  } catch (error) {
    return res.status(500).json({ message: 'Lỗi khi cập nhật thông báo', error: error.message });
  }
}

/**
 * Xóa một thông báo
 */
async function deleteNotificationHandler(req, res) {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ message: 'Vui lòng đăng nhập' });
    }

    const notificationId = Number(req.params.id);
    const success = await deleteNotification(notificationId, userId);
    const unreadCount = await getUnreadCount(userId);

    if (!success) {
      return res.status(404).json({ message: 'Không tìm thấy thông báo hoặc bạn không có quyền xóa' });
    }

    return res.status(200).json({ message: 'Đã xóa thông báo thành công', unreadCount });
  } catch (error) {
    console.error('Lỗi khi xóa thông báo:', error);
    return res.status(500).json({ message: 'Lỗi khi xóa thông báo', error: error.message });
  }
}

/**
 * Đăng ký Expo Push Token cho thiết bị di động của người dùng
 */
async function registerPushTokenHandler(req, res) {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ message: 'Vui lòng đăng nhập' });
    }

    const token = String(req.body?.token || '').trim();
    const platform = String(req.body?.platform || 'unknown').slice(0, 30);
    if (!isValidExpoPushToken(token)) {
      return res.status(400).json({ message: 'Expo Push Token không hợp lệ' });
    }

    await registerPushToken(userId, token, platform);
    return res.status(200).json({ message: 'Đã đăng ký nhận thông báo đẩy thành công' });
  } catch (error) {
    console.error('Lỗi đăng ký push token:', error);
    return res.status(500).json({ message: 'Không thể đăng ký push token', error: error.message });
  }
}

/**
 * Hủy đăng ký Expo Push Token khi đăng xuất trên thiết bị di động
 */
async function unregisterPushTokenHandler(req, res) {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ message: 'Vui lòng đăng nhập' });
    }

    const token = String(req.body?.token || '').trim();
    if (token) {
      await unregisterPushToken(userId, token);
    }
    return res.status(200).json({ message: 'Đã hủy đăng ký thông báo đẩy' });
  } catch (error) {
    return res.status(500).json({ message: 'Không thể hủy push token', error: error.message });
  }
}

module.exports = {
  streamNotificationsHandler,
  getNotificationsHandler,
  markAsReadHandler,
  markAllAsReadHandler,
  deleteNotificationHandler,
  registerPushTokenHandler,
  unregisterPushTokenHandler,
};
