import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import type { ViewingAppointment } from '../services/api'
import ConfirmDialog from './ConfirmDialog'

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']
const TIME_SLOTS = [
  '08:00', '09:00', '10:00', '11:00', '12:00',
  '13:00', '14:00', '15:00', '16:00', '17:00',
  '18:00', '19:00', '20:00', '21:00', '22:00',
]

type StatusFilter = 'all' | 'pending' | 'confirmed' | 'completed' | 'cancelled'

function toDateKey(year: number, month0: number, day: number): string {
  return `${year}-${String(month0 + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function getTodayKey(): string {
  const now = new Date()
  return toDateKey(now.getFullYear(), now.getMonth(), now.getDate())
}

function normalizeDateKey(dateStr?: string): string {
  if (!dateStr) return ''
  return dateStr.split('T')[0]
}

function formatDisplayDate(dateStr?: string): string {
  const clean = normalizeDateKey(dateStr)
  if (!clean) return '—'
  const parts = clean.split('-')
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`
  }
  return clean
}

function buildMonthGrid(year: number, month0: number): Array<{ dateKey: string; day: number } | null> {
  const firstDay = new Date(year, month0, 1)
  const startOffset = (firstDay.getDay() + 6) % 7
  const daysInMonth = new Date(year, month0 + 1, 0).getDate()
  const cells: Array<{ dateKey: string; day: number } | null> = []

  for (let i = 0; i < startOffset; i++) cells.push(null)
  for (let day = 1; day <= daysInMonth; day++) {
    cells.push({ dateKey: toDateKey(year, month0, day), day })
  }
  while (cells.length % 7 !== 0) cells.push(null)
  return cells
}

function getStatusMeta(status: ViewingAppointment['status']) {
  switch (status) {
    case 'confirmed':
      return { label: 'Đã xác nhận', cls: 'is-confirmed' }
    case 'completed':
      return { label: 'Đã xem phòng', cls: 'is-completed' }
    case 'cancelled':
      return { label: 'Đã hủy', cls: 'is-cancelled' }
    default:
      return { label: 'Chờ xác nhận', cls: 'is-pending' }
  }
}

interface AppointmentsWorkspaceProps {
  appointments: ViewingAppointment[]
  loading: boolean
  updatingId: number | null
  onUpdateStatus: (
    id: number,
    status: ViewingAppointment['status'],
    schedule?: { viewingDate?: string; viewingTime?: string; note?: string }
  ) => Promise<void>
  onDelete: (id: number) => Promise<void>
}

