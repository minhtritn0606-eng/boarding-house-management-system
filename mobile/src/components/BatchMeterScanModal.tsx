import React, { useState } from 'react'
import {
  View,
  Text,
  Modal,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Image,
  TextInput,
  ActivityIndicator,
  Alert,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import * as ImagePicker from 'expo-image-picker'
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator'
import { mobileBillApi } from '../services/api'

const MAX_PHOTOS = 30
const MAX_IMAGE_LONG_EDGE = 1280
const JPEG_COMPRESS_QUALITY = 0.72
const MAX_BATCH_PAYLOAD_BYTES = 42 * 1024 * 1024

export interface ScanRoomTarget {
  id: number | string
  roomNumber: string
  oldElectric: number
}

interface QueuedPhoto {
  id: string
  uri: string
  base64: string
  sizeBytes: number
}

interface ReviewedMeterRow {
  index: number
  photoUri: string
  selectedRoomId: string | number | null
  readingInput: string
  detectedRoomCode: string
  roomConfidence: number
  readingConfidence: number
  roomCrop: string
  meterCrop: string
  warnings: string[]
  status: 'matched' | 'warning' | 'needs_review'
}

interface ScanSummary {
  total: number
  matchedCount: number
  processingMs?: number
  modelVersion?: string
}

function formatDuration(ms?: number): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return ''
  if (ms < 1000) return `${Math.round(ms)} ms`
  return `${(ms / 1000).toFixed(1).replace('.', ',')} giây`
}

