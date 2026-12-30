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

test('AI Moderator: phát hiện trùng ảnh 2 lớp (SHA-256 tuyệt đối & Perceptual dHash sau resize/nén)', async () => {
  // Lớp 1: Trùng khớp tuyệt đối (SHA-256 / URL)
  const { moderatePost: moderateExact } = loadModeratorWithMockPool(async (sql) => {
    if (String(sql).includes('pi.image_hash IN') || String(sql).includes('pi.image_url IN')) {
      return [[{ post_id: 99, title: 'Phòng mẫu đã đăng trước đó', poster_name: 'Chủ trọ A' }]];
    }
    return [[]];
  });

  const exactResult = await moderateExact({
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

  assert.equal(exactResult.reviewStatus, 'pending_review');
  assert.ok(exactResult.flags.some((f) => f.includes('SHA-256')));

  // Lớp 2: Ảnh bị resize + nén lại JPEG + chỉnh nhẹ độ sáng (khác SHA-256 nhưng cùng dHash)
  const sharp = require('sharp');
  const { computeImageHash, computePerceptualHash } = require('../src/utils/imageHash');

  const w = 120;
  const h = 90;
  const pixels = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 3;
      const windowBlock = x > 18 && x < 58 && y > 10 && y < 48 ? 225 : 40;
      const bedBlock = x > 62 && y > 50 ? 170 : 0;
      pixels[idx] = Math.min(255, Math.floor((x / w) * 140) + (windowBlock > 100 ? 90 : 0));
      pixels[idx + 1] = Math.min(255, Math.floor((y / h) * 120) + (bedBlock > 0 ? 80 : 10));
      pixels[idx + 2] = Math.min(255, windowBlock);
    }
  }

  const originalPng = await sharp(pixels, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
  const recompressedJpg = await sharp(originalPng)
    .resize(84, 63)
    .modulate({ brightness: 1.06 })
    .jpeg({ quality: 72 })
    .toBuffer();

  const origDataUrl = `data:image/png;base64,${originalPng.toString('base64')}`;
  const modDataUrl = `data:image/jpeg;base64,${recompressedJpg.toString('base64')}`;

  assert.notEqual(computeImageHash(origDataUrl), computeImageHash(modDataUrl));
  const origDhash = await computePerceptualHash(origDataUrl);
  assert.ok(origDhash && origDhash.length === 16);

  const { moderatePost: moderatePerceptual } = loadModeratorWithMockPool(async (sql) => {
    if (String(sql).includes('pi.image_dhash IS NOT NULL')) {
      return [[{ id: 108, title: 'Phòng gốc bị lấy ảnh', poster_name: 'Chủ trọ gốc', image_dhash: origDhash }]];
    }
    return [[]];
  });

  const perceptualResult = await moderatePerceptual({
    title: 'Phòng trọ đẹp trung tâm Thanh Khê',
    description: 'Phòng rộng 24m2 sạch sẽ, có điều hòa, wifi mạnh, giờ giấc tự do an ninh.',
    price: 2800000,
    area: 24,
    district: 'Thanh Khê',
    address: '92 Điện Biên Phủ, Thanh Khê, Đà Nẵng',
    images: [modDataUrl],
    amenities: ['Điều hòa', 'Wifi'],
    userId: 16,
  });

  assert.equal(perceptualResult.reviewStatus, 'pending_review');
  assert.ok(perceptualResult.riskScore >= 40);
  assert.ok(perceptualResult.flags.some((f) => f.includes('Perceptual dHash')));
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

test('ImageHash 2 lớp (SHA-256 + Perceptual dHash): khớp ảnh gốc, ảnh resize/nén và phân biệt ảnh khác', async () => {
  const sharp = require('sharp');
  const {
    DHASH_MAX_HAMMING_DISTANCE,
    computeImageHash,
    computePerceptualHash,
    hammingDistanceHex,
  } = require('../src/utils/imageHash');

  const rawPayload = Buffer.from('sample-room-photo-binary-content').toString('base64');
  const h1 = computeImageHash(`data:image/jpeg;base64,${rawPayload}`);
  const h2 = computeImageHash(`data:image/jpg;base64,${rawPayload}`);
  const h3 = computeImageHash('https://cdn.example.com/room.jpg?t=12345');
  const h4 = computeImageHash('https://cdn.example.com/room.jpg?t=99999');

  assert.equal(h1.length, 64);
  assert.equal(h1, h2);
  assert.equal(h3, h4);

  // Tạo ảnh phòng giả lập có bố cục bất đối xứng rõ ràng (trái sáng - phải tối, dưới có khối vật thể)
  const w = 160;
  const h = 120;
  const imgA = Buffer.alloc(w * h * 3);
  const imgB = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 3;
      const valA = Math.min(255, Math.max(0, Math.round(240 - (x / w) * 190 + (y > 70 && x > 80 ? 110 : 0))));
      imgA[idx] = valA;
      imgA[idx + 1] = valA;
      imgA[idx + 2] = valA;

      // Ảnh B có cấu trúc ánh sáng ngược hoàn toàn (trái tối - phải sáng, chéo ngược)
      const valB = Math.min(255, Math.max(0, Math.round((x / w) * 210 + (y < 45 && x < 70 ? 120 : 0))));
      imgB[idx] = valB;
      imgB[idx + 1] = valB;
      imgB[idx + 2] = valB;
    }
  }

  const bufA = await sharp(imgA, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
  const bufAResized = await sharp(bufA).resize(96, 72).jpeg({ quality: 70 }).toBuffer();
  const bufB = await sharp(imgB, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
  const bufSolid = await sharp({
    create: { width: 64, height: 64, channels: 3, background: { r: 240, g: 240, b: 240 } },
  })
    .png()
    .toBuffer();

  const dA = await computePerceptualHash(`data:image/png;base64,${bufA.toString('base64')}`);
  const dAResized = await computePerceptualHash(`data:image/jpeg;base64,${bufAResized.toString('base64')}`);
  const dB = await computePerceptualHash(`data:image/png;base64,${bufB.toString('base64')}`);
  const dSolid = await computePerceptualHash(`data:image/png;base64,${bufSolid.toString('base64')}`);

  assert.equal(dA.length, 16);
  assert.equal(dAResized.length, 16);
  assert.ok(hammingDistanceHex(dA, dAResized) <= DHASH_MAX_HAMMING_DISTANCE);
  assert.ok(hammingDistanceHex(dA, dB) > DHASH_MAX_HAMMING_DISTANCE);
  assert.equal(dSolid, null);
});
