/**
 * Mobile API Client Service
 * Connects React Native (Expo) App to Express Backend RESTful APIs
 */

import { Platform, NativeModules } from 'react-native'
import Constants from 'expo-constants'

// Biến môi trường cấu hình URL API (ưu tiên cao nhất cho môi trường Production / Staging / Local)
const ENV_API_URL = (process.env.EXPO_PUBLIC_API_URL || '').trim()

function normalizeApiBaseUrl(raw: string): string {
  const cleaned = raw.trim().replace(/\/+$/, '')
  if (!cleaned) return ''
  return cleaned.endsWith('/api') ? cleaned : `${cleaned}/api`
}

/**
 * Trích xuất địa chỉ IP của máy tính từ bất kỳ định dạng URL nào của Expo / React Native:
 * - hostUri: "192.168.x.x:8081"
 * - experienceUrl: "exp://192.168.x.x:8081"
 * - linkingUri: "exp://192.168.x.x:8081"
 * - scriptURL: "http://192.168.x.x:8081/index.bundle?..."
 */
const extractHost = (urlOrUri: string | undefined | null): string | null => {
  if (!urlOrUri || typeof urlOrUri !== 'string') return null
  const cleaned = urlOrUri.replace(/^[a-zA-Z]+:\/\//, '').split('/')[0]
  const host = cleaned.split(':')[0]
  if (host && host !== 'localhost' && host !== '127.0.0.1' && host !== '0.0.0.0') {
    return host
  }
  return null
}

export const getDevServerHost = (): string | null => {
  try {
    const candidate =
      extractHost(Constants.expoConfig?.hostUri) ||
      extractHost((Constants as any).manifest2?.extra?.expoClient?.hostUri) ||
      extractHost((Constants as any).manifest?.debuggerHost) ||
      extractHost((Constants as any).experienceUrl) ||
      extractHost((Constants as any).linkingUri) ||
      extractHost(NativeModules?.SourceCode?.scriptURL)

    if (candidate) {
      return candidate
    }
  } catch {
    // ignore
  }
  return null
}

export const getDefaultHost = () => {
  // 1. Ưu tiên biến môi trường EXPO_PUBLIC_API_URL (Production / Staging / Local .env)
  if (ENV_API_URL) {
    return normalizeApiBaseUrl(ENV_API_URL)
  }

  // 2. Nếu chạy trên trình duyệt web
  if (Platform.OS === 'web') {
    return 'http://localhost:5000/api'
  }

  // 3. Tự động nhận diện IP máy tính từ mã QR Expo / Metro Bundler
  const autoHost = getDevServerHost()
  if (autoHost) {
    return `http://${autoHost}:5000/api`
  }

  // 4. Fallback mặc định cho máy ảo / local
  return Platform.OS === 'android' ? 'http://10.0.2.2:5000/api' : 'http://localhost:5000/api'
}

let customApiUrl: string | null = null
let currentAuthToken: string | null = null

export const setCustomApiUrl = (url: string) => {
  customApiUrl = url.replace(/\/+$/, '')
}

export const getApiBaseUrl = () => {
  return customApiUrl || getDefaultHost()
}

type AuthRevokedListener = (reason?: string, code?: string) => void
let authRevokedListener: AuthRevokedListener | null = null

export const setMobileAuthRevokedListener = (listener: AuthRevokedListener | null) => {
  authRevokedListener = listener
}

export const setMobileAuthToken = (token: string | null) => {
  currentAuthToken = token
}

export const getMobileAuthToken = () => {
  return currentAuthToken
}

async function mobileRequest<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const token = getMobileAuthToken()
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  }

  if (token) {
    headers['Authorization'] = `Bearer ${token}`
  }

  const url = `${getApiBaseUrl()}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`

  try {
    const response = await fetch(url, {
      ...options,
      headers,
    })

    const data = await response.json().catch(() => ({}))

    if (!response.ok) {
      if (response.status === 401 && token && !endpoint.startsWith('/auth/login')) {
        setMobileAuthToken(null)
        if (authRevokedListener) {
          authRevokedListener(data.message, data.code)
        }
      }
      throw new Error(data.message || `Lỗi yêu cầu máy chủ (${response.status})`)
    }

    return data as T
  } catch (error: any) {
    console.log(`[API Connection] Lỗi kết nối tới: ${url} (${error.message})`)
    throw error
  }
}

