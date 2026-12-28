import React, { createContext, useContext, useState, useEffect, useMemo } from 'react'
import type { Tenant, ContractStatus, Roommate } from '../types/tenant'
import { mobileTenantApi } from '../services/api'
import { useAuth } from './AuthContext'
import { useRooms, parseRoomNumber } from './RoomContext'

interface TenantContextType {
  tenants: Tenant[]
  allTenants: Tenant[]
  isLoading: boolean
  refreshTenants: () => Promise<void>
  addTenant: (tenant: Omit<Tenant, 'id' | 'contractNumber'>) => Promise<void>
  updateTenant: (id: string, updatedData: Partial<Tenant>) => Promise<void>
  deleteTenant: (id: string) => Promise<void>
  updateContractStatus: (id: string, status: ContractStatus) => Promise<void>
  getTenantsByHouse: (houseName?: string) => Tenant[]
  addRoommate: (tenantId: string, roommate: Omit<Roommate, 'id'>) => Promise<void>
  removeRoommate: (tenantId: string, roommateId: string) => Promise<void>
}

const TenantContext = createContext<TenantContextType | undefined>(undefined)

export function TenantProvider({ children }: { children: React.ReactNode }) {
  const { user, isAuthenticated } = useAuth()
  const { rooms, allRooms, branches, activeHouseId, activeHouse, occupyRoom, vacateRoom } = useRooms()
  const [allTenants, setAllTenants] = useState<Tenant[]>([])
  const [isLoading, setIsLoading] = useState(false)

  const tenants = useMemo(() => {
    if (!activeHouseId || !activeHouse) return allTenants
    const activeRoomIds = new Set(rooms.map((r) => String(r.id)))
    return allTenants.filter((t) => {
      if (t.boardingHouseId) return String(t.boardingHouseId) === String(activeHouseId)
      if (t.roomId && activeRoomIds.has(String(t.roomId))) return true
      if (t.houseName && activeHouse.name) {
        return t.houseName.trim().toLowerCase() === activeHouse.name.trim().toLowerCase()
      }
      return branches.length <= 1
    })
  }, [allTenants, activeHouseId, activeHouse, rooms, branches.length])

  const refreshTenants = async () => {
    setIsLoading(true)
    try {
      const res = await mobileTenantApi.getTenants()
      if (res && Array.isArray(res.tenants)) {
        const mapped: Tenant[] = res.tenants.map((t: any) => {
          let resolvedRoomNum = t.roomNumber || ''
          const matchedRoom = allRooms.find((r) => String(r.id) === String(t.roomId))
          if (matchedRoom) {
            resolvedRoomNum = matchedRoom.roomNumber
          } else if (t.roomTitle) {
            resolvedRoomNum = parseRoomNumber(t.roomTitle, t.roomId)
          } else if (resolvedRoomNum.startsWith('P.') && String(t.roomId) && resolvedRoomNum === `P.${t.roomId}`) {
            resolvedRoomNum = parseRoomNumber(t.roomTitle, t.roomId)
          }

          return {
            id: String(t.id),
            contractNumber: t.contractNumber || `HD-2026-${String(t.id).padStart(3, '0')}`,
            name: t.name || t.fullName || 'Khách thuê',
            phone: t.phone || '',
            email: t.email || '',
            idCard: t.identityNumber || t.idCard || '',
            hometown: t.hometown || '',
            job: t.job || '',
            roomId: String(t.roomId || t.id),
            roomNumber: resolvedRoomNum || t.roomNumber || `P.${t.id}`,
            roomTitle: t.roomTitle || (matchedRoom ? matchedRoom.title : ''),
            boardingHouseId:
              t.boardingHouseId != null
                ? String(t.boardingHouseId)
                : t.boarding_house_id != null
                  ? String(t.boarding_house_id)
                  : matchedRoom?.boardingHouseId,
            houseName: t.houseName || (matchedRoom ? matchedRoom.houseName : 'Nhà trọ'),
            rentStartDate: t.rentStartDate || '2026-01-01',
            rentEndDate: t.rentEndDate || '2026-12-31',
            deposit: Number(t.deposit) || 0,
            monthlyRent: Number(t.monthlyRent) || 0,
            status: (t.status === 'cancelled' || t.status === 'terminated')
              ? 'terminated'
              : (t.status === 'expired' ? 'expired' : (t.status || 'active')),
            notes: t.notes || t.note || '',
            roommates: Array.isArray(t.roommates) ? t.roommates : [],
          }
        })
        setAllTenants(mapped)
      } else {
        setAllTenants([])
      }
    } catch (e: any) {
      console.log('Mobile tenant fetch error:', e.message)
      setAllTenants([])
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    if (!isAuthenticated) {
      setAllTenants([])
      return
    }
    refreshTenants()
  }, [user?.id, isAuthenticated])

  const getTenantsByHouse = (houseName?: string) => {
    if (!houseName || houseName === 'all') return tenants
    return tenants.filter((t) => t.houseName.toLowerCase() === houseName.toLowerCase())
  }

  const addTenant = async (tenantData: Omit<Tenant, 'id' | 'contractNumber'>) => {
    const matchedRoom = rooms.find(
      (r) =>
        (tenantData.roomId && String(r.id) === String(tenantData.roomId)) ||
        (tenantData.roomNumber &&
          r.roomNumber.toLowerCase() === tenantData.roomNumber.toLowerCase())
    )
    const resolvedRoomId = matchedRoom?.id || tenantData.roomId
    const resolvedHouseId =
      tenantData.boardingHouseId || matchedRoom?.boardingHouseId || activeHouseId || undefined

    // Tự động đồng bộ sang Phòng trọ tương ứng -> Đã thuê
    if (tenantData.roomNumber) {
      await occupyRoom(tenantData.roomNumber, tenantData.houseName, tenantData.name, tenantData.phone)
    }

    try {
      const res = await mobileTenantApi.createTenant({
        fullName: tenantData.name,
        name: tenantData.name,
        email: tenantData.email,
        phone: tenantData.phone,
        identityNumber: tenantData.idCard,
        idCard: tenantData.idCard,
        hometown: tenantData.hometown,
        job: tenantData.job,
        note: tenantData.notes,
        roomId: resolvedRoomId,
        roomNumber: tenantData.roomNumber,
        boardingHouseId:
          resolvedHouseId && !isNaN(Number(resolvedHouseId)) ? Number(resolvedHouseId) : undefined,
        rentStartDate: tenantData.rentStartDate,
        rentEndDate: tenantData.rentEndDate,
        deposit: tenantData.deposit,
        monthlyRent: tenantData.monthlyRent,
        roommates: tenantData.roommates || [],
      })
      if (res && res.tenant) {
        const createdTenant: Tenant = {
          ...res.tenant,
          boardingHouseId: res.tenant.boardingHouseId
            ? String(res.tenant.boardingHouseId)
            : resolvedHouseId,
        }
        setAllTenants((prev) => [createdTenant, ...prev])
        return
      }
    } catch (e: any) {
      console.log('Mobile create tenant error:', e.message)
    }

    const nextSeq = allTenants.length + 1
    const newTenant: Tenant = {
      ...tenantData,
      roomId: resolvedRoomId || tenantData.roomId,
      boardingHouseId: resolvedHouseId,
      houseName: activeHouse?.name || tenantData.houseName,
      roommates: tenantData.roommates || [],
      id: `tenant_${Date.now()}`,
      contractNumber: `HD-2026-${String(nextSeq).padStart(3, '0')}`,
    }
    setAllTenants((prev) => [newTenant, ...prev])
  }

  const updateTenant = async (id: string, updatedData: Partial<Tenant>) => {
    const target = allTenants.find((t) => t.id === id)
    setAllTenants((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...updatedData } : item))
    )

    try {
      const res = await mobileTenantApi.updateTenant(id, {
        fullName: updatedData.name,
        email: updatedData.email,
        phone: updatedData.phone,
        identityNumber: updatedData.idCard,
        hometown: updatedData.hometown,
        job: updatedData.job,
        note: updatedData.notes,
        roomId: updatedData.roomId,
        roomNumber: updatedData.roomNumber,
        boardingHouseId:
          updatedData.boardingHouseId || target?.boardingHouseId || activeHouseId || undefined,
        status: updatedData.status,
        roommates: updatedData.roommates,
        deposit: updatedData.deposit,
        monthlyRent: updatedData.monthlyRent,
        rentStartDate: updatedData.rentStartDate,
        rentEndDate: updatedData.rentEndDate,
      })

      if (res && res.tenant) {
        setAllTenants((prev) =>
          prev.map((item) =>
            item.id === id
              ? {
                  ...item,
                  ...updatedData,
                  contractNumber: res.tenant.contractNumber || item.contractNumber,
                  roomId: res.tenant.roomId ? String(res.tenant.roomId) : item.roomId,
                  boardingHouseId: res.tenant.boardingHouseId
                    ? String(res.tenant.boardingHouseId)
                    : item.boardingHouseId,
                  status: res.tenant.status === 'active' ? 'active' : (res.tenant.status || item.status),
                }
              : item
          )
        )
      }

      // Chỉ đồng bộ trạng thái phòng sang Đang thuê sau khi lưu hợp đồng thành công trên DB
      if (updatedData.status === 'active' && updatedData.roomNumber) {
        const roomNum = updatedData.roomNumber
        const hName = updatedData.houseName || target?.houseName || 'Nhà trọ'
        const tName = updatedData.name || target?.name || 'Khách thuê'
        const tPhone = updatedData.phone || target?.phone || ''
        await occupyRoom(roomNum, hName, tName, tPhone)
      }
    } catch (e: any) {
      console.log('Mobile update tenant error:', e.message)
      // Hoàn tác dữ liệu local về đúng trạng thái thực tế trong DB nếu backend lỗi
      await refreshTenants()
      throw e
    }
  }

  const addRoommate = async (tenantId: string, roommateData: Omit<Roommate, 'id'>) => {
    const target = allTenants.find((t) => t.id === tenantId)
    if (!target) return

    const newRoommate: Roommate = {
      ...roommateData,
      id: `rm_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    }

    const updatedRoommates = [...(target.roommates || []), newRoommate]
    await updateTenant(tenantId, { roommates: updatedRoommates })
  }

  const removeRoommate = async (tenantId: string, roommateId: string) => {
    const target = allTenants.find((t) => t.id === tenantId)
    if (!target) return

    const updatedRoommates = (target.roommates || []).filter((r) => r.id !== roommateId)
    await updateTenant(tenantId, { roommates: updatedRoommates })
  }

  const deleteTenant = async (id: string) => {
    const target = allTenants.find((t) => t.id === id)
    // 1. Cập nhật state local ngay lập tức để thẻ biến mất chỉ sau 1 lần bấm
    setAllTenants((prev) => prev.filter((item) => item.id !== id))

    // 2. Gửi lệnh xóa lên database backend
    try {
      await mobileTenantApi.deleteTenant(id)
    } catch (e: any) {
      console.log('Mobile delete tenant error:', e.message)
    }

    // 3. Chỉ vacateRoom nếu khách đó đang ở trạng thái active
    if (target && target.status === 'active' && target.roomNumber) {
      await vacateRoom(target.roomNumber, target.houseName)
    }
  }

  const updateContractStatus = async (id: string, status: ContractStatus) => {
    const target = allTenants.find((t) => t.id === id)
    if (target && (status === 'terminated' || status === 'expired') && target.roomNumber) {
      await vacateRoom(target.roomNumber, target.houseName)
    } else if (target && status === 'active' && target.roomNumber) {
      await occupyRoom(target.roomNumber, target.houseName, target.name, target.phone)
    }

    setAllTenants((prev) =>
      prev.map((item) =>
        item.id === id
          ? {
              ...item,
              status,
              ...(status === 'terminated' ? { roommates: [] } : {}),
            }
          : item
      )
    )

    try {
      await mobileTenantApi.updateTenant(id, { status })
    } catch (e: any) {
      console.log('Mobile updateContractStatus backend error:', e.message)
    }
  }

  return (
    <TenantContext.Provider
      value={{
        tenants,
        allTenants,
        isLoading,
        refreshTenants,
        addTenant,
        updateTenant,
        deleteTenant,
        updateContractStatus,
        getTenantsByHouse,
        addRoommate,
        removeRoommate,
      }}
    >
      {children}
    </TenantContext.Provider>
  )
}

export function useTenants() {
  const context = useContext(TenantContext)
  if (!context) {
    throw new Error('useTenants must be used within a TenantProvider')
  }
  return context
}
