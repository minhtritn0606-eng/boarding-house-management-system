const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const app = require('../src/app');
const {
  analyzeQuery,
  mergeCriteriaWithContext,
  applyCriteriaFilter,
  describeActiveCriteria,
  hasExplicitRoomSearchSignal,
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

test('Chatbot v2.0: hiểu giá tiếng Việt tự nhiên ("2tr5", "2 triệu rưỡi", "tầm 2tr"), tên đường, tiện ích mở rộng và sắp xếp', () => {
  // 1. Dạng "dưới 2tr5"
  const q1 = analyzeQuery('tìm phòng dưới 2tr5 có wifi và nóng lạnh ở đường Lê Trung Đình');
  assert.equal(q1.maxPrice, 2500000);
  assert.equal(q1.minPrice, null);
  assert.equal(q1.locationKeyword, 'lê trung đình');
  assert.ok(q1.amenities.includes('Wifi'));
  assert.ok(q1.amenities.includes('Nóng lạnh'));
  assert.equal(q1.isGeneralFaq, false);

  // 2. Dạng "khoảng 2 triệu rưỡi" -> tạo cửa sổ giá 2tr - 3tr
  const q2 = analyzeQuery('phòng khoảng 2 triệu rưỡi ở Hải Châu');
  assert.equal(q2.approxPrice, 2500000);
  assert.equal(q2.minPrice, 2000000);
  assert.equal(q2.maxPrice, 3000000);
  assert.equal(q2.district, 'Hải Châu');

  // 3. Dạng khoảng "từ 1tr5 đến 2tr8"
  const q3 = analyzeQuery('phòng từ 1tr5 đến 2tr8 có bếp và wc riêng');
  assert.equal(q3.minPrice, 1500000);
  assert.equal(q3.maxPrice, 2800000);
  assert.ok(q3.amenities.includes('Bếp'));
  assert.ok(q3.amenities.includes('WC riêng'));

  // 4. Dạng sắp xếp "rẻ nhất" & loại phòng "nhà nguyên căn"
  const q4 = analyzeQuery('phòng nào rẻ nhất ở Ngũ Hành Sơn');
  assert.equal(q4.sortBy, 'price_asc');
  assert.equal(q4.district, 'Ngũ Hành Sơn');
  assert.equal(q4.maxPrice, null);

  const q5 = analyzeQuery('tìm nhà nguyên căn rộng nhất');
  assert.equal(q5.roomType, 'house');
  assert.equal(q5.sortBy, 'area_desc');

  const rooms = [
    { id: 1, title: 'Phòng A', price: 2800000, area: 25, house_district: 'Ngũ Hành Sơn', house_address: '30 Lê Trung Đình', amenities: 'Wifi tốc độ cao, Nóng lạnh', room_type: 'private' },
    { id: 2, title: 'Phòng B', price: 1800000, area: 15, house_district: 'Ngũ Hành Sơn', house_address: '10 Mỹ An', amenities: 'Điều hòa', room_type: 'private' },
    { id: 3, title: 'Phòng C', price: 2200000, area: 20, house_district: 'Ngũ Hành Sơn', house_address: '26 Lê Trung Đình', amenities: 'Wifi, Bình nóng lạnh', room_type: 'private' },
  ];

  // Lọc theo tên đường + giá dưới 2tr5 + tiện ích
  const matchedStreet = applyCriteriaFilter(rooms, q1);
  assert.deepEqual(matchedStreet.map((r) => r.id), [3]);

  // Lọc + sắp xếp rẻ nhất trước
  const sortedCheapest = applyCriteriaFilter(rooms, q4);
  assert.deepEqual(sortedCheapest.map((r) => r.id), [2, 3, 1]);
});

test('Chatbot v2.0: chặn câu hỏi ngoài phạm vi (out_of_scope) không trả phòng ngẫu nhiên', () => {
  const oos1 = analyzeQuery('hôm nay thời tiết đà nẵng thế nào');
  assert.equal(hasExplicitRoomSearchSignal('hôm nay thời tiết đà nẵng thế nào', oos1), false);
  assert.equal(oos1.isGeneralFaq, false);

  const oos2 = analyzeQuery('viết code python giúp tôi');
  assert.equal(hasExplicitRoomSearchSignal('viết code python giúp tôi', oos2), false);

  const inScope = analyzeQuery('phòng có wifi ở Hải Châu');
  assert.equal(hasExplicitRoomSearchSignal('phòng có wifi ở Hải Châu', inScope), true);
  assert.equal(inScope.isGeneralFaq, false);
});

test('Chatbot v2.0: lệnh "tìm mới" chỉ đặt lại bộ lọc (context={}) và KHÔNG trả danh sách phòng chung', async () => {
  const { handleChatbotMessage } = require('../src/controllers/chatbotController');
  let statusCode = 0;
  let payload = null;
  const mockRes = {
    status(code) {
      statusCode = code;
      return this;
    },
    json(data) {
      payload = data;
      return this;
    },
  };

  await handleChatbotMessage(
    { body: { message: 'tìm mới', context: { district: 'Hải Châu', maxPrice: 2000000 } } },
    mockRes
  );

  assert.equal(statusCode, 200);
  assert.equal(payload.intent, 'reset_filter');
  assert.deepEqual(payload.suggestedRooms, []);
  assert.deepEqual(payload.context, {});
  assert.match(payload.reply, /đặt lại bộ lọc/i);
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
