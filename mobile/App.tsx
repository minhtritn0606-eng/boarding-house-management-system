import React, { useEffect, useState } from 'react'
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native'
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context'
import { StatusBar } from 'expo-status-bar'
import { AuthProvider, useAuth } from './src/context/AuthContext'
import { RoomProvider, useRooms } from './src/context/RoomContext'
import { TenantProvider } from './src/context/TenantContext'
import { BillProvider } from './src/context/BillContext'
import { AppointmentProvider, useAppointments } from './src/context/AppointmentContext'
import { NotificationProvider, useNotifications } from './src/context/NotificationContext'

import AuthScreen from './src/screens/AuthScreen'
import HouseSelectScreen from './src/screens/HouseSelectScreen'
import HomeScreen from './src/screens/HomeScreen'
import RoomsScreen from './src/screens/RoomsScreen'
import AppointmentsScreen from './src/screens/AppointmentsScreen'
import TenantsScreen from './src/screens/TenantsScreen'
import BillsScreen from './src/screens/BillsScreen'
import SettingsScreen from './src/screens/SettingsScreen'
import BottomTabBar, { type TabType } from './src/components/BottomTabBar'
import NotificationsModal from './src/components/NotificationsModal'
import LandlordAiModal from './src/components/LandlordAiModal'

function MainApp() {
  const { user, isAuthenticated, isRestoringSession } = useAuth()
  const { getRoomsByOwner, hasLoadedHouses, needsHouseSelection } = useRooms()
  const { pendingCount: pendingAppointmentsCount } = useAppointments()
  const { isModalOpen, closeNotifications } = useNotifications()
  const [activeTab, setActiveTab] = useState<TabType>('dashboard')
  const [tabPayload, setTabPayload] = useState<any>(null)
  const [isAiChatOpen, setIsAiChatOpen] = useState(false)

  // Đặt lại toàn bộ trạng thái điều hướng & modal khi đăng xuất hoặc đổi tài khoản
  useEffect(() => {
    if (!isAuthenticated) {
      setActiveTab('dashboard')
      setTabPayload(null)
      setIsAiChatOpen(false)
    }
  }, [isAuthenticated, user?.id])

  const handleNavigate = (tab: TabType, payload?: any) => {
    setTabPayload(payload || null)
    setActiveTab(tab)
  }

  const handleTabChange = (tab: TabType) => {
    setTabPayload(null)
    setActiveTab(tab)
  }

  // Chờ đọc phiên đăng nhập từ bộ nhớ máy trước khi quyết định hiển thị màn hình
  if (isRestoringSession) {
    return (
      <SafeAreaView style={styles.bootContainer}>
        <StatusBar style="light" />
        <Text style={styles.bootBrand}>BoardingHouse</Text>
        <ActivityIndicator size="small" color="#60a5fa" style={{ marginTop: 16 }} />
        <Text style={styles.bootSubtitle}>Đang khôi phục phiên đăng nhập...</Text>
      </SafeAreaView>
    )
  }

  if (!isAuthenticated) {
    return (
      <>
        <StatusBar style="light" />
        <AuthScreen />
      </>
    )
  }

  // Chờ tải xong danh sách dãy trọ sau khi đăng nhập / mở lại ứng dụng
  if (!hasLoadedHouses) {
    return (
      <SafeAreaView style={styles.bootContainer}>
        <StatusBar style="light" />
        <Text style={styles.bootBrand}>BoardingHouse</Text>
        <ActivityIndicator size="small" color="#60a5fa" style={{ marginTop: 16 }} />
        <Text style={styles.bootSubtitle}>Đang tải danh sách dãy trọ...</Text>
      </SafeAreaView>
    )
  }

  // Đã đăng nhập -> sau khi đăng nhập hoặc tắt đa nhiệm mở lại ứng dụng luôn vào trang chọn dãy trọ
  if (needsHouseSelection) {
    return (
      <>
        <StatusBar style="light" />
        <HouseSelectScreen />
      </>
    )
  }

  const myRooms = getRoomsByOwner(user?.email)
  const availableRoomsCount = myRooms.filter((r) => r.status === 'available').length

  const renderActiveScreen = () => {
    switch (activeTab) {
      case 'dashboard':
        return <HomeScreen onNavigateTab={handleNavigate} />
      case 'rooms':
        return <RoomsScreen onNavigateTab={handleNavigate} initialAction={tabPayload} />
      case 'appointments':
        return <AppointmentsScreen onNavigateTab={handleNavigate} initialAction={tabPayload} />
      case 'tenants':
        return <TenantsScreen onNavigateTab={handleNavigate} initialAction={tabPayload} />
      case 'bills':
        return <BillsScreen onNavigateTab={handleNavigate} initialAction={tabPayload} />
      case 'settings':
        return (
          <SettingsScreen
            onNavigateTab={handleNavigate}
            onNavigateBack={() => setActiveTab('dashboard')}
          />
        )
      default:
        return <HomeScreen onNavigateTab={handleNavigate} />
    }
  }

  return (
    <SafeAreaView style={styles.mainContainer} edges={['top', 'left', 'right']}>
      <StatusBar style="light" />
      <View style={styles.screenWrapper}>
        {renderActiveScreen()}

        {/* Floating Minimalist AI Chat Bubble */}
        {activeTab !== 'settings' && !isAiChatOpen && (
          <TouchableOpacity
            style={styles.aiBubbleBtn}
            onPress={() => setIsAiChatOpen(true)}
            activeOpacity={0.85}
          >
            <Text style={styles.aiBubbleText}>AI</Text>
          </TouchableOpacity>
        )}
      </View>
      <BottomTabBar
        activeTab={activeTab}
        onTabChange={handleTabChange}
        availableRoomsCount={availableRoomsCount}
        pendingAppointmentsCount={pendingAppointmentsCount}
      />
      <NotificationsModal
        visible={isModalOpen}
        onClose={closeNotifications}
        onNavigateTab={handleNavigate}
      />
      <LandlordAiModal
        visible={isAiChatOpen}
        onClose={() => setIsAiChatOpen(false)}
        onNavigateTab={handleNavigate}
      />
    </SafeAreaView>
  )
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <RoomProvider>
          <TenantProvider>
            <BillProvider>
              <AppointmentProvider>
                <NotificationProvider>
                  <MainApp />
                </NotificationProvider>
              </AppointmentProvider>
            </BillProvider>
          </TenantProvider>
        </RoomProvider>
      </AuthProvider>
    </SafeAreaProvider>
  )
}

const styles = StyleSheet.create({
  bootContainer: {
    flex: 1,
    backgroundColor: '#0f172a',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  bootBrand: {
    fontSize: 22,
    fontWeight: '800',
    color: '#ffffff',
    letterSpacing: -0.4,
  },
  bootSubtitle: {
    fontSize: 13,
    color: '#94a3b8',
    marginTop: 10,
  },
  mainContainer: {
    flex: 1,
    backgroundColor: '#0f172a',
  },
  screenWrapper: {
    flex: 1,
    position: 'relative',
  },
  aiBubbleBtn: {
    position: 'absolute',
    right: 16,
    bottom: 16,
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#0037aeff',
    borderWidth: 1.5,
    borderColor: '#60a5fa',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#2563eb',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 6,
    zIndex: 50,
  },
  aiBubbleText: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#ffffff',
    letterSpacing: 0.5,
  },
})
