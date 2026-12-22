const { analyzeChatWithLocalAI } = require('../services/localAiService');
const { listPosts } = require('../models/postModel');

/**
 * Hàm phân tích câu hỏi người dùng bằng NLP / Rule Matching (Dự phòng Fallback)
 */
function analyzeQuery(rawText) {
  const text = (rawText || '').toLowerCase().trim();

  const criteria = {
    minPrice: null,
    maxPrice: null,
    minArea: null,
    district: null,
    city: null,
    amenities: [],
    roomType: null,
    isGeneralFaq: false,
    faqType: null,
    isResetFilter: false,
    isSimilarRequest: false,
  };

  if (text.includes('tìm mới') || text.includes('tìm lại') || text.includes('bỏ lọc') || text.includes('xóa lọc')) {
    criteria.isResetFilter = true;
  }
  if (text.includes('tương tự') || text.includes('giống phòng này')) {
    criteria.isSimilarRequest = true;
  }

  // Helper quy đổi số tiền (VD: 4 -> 4.000.000, 500k -> 500.000)
  const parsePriceValue = (numStr, unitStr = '') => {
    const val = parseFloat(String(numStr).replace(',', '.'));
    const unit = String(unitStr || '').toLowerCase();
    if (unit === 'k' || unit === 'nghìn' || unit === 'nghin') return val * 1000;
    if (val < 50) return val * 1000000;
    if (val >= 100 && val < 10000) return val * 1000;
    return val;
  };

  // 1. Phân tích Giá (Price matching: khoảng giá, dưới X, trên/từ X)
  const rangePriceMatch = text.match(
    /(?:từ|tu|khoảng|khoang)?\s*(\d+(?:[.,]\d+)?)\s*(tr|triệu|trieu|k|nghìn|nghin)?\s*(?:đến|den|-|tới|toi)\s*(\d+(?:[.,]\d+)?)\s*(tr|triệu|trieu|k|nghìn|nghin)/i
  );
  if (rangePriceMatch) {
    criteria.minPrice = parsePriceValue(rangePriceMatch[1], rangePriceMatch[2] || rangePriceMatch[4]);
    criteria.maxPrice = parsePriceValue(rangePriceMatch[3], rangePriceMatch[4]);
  } else {
    const overPriceMatch = text.match(
      /(?:trên|tren|>=|>|cao hơn|cao hon|hơn|hon|từ|tu|tối thiểu|toi thieu)\s*(\d+(?:[.,]\d+)?)\s*(tr|triệu|trieu|k|nghìn|nghin)(?:\s*(?:trở lên|tro len))?/i
    );
    if (overPriceMatch) {
      criteria.minPrice = parsePriceValue(overPriceMatch[1], overPriceMatch[2]);
    }

    const underPriceMatch = text.match(
      /(?:dưới|duoi|<=|<|thấp hơn|thap hon|tầm|tam|tối đa|toi da|không quá|khong qua)\s*(\d+(?:[.,]\d+)?)\s*(tr|triệu|trieu|k|nghìn|nghin)?/i
    );
    if (underPriceMatch && !overPriceMatch) {
      criteria.maxPrice = parsePriceValue(underPriceMatch[1], underPriceMatch[2]);
    }
  }

  if (text.includes('giá rẻ') || text.includes('gia re') || text.includes('sinh viên') || text.includes('sinh vien')) {
    if (!criteria.maxPrice && !criteria.minPrice) criteria.maxPrice = 2500000;
  }

  // 1B. Phân tích Diện tích (Area matching: "trên 20m2", "từ 25 mét vuông", "rộng 30m²")
  const areaMatch = text.match(/(?:trên|từ|>=|rộng|diện tích|tối thiểu)?\s*(\d{2,3})\s*(?:m2|m²|mét vuông|met vuong)/i);
  if (areaMatch) {
    const areaVal = Number(areaMatch[1]);
    if (areaVal >= 10 && areaVal <= 200) {
      criteria.minArea = areaVal;
    }
  }

  // 2. Phân tích Quận / Khu vực & Địa danh / Trường ĐH tại Đà Nẵng
  if (
    text.includes('liên chiểu') || text.includes('hoà khánh') || text.includes('hòa khánh') ||
    text.includes('bách khoa') || text.includes('sư phạm') || text.includes('nguyễn lương bằng') ||
    text.includes('tôn đức thắng') || text.includes('âu cơ') || text.includes('kinh tế kế hoạch')
  ) {
    criteria.district = 'Liên Chiểu';
  } else if (
    text.includes('hải châu') || text.includes('duy tân') || text.includes('kiến trúc') ||
    text.includes('đông á') || text.includes('chợ cồn') || text.includes('sân bay') ||
    text.includes('bệnh viện c') || text.includes('cầu sông hàn') || text.includes('bạch đằng') ||
    text.includes('nguyễn văn linh') || text.includes('lê duẩn') || text.includes('hải phòng')
  ) {
    criteria.district = 'Hải Châu';
  } else if (
    text.includes('thanh khê') || text.includes('nguyễn tất thành') || text.includes('điện biên phủ') ||
    text.includes('hà huy tập') || text.includes('trường chinh')
  ) {
    criteria.district = 'Thanh Khê';
  } else if (
    text.includes('sơn trà') || text.includes('cầu rồng') || text.includes('mỹ khê') ||
    text.includes('phước mỹ') || text.includes('an hải') || text.includes('phạm văn đồng') ||
    text.includes('võ nguyên giáp') || text.includes('ngô quyền')
  ) {
    criteria.district = 'Sơn Trà';
  } else if (
    text.includes('ngũ hành sơn') || text.includes('kinh tế') || text.includes('ngoại ngữ') ||
    text.includes('fpt') || text.includes('việt hàn') || text.includes('vku') ||
    text.includes('mỹ an') || text.includes('an thượng') || text.includes('lê văn hiến') ||
    text.includes('trần đại nghĩa')
  ) {
    criteria.district = 'Ngũ Hành Sơn';
  } else if (
    text.includes('cẩm lệ') || text.includes('hòa xuân') || text.includes('hoà xuân') ||
    text.includes('khuê trung') || text.includes('hòa thọ') || text.includes('cách mạng tháng 8')
  ) {
    criteria.district = 'Cẩm Lệ';
  }

  // 3. Phân tích Tiện ích (Amenities matching)
  if (text.includes('máy lạnh') || text.includes('điều hòa') || text.includes('dieu hoa') || text.includes('may lanh')) {
    criteria.amenities.push('Điều hòa');
  }
  if (text.includes('máy giặt') || text.includes('may giat')) {
    criteria.amenities.push('Máy giặt');
  }
  if (text.includes('gác lửng') || text.includes('gác') || text.includes('gac lung')) {
    criteria.amenities.push('Gác lửng');
  }
  if (text.includes('tủ lạnh') || text.includes('tu lanh')) {
    criteria.amenities.push('Tủ lạnh');
  }
  if (text.includes('ban công') || text.includes('ban cong')) {
    criteria.amenities.push('Ban công');
  }
  if (text.includes('bảo vệ') || text.includes('an ninh') || text.includes('camera')) {
    criteria.amenities.push('Bảo vệ 24/7');
  }
  if (text.includes('giờ tự do') || text.includes('tự do') || text.includes('không chung chủ')) {
    criteria.amenities.push('Giờ giấc tự do');
  }

  // 4. Phân tích Loại phòng (Room Type matching)
  if (text.includes('căn hộ') || text.includes('studio')) {
    criteria.roomType = 'studio';
  } else if (text.includes('ở ghép') || text.includes('phòng đôi')) {
    criteria.roomType = 'shared';
  } else if (text.includes('phòng đơn')) {
    criteria.roomType = 'private';
  }

  // 5. Phân tích FAQs
  if (text.includes('liên hệ') || text.includes('gọi') || text.includes('số điện thoại') || text.includes('sđt') || text.includes('đặt lịch') || text.includes('xem phòng')) {
    criteria.isGeneralFaq = true;
    criteria.faqType = 'contact_booking';
  } else if (text.includes('điện') || text.includes('nước') || text.includes('tiền điện') || text.includes('tiền nước') || text.includes('wifi') || text.includes('rác') || text.includes('chi phí')) {
    criteria.isGeneralFaq = true;
    criteria.faqType = 'utilities';
  } else if (text.includes('cọc') || text.includes('tiền cọc') || text.includes('hợp đồng') || text.includes('thủ tục')) {
    criteria.isGeneralFaq = true;
    criteria.faqType = 'deposit_contract';
  } else if (text.includes('đăng tin') || text.includes('cho thuê') || text.includes('đăng phòng')) {
    criteria.isGeneralFaq = true;
    criteria.faqType = 'create_listing';
  } else if (text.includes('xin chào') || text.includes('hello') || text.includes('hi') || text.includes('chào')) {
    criteria.isGeneralFaq = true;
    criteria.faqType = 'greeting';
  }

  return criteria;
}

