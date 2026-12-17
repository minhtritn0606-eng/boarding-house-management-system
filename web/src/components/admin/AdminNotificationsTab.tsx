import { useEffect, useMemo, useState } from 'react'
import { adminApi } from '../../services/api'
import { formatDateTimeVN } from './AdminShared'
import { type AdminNotificationItem } from './AdminNotificationBell'

const READ_STORAGE_KEY = 'admin_read_notifications_v1'

function getStoredReadIds(): string[] {
  try {
    const raw = localStorage.getItem(READ_STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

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
    return date.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' })
  } catch {
    return ''
  }
}

interface AdminNotificationsTabProps {
  refreshTrigger?: number
  onNavigateTab: (tab: 'approvals' | 'rooms') => void
  onOpenPost: (postId: number) => void
  onOpenUser: (userId: number) => void
}

export default function AdminNotificationsTab({
  refreshTrigger = 0,
  onNavigateTab,
  onOpenPost,
  onOpenUser,
}: AdminNotificationsTabProps) {
  const [items, setItems] = useState<AdminNotificationItem[]>([])
  const [readIds, setReadIds] = useState<string[]>(() => getStoredReadIds())
  const [loading, setLoading] = useState(false)
  const [filter, setFilter] = useState<'all' | 'unread' | 'user_registration' | 'post_review'>('all')
  const [search, setSearch] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const fetchItems = async () => {
    try {
      setLoading(true)
      const res = await adminApi.getNotifications()
      const list: AdminNotificationItem[] = res.items || []
      setItems(list)
      setSelectedId((prev) => {
        if (prev && list.some((i) => i.id === prev)) return prev
        return list.length > 0 ? list[0].id : null
      })
    } catch (err) {
      console.error('Lỗi tải thông báo quản trị:', err)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchItems()
  }, [refreshTrigger])

  useEffect(() => {
    const syncRead = () => setReadIds(getStoredReadIds())
    const handleRealtimeAdminNotif = () => fetchItems()
    window.addEventListener('admin-notifications-read-updated', syncRead)
    window.addEventListener('admin-notification-updated', handleRealtimeAdminNotif)
    return () => {
      window.removeEventListener('admin-notifications-read-updated', syncRead)
      window.removeEventListener('admin-notification-updated', handleRealtimeAdminNotif)
    }
  }, [])

  const saveReadIds = (nextIds: string[]) => {
    const trimmed = nextIds.slice(-200)
    setReadIds(trimmed)
    try {
      localStorage.setItem(READ_STORAGE_KEY, JSON.stringify(trimmed))
      window.dispatchEvent(new Event('admin-notifications-read-updated'))
    } catch {}
  }

  const markAsRead = (id: string) => {
    if (!readIds.includes(id)) {
      saveReadIds([...readIds, id])
    }
  }

  const toggleRead = (id: string) => {
    if (readIds.includes(id)) {
      saveReadIds(readIds.filter((x) => x !== id))
    } else {
      saveReadIds([...readIds, id])
    }
  }

  const markAllAsRead = () => {
    const allIds = Array.from(new Set([...readIds, ...items.map((i) => i.id)]))
    saveReadIds(allIds)
  }

  const counts = useMemo(() => {
    const unread = items.filter((i) => !readIds.includes(i.id)).length
    const user_registration = items.filter((i) => i.category === 'user_registration').length
    const post_review = items.filter((i) => i.category === 'post_review').length
    return { all: items.length, unread, user_registration, post_review }
  }, [items, readIds])

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase()
    return items.filter((item) => {
      if (filter === 'unread' && readIds.includes(item.id)) return false
      if (filter === 'user_registration' && item.category !== 'user_registration') return false
      if (filter === 'post_review' && item.category !== 'post_review') return false
      if (q) {
        const hay = `${item.title} ${item.message}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [items, filter, search, readIds])

  const selectedItem = useMemo(() => {
    if (!filteredItems.length) return null
    return filteredItems.find((i) => i.id === selectedId) || filteredItems[0]
  }, [filteredItems, selectedId])

  const handleSelectItem = (item: AdminNotificationItem) => {
    setSelectedId(item.id)
    markAsRead(item.id)
  }

  const getTagMeta = (item: AdminNotificationItem) => {
    if (item.category === 'user_registration') {
      return {
        label: 'Đăng ký mới',
        priority: 'Cần xét duyệt hồ sơ',
        bg: '#eff6ff',
        color: '#1d4ed8',
        border: '#bfdbfe',
      }
    }
    if (item.type === 'rejected') {
      return {
        label: 'Cảnh báo cao',
        priority: 'Ưu tiên xử lý ngay',
        bg: '#fef2f2',
        color: '#dc2626',
        border: '#fecaca',
      }
    }
    return {
      label: 'Cần kiểm duyệt',
      priority: 'Chờ duyệt bài đăng',
      bg: '#fffbeb',
      color: '#b45309',
      border: '#fde68a',
    }
  }

  return (
    <div className="admin-notif-shell">
      {/* Thanh lọc & tìm kiếm gọn gàng đồng bộ Admin */}
      <div className="admin-notif-toolbar">
        <div className="admin-notif-filters">
          {[
            { id: 'all' as const, label: 'Tất cả', count: counts.all },
            { id: 'unread' as const, label: 'Chưa đọc', count: counts.unread },
            { id: 'user_registration' as const, label: 'Đăng ký mới', count: counts.user_registration },
            { id: 'post_review' as const, label: 'Bài đăng', count: counts.post_review },
          ].map((tab) => {
            const active = filter === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                className={`admin-notif-filter-btn ${active ? 'active' : ''}`}
                onClick={() => setFilter(tab.id)}
              >
                <span>{tab.label}</span>
                <span className="admin-notif-filter-count">{tab.count}</span>
              </button>
            )
          })}
        </div>

        <div className="admin-notif-actions">
          <input
            type="text"
            className="admin-input admin-notif-search"
            placeholder="Tìm theo tiêu đề, nội dung..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {counts.unread > 0 && (
            <button type="button" className="admin-btn" onClick={markAllAsRead} style={{ padding: '8px 12px' }}>
              Đánh dấu tất cả đã đọc
            </button>
          )}
        </div>
      </div>

      {/* Bố cục 2 cột: Danh sách bên trái — Chi tiết bên phải */}
      <div className="admin-notif-split">
        <div className="admin-notif-list-pane">
          {loading && items.length === 0 ? (
            <div className="admin-notif-empty">Đang tải danh sách thông báo...</div>
          ) : filteredItems.length === 0 ? (
            <div className="admin-notif-empty">
              Không có thông báo nào phù hợp với bộ lọc hiện tại.
            </div>
          ) : (
            filteredItems.map((item) => {
              const isUnread = !readIds.includes(item.id)
              const isSelected = selectedItem?.id === item.id
              const tag = getTagMeta(item)

              return (
                <div
                  key={item.id}
                  role="button"
                  tabIndex={0}
                  className={`admin-notif-row ${isSelected ? 'selected' : ''} ${isUnread ? 'unread' : ''}`}
                  onClick={() => handleSelectItem(item)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      handleSelectItem(item)
                    }
                  }}
                >
                  <div className="admin-notif-row-head">
                    <div className="admin-notif-row-tag-wrap">
                      <span
                        className="admin-notif-dot"
                        style={{ background: isUnread ? '#2563eb' : 'transparent' }}
                      />
                      <span className="admin-notif-tag" style={{ color: tag.color }}>
                        {tag.label}
                      </span>
                    </div>
                    <span className="admin-notif-time">{formatRelativeTime(item.createdAt)}</span>
                  </div>

                  <div className="admin-notif-row-title">{item.title}</div>
                  <div className="admin-notif-row-excerpt">{item.message}</div>
                </div>
              )
            })
          )}
        </div>

        <div className="admin-notif-detail-pane">
          {!selectedItem ? (
            <div className="admin-notif-empty">
              Chọn một thông báo ở danh sách bên trái để xem nội dung chi tiết.
            </div>
          ) : (
            (() => {
              const tag = getTagMeta(selectedItem)
              const isUnread = !readIds.includes(selectedItem.id)
              const isUser = selectedItem.category === 'user_registration'

              return (
                <div className="admin-notif-detail-inner">
                  <div className="admin-notif-detail-top">
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <span
                        style={{
                          background: tag.bg,
                          color: tag.color,
                          border: `1px solid ${tag.border}`,
                          padding: '3px 10px',
                          borderRadius: '999px',
                          fontSize: '0.74rem',
                          fontWeight: 700,
                        }}
                      >
                        {tag.label}
                      </span>
                      <span
                        style={{
                          fontSize: '0.75rem',
                          fontWeight: 600,
                          color: isUnread ? '#2563eb' : '#64748b',
                        }}
                      >
                        {isUnread ? 'Chưa đọc' : 'Đã đọc'}
                      </span>
                    </div>

                    <span style={{ fontSize: '0.78rem', color: '#64748b' }}>
                      {formatDateTimeVN(selectedItem.createdAt)}
                    </span>
                  </div>

                  <h3 className="admin-notif-detail-title">{selectedItem.title}</h3>

                  <div className="admin-notif-detail-body">{selectedItem.message}</div>

                  <div className="admin-notif-meta-grid">
                    <div className="admin-notif-meta-cell">
                      <span className="admin-notif-meta-label">Phân hệ liên quan</span>
                      <span className="admin-notif-meta-value">
                        {isUser ? 'Duyệt tài khoản' : 'Bài đăng & Kiểm duyệt tự động'}
                      </span>
                    </div>

                    <div className="admin-notif-meta-cell">
                      <span className="admin-notif-meta-label">Mã đối tượng</span>
                      <span className="admin-notif-meta-value">
                        {isUser && selectedItem.userId
                          ? `Người dùng #${selectedItem.userId}`
                          : !isUser && selectedItem.postId
                            ? `Bài đăng #${selectedItem.postId}`
                            : 'Hệ thống'}
                      </span>
                    </div>

                    <div className="admin-notif-meta-cell">
                      <span className="admin-notif-meta-label">Mức độ xử lý</span>
                      <span className="admin-notif-meta-value">{tag.priority}</span>
                    </div>

                    <div className="admin-notif-meta-cell">
                      <span className="admin-notif-meta-label">Thời gian ghi nhận</span>
                      <span className="admin-notif-meta-value">
                        {formatDateTimeVN(selectedItem.createdAt)}
                      </span>
                    </div>
                  </div>

                  <div className="admin-notif-detail-footer">
                    <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                      {isUser ? (
                        <>
                          <button
                            type="button"
                            className="admin-btn-primary"
                            onClick={() => onNavigateTab('approvals')}
                          >
                            Đi tới Duyệt tài khoản
                          </button>
                          {selectedItem.userId && (
                            <button
                              type="button"
                              className="admin-btn"
                              style={{ padding: '9px 14px', fontSize: '0.84rem' }}
                              onClick={() => onOpenUser(selectedItem.userId!)}
                            >
                              Xem hồ sơ người dùng
                            </button>
                          )}
                        </>
                      ) : (
                        <>
                          {selectedItem.postId && (
                            <button
                              type="button"
                              className="admin-btn-primary"
                              onClick={() => onOpenPost(selectedItem.postId!)}
                            >
                              Xem chi tiết bài đăng
                            </button>
                          )}
                          <button
                            type="button"
                            className="admin-btn"
                            style={{ padding: '9px 14px', fontSize: '0.84rem' }}
                            onClick={() => onNavigateTab('rooms')}
                          >
                            Đi tới Quản lý bài đăng
                          </button>
                        </>
                      )}
                    </div>

                    <button
                      type="button"
                      className="admin-btn"
                      style={{ padding: '8px 12px', fontSize: '0.8rem' }}
                      onClick={() => toggleRead(selectedItem.id)}
                    >
                      {isUnread ? 'Đánh dấu đã đọc' : 'Đánh dấu chưa đọc'}
                    </button>
                  </div>
                </div>
              )
            })()
          )}
        </div>
      </div>
    </div>
  )
}
