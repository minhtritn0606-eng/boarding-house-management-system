import { useState, useMemo } from 'react'
import { AdminTableSkeleton, formatDateVN, formatVND, PaginationBar, postStatusMeta } from './AdminShared'

type PostSortField = 'created_at' | 'price' | 'ai_risk_score'
type SortDir = 'asc' | 'desc'

interface PostQuickCounts {
  all: number
  pending: number
  aiFlagged: number
  approved: number
  rejected: number
}

interface AdminPostsTabProps {
  roomsList: any[]
  housesList: any[]
  loading: boolean
  actionLoadingId: number | string | null
  roomSearch: string
  roomHouseFilter: string
  roomStatusFilter: string
  roomAiStatusFilter: string
  quickCounts?: PostQuickCounts
  currentPage: number
  pageSize: number
  onSearchChange: (val: string) => void
  onHouseFilterChange: (val: string) => void
  onStatusFilterChange: (val: string) => void
  onAiStatusFilterChange: (val: string) => void
  onSelectQuickTab: (status: string, aiStatus: string) => void
  onSearchSubmit: () => void
  onResetFilters: () => void
  onPageChange: (page: number) => void
  onOpenDetail: (postId: number) => void
  onDelete: (postId: number, title: string) => void
}

export default function AdminPostsTab({
  roomsList,
  housesList,
  loading,
  actionLoadingId,
  roomSearch,
  roomHouseFilter,
  roomStatusFilter,
  roomAiStatusFilter,
  quickCounts,
  currentPage,
  pageSize,
  onSearchChange,
  onHouseFilterChange,
  onStatusFilterChange,
  onAiStatusFilterChange,
  onSelectQuickTab,
  onSearchSubmit,
  onResetFilters,
  onPageChange,
  onOpenDetail,
  onDelete,
}: AdminPostsTabProps) {
  const [sortField, setSortField] = useState<PostSortField>('created_at')
  const [sortDir, setSortDir] = useState<SortDir>('desc')

  const handleToggleSort = (field: PostSortField) => {
    if (sortField === field) {
      setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'))
    } else {
      setSortField(field)
      setSortDir('desc')
    }
    onPageChange(1)
  }

  const sortedRooms = useMemo(() => {
    const list = [...roomsList]
    list.sort((a, b) => {
      let va = 0
      let vb = 0
      if (sortField === 'price') {
        va = Number(a.price || 0)
        vb = Number(b.price || 0)
      } else if (sortField === 'ai_risk_score') {
        va = Number(a.ai_risk_score || 0)
        vb = Number(b.ai_risk_score || 0)
      } else {
        va = new Date(a.created_at || 0).getTime()
        vb = new Date(b.created_at || 0).getTime()
      }
      return sortDir === 'asc' ? va - vb : vb - va
    })
    return list
  }, [roomsList, sortField, sortDir])

  const paginatedRooms = sortedRooms.slice((currentPage - 1) * pageSize, currentPage * pageSize)

  const renderSortIndicator = (field: PostSortField) => {
    if (sortField !== field) {
      return <span style={{ color: '#cbd5e1', marginLeft: '4px', fontSize: '0.7rem' }}>↕</span>
    }
    return (
      <span style={{ color: '#0f172a', marginLeft: '4px', fontSize: '0.72rem' }}>
        {sortDir === 'desc' ? '↓' : '↑'}
      </span>
    )
  }

  const hasActiveFilters =
    roomSearch.trim() !== '' ||
    roomHouseFilter !== 'all' ||
    roomStatusFilter !== 'all' ||
    roomAiStatusFilter !== 'all'

  const quickTabs = [
    {
      id: 'all',
      label: 'Tất cả',
      status: 'all',
      ai: 'all',
      count: quickCounts?.all,
      active: roomStatusFilter === 'all' && roomAiStatusFilter === 'all',
    },
    {
      id: 'pending',
      label: 'Chờ duyệt',
      status: 'pending_queue',
      ai: 'all',
      count: quickCounts?.pending,
      dot: (quickCounts?.pending || 0) > 0 ? '#d97706' : undefined,
      active: roomStatusFilter === 'pending_queue' && roomAiStatusFilter === 'all',
    },
    {
      id: 'ai',
      label: 'Cảnh báo AI',
      status: 'all',
      ai: 'pending_review',
      count: quickCounts?.aiFlagged,
      dot: (quickCounts?.aiFlagged || 0) > 0 ? '#dc2626' : undefined,
      active: roomAiStatusFilter === 'pending_review',
    },
    {
      id: 'approved',
      label: 'Đã duyệt',
      status: 'active',
      ai: 'all',
      count: quickCounts?.approved,
      active: roomStatusFilter === 'active' && roomAiStatusFilter === 'all',
    },
    {
      id: 'rejected',
      label: 'Từ chối',
      status: 'rejected',
      ai: 'all',
      count: quickCounts?.rejected,
      active: roomStatusFilter === 'rejected' && roomAiStatusFilter === 'all',
    },
  ]

  return (
    <div className="admin-card">
      <div className="admin-quick-tabs" role="tablist" aria-label="Lọc nhanh bài đăng">
        {quickTabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={tab.active}
            className={`admin-quick-tab ${tab.active ? 'active' : ''}`}
            onClick={() => onSelectQuickTab(tab.status, tab.ai)}
          >
            {tab.dot && !tab.active && (
              <span className="admin-quick-tab-dot" style={{ background: tab.dot }} />
            )}
            <span>{tab.label}</span>
            {tab.count !== undefined && (
              <span className="admin-quick-tab-count">{tab.count}</span>
            )}
          </button>
        ))}
      </div>

      <div className="admin-toolbar" style={{ marginBottom: '12px' }}>
        <div style={{ display: 'flex', gap: '8px', flex: '1 1 260px', minWidth: 0 }}>
          <input
            type="text"
            className="admin-input"
            aria-label="Tìm kiếm bài đăng"
            placeholder="Tìm theo tiêu đề bài đăng, địa chỉ hoặc chủ trọ..."
            value={roomSearch}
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
            value={roomHouseFilter}
            onChange={(e) => onHouseFilterChange(e.target.value)}
            style={{ maxWidth: '200px' }}
          >
            <option value="all">Tất cả cơ sở / dãy trọ</option>
            {housesList.map((h) => (
              <option key={h.id} value={String(h.id)}>
                {h.name}
              </option>
            ))}
          </select>

          <select
            className="admin-select"
            value={roomStatusFilter}
            onChange={(e) => onStatusFilterChange(e.target.value)}
          >
            <option value="all">Tất cả trạng thái</option>
            <option value="pending_queue">Chờ duyệt / Cần xử lý</option>
            <option value="pending">Chờ duyệt</option>
            <option value="active">Đã duyệt</option>
            <option value="needs_review">Cần xem xét</option>
            <option value="needs_revision">Yêu cầu chỉnh sửa</option>
            <option value="rejected">Từ chối</option>
            <option value="rented">Đã cho thuê</option>
            <option value="hidden">Đã ẩn</option>
            <option value="expired">Đã hết hạn</option>
          </select>

          <select
            className="admin-select"
            value={roomAiStatusFilter}
            onChange={(e) => onAiStatusFilterChange(e.target.value)}
          >
            <option value="all">Tất cả mức kiểm duyệt</option>
            <option value="pending_review">Cảnh báo cần xem xét</option>
            <option value="approved">Đánh giá an toàn</option>
            <option value="rejected">Bị từ chối</option>
          </select>
        </div>
      </div>

      <div className="admin-result-bar">
        <span>
          Tổng số: <strong style={{ color: '#0f172a' }}>{sortedRooms.length}</strong> bài đăng
        </span>
        {hasActiveFilters && (
          <button type="button" className="admin-filter-clear-btn" onClick={onResetFilters}>
            Xóa bộ lọc
          </button>
        )}
      </div>

      {loading ? (
        <AdminTableSkeleton rows={5} cols={6} />
      ) : sortedRooms.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '40px 20px', color: '#94a3b8' }}>
          <div>Không có bài đăng nào phù hợp</div>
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
              style={{ width: '100%', minWidth: '940px', tableLayout: 'fixed', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.84rem' }}
            >
              <colgroup>
                <col style={{ width: '30%' }} />
                <col style={{ width: '16%' }} />
                <col style={{ width: '12%' }} />
                <col style={{ width: '16%' }} />
                <col style={{ width: '12%' }} />
                <col style={{ width: '14%' }} />
              </colgroup>
              <thead>
                <tr>
                  <th style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>
                    <button
                      type="button"
                      onClick={() => handleToggleSort('created_at')}
                      title="Sắp xếp theo ngày đăng"
                      style={{ background: 'none', border: 'none', padding: 0, font: 'inherit', color: 'inherit', textTransform: 'inherit', letterSpacing: 'inherit', cursor: 'pointer' }}
                    >
                      Bài đăng {renderSortIndicator('created_at')}
                    </button>
                  </th>
                  <th style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>Chủ trọ</th>
                  <th style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>
                    <button
                      type="button"
                      onClick={() => handleToggleSort('price')}
                      title="Sắp xếp theo giá thuê"
                      style={{ background: 'none', border: 'none', padding: 0, font: 'inherit', color: 'inherit', textTransform: 'inherit', letterSpacing: 'inherit', cursor: 'pointer' }}
                    >
                      Giá {renderSortIndicator('price')}
                    </button>
                  </th>
                  <th style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>
                    <button
                      type="button"
                      onClick={() => handleToggleSort('ai_risk_score')}
                      title="Sắp xếp theo điểm rủi ro kiểm duyệt"
                      style={{ background: 'none', border: 'none', padding: 0, font: 'inherit', color: 'inherit', textTransform: 'inherit', letterSpacing: 'inherit', cursor: 'pointer' }}
                    >
                      Đánh giá rủi ro {renderSortIndicator('ai_risk_score')}
                    </button>
                  </th>
                  <th style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>Trạng thái</th>
                  <th style={{ padding: '11px 12px', textAlign: 'right', whiteSpace: 'nowrap' }}>Hành động</th>
                </tr>
              </thead>
              <tbody>
                {paginatedRooms.map((r) => {
                  const riskScore = Number(r.ai_risk_score || 0)
                  const st = postStatusMeta(r.status, r.ai_review_status)
                  return (
                    <tr key={r.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '11px 12px' }}>
                        <div style={{ display: 'flex', gap: '10px', alignItems: 'center', minWidth: 0 }}>
                          {r.primary_image ? (
                            <img
                              src={r.primary_image}
                              alt={r.title}
                              style={{ width: '48px', height: '42px', borderRadius: '6px', objectFit: 'cover', flexShrink: 0, border: '1px solid #e2e8f0' }}
                            />
                          ) : (
                            <div style={{ width: '48px', height: '42px', borderRadius: '6px', background: '#f1f5f9', border: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.72rem', fontWeight: '700', color: '#64748b', flexShrink: 0 }}>
                              #{r.id}
                            </div>
                          )}
                          <div style={{ minWidth: 0 }}>
                            <button
                              type="button"
                              onClick={() => onOpenDetail(r.id)}
                              style={{ background: 'none', border: 'none', padding: 0, textAlign: 'left', fontWeight: '700', color: '#0f172a', cursor: 'pointer', fontSize: '0.84rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%', display: 'block' }}
                            >
                              {r.title}
                            </button>
                            <div style={{ fontSize: '0.74rem', color: '#64748b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              #{r.id} • {r.house_district || r.house_city || 'Đà Nẵng'} • {formatDateVN(r.created_at)}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>
                        <div title={r.landlord_name} style={{ fontWeight: '700', color: '#1e293b', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {r.landlord_name}
                        </div>
                        <div style={{ fontSize: '0.74rem', color: '#64748b', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {r.landlord_user_id ? `ID: #${r.landlord_user_id}` : r.landlord_id ? `ID: #${r.landlord_id}` : '—'}
                        </div>
                      </td>
                      <td style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>
                        <div style={{ fontWeight: '800', color: '#0f172a' }}>{formatVND(r.price)}</div>
                        <div style={{ fontSize: '0.74rem', color: '#64748b' }}>{r.area || 20} m²</div>
                      </td>
                      <td style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>
                        <span
                          style={{
                            display: 'inline-block',
                            padding: '3px 8px',
                            borderRadius: '4px',
                            fontSize: '0.74rem',
                            fontWeight: '700',
                            background: riskScore >= 70 ? '#fef2f2' : riskScore >= 30 ? '#fef3c7' : '#f0fdf4',
                            color: riskScore >= 70 ? '#dc2626' : riskScore >= 30 ? '#b45309' : '#059669',
                          }}
                        >
                          {riskScore >= 70 ? `Rủi ro cao (${riskScore})` : riskScore >= 30 ? `Cảnh báo (${riskScore})` : `An toàn (${riskScore})`}
                        </span>
                      </td>
                      <td style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>
                        <span
                          style={{
                            display: 'inline-block',
                            padding: '3px 9px',
                            borderRadius: '4px',
                            fontSize: '0.74rem',
                            fontWeight: '700',
                            background: st.bg,
                            color: st.color,
                            border: `1px solid ${st.border}`,
                          }}
                        >
                          {st.label}
                        </span>
                      </td>
                      <td style={{ padding: '11px 12px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'inline-flex', gap: '6px' }}>
                          <button type="button" className="admin-btn" onClick={() => onOpenDetail(r.id)} style={{ color: '#0f172a' }}>
                            Chi tiết
                          </button>
                          <button
                            type="button"
                            className="admin-btn admin-btn-danger-hover"
                            disabled={actionLoadingId === r.id}
                            onClick={() => onDelete(r.id, r.title)}
                          >
                            Xóa
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <PaginationBar currentPage={currentPage} totalItems={sortedRooms.length} pageSize={pageSize} onPageChange={onPageChange} />
        </>
      )}
    </div>
  )
}
