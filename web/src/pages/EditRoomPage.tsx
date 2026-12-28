import { useState, useEffect, useRef } from 'react'
import { useNavigate, useParams, Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useRooms } from '../context/RoomContext'
import { useToast } from '../context/ToastContext'
import { roomApi } from '../services/api'
import LocationPicker from '../components/LocationPicker'
import { compressImageFile } from '../utils/imageCompressor'

const DEFAULT_AMENITIES = [
  'Wifi tốc độ cao',
  'Điều hòa',
  'Máy giặt',
  'Bình nóng lạnh',
  'Nhà vệ sinh riêng',
  'Tủ lạnh',
  'Gác lửng',
  'Chỗ để xe',
  'Ban công',
  'Thang máy',
  'Giờ giấc tự do',
  'Bếp nấu ăn',
  'Camera an ninh',
  'Bảo vệ 24/7',
  'Khóa vân tay',
  'Không chung chủ',
  'Tủ quần áo',
  'Giường nệm',
  'Bàn làm việc',
  'Cửa sổ',
  'Nuôi thú cưng',
  'Sân phơi',
  'Tủ bếp',
  'Tivi',
]

const DEFAULT_ROOM_TYPES = [
  { code: 'private', name: 'Phòng trọ', description: 'Phòng trọ khép kín tiêu chuẩn' },
  { code: 'studio', name: 'Căn hộ mini', description: 'Căn hộ mini đầy đủ nội thất' },
  { code: 'house', name: 'Nhà nguyên căn', description: 'Nhà nguyên căn cho gia đình hoặc nhóm' },
  { code: 'shared', name: 'Phòng ở ghép', description: 'Phòng ở ghép tiết kiệm cho sinh viên' },
]

