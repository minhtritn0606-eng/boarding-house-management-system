const { getPool } = require('../config/database');
const {
  DHASH_MAX_HAMMING_DISTANCE,
  computeImageHash,
  computePerceptualHash,
  findPerceptualMatches,
} = require('../utils/imageHash');

/**
 * Service Kiểm duyệt bài đăng phòng trọ (RuleEngine-v5.0)
 * Tập trung toàn diện vào Kiểm duyệt Tầng 1 không cần model ML nặng:
 *  1. Trùng lặp ảnh 2 lớp: tuyệt đối (SHA-256 + URL) và thị giác (Perceptual dHash 64-bit, Hamming <= 8)
 *  2. Trùng địa chỉ giữa các tài khoản khác nhau
 *  3. Lệch giá bất thường so với mặt bằng bài đăng thật trong CSDL
 *  4. Chống spam tần suất (đăng dồn dập trong 10 phút) & trùng nội dung > 85% trong 24h
 *  5. Kiểm tra chất lượng & độ đầy đủ thông tin (mô tả ngắn, lạm dụng IN HOA, diện tích vô lý, thiếu ảnh)
 *  6. Bộ luật Regex tiếng Việt chuẩn hóa không dấu 4 nhóm (lừa cọc/CK, chèn STK, spam quảng cáo, link lạ/rác)
 */

function normalizeVietnameseForRules(raw = '') {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\bc\s*[.\-_]\s*k\b/g, 'ck')
    .replace(/\bs\s*[.\-_]\s*t\s*[.\-_]\s*k\b/g, 'stk')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Tính độ tương đồng văn bản theo hệ số Sørensen–Dice trên tập bigram ký tự (0.0 -> 1.0)
 */
function computeTextSimilarity(rawA, rawB) {
  const a = normalizeVietnameseForRules(rawA).replace(/[^a-z0-9\s]/g, '');
  const b = normalizeVietnameseForRules(rawB).replace(/[^a-z0-9\s]/g, '');
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;

  const bigramsA = new Map();
  for (let i = 0; i < a.length - 1; i++) {
    const bg = a.slice(i, i + 2);
    bigramsA.set(bg, (bigramsA.get(bg) || 0) + 1);
  }

  let intersection = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const bg = b.slice(i, i + 2);
    const count = bigramsA.get(bg) || 0;
    if (count > 0) {
      bigramsA.set(bg, count - 1);
      intersection++;
    }
  }

  return (2 * intersection) / (a.length - 1 + (b.length - 1));
}

/**
 * Kiểm duyệt bài đăng tự động (Tầng 1 nâng cao)
 */
