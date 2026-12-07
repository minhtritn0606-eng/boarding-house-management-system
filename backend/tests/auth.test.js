const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');

const dbConfig = require('../src/config/database');

const JWT_SECRET = process.env.JWT_SECRET || 'boarding-house-super-secret-key-2026';

function loadAuthMiddlewareWithMockPool(queryImpl) {
  dbConfig.getPool = async () => ({ query: queryImpl });
  const mwPath = require.resolve('../src/middlewares/authMiddleware');
  delete require.cache[mwPath];
  return require(mwPath);
}

function createMockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

test('Auth Middleware: từ chối khi thiếu token', async () => {
  const { authenticateToken } = loadAuthMiddlewareWithMockPool(async () => [[{ is_locked: 0 }]]);
  const req = { headers: {}, path: '/me', query: {} };
  const res = createMockRes();
  let nextCalled = false;

  await authenticateToken(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 401);
});

test('Auth Middleware: từ chối khi token không hợp lệ', async () => {
  const { authenticateToken } = loadAuthMiddlewareWithMockPool(async () => [[{ is_locked: 0 }]]);
  const req = { headers: { authorization: 'Bearer invalid.jwt.token' }, path: '/me', query: {} };
  const res = createMockRes();
  let nextCalled = false;

  await authenticateToken(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 401);
});

test('Auth Middleware: chặn ngay với ACCOUNT_LOCKED khi tài khoản bị khóa', async () => {
  const { authenticateToken } = loadAuthMiddlewareWithMockPool(async () => [[{ is_locked: 1 }]]);
  const token = jwt.sign({ id: 42, email: 'locked@test.vn', role: 'landlord' }, JWT_SECRET, { expiresIn: '1h' });
  const req = { headers: { authorization: `Bearer ${token}` }, path: '/me', query: {} };
  const res = createMockRes();
  let nextCalled = false;

  await authenticateToken(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 401);
  assert.equal(res.body?.code, 'ACCOUNT_LOCKED');
});

test('Auth Middleware: cho phép tài khoản hoạt động và chỉ chấp nhận query token cho /stream', async () => {
  const { authenticateToken } = loadAuthMiddlewareWithMockPool(async () => [[{ is_locked: 0 }]]);
  const token = jwt.sign({ id: 7, email: 'active@test.vn', role: 'landlord' }, JWT_SECRET, { expiresIn: '1h' });

  const streamReq = { headers: {}, path: '/stream', query: { token } };
  const streamRes = createMockRes();
  let streamNext = false;
  await authenticateToken(streamReq, streamRes, () => {
    streamNext = true;
  });
  assert.equal(streamNext, true);
  assert.equal(streamReq.user?.id, 7);

  const normalReq = { headers: {}, path: '/profile', query: { token } };
  const normalRes = createMockRes();
  let normalNext = false;
  await authenticateToken(normalReq, normalRes, () => {
    normalNext = true;
  });
  assert.equal(normalNext, false);
  assert.equal(normalRes.statusCode, 401);
});

test('Role Authorization: chặn non-admin truy cập tuyến Admin', () => {
  const { authorizeRoles } = loadAuthMiddlewareWithMockPool(async () => [[{ is_locked: 0 }]]);
  const guard = authorizeRoles('admin');

  const landlordReq = { user: { id: 2, role: 'landlord' } };
  const landlordRes = createMockRes();
  let landlordNext = false;
  guard(landlordReq, landlordRes, () => {
    landlordNext = true;
  });
  assert.equal(landlordNext, false);
  assert.equal(landlordRes.statusCode, 403);

  const adminReq = { user: { id: 1, role: 'admin' } };
  const adminRes = createMockRes();
  let adminNext = false;
  guard(adminReq, adminRes, () => {
    adminNext = true;
  });
  assert.equal(adminNext, true);
});
