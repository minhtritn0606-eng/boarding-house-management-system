const test = require('node:test');
const assert = require('node:assert/strict');
const dbConfig = require('../src/config/database');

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

function reloadModule(relPath) {
  const fullPath = require.resolve(relPath);
  delete require.cache[fullPath];
  return require(fullPath);
}

test('Web Nhóm 1: GET /api/posts?mine=true trả 401 khi chưa đăng nhập', async () => {
  const { listPostsHandler } = reloadModule('../src/controllers/postController');
  const req = { query: { mine: 'true' }, user: null };
  const res = createMockRes();
  await listPostsHandler(req, res);
  assert.equal(res.statusCode, 401);
  assert.match(res.body?.message || '', /đăng nhập/i);
});

test('Web Nhóm 1: GET /api/posts công khai ép lọc active + approved kể cả khi truyền ?status=pending hoặc ?ownerEmail', async () => {
  const originalGetPool = dbConfig.getPool;
  const capturedQueries = [];

  dbConfig.getPool = async () => ({
    query: async (sql, params) => {
      capturedQueries.push({ sql: String(sql), params: params || [] });
      if (String(sql).includes('SHOW COLUMNS')) return [[{ Field: 'amenities' }]];
      return [[]];
    },
  });

  try {
    reloadModule('../src/models/postModel');
    const { listPostsHandler } = reloadModule('../src/controllers/postController');

    const req = { query: { status: 'pending', ownerEmail: 'other@example.com' }, user: null };
    const res = createMockRes();
    await listPostsHandler(req, res);
    assert.equal(res.statusCode, 200);

    const selectQuery = capturedQueries.find((q) => q.sql.includes('FROM posts p'));
    assert.ok(selectQuery, 'Phải chạy truy vấn bảng posts');
    assert.match(selectQuery.sql, /p\.status = 'active' OR p\.status = 'available'/);
    assert.match(selectQuery.sql, /p\.ai_review_status IS NULL OR p\.ai_review_status = 'approved'/);
  } finally {
    dbConfig.getPool = originalGetPool;
    reloadModule('../src/models/postModel');
    reloadModule('../src/controllers/postController');
  }
});

test('Web Nhóm 1: parseAiFlags xử lý an toàn chuỗi JSON lỗi mà không văng SyntaxError', () => {
  const { parseAiFlags } = reloadModule('../src/models/postModel');
  assert.deepEqual(parseAiFlags('["Giá thấp bất thường"]'), ['Giá thấp bất thường']);
  assert.deepEqual(parseAiFlags('[broken_json'), ['[broken_json']);
  assert.deepEqual(parseAiFlags('Cảnh báo text thường'), ['Cảnh báo text thường']);
  assert.deepEqual(parseAiFlags(null), []);
});

test('Web Nhóm 1: Admin pending_queue lọc gộp pending/needs_review/needs_revision và toggleRoomPublishAdmin đồng bộ ai_review_status', async () => {
  const originalGetPool = dbConfig.getPool;
  const executed = [];

  dbConfig.getPool = async () => ({
    query: async (sql, params) => {
      const sqlStr = String(sql);
      executed.push({ sql: sqlStr, params: params || [] });
      if (sqlStr.includes('SELECT id, status FROM posts WHERE id = ?')) {
        return [[{ id: Number(params[0]), status: Number(params[0]) === 101 ? 'pending' : 'active' }]];
      }
      return [[]];
    },
  });

  try {
    const { getAllRoomsAdmin, toggleRoomPublishAdmin } = reloadModule('../src/controllers/adminController');

    // 1. pending_queue
    const reqList = { query: { status: 'pending_queue' } };
    const resList = createMockRes();
    await getAllRoomsAdmin(reqList, resList);
    assert.equal(resList.statusCode, 200);
    const listQuery = executed.find((q) => q.sql.includes('FROM posts p'));
    assert.ok(listQuery);
    assert.match(listQuery.sql, /p\.status IN \('pending', 'needs_review', 'needs_revision'\)/);

    // 2. Bật hiển thị bài đang pending -> đồng bộ active + ai_review_status = approved
    const resPub = createMockRes();
    await toggleRoomPublishAdmin({ params: { id: '101' } }, resPub);
    assert.equal(resPub.statusCode, 200);
    assert.equal(resPub.body?.status, 'active');
    const pubUpdate = executed.find((q) => q.sql.includes("status = 'active'") && q.sql.includes("ai_review_status = 'approved'"));
    assert.ok(pubUpdate, 'Phải đồng bộ ai_review_status = approved khi bật hiển thị bài đăng');

    // 3. Ẩn bài đang active -> chuyển sang hidden (không đẩy về pending)
    const resHide = createMockRes();
    await toggleRoomPublishAdmin({ params: { id: '102' } }, resHide);
    assert.equal(resHide.statusCode, 200);
    assert.equal(resHide.body?.status, 'hidden');
  } finally {
    dbConfig.getPool = originalGetPool;
    reloadModule('../src/controllers/adminController');
  }
});
