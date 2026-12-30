import React, { createContext, useContext, useState, useEffect, useMemo, useRef } from 'react'
import type { MobileRoom, HouseBranch, RoomStatus } from '../types/room'
import { mobileRoomApi, mobileHouseApi } from '../services/api'
import { useAuth } from './AuthContext'

interface CreateHouseInput {
  name: string
  address: string
  city?: string
  district?: string
  description?: string
}

interface RoomContextType {
  rooms: MobileRoom[]
  allRooms: MobileRoom[]
  branches: HouseBranch[]
  activeHouseId: string | null
  activeHouse: HouseBranch | null
  hasLoadedHouses: boolean
  needsHouseSelection: boolean
  isLoading: boolean
  selectHouse: (houseId: string) => void
  dismissHouseSelection: () => void
  addHouse: (data: CreateHouseInput) => Promise<{ success: boolean; house?: HouseBranch; error?: string }>
  updateHouse: (id: string, data: Partial<CreateHouseInput>) => Promise<{ success: boolean; error?: string }>
  deleteHouse: (id: string) => Promise<{ success: boolean; error?: string }>
  refreshRooms: () => Promise<void>
  getRoomsByOwner: (ownerEmail?: string) => MobileRoom[]
  addRoom: (room: Omit<MobileRoom, 'id'>) => Promise<void>
  updateRoom: (id: string, updatedData: Partial<MobileRoom>) => Promise<void>
  deleteRoom: (id: string) => Promise<void>
  toggleRoomStatus: (id: string) => Promise<void>
  togglePublishRoom: (id: string) => Promise<void>
  occupyRoom: (roomNumber: string, houseName?: string, tenantName?: string, tenantPhone?: string) => Promise<void>
  vacateRoom: (roomNumber: string, houseName?: string) => Promise<void>
}

const RoomContext = createContext<RoomContextType | undefined>(undefined)

export const parseRoomNumber = (title: string | undefined, id: any): string => {
  if (!title) return `P.${id}`
  const t = title.trim()

  // 1. Format "SốPhòng - Tiêu đề" (VD: "201 - Phòng 201", "P.101 - Studio", "Ps2 - Q", "1 - 1")
  if (t.includes(' - ')) {
    const prefix = t.split(' - ')[0].trim()
    const stripped = prefix.replace(/^Phòng\s+/i, '').trim()
    if (stripped) return stripped
    if (prefix) return prefix
  }

  // 2. Format "Phòng 101", "P.102", "Phòng A1"
  const prefixMatch = t.match(/^(?:Phòng\s*)?([A-Za-z0-9._-]+)/i)
  if (prefixMatch && prefixMatch[1]) {
    return prefixMatch[1].trim()
  }

  // 3. Nếu tên phòng ngắn (VD: "c", "101", "A1") -> lấy nguyên tên người dùng đặt
  if (t.length <= 15) {
    return t
  }

  return t.slice(0, 15)
}

