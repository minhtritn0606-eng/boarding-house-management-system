import { useEffect, useState } from 'react'
import { postApi } from '../services/api'

export interface WebRoomTypeOption {
  code: string
  name: string
  description: string
}

// Khớp 100% với bảng seed room_types trong backend/src/models/adminSystemModel.js
export const DEFAULT_ROOM_TYPES: WebRoomTypeOption[] = [
  { code: 'private', name: 'Phòng trọ', description: 'Phòng trọ khép kín tiêu chuẩn' },
  { code: 'studio', name: 'Căn hộ mini', description: 'Căn hộ mini đầy đủ nội thất' },
  { code: 'house', name: 'Nhà nguyên căn', description: 'Nhà nguyên căn cho gia đình hoặc nhóm' },
  { code: 'shared', name: 'Phòng ở ghép', description: 'Phòng ở ghép tiết kiệm cho sinh viên' },
]

const LEGACY_ROOM_TYPE_ALIASES: Record<string, string> = {
  single: 'private',
  mini_apartment: 'studio',
  whole_house: 'house',
  double: 'shared',
}

let cachedRoomTypes: WebRoomTypeOption[] | null = null
let inflightRequest: Promise<WebRoomTypeOption[]> | null = null

export async function fetchRoomTypeOptions(forceRefresh = false): Promise<WebRoomTypeOption[]> {
  if (!forceRefresh && cachedRoomTypes && cachedRoomTypes.length > 0) {
    return cachedRoomTypes
  }
  if (!forceRefresh && inflightRequest) {
    return inflightRequest
  }

  const req = postApi
    .getRoomTypes()
    .then((res) => {
      const list = (res?.roomTypes || [])
        .filter((rt) => rt?.code && rt?.name)
        .map((rt) => ({
          code: String(rt.code).trim(),
          name: String(rt.name).trim(),
          description: rt.description ? String(rt.description).trim() : '',
        }))
      if (list.length > 0) {
        cachedRoomTypes = list
        return list
      }
      return cachedRoomTypes || DEFAULT_ROOM_TYPES
    })
    .catch(() => cachedRoomTypes || DEFAULT_ROOM_TYPES)
    .finally(() => {
      if (inflightRequest === req) {
        inflightRequest = null
      }
    })

  inflightRequest = req
  return req
}

export function getCachedRoomTypeOptions(): WebRoomTypeOption[] {
  return cachedRoomTypes && cachedRoomTypes.length > 0 ? cachedRoomTypes : DEFAULT_ROOM_TYPES
}

export function resolveRoomTypeLabel(
  rawCode?: string | null,
  options: WebRoomTypeOption[] = getCachedRoomTypeOptions()
): string {
  const cleaned = String(rawCode || '').trim()
  if (!cleaned) return options[0]?.name || DEFAULT_ROOM_TYPES[0].name

  const lower = cleaned.toLowerCase()
  const exact = options.find((opt) => opt.code.toLowerCase() === lower)
  if (exact) return exact.name

  const aliasTarget = LEGACY_ROOM_TYPE_ALIASES[lower]
  if (aliasTarget) {
    const aliasMatch = options.find((opt) => opt.code.toLowerCase() === aliasTarget)
    if (aliasMatch) return aliasMatch.name
    const defaultAlias = DEFAULT_ROOM_TYPES.find((opt) => opt.code === aliasTarget)
    if (defaultAlias) return defaultAlias.name
  }

  const defaultExact = DEFAULT_ROOM_TYPES.find((opt) => opt.code === lower)
  if (defaultExact) return defaultExact.name

  return cleaned
}

export function useRoomTypes(): WebRoomTypeOption[] {
  const [roomTypes, setRoomTypes] = useState<WebRoomTypeOption[]>(getCachedRoomTypeOptions)

  useEffect(() => {
    let mounted = true
    fetchRoomTypeOptions().then((list) => {
      if (mounted && list.length > 0) {
        setRoomTypes(list)
      }
    })
    return () => {
      mounted = false
    }
  }, [])

  return roomTypes
}
