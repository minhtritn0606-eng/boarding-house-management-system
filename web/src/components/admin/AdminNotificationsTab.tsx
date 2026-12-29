import { useEffect, useMemo, useState } from 'react'
import { adminApi } from '../../services/api'
import { ConfirmActionModal, formatDateTimeVN } from './AdminShared'
import {
  DELETED_STORAGE_KEY,
  getStoredDeletedAdminNotifIds,
  type AdminNotificationItem,
} from './AdminNotificationBell'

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
  onNotify?: (msg: string, type?: 'success' | 'error') => void
}

export default function AdminNotificationsTab({
  refreshTrigger = 0,
  onNavigateTab,
  onOpenPost,
  onOpenUser,
  onNotify,
}: AdminNotificationsTabProps) {
  const [items, setItems] = useState<AdminNotificationItem[]>([])
  const [readIds, setReadIds] = useState<string[]>(() => getStoredReadIds())
  const [deletedIds, setDeletedIds] = useState<string[]>(() => getStoredDeletedAdminNotifIds())
  const [loading, setLoading] = useState(false)
  const [filter, setFilter] = useState<'all' | 'unread' | 'user_registration' | 'post_review'>('all')
  const [search, setSearch] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [confirmClearAllOpen, setConfirmClearAllOpen] = useState(false)

  const fetchItems = async () => {
    try {
      setLoading(true)
      const res = await adminApi.getNotifications()
      const list: AdminNotificationItem[] = res.items || []
      setItems(list)
      const hidden = getStoredDeletedAdminNotifIds()
      const visible = list.filter((i) => !hidden.includes(i.id))
      setSelectedId((prev) => {
        if (prev && visible.some((i) => i.id === prev)) return prev
        return visible.length > 0 ? visible[0].id : null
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
    const syncDeleted = () => setDeletedIds(getStoredDeletedAdminNotifIds())
    const handleRealtimeAdminNotif = () => fetchItems()
    window.addEventListener('admin-notifications-read-updated', syncRead)
    window.addEventListener('admin-notifications-deleted-updated', syncDeleted)
    window.addEventListener('admin-notification-updated', handleRealtimeAdminNotif)
    return () => {
      window.removeEventListener('admin-notifications-read-updated', syncRead)
      window.removeEventListener('admin-notifications-deleted-updated', syncDeleted)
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

  const saveDeletedIds = (nextIds: string[]) => {
    const trimmed = nextIds.slice(-300)
    setDeletedIds(trimmed)
    try {
      localStorage.setItem(DELETED_STORAGE_KEY, JSON.stringify(trimmed))
      window.dispatchEvent(new Event('admin-notifications-deleted-updated'))
    } catch {}
  }

  const visibleItems = useMemo(
    () => items.filter((i) => !deletedIds.includes(i.id)),
    [items, deletedIds]
  )

  const hiddenCount = items.length - visibleItems.length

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

  const handleDeleteNotification = (id: string) => {
    const nextDeleted = Array.from(new Set([...deletedIds, id]))
    saveDeletedIds(nextDeleted)
    if (selectedId === id) {
      const remaining = visibleItems.filter((i) => i.id !== id)
      setSelectedId(remaining.length > 0 ? remaining[0].id : null)
    }
    onNotify?.('Đã xóa thông báo khỏi danh sách')
  }

  const handleClearAllNotifications = () => {
    const nextDeleted = Array.from(new Set([...deletedIds, ...visibleItems.map((i) => i.id)]))
    saveDeletedIds(nextDeleted)
    setSelectedId(null)
    setConfirmClearAllOpen(false)
    onNotify?.('Đã xóa tất cả thông báo khỏi danh sách')
  }

  const handleRestoreDeleted = () => {
    const currentItemIds = new Set(items.map((i) => i.id))
    const nextDeleted = deletedIds.filter((id) => !currentItemIds.has(id))
    saveDeletedIds(nextDeleted)
    if (items.length > 0) setSelectedId(items[0].id)
    onNotify?.('Đã khôi phục thông báo')
  }

  const counts = useMemo(() => {
    const unread = visibleItems.filter((i) => !readIds.includes(i.id)).length
    const user_registration = visibleItems.filter((i) => i.category === 'user_registration').length
    const post_review = visibleItems.filter((i) => i.category === 'post_review').length
    return { all: visibleItems.length, unread, user_registration, post_review }
  }, [visibleItems, readIds])

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase()
    return visibleItems.filter((item) => {
      if (filter === 'unread' && readIds.includes(item.id)) return false
      if (filter === 'user_registration' && item.category !== 'user_registration') return false
      if (filter === 'post_review' && item.category !== 'post_review') return false
      if (q) {
        const hay = `${item.title} ${item.message}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [visibleItems, filter, search, readIds])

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
          {visibleItems.length > 0 && (
            <button
              type="button"
              className="admin-btn admin-btn-danger-outline"
              onClick={() => setConfirmClearAllOpen(true)}
              style={{ height: '38px', padding: '0 12px' }}
            >
              Xóa tất cả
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
              <div>Không có thông báo nào phù hợp với bộ lọc hiện tại.</div>
              {hiddenCount > 0 && (
                <button
                  type="button"
                  className="admin-btn"
                  onClick={handleRestoreDeleted}
                  style={{ marginTop: '12px' }}
                >
                  Khôi phục {hiddenCount} thông báo đã xóa
                </button>
              )}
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
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                      <span className="admin-notif-time">{formatRelativeTime(item.createdAt)}</span>
                      <button
                        type="button"
                        className="admin-notif-delete-inline"
                        title="Xóa thông báo"
                        aria-label="Xóa thông báo"
                        onClick={(e) => {
                          e.stopPropagation()
                          handleDeleteNotification(item.id)
                        }}
                      >
                        ×
                      </button>
                    </div>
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

                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="admin-btn"
                        style={{ padding: '8px 12px', fontSize: '0.8rem' }}
                        onClick={() => toggleRead(selectedItem.id)}
                      >
                        {isUnread ? 'Đánh dấu đã đọc' : 'Đánh dấu chưa đọc'}
                      </button>
                      <button
                        type="button"
                        className="admin-btn admin-btn-danger-outline"
                        style={{ padding: '8px 12px', fontSize: '0.8rem' }}
                        onClick={() => handleDeleteNotification(selectedItem.id)}
                      >
                        Xóa thông báo
                      </button>
                    </div>
                  </div>
                </div>
              )
            })()
          )}
        </div>
      </div>

      <ConfirmActionModal
        open={confirmClearAllOpen}
        title="Xác nhận xóa tất cả thông báo"
        message={`Bạn có chắc chắn muốn xóa toàn bộ ${visibleItems.length} thông báo hiện tại khỏi danh sách quản trị không? Các hồ sơ và bài đăng chờ duyệt vẫn được giữ nguyên ở các phân hệ tương ứng.`}
        confirmLabel="Xóa tất cả"
        tone="danger"
        onCancel={() => setConfirmClearAllOpen(false)}
        onConfirm={handleClearAllNotifications}
      />
    </div>
  )
}
