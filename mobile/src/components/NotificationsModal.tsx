import React, { useState, useMemo, useRef, useEffect } from 'react'
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ScrollView,
  RefreshControl,
  Platform,
  Animated,
  PanResponder,
  Easing,
  useWindowDimensions,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useNotifications } from '../context/NotificationContext'
import { useRooms } from '../context/RoomContext'
import type { AppNotification } from '../services/api'
import type { TabType } from './BottomTabBar'

interface NotificationsModalProps {
  visible: boolean
  onClose: () => void
  onNavigateTab?: (tab: TabType, payload?: any) => void
}

function formatRelativeTime(dateStr?: string): string {
  if (!dateStr) return ''
  try {
    const date = new Date(dateStr)
    const now = new Date()
    const diffMs = now.getTime() - date.getTime()
    if (diffMs < 0) return 'Vừa xong'
    const diffMin = Math.floor(diffMs / (1000 * 60))
    if (diffMin < 1) return 'Vừa xong'
    if (diffMin < 60) return `${diffMin} phút trước`
    const diffHours = Math.floor(diffMin / 60)
    if (diffHours < 24) return `${diffHours} giờ trước`
    const diffDays = Math.floor(diffHours / 24)
    if (diffDays === 1) return 'Hôm qua'
    if (diffDays < 7) return `${diffDays} ngày trước`
    return date.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' })
  } catch {
    return dateStr
  }
}

