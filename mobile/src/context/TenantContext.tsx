import React, { createContext, useContext, useState, useEffect } from 'react'
import type { Tenant, ContractStatus, Roommate } from '../types/tenant'
import { mobileTenantApi } from '../services/api'
import { useAuth } from './AuthContext'
import { useRooms, parseRoomNumber } from './RoomContext'

interface TenantContextType {
  tenants: Tenant[]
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
  const { rooms, occupyRoom, vacateRoom } = useRooms()
  const [tenants, setTenants] = useState<Tenant[]>([])
  const [isLoading, setIsLoading] = useState(false)

  const refreshTenants = async () => {
    setIsLoading(true)
    try {
      const res = await mobileTenantApi.getTenants()
      if (res && Array.isArray(res.tenants)) {
        const mapped: Tenant[] = res.tenants.map((t: any) => {
          let resolvedRoomNum = t.roomNumber || ''
          const matchedRoom = rooms.find((r) => String(r.id) === String(t.roomId))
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
        setTenants(mapped)
      } else {
        setTenants([])
      }
    } catch (e: any) {
      console.log('Mobile tenant fetch error:', e.message)
      setTenants([])
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    if (!isAuthenticated) {
      setTenants([])
      return
    }
    refreshTenants()
  }, [user?.id, isAuthenticated])

  const getTenantsByHouse = (houseName?: string) => {
    if (!houseName || houseName === 'all') return tenants
    return tenants.filter((t) => t.houseName.toLowerCase() === houseName.toLowerCase())
  }

  const addTenant = async (tenantData: Omit<Tenant, 'id' | 'contractNumber'>) => {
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
        roomId: tenantData.roomId,
        roomNumber: tenantData.roomNumber,
        rentStartDate: tenantData.rentStartDate,
        rentEndDate: tenantData.rentEndDate,
        deposit: tenantData.deposit,
        monthlyRent: tenantData.monthlyRent,
        roommates: tenantData.roommates || [],
      })
      if (res && res.tenant) {
        setTenants((prev) => [res.tenant, ...prev])
        return
      }
    } catch (e: any) {
      console.log('Mobile create tenant error:', e.message)
    }

    const nextSeq = tenants.length + 1
    const newTenant: Tenant = {
      ...tenantData,
      roommates: tenantData.roommates || [],
      id: `tenant_${Date.now()}`,
      contractNumber: `HD-2026-${String(nextSeq).padStart(3, '0')}`,
    }
    setTenants((prev) => [newTenant, ...prev])
  }

  const updateTenant = async (id: string, updatedData: Partial<Tenant>) => {
    const target = tenants.find((t) => t.id === id)
    setTenants((prev) =>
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
        status: updatedData.status,
        roommates: updatedData.roommates,
        deposit: updatedData.deposit,
        monthlyRent: updatedData.monthlyRent,
        rentStartDate: updatedData.rentStartDate,
        rentEndDate: updatedData.rentEndDate,
      })

      if (res && res.tenant) {
        setTenants((prev) =>
          prev.map((item) =>
            item.id === id
              ? {
                  ...item,
                  ...updatedData,
                  contractNumber: res.tenant.contractNumber || item.contractNumber,
                  roomId: res.tenant.roomId ? String(res.tenant.roomId) : item.roomId,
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
    const target = tenants.find((t) => t.id === tenantId)
    if (!target) return

    const newRoommate: Roommate = {
      ...roommateData,
      id: `rm_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    }

    const updatedRoommates = [...(target.roommates || []), newRoommate]
    await updateTenant(tenantId, { roommates: updatedRoommates })
  }

  const removeRoommate = async (tenantId: string, roommateId: string) => {
    const target = tenants.find((t) => t.id === tenantId)
    if (!target) return

    const updatedRoommates = (target.roommates || []).filter((r) => r.id !== roommateId)
    await updateTenant(tenantId, { roommates: updatedRoommates })
  }

  const deleteTenant = async (id: string) => {
    const target = tenants.find((t) => t.id === id)
    // 1. Cập nhật state local ngay lập tức để thẻ biến mất chỉ sau 1 lần bấm
    setTenants((prev) => prev.filter((item) => item.id !== id))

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
    const target = tenants.find((t) => t.id === id)
    if (target && (status === 'terminated' || status === 'expired') && target.roomNumber) {
      await vacateRoom(target.roomNumber, target.houseName)
    } else if (target && status === 'active' && target.roomNumber) {
      await occupyRoom(target.roomNumber, target.houseName, target.name, target.phone)
    }

    setTenants((prev) =>
      prev.map((item) => (item.id === id ? { ...item, status } : item))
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
