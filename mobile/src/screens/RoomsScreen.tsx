import React, { useState, useEffect, useMemo } from 'react'
import {
  View,
  Text,
  StyleSheet,
  StatusBar,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Modal,
  Platform,
  RefreshControl,
} from 'react-native'
import ConfirmModal from '../components/ConfirmModal'
import InAppToast from '../components/InAppToast'
import PaginationControl from '../components/PaginationControl'
import NotificationBellButton from '../components/NotificationBellButton'
import { useRooms } from '../context/RoomContext'
import { useBills } from '../context/BillContext'
import { useAuth } from '../context/AuthContext'
import { mobileCatalogApi } from '../services/api'
import {
  getCachedRoomTypeOptions,
  loadRoomTypeOptions,
  resolveRoomTypeLabel,
  type RoomTypeOption,
} from '../utils/roomTypes'
import type { MobileRoom, RoomType } from '../types/room'
import type { TabType } from '../components/BottomTabBar'

const ALL_AMENITIES = [
  'Wifi',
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

interface RoomsScreenProps {
  onNavigateTab?: (tab: TabType, payload?: any) => void
  initialAction?: any
}

export default function RoomsScreen({ onNavigateTab, initialAction }: RoomsScreenProps) {
  const { user } = useAuth()
  const { utilitySettings } = useBills()
  const {
    addRoom,
    updateRoom,
    deleteRoom,
    getRoomsByOwner,
    vacateRoom,
    refreshRooms,
    activeHouseId,
  } = useRooms()

  const [isRefreshing, setIsRefreshing] = useState(false)

  const fetchLatestAmenities = async () => {
    try {
      const res = await mobileCatalogApi.getAmenities()
      const names = (res?.amenities || [])
        .map((a) => String(a?.name || '').trim())
        .filter(Boolean)
      if (names.length > 0) {
        setAvailableAmenities(names)
      }
    } catch {
      setAvailableAmenities((prev) => (prev.length > 0 ? prev : ALL_AMENITIES))
    }
  }

  const handleRefresh = async () => {
    setIsRefreshing(true)
    try {
      const [, freshTypes] = await Promise.all([
        refreshRooms ? refreshRooms() : Promise.resolve(),
        loadRoomTypeOptions(true),
        fetchLatestAmenities(),
      ])
      if (freshTypes && freshTypes.length > 0) {
        setRoomTypeOptions(freshTypes)
      }
    } catch { }
    setIsRefreshing(false)
  }

  const myRooms = getRoomsByOwner(user?.email)

  const [filterStatus, setFilterStatus] = useState<'all' | 'rented' | 'available'>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [filterFloor, setFilterFloor] = useState<'all' | number>('all')
  const [isFloorModalOpen, setIsFloorModalOpen] = useState(false)
  const [expandedRoomIds, setExpandedRoomIds] = useState<Record<string, boolean>>({})
  const [roomTypeOptions, setRoomTypeOptions] = useState<RoomTypeOption[]>(getCachedRoomTypeOptions)
  const [availableAmenities, setAvailableAmenities] = useState<string[]>([])

  useEffect(() => {
    let mounted = true
    loadRoomTypeOptions().then((list) => {
      if (mounted && list.length > 0) {
        setRoomTypeOptions(list)
      }
    })

    mobileCatalogApi
      .getAmenities()
      .then((res) => {
        const names = (res?.amenities || []).map((a) => String(a?.name || '').trim()).filter(Boolean)
        if (mounted && names.length > 0) {
          setAvailableAmenities(names)
        }
      })
      .catch(() => {
        if (mounted) {
          setAvailableAmenities((prev) => (prev.length > 0 ? prev : ALL_AMENITIES))
        }
      })

    return () => {
      mounted = false
    }
  }, [])

  // Phân trang 15 card mỗi trang
  const ITEMS_PER_PAGE = 15
  const [currentPage, setCurrentPage] = useState(1)

  useEffect(() => {
    setCurrentPage(1)
  }, [filterStatus, searchQuery, filterFloor])

  // Đặt lại bộ lọc cục bộ khi chuyển sang dãy trọ khác
  useEffect(() => {
    setFilterStatus('all')
    setFilterFloor('all')
    setSearchQuery('')
    setExpandedRoomIds({})
    setCurrentPage(1)
  }, [activeHouseId])

  const toggleExpandRoom = (id: string) => {
    setExpandedRoomIds((prev) => ({
      ...prev,
      [id]: !prev[id],
    }))
  }

  // Modal State
  const [isAddModalOpen, setIsAddModalOpen] = useState(false)
  const [editingRoom, setEditingRoom] = useState<MobileRoom | null>(null)

  // In-app Confirm Modal State
  const [confirmConfig, setConfirmConfig] = useState<{
    visible: boolean
    title: string
    message: string
    subMessage?: string
    confirmText?: string
    cancelText?: string
    variant?: 'danger' | 'primary' | 'warning'
    onConfirm: () => void
  } | null>(null)

  // In-app Toast State
  const [toastMessage, setToastMessage] = useState<string | null>(null)
  const showToast = (msg: string) => {
    setToastMessage(msg)
    setTimeout(() => setToastMessage(null), 2600)
  }

  // Phản hồi khi được chuyển hướng từ màn hình khác (Dashboard / Khách thuê / Hóa đơn)
  useEffect(() => {
    if (initialAction) {
      if (initialAction.action === 'addRoom') {
        openAddModal()
      } else if (initialAction.filterStatus) {
        setFilterStatus(initialAction.filterStatus)
      } else if (initialAction.searchQuery) {
        setSearchQuery(initialAction.searchQuery)
      }
    }
  }, [initialAction])

  const handleCheckOutRoom = (room: MobileRoom) => {
    setConfirmConfig({
      visible: true,
      title: 'Trả phòng / Check-out',
      message: `Bạn có chắc chắn muốn làm thủ tục trả phòng cho phòng ${room.roomNumber}?`,
      subMessage: 'Trạng thái phòng sẽ được cập nhật thành "Còn trống" và sẵn sàng tiếp nhận khách mới.',
      confirmText: 'Trả phòng',
      variant: 'warning',
      onConfirm: () => {
        vacateRoom(room.roomNumber)
        setConfirmConfig(null)
        showToast(`Phòng ${room.roomNumber} đã chuyển về trạng thái còn trống.`)
      },
    })
  }

  // Add/Edit Form State
  const [formRoomNumber, setFormRoomNumber] = useState('')
  const [formTitle, setFormTitle] = useState('')
  const [formPrice, setFormPrice] = useState('')
  const [formArea, setFormArea] = useState('')
  const [formFloor, setFormFloor] = useState('1')
  const [formRoomType, setFormRoomType] = useState<RoomType>('private')
  const [formAmenities, setFormAmenities] = useState<string[]>([])
  const [formNote, setFormNote] = useState('')
  const [formElectricRate, setFormElectricRate] = useState('')
  const [formWaterRate, setFormWaterRate] = useState('')
  const [formInternetFee, setFormInternetFee] = useState('')
  const [formTrashFee, setFormTrashFee] = useState('')
  const [formInitialElectric, setFormInitialElectric] = useState('')
  const [formInitialWater, setFormInitialWater] = useState('')

  // Floor Filter Logic
  const availableFloors = useMemo(() => {
    const floorSet = new Set<number>()
    myRooms.forEach((r) => {
      const f = Number(r.floor) || 1
      floorSet.add(f)
    })
    const sorted = Array.from(floorSet).sort((a, b) => a - b)
    return sorted.length > 0 ? sorted : [1]
  }, [myRooms])

  const roomsInScope = useMemo(() => {
    if (filterFloor === 'all') return myRooms
    return myRooms.filter((r) => (Number(r.floor) || 1) === filterFloor)
  }, [myRooms, filterFloor])

  // Filter Logic
  const filteredRooms = useMemo(() => {
    return roomsInScope.filter((room) => {
      // Status filter
      if (filterStatus !== 'all' && room.status !== filterStatus) return false
      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase()
        const matchNumber = room.roomNumber.toLowerCase().includes(q)
        const matchTitle = room.title.toLowerCase().includes(q)
        const matchTenant = (room.tenantName || '').toLowerCase().includes(q)
        if (!matchNumber && !matchTitle && !matchTenant) return false
      }
      return true
    })
  }, [roomsInScope, filterStatus, searchQuery])

  const totalPages = Math.ceil(filteredRooms.length / ITEMS_PER_PAGE) || 1
  const paginatedRooms = useMemo(() => {
    const start = (currentPage - 1) * ITEMS_PER_PAGE
    return filteredRooms.slice(start, start + ITEMS_PER_PAGE)
  }, [filteredRooms, currentPage])

  const rentedCount = roomsInScope.filter((r) => r.status === 'rented').length
  const availableCount = roomsInScope.filter((r) => r.status === 'available').length

  const openAddModal = () => {
    setFormRoomNumber('')
    setFormTitle('')
    setFormPrice('')
    setFormArea('')
    setFormFloor('1')
    setFormRoomType((roomTypeOptions[0]?.key || 'private') as RoomType)
    setFormAmenities([])
    setFormNote('')
    setFormElectricRate(String(utilitySettings.electricRate))
    setFormWaterRate(String(utilitySettings.waterRate))
    setFormInternetFee(String(utilitySettings.internetFee))
    setFormTrashFee(String(utilitySettings.trashFee))
    setFormInitialElectric('')
    setFormInitialWater('')
    setEditingRoom(null)
    setIsAddModalOpen(true)
    fetchLatestAmenities()
  }

  const openEditModal = (room: MobileRoom) => {
    setEditingRoom(room)
    setFormRoomNumber(room.roomNumber)
    setFormTitle(room.title)
    setFormPrice(String(room.price))
    setFormArea(String(room.area))
    setFormFloor(String(room.floor || 1))
    setFormRoomType(room.roomType)
    setFormAmenities(room.amenities || [])
    setFormNote(room.note || '')
    setFormElectricRate(String(room.electricRate ?? utilitySettings.electricRate))
    setFormWaterRate(String(room.waterRate ?? utilitySettings.waterRate))
    setFormInternetFee(String(room.internetFee ?? utilitySettings.internetFee))
    setFormTrashFee(String(room.trashFee ?? utilitySettings.trashFee))
    setFormInitialElectric(String(room.initialElectricMeter ?? 0))
    setFormInitialWater(String(room.initialWaterMeter ?? 0))
    setIsAddModalOpen(true)
    fetchLatestAmenities()
  }

  const handleToggleAmenity = (amenity: string) => {
    if (formAmenities.includes(amenity)) {
      setFormAmenities((prev) => prev.filter((a) => a !== amenity))
    } else {
      setFormAmenities((prev) => [...prev, amenity])
    }
  }

  const handleSaveRoom = () => {
    if (!formRoomNumber.trim() || !formTitle.trim() || !formPrice.trim() || !formArea.trim()) {
      showToast('Vui lòng nhập đầy đủ Số phòng, Tiêu đề, Giá thuê và Diện tích!')
      return
    }

    const parseNonNegativeNumber = (raw: string, fallback: number) => {
      const cleaned = raw.replace(/[^\d.]/g, '')
      if (cleaned === '') return fallback
      const parsed = parseFloat(cleaned)
      return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback
    }

    const priceNum = parseInt(formPrice.replace(/\D/g, ''), 10) || 2000000
    const areaNum = parseFloat(formArea) || 20
    const floorNum = parseInt(formFloor, 10) || 1
    const electricRateNum = parseNonNegativeNumber(formElectricRate, utilitySettings.electricRate)
    const waterRateNum = parseNonNegativeNumber(formWaterRate, utilitySettings.waterRate)
    const internetFeeNum = parseNonNegativeNumber(formInternetFee, utilitySettings.internetFee)
    const trashFeeNum = parseNonNegativeNumber(formTrashFee, utilitySettings.trashFee)
    const initialElectricNum = Math.round(parseNonNegativeNumber(formInitialElectric, 0))
    const initialWaterNum = Math.round(parseNonNegativeNumber(formInitialWater, 0))

    if (editingRoom) {
      updateRoom(editingRoom.id, {
        roomNumber: formRoomNumber.trim(),
        title: formTitle.trim(),
        price: priceNum,
        area: areaNum,
        floor: floorNum,
        roomType: formRoomType,
        status: editingRoom.status, // Giữ nguyên trạng thái thực tế của phòng, không đổi thủ công tại form
        amenities: formAmenities,
        note: formNote.trim(),
        electricRate: electricRateNum,
        waterRate: waterRateNum,
        internetFee: internetFeeNum,
        trashFee: trashFeeNum,
        initialElectricMeter: initialElectricNum,
        initialWaterMeter: initialWaterNum,
      })
      showToast('Đã cập nhật thông tin phòng trọ!')
    } else {
      addRoom({
        houseName: '',
        roomNumber: formRoomNumber.trim(),
        title: formTitle.trim(),
        price: priceNum,
        area: areaNum,
        floor: floorNum,
        roomType: formRoomType,
        status: 'available', // Mặc định luôn là Còn trống khi tạo phòng mới
        ownerEmail: user?.email || '',
        amenities: formAmenities,
        note: formNote.trim(),
        electricRate: electricRateNum,
        waterRate: waterRateNum,
        internetFee: internetFeeNum,
        trashFee: trashFeeNum,
        initialElectricMeter: initialElectricNum,
        initialWaterMeter: initialWaterNum,
      })
      showToast('Đã thêm phòng trọ mới vào hệ thống!')
    }

    setIsAddModalOpen(false)
  }

  const handleDeleteRoom = (room: MobileRoom) => {
    setConfirmConfig({
      visible: true,
      title: 'Xóa phòng trọ',
      message: `Bạn có chắc chắn muốn xóa phòng "${room.roomNumber} - ${room.title}" không?`,
      subMessage: 'Hành động này sẽ xóa vĩnh viễn phòng trọ khỏi hệ thống.',
      confirmText: 'Xóa ngay',
      variant: 'danger',
      onConfirm: () => {
        deleteRoom(room.id)
        setConfirmConfig(null)
        showToast(`Đã xóa phòng ${room.roomNumber} thành công!`)
      },
    })
  }

  return (
    <View style={styles.safeArea}>
      <StatusBar barStyle="light-content" />

      {/* Top App Header */}
      <View style={styles.topHeader}>
        <View style={styles.headerTextGroup}>
          <Text style={styles.screenTitle} numberOfLines={1}>Phòng trọ</Text>
          <Text style={styles.screenSubtitle} numberOfLines={1}>
            {myRooms.length} phòng • {availableCount} trống
          </Text>
        </View>
        <View style={styles.headerRightGroup}>
          <TouchableOpacity style={styles.addBtn} onPress={openAddModal} activeOpacity={0.8}>
            <Text style={styles.addBtnText}>Thêm phòng</Text>
          </TouchableOpacity>
          <NotificationBellButton />
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={handleRefresh}
            tintColor="#0f172a"
            colors={['#0f172a']}
          />
        }
      >
        {/* Search & Floor Filter */}
        <View style={styles.searchRow}>
          <View style={styles.searchBox}>
            <TextInput
              style={styles.searchInput}
              placeholder="Tìm số phòng, tên phòng..."
              placeholderTextColor="#94a3b8"
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
            {searchQuery ? (
              <TouchableOpacity onPress={() => setSearchQuery('')}>
                <Text style={styles.clearSearchText}>✕</Text>
              </TouchableOpacity>
            ) : null}
          </View>

          <TouchableOpacity
            style={[
              styles.floorFilterBtn,
              filterFloor !== 'all' && styles.floorFilterBtnActive,
            ]}
            onPress={() => setIsFloorModalOpen(true)}
            activeOpacity={0.7}
            delayPressIn={0}
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
          >
            <Text
              style={[
                styles.floorFilterBtnText,
                filterFloor !== 'all' && styles.floorFilterBtnTextActive,
              ]}
            >
              {filterFloor === 'all' ? 'Tất cả tầng ▾' : `Tầng ${filterFloor} ▾`}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Status Filter Tabs */}
        <View style={styles.statusFilterBar}>
          <TouchableOpacity
            style={[styles.filterTab, filterStatus === 'all' && styles.filterTabActive]}
            onPress={() => setFilterStatus('all')}
          >
            <Text style={[styles.filterTabText, filterStatus === 'all' && styles.filterTabTextActive]}>
              Tất cả ({roomsInScope.length})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.filterTab, filterStatus === 'available' && styles.filterTabActive]}
            onPress={() => setFilterStatus('available')}
          >
            <Text
              style={[
                styles.filterTabText,
                filterStatus === 'available' && styles.filterTabTextActive,
              ]}
            >
              🟡 Còn trống ({availableCount})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.filterTab, filterStatus === 'rented' && styles.filterTabActive]}
            onPress={() => setFilterStatus('rented')}
          >
            <Text
              style={[
                styles.filterTabText,
                filterStatus === 'rented' && styles.filterTabTextActive,
              ]}
            >
              Đang thuê ({rentedCount})
            </Text>
          </TouchableOpacity>
        </View>

        {/* Rooms List */}
        {filteredRooms.length === 0 ? (
          <View style={styles.emptyBox}>
            <Text style={styles.emptyTitle}>Không tìm thấy phòng</Text>
            <Text style={styles.emptyDesc}>
              Hãy thử thay đổi bộ lọc hoặc thêm phòng trọ mới vào hệ thống.
            </Text>
            <TouchableOpacity style={styles.emptyAddBtn} onPress={openAddModal}>
              <Text style={styles.emptyAddBtnText}> Thêm phòng ngay</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.roomList}>
            {paginatedRooms.map((room, idx) => {
              const isAvailable = room.status === 'available'
              const isMaintenance = room.status === 'maintenance'
              const isRented = room.status === 'rented'
              const isExpanded = !!expandedRoomIds[room.id]
              const roomTypeLabel = resolveRoomTypeLabel(room.roomType, roomTypeOptions)

              return (
                <View
                  key={`${room.id}-${idx}`}
                  style={[styles.roomCard, isExpanded && styles.roomCardExpanded]}
                >
                  {/* Collapsible Header: Chạm để mở rộng / thu gọn */}
                  <TouchableOpacity
                    style={styles.cardHeaderTouchable}
                    onPress={() => toggleExpandRoom(room.id)}
                    activeOpacity={0.7}
                  >
                    <View style={styles.cardHeader}>
                      {/* Left: Số phòng & Thông tin phòng */}
                      <View style={styles.roomHeaderLeft}>
                        <View style={styles.roomNumberPill}>
                          <Text style={styles.roomNumberText}>{room.roomNumber}</Text>
                        </View>
                        <View style={styles.roomMetaCol}>
                          <Text style={styles.roomTitle} numberOfLines={1}>
                            {room.title}
                          </Text>
                          <Text style={styles.roomSubInfo}>
                            {roomTypeLabel} • {room.area}m² • Tầng {room.floor || 1}
                          </Text>
                        </View>
                      </View>

                      {/* Right: Giá thuê & Trạng thái */}
                      <View style={styles.roomHeaderRight}>
                        <Text style={styles.headerPrice}>
                          {room.price.toLocaleString('vi-VN')}₫
                          <Text style={styles.headerPeriod}>/th</Text>
                        </Text>
                        <View
                          style={[
                            styles.statusBadge,
                            isAvailable ? styles.statusAvailable : styles.statusRented,
                          ]}
                        >
                          <View
                            style={[
                              styles.statusDot,
                              { backgroundColor: isAvailable ? '#f59e0b' : '#22c55e' },
                            ]}
                          />
                          <Text
                            style={[
                              styles.statusBadgeText,
                              { color: isAvailable ? '#92400e' : isMaintenance ? '#475569' : '#166534' },
                            ]}
                          >
                            {isAvailable ? 'Còn trống' : isMaintenance ? 'Bảo trì' : 'Đang thuê'}
                          </Text>
                        </View>
                      </View>
                    </View>
                  </TouchableOpacity>

                  {/* Chi tiết chỉ hiển thị khi mở rộng */}
                  {isExpanded && (
                    <View style={styles.expandedContent}>
                      {/* Thông tin khách thuê nếu phòng đang cho thuê */}
                      {isRented && Boolean(room.tenantName) && (
                        <View style={styles.tenantBox}>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.tenantName}>
                              Khách thuê: {room.tenantName}
                            </Text>
                            {Boolean(room.tenantPhone) && (
                              <Text style={styles.tenantPhone}>{room.tenantPhone}</Text>
                            )}
                          </View>
                        </View>
                      )}

                      {/* Tiện nghi phòng trọ */}
                      {(room.amenities || []).length > 0 && (
                        <View style={styles.amenityRow}>
                          {(room.amenities || []).map((am, i) => (
                            <View key={i} style={styles.amenityTag}>
                              <Text style={styles.amenityText}>{am}</Text>
                            </View>
                          ))}
                        </View>
                      )}

                      {/* Đơn giá dịch vụ của phòng */}
                      <View style={styles.roomUtilityBar}>
                        <Text style={styles.roomUtilityText}>
                          Điện: {(room.electricRate ?? utilitySettings.electricRate).toLocaleString('vi-VN')} đ/kWh
                        </Text>
                        <Text style={styles.roomUtilityDot}>•</Text>
                        <Text style={styles.roomUtilityText}>
                          Nước: {(room.waterRate ?? utilitySettings.waterRate).toLocaleString('vi-VN')} đ/
                          {utilitySettings.waterUnit === 'person' ? 'người' : 'm³'}
                        </Text>
                      </View>

                      {/* Cụm thao tác nghiệp vụ (Đã bỏ icon bút chì và thùng rác) */}
                      <View style={styles.cardActionsContainer}>
                        {isRented ? (
                          <>
                            {/* Hàng 1: Lập hóa đơn & Hồ sơ khách thuê */}
                            <View style={styles.actionsRow}>
                              <TouchableOpacity
                                style={[styles.actionBtn, styles.billBtn]}
                                onPress={() =>
                                  onNavigateTab &&
                                  onNavigateTab('bills', {
                                    action: 'createBill',
                                    roomNumber: room.roomNumber,
                                    houseName: room.houseName,
                                    tenantName: room.tenantName,
                                    tenantPhone: room.tenantPhone,
                                    roomFee: room.price,
                                  })
                                }
                                activeOpacity={0.7}
                              >
                                <Text style={styles.billBtnText}>Lập hóa đơn</Text>
                              </TouchableOpacity>

                              <TouchableOpacity
                                style={[styles.actionBtn, styles.tenantProfileBtn]}
                                onPress={() =>
                                  onNavigateTab &&
                                  onNavigateTab('tenants', { searchQuery: room.roomNumber })
                                }
                                activeOpacity={0.7}
                              >
                                <Text style={styles.tenantProfileBtnText}>Hồ sơ khách</Text>
                              </TouchableOpacity>
                            </View>

                            {/* Hàng 2: Chỉnh sửa, Trả phòng, Xóa (Bỏ icon bút chì và thùng rác) */}
                            <View style={styles.actionsRow}>
                              <TouchableOpacity
                                style={[styles.actionBtn, styles.editBtn]}
                                onPress={() => openEditModal(room)}
                                activeOpacity={0.7}
                              >
                                <Text style={styles.editBtnText}>Chỉnh sửa</Text>
                              </TouchableOpacity>

                              <TouchableOpacity
                                style={[styles.actionBtn, styles.checkoutBtn]}
                                onPress={() => handleCheckOutRoom(room)}
                                activeOpacity={0.7}
                              >
                                <Text style={styles.checkoutBtnText}>Trả phòng</Text>
                              </TouchableOpacity>

                              <TouchableOpacity
                                style={[styles.actionBtn, styles.deleteBtn]}
                                onPress={() => handleDeleteRoom(room)}
                                activeOpacity={0.7}
                              >
                                <Text style={styles.deleteBtnText}>Xóa</Text>
                              </TouchableOpacity>
                            </View>
                          </>
                        ) : (
                          <View style={styles.actionsRow}>
                            <TouchableOpacity
                              style={[styles.actionBtn, styles.checkinBtn]}
                              onPress={() =>
                                onNavigateTab &&
                                onNavigateTab('tenants', {
                                  action: 'checkin',
                                  roomNumber: room.roomNumber,
                                  houseName: room.houseName,
                                  monthlyRent: room.price,
                                })
                              }
                              activeOpacity={0.7}
                            >
                              <Text style={styles.checkinBtnText}>Tiếp nhận</Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                              style={[styles.actionBtn, styles.editBtn]}
                              onPress={() => openEditModal(room)}
                              activeOpacity={0.7}
                            >
                              <Text style={styles.editBtnText}>Chỉnh sửa</Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                              style={[styles.actionBtn, styles.deleteBtn]}
                              onPress={() => handleDeleteRoom(room)}
                              activeOpacity={0.7}
                            >
                              <Text style={styles.deleteBtnText}>Xóa</Text>
                            </TouchableOpacity>
                          </View>
                        )}
                      </View>
                    </View>
                  )}
                </View>
              )
            })}
          </View>
        )}

        {/* Phân trang */}
        <PaginationControl
          currentPage={currentPage}
          totalPages={totalPages}
          totalItems={filteredRooms.length}
          pageSize={ITEMS_PER_PAGE}
          onPageChange={(page) => setCurrentPage(page)}
        />
      </ScrollView>

      {/* Floor Filter Modal (Ngăn kéo trượt từ dưới lên che cả bottom menu) */}
      <Modal
        visible={isFloorModalOpen}
        animationType="none"
        transparent
        statusBarTranslucent={true}
        onRequestClose={() => setIsFloorModalOpen(false)}
      >
        <View style={styles.floorModalOverlay}>
          {/* Backdrop chạm ra ngoài để đóng */}
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={() => setIsFloorModalOpen(false)}
          />

          {/* Ngăn kéo trượt từ đáy màn hình che cả menu */}
          <View style={styles.floorModalContent}>
            <View style={styles.floorModalHeader}>
              <Text style={styles.floorModalTitle}>Lọc theo tầng</Text>
              <TouchableOpacity
                onPress={() => setIsFloorModalOpen(false)}
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                style={styles.floorModalCloseBtn}
              >
                <Text style={styles.modalCloseBtn}>✕</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.floorOptionsContainer}>
              {/* Tất cả các tầng */}
              <TouchableOpacity
                style={[
                  styles.floorOptionItem,
                  filterFloor === 'all' && styles.floorOptionItemActive,
                ]}
                onPress={() => {
                  setFilterFloor('all')
                  setIsFloorModalOpen(false)
                }}
                activeOpacity={0.7}
                delayPressIn={0}
              >
                <Text
                  style={[
                    styles.floorOptionText,
                    filterFloor === 'all' && styles.floorOptionTextActive,
                  ]}
                >
                  Tất cả các tầng
                </Text>
                <View style={styles.floorOptionRight}>
                  <Text
                    style={[
                      styles.floorOptionCount,
                      filterFloor === 'all' && styles.floorOptionCountActive,
                    ]}
                  >
                    {myRooms.length} phòng
                  </Text>
                  {filterFloor === 'all' && <Text style={styles.checkMark}>✓</Text>}
                </View>
              </TouchableOpacity>

              {/* Từng tầng: Chỉ hiển thị tầng và số lượng phòng */}
              {availableFloors.map((fl) => {
                const isSelected = filterFloor === fl
                const count = myRooms.filter(
                  (r) => (Number(r.floor) || 1) === fl
                ).length
                return (
                  <TouchableOpacity
                    key={fl}
                    style={[
                      styles.floorOptionItem,
                      isSelected && styles.floorOptionItemActive,
                    ]}
                    onPress={() => {
                      setFilterFloor(fl)
                      setIsFloorModalOpen(false)
                    }}
                    activeOpacity={0.7}
                    delayPressIn={0}
                  >
                    <Text
                      style={[
                        styles.floorOptionText,
                        isSelected && styles.floorOptionTextActive,
                      ]}
                    >
                      Tầng {fl}
                    </Text>
                    <View style={styles.floorOptionRight}>
                      <Text
                        style={[
                          styles.floorOptionCount,
                          isSelected && styles.floorOptionCountActive,
                        ]}
                      >
                        {count} phòng
                      </Text>
                      {isSelected && <Text style={styles.checkMark}>✓</Text>}
                    </View>
                  </TouchableOpacity>
                )
              })}
            </View>
          </View>
        </View>
      </Modal>

      {/* Add / Edit Room Modal */}
      <Modal
        visible={isAddModalOpen}
        animationType="none"
        transparent
        statusBarTranslucent={true}
        onRequestClose={() => setIsAddModalOpen(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {editingRoom ? 'Chỉnh sửa phòng trọ' : 'Thêm phòng trọ mới'}
              </Text>
              <TouchableOpacity onPress={() => setIsAddModalOpen(false)}>
                <Text style={styles.modalCloseBtn}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.modalBody} showsVerticalScrollIndicator={false}>
              {/* Room Number & Floor */}
              <View style={styles.formRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.formLabel}>Số phòng (ví dụ P.101) *</Text>
                  <TextInput
                    style={styles.formInput}
                    placeholder="P.104"
                    value={formRoomNumber}
                    onChangeText={setFormRoomNumber}
                  />
                </View>
                <View style={{ width: 100 }}>
                  <Text style={styles.formLabel}>Tầng</Text>
                  <TextInput
                    style={styles.formInput}
                    placeholder="1"
                    keyboardType="numeric"
                    value={formFloor}
                    onChangeText={setFormFloor}
                  />
                </View>
              </View>

              {/* Title */}
              <Text style={styles.formLabel}>Tên / Tiêu đề phòng *</Text>
              <TextInput
                style={styles.formInput}
                placeholder="Phòng đơn full nội thất ban công"
                value={formTitle}
                onChangeText={setFormTitle}
              />

              {/* Price & Area */}
              <View style={styles.formRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.formLabel}>Giá thuê (VNĐ/tháng) *</Text>
                  <TextInput
                    style={styles.formInput}
                    placeholder="2500000"
                    keyboardType="numeric"
                    value={formPrice}
                    onChangeText={setFormPrice}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.formLabel}>Diện tích (m²) *</Text>
                  <TextInput
                    style={styles.formInput}
                    placeholder="20"
                    keyboardType="numeric"
                    value={formArea}
                    onChangeText={setFormArea}
                  />
                </View>
              </View>

              {/* Room Type */}
              <Text style={styles.formLabel}>Loại phòng</Text>
              <View style={[styles.typeRow, { flexWrap: 'wrap' }]}>
                {roomTypeOptions.map((t) => {
                  const isSelected = formRoomType === t.key
                  return (
                    <TouchableOpacity
                      key={t.key}
                      style={[styles.typeBtn, isSelected && styles.typeBtnActive]}
                      onPress={() => setFormRoomType(t.key as RoomType)}
                      activeOpacity={0.7}
                    >
                      <Text
                        style={[
                          styles.typeBtnText,
                          isSelected && styles.typeBtnTextActive,
                        ]}
                      >
                        {t.label}
                      </Text>
                    </TouchableOpacity>
                  )
                })}
              </View>

              {/* Utility Rates Card */}
              <View style={styles.utilitySection}>
                <View style={styles.utilityHeaderRow}>
                  <Text style={styles.utilitySectionTitle}>Đơn giá dịch vụ</Text>

                </View>
                <Text style={styles.utilitySubText}>
                  Mặc định theo cài đặt dãy trọ. Bạn có thể sửa riêng cho phòng này nếu muốn.
                </Text>

                <View style={styles.formRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.formSubLabel}>Điện (VNĐ/kWh)</Text>
                    <TextInput
                      style={styles.formInput}
                      placeholder="3500"
                      keyboardType="numeric"
                      value={formElectricRate}
                      onChangeText={setFormElectricRate}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.formSubLabel}>
                      Nước (VNĐ/{utilitySettings.waterUnit === 'person' ? 'người' : 'm³'})
                    </Text>
                    <TextInput
                      style={styles.formInput}
                      placeholder={utilitySettings.waterUnit === 'person' ? '100000' : '15000'}
                      keyboardType="numeric"
                      value={formWaterRate}
                      onChangeText={setFormWaterRate}
                    />
                  </View>
                </View>

                <View style={styles.formRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.formSubLabel}>Internet (VNĐ/tháng)</Text>
                    <TextInput
                      style={styles.formInput}
                      placeholder="100000"
                      keyboardType="numeric"
                      value={formInternetFee}
                      onChangeText={setFormInternetFee}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.formSubLabel}>Rác (VNĐ/tháng)</Text>
                    <TextInput
                      style={styles.formInput}
                      placeholder="30000"
                      keyboardType="numeric"
                      value={formTrashFee}
                      onChangeText={setFormTrashFee}
                    />
                  </View>
                </View>

                <View style={{ borderTopWidth: 1, borderTopColor: '#e2e8f0', marginTop: 6, paddingTop: 10 }}>
                  <Text style={styles.utilitySectionTitle}>Chỉ số công tơ ban đầu</Text>
                  <View style={styles.formRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.formSubLabel}>Số điện ban đầu (kWh)</Text>
                      <TextInput
                        style={styles.formInput}
                        keyboardType="numeric"
                        value={formInitialElectric}
                        onChangeText={(val) => setFormInitialElectric(val.replace(/[^0-9]/g, ''))}
                      />
                    </View>
                    {utilitySettings.waterUnit !== 'person' && (
                      <View style={{ flex: 1 }}>
                        <Text style={styles.formSubLabel}>Số nước ban đầu (m³)</Text>
                        <TextInput
                          style={styles.formInput}
                          keyboardType="numeric"
                          value={formInitialWater}
                          onChangeText={(val) => setFormInitialWater(val.replace(/[^0-9]/g, ''))}
                        />
                      </View>
                    )}
                  </View>
                </View>
              </View>

              {/* Amenities */}
              <Text style={styles.formLabel}>Tiện nghi phòng trọ</Text>
              <View style={styles.amenitySelectGrid}>
                {availableAmenities.map((item) => {
                  const isChecked = formAmenities.includes(item)
                  return (
                    <TouchableOpacity
                      key={item}
                      style={[
                        styles.amenitySelectChip,
                        isChecked && styles.amenitySelectChipActive,
                      ]}
                      onPress={() => handleToggleAmenity(item)}
                    >
                      <Text
                        style={[
                          styles.amenitySelectText,
                          isChecked && styles.amenitySelectTextActive,
                        ]}
                      >
                        {item}
                      </Text>
                    </TouchableOpacity>
                  )
                })}
              </View>

              {/* Note */}
              <Text style={styles.formLabel}>Ghi chú thêm (tùy chọn)</Text>
              <TextInput
                style={[styles.formInput, { height: 60, textAlignVertical: 'top' }]}
                placeholder="Ghi chú về đồ dùng, hạn hợp đồng..."
                multiline
                value={formNote}
                onChangeText={setFormNote}
              />
            </ScrollView>

            <View style={styles.modalFooter}>
              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={() => setIsAddModalOpen(false)}
              >
                <Text style={styles.cancelBtnText}>Hủy</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.saveBtn} onPress={handleSaveRoom}>
                <Text style={styles.saveBtnText}>
                  {editingRoom ? 'Cập nhật phòng' : 'Lưu & Thêm phòng'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
          <InAppToast message={toastMessage} />
        </View>
      </Modal>

      {/* Reusable In-App Confirm Modal */}
      {confirmConfig && (
        <ConfirmModal
          visible={confirmConfig.visible}
          title={confirmConfig.title}
          message={confirmConfig.message}
          subMessage={confirmConfig.subMessage}
          confirmText={confirmConfig.confirmText}
          cancelText={confirmConfig.cancelText}
          confirmVariant={confirmConfig.variant}
          onConfirm={confirmConfig.onConfirm}
          onCancel={() => setConfirmConfig(null)}
        />
      )}

      {/* In-App Toast */}
      <InAppToast message={toastMessage} />
    </View>
  )
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#0f172a',
  },
  topHeader: {
    backgroundColor: '#0f172a',
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 14,
    height: 68,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: '#1e293b',
  },
  headerTextGroup: {
    flex: 1,
    paddingRight: 12,
  },
  headerRightGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  screenTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#f8fafc',
    letterSpacing: -0.3,
  },
  screenSubtitle: {
    fontSize: 12,
    color: '#94a3b8',
    marginTop: 2,
  },
  addBtn: {
    height: 34,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: '#1e293b',
    borderWidth: 1,
    borderColor: '#334155',
    justifyContent: 'center',
    alignItems: 'center',
  },
  addBtnText: {
    color: '#f8fafc',
    fontSize: 12,
    fontWeight: '600',
  },
  container: {
    flexGrow: 1,
    backgroundColor: '#f8fafc',
    paddingBottom: 32,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 16,
    marginTop: 14,
    gap: 8,
  },
  searchBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderRadius: 12,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    height: 42,
  },
  floorFilterBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 42,
  },
  floorFilterBtnActive: {
    backgroundColor: '#eff6ff',
    borderColor: '#2563eb',
  },
  floorFilterBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
  },
  floorFilterBtnTextActive: {
    color: '#1d4ed8',
    fontWeight: '700',
  },
  searchIcon: {
    fontSize: 16,
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    paddingVertical: 10,
    fontSize: 13,
    color: '#0f172a',
  },
  clearSearchText: {
    fontSize: 14,
    color: '#94a3b8',
    padding: 4,
  },
  branchScroll: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 8,
  },
  branchChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  branchChipActive: {
    backgroundColor: '#0f172a',
    borderColor: '#0f172a',
  },
  branchChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
  },
  branchChipTextActive: {
    color: '#ffffff',
  },
  statusFilterBar: {
    flexDirection: 'row',
    marginHorizontal: 16,
    backgroundColor: '#f1f5f9',
    borderRadius: 10,
    padding: 3,
    marginBottom: 14,
  },
  filterTab: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    borderRadius: 8,
  },
  filterTabActive: {
    backgroundColor: '#ffffff',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  filterTabText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748b',
  },
  filterTabTextActive: {
    color: '#0f172a',
    fontWeight: '700',
  },
  roomList: {
    paddingHorizontal: 16,
    gap: 6,
  },
  roomCard: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 1,
  },
  roomCardExpanded: {
    borderColor: '#cbd5e1',
  },
  cardHeaderTouchable: {
    paddingVertical: 2,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  roomHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 8,
  },
  roomNumberPill: {
    backgroundColor: '#0f172a',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 6,
    marginRight: 10,
  },
  roomNumberText: {
    color: '#ffffff',
    fontWeight: '800',
    fontSize: 13,
  },
  roomMetaCol: {
    flex: 1,
  },
  roomTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: 2,
  },
  roomSubInfo: {
    fontSize: 11,
    color: '#64748b',
    fontWeight: '500',
  },
  roomHeaderRight: {
    alignItems: 'flex-end',
  },
  headerPrice: {
    fontSize: 13,
    fontWeight: '800',
    color: '#2563eb',
    marginBottom: 3,
  },
  headerPeriod: {
    fontSize: 10,
    fontWeight: '500',
    color: '#64748b',
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
    gap: 4,
  },
  statusAvailable: {
    backgroundColor: '#fefce8',
    borderColor: '#fef08a',
  },
  statusRented: {
    backgroundColor: '#f0fdf4',
    borderColor: '#bbf7d0',
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusBadgeText: {
    fontSize: 10.5,
    fontWeight: '700',
  },
  expandedContent: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  tenantBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#eff6ff',
    padding: 8,
    borderRadius: 8,
    marginBottom: 8,
    gap: 6,
  },
  tenantIcon: {
    fontSize: 14,
  },
  tenantName: {
    fontSize: 12,
    fontWeight: '700',
    color: '#1d4ed8',
  },
  tenantPhone: {
    fontSize: 11,
    color: '#64748b',
  },
  amenityRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 10,
  },
  amenityTag: {
    backgroundColor: '#f1f5f9',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 5,
  },
  amenityText: {
    fontSize: 11,
    color: '#475569',
    fontWeight: '500',
  },
  cardActionsContainer: {
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
    paddingTop: 8,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  actionBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  billBtn: {
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  billBtnText: {
    color: '#334155',
    fontSize: 12,
    fontWeight: '700',
  },
  tenantProfileBtn: {
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  tenantProfileBtnText: {
    color: '#334155',
    fontSize: 12,
    fontWeight: '700',
  },
  checkinBtn: {
    backgroundColor: '#f0fdf4',
    borderWidth: 1,
    borderColor: '#bbf7d0',
  },
  checkinBtnText: {
    color: '#15803d',
    fontSize: 12,
    fontWeight: '700',
  },
  editBtn: {
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  editBtnText: {
    color: '#334155',
    fontSize: 12,
    fontWeight: '700',
  },
  checkoutBtn: {
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  checkoutBtnText: {
    color: '#334155',
    fontSize: 12,
    fontWeight: '700',
  },
  deleteBtn: {
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fecaca',
  },
  deleteBtnText: {
    color: '#dc2626',
    fontSize: 12,
    fontWeight: '700',
  },
  emptyBox: {
    padding: 36,
    alignItems: 'center',
    backgroundColor: '#ffffff',
    marginHorizontal: 16,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  emptyIcon: {
    fontSize: 42,
    marginBottom: 10,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0f172a',
  },
  emptyDesc: {
    fontSize: 12,
    color: '#64748b',
    textAlign: 'center',
    marginTop: 4,
    marginBottom: 16,
  },
  emptyAddBtn: {
    backgroundColor: '#2563eb',
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 999,
  },
  emptyAddBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },

  // Floor Drawer Modal Styles (Kéo từ dưới lên che cả bottom menu)
  floorModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'flex-end',
  },
  floorModalContent: {
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingTop: 18,
    paddingHorizontal: 20,
    paddingBottom: Platform.OS === 'ios' ? 40 : 28,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.12,
    shadowRadius: 10,
    elevation: 24,
  },
  floorModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  floorModalTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0f172a',
  },
  floorModalCloseBtn: {
    padding: 6,
    borderRadius: 8,
    backgroundColor: '#f1f5f9',
  },
  floorOptionsContainer: {
    gap: 8,
  },
  floorOptionItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 12,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  floorOptionItemActive: {
    backgroundColor: '#eff6ff',
    borderColor: '#2563eb',
  },
  floorOptionText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#334155',
  },
  floorOptionTextActive: {
    color: '#1d4ed8',
    fontWeight: '700',
  },
  floorOptionRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  floorOptionCount: {
    fontSize: 13,
    color: '#64748b',
    fontWeight: '500',
  },
  floorOptionCountActive: {
    color: '#2563eb',
    fontWeight: '700',
  },
  checkMark: {
    fontSize: 14,
    fontWeight: '700',
    color: '#2563eb',
  },

  // Modal Styles
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '90%',
    paddingBottom: 24,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0f172a',
  },
  modalCloseBtn: {
    fontSize: 18,
    color: '#64748b',
    padding: 4,
  },
  modalBody: {
    paddingHorizontal: 20,
    paddingVertical: 14,
  },
  formLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
    marginBottom: 6,
    marginTop: 10,
  },
  formInput: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    color: '#0f172a',
  },
  formRow: {
    flexDirection: 'row',
    gap: 12,
  },
  branchSelectGrid: {
    gap: 6,
  },
  branchSelectChip: {
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    backgroundColor: '#f8fafc',
  },
  branchSelectChipActive: {
    borderColor: '#2563eb',
    backgroundColor: '#eff6ff',
  },
  branchSelectText: {
    fontSize: 12,
    color: '#475569',
    fontWeight: '500',
  },
  branchSelectTextActive: {
    color: '#1d4ed8',
    fontWeight: '700',
  },
  typeRow: {
    flexDirection: 'row',
    gap: 10,
  },
  typeBtn: {
    flex: 1,
    paddingVertical: 9,
    alignItems: 'center',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    backgroundColor: '#f8fafc',
  },
  typeBtnActive: {
    backgroundColor: '#eff6ff',
    borderColor: '#2563eb',
  },
  typeBtnText: {
    fontSize: 12,
    color: '#64748b',
    fontWeight: '600',
  },
  typeBtnTextActive: {
    color: '#1d4ed8',
    fontWeight: '700',
  },
  amenitySelectGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  amenitySelectChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  amenitySelectChipActive: {
    backgroundColor: '#eff6ff',
    borderColor: '#93c5fd',
  },
  amenitySelectText: {
    fontSize: 12,
    fontWeight: '500',
    color: '#475569',
  },
  amenitySelectTextActive: {
    color: '#1d4ed8',
  },
  modalFooter: {
    flexDirection: 'row',
    paddingHorizontal: 20,
    paddingTop: 12,
    gap: 12,
  },
  cancelBtn: {
    flex: 1,
    paddingVertical: 12,
    alignItems: 'center',
    borderRadius: 10,
    backgroundColor: '#f1f5f9',
  },
  cancelBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#64748b',
  },
  saveBtn: {
    flex: 2,
    paddingVertical: 12,
    alignItems: 'center',
    borderRadius: 10,
    backgroundColor: '#0f172a',
  },
  saveBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#ffffff',
  },
  crossActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  crossActionBtn: {
    flex: 1,
    paddingVertical: 7,
    paddingHorizontal: 6,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  crossActionText: {
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  roomUtilityBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginTop: 8,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  roomUtilityText: {
    fontSize: 11,
    color: '#334155',
    fontWeight: '600',
  },
  roomUtilityDot: {
    marginHorizontal: 8,
    color: '#94a3b8',
    fontSize: 10,
  },
  utilitySection: {
    backgroundColor: '#f8fafc',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    padding: 12,
    marginTop: 6,
    marginBottom: 8,
  },
  utilityHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  utilitySectionTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0f172a',
  },
  utilityBadge: {
    backgroundColor: '#ecfdf5',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#a7f3d0',
  },
  utilityBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#059669',
  },
  utilitySubText: {
    fontSize: 11,
    color: '#64748b',
    marginBottom: 8,
  },
  formSubLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#475569',
    marginBottom: 4,
  },
})
