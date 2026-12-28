/**
 * Expo Push Notifications Helper (Mobile)
 * Xin quyền nhận thông báo, lấy Expo Push Token và gửi lên Backend
 * để chủ trọ nhận thông báo lịch hẹn / thanh toán ngay cả khi đóng ứng dụng.
 */

import { Platform } from 'react-native'
import Constants from 'expo-constants'
import { mobileNotificationApi } from './api'

let cachedExpoPushToken: string | null = null

function getNotificationsModule(): any | null {
  try {
    // Load an toàn để không crash trên Web hoặc môi trường chưa link native module
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    return require('expo-notifications')
  } catch {
    return null
  }
}

export function configureForegroundNotificationHandler() {
  if (Platform.OS === 'web') return
  const Notifications = getNotificationsModule()
  if (!Notifications?.setNotificationHandler) return

  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldPlaySound: true,
      shouldSetBadge: true,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  })
}

export async function registerForExpoPushNotifications(): Promise<string | null> {
  if (Platform.OS === 'web') return null

  const Notifications = getNotificationsModule()
  if (!Notifications) return null

  // Trên Expo Go (SDK 53+), Android không hỗ trợ remote push token; cần EAS projectId
  const isExpoGo =
    Constants?.appOwnership === 'expo' ||
    (Constants as any)?.executionEnvironment === 'storeClient'
  const projectId =
    Constants?.expoConfig?.extra?.eas?.projectId ||
    (Constants as any)?.easConfig?.projectId ||
    undefined

  if ((Platform.OS === 'android' && isExpoGo) || !projectId) {
    return null
  }

  try {
    if (Platform.OS === 'android' && Notifications.setNotificationChannelAsync) {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'Thông báo BoardingHouse',
        importance: Notifications.AndroidImportance?.MAX ?? 5,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#2563EB',
      })
    }

    const { status: existingStatus } = await Notifications.getPermissionsAsync()
    let finalStatus = existingStatus
    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync()
      finalStatus = status
    }

    if (finalStatus !== 'granted') {
      return null
    }

    const tokenResponse = await Notifications.getExpoPushTokenAsync({ projectId })
    const token = tokenResponse?.data || null

    if (token) {
      cachedExpoPushToken = token
      await mobileNotificationApi.registerPushToken(token, Platform.OS)
    }

    return token
  } catch (err) {
    console.warn('[PushNotifications] Không thể đăng ký Expo Push Token:', err)
    return null
  }
}

export async function unregisterExpoPushNotifications(): Promise<void> {
  if (!cachedExpoPushToken) return
  const token = cachedExpoPushToken
  cachedExpoPushToken = null
  try {
    await mobileNotificationApi.unregisterPushToken(token)
  } catch {
    // Bỏ qua lỗi mạng khi đăng xuất
  }
}

export function subscribePushNotificationEvents(callbacks: {
  onReceive?: () => void
  onOpen?: () => void
}): () => void {
  if (Platform.OS === 'web') return () => {}
  const Notifications = getNotificationsModule()
  if (!Notifications) return () => {}

  const subReceive = Notifications.addNotificationReceivedListener?.(() => {
    callbacks.onReceive?.()
  })
  const subResponse = Notifications.addNotificationResponseReceivedListener?.(() => {
    callbacks.onOpen?.()
  })

  return () => {
    subReceive?.remove?.()
    subResponse?.remove?.()
  }
}
