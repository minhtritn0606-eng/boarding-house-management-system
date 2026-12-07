/**
 * Web API Client Service
 * Connects React Frontend to Express Backend RESTful APIs
 */

export const API_BASE_URL = (import.meta.env.VITE_API_URL || 'http://localhost:5000/api').replace(/\/+$/, '')

const TOKEN_KEY = 'boarding_house_token'

export function getAuthToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

export function setAuthToken(token: string | null): void {
  try {
    if (token) {
      localStorage.setItem(TOKEN_KEY, token)
    } else {
      localStorage.removeItem(TOKEN_KEY)
    }
  } catch (e) {
    console.error('Failed to set auth token', e)
  }
}

async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const token = getAuthToken()
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  }

  if (token) {
    headers['Authorization'] = `Bearer ${token}`
  }

  const url = `${API_BASE_URL}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`

  const response = await fetch(url, {
    ...options,
    headers,
  })

  const data = await response.json().catch(() => ({}))

  if (!response.ok) {
    if (response.status === 401 && token && !endpoint.startsWith('/auth/login')) {
      setAuthToken(null)
      try {
        localStorage.removeItem('boarding_house_auth_user')
      } catch {}
      window.dispatchEvent(new Event('auth-expired'))
      if (data.code === 'ACCOUNT_LOCKED') {
        try {
          sessionStorage.setItem(
            'auth_notice_error',
            data.message || 'Tài khoản của bạn đã bị Quản trị viên tạm khóa. Phiên đăng nhập đã kết thúc.'
          )
        } catch {}
        if (typeof window !== 'undefined' && window.location.pathname !== '/login') {
          window.location.href = '/login'
        }
      }
    }
    throw new Error(data.message || `Lỗi yêu cầu máy chủ (Mã: ${response.status})`)
  }

  return data as T
}

// ================= AUTH API =================
export const authApi = {
  login: async (email: string, password: string) => {
    const res = await request<{ user: any; token: string; message?: string }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    })
    if (res.token) {
      setAuthToken(res.token)
    }
    return res
  },

  register: async (data: {
    fullName: string
    email: string
    password: string
    phone?: string
    role?: string
    propertyName?: string
    propertyAddress?: string
    propertyImage?: string
  }) => {
    const res = await request<{ user: any; token?: string; requiresApproval?: boolean; message?: string }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(data),
    })
    if (res.token) {
      setAuthToken(res.token)
    }
    return res
  },

  forgotPassword: async (email: string) => {
    return await request<{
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
    return await request<{ success: boolean; message: string }>('/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify(data),
    })
  },

  updateProfile: async (data: { fullName?: string; phone?: string }) => {
    return await request<{ success: boolean; message: string; user: any }>('/auth/profile', {
      method: 'PUT',
      body: JSON.stringify(data),
    })
  },

  changePassword: async (data: { email?: string; oldPassword: string; newPassword: string }) => {
    return await request<{ success: boolean; message: string }>('/auth/change-password', {
      method: 'POST',
      body: JSON.stringify(data),
    })
  },
}

// ================= HOUSES API =================
export const houseApi = {
  getHouses: async () => {
    return await request<{ houses: any[] }>('/houses')
  },
  createHouse: async (data: { name: string; address: string; city: string; description?: string }) => {
    return await request<{ house: any }>('/houses', {
      method: 'POST',
      body: JSON.stringify(data),
    })
  },
}

// ================= ROOMS API =================
export interface RoomFilterParams {
  search?: string
  city?: string
  minPrice?: number
  maxPrice?: number
  roomType?: string
  status?: string
  public?: boolean
  mine?: boolean
}

