import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useRooms } from '../context/RoomContext'
import { useSavedRooms } from '../context/SavedRoomsContext'
import { postApi } from '../services/api'
import { DEFAULT_ROOM_TYPES, resolveRoomTypeLabel } from '../utils/roomTypes'
import Pagination from '../components/Pagination'
import RoomCard, { RoomCardSkeleton } from '../components/RoomCard'
import InteractiveRoomMap from '../components/InteractiveRoomMap'
import type { Room } from '../types/room'

type PriceRange = 'all' | 'under1.5' | '1.5-2.5' | '2.5-4' | 'above4'
type ViewMode = 'cards' | 'map'

const FALLBACK_AMENITIES = [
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

export default function ListingPage() {
  const { user, isAuthenticated } = useAuth()
  const isAdmin = isAuthenticated && user?.role === 'admin'
  const { rooms, isLoading } = useRooms()
  const showSkeleton = isLoading && rooms.length === 0
  const { savedIds } = useSavedRooms()
  const [searchParams, setSearchParams] = useSearchParams()

  const initialKeyword = searchParams.get('q') || ''
  const initialPrice = (searchParams.get('price') as PriceRange) || 'all'
  const initialDistrict = searchParams.get('district') || ''
  const initialView = searchParams.get('view') === 'map' ? 'map' : 'cards'
  const initialRoomType = searchParams.get('roomType') || ''
  const initialMinArea = searchParams.get('minArea') || ''
  const initialSort = searchParams.get('sort') || 'new'
  const initialSavedOnly = searchParams.get('saved') === '1'
  const initialAmenities = (searchParams.get('amenities') || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  const initialPage = Math.max(1, Number(searchParams.get('page')) || 1)

  const [viewMode, setViewMode] = useState<ViewMode>(initialView)
  const [selectedRoomId, setSelectedRoomId] = useState<number | null>(null)
  const [availableAmenities, setAvailableAmenities] = useState<string[]>(FALLBACK_AMENITIES)
  const [availableRoomTypes, setAvailableRoomTypes] = useState<Array<{ code: string; name: string }>>(
    DEFAULT_ROOM_TYPES.map((rt) => ({ code: rt.code, name: rt.name }))
  )
  const [amenitiesOpen, setAmenitiesOpen] = useState(false)
  const amenitiesDropdownRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    postApi
      .getAmenities()
      .then((res) => {
        const names = (res?.amenities || [])
          .map((a: any) => String(a?.name || '').trim())
          .filter(Boolean)
        if (names.length > 0) setAvailableAmenities(names)
      })
      .catch(() => {})

    postApi
      .getRoomTypes()
      .then((res) => {
        const list = (res?.roomTypes || []).filter((rt) => rt.code && rt.name)
        if (list.length > 0) {
          setAvailableRoomTypes(list.map((rt) => ({ code: rt.code, name: rt.name })))
        }
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (amenitiesDropdownRef.current && !amenitiesDropdownRef.current.contains(e.target as Node)) {
        setAmenitiesOpen(false)
      }
    }
    if (amenitiesOpen) {
      document.addEventListener('mousedown', handleClickOutside)
    }
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [amenitiesOpen])

  const handleSelectRoom = useCallback((room: Room) => {
    setSelectedRoomId(room.id)
  }, [])

  // Tự động cuộn thẻ phòng vào tầm nhìn mượt mà bên thanh danh sách khi bấm ghim
  useEffect(() => {
    if (selectedRoomId && viewMode === 'map') {
      const container = document.querySelector('.map-sidebar-cards-scroll')
      const el = document.getElementById(`map-sidebar-room-${selectedRoomId}`)
      if (container && el) {
        const topOffset = (el as HTMLElement).offsetTop - (container as HTMLElement).offsetTop - 10
        container.scrollTo({ top: Math.max(0, topOffset), behavior: 'smooth' })
      }
    }
  }, [selectedRoomId, viewMode])

  const [keyword, setKeyword] = useState(initialKeyword)
  const [priceRange, setPriceRange] = useState<PriceRange>(initialPrice)
  const [selectedAmenities, setSelectedAmenities] = useState<string[]>(initialAmenities)
  const [district, setDistrict] = useState(initialDistrict)
  const [minArea, setMinArea] = useState(initialMinArea)
  const [roomType, setRoomType] = useState(initialRoomType)
  const [sort, setSort] = useState(initialSort)
  const [savedOnly, setSavedOnly] = useState(initialSavedOnly)
  const [page, setPage] = useState(initialPage)
  const lastSyncedQueryRef = useRef(searchParams.toString())

  // Đồng bộ ngược khi URL Query thay đổi từ bên ngoài (VD: bấm link lọc từ Chatbot khi đang đứng ở /rooms)
  useEffect(() => {
    const incoming = searchParams.toString()
    if (incoming === lastSyncedQueryRef.current) return
    lastSyncedQueryRef.current = incoming

    setKeyword(searchParams.get('q') || '')
    setPriceRange(((searchParams.get('price') as PriceRange) || 'all'))
    setDistrict(searchParams.get('district') || '')
    setViewMode(searchParams.get('view') === 'map' ? 'map' : 'cards')
    setRoomType(searchParams.get('roomType') || '')
    setMinArea(searchParams.get('minArea') || '')
    setSort(searchParams.get('sort') || 'new')
    setSavedOnly(searchParams.get('saved') === '1')
    setSelectedAmenities(
      (searchParams.get('amenities') || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    )
    setPage(Math.max(1, Number(searchParams.get('page')) || 1))
  }, [searchParams])

  // Đồng bộ toàn bộ bộ lọc tìm kiếm lên URL Query để giữ nguyên khi bấm Quay lại hoặc chia sẻ link
  useEffect(() => {
    const next = new URLSearchParams()
    if (keyword.trim()) next.set('q', keyword.trim())
    if (priceRange !== 'all') next.set('price', priceRange)
    if (district) next.set('district', district)
    if (roomType) next.set('roomType', roomType)
    if (minArea) next.set('minArea', minArea)
    if (selectedAmenities.length > 0) next.set('amenities', selectedAmenities.join(','))
    if (sort !== 'new') next.set('sort', sort)
    if (viewMode === 'map') next.set('view', 'map')
    if (savedOnly) next.set('saved', '1')
    if (page > 1) next.set('page', String(page))

    const nextStr = next.toString()
    if (nextStr !== lastSyncedQueryRef.current) {
      lastSyncedQueryRef.current = nextStr
      setSearchParams(next, { replace: true })
    }
  }, [
    keyword,
    priceRange,
    district,
    roomType,
    minArea,
    selectedAmenities,
    sort,
    viewMode,
    savedOnly,
    page,
    setSearchParams,
  ])

  const toggleAmenity = (amenityName: string) => {
    setSelectedAmenities((prev) =>
      prev.includes(amenityName)
        ? prev.filter((name) => name !== amenityName)
        : [...prev, amenityName]
    )
    setPage(1)
  }

  const perPage = 30

  // Danh sách các quận/huyện tự động tổng hợp từ dữ liệu phòng và các quận chuẩn
  const allDistricts = useMemo(() => {
    const set = new Set<string>()
    rooms.forEach((r) => {
      if (r.district && r.district.trim()) {
        set.add(r.district.trim())
      }
    })
    const defaults = ['Hải Châu', 'Thanh Khê', 'Liên Chiểu', 'Ngũ Hành Sơn', 'Sơn Trà', 'Cẩm Lệ', 'Hòa Vang']
    defaults.forEach((d) => set.add(d))
    return Array.from(set).sort()
  }, [rooms])

  const filtered = useMemo(() => {
    let out = rooms.filter((r) => {
      const isPublicActive = !r.status || r.status === 'active' || r.status === 'available'
      const isAiApproved = !r.aiReviewStatus || r.aiReviewStatus === 'approved'
      return isPublicActive && isAiApproved
    })

    // 1. Lọc theo từ khóa tự do (Keyword Search)
    if (keyword.trim()) {
      const term = keyword.trim().toLowerCase()
      out = out.filter((r) => {
        const matchTitle = (r.title || '').toLowerCase().includes(term)
        const matchDesc = (r.description || '').toLowerCase().includes(term)
        const matchAddr = (r.address || '').toLowerCase().includes(term)
        const matchDistrict = (r.district || '').toLowerCase().includes(term)
        const matchCity = (r.city || '').toLowerCase().includes(term)
        const matchAmenities = Array.isArray(r.amenities)
          ? r.amenities.some((a) => a.toLowerCase().includes(term))
          : (r.amenities || '').toLowerCase().includes(term)
        return matchTitle || matchDesc || matchAddr || matchDistrict || matchCity || matchAmenities
      })
    }

    // 2. Lọc theo khoảng giá (Price Range Filter)
    if (priceRange === 'under1.5') {
      out = out.filter((r) => r.price < 1500000)
    } else if (priceRange === '1.5-2.5') {
      out = out.filter((r) => r.price >= 1500000 && r.price <= 2500000)
    } else if (priceRange === '2.5-4') {
      out = out.filter((r) => r.price >= 2500000 && r.price <= 4000000)
    } else if (priceRange === 'above4') {
      out = out.filter((r) => r.price > 4000000)
    }

    // 3. Lọc theo tiện ích từ CSDL (Amenities Filter)
    if (selectedAmenities.length > 0) {
      out = out.filter((r) => {
        const listStr = Array.isArray(r.amenities)
          ? r.amenities.join(' ')
          : (r.amenities || '')
        const fullText = `${listStr} ${r.description || ''} ${r.title || ''}`.toLowerCase()

        return selectedAmenities.every((amenityName) => {
          const lower = amenityName.toLowerCase()
          if (fullText.includes(lower)) return true
          if (lower.includes('điều hòa') && fullText.includes('máy lạnh')) return true
          if (lower.includes('máy lạnh') && fullText.includes('điều hòa')) return true
          return false
        })
      })
    }

    // 4. Các bộ lọc khác
    if (savedOnly) out = out.filter((r) => savedIds.includes(r.id))
    if (district) out = out.filter((r) => (r.district || '').toLowerCase().includes(district.toLowerCase()))
    if (minArea) out = out.filter((r) => (r.area || 0) >= Number(minArea))
    if (roomType) out = out.filter((r) => r.roomType === roomType)

    // 5. Sắp xếp
    if (sort === 'price-asc') out.sort((a, b) => a.price - b.price)
    if (sort === 'price-desc') out.sort((a, b) => b.price - a.price)
    if (sort === 'new') out.sort((a, b) => (b.postedDate || '').localeCompare(a.postedDate || ''))

    return out
  }, [rooms, keyword, priceRange, selectedAmenities, district, minArea, roomType, sort, savedOnly, savedIds])

  const totalPages = Math.max(1, Math.ceil(filtered.length / perPage))
  const shown = filtered.slice((page - 1) * perPage, page * perPage)

  const handleFilterChange = (setter: (v: any) => void, val: any) => {
    setter(val)
    setPage(1)
  }

  const hasActiveFilter = Boolean(
    keyword ||
      priceRange !== 'all' ||
      selectedAmenities.length > 0 ||
      district ||
      minArea ||
      roomType ||
      savedOnly
  )

  const handleResetFilters = () => {
    setKeyword('')
    setPriceRange('all')
    setSelectedAmenities([])
    setDistrict('')
    setMinArea('')
    setRoomType('')
    setSort('new')
    setSavedOnly(false)
    setPage(1)
    setSelectedRoomId(null)
    setAmenitiesOpen(false)
  }

  return (
    <div>
      {/* Header tiêu đề */}
      <div className="listing-header">
        <div>
          <h2>
            {showSkeleton
              ? 'Đang tải danh sách phòng...'
              : savedOnly
                ? `Phòng Đã Lưu (${filtered.length})`
                : `Danh Sách Có ${filtered.length} Phòng`}
          </h2>
        </div>
      </div>

      {/* Khung tìm kiếm và bộ lọc nâng cao */}
      <div className="listing-search-container">
        {/* Row 1: Ô tìm kiếm từ khóa tự do + Nút chuyển đổi Dạng thẻ / Trên bản đồ */}
        <div className="search-keyword-row">
          <div className="search-keyword-box">
            <svg
              className="search-input-icon"
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            <input
              type="text"
              className="search-keyword-input"
              placeholder="Tìm theo tên đường, trường ĐH, tiện ích (Lê Trung Đình, Bách Khoa, full nội thất, gác lửng...)"
              value={keyword}
              onChange={(e) => handleFilterChange(setKeyword, e.target.value)}
            />
            {keyword && (
              <button
                type="button"
                className="btn-clear-search-keyword"
                onClick={() => handleFilterChange(setKeyword, '')}
                title="Xóa từ khóa"
              >
                ✕
              </button>
            )}
          </div>

          <div className="listing-view-switcher" role="tablist" aria-label="Chế độ hiển thị">
            <button
              type="button"
              className={`view-switch-btn ${viewMode === 'cards' ? 'active' : ''}`}
              onClick={() => setViewMode('cards')}
              title="Xem danh sách dạng thẻ lưới"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="3" width="7" height="7"></rect>
                <rect x="14" y="3" width="7" height="7"></rect>
                <rect x="14" y="14" width="7" height="7"></rect>
                <rect x="3" y="14" width="7" height="7"></rect>
              </svg>
              <span>Xem dạng thẻ</span>
            </button>
            <button
              type="button"
              className={`view-switch-btn ${viewMode === 'map' ? 'active' : ''}`}
              onClick={() => setViewMode('map')}
              title="Xem vị trí và giá phòng trực tiếp trên bản đồ"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6"></polygon>
                <line x1="8" y1="2" x2="8" y2="18"></line>
                <line x1="16" y1="6" x2="16" y2="22"></line>
              </svg>
              <span>Xem trên bản đồ</span>
            </button>
          </div>
        </div>

        {/* Row 2: Bộ lọc mức giá và các tiêu chí */}
        <section className="filters" style={{ marginBottom: 0 }}>
          {/* Bộ lọc mức giá */}
          <select
            className={priceRange !== 'all' ? 'is-filtered' : ''}
            value={priceRange}
            onChange={(e) => handleFilterChange(setPriceRange, e.target.value as PriceRange)}
          >
            <option value="all">Tất cả mức giá</option>
            <option value="under1.5">Dưới 1.5 triệu</option>
            <option value="1.5-2.5">1.5 – 2.5 triệu</option>
            <option value="2.5-4">2.5 – 4 triệu</option>
            <option value="above4">Trên 4 triệu</option>
          </select>

          {/* Quận / Huyện Đà Nẵng */}
          <select
            className={district ? 'is-filtered' : ''}
            value={district}
            onChange={(e) => handleFilterChange(setDistrict, e.target.value)}
          >
            <option value="">Tất cả quận/huyện</option>
            {allDistricts.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          {/* Diện tích */}
          <input
            type="number"
            placeholder="Diện tích (m²)"
            value={minArea}
            onChange={(e) => handleFilterChange(setMinArea, e.target.value)}
          />

          {/* Loại phòng (đồng bộ từ CSDL) */}
          <select
            className={roomType ? 'is-filtered' : ''}
            value={roomType}
            onChange={(e) => handleFilterChange(setRoomType, e.target.value)}
          >
            <option value="">Tất cả loại phòng</option>
            {availableRoomTypes.map((rt) => (
              <option key={rt.code} value={rt.code}>
                {rt.name}
              </option>
            ))}
          </select>

          {/* Tiện ích mở rộng (đầy đủ từ CSDL) ngay trên cùng hàng */}
          <div ref={amenitiesDropdownRef} style={{ position: 'relative' }}>
            <button
              type="button"
              className={`listing-amenities-trigger ${amenitiesOpen ? 'is-open' : ''} ${selectedAmenities.length > 0 ? 'is-active' : ''}`}
              onClick={() => setAmenitiesOpen((prev) => !prev)}
            >
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {selectedAmenities.length > 0 ? `Tiện ích (${selectedAmenities.length})` : 'Tất cả tiện ích'}
              </span>
              <svg
                className="listing-amenities-chevron"
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </button>

            {amenitiesOpen && (
              <div
                style={{
                  position: 'absolute',
                  top: 'calc(100% + 8px)',
                  right: 0,
                  width: '540px',
                  maxWidth: 'calc(100vw - 32px)',
                  background: '#ffffff',
                  border: '1px solid #e2e8f0',
                  borderRadius: '12px',
                  boxShadow: '0 18px 40px rgba(15, 23, 42, 0.14)',
                  padding: '14px 16px',
                  zIndex: 100,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', paddingBottom: '8px', borderBottom: '1px solid #f1f5f9' }}>
                  <span style={{ fontSize: '0.84rem', fontWeight: 700, color: '#0f172a' }}>
                    Chọn tiện ích ({availableAmenities.length})
                  </span>
                  {selectedAmenities.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedAmenities([])
                        setPage(1)
                      }}
                      style={{ background: 'none', border: 'none', padding: 0, fontSize: '0.78rem', fontWeight: 600, color: '#2563eb', cursor: 'pointer' }}
                    >
                      Bỏ chọn ({selectedAmenities.length})
                    </button>
                  )}
                </div>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                    gap: '8px',
                    maxHeight: '260px',
                    overflowY: 'auto',
                  }}
                >
                  {availableAmenities.map((name) => {
                    const isChecked = selectedAmenities.includes(name)
                    return (
                      <button
                        key={name}
                        type="button"
                        onClick={() => toggleAmenity(name)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '7px',
                          padding: '7px 9px',
                          borderRadius: '7px',
                          border: isChecked ? '1px solid #2563eb' : '1px solid #e2e8f0',
                          background: isChecked ? '#eff6ff' : '#ffffff',
                          color: isChecked ? '#1d4ed8' : '#334155',
                          fontSize: '0.8rem',
                          fontWeight: isChecked ? 600 : 500,
                          cursor: 'pointer',
                          textAlign: 'left',
                        }}
                      >
                        <span
                          style={{
                            width: '15px',
                            height: '15px',
                            borderRadius: '4px',
                            border: isChecked ? '1px solid #2563eb' : '1px solid #cbd5e1',
                            background: isChecked ? '#2563eb' : '#ffffff',
                            color: '#ffffff',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontSize: '0.68rem',
                            flexShrink: 0,
                          }}
                        >
                          {isChecked ? '✓' : ''}
                        </span>
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</span>
                      </button>
                    )
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Sắp xếp */}
          <select value={sort} onChange={(e) => handleFilterChange(setSort, e.target.value)}>
            <option value="new">Mới đăng nhất</option>
            <option value="price-asc">Giá tăng dần</option>
            <option value="price-desc">Giá giảm dần</option>
          </select>

          {/* Bộ lọc phòng đã lưu (ẩn khi đăng nhập Admin) */}
          {!isAdmin && (
            <button
              type="button"
              className={`listing-saved-toggle ${savedOnly ? 'active' : ''}`}
              onClick={() => {
                setSavedOnly((prev) => !prev)
                setPage(1)
              }}
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill={savedOnly ? 'currentColor' : 'none'}
                stroke="currentColor"
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
              </svg>
              <span>Đã lưu ({savedIds.length})</span>
            </button>
          )}
        </section>

        {/* Thanh hiển thị tiện ích đang chọn & nút đặt lại (chỉ hiện khi có bộ lọc) */}
        {hasActiveFilter && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap', marginTop: '12px', paddingTop: '10px', borderTop: '1px solid #f1f5f9' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
              {selectedAmenities.map((name) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => toggleAmenity(name)}
                  style={{
                    background: '#eff6ff',
                    color: '#1d4ed8',
                    border: '1px solid #bfdbfe',
                    borderRadius: '999px',
                    padding: '3px 10px',
                    fontSize: '0.78rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {name} ✕
                </button>
              ))}
            </div>
            <button
              type="button"
              className="btn-reset-all-filters"
              onClick={handleResetFilters}
              title="Đặt lại toàn bộ bộ lọc về mặc định"
            >
              Đặt lại bộ lọc ✕
            </button>
          </div>
        )}
      </div>

      {/* Hiển thị Nội dung tùy theo Chế độ xem: Dạng Thẻ hoặc Trên Bản Đồ */}
      {viewMode === 'cards' ? (
        <>
          {showSkeleton ? (
            <section className="listing-rooms-grid" aria-busy="true">
              {Array.from({ length: 8 }).map((_, i) => (
                <RoomCardSkeleton key={`list-sk-${i}`} />
              ))}
            </section>
          ) : shown.length > 0 ? (
            <section className="listing-rooms-grid">
              {shown.map((r) => (
                <RoomCard key={r.id} room={r} />
              ))}
            </section>
          ) : (
            <div className="empty-state">
              <p>Không tìm thấy phòng trọ nào phù hợp với bộ lọc hiện tại.</p>
              {hasActiveFilter && (
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={handleResetFilters}
                  style={{ marginTop: '12px' }}
                >
                  Xóa các bộ lọc để xem toàn bộ phòng
                </button>
              )}
            </div>
          )}

          <Pagination
            page={page}
            totalPages={totalPages}
            onChange={(p) => setPage(Math.min(Math.max(1, p), totalPages))}
          />
        </>
      ) : (
        /* Chế độ xem Bản đồ tương tác (Map Search) */
        <div className="listing-map-view-section">
          {filtered.length > 0 ? (
            <div className="listing-map-split-container">
              {/* Cột trái: Danh sách phòng thu gọn để cuộn song song cùng bản đồ */}
              <aside className="map-sidebar-panel">
                <div className="map-sidebar-top-bar">
                  <span className="map-sidebar-count">
                    Đang hiển thị <strong>{filtered.length}</strong> phòng
                  </span>
                  <span className="map-sidebar-hint">Nhấp vào thẻ để định vị</span>
                </div>

                <div className="map-sidebar-cards-scroll">
                  {filtered.map((room) => {
                    const isSelected = room.id === selectedRoomId
                    const img =
                      (room.images && room.images.length > 0 && room.images[0]) ||
                      'https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?w=500&auto=format&fit=crop&q=80'
                    const fullRoomTypeLabel = resolveRoomTypeLabel(
                      room.roomType,
                      availableRoomTypes.map((rt) => ({ ...rt, description: '' }))
                    )

                    return (
                      <div
                        key={room.id}
                        id={`map-sidebar-room-${room.id}`}
                        className={`map-sidebar-item ${isSelected ? 'is-selected' : ''}`}
                        onClick={() => setSelectedRoomId(room.id)}
                      >
                        <div className="map-sidebar-item-thumb">
                          <img src={img} alt={room.title} loading="lazy" />
                          <span className="map-sidebar-type-tag" title={fullRoomTypeLabel}>
                            {fullRoomTypeLabel}
                          </span>
                        </div>

                        <div className="map-sidebar-item-info">
                          <div className="map-sidebar-item-price">
                            {new Intl.NumberFormat('vi-VN').format(room.price)} đ<small>/tháng</small>
                          </div>
                          <h4 className="map-sidebar-item-title" title={room.title}>
                            {room.title}
                          </h4>
                          <div className="map-sidebar-item-location">
                            {room.district || room.city}
                            {room.area ? ` • ${room.area}m²` : ''}
                          </div>
                        </div>

                        <Link
                          to={`/rooms/${room.id}`}
                          className="map-sidebar-arrow-btn"
                          title="Xem chi tiết phòng"
                          aria-label={`Xem chi tiết ${room.title}`}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <svg
                            width="16"
                            height="16"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <polyline points="9 18 15 12 9 6" />
                          </svg>
                        </Link>
                      </div>
                    )
                  })}
                </div>
              </aside>

              {/* Cột phải: Bản đồ Leaflet tương tác với ghim giá tiền */}
              <div className="map-view-main-area">
                <InteractiveRoomMap
                  rooms={filtered}
                  selectedRoomId={selectedRoomId}
                  onSelectRoom={handleSelectRoom}
                />
              </div>
            </div>
          ) : (
            <div className="empty-state">
              <p>Không tìm thấy phòng trọ nào trên bản đồ theo bộ lọc hiện tại.</p>
              {hasActiveFilter && (
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={handleResetFilters}
                  style={{ marginTop: '12px' }}
                >
                  Xóa các bộ lọc để xem toàn bộ phòng
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