export default function EditRoomPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { user, isAuthenticated } = useAuth()
  const { rooms, updateRoom, isLoading: isContextLoading } = useRooms()
  const { showToast } = useToast()
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [directRoom, setDirectRoom] = useState<any>(null)
  const [isDirectLoading, setIsDirectLoading] = useState(false)

  const contextRoom = rooms.find((r) => String(r.id) === String(id))
  const room = contextRoom || directRoom

  const [title, setTitle] = useState('')
  const [city, setCity] = useState('Đà Nẵng')
  const [district, setDistrict] = useState('')
  const [address, setAddress] = useState('')
  const [price, setPrice] = useState('')
  const [area, setArea] = useState('')
  const [roomType, setRoomType] = useState<string>('private')
  const [availableRoomTypes, setAvailableRoomTypes] = useState(DEFAULT_ROOM_TYPES)
  const [status, setStatus] = useState<'available' | 'rented'>('available')
  const [latitude, setLatitude] = useState<number | undefined>(undefined)
  const [longitude, setLongitude] = useState<number | undefined>(undefined)
  const [amenities, setAmenities] = useState<string[]>([])
  const [availableAmenities, setAvailableAmenities] = useState<string[]>(DEFAULT_AMENITIES)
  const [images, setImages] = useState<string[]>([])
  const [description, setDescription] = useState('')
  const [ownerName, setOwnerName] = useState('')
  const [contactPhone, setContactPhone] = useState('')
  const [error, setError] = useState('')
  const [successMsg, setSuccessMsg] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isDragging, setIsDragging] = useState(false)

  useEffect(() => {
    if (!contextRoom && id) {
      setIsDirectLoading(true)
      roomApi
        .getRoomDetails(id)
        .then((res) => {
          const found = res?.room || res?.post
          if (found) {
            setDirectRoom(found)
          }
        })
        .catch((err) => {
          console.warn('Lỗi tải phòng từ CSDL:', err.message)
        })
        .finally(() => {
          setIsDirectLoading(false)
        })
    }
  }, [id, contextRoom])

  useEffect(() => {
    roomApi
      .getAmenities()
      .then((res) => {
        const names = (res?.amenities || [])
          .map((a: any) => String(a?.name || '').trim())
          .filter(Boolean)
        if (names.length > 0) setAvailableAmenities(names)
      })
      .catch(() => {})

    roomApi
      .getRoomTypes()
      .then((res) => {
        const list = (res?.roomTypes || []).filter((rt) => rt.code && rt.name)
        if (list.length > 0) {
          setAvailableRoomTypes(
            list.map((rt) => ({ code: rt.code, name: rt.name, description: rt.description || '' }))
          )
        }
      })
      .catch(() => {})
  }, [])

  const isUnapproved =
    room?.status === 'pending' ||
    room?.status === 'rejected' ||
    room?.status === 'needs_revision' ||
    room?.status === 'needs_review' ||
    room?.status === 'hidden' ||
    room?.status === 'expired' ||
    (room as any)?.aiReviewStatus === 'pending_review' ||
    (room as any)?.aiReviewStatus === 'rejected'

  const isResubmitting =
    room?.status === 'needs_revision' ||
    room?.status === 'rejected' ||
    room?.status === 'needs_review'

  // Điền dữ liệu ban đầu từ phòng cần chỉnh sửa
  useEffect(() => {
    if (room) {
      setTitle(room.title || '')
      setCity(room.city || 'Đà Nẵng')
      setDistrict(room.district || '')
      setAddress(room.address || '')
      setPrice(String(room.price || ''))
      setArea(String(room.area || ''))
      setRoomType((room.roomType as any) || 'private')
      setStatus(room.status === 'rented' ? 'rented' : 'available')
      setLatitude(room.latitude)
      setLongitude(room.longitude)
      setAmenities(room.amenities || [])
      setImages(room.images && room.images.length > 0 ? room.images : [])
      setDescription(room.description || '')
      setOwnerName(room.ownerName || user?.name || '')
      setContactPhone(room.contact || user?.phone || '')
    }
  }, [room, user])

  if (!isAuthenticated) {
    return (
      <div className="auth-required-box">
        <div className="auth-required-content">
          <h2>Yêu cầu Đăng nhập</h2>
          <p>Bạn cần đăng nhập tài khoản chủ trọ để thực hiện chỉnh sửa bài đăng.</p>
          <div className="auth-required-actions">
            <Link
              to="/login"
              state={{ from: { pathname: `/rooms/${id}/edit` } }}
              className="btn-primary"
            >
              Đăng nhập ngay
            </Link>
            <Link to="/" className="btn-secondary">
              Về Trang chủ
            </Link>
          </div>
        </div>
      </div>
    )
  }

  if (isContextLoading || isDirectLoading) {
    return (
      <div className="empty-state" style={{ minHeight: '350px' }}>
        <h3>Đang tải dữ liệu bài đăng từ CSDL...</h3>
        <p>Vui lòng chờ trong giây lát.</p>
      </div>
    )
  }

  if (!room) {
    return (
      <div className="empty-state">
        <h3>Không tìm thấy bài đăng phòng trọ</h3>
        <p>Phòng này có thể đã bị xóa hoặc không tồn tại trong CSDL.</p>
        <Link to="/my-rooms" className="btn-primary" style={{ display: 'inline-block', marginTop: '12px' }}>
          Về danh sách phòng của tôi
        </Link>
      </div>
    )
  }

  const canEditRoom = Boolean(
    user &&
      (user.role === 'admin' ||
        (room.ownerEmail && user.email.toLowerCase() === room.ownerEmail.toLowerCase()))
  )

  if (!canEditRoom) {
    return (
      <div className="empty-state">
        <h3>Bạn không có quyền chỉnh sửa bài đăng này</h3>
        <p>Chỉ chủ bài đăng hoặc Quản trị viên mới có thể cập nhật nội dung bài đăng.</p>
        <Link to={`/rooms/${room.id}`} className="btn-primary" style={{ display: 'inline-block', marginTop: '12px' }}>
          Quay lại chi tiết phòng
        </Link>
      </div>
    )
  }

  const handleToggleAmenity = (item: string) => {
    setAmenities((prev) =>
      prev.includes(item) ? prev.filter((a) => a !== item) : [...prev, item]
    )
  }

  // Handle file uploads from device
  const processFiles = async (files: FileList | File[]) => {
    setError('')
    const fileArray = Array.from(files)
    const validImageFiles = fileArray.filter((file) => file.type.startsWith('image/'))

    if (validImageFiles.length === 0) {
      setError('Vui lòng chọn tệp định dạng hình ảnh (JPG, PNG, WEBP...)')
      return
    }

    if (images.length + validImageFiles.length > 10) {
      setError('Tối đa 10 ảnh cho mỗi phòng')
      return
    }

    try {
      const compressedList = await Promise.all(
        validImageFiles.map((file) => compressImageFile(file))
      )
      const validResults = compressedList.filter(Boolean)
      if (validResults.length > 0) {
        setImages((prev) => [...prev, ...validResults].slice(0, 10))
      }
    } catch (err) {
      console.error('Lỗi khi nén ảnh:', err)
      setError('Không thể xử lý hình ảnh được chọn. Vui lòng thử lại.')
    }
  }

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      processFiles(e.target.files)
      e.target.value = ''
    }
  }

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(true)
  }

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(false)
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(false)
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      processFiles(e.dataTransfer.files)
    }
  }

  const handleRemoveImage = (indexToRemove: number) => {
    setImages((prev) => prev.filter((_, idx) => idx !== indexToRemove))
  }

  const handleSetPrimaryImage = (index: number) => {
    if (index === 0) return
    setImages((prev) => {
      const selected = prev[index]
      const rest = prev.filter((_, idx) => idx !== index)
      return [selected, ...rest]
    })
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setSuccessMsg('')

    if (!title.trim() || !address.trim() || !price || !area) {
      setError('Vui lòng điền đầy đủ các thông tin bắt buộc (*)')
      return
    }

    const numPrice = Number(price)
    const numArea = Number(area)

    if (isNaN(numPrice) || numPrice <= 0) {
      setError('Giá thuê phải là một số hợp lệ lớn hơn 0')
      return
    }

    if (isNaN(numArea) || numArea <= 0) {
      setError('Diện tích phải là một số hợp lệ lớn hơn 0')
      return
    }

    if (images.length === 0) {
      setError('Vui lòng tải lên ít nhất 1 hình ảnh cho phòng trọ')
      return
    }

    setIsSubmitting(true)

    try {
      const updated = await updateRoom(room.id, {
        title: title.trim(),
        city,
        district: district.trim() || undefined,
        address: address.trim(),
        price: numPrice,
        area: numArea,
        roomType,
        status: isUnapproved ? room.status : status,
        latitude,
        longitude,
        amenities,
        images,
        description: description.trim() || 'Phòng sạch đẹp, thoáng mát, khu vực an ninh tốt.',
        contact: contactPhone.trim() || user?.phone || '',
        ownerName: ownerName.trim() || user?.name || 'Chủ trọ',
      })

      if (updated?.status === 'pending' || (updated as any)?.aiReviewStatus === 'pending_review') {
        showToast({
          type: 'warning',
          title: 'Chờ Quản Trị Viên Duyệt',
          message: 'Bạn đã lưu thay đổi. Hệ thống AI phát hiện bài đăng cần quản trị viên kiểm tra trước khi hiển thị công khai.',
          duration: 6000,
        })
        setIsSubmitting(false)
        navigate('/my-rooms')
        return
      } else if (updated?.status === 'rejected' || (updated as any)?.aiReviewStatus === 'rejected') {
        showToast({
          type: 'error',
          title: 'Bài Đăng Bị Tạm Dừng',
          message: 'Nội dung sau khi chỉnh sửa bị phát hiện nghi vấn vi phạm (phá giá hoặc trùng lặp). Vui lòng kiểm tra lại.',
          duration: 6000,
        })
        setIsSubmitting(false)
        navigate('/my-rooms')
        return
      }

      setSuccessMsg('Đã cập nhật bài đăng thành công!')
      showToast({
        type: 'success',
        title: 'Cập nhật thành công',
        message: 'Thông tin bài đăng phòng trọ đã được lưu và kiểm duyệt hợp lệ!',
        duration: 3500,
      })
      setTimeout(() => {
        navigate(`/rooms/${room.id}`)
      }, 800)
    } catch (err: any) {
      const msg = err?.message || 'Có lỗi xảy ra khi cập nhật bài đăng. Vui lòng thử lại.'
      setError(msg)
      showToast({
        type: 'error',
        title: 'Cập nhật thất bại',
        message: msg,
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="create-room-container">
      <div className="create-room-header">
        <Link to="/my-rooms" className="back-link">
          Quay lại Quản lý tin đăng
        </Link>
        <h1>Chỉnh Sửa Bài Đăng Phòng Trọ</h1>
      </div>

      {isResubmitting && (
        <div
          style={{
            background: '#fffbeb',
            border: '1px solid #fde68a',
            borderLeft: '4px solid #d97706',
            borderRadius: '10px',
            padding: '14px 18px',
            marginBottom: '18px',
            color: '#92400e',
            fontSize: '0.88rem',
            lineHeight: 1.5,
          }}
        >
          <div style={{ fontWeight: '700', marginBottom: '4px' }}>
            {room?.status === 'needs_revision'
              ? 'Bài đăng đang có yêu cầu chỉnh sửa từ Quản trị viên'
              : room?.status === 'rejected'
              ? 'Bài đăng trước đó đã bị từ chối phê duyệt'
              : 'Bài đăng đang trong trạng thái Cần xem xét'}
          </div>
          {(room as any)?.aiSummary && (
            <div style={{ marginBottom: '4px' }}>
              <strong>Nội dung ghi chú:</strong> {(room as any).aiSummary}
            </div>
          )}
          <div style={{ fontSize: '0.82rem', color: '#b45309' }}>
            Sau khi bạn cập nhật thông tin và bấm lưu, bài đăng sẽ tự động được gửi duyệt lại cho Quản trị viên.
          </div>
        </div>
      )}

      {error && <div className="auth-alert error">{error}</div>}
      {successMsg && <div className="auth-alert success" style={{ background: '#ecfdf5', color: '#065f46', border: '1px solid #a7f3d0' }}>{successMsg}</div>}

      <form onSubmit={handleSubmit} className="create-room-form">
        {/* Section 1: Thông tin cơ bản */}
        <section className="form-section">
          <h3 className="section-title">
            <span className="step-num">1</span> Thông tin cơ bản
          </h3>

          <div className="form-group">
            <label htmlFor="room-title">Tiêu đề bài đăng</label>
            <input
              id="room-title"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div className="form-group">
            <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span>Loại phòng</span>
            </label>
            <div className="room-type-cards-grid">
              {availableRoomTypes.map((rt) => (
                <div
                  key={rt.code}
                  className={`room-type-card ${roomType === rt.code ? 'selected' : ''}`}
                  onClick={() => setRoomType(rt.code)}
                  role="button"
                  tabIndex={0}
                >
                  <div className="room-type-card-header">
                    <span className="room-type-title">{rt.name}</span>
                    <span className="room-type-radio-circle"></span>
                  </div>
                  {rt.description && <div className="room-type-desc">{rt.description}</div>}
                </div>
              ))}
            </div>
          </div>

          <div className="form-row-2">
            <div className="form-group">
              <label htmlFor="room-price">Giá thuê (VNĐ/tháng)</label>
              <input
                id="room-price"
                type="number"
                required
                min={100000}
                step={50000}
                value={price}
                onChange={(e) => setPrice(e.target.value)}
              />
            </div>

            <div className="form-group">
              <label htmlFor="room-area">Diện tích (m²)</label>
              <input
                id="room-area"
                type="number"
                required
                min={5}
                max={300}
                step={1}
                value={area}
                onChange={(e) => setArea(e.target.value)}
              />
            </div>
          </div>
        </section>

        {/* Section 2: Vị trí & Địa chỉ */}
        <section className="form-section">
          <h3 className="section-title">
            <span className="step-num">2</span> Vị trí & Địa chỉ (Đà Nẵng)
          </h3>

          <div className="form-row-2">
            <div className="form-group">
              <label htmlFor="room-district">Quận / Huyện</label>
              <select
                id="room-district"
                required
                value={district}
                onChange={(e) => setDistrict(e.target.value)}
              >
                <option value="">Chọn Quận / Huyện</option>
                <option value="Hải Châu">Quận Hải Châu</option>
                <option value="Thanh Khê">Quận Thanh Khê</option>
                <option value="Sơn Trà">Quận Sơn Trà</option>
                <option value="Ngũ Hành Sơn">Quận Ngũ Hành Sơn</option>
                <option value="Liên Chiểu">Quận Liên Chiểu</option>
                <option value="Cẩm Lệ">Quận Cẩm Lệ</option>
                <option value="Hòa Vang">Huyện Hòa Vang</option>
              </select>
            </div>

            <div className="form-group">
              <label htmlFor="room-address">Địa chỉ chi tiết (Số nhà, tên đường)</label>
              <input
                id="room-address"
                type="text"
                required
                value={address}
                onChange={(e) => setAddress(e.target.value)}
              />
            </div>
          </div>

          <LocationPicker
            address={address}
            district={district}
            city={city}
            latitude={latitude}
            longitude={longitude}
            onChange={(coords) => {
              setLatitude(coords?.latitude)
              setLongitude(coords?.longitude)
            }}
          />
        </section>

        {/* Section 3: Tiện nghi */}
        <section className="form-section">
          <h3 className="section-title">
            <span className="step-num">3</span> Tiện nghi có sẵn trong phòng
          </h3>

          <div className="amenities-checkbox-grid">
            {availableAmenities.map((item) => {
              const isChecked = amenities.includes(item)
              return (
                <label
                  key={item}
                  className={`amenity-checkbox-card ${isChecked ? 'checked' : ''}`}
                >
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onChange={() => handleToggleAmenity(item)}
                  />
                  <span>{item}</span>
                </label>
              )
            })}
          </div>
        </section>

        {/* Section 4: Hình ảnh & Mô tả phòng */}
        <section className="form-section">
          <h3 className="section-title">
            <span className="step-num">4</span> Hình ảnh & Mô tả phòng ({images.length}/10)
          </h3>

          <div className="image-upload-wrapper">
            <label className="field-label">
              Tải ảnh từ thiết bị (tối đa 10 ảnh)
            </label>

            {/* Hidden File Input */}
            <input
              type="file"
              ref={fileInputRef}
              accept="image/*"
              multiple
              onChange={handleFileChange}
              style={{ display: 'none' }}
              id="device-file-input"
            />

            {/* Drag and Drop Zone */}
            <div
              className={`upload-drop-zone ${isDragging ? 'dragging' : ''}`}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
            >
              <div className="upload-instructions" style={{ fontWeight: 600, color: '#1e293b' }}>
                Nhấn để chọn ảnh từ máy tính/điện thoại hoặc kéo thả ảnh vào đây
              </div>
              <p className="upload-hint" style={{ marginTop: '4px' }}>
                Định dạng JPG, PNG, WEBP (Tối đa 10 ảnh, dung lượng ≤ 5MB/ảnh)
              </p>
            </div>

            {/* Uploaded Images Gallery */}
            {images.length > 0 && (
              <div className="uploaded-gallery-box">
                <div className="gallery-header">
                  <span>
                    Đã tải lên <strong>{images.length}</strong> ảnh:
                  </span>
                  <span className="gallery-note">
                    (Ảnh đầu tiên sẽ là Ảnh đại diện của bài đăng)
                  </span>
                </div>

                <div className="uploaded-image-grid">
                  {images.map((imgSrc, idx) => (
                    <div
                      key={idx}
                      className={`uploaded-image-card ${idx === 0 ? 'is-primary' : ''}`}
                    >
                      <img src={imgSrc} alt={`Room upload ${idx + 1}`} />

                      {idx === 0 ? (
                        <span className="primary-badge">Ảnh đại diện</span>
                      ) : (
                        <button
                          type="button"
                          className="btn-make-primary"
                          onClick={() => handleSetPrimaryImage(idx)}
                          title="Đặt làm ảnh đại diện chính"
                        >
                          Đặt làm ảnh chính
                        </button>
                      )}

                      <button
                        type="button"
                        className="btn-remove-image"
                        onClick={() => handleRemoveImage(idx)}
                        title="Xóa ảnh này"
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="form-group" style={{ marginTop: '16px' }}>
            <label htmlFor="room-desc">Mô tả chi tiết phòng trọ</label>
            <textarea
              id="room-desc"
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
        </section>

        {/* Section 5: Thông tin liên hệ */}
        <section className="form-section">
          <h3 className="section-title">
            <span className="step-num">5</span> Thông tin liên hệ
          </h3>

          <div className="form-row-2">
            <div className="form-group">
              <label htmlFor="owner-name">Tên người đăng / liên hệ</label>
              <input
                id="owner-name"
                type="text"
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
              />
            </div>

            <div className="form-group">
              <label htmlFor="contact-phone">Số điện thoại liên hệ</label>
              <input
                id="contact-phone"
                type="tel"
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
              />
            </div>
          </div>
        </section>

        {/* Form Actions */}
        <div className="form-actions">
          <Link to={`/rooms/${room.id}`} className="btn-secondary">
            Hủy bỏ
          </Link>
          <button
            type="submit"
            className="btn-primary submit-create-btn"
            disabled={isSubmitting}
          >
            {isSubmitting
              ? 'Đang lưu thay đổi...'
              : isResubmitting
              ? 'Lưu & Gửi duyệt lại'
              : 'Lưu cập nhật bài đăng'}
          </button>
        </div>
      </form>
    </div>
  )
}