export const postApi = {
  getPublishedPosts: async (filters: RoomFilterParams = {}) => {
    const query = new URLSearchParams()
    if (filters.search) query.append('search', filters.search)
    if (filters.city) query.append('city', filters.city)
    if (filters.minPrice !== undefined) query.append('minPrice', String(filters.minPrice))
    if (filters.maxPrice !== undefined) query.append('maxPrice', String(filters.maxPrice))
    if (filters.roomType && filters.roomType !== 'all') query.append('roomType', filters.roomType)
    if (filters.status && filters.status !== 'all') query.append('status', filters.status)
    if (filters.mine !== undefined) query.append('mine', String(filters.mine))

    const queryString = query.toString() ? `?${query.toString()}` : ''
    return await request<{ posts: any[]; rooms: any[] }>(`/posts${queryString}`)
  },

  getMyPosts: async (ownerEmail?: string) => {
    const query = new URLSearchParams()
    query.append('mine', 'true')
    if (ownerEmail) query.append('ownerEmail', ownerEmail)
    return await request<{ posts: any[]; rooms: any[] }>(`/posts?${query.toString()}`)
  },

  getPostDetails: async (id: number | string) => {
    return await request<{ post: any; room: any }>(`/posts/${id}`)
  },

  createPost: async (data: {
    boardingHouseId?: number | string
    title: string
    description?: string
    price: number
    roomType?: string
    area?: number
    amenities?: string
    images?: string[]
    address?: string
    city?: string
    district?: string
    latitude?: number
    longitude?: number
    contactPhone?: string
    contactName?: string
    isPublished?: boolean
  }) => {
    return await request<{ post: any; room: any }>('/posts', {
      method: 'POST',
      body: JSON.stringify(data),
    })
  },

  updatePost: async (id: number | string, data: Partial<any>) => {
    return await request<{ post: any; room: any }>(`/posts/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    })
  },

  deletePost: async (id: number | string) => {
    return await request<{ message: string }>(`/posts/${id}`, {
      method: 'DELETE',
    })
  },

  trackView: async (id: number | string) => {
    return await request<{ success: boolean }>(`/posts/${id}/track-view`, {
      method: 'POST',
    })
  },

  trackContact: async (id: number | string, type: 'call' | 'zalo' = 'call') => {
    return await request<{ success: boolean }>(`/posts/${id}/track-contact`, {
      method: 'POST',
      body: JSON.stringify({ type }),
    })
  },

  getAmenities: async () => {
    return await request<{ amenities: any[] }>('/posts/amenities/list')
  },

  getRoomTypes: async () => {
    return await request<{ roomTypes: Array<{ id: number; code: string; name: string; description?: string }> }>(
      '/posts/room-types/list'
    )
  },
}

// Giữ lại alias roomApi để tương thích 100% với các component React hiện tại của Web
export const roomApi = {
  getPublishedRooms: postApi.getPublishedPosts,
  getRoomDetails: postApi.getPostDetails,
  createRoom: postApi.createPost,
  updateRoom: postApi.updatePost,
  deleteRoom: postApi.deletePost,
  trackView: postApi.trackView,
  trackContact: postApi.trackContact,
  getAmenities: postApi.getAmenities,
  getRoomTypes: postApi.getRoomTypes,
  publishRoom: async (id: number | string) => {
    return await request<{ room: any }>(`/rooms/${id}/publish`, {
      method: 'POST',
    })
  },
}

// ================= TENANTS & CONTRACTS API =================
export const tenantApi = {
  getTenants: async () => {
    return await request<{ tenants: any[] }>('/tenants')
  },
  createTenant: async (data: any) => {
    return await request<{ tenant: any }>('/tenants', {
      method: 'POST',
      body: JSON.stringify(data),
    })
  },
  updateTenant: async (id: number | string, data: any) => {
    return await request<{ tenant: any }>(`/tenants/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    })
  },
  deleteTenant: async (id: number | string) => {
    return await request<{ message: string }>(`/tenants/${id}`, {
      method: 'DELETE',
    })
  },
}

export const contractApi = {
  getContracts: async () => {
    return await request<{ contracts: any[] }>('/contracts')
  },
  createContract: async (data: any) => {
    return await request<{ contract: any }>('/contracts', {
      method: 'POST',
      body: JSON.stringify(data),
    })
  },
}

