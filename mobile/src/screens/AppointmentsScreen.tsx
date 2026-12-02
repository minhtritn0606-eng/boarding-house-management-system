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
  Linking,
  Platform,
  RefreshControl,
  ActivityIndicator,
  KeyboardAvoidingView,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import ConfirmModal from '../components/ConfirmModal'
import InAppToast from '../components/InAppToast'
import PaginationControl from '../components/PaginationControl'
import NotificationBellButton from '../components/NotificationBellButton'
import { useAppointments } from '../context/AppointmentContext'
import type { ViewingAppointment } from '../types/appointment'
import type { TabType } from '../components/BottomTabBar'

interface AppointmentsScreenProps {
  onNavigateTab?: (tab: TabType, payload?: any) => void
  initialAction?: any
}

type FilterStatus = 'all' | 'pending' | 'confirmed' | 'cancelled'

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']
const TIME_SLOTS = [
  '08:00', '09:00', '10:00', '11:00', '12:00',
  '13:00', '14:00', '15:00', '16:00', '17:00',
  '18:00', '19:00', '20:00', '21:00', '22:00',
]

function toDateKey(year: number, month0: number, day: number): string {
  return `${year}-${String(month0 + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function getTodayKey(): string {
  const now = new Date()
  return toDateKey(now.getFullYear(), now.getMonth(), now.getDate())
}

function formatDisplayDate(dateStr?: string): string {
  if (!dateStr) return '—'
  const clean = dateStr.split('T')[0]
  const parts = clean.split('-')
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`
  }
  return clean
}

function buildMonthGrid(year: number, month0: number): Array<{ dateKey: string; day: number } | null> {
  const firstDayOfMonth = new Date(year, month0, 1)
  // Convert JS Sunday=0..Saturday=6 into Monday=0..Sunday=6
  const startOffset = (firstDayOfMonth.getDay() + 6) % 7
  const daysInMonth = new Date(year, month0 + 1, 0).getDate()

  const cells: Array<{ dateKey: string; day: number } | null> = []
  for (let i = 0; i < startOffset; i++) {
    cells.push(null)
  }
  for (let day = 1; day <= daysInMonth; day++) {
    cells.push({ dateKey: toDateKey(year, month0, day), day })
  }
  while (cells.length % 7 !== 0) {
    cells.push(null)
  }
  return cells
}

