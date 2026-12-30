import React, { createContext, useContext, useEffect, useState } from 'react'
import { Alert } from 'react-native'
import type { LandlordUser } from '../types'
import { mobileAuthApi, setMobileAuthToken, setMobileAuthRevokedListener } from '../services/api'
import {
  loadAuthSession,
  saveAuthSession,
  saveAuthUser,
  clearAuthSession,
} from '../services/authStorage'
import { unregisterExpoPushNotifications } from '../services/pushNotifications'

interface AuthContextType {
  user: LandlordUser | null
  isAuthenticated: boolean
  isLoading: boolean
  isRestoringSession: boolean
  login: (email: string, password: string) => Promise<{ success: boolean; error?: string }>
  register: (data: {
    name: string
    email: string
    phone: string
    password: string
    confirmPassword?: string
    role?: 'landlord' | 'poster'
    propertyName?: string
    propertyAddress?: string
    propertyImage?: string
  }) => Promise<{ success: boolean; requiresApproval?: boolean; message?: string; error?: string }>
  updateProfile: (data: { name?: string; phone?: string }) => Promise<{ success: boolean; message?: string; error?: string }>
  logout: () => void
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<LandlordUser | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [isRestoringSession, setIsRestoringSession] = useState(true)

  // Tự động khôi phục phiên đăng nhập từ bộ nhớ thiết bị khi mở lại ứng dụng
  useEffect(() => {
    let mounted = true
    const restoreSession = async () => {
      try {
        const saved = await loadAuthSession()
        if (mounted && saved && saved.token && saved.user) {
          if (saved.user.role && saved.user.role !== 'landlord') {
            await clearAuthSession()
          } else {
            // Nạp token vào api client trước khi setUser để các Context khác gọi API không bị 401
            setMobileAuthToken(saved.token)
            setUser(saved.user)
          }
        }
      } finally {
        if (mounted) {
          setIsRestoringSession(false)
        }
      }
    }
    restoreSession()
    return () => {
      mounted = false
    }
  }, [])

  useEffect(() => {
    setMobileAuthRevokedListener((reason, code) => {
      clearAuthSession().catch(() => {})
      setUser(null)
      if (code === 'ACCOUNT_LOCKED') {
        Alert.alert(
          'Tài khoản đã bị khóa',
          reason || 'Tài khoản của bạn đã bị Quản trị viên tạm khóa. Phiên đăng nhập đã kết thúc.'
        )
      }
    })
    return () => setMobileAuthRevokedListener(null)
  }, [])

  const login = async (email: string, password: string): Promise<{ success: boolean; error?: string }> => {
    setIsLoading(true)
    const cleanEmail = email.trim()
    const cleanPass = password.trim()

    if (!cleanEmail || !cleanPass) {
      setIsLoading(false)
      return { success: false, error: 'Vui lòng nhập đầy đủ Email và Mật khẩu' }
    }

    try {
      const res = await mobileAuthApi.login(cleanEmail, cleanPass)
      if (res && res.user) {
        if (res.user.role && res.user.role !== 'landlord') {
          setMobileAuthToken(null)
          setIsLoading(false)
          if (res.user.role === 'poster') {
            return {
              success: false,
              error:
                'Tài khoản Người đăng bài chỉ sử dụng trên Website để đăng tin và quản lý lịch hẹn. Ứng dụng di động dành riêng cho Chủ nhà trọ.',
            }
          }
          if (res.user.role === 'admin') {
            return {
              success: false,
              error: 'Tài khoản Quản trị viên vui lòng đăng nhập trên trang quản trị Website.',
            }
          }
          return {
            success: false,
            error: 'Vai trò tài khoản này không hỗ trợ đăng nhập trên ứng dụng Chủ trọ.',
          }
        }
        const nextUser: LandlordUser = {
          id: String(res.user.id),
          name: res.user.fullName || res.user.name || cleanEmail.split('@')[0],
          email: res.user.email,
          phone: res.user.phone || '',
          role: res.user.role || 'landlord',
          avatar: res.user.avatar || `https://api.dicebear.com/7.x/bottts/png?seed=${cleanEmail}`,
        }
        if (res.token) {
          await saveAuthSession(res.token, nextUser)
        }
        setUser(nextUser)
        setIsLoading(false)
        return { success: true }
      }
    } catch (apiErr: any) {
      setIsLoading(false)
      return { success: false, error: apiErr.message || 'Đăng nhập không thành công' }
    }

    setIsLoading(false)
    return { success: false, error: 'Sai tài khoản hoặc mật khẩu' }
  }

