import React from 'react'
import { View, Text, StyleSheet, Platform } from 'react-native'

export type ToastVariant = 'success' | 'error' | 'info'

export interface InAppToastProps {
  message: string | null
  variant?: ToastVariant
}

function inferVariant(message: string): ToastVariant {
  const lower = message.toLowerCase()
  const errorKeywords = [
    'vui lòng',
    'không thể',
    'lỗi',
    'sai',
    'phải ',
    'không hợp lệ',
    'không trùng',
    'không khớp',
    'đã có hóa đơn',
    'không tìm thấy',
    'chưa thiết lập',
    'chưa có phòng',
    'chỉ được chọn',
    'thiếu',
    'thất bại',
    'bắt buộc',
    'không được',
  ]
  if (errorKeywords.some((k) => lower.includes(k))) {
    return 'error'
  }

  const successKeywords = [
    'thành công',
    'đã lưu',
    'đã cập nhật',
    'đã tạo',
    'đã xóa',
    'đã thu',
    'đã xác nhận',
    'đã chốt',
    'đã gửi',
    'đã sao chép',
    'đã thêm',
    'đã thanh lý',
    'đã trả phòng',
  ]
  if (successKeywords.some((k) => lower.includes(k))) {
    return 'success'
  }

  return 'info'
}

export default function InAppToast({ message, variant }: InAppToastProps) {
  if (!message) return null

  const resolvedVariant = variant || inferVariant(message)
  const palette =
    resolvedVariant === 'error'
      ? {
          bg: '#fef2f2',
          border: '#fecaca',
          accent: '#dc2626',
          text: '#991b1b',
        }
      : resolvedVariant === 'success'
        ? {
            bg: '#f0fdf4',
            border: '#bbf7d0',
            accent: '#059669',
            text: '#065f46',
          }
        : {
            bg: '#eff6ff',
            border: '#bfdbfe',
            accent: '#2563eb',
            text: '#1e3a8a',
          }

  return (
    <View
      style={[
        styles.inAppToast,
        {
          backgroundColor: palette.bg,
          borderColor: palette.border,
          borderLeftColor: palette.accent,
        },
      ]}
      pointerEvents="none"
    >
      <Text style={[styles.inAppToastText, { color: palette.text }]}>{message}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  inAppToast: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 54 : 40,
    left: 16,
    right: 16,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderLeftWidth: 4,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.16,
    shadowRadius: 12,
    elevation: 12,
    zIndex: 99999,
  },
  inAppToastText: {
    fontSize: 12.5,
    fontWeight: '700',
    textAlign: 'center',
    lineHeight: 18,
  },
})
