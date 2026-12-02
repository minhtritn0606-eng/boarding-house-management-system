import React, { useState, useMemo } from 'react'
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ScrollView,
  RefreshControl,
  Platform,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useNotifications } from '../context/NotificationContext'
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

type FilterCategory = 'all' | 'appointment' | 'bill' | 'contract'

export default function NotificationsModal({
  visible,
  onClose,
  onNavigateTab,
}: NotificationsModalProps) {
  const {
    notifications,
    unreadCount,
    isLoading,
    refreshNotifications,
    markAsRead,
    markAllAsRead,
    deleteNotification,
  } = useNotifications()

  const [activeFilter, setActiveFilter] = useState<FilterCategory>('all')

  const filteredNotifications = useMemo(() => {
    if (activeFilter === 'all') return notifications
    if (activeFilter === 'appointment') {
      return notifications.filter(
        (n) => n.type === 'appointment' || n.title.toLowerCase().includes('lịch hẹn')
      )
    }
    if (activeFilter === 'bill') {
      return notifications.filter(
        (n) =>
          n.type === 'bill' ||
          n.type === 'payment' ||
          n.title.toLowerCase().includes('hóa đơn') ||
          n.title.toLowerCase().includes('quá hạn') ||
          n.title.toLowerCase().includes('đến hạn') ||
          n.title.toLowerCase().includes('thanh toán') ||
          n.title.toLowerCase().includes('điện')
      )
    }
    if (activeFilter === 'contract') {
      return notifications.filter(
        (n) => n.type === 'contract' || n.title.toLowerCase().includes('hợp đồng')
      )
    }
    return notifications
  }, [notifications, activeFilter])

  const handleCardPress = (item: AppNotification) => {
    if (!item.is_read) {
      markAsRead(item.id)
    }

    // Smart navigation based on notification content/type
    if (onNavigateTab) {
      if (item.type === 'contract' || item.title.toLowerCase().includes('hợp đồng')) {
        onClose()
        onNavigateTab('tenants')
        return
      }
      if (item.type === 'appointment' || item.title.toLowerCase().includes('lịch hẹn')) {
        onClose()
        onNavigateTab('appointments')
        return
      }
      if (
        item.type === 'bill' ||
        item.type === 'payment' ||
        item.title.toLowerCase().includes('hóa đơn') ||
        item.title.toLowerCase().includes('quá hạn') ||
        item.title.toLowerCase().includes('đến hạn') ||
        item.title.toLowerCase().includes('thanh toán') ||
        item.title.toLowerCase().includes('điện')
      ) {
        onClose()
        const isOverdueOrDue =
          item.title.toLowerCase().includes('quá hạn') ||
          item.title.toLowerCase().includes('đến hạn')
        onNavigateTab('bills', isOverdueOrDue ? { action: 'filterUnpaid' } : undefined)
        return
      }
      if (item.title.toLowerCase().includes('phòng')) {
        onClose()
        onNavigateTab('rooms')
        return
      }
    }
  }

  const getCategoryMeta = (item: AppNotification) => {
    if (item.type === 'contract' || item.title.toLowerCase().includes('hợp đồng')) {
      return { label: 'HỢP ĐỒNG', badgeStyle: styles.badgeContract, textStyle: styles.badgeTextContract }
    }
    if (item.type === 'appointment' || item.title.toLowerCase().includes('lịch hẹn')) {
      return { label: 'LỊCH HẸN', badgeStyle: styles.badgeAppointment, textStyle: styles.badgeTextAppointment }
    }
    if (item.type === 'payment' || item.title.toLowerCase().includes('thanh toán')) {
      return { label: 'THANH TOÁN', badgeStyle: styles.badgePayment, textStyle: styles.badgeTextPayment }
    }
    if (
      item.type === 'bill' ||
      item.title.toLowerCase().includes('hóa đơn') ||
      item.title.toLowerCase().includes('quá hạn') ||
      item.title.toLowerCase().includes('đến hạn') ||
      item.title.toLowerCase().includes('điện')
    ) {
      return { label: 'HÓA ĐƠN', badgeStyle: styles.badgeBill, textStyle: styles.badgeTextBill }
    }
    return { label: 'HỆ THỐNG', badgeStyle: styles.badgeSystem, textStyle: styles.badgeTextSystem }
  }

  return (
    <Modal
      visible={visible}
      animationType="none"
      transparent
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <SafeAreaView style={styles.modalOverlay}>
        <View style={styles.modalCard}>
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerTitleGroup}>
              <Text style={styles.headerTitle}>Thông báo</Text>
              <Text style={styles.headerSubtitle}>
                {unreadCount > 0
                  ? `${unreadCount} thông báo mới chưa đọc`
                  : 'Tất cả thông báo đã cập nhật'}
              </Text>
            </View>

            <View style={styles.headerActionGroup}>
              {unreadCount > 0 && (
                <TouchableOpacity
                  style={styles.markAllBtn}
                  onPress={markAllAsRead}
                  activeOpacity={0.8}
                >
                  <Text style={styles.markAllBtnText}>Đã đọc tất cả</Text>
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

          {/* Notification List */}
          <ScrollView
            style={styles.listScroll}
            contentContainerStyle={styles.listContent}
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl
                refreshing={isLoading}
                onRefresh={refreshNotifications}
                tintColor="#0f172a"
                colors={['#0f172a']}
              />
            }
          >
            {filteredNotifications.length === 0 ? (
              <View style={styles.emptyContainer}>
                <Text style={styles.emptyTitle}>Chưa có thông báo</Text>
                <Text style={styles.emptySubtitle}>
                  Các thông báo mới về lịch hẹn, hóa đơn và tin phòng sẽ xuất hiện tại đây.
                </Text>
              </View>
            ) : (
              filteredNotifications.map((item) => {
                const isUnread = !item.is_read
                const meta = getCategoryMeta(item)

                return (
                  <TouchableOpacity
                    key={item.id}
                    style={[styles.notifCard, isUnread && styles.notifCardUnread]}
                    onPress={() => handleCardPress(item)}
                    activeOpacity={0.7}
                  >
                    <View style={styles.cardHeader}>
                      <View style={styles.cardHeaderLeft}>
                        <View style={[styles.categoryBadge, meta.badgeStyle]}>
                          <Text style={[styles.categoryBadgeText, meta.textStyle]}>
                            {meta.label}
                          </Text>
                        </View>
                        {isUnread && <View style={styles.unreadDot} />}
                      </View>
                      <Text style={styles.timeText}>{formatRelativeTime(item.created_at)}</Text>
                    </View>

                    <Text style={[styles.notifTitle, isUnread && styles.notifTitleUnread]}>
                      {item.title}
                    </Text>

                    <Text style={styles.notifMessage} numberOfLines={3}>
                      {item.message}
                    </Text>

                    <View style={styles.cardFooter}>
                      <Text style={styles.actionLinkText}>Chi tiết →</Text>
                      <TouchableOpacity
                        style={styles.deleteBtn}
                        onPress={() => deleteNotification(item.id)}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Text style={styles.deleteBtnText}>Xóa</Text>
                      </TouchableOpacity>
                    </View>
                  </TouchableOpacity>
                )
              })
            )}
          </ScrollView>
        </View>
      </SafeAreaView>
    </Modal>
  )
}

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.75)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: '#f8fafc',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    height: '92%',
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 14,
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
  filterBar: {
    flexDirection: 'row',
    marginHorizontal: 16,
    marginTop: 10,
    marginBottom: 8,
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
  listScroll: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: 16,
    paddingTop: 4,
    paddingBottom: Platform.OS === 'ios' ? 32 : 20,
    gap: 7,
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
  notifCard: {
    backgroundColor: '#ffffff',
    borderRadius: 10,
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
    marginBottom: 2,
  },
  notifTitleUnread: {
    fontWeight: '800',
    color: '#0f172a',
  },
  notifMessage: {
    fontSize: 12,
    color: '#475569',
    lineHeight: 16.5,
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 7,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  actionLinkText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#2563eb',
  },
  deleteBtn: {
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  deleteBtnText: {
    fontSize: 11,
    color: '#94a3b8',
    fontWeight: '600',
  },
})
