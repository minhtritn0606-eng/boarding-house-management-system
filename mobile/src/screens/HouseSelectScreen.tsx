import React, { useState } from 'react'
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  StatusBar,
  TextInput,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useAuth } from '../context/AuthContext'
import { useRooms } from '../context/RoomContext'

export default function HouseSelectScreen() {
  const { user, logout } = useAuth()
  const { branches, selectHouse, addHouse, refreshRooms, isLoading } = useRooms()
  const [refreshing, setRefreshing] = useState(false)

  const handleReloadHouses = async () => {
    setRefreshing(true)
    try {
      await refreshRooms()
    } finally {
      setRefreshing(false)
    }
  }

  const [isCreating, setIsCreating] = useState(false)
  const [name, setName] = useState('')
  const [address, setAddress] = useState('')
  const [description, setDescription] = useState('')
  const [formError, setFormError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const handleCreateHouse = async () => {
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

    if (!res.success) {
      setFormError(res.error || 'Không thể tạo dãy trọ mới')
    }
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="light-content" />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.container}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing || isLoading}
              onRefresh={handleReloadHouses}
              tintColor="#60a5fa"
            />
          }
        >
          {/* Header Banner */}
          <View style={styles.header}>
            <Text style={styles.brandTitle}>BoardingHouse</Text>
            <Text style={styles.greeting}>Xin chào, {user?.name || 'Chủ trọ'}</Text>
            <Text style={styles.subtitle}>
              {isCreating
                ? 'Nhập thông tin dãy trọ mới để bắt đầu quản lý ngay'
                : 'Chọn dãy trọ bạn muốn vào quản lý'}
            </Text>
          </View>

          {/* Main Card */}
          <View style={styles.card}>
            {isCreating ? (
              <View style={styles.formWrap}>
                <Text style={styles.cardSectionTitle}>Thêm dãy trọ mới</Text>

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
                    placeholder="VD: 3 tầng, giờ giấc tự do, để xe tầng 1"
                    placeholderTextColor="#94a3b8"
                    multiline
                    numberOfLines={3}
                    textAlignVertical="top"
                  />
                </View>

                <View style={styles.formActions}>
                  <TouchableOpacity
                    style={styles.secondaryBtn}
                    onPress={() => {
                      setIsCreating(false)
                      setFormError('')
                    }}
                    disabled={submitting}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.secondaryBtnText}>Quay lại</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.primaryBtn, submitting && { opacity: 0.65 }]}
                    onPress={handleCreateHouse}
                    disabled={submitting}
                    activeOpacity={0.85}
                  >
                    {submitting ? (
                      <ActivityIndicator size="small" color="#ffffff" />
                    ) : (
                      <Text style={styles.primaryBtnText}>Tạo & vào quản lý</Text>
                    )}
                  </TouchableOpacity>
                </View>
              </View>
            ) : (
              <>
                <Text style={styles.cardSectionTitle}>
                  Danh sách cơ sở của bạn ({branches.length})
                </Text>

                {branches.length === 0 ? (
                  <View style={styles.emptyBox}>
                    <Text style={styles.emptyText}>
                      Chưa tải được danh sách cơ sở hoặc bạn chưa có dãy trọ nào.
                    </Text>
                    <TouchableOpacity
                      style={styles.reloadBtn}
                      onPress={handleReloadHouses}
                      disabled={refreshing || isLoading}
                      activeOpacity={0.8}
                    >
                      <Text style={styles.reloadBtnText}>
                        {refreshing || isLoading ? 'Đang tải lại...' : 'Tải lại danh sách'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                ) : (
                  <View style={styles.houseList}>
                    {branches.map((branch) => {
                      const monogram = (branch.name || 'N').trim().charAt(0).toUpperCase()
                      return (
                        <TouchableOpacity
                          key={branch.id}
                          style={styles.houseItem}
                          onPress={() => selectHouse(branch.id)}
                          activeOpacity={0.78}
                        >
                          <View style={styles.monogram}>
                            <Text style={styles.monogramText}>{monogram}</Text>
                          </View>

                          <View style={styles.houseInfo}>
                            <Text style={styles.houseName} numberOfLines={1}>
                              {branch.name}
                            </Text>
                            <Text style={styles.houseAddress} numberOfLines={1}>
                              {branch.address}
                            </Text>
                            <Text style={styles.houseMeta}>
                              {branch.totalRooms} phòng{branch.district ? ` · ${branch.district}` : ''}
                            </Text>
                          </View>

                          <Text style={styles.chevron}>›</Text>
                        </TouchableOpacity>
                      )
                    })}
                  </View>
                )}

                <TouchableOpacity
                  style={styles.addBtn}
                  onPress={() => setIsCreating(true)}
                  activeOpacity={0.85}
                >
                  <Text style={styles.addBtnText}>+ Thêm dãy trọ mới</Text>
                </TouchableOpacity>
              </>
            )}
          </View>

          {/* Bottom Switch Account / Logout */}
          <TouchableOpacity
            style={styles.logoutLink}
            onPress={logout}
            activeOpacity={0.7}
          >
            <Text style={styles.logoutLinkText}>Đăng xuất tài khoản ({user?.email || ''})</Text>
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#0f172a',
  },
  container: {
    flex: 1,
    backgroundColor: '#f8fafc',
  },
  scrollContent: {
    flexGrow: 1,
    paddingBottom: 32,
  },
  header: {
    backgroundColor: '#0f172a',
    paddingTop: 34,
    paddingBottom: 40,
    paddingHorizontal: 24,
    alignItems: 'center',
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
  },
  brandTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: '#ffffff',
    letterSpacing: -0.4,
  },
  greeting: {
    fontSize: 16,
    fontWeight: '700',
    color: '#e2e8f0',
    marginTop: 10,
  },
  subtitle: {
    fontSize: 13,
    color: '#94a3b8',
    marginTop: 4,
    textAlign: 'center',
  },
  card: {
    backgroundColor: '#ffffff',
    marginHorizontal: 18,
    marginTop: -22,
    borderRadius: 18,
    padding: 18,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.06,
    shadowRadius: 12,
    elevation: 3,
  },
  cardSectionTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#475569',
    marginBottom: 14,
  },
  houseList: {
    gap: 10,
  },
  emptyBox: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    padding: 16,
    alignItems: 'center',
    gap: 10,
  },
  emptyText: {
    fontSize: 13,
    color: '#64748b',
    textAlign: 'center',
    lineHeight: 19,
  },
  reloadBtn: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: '#ffffff',
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 14,
  },
  reloadBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#0f172a',
  },
  houseItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 13,
    borderRadius: 12,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  monogram: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  monogramText: {
    fontSize: 17,
    fontWeight: '800',
    color: '#1d4ed8',
  },
  houseInfo: {
    flex: 1,
    paddingRight: 8,
  },
  houseName: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0f172a',
  },
  houseAddress: {
    fontSize: 12.5,
    color: '#475569',
    marginTop: 2,
  },
  houseMeta: {
    fontSize: 11.5,
    color: '#64748b',
    fontWeight: '600',
    marginTop: 4,
  },
  chevron: {
    fontSize: 22,
    color: '#94a3b8',
    fontWeight: '600',
  },
  addBtn: {
    marginTop: 16,
    backgroundColor: '#0f172a',
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: 'center',
  },
  addBtnText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
  formWrap: {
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
  formActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  secondaryBtn: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    paddingVertical: 12,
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
    paddingVertical: 12,
    alignItems: 'center',
  },
  primaryBtnText: {
    color: '#ffffff',
    fontSize: 13.5,
    fontWeight: '700',
  },
  logoutLink: {
    marginTop: 22,
    alignItems: 'center',
    paddingVertical: 8,
  },
  logoutLinkText: {
    fontSize: 13,
    color: '#64748b',
    fontWeight: '600',
  },
})
