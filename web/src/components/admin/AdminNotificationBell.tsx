import { useState, useEffect, useRef, useMemo } from 'react'
import { adminApi } from '../../services/api'

export interface AdminNotificationItem {
  id: string
  category: 'user_registration' | 'post_review'
  type: 'pending' | 'rejected'
  title: string
  message: string
  createdAt: string
  targetTab: 'approvals' | 'rooms'
  userId?: number
  postId?: number
}

interface AdminNotificationBellProps {
  refreshTrigger?: number
  onNavigateTab: (tab: 'approvals' | 'rooms') => void
  onOpenPost?: (postId: number) => void
  onOpenAllNotifications?: () => void
}

const READ_STORAGE_KEY = 'admin_read_notifications_v1'
export const DELETED_STORAGE_KEY = 'admin_deleted_notifications_v1'

function formatRelativeTime(dateStr?: string): string {
  if (!dateStr) return ''
  try {
    const date = new Date(dateStr)
    const now = new Date()
    const diffMs = now.getTime() - date.getTime()
    if (diffMs < 0) return 'Vừa xong'
    const diffMin = Math.floor(diffMs / (1000 * 60))
    if (diffMin < 1) return 'Vừa xong'
    if (diffMin < 60) return `${diffMin} phút trước`
    const diffHours = Math.floor(diffMin / 60)
    if (diffHours < 24) return `${diffHours} giờ trước`
    const diffDays = Math.floor(diffHours / 24)
    if (diffDays === 1) return 'Hôm qua'
    if (diffDays < 7) return `${diffDays} ngày trước`
    return date.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' })
  } catch {
    return ''
  }
}

