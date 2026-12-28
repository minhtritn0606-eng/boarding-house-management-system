import React, { createContext, useContext, useState, useEffect, useMemo } from 'react'
import type { BillItem, UtilitySettings, BillStatus } from '../types/bill'
import { mobileBillApi, mobileHouseApi } from '../services/api'
import { useAuth } from './AuthContext'
import { useRooms } from './RoomContext'

interface BillContextType {
  bills: BillItem[]
  allBills: BillItem[]
  isLoading: boolean
  refreshBills: () => Promise<void>
  utilitySettings: UtilitySettings
  updateUtilitySettings: (settings: Partial<UtilitySettings>) => Promise<void>
  addBill: (bill: Omit<BillItem, 'id' | 'electricUsage' | 'electricAmount' | 'waterUsage' | 'waterAmount' | 'totalAmount'>) => Promise<void>
  updateBill: (id: string, updatedData: Partial<BillItem>) => Promise<void>
  deleteBill: (id: string) => Promise<void>
  markAsPaid: (id: string, method?: 'cash' | 'banking') => Promise<void>
  getBillsByMonth: (month: number, year: number) => BillItem[]
  getLastBillForRoom: (roomNumber: string, houseName?: string) => BillItem | undefined
  totalUnpaidAmount: number
  totalPaidAmount: number
}

const DEFAULT_UTILITY_SETTINGS: UtilitySettings = {
  electricRate: 3500,
  waterRate: 15000,
  waterUnit: 'm3',
  internetFee: 100000,
  trashFee: 30000,
  internetUnit: 'room',
  trashUnit: 'room',
  paymentDueDay: 25,
}

const BillContext = createContext<BillContextType | undefined>(undefined)

