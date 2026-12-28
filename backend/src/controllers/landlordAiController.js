const { listBills } = require('../models/billModel');
const { listPublishedRooms } = require('../models/roomModel');
const { listTenants } = require('../models/tenantModel');
const { listAppointments } = require('../models/appointmentModel');

function removeAccents(str = '') {
  return String(str)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[?!.,;:"'()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatVND(num) {
  return `${Math.round(Number(num) || 0).toLocaleString('vi-VN')} đ`;
}

function toDateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function formatDisplayDate(dateStr) {
  if (!dateStr) return '—';
  const clean = String(dateStr).split('T')[0];
  const parts = clean.split('-');
  if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`;
  return clean;
}

function parseDateOnly(dateStr) {
  if (!dateStr) return null;
  const clean = String(dateStr).trim().split('T')[0];
  if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(clean)) {
    const [y, m, d] = clean.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(clean)) {
    const [d, m, y] = clean.split('/').map(Number);
    return new Date(y, m - 1, d);
  }
  const d = new Date(dateStr);
  return isNaN(d.getTime()) ? null : new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function normalizeRoomNum(r) {
  return String(r || '').replace(/[^\d]/g, '');
}

function hasAny(text, keywords) {
  return keywords.some((kw) => text.includes(kw));
}

function extractTimeContext(normText, prevContext = {}) {
  const now = new Date();
  const curMonth = now.getMonth() + 1;
  const curYear = now.getFullYear();

  let year = curYear;
  let explicitTime = false;
  const yearMatch = normText.match(/nam\s*(20\d{2})/);
  if (yearMatch) {
    year = Number(yearMatch[1]);
    explicitTime = true;
  } else if (hasAny(normText, ['nam ngoai', 'nam truoc'])) {
    year = curYear - 1;
    explicitTime = true;
  }

  let month = curMonth;
  let isWholeYear = false;

  const monthMatch = normText.match(/(?:thang|t)\s*(1[0-2]|0?[1-9])(?!\d)/);
  if (monthMatch) {
    month = Number(monthMatch[1]);
    explicitTime = true;
  } else if (hasAny(normText, ['thang truoc', 'thang vua roi'])) {
    explicitTime = true;
    if (curMonth === 1) {
      month = 12;
      year = curYear - 1;
    } else {
      month = curMonth - 1;
    }
  } else if (hasAny(normText, ['thang sau', 'thang toi'])) {
    explicitTime = true;
    if (curMonth === 12) {
      month = 1;
      year = curYear + 1;
    } else {
      month = curMonth + 1;
    }
  } else if (normText.includes('thang nay')) {
    explicitTime = true;
    month = curMonth;
  } else if (normText.includes('ca nam') || (normText.includes('nam nay') && !normText.includes('thang'))) {
    explicitTime = true;
    isWholeYear = true;
  } else if (
    !explicitTime &&
    prevContext?.lastMonth &&
    hasAny(normText, ['con lai', 'chi tiet', 'cu the', 'the con', 'vay con'])
  ) {
    month = prevContext.lastMonth;
    year = prevContext.lastYear || curYear;
  }

  // Day / week target for appointments
  let targetDateKey = null;
  let targetDateLabel = null;
  let isThisWeek = false;

  if (normText.includes('hom nay')) {
    targetDateKey = toDateKey(now);
    targetDateLabel = `hôm nay (${formatDisplayDate(targetDateKey)})`;
  } else if (hasAny(normText, ['ngay mai', 'mai co', 'sang mai', 'chieu mai'])) {
    const tmr = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    targetDateKey = toDateKey(tmr);
    targetDateLabel = `ngày mai (${formatDisplayDate(targetDateKey)})`;
  } else if (normText.includes('ngay kia')) {
    const d2 = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 2);
    targetDateKey = toDateKey(d2);
    targetDateLabel = `ngày kia (${formatDisplayDate(targetDateKey)})`;
  } else if (hasAny(normText, ['tuan nay', '7 ngay toi', 'sap toi'])) {
    isThisWeek = true;
  } else {
    const dmMatch = normText.match(/(?:ngay\s*)?(\d{1,2})\/(\d{1,2})(?:\/(20\d{2}))?/);
    if (dmMatch) {
      const dd = Number(dmMatch[1]);
      const mm = Number(dmMatch[2]);
      const yy = dmMatch[3] ? Number(dmMatch[3]) : curYear;
      if (dd >= 1 && dd <= 31 && mm >= 1 && mm <= 12) {
        targetDateKey = `${yy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
        targetDateLabel = `ngày ${formatDisplayDate(targetDateKey)}`;
      }
    }
  }

  return { month, year, isWholeYear, explicitTime, targetDateKey, targetDateLabel, isThisWeek, now };
}

function extractRoomNumber(normText) {
  const m = normText.match(/(?:phong|p)\s*(\d{2,4})\b/);
  if (m) return m[1];
  return null;
}

function extractFloorNumber(normText) {
  const m = normText.match(/(?:tang|lau)\s*(\d{1,2})\b/);
  if (m) return Number(m[1]);
  return null;
}

function findTenantByNameOrPhone(normText, tenants) {
  const digits = normText.replace(/[^\d]/g, '');
  if (digits.length >= 8) {
    const byPhone = tenants.find((t) => String(t.phone || '').replace(/[^\d]/g, '').includes(digits));
    if (byPhone) return { tenant: byPhone, matchedVia: 'phone' };
  }

  // Match by tenant name or roommate name (at least 2 chars token)
  const stopWords = new Set([
    'tim', 'khach', 'ten', 'anh', 'chi', 'ban', 'em', 'co', 'chu', 'o', 'phong', 'nao',
    'sdt', 'so', 'dien', 'thoai', 'cua', 'thong', 'tin', 'ai', 'la', 'dang', 'thue',
    'nguoi', 'co', 'khong', 'cho', 'toi', 'xem', 'hoi', 've', 'gi', 'nha', 'tro', 'thang',
  ]);
  const tokens = normText.split(' ').filter((w) => w.length >= 2 && !stopWords.has(w) && !/^\d+$/.test(w));
  if (tokens.length === 0) return null;

  let bestMatch = null;
  let bestScore = 0;

  for (const t of tenants) {
    const fullNameNorm = removeAccents(t.name || '');
    const nameWords = fullNameNorm.split(' ');
    let score = 0;
    for (const tok of tokens) {
      if (nameWords.includes(tok)) score += 2;
      else if (fullNameNorm.includes(tok) && tok.length >= 3) score += 1;
    }
    if (score > bestScore && score >= 2) {
      bestScore = score;
      bestMatch = { tenant: t, matchedVia: 'name' };
    }

    // Check roommates too
    if (Array.isArray(t.roommates)) {
      for (const rm of t.roommates) {
        const rmNorm = removeAccents(rm.name || '');
        const rmWords = rmNorm.split(' ');
        let rmScore = 0;
        for (const tok of tokens) {
          if (rmWords.includes(tok)) rmScore += 2;
        }
        if (rmScore > bestScore && rmScore >= 2) {
          bestScore = rmScore;
          bestMatch = { tenant: t, roommate: rm, matchedVia: 'roommate' };
        }
      }
    }
  }

  return bestMatch;
}

