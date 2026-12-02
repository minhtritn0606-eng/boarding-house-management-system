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
}

const READ_STORAGE_KEY = 'admin_read_notifications_v1'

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

export default function AdminNotificationBell({
  refreshTrigger = 0,
  onNavigateTab,
  onOpenPost,
}: AdminNotificationBellProps) {
  const [items, setItems] = useState<AdminNotificationItem[]>([])
  const [readIds, setReadIds] = useState<string[]>(() => getStoredReadIds())
  const [isOpen, setIsOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [hoveredId, setHoveredId] = useState<string | null>(null)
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
    const interval = setInterval(fetchAdminNotifs, 45000)
    return () => clearInterval(interval)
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
    } catch {}
  }

  const unreadCount = useMemo(
    () => items.filter((item) => !readIds.includes(item.id)).length,
    [items, readIds]
  )

  const counts = useMemo(
    () => ({
      all: items.length,
      user_registration: items.filter((i) => i.category === 'user_registration').length,
      post_review: items.filter((i) => i.category === 'post_review').length,
    }),
    [items]
  )

  const filteredItems = useMemo(() => {
    if (activeFilter === 'all') return items
    return items.filter((i) => i.category === activeFilter)
  }, [items, activeFilter])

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
    const allIds = Array.from(new Set([...readIds, ...items.map((i) => i.id)]))
    saveReadIds(allIds)
  }

  return (
    <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }} ref={dropdownRef}>
      <button
        type="button"
        onClick={() => {
          setIsOpen((prev) => !prev)
          if (!isOpen) fetchAdminNotifs()
        }}
        title="Thông báo quản trị"
        aria-label="Thông báo quản trị"
        style={{
          position: 'relative',
          width: '36px',
          height: '36px',
          borderRadius: '8px',
          border: isOpen ? '1px solid #0f172a' : '1px solid #e2e8f0',
          background: isOpen ? '#f8fafc' : '#ffffff',
          color: '#0f172a',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer',
          transition: 'all 0.15s ease',
        }}
      >
        <svg
          width="17"
          height="17"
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
          <span
            style={{
              position: 'absolute',
              top: '-5px',
              right: '-5px',
              minWidth: '18px',
              height: '18px',
              padding: '0 5px',
              borderRadius: '999px',
              background: '#dc2626',
              color: '#ffffff',
              fontSize: '0.68rem',
              fontWeight: '700',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              border: '2px solid #ffffff',
              boxSizing: 'border-box',
              lineHeight: 1,
            }}
          >
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {isOpen && (
        <div
          style={{
            position: 'absolute',
            top: 'calc(100% + 10px)',
            right: 0,
            width: '390px',
            maxWidth: 'calc(100vw - 32px)',
            background: '#ffffff',
            borderRadius: '12px',
            border: '1px solid #e2e8f0',
            boxShadow: '0 20px 48px rgba(15, 23, 42, 0.14), 0 4px 12px rgba(15, 23, 42, 0.06)',
            zIndex: 1000,
            overflow: 'hidden',
          }}
        >
          {/* Header tối giản */}
          <div
            style={{
              padding: '15px 18px 12px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              borderBottom: '1px solid #f1f5f9',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px' }}>
              <span style={{ fontSize: '0.94rem', fontWeight: '800', color: '#0f172a', letterSpacing: '-0.01em' }}>
                Thông báo
              </span>
              {unreadCount > 0 && (
                <span style={{ fontSize: '0.75rem', fontWeight: '600', color: '#64748b' }}>
                  {unreadCount} chưa đọc
                </span>
              )}
            </div>

            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllAsRead}
                style={{
                  background: 'none',
                  border: 'none',
                  padding: 0,
                  fontSize: '0.76rem',
                  fontWeight: '600',
                  color: '#475569',
                  cursor: 'pointer',
                  textDecoration: 'underline',
                  textUnderlineOffset: '3px',
                }}
              >
                Đánh dấu đã đọc
              </button>
            )}
          </div>

          {/* Bộ lọc tinh gọn dạng gạch chân */}
          <div
            style={{
              display: 'flex',
              gap: '18px',
              padding: '0 18px',
              borderBottom: '1px solid #f1f5f9',
              background: '#ffffff',
            }}
          >
            {[
              { id: 'all' as const, label: 'Tất cả', count: counts.all },
              { id: 'user_registration' as const, label: 'Đăng ký', count: counts.user_registration },
              { id: 'post_review' as const, label: 'Bài đăng', count: counts.post_review },
            ].map((tab) => {
              const active = activeFilter === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveFilter(tab.id)}
                  style={{
                    background: 'none',
                    border: 'none',
                    borderBottom: active ? '2px solid #0f172a' : '2px solid transparent',
                    padding: '10px 2px',
                    marginBottom: '-1px',
                    fontSize: '0.78rem',
                    fontWeight: active ? '700' : '500',
                    color: active ? '#0f172a' : '#64748b',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                  }}
                >
                  <span>{tab.label}</span>
                  <span style={{ fontSize: '0.72rem', color: active ? '#334155' : '#94a3b8' }}>
                    {tab.count}
                  </span>
                </button>
              )
            })}
          </div>

          {/* Danh sách thông báo sang trọng & thoáng */}
          <div style={{ maxHeight: '380px', overflowY: 'auto' }}>
            {loading && items.length === 0 ? (
              <div style={{ padding: '36px 20px', textAlign: 'center', fontSize: '0.82rem', color: '#94a3b8' }}>
                Đang tải thông báo...
              </div>
            ) : filteredItems.length === 0 ? (
              <div style={{ padding: '36px 20px', textAlign: 'center', fontSize: '0.82rem', color: '#94a3b8' }}>
                Hiện không có thông báo mới nào
              </div>
            ) : (
              filteredItems.map((item) => {
                const isUnread = !readIds.includes(item.id)
                const isUser = item.category === 'user_registration'
                const accentColor = isUser ? '#2563eb' : item.type === 'rejected' ? '#dc2626' : '#d97706'
                const tagLabel = isUser ? 'Đăng ký mới' : item.type === 'rejected' ? 'Cảnh báo cao' : 'Cần kiểm duyệt'
                const isHovered = hoveredId === item.id

                return (
                  <div
                    key={item.id}
                    onClick={() => handleClickItem(item)}
                    onMouseEnter={() => setHoveredId(item.id)}
                    onMouseLeave={() => setHoveredId(null)}
                    role="button"
                    tabIndex={0}
                    style={{
                      padding: '13px 18px',
                      borderBottom: '1px solid #f1f5f9',
                      background: isHovered ? '#f8fafc' : isUnread ? '#fcfdff' : '#ffffff',
                      cursor: 'pointer',
                      transition: 'background 0.12s ease',
                      display: 'flex',
                      gap: '12px',
                      alignItems: 'flex-start',
                    }}
                  >
                    <span
                      style={{
                        width: '7px',
                        height: '7px',
                        borderRadius: '50%',
                        background: isUnread ? accentColor : '#cbd5e1',
                        marginTop: '6px',
                        flexShrink: 0,
                      }}
                    />

                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '3px' }}>
                        <span
                          style={{
                            fontSize: '0.7rem',
                            fontWeight: '700',
                            color: accentColor,
                            textTransform: 'uppercase',
                            letterSpacing: '0.04em',
                          }}
                        >
                          {tagLabel}
                        </span>
                        <span style={{ fontSize: '0.72rem', color: '#94a3b8', whiteSpace: 'nowrap' }}>
                          {formatRelativeTime(item.createdAt)}
                        </span>
                      </div>

                      <div
                        style={{
                          fontSize: '0.84rem',
                          fontWeight: isUnread ? '700' : '600',
                          color: '#0f172a',
                          lineHeight: 1.38,
                          marginBottom: '3px',
                        }}
                      >
                        {item.title}
                      </div>

                      <div
                        style={{
                          fontSize: '0.78rem',
                          color: '#64748b',
                          lineHeight: 1.45,
                          display: '-webkit-box',
                          WebkitLineClamp: 2,
                          WebkitBoxOrient: 'vertical',
                          overflow: 'hidden',
                        }}
                      >
                        {item.message}
                      </div>
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </div>
      )}
    </div>
  )
}
