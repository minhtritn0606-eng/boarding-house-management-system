import type { AdminStats, AdminAnalytics } from '../../services/api'
import { formatVND } from './AdminShared'

export interface AdminNavigationPreset {
  userRole?: string
  roomStatus?: string
  roomAiStatus?: string
}

interface AdminOverviewTabProps {
  stats: AdminStats | null
  analytics: AdminAnalytics | null
  onNavigateTab: (tab: any, preset?: AdminNavigationPreset) => void
}

export default function AdminOverviewTab({
  stats,
  analytics,
  onNavigateTab,
}: AdminOverviewTabProps) {
  const totalUsers = Number(stats?.users.total_users || 0)
  const totalLandlords = Number(stats?.users.total_landlords || 0)
  const totalRooms = Number(stats?.rooms.total_rooms || 0)
  const rentedRooms = Number(stats?.rooms.rented_rooms || 0)
  const availableRooms = Number(stats?.rooms.available_rooms || 0)
  const maintenanceRooms = Math.max(0, totalRooms - rentedRooms - availableRooms)
  const totalPosts = Number(stats?.posts?.total_posts ?? stats?.rooms.total_rooms ?? 0)
  const approvedPosts = Number(analytics?.postStatusBreakdown?.approved ?? stats?.posts?.active_posts ?? 0)
  const pendingOnlyPosts = Number(analytics?.postStatusBreakdown?.pending ?? 0)
  const needsReviewPosts = Number(analytics?.postStatusBreakdown?.needs_review ?? 0)
  const totalPendingReviewPosts =
    analytics?.postStatusBreakdown != null
      ? pendingOnlyPosts + needsReviewPosts
      : Number(stats?.posts?.pending_posts ?? 0)
  const rejectedPosts = Number(analytics?.postStatusBreakdown?.rejected ?? stats?.posts?.rejected_posts ?? 0)
  const aiFlaggedPosts = Number(stats?.posts?.ai_flagged_posts || 0)

  const occupancyPct = totalRooms > 0 ? Math.round((rentedRooms / totalRooms) * 100) : 0
  const radius = 36
  const circumference = 2 * Math.PI * radius
  const dashOffset = circumference - (occupancyPct / 100) * circumference

  const postsByMonth = analytics?.postsByMonth || []
  const maxPostsMonth = Math.max(...postsByMonth.map((m) => m.count), 1)

  const usersByMonth = analytics?.usersByMonth || []
  const maxUsersMonth = Math.max(...usersByMonth.map((m) => m.count), 1)

  const roomsByDistrict = analytics?.roomsByDistrict || []
  const maxDistrict = Math.max(...roomsByDistrict.map((d) => d.count), 1)

  const priceDistribution = analytics?.priceDistribution || []
  const maxPriceBucket = Math.max(...priceDistribution.map((p) => p.count), 1)

  const districtColors = ['#2563eb', '#0ea5e9', '#10b981', '#8b5cf6', '#f59e0b', '#ec4899', '#6366f1', '#14b8a6']
  const priceColors = ['#10b981', '#3b82f6', '#f59e0b', '#8b5cf6']

  const kpiCards: Array<{
    label: string
    value: number
    sub: string
    tab: string
    color: string
    preset?: AdminNavigationPreset
  }> = [
    { label: 'Tổng người dùng', value: totalUsers, sub: `Chủ trọ: ${totalLandlords}`, tab: 'users', color: '#2563eb', preset: { userRole: 'all' } },
    { label: 'Tổng chủ trọ', value: totalLandlords, sub: `Cơ sở: ${stats?.houses.total_houses || 0} dãy`, tab: 'houses', color: '#0284c7' },
    { label: 'Tổng phòng trọ', value: totalRooms, sub: `Giá TB: ${formatVND(stats?.rooms.average_price)}`, tab: 'houses', color: '#4f46e5' },
    { label: 'Tổng bài đăng', value: totalPosts, sub: `Cần xem xét: ${needsReviewPosts}`, tab: 'rooms', color: '#0f172a', preset: { roomStatus: 'all', roomAiStatus: 'all' } },
    { label: 'Bài đăng chờ duyệt', value: totalPendingReviewPosts, sub: 'Đang chờ kiểm tra', tab: 'rooms', color: totalPendingReviewPosts > 0 ? '#d97706' : '#0f172a', preset: { roomStatus: 'pending_queue', roomAiStatus: 'all' } },
    { label: 'Bài đăng đã duyệt', value: approvedPosts, sub: 'Đang hiển thị công khai', tab: 'rooms', color: '#059669', preset: { roomStatus: 'active', roomAiStatus: 'all' } },
    { label: 'Bài đăng bị từ chối', value: rejectedPosts, sub: 'Vi phạm / không hợp lệ', tab: 'rooms', color: rejectedPosts > 0 ? '#dc2626' : '#0f172a', preset: { roomStatus: 'rejected', roomAiStatus: 'all' } },
    { label: 'Bài đăng cảnh báo', value: aiFlaggedPosts, sub: 'Giá / ảnh / spam bất thường', tab: 'rooms', color: aiFlaggedPosts > 0 ? '#d97706' : '#059669', preset: { roomStatus: 'all', roomAiStatus: 'pending_review' } },
  ]

  const otherPosts = Math.max(0, totalPosts - approvedPosts - totalPendingReviewPosts - rejectedPosts)
  const [approvedPct, reviewPct, rejectedPct, otherPostsPct] = (() => {
    if (totalPosts <= 0) return [0, 0, 0, 0]
    const counts = [approvedPosts, totalPendingReviewPosts, rejectedPosts, otherPosts]
    const raw = counts.map((c) => (c / totalPosts) * 100)
    const floors = raw.map((v) => Math.floor(v))
    const remainder = 100 - floors.reduce((sum, v) => sum + v, 0)
    const order = raw
      .map((v, idx) => ({ idx, count: counts[idx], frac: v - floors[idx] }))
      .sort((a, b) => (Math.abs(b.frac - a.frac) > 1e-9 ? b.frac - a.frac : a.count - b.count))
    for (let i = 0; i < remainder; i++) {
      floors[order[i % order.length].idx] += 1
    }
    return floors
  })()

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {/* Pending Approval Alert Banner */}
      {(stats?.users?.pending_approvals ?? 0) > 0 && (
        <div
          style={{
            background: '#fffbeb',
            border: '1px solid #fde68a',
            borderLeft: '4px solid #d97706',
            borderRadius: '8px',
            padding: '10px 16px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ fontWeight: '700', color: '#92400e', fontSize: '0.84rem' }}>
            Có {stats?.users.pending_approvals} hồ sơ tài khoản mới đang chờ phê duyệt
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('approvals')}
            style={{
              background: '#0f172a',
              color: '#ffffff',
              border: 'none',
              padding: '6px 14px',
              borderRadius: '6px',
              fontSize: '0.78rem',
              fontWeight: '700',
              cursor: 'pointer',
            }}
          >
            Xét duyệt ngay
          </button>
        </div>
      )}

      {/* 8 KPI Cards — 2 hàng × 4 cột cân đối */}
      <div className="admin-grid-kpi">
        {kpiCards.map((card) => (
          <div
            key={card.label}
            className="admin-kpi-card"
            onClick={() => onNavigateTab(card.tab, card.preset)}
            role="button"
            tabIndex={0}
            style={{
              background: '#ffffff',
              padding: '12px 16px',
              borderRadius: '10px',
              border: '1px solid #e2e8f0',
              cursor: 'pointer',
            }}
          >
            <div style={{ fontSize: '0.72rem', fontWeight: '700', color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {card.label}
            </div>
            <div style={{ fontSize: '1.5rem', fontWeight: '800', color: card.color, lineHeight: 1.2, marginTop: '4px' }}>
              {card.value}
            </div>
            <div style={{ fontSize: '0.74rem', color: '#64748b', marginTop: '3px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {card.sub}
            </div>
          </div>
        ))}
      </div>

      {/* Row 1 Charts: Bài đăng theo tháng & Người dùng đăng ký theo tháng */}
      <div className="admin-grid-charts-2">
        <div style={{ background: '#ffffff', padding: '14px 18px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
            <div style={{ fontWeight: '700', color: '#0f172a', fontSize: '0.86rem' }}>
              Số Lượng Bài Đăng Theo Tháng (6 tháng gần nhất)
            </div>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '0.72rem', color: '#2563eb', fontWeight: '600', whiteSpace: 'nowrap' }}>
              <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: '#3b82f6' }} />
              Bài đăng
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: '10px', height: '104px', paddingTop: '6px' }}>
            {postsByMonth.map((m) => {
              const barH = Math.max(6, Math.round((m.count / maxPostsMonth) * 64))
              return (
                <div key={m.ym} className="admin-chart-col">
                  <span className="admin-chart-tooltip">
                    {m.label}: {m.count} bài đăng
                  </span>
                  <span style={{ fontSize: '0.72rem', fontWeight: '700', color: '#1d4ed8', lineHeight: 1 }}>{m.count}</span>
                  <div
                    className="admin-chart-bar"
                    style={{
                      width: '100%',
                      maxWidth: '34px',
                      height: `${barH}px`,
                      background: m.count > 0 ? 'linear-gradient(180deg, #60a5fa 0%, #2563eb 100%)' : '#e2e8f0',
                      borderRadius: '5px 5px 2px 2px',
                    }}
                  />
                  <span style={{ fontSize: '0.71rem', color: '#64748b', fontWeight: '600', lineHeight: 1 }}>{m.label}</span>
                </div>
              )
            })}
          </div>
        </div>

        <div style={{ background: '#ffffff', padding: '14px 18px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
            <div style={{ fontWeight: '700', color: '#0f172a', fontSize: '0.86rem' }}>
              Người Dùng Đăng Ký Theo Thời Gian (6 tháng gần nhất)
            </div>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '0.72rem', color: '#059669', fontWeight: '600', whiteSpace: 'nowrap' }}>
              <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: '#10b981' }} />
              Tài khoản mới
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: '10px', height: '104px', paddingTop: '6px' }}>
            {usersByMonth.map((m) => {
              const barH = Math.max(6, Math.round((m.count / maxUsersMonth) * 64))
              return (
                <div key={m.ym} className="admin-chart-col">
                  <span className="admin-chart-tooltip">
                    {m.label}: {m.count} tài khoản mới
                  </span>
                  <span style={{ fontSize: '0.72rem', fontWeight: '700', color: '#047857', lineHeight: 1 }}>{m.count}</span>
                  <div
                    className="admin-chart-bar"
                    style={{
                      width: '100%',
                      maxWidth: '34px',
                      height: `${barH}px`,
                      background: m.count > 0 ? 'linear-gradient(180deg, #34d399 0%, #059669 100%)' : '#e2e8f0',
                      borderRadius: '5px 5px 2px 2px',
                    }}
                  />
                  <span style={{ fontSize: '0.71rem', color: '#64748b', fontWeight: '600', lineHeight: 1 }}>{m.label}</span>
                </div>
              )
            })}
          </div>
        </div>
      </div>

      {/* Row 2 Charts: Khu vực Đà Nẵng, Phân bố giá thuê, Tỷ lệ duyệt & Lấp đầy */}
      <div className="admin-grid-charts-3">
        {/* Bài đăng theo quận/huyện Đà Nẵng */}
        <div style={{ background: '#ffffff', padding: '14px 18px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
          <div style={{ fontWeight: '700', color: '#0f172a', fontSize: '0.86rem', marginBottom: '8px' }}>
            Bài Đăng Theo Quận/Huyện Đà Nẵng
          </div>
          {roomsByDistrict.length === 0 ? (
            <div style={{ fontSize: '0.8rem', color: '#94a3b8', padding: '12px 0' }}>Chưa có dữ liệu khu vực</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
              {roomsByDistrict.map((d, idx) => {
                const pct = d.count > 0 ? Math.max(6, Math.round((d.count / maxDistrict) * 100)) : 0
                const barColor = districtColors[idx % districtColors.length]
                return (
                  <div key={d.district} className="admin-bar-row" title={`${d.district}: ${d.count} bài đăng`}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.73rem', marginBottom: '2px' }}>
                      <span style={{ color: '#334155', fontWeight: '600', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                        <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: barColor, flexShrink: 0 }} />
                        {d.district}
                      </span>
                      <strong style={{ color: d.count > 0 ? '#0f172a' : '#94a3b8' }}>{d.count} tin</strong>
                    </div>
                    <div style={{ width: '100%', height: '5px', background: '#f1f5f9', borderRadius: '999px', overflow: 'hidden' }}>
                      <div style={{ width: `${pct}%`, height: '100%', background: barColor, borderRadius: '999px', transition: 'width 0.35s ease' }} />
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* Phân bố mức giá bài đăng */}
        <div style={{ background: '#ffffff', padding: '14px 18px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
          <div style={{ fontWeight: '700', color: '#0f172a', fontSize: '0.86rem', marginBottom: '10px' }}>
            Phân Bố Mức Giá Bài Đăng
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {priceDistribution.map((b, idx) => {
              const pct = Math.round((b.count / maxPriceBucket) * 100)
              const tierColor = priceColors[idx % priceColors.length]
              return (
                <div key={b.label} className="admin-bar-row" title={`${b.label}: ${b.count} bài đăng`}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.76rem', marginBottom: '3px' }}>
                    <span style={{ color: '#334155', fontWeight: '600', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                      <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: tierColor, flexShrink: 0 }} />
                      {b.label}
                    </span>
                    <strong style={{ color: '#0f172a' }}>{b.count} bài</strong>
                  </div>
                  <div style={{ width: '100%', height: '6px', background: '#f1f5f9', borderRadius: '999px', overflow: 'hidden' }}>
                    <div style={{ width: `${pct}%`, height: '100%', background: tierColor, borderRadius: '999px', transition: 'width 0.35s ease' }} />
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        {/* Tỷ lệ kiểm duyệt bài đăng & Tỷ lệ lấp đầy phòng trọ (tách rõ 2 mục) */}
        <div style={{ background: '#ffffff', padding: '14px 18px', borderRadius: '10px', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: '10px' }}>
          <div>
            <div style={{ fontWeight: '700', color: '#0f172a', fontSize: '0.86rem', marginBottom: '7px' }}>
              Tỷ Lệ Kiểm Duyệt Bài Đăng ({totalPosts} bài)
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.72rem', marginBottom: '5px', gap: '4px', flexWrap: 'wrap' }}>
              <span style={{ color: '#059669', fontWeight: '700' }}>Duyệt: {approvedPct}%</span>
              <span style={{ color: '#d97706', fontWeight: '700' }}>Chờ: {reviewPct}%</span>
              <span style={{ color: '#ef4444', fontWeight: '700' }}>Từ chối: {rejectedPct}%</span>
              {otherPostsPct > 0 && (
                <span style={{ color: '#64748b', fontWeight: '700' }}>Ẩn/Khác: {otherPostsPct}%</span>
              )}
            </div>
            <div style={{ width: '100%', height: '8px', background: '#f1f5f9', borderRadius: '999px', overflow: 'hidden', display: 'flex' }}>
              <div style={{ width: `${approvedPct}%`, background: '#10b981', height: '100%' }} />
              <div style={{ width: `${reviewPct}%`, background: '#f59e0b', height: '100%' }} />
              <div style={{ width: `${rejectedPct}%`, background: '#ef4444', height: '100%' }} />
              {otherPostsPct > 0 && <div style={{ width: `${otherPostsPct}%`, background: '#94a3b8', height: '100%' }} />}
            </div>
          </div>

          <div style={{ borderTop: '1px solid #f1f5f9', paddingTop: '10px' }}>
            <div style={{ fontWeight: '700', color: '#0f172a', fontSize: '0.86rem', marginBottom: '8px' }}>
              Tỷ Lệ Lấp Đầy Phòng Trọ (Quản lý nội bộ)
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
              <div style={{ position: 'relative', width: '84px', height: '84px', flexShrink: 0 }}>
                <svg width="84" height="84" viewBox="0 0 88 88">
                  <circle cx="44" cy="44" r={radius} fill="none" stroke="#d1fae5" strokeWidth="10" />
                  <circle
                    cx="44"
                    cy="44"
                    r={radius}
                    fill="none"
                    stroke="#2563eb"
                    strokeWidth="10"
                    strokeLinecap="round"
                    strokeDasharray={circumference}
                    strokeDashoffset={dashOffset}
                    transform="rotate(-90 44 44)"
                  />
                </svg>
                <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
                  <span style={{ fontSize: '0.92rem', fontWeight: '800', color: '#1d4ed8', lineHeight: 1 }}>{occupancyPct}%</span>
                  <span style={{ fontSize: '0.6rem', color: '#64748b', marginTop: '2px' }}>Lấp đầy</span>
                </div>
              </div>
              <div style={{ flex: 1, fontSize: '0.77rem', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ color: '#64748b', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                    <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: '#2563eb' }} />
                    Đã thuê
                  </span>
                  <strong style={{ color: '#1d4ed8' }}>{rentedRooms} phòng</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ color: '#64748b', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                    <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: '#10b981' }} />
                    Còn trống
                  </span>
                  <strong style={{ color: '#059669' }}>{availableRooms} phòng</strong>
                </div>
                {maintenanceRooms > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ color: '#64748b', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                      <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: '#94a3b8' }} />
                      Bảo trì
                    </span>
                    <strong style={{ color: '#475569' }}>{maintenanceRooms} phòng</strong>
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: '#64748b' }}>Tổng phòng</span>
                  <strong style={{ color: '#0f172a' }}>{totalRooms} phòng</strong>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
