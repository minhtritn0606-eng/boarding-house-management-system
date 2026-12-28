import React, { useMemo, useState, useEffect } from 'react'
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ScrollView,
  Linking,
  Platform,
  Share,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import * as Clipboard from 'expo-clipboard'
import { mobilePaymentApi } from '../services/api'
import { useRooms } from '../context/RoomContext'
import type { BillItem } from '../types/bill'
import type { Tenant } from '../types/tenant'

interface BatchSendBillsModalProps {
  visible: boolean
  bills: BillItem[]
  tenants: Tenant[]
  periodLabel: string
  waterUnit?: 'm3' | 'person'
  onClose: () => void
  onOpenReceiptImage: (bill: BillItem) => void
  onShowToast?: (msg: string) => void
}

const formatVND = (num: number) => `${(Number(num) || 0).toLocaleString('vi-VN')} đ`

export default function BatchSendBillsModal({
  visible,
  bills,
  tenants,
  periodLabel,
  waterUnit = 'm3',
  onClose,
  onOpenReceiptImage,
  onShowToast,
}: BatchSendBillsModalProps) {
  const { activeHouseId, branches } = useRooms()
  const [scope, setScope] = useState<'unpaid' | 'all'>('unpaid')
  const [sentIds, setSentIds] = useState<Set<string>>(new Set())
  const [bankingInfo, setBankingInfo] = useState<{
    bankBin?: string
    bankAccount?: string
    bankHolderName?: string
  } | null>(null)

  const resolvedHouseId = Number(activeHouseId || branches[0]?.id) || null

  // Reset trạng thái gửi chỉ khi mở mới modal (không bị reset nếu branches cập nhật nền)
  useEffect(() => {
    if (visible) {
      setSentIds(new Set())
      setScope('unpaid')
    }
  }, [visible])

  // Tải thông tin ngân hàng thực tế theo dãy trọ đang mở
  useEffect(() => {
    if (!visible) return
    if (!resolvedHouseId) {
      setBankingInfo(null)
      return
    }
    let cancelled = false
    mobilePaymentApi
      .getHouseBanking(resolvedHouseId)
      .then((res) => {
        if (cancelled) return
        if (res?.settings?.bankAccount) {
          setBankingInfo({
            bankBin: res.settings.bankBin || '970422',
            bankAccount: res.settings.bankAccount,
            bankHolderName: res.settings.bankHolderName || '',
          })
        } else {
          setBankingInfo(null)
        }
      })
      .catch(() => {
        if (!cancelled) setBankingInfo(null)
      })
    return () => {
      cancelled = true
    }
  }, [visible, resolvedHouseId])

  // Resolve contract holder name & phone for every bill
  const enrichedBills = useMemo(() => {
    return bills.map((bill) => {
      const cleanBillRoom = bill.roomNumber.replace(/[^\d]/g, '')
      const activeContract = tenants.find(
        (t) =>
          t.status === 'active' &&
          (t.roomNumber.toLowerCase() === bill.roomNumber.toLowerCase() ||
            (cleanBillRoom !== '' && t.roomNumber.replace(/[^\d]/g, '') === cleanBillRoom))
      )
      const contractName = activeContract?.name || bill.tenantName || 'Khách thuê'
      const contractPhone = (activeContract?.phone || bill.tenantPhone || '').trim()
      return {
        bill,
        contractName,
        contractPhone,
        cleanPhone: contractPhone.replace(/[^0-9]/g, ''),
      }
    })
  }, [bills, tenants])

  const unpaidCount = useMemo(
    () => enrichedBills.filter((x) => x.bill.status !== 'paid').length,
    [enrichedBills]
  )

  const queueItems = useMemo(() => {
    if (scope === 'unpaid') {
      return enrichedBills.filter((x) => x.bill.status !== 'paid')
    }
    return enrichedBills
  }, [enrichedBills, scope])

  const sentCount = useMemo(
    () => queueItems.filter((x) => sentIds.has(x.bill.id)).length,
    [queueItems, sentIds]
  )

  const unsentItems = useMemo(
    () => queueItems.filter((x) => !sentIds.has(x.bill.id)),
    [queueItems, sentIds]
  )

  const progressPct = queueItems.length > 0 ? Math.round((sentCount / queueItems.length) * 100) : 0

  const buildQrLine = (bill: BillItem, paymentCode: string) => {
    if (!bankingInfo?.bankAccount) return ''
    const bin = bankingInfo.bankBin || '970422'
    const holder = encodeURIComponent(bankingInfo.bankHolderName || '')
    const qrUrl = `https://img.vietqr.io/image/${bin}-${bankingInfo.bankAccount}-compact2.png?amount=${bill.totalAmount}&addInfo=${paymentCode}${holder ? `&accountName=${holder}` : ''}`
    return `\n\nLink mã VietQR thanh toán:\n${qrUrl}\nNội dung CK: ${paymentCode}`
  }

  const buildBillMessage = (bill: BillItem, contractName: string) => {
    const roomClean = bill.roomNumber.replace(/[^\d]/g, '') || '101'
    const paymentCode = `HD${roomClean}T${bill.month}B${bill.id}`

    const waterText =
      waterUnit === 'person' && bill.oldWaterMeter === 0
        ? `- Nước: ${formatVND(bill.waterAmount)}`
        : `- Nước (${bill.oldWaterMeter} -> ${bill.newWaterMeter} = ${bill.waterUsage} m3): ${formatVND(bill.waterAmount)}`

    return `PHIẾU THU TIỀN TRỌ THÁNG ${bill.month}/${bill.year}
Phòng: ${bill.roomNumber}
Khách thuê: ${contractName}
- Tiền phòng: ${formatVND(bill.roomFee)}
- Điện (${bill.oldElectricMeter} -> ${bill.newElectricMeter} = ${bill.electricUsage} kWh): ${formatVND(bill.electricAmount)}
${waterText}${
      bill.internetFee > 0 ? `\n- Internet: ${formatVND(bill.internetFee)}` : ''
    }${bill.trashFee > 0 ? `\n- Vệ sinh & Rác: ${formatVND(bill.trashFee)}` : ''}${
      bill.otherFee && bill.otherFee > 0
        ? `\n- Phụ phí (${bill.otherFeeNote || 'Khác'}): ${formatVND(bill.otherFee)}`
        : ''
    }
TỔNG THANH TOÁN: ${formatVND(bill.totalAmount)}
Hạn nộp: ${bill.dueDate}${buildQrLine(bill, paymentCode)}`
  }

  const handleOpenZaloForItem = async (item: (typeof enrichedBills)[number]) => {
    if (!item.cleanPhone || item.cleanPhone.length < 8) {
      onShowToast?.(`Phòng ${item.bill.roomNumber} chưa có số điện thoại hợp đồng!`)
      return
    }

    const msg = buildBillMessage(item.bill, item.contractName)
    try {
      await Clipboard.setStringAsync(msg)
    } catch {
      // ignore clipboard errors
    }

    setSentIds((prev) => new Set(prev).add(item.bill.id))
    onShowToast?.(`Đã sao chép bill ${item.bill.roomNumber} — Dán & Gửi trên Zalo!`)

    const zaloUrl = `https://zalo.me/${item.cleanPhone}`
    Linking.openURL(zaloUrl).catch(() => {
      onShowToast?.(`Không thể mở Zalo cho SĐT ${item.contractPhone}`)
    })
  }

  const handleOpenImageForItem = (item: (typeof enrichedBills)[number]) => {
    setSentIds((prev) => new Set(prev).add(item.bill.id))
    onOpenReceiptImage(item.bill)
  }

  const handleSendAll = async () => {
    const targets = unsentItems.length > 0 ? unsentItems : queueItems
    if (targets.length === 0) return

    const header = `TỔNG HỢP PHIẾU THU TIỀN TRỌ — ${periodLabel.toUpperCase()} (${targets.length} phòng)\n================================`
    const body = targets
      .map((item, idx) => {
        const roomClean = item.bill.roomNumber.replace(/[^\d]/g, '') || '101'
        const paymentCode = `HD${roomClean}T${item.bill.month}B${item.bill.id}`
        const qrSection = bankingInfo?.bankAccount
          ? `\nQR thanh toán: https://img.vietqr.io/image/${bankingInfo.bankBin || '970422'}-${bankingInfo.bankAccount}-compact2.png?amount=${item.bill.totalAmount}&addInfo=${paymentCode}${bankingInfo.bankHolderName ? `&accountName=${encodeURIComponent(bankingInfo.bankHolderName)}` : ''} (CK: ${paymentCode})`
          : ''
        const waterLine =
          waterUnit === 'person' && item.bill.oldWaterMeter === 0
            ? `- Nước: ${formatVND(item.bill.waterAmount)}`
            : `- Nước (${item.bill.oldWaterMeter} -> ${item.bill.newWaterMeter} = ${item.bill.waterUsage} m3): ${formatVND(item.bill.waterAmount)}`
        return `${idx + 1}. ${item.bill.roomNumber} — ${item.contractName}${
          item.contractPhone ? ` (${item.contractPhone})` : ''
        }
- Tiền phòng: ${formatVND(item.bill.roomFee)}
- Điện (${item.bill.oldElectricMeter} -> ${item.bill.newElectricMeter} = ${item.bill.electricUsage} kWh): ${formatVND(item.bill.electricAmount)}
${waterLine}${
          item.bill.internetFee + item.bill.trashFee > 0
            ? `\n- Dịch vụ (Internet/Rác): ${formatVND(item.bill.internetFee + item.bill.trashFee)}`
            : ''
        }${
          item.bill.otherFee && item.bill.otherFee > 0
            ? `\n- Phụ phí: ${formatVND(item.bill.otherFee)}`
            : ''
        }
=> TỔNG: ${formatVND(item.bill.totalAmount)} | Hạn: ${item.bill.dueDate}${qrSection}`
      })
      .join('\n--------------------------------\n')

    const fullMessage = `${header}\n${body}`

    try {
      await Clipboard.setStringAsync(fullMessage)
    } catch {
      // ignore
    }

    setSentIds((prev) => {
      const next = new Set(prev)
      targets.forEach((t) => next.add(t.bill.id))
      return next
    })

    Share.share({
      message: fullMessage,
      title: `Phiếu thu tiền trọ ${periodLabel}`,
    }).catch(() => {
      onShowToast?.('Đã sao chép toàn bộ danh sách bill vào bộ nhớ tạm!')
    })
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
        <View style={styles.sheet}>
          {/* Header */}
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>Gửi bill tổng qua Zalo</Text>
              <Text style={styles.subtitle}>
                {periodLabel} • Gửi tới khách đứng tên hợp đồng
              </Text>
            </View>
            <TouchableOpacity
              style={styles.closeBtn}
              onPress={onClose}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <Text style={styles.closeBtnText}>✕</Text>
            </TouchableOpacity>
          </View>

          {/* Filter & Progress */}
          <View style={styles.topControls}>
            <View style={styles.segmentedBar}>
              <TouchableOpacity
                style={[styles.segTab, scope === 'unpaid' && styles.segTabActive]}
                onPress={() => setScope('unpaid')}
                activeOpacity={0.7}
              >
                <Text style={[styles.segText, scope === 'unpaid' && styles.segTextActive]}>
                  Chưa thanh toán ({unpaidCount})
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.segTab, scope === 'all' && styles.segTabActive]}
                onPress={() => setScope('all')}
                activeOpacity={0.7}
              >
                <Text style={[styles.segText, scope === 'all' && styles.segTextActive]}>
                  Tất cả ({enrichedBills.length})
                </Text>
              </TouchableOpacity>
            </View>

            <View style={styles.progressRow}>
              <Text style={styles.progressLabel}>Tiến độ gửi</Text>
              <Text style={styles.progressCount}>
                {sentCount} / {queueItems.length} phòng ({progressPct}%)
              </Text>
            </View>
            <View style={styles.progressTrack}>
              <View style={[styles.progressFill, { width: `${progressPct}%` }]} />
            </View>
          </View>

          {/* Queue List */}
          <ScrollView
            style={styles.listScroll}
            contentContainerStyle={styles.listContent}
            showsVerticalScrollIndicator={false}
          >
            {queueItems.length === 0 ? (
              <View style={styles.emptyBox}>
                <Text style={styles.emptyTitle}>Không có hóa đơn cần gửi</Text>
                <Text style={styles.emptySub}>
                  {scope === 'unpaid'
                    ? 'Tất cả hóa đơn trong kỳ này đã được thanh toán.'
                    : 'Chưa có hóa đơn nào trong kỳ đang chọn.'}
                </Text>
              </View>
            ) : (
              queueItems.map((item) => {
                const isSent = sentIds.has(item.bill.id)
                const missingPhone = item.cleanPhone.length < 8

                return (
                  <View
                    key={item.bill.id}
                    style={[styles.rowCard, isSent && styles.rowCardSent]}
                  >
                    <View style={styles.rowTop}>
                      <View style={styles.rowInfo}>
                        <View style={styles.roomLine}>
                          <Text style={styles.roomNumber}>{item.bill.roomNumber}</Text>
                          <View
                            style={[
                              styles.statusPill,
                              isSent ? styles.pillSent : styles.pillPending,
                            ]}
                          >
                            <Text
                              style={[
                                styles.statusPillText,
                                isSent ? styles.pillTextSent : styles.pillTextPending,
                              ]}
                            >
                              {isSent ? 'ĐÃ GỬI' : 'CHỜ GỬI'}
                            </Text>
                          </View>
                        </View>
                        <Text style={styles.tenantMeta} numberOfLines={1}>
                          {item.contractName} •{' '}
                          <Text style={missingPhone ? styles.missingPhoneText : undefined}>
                            {item.contractPhone || 'Thiếu SĐT hợp đồng'}
                          </Text>
                        </Text>
                      </View>

                      <Text style={styles.amountText}>{formatVND(item.bill.totalAmount)}</Text>
                    </View>

                    <View style={styles.rowActions}>
                      <TouchableOpacity
                        style={[
                          styles.zaloBtn,
                          isSent && styles.zaloBtnSent,
                          missingPhone && styles.btnDisabled,
                        ]}
                        onPress={() => handleOpenZaloForItem(item)}
                        disabled={missingPhone}
                        activeOpacity={0.8}
                      >
                        <Text
                          style={[
                            styles.zaloBtnText,
                            isSent && styles.zaloBtnTextSent,
                          ]}
                        >
                          Mở Zalo
                        </Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={styles.imgBtn}
                        onPress={() => handleOpenImageForItem(item)}
                        activeOpacity={0.8}
                      >
                        <Text style={styles.imgBtnText}>Gửi QR</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                )
              })
            )}
          </ScrollView>

          {/* Footer: Gửi toàn bộ */}
          <View style={styles.footer}>
            <TouchableOpacity style={styles.closeFooterBtn} onPress={onClose} activeOpacity={0.8}>
              <Text style={styles.closeFooterText}>Đóng</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.nextBtn,
                queueItems.length === 0 && styles.btnDisabled,
                queueItems.length > 0 && unsentItems.length === 0 && styles.nextBtnDone,
              ]}
              onPress={handleSendAll}
              disabled={queueItems.length === 0}
              activeOpacity={0.8}
            >
              <Text style={styles.nextBtnText} numberOfLines={1}>
                {queueItems.length === 0
                  ? 'Không có hóa đơn'
                  : unsentItems.length > 0
                    ? `Gửi toàn bộ (${unsentItems.length} phòng)`
                    : `Gửi lại toàn bộ (${queueItems.length} phòng)`}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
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
  sheet: {
    backgroundColor: '#f8fafc',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    height: '88%',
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
  topControls: {
    backgroundColor: '#ffffff',
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  segmentedBar: {
    flexDirection: 'row',
    backgroundColor: '#f1f5f9',
    borderRadius: 9,
    padding: 2,
    marginBottom: 10,
  },
  segTab: {
    flex: 1,
    paddingVertical: 6,
    alignItems: 'center',
    borderRadius: 7,
  },
  segTabActive: {
    backgroundColor: '#ffffff',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  segText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#64748b',
  },
  segTextActive: {
    color: '#0f172a',
    fontWeight: '700',
  },
  progressRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 5,
  },
  progressLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748b',
  },
  progressCount: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#0f172a',
  },
  progressTrack: {
    height: 5,
    borderRadius: 3,
    backgroundColor: '#e2e8f0',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#059669',
    borderRadius: 3,
  },
  listScroll: {
    flex: 1,
  },
  listContent: {
    padding: 14,
    paddingBottom: 20,
    gap: 8,
  },
  emptyBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
    paddingHorizontal: 20,
  },
  emptyTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#475569',
    marginBottom: 4,
  },
  emptySub: {
    fontSize: 12,
    color: '#94a3b8',
    textAlign: 'center',
  },
  rowCard: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  rowCardSent: {
    backgroundColor: '#f8fafc',
    borderColor: '#cbd5e1',
  },
  rowTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 8,
  },
  rowInfo: {
    flex: 1,
    paddingRight: 8,
  },
  roomLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 2,
  },
  roomNumber: {
    fontSize: 14.5,
    fontWeight: '800',
    color: '#0f172a',
  },
  statusPill: {
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 4,
  },
  pillSent: {
    backgroundColor: '#ecfdf5',
  },
  pillPending: {
    backgroundColor: '#f1f5f9',
  },
  statusPillText: {
    fontSize: 9,
    fontWeight: '800',
  },
  pillTextSent: {
    color: '#059669',
  },
  pillTextPending: {
    color: '#64748b',
  },
  tenantMeta: {
    fontSize: 11.5,
    color: '#475569',
  },
  missingPhoneText: {
    color: '#dc2626',
    fontWeight: '600',
  },
  amountText: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#0f172a',
  },
  rowActions: {
    flexDirection: 'row',
    gap: 8,
  },
  zaloBtn: {
    flex: 1.5,
    backgroundColor: '#0f172a',
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zaloBtnSent: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  zaloBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#ffffff',
  },
  zaloBtnTextSent: {
    color: '#334155',
  },
  imgBtn: {
    flex: 1,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  imgBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  btnDisabled: {
    opacity: 0.4,
  },
  footer: {
    flexDirection: 'row',
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: Platform.OS === 'ios' ? 24 : 14,
    backgroundColor: '#ffffff',
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
    gap: 10,
  },
  closeFooterBtn: {
    flex: 0.8,
    backgroundColor: '#f1f5f9',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeFooterText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#64748b',
  },
  nextBtn: {
    flex: 2.2,
    backgroundColor: '#0f172a',
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nextBtnDone: {
    backgroundColor: '#059669',
  },
  nextBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#ffffff',
  },
})