function formatFullDateTime(dateStr?: string): string {
  if (!dateStr) return 'Vừa xong'
  try {
    const date = new Date(dateStr)
    const time = date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
    const day = date.toLocaleDateString('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    })
    return `${time} • ${day}`
  } catch {
    return dateStr
  }
}

type FilterCategory = 'all' | 'appointment' | 'bill' | 'contract'

interface NavigationTarget {
  tab: TabType
  label: string
  payload?: any
}

function resolveNavigationTarget(item: AppNotification): NavigationTarget | null {
  const lowerTitle = (item.title || '').toLowerCase()
  if (item.type === 'contract' || lowerTitle.includes('hợp đồng')) {
    return { tab: 'tenants', label: 'Đi tới Khách thuê' }
  }
  if (item.type === 'appointment' || lowerTitle.includes('lịch hẹn')) {
    return { tab: 'appointments', label: 'Đi tới Lịch hẹn' }
  }
  if (
    item.type === 'bill' ||
    item.type === 'payment' ||
    lowerTitle.includes('hóa đơn') ||
    lowerTitle.includes('quá hạn') ||
    lowerTitle.includes('đến hạn') ||
    lowerTitle.includes('thanh toán') ||
    lowerTitle.includes('điện')
  ) {
    const isOverdueOrDue =
      lowerTitle.includes('quá hạn') || lowerTitle.includes('đến hạn')
    return {
      tab: 'bills',
      label: 'Đi tới Hóa đơn',
      payload: isOverdueOrDue ? { action: 'filterUnpaid' } : undefined,
    }
  }
  if (String(item.type) === 'room' || (lowerTitle.includes('phòng') && item.type !== 'system')) {
    return { tab: 'rooms', label: 'Đi tới Phòng trọ' }
  }
  return null
}

interface SwipeableRowProps {
  item: AppNotification
  meta: { label: string; badgeStyle: any; textStyle: any }
  showHouseTag?: boolean
  onPress: (item: AppNotification) => void
  onDelete: (id: number | string) => void
}

const ACTION_WIDTH = 78
const FULL_SWIPE_THRESHOLD = 135

function SwipeableNotificationRow({ item, meta, showHouseTag, onPress, onDelete }: SwipeableRowProps) {
  const translateX = useRef(new Animated.Value(0)).current
  const isOpenRef = useRef(false)
  const isUnread = !item.is_read

  const snapTo = (toValue: number) => {
    isOpenRef.current = toValue < 0
    Animated.spring(translateX, {
      toValue,
      useNativeDriver: true,
      tension: 110,
      friction: 14,
    }).start()
  }

  const triggerAnimatedDelete = () => {
    Animated.timing(translateX, {
      toValue: -420,
      duration: 200,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start(() => {
      onDelete(item.id)
    })
  }

  const panResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, gesture) => {
        // Chỉ bắt cử chỉ kéo ngang, không cản cuộn dọc ScrollView
        return (
          Math.abs(gesture.dx) > 10 &&
          Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.4 &&
          (gesture.dx < 0 || isOpenRef.current)
        )
      },
      onPanResponderMove: (_, gesture) => {
        const base = isOpenRef.current ? -ACTION_WIDTH : 0
        const next = Math.min(0, Math.max(-180, base + gesture.dx))
        translateX.setValue(next)
      },
      onPanResponderRelease: (_, gesture) => {
        const base = isOpenRef.current ? -ACTION_WIDTH : 0
        const finalX = base + gesture.dx
        if (finalX < -FULL_SWIPE_THRESHOLD || gesture.vx < -0.9) {
          triggerAnimatedDelete()
        } else if (finalX < -ACTION_WIDTH / 2) {
          snapTo(-ACTION_WIDTH)
        } else {
          snapTo(0)
        }
      },
      onPanResponderTerminate: () => {
        snapTo(isOpenRef.current ? -ACTION_WIDTH : 0)
      },
    })
  ).current

  const handleCardTap = () => {
    if (isOpenRef.current) {
      snapTo(0)
      return
    }
    onPress(item)
  }

  const deleteBgOpacity = translateX.interpolate({
    inputRange: [-18, -2, 0],
    outputRange: [1, 0, 0],
    extrapolate: 'clamp',
  })

  return (
    <View style={styles.swipeRowContainer}>
      {/* Nút Xóa ẩn phía sau bên phải — chỉ hiện khi đang kéo qua trái */}
      <Animated.View style={[styles.swipeBehindActions, { opacity: deleteBgOpacity }]}>
        <TouchableOpacity
          style={styles.swipeDeleteAction}
          onPress={triggerAnimatedDelete}
          activeOpacity={0.8}
        >
          <Text style={styles.swipeDeleteActionText}>Xóa</Text>
        </TouchableOpacity>
      </Animated.View>

      {/* Thẻ thông báo trượt mượt */}
      <Animated.View
        style={{ transform: [{ translateX }] }}
        {...panResponder.panHandlers}
      >
        <TouchableOpacity
          style={[styles.notifCard, isUnread && styles.notifCardUnread]}
          onPress={handleCardTap}
          activeOpacity={0.78}
        >
          <View style={styles.cardHeader}>
            <View style={styles.cardHeaderLeft}>
              <View style={[styles.categoryBadge, meta.badgeStyle]}>
                <Text style={[styles.categoryBadgeText, meta.textStyle]}>
                  {meta.label}
                </Text>
              </View>
              {showHouseTag && item.house_name ? (
                <View style={styles.houseTagPill}>
                  <Text style={styles.houseTagText} numberOfLines={1}>
                    {item.house_name}
                  </Text>
                </View>
              ) : null}
              {isUnread && <View style={styles.unreadDot} />}
            </View>
            <Text style={styles.timeText}>{formatRelativeTime(item.created_at)}</Text>
          </View>

          <Text style={[styles.notifTitle, isUnread && styles.notifTitleUnread]} numberOfLines={2}>
            {item.title}
          </Text>

          <Text style={styles.notifMessage} numberOfLines={2}>
            {item.message}
          </Text>
        </TouchableOpacity>
      </Animated.View>
    </View>
  )
}

