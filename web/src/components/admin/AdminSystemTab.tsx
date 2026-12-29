import { useState, useEffect } from 'react'
import { adminApi, authApi, type AdminAnalytics } from '../../services/api'
import { formatDateTimeVN, PaginationBar, ConfirmActionModal, getAuditActionMeta } from './AdminShared'

interface AdminSystemTabProps {
  user: any
  analytics: AdminAnalytics | null
  onNotify: (msg: string, type?: 'success' | 'error') => void
}

const LOG_PAGE_SIZE = 20

export default function AdminSystemTab({ user, analytics, onNotify }: AdminSystemTabProps) {
  // Change password
  const [oldPassword, setOldPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [changingPassword, setChangingPassword] = useState(false)

  // Broadcast notification
  const [notifTitle, setNotifTitle] = useState('')
  const [notifMessage, setNotifMessage] = useState('')
  const [notifRole, setNotifRole] = useState('all')
  const [sendingNotif, setSendingNotif] = useState(false)
  const [confirmBroadcastOpen, setConfirmBroadcastOpen] = useState(false)

  // Audit logs
  const [logs, setLogs] = useState<any[]>([])
  const [logFilter, setLogFilter] = useState('all')
  const [loadingLogs, setLoadingLogs] = useState(false)
  const [logPage, setLogPage] = useState(1)

  const loadLogs = async () => {
    setLoadingLogs(true)
    try {
      const res = await adminApi.getAuditLogs({ targetType: logFilter, limit: 200 })
      setLogs(res.logs || [])
      setLogPage(1)
    } catch (err: any) {
      onNotify(err.message || 'Không thể tải nhật ký hoạt động', 'error')
    } finally {
      setLoadingLogs(false)
    }
  }

  useEffect(() => {
    loadLogs()
  }, [logFilter])

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!user?.email) return
    if (newPassword.length < 8) {
      onNotify('Mật khẩu mới phải có ít nhất 8 ký tự', 'error')
      return
    }
    if (/\s/.test(newPassword)) {
      onNotify('Mật khẩu mới không được chứa khoảng trắng', 'error')
      return
    }
    if (!/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
      onNotify('Mật khẩu mới phải bao gồm ít nhất 1 chữ cái và 1 chữ số', 'error')
      return
    }
    if (newPassword !== confirmPassword) {
      onNotify('Mật khẩu mới và xác nhận không khớp', 'error')
      return
    }
    setChangingPassword(true)
    try {
      const res = await authApi.changePassword({
        email: user.email,
        oldPassword: oldPassword.trim(),
        newPassword: newPassword.trim(),
      })
      onNotify(res.message || 'Đã đổi mật khẩu quản trị thành công')
      setOldPassword('')
      setNewPassword('')
      setConfirmPassword('')
    } catch (err: any) {
      onNotify(err.message || 'Đổi mật khẩu thất bại', 'error')
    } finally {
      setChangingPassword(false)
    }
  }

  const handleBroadcast = (e: React.FormEvent) => {
    e.preventDefault()
    if (!notifTitle.trim() || !notifMessage.trim()) {
      onNotify('Vui lòng nhập đầy đủ tiêu đề và nội dung thông báo', 'error')
      return
    }
    setConfirmBroadcastOpen(true)
  }

  const executeBroadcast = async () => {
    setSendingNotif(true)
    try {
      const res = await adminApi.broadcastSystemNotification({
        title: notifTitle.trim(),
        message: notifMessage.trim(),
        targetRole: notifRole,
      })
      onNotify(res.message || 'Đã gửi thông báo hệ thống')
      setConfirmBroadcastOpen(false)
      setNotifTitle('')
      setNotifMessage('')
      loadLogs()
    } catch (err: any) {
      onNotify(err.message || 'Không thể gửi thông báo hệ thống', 'error')
    } finally {
      setSendingNotif(false)
    }
  }

  const paginatedLogs = logs.slice((logPage - 1) * LOG_PAGE_SIZE, logPage * LOG_PAGE_SIZE)
  const aiModel = analytics?.aiModelInfo

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {/* Row 1: Change Password + Broadcast Notification + AI Engine */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '12px', alignItems: 'stretch' }}>
        {/* Đổi mật khẩu Admin */}
        <div style={{ background: '#ffffff', padding: '18px 20px', borderRadius: '10px', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column' }}>
          <h3 style={{ margin: '0 0 4px', fontSize: '0.96rem', color: '#0f172a', fontWeight: '800' }}>
            Đổi Mật Khẩu Quản Trị
          </h3>
          <p style={{ margin: '0 0 12px', fontSize: '0.8rem', color: '#64748b' }}>
            Tài khoản: <strong>{user?.email}</strong>
          </p>
          <form onSubmit={handleChangePassword} style={{ display: 'flex', flexDirection: 'column', gap: '10px', flex: 1 }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: '700', color: '#334155', marginBottom: '4px' }}>Mật khẩu hiện tại</label>
              <input type="password" required value={oldPassword} onChange={(e) => setOldPassword(e.target.value)} style={{ width: '100%', height: '38px', boxSizing: 'border-box', padding: '0 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.85rem' }} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: '700', color: '#334155', marginBottom: '4px' }}>Mật khẩu mới (tối thiểu 8 ký tự, gồm chữ và số)</label>
              <input type="password" required minLength={8} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} style={{ width: '100%', height: '38px', boxSizing: 'border-box', padding: '0 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.85rem' }} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: '700', color: '#334155', marginBottom: '4px' }}>Xác nhận mật khẩu mới</label>
              <input type="password" required minLength={8} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} style={{ width: '100%', height: '38px', boxSizing: 'border-box', padding: '0 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.85rem' }} />
            </div>
            <button
              type="submit"
              disabled={changingPassword}
              style={{ background: '#0f172a', color: '#ffffff', border: 'none', height: '38px', padding: '0 14px', borderRadius: '6px', fontSize: '0.84rem', fontWeight: '700', cursor: 'pointer', marginTop: 'auto' }}
            >
              {changingPassword ? 'Đang cập nhật...' : 'Cập nhật mật khẩu'}
            </button>
          </form>
        </div>

        {/* Gửi thông báo hệ thống */}
        <div style={{ background: '#ffffff', padding: '18px 20px', borderRadius: '10px', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column' }}>
          <h3 style={{ margin: '0 0 12px', fontSize: '0.96rem', color: '#0f172a', fontWeight: '800' }}>
            Gửi Thông Báo Hệ Thống
          </h3>
          <form onSubmit={handleBroadcast} style={{ display: 'flex', flexDirection: 'column', gap: '10px', flex: 1 }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: '700', color: '#334155', marginBottom: '4px' }}>Người nhận</label>
              <select value={notifRole} onChange={(e) => setNotifRole(e.target.value)} style={{ width: '100%', height: '38px', boxSizing: 'border-box', padding: '0 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.85rem', background: '#fff' }}>
                <option value="all">Toàn bộ người dùng</option>
                <option value="admin">Chỉ Người quản trị</option>
                <option value="landlord">Chỉ Chủ trọ</option>
                <option value="poster">Chỉ Người đăng bài</option>
              </select>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: '700', color: '#334155', marginBottom: '4px' }}>Tiêu đề thông báo</label>
              <input type="text" required placeholder="VD: Thông báo bảo trì hệ thống..." value={notifTitle} onChange={(e) => setNotifTitle(e.target.value)} style={{ width: '100%', height: '38px', boxSizing: 'border-box', padding: '0 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.85rem' }} />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
              <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: '700', color: '#334155', marginBottom: '4px' }}>Nội dung</label>
              <textarea rows={3} required placeholder="Nhập nội dung thông báo gửi tới người dùng..." value={notifMessage} onChange={(e) => setNotifMessage(e.target.value)} style={{ width: '100%', flex: 1, minHeight: '76px', boxSizing: 'border-box', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.85rem', fontFamily: 'inherit', resize: 'vertical' }} />
            </div>
            <button
              type="submit"
              disabled={sendingNotif}
              style={{ background: '#0f172a', color: '#ffffff', border: 'none', height: '38px', padding: '0 14px', borderRadius: '6px', fontSize: '0.84rem', fontWeight: '700', cursor: 'pointer', marginTop: 'auto' }}
            >
              {sendingNotif ? 'Đang gửi...' : 'Gửi thông báo'}
            </button>
          </form>
        </div>

        {/* Theo dõi hệ thống kiểm duyệt & Dịch vụ AI nội bộ */}
        <div style={{ background: '#ffffff', padding: '18px 20px', borderRadius: '10px', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <h3 style={{ margin: 0, fontSize: '0.96rem', color: '#0f172a', fontWeight: '800' }}>
            Hệ Thống Kiểm Duyệt & AI Nội Bộ
          </h3>
          <div style={{ background: '#f8fafc', padding: '10px 12px', borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '0.8rem', display: 'flex', flexDirection: 'column', gap: '6px', flex: 1 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
              <span style={{ color: '#64748b', whiteSpace: 'nowrap', flexShrink: 0 }}>Kiểm duyệt bài đăng</span>
              <strong style={{ color: '#0f172a', textAlign: 'right' }}>{aiModel?.version || 'RuleEngine-v5.0'}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
              <span style={{ color: '#64748b', whiteSpace: 'nowrap', flexShrink: 0 }}>Dịch vụ AI cục bộ</span>
              <strong style={{ color: aiModel?.aiServiceOnline ? '#059669' : '#b45309', whiteSpace: 'nowrap' }}>
                {aiModel?.aiServiceOnline ? 'Đang hoạt động (:8000)' : 'Chưa khởi động'}
              </strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
              <span style={{ color: '#64748b', whiteSpace: 'nowrap', flexShrink: 0 }}>Bảo vệ API Admin</span>
              <strong style={{ color: '#059669', whiteSpace: 'nowrap' }}>JWT + Role Admin</strong>
            </div>
            <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: '8px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
              <span style={{ color: '#64748b', fontSize: '0.75rem', fontWeight: '600' }}>Cơ chế kiểm duyệt</span>
              <strong style={{ color: '#0f172a', lineHeight: 1.4 }}>
                {aiModel?.moderationMode || 'Bộ luật đa tầng (DB Heuristic + Regex + SHA-256)'}
              </strong>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
              <span style={{ color: '#64748b', fontSize: '0.75rem', fontWeight: '600' }}>Chatbot Web (NLP)</span>
              <strong style={{ color: '#0f172a', lineHeight: 1.4 }}>
                {aiModel?.chatbotModel || 'SelfTrained-NLP-v2.0 (Logistic Regression · Word+Char TF-IDF · 9 ý định)'}
              </strong>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
              <span style={{ color: '#64748b', fontSize: '0.75rem', fontWeight: '600' }}>OCR Công tơ điện</span>
              <strong style={{ color: '#0f172a', lineHeight: 1.4 }}>
                {aiModel?.meterOcrModel || 'YOLOv8n-Region + Adaptive Hybrid v3.3 (11 lớp / TextRecognition)'}
              </strong>
            </div>
          </div>


        </div>
      </div>

      {/* Row 2: Nhật ký hoạt động & Kiểm duyệt */}
      <div style={{ background: '#ffffff', padding: '18px 20px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap', gap: '10px' }}>
          <div>
            <h3 style={{ margin: '0 0 2px', fontSize: '0.98rem', color: '#0f172a', fontWeight: '800' }}>
              Nhật Ký Hoạt Động & Lịch Sử Kiểm Duyệt
            </h3>
            <div style={{ fontSize: '0.8rem', color: '#64748b' }}>
              Lưu vết các thao tác duyệt/từ chối bài đăng, quét kiểm duyệt tự động, khóa tài khoản và thay đổi danh mục.
            </div>
          </div>

          <select
            className="admin-select"
            value={logFilter}
            onChange={(e) => setLogFilter(e.target.value)}
          >
            <option value="all">Tất cả hoạt động</option>
            <option value="post">Kiểm duyệt bài đăng</option>
            <option value="user">Tài khoản & Phân quyền</option>
            <option value="room">Phòng trọ</option>
            <option value="catalog">Danh mục & Khu vực</option>
            <option value="system">Thông báo hệ thống</option>
          </select>
        </div>

        {loadingLogs ? (
          <div style={{ textAlign: 'center', padding: '30px', color: '#64748b' }}>Đang tải nhật ký...</div>
        ) : logs.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '30px', color: '#94a3b8' }}>Chưa có nhật ký hoạt động nào được ghi nhận</div>
        ) : (
          <>
            <div style={{ overflowX: 'auto' }}>
              <table className="admin-table" style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.84rem' }}>
                <thead>
                  <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#64748b' }}>
                    <th style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>Thời gian</th>
                    <th style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>Quản trị viên</th>
                    <th style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>Hành động</th>
                    <th style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>Đối tượng</th>
                    <th style={{ padding: '10px 12px' }}>Chi tiết</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedLogs.map((l) => {
                    const actionMeta = getAuditActionMeta(l.action_type)
                    return (
                      <tr key={l.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td style={{ padding: '10px 12px', whiteSpace: 'nowrap', color: '#64748b', fontSize: '0.78rem' }}>
                          {formatDateTimeVN(l.created_at)}
                        </td>
                        <td style={{ padding: '10px 12px', whiteSpace: 'nowrap', fontWeight: '700', color: '#0f172a' }}>
                          {l.admin_name || 'Admin'}
                        </td>
                        <td style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>
                          <span
                            style={{
                              display: 'inline-block',
                              background: actionMeta.bg,
                              color: actionMeta.color,
                              border: `1px solid ${actionMeta.border}`,
                              padding: '2px 8px',
                              borderRadius: '4px',
                              fontSize: '0.74rem',
                              fontWeight: '700',
                            }}
                          >
                            {actionMeta.label}
                          </span>
                        </td>
                        <td style={{ padding: '10px 12px', whiteSpace: 'nowrap', color: '#1e293b', fontWeight: '600' }}>
                          {l.target_type === 'user' && l.target_id
                            ? `User #${l.target_id}`
                            : l.target_label || (l.target_id ? `${l.target_type} #${l.target_id}` : l.target_type)}
                        </td>
                        <td style={{ padding: '10px 12px', color: '#475569', fontSize: '0.8rem' }}>
                          {l.details || '—'}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <PaginationBar currentPage={logPage} totalItems={logs.length} pageSize={LOG_PAGE_SIZE} onPageChange={setLogPage} />
          </>
        )}
      </div>

      <ConfirmActionModal
        open={confirmBroadcastOpen}
        title="Xác nhận gửi thông báo hệ thống"
        message={`Bạn có chắc chắn muốn gửi thông báo "${notifTitle.trim()}" tới ${notifRole === 'all'
            ? 'toàn bộ người dùng'
            : notifRole === 'admin'
              ? 'nhóm Người quản trị'
              : notifRole === 'landlord'
                ? 'nhóm Chủ trọ'
                : 'nhóm Người đăng bài'
          } không?`}
        confirmLabel="Gửi thông báo"
        tone="primary"
        loading={sendingNotif}
        onCancel={() => setConfirmBroadcastOpen(false)}
        onConfirm={executeBroadcast}
      />
    </div>
  )
}
