import React, { useState, useEffect } from 'react'
import {
  View,
  Text,
  StyleSheet,
  StatusBar,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Switch,
  Modal,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import * as Clipboard from 'expo-clipboard'
import ConfirmModal from '../components/ConfirmModal'
import InAppToast from '../components/InAppToast'
import HouseSwitcherModal from '../components/HouseSwitcherModal'
import { useAuth } from '../context/AuthContext'
import { useRooms } from '../context/RoomContext'
import { useBills } from '../context/BillContext'
import { useNotifications } from '../context/NotificationContext'
import { mobileHouseApi, mobileAuthApi, mobilePaymentApi } from '../services/api'
import type { TabType } from '../components/BottomTabBar'

interface SettingsScreenProps {
  onNavigateTab?: (tab: TabType, payload?: any) => void
  onNavigateBack?: () => void
}

type ModalType = 'none' | 'account' | 'house' | 'banking' | 'notification' | 'appInfo' | 'password' | 'utilities'

export default function SettingsScreen({ onNavigateTab, onNavigateBack }: SettingsScreenProps) {
  const { user, logout, updateProfile } = useAuth()
  const { rooms, branches, activeHouse, updateHouse, deleteHouse, refreshRooms } = useRooms()
  const { utilitySettings, updateUtilitySettings } = useBills()
  const { notificationPrefs, updateNotificationPrefs } = useNotifications()

  // Modal State
  const [activeModal, setActiveModal] = useState<ModalType>('none')
  const [isHouseSwitcherOpen, setIsHouseSwitcherOpen] = useState(false)

  // In-app Confirm Modal State
  const [confirmConfig, setConfirmConfig] = useState<{
    visible: boolean
    title: string
    message: string
    subMessage?: string
    confirmText?: string
    cancelText?: string
    variant?: 'danger' | 'primary' | 'warning'
    onConfirm: () => void
  } | null>(null)

  // In-app Toast State
  const [toastMessage, setToastMessage] = useState<string | null>(null)
  const showToast = (msg: string) => {
    setToastMessage(msg)
    setTimeout(() => setToastMessage(null), 2600)
  }

  // 1. Tài khoản & Hồ sơ chủ trọ
  const [ownerName, setOwnerName] = useState(user?.name || '')
  const [ownerPhone, setOwnerPhone] = useState(user?.phone || '')
  const [isSavingProfile, setIsSavingProfile] = useState(false)

  useEffect(() => {
    setOwnerName(user?.name || '')
    setOwnerPhone(user?.phone || '')
  }, [user?.name, user?.phone])

  const handleSaveProfile = async () => {
    if (!ownerName.trim()) {
      showToast('Vui lòng nhập họ và tên!')
      return
    }
    setIsSavingProfile(true)
    const res = await updateProfile({ name: ownerName.trim(), phone: ownerPhone.trim() })
    setIsSavingProfile(false)
    if (res.success) {
      showToast(res.message || 'Đã cập nhật thông tin hồ sơ!')
      setActiveModal('none')
    } else {
      showToast(res.error || 'Không thể cập nhật hồ sơ.')
    }
  }

  // 2. Thông tin cơ sở trọ (Đồng bộ trực tiếp theo dãy trọ đang mở activeHouse)
  const primaryHouse = activeHouse || (branches.length > 0 ? branches[0] : null)
  const defaultHouseName = primaryHouse?.name || rooms.find((r) => r.houseName && r.houseName !== 'Dãy trọ chính')?.houseName || rooms[0]?.houseName || 'Dãy trọ chính'
  const defaultHouseAddress = primaryHouse?.address || 'TP. Đà Nẵng'

  const [houseName, setHouseName] = useState(defaultHouseName)
  const [houseAddress, setHouseAddress] = useState(defaultHouseAddress)

  useEffect(() => {
    if (primaryHouse) {
      setHouseName(primaryHouse.name || 'Dãy trọ chính')
      setHouseAddress(primaryHouse.address || 'TP. Đà Nẵng')
    } else if (rooms.length > 0 && rooms[0]?.houseName) {
      setHouseName(rooms[0].houseName)
    }
  }, [primaryHouse?.id, primaryHouse?.name, primaryHouse?.address])

  // 3. Cấu hình đơn giá dịch vụ & hạn thanh toán dãy trọ
  const [settingElectricRate, setSettingElectricRate] = useState(String(utilitySettings.electricRate))
  const [settingWaterRate, setSettingWaterRate] = useState(String(utilitySettings.waterRate))
  const [settingWaterUnit, setSettingWaterUnit] = useState<'m3' | 'person'>(
    utilitySettings.waterUnit || 'm3'
  )
  const [settingInternetFee, setSettingInternetFee] = useState(String(utilitySettings.internetFee))
  const [settingTrashFee, setSettingTrashFee] = useState(String(utilitySettings.trashFee))
  const [settingInternetUnit, setSettingInternetUnit] = useState<'room' | 'person'>(
    utilitySettings.internetUnit || 'room'
  )
  const [settingTrashUnit, setSettingTrashUnit] = useState<'room' | 'person'>(
    utilitySettings.trashUnit || 'room'
  )
  const [settingPaymentDueDay, setSettingPaymentDueDay] = useState(
    String(utilitySettings.paymentDueDay || 25)
  )
  const [isSavingUtility, setIsSavingUtility] = useState(false)

  // 4. Thông tin ngân hàng nhận thanh toán (VietQR & Webhook SePay/Casso)
  const [bankName, setBankName] = useState('')
  const [bankAccount, setBankAccount] = useState('')
  const [bankAccountHolder, setBankAccountHolder] = useState('')
  const [webhookSecret, setWebhookSecret] = useState('')
  const [isSavingBanking, setIsSavingBanking] = useState(false)

  // Tải cài đặt ngân hàng thực tế từ database theo dãy trọ đang mở
  const activeHouseId = Number(primaryHouse?.id) || null
  const webhookPath = activeHouseId
    ? `/api/payments/webhook/${activeHouseId}`
    : '/api/payments/webhook/{houseId}'

  useEffect(() => {
    let cancelled = false
    setBankName('')
    setBankAccount('')
    setBankAccountHolder('')
    setWebhookSecret('')
    if (!activeHouseId) return
    mobilePaymentApi.getHouseBanking(activeHouseId).then((res) => {
      if (cancelled) return
      if (res?.settings) {
        setBankName(res.settings.bankName || '')
        setBankAccount(res.settings.bankAccount || '')
        setBankAccountHolder(res.settings.bankHolderName || '')
        setWebhookSecret(res.settings.webhookSecret || '')
      }
    }).catch(() => { })
    return () => {
      cancelled = true
    }
  }, [activeHouseId])

  const handleSaveBanking = async () => {
    if (!activeHouseId) {
      showToast('Chưa xác định dãy trọ để lưu cấu hình ngân hàng!')
      return
    }
    if (!bankAccount.trim()) {
      showToast('Vui lòng nhập số tài khoản ngân hàng!')
      return
    }
    if (!bankAccountHolder.trim()) {
      showToast('Vui lòng nhập tên chủ tài khoản thụ hưởng!')
      return
    }

    setIsSavingBanking(true)
    try {
      await mobilePaymentApi.updateHouseBanking(activeHouseId, {
        bankName: bankName.trim(),
        bankAccount: bankAccount.trim(),
        bankHolderName: bankAccountHolder.trim().toUpperCase(),
        webhookSecret: webhookSecret.trim(),
      })
      showToast('Đã lưu thông tin tài khoản ngân hàng')
      setActiveModal('none')
    } catch (err: any) {
      showToast(err?.message || 'Không thể lưu thông tin ngân hàng.')
    } finally {
      setIsSavingBanking(false)
    }
  }

  // 5. Thông báo & Nhắc nhở tự động (Đồng bộ 100% với NotificationContext & CSDL)
  const [remindBillDueDate, setRemindBillDueDate] = useState(notificationPrefs.remindOverdueBill)
  const [remindNewAppointment, setRemindNewAppointment] = useState(notificationPrefs.remindNewAppointment)
  const [remindMeterRecord, setRemindMeterRecord] = useState(notificationPrefs.remindMeterRecord)
  const [remindContractExpiry, setRemindContractExpiry] = useState(notificationPrefs.remindContractExpiry)
  const [isSavingNotif, setIsSavingNotif] = useState(false)

  const handleOpenNotificationModal = () => {
    setRemindBillDueDate(notificationPrefs.remindOverdueBill)
    setRemindNewAppointment(notificationPrefs.remindNewAppointment)
    setRemindMeterRecord(notificationPrefs.remindMeterRecord)
    setRemindContractExpiry(notificationPrefs.remindContractExpiry)
    setActiveModal('notification')
  }

  const handleSaveNotificationPrefs = async () => {
    setIsSavingNotif(true)
    try {
      await updateNotificationPrefs({
        remindOverdueBill: remindBillDueDate,
        remindNewAppointment,
        remindMeterRecord,
        remindContractExpiry,
      })
      showToast('Đã lưu & áp dụng cấu hình thông báo!')
      setActiveModal('none')
    } catch {
      showToast('Không thể lưu cấu hình thông báo.')
    } finally {
      setIsSavingNotif(false)
    }
  }

  // 6. Đổi mật khẩu
  const [oldPassword, setOldPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')

  const handleCloseModal = () => {
    setActiveModal('none')
    setOldPassword('')
    setNewPassword('')
    setConfirmPassword('')
  }

  const handleOpenUtilitiesModal = () => {
    setSettingElectricRate(String(utilitySettings.electricRate))
    setSettingWaterRate(String(utilitySettings.waterRate))
    setSettingWaterUnit(utilitySettings.waterUnit || 'm3')
    setSettingInternetFee(String(utilitySettings.internetFee))
    setSettingTrashFee(String(utilitySettings.trashFee))
    setSettingInternetUnit(utilitySettings.internetUnit || 'room')
    setSettingTrashUnit(utilitySettings.trashUnit || 'room')
    setSettingPaymentDueDay(String(utilitySettings.paymentDueDay || 25))
    setActiveModal('utilities')
  }

  const handleSaveUtilities = async () => {
    const eRate = Number(settingElectricRate) || 0
    const wRate = Number(settingWaterRate) || 0
    const netFee = Number(settingInternetFee) || 0
    const trFee = Number(settingTrashFee) || 0
    const dueDay = Math.floor(Number(settingPaymentDueDay) || 0)

    if (eRate <= 0 || wRate <= 0) {
      showToast('Đơn giá điện và nước phải lớn hơn 0!')
      return
    }

    if (dueDay < 1 || dueDay > 31) {
      showToast('Ngày hạn thanh toán phải từ ngày 1 đến ngày 31!')
      return
    }

    setIsSavingUtility(true)
    try {
      await updateUtilitySettings({
        electricRate: eRate,
        waterRate: wRate,
        waterUnit: settingWaterUnit,
        internetFee: netFee,
        trashFee: trFee,
        internetUnit: settingInternetUnit,
        trashUnit: settingTrashUnit,
        paymentDueDay: dueDay,
      })
      showToast(`Đã lưu đơn giá & hạn thanh toán (ngày ${dueDay} hàng tháng)!`)
      setActiveModal('none')
    } catch (err: any) {
      showToast(err?.message || 'Không thể lưu cài đặt đơn giá.')
    } finally {
      setIsSavingUtility(false)
    }
  }

  const [isSavingHouse, setIsSavingHouse] = useState(false)

  const handleSaveHouse = async () => {
    if (!houseName.trim()) {
      showToast('Vui lòng nhập tên dãy trọ!')
      return
    }
    if (!houseAddress.trim()) {
      showToast('Vui lòng nhập địa chỉ dãy trọ!')
      return
    }

    if (!primaryHouse?.id) {
      showToast('Chưa xác định dãy trọ để cập nhật!')
      return
    }

    setIsSavingHouse(true)
    try {
      const res = await updateHouse(String(primaryHouse.id), {
        name: houseName.trim(),
        address: houseAddress.trim(),
      })
      if (res.success) {
        showToast('Đã cập nhật thông tin nhà trọ!')
        setActiveModal('none')
      } else {
        showToast(res.error || 'Không thể cập nhật thông tin nhà trọ.')
      }
    } finally {
      setIsSavingHouse(false)
    }
  }

  const handleConfirmDeleteHouse = () => {
    if (!primaryHouse) return
    const targetHouse = primaryHouse
    // Đóng modal thông tin nhà trọ trước khi mở ConfirmModal (tránh lỗi chồng 2 Modal trên iOS)
    setActiveModal('none')
    setTimeout(() => {
      setConfirmConfig({
        visible: true,
        title: 'Xóa dãy trọ này?',
        message: `Bạn có chắc chắn muốn xóa "${targetHouse.name}"?`,
        subMessage: 'Chỉ có thể xóa khi dãy trọ không còn phòng đang cho thuê hoặc hợp đồng hiệu lực.',
        confirmText: 'Xóa dãy trọ',
        cancelText: 'Hủy',
        variant: 'danger',
        onConfirm: async () => {
          setConfirmConfig(null)
          const res = await deleteHouse(targetHouse.id)
          if (res.success) {
            showToast('Đã xóa dãy trọ thành công')
          } else {
            showToast(res.error || 'Không thể xóa dãy trọ này')
          }
        },
      })
    }, 80)
  }

  const handleSaveModal = (msg: string) => {
    showToast(msg)
    setActiveModal('none')
  }

  const [isChangingPassword, setIsChangingPassword] = useState(false)

  const handleChangePassword = async () => {
    if (!oldPassword.trim() || !newPassword.trim() || !confirmPassword.trim()) {
      showToast('Vui lòng nhập đầy đủ các trường mật khẩu!')
      return
    }
    if (newPassword.length < 8) {
      showToast('Mật khẩu mới phải có ít nhất 8 ký tự!')
      return
    }
    if (/\s/.test(newPassword)) {
      showToast('Mật khẩu mới không được chứa khoảng trắng!')
      return
    }
    if (!/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
      showToast('Mật khẩu mới phải gồm ít nhất 1 chữ cái và 1 chữ số!')
      return
    }
    if (newPassword !== confirmPassword) {
      showToast('Mật khẩu mới và xác nhận mật khẩu không trùng khớp!')
      return
    }

    setIsChangingPassword(true)
    try {
      const email = user?.email || ''
      await mobileAuthApi.changePassword({
        email,
        oldPassword: oldPassword.trim(),
        newPassword: newPassword.trim(),
      })
      showToast('Đã cập nhật mật khẩu mới!')
      setOldPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setActiveModal('none')
    } catch (err: any) {
      showToast(err?.message || 'Không thể đổi mật khẩu. Vui lòng kiểm tra lại mật khẩu cũ!')
    } finally {
      setIsChangingPassword(false)
    }
  }

  const handleConfirmLogout = () => {
    setConfirmConfig({
      visible: true,
      title: 'Xác nhận đăng xuất',
      message: 'Bạn có chắc chắn muốn đăng xuất khỏi tài khoản quản trị trên thiết bị này không?',
      confirmText: 'Đăng xuất',
      variant: 'danger',
      onConfirm: () => {
        logout()
        setConfirmConfig(null)
      },
    })
  }

  return (
    <View style={styles.safeArea}>
      <StatusBar barStyle="light-content" />

      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => (onNavigateBack ? onNavigateBack() : onNavigateTab?.('dashboard'))}
          activeOpacity={0.7}
        >
          <Text style={styles.backBtnText}>←</Text>
        </TouchableOpacity>

        <View style={styles.headerTextGroup}>
          <Text style={styles.headerTitle}>Cài đặt hệ thống</Text>
          <Text style={styles.headerSubtitle}>Thiết lập tài khoản, nhà trọ & thanh toán</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.container} showsVerticalScrollIndicator={false}>
        {/* User Identity Banner */}
        <TouchableOpacity
          style={styles.profileBanner}
          onPress={() => setActiveModal('account')}
          activeOpacity={0.8}
        >
          <View style={styles.avatarCircle}>
            <Text style={styles.avatarText}>{(ownerName || 'N').charAt(0).toUpperCase()}</Text>
          </View>
          <View style={{ flex: 1, paddingRight: 8 }}>
            <Text style={styles.profileName} numberOfLines={1}>
              {ownerName || 'Chủ trọ'}
            </Text>
            <Text style={styles.profileEmail} numberOfLines={1}>
              {user?.email || ''}
            </Text>
            <View style={styles.roleBadge}>
              <Text style={styles.roleBadgeText}>Quản trị viên cơ sở</Text>
            </View>
          </View>
          <Text style={styles.chevronIcon}>›</Text>
        </TouchableOpacity>

        {/* GROUP 1: Cơ sở nhà trọ & Thanh toán */}
        <Text style={styles.groupHeader}>CƠ SỞ & THANH TOÁN</Text>
        <View style={styles.groupCard}>
          <TouchableOpacity
            style={styles.settingRow}
            onPress={() => setIsHouseSwitcherOpen(true)}
            activeOpacity={0.7}
          >
            <View style={styles.rowLeft}>
              <Text style={styles.rowTitle}>Chuyển dãy trọ</Text>
              <Text style={styles.rowSub}>
                {primaryHouse?.name || 'Dãy trọ chính'} · {branches.length > 1 ? `${branches.length} cơ sở` : 'Thêm / chuyển cơ sở'}
              </Text>
            </View>
            <Text style={styles.chevronIcon}>›</Text>
          </TouchableOpacity>

          <View style={styles.rowDivider} />

          <TouchableOpacity
            style={styles.settingRow}
            onPress={() => setActiveModal('house')}
            activeOpacity={0.7}
          >
            <View style={styles.rowLeft}>
              <Text style={styles.rowTitle}>Thông tin nhà trọ</Text>
              {primaryHouse?.name ? (
                <Text style={styles.rowSub} numberOfLines={1}>
                  {primaryHouse.name}
                </Text>
              ) : null}
            </View>
            <Text style={styles.chevronIcon}>›</Text>
          </TouchableOpacity>

          <View style={styles.rowDivider} />

          <TouchableOpacity
            style={styles.settingRow}
            onPress={() => setActiveModal('banking')}
            activeOpacity={0.7}
          >
            <View style={styles.rowLeft}>
              <Text style={styles.rowTitle}>Tài khoản ngân hàng</Text>

            </View>
            <Text style={styles.chevronIcon}>›</Text>
          </TouchableOpacity>

          <View style={styles.rowDivider} />

          <TouchableOpacity
            style={styles.settingRow}
            onPress={handleOpenUtilitiesModal}
            activeOpacity={0.7}
          >
            <View style={styles.rowLeft}>
              <Text style={styles.rowTitle}>Đơn giá sinh hoạt</Text>

            </View>
            <Text style={styles.chevronIcon}>›</Text>
          </TouchableOpacity>
        </View>

        {/* GROUP 2: Hệ thống & Tự động hóa */}
        <Text style={styles.groupHeader}>HỆ THỐNG & NHẮC NHỞ</Text>
        <View style={styles.groupCard}>
          <TouchableOpacity
            style={styles.settingRow}
            onPress={handleOpenNotificationModal}
            activeOpacity={0.7}
          >
            <View style={styles.rowLeft}>
              <Text style={styles.rowTitle}>Cài đặt thông báo</Text>

            </View>
            <Text style={styles.chevronIcon}>›</Text>
          </TouchableOpacity>

          <View style={styles.rowDivider} />

          <TouchableOpacity
            style={styles.settingRow}
            onPress={() => setActiveModal('appInfo')}
            activeOpacity={0.7}
          >
            <View style={styles.rowLeft}>
              <Text style={styles.rowTitle}>Thông tin ứng dụng</Text>

            </View>
            <Text style={styles.chevronIcon}>›</Text>
          </TouchableOpacity>
        </View>

        {/* GROUP 3: Tài khoản & Bảo mật */}
        <Text style={styles.groupHeader}>TÀI KHOẢN & BẢO MẬT</Text>
        <View style={styles.groupCard}>
          <TouchableOpacity
            style={styles.settingRow}
            onPress={() => setActiveModal('account')}
            activeOpacity={0.7}
          >
            <View style={styles.rowLeft}>
              <Text style={styles.rowTitle}>Hồ sơ cá nhân</Text>

            </View>
            <Text style={styles.chevronIcon}>›</Text>
          </TouchableOpacity>

          <View style={styles.rowDivider} />

          <TouchableOpacity
            style={styles.settingRow}
            onPress={() => setActiveModal('password')}
            activeOpacity={0.7}
          >
            <View style={styles.rowLeft}>
              <Text style={styles.rowTitle}>Đổi mật khẩu</Text>
            </View>
            <Text style={styles.chevronIcon}>›</Text>
          </TouchableOpacity>
        </View>

        {/* GROUP 4: Đăng xuất */}
        <View style={styles.groupCard}>
          <TouchableOpacity
            style={styles.settingRow}
            onPress={handleConfirmLogout}
            activeOpacity={0.7}
          >
            <View style={styles.rowLeft}>
              <Text style={styles.logoutTitle}>Đăng xuất</Text>
            </View>
            <Text style={[styles.chevronIcon, { color: '#ef4444' }]}>›</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      {/* ============================================================== */}
      {/* POPUP MODAL 1: Cài đặt tài khoản & Hồ sơ */}
      {/* ============================================================== */}
      <Modal
        visible={activeModal === 'account'}
        animationType="none"
        transparent={true}
        statusBarTranslucent
        onRequestClose={handleCloseModal}
      >
        <SafeAreaView style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Hồ sơ người quản lý</Text>
              <TouchableOpacity onPress={handleCloseModal}>
                <Text style={styles.modalCloseText}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.modalScroll}>
              <Text style={styles.fieldLabel}>Họ và tên chủ trọ</Text>
              <TextInput
                style={styles.formInput}
                value={ownerName}
                onChangeText={setOwnerName}
              />

              <Text style={styles.fieldLabel}>Số điện thoại liên hệ</Text>
              <TextInput
                style={styles.formInput}
                keyboardType="phone-pad"
                value={ownerPhone}
                onChangeText={setOwnerPhone}
              />

              <Text style={styles.fieldLabel}>Email đăng nhập (Không thay đổi)</Text>
              <TextInput
                style={[styles.formInput, styles.formInputDisabled]}
                editable={false}
                value={user?.email || ''}
              />

              <TouchableOpacity
                style={styles.linkButton}
                onPress={() => {
                  setActiveModal('none')
                  setTimeout(() => setActiveModal('password'), 80)
                }}
              >
                <Text style={styles.linkButtonText}>Đổi mật khẩu tài khoản</Text>
              </TouchableOpacity>
            </ScrollView>

            <View style={styles.modalFooter}>
              <TouchableOpacity style={styles.modalCancelBtn} onPress={handleCloseModal}>
                <Text style={styles.modalCancelText}>Hủy</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.modalSubmitBtn}
                onPress={handleSaveProfile}
                disabled={isSavingProfile}
              >
                <Text style={styles.modalSubmitText}>
                  {isSavingProfile ? 'Đang lưu...' : 'Lưu thay đổi'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
          <InAppToast message={toastMessage} />
        </SafeAreaView>
      </Modal>

      {/* ============================================================== */}
      {/* POPUP MODAL 2: Thông tin nhà trọ & Nội quy */}
      {/* ============================================================== */}
      <Modal
        visible={activeModal === 'house'}
        animationType="none"
        transparent={true}
        statusBarTranslucent
        onRequestClose={handleCloseModal}
      >
        <SafeAreaView style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Thông tin cơ sở nhà trọ</Text>
              <TouchableOpacity onPress={handleCloseModal}>
                <Text style={styles.modalCloseText}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.modalScroll}>
              <Text style={styles.fieldLabel}>Tên dãy trọ / Nhà trọ</Text>
              <TextInput
                style={styles.formInput}
                value={houseName}
                onChangeText={setHouseName}
                placeholder="VD: Dãy trọ Minh Tâm"
              />

              <Text style={styles.fieldLabel}>Địa chỉ dãy trọ</Text>
              <TextInput
                style={styles.formInput}
                value={houseAddress}
                onChangeText={setHouseAddress}
                placeholder="VD: 123 Nguyễn Lương Bằng, Liên Chiểu, Đà Nẵng"
              />

              {branches.length >= 2 && primaryHouse && (
                <TouchableOpacity
                  style={styles.dangerLinkBtn}
                  onPress={handleConfirmDeleteHouse}
                  activeOpacity={0.75}
                >
                  <Text style={styles.dangerLinkBtnText}>Xóa dãy trọ này</Text>
                </TouchableOpacity>
              )}

            </ScrollView>

            <View style={styles.modalFooter}>
              <TouchableOpacity style={styles.modalCancelBtn} onPress={handleCloseModal}>
                <Text style={styles.modalCancelText}>Hủy</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalSubmitBtn, isSavingHouse && { opacity: 0.6 }]}
                disabled={isSavingHouse}
                onPress={handleSaveHouse}
              >
                <Text style={styles.modalSubmitText}>{isSavingHouse ? 'Đang lưu...' : 'Lưu thay đổi'}</Text>
              </TouchableOpacity>
            </View>
          </View>
          <InAppToast message={toastMessage} />
        </SafeAreaView>
      </Modal>

      {/* ============================================================== */}
      {/* POPUP MODAL 3: Ngân hàng & VietQR */}
      {/* ============================================================== */}
      <Modal
        visible={activeModal === 'banking'}
        animationType="none"
        transparent={true}
        statusBarTranslucent
        onRequestClose={handleCloseModal}
      >
        <SafeAreaView style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Tài khoản nhận thanh toán</Text>
              <TouchableOpacity onPress={handleCloseModal}>
                <Text style={styles.modalCloseText}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.modalScroll}>
              <View style={styles.infoBanner}>
                <Text style={styles.infoBannerTitle}>Ứng dụng tạo mã VietQR tự động:</Text>
                <Text style={styles.infoBannerDesc}>
                  Thông tin này sẽ được dùng để tạo mã VietQR động khi gửi hóa đơn tiền phòng. Khách quét mã sẽ tự động có đúng số tiền, số tài khoản và nội dung chuyển khoản.
                </Text>
              </View>

              <Text style={styles.fieldLabel}>Ngân hàng thụ hưởng</Text>
              <TextInput
                style={styles.formInput}
                value={bankName}
                onChangeText={setBankName}
                placeholder="VD: MB Bank, Vietcombank, Techcombank..."
              />

              {/* Quick bank picker */}
              <View style={styles.quickBankGrid}>
                {['MB Bank', 'Vietcombank', 'Techcombank', 'VPBank', 'ACB'].map((b) => (
                  <TouchableOpacity
                    key={b}
                    style={[styles.quickBankChip, bankName === b && styles.quickBankChipActive]}
                    onPress={() => setBankName(b)}
                  >
                    <Text style={[styles.quickBankChipText, bankName === b && styles.quickBankChipTextActive]}>
                      {b}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.fieldLabel}>Số tài khoản ngân hàng (STK)</Text>
              <TextInput
                style={styles.formInput}
                keyboardType="numeric"
                value={bankAccount}
                onChangeText={setBankAccount}
                placeholder="VD: 0905888999"
              />

              <Text style={styles.fieldLabel}>Tên chủ tài khoản (Viết in hoa không dấu)</Text>
              <TextInput
                style={styles.formInput}
                value={bankAccountHolder}
                onChangeText={(val) => setBankAccountHolder(val.toUpperCase())}
                placeholder="VD: TRAN VAN NAM"
              />

              {/* Multi-tenant Webhook Config (SePay / Casso) */}
              <View
                style={{
                  marginTop: 14,
                  padding: 12,
                  borderRadius: 10,
                  backgroundColor: '#f8fafc',
                  borderWidth: 1,
                  borderColor: '#e2e8f0',
                }}
              >
                <Text style={{ fontSize: 13, fontWeight: '700', color: '#0f172a', marginBottom: 4 }}>
                  Tự động gạch nợ (Webhook SePay / Casso)
                </Text>
                <Text style={{ fontSize: 11.5, color: '#64748b', lineHeight: 16, marginBottom: 8 }}>
                  Tùy chọn: Dán đường dẫn bên dưới vào SePay hoặc Casso kèm Mã bảo mật để tự động đánh dấu đã thu tiền khi khách chuyển khoản.
                </Text>

                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    backgroundColor: '#ffffff',
                    borderWidth: 1,
                    borderColor: '#cbd5e1',
                    borderRadius: 8,
                    paddingHorizontal: 10,
                    paddingVertical: 8,
                    marginBottom: 10,
                    gap: 8,
                  }}
                >
                  <Text style={{ flex: 1, fontSize: 11.5, color: '#1e293b', fontWeight: '600' }} numberOfLines={1}>
                    {webhookPath}
                  </Text>
                  <TouchableOpacity
                    onPress={async () => {
                      await Clipboard.setStringAsync(webhookPath)
                      showToast('Đã sao chép đường dẫn Webhook!')
                    }}
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 4,
                      borderRadius: 6,
                      backgroundColor: '#eff6ff',
                      borderWidth: 1,
                      borderColor: '#bfdbfe',
                    }}
                  >
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#2563eb' }}>Sao chép</Text>
                  </TouchableOpacity>
                </View>

                <Text style={[styles.fieldLabel, { marginTop: 2 }]}>Mã bảo mật Webhook (API Key / Secure Token)</Text>
                <TextInput
                  style={styles.formInput}
                  value={webhookSecret}
                  onChangeText={setWebhookSecret}
                  placeholder="Để trống nếu chỉ dùng VietQR thủ công"
                  autoCapitalize="none"
                />
              </View>
            </ScrollView>

            <View style={styles.modalFooter}>
              <TouchableOpacity style={styles.modalCancelBtn} onPress={handleCloseModal}>
                <Text style={styles.modalCancelText}>Hủy</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.modalSubmitBtn}
                onPress={handleSaveBanking}
                disabled={isSavingBanking}
              >
                <Text style={styles.modalSubmitText}>
                  {isSavingBanking ? 'Đang lưu...' : 'Lưu tài khoản'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
          <InAppToast message={toastMessage} />
        </SafeAreaView>
      </Modal>

      {/* ============================================================== */}
      {/* POPUP MODAL 4: Cài đặt thông báo */}
      {/* ============================================================== */}
      <Modal
        visible={activeModal === 'notification'}
        animationType="none"
        transparent={true}
        statusBarTranslucent
        onRequestClose={handleCloseModal}
      >
        <SafeAreaView style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Cài đặt thông báo & Nhắc nhở</Text>
              <TouchableOpacity onPress={handleCloseModal}>
                <Text style={styles.modalCloseText}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.modalScroll}>
              <View style={styles.switchRow}>
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={styles.switchLabel}>Thông báo quá hạn nộp tiền</Text>
                  <Text style={styles.switchSubLabel} numberOfLines={2}>
                    Cảnh báo các phòng đã quá hạn thanh toán tiền trọ
                  </Text>
                </View>
                <Switch
                  value={remindBillDueDate}
                  onValueChange={setRemindBillDueDate}
                  trackColor={{ false: '#cbd5e1', true: '#93c5fd' }}
                  thumbColor={remindBillDueDate ? '#2563eb' : '#f8fafc'}
                />
              </View>

              <View style={[styles.switchRow, { marginTop: 7 }]}>
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={styles.switchLabel}>Lịch hẹn mới & Nhắc lịch 22h</Text>
                  <Text style={styles.switchSubLabel} numberOfLines={2}>
                    Báo lịch hẹn chờ duyệt và nhắc số lịch ngày mai lúc 22:00
                  </Text>
                </View>
                <Switch
                  value={remindNewAppointment}
                  onValueChange={setRemindNewAppointment}
                  trackColor={{ false: '#cbd5e1', true: '#93c5fd' }}
                  thumbColor={remindNewAppointment ? '#2563eb' : '#f8fafc'}
                />
              </View>

              <View style={[styles.switchRow, { marginTop: 7 }]}>
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={styles.switchLabel}>Nhắc chốt chỉ số Điện & Nước</Text>
                  <Text style={styles.switchSubLabel} numberOfLines={2}>
                    Nhắc chốt công tơ cho phòng đang thuê chưa lập HĐ cuối tháng
                  </Text>
                </View>
                <Switch
                  value={remindMeterRecord}
                  onValueChange={setRemindMeterRecord}
                  trackColor={{ false: '#cbd5e1', true: '#93c5fd' }}
                  thumbColor={remindMeterRecord ? '#2563eb' : '#f8fafc'}
                />
              </View>

              <View style={[styles.switchRow, { marginTop: 7 }]}>
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={styles.switchLabel}>Cảnh báo hợp đồng sắp hết hạn</Text>
                  <Text style={styles.switchSubLabel} numberOfLines={2}>
                    Cảnh báo trước 15 ngày hoặc khi hợp đồng đã hết hạn
                  </Text>
                </View>
                <Switch
                  value={remindContractExpiry}
                  onValueChange={setRemindContractExpiry}
                  trackColor={{ false: '#cbd5e1', true: '#93c5fd' }}
                  thumbColor={remindContractExpiry ? '#2563eb' : '#f8fafc'}
                />
              </View>
            </ScrollView>

            <View style={styles.modalFooter}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={handleCloseModal}
                disabled={isSavingNotif}
              >
                <Text style={styles.modalCancelText}>Hủy</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalSubmitBtn, isSavingNotif && { opacity: 0.6 }]}
                onPress={handleSaveNotificationPrefs}
                disabled={isSavingNotif}
              >
                <Text style={styles.modalSubmitText}>
                  {isSavingNotif ? 'Đang lưu...' : 'Lưu cấu hình'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
          <InAppToast message={toastMessage} />
        </SafeAreaView>
      </Modal>

      {/* ============================================================== */}
      {/* POPUP MODAL 5: Thông tin ứng dụng */}
      {/* ============================================================== */}
      <Modal
        visible={activeModal === 'appInfo'}
        animationType="none"
        transparent={true}
        statusBarTranslucent
        onRequestClose={handleCloseModal}
      >
        <SafeAreaView style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Thông tin ứng dụng</Text>
              <TouchableOpacity onPress={handleCloseModal}>
                <Text style={styles.modalCloseText}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.modalScroll}>
              <View style={styles.infoCardBlock}>
                <Text style={styles.infoCardTitle}>Hệ thống Quản lý Nhà trọ Thông minh</Text>
                <Text style={styles.infoCardVersion}>Phiên bản: 1.2.0 • Bản chuẩn đồ án</Text>
                <Text style={styles.infoCardDesc}>
                  Đồ án tốt nghiệp ngành Công nghệ Thông tin.
                </Text>
              </View>

              <View style={[styles.infoCardBlock, { marginTop: 10 }]}>
                <Text style={styles.infoCardSubtitle}>Kiến trúc công nghệ</Text>
                <Text style={styles.infoCardLine}>• Ứng dụng di động: React Native & TypeScript</Text>
                <Text style={styles.infoCardLine}>• Máy chủ dịch vụ: Node.js, Express REST API</Text>
                <Text style={styles.infoCardLine}>• Cơ sở dữ liệu: MySQL RDBMS quan hệ</Text>
                <Text style={styles.infoCardLine}>• Trạng thái máy chủ: Hoạt động bình thường</Text>
              </View>
            </ScrollView>

            <View style={styles.modalFooter}>
              <TouchableOpacity
                style={[styles.modalSubmitBtn, { flex: 1 }]}
                onPress={handleCloseModal}
              >
                <Text style={styles.modalSubmitText}>Đóng</Text>
              </TouchableOpacity>
            </View>
          </View>
          <InAppToast message={toastMessage} />
        </SafeAreaView>
      </Modal>

      {/* ============================================================== */}
      {/* POPUP MODAL 6: Đổi mật khẩu */}
      {/* ============================================================== */}
      <Modal
        visible={activeModal === 'password'}
        animationType="none"
        transparent={true}
        statusBarTranslucent
        onRequestClose={handleCloseModal}
      >
        <SafeAreaView style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Đổi mật khẩu tài khoản</Text>
              <TouchableOpacity onPress={handleCloseModal}>
                <Text style={styles.modalCloseText}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.modalScroll}>
              <Text style={styles.fieldLabel}>Mật khẩu hiện tại</Text>
              <TextInput
                style={styles.formInput}
                secureTextEntry
                placeholder="Nhập mật khẩu đang dùng"
                value={oldPassword}
                onChangeText={setOldPassword}
              />

              <Text style={styles.fieldLabel}>Mật khẩu mới</Text>
              <TextInput
                style={styles.formInput}
                secureTextEntry
                placeholder="Tối thiểu 8 ký tự, gồm chữ và số"
                value={newPassword}
                onChangeText={setNewPassword}
              />

              <Text style={styles.fieldLabel}>Xác nhận mật khẩu mới</Text>
              <TextInput
                style={styles.formInput}
                secureTextEntry
                placeholder="Nhập lại mật khẩu mới"
                value={confirmPassword}
                onChangeText={setConfirmPassword}
              />
            </ScrollView>

            <View style={styles.modalFooter}>
              <TouchableOpacity style={styles.modalCancelBtn} onPress={handleCloseModal}>
                <Text style={styles.modalCancelText}>Hủy</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalSubmitBtn, isChangingPassword && { opacity: 0.6 }]}
                disabled={isChangingPassword}
                onPress={handleChangePassword}
              >
                <Text style={styles.modalSubmitText}>
                  {isChangingPassword ? 'Đang cập nhật...' : 'Đổi mật khẩu'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
          <InAppToast message={toastMessage} />
        </SafeAreaView>
      </Modal>

      {/* ============================================================== */}
      {/* POPUP MODAL 7: Đơn giá điện nước dãy trọ */}
      {/* ============================================================== */}
      <Modal
        visible={activeModal === 'utilities'}
        animationType="none"
        transparent={true}
        statusBarTranslucent
        onRequestClose={handleCloseModal}
      >
        <SafeAreaView style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Đơn giá sinh hoạt</Text>
              <TouchableOpacity onPress={handleCloseModal}>
                <Text style={styles.modalCloseText}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.modalScroll}>


              <Text style={styles.fieldLabel}>Đơn giá điện sinh hoạt (VNĐ / kWh)</Text>
              <TextInput
                style={styles.formInput}
                keyboardType="numeric"
                value={settingElectricRate}
                onChangeText={setSettingElectricRate}
                placeholder="VD: 3500"
              />

              <Text style={styles.fieldLabel}>
                Đơn giá nước sinh hoạt (VNĐ / {settingWaterUnit === 'person' ? 'tháng / người' : 'm³'})
              </Text>
              <View style={styles.feeUnitRow}>
                <TextInput
                  style={[styles.formInput, { flex: 1 }]}
                  keyboardType="numeric"
                  value={settingWaterRate}
                  onChangeText={setSettingWaterRate}
                  placeholder={settingWaterUnit === 'person' ? 'VD: 100000' : 'VD: 15000'}
                />
                <View style={styles.unitToggleGroup}>
                  <TouchableOpacity
                    style={[
                      styles.unitToggleBtn,
                      settingWaterUnit === 'm3' && styles.unitToggleBtnActive,
                    ]}
                    onPress={() => setSettingWaterUnit('m3')}
                    activeOpacity={0.7}
                  >
                    <Text
                      style={[
                        styles.unitToggleText,
                        settingWaterUnit === 'm3' && styles.unitToggleTextActive,
                      ]}
                    >
                      Khối (m³)
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.unitToggleBtn,
                      settingWaterUnit === 'person' && styles.unitToggleBtnActive,
                    ]}
                    onPress={() => setSettingWaterUnit('person')}
                    activeOpacity={0.7}
                  >
                    <Text
                      style={[
                        styles.unitToggleText,
                        settingWaterUnit === 'person' && styles.unitToggleTextActive,
                      ]}
                    >
                      Người
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>

              <Text style={styles.fieldLabel}>
                Phí Internet / Wifi (VNĐ / tháng / {settingInternetUnit === 'person' ? 'người' : 'phòng'})
              </Text>
              <View style={styles.feeUnitRow}>
                <TextInput
                  style={[styles.formInput, { flex: 1 }]}
                  keyboardType="numeric"
                  value={settingInternetFee}
                  onChangeText={setSettingInternetFee}
                  placeholder="VD: 100000"
                />
                <View style={styles.unitToggleGroup}>
                  <TouchableOpacity
                    style={[
                      styles.unitToggleBtn,
                      settingInternetUnit === 'room' && styles.unitToggleBtnActive,
                    ]}
                    onPress={() => setSettingInternetUnit('room')}
                    activeOpacity={0.7}
                  >
                    <Text
                      style={[
                        styles.unitToggleText,
                        settingInternetUnit === 'room' && styles.unitToggleTextActive,
                      ]}
                    >
                      Phòng
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.unitToggleBtn,
                      settingInternetUnit === 'person' && styles.unitToggleBtnActive,
                    ]}
                    onPress={() => setSettingInternetUnit('person')}
                    activeOpacity={0.7}
                  >
                    <Text
                      style={[
                        styles.unitToggleText,
                        settingInternetUnit === 'person' && styles.unitToggleTextActive,
                      ]}
                    >
                      Người
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>

              <Text style={styles.fieldLabel}>
                Phí thu gom rác & Vệ sinh (VNĐ / tháng / {settingTrashUnit === 'person' ? 'người' : 'phòng'})
              </Text>
              <View style={styles.feeUnitRow}>
                <TextInput
                  style={[styles.formInput, { flex: 1 }]}
                  keyboardType="numeric"
                  value={settingTrashFee}
                  onChangeText={setSettingTrashFee}
                  placeholder="VD: 30000"
                />
                <View style={styles.unitToggleGroup}>
                  <TouchableOpacity
                    style={[
                      styles.unitToggleBtn,
                      settingTrashUnit === 'room' && styles.unitToggleBtnActive,
                    ]}
                    onPress={() => setSettingTrashUnit('room')}
                    activeOpacity={0.7}
                  >
                    <Text
                      style={[
                        styles.unitToggleText,
                        settingTrashUnit === 'room' && styles.unitToggleTextActive,
                      ]}
                    >
                      Phòng
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.unitToggleBtn,
                      settingTrashUnit === 'person' && styles.unitToggleBtnActive,
                    ]}
                    onPress={() => setSettingTrashUnit('person')}
                    activeOpacity={0.7}
                  >
                    <Text
                      style={[
                        styles.unitToggleText,
                        settingTrashUnit === 'person' && styles.unitToggleTextActive,
                      ]}
                    >
                      Người
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>

              <Text style={styles.fieldLabel}>Ngày hạn thanh toán mặc định hàng tháng (1 - 31)</Text>
              <TextInput
                style={styles.formInput}
                keyboardType="number-pad"
                value={settingPaymentDueDay}
                onChangeText={setSettingPaymentDueDay}
                placeholder="Nhập ngày (1 - 31), VD: 25"
                maxLength={2}
              />
            </ScrollView>

            <View style={styles.modalFooter}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={handleCloseModal}
                disabled={isSavingUtility}
              >
                <Text style={styles.modalCancelText}>Hủy</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalSubmitBtn, isSavingUtility && { opacity: 0.6 }]}
                onPress={handleSaveUtilities}
                disabled={isSavingUtility}
              >
                <Text style={styles.modalSubmitText}>
                  {isSavingUtility ? 'Đang lưu...' : 'Lưu đơn giá'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
          <InAppToast message={toastMessage} />
        </SafeAreaView>
      </Modal>

      {/* Modal Chuyển dãy trọ / Thêm dãy trọ mới */}
      <HouseSwitcherModal
        visible={isHouseSwitcherOpen}
        mode="switch"
        onClose={() => setIsHouseSwitcherOpen(false)}
        onSwitched={(houseName) => showToast(`Đã chuyển sang ${houseName}`)}
        onCreated={(houseName) => showToast(`Đã thêm và chuyển sang ${houseName}`)}
      />

      {/* Reusable In-App Confirm Modal */}
      {confirmConfig && (
        <ConfirmModal
          visible={confirmConfig.visible}
          title={confirmConfig.title}
          message={confirmConfig.message}
          subMessage={confirmConfig.subMessage}
          confirmText={confirmConfig.confirmText}
          cancelText={confirmConfig.cancelText}
          confirmVariant={confirmConfig.variant}
          onConfirm={confirmConfig.onConfirm}
          onCancel={() => setConfirmConfig(null)}
        />
      )}

      {/* In-App Toast */}
      <InAppToast message={toastMessage} />
    </View>
  )
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#0f172a',
  },
  rowSub: {
    fontSize: 12,
    color: '#64748b',
    marginTop: 2,
  },
  dangerLinkBtn: {
    marginTop: 14,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#fecaca',
    backgroundColor: '#fef2f2',
    alignItems: 'center',
  },
  dangerLinkBtnText: {
    color: '#b91c1c',
    fontSize: 13,
    fontWeight: '600',
  },
  header: {
    backgroundColor: '#0f172a',
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 14,
    height: 68,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#1e293b',
  },
  backBtn: {
    width: 34,
    height: 34,
    borderRadius: 8,
    backgroundColor: '#1e293b',
    borderWidth: 1,
    borderColor: '#334155',
    justifyContent: 'center',
    alignItems: 'center',
  },
  backBtnText: {
    fontSize: 18,
    fontWeight: '700',
    color: '#f8fafc',
  },
  headerTextGroup: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#f8fafc',
    letterSpacing: -0.3,
  },
  headerSubtitle: {
    fontSize: 12,
    color: '#94a3b8',
    marginTop: 2,
  },
  container: {
    flexGrow: 1,
    backgroundColor: '#f8fafc',
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 14,
  },
  profileBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginBottom: 10,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 1,
  },
  avatarCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#2563eb',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10,
  },
  avatarText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '800',
  },
  profileName: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0f172a',
  },
  profileEmail: {
    fontSize: 11.5,
    color: '#64748b',
    marginTop: 0,
  },
  roleBadge: {
    alignSelf: 'flex-start',
    backgroundColor: '#eff6ff',
    paddingHorizontal: 7,
    paddingVertical: 1.5,
    borderRadius: 5,
    marginTop: 3,
  },
  roleBadgeText: {
    fontSize: 9.5,
    fontWeight: '700',
    color: '#1d4ed8',
  },
  groupHeader: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#64748b',
    letterSpacing: 0.6,
    marginBottom: 4,
    marginLeft: 4,
  },
  groupCard: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginBottom: 10,
    overflow: 'hidden',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 3,
    elevation: 1,
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  rowLeft: {
    flex: 1,
    paddingRight: 12,
  },
  rowTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: '#0f172a',
  },
  rowDesc: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 2,
  },
  chevronIcon: {
    fontSize: 18,
    color: '#94a3b8',
    fontWeight: '600',
  },
  rowDivider: {
    height: 1,
    backgroundColor: '#f1f5f9',
    marginLeft: 16,
  },
  logoutTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#dc2626',
  },
  logoutDesc: {
    fontSize: 11,
    color: '#ef4444',
    marginTop: 2,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '85%',
    paddingBottom: 24,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0f172a',
  },
  modalCloseText: {
    fontSize: 18,
    color: '#94a3b8',
    fontWeight: '700',
    padding: 4,
  },
  modalScroll: {
    paddingHorizontal: 20,
    paddingVertical: 14,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
    marginBottom: 4,
    marginTop: 10,
  },
  formInput: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    color: '#0f172a',
  },
  feeUnitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  unitToggleGroup: {
    flexDirection: 'row',
    backgroundColor: '#f1f5f9',
    borderRadius: 8,
    padding: 2,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  unitToggleBtn: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unitToggleBtnActive: {
    backgroundColor: '#0f172a',
  },
  unitToggleText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748b',
  },
  unitToggleTextActive: {
    color: '#ffffff',
    fontWeight: '700',
  },
  formInputDisabled: {
    backgroundColor: '#f1f5f9',
    color: '#94a3b8',
  },
  linkButton: {
    marginTop: 14,
    paddingVertical: 10,
    alignItems: 'center',
  },
  linkButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#2563eb',
  },
  infoBanner: {
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
    borderRadius: 10,
    padding: 12,
    marginBottom: 8,
  },
  infoBannerTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#1e40af',
    marginBottom: 2,
  },
  infoBannerDesc: {
    fontSize: 11,
    color: '#2563eb',
    lineHeight: 16,
  },
  quickBankGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 6,
    marginBottom: 6,
  },
  quickBankChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  quickBankChipActive: {
    backgroundColor: '#eff6ff',
    borderColor: '#2563eb',
  },
  quickBankChipText: {
    fontSize: 11,
    color: '#64748b',
    fontWeight: '600',
  },
  quickBankChipTextActive: {
    color: '#1d4ed8',
    fontWeight: '700',
  },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  switchLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: 1,
  },
  switchSubLabel: {
    fontSize: 10,
    color: '#64748b',
    lineHeight: 13.5,
  },
  subChoiceBox: {
    backgroundColor: '#f1f5f9',
    padding: 8,
    borderRadius: 8,
    marginTop: 4,
    marginLeft: 10,
  },
  subChoiceLabel: {
    fontSize: 10,
    fontWeight: '600',
    color: '#475569',
  },
  choiceBtn: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 4,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  choiceBtnActive: {
    backgroundColor: '#2563eb',
    borderColor: '#2563eb',
  },
  choiceBtnText: {
    fontSize: 10,
    color: '#475569',
    fontWeight: '600',
  },
  choiceBtnTextActive: {
    color: '#ffffff',
    fontWeight: '700',
  },
  infoCardBlock: {
    backgroundColor: '#f8fafc',
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  infoCardTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0f172a',
  },
  infoCardVersion: {
    fontSize: 11,
    fontWeight: '600',
    color: '#2563eb',
    marginTop: 2,
  },
  infoCardDesc: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 4,
  },
  infoCardSubtitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#1e293b',
    marginBottom: 4,
  },
  infoCardLine: {
    fontSize: 11,
    color: '#475569',
    lineHeight: 18,
  },
  modalFooter: {
    flexDirection: 'row',
    paddingHorizontal: 20,
    paddingTop: 12,
    gap: 12,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  modalCancelBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 8,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
  },
  modalCancelText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748b',
  },
  modalSubmitBtn: {
    flex: 1.5,
    paddingVertical: 11,
    borderRadius: 8,
    backgroundColor: '#0f172a',
    alignItems: 'center',
  },
  modalSubmitText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#ffffff',
  },
})
