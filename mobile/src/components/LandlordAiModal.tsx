import React, { useState, useRef, useEffect } from 'react'
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ScrollView,
  TextInput,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Linking,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import * as Clipboard from 'expo-clipboard'
import {
  mobileLandlordAiApi,
  type LandlordAiHighlight,
  type LandlordAiContext,
  type LandlordAiQuickAction,
} from '../services/api'
import { useBills } from '../context/BillContext'
import { useRooms } from '../context/RoomContext'
import { useAppointments } from '../context/AppointmentContext'
import InAppToast from './InAppToast'
import type { TabType } from './BottomTabBar'

interface LandlordAiModalProps {
  visible: boolean
  onClose: () => void
  onNavigateTab?: (tab: TabType, payload?: any) => void
}

interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  text: string
  highlights?: LandlordAiHighlight[]
  quickActions?: LandlordAiQuickAction[]
  actionTab?: TabType
  actionPayload?: any
  actionLabel?: string
  suggestions?: string[]
  time: string
}

const QUICK_PROMPTS = [
  'Tháng này còn phòng nào chưa đóng tiền?',
  'Lịch hẹn chờ duyệt',
  'Ngày mai có mấy lịch hẹn?',
  'So sánh doanh thu tháng này với tháng trước',
  'Phòng nào dùng điện nhiều nhất?',
  'Tổng tiền cọc đang giữ?',
  'Còn mấy phòng trống?',
  'Hợp đồng nào sắp hết hạn?',
]

function getTimeLabel(): string {
  const now = new Date()
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
}