async function moderatePost(postData) {
  const pool = await getPool();
  const flags = [];
  let dbRiskScore = 0;

  const {
    id,
    landlordId,
    userId,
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
  const numArea = Number(area);

  // Xác định user_id thực tế của người đăng (tránh 1 user có >1 bản ghi landlords bị nhận nhầm là người khác)
  let currentUserId = userId || null;
  if (!currentUserId && landlordId) {
    try {
      const [lRows] = await pool.query('SELECT user_id FROM landlords WHERE id = ? LIMIT 1', [landlordId]);
      if (lRows.length > 0) currentUserId = lRows[0].user_id;
    } catch (e) {}
  }

  // ================= 1. KIỂM TRA TRÙNG LẶP ẢNH 2 LỚP (LỚP 1: SHA-256/URL → LỚP 2: PERCEPTUAL dHash) =================
  if (Array.isArray(images) && images.length > 0) {
    const imageHashes = Array.from(new Set(images.map(computeImageHash).filter(Boolean)));
    let exactImageMatched = false;

    try {
      const urlPlaceholders = images.map(() => '?').join(',');
      const hashPlaceholders = imageHashes.map(() => '?').join(',');
      const queryParams = imageHashes.length > 0 ? [...imageHashes, ...images] : [...images];
      const matchCondition =
        imageHashes.length > 0
          ? `(pi.image_hash IN (${hashPlaceholders}) OR pi.image_url IN (${urlPlaceholders}))`
          : `pi.image_url IN (${urlPlaceholders})`;

      let queryStr = `
        SELECT p.id, p.title, p.price, p.address, u.full_name AS poster_name, pi.image_url, pi.image_hash
        FROM post_images pi
        JOIN posts p ON pi.post_id = p.id
        JOIN landlords l ON p.landlord_id = l.id
        JOIN users u ON l.user_id = u.id
        WHERE ${matchCondition}
      `;
      if (currentUserId) {
        queryStr += ' AND l.user_id != ?';
        queryParams.push(currentUserId);
      } else if (landlordId) {
        queryStr += ' AND p.landlord_id != ?';
        queryParams.push(landlordId);
      }
      if (id) {
        queryStr += ' AND p.id != ?';
        queryParams.push(id);
      }
      queryStr += ' LIMIT 3';

      let dupImgRows = [];
      try {
        const [rows] = await pool.query(queryStr, queryParams);
        dupImgRows = rows;
      } catch (hashErr) {
        // Fallback nếu CSDL cũ chưa kịp thêm cột image_hash
        const fbParams = [...images];
        let fbSql = `
          SELECT p.id, p.title, u.full_name AS poster_name
          FROM post_images pi
          JOIN posts p ON pi.post_id = p.id
          JOIN landlords l ON p.landlord_id = l.id
          JOIN users u ON l.user_id = u.id
          WHERE pi.image_url IN (${urlPlaceholders})
        `;
        if (currentUserId) {
          fbSql += ' AND l.user_id != ?';
          fbParams.push(currentUserId);
        } else if (landlordId) {
          fbSql += ' AND p.landlord_id != ?';
          fbParams.push(landlordId);
        }
        if (id) {
          fbSql += ' AND p.id != ?';
          fbParams.push(id);
        }
        fbSql += ' LIMIT 3';
        const [rows] = await pool.query(fbSql, fbParams);
        dupImgRows = rows;
      }

      if (dupImgRows.length > 0) {
        exactImageMatched = true;
        dbRiskScore += 40;
        const dupItem = dupImgRows[0];
        const dupId = dupItem.id || dupItem.post_id || '?';
        const dupTitle = String(dupItem.title || '').slice(0, 40);
        const dupPoster = dupItem.poster_name || 'tài khoản khác';
        flags.push(
          `Phát hiện hình ảnh trùng khớp tuyệt đối (SHA-256) với bài đăng #${dupId} ("${dupTitle}...") của người đăng khác (${dupPoster})`
        );
      }
    } catch (err) {
      console.warn('Lỗi kiểm tra trùng lặp ảnh (SHA-256):', err.message);
    }

    // Lớp 2: Perceptual dHash 64-bit (chạy khi Lớp 1 chưa phát hiện trùng tuyệt đối — bắt ảnh đã resize/nén lại/chỉnh sáng/cắt nhẹ)
    if (!exactImageMatched) {
      try {
        const computedDhashes = await Promise.all(images.map((img) => computePerceptualHash(img)));
        const imageDhashes = Array.from(new Set(computedDhashes.filter(Boolean)));

        if (imageDhashes.length > 0) {
          const dhashParams = [];
          let dhashSql = `
            SELECT p.id, p.title, u.full_name AS poster_name, pi.image_dhash
            FROM post_images pi
            JOIN posts p ON pi.post_id = p.id
            JOIN landlords l ON p.landlord_id = l.id
            JOIN users u ON l.user_id = u.id
            WHERE pi.image_dhash IS NOT NULL
          `;
          if (currentUserId) {
            dhashSql += ' AND l.user_id != ?';
            dhashParams.push(currentUserId);
          } else if (landlordId) {
            dhashSql += ' AND p.landlord_id != ?';
            dhashParams.push(landlordId);
          }
          if (id) {
            dhashSql += ' AND p.id != ?';
            dhashParams.push(id);
          }

          const [candidateRows] = await pool.query(dhashSql, dhashParams);
          const perceptualMatches = findPerceptualMatches(
            imageDhashes,
            candidateRows,
            DHASH_MAX_HAMMING_DISTANCE,
            3
          );

          if (perceptualMatches.length > 0) {
            dbRiskScore += 40;
            const best = perceptualMatches[0];
            const dupItem = best.row;
            const dupId = dupItem.id || dupItem.post_id || '?';
            const dupTitle = String(dupItem.title || '').slice(0, 40);
            const dupPoster = dupItem.poster_name || 'tài khoản khác';
            flags.push(
              `Phát hiện hình ảnh tương đồng thị giác ${best.similarityPercent}% (Perceptual dHash, Hamming ${best.distance}/64) với bài đăng #${dupId} ("${dupTitle}...") của người đăng khác (${dupPoster})`
            );
          }
        }
      } catch (dhashErr) {
        // Bỏ qua nhẹ nhàng nếu CSDL cũ chưa có cột image_dhash
      }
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
      } else if (landlordId) {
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
          `Địa chỉ trùng khớp hoàn toàn với bài đăng #${dupAddr.id} của người đăng khác (${dupAddr.poster_name || 'tài khoản khác'})`
        );
      }
    } catch (err) {
      console.warn('Lỗi kiểm tra trùng địa chỉ:', err.message);
    }
  }

  // ================= 3. PHÁT HIỆN PHÁ GIÁ / GIÁ BẤT THƯỜNG (DB Price Anomaly) =================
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

  // ================= 4. CHỐNG SPAM TẦN SUẤT & TRÙNG NỘI DUNG THEO TÀI KHOẢN (10 PHÚT / 24 GIỜ) =================
  if (currentUserId || landlordId) {
    try {
      const ownerFilter = currentUserId ? 'l.user_id = ?' : 'p.landlord_id = ?';
      const ownerVal = currentUserId || landlordId;

      // 4A. Kiểm tra tần suất đăng dồn dập (>= 3 bài trong 10 phút)
      const rateParams = [ownerVal];
      let rateSql = `
        SELECT COUNT(*) AS recent_count
        FROM posts p
        JOIN landlords l ON p.landlord_id = l.id
        WHERE ${ownerFilter}
          AND p.created_at >= DATE_SUB(NOW(), INTERVAL 10 MINUTE)
      `;
      if (id) {
        rateSql += ' AND p.id != ?';
        rateParams.push(id);
      }
      const [rateRows] = await pool.query(rateSql, rateParams);
      const recentCount = Number(rateRows?.[0]?.recent_count || 0);
      if (recentCount >= 3) {
        dbRiskScore += 35;
        flags.push(
          `Tài khoản đăng liên tục ${recentCount} bài trong 10 phút gần đây (nghi vấn spam tần suất cao)`
        );
      }

      // 4B. Kiểm tra trùng lặp nội dung > 85% trong vòng 24 giờ
      const dupParams = [ownerVal];
      let dupSql = `
        SELECT p.id, p.title, p.description
        FROM posts p
        JOIN landlords l ON p.landlord_id = l.id
        WHERE ${ownerFilter}
          AND p.created_at >= DATE_SUB(NOW(), INTERVAL 24 HOUR)
      `;
      if (id) {
        dupSql += ' AND p.id != ?';
        dupParams.push(id);
      }
      dupSql += ' ORDER BY p.id DESC LIMIT 10';

      const [recentPosts] = await pool.query(dupSql, dupParams);
      const currentFullText = `${title} ${description}`.trim();
      for (const prev of recentPosts) {
        const prevFullText = `${prev.title || ''} ${prev.description || ''}`.trim();
        const similarity = computeTextSimilarity(currentFullText, prevFullText);
        if (similarity >= 0.85) {
          dbRiskScore += 35;
          flags.push(
            `Nội dung bài đăng trùng lặp ${Math.round(similarity * 100)}% với bài #${prev.id} vừa đăng trong 24 giờ qua`
          );
          break;
        }
      }
    } catch (err) {
      console.warn('Lỗi kiểm tra tần suất / trùng nội dung đăng bài:', err.message);
    }
  }

  // ================= 5. KIỂM TRA CHẤT LƯỢNG & ĐỘ ĐẦY ĐỦ THÔNG TIN (DATA QUALITY) =================
  const trimmedDesc = String(description || '').trim();
  if (trimmedDesc.length < 25) {
    dbRiskScore += 20;
    flags.push('Mô tả bài đăng quá ngắn (< 25 ký tự), thiếu thông tin chi tiết về phòng');
  }

  if (!Array.isArray(images) || images.length === 0) {
    dbRiskScore += 15;
    flags.push('Bài đăng chưa có hình ảnh thực tế của phòng trọ');
  }

  const rawCombined = `${title} ${description}`;
  const allLetters = rawCombined.match(/\p{L}/gu) || [];
  if (allLetters.length >= 20) {
    const upperCount = allLetters.filter((ch) => ch === ch.toUpperCase() && ch !== ch.toLowerCase()).length;
    const upperRatio = upperCount / allLetters.length;
    if (upperRatio >= 0.75) {
      dbRiskScore += 20;
      flags.push(
        `Bài đăng viết IN HOA quá nhiều (${Math.round(upperRatio * 100)}%), có dấu hiệu spam hoặc câu tương tác`
      );
    }
  }

  if (area !== undefined && area !== null && area !== '' && !isNaN(numArea)) {
    if (numArea < 6 || (String(roomType).toLowerCase() === 'private' && numArea > 150)) {
      dbRiskScore += 20;
      flags.push(`Diện tích khai báo (${numArea}m²) bất hợp lý so với loại phòng`);
    }
  }

  // ================= 6. BỘ LUẬT REGEX TIẾNG VIỆT 4 NHÓM (CHUẨN HÓA KHÔNG DẤU) =================
  const contentNorm = normalizeVietnameseForRules(rawCombined);

  const ruleGroups = [
    // Nhóm A: Lừa cọc / Yêu cầu chuyển khoản trước / Thu phí xem phòng
    {
      regex: /(coc\s*truoc|chuyen\s*(?:khoan|tien)?\s*(?:coc|giu\s*cho|giu\s*phong|truoc)|khong\s*can\s*gap|khong\s*cho\s*xem\s*(?:phong|truc\s*tiep)|chuyen\s*tien\s*coc\s*gap|phi\s*(?:xem\s*phong|giu\s*cho|xac\s*minh|dan\s*xem|moi\s*gioi)|dong\s*phi\s*truoc)/i,
      msg: 'Nội dung yêu cầu chuyển tiền cọc / đóng phí trước khi xem phòng (dấu hiệu lừa cọc)',
      score: 35,
    },
    {
      regex: /(\bck\b\s*(?:truoc|coc|giu|vao\s*stk|qua\s*stk|ngay)?|(?:muon\s*xem|de\s*xem|xem\s*chi\s*tiet|xem\s*phong|gui\s*dia\s*chi)[^.]{0,40}(?:\bck\b|chuyen\s*khoan|coc|\bstk\b)|\bstk\b[^.]{0,25}(?:coc|giu|xem|truoc))/i,
      msg: 'Nội dung yêu cầu chuyển khoản (CK/STK) để xem chi tiết hoặc giữ phòng (dấu hiệu lừa đảo)',
      score: 40,
    },
    // Nhóm B: Chèn trực tiếp số tài khoản ngân hàng / ví điện tử
    {
      regex: /(stk|so\s*tai\s*khoan|ngan\s*hang|vietcombank|mbbank|techcombank|agribank|bidv|vietinbank|acb|vpbank|tpbank|momo|zalopay)\s*[:=]?\s*[0-9]{7,16}/i,
      msg: 'Mô tả bài đăng chứa số tài khoản ngân hàng / ví điện tử yêu cầu thanh toán trực tiếp',
      score: 30,
    },
    // Nhóm C: Spam quảng cáo không liên quan phòng trọ (tuyển CTV, vay tiền, game bài, bán sim...)
    {
      regex: /(tuyen\s*(?:ctv|cong\s*tac\s*vien)|viec\s*nhe\s*luong\s*cao|lam\s*nhiem\s*vu\s*nhan\s*hoa\s*hong|vay\s*tien\s*(?:nhanh|online|khong\s*the\s*chap)|lai\s*suat\s*0%|game\s*bai|no\s*hu|doi\s*thuong|ban\s*sim\s*so\s*dep|chay\s*quang\s*cao\s*(?:facebook|fb)|tang\s*like\s*follow|lam\s*bang\s*dai\s*hoc|dau\s*tu\s*(?:chung\s*khoan|tai\s*chinh)\s*loi\s*nhuan)/i,
      msg: 'Nội dung có dấu hiệu spam / quảng cáo dịch vụ không liên quan đến cho thuê phòng trọ',
      score: 40,
    },
    // Nhóm D: Link rút gọn lạ / kêu gọi nhóm Telegram / nội dung gõ rác thử nghiệm
    {
      regex: /(?:bit\.ly\/|tinyurl\.com\/|t\.me\/|telegram|click\s*link|nhan\s*qua\s*ngay|([a-z])\1{5,}|asdfgh|qwerty|zxcvbn|(?:test\s+){2,})/i,
      msg: 'Bài đăng chứa liên kết rút gọn đáng ngờ hoặc chuỗi ký tự rác / kiểm thử',
      score: 30,
    },
  ];

  for (const rule of ruleGroups) {
    if (rule.regex.test(contentNorm)) {
      dbRiskScore += rule.score;
      flags.push(rule.msg);
    }
  }

  // ================= 7. TỔNG HỢP KẾT QUẢ VÀ ĐƯA RA QUYẾT ĐỊNH (HUMAN-IN-THE-LOOP) =================
  const uniqueFlags = Array.from(new Set(flags));
  const totalRiskScore = Math.min(100, dbRiskScore);
  const localModelVersion =
    'RuleEngine-v5.0 (DB Heuristic + SHA-256 & Perceptual dHash + Rate-Limit + Quality + Regex)';
  let aiSummary = '';

  let reviewStatus = 'approved';
  let postStatus = 'active';

  if (totalRiskScore >= 70 && uniqueFlags.length >= 2) {
    reviewStatus = 'pending_review';
    postStatus = 'needs_review';
    aiSummary =
      'Phát hiện nhiều dấu hiệu rủi ro cao đồng thời (giá bất thường / trùng ảnh SHA-256 & dHash / spam / lừa đảo) — cần Admin kiểm duyệt ngay.';
  } else if (totalRiskScore >= 30 || uniqueFlags.length >= 1) {
    reviewStatus = 'pending_review';
    postStatus = 'pending';
    aiSummary =
      'Bài đăng có dấu hiệu nghi vấn về nội dung, chất lượng, tần suất hoặc hình ảnh — cần Quản trị viên xem xét.';
  } else {
    reviewStatus = 'approved';
    postStatus = 'active';
    aiSummary = 'Thông tin bài đăng hợp lệ, đầy đủ và không phát hiện dấu hiệu trùng lặp, phá giá hay spam/lừa đảo.';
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
  computeTextSimilarity,
  normalizeVietnameseForRules,
};
