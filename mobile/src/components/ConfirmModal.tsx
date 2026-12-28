import React from 'react'
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

export interface ConfirmModalProps {
  visible: boolean
  title: string
  message: string
  subMessage?: string
  confirmText?: string
  cancelText?: string
  confirmVariant?: 'danger' | 'primary' | 'warning'
  onConfirm: () => void
  onCancel: () => void
}

export default function ConfirmModal({
  visible,
  title,
  message,
  subMessage,
  confirmText = 'Xác nhận',
  cancelText = 'Hủy',
  confirmVariant = 'danger',
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  const getConfirmBtnBg = () => {
    switch (confirmVariant) {
      case 'danger':
        return '#dc2626'
      case 'warning':
        return '#d97706'
      case 'primary':
      default:
        return '#0f172a'
    }
  }

  return (
    <Modal
      visible={visible}
      animationType="none"
      transparent
      statusBarTranslucent
      onRequestClose={onCancel}
    >
      <SafeAreaView style={styles.dialogOverlay}>
        <View style={styles.dialogCard}>
          {/* Header */}
          <View style={styles.dialogHeader}>
            <Text style={styles.dialogTitle}>{title}</Text>
            <TouchableOpacity
              onPress={onCancel}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Text style={styles.dialogCloseText}>✕</Text>
            </TouchableOpacity>
          </View>

          {/* Body */}
          <View style={styles.dialogBody}>
            <Text style={styles.dialogDesc}>{message}</Text>
            {Boolean(subMessage) && (
              <Text style={styles.dialogSubDesc}>{subMessage}</Text>
            )}
          </View>

          {/* Footer Actions */}
          <View style={styles.dialogFooter}>
            <TouchableOpacity
              style={styles.dialogCancelBtn}
              onPress={onCancel}
              activeOpacity={0.8}
            >
              <Text style={styles.dialogCancelText}>{cancelText}</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.dialogConfirmBtn, { backgroundColor: getConfirmBtnBg() }]}
              onPress={onConfirm}
              activeOpacity={0.8}
            >
              <Text style={styles.dialogConfirmText}>{confirmText}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </SafeAreaView>
    </Modal>
  )
}

const styles = StyleSheet.create({
  dialogOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  dialogCard: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    width: '100%',
    maxWidth: 380,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.2,
    shadowRadius: 20,
    elevation: 10,
  },
  dialogHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 12,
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
    paddingHorizontal: 4,
  },
  dialogBody: {
    paddingHorizontal: 20,
    paddingVertical: 16,
  },
  dialogDesc: {
    fontSize: 13.5,
    color: '#334155',
    lineHeight: 20,
  },
  dialogSubDesc: {
    fontSize: 11.5,
    color: '#94a3b8',
    marginTop: 8,
    lineHeight: 16,
  },
  dialogFooter: {
    flexDirection: 'row',
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 16,
    gap: 10,
  },
  dialogCancelBtn: {
    flex: 1,
    backgroundColor: '#f1f5f9',
    paddingVertical: 11,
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
    paddingVertical: 11,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dialogConfirmText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#ffffff',
  },
})