export default function AppointmentsScreen({ onNavigateTab }: AppointmentsScreenProps) {
  const {
    appointments,
    isLoading,
    hasLoadedOnce,
    refreshAppointments,
    updateAppointmentStatus,
    deleteAppointment,
  } = useAppointments()
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [filterStatus, setFilterStatus] = useState<FilterStatus>('all')
  const [updatingId, setUpdatingId] = useState<number | null>(null)

  // Calendar State (Lịch trực quan)
  const nowDate = new Date()
  const todayKey = getTodayKey()
  const [calendarYear, setCalendarYear] = useState(nowDate.getFullYear())
  const [calendarMonth, setCalendarMonth] = useState(nowDate.getMonth()) // 0-11
  const [selectedDate, setSelectedDate] = useState<string | null>(null)
  const [isCalendarExpanded, setIsCalendarExpanded] = useState(true)

  // Confirm & Lock Schedule Modal State (Chốt ngày giờ khi xác nhận)
  const [scheduleTarget, setScheduleTarget] = useState<ViewingAppointment | null>(null)
  const [pickedDate, setPickedDate] = useState<string>(todayKey)
  const [pickedTime, setPickedTime] = useState<string>('09:00')
  const [pickedNote, setPickedNote] = useState<string>('')
  const [modalCalYear, setModalCalYear] = useState(nowDate.getFullYear())
  const [modalCalMonth, setModalCalMonth] = useState(nowDate.getMonth())
  const [isSavingSchedule, setIsSavingSchedule] = useState(false)

  // Phân trang 15 card mỗi trang
  const ITEMS_PER_PAGE = 15
  const [currentPage, setCurrentPage] = useState(1)

  useEffect(() => {
    setCurrentPage(1)
  }, [filterStatus, selectedDate])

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

  // Tự động làm mới ngầm khi mở tab (không hiện vòng xoay nếu đã có dữ liệu trong bộ nhớ)
  useEffect(() => {
    refreshAppointments(hasLoadedOnce)
  }, [])

  const handleRefresh = async () => {
    setIsRefreshing(true)
    await refreshAppointments(true)
    setIsRefreshing(false)
  }

  const handleOpenScheduleModal = (item: ViewingAppointment) => {
    const initialDate = (item.viewingDate && item.viewingDate.split('T')[0]) || todayKey
    setScheduleTarget(item)
    setPickedDate(initialDate)
    setPickedTime(item.viewingTime || '09:00')
    setPickedNote(item.note || '')

    const parts = initialDate.split('-')
    if (parts.length === 3) {
      const y = Number(parts[0])
      const m0 = Number(parts[1]) - 1
      if (!isNaN(y) && !isNaN(m0) && m0 >= 0 && m0 <= 11) {
        setModalCalYear(y)
        setModalCalMonth(m0)
      }
    }
  }

  const handleConfirmSchedule = async () => {
    if (!scheduleTarget) return
    const cleanDate = pickedDate.trim()
    const cleanTime = pickedTime.trim()
    if (!cleanDate || !cleanTime) {
      showToast('Vui lòng chọn đầy đủ ngày và giờ hẹn!')
      return
    }

    setIsSavingSchedule(true)
    setUpdatingId(scheduleTarget.id)
    try {
      await updateAppointmentStatus(scheduleTarget.id, 'confirmed', {
        viewingDate: cleanDate,
        viewingTime: cleanTime,
        note: pickedNote.trim(),
      })
      setScheduleTarget(null)
      showToast(`Đã chốt lịch xem phòng lúc ${cleanTime} ngày ${formatDisplayDate(cleanDate)}`)
    } catch (err: any) {
      showToast(err.message || 'Không thể chốt lịch hẹn lúc này.')
    } finally {
      setIsSavingSchedule(false)
      setUpdatingId(null)
    }
  }

  const handleUpdateStatus = async (id: number, newStatus: 'confirmed' | 'cancelled') => {
    setUpdatingId(id)
    try {
      await updateAppointmentStatus(id, newStatus)
      showToast(
        newStatus === 'confirmed'
          ? 'Đã xác nhận lịch hẹn xem phòng với khách.'
          : 'Đã từ chối lịch hẹn xem phòng.'
      )
    } catch (err: any) {
      showToast(err.message || 'Không thể cập nhật trạng thái lịch hẹn.')
    } finally {
      setUpdatingId(null)
    }
  }

  const handleDelete = (id: number) => {
    setConfirmConfig({
      visible: true,
      title: 'Xóa lịch hẹn',
      message: 'Bạn có chắc chắn muốn xóa bản ghi lịch hẹn này không?',
      subMessage: 'Bản ghi lịch xem phòng sẽ bị xóa vĩnh viễn khỏi danh sách.',
      confirmText: 'Xóa lịch hẹn',
      variant: 'danger',
      onConfirm: async () => {
        try {
          await deleteAppointment(id)
          setConfirmConfig(null)
          showToast('Đã xóa lịch hẹn thành công.')
        } catch (err: any) {
          setConfirmConfig(null)
          showToast(err.message || 'Không thể xóa lịch hẹn lúc này.')
        }
      },
    })
  }

  const handleCall = (phone: string) => {
    if (!phone) return
    const cleaned = phone.replace(/[^0-9+]/g, '')
    Linking.openURL(`tel:${cleaned}`).catch(() => {
      showToast(`Không thể thực hiện cuộc gọi: ${phone}`)
    })
  }

  const handleZalo = (phone: string) => {
    if (!phone) return
    const cleaned = phone.replace(/[^0-9]/g, '')
    Linking.openURL(`https://zalo.me/${cleaned}`).catch(() => {
      showToast(`Không thể mở Zalo: ${phone}`)
    })
  }

  // Map ngày -> số lượng lịch hẹn theo trạng thái để hiển thị chấm trên lịch
  const dateStatusMap = useMemo(() => {
    const map: Record<string, { confirmed: number; pending: number; total: number }> = {}
    appointments.forEach((a) => {
      const key = a.viewingDate ? a.viewingDate.split('T')[0] : ''
      if (!key) return
      if (!map[key]) {
        map[key] = { confirmed: 0, pending: 0, total: 0 }
      }
      map[key].total += 1
      if (a.status === 'confirmed') map[key].confirmed += 1
      if (a.status === 'pending') map[key].pending += 1
    })
    return map
  }, [appointments])

  const mainCalendarCells = useMemo(
    () => buildMonthGrid(calendarYear, calendarMonth),
    [calendarYear, calendarMonth]
  )

  const modalCalendarCells = useMemo(
    () => buildMonthGrid(modalCalYear, modalCalMonth),
    [modalCalYear, modalCalMonth]
  )

  // Kiểm tra trùng khung giờ với lịch đã xác nhận khác
  const conflictingAppointment = useMemo(() => {
    if (!scheduleTarget || !pickedDate || !pickedTime.trim()) return null
    return (
      appointments.find(
        (a) =>
          a.id !== scheduleTarget.id &&
          a.status === 'confirmed' &&
          (a.viewingDate ? a.viewingDate.split('T')[0] : '') === pickedDate &&
          a.viewingTime?.trim() === pickedTime.trim()
      ) || null
    )
  }, [appointments, scheduleTarget, pickedDate, pickedTime])

  const handlePrevMonth = () => {
    if (calendarMonth === 0) {
      setCalendarMonth(11)
      setCalendarYear((y) => y - 1)
    } else {
      setCalendarMonth((m) => m - 1)
    }
  }

  const handleNextMonth = () => {
    if (calendarMonth === 11) {
      setCalendarMonth(0)
      setCalendarYear((y) => y + 1)
    } else {
      setCalendarMonth((m) => m + 1)
    }
  }

  const handleModalPrevMonth = () => {
    if (modalCalMonth === 0) {
      setModalCalMonth(11)
      setModalCalYear((y) => y - 1)
    } else {
      setModalCalMonth((m) => m - 1)
    }
  }

  const handleModalNextMonth = () => {
    if (modalCalMonth === 11) {
      setModalCalMonth(0)
      setModalCalYear((y) => y + 1)
    } else {
      setModalCalMonth((m) => m + 1)
    }
  }

  const filteredList = appointments.filter((item) => {
    if (filterStatus !== 'all' && item.status !== filterStatus) return false
    if (selectedDate) {
      const itemDate = item.viewingDate ? item.viewingDate.split('T')[0] : ''
      if (itemDate !== selectedDate) return false
    }
    return true
  })

  const totalPages = Math.ceil(filteredList.length / ITEMS_PER_PAGE) || 1
  const paginatedList = filteredList.slice(
    (currentPage - 1) * ITEMS_PER_PAGE,
    currentPage * ITEMS_PER_PAGE
  )

  const pendingCount = appointments.filter((a) => a.status === 'pending').length
  const confirmedCount = appointments.filter((a) => a.status === 'confirmed').length
  const cancelledCount = appointments.filter((a) => a.status === 'cancelled').length

  const formatPrice = (num?: number) => {
    if (!num) return ''
    return num.toLocaleString('vi-VN') + ' đ/tháng'
  }

  return (
    <View style={styles.safeArea}>
      <StatusBar barStyle="light-content" />

      {/* Top Header */}
      <View style={styles.topHeader}>
        <View style={styles.headerTextGroup}>
          <Text style={styles.screenTitle} numberOfLines={1}>Lịch hẹn xem phòng</Text>
          <Text style={styles.screenSubtitle} numberOfLines={1}>
            {appointments.length} lịch hẹn • {pendingCount} chờ xác nhận
          </Text>
        </View>
        <View style={styles.headerRightGroup}>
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
        {/* Minimalist Calendar Card */}
        <View style={styles.calendarCard}>
          <View style={styles.calendarHeader}>
            <View style={styles.calendarNavGroup}>
              <TouchableOpacity
                style={styles.calNavBtn}
                onPress={handlePrevMonth}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Text style={styles.calNavText}>‹</Text>
              </TouchableOpacity>
              <Text style={styles.calendarMonthTitle}>
                Tháng {calendarMonth + 1} / {calendarYear}
              </Text>
              <TouchableOpacity
                style={styles.calNavBtn}
                onPress={handleNextMonth}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Text style={styles.calNavText}>›</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.calendarRightTools}>
              <TouchableOpacity
                style={styles.calToggleBtn}
                onPress={() => setIsCalendarExpanded((prev) => !prev)}
                activeOpacity={0.7}
              >
                <Text style={styles.calToggleText}>
                  {isCalendarExpanded ? 'Thu gọn' : 'Mở lịch'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          {isCalendarExpanded && (
            <>
              {/* Weekday Labels */}
              <View style={styles.weekdayRow}>
                {WEEKDAYS.map((day) => (
                  <Text key={day} style={styles.weekdayText}>
                    {day}
                  </Text>
                ))}
              </View>

              {/* Days Grid */}
              <View style={styles.calendarGrid}>
                {mainCalendarCells.map((cell, index) => {
                  if (!cell) {
                    return <View key={`empty-${index}`} style={styles.dayCell} />
                  }
                  const isToday = cell.dateKey === todayKey
                  const isSelected = cell.dateKey === selectedDate
                  const stat = dateStatusMap[cell.dateKey]

                  return (
                    <TouchableOpacity
                      key={cell.dateKey}
                      style={[
                        styles.dayCell,
                        isToday && !isSelected && styles.dayCellToday,
                        isSelected && styles.dayCellSelected,
                      ]}
                      onPress={() =>
                        setSelectedDate((prev) => (prev === cell.dateKey ? null : cell.dateKey))
                      }
                      activeOpacity={0.7}
                    >
                      <Text
                        style={[
                          styles.dayNumberText,
                          isToday && !isSelected && styles.dayNumberToday,
                          isSelected && styles.dayNumberSelected,
                        ]}
                      >
                        {cell.day}
                      </Text>
                      <View style={styles.dotRow}>
                        {stat?.confirmed ? (
                          <View
                            style={[
                              styles.calDot,
                              { backgroundColor: isSelected ? '#6ee7b7' : '#059669' },
                            ]}
                          />
                        ) : null}
                        {stat?.pending ? (
                          <View
                            style={[
                              styles.calDot,
                              { backgroundColor: isSelected ? '#fcd34d' : '#d97706' },
                            ]}
                          />
                        ) : null}
                      </View>
                    </TouchableOpacity>
                  )
                })}
              </View>

              {/* Calendar Footer Legend / Selected Info */}
              <View style={styles.calendarFooterRow}>
                <View style={styles.legendGroup}>
                  <View style={styles.legendItem}>
                    <View style={[styles.calDot, { backgroundColor: '#059669' }]} />
                    <Text style={styles.legendText}>Đã xác nhận</Text>
                  </View>
                  <View style={styles.legendItem}>
                    <View style={[styles.calDot, { backgroundColor: '#d97706' }]} />
                    <Text style={styles.legendText}>Chờ duyệt</Text>
                  </View>
                </View>

                {selectedDate ? (
                  <Text style={styles.selectedDateBadge}>
                    Ngày {formatDisplayDate(selectedDate)} ({filteredList.length})
                  </Text>
                ) : (
                  <TouchableOpacity
                    onPress={() => {
                      const d = new Date()
                      setCalendarYear(d.getFullYear())
                      setCalendarMonth(d.getMonth())
                      setSelectedDate(todayKey)
                    }}
                  >
                    <Text style={styles.todayShortcutText}>Hôm nay</Text>
                  </TouchableOpacity>
                )}
              </View>
            </>
          )}
        </View>

        {/* Status Filter Bar - Segmented Control giống Phòng trọ */}
        <View style={styles.statusFilterBar}>
          {[
            { id: 'all', label: `Tất cả (${appointments.length})` },
            { id: 'pending', label: `Chờ (${pendingCount})` },
            { id: 'confirmed', label: `Xác nhận (${confirmedCount})` },
            { id: 'cancelled', label: `Đã hủy (${cancelledCount})` },
          ].map((st) => (
            <TouchableOpacity
              key={st.id}
              style={[styles.filterTab, filterStatus === st.id && styles.filterTabActive]}
              onPress={() => setFilterStatus(st.id as FilterStatus)}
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

        {/* Content list */}
        {isLoading && !hasLoadedOnce && !isRefreshing ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="small" color="#0f172a" />
            <Text style={styles.loadingText}>Đang tải lịch hẹn...</Text>
          </View>
        ) : filteredList.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>Chưa có lịch hẹn</Text>
            <Text style={styles.emptySubtitle}>
              {filterStatus === 'all'
                ? 'Hiện tại chưa có khách đặt lịch hẹn xem phòng nào.'
                : 'Không tìm thấy lịch hẹn ở trạng thái này.'}
            </Text>
          </View>
        ) : (
          paginatedList.map((item, idx) => {
            const isPending = item.status === 'pending'
            const isConfirmed = item.status === 'confirmed'
            const isCancelled = item.status === 'cancelled'
            const isUpdating = updatingId === item.id

            return (
              <View key={`${item.id}-${idx}`} style={styles.card}>
                {/* Header card: Room Title & Status badge */}
                <View style={styles.cardHeader}>
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <Text style={styles.roomTitle} numberOfLines={1}>
                      {item.roomTitle || item.houseName || 'Phòng trọ'}
                    </Text>
                    {item.roomPrice ? (
                      <Text style={styles.roomPrice}>{formatPrice(item.roomPrice)}</Text>
                    ) : null}
                  </View>

                  <View
                    style={[
                      styles.statusBadge,
                      isPending && styles.badgePending,
                      isConfirmed && styles.badgeConfirmed,
                      isCancelled && styles.badgeCancelled,
                    ]}
                  >
                    <Text
                      style={[
                        styles.statusBadgeText,
                        isPending && styles.badgeTextPending,
                        isConfirmed && styles.badgeTextConfirmed,
                        isCancelled && styles.badgeTextCancelled,
                      ]}
                    >
                      {isPending
                        ? 'Chờ duyệt'
                        : isConfirmed
                          ? 'Đã xác nhận'
                          : 'Đã từ chối'}
                    </Text>
                  </View>
                </View>

                {/* Divider */}
                <View style={styles.divider} />

                {/* Visitor & Appointment Info */}
                <View style={styles.infoRow}>
                  <Text style={styles.infoLabel}>Khách hẹn</Text>
                  <Text style={styles.infoValueBold}>{item.visitorName}</Text>
                </View>

                <View style={styles.infoRow}>
                  <Text style={styles.infoLabel}>Số điện thoại</Text>
                  <Text style={styles.infoValue}>{item.phone}</Text>
                </View>

                <View style={styles.infoRow}>
                  <Text style={styles.infoLabel}>Thời gian xem</Text>
                  <Text style={styles.infoValueHighlight}>
                    {item.viewingTime} • {formatDisplayDate(item.viewingDate)}
                  </Text>
                </View>

                {item.note ? (
                  <View style={styles.noteBox}>
                    <Text style={styles.noteText}>Ghi chú: "{item.note}"</Text>
                  </View>
                ) : null}

                {/* Fast Action Buttons: Call & Zalo */}
                <View style={styles.quickContactRow}>
                  <TouchableOpacity
                    style={styles.contactBtn}
                    onPress={() => handleCall(item.phone)}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.contactBtnText}>Gọi điện thoại</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.contactBtn, styles.contactBtnZalo]}
                    onPress={() => handleZalo(item.phone)}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.contactBtnZaloText}>Nhắn Zalo</Text>
                  </TouchableOpacity>
                </View>

                {/* Moderation Actions (Accept / Reject) */}
                {isPending && (
                  <View style={styles.moderationRow}>
                    <TouchableOpacity
                      style={[styles.actionBtn, styles.confirmBtn]}
                      onPress={() => handleOpenScheduleModal(item)}
                      disabled={isUpdating}
                      activeOpacity={0.8}
                    >
                      {isUpdating ? (
                        <ActivityIndicator size="small" color="#ffffff" />
                      ) : (
                        <Text style={styles.confirmBtnText}>Chốt & Xác nhận</Text>
                      )}
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[styles.actionBtn, styles.rejectBtn]}
                      onPress={() => handleUpdateStatus(item.id, 'cancelled')}
                      disabled={isUpdating}
                      activeOpacity={0.8}
                    >
                      <Text style={styles.rejectBtnText}>Từ chối</Text>
                    </TouchableOpacity>
                  </View>
                )}

                {/* Card Footer: Reschedule (if confirmed) & Delete */}
                <View style={styles.cardFooter}>
                  {isConfirmed && (
                    <TouchableOpacity
                      onPress={() => handleOpenScheduleModal(item)}
                      activeOpacity={0.7}
                      style={{ marginRight: 16 }}
                    >
                      <Text style={styles.rescheduleLinkText}>Đổi ngày giờ</Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity
                    onPress={() => handleDelete(item.id)}
                    activeOpacity={0.6}
                  >
                    <Text style={styles.deleteLinkText}>Xóa bản ghi</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )
          })
        )}

        {/* Phân trang */}
        <PaginationControl
          currentPage={currentPage}
          totalPages={totalPages}
          totalItems={filteredList.length}
          pageSize={ITEMS_PER_PAGE}
          onPageChange={(page) => setCurrentPage(page)}
        />
      </ScrollView>

      {/* Modal Chốt ngày & giờ xem phòng (0ms instant) */}
      <Modal
        visible={Boolean(scheduleTarget)}
        animationType="none"
        transparent
        statusBarTranslucent
        onRequestClose={() => {
          if (!isSavingSchedule) setScheduleTarget(null)
        }}
      >
        <SafeAreaView style={styles.scheduleOverlay}>
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            style={styles.scheduleKeyboardWrap}
          >
            <View style={styles.scheduleModalCard}>
              <View style={styles.scheduleModalHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.scheduleModalTitle}>
                    {scheduleTarget?.status === 'confirmed'
                      ? 'Điều chỉnh ngày giờ hẹn'
                      : 'Chốt ngày & giờ xem phòng'}
                  </Text>
                  <Text style={styles.scheduleModalSubtitle} numberOfLines={1}>
                    {scheduleTarget?.roomTitle || 'Phòng trọ'} • Khách: {scheduleTarget?.visitorName}
                  </Text>
                </View>
                <TouchableOpacity
                  style={styles.scheduleCloseBtn}
                  onPress={() => !isSavingSchedule && setScheduleTarget(null)}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                >
                  <Text style={styles.scheduleCloseText}>✕</Text>
                </TouchableOpacity>
              </View>

              <ScrollView
                style={styles.scheduleScroll}
                contentContainerStyle={styles.scheduleScrollContent}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
              >
                {/* Original Requested Time Info */}
                {scheduleTarget && (
                  <View style={styles.originalRequestBox}>
                    <Text style={styles.originalRequestLabel}>Khách đề xuất ban đầu:</Text>
                    <Text style={styles.originalRequestVal}>
                      {scheduleTarget.viewingTime} • {formatDisplayDate(scheduleTarget.viewingDate)}
                    </Text>
                  </View>
                )}

                {/* Interactive Mini Calendar inside Modal */}
                <Text style={styles.scheduleFieldLabel}>Chọn ngày chốt</Text>
                <View style={styles.miniCalBox}>
                  <View style={styles.miniCalHeader}>
                    <TouchableOpacity onPress={handleModalPrevMonth} style={styles.calNavBtn}>
                      <Text style={styles.calNavText}>‹</Text>
                    </TouchableOpacity>
                    <Text style={styles.miniCalTitle}>
                      Tháng {modalCalMonth + 1} / {modalCalYear}
                    </Text>
                    <TouchableOpacity onPress={handleModalNextMonth} style={styles.calNavBtn}>
                      <Text style={styles.calNavText}>›</Text>
                    </TouchableOpacity>
                  </View>

                  <View style={styles.weekdayRow}>
                    {WEEKDAYS.map((d) => (
                      <Text key={d} style={styles.weekdayText}>
                        {d}
                      </Text>
                    ))}
                  </View>

                  <View style={styles.calendarGrid}>
                    {modalCalendarCells.map((cell, idx) => {
                      if (!cell) {
                        return <View key={`m-empty-${idx}`} style={styles.miniDayCell} />
                      }
                      const isPicked = cell.dateKey === pickedDate
                      const isToday = cell.dateKey === todayKey
                      const stat = dateStatusMap[cell.dateKey]

                      return (
                        <TouchableOpacity
                          key={cell.dateKey}
                          style={[
                            styles.miniDayCell,
                            isToday && !isPicked && styles.dayCellToday,
                            isPicked && styles.dayCellSelected,
                          ]}
                          onPress={() => setPickedDate(cell.dateKey)}
                          activeOpacity={0.7}
                        >
                          <Text
                            style={[
                              styles.miniDayText,
                              isToday && !isPicked && styles.dayNumberToday,
                              isPicked && styles.dayNumberSelected,
                            ]}
                          >
                            {cell.day}
                          </Text>
                          {stat?.confirmed ? (
                            <View
                              style={[
                                styles.calDot,
                                { backgroundColor: isPicked ? '#6ee7b7' : '#059669' },
                              ]}
                            />
                          ) : null}
                        </TouchableOpacity>
                      )
                    })}
                  </View>
                </View>

                {/* Time Selection */}
                <View style={styles.timeHeaderRow}>
                  <Text style={styles.scheduleFieldLabel}>Chọn khung giờ chốt</Text>
                  <Text style={styles.selectedSummaryInline}>
                    {pickedTime} • {formatDisplayDate(pickedDate)}
                  </Text>
                </View>

                <View style={styles.timeGrid}>
                  {TIME_SLOTS.map((slot) => {
                    const active = pickedTime.trim() === slot
                    return (
                      <TouchableOpacity
                        key={slot}
                        style={[styles.timeChip, active && styles.timeChipActive]}
                        onPress={() => setPickedTime(slot)}
                        activeOpacity={0.7}
                      >
                        <Text style={[styles.timeChipText, active && styles.timeChipTextActive]}>
                          {slot}
                        </Text>
                      </TouchableOpacity>
                    )
                  })}
                </View>

                {/* Custom Time Input */}
                <View style={styles.customTimeRow}>
                  <Text style={styles.customTimeLabel}>Hoặc nhập giờ khác:</Text>
                  <TextInput
                    style={styles.customTimeInput}
                    value={pickedTime}
                    onChangeText={setPickedTime}
                    placeholder="VD: 14:15"
                    placeholderTextColor="#94a3b8"
                  />
                </View>

                {/* Conflict Warning Banner */}
                {conflictingAppointment && (
                  <View style={styles.conflictBox}>
                    <Text style={styles.conflictText}>
                      Lưu ý: Đã có lịch hẹn đã xác nhận khác vào {pickedTime} ngày{' '}
                      {formatDisplayDate(pickedDate)} (Khách: {conflictingAppointment.visitorName} —{' '}
                      {conflictingAppointment.roomTitle || 'Phòng trọ'}).
                    </Text>
                  </View>
                )}

                {/* Note Input */}
                <Text style={styles.scheduleFieldLabel}>Ghi chú chốt lịch (tùy chọn)</Text>
                <TextInput
                  style={styles.scheduleNoteInput}
                  value={pickedNote}
                  onChangeText={setPickedNote}
                  placeholder="VD: Đã gọi xác nhận, gặp tại cổng trước..."
                  placeholderTextColor="#94a3b8"
                  multiline
                />
              </ScrollView>

              <View style={styles.scheduleModalFooter}>
                <TouchableOpacity
                  style={styles.scheduleCancelBtn}
                  onPress={() => setScheduleTarget(null)}
                  disabled={isSavingSchedule}
                  activeOpacity={0.8}
                >
                  <Text style={styles.scheduleCancelText}>Hủy bỏ</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.scheduleConfirmBtn, isSavingSchedule && { opacity: 0.7 }]}
                  onPress={handleConfirmSchedule}
                  disabled={isSavingSchedule}
                  activeOpacity={0.8}
                >
                  {isSavingSchedule ? (
                    <ActivityIndicator size="small" color="#ffffff" />
                  ) : (
                    <Text style={styles.scheduleConfirmText}>Xác nhận & Chốt lịch</Text>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </KeyboardAvoidingView>
          <InAppToast message={toastMessage} />
        </SafeAreaView>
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
  container: {
    flexGrow: 1,
    backgroundColor: '#f8fafc',
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: Platform.OS === 'ios' ? 28 : 18,
  },
  statusFilterBar: {
    flexDirection: 'row',
    backgroundColor: '#f1f5f9',
    borderRadius: 9,
    padding: 2,
    marginBottom: 8,
  },
  filterTab: {
    flex: 1,
    paddingVertical: 6,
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
  centerBox: {
    paddingVertical: 50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: {
    marginTop: 10,
    fontSize: 13,
    color: '#64748b',
  },
  emptyCard: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 32,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginTop: 20,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: 6,
  },
  emptySubtitle: {
    fontSize: 13,
    color: '#64748b',
    textAlign: 'center',
    lineHeight: 18,
  },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 4,
    elevation: 1,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  roomTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0f172a',
    letterSpacing: -0.2,
  },
  roomPrice: {
    fontSize: 13,
    fontWeight: '600',
    color: '#2563eb',
    marginTop: 2,
  },
  statusBadge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
  },
  badgePending: {
    backgroundColor: '#fffbeb',
    borderColor: '#fde68a',
  },
  badgeConfirmed: {
    backgroundColor: '#f0fdf4',
    borderColor: '#bbf7d0',
  },
  badgeCancelled: {
    backgroundColor: '#fef2f2',
    borderColor: '#fecaca',
  },
  statusBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  badgeTextPending: {
    color: '#b45309',
  },
  badgeTextConfirmed: {
    color: '#15803d',
  },
  badgeTextCancelled: {
    color: '#b91c1c',
  },
  divider: {
    height: 1,
    backgroundColor: '#f1f5f9',
    marginVertical: 7,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 3.5,
  },
  infoLabel: {
    fontSize: 12,
    color: '#64748b',
  },
  infoValue: {
    fontSize: 12.5,
    color: '#334155',
    fontWeight: '500',
  },
  infoValueBold: {
    fontSize: 12.5,
    color: '#0f172a',
    fontWeight: '700',
  },
  infoValueHighlight: {
    fontSize: 12.5,
    color: '#0f172a',
    fontWeight: '600',
  },
  noteBox: {
    backgroundColor: '#f8fafc',
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 7,
    marginTop: 4,
    borderWidth: 1,
    borderColor: '#f1f5f9',
  },
  noteText: {
    fontSize: 11.5,
    color: '#475569',
    fontStyle: 'italic',
    lineHeight: 15,
  },
  quickContactRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 8,
  },
  contactBtn: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: '#059669',
    alignItems: 'center',
    justifyContent: 'center',
  },
  contactBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#ffffff',
  },
  contactBtnZalo: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#2563eb',
  },
  contactBtnZaloText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#2563eb',
  },
  moderationRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 6,
  },
  actionBtn: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmBtn: {
    backgroundColor: '#0f172a',
  },
  confirmBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#ffffff',
  },
  rejectBtn: {
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fecaca',
  },
  rejectBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#dc2626',
  },
  cardFooter: {
    marginTop: 6,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  rescheduleLinkText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#2563eb',
  },
  deleteLinkText: {
    fontSize: 11,
    color: '#94a3b8',
    textDecorationLine: 'underline',
  },
  // Calendar Card Styles
  calendarCard: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 4,
    elevation: 1,
  },
  calendarHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  calendarNavGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  calNavBtn: {
    width: 26,
    height: 26,
    borderRadius: 6,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  calNavText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#334155',
    lineHeight: 18,
  },
  calendarMonthTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#0f172a',
    minWidth: 108,
    textAlign: 'center',
  },
  calendarRightTools: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  calToggleBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: '#f1f5f9',
  },
  calToggleText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#475569',
  },
  weekdayRow: {
    flexDirection: 'row',
    marginTop: 6,
    marginBottom: 2,
  },
  weekdayText: {
    flex: 1,
    textAlign: 'center',
    fontSize: 10,
    fontWeight: '700',
    color: '#94a3b8',
  },
  calendarGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  dayCell: {
    width: '14.2857%',
    height: 31,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    marginVertical: 1,
  },
  dayCellToday: {
    borderWidth: 1,
    borderColor: '#0f172a',
  },
  dayCellSelected: {
    backgroundColor: '#0f172a',
  },
  dayNumberText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#1e293b',
  },
  dayNumberToday: {
    fontWeight: '800',
    color: '#0f172a',
  },
  dayNumberSelected: {
    color: '#ffffff',
    fontWeight: '700',
  },
  dotRow: {
    flexDirection: 'row',
    gap: 3,
    height: 5,
    marginTop: 2,
    alignItems: 'center',
  },
  calDot: {
    width: 4.5,
    height: 4.5,
    borderRadius: 2.5,
  },
  calendarFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  legendGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  legendText: {
    fontSize: 10.5,
    color: '#64748b',
    fontWeight: '500',
  },
  selectedDateBadge: {
    fontSize: 11,
    fontWeight: '700',
    color: '#0f172a',
  },
  todayShortcutText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#2563eb',
  },
  // Schedule Confirm Modal Styles
  scheduleOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    justifyContent: 'flex-end',
  },
  scheduleKeyboardWrap: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  scheduleModalCard: {
    backgroundColor: '#f8fafc',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '90%',
    overflow: 'hidden',
  },
  scheduleModalHeader: {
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
  scheduleModalTitle: {
    fontSize: 16.5,
    fontWeight: '800',
    color: '#0f172a',
    letterSpacing: -0.2,
  },
  scheduleModalSubtitle: {
    fontSize: 12,
    color: '#64748b',
    marginTop: 2,
  },
  scheduleCloseBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  scheduleCloseText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#64748b',
  },
  scheduleScroll: {
    maxHeight: '100%',
  },
  scheduleScrollContent: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 20,
  },
  originalRequestBox: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginBottom: 12,
  },
  originalRequestLabel: {
    fontSize: 11.5,
    color: '#64748b',
    fontWeight: '500',
  },
  originalRequestVal: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0f172a',
  },
  scheduleFieldLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
    marginBottom: 6,
  },
  miniCalBox: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginBottom: 14,
  },
  miniCalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 2,
  },
  miniCalTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0f172a',
  },
  miniDayCell: {
    width: '14.2857%',
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 7,
    marginVertical: 1,
  },
  miniDayText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#1e293b',
  },
  timeHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  selectedSummaryInline: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#059669',
  },
  timeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 10,
  },
  timeChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 7,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  timeChipActive: {
    backgroundColor: '#0f172a',
    borderColor: '#0f172a',
  },
  timeChipText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#334155',
  },
  timeChipTextActive: {
    color: '#ffffff',
    fontWeight: '700',
  },
  customTimeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#ffffff',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginBottom: 12,
  },
  customTimeLabel: {
    fontSize: 12,
    color: '#475569',
    fontWeight: '600',
  },
  customTimeInput: {
    width: 90,
    height: 32,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: '#f8fafc',
    textAlign: 'center',
    fontSize: 12.5,
    fontWeight: '700',
    color: '#0f172a',
    paddingVertical: 0,
  },
  conflictBox: {
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
    borderRadius: 9,
    padding: 10,
    marginBottom: 12,
  },
  conflictText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#b45309',
    lineHeight: 17,
  },
  scheduleNoteInput: {
    backgroundColor: '#ffffff',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 58,
    textAlignVertical: 'top',
    fontSize: 12.5,
    color: '#0f172a',
  },
  scheduleModalFooter: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: Platform.OS === 'ios' ? 24 : 14,
    backgroundColor: '#ffffff',
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
    gap: 10,
  },
  scheduleCancelBtn: {
    flex: 1,
    backgroundColor: '#f1f5f9',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scheduleCancelText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#64748b',
  },
  scheduleConfirmBtn: {
    flex: 1.8,
    backgroundColor: '#0f172a',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scheduleConfirmText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#ffffff',
  },
})
