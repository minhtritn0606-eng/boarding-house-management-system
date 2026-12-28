import { Link } from 'react-router-dom'
import { useRooms } from '../context/RoomContext'
import { useAuth } from '../context/AuthContext'
import RoomCard, { RoomCardSkeleton } from '../components/RoomCard'

export default function HomePage() {
  const { rooms, isLoading } = useRooms()
  const { user, isAuthenticated } = useAuth()
  const isAdmin = isAuthenticated && user?.role === 'admin'
  const showSkeleton = isLoading && rooms.length === 0

  const availableRooms = rooms.filter((r) => {
    const isPublicActive = !r.status || r.status === 'active' || r.status === 'available'
    const isAiApproved = !r.aiReviewStatus || r.aiReviewStatus === 'approved'
    return isPublicActive && isAiApproved
  })
  const newest = [...availableRooms]
    .sort((a, b) => (b.postedDate || '').localeCompare(a.postedDate || ''))
    .slice(0, 8)
  const cheap = [...availableRooms].sort((a, b) => a.price - b.price).slice(0, 8)

  return (
    <main>
      <section className="hero large-hero">
        <div className="hero-inner">
          <div className="hero-text">
            <h1>Tìm phòng trọ Đà Nẵng nhanh chóng và minh bạch</h1>
            <p>
              BoardingHouse giúp bạn dễ dàng tìm phòng trọ, studio và căn hộ mini với hình ảnh thực tế, giá thuê rõ ràng,
              bản đồ trực quan và đặt lịch xem phòng trực tuyến.
            </p>
            <div className="hero-cta-group">
              <Link to="/rooms" className="cta">Tìm phòng ngay</Link>
              {isAdmin ? (
                <Link to="/admin" className="cta-secondary">Mở Cổng Quản trị</Link>
              ) : (
                <Link to="/create-room" className="cta-secondary">Đăng tin cho thuê</Link>
              )}
            </div>
          </div>
          <div className="hero-features">
            <div className="feature-card">
              <h4>Thông tin minh bạch</h4>
              <p>Địa chỉ, giá thuê, diện tích và tiện nghi được kiểm duyệt trước khi hiển thị.</p>
            </div>
            <div className="feature-card">
              <h4>Lọc & so sánh nhanh</h4>
              <p>Tìm theo quận, mức giá, diện tích và so sánh các phòng trọ.</p>
            </div>
            <div className="feature-card">
              <h4>Dành cho chủ trọ</h4>
              <p>Đăng tin miễn phí, quản lý bài đăng và nhận lịch hẹn xem phòng trực tiếp.</p>
            </div>
          </div>
        </div>
      </section>

      <section className="how-it-works">
        <h2>Cách thức hoạt động</h2>
        <div className="steps">
          <div className="step">
            <div className="step-head">
              <strong>1</strong>
              <h4>Tìm kiếm & Lọc</h4>
            </div>
            <p>Sử dụng bộ lọc để thu hẹp khu vực, giá, diện tích và loại phòng theo nhu cầu.</p>
          </div>
          <div className="step">
            <div className="step-head">
              <strong>2</strong>
              <h4>Xem chi tiết</h4>
            </div>
            <p>Xem ảnh thực tế, mô tả, tiện nghi, trạng thái phòng và vị trí trên bản đồ.</p>
          </div>
          <div className="step">
            <div className="step-head">
              <strong>3</strong>
              <h4>Liên hệ & Đặt lịch</h4>
            </div>
            <p>Gửi yêu cầu xem phòng trực tuyến để chủ trọ xác nhận và hẹn lịch trực tiếp.</p>
          </div>
        </div>
      </section>

      <section className="featured">
        <div className="section-header-row">
          <h3>Phòng mới đăng</h3>
          <Link to="/rooms" className="see-all-link">Xem tất cả →</Link>
        </div>
        <div className="featured-grid">
          {showSkeleton
            ? Array.from({ length: 4 }).map((_, i) => <RoomCardSkeleton key={`new-sk-${i}`} />)
            : newest.map((r) => <RoomCard key={r.id} room={r} />)}
        </div>
      </section>

      <section className="featured">
        <div className="section-header-row">
          <h3>Phòng giá rẻ</h3>
          <Link to="/rooms" className="see-all-link">Xem tất cả →</Link>
        </div>
        <div className="featured-grid">
          {showSkeleton
            ? Array.from({ length: 4 }).map((_, i) => <RoomCardSkeleton key={`cheap-sk-${i}`} />)
            : cheap.map((r) => <RoomCard key={r.id} room={r} />)}
        </div>
      </section>

      <section className="mission">
        <h2>Về chúng tôi</h2>
        <p>
          BoardingHouse được xây dựng nhằm hỗ trợ người tìm nhà tiếp cận thông tin minh bạch, giảm rủi ro và tiết kiệm thời gian.
          Chúng tôi kết nối người thuê với chủ nhà đáng tin cậy, cung cấp bộ lọc mạnh mẽ và trải nghiệm đặt lịch trực tiếp.
        </p>
        <ul>
          <li>Minh bạch thông tin — ảnh thật, mô tả rõ ràng</li>
          <li>Giao tiếp thuận tiện — liên hệ trực tiếp chủ trọ</li>
          <li>Tiện ích tìm kiếm — lọc theo nhiều tiêu chí</li>
        </ul>
      </section>

      <section className="faq">
        <h3>Câu hỏi thường gặp</h3>
        <details>
          <summary>Làm sao để chủ trọ đăng bài cho thuê?</summary>
          <p>Nhấn vào nút "Đăng tin" trên thanh điều hướng hoặc "Đăng nhập", sau đó điền thông tin phòng để đăng ngay.</p>
        </details>
        <details>
          <summary>Làm sao để người thuê đặt lịch xem phòng?</summary>
          <p>Vào trang chi tiết phòng, dùng form "Liên hệ / Đặt lịch" để gửi yêu cầu — chủ trọ sẽ gọi lại.</p>
        </details>
        <details>
          <summary>Phải đăng ký tài khoản mới xem được phòng không?</summary>
          <p>Không cần — người thuê có thể xem đầy đủ thông tin và gửi yêu cầu mà không cần đăng nhập.</p>
        </details>
      </section>
    </main>
  )
}
