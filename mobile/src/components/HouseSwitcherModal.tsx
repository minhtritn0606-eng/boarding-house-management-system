import React, { useState, useEffect } from 'react'
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  ScrollView,
  TextInput,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useRooms } from '../context/RoomContext'

interface HouseSwitcherModalProps {
  visible: boolean
  mode?: 'startup' | 'switch'
  onClose: () => void
  onSwitched?: (houseName: string) => void
  onCreated?: (houseName: string) => void
}

export default function HouseSwitcherModal({
  visible,
  mode = 'switch',
  onClose,
  onSwitched,
  onCreated,
}: HouseSwitcherModalProps) {
  const { branches, activeHouseId, selectHouse, addHouse } = useRooms()

  const [isCreating, setIsCreating] = useState(false)
  const [name, setName] = useState('')
  const [address, setAddress] = useState('')
  const [description, setDescription] = useState('')
  const [formError, setFormError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!visible) {
      setIsCreating(false)
      setName('')
      setAddress('')
      setDescription('')
      setFormError('')
    }
  }, [visible])

  const handleSelect = (id: string, houseName: string) => {
    selectHouse(id)
    onSwitched?.(houseName)
    onClose()
  }

  const handleCreate = async () => {
    setFormError('')
    if (!name.trim()) {
      setFormError('Vui lòng nhập tên dãy trọ')
      return
    }
    if (!address.trim()) {
      setFormError('Vui lòng nhập địa chỉ dãy trọ')
      return
    }

    setSubmitting(true)
    const res = await addHouse({
      name: name.trim(),
      address: address.trim(),
      city: 'Đà Nẵng',
      description: description.trim() || undefined,
    })
    setSubmitting(false)

    if (res.success) {
      const createdName = res.house?.name || name.trim()
      setIsCreating(false)
      setName('')
      setAddress('')
      setDescription('')
      onCreated?.(createdName)
      onClose()
    } else {
      setFormError(res.error || 'Không thể tạo dãy trọ mới')
    }
  }

  const titleText = isCreating
    ? 'Thêm dãy trọ mới'
    : mode === 'startup'
      ? 'Chọn dãy trọ muốn xem'
      : 'Chuyển dãy trọ'

  const subtitleText = isCreating
    ? 'Dãy trọ mới sẽ tự động nhận diện quận và chuyển sang quản lý ngay'
    : mode === 'startup'
      ? `Tài khoản đang có ${branches.length} dãy trọ. Chọn một dãy để bắt đầu quản lý.`
      : `Chọn cơ sở muốn làm việc hoặc thêm dãy trọ mới (${branches.length} cơ sở)`

  return (
    <Modal
      visible={visible}
      animationType="fade"
      transparent
      statusBarTranslucent
      onRequestClose={() => {
        if (!submitting) onClose()
      }}
    >
      <SafeAreaView style={styles.overlay}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.keyboardWrap}
        >
          <View style={styles.card}>
            {/* Header */}
            <View style={styles.header}>
              <View style={{ flex: 1, paddingRight: 10 }}>
                <Text style={styles.title}>{titleText}</Text>
                <Text style={styles.subtitle}>{subtitleText}</Text>
              </View>
              <TouchableOpacity
                style={styles.closeBtn}
                onPress={() => !submitting && onClose()}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Text style={styles.closeText}>✕</Text>
              </TouchableOpacity>
            </View>

            {isCreating ? (
              <>
                <ScrollView
                  style={styles.bodyScroll}
                  contentContainerStyle={styles.formBody}
                  keyboardShouldPersistTaps="handled"
                >
                  {formError ? (
                    <View style={styles.errorBox}>
                      <Text style={styles.errorText}>{formError}</Text>
                    </View>
                  ) : null}

                  <View style={styles.inputGroup}>
                    <Text style={styles.label}>Tên dãy trọ *</Text>
                    <TextInput
                      style={styles.input}
                      value={name}
                      onChangeText={setName}
                      placeholder="VD: Dãy trọ Hòa Khánh 2"
                      placeholderTextColor="#94a3b8"
                    />
                  </View>

                  <View style={styles.inputGroup}>
                    <Text style={styles.label}>Địa chỉ dãy trọ *</Text>
                    <TextInput
                      style={styles.input}
                      value={address}
                      onChangeText={setAddress}
                      placeholder="VD: 120 Nguyễn Lương Bằng, Liên Chiểu, Đà Nẵng"
                      placeholderTextColor="#94a3b8"
                    />
                  </View>

                  <View style={styles.inputGroup}>
                    <Text style={styles.label}>Mô tả ngắn (tùy chọn)</Text>
                    <TextInput
                      style={[styles.input, styles.textArea]}
                      value={description}
                      onChangeText={setDescription}
                      placeholder="VD: 3 tầng, có thang máy, giờ giấc tự do"
                      placeholderTextColor="#94a3b8"
                      multiline
                      numberOfLines={3}
                      textAlignVertical="top"
                    />
                  </View>
                </ScrollView>

                <View style={styles.footerRow}>
                  <TouchableOpacity
                    style={styles.secondaryBtn}
                    onPress={() => {
                      setIsCreating(false)
                      setFormError('')
                    }}
                    disabled={submitting}
                  >
                    <Text style={styles.secondaryBtnText}>Quay lại</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.primaryBtn, submitting && { opacity: 0.65 }]}
                    onPress={handleCreate}
                    disabled={submitting}
                    activeOpacity={0.85}
                  >
                    {submitting ? (
                      <ActivityIndicator size="small" color="#ffffff" />
                    ) : (
                      <Text style={styles.primaryBtnText}>Tạo & chuyển ngay</Text>
                    )}
                  </TouchableOpacity>
                </View>
              </>
            ) : (
              <>
                <ScrollView
                  style={styles.bodyScroll}
                  contentContainerStyle={styles.listBody}
                  showsVerticalScrollIndicator={false}
                >
                  {branches.length === 0 ? (
                    <Text style={styles.emptyText}>Chưa có dãy trọ nào. Hãy thêm dãy trọ mới bên dưới.</Text>
                  ) : (
                    branches.map((branch) => {
                      const isActive = String(branch.id) === String(activeHouseId)
                      return (
                        <TouchableOpacity
                          key={branch.id}
                          style={[styles.houseRow, isActive && styles.houseRowActive]}
                          onPress={() => handleSelect(branch.id, branch.name)}
                          activeOpacity={0.8}
                        >
                          <View style={{ flex: 1, paddingRight: 10 }}>
                            <Text style={[styles.houseName, isActive && styles.houseNameActive]} numberOfLines={1}>
                              {branch.name}
                            </Text>
                            <Text style={styles.houseAddress} numberOfLines={1}>
                              {branch.address}
                            </Text>
                            <Text style={styles.houseMeta}>
                              {branch.totalRooms} phòng{branch.district ? ` · ${branch.district}` : ''}
                            </Text>
                          </View>

                          {isActive ? (
                            <View style={styles.activePill}>
                              <Text style={styles.activePillText}>Đang mở</Text>
                            </View>
                          ) : (
                            <Text style={styles.switchHint}>Chọn ›</Text>
                          )}
                        </TouchableOpacity>
                      )
                    })
                  )}
                </ScrollView>

                <View style={styles.footerStack}>
                  <TouchableOpacity
                    style={styles.addHouseBtn}
                    onPress={() => setIsCreating(true)}
                    activeOpacity={0.85}
                  >
                    <Text style={styles.addHouseBtnText}>+ Thêm dãy trọ mới</Text>
                  </TouchableOpacity>

                  {mode === 'startup' && (
                    <TouchableOpacity style={styles.skipBtn} onPress={onClose} activeOpacity={0.7}>
                      <Text style={styles.skipBtnText}>Giữ dãy hiện tại</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </>
            )}
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  )
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  keyboardWrap: {
    width: '100%',
  },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    maxHeight: '86%',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
    color: '#0f172a',
  },
  subtitle: {
    fontSize: 12.5,
    color: '#64748b',
    marginTop: 4,
    lineHeight: 17,
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#475569',
  },
  bodyScroll: {
    maxHeight: 360,
  },
  listBody: {
    padding: 14,
    gap: 10,
  },
  emptyText: {
    textAlign: 'center',
    color: '#64748b',
    fontSize: 13,
    paddingVertical: 24,
  },
  houseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 13,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    backgroundColor: '#f8fafc',
  },
  houseRowActive: {
    borderColor: '#2563eb',
    backgroundColor: '#eff6ff',
  },
  houseName: {
    fontSize: 14.5,
    fontWeight: '700',
    color: '#0f172a',
  },
  houseNameActive: {
    color: '#1d4ed8',
  },
  houseAddress: {
    fontSize: 12.5,
    color: '#475569',
    marginTop: 2,
  },
  houseMeta: {
    fontSize: 11.5,
    color: '#64748b',
    marginTop: 4,
    fontWeight: '600',
  },
  activePill: {
    backgroundColor: '#2563eb',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  activePillText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '700',
  },
  switchHint: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#64748b',
  },
  footerStack: {
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 14,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
    gap: 8,
  },
  addHouseBtn: {
    backgroundColor: '#0f172a',
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  addHouseBtnText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
  skipBtn: {
    paddingVertical: 8,
    alignItems: 'center',
  },
  skipBtnText: {
    color: '#64748b',
    fontSize: 13,
    fontWeight: '600',
  },
  formBody: {
    padding: 16,
    gap: 12,
  },
  errorBox: {
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fecaca',
    borderRadius: 8,
    padding: 10,
  },
  errorText: {
    color: '#b91c1c',
    fontSize: 12.5,
    fontWeight: '500',
  },
  inputGroup: {
    gap: 5,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: '#334155',
  },
  input: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#0f172a',
  },
  textArea: {
    minHeight: 74,
  },
  footerRow: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  secondaryBtn: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
    backgroundColor: '#ffffff',
  },
  secondaryBtnText: {
    color: '#334155',
    fontSize: 13.5,
    fontWeight: '600',
  },
  primaryBtn: {
    flex: 1.4,
    backgroundColor: '#2563eb',
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
  },
  primaryBtnText: {
    color: '#ffffff',
    fontSize: 13.5,
    fontWeight: '700',
  },
})
