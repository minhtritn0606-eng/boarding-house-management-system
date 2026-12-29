const { analyzeChatWithLocalAI } = require('../services/localAiService');
const { listPosts } = require('../models/postModel');

function stripAccents(str = '') {
  return String(str)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

function normalizePriceNumber(wholeStr, unitStr = '', decimalPartStr = '') {
  const unit = stripAccents(unitStr).trim();
  const rawWhole = String(wholeStr || '').trim();
  const rawDec = String(decimalPartStr || '').trim();

  // Xử lý dạng "2tr5", "2 triệu 5", "2 triệu rưỡi", "1tr8"
  if (rawDec) {
    const base = parseFloat(rawWhole.replace(',', '.'));
    if (Number.isNaN(base)) return null;
    if (rawDec === 'ruoi' || rawDec === 'rưỡi') {
      return Math.round((base + 0.5) * 1000000);
    }
    const fracDigits = rawDec.replace(/[^\d]/g, '');
    if (fracDigits) {
      const frac = parseFloat(`0.${fracDigits}`);
      return Math.round((base + frac) * 1000000);
    }
  }

  // Xử lý dạng "2.500.000" hoặc "2,500,000"
  if (/^\d{1,3}([.,]\d{3})+$/.test(rawWhole)) {
    const plain = Number(rawWhole.replace(/[.,]/g, ''));
    return Number.isFinite(plain) ? plain : null;
  }

  const val = parseFloat(rawWhole.replace(',', '.'));
  if (Number.isNaN(val)) return null;

  if (unit === 'k' || unit === 'nghin' || unit === 'ngan') {
    return Math.round(val * 1000);
  }
  if (unit === 'tr' || unit === 'trieu' || unit === 'm' || unit === 'cu') {
    return Math.round(val * 1000000);
  }
  if (val < 50) return Math.round(val * 1000000);
  if (val >= 100 && val < 10000) return Math.round(val * 1000);
  return Math.round(val);
}

function formatMillion(val) {
  const num = Number(val) / 1000000;
  if (num >= 1) {
    return `${num.toFixed(1).replace(/\.0$/, '').replace('.', ',')} triệu`;
  }
  return `${Math.round(Number(val) / 1000)}k`;
}

const ROOM_TYPE_ALIAS_MAP = {
  private: ['private', 'single', 'phòng trọ', 'phong tro'],
  studio: ['studio', 'mini_apartment', 'căn hộ mini', 'can ho mini'],
  house: ['house', 'whole_house', 'nhà nguyên căn', 'nha nguyen can'],
  shared: ['shared', 'double', 'phòng ở ghép', 'phong o ghep'],
};

const ROOM_TYPE_LABELS = {
  private: 'Phòng trọ',
  studio: 'Căn hộ mini / Studio',
  house: 'Nhà nguyên căn',
  shared: 'Phòng ở ghép',
};

const AMENITY_SYNONYMS = {
  'Điều hòa': ['dieu hoa', 'may lanh', 'air conditioner'],
  'Máy giặt': ['may giat'],
  'Gác lửng': ['gac lung', 'gac xep', 'co gac'],
  'Tủ lạnh': ['tu lanh'],
  'Ban công': ['ban cong', 'cua so lon'],
  'Bảo vệ 24/7': ['bao ve', 'an ninh', 'camera', 'khoa van tay', 'van tay'],
  'Giờ giấc tự do': ['gio tu do', 'gio giac tu do', 'khong chung chu'],
  'Wifi': ['wifi', 'wi-fi', 'internet', 'mang cap quang'],
  'Nóng lạnh': ['nong lanh', 'may nuoc nong', 'binh nong lanh'],
  'Bếp': ['bep', 'nau an', 'ke bep'],
  'WC riêng': ['wc rieng', 'toilet rieng', 've sinh rieng', 'khep kin', 'nha ve sinh rieng'],
  'Chỗ để xe': ['de xe', 'nha xe', 'bai xe', 'gui xe'],
  'Thú cưng': ['thu cung', 'nuoi meo', 'nuoi cho', 'cho nuoi pet', 'pet'],
  'Full nội thất': ['full noi that', 'day du noi that', 'noi that day du', 'xach vali'],
};

const OUT_OF_SCOPE_REPLY =
  'Mình là **Trợ lý Tìm Phòng Trọ BoardingHouse**, chỉ chuyên hỗ trợ tìm phòng trọ tại Đà Nẵng và giải đáp các thông tin thuê phòng (đặt lịch xem phòng, tiền cọc, điện nước, đăng tin).\n\nBạn có thể hỏi mình theo các gợi ý bên dưới nhé!';

const OUT_OF_SCOPE_QUICK_REPLIES = [
  'Phòng dưới 2.5 triệu',
  'Phòng nào rẻ nhất?',
  'Phòng ở Ngũ Hành Sơn',
  'Cách đặt lịch xem phòng',
];

/**
 * Hàm phân tích câu hỏi người dùng: Trích xuất thực thể (Slot Extraction / NER tiếng Việt)
 * Hỗ trợ đầy đủ giá kiểu Việt ("2tr5", "2 triệu rưỡi", "tầm 2 triệu"), diện tích, quận/địa danh,
 * tên đường tự do, 14 nhóm tiện ích, 4 loại phòng và ý định sắp xếp ("rẻ nhất", "rộng nhất", "mới nhất").
 */
function analyzeQuery(rawText) {
  const text = (rawText || '').toLowerCase().trim();
  const norm = stripAccents(text);

  const criteria = {
    minPrice: null,
    maxPrice: null,
    approxPrice: null,
    minArea: null,
    maxArea: null,
    district: null,
    locationKeyword: null,
    city: null,
    amenities: [],
    roomType: null,
    sortBy: null,
    isGeneralFaq: false,
    faqType: null,
    isResetFilter: false,
    isSimilarRequest: false,
  };

  if (
    norm.includes('tim moi') ||
    norm.includes('tim lai') ||
    norm.includes('xoa loc') ||
    norm.includes('xoa bo loc') ||
    norm.includes('dat lai bo loc') ||
    norm.includes('dat lai loc') ||
    norm.includes('xoa dieu kien') ||
    norm.includes('reset loc') ||
    norm === 'bo loc' ||
    norm === 'reset' ||
    text.includes('bỏ lọc')
  ) {
    criteria.isResetFilter = true;
  }
  if (norm.includes('tuong tu') || norm.includes('giong phong nay')) {
    criteria.isSimilarRequest = true;
  }

  // 0. Phân tích ý định sắp xếp / hỏi cực trị ("rẻ nhất", "rộng nhất", "mới nhất")
  if (
    norm.includes('re nhat') ||
    norm.includes('gia thap nhat') ||
    norm.includes('gia mem nhat') ||
    norm.includes('tiet kiem nhat') ||
    norm.includes('gia tot nhat')
  ) {
    criteria.sortBy = 'price_asc';
  } else if (norm.includes('dat nhat') || norm.includes('gia cao nhat') || norm.includes('cao cap nhat')) {
    criteria.sortBy = 'price_desc';
  } else if (norm.includes('rong nhat') || norm.includes('lon nhat') || norm.includes('dien tich lon nhat')) {
    criteria.sortBy = 'area_desc';
  } else if (norm.includes('moi dang') || norm.includes('moi nhat') || norm.includes('vua dang')) {
    criteria.sortBy = 'newest';
  }

  // 1. Phân tích Giá tiếng Việt tự nhiên (hỗ trợ "2tr5", "2 triệu rưỡi", "1.5-2.5tr", "tầm 2tr", "trên 4 triệu")
  // Lưu ý: đặt từ dài trước từ ngắn ("trieu|tr") để regex không cắt nhầm "tr" trong "trieu"
  const priceToken = '(\\d+(?:[.,]\\d+)?)\\s*(?:(trieu|tr|nghin|ngan|k|cu)\\s*(ruoi|\\d)?|(ruoi))';
  const rangeRe = new RegExp(
    `(?:tu|khoang|tam)?\\s*${priceToken}\\s*(?:den|-|toi|~)\\s*${priceToken}`,
    'i'
  );
  const rangeMatch = norm.match(rangeRe);

  if (rangeMatch) {
    const unit1 = rangeMatch[2] || rangeMatch[6] || '';
    const dec1 = rangeMatch[3] || rangeMatch[4] || '';
    const unit2 = rangeMatch[6] || rangeMatch[2] || '';
    const dec2 = rangeMatch[7] || rangeMatch[8] || '';
    const p1 = normalizePriceNumber(rangeMatch[1], unit1, dec1);
    const p2 = normalizePriceNumber(rangeMatch[5], unit2, dec2);
    if (p1 !== null && p2 !== null) {
      criteria.minPrice = Math.min(p1, p2);
      criteria.maxPrice = Math.max(p1, p2);
    }
  } else {
    const overRe = new RegExp(
      `(?:cao hon|toi thieu|tren|>=|>|hon|tu)\\s*${priceToken}(?:\\s*tro len)?`,
      'i'
    );
    const underRe = new RegExp(
      `(?:khong qua|thap hon|nho hon|re hon|toi da|duoi|<=|<)\\s*${priceToken}`,
      'i'
    );
    const approxRe = new RegExp(
      `(?:loanh quanh|quanh muc|khoang|tam|gia|co)\\s*${priceToken}`,
      'i'
    );

    const overMatch = norm.match(overRe);
    const underMatch = norm.match(underRe);

    if (overMatch && (overMatch[2] || overMatch[4] || Number(overMatch[1]) >= 100000)) {
      criteria.minPrice = normalizePriceNumber(overMatch[1], overMatch[2], overMatch[3] || overMatch[4]);
    }
    if (underMatch && !overMatch && (underMatch[2] || underMatch[4] || Number(underMatch[1]) >= 100000)) {
      criteria.maxPrice = normalizePriceNumber(underMatch[1], underMatch[2], underMatch[3] || underMatch[4]);
    }

    // Dạng "tầm 2tr5", "khoảng 2 triệu rưỡi", hoặc đứng độc lập "phòng 2tr5 ở hải châu"
    if (criteria.minPrice === null && criteria.maxPrice === null) {
      const approxMatch = norm.match(approxRe);
      const standalonePriceRe = /\b(\d+(?:[.,]\d+)?)\s*(trieu|tr|cu)\s*(ruoi|\d)?\b/i;
      const standaloneMatch = !approxMatch ? norm.match(standalonePriceRe) : null;
      const hit = approxMatch && (approxMatch[2] || approxMatch[4]) ? approxMatch : standaloneMatch;

      if (hit) {
        const isUtilityPriceQuestion =
          norm.includes('dien') || norm.includes('nuoc') || norm.includes('kwh') || norm.includes('khoi') || norm.includes('rac');
        if (!isUtilityPriceQuestion) {
          const val = normalizePriceNumber(hit[1], hit[2], hit[3] || hit[4]);
          if (val !== null && val >= 500000 && val <= 50000000) {
            const margin = val <= 2000000 ? 400000 : 500000;
            criteria.approxPrice = val;
            criteria.minPrice = Math.max(0, val - margin);
            criteria.maxPrice = val + margin;
          }
        }
      }
    }
  }

  if (
    (norm.includes('gia re') || norm.includes('sinh vien') || norm.includes('gia mem')) &&
    criteria.minPrice === null &&
    criteria.maxPrice === null &&
    criteria.sortBy !== 'price_asc' &&
    !norm.includes('nha nguyen can')
  ) {
    criteria.maxPrice = 2500000;
  }

  // 1B. Phân tích Diện tích ("trên 20m2", "từ 25 mét vuông", "dưới 20m2")
  const underAreaMatch = norm.match(/(?:duoi|<=|<|nho hon)\s*(\d{2,3})\s*(?:m2|m²|met vuong)/i);
  if (underAreaMatch) {
    const areaVal = Number(underAreaMatch[1]);
    if (areaVal >= 10 && areaVal <= 200) criteria.maxArea = areaVal;
  } else {
    const areaMatch = norm.match(/(?:tren|tu|>=|rong|rong hon|dien tich|toi thieu)?\s*(\d{2,3})\s*(?:m2|m²|met vuong)/i);
    if (areaMatch) {
      const areaVal = Number(areaMatch[1]);
      if (areaVal >= 10 && areaVal <= 200) criteria.minArea = areaVal;
    }
  }

  // 2. Phân tích Quận / Khu vực & Địa danh / Trường ĐH tại Đà Nẵng (không phụ thuộc dấu tiếng Việt)
  if (
    norm.includes('lien chieu') || norm.includes('hoa khanh') || norm.includes('bach khoa') ||
    norm.includes('su pham') || norm.includes('nguyen luong bang') || norm.includes('ton duc thang') ||
    norm.includes('au co') || norm.includes('kinh te ke hoach')
  ) {
    criteria.district = 'Liên Chiểu';
  } else if (
    norm.includes('hai chau') || norm.includes('duy tan') || norm.includes('kien truc') ||
    norm.includes('dong a') || norm.includes('cho con') || norm.includes('san bay') ||
    norm.includes('benh vien c') || norm.includes('benh vien da khoa') || norm.includes('cau song han') ||
    norm.includes('bach dang') || norm.includes('nguyen van linh') || norm.includes('le duan') ||
    norm.includes('hai phong')
  ) {
    criteria.district = 'Hải Châu';
  } else if (
    norm.includes('thanh khe') || norm.includes('nguyen tat thanh') || norm.includes('dien bien phu') ||
    norm.includes('ha huy tap') || norm.includes('truong chinh') || norm.includes('the duc the thao')
  ) {
    criteria.district = 'Thanh Khê';
  } else if (
    norm.includes('son tra') || norm.includes('cau rong') || norm.includes('my khe') ||
    norm.includes('phuoc my') || norm.includes('an hai') || norm.includes('pham van dong') ||
    norm.includes('vo nguyen giap') || norm.includes('ngo quyen')
  ) {
    criteria.district = 'Sơn Trà';
  } else if (
    norm.includes('ngu hanh son') || norm.includes('kinh te') || norm.includes('ngoai ngu') ||
    norm.includes('fpt') || norm.includes('viet han') || norm.includes('vku') ||
    norm.includes('my an') || norm.includes('an thuong') || norm.includes('le van hien') ||
    norm.includes('tran dai nghia')
  ) {
    criteria.district = 'Ngũ Hành Sơn';
  } else if (
    norm.includes('cam le') || norm.includes('hoa xuan') || norm.includes('khue trung') ||
    norm.includes('hoa tho') || norm.includes('cach mang thang 8')
  ) {
    criteria.district = 'Cẩm Lệ';
  }

  // 2B. Trích xuất tên đường / kiệt cụ thể (VD: "đường Lê Trung Đình", "đường Ngô Quyền")
  const streetMatch = text.match(
    /(?:đường|duong|phố|pho|kiệt|kiet|hẻm|hem)\s+([a-zà-ỹ0-9\s]{2,36}?)(?=\s+(?:ở|o|quận|quan|giá|gia|dưới|duoi|trên|tren|tầm|tam|khoảng|khoang|từ|tu|có|co|không|khong|rộng|rong|phòng|phong|nhà|nha|đà nẵng|da nang)\b|[,.?!]|$)/i
  );
  if (streetMatch && streetMatch[1]) {
    let cleanedStreet = streetMatch[1].trim();
    // Bỏ tên quận nếu dính cuối tên đường (VD: "ngô quyền sơn trà" -> "ngô quyền")
    cleanedStreet = cleanedStreet
      .replace(/\s+(liên chiểu|lien chieu|hải châu|hai chau|thanh khê|thanh khe|sơn trà|son tra|ngũ hành sơn|ngu hanh son|cẩm lệ|cam le)$/i, '')
      .trim();
    if (cleanedStreet.length >= 2 && !['nao', 'nào', 'gi', 'gì', 'dau', 'đâu'].includes(cleanedStreet)) {
      criteria.locationKeyword = cleanedStreet;
    }
  }

  // 3. Phân tích 14 nhóm Tiện ích
  const isAskingUtilityCost =
    norm.includes('tien dien') ||
    norm.includes('gia dien') ||
    norm.includes('tien nuoc') ||
    norm.includes('gia nuoc') ||
    norm.includes('phi wifi') ||
    norm.includes('tien mang') ||
    norm.includes('phi internet') ||
    norm.includes('phi dich vu') ||
    norm.includes('phi gui xe') ||
    norm.includes('bao nhieu') ||
    norm.includes('tinh sao');

  for (const [label, keywords] of Object.entries(AMENITY_SYNONYMS)) {
    // Tránh nhầm câu hỏi "phí wifi bao nhiêu?" hoặc "phí gửi xe không?" sang lọc tiện ích
    if ((label === 'Wifi' || label === 'Chỗ để xe') && isAskingUtilityCost && !norm.includes('phong co')) {
      continue;
    }
    if (keywords.some((kw) => norm.includes(kw))) {
      criteria.amenities.push(label);
    }
  }

  // 4. Phân tích Loại phòng (đủ 4 loại chuẩn hệ thống: private, studio, house, shared)
  if (norm.includes('nha nguyen can') || norm.includes('nguyen can')) {
    criteria.roomType = 'house';
  } else if (norm.includes('can ho') || norm.includes('studio')) {
    criteria.roomType = 'studio';
  } else if (norm.includes('o ghep') || norm.includes('phong doi')) {
    criteria.roomType = 'shared';
  } else if (norm.includes('phong don')) {
    criteria.roomType = 'private';
  }

  // 5. Phân tích FAQs (chỉ kích hoạt khi rõ ràng là câu hỏi hướng dẫn/chi phí, không cướp câu tìm phòng)
  const hasExplicitSearchConstraint =
    criteria.district !== null ||
    criteria.locationKeyword !== null ||
    criteria.minPrice !== null ||
    criteria.maxPrice !== null ||
    criteria.minArea !== null ||
    criteria.maxArea !== null ||
    criteria.roomType !== null ||
    criteria.sortBy !== null ||
    criteria.amenities.length > 0;

  if (
    !hasExplicitSearchConstraint &&
    (norm.includes('lien he') || norm.includes('goi chu') || norm.includes('so dien thoai') || norm.includes('sdt') || norm.includes('dat lich') || norm.includes('hen xem phong') || norm.includes('gui yeu cau xem'))
  ) {
    criteria.isGeneralFaq = true;
    criteria.faqType = 'contact_booking';
  } else if (
    !hasExplicitSearchConstraint &&
    (isAskingUtilityCost || norm.includes('dien nuoc') || norm.includes('tien rac') || norm.includes('chi phi sinh hoat') || norm.includes('kwh'))
  ) {
    criteria.isGeneralFaq = true;
    criteria.faqType = 'utilities';
  } else if (
    !hasExplicitSearchConstraint &&
    (norm.includes('tien coc') || norm.includes('dat coc') || norm.includes('hop dong') || norm.includes('thu tuc thue') || norm.includes('tam tru'))
  ) {
    criteria.isGeneralFaq = true;
    criteria.faqType = 'deposit_contract';
  } else if (
    !hasExplicitSearchConstraint &&
    (norm.includes('dang tin') || norm.includes('dang bai') || norm.includes('dang phong') || norm.includes('duyet bai') || norm.includes('chu tro moi'))
  ) {
    criteria.isGeneralFaq = true;
    criteria.faqType = 'create_listing';
  } else if (
    !hasExplicitSearchConstraint &&
    (norm === 'hi' || norm === 'hello' || norm === 'alo' || norm === 'hey' || norm.includes('xin chao') || norm.includes('chao ban') || norm.includes('chao tro ly') || norm.includes('chao shop') || norm.includes('chao ad'))
  ) {
    criteria.isGeneralFaq = true;
    criteria.faqType = 'greeting';
  } else if (
    !hasExplicitSearchConstraint &&
    (norm.includes('cam on') || norm.includes('thanks') || norm.includes('thank you') || norm.includes('tam biet') || norm === 'bye' || norm === 'bye bye')
  ) {
    criteria.isGeneralFaq = true;
    criteria.faqType = 'thanks_bye';
  }

  return criteria;
}

function hasExplicitRoomSearchSignal(rawText, criteria) {
  const norm = stripAccents(rawText || '');
  if (
    criteria.district !== null ||
    criteria.locationKeyword !== null ||
    criteria.minPrice !== null ||
    criteria.maxPrice !== null ||
    criteria.minArea !== null ||
    criteria.maxArea !== null ||
    criteria.roomType !== null ||
    criteria.sortBy !== null ||
    criteria.amenities.length > 0 ||
    criteria.isSimilarRequest ||
    criteria.isResetFilter
  ) {
    return true;
  }

  const roomKeywords = [
    'phong tro',
    'tim phong',
    'tim tro',
    'can ho',
    'studio',
    'nha nguyen can',
    'phong trong',
    'con trong',
    'goi y phong',
    'danh sach phong',
    'xem phong',
    'thue phong',
    'thue tro',
    'o ghep',
  ];
  return roomKeywords.some((kw) => norm.includes(kw));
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
      approxPrice: null,
      minArea: current.minArea,
      maxArea: current.maxArea,
      roomType: current.roomType || null,
      amenities: current.amenities,
    };
  }

  const hasNewConstraint =
    current.district !== null ||
    current.locationKeyword !== null ||
    current.minPrice !== null ||
    current.maxPrice !== null ||
    current.minArea !== null ||
    current.maxArea !== null ||
    current.roomType !== null ||
    current.sortBy !== null ||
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

  // Nếu người dùng chủ động đổi quận mới, không giữ tên đường của quận cũ
  const changedDistrict = Boolean(current.district && safePrev.district && current.district !== safePrev.district);
  const nextLocationKeyword =
    current.locationKeyword !== null
      ? current.locationKeyword
      : changedDistrict
        ? null
        : (safePrev.locationKeyword || null);

  return {
    ...current,
    district: current.district || safePrev.district || null,
    locationKeyword: nextLocationKeyword,
    minPrice: current.minPrice !== null ? current.minPrice : (current.maxPrice !== null ? null : (safePrev.minPrice ?? null)),
    maxPrice: current.maxPrice !== null ? current.maxPrice : (current.minPrice !== null ? null : (safePrev.maxPrice ?? null)),
    approxPrice:
      current.approxPrice !== null
        ? current.approxPrice
        : current.minPrice !== null || current.maxPrice !== null
          ? null
          : (safePrev.approxPrice ?? null),
    minArea: current.minArea !== null ? current.minArea : (current.maxArea !== null ? null : (safePrev.minArea ?? null)),
    maxArea: current.maxArea !== null ? current.maxArea : (current.minArea !== null ? null : (safePrev.maxArea ?? null)),
    roomType: current.roomType || safePrev.roomType || null,
    sortBy: current.sortBy || safePrev.sortBy || null,
    amenities: mergedAmenities,
  };
}

