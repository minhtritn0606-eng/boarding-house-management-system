const DA_NANG_DISTRICT_PATTERNS = [
  {
    name: 'Hải Châu',
    keywords: [
      'hai chau',
      'thach thang',
      'hai chau 1',
      'hai chau 2',
      'phuoc ninh',
      'hoa thuan',
      'nam duong',
      'binh hien',
      'binh thuan',
      'thuan phuoc',
      'thanh binh',
      'hoa cuong',
      'bach dang',
      'nguyen van linh',
      'le duan',
      'tran phu',
      '2 thang 9',
    ],
  },
  {
    name: 'Thanh Khê',
    keywords: [
      'thanh khe',
      'vinh trung',
      'tan chinh',
      'thac gian',
      'chinh gian',
      'tam thuan',
      'xuan ha',
      'an khe',
      'hoa khe',
      'thanh loc dan',
      'dien bien phu',
      'ha huy tap',
      'nguyen tat thanh',
    ],
  },
  {
    name: 'Sơn Trà',
    keywords: [
      'son tra',
      'an hai',
      'phuoc my',
      'man thai',
      'tho quang',
      'nai hien dong',
      'pham van dong',
      'ngo quyen',
      'vo nguyen giap',
      'tran hung dao',
    ],
  },
  {
    name: 'Ngũ Hành Sơn',
    keywords: [
      'ngu hanh son',
      'my an',
      'khue my',
      'hoa hai',
      'hoa quy',
      'tran dai nghia',
      'le van hien',
      'ngu hanh',
      'fpt',
    ],
  },
  {
    name: 'Cẩm Lệ',
    keywords: [
      'cam le',
      'khue trung',
      'hoa tho',
      'hoa phat',
      'hoa an',
      'hoa xuan',
      'cach mang thang 8',
      'cmt8',
    ],
  },
  {
    name: 'Hòa Vang',
    keywords: [
      'hoa vang',
      'hoa tien',
      'hoa phong',
      'hoa nhon',
      'hoa chau',
      'hoa phuoc',
      'hoa khuong',
      'hoa lien',
      'hoa son',
      'hoa ninh',
      'hoa bac',
      'hoa phu',
    ],
  },
  {
    name: 'Liên Chiểu',
    keywords: [
      'lien chieu',
      'hoa khanh',
      'hoa minh',
      'hoa hiep',
      'nguyen luong bang',
      'ton duc thang',
      'au co',
      'ngo si lien',
      'pham nhu xuong',
    ],
  },
];

function normalizeVietnamese(raw) {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase();
}

/**
 * Tự động nhận diện Quận/Huyện TP. Đà Nẵng từ chuỗi địa chỉ nhập vào.
 * Trả về tên quận chuẩn có dấu, hoặc fallback nếu địa chỉ không nêu rõ khu vực.
 */
function extractDaNangDistrict(address, fallback = 'Liên Chiểu') {
  const normalized = normalizeVietnamese(address);
  if (!normalized.trim()) {
    return fallback;
  }

  for (const item of DA_NANG_DISTRICT_PATTERNS) {
    if (item.keywords.some((kw) => normalized.includes(kw))) {
      return item.name;
    }
  }

  return fallback;
}

module.exports = {
  extractDaNangDistrict,
  normalizeVietnamese,
};
