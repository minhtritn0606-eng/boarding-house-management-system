import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react'
import { AppState } from 'react-native'
import { mobileNotificationApi, mobileHouseApi, type AppNotification } from '../services/api'
import {
  configureForegroundNotificationHandler,
  registerForExpoPushNotifications,
  subscribePushNotificationEvents,
} from '../services/pushNotifications'
import { useAuth } from './AuthContext'
import { useBills } from './BillContext'
import { useAppointments } from './AppointmentContext'
import { useTenants } from './TenantContext'
import { useRooms } from './RoomContext'

export interface NotificationPreferences {
  remindOverdueBill: boolean
  remindNewAppointment: boolean
  remindMeterRecord: boolean
  remindContractExpiry: boolean
}

interface PersistedNotificationState extends NotificationPreferences {
  readSystemKeys?: string[]
  deletedSystemKeys?: string[]
}

export const DEFAULT_NOTIFICATION_PREFS: NotificationPreferences = {
  remindOverdueBill: true,
  remindNewAppointment: true,
  remindMeterRecord: true,
  remindContractExpiry: true,
}

interface SystemNotificationWithKey extends AppNotification {
  sigKey: string
}

interface NotificationContextType {
  notifications: AppNotification[]
  allNotifications: AppNotification[]
  unreadCount: number
  currentHouseUnreadCount: number
  allHousesUnreadCount: number
  isLoading: boolean
  isModalOpen: boolean
  notificationPrefs: NotificationPreferences
  updateNotificationPrefs: (next: Partial<NotificationPreferences>) => Promise<void>
  openNotifications: () => void
  closeNotifications: () => void
  refreshNotifications: () => Promise<void>
  markAsRead: (id: number | string) => Promise<void>
  markAllAsRead: (scope?: 'current' | 'all') => Promise<void>
  deleteNotification: (id: number | string) => Promise<void>
}

const NotificationContext = createContext<NotificationContextType | undefined>(undefined)

function parseDateOnly(dateStr?: string): Date | null {
  if (!dateStr) return null
  const clean = dateStr.trim().split('T')[0]
  if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(clean)) {
    const [y, m, d] = clean.split('-').map(Number)
    return new Date(y, m - 1, d)
  }
  if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(clean)) {
    const [d, m, y] = clean.split('/').map(Number)
    return new Date(y, m - 1, d)
  }
  const parsed = new Date(dateStr)
  return isNaN(parsed.getTime()) ? null : new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate())
}

function diffDaysFromToday(targetDate: Date, todayStart: Date): number {
  const msPerDay = 1000 * 60 * 60 * 24
  return Math.round((targetDate.getTime() - todayStart.getTime()) / msPerDay)
}