function formatPayloadSize(bytes: number): string {
  if (bytes <= 0) return '0 KB'
  const mb = bytes / (1024 * 1024)
  if (mb >= 1) return `${mb.toFixed(1).replace('.', ',')} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

async function prepareMeterPhoto(asset: ImagePicker.ImagePickerAsset): Promise<QueuedPhoto | null> {
  let context: ReturnType<typeof ImageManipulator.manipulate> | null = null
  let rendered: Awaited<ReturnType<ReturnType<typeof ImageManipulator.manipulate>['renderAsync']>> | null = null
  try {
    context = ImageManipulator.manipulate(asset.uri)
    const width = Number(asset.width) || 0
    const height = Number(asset.height) || 0

    if (width > 0 && height > 0) {
      if (Math.max(width, height) > MAX_IMAGE_LONG_EDGE) {
        if (width >= height) {
          context.resize({ width: MAX_IMAGE_LONG_EDGE })
        } else {
          context.resize({ height: MAX_IMAGE_LONG_EDGE })
        }
      }
    } else {
      context.resize({ width: MAX_IMAGE_LONG_EDGE })
    }

    rendered = await context.renderAsync()
    const saved = await rendered.saveAsync({
      compress: JPEG_COMPRESS_QUALITY,
      format: SaveFormat.JPEG,
      base64: true,
    })

    if (saved.base64) {
      const dataUrl = `data:image/jpeg;base64,${saved.base64}`
      return {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        uri: saved.uri || asset.uri,
        base64: dataUrl,
        sizeBytes: dataUrl.length,
      }
    }
  } catch {
    // Fallback sang base64 gốc nếu thiết bị không hỗ trợ xử lý nén ảnh
  } finally {
    // Giải phóng native bitmap handle ngay lập tức để tránh rò rỉ RAM (OOM) khi quét batch 20–30 ảnh
    try {
      rendered?.release?.()
    } catch { }
    try {
      context?.release?.()
    } catch { }
  }

  if (!asset.base64) return null
  const fallbackUrl = `data:image/jpeg;base64,${asset.base64}`
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    uri: asset.uri,
    base64: fallbackUrl,
    sizeBytes: fallbackUrl.length,
  }
}

interface BatchMeterScanModalProps {
  visible: boolean
  rooms: ScanRoomTarget[]
  onClose: () => void
  onApplyReadings: (entries: Array<{ roomId: string | number; roomNumber: string; newElectric: string }>) => void
}

export default function BatchMeterScanModal({
  visible,
  rooms,
  onClose,
  onApplyReadings,
}: BatchMeterScanModalProps) {
  const [photos, setPhotos] = useState<QueuedPhoto[]>([])
  const [preparingPhotos, setPreparingPhotos] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [reviewedRows, setReviewedRows] = useState<ReviewedMeterRow[]>([])
  const [scanSummary, setScanSummary] = useState<ScanSummary | null>(null)
  const [noticeBanner, setNoticeBanner] = useState<string | null>(null)

  const totalPayloadBytes = photos.reduce((sum, p) => sum + p.sizeBytes, 0)
  const isBusy = scanning || preparingPhotos

  const resetAndClose = () => {
    if (isBusy) return
    setPhotos([])
    setReviewedRows([])
    setScanSummary(null)
    setNoticeBanner(null)
    onClose()
  }

  const pickMultipleFromGallery = async () => {
    const remainingSlots = MAX_PHOTOS - photos.length
    if (remainingSlots <= 0) {
      Alert.alert('Đã đủ số lượng', `Mỗi đợt quét hỗ trợ tối đa ${MAX_PHOTOS} ảnh công tơ.`)
      return
    }
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync()
    if (!perm.granted) {
      Alert.alert('Cần quyền truy cập ảnh', 'Vui lòng cấp quyền thư viện ảnh để chọn nhiều ảnh công tơ.')
      return
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      selectionLimit: remainingSlots,
      quality: 0.85,
      base64: false,
    })
    if (res.canceled || !res.assets?.length) return

    setPreparingPhotos(true)
    try {
      const prepared: QueuedPhoto[] = []
      const selected = res.assets.slice(0, remainingSlots)
      for (const asset of selected) {
        const item = await prepareMeterPhoto(asset)
        if (item) prepared.push(item)
      }
      if (prepared.length > 0) {
        setPhotos((prev) => [...prev, ...prepared].slice(0, MAX_PHOTOS))
      }
    } finally {
      setPreparingPhotos(false)
    }
  }

  const takePhotoWithCamera = async () => {
    if (photos.length >= MAX_PHOTOS) {
      Alert.alert('Đã đủ số lượng', `Mỗi đợt quét hỗ trợ tối đa ${MAX_PHOTOS} ảnh công tơ.`)
      return
    }
    const perm = await ImagePicker.requestCameraPermissionsAsync()
    if (!perm.granted) {
      Alert.alert('Cần quyền Camera', 'Vui lòng cấp quyền Camera để chụp ảnh công tơ điện.')
      return
    }
    const res = await ImagePicker.launchCameraAsync({
      quality: 0.85,
      base64: false,
    })
    if (res.canceled || !res.assets?.[0]) return

    setPreparingPhotos(true)
    try {
      const item = await prepareMeterPhoto(res.assets[0])
      if (item) {
        setPhotos((prev) => [...prev, item].slice(0, MAX_PHOTOS))
      }
    } finally {
      setPreparingPhotos(false)
    }
  }

  const handleRunAiScan = async () => {
    if (photos.length === 0 || isBusy) return
    if (totalPayloadBytes > MAX_BATCH_PAYLOAD_BYTES) {
      Alert.alert(
        'Dung lượng ảnh quá lớn',
        'Tổng dung lượng ảnh vượt giới hạn cho phép. Vui lòng bớt số lượng ảnh trong đợt quét này.'
      )
      return
    }
    setScanning(true)
    setNoticeBanner(null)
    try {
      const response = await mobileBillApi.batchScanMeters({
        images: photos.map((p) => p.base64),
        rooms: rooms.map((r) => ({
          id: r.id,
          roomNumber: r.roomNumber,
          oldElectric: Number(r.oldElectric) || 0,
        })),
      })

      if (!response.modelsReady) {
        setNoticeBanner(
          response.message ||
            'Chưa sẵn sàng mô hình AI (meter_region.onnx + PaddleOCR). Bạn vẫn có thể chọn phòng và nhập số điện nhanh ngay bên dưới.'
        )
      }

      const mapped: ReviewedMeterRow[] = (response.results || []).map((item, idx) => ({
        index: idx,
        photoUri: photos[item.index]?.uri || photos[idx]?.uri || '',
        selectedRoomId: item.matchedRoomId,
        readingInput: item.detectedReading !== null && item.detectedReading !== undefined ? String(item.detectedReading) : '',
        detectedRoomCode: item.detectedRoomCode || '',
        roomConfidence: item.roomConfidence || 0,
        readingConfidence: item.readingConfidence || 0,
        roomCrop: item.roomCrop || '',
        meterCrop: item.meterCrop || '',
        warnings: item.warnings || [],
        status: item.status || 'needs_review',
      }))

      const totalCount = typeof response.total === 'number' ? response.total : mapped.length
      const matchedCount = mapped.filter((row) => row.selectedRoomId !== null && row.selectedRoomId !== undefined).length
      setScanSummary({
        total: totalCount,
        matchedCount,
        processingMs: response.processingMs,
        modelVersion: response.modelVersion,
      })
      setReviewedRows(mapped)
    } catch (err: any) {
      Alert.alert('Không thể quét ảnh', err?.message || 'Vui lòng kiểm tra kết nối máy chủ.')
    } finally {
      setScanning(false)
    }
  }

  const updateRowRoom = (rowIndex: number, roomId: string | number) => {
    setReviewedRows((prev) =>
      prev.map((row) => (row.index === rowIndex ? { ...row, selectedRoomId: roomId } : row))
    )
  }

  const updateRowReading = (rowIndex: number, val: string) => {
    const digits = val.replace(/[^0-9]/g, '')
    setReviewedRows((prev) =>
      prev.map((row) => (row.index === rowIndex ? { ...row, readingInput: digits } : row))
    )
  }

  const validEntries = reviewedRows
    .map((row) => {
      const room = rooms.find((r) => String(r.id) === String(row.selectedRoomId))
      if (!room || !row.readingInput.trim()) return null
      return {
        roomId: room.id,
        roomNumber: room.roomNumber,
        newElectric: row.readingInput.trim(),
      }
    })
    .filter((e): e is NonNullable<typeof e> => Boolean(e))

  const handleApply = () => {
    if (validEntries.length === 0) {
      Alert.alert('Chưa có dữ liệu hợp lệ', 'Vui lòng chọn phòng và nhập chỉ số điện cho ít nhất 1 ảnh.')
      return
    }
    onApplyReadings(validEntries)
    setPhotos([])
    setReviewedRows([])
    setScanSummary(null)
    setNoticeBanner(null)
    onClose()
  }

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={resetAndClose}>
      <SafeAreaView style={styles.overlay}>
        <View style={styles.card}>
          {/* Header */}
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>Quét ảnh công tơ điện AI</Text>
              <Text style={styles.subtitle}>
                Đọc số phòng viết tay & chỉ số điện hàng loạt (tối đa 30 ảnh)
              </Text>
            </View>
            <TouchableOpacity style={styles.closeBtn} onPress={resetAndClose} disabled={isBusy}>
              <Text style={styles.closeBtnText}>✕</Text>
            </TouchableOpacity>
          </View>

          {reviewedRows.length === 0 ? (
            /* BƯỚC 1: CHỌN / CHỤP NHIỀU ẢNH CÔNG TƠ */
            <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
              <View style={styles.tipBox}>
                <Text style={styles.tipTitle}>Mẹo chụp để AI đọc chính xác nhất</Text>
                <Text style={styles.tipText}>
                  Chụp rõ cả số phòng viết tay bằng bút lông và dãy số công tơ điện trong cùng 1 khung hình, tránh lóa đèn flash.
                </Text>
              </View>

              <View style={styles.pickRow}>
                <TouchableOpacity
                  style={[styles.pickBtn, styles.pickBtnPrimary, isBusy && styles.btnDisabled]}
                  onPress={pickMultipleFromGallery}
                  disabled={isBusy}
                >
                  <Text style={styles.pickBtnPrimaryText}>
                    {preparingPhotos ? 'Đang xử lý ảnh...' : 'Chọn nhiều ảnh'}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.pickBtn, isBusy && styles.btnDisabled]}
                  onPress={takePhotoWithCamera}
                  disabled={isBusy}
                >
                  <Text style={styles.pickBtnText}>Chụp công tơ</Text>
                </TouchableOpacity>
              </View>

              {photos.length > 0 && (
                <View style={styles.queueSection}>
                  <View style={styles.queueHeader}>
                    <Text style={styles.queueCount}>
                      Đã chọn {photos.length} ảnh ({formatPayloadSize(totalPayloadBytes)})
                    </Text>
                    <TouchableOpacity onPress={() => setPhotos([])} disabled={isBusy}>
                      <Text style={styles.clearLink}>Xóa tất cả</Text>
                    </TouchableOpacity>
                  </View>

                  <View style={styles.thumbGrid}>
                    {photos.map((p) => (
                      <View key={p.id} style={styles.thumbItem}>
                        <Image source={{ uri: p.uri }} style={styles.thumbImg} />
                        <TouchableOpacity
                          style={styles.thumbRemove}
                          onPress={() => setPhotos((prev) => prev.filter((x) => x.id !== p.id))}
                          disabled={isBusy}
                        >
                          <Text style={styles.thumbRemoveText}>✕</Text>
                        </TouchableOpacity>
                      </View>
                    ))}
                  </View>
                </View>
              )}
            </ScrollView>
          ) : (
            /* BƯỚC 2: KIỂM TRA & CHỈNH NHANH KẾT QUẢ AI */
            <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
              {scanSummary && (
                <View style={styles.summaryBox}>
                  <Text style={styles.summaryMainText}>
                    {formatDuration(scanSummary.processingMs)
                      ? `Xử lý ${scanSummary.total} ảnh trong ${formatDuration(scanSummary.processingMs)}`
                      : `Đã xử lý ${scanSummary.total} ảnh`}{' '}
                    · Khớp {scanSummary.matchedCount}/{scanSummary.total} phòng
                  </Text>
                  {scanSummary.modelVersion ? (
                    <Text style={styles.summarySubText} numberOfLines={2}>
                      {scanSummary.modelVersion}
                    </Text>
                  ) : null}
                </View>
              )}

              {noticeBanner && (
                <View style={styles.noticeBox}>
                  <Text style={styles.noticeText}>{noticeBanner}</Text>
                </View>
              )}

              {reviewedRows.map((row) => {
                const matchedRoom = rooms.find((r) => String(r.id) === String(row.selectedRoomId))
                const oldVal = matchedRoom ? Number(matchedRoom.oldElectric) || 0 : 0
                const newVal = row.readingInput ? Number(row.readingInput) : null
                const usedKwh = newVal !== null && matchedRoom ? newVal - oldVal : null
                const isInvalidDelta = usedKwh !== null && usedKwh < 0

                return (
                  <View key={row.index} style={styles.reviewCard}>
                    <View style={styles.reviewTop}>
                      {Boolean(row.photoUri) && (
                        <Image source={{ uri: row.photoUri }} style={styles.reviewPhoto} />
                      )}
                      <View style={{ flex: 1 }}>
                        <View style={styles.reviewBadgeRow}>
                          <Text style={styles.reviewIndex}>Ảnh #{row.index + 1}</Text>
                          {row.readingConfidence > 0 && (
                            <Text style={styles.confBadge}>
                              Tin cậy {Math.round(row.readingConfidence * 100)}%
                            </Text>
                          )}
                        </View>

                        {Boolean(row.roomCrop || row.meterCrop) && (
                          <View style={styles.cropRow}>
                            {row.roomCrop ? (
                              <Image source={{ uri: row.roomCrop }} style={styles.cropImg} />
                            ) : null}
                            {row.meterCrop ? (
                              <Image source={{ uri: row.meterCrop }} style={styles.cropImg} />
                            ) : null}
                          </View>
                        )}

                        <Text style={styles.fieldLabel}>Chọn phòng khớp:</Text>
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.roomChipScroll}>
                          {rooms.map((r) => {
                            const active = String(r.id) === String(row.selectedRoomId)
                            const chipLabel = /^P\./i.test(String(r.roomNumber || '').trim())
                              ? r.roomNumber
                              : `P.${r.roomNumber}`
                            return (
                              <TouchableOpacity
                                key={String(r.id)}
                                style={[styles.roomChip, active && styles.roomChipActive]}
                                onPress={() => updateRowRoom(row.index, r.id)}
                              >
                                <Text style={[styles.roomChipText, active && styles.roomChipTextActive]}>
                                  {chipLabel}
                                </Text>
                              </TouchableOpacity>
                            )
                          })}
                        </ScrollView>
                      </View>
                    </View>

                    <View style={styles.readingRow}>
                      <View style={styles.readingCol}>
                        <Text style={styles.fieldLabel}>Chỉ số cũ</Text>
                        <Text style={styles.oldReadingVal}>{matchedRoom ? oldVal : '—'}</Text>
                      </View>

                      <View style={[styles.readingCol, { flex: 1.5 }]}>
                        <Text style={styles.fieldLabel}>Chỉ số điện mới (kWh)</Text>
                        <TextInput
                          style={[styles.readingInput, isInvalidDelta && styles.readingInputError]}
                          keyboardType="number-pad"
                          placeholder="Nhập số điện..."
                          value={row.readingInput}
                          onChangeText={(txt) => updateRowReading(row.index, txt)}
                        />
                      </View>

                      <View style={styles.readingCol}>
                        <Text style={styles.fieldLabel}>Tiêu thụ</Text>
                        <Text style={[styles.deltaVal, isInvalidDelta && { color: '#dc2626' }]}>
                          {usedKwh !== null ? `${usedKwh} kWh` : '—'}
                        </Text>
                      </View>
                    </View>

                    {row.warnings.length > 0 && (
                      <View style={styles.warnBox}>
                        {row.warnings.map((w, i) => (
                          <Text key={i} style={styles.warnText}>
                            • {w}
                          </Text>
                        ))}
                      </View>
                    )}
                  </View>
                )
              })}
            </ScrollView>
          )}

          {/* Footer */}
          <View style={styles.footer}>
            {reviewedRows.length === 0 ? (
              <>
                <TouchableOpacity style={styles.cancelBtn} onPress={resetAndClose} disabled={isBusy}>
                  <Text style={styles.cancelBtnText}>Đóng</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.primaryBtn, (photos.length === 0 || isBusy) && styles.btnDisabled]}
                  disabled={photos.length === 0 || isBusy}
                  onPress={handleRunAiScan}
                >
                  {scanning ? (
                    <ActivityIndicator size="small" color="#ffffff" />
                  ) : (
                    <Text style={styles.primaryBtnText}>Quét AI ({photos.length} ảnh)</Text>
                  )}
                </TouchableOpacity>
              </>
            ) : (
              <>
                <TouchableOpacity
                  style={styles.cancelBtn}
                  onPress={() => {
                    setReviewedRows([])
                    setScanSummary(null)
                    setNoticeBanner(null)
                  }}
                >
                  <Text style={styles.cancelBtnText}>Chọn lại ảnh</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.primaryBtn, validEntries.length === 0 && styles.btnDisabled]}
                  disabled={validEntries.length === 0}
                  onPress={handleApply}
                >
                  <Text style={styles.primaryBtnText}>
                    Điền vào bảng ({validEntries.length} phòng)
                  </Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        </View>
      </SafeAreaView>
    </Modal>
  )
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'flex-end',
  },
  card: {
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '90%',
    minHeight: '62%',
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  title: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0f172a',
  },
  subtitle: {
    fontSize: 12,
    color: '#64748b',
    marginTop: 2,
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
    fontWeight: '700',
    color: '#475569',
  },
  body: {
    flex: 1,
  },
  bodyContent: {
    padding: 16,
    gap: 14,
  },
  tipBox: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    padding: 12,
  },
  tipTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: 4,
  },
  tipText: {
    fontSize: 12,
    color: '#475569',
    lineHeight: 18,
  },
  pickRow: {
    flexDirection: 'row',
    gap: 10,
  },
  pickBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: '#ffffff',
    alignItems: 'center',
  },
  pickBtnPrimary: {
    backgroundColor: '#2563eb',
    borderColor: '#2563eb',
  },
  pickBtnPrimaryText: {
    color: '#ffffff',
    fontWeight: '700',
    fontSize: 13,
  },
  pickBtnText: {
    color: '#0f172a',
    fontWeight: '700',
    fontSize: 13,
  },
  queueSection: {
    gap: 10,
  },
  queueHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  queueCount: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0f172a',
  },
  clearLink: {
    fontSize: 12,
    fontWeight: '600',
    color: '#dc2626',
  },
  thumbGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  thumbItem: {
    width: 82,
    height: 82,
    borderRadius: 10,
    position: 'relative',
  },
  thumbImg: {
    width: '100%',
    height: '100%',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  thumbRemove: {
    position: 'absolute',
    top: -6,
    right: -6,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#dc2626',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbRemoveText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '700',
  },
  summaryBox: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 3,
  },
  summaryMainText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0f172a',
  },
  summarySubText: {
    fontSize: 11,
    color: '#64748b',
    lineHeight: 16,
  },
  noticeBox: {
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
    borderRadius: 10,
    padding: 11,
  },
  noticeText: {
    fontSize: 12,
    color: '#92400e',
    lineHeight: 17,
  },
  reviewCard: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    padding: 12,
    gap: 10,
  },
  reviewTop: {
    flexDirection: 'row',
    gap: 12,
  },
  reviewPhoto: {
    width: 72,
    height: 92,
    borderRadius: 8,
    backgroundColor: '#f1f5f9',
  },
  reviewBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  reviewIndex: {
    fontSize: 13,
    fontWeight: '800',
    color: '#0f172a',
  },
  confBadge: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1d4ed8',
    backgroundColor: '#eff6ff',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  cropRow: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 6,
  },
  cropImg: {
    width: 68,
    height: 28,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  fieldLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748b',
    marginBottom: 4,
  },
  roomChipScroll: {
    maxHeight: 34,
  },
  roomChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: '#ffffff',
    marginRight: 6,
  },
  roomChipActive: {
    backgroundColor: '#2563eb',
    borderColor: '#2563eb',
  },
  roomChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#334155',
  },
  roomChipTextActive: {
    color: '#ffffff',
  },
  readingRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  readingCol: {
    flex: 1,
  },
  oldReadingVal: {
    fontSize: 14,
    fontWeight: '700',
    color: '#475569',
    paddingVertical: 8,
  },
  readingInput: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 14,
    fontWeight: '700',
    color: '#0f172a',
    backgroundColor: '#f8fafc',
  },
  readingInputError: {
    borderColor: '#dc2626',
    backgroundColor: '#fef2f2',
  },
  deltaVal: {
    fontSize: 13,
    fontWeight: '700',
    color: '#059669',
    paddingVertical: 8,
  },
  warnBox: {
    backgroundColor: '#fffbeb',
    borderRadius: 8,
    padding: 8,
    gap: 2,
  },
  warnText: {
    fontSize: 11,
    color: '#b45309',
  },
  footer: {
    flexDirection: 'row',
    gap: 10,
    padding: 14,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
    backgroundColor: '#ffffff',
  },
  cancelBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    alignItems: 'center',
  },
  cancelBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#475569',
  },
  primaryBtn: {
    flex: 1.8,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: '#2563eb',
    alignItems: 'center',
  },
  primaryBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#ffffff',
  },
  btnDisabled: {
    opacity: 0.55,
  },
})
