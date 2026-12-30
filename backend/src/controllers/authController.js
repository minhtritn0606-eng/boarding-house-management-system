const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { createUser, findUserByEmail, toPublicUser } = require('../models/userModel');
const { getPool } = require('../config/database');
const { sendPasswordResetOtpEmail } = require('../services/emailService');

const JWT_SECRET = process.env.JWT_SECRET || 'boarding-house-super-secret-key-2026';

// Lưu mã OTP quên mật khẩu tạm thời trong RAM (hết hạn sau 10 phút, dùng 1 lần)
const OTP_TTL_MS = 10 * 60 * 1000;
const passwordResetOtpStore = new Map();

function pruneExpiredOtps() {
  const now = Date.now();
  for (const [email, entry] of passwordResetOtpStore.entries()) {
    if (entry.expiresAt <= now) {
      passwordResetOtpStore.delete(email);
    }
  }
}

function validatePasswordPolicy(rawPassword, label = 'Mật khẩu') {
  const pwd = String(rawPassword || '');
  if (pwd.length < 8) {
    return `${label} phải có ít nhất 8 ký tự`;
  }
  if (/\s/.test(pwd)) {
    return `${label} không được chứa khoảng trắng`;
  }
  if (!/[A-Za-z]/.test(pwd) || !/\d/.test(pwd)) {
    return `${label} phải bao gồm ít nhất 1 chữ cái và 1 chữ số`;
  }
  return null;
}

function signToken(user, expiresIn = '7d') {
  return jwt.sign(
    {
      id: user.id,
      email: user.email,
      role: user.role,
      phone: user.phone || '',
      fullName: user.full_name || user.fullName || '',
    },
    JWT_SECRET,
    { expiresIn }
  );
}

