import { AdminTableSkeleton, formatDateVN, getInitials, getRoleAvatarColors, PaginationBar } from './AdminShared'

interface AdminUsersTabProps {
  usersList: any[]
  currentAdminId?: number
  loading: boolean
  actionLoadingId: number | string | null
  userSearch: string
  userRoleFilter: string
  userApprovalFilter: string
  currentPage: number
  pageSize: number
  onSearchChange: (val: string) => void
  onRoleFilterChange: (val: string) => void
  onApprovalFilterChange: (val: string) => void
  onSearchSubmit: () => void
  onResetFilters: () => void
  onPageChange: (page: number) => void
  onOpenDetail: (userId: number) => void
  onToggleLock: (userId: number, userName: string, isLocked: boolean) => void
  onDelete: (userId: number, userName: string) => void
}

export default function AdminUsersTab({
  usersList,
  currentAdminId,
  loading,
  actionLoadingId,
  userSearch,
  userRoleFilter,
  userApprovalFilter,
  currentPage,
  pageSize,
  onSearchChange,
  onRoleFilterChange,
  onApprovalFilterChange,
  onSearchSubmit,
  onResetFilters,
  onPageChange,
  onOpenDetail,
  onToggleLock,
  onDelete,
}: AdminUsersTabProps) {
  const paginatedUsers = usersList.slice((currentPage - 1) * pageSize, currentPage * pageSize)
  const hasActiveFilters =
    userSearch.trim() !== '' || userRoleFilter !== 'all' || userApprovalFilter !== 'all'

  return (
    <div className="admin-card">
      <div className="admin-toolbar" style={{ marginBottom: '12px' }}>
        <div style={{ display: 'flex', gap: '8px', flex: '1 1 260px', minWidth: 0 }}>
          <input
            type="text"
            className="admin-input"
            aria-label="Tìm kiếm người dùng"
            placeholder="Tìm theo họ tên, email hoặc số điện thoại..."
            value={userSearch}
            onChange={(e) => onSearchChange(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && onSearchSubmit()}
            style={{ flex: 1, minWidth: 0 }}
          />
          <button type="button" className="admin-btn-primary" onClick={onSearchSubmit} style={{ flexShrink: 0 }}>
            Tìm kiếm
          </button>
        </div>

        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <select
            className="admin-select"
            value={userRoleFilter}
            onChange={(e) => onRoleFilterChange(e.target.value)}
          >
            <option value="all">Tất cả vai trò</option>
            <option value="admin">Người quản trị</option>
            <option value="landlord">Chủ trọ</option>
            <option value="poster">Người đăng bài</option>
          </select>

          <select
            className="admin-select"
            value={userApprovalFilter}
            onChange={(e) => onApprovalFilterChange(e.target.value)}
          >
            <option value="all">Tất cả trạng thái</option>
            <option value="approved">Đã kích hoạt</option>
            <option value="pending">Chờ duyệt</option>
            <option value="rejected">Bị từ chối</option>
          </select>
        </div>
      </div>

      <div className="admin-result-bar">
        <span>
          Tổng số: <strong style={{ color: '#0f172a' }}>{usersList.length}</strong> người dùng
        </span>
        {hasActiveFilters && (
          <button type="button" className="admin-filter-clear-btn" onClick={onResetFilters}>
            Xóa bộ lọc
          </button>
        )}
      </div>

      {loading ? (
        <AdminTableSkeleton rows={5} cols={6} />
      ) : usersList.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '40px 20px', color: '#94a3b8' }}>
          <div>Không tìm thấy người dùng phù hợp</div>
          {hasActiveFilters && (
            <button
              type="button"
              className="admin-filter-clear-btn"
              onClick={onResetFilters}
              style={{ marginTop: '12px' }}
            >
              Đặt lại bộ lọc
            </button>
          )}
        </div>
      ) : (
        <>
          <div style={{ overflowX: 'auto' }}>
            <table
              className="admin-table"
              style={{ width: '100%', minWidth: '880px', tableLayout: 'fixed', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.85rem' }}
            >
              <colgroup>
                <col style={{ width: '21%' }} />
                <col style={{ width: '20%' }} />
                <col style={{ width: '12%' }} />
                <col style={{ width: '10%' }} />
                <col style={{ width: '12%' }} />
                <col style={{ width: '25%' }} />
              </colgroup>
              <thead>
                <tr>
                  <th style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>Người dùng</th>
                  <th style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>Email & SĐT</th>
                  <th style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>Vai trò</th>
                  <th style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>Ngày đăng ký</th>
                  <th style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>Trạng thái</th>
                  <th style={{ padding: '11px 12px', textAlign: 'right', whiteSpace: 'nowrap' }}>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {paginatedUsers.map((u) => {
                  const isLocked = Number(u.is_locked) === 1
                  const avatarTone = getRoleAvatarColors(u.role)
                  return (
                    <tr key={u.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '11px 12px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                          <div
                            style={{
                              width: '34px',
                              height: '34px',
                              borderRadius: '50%',
                              background: avatarTone.bg,
                              color: avatarTone.color,
                              border: `1px solid ${avatarTone.border}`,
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
                          <div style={{ minWidth: 0 }}>
                            <div title={u.full_name} style={{ fontWeight: '700', color: '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {u.full_name}
                            </div>
                            <div style={{ fontSize: '0.73rem', color: '#94a3b8' }}>ID: #{u.id}</div>
                          </div>
                        </div>
                      </td>
                      <td style={{ padding: '11px 12px' }}>
                        <div title={u.email} style={{ color: '#334155', fontWeight: '500', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {u.email}
                        </div>
                        <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: '2px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {u.phone || 'Chưa có SĐT'}
                        </div>
                      </td>
                      <td style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>
                        <span style={{ background: '#f1f5f9', color: '#334155', border: '1px solid #e2e8f0', padding: '3px 8px', borderRadius: '4px', fontSize: '0.76rem', fontWeight: '700' }}>
                          {u.role === 'admin' ? 'Người quản trị' : u.role === 'landlord' ? 'Chủ trọ' : 'Người đăng bài'}
                        </span>
                      </td>
                      <td style={{ padding: '11px 12px', whiteSpace: 'nowrap', color: '#64748b', fontSize: '0.8rem' }}>
                        {formatDateVN(u.created_at)}
                      </td>
                      <td style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>
                        {isLocked ? (
                          <span style={{ display: 'inline-block', minWidth: '94px', textAlign: 'center', whiteSpace: 'nowrap', background: '#fef2f2', color: '#dc2626', border: '1px solid #fecaca', padding: '3px 9px', borderRadius: '4px', fontWeight: '700', fontSize: '0.74rem', boxSizing: 'border-box' }}>
                            Đang bị khóa
                          </span>
                        ) : u.approval_status === 'pending' ? (
                          <span style={{ display: 'inline-block', minWidth: '94px', textAlign: 'center', whiteSpace: 'nowrap', background: '#fef3c7', color: '#b45309', border: '1px solid #fde68a', padding: '3px 9px', borderRadius: '4px', fontWeight: '700', fontSize: '0.74rem', boxSizing: 'border-box' }}>
                            Chờ duyệt
                          </span>
                        ) : u.approval_status === 'rejected' ? (
                          <span style={{ display: 'inline-block', minWidth: '94px', textAlign: 'center', whiteSpace: 'nowrap', background: '#fef2f2', color: '#dc2626', border: '1px solid #fecaca', padding: '3px 9px', borderRadius: '4px', fontWeight: '700', fontSize: '0.74rem', boxSizing: 'border-box' }}>
                            Bị từ chối
                          </span>
                        ) : (
                          <span style={{ display: 'inline-block', minWidth: '94px', textAlign: 'center', whiteSpace: 'nowrap', background: '#f0fdf4', color: '#059669', border: '1px solid #bbf7d0', padding: '3px 9px', borderRadius: '4px', fontWeight: '700', fontSize: '0.74rem', boxSizing: 'border-box' }}>
                            Đã kích hoạt
                          </span>
                        )}
                      </td>
                      <td style={{ padding: '11px 12px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                        {(() => {
                          const isSelf = Boolean(currentAdminId && Number(u.id) === Number(currentAdminId))
                          return (
                            <div style={{ display: 'inline-flex', gap: '6px' }}>
                              <button type="button" className="admin-btn" onClick={() => onOpenDetail(u.id)}>
                                Chi tiết / Sửa
                              </button>
                              <button
                                type="button"
                                className="admin-btn"
                                disabled={actionLoadingId === u.id || isSelf}
                                title={isSelf ? 'Không thể tự khóa tài khoản đang đăng nhập' : undefined}
                                onClick={() => onToggleLock(u.id, u.full_name || u.email, isLocked)}
                                style={{
                                  width: '74px',
                                  textAlign: 'center',
                                  boxSizing: 'border-box',
                                  opacity: isSelf ? 0.45 : 1,
                                  cursor: isSelf ? 'not-allowed' : 'pointer',
                                }}
                              >
                                {isLocked ? 'Mở khóa' : 'Khóa'}
                              </button>
                              <button
                                type="button"
                                className="admin-btn admin-btn-danger-hover"
                                disabled={actionLoadingId === u.id || isSelf}
                                title={isSelf ? 'Không thể tự xóa tài khoản đang đăng nhập' : undefined}
                                onClick={() => onDelete(u.id, u.full_name)}
                                style={{
                                  opacity: isSelf ? 0.45 : 1,
                                  cursor: isSelf ? 'not-allowed' : 'pointer',
                                }}
                              >
                                Xóa
                              </button>
                            </div>
                          )
                        })()}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <PaginationBar currentPage={currentPage} totalItems={usersList.length} pageSize={pageSize} onPageChange={onPageChange} />
        </>
      )}
    </div>
  )
}