// ================= AUTH =================
export const mobileAuthApi = {
  login: async (email: string, password: string) => {
    const res = await mobileRequest<{ user: any; token: string; message?: string }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password, clientType: 'mobile' }),
    })
    if (res.token) {
      setMobileAuthToken(res.token)
    }
    return res
  },

  register: async (data: {
    fullName: string
    email: string
    password: string
    confirmPassword?: string
    phone?: string
    role?: string
    propertyName?: string
    propertyAddress?: string
    propertyImage?: string
  }) => {
    const res = await mobileRequest<{ user: any; token?: string; requiresApproval?: boolean; message?: string }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ ...data, clientType: 'mobile' }),
    })
    if (res.token) {
      setMobileAuthToken(res.token)
    }
    return res
  },

  updateProfile: async (data: { fullName?: string; phone?: string }) => {
    return await mobileRequest<{ success: boolean; message: string; user: any }>('/auth/profile', {
      method: 'PUT',
      body: JSON.stringify(data),
    })
  },

  changePassword: async (data: { email: string; oldPassword: string; newPassword: string }) => {
    return await mobileRequest<{ success: boolean; message: string }>('/auth/change-password', {
      method: 'POST',
      body: JSON.stringify(data),
    })
  },

  forgotPassword: async (email: string) => {
    return await mobileRequest<{
      success: boolean
      message: string
      mode?: string
      devOtp?: string
    }>('/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    })
  },

  resetPassword: async (data: { email: string; otp: string; newPassword: string }) => {
    return await mobileRequest<{ success: boolean; message: string }>('/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify(data),
    })
  },
}

// ================= HOUSES =================
export const mobileHouseApi = {
  getHouses: async () => {
    return await mobileRequest<{ houses: any[] }>('/houses')
  },
  createHouse: async (data: {
    name: string
    address: string
    city?: string
    district?: string
    description?: string
  }) => {
    return await mobileRequest<{ house: any; message?: string }>('/houses', {
      method: 'POST',
      body: JSON.stringify({
        ...data,
        city: data.city?.trim() || 'Đà Nẵng',
      }),
    })
  },
  updateHouse: async (id: number | string, data: any) => {
    return await mobileRequest<{ house: any; message?: string }>(`/houses/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    })
  },
  deleteHouse: async (id: number | string) => {
    return await mobileRequest<{ message?: string }>(`/houses/${id}`, {
      method: 'DELETE',
    })
  },
  getHouseUtilities: async (id: number | string = 1) => {
    return await mobileRequest<{ settings: any }>(`/houses/${id}/utilities`)
  },
  updateHouseUtilities: async (id: number | string = 1, data: any) => {
    return await mobileRequest<{ settings: any; message?: string }>(`/houses/${id}/utilities`, {
      method: 'PUT',
      body: JSON.stringify(data),
    })
  },
}

// ================= ROOMS =================
export const mobileRoomApi = {
  getRooms: async (filters: any = {}) => {
    const query = new URLSearchParams()
    if (filters.search) query.append('search', filters.search)
    if (filters.city) query.append('city', filters.city)
    if (filters.status && filters.status !== 'all') query.append('status', filters.status)
    if (filters.mine !== undefined) {
      query.append('mine', String(filters.mine))
    } else {
      query.append('mine', 'true') // Default for mobile app: landlord's own rooms
    }

    const queryString = query.toString() ? `?${query.toString()}` : ''
    return await mobileRequest<{ rooms: any[] }>(`/rooms${queryString}`)
  },

  createRoom: async (data: any) => {
    return await mobileRequest<{ room: any }>('/rooms', {
      method: 'POST',
      body: JSON.stringify(data),
    })
  },

  updateRoom: async (id: number | string, data: any) => {
    return await mobileRequest<{ room: any }>(`/rooms/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    })
  },

  publishRoom: async (id: number | string, isPublished?: boolean) => {
    return await mobileRequest<{ message: string; room: any }>(`/rooms/${id}/publish`, {
      method: 'POST',
      body: JSON.stringify({ isPublished }),
    })
  },

  deleteRoom: async (id: number | string) => {
    return await mobileRequest<{ message: string }>(`/rooms/${id}`, {
      method: 'DELETE',
    })
  },
}

