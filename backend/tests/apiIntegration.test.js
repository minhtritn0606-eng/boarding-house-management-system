const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const app = require('../src/app');
const {
  analyzeQuery,
  mergeCriteriaWithContext,
  applyCriteriaFilter,
  describeActiveCriteria,
} = require('../src/controllers/chatbotController');

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, () => {
      resolve({ server, port: server.address().port });
    });
  });
}

function request(server, path, options = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: server.address().port,
        path,
        method: options.method || 'GET',
        headers: {
          'Content-Type': 'application/json',
          ...(options.headers || {}),
        },
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => {
          data += chunk;
        });
        res.on('end', () => {
          resolve({ statusCode: res.statusCode, body: data ? JSON.parse(data) : null });
        });
      }
    );

    req.on('error', reject);
    if (options.body) req.write(JSON.stringify(options.body));
    req.end();
  });
}

test('Chatbot Query: lọc chuẩn giá "trên 4 triệu" và trả về 0 phòng khi không có phòng phù hợp', () => {
  const q = analyzeQuery('có phòng trọ nào trên 4 triệu không');
  assert.equal(q.minPrice, 4000000);
  assert.equal(q.maxPrice, null);

  // Đảm bảo chuyển từ ngữ cảnh "dưới 2 triệu" sang "trên 4 triệu" sẽ tự xóa maxPrice cũ
  const merged = mergeCriteriaWithContext(q, { maxPrice: 2000000, district: 'Hải Châu' }, null);
  assert.equal(merged.minPrice, 4000000);
  assert.equal(merged.maxPrice, null);

  const sampleRooms = [
    { id: 1, title: 'Phòng A', price: 1800000, area: 18, house_district: 'Hải Châu' },
    { id: 2, title: 'Phòng B', price: 2500000, area: 22, house_district: 'Hải Châu' },
    { id: 3, title: 'Phòng C', price: 3500000, area: 25, house_district: 'Hải Châu' },
  ];
  const filtered = applyCriteriaFilter(sampleRooms, merged);
  assert.equal(filtered.length, 0);
  assert.match(describeActiveCriteria(merged), /≥ 4 triệu/);
});

test('API Integration: kiểm tra quy định mật khẩu đăng ký (>= 8 ký tự, chữ + số, khớp xác nhận)', async () => {
  const { server } = await startServer();

  try {
    const tooShort = await request(server, '/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Nguyen Van A',
        email: 'shortpass@example.com',
        password: 'abc12',
        confirmPassword: 'abc12',
        role: 'poster',
      },
    });
    assert.equal(tooShort.statusCode, 400);
    assert.match(tooShort.body?.message || '', /8 ký tự/i);

    const noDigit = await request(server, '/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Nguyen Van A',
        email: 'nodigit@example.com',
        password: 'abcdefgh',
        confirmPassword: 'abcdefgh',
        role: 'poster',
      },
    });
    assert.equal(noDigit.statusCode, 400);
    assert.match(noDigit.body?.message || '', /chữ cái.*chữ số/i);

    const mismatch = await request(server, '/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Nguyen Van A',
        email: 'mismatch@example.com',
        password: 'password123',
        confirmPassword: 'password456',
        role: 'poster',
      },
    });
    assert.equal(mismatch.statusCode, 400);
    assert.match(mismatch.body?.message || '', /không khớp/i);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('API Integration: chặn đăng ký vai trò admin và trả 404 JSON cho route không tồn tại', async () => {
  const { server } = await startServer();

  try {
    const adminRegister = await request(server, '/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Hacker Admin',
        email: 'hacker@example.com',
        password: 'password123',
        role: 'admin',
      },
    });
    assert.ok([400, 403].includes(adminRegister.statusCode));

    const notFound = await request(server, '/api/does-not-exist-xyz');
    assert.equal(notFound.statusCode, 404);
    assert.ok(notFound.body?.message);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
