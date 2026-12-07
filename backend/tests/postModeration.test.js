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
