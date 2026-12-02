import { useState, useEffect } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { adminApi, type AdminStats, type AdminAnalytics } from '../services/api'
import {
  formatVND,
  getInitials,
  formatDateVN,
  PaginationBar,
  postStatusMeta,
  ConfirmActionModal,
} from '../components/admin/AdminShared'
import AdminOverviewTab from '../components/admin/AdminOverviewTab'
import AdminPostDetailModal from '../components/admin/AdminPostDetailModal'
import AdminUserDetailModal from '../components/admin/AdminUserDetailModal'
import AdminCatalogTab from '../components/admin/AdminCatalogTab'
import AdminSystemTab from '../components/admin/AdminSystemTab'
import AdminNotificationBell from '../components/admin/AdminNotificationBell'

type TabType =
  | 'overview'
  | 'approvals'
  | 'users'
  | 'houses'
  | 'rooms'
  | 'catalog'
  | 'settings'

const USER_REJECT_PRESETS = [
  'Thông tin hồ sơ chưa hợp lệ',
  'Ảnh cơ sở trọ mờ hoặc không rõ ràng',
  'Địa chỉ nhà trọ không chính xác',
  'Tài khoản trùng lặp',
]

const ROOM_REJECT_PRESETS = [
  'Nội dung hoặc giá phòng không hợp lệ',
  'Hình ảnh không rõ ràng / không đúng thực tế',
  'Dấu hiệu tin giả / vi phạm quy định',
  'Thiếu thông tin liên hệ hoặc địa chỉ',
]

const PAGE_SIZE = 20

