import { useEffect, useRef, useState } from 'react'
import { NavLink, Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import NotificationBell from './NotificationBell'
import { getInitials } from './admin/AdminShared'

export default function Navbar() {
  const { user, isAuthenticated, logout } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [menuOpen, setMenuOpen] = useState(false)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const dropdownRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setMenuOpen(false)
    setMobileMenuOpen(false)
  }, [location.pathname])

  useEffect(() => {
    if (!mobileMenuOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [mobileMenuOpen])

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setMenuOpen(false)
      }
    }
    if (menuOpen) {
      document.addEventListener('mousedown', handleClickOutside)
    }
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [menuOpen])

  const handleLogout = () => {
    const wasAdmin = user?.role === 'admin'
    setMenuOpen(false)
    logout()
    navigate(wasAdmin ? '/login' : '/')
  }

  const isAdmin = isAuthenticated && user?.role === 'admin'

  const roleText =
    user?.role === 'admin'
      ? 'Quản trị viên'
      : user?.role === 'poster'
        ? 'Người đăng bài'
        : 'Chủ nhà trọ'

  return (
    <nav className="navbar">
      <div className="navbar-inner">
        <Link to="/" className="nav-brand">
          <span style={{ fontWeight: 800, letterSpacing: '-0.02em', color: '#2563eb' }}>
            BoardingHouse
          </span>
        </Link>

        <ul className="nav-links">
          <li>
            <NavLink to="/" end>
              Trang chủ
            </NavLink>
          </li>
          <li>
            <NavLink to="/rooms">Danh sách phòng</NavLink>
          </li>
          {isAuthenticated && user && (
            <li>
              {user.role === 'admin' ? (
                <NavLink to="/admin">Quản trị</NavLink>
              ) : (
                <NavLink to="/my-rooms">Tin của tôi</NavLink>
              )}
            </li>
          )}
        </ul>

        <div className="nav-actions">
          {isAdmin ? (
            <Link to="/admin" className="btn-nav-post">
              Cổng Quản trị
            </Link>
          ) : (
            <Link to="/create-room" className="btn-nav-post">
              Đăng tin
            </Link>
          )}

          <span className="nav-divider" aria-hidden="true" />

          {isAuthenticated && user ? (
            <div className="nav-user-menu">
              {!isAdmin && <NotificationBell />}

              <div className="nav-user-dropdown" ref={dropdownRef}>
                <button
                  type="button"
                  className={`nav-user-profile ${menuOpen ? 'is-open' : ''}`}
                  onClick={() => setMenuOpen((prev) => !prev)}
                  aria-expanded={menuOpen}
                  aria-haspopup="menu"
                >
                  <span className="nav-avatar nav-avatar-initials" aria-hidden="true">
                    {getInitials(user.name || user.email)}
                  </span>
                  <span className="nav-user-name">{user.name}</span>
                  <svg
                    className={`nav-chevron ${menuOpen ? 'is-open' : ''}`}
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <polyline points="6 9 12 15 18 9" />
                  </svg>
                </button>

                {menuOpen && (
                  <div className="nav-dropdown-menu" role="menu">
                    <div className="nav-dropdown-header">
                      <div className="nav-dropdown-name">{user.name}</div>
                      <div className="nav-dropdown-email">{user.email}</div>
                      <div className="nav-dropdown-role">{roleText}</div>
                    </div>

                    <div className="nav-dropdown-list">
                      {user.role === 'admin' ? (
                        <Link to="/admin" className="nav-dropdown-item" role="menuitem">
                          Cổng Quản trị
                        </Link>
                      ) : (
                        <>
                          <Link to="/my-rooms" className="nav-dropdown-item" role="menuitem">
                            Quản lý tin đăng
                          </Link>
                          <Link to="/settings" className="nav-dropdown-item" role="menuitem">
                            Cài đặt tài khoản
                          </Link>
                        </>
                      )}
                    </div>

                    <div className="nav-dropdown-divider" />

                    <button
                      type="button"
                      className="nav-dropdown-item is-danger"
                      onClick={handleLogout}
                      role="menuitem"
                    >
                      Đăng xuất
                    </button>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <Link to="/login" className="btn-nav-login">
              Đăng nhập
            </Link>
          )}

          {/* Nút mở menu trên màn hình điện thoại (<= 768px) */}
          <button
            type="button"
            className="nav-mobile-toggle"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-expanded={mobileMenuOpen}
            aria-label={mobileMenuOpen ? 'Đóng menu' : 'Mở menu'}
          >
            {mobileMenuOpen ? (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            ) : (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="3" y1="6" x2="21" y2="6" />
                <line x1="3" y1="12" x2="21" y2="12" />
                <line x1="3" y1="18" x2="21" y2="18" />
              </svg>
            )}
          </button>
        </div>
      </div>

      {/* Menu trượt cho màn hình điện thoại */}
      {mobileMenuOpen && (
        <>
          <div className="nav-mobile-backdrop" onClick={() => setMobileMenuOpen(false)} />
          <div className="nav-mobile-drawer" role="dialog" aria-label="Menu điều hướng">
            {isAuthenticated && user && (
              <div className="nav-mobile-user">
                <span
                  className="nav-avatar nav-avatar-initials"
                  style={{ width: '36px', height: '36px', fontSize: '0.84rem' }}
                  aria-hidden="true"
                >
                  {getInitials(user.name || user.email)}
                </span>
                <div style={{ minWidth: 0 }}>
                  <div className="nav-mobile-user-name">{user.name}</div>
                  <div className="nav-mobile-user-role">{roleText}</div>
                </div>
              </div>
            )}

            <div className="nav-mobile-links">
              <NavLink to="/" end className="nav-mobile-link">
                Trang chủ
              </NavLink>
              <NavLink to="/rooms" className="nav-mobile-link">
                Danh sách phòng
              </NavLink>
              {isAuthenticated && user && (
                user.role === 'admin' ? (
                  <NavLink to="/admin" className="nav-mobile-link">
                    Cổng Quản trị
                  </NavLink>
                ) : (
                  <>
                    <NavLink to="/my-rooms" className="nav-mobile-link">
                      Tin của tôi & Lịch hẹn
                    </NavLink>
                    <NavLink to="/settings" className="nav-mobile-link">
                      Cài đặt tài khoản
                    </NavLink>
                  </>
                )
              )}
            </div>

            <div className="nav-mobile-divider" />

            {isAdmin ? (
              <Link to="/admin" className="nav-mobile-cta">
                Về Cổng Quản trị
              </Link>
            ) : (
              <Link to="/create-room" className="nav-mobile-cta">
                Đăng tin mới
              </Link>
            )}

            {isAuthenticated && user ? (
              <button
                type="button"
                className="nav-mobile-secondary is-danger"
                onClick={() => {
                  setMobileMenuOpen(false)
                  handleLogout()
                }}
              >
                Đăng xuất
              </button>
            ) : (
              <Link to="/login" className="nav-mobile-secondary">
                Đăng nhập / Đăng ký
              </Link>
            )}
          </div>
        </>
      )}
    </nav>
  )
}