// ================= BILLS API =================
export const billApi = {
  getBills: async () => {
    return await request<{ bills: any[] }>('/bills')
  },
  createBill: async (data: any) => {
    return await request<{ bill: any }>('/bills', {
      method: 'POST',
      body: JSON.stringify(data),
    })
  },
  updateBill: async (id: number | string, data: any) => {
    return await request<{ bill: any }>(`/bills/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    })
  },
  deleteBill: async (id: number | string) => {
    return await request<{ message: string }>(`/bills/${id}`, {
      method: 'DELETE',
    })
  },
}

// ================= ADMIN API =================
export interface AdminStats {
  users: {
    total_users: number
    total_landlords: number
    total_posters?: number
    total_tenants: number
    total_admins: number
    total_visitors: number
    pending_approvals?: number
  }
  rooms: {
    total_rooms: number
    published_rooms: number
    hidden_rooms: number
    rented_rooms: number
    available_rooms: number
    average_price: number | null
  }
  houses: {
    total_houses: number
  }
  posts?: {
    total_posts: number
    active_posts: number
    pending_posts: number
    rejected_posts: number
    ai_flagged_posts: number
  }
  bills: {
    total_bills: number
    paid_bills: number
    unpaid_bills: number
    total_revenue: number
  }
}

export interface AdminAnalytics {
  postsByMonth: { ym: string; label: string; count: number }[]
  usersByMonth: { ym: string; label: string; count: number }[]
  roomsByDistrict: { district: string; count: number }[]
  priceDistribution: { label: string; count: number }[]
  postStatusBreakdown: {
    approved?: number
    pending?: number
    needs_review?: number
    rejected?: number
    hidden?: number
    expired?: number
  }
  aiModelInfo: {
    version: string
    llmModel: string
    llmEnabled: boolean
    checks: string[]
  }
}

export const adminApi = {
  getStats: async () => {
    return await request<AdminStats>('/admin/stats')
  },

  getAnalytics: async () => {
    return await request<AdminAnalytics>('/admin/analytics')
  },

  getUsers: async (params: { search?: string; role?: string; approvalStatus?: string } = {}) => {
    const query = new URLSearchParams()
    if (params.search) query.append('search', params.search)
    if (params.role && params.role !== 'all') query.append('role', params.role)
    if (params.approvalStatus && params.approvalStatus !== 'all') query.append('approvalStatus', params.approvalStatus)
    const qs = query.toString() ? `?${query.toString()}` : ''
    return await request<{ users: any[] }>(`/admin/users${qs}`)
  },

  getPendingUsers: async () => {
    return await request<{ users: any[] }>('/admin/pending-users')
  },

  updateUserApproval: async (userId: number | string, status: 'approved' | 'rejected', reason?: string) => {
    return await request<{ message: string; userId: number; status: string; emailSent?: boolean; emailError?: string }>(
      `/admin/users/${userId}/approval`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status, reason }),
      }
    )
  },

  updateUserRole: async (userId: number | string, role: string) => {
    return await request<{ message: string; userId: number; role: string }>(`/admin/users/${userId}/role`, {
      method: 'PUT',
      body: JSON.stringify({ role }),
    })
  },

  deleteUser: async (userId: number | string) => {
    return await request<{ message: string; userId: number }>(`/admin/users/${userId}`, {
      method: 'DELETE',
    })
  },

  getUserDetail: async (userId: number | string) => {
    return await request<{ user: any; houses: any[]; posts: any[]; activityLogs: any[] }>(
      `/admin/users/${userId}/detail`
    )
  },

  updateUserInfo: async (
    userId: number | string,
    data: { fullName: string; phone?: string; role?: string }
  ) => {
    return await request<{ message: string; userId: number }>(`/admin/users/${userId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    })
  },

  toggleUserLock: async (userId: number | string) => {
    return await request<{ message: string; userId: number; isLocked: boolean }>(
      `/admin/users/${userId}/lock`,
      { method: 'PATCH' }
    )
  },

  getPhysicalRooms: async (params: { search?: string; status?: string; houseId?: string } = {}) => {
    const query = new URLSearchParams()
    if (params.search) query.append('search', params.search)
    if (params.status && params.status !== 'all') query.append('status', params.status)
    if (params.houseId && params.houseId !== 'all') query.append('houseId', params.houseId)
    const qs = query.toString() ? `?${query.toString()}` : ''
    return await request<{ rooms: any[] }>(`/admin/physical-rooms${qs}`)
  },

  updatePhysicalRoom: async (
    roomId: number | string,
    data: { title: string; price: number; area: number; status: string }
  ) => {
    return await request<{ message: string; roomId: number }>(`/admin/physical-rooms/${roomId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    })
  },

  getPostDetail: async (postId: number | string) => {
    return await request<{ post: any; aiAnalysis: any; moderationHistory: any[] }>(
      `/admin/posts/${postId}/detail`
    )
  },

  requestPostRevision: async (postId: number | string, reason: string) => {
    return await request<{ message: string; postId: number }>(`/admin/rooms/${postId}/request-revision`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    })
  },

  updatePostModerationStatus: async (postId: number | string, status: string, note?: string) => {
    return await request<{ message: string; postId: number; status: string }>(
      `/admin/rooms/${postId}/moderation-status`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status, note }),
      }
    )
  },

  getCatalogItems: async (type?: 'room_type' | 'amenity' | 'location') => {
    const qs = type ? `?type=${type}` : ''
    return await request<{ items: any[] }>(`/admin/catalog${qs}`)
  },

  createCatalogItem: async (data: {
    categoryType: 'room_type' | 'amenity' | 'location'
    name: string
    code?: string
    parentName?: string
    extraInfo?: string
  }) => {
    return await request<{ message: string; id: number }>('/admin/catalog', {
      method: 'POST',
      body: JSON.stringify(data),
    })
  },

  updateCatalogItem: async (
    id: number | string,
    data: {
      categoryType?: 'room_type' | 'amenity' | 'location'
      name: string
      code?: string
      parentName?: string
      extraInfo?: string
      isActive?: boolean
    }
  ) => {
    return await request<{ message: string; id: number }>(`/admin/catalog/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    })
  },

  deleteCatalogItem: async (id: number | string, categoryType?: 'room_type' | 'amenity' | 'location') => {
    const qs = categoryType ? `?type=${categoryType}` : ''
    return await request<{ message: string; id: number }>(`/admin/catalog/${id}${qs}`, {
      method: 'DELETE',
    })
  },

  getAuditLogs: async (params: { targetType?: string; limit?: number } = {}) => {
    const query = new URLSearchParams()
    if (params.targetType && params.targetType !== 'all') query.append('targetType', params.targetType)
    if (params.limit) query.append('limit', String(params.limit))
    const qs = query.toString() ? `?${query.toString()}` : ''
    return await request<{ logs: any[] }>(`/admin/audit-logs${qs}`)
  },

  broadcastSystemNotification: async (data: { title: string; message: string; targetRole?: string }) => {
    return await request<{ message: string; recipientCount: number }>('/admin/broadcast-notification', {
      method: 'POST',
      body: JSON.stringify(data),
    })
  },

  getNotifications: async () => {
    return await request<{
      items: Array<{
        id: string
        category: 'user_registration' | 'post_review'
        type: 'pending' | 'rejected'
        title: string
        message: string
        createdAt: string
        targetTab: 'approvals' | 'rooms'
        userId?: number
        postId?: number
      }>
      summary: { total: number; pendingUsers: number; pendingPosts: number }
    }>('/admin/notifications')
  },

  getHouses: async (params: { search?: string } = {}) => {
    const query = new URLSearchParams()
    if (params.search) query.append('search', params.search)
    const qs = query.toString() ? `?${query.toString()}` : ''
    return await request<{ houses: any[] }>(`/admin/houses${qs}`)
  },

  getRooms: async (
    params: { search?: string; status?: string; isPublished?: string; aiReviewStatus?: string; houseId?: string } = {}
  ) => {
    const query = new URLSearchParams()
    if (params.search) query.append('search', params.search)
    if (params.status && params.status !== 'all') query.append('status', params.status)
    if (params.isPublished && params.isPublished !== 'all') query.append('isPublished', params.isPublished)
    if (params.aiReviewStatus && params.aiReviewStatus !== 'all') query.append('aiReviewStatus', params.aiReviewStatus)
    if (params.houseId && params.houseId !== 'all') query.append('houseId', params.houseId)
    const qs = query.toString() ? `?${query.toString()}` : ''
    return await request<{ rooms: any[] }>(`/admin/rooms${qs}`)
  },

  approveRoom: async (roomId: number | string) => {
    return await request<{ message: string; roomId: number }>(`/admin/rooms/${roomId}/approve`, {
      method: 'POST',
    })
  },

  rejectRoom: async (roomId: number | string, reason?: string) => {
    return await request<{ message: string; roomId: number }>(`/admin/rooms/${roomId}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    })
  },

  recheckRoomAI: async (roomId: number | string) => {
    return await request<{ message: string; moderation: any; post: any }>(`/admin/rooms/${roomId}/recheck-ai`, {
      method: 'POST',
    })
  },

  toggleRoomPublish: async (roomId: number | string) => {
    return await request<{ message: string; roomId: number; isPublished: boolean }>(
      `/admin/rooms/${roomId}/toggle-publish`,
      {
        method: 'PATCH',
      }
    )
  },

  deleteRoom: async (roomId: number | string) => {
    return await request<{ message: string; roomId: number }>(`/admin/rooms/${roomId}`, {
      method: 'DELETE',
    })
  },

  getBills: async (params: { status?: string } = {}) => {
    const query = new URLSearchParams()
    if (params.status && params.status !== 'all') query.append('status', params.status)
    const qs = query.toString() ? `?${query.toString()}` : ''
    return await request<{ bills: any[] }>(`/admin/bills${qs}`)
  },
}

// ================= CHATBOT API =================
export interface SuggestedRoom {
  id: number
  title: string
  price: number
  area: number
  houseName: string
  district: string
  address: string
  status: string
  amenities?: string
  image: string
}

export interface ChatbotResponse {
  reply: string
  suggestedRooms?: SuggestedRoom[]
  quickReplies?: string[]
}

export const chatbotApi = {
  sendMessage: async (message: string, currentRoomId?: number | string) => {
    return await request<ChatbotResponse>('/chatbot/message', {
      method: 'POST',
      body: JSON.stringify({ message, currentRoomId }),
    })
  },
}

// ================= APPOINTMENTS / VIEWING REQUESTS API =================
export interface ViewingAppointment {
  id: number
  roomId: number
  roomTitle: string
  roomPrice: number
  houseName: string
  houseAddress: string
  visitorName: string
  phone: string
  viewingDate: string
  viewingTime: string
  note?: string
  status: 'pending' | 'confirmed' | 'completed' | 'cancelled'
  createdAt?: string
}

export const appointmentApi = {
  createAppointment: async (data: {
    roomId: number | string
    visitorName: string
    phone: string
    viewingDate: string
    viewingTime: string
    note?: string
  }) => {
    return await request<{ message: string; appointment: ViewingAppointment }>('/appointments', {
      method: 'POST',
      body: JSON.stringify(data),
    })
  },

  getAppointments: async (params: { roomId?: number | string; status?: string } = {}) => {
    const query = new URLSearchParams()
    if (params.roomId) query.append('roomId', String(params.roomId))
    if (params.status && params.status !== 'all') query.append('status', params.status)
    const qs = query.toString() ? `?${query.toString()}` : ''
    return await request<{ appointments: ViewingAppointment[] }>(`/appointments${qs}`)
  },

  updateAppointmentStatus: async (
    id: number | string,
    status: string,
    schedule?: { viewingDate?: string; viewingTime?: string; note?: string }
  ) => {
    return await request<{ message: string; appointment: ViewingAppointment }>(`/appointments/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status, ...(schedule || {}) }),
    })
  },

  deleteAppointment: async (id: number | string) => {
    return await request<{ message: string }>(`/appointments/${id}`, {
      method: 'DELETE',
    })
  },
}

// ================= NOTIFICATIONS API =================
export interface AppNotification {
  id: number
  userId: number
  title: string
  message: string
  type?: 'approved' | 'rejected' | 'pending' | 'system' | 'appointment'
  link?: string | null
  is_read: boolean | number
  created_at?: string
}

export const notificationApi = {
  getNotifications: async (limit = 30) => {
    return await request<{ notifications: AppNotification[]; unreadCount: number }>(
      `/notifications?limit=${limit}`
    )
  },
  markAsRead: async (id: number | string) => {
    return await request<{ message: string; unreadCount: number }>(`/notifications/${id}/read`, {
      method: 'PUT',
    })
  },
  markAllAsRead: async () => {
    return await request<{ message: string; unreadCount: number }>('/notifications/read-all', {
      method: 'PUT',
    })
  },
  deleteNotification: async (id: number | string) => {
    return await request<{ message: string; unreadCount: number }>(`/notifications/${id}`, {
      method: 'DELETE',
    })
  },
}