function mergeCriteriaWithContext(current, prevContext, currentRoom) {
  const safePrev = !current.isResetFilter && prevContext && typeof prevContext === 'object' ? prevContext : {};

  // Nếu người dùng đang xem 1 phòng và hỏi "tìm phòng tương tự"
  if (current.isSimilarRequest && currentRoom) {
    const basePrice = Number(currentRoom.price) || 0;
    return {
      ...current,
      district: current.district || currentRoom.house_district || null,
      minPrice: basePrice > 0 ? Math.max(0, Math.round(basePrice * 0.7)) : null,
      maxPrice: basePrice > 0 ? Math.round(basePrice * 1.3) : null,
      minArea: current.minArea,
      roomType: current.roomType || null,
      amenities: current.amenities,
    };
  }

  const hasNewConstraint =
    current.district !== null ||
    current.minPrice !== null ||
    current.maxPrice !== null ||
    current.minArea !== null ||
    current.roomType !== null ||
    current.amenities.length > 0;

  if (!hasNewConstraint) {
    return current;
  }

  const mergedAmenities = Array.from(
    new Set([
      ...(Array.isArray(safePrev.amenities) ? safePrev.amenities : []),
      ...current.amenities,
    ])
  );

  return {
    ...current,
    district: current.district || safePrev.district || null,
    minPrice: current.minPrice !== null ? current.minPrice : (current.maxPrice !== null ? null : (safePrev.minPrice ?? null)),
    maxPrice: current.maxPrice !== null ? current.maxPrice : (current.minPrice !== null ? null : (safePrev.maxPrice ?? null)),
    minArea: current.minArea !== null ? current.minArea : (safePrev.minArea ?? null),
    roomType: current.roomType || safePrev.roomType || null,
    amenities: mergedAmenities,
  };
}