function buildContextPayload(criteria) {
  const ctx = {};
  if (criteria.district) ctx.district = criteria.district;
  if (criteria.locationKeyword) ctx.locationKeyword = criteria.locationKeyword;
  if (criteria.minPrice !== null) ctx.minPrice = criteria.minPrice;
  if (criteria.maxPrice !== null) ctx.maxPrice = criteria.maxPrice;
  if (criteria.approxPrice !== null) ctx.approxPrice = criteria.approxPrice;
  if (criteria.minArea !== null) ctx.minArea = criteria.minArea;
  if (criteria.maxArea !== null) ctx.maxArea = criteria.maxArea;
  if (criteria.roomType) ctx.roomType = criteria.roomType;
  if (criteria.sortBy) ctx.sortBy = criteria.sortBy;
  if (Array.isArray(criteria.amenities) && criteria.amenities.length > 0) ctx.amenities = criteria.amenities;
  return ctx;
}

function buildListingFilterUrl(criteria) {
  const params = new URLSearchParams();
  if (criteria.district) params.set('district', criteria.district);
  if (criteria.locationKeyword) params.set('q', criteria.locationKeyword);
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
  if (criteria.sortBy === 'price_asc') params.set('sort', 'price_asc');
  else if (criteria.sortBy === 'price_desc') params.set('sort', 'price_desc');
  else if (criteria.sortBy === 'newest') params.set('sort', 'new');

  const qs = params.toString();
  return qs ? `/rooms?${qs}` : '/rooms';
}

