const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const jwt = require('jsonwebtoken');

const dbConfig = require('../src/config/database');
const { ensureLandlordRecord } = require('../src/utils/userResolver');

const JWT_SECRET = process.env.JWT_SECRET || 'boarding-house-super-secret-key-2026';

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

test('ensureLandlordRecord: xử lý an toàn race condition ER_DUP_ENTRY với UNIQUE(user_id)', async () => {
  let selectCalls = 0;
  const mockDb = {
    async query(sql) {
      const s = String(sql);
      if (s.includes('SELECT id FROM landlords')) {
        selectCalls += 1;
        return selectCalls === 1 ? [[]] : [[{ id: 200055 }]];
      }
      if (s.includes('INSERT INTO landlords')) {
        const dupErr = new Error('Duplicate entry for key uq_landlords_user_id');
        dupErr.code = 'ER_DUP_ENTRY';
        dupErr.errno = 1062;
        throw dupErr;
      }
      return [[]];
    },
  };

  const landlordId = await ensureLandlordRecord(mockDb, {
    userId: 100012,
    companyName: 'Nhà trọ An Bình',
    address: 'Liên Chiểu, Đà Nẵng',
  });
  assert.equal(landlordId, 200055);
  assert.equal(selectCalls, 2);
});

test('createUser: bọc MySQL transaction và rollback sạch khi lỗi tạo boarding_houses', async () => {
  const originalGetPool = dbConfig.getPool;
  let began = false;
  let committed = false;
  let rolledBack = false;
  let released = false;

  const mockConn = {
    async beginTransaction() {
      began = true;
    },
    async commit() {
      committed = true;
    },
    async rollback() {
      rolledBack = true;
    },
    release() {
      released = true;
    },
    async query(sql) {
      const s = String(sql);
      if (s.includes('INSERT INTO users')) return [{ insertId: 100099 }];
      if (s.includes('SELECT id FROM landlords')) return [[]];
      if (s.includes('INSERT INTO landlords')) return [{ insertId: 200099 }];
      if (s.includes('INSERT INTO boarding_houses')) {
        throw new Error('Simulated boarding_houses failure');
      }
      return [[]];
    },
  };

  dbConfig.getPool = async () => ({
    async query() {
      return [[]];
    },
    async getConnection() {
      return mockConn;
    },
  });

  try {
    const { createUser } = reloadModule('../src/models/userModel');
    await assert.rejects(
      () =>
        createUser({
          fullName: 'Chủ trọ Test Rollback',
          email: 'rollback@example.com',
          password: 'Password123',
          phone: '0905111222',
          role: 'landlord',
          propertyName: 'Nhà trọ Rollback',
          propertyAddress: '100 Tôn Đức Thắng, Đà Nẵng',
        }),
      /Simulated boarding_houses failure/
    );

    assert.equal(began, true);
    assert.equal(committed, false);
    assert.equal(rolledBack, true);
    assert.equal(released, true);
  } finally {
    dbConfig.getPool = originalGetPool;
    reloadModule('../src/models/userModel');
  }
});

test('createUser: vai trò poster chỉ tạo bản ghi users, không tạo landlords/boarding_houses', async () => {
  const originalGetPool = dbConfig.getPool;
  const executedSqls = [];
  let committed = false;

  const mockConn = {
    async beginTransaction() {},
    async commit() {
      committed = true;
    },
    async rollback() {},
    release() {},
    async query(sql) {
      executedSqls.push(String(sql));
      if (String(sql).includes('INSERT INTO users')) return [{ insertId: 100105 }];
      return [[]];
    },
  };

  dbConfig.getPool = async () => ({
    async query() {
      return [[]];
    },
    async getConnection() {
      return mockConn;
    },
  });

  try {
    const { createUser } = reloadModule('../src/models/userModel');
    const created = await createUser({
      fullName: 'Người đăng bài A',
      email: 'poster.a@example.com',
      password: 'Password123',
      phone: '0905333444',
      role: 'poster',
    });

    assert.equal(created.id, 100105);
    assert.equal(committed, true);
    assert.equal(executedSqls.some((s) => s.includes('INSERT INTO landlords')), false);
    assert.equal(executedSqls.some((s) => s.includes('INSERT INTO boarding_houses')), false);
  } finally {
    dbConfig.getPool = originalGetPool;
    reloadModule('../src/models/userModel');
  }
});