function buildContextPayload(criteria) {
  const ctx = {};
  if (criteria.district) ctx.district = criteria.district;
  if (criteria.minPrice !== null) ctx.minPrice = criteria.minPrice;
  if (criteria.maxPrice !== null) ctx.maxPrice = criteria.maxPrice;
  if (criteria.minArea !== null) ctx.minArea = criteria.minArea;
  if (criteria.roomType) ctx.roomType = criteria.roomType;
  if (Array.isArray(criteria.amenities) && criteria.amenities.length > 0) ctx.amenities = criteria.amenities;
  return ctx;
}

function buildListingFilterUrl(criteria) {
  const params = new URLSearchParams();
  if (criteria.district) params.set('district', criteria.district);
  if (criteria.minArea) params.set('minArea', String(criteria.minArea));
  if (criteria.roomType) params.set('roomType', criteria.roomType);
  if (criteria.amenities && criteria.amenities.length > 0) {
    params.set('amenities', criteria.amenities.join(','));
  }
  if (criteria.maxPrice !== null && criteria.minPrice === null) {
    if (criteria.maxPrice <= 1500000) params.set('price', 'under1.5');
    else if (criteria.maxPrice <= 2500000) params.set('price', '1.5-2.5');
    else if (criteria.maxPrice <= 4000000) params.set('price', '2.5-4');
  } else if (criteria.minPrice !== null && criteria.minPrice >= 4000000) {
    params.set('price', 'above4');
  }
  const qs = params.toString();
  return qs ? `/rooms?${qs}` : '/rooms';
}

function applyCriteriaFilter(rooms, criteria, excludeRoomId = null) {
  let filtered = rooms;
  if (excludeRoomId) {
    filtered = filtered.filter((r) => String(r.id) !== String(excludeRoomId));
  }
  if (criteria.minPrice !== null) {
    filtered = filtered.filter((r) => Number(r.price) >= criteria.minPrice);
  }
  if (criteria.maxPrice !== null) {
    filtered = filtered.filter((r) => Number(r.price) <= criteria.maxPrice);
  }
  if (criteria.minArea !== null) {
    filtered = filtered.filter((r) => Number(r.area || 0) >= criteria.minArea);
  }
  if (criteria.roomType) {
    filtered = filtered.filter((r) => String(r.room_type || '').toLowerCase() === criteria.roomType.toLowerCase());
  }
  if (criteria.district) {
    const dLower = criteria.district.toLowerCase();
    filtered = filtered.filter(
      (r) =>
        (r.house_district && r.house_district.toLowerCase().includes(dLower)) ||
        (r.house_address && r.house_address.toLowerCase().includes(dLower)) ||
        (r.house_name && r.house_name.toLowerCase().includes(dLower))
    );
  }
  if (criteria.amenities && criteria.amenities.length > 0) {
    filtered = filtered.filter((r) => {
      const fullTxt = `${r.amenities || ''} ${r.description || ''} ${r.title || ''}`.toLowerCase();
      return criteria.amenities.every((a) => {
        const key = a.toLowerCase();
        if (key === 'điều hòa') return fullTxt.includes('điều hòa') || fullTxt.includes('máy lạnh');
        return fullTxt.includes(key);
      });
    });
  }
  return filtered;
}