export default function LandlordAiModal({
  visible,
  onClose,
  onNavigateTab,
}: LandlordAiModalProps) {
  const { markAsPaid } = useBills()
  const { activeHouseId, activeHouse } = useRooms()
  const { updateAppointmentStatus } = useAppointments()
  const scrollRef = useRef<any>(null)
  const [input, setInput] = useState('')
  const [isSending, setIsSending] = useState(false)
  const [chatContext, setChatContext] = useState<LandlordAiContext>({})
  const [runningActionId, setRunningActionId] = useState<string | null>(null)
  const [completedActions, setCompletedActions] = useState<Record<string, string>>({})
  const [paidBillIds, setPaidBillIds] = useState<Record<string, boolean>>({})
  const [toastMessage, setToastMessage] = useState<string | null>(null)
  const buildWelcomeMessage = (houseName?: string | null): ChatMessage => ({
    id: `welcome-${houseName || 'default'}-${Date.now()}`,
    role: 'assistant',
    text: houseName
      ? `Đang tra cứu dữ liệu của "${houseName}". Chọn gợi ý bên trên hoặc gõ câu hỏi (VD: "Phòng 101 vừa đóng tiền", "Tháng này còn phòng nào chưa đóng tiền?", "Lịch hẹn chờ duyệt").`
      : 'Bạn cần kiểm tra hoặc thao tác gì? Chọn nhanh bên trên hoặc gõ câu hỏi (VD: "Phòng 101 vừa đóng tiền", "Soạn tin nhắc nợ phòng 102", "Lịch hẹn chờ duyệt").',
    time: getTimeLabel(),
  })
  const [messages, setMessages] = useState<ChatMessage[]>([buildWelcomeMessage(activeHouse?.name)])

  // Khi chuyển sang dãy trọ khác, làm mới ngữ cảnh hội thoại để không trộn dữ liệu giữa 2 dãy
  useEffect(() => {
    setChatContext({})
    setMessages([buildWelcomeMessage(activeHouse?.name)])
  }, [activeHouseId])

  const showToast = (msg: string) => {
    setToastMessage(msg)
    setTimeout(() => setToastMessage(null), 2400)
  }

  const handleQuickAction = async (action: LandlordAiQuickAction) => {
    if (runningActionId) return

    if (action.type === 'copy_text') {
      if (!action.text) return
      try {
        await Clipboard.setStringAsync(action.text)
        showToast('Đã sao chép nội dung tin nhắn!')
      } catch {
        showToast('Không thể sao chép nội dung.')
      }
      return
    }

    if (action.type === 'open_zalo') {
      const cleanPhone = String(action.phone || '').replace(/[^\d]/g, '')
      if (action.text) {
        try {
          await Clipboard.setStringAsync(action.text)
          showToast('Đã sao chép tin nhắn — Dán & gửi trên Zalo!')
        } catch {
          // ignore clipboard error
        }
      }
      if (cleanPhone.length >= 8) {
        Linking.openURL(`https://zalo.me/${cleanPhone}`).catch(() => {
          showToast(`Không thể mở Zalo cho SĐT ${cleanPhone}`)
        })
      }
      return
    }

    if (action.type === 'call_phone') {
      const cleanPhone = String(action.phone || '').replace(/[^\d]/g, '')
      if (cleanPhone.length >= 8) {
        Linking.openURL(`tel:${cleanPhone}`).catch(() => {
          showToast(`Không thể mở trình gọi cho SĐT ${cleanPhone}`)
        })
      }
      return
    }

    if (action.type === 'mark_bill_paid' && action.billId != null) {
      const billKey = String(action.billId)
      if (paidBillIds[billKey]) return
      setRunningActionId(action.id)
      try {
        const method = action.paymentMethod === 'banking' ? 'banking' : 'cash'
        await markAsPaid(billKey, method)
        setPaidBillIds((prev) => ({ ...prev, [billKey]: true }))
        setCompletedActions((prev) => ({ ...prev, [action.id]: 'Đã thu ✓' }))
        const methodText = method === 'banking' ? 'Chuyển khoản' : 'Tiền mặt'
        showToast(`Đã gạch nợ ${action.roomNumber || 'hóa đơn'} (${methodText})!`)
        setMessages((prev) => [
          ...prev,
          {
            id: `paid-${Date.now()}`,
            role: 'assistant',
            text: `Đã xác nhận thu tiền hóa đơn ${action.roomNumber || ''} (${methodText}) thành công.`,
            time: getTimeLabel(),
          },
        ])
        scrollToBottom()
      } catch (err: any) {
        showToast(err?.message || 'Không thể cập nhật trạng thái hóa đơn.')
      } finally {
        setRunningActionId(null)
      }
      return
    }

    if (action.type === 'confirm_appointment' && action.appointmentId != null) {
      if (completedActions[action.id]) return
      setRunningActionId(action.id)
      try {
        await updateAppointmentStatus(Number(action.appointmentId), 'confirmed')
        setCompletedActions((prev) => ({ ...prev, [action.id]: 'Đã xác nhận ✓' }))
        showToast('Đã xác nhận lịch hẹn xem phòng!')
        setMessages((prev) => [
          ...prev,
          {
            id: `apt-${Date.now()}`,
            role: 'assistant',
            text: `Đã xác nhận lịch hẹn (${action.label.replace(/^Xác nhận:\s*/i, '')}) thành công.`,
            time: getTimeLabel(),
          },
        ])
        scrollToBottom()
      } catch (err: any) {
        showToast(err?.message || 'Không thể xác nhận lịch hẹn lúc này.')
      } finally {
        setRunningActionId(null)
      }
    }
  }

  const scrollToBottom = () => {
    setTimeout(() => {
      scrollRef.current?.scrollToEnd({ animated: true })
    }, 60)
  }

  const handleAsk = async (rawQuestion?: string) => {
    const q = (rawQuestion !== undefined ? rawQuestion : input).trim()
    if (!q || isSending) return

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: q,
      time: getTimeLabel(),
    }

    setMessages((prev) => [...prev, userMsg])
    if (rawQuestion === undefined) setInput('')
    setIsSending(true)
    scrollToBottom()

    try {
      const res = await mobileLandlordAiApi.ask(q, chatContext, activeHouseId)
      if (res.context) {
        setChatContext(res.context)
      }
      const aiMsg: ChatMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        text: res.answer || 'Không có dữ liệu phù hợp.',
        highlights: res.highlights,
        quickActions: res.quickActions,
        actionTab: res.actionTab,
        actionPayload: res.actionPayload,
        actionLabel: res.actionLabel,
        suggestions: res.suggestions,
        time: getTimeLabel(),
      }
      setMessages((prev) => [...prev, aiMsg])
    } catch (err: any) {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          text:
            err?.message ||
            'Không thể kết nối đến máy chủ tra cứu. Vui lòng kiểm tra kết nối backend.',
          time: getTimeLabel(),
        },
      ])
    } finally {
      setIsSending(false)
      scrollToBottom()
    }
  }

  const handleClearChat = () => {
    setChatContext({})
    setMessages([buildWelcomeMessage(activeHouse?.name)])
  }

  return (
    <Modal
      visible={visible}
      animationType="none"
      transparent
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <SafeAreaView style={styles.overlay}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.keyboardWrap}
        >
          <View style={styles.sheet}>
            {/* Header */}
            <View style={styles.header}>
              <View style={{ flex: 1 }}>
                <Text style={styles.title}>Tra cứu nhanh</Text>
                <Text style={styles.subtitle} numberOfLines={1}>
                  {activeHouse?.name
                    ? `${activeHouse.name} · Phòng, hóa đơn & lịch hẹn`
                    : 'Phòng trọ, hóa đơn, doanh thu & lịch hẹn'}
                </Text>
              </View>
              <View style={styles.headerRight}>
                <TouchableOpacity
                  style={styles.clearBtn}
                  onPress={handleClearChat}
                  activeOpacity={0.7}
                >
                  <Text style={styles.clearBtnText}>Làm mới</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.closeBtn}
                  onPress={onClose}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                >
                  <Text style={styles.closeBtnText}>✕</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Quick Prompt Bar */}
            <View style={styles.quickBar}>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.quickBarContent}
              >
                {QUICK_PROMPTS.map((prompt) => (
                  <TouchableOpacity
                    key={prompt}
                    style={styles.quickChip}
                    onPress={() => handleAsk(prompt)}
                    disabled={isSending}
                    activeOpacity={0.7}
                  >
                    <Text style={styles.quickChipText}>{prompt}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>

            {/* Messages */}
            <ScrollView
              ref={scrollRef}
              style={styles.chatScroll}
              contentContainerStyle={styles.chatContent}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              {messages.map((msg) => {
                const isUser = msg.role === 'user'
                return (
                  <View
                    key={msg.id}
                    style={[styles.msgRow, isUser ? styles.msgRowUser : styles.msgRowAi]}
                  >
                    <View
                      style={[
                        styles.bubble,
                        isUser ? styles.bubbleUser : styles.bubbleAi,
                      ]}
                    >
                      <Text style={[styles.msgText, isUser ? styles.msgTextUser : styles.msgTextAi]}>
                        {msg.text}
                      </Text>

                      {/* Highlight KPI Chips */}
                      {!isUser && msg.highlights && msg.highlights.length > 0 && (
                        <View style={styles.highlightsRow}>
                          {msg.highlights.map((h, i) => (
                            <View key={`${h.label}-${i}`} style={styles.highlightBox}>
                              <Text style={styles.highlightLabel}>{h.label}</Text>
                              <Text
                                style={[
                                  styles.highlightVal,
                                  h.tone === 'success' && { color: '#059669' },
                                  h.tone === 'danger' && { color: '#dc2626' },
                                  h.tone === 'warning' && { color: '#d97706' },
                                ]}
                                numberOfLines={1}
                              >
                                {h.value}
                              </Text>
                            </View>
                          ))}
                        </View>
                      )}

                      {/* One-Tap Quick Actions */}
                      {!isUser && msg.quickActions && msg.quickActions.length > 0 && (
                        <View style={styles.quickActionsWrap}>
                          {msg.quickActions.map((act) => {
                            const isBillDone =
                              act.type === 'mark_bill_paid' &&
                              act.billId != null &&
                              Boolean(paidBillIds[String(act.billId)])
                            const doneLabel = completedActions[act.id] || (isBillDone ? 'Đã thu ✓' : null)
                            const isBusy = runningActionId === act.id
                            const isDisabled = Boolean(doneLabel) || Boolean(runningActionId)

                            return (
                              <TouchableOpacity
                                key={act.id}
                                style={[
                                  styles.quickActionBtn,
                                  act.tone === 'primary' && styles.quickActionBtnPrimary,
                                  act.tone === 'success' && styles.quickActionBtnSuccess,
                                  Boolean(doneLabel) && styles.quickActionBtnDone,
                                ]}
                                onPress={() => handleQuickAction(act)}
                                disabled={isDisabled}
                                activeOpacity={0.75}
                              >
                                <Text
                                  style={[
                                    styles.quickActionText,
                                    (act.tone === 'primary' || act.tone === 'success') &&
                                      !doneLabel &&
                                      styles.quickActionTextLight,
                                    Boolean(doneLabel) && styles.quickActionTextDone,
                                  ]}
                                  numberOfLines={1}
                                >
                                  {isBusy ? 'Đang xử lý...' : doneLabel || act.label}
                                </Text>
                              </TouchableOpacity>
                            )
                          })}
                        </View>
                      )}

                      {/* Direct Navigation Action */}
                      {!isUser && Boolean(msg.actionTab) && Boolean(msg.actionLabel) && onNavigateTab && (
                        <TouchableOpacity
                          style={styles.actionLinkBtn}
                          onPress={() => {
                            onClose()
                            onNavigateTab(msg.actionTab!, msg.actionPayload)
                          }}
                          activeOpacity={0.75}
                        >
                          <Text style={styles.actionLinkText}>{msg.actionLabel}</Text>
                        </TouchableOpacity>
                      )}

                      <Text style={[styles.timeText, isUser && styles.timeTextUser]}>
                        {msg.time}
                      </Text>
                    </View>
                  </View>
                )
              })}

              {isSending && (
                <View style={[styles.msgRow, styles.msgRowAi]}>
                  <View style={[styles.bubble, styles.bubbleAi, styles.loadingBubble]}>
                    <ActivityIndicator size="small" color="#0f172a" />
                    <Text style={styles.loadingText}>Đang kiểm tra...</Text>
                  </View>
                </View>
              )}
            </ScrollView>

            {/* Input Bar */}
            <View style={styles.inputBar}>
              <TextInput
                style={styles.textInput}
                value={input}
                onChangeText={setInput}
                placeholder="Nhập câu hỏi (VD: Tháng 12 còn ai chưa đóng tiền?)"
                placeholderTextColor="#94a3b8"
                returnKeyType="send"
                onSubmitEditing={() => handleAsk()}
                editable={!isSending}
              />
              <TouchableOpacity
                style={[styles.sendBtn, (!input.trim() || isSending) && styles.sendBtnDisabled]}
                onPress={() => handleAsk()}
                disabled={!input.trim() || isSending}
                activeOpacity={0.8}
              >
                <Text style={styles.sendBtnText}>Gửi</Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
        <InAppToast message={toastMessage} />
      </SafeAreaView>
    </Modal>
  )
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.76)',
    justifyContent: 'flex-end',
  },
  keyboardWrap: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#f8fafc',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    height: '90%',
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 15,
    paddingBottom: 12,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  title: {
    fontSize: 16.5,
    fontWeight: '800',
    color: '#0f172a',
    letterSpacing: -0.2,
  },
  subtitle: {
    fontSize: 11.5,
    color: '#64748b',
    marginTop: 2,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  clearBtn: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 6,
    backgroundColor: '#f1f5f9',
  },
  clearBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#64748b',
  },
  quickBar: {
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
    paddingVertical: 8,
  },
  quickBarContent: {
    paddingHorizontal: 14,
    gap: 6,
  },
  quickChip: {
    paddingHorizontal: 10,
    paddingVertical: 5.5,
    borderRadius: 8,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  quickChipText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#334155',
  },
  chatScroll: {
    flex: 1,
  },
  chatContent: {
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 16,
    gap: 10,
  },
  msgRow: {
    flexDirection: 'row',
  },
  msgRowUser: {
    justifyContent: 'flex-end',
  },
  msgRowAi: {
    justifyContent: 'flex-start',
  },
  bubble: {
    maxWidth: '88%',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  bubbleUser: {
    backgroundColor: '#0f172a',
    borderBottomRightRadius: 4,
  },
  bubbleAi: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderBottomLeftRadius: 4,
  },
  msgText: {
    fontSize: 13,
    lineHeight: 19,
  },
  msgTextUser: {
    color: '#ffffff',
    fontWeight: '500',
  },
  msgTextAi: {
    color: '#1e293b',
  },
  highlightsRow: {
    flexDirection: 'row',
    gap: 6,
    marginTop: 8,
  },
  highlightBox: {
    flex: 1,
    backgroundColor: '#f8fafc',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  highlightLabel: {
    fontSize: 9.5,
    fontWeight: '700',
    color: '#64748b',
    textTransform: 'uppercase',
  },
  highlightVal: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#0f172a',
    marginTop: 1,
  },
  quickActionsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  quickActionBtn: {
    paddingVertical: 7,
    paddingHorizontal: 11,
    borderRadius: 8,
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  quickActionBtnPrimary: {
    backgroundColor: '#2563eb',
    borderColor: '#2563eb',
  },
  quickActionBtnSuccess: {
    backgroundColor: '#059669',
    borderColor: '#059669',
  },
  quickActionBtnDone: {
    backgroundColor: '#ecfdf5',
    borderColor: '#a7f3d0',
  },
  quickActionText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#0f172a',
  },
  quickActionTextLight: {
    color: '#ffffff',
  },
  quickActionTextDone: {
    color: '#059669',
  },
  actionLinkBtn: {
    marginTop: 8,
    paddingVertical: 6.5,
    paddingHorizontal: 11,
    borderRadius: 7,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    alignSelf: 'flex-start',
  },
  actionLinkText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#0f172a',
  },
  timeText: {
    fontSize: 9.5,
    color: '#94a3b8',
    marginTop: 4,
    alignSelf: 'flex-end',
  },
  timeTextUser: {
    color: '#94a3b8',
  },
  loadingBubble: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  loadingText: {
    fontSize: 12,
    color: '#64748b',
    fontWeight: '500',
  },
  inputBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: Platform.OS === 'ios' ? 24 : 12,
    backgroundColor: '#ffffff',
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
    gap: 8,
  },
  textInput: {
    flex: 1,
    height: 40,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 13,
    color: '#0f172a',
  },
  sendBtn: {
    height: 40,
    paddingHorizontal: 16,
    borderRadius: 10,
    backgroundColor: '#0f172a',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnDisabled: {
    opacity: 0.4,
  },
  sendBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#ffffff',
  },
})
