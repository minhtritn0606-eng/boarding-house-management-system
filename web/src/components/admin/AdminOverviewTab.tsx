import type { AdminStats, AdminAnalytics } from '../../services/api'
import { formatVND } from './AdminShared'

interface AdminOverviewTabProps {
  stats: AdminStats | null
  analytics: AdminAnalytics | null
  onNavigateTab: (tab: any) => void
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
  const totalPosts = Number(stats?.posts?.total_posts ?? stats?.rooms.total_rooms ?? 0)
  const approvedPosts = Number(analytics?.postStatusBreakdown?.approved ?? stats?.posts?.active_posts ?? 0)
  const pendingPosts = Number(analytics?.postStatusBreakdown?.pending ?? stats?.posts?.pending_posts ?? 0)
  const needsReviewPosts = Number(analytics?.postStatusBreakdown?.needs_review ?? 0)
  const rejectedPosts = Number(analytics?.postStatusBreakdown?.rejected ?? stats?.posts?.rejected_posts ?? 0)
  const aiFlaggedPosts = Number(stats?.posts?.ai_flagged_posts || 0)

  const occupancyPct = totalRooms > 0 ? Math.round((rentedRooms / totalRooms) * 100) : 0
  const radius = 48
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

  const kpiCards = [
    { label: 'Tổng người dùng', value: totalUsers, sub: `Chủ trọ: ${totalLandlords}`, tab: 'users', color: '#2563eb' },
    { label: 'Tổng chủ trọ', value: totalLandlords, sub: `Cơ sở: ${stats?.houses.total_houses || 0} dãy`, tab: 'houses', color: '#0284c7' },
    { label: 'Tổng phòng trọ', value: totalRooms, sub: `Giá TB: ${formatVND(stats?.rooms.average_price)}`, tab: 'houses', color: '#4f46e5' },
    { label: 'Tổng bài đăng', value: totalPosts, sub: `Cần xem xét: ${needsReviewPosts}`, tab: 'rooms', color: '#0f172a' },
    { label: 'Bài đăng chờ duyệt', value: pendingPosts, sub: 'Đang chờ kiểm tra', tab: 'rooms', color: pendingPosts > 0 ? '#d97706' : '#0f172a' },
    { label: 'Bài đăng đã duyệt', value: approvedPosts, sub: 'Đang hiển thị công khai', tab: 'rooms', color: '#059669' },
    { label: 'Bài đăng bị từ chối', value: rejectedPosts, sub: 'Vi phạm / không hợp lệ', tab: 'rooms', color: rejectedPosts > 0 ? '#dc2626' : '#0f172a' },
    { label: 'Bài đăng cảnh báo AI', value: aiFlaggedPosts, sub: 'Giá / ảnh bất thường', tab: 'rooms', color: aiFlaggedPosts > 0 ? '#d97706' : '#059669' },
  ]

