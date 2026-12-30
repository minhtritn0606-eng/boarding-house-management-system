import { useState, useEffect } from 'react'
import { adminApi } from '../../services/api'
import { formatDateTimeVN, formatVND, postStatusMeta, getAuditActionMeta } from './AdminShared'

interface AdminPostDetailModalProps {
  postId: number | null
  onClose: () => void
  onChanged: () => void
  onNotify: (msg: string, type?: 'success' | 'error') => void
}

export default function AdminPostDetailModal({
  postId,
  onClose,
  onChanged,
  onNotify,
}: AdminPostDetailModalProps) {
  const [loading, setLoading] = useState(false)
  const [detail, setDetail] = useState<{ post: any; aiAnalysis: any; moderationHistory: any[] } | null>(null)
  const [actionLoading, setActionLoading] = useState(false)
  const [noteInput, setNoteInput] = useState('')
  const [selectedImage, setSelectedImage] = useState<string | null>(null)

  const loadDetail = async (id: number) => {
    setLoading(true)
    try {
      const res = await adminApi.getPostDetail(id)
      setDetail(res)
      setSelectedImage(res.post?.images?.[0] || null)
    } catch (err: any) {
      onNotify(err.message || 'Không thể tải chi tiết bài đăng', 'error')
      onClose()
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (postId) {
      setNoteInput('')
      loadDetail(postId)
    } else {
      setDetail(null)
    }
  }, [postId])

  if (!postId) return null

  const runAction = async (fn: () => Promise<any>, successFallback: string) => {
    setActionLoading(true)
    try {
      const res = await fn()
      onNotify(res?.message || successFallback)
      await loadDetail(postId)
      onChanged()
    } catch (err: any) {
      onNotify(err.message || 'Thao tác thất bại', 'error')
    } finally {
      setActionLoading(false)
    }
  }

  const post = detail?.post
  const ai = detail?.aiAnalysis
  const history = detail?.moderationHistory || []
  const st = postStatusMeta(post?.status, post?.ai_review_status)

  return (
    <div
      onClick={() => !actionLoading && onClose()}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(15, 23, 42, 0.7)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 999999,
        padding: '20px',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: '#ffffff',
          borderRadius: '14px',
          width: '100%',
          maxWidth: '940px',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          boxShadow: '0 24px 48px rgba(15, 23, 42, 0.28)',
        }}
      >
        {/* Header */}
        <div style={{ padding: '16px 22px', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: '800', color: '#0f172a' }}>
                Chi tiết & Kiểm duyệt bài đăng #{postId}
              </h3>
              {post && (
                <span
                  style={{
                    display: 'inline-block',
                    padding: '3px 9px',
                    borderRadius: '4px',
                    fontSize: '0.74rem',
                    fontWeight: '700',
                    background: st.bg,
                    color: st.color,
                    border: `1px solid ${st.border}`,
                  }}
                >
                  {st.label}
                </span>
              )}
            </div>
            {post && (
              <div style={{ fontSize: '0.78rem', color: '#64748b', marginTop: '3px' }}>
                Đăng ngày: {formatDateTimeVN(post.created_at)} • Người đăng: {post.landlord_name} ({post.landlord_phone || post.landlord_email || '—'})
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{ background: '#f1f5f9', border: 'none', width: '32px', height: '32px', borderRadius: '50%', color: '#475569', fontWeight: '700', cursor: 'pointer' }}
          >
            ✕
          </button>
        </div>

        {/* Body */}
        <div style={{ padding: '20px 22px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '18px' }}>
          {loading || !post ? (
            <div style={{ textAlign: 'center', padding: '50px', color: '#64748b' }}>Đang tải chi tiết bài đăng & kết quả kiểm duyệt...</div>
          ) : (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '20px' }}>
                {/* Left: Images & Basic Info */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  {selectedImage ? (
                    <img
                      src={selectedImage}
                      alt={post.title}
                      style={{ width: '100%', height: '220px', objectFit: 'cover', borderRadius: '10px', border: '1px solid #e2e8f0' }}
                    />
                  ) : (
                    <div style={{ width: '100%', height: '160px', borderRadius: '10px', background: '#f8fafc', border: '1px dashed #cbd5e1', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#94a3b8', fontSize: '0.84rem' }}>
                      Không có hình ảnh đính kèm
                    </div>
                  )}

                  {Array.isArray(post.images) && post.images.length > 1 && (
                    <div style={{ display: 'flex', gap: '8px', overflowX: 'auto' }}>
                      {post.images.map((img: string, idx: number) => (
                        <img
                          key={idx}
                          src={img}
                          alt={`Ảnh ${idx + 1}`}
                          onClick={() => setSelectedImage(img)}
                          style={{
                            width: '60px',
                            height: '46px',
                            objectFit: 'cover',
                            borderRadius: '6px',
                            cursor: 'pointer',
                            border: selectedImage === img ? '2px solid #0f172a' : '1px solid #e2e8f0',
                          }}
                        />
                      ))}
                    </div>
                  )}

                  <div style={{ background: '#f8fafc', padding: '14px', borderRadius: '10px', border: '1px solid #e2e8f0', fontSize: '0.84rem', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <div style={{ fontWeight: '800', color: '#0f172a', fontSize: '0.96rem' }}>{post.title}</div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: '#64748b' }}>Giá thuê:</span>
                      <strong style={{ color: '#0f172a' }}>{formatVND(post.price)} / tháng</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: '#64748b' }}>Diện tích:</span>
                      <strong>{post.area || 20} m²</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: '#64748b' }}>Cơ sở / Dãy trọ:</span>
                      <strong>{post.house_name}</strong>
                    </div>
                    <div>
                      <span style={{ color: '#64748b' }}>Địa chỉ: </span>
                      <span style={{ color: '#1e293b', fontWeight: '500' }}>
                        {[post.address, post.district, post.city].filter(Boolean).join(', ')}
                      </span>
                    </div>
                  </div>

                  <div>
                    <div style={{ fontSize: '0.8rem', fontWeight: '700', color: '#334155', marginBottom: '6px' }}>Mô tả bài đăng</div>
                    <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '10px 12px', fontSize: '0.84rem', color: '#334155', lineHeight: 1.55, whiteSpace: 'pre-wrap' }}>
                      {post.description || 'Không có mô tả chi tiết.'}
                    </div>
                  </div>
                </div>

                {/* Right: AI Moderation Analysis & Decision Panel */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  <div style={{ background: '#f8fafc', padding: '16px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                      <div style={{ fontWeight: '800', fontSize: '0.9rem', color: '#0f172a' }}>Kết Quả Kiểm Duyệt Tự Động</div>
                      <span
                        style={{
                          padding: '3px 9px',
                          borderRadius: '4px',
                          fontSize: '0.75rem',
                          fontWeight: '700',
                          background: (ai?.riskScore || 0) >= 70 ? '#fef2f2' : (ai?.riskScore || 0) >= 30 ? '#fef3c7' : '#f0fdf4',
                          color: (ai?.riskScore || 0) >= 70 ? '#dc2626' : (ai?.riskScore || 0) >= 30 ? '#b45309' : '#059669',
                        }}
                      >
                        Điểm rủi ro: {ai?.riskScore ?? 0}/100
                      </span>
                    </div>

                    <div style={{ fontSize: '0.74rem', color: '#64748b', marginBottom: '10px' }}>
                      Phiên bản: {ai?.modelVersion}
                    </div>

                    {/* 1. Phân tích giá tham chiếu */}
                    <div style={{ background: '#ffffff', padding: '10px 12px', borderRadius: '8px', border: '1px solid #e2e8f0', marginBottom: '10px', fontSize: '0.8rem' }}>
                      <div style={{ fontWeight: '700', color: '#0f172a', marginBottom: '4px' }}>1. Phân tích mức giá khu vực</div>
                      {ai?.priceAnalysis?.referenceAvgPrice ? (
                        <>
                          <div style={{ color: '#475569' }}>
                            Giá trung bình tham chiếu ({ai.priceAnalysis.sampleCount} tin cùng khu vực):{' '}
                            <strong style={{ color: '#0f172a' }}>{formatVND(ai.priceAnalysis.referenceAvgPrice)}</strong>
                            {' '}({ai.priceAnalysis.deviationPercent > 0 ? '+' : ''}{ai.priceAnalysis.deviationPercent}%)
                          </div>
                          <div style={{ color: ai.priceAnalysis.deviationPercent < -45 ? '#dc2626' : '#059669', fontWeight: '600', marginTop: '2px' }}>
                            {ai.priceAnalysis.assessment}
                          </div>
                        </>
                      ) : (
                        <div style={{ color: '#64748b' }}>{ai?.priceAnalysis?.assessment}</div>
                      )}
                    </div>

                    {/* 2. Phân tích hình ảnh trùng lặp */}
                    <div style={{ background: '#ffffff', padding: '10px 12px', borderRadius: '8px', border: '1px solid #e2e8f0', marginBottom: '10px', fontSize: '0.8rem' }}>
                      <div style={{ fontWeight: '700', color: '#0f172a', marginBottom: '4px' }}>2. Kiểm tra trùng lặp hình ảnh (SHA-256 + Perceptual dHash)</div>
                      {ai?.duplicateImages && ai.duplicateImages.length > 0 ? (
                        <div style={{ color: '#dc2626', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                          {ai.duplicateImages.map((d: any, idx: number) => (
                            <div key={idx}>
                              {d.match_type === 'perceptual'
                                ? `Ảnh tương đồng thị giác ${d.similarity_percent ?? ''}% (dHash) với bài đăng #${d.post_id} (${d.title}) — ${d.poster_name}`
                                : `Trùng ảnh tuyệt đối (SHA-256) với bài đăng #${d.post_id} (${d.title}) — ${d.poster_name}`}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div style={{ color: '#059669', fontWeight: '600' }}>Không phát hiện hình ảnh trùng lặp trên hệ thống</div>
                      )}
                    </div>

                    {/* 3. Cờ cảnh báo & Tóm tắt */}
                    {ai?.flags && ai.flags.length > 0 && (
                      <div style={{ background: '#fef2f2', padding: '10px 12px', borderRadius: '8px', border: '1px solid #fecaca', marginBottom: '8px', fontSize: '0.78rem', color: '#991b1b' }}>
                        <div style={{ fontWeight: '700', marginBottom: '4px' }}>Cảnh báo chi tiết:</div>
                        {ai.flags.map((f: string, idx: number) => (
                          <div key={idx} style={{ lineHeight: 1.4 }}>- {f}</div>
                        ))}
                      </div>
                    )}

                    {ai?.summary && (
                      <div style={{ fontSize: '0.78rem', color: '#475569', fontStyle: 'italic' }}>
                        Nhận xét: "{ai.summary}"
                      </div>
                    )}
                  </div>

                  {/* Admin Decision Box */}
                  <div style={{ background: '#ffffff', padding: '14px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
                    <div style={{ fontSize: '0.82rem', fontWeight: '700', color: '#0f172a', marginBottom: '8px' }}>
                      Nội dung / Ghi chú gửi về người đăng bài
                    </div>
                    <textarea
                      rows={2}
                      value={noteInput}
                      onChange={(e) => setNoteInput(e.target.value)}
                      style={{ width: '100%', boxSizing: 'border-box', padding: '8px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.84rem', fontFamily: 'inherit', marginBottom: '10px' }}
                    />
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="admin-btn-approve"
                        disabled={actionLoading}
                        onClick={() => runAction(() => adminApi.approveRoom(postId), 'Đã duyệt và thông báo tới người đăng bài')}
                        style={{ padding: '8px 14px', borderRadius: '6px', fontSize: '0.8rem' }}
                      >
                        Duyệt bài
                      </button>
                      <button
                        type="button"
                        className="admin-btn-reject"
                        disabled={actionLoading}
                        onClick={() =>
                          runAction(
                            () => adminApi.rejectRoom(postId, noteInput.trim() || 'Bài đăng vi phạm quy định hệ thống.'),
                            'Đã từ chối và gửi lý do tới người đăng bài'
                          )
                        }
                        style={{ padding: '8px 14px', borderRadius: '6px', fontSize: '0.8rem' }}
                      >
                        Từ chối
                      </button>
                      <button
                        type="button"
                        className="admin-btn"
                        disabled={actionLoading}
                        onClick={() =>
                          runAction(
                            () => adminApi.requestPostRevision(postId, noteInput.trim() || 'Vui lòng bổ sung và chỉnh sửa thông tin bài đăng.'),
                            'Đã gửi yêu cầu chỉnh sửa tới người đăng bài'
                          )
                        }
                        style={{ padding: '8px 12px', borderRadius: '6px', fontSize: '0.8rem' }}
                      >
                        Yêu cầu chỉnh sửa
                      </button>
                      <button
                        type="button"
                        className="admin-btn"
                        disabled={actionLoading}
                        onClick={() =>
                          runAction(
                            () => adminApi.updatePostModerationStatus(postId, 'needs_review', noteInput.trim() || 'Bài đăng đang được kiểm tra bổ sung.'),
                            'Đã chuyển Cần xem xét và thông báo tới người đăng bài'
                          )
                        }
                        style={{ padding: '8px 12px', borderRadius: '6px', fontSize: '0.8rem' }}
                      >
                        Cần xem xét
                      </button>
                      <button
                        type="button"
                        className="admin-btn"
                        disabled={actionLoading}
                        onClick={() =>
                          runAction(
                            () => adminApi.updatePostModerationStatus(postId, 'hidden', noteInput.trim() || 'Quản trị viên tạm ẩn bài đăng.'),
                            'Đã ẩn bài đăng và thông báo tới người đăng bài'
                          )
                        }
                        style={{ padding: '8px 12px', borderRadius: '6px', fontSize: '0.8rem' }}
                      >
                        Ẩn bài
                      </button>
                      <button
                        type="button"
                        className="admin-btn"
                        disabled={actionLoading}
                        onClick={() => runAction(() => adminApi.recheckRoomAI(postId), 'Đã hoàn tất quét kiểm duyệt tự động lại bài đăng')}
                        style={{ padding: '8px 12px', borderRadius: '6px', fontSize: '0.8rem' }}
                      >
                        Quét kiểm duyệt lại
                      </button>
                    </div>
                  </div>

                  {/* Moderation History */}
                  <div>
                    <div style={{ fontSize: '0.8rem', fontWeight: '700', color: '#334155', marginBottom: '6px' }}>
                      Lịch sử kiểm duyệt ({history.length})
                    </div>
                    {history.length === 0 ? (
                      <div style={{ fontSize: '0.78rem', color: '#94a3b8' }}>Chưa có lịch sử kiểm duyệt ghi nhận.</div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '140px', overflowY: 'auto' }}>
                        {history.map((h: any) => (
                          <div key={h.id} style={{ background: '#f8fafc', padding: '8px 10px', borderRadius: '6px', border: '1px solid #e2e8f0', fontSize: '0.76rem' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', color: '#0f172a', fontWeight: '700' }}>
                              <span>{h.admin_name} • {getAuditActionMeta(h.action_type).label}</span>
                              <span style={{ color: '#94a3b8', fontWeight: '500' }}>{formatDateTimeVN(h.created_at)}</span>
                            </div>
                            {h.details && <div style={{ color: '#475569', marginTop: '2px' }}>{h.details}</div>}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
