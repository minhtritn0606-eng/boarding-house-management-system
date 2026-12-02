import { NavLink, Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import NotificationBell from './NotificationBell'

export default function Navbar() {
  const { user, isAuthenticated, logout } = useAuth()
  const navigate = useNavigate()

  const handleLogout = () => {
    const wasAdmin = user?.role === 'admin'
    logout()
    navigate(wasAdmin ? '/login' : '/')
  }

  return (
    <nav className="navbar">
      <Link to="/" className="nav-brand">
        <span style={{ fontWeight: 800, letterSpacing: '-0.02em', color: '#2563eb' }}>BoardingHouse</span>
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
      </ul>

      <div className="nav-actions">
        <Link to="/create-room" className="btn-nav-post">
          Đăng tin
        </Link>

        {isAuthenticated && user ? (
          <div className="nav-user-menu">
            <NotificationBell />
            {user.role === 'admin' ? (
              <Link to="/admin" className="nav-user-profile" title="Mở trang Quản trị">
                <img
                  src={user.avatar || `https://api.dicebear.com/7.x/bottts/svg?seed=${user.email}`}
                  alt={user.name}
                  className="nav-avatar"
                />
                <span className="nav-user-name">{user.name} (Admin)</span>
              </Link>
            ) : (
              <Link to="/my-rooms" className="nav-user-profile" title="Quản lý tin đăng của tôi">
                <img
                  src={user.avatar || `https://api.dicebear.com/7.x/bottts/svg?seed=${user.email}`}
                  alt={user.name}
                  className="nav-avatar"
                />
                <span className="nav-user-name">
                  {user.name} {user.role === 'poster' ? '(Người đăng bài)' : ''}
                </span>
              </Link>
            )}
            <button
              type="button"
              onClick={handleLogout}
              className="btn-nav-logout"
              title="Đăng xuất"
            >
              Đăng xuất
            </button>
          </div>
        ) : (
          <Link to="/login" className="btn-nav-login">
            Đăng nhập
          </Link>
        )}
      </div>
    </nav>
  )
}
