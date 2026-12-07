import { useEffect } from 'react'
import './App.css'
import { BrowserRouter, Routes, Route, Link, useLocation } from 'react-router-dom'
import { AuthProvider } from './context/AuthContext'
import { RoomProvider } from './context/RoomContext'
import { ToastProvider } from './context/ToastContext'
import Navbar from './components/Navbar'
import Footer from './components/Footer'
import HomePage from './pages/HomePage'
import ListingPage from './pages/ListingPage'
import DetailPage from './pages/DetailPage'
import LoginPage from './pages/LoginPage'
import CreateRoomPage from './pages/CreateRoomPage'
import EditRoomPage from './pages/EditRoomPage'
import MyRoomsPage from './pages/MyRoomsPage'
import SettingsPage from './pages/SettingsPage'
import NotificationsPage from './pages/NotificationsPage'
import AdminDashboardPage from './pages/AdminDashboardPage'
import ChatBot from './components/ChatBot'

function ScrollToTop() {
  const { pathname } = useLocation()

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
  }, [pathname])

  return null
}

function UserLayout() {
  const location = useLocation()
  const isNotificationsPage = location.pathname.startsWith('/notifications')
  const isAuthPage = location.pathname === '/login'

  return (
    <div className={`app-shell ${isNotificationsPage ? 'app-shell--fixed' : ''}`}>
      <Navbar />
      <div
        className={`container ${isNotificationsPage ? 'container--fixed' : ''} ${isAuthPage ? 'container--auth' : ''}`}
      >
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/rooms" element={<ListingPage />} />
          <Route path="/rooms/:id" element={<DetailPage />} />
          <Route path="/rooms/:id/edit" element={<EditRoomPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/create-room" element={<CreateRoomPage />} />
          <Route path="/my-rooms" element={<MyRoomsPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/notifications" element={<NotificationsPage />} />
          <Route
            path="*"
            element={
              <div className="empty-state" style={{ margin: '40px auto', maxWidth: '520px' }}>
                <h3>Không tìm thấy trang (404)</h3>
                <p>Đường dẫn bạn truy cập không tồn tại hoặc đã bị thay đổi.</p>
                <Link to="/" className="btn-primary" style={{ display: 'inline-block', marginTop: '12px' }}>
                  Về Trang chủ
                </Link>
              </div>
            }
          />
        </Routes>
      </div>
      {!isNotificationsPage && !isAuthPage && <Footer />}
      {/* 💬 Trợ Lý Chatbot AI nổi trên tất cả các trang người dùng */}
      <ChatBot />
    </div>
  )
}

export default function App() {
  return (
    <AuthProvider>
      <RoomProvider>
        <ToastProvider>
          <BrowserRouter>
            {/* 🔝 Tự động cuộn lên đầu trang mỗi khi chuyển trang / bấm vào xem chi tiết phòng */}
            <ScrollToTop />
            <Routes>
              {/* 🛡️ Trang Admin độc lập với giao diện riêng biệt toàn màn hình */}
              <Route path="/admin" element={<AdminDashboardPage />} />

              {/* 🌐 Các trang công khai dành cho Người tìm trọ & Chủ trọ */}
              <Route path="*" element={<UserLayout />} />
            </Routes>
          </BrowserRouter>
        </ToastProvider>
      </RoomProvider>
    </AuthProvider>
  )
}
