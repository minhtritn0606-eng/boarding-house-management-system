export function formatVND(price?: number | null): string {
  return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(Number(price) || 0)
}

export function getInitials(name?: string): string {
  const clean = String(name || '').trim()
  if (!clean) return 'U'
  const parts = clean.split(/\s+/).filter(Boolean)
  if (parts.length >= 2) {
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
  }
  return clean.slice(0, 2).toUpperCase()
}

export function getRoleAvatarColors(role?: string): { bg: string; color: string; border: string } {
  if (role === 'admin') {
    return { bg: '#0f172a', color: '#ffffff', border: '#0f172a' }
  }
  if (role === 'landlord') {
    return { bg: '#eff6ff', color: '#1d4ed8', border: '#bfdbfe' }
  }
  return { bg: '#f1f5f9', color: '#334155', border: '#e2e8f0' }
}

export function AdminTableSkeleton({
  rows = 5,
  cols = 5,
}: {
  rows?: number
  cols?: number
}) {
  const gridTemplateColumns =
    cols === 6
      ? '2fr 1.5fr 1fr 1fr 1fr 1.2fr'
      : cols === 5
      ? '2.2fr 1.4fr 1.1fr 1.1fr 1fr'
      : `repeat(${cols}, minmax(0, 1fr))`

  return (
    <div className="admin-skeleton-wrap" aria-busy="true" aria-label="Đang tải dữ liệu">
      <div className="admin-skeleton-header" style={{ gridTemplateColumns }}>
        {Array.from({ length: cols }).map((_, i) => (
          <div
            key={i}
            className="admin-skeleton-block"
            style={{ width: i === 0 ? '55%' : '70%', height: '10px' }}
          />
        ))}
      </div>
      {Array.from({ length: rows }).map((_, rIdx) => (
        <div key={rIdx} className="admin-skeleton-row" style={{ gridTemplateColumns }}>
          {Array.from({ length: cols }).map((_, cIdx) => (
            <div key={cIdx} style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <div
                className="admin-skeleton-block"
                style={{
                  width: cIdx === 0 ? '78%' : cIdx === cols - 1 ? '62%' : '82%',
                  marginLeft: cIdx === cols - 1 ? 'auto' : undefined,
                }}
              />
              {cIdx <= 1 && (
                <div
                  className="admin-skeleton-block"
                  style={{ width: cIdx === 0 ? '52%' : '58%', height: '9px', opacity: 0.7 }}
                />
              )}
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

export function formatDateTimeVN(value?: string | null): string {
  if (!value) return '—'
  const d = new Date(value)
  if (isNaN(d.getTime())) return String(value)
  return d.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function formatDateVN(value?: string | null): string {
  if (!value) return '—'
  const d = new Date(value)
  if (isNaN(d.getTime())) return String(value)
  return d.toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  })
}

export function PaginationBar({
  currentPage,
  totalItems,
  pageSize,
  onPageChange,
}: {
  currentPage: number
  totalItems: number
  pageSize: number
  onPageChange: (page: number) => void
}) {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize))
  if (totalItems <= pageSize) return null

  const start = (currentPage - 1) * pageSize + 1
  const end = Math.min(totalItems, currentPage * pageSize)

  return (
    <div
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingTop: '14px',
        marginTop: '12px',
        borderTop: '1px solid #f1f5f9',
        fontSize: '0.82rem',
        color: '#64748b',
        flexWrap: 'wrap',
        gap: '10px',
      }}
    >
      <span>
        Hiển thị <strong style={{ color: '#0f172a' }}>{start}–{end}</strong> trên tổng số{' '}
        <strong style={{ color: '#0f172a' }}>{totalItems}</strong> bản ghi
      </span>
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
        <button
          type="button"
          disabled={currentPage <= 1}
          onClick={() => onPageChange(currentPage - 1)}
          style={{
            padding: '5px 10px',
            borderRadius: '6px',
            border: '1px solid #cbd5e1',
            background: '#ffffff',
            color: currentPage <= 1 ? '#94a3b8' : '#0f172a',
            fontWeight: '600',
            fontSize: '0.8rem',
            cursor: currentPage <= 1 ? 'not-allowed' : 'pointer',
          }}
        >
          Trước
        </button>
        <span style={{ padding: '0 8px', fontWeight: '700', color: '#0f172a' }}>
          {currentPage} / {totalPages}
        </span>
        <button
          type="button"
          disabled={currentPage >= totalPages}
          onClick={() => onPageChange(currentPage + 1)}
          style={{
            padding: '5px 10px',
            borderRadius: '6px',
            border: '1px solid #cbd5e1',
            background: '#ffffff',
            color: currentPage >= totalPages ? '#94a3b8' : '#0f172a',
            fontWeight: '600',
            fontSize: '0.8rem',
            cursor: currentPage >= totalPages ? 'not-allowed' : 'pointer',
          }}
        >
          Sau
        </button>
      </div>
    </div>
  )
}

export function getAuditActionMeta(actionType?: string): { label: string; bg: string; color: string; border: string } {
  const key = String(actionType || '').toLowerCase()
  const neutral = { bg: '#f8fafc', color: '#334155', border: '#e2e8f0' }
  const approve = { bg: '#f0fdf4', color: '#059669', border: '#bbf7d0' }
  const reject = { bg: '#fef2f2', color: '#dc2626', border: '#fecaca' }

  const map: Record<string, { label: string; bg: string; color: string; border: string }> = {
    approve_post: { label: 'Duyệt bài đăng', ...approve },
    approve_user: { label: 'Phê duyệt tài khoản', ...approve },
    reject_post: { label: 'Từ chối bài đăng', ...reject },
    reject_user: { label: 'Từ chối tài khoản', ...reject },
    request_revision: { label: 'Yêu cầu chỉnh sửa', ...neutral },
    post_status_active: { label: 'Hiển thị bài đăng', ...approve },
    post_status_pending: { label: 'Chuyển chờ duyệt', ...neutral },
    post_status_needs_review: { label: 'Chuyển cần xem xét', ...neutral },
    post_status_needs_revision: { label: 'Yêu cầu chỉnh sửa', ...neutral },
    post_status_hidden: { label: 'Ẩn bài đăng', ...neutral },
    post_status_expired: { label: 'Đánh dấu hết hạn', ...neutral },
    recheck_ai: { label: 'Quét kiểm duyệt tự động', ...neutral },
    ai_recheck_post: { label: 'Quét kiểm duyệt tự động', ...neutral },
    lock_user: { label: 'Khóa tài khoản', ...reject },
    unlock_user: { label: 'Mở khóa tài khoản', ...approve },
    toggle_lock: { label: 'Khóa / Mở khóa TK', ...neutral },
    update_user: { label: 'Cập nhật người dùng', ...neutral },
    update_role: { label: 'Cập nhật vai trò', ...neutral },
    delete_user: { label: 'Xóa tài khoản', ...reject },
    delete_post: { label: 'Xóa bài đăng', ...reject },
    update_room: { label: 'Cập nhật phòng trọ', ...neutral },
    create_catalog: { label: 'Thêm danh mục', ...approve },
    update_catalog: { label: 'Sửa danh mục', ...neutral },
    delete_catalog: { label: 'Xóa danh mục', ...reject },
    broadcast_notification: { label: 'Gửi thông báo HT', ...neutral },
  }
  return map[key] || { label: actionType || 'Thao tác', ...neutral }
}

export const postStatusMeta = (status?: string, aiReviewStatus?: string) => {
  if (status === 'rejected') {
    return { label: 'Từ chối', bg: '#fef2f2', color: '#dc2626', border: '#fecaca' }
  }
  if (status === 'hidden') {
    return { label: 'Đã ẩn', bg: '#f1f5f9', color: '#475569', border: '#cbd5e1' }
  }
  if (status === 'expired') {
    return { label: 'Đã hết hạn', bg: '#f1f5f9', color: '#64748b', border: '#e2e8f0' }
  }
  if (status === 'rented') {
    return { label: 'Đã cho thuê', bg: '#eff6ff', color: '#1d4ed8', border: '#bfdbfe' }
  }
  if (status === 'needs_revision') {
    return { label: 'Yêu cầu sửa', bg: '#fff7ed', color: '#c2410c', border: '#fed7aa' }
  }
  if (status === 'needs_review' || aiReviewStatus === 'pending_review') {
    return { label: 'Cần xem xét', bg: '#fef3c7', color: '#b45309', border: '#fde68a' }
  }
  if (status === 'pending') {
    return { label: 'Chờ duyệt', bg: '#fef3c7', color: '#b45309', border: '#fde68a' }
  }
  return { label: 'Đã duyệt', bg: '#f0fdf4', color: '#059669', border: '#bbf7d0' }
}

export const roomStatusMeta = (status?: string) => {
  if (status === 'rented') {
    return { label: 'Đã thuê', bg: '#eff6ff', color: '#1d4ed8', border: '#bfdbfe' }
  }
  if (status === 'inactive' || status === 'maintenance') {
    return { label: 'Ngừng cho thuê', bg: '#f1f5f9', color: '#475569', border: '#cbd5e1' }
  }
  return { label: 'Còn trống', bg: '#f0fdf4', color: '#059669', border: '#bbf7d0' }
}

export function ConfirmActionModal({
  open,
  title,
  message,
  confirmLabel = 'Xác nhận',
  cancelLabel = 'Hủy',
  tone = 'danger',
  loading = false,
  onConfirm,
  onCancel,
}: {
  open: boolean
  title: string
  message: string
  confirmLabel?: string
  cancelLabel?: string
  tone?: 'danger' | 'warning' | 'primary'
  loading?: boolean
  onConfirm: () => void | Promise<void>
  onCancel: () => void
}) {
  if (!open) return null

  const confirmBg =
    tone === 'danger' ? '#dc2626' : tone === 'warning' ? '#d97706' : '#0f172a'

  return (
    <div
      onClick={() => !loading && onCancel()}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(15, 23, 42, 0.65)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1000000,
        padding: '20px',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: '#ffffff',
          borderRadius: '12px',
          width: '100%',
          maxWidth: '440px',
          overflow: 'hidden',
          boxShadow: '0 20px 44px rgba(15, 23, 42, 0.28)',
          border: '1px solid #e2e8f0',
        }}
      >
        <div
          style={{
            padding: '16px 20px',
            borderBottom: '1px solid #f1f5f9',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
          }}
        >
          <h4 style={{ margin: 0, fontSize: '0.98rem', fontWeight: '800', color: '#0f172a' }}>
            {title}
          </h4>
          <button
            type="button"
            disabled={loading}
            onClick={onCancel}
            style={{
              background: 'none',
              border: 'none',
              fontSize: '1rem',
              color: '#94a3b8',
              cursor: loading ? 'not-allowed' : 'pointer',
              fontWeight: '700',
            }}
          >
            ✕
          </button>
        </div>
        <div style={{ padding: '16px 20px', fontSize: '0.88rem', color: '#475569', lineHeight: 1.55 }}>
          {message}
        </div>
        <div
          style={{
            padding: '12px 20px 18px',
            display: 'flex',
            justifyContent: 'flex-end',
            gap: '10px',
            borderTop: '1px solid #f1f5f9',
          }}
        >
          <button
            type="button"
            disabled={loading}
            onClick={onCancel}
            style={{
              background: '#f8fafc',
              color: '#475569',
              border: '1px solid #e2e8f0',
              padding: '8px 16px',
              borderRadius: '6px',
              fontSize: '0.84rem',
              fontWeight: '700',
              cursor: loading ? 'not-allowed' : 'pointer',
            }}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={onConfirm}
            style={{
              background: confirmBg,
              color: '#ffffff',
              border: 'none',
              padding: '8px 16px',
              borderRadius: '6px',
              fontSize: '0.84rem',
              fontWeight: '700',
              cursor: loading ? 'not-allowed' : 'pointer',
              opacity: loading ? 0.65 : 1,
            }}
          >
            {loading ? 'Đang xử lý...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
