import React, { useState } from 'react'
import { View, StyleSheet } from 'react-native'
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context'
import { StatusBar } from 'expo-status-bar'
import { AuthProvider, useAuth } from './src/context/AuthContext'
import { RoomProvider, useRooms } from './src/context/RoomContext'
import { TenantProvider } from './src/context/TenantContext'
import { BillProvider } from './src/context/BillContext'
import { AppointmentProvider, useAppointments } from './src/context/AppointmentContext'
import { NotificationProvider, useNotifications } from './src/context/NotificationContext'

import AuthScreen from './src/screens/AuthScreen'
import HomeScreen from './src/screens/HomeScreen'
import RoomsScreen from './src/screens/RoomsScreen'
import AppointmentsScreen from './src/screens/AppointmentsScreen'
import TenantsScreen from './src/screens/TenantsScreen'
import BillsScreen from './src/screens/BillsScreen'
import SettingsScreen from './src/screens/SettingsScreen'
import BottomTabBar, { type TabType } from './src/components/BottomTabBar'
import NotificationsModal from './src/components/NotificationsModal'

function MainApp() {
  const { user, isAuthenticated } = useAuth()
  const { rooms, getRoomsByOwner } = useRooms()
  const { pendingCount: pendingAppointmentsCount } = useAppointments()
  const { isModalOpen, closeNotifications } = useNotifications()
  const [activeTab, setActiveTab] = useState<TabType>('dashboard')
  const [tabPayload, setTabPayload] = useState<any>(null)

  const handleNavigate = (tab: TabType, payload?: any) => {
    setTabPayload(payload || null)
    setActiveTab(tab)
  }

  const handleTabChange = (tab: TabType) => {
    setTabPayload(null)
    setActiveTab(tab)
  }

  if (!isAuthenticated) {
    return (
      <>
        <StatusBar style="light" />
        <AuthScreen />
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
      <View style={styles.screenWrapper}>{renderActiveScreen()}</View>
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
  mainContainer: {
    flex: 1,
    backgroundColor: '#0f172a',
  },
  screenWrapper: {
    flex: 1,
  },
})
