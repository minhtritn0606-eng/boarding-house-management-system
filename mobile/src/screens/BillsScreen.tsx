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
  Alert,
  Share,
  Platform,
  RefreshControl,
  Image,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useBills } from '../context/BillContext'
import { useTenants } from '../context/TenantContext'
import { useRooms } from '../context/RoomContext'
import { useAuth } from '../context/AuthContext'
import { mobilePaymentApi } from '../services/api'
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
    updateUtilitySettings,
    addBill,
    updateBill,
    deleteBill,
    markAsPaid,
    getLastBillForRoom,
    totalUnpaidAmount,
    totalPaidAmount,
    refreshBills,
  } = useBills()
  const { tenants } = useTenants()
  const { rooms, branches, getRoomsByOwner } = useRooms()

  const houseName = branches?.[0]?.name || rooms?.[0]?.houseName || 'Dãy trọ chính'
  const houseAddress = branches?.[0]?.address || 'TP. Đà Nẵng'

  // Báo cáo Thu - Chi Bảng tính Excel
  const [isReportModalOpen, setIsReportModalOpen] = useState(false)

  const [isRefreshing, setIsRefreshing] = useState(false)

  const handleRefresh = async () => {
    setIsRefreshing(true)
    try {
      if (refreshBills) await refreshBills()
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
  const [isSimulatingPayment, setIsSimulatingPayment] = useState(false)

  // Collect Payment Modal State (Đồng bộ giao diện)
  const [isCollectModalOpen, setIsCollectModalOpen] = useState(false)
  const [collectingBill, setCollectingBill] = useState<BillItem | null>(null)
  const [collectPaymentMethod, setCollectPaymentMethod] = useState<'cash' | 'banking'>('cash')

  // Delete Confirmation Modal State (Đồng bộ giao diện)
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false)
  const [deletingBill, setDeletingBill] = useState<BillItem | null>(null)

  // In-app Toast message đồng bộ
  const [toastMessage, setToastMessage] = useState<string | null>(null)

  const showToast = (msg: string) => {
    setToastMessage(msg)
    setTimeout(() => {
      setToastMessage(null)
    }, 2600)
  }

  // Form State
  const [formRoomNumber, setFormRoomNumber] = useState('P.101')
  const [formTenantName, setFormTenantName] = useState('')
  const [formTenantPhone, setFormTenantPhone] = useState('')
  const [formMonth, setFormMonth] = useState(currentMonth)
  const [formYear, setFormYear] = useState(currentYear)
  const [formRoomFee, setFormRoomFee] = useState('2500000')
  const [formOldElectric, setFormOldElectric] = useState('1400')
  const [formNewElectric, setFormNewElectric] = useState('1470')
  const [formElectricRate, setFormElectricRate] = useState(String(utilitySettings.electricRate))
  const [formOldWater, setFormOldWater] = useState('100')
  const [formNewWater, setFormNewWater] = useState('106')
  const [formWaterRate, setFormWaterRate] = useState(String(utilitySettings.waterRate))
  const [formInternetFee, setFormInternetFee] = useState(String(utilitySettings.internetFee))
  const [formTrashFee, setFormTrashFee] = useState(String(utilitySettings.trashFee))
  const [formOtherFee, setFormOtherFee] = useState('0')
  const [formOtherFeeNote, setFormOtherFeeNote] = useState('')
  const [formDueDate, setFormDueDate] = useState('2026-08-25')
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

        const lastBill = getLastBillForRoom(rNum)
        if (lastBill) {
          setFormOldElectric(String(lastBill.newElectricMeter))
          setFormNewElectric(String(lastBill.newElectricMeter + 55))
          setFormOldWater(String(lastBill.newWaterMeter))
          setFormNewWater(String(lastBill.newWaterMeter + 5))
        } else {
          setFormOldElectric('1200')
          setFormNewElectric('1265')
          setFormOldWater('80')
          setFormNewWater('86')
        }

        const roomObj = myRooms.find((r) => r.roomNumber.toLowerCase() === rNum.toLowerCase())
        setFormElectricRate(String(roomObj?.electricRate != null ? roomObj.electricRate : utilitySettings.electricRate))
        setFormWaterRate(String(roomObj?.waterRate != null ? roomObj.waterRate : utilitySettings.waterRate))
        setFormInternetFee(String(roomObj?.internetFee != null ? roomObj.internetFee : utilitySettings.internetFee))
        setFormTrashFee(String(roomObj?.trashFee != null ? roomObj.trashFee : utilitySettings.trashFee))
        setFormOtherFee('0')
        setFormOtherFeeNote('')
        setFormDueDate('2026-08-25')
        setFormStatus('unpaid')
        setFormNote('')
        setIsModalOpen(true)
      } else if (initialAction.action === 'filterUnpaid') {
        setFilterStatus('unpaid')
      }
    }
  }, [initialAction])

  // Format currency
  const formatVND = (num: number) => {
    return num.toLocaleString('vi-VN') + ' đ'
  }

  // Filter bills
  const filteredBills = bills.filter((b) => {
    if (selectedMonth !== 'all' && b.month !== selectedMonth) {
      return false
    }
    if (b.year !== selectedYear) {
      return false
    }
    if (filterStatus !== 'all' && b.status !== filterStatus) {
      return false
    }
    if (searchQuery.trim() !== '') {
      const q = searchQuery.toLowerCase()
      const matchRoom = b.roomNumber.toLowerCase().includes(q)
      const matchName = b.tenantName.toLowerCase().includes(q)
      const matchPhone = b.tenantPhone.includes(q)
      if (!matchRoom && !matchName && !matchPhone) return false
    }
    return true
  })

  // Doanh thu tính chính xác theo tháng / năm được chọn
  const monthPaidAmount = useMemo(() => {
    return filteredBills
      .filter((b) => b.status === 'paid')
      .reduce((sum, b) => sum + b.totalAmount, 0)
  }, [filteredBills])

  const monthUnpaidAmount = useMemo(() => {
    return filteredBills
      .filter((b) => b.status === 'unpaid' || b.status === 'overdue')
      .reduce((sum, b) => sum + b.totalAmount, 0)
  }, [filteredBills])

  const monthTotalAmount = monthPaidAmount + monthUnpaidAmount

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
    const eRate = roomObj?.electricRate != null ? roomObj.electricRate : utilitySettings.electricRate
    const wRate = roomObj?.waterRate != null ? roomObj.waterRate : utilitySettings.waterRate
    const netFee = roomObj?.internetFee != null ? roomObj.internetFee : utilitySettings.internetFee
    const trFee = roomObj?.trashFee != null ? roomObj.trashFee : utilitySettings.trashFee

    setFormElectricRate(String(eRate))
    setFormWaterRate(String(wRate))
    setFormInternetFee(String(netFee))
    setFormTrashFee(String(trFee))

    const lastBill = getLastBillForRoom(roomNum)
    if (lastBill) {
      // Chỉ số cũ của kỳ mới kế thừa chính xác từ chỉ số mới của kỳ liền trước
      setFormOldElectric(String(lastBill.newElectricMeter))
      setFormNewElectric(String(lastBill.newElectricMeter + 50))
      setFormOldWater(String(lastBill.newWaterMeter))
      setFormNewWater(String(lastBill.newWaterMeter + 5))
    } else {
      setFormOldElectric('1200')
      setFormNewElectric('1265')
      setFormOldWater('80')
      setFormNewWater('86')
    }
  }

  // Open modal create
  const handleOpenAddModal = () => {
    setEditingBill(null)
    const initialRoom =
      myRooms[0]?.roomNumber ||
      tenants.find((t) => t.status === 'active')?.roomNumber ||
      'P.101'
    handleSelectRoomForForm(initialRoom)

    const targetM = typeof selectedMonth === 'number' ? selectedMonth : (new Date().getMonth() + 1)
    setFormMonth(targetM)
    setFormYear(selectedYear)
    setFormOtherFee('0')
    setFormOtherFeeNote('')
    setFormDueDate('2026-08-25')
    setFormStatus('unpaid')
    setFormNote('')
    setIsModalOpen(true)
  }

  // Open modal edit
  const handleOpenEditModal = (bill: BillItem) => {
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
  const handleSaveBill = () => {
    if (!formTenantName.trim()) {
      showToast('Vui lòng nhập họ tên người thanh toán/khách thuê!')
      return
    }

    const appliedElectricRate = Number(formElectricRate) || utilitySettings.electricRate
    const appliedWaterRate = Number(formWaterRate) || utilitySettings.waterRate

    const payload = {
      roomNumber: formRoomNumber,
      houseName: '',
      tenantName: formTenantName.trim(),
      tenantPhone: formTenantPhone.trim(),
      month: Number(formMonth),
      year: Number(formYear),
      roomFee: Number(formRoomFee) || 0,
      oldElectricMeter: Number(formOldElectric) || 0,
      newElectricMeter: Number(formNewElectric) || 0,
      electricRate: appliedElectricRate,
      oldWaterMeter: Number(formOldWater) || 0,
      newWaterMeter: Number(formNewWater) || 0,
      waterRate: appliedWaterRate,
      internetFee: Number(formInternetFee) || 0,
      trashFee: Number(formTrashFee) || 0,
      otherFee: Number(formOtherFee) || 0,
      otherFeeNote: formOtherFeeNote.trim() || undefined,
      dueDate: formDueDate,
      status: formStatus,
      note: formNote.trim() || undefined,
    }

    if (editingBill) {
      updateBill(editingBill.id, payload)
      showToast('Đã cập nhật hóa đơn thành công')
    } else {
      addBill(payload)
      showToast('Đã tạo hóa đơn mới thành công')
    }

    setIsModalOpen(false)
  }

  // Mở modal thu tiền đồng bộ
  const handleOpenCollectModal = (bill: BillItem) => {
    setCollectingBill(bill)
    setCollectPaymentMethod('cash')
    setIsCollectModalOpen(true)
  }

  // Thực hiện thu tiền
  const handleExecuteCollect = () => {
    if (!collectingBill) return
    markAsPaid(collectingBill.id, collectPaymentMethod)
    setIsCollectModalOpen(false)
    showToast(`Đã thu ${formatVND(collectingBill.totalAmount)} (${collectPaymentMethod === 'cash' ? 'Tiền mặt' : 'Chuyển khoản'}) - ${collectingBill.roomNumber}`)
  }

  // Mở Popup mã VietQR động
  const handleOpenQrModal = async (bill: BillItem) => {
    setQrModalBill(bill)
    setIsQrModalOpen(true)
    setIsLoadingQr(true)

    const roomClean = bill.roomNumber.replace(/[^\d]/g, '') || '101'
    const fallbackCode = `HD${roomClean}T${bill.month}`
    const fallbackUrl = `https://img.vietqr.io/image/970422-0905888999-compact2.png?amount=${bill.totalAmount}&addInfo=${fallbackCode}&accountName=TRAN%20VAN%20NAM`

    try {
      const res = await mobilePaymentApi.getBillQr(bill.id)
      if (res && res.qrUrl) {
        setQrInfo({
          qrUrl: res.qrUrl,
          paymentCode: res.paymentCode,
          banking: res.banking,
        })
      } else {
        setQrInfo({
          qrUrl: fallbackUrl,
          paymentCode: fallbackCode,
          banking: {
            bankName: 'MB Bank',
            bankAccount: '0905888999',
            bankHolderName: 'TRAN VAN NAM',
          },
        })
      }
    } catch {
      setQrInfo({
        qrUrl: fallbackUrl,
        paymentCode: fallbackCode,
        banking: {
          bankName: 'MB Bank',
          bankAccount: '0905888999',
          bankHolderName: 'TRAN VAN NAM',
        },
      })
    } finally {
      setIsLoadingQr(false)
    }
  }

  // Giả lập webhook thanh toán tự động (Test Mode)
  const handleSimulateWebhook = async () => {
    if (!qrModalBill) return
    setIsSimulatingPayment(true)
    try {
      const res = await mobilePaymentApi.simulatePaymentWebhook({
        billId: qrModalBill.id,
        amount: qrModalBill.totalAmount,
        description: `TEST CHUYEN TIEN ${qrInfo?.paymentCode || `HD${qrModalBill.roomNumber.replace(/[^\d]/g, '')}T${qrModalBill.month}`}`,
      })

      if (res && res.error === 0) {
        setIsQrModalOpen(false)
        if (refreshBills) await refreshBills()
        showToast(`Webhook xác nhận: Đã gạch nợ ${formatVND(qrModalBill.totalAmount)} phòng ${qrModalBill.roomNumber}!`)
      } else {
        showToast(res?.message || 'Không thể giả lập thanh toán')
      }
    } catch (e: any) {
      showToast(e?.message || 'Không thể kết nối máy chủ webhook')
    } finally {
      setIsSimulatingPayment(false)
    }
  }

  // Share bill via SMS / Zalo kèm mã VietQR
  const handleShareBill = (bill: BillItem) => {
    const roomClean = bill.roomNumber.replace(/[^\d]/g, '') || '101'
    const paymentCode = `HD${roomClean}T${bill.month}`
    const qrUrl = `https://img.vietqr.io/image/970422-0905888999-compact2.png?amount=${bill.totalAmount}&addInfo=${paymentCode}&accountName=TRAN%20VAN%20NAM`

    const text = `[HÓA ĐƠN TIỀN TRỌ T${bill.month}/${bill.year}]
Phòng: ${bill.roomNumber}
Khách thuê: ${bill.tenantName}
- Tiền phòng: ${formatVND(bill.roomFee)}
- Điện (${bill.newElectricMeter} - ${bill.oldElectricMeter} = ${bill.electricUsage} kWh): ${formatVND(bill.electricAmount)}
- Nước (${bill.newWaterMeter} - ${bill.oldWaterMeter} = ${bill.waterUsage} m3): ${formatVND(bill.waterAmount)}
- Internet: ${formatVND(bill.internetFee)}
- Rác: ${formatVND(bill.trashFee)}
${bill.otherFee ? `- Phụ phí: ${formatVND(bill.otherFee)} (${bill.otherFeeNote})\n` : ''}👉 TỔNG CỘNG: ${formatVND(bill.totalAmount)}
Hạn đóng tiền: ${bill.dueDate}

📱 QUÉT MÃ VIETQR ĐỂ THANH TOÁN TỰ ĐỘNG:
${qrUrl}
(Mã quét tự điền số tiền ${formatVND(bill.totalAmount)} & nội dung: ${paymentCode})`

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

  // Live estimate total calculation for modal
  const appliedElectricRate = Number(formElectricRate) || utilitySettings.electricRate
  const appliedWaterRate = Number(formWaterRate) || utilitySettings.waterRate

  const calcElectricUsage = Math.max(0, (Number(formNewElectric) || 0) - (Number(formOldElectric) || 0))
  const calcElectricAmount = calcElectricUsage * appliedElectricRate
  const calcWaterUsage = Math.max(0, (Number(formNewWater) || 0) - (Number(formOldWater) || 0))
  const calcWaterAmount = calcWaterUsage * appliedWaterRate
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
          <Text style={styles.headerTitle}>Hóa đơn </Text>
          <Text style={styles.headerSubtitle} numberOfLines={1}>
            {selectedMonth === 'all' ? `Tất cả các tháng năm ${selectedYear}` : `Tháng ${selectedMonth}/${selectedYear}`} • {filteredBills.length} hóa đơn
          </Text>
        </View>

        <TouchableOpacity style={styles.addBtn} onPress={handleOpenAddModal} activeOpacity={0.8}>
          <Text style={styles.addBtnText}>+ Lập hóa đơn</Text>
        </TouchableOpacity>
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
              {selectedMonth === 'all' ? `CẦN THU (NĂM ${selectedYear})` : `CẦN THU THÁNG ${selectedMonth}`}
            </Text>
            <Text style={[styles.statColValue, { color: '#dc2626' }]} numberOfLines={1} adjustsFontSizeToFit>
              {formatVND(monthUnpaidAmount)}
            </Text>
          </View>
        </View>

        {/* Action Button: Xuất Báo Cáo Thu Chi & Sổ Sách Tháng */}
        <TouchableOpacity
          style={styles.exportReportBannerBtn}
          onPress={() => setIsReportModalOpen(true)}
          activeOpacity={0.8}
        >
          <Text style={styles.exportReportBannerText}>
            Báo cáo doanh thu {selectedMonth === 'all' ? `năm ${selectedYear}` : `tháng ${selectedMonth}/${selectedYear}`}
          </Text>
        </TouchableOpacity>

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

        {/* Status Filter */}
        <View style={styles.statusFilterRow}>
          {[
            { id: 'all', label: 'Tất cả hóa đơn' },
            { id: 'unpaid', label: 'Chưa thanh toán' },
            { id: 'paid', label: 'Đã thanh toán' },
          ].map((st) => (
            <TouchableOpacity
              key={st.id}
              style={[styles.statusFilterBtn, filterStatus === st.id && styles.statusFilterBtnActive]}
              onPress={() => setFilterStatus(st.id)}
            >
              <Text style={[styles.statusFilterBtnText, filterStatus === st.id && styles.statusFilterBtnTextActive]}>
                {st.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Bills List */}
        {filteredBills.length === 0 ? (
          <View style={styles.emptyBox}>
            <Text style={styles.emptyTitle}>Chưa có hóa đơn cho tháng {selectedMonth}/{selectedYear}</Text>
            <Text style={styles.emptyDesc}>Bấm "+ Lập hóa đơn" để tạo phiếu thu điện nước cho các phòng.</Text>
          </View>
        ) : (
          <View style={styles.listContainer}>
            {filteredBills.map((bill, idx) => {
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
                        <Text style={styles.chevronIconText}>{isExpanded ? '▲' : '▼'}</Text>
                      </View>
                    </View>

                    {/* Tenant Info & Expand Hint Sub-row */}
                    <View style={styles.billTenantRow}>
                      <Text style={styles.billTenantName} numberOfLines={1} ellipsizeMode="tail">
                        Khách: <Text style={{ fontWeight: '700', color: '#1e293b' }}>{bill.tenantName}</Text>
                        {bill.tenantPhone ? ` • ${bill.tenantPhone}` : ''}
                      </Text>
                      <Text style={styles.expandHintText}>
                        {isExpanded ? 'Thu gọn ▲' : 'Chi tiết ▼'}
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
                            Nước ({bill.oldWaterMeter} ➔ {bill.newWaterMeter} = {bill.waterUsage} m³):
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

                        <TouchableOpacity
                          style={styles.actionEditBtn}
                          onPress={() => handleOpenEditModal(bill)}
                          activeOpacity={0.8}
                        >
                          <Text style={styles.actionEditBtnText}>Sửa</Text>
                        </TouchableOpacity>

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
      </ScrollView>

      {/* Modal Add / Edit Bill */}
      <Modal visible={isModalOpen} animationType="slide" transparent onRequestClose={() => setIsModalOpen(false)}>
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
              {/* Select Month & Year */}
              <Text style={styles.fieldLabel}>Kỳ hóa đơn (Tháng / Năm) *</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }}>
                {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((m) => (
                  <TouchableOpacity
                    key={m}
                    style={[styles.modalChip, formMonth === m && styles.modalChipActive]}
                    onPress={() => setFormMonth(m)}
                  >
                    <Text style={[styles.modalChipText, formMonth === m && styles.modalChipTextActive]}>
                      Tháng {m}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
              <View style={{ flexDirection: 'row', gap: 8, marginBottom: 14 }}>
                {[2025, 2026, 2027].map((y) => (
                  <TouchableOpacity
                    key={y}
                    style={[
                      styles.modalChip,
                      { paddingHorizontal: 16 },
                      formYear === y && styles.modalChipActive,
                    ]}
                    onPress={() => setFormYear(y)}
                  >
                    <Text style={[styles.modalChipText, formYear === y && styles.modalChipTextActive]}>
                      Năm {y}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              {/* Select Room */}
              <Text style={styles.fieldLabel}>Chọn phòng lập hóa đơn</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
                {myRooms.map((r) => (
                  <TouchableOpacity
                    key={r.id}
                    style={[styles.modalChip, formRoomNumber === r.roomNumber && styles.modalChipActive]}
                    onPress={() => handleSelectRoomForForm(r.roomNumber)}
                  >
                    <Text
                      style={[
                        styles.modalChipText,
                        formRoomNumber === r.roomNumber && styles.modalChipTextActive,
                      ]}
                    >
                      {r.roomNumber}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              <View style={styles.formRow}>
                <View style={{ flex: 1, marginRight: 8 }}>
                  <Text style={styles.fieldLabel}>Tên khách thuê (*)</Text>
                  <TextInput
                    style={styles.formInput}
                    placeholder="VD: Nguyễn Văn A"
                    value={formTenantName}
                    onChangeText={setFormTenantName}
                  />
                </View>
                <View style={{ flex: 1, marginLeft: 8 }}>
                  <Text style={styles.fieldLabel}>Số điện thoại</Text>
                  <TextInput
                    style={styles.formInput}
                    placeholder="VD: 0988 123 456"
                    keyboardType="phone-pad"
                    value={formTenantPhone}
                    onChangeText={setFormTenantPhone}
                  />
                </View>
              </View>

              <Text style={styles.fieldLabel}>Tiền phòng (VNĐ)</Text>
              <TextInput
                style={styles.formInput}
                placeholder="2500000"
                keyboardType="number-pad"
                value={formRoomFee}
                onChangeText={setFormRoomFee}
              />

              {/* Electric Inputs */}
              <View style={styles.subCard}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <Text style={styles.subCardTitle}>⚡ Điện sinh hoạt</Text>
                  <Text style={styles.rateBadgeText}>Đơn giá: {formatVND(appliedElectricRate)}/kWh</Text>
                </View>
                <View style={styles.formRow}>
                  <View style={{ flex: 1, marginRight: 8 }}>
                    <Text style={styles.fieldSubLabel}>Chỉ số cũ</Text>
                    <TextInput
                      style={styles.formInput}
                      keyboardType="number-pad"
                      value={formOldElectric}
                      onChangeText={setFormOldElectric}
                    />
                  </View>
                  <View style={{ flex: 1, marginLeft: 8 }}>
                    <Text style={styles.fieldSubLabel}>Chỉ số mới</Text>
                    <TextInput
                      style={styles.formInput}
                      keyboardType="number-pad"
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
              <View style={styles.subCard}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <Text style={styles.subCardTitle}>💧 Nước sinh hoạt</Text>
                  <Text style={styles.rateBadgeText}>Đơn giá: {formatVND(appliedWaterRate)}/m³</Text>
                </View>
                <View style={styles.formRow}>
                  <View style={{ flex: 1, marginRight: 8 }}>
                    <Text style={styles.fieldSubLabel}>Chỉ số cũ</Text>
                    <TextInput
                      style={styles.formInput}
                      keyboardType="number-pad"
                      value={formOldWater}
                      onChangeText={setFormOldWater}
                    />
                  </View>
                  <View style={{ flex: 1, marginLeft: 8 }}>
                    <Text style={styles.fieldSubLabel}>Chỉ số mới</Text>
                    <TextInput
                      style={styles.formInput}
                      keyboardType="number-pad"
                      value={formNewWater}
                      onChangeText={setFormNewWater}
                    />
                  </View>
                </View>
                <Text style={styles.calcPreviewText}>
                  = {calcWaterUsage} m³ ➔ {formatVND(calcWaterAmount)}
                </Text>
              </View>

              {/* Other Services */}
              <View style={styles.formRow}>
                <View style={{ flex: 1, marginRight: 8 }}>
                  <Text style={styles.fieldLabel}>Internet (VNĐ)</Text>
                  <TextInput
                    style={styles.formInput}
                    keyboardType="number-pad"
                    value={formInternetFee}
                    onChangeText={setFormInternetFee}
                  />
                </View>
                <View style={{ flex: 1, marginLeft: 8 }}>
                  <Text style={styles.fieldLabel}>Rác / Vệ sinh (VNĐ)</Text>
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

              <View style={styles.formRow}>
                <View style={{ flex: 1, marginRight: 8 }}>
                  <Text style={styles.fieldLabel}>Hạn nộp tiền</Text>
                  <TextInput
                    style={styles.formInput}
                    placeholder="YYYY-MM-DD"
                    value={formDueDate}
                    onChangeText={setFormDueDate}
                  />
                </View>
                <View style={{ flex: 1, marginLeft: 8 }}>
                  <Text style={styles.fieldLabel}>Trạng thái</Text>
                  <View style={{ flexDirection: 'row', gap: 6, marginTop: 4 }}>
                    <TouchableOpacity
                      style={[
                        styles.statusToggleBtn,
                        formStatus === 'unpaid' && styles.statusToggleBtnActiveUnpaid,
                      ]}
                      onPress={() => setFormStatus('unpaid')}
                    >
                      <Text
                        style={[
                          styles.statusToggleText,
                          formStatus === 'unpaid' && styles.statusToggleTextActive,
                        ]}
                      >
                        Chưa thu
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[
                        styles.statusToggleBtn,
                        formStatus === 'paid' && styles.statusToggleBtnActivePaid,
                      ]}
                      onPress={() => setFormStatus('paid')}
                    >
                      <Text
                        style={[
                          styles.statusToggleText,
                          formStatus === 'paid' && styles.statusToggleTextActive,
                        ]}
                      >
                        Đã thu
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </View>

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

              <TouchableOpacity style={styles.modalSubmitBtn} onPress={handleSaveBill} activeOpacity={0.8}>
                <Text style={styles.modalSubmitText}>{editingBill ? 'Cập nhật' : 'Lưu hóa đơn'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </SafeAreaView>
      </Modal>

      {/* ============================================================== */}
      {/* POPUP MODAL: Bảng tính Excel Báo cáo Thu Tiền Tháng */}
      {/* ============================================================== */}
      <Modal
        visible={isReportModalOpen}
        animationType="slide"
        transparent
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
        animationType="slide"
        transparent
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
                ) : (
                  <View style={styles.qrLoadingBox}>
                    <Text style={{ fontSize: 13, color: '#64748b' }}>Đang nạp mã QR...</Text>
                  </View>
                )}
              </View>

              {/* Banking & Transfer Code Info */}
              <View style={styles.qrInfoCard}>
                <View style={styles.qrInfoRow}>
                  <Text style={styles.qrInfoLabel}>Ngân hàng thụ hưởng:</Text>
                  <Text style={styles.qrInfoValBold}>{qrInfo?.banking?.bankName || 'MB Bank'}</Text>
                </View>

                <View style={styles.qrInfoRow}>
                  <Text style={styles.qrInfoLabel}>Số tài khoản:</Text>
                  <Text style={[styles.qrInfoValBold, { color: '#2563eb' }]}>
                    {qrInfo?.banking?.bankAccount || '0905888999'}
                  </Text>
                </View>

                <View style={styles.qrInfoRow}>
                  <Text style={styles.qrInfoLabel}>Chủ tài khoản:</Text>
                  <Text style={styles.qrInfoValBold}>
                    {qrInfo?.banking?.bankHolderName || 'TRAN VAN NAM'}
                  </Text>
                </View>

                <View style={[styles.qrInfoRow, { borderTopWidth: 1, borderTopColor: '#e2e8f0', paddingTop: 8 }]}>
                  <Text style={styles.qrInfoLabel}>Nội dung chuyển khoản:</Text>
                  <View style={styles.qrCodePill}>
                    <Text style={styles.qrCodePillText}>
                      {qrInfo?.paymentCode || `HD${qrModalBill?.roomNumber.replace(/[^\d]/g, '')}T${qrModalBill?.month}`}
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
                onPress={() => qrModalBill && handleShareBill(qrModalBill)}
                activeOpacity={0.8}
              >
                <Text style={styles.qrShareBtnText}>Gửi bill & QR</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.qrSimulateBtn}
                onPress={handleSimulateWebhook}
                disabled={isSimulatingPayment}
                activeOpacity={0.8}
              >
                <Text style={styles.qrSimulateBtnText}>
                  {isSimulatingPayment ? 'Đang xử lý...' : 'Thử nghiệm gạch nợ Webhook'}
                </Text>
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
        animationType="fade"
        transparent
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
      {/* POPUP MODAL: Xác nhận xóa hóa đơn (Đồng bộ giao diện) */}
      {/* ============================================================== */}
      <Modal
        visible={isDeleteModalOpen}
        animationType="fade"
        transparent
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
      {/* TOAST THÔNG BÁO ĐỒNG BỘ GIAO DIỆN */}
      {/* ============================================================== */}
      {toastMessage && (
        <View style={styles.inAppToast}>
          <Text style={styles.inAppToastText}>{toastMessage}</Text>
        </View>
      )}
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
    minHeight: 68,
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
    marginTop: 8,
    marginBottom: 4,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    overflow: 'hidden',
  },
  statCol: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 12,
    alignItems: 'center',
  },
  statColLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: '#64748b',
    marginBottom: 4,
  },
  statColValue: {
    fontSize: 16,
    fontWeight: '800',
  },
  monthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    marginTop: 6,
    marginBottom: 4,
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
    marginRight: 8,
  },
  monthChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  monthChipActive: {
    backgroundColor: '#2563eb',
    borderColor: '#2563eb',
  },
  monthChipText: {
    fontSize: 12,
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
    marginTop: 4,
    marginBottom: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  searchIcon: {
    fontSize: 16,
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: '#0f172a',
    padding: 0,
  },
  clearSearchText: {
    fontSize: 14,
    color: '#94a3b8',
    paddingHorizontal: 4,
  },
  statusFilterRow: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    gap: 6,
    marginBottom: 8,
  },
  statusFilterBtn: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: '#f1f5f9',
  },
  statusFilterBtnActive: {
    backgroundColor: '#e2e8f0',
  },
  statusFilterBtnText: {
    fontSize: 12,
    color: '#64748b',
    fontWeight: '600',
  },
  statusFilterBtnTextActive: {
    color: '#0f172a',
    fontWeight: '700',
  },
  listContainer: {
    paddingHorizontal: 16,
    gap: 8,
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
    flex: 2,
    backgroundColor: '#16a34a',
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
  },
  actionCollectBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  actionShareBtn: {
    flex: 1.5,
    backgroundColor: '#3b82f6',
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
  },
  actionShareBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  actionEditBtn: {
    flex: 1,
    backgroundColor: '#f1f5f9',
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
  },
  actionEditBtnText: {
    color: '#334155',
    fontSize: 12,
    fontWeight: '700',
  },
  actionDeleteBtn: {
    width: 36,
    backgroundColor: '#f1f5f9',
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionDeleteBtnText: {
    fontSize: 14,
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
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
    marginBottom: 6,
    marginTop: 6,
  },
  fieldSubLabel: {
    fontSize: 11,
    color: '#64748b',
    marginBottom: 4,
  },
  formInput: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 13,
    color: '#0f172a',
    marginBottom: 8,
  },
  formRow: {
    flexDirection: 'row',
  },
  subCard: {
    backgroundColor: '#f1f5f9',
    padding: 12,
    borderRadius: 10,
    marginBottom: 10,
  },
  subCardTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#1e293b',
    marginBottom: 6,
  },
  calcPreviewText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#2563eb',
    textAlign: 'right',
  },
  modalChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#f1f5f9',
    marginRight: 8,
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
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#bfdbfe',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
  },
  totalPreviewLabel: {
    fontSize: 13,
    fontWeight: '800',
    color: '#1e40af',
  },
  totalPreviewValue: {
    fontSize: 20,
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
    backgroundColor: '#2563eb',
    alignItems: 'center',
  },
  modalSubmitText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#ffffff',
  },
  exportReportBannerBtn: {
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
    borderRadius: 10,
    paddingVertical: 7,
    paddingHorizontal: 12,
    marginHorizontal: 16,
    marginTop: 4,
    marginBottom: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  exportReportBannerText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#1d4ed8',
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
    backgroundColor: '#2563eb',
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
    backgroundColor: '#059669',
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
    backgroundColor: '#2563eb',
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
    backgroundColor: '#2563eb',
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
  inAppToast: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 56 : 38,
    left: 20,
    right: 20,
    backgroundColor: '#0f172a',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
    elevation: 8,
    zIndex: 9999,
  },
  inAppToastText: {
    color: '#f8fafc',
    fontSize: 12.5,
    fontWeight: '700',
    textAlign: 'center',
  },
})