  const register = async (data: {
    name: string
    email: string
    phone: string
    password: string
    confirmPassword?: string
    role?: 'landlord' | 'poster'
    propertyName?: string
    propertyAddress?: string
    propertyImage?: string
  }): Promise<{ success: boolean; requiresApproval?: boolean; message?: string; error?: string }> => {
    setIsLoading(true)
    const cleanName = data.name.trim()
    const cleanEmail = data.email.trim()
    const cleanPhone = data.phone.trim()
    const cleanPass = data.password.trim()
    const selectedRole = data.role || 'landlord'

    if (!cleanName || !cleanEmail || !cleanPhone || !cleanPass) {
      setIsLoading(false)
      return { success: false, error: 'Vui lòng điền đầy đủ tất cả thông tin' }
    }

    if (selectedRole === 'landlord' && (!data.propertyName?.trim() || !data.propertyAddress?.trim())) {
      setIsLoading(false)
      return { success: false, error: 'Vui lòng nhập tên nhà trọ và địa chỉ nhà trọ' }
    }

    if (cleanPass.length < 8) {
      setIsLoading(false)
      return { success: false, error: 'Mật khẩu phải có ít nhất 8 ký tự' }
    }
    if (/\s/.test(data.password)) {
      setIsLoading(false)
      return { success: false, error: 'Mật khẩu không được chứa khoảng trắng' }
    }
    if (!/[A-Za-z]/.test(cleanPass) || !/\d/.test(cleanPass)) {
      setIsLoading(false)
      return { success: false, error: 'Mật khẩu phải bao gồm ít nhất 1 chữ cái và 1 chữ số' }
    }

    try {
      const res = await mobileAuthApi.register({
        fullName: cleanName,
        email: cleanEmail,
        phone: cleanPhone,
        password: cleanPass,
        confirmPassword: data.confirmPassword ?? cleanPass,
        role: selectedRole,
        propertyName: data.propertyName?.trim(),
        propertyAddress: data.propertyAddress?.trim(),
        propertyImage: data.propertyImage?.trim(),
      })

      setIsLoading(false)

      if (res.requiresApproval) {
        return {
          success: true,
          requiresApproval: true,
          message: res.message || 'Đăng ký thành công! Hồ sơ đang chờ Quản trị viên phê duyệt.',
        }
      }

      if (res && res.user && res.token) {
        const nextUser: LandlordUser = {
          id: String(res.user.id),
          name: res.user.fullName || cleanName,
          email: res.user.email,
          phone: cleanPhone,
          role: selectedRole,
          avatar: `https://api.dicebear.com/7.x/bottts/png?seed=${cleanEmail}`,
        }
        await saveAuthSession(res.token, nextUser)
        setUser(nextUser)
        return { success: true, requiresApproval: false }
      }

      return { success: true, requiresApproval: true, message: res.message }
    } catch (apiErr: any) {
      setIsLoading(false)
      return { success: false, error: apiErr.message || 'Đăng ký không thành công' }
    }
  }

  const updateProfile = async (data: {
    name?: string
    phone?: string
  }): Promise<{ success: boolean; message?: string; error?: string }> => {
    try {
      const res = await mobileAuthApi.updateProfile({
        fullName: data.name?.trim(),
        phone: data.phone?.trim(),
      })
      setUser((prev) => {
        if (!prev) return prev
        const updated: LandlordUser = {
          ...prev,
          name: res?.user?.fullName || data.name?.trim() || prev.name,
          phone: res?.user?.phone !== undefined ? (res.user.phone || '') : (data.phone?.trim() ?? prev.phone),
        }
        saveAuthUser(updated).catch(() => {})
        return updated
      })
      return { success: true, message: res?.message || 'Đã cập nhật thông tin hồ sơ!' }
    } catch (err: any) {
      return { success: false, error: err?.message || 'Không thể cập nhật thông tin hồ sơ' }
    }
  }

  const logout = () => {
    clearAuthSession().catch(() => {})
    // Gửi lệnh gỡ Expo Push Token trước khi xóa JWT (tránh lỗi 401 khi hủy đăng ký push)
    unregisterExpoPushNotifications()
      .catch(() => {})
      .finally(() => {
        setMobileAuthToken(null)
      })
    setUser(null)
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: !!user,
        isLoading,
        isRestoringSession,
        login,
        register,
        updateProfile,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}
