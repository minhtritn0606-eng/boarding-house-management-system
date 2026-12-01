import React from 'react'
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native'

export interface PaginationControlProps {
  currentPage: number
  totalPages: number
  totalItems: number
  pageSize?: number
  onPageChange: (page: number) => void
}

export default function PaginationControl({
  currentPage,
  totalPages,
  totalItems,
  pageSize = 15,
  onPageChange,
}: PaginationControlProps) {
  if (totalItems <= pageSize || totalPages <= 1) {
    return null
  }

  const startItem = (currentPage - 1) * pageSize + 1
  const endItem = Math.min(currentPage * pageSize, totalItems)

  // Generate page numbers to display
  const getPageNumbers = () => {
    const pages: number[] = []
    if (totalPages <= 5) {
      for (let i = 1; i <= totalPages; i++) pages.push(i)
    } else {
      if (currentPage <= 3) {
        pages.push(1, 2, 3, 4, totalPages)
      } else if (currentPage >= totalPages - 2) {
        pages.push(1, totalPages - 3, totalPages - 2, totalPages - 1, totalPages)
      } else {
        pages.push(1, currentPage - 1, currentPage, currentPage + 1, totalPages)
      }
    }
    return pages
  }

  const pageNumbers = getPageNumbers()

  return (
    <View style={styles.container}>
      {/* Item Range Info */}
      <Text style={styles.infoText}>
        Hiển thị <Text style={styles.infoHighlight}>{startItem} - {endItem}</Text> / {totalItems} mục
      </Text>

      {/* Pagination Buttons Row */}
      <View style={styles.buttonRow}>
        {/* Previous Button */}
        <TouchableOpacity
          style={[styles.navBtn, currentPage <= 1 && styles.navBtnDisabled]}
          onPress={() => onPageChange(currentPage - 1)}
          disabled={currentPage <= 1}
          activeOpacity={0.7}
        >
          <Text style={[styles.navBtnText, currentPage <= 1 && styles.navBtnTextDisabled]}>
            ‹ Trước
          </Text>
        </TouchableOpacity>

        {/* Page Number Chips */}
        <View style={styles.pagesWrapper}>
          {pageNumbers.map((p, idx) => {
            const isActive = p === currentPage
            const isEllipsis =
              idx > 0 && p - pageNumbers[idx - 1] > 1

            return (
              <React.Fragment key={p}>
                {isEllipsis && <Text style={styles.ellipsisText}>•••</Text>}
                <TouchableOpacity
                  style={[styles.pageChip, isActive && styles.pageChipActive]}
                  onPress={() => onPageChange(p)}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.pageChipText, isActive && styles.pageChipTextActive]}>
                    {p}
                  </Text>
                </TouchableOpacity>
              </React.Fragment>
            )
          })}
        </View>

        {/* Next Button */}
        <TouchableOpacity
          style={[styles.navBtn, currentPage >= totalPages && styles.navBtnDisabled]}
          onPress={() => onPageChange(currentPage + 1)}
          disabled={currentPage >= totalPages}
          activeOpacity={0.7}
        >
          <Text style={[styles.navBtnText, currentPage >= totalPages && styles.navBtnTextDisabled]}>
            Sau ›
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    paddingVertical: 14,
    paddingHorizontal: 16,
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
    marginBottom: 8,
  },
  infoText: {
    fontSize: 12,
    color: '#64748b',
    fontWeight: '500',
  },
  infoHighlight: {
    fontWeight: '700',
    color: '#0f172a',
  },
  buttonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  navBtn: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  navBtnDisabled: {
    backgroundColor: '#f1f5f9',
    borderColor: '#e2e8f0',
    opacity: 0.5,
  },
  navBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0f172a',
  },
  navBtnTextDisabled: {
    color: '#94a3b8',
  },
  pagesWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  pageChip: {
    minWidth: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  pageChipActive: {
    backgroundColor: '#0f172a',
    borderColor: '#0f172a',
  },
  pageChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
  },
  pageChipTextActive: {
    color: '#ffffff',
  },
  ellipsisText: {
    fontSize: 10,
    color: '#94a3b8',
    paddingHorizontal: 2,
  },
})
