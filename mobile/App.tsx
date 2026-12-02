import React, { useState } from 'react'
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native'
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
import LandlordAiModal from './src/components/LandlordAiModal'

function MainApp() {
  const { user, isAuthenticated } = useAuth()
  const { getRoomsByOwner } = useRooms()
  const { pendingCount: pendingAppointmentsCount } = useAppointments()
  const { isModalOpen, closeNotifications } = useNotifications()
  const [activeTab, setActiveTab] = useState<TabType>('dashboard')
  const [tabPayload, setTabPayload] = useState<any>(null)
  const [isAiChatOpen, setIsAiChatOpen] = useState(false)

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
