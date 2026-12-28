import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { authApi } from '../services/api'
import { getInitials } from '../components/admin/AdminShared'
import PasswordEyeIcon from '../components/PasswordEyeIcon'

type SettingsTab = 'profile' | 'security' | 'account'

export default function SettingsPage() {
  const { user, isAuthenticated, updateProfile, logout } = useAuth()
  const { showToast } = useToast()
  const navigate = useNavigate()

  const [activeTab, setActiveTab] = useState<SettingsTab>('profile')

  // 1. Hồ sơ cá nhân
  const [fullName, setFullName] = useState(user?.name || '')
  const [phone, setPhone] = useState(user?.phone || '')
  const [savingProfile, setSavingProfile] = useState(false)

  // 2. Đổi mật khẩu
  const [oldPassword, setOldPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showOldPassword, setShowOldPassword] = useState(false)
  const [showNewPassword, setShowNewPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [savingPassword, setSavingPassword] = useState(false)
  const [passwordError, setPasswordError] = useState('')

  useEffect(() => {
    setFullName(user?.name || '')
    setPhone(user?.phone || '')
  }, [user?.name, user?.phone])

  if (!isAuthenticated || !user) {
    return (
      <div className="auth-required-box">
        <div className="auth-required-content">
          <h2>Yêu cầu Đăng nhập</h2>
          <p>Vui lòng đăng nhập để truy cập trang cài đặt tài khoản của bạn.</p>
          <div className="auth-required-actions">
            <Link to="/login" state={{ from: { pathname: '/settings' } }} className="btn-primary">
              Đăng nhập ngay
            </Link>
            <Link to="/" className="btn-secondary">
              Về Trang chủ
            </Link>
          </div>
        </div>
      </div>
    )
  }

  const roleLabel =
    user.role === 'admin'
      ? 'Quản trị viên'
      : user.role === 'poster'
        ? 'Người đăng bài'
        : 'Chủ nhà trọ'

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!fullName.trim()) {
      showToast({
        type: 'error',
        title: 'Thiếu thông tin',
        message: 'Họ và tên không được để trống.',
      })
      return
    }

    setSavingProfile(true)
    const res = await updateProfile({ name: fullName.trim(), phone: phone.trim() })
    setSavingProfile(false)

    if (res.success) {
      showToast({
        type: 'success',
        title: 'Đã lưu thay đổi',
        message: res.message || 'Cập nhật hồ sơ cá nhân thành công.',
      })
    } else {
      showToast({
        type: 'error',
        title: 'Cập nhật thất bại',
        message: res.error || 'Không thể lưu thay đổi lúc này.',
      })
    }
  }

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault()
    setPasswordError('')

    if (!oldPassword || !newPassword || !confirmPassword) {
      setPasswordError('Vui lòng nhập đầy đủ các trường mật khẩu.')
      return
    }
    if (newPassword.length < 8) {
      setPasswordError('Mật khẩu mới phải có ít nhất 8 ký tự.')
      return
    }
    if (/\s/.test(newPassword)) {
      setPasswordError('Mật khẩu mới không được chứa khoảng trắng.')
      return
    }
    if (!/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
      setPasswordError('Mật khẩu mới phải bao gồm ít nhất 1 chữ cái và 1 chữ số.')
      return
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('Xác nhận mật khẩu mới chưa khớp.')
      return
    }

    setSavingPassword(true)
    try {
      await authApi.changePassword({
        email: user.email,
        oldPassword,
        newPassword,
      })
      setOldPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setShowOldPassword(false)
      setShowNewPassword(false)
      setShowConfirmPassword(false)
      showToast({
        type: 'success',
        title: 'Đổi mật khẩu thành công',
        message: 'Mật khẩu mới đã được áp dụng cho tài khoản của bạn.',
      })
    } catch (err: any) {
      const msg = err?.message || 'Không thể đổi mật khẩu. Vui lòng kiểm tra lại mật khẩu hiện tại.'
      setPasswordError(msg)
      showToast({
        type: 'error',
        title: 'Đổi mật khẩu thất bại',
        message: msg,
      })
    } finally {
      setSavingPassword(false)
    }
  }

  const handleLogout = () => {
    logout()
    navigate('/login', { replace: true })
  }

  return (
    <div className="settings-page-container">
      <div className="settings-page-header">
        <div>
          <h1>Cài đặt tài khoản</h1>
          <p>Quản lý thông tin hồ sơ, bảo mật mật khẩu và phiên đăng nhập của bạn</p>
        </div>
        <Link to="/my-rooms" className="my-action-btn">
          Quay lại Quản lý tin đăng
        </Link>
      </div>

      <div className="settings-layout">
        {/* Sidebar điều hướng tối giản */}
        <aside className="settings-sidebar">
          <div className="settings-user-brief">
            <div className="settings-avatar settings-avatar-initials" aria-hidden="true">
              {getInitials(user.name || user.email)}
            </div>
            <div style={{ minWidth: 0 }}>
              <div className="settings-user-name">{user.name}</div>
              <div className="settings-user-email">{user.email}</div>
            </div>
          </div>

          <nav className="settings-nav">
            <button
              type="button"
              className={`settings-nav-item ${activeTab === 'profile' ? 'active' : ''}`}
              onClick={() => setActiveTab('profile')}
            >
              Hồ sơ cá nhân
            </button>
            <button
              type="button"
              className={`settings-nav-item ${activeTab === 'security' ? 'active' : ''}`}
              onClick={() => setActiveTab('security')}
            >
              Mật khẩu & Bảo mật
            </button>
            <button
              type="button"
              className={`settings-nav-item ${activeTab === 'account' ? 'active' : ''}`}
              onClick={() => setActiveTab('account')}
            >
              Tài khoản & Phiên
            </button>
          </nav>
        </aside>

        {/* Nội dung chính */}
        <section className="settings-main-card">
          {activeTab === 'profile' && (
            <form onSubmit={handleSaveProfile} className="settings-form">
              <div className="settings-section-head">
                <h2>Hồ sơ cá nhân</h2>
                <p>Thông tin này sẽ được dùng làm tên và số điện thoại liên hệ mặc định khi bạn đăng bài phòng trọ.</p>
              </div>

              <div className="settings-field">
                <label htmlFor="settings-name">Họ và tên</label>
                <input
                  id="settings-name"
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                />
              </div>

              <div className="settings-field">
                <label htmlFor="settings-phone">Số điện thoại liên hệ</label>
                <input
                  id="settings-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </div>

              <div className="settings-field-row">
                <div className="settings-field">
                  <label htmlFor="settings-email">Email đăng nhập</label>
                  <input id="settings-email" type="email" value={user.email} disabled />
                </div>

                <div className="settings-field">
                  <label htmlFor="settings-role">Vai trò tài khoản</label>
                  <input id="settings-role" type="text" value={roleLabel} disabled />
                </div>
              </div>

              <div className="settings-form-actions">
                <button type="submit" className="btn-primary settings-submit-btn" disabled={savingProfile}>
                  {savingProfile ? 'Đang lưu...' : 'Lưu thay đổi'}
                </button>
              </div>
            </form>
          )}

          {activeTab === 'security' && (
            <form onSubmit={handleChangePassword} className="settings-form">
              <div className="settings-section-head">
                <h2>Đổi mật khẩu</h2>
                <p>Sử dụng mật khẩu tối thiểu 8 ký tự (gồm chữ cái và chữ số, không chứa khoảng trắng) để bảo vệ tài khoản.</p>
              </div>

              {passwordError && <div className="settings-error-box">{passwordError}</div>}

              <div className="settings-field">
                <label htmlFor="settings-old-pass">Mật khẩu hiện tại</label>
                <div className="password-input-wrap">
                  <input
                    id="settings-old-pass"
                    type={showOldPassword ? 'text' : 'password'}
                    value={oldPassword}
                    onChange={(e) => setOldPassword(e.target.value)}
                    required
                  />
                  {oldPassword.length > 0 && (
                    <button
                      type="button"
                      className="password-toggle-btn"
                      onClick={() => setShowOldPassword((prev) => !prev)}
                      title={showOldPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                      aria-label={showOldPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                    >
                      <PasswordEyeIcon visible={showOldPassword} />
                    </button>
                  )}
                </div>
              </div>

              <div className="settings-field">
                <label htmlFor="settings-new-pass">Mật khẩu mới</label>
                <div className="password-input-wrap">
                  <input
                    id="settings-new-pass"
                    type={showNewPassword ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    required
                  />
                  {newPassword.length > 0 && (
                    <button
                      type="button"
                      className="password-toggle-btn"
                      onClick={() => setShowNewPassword((prev) => !prev)}
                      title={showNewPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                      aria-label={showNewPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                    >
                      <PasswordEyeIcon visible={showNewPassword} />
                    </button>
                  )}
                </div>
              </div>

              <div className="settings-field">
                <label htmlFor="settings-confirm-pass">Nhập lại mật khẩu mới</label>
                <div className="password-input-wrap">
                  <input
                    id="settings-confirm-pass"
                    type={showConfirmPassword ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    required
                  />
                  {confirmPassword.length > 0 && (
                    <button
                      type="button"
                      className="password-toggle-btn"
                      onClick={() => setShowConfirmPassword((prev) => !prev)}
                      title={showConfirmPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                      aria-label={showConfirmPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                    >
                      <PasswordEyeIcon visible={showConfirmPassword} />
                    </button>
                  )}
                </div>
              </div>

              <div className="settings-form-actions">
                <button type="submit" className="btn-primary settings-submit-btn" disabled={savingPassword}>
                  {savingPassword ? 'Đang cập nhật...' : 'Cập nhật mật khẩu'}
                </button>
              </div>
            </form>
          )}

          {activeTab === 'account' && (
            <div className="settings-form">
              <div className="settings-section-head">
                <h2>Tài khoản & Phiên đăng nhập</h2>
                <p>Tổng quan trạng thái kích hoạt và thao tác đăng xuất khỏi thiết bị hiện tại.</p>
              </div>

              <div className="settings-info-list">
                <div className="settings-info-row">
                  <span className="settings-info-label">Trạng thái tài khoản</span>
                  <span className="my-status-pill is-available">
                    <span className="dot" />
                    Đang hoạt động
                  </span>
                </div>
                <div className="settings-info-row">
                  <span className="settings-info-label">Loại tài khoản</span>
                  <strong className="settings-info-val">{roleLabel}</strong>
                </div>
                <div className="settings-info-row">
                  <span className="settings-info-label">Email định danh</span>
                  <strong className="settings-info-val">{user.email}</strong>
                </div>
              </div>

              <div className="settings-danger-box">
                <div>
                  <div className="settings-danger-title">Đăng xuất tài khoản</div>
                  <div className="settings-danger-desc">
                    Kết thúc phiên làm việc hiện tại trên trình duyệt này. Bạn có thể đăng nhập lại bất cứ lúc nào.
                  </div>
                </div>
                <button type="button" className="my-action-btn is-danger" onClick={handleLogout}>
                  Đăng xuất
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
