import { Link } from 'react-router-dom'
import type { Room } from '../types/room'
import { useSavedRooms } from '../context/SavedRoomsContext'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { resolveRoomTypeLabel, useRoomTypes } from '../utils/roomTypes'

interface RoomCardProps {
  room: Room
}

export function RoomCardSkeleton() {
  return (
    <article className="room-card-item room-card-skeleton" aria-hidden="true">
      <div className="room-card-thumb skeleton-block" />
      <div className="room-card-content">
        <div className="skeleton-line skeleton-title" />
        <div className="room-card-pricing-row">
          <div className="skeleton-line skeleton-price" />
          <div className="skeleton-line skeleton-area" />
        </div>
        <div className="skeleton-line skeleton-address" />
        <div className="room-card-amenities">
          <span className="skeleton-chip" />
          <span className="skeleton-chip" />
        </div>
        <div className="room-card-footer">
          <div className="skeleton-line skeleton-date" />
          <div className="skeleton-btn" />
        </div>
      </div>
    </article>
  )
}

export default function RoomCard({ room }: RoomCardProps) {
  const { isSaved, toggleSave, isCompared, toggleCompare } = useSavedRooms()
  const { user, isAuthenticated } = useAuth()
  const { showToast } = useToast()
  const roomTypes = useRoomTypes()
  const isAdmin = isAuthenticated && user?.role === 'admin'
  const saved = isSaved(room.id)
  const compared = isCompared(room.id)

  const handleToggleSave = (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const nowSaved = toggleSave(room.id)
    showToast({
      type: nowSaved ? 'success' : 'info',
      title: nowSaved ? 'Đã lưu phòng yêu thích' : 'Đã bỏ lưu phòng',
      message: room.title,
    })
  }

  const handleToggleCompare = (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const res = toggleCompare(room.id)
    if (res.limitReached) {
      showToast({
        type: 'warning',
        title: 'Tối đa 3 phòng so sánh',
        message: 'Vui lòng bỏ bớt 1 phòng ở thanh so sánh bên dưới trước khi chọn thêm.',
      })
    }
  }
  // Format posted date (YYYY-MM-DD -> DD/MM/YYYY)
  const formatDate = (dateStr?: string) => {
    if (!dateStr) return 'Mới đăng'
    try {
      const parts = dateStr.split('-')
      if (parts.length === 3) {
        return `${parts[2]}/${parts[1]}/${parts[0]}`
      }
      return dateStr
    } catch {
      return dateStr
    }
  }

  const displayedAmenities = room.amenities?.slice(0, 3) || []
  const remainingCount = (room.amenities?.length || 0) - displayedAmenities.length

  const getRoomTypeLabel = (type: string) => resolveRoomTypeLabel(type, roomTypes)

  // Định dạng địa chỉ kèm Quận/Huyện: "Số nhà/tên đường, Quận/Huyện" (VD: "26 Lê Trung Đình, Ngũ Hành Sơn")
  const getDisplayAddress = () => {
    const rawAddress = (room.address || '').trim()
    const district = (room.district || '').trim()

    if (!rawAddress) {
      return district || room.city || 'Chưa cập nhật'
    }

    // Viết hoa chữ cái đầu cho từng từ (VD: "26 lê trung đình" -> "26 Lê Trung Đình")
    const cleanAddress = rawAddress
      .split(' ')
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ')

    if (!district) {
      return cleanAddress
    }

    // Kiểm tra xem trong địa chỉ đã có tên quận hay chưa để tránh lặp lại
    const lowerAddress = cleanAddress.toLowerCase()
    const lowerDistrict = district.toLowerCase()
    const cleanDistrictName = district.replace(/^(quận|huyện|q\.)\s+/i, '').trim()
    const lowerCleanDistrict = cleanDistrictName.toLowerCase()

    if (lowerAddress.includes(lowerDistrict) || lowerAddress.includes(lowerCleanDistrict)) {
      return cleanAddress
    }

    return `${cleanAddress}, ${district}`
  }

  const thumbnail =
    room.images?.[0] ||
    'https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?auto=format&fit=crop&w=800&q=80'

  return (
    <article className="room-card-item">
      {/* 1. Ảnh đại diện & 7. Trạng thái phòng */}
      <div className="room-card-thumb">
        <Link to={`/rooms/${room.id}`} className="room-card-image-link" tabIndex={-1}>
          <img src={thumbnail} alt={room.title} loading="lazy" />
        </Link>
        {room.roomType && (
          <div className="room-badge-group">
            <span className="room-type-badge">{getRoomTypeLabel(room.roomType)}</span>
          </div>
        )}

        {!isAdmin && (
          <div className="room-card-quick-actions">
          <button
            type="button"
            className={`room-quick-btn ${compared ? 'is-active' : ''}`}
            onClick={handleToggleCompare}
            title={compared ? 'Bỏ khỏi so sánh' : 'Thêm vào so sánh'}
            aria-label={compared ? 'Bỏ khỏi so sánh' : 'Thêm vào so sánh'}
          >
            {compared ? 'Đã chọn' : 'So sánh'}
          </button>
          <button
            type="button"
            className={`room-quick-heart ${saved ? 'is-saved' : ''}`}
            onClick={handleToggleSave}
            title={saved ? 'Bỏ lưu phòng' : 'Lưu phòng yêu thích'}
            aria-label={saved ? 'Bỏ lưu phòng' : 'Lưu phòng yêu thích'}
          >
            <svg
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill={saved ? 'currentColor' : 'none'}
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
            </svg>
          </button>
          </div>
        )}
      </div>

      <div className="room-card-content">
        {/* 2. Tên phòng */}
        <h3 className="room-card-title" title={room.title}>
          <Link to={`/rooms/${room.id}`}>{room.title}</Link>
        </h3>

        {/* 3. Giá thuê & 4. Diện tích */}
        <div className="room-card-pricing-row">
          <div className="room-card-price">
            <span className="price-amount">{room.price.toLocaleString('vi-VN')}₫</span>
            <span className="price-period">/tháng</span>
          </div>
          {room.area ? (
            <div className="room-card-area">
              <span>{room.area} m²</span>
            </div>
          ) : null}
        </div>

        {/* 5. Địa chỉ: Số nhà & Quận/Huyện */}
        <div
          className="room-card-address"
          title={`${room.address}${
            room.district && !room.address.toLowerCase().includes(room.district.toLowerCase())
              ? `, ${room.district}`
              : ''
          }${room.city ? `, ${room.city}` : ''}`}
        >
          <span className="address-text">{getDisplayAddress()}</span>
        </div>

        {/* 6. Một số tiện nghi */}
        {displayedAmenities.length > 0 && (
          <div className="room-card-amenities">
            {displayedAmenities.map((amenity, idx) => (
              <span key={idx} className="amenity-chip">
                {amenity}
              </span>
            ))}
            {remainingCount > 0 && (
              <span className="amenity-chip more">+{remainingCount}</span>
            )}
          </div>
        )}

        {/* 8. Thời gian đăng & 9. Nút xem chi tiết */}
        <div className="room-card-footer">
          <div className="room-card-date" title="Thời gian đăng">
            <span>{formatDate(room.postedDate)}</span>
          </div>
          <Link to={`/rooms/${room.id}`} className="room-card-btn">
            Xem chi tiết
          </Link>
        </div>
      </div>
    </article>
  )
}
