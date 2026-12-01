import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react'
import { mobileAppointmentApi } from '../services/api'
import { useAuth } from './AuthContext'
import type { ViewingAppointment } from '../types/appointment'

interface AppointmentContextType {
  appointments: ViewingAppointment[]
  pendingCount: number
  isLoading: boolean
  hasLoadedOnce: boolean
  refreshAppointments: (silent?: boolean) => Promise<void>
  updateAppointmentStatus: (
    id: number,
    status: 'confirmed' | 'cancelled',
    extra?: { viewingDate?: string; viewingTime?: string; note?: string }
  ) => Promise<void>
  deleteAppointment: (id: number) => Promise<void>
}

const AppointmentContext = createContext<AppointmentContextType | undefined>(undefined)

export function AppointmentProvider({ children }: { children: React.ReactNode }) {
  const { isAuthenticated } = useAuth()
  const [appointments, setAppointments] = useState<ViewingAppointment[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false)

  const refreshAppointments = useCallback(
    async (silent = false) => {
      if (!isAuthenticated) return
      if (!silent) {
        setIsLoading(true)
      }
      try {
        const res = await mobileAppointmentApi.getAppointments()
        if (res && Array.isArray(res.appointments)) {
          const uniqueList: ViewingAppointment[] = []
          const seen = new Set<number>()
          for (const item of res.appointments) {
            if (!seen.has(item.id)) {
              seen.add(item.id)
              uniqueList.push(item)
            }
          }
          setAppointments(uniqueList)
        }
      } catch (err: any) {
        console.warn('[AppointmentContext] Lỗi tải lịch hẹn:', err?.message)
      } finally {
        setHasLoadedOnce(true)
        if (!silent) {
          setIsLoading(false)
        }
      }
    },
    [isAuthenticated]
  )

  useEffect(() => {
    if (isAuthenticated) {
      refreshAppointments(false)
    } else {
      setAppointments([])
      setHasLoadedOnce(false)
    }
  }, [isAuthenticated, refreshAppointments])

  const updateAppointmentStatus = useCallback(
    async (
      id: number,
      status: 'confirmed' | 'cancelled',
      extra?: { viewingDate?: string; viewingTime?: string; note?: string }
    ) => {
      const res = await mobileAppointmentApi.updateAppointmentStatus(id, status, extra)
      setAppointments((prev) =>
        prev.map((item) => {
          if (item.id !== id) return item
          if (res?.appointment) {
            return { ...item, ...res.appointment }
          }
          return {
            ...item,
            status,
            ...(extra?.viewingDate ? { viewingDate: extra.viewingDate } : {}),
            ...(extra?.viewingTime ? { viewingTime: extra.viewingTime } : {}),
            ...(extra?.note !== undefined ? { note: extra.note } : {}),
          }
        })
      )
    },
    []
  )

  const deleteAppointment = useCallback(async (id: number) => {
    await mobileAppointmentApi.deleteAppointment(id)
    setAppointments((prev) => prev.filter((item) => item.id !== id))
  }, [])

  const pendingCount = useMemo(
    () => appointments.filter((a) => a.status === 'pending').length,
    [appointments]
  )

  return (
    <AppointmentContext.Provider
      value={{
        appointments,
        pendingCount,
        isLoading,
        hasLoadedOnce,
        refreshAppointments,
        updateAppointmentStatus,
        deleteAppointment,
      }}
    >
      {children}
    </AppointmentContext.Provider>
  )
}

export function useAppointments() {
  const context = useContext(AppointmentContext)
  if (!context) {
    throw new Error('useAppointments must be used within an AppointmentProvider')
  }
  return context
}
