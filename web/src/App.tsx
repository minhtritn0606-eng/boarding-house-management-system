import { lazy, Suspense, useEffect } from 'react'
import './App.css'
import { BrowserRouter, Routes, Route, Link, Navigate, useLocation } from 'react-router-dom'
import { AuthProvider, useAuth } from './context/AuthContext'
import { RoomProvider } from './context/RoomContext'
import { ToastProvider } from './context/ToastContext'
import { SavedRoomsProvider } from './context/SavedRoomsContext'
import Navbar from './components/Navbar'
import Footer from './components/Footer'
import CompareRoomsModal, { CompareFloatingBar } from './components/CompareRoomsModal'
import HomePage from './pages/HomePage'

// Tách chunk theo trang (Code Splitting) để giảm dung lượng tải ban đầu
const ListingPage = lazy(() => import('./pages/ListingPage'))
const DetailPage = lazy(() => import('./pages/DetailPage'))
const LoginPage = lazy(() => import('./pages/LoginPage'))
const CreateRoomPage = lazy(() => import('./pages/CreateRoomPage'))
const EditRoomPage = lazy(() => import('./pages/EditRoomPage'))
const MyRoomsPage = lazy(() => import('./pages/MyRoomsPage'))
const SettingsPage = lazy(() => import('./pages/SettingsPage'))
const NotificationsPage = lazy(() => import('./pages/NotificationsPage'))
const AdminDashboardPage = lazy(() => import('./pages/AdminDashboardPage'))
const DefenseDocsPage = lazy(() => import('./pages/DefenseDocsPage'))
const LovePage = lazy(() => import('./pages/LovePage'))
const ChatBot = lazy(() => import('./components/ChatBot'))

function PageFallback() {
  return (
    <div
      style={{
        minHeight: '45vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        color: '#64748b',
        fontSize: '0.9rem',
        fontWeight: 500,
      }}
    >
      Đang tải giao diện...
    </div>
  )
}

function ScrollToTop() {
  const { pathname } = useLocation()

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
  }, [pathname])

  return null
}

function DocumentTitleManager() {
  const { pathname } = useLocation()

  useEffect(() => {
    if (pathname === '/') {
      document.title = 'BoardingHouse — Tìm Phòng Trọ Đà Nẵng Uy Tín'
    } else if (pathname === '/rooms') {
      document.title = 'Danh sách phòng trọ Đà Nẵng | BoardingHouse'
    } else if (pathname.endsWith('/edit')) {
      document.title = 'Chỉnh sửa bài đăng | BoardingHouse'
    } else if (pathname.startsWith('/rooms/')) {
      document.title = 'Chi tiết phòng trọ | BoardingHouse'
    } else if (pathname === '/my-rooms') {
      document.title = 'Tin của tôi & Lịch hẹn | BoardingHouse'
    } else if (pathname === '/create-room') {
      document.title = 'Đăng tin cho thuê phòng | BoardingHouse'
    } else if (pathname === '/settings') {
      document.title = 'Cài đặt tài khoản | BoardingHouse'
    } else if (pathname === '/notifications') {
      document.title = 'Thông báo | BoardingHouse'
    } else if (pathname === '/login') {
      document.title = 'Đăng nhập & Đăng ký | BoardingHouse'
    } else if (pathname.startsWith('/admin')) {
      document.title = 'Quản trị hệ thống | BoardingHouse'
    } else if (pathname.startsWith('/docs') || pathname.startsWith('/love')) {
      return
    } else {
      document.title = 'BoardingHouse — Tìm Phòng Trọ Đà Nẵng Uy Tín'
    }
  }, [pathname])

  return null
}

function UserLayout() {
  const location = useLocation()
  const { user, isAuthenticated } = useAuth()
  const isAdmin = isAuthenticated && user?.role === 'admin'
  const isNotificationsPage = location.pathname.startsWith('/notifications')
  const isAuthPage = location.pathname === '/login'

  return (
    <div className={`app-shell ${isNotificationsPage ? 'app-shell--fixed' : ''}`}>
      <Navbar />
      <div
        className={`container ${isNotificationsPage ? 'container--fixed' : ''} ${isAuthPage ? 'container--auth' : ''}`}
      >
        <Suspense fallback={<PageFallback />}>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/rooms" element={<ListingPage />} />
            <Route path="/rooms/:id" element={<DetailPage />} />
            <Route path="/rooms/:id/edit" element={isAdmin ? <Navigate to="/admin" replace /> : <EditRoomPage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/create-room" element={isAdmin ? <Navigate to="/admin" replace /> : <CreateRoomPage />} />
            <Route path="/my-rooms" element={isAdmin ? <Navigate to="/admin" replace /> : <MyRoomsPage />} />
            <Route path="/settings" element={isAdmin ? <Navigate to="/admin" replace /> : <SettingsPage />} />
            <Route path="/notifications" element={isAdmin ? <Navigate to="/admin" replace /> : <NotificationsPage />} />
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
        </Suspense>
      </div>
      {!isNotificationsPage && !isAuthPage && <Footer />}
      {!isAdmin && <CompareFloatingBar />}
      {!isAdmin && <CompareRoomsModal />}
      {/* Trợ Lý Chatbot AI nổi trên tất cả các trang người dùng */}
      {!isAdmin && (
        <Suspense fallback={null}>
          <ChatBot />
        </Suspense>
      )}
    </div>
  )
}

export default function App() {
  return (
    <AuthProvider>
      <RoomProvider>
        <SavedRoomsProvider>
          <ToastProvider>
            <BrowserRouter>
              <ScrollToTop />
              <DocumentTitleManager />
              <Routes>
                {/* Trang Admin độc lập với giao diện riêng biệt toàn màn hình */}
                <Route
                  path="/admin"
                  element={
                    <Suspense fallback={<PageFallback />}>
                      <AdminDashboardPage />
                    </Suspense>
                  }
                />

                {/* Trang tài liệu ôn bảo vệ ẩn (chỉ truy cập qua link trực tiếp /docs) */}
                <Route
                  path="/docs"
                  element={
                    <Suspense fallback={<PageFallback />}>
                      <DefenseDocsPage />
                    </Suspense>
                  }
                />
                <Route
                  path="/docs/:slug"
                  element={
                    <Suspense fallback={<PageFallback />}>
                      <DefenseDocsPage />
                    </Suspense>
                  }
                />

                {/* Trang quà tặng ẩn riêng tư (chỉ truy cập qua link trực tiếp /love) */}
                <Route
                  path="/love"
                  element={
                    <Suspense fallback={<PageFallback />}>
                      <LovePage />
                    </Suspense>
                  }
                />

                {/* Các trang công khai dành cho Người tìm trọ & Chủ trọ */}
                <Route path="*" element={<UserLayout />} />
              </Routes>
            </BrowserRouter>
          </ToastProvider>
        </SavedRoomsProvider>
      </RoomProvider>
    </AuthProvider>
  )
}
