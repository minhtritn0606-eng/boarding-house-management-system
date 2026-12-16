const {
  createBill,
  listBills,
  updateBill,
  deleteBill,
} = require('../models/billModel');

const { getPool } = require('../config/database');
const { isAdmin, checkBillOwnership } = require('../utils/ownershipHelper');
const { batchReadMetersWithLocalAI } = require('../services/localAiService');

async function createBillHandler(req, res) {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ message: 'Vui lòng đăng nhập để lập hóa đơn' });
    }
    const pool = await getPool();
    let [landlords] = await pool.query('SELECT id FROM landlords WHERE user_id = ?', [userId]);
    let landlordId;
    if (landlords.length > 0) {
      landlordId = landlords[0].id;
    } else {
      const [lRes] = await pool.query(
        'INSERT INTO landlords (user_id, company_name, address) VALUES (?, ?, ?)',
        [userId, 'Chủ trọ', 'Đà Nẵng']
      );
      landlordId = lRes.insertId;
    }

    const bill = await createBill({
      ...req.body,
      landlordId,
    });
    return res.status(201).json({ message: 'Bill created successfully', bill });
  } catch (error) {
    return res.status(500).json({ message: 'Could not create bill', error: error.message });
  }
}

async function updateBillHandler(req, res) {
  try {
    const billId = Number(req.params.id);
    const ownership = await checkBillOwnership(req, billId);
    if (!ownership.exists) {
      return res.status(404).json({ message: 'Bill not found' });
    }
    if (!ownership.allowed) {
      return res.status(403).json({ message: 'Bạn không có quyền chỉnh sửa hóa đơn này' });
    }

    const updatedBill = await updateBill(billId, req.body);
    return res.status(200).json({ message: 'Bill updated successfully', bill: updatedBill });
  } catch (error) {
    return res.status(500).json({ message: 'Could not update bill', error: error.message });
  }
}

async function deleteBillHandler(req, res) {
  try {
    const billId = Number(req.params.id);
    const ownership = await checkBillOwnership(req, billId);
    if (!ownership.exists) {
      return res.status(404).json({ message: 'Bill not found' });
    }
    if (!ownership.allowed) {
      return res.status(403).json({ message: 'Bạn không có quyền xóa hóa đơn này' });
    }

    await deleteBill(billId);
    return res.status(200).json({ message: 'Bill deleted successfully' });
  } catch (error) {
    return res.status(500).json({ message: 'Could not delete bill', error: error.message });
  }
}

async function listBillsHandler(req, res) {
  try {
    const userId = isAdmin(req) ? (req.query.userId || undefined) : req.user.id;
    const bills = await listBills({ ...req.query, userId });
    return res.status(200).json({ bills });
  } catch (error) {
    return res.status(500).json({ message: 'Could not fetch bills', error: error.message });
  }
}

async function batchScanMetersHandler(req, res) {
  try {
    const images = Array.isArray(req.body?.images) ? req.body.images : [];
    const rooms = Array.isArray(req.body?.rooms) ? req.body.rooms : [];

    if (images.length === 0) {
      return res.status(400).json({ message: 'Vui lòng gửi ít nhất 1 ảnh công tơ điện.' });
    }
    if (images.length > 30) {
      return res.status(400).json({ message: 'Mỗi đợt quét hỗ trợ tối đa 30 ảnh công tơ.' });
    }

    const aiRes = await batchReadMetersWithLocalAI({ images, rooms });
    if (!aiRes) {
      return res.status(200).json({
        modelsReady: false,
        aiOffline: true,
        message: 'Dịch vụ AI cục bộ (ai-service) chưa khởi động. Bạn vẫn có thể chọn phòng và nhập chỉ số trực tiếp.',
        results: images.map((_, idx) => ({
          index: idx,
          matchedRoomId: null,
          matchedRoomNumber: '',
          oldElectric: 0,
          matchType: 'none',
          detectedRoomCode: '',
          roomConfidence: 0,
          detectedReading: null,
          readingRaw: '',
          readingConfidence: 0,
          roomCrop: '',
          meterCrop: '',
          status: 'needs_review',
          warnings: ['AI Service cục bộ chưa chạy — vui lòng chọn phòng và nhập số điện.'],
        })),
      });
    }

    return res.status(200).json(aiRes);
  } catch (error) {
    return res.status(500).json({ message: 'Lỗi khi quét ảnh công tơ hàng loạt', error: error.message });
  }
}

module.exports = {
  createBillHandler,
  updateBillHandler,
  deleteBillHandler,
  listBillsHandler,
  batchScanMetersHandler,
};
