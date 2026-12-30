import AsyncStorage from '@react-native-async-storage/async-storage'
import type { LandlordUser } from '../types'

const TOKEN_STORAGE_KEY = 'boarding_house_mobile_token'
const USER_STORAGE_KEY = 'boarding_house_mobile_user'

export interface StoredAuthSession {
  token: string
  user: LandlordUser
}

export async function saveAuthSession(token: string, user: LandlordUser): Promise<void> {
  try {
    await AsyncStorage.multiSet([
      [TOKEN_STORAGE_KEY, token],
      [USER_STORAGE_KEY, JSON.stringify(user)],
    ])
  } catch (err) {
    console.warn('[authStorage] Không thể lưu phiên đăng nhập:', err)
  }
}

export async function saveAuthUser(user: LandlordUser): Promise<void> {
  try {
    await AsyncStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user))
  } catch (err) {
    console.warn('[authStorage] Không thể cập nhật thông tin người dùng đã lưu:', err)
  }
}

export async function loadAuthSession(): Promise<StoredAuthSession | null> {
  try {
    const entries = await AsyncStorage.multiGet([TOKEN_STORAGE_KEY, USER_STORAGE_KEY])
    const token = entries[0]?.[1]
    const userRaw = entries[1]?.[1]
    if (!token || !userRaw) return null

    const parsed = JSON.parse(userRaw) as LandlordUser
    if (!parsed || !parsed.id || !parsed.email) {
      await clearAuthSession()
      return null
    }
    return { token, user: parsed }
  } catch (err) {
    console.warn('[authStorage] Không thể đọc phiên đăng nhập đã lưu:', err)
    return null
  }
}

export async function clearAuthSession(): Promise<void> {
  try {
    await AsyncStorage.multiRemove([TOKEN_STORAGE_KEY, USER_STORAGE_KEY])
  } catch (err) {
    console.warn('[authStorage] Không thể xóa phiên đăng nhập đã lưu:', err)
  }
}
