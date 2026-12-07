/**
 * Realtime Server-Sent Events (SSE) Hub
 * Đẩy thông báo, trạng thái khóa tài khoản và cập nhật quản trị theo thời gian thực
 * mà không cần cài thêm thư viện hay polling liên tục.
 */

const clientsByUserId = new Map();
const adminClients = new Set();

function formatSseMessage(eventName, payload) {
  return `event: ${eventName}\ndata: ${JSON.stringify(payload || {})}\n\n`;
}

function safeWrite(res, chunk) {
  try {
    if (!res.writableEnded) {
      res.write(chunk);
    }
  } catch {
    // Client đã đóng kết nối
  }
}

/**
 * Đăng ký một kết nối SSE mới cho người dùng đã xác thực
 */
function registerSseClient({ userId, role, req, res }) {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }

  const uid = Number(userId);
  if (!clientsByUserId.has(uid)) {
    clientsByUserId.set(uid, new Set());
  }
  clientsByUserId.get(uid).add(res);

  const isAdmin = String(role || '').toLowerCase() === 'admin';
  if (isAdmin) {
    adminClients.add(res);
  }

  // Gửi tín hiệu xác nhận kết nối thành công
  safeWrite(res, formatSseMessage('connected', { userId: uid, role, ts: Date.now() }));

  // Giữ kết nối sống mỗi 25 giây để tránh proxy/trình duyệt tự ngắt
  const heartbeat = setInterval(() => {
    safeWrite(res, `: ping ${Date.now()}\n\n`);
  }, 25000);

  const cleanup = () => {
    clearInterval(heartbeat);
    const set = clientsByUserId.get(uid);
    if (set) {
      set.delete(res);
      if (set.size === 0) {
        clientsByUserId.delete(uid);
      }
    }
    if (isAdmin) {
      adminClients.delete(res);
    }
  };

  req.on('close', cleanup);
  req.on('error', cleanup);
}

/**
 * Gửi sự kiện realtime tới tất cả tab/thiết bị đang mở của 1 user
 */
function emitToUser(userId, eventName, payload = {}) {
  const set = clientsByUserId.get(Number(userId));
  if (!set || set.size === 0) return;
  const msg = formatSseMessage(eventName, { ...payload, ts: Date.now() });
  for (const res of set) {
    safeWrite(res, msg);
  }
}

/**
 * Gửi sự kiện realtime tới tất cả Admin đang online
 */
function emitToAdmins(eventName, payload = {}) {
  if (adminClients.size === 0) return;
  const msg = formatSseMessage(eventName, { ...payload, ts: Date.now() });
  for (const res of adminClients) {
    safeWrite(res, msg);
  }
}

module.exports = {
  registerSseClient,
  emitToUser,
  emitToAdmins,
};