export default function AdminDashboardPage() {
  const { user, isAuthenticated, logout } = useAuth()
  const navigate = useNavigate()
  const [activeTab, setActiveTab] = useState<TabType>('overview')

  // Data states
  const [stats, setStats] = useState<AdminStats | null>(null)
  const [analytics, setAnalytics] = useState<AdminAnalytics | null>(null)
  const [usersList, setUsersList] = useState<any[]>([])
  const [pendingUsersList, setPendingUsersList] = useState<any[]>([])
  const [housesList, setHousesList] = useState<any[]>([])
  const [roomsList, setRoomsList] = useState<any[]>([])

  // Filter & pagination states
  const [userSearch, setUserSearch] = useState('')
  const [userRoleFilter, setUserRoleFilter] = useState('all')
  const [userApprovalFilter, setUserApprovalFilter] = useState('all')
  const [userPage, setUserPage] = useState(1)

  const [houseSearch, setHouseSearch] = useState('')
  const [housePage, setHousePage] = useState(1)

  const [roomSearch, setRoomSearch] = useState('')
  const [roomHouseFilter, setRoomHouseFilter] = useState('all')
  const [roomStatusFilter, setRoomStatusFilter] = useState('all')
  const [roomAiStatusFilter, setRoomAiStatusFilter] = useState('all')
  const [roomPage, setRoomPage] = useState(1)

  // Detail Modals
  const [detailPostId, setDetailPostId] = useState<number | null>(null)
  const [detailUserId, setDetailUserId] = useState<number | null>(null)
  const [notifRefreshTick, setNotifRefreshTick] = useState(0)

  // Loading & Alert states
  const [loading, setLoading] = useState(false)
  const [actionLoadingId, setActionLoadingId] = useState<number | string | null>(null)
  const [notification, setNotification] = useState<{ type: 'success' | 'error'; message: string } | null>(null)
  const [previewImage, setPreviewImage] = useState<string | null>(null)

  // In-page Confirm & Reject Reason Modals
  const [confirmModal, setConfirmModal] = useState<{
    title: string
    message: string
    confirmLabel: string
    tone?: 'danger' | 'warning' | 'primary'
    onConfirm: () => Promise<void> | void
  } | null>(null)

  const [reasonModal, setReasonModal] = useState<{
    title: string
    subtitle: string
    presets: string[]
    confirmLabel: string
    onSubmit: (reason: string) => Promise<void>
  } | null>(null)
  const [reasonInput, setReasonInput] = useState('')
  const [modalSubmitting, setModalSubmitting] = useState(false)

  const showNotification = (message: string, type: 'success' | 'error' = 'success') => {
    setNotification({ type, message })
    setTimeout(() => {
      setNotification(null)
    }, 4000)
  }

  const isAdmin = isAuthenticated && user && user.role === 'admin'

  const handleLogoutAdmin = () => {
    setConfirmModal({
      title: 'Xác nhận đăng xuất',
      message: 'Bạn có chắc chắn muốn đăng xuất khỏi Cổng Quản Trị không?',
      confirmLabel: 'Đăng xuất',
      tone: 'primary',
      onConfirm: () => {
        logout()
        navigate('/login', { replace: true })
      },
    })
  }

  const fetchStatsAndAnalytics = async () => {
    try {
      const [statsRes, analyticsRes] = await Promise.all([
        adminApi.getStats(),
        adminApi.getAnalytics().catch(() => null),
      ])
      setStats(statsRes)
      if (analyticsRes) setAnalytics(analyticsRes)
      setNotifRefreshTick((t) => t + 1)
    } catch (err: any) {
      console.error('Error fetching admin stats:', err)
    }
  }

  const fetchPendingUsers = async () => {
    try {
      setLoading(true)
      const res = await adminApi.getPendingUsers()
      setPendingUsersList(res.users || [])
    } catch (err: any) {
      showNotification(err.message || 'Lỗi tải danh sách tài khoản chờ duyệt', 'error')
    } finally {
      setLoading(false)
    }
  }

  const fetchUsers = async () => {
    try {
      setLoading(true)
      const res = await adminApi.getUsers({
        search: userSearch,
        role: userRoleFilter,
        approvalStatus: userApprovalFilter,
      })
      setUsersList(res.users || [])
      setUserPage(1)
    } catch (err: any) {
      showNotification(err.message || 'Lỗi tải danh sách người dùng', 'error')
    } finally {
      setLoading(false)
    }
  }

  const fetchHouses = async (searchOverride?: string) => {
    try {
      setLoading(true)
      const q = searchOverride !== undefined ? searchOverride : houseSearch
      const res = await adminApi.getHouses({ search: q })
      setHousesList(res.houses || [])
      setHousePage(1)
    } catch (err: any) {
      showNotification(err.message || 'Lỗi tải danh sách cơ sở nhà trọ', 'error')
    } finally {
      setLoading(false)
    }
  }

  const fetchRooms = async () => {
    try {
      setLoading(true)
      const res = await adminApi.getRooms({
        search: roomSearch,
        houseId: roomHouseFilter,
        status: roomStatusFilter,
        aiReviewStatus: roomAiStatusFilter,
      })
      setRoomsList(res.rooms || [])
      setRoomPage(1)
    } catch (err: any) {
      showNotification(err.message || 'Lỗi tải danh sách bài đăng', 'error')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (isAdmin) {
      fetchStatsAndAnalytics()
      adminApi.getHouses().then((res) => setHousesList(res.houses || [])).catch(() => { })
    }
  }, [isAdmin])

  useEffect(() => {
    if (!isAdmin) return
    if (activeTab === 'approvals') fetchPendingUsers()
    else if (activeTab === 'users') fetchUsers()
    else if (activeTab === 'houses') fetchHouses()
    else if (activeTab === 'rooms') fetchRooms()
  }, [activeTab, userRoleFilter, userApprovalFilter, roomHouseFilter, roomStatusFilter, roomAiStatusFilter, isAdmin])

  // User actions
  const handleApproveUser = async (userId: number, name: string) => {
    try {
      setActionLoadingId(userId)
      const res = await adminApi.updateUserApproval(userId, 'approved')
      if (res.emailSent === false) {
        showNotification(`Đã duyệt tài khoản ${name} nhưng không gửi được email (${res.emailError || 'Lỗi SMTP'}).`, 'error')
      } else {
        showNotification(`Đã duyệt tài khoản ${name} và gửi email kích hoạt thành công.`)
      }
      fetchStatsAndAnalytics()
      fetchPendingUsers()
      if (activeTab === 'users') fetchUsers()
    } catch (err: any) {
      showNotification(err.message || 'Lỗi khi phê duyệt tài khoản', 'error')
    } finally {
      setActionLoadingId(null)
    }
  }

  const handleRejectUser = (userId: number, name: string) => {
    setReasonInput(USER_REJECT_PRESETS[0])
    setReasonModal({
      title: 'Từ chối hồ sơ tài khoản',
      subtitle: `Tài khoản: ${name} (ID #${userId})`,
      presets: USER_REJECT_PRESETS,
      confirmLabel: 'Xác nhận từ chối',
      onSubmit: async (reason) => {
        try {
          setActionLoadingId(userId)
          const res = await adminApi.updateUserApproval(userId, 'rejected', reason.trim())
          if (res.emailSent === false) {
            showNotification(`Đã từ chối tài khoản ${name} nhưng không gửi được email (${res.emailError || 'Lỗi SMTP'}).`, 'error')
          } else {
            showNotification(`Đã từ chối tài khoản ${name} và gửi email thông báo.`)
          }
          fetchStatsAndAnalytics()
          fetchPendingUsers()
          if (activeTab === 'users') fetchUsers()
        } catch (err: any) {
          showNotification(err.message || 'Lỗi khi từ chối tài khoản', 'error')
        } finally {
          setActionLoadingId(null)
        }
      },
    })
  }

  const handleToggleLockUser = (userId: number, userName: string, currentlyLocked: boolean) => {
    setConfirmModal({
      title: currentlyLocked ? 'Xác nhận mở khóa tài khoản' : 'Xác nhận khóa tài khoản',
      message: currentlyLocked
        ? `Bạn có chắc chắn muốn mở khóa tài khoản "${userName}" (ID #${userId}) để người dùng có thể đăng nhập lại?`
        : `Bạn có chắc chắn muốn khóa tài khoản "${userName}" (ID #${userId})? Người dùng này sẽ không thể đăng nhập vào hệ thống cho đến khi được mở khóa.`,
      confirmLabel: currentlyLocked ? 'Mở khóa tài khoản' : 'Khóa tài khoản',
      tone: currentlyLocked ? 'primary' : 'danger',
      onConfirm: async () => {
        try {
          setActionLoadingId(userId)
          const res = await adminApi.toggleUserLock(userId)
          showNotification(res.message)
          fetchUsers()
        } catch (err: any) {
          showNotification(err.message || 'Không thể khóa/mở khóa tài khoản', 'error')
        } finally {
          setActionLoadingId(null)
        }
      },
    })
  }

  const handleDeleteUser = (userId: number, userName: string) => {
    setConfirmModal({
      title: 'Xác nhận xóa tài khoản',
      message: `Bạn có chắc chắn muốn xóa vĩnh viễn tài khoản "${userName}" (ID #${userId}) không? Thao tác này không thể hoàn tác.`,
      confirmLabel: 'Xóa tài khoản',
      onConfirm: async () => {
        try {
          setActionLoadingId(userId)
          await adminApi.deleteUser(userId)
          showNotification(`Đã xóa người dùng "${userName}"`)
          fetchUsers()
          fetchStatsAndAnalytics()
        } catch (err: any) {
          showNotification(err.message || 'Không thể xóa người dùng', 'error')
        } finally {
          setActionLoadingId(null)
        }
      },
    })
  }

  // Post actions
  const handleApproveRoom = async (roomId: number) => {
    try {
      setActionLoadingId(roomId)
      const res = await adminApi.approveRoom(roomId)
      showNotification(res.message || 'Đã duyệt xuất bản bài đăng')
      fetchRooms()
      fetchStatsAndAnalytics()
    } catch (err: any) {
      showNotification(err.message || 'Lỗi khi duyệt bài đăng', 'error')
    } finally {
      setActionLoadingId(null)
    }
  }

  const handleRejectRoom = (roomId: number, roomTitle?: string) => {
    setReasonInput(ROOM_REJECT_PRESETS[0])
    setReasonModal({
      title: 'Từ chối bài đăng phòng trọ',
      subtitle: roomTitle ? `Bài đăng: ${roomTitle}` : `Bài đăng #${roomId}`,
      presets: ROOM_REJECT_PRESETS,
      confirmLabel: 'Xác nhận từ chối',
      onSubmit: async (reason) => {
        try {
          setActionLoadingId(roomId)
          const res = await adminApi.rejectRoom(roomId, reason.trim())
          showNotification(res.message || 'Đã từ chối bài đăng')
          fetchRooms()
          fetchStatsAndAnalytics()
        } catch (err: any) {
          showNotification(err.message || 'Lỗi khi từ chối bài đăng', 'error')
        } finally {
          setActionLoadingId(null)
        }
      },
    })
  }

  const handleRecheckRoomAI = async (roomId: number) => {
    try {
      setActionLoadingId(roomId)
      const res = await adminApi.recheckRoomAI(roomId)
      showNotification(`Đã quét AI xong. Điểm rủi ro: ${res.moderation?.riskScore ?? 0}/100`)
      fetchRooms()
      fetchStatsAndAnalytics()
    } catch (err: any) {
      showNotification(err.message || 'Lỗi khi quét lại AI', 'error')
    } finally {
      setActionLoadingId(null)
    }
  }

  const handleDeleteRoom = (roomId: number, roomTitle: string) => {
    setConfirmModal({
      title: 'Xác nhận xóa bài đăng',
      message: `Bạn có chắc chắn muốn gỡ bỏ vĩnh viễn bài đăng "${roomTitle}" không?`,
      confirmLabel: 'Xóa bài đăng',
      onConfirm: async () => {
        try {
          setActionLoadingId(roomId)
          await adminApi.deleteRoom(roomId)
          showNotification(`Đã gỡ bỏ bài đăng "${roomTitle}"`)
          fetchRooms()
          fetchStatsAndAnalytics()
        } catch (err: any) {
          showNotification(err.message || 'Không thể xóa bài đăng', 'error')
        } finally {
          setActionLoadingId(null)
        }
      },
    })
  }

  // ================= REDIRECT TO USER LOGIN PAGE =================
  if (!isAdmin) {
    return <Navigate to="/login" replace />
  }

  const navItems: { id: TabType; label: string; count?: number; alert?: boolean }[] = [
    { id: 'overview', label: 'Tổng quan' },
    {
      id: 'approvals',
      label: 'Duyệt tài khoản',
      count: stats?.users?.pending_approvals || 0,
      alert: (stats?.users?.pending_approvals || 0) > 0,
    },
    { id: 'users', label: 'Người dùng', count: stats?.users?.total_users || 0 },
    { id: 'houses', label: 'Cơ sở & Dãy trọ', count: stats?.houses?.total_houses || 0 },
    {
      id: 'rooms',
      label: 'Bài đăng',
      count: stats?.posts?.total_posts ?? stats?.rooms?.total_rooms ?? 0,
    },
    { id: 'catalog', label: 'Danh mục' },
    { id: 'settings', label: 'Hệ thống & Nhật ký' },
  ]

  const paginatedUsers = usersList.slice((userPage - 1) * PAGE_SIZE, userPage * PAGE_SIZE)
  const paginatedHouses = housesList.slice((housePage - 1) * PAGE_SIZE, housePage * PAGE_SIZE)
  const paginatedRooms = roomsList.slice((roomPage - 1) * PAGE_SIZE, roomPage * PAGE_SIZE)

  return (
    <div
      style={{
        display: 'flex',
        height: '100vh',
        overflow: 'hidden',
        background: '#f8fafc',
        fontFamily: 'Inter, system-ui, -apple-system, sans-serif',
      }}
    >
      {/* Toast Notification */}
      {notification && (
        <div
          style={{
            position: 'fixed',
            top: '20px',
            right: '20px',
            zIndex: 9999999,
            padding: '12px 18px',
            borderRadius: '10px',
            backgroundColor: notification.type === 'success' ? '#f0fdf4' : '#fef2f2',
            color: notification.type === 'success' ? '#065f46' : '#991b1b',
            border: notification.type === 'success' ? '1px solid #bbf7d0' : '1px solid #fecaca',
            borderLeft: notification.type === 'success' ? '4px solid #059669' : '4px solid #dc2626',
            boxShadow: '0 10px 25px rgba(15, 23, 42, 0.14)',
            fontWeight: '700',
            fontSize: '0.85rem',
            maxWidth: '420px',
          }}
        >
          {notification.message}
        </div>
      )}

      {/* ================= FIXED LEFT SIDEBAR ================= */}
      <aside
        style={{
          width: '236px',
          height: '100vh',
          overflowY: 'auto',
          background: '#0f172a',
          color: '#f8fafc',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          borderRight: '1px solid #1e293b',
          flexShrink: 0,
        }}
      >
        <div>
          <div style={{ padding: '22px 20px', borderBottom: '1px solid #1e293b' }}>
            <div style={{ fontWeight: '800', fontSize: '1.05rem', letterSpacing: '0.04em', color: '#ffffff' }}>
              ADMIN PORTAL
            </div>
            <div style={{ fontSize: '0.74rem', color: '#94a3b8', marginTop: '3px', whiteSpace: 'nowrap' }}>
              Quản trị hệ thống Đà Nẵng
            </div>
          </div>

          <nav style={{ padding: '14px 10px' }}>
            <div style={{ fontSize: '0.7rem', fontWeight: '700', color: '#64748b', textTransform: 'uppercase', padding: '0 10px 8px', letterSpacing: '0.06em' }}>
              Phân hệ quản trị
            </div>

            <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '3px' }}>
              {navItems.map((item) => {
                const active = activeTab === item.id
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => setActiveTab(item.id)}
                      style={{
                        width: '100%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '9px 12px',
                        borderRadius: '6px',
                        background: active ? '#1e293b' : 'transparent',
                        color: active ? '#ffffff' : '#94a3b8',
                        border: 'none',
                        borderLeft: active ? '2px solid #f8fafc' : '2px solid transparent',
                        fontWeight: active ? '700' : '500',
                        fontSize: '0.84rem',
                        cursor: 'pointer',
                        textAlign: 'left',
                      }}
                    >
                      <span style={{ whiteSpace: 'nowrap' }}>{item.label}</span>
                      {item.count !== undefined && (
                        <span
                          style={
                            item.alert
                              ? { background: '#dc2626', color: '#ffffff', padding: '1px 7px', borderRadius: '10px', fontSize: '0.72rem', fontWeight: '700' }
                              : { color: active ? '#cbd5e1' : '#64748b', fontSize: '0.74rem', fontWeight: '600' }
                          }
                        >
                          {item.count}
                        </span>
                      )}
                    </button>
                  </li>
                )
              })}
            </ul>
          </nav>
        </div>

        <div style={{ padding: '14px', borderTop: '1px solid #1e293b', display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <Link
            to="/"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '9px 12px',
              background: '#1e293b',
              color: '#e2e8f0',
              borderRadius: '6px',
              textDecoration: 'none',
              fontWeight: '600',
              fontSize: '0.82rem',
            }}
          >
            Về Trang Chủ Web
          </Link>

          <button
            type="button"
            onClick={handleLogoutAdmin}
            style={{
              padding: '9px 12px',
              background: '#334155',
              color: '#fca5a5',
              border: 'none',
              borderRadius: '6px',
              fontWeight: '600',
              fontSize: '0.82rem',
              cursor: 'pointer',
            }}
          >
            Đăng xuất
          </button>
        </div>
      </aside>

      {/* ================= MAIN CONTENT VIEWPORT ================= */}
      <main style={{ flex: 1, height: '100vh', display: 'flex', flexDirection: 'column', minWidth: 0, overflowY: 'auto' }}>
        <header
          style={{
            position: 'sticky',
            top: 0,
            zIndex: 20,
            background: '#ffffff',
            padding: '14px 24px',
            borderBottom: '1px solid #e2e8f0',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
            flexWrap: 'wrap',
          }}
        >
          <div>
            <h2 style={{ margin: 0, fontSize: '1.15rem', color: '#0f172a', fontWeight: '800', letterSpacing: '-0.01em' }}>
              {activeTab === 'overview' && 'Tổng quan hệ thống'}
              {activeTab === 'approvals' && 'Duyệt tài khoản'}
              {activeTab === 'users' && 'Người dùng & Phân quyền'}
              {activeTab === 'houses' && 'Cơ sở & Dãy trọ'}
              {activeTab === 'rooms' && 'Bài đăng & Kiểm duyệt AI'}
              {activeTab === 'catalog' && 'Danh mục phòng & Tiện ích'}
              {activeTab === 'settings' && 'Hệ thống & Nhật ký'}
            </h2>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <AdminNotificationBell
              refreshTrigger={notifRefreshTick}
              onNavigateTab={(tab) => setActiveTab(tab)}
              onOpenPost={(postId) => setDetailPostId(postId)}
            />

            <button
              type="button"
              onClick={() => {
                fetchStatsAndAnalytics()
                if (activeTab === 'approvals') fetchPendingUsers()
                if (activeTab === 'users') fetchUsers()
                if (activeTab === 'houses') fetchHouses()
                if (activeTab === 'rooms') fetchRooms()
                showNotification('Đã làm mới dữ liệu')
              }}
              style={{
                padding: '7px 13px',
                background: '#f8fafc',
                border: '1px solid #cbd5e1',
                borderRadius: '6px',
                color: '#334155',
                fontSize: '0.82rem',
                fontWeight: '600',
                cursor: 'pointer',
              }}
            >
              Làm mới
            </button>
          </div>
        </header>

        <div style={{ padding: '20px 24px' }}>
          {/* TAB 1: OVERVIEW */}
          {activeTab === 'overview' && (
            <AdminOverviewTab
              stats={stats}
              analytics={analytics}
              onNavigateTab={(tab) => setActiveTab(tab)}
            />
          )}

          {/* TAB 2: APPROVALS */}
          {activeTab === 'approvals' && (
            <div style={{ background: '#ffffff', padding: '20px 24px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '12px' }}>
                <span style={{ color: '#64748b', fontSize: '0.84rem' }}>
                  Tự động kích hoạt tài khoản và gửi email thông báo khi phê duyệt.
                </span>
                <span style={{ background: '#f8fafc', border: '1px solid #e2e8f0', padding: '5px 12px', borderRadius: '6px', fontSize: '0.8rem', fontWeight: '700', color: '#0f172a' }}>
                  Đang chờ: {pendingUsersList.length} hồ sơ
                </span>
              </div>

              {loading ? (
                <div style={{ textAlign: 'center', padding: '40px', color: '#64748b' }}>Đang tải danh sách chờ duyệt...</div>
              ) : pendingUsersList.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '48px 20px', background: '#f8fafc', borderRadius: '8px', border: '1px dashed #cbd5e1' }}>
                  <h4 style={{ margin: '0 0 6px', color: '#0f172a', fontSize: '1rem', fontWeight: '700' }}>
                    Không có hồ sơ nào đang chờ duyệt
                  </h4>
                  <p style={{ margin: 0, color: '#64748b', fontSize: '0.84rem' }}>
                    Tất cả tài khoản Chủ trọ và Người đăng bài mới đều đã được xử lý.
                  </p>
                </div>
              ) : (
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.85rem' }}>
                    <thead>
                      <tr style={{ background: '#f8fafc', borderBottom: '2px solid #e2e8f0', color: '#475569' }}>
                        <th style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>Họ và tên</th>
                        <th style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>Email & SĐT</th>
                        <th style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>Vai trò</th>
                        <th style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>Cơ sở nhà trọ</th>
                        <th style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>Ngày đăng ký</th>
                        <th style={{ padding: '11px 12px', textAlign: 'right', whiteSpace: 'nowrap' }}>Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pendingUsersList.map((u) => (
                        <tr key={u.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                          <td style={{ padding: '12px', whiteSpace: 'nowrap' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                              <div style={{ width: '34px', height: '34px', borderRadius: '50%', background: '#0f172a', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: '700', fontSize: '0.78rem', flexShrink: 0 }}>
                                {getInitials(u.full_name || u.email)}
                              </div>
                              <div>
                                <div style={{ fontWeight: '700', color: '#0f172a' }}>{u.full_name}</div>
                                <div style={{ fontSize: '0.74rem', color: '#94a3b8' }}>ID: #{u.id}</div>
                              </div>
                            </div>
                          </td>
                          <td style={{ padding: '12px', maxWidth: '210px' }}>
                            <div style={{ fontWeight: '600', color: '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{u.email}</div>
                            <div style={{ fontSize: '0.78rem', color: '#64748b' }}>{u.phone || 'Chưa có SĐT'}</div>
                          </td>
                          <td style={{ padding: '12px', whiteSpace: 'nowrap' }}>
                            <span style={{ background: '#f1f5f9', color: '#334155', border: '1px solid #e2e8f0', padding: '3px 9px', borderRadius: '4px', fontWeight: '700', fontSize: '0.76rem' }}>
                              {u.role === 'landlord' ? 'Chủ nhà trọ' : u.role === 'poster' ? 'Người đăng bài' : u.role}
                            </span>
                          </td>
                          <td style={{ padding: '12px', maxWidth: '240px' }}>
                            {u.role === 'landlord' ? (
                              <div>
                                <div style={{ fontWeight: '700', color: '#0f172a', fontSize: '0.84rem' }}>{u.property_name || 'Chưa đặt tên'}</div>
                                <div style={{ fontSize: '0.76rem', color: '#64748b' }}>{u.property_address || 'Chưa có địa chỉ'}</div>
                                {u.property_image && (
                                  <button
                                    type="button"
                                    onClick={() => setPreviewImage(u.property_image)}
                                    style={{ marginTop: '4px', background: 'none', border: 'none', padding: 0, color: '#0f172a', fontSize: '0.75rem', fontWeight: '700', textDecoration: 'underline', cursor: 'pointer' }}
                                  >
                                    Xem ảnh cơ sở
                                  </button>
                                )}
                              </div>
                            ) : (
                              <span style={{ color: '#94a3b8', fontSize: '0.8rem' }}>—</span>
                            )}
                          </td>
                          <td style={{ padding: '12px', color: '#64748b', fontSize: '0.8rem', whiteSpace: 'nowrap' }}>
                            {formatDateVN(u.created_at)}
                          </td>
                          <td style={{ padding: '12px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                            <div style={{ display: 'inline-flex', gap: '6px' }}>
                              <button
                                type="button"
                                disabled={actionLoadingId === u.id}
                                onClick={() => handleApproveUser(u.id, u.full_name)}
                                style={{ background: '#059669', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: '5px', fontSize: '0.78rem', fontWeight: '700', cursor: 'pointer' }}
                              >
                                Phê duyệt
                              </button>
                              <button
                                type="button"
                                disabled={actionLoadingId === u.id}
                                onClick={() => handleRejectUser(u.id, u.full_name)}
                                style={{ background: '#fef2f2', color: '#dc2626', border: '1px solid #fecaca', padding: '6px 12px', borderRadius: '5px', fontSize: '0.78rem', fontWeight: '700', cursor: 'pointer' }}
                              >
                                Từ chối
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: USERS MANAGEMENT */}
          {activeTab === 'users' && (
            <div style={{ background: '#ffffff', padding: '24px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '14px', marginBottom: '18px', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', gap: '10px', flex: 1, minWidth: '260px' }}>
                  <input
                    type="text"
                    aria-label="Tìm kiếm người dùng"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && fetchUsers()}
                    style={{ flex: 1, padding: '9px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.86rem' }}
                  />
                  <button
                    type="button"
                    onClick={fetchUsers}
                    style={{ padding: '9px 16px', background: '#0f172a', color: '#fff', border: 'none', borderRadius: '6px', fontWeight: '600', fontSize: '0.85rem', cursor: 'pointer' }}
                  >
                    Tìm kiếm
                  </button>
                </div>

                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                  <select
                    value={userRoleFilter}
                    onChange={(e) => setUserRoleFilter(e.target.value)}
                    style={{ padding: '9px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.85rem', background: '#fff' }}
                  >
                    <option value="all">Tất cả vai trò</option>
                    <option value="admin">Admin</option>
                    <option value="landlord">Chủ trọ</option>
                    <option value="poster">Người đăng bài</option>
                    <option value="tenant">Người thuê</option>
                    <option value="visitor">Khách vãng lai</option>
                  </select>

                  <select
                    value={userApprovalFilter}
                    onChange={(e) => setUserApprovalFilter(e.target.value)}
                    style={{ padding: '9px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.85rem', background: '#fff' }}
                  >
                    <option value="all">Tất cả trạng thái</option>
                    <option value="approved">Đã kích hoạt</option>
                    <option value="pending">Chờ duyệt</option>
                    <option value="rejected">Bị từ chối</option>
                  </select>
                </div>
              </div>

              {loading ? (
                <div style={{ textAlign: 'center', padding: '40px', color: '#64748b' }}>Đang tải danh sách người dùng...</div>
              ) : usersList.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '40px', color: '#94a3b8' }}>Không tìm thấy người dùng phù hợp</div>
              ) : (
                <>
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', minWidth: '940px', tableLayout: 'fixed', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.85rem' }}>
                      <colgroup>
                        <col style={{ width: '20%' }} />
                        <col style={{ width: '20%' }} />
                        <col style={{ width: '10%' }} />
                        <col style={{ width: '11%' }} />
                        <col style={{ width: '12%' }} />
                        <col style={{ width: '20%' }} />
                      </colgroup>
                      <thead>
                        <tr style={{ background: '#f8fafc', borderBottom: '2px solid #e2e8f0', color: '#475569' }}>
                          <th style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>Người dùng</th>
                          <th style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>Email & SĐT</th>
                          <th style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>Vai trò</th>
                          <th style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>Ngày đăng ký</th>
                          <th style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>Trạng thái</th>
                          <th style={{ padding: '11px 12px', textAlign: 'right', whiteSpace: 'nowrap' }}>Thao tác</th>
                        </tr>
                      </thead>
                      <tbody>
                        {paginatedUsers.map((u) => {
                          const isLocked = Number(u.is_locked) === 1
                          return (
                            <tr key={u.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                              <td style={{ padding: '11px 12px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                                  <div style={{ width: '34px', height: '34px', borderRadius: '50%', background: '#0f172a', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: '700', fontSize: '0.76rem', flexShrink: 0 }}>
                                    {getInitials(u.full_name || u.email)}
                                  </div>
                                  <div style={{ minWidth: 0 }}>
                                    <div title={u.full_name} style={{ fontWeight: '700', color: '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{u.full_name}</div>
                                    <div style={{ fontSize: '0.73rem', color: '#94a3b8' }}>ID: #{u.id}</div>
                                  </div>
                                </div>
                              </td>
                              <td style={{ padding: '11px 12px' }}>
                                <div title={u.email} style={{ color: '#334155', fontWeight: '500', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {u.email}
                                </div>
                                <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: '2px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {u.phone || 'Chưa có SĐT'}
                                </div>
                              </td>
                              <td style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>
                                <span style={{ background: '#f1f5f9', color: '#334155', border: '1px solid #e2e8f0', padding: '3px 8px', borderRadius: '4px', fontSize: '0.76rem', fontWeight: '700' }}>
                                  {u.role === 'admin' ? 'Admin' : u.role === 'landlord' ? 'Chủ trọ' : u.role === 'poster' ? 'Người đăng bài' : u.role === 'tenant' ? 'Người thuê' : 'Khách'}
                                </span>
                              </td>
                              <td style={{ padding: '11px 12px', whiteSpace: 'nowrap', color: '#64748b', fontSize: '0.8rem' }}>
                                {formatDateVN(u.created_at)}
                              </td>
                              <td style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>
                                {isLocked ? (
                                  <span style={{ display: 'inline-block', minWidth: '94px', textAlign: 'center', whiteSpace: 'nowrap', background: '#fef2f2', color: '#dc2626', border: '1px solid #fecaca', padding: '3px 9px', borderRadius: '4px', fontWeight: '700', fontSize: '0.74rem', boxSizing: 'border-box' }}>
                                    Đang bị khóa
                                  </span>
                                ) : u.approval_status === 'pending' ? (
                                  <span style={{ display: 'inline-block', minWidth: '94px', textAlign: 'center', whiteSpace: 'nowrap', background: '#fef3c7', color: '#b45309', border: '1px solid #fde68a', padding: '3px 9px', borderRadius: '4px', fontWeight: '700', fontSize: '0.74rem', boxSizing: 'border-box' }}>
                                    Chờ duyệt
                                  </span>
                                ) : u.approval_status === 'rejected' ? (
                                  <span style={{ display: 'inline-block', minWidth: '94px', textAlign: 'center', whiteSpace: 'nowrap', background: '#fef2f2', color: '#dc2626', border: '1px solid #fecaca', padding: '3px 9px', borderRadius: '4px', fontWeight: '700', fontSize: '0.74rem', boxSizing: 'border-box' }}>
                                    Bị từ chối
                                  </span>
                                ) : (
                                  <span style={{ display: 'inline-block', minWidth: '94px', textAlign: 'center', whiteSpace: 'nowrap', background: '#f0fdf4', color: '#059669', border: '1px solid #bbf7d0', padding: '3px 9px', borderRadius: '4px', fontWeight: '700', fontSize: '0.74rem', boxSizing: 'border-box' }}>
                                    Đã kích hoạt
                                  </span>
                                )}
                              </td>
                              <td style={{ padding: '11px 12px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                                <div style={{ display: 'inline-flex', gap: '6px' }}>
                                  <button
                                    type="button"
                                    onClick={() => setDetailUserId(u.id)}
                                    style={{ background: '#f8fafc', color: '#0f172a', border: '1px solid #cbd5e1', padding: '5px 10px', borderRadius: '5px', fontSize: '0.76rem', fontWeight: '700', cursor: 'pointer' }}
                                  >
                                    Chi tiết / Sửa
                                  </button>
                                  <button
                                    type="button"
                                    disabled={actionLoadingId === u.id}
                                    onClick={() => handleToggleLockUser(u.id, u.full_name || u.email, isLocked)}
                                    style={{
                                      width: '74px',
                                      textAlign: 'center',
                                      background: isLocked ? '#f0fdf4' : '#f1f5f9',
                                      color: isLocked ? '#059669' : '#334155',
                                      border: isLocked ? '1px solid #bbf7d0' : '1px solid #e2e8f0',
                                      padding: '5px 8px',
                                      borderRadius: '5px',
                                      fontSize: '0.76rem',
                                      fontWeight: '700',
                                      cursor: 'pointer',
                                      boxSizing: 'border-box',
                                    }}
                                  >
                                    {isLocked ? 'Mở khóa' : 'Khóa'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={actionLoadingId === u.id}
                                    onClick={() => handleDeleteUser(u.id, u.full_name)}
                                    style={{ background: '#fef2f2', color: '#dc2626', border: '1px solid #fecaca', padding: '5px 10px', borderRadius: '5px', fontSize: '0.76rem', fontWeight: '700', cursor: 'pointer' }}
                                  >
                                    Xóa
                                  </button>
                                </div>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                  <PaginationBar currentPage={userPage} totalItems={usersList.length} pageSize={PAGE_SIZE} onPageChange={setUserPage} />
                </>
              )}
            </div>
          )}

          {/* TAB 4: HOUSES (CƠ SỞ & DÃY TRỌ) */}
          {activeTab === 'houses' && (
            <div style={{ background: '#ffffff', padding: '20px 24px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '14px', marginBottom: '18px', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', gap: '10px', flex: 1, maxWidth: '420px', minWidth: '240px' }}>
                  <input
                    type="text"
                    aria-label="Tìm kiếm cơ sở nhà trọ"
                    value={houseSearch}
                    onChange={(e) => setHouseSearch(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && fetchHouses()}
                    style={{ flex: 1, padding: '9px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.86rem' }}
                  />
                  <button
                    type="button"
                    onClick={() => fetchHouses()}
                    style={{ padding: '9px 16px', background: '#0f172a', color: '#fff', border: 'none', borderRadius: '6px', fontWeight: '600', fontSize: '0.85rem', cursor: 'pointer', whiteSpace: 'nowrap' }}
                  >
                    Tìm kiếm
                  </button>
                </div>
                <span style={{ fontSize: '0.82rem', color: '#64748b', fontWeight: '600' }}>
                  Tổng số: <strong style={{ color: '#0f172a' }}>{housesList.length}</strong> cơ sở
                </span>
              </div>

              {loading ? (
                <div style={{ textAlign: 'center', padding: '40px', color: '#64748b' }}>Đang tải danh sách cơ sở...</div>
              ) : housesList.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '40px', color: '#94a3b8' }}>Chưa có cơ sở nhà trọ nào</div>
              ) : (
                <>
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', minWidth: '860px', tableLayout: 'fixed', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.85rem' }}>
                      <colgroup>
                        <col style={{ width: '34%' }} />
                        <col style={{ width: '20%' }} />
                        <col style={{ width: '16%' }} />
                        <col style={{ width: '16%' }} />
                        <col style={{ width: '14%' }} />
                      </colgroup>
                      <thead>
                        <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#64748b', fontSize: '0.78rem', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                          <th style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>Cơ sở nhà trọ</th>
                          <th style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>Chủ sở hữu</th>
                          <th style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>Quy mô phòng</th>
                          <th style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>Bài đăng trên sàn</th>
                          <th style={{ padding: '11px 12px', textAlign: 'right', whiteSpace: 'nowrap' }}>Thao tác</th>
                        </tr>
                      </thead>
                      <tbody>
                        {paginatedHouses.map((h) => (
                          <tr key={h.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                            <td style={{ padding: '13px 12px', maxWidth: '300px' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                                {h.image_url ? (
                                  <img
                                    src={h.image_url}
                                    alt={h.name}
                                    onClick={() => setPreviewImage(h.image_url)}
                                    style={{ width: '44px', height: '36px', borderRadius: '6px', objectFit: 'cover', border: '1px solid #e2e8f0', cursor: 'pointer', flexShrink: 0 }}
                                  />
                                ) : (
                                  <div style={{ width: '44px', height: '36px', borderRadius: '6px', background: '#f8fafc', border: '1px solid #e2e8f0', color: '#334155', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: '700', fontSize: '0.75rem', flexShrink: 0 }}>
                                    {getInitials(h.name)}
                                  </div>
                                )}
                                <div style={{ minWidth: 0 }}>
                                  <div title={h.name} style={{ fontWeight: '700', color: '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                    {h.name}
                                  </div>
                                  <div title={h.address} style={{ fontSize: '0.76rem', color: '#64748b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginTop: '2px' }}>
                                    {h.address || `${h.district || ''} ${h.city || ''}`.trim() || '—'}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td style={{ padding: '13px 12px', whiteSpace: 'nowrap' }}>
                              <div style={{ fontWeight: '600', color: '#0f172a' }}>{h.landlord_name || 'Chủ trọ'}</div>
                              <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: '2px' }}>{h.landlord_phone || h.landlord_email || '—'}</div>
                            </td>
                            <td style={{ padding: '13px 12px', whiteSpace: 'nowrap' }}>
                              <div style={{ fontWeight: '700', color: '#0f172a' }}>{Number(h.total_rooms || 0)} phòng</div>
                              <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: '2px' }}>
                                {Number(h.rented_rooms || 0)} đang thuê • {Number(h.available_rooms || 0)} trống
                              </div>
                            </td>
                            <td style={{ padding: '13px 12px', whiteSpace: 'nowrap' }}>
                              <div style={{ fontWeight: '700', color: '#0f172a' }}>{Number(h.active_posts || 0)} công khai</div>
                              <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: '2px' }}>Tổng {Number(h.total_posts || 0)} bài</div>
                            </td>
                            <td style={{ padding: '13px 12px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                              <button
                                type="button"
                                onClick={() => {
                                  setRoomHouseFilter(String(h.id))
                                  setActiveTab('rooms')
                                }}
                                style={{ background: '#ffffff', color: '#0f172a', border: '1px solid #cbd5e1', padding: '6px 13px', borderRadius: '6px', fontSize: '0.78rem', fontWeight: '600', cursor: 'pointer' }}
                              >
                                Xem bài đăng
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <PaginationBar currentPage={housePage} totalItems={housesList.length} pageSize={PAGE_SIZE} onPageChange={setHousePage} />
                </>
              )}
            </div>
          )}

          {/* TAB 5: POSTS & AI MODERATION */}
          {activeTab === 'rooms' && (
            <div style={{ background: '#ffffff', padding: '24px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '14px', marginBottom: '18px', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', gap: '10px', flex: 1, minWidth: '240px' }}>
                  <input
                    type="text"
                    aria-label="Tìm kiếm bài đăng"
                    value={roomSearch}
                    onChange={(e) => setRoomSearch(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && fetchRooms()}
                    style={{ flex: 1, padding: '9px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.86rem' }}
                  />
                  <button
                    type="button"
                    onClick={fetchRooms}
                    style={{ padding: '9px 16px', background: '#0f172a', color: '#fff', border: 'none', borderRadius: '6px', fontWeight: '600', fontSize: '0.85rem', cursor: 'pointer' }}
                  >
                    Tìm kiếm
                  </button>
                </div>

                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                  <select
                    value={roomHouseFilter}
                    onChange={(e) => setRoomHouseFilter(e.target.value)}
                    style={{ padding: '9px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.84rem', background: '#fff', maxWidth: '200px' }}
                  >
                    <option value="all">Tất cả cơ sở / dãy trọ</option>
                    {housesList.map((h) => (
                      <option key={h.id} value={String(h.id)}>
                        {h.name}
                      </option>
                    ))}
                  </select>

                  <select
                    value={roomStatusFilter}
                    onChange={(e) => setRoomStatusFilter(e.target.value)}
                    style={{ padding: '9px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.84rem', background: '#fff' }}
                  >
                    <option value="all">Tất cả trạng thái</option>
                    <option value="pending">Chờ duyệt</option>
                    <option value="active">Đã duyệt</option>
                    <option value="needs_review">Cần xem xét</option>
                    <option value="needs_revision">Yêu cầu chỉnh sửa</option>
                    <option value="rejected">Từ chối</option>
                    <option value="hidden">Đã ẩn</option>
                    <option value="expired">Đã hết hạn</option>
                  </select>

                  <select
                    value={roomAiStatusFilter}
                    onChange={(e) => setRoomAiStatusFilter(e.target.value)}
                    style={{ padding: '9px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.84rem', background: '#fff' }}
                  >
                    <option value="all">Tất cả đánh giá AI</option>
                    <option value="pending_review">AI cảnh báo cần xem xét</option>
                    <option value="approved">AI đánh giá an toàn</option>
                    <option value="rejected">Bị từ chối</option>
                  </select>
                </div>
              </div>

              {loading ? (
                <div style={{ textAlign: 'center', padding: '40px', color: '#64748b' }}>Đang tải danh sách bài đăng...</div>
              ) : roomsList.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '40px', color: '#94a3b8' }}>Không có bài đăng nào phù hợp</div>
              ) : (
                <>
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', minWidth: '980px', tableLayout: 'fixed', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.84rem' }}>
                      <colgroup>
                        <col style={{ width: '25%' }} />
                        <col style={{ width: '11%' }} />
                        <col style={{ width: '10%' }} />
                        <col style={{ width: '11%' }} />
                        <col style={{ width: '9%' }} />
                        <col style={{ width: '32%' }} />
                      </colgroup>
                      <thead>
                        <tr style={{ background: '#f8fafc', borderBottom: '2px solid #e2e8f0', color: '#475569' }}>
                          <th style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>Bài đăng</th>
                          <th style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>Chủ trọ</th>
                          <th style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>Giá</th>
                          <th style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>Kết quả AI</th>
                          <th style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>Trạng thái</th>
                          <th style={{ padding: '11px 12px', textAlign: 'right', whiteSpace: 'nowrap' }}>Hành động</th>
                        </tr>
                      </thead>
                      <tbody>
                        {paginatedRooms.map((r) => {
                          const riskScore = Number(r.ai_risk_score || 0)
                          const st = postStatusMeta(r.status, r.ai_review_status)
                          return (
                            <tr key={r.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                              <td style={{ padding: '11px 12px', maxWidth: '260px' }}>
                                <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                                  {r.primary_image ? (
                                    <img
                                      src={r.primary_image}
                                      alt={r.title}
                                      style={{ width: '48px', height: '42px', borderRadius: '6px', objectFit: 'cover', flexShrink: 0, border: '1px solid #e2e8f0' }}
                                    />
                                  ) : (
                                    <div style={{ width: '48px', height: '42px', borderRadius: '6px', background: '#f1f5f9', border: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.72rem', fontWeight: '700', color: '#64748b', flexShrink: 0 }}>
                                      #{r.id}
                                    </div>
                                  )}
                                  <div style={{ minWidth: 0 }}>
                                    <button
                                      type="button"
                                      onClick={() => setDetailPostId(r.id)}
                                      style={{ background: 'none', border: 'none', padding: 0, textAlign: 'left', fontWeight: '700', color: '#0f172a', cursor: 'pointer', fontSize: '0.84rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '200px', display: 'block' }}
                                    >
                                      {r.title}
                                    </button>
                                    <div style={{ fontSize: '0.74rem', color: '#64748b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                      #{r.id} • {r.house_district || r.house_city || 'Đà Nẵng'} • {formatDateVN(r.created_at)}
                                    </div>
                                  </div>
                                </div>
                              </td>
                              <td style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>
                                <div style={{ fontWeight: '700', color: '#1e293b' }}>{r.landlord_name}</div>
                                <div style={{ fontSize: '0.75rem', color: '#64748b' }}>{r.landlord_phone || r.landlord_email || '—'}</div>
                              </td>
                              <td style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>
                                <div style={{ fontWeight: '800', color: '#0f172a' }}>{formatVND(r.price)}</div>
                                <div style={{ fontSize: '0.74rem', color: '#64748b' }}>{r.area || 20} m²</div>
                              </td>
                              <td style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>
                                <span
                                  style={{
                                    display: 'inline-block',
                                    padding: '3px 8px',
                                    borderRadius: '4px',
                                    fontSize: '0.74rem',
                                    fontWeight: '700',
                                    background: riskScore >= 70 ? '#fef2f2' : riskScore >= 30 ? '#fef3c7' : '#f0fdf4',
                                    color: riskScore >= 70 ? '#dc2626' : riskScore >= 30 ? '#b45309' : '#059669',
                                  }}
                                >
                                  {riskScore >= 70 ? `Rủi ro cao (${riskScore})` : riskScore >= 30 ? `Cảnh báo (${riskScore})` : `An toàn (${riskScore})`}
                                </span>
                              </td>
                              <td style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>
                                <span
                                  style={{
                                    display: 'inline-block',
                                    padding: '3px 9px',
                                    borderRadius: '4px',
                                    fontSize: '0.74rem',
                                    fontWeight: '700',
                                    background: st.bg,
                                    color: st.color,
                                    border: `1px solid ${st.border}`,
                                  }}
                                >
                                  {st.label}
                                </span>
                              </td>
                              <td style={{ padding: '11px 12px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                                <div style={{ display: 'inline-flex', gap: '6px' }}>
                                  <button
                                    type="button"
                                    onClick={() => setDetailPostId(r.id)}
                                    style={{ background: '#f8fafc', color: '#0f172a', border: '1px solid #cbd5e1', padding: '5px 10px', borderRadius: '5px', fontSize: '0.75rem', fontWeight: '700', cursor: 'pointer' }}
                                  >
                                    Chi tiết
                                  </button>
                                  {r.status !== 'active' && (
                                    <button
                                      type="button"
                                      disabled={actionLoadingId === r.id}
                                      onClick={() => handleApproveRoom(r.id)}
                                      style={{ background: '#059669', color: '#fff', border: 'none', padding: '5px 9px', borderRadius: '5px', fontSize: '0.75rem', fontWeight: '700', cursor: 'pointer' }}
                                    >
                                      Duyệt
                                    </button>
                                  )}
                                  {r.status !== 'rejected' && (
                                    <button
                                      type="button"
                                      disabled={actionLoadingId === r.id}
                                      onClick={() => handleRejectRoom(r.id, r.title)}
                                      style={{ background: '#fef2f2', color: '#dc2626', border: '1px solid #fecaca', padding: '5px 9px', borderRadius: '5px', fontSize: '0.75rem', fontWeight: '700', cursor: 'pointer' }}
                                    >
                                      Từ chối
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    disabled={actionLoadingId === r.id}
                                    onClick={() => handleRecheckRoomAI(r.id)}
                                    style={{ background: '#ffffff', color: '#334155', border: '1px solid #e2e8f0', padding: '5px 9px', borderRadius: '5px', fontSize: '0.75rem', fontWeight: '600', cursor: 'pointer' }}
                                  >
                                    Quét AI
                                  </button>
                                  <button
                                    type="button"
                                    disabled={actionLoadingId === r.id}
                                    onClick={() => handleDeleteRoom(r.id, r.title)}
                                    style={{ background: '#fef2f2', color: '#dc2626', border: '1px solid #fecaca', padding: '5px 9px', borderRadius: '5px', fontSize: '0.75rem', fontWeight: '700', cursor: 'pointer' }}
                                  >
                                    Xóa
                                  </button>
                                </div>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                  <PaginationBar currentPage={roomPage} totalItems={roomsList.length} pageSize={PAGE_SIZE} onPageChange={setRoomPage} />
                </>
              )}
            </div>
          )}

          {/* TAB 7: CATALOG & DA NANG LOCATIONS */}
          {activeTab === 'catalog' && <AdminCatalogTab onNotify={showNotification} />}

          {/* TAB 8: SYSTEM & AUDIT LOGS */}
          {activeTab === 'settings' && (
            <AdminSystemTab user={user} analytics={analytics} onNotify={showNotification} />
          )}

          {/* Detail Modals */}
          <AdminPostDetailModal
            postId={detailPostId}
            onClose={() => setDetailPostId(null)}
            onChanged={() => {
              fetchRooms()
              fetchStatsAndAnalytics()
            }}
            onNotify={showNotification}
          />

          <AdminUserDetailModal
            userId={detailUserId}
            onClose={() => setDetailUserId(null)}
            onChanged={() => {
              fetchUsers()
              fetchStatsAndAnalytics()
            }}
            onNotify={showNotification}
          />

          {/* Modal Xác nhận hành động quan trọng */}
          <ConfirmActionModal
            open={Boolean(confirmModal)}
            title={confirmModal?.title || ''}
            message={confirmModal?.message || ''}
            confirmLabel={confirmModal?.confirmLabel || 'Xác nhận'}
            tone={confirmModal?.tone || 'danger'}
            loading={modalSubmitting}
            onCancel={() => setConfirmModal(null)}
            onConfirm={async () => {
              if (!confirmModal) return
              setModalSubmitting(true)
              try {
                await confirmModal.onConfirm()
                setConfirmModal(null)
              } finally {
                setModalSubmitting(false)
              }
            }}
          />

          {/* Modal Nhập lý do từ chối */}
          {reasonModal && (
            <div
              onClick={() => !modalSubmitting && setReasonModal(null)}
              style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.65)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 999999, padding: '20px' }}
            >
              <div
                onClick={(e) => e.stopPropagation()}
                style={{ background: '#ffffff', borderRadius: '12px', width: '100%', maxWidth: '480px', overflow: 'hidden', boxShadow: '0 20px 40px rgba(15, 23, 42, 0.25)' }}
              >
                <div style={{ padding: '16px 20px', borderBottom: '1px solid #f1f5f9', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px' }}>
                  <div>
                    <h4 style={{ margin: 0, fontSize: '1rem', fontWeight: '800', color: '#0f172a' }}>{reasonModal.title}</h4>
                    <div style={{ fontSize: '0.8rem', color: '#64748b', marginTop: '2px' }}>{reasonModal.subtitle}</div>
                  </div>
                  <button type="button" disabled={modalSubmitting} onClick={() => setReasonModal(null)} style={{ background: 'none', border: 'none', fontSize: '1rem', color: '#94a3b8', cursor: 'pointer', fontWeight: '700' }}>✕</button>
                </div>
                <div style={{ padding: '16px 20px' }}>
                  <div style={{ fontSize: '0.78rem', fontWeight: '700', color: '#475569', marginBottom: '8px' }}>Chọn nhanh lý do phổ biến</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '14px' }}>
                    {reasonModal.presets.map((preset) => {
                      const active = reasonInput.trim() === preset
                      return (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setReasonInput(preset)}
                          style={{
                            background: active ? '#0f172a' : '#f1f5f9',
                            color: active ? '#ffffff' : '#334155',
                            border: active ? '1px solid #0f172a' : '1px solid #e2e8f0',
                            borderRadius: '6px',
                            padding: '5px 10px',
                            fontSize: '0.78rem',
                            fontWeight: '600',
                            cursor: 'pointer',
                          }}
                        >
                          {preset}
                        </button>
                      )
                    })}
                  </div>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', color: '#334155', marginBottom: '6px' }}>Lý do chi tiết</label>
                  <textarea
                    rows={3}
                    value={reasonInput}
                    onChange={(e) => setReasonInput(e.target.value)}
                    style={{ width: '100%', boxSizing: 'border-box', padding: '10px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.86rem', fontFamily: 'inherit', resize: 'vertical' }}
                  />
                </div>
                <div style={{ padding: '12px 20px 18px', display: 'flex', justifyContent: 'flex-end', gap: '10px', borderTop: '1px solid #f1f5f9' }}>
                  <button type="button" disabled={modalSubmitting} onClick={() => setReasonModal(null)} style={{ background: '#f1f5f9', color: '#475569', border: '1px solid #e2e8f0', padding: '8px 16px', borderRadius: '6px', fontSize: '0.84rem', fontWeight: '700', cursor: 'pointer' }}>
                    Hủy
                  </button>
                  <button
                    type="button"
                    disabled={modalSubmitting}
                    onClick={async () => {
                      setModalSubmitting(true)
                      try {
                        await reasonModal.onSubmit(reasonInput)
                        setReasonModal(null)
                      } finally {
                        setModalSubmitting(false)
                      }
                    }}
                    style={{ background: '#dc2626', color: '#ffffff', border: 'none', padding: '8px 16px', borderRadius: '6px', fontSize: '0.84rem', fontWeight: '700', cursor: 'pointer', opacity: modalSubmitting ? 0.65 : 1 }}
                  >
                    {modalSubmitting ? 'Đang xử lý...' : reasonModal.confirmLabel}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Modal phóng to ảnh */}
          {previewImage && (
            <div
              onClick={() => setPreviewImage(null)}
              style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.75)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 999999, padding: '24px' }}
            >
              <div
                onClick={(e) => e.stopPropagation()}
                style={{ background: '#ffffff', borderRadius: '12px', padding: '16px', maxWidth: '750px', maxHeight: '90vh', display: 'flex', flexDirection: 'column', alignItems: 'center', boxShadow: '0 20px 40px rgba(0,0,0,0.3)' }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', marginBottom: '12px' }}>
                  <div style={{ fontWeight: '700', fontSize: '0.92rem', color: '#0f172a' }}>Hình ảnh cơ sở nhà trọ</div>
                  <button type="button" onClick={() => setPreviewImage(null)} style={{ background: '#f1f5f9', border: 'none', borderRadius: '6px', padding: '4px 10px', cursor: 'pointer', fontWeight: '700', color: '#475569' }}>
                    Đóng
                  </button>
                </div>
                <img src={previewImage} alt="Ảnh nhà trọ" style={{ maxWidth: '100%', maxHeight: '75vh', borderRadius: '8px', objectFit: 'contain' }} />
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  )
}
