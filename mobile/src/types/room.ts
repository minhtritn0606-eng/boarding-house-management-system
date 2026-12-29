export type RoomStatus = 'available' | 'rented' | 'maintenance'

export type RoomType = string

export interface MobileRoom {
  id: string
  boardingHouseId?: string
  houseName: string
  roomNumber: string
  title: string
  price: number
  area: number
  roomType: RoomType
  status: RoomStatus
  ownerEmail: string
  tenantName?: string
  tenantPhone?: string
  amenities: string[]
  floor?: number
  note?: string
  isPublished?: boolean
  electricRate?: number
  waterRate?: number
  internetFee?: number
  trashFee?: number
  initialElectricMeter?: number
  initialWaterMeter?: number
}

export interface HouseBranch {
  id: string
  name: string
  address: string
  city?: string
  district?: string
  description?: string
  totalRooms: number
}