export function BillProvider({ children }: { children: React.ReactNode }) {
  const { user, isAuthenticated } = useAuth()
  const { rooms, branches, activeHouseId, activeHouse } = useRooms()
  const [allBills, setAllBills] = useState<BillItem[]>([])
  const [utilitySettings, setUtilitySettings] = useState<UtilitySettings>(DEFAULT_UTILITY_SETTINGS)
  const [isLoading, setIsLoading] = useState(false)

  const targetHouseId = Number(activeHouseId || branches[0]?.id) || null

  const bills = useMemo(() => {
    if (!activeHouseId || !activeHouse) return allBills
    const activeRoomIds = new Set(rooms.map((r) => String(r.id)))
    return allBills.filter((b) => {
      if (b.boardingHouseId) return String(b.boardingHouseId) === String(activeHouseId)
      if (b.roomId && activeRoomIds.has(String(b.roomId))) return true
      if (b.houseName && activeHouse.name) {
        return b.houseName.trim().toLowerCase() === activeHouse.name.trim().toLowerCase()
      }
      return branches.length <= 1
    })
  }, [allBills, activeHouseId, activeHouse, rooms, branches.length])

  const loadHouseUtilities = async (houseId: number | null) => {
    if (!houseId) return
    try {
      const utilRes = await mobileHouseApi.getHouseUtilities(houseId)
      if (utilRes && utilRes.settings) {
        setUtilitySettings({
          electricRate: utilRes.settings.electricRate != null ? Number(utilRes.settings.electricRate) : 3500,
          waterRate: utilRes.settings.waterRate != null ? Number(utilRes.settings.waterRate) : 15000,
          waterUnit: utilRes.settings.waterUnit === 'person' ? 'person' : 'm3',
          internetFee: utilRes.settings.internetFee != null ? Number(utilRes.settings.internetFee) : 100000,
          trashFee: utilRes.settings.trashFee != null ? Number(utilRes.settings.trashFee) : 30000,
          internetUnit: utilRes.settings.internetUnit === 'person' ? 'person' : 'room',
          trashUnit: utilRes.settings.trashUnit === 'person' ? 'person' : 'room',
          paymentDueDay: utilRes.settings.paymentDueDay != null ? Number(utilRes.settings.paymentDueDay) : 25,
        })
      } else {
        setUtilitySettings(DEFAULT_UTILITY_SETTINGS)
      }
    } catch {
      setUtilitySettings(DEFAULT_UTILITY_SETTINGS)
    }
  }

  const refreshBills = async () => {
    setIsLoading(true)
    try {
      const res = await mobileBillApi.getBills()
      if (res && Array.isArray(res.bills)) {
        const mapped: BillItem[] = res.bills.map((b: any) => ({
          id: String(b.id),
          roomId: b.roomId != null ? String(b.roomId) : b.room_id != null ? String(b.room_id) : undefined,
          roomNumber: b.roomNumber || `P.${b.roomId || '101'}`,
          boardingHouseId:
            b.boardingHouseId != null
              ? String(b.boardingHouseId)
              : b.boarding_house_id != null
                ? String(b.boarding_house_id)
                : undefined,
          houseName: b.houseName || 'Nhà trọ',
          tenantName: b.tenantName || 'Khách thuê',
          tenantPhone: b.tenantPhone || '',
          month: Number(b.month) || (new Date().getMonth() + 1),
          year: Number(b.year) || new Date().getFullYear(),
          roomFee: Number(b.roomFee) || 0,
          oldElectricMeter: Number(b.oldElectricMeter) || 0,
          newElectricMeter: Number(b.newElectricMeter) || 0,
          electricUsage: Number(b.electricUsage) || 0,
          electricRate: Number(b.electricRate) || 3500,
          electricAmount: Number(b.electricAmount) || 0,
          oldWaterMeter: Number(b.oldWaterMeter) || 0,
          newWaterMeter: Number(b.newWaterMeter) || 0,
          waterUsage: Number(b.waterUsage) || 0,
          waterRate: Number(b.waterRate) || 15000,
          waterAmount: Number(b.waterAmount) || 0,
          internetFee: Number(b.internetFee) || 0,
          trashFee: Number(b.trashFee) || 0,
          otherFee: Number(b.otherFee) || 0,
          otherFeeNote: b.otherFeeNote || '',
          totalAmount: Number(b.totalAmount) || 0,
          status: (b.status === 'paid' ? 'paid' : b.status === 'overdue' ? 'overdue' : 'unpaid') as BillStatus,
          dueDate: b.dueDate || '',
          paidDate: b.paidDate,
          paymentMethod: b.paymentMethod,
          note: b.note || '',
        }))
        setAllBills(mapped)
      } else {
        setAllBills([])
      }
    } catch (e: any) {
      console.log('Mobile bill fetch error:', e.message)
      setAllBills([])
    }

    await loadHouseUtilities(targetHouseId)
    setIsLoading(false)
  }

  useEffect(() => {
    if (!isAuthenticated) {
      setAllBills([])
      setUtilitySettings(DEFAULT_UTILITY_SETTINGS)
      return
    }
    refreshBills()
  }, [user?.id, isAuthenticated])

  // Đồng bộ lại đơn giá điện nước mỗi khi chuyển dãy trọ
  useEffect(() => {
    if (!isAuthenticated || !activeHouseId) return
    loadHouseUtilities(Number(activeHouseId))
  }, [isAuthenticated, activeHouseId])

  const updateUtilitySettings = async (settings: Partial<UtilitySettings>) => {
    const merged = { ...utilitySettings, ...settings }
    setUtilitySettings(merged)

    if (!targetHouseId) return
    try {
      await mobileHouseApi.updateHouseUtilities(targetHouseId, merged)
    } catch (e: any) {
      console.log('Mobile update house utilities error:', e.message)
    }
  }

  const addBill = async (
    data: Omit<BillItem, 'id' | 'electricUsage' | 'electricAmount' | 'waterUsage' | 'waterAmount' | 'totalAmount'>
  ) => {
    const electricUsage = Math.max(0, data.newElectricMeter - data.oldElectricMeter)
    const electricAmount = electricUsage * data.electricRate
    const waterUsage = Math.max(0, data.newWaterMeter - data.oldWaterMeter)
    const waterAmount = waterUsage * data.waterRate
    const other = data.otherFee || 0
    const totalAmount =
      data.roomFee + electricAmount + waterAmount + data.internetFee + data.trashFee + other

    const matchedRoom = rooms.find(
      (r) =>
        (data.roomId && String(r.id) === String(data.roomId)) ||
        r.roomNumber.toLowerCase() === String(data.roomNumber || '').toLowerCase()
    )
    const resolvedRoomId = data.roomId || matchedRoom?.id
    const resolvedHouseId = data.boardingHouseId || matchedRoom?.boardingHouseId || activeHouseId || undefined

    const newBill: BillItem = {
      ...data,
      roomId: resolvedRoomId,
      boardingHouseId: resolvedHouseId,
      houseName: activeHouse?.name || data.houseName,
      id: `bill_${Date.now()}`,
      electricUsage,
      electricAmount,
      waterUsage,
      waterAmount,
      totalAmount,
    }

    try {
      const res = await mobileBillApi.createBill({
        landlordId: user?.id || 1,
        roomId: resolvedRoomId && !isNaN(Number(resolvedRoomId)) ? Number(resolvedRoomId) : undefined,
        boardingHouseId: resolvedHouseId && !isNaN(Number(resolvedHouseId)) ? Number(resolvedHouseId) : undefined,
        roomNumber: data.roomNumber,
        tenantName: data.tenantName,
        tenantPhone: data.tenantPhone,
        month: `${data.year}-${String(data.month).padStart(2, '0')}-01`,
        year: data.year,
        roomFee: data.roomFee,
        oldElectricMeter: data.oldElectricMeter,
        newElectricMeter: data.newElectricMeter,
        electricityUnits: electricUsage,
        electricRate: data.electricRate,
        electricityAmount: electricAmount,
        oldWaterMeter: data.oldWaterMeter,
        newWaterMeter: data.newWaterMeter,
        waterUnits: waterUsage,
        waterRate: data.waterRate,
        waterAmount: waterAmount,
        internetFee: data.internetFee,
        trashFee: data.trashFee,
        otherFee: other,
        otherFeeNote: data.otherFeeNote,
        totalAmount,
        dueDate: data.dueDate,
        status: data.status,
        note: data.note,
      })
      if (res && res.bill) {
        const createdBill: BillItem = {
          ...res.bill,
          boardingHouseId: res.bill.boardingHouseId ? String(res.bill.boardingHouseId) : resolvedHouseId,
        }
        setAllBills((prev) => [createdBill, ...prev])
        return
      }
    } catch (e: any) {
      console.log('Mobile create bill error:', e.message)
    }

    setAllBills((prev) => [newBill, ...prev])
  }

  const updateBill = async (id: string, updatedData: Partial<BillItem>) => {
    const existing = allBills.find((b) => b.id === id)
    let computedPayload: Record<string, any> = { ...updatedData }

    if (existing) {
      const merged = { ...existing, ...updatedData }
      const electricUsage = Math.max(0, merged.newElectricMeter - merged.oldElectricMeter)
      const electricAmount = electricUsage * merged.electricRate
      const waterUsage = Math.max(0, merged.newWaterMeter - merged.oldWaterMeter)
      const waterAmount = waterUsage * merged.waterRate
      const other = merged.otherFee || 0
      const totalAmount =
        merged.roomFee +
        electricAmount +
        waterAmount +
        merged.internetFee +
        merged.trashFee +
        other

      const nextBill: BillItem = {
        ...merged,
        electricUsage,
        electricAmount,
        waterUsage,
        waterAmount,
        totalAmount,
      }

      setAllBills((prev) => prev.map((bill) => (bill.id === id ? nextBill : bill)))

      computedPayload = {
        ...updatedData,
        roomFee: merged.roomFee,
        oldElectricMeter: merged.oldElectricMeter,
        newElectricMeter: merged.newElectricMeter,
        electricityUnits: electricUsage,
        electricRate: merged.electricRate,
        electricityAmount: electricAmount,
        oldWaterMeter: merged.oldWaterMeter,
        newWaterMeter: merged.newWaterMeter,
        waterUnits: waterUsage,
        waterRate: merged.waterRate,
        waterAmount,
        internetFee: merged.internetFee,
        trashFee: merged.trashFee,
        otherFee: other,
        otherFeeNote: merged.otherFeeNote,
        dueDate: merged.dueDate,
        totalAmount,
        status: merged.status,
        note: merged.note,
      }
    }

    try {
      await mobileBillApi.updateBill(id, computedPayload)
    } catch (e: any) {
      console.log('Mobile update bill error:', e.message)
      await refreshBills()
      throw e
    }
  }

  const deleteBill = async (id: string) => {
    setAllBills((prev) => prev.filter((b) => b.id !== id))
    try {
      await mobileBillApi.deleteBill(id)
    } catch (e: any) {
      console.log('Mobile delete bill error:', e.message)
    }
  }

  const markAsPaid = async (id: string, method: 'cash' | 'banking' = 'banking') => {
    const previousBill = allBills.find((b) => b.id === id)
    const today = new Date().toISOString().split('T')[0]
    setAllBills((prev) =>
      prev.map((b) =>
        b.id === id
          ? {
              ...b,
              status: 'paid' as BillStatus,
              paidDate: today,
              paymentMethod: method,
            }
          : b
      )
    )

    try {
      await mobileBillApi.updateBill(id, { status: 'paid', paymentMethod: method })
    } catch (e: any) {
      console.log('Mobile mark as paid error:', e.message)
      if (previousBill) {
        setAllBills((prev) => prev.map((b) => (b.id === id ? previousBill : b)))
      }
      throw e
    }
  }

  const getBillsByMonth = (month: number, year: number) => {
    return bills.filter((b) => b.month === month && b.year === year)
  }

  const getLastBillForRoom = (roomNumber: string, houseName?: string) => {
    const normalizeCode = (s?: string) =>
      String(s || '')
        .trim()
        .toLowerCase()
        .replace(/^phòng\s*/i, '')
        .replace(/^p\.\s*/i, '')
    const queryRaw = String(roomNumber || '').trim().toLowerCase()
    const queryNorm = normalizeCode(roomNumber)
    if (!queryRaw) return undefined

    const roomBills = bills
      .filter((b) => {
        if (houseName && b.houseName && !activeHouseId) {
          if (b.houseName.trim().toLowerCase() !== houseName.trim().toLowerCase()) return false
        }
        const bRaw = String(b.roomNumber || '').trim().toLowerCase()
        return bRaw === queryRaw || (queryNorm !== '' && normalizeCode(b.roomNumber) === queryNorm)
      })
      .sort((a, b) => (b.year * 12 + b.month) - (a.year * 12 + a.month) || (Number(b.id) || 0) - (Number(a.id) || 0))

    return roomBills[0]
  }

  const totalUnpaidAmount = bills
    .filter((b) => b.status === 'unpaid' || b.status === 'overdue')
    .reduce((sum, b) => sum + b.totalAmount, 0)

  const totalPaidAmount = bills
    .filter((b) => b.status === 'paid')
    .reduce((sum, b) => sum + b.totalAmount, 0)

  return (
    <BillContext.Provider
      value={{
        bills,
        allBills,
        isLoading,
        refreshBills,
        utilitySettings,
        updateUtilitySettings,
        addBill,
        updateBill,
        deleteBill,
        markAsPaid,
        getBillsByMonth,
        getLastBillForRoom,
        totalUnpaidAmount,
        totalPaidAmount,
      }}
    >
      {children}
    </BillContext.Provider>
  )
}

export function useBills() {
  const context = useContext(BillContext)
  if (!context) {
    throw new Error('useBills must be used within a BillProvider')
  }
  return context
}