async function register(req, res) {
  try {
    const { 
      fullName, 
      email, 
      password, 
      confirmPassword,
      role = 'landlord', 
      phone,
      propertyName,
      propertyAddress,
      propertyImage 
    } = req.body;
    // Chỉ cho phép đăng ký công khai các vai trò hợp lệ (tuyệt đối không cho tự đăng ký admin)
    const allowedRoles = ['landlord', 'poster'];

    if (!fullName || !email || !password) {
      return res.status(400).json({ message: 'Vui lòng cung cấp đầy đủ họ tên, email và mật khẩu' });
    }

    const passwordError = validatePasswordPolicy(password, 'Mật khẩu');
    if (passwordError) {
      return res.status(400).json({ message: passwordError });
    }

    if (confirmPassword !== undefined && String(confirmPassword) !== String(password)) {
      return res.status(400).json({ message: 'Mật khẩu nhập lại không khớp' });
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
    const approvalStatus = requiresApproval ? 'pending' : 'approved';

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

    // Lưu ý: createUser đã tự khởi tạo bản ghi landlords + boarding_houses cho role='landlord' (tránh chèn trùng lặp)

    // Nếu tài khoản cần chờ duyệt, KHÔNG cấp token đăng nhập ngay
    if (requiresApproval) {
      const { emitToAdmins } = require('../services/realtimeService');
      emitToAdmins('admin_notification', {
        category: 'user_registration',
        userId: user.id,
      });
      return res.status(201).json({
        message: 'Đăng ký tài khoản thành công! Hồ sơ của bạn đang chờ Quản trị viên xét duyệt. Chúng tôi sẽ gửi email thông báo sau khi tài khoản được kích hoạt.',
        requiresApproval: true,
        user: toPublicUser(user),
      });
    }

    const tokenTtl = req.body?.clientType === 'mobile' ? '365d' : '7d';
    const token = signToken(user, tokenTtl);
    return res.status(201).json({
      message: 'Đăng ký tài khoản thành công',
      requiresApproval: false,
      user: toPublicUser(user),
      token,
    });
  } catch (error) {
    if (error && (error.code === 'ER_DUP_ENTRY' || error.errno === 1062)) {
      return res.status(409).json({ message: 'Email này đã được sử dụng. Vui lòng chọn email khác' });
    }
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

    // Chỉ cho phép đối chiếu mật khẩu plain-text cho dữ liệu cũ khi bật rõ biến môi trường ALLOW_PLAINTEXT_PASSWORD=true
    if (
      !passwordMatches &&
      process.env.ALLOW_PLAINTEXT_PASSWORD === 'true' &&
      storedHash &&
      storedHash === password
    ) {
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

    const tokenTtl = req.body?.clientType === 'mobile' ? '365d' : '7d';
    const token = signToken(user, tokenTtl);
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
    const { oldPassword, newPassword } = req.body;
    const targetEmail = req.user?.email;

    if (!targetEmail) {
      return res.status(401).json({ message: 'Vui lòng đăng nhập để đổi mật khẩu' });
    }

    if (!oldPassword || !newPassword) {
      return res.status(400).json({ message: 'Vui lòng điền đầy đủ mật khẩu cũ và mật khẩu mới' });
    }

    const newPasswordError = validatePasswordPolicy(newPassword, 'Mật khẩu mới');
    if (newPasswordError) {
      return res.status(400).json({ message: newPasswordError });
    }

    const user = await findUserByEmail(targetEmail);
    if (!user) {
      return res.status(404).json({ message: 'Không tìm thấy tài khoản người dùng' });
    }

    const storedHash = user.password_hash || user.password;
    let passwordMatches = false;
    if (storedHash) {
      try {
        passwordMatches = await bcrypt.compare(oldPassword, storedHash);
      } catch (e) {}
    }

    if (!passwordMatches) {
      return res.status(400).json({ message: 'Mật khẩu cũ không chính xác' });
    }

    const newHashedPassword = await bcrypt.hash(newPassword, 10);
    const pool = await getPool();
    await pool.query(
      'UPDATE users SET password_hash = ? WHERE LOWER(email) = ?',
      [newHashedPassword, targetEmail.toLowerCase()]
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

    pruneExpiredOtps();

    const otpCode = String(Math.floor(100000 + Math.random() * 900000));
    passwordResetOtpStore.set(rawEmail, {
      otpCode,
      expiresAt: Date.now() + OTP_TTL_MS,
    });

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

    const newPasswordError = validatePasswordPolicy(newPassword, 'Mật khẩu mới');
    if (newPasswordError) {
      return res.status(400).json({ message: newPasswordError });
    }

    const user = await findUserByEmail(rawEmail);
    if (!user) {
      return res.status(404).json({ message: 'Tài khoản không tồn tại trên hệ thống' });
    }

    pruneExpiredOtps();
    const otpRecord = passwordResetOtpStore.get(rawEmail);

    if (!otpRecord || otpRecord.otpCode !== otpCode) {
      return res.status(400).json({ message: 'Mã OTP không chính xác hoặc đã được sử dụng' });
    }

    if (otpRecord.expiresAt < Date.now()) {
      passwordResetOtpStore.delete(rawEmail);
      return res.status(400).json({ message: 'Mã OTP đã hết hạn (quá 10 phút). Vui lòng yêu cầu gửi lại mã mới' });
    }

    const pool = await getPool();
    const newHashedPassword = await bcrypt.hash(newPassword, 10);
    await pool.query(
      'UPDATE users SET password_hash = ? WHERE LOWER(email) = ?',
      [newHashedPassword, rawEmail]
    );

    // Xóa mã OTP ngay sau khi sử dụng thành công
    passwordResetOtpStore.delete(rawEmail);

    return res.status(200).json({
      success: true,
      message: 'Đặt lại mật khẩu thành công. Bạn có thể đăng nhập bằng mật khẩu mới.',
    });
  } catch (error) {
    console.error('Reset password error:', error);
    return res.status(500).json({ message: 'Đặt lại mật khẩu thất bại', error: error.message });
  }
}

async function updateProfile(req, res) {
  try {
    const userId = req.user?.id;
    const targetEmail = req.user?.email;
    if (!userId && !targetEmail) {
      return res.status(401).json({ message: 'Vui lòng đăng nhập để cập nhật hồ sơ' });
    }

    const fullName = req.body.fullName !== undefined ? String(req.body.fullName).trim() : undefined;
    const phone = req.body.phone !== undefined ? String(req.body.phone).trim() : undefined;

    if (fullName !== undefined && !fullName) {
      return res.status(400).json({ message: 'Họ tên không được để trống' });
    }

    const pool = await getPool();
    const fields = [];
    const values = [];
    if (fullName !== undefined) {
      fields.push('full_name = ?');
      values.push(fullName);
    }
    if (phone !== undefined) {
      fields.push('phone = ?');
      values.push(phone || null);
    }

    if (fields.length > 0) {
      if (userId) {
        values.push(userId);
        await pool.query(`UPDATE users SET ${fields.join(', ')} WHERE id = ?`, values);
      } else {
        values.push(targetEmail.toLowerCase());
        await pool.query(`UPDATE users SET ${fields.join(', ')} WHERE LOWER(email) = ?`, values);
      }
    }

    const updatedUser = targetEmail ? await findUserByEmail(targetEmail) : null;
    return res.status(200).json({
      success: true,
      message: 'Cập nhật hồ sơ thành công',
      user: updatedUser ? toPublicUser(updatedUser) : { id: userId, email: targetEmail, fullName, phone },
    });
  } catch (error) {
    console.error('Update profile error:', error);
    return res.status(500).json({ message: 'Không thể cập nhật hồ sơ', error: error.message });
  }
}

module.exports = {
  register,
  login,
  changePassword,
  forgotPassword,
  resetPassword,
  updateProfile,
};
