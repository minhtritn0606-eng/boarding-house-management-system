import { useState, useEffect } from 'react'
import { adminApi } from '../../services/api'
import { formatVND, PaginationBar, roomStatusMeta } from './AdminShared'

interface AdminPhysicalRoomsTabProps {
  housesList: any[]
  onNotify: (msg: string, type?: 'success' | 'error') => void
  onOpenPostByHouse: (houseId: string) => void
}

const PAGE_SIZE = 10

export default function AdminPhysicalRoomsTab({
  housesList,
  onNotify,
  onOpenPostByHouse,
}: AdminPhysicalRoomsTabProps) {
  const [rooms, setRooms] = useState<any[]>([])
  const [loading, setLoading] = useState(false)
  const [search, setSearch] = useState('')
  const [houseFilter, setHouseFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [page, setPage] = useState(1)

  const [editingRoom, setEditingRoom] = useState<any | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const [editPrice, setEditPrice] = useState('')
  const [editArea, setEditArea] = useState('')
  const [editStatus, setEditStatus] = useState('available')
  const [saving, setSaving] = useState(false)

  const loadRooms = async () => {
    setLoading(true)
    try {
      const res = await adminApi.getPhysicalRooms({
        search,
        houseId: houseFilter,
        status: statusFilter,
      })
      setRooms(res.rooms || [])
      setPage(1)
    } catch (err: any) {
      onNotify(err.message || 'Không thể tải danh sách phòng trọ', 'error')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadRooms()
  }, [houseFilter, statusFilter])

  const openEdit = (r: any) => {
    setEditingRoom(r)
    setEditTitle(r.title || '')
    setEditPrice(String(r.price || 0))
    setEditArea(String(r.area || 20))
    setEditStatus(r.status || 'available')
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingRoom) return
    setSaving(true)
    try {
      await adminApi.updatePhysicalRoom(editingRoom.id, {
        title: editTitle.trim(),
        price: Number(editPrice) || 0,
        area: Number(editArea) || 20,
        status: editStatus,
      })
      onNotify('Đã cập nhật thông tin phòng trọ thành công')
      setEditingRoom(null)
      loadRooms()
    } catch (err: any) {
      onNotify(err.message || 'Không thể cập nhật phòng trọ', 'error')
    } finally {
      setSaving(false)
    }
  }

  const paginated = rooms.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)

  return (
    <div style={{ background: '#ffffff', padding: '24px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '14px', marginBottom: '18px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: '10px', flex: 1, minWidth: '260px' }}>
          <input
            type="text"
            aria-label="Tìm kiếm phòng trọ"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loadRooms()}
            style={{
              flex: 1,
              padding: '9px 12px',
              borderRadius: '6px',
              border: '1px solid #cbd5e1',
              fontSize: '0.86rem',
            }}
          />
          <button
            type="button"
            onClick={loadRooms}
            style={{
              padding: '9px 16px',
              background: '#0f172a',
              color: '#ffffff',
              border: 'none',
              borderRadius: '6px',
              fontWeight: '600',
              fontSize: '0.85rem',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            Tìm kiếm
          </button>
        </div>

        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <select
            value={houseFilter}
            onChange={(e) => setHouseFilter(e.target.value)}
            style={{ padding: '9px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.85rem', background: '#fff', maxWidth: '210px' }}
          >
            <option value="all">Tất cả cơ sở / dãy trọ</option>
            {housesList.map((h) => (
              <option key={h.id} value={String(h.id)}>
                {h.name}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            style={{ padding: '9px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.85rem', background: '#fff' }}
          >
            <option value="all">Tất cả trạng thái</option>
            <option value="available">Còn trống</option>
            <option value="rented">Đã thuê</option>
            <option value="inactive">Ngừng cho thuê</option>
          </select>
        </div>
      </div>

      {loading ? (
        <div style={{ textAlign: 'center', padding: '40px', color: '#64748b' }}>Đang tải danh sách phòng trọ...</div>
      ) : rooms.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '40px', color: '#94a3b8' }}>Không tìm thấy phòng trọ nào phù hợp</div>
      ) : (
        <>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.85rem' }}>
              <thead>
                <tr style={{ background: '#f8fafc', borderBottom: '2px solid #e2e8f0', color: '#475569' }}>
                  <th style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>Mã / Tên phòng</th>
                  <th style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>Cơ sở & Địa chỉ</th>
                  <th style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>Chủ sở hữu</th>
                  <th style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>Diện tích</th>
                  <th style={{ padding: '11px 12px', whiteSpace: 'nowrap', textAlign: 'right' }}>Giá thuê</th>
                  <th style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>Trạng thái</th>
                  <th style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>Tin đăng & AI</th>
                  <th style={{ padding: '11px 12px', textAlign: 'right', whiteSpace: 'nowrap' }}>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {paginated.map((r) => {
                  const st = roomStatusMeta(r.status)
                  const isAbnormal = Number(r.price) <= 0 || Number(r.max_ai_risk || 0) >= 35
                  return (
                    <tr key={r.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>
                        <div style={{ fontWeight: '700', color: '#0f172a' }}>{r.title}</div>
                        <div style={{ fontSize: '0.74rem', color: '#94a3b8' }}>Mã #{r.id}</div>
                      </td>
                      <td style={{ padding: '11px 12px', maxWidth: '220px' }}>
                        <div style={{ fontWeight: '600', color: '#1e293b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {r.house_name || '—'}
                        </div>
                        <div
                          title={r.house_address}
                          style={{ fontSize: '0.75rem', color: '#64748b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginTop: '2px' }}
                        >
                          {r.house_address || `${r.house_district || ''} ${r.house_city || ''}`.trim() || '—'}
                        </div>
                      </td>
                      <td style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>
                        <div style={{ fontWeight: '600', color: '#1e293b' }}>{r.landlord_name || '—'}</div>
                        <div style={{ fontSize: '0.75rem', color: '#64748b' }}>{r.landlord_phone || r.landlord_email || '—'}</div>
                      </td>
                      <td style={{ padding: '11px 12px', whiteSpace: 'nowrap', color: '#334155' }}>
                        {r.area || 20} m²
                      </td>
                      <td style={{ padding: '11px 12px', whiteSpace: 'nowrap', textAlign: 'right', fontWeight: '700', color: '#0f172a' }}>
                        {formatVND(r.price)}
                      </td>
                      <td style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>
                        <span
                          style={{
                            display: 'inline-block',
                            whiteSpace: 'nowrap',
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
                      <td style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>
                        <div style={{ fontSize: '0.78rem', color: '#334155', fontWeight: '600' }}>
                          {Number(r.related_posts_count || 0)} bài đăng
                        </div>
                        {isAbnormal && (
                          <div style={{ fontSize: '0.72rem', color: '#b45309', fontWeight: '700', marginTop: '2px' }}>
                            Cần kiểm tra bất thường
                          </div>
                        )}
                      </td>
                      <td style={{ padding: '11px 12px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'inline-flex', gap: '6px' }}>
                          <button
                            type="button"
                            onClick={() => openEdit(r)}
                            style={{
                              background: '#f8fafc',
                              color: '#0f172a',
                              border: '1px solid #cbd5e1',
                              padding: '5px 10px',
                              borderRadius: '5px',
                              fontSize: '0.76rem',
                              fontWeight: '700',
                              cursor: 'pointer',
                            }}
                          >
                            Chi tiết / Sửa
                          </button>
                          {r.boarding_house_id && (
                            <button
                              type="button"
                              onClick={() => onOpenPostByHouse(String(r.boarding_house_id))}
                              style={{
                                background: '#ffffff',
                                color: '#334155',
                                border: '1px solid #e2e8f0',
                                padding: '5px 10px',
                                borderRadius: '5px',
                                fontSize: '0.76rem',
                                fontWeight: '600',
                                cursor: 'pointer',
                              }}
                            >
                              Bài đăng
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          <PaginationBar
            currentPage={page}
            totalItems={rooms.length}
            pageSize={PAGE_SIZE}
            onPageChange={setPage}
          />
        </>
      )}

      {/* Modal Chi tiết & Sửa phòng */}
      {editingRoom && (
        <div
          onClick={() => !saving && setEditingRoom(null)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.65)',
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
              borderRadius: '12px',
              width: '100%',
              maxWidth: '460px',
              overflow: 'hidden',
              boxShadow: '0 20px 40px rgba(15, 23, 42, 0.25)',
            }}
          >
            <div style={{ padding: '16px 20px', borderBottom: '1px solid #f1f5f9', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <h4 style={{ margin: 0, fontSize: '1rem', fontWeight: '800', color: '#0f172a' }}>
                  Chi tiết & Chỉnh sửa phòng #{editingRoom.id}
                </h4>
                <div style={{ fontSize: '0.78rem', color: '#64748b', marginTop: '2px' }}>
                  {editingRoom.house_name} • Chủ trọ: {editingRoom.landlord_name}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingRoom(null)}
                style={{ background: 'none', border: 'none', fontSize: '1rem', color: '#94a3b8', cursor: 'pointer', fontWeight: '700' }}
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSave} style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', color: '#334155', marginBottom: '5px' }}>
                  Tên phòng
                </label>
                <input
                  type="text"
                  required
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  style={{ width: '100%', boxSizing: 'border-box', padding: '9px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.86rem' }}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', color: '#334155', marginBottom: '5px' }}>
                    Giá thuê (VNĐ)
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    value={editPrice}
                    onChange={(e) => setEditPrice(e.target.value)}
                    style={{ width: '100%', boxSizing: 'border-box', padding: '9px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.86rem' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', color: '#334155', marginBottom: '5px' }}>
                    Diện tích (m²)
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    value={editArea}
                    onChange={(e) => setEditArea(e.target.value)}
                    style={{ width: '100%', boxSizing: 'border-box', padding: '9px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.86rem' }}
                  />
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', color: '#334155', marginBottom: '5px' }}>
                  Trạng thái phòng
                </label>
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value)}
                  style={{ width: '100%', padding: '9px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.86rem', background: '#fff' }}
                >
                  <option value="available">Còn trống</option>
                  <option value="rented">Đã thuê</option>
                  <option value="inactive">Ngừng cho thuê</option>
                </select>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '8px', paddingTop: '12px', borderTop: '1px solid #f1f5f9' }}>
                <button
                  type="button"
                  onClick={() => setEditingRoom(null)}
                  style={{ background: '#f1f5f9', color: '#475569', border: '1px solid #e2e8f0', padding: '8px 16px', borderRadius: '6px', fontSize: '0.84rem', fontWeight: '700', cursor: 'pointer' }}
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  style={{ background: '#0f172a', color: '#ffffff', border: 'none', padding: '8px 16px', borderRadius: '6px', fontSize: '0.84rem', fontWeight: '700', cursor: 'pointer', opacity: saving ? 0.65 : 1 }}
                >
                  {saving ? 'Đang lưu...' : 'Lưu thay đổi'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
