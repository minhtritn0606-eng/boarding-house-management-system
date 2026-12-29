import { useState, useEffect } from 'react'
import { adminApi } from '../../services/api'
import { formatDateTimeVN, formatVND, getInitials, postStatusMeta, getAuditActionMeta, ConfirmActionModal } from './AdminShared'

interface AdminUserDetailModalProps {
  userId: number | null
  currentAdminId?: number
  onClose: () => void
  onChanged: () => void
  onNotify: (msg: string, type?: 'success' | 'error') => void
}

export default function AdminUserDetailModal({
  userId,
  currentAdminId,
  onClose,
  onChanged,
  onNotify,
}: AdminUserDetailModalProps) {
  const [loading, setLoading] = useState(false)
  const [data, setData] = useState<{ user: any; houses: any[]; posts: any[]; activityLogs: any[] } | null>(null)
  const [fullName, setFullName] = useState('')
  const [phone, setPhone] = useState('')
  const [role, setRole] = useState('landlord')
  const [saving, setSaving] = useState(false)
  const [confirmLockOpen, setConfirmLockOpen] = useState(false)

  const loadDetail = async (id: number) => {
    setLoading(true)
    try {
      const res = await adminApi.getUserDetail(id)
      setData(res)
      setFullName(res.user?.full_name || '')
      setPhone(res.user?.phone || '')
      setRole(res.user?.role || 'landlord')
    } catch (err: any) {
      onNotify(err.message || 'Không thể tải thông tin người dùng', 'error')
      onClose()
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (userId) {
      loadDetail(userId)
    } else {
      setData(null)
    }
  }, [userId])

  if (!userId) return null

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      const res = await adminApi.updateUserInfo(userId, { fullName: fullName.trim(), phone: phone.trim(), role })
      onNotify(res.message || 'Đã cập nhật thông tin người dùng')
      await loadDetail(userId)
      onChanged()
    } catch (err: any) {
      onNotify(err.message || 'Không thể cập nhật thông tin', 'error')
    } finally {
      setSaving(false)
    }
  }

  const handleConfirmToggleLock = async () => {
    setSaving(true)
    try {
      const res = await adminApi.toggleUserLock(userId)
      onNotify(res.message)
      setConfirmLockOpen(false)
      await loadDetail(userId)
      onChanged()
    } catch (err: any) {
      onNotify(err.message || 'Không thể thay đổi trạng thái khóa', 'error')
    } finally {
      setSaving(false)
    }
  }

  const u = data?.user
  const isLocked = Number(u?.is_locked) === 1

  return (
    <div
      onClick={() => !saving && onClose()}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(15, 23, 42, 0.7)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 999999,
        padding: '20px',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: '#ffffff',
          borderRadius: '14px',
          width: '100%',
          maxWidth: '820px',
          maxHeight: '88vh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          boxShadow: '0 24px 48px rgba(15, 23, 42, 0.28)',
        }}
      >
        <div style={{ padding: '16px 22px', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div style={{ width: '38px', height: '38px', borderRadius: '50%', background: '#2563eb', color: '#ffffff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: '700', fontSize: '0.85rem', letterSpacing: '0.02em', flexShrink: 0 }}>
              {getInitials(u?.full_name || u?.email)}
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: '800', color: '#0f172a' }}>
                Hồ sơ người dùng #{userId}
              </h3>
              <div style={{ fontSize: '0.78rem', color: '#64748b' }}>
                {u?.email} • Đăng ký: {formatDateTimeVN(u?.created_at)}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{ background: '#f1f5f9', border: 'none', width: '32px', height: '32px', borderRadius: '50%', color: '#475569', fontWeight: '700', cursor: 'pointer' }}
          >
            ✕
          </button>
        </div>

        <div style={{ padding: '20px 22px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '18px' }}>
          {loading || !u ? (
            <div style={{ textAlign: 'center', padding: '40px', color: '#64748b' }}>Đang tải hồ sơ người dùng...</div>
          ) : (
            <>
              {/* Edit User Info & Lock Control */}
              <form onSubmit={handleSave} style={{ background: '#f8fafc', padding: '16px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap', gap: '10px' }}>
                  <div style={{ fontWeight: '800', fontSize: '0.88rem', color: '#0f172a' }}>Chỉnh sửa thông tin tài khoản</div>
                  {!(currentAdminId && Number(u.id) === Number(currentAdminId)) && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => setConfirmLockOpen(true)}
                      style={{
                        background: '#ffffff',
                        color: '#334155',
                        border: '1px solid #cbd5e1',
                        padding: '6px 12px',
                        borderRadius: '6px',
                        fontSize: '0.78rem',
                        fontWeight: '600',
                        cursor: 'pointer',
                      }}
                    >
                      {isLocked ? 'Mở khóa tài khoản' : 'Khóa tài khoản'}
                    </button>
                  )}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: '700', color: '#334155', marginBottom: '4px' }}>Họ và tên</label>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      style={{ width: '100%', height: '38px', boxSizing: 'border-box', padding: '0 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.84rem', background: '#fff' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: '700', color: '#334155', marginBottom: '4px' }}>Số điện thoại</label>
                    <input
                      type="text"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      style={{ width: '100%', height: '38px', boxSizing: 'border-box', padding: '0 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.84rem', background: '#fff' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: '700', color: '#334155', marginBottom: '4px' }}>Vai trò</label>
                    <select
                      value={role}
                      onChange={(e) => setRole(e.target.value)}
                      style={{ width: '100%', height: '38px', boxSizing: 'border-box', padding: '0 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.84rem', background: '#fff' }}
                    >
                      <option value="admin">Người quản trị</option>
                      <option value="landlord">Chủ trọ</option>
                      <option value="poster">Người đăng bài</option>
                    </select>
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '12px' }}>
                  <button
                    type="submit"
                    disabled={saving}
                    style={{ background: '#0f172a', color: '#ffffff', border: 'none', padding: '8px 16px', borderRadius: '6px', fontSize: '0.82rem', fontWeight: '700', cursor: 'pointer' }}
                  >
                    {saving ? 'Đang lưu...' : 'Lưu thông tin'}
                  </button>
                </div>
              </form>

              {/* Lịch sử đăng bài */}
              <div>
                <div style={{ fontWeight: '800', fontSize: '0.88rem', color: '#0f172a', marginBottom: '8px' }}>
                  Lịch sử bài đăng ({data.posts.length})
                </div>
                {data.posts.length === 0 ? (
                  <div style={{ fontSize: '0.82rem', color: '#94a3b8' }}>Người dùng chưa có bài đăng nào.</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '160px', overflowY: 'auto' }}>
                    {data.posts.map((p: any) => {
                      const st = postStatusMeta(p.status)
                      return (
                        <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 12px', background: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0', gap: '10px' }}>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: '700', fontSize: '0.82rem', color: '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              #{p.id} • {p.title}
                            </div>
                            <div style={{ fontSize: '0.75rem', color: '#64748b' }}>
                              {formatVND(p.price)} • {p.district || 'Đà Nẵng'} • {formatDateTimeVN(p.created_at)}
                            </div>
                          </div>
                          <span style={{ padding: '2px 8px', borderRadius: '4px', fontSize: '0.72rem', fontWeight: '700', background: st.bg, color: st.color, border: `1px solid ${st.border}`, whiteSpace: 'nowrap' }}>
                            {st.label}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>

              {/* Lịch sử hoạt động */}
              <div>
                <div style={{ fontWeight: '800', fontSize: '0.88rem', color: '#0f172a', marginBottom: '8px' }}>
                  Nhật ký hoạt động gần đây ({data.activityLogs.length})
                </div>
                {data.activityLogs.length === 0 ? (
                  <div style={{ fontSize: '0.82rem', color: '#94a3b8' }}>Chưa ghi nhận hoạt động quản trị liên quan.</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '150px', overflowY: 'auto' }}>
                    {data.activityLogs.map((log: any) => (
                      <div key={log.id} style={{ padding: '8px 10px', background: '#f8fafc', borderRadius: '6px', border: '1px solid #e2e8f0', fontSize: '0.77rem' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: '700', color: '#0f172a' }}>
                          <span>{getAuditActionMeta(log.action_type).label} • {log.admin_name}</span>
                          <span style={{ color: '#94a3b8', fontWeight: '500' }}>{formatDateTimeVN(log.created_at)}</span>
                        </div>
                        {log.details && <div style={{ color: '#475569', marginTop: '2px' }}>{log.details}</div>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      <ConfirmActionModal
        open={confirmLockOpen}
        title={isLocked ? 'Xác nhận mở khóa tài khoản' : 'Xác nhận khóa tài khoản'}
        message={
          isLocked
            ? `Bạn có chắc chắn muốn mở khóa tài khoản "${u?.full_name || u?.email}"?`
            : `Bạn có chắc chắn muốn khóa tài khoản "${u?.full_name || u?.email}"? Người dùng này sẽ không thể đăng nhập cho đến khi được mở khóa.`
        }
        confirmLabel={isLocked ? 'Mở khóa tài khoản' : 'Khóa tài khoản'}
        tone={isLocked ? 'primary' : 'danger'}
        loading={saving}
        onCancel={() => setConfirmLockOpen(false)}
        onConfirm={handleConfirmToggleLock}
      />
    </div>
  )
}
