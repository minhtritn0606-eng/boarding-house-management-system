const {
  createHouse,
  listAllHouses,
  updateHouse,
  deleteHouse,
  getHouseUtilitySettings,
  saveHouseUtilitySettings,
} = require('../models/houseModel');
const { getPool } = require('../config/database');
const { resolveValidUser, ensureLandlordRecord } = require('../utils/userResolver');
const { isAdmin, checkHouseOwnership } = require('../utils/ownershipHelper');
const { extractDaNangDistrict } = require('../utils/districtHelper');

async function listHousesHandler(req, res) {
  try {
    const filters = isAdmin(req)
      ? {
          userId: req.query.userId ? Number(req.query.userId) : undefined,
          landlordId: req.query.landlordId ? Number(req.query.landlordId) : undefined,
        }
      : { userId: req.user.id };

    const houses = await listAllHouses(filters);
    return res.status(200).json({ houses });
  } catch (error) {
    return res.status(500).json({ message: 'Could not fetch houses', error: error.message });
  }
}

async function createHouseHandler(req, res) {
  try {
    const { name, address, city, district, description } = req.body;

    if (!name || !address || !city) {
      return res.status(400).json({ message: 'name, address, and city are required' });
    }

    const pool = await getPool();
    const currentUser = await resolveValidUser(pool, req.user);
    if (!currentUser) {
      return res.status(401).json({ message: 'Tài khoản không tồn tại hoặc phiên đăng nhập đã hết hạn' });
    }
    const userId = currentUser.id;

    const landlordId = await ensureLandlordRecord(pool, {
      userId,
      companyName: currentUser.full_name || 'Chủ trọ',
      address,
    });

    const resolvedDistrict = district || extractDaNangDistrict(address);
    const house = await createHouse({
      landlordId,
      name,
      address,
      city,
      district: resolvedDistrict,
      description,
    });
    return res.status(201).json({ message: 'House created successfully', house });
  } catch (error) {
    return res.status(500).json({ message: 'Could not create house', error: error.message });
  }
}

async function updateHouseHandler(req, res) {
  try {
    const houseId = Number(req.params.id);
    const ownership = await checkHouseOwnership(req, houseId);
    if (!ownership.exists) {
      return res.status(404).json({ message: 'House not found' });
    }
    if (!ownership.allowed) {
      return res.status(403).json({ message: 'Bạn không có quyền chỉnh sửa nhà trọ này' });
    }

    const updatedHouse = await updateHouse(houseId, req.body);
    return res.status(200).json({ message: 'House updated successfully', house: updatedHouse });
  } catch (error) {
    return res.status(500).json({ message: 'Could not update house', error: error.message });
  }
}

async function deleteHouseHandler(req, res) {
  try {
    const houseId = Number(req.params.id);
    const ownership = await checkHouseOwnership(req, houseId);
    if (!ownership.exists) {
      return res.status(404).json({ message: 'House not found' });
    }
    if (!ownership.allowed) {
      return res.status(403).json({ message: 'Bạn không có quyền xóa nhà trọ này' });
    }

    const pool = await getPool();
    const [houseRows] = await pool.query(
      'SELECT id, landlord_id FROM boarding_houses WHERE id = ? LIMIT 1',
      [houseId]
    );
    if (houseRows.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy cơ sở nhà trọ' });
    }

    const landlordId = houseRows[0].landlord_id;
    const [countRows] = await pool.query(
      'SELECT COUNT(*) AS total FROM boarding_houses WHERE landlord_id = ?',
      [landlordId]
    );
    if (Number(countRows[0]?.total || 0) <= 1) {
      return res.status(400).json({
        message: 'Không thể xóa dãy trọ duy nhất còn lại của tài khoản.',
      });
    }

    const [activeCheck] = await pool.query(
      `SELECT
         (SELECT COUNT(*) FROM rooms WHERE boarding_house_id = ? AND status = 'rented') AS rented_rooms,
         (SELECT COUNT(*) FROM contracts c
          JOIN rooms r ON c.room_id = r.id
          WHERE r.boarding_house_id = ? AND c.status = 'active') AS active_contracts`,
      [houseId, houseId]
    );
    const rentedRooms = Number(activeCheck[0]?.rented_rooms || 0);
    const activeContracts = Number(activeCheck[0]?.active_contracts || 0);
    if (rentedRooms > 0 || activeContracts > 0) {
      return res.status(400).json({
        message:
          'Không thể xóa dãy trọ đang có phòng cho thuê hoặc hợp đồng còn hiệu lực. Vui lòng kết thúc hợp đồng trước.',
      });
    }

    await deleteHouse(houseId);
    return res.status(200).json({ message: 'Đã xóa dãy trọ thành công' });
  } catch (error) {
    return res.status(500).json({ message: 'Could not delete house', error: error.message });
  }
}

async function getHouseUtilitiesHandler(req, res) {
  try {
    const houseId = Number(req.params.id) || 1;
    const ownership = await checkHouseOwnership(req, houseId);
    if (!ownership.exists) {
      return res.status(404).json({ message: 'House not found' });
    }
    if (!ownership.allowed) {
      return res.status(403).json({ message: 'Bạn không có quyền xem đơn giá nhà trọ này' });
    }
    const settings = await getHouseUtilitySettings(houseId);
    return res.status(200).json({ settings });
  } catch (error) {
    return res.status(500).json({ message: 'Could not fetch utility settings', error: error.message });
  }
}

async function saveHouseUtilitiesHandler(req, res) {
  try {
    const houseId = Number(req.params.id) || 1;
    const ownership = await checkHouseOwnership(req, houseId);
    if (!ownership.exists) {
      return res.status(404).json({ message: 'House not found' });
    }
    if (!ownership.allowed) {
      return res.status(403).json({ message: 'Bạn không có quyền cập nhật đơn giá nhà trọ này' });
    }
    const settings = await saveHouseUtilitySettings(houseId, req.body);
    return res.status(200).json({ message: 'Cập nhật đơn giá thành công', settings });
  } catch (error) {
    return res.status(500).json({ message: 'Could not save utility settings', error: error.message });
  }
}

module.exports = {
  createHouseHandler,
  updateHouseHandler,
  deleteHouseHandler,
  listHousesHandler,
  getHouseUtilitiesHandler,
  saveHouseUtilitiesHandler,
};