function sortRoomsByCriteria(rooms, sortBy) {
  if (!sortBy) return rooms;
  const copy = [...rooms];
  if (sortBy === 'price_asc') {
    copy.sort((a, b) => Number(a.price || 0) - Number(b.price || 0));
  } else if (sortBy === 'price_desc') {
    copy.sort((a, b) => Number(b.price || 0) - Number(a.price || 0));
  } else if (sortBy === 'area_desc') {
    copy.sort((a, b) => Number(b.area || 0) - Number(a.area || 0));
  } else if (sortBy === 'newest') {
    copy.sort((a, b) => String(b.posted_date || '').localeCompare(String(a.posted_date || '')));
  }
  return copy;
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
  if (criteria.maxArea !== null) {
    filtered = filtered.filter((r) => Number(r.area || 0) <= criteria.maxArea);
  }
  if (criteria.roomType) {
    const allowed = ROOM_TYPE_ALIAS_MAP[criteria.roomType] || [criteria.roomType.toLowerCase()];
    filtered = filtered.filter((r) => {
      const rtNorm = stripAccents(r.room_type || '');
      return allowed.some((alias) => rtNorm === stripAccents(alias));
    });
  }
  if (criteria.district) {
    const dNorm = stripAccents(criteria.district);
    filtered = filtered.filter(
      (r) =>
        stripAccents(r.house_district || '').includes(dNorm) ||
        stripAccents(r.house_address || '').includes(dNorm) ||
        stripAccents(r.house_name || '').includes(dNorm)
    );
  }
  if (criteria.locationKeyword) {
    const locNorm = stripAccents(criteria.locationKeyword);
    filtered = filtered.filter((r) => {
      const haystack = stripAccents(`${r.house_address || ''} ${r.house_name || ''} ${r.title || ''} ${r.description || ''}`);
      return haystack.includes(locNorm);
    });
  }
  if (criteria.amenities && criteria.amenities.length > 0) {
    filtered = filtered.filter((r) => {
      const fullNorm = stripAccents(`${r.amenities || ''} ${r.description || ''} ${r.title || ''}`);
      return criteria.amenities.every((a) => {
        const synonyms = AMENITY_SYNONYMS[a] || [stripAccents(a)];
        return synonyms.some((syn) => fullNorm.includes(syn));
      });
    });
  }

  return sortRoomsByCriteria(filtered, criteria.sortBy);
}

