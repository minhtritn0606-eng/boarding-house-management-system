export type BillStatus = 'paid' | 'unpaid' | 'overdue'

export interface BillItem {
  id: string
  roomId?: string
  roomNumber: string
  boardingHouseId?: string
  houseName: string
  tenantName: string
  tenantPhone: string
  month: number // 1 - 12
  year: number
  
  // Room fee
  roomFee: number
  
  // Electric
  oldElectricMeter: number
  newElectricMeter: number
  electricUsage: number
  electricRate: number // default e.g. 3500 VND/kWh
  electricAmount: number
  
  // Water
  oldWaterMeter: number
  newWaterMeter: number
  waterUsage: number
  waterRate: number // default e.g. 15000 VND/m3
  waterAmount: number
  
  // Extra services
  internetFee: number
  trashFee: number
  otherFee?: number
  otherFeeNote?: string
  
  // Summary
  totalAmount: number
  status: BillStatus
  dueDate: string
  paidDate?: string
  paymentMethod?: 'cash' | 'banking'
  note?: string
}

export type UtilityFeeUnit = 'room' | 'person'
export type WaterFeeUnit = 'm3' | 'person'

export interface UtilitySettings {
  electricRate: number         // VNĐ / kWh
  waterRate: number            // VNĐ / m3 hoặc VNĐ / người / tháng
  waterUnit: WaterFeeUnit      // Tính theo 'm3' (khối) hoặc 'person' (người)
  internetFee: number          // VNĐ / tháng
  trashFee: number             // VNĐ / tháng
  internetUnit: UtilityFeeUnit // Tính theo 'room' (phòng) hoặc 'person' (người)
  trashUnit: UtilityFeeUnit    // Tính theo 'room' (phòng) hoặc 'person' (người)
  paymentDueDay: number        // Ngày hạn thanh toán mặc định hàng tháng (1 - 31)
}
