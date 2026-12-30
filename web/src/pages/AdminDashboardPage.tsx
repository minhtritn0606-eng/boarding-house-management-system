import { useState, useEffect, useRef } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { adminApi, type AdminStats, type AdminAnalytics } from '../services/api'
import { ConfirmActionModal, getInitials } from '../components/admin/AdminShared'
import AdminOverviewTab from '../components/admin/AdminOverviewTab'
import AdminApprovalsTab from '../components/admin/AdminApprovalsTab'
import AdminUsersTab from '../components/admin/AdminUsersTab'
import AdminHousesTab from '../components/admin/AdminHousesTab'
import AdminPostsTab from '../components/admin/AdminPostsTab'
import AdminPostDetailModal from '../components/admin/AdminPostDetailModal'
import AdminUserDetailModal from '../components/admin/AdminUserDetailModal'
import AdminCatalogTab from '../components/admin/AdminCatalogTab'
import AdminSystemTab from '../components/admin/AdminSystemTab'
import AdminNotificationBell from '../components/admin/AdminNotificationBell'
import AdminNotificationsTab from '../components/admin/AdminNotificationsTab'
import '../styles/admin.css'

type TabType =
  | 'overview'
  | 'notifications'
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

const PAGE_SIZE = 20

export default function AdminDashboardPage() {
  const { user, isAuthenticated, logout } = useAuth()
  const navigate = useNavigate()
  const [activeTab, setActiveTab] = useState<TabType>('overview')
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false)

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsMobileMenuOpen(false)
    }
    const onResize = () => {
      if (window.innerWidth > 960) setIsMobileMenuOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('resize', onResize)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('resize', onResize)
    }
  }, [])

  const handleSelectTab = (tab: TabType) => {
    setActiveTab(tab)
    setIsMobileMenuOpen(false)
  }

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
  const [refreshing, setRefreshing] = useState(false)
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
  const [subTabRefreshKey, setSubTabRefreshKey] = useState(0)
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const showNotification = (message: string, type: 'success' | 'error' = 'success') => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current)
    }
    setNotification({ type, message })
    toastTimerRef.current = setTimeout(() => {
      setNotification(null)
      toastTimerRef.current = null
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

  const fetchUsers = async (override?: { search?: string; role?: string; approvalStatus?: string }) => {
    try {
      setLoading(true)
      const res = await adminApi.getUsers({
        search: override?.search !== undefined ? override.search : userSearch,
        role: override?.role !== undefined ? override.role : userRoleFilter,
        approvalStatus: override?.approvalStatus !== undefined ? override.approvalStatus : userApprovalFilter,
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

  const fetchRooms = async (override?: {
    search?: string
    houseId?: string
    status?: string
    aiReviewStatus?: string
  }) => {
    try {
      setLoading(true)
      const res = await adminApi.getRooms({
        search: override?.search !== undefined ? override.search : roomSearch,
        houseId: override?.houseId !== undefined ? override.houseId : roomHouseFilter,
        status: override?.status !== undefined ? override.status : roomStatusFilter,
        aiReviewStatus: override?.aiReviewStatus !== undefined ? override.aiReviewStatus : roomAiStatusFilter,
      })
      setRoomsList(res.rooms || [])
      setRoomPage(1)
    } catch (err: any) {
      showNotification(err.message || 'Lỗi tải danh sách bài đăng', 'error')
    } finally {
      setLoading(false)
    }
  }

  const handleResetUserFilters = () => {
    const filtersAlreadyDefault = userRoleFilter === 'all' && userApprovalFilter === 'all'
    setUserSearch('')
    setUserRoleFilter('all')
    setUserApprovalFilter('all')
    if (filtersAlreadyDefault) {
      fetchUsers({ search: '', role: 'all', approvalStatus: 'all' })
    }
  }

  const handleResetHouseFilters = () => {
    setHouseSearch('')
    fetchHouses('')
  }

  const handleResetRoomFilters = () => {
    const filtersAlreadyDefault =
      roomHouseFilter === 'all' && roomStatusFilter === 'all' && roomAiStatusFilter === 'all'
    setRoomSearch('')
    setRoomHouseFilter('all')
    setRoomStatusFilter('all')
    setRoomAiStatusFilter('all')
    if (filtersAlreadyDefault) {
      fetchRooms({ search: '', houseId: 'all', status: 'all', aiReviewStatus: 'all' })
    }
  }

  const handleRefreshAll = async () => {
    if (refreshing) return
    setRefreshing(true)
    const minSpin = new Promise((r) => setTimeout(r, 420))
    const tasks: Promise<unknown>[] = [fetchStatsAndAnalytics()]
    setNotifRefreshTick((t) => t + 1)
    if (activeTab === 'approvals') tasks.push(fetchPendingUsers())
    if (activeTab === 'users') tasks.push(fetchUsers())
    if (activeTab === 'houses') tasks.push(fetchHouses())
    if (activeTab === 'rooms') tasks.push(fetchRooms())
    if (activeTab === 'catalog' || activeTab === 'settings') {
      setSubTabRefreshKey((k) => k + 1)
    }
    await Promise.all([...tasks, minSpin])
    setRefreshing(false)
    showNotification('Đã làm mới dữ liệu')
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
    { id: 'notifications', label: 'Thông báo' },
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

  return (
    <div className="admin-shell">
      {/* Toast Notification */}
      {notification && (
        <div
          className={`admin-toast ${
            notification.type === 'success' ? 'admin-toast--success' : 'admin-toast--error'
          }`}
        >
          {notification.message}
        </div>
      )}

      {/* Backdrop đóng menu khi mở trên điện thoại */}
      <div
        className={`admin-sidebar-backdrop ${isMobileMenuOpen ? 'open' : ''}`}
        onClick={() => setIsMobileMenuOpen(false)}
        aria-hidden="true"
      />

      {/* ================= FIXED LEFT SIDEBAR / MOBILE DRAWER ================= */}
      <aside className={`admin-sidebar ${isMobileMenuOpen ? 'open' : ''}`}>
        <div>
          <div className="admin-sidebar-brand">
            <div>
              <div style={{ fontWeight: '800', fontSize: '1.05rem', letterSpacing: '0.04em', color: '#ffffff' }}>
                ADMIN PORTAL
              </div>
              <div style={{ fontSize: '0.74rem', color: '#94a3b8', marginTop: '3px', whiteSpace: 'nowrap' }}>
                Quản trị hệ thống Đà Nẵng
              </div>
            </div>
            <button
              type="button"
              className="admin-sidebar-close"
              onClick={() => setIsMobileMenuOpen(false)}
              aria-label="Đóng menu"
            >
              ×
            </button>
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
                      onClick={() => handleSelectTab(item.id)}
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

        <div className="admin-sidebar-footer">
          <Link
            to="/"
            onClick={() => setIsMobileMenuOpen(false)}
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
            onClick={() => {
              setIsMobileMenuOpen(false)
              handleLogoutAdmin()
            }}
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
      <main className="admin-main">
        <header className="admin-header">
          <div className="admin-header-left">
            <button
              type="button"
              className="admin-menu-toggle"
              onClick={() => setIsMobileMenuOpen((open) => !open)}
              aria-label="Mở menu quản trị"
              aria-expanded={isMobileMenuOpen}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                <line x1="3" y1="6" x2="21" y2="6" />
                <line x1="3" y1="12" x2="21" y2="12" />
                <line x1="3" y1="18" x2="21" y2="18" />
              </svg>
            </button>

            <h2 className="admin-header-title">
              {activeTab === 'overview' && 'Tổng quan hệ thống'}
              {activeTab === 'notifications' && 'Trung tâm thông báo'}
              {activeTab === 'approvals' && 'Duyệt tài khoản'}
              {activeTab === 'users' && 'Người dùng & Phân quyền'}
              {activeTab === 'houses' && 'Cơ sở & Dãy trọ'}
              {activeTab === 'rooms' && 'Bài đăng & Kiểm duyệt tự động'}
              {activeTab === 'catalog' && 'Danh mục phòng & Tiện ích'}
              {activeTab === 'settings' && 'Hệ thống & Nhật ký'}
            </h2>
          </div>

          <div className="admin-header-actions">
            <button
              type="button"
              className={`admin-btn admin-refresh-btn ${refreshing ? 'spinning' : ''}`}
              disabled={refreshing}
              onClick={handleRefreshAll}
            >
              <svg
                className="admin-refresh-icon"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                <polyline points="21 3 21 9 15 9" />
              </svg>
              <span>Làm mới</span>
            </button>

            <AdminNotificationBell
              refreshTrigger={notifRefreshTick}
              onNavigateTab={(tab) => handleSelectTab(tab)}
              onOpenPost={(postId) => setDetailPostId(postId)}
              onOpenAllNotifications={() => handleSelectTab('notifications')}
            />

            <span className="admin-header-divider" aria-hidden="true" />

            <div className="admin-header-profile" title={user?.email || user?.name || 'Quản trị viên'}>
              <span className="admin-header-avatar">
                {getInitials(user?.name || user?.email || 'AD')}
              </span>
              <div className="admin-header-profile-meta">
                <span className="admin-header-profile-name">{user?.name || 'Quản trị viên'}</span>
                <span className="admin-header-profile-role">Quản trị viên</span>
              </div>
            </div>
          </div>
        </header>

        <div className="admin-content">
          {/* TAB 1: OVERVIEW */}
          {activeTab === 'overview' && (
            <AdminOverviewTab
              stats={stats}
              analytics={analytics}
              onNavigateTab={(tab, preset) => {
                if (tab === 'users') {
                  setUserSearch('')
                  setUserApprovalFilter('all')
                  if (preset?.userRole !== undefined) setUserRoleFilter(preset.userRole)
                }
                if (tab === 'rooms' && preset) {
                  setRoomSearch('')
                  setRoomHouseFilter('all')
                  if (preset.roomStatus !== undefined) setRoomStatusFilter(preset.roomStatus)
                  if (preset.roomAiStatus !== undefined) setRoomAiStatusFilter(preset.roomAiStatus)
                }
                setActiveTab(tab)
              }}
            />
          )}

          {/* TAB 1B: NOTIFICATIONS CENTER */}
          {activeTab === 'notifications' && (
            <AdminNotificationsTab
              refreshTrigger={notifRefreshTick}
              onNavigateTab={(tab) => setActiveTab(tab)}
              onOpenPost={(postId) => setDetailPostId(postId)}
              onOpenUser={(userId) => setDetailUserId(userId)}
              onNotify={showNotification}
            />
          )}

          {/* TAB 2: APPROVALS */}
          {activeTab === 'approvals' && (
            <AdminApprovalsTab
              pendingUsersList={pendingUsersList}
              loading={loading}
              actionLoadingId={actionLoadingId}
              onApprove={handleApproveUser}
              onReject={handleRejectUser}
              onPreviewImage={setPreviewImage}
            />
          )}

          {/* TAB 3: USERS MANAGEMENT */}
          {activeTab === 'users' && (
            <AdminUsersTab
              usersList={usersList}
              currentAdminId={user?.id ? Number(user.id) : undefined}
              loading={loading}
              actionLoadingId={actionLoadingId}
              userSearch={userSearch}
              userRoleFilter={userRoleFilter}
              userApprovalFilter={userApprovalFilter}
              currentPage={userPage}
              pageSize={PAGE_SIZE}
              onSearchChange={setUserSearch}
              onRoleFilterChange={setUserRoleFilter}
              onApprovalFilterChange={setUserApprovalFilter}
              onSearchSubmit={() => fetchUsers()}
              onResetFilters={handleResetUserFilters}
              onPageChange={setUserPage}
              onOpenDetail={setDetailUserId}
              onToggleLock={handleToggleLockUser}
              onDelete={handleDeleteUser}
            />
          )}

          {/* TAB 4: HOUSES */}
          {activeTab === 'houses' && (
            <AdminHousesTab
              housesList={housesList}
              loading={loading}
              houseSearch={houseSearch}
              currentPage={housePage}
              pageSize={PAGE_SIZE}
              onSearchChange={setHouseSearch}
              onSearchSubmit={() => fetchHouses()}
              onResetFilters={handleResetHouseFilters}
              onPageChange={setHousePage}
              onPreviewImage={setPreviewImage}
              onViewPosts={(hId) => {
                setRoomHouseFilter(hId)
                setActiveTab('rooms')
              }}
            />
          )}

          {/* TAB 5: POSTS & AI MODERATION */}
          {activeTab === 'rooms' && (
            <AdminPostsTab
              roomsList={roomsList}
              housesList={housesList}
              loading={loading}
              actionLoadingId={actionLoadingId}
              roomSearch={roomSearch}
              roomHouseFilter={roomHouseFilter}
              roomStatusFilter={roomStatusFilter}
              roomAiStatusFilter={roomAiStatusFilter}
              quickCounts={{
                all: Number(stats?.posts?.total_posts ?? stats?.rooms?.total_rooms ?? 0),
                pending:
                  analytics?.postStatusBreakdown != null
                    ? Number(analytics.postStatusBreakdown.pending || 0) + Number(analytics.postStatusBreakdown.needs_review || 0)
                    : Number(stats?.posts?.pending_posts ?? 0),
                aiFlagged: Number(stats?.posts?.ai_flagged_posts || 0),
                approved: Number(analytics?.postStatusBreakdown?.approved ?? stats?.posts?.active_posts ?? 0),
                rejected: Number(analytics?.postStatusBreakdown?.rejected ?? stats?.posts?.rejected_posts ?? 0),
              }}
              currentPage={roomPage}
              pageSize={PAGE_SIZE}
              onSearchChange={setRoomSearch}
              onHouseFilterChange={setRoomHouseFilter}
              onStatusFilterChange={setRoomStatusFilter}
              onAiStatusFilterChange={setRoomAiStatusFilter}
              onSelectQuickTab={(status, aiStatus) => {
                setRoomStatusFilter(status)
                setRoomAiStatusFilter(aiStatus)
              }}
              onSearchSubmit={() => fetchRooms()}
              onResetFilters={handleResetRoomFilters}
              onPageChange={setRoomPage}
              onOpenDetail={setDetailPostId}
              onDelete={handleDeleteRoom}
            />
          )}
          {activeTab === 'catalog' && <AdminCatalogTab key={`catalog-${subTabRefreshKey}`} onNotify={showNotification} />}

          {/* TAB 8: SYSTEM & AUDIT LOGS */}
          {activeTab === 'settings' && (
            <AdminSystemTab key={`settings-${subTabRefreshKey}`} user={user} analytics={analytics} onNotify={showNotification} />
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
            currentAdminId={user?.id ? Number(user.id) : undefined}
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