test('updateUserApproval: duyệt lại chủ trọ đã có nhà trọ KHÔNG ghi đè hàng loạt boarding_houses', async () => {
  const originalGetPool = dbConfig.getPool;
  const executedSqls = [];

  dbConfig.getPool = async () => ({
    async query(sql) {
      const s = String(sql);
      executedSqls.push(s);
      if (s.includes('FROM users u') && s.includes('WHERE u.id = ?')) {
        return [
          [
            {
              id: 100020,
              full_name: 'Chủ trọ 2 cơ sở',
              email: 'multi@example.com',
              role: 'landlord',
              property_name: 'Cơ sở 1',
              property_address: 'Địa chỉ 1',
              property_image: null,
            },
          ],
        ];
      }
      if (s.includes('SELECT id FROM landlords WHERE user_id = ?')) {
        return [[{ id: 200020 }]];
      }
      if (s.includes('SELECT id FROM boarding_houses WHERE landlord_id = ?')) {
        return [[{ id: 300020 }]];
      }
      return [[]];
    },
  });

  const emailService = require('../src/services/emailService');
  const originalSendApproval = emailService.sendApprovalEmail;
  emailService.sendApprovalEmail = async () => ({ success: true, mode: 'mock' });

  try {
    const { updateUserApproval } = reloadModule('../src/controllers/adminController');
    const req = {
      params: { id: '100020' },
      body: { status: 'approved' },
      user: { id: 100001, role: 'admin', fullName: 'Admin' },
    };
    const res = createMockRes();

    await updateUserApproval(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(executedSqls.some((s) => s.includes('UPDATE boarding_houses')), false);
    assert.equal(executedSqls.some((s) => s.includes('INSERT INTO boarding_houses')), false);
  } finally {
    emailService.sendApprovalEmail = originalSendApproval;
    dbConfig.getPool = originalGetPool;
    reloadModule('../src/controllers/adminController');
  }
});

test('createPostHandler: vai trò poster đăng bài KHÔNG tự tạo cơ sở trọ ảo trong boarding_houses', async () => {
  const originalGetPool = dbConfig.getPool;
  const executedSqls = [];
  let capturedPostPayload = null;

  dbConfig.getPool = async () => ({
    async query(sql) {
      const s = String(sql);
      executedSqls.push(s);
      if (s.includes('FROM users WHERE id = ?')) {
        return [[{ id: 100050, full_name: 'Poster B', email: 'posterb@example.com', phone: '0905000111', role: 'poster' }]];
      }
      if (s.includes('SELECT id FROM landlords WHERE user_id = ?')) {
        return [[{ id: 200050 }]];
      }
      return [[]];
    },
  });

  const postModel = require('../src/models/postModel');
  const originalCreatePost = postModel.createPost;
  postModel.createPost = async (payload) => {
    capturedPostPayload = payload;
    return { id: 400099, ...payload };
  };

  try {
    const { createPostHandler } = reloadModule('../src/controllers/postController');
    const req = {
      user: { id: 100050, email: 'posterb@example.com', role: 'poster', phone: '0905000111', fullName: 'Poster B' },
      body: {
        title: 'Cho thuê phòng trọ thoáng mát gần ĐH Duy Tân Hải Châu',
        description: 'Phòng mới rộng 22m2, có điều hòa, wifi, gác lửng, giờ giấc tự do, khu vực yên tĩnh an ninh.',
        price: 2500000,
        area: 22,
        address: '45 Nguyễn Văn Linh, Hải Châu, Đà Nẵng',
        city: 'Đà Nẵng',
        district: 'Hải Châu',
        images: ['https://example.com/p1.jpg'],
      },
    };
    const res = createMockRes();

    await createPostHandler(req, res);

    assert.equal(res.statusCode, 201);
    assert.ok(capturedPostPayload);
    assert.equal(capturedPostPayload.boardingHouseId, null);
    assert.equal(executedSqls.some((s) => s.includes('INSERT INTO boarding_houses')), false);
  } finally {
    postModel.createPost = originalCreatePost;
    dbConfig.getPool = originalGetPool;
    reloadModule('../src/controllers/postController');
  }
});

test('Phân quyền vận hành: chặn tài khoản poster (403) ở các tuyến quản lý nhà trọ/phòng/khách/hợp đồng/hóa đơn', async () => {
  const originalGetPool = dbConfig.getPool;
  dbConfig.getPool = async () => ({
    async query(sql) {
      if (String(sql).includes('SELECT is_locked FROM users')) {
        return [[{ is_locked: 0 }]];
      }
      return [[]];
    },
  });

  const app = reloadModule('../src/app');
  const server = await new Promise((resolve) => {
    const s = http.createServer(app);
    s.listen(0, () => resolve(s));
  });

  const posterToken = jwt.sign(
    { id: 100077, email: 'poster@test.vn', role: 'poster' },
    JWT_SECRET,
    { expiresIn: '1h' }
  );

  const sendReq = (method, path) =>
    new Promise((resolve, reject) => {
      const req = http.request(
        {
          hostname: '127.0.0.1',
          port: server.address().port,
          path,
          method,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${posterToken}`,
          },
        },
        (res) => {
          let data = '';
          res.on('data', (c) => (data += c));
          res.on('end', () => resolve({ statusCode: res.statusCode, body: data ? JSON.parse(data) : null }));
        }
      );
      req.on('error', reject);
      if (method === 'POST') req.write(JSON.stringify({}));
      req.end();
    });

  try {
    const blockedEndpoints = [
      ['GET', '/api/houses'],
      ['POST', '/api/houses'],
      ['POST', '/api/rooms'],
      ['GET', '/api/tenants'],
      ['GET', '/api/contracts'],
      ['GET', '/api/bills'],
      ['GET', '/api/payments/transactions'],
      ['POST', '/api/landlord-ai/ask'],
    ];

    for (const [method, path] of blockedEndpoints) {
      const r = await sendReq(method, path);
      assert.equal(r.statusCode, 403, `Expected 403 for poster on ${method} ${path}, got ${r.statusCode}`);
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
    dbConfig.getPool = originalGetPool;
    reloadModule('../src/app');
  }
});

test('Nhóm B: extractDaNangDistrict nhận diện chính xác 7 quận/huyện Đà Nẵng từ địa chỉ đăng ký', () => {
  const { extractDaNangDistrict } = require('../src/utils/districtHelper');
  assert.equal(extractDaNangDistrict('45 Nguyễn Văn Linh, Hải Châu, Đà Nẵng'), 'Hải Châu');
  assert.equal(extractDaNangDistrict('120 Vo Nguyen Giap, Son Tra, Da Nang'), 'Sơn Trà');
  assert.equal(extractDaNangDistrict('Kiệt 12 Trần Đại Nghĩa, Ngũ Hành Sơn'), 'Ngũ Hành Sơn');
  assert.equal(extractDaNangDistrict('88 Điện Biên Phủ, Thanh Khê'), 'Thanh Khê');
  assert.equal(extractDaNangDistrict('200 Cách Mạng Tháng 8, Cẩm Lệ'), 'Cẩm Lệ');
  assert.equal(extractDaNangDistrict('Thôn 3 Hòa Tiến, Hòa Vang'), 'Hòa Vang');
  assert.equal(extractDaNangDistrict('54 Nguyễn Lương Bằng, Hòa Khánh Bắc'), 'Liên Chiểu');
  assert.equal(extractDaNangDistrict('TP. Đà Nẵng'), 'Liên Chiểu');
});

test('Nhóm B: GET /api/houses buộc lọc theo req.user.id cho chủ trọ, bỏ qua ?userId= giả mạo', async () => {
  const originalGetPool = dbConfig.getPool;
  let capturedValues = null;

  dbConfig.getPool = async () => ({
    async query(sql, values) {
      const s = String(sql);
      if (s.includes('FROM boarding_houses h')) {
        capturedValues = values;
        return [[]];
      }
      return [[]];
    },
  });

  try {
    reloadModule('../src/models/houseModel');
    const { listHousesHandler } = reloadModule('../src/controllers/houseController');
    const req = {
      user: { id: 100088, role: 'landlord' },
      query: { userId: '100001', landlordId: '200001' },
    };
    const res = createMockRes();
    await listHousesHandler(req, res);

    assert.equal(res.statusCode, 200);
    assert.deepEqual(capturedValues, [100088]);
  } finally {
    dbConfig.getPool = originalGetPool;
    reloadModule('../src/models/houseModel');
    reloadModule('../src/controllers/houseController');
  }
});

test('Nhóm B: resolveValidUser trả null thay vì gán nhầm sang chủ trọ khác khi user không tồn tại', async () => {
  const { resolveValidUser } = reloadModule('../src/utils/userResolver');
  const mockPool = {
    async query() {
      return [[]];
    },
  };

  const resolved = await resolveValidUser(mockPool, { id: 999999, email: 'ghost@example.com' });
  assert.equal(resolved, null);
});

test('Nhóm B: updateUserInfoAdmin tự tạo hồ sơ landlords khi Admin nâng vai trò lên landlord', async () => {
  const originalGetPool = dbConfig.getPool;
  const executedSqls = [];

  dbConfig.getPool = async () => ({
    async query(sql) {
      const s = String(sql);
      executedSqls.push(s);
      if (s.includes('INSERT INTO landlords')) return [{ insertId: 200088 }];
      return [[]];
    },
  });

  try {
    const { updateUserInfoAdmin } = reloadModule('../src/controllers/adminExtendedController');
    const req = {
      params: { id: '100088' },
      body: { fullName: 'Chủ trọ Nâng Cấp', phone: '0905777888', role: 'landlord' },
      user: { id: 100001, role: 'admin', fullName: 'Admin' },
    };
    const res = createMockRes();
    await updateUserInfoAdmin(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(executedSqls.some((s) => s.includes('INSERT INTO landlords')), true);
  } finally {
    dbConfig.getPool = originalGetPool;
    reloadModule('../src/controllers/adminExtendedController');
  }
});

test('Nhóm B: login từ chối mật khẩu plain-text mặc định khi không bật ALLOW_PLAINTEXT_PASSWORD', async () => {
  const originalGetPool = dbConfig.getPool;
  const originalEnv = process.env.ALLOW_PLAINTEXT_PASSWORD;
  delete process.env.ALLOW_PLAINTEXT_PASSWORD;

  dbConfig.getPool = async () => ({
    async query(sql) {
      const s = String(sql);
      if (s.includes('FROM users u')) {
        return [
          [
            {
              id: 100090,
              full_name: 'Legacy User',
              email: 'legacy@example.com',
              password_hash: 'PlainPassword123',
              role: 'landlord',
              approval_status: 'approved',
              is_locked: 0,
            },
          ],
        ];
      }
      return [[]];
    },
  });

  try {
    const { login } = reloadModule('../src/controllers/authController');
    const req = { body: { email: 'legacy@example.com', password: 'PlainPassword123' } };
    const res = createMockRes();
    await login(req, res);

    assert.equal(res.statusCode, 401);
  } finally {
    if (originalEnv !== undefined) process.env.ALLOW_PLAINTEXT_PASSWORD = originalEnv;
    dbConfig.getPool = originalGetPool;
    reloadModule('../src/controllers/authController');
  }
});

test('Đa dãy trọ: chặn xóa dãy trọ duy nhất còn lại hoặc dãy đang có phòng cho thuê', async () => {
  const originalGetPool = dbConfig.getPool;

  // Case 1: chỉ còn 1 dãy trọ duy nhất -> trả 400
  dbConfig.getPool = async () => ({
    async query(sql) {
      const s = String(sql);
      if (s.includes('SELECT l.user_id')) return [[{ user_id: 100020 }]];
      if (s.includes('SELECT id, landlord_id FROM boarding_houses')) return [[{ id: 300001, landlord_id: 200020 }]];
      if (s.includes('SELECT COUNT(*) AS total FROM boarding_houses')) return [[{ total: 1 }]];
      return [[]];
    },
  });

  try {
    reloadModule('../src/utils/ownershipHelper');
    reloadModule('../src/models/houseModel');
    const { deleteHouseHandler } = reloadModule('../src/controllers/houseController');

    const resOnlyOne = createMockRes();
    await deleteHouseHandler({ params: { id: '300001' }, user: { id: 100020, role: 'landlord' } }, resOnlyOne);
    assert.equal(resOnlyOne.statusCode, 400);
    assert.match(resOnlyOne.body?.message || '', /duy nhất/i);

    // Case 2: có 2 dãy nhưng dãy cần xóa vẫn có phòng đang thuê -> trả 400
    dbConfig.getPool = async () => ({
      async query(sql) {
        const s = String(sql);
        if (s.includes('SELECT l.user_id')) return [[{ user_id: 100020 }]];
        if (s.includes('SELECT id, landlord_id FROM boarding_houses')) return [[{ id: 300002, landlord_id: 200020 }]];
        if (s.includes('SELECT COUNT(*) AS total FROM boarding_houses')) return [[{ total: 2 }]];
        if (s.includes('AS rented_rooms')) return [[{ rented_rooms: 1, active_contracts: 1 }]];
        return [[]];
      },
    });
    reloadModule('../src/utils/ownershipHelper');
    const { deleteHouseHandler: deleteHouseHandler2 } = reloadModule('../src/controllers/houseController');
    const resOccupied = createMockRes();
    await deleteHouseHandler2({ params: { id: '300002' }, user: { id: 100020, role: 'landlord' } }, resOccupied);
    assert.equal(resOccupied.statusCode, 400);
    assert.match(resOccupied.body?.message || '', /hợp đồng|cho thuê/i);

    // Case 3: có 2 dãy và dãy cần xóa trống hoàn toàn -> cho phép xóa (200)
    let deletedCalled = false;
    dbConfig.getPool = async () => ({
      async query(sql) {
        const s = String(sql);
        if (s.includes('SELECT l.user_id')) return [[{ user_id: 100020 }]];
        if (s.includes('SELECT id, landlord_id FROM boarding_houses')) return [[{ id: 300002, landlord_id: 200020 }]];
        if (s.includes('SELECT COUNT(*) AS total FROM boarding_houses')) return [[{ total: 2 }]];
        if (s.includes('AS rented_rooms')) return [[{ rented_rooms: 0, active_contracts: 0 }]];
        if (s.includes('DELETE FROM boarding_houses')) deletedCalled = true;
        return [[]];
      },
    });
    reloadModule('../src/utils/ownershipHelper');
    reloadModule('../src/models/houseModel');
    const { deleteHouseHandler: deleteHouseHandler3 } = reloadModule('../src/controllers/houseController');
    const resOk = createMockRes();
    await deleteHouseHandler3({ params: { id: '300002' }, user: { id: 100020, role: 'landlord' } }, resOk);
    assert.equal(resOk.statusCode, 200);
    assert.equal(deletedCalled, true);
  } finally {
    dbConfig.getPool = originalGetPool;
    reloadModule('../src/utils/ownershipHelper');
    reloadModule('../src/models/houseModel');
    reloadModule('../src/controllers/houseController');
  }
});

test('Đa dãy trọ: createBill lọc đúng phòng theo boardingHouseId khi 2 dãy có trùng số phòng', async () => {
  const originalGetPool = dbConfig.getPool;
  let capturedRoomSql = '';
  let capturedRoomParams = null;

  dbConfig.getPool = async () => ({
    async query(sql, params) {
      const s = String(sql);
      if (s.includes('SELECT r.id FROM rooms r')) {
        capturedRoomSql = s;
        capturedRoomParams = params;
        return [[{ id: 502 }]];
      }
      if (s.includes('SELECT tenant_id FROM contracts')) {
        return [[{ tenant_id: 88 }]];
      }
      if (s.includes('INSERT INTO utility_bills')) {
        return [{ insertId: 901 }];
      }
      if (s.includes('FROM utility_bills b')) {
        return [[{ id: 901, room_id: 502, room_title: '101 - Phòng 101', boarding_house_id: 300002, house_name: 'Dãy B', total_amount: 3000000 }]];
      }
      return [[]];
    },
  });

  try {
    const { createBill } = reloadModule('../src/models/billModel');
    const bill = await createBill({
      landlordId: 200020,
      boardingHouseId: 300002,
      roomNumber: '101',
      month: '2026-12-01',
      roomFee: 3000000,
    });

    assert.match(capturedRoomSql, /AND h\.id = \?/);
    assert.ok(capturedRoomParams.includes(300002));
    assert.equal(bill.boardingHouseId, '300002');
  } finally {
    dbConfig.getPool = originalGetPool;
    reloadModule('../src/models/billModel');
  }
});

test('Thông báo phân tầng: createNotification & getUserNotifications lưu và trả boarding_house_id + house_name', async () => {
  const originalGetPool = dbConfig.getPool;
  let capturedInsertParams = null;

  dbConfig.getPool = async () => ({
    async query(sql, params) {
      const s = String(sql);
      if (s.includes('INSERT INTO notifications')) {
        capturedInsertParams = params;
        return [{ insertId: 701 }];
      }
      if (s.includes('FROM notifications n') && s.includes('LEFT JOIN boarding_houses')) {
        return [
          [
            {
              id: 701,
              user_id: 100020,
              boarding_house_id: 300002,
              house_name: 'Dãy trọ Hải Châu',
              title: 'Đã nhận thanh toán chuyển khoản',
              message: '[Dãy trọ Hải Châu] Phòng 101 vừa thanh toán',
              type: 'payment',
              link: null,
              is_read: 0,
            },
            {
              id: 702,
              user_id: 100020,
              boarding_house_id: null,
              house_name: null,
              title: 'Lịch hẹn xem phòng mới',
              message: 'Khách đặt lịch xem phòng',
              type: 'appointment',
              link: '/my-rooms',
              is_read: 0,
            },
          ],
        ];
      }
      return [[]];
    },
  });

  try {
    const { createNotification, getUserNotifications } = reloadModule('../src/models/notificationModel');
    const createdId = await createNotification({
      userId: 100020,
      boardingHouseId: 300002,
      title: 'Đã nhận thanh toán chuyển khoản',
      message: '[Dãy trọ Hải Châu] Phòng 101 vừa thanh toán',
      type: 'payment',
    });

    assert.equal(createdId, 701);
    assert.equal(capturedInsertParams[0], 100020);
    assert.equal(capturedInsertParams[1], 300002);

    const list = await getUserNotifications(100020, 20);
    assert.equal(list.length, 2);
    assert.equal(list[0].boarding_house_id, 300002);
    assert.equal(list[0].house_name, 'Dãy trọ Hải Châu');
    assert.equal(list[1].boarding_house_id, null);
    assert.equal(list[1].house_name, null);
  } finally {
    dbConfig.getPool = originalGetPool;
    reloadModule('../src/models/notificationModel');
  }
});

test('Trợ lý AI chủ trọ: lọc chuẩn phòng trống & hóa đơn chưa đóng theo boardingHouseId đang mở', async () => {
  const billModel = require('../src/models/billModel');
  const roomModel = require('../src/models/roomModel');
  const tenantModel = require('../src/models/tenantModel');
  const appointmentModel = require('../src/models/appointmentModel');

  const origListBills = billModel.listBills;
  const origListRooms = roomModel.listPublishedRooms;
  const origListTenants = tenantModel.listTenants;
  const origListApps = appointmentModel.listAppointments;

  const now = new Date();
  const curMonth = now.getMonth() + 1;
  const curYear = now.getFullYear();

  roomModel.listPublishedRooms = async () => [
    { id: 1, boardingHouseId: 300001, title: '101 - Phòng 101', status: 'available', price: 2500000, floor: 1 },
    { id: 2, boardingHouseId: 300002, title: '101 - Phòng 101', status: 'available', price: 3000000, floor: 1 },
    { id: 3, boardingHouseId: 300002, title: '102 - Phòng 102', status: 'rented', price: 3000000, floor: 1 },
  ];
  billModel.listBills = async () => [
    { id: '10', roomId: 1, boardingHouseId: '300001', roomNumber: '101', month: curMonth, year: curYear, totalAmount: 2600000, status: 'unpaid', tenantName: 'Khách Dãy A' },
    { id: '20', roomId: 3, boardingHouseId: '300002', roomNumber: '102', month: curMonth, year: curYear, totalAmount: 3200000, status: 'unpaid', tenantName: 'Khách Dãy B' },
  ];
  tenantModel.listTenants = async () => [];
  appointmentModel.listAppointments = async () => [];

  try {
    const { askLandlordAssistantHandler } = reloadModule('../src/controllers/landlordAiController');
    const res = createMockRes();
    await askLandlordAssistantHandler(
      {
        user: { id: 100020, role: 'landlord' },
        body: {
          question: 'Tháng này còn phòng nào chưa đóng tiền?',
          boardingHouseId: 300002,
          context: {},
        },
      },
      res
    );

    assert.equal(res.statusCode, 200);
    assert.match(res.body?.answer || '', /102/);
    assert.doesNotMatch(res.body?.answer || '', /Khách Dãy A/);
  } finally {
    billModel.listBills = origListBills;
    roomModel.listPublishedRooms = origListRooms;
    tenantModel.listTenants = origListTenants;
    appointmentModel.listAppointments = origListApps;
    reloadModule('../src/controllers/landlordAiController');
  }
});

test('Sửa hóa đơn: updateBill lưu đầy đủ chỉ số điện/nước, tiền phòng, phụ phí và tổng tiền', async () => {
  const originalGetPool = dbConfig.getPool;
  let capturedSql = '';
  let capturedValues = null;

  dbConfig.getPool = async () => ({
    async query(sql, values) {
      const s = String(sql);
      if (s.includes('UPDATE utility_bills SET')) {
        capturedSql = s;
        capturedValues = values;
        return [{ affectedRows: 1 }];
      }
      if (s.includes('FROM utility_bills b')) {
        return [
          [
            {
              id: 501,
              room_id: 10,
              room_title: '101 - Phòng 101',
              boarding_house_id: 300001,
              house_name: 'Dãy A',
              room_fee: 2800000,
              old_electric_meter: 100,
              new_electric_meter: 150,
              electricity_units: 50,
              electric_rate: 3500,
              electricity_amount: 175000,
              old_water_meter: 10,
              new_water_meter: 14,
              water_units: 4,
              water_rate: 15000,
              water_amount: 60000,
              internet_fee: 0,
              trash_fee: 30000,
              other_fee: 50000,
              other_fee_note: 'Gửi xe',
              total_amount: 3115000,
              status: 'unpaid',
            },
          ],
        ];
      }
      return [[]];
    },
  });

  try {
    const { updateBill } = reloadModule('../src/models/billModel');
    const updated = await updateBill(501, {
      roomFee: 2800000,
      oldElectricMeter: 100,
      newElectricMeter: 150,
      electricityUnits: 50,
      electricRate: 3500,
      electricityAmount: 175000,
      oldWaterMeter: 10,
      newWaterMeter: 14,
      waterUnits: 4,
      waterRate: 15000,
      waterAmount: 60000,
      internetFee: 0,
      trashFee: 30000,
      otherFee: 50000,
      otherFeeNote: 'Gửi xe',
      dueDate: '2026-12-25',
      totalAmount: 3115000,
      status: 'unpaid',
      note: 'Đã chỉnh chỉ số',
    });

    assert.match(capturedSql, /room_fee = \?/);
    assert.match(capturedSql, /new_electric_meter = \?/);
    assert.match(capturedSql, /electricity_amount = \?/);
    assert.match(capturedSql, /other_fee_note = \?/);
    assert.match(capturedSql, /due_date = \?/);
    assert.ok(capturedValues.includes(3115000));
    assert.ok(capturedValues.includes('Gửi xe'));
    assert.equal(updated.totalAmount, 3115000);
    assert.equal(updated.otherFeeNote, 'Gửi xe');
  } finally {
    dbConfig.getPool = originalGetPool;
    reloadModule('../src/models/billModel');
  }
});

test('Bảo mật phòng nội bộ: GET /api/rooms?mine=true trả 401 khi không có phiên đăng nhập', async () => {
  const { listPublishedRoomsHandler } = reloadModule('../src/controllers/roomController');
  const res = createMockRes();
  await listPublishedRoomsHandler({ query: { mine: 'true' }, user: null }, res);
  assert.equal(res.statusCode, 401);
  assert.match(res.body?.message || '', /đăng nhập/i);
});

test('Tạo phòng Mobile: createRoomHandler truyền đủ đơn giá điện/nước/internet=0/rác xuống roomModel', async () => {
  const originalGetPool = dbConfig.getPool;
  const roomModel = require('../src/models/roomModel');
  const origCreateRoom = roomModel.createRoom;
  let capturedPayload = null;

  dbConfig.getPool = async () => ({
    async query(sql) {
      const s = String(sql);
      if (s.includes('FROM users WHERE id = ?')) {
        return [[{ id: 100020, full_name: 'Chủ Trọ Test', email: 'ct@test.vn', role: 'landlord' }]];
      }
      if (s.includes('SELECT id FROM landlords WHERE user_id = ?')) {
        return [[{ id: 200020 }]];
      }
      if (s.includes('SELECT id FROM boarding_houses WHERE id = ? AND landlord_id = ?')) {
        return [[{ id: 300001 }]];
      }
      return [[]];
    },
  });
  roomModel.createRoom = async (payload) => {
    capturedPayload = payload;
    return { id: 888, ...payload };
  };

  try {
    const { createRoomHandler } = reloadModule('../src/controllers/roomController');
    const res = createMockRes();
    await createRoomHandler(
      {
        user: { id: 100020, role: 'landlord' },
        body: {
          boardingHouseId: 300001,
          title: '101 - Phòng 101',
          note: 'Có ban công',
          price: 2500000,
          roomType: 'private',
          area: 22,
          floor: 1,
          electricRate: 3800,
          waterRate: 18000,
          internetFee: 0,
          trashFee: 25000,
        },
      },
      res
    );

    assert.equal(res.statusCode, 201);
    assert.equal(capturedPayload.electricRate, 3800);
    assert.equal(capturedPayload.waterRate, 18000);
    assert.equal(capturedPayload.internetFee, 0);
    assert.equal(capturedPayload.trashFee, 25000);
    assert.equal(capturedPayload.description, 'Có ban công');
  } finally {
    dbConfig.getPool = originalGetPool;
    roomModel.createRoom = origCreateRoom;
    reloadModule('../src/controllers/roomController');
  }
});

test('Đơn giá sinh hoạt dãy trọ: getHouseUtilitySettings giữ nguyên internetFee = 0 và trashFee = 0 (không ép về 100000/30000)', async () => {
  const originalGetPool = dbConfig.getPool;
  dbConfig.getPool = async () => ({
    async query(sql) {
      const s = String(sql);
      if (s.includes('FROM house_utility_settings WHERE house_id = ?')) {
        return [
          [
            {
              id: 1,
              house_id: 300001,
              electric_rate: 3500,
              water_rate: 15000,
              water_unit: 'm3',
              internet_fee: 0,
              trash_fee: 0,
              internet_unit: 'room',
              trash_unit: 'room',
              payment_due_day: 25,
              notification_prefs: null,
            },
          ],
        ];
      }
      return [[]];
    },
  });

  try {
    const { getHouseUtilitySettings } = reloadModule('../src/models/houseModel');
    const settings = await getHouseUtilitySettings(300001);
    assert.equal(settings.internetFee, 0);
    assert.equal(settings.trashFee, 0);
    assert.equal(settings.electricRate, 3500);
  } finally {
    dbConfig.getPool = originalGetPool;
    reloadModule('../src/models/houseModel');
  }
});

test('Thanh toán VietQR: dãy trọ chưa cấu hình ngân hàng trả chuỗi rỗng và không sinh mã QR mẫu', async () => {
  const originalGetPool = dbConfig.getPool;
  dbConfig.getPool = async () => ({
    async query(sql) {
      const s = String(sql);
      if (s.includes('FROM house_banking_settings WHERE house_id = ?')) {
        return [[]];
      }
      return [[]];
    },
  });

  try {
    const { getHouseBankingSettings, buildVietQrUrl } = reloadModule('../src/models/paymentModel');
    const banking = await getHouseBankingSettings(300099);
    assert.equal(banking.bankAccount, '');
    assert.equal(banking.bankHolderName, '');
    assert.equal(banking.bankName, '');
    assert.equal(banking.bankBin, '');

    const qrUrl = buildVietQrUrl({
      bankBin: banking.bankBin,
      bankAccount: banking.bankAccount,
      bankHolderName: banking.bankHolderName,
      amount: 2500000,
      paymentCode: 'HD101T12B1',
    });
    assert.equal(qrUrl, '');
  } finally {
    dbConfig.getPool = originalGetPool;
    reloadModule('../src/models/paymentModel');
  }
});

test('Chỉ số công tơ ban đầu: createRoomHandler lưu initialElectricMeter/initialWaterMeter và từ chối giá trị âm (400)', async () => {
  const originalGetPool = dbConfig.getPool;
  const roomModel = require('../src/models/roomModel');
  const origCreateRoom = roomModel.createRoom;
  let capturedPayload = null;

  dbConfig.getPool = async () => ({
    async query(sql) {
      const s = String(sql);
      if (s.includes('FROM users WHERE id = ?')) {
        return [[{ id: 100020, full_name: 'Chủ Trọ Test', email: 'ct@test.vn', role: 'landlord' }]];
      }
      if (s.includes('SELECT id FROM landlords WHERE user_id = ?')) {
        return [[{ id: 200020 }]];
      }
      if (s.includes('SELECT id FROM boarding_houses WHERE id = ? AND landlord_id = ?')) {
        return [[{ id: 300001 }]];
      }
      return [[]];
    },
  });
  roomModel.createRoom = async (payload) => {
    capturedPayload = payload;
    return { id: 889, ...payload };
  };

  try {
    const { createRoomHandler } = reloadModule('../src/controllers/roomController');

    const okRes = createMockRes();
    await createRoomHandler(
      {
        user: { id: 100020, role: 'landlord' },
        body: {
          boardingHouseId: 300001,
          title: '201 - Phòng 201',
          price: 2600000,
          roomType: 'private',
          initialElectricMeter: 1245,
          initialWaterMeter: 82,
        },
      },
      okRes
    );
    assert.equal(okRes.statusCode, 201);
    assert.equal(capturedPayload.initialElectricMeter, 1245);
    assert.equal(capturedPayload.initialWaterMeter, 82);

    const badRes = createMockRes();
    await createRoomHandler(
      {
        user: { id: 100020, role: 'landlord' },
        body: {
          boardingHouseId: 300001,
          title: '202 - Phòng 202',
          price: 2600000,
          roomType: 'private',
          initialElectricMeter: -10,
        },
      },
      badRes
    );
    assert.equal(badRes.statusCode, 400);
    assert.match(badRes.body?.message || '', /chỉ số điện\/nước ban đầu/i);
  } finally {
    dbConfig.getPool = originalGetPool;
    roomModel.createRoom = origCreateRoom;
    reloadModule('../src/controllers/roomController');
  }
});

test('Ràng buộc chỉ số hóa đơn: createBillHandler và updateBillHandler chặn chỉ số điện/nước mới nhỏ hơn chỉ số cũ (400)', async () => {
  const ownershipHelper = require('../src/utils/ownershipHelper');
  const origCheckBillOwnership = ownershipHelper.checkBillOwnership;
  ownershipHelper.checkBillOwnership = async () => ({ exists: true, allowed: true });

  try {
    const { createBillHandler, updateBillHandler } = reloadModule('../src/controllers/billController');

    const badElecRes = createMockRes();
    await createBillHandler(
      {
        user: { id: 100020, role: 'landlord' },
        body: {
          roomNumber: '101',
          oldElectricMeter: 150,
          newElectricMeter: 140,
          oldWaterMeter: 20,
          newWaterMeter: 25,
        },
      },
      badElecRes
    );
    assert.equal(badElecRes.statusCode, 400);
    assert.match(badElecRes.body?.message || '', /chỉ số điện mới/i);

    const badWaterRes = createMockRes();
    await createBillHandler(
      {
        user: { id: 100020, role: 'landlord' },
        body: {
          roomNumber: '101',
          oldElectricMeter: 150,
          newElectricMeter: 180,
          oldWaterMeter: 20,
          newWaterMeter: 15,
        },
      },
      badWaterRes
    );
    assert.equal(badWaterRes.statusCode, 400);
    assert.match(badWaterRes.body?.message || '', /chỉ số nước mới/i);

    const badUpdateRes = createMockRes();
    await updateBillHandler(
      {
        user: { id: 100020, role: 'landlord' },
        params: { id: '501' },
        body: {
          oldWaterMeter: 30,
          newWaterMeter: 25,
        },
      },
      badUpdateRes
    );
    assert.equal(badUpdateRes.statusCode, 400);
    assert.match(badUpdateRes.body?.message || '', /chỉ số nước mới/i);
  } finally {
    ownershipHelper.checkBillOwnership = origCheckBillOwnership;
    reloadModule('../src/controllers/billController');
  }
});

test('Danh mục tiện ích: listAllAmenities không ghi đè tên tiện ích đã sửa trong CSDL khi bảng đã có dữ liệu', async () => {
  const originalGetPool = dbConfig.getPool;
  let executedInsertIntoAmenities = false;

  dbConfig.getPool = async () => ({
    async query(sql) {
      const s = String(sql);
      if (s.includes('SELECT COUNT(*) AS cnt FROM amenities')) {
        return [[{ cnt: 24 }]];
      }
      if (s.includes('INSERT INTO amenities') || s.includes('INSERT IGNORE INTO amenities')) {
        executedInsertIntoAmenities = true;
        return [{ affectedRows: 1 }];
      }
      if (s.includes('SELECT * FROM amenities ORDER BY id ASC')) {
        return [[{ id: 1, name: 'Wifi', code: 'wifi', icon: 'wifi' }]];
      }
      return [[]];
    },
  });

  try {
    const { listAllAmenities } = reloadModule('../src/models/amenityModel');
    const rows = await listAllAmenities();
    assert.equal(executedInsertIntoAmenities, false);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].name, 'Wifi');
  } finally {
    dbConfig.getPool = originalGetPool;
    reloadModule('../src/models/amenityModel');
  }
});