export default function NotificationsModal({
  visible,
  onClose,
  onNavigateTab,
}: NotificationsModalProps) {
  const { width: screenWidth } = useWindowDimensions()
  const {
    notifications,
    allNotifications,
    currentHouseUnreadCount,
    allHousesUnreadCount,
    isLoading,
    refreshNotifications,
    markAsRead,
    markAllAsRead,
    deleteNotification,
  } = useNotifications()
  const { branches, activeHouseId, activeHouse, selectHouse } = useRooms()

  const isMultiHouse = branches.length >= 2
  const [scopeMode, setScopeMode] = useState<'current' | 'all'>('current')
  const [activeFilter, setActiveFilter] = useState<FilterCategory>('all')
  const [selectedNotification, setSelectedNotification] = useState<AppNotification | null>(null)
  const slideAnim = useRef(new Animated.Value(0)).current

  // Reset về màn danh sách mỗi khi đóng modal
  useEffect(() => {
    if (!visible) {
      setSelectedNotification(null)
      slideAnim.setValue(0)
    } else if (!isMultiHouse) {
      setScopeMode('current')
    }
  }, [visible, isMultiHouse, slideAnim])

  const scopedNotifications = useMemo(() => {
    if (!isMultiHouse || scopeMode === 'current') return notifications
    return allNotifications
  }, [isMultiHouse, scopeMode, notifications, allNotifications])

  const activeScopeUnreadCount =
    !isMultiHouse || scopeMode === 'current' ? currentHouseUnreadCount : allHousesUnreadCount

  const filteredNotifications = useMemo(() => {
    if (activeFilter === 'all') return scopedNotifications
    if (activeFilter === 'appointment') {
      return scopedNotifications.filter(
        (n) => n.type === 'appointment' || (n.title || '').toLowerCase().includes('lịch hẹn')
      )
    }
    if (activeFilter === 'bill') {
      return scopedNotifications.filter((n) => {
        const t = (n.title || '').toLowerCase()
        return (
          n.type === 'bill' ||
          n.type === 'payment' ||
          t.includes('hóa đơn') ||
          t.includes('quá hạn') ||
          t.includes('đến hạn') ||
          t.includes('thanh toán') ||
          t.includes('điện')
        )
      })
    }
    if (activeFilter === 'contract') {
      return scopedNotifications.filter(
        (n) => n.type === 'contract' || (n.title || '').toLowerCase().includes('hợp đồng')
      )
    }
    return scopedNotifications
  }, [scopedNotifications, activeFilter])

  const handleOpenDetail = (item: AppNotification) => {
    if (!item.is_read) {
      markAsRead(item.id)
    }
    setSelectedNotification({ ...item, is_read: true })
    Animated.timing(slideAnim, {
      toValue: 1,
      duration: 240,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start()
  }

  const handleBackToList = () => {
    Animated.timing(slideAnim, {
      toValue: 0,
      duration: 210,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start(() => {
      setSelectedNotification(null)
    })
  }

  const handleModalRequestClose = () => {
    if (selectedNotification) {
      handleBackToList()
    } else {
      onClose()
    }
  }

  const handleNavigateFromDetail = (target: NavigationTarget) => {
    // Nếu thông báo thuộc dãy trọ khác dãy đang mở, tự động chuyển ngữ cảnh sang đúng dãy đó
    if (
      selectedNotification?.boarding_house_id != null &&
      String(selectedNotification.boarding_house_id) !== String(activeHouseId)
    ) {
      selectHouse(String(selectedNotification.boarding_house_id))
    }
    onClose()
    if (onNavigateTab) {
      onNavigateTab(target.tab, target.payload)
    }
  }

  const handleDeleteFromDetail = (id: number | string) => {
    deleteNotification(id)
    handleBackToList()
  }

  const getCategoryMeta = (item: AppNotification) => {
    const lowerTitle = (item.title || '').toLowerCase()
    if (item.type === 'contract' || lowerTitle.includes('hợp đồng')) {
      return { label: 'HỢP ĐỒNG', badgeStyle: styles.badgeContract, textStyle: styles.badgeTextContract }
    }
    if (item.type === 'appointment' || lowerTitle.includes('lịch hẹn')) {
      return { label: 'LỊCH HẸN', badgeStyle: styles.badgeAppointment, textStyle: styles.badgeTextAppointment }
    }
    if (item.type === 'payment' || lowerTitle.includes('thanh toán')) {
      return { label: 'THANH TOÁN', badgeStyle: styles.badgePayment, textStyle: styles.badgeTextPayment }
    }
    if (
      item.type === 'bill' ||
      lowerTitle.includes('hóa đơn') ||
      lowerTitle.includes('quá hạn') ||
      lowerTitle.includes('đến hạn') ||
      lowerTitle.includes('điện')
    ) {
      return { label: 'HÓA ĐƠN', badgeStyle: styles.badgeBill, textStyle: styles.badgeTextBill }
    }
    return { label: 'HỆ THỐNG', badgeStyle: styles.badgeSystem, textStyle: styles.badgeTextSystem }
  }

  const listTranslateX = slideAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -screenWidth * 0.25],
  })

  const detailTranslateX = slideAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [screenWidth, 0],
  })

  const selectedMeta = selectedNotification ? getCategoryMeta(selectedNotification) : null
  const selectedNavTarget = selectedNotification ? resolveNavigationTarget(selectedNotification) : null
  const isDifferentHouseSelected = Boolean(
    selectedNotification?.boarding_house_id != null &&
      activeHouseId != null &&
      String(selectedNotification.boarding_house_id) !== String(activeHouseId)
  )

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      statusBarTranslucent
      onRequestClose={handleModalRequestClose}
    >
      <SafeAreaView style={styles.modalOverlay}>
        <View style={styles.modalCard}>
          {/* Vùng trượt Master (Danh sách) -> Detail (Chi tiết) */}
          <View style={styles.stageContainer}>
            {/* ================= LAYER 1: DANH SÁCH THÔNG BÁO ================= */}
            <Animated.View
              style={[
                styles.stageLayer,
                {
                  transform: [{ translateX: listTranslateX }],
                },
              ]}
              pointerEvents={selectedNotification ? 'none' : 'auto'}
            >
              {/* Header */}
              <View style={styles.header}>
                <View style={styles.headerTitleGroup}>
                  <Text style={styles.headerTitle}>Thông báo</Text>
                  <Text style={styles.headerSubtitle} numberOfLines={1}>
                    {activeScopeUnreadCount > 0
                      ? `${activeScopeUnreadCount} thông báo chưa đọc`
                      : isMultiHouse && scopeMode === 'current' && activeHouse
                        ? `Chung & ${activeHouse.name}`
                        : 'Tất cả thông báo đã cập nhật'}
                  </Text>
                </View>

                <View style={styles.headerActionGroup}>
                  {activeScopeUnreadCount > 0 && (
                    <TouchableOpacity
                      style={styles.markAllBtn}
                      onPress={() => markAllAsRead(isMultiHouse ? scopeMode : 'all')}
                      activeOpacity={0.8}
                    >
                      <Text style={styles.markAllBtnText}>Đọc tất cả</Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity
                    style={styles.closeBtn}
                    onPress={onClose}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  >
                    <Text style={styles.closeBtnText}>✕</Text>
                  </TouchableOpacity>
                </View>
              </View>

              {/* Phạm vi thông báo: chỉ hiển thị khi tài khoản có từ 2 dãy trọ trở lên */}
              {isMultiHouse && (
                <View style={styles.scopeBar}>
                  <TouchableOpacity
                    style={[styles.scopeTab, scopeMode === 'current' && styles.scopeTabActive]}
                    onPress={() => setScopeMode('current')}
                    activeOpacity={0.75}
                  >
                    <Text
                      style={[
                        styles.scopeTabText,
                        scopeMode === 'current' && styles.scopeTabTextActive,
                      ]}
                      numberOfLines={1}
                    >
                      Dãy hiện tại{currentHouseUnreadCount > 0 ? ` (${currentHouseUnreadCount})` : ''}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.scopeTab, scopeMode === 'all' && styles.scopeTabActive]}
                    onPress={() => setScopeMode('all')}
                    activeOpacity={0.75}
                  >
                    <Text
                      style={[
                        styles.scopeTabText,
                        scopeMode === 'all' && styles.scopeTabTextActive,
                      ]}
                      numberOfLines={1}
                    >
                      Tất cả dãy{allHousesUnreadCount > 0 ? ` (${allHousesUnreadCount})` : ''}
                    </Text>
                  </TouchableOpacity>
                </View>
              )}

              {/* Filter Bar */}
              <View style={styles.filterBar}>
                {(
                  [
                    { id: 'all', label: 'Tất cả' },
                    { id: 'appointment', label: 'Lịch hẹn' },
                    { id: 'bill', label: 'Hóa đơn' },
                    { id: 'contract', label: 'Hợp đồng' },
                  ] as const
                ).map((tab) => {
                  const isActive = activeFilter === tab.id
                  return (
                    <TouchableOpacity
                      key={tab.id}
                      style={[styles.filterTab, isActive && styles.filterTabActive]}
                      onPress={() => setActiveFilter(tab.id)}
                      activeOpacity={0.7}
                    >
                      <Text style={[styles.filterTabText, isActive && styles.filterTabTextActive]}>
                        {tab.label}
                      </Text>
                    </TouchableOpacity>
                  )
                })}
              </View>

              {filteredNotifications.length > 0 && (
                <Text style={styles.swipeHintText}>
                  Chạm để xem chi tiết • Kéo sang trái để xóa
                </Text>
              )}

              {/* Notification List */}
              <ScrollView
                style={styles.listScroll}
                contentContainerStyle={styles.listContent}
                showsVerticalScrollIndicator={false}
                refreshControl={
                  <RefreshControl
                    refreshing={isLoading}
                    onRefresh={() => refreshNotifications()}
                    tintColor="#0f172a"
                    colors={['#0f172a']}
                  />
                }
              >
                {filteredNotifications.length === 0 ? (
                  <View style={styles.emptyContainer}>
                    <Text style={styles.emptyTitle}>Chưa có thông báo</Text>
                    <Text style={styles.emptySubtitle}>
                      Các thông báo mới về thanh toán, lịch hẹn, hóa đơn và hệ thống sẽ xuất hiện tại đây.
                    </Text>
                  </View>
                ) : (
                  filteredNotifications.map((item) => (
                    <SwipeableNotificationRow
                      key={String(item.id)}
                      item={item}
                      meta={getCategoryMeta(item)}
                      showHouseTag={isMultiHouse}
                      onPress={handleOpenDetail}
                      onDelete={deleteNotification}
                    />
                  ))
                )}
              </ScrollView>
            </Animated.View>

            {/* ================= LAYER 2: CHI TIẾT THÔNG BÁO (SLIDE-IN) ================= */}
            {selectedNotification && selectedMeta && (
              <Animated.View
                style={[
                  styles.stageLayer,
                  styles.detailLayer,
                  { transform: [{ translateX: detailTranslateX }] },
                ]}
              >
                {/* Detail Header */}
                <View style={styles.header}>
                  <TouchableOpacity
                    style={styles.backBtn}
                    onPress={handleBackToList}
                    activeOpacity={0.75}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Text style={styles.backBtnChevron}>‹</Text>
                    <Text style={styles.backBtnText}>Thông báo</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.closeBtn}
                    onPress={onClose}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  >
                    <Text style={styles.closeBtnText}>✕</Text>
                  </TouchableOpacity>
                </View>

                <ScrollView
                  style={styles.listScroll}
                  contentContainerStyle={styles.detailScrollContent}
                  showsVerticalScrollIndicator={false}
                >
                  <View style={styles.detailCard}>
                    <View style={styles.detailMetaRow}>
                      <View style={styles.cardHeaderLeft}>
                        <View style={[styles.categoryBadge, selectedMeta.badgeStyle]}>
                          <Text style={[styles.categoryBadgeText, selectedMeta.textStyle]}>
                            {selectedMeta.label}
                          </Text>
                        </View>
                        {isMultiHouse && selectedNotification.house_name ? (
                          <View style={styles.houseTagPill}>
                            <Text style={styles.houseTagText} numberOfLines={1}>
                              {selectedNotification.house_name}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                      <Text style={styles.detailTimeText}>
                        {formatFullDateTime(selectedNotification.created_at)}
                      </Text>
                    </View>

                    <Text style={styles.detailTitle}>{selectedNotification.title}</Text>

                    <View style={styles.detailDivider} />

                    <Text style={styles.detailMessage}>{selectedNotification.message}</Text>
                  </View>

                  {/* Nút chuyển trang thông minh (tự động chuyển sang đúng dãy trọ nếu khác dãy đang mở) */}
                  {selectedNavTarget && onNavigateTab && (
                    <TouchableOpacity
                      style={styles.detailPrimaryBtn}
                      onPress={() => handleNavigateFromDetail(selectedNavTarget)}
                      activeOpacity={0.85}
                    >
                      <Text style={styles.detailPrimaryBtnText}>
                        {isDifferentHouseSelected
                          ? `Chuyển sang ${selectedNotification.house_name || 'dãy này'} & ${selectedNavTarget.label.toLowerCase()} →`
                          : `${selectedNavTarget.label} →`}
                      </Text>
                    </TouchableOpacity>
                  )}

                  <TouchableOpacity
                    style={styles.detailDeleteBtn}
                    onPress={() => handleDeleteFromDetail(selectedNotification.id)}
                    activeOpacity={0.75}
                  >
                    <Text style={styles.detailDeleteBtnText}>Xóa thông báo này</Text>
                  </TouchableOpacity>
                </ScrollView>
              </Animated.View>
            )}
          </View>
        </View>
      </SafeAreaView>
    </Modal>
  )
}

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: '#f8fafc',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    height: '92%',
    overflow: 'hidden',
  },
  stageContainer: {
    flex: 1,
    position: 'relative',
    overflow: 'hidden',
  },
  stageLayer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#f8fafc',
    flexDirection: 'column',
  },
  detailLayer: {
    shadowColor: '#0f172a',
    shadowOffset: { width: -4, height: 0 },
    shadowOpacity: 0.12,
    shadowRadius: 12,
    elevation: 8,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 15,
    paddingBottom: 13,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  headerTitleGroup: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#0f172a',
    letterSpacing: -0.3,
  },
  headerSubtitle: {
    fontSize: 12,
    color: '#64748b',
    marginTop: 2,
  },
  headerActionGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  markAllBtn: {
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 6,
    backgroundColor: '#f1f5f9',
  },
  markAllBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#334155',
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeBtnText: {
    fontSize: 14,
    color: '#64748b',
    fontWeight: '700',
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 4,
    paddingRight: 10,
  },
  backBtnChevron: {
    fontSize: 24,
    lineHeight: 24,
    color: '#2563eb',
    fontWeight: '600',
    marginTop: -2,
  },
  backBtnText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#2563eb',
  },
  scopeBar: {
    flexDirection: 'row',
    marginHorizontal: 16,
    marginTop: 10,
    backgroundColor: '#e2e8f0',
    borderRadius: 10,
    padding: 3,
  },
  scopeTab: {
    flex: 1,
    paddingVertical: 7,
    paddingHorizontal: 8,
    alignItems: 'center',
    borderRadius: 8,
  },
  scopeTabActive: {
    backgroundColor: '#ffffff',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  scopeTabText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748b',
  },
  scopeTabTextActive: {
    color: '#0f172a',
    fontWeight: '700',
  },
  houseTagPill: {
    maxWidth: 130,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 5,
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  houseTagText: {
    fontSize: 10.5,
    fontWeight: '600',
    color: '#475569',
  },
  filterBar: {
    flexDirection: 'row',
    marginHorizontal: 16,
    marginTop: 10,
    marginBottom: 6,
    backgroundColor: '#e2e8f0',
    borderRadius: 10,
    padding: 3,
  },
  filterTab: {
    flex: 1,
    paddingVertical: 7,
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
  swipeHintText: {
    fontSize: 11,
    color: '#94a3b8',
    textAlign: 'center',
    marginBottom: 6,
  },
  listScroll: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: 16,
    paddingTop: 2,
    paddingBottom: Platform.OS === 'ios' ? 32 : 20,
    gap: 8,
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 80,
    paddingHorizontal: 20,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#475569',
    marginBottom: 6,
  },
  emptySubtitle: {
    fontSize: 12.5,
    color: '#94a3b8',
    textAlign: 'center',
    lineHeight: 18,
  },
  swipeRowContainer: {
    position: 'relative',
    borderRadius: 12,
    overflow: 'hidden',
  },
  swipeBehindActions: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#ef4444',
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'stretch',
    borderRadius: 12,
  },
  swipeDeleteAction: {
    width: ACTION_WIDTH,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ef4444',
  },
  swipeDeleteActionText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  notifCard: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  notifCardUnread: {
    backgroundColor: '#ffffff',
    borderColor: '#93c5fd',
    borderLeftWidth: 3.5,
    borderLeftColor: '#2563eb',
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 5,
  },
  cardHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  categoryBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 5,
  },
  categoryBadgeText: {
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  badgeAppointment: {
    backgroundColor: '#eff6ff',
  },
  badgeTextAppointment: {
    color: '#1d4ed8',
  },
  badgePayment: {
    backgroundColor: '#ecfdf5',
  },
  badgeTextPayment: {
    color: '#059669',
  },
  badgeBill: {
    backgroundColor: '#fef3c7',
  },
  badgeTextBill: {
    color: '#b45309',
  },
  badgeContract: {
    backgroundColor: '#fef2f2',
  },
  badgeTextContract: {
    color: '#dc2626',
  },
  badgeSystem: {
    backgroundColor: '#f1f5f9',
  },
  badgeTextSystem: {
    color: '#475569',
  },
  unreadDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: '#2563eb',
  },
  timeText: {
    fontSize: 11,
    color: '#94a3b8',
    fontWeight: '500',
  },
  notifTitle: {
    fontSize: 13.5,
    fontWeight: '600',
    color: '#1e293b',
    marginBottom: 3,
  },
  notifTitleUnread: {
    fontWeight: '800',
    color: '#0f172a',
  },
  notifMessage: {
    fontSize: 12.2,
    color: '#475569',
    lineHeight: 17,
  },
  /* Detail View */
  detailScrollContent: {
    padding: 16,
    gap: 14,
  },
  detailCard: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  detailMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  detailTimeText: {
    fontSize: 12,
    color: '#64748b',
    fontWeight: '500',
  },
  detailTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#0f172a',
    lineHeight: 23,
  },
  detailDivider: {
    height: 1,
    backgroundColor: '#f1f5f9',
    marginVertical: 12,
  },
  detailMessage: {
    fontSize: 14.2,
    color: '#334155',
    lineHeight: 22,
  },
  detailPrimaryBtn: {
    backgroundColor: '#2563eb',
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailPrimaryBtnText: {
    color: '#ffffff',
    fontSize: 14.5,
    fontWeight: '700',
  },
  detailDeleteBtn: {
    paddingVertical: 11,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#fecaca',
  },
  detailDeleteBtnText: {
    color: '#dc2626',
    fontSize: 13,
    fontWeight: '600',
  },
})