function describeActiveCriteria(criteria) {
  const parts = [];
  if (criteria.district) parts.push(`khu vực **${criteria.district}**`);
  if (criteria.locationKeyword) parts.push(`đường/khu vực **${criteria.locationKeyword}**`);
  if (criteria.roomType) parts.push(`loại **${ROOM_TYPE_LABELS[criteria.roomType] || criteria.roomType}**`);

  if (criteria.approxPrice !== null && criteria.minPrice !== null && criteria.maxPrice !== null) {
    parts.push(`giá khoảng **${formatMillion(criteria.approxPrice)}** (${formatMillion(criteria.minPrice)} – ${formatMillion(criteria.maxPrice)})`);
  } else if (criteria.minPrice !== null && criteria.maxPrice !== null) {
    parts.push(`giá **${formatMillion(criteria.minPrice)} – ${formatMillion(criteria.maxPrice)}**`);
  } else if (criteria.minPrice !== null) {
    parts.push(`giá **≥ ${formatMillion(criteria.minPrice)}**`);
  } else if (criteria.maxPrice !== null) {
    parts.push(`giá **≤ ${formatMillion(criteria.maxPrice)}**`);
  }

  if (criteria.minArea !== null) parts.push(`diện tích **≥ ${criteria.minArea}m²**`);
  if (criteria.maxArea !== null) parts.push(`diện tích **≤ ${criteria.maxArea}m²**`);
  if (criteria.amenities && criteria.amenities.length > 0) parts.push(`tiện ích **${criteria.amenities.join(', ')}**`);

  if (criteria.sortBy === 'price_asc') parts.push('sắp xếp **giá rẻ nhất trước**');
  else if (criteria.sortBy === 'price_desc') parts.push('sắp xếp **giá cao nhất trước**');
  else if (criteria.sortBy === 'area_desc') parts.push('sắp xếp **diện tích rộng nhất trước**');
  else if (criteria.sortBy === 'newest') parts.push('sắp xếp **mới đăng nhất**');

  return parts.join(', ');
}

