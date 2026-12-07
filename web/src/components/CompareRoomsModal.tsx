import { useEffect, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { useRooms } from '../context/RoomContext'
import { useSavedRooms } from '../context/SavedRoomsContext'

function getRoomTypeLabel(type?: string) {
  switch (type) {
    case 'private':
      return 'Phòng đơn'
    case 'shared':
      return 'Phòng đôi / Ở ghép'
    case 'studio':
      return 'Studio / Căn hộ mini'
    default:
      return type || 'Phòng trọ'
  }
}

export function CompareFloatingBar() {
  const { rooms } = useRooms()
  const { compareIds, removeCompare, clearCompare, openCompare } = useSavedRooms()

  const selectedRooms = useMemo(
    () => compareIds.map((id) => rooms.find((r) => r.id === id)).filter(Boolean),
    [compareIds, rooms]
  )

  if (selectedRooms.length === 0) return null

  return (
    <div className="compare-dock" role="region" aria-label="Thanh so sánh phòng">
      <div className="compare-dock-items">
        <span className="compare-dock-label">So sánh ({selectedRooms.length}/3):</span>
        {selectedRooms.map((room) => (
          <span key={room!.id} className="compare-dock-chip">
            <span className="compare-dock-chip-title">{room!.title}</span>
            <button
              type="button"
              onClick={() => removeCompare(room!.id)}
              aria-label={`Bỏ ${room!.title} khỏi so sánh`}
            >
              ✕
            </button>
          </span>
        ))}
      </div>

      <div className="compare-dock-actions">
        <button
          type="button"
          className="compare-dock-clear"
          onClick={clearCompare}
        >
          Xóa chọn
        </button>
        <button
          type="button"
          className="compare-dock-btn"
          disabled={selectedRooms.length < 2}
          onClick={openCompare}
          title={selectedRooms.length < 2 ? 'Chọn ít nhất 2 phòng để so sánh' : 'So sánh các phòng đã chọn'}
        >
          So sánh ngay
        </button>
      </div>
    </div>
  )
}

export default function CompareRoomsModal() {
  const { rooms } = useRooms()
  const { compareIds, isCompareOpen, closeCompare, removeCompare } = useSavedRooms()

  useEffect(() => {
    if (!isCompareOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeCompare()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isCompareOpen, closeCompare])

  const selectedRooms = useMemo(
    () => compareIds.map((id) => rooms.find((r) => r.id === id)).filter((r): r is NonNullable<typeof r> => Boolean(r)),
    [compareIds, rooms]
  )

  if (!isCompareOpen || selectedRooms.length < 2) return null

  const minPrice = Math.min(...selectedRooms.map((r) => Number(r.price) || Infinity))
  const maxArea = Math.max(...selectedRooms.map((r) => Number(r.area) || 0))

  return (
    <div className="compare-modal-backdrop" onClick={closeCompare} role="dialog" aria-modal="true">
      <div className="compare-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="compare-modal-head">
          <div>
            <h3>So sánh nhanh phòng trọ</h3>
            <p>Đối chiếu giá thuê, diện tích, khu vực và tiện ích của {selectedRooms.length} phòng bạn đã chọn</p>
          </div>
          <button type="button" className="compare-modal-close" onClick={closeCompare} aria-label="Đóng">
            ✕
          </button>
        </div>

        <div className="compare-table-wrap">
          <table className="compare-table">
            <thead>
              <tr>
                <th className="compare-col-label">Tiêu chí</th>
                {selectedRooms.map((room) => (
                  <th key={room.id} className="compare-col-room">
                    <div className="compare-room-head">
                      <img
                        src={
                          room.images?.[0] ||
                          'https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?auto=format&fit=crop&w=600&q=80'
                        }
                        alt={room.title}
                      />
                      <Link to={`/rooms/${room.id}`} onClick={closeCompare} className="compare-room-title">
                        {room.title}
                      </Link>
                      <button
                        type="button"
                        className="compare-room-remove"
                        onClick={() => removeCompare(room.id)}
                      >
                        Bỏ chọn
                      </button>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="compare-row-label">Giá thuê / tháng</td>
                {selectedRooms.map((room) => (
                  <td key={room.id}>
                    <strong className={Number(room.price) === minPrice ? 'compare-best-value' : ''}>
                      {Number(room.price).toLocaleString('vi-VN')} ₫
                    </strong>
                    {Number(room.price) === minPrice && (
                      <span className="compare-best-tag">Giá tốt nhất</span>
                    )}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="compare-row-label">Diện tích</td>
                {selectedRooms.map((room) => (
                  <td key={room.id}>
                    <strong className={room.area && Number(room.area) === maxArea ? 'compare-best-value' : ''}>
                      {room.area ? `${room.area} m²` : 'Chưa cập nhật'}
                    </strong>
                    {room.area && Number(room.area) === maxArea && maxArea > 0 && (
                      <span className="compare-best-tag">Rộng nhất</span>
                    )}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="compare-row-label">Khu vực</td>
                {selectedRooms.map((room) => (
                  <td key={room.id}>{room.district || room.city || 'Đà Nẵng'}</td>
                ))}
              </tr>
              <tr>
                <td className="compare-row-label">Địa chỉ</td>
                {selectedRooms.map((room) => (
                  <td key={room.id} style={{ fontSize: '0.82rem', color: '#475569' }}>
                    {room.address || 'Chưa cập nhật'}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="compare-row-label">Loại phòng</td>
                {selectedRooms.map((room) => (
                  <td key={room.id}>{getRoomTypeLabel(room.roomType)}</td>
                ))}
              </tr>
              <tr>
                <td className="compare-row-label">Trạng thái</td>
                {selectedRooms.map((room) => (
                  <td key={room.id}>
                    <span className={`compare-status-pill ${room.status === 'rented' ? 'is-rented' : 'is-available'}`}>
                      {room.status === 'rented' ? 'Đã thuê' : 'Còn phòng'}
                    </span>
                  </td>
                ))}
              </tr>
              <tr>
                <td className="compare-row-label">Tiện ích</td>
                {selectedRooms.map((room) => (
                  <td key={room.id}>
                    {room.amenities && room.amenities.length > 0 ? (
                      <div className="compare-amenities-list">
                        {room.amenities.map((a) => (
                          <span key={a} className="compare-amenity-chip">
                            {a}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span style={{ color: '#94a3b8' }}>Chưa cập nhật</span>
                    )}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="compare-row-label">Thao tác</td>
                {selectedRooms.map((room) => (
                  <td key={room.id}>
                    <Link
                      to={`/rooms/${room.id}`}
                      onClick={closeCompare}
                      className="compare-detail-link"
                    >
                      Xem chi tiết phòng
                    </Link>
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
