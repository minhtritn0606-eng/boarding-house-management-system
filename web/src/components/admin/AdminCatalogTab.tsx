import { useState, useEffect } from 'react'
import { adminApi } from '../../services/api'
import { ConfirmActionModal } from './AdminShared'

interface AdminCatalogTabProps {
  onNotify: (msg: string, type?: 'success' | 'error') => void
}

type CatalogType = 'room_type' | 'amenity'

export default function AdminCatalogTab({ onNotify }: AdminCatalogTabProps) {
  const [subTab, setSubTab] = useState<CatalogType>('room_type')
  const [items, setItems] = useState<any[]>([])
  const [loading, setLoading] = useState(false)

  // Add / Edit state
  const [editingId, setEditingId] = useState<number | null>(null)
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [extraInfo, setExtraInfo] = useState('')
  const [saving, setSaving] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<{ id: number; name: string } | null>(null)
  const [deleting, setDeleting] = useState(false)

  const loadItems = async (type: CatalogType = subTab) => {
    setLoading(true)
    try {
      const res = await adminApi.getCatalogItems(type)
      setItems(res.items || [])
    } catch (err: any) {
      onNotify(err.message || 'Không thể tải danh mục hệ thống', 'error')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    setEditingId(null)
    setName('')
    setCode('')
    setExtraInfo('')
    loadItems(subTab)
  }, [subTab])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) {
      onNotify('Vui lòng nhập tên mục', 'error')
      return
    }
    setSaving(true)
    try {
      if (editingId) {
        await adminApi.updateCatalogItem(editingId, {
          categoryType: subTab,
          name: name.trim(),
          code: code.trim() || undefined,
          extraInfo: subTab === 'amenity' ? undefined : extraInfo.trim() || undefined,
          isActive: true,
        })
        onNotify('Đã cập nhật danh mục thành công')
      } else {
        await adminApi.createCatalogItem({
          categoryType: subTab,
          name: name.trim(),
          code: code.trim() || undefined,
          extraInfo: subTab === 'amenity' ? undefined : extraInfo.trim() || undefined,
        })
        onNotify('Đã thêm mục mới vào danh mục')
      }
      setEditingId(null)
      setName('')
      setCode('')
      setExtraInfo('')
      loadItems(subTab)
    } catch (err: any) {
      onNotify(err.message || 'Không thể lưu danh mục', 'error')
    } finally {
      setSaving(false)
    }
  }

  const handleEdit = (item: any) => {
    setEditingId(item.id)
    setName(item.name || '')
    setCode(item.code || '')
    const rawExtra = String(item.extra_info || '')
    const cleanedExtra = subTab === 'room_type' ? rawExtra.replace(/\s*\(\d+\s*bài đăng.*\)$/, '') : rawExtra
    setExtraInfo(cleanedExtra)
  }

  const handleConfirmDelete = async () => {
    if (!pendingDelete) return
    setDeleting(true)
    try {
      await adminApi.deleteCatalogItem(pendingDelete.id, subTab)
      onNotify(`Đã xóa "${pendingDelete.name}" khỏi danh mục`)
      setPendingDelete(null)
      loadItems(subTab)
    } catch (err: any) {
      onNotify(err.message || 'Không thể xóa mục này', 'error')
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Sub-tab selector */}
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        {[
          { id: 'room_type' as CatalogType, label: 'Danh mục phòng' },
          { id: 'amenity' as CatalogType, label: 'Danh mục tiện ích' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id)}
            style={{
              padding: '9px 16px',
              borderRadius: '8px',
              border: subTab === t.id ? '1px solid #0f172a' : '1px solid #e2e8f0',
              background: subTab === t.id ? '#0f172a' : '#ffffff',
              color: subTab === t.id ? '#ffffff' : '#334155',
              fontSize: '0.84rem',
              fontWeight: '700',
              cursor: 'pointer',
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(290px, 360px) minmax(0, 1fr)',
          gap: '18px',
          alignItems: 'start',
        }}
      >
        {/* Left: Form thêm / sửa cố định */}
        <div
          style={{
            position: 'sticky',
            top: '0',
            background: '#ffffff',
            padding: '22px',
            borderRadius: '10px',
            border: '1px solid #e2e8f0',
          }}
        >
          <h3 style={{ margin: '0 0 14px', fontSize: '0.95rem', fontWeight: '800', color: '#0f172a' }}>
            {editingId ? 'Chỉnh sửa mục danh mục' : 'Thêm mục mới'}
          </h3>
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', color: '#334155', marginBottom: '5px' }}>
                Tên hiển thị
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                style={{ width: '100%', boxSizing: 'border-box', padding: '9px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.86rem' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', color: '#334155', marginBottom: '5px' }}>
                Mã định danh (tùy chọn)
              </label>
              <input
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                style={{ width: '100%', boxSizing: 'border-box', padding: '9px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.86rem' }}
              />
            </div>

            {subTab !== 'amenity' && (
              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', color: '#334155', marginBottom: '5px' }}>
                  Mô tả ngắn
                </label>
                <textarea
                  rows={2}
                  value={extraInfo}
                  onChange={(e) => setExtraInfo(e.target.value)}
                  style={{ width: '100%', boxSizing: 'border-box', padding: '9px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.86rem', fontFamily: 'inherit' }}
                />
              </div>
            )}

            <div style={{ display: 'flex', gap: '8px', marginTop: '4px' }}>
              <button
                type="submit"
                disabled={saving}
                style={{ flex: 1, background: '#0f172a', color: '#ffffff', border: 'none', padding: '10px 14px', borderRadius: '6px', fontSize: '0.84rem', fontWeight: '700', cursor: 'pointer' }}
              >
                {saving ? 'Đang lưu...' : editingId ? 'Cập nhật' : 'Thêm vào danh mục'}
              </button>
              {editingId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(null)
                    setName('')
                    setCode('')
                    setExtraInfo('')
                  }}
                  style={{ background: '#f1f5f9', color: '#475569', border: '1px solid #e2e8f0', padding: '10px 14px', borderRadius: '6px', fontSize: '0.84rem', fontWeight: '700', cursor: 'pointer' }}
                >
                  Hủy
                </button>
              )}
            </div>
          </form>
        </div>

        {/* Right: Danh sách cuộn độc lập */}
        <div
          style={{
            background: '#ffffff',
            borderRadius: '10px',
            border: '1px solid #e2e8f0',
            display: 'flex',
            flexDirection: 'column',
            maxHeight: 'calc(100vh - 190px)',
            overflow: 'hidden',
          }}
        >
          <div style={{ padding: '18px 22px 14px', borderBottom: '1px solid #f1f5f9', flexShrink: 0 }}>
            <h3 style={{ margin: 0, fontSize: '0.95rem', fontWeight: '800', color: '#0f172a' }}>
              Danh sách hiện có ({items.length})
            </h3>
          </div>

          {loading ? (
            <div style={{ textAlign: 'center', padding: '36px', color: '#64748b' }}>Đang tải danh mục...</div>
          ) : items.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '36px', color: '#94a3b8' }}>Chưa có dữ liệu</div>
          ) : (
            <div style={{ overflowY: 'auto', overflowX: 'auto', flex: 1 }}>
              <table style={{ width: '100%', tableLayout: 'fixed', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.84rem' }}>
                <colgroup>
                  <col style={{ width: '34%' }} />
                  <col style={{ width: '44%' }} />
                  <col style={{ width: '22%' }} />
                </colgroup>
                <thead>
                  <tr style={{ background: '#f8fafc', borderBottom: '2px solid #e2e8f0', color: '#475569', position: 'sticky', top: 0, zIndex: 2 }}>
                    <th style={{ padding: '11px 16px', whiteSpace: 'nowrap', background: '#f8fafc' }}>Tên mục</th>
                    <th style={{ padding: '11px 12px', background: '#f8fafc' }}>
                      {subTab === 'amenity' ? 'Thống kê sử dụng (CSDL)' : 'Mô tả & Thống kê'}
                    </th>
                    <th style={{ padding: '11px 16px', textAlign: 'right', whiteSpace: 'nowrap', background: '#f8fafc' }}>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <tr key={item.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '11px 16px' }}>
                        <div style={{ fontWeight: '700', color: '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.name}</div>
                        {item.code && <div style={{ fontSize: '0.73rem', color: '#94a3b8', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.code}</div>}
                      </td>
                      <td style={{ padding: '11px 12px', color: '#64748b', fontSize: '0.78rem', lineHeight: 1.45 }}>
                        {item.extra_info || '—'}
                      </td>
                      <td style={{ padding: '11px 16px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'inline-flex', gap: '6px' }}>
                          <button
                            type="button"
                            onClick={() => handleEdit(item)}
                            style={{ background: '#f8fafc', color: '#334155', border: '1px solid #e2e8f0', padding: '4px 10px', borderRadius: '5px', fontSize: '0.76rem', fontWeight: '700', cursor: 'pointer' }}
                          >
                            Sửa
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingDelete({ id: item.id, name: item.name })}
                            style={{ background: '#fef2f2', color: '#dc2626', border: '1px solid #fecaca', padding: '4px 10px', borderRadius: '5px', fontSize: '0.76rem', fontWeight: '700', cursor: 'pointer' }}
                          >
                            Xóa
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
      </div>

      <ConfirmActionModal
        open={Boolean(pendingDelete)}
        title="Xác nhận xóa mục danh mục"
        message={`Bạn có chắc chắn muốn xóa "${pendingDelete?.name || ''}" khỏi cơ sở dữ liệu không? Thao tác này không thể hoàn tác.`}
        confirmLabel="Xóa mục này"
        tone="danger"
        loading={deleting}
        onCancel={() => setPendingDelete(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  )
}
