import { formatDateVN, getInitials } from './AdminShared'

interface AdminApprovalsTabProps {
  pendingUsersList: any[]
  loading: boolean
  actionLoadingId: number | string | null
  onApprove: (userId: number, fullName: string) => void
  onReject: (userId: number, fullName: string) => void
  onPreviewImage: (url: string) => void
}

export default function AdminApprovalsTab({
  pendingUsersList,
  loading,
  actionLoadingId,
  onApprove,
  onReject,
  onPreviewImage,
}: AdminApprovalsTabProps) {
  return (
    <div className="admin-card">
      <div className="admin-toolbar">
        <span style={{ fontSize: '0.84rem', color: '#64748b' }}>
          Tự động kích hoạt tài khoản và gửi email thông báo khi phê duyệt.
        </span>
        <span
          style={{
            background: '#f8fafc',
            border: '1px solid #e2e8f0',
            padding: '5px 12px',
            borderRadius: '6px',
            fontSize: '0.8rem',
            fontWeight: '700',
            color: '#0f172a',
          }}
        >
          Đang chờ: {pendingUsersList.length} hồ sơ
        </span>
      </div>

      {loading ? (
        <div style={{ textAlign: 'center', padding: '40px', color: '#64748b' }}>
          Đang tải danh sách chờ duyệt...
        </div>
      ) : pendingUsersList.length === 0 ? (
        <div
          style={{
            textAlign: 'center',
            padding: '48px 20px',
            background: '#f8fafc',
            borderRadius: '8px',
            border: '1px dashed #cbd5e1',
          }}
        >
          <h4 style={{ margin: '0 0 6px', color: '#0f172a', fontSize: '1rem', fontWeight: '700' }}>
            Không có hồ sơ nào đang chờ duyệt
          </h4>
          <p style={{ margin: 0, color: '#64748b', fontSize: '0.84rem' }}>
            Tất cả tài khoản Chủ trọ và Người đăng bài mới đều đã được xử lý.
          </p>
        </div>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table className="admin-table" style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.85rem' }}>
            <thead>
              <tr>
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
                      <div
                        style={{
                          width: '34px',
                          height: '34px',
                          borderRadius: '50%',
                          background: '#2563eb',
                          color: '#ffffff',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontWeight: '700',
                          fontSize: '0.76rem',
                          letterSpacing: '0.02em',
                          flexShrink: 0,
                        }}
                      >
                        {getInitials(u.full_name || u.email)}
                      </div>
                      <div>
                        <div style={{ fontWeight: '700', color: '#0f172a' }}>{u.full_name}</div>
                        <div style={{ fontSize: '0.74rem', color: '#94a3b8' }}>ID: #{u.id}</div>
                      </div>
                    </div>
                  </td>
                  <td style={{ padding: '12px', maxWidth: '210px' }}>
                    <div style={{ fontWeight: '600', color: '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {u.email}
                    </div>
                    <div style={{ fontSize: '0.78rem', color: '#64748b' }}>{u.phone || 'Chưa có SĐT'}</div>
                  </td>
                  <td style={{ padding: '12px', whiteSpace: 'nowrap' }}>
                    <span style={{ background: '#f1f5f9', color: '#334155', border: '1px solid #e2e8f0', padding: '3px 9px', borderRadius: '4px', fontWeight: '700', fontSize: '0.76rem' }}>
                      {u.role === 'admin' ? 'Người quản trị' : u.role === 'landlord' ? 'Chủ trọ' : 'Người đăng bài'}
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
                            onClick={() => onPreviewImage(u.property_image)}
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
                        className="admin-btn-approve"
                        disabled={actionLoadingId === u.id}
                        onClick={() => onApprove(u.id, u.full_name)}
                      >
                        Phê duyệt
                      </button>
                      <button
                        type="button"
                        className="admin-btn-reject"
                        disabled={actionLoadingId === u.id}
                        onClick={() => onReject(u.id, u.full_name)}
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
  )
}
