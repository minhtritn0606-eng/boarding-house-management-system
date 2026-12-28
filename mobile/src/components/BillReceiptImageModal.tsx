import React, { useEffect, useRef, useState } from 'react'
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ScrollView,
  Image,
  ActivityIndicator,
  Platform,
  Share,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import ViewShot from 'react-native-view-shot'
import * as Sharing from 'expo-sharing'
import { mobilePaymentApi } from '../services/api'
import type { BillItem } from '../types/bill'

interface BillReceiptImageModalProps {
  visible: boolean
  bill: BillItem | null
  houseName: string
  houseAddress?: string
  waterUnit?: 'm3' | 'person'
  onClose: () => void
  onShareTextFallback?: (bill: BillItem) => void
  onShowToast?: (msg: string) => void
}

interface QrData {
  qrUrl: string
  paymentCode: string
  banking: {
    bankName: string
    bankAccount: string
    bankHolderName: string
  }
}

const formatVND = (num: number) => `${(Number(num) || 0).toLocaleString('vi-VN')} đ`

export default function BillReceiptImageModal({
  visible,
  bill,
  houseName,
  houseAddress,
  waterUnit = 'm3',
  onClose,
  onShareTextFallback,
  onShowToast,
}: BillReceiptImageModalProps) {
  const viewShotRef = useRef<any>(null)
  const [qrData, setQrData] = useState<QrData | null>(null)
  const [isLoadingQr, setIsLoadingQr] = useState(false)
  const [isQrImageReady, setIsQrImageReady] = useState(false)
  const [isCapturing, setIsCapturing] = useState(false)

  useEffect(() => {
    if (!visible || !bill) return

    let active = true
    const roomClean = bill.roomNumber.replace(/[^\d]/g, '') || '101'
    const defaultCode = `HD${roomClean}T${bill.month}B${bill.id}`

    const loadQr = async () => {
      setIsLoadingQr(true)
      setIsQrImageReady(false)
      try {
        const res = await mobilePaymentApi.getBillQr(bill.id)
        if (!active) return
        if (res && res.qrUrl && res.banking?.bankAccount) {
          setQrData({
            qrUrl: res.qrUrl,
            paymentCode: res.paymentCode || defaultCode,
            banking: {
              bankName: res.banking.bankName || '',
              bankAccount: res.banking.bankAccount || '',
              bankHolderName: res.banking.bankHolderName || '',
            },
          })
        } else {
          setQrData(null)
          setIsQrImageReady(true)
        }
      } catch {
        if (!active) return
        setQrData(null)
        setIsQrImageReady(true)
      } finally {
        if (active) setIsLoadingQr(false)
      }
    }

    if (bill.status === 'paid') {
      setQrData(null)
      setIsLoadingQr(false)
      setIsQrImageReady(true)
    } else {
      loadQr()
    }

    return () => {
      active = false
    }
  }, [visible, bill])

  if (!bill) return null

  const isPaid = bill.status === 'paid'

  const handleShareAsImage = async () => {
    if (!viewShotRef.current || typeof viewShotRef.current.capture !== 'function') {
      onShowToast?.('Không thể chụp ảnh phiếu thu lúc này.')
      return
    }

    setIsCapturing(true)
    try {
      const uri = await viewShotRef.current.capture()
      if (!uri) {
        throw new Error('Không tạo được tệp hình ảnh')
      }

      const canShareFile = await Sharing.isAvailableAsync()
      if (canShareFile) {
        await Sharing.shareAsync(uri, {
          mimeType: 'image/png',
          dialogTitle: `Gửi phiếu thu ${bill.roomNumber} - Tháng ${bill.month}/${bill.year}`,
          UTI: 'public.png',
        })
      } else {
        await Share.share({
          url: uri,
          message: `Phiếu thu tiền trọ ${bill.roomNumber} - Tháng ${bill.month}/${bill.year}: ${formatVND(bill.totalAmount)}`,
        })
      }
    } catch (err: any) {
      onShowToast?.(err?.message || 'Không thể chia sẻ ảnh phiếu thu.')
    } finally {
      setIsCapturing(false)
    }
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
          {/* Top Modal Header */}
          <View style={styles.modalHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.modalTitle}>Phiếu thu hình ảnh</Text>
              <Text style={styles.modalSubtitle}>
                Xem trước & gửi trực tiếp qua Zalo cho khách thuê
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

          {/* Preview Scroll Area */}
          <ScrollView
            style={styles.previewScroll}
            contentContainerStyle={styles.previewScrollContent}
            showsVerticalScrollIndicator={false}
          >
            {/* Capturable Receipt Card */}
            <ViewShot
              ref={viewShotRef}
              options={{
                format: 'png',
                quality: 1,
                result: 'tmpfile',
              }}
              style={styles.viewShotWrapper}
            >
              <View style={styles.receiptCard}>
                {/* Receipt Header */}
                <View style={styles.receiptHeader}>
                  <View style={{ flex: 1, paddingRight: 10 }}>
                    <Text style={styles.receiptMainTitle}>PHIẾU THU TIỀN TRỌ</Text>
                    <Text style={styles.receiptPeriodSub}>
                      Kỳ thanh toán tháng {bill.month}/{bill.year}
                    </Text>
                  </View>

                  <View
                    style={[
                      styles.receiptStatusPill,
                      isPaid ? styles.receiptStatusPaid : styles.receiptStatusUnpaid,
                    ]}
                  >
                    <Text
                      style={[
                        styles.receiptStatusText,
                        isPaid ? styles.receiptStatusTextPaid : styles.receiptStatusTextUnpaid,
                      ]}
                    >
                      {isPaid ? 'ĐÃ THANH TOÁN' : 'CHỜ THANH TOÁN'}
                    </Text>
                  </View>
                </View>

                {/* Room & Tenant Strip */}
                <View style={styles.metaStrip}>
                  <View style={styles.metaLeft}>
                    <Text style={styles.metaLabel}>PHÒNG</Text>
                    <Text style={styles.metaRoom}>{bill.roomNumber}</Text>
                  </View>
                  <View style={styles.metaDivider} />
                  <View style={styles.metaRight}>
                    <Text style={styles.metaLabel}>KHÁCH THUÊ</Text>
                    <Text style={styles.metaTenant} numberOfLines={1}>
                      {bill.tenantName}
                    </Text>
                    {bill.tenantPhone ? (
                      <Text style={styles.metaPhone}>{bill.tenantPhone}</Text>
                    ) : null}
                  </View>
                </View>

                {/* Breakdown Table */}
                <View style={styles.tableBody}>
                  <View style={styles.tableRow}>
                    <View style={styles.tableColLeft}>
                      <Text style={styles.rowTitle}>Tiền phòng</Text>
                      <Text style={styles.rowSub}>Định kỳ tháng {bill.month}/{bill.year}</Text>
                    </View>
                    <Text style={styles.rowAmount}>{formatVND(bill.roomFee)}</Text>
                  </View>

                  <View style={styles.tableRow}>
                    <View style={styles.tableColLeft}>
                      <Text style={styles.rowTitle}>Điện sinh hoạt</Text>
                      <Text style={styles.rowSub}>
                        {bill.oldElectricMeter} → {bill.newElectricMeter} ({bill.electricUsage} kWh ×{' '}
                        {formatVND(bill.electricRate)})
                      </Text>
                    </View>
                    <Text style={styles.rowAmount}>{formatVND(bill.electricAmount)}</Text>
                  </View>

                  <View style={styles.tableRow}>
                    <View style={styles.tableColLeft}>
                      <Text style={styles.rowTitle}>Nước sinh hoạt</Text>
                      {!(waterUnit === 'person' && bill.oldWaterMeter === 0) && (
                        <Text style={styles.rowSub}>
                          {bill.oldWaterMeter} → {bill.newWaterMeter} ({bill.waterUsage} m³ ×{' '}
                          {formatVND(bill.waterRate)})
                        </Text>
                      )}
                    </View>
                    <Text style={styles.rowAmount}>{formatVND(bill.waterAmount)}</Text>
                  </View>

                  {bill.internetFee > 0 && (
                    <View style={styles.tableRow}>
                      <View style={styles.tableColLeft}>
                        <Text style={styles.rowTitle}>Internet / Wifi</Text>
                      </View>
                      <Text style={styles.rowAmount}>{formatVND(bill.internetFee)}</Text>
                    </View>
                  )}

                  {bill.trashFee > 0 && (
                    <View style={styles.tableRow}>
                      <View style={styles.tableColLeft}>
                        <Text style={styles.rowTitle}>Vệ sinh & Rác</Text>
                      </View>
                      <Text style={styles.rowAmount}>{formatVND(bill.trashFee)}</Text>
                    </View>
                  )}

                  {Boolean(bill.otherFee && bill.otherFee > 0) && (
                    <View style={styles.tableRow}>
                      <View style={styles.tableColLeft}>
                        <Text style={styles.rowTitle}>Phụ phí phát sinh</Text>
                        {bill.otherFeeNote ? (
                          <Text style={styles.rowSub}>{bill.otherFeeNote}</Text>
                        ) : null}
                      </View>
                      <Text style={styles.rowAmount}>{formatVND(bill.otherFee || 0)}</Text>
                    </View>
                  )}
                </View>

                {/* Grand Total Box */}
                <View style={styles.totalBox}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.totalLabel}>TỔNG THANH TOÁN</Text>
                    <Text style={styles.totalDateNote}>
                      {isPaid
                        ? `Đã thu: ${bill.paidDate || 'Hôm nay'} (${bill.paymentMethod === 'cash' ? 'Tiền mặt' : 'Chuyển khoản'})`
                        : `Hạn nộp: ${bill.dueDate}`}
                    </Text>
                  </View>
                  <Text style={[styles.totalValue, isPaid && { color: '#059669' }]}>
                    {formatVND(bill.totalAmount)}
                  </Text>
                </View>

                {/* VietQR Section (for Unpaid Bills) or Paid Confirmation */}
                {!isPaid ? (
                  isLoadingQr ? (
                    <View style={styles.qrSection}>
                      <ActivityIndicator size="small" color="#0f172a" />
                    </View>
                  ) : qrData ? (
                    <View style={styles.qrSection}>
                      <Text style={styles.qrSectionKicker}>QUÉT MÃ VIETQR ĐỂ THANH TOÁN</Text>

                      <View style={styles.qrImageFrame}>
                        <Image
                          source={{ uri: qrData.qrUrl }}
                          style={styles.qrImage}
                          resizeMode="contain"
                          onLoadEnd={() => setIsQrImageReady(true)}
                          onError={() => setIsQrImageReady(true)}
                        />
                      </View>

                      <View style={styles.qrBankBox}>
                        <View style={styles.bankLine}>
                          <Text style={styles.bankLabel}>Ngân hàng</Text>
                          <Text style={styles.bankVal} numberOfLines={1}>
                            {qrData.banking.bankName || '—'}
                          </Text>
                        </View>
                        <View style={styles.bankLine}>
                          <Text style={styles.bankLabel}>Số tài khoản</Text>
                          <Text style={styles.bankValBold} numberOfLines={1}>
                            {qrData.banking.bankAccount || '—'}
                          </Text>
                        </View>
                        <View style={styles.bankLine}>
                          <Text style={styles.bankLabel}>Chủ tài khoản</Text>
                          <Text style={styles.bankVal} numberOfLines={1}>
                            {qrData.banking.bankHolderName || '—'}
                          </Text>
                        </View>
                        <View style={[styles.bankLine, styles.bankLineCode]}>
                          <Text style={styles.bankLabel}>Nội dung CK</Text>
                          <Text style={styles.paymentCodeVal} numberOfLines={1}>
                            {qrData.paymentCode}
                          </Text>
                        </View>
                      </View>
                    </View>
                  ) : (
                    <View style={styles.qrSection}>
                      <Text style={styles.bankLabel}>
                        Chưa thiết lập tài khoản ngân hàng (Cài đặt → Tài khoản ngân hàng).
                      </Text>
                    </View>
                  )
                ) : (
                  <View style={styles.paidStampBox}>
                    <Text style={styles.paidStampTitle}>ĐÃ HOÀN TẤT THANH TOÁN</Text>
                    <Text style={styles.paidStampSub}>
                      Cảm ơn quý khách đã thanh toán tiền phòng kỳ tháng {bill.month}/{bill.year}.
                    </Text>
                  </View>
                )}

                {/* Subtle Footer */}
                <View style={styles.receiptFooter}>
                  <Text style={styles.receiptFooterText}>
                    {isPaid
                      ? 'Biên lai điện tử lưu hành nội bộ.'
                      : 'Quý khách vui lòng kiểm tra thông tin và thanh toán đúng hạn.'}
                  </Text>
                </View>
              </View>
            </ViewShot>
          </ScrollView>

          {/* Bottom Actions */}
          <View style={styles.modalFooter}>
            {onShareTextFallback && (
              <TouchableOpacity
                style={styles.textFallbackBtn}
                onPress={() => onShareTextFallback(bill)}
                disabled={isCapturing}
                activeOpacity={0.8}
              >
                <Text style={styles.textFallbackBtnText}>Gửi văn bản</Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={[
                styles.shareImageBtn,
                (isCapturing || (!isPaid && (isLoadingQr || !isQrImageReady))) && { opacity: 0.65 },
              ]}
              onPress={handleShareAsImage}
              disabled={isCapturing || (!isPaid && (isLoadingQr || !isQrImageReady))}
              activeOpacity={0.8}
            >
              {isCapturing ? (
                <ActivityIndicator size="small" color="#ffffff" />
              ) : (
                <Text style={styles.shareImageBtnText}>
                  {!isPaid && !isQrImageReady
                    ? 'Đang tải mã QR...'
                    : 'Gửi ảnh qua Zalo / Chia sẻ'}
                </Text>
              )}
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
    backgroundColor: 'rgba(15, 23, 42, 0.78)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#f1f5f9',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '94%',
    overflow: 'hidden',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 12,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  modalTitle: {
    fontSize: 16.5,
    fontWeight: '800',
    color: '#0f172a',
    letterSpacing: -0.2,
  },
  modalSubtitle: {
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
  previewScroll: {
    flexGrow: 0,
  },
  previewScrollContent: {
    padding: 14,
    paddingBottom: 18,
  },
  viewShotWrapper: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    overflow: 'hidden',
  },
  receiptCard: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    overflow: 'hidden',
  },
  receiptHeader: {
    backgroundColor: '#0f172a',
    paddingHorizontal: 16,
    paddingVertical: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  receiptMainTitle: {
    fontSize: 15.5,
    fontWeight: '800',
    color: '#ffffff',
    letterSpacing: 0.4,
  },
  receiptPeriodSub: {
    fontSize: 11.5,
    color: '#94a3b8',
    marginTop: 2,
    fontWeight: '600',
  },
  receiptStatusPill: {
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 5,
  },
  receiptStatusPaid: {
    backgroundColor: 'rgba(16, 185, 129, 0.2)',
  },
  receiptStatusUnpaid: {
    backgroundColor: 'rgba(245, 158, 11, 0.2)',
  },
  receiptStatusText: {
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  receiptStatusTextPaid: {
    color: '#6ee7b7',
  },
  receiptStatusTextUnpaid: {
    color: '#fcd34d',
  },
  metaStrip: {
    flexDirection: 'row',
    backgroundColor: '#f8fafc',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
    alignItems: 'center',
  },
  metaLeft: {
    width: 96,
  },
  metaDivider: {
    width: 1,
    height: 30,
    backgroundColor: '#e2e8f0',
    marginHorizontal: 12,
  },
  metaRight: {
    flex: 1,
  },
  metaLabel: {
    fontSize: 9,
    fontWeight: '700',
    color: '#94a3b8',
    letterSpacing: 0.6,
    marginBottom: 2,
  },
  metaRoom: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0f172a',
  },
  metaTenant: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#0f172a',
  },
  metaPhone: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 1,
  },
  tableBody: {
    paddingHorizontal: 16,
    paddingVertical: 6,
  },
  tableRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  tableColLeft: {
    flex: 1,
    paddingRight: 10,
  },
  rowTitle: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#1e293b',
  },
  rowSub: {
    fontSize: 10.5,
    color: '#64748b',
    marginTop: 1.5,
  },
  rowAmount: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0f172a',
  },
  totalBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#f8fafc',
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: '#e2e8f0',
  },
  totalLabel: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#475569',
    letterSpacing: 0.5,
  },
  totalDateNote: {
    fontSize: 10.5,
    color: '#64748b',
    marginTop: 2,
  },
  totalValue: {
    fontSize: 19,
    fontWeight: '800',
    color: '#0f172a',
    letterSpacing: -0.3,
  },
  qrSection: {
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: '#ffffff',
  },
  qrImageFrame: {
    width: 220,
    height: 220,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 8,
    marginVertical: 10,
  },
  qrImage: {
    width: '100%',
    height: '100%',
  },
  qrSectionKicker: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#0f172a',
    letterSpacing: 0.6,
  },
  qrBankBox: {
    width: '100%',
    backgroundColor: '#f8fafc',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 5,
  },
  bankLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  bankLineCode: {
    paddingTop: 5,
    marginTop: 2,
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
  },
  bankLabel: {
    fontSize: 11,
    color: '#64748b',
    fontWeight: '500',
  },
  bankVal: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#1e293b',
    flex: 1,
    textAlign: 'right',
  },
  bankValBold: {
    fontSize: 12,
    fontWeight: '800',
    color: '#0f172a',
    flex: 1,
    textAlign: 'right',
  },
  paymentCodeVal: {
    fontSize: 12,
    fontWeight: '800',
    color: '#1d4ed8',
    flex: 1,
    textAlign: 'right',
  },
  paidStampBox: {
    margin: 14,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: '#ecfdf5',
    borderWidth: 1,
    borderColor: '#a7f3d0',
    alignItems: 'center',
  },
  paidStampTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#059669',
    letterSpacing: 0.6,
  },
  paidStampSub: {
    fontSize: 11,
    color: '#047857',
    marginTop: 3,
    textAlign: 'center',
  },
  receiptFooter: {
    paddingHorizontal: 16,
    paddingVertical: 9,
    backgroundColor: '#f8fafc',
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
    alignItems: 'center',
  },
  receiptFooterText: {
    fontSize: 10,
    color: '#94a3b8',
    fontWeight: '500',
  },
  modalFooter: {
    flexDirection: 'row',
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: Platform.OS === 'ios' ? 24 : 14,
    backgroundColor: '#ffffff',
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
    gap: 10,
  },
  textFallbackBtn: {
    flex: 1,
    backgroundColor: '#f1f5f9',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textFallbackBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#475569',
  },
  shareImageBtn: {
    flex: 2,
    backgroundColor: '#0f172a',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shareImageBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#ffffff',
  },
})