export function RoomProvider({ children }: { children: React.ReactNode }) {
  const { user, isAuthenticated } = useAuth()
  const [allRooms, setAllRooms] = useState<MobileRoom[]>([])
  const [branches, setBranches] = useState<HouseBranch[]>([])
  const [activeHouseId, setActiveHouseId] = useState<string | null>(null)
  const [hasLoadedHouses, setHasLoadedHouses] = useState(false)
  const [needsHouseSelection, setNeedsHouseSelection] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const hasPromptedSessionRef = useRef(false)

  const activeHouse = useMemo(() => {
    if (branches.length === 0) return null
    if (activeHouseId) {
      const matched = branches.find((b) => String(b.id) === String(activeHouseId))
      if (matched) return matched
    }
    return branches[0]
  }, [branches, activeHouseId])

  const effectiveHouseId = activeHouse?.id || null

  const rooms = useMemo(() => {
    if (!effectiveHouseId || !activeHouse) return allRooms
    return allRooms.filter((r) => {
      if (r.boardingHouseId) return String(r.boardingHouseId) === String(effectiveHouseId)
      if (r.houseName && activeHouse.name) {
        return r.houseName.trim().toLowerCase() === activeHouse.name.trim().toLowerCase()
      }
      return branches.length <= 1
    })
  }, [allRooms, effectiveHouseId, activeHouse, branches.length])

  // Fetch rooms & houses from MySQL backend for the current landlord
  const refreshRooms = async (preferredHouseId?: string) => {
    setIsLoading(true)
    try {
      const res = await mobileRoomApi.getRooms()
      if (res && Array.isArray(res.rooms)) {
        const mapped: MobileRoom[] = res.rooms.map((r: any) => ({
          id: String(r.id),
          boardingHouseId:
            r.boardingHouseId != null
              ? String(r.boardingHouseId)
              : r.boarding_house_id != null
                ? String(r.boarding_house_id)
                : undefined,
          houseName: r.houseName || r.house_name || (r.address ? r.address.split(',')[0] : 'Dãy trọ chính'),
          roomNumber: parseRoomNumber(r.title, r.id),
          title: r.title || '',
          price: r.price != null ? Number(r.price) : 2500000,
          area: r.area != null ? Number(r.area) : 20,
          roomType: r.roomType || 'private',
          status: r.status || 'available',
          ownerEmail: r.ownerEmail || r.owner_email || '',
          tenantName: r.tenantName || r.tenant_name || (r.status === 'rented' ? 'Khách thuê' : undefined),
          tenantPhone: r.tenantPhone || r.tenant_phone || undefined,
          amenities: Array.isArray(r.amenities) ? r.amenities : [],
          floor: r.floor || 1,
          note: r.note ?? r.description ?? '',
          isPublished: Boolean(r.isPublished ?? r.is_published),
          electricRate: r.electricRate != null ? Number(r.electricRate) : undefined,
          waterRate: r.waterRate != null ? Number(r.waterRate) : undefined,
          internetFee: r.internetFee != null ? Number(r.internetFee) : undefined,
          trashFee: r.trashFee != null ? Number(r.trashFee) : undefined,
          initialElectricMeter:
            r.initialElectricMeter != null
              ? Number(r.initialElectricMeter)
              : r.initial_electric_meter != null
                ? Number(r.initial_electric_meter)
                : 0,
          initialWaterMeter:
            r.initialWaterMeter != null
              ? Number(r.initialWaterMeter)
              : r.initial_water_meter != null
                ? Number(r.initial_water_meter)
                : 0,
        }))
        setAllRooms(mapped)
      } else {
        setAllRooms([])
      }
    } catch (e: any) {
      console.log('Mobile room fetch error:', e.message)
      setAllRooms([])
    }

    try {
      const houseRes = await mobileHouseApi.getHouses()
      if (houseRes && Array.isArray(houseRes.houses)) {
        const mappedHouses: HouseBranch[] = houseRes.houses.map((h: any) => ({
          id: String(h.id),
          name: h.name,
          address: h.address,
          city: h.city || 'Đà Nẵng',
          district: h.district || '',
          description: h.description || '',
          totalRooms: Number(h.totalRooms) || 0,
        }))
        setBranches(mappedHouses)

        setActiveHouseId((prev) => {
          if (preferredHouseId && mappedHouses.some((h) => h.id === preferredHouseId)) {
            return preferredHouseId
          }
          if (prev && mappedHouses.some((h) => h.id === prev)) {
            return prev
          }
          return mappedHouses[0]?.id || null
        })

        // Luôn hiển thị trang chọn dãy trọ 1 lần khi đăng nhập mới hoặc mở lại ứng dụng sau khi tắt đa nhiệm
        if (!hasPromptedSessionRef.current && !preferredHouseId) {
          hasPromptedSessionRef.current = true
          setNeedsHouseSelection(true)
        }
      } else {
        setBranches([])
        setActiveHouseId(null)
        if (!hasPromptedSessionRef.current && !preferredHouseId) {
          hasPromptedSessionRef.current = true
          setNeedsHouseSelection(true)
        }
      }
    } catch (e: any) {
      setBranches([])
      if (!hasPromptedSessionRef.current && !preferredHouseId) {
        hasPromptedSessionRef.current = true
        setNeedsHouseSelection(true)
      }
    } finally {
      setHasLoadedHouses(true)
      setIsLoading(false)
    }
  }

  useEffect(() => {
    hasPromptedSessionRef.current = false
    setNeedsHouseSelection(false)
    setHasLoadedHouses(false)
    if (!isAuthenticated) {
      setAllRooms([])
      setBranches([])
      setActiveHouseId(null)
      return
    }
    refreshRooms()
  }, [user?.id, isAuthenticated])

  const selectHouse = (houseId: string) => {
    setActiveHouseId(String(houseId))
    setNeedsHouseSelection(false)
  }

  const dismissHouseSelection = () => {
    setNeedsHouseSelection(false)
  }

  const addHouse = async (
    data: CreateHouseInput
  ): Promise<{ success: boolean; house?: HouseBranch; error?: string }> => {
    try {
      const res = await mobileHouseApi.createHouse({
        name: data.name.trim(),
        address: data.address.trim(),
        city: data.city?.trim() || 'Đà Nẵng',
        district: data.district?.trim() || undefined,
        description: data.description?.trim() || undefined,
      })
      const createdId = res?.house?.id != null ? String(res.house.id) : undefined
      hasPromptedSessionRef.current = true
      setNeedsHouseSelection(false)
      await refreshRooms(createdId)
      const createdBranch: HouseBranch | undefined = res?.house
        ? {
            id: String(res.house.id),
            name: res.house.name,
            address: res.house.address,
            city: res.house.city,
            district: res.house.district,
            description: res.house.description,
            totalRooms: 0,
          }
        : undefined
      return { success: true, house: createdBranch }
    } catch (err: any) {
      return { success: false, error: err?.message || 'Không thể tạo dãy trọ mới' }
    }
  }

  const updateHouse = async (
    id: string,
    data: Partial<CreateHouseInput>
  ): Promise<{ success: boolean; error?: string }> => {
    try {
      await mobileHouseApi.updateHouse(id, data)
      await refreshRooms(id)
      return { success: true }
    } catch (err: any) {
      return { success: false, error: err?.message || 'Không thể cập nhật thông tin dãy trọ' }
    }
  }

  const deleteHouse = async (id: string): Promise<{ success: boolean; error?: string }> => {
    try {
      await mobileHouseApi.deleteHouse(id)
      const remaining = branches.filter((b) => String(b.id) !== String(id))
      const nextId =
        String(activeHouseId) === String(id) ? remaining[0]?.id : activeHouseId || remaining[0]?.id
      await refreshRooms(nextId)
      return { success: true }
    } catch (err: any) {
      return { success: false, error: err?.message || 'Không thể xóa dãy trọ này' }
    }
  }

  const getRoomsByOwner = (ownerEmail?: string) => {
    if (!ownerEmail) return rooms
    const filtered = rooms.filter(
      (r) => !r.ownerEmail || r.ownerEmail.toLowerCase() === ownerEmail.toLowerCase()
    )
    return filtered.length > 0 ? filtered : rooms
  }

  const addRoom = async (roomData: Omit<MobileRoom, 'id'>) => {
    try {
      const targetHouseId = roomData.boardingHouseId
        ? Number(roomData.boardingHouseId)
        : effectiveHouseId
          ? Number(effectiveHouseId)
          : branches[0]?.id
            ? Number(branches[0].id)
            : undefined
      const res = await mobileRoomApi.createRoom({
        boardingHouseId: targetHouseId,
        title: `${roomData.roomNumber} - ${roomData.title}`,
        description: roomData.note || '',
        price: roomData.price,
        roomType: roomData.roomType,
        area: roomData.area,
        floor: Number(roomData.floor) || 1,
        amenities: roomData.amenities,
        isPublished: false, // Phòng tạo trên mobile là phòng nội bộ, không tự đăng lên web
        electricRate: roomData.electricRate,
        waterRate: roomData.waterRate,
        internetFee: roomData.internetFee,
        trashFee: roomData.trashFee,
        initialElectricMeter: roomData.initialElectricMeter ?? 0,
        initialWaterMeter: roomData.initialWaterMeter ?? 0,
      })
      if (res && res.room) {
        await refreshRooms(effectiveHouseId || undefined)
        return
      }
    } catch (e: any) {
      console.log('Mobile create room backend error:', e.message)
    }

    const newRoom: MobileRoom = {
      ...roomData,
      boardingHouseId: roomData.boardingHouseId || effectiveHouseId || undefined,
      houseName: activeHouse?.name || roomData.houseName || 'Dãy trọ chính',
      floor: Number(roomData.floor) || 1,
      id: `m_room_${Date.now()}`,
      ownerEmail: user?.email || roomData.ownerEmail || '',
    }
    setAllRooms((prev) => [newRoom, ...prev])
  }

  const updateRoom = async (id: string, updatedData: Partial<MobileRoom>) => {
    setAllRooms((prev) =>
      prev.map((room) => (room.id === id ? { ...room, ...updatedData } : room))
    )

    try {
      const payload: any = { ...updatedData }
      if (updatedData.note !== undefined && payload.description === undefined) {
        payload.description = updatedData.note
      }
      if (updatedData.roomNumber && updatedData.title) {
        if (!updatedData.title.startsWith(updatedData.roomNumber)) {
          payload.title = `${updatedData.roomNumber} - ${updatedData.title}`
        }
      }
      if (updatedData.floor !== undefined) {
        payload.floor = Number(updatedData.floor) || 1
      }
      await mobileRoomApi.updateRoom(id, payload)
    } catch (e: any) {
      console.log('Mobile update room error:', e.message)
    }
  }

  const deleteRoom = async (id: string) => {
    setAllRooms((prev) => prev.filter((room) => room.id !== id))
    try {
      await mobileRoomApi.deleteRoom(id)
    } catch (e: any) {
      console.log('Mobile delete room error:', e.message)
    }
  }

  const normalizeRoomCode = (val?: string) =>
    String(val || '')
      .trim()
      .toLowerCase()
      .replace(/^phòng\s*/i, '')
      .replace(/^p\.\s*/i, '')

  const findRoomForHouse = (roomNumber: string, houseName?: string): MobileRoom | undefined => {
    const rawTarget = String(roomNumber || '').trim().toLowerCase()
    const normTarget = normalizeRoomCode(roomNumber)
    if (!rawTarget) return undefined

    const inHouse = allRooms.filter((room) => {
      if (effectiveHouseId && room.boardingHouseId) {
        return String(room.boardingHouseId) === String(effectiveHouseId)
      }
      if (houseName && room.houseName) {
        return room.houseName.trim().toLowerCase() === houseName.trim().toLowerCase()
      }
      return branches.length <= 1
    })

    return (
      inHouse.find((r) => (r.roomNumber || '').trim().toLowerCase() === rawTarget) ||
      inHouse.find((r) => normalizeRoomCode(r.roomNumber) === normTarget)
    )
  }

  const toggleRoomStatus = async (id: string) => {
    // Tính trạng thái mới TRƯỚC setAllRooms để tương thích hoàn toàn với React 19 automatic batching
    const existing = allRooms.find((r) => r.id === id)
    if (!existing) return
    const nextStatus: RoomStatus = existing.status === 'rented' ? 'available' : 'rented'

    setAllRooms((prev) =>
      prev.map((room) =>
        room.id === id
          ? {
              ...room,
              status: nextStatus,
              tenantName: nextStatus === 'available' ? undefined : room.tenantName || 'Khách thuê mới',
              tenantPhone: nextStatus === 'available' ? undefined : room.tenantPhone,
            }
          : room
      )
    )

    try {
      await mobileRoomApi.updateRoom(id, { status: nextStatus })
    } catch (e: any) {
      console.log('Mobile toggle status error:', e.message)
      await refreshRooms(effectiveHouseId || undefined)
    }
  }

  const togglePublishRoom = async (id: string) => {
    const target = allRooms.find((r) => r.id === id)
    const nextPublished = !target?.isPublished

    // Cập nhật giao diện tức thì (optimistic UI)
    setAllRooms((prev) =>
      prev.map((r) => (r.id === id ? { ...r, isPublished: nextPublished } : r))
    )

    try {
      await mobileRoomApi.publishRoom(id, nextPublished)
    } catch (e: any) {
      console.log('Mobile toggle publish error:', e.message)
      await refreshRooms(effectiveHouseId || undefined)
    }
  }

  const occupyRoom = async (roomNumber: string, houseName?: string, tenantName?: string, tenantPhone?: string) => {
    const matched = findRoomForHouse(roomNumber, houseName)
    if (!matched) return
    const matchedId = matched.id
    const cleanPhone = tenantPhone?.trim() ? tenantPhone.trim() : undefined

    setAllRooms((prev) =>
      prev.map((room) =>
        room.id === matchedId
          ? {
              ...room,
              status: 'rented' as RoomStatus,
              tenantName: tenantName || 'Khách thuê',
              tenantPhone: cleanPhone,
            }
          : room
      )
    )

    try {
      await mobileRoomApi.updateRoom(matchedId, { status: 'rented' })
    } catch (e: any) {
      console.log('Mobile occupyRoom sync error:', e.message)
    }
  }

  const vacateRoom = async (roomNumber: string, houseName?: string) => {
    const matched = findRoomForHouse(roomNumber, houseName)
    if (!matched) return
    const matchedId = matched.id

    setAllRooms((prev) =>
      prev.map((room) =>
        room.id === matchedId
          ? {
              ...room,
              status: 'available' as RoomStatus,
              tenantName: undefined,
              tenantPhone: undefined,
            }
          : room
      )
    )

    try {
      await mobileRoomApi.updateRoom(matchedId, { status: 'available' })
    } catch (e: any) {
      console.log('Mobile vacateRoom sync error:', e.message)
    }
  }

  return (
    <RoomContext.Provider
      value={{
        rooms,
        allRooms,
        branches,
        activeHouseId: effectiveHouseId,
        activeHouse,
        hasLoadedHouses,
        needsHouseSelection,
        isLoading,
        selectHouse,
        dismissHouseSelection,
        addHouse,
        updateHouse,
        deleteHouse,
        refreshRooms: () => refreshRooms(effectiveHouseId || undefined),
        getRoomsByOwner,
        addRoom,
        updateRoom,
        deleteRoom,
        toggleRoomStatus,
        togglePublishRoom,
        occupyRoom,
        vacateRoom,
      }}
    >
      {children}
    </RoomContext.Provider>
  )
}

export function useRooms() {
  const context = useContext(RoomContext)
  if (!context) {
    throw new Error('useRooms must be used within a RoomProvider')
  }
  return context
}