export default function AppointmentsWorkspace({
  appointments,
  loading,
  updatingId,
  onUpdateStatus,
  onDelete,
}: AppointmentsWorkspaceProps) {
  const now = new Date()
  const todayKey = getTodayKey()

  const [calYear, setCalYear] = useState(now.getFullYear())
  const [calMonth, setCalMonth] = useState(now.getMonth())
  const [selectedDate, setSelectedDate] = useState<string | null>(null)
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [search, setSearch] = useState('')

  // Modal xác nhận & chốt lịch
  const [scheduleTarget, setScheduleTarget] = useState<ViewingAppointment | null>(null)
  const [pickedDate, setPickedDate] = useState(todayKey)
  const [pickedTime, setPickedTime] = useState('09:00')
  const [pickedNote, setPickedNote] = useState('')
  const [savingSchedule, setSavingSchedule] = useState(false)

  // Modal xác nhận hủy lịch
  const [cancelTarget, setCancelTarget] = useState<ViewingAppointment | null>(null)
  const [cancelling, setCancelling] = useState(false)

  const monthCells = useMemo(() => buildMonthGrid(calYear, calMonth), [calYear, calMonth])

  // Nhóm lịch hẹn theo ngày để hiển thị chấm trạng thái trên lịch tháng
  const appointmentsByDate = useMemo(() => {
    const map: Record<string, { pending: number; confirmed: number; completed: number; total: number }> = {}
    for (const app of appointments) {
      if (app.status === 'cancelled') continue
      const key = normalizeDateKey(app.viewingDate)
      if (!key) continue
      if (!map[key]) {
        map[key] = { pending: 0, confirmed: 0, completed: 0, total: 0 }
      }
      map[key].total += 1
      if (app.status === 'pending') map[key].pending += 1
      else if (app.status === 'confirmed') map[key].confirmed += 1
      else if (app.status === 'completed') map[key].completed += 1
    }
    return map
  }, [appointments])

  const counts = useMemo(() => {
    const base = selectedDate
      ? appointments.filter((a) => normalizeDateKey(a.viewingDate) === selectedDate)
      : appointments
    return {
      all: base.length,
      pending: base.filter((a) => a.status === 'pending').length,
      confirmed: base.filter((a) => a.status === 'confirmed').length,
      completed: base.filter((a) => a.status === 'completed').length,
      cancelled: base.filter((a) => a.status === 'cancelled').length,
    }
  }, [appointments, selectedDate])

  const filteredAppointments = useMemo(() => {
    const q = search.trim().toLowerCase()
    return appointments.filter((app) => {
      if (selectedDate && normalizeDateKey(app.viewingDate) !== selectedDate) return false
      if (statusFilter !== 'all' && app.status !== statusFilter) return false
      if (q) {
        const hay = `${app.visitorName} ${app.phone} ${app.roomTitle || ''} ${app.note || ''}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [appointments, selectedDate, statusFilter, search])

  const handlePrevMonth = () => {
    if (calMonth === 0) {
      setCalMonth(11)
      setCalYear((y) => y - 1)
    } else {
      setCalMonth((m) => m - 1)
    }
  }

  const handleNextMonth = () => {
    if (calMonth === 11) {
      setCalMonth(0)
      setCalYear((y) => y + 1)
    } else {
      setCalMonth((m) => m + 1)
    }
  }

  const handleGoToday = () => {
    const d = new Date()
    setCalYear(d.getFullYear())
    setCalMonth(d.getMonth())
    setSelectedDate(getTodayKey())
  }

  const openScheduleModal = (app: ViewingAppointment) => {
    setScheduleTarget(app)
    setPickedDate(normalizeDateKey(app.viewingDate) || todayKey)
    setPickedTime(app.viewingTime || '09:00')
    setPickedNote(app.note || '')
  }

  const handleConfirmSchedule = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!scheduleTarget || !pickedDate || !pickedTime) return
    try {
      setSavingSchedule(true)
      await onUpdateStatus(scheduleTarget.id, 'confirmed', {
        viewingDate: pickedDate,
        viewingTime: pickedTime,
        note: pickedNote.trim(),
      })
      setScheduleTarget(null)
    } finally {
      setSavingSchedule(false)
    }
  }

  if (loading && appointments.length === 0) {
    return (
      <div className="my-empty-inline">
        <p>Đang tải danh sách lịch hẹn...</p>
      </div>
    )
  }

  return (
    <div className="app-workspace">
      {/* CỘT TRÁI: LỊCH THÁNG TRỰC QUAN */}
      <aside className="app-calendar-card">
        <div className="app-cal-header">
          <div className="app-cal-month-title">
            Tháng {calMonth + 1} / {calYear}
          </div>
          <div className="app-cal-nav">
            <button type="button" className="app-cal-nav-btn" onClick={handlePrevMonth} aria-label="Tháng trước">
              ‹
            </button>
            <button type="button" className="app-cal-today-btn" onClick={handleGoToday}>
              Hôm nay
            </button>
            <button type="button" className="app-cal-nav-btn" onClick={handleNextMonth} aria-label="Tháng sau">
              ›
            </button>
          </div>
        </div>

        <div className="app-cal-weekdays">
          {WEEKDAYS.map((w) => (
            <span key={w}>{w}</span>
          ))}
        </div>

        <div className="app-cal-grid">
          {monthCells.map((cell, idx) => {
            if (!cell) {
              return <div key={`empty-${idx}`} className="app-cal-cell is-empty" />
            }
            const stats = appointmentsByDate[cell.dateKey]
            const isToday = cell.dateKey === todayKey
            const isSelected = cell.dateKey === selectedDate

            return (
              <button
                key={cell.dateKey}
                type="button"
                className={`app-cal-cell ${isToday ? 'is-today' : ''} ${isSelected ? 'is-selected' : ''} ${
                  stats ? 'has-events' : ''
                }`}
                onClick={() => setSelectedDate((prev) => (prev === cell.dateKey ? null : cell.dateKey))}
                title={
                  stats
                    ? `${formatDisplayDate(cell.dateKey)}: ${stats.total} lịch hẹn`
                    : formatDisplayDate(cell.dateKey)
                }
              >
                <span className="app-cal-day-num">{cell.day}</span>
                {stats && (
                  <span className="app-cal-dots">
                    {stats.pending > 0 && <span className="app-cal-dot is-pending" />}
                    {stats.confirmed > 0 && <span className="app-cal-dot is-confirmed" />}
                    {stats.completed > 0 && <span className="app-cal-dot is-completed" />}
                  </span>
                )}
              </button>
            )
          })}
        </div>

        <div className="app-cal-legend">
          <span>
            <i className="app-cal-dot is-pending" /> Chờ xác nhận
          </span>
          <span>
            <i className="app-cal-dot is-confirmed" /> Đã xác nhận
          </span>
          <span>
            <i className="app-cal-dot is-completed" /> Đã xem
          </span>
        </div>

        {selectedDate && (
          <div className="app-cal-selected-bar">
            <span>
              Đang lọc: <strong>{formatDisplayDate(selectedDate)}</strong>
            </span>
            <button type="button" onClick={() => setSelectedDate(null)}>
              Xem tất cả ngày
            </button>
          </div>
        )}
      </aside>

      {/* CỘT PHẢI: BỘ LỌC & DANH SÁCH LỊCH HẸN */}
      <div className="app-list-column">
        <div className="app-list-toolbar">
          <div className="app-status-pills">
            {[
              { id: 'all' as const, label: 'Tất cả', count: counts.all },
              { id: 'pending' as const, label: 'Chờ xác nhận', count: counts.pending },
              { id: 'confirmed' as const, label: 'Đã xác nhận', count: counts.confirmed },
              { id: 'completed' as const, label: 'Đã xem', count: counts.completed },
              { id: 'cancelled' as const, label: 'Đã hủy', count: counts.cancelled },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                className={`app-status-pill ${statusFilter === item.id ? 'active' : ''}`}
                onClick={() => setStatusFilter(item.id)}
              >
                {item.label} <span>({item.count})</span>
              </button>
            ))}
          </div>

          <input
            type="text"
            className="app-search-input"
            placeholder="Tìm khách, SĐT, phòng..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        {filteredAppointments.length === 0 ? (
          <div className="my-empty-inline" style={{ padding: '44px 20px' }}>
            <h3>
              {selectedDate
                ? `Không có lịch hẹn nào trong ngày ${formatDisplayDate(selectedDate)}`
                : 'Chưa có lịch hẹn xem phòng nào'}
            </h3>
            <p>
              {selectedDate
                ? 'Chọn ngày khác trên lịch hoặc bấm "Xem tất cả ngày" để xem toàn bộ lịch hẹn.'
                : 'Khi khách đặt lịch xem phòng trên trang bài đăng, thông tin sẽ hiển thị tại đây.'}
            </p>
          </div>
        ) : (
          <div className="app-cards-list">
            {filteredAppointments.map((app) => {
              const meta = getStatusMeta(app.status)
              const busy = updatingId === app.id

              return (
                <article key={app.id} className="app-item-card">
                  <div className="app-item-top">
                    <div className="app-item-schedule">
                      <span className="app-item-date">{formatDisplayDate(app.viewingDate)}</span>
                      <span className="app-item-time">{app.viewingTime || 'Chưa chọn giờ'}</span>
                    </div>
                    <span className={`app-status-badge ${meta.cls}`}>{meta.label}</span>
                  </div>

                  <div className="app-item-body">
                    <div className="app-item-visitor">
                      <strong>{app.visitorName}</strong>
                      <span className="app-item-sep">·</span>
                      <a href={`tel:${app.phone}`} className="app-item-phone">
                        {app.phone}
                      </a>
                      <a
                        href={`https://zalo.me/${app.phone.replace(/[^0-9]/g, '')}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn-table-zalo"
                      >
                        Nhắn Zalo
                      </a>
                    </div>

                    <div className="app-item-room">
                      Phòng quan tâm:{' '}
                      <Link to={`/rooms/${app.roomId}`}>
                        {app.roomTitle || `Phòng #${app.roomId}`}
                      </Link>
                    </div>

                    {app.note && (
                      <div className="app-item-note">
                        Ghi chú: <span>{app.note}</span>
                      </div>
                    )}
                  </div>

                  <div className="app-item-actions">
                    {app.status === 'pending' && (
                      <>
                        <button
                          type="button"
                          className="app-btn-primary"
                          disabled={busy}
                          onClick={() => openScheduleModal(app)}
                        >
                          Xác nhận & Chốt lịch
                        </button>
                        <button
                          type="button"
                          className="my-action-btn is-danger"
                          disabled={busy}
                          onClick={() => setCancelTarget(app)}
                        >
                          Hủy lịch
                        </button>
                      </>
                    )}

                    {app.status === 'confirmed' && (
                      <>
                        <button
                          type="button"
                          className="app-btn-success"
                          disabled={busy}
                          onClick={() => onUpdateStatus(app.id, 'completed')}
                        >
                          Đã xem phòng
                        </button>
                        <button
                          type="button"
                          className="my-action-btn"
                          disabled={busy}
                          onClick={() => openScheduleModal(app)}
                        >
                          Đổi ngày giờ
                        </button>
                        <button
                          type="button"
                          className="my-action-btn is-danger"
                          disabled={busy}
                          onClick={() => setCancelTarget(app)}
                        >
                          Hủy lịch
                        </button>
                      </>
                    )}

                    {(app.status === 'completed' || app.status === 'cancelled') && (
                      <button
                        type="button"
                        className="my-action-btn is-danger"
                        disabled={busy}
                        onClick={() => onDelete(app.id)}
                      >
                        Xóa lịch hẹn
                      </button>
                    )}
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </div>

      {/* MODAL XÁC NHẬN & CHỐT LỊCH HẸN */}
      {scheduleTarget && (
        <div
          className="app-modal-backdrop"
          onClick={() => !savingSchedule && setScheduleTarget(null)}
        >
          <div className="app-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="app-modal-head">
              <div>
                <h3>
                  {scheduleTarget.status === 'confirmed'
                    ? 'Đổi ngày giờ lịch hẹn'
                    : 'Xác nhận & Chốt lịch xem phòng'}
                </h3>
                <p>
                  Khách: <strong>{scheduleTarget.visitorName}</strong> ({scheduleTarget.phone})
                </p>
              </div>
              <button
                type="button"
                className="app-modal-close"
                disabled={savingSchedule}
                onClick={() => setScheduleTarget(null)}
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleConfirmSchedule} className="app-modal-form">
              <div className="app-modal-room-box">
                <span>Phòng hẹn xem</span>
                <strong>{scheduleTarget.roomTitle || `Phòng #${scheduleTarget.roomId}`}</strong>
              </div>

              <div className="form-group">
                <label htmlFor="schedule-date">Ngày hẹn xem phòng</label>
                <input
                  id="schedule-date"
                  type="date"
                  required
                  value={pickedDate}
                  onChange={(e) => setPickedDate(e.target.value)}
                />
              </div>

              <div className="form-group">
                <label>Khung giờ hẹn</label>
                <div className="app-time-grid">
                  {TIME_SLOTS.map((slot) => (
                    <button
                      key={slot}
                      type="button"
                      className={`app-time-slot ${pickedTime === slot ? 'active' : ''}`}
                      onClick={() => setPickedTime(slot)}
                    >
                      {slot}
                    </button>
                  ))}
                </div>
                {!TIME_SLOTS.includes(pickedTime) && pickedTime && (
                  <div className="app-time-custom-hint">
                    Khung giờ khách đề xuất: <strong>{pickedTime}</strong> (bạn có thể giữ nguyên hoặc chọn giờ cố định phía trên)
                  </div>
                )}
              </div>

              <div className="form-group">
                <label htmlFor="schedule-note">Ghi chú lịch hẹn (tùy chọn)</label>
                <input
                  id="schedule-note"
                  type="text"
                  placeholder="Ví dụ: Gọi trước 15 phút khi tới cổng..."
                  value={pickedNote}
                  onChange={(e) => setPickedNote(e.target.value)}
                />
              </div>

              <div className="app-modal-footer">
                <button
                  type="button"
                  className="my-action-btn"
                  disabled={savingSchedule}
                  onClick={() => setScheduleTarget(null)}
                  style={{ padding: '9px 16px' }}
                >
                  Đóng
                </button>
                <button type="submit" className="app-btn-primary" disabled={savingSchedule}>
                  {savingSchedule ? 'Đang lưu lịch...' : 'Xác nhận & Chốt lịch'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL XÁC NHẬN HỦY LỊCH HẸN */}
      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title="Hủy lịch hẹn xem phòng"
        message={
          cancelTarget
            ? `Bạn có chắc chắn muốn hủy lịch hẹn với khách "${cancelTarget.visitorName}" (${formatDisplayDate(cancelTarget.viewingDate)} · ${cancelTarget.viewingTime}) không?`
            : ''
        }
        subMessage="Trạng thái lịch hẹn sẽ chuyển sang Đã hủy."
        confirmLabel="Xác nhận hủy lịch"
        variant="warning"
        loading={cancelling}
        onCancel={() => !cancelling && setCancelTarget(null)}
        onConfirm={async () => {
          if (!cancelTarget) return
          try {
            setCancelling(true)
            await onUpdateStatus(cancelTarget.id, 'cancelled')
            setCancelTarget(null)
          } finally {
            setCancelling(false)
          }
        }}
      />
    </div>
  )
}
