const test = require('node:test');
const assert = require('node:assert/strict');

const dbConfig = require('../src/config/database');

function loadModeratorWithMockPool(queryImpl) {
  dbConfig.getPool = async () => ({ query: queryImpl });
  const modPath = require.resolve('../src/services/aiModeratorService');
  delete require.cache[modPath];
  return require(modPath);
}

test('AI Moderator: tự động duyệt bài đăng hợp lệ tại Đà Nẵng', async () => {
  const { moderatePost } = loadModeratorWithMockPool(async () => [[]]);

  const result = await moderatePost({
    title: 'Cho thuê phòng trọ full nội thất gần ĐH Bách Khoa Liên Chiểu',
    description:
      'Phòng mới sạch sẽ, diện tích 25m2, có máy lạnh, nóng lạnh, gác lửng, giờ giấc tự do, an ninh tốt, gần chợ Hòa Khánh.',
    price: 2800000,
    area: 25,
    district: 'Liên Chiểu',
    address: '123 Nguyễn Lương Bằng, Liên Chiểu, Đà Nẵng',
    images: ['https://example.com/room1.jpg'],
    amenities: ['Điều hòa', 'Wifi', 'Nóng lạnh'],
    userId: 10,
  });

  assert.equal(result.reviewStatus, 'approved');
  assert.equal(result.postStatus, 'active');
  assert.ok(result.riskScore >= 0 && result.riskScore <= 100);
});

test('AI Moderator: gắn cờ chờ kiểm duyệt khi bài đăng có giá thấp bất thường', async () => {
  const { moderatePost } = loadModeratorWithMockPool(async (sql) => {
    if (String(sql).includes('AVG(price)')) {
      return [[{ avg_price: 3000000, min_price: 2000000, count_posts: 10 }]];
    }
    return [[]];
  });

  const result = await moderatePost({
    title: 'Cho thuê phòng trọ trung tâm Hải Châu',
    description: 'Phòng rộng đẹp, đầy đủ tiện nghi, ngay trung tâm thành phố Đà Nẵng.',
    price: 500000,
    area: 25,
    district: 'Hải Châu',
    address: '50 Nguyễn Văn Linh, Hải Châu, Đà Nẵng',
    images: ['https://example.com/room.jpg'],
    amenities: ['Điều hòa'],
    userId: 12,
  });

  assert.equal(result.reviewStatus, 'pending_review');
  assert.ok(result.flags.length > 0);
  assert.ok(result.riskScore >= 30);
});

test('AI Moderator: phát hiện trùng ảnh từ bài đăng của người dùng khác', async () => {
  const { moderatePost } = loadModeratorWithMockPool(async (sql) => {
    if (String(sql).includes('post_images')) {
      return [[{ post_id: 99, title: 'Phòng mẫu đã đăng trước đó' }]];
    }
    return [[]];
  });

  const result = await moderatePost({
    title: 'Phòng trọ mới sơn sửa sạch sẽ',
    description: 'Phòng rộng 22m2 có điều hòa, wifi mạnh, khu vực an ninh.',
    price: 2700000,
    area: 22,
    district: 'Thanh Khê',
    address: '88 Điện Biên Phủ, Thanh Khê, Đà Nẵng',
    images: ['https://example.com/duplicated-room.jpg'],
    amenities: ['Điều hòa', 'Wifi'],
    userId: 15,
  });

  assert.equal(result.reviewStatus, 'pending_review');
  assert.ok(result.flags.length > 0);
});