function getStoredReadIds(): string[] {
  try {
    const raw = localStorage.getItem(READ_STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function getStoredDeletedAdminNotifIds(): string[] {
  try {
    const raw = localStorage.getItem(DELETED_STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function AdminNotifIcon({ category, type }: { category: 'user_registration' | 'post_review'; type: 'pending' | 'rejected' }) {
  if (category === 'user_registration') {
    return (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
        <circle cx="8.5" cy="7" r="4" />
        <line x1="20" y1="8" x2="20" y2="14" />
        <line x1="23" y1="11" x2="17" y2="11" />
      </svg>
    )
  }
  if (type === 'rejected') {
    return (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10" />
        <line x1="12" y1="8" x2="12" y2="12" />
        <line x1="12" y1="16" x2="12.01" y2="16" />
      </svg>
    )
  }
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <polyline points="12 6 12 12 16 14" />
    </svg>
  )
}

export default function AdminNotificationBell({
  refreshTrigger = 0,
  onNavigateTab,
  onOpenPost,
  onOpenAllNotifications,
}: AdminNotificationBellProps) {
  const [items, setItems] = useState<AdminNotificationItem[]>([])
  const [readIds, setReadIds] = useState<string[]>(() => getStoredReadIds())
  const [deletedIds, setDeletedIds] = useState<string[]>(() => getStoredDeletedAdminNotifIds())
  const [isOpen, setIsOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [activeFilter, setActiveFilter] = useState<'all' | 'user_registration' | 'post_review'>('all')
  const dropdownRef = useRef<HTMLDivElement>(null)

  const fetchAdminNotifs = async () => {
    try {
      setLoading(true)
      const res = await adminApi.getNotifications()
      setItems(res.items || [])
    } catch (err) {
      console.error('Không thể tải thông báo Admin:', err)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchAdminNotifs()
    // Dự phòng đồng bộ ngầm mỗi 2 phút (cập nhật tức thì đã có luồng SSE)
    const interval = setInterval(fetchAdminNotifs, 120000)
    const syncRead = () => setReadIds(getStoredReadIds())
    const syncDeleted = () => setDeletedIds(getStoredDeletedAdminNotifIds())
    const handleRealtimeAdminNotif = () => fetchAdminNotifs()
    window.addEventListener('admin-notifications-read-updated', syncRead)
    window.addEventListener('admin-notifications-deleted-updated', syncDeleted)
    window.addEventListener('admin-notification-updated', handleRealtimeAdminNotif)
    return () => {
      clearInterval(interval)
      window.removeEventListener('admin-notifications-read-updated', syncRead)
      window.removeEventListener('admin-notifications-deleted-updated', syncDeleted)
      window.removeEventListener('admin-notification-updated', handleRealtimeAdminNotif)
    }
  }, [refreshTrigger])

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false)
      }
    }
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside)
    }
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [isOpen])

  const saveReadIds = (nextIds: string[]) => {
    const trimmed = nextIds.slice(-200)
    setReadIds(trimmed)
    try {
      localStorage.setItem(READ_STORAGE_KEY, JSON.stringify(trimmed))
      window.dispatchEvent(new Event('admin-notifications-read-updated'))
    } catch {}
  }

  const saveDeletedIds = (nextIds: string[]) => {
    const trimmed = nextIds.slice(-300)
    setDeletedIds(trimmed)
    try {
      localStorage.setItem(DELETED_STORAGE_KEY, JSON.stringify(trimmed))
      window.dispatchEvent(new Event('admin-notifications-deleted-updated'))
    } catch {}
  }

  const visibleItems = useMemo(
    () => items.filter((item) => !deletedIds.includes(item.id)),
    [items, deletedIds]
  )

  const unreadCount = useMemo(
    () => visibleItems.filter((item) => !readIds.includes(item.id)).length,
    [visibleItems, readIds]
  )

  const counts = useMemo(
    () => ({
      all: visibleItems.length,
      user_registration: visibleItems.filter((i) => i.category === 'user_registration').length,
      post_review: visibleItems.filter((i) => i.category === 'post_review').length,
    }),
    [visibleItems]
  )

  const filteredItems = useMemo(() => {
    if (activeFilter === 'all') return visibleItems
    return visibleItems.filter((i) => i.category === activeFilter)
  }, [visibleItems, activeFilter])

  const handleClickItem = (item: AdminNotificationItem) => {
    if (!readIds.includes(item.id)) {
      saveReadIds([...readIds, item.id])
    }
    setIsOpen(false)
    onNavigateTab(item.targetTab)
    if (item.category === 'post_review' && item.postId && onOpenPost) {
      onOpenPost(item.postId)
    }
  }

  const handleMarkAllAsRead = () => {
    const allIds = Array.from(new Set([...readIds, ...visibleItems.map((i) => i.id)]))
    saveReadIds(allIds)
  }

  const handleDeleteItem = (e: React.MouseEvent, id: string) => {
    e.stopPropagation()
    if (!deletedIds.includes(id)) {
      saveDeletedIds([...deletedIds, id])
    }
  }

  const getItemMeta = (item: AdminNotificationItem) => {
    if (item.category === 'user_registration') {
      return {
        iconBg: '#eff6ff',
        iconColor: '#2563eb',
      }
    }
    if (item.type === 'rejected') {
      return {
        iconBg: '#fff1f2',
        iconColor: '#e11d48',
      }
    }
    return {
      iconBg: '#fffbeb',
      iconColor: '#d97706',
    }
  }

  return (
    <div className="notification-bell-container" ref={dropdownRef}>
      <button
        type="button"
        className={`notification-bell-btn ${unreadCount > 0 ? 'has-unread' : ''}`}
        onClick={() => {
          setIsOpen((prev) => !prev)
          if (!isOpen) fetchAdminNotifs()
        }}
        title="Thông báo quản trị"
        aria-label="Thông báo quản trị"
      >
        <svg
          className="bell-icon"
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>

        {unreadCount > 0 && (
          <span className="notification-badge">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {isOpen && (
        <div className="notification-dropdown">
          {/* Header đồng bộ trang người dùng */}
          <div className="notification-dropdown-header">
            <div className="header-title-box">
              <span className="header-title">Thông báo</span>
              {unreadCount > 0 && (
                <span className="pending-pill">{unreadCount} mới</span>
              )}
            </div>

            {unreadCount > 0 && (
              <button
                type="button"
                className="btn-mark-all-read"
                onClick={handleMarkAllAsRead}
                title="Đánh dấu tất cả là đã đọc"
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
                <span>Đánh dấu đã đọc</span>
              </button>
            )}
          </div>

          {/* Filter Pills */}
          <div className="notification-filter-tabs">
            <button
              type="button"
              className={`notif-tab ${activeFilter === 'all' ? 'active' : ''}`}
              onClick={() => setActiveFilter('all')}
            >
              Tất cả ({counts.all})
            </button>
            <button
              type="button"
              className={`notif-tab ${activeFilter === 'user_registration' ? 'active' : ''}`}
              onClick={() => setActiveFilter('user_registration')}
            >
              Đăng ký {counts.user_registration > 0 ? `(${counts.user_registration})` : ''}
            </button>
            <button
              type="button"
              className={`notif-tab ${activeFilter === 'post_review' ? 'active' : ''}`}
              onClick={() => setActiveFilter('post_review')}
            >
              Bài đăng {counts.post_review > 0 ? `(${counts.post_review})` : ''}
            </button>
          </div>

          {/* Body List */}
          <div className="notification-dropdown-body">
            {loading && items.length === 0 ? (
              <div className="notification-empty">
                <p className="empty-sub">Đang tải thông báo...</p>
              </div>
            ) : filteredItems.length === 0 ? (
              <div className="notification-empty">
                <div className="empty-bell-icon">
                  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                    <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                  </svg>
                </div>
                <p className="empty-title">Không có thông báo nào</p>
                <p className="empty-sub">
                  Hiện chưa có yêu cầu mới nào trong danh mục này.
                </p>
              </div>
            ) : (
              <div className="notification-list">
                {filteredItems.map((item) => {
                  const isUnread = !readIds.includes(item.id)
                  const meta = getItemMeta(item)

                  return (
                    <div
                      key={item.id}
                      className={`notification-item ${isUnread ? 'is-unread' : ''}`}
                      onClick={() => handleClickItem(item)}
                      role="button"
                      tabIndex={0}
                    >
                      <div
                        className="item-icon-wrapper"
                        style={{ background: meta.iconBg, color: meta.iconColor }}
                      >
                        <AdminNotifIcon category={item.category} type={item.type} />
                      </div>

                      <div className="item-content">
                        <div className="item-top-row">
                          <span className="item-title">{item.title}</span>
                          <span className="item-time">
                            {formatRelativeTime(item.createdAt)}
                          </span>
                        </div>

                        <p className="item-message">{item.message}</p>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                        {isUnread && <span className="unread-dot" title="Chưa đọc" />}
                        <button
                          type="button"
                          className="admin-notif-delete-inline"
                          title="Xóa thông báo"
                          aria-label="Xóa thông báo"
                          onClick={(e) => handleDeleteItem(e, item.id)}
                        >
                          ×
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          {onOpenAllNotifications && (
            <div className="notification-dropdown-footer">
              <button
                type="button"
                className="btn-view-all-appointments"
                onClick={() => {
                  setIsOpen(false)
                  onOpenAllNotifications()
                }}
              >
                <span>Mở trung tâm thông báo</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
