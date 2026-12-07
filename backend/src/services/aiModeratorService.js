const { getPool } = require('../config/database');
const { moderateWithLocalAI } = require('./localAiService');

/**
 * Service AI Kiểm duyệt bài đăng phòng trọ thông minh
 * Kết hợp Heuristic CSDL (trùng ảnh, trùng địa chỉ, phá giá) và Google Gemini AI
 */

/**
 * Kiểm duyệt bài đăng tự động
 * @param {Object} postData
 * @param {number} [postData.id] - ID bài đăng (nếu là cập nhật)
 * @param {number} postData.landlordId - ID chủ trọ đăng bài
 * @param {string} postData.title - Tiêu đề bài đăng
 * @param {string} postData.description - Mô tả bài đăng
 * @param {number} postData.price - Giá thuê (VNĐ/tháng)
 * @param {number} postData.area - Diện tích (m²)
 * @param {string} postData.roomType - Loại phòng (private, shared, studio...)
 * @param {string} postData.address - Địa chỉ
 * @param {string} postData.city - Thành phố
 * @param {string} postData.district - Quận / Huyện
 * @param {Array<string>} postData.images - Danh sách link ảnh
 * @returns {Promise<{ riskScore: number, reviewStatus: 'approved' | 'pending_review' | 'rejected', postStatus: 'active' | 'pending' | 'rejected', flags: string[], summary: string }>}
 */
