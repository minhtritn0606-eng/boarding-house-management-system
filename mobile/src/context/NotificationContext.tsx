import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react'
import { mobileNotificationApi, type AppNotification } from '../services/api'
import { useAuth } from './AuthContext'
import { useBills } from './BillContext'
import { useAppointments } from './AppointmentContext'

interface NotificationContextType {
  notifications: AppNotification[]
  unreadCount: number
  isLoading: boolean
  isModalOpen: boolean
  openNotifications: () => void
  closeNotifications: () => void
  refreshNotifications: () => Promise<void>
  markAsRead: (id: number | string) => Promise<void>
  markAllAsRead: () => Promise<void>
  deleteNotification: (id: number | string) => Promise<void>
}

const NotificationContext = createContext<NotificationContextType | undefined>(undefined)

export function NotificationProvider({ children }: { children: React.ReactNode }) {
  const { isAuthenticated } = useAuth()
  const { bills } = useBills()
  const { appointments } = useAppointments()
  const [serverNotifications, setServerNotifications] = useState<AppNotification[]>([])
  const [serverUnreadCount, setServerUnreadCount] = useState<number>(0)
  const [readSystemIds, setReadSystemIds] = useState<Set<number>>(new Set())
  const [deletedSystemIds, setDeletedSystemIds] = useState<Set<number>>(new Set())
  const [isLoading, setIsLoading] = useState(false)
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [timeTick, setTimeTick] = useState(0)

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

  // Generate smart in-app notifications from operational state (Hóa đơn, kỳ điện nước, v.v.)
  const systemReminders = useMemo(() => {
    const list: AppNotification[] = []
    const now = new Date()
    const currentDay = now.getDate()
    const currentMonth = now.getMonth() + 1
    const currentYear = now.getFullYear()

    // 1. Nhắc nhở chốt chỉ số điện nước từ ngày 20 đến hết tháng
    if (currentDay >= 20) {
      list.push({
        id: -1,
        title: 'Kỳ chốt chỉ số điện nước',
        message: `Hôm nay là ngày ${currentDay}/${currentMonth}. Hãy kiểm tra và chốt số điện nước định kỳ cho các phòng trọ.`,
        type: 'bill',
        link: '/bills',
        is_read: readSystemIds.has(-1),
        created_at: new Date(currentYear, currentMonth - 1, 20, 8, 0).toISOString(),
      })
    }

    // 2. Cảnh báo các hóa đơn quá hạn chưa thanh toán
    const overdueBills = bills.filter(
      (b) => b.status === 'unpaid' && b.dueDate && new Date(b.dueDate) < now
    )
    if (overdueBills.length > 0) {
      const topBill = overdueBills[0]
      list.push({
        id: -2,
        title: 'Hóa đơn quá hạn chưa thu',
        message: `Phòng ${topBill.roomNumber} (${topBill.tenantName}) có hóa đơn ${topBill.totalAmount.toLocaleString('vi-VN')} đ đã quá hạn nộp.`,
        type: 'bill',
        link: '/bills',
        is_read: readSystemIds.has(-2),
        created_at: topBill.dueDate ? new Date(topBill.dueDate).toISOString() : now.toISOString(),
      })
    }

    // 3. Thông báo các hóa đơn vừa thanh toán trong tháng
    const recentPaidBills = bills.filter((b) => b.status === 'paid' && b.month === currentMonth && b.year === currentYear)
    if (recentPaidBills.length > 0) {
      const latestPaid = recentPaidBills[0]
      list.push({
        id: -3,
        title: 'Thanh toán tiền trọ thành công',
        message: `Phòng ${latestPaid.roomNumber} đã hoàn tất thanh toán hóa đơn tháng ${currentMonth} (${latestPaid.totalAmount.toLocaleString('vi-VN')} đ).`,
        type: 'payment',
        link: '/bills',
        is_read: readSystemIds.has(-3),
        created_at: now.toISOString(),
      })
    }

    // 4. Thông báo vào 22:00 hằng ngày về số lượng cuộc hẹn ngày mai
    if (now.getHours() >= 22) {
      const tomorrow = new Date(currentYear, currentMonth - 1, currentDay + 1)
      const tomorrowKey = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`

      const tomorrowAppointments = appointments.filter((a) => {
        if (a.status === 'cancelled') return false
        const dKey = a.viewingDate ? a.viewingDate.split('T')[0] : ''
        return dKey === tomorrowKey
      })

      if (tomorrowAppointments.length > 0) {
        list.push({
          id: -4,
          title: 'Lịch hẹn xem phòng ngày mai',
          message: `Ngày mai có ${tomorrowAppointments.length} cuộc hẹn xem phòng, hãy sắp xếp thời gian đón khách.`,
          type: 'appointment',
          link: '/appointments',
          is_read: readSystemIds.has(-4),
          created_at: new Date(currentYear, currentMonth - 1, currentDay, 22, 0, 0).toISOString(),
        })
      }
    }

    return list.filter((item) => !deletedSystemIds.has(item.id))
  }, [bills, appointments, readSystemIds, deletedSystemIds, timeTick])

  const refreshNotifications = useCallback(async () => {
    if (!isAuthenticated) return
    setIsLoading(true)
    try {
      const res = await mobileNotificationApi.getNotifications(40)
      setServerNotifications(res.notifications || [])
      setServerUnreadCount(res.unreadCount || 0)
    } catch {
      // In offline or local mode, keep existing server notifications
    } finally {
      setIsLoading(false)
    }
  }, [isAuthenticated])

  useEffect(() => {
    if (isAuthenticated) {
      refreshNotifications()
    }
  }, [isAuthenticated, refreshNotifications])

  // Combine server notifications and smart system reminders
  const combinedNotifications = useMemo(() => {
    const combined = [...serverNotifications, ...systemReminders]
    return combined.sort((a, b) => {
      const dateA = a.created_at ? new Date(a.created_at).getTime() : 0
      const dateB = b.created_at ? new Date(b.created_at).getTime() : 0
      return dateB - dateA
    })
  }, [serverNotifications, systemReminders])

  const unreadCount = useMemo(() => {
    const sysUnread = systemReminders.filter((s) => !s.is_read).length
    return serverUnreadCount + sysUnread
  }, [serverUnreadCount, systemReminders])

  const markAsRead = async (id: number | string) => {
    const numId = Number(id)
    if (numId < 0) {
      setReadSystemIds((prev) => new Set(prev).add(numId))
      return
    }

    try {
      await mobileNotificationApi.markAsRead(id)
      setServerNotifications((prev) =>
        prev.map((n) => (n.id === numId ? { ...n, is_read: true } : n))
      )
      setServerUnreadCount((prev) => Math.max(0, prev - 1))
    } catch {
      setServerNotifications((prev) =>
        prev.map((n) => (n.id === numId ? { ...n, is_read: true } : n))
      )
      setServerUnreadCount((prev) => Math.max(0, prev - 1))
    }
  }

  const markAllAsRead = async () => {
    setReadSystemIds(new Set(systemReminders.map((s) => s.id)))
    setServerNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })))
    setServerUnreadCount(0)

    try {
      await mobileNotificationApi.markAllAsRead()
    } catch {
      // ignore
    }
  }

  const deleteNotification = async (id: number | string) => {
    const numId = Number(id)
    if (numId < 0) {
      setDeletedSystemIds((prev) => new Set(prev).add(numId))
      return
    }

    try {
      await mobileNotificationApi.deleteNotification(id)
      setServerNotifications((prev) => prev.filter((n) => n.id !== numId))
    } catch {
      setServerNotifications((prev) => prev.filter((n) => n.id !== numId))
    }
  }

  return (
    <NotificationContext.Provider
      value={{
        notifications: combinedNotifications,
        unreadCount,
        isLoading,
        isModalOpen,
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
