import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useRooms } from '../context/RoomContext'
import { useToast } from '../context/ToastContext'
import type { Room } from '../data/sampleRooms'
import { appointmentApi, postApi, type ViewingAppointment } from '../services/api'

function formatDisplayDate(dateStr?: string) {
  if (!dateStr) return '—'
  const parts = dateStr.split('-')
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`
  }
  return dateStr
}

const DEFAULT_ROOM_TYPE_LABELS: Record<string, string> = {
  private: 'Phòng đơn',
  single: 'Phòng đơn',
  double: 'Phòng đôi',
  shared: 'Ở ghép',
  studio: 'Studio / Căn hộ mini',
  mini_apartment: 'Căn hộ mini',
  whole_house: 'Nguyên căn',
}

export default function MyRoomsPage() {
  const { user, isAuthenticated } = useAuth()
  const { deleteRoom, refreshRooms } = useRooms()
  const { showToast } = useToast()
  const location = useLocation()
  const [activeTab, setActiveTab] = useState<'rooms' | 'appointments'>(() => {
    return (location.state as any)?.tab === 'appointments' ? 'appointments' : 'rooms'
  })
  const [myRooms, setMyRooms] = useState<Room[]>([])
  const [loadingRooms, setLoadingRooms] = useState(false)
  const [togglingRoomId, setTogglingRoomId] = useState<number | null>(null)
  const [roomTypeMap, setRoomTypeMap] = useState<Record<string, string>>(DEFAULT_ROOM_TYPE_LABELS)
  const [appointments, setAppointments] = useState<ViewingAppointment[]>([])
  const [loadingAppointments, setLoadingAppointments] = useState(false)
  const [updatingId, setUpdatingId] = useState<number | null>(null)

  // Bộ lọc cho danh sách bài đăng
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'available' | 'pending' | 'rented'>('all')

  const getRoomTypeLabel = (code?: string) => {
    if (!code) return 'Phòng trọ'
    return roomTypeMap[code.toLowerCase()] || roomTypeMap[code] || code
  }

  const loadMyRooms = async () => {
    if (!user) return
    try {
      setLoadingRooms(true)
      const data = await postApi.getMyPosts(user.email)
      const list = data?.posts || data?.rooms || []
      setMyRooms(Array.isArray(list) ? list : [])
    } catch (err) {
      console.error('Lỗi khi tải danh sách bài đăng cá nhân:', err)
    } finally {
      setLoadingRooms(false)
    }
  }

  useEffect(() => {
    postApi
      .getRoomTypes()
      .then((res) => {
        if (Array.isArray(res?.roomTypes) && res.roomTypes.length > 0) {
          const map: Record<string, string> = { ...DEFAULT_ROOM_TYPE_LABELS }
          res.roomTypes.forEach((rt) => {
            if (rt.code && rt.name) {
              map[rt.code.toLowerCase()] = rt.name
            }
          })
          setRoomTypeMap(map)
        }
      })
      .catch(() => { })
  }, [])

  const isRoomPending = (r: Room) =>
    r.status === 'pending' ||
    r.status === 'needs_revision' ||
    r.status === 'needs_review' ||
    (r as any).aiReviewStatus === 'pending_review'

  const isRoomRentedOrHidden = (r: Room) =>
    r.status === 'rented' ||
    r.status === 'hidden' ||
    r.status === 'rejected' ||
    r.status === 'expired' ||
    (r as any).aiReviewStatus === 'rejected'

  const isRoomActive = (r: Room) => !isRoomPending(r) && !isRoomRentedOrHidden(r)

  // Danh sách bài đăng sau khi lọc
  const filteredRooms = myRooms.filter((room) => {
    const matchesSearch =
      !searchQuery.trim() ||
      room.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (room.address || '').toLowerCase().includes(searchQuery.toLowerCase())

    const matchesStatus =
      statusFilter === 'all' ||
      (statusFilter === 'available' && isRoomActive(room)) ||
      (statusFilter === 'pending' && isRoomPending(room)) ||
      (statusFilter === 'rented' && isRoomRentedOrHidden(room))

    return matchesSearch && matchesStatus
  })

  const availableCount = myRooms.filter(isRoomActive).length
  const pendingCount = myRooms.filter(isRoomPending).length
  const rentedCount = myRooms.filter(isRoomRentedOrHidden).length

  useEffect(() => {
    if ((location.state as any)?.tab) {
      setActiveTab((location.state as any).tab)
    }
  }, [location.state])

  useEffect(() => {
    if (isAuthenticated && user) {
      loadMyRooms()
      loadAppointments()
    }
  }, [isAuthenticated, user?.email, location.key])

  const loadAppointments = async () => {
    try {
      setLoadingAppointments(true)
      const data = await appointmentApi.getAppointments()
      setAppointments(data.appointments || [])
    } catch (err) {
      console.error('Lỗi khi tải danh sách lịch hẹn:', err)
    } finally {
      setLoadingAppointments(false)
    }
  }

  const handleStatusChange = async (id: number, newStatus: ViewingAppointment['status']) => {
    try {
      setUpdatingId(id)
      await appointmentApi.updateAppointmentStatus(id, newStatus)
      setAppointments((prev) =>
        prev.map((app) => (app.id === id ? { ...app, status: newStatus } : app))
      )
      window.dispatchEvent(new Event('appointment-updated'))
      showToast({
        type: 'success',
        title: 'Cập nhật thành công',
        message: `Đã cập nhật trạng thái lịch hẹn sang: ${
          newStatus === 'confirmed'
            ? 'Đã xác nhận'
            : newStatus === 'completed'
              ? 'Đã xem phòng'
              : newStatus === 'cancelled'
                ? 'Đã hủy'
                : 'Chờ xác nhận'
        }`,
      })
    } catch (err) {
      console.error('Không thể cập nhật trạng thái:', err)
      showToast({
        type: 'error',
        title: 'Cập nhật thất bại',
        message: 'Có lỗi xảy ra khi cập nhật trạng thái lịch hẹn.',
      })
    } finally {
      setUpdatingId(null)
    }
  }

  const handleDeleteAppointment = async (id: number) => {
    if (window.confirm('Bạn có chắc chắn muốn xóa lịch hẹn này không?')) {
      try {
        await appointmentApi.deleteAppointment(id)
        setAppointments((prev) => prev.filter((app) => app.id !== id))
        window.dispatchEvent(new Event('appointment-updated'))
        showToast({
          type: 'info',
          title: 'Đã xóa lịch hẹn',
          message: 'Lịch xem phòng đã được xóa khỏi danh sách.',
        })
      } catch (err) {
        console.error('Không thể xóa lịch hẹn:', err)
        showToast({
          type: 'error',
          title: 'Xóa thất bại',
          message: 'Không thể xóa lịch hẹn lúc này.',
        })
      }
    }
  }

  if (!isAuthenticated || !user) {
    return (
      <div className="auth-required-box">
        <div className="auth-required-content">
          <h2>Yêu cầu Đăng nhập Chủ trọ</h2>
          <p>Vui lòng đăng nhập để xem danh sách phòng và quản lý các lịch hẹn xem phòng của bạn.</p>
          <div className="auth-required-actions">
            <Link to="/login" state={{ from: { pathname: '/my-rooms' } }} className="btn-primary">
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

  const handleDelete = async (id: number, title: string) => {
    if (window.confirm(`Bạn có chắc chắn muốn xóa bài đăng "${title}" không?`)) {
      try {
        await deleteRoom(id)
        setMyRooms((prev) => prev.filter((r) => r.id !== id))
        showToast({
          type: 'info',
          title: 'Đã xóa bài đăng',
          message: `Đã xóa bài đăng "${title}" thành công.`,
        })
      } catch (err) {
        showToast({
          type: 'error',
          title: 'Xóa thất bại',
          message: 'Không thể xóa bài đăng lúc này.',
        })
      }
    }
  }

  const handleToggleRoomStatus = async (room: Room) => {
    const isCurrentlyRented = room.status === 'rented'
    const nextStatus = isCurrentlyRented ? 'active' : 'rented'
    try {
      setTogglingRoomId(room.id)
      const res = await postApi.updatePost(room.id, { status: nextStatus })
      const updated = res?.post || res?.room
      setMyRooms((prev) =>
        prev.map((r) => (r.id === room.id ? (updated || { ...r, status: nextStatus }) : r))
      )
      refreshRooms().catch(() => { })
      showToast({
        type: 'success',
        title: 'Đã cập nhật trạng thái',
        message:
          nextStatus === 'rented'
            ? `Đã chuyển "${room.title}" sang trạng thái Đã thuê (tạm ẩn khỏi danh sách tìm phòng).`
            : `Đã mở lại "${room.title}" sang trạng thái Còn phòng.`,
      })
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Cập nhật thất bại',
        message: 'Không thể đổi trạng thái phòng lúc này.',
      })
    } finally {
      setTogglingRoomId(null)
    }
  }

  return (
    <div className="my-rooms-container">
      {/* 1. Light Minimalist Profile Header */}


      {/* 2. Interactive KPI Status Cards (click to filter) */}
      <div className="my-kpi-grid">
        <button
          type="button"
          className={`my-kpi-card ${activeTab === 'rooms' && statusFilter === 'all' ? 'active' : ''}`}
          onClick={() => {
            setActiveTab('rooms')
            setStatusFilter('all')
          }}
        >
          <span className="my-kpi-label">Tổng bài đăng</span>
          <span className="my-kpi-value">{myRooms.length}</span>
        </button>

        <button
          type="button"
          className={`my-kpi-card ${activeTab === 'rooms' && statusFilter === 'available' ? 'active' : ''}`}
          onClick={() => {
            setActiveTab('rooms')
            setStatusFilter('available')
          }}
        >
          <span className="my-kpi-label">Đang hiển thị</span>
          <span className="my-kpi-value is-success">{availableCount}</span>
        </button>

        <button
          type="button"
          className={`my-kpi-card ${activeTab === 'rooms' && statusFilter === 'pending' ? 'active' : ''}`}
          onClick={() => {
            setActiveTab('rooms')
            setStatusFilter('pending')
          }}
        >
          <span className="my-kpi-label">Chờ duyệt / Cần sửa</span>
          <span className="my-kpi-value is-warning">{pendingCount}</span>
        </button>

        <button
          type="button"
          className={`my-kpi-card ${activeTab === 'rooms' && statusFilter === 'rented' ? 'active' : ''}`}
          onClick={() => {
            setActiveTab('rooms')
            setStatusFilter('rented')
          }}
        >
          <span className="my-kpi-label">Đã thuê / Tạm ẩn</span>
          <span className="my-kpi-value is-muted">{rentedCount}</span>
        </button>
      </div>

      {/* 3. Compact Unified Engagement Strip */}
      <div className="my-engagement-strip">
        <div className="my-engagement-cell">
          <span className="my-engagement-num">
            {myRooms.reduce((acc, r) => acc + (r.viewCount || 0), 0)}
          </span>
          <span className="my-engagement-label">Lượt xem bài</span>
        </div>
        <div className="my-engagement-cell">
          <span className="my-engagement-num">
            {myRooms.reduce((acc, r) => acc + (r.contactClicks || 0), 0)}
          </span>
          <span className="my-engagement-label">Lượt gọi điện</span>
        </div>
        <div className="my-engagement-cell">
          <span className="my-engagement-num">
            {myRooms.reduce((acc, r) => acc + (r.zaloClicks || 0), 0)}
          </span>
          <span className="my-engagement-label">Lượt nhắn Zalo</span>
        </div>
        <div className="my-engagement-cell">
          <span className="my-engagement-num">
            {Math.max(
              myRooms.reduce((acc, r) => acc + (r.appointmentCount || 0), 0),
              appointments.length
            )}
          </span>
          <span className="my-engagement-label">Lịch hẹn xem phòng</span>
        </div>
      </div>

      {/* 4. Unified Workspace Card (Tabs + Filters + Table) */}
      <div className="my-workspace-card">
        <div className="my-workspace-toolbar">
          <div className="my-segmented-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'rooms'}
              className={`my-seg-tab ${activeTab === 'rooms' ? 'active' : ''}`}
              onClick={() => setActiveTab('rooms')}
            >
              Bài đăng <span className="my-tab-count">{myRooms.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'appointments'}
              className={`my-seg-tab ${activeTab === 'appointments' ? 'active' : ''}`}
              onClick={() => setActiveTab('appointments')}
            >
              Lịch hẹn xem phòng <span className="my-tab-count">{appointments.length}</span>
            </button>
          </div>

          {activeTab === 'rooms' ? (
            <div className="my-toolbar-controls">
              <div className="my-search-wrap">
                <svg
                  className="my-search-icon"
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <circle cx="11" cy="11" r="8" />
                  <line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
                <input
                  type="text"
                  className="my-toolbar-input"
                  placeholder="Tìm theo tiêu đề, địa chỉ..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>
              <select
                className="my-toolbar-select"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as any)}
              >
                <option value="all">Tất cả trạng thái</option>
                <option value="available">Đang hiển thị</option>
                <option value="pending">Chờ duyệt / Cần sửa</option>
                <option value="rented">Đã thuê / Tạm ẩn</option>
              </select>
            </div>
          ) : (
            <div className="my-toolbar-controls">
              <button
                type="button"
                className="my-action-btn"
                onClick={loadAppointments}
              >
                Làm mới danh sách
              </button>
            </div>
          )}
        </div>

        {activeTab === 'rooms' ? (
          loadingRooms ? (
            <div className="my-empty-inline">
              <p>Đang tải danh sách bài đăng...</p>
            </div>
          ) : filteredRooms.length === 0 ? (
            <div className="my-empty-inline">
              <h3>{searchQuery || statusFilter !== 'all' ? 'Không tìm thấy bài đăng phù hợp' : 'Bạn chưa có bài đăng nào'}</h3>
              <p>
                {searchQuery || statusFilter !== 'all'
                  ? 'Thử thay đổi từ khóa tìm kiếm hoặc điều kiện lọc.'
                  : 'Hãy tạo bài đăng phòng trọ mới để khách thuê có thể tìm kiếm và liên hệ.'}
              </p>
              <Link to="/create-room" className="btn-primary my-btn-create">
                + Đăng tin mới
              </Link>
            </div>
          ) : (
            <div className="table-responsive">
              <table className="my-rooms-table">
                <thead>
                  <tr>
                    <th style={{ width: '29%', textAlign: 'center' }}>Phòng</th>
                    <th style={{ width: '14%', textAlign: 'center' }}>Khu vực</th>
                    <th style={{ width: '10%', textAlign: 'center' }}>Giá thuê</th>
                    <th style={{ width: '9%', textAlign: 'center' }}>Tương tác</th>
                    <th style={{ width: '11%', textAlign: 'center' }}>Trạng thái</th>
                    <th style={{ width: '9%', textAlign: 'center' }}>Ngày đăng</th>
                    <th style={{ width: '13%', textAlign: 'center' }}>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRooms.map((room) => {
                    const isAvailable = room.status !== 'rented'
                    return (
                      <tr key={room.id}>
                        <td className="room-col">
                          <div className="room-cell-info">
                            <img
                              src={
                                room.images?.[0] ||
                                'https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?auto=format&fit=crop&w=800&q=80'
                              }
                              alt={room.title}
                              className="room-cell-thumb"
                            />
                            <div style={{ minWidth: 0, flex: 1, overflow: 'hidden' }}>
                              <Link to={`/rooms/${room.id}`} className="room-cell-title" title={room.title}>
                                {room.title}
                              </Link>
                              <div className="room-cell-type">{getRoomTypeLabel(room.roomType)}</div>
                              {(room as any).aiFlags && (room as any).aiFlags.length > 0 && (
                                <div className="my-ai-note">
                                  {(room as any).aiFlags[0]}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                        <td>
                          <span className="location-text">
                            {room.district || '—'}
                          </span>
                        </td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          <strong className="price-text">
                            {room.price.toLocaleString('vi-VN')}₫
                          </strong>
                          <div style={{ fontSize: '0.76rem', color: '#64748b', marginTop: '2px' }}>
                            {room.area} m²
                          </div>
                        </td>
                        <td>
                          <div className="my-metrics-col">
                            <span title="Lượt xem bài đăng">
                              <strong>{room.viewCount || 0}</strong> xem
                            </span>
                            <span title="Lượt khách bấm gọi hoặc nhắn Zalo">
                              <strong>{(room.contactClicks || 0) + (room.zaloClicks || 0)}</strong> liên hệ
                            </span>
                            <span title="Số lịch hẹn xem phòng đã đặt">
                              <strong>{room.appointmentCount || 0}</strong> lịch hẹn
                            </span>
                          </div>
                        </td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          {room.status === 'needs_revision' ? (
                            <span
                              className="my-status-pill is-revision"
                              title={(room as any).aiSummary || 'Admin yêu cầu chỉnh sửa bài đăng'}
                            >
                              <span className="dot" />
                              Cần chỉnh sửa
                            </span>
                          ) : room.status === 'pending' || room.status === 'needs_review' || (room as any).aiReviewStatus === 'pending_review' ? (
                            <span
                              className="my-status-pill is-pending"
                              title={(room as any).aiFlags?.join('; ') || 'Đang chờ Admin duyệt'}
                            >
                              <span className="dot" />
                              Chờ duyệt
                            </span>
                          ) : room.status === 'rejected' || (room as any).aiReviewStatus === 'rejected' ? (
                            <span
                              className="my-status-pill is-rejected"
                              title={(room as any).aiFlags?.join('; ') || 'Bài đăng bị từ chối'}
                            >
                              <span className="dot" />
                              Bị từ chối
                            </span>
                          ) : room.status === 'hidden' ? (
                            <span className="my-status-pill is-muted">
                              <span className="dot" />
                              Đã ẩn
                            </span>
                          ) : room.status === 'expired' ? (
                            <span className="my-status-pill is-muted">
                              <span className="dot" />
                              Hết hạn
                            </span>
                          ) : (
                            <button
                              type="button"
                              className={`my-status-pill is-toggle ${isAvailable ? 'is-available' : 'is-rented'}`}
                              disabled={togglingRoomId === room.id}
                              onClick={() => handleToggleRoomStatus(room)}
                              title={
                                isAvailable
                                  ? 'Bấm để chuyển sang Đã thuê (tạm ẩn khỏi tìm kiếm)'
                                  : 'Bấm để mở lại Còn phòng'
                              }
                            >
                              <span className="dot" />
                              {togglingRoomId === room.id
                                ? 'Đang lưu...'
                                : isAvailable
                                  ? 'Hiển thị'
                                  : 'Ẩn bài đăng'}
                            </button>
                          )}
                        </td>
                        <td style={{ whiteSpace: 'nowrap', color: '#475569', fontSize: '0.82rem' }}>
                          {formatDisplayDate(room.postedDate)}
                        </td>
                        <td style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>
                          <div className="my-table-actions">
                            <Link
                              to={`/rooms/${room.id}`}
                              className="my-action-btn"
                              title="Xem chi tiết"
                            >
                              Xem
                            </Link>
                            <Link
                              to={`/rooms/${room.id}/edit`}
                              className="my-action-btn"
                              title="Chỉnh sửa bài đăng"
                            >
                              Sửa
                            </Link>
                            <button
                              type="button"
                              className="my-action-btn is-danger"
                              onClick={() => handleDelete(room.id, room.title)}
                              title="Xóa bài đăng"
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
          )
        ) : loadingAppointments ? (
          <div className="my-empty-inline">
            <p>Đang tải danh sách lịch hẹn...</p>
          </div>
        ) : appointments.length === 0 ? (
          <div className="my-empty-inline">
            <h3>Chưa có lịch hẹn xem phòng nào</h3>
            <p>Khi khách đặt lịch xem phòng trên trang bài đăng, thông tin sẽ hiển thị tại đây.</p>
          </div>
        ) : (
          <div className="table-responsive">
            <table className="my-rooms-table appointments-table">
              <thead>
                <tr>
                  <th style={{ width: '15%' }}>Khách xem</th>
                  <th style={{ width: '15%' }}>SĐT / Zalo</th>
                  <th style={{ width: '21%' }}>Phòng quan tâm</th>
                  <th style={{ width: '14%' }}>Lịch hẹn</th>
                  <th style={{ width: '14%' }}>Ghi chú</th>
                  <th style={{ width: '14%' }}>Trạng thái</th>
                  <th style={{ width: '7%', textAlign: 'right' }}>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {appointments.map((app) => (
                  <tr key={app.id}>
                    <td>
                      <strong style={{ color: '#0f172a', fontSize: '0.86rem' }}>{app.visitorName}</strong>
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-start' }}>
                        <a
                          href={`tel:${app.phone}`}
                          style={{ color: '#0f172a', fontWeight: 600, textDecoration: 'none', fontSize: '0.84rem' }}
                        >
                          {app.phone}
                        </a>
                        <a
                          href={`https://zalo.me/${app.phone.replace(/[^0-9]/g, '')}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn-table-zalo"
                          title="Mở chat Zalo với khách hàng"
                        >
                          Nhắn Zalo
                        </a>
                      </div>
                    </td>
                    <td>
                      <Link
                        to={`/rooms/${app.roomId}`}
                        className="room-cell-title"
                        title={app.roomTitle || `Phòng #${app.roomId}`}
                      >
                        {app.roomTitle || `Phòng #${app.roomId}`}
                      </Link>
                    </td>
                    <td>
                      <div style={{ fontWeight: 600, fontSize: '0.82rem', color: '#0f172a', whiteSpace: 'nowrap' }}>
                        {formatDisplayDate(app.viewingDate)}
                      </div>
                      <div style={{ fontSize: '0.75rem', color: '#64748b', whiteSpace: 'nowrap', marginTop: '2px' }}>
                        {app.viewingTime}
                      </div>
                    </td>
                    <td>
                      <div
                        style={{
                          fontSize: '0.8rem',
                          color: '#475569',
                          display: '-webkit-box',
                          WebkitLineClamp: 2,
                          WebkitBoxOrient: 'vertical',
                          overflow: 'hidden',
                        }}
                        title={app.note || '—'}
                      >
                        {app.note || '—'}
                      </div>
                    </td>
                    <td>
                      <select
                        value={app.status}
                        disabled={updatingId === app.id}
                        onChange={(e) =>
                          handleStatusChange(
                            app.id,
                            e.target.value as ViewingAppointment['status']
                          )
                        }
                        className={`my-app-status-select is-${app.status}`}
                      >
                        <option value="pending">Chờ xác nhận</option>
                        <option value="confirmed">Đã xác nhận</option>
                        <option value="completed">Đã xem phòng</option>
                        <option value="cancelled">Đã hủy</option>
                      </select>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <button
                        type="button"
                        className="my-action-btn is-danger"
                        onClick={() => handleDeleteAppointment(app.id)}
                        title="Xóa lịch hẹn"
                      >
                        Xóa
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
