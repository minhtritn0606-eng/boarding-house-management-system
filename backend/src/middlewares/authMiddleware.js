const jwt = require('jsonwebtoken');
const { getPool } = require('../config/database');

const JWT_SECRET = process.env.JWT_SECRET || 'boarding-house-super-secret-key-2026';

async function checkUserLockedStatus(userId) {
  if (!userId) return { exists: true, isLocked: false };
  try {
    const pool = await getPool();
    const [rows] = await pool.query('SELECT is_locked FROM users WHERE id = ? LIMIT 1', [userId]);
    if (rows.length === 0) {
      return { exists: false, isLocked: false };
    }
    return { exists: true, isLocked: Number(rows[0].is_locked || 0) === 1 };
  } catch (err) {
    // Không chặn nếu cột/bảng chưa kịp khởi tạo
    return { exists: true, isLocked: false };
  }
}

async function authenticateToken(req, res, next) {
  const authHeader = req.headers.authorization || req.headers.Authorization;
  const queryToken = typeof req.query?.token === 'string' ? req.query.token.trim() : '';
  const token =
    authHeader && authHeader.startsWith('Bearer ')
      ? authHeader.split(' ')[1]
      : req.path === '/stream' && queryToken
        ? queryToken
        : '';

  if (!token) {
    return res.status(401).json({ message: 'Authorization token missing' });
  }

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const status = await checkUserLockedStatus(payload.id);
    if (!status.exists) {
      return res.status(401).json({
        code: 'ACCOUNT_NOT_FOUND',
        message: 'Tài khoản không còn tồn tại trên hệ thống.',
      });
    }
    if (status.isLocked) {
      return res.status(401).json({
        code: 'ACCOUNT_LOCKED',
        message: 'Tài khoản của bạn đã bị Quản trị viên tạm khóa. Phiên đăng nhập đã kết thúc.',
      });
    }
    req.user = payload;
    return next();
  } catch (error) {
    return res.status(401).json({ message: 'Invalid or expired token' });
  }
}

async function optionalAuth(req, res, next) {
  const authHeader = req.headers.authorization || req.headers.Authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.split(' ')[1];
    try {
      const payload = jwt.verify(token, JWT_SECRET);
      const status = await checkUserLockedStatus(payload.id);
      if (status.exists && !status.isLocked) {
        req.user = payload;
      }
    } catch (error) {
      // ignore invalid token in optional mode
    }
  }
  return next();
}

function authorizeRoles(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ message: 'Authentication required' });
    }

    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ message: 'Access denied' });
    }

    return next();
  };
}

module.exports = {
  authenticateToken,
  optionalAuth,
  authorizeRoles,
};