// ================= TENANTS =================
export const mobileTenantApi = {
  getTenants: async () => {
    return await mobileRequest<{ tenants: any[] }>('/tenants')
  },
  createTenant: async (data: any) => {
    return await mobileRequest<{ tenant: any }>('/tenants', {
      method: 'POST',
      body: JSON.stringify(data),
    })
  },
  updateTenant: async (id: number | string, data: any) => {
    return await mobileRequest<{ tenant: any }>(`/tenants/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    })
  },
  deleteTenant: async (id: number | string) => {
    return await mobileRequest<{ message: string }>(`/tenants/${id}`, {
      method: 'DELETE',
    })
  },
}

// ================= BILLS =================
export const mobileBillApi = {
  getBills: async () => {
    return await mobileRequest<{ bills: any[] }>('/bills')
  },
  createBill: async (data: any) => {
    return await mobileRequest<{ bill: any }>('/bills', {
      method: 'POST',
      body: JSON.stringify(data),
    })
  },
  updateBill: async (id: number | string, data: any) => {
    return await mobileRequest<{ bill: any }>(`/bills/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    })
  },
  deleteBill: async (id: number | string) => {
    return await mobileRequest<{ message: string }>(`/bills/${id}`, {
      method: 'DELETE',
    })
  },
  batchScanMeters: async (payload: {
    images: string[]
    rooms: Array<{ id: number | string; roomNumber: string; oldElectric: number }>
  }) => {
    return await mobileRequest<{
      modelsReady: boolean
      aiOffline?: boolean
      message?: string
      total?: number
      matchedCount?: number
      processingMs?: number
      modelVersion?: string
      results: Array<{
        index: number
        matchedRoomId: number | string | null
        matchedRoomNumber: string
        oldElectric: number
        matchType: string
        detectedRoomCode: string
        roomConfidence: number
        detectedReading: number | null
        readingRaw: string
        readingConfidence: number
        readingEngine?: string
        meterType?: string
        roomCrop: string
        meterCrop: string
        status: 'matched' | 'warning' | 'needs_review'
        warnings: string[]
      }>
    }>('/bills/batch-scan-meters', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },
}

// ================= APPOINTMENTS =================
export const mobileAppointmentApi = {
  getAppointments: async (status?: string) => {
    const query = status && status !== 'all' ? `?status=${status}` : ''
    return await mobileRequest<{ appointments: any[] }>(`/appointments${query}`)
  },
  updateAppointmentStatus: async (
    id: number | string,
    status: string,
    extra?: { viewingDate?: string; viewingTime?: string; note?: string }
  ) => {
    return await mobileRequest<{ message: string; appointment: any }>(`/appointments/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status, ...(extra || {}) }),
    })
  },
  deleteAppointment: async (id: number | string) => {
    return await mobileRequest<{ message: string }>(`/appointments/${id}`, {
      method: 'DELETE',
    })
  },
}

// ================= PAYMENTS & VIETQR =================
export const mobilePaymentApi = {
  getHouseBanking: async (houseId: number | string = 1) => {
    return await mobileRequest<{ error: number; settings: any }>(`/payments/banking/${houseId}`)
  },
  updateHouseBanking: async (houseId: number | string = 1, data: any) => {
    return await mobileRequest<{ error: number; message: string; settings: any }>(`/payments/banking/${houseId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    })
  },
  getBillQr: async (billId: number | string) => {
    return await mobileRequest<{
      error: number
      billId: number
      roomNumber: string
      totalAmount: number
      status: string
      paymentCode: string
      qrUrl: string
      banking: any
    }>(`/payments/qr/${billId}`)
  },
  getRecentTransactions: async () => {
    return await mobileRequest<{ error: number; transactions: any[] }>('/payments/transactions')
  },
  simulatePaymentWebhook: async (data: { billId?: number | string; amount?: number; description?: string }) => {
    return await mobileRequest<{ error: number; message: string; result: any }>('/payments/simulate-webhook', {
      method: 'POST',
      body: JSON.stringify(data),
    })
  },
}