test('RuleEngine: bắt lừa cọc viết tắt (ck vào stk) và spam tuyển CTV', async () => {
  const { moderatePost } = loadModeratorWithMockPool(async () => [[]]);

  const scamRes = await moderatePost({
    title: 'Phòng trọ giá rẻ gần FPT',
    description:
      'Phòng trọ giá rẻ dành cho sinh viên FPT, Việt Hàn, Y dược. Giá chỉ 2tr500, muốn xem chi tiết hãy ck vào stk và nhắn tin tới sđt 0344567135',
    price: 2500000,
    area: 20,
    district: 'Ngũ Hành Sơn',
    address: '10 Trần Đại Nghĩa, Đà Nẵng',
    images: ['https://example.com/ok1.jpg'],
    userId: 20,
  });
  assert.equal(scamRes.reviewStatus, 'pending_review');
  assert.ok(scamRes.riskScore >= 40);

  const spamRes = await moderatePost({
    title: 'Cho thuê phòng kết hợp tuyển CTV',
    description: 'Tuyển cộng tác viên làm nhiệm vụ nhận hoa hồng tại nhà thu nhập cao, inbox ngay.',
    price: 2200000,
    area: 20,
    district: 'Hải Châu',
    address: '22 Lê Duẩn, Đà Nẵng',
    images: ['https://example.com/ok2.jpg'],
    userId: 21,
  });
  assert.equal(spamRes.reviewStatus, 'pending_review');
  assert.ok(spamRes.riskScore >= 40);
});

test('RuleEngine: chống spam tần suất (10 phút) & trùng nội dung trong 24h', async () => {
  const { moderatePost } = loadModeratorWithMockPool(async (sql) => {
    const s = String(sql);
    if (s.includes('INTERVAL 10 MINUTE')) {
      return [[{ recent_count: 4 }]];
    }
    if (s.includes('INTERVAL 24 HOUR')) {
      return [
        [
          {
            id: 501,
            title: 'Cho thuê phòng trọ đẹp gần ĐH Bách Khoa',
            description: 'Phòng mới xây sạch sẽ rộng 22m2 có gác lửng, điều hòa, wifi mạnh, giờ tự do.',
          },
        ],
      ];
    }
    return [[]];
  });

  const result = await moderatePost({
    title: 'Cho thuê phòng trọ đẹp gần ĐH Bách Khoa',
    description: 'Phòng mới xây sạch sẽ rộng 22m2 có gác lửng, điều hòa, wifi mạnh, giờ tự do!',
    price: 2400000,
    area: 22,
    district: 'Liên Chiểu',
    address: '15 Nguyễn Lương Bằng, Đà Nẵng',
    images: ['https://example.com/ok3.jpg'],
    userId: 30,
  });

  assert.equal(result.reviewStatus, 'pending_review');
  assert.equal(result.postStatus, 'needs_review');
  assert.ok(result.flags.some((f) => f.includes('10 phút')));
  assert.ok(result.flags.some((f) => f.includes('24 giờ')));
});

test('RuleEngine: kiểm tra chất lượng (mô tả ngắn, viết IN HOA, thiếu ảnh, diện tích vô lý)', async () => {
  const { moderatePost } = loadModeratorWithMockPool(async () => [[]]);

  const badQuality = await moderatePost({
    title: 'CHO THUÊ PHÒNG GIÁ RẺ NHẤT ĐÀ NẴNG',
    description: 'PHÒNG ĐẸP Ở NGAY',
    price: 2000000,
    area: 3,
    roomType: 'private',
    district: 'Hải Châu',
    address: '100 Hải Phòng, Đà Nẵng',
    images: [],
    userId: 31,
  });

  assert.equal(badQuality.reviewStatus, 'pending_review');
  assert.equal(badQuality.postStatus, 'needs_review');
  assert.ok(badQuality.flags.some((f) => f.includes('< 25 ký tự')));
  assert.ok(badQuality.flags.some((f) => f.includes('IN HOA')));
  assert.ok(badQuality.flags.some((f) => f.includes('Diện tích')));
  assert.ok(badQuality.flags.some((f) => f.includes('chưa có hình ảnh')));
});

test('ImageHash SHA-256: cùng nội dung ảnh Base64 khác tiền tố MIME vẫn cho cùng mã băm', () => {
  const { computeImageHash } = require('../src/utils/imageHash');
  const rawPayload = Buffer.from('sample-room-photo-binary-content').toString('base64');
  const h1 = computeImageHash(`data:image/jpeg;base64,${rawPayload}`);
  const h2 = computeImageHash(`data:image/jpg;base64,${rawPayload}`);
  const h3 = computeImageHash('https://cdn.example.com/room.jpg?t=12345');
  const h4 = computeImageHash('https://cdn.example.com/room.jpg?t=99999');

  assert.equal(h1.length, 64);
  assert.equal(h1, h2);
  assert.equal(h3, h4);
});