function describeActiveCriteria(criteria) {
  const parts = [];
  if (criteria.district) parts.push(`khu vực **${criteria.district}**`);
  if (criteria.minPrice !== null && criteria.maxPrice !== null) {
    parts.push(`giá **${(criteria.minPrice / 1000000).toFixed(1).replace(/\.0$/, '')}–${(criteria.maxPrice / 1000000).toFixed(1).replace(/\.0$/, '')} triệu**`);
  } else if (criteria.minPrice !== null) {
    parts.push(`giá **≥ ${(criteria.minPrice / 1000000).toFixed(1).replace(/\.0$/, '')} triệu**`);
  } else if (criteria.maxPrice !== null) {
    parts.push(`giá **≤ ${(criteria.maxPrice / 1000000).toFixed(1).replace(/\.0$/, '')} triệu**`);
  }
  if (criteria.minArea !== null) parts.push(`diện tích **≥ ${criteria.minArea}m²**`);
  if (criteria.amenities && criteria.amenities.length > 0) parts.push(`tiện ích **${criteria.amenities.join(', ')}**`);
  return parts.join(', ');
}

/**
 * Xử lý tin nhắn người dùng gửi đến Chatbot
 */
async function handleChatbotMessage(req, res) {
  try {
    const { message, currentRoomId, context: prevContext } = req.body;
    const trimmedMsg = (message || '').trim();

    if (!trimmedMsg) {
      return res.status(400).json({ message: 'Nội dung tin nhắn không được để trống' });
    }

    // 1. Lấy toàn bộ danh sách phòng trọ đang mở đăng từ MySQL
    const allPosts = await listPosts({ status: 'active' }).catch(() => []);
    const allRooms = allPosts.map((p) => ({
      id: p.id,
      title: p.title,
      description: p.description,
      price: p.price,
      area: p.area,
      room_type: p.roomType,
      status: p.status,
      amenities: Array.isArray(p.amenities) ? p.amenities.join(', ') : (p.amenities || ''),
      house_name: p.houseName || p.district || p.city || 'Nhà trọ',
      house_address: p.address,
      house_district: p.district,
      house_city: p.city,
      landlord_name: p.contactName,
      landlord_phone: p.contactPhone,
      primary_image: p.images && p.images[0] ? p.images[0] : null,
    }));

    // 2. Tìm thông tin phòng hiện tại nếu người dùng đang đứng ở /rooms/:id
    let currentRoom = null;
    if (currentRoomId) {
      currentRoom = allRooms.find((r) => String(r.id) === String(currentRoomId)) || null;
    }

    // Phân tích câu hỏi + ghép ngữ cảnh tìm kiếm nhiều lượt
    const rawCriteria = analyzeQuery(trimmedMsg);
    const mergedCriteria = mergeCriteriaWithContext(rawCriteria, prevContext, currentRoom);
    const nextContext = buildContextPayload(mergedCriteria);
    const viewAllUrl = buildListingFilterUrl(mergedCriteria);
    const criteriaSummary = describeActiveCriteria(mergedCriteria);
    const hasSearchCriteria =
      mergedCriteria.district !== null ||
      mergedCriteria.minPrice !== null ||
      mergedCriteria.maxPrice !== null ||
      mergedCriteria.minArea !== null ||
      mergedCriteria.roomType !== null ||
      mergedCriteria.amenities.length > 0;

    // ================= BƯỚC 3: GỌI MÔ HÌNH NLP TỰ HUẤN LUYỆN (PYTHON SCIKIT-LEARN) =================
    const localAi = await analyzeChatWithLocalAI({
      message: trimmedMsg,
      rooms: allRooms,
      topK: 5,
    });

    if (localAi && localAi.intent && localAi.confidence >= 0.45) {
      const intent = localAi.intent;

      if (intent === 'greeting') {
        return res.status(200).json({
          reply: `Chào bạn! Tôi là **Trợ lý Tìm Phòng Trọ**.\n\nTôi có thể giúp bạn:\n• Tìm phòng trọ theo khoảng giá (VD: "Phòng dưới 2 triệu")\n• Lọc theo quận/huyện Đà Nẵng (VD: "Phòng ở Liên Chiểu, Hải Châu")\n• Tìm theo tiện ích (VD: "Có gác lửng, điều hòa, máy giặt")\n• Giải đáp về đặt cọc, điện nước, cách đặt lịch xem phòng.\n\nBạn đang cần tìm phòng ở khu vực nào?`,
          suggestedRooms: [],
          isLocalAi: true,
          intent,
          confidence: localAi.confidence,
          quickReplies: ['Phòng dưới 2 triệu', 'Phòng gần ĐH Bách Khoa', 'Phòng có gác lửng & điều hòa', 'Cách liên hệ chủ trọ'],
        });
      }

      if (intent === 'ask_contact_booking') {
        return res.status(200).json({
          reply: `Để liên hệ chủ trọ hoặc hẹn xem phòng:\n\n1. **Gọi điện / Nhắn Zalo**: Mở trang chi tiết phòng và bấm nút **"Gọi điện"** hoặc **"Nhắn Zalo"** ở khung thông tin chủ trọ.\n2. **Đặt lịch xem phòng**: Điền họ tên, SĐT và ngày giờ dự kiến vào form **"Đặt lịch xem phòng"** ở trang chi tiết phòng — chủ trọ sẽ nhận thông báo ngay lập tức.`,
          suggestedRooms: [],
          isLocalAi: true,
          intent,
          confidence: localAi.confidence,
          quickReplies: ['Tìm phòng dưới 2 triệu', 'Đặt cọc bao nhiêu?', 'Giá điện nước tính sao?'],
        });
      }

      if (intent === 'ask_deposit_contract') {
        return res.status(200).json({
          reply: `**Lưu ý về đặt cọc & hợp đồng phòng trọ:**\n\n• Thông thường tiền cọc tại Đà Nẵng là **1 tháng tiền phòng**, hợp đồng từ **6 – 12 tháng**.\n• **Tuyệt đối không chuyển khoản đặt cọc trước** khi chưa đến xem phòng trực tiếp và xác minh chủ trọ.\n• Kiểm tra kỹ điều khoản hoàn cọc, giá điện nước và biên bản bàn giao nội thất trước khi ký.`,
          suggestedRooms: [],
          isLocalAi: true,
          intent,
          confidence: localAi.confidence,
          quickReplies: ['Giá điện nước tính sao?', 'Cách liên hệ chủ trọ', 'Tìm phòng giá rẻ'],
        });
      }

      if (intent === 'ask_utilities') {
        return res.status(200).json({
          reply: `**Mặt bằng chi phí điện, nước & dịch vụ tại Đà Nẵng:**\n\n• **Điện**: khoảng 3.500đ – 4.000đ/kWh (hoặc theo giá nhà nước tùy chủ trọ).\n• **Nước**: khoảng 10.000đ – 15.000đ/m³ (hoặc khoán 50.000đ – 100.000đ/người).\n• **WiFi & Rác**: thường từ 100.000đ – 150.000đ/phòng/tháng.\n\nBạn nên hỏi rõ chủ trọ khi đi xem phòng để ghi rõ vào hợp đồng nhé!`,
          suggestedRooms: [],
          isLocalAi: true,
          intent,
          confidence: localAi.confidence,
          quickReplies: ['Đặt cọc bao nhiêu?', 'Tìm phòng dưới 2 triệu', 'Phòng có điều hòa'],
        });
      }

      if (intent === 'ask_create_post') {
        return res.status(200).json({
          reply: `**Cách đăng tin cho thuê phòng trọ:**\n\n1. Đăng nhập tài khoản **Chủ trọ** hoặc **Người đăng bài**.\n2. Bấm nút **"Đăng tin"** trên thanh điều hướng.\n3. Điền đầy đủ thông tin phòng, chọn vị trí và tải ảnh thật lên.\n4. Hệ thống kiểm duyệt tự động sẽ kiểm tra thông tin — tin hợp lệ sẽ xuất bản ngay, tin có dấu hiệu bất thường sẽ chuyển Quản trị viên xác minh.`,
          suggestedRooms: [],
          isLocalAi: true,
          intent,
          confidence: localAi.confidence,
          quickReplies: ['Tìm phòng trọ Đà Nẵng', 'Cách liên hệ chủ trọ'],
        });
      }

      if (intent === 'ask_thanks_bye') {
        return res.status(200).json({
          reply: `Cảm ơn bạn đã sử dụng **Trợ lý Tìm Phòng Trọ AI**! Chúc bạn sớm tìm được căn phòng ưng ý tại Đà Nẵng. Khi nào cần hỗ trợ cứ nhắn cho tôi nhé!`,
          suggestedRooms: [],
          isLocalAi: true,
          intent,
          confidence: localAi.confidence,
          quickReplies: ['Tìm phòng dưới 2 triệu', 'Phòng ở Liên Chiểu'],
        });
      }

      if (intent === 'ask_current_room' && currentRoom) {
        const formattedPrice = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(currentRoom.price);
        const locationLabel = currentRoom.house_name || currentRoom.house_district || currentRoom.house_city || 'Đà Nẵng';
        let reply = `Thông tin phòng **"${currentRoom.title}"** tại **${locationLabel}** (${currentRoom.house_address}):\n\n`;
        reply += `• **Giá thuê**: ${formattedPrice}/tháng (Diện tích ~${currentRoom.area || 20}m²)\n`;
        reply += `• **Chủ trọ**: ${currentRoom.landlord_name} - SĐT: **${currentRoom.landlord_phone || 'Chưa cập nhật'}**\n`;
        reply += `• **Tiện ích**: ${currentRoom.amenities || 'Đầy đủ tiện nghi cơ bản'}\n`;
        reply += `• **Trạng thái**: ${currentRoom.status === 'rented' ? 'Đã có khách thuê' : 'Còn phòng'}\n\n`;
        reply += `Bạn có thể bấm **"Đặt lịch xem phòng"** hoặc gọi/nhắn Zalo trực tiếp cho chủ trọ nhé!`;

        return res.status(200).json({
          reply,
          suggestedRooms: [],
          isLocalAi: true,
          intent,
          confidence: localAi.confidence,
          quickReplies: ['Giá điện nước tính sao?', 'Đặt cọc bao nhiêu?', 'Tìm phòng tương tự'],
        });
      }

      if (intent === 'search_room' && Array.isArray(localAi.rankedRoomIds) && localAi.rankedRoomIds.length > 0) {
        // Kết hợp ngữ cảnh nhiều lượt + lọc tiêu chí cứng (giá/quận/diện tích/tiện ích) + xếp hạng tương đồng TF-IDF Cosine
        const excludeId = mergedCriteria.isSimilarRequest && currentRoom ? currentRoom.id : null;
        let semanticRooms = localAi.rankedRoomIds
          .map((id) => allRooms.find((r) => Number(r.id) === Number(id)))
          .filter(Boolean);

        semanticRooms = applyCriteriaFilter(semanticRooms, mergedCriteria, excludeId);
        const allFilteredByCriteria = applyCriteriaFilter(allRooms, mergedCriteria, excludeId);

        // Nếu AI chỉ trả topK quá hẹp sau khi lọc cứng, bổ sung thêm phòng khớp từ DB
        if (semanticRooms.length < 5 && allFilteredByCriteria.length > semanticRooms.length) {
          const existingIds = new Set(semanticRooms.map((r) => r.id));
          for (const rm of allFilteredByCriteria) {
            if (!existingIds.has(rm.id)) {
              semanticRooms.push(rm);
              existingIds.add(rm.id);
            }
          }
        }

        if (semanticRooms.length > 0) {
          const totalMatched = Math.max(semanticRooms.length, allFilteredByCriteria.length);
          const suggestedRooms = semanticRooms.slice(0, 5).map((rm) => ({
            id: rm.id,
            title: rm.title,
            price: Number(rm.price),
            area: rm.area || 20,
            houseName: rm.house_name,
            district: rm.house_district || rm.house_city,
            address: rm.house_address,
            status: rm.status,
            amenities: rm.amenities,
            image: rm.primary_image || 'https://images.unsplash.com/photo-1522771739844-6a9f6d5f14af?w=500',
          }));

          const filterIntro = criteriaSummary ? ` theo tiêu chí ${criteriaSummary}` : '';
          return res.status(200).json({
            reply: `Tìm thấy **${totalMatched} phòng trọ phù hợp**${filterIntro} (hiển thị ${suggestedRooms.length} phòng nổi bật nhất):`,
            suggestedRooms,
            totalMatched,
            viewAllUrl: hasSearchCriteria ? viewAllUrl : '/rooms',
            context: nextContext,
            isLocalAi: true,
            intent,
            confidence: localAi.confidence,
            quickReplies: ['Thêm điều hòa', 'Diện tích trên 20m²', 'Dưới 2.5 triệu', 'Tìm mới'],
          });
        }
      }
    }

    // ================= BƯỚC 4: FALLBACK SANG RULE-BASED DATABASE MATCHING =================
    const criteria = mergedCriteria;

    // Fallback: Hỏi về phòng hiện tại
    if (currentRoom && (trimmedMsg.includes('phòng này') || trimmedMsg.includes('ở đây') || trimmedMsg.includes('chủ trọ này') || trimmedMsg.includes('giá này'))) {
      const formattedPrice = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(currentRoom.price);

      const locationLabel = currentRoom.house_name || currentRoom.house_district || currentRoom.house_city || 'Đà Nẵng';
      let reply = `Bạn đang xem bài đăng **"${currentRoom.title}"** tại **${locationLabel}** (${currentRoom.house_address}, ${currentRoom.house_district || currentRoom.house_city}):\n\n`;
      reply += `• **Giá thuê**: ${formattedPrice}/tháng (Diện tích ~${currentRoom.area || 20}m²)\n`;
      reply += `• **Chủ trọ**: ${currentRoom.landlord_name} - SĐT: **${currentRoom.landlord_phone || 'Chưa cập nhật'}**\n`;
      reply += `• **Tiện ích**: ${currentRoom.amenities || 'Đầy đủ tiện nghi cơ bản'}\n`;
      reply += `• **Trạng thái**: ${currentRoom.status === 'rented' ? 'Đã có khách thuê' : 'Đang còn trống, sẵn sàng dọn vào'}\n\n`;
      reply += `Bạn có thể bấm vào nút **"Đặt lịch xem phòng"** hoặc gọi trực tiếp số điện thoại chủ trọ ở trên để hẹn xem phòng nhé!`;

      return res.status(200).json({
        reply,
        suggestedRooms: [],
        quickReplies: ['Giá điện nước tính sao?', 'Đặt cọc bao nhiêu?', 'Tìm phòng tương tự'],
      });
    }

    // Fallback: FAQs
    if (criteria.isGeneralFaq && criteria.faqType === 'greeting') {
      return res.status(200).json({
        reply: `Chào bạn! Tôi là **Trợ lý Tìm Phòng Trọ**.\n\nTôi có thể giúp bạn:\n• Tìm phòng trọ theo khoảng giá (VD: "Phòng dưới 2 triệu")\n• Lọc theo khu vực quận huyện (VD: "Phòng ở Liên Chiểu, Hải Châu")\n• Tìm theo tiện ích (VD: "Có gác lửng, điều hòa, máy giặt")\n• Hướng dẫn liên hệ chủ trọ và đặt lịch xem phòng.\n\nBạn đang muốn tìm phòng ở khu vực nào và tầm giá bao nhiêu?`,
        suggestedRooms: [],
        quickReplies: ['Phòng dưới 2 triệu', 'Phòng gần ĐH Bách Khoa', 'Phòng có gác lửng & điều hòa', 'Cách liên hệ chủ trọ'],
      });
    }

    if (criteria.isGeneralFaq && criteria.faqType === 'contact_booking') {
      return res.status(200).json({
        reply: `Để liên hệ chủ trọ hoặc hẹn xem phòng, bạn có thể:\n\n1. **Xem số điện thoại**: Mở trang chi tiết phòng trọ bất kỳ và bấm vào nút **"Gọi điện"** hoặc **"Zalo"** ở khung thông tin chủ trọ bên phải.\n2. **Gửi form giữ phòng**: Điền họ tên, số điện thoại và ngày dự kiến chuyển vào form **"Đặt lịch xem phòng / Giữ chỗ"** ở trang chi tiết phòng để chủ trọ chủ động gọi lại cho bạn.`,
        suggestedRooms: [],
        quickReplies: ['Tìm phòng trọ giá rẻ', 'Phòng ở Liên Chiểu', 'Phòng ở Hải Châu'],
      });
    }

    if (criteria.isGeneralFaq && criteria.faqType === 'utilities') {
      return res.status(200).json({
        reply: `Chi phí điện, nước và dịch vụ (Wifi, rác) sẽ được ghi rõ trong từng tin đăng và thỏa thuận trực tiếp với chủ trọ khi ký hợp đồng. Mức phổ biến tại Đà Nẵng thường khoảng 3.500đ/kWh điện và 15.000đ/m³ (hoặc tính theo đầu người) đối với nước.`,
        suggestedRooms: [],
        quickReplies: ['Tìm phòng dưới 2 triệu', 'Đặt cọc bao nhiêu?', 'Cách liên hệ chủ trọ'],
      });
    }

    if (criteria.isGeneralFaq && criteria.faqType === 'deposit_contract') {
      return res.status(200).json({
        reply: `Thông thường khi thuê phòng trọ, chủ trọ yêu cầu **đặt cọc 1 tháng tiền phòng** và ký hợp đồng từ 6–12 tháng. Bạn nên kiểm tra kỹ tình trạng nội thất, đơn giá điện nước và điều khoản hoàn cọc trước khi ký.`,
        suggestedRooms: [],
        quickReplies: ['Giá điện nước tính sao?', 'Tìm phòng dưới 2.5 triệu', 'Phòng có điều hòa'],
      });
    }

    if (criteria.isGeneralFaq && criteria.faqType === 'create_listing') {
      return res.status(200).json({
        reply: `Để đăng tin cho thuê phòng trọ:\n\n1. Đăng nhập hoặc đăng ký tài khoản **Chủ trọ / Người đăng tin**.\n2. Nhấn nút **"Đăng tin mới"** trên thanh điều hướng.\n3. Nhập tiêu đề, giá thuê, diện tích, địa chỉ, tiện ích và tải ảnh phòng lên để hệ thống duyệt hiển thị.`,
        suggestedRooms: [],
        quickReplies: ['Tìm phòng trọ giá rẻ', 'Cách liên hệ chủ trọ'],
      });
    }

    // Fallback: Lọc từ danh sách allRooms (hỗ trợ ngữ cảnh nhiều lượt + minArea + địa danh Đà Nẵng)
    const excludeId = criteria.isSimilarRequest && currentRoom ? currentRoom.id : null;
    const filtered = applyCriteriaFilter(allRooms, criteria, excludeId);
    const totalMatched = filtered.length;

    const fallbackRooms = filtered.slice(0, 5).map((rm) => ({
      id: rm.id,
      title: rm.title,
      price: Number(rm.price),
      area: rm.area || 20,
      houseName: rm.house_name,
      district: rm.house_district || rm.house_city,
      address: rm.house_address,
      status: rm.status,
      amenities: rm.amenities,
      image: rm.primary_image || 'https://images.unsplash.com/photo-1522771739844-6a9f6d5f14af?w=500',
    }));

    let reply = '';
    if (fallbackRooms.length > 0) {
      const filterIntro = criteriaSummary ? ` theo tiêu chí ${criteriaSummary}` : '';
      reply = `Tôi đã tìm thấy **${totalMatched} phòng trọ phù hợp**${filterIntro}:\n\n`;
      fallbackRooms.slice(0, 3).forEach((r, idx) => {
        const p = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(r.price);
        reply += `${idx + 1}. **${r.title}** - **${p}/tháng** (${r.district}, ${r.area}m²)\n`;
      });
      reply += `\nBạn có thể bấm trực tiếp vào thẻ phòng bên dưới hoặc lọc thêm tiêu chí (VD: *"thêm điều hòa"*, *"trên 20m²"*).`;
    } else {
      const filterIntro = criteriaSummary ? ` với tiêu chí ${criteriaSummary}` : '';
      reply = `Hiện tại chưa có phòng nào khớp hoàn toàn${filterIntro}. Bạn có thể thử nới rộng tầm giá, chọn quận khác hoặc nhắn **"Tìm mới"** để đặt lại bộ lọc nhé!`;
    }

    return res.status(200).json({
      reply,
      suggestedRooms: fallbackRooms,
      totalMatched,
      viewAllUrl: hasSearchCriteria ? viewAllUrl : '/rooms',
      context: fallbackRooms.length > 0 ? nextContext : {},
      quickReplies:
        fallbackRooms.length > 0
          ? ['Thêm điều hòa', 'Diện tích trên 20m²', 'Dưới 2.5 triệu', 'Tìm mới']
          : ['Tìm mới', 'Phòng dưới 2.5 triệu', 'Phòng gần ĐH Duy Tân', 'Phòng gần ĐH Bách Khoa'],
    });
  } catch (error) {
    console.error('Error in chatbotController:', error);
    return res.status(500).json({
      reply: 'Xin lỗi, hiện tại hệ thống trợ lý đang bận. Bạn vui lòng thử lại sau giây lát nhé!',
      suggestedRooms: [],
      error: error.message,
    });
  }
}

module.exports = {
  handleChatbotMessage,
  analyzeQuery,
  mergeCriteriaWithContext,
  applyCriteriaFilter,
  describeActiveCriteria,
};