async function askLandlordAssistantHandler(req, res) {
  try {
    const userId = req.user?.id;
    const rawQuestion = String(req.body?.question || '').trim();
    const prevContext = req.body?.context && typeof req.body.context === 'object' ? req.body.context : {};
    const rawHouseId = req.body?.boardingHouseId ?? req.body?.houseId;
    const targetHouseId =
      rawHouseId != null && rawHouseId !== '' && !isNaN(Number(rawHouseId))
        ? String(Number(rawHouseId))
        : null;

    if (!rawQuestion) {
      return res.status(400).json({ message: 'Vui lòng nhập câu hỏi cần tra cứu.' });
    }

    const norm = removeAccents(rawQuestion);
    const ctx = extractTimeContext(norm, prevContext);
    let roomQueryDigits = extractRoomNumber(norm);
    const floorQuery = extractFloorNumber(norm);

    // 0. NATURAL SMALL TALK (Chào hỏi, cảm ơn, hỏi khả năng)
    if (
      norm.length <= 28 &&
      hasAny(norm, ['xin chao', 'chao ban', 'chao ad', 'hello', 'hi ', 'alo']) ||
      norm === 'hi' ||
      norm === 'chao'
    ) {
      return res.status(200).json({
        intent: 'GREETING',
        answer: 'Chào bạn! Mình có thể hỗ trợ kiểm tra nhanh doanh thu, phòng chưa đóng tiền, lịch hẹn xem phòng, tiền cọc hoặc tra cứu khách thuê. Bạn cần xem mục nào?',
        context: prevContext,
      });
    }

    if (
      norm.length <= 32 &&
      hasAny(norm, ['cam on', 'thank', 'ok roi', 'tot lam', 'hay qua', 'duoc roi'])
    ) {
      return res.status(200).json({
        intent: 'THANKS',
        answer: 'Không có gì ạ! Khi nào cần kiểm tra thêm thông tin phòng hay hóa đơn, bạn cứ nhắn mình nhé.',
        context: prevContext,
      });
    }

    if (hasAny(norm, ['ban lam duoc gi', 'hoi duoc gi', 'huong dan', 'chuc nang'])) {
      return res.status(200).json({
        intent: 'HELP',
        answer:
          'Bạn có thể hỏi tự nhiên các nội dung sau:\n' +
          '• Doanh thu & so sánh tháng này với tháng trước, tiền mặt vs chuyển khoản\n' +
          '• Phòng chưa đóng tiền, đã đóng tiền, quá hạn nộp tiền\n' +
          '• Phòng nào dùng điện/nước nhiều nhất hoặc chưa chốt công tơ\n' +
          '• Tra cứu theo số phòng (VD: "Phòng 101"), theo tên/SĐT khách thuê\n' +
          '• Lịch hẹn hôm nay, ngày mai, tuần này\n' +
          '• Tổng tiền cọc, phòng trống theo tầng, hợp đồng sắp hết hạn\n' +
          '• Soạn tin nhắn nhắc tiền cho một phòng cụ thể',
        context: prevContext,
      });
    }

    // Fetch live data in parallel from MySQL
    const [rawBills, rawRooms, rawTenants, appointments] = await Promise.all([
      listBills({ userId }).catch(() => []),
      listPublishedRooms({ userId, isPublic: false }).catch(() => []),
      listTenants({ userId }).catch(() => []),
      listAppointments({ userId }).catch(() => []),
    ]);

    // Nếu Mobile truyền boardingHouseId (dãy đang mở), chỉ truy vấn dữ liệu thuộc đúng dãy trọ đó
    const rooms = targetHouseId
      ? rawRooms.filter((r) => String(r.boardingHouseId ?? '') === targetHouseId)
      : rawRooms;
    const houseRoomIds = new Set(rooms.map((r) => String(r.id)));
    const bills = targetHouseId
      ? rawBills.filter((b) =>
          b.boardingHouseId != null
            ? String(b.boardingHouseId) === targetHouseId
            : houseRoomIds.has(String(b.roomId))
        )
      : rawBills;
    const tenants = targetHouseId
      ? rawTenants.filter((t) =>
          t.boardingHouseId != null
            ? String(t.boardingHouseId) === targetHouseId
            : houseRoomIds.has(String(t.roomId))
        )
      : rawTenants;

    const todayStart = new Date(ctx.now.getFullYear(), ctx.now.getMonth(), ctx.now.getDate());
    const periodLabel = ctx.isWholeYear ? `năm ${ctx.year}` : `tháng ${ctx.month}/${ctx.year}`;
    const periodBills = bills.filter((b) =>
      ctx.isWholeYear
        ? Number(b.year) === ctx.year
        : Number(b.month) === ctx.month && Number(b.year) === ctx.year
    );

    // Follow-up context resolution: if user asks "số điện thoại?", "đóng tiền chưa?", "cọc bao nhiêu?", "đã đóng rồi" right after asking about a room
    const isRoomFollowUp =
      !roomQueryDigits &&
      Boolean(prevContext?.lastRoom) &&
      hasAny(norm, [
        'sdt', 'so dien thoai', 'lien he', 'dong tien chua', 'thanh toan chua',
        'coc bao nhieu', 'tien coc', 'het han khi nao', 'gia bao nhieu', 'soan tin', 'nhac no',
        'dong tien roi', 'da dong tien', 'da thu tien', 'chuyen khoan roi', 'gach no', 'xac nhan thu', 'thanh toan roi',
      ]);
    if (isRoomFollowUp) {
      roomQueryDigits = prevContext.lastRoom;
    }

    // Follow-up: "tháng trước thì sao?" / "còn tháng 11?"
    const isTimeOnlyFollowUp =
      ctx.explicitTime &&
      prevContext?.lastIntent &&
      norm.length <= 24 &&
      hasAny(norm, ['thi sao', 'the con', 'con thang', 'thang truoc', 'thang sau']);

    // 1. DRAFT POLITE DEBT REMINDER FOR A ROOM (VD: "Soạn tin nhắn nhắc tiền phòng 101")
    if (hasAny(norm, ['soan tin', 'viet tin', 'mau tin', 'nhac tien phong', 'nhac no phong'])) {
      const targetDigits = roomQueryDigits || prevContext?.lastRoom;
      if (targetDigits) {
        const bill =
          periodBills.find((b) => normalizeRoomNum(b.roomNumber) === targetDigits && b.status !== 'paid') ||
          bills.find((b) => normalizeRoomNum(b.roomNumber) === targetDigits && b.status !== 'paid');
        const tenant = tenants.find(
          (t) => t.status === 'active' && normalizeRoomNum(t.roomNumber) === targetDigits
        );

        if (!bill) {
          return res.status(200).json({
            intent: 'DRAFT_REMINDER',
            answer: `Phòng ${targetDigits} hiện không có hóa đơn nào chưa thanh toán.`,
            context: { lastRoom: targetDigits, lastMonth: ctx.month, lastYear: ctx.year, lastIntent: 'DRAFT_REMINDER' },
          });
        }

        const name = tenant?.name || bill.tenantName || 'bạn';
        const phone = String(tenant?.phone || bill.tenantPhone || '').replace(/[^\d]/g, '');
        const draft =
          `Chào ${name}, mình gửi nhắc nhẹ tiền phòng ${bill.roomNumber} tháng ${bill.month}/${bill.year} là ${formatVND(bill.totalAmount)} (hạn nộp ${formatDisplayDate(bill.dueDate)}). ` +
          `Khi nào tiện bạn sắp xếp chuyển khoản hoặc gửi mình nhé. Cảm ơn bạn nhiều!`;

        const quickActions = [
          {
            id: `copy-reminder-${bill.id}`,
            type: 'copy_text',
            label: 'Sao chép tin nhắn',
            tone: 'neutral',
            text: draft,
          },
        ];
        if (phone.length >= 8) {
          quickActions.push({
            id: `zalo-reminder-${bill.id}`,
            type: 'open_zalo',
            label: 'Mở Zalo gửi khách',
            tone: 'primary',
            phone,
            text: draft,
          });
          quickActions.push({
            id: `call-reminder-${bill.id}`,
            type: 'call_phone',
            label: 'Gọi khách',
            tone: 'neutral',
            phone,
          });
        }

        return res.status(200).json({
          intent: 'DRAFT_REMINDER',
          answer: `Gợi ý tin nhắn gửi khách phòng ${bill.roomNumber}:\n\n"${draft}"`,
          quickActions,
          actionTab: 'bills',
          actionLabel: 'Mở trang Hóa đơn',
          context: { lastRoom: targetDigits, lastMonth: ctx.month, lastYear: ctx.year, lastIntent: 'DRAFT_REMINDER' },
        });
      }
    }

    // 1B. ONE-TAP MARK BILL AS PAID (VD: "Phòng 101 vừa đóng tiền", "P.202 chuyển khoản rồi", "Gạch nợ phòng 103")
    if (
      hasAny(norm, [
        'dong tien roi', 'da dong tien', 'da thu tien', 'da chuyen khoan',
        'chuyen khoan roi', 'gach no', 'xac nhan thu', 'thu tien phong',
        'danh dau da thu', 'thanh toan roi', 'vua dong tien',
      ])
    ) {
      const targetDigits = roomQueryDigits || prevContext?.lastRoom;
      if (!targetDigits) {
        return res.status(200).json({
          intent: 'MARK_BILL_PAID',
          answer: 'Bạn muốn gạch nợ cho phòng nào? Hãy nhắn kèm số phòng (VD: "Phòng 101 vừa đóng tiền").',
          context: prevContext,
        });
      }

      const unpaidBill =
        periodBills.find((b) => normalizeRoomNum(b.roomNumber) === targetDigits && b.status !== 'paid') ||
        bills.find((b) => normalizeRoomNum(b.roomNumber) === targetDigits && b.status !== 'paid');

      if (!unpaidBill) {
        return res.status(200).json({
          intent: 'MARK_BILL_PAID',
          answer: `Phòng ${targetDigits} hiện không có hóa đơn nào chưa thanh toán.`,
          actionTab: 'bills',
          actionLabel: 'Xem danh sách Hóa đơn',
          context: { lastRoom: targetDigits, lastMonth: ctx.month, lastYear: ctx.year, lastIntent: 'MARK_BILL_PAID' },
        });
      }

      const mentionsBanking = hasAny(norm, ['chuyen khoan', 'ck', 'bank', 'qr']);
      const mentionsCash = hasAny(norm, ['tien mat']);
      const quickActions = [];

      if (mentionsBanking) {
        quickActions.push({
          id: `pay-bank-${unpaidBill.id}`,
          type: 'mark_bill_paid',
          label: 'Xác nhận đã thu (Chuyển khoản)',
          tone: 'success',
          billId: unpaidBill.id,
          roomNumber: unpaidBill.roomNumber,
          amount: Number(unpaidBill.totalAmount) || 0,
          paymentMethod: 'banking',
        });
      } else if (mentionsCash) {
        quickActions.push({
          id: `pay-cash-${unpaidBill.id}`,
          type: 'mark_bill_paid',
          label: 'Xác nhận đã thu (Tiền mặt)',
          tone: 'success',
          billId: unpaidBill.id,
          roomNumber: unpaidBill.roomNumber,
          amount: Number(unpaidBill.totalAmount) || 0,
          paymentMethod: 'cash',
        });
      } else {
        quickActions.push(
          {
            id: `pay-cash-${unpaidBill.id}`,
            type: 'mark_bill_paid',
            label: 'Thu tiền mặt',
            tone: 'success',
            billId: unpaidBill.id,
            roomNumber: unpaidBill.roomNumber,
            amount: Number(unpaidBill.totalAmount) || 0,
            paymentMethod: 'cash',
          },
          {
            id: `pay-bank-${unpaidBill.id}`,
            type: 'mark_bill_paid',
            label: 'Thu chuyển khoản',
            tone: 'primary',
            billId: unpaidBill.id,
            roomNumber: unpaidBill.roomNumber,
            amount: Number(unpaidBill.totalAmount) || 0,
            paymentMethod: 'banking',
          }
        );
      }

      return res.status(200).json({
        intent: 'MARK_BILL_PAID',
        answer: `Xác nhận thu tiền hóa đơn **${unpaidBill.roomNumber}** (Tháng ${unpaidBill.month}/${unpaidBill.year}) của khách **${unpaidBill.tenantName || 'Khách thuê'}**?\nBấm nút bên dưới để gạch nợ ngay.`,
        highlights: [
          { label: 'Phòng / Kỳ', value: `${unpaidBill.roomNumber} • T${unpaidBill.month}/${unpaidBill.year}`, tone: 'neutral' },
          { label: 'Số tiền thu', value: formatVND(unpaidBill.totalAmount), tone: 'success' },
        ],
        quickActions,
        actionTab: 'bills',
        actionLabel: 'Mở trang Hóa đơn',
        context: { lastRoom: targetDigits, lastMonth: unpaidBill.month, lastYear: unpaidBill.year, lastIntent: 'MARK_BILL_PAID' },
      });
    }

    // 2. SPECIFIC ROOM LOOKUP (with natural follow-up support)
    if (roomQueryDigits) {
      const matchedRoom = rooms.find((r) => normalizeRoomNum(r.roomNumber || r.title) === roomQueryDigits);
      const matchedTenant = tenants.find(
        (t) => t.status === 'active' && normalizeRoomNum(t.roomNumber) === roomQueryDigits
      );
      const matchedBill = periodBills.find((b) => normalizeRoomNum(b.roomNumber) === roomQueryDigits);

      if (!matchedRoom && !matchedTenant && !matchedBill) {
        return res.status(200).json({
          intent: 'ROOM_LOOKUP',
          answer: `Mình không tìm thấy phòng ${roomQueryDigits} trong dãy trọ của bạn.`,
          context: { lastMonth: ctx.month, lastYear: ctx.year, lastIntent: 'ROOM_LOOKUP' },
        });
      }

      const roomLabel = matchedRoom?.roomNumber || matchedTenant?.roomNumber || `P.${roomQueryDigits}`;
      const nextCtx = { lastRoom: roomQueryDigits, lastMonth: ctx.month, lastYear: ctx.year, lastIntent: 'ROOM_LOOKUP' };

      // Focused follow-up answers if user asked something very specific about this room
      if (hasAny(norm, ['sdt', 'so dien thoai', 'lien he']) && matchedTenant) {
        const cleanPhone = String(matchedTenant.phone || '').replace(/[^\d]/g, '');
        const phoneActions = cleanPhone.length >= 8
          ? [
              { id: `call-room-${roomQueryDigits}`, type: 'call_phone', label: 'Gọi khách', tone: 'primary', phone: cleanPhone },
              { id: `zalo-room-${roomQueryDigits}`, type: 'open_zalo', label: 'Nhắn Zalo', tone: 'neutral', phone: cleanPhone },
            ]
          : [];
        return res.status(200).json({
          intent: 'ROOM_LOOKUP',
          answer: `Khách phòng ${roomLabel} là ${matchedTenant.name}, số điện thoại: ${matchedTenant.phone || 'chưa cập nhật'}.`,
          quickActions: phoneActions,
          context: nextCtx,
        });
      }
      if (hasAny(norm, ['tien coc', 'coc bao nhieu']) && matchedTenant) {
        return res.status(200).json({
          intent: 'ROOM_LOOKUP',
          answer: `Phòng ${roomLabel} (${matchedTenant.name}) đang đặt cọc ${formatVND(matchedTenant.deposit)}.`,
          context: nextCtx,
        });
      }

      const isRented = matchedRoom?.status === 'rented' || Boolean(matchedTenant);
      const lines = [`Phòng ${roomLabel} hiện đang ${isRented ? 'có khách thuê' : 'còn trống'}.`];

      if (matchedTenant) {
        const totalPeople = 1 + (matchedTenant.roommates?.length || 0);
        lines.push(`• Khách đứng tên: ${matchedTenant.name} (${matchedTenant.phone || 'chưa có SĐT'}) — ${totalPeople} người ở`);
        lines.push(`• Giá phòng: ${formatVND(matchedTenant.monthlyRent)}/tháng • Tiền cọc: ${formatVND(matchedTenant.deposit)}`);
        if (matchedTenant.rentEndDate) {
          lines.push(`• Hạn hợp đồng: ${formatDisplayDate(matchedTenant.rentEndDate)}`);
        }
      } else if (matchedRoom?.price) {
        lines.push(`• Giá niêm yết: ${formatVND(matchedRoom.price)}/tháng`);
      }

      if (matchedBill) {
        const stLabel = matchedBill.status === 'paid' ? 'Đã thanh toán' : 'Chưa thanh toán';
        lines.push(
          `• Hóa đơn ${periodLabel}: ${formatVND(matchedBill.totalAmount)} (${stLabel} — Điện ${matchedBill.electricUsage} kWh, Nước ${matchedBill.waterUsage} m³)`
        );
      } else if (isRented) {
        lines.push(`• Hóa đơn ${periodLabel}: Chưa lập`);
      }

      const roomQuickActions = [];
      if (matchedBill && matchedBill.status !== 'paid') {
        roomQuickActions.push({
          id: `pay-room-cash-${matchedBill.id}`,
          type: 'mark_bill_paid',
          label: 'Xác nhận đã thu (Tiền mặt)',
          tone: 'success',
          billId: matchedBill.id,
          roomNumber: matchedBill.roomNumber,
          amount: Number(matchedBill.totalAmount) || 0,
          paymentMethod: 'cash',
        });
      }
      const roomPhone = String(matchedTenant?.phone || matchedBill?.tenantPhone || '').replace(/[^\d]/g, '');
      if (roomPhone.length >= 8) {
        roomQuickActions.push({
          id: `call-room-info-${roomQueryDigits}`,
          type: 'call_phone',
          label: 'Gọi khách',
          tone: 'neutral',
          phone: roomPhone,
        });
      }

      return res.status(200).json({
        intent: 'ROOM_LOOKUP',
        answer: lines.join('\n'),
        highlights: [
          { label: 'Trạng thái', value: isRented ? 'Đang thuê' : 'Còn trống', tone: isRented ? 'success' : 'warning' },
          {
            label: `HĐ ${ctx.month}/${ctx.year}`,
            value: matchedBill ? (matchedBill.status === 'paid' ? 'Đã thu' : formatVND(matchedBill.totalAmount)) : 'Chưa lập',
            tone: matchedBill?.status === 'paid' ? 'success' : 'danger',
          },
        ],
        quickActions: roomQuickActions.length > 0 ? roomQuickActions : undefined,
        actionTab: matchedBill && matchedBill.status !== 'paid' ? 'bills' : 'rooms',
        actionLabel: matchedBill && matchedBill.status !== 'paid' ? 'Mở trang Hóa đơn' : 'Mở trang Phòng trọ',
        context: nextCtx,
      });
    }

    // 3. TENANT LOOKUP BY NAME OR PHONE (VD: "Anh Minh ở phòng nào?", "Tìm khách tên Lan")
    if (
      hasAny(norm, ['tim khach', 'o phong nao', 'sdt cua', 'so dien thoai cua', 'khach ten', 'tim anh', 'tim chi', 'tim ban'])
    ) {
      const found = findTenantByNameOrPhone(norm, tenants);
      if (found) {
        const t = found.tenant;
        const rDigits = normalizeRoomNum(t.roomNumber);
        const intro = found.roommate
          ? `${found.roommate.name} đang ở cùng tại phòng ${t.roomNumber} (chủ hợp đồng: ${t.name}).`
          : `${t.name} hiện ở phòng ${t.roomNumber} (${t.status === 'active' ? 'đang thuê' : 'đã trả phòng'}).`;
        const details = [
          intro,
          `• SĐT: ${t.phone || 'chưa có'}`,
          `• Tiền phòng: ${formatVND(t.monthlyRent)}/tháng • Tiền cọc: ${formatVND(t.deposit)}`,
          t.rentEndDate ? `• Hạn hợp đồng: ${formatDisplayDate(t.rentEndDate)}` : null,
        ].filter(Boolean);

        const tPhone = String(t.phone || '').replace(/[^\d]/g, '');
        const tenantQuickActions = tPhone.length >= 8
          ? [
              { id: `call-tenant-${t.id || rDigits}`, type: 'call_phone', label: 'Gọi khách', tone: 'primary', phone: tPhone },
              { id: `zalo-tenant-${t.id || rDigits}`, type: 'open_zalo', label: 'Nhắn Zalo', tone: 'neutral', phone: tPhone },
            ]
          : undefined;

        return res.status(200).json({
          intent: 'TENANT_LOOKUP',
          answer: details.join('\n'),
          quickActions: tenantQuickActions,
          actionTab: 'tenants',
          actionLabel: 'Mở trang Khách thuê',
          context: { lastRoom: rDigits, lastMonth: ctx.month, lastYear: ctx.year, lastIntent: 'TENANT_LOOKUP' },
        });
      }
      return res.status(200).json({
        intent: 'TENANT_LOOKUP',
        answer: 'Mình chưa tìm thấy khách thuê nào khớp với tên hoặc SĐT bạn vừa nhập. Bạn thử gõ lại tên đầy đủ hơn nhé.',
        context: prevContext,
      });
    }

    // 4. REVENUE COMPARISON (So sánh tháng này với tháng trước)
    if (
      hasAny(norm, ['so sanh', 'tang hay giam', 'chenh lech']) &&
      hasAny(norm, ['doanh thu', 'thang', 'tien'])
    ) {
      const prevM = ctx.month === 1 ? 12 : ctx.month - 1;
      const prevY = ctx.month === 1 ? ctx.year - 1 : ctx.year;
      const curPaid = periodBills.filter((b) => b.status === 'paid').reduce((s, b) => s + (Number(b.totalAmount) || 0), 0);
      const prevPaid = bills
        .filter((b) => Number(b.month) === prevM && Number(b.year) === prevY && b.status === 'paid')
        .reduce((s, b) => s + (Number(b.totalAmount) || 0), 0);

      const diff = curPaid - prevPaid;
      const pct = prevPaid > 0 ? Math.round((Math.abs(diff) / prevPaid) * 100) : null;
      const trendStr =
        diff > 0
          ? `tăng ${formatVND(diff)}${pct !== null ? ` (+${pct}%)` : ''}`
          : diff < 0
            ? `giảm ${formatVND(Math.abs(diff))}${pct !== null ? ` (-${pct}%)` : ''}`
            : 'bằng nhau';

      return res.status(200).json({
        intent: 'REVENUE_COMPARE',
        answer: `So sánh doanh thu đã thu:\n• Tháng ${ctx.month}/${ctx.year}: ${formatVND(curPaid)}\n• Tháng ${prevM}/${prevY}: ${formatVND(prevPaid)}\n• Chênh lệch: ${trendStr}.`,
        highlights: [
          { label: `Tháng ${ctx.month}/${ctx.year}`, value: formatVND(curPaid), tone: 'success' },
          { label: `Tháng ${prevM}/${prevY}`, value: formatVND(prevPaid), tone: 'neutral' },
        ],
        actionTab: 'dashboard',
        actionLabel: 'Xem biểu đồ Tổng quan',
        context: { lastMonth: ctx.month, lastYear: ctx.year, lastIntent: 'REVENUE_COMPARE' },
      });
    }

    // 5. PAYMENT METHOD BREAKDOWN (Tiền mặt vs Chuyển khoản)
    if (hasAny(norm, ['tien mat', 'chuyen khoan', 'phuong thuc', 'hinh thuc thu'])) {
      const paidBills = periodBills.filter((b) => b.status === 'paid');
      const cashBills = paidBills.filter((b) => b.paymentMethod === 'cash');
      const bankBills = paidBills.filter((b) => b.paymentMethod !== 'cash');
      const cashAmt = cashBills.reduce((s, b) => s + (Number(b.totalAmount) || 0), 0);
      const bankAmt = bankBills.reduce((s, b) => s + (Number(b.totalAmount) || 0), 0);

      return res.status(200).json({
        intent: 'PAYMENT_METHOD',
        answer: `Phân loại khoản đã thu ${periodLabel}:\n• Chuyển khoản: ${formatVND(bankAmt)} (${bankBills.length} hóa đơn)\n• Tiền mặt: ${formatVND(cashAmt)} (${cashBills.length} hóa đơn)`,
        highlights: [
          { label: 'Chuyển khoản', value: formatVND(bankAmt), tone: 'success' },
          { label: 'Tiền mặt', value: formatVND(cashAmt), tone: 'neutral' },
        ],
        actionTab: 'bills',
        actionLabel: 'Mở trang Hóa đơn',
        context: { lastMonth: ctx.month, lastYear: ctx.year, lastIntent: 'PAYMENT_METHOD' },
      });
    }

    // 6. ELECTRIC / WATER CONSUMPTION RANKING & ANOMALIES
    if (
      hasAny(norm, ['dung dien', 'tieu thu dien', 'tien dien', 'dung nuoc', 'tien nuoc', 'bat thuong']) &&
      !hasAny(norm, ['chua chot', 'chua ghi'])
    ) {
      if (periodBills.length === 0) {
        return res.status(200).json({
          intent: 'UTILITY_STATS',
          answer: `Chưa có dữ liệu chỉ số điện nước cho ${periodLabel}.`,
          context: { lastMonth: ctx.month, lastYear: ctx.year, lastIntent: 'UTILITY_STATS' },
        });
      }

      const isWater = norm.includes('nuoc') && !norm.includes('dien');
      const totalE = periodBills.reduce((s, b) => s + (Number(b.electricUsage) || 0), 0);
      const totalEAmt = periodBills.reduce((s, b) => s + (Number(b.electricAmount) || 0), 0);
      const totalW = periodBills.reduce((s, b) => s + (Number(b.waterUsage) || 0), 0);
      const totalWAmt = periodBills.reduce((s, b) => s + (Number(b.waterAmount) || 0), 0);

      const sorted = [...periodBills].sort((a, b) =>
        isWater
          ? (Number(b.waterUsage) || 0) - (Number(a.waterUsage) || 0)
          : (Number(b.electricUsage) || 0) - (Number(a.electricUsage) || 0)
      );
      const topLines = sorted.slice(0, 4).map((b, i) =>
        isWater
          ? `${i + 1}. ${b.roomNumber}: ${b.waterUsage} m³ (${formatVND(b.waterAmount)})`
          : `${i + 1}. ${b.roomNumber}: ${b.electricUsage} kWh (${formatVND(b.electricAmount)})`
      );

      return res.status(200).json({
        intent: 'UTILITY_STATS',
        answer: isWater
          ? `Tiêu thụ nước ${periodLabel}: tổng ${totalW} m³ (${formatVND(totalWAmt)}).\nTop phòng dùng nhiều nhất:\n${topLines.join('\n')}`
          : `Tiêu thụ điện ${periodLabel}: tổng ${totalE.toLocaleString('vi-VN')} kWh (${formatVND(totalEAmt)}).\nTop phòng dùng nhiều nhất:\n${topLines.join('\n')}`,
        highlights: [
          { label: 'Tổng điện', value: `${totalE.toLocaleString('vi-VN')} kWh`, tone: 'neutral' },
          { label: 'Tổng nước', value: `${totalW} m³`, tone: 'neutral' },
        ],
        actionTab: 'bills',
        actionLabel: 'Mở trang Hóa đơn',
        context: { lastMonth: ctx.month, lastYear: ctx.year, lastIntent: 'UTILITY_STATS' },
      });
    }

    // 7. TOTAL DEPOSITS (Tiền cọc)
    if (hasAny(norm, ['tien coc', 'tong coc', 'dang giu coc'])) {
      const activeTenants = tenants.filter((t) => t.status === 'active');
      const totalDeposit = activeTenants.reduce((s, t) => s + (Number(t.deposit) || 0), 0);

      return res.status(200).json({
        intent: 'DEPOSIT_STATS',
        answer: `Tổng tiền cọc bạn đang giữ của ${activeTenants.length} hợp đồng đang thuê là ${formatVND(totalDeposit)}.`,
        highlights: [
          { label: 'Tổng tiền cọc', value: formatVND(totalDeposit), tone: 'success' },
          { label: 'Số hợp đồng', value: `${activeTenants.length} HĐ`, tone: 'neutral' },
        ],
        actionTab: 'tenants',
        actionLabel: 'Mở trang Khách thuê',
        context: { lastMonth: ctx.month, lastYear: ctx.year, lastIntent: 'DEPOSIT_STATS' },
      });
    }

    // 8. OVERDUE BILLS
    if (hasAny(norm, ['qua han', 'tre han', 'no qua han'])) {
      const overdue = bills.filter((b) => {
        if (b.status === 'paid') return false;
        const d = parseDateOnly(b.dueDate);
        return d && d.getTime() < todayStart.getTime();
      });

      if (overdue.length === 0) {
        return res.status(200).json({
          intent: 'OVERDUE_BILLS',
          answer: 'Hiện chưa có phòng nào quá hạn nộp tiền trọ.',
          highlights: [{ label: 'Quá hạn', value: '0 phòng', tone: 'success' }],
          context: { lastMonth: ctx.month, lastYear: ctx.year, lastIntent: 'OVERDUE_BILLS' },
        });
      }

      const totalOverdue = overdue.reduce((s, b) => s + (Number(b.totalAmount) || 0), 0);
      const detailLines = overdue.slice(0, 8).map(
        (b) => `• ${b.roomNumber} (${b.tenantName}): ${formatVND(b.totalAmount)} — hạn ${formatDisplayDate(b.dueDate)}`
      );
      if (overdue.length > 8) detailLines.push(`... và ${overdue.length - 8} hóa đơn khác.`);

      return res.status(200).json({
        intent: 'OVERDUE_BILLS',
        answer: `Có ${overdue.length} hóa đơn quá hạn nộp tiền (tổng ${formatVND(totalOverdue)}):\n${detailLines.join('\n')}`,
        highlights: [
          { label: 'Quá hạn', value: `${overdue.length} phòng`, tone: 'danger' },
          { label: 'Tổng nợ', value: formatVND(totalOverdue), tone: 'danger' },
        ],
        actionTab: 'bills',
        actionPayload: { action: 'filterUnpaid' },
        actionLabel: 'Xem hóa đơn chưa thu',
        context: { lastMonth: ctx.month, lastYear: ctx.year, lastIntent: 'OVERDUE_BILLS' },
      });
    }

    // 9. UNRECORDED METERS
    if (hasAny(norm, ['chua chot', 'chua ghi', 'chua lap hoa don', 'chot dien', 'ghi dien'])) {
      const rentedRooms = rooms.filter((r) => r.status === 'rented');
      const unrecorded = rentedRooms.filter((r) => {
        const cleanR = normalizeRoomNum(r.roomNumber || r.title);
        return !periodBills.some((b) => normalizeRoomNum(b.roomNumber) === cleanR);
      });

      if (unrecorded.length === 0) {
        return res.status(200).json({
          intent: 'UNRECORDED_METERS',
          answer: `Tất cả ${rentedRooms.length} phòng đang thuê đều đã chốt điện nước cho ${periodLabel}.`,
          highlights: [{ label: 'Đã chốt', value: `${rentedRooms.length}/${rentedRooms.length}`, tone: 'success' }],
          context: { lastMonth: ctx.month, lastYear: ctx.year, lastIntent: 'UNRECORDED_METERS' },
        });
      }

      const roomNames = unrecorded.map((r) => r.roomNumber || r.title).join(', ');
      return res.status(200).json({
        intent: 'UNRECORDED_METERS',
        answer: `Kỳ ${periodLabel} còn ${unrecorded.length}/${rentedRooms.length} phòng chưa chốt điện nước:\n• ${roomNames}`,
        highlights: [
          { label: 'Chưa chốt', value: `${unrecorded.length} phòng`, tone: 'warning' },
          { label: 'Đã lập HĐ', value: `${rentedRooms.length - unrecorded.length}/${rentedRooms.length}`, tone: 'neutral' },
        ],
        actionTab: 'bills',
        actionLabel: 'Mở trang Hóa đơn',
        context: { lastMonth: ctx.month, lastYear: ctx.year, lastIntent: 'UNRECORDED_METERS' },
      });
    }

    // 10. PAID BILLS LIST (Ai đã đóng tiền rồi?)
    if (hasAny(norm, ['da dong', 'dong roi', 'da thanh toan']) && !hasAny(norm, ['chua', 'doanh thu'])) {
      const paid = periodBills.filter((b) => b.status === 'paid');
      const paidAmt = paid.reduce((s, b) => s + (Number(b.totalAmount) || 0), 0);
      if (paid.length === 0) {
        return res.status(200).json({
          intent: 'PAID_BILLS',
          answer: `Kỳ ${periodLabel} hiện chưa có phòng nào thanh toán.`,
          context: { lastMonth: ctx.month, lastYear: ctx.year, lastIntent: 'PAID_BILLS' },
        });
      }
      const lines = paid.slice(0, 8).map((b) => `• ${b.roomNumber} (${b.tenantName}): ${formatVND(b.totalAmount)}`);
      if (paid.length > 8) lines.push(`... và ${paid.length - 8} phòng khác.`);
      return res.status(200).json({
        intent: 'PAID_BILLS',
        answer: `Kỳ ${periodLabel} có ${paid.length} phòng đã thanh toán (tổng ${formatVND(paidAmt)}):\n${lines.join('\n')}`,
        highlights: [
          { label: 'Đã thanh toán', value: `${paid.length} phòng`, tone: 'success' },
          { label: 'Tổng đã thu', value: formatVND(paidAmt), tone: 'success' },
        ],
        actionTab: 'bills',
        actionLabel: 'Mở trang Hóa đơn',
        context: { lastMonth: ctx.month, lastYear: ctx.year, lastIntent: 'PAID_BILLS' },
      });
    }

    // 11. UNPAID BILLS (or follow-up "tháng trước thì sao?" from UNPAID_BILLS)
    if (
      hasAny(norm, ['chua dong', 'chua thanh toan', 'chua thu', 'con no', 'ai no', 'chua tra']) ||
      (isTimeOnlyFollowUp && prevContext.lastIntent === 'UNPAID_BILLS')
    ) {
      const unpaid = periodBills.filter((b) => b.status !== 'paid');
      const totalUnpaid = unpaid.reduce((s, b) => s + (Number(b.totalAmount) || 0), 0);

      if (unpaid.length === 0) {
        return res.status(200).json({
          intent: 'UNPAID_BILLS',
          answer:
            periodBills.length === 0
              ? `Kỳ ${periodLabel} chưa có hóa đơn nào được lập.`
              : `Tất cả ${periodBills.length} hóa đơn ${periodLabel} đều đã thanh toán xong.`,
          highlights: [{ label: `Chưa thu`, value: '0 phòng', tone: 'success' }],
          context: { lastMonth: ctx.month, lastYear: ctx.year, lastIntent: 'UNPAID_BILLS' },
        });
      }

      const detailLines = unpaid.slice(0, 8).map((b) => `• ${b.roomNumber} (${b.tenantName}): ${formatVND(b.totalAmount)}`);
      if (unpaid.length > 8) detailLines.push(`... và ${unpaid.length - 8} phòng khác.`);

      return res.status(200).json({
        intent: 'UNPAID_BILLS',
        answer: `Kỳ ${periodLabel} còn ${unpaid.length} phòng chưa đóng tiền (tổng ${formatVND(totalUnpaid)}):\n${detailLines.join('\n')}`,
        highlights: [
          { label: 'Chưa đóng tiền', value: `${unpaid.length} phòng`, tone: 'danger' },
          { label: 'Cần thu thêm', value: formatVND(totalUnpaid), tone: 'danger' },
        ],
        actionTab: 'bills',
        actionPayload: { action: 'filterUnpaid' },
        actionLabel: 'Xem hóa đơn chưa thu',
        context: { lastMonth: ctx.month, lastYear: ctx.year, lastIntent: 'UNPAID_BILLS' },
      });
    }

    // 12. REVENUE (or follow-up "tháng trước thì sao?" from REVENUE)
    if (
      hasAny(norm, ['doanh thu', 'thu duoc', 'tong thu', 'da thu', 'bao nhieu tien']) ||
      (isTimeOnlyFollowUp && prevContext.lastIntent === 'REVENUE')
    ) {
      const paidBills = periodBills.filter((b) => b.status === 'paid');
      const unpaidBills = periodBills.filter((b) => b.status !== 'paid');
      const paidAmount = paidBills.reduce((s, b) => s + (Number(b.totalAmount) || 0), 0);
      const unpaidAmount = unpaidBills.reduce((s, b) => s + (Number(b.totalAmount) || 0), 0);
      const totalAmount = paidAmount + unpaidAmount;

      return res.status(200).json({
        intent: 'REVENUE',
        answer: `Doanh thu ${periodLabel}:\n• Đã thu: ${formatVND(paidAmount)} (${paidBills.length} hóa đơn)\n• Còn cần thu: ${formatVND(unpaidAmount)} (${unpaidBills.length} hóa đơn)\n• Tổng giá trị: ${formatVND(totalAmount)}`,
        highlights: [
          { label: 'Đã thu', value: formatVND(paidAmount), tone: 'success' },
          { label: 'Cần thu', value: formatVND(unpaidAmount), tone: unpaidAmount > 0 ? 'danger' : 'success' },
        ],
        actionTab: 'bills',
        actionLabel: 'Mở trang Hóa đơn',
        context: { lastMonth: ctx.month, lastYear: ctx.year, lastIntent: 'REVENUE' },
      });
    }

    // 13. APPOINTMENTS (Hôm nay, ngày mai, tuần này, chờ duyệt, đã hủy)
    if (
      hasAny(norm, ['lich hen', 'cuoc hen', 'xem phong', 'hen xem']) ||
      (ctx.targetDateKey && hasAny(norm, ['may lich', 'co ai']))
    ) {
      let matched = appointments;
      let scopeLabel = 'hiện tại';

      if (hasAny(norm, ['bi huy', 'da huy', 'tu choi'])) {
        matched = matched.filter((a) => a.status === 'cancelled');
        scopeLabel = 'đã hủy';
      } else {
        matched = matched.filter((a) => a.status !== 'cancelled');
        if (ctx.targetDateKey) {
          matched = matched.filter((a) => (a.viewingDate ? String(a.viewingDate).split('T')[0] : '') === ctx.targetDateKey);
          scopeLabel = ctx.targetDateLabel;
        } else if (ctx.isThisWeek) {
          const endWeek = new Date(todayStart.getTime() + 7 * 24 * 60 * 60 * 1000);
          matched = matched.filter((a) => {
            const d = parseDateOnly(a.viewingDate);
            return d && d >= todayStart && d <= endWeek;
          });
          scopeLabel = 'trong 7 ngày tới';
        } else if (hasAny(norm, ['cho duyet', 'cho xac nhan', 'moi'])) {
          matched = matched.filter((a) => a.status === 'pending');
          scopeLabel = 'đang chờ xác nhận';
        } else if (hasAny(norm, ['da duyet', 'da xac nhan'])) {
          matched = matched.filter((a) => a.status === 'confirmed');
          scopeLabel = 'đã xác nhận';
        }
      }

      if (matched.length === 0) {
        return res.status(200).json({
          intent: 'APPOINTMENTS',
          answer: `Không có lịch hẹn xem phòng nào ${scopeLabel}.`,
          highlights: [{ label: 'Lịch hẹn', value: '0 lịch', tone: 'neutral' }],
          actionTab: 'appointments',
          actionLabel: 'Mở trang Lịch hẹn',
          context: { lastMonth: ctx.month, lastYear: ctx.year, lastIntent: 'APPOINTMENTS' },
        });
      }

      const confirmedCount = matched.filter((a) => a.status === 'confirmed').length;
      const pendingCount = matched.filter((a) => a.status === 'pending').length;
      const lines = matched.slice(0, 6).map(
        (a) =>
          `• ${a.viewingTime} (${formatDisplayDate(a.viewingDate)}): ${a.visitorName} — ${a.roomTitle || 'Phòng trọ'} [${
            a.status === 'confirmed' ? 'Đã xác nhận' : a.status === 'pending' ? 'Chờ duyệt' : 'Đã hủy'
          }]`
      );
      if (matched.length > 6) lines.push(`... và ${matched.length - 6} lịch hẹn khác.`);

      const aptQuickActions = [];
      matched.slice(0, 4).forEach((a) => {
        if (a.status === 'pending' && a.id) {
          aptQuickActions.push({
            id: `confirm-apt-${a.id}`,
            type: 'confirm_appointment',
            label: `Xác nhận: ${a.visitorName}`,
            tone: 'success',
            appointmentId: a.id,
          });
        }
        const aptPhone = String(a.visitorPhone || a.phone || '').replace(/[^\d]/g, '');
        if (aptPhone.length >= 8) {
          aptQuickActions.push({
            id: `call-apt-${a.id || aptPhone}`,
            type: 'call_phone',
            label: `Gọi ${a.visitorName}`,
            tone: 'neutral',
            phone: aptPhone,
          });
        }
      });

      return res.status(200).json({
        intent: 'APPOINTMENTS',
        answer: `Có ${matched.length} lịch hẹn ${scopeLabel}:\n${lines.join('\n')}`,
        highlights: [
          { label: 'Tổng lịch hẹn', value: `${matched.length} lịch`, tone: 'neutral' },
          { label: 'Xác nhận / Chờ', value: `${confirmedCount} / ${pendingCount}`, tone: pendingCount > 0 ? 'warning' : 'success' },
        ],
        quickActions: aptQuickActions.length > 0 ? aptQuickActions : undefined,
        actionTab: 'appointments',
        actionLabel: 'Mở trang Lịch hẹn',
        context: { lastMonth: ctx.month, lastYear: ctx.year, lastIntent: 'APPOINTMENTS' },
      });
    }

    // 14. CONTRACT EXPIRY
    if (hasAny(norm, ['hop dong', 'het han'])) {
      const activeTenants = tenants.filter((t) => t.status === 'active' && t.rentEndDate);
      const expiring = [];
      activeTenants.forEach((t) => {
        const d = parseDateOnly(t.rentEndDate);
        if (!d) return;
        const diffDays = Math.round((d.getTime() - todayStart.getTime()) / (1000 * 60 * 60 * 24));
        if (diffDays <= 30) expiring.push({ tenant: t, diffDays });
      });
      expiring.sort((a, b) => a.diffDays - b.diffDays);

      if (expiring.length === 0) {
        return res.status(200).json({
          intent: 'CONTRACT_EXPIRY',
          answer: `Không có hợp đồng nào sắp hết hạn trong 30 ngày tới (hiện có ${activeTenants.length} hợp đồng đang hiệu lực).`,
          highlights: [{ label: 'Sắp hết hạn', value: '0 HĐ', tone: 'success' }],
          context: { lastMonth: ctx.month, lastYear: ctx.year, lastIntent: 'CONTRACT_EXPIRY' },
        });
      }

      const lines = expiring.slice(0, 6).map(({ tenant, diffDays }) => {
        const st =
          diffDays < 0 ? `quá hạn ${Math.abs(diffDays)} ngày` : diffDays === 0 ? 'hết hạn hôm nay' : `còn ${diffDays} ngày`;
        return `• ${tenant.roomNumber} (${tenant.name}): ${formatDisplayDate(tenant.rentEndDate)} (${st})`;
      });

      return res.status(200).json({
        intent: 'CONTRACT_EXPIRY',
        answer: `Có ${expiring.length} hợp đồng cần lưu ý trong 30 ngày tới:\n${lines.join('\n')}`,
        highlights: [{ label: 'Cần gia hạn', value: `${expiring.length} HĐ`, tone: 'warning' }],
        actionTab: 'tenants',
        actionLabel: 'Mở trang Khách thuê',
        context: { lastMonth: ctx.month, lastYear: ctx.year, lastIntent: 'CONTRACT_EXPIRY' },
      });
    }

    // 15. ROOM PRICES (Rẻ nhất / Đắt nhất / Trung bình)
    if (hasAny(norm, ['re nhat', 'thap nhat', 'dat nhat', 'cao nhat', 'gia trung binh', 'gia thue'])) {
      if (rooms.length === 0) {
        return res.status(200).json({ intent: 'ROOM_PRICES', answer: 'Hiện chưa có dữ liệu phòng trọ.', context: prevContext });
      }
      const sorted = [...rooms].sort((a, b) => (Number(a.price) || 0) - (Number(b.price) || 0));
      const cheapest = sorted[0];
      const priciest = sorted[sorted.length - 1];
      const avg = Math.round(rooms.reduce((s, r) => s + (Number(r.price) || 0), 0) / rooms.length);

      return res.status(200).json({
        intent: 'ROOM_PRICES',
        answer:
          `Mặt bằng giá thuê (${rooms.length} phòng):\n` +
          `• Thấp nhất: ${cheapest.roomNumber || cheapest.title} — ${formatVND(cheapest.price)}/tháng\n` +
          `• Cao nhất: ${priciest.roomNumber || priciest.title} — ${formatVND(priciest.price)}/tháng\n` +
          `• Trung bình: ${formatVND(avg)}/tháng`,
        highlights: [
          { label: 'Thấp nhất', value: formatVND(cheapest.price), tone: 'neutral' },
          { label: 'Trung bình', value: formatVND(avg), tone: 'success' },
        ],
        actionTab: 'rooms',
        actionLabel: 'Mở trang Phòng trọ',
        context: { lastMonth: ctx.month, lastYear: ctx.year, lastIntent: 'ROOM_PRICES' },
      });
    }

    // 16. AVAILABLE ROOMS / FLOOR FILTER / OCCUPANCY
    if (
      hasAny(norm, ['phong trong', 'con trong', 'lap day', 'bao nhieu phong', 'tong so phong']) ||
      floorQuery !== null
    ) {
      const scopeRooms = floorQuery !== null ? rooms.filter((r) => Number(r.floor) === floorQuery) : rooms;
      const available = scopeRooms.filter((r) => r.status === 'available');
      const rented = scopeRooms.filter((r) => r.status === 'rented');
      const occRate = scopeRooms.length > 0 ? Math.round((rented.length / scopeRooms.length) * 100) : 0;
      const scopeTitle = floorQuery !== null ? `tại tầng ${floorQuery}` : 'toàn dãy trọ';

      const availList =
        available.length > 0
          ? `\n• Danh sách trống: ${available.slice(0, 10).map((r) => r.roomNumber || r.title).join(', ')}${available.length > 10 ? '...' : ''}`
          : '';

      return res.status(200).json({
        intent: 'AVAILABLE_ROOMS',
        answer: `Phòng trọ ${scopeTitle} (${scopeRooms.length} phòng — lấp đầy ${occRate}%):\n• Đang cho thuê: ${rented.length} phòng\n• Còn trống: ${available.length} phòng${availList}`,
        highlights: [
          { label: 'Đang thuê', value: `${rented.length}/${scopeRooms.length}`, tone: 'success' },
          { label: 'Còn trống', value: `${available.length} phòng`, tone: available.length > 0 ? 'warning' : 'success' },
        ],
        actionTab: 'rooms',
        actionPayload: available.length > 0 ? { filterStatus: 'available' } : undefined,
        actionLabel: 'Mở trang Phòng trọ',
        context: { lastMonth: ctx.month, lastYear: ctx.year, lastIntent: 'AVAILABLE_ROOMS' },
      });
    }

    // 17. TENANT COUNT
    if (hasAny(norm, ['khach thue', 'nguoi o', 'bao nhieu khach', 'bao nhieu nguoi'])) {
      const activeTenants = tenants.filter((t) => t.status === 'active');
      const totalPeople = activeTenants.reduce((s, t) => s + 1 + (t.roommates?.length || 0), 0);

      return res.status(200).json({
        intent: 'TENANT_COUNT',
        answer: `Dãy trọ hiện có ${activeTenants.length} hợp đồng đang thuê với tổng ${totalPeople} người đang ở.`,
        highlights: [
          { label: 'Hợp đồng', value: `${activeTenants.length} HĐ`, tone: 'neutral' },
          { label: 'Tổng người ở', value: `${totalPeople} người`, tone: 'success' },
        ],
        actionTab: 'tenants',
        actionLabel: 'Mở trang Khách thuê',
        context: { lastMonth: ctx.month, lastYear: ctx.year, lastIntent: 'TENANT_COUNT' },
      });
    }

    // 18. GENERAL OVERVIEW
    if (hasAny(norm, ['tong quan', 'tom tat', 'tinh hinh', 'bao cao nhanh'])) {
      const rented = rooms.filter((r) => r.status === 'rented').length;
      const available = rooms.filter((r) => r.status === 'available').length;
      const paidAmt = periodBills.filter((b) => b.status === 'paid').reduce((s, b) => s + (Number(b.totalAmount) || 0), 0);
      const unpaidBills = periodBills.filter((b) => b.status !== 'paid');
      const unpaidAmt = unpaidBills.reduce((s, b) => s + (Number(b.totalAmount) || 0), 0);
      const pendingApps = appointments.filter((a) => a.status === 'pending').length;

      return res.status(200).json({
        intent: 'OVERVIEW_SUMMARY',
        answer: `Tóm tắt dãy trọ (${periodLabel}):\n• Phòng: ${rented}/${rooms.length} đang thuê (${available} trống)\n• Đã thu: ${formatVND(paidAmt)}\n• Chưa thu: ${formatVND(unpaidAmt)} (${unpaidBills.length} hóa đơn)\n• Lịch hẹn chờ duyệt: ${pendingApps} lịch`,
        highlights: [
          { label: 'Đã thu', value: formatVND(paidAmt), tone: 'success' },
          { label: 'Chưa thu', value: `${unpaidBills.length} HĐ`, tone: unpaidBills.length > 0 ? 'danger' : 'success' },
        ],
        context: { lastMonth: ctx.month, lastYear: ctx.year, lastIntent: 'OVERVIEW_SUMMARY' },
      });
    }

    // LAST CHANCE: Try fuzzy tenant name match if the user simply typed a person's name
    const fallbackTenant = findTenantByNameOrPhone(norm, tenants);
    if (fallbackTenant) {
      const t = fallbackTenant.tenant;
      return res.status(200).json({
        intent: 'TENANT_LOOKUP',
        answer: `${t.name} hiện ở phòng ${t.roomNumber} (${t.phone || 'chưa có SĐT'}) — Giá thuê ${formatVND(t.monthlyRent)}/tháng.`,
        actionTab: 'tenants',
        actionLabel: 'Mở trang Khách thuê',
        context: { lastRoom: normalizeRoomNum(t.roomNumber), lastMonth: ctx.month, lastYear: ctx.year, lastIntent: 'TENANT_LOOKUP' },
      });
    }

    // NATURAL FALLBACK
    return res.status(200).json({
      intent: 'FALLBACK',
      answer:
        'Mình chưa rõ ý câu hỏi này. Bạn có thể hỏi ngắn gọn như:\n' +
        '• "Tháng này còn phòng nào chưa đóng tiền?"\n' +
        '• "So sánh doanh thu tháng này với tháng trước"\n' +
        '• "Phòng nào dùng điện nhiều nhất?"\n' +
        '• "Phòng 101" hoặc "Tìm khách tên Minh"\n' +
        '• "Tổng tiền cọc" hoặc "Ngày mai có mấy lịch hẹn?"',
      context: prevContext,
    });
  } catch (error) {
    console.error('[LandlordAI] Error:', error);
    return res.status(500).json({
      message: 'Không thể xử lý câu hỏi lúc này.',
      error: error.message,
    });
  }
}

module.exports = {
  askLandlordAssistantHandler,
};