function formatSuggestedRoom(rm) {
  return {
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
  };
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
      posted_date: p.postedDate || p.createdAt || '',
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
      mergedCriteria.locationKeyword !== null ||
      mergedCriteria.minPrice !== null ||
      mergedCriteria.maxPrice !== null ||
      mergedCriteria.minArea !== null ||
      mergedCriteria.maxArea !== null ||
      mergedCriteria.roomType !== null ||
      mergedCriteria.sortBy !== null ||
      mergedCriteria.amenities.length > 0;
    const hasRoomSignal = hasExplicitRoomSearchSignal(trimmedMsg, rawCriteria);

    // Nếu người dùng chỉ nhắn lệnh đặt lại bộ lọc ("tìm mới", "xóa lọc", "bỏ lọc", "đặt lại bộ lọc")
    // mà chưa nhập tiêu chí mới -> xóa ngữ cảnh cũ và mời nhập điều kiện mới, KHÔNG trả danh sách phòng
    if (rawCriteria.isResetFilter && !hasSearchCriteria) {
      return res.status(200).json({
        reply:
          'Đã đặt lại bộ lọc tìm kiếm! Bạn muốn tìm phòng ở khu vực nào, tầm giá hay tiện ích gì?)',
        suggestedRooms: [],
        totalMatched: 0,
        context: {},
        intent: 'reset_filter',
        quickReplies: ['Phòng dưới 2.5 triệu', 'Phòng nào rẻ nhất?', 'Phòng ở Ngũ Hành Sơn', 'Phòng có gác lửng & điều hòa'],
      });
    }

    // ================= BƯỚC 3: GỌI MÔ HÌNH NLP TỰ HUẤN LUYỆN v2.0 (WORD+CHAR TF-IDF LINEARSVC) =================
    const localAi = await analyzeChatWithLocalAI({
      message: trimmedMsg,
      rooms: allRooms,
      topK: 5,
    });

    if (localAi && localAi.intent && localAi.confidence >= 0.45) {
      const intent = localAi.intent;

      if (intent === 'out_of_scope' && !hasRoomSignal && !rawCriteria.isGeneralFaq) {
        return res.status(200).json({
          reply: OUT_OF_SCOPE_REPLY,
          suggestedRooms: [],
          isLocalAi: true,
          isOutOfScope: true,
          intent,
          confidence: localAi.confidence,
          quickReplies: OUT_OF_SCOPE_QUICK_REPLIES,
        });
      }

      if (intent === 'greeting' && !hasRoomSignal) {
        return res.status(200).json({
          reply: `Chào bạn! Tôi là **Trợ lý Tìm Phòng Trọ**.\n\nTôi có thể giúp bạn:\n• Tìm phòng theo khoảng giá (VD: *"Phòng tầm 2tr5"*, *"Phòng dưới 2 triệu"*)\n• Lọc theo quận/đường Đà Nẵng (VD: *"Phòng đường Lê Trung Đình"*, *"Gần ĐH Bách Khoa"*)\n• Tìm theo tiện ích & sắp xếp (VD: *"Phòng nào rẻ nhất?"*, *"Có điều hòa, gác lửng"*)\n• Giải đáp đặt cọc, điện nước, cách đặt lịch xem phòng.\n\nBạn đang cần tìm phòng ở khu vực nào?`,
          suggestedRooms: [],
          isLocalAi: true,
          intent,
          confidence: localAi.confidence,
          quickReplies: ['Phòng dưới 2.5 triệu', 'Phòng nào rẻ nhất?', 'Phòng có gác lửng & điều hòa', 'Cách đặt lịch xem phòng'],
        });
      }

      if (intent === 'ask_contact_booking' && !hasRoomSignal) {
        return res.status(200).json({
          reply: `Để liên hệ chủ trọ hoặc hẹn xem phòng:\n\n1. **Gọi điện / Nhắn Zalo**: Mở trang chi tiết phòng và bấm nút **"Gọi điện"** hoặc **"Nhắn Zalo"** ở khung thông tin chủ trọ.\n2. **Đặt lịch xem phòng**: Điền họ tên, SĐT và ngày giờ dự kiến vào form **"Đặt lịch xem phòng"** ở trang chi tiết phòng — chủ trọ sẽ nhận thông báo ngay lập tức.`,
          suggestedRooms: [],
          isLocalAi: true,
          intent,
          confidence: localAi.confidence,
          quickReplies: ['Tìm phòng dưới 2.5 triệu', 'Đặt cọc bao nhiêu?', 'Giá điện nước tính sao?'],
        });
      }

      if (intent === 'ask_deposit_contract' && !hasRoomSignal) {
        return res.status(200).json({
          reply: `**Lưu ý về đặt cọc & hợp đồng phòng trọ:**\n\n• Thông thường tiền cọc tại Đà Nẵng là **1 tháng tiền phòng**, hợp đồng từ **6 – 12 tháng**.\n• **Tuyệt đối không chuyển khoản đặt cọc trước** khi chưa đến xem phòng trực tiếp và xác minh chủ trọ.\n• Kiểm tra kỹ điều khoản hoàn cọc, giá điện nước và biên bản bàn giao nội thất trước khi ký.`,
          suggestedRooms: [],
          isLocalAi: true,
          intent,
          confidence: localAi.confidence,
          quickReplies: ['Giá điện nước tính sao?', 'Cách liên hệ chủ trọ', 'Phòng nào rẻ nhất?'],
        });
      }

      if (intent === 'ask_utilities' && !hasRoomSignal) {
        return res.status(200).json({
          reply: `**Mặt bằng chi phí điện, nước & dịch vụ tại Đà Nẵng:**\n\n• **Điện**: khoảng 3.500đ – 4.000đ/kWh (hoặc theo giá nhà nước tùy chủ trọ).\n• **Nước**: khoảng 10.000đ – 15.000đ/m³ (hoặc khoán 50.000đ – 100.000đ/người).\n• **WiFi & Rác**: thường từ 100.000đ – 150.000đ/phòng/tháng.\n\nBạn nên hỏi rõ chủ trọ khi đi xem phòng để ghi rõ vào hợp đồng nhé!`,
          suggestedRooms: [],
          isLocalAi: true,
          intent,
          confidence: localAi.confidence,
          quickReplies: ['Đặt cọc bao nhiêu?', 'Tìm phòng dưới 2.5 triệu', 'Phòng có điều hòa'],
        });
      }

      if (intent === 'ask_create_post' && !hasRoomSignal) {
        return res.status(200).json({
          reply: `**Cách đăng tin cho thuê phòng trọ:**\n\n1. Đăng nhập tài khoản **Chủ trọ** hoặc **Người đăng bài**.\n2. Bấm nút **"Đăng tin"** trên thanh điều hướng.\n3. Điền đầy đủ thông tin phòng, chọn vị trí bản đồ và tải ảnh thật lên.\n4. Hệ thống kiểm duyệt tự động sẽ kiểm tra thông tin — tin hợp lệ sẽ xuất bản ngay, tin có dấu hiệu bất thường sẽ chuyển Quản trị viên xác minh.`,
          suggestedRooms: [],
          isLocalAi: true,
          intent,
          confidence: localAi.confidence,
          quickReplies: ['Tìm phòng trọ Đà Nẵng', 'Cách liên hệ chủ trọ'],
        });
      }

      if (intent === 'ask_thanks_bye' && !hasRoomSignal) {
        return res.status(200).json({
          reply: `Cảm ơn bạn đã sử dụng **Trợ lý Tìm Phòng Trọ AI**! Chúc bạn sớm tìm được căn phòng ưng ý tại Đà Nẵng. Khi nào cần hỗ trợ cứ nhắn cho tôi nhé!`,
          suggestedRooms: [],
          isLocalAi: true,
          intent,
          confidence: localAi.confidence,
          quickReplies: ['Phòng dưới 2.5 triệu', 'Phòng nào rẻ nhất?'],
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

      if (intent === 'search_room' || hasRoomSignal) {
        const excludeId = mergedCriteria.isSimilarRequest && currentRoom ? currentRoom.id : null;
        const allFilteredByCriteria = applyCriteriaFilter(allRooms, mergedCriteria, excludeId);

        let matchedRooms = [];
        if (mergedCriteria.sortBy) {
          // Khi người dùng yêu cầu sắp xếp (rẻ nhất / rộng nhất / mới nhất), giữ đúng thứ tự sắp xếp
          matchedRooms = allFilteredByCriteria;
        } else {
          let semanticRooms = Array.isArray(localAi.rankedRoomIds)
            ? localAi.rankedRoomIds
              .map((id) => allRooms.find((r) => Number(r.id) === Number(id)))
              .filter(Boolean)
            : [];
          semanticRooms = applyCriteriaFilter(semanticRooms, mergedCriteria, excludeId);

          if (hasSearchCriteria) {
            // Chỉ bổ sung thêm phòng khớp từ DB khi người dùng có tiêu chí lọc cứng rõ ràng
            const existingIds = new Set(semanticRooms.map((r) => r.id));
            for (const rm of allFilteredByCriteria) {
              if (!existingIds.has(rm.id)) {
                semanticRooms.push(rm);
                existingIds.add(rm.id);
              }
            }
            matchedRooms = semanticRooms;
          } else {
            // Tìm bằng từ khóa tự do (không có bộ lọc cứng): chỉ trả kết quả thực sự khớp ngữ nghĩa TF-IDF
            matchedRooms = semanticRooms.length > 0 ? semanticRooms : allFilteredByCriteria;
          }
        }

        if (matchedRooms.length > 0) {
          const totalMatched = hasSearchCriteria ? allFilteredByCriteria.length : matchedRooms.length;
          const suggestedRooms = matchedRooms.slice(0, 5).map(formatSuggestedRoom);
          const filterIntro = criteriaSummary ? ` theo tiêu chí ${criteriaSummary}` : '';

          return res.status(200).json({
            reply: `Tìm thấy **${totalMatched} phòng trọ phù hợp**${filterIntro} (hiển thị ${suggestedRooms.length} phòng nổi bật nhất):`,
            suggestedRooms,
            totalMatched,
            viewAllUrl: hasSearchCriteria ? viewAllUrl : '/rooms',
            context: nextContext,
            isLocalAi: true,
            intent: 'search_room',
            confidence: localAi.confidence,
            quickReplies: ['Thêm điều hòa', 'Diện tích trên 20m²', 'Phòng nào rẻ nhất?', 'Tìm mới'],
          });
        }
      }
    }

    // ================= BƯỚC 4: FALLBACK AN TOÀN (RULE-BASED + CHẶN NGOÀI PHẠM VI) =================
    const criteria = mergedCriteria;
    const normMsg = stripAccents(trimmedMsg);

    // Fallback: Hỏi về phòng hiện tại
    if (
      currentRoom &&
      (normMsg.includes('phong nay') || normMsg.includes('o day') || normMsg.includes('chu tro nay') || normMsg.includes('gia nay') || normMsg.includes('can nay'))
    ) {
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
        reply: `Chào bạn! Tôi là **Trợ lý Tìm Phòng Trọ**.\n\nTôi có thể giúp bạn:\n• Tìm phòng trọ theo khoảng giá (VD: *"Phòng tầm 2tr5"*, *"Phòng dưới 2 triệu"*)\n• Lọc theo khu vực quận huyện, tên đường Đà Nẵng\n• Tìm theo tiện ích & sắp xếp (*"Phòng nào rẻ nhất?"*, *"Có điều hòa, gác lửng"*)\n• Hướng dẫn liên hệ chủ trọ và đặt lịch xem phòng.\n\nBạn đang muốn tìm phòng ở khu vực nào và tầm giá bao nhiêu?`,
        suggestedRooms: [],
        quickReplies: ['Phòng dưới 2.5 triệu', 'Phòng nào rẻ nhất?', 'Phòng có gác lửng & điều hòa', 'Cách liên hệ chủ trọ'],
      });
    }

    if (criteria.isGeneralFaq && criteria.faqType === 'contact_booking') {
      return res.status(200).json({
        reply: `Để liên hệ chủ trọ hoặc hẹn xem phòng, bạn có thể:\n\n1. **Xem số điện thoại**: Mở trang chi tiết phòng trọ bất kỳ và bấm vào nút **"Gọi điện"** hoặc **"Zalo"** ở khung thông tin chủ trọ bên phải.\n2. **Gửi form đặt lịch**: Điền họ tên, số điện thoại và ngày dự kiến vào form **"Đặt lịch xem phòng"** ở trang chi tiết phòng để chủ trọ chủ động liên hệ lại cho bạn.`,
        suggestedRooms: [],
        quickReplies: ['Tìm phòng trọ giá rẻ', 'Phòng ở Liên Chiểu', 'Phòng ở Hải Châu'],
      });
    }

    if (criteria.isGeneralFaq && criteria.faqType === 'utilities') {
      return res.status(200).json({
        reply: `Chi phí điện, nước và dịch vụ (Wifi, rác) sẽ được ghi rõ trong từng tin đăng và thỏa thuận trực tiếp với chủ trọ khi ký hợp đồng. Mức phổ biến tại Đà Nẵng thường khoảng 3.500đ/kWh điện và 15.000đ/m³ (hoặc tính theo đầu người) đối với nước.`,
        suggestedRooms: [],
        quickReplies: ['Tìm phòng dưới 2.5 triệu', 'Đặt cọc bao nhiêu?', 'Cách liên hệ chủ trọ'],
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
        reply: `Để đăng tin cho thuê phòng trọ:\n\n1. Đăng nhập hoặc đăng ký tài khoản **Chủ trọ / Người đăng bài**.\n2. Nhấn nút **"Đăng tin"** trên thanh điều hướng.\n3. Nhập tiêu đề, giá thuê, diện tích, địa chỉ, tiện ích và tải ảnh phòng lên để hệ thống duyệt hiển thị.`,
        suggestedRooms: [],
        quickReplies: ['Tìm phòng trọ giá rẻ', 'Cách liên hệ chủ trọ'],
      });
    }

    if (criteria.isGeneralFaq && criteria.faqType === 'thanks_bye') {
      return res.status(200).json({
        reply: `Cảm ơn bạn đã sử dụng **Trợ lý Tìm Phòng Trọ**! Khi nào cần tìm phòng hoặc tra cứu thông tin thuê trọ cứ nhắn cho tôi nhé!`,
        suggestedRooms: [],
        quickReplies: ['Phòng dưới 2.5 triệu', 'Phòng nào rẻ nhất?'],
      });
    }

    // Chặn lỗi trả phòng ngẫu nhiên khi câu hỏi ngoài phạm vi & không hề có tín hiệu tìm phòng
    if (!hasRoomSignal && !hasSearchCriteria) {
      return res.status(200).json({
        reply: OUT_OF_SCOPE_REPLY,
        suggestedRooms: [],
        isOutOfScope: true,
        quickReplies: OUT_OF_SCOPE_QUICK_REPLIES,
      });
    }

    // Fallback: Lọc từ danh sách allRooms (hỗ trợ ngữ cảnh nhiều lượt + diện tích + tên đường + sắp xếp)
    const excludeId = criteria.isSimilarRequest && currentRoom ? currentRoom.id : null;
    const filtered = applyCriteriaFilter(allRooms, criteria, excludeId);
    const totalMatched = filtered.length;
    const fallbackRooms = filtered.slice(0, 5).map(formatSuggestedRoom);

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
          ? ['Thêm điều hòa', 'Diện tích trên 20m²', 'Phòng nào rẻ nhất?', 'Tìm mới']
          : ['Tìm mới', 'Phòng dưới 2.5 triệu', 'Phòng nào rẻ nhất?', 'Phòng gần ĐH Bách Khoa'],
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
  hasExplicitRoomSearchSignal,
  stripAccents,
};
