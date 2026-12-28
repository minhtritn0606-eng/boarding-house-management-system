import { mobileCatalogApi } from '../services/api'

export interface RoomTypeOption {
  key: string
  label: string
  description?: string
}

// Khớp 100% với bảng seed room_types trong backend/src/models/adminSystemModel.js
export const DEFAULT_ROOM_TYPES: RoomTypeOption[] = [
  { key: 'private', label: 'Phòng trọ', description: 'Phòng trọ khép kín tiêu chuẩn' },
  { key: 'studio', label: 'Căn hộ mini', description: 'Căn hộ mini đầy đủ nội thất' },
  { key: 'house', label: 'Nhà nguyên căn', description: 'Nhà nguyên căn cho gia đình hoặc nhóm' },
  { key: 'shared', label: 'Phòng ở ghép', description: 'Phòng ở ghép tiết kiệm cho sinh viên' },
]

export const ROOM_TYPE_CHART_COLORS = [
  '#2563eb',
  '#8b5cf6',
  '#f97316',
  '#10b981',
  '#ec4899',
  '#0ea5e9',
  '#eab308',
  '#64748b',
]

const LEGACY_ROOM_TYPE_ALIASES: Record<string, string> = {
  single: 'private',
  mini_apartment: 'studio',
  whole_house: 'house',
  double: 'shared',
}

let cachedRoomTypes: RoomTypeOption[] | null = null
let pendingFetch: Promise<RoomTypeOption[]> | null = null

export async function loadRoomTypeOptions(forceRefresh = false): Promise<RoomTypeOption[]> {
  if (!forceRefresh && cachedRoomTypes && cachedRoomTypes.length > 0) {
    return cachedRoomTypes
  }

  if (!forceRefresh && pendingFetch) {
    return pendingFetch
  }

  const request = mobileCatalogApi
    .getRoomTypes()
    .then((res) => {
      const list = (res?.roomTypes || [])
        .filter((rt) => rt?.code && rt?.name)
        .map((rt) => ({
          key: String(rt.code).trim(),
          label: String(rt.name).trim(),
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
      if (pendingFetch === request) {
        pendingFetch = null
      }
    })

  pendingFetch = request
  return request
}

export function getCachedRoomTypeOptions(): RoomTypeOption[] {
  return cachedRoomTypes && cachedRoomTypes.length > 0 ? cachedRoomTypes : DEFAULT_ROOM_TYPES
}

/**
 * Chuẩn hóa mã loại phòng về mã chính thức trong danh mục hiện hành.
 * Ưu tiên khớp chính xác (không phân biệt hoa/thường), sau đó mới ánh xạ mã cũ (alias).
 */
export function resolveCanonicalRoomTypeKey(
  rawCode?: string | null,
  options: RoomTypeOption[] = DEFAULT_ROOM_TYPES
): string {
  const cleaned = String(rawCode || '').trim()
  if (!cleaned) return options[0]?.key || 'private'

  const lower = cleaned.toLowerCase()
  const exact = options.find((opt) => opt.key.toLowerCase() === lower)
  if (exact) return exact.key

  const aliasTarget = LEGACY_ROOM_TYPE_ALIASES[lower]
  if (aliasTarget) {
    const aliasMatch = options.find((opt) => opt.key.toLowerCase() === aliasTarget)
    if (aliasMatch) return aliasMatch.key
    return aliasTarget
  }

  return lower
}

export function resolveRoomTypeLabel(
  rawCode?: string | null,
  options: RoomTypeOption[] = DEFAULT_ROOM_TYPES
): string {
  const cleaned = String(rawCode || '').trim()
  if (!cleaned) return options[0]?.label || DEFAULT_ROOM_TYPES[0].label

  const lower = cleaned.toLowerCase()
  const exact = options.find((opt) => opt.key.toLowerCase() === lower)
  if (exact) return exact.label

  const aliasTarget = LEGACY_ROOM_TYPE_ALIASES[lower]
  if (aliasTarget) {
    const aliasMatch = options.find((opt) => opt.key.toLowerCase() === aliasTarget)
    if (aliasMatch) return aliasMatch.label
    const defaultAlias = DEFAULT_ROOM_TYPES.find((opt) => opt.key === aliasTarget)
    if (defaultAlias) return defaultAlias.label
  }

  const defaultExact = DEFAULT_ROOM_TYPES.find((opt) => opt.key === lower)
  if (defaultExact) return defaultExact.label

  return cleaned
}