export function NotificationProvider({ children }: { children: React.ReactNode }) {
  const { user, isAuthenticated } = useAuth()
  const { allBills } = useBills()
  const { appointments } = useAppointments()
  const { allTenants } = useTenants()
  const { allRooms, activeHouseId, activeHouse, branches } = useRooms()

  const [serverNotifications, setServerNotifications] = useState<AppNotification[]>([])
  const [readSystemKeys, setReadSystemKeys] = useState<string[]>([])
  const [deletedSystemKeys, setDeletedSystemKeys] = useState<string[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [timeTick, setTimeTick] = useState(0)
  const [notificationPrefs, setNotificationPrefs] = useState<NotificationPreferences>(
    DEFAULT_NOTIFICATION_PREFS
  )

  const openNotifications = useCallback(() => setIsModalOpen(true), [])
  const closeNotifications = useCallback(() => setIsModalOpen(false), [])

  // Hẹn giờ tự động kích hoạt đúng 22:00 mỗi tối nếu ứng dụng đang mở trước 22h
  useEffect(() => {
    const now = new Date()
    const target22h = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      22,
      0,
      0,
      0
    )
    const diffMs = target22h.getTime() - now.getTime()
    if (diffMs > 0) {
      const timer = setTimeout(() => {
        setTimeTick((t) => t + 1)
      }, diffMs)
      return () => clearTimeout(timer)
    }
  }, [timeTick])

  // Cài đặt thông báo & trạng thái đọc/xóa lưu nhất quán tại dãy gốc đầu tiên của tài khoản
  // (tránh mất đồng bộ khi chuyển qua lại giữa các dãy trọ)
  const anchorHouseId = Number(branches[0]?.id || activeHouseId) || null

  const persistStateToServer = useCallback(
    async (
      prefs: NotificationPreferences,
      nextReadKeys: string[],
      nextDeletedKeys: string[]
    ) => {
      if (!anchorHouseId) return
      const payload: PersistedNotificationState = {
        ...prefs,
        readSystemKeys: nextReadKeys.slice(-80),
        deletedSystemKeys: nextDeletedKeys.slice(-80),
      }
      try {
        await mobileHouseApi.updateHouseUtilities(anchorHouseId, { notificationPrefs: payload })
      } catch {
        // Keep optimistic state if offline
      }
    },
    [anchorHouseId]
  )

  // Tải cấu hình thông báo & trạng thái đã đọc/đã xóa nhất quán cấp tài khoản
  useEffect(() => {
    if (!isAuthenticated) {
      setNotificationPrefs(DEFAULT_NOTIFICATION_PREFS)
      setReadSystemKeys([])
      setDeletedSystemKeys([])
      return
    }
    if (!anchorHouseId) return
    mobileHouseApi
      .getHouseUtilities(anchorHouseId)
      .then((res) => {
        const saved = res?.settings?.notificationPrefs as PersistedNotificationState | null
        if (saved) {
          setNotificationPrefs({
            remindOverdueBill: saved.remindOverdueBill ?? DEFAULT_NOTIFICATION_PREFS.remindOverdueBill,
            remindNewAppointment: saved.remindNewAppointment ?? DEFAULT_NOTIFICATION_PREFS.remindNewAppointment,
            remindMeterRecord: saved.remindMeterRecord ?? DEFAULT_NOTIFICATION_PREFS.remindMeterRecord,
            remindContractExpiry: saved.remindContractExpiry ?? DEFAULT_NOTIFICATION_PREFS.remindContractExpiry,
          })
          setReadSystemKeys(Array.isArray(saved.readSystemKeys) ? saved.readSystemKeys : [])
          setDeletedSystemKeys(Array.isArray(saved.deletedSystemKeys) ? saved.deletedSystemKeys : [])
        } else {
          setNotificationPrefs(DEFAULT_NOTIFICATION_PREFS)
          setReadSystemKeys([])
          setDeletedSystemKeys([])
        }
      })
      .catch(() => {})
  }, [isAuthenticated, anchorHouseId])

  const updateNotificationPrefs = useCallback(
    async (next: Partial<NotificationPreferences>) => {
      const merged: NotificationPreferences = { ...notificationPrefs, ...next }
      setNotificationPrefs(merged)
      await persistStateToServer(merged, readSystemKeys, deletedSystemKeys)
    },
    [notificationPrefs, readSystemKeys, deletedSystemKeys, persistStateToServer]
  )

  const readKeySet = useMemo(() => new Set(readSystemKeys), [readSystemKeys])
  const deletedKeySet = useMemo(() => new Set(deletedSystemKeys), [deletedSystemKeys])

  // Tạo hệ thống nhắc nhở tự động phân tầng chuẩn:
  // - Nhắc nhở vận hành (Quá hạn, Chốt điện nước, Hợp đồng): tính riêng từng dãy trọ, gắn boarding_house_id & house_name
  // - Nhắc nhở chung tài khoản (Lịch hẹn xem phòng): boarding_house_id = null (scope: 'global')
  const systemReminders = useMemo(() => {
    const list: SystemNotificationWithKey[] = []
    const now = new Date()
    const currentDay = now.getDate()
    const currentMonth = now.getMonth() + 1
    const currentYear = now.getFullYear()
    const todayStart = new Date(currentYear, currentMonth - 1, currentDay)

    const houseScopes =
      branches.length > 0
        ? branches
        : activeHouse
          ? [activeHouse]
          : [{ id: activeHouseId || 'default', name: 'Dãy trọ chính', address: '', totalRooms: allRooms.length }]

    const isMultiHouse = branches.length >= 2

    houseScopes.forEach((house, houseIdx) => {
      const houseIdStr = String(house.id)
      const houseNumericSeed = Number(house.id) || (houseIdx + 1) * 100
      const houseRooms = allRooms.filter((r) => {
        if (r.boardingHouseId) return String(r.boardingHouseId) === houseIdStr
        if (r.houseName && house.name) {
          return r.houseName.trim().toLowerCase() === house.name.trim().toLowerCase()
        }
        return houseScopes.length === 1
      })
      const houseRoomIds = new Set(houseRooms.map((r) => String(r.id)))

      const houseBills = allBills.filter((b) => {
        if (b.boardingHouseId) return String(b.boardingHouseId) === houseIdStr
        if (b.roomId && houseRoomIds.has(String(b.roomId))) return true
        if (b.houseName && house.name) {
          return b.houseName.trim().toLowerCase() === house.name.trim().toLowerCase()
        }
        return houseScopes.length === 1
      })

      const houseTenants = allTenants.filter((t) => {
        if (t.boardingHouseId) return String(t.boardingHouseId) === houseIdStr
        if (t.roomId && houseRoomIds.has(String(t.roomId))) return true
        if (t.houseName && house.name) {
          return t.houseName.trim().toLowerCase() === house.name.trim().toLowerCase()
        }
        return houseScopes.length === 1
      })

      const housePrefix = isMultiHouse ? `[${house.name}] ` : ''

      // 1. THÔNG BÁO QUÁ HẠN NỘP TIỀN (RIÊNG TỪNG DÃY)
      if (notificationPrefs.remindOverdueBill) {
        const unpaidBills = houseBills.filter((b) => b.status === 'unpaid' || b.status === 'overdue')
        const overdueBills = unpaidBills.filter((b) => {
          const d = parseDateOnly(b.dueDate)
          return d !== null && diffDaysFromToday(d, todayStart) < 0
        })

        if (overdueBills.length > 0) {
          const totalOverdue = overdueBills.reduce((s, b) => s + (b.totalAmount || 0), 0)
          const roomList = overdueBills
            .slice(0, 3)
            .map((b) => b.roomNumber)
            .join(', ')
          const moreStr = overdueBills.length > 3 ? ` và ${overdueBills.length - 3} phòng khác` : ''
          const sigKey = `overdue:${houseIdStr}:${overdueBills.map((b) => b.id).sort().join(',')}`

          list.push({
            id: -(1000000 + houseNumericSeed * 10 + 1),
            sigKey,
            boarding_house_id: houseIdStr,
            house_name: house.name,
            scope: 'house',
            title: `Quá hạn nộp tiền (${overdueBills.length} phòng)`,
            message: `${housePrefix}Phòng ${roomList}${moreStr} đã quá hạn nộp tiền trọ với tổng cộng ${totalOverdue.toLocaleString('vi-VN')} đ chưa thanh toán.`,
            type: 'bill',
            link: '/bills',
            is_read: readKeySet.has(sigKey),
            created_at: now.toISOString(),
          })
        }
      }

      // 3. NHẮC CHỐT CHỈ SỐ ĐIỆN NƯỚC (RIÊNG TỪNG DÃY)
      if (notificationPrefs.remindMeterRecord && currentDay >= 20) {
        const rentedRooms = houseRooms.filter((r) => r.status === 'rented')
        const unrecordedRooms = rentedRooms.filter((r) => {
          const cleanR = r.roomNumber.replace(/[^\d]/g, '')
          return !houseBills.some(
            (b) =>
              b.month === currentMonth &&
              b.year === currentYear &&
              ((b.roomId && String(b.roomId) === String(r.id)) ||
                b.roomNumber.toLowerCase() === r.roomNumber.toLowerCase() ||
                (cleanR !== '' && b.roomNumber.replace(/[^\d]/g, '') === cleanR))
          )
        })

        if (unrecordedRooms.length > 0) {
          const sigKey = `meter:${houseIdStr}:${currentYear}-${currentMonth}:${unrecordedRooms.length}`
          list.push({
            id: -(1000000 + houseNumericSeed * 10 + 2),
            sigKey,
            boarding_house_id: houseIdStr,
            house_name: house.name,
            scope: 'house',
            title: 'Nhắc chốt chỉ số điện nước',
            message: `${housePrefix}Còn ${unrecordedRooms.length}/${rentedRooms.length} phòng đang thuê chưa chốt chỉ số điện nước kỳ tháng ${currentMonth}/${currentYear}.`,
            type: 'bill',
            link: '/bills',
            is_read: readKeySet.has(sigKey),
            created_at: new Date(currentYear, currentMonth - 1, currentDay, 8, 0).toISOString(),
          })
        }
      }

      // 4. CẢNH BÁO HỢP ĐỒNG SẮP HẾT HẠN / ĐÃ HẾT HẠN (RIÊNG TỪNG DÃY)
      if (notificationPrefs.remindContractExpiry) {
        const activeHouseTenants = houseTenants.filter((t) => t.status === 'active' && Boolean(t.rentEndDate))
        const expiringList: Array<{ id: string; roomNumber: string; name: string; diffDays: number }> = []

        activeHouseTenants.forEach((t) => {
          const endDate = parseDateOnly(t.rentEndDate)
          if (!endDate) return
          const diff = diffDaysFromToday(endDate, todayStart)
          if (diff <= 15) {
            expiringList.push({
              id: t.id,
              roomNumber: t.roomNumber,
              name: t.name,
              diffDays: diff,
            })
          }
        })

        if (expiringList.length > 0) {
          expiringList.sort((a, b) => a.diffDays - b.diffDays)
          const first = expiringList[0]
          const statusDesc =
            first.diffDays < 0
              ? `đã quá hạn ${Math.abs(first.diffDays)} ngày`
              : first.diffDays === 0
                ? 'hết hạn hôm nay'
                : `còn ${first.diffDays} ngày`
          const extraStr =
            expiringList.length > 1 ? ` cùng ${expiringList.length - 1} hợp đồng khác` : ''
          const sigKey = `contract:${houseIdStr}:${expiringList.map((e) => e.id).sort().join(',')}`

          list.push({
            id: -(1000000 + houseNumericSeed * 10 + 3),
            sigKey,
            boarding_house_id: houseIdStr,
            house_name: house.name,
            scope: 'house',
            title: `Cảnh báo hợp đồng hết hạn (${expiringList.length})`,
            message: `${housePrefix}Hợp đồng phòng ${first.roomNumber} (${first.name}) ${statusDesc}${extraStr}. Hãy liên hệ gia hạn hoặc thanh lý.`,
            type: 'contract',
            link: '/tenants',
            is_read: readKeySet.has(sigKey),
            created_at: now.toISOString(),
          })
        }
      }
    })

    // 2. THÔNG BÁO CHUNG TOÀN TÀI KHOẢN: LỊCH HẸN XEM PHÒNG MỚI & NHẮC LỊCH NGÀY MAI LÚC 22:00
    if (notificationPrefs.remindNewAppointment) {
      const pendingApps = appointments.filter((a) => a.status === 'pending')
      if (pendingApps.length > 0) {
        const latest = pendingApps[0]
        const sigKey = `pendingApp:${pendingApps.map((a) => a.id).sort().join(',')}`
        list.push({
          id: -201,
          sigKey,
          boarding_house_id: null,
          house_name: null,
          scope: 'global',
          title: `Lịch hẹn xem phòng mới (${pendingApps.length})`,
          message:
            pendingApps.length === 1
              ? `Khách ${latest.visitorName} đặt lịch xem ${latest.roomTitle || 'phòng trọ'} lúc ${latest.viewingTime}. Chạm để xác nhận.`
              : `Bạn có ${pendingApps.length} lịch hẹn xem phòng mới đang chờ xác nhận (mới nhất: ${latest.visitorName}).`,
          type: 'appointment',
          link: '/appointments',
          is_read: readKeySet.has(sigKey),
          created_at: latest.createdAt || now.toISOString(),
        })
      }

      if (now.getHours() >= 22) {
        const tomorrow = new Date(currentYear, currentMonth - 1, currentDay + 1)
        const tomorrowKey = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`

        const tomorrowAppointments = appointments.filter((a) => {
          if (a.status === 'cancelled') return false
          const dKey = a.viewingDate ? a.viewingDate.split('T')[0] : ''
          return dKey === tomorrowKey
        })

        if (tomorrowAppointments.length > 0) {
          const sigKey = `tmr22h:${tomorrowKey}:${tomorrowAppointments.length}`
          list.push({
            id: -202,
            sigKey,
            boarding_house_id: null,
            house_name: null,
            scope: 'global',
            title: 'Lịch hẹn xem phòng ngày mai',
            message: `Ngày mai có ${tomorrowAppointments.length} cuộc hẹn xem phòng, hãy sắp xếp thời gian đón khách.`,
            type: 'appointment',
            link: '/appointments',
            is_read: readKeySet.has(sigKey),
            created_at: new Date(currentYear, currentMonth - 1, currentDay, 22, 0, 0).toISOString(),
          })
        }
      }
    }

    return list.filter((item) => !deletedKeySet.has(item.sigKey))
  }, [
    allBills,
    allRooms,
    allTenants,
    appointments,
    branches,
    activeHouse,
    activeHouseId,
    notificationPrefs,
    readKeySet,
    deletedKeySet,
    timeTick,
  ])

  const refreshNotifications = useCallback(async (silent = false) => {
    if (!isAuthenticated) return
    if (!silent) setIsLoading(true)
    try {
      const res = await mobileNotificationApi.getNotifications(40)
      setServerNotifications(res.notifications || [])
    } catch {
      // Keep existing server notifications if offline
    } finally {
      if (!silent) setIsLoading(false)
    }
  }, [isAuthenticated])

  useEffect(() => {
    configureForegroundNotificationHandler()
  }, [])

  useEffect(() => {
    if (!isAuthenticated) {
      setServerNotifications([])
      setIsModalOpen(false)
      return
    }
    refreshNotifications()
    registerForExpoPushNotifications().catch(() => {})

    const unsubscribePush = subscribePushNotificationEvents({
      onReceive: () => refreshNotifications(true),
      onOpen: () => {
        refreshNotifications(true)
        setIsModalOpen(true)
      },
    })

    // Tự động cập nhật chuông thông báo mỗi 15 giây (để nhận thông báo thanh toán / lịch hẹn mới ngay lập tức)
    const interval = setInterval(() => {
      refreshNotifications(true)
    }, 15000)

    // Tự động cập nhật ngay khi người dùng quay lại ứng dụng từ app ngân hàng / Zalo
    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        refreshNotifications(true)
      }
    })

    return () => {
      unsubscribePush()
      clearInterval(interval)
      appStateSub.remove()
    }
  }, [isAuthenticated, refreshNotifications])

  // Lọc & gắn tên dãy cho thông báo từ server
  const visibleServerNotifications = useMemo(() => {
    const branchMap = new Map(branches.map((b) => [String(b.id), b.name]))
    return serverNotifications
      .filter((n) => {
        if (!notificationPrefs.remindNewAppointment) {
          if (n.type === 'appointment' || (n.title || '').toLowerCase().includes('lịch hẹn')) {
            return false
          }
        }
        return true
      })
      .map((n) => {
        const houseIdStr = n.boarding_house_id != null ? String(n.boarding_house_id) : null
        const resolvedHouseName = n.house_name || (houseIdStr ? branchMap.get(houseIdStr) || null : null)
        return {
          ...n,
          boarding_house_id: houseIdStr,
          house_name: resolvedHouseName,
          scope: (houseIdStr ? 'house' : 'global') as 'global' | 'house',
        }
      })
  }, [serverNotifications, branches, notificationPrefs.remindNewAppointment])

  // Toàn bộ thông báo (Tất cả dãy + Chung toàn tài khoản)
  const allNotifications = useMemo(() => {
    const combined: AppNotification[] = [...visibleServerNotifications, ...systemReminders]
    return combined.sort((a, b) => {
      const dateA = a.created_at ? new Date(a.created_at).getTime() : 0
      const dateB = b.created_at ? new Date(b.created_at).getTime() : 0
      return dateB - dateA
    })
  }, [visibleServerNotifications, systemReminders])

  // Thông báo thuộc Dãy hiện tại + Thông báo chung toàn tài khoản
  const currentHouseNotifications = useMemo(() => {
    if (!activeHouseId) return allNotifications
    return allNotifications.filter((n) => {
      if (n.boarding_house_id == null) return true
      return String(n.boarding_house_id) === String(activeHouseId)
    })
  }, [allNotifications, activeHouseId])

  const currentHouseUnreadCount = useMemo(() => {
    return currentHouseNotifications.filter((n) => !n.is_read).length
  }, [currentHouseNotifications])

  const allHousesUnreadCount = useMemo(() => {
    return allNotifications.filter((n) => !n.is_read).length
  }, [allNotifications])

  const markAsRead = async (id: number | string) => {
    const numId = Number(id)
    if (numId < 0) {
      const target = systemReminders.find((s) => s.id === numId)
      if (!target || readKeySet.has(target.sigKey)) return
      const nextReadKeys = [...readSystemKeys, target.sigKey]
      setReadSystemKeys(nextReadKeys)
      await persistStateToServer(notificationPrefs, nextReadKeys, deletedSystemKeys)
      return
    }

    setServerNotifications((prev) =>
      prev.map((n) => (n.id === numId ? { ...n, is_read: true } : n))
    )
    try {
      await mobileNotificationApi.markAsRead(id)
    } catch {
      // already marked optimistically
    }
  }

  const markAllAsRead = async (scope: 'current' | 'all' = 'all') => {
    const targetList = scope === 'current' ? currentHouseNotifications : allNotifications
    const targetIds = new Set(targetList.map((n) => Number(n.id)))

    const newKeys = systemReminders
      .filter((s) => targetIds.has(s.id) && !readKeySet.has(s.sigKey))
      .map((s) => s.sigKey)
    if (newKeys.length > 0) {
      const nextReadKeys = [...readSystemKeys, ...newKeys]
      setReadSystemKeys(nextReadKeys)
      persistStateToServer(notificationPrefs, nextReadKeys, deletedSystemKeys)
    }

    if (scope === 'all' || branches.length <= 1) {
      setServerNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })))
      try {
        await mobileNotificationApi.markAllAsRead()
      } catch {
        // ignore
      }
    } else {
      const unreadServerInScope = targetList.filter((n) => Number(n.id) > 0 && !n.is_read)
      setServerNotifications((prev) =>
        prev.map((n) => (targetIds.has(Number(n.id)) ? { ...n, is_read: true } : n))
      )
      await Promise.all(
        unreadServerInScope.map((n) => mobileNotificationApi.markAsRead(n.id).catch(() => {}))
      )
    }
  }

  const deleteNotification = async (id: number | string) => {
    const numId = Number(id)
    if (numId < 0) {
      const target = systemReminders.find((s) => s.id === numId)
      if (!target || deletedKeySet.has(target.sigKey)) return
      const nextDeletedKeys = [...deletedSystemKeys, target.sigKey]
      setDeletedSystemKeys(nextDeletedKeys)
      await persistStateToServer(notificationPrefs, readSystemKeys, nextDeletedKeys)
      return
    }

    setServerNotifications((prev) => prev.filter((n) => n.id !== numId))
    try {
      await mobileNotificationApi.deleteNotification(id)
    } catch {
      // already removed optimistically
    }
  }

  return (
    <NotificationContext.Provider
      value={{
        notifications: currentHouseNotifications,
        allNotifications,
        unreadCount: allHousesUnreadCount,
        currentHouseUnreadCount,
        allHousesUnreadCount,
        isLoading,
        isModalOpen,
        notificationPrefs,
        updateNotificationPrefs,
        openNotifications,
        closeNotifications,
        refreshNotifications,
        markAsRead,
        markAllAsRead,
        deleteNotification,
      }}
    >
      {children}
    </NotificationContext.Provider>
  )
}

export function useNotifications() {
  const context = useContext(NotificationContext)
  if (!context) {
    throw new Error('useNotifications must be used within a NotificationProvider')
  }
  return context
}
