import { AdminTableSkeleton, getInitials, PaginationBar } from './AdminShared'

interface AdminHousesTabProps {
  housesList: any[]
  loading: boolean
  houseSearch: string
  currentPage: number
  pageSize: number
  onSearchChange: (val: string) => void
  onSearchSubmit: () => void
  onResetFilters: () => void
  onPageChange: (page: number) => void
  onPreviewImage: (url: string) => void
  onViewPosts: (houseId: string) => void
}

export default function AdminHousesTab({
  housesList,
  loading,
  houseSearch,
  currentPage,
  pageSize,
  onSearchChange,
  onSearchSubmit,
  onResetFilters,
  onPageChange,
  onPreviewImage,
  onViewPosts,
}: AdminHousesTabProps) {
  const paginatedHouses = housesList.slice((currentPage - 1) * pageSize, currentPage * pageSize)
  const hasActiveFilters = houseSearch.trim() !== ''

  return (
    <div className="admin-card">
      <div className="admin-toolbar">
        <div style={{ display: 'flex', gap: '8px', flex: '1 1 260px', maxWidth: '420px', minWidth: 0 }}>
          <input
            type="text"
            className="admin-input"
            aria-label="Tìm kiếm cơ sở nhà trọ"
            placeholder="Tìm theo tên dãy trọ, địa chỉ hoặc chủ sở hữu..."
            value={houseSearch}
            onChange={(e) => onSearchChange(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && onSearchSubmit()}
            style={{ flex: 1, minWidth: 0 }}
          />
          <button
            type="button"
            className="admin-btn-primary"
            onClick={onSearchSubmit}
            style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
          >
            Tìm kiếm
          </button>
        </div>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.82rem', color: '#64748b', fontWeight: '600', whiteSpace: 'nowrap' }}>
            Tổng số: <strong style={{ color: '#0f172a' }}>{housesList.length}</strong> cơ sở
          </span>
          {hasActiveFilters && (
            <button type="button" className="admin-filter-clear-btn" onClick={onResetFilters}>
              Xóa bộ lọc
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <AdminTableSkeleton rows={5} cols={5} />
      ) : housesList.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '40px 20px', color: '#94a3b8' }}>
          <div>{hasActiveFilters ? 'Không tìm thấy cơ sở nhà trọ phù hợp' : 'Chưa có cơ sở nhà trọ nào'}</div>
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
              style={{ width: '100%', minWidth: '860px', tableLayout: 'fixed', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.85rem' }}
            >
              <colgroup>
                <col style={{ width: '34%' }} />
                <col style={{ width: '20%' }} />
                <col style={{ width: '16%' }} />
                <col style={{ width: '16%' }} />
                <col style={{ width: '14%' }} />
              </colgroup>
              <thead>
                <tr>
                  <th style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>Cơ sở nhà trọ</th>
                  <th style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>Chủ sở hữu</th>
                  <th style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>Quy mô phòng</th>
                  <th style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>Bài đăng trên sàn</th>
                  <th style={{ padding: '11px 12px', textAlign: 'right', whiteSpace: 'nowrap' }}>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {paginatedHouses.map((h) => (
                  <tr key={h.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                    <td style={{ padding: '13px 12px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                        {h.image_url ? (
                          <img
                            src={h.image_url}
                            alt={h.name}
                            onClick={() => onPreviewImage(h.image_url)}
                            style={{ width: '44px', height: '36px', borderRadius: '6px', objectFit: 'cover', border: '1px solid #e2e8f0', cursor: 'pointer', flexShrink: 0 }}
                          />
                        ) : (
                          <div style={{ width: '44px', height: '36px', borderRadius: '6px', background: '#f8fafc', border: '1px solid #e2e8f0', color: '#334155', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: '700', fontSize: '0.75rem', flexShrink: 0 }}>
                            {getInitials(h.name)}
                          </div>
                        )}
                        <div style={{ minWidth: 0 }}>
                          <div title={h.name} style={{ fontWeight: '700', color: '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {h.name}
                          </div>
                          <div title={h.address} style={{ fontSize: '0.76rem', color: '#64748b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginTop: '2px' }}>
                            {h.address || `${h.district || ''} ${h.city || ''}`.trim() || '—'}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td style={{ padding: '13px 12px', whiteSpace: 'nowrap' }}>
                      <div title={h.landlord_name || 'Chủ trọ'} style={{ fontWeight: '600', color: '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {h.landlord_name || 'Chủ trọ'}
                      </div>
                      <div style={{ fontSize: '0.74rem', color: '#64748b', marginTop: '2px', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {h.landlord_user_id ? `ID: #${h.landlord_user_id}` : h.landlord_id ? `ID: #${h.landlord_id}` : '—'}
                      </div>
                    </td>
                    <td style={{ padding: '13px 12px', whiteSpace: 'nowrap' }}>
                      <div style={{ fontWeight: '700', color: '#0f172a' }}>{Number(h.total_rooms || 0)} phòng</div>
                      <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: '2px' }}>
                        {Number(h.rented_rooms || 0)} đang thuê • {Number(h.available_rooms || 0)} trống
                      </div>
                    </td>
                    <td style={{ padding: '13px 12px', whiteSpace: 'nowrap' }}>
                      <div style={{ fontWeight: '700', color: '#0f172a' }}>{Number(h.active_posts || 0)} công khai</div>
                      <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: '2px' }}>Tổng {Number(h.total_posts || 0)} bài</div>
                    </td>
                    <td style={{ padding: '13px 12px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <button
                        type="button"
                        className="admin-btn"
                        onClick={() => onViewPosts(String(h.id))}
                        style={{ padding: '6px 13px', fontSize: '0.78rem', borderRadius: '6px', color: '#0f172a' }}
                      >
                        Xem bài đăng
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PaginationBar currentPage={currentPage} totalItems={housesList.length} pageSize={pageSize} onPageChange={onPageChange} />
        </>
      )}
    </div>
  )
}