// ================= CATALOG (ROOM TYPES & AMENITIES) =================
export const mobileCatalogApi = {
  getRoomTypes: async () => {
    return await mobileRequest<{ roomTypes: Array<{ id: number; code: string; name: string; description?: string }> }>(
      `/posts/room-types/list?_t=${Date.now()}`
    )
  },
  getAmenities: async () => {
    return await mobileRequest<{ amenities: Array<{ id: number; name: string; category?: string }> }>(
      `/posts/amenities/list?_t=${Date.now()}`
    )
  },
}

// ================= NOTIFICATIONS =================
export interface AppNotification {
  id: number
  userId?: number
  boarding_house_id?: number | string | null
  house_name?: string | null
  scope?: 'global' | 'house'
  title: string
  message: string
  type?: 'approved' | 'rejected' | 'pending' | 'system' | 'appointment' | 'payment' | 'bill' | 'contract'
  link?: string | null
  is_read: boolean | number
  created_at?: string
}

export const mobileNotificationApi = {
  getNotifications: async (limit = 30) => {
    return await mobileRequest<{ notifications: AppNotification[]; unreadCount: number }>(
      `/notifications?limit=${limit}`
    )
  },
  markAsRead: async (id: number | string) => {
    return await mobileRequest<{ message: string; unreadCount: number }>(`/notifications/${id}/read`, {
      method: 'PUT',
    })
  },
  markAllAsRead: async () => {
    return await mobileRequest<{ message: string; unreadCount: number }>('/notifications/read-all', {
      method: 'PUT',
    })
  },
  deleteNotification: async (id: number | string) => {
    return await mobileRequest<{ message: string; unreadCount: number }>(`/notifications/${id}`, {
      method: 'DELETE',
    })
  },
  registerPushToken: async (token: string, platform: string) => {
    return await mobileRequest<{ message: string }>('/notifications/push-token', {
      method: 'POST',
      body: JSON.stringify({ token, platform }),
    })
  },
  unregisterPushToken: async (token: string) => {
    return await mobileRequest<{ message: string }>('/notifications/push-token', {
      method: 'DELETE',
      body: JSON.stringify({ token }),
    })
  },
}

// ================= LANDLORD LOCAL AI ASSISTANT =================
export interface LandlordAiHighlight {
  label: string
  value: string
  tone?: 'success' | 'danger' | 'warning' | 'neutral'
}

export interface LandlordAiContext {
  lastRoom?: string
  lastMonth?: number
  lastYear?: number
  lastIntent?: string
}

export interface LandlordAiQuickAction {
  id: string
  type: 'copy_text' | 'open_zalo' | 'call_phone' | 'mark_bill_paid' | 'confirm_appointment'
  label: string
  tone?: 'primary' | 'success' | 'neutral'
  text?: string
  phone?: string
  billId?: number | string
  roomNumber?: string
  amount?: number
  paymentMethod?: 'cash' | 'banking'
  appointmentId?: number | string
}

export interface LandlordAiResponse {
  intent: string
  answer: string
  highlights?: LandlordAiHighlight[]
  quickActions?: LandlordAiQuickAction[]
  actionTab?: 'dashboard' | 'rooms' | 'appointments' | 'tenants' | 'bills' | 'settings'
  actionPayload?: any
  actionLabel?: string
  suggestions?: string[]
  context?: LandlordAiContext
}

export const mobileLandlordAiApi = {
  ask: async (question: string, context?: LandlordAiContext, boardingHouseId?: number | string | null) => {
    const parsedHouseId =
      boardingHouseId != null && boardingHouseId !== '' && !isNaN(Number(boardingHouseId))
        ? Number(boardingHouseId)
        : undefined
    return await mobileRequest<LandlordAiResponse>('/landlord-ai/ask', {
      method: 'POST',
      body: JSON.stringify({
        question,
        context,
        ...(parsedHouseId != null ? { boardingHouseId: parsedHouseId } : {}),
      }),
    })
  },
}
