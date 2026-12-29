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
  Share,
  Platform,
  RefreshControl,
  Image,
  ActivityIndicator,
  KeyboardAvoidingView,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useBills } from '../context/BillContext'
import { useTenants } from '../context/TenantContext'
import { useRooms } from '../context/RoomContext'
import { useAuth } from '../context/AuthContext'
import { useNotifications } from '../context/NotificationContext'
import { mobilePaymentApi } from '../services/api'
import PaginationControl from '../components/PaginationControl'
import NotificationBellButton from '../components/NotificationBellButton'
import BillReceiptImageModal from '../components/BillReceiptImageModal'
import BatchSendBillsModal from '../components/BatchSendBillsModal'
import BatchMeterScanModal from '../components/BatchMeterScanModal'
import InAppToast from '../components/InAppToast'
import type { BillItem, BillStatus } from '../types/bill'

import type { TabType } from '../components/BottomTabBar'

interface BillsScreenProps {
  onNavigateTab?: (tab: TabType, payload?: any) => void
  initialAction?: any
}

export default function BillsScreen({ onNavigateTab, initialAction }: BillsScreenProps) {
  const { user } = useAuth()
  const {
    bills,
    utilitySettings,
    addBill,
    updateBill,
    deleteBill,
    markAsPaid,
    getLastBillForRoom,
    refreshBills,
  } = useBills()
  const { tenants } = useTenants()
  const { rooms, activeHouse, activeHouseId, getRoomsByOwner } = useRooms()

  const houseName = activeHouse?.name || rooms?.[0]?.houseName || 'Dãy trọ chính'
  const houseAddress = activeHouse?.address || 'TP. Đà Nẵng'

  // Báo cáo Thu - Chi Bảng tính Excel
  const [isReportModalOpen, setIsReportModalOpen] = useState(false)

  const { refreshNotifications } = useNotifications()
  const [isRefreshing, setIsRefreshing] = useState(false)

  const handleRefresh = async () => {
    setIsRefreshing(true)
    try {
      if (refreshBills) await refreshBills()
      await refreshNotifications()
    } catch { }
    setIsRefreshing(false)
  }

  const myRooms = getRoomsByOwner(user?.email)

  const currentMonth = new Date().getMonth() + 1
  const currentYear = new Date().getFullYear()

  // Mặc định chọn tháng hiện tại để xem doanh thu theo tháng
  const [selectedMonth, setSelectedMonth] = useState<number | 'all'>(currentMonth)
  const [selectedYear, setSelectedYear] = useState<number>(currentYear)
  const [filterStatus, setFilterStatus] = useState<string>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [expandedBillIds, setExpandedBillIds] = useState<Record<string, boolean>>({})

  // Phân trang 15 card mỗi trang
  const ITEMS_PER_PAGE = 15
  const [currentPage, setCurrentPage] = useState(1)

  useEffect(() => {
    setCurrentPage(1)
  }, [selectedMonth, selectedYear, filterStatus, searchQuery])

  // Reset bộ lọc & danh sách chốt điện nước cục bộ khi chuyển dãy trọ
  useEffect(() => {
    setFilterStatus('all')
    setSearchQuery('')
    setExpandedBillIds({})
    setBatchRooms([])
    setCurrentPage(1)
  }, [activeHouseId])

  const toggleExpandBill = (id: string) => {
    setExpandedBillIds((prev) => ({
      ...prev,
      [id]: !prev[id],
    }))
  }

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editingBill, setEditingBill] = useState<BillItem | null>(null)

  // VietQR Modal State
  const [isQrModalOpen, setIsQrModalOpen] = useState(false)
  const [qrModalBill, setQrModalBill] = useState<BillItem | null>(null)
  const [qrInfo, setQrInfo] = useState<{
    qrUrl: string
    paymentCode: string
    banking: any
  } | null>(null)
  const [isLoadingQr, setIsLoadingQr] = useState(false)

  // Collect Payment Modal State (Đồng bộ giao diện)
  const [isCollectModalOpen, setIsCollectModalOpen] = useState(false)
  const [collectingBill, setCollectingBill] = useState<BillItem | null>(null)
  const [collectPaymentMethod, setCollectPaymentMethod] = useState<'cash' | 'banking'>('cash')

  // Delete Confirmation Modal State (Đồng bộ giao diện)
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false)
  const [deletingBill, setDeletingBill] = useState<BillItem | null>(null)

  // Receipt Image Modal State (Xuất phiếu thu hình ảnh kèm VietQR)
  const [receiptBill, setReceiptBill] = useState<BillItem | null>(null)

  // Batch Send Bills Modal State (Gửi bill tổng qua Zalo)
  const [isBatchSendModalOpen, setIsBatchSendModalOpen] = useState(false)

  // Batch Meter Reading State (Ghi chỉ số điện nước hàng loạt)
  type BatchRoomItem = {
    roomId: string
    roomNumber: string
    tenantName: string
    tenantPhone: string
    roomFee: number
    electricRate: number
    waterRate: number
    internetFee: number
    trashFee: number
    oldElectric: number
    newElectric: string
    oldWater: number
    newWater: string
    hasExistingBill: boolean
    existingBillId?: string
    existingBillStatus?: BillStatus
    isLocked: boolean
  }

  const [isBatchModalOpen, setIsBatchModalOpen] = useState(false)
  const [isAiMeterScanOpen, setIsAiMeterScanOpen] = useState(false)
  const [reopenBatchAfterScan, setReopenBatchAfterScan] = useState(false)
  const [batchMonth, setBatchMonth] = useState(currentMonth)
  const [batchYear, setBatchYear] = useState(currentYear)
  const [batchRooms, setBatchRooms] = useState<BatchRoomItem[]>([])
  const [isSavingBatch, setIsSavingBatch] = useState(false)

  const isWaterPerPerson = utilitySettings.waterUnit === 'person'

  const initBatchRooms = (targetMonth: number, targetYear: number) => {
    const list: BatchRoomItem[] = []

    myRooms.forEach((r) => {
      const cleanR = r.roomNumber.replace(/[^\d]/g, '')
      const activeTenant = tenants.find(
        (t) =>
          t.status === 'active' &&
          (t.roomNumber.toLowerCase() === r.roomNumber.toLowerCase() ||
            (cleanR !== '' && t.roomNumber.replace(/[^\d]/g, '') === cleanR))
      )

      const existingBill = bills.find(
        (b) =>
          (b.roomNumber.toLowerCase() === r.roomNumber.toLowerCase() ||
            (cleanR !== '' && b.roomNumber.replace(/[^\d]/g, '') === cleanR)) &&
          b.month === targetMonth &&
          b.year === targetYear
      )

      // Chỉ hiển thị phòng đang cho thuê (có hợp đồng) hoặc đã phát sinh hóa đơn kỳ này
      const isRented = r.status === 'rented' || Boolean(activeTenant)
      if (!isRented && !existingBill) {
        return
      }

      const tenantName = existingBill?.tenantName || activeTenant?.name || r.tenantName || 'Khách thuê'
      const tenantPhone = existingBill?.tenantPhone || activeTenant?.phone || r.tenantPhone || ''
      const roomFee = existingBill?.roomFee ?? activeTenant?.monthlyRent ?? r.price ?? 2000000

      const occupantCount = activeTenant
        ? 1 + (Array.isArray(activeTenant.roommates) ? activeTenant.roommates.length : 0)
        : 1

      const electricRate =
        existingBill?.electricRate ??
        (r.electricRate != null ? r.electricRate : utilitySettings.electricRate)
      const waterRate =
        existingBill?.waterRate ??
        (r.waterRate != null ? r.waterRate : utilitySettings.waterRate)
      const baseInternetFee = r.internetFee != null ? r.internetFee : utilitySettings.internetFee
      const baseTrashFee = r.trashFee != null ? r.trashFee : utilitySettings.trashFee
      const internetFee =
        existingBill?.internetFee ??
        (utilitySettings.internetUnit === 'person' ? baseInternetFee * occupantCount : baseInternetFee)
      const trashFee =
        existingBill?.trashFee ??
        (utilitySettings.trashUnit === 'person' ? baseTrashFee * occupantCount : baseTrashFee)

      const lastBill = getLastBillForRoom(r.roomNumber)

      let oldElectric = 0
      let newElectric = ''
      let oldWater = 0
      let newWater = ''

      if (existingBill) {
        oldElectric = existingBill.oldElectricMeter
        newElectric = String(existingBill.newElectricMeter)
        oldWater = existingBill.oldWaterMeter
        newWater = String(existingBill.newWaterMeter)
      } else {
        if (lastBill) {
          oldElectric = lastBill.newElectricMeter
          oldWater = isWaterPerPerson ? 0 : lastBill.newWaterMeter
        } else {
          oldElectric = r.initialElectricMeter ?? 0
          oldWater = isWaterPerPerson ? 0 : (r.initialWaterMeter ?? 0)
        }
        if (isWaterPerPerson) {
          oldWater = 0
          newWater = String(occupantCount)
        }
      }

      // Khóa không cho chỉnh sửa đè lên phòng đã lập hóa đơn hoặc đã thanh toán trong kỳ
      const isLocked = Boolean(existingBill)

      list.push({
        roomId: r.id,
        roomNumber: r.roomNumber,
        tenantName,
        tenantPhone,
        roomFee,
        electricRate,
        waterRate,
        internetFee,
        trashFee,
        oldElectric,
        newElectric,
        oldWater,
        newWater,
        hasExistingBill: Boolean(existingBill),
        existingBillId: existingBill?.id,
        existingBillStatus: existingBill?.status,
        isLocked,
      })
    })

    // Ưu tiên phòng chưa lập hóa đơn lên trước để chủ trọ nhập nhanh
    list.sort((a, b) => Number(a.isLocked) - Number(b.isLocked))
    setBatchRooms(list)
  }

  const handleOpenBatchModal = () => {
    const targetM = typeof selectedMonth === 'number' ? selectedMonth : currentMonth
    setBatchMonth(targetM)
    setBatchYear(selectedYear)
    initBatchRooms(targetM, selectedYear)
    setIsBatchModalOpen(true)
  }

  const handleBatchMonthChange = (m: number) => {
    setBatchMonth(m)
    initBatchRooms(m, batchYear)
  }

  const handleBatchRoomChange = (
    index: number,
    field: 'newElectric' | 'newWater',
    value: string
  ) => {
    setBatchRooms((prev) => {
      if (prev[index]?.isLocked) return prev
      const copy = [...prev]
      copy[index] = { ...copy[index], [field]: value }
      return copy
    })
  }

  const handleSaveBatchMeters = async () => {
    const editableRooms = batchRooms.filter((r) => !r.isLocked)

    const hasAnyInvalidElectric = editableRooms.some((r) => {
      if (r.newElectric.trim() === '') return false
      const eNum = Number(r.newElectric)
      return isNaN(eNum) || eNum < r.oldElectric
    })
    if (hasAnyInvalidElectric) {
      showToast('Chỉ số điện mới phải lớn hơn hoặc bằng chỉ số cũ!')
      return
    }

    const hasAnyInvalidWater =
      !isWaterPerPerson &&
      editableRooms.some((r) => {
        if (r.newWater.trim() === '') return false
        const wNum = Number(r.newWater)
        return isNaN(wNum) || wNum < r.oldWater
      })
    if (hasAnyInvalidWater) {
      showToast('Chỉ số nước mới phải lớn hơn hoặc bằng chỉ số cũ!')
      return
    }

    const roomsWithElectric = editableRooms.filter((r) => {
      const eNum = Number(r.newElectric)
      return r.newElectric.trim() !== '' && !isNaN(eNum) && eNum >= r.oldElectric
    })

    const missingWaterRooms = isWaterPerPerson
      ? []
      : roomsWithElectric.filter((r) => r.newWater.trim() === '')

    if (missingWaterRooms.length > 0) {
      const missingNames = missingWaterRooms.map((r) => r.roomNumber).join(', ')
      showToast(`Vui lòng nhập chỉ số nước mới cho: ${missingNames}`)
      return
    }

    const validRooms = roomsWithElectric.filter((r) => {
      if (isWaterPerPerson) return true
      const wNum = Number(r.newWater)
      return r.newWater.trim() !== '' && !isNaN(wNum) && wNum >= r.oldWater
    })

    if (validRooms.length === 0) {
      showToast(
        isWaterPerPerson
          ? 'Vui lòng nhập chỉ số điện mới hợp lệ cho ít nhất 1 phòng chưa lập HĐ!'
          : 'Vui lòng nhập đủ chỉ số điện và nước mới cho ít nhất 1 phòng chưa lập HĐ!'
      )
      return
    }

    setIsSavingBatch(true)
    let createdCount = 0

    try {
      for (const item of validRooms) {
        const newE = Number(item.newElectric)
        const newW = isWaterPerPerson
          ? Math.max(0, Number(item.newWater) || 0)
          : Number(item.newWater)
        const dueDate = buildDefaultDueDate(batchYear, batchMonth)

        await addBill({
          roomNumber: item.roomNumber,
          houseName,
          tenantName: item.tenantName,
          tenantPhone: item.tenantPhone,
          month: batchMonth,
          year: batchYear,
          roomFee: item.roomFee,
          oldElectricMeter: item.oldElectric,
          newElectricMeter: newE,
          electricRate: item.electricRate,
          oldWaterMeter: item.oldWater,
          newWaterMeter: newW,
          waterRate: item.waterRate,
          internetFee: item.internetFee,
          trashFee: item.trashFee,
          otherFee: 0,
          dueDate,
          status: 'unpaid',
          note: 'Chốt chỉ số điện nước hàng loạt',
        })
        createdCount++
      }

      setIsBatchModalOpen(false)
      showToast(`Đã chốt chỉ số và lập ${createdCount} hóa đơn mới thành công!`)
    } catch {
      showToast('Có lỗi xảy ra khi lưu chỉ số. Vui lòng thử lại!')
    } finally {
      setIsSavingBatch(false)
    }
  }

  // In-app Toast message đồng bộ
  const [toastMessage, setToastMessage] = useState<string | null>(null)

  const showToast = (msg: string) => {
    setToastMessage(msg)
    setTimeout(() => {
      setToastMessage(null)
    }, 2600)
  }

  const buildDefaultDueDate = (year: number, month: number) => {
    const preferredDay = utilitySettings.paymentDueDay || 25
    const daysInMonth = new Date(year, month, 0).getDate()
    const safeDay = Math.min(daysInMonth, Math.max(1, preferredDay))
    return `${year}-${String(month).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`
  }

  // Form State
  const [formRoomNumber, setFormRoomNumber] = useState('P.101')
  const [formTenantName, setFormTenantName] = useState('')
  const [formTenantPhone, setFormTenantPhone] = useState('')
  const [formMonth, setFormMonth] = useState(currentMonth)
  const [formYear, setFormYear] = useState(currentYear)
  const [formRoomFee, setFormRoomFee] = useState('2500000')
  const [formOldElectric, setFormOldElectric] = useState('0')
  const [formNewElectric, setFormNewElectric] = useState('')
  const [formElectricRate, setFormElectricRate] = useState(String(utilitySettings.electricRate))
  const [formOldWater, setFormOldWater] = useState('0')
  const [formNewWater, setFormNewWater] = useState('')
  const [formWaterRate, setFormWaterRate] = useState(String(utilitySettings.waterRate))
  const [formWaterFee, setFormWaterFee] = useState(String(utilitySettings.waterRate))
  const [formInternetFee, setFormInternetFee] = useState(String(utilitySettings.internetFee))
  const [formTrashFee, setFormTrashFee] = useState(String(utilitySettings.trashFee))
  const [formOtherFee, setFormOtherFee] = useState('0')
  const [formOtherFeeNote, setFormOtherFeeNote] = useState('')
  const [formDueDate, setFormDueDate] = useState(buildDefaultDueDate(currentYear, currentMonth))
  const [formStatus, setFormStatus] = useState<BillStatus>('unpaid')
  const [formNote, setFormNote] = useState('')

  // Xử lý khi được chuyển hướng từ Phòng trọ / Khách thuê / Dashboard
  useEffect(() => {
    if (initialAction) {
      if (initialAction.action === 'createBill') {
        setEditingBill(null)
        const rNum = initialAction.roomNumber || 'P.101'
        setFormRoomNumber(rNum)
        setFormTenantName(initialAction.tenantName || '')
        setFormTenantPhone(initialAction.tenantPhone || '')
        setFormRoomFee(String(initialAction.roomFee || '2500000'))
        const targetM = typeof selectedMonth === 'number' ? selectedMonth : currentMonth
        setFormMonth(targetM)
        setFormYear(selectedYear)

        const cleanR = rNum.replace(/[^\d]/g, '')
        const activeTenantForAction = tenants.find(
          (t) =>
            t.status === 'active' &&
            (t.roomNumber.toLowerCase() === rNum.toLowerCase() ||
              (cleanR !== '' && t.roomNumber.replace(/[^\d]/g, '') === cleanR))
        )
        const occupantCount = activeTenantForAction
          ? 1 + (Array.isArray(activeTenantForAction.roommates) ? activeTenantForAction.roommates.length : 0)
          : 1

        const roomObj = myRooms.find((r) => r.roomNumber.toLowerCase() === rNum.toLowerCase())
        const lastBill = getLastBillForRoom(rNum)
        if (lastBill) {
          setFormOldElectric(String(lastBill.newElectricMeter))
          setFormOldWater(isWaterPerPerson ? '0' : String(lastBill.newWaterMeter))
        } else {
          setFormOldElectric(String(roomObj?.initialElectricMeter ?? 0))
          setFormOldWater(isWaterPerPerson ? '0' : String(roomObj?.initialWaterMeter ?? 0))
        }
        setFormNewElectric('')
        setFormNewWater(isWaterPerPerson ? String(occupantCount) : '')

        const baseWater = roomObj?.waterRate != null ? roomObj.waterRate : utilitySettings.waterRate
        const baseNet = roomObj?.internetFee != null ? roomObj.internetFee : utilitySettings.internetFee
        const baseTrash = roomObj?.trashFee != null ? roomObj.trashFee : utilitySettings.trashFee
        setFormElectricRate(String(roomObj?.electricRate != null ? roomObj.electricRate : utilitySettings.electricRate))
        setFormWaterRate(String(baseWater))
        setFormWaterFee(String(isWaterPerPerson ? baseWater * occupantCount : baseWater))
        setFormInternetFee(String(utilitySettings.internetUnit === 'person' ? baseNet * occupantCount : baseNet))
        setFormTrashFee(String(utilitySettings.trashUnit === 'person' ? baseTrash * occupantCount : baseTrash))
        setFormOtherFee('0')
        setFormOtherFeeNote('')
        setFormDueDate(buildDefaultDueDate(selectedYear, targetM))
        setFormStatus('unpaid')
        setFormNote('')
        setIsModalOpen(true)
      } else if (initialAction.action === 'filterUnpaid') {
        setSearchQuery('')
        setFilterStatus('unpaid')
        if (selectedMonth !== 'all') {
          const hasUnpaidInCurrent = bills.some(
            (b) =>
              b.month === selectedMonth &&
              b.year === selectedYear &&
              (b.status === 'unpaid' || b.status === 'overdue')
          )
          if (!hasUnpaidInCurrent) {
            setSelectedMonth('all')
          }
        }
      }
    }
  }, [initialAction])

  // Format currency
  const formatVND = (num: number) => {
    return (Number(num) || 0).toLocaleString('vi-VN') + ' đ'
  }

  // Filter bills
  const filteredBills = bills.filter((b) => {
    if (selectedMonth !== 'all' && b.month !== selectedMonth) {
      return false
    }
    if (b.year !== selectedYear) {
      return false
    }
    if (filterStatus === 'unpaid') {
      if (b.status !== 'unpaid' && b.status !== 'overdue') return false
    } else if (filterStatus !== 'all' && b.status !== filterStatus) {
      return false
    }
    if (searchQuery.trim() !== '') {
      const q = searchQuery.toLowerCase()
      const matchRoom = (b.roomNumber || '').toLowerCase().includes(q)
      const matchName = (b.tenantName || '').toLowerCase().includes(q)
      const matchPhone = (b.tenantPhone || '').includes(q)
      if (!matchRoom && !matchName && !matchPhone) return false
    }
    return true
  })

  // Toàn bộ hóa đơn của kỳ (tháng / năm) được chọn (không bị phụ thuộc vào bộ lọc trạng thái hay tìm kiếm)
  const periodBills = useMemo(() => {
    return bills.filter((b) => {
      if (selectedMonth !== 'all' && b.month !== selectedMonth) {
        return false
      }
      if (b.year !== selectedYear) {
        return false
      }
      return true
    })
  }, [bills, selectedMonth, selectedYear])

  // Doanh thu tính chính xác theo kỳ (tháng / năm) được chọn (giữ cố định không bị về 0 khi đổi bộ lọc)
  const monthPaidAmount = useMemo(() => {
    return periodBills
      .filter((b) => b.status === 'paid')
      .reduce((sum, b) => sum + b.totalAmount, 0)
  }, [periodBills])

  const monthUnpaidAmount = useMemo(() => {
    return periodBills
      .filter((b) => b.status === 'unpaid' || b.status === 'overdue')
      .reduce((sum, b) => sum + b.totalAmount, 0)
  }, [periodBills])

  const monthTotalAmount = monthPaidAmount + monthUnpaidAmount

  const periodUnpaidCount = useMemo(() => {
    return periodBills.filter((b) => b.status === 'unpaid' || b.status === 'overdue').length
  }, [periodBills])

  const periodPaidCount = useMemo(() => {
    return periodBills.filter((b) => b.status === 'paid').length
  }, [periodBills])

  const totalPages = Math.ceil(filteredBills.length / ITEMS_PER_PAGE) || 1
  const paginatedBills = useMemo(() => {
    const start = (currentPage - 1) * ITEMS_PER_PAGE
    return filteredBills.slice(start, start + ITEMS_PER_PAGE)
  }, [filteredBills, currentPage])

  // Tự động nạp thông tin khách và chỉ số điện nước kỳ trước khi chọn phòng
  const handleSelectRoomForForm = (roomNum: string) => {
    setFormRoomNumber(roomNum)
    const cleanTarget = roomNum.replace(/[^\d]/g, '')
    const activeTenant = tenants.find((t) => {
      const cleanT = t.roomNumber.replace(/[^\d]/g, '')
      return (
        t.status === 'active' &&
        (t.roomNumber.toLowerCase() === roomNum.toLowerCase() || (cleanTarget !== '' && cleanT === cleanTarget))
      )
    })
    const roomObj = myRooms.find((r) => {
      const cleanR = r.roomNumber.replace(/[^\d]/g, '')
      return r.roomNumber.toLowerCase() === roomNum.toLowerCase() || (cleanTarget !== '' && cleanR === cleanTarget)
    })

    if (activeTenant) {
      setFormTenantName(activeTenant.name)
      setFormTenantPhone(activeTenant.phone)
      setFormRoomFee(String(activeTenant.monthlyRent))
    } else {
      if (roomObj) {
        setFormRoomFee(String(roomObj.price))
      }
      setFormTenantName('')
      setFormTenantPhone('')
    }

    // Tự động điền đơn giá dịch vụ: Ưu tiên đơn giá theo phòng, nếu không lấy mặc định dãy trọ
    // Nếu cấu hình tính theo người -> tự động nhân với số người đang ở trong phòng (1 + roommates)
    const occupantCount = activeTenant
      ? 1 + (Array.isArray(activeTenant.roommates) ? activeTenant.roommates.length : 0)
      : 1
    const eRate = roomObj?.electricRate != null ? roomObj.electricRate : utilitySettings.electricRate
    const wRate = roomObj?.waterRate != null ? roomObj.waterRate : utilitySettings.waterRate
    const baseNetFee = roomObj?.internetFee != null ? roomObj.internetFee : utilitySettings.internetFee
    const baseTrFee = roomObj?.trashFee != null ? roomObj.trashFee : utilitySettings.trashFee
    const netFee = utilitySettings.internetUnit === 'person' ? baseNetFee * occupantCount : baseNetFee
    const trFee = utilitySettings.trashUnit === 'person' ? baseTrFee * occupantCount : baseTrFee

    setFormElectricRate(String(eRate))
    setFormWaterRate(String(wRate))
    setFormWaterFee(String(isWaterPerPerson ? wRate * occupantCount : wRate))
    setFormInternetFee(String(netFee))
    setFormTrashFee(String(trFee))

    const lastBill = getLastBillForRoom(roomNum)
    if (lastBill) {
      // Chỉ số cũ của kỳ mới kế thừa chính xác từ chỉ số mới của kỳ liền trước, chỉ số mới để trống
      setFormOldElectric(String(lastBill.newElectricMeter))
      setFormOldWater(isWaterPerPerson ? '0' : String(lastBill.newWaterMeter))
    } else {
      setFormOldElectric(String(roomObj?.initialElectricMeter ?? 0))
      setFormOldWater(isWaterPerPerson ? '0' : String(roomObj?.initialWaterMeter ?? 0))
    }
    setFormNewElectric('')
    setFormNewWater(isWaterPerPerson ? String(occupantCount) : '')
  }

  // Danh sách phòng đang cho thuê (chỉ cho phép lập hóa đơn mới cho phòng có khách)
  const rentedRoomsForBilling = useMemo(() => {
    return myRooms.filter((r) => {
      const cleanR = r.roomNumber.replace(/[^\d]/g, '')
      const hasActiveTenant = tenants.some(
        (t) =>
          t.status === 'active' &&
          (t.roomNumber.toLowerCase() === r.roomNumber.toLowerCase() ||
            (cleanR !== '' && t.roomNumber.replace(/[^\d]/g, '') === cleanR))
      )
      return r.status === 'rented' || hasActiveTenant
    })
  }, [myRooms, tenants])

  // Open modal create
  const handleOpenAddModal = () => {
    if (rentedRoomsForBilling.length === 0) {
      showToast('Hiện chưa có phòng nào đang cho thuê để lập hóa đơn.')
      return
    }

    setEditingBill(null)
    const targetM = typeof selectedMonth === 'number' ? selectedMonth : (new Date().getMonth() + 1)

    // Ưu tiên tự chọn phòng đang thuê ĐẦU TIÊN chưa có hóa đơn trong kỳ đang xem
    const firstUnbilledRoom = rentedRoomsForBilling.find((r) => {
      const cleanR = r.roomNumber.replace(/[^\d]/g, '')
      return !bills.some(
        (b) =>
          (b.roomNumber.toLowerCase() === r.roomNumber.toLowerCase() ||
            (cleanR !== '' && b.roomNumber.replace(/[^\d]/g, '') === cleanR)) &&
          b.month === targetM &&
          b.year === selectedYear
      )
    })

    const initialRoom = (firstUnbilledRoom || rentedRoomsForBilling[0]).roomNumber
    handleSelectRoomForForm(initialRoom)

    setFormMonth(targetM)
    setFormYear(selectedYear)
    setFormOtherFee('0')
    setFormOtherFeeNote('')
    setFormDueDate(buildDefaultDueDate(selectedYear, targetM))
    setFormStatus('unpaid')
    setFormNote('')
    setIsModalOpen(true)
  }

  // Open modal edit
  const handleOpenEditModal = (bill: BillItem) => {
    if (bill.status === 'paid') {
      showToast('Hóa đơn đã thanh toán không thể chỉnh sửa!')
      return
    }
    setEditingBill(bill)
    setFormRoomNumber(bill.roomNumber)
    setFormTenantName(bill.tenantName)
    setFormTenantPhone(bill.tenantPhone)
    setFormMonth(bill.month)
    setFormYear(bill.year)
    setFormRoomFee(String(bill.roomFee))
    setFormOldElectric(String(bill.oldElectricMeter))
    setFormNewElectric(String(bill.newElectricMeter))
    setFormElectricRate(String(bill.electricRate || utilitySettings.electricRate))
    setFormOldWater(String(bill.oldWaterMeter))
    setFormNewWater(String(bill.newWaterMeter))
    setFormWaterRate(String(bill.waterRate || utilitySettings.waterRate))
    setFormWaterFee(String(bill.waterAmount || 0))
    setFormInternetFee(String(bill.internetFee))
    setFormTrashFee(String(bill.trashFee))
    setFormOtherFee(String(bill.otherFee || 0))
    setFormOtherFeeNote(bill.otherFeeNote || '')
    setFormDueDate(bill.dueDate)
    setFormStatus(bill.status)
    setFormNote(bill.note || '')
    setIsModalOpen(true)
  }

  // Save bill
  const handleSaveBill = async () => {
    if (editingBill?.status === 'paid') {
      showToast('Hóa đơn đã thanh toán không thể chỉnh sửa!')
      return
    }

    if (!formTenantName.trim()) {
      showToast('Vui lòng nhập họ tên người thanh toán/khách thuê!')
      return
    }

    if (!formNewElectric.trim()) {
      showToast('Vui lòng nhập chỉ số điện mới!')
      return
    }
    if (!isWaterPerPerson && !formNewWater.trim()) {
      showToast('Vui lòng nhập chỉ số nước mới!')
      return
    }

    const oldE = Number(formOldElectric) || 0
    const newE = Number(formNewElectric)
    const oldW = Number(formOldWater) || 0
    const newW = isWaterPerPerson ? 0 : Number(formNewWater)

    if (isNaN(newE) || newE < oldE) {
      showToast('Chỉ số điện mới phải lớn hơn hoặc bằng chỉ số cũ!')
      return
    }
    if (!isWaterPerPerson && (isNaN(newW) || newW < oldW)) {
      showToast('Chỉ số nước mới phải lớn hơn hoặc bằng chỉ số cũ!')
      return
    }

    // Chặn lập trùng hóa đơn cho cùng phòng & cùng kỳ tháng/năm
    if (!editingBill) {
      const cleanFormRoom = formRoomNumber.replace(/[^\d]/g, '')
      const duplicateBill = bills.find(
        (b) =>
          (b.roomNumber.toLowerCase() === formRoomNumber.toLowerCase() ||
            (cleanFormRoom !== '' && b.roomNumber.replace(/[^\d]/g, '') === cleanFormRoom)) &&
          b.month === Number(formMonth) &&
          b.year === Number(formYear)
      )
      if (duplicateBill) {
        showToast(
          `Phòng ${formRoomNumber} đã có hóa đơn tháng ${formMonth}/${formYear}${duplicateBill.status === 'paid' ? ' (Đã thanh toán)' : ''
          }!`
        )
        return
      }
    }

    const appliedElectricRate = Number(formElectricRate) || utilitySettings.electricRate
    const appliedWaterRate = Number(formWaterRate) || utilitySettings.waterRate
    const waterFeeAmount = Number(formWaterFee) || 0
    const matchedRoomForSave = myRooms.find(
      (r) => r.roomNumber.toLowerCase() === formRoomNumber.toLowerCase()
    )

    const payload = {
      roomNumber: formRoomNumber,
      houseName: matchedRoomForSave?.houseName || houseName || '',
      tenantName: formTenantName.trim(),
      tenantPhone: formTenantPhone.trim(),
      month: Number(formMonth),
      year: Number(formYear),
      roomFee: Number(formRoomFee) || 0,
      oldElectricMeter: oldE,
      newElectricMeter: newE,
      electricRate: appliedElectricRate,
      oldWaterMeter: isWaterPerPerson ? 0 : oldW,
      newWaterMeter: isWaterPerPerson ? (waterFeeAmount > 0 ? 1 : 0) : newW,
      waterRate: isWaterPerPerson ? waterFeeAmount : appliedWaterRate,
      internetFee: Number(formInternetFee) || 0,
      trashFee: Number(formTrashFee) || 0,
      otherFee: Number(formOtherFee) || 0,
      otherFeeNote: formOtherFeeNote.trim() || undefined,
      dueDate: formDueDate,
      status: formStatus,
      note: formNote.trim() || undefined,
    }

    try {
      if (editingBill) {
        await updateBill(editingBill.id, payload)
        showToast('Đã cập nhật hóa đơn thành công')
      } else {
        await addBill(payload)
        showToast('Đã tạo hóa đơn mới thành công')
      }
      setIsModalOpen(false)
    } catch (err: any) {
      showToast(err?.message || 'Không thể lưu hóa đơn. Vui lòng thử lại!')
    }
  }

  // Mở modal thu tiền đồng bộ
  const handleOpenCollectModal = (bill: BillItem) => {
    setCollectingBill(bill)
    setCollectPaymentMethod('cash')
    setIsCollectModalOpen(true)
  }

  // Thực hiện thu tiền
  const handleExecuteCollect = async () => {
    if (!collectingBill) return
    const targetBill = collectingBill
    const method = collectPaymentMethod
    setIsCollectModalOpen(false)
    try {
      await markAsPaid(targetBill.id, method)
      showToast(`Đã thu ${formatVND(targetBill.totalAmount)} (${method === 'cash' ? 'Tiền mặt' : 'Chuyển khoản'}) - ${targetBill.roomNumber}`)
    } catch (err: any) {
      showToast(err?.message || 'Không thể cập nhật trạng thái thanh toán!')
    }
  }

  // Mở Popup mã VietQR động
  const handleOpenQrModal = async (bill: BillItem) => {
    setQrModalBill(bill)
    setQrInfo(null)
    setIsQrModalOpen(true)
    setIsLoadingQr(true)

    try {
      const res = await mobilePaymentApi.getBillQr(bill.id)
      if (res && res.qrUrl && res.banking?.bankAccount) {
        setQrInfo({
          qrUrl: res.qrUrl,
          paymentCode: res.paymentCode,
          banking: res.banking,
        })
      } else {
        setQrInfo(null)
        showToast('Chưa thiết lập tài khoản ngân hàng (vào Cài đặt → Tài khoản ngân hàng).')
      }
    } catch {
      setQrInfo(null)
      showToast('Không thể tải mã VietQR từ máy chủ.')
    } finally {
      setIsLoadingQr(false)
    }
  }

  // Tự động kiểm tra trạng thái thanh toán mỗi 5 giây khi đang mở mã VietQR
  useEffect(() => {
    if (!isQrModalOpen || !qrModalBill) return
    const timer = setInterval(async () => {
      try {
        const res = await mobilePaymentApi.getBillQr(qrModalBill.id)
        if (res && res.status === 'paid') {
          setIsQrModalOpen(false)
          if (refreshBills) await refreshBills()
          await refreshNotifications()
          showToast(`Đã nhận thanh toán tự động ${formatVND(qrModalBill.totalAmount)} - ${qrModalBill.roomNumber}!`)
        }
      } catch {
        // Bỏ qua lỗi mạng tạm thời trong lúc polling
      }
    }, 5000)
    return () => clearInterval(timer)
  }, [isQrModalOpen, qrModalBill?.id])

  // Mở modal xem trước & xuất ảnh phiếu thu kèm VietQR
  const handleShareBill = (bill: BillItem) => {
    setReceiptBill(bill)
  }

  // Dự phòng chia sẻ hóa đơn dạng văn bản thuần
  const handleShareBillText = async (bill: BillItem) => {
    const roomClean = bill.roomNumber.replace(/[^\d]/g, '') || '101'
    let paymentCode = `HD${roomClean}T${bill.month}B${bill.id}`
    let qrSection = ''

    try {
      const res = await mobilePaymentApi.getBillQr(bill.id)
      if (res?.qrUrl && res?.banking?.bankAccount) {
        paymentCode = res.paymentCode || paymentCode
        qrSection = `\n\nQUÉT MÃ VIETQR ĐỂ THANH TOÁN:\n${res.qrUrl}\n(Nội dung chuyển khoản: ${paymentCode})`
      }
    } catch {
      // Bỏ qua nếu chưa cấu hình ngân hàng hoặc mất mạng
    }

    const waterShareLine =
      isWaterPerPerson && bill.oldWaterMeter === 0
        ? `- Nước: ${formatVND(bill.waterAmount)}`
        : `- Nước (${bill.newWaterMeter} - ${bill.oldWaterMeter} = ${bill.waterUsage} m3): ${formatVND(bill.waterAmount)}`

    const text = `[HÓA ĐƠN TIỀN TRỌ T${bill.month}/${bill.year}]
Phòng: ${bill.roomNumber}
Khách thuê: ${bill.tenantName}
- Tiền phòng: ${formatVND(bill.roomFee)}
- Điện (${bill.newElectricMeter} - ${bill.oldElectricMeter} = ${bill.electricUsage} kWh): ${formatVND(bill.electricAmount)}
${waterShareLine}
- Internet: ${formatVND(bill.internetFee)}
- Rác: ${formatVND(bill.trashFee)}
${bill.otherFee ? `- Phụ phí: ${formatVND(bill.otherFee)}${bill.otherFeeNote ? ` (${bill.otherFeeNote})` : ''}\n` : ''}TỔNG CỘNG: ${formatVND(bill.totalAmount)}
Hạn đóng tiền: ${bill.dueDate}${qrSection}`

    Share.share({
      message: text,
      title: `Hóa đơn phòng ${bill.roomNumber}`,
    }).catch(() => { })
  }

  // Xuất file bảng tính Excel dạng CSV chuẩn UTF-8
  const handleExportExcelCsv = () => {
    const periodStr = selectedMonth === 'all' ? `Nam_${selectedYear}` : `Thang_${selectedMonth}_${selectedYear}`
    const periodTitle = selectedMonth === 'all' ? `CẢ NĂM ${selectedYear}` : `THÁNG ${selectedMonth}/${selectedYear}`

    // Header thông tin bảng tính
    let csv = `BÁO CÁO THU TIỀN PHÒNG & DỊCH VỤ - ${periodTitle}\n`
    csv += `Cơ sở nhà trọ: ${houseName}\n`
    csv += `Địa chỉ: ${houseAddress}\n`
    csv += `Ngày xuất bảng tính: ${new Date().toLocaleDateString('vi-VN')}\n\n`

    // Các cột bảng tính Excel
    csv += `STT,Số phòng,Khách thuê,Số điện thoại,Trạng thái,Ngày đóng tiền,Hình thức,Tiền phòng (VNĐ),Số điện (kWh),Tiền điện (VNĐ),Số nước (m3),Tiền nước (VNĐ),Internet & Rác (VNĐ),Phụ phí (VNĐ),TỔNG TIỀN (VNĐ),Hạn nộp tiền,Ghi chú\n`

    // Dòng dữ liệu từng phòng
    filteredBills.forEach((b, i) => {
      const statusText = b.status === 'paid' ? 'ĐÃ THU' : 'CHƯA THU'
      const paidDateText = b.paidDate || '-'
      const paymentMethodText = b.paymentMethod === 'cash' ? 'Tiền mặt' : b.paymentMethod === 'banking' ? 'Chuyển khoản' : '-'
      const internetTrashFee = b.internetFee + b.trashFee
      const noteText = (b.note || '').replace(/"/g, '""')

      csv += `"${i + 1}","${b.roomNumber}","${b.tenantName}","${b.tenantPhone || ''}","${statusText}","${paidDateText}","${paymentMethodText}",${b.roomFee},${b.electricUsage},${b.electricAmount},${b.waterUsage},${b.waterAmount},${internetTrashFee},${b.otherFee || 0},${b.totalAmount},"${b.dueDate}","${noteText}"\n`
    })

    // Dòng tổng kết doanh thu cuối bảng tính Excel theo kỳ chọn
    csv += `\n"","TỔNG DOANH THU","","","","","","","","","","","",,${monthTotalAmount},"",""\n`
    csv += `"","ĐÃ THU ĐƯỢC","","","${monthPaidAmount}","","","","","","","","","","","",""\n`
    csv += `"","CẦN THU (CÒN NỢ)","","","${monthUnpaidAmount}","","","","","","","","","","","",""\n`

    Share.share({
      message: csv,
      title: `Bang_tinh_thu_tien_tro_${periodStr}.csv`,
    }).catch(() => { })
  }

  // Chia sẻ bản tóm tắt đối soát qua Zalo / Tin nhắn
  const handleShareSummaryText = () => {
    const periodStr = selectedMonth === 'all' ? `NĂM ${selectedYear}` : `THÁNG ${selectedMonth}/${selectedYear}`
    let reportText = `========================================\n`
    reportText += `   BÁO CÁO DOANH THU THU TIỀN TRỌ\n`
    reportText += `Cơ sở: ${houseName}\n`
    reportText += `Địa chỉ: ${houseAddress}\n`
    reportText += `Kỳ đối soát: ${periodStr}\n`
    reportText += `Ngày xuất: ${new Date().toLocaleDateString('vi-VN')}\n`
    reportText += `----------------------------------------\n`
    reportText += `TỔNG HỢP DOANH THU:\n`
    reportText += `- Tổng số phòng: ${filteredBills.length} phòng\n`
    reportText += `- ĐÃ THU ĐƯỢC: ${formatVND(monthPaidAmount)}\n`
    reportText += `- CẦN THU / CÒN NỢ: ${formatVND(monthUnpaidAmount)}\n`
    reportText += `- TỔNG DOANH THU KỲ NÀY: ${formatVND(monthTotalAmount)}\n`
    reportText += `----------------------------------------\n`
    reportText += `DANH SÁCH CHI TIẾT TỪNG PHÒNG:\n`
    filteredBills.forEach((b, i) => {
      const statusStr = b.status === 'paid' ? `Đã thu (${b.paidDate || 'đã nộp'})` : `Chưa thu (Hạn: ${b.dueDate})`
      reportText += `${i + 1}. [${b.roomNumber}] ${b.tenantName}: ${formatVND(b.totalAmount)} [${statusStr}]\n`
      reportText += `   + Phòng: ${formatVND(b.roomFee)} | Điện: ${b.electricUsage}kWh | Nước: ${b.waterUsage}m³ | Dịch vụ: ${formatVND(b.internetFee + b.trashFee)}\n`
    })
    reportText += `========================================\n`
    reportText += `Người phụ trách: ${user?.name || 'Chủ trọ'}\n`

    Share.share({
      message: reportText,
      title: `Báo cáo doanh thu ${periodStr}`,
    }).catch(() => { })
  }

  // Mở modal xác nhận xóa hóa đơn đồng bộ
  const handleOpenDeleteModal = (bill: BillItem) => {
    setDeletingBill(bill)
    setIsDeleteModalOpen(true)
  }

  // Thực hiện xóa hóa đơn
  const handleExecuteDelete = () => {
    if (!deletingBill) return
    deleteBill(deletingBill.id)
    setIsDeleteModalOpen(false)
    showToast(`Đã xóa hóa đơn phòng ${deletingBill.roomNumber}`)
  }

  // Live estimate total calculation & contract/duplicate guards for modal
  const cleanSelectedFormRoom = formRoomNumber.replace(/[^\d]/g, '')
  const formActiveContract = useMemo(() => {
    return tenants.find(
      (t) =>
        t.status === 'active' &&
        (t.roomNumber.toLowerCase() === formRoomNumber.toLowerCase() ||
          (cleanSelectedFormRoom !== '' && t.roomNumber.replace(/[^\d]/g, '') === cleanSelectedFormRoom))
    )
  }, [tenants, formRoomNumber, cleanSelectedFormRoom])

  const formExistingPeriodBill = useMemo(() => {
    if (editingBill) return null
    return bills.find(
      (b) =>
        (b.roomNumber.toLowerCase() === formRoomNumber.toLowerCase() ||
          (cleanSelectedFormRoom !== '' && b.roomNumber.replace(/[^\d]/g, '') === cleanSelectedFormRoom)) &&
        b.month === Number(formMonth) &&
        b.year === Number(formYear)
    )
  }, [bills, editingBill, formRoomNumber, cleanSelectedFormRoom, formMonth, formYear])

  const formHasPrevBill = useMemo(() => {
    if (editingBill) return false
    return Boolean(getLastBillForRoom(formRoomNumber))
  }, [editingBill, formRoomNumber, bills])

  const appliedElectricRate = Number(formElectricRate) || utilitySettings.electricRate
  const appliedWaterRate = Number(formWaterRate) || utilitySettings.waterRate

  const calcElectricUsage = Math.max(0, (Number(formNewElectric) || 0) - (Number(formOldElectric) || 0))
  const calcElectricAmount = calcElectricUsage * appliedElectricRate
  const calcWaterUsage = Math.max(0, (Number(formNewWater) || 0) - (Number(formOldWater) || 0))
  const calcWaterAmount = isWaterPerPerson
    ? Number(formWaterFee) || 0
    : calcWaterUsage * appliedWaterRate
  const calcTotal =
    (Number(formRoomFee) || 0) +
    calcElectricAmount +
    calcWaterAmount +
    (Number(formInternetFee) || 0) +
    (Number(formTrashFee) || 0) +
    (Number(formOtherFee) || 0)

  return (
    <View style={styles.safeArea}>
      <StatusBar barStyle="light-content" />

      {/* Header */}
      <View style={styles.header}>
        <View style={styles.headerTextGroup}>
          <Text style={styles.headerTitle} numberOfLines={1}>Hóa đơn</Text>
          <Text style={styles.headerSubtitle} numberOfLines={1}>
            {selectedMonth === 'all' ? `Tất cả các tháng năm ${selectedYear}` : `Tháng ${selectedMonth}/${selectedYear}`} • {filteredBills.length} hóa đơn
          </Text>
        </View>

        <View style={styles.headerRightActions}>
          <TouchableOpacity style={styles.addBtn} onPress={handleOpenAddModal} activeOpacity={0.8}>
            <Text style={styles.addBtnText}>Lập hóa đơn</Text>
          </TouchableOpacity>
          <NotificationBellButton />
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.container}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={handleRefresh}
            tintColor="#0f172a"
            colors={['#0f172a']}
          />
        }
      >
        {/* Revenue Stats Banner */}
        <View style={styles.statsBanner}>
          <View style={[styles.statCol, { borderRightWidth: 1, borderRightColor: '#e2e8f0' }]}>
            <Text style={styles.statColLabel}>
              {selectedMonth === 'all' ? `ĐÃ THU (NĂM ${selectedYear})` : `ĐÃ THU THÁNG ${selectedMonth}`}
            </Text>
            <Text style={[styles.statColValue, { color: '#059669' }]} numberOfLines={1} adjustsFontSizeToFit>
              {formatVND(monthPaidAmount)}
            </Text>
          </View>
          <View style={styles.statCol}>
            <Text style={styles.statColLabel}>
              {selectedMonth === 'all' ? `CẦN THU (NĂM ${selectedYear})` : `CÒN THIẾU THÁNG ${selectedMonth}`}
            </Text>
            <Text style={[styles.statColValue, { color: '#dc2626' }]} numberOfLines={1} adjustsFontSizeToFit>
              {formatVND(monthUnpaidAmount)}
            </Text>
          </View>
        </View>

        {/* Quick Actions Row: Ghi chỉ số, Gửi bill tổng & Báo cáo */}
        <View style={styles.bannerActionsRow}>
          <TouchableOpacity
            style={styles.batchBannerBtn}
            onPress={handleOpenBatchModal}
            activeOpacity={0.8}
          >
            <Text style={styles.batchBannerBtnText} numberOfLines={1}>Ghi chỉ số</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.batchBannerBtn}
            onPress={() => setIsBatchSendModalOpen(true)}
            activeOpacity={0.8}
          >
            <Text style={styles.batchBannerBtnText} numberOfLines={1}>Gửi hóa đơn</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.exportReportBannerBtn}
            onPress={() => setIsReportModalOpen(true)}
            activeOpacity={0.8}
          >
            <Text style={styles.exportReportBannerText} numberOfLines={1}>
              Báo cáo {selectedMonth === 'all' ? `${selectedYear}` : `T${selectedMonth}`}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Month Selector Carousel */}
        <View style={styles.monthRow}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((m) => {
              const count = bills.filter((b) => b.month === m && b.year === selectedYear).length
              const isCur = m === currentMonth
              return (
                <TouchableOpacity
                  key={m}
                  style={[styles.monthChip, selectedMonth === m && styles.monthChipActive]}
                  onPress={() => setSelectedMonth(m)}
                >
                  <Text style={[styles.monthChipText, selectedMonth === m && styles.monthChipTextActive]}>
                    Tháng {m} {isCur ? '(Hiện tại)' : count > 0 ? `(${count})` : ''}
                  </Text>
                </TouchableOpacity>
              )
            })}
            <TouchableOpacity
              style={[styles.monthChip, selectedMonth === 'all' && styles.monthChipActive]}
              onPress={() => setSelectedMonth('all')}
            >
              <Text style={[styles.monthChipText, selectedMonth === 'all' && styles.monthChipTextActive]}>
                Cả năm {selectedYear} ({bills.filter((b) => b.year === selectedYear).length})
              </Text>
            </TouchableOpacity>
          </ScrollView>
        </View>

        {/* Search Box */}
        <View style={styles.searchBox}>
          <TextInput
            style={styles.searchInput}
            placeholder="Tìm theo số phòng, tên khách thuê, SĐT..."
            placeholderTextColor="#94a3b8"
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
          {searchQuery !== '' && (
            <TouchableOpacity onPress={() => setSearchQuery('')}>
              <Text style={styles.clearSearchText}>✕</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Status Filter Bar (Đồng bộ kiểu phòng trọ) */}
        <View style={styles.statusFilterBar}>
          {[
            { id: 'all', label: `Tất cả (${periodBills.length})` },
            { id: 'unpaid', label: `Chưa thu (${periodUnpaidCount})` },
            { id: 'paid', label: `Đã thu (${periodPaidCount})` },
          ].map((st) => (
            <TouchableOpacity
              key={st.id}
              style={[styles.filterTab, filterStatus === st.id && styles.filterTabActive]}
              onPress={() => setFilterStatus(st.id)}
              activeOpacity={0.7}
            >
              <Text
                style={[styles.filterTabText, filterStatus === st.id && styles.filterTabTextActive]}
                numberOfLines={1}
              >
                {st.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Bills List */}
        {filteredBills.length === 0 ? (
          <View style={styles.emptyBox}>
            <Text style={styles.emptyTitle}>
              {selectedMonth === 'all'
                ? `Chưa có hóa đơn cho năm ${selectedYear}`
                : `Chưa có hóa đơn cho tháng ${selectedMonth}/${selectedYear}`}
            </Text>
            <Text style={styles.emptyDesc}>Chọn "+ Lập hóa đơn" để tạo phiếu thu điện nước cho các phòng.</Text>
          </View>
        ) : (
          <View style={styles.listContainer}>
            {paginatedBills.map((bill, idx) => {
              const isPaid = bill.status === 'paid'
              const billKey = String(bill.id || idx)
              const isExpanded = !!expandedBillIds[billKey]

              return (
                <View key={`${bill.id}-${idx}`} style={styles.billCard}>
                  {/* Collapsible Header (Bấm để thu gọn / mở rộng chi tiết) */}
                  <TouchableOpacity
                    style={styles.billCardHeaderTouchable}
                    onPress={() => toggleExpandBill(billKey)}
                    activeOpacity={0.7}
                  >
                    <View style={styles.billCardHeader}>
                      <View style={styles.roomTagRow}>
                        <Text style={styles.billRoomNumber}>{bill.roomNumber}</Text>
                        <View style={[styles.billStatusBadge, isPaid ? styles.badgePaid : styles.badgeUnpaid]}>
                          <Text style={[styles.billStatusText, isPaid ? styles.textPaid : styles.textUnpaid]}>
                            {isPaid ? 'ĐÃ THANH TOÁN' : 'CHƯA THANH TOÁN'}
                          </Text>
                        </View>
                      </View>

                      <View style={styles.headerRightPriceGroup}>
                        <Text style={styles.totalPriceHighlight} numberOfLines={1}>
                          {formatVND(bill.totalAmount)}
                        </Text>
                      </View>
                    </View>

                    {/* Tenant Info & Expand Hint Sub-row */}
                    <View style={styles.billTenantRow}>
                      <Text style={styles.billTenantName} numberOfLines={1} ellipsizeMode="tail">
                        Khách: <Text style={{ fontWeight: '700', color: '#1e293b' }}>{bill.tenantName}</Text>
                      </Text>

                    </View>
                  </TouchableOpacity>

                  {/* Chi tiết hóa đơn chỉ hiển thị khi mở rộng */}
                  {isExpanded && (
                    <View style={styles.expandedContent}>
                      {/* Breakdown Table */}
                      <View style={styles.breakdownBox}>
                        <View style={styles.breakdownRow}>
                          <Text style={styles.itemLabel}>Tiền phòng:</Text>
                          <Text style={styles.itemVal}>{formatVND(bill.roomFee)}</Text>
                        </View>

                        <View style={styles.breakdownRow}>
                          <Text style={styles.itemLabel}>
                            Điện ({bill.oldElectricMeter} ➔ {bill.newElectricMeter} = {bill.electricUsage} kWh):
                          </Text>
                          <Text style={styles.itemVal}>{formatVND(bill.electricAmount)}</Text>
                        </View>

                        <View style={styles.breakdownRow}>
                          <Text style={styles.itemLabel}>
                            {isWaterPerPerson && bill.oldWaterMeter === 0
                              ? 'Tiền nước:'
                              : `Nước (${bill.oldWaterMeter} ➔ ${bill.newWaterMeter} = ${bill.waterUsage} m³):`}
                          </Text>
                          <Text style={styles.itemVal}>{formatVND(bill.waterAmount)}</Text>
                        </View>

                        <View style={styles.breakdownRow}>
                          <Text style={styles.itemLabel}>Internet & Rác:</Text>
                          <Text style={styles.itemVal}>{formatVND(bill.internetFee + bill.trashFee)}</Text>
                        </View>

                        {Boolean(bill.otherFee && bill.otherFee > 0) && (
                          <View style={styles.breakdownRow}>
                            <Text style={styles.itemLabel}>Phụ phí ({bill.otherFeeNote || 'Khác'}):</Text>
                            <Text style={styles.itemVal}>{formatVND(bill.otherFee || 0)}</Text>
                          </View>
                        )}

                        <View style={styles.dueDateRow}>
                          <Text style={styles.dueDateLabel}>
                            {isPaid
                              ? `Đã thanh toán ngày: ${bill.paidDate || 'Hôm nay'} (${bill.paymentMethod === 'cash' ? 'Tiền mặt' : 'Chuyển khoản'})`
                              : `Hạn đóng: ${bill.dueDate}`}
                          </Text>
                        </View>
                      </View>

                      {/* Bill Actions */}
                      <View style={styles.cardActions}>
                        {!isPaid && (
                          <TouchableOpacity
                            style={styles.actionQrBtn}
                            onPress={() => handleOpenQrModal(bill)}
                            activeOpacity={0.8}
                          >
                            <Text style={styles.actionQrBtnText}>Mã QR</Text>
                          </TouchableOpacity>
                        )}

                        {!isPaid && (
                          <TouchableOpacity
                            style={styles.actionCollectBtn}
                            onPress={() => handleOpenCollectModal(bill)}
                            activeOpacity={0.8}
                          >
                            <Text style={styles.actionCollectBtnText}>Thu tiền</Text>
                          </TouchableOpacity>
                        )}

                        <TouchableOpacity
                          style={styles.actionShareBtn}
                          onPress={() => handleShareBill(bill)}
                          activeOpacity={0.8}
                        >
                          <Text style={styles.actionShareBtnText}>Gửi bill</Text>
                        </TouchableOpacity>

                        {!isPaid && (
                          <TouchableOpacity
                            style={styles.actionEditBtn}
                            onPress={() => handleOpenEditModal(bill)}
                            activeOpacity={0.8}
                          >
                            <Text style={styles.actionEditBtnText}>Sửa</Text>
                          </TouchableOpacity>
                        )}

                        <TouchableOpacity
                          style={styles.actionDeleteBtn}
                          onPress={() => handleOpenDeleteModal(bill)}
                          activeOpacity={0.8}
                        >
                          <Text style={styles.actionDeleteBtnText}>Xóa</Text>
                        </TouchableOpacity>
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
          totalItems={filteredBills.length}
          pageSize={ITEMS_PER_PAGE}
          onPageChange={(page) => setCurrentPage(page)}
        />
      </ScrollView>

      {/* Modal Add / Edit Bill */}
      <Modal visible={isModalOpen} animationType="none" transparent statusBarTranslucent onRequestClose={() => setIsModalOpen(false)}>
        <SafeAreaView style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {editingBill ? 'Chỉnh sửa hóa đơn' : 'Lập hóa đơn tiền nhà & Điện nước'}
              </Text>
              <TouchableOpacity onPress={() => setIsModalOpen(false)}>
                <Text style={styles.modalCloseText}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView contentContainerStyle={styles.modalScroll}>
              {/* Select Month & Year & Room (Khóa cố định khi đang sửa hóa đơn) */}
              {editingBill ? (
                <View style={styles.editBillInfoBanner}>
                  <Text style={styles.editBillInfoText}>
                    Phòng {formRoomNumber} • Kỳ tháng {formMonth}/{formYear}
                  </Text>
                </View>
              ) : (
                <>
                  <Text style={styles.fieldLabel}>Kỳ hóa đơn (Tháng / Năm) *</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 6 }}>
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((m) => (
                      <TouchableOpacity
                        key={m}
                        style={[styles.modalChip, formMonth === m && styles.modalChipActive]}
                        onPress={() => {
                          setFormMonth(m)
                          setFormDueDate(buildDefaultDueDate(formYear, m))
                        }}
                      >
                        <Text style={[styles.modalChipText, formMonth === m && styles.modalChipTextActive]}>
                          Tháng {m}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                  <View style={{ flexDirection: 'row', gap: 6, marginBottom: 8 }}>
                    {[2025, 2026, 2027].map((y) => (
                      <TouchableOpacity
                        key={y}
                        style={[
                          styles.modalChip,
                          { paddingHorizontal: 14 },
                          formYear === y && styles.modalChipActive,
                        ]}
                        onPress={() => {
                          setFormYear(y)
                          setFormDueDate(buildDefaultDueDate(y, formMonth))
                        }}
                      >
                        <Text style={[styles.modalChipText, formYear === y && styles.modalChipTextActive]}>
                          Năm {y}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>

                  {/* Select Room (Chỉ hiện phòng đang cho thuê) */}
                  <Text style={styles.fieldLabel}>
                    Chọn phòng đang thuê ({rentedRoomsForBilling.length} phòng)
                  </Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 6 }}>
                    {rentedRoomsForBilling.map((r) => {
                      const cleanR = r.roomNumber.replace(/[^\d]/g, '')
                      const hasBillInPeriod = bills.some(
                        (b) =>
                          (b.roomNumber.toLowerCase() === r.roomNumber.toLowerCase() ||
                            (cleanR !== '' && b.roomNumber.replace(/[^\d]/g, '') === cleanR)) &&
                          b.month === Number(formMonth) &&
                          b.year === Number(formYear)
                      )
                      const isSelected = formRoomNumber === r.roomNumber
                      return (
                        <TouchableOpacity
                          key={r.id}
                          style={[
                            styles.modalChip,
                            isSelected && styles.modalChipActive,
                            hasBillInPeriod && !isSelected && { opacity: 0.55 },
                          ]}
                          onPress={() => handleSelectRoomForForm(r.roomNumber)}
                        >
                          <Text
                            style={[
                              styles.modalChipText,
                              isSelected && styles.modalChipTextActive,
                            ]}
                          >
                            {r.roomNumber}
                            {hasBillInPeriod ? ' • Đã lập' : ''}
                          </Text>
                        </TouchableOpacity>
                      )
                    })}
                  </ScrollView>
                </>
              )}

              {/* Warning if bill already exists for this room & period */}
              {formExistingPeriodBill && (
                <View style={styles.duplicateWarningBox}>
                  <Text style={styles.duplicateWarningText}>
                    Phòng {formRoomNumber} đã có hóa đơn kỳ {formMonth}/{formYear}
                    {formExistingPeriodBill.status === 'paid' ? ' (Đã thanh toán — không thể lập mới hoặc thay đổi giá tiền).' : ' (Chưa thanh toán).'}
                  </Text>
                </View>
              )}

              <View style={styles.formRow}>
                <View style={{ flex: 1, marginRight: 8 }}>
                  <Text style={styles.fieldLabel}>
                    Tên khách thuê {formActiveContract ? '(Theo HĐ)' : '(*)'}
                  </Text>
                  <TextInput
                    style={[styles.formInput, formActiveContract && styles.formInputLocked]}
                    placeholder="VD: Nguyễn Văn A"
                    value={formTenantName}
                    onChangeText={setFormTenantName}
                    editable={!formActiveContract}
                  />
                </View>
                <View style={{ flex: 1, marginLeft: 8 }}>
                  <Text style={styles.fieldLabel}>Số điện thoại</Text>
                  <TextInput
                    style={[styles.formInput, formActiveContract && styles.formInputLocked]}
                    placeholder="VD: 0988 123 456"
                    keyboardType="phone-pad"
                    value={formTenantPhone}
                    onChangeText={setFormTenantPhone}
                    editable={!formActiveContract}
                  />
                </View>
              </View>

              <Text style={styles.fieldLabel}>
                Tiền phòng (VNĐ) {formActiveContract ? '• Khóa theo hợp đồng' : ''}
              </Text>
              <TextInput
                style={[styles.formInput, formActiveContract && styles.formInputLocked]}
                placeholder="2500000"
                keyboardType="number-pad"
                value={formRoomFee}
                onChangeText={setFormRoomFee}
                editable={!formActiveContract}
              />

              {/* Electric Inputs */}
              <View style={styles.subCard}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <Text style={styles.subCardTitle}>Điện sinh hoạt</Text>
                  <Text style={styles.rateBadgeText}>Đơn giá: {formatVND(appliedElectricRate)}/kWh</Text>
                </View>
                <View style={styles.formRow}>
                  <View style={{ flex: 1, marginRight: 8 }}>
                    <Text style={styles.fieldSubLabel}>
                      Chỉ số cũ {editingBill ? '' : formHasPrevBill ? '(Kỳ trước)' : '(Ban đầu)'}
                    </Text>
                    <TextInput
                      style={[styles.formInput, formHasPrevBill && styles.formInputLocked]}
                      keyboardType="number-pad"
                      value={formOldElectric}
                      onChangeText={setFormOldElectric}
                      editable={!formHasPrevBill}
                    />
                  </View>
                  <View style={{ flex: 1, marginLeft: 8 }}>
                    <Text style={styles.fieldSubLabel}>Chỉ số mới</Text>
                    <TextInput
                      style={styles.formInput}
                      keyboardType="number-pad"
                      placeholder="Nhập số mới"
                      placeholderTextColor="#94a3b8"
                      value={formNewElectric}
                      onChangeText={setFormNewElectric}
                    />
                  </View>
                </View>
                <Text style={styles.calcPreviewText}>
                  = {calcElectricUsage} kWh ➔ {formatVND(calcElectricAmount)}
                </Text>
              </View>

              {/* Water Inputs */}
              {isWaterPerPerson ? (
                <View style={{ marginBottom: 12 }}>
                  <Text style={styles.fieldLabel}>
                    Tiền nước (VNĐ)
                    {!editingBill
                      ? ` • ${1 + (formActiveContract?.roommates?.length || 0)} người`
                      : ''}
                  </Text>
                  <TextInput
                    style={styles.formInput}
                    keyboardType="number-pad"
                    value={formWaterFee}
                    onChangeText={setFormWaterFee}
                  />
                </View>
              ) : (
                <View style={styles.subCard}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <Text style={styles.subCardTitle}>Nước sinh hoạt</Text>
                    <Text style={styles.rateBadgeText}>
                      Đơn giá: {formatVND(appliedWaterRate)}/m³
                    </Text>
                  </View>
                  <View style={styles.formRow}>
                    <View style={{ flex: 1, marginRight: 8 }}>
                      <Text style={styles.fieldSubLabel}>
                        Chỉ số cũ {editingBill ? '' : formHasPrevBill ? '(Kỳ trước)' : '(Ban đầu)'}
                      </Text>
                      <TextInput
                        style={[styles.formInput, formHasPrevBill && styles.formInputLocked]}
                        keyboardType="number-pad"
                        value={formOldWater}
                        onChangeText={setFormOldWater}
                        editable={!formHasPrevBill}
                      />
                    </View>
                    <View style={{ flex: 1, marginLeft: 8 }}>
                      <Text style={styles.fieldSubLabel}>Chỉ số mới</Text>
                      <TextInput
                        style={styles.formInput}
                        keyboardType="number-pad"
                        placeholder="Nhập số mới"
                        placeholderTextColor="#94a3b8"
                        value={formNewWater}
                        onChangeText={setFormNewWater}
                      />
                    </View>
                  </View>
                  <Text style={styles.calcPreviewText}>
                    = {calcWaterUsage} m³ ➔ {formatVND(calcWaterAmount)}
                  </Text>
                </View>
              )}

              {/* Other Services */}
              <View style={styles.formRow}>
                <View style={{ flex: 1, marginRight: 8 }}>
                  <Text style={styles.fieldLabel}>
                    Internet (VNĐ)
                    {!editingBill && utilitySettings.internetUnit === 'person'
                      ? ` • ${1 + (formActiveContract?.roommates?.length || 0)} người`
                      : ''}
                  </Text>
                  <TextInput
                    style={styles.formInput}
                    keyboardType="number-pad"
                    value={formInternetFee}
                    onChangeText={setFormInternetFee}
                  />
                </View>
                <View style={{ flex: 1, marginLeft: 8 }}>
                  <Text style={styles.fieldLabel}>
                    Rác / Vệ sinh (VNĐ)
                    {!editingBill && utilitySettings.trashUnit === 'person'
                      ? ` • ${1 + (formActiveContract?.roommates?.length || 0)} người`
                      : ''}
                  </Text>
                  <TextInput
                    style={styles.formInput}
                    keyboardType="number-pad"
                    value={formTrashFee}
                    onChangeText={setFormTrashFee}
                  />
                </View>
              </View>

              <View style={styles.formRow}>
                <View style={{ flex: 1, marginRight: 8 }}>
                  <Text style={styles.fieldLabel}>Phụ phí phát sinh</Text>
                  <TextInput
                    style={styles.formInput}
                    placeholder="0"
                    keyboardType="number-pad"
                    value={formOtherFee}
                    onChangeText={setFormOtherFee}
                  />
                </View>
                <View style={{ flex: 1, marginLeft: 8 }}>
                  <Text style={styles.fieldLabel}>Lý do phụ phí</Text>
                  <TextInput
                    style={styles.formInput}
                    placeholder="VD: Phí sửa vòi nước"
                    value={formOtherFeeNote}
                    onChangeText={setFormOtherFeeNote}
                  />
                </View>
              </View>

              <Text style={styles.fieldLabel}>
                Hạn nộp tiền (Đồng bộ ngày {utilitySettings.paymentDueDay || 25} hàng tháng)
              </Text>
              <TextInput
                style={[styles.formInput, !editingBill && styles.formInputLocked]}
                placeholder="YYYY-MM-DD"
                value={formDueDate}
                onChangeText={setFormDueDate}
                editable={Boolean(editingBill)}
              />

              {/* Total Calculation Display */}
              <View style={styles.totalPreviewBox}>
                <Text style={styles.totalPreviewLabel}>TỔNG CỘNG HÓA ĐƠN:</Text>
                <Text style={styles.totalPreviewValue}>{formatVND(calcTotal)}</Text>
              </View>
            </ScrollView>

            <View style={styles.modalFooter}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => setIsModalOpen(false)}
                activeOpacity={0.8}
              >
                <Text style={styles.modalCancelText}>Hủy bỏ</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.modalSubmitBtn, Boolean(formExistingPeriodBill) && { opacity: 0.45 }]}
                onPress={handleSaveBill}
                disabled={Boolean(formExistingPeriodBill)}
                activeOpacity={0.8}
              >
                <Text style={styles.modalSubmitText}>{editingBill ? 'Cập nhật' : 'Lưu hóa đơn'}</Text>
              </TouchableOpacity>
            </View>
          </View>
          <InAppToast message={toastMessage} />
        </SafeAreaView>
      </Modal>

      {/* ============================================================== */}
      {/* POPUP MODAL: Bảng tính Excel Báo cáo Thu Tiền Tháng */}
      {/* ============================================================== */}
      <Modal
        visible={isReportModalOpen}
        animationType="none"
        transparent
        statusBarTranslucent
        onRequestClose={() => setIsReportModalOpen(false)}
      >
        <SafeAreaView style={styles.modalOverlay}>
          <View style={[styles.modalContent, { maxHeight: '92%' }]}>
            <View style={styles.modalHeader}>
              <View style={{ flex: 1, paddingRight: 8 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <View style={styles.excelIconTag}>
                    <Text style={styles.excelIconTagText}>EXCEL</Text>
                  </View>
                  <Text style={styles.modalTitle}>Bảng Tính Thu Tiền Trọ</Text>
                </View>
                <Text style={styles.modalSubtitleRoommate} numberOfLines={1}>
                  {selectedMonth === 'all' ? `Tổng kết cả năm ${selectedYear}` : `Kỳ tháng ${selectedMonth}/${selectedYear}`} • {houseName}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setIsReportModalOpen(false)}>
                <Text style={styles.modalCloseText}>✕</Text>
              </TouchableOpacity>
            </View>

            {/* Quick Metrics Bar on top of Excel sheet */}
            <View style={styles.excelMetricBar}>
              <View style={[styles.excelMetricItem, { backgroundColor: '#f0fdf4', borderColor: '#bbf7d0' }]}>
                <Text style={styles.excelMetricLabel}>
                  {selectedMonth === 'all' ? 'ĐÃ THU (NĂM):' : `ĐÃ THU (THÁNG ${selectedMonth}):`}
                </Text>
                <Text style={[styles.excelMetricVal, { color: '#166534' }]}>{formatVND(monthPaidAmount)}</Text>
              </View>
              <View style={[styles.excelMetricItem, { backgroundColor: '#fef2f2', borderColor: '#fecaca' }]}>
                <Text style={styles.excelMetricLabel}>
                  {selectedMonth === 'all' ? 'CÒN NỢ (NĂM):' : `CÒN NỢ (THÁNG ${selectedMonth}):`}
                </Text>
                <Text style={[styles.excelMetricVal, { color: '#991b1b' }]}>{formatVND(monthUnpaidAmount)}</Text>
              </View>
              <View style={[styles.excelMetricItem, { backgroundColor: '#eff6ff', borderColor: '#bfdbfe' }]}>
                <Text style={styles.excelMetricLabel}>TỔNG DOANH THU:</Text>
                <Text style={[styles.excelMetricVal, { color: '#1d4ed8' }]}>
                  {formatVND(monthTotalAmount)}
                </Text>
              </View>
            </View>

            {/* Excel Sheet Container: Horizontal & Vertical Scroll */}
            <ScrollView style={styles.excelSheetVerticalScroll} showsVerticalScrollIndicator={true}>
              <ScrollView horizontal={true} showsHorizontalScrollIndicator={true}>
                <View style={styles.excelTable}>
                  {/* Excel Column Headers */}
                  <View style={styles.excelHeaderRow}>
                    <Text style={[styles.excelHeaderCell, { width: 44, textAlign: 'center' }]}>STT</Text>
                    <Text style={[styles.excelHeaderCell, { width: 80 }]}>Số phòng</Text>
                    <Text style={[styles.excelHeaderCell, { width: 140 }]}>Khách thuê</Text>
                    <Text style={[styles.excelHeaderCell, { width: 105, textAlign: 'center' }]}>Trạng thái</Text>
                    <Text style={[styles.excelHeaderCell, { width: 120, textAlign: 'right' }]}>Tổng tiền</Text>
                    <Text style={[styles.excelHeaderCell, { width: 110, textAlign: 'center' }]}>Ngày đóng</Text>
                    <Text style={[styles.excelHeaderCell, { width: 105, textAlign: 'center' }]}>Hình thức</Text>
                    <Text style={[styles.excelHeaderCell, { width: 110, textAlign: 'right' }]}>Tiền phòng</Text>
                    <Text style={[styles.excelHeaderCell, { width: 115, textAlign: 'right' }]}>Tiền điện</Text>
                    <Text style={[styles.excelHeaderCell, { width: 110, textAlign: 'right' }]}>Tiền nước</Text>
                    <Text style={[styles.excelHeaderCell, { width: 105, textAlign: 'right' }]}>Internet & Rác</Text>
                    <Text style={[styles.excelHeaderCell, { width: 90, textAlign: 'right' }]}>Phụ phí</Text>
                    <Text style={[styles.excelHeaderCell, { width: 100, textAlign: 'center' }]}>Hạn nộp</Text>
                    <Text style={[styles.excelHeaderCell, { width: 110 }]}>SĐT khách</Text>
                    <Text style={[styles.excelHeaderCell, { width: 140 }]}>Ghi chú</Text>
                  </View>

                  {/* Excel Data Rows */}
                  {filteredBills.map((b, idx) => {
                    const isPaid = b.status === 'paid'
                    const rowBg = idx % 2 === 0 ? '#ffffff' : '#f8fafc'
                    return (
                      <View key={b.id || idx} style={[styles.excelDataRow, { backgroundColor: rowBg }]}>
                        <Text style={[styles.excelCell, { width: 44, textAlign: 'center', color: '#64748b' }]}>
                          {idx + 1}
                        </Text>
                        <Text style={[styles.excelCell, { width: 80, fontWeight: '800', color: '#0f172a' }]}>
                          {b.roomNumber}
                        </Text>
                        <Text style={[styles.excelCell, { width: 140, fontWeight: '600', color: '#1e293b' }]} numberOfLines={1}>
                          {b.tenantName}
                        </Text>
                        <View style={[styles.excelCell, { width: 105, alignItems: 'center', justifyContent: 'center' }]}>
                          <View style={[styles.excelStatusBadge, isPaid ? styles.excelStatusPaid : styles.excelStatusUnpaid]}>
                            <Text style={[styles.excelStatusText, isPaid ? { color: '#15803d' } : { color: '#b91c1c' }]}>
                              {isPaid ? 'ĐÃ THU' : 'CHƯA THU'}
                            </Text>
                          </View>
                        </View>
                        <Text style={[styles.excelCell, { width: 120, textAlign: 'right', fontWeight: '800', color: '#2563eb' }]}>
                          {formatVND(b.totalAmount)}
                        </Text>
                        <Text style={[styles.excelCell, { width: 110, textAlign: 'center', color: isPaid ? '#0f172a' : '#94a3b8' }]}>
                          {isPaid ? (b.paidDate || 'Hôm nay') : '-'}
                        </Text>
                        <Text style={[styles.excelCell, { width: 105, textAlign: 'center', color: '#475569' }]}>
                          {isPaid ? (b.paymentMethod === 'cash' ? 'Tiền mặt' : 'Chuyển khoản') : '-'}
                        </Text>
                        <Text style={[styles.excelCell, { width: 110, textAlign: 'right', color: '#334155' }]}>
                          {formatVND(b.roomFee)}
                        </Text>
                        <Text style={[styles.excelCell, { width: 115, textAlign: 'right', color: '#334155' }]}>
                          {formatVND(b.electricAmount)}
                        </Text>
                        <Text style={[styles.excelCell, { width: 110, textAlign: 'right', color: '#334155' }]}>
                          {formatVND(b.waterAmount)}
                        </Text>
                        <Text style={[styles.excelCell, { width: 105, textAlign: 'right', color: '#334155' }]}>
                          {formatVND(b.internetFee + b.trashFee)}
                        </Text>
                        <Text style={[styles.excelCell, { width: 90, textAlign: 'right', color: '#334155' }]}>
                          {formatVND(b.otherFee || 0)}
                        </Text>
                        <Text style={[styles.excelCell, { width: 100, textAlign: 'center', color: '#64748b' }]}>
                          {b.dueDate}
                        </Text>
                        <Text style={[styles.excelCell, { width: 110, color: '#64748b' }]}>
                          {b.tenantPhone || '-'}
                        </Text>
                        <Text style={[styles.excelCell, { width: 140, color: '#64748b' }]} numberOfLines={1}>
                          {b.note || '-'}
                        </Text>
                      </View>
                    )
                  })}

                  {/* Excel Total Summary Footer Row */}
                  <View style={styles.excelFooterRow}>
                    <Text style={[styles.excelFooterCell, { width: 124, fontWeight: '800', textAlign: 'center' }]}>
                      TỔNG ({filteredBills.length} phòng)
                    </Text>
                    <Text style={[styles.excelFooterCell, { width: 140 }]}>-</Text>
                    <Text style={[styles.excelFooterCell, { width: 105, textAlign: 'center', fontWeight: '800' }]}>
                      {filteredBills.filter((b) => b.status === 'paid').length} ĐÃ THU
                    </Text>
                    <Text style={[styles.excelFooterCell, { width: 120, textAlign: 'right', fontWeight: '800', color: '#107c41' }]}>
                      {formatVND(monthTotalAmount)}
                    </Text>
                    <Text style={[styles.excelFooterCell, { width: 110 }]}>-</Text>
                    <Text style={[styles.excelFooterCell, { width: 105 }]}>-</Text>
                    <Text style={[styles.excelFooterCell, { width: 110, textAlign: 'right', fontWeight: '700' }]}>
                      {formatVND(filteredBills.reduce((s, b) => s + b.roomFee, 0))}
                    </Text>
                    <Text style={[styles.excelFooterCell, { width: 115, textAlign: 'right', fontWeight: '700' }]}>
                      {formatVND(filteredBills.reduce((s, b) => s + b.electricAmount, 0))}
                    </Text>
                    <Text style={[styles.excelFooterCell, { width: 110, textAlign: 'right', fontWeight: '700' }]}>
                      {formatVND(filteredBills.reduce((s, b) => s + b.waterAmount, 0))}
                    </Text>
                    <Text style={[styles.excelFooterCell, { width: 105, textAlign: 'right', fontWeight: '700' }]}>
                      {formatVND(filteredBills.reduce((s, b) => s + b.internetFee + b.trashFee, 0))}
                    </Text>
                    <Text style={[styles.excelFooterCell, { width: 90, textAlign: 'right', fontWeight: '700' }]}>
                      {formatVND(filteredBills.reduce((s, b) => s + (b.otherFee || 0), 0))}
                    </Text>
                    <Text style={[styles.excelFooterCell, { width: 100 }]}>-</Text>
                    <Text style={[styles.excelFooterCell, { width: 110 }]}>-</Text>
                    <Text style={[styles.excelFooterCell, { width: 140 }]}>-</Text>
                  </View>
                </View>
              </ScrollView>
            </ScrollView>

            <View style={styles.modalFooter}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => setIsReportModalOpen(false)}
                activeOpacity={0.8}
              >
                <Text style={styles.modalCancelText}>Đóng</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.excelShareSummaryBtn}
                onPress={handleShareSummaryText}
                activeOpacity={0.8}
              >
                <Text style={styles.excelShareSummaryBtnText}>Gửi tóm tắt</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.excelExportBtn}
                onPress={handleExportExcelCsv}
                activeOpacity={0.8}
              >
                <Text style={styles.excelExportBtnText}>Xuất file Excel (.csv)</Text>
              </TouchableOpacity>
            </View>
          </View>
        </SafeAreaView>
      </Modal>

      {/* ============================================================== */}
      {/* POPUP MODAL: Mã QR Thanh Toán VietQR */}
      {/* ============================================================== */}
      <Modal
        visible={isQrModalOpen}
        animationType="none"
        transparent
        statusBarTranslucent
        onRequestClose={() => setIsQrModalOpen(false)}
      >
        <SafeAreaView style={styles.modalOverlay}>
          <View style={[styles.modalContent, { maxHeight: '92%' }]}>
            <View style={styles.modalHeader}>
              <View style={{ flex: 1, paddingRight: 8 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <View style={styles.vietqrBadge}>
                    <Text style={styles.vietqrBadgeText}>VIETQR</Text>
                  </View>
                  <Text style={styles.modalTitle}>Quét Mã Thanh Toán</Text>
                </View>
                <Text style={styles.modalSubtitleRoommate} numberOfLines={1}>
                  Phòng {qrModalBill?.roomNumber} • Khách: {qrModalBill?.tenantName}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setIsQrModalOpen(false)}>
                <Text style={styles.modalCloseText}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView contentContainerStyle={styles.qrModalBody}>
              {/* Total Amount Tag */}
              <View style={styles.qrAmountBanner}>
                <Text style={styles.qrAmountLabel}>SỐ TIỀN CẦN THANH TOÁN</Text>
                <Text style={styles.qrAmountVal}>
                  {qrModalBill ? formatVND(qrModalBill.totalAmount) : '0 đ'}
                </Text>
              </View>

              {/* QR Image Box */}
              <View style={styles.qrImageBox}>
                {qrInfo?.qrUrl ? (
                  <Image
                    source={{ uri: qrInfo.qrUrl }}
                    style={styles.qrImage}
                    resizeMode="contain"
                  />
                ) : isLoadingQr ? (
                  <View style={styles.qrLoadingBox}>
                    <ActivityIndicator size="small" color="#2563eb" style={{ marginBottom: 8 }} />
                    <Text style={{ fontSize: 13, color: '#64748b' }}>Đang nạp mã QR...</Text>
                  </View>
                ) : (
                  <View style={styles.qrLoadingBox}>
                    <Text style={{ fontSize: 13, color: '#475569', textAlign: 'center', paddingHorizontal: 14, lineHeight: 19 }}>
                      Chưa cấu hình tài khoản ngân hàng cho dãy trọ này. Vào Cài đặt → Tài khoản ngân hàng để thiết lập VietQR.
                    </Text>
                  </View>
                )}
              </View>

              {/* Banking & Transfer Code Info */}
              <View style={styles.qrInfoCard}>
                <View style={styles.qrInfoRow}>
                  <Text style={styles.qrInfoLabel}>Ngân hàng thụ hưởng:</Text>
                  <Text style={styles.qrInfoValBold}>{qrInfo?.banking?.bankName || '—'}</Text>
                </View>

                <View style={styles.qrInfoRow}>
                  <Text style={styles.qrInfoLabel}>Số tài khoản:</Text>
                  <Text style={[styles.qrInfoValBold, { color: '#2563eb' }]}>
                    {qrInfo?.banking?.bankAccount || '—'}
                  </Text>
                </View>

                <View style={styles.qrInfoRow}>
                  <Text style={styles.qrInfoLabel}>Chủ tài khoản:</Text>
                  <Text style={styles.qrInfoValBold}>
                    {qrInfo?.banking?.bankHolderName || '—'}
                  </Text>
                </View>

                <View style={[styles.qrInfoRow, { borderTopWidth: 1, borderTopColor: '#e2e8f0', paddingTop: 8 }]}>
                  <Text style={styles.qrInfoLabel}>Nội dung chuyển khoản:</Text>
                  <View style={styles.qrCodePill}>
                    <Text style={styles.qrCodePillText}>
                      {qrInfo?.paymentCode ||
                        `HD${qrModalBill?.roomNumber.replace(/[^\d]/g, '')}T${qrModalBill?.month}B${qrModalBill?.id}`}
                    </Text>
                  </View>
                </View>
              </View>

              <View style={styles.qrGuideNotice}>
                <Text style={styles.qrGuideNoticeText}>
                  Khách chỉ cần mở bất kỳ App Ngân hàng (VCB, MB, Techcombank...) hoặc MoMo quét mã. Số tiền và nội dung chuyển khoản tự động điền sẵn.
                </Text>
              </View>
            </ScrollView>

            <View style={styles.modalFooter}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => setIsQrModalOpen(false)}
                activeOpacity={0.8}
              >
                <Text style={styles.modalCancelText}>Đóng</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.qrShareBtn}
                onPress={() => {
                  if (!qrModalBill) return
                  const target = qrModalBill
                  // Đóng QR modal trước khi mở BillReceiptImageModal (tránh chồng 2 Modal trên iOS)
                  setIsQrModalOpen(false)
                  setTimeout(() => handleShareBill(target), 80)
                }}
                activeOpacity={0.8}
              >
                <Text style={styles.qrShareBtnText}>Gửi bill & QR</Text>
              </TouchableOpacity>
            </View>
          </View>
        </SafeAreaView>
      </Modal>

      {/* ============================================================== */}
      {/* POPUP MODAL: Xác nhận thu tiền (Đồng bộ giao diện) */}
      {/* ============================================================== */}
      <Modal
        visible={isCollectModalOpen}
        animationType="none"
        transparent
        statusBarTranslucent
        onRequestClose={() => setIsCollectModalOpen(false)}
      >
        <SafeAreaView style={styles.dialogOverlay}>
          <View style={styles.dialogCard}>
            <View style={styles.dialogHeader}>
              <Text style={styles.dialogTitle}>Xác nhận thu tiền</Text>
              <TouchableOpacity onPress={() => setIsCollectModalOpen(false)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <Text style={styles.dialogCloseText}>✕</Text>
              </TouchableOpacity>
            </View>

            {collectingBill && (
              <View style={styles.dialogBody}>
                {/* Room & Tenant Info */}
                <View style={styles.dialogTargetRow}>
                  <Text style={styles.dialogRoomText}>{collectingBill.roomNumber}</Text>
                  <Text style={styles.dialogTenantText} numberOfLines={1}>
                    Khách: {collectingBill.tenantName}
                  </Text>
                </View>

                {/* Amount display */}
                <View style={styles.dialogAmountBox}>
                  <Text style={styles.dialogAmountLabel}>SỐ TIỀN THU</Text>
                  <Text style={styles.dialogAmountValue}>{formatVND(collectingBill.totalAmount)}</Text>
                </View>

                <Text style={styles.dialogMethodLabel}>Phương thức thanh toán:</Text>

                {/* Method Options */}
                <View style={styles.dialogMethodGroup}>
                  <TouchableOpacity
                    style={[
                      styles.dialogMethodItem,
                      collectPaymentMethod === 'cash' && styles.dialogMethodItemActive,
                    ]}
                    onPress={() => setCollectPaymentMethod('cash')}
                    activeOpacity={0.7}
                  >
                    <View style={[styles.dialogMethodRadio, collectPaymentMethod === 'cash' && styles.dialogMethodRadioActive]}>
                      {collectPaymentMethod === 'cash' && <View style={styles.dialogMethodRadioDot} />}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.dialogMethodTitle, collectPaymentMethod === 'cash' && styles.dialogMethodTitleActive]}>
                        Tiền mặt
                      </Text>
                      <Text style={styles.dialogMethodSub}>Thu tiền mặt trực tiếp từ khách</Text>
                    </View>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.dialogMethodItem,
                      collectPaymentMethod === 'banking' && styles.dialogMethodItemActive,
                    ]}
                    onPress={() => setCollectPaymentMethod('banking')}
                    activeOpacity={0.7}
                  >
                    <View style={[styles.dialogMethodRadio, collectPaymentMethod === 'banking' && styles.dialogMethodRadioActive]}>
                      {collectPaymentMethod === 'banking' && <View style={styles.dialogMethodRadioDot} />}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.dialogMethodTitle, collectPaymentMethod === 'banking' && styles.dialogMethodTitleActive]}>
                        Chuyển khoản
                      </Text>
                      <Text style={styles.dialogMethodSub}>Đã nhận qua tài khoản ngân hàng</Text>
                    </View>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            <View style={styles.dialogFooter}>
              <TouchableOpacity
                style={styles.dialogCancelBtn}
                onPress={() => setIsCollectModalOpen(false)}
                activeOpacity={0.8}
              >
                <Text style={styles.dialogCancelText}>Hủy bỏ</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.dialogConfirmBtn}
                onPress={handleExecuteCollect}
                activeOpacity={0.8}
              >
                <Text style={styles.dialogConfirmText}>Xác nhận đã thu</Text>
              </TouchableOpacity>
            </View>
          </View>
        </SafeAreaView>
      </Modal>

      {/* ============================================================== */}
      {/* MODAL: Ghi chỉ số điện nước hàng loạt (Minimalist Luxury)       */}
      {/* ============================================================== */}
      <Modal
        visible={isBatchModalOpen}
        animationType="none"
        transparent
        statusBarTranslucent
        onRequestClose={() => setIsBatchModalOpen(false)}
      >
        <SafeAreaView style={styles.batchModalOverlay}>
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            style={styles.batchModalContainer}
          >
            <View style={styles.batchModalCard}>
              {/* Header */}
              <View style={styles.batchModalHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.batchModalTitle}>Ghi chỉ số điện nước</Text>
                  <Text style={styles.batchModalSubtitle}>
                    Kỳ thanh toán tháng {batchMonth}/{batchYear} • Chốt nhanh hàng loạt
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() => {
                    // Đóng Batch Modal trước khi mở BatchMeterScanModal để không chồng 2 Modal trên iOS
                    setReopenBatchAfterScan(true)
                    setIsBatchModalOpen(false)
                    setTimeout(() => setIsAiMeterScanOpen(true), 80)
                  }}
                  style={{
                    backgroundColor: '#eff6ff',
                    borderWidth: 1,
                    borderColor: '#bfdbfe',
                    paddingHorizontal: 10,
                    paddingVertical: 7,
                    borderRadius: 8,
                    marginRight: 8,
                  }}
                  activeOpacity={0.8}
                >
                  <Text style={{ color: '#1d4ed8', fontSize: 12, fontWeight: '700' }}>
                    Quét ảnh
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setIsBatchModalOpen(false)}
                  style={styles.batchCloseBtn}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                >
                  <Text style={styles.batchCloseBtnText}>✕</Text>
                </TouchableOpacity>
              </View>

              {/* Month Selector Bar */}
              <View style={styles.batchMonthSelector}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.batchMonthList}>
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((m) => {
                    const isSelected = m === batchMonth
                    return (
                      <TouchableOpacity
                        key={m}
                        style={[styles.batchMonthChip, isSelected && styles.batchMonthChipActive]}
                        onPress={() => handleBatchMonthChange(m)}
                        activeOpacity={0.7}
                      >
                        <Text style={[styles.batchMonthChipText, isSelected && styles.batchMonthChipTextActive]}>
                          Tháng {m}
                        </Text>
                      </TouchableOpacity>
                    )
                  })}
                </ScrollView>
              </View>

              {/* Overview Summary Banner */}
              <View style={styles.batchSummaryBar}>
                <View style={styles.batchSummaryItem}>
                  <Text style={styles.batchSummaryLabel}>PHÒNG ĐANG THUÊ</Text>
                  <Text style={styles.batchSummaryVal}>{batchRooms.length}</Text>
                </View>
                <View style={[styles.batchSummaryItem, styles.batchSummaryItemBorder]}>
                  <Text style={styles.batchSummaryLabel}>CHƯA LẬP HĐ</Text>
                  <Text style={[styles.batchSummaryVal, { color: '#059669' }]}>
                    {batchRooms.filter((r) => !r.isLocked).length} / {batchRooms.length}
                  </Text>
                </View>
                <View style={styles.batchSummaryItem}>
                  <Text style={styles.batchSummaryLabel}>TỔNG ĐIỆN TIÊU THỤ</Text>
                  <Text style={[styles.batchSummaryVal, { color: '#2563eb' }]}>
                    {batchRooms.reduce((sum, r) => {
                      const e = Number(r.newElectric)
                      return (r.newElectric.trim() !== '' && !isNaN(e) && e >= r.oldElectric) ? sum + (e - r.oldElectric) : sum
                    }, 0).toLocaleString('vi-VN')} kWh
                  </Text>
                </View>
              </View>

              {/* Room Meter List */}
              <ScrollView
                style={styles.batchListScroll}
                contentContainerStyle={styles.batchListScrollContent}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
              >
                {batchRooms.length === 0 ? (
                  <View style={styles.batchEmptyBox}>
                    <Text style={styles.batchEmptyTitle}>Không có phòng đang thuê</Text>
                    <Text style={styles.batchEmptySub}>
                      Chỉ các phòng đã có hợp đồng thuê mới hiển thị để ghi chỉ số điện nước.
                    </Text>
                  </View>
                ) : (
                  batchRooms.map((item, idx) => {
                    const eNum = Number(item.newElectric)
                    const hasValidE = item.newElectric.trim() !== '' && !isNaN(eNum) && eNum >= item.oldElectric
                    const hasInvalidE = !item.isLocked && item.newElectric.trim() !== '' && !isNaN(eNum) && eNum < item.oldElectric
                    const eUsage = hasValidE ? eNum - item.oldElectric : 0
                    const eAmount = eUsage * item.electricRate

                    const wNum = Number(item.newWater)
                    const hasValidW = item.newWater.trim() !== '' && !isNaN(wNum) && wNum >= item.oldWater
                    const hasInvalidW = !item.isLocked && item.newWater.trim() !== '' && !isNaN(wNum) && wNum < item.oldWater
                    const needsWaterInput = !item.isLocked && !isWaterPerPerson && hasValidE && item.newWater.trim() === ''
                    const wUsage = hasValidW ? wNum - item.oldWater : 0
                    const wAmount = wUsage * item.waterRate

                    const fixedTotal = item.roomFee + item.internetFee + item.trashFee
                    const estTotal = fixedTotal + eAmount + wAmount
                    const isPaidBill = item.existingBillStatus === 'paid'

                    return (
                      <View
                        key={item.roomId}
                        style={[styles.batchRoomCard, item.isLocked && styles.batchRoomCardLocked]}
                      >
                        {/* Compact Card Header: Room + Tenant + Status + Est Total */}
                        <View style={styles.batchRoomHeader}>
                          <View style={styles.batchRoomInfo}>
                            <Text style={styles.batchRoomNumber} numberOfLines={1}>
                              {item.roomNumber}
                              <Text style={styles.batchTenantInline}>  •  {item.tenantName}</Text>
                            </Text>
                          </View>
                          <View style={styles.batchHeaderRight}>
                            <View
                              style={[
                                styles.batchBadge,
                                isPaidBill
                                  ? styles.batchBadgePaid
                                  : item.hasExistingBill
                                    ? styles.batchBadgeExisting
                                    : styles.batchBadgeNew,
                              ]}
                            >
                              <Text
                                style={[
                                  styles.batchBadgeText,
                                  isPaidBill
                                    ? styles.batchBadgeTextPaid
                                    : item.hasExistingBill
                                      ? styles.batchBadgeTextExisting
                                      : styles.batchBadgeTextNew,
                                ]}
                              >
                                {isPaidBill ? 'ĐÃ THANH TOÁN' : item.hasExistingBill ? 'ĐÃ LẬP HĐ' : 'CHƯA LẬP'}
                              </Text>
                            </View>
                            <Text style={styles.batchCardEstValue}>{formatVND(estTotal)}</Text>
                          </View>
                        </View>

                        {/* Compact Column Labels */}
                        <View style={styles.batchTableHead}>
                          <Text style={[styles.batchColHead, styles.batchTypeCol]}>LOẠI</Text>
                          <Text style={[styles.batchColHead, styles.batchOldCol, { textAlign: 'center' }]}>SỐ CŨ</Text>
                          <View style={styles.batchArrowCol} />
                          <Text style={[styles.batchColHead, styles.batchNewCol, { textAlign: 'center' }]}>
                            {item.isLocked ? 'ĐÃ CHỐT' : 'SỐ MỚI'}
                          </Text>
                          <Text style={[styles.batchColHead, styles.batchResultCol, { textAlign: 'right' }]}>TIÊU THỤ</Text>
                        </View>

                        {/* Electric Compact Row */}
                        <View style={styles.batchMeterCompactRow}>
                          <View style={styles.batchTypeCol}>
                            <Text style={styles.batchTypeTitle}>Điện</Text>
                            <Text style={styles.batchTypeRate}>{(item.electricRate / 1000).toFixed(1).replace(/\.0$/, '')}k/kWh</Text>
                          </View>

                          <View style={[styles.batchOldMeterBox, styles.batchOldCol]}>
                            <Text style={styles.batchOldMeterText}>{item.oldElectric}</Text>
                          </View>

                          <View style={styles.batchArrowCol}>
                            <Text style={styles.batchArrowText}>→</Text>
                          </View>

                          <TextInput
                            style={[
                              styles.batchNewMeterInput,
                              styles.batchNewCol,
                              item.isLocked && styles.batchInputLocked,
                              hasInvalidE && styles.batchInputError,
                            ]}
                            value={item.newElectric}
                            onChangeText={(val) => handleBatchRoomChange(idx, 'newElectric', val)}
                            keyboardType="numeric"
                            placeholderTextColor="#94a3b8"
                            editable={!item.isLocked}
                          />

                          <View style={styles.batchResultCol}>
                            <Text style={[styles.batchResultValue, hasValidE && { color: '#0f172a' }]} numberOfLines={1}>
                              {hasValidE ? `${eUsage} kWh` : '—'}
                            </Text>
                            {hasValidE && (
                              <Text style={styles.batchResultAmount} numberOfLines={1}>{formatVND(eAmount)}</Text>
                            )}
                          </View>
                        </View>
                        {hasInvalidE && (
                          <Text style={styles.batchErrorHint}>
                            Số điện mới phải ≥ {item.oldElectric}
                          </Text>
                        )}

                        {/* Water Compact Row (chỉ hiển thị khi tính theo đồng hồ m³; tính theo người sẽ tự cộng giống Internet & Rác) */}
                        {!isWaterPerPerson && (
                          <>
                            <View style={[styles.batchMeterCompactRow, styles.batchMeterRowDivider]}>
                              <View style={styles.batchTypeCol}>
                                <Text style={styles.batchTypeTitle}>Nước</Text>
                                <Text style={styles.batchTypeRate}>
                                  {(item.waterRate / 1000).toFixed(1).replace(/\.0$/, '')}k/m³
                                </Text>
                              </View>

                              <View style={[styles.batchOldMeterBox, styles.batchOldCol]}>
                                <Text style={styles.batchOldMeterText}>{item.oldWater}</Text>
                              </View>

                              <View style={styles.batchArrowCol}>
                                <Text style={styles.batchArrowText}>→</Text>
                              </View>

                              <TextInput
                                style={[
                                  styles.batchNewMeterInput,
                                  styles.batchNewCol,
                                  item.isLocked && styles.batchInputLocked,
                                  needsWaterInput && styles.batchInputWarn,
                                  hasInvalidW && styles.batchInputError,
                                ]}
                                value={item.newWater}
                                onChangeText={(val) => handleBatchRoomChange(idx, 'newWater', val)}
                                keyboardType="numeric"
                                placeholder={item.isLocked ? '' : 'Nhập số'}
                                placeholderTextColor={needsWaterInput ? '#d97706' : '#94a3b8'}
                                editable={!item.isLocked}
                              />

                              <View style={styles.batchResultCol}>
                                <Text style={[styles.batchResultValue, hasValidW && { color: '#0f172a' }]} numberOfLines={1}>
                                  {hasValidW ? `${wUsage} m³` : '—'}
                                </Text>
                                {hasValidW && (
                                  <Text style={styles.batchResultAmount} numberOfLines={1}>{formatVND(wAmount)}</Text>
                                )}
                              </View>
                            </View>
                            {hasInvalidW ? (
                              <Text style={styles.batchErrorHint}>
                                Số nước mới phải ≥ {item.oldWater}
                              </Text>
                            ) : needsWaterInput ? (
                              <Text style={styles.batchWarnHint}>
                                Đã có số điện • Vui lòng nhập chỉ số nước mới
                              </Text>
                            ) : null}
                          </>
                        )}
                      </View>
                    )
                  })
                )}
              </ScrollView>

              {/* Footer Actions */}
              {(() => {
                const pendingValidCount = batchRooms.filter(
                  (r) =>
                    !r.isLocked &&
                    r.newElectric.trim() !== '' &&
                    !isNaN(Number(r.newElectric)) &&
                    Number(r.newElectric) >= r.oldElectric &&
                    (isWaterPerPerson ||
                      (r.newWater.trim() !== '' && !isNaN(Number(r.newWater)) && Number(r.newWater) >= r.oldWater))
                ).length
                const missingWaterCount = isWaterPerPerson
                  ? 0
                  : batchRooms.filter(
                      (r) =>
                        !r.isLocked &&
                        r.newElectric.trim() !== '' &&
                        !isNaN(Number(r.newElectric)) &&
                        Number(r.newElectric) >= r.oldElectric &&
                        r.newWater.trim() === ''
                    ).length
                const canPressSubmit = !isSavingBatch && (pendingValidCount > 0 || missingWaterCount > 0)
                return (
                  <View style={styles.batchModalFooter}>
                    <TouchableOpacity
                      style={styles.batchCancelBtn}
                      onPress={() => setIsBatchModalOpen(false)}
                      disabled={isSavingBatch}
                      activeOpacity={0.8}
                    >
                      <Text style={styles.batchCancelBtnText}>Đóng</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[
                        styles.batchSubmitBtn,
                        !canPressSubmit && { opacity: 0.5 },
                        missingWaterCount > 0 && styles.batchSubmitBtnWarn,
                      ]}
                      onPress={handleSaveBatchMeters}
                      disabled={!canPressSubmit}
                      activeOpacity={0.8}
                    >
                      {isSavingBatch ? (
                        <ActivityIndicator size="small" color="#ffffff" />
                      ) : (
                        <Text style={styles.batchSubmitBtnText}>
                          {missingWaterCount > 0
                            ? `Còn thiếu số nước (${missingWaterCount} phòng)`
                            : `Lưu & Lập hóa đơn (${pendingValidCount} phòng)`}
                        </Text>
                      )}
                    </TouchableOpacity>
                  </View>
                )
              })()}
            </View>
          </KeyboardAvoidingView>
          <InAppToast message={toastMessage} />
        </SafeAreaView>
      </Modal>

      {/* ============================================================== */}
      {/* POPUP MODAL: Xác nhận xóa hóa đơn (Đồng bộ giao diện) */}
      {/* ============================================================== */}
      <Modal
        visible={isDeleteModalOpen}
        animationType="none"
        transparent
        statusBarTranslucent
        onRequestClose={() => setIsDeleteModalOpen(false)}
      >
        <SafeAreaView style={styles.dialogOverlay}>
          <View style={styles.dialogCard}>
            <View style={styles.dialogHeader}>
              <Text style={styles.dialogTitle}>Xóa hóa đơn</Text>
              <TouchableOpacity onPress={() => setIsDeleteModalOpen(false)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <Text style={styles.dialogCloseText}>✕</Text>
              </TouchableOpacity>
            </View>

            {deletingBill && (
              <View style={styles.dialogBody}>
                <Text style={styles.dialogConfirmDeleteDesc}>
                  Bạn có chắc chắn muốn xóa hóa đơn phòng{' '}
                  <Text style={{ fontWeight: '800', color: '#0f172a' }}>{deletingBill.roomNumber}</Text> (Khách: {deletingBill.tenantName}) số tiền{' '}
                  <Text style={{ fontWeight: '800', color: '#dc2626' }}>{formatVND(deletingBill.totalAmount)}</Text>?
                </Text>
                <Text style={{ fontSize: 11.5, color: '#94a3b8', marginTop: 8 }}>
                  Hành động này sẽ xóa vĩnh viễn phiếu thu khỏi hệ thống.
                </Text>
              </View>
            )}

            <View style={styles.dialogFooter}>
              <TouchableOpacity
                style={styles.dialogCancelBtn}
                onPress={() => setIsDeleteModalOpen(false)}
                activeOpacity={0.8}
              >
                <Text style={styles.dialogCancelText}>Hủy</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.dialogDeleteBtn}
                onPress={handleExecuteDelete}
                activeOpacity={0.8}
              >
                <Text style={styles.dialogDeleteText}>Xác nhận xóa</Text>
              </TouchableOpacity>
            </View>
          </View>
        </SafeAreaView>
      </Modal>

      {/* ============================================================== */}
      {/* MODAL: Xuất phiếu thu hình ảnh kèm VietQR                      */}
      {/* ============================================================== */}
      <BillReceiptImageModal
        visible={Boolean(receiptBill)}
        bill={receiptBill}
        houseName={houseName}
        houseAddress={houseAddress}
        waterUnit={utilitySettings.waterUnit}
        onClose={() => setReceiptBill(null)}
        onShareTextFallback={handleShareBillText}
        onShowToast={showToast}
      />

      {/* ============================================================== */}
      {/* MODAL: Gửi bill tổng qua Zalo tới khách đứng tên hợp đồng     */}
      {/* ============================================================== */}
      <BatchSendBillsModal
        visible={isBatchSendModalOpen}
        bills={periodBills}
        tenants={tenants}
        periodLabel={
          selectedMonth === 'all'
            ? `Cả năm ${selectedYear}`
            : `Tháng ${selectedMonth}/${selectedYear}`
        }
        waterUnit={utilitySettings.waterUnit}
        onClose={() => setIsBatchSendModalOpen(false)}
        onOpenReceiptImage={(bill) => {
          setIsBatchSendModalOpen(false)
          setTimeout(() => setReceiptBill(bill), 80)
        }}
        onShowToast={showToast}
      />

      <BatchMeterScanModal
        visible={isAiMeterScanOpen}
        rooms={batchRooms
          .filter((r) => !r.isLocked)
          .map((r) => ({
            id: r.roomId,
            roomNumber: r.roomNumber,
            oldElectric: r.oldElectric,
          }))}
        onClose={() => {
          setIsAiMeterScanOpen(false)
          if (reopenBatchAfterScan) {
            setReopenBatchAfterScan(false)
            setTimeout(() => setIsBatchModalOpen(true), 80)
          }
        }}
        onApplyReadings={(entries) => {
          const mapById = new Map(entries.map((e) => [String(e.roomId), e.newElectric]))
          const missingWaterAfterScan = isWaterPerPerson
            ? 0
            : batchRooms.filter(
                (item) => !item.isLocked && mapById.has(String(item.roomId)) && item.newWater.trim() === ''
              ).length
          setBatchRooms((prev) =>
            prev.map((item) => {
              if (item.isLocked) return item
              const nextVal = mapById.get(String(item.roomId))
              return nextVal !== undefined ? { ...item, newElectric: nextVal } : item
            })
          )
          if (missingWaterAfterScan > 0) {
            showToast(
              `Đã điền số điện cho ${entries.length} phòng — vui lòng nhập thêm số nước mới cho ${missingWaterAfterScan} phòng!`
            )
          } else {
            showToast(`Đã tự điền số điện cho ${entries.length} phòng từ ảnh công tơ!`)
          }
        }}
      />

      {/* ============================================================== */}
      {/* TOAST THÔNG BÁO ĐỒNG BỘ GIAO DIỆN */}
      {/* ============================================================== */}
      <InAppToast message={toastMessage} />
    </View>
  )
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#0f172a',
  },
  header: {
    backgroundColor: '#0f172a',
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 14,
    height: 68,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: '#1e293b',
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  settingsBtn: {
    height: 34,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: '#1e293b',
    borderWidth: 1,
    borderColor: '#334155',
    justifyContent: 'center',
    alignItems: 'center',
  },
  settingsBtnText: {
    color: '#cbd5e1',
    fontSize: 12,
    fontWeight: '600',
  },
  rateBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#2563eb',
    backgroundColor: '#eff6ff',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  utilityNoticeBox: {
    flexDirection: 'row',
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
    borderRadius: 10,
    padding: 12,
    marginBottom: 14,
    gap: 8,
    alignItems: 'flex-start',
  },
  utilityNoticeIcon: {
    fontSize: 16,
    marginTop: 2,
  },
  utilityNoticeText: {
    flex: 1,
    fontSize: 12,
    color: '#1e40af',
    lineHeight: 18,
  },
  headerTextGroup: {
    flex: 1,
    paddingRight: 12,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#f8fafc',
    letterSpacing: -0.3,
  },
  headerSubtitle: {
    fontSize: 12,
    color: '#94a3b8',
    marginTop: 2,
  },
  headerRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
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
    paddingBottom: 40,
  },
  statsBanner: {
    flexDirection: 'row',
    backgroundColor: '#ffffff',
    marginHorizontal: 16,
    marginTop: 6,
    marginBottom: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    overflow: 'hidden',
  },
  statCol: {
    flex: 1,
    paddingVertical: 7,
    paddingHorizontal: 10,
    alignItems: 'center',
  },
  statColLabel: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#64748b',
    marginBottom: 1,
  },
  statColValue: {
    fontSize: 15,
    fontWeight: '800',
  },
  monthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    marginTop: 2,
    marginBottom: 4,
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
    marginRight: 8,
  },
  monthChip: {
    paddingHorizontal: 10,
    paddingVertical: 4.5,
    borderRadius: 7,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  monthChipActive: {
    backgroundColor: '#2563eb',
    borderColor: '#2563eb',
  },
  monthChipText: {
    fontSize: 11.5,
    color: '#475569',
    fontWeight: '600',
  },
  monthChipTextActive: {
    color: '#ffffff',
    fontWeight: '700',
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    marginHorizontal: 16,
    marginTop: 2,
    marginBottom: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  searchIcon: {
    fontSize: 15,
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 12.5,
    color: '#0f172a',
    padding: 0,
  },
  clearSearchText: {
    fontSize: 13,
    color: '#94a3b8',
    paddingHorizontal: 4,
  },
  statusFilterBar: {
    flexDirection: 'row',
    marginHorizontal: 16,
    backgroundColor: '#f1f5f9',
    borderRadius: 9,
    padding: 2,
    marginBottom: 6,
  },
  filterTab: {
    flex: 1,
    paddingVertical: 5.5,
    alignItems: 'center',
    borderRadius: 7,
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
    fontSize: 11.5,
    fontWeight: '600',
    color: '#64748b',
  },
  filterTabTextActive: {
    color: '#0f172a',
    fontWeight: '700',
  },
  listContainer: {
    paddingHorizontal: 16,
    gap: 6,
  },
  billCard: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 2,
  },
  billCardHeaderTouchable: {
    paddingVertical: 2,
  },
  billCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  roomTagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    marginRight: 8,
  },
  billRoomNumber: {
    fontSize: 17,
    fontWeight: '800',
    color: '#0f172a',
  },
  billStatusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  badgePaid: {
    backgroundColor: '#dcfce7',
  },
  badgeUnpaid: {
    backgroundColor: '#fee2e2',
  },
  billStatusText: {
    fontSize: 10,
    fontWeight: '800',
  },
  textPaid: {
    color: '#15803d',
  },
  textUnpaid: {
    color: '#b91c1c',
  },
  headerRightPriceGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  chevronIconText: {
    fontSize: 10,
    color: '#94a3b8',
    fontWeight: '700',
  },
  billTenantRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 2,
  },
  billTenantName: {
    fontSize: 12,
    color: '#64748b',
    flex: 1,
    marginRight: 8,
  },
  expandHintText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#2563eb',
  },
  totalPriceHighlight: {
    fontSize: 17,
    fontWeight: '800',
    color: '#2563eb',
    textAlign: 'right',
    flexShrink: 0,
  },
  expandedContent: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  breakdownBox: {
    backgroundColor: '#f8fafc',
    padding: 8,
    borderRadius: 8,
    gap: 4,
    marginBottom: 8,
  },
  breakdownRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  itemLabel: {
    fontSize: 12,
    color: '#475569',
    flex: 1,
    marginRight: 8,
  },
  itemVal: {
    fontSize: 12,
    fontWeight: '600',
    color: '#1e293b',
    textAlign: 'right',
    flexShrink: 0,
  },
  dueDateRow: {
    marginTop: 6,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
  },
  dueDateLabel: {
    fontSize: 11,
    color: '#64748b',
    fontStyle: 'italic',
  },
  cardActions: {
    flexDirection: 'row',
    gap: 6,
  },
  actionCollectBtn: {
    flex: 1.8,
    backgroundColor: '#059669',
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionCollectBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  actionShareBtn: {
    flex: 1.4,
    backgroundColor: '#2563eb',
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionShareBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  actionEditBtn: {
    flex: 1,
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionEditBtnText: {
    color: '#334155',
    fontSize: 12,
    fontWeight: '700',
  },
  actionDeleteBtn: {
    paddingHorizontal: 12,
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fecaca',
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionDeleteBtnText: {
    color: '#dc2626',
    fontSize: 12,
    fontWeight: '700',
  },
  emptyBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
    paddingHorizontal: 20,
  },
  emptyIcon: {
    fontSize: 48,
    marginBottom: 12,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0f172a',
  },
  emptyDesc: {
    fontSize: 13,
    color: '#64748b',
    textAlign: 'center',
    marginTop: 4,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.7)',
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
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0f172a',
  },
  modalCloseText: {
    fontSize: 18,
    color: '#94a3b8',
    fontWeight: '700',
  },
  modalScroll: {
    paddingHorizontal: 20,
    paddingVertical: 14,
  },
  fieldLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#334155',
    marginBottom: 4,
    marginTop: 3,
  },
  fieldSubLabel: {
    fontSize: 10.5,
    color: '#64748b',
    marginBottom: 2,
  },
  formInput: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 13,
    color: '#0f172a',
    marginBottom: 6,
  },
  formRow: {
    flexDirection: 'row',
  },
  subCard: {
    backgroundColor: '#f1f5f9',
    padding: 9,
    borderRadius: 10,
    marginBottom: 6,
  },
  subCardTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#1e293b',
    marginBottom: 2,
  },
  calcPreviewText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#2563eb',
    textAlign: 'right',
  },
  modalChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 7,
    backgroundColor: '#f1f5f9',
    marginRight: 6,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  modalChipActive: {
    backgroundColor: '#eff6ff',
    borderColor: '#2563eb',
  },
  modalChipText: {
    fontSize: 12,
    color: '#64748b',
    fontWeight: '600',
  },
  modalChipTextActive: {
    color: '#2563eb',
    fontWeight: '700',
  },
  statusToggleBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 6,
    backgroundColor: '#e2e8f0',
    alignItems: 'center',
  },
  statusToggleBtnActiveUnpaid: {
    backgroundColor: '#fee2e2',
  },
  statusToggleBtnActivePaid: {
    backgroundColor: '#dcfce7',
  },
  statusToggleText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748b',
  },
  statusToggleTextActive: {
    fontWeight: '800',
    color: '#0f172a',
  },
  totalPreviewBox: {
    backgroundColor: '#eff6ff',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#bfdbfe',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 4,
  },
  totalPreviewLabel: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#1e40af',
  },
  totalPreviewValue: {
    fontSize: 18,
    fontWeight: '900',
    color: '#1d4ed8',
  },
  modalFooter: {
    flexDirection: 'row',
    paddingHorizontal: 20,
    paddingTop: 12,
    gap: 12,
  },
  modalCancelBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
  },
  modalCancelText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#64748b',
  },
  modalSubmitBtn: {
    flex: 2,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: '#0f172a',
    alignItems: 'center',
  },
  modalSubmitText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#ffffff',
  },
  bannerActionsRow: {
    flexDirection: 'row',
    marginHorizontal: 16,
    marginTop: 2,
    marginBottom: 4,
    gap: 8,
  },
  batchBannerBtn: {
    flex: 1,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    paddingVertical: 6.5,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  batchBannerBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#334155',
  },
  exportReportBannerBtn: {
    flex: 1,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    paddingVertical: 6.5,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  exportReportBannerText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#334155',
  },
  actionReceiptBtn: {
    flex: 1.2,
    backgroundColor: '#f1f5f9',
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  actionReceiptBtnText: {
    color: '#334155',
    fontSize: 12,
    fontWeight: '700',
  },
  modalSubtitleRoommate: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 2,
  },
  reportSummaryBox: {
    backgroundColor: '#f8fafc',
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginBottom: 14,
    gap: 6,
  },
  reportSummaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  reportSummaryLabel: {
    fontSize: 12,
    color: '#475569',
  },
  reportSummaryVal: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0f172a',
  },
  reportItemRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginBottom: 8,
  },
  reportItemTitle: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#0f172a',
  },
  reportItemSub: {
    fontSize: 10.5,
    color: '#64748b',
    marginTop: 2,
  },
  reportItemPrice: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#2563eb',
  },
  reportItemStatus: {
    fontSize: 10.5,
    fontWeight: '700',
    marginTop: 2,
  },
  excelIconTag: {
    backgroundColor: '#107c41',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  excelIconTagText: {
    color: '#ffffff',
    fontSize: 10,
    fontWeight: '800',
  },
  excelMetricBar: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: '#f8fafc',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  excelMetricItem: {
    flex: 1,
    padding: 8,
    borderRadius: 8,
    borderWidth: 1,
  },
  excelMetricLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: '#64748b',
  },
  excelMetricVal: {
    fontSize: 12,
    fontWeight: '800',
    marginTop: 2,
  },
  excelSheetVerticalScroll: {
    maxHeight: 420,
  },
  excelTable: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: '#ffffff',
  },
  excelHeaderRow: {
    flexDirection: 'row',
    backgroundColor: '#107c41',
  },
  excelHeaderCell: {
    color: '#ffffff',
    fontWeight: '700',
    fontSize: 11,
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderRightWidth: 1,
    borderRightColor: '#168a4a',
  },
  excelDataRow: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  excelCell: {
    fontSize: 11,
    color: '#334155',
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderRightWidth: 1,
    borderRightColor: '#e2e8f0',
  },
  excelStatusBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  excelStatusPaid: {
    backgroundColor: '#dcfce7',
  },
  excelStatusUnpaid: {
    backgroundColor: '#fee2e2',
  },
  excelStatusText: {
    fontSize: 9.5,
    fontWeight: '800',
  },
  excelFooterRow: {
    flexDirection: 'row',
    backgroundColor: '#f1f5f9',
    borderTopWidth: 2,
    borderTopColor: '#cbd5e1',
  },
  excelFooterCell: {
    fontSize: 11,
    color: '#0f172a',
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderRightWidth: 1,
    borderRightColor: '#cbd5e1',
  },
  excelShareSummaryBtn: {
    flex: 1,
    backgroundColor: '#0f172a',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  excelShareSummaryBtnText: {
    color: '#ffffff',
    fontSize: 12.5,
    fontWeight: '700',
  },
  excelExportBtn: {
    flex: 1.4,
    backgroundColor: '#107c41',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  excelExportBtnText: {
    color: '#ffffff',
    fontSize: 12.5,
    fontWeight: '700',
  },
  actionQrBtn: {
    backgroundColor: '#0f172a',
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionQrBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  vietqrBadge: {
    backgroundColor: '#dc2626',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  vietqrBadgeText: {
    color: '#ffffff',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  qrModalBody: {
    paddingHorizontal: 20,
    paddingVertical: 12,
    alignItems: 'center',
  },
  qrAmountBanner: {
    width: '100%',
    backgroundColor: '#f0fdf4',
    borderWidth: 1,
    borderColor: '#bbf7d0',
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
    alignItems: 'center',
    marginBottom: 12,
  },
  qrAmountLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#166534',
    letterSpacing: 0.5,
  },
  qrAmountVal: {
    fontSize: 20,
    fontWeight: '800',
    color: '#15803d',
    marginTop: 2,
  },
  qrImageBox: {
    width: 220,
    height: 220,
    backgroundColor: '#ffffff',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 3,
    padding: 8,
  },
  qrImage: {
    width: '100%',
    height: '100%',
  },
  qrLoadingBox: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  qrInfoCard: {
    width: '100%',
    backgroundColor: '#f8fafc',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    padding: 12,
    gap: 6,
    marginBottom: 10,
  },
  qrInfoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  qrInfoLabel: {
    fontSize: 11.5,
    color: '#64748b',
  },
  qrInfoValBold: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0f172a',
  },
  qrCodePill: {
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  qrCodePillText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#1d4ed8',
  },
  qrGuideNotice: {
    width: '100%',
    backgroundColor: '#eff6ff',
    borderRadius: 8,
    padding: 10,
    borderWidth: 1,
    borderColor: '#bfdbfe',
  },
  qrGuideNoticeText: {
    fontSize: 11,
    color: '#1e40af',
    lineHeight: 16,
  },
  qrShareBtn: {
    flex: 1,
    backgroundColor: '#0f172a',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qrShareBtnText: {
    color: '#ffffff',
    fontSize: 12.5,
    fontWeight: '700',
  },
  qrSimulateBtn: {
    flex: 1.2,
    backgroundColor: '#059669',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qrSimulateBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  dialogOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  dialogCard: {
    width: '100%',
    backgroundColor: '#ffffff',
    borderRadius: 20,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.15,
    shadowRadius: 16,
    elevation: 8,
  },
  dialogHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  dialogTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0f172a',
  },
  dialogCloseText: {
    fontSize: 18,
    color: '#94a3b8',
    fontWeight: '700',
  },
  dialogBody: {
    paddingHorizontal: 20,
    paddingVertical: 14,
  },
  dialogTargetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  dialogRoomText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#0f172a',
  },
  dialogTenantText: {
    fontSize: 12.5,
    color: '#64748b',
    fontWeight: '600',
  },
  dialogAmountBox: {
    backgroundColor: '#f8fafc',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    paddingVertical: 12,
    alignItems: 'center',
    marginBottom: 14,
  },
  dialogAmountLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: '#64748b',
    letterSpacing: 0.5,
  },
  dialogAmountValue: {
    fontSize: 22,
    fontWeight: '800',
    color: '#2563eb',
    marginTop: 2,
  },
  dialogMethodLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
    marginBottom: 8,
  },
  dialogMethodGroup: {
    gap: 8,
  },
  dialogMethodItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#ffffff',
    borderWidth: 1.5,
    borderColor: '#e2e8f0',
  },
  dialogMethodItemActive: {
    borderColor: '#2563eb',
    backgroundColor: '#eff6ff',
  },
  dialogMethodRadio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: '#cbd5e1',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  dialogMethodRadioActive: {
    borderColor: '#2563eb',
  },
  dialogMethodRadioDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#2563eb',
  },
  dialogMethodTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1e293b',
  },
  dialogMethodTitleActive: {
    color: '#1d4ed8',
  },
  dialogMethodSub: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 1,
  },
  dialogConfirmDeleteDesc: {
    fontSize: 13.5,
    color: '#334155',
    lineHeight: 20,
  },
  dialogFooter: {
    flexDirection: 'row',
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 16,
    gap: 10,
  },
  dialogCancelBtn: {
    flex: 1,
    backgroundColor: '#f1f5f9',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dialogCancelText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#64748b',
  },
  dialogConfirmBtn: {
    flex: 1.5,
    backgroundColor: '#0f172a',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dialogConfirmText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#ffffff',
  },
  dialogDeleteBtn: {
    flex: 1.5,
    backgroundColor: '#dc2626',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dialogDeleteText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#ffffff',
  },
  editBillInfoBanner: {
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 8,
  },
  editBillInfoText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#0f172a',
  },
  batchModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.75)',
    justifyContent: 'flex-end',
  },
  batchModalContainer: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  batchModalCard: {
    backgroundColor: '#f8fafc',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    height: '92%',
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
  },
  batchModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 12,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  batchModalTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#0f172a',
    letterSpacing: -0.3,
  },
  batchModalSubtitle: {
    fontSize: 12,
    color: '#64748b',
    marginTop: 2,
  },
  batchCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  batchCloseBtnText: {
    fontSize: 14,
    color: '#64748b',
    fontWeight: '700',
  },
  batchMonthSelector: {
    backgroundColor: '#ffffff',
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  batchMonthList: {
    gap: 6,
  },
  batchMonthChip: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: '#f1f5f9',
  },
  batchMonthChipActive: {
    backgroundColor: '#0f172a',
  },
  batchMonthChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
  },
  batchMonthChipTextActive: {
    color: '#ffffff',
    fontWeight: '700',
  },
  batchSummaryBar: {
    flexDirection: 'row',
    backgroundColor: '#ffffff',
    marginHorizontal: 14,
    marginTop: 10,
    marginBottom: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    paddingVertical: 10,
  },
  batchSummaryItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  batchSummaryItemBorder: {
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: '#e2e8f0',
  },
  batchSummaryLabel: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#64748b',
    marginBottom: 2,
    textAlign: 'center',
  },
  batchSummaryVal: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0f172a',
  },
  batchListScroll: {
    flex: 1,
  },
  batchListScrollContent: {
    paddingHorizontal: 14,
    paddingTop: 8,
    paddingBottom: 24,
    gap: 8,
  },
  batchRoomCard: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 3,
    elevation: 1,
  },
  batchRoomCardLocked: {
    backgroundColor: '#f8fafc',
    borderColor: '#e2e8f0',
    opacity: 0.9,
  },
  batchEmptyBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
    paddingHorizontal: 20,
  },
  batchEmptyTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#475569',
    marginBottom: 4,
  },
  batchEmptySub: {
    fontSize: 12,
    color: '#94a3b8',
    textAlign: 'center',
    lineHeight: 18,
  },
  duplicateWarningBox: {
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fecaca',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 10,
  },
  duplicateWarningText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#b91c1c',
    lineHeight: 16,
  },
  formInputLocked: {
    backgroundColor: '#f1f5f9',
    color: '#64748b',
    borderColor: '#e2e8f0',
  },
  batchRoomHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
    paddingBottom: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  batchRoomInfo: {
    flex: 1,
    marginRight: 8,
  },
  batchRoomNumber: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0f172a',
  },
  batchTenantInline: {
    fontSize: 11.5,
    fontWeight: '500',
    color: '#64748b',
  },
  batchHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  batchBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
  },
  batchBadgePaid: {
    backgroundColor: '#ecfdf5',
  },
  batchBadgeExisting: {
    backgroundColor: '#eff6ff',
  },
  batchBadgeNew: {
    backgroundColor: '#f1f5f9',
  },
  batchBadgeText: {
    fontSize: 9,
    fontWeight: '700',
  },
  batchBadgeTextPaid: {
    color: '#059669',
  },
  batchBadgeTextExisting: {
    color: '#1d4ed8',
  },
  batchBadgeTextNew: {
    color: '#64748b',
  },
  batchCardEstValue: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#0f172a',
  },
  batchTableHead: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  batchColHead: {
    fontSize: 9,
    fontWeight: '700',
    color: '#94a3b8',
    letterSpacing: 0.3,
  },
  batchMeterCompactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 3,
  },
  batchMeterRowDivider: {
    marginTop: 4,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  batchTypeCol: {
    width: 56,
  },
  batchTypeTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#1e293b',
  },
  batchTypeRate: {
    fontSize: 9.5,
    color: '#64748b',
    fontWeight: '500',
  },
  batchOldCol: {
    width: 58,
  },
  batchArrowCol: {
    width: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  batchArrowText: {
    fontSize: 12,
    color: '#94a3b8',
    fontWeight: '700',
  },
  batchNewCol: {
    width: 78,
  },
  batchResultCol: {
    flex: 1,
    paddingLeft: 8,
    alignItems: 'flex-end',
  },
  batchOldMeterBox: {
    height: 30,
    backgroundColor: '#f1f5f9',
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  batchOldMeterText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
  },
  batchNewMeterInput: {
    height: 30,
    backgroundColor: '#ffffff',
    borderRadius: 7,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    paddingHorizontal: 6,
    paddingVertical: 0,
    fontSize: 12.5,
    fontWeight: '700',
    color: '#0f172a',
    textAlign: 'center',
  },
  batchInputLocked: {
    backgroundColor: '#f1f5f9',
    borderColor: '#e2e8f0',
    color: '#64748b',
  },
  batchInputError: {
    borderColor: '#ef4444',
    backgroundColor: '#fef2f2',
  },
  batchInputWarn: {
    borderColor: '#f59e0b',
    backgroundColor: '#fffbeb',
  },
  batchResultValue: {
    fontSize: 12,
    fontWeight: '700',
    color: '#94a3b8',
  },
  batchResultAmount: {
    fontSize: 10,
    color: '#059669',
    fontWeight: '700',
  },
  batchErrorHint: {
    fontSize: 10,
    color: '#dc2626',
    marginTop: 2,
    marginLeft: 56,
  },
  batchWarnHint: {
    fontSize: 10.5,
    color: '#b45309',
    fontWeight: '600',
    marginTop: 4,
    marginLeft: 56,
  },
  batchModalFooter: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: Platform.OS === 'ios' ? 24 : 14,
    backgroundColor: '#ffffff',
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
    gap: 10,
  },
  batchCancelBtn: {
    flex: 1,
    backgroundColor: '#f1f5f9',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  batchCancelBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#64748b',
  },
  batchSubmitBtn: {
    flex: 2,
    backgroundColor: '#0f172a',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  batchSubmitBtnWarn: {
    backgroundColor: '#b45309',
  },
  batchSubmitBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#ffffff',
  },
})
