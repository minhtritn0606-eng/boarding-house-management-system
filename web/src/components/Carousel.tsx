import { useEffect, useState } from 'react'

type Props = { images?: string[] }

export default function Carousel({ images = [] }: Props) {
  const [idx, setIdx] = useState(0)
  const [lightboxOpen, setLightboxOpen] = useState(false)

  useEffect(() => {
    setIdx(0)
    setLightboxOpen(false)
  }, [images])

  useEffect(() => {
    if (!lightboxOpen || images.length === 0) return

    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLightboxOpen(false)
      } else if (e.key === 'ArrowLeft' && images.length > 1) {
        setIdx((i) => (i - 1 + images.length) % images.length)
      } else if (e.key === 'ArrowRight' && images.length > 1) {
        setIdx((i) => (i + 1) % images.length)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [lightboxOpen, images.length])

  if (!images || images.length === 0) return null
  const safeIdx = idx < images.length ? idx : 0

  const prev = (e: React.MouseEvent) => {
    e.stopPropagation()
    setIdx((i) => (i - 1 + images.length) % images.length)
  }
  const next = (e: React.MouseEvent) => {
    e.stopPropagation()
    setIdx((i) => (i + 1) % images.length)
  }

  return (
    <div className="carousel-wrapper">
      <div className="carousel-container">
        <img
          src={images[safeIdx]}
          alt={`Hình ảnh phòng ${safeIdx + 1}`}
          className="carousel-main-image"
          onClick={() => setLightboxOpen(true)}
          title="Nhấn để phóng to ảnh"
          style={{ cursor: 'zoom-in' }}
        />
        {images.length > 1 && (
          <>
            <button
              type="button"
              className="carousel-nav-btn prev"
              onClick={prev}
              aria-label="Ảnh trước"
            >
              ‹
            </button>
            <button
              type="button"
              className="carousel-nav-btn next"
              onClick={next}
              aria-label="Ảnh kế tiếp"
            >
              ›
            </button>
            <div className="carousel-counter">
              {safeIdx + 1} / {images.length}
            </div>
          </>
        )}
      </div>

      {images.length > 1 && (
        <div className="carousel-thumbnails">
          {images.map((img, i) => (
            <button
              key={i}
              type="button"
              className={`carousel-thumb-btn ${i === safeIdx ? 'active' : ''}`}
              onClick={() => setIdx(i)}
            >
              <img src={img} alt={`Thumbnail ${i + 1}`} />
            </button>
          ))}
        </div>
      )}

      {lightboxOpen && (
        <div
          className="carousel-lightbox-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Xem ảnh phóng to"
          onClick={() => setLightboxOpen(false)}
        >
          <div className="carousel-lightbox-topbar" onClick={(e) => e.stopPropagation()}>
            <span className="carousel-lightbox-count">
              {safeIdx + 1} / {images.length}
            </span>
            <button
              type="button"
              className="carousel-lightbox-close"
              onClick={() => setLightboxOpen(false)}
              aria-label="Đóng xem ảnh phóng to"
            >
              Đóng
            </button>
          </div>

          <div className="carousel-lightbox-stage" onClick={(e) => e.stopPropagation()}>
            {images.length > 1 && (
              <button
                type="button"
                className="carousel-lightbox-nav prev"
                onClick={prev}
                aria-label="Ảnh trước"
              >
                ‹
              </button>
            )}

            <img
              src={images[safeIdx]}
              alt={`Ảnh phóng to ${safeIdx + 1}`}
              className="carousel-lightbox-img"
            />

            {images.length > 1 && (
              <button
                type="button"
                className="carousel-lightbox-nav next"
                onClick={next}
                aria-label="Ảnh kế tiếp"
              >
                ›
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
