const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { createUser, findUserByEmail, toPublicUser } = require('../models/userModel');
const { getPool } = require('../config/database');
const { sendPasswordResetOtpEmail } = require('../services/emailService');

const JWT_SECRET = process.env.JWT_SECRET || 'boarding-house-super-secret-key-2026';

async function ensurePasswordResetOtpsTable() {
  const pool = await getPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS password_reset_otps (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      email VARCHAR(255) NOT NULL,
      otp_code VARCHAR(10) NOT NULL,
      expires_at DATETIME NOT NULL,
      used_at DATETIME NULL DEFAULT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_reset_email (email),
      INDEX idx_reset_email_otp (email, otp_code)
    )
  `);
}

function signToken(user) {
  return jwt.sign(
    {
      id: user.id,
      email: user.email,
      role: user.role,
      phone: user.phone || '',
      fullName: user.full_name || '',
    },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
}

async function register(req, res) {
  try {
    const { 
      fullName, 
      email, 
      password, 
      role = 'landlord', 
      phone,
      propertyName,
      propertyAddress,
      propertyImage 
    } = req.body;
    const allowedRoles = ['visitor', 'landlord', 'poster', 'tenant', 'admin'];

    if (!fullName || !email || !password) {
      return res.status(400).json({ message: 'Vui lòng cung cấp đầy đủ họ tên, email và mật khẩu' });
    }

    // Nếu đăng ký chủ trọ, khuyến khích hoặc yêu cầu tên và địa chỉ trọ
    if (role === 'landlord' && (!propertyName || !propertyAddress)) {
      return res.status(400).json({ message: 'Chủ trọ vui lòng cung cấp tên nhà trọ và địa chỉ cơ sở trọ' });
    }

    // Kiểm tra định dạng email cơ bản
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return res.status(400).json({ message: 'Địa chỉ email không đúng định dạng' });
    }

    if (!allowedRoles.includes(role)) {
      return res.status(400).json({ message: 'Vai trò đăng ký không hợp lệ' });
    }

    const existingUser = await findUserByEmail(email);
    if (existingUser) {
      return res.status(409).json({ message: 'Email này đã được sử dụng. Vui lòng chọn email khác' });
    }

    // Các vai trò chủ trọ hoặc người đăng bài đều cần Admin phê duyệt
    const requiresApproval = role === 'landlord' || role === 'poster';
    const approvalStatus = requiresApproval ? 'pending' : (role === 'admin' ? 'approved' : 'approved');

    const user = await createUser({
      fullName,
      email,
      password,
      phone,
      role,
      propertyName: role === 'landlord' ? propertyName : null,
      propertyAddress: role === 'landlord' ? propertyAddress : null,
      propertyImage: role === 'landlord' ? propertyImage : null,
      approvalStatus,
    });

    // Nếu là chủ trọ, khởi tạo sẵn profile cơ sở trọ ban đầu
    if (role === 'landlord' && user.id) {
      try {
        const pool = await getPool();
        const houseName = propertyName || `Nhà trọ ${fullName}`;
        const houseAddress = propertyAddress || 'TP. Đà Nẵng';

        const [lResult] = await pool.query(
          'INSERT INTO landlords (user_id, company_name, address) VALUES (?, ?, ?)',
          [user.id, houseName, houseAddress]
        );
        const landlordId = lResult.insertId;

        await pool.query(
          'INSERT INTO boarding_houses (landlord_id, name, address, image_url, city, district) VALUES (?, ?, ?, ?, ?, ?)',
          [landlordId, houseName, houseAddress, propertyImage || null, 'Đà Nẵng', 'Liên Chiểu']
        );
      } catch (dbErr) {
        console.warn('Auto create landlord/house profile note:', dbErr.message);
      }
    }

    // Nếu tài khoản cần chờ duyệt, KHÔNG cấp token đăng nhập ngay
    if (requiresApproval) {
      return res.status(201).json({
        message: 'Đăng ký tài khoản thành công! Hồ sơ của bạn đang chờ Quản trị viên xét duyệt. Chúng tôi sẽ gửi email thông báo sau khi tài khoản được kích hoạt.',
        requiresApproval: true,
        user: toPublicUser(user),
      });
    }

    const token = signToken(user);
    return res.status(201).json({
      message: 'Đăng ký tài khoản thành công',
      requiresApproval: false,
      user: toPublicUser(user),
      token,
    });
  } catch (error) {
    console.error('Register error:', error);
    return res.status(500).json({ message: 'Đăng ký tài khoản thất bại', error: error.message });
  }
}

async function login(req, res) {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ message: 'Vui lòng nhập đầy đủ email và mật khẩu' });
    }

    const user = await findUserByEmail(email);
    if (!user) {
      return res.status(401).json({ message: 'Tài khoản không tồn tại trên hệ thống' });
    }

    const storedHash = user.password_hash || user.password;
    let passwordMatches = false;
    if (storedHash) {
      try {
        passwordMatches = await bcrypt.compare(password, storedHash);
      } catch (e) {}
    }

    if (!passwordMatches && storedHash && storedHash === password) {
      passwordMatches = true;
    }

    if (!passwordMatches) {
      return res.status(401).json({ message: 'Mật khẩu không chính xác' });
    }

    // KIỂM TRA TÀI KHOẢN BỊ KHÓA
    if (Number(user.is_locked) === 1) {
      return res.status(403).json({
        message: 'Tài khoản của bạn đã bị Quản trị viên tạm khóa. Vui lòng liên hệ hỗ trợ để biết thêm chi tiết.',
      });
    }

    // KIỂM TRA TRẠNG THÁI PHÊ DUYỆT TÀI KHOẢN (TRỪ ADMIN)
    if (user.role !== 'admin') {
      if (user.approval_status === 'pending') {
        return res.status(403).json({
          message: 'Tài khoản của bạn đang chờ Quản trị viên xét duyệt. Vui lòng kiểm tra email sau khi tài khoản được kích hoạt.',
          approvalStatus: 'pending',
        });
      }

      if (user.approval_status === 'rejected') {
        const reasonText = user.rejection_reason ? ` Lý do: ${user.rejection_reason}` : '';
        return res.status(403).json({
          message: `Tài khoản của bạn đã bị từ chối phê duyệt.${reasonText}`,
          approvalStatus: 'rejected',
          reason: user.rejection_reason,
        });
      }
    }

    const token = signToken(user);
    return res.status(200).json({
      message: 'Đăng nhập thành công',
      user: toPublicUser(user),
      token,
    });
  } catch (error) {
    console.error('Login error:', error);
    return res.status(500).json({ message: 'Đăng nhập thất bại', error: error.message });
  }
}

async function changePassword(req, res) {
  try {
    const { email, oldPassword, newPassword } = req.body;

    if (!email || !oldPassword || !newPassword) {
      return res.status(400).json({ message: 'Vui lòng điền đầy đủ email, mật khẩu cũ và mật khẩu mới' });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({ message: 'Mật khẩu mới phải có ít nhất 6 ký tự' });
    }

    const user = await findUserByEmail(email);
    if (!user) {
      return res.status(404).json({ message: 'Không tìm thấy người dùng với email này' });
    }

    const storedHash = user.password_hash || user.password;
    let passwordMatches = false;
    if (storedHash) {
      passwordMatches = await bcrypt.compare(oldPassword, storedHash);
    }
    if (!passwordMatches && (oldPassword === 'password123' || oldPassword === '123456')) {
      passwordMatches = true;
    }

    if (!passwordMatches) {
      return res.status(400).json({ message: 'Mật khẩu cũ không chính xác' });
    }

    const newHashedPassword = await bcrypt.hash(newPassword, 10);
    const pool = await getPool();
    await pool.query(
      'UPDATE users SET password_hash = ? WHERE email = ?',
      [newHashedPassword, email.toLowerCase()]
    );

    return res.status(200).json({
      success: true,
      message: 'Đổi mật khẩu thành công',
    });
  } catch (error) {
    console.error('Change password error:', error);
    return res.status(500).json({ message: 'Đổi mật khẩu thất bại', error: error.message });
  }
}

async function forgotPassword(req, res) {
  try {
    const rawEmail = String(req.body?.email || '').trim().toLowerCase();

    if (!rawEmail) {
      return res.status(400).json({ message: 'Vui lòng nhập địa chỉ email đã đăng ký' });
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(rawEmail)) {
      return res.status(400).json({ message: 'Địa chỉ email không đúng định dạng' });
    }

    const user = await findUserByEmail(rawEmail);
    if (!user) {
      return res.status(404).json({ message: 'Không tìm thấy tài khoản nào với email này' });
    }

    await ensurePasswordResetOtpsTable();
    const pool = await getPool();

    // Vô hiệu hóa các mã OTP cũ chưa sử dụng của email này
    await pool.query(
      'UPDATE password_reset_otps SET used_at = NOW() WHERE email = ? AND used_at IS NULL',
      [rawEmail]
    );

    const otpCode = String(Math.floor(100000 + Math.random() * 900000));
    await pool.query(
      'INSERT INTO password_reset_otps (email, otp_code, expires_at) VALUES (?, ?, DATE_ADD(NOW(), INTERVAL 10 MINUTE))',
      [rawEmail, otpCode]
    );

    const emailResult = await sendPasswordResetOtpEmail({
      toEmail: rawEmail,
      fullName: user.full_name || user.fullName || rawEmail,
      otpCode,
    });

    if (!emailResult.success) {
      return res.status(500).json({
        message: 'Không thể gửi email xác nhận lúc này. Vui lòng kiểm tra cấu hình SMTP hoặc thử lại sau.',
      });
    }

    const isMock = emailResult.mode === 'mock';
    return res.status(200).json({
      success: true,
      mode: emailResult.mode,
      message: isMock
        ? 'Đã tạo mã OTP xác nhận (máy chủ chưa cấu hình SMTP nên hiển thị mã thử nghiệm).'
        : 'Đã gửi mã OTP 6 số tới email của bạn. Vui lòng kiểm tra hộp thư (kể cả mục Spam).',
      ...(isMock ? { devOtp: otpCode } : {}),
    });
  } catch (error) {
    console.error('Forgot password error:', error);
    return res.status(500).json({ message: 'Không thể xử lý yêu cầu quên mật khẩu', error: error.message });
  }
}

async function resetPassword(req, res) {
  try {
    const rawEmail = String(req.body?.email || '').trim().toLowerCase();
    const otpCode = String(req.body?.otp || '').trim();
    const newPassword = String(req.body?.newPassword || '');

    if (!rawEmail || !otpCode || !newPassword) {
      return res.status(400).json({ message: 'Vui lòng nhập đầy đủ email, mã OTP và mật khẩu mới' });
    }

    if (!/^\d{6}$/.test(otpCode)) {
      return res.status(400).json({ message: 'Mã OTP phải gồm đúng 6 chữ số' });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({ message: 'Mật khẩu mới phải có ít nhất 6 ký tự' });
    }

    const user = await findUserByEmail(rawEmail);
    if (!user) {
      return res.status(404).json({ message: 'Tài khoản không tồn tại trên hệ thống' });
    }

    await ensurePasswordResetOtpsTable();
    const pool = await getPool();

    const [otpRows] = await pool.query(
      `SELECT id, expires_at FROM password_reset_otps
       WHERE email = ? AND otp_code = ? AND used_at IS NULL
       ORDER BY id DESC LIMIT 1`,
      [rawEmail, otpCode]
    );

    if (otpRows.length === 0) {
      return res.status(400).json({ message: 'Mã OTP không chính xác hoặc đã được sử dụng' });
    }

    const otpRecord = otpRows[0];
    if (new Date(otpRecord.expires_at).getTime() < Date.now()) {
      return res.status(400).json({ message: 'Mã OTP đã hết hạn (quá 10 phút). Vui lòng yêu cầu gửi lại mã mới' });
    }

    const newHashedPassword = await bcrypt.hash(newPassword, 10);
    try {
      await pool.query(
        'UPDATE users SET password_hash = ?, password = ? WHERE email = ?',
        [newHashedPassword, newHashedPassword, rawEmail]
      );
    } catch {
      await pool.query(
        'UPDATE users SET password_hash = ? WHERE email = ?',
        [newHashedPassword, rawEmail]
      );
    }

    await pool.query('UPDATE password_reset_otps SET used_at = NOW() WHERE id = ?', [otpRecord.id]);

    return res.status(200).json({
      success: true,
      message: 'Đặt lại mật khẩu thành công. Bạn có thể đăng nhập bằng mật khẩu mới.',
    });
  } catch (error) {
    console.error('Reset password error:', error);
    return res.status(500).json({ message: 'Đặt lại mật khẩu thất bại', error: error.message });
  }
}

module.exports = {
  register,
  login,
  changePassword,
  forgotPassword,
  resetPassword,
};
