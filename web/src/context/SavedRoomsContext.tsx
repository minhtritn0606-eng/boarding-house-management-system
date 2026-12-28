import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'

const SAVED_STORAGE_KEY = 'boarding_house_saved_rooms_v1'
const MAX_COMPARE = 3

interface SavedRoomsContextType {
  savedIds: number[]
  compareIds: number[]
  isCompareOpen: boolean
  isSaved: (id: number) => boolean
  toggleSave: (id: number) => boolean
  clearSaved: () => void
  isCompared: (id: number) => boolean
  toggleCompare: (id: number) => { added: boolean; limitReached?: boolean }
  removeCompare: (id: number) => void
  clearCompare: () => void
  openCompare: () => void
  closeCompare: () => void
}

const SavedRoomsContext = createContext<SavedRoomsContextType | undefined>(undefined)

export function SavedRoomsProvider({ children }: { children: ReactNode }) {
  const [savedIds, setSavedIds] = useState<number[]>(() => {
    try {
      const raw = localStorage.getItem(SAVED_STORAGE_KEY)
      const parsed = raw ? JSON.parse(raw) : []
      return Array.isArray(parsed) ? parsed.map(Number).filter((n) => !Number.isNaN(n)) : []
    } catch {
      return []
    }
  })

  const [compareIds, setCompareIds] = useState<number[]>([])
  const [isCompareOpen, setIsCompareOpen] = useState(false)

  useEffect(() => {
    try {
      localStorage.setItem(SAVED_STORAGE_KEY, JSON.stringify(savedIds))
    } catch {}
  }, [savedIds])

  const isSaved = (id: number) => savedIds.includes(Number(id))

  const toggleSave = (id: number) => {
    const numId = Number(id)
    const willSave = !savedIds.includes(numId)
    setSavedIds((prev) =>
      prev.includes(numId) ? prev.filter((x) => x !== numId) : [numId, ...prev]
    )
    return willSave
  }

  const clearSaved = () => setSavedIds([])

  const isCompared = (id: number) => compareIds.includes(Number(id))

  const toggleCompare = (id: number): { added: boolean; limitReached?: boolean } => {
    const numId = Number(id)
    if (compareIds.includes(numId)) {
      setCompareIds((prev) => prev.filter((x) => x !== numId))
      return { added: false }
    }
    if (compareIds.length >= MAX_COMPARE) {
      return { added: false, limitReached: true }
    }
    setCompareIds((prev) => [...prev, numId])
    return { added: true }
  }

  const removeCompare = (id: number) => {
    const numId = Number(id)
    const nextLength = compareIds.filter((x) => x !== numId).length
    setCompareIds((prev) => prev.filter((x) => x !== numId))
    if (nextLength < 2) {
      setIsCompareOpen(false)
    }
  }

  const clearCompare = () => {
    setCompareIds([])
    setIsCompareOpen(false)
  }

  return (
    <SavedRoomsContext.Provider
      value={{
        savedIds,
        compareIds,
        isCompareOpen,
        isSaved,
        toggleSave,
        clearSaved,
        isCompared,
        toggleCompare,
        removeCompare,
        clearCompare,
        openCompare: () => setIsCompareOpen(true),
        closeCompare: () => setIsCompareOpen(false),
      }}
    >
      {children}
    </SavedRoomsContext.Provider>
  )
}

export function useSavedRooms() {
  const ctx = useContext(SavedRoomsContext)
  if (!ctx) {
    throw new Error('useSavedRooms must be used within a SavedRoomsProvider')
  }
  return ctx
}