  const approvedPct = totalPosts > 0 ? Math.round((approvedPosts / totalPosts) * 100) : 0
  const reviewPct = totalPosts > 0 ? Math.round(((pendingPosts + needsReviewPosts) / totalPosts) * 100) : 0
  const rejectedPct = totalPosts > 0 ? Math.round((rejectedPosts / totalPosts) * 100) : 0

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Pending Approval Alert Banner */}
      {(stats?.users?.pending_approvals ?? 0) > 0 && (
        <div
          style={{
            background: '#fffbeb',
            border: '1px solid #fde68a',
            borderLeft: '4px solid #d97706',
            borderRadius: '10px',
            padding: '14px 20px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '16px',
            flexWrap: 'wrap',
          }}
        >
          <div>
            <div style={{ fontWeight: '700', color: '#92400e', fontSize: '0.9rem' }}>
              Có {stats?.users.pending_approvals} hồ sơ tài khoản mới đang chờ phê duyệt
            </div>
            <div style={{ fontSize: '0.8rem', color: '#b45309', marginTop: '2px' }}>
              Kiểm tra thông tin cơ sở trọ và kích hoạt tài khoản cho Chủ trọ / Người đăng bài.
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('approvals')}
            style={{
              background: '#0f172a',
              color: '#ffffff',
              border: 'none',
              padding: '8px 16px',
              borderRadius: '6px',
              fontSize: '0.82rem',
              fontWeight: '700',
              cursor: 'pointer',
            }}
          >
            Xét duyệt ngay
          </button>
        </div>
      )}

      {/* 8 KPI Cards */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
          gap: '14px',
        }}
      >
        {kpiCards.map((card) => (
          <div
            key={card.label}
            onClick={() => onNavigateTab(card.tab)}
            role="button"
            tabIndex={0}
            style={{
              background: '#ffffff',
              padding: '18px 20px',
              borderRadius: '10px',
              border: '1px solid #e2e8f0',
              cursor: 'pointer',
            }}
          >
            <div style={{ fontSize: '0.75rem', fontWeight: '700', color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              {card.label}
            </div>
            <div style={{ fontSize: '1.85rem', fontWeight: '800', color: card.color, lineHeight: 1.2, marginTop: '8px' }}>
              {card.value}
            </div>
            <div style={{ fontSize: '0.77rem', color: '#64748b', marginTop: '6px' }}>{card.sub}</div>
          </div>
        ))}
      </div>

      {/* Row 1 Charts: Bài đăng theo tháng & Người dùng đăng ký theo tháng */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '16px' }}>
        <div style={{ background: '#ffffff', padding: '20px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
            <div style={{ fontWeight: '700', color: '#0f172a', fontSize: '0.92rem' }}>
              Số Lượng Bài Đăng Theo Tháng (6 tháng gần nhất)
            </div>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.75rem', color: '#2563eb', fontWeight: '600' }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#3b82f6' }} />
              Bài đăng
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: '12px', height: '140px', paddingTop: '12px' }}>
            {postsByMonth.map((m) => {
              const barH = Math.max(8, Math.round((m.count / maxPostsMonth) * 105))
              return (
                <div key={m.ym} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px' }}>
                  <span style={{ fontSize: '0.75rem', fontWeight: '700', color: '#1d4ed8' }}>{m.count}</span>
                  <div
                    style={{
                      width: '100%',
                      maxWidth: '38px',
                      height: `${barH}px`,
                      background: m.count > 0 ? 'linear-gradient(180deg, #60a5fa 0%, #2563eb 100%)' : '#e2e8f0',
                      borderRadius: '6px 6px 2px 2px',
                    }}
                  />
                  <span style={{ fontSize: '0.74rem', color: '#64748b', fontWeight: '600' }}>{m.label}</span>
                </div>
              )
            })}
          </div>
        </div>

        <div style={{ background: '#ffffff', padding: '20px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
            <div style={{ fontWeight: '700', color: '#0f172a', fontSize: '0.92rem' }}>
              Người Dùng Đăng Ký Theo Thời Gian (6 tháng gần nhất)
            </div>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.75rem', color: '#059669', fontWeight: '600' }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#10b981' }} />
              Tài khoản mới
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: '12px', height: '140px', paddingTop: '12px' }}>
            {usersByMonth.map((m) => {
              const barH = Math.max(8, Math.round((m.count / maxUsersMonth) * 105))
              return (
                <div key={m.ym} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px' }}>
                  <span style={{ fontSize: '0.75rem', fontWeight: '700', color: '#047857' }}>{m.count}</span>
                  <div
                    style={{
                      width: '100%',
                      maxWidth: '38px',
                      height: `${barH}px`,
                      background: m.count > 0 ? 'linear-gradient(180deg, #34d399 0%, #059669 100%)' : '#e2e8f0',
                      borderRadius: '6px 6px 2px 2px',
                    }}
                  />
                  <span style={{ fontSize: '0.74rem', color: '#64748b', fontWeight: '600' }}>{m.label}</span>
                </div>
              )
            })}
          </div>
        </div>
      </div>

      {/* Row 2 Charts: Khu vực Đà Nẵng, Phân bố giá thuê, Tỷ lệ duyệt & Lấp đầy */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '16px' }}>
        {/* Phòng trọ theo khu vực */}
        <div style={{ background: '#ffffff', padding: '20px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
          <div style={{ fontWeight: '700', color: '#0f172a', fontSize: '0.92rem', marginBottom: '14px' }}>
            Phòng Trọ & Bài Đăng Theo Khu Vực Đà Nẵng
          </div>
          {roomsByDistrict.length === 0 ? (
            <div style={{ fontSize: '0.82rem', color: '#94a3b8', padding: '20px 0' }}>Chưa có dữ liệu khu vực</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {roomsByDistrict.map((d, idx) => {
                const pct = Math.round((d.count / maxDistrict) * 100)
                const barColor = districtColors[idx % districtColors.length]
                return (
                  <div key={d.district}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', marginBottom: '4px' }}>
                      <span style={{ color: '#334155', fontWeight: '600', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                        <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: barColor, flexShrink: 0 }} />
                        {d.district}
                      </span>
                      <strong style={{ color: '#0f172a' }}>{d.count} tin</strong>
                    </div>
                    <div style={{ width: '100%', height: '8px', background: '#f1f5f9', borderRadius: '999px', overflow: 'hidden' }}>
                      <div style={{ width: `${pct}%`, height: '100%', background: barColor, borderRadius: '999px' }} />
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* Phân bố giá thuê phòng */}
        <div style={{ background: '#ffffff', padding: '20px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
          <div style={{ fontWeight: '700', color: '#0f172a', fontSize: '0.92rem', marginBottom: '14px' }}>
            Phân Bố Mức Giá Thuê Phòng
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {priceDistribution.map((b, idx) => {
              const pct = Math.round((b.count / maxPriceBucket) * 100)
              const tierColor = priceColors[idx % priceColors.length]
              return (
                <div key={b.label}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', marginBottom: '4px' }}>
                    <span style={{ color: '#334155', fontWeight: '600', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                      <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: tierColor, flexShrink: 0 }} />
                      {b.label}
                    </span>
                    <strong style={{ color: '#0f172a' }}>{b.count} phòng</strong>
                  </div>
                  <div style={{ width: '100%', height: '8px', background: '#f1f5f9', borderRadius: '999px', overflow: 'hidden' }}>
                    <div style={{ width: `${pct}%`, height: '100%', background: tierColor, borderRadius: '999px' }} />
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        {/* Tỷ lệ kiểm duyệt bài đăng & Tỷ lệ lấp đầy */}
        <div style={{ background: '#ffffff', padding: '20px', borderRadius: '10px', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: '16px' }}>
          <div>
            <div style={{ fontWeight: '700', color: '#0f172a', fontSize: '0.92rem', marginBottom: '12px' }}>
              Tỷ Lệ Kiểm Duyệt Bài Đăng
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', marginBottom: '6px', gap: '6px', flexWrap: 'wrap' }}>
              <span style={{ color: '#059669', fontWeight: '700' }}>Duyệt: {approvedPct}%</span>
              <span style={{ color: '#d97706', fontWeight: '700' }}>Chờ / Xem xét: {reviewPct}%</span>
              <span style={{ color: '#ef4444', fontWeight: '700' }}>Từ chối: {rejectedPct}%</span>
            </div>
            <div style={{ width: '100%', height: '10px', background: '#f1f5f9', borderRadius: '999px', overflow: 'hidden', display: 'flex' }}>
              <div style={{ width: `${approvedPct}%`, background: '#10b981', height: '100%' }} />
              <div style={{ width: `${reviewPct}%`, background: '#f59e0b', height: '100%' }} />
              <div style={{ width: `${rejectedPct}%`, background: '#ef4444', height: '100%' }} />
            </div>
          </div>

          <div style={{ borderTop: '1px solid #f1f5f9', paddingTop: '14px', display: 'flex', alignItems: 'center', gap: '18px' }}>
            <div style={{ position: 'relative', width: '116px', height: '116px', flexShrink: 0 }}>
              <svg width="116" height="116" viewBox="0 0 116 116">
                <circle cx="58" cy="58" r={radius} fill="none" stroke="#dbeafe" strokeWidth="12" />
                <circle
                  cx="58"
                  cy="58"
                  r={radius}
                  fill="none"
                  stroke="#2563eb"
                  strokeWidth="12"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={dashOffset}
                  transform="rotate(-90 58 58)"
                />
              </svg>
              <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
                <span style={{ fontSize: '1.15rem', fontWeight: '800', color: '#1d4ed8', lineHeight: 1 }}>{occupancyPct}%</span>
                <span style={{ fontSize: '0.68rem', color: '#64748b', marginTop: '2px' }}>Lấp đầy</span>
              </div>
            </div>
            <div style={{ flex: 1, fontSize: '0.82rem', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ color: '#64748b', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#2563eb' }} />
                  Đã thuê
                </span>
                <strong style={{ color: '#1d4ed8' }}>{rentedRooms} phòng</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ color: '#64748b', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#10b981' }} />
                  Còn trống
                </span>
                <strong style={{ color: '#059669' }}>{availableRooms} phòng</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#64748b' }}>Tổng phòng</span>
                <strong style={{ color: '#0f172a' }}>{totalRooms} phòng</strong>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