async function moderatePost(postData) {
  const pool = await getPool();
  const flags = [];
  let dbRiskScore = 0;

  const {
    id,
    landlordId,
    title = '',
    description = '',
    price = 0,
    area = 20,
    roomType = 'private',
    address = '',
    city = 'Đà Nẵng',
    district = '',
    images = [],
  } = postData;

  const numPrice = Number(price);

  // Xác định user_id thực tế của người đăng (tránh trường hợp 1 user từng có >1 bản ghi landlords bị nhận nhầm là "người khác")
  let currentUserId = null;
  if (landlordId) {
    try {
      const [lRows] = await pool.query('SELECT user_id FROM landlords WHERE id = ? LIMIT 1', [landlordId]);
      if (lRows.length > 0) currentUserId = lRows[0].user_id;
    } catch (e) {}
  }

  // ================= 1. KIỂM TRA TRÙNG LẶP ẢNH (Image Duplication) =================
  if (Array.isArray(images) && images.length > 0) {
    try {
      const placeholders = images.map(() => '?').join(',');
      const queryParams = [...images];
      let queryStr = `
        SELECT p.id, p.title, p.price, p.address, u.full_name AS poster_name, pi.image_url
        FROM post_images pi
        JOIN posts p ON pi.post_id = p.id
        JOIN landlords l ON p.landlord_id = l.id
        JOIN users u ON l.user_id = u.id
        WHERE pi.image_url IN (${placeholders})
      `;
      if (currentUserId) {
        queryStr += ' AND l.user_id != ?';
        queryParams.push(currentUserId);
      } else {
        queryStr += ' AND p.landlord_id != ?';
        queryParams.push(landlordId);
      }
      if (id) {
        queryStr += ' AND p.id != ?';
        queryParams.push(id);
      }
      queryStr += ' LIMIT 3';

      const [dupImgRows] = await pool.query(queryStr, queryParams);
      if (dupImgRows.length > 0) {
        dbRiskScore += 40;
        const dupItem = dupImgRows[0];
        flags.push(
          `Phát hiện hình ảnh trùng lặp với bài đăng #${dupItem.id} ("${dupItem.title.slice(0, 40)}...") của người đăng khác (${dupItem.poster_name})`
        );
      }
    } catch (err) {
      console.warn('Lỗi kiểm tra trùng lặp ảnh:', err.message);
    }
  }

  // ================= 2. KIỂM TRA TRÙNG ĐỊA CHỈ (Address Conflict) =================
  if (address && address.trim().length > 5) {
    try {
      const cleanAddr = address.trim().toLowerCase();
      let queryStr = `
        SELECT p.id, p.title, p.price, u.full_name AS poster_name
        FROM posts p
        JOIN landlords l ON p.landlord_id = l.id
        JOIN users u ON l.user_id = u.id
        WHERE LOWER(TRIM(p.address)) = ?
      `;
      const queryParams = [cleanAddr];
      if (currentUserId) {
        queryStr += ' AND l.user_id != ?';
        queryParams.push(currentUserId);
      } else {
        queryStr += ' AND p.landlord_id != ?';
        queryParams.push(landlordId);
      }
      if (id) {
        queryStr += ' AND p.id != ?';
        queryParams.push(id);
      }
      queryStr += ' LIMIT 2';

      const [dupAddrRows] = await pool.query(queryStr, queryParams);
      if (dupAddrRows.length > 0) {
        dbRiskScore += 30;
        const dupAddr = dupAddrRows[0];
        flags.push(
          `Địa chỉ trùng khớp hoàn toàn với bài đăng #${dupAddr.id} của người đăng khác (${dupAddr.poster_name})`
        );
      }
    } catch (err) {
      console.warn('Lỗi kiểm tra trùng địa chỉ:', err.message);
    }
  }

  // ================= 3. PHÁT HIỆN PHÁ GIÁ / GIÁ BẤT THƯỜNG (Price Anomaly Detection) =================
  try {
    let priceQuery = `
      SELECT AVG(price) AS avg_price, MIN(price) AS min_price, COUNT(*) AS count_posts
      FROM posts
      WHERE status = 'active'
        AND room_type = ?
    `;
    const priceParams = [roomType];

    if (district) {
      priceQuery += ' AND district = ?';
      priceParams.push(district);
    } else if (city) {
      priceQuery += ' AND city = ?';
      priceParams.push(city);
    }

    if (id) {
      priceQuery += ' AND id != ?';
      priceParams.push(id);
    }

    const [priceRows] = await pool.query(priceQuery, priceParams);
    if (priceRows.length > 0 && priceRows[0].count_posts >= 2) {
      const avgPrice = Number(priceRows[0].avg_price);

      // Nếu giá thấp hơn 50% so với giá sàn trung bình cùng khu vực
      if (numPrice > 0 && numPrice < avgPrice * 0.5) {
        dbRiskScore += 35;
        const diffPercent = Math.round(((avgPrice - numPrice) / avgPrice) * 100);
        flags.push(
          `Giá thuê (${numPrice.toLocaleString('vi-VN')}₫) thấp hơn ${diffPercent}% so với mức giá trung bình (${Math.round(avgPrice).toLocaleString('vi-VN')}₫) tại khu vực ${district || city} - Nghi vấn phá giá hoặc tin ảo`
        );
      } else if (numPrice > 0 && numPrice > avgPrice * 3.5) {
        dbRiskScore += 15;
        flags.push(
          `Giá thuê cao bất thường (${numPrice.toLocaleString('vi-VN')}₫) so với mặt bằng chung khu vực`
        );
      }
    }
  } catch (err) {
    console.warn('Lỗi kiểm tra giá trung bình:', err.message);
  }

  // ================= 4. KIỂM TRA TỪ KHÓA DẤU HIỆU LỪA ĐẢO / CHUYỂN CỌC TRƯỚC =================
  const contentCombined = `${title} ${description}`.toLowerCase();

  const scamPatterns = [
    {
      regex: /(cọc\s*trước|chuyển\s*khoản\s*giữ\s*chỗ|không\s*cần\s*gặp|chuyển\s*tiền\s*cọc\s*gấp)/i,
      msg: 'Nội dung có cụm từ yêu cầu chuyển tiền cọc giữ chỗ trước khi xem phòng (dấu hiệu lừa cọc)',
      score: 35,
    },
    {
      regex: /(stk|số\s*tài\s*khoản|ngân\s*hàng|vietcombank|mbbank|techcombank|agribank)\s*[:=]?\s*[0-9]{7,16}/i,
      msg: 'Mô tả bài đăng chứa số tài khoản ngân hàng yêu cầu thanh toán trực tiếp',
      score: 30,
    },
  ];

  for (const p of scamPatterns) {
    if (p.regex.test(contentCombined)) {
      dbRiskScore += p.score;
      flags.push(p.msg);
    }
  }

  // ================= 5. GỌI MÔ HÌNH AI TỰ HUẤN LUYỆN (PYTHON SCIKIT-LEARN) =================
  let localAiRiskScore = 0;
  let aiSummary = '';
  let localModelVersion = 'Hybrid-AI-v3.0 (DB Heuristic)';

  const localAiResult = await moderateWithLocalAI({
    title,
    description,
    price: numPrice,
    area,
    district,
    roomType,
    amenities: postData.amenities || '',
  });

  if (localAiResult) {
    if (typeof localAiResult.additionalRiskScore === 'number') {
      localAiRiskScore = Math.max(0, Math.min(60, localAiResult.additionalRiskScore));
    }
    if (Array.isArray(localAiResult.flags) && localAiResult.flags.length > 0) {
      flags.push(...localAiResult.flags);
    }
    if (localAiResult.summary) {
      aiSummary = localAiResult.summary;
    }
    if (localAiResult.modelVersion) {
      localModelVersion = `Hybrid-AI-v3.0 (DB Heuristic + ${localAiResult.modelVersion})`;
    }
  }

  // ================= 6. TỔNG HỢP KẾT QUẢ VÀ ĐƯA RA QUYẾT ĐỊNH =================
  // Nguyên tắc kiểm duyệt: KHÔNG để AI tự động từ chối bài đăng chỉ dựa trên một chỉ số đơn lẻ.
  // Mọi bài đăng có dấu hiệu bất thường đều được phân loại cảnh báo và chuyển sang trạng thái chờ Admin kiểm duyệt.
  const uniqueFlags = Array.from(new Set(flags));
  const totalRiskScore = Math.min(100, dbRiskScore + localAiRiskScore);

  let reviewStatus = 'approved';
  let postStatus = 'active';

  if (totalRiskScore >= 70 && uniqueFlags.length >= 2) {
    reviewStatus = 'pending_review';
    postStatus = 'needs_review';
    if (!aiSummary) {
      aiSummary = 'Phát hiện nhiều dấu hiệu rủi ro cao đồng thời (giá bất thường / trùng ảnh / nội dung nghi vấn) — cần Admin kiểm duyệt ngay.';
    }
  } else if (totalRiskScore >= 30 || uniqueFlags.length >= 1) {
    reviewStatus = 'pending_review';
    postStatus = 'pending';
    if (!aiSummary) {
      aiSummary = 'Bài đăng có dấu hiệu nghi vấn về mức giá hoặc hình ảnh, cần Quản trị viên xem xét.';
    }
  } else {
    reviewStatus = 'approved';
    postStatus = 'active';
    if (!aiSummary) {
      aiSummary = 'Thông tin bài đăng hợp lệ, giá thuê và mô tả phù hợp với thị trường Đà Nẵng.';
    }
  }

  return {
    riskScore: totalRiskScore,
    reviewStatus,
    postStatus,
    flags: uniqueFlags,
    summary: aiSummary,
    modelVersion: localModelVersion,
  };
}

module.exports = {
  moderatePost,
};
