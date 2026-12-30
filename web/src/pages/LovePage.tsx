import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import '../styles/lovePage.css'

// ============================================================================
// TÙY CHỈNH NHANH NỘI DUNG TẠI ĐÂY (tên người yêu, ngày quen nhau, lời nhắn)
// ============================================================================
const LOVE_CONFIG = {
  recipientName: 'Em yêu',
  senderName: 'Anh',
  // Điền ngày bắt đầu quen nhau dạng 'YYYY-MM-DD' (VD: '2024-05-20') để tự hiện đồng hồ đếm thời gian bên nhau; để '' nếu muốn ẩn
  startDate: '',
  heroTitle: 'Gửi đến người anh thương nhất',
  heroQuote:
    'Giữa hàng ngàn dòng code của dự án này, góc nhỏ đẹp nhất anh viết ra là để dành riêng cho em.',
  letterParagraphs: [
    'Em yêu à,',
    'Có những ngày bận rộn và áp lực đến mức anh chẳng kịp nói hết những điều trong lòng. Nên anh làm riêng một góc nhỏ bí mật ngay trên website của mình, để bất cứ khi nào em mở link này lên, em đều biết mình luôn có một vị trí đặc biệt nhất trong tim anh.',
    'Cảm ơn em vì đã luôn ở bên, kiên nhẫn lắng nghe, dịu dàng quan tâm và tiếp thêm động lực cho anh qua từng ngày. Chỉ cần nghĩ tới nụ cười của em thôi là mọi mệt mỏi trong anh đều nhẹ đi một nửa.',
    'Anh không hứa những điều quá xa vời, chỉ hứa sẽ luôn trân trọng em, thương em bằng tất cả sự chân thành và cố gắng mỗi ngày để trở thành chỗ dựa vững chắc cho em.',
  ],
  loveNotes: [
    'Nụ cười của em luôn làm mọi mệt mỏi trong ngày của anh tan biến.',
    'Cách em quan tâm anh âm thầm từ những điều nhỏ xíu nhất.',
    'Cảm giác bình yên kỳ lạ mỗi khi ở cạnh em, chẳng cần nói gì nhiều.',
    'Em luôn tin tưởng và cổ vũ anh vào những lúc anh áp lực nhất.',
    'Giọng nói của em là giai điệu anh muốn nghe nhất mỗi cuối ngày.',
    'Em vừa dịu dàng, vừa đáng yêu theo cách mà không ai giống được.',
    'Chỉ cần nghĩ tới em là anh lại có thêm động lực để cố gắng hơn nữa.',
    'Với anh, có em trong cuộc đời này đã là điều may mắn lớn nhất rồi.',
  ],
  hugReplies: [
    'Anh nhận được cái ôm rồi nè! Thương em nhiều lắm ❤️',
    'Trái tim anh vừa đập nhanh thêm một nhịp rồi đó!',
    'Ôm em thật chặt từ xa nhé, mong sớm gặp em!',
    'Em là cả thế giới nhỏ dịu dàng của anh đó!',
    'Cảm ơn em vì đã luôn là điều ngọt ngào nhất mỗi ngày!',
    'Ngàn trái tim này đều dành riêng cho mình em thôi!',
  ],
  dodgeTexts: [
    'Để em suy nghĩ...',
    'Ơ khoan, nghĩ kỹ lại đi mà 🥺',
    'Nút này hình như bị lỗi rồi đó!',
    'Đừng bấm nút này nữa em ơi 😆',
    'Thôi chọn đồng ý đi mà ❤️',
  ],
}

interface BurstHeart {
  id: number
  x: number
  y: number
  dx: number
  dy: number
  rot: number
  scale: number
  size: number
  dur: number
  color: string
  glyph: string
}

const HEART_COLORS = ['#fb7185', '#f43f5e', '#fda4af', '#fecdd3', '#f472b6', '#fde68a']
const HEART_GLYPHS = ['♥', '❤', '♡', '✦']

// ============================================================================
// SOFT WEB AUDIO MUSIC BOX (không phụ thuộc file MP3 bên ngoài)
// ============================================================================
function createMusicBoxEngine() {
  let ctx: AudioContext | null = null
  let timer: number | null = null
  let step = 0
  let active = false

  // Giai điệu hộp nhạc êm dịu (C major / A minor romantic arpeggio)
  const melody = [
    523.25, 659.25, 783.99, 1046.5, 987.77, 783.99, 659.25, 587.33,
    440.0, 523.25, 659.25, 880.0, 783.99, 659.25, 523.25, 659.25,
    349.23, 440.0, 523.25, 698.46, 659.25, 523.25, 440.0, 392.0,
    392.0, 493.88, 587.33, 783.99, 659.25, 587.33, 523.25, 0,
  ]

  const ensureContext = () => {
    if (!ctx) {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext
      if (!AudioCtx) return null
      ctx = new AudioCtx()
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {})
    }
    return ctx
  }

  const playNote = (freq: number, volume = 0.055, duration = 1.15) => {
    if (!freq) return
    const audio = ensureContext()
    if (!audio) return
    const now = audio.currentTime

    const osc = audio.createOscillator()
    const overtone = audio.createOscillator()
    const gain = audio.createGain()

    osc.type = 'sine'
    osc.frequency.setValueAtTime(freq, now)
    overtone.type = 'triangle'
    overtone.frequency.setValueAtTime(freq * 2, now)

    const overGain = audio.createGain()
    overGain.gain.setValueAtTime(0.14, now)

    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.025)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration)

    osc.connect(gain)
    overtone.connect(overGain)
    overGain.connect(gain)
    gain.connect(audio.destination)

    osc.start(now)
    overtone.start(now)
    osc.stop(now + duration + 0.05)
    overtone.stop(now + duration + 0.05)
  }

  return {
    start() {
      if (active) return
      active = true
      ensureContext()
      playNote(melody[step % melody.length])
      step += 1
      timer = window.setInterval(() => {
        if (!active) return
        playNote(melody[step % melody.length])
        step += 1
      }, 460)
    },
    stop() {
      active = false
      if (timer !== null) {
        window.clearInterval(timer)
        timer = null
      }
    },
    chime() {
      if (!active) return
      const notes = [659.25, 783.99, 1046.5, 1174.66]
      playNote(notes[Math.floor(Math.random() * notes.length)], 0.05, 0.7)
    },
    destroy() {
      this.stop()
      if (ctx) {
        ctx.close().catch(() => {})
        ctx = null
      }
    },
  }
}

// ============================================================================
// AMBIENT FLOATING STARS & HEARTS CANVAS
// ============================================================================
function AmbientCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let rafId = 0
    let w = window.innerWidth
    let h = window.innerHeight
    const dpr = Math.min(window.devicePixelRatio || 1, 2)

    const resize = () => {
      w = window.innerWidth
      h = window.innerHeight
      canvas.width = Math.floor(w * dpr)
      canvas.height = Math.floor(h * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    resize()
    window.addEventListener('resize', resize)

    const stars = Array.from({ length: 54 }, () => ({
      x: Math.random() * w,
      y: Math.random() * h,
      r: 0.7 + Math.random() * 1.7,
      phase: Math.random() * Math.PI * 2,
      speed: 0.012 + Math.random() * 0.02,
    }))

    const floaters = Array.from({ length: 24 }, () => ({
      x: Math.random() * w,
      y: Math.random() * h,
      size: 7 + Math.random() * 11,
      vy: 0.25 + Math.random() * 0.55,
      swayPhase: Math.random() * Math.PI * 2,
      swayAmp: 0.35 + Math.random() * 0.75,
      alpha: 0.12 + Math.random() * 0.24,
      color: HEART_COLORS[Math.floor(Math.random() * HEART_COLORS.length)],
    }))

    const drawMiniHeart = (x: number, y: number, size: number, color: string, alpha: number) => {
      ctx.save()
      ctx.translate(x, y)
      ctx.globalAlpha = alpha
      ctx.fillStyle = color
      ctx.beginPath()
      const s = size * 0.5
      ctx.moveTo(0, s * 0.35)
      ctx.bezierCurveTo(-s, -s * 0.45, -s * 1.2, s * 0.85, 0, s * 1.55)
      ctx.bezierCurveTo(s * 1.2, s * 0.85, s, -s * 0.45, 0, s * 0.35)
      ctx.fill()
      ctx.restore()
    }

    const render = () => {
      ctx.clearRect(0, 0, w, h)

      // Twinkling warm starlight
      for (const s of stars) {
        s.phase += s.speed
        const alpha = 0.2 + 0.55 * (0.5 + 0.5 * Math.sin(s.phase))
        ctx.beginPath()
        ctx.fillStyle = `rgba(255, 228, 230, ${alpha.toFixed(3)})`
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2)
        ctx.fill()
      }

      // Gently rising translucent hearts
      for (const f of floaters) {
        f.y -= f.vy
        f.swayPhase += 0.018
        f.x += Math.sin(f.swayPhase) * f.swayAmp
        if (f.y < -30) {
          f.y = h + 24
          f.x = Math.random() * w
        }
        drawMiniHeart(f.x, f.y, f.size, f.color, f.alpha)
      }

      rafId = window.requestAnimationFrame(render)
    }
    rafId = window.requestAnimationFrame(render)

    return () => {
      window.cancelAnimationFrame(rafId)
      window.removeEventListener('resize', resize)
    }
  }, [])

  return <canvas ref={canvasRef} className="lv-ambient-canvas" aria-hidden="true" />
}

// ============================================================================
// LIVING BEATING PARTICLE HEART CANVAS
// ============================================================================
function LivingHeartCanvas({ pulseTrigger }: { pulseTrigger: number }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const scatterRef = useRef(0)

  useEffect(() => {
    if (pulseTrigger > 0) {
      scatterRef.current = 1
    }
  }, [pulseTrigger])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let rafId = 0
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const sizeW = 320
    const sizeH = 290
    canvas.width = Math.floor(sizeW * dpr)
    canvas.height = Math.floor(sizeH * dpr)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

    const cx = sizeW / 2
    const cy = sizeH / 2 + 8

    // Generate luminous particles distributed along & inside parametric heart curve
    const particles = Array.from({ length: 240 }, (_, idx) => {
      const t = (idx / 240) * Math.PI * 2 + (Math.random() - 0.5) * 0.08
      const rawX = 16 * Math.pow(Math.sin(t), 3)
      const rawY = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))
      // Concentric layers: mostly rim + soft glowing inner halo
      const layer = idx % 5 === 0 ? 0.62 + Math.random() * 0.34 : 0.92 + Math.random() * 0.14
      const scale = 6.9 * layer
      return {
        bx: rawX * scale,
        by: rawY * scale,
        ox: (Math.random() - 0.5) * 10,
        oy: (Math.random() - 0.5) * 10,
        r: idx % 9 === 0 ? 2.6 : 1.3 + Math.random() * 1.5,
        phase: Math.random() * Math.PI * 2,
        speed: 0.03 + Math.random() * 0.03,
        color:
          idx % 12 === 0
            ? '#fde68a'
            : idx % 3 === 0
              ? '#fb7185'
              : idx % 2 === 0
                ? '#f43f5e'
                : '#fecdd3',
      }
    })

    let time = 0
    const render = () => {
      time += 0.032
      scatterRef.current *= 0.91
      ctx.clearRect(0, 0, sizeW, sizeH)

      // Natural double-peak heartbeat curve (lub-dub)
      const cycle = time % (Math.PI * 2)
      const beat1 = Math.exp(-Math.pow((cycle - 0.8) * 3.8, 2))
      const beat2 = 0.6 * Math.exp(-Math.pow((cycle - 1.55) * 4.4, 2))
      const beatScale = 1 + 0.075 * (beat1 + beat2) + scatterRef.current * 0.16

      // Soft core ambient glow behind the heart
      const glow = ctx.createRadialGradient(cx, cy - 8, 12, cx, cy - 8, 128)
      glow.addColorStop(0, `rgba(244, 63, 94, ${(0.3 + 0.12 * beat1).toFixed(3)})`)
      glow.addColorStop(0.55, 'rgba(236, 72, 153, 0.10)')
      glow.addColorStop(1, 'rgba(244, 63, 94, 0)')
      ctx.fillStyle = glow
      ctx.beginPath()
      ctx.arc(cx, cy - 8, 128, 0, Math.PI * 2)
      ctx.fill()

      for (const p of particles) {
        p.phase += p.speed
        const wobbleX = Math.sin(p.phase) * 2.1
        const wobbleY = Math.cos(p.phase * 1.1) * 2.1
        const burst = 1 + scatterRef.current * 0.28
        const x = cx + (p.bx * beatScale + p.ox * burst) + wobbleX
        const y = cy + (p.by * beatScale + p.oy * burst) + wobbleY
        const alpha = 0.52 + 0.48 * (0.5 + 0.5 * Math.sin(p.phase * 1.5))

        ctx.beginPath()
        ctx.fillStyle = p.color
        ctx.globalAlpha = alpha
        ctx.shadowColor = p.color
        ctx.shadowBlur = 10
        ctx.arc(x, y, p.r * (1 + beat1 * 0.18), 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.globalAlpha = 1
      ctx.shadowBlur = 0

      rafId = window.requestAnimationFrame(render)
    }

    rafId = window.requestAnimationFrame(render)
    return () => window.cancelAnimationFrame(rafId)
  }, [])

  return <canvas ref={canvasRef} className="lv-heart-canvas" />
}

// ============================================================================
// MAIN ROMANTIC PAGE COMPONENT
// ============================================================================
export default function LovePage() {
  const [opened, setOpened] = useState(false)
  const [openingAnim, setOpeningAnim] = useState(false)
  const [musicOn, setMusicOn] = useState(false)
  const [heartPulse, setHeartPulse] = useState(0)
  const [bursts, setBursts] = useState<BurstHeart[]>([])

  // Typewriter letter state
  const fullLetterText = useMemo(() => LOVE_CONFIG.letterParagraphs.join('\n\n'), [])
  const [typedLen, setTypedLen] = useState(0)
  const [letterComplete, setLetterComplete] = useState(false)

  // Love jar state
  const [noteIdx, setNoteIdx] = useState(0)
  const [seenNotes, setSeenNotes] = useState<number[]>([0])
  const [showAllNotes, setShowAllNotes] = useState(false)

  // Hug & Heart Shower state
  const [hugCount, setHugCount] = useState(0)
  const [hugReply, setHugReply] = useState('')

  // Playful promise state
  const [promiseAccepted, setPromiseAccepted] = useState(false)
  const [dodgeStep, setDodgeStep] = useState(0)
  const [dodgeOffset, setDodgeOffset] = useState({ x: 0, y: 0 })

  // Optional live together timer
  const [nowMs, setNowMs] = useState(() => Date.now())

  const musicRef = useRef<ReturnType<typeof createMusicBoxEngine> | null>(null)
  const burstIdRef = useRef(1)

  useEffect(() => {
    musicRef.current = createMusicBoxEngine()
    return () => {
      musicRef.current?.destroy()
      musicRef.current = null
    }
  }, [])

  // Set romantic title & hide page from search engines (noindex, nofollow)
  useEffect(() => {
    const prevTitle = document.title
    document.title = `Gửi ${LOVE_CONFIG.recipientName} ❤️`

    let meta = document.querySelector('meta[name="robots"]') as HTMLMetaElement | null
    const created = !meta
    const prevContent = meta?.getAttribute('content') || ''
    if (!meta) {
      meta = document.createElement('meta')
      meta.name = 'robots'
      document.head.appendChild(meta)
    }
    meta.content = 'noindex, nofollow'

    return () => {
      document.title = prevTitle
      if (created && meta) {
        meta.remove()
      } else if (meta) {
        meta.content = prevContent
      }
    }
  }, [])

  // Live timer if startDate is configured
  useEffect(() => {
    if (!LOVE_CONFIG.startDate) return
    const t = window.setInterval(() => setNowMs(Date.now()), 1000)
    return () => window.clearInterval(t)
  }, [])

  // Typewriter effect once envelope opens
  useEffect(() => {
    if (!opened || letterComplete) return
    if (typedLen >= fullLetterText.length) {
      setLetterComplete(true)
      return
    }
    const timer = window.setTimeout(() => {
      setTypedLen((prev) => Math.min(fullLetterText.length, prev + 2))
    }, 26)
    return () => window.clearTimeout(timer)
  }, [opened, typedLen, letterComplete, fullLetterText.length])

  const spawnHearts = useCallback((x: number, y: number, count = 7) => {
    const created: BurstHeart[] = Array.from({ length: count }, () => {
      const id = burstIdRef.current++
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.9
      const dist = 55 + Math.random() * 115
      return {
        id,
        x,
        y,
        dx: Math.cos(angle) * dist,
        dy: Math.sin(angle) * dist - 28,
        rot: (Math.random() - 0.5) * 44,
        scale: 0.8 + Math.random() * 0.75,
        size: 14 + Math.round(Math.random() * 13),
        dur: 900 + Math.round(Math.random() * 550),
        color: HEART_COLORS[Math.floor(Math.random() * HEART_COLORS.length)],
        glyph: HEART_GLYPHS[Math.floor(Math.random() * HEART_GLYPHS.length)],
      }
    })

    setBursts((prev) => [...prev.slice(-45), ...created])
    window.setTimeout(() => {
      const ids = new Set(created.map((c) => c.id))
      setBursts((prev) => prev.filter((item) => !ids.has(item.id)))
    }, 1550)
  }, [])

  const launchCelebration = useCallback(() => {
    const w = window.innerWidth
    const h = window.innerHeight
    for (let i = 0; i < 4; i++) {
      window.setTimeout(() => {
        spawnHearts(w * (0.2 + Math.random() * 0.6), h * (0.3 + Math.random() * 0.35), 11)
      }, i * 160)
    }
  }, [spawnHearts])

  const handleToggleMusic = () => {
    if (!musicRef.current) return
    if (musicOn) {
      musicRef.current.stop()
      setMusicOn(false)
    } else {
      musicRef.current.start()
      setMusicOn(true)
    }
  }

  const handleOpenEnvelope = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (openingAnim) return
    const rect = e.currentTarget.getBoundingClientRect()
    spawnHearts(rect.left + rect.width / 2, rect.top + rect.height / 2, 16)
    setOpeningAnim(true)
    // Tự bật tiếng hộp nhạc dịu nhẹ ngay sau thao tác chạm của người dùng
    if (musicRef.current && !musicOn) {
      musicRef.current.start()
      setMusicOn(true)
    }
    window.setTimeout(() => {
      setOpened(true)
      launchCelebration()
    }, 680)
  }

  const handleRootTap = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement
    if (target.closest('button')) return
    spawnHearts(e.clientX, e.clientY, 5)
  }

  const handleHeartTap = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation()
    setHeartPulse((p) => p + 1)
    spawnHearts(e.clientX, e.clientY, 12)
    musicRef.current?.chime()
  }

  const handleNextNote = (e: React.MouseEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    spawnHearts(rect.left + rect.width / 2, rect.top, 8)
    musicRef.current?.chime()
    const next = (noteIdx + 1) % LOVE_CONFIG.loveNotes.length
    setNoteIdx(next)
    setSeenNotes((prev) => (prev.includes(next) ? prev : [...prev, next]))
  }

  const handleSendHug = (e: React.MouseEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    spawnHearts(rect.left + rect.width / 2, rect.top, 14)
    musicRef.current?.chime()
    setHeartPulse((p) => p + 1)
    setHugCount((c) => {
      const next = c + 1
      setHugReply(LOVE_CONFIG.hugReplies[(next - 1) % LOVE_CONFIG.hugReplies.length])
      return next
    })
  }

  const handleDodge = () => {
    setDodgeStep((s) => s + 1)
    setDodgeOffset({
      x: Math.round((Math.random() - 0.5) * 120),
      y: Math.round((Math.random() - 0.5) * 44),
    })
  }

  const handleAcceptPromise = (e: React.MouseEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    spawnHearts(rect.left + rect.width / 2, rect.top, 18)
    setPromiseAccepted(true)
    launchCelebration()
    musicRef.current?.chime()
  }

  const togetherTime = useMemo(() => {
    if (!LOVE_CONFIG.startDate) return null
    const start = new Date(`${LOVE_CONFIG.startDate}T00:00:00`).getTime()
    if (Number.isNaN(start) || nowMs < start) return null
    const diffSec = Math.floor((nowMs - start) / 1000)
    const days = Math.floor(diffSec / 86400)
    const hours = Math.floor((diffSec % 86400) / 3600)
    const mins = Math.floor((diffSec % 3600) / 60)
    const secs = diffSec % 60
    return { days, hours, mins, secs }
  }, [nowMs])

  const visibleLetterParagraphs = useMemo(() => {
    const slice = letterComplete ? fullLetterText : fullLetterText.slice(0, typedLen)
    return slice.split('\n\n')
  }, [fullLetterText, letterComplete, typedLen])

  return (
    <div className="lv-root" onClick={handleRootTap}>
      <AmbientCanvas />

      {/* Tap-anywhere heart burst layer */}
      <div className="lv-burst-layer" aria-hidden="true">
        {bursts.map((b) => (
          <span
            key={b.id}
            className="lv-burst-heart"
            style={
              {
                left: `${b.x}px`,
                top: `${b.y}px`,
                fontSize: `${b.size}px`,
                color: b.color,
                '--dx': `${b.dx}px`,
                '--dy': `${b.dy}px`,
                '--rot': `${b.rot}deg`,
                '--sc': b.scale,
                '--dur': `${b.dur}ms`,
              } as React.CSSProperties
            }
          >
            {b.glyph}
          </span>
        ))}
      </div>

      {/* Music Box Toggle */}
      <div className="lv-topbar">
        <button
          type="button"
          className={`lv-audio-btn ${musicOn ? 'playing' : ''}`}
          onClick={handleToggleMusic}
        >
          <span className="lv-audio-waves" aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
          <span>{musicOn ? 'Tắt nhạc' : 'Bật nhạc'}</span>
        </button>
      </div>

      {!opened ? (
        /* ================= SCENE 1: WAX-SEALED ENVELOPE ================= */
        <section className="lv-gate">
          <div className="lv-gate-pill">✦ Góc nhỏ bí mật dành riêng cho {LOVE_CONFIG.recipientName} ✦</div>
          <h1 className="lv-gate-title">Bạn có một phong thư nhỏ</h1>
          <p className="lv-gate-sub">
            Anh giấu một chút dịu dàng và rất nhiều thương nhớ ở trong này. Chạm vào dấu tim để mở ra nhé!
          </p>

          <button
            type="button"
            className={`lv-envelope-btn ${openingAnim ? 'opening' : ''}`}
            onClick={handleOpenEnvelope}
            aria-label="Mở phong thư tình cảm"
          >
            <span className="lv-envelope-glow" />
            <div className="lv-envelope-body">
              <div className="lv-envelope-paper">
                <span className="lv-envelope-paper-line">Gửi {LOVE_CONFIG.recipientName} ❤️</span>
                <span className="lv-envelope-paper-sub">Từ {LOVE_CONFIG.senderName} với thật nhiều thương nhớ</span>
              </div>
              <div className="lv-envelope-pocket" />
              <div className="lv-envelope-flap" />
              <div className="lv-wax-seal">
                <svg width="26" height="26" viewBox="0 0 24 24" fill="#fff1f2" aria-hidden="true">
                  <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
                </svg>
              </div>
            </div>
          </button>

          <div className="lv-gate-hint">Chạm vào phong thư để mở ❤️</div>
        </section>
      ) : (
        /* ================= SCENE 2+: MAIN ROMANTIC EXPERIENCE ================= */
        <main className="lv-main">
          {/* Hero with living beating particle heart */}
          <section className="lv-hero">
            <span className="lv-badge">♥ Dành riêng cho {LOVE_CONFIG.recipientName} ♥</span>

            <div
              className="lv-heart-stage"
              onClick={handleHeartTap}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  setHeartPulse((p) => p + 1)
                }
              }}
              aria-label="Chạm vào trái tim để tạo hiệu ứng lấp lánh"
            >
              <LivingHeartCanvas pulseTrigger={heartPulse} />
              <div className="lv-heart-center-tag">
                <div className="lv-heart-center-name">{LOVE_CONFIG.recipientName}</div>
                <div className="lv-heart-center-sub">always in my heart</div>
              </div>
            </div>

            <h1 className="lv-hero-title">{LOVE_CONFIG.heroTitle}</h1>
            <p className="lv-hero-quote">{LOVE_CONFIG.heroQuote}</p>
            <div className="lv-tap-tip">Chạm vào trái tim hoặc bất cứ đâu trên màn hình nhé ✨</div>
          </section>

          {/* Optional live together timer */}
          {togetherTime && (
            <section className="lv-card">
              <div className="lv-card-head">
                <h2 className="lv-card-title">⏳ Thời gian mình bên nhau</h2>
                <span className="lv-card-tag">Từ {LOVE_CONFIG.startDate}</span>
              </div>
              <div className="lv-counter-grid">
                <div className="lv-counter-box">
                  <div className="lv-counter-num">{togetherTime.days}</div>
                  <div className="lv-counter-label">Ngày</div>
                </div>
                <div className="lv-counter-box">
                  <div className="lv-counter-num">{String(togetherTime.hours).padStart(2, '0')}</div>
                  <div className="lv-counter-label">Giờ</div>
                </div>
                <div className="lv-counter-box">
                  <div className="lv-counter-num">{String(togetherTime.mins).padStart(2, '0')}</div>
                  <div className="lv-counter-label">Phút</div>
                </div>
                <div className="lv-counter-box">
                  <div className="lv-counter-num">{String(togetherTime.secs).padStart(2, '0')}</div>
                  <div className="lv-counter-label">Giây</div>
                </div>
              </div>
            </section>
          )}

          {/* Typewriter Love Letter */}
          <section className="lv-card">
            <div className="lv-card-head">
              <h2 className="lv-card-title">💌 Đôi lời từ trái tim</h2>
              {!letterComplete ? (
                <button
                  type="button"
                  className="lv-ghost-btn"
                  onClick={() => {
                    setTypedLen(fullLetterText.length)
                    setLetterComplete(true)
                  }}
                >
                  Hiện toàn bộ
                </button>
              ) : (
                <span className="lv-card-tag">Viết bằng cả tấm lòng</span>
              )}
            </div>

            <div className="lv-letter-body">
              {visibleLetterParagraphs.map((para, idx) => (
                <p key={idx} className="lv-letter-para">
                  {para}
                  {!letterComplete && idx === visibleLetterParagraphs.length - 1 && (
                    <span className="lv-cursor" aria-hidden="true" />
                  )}
                </p>
              ))}
            </div>

            {letterComplete && (
              <div className="lv-letter-sign">
                <span className="lv-sign-text">Mãi thương em — {LOVE_CONFIG.senderName} ♥</span>
                <button
                  type="button"
                  className="lv-ghost-btn"
                  onClick={() => {
                    setTypedLen(0)
                    setLetterComplete(false)
                  }}
                >
                  Đọc lại từ đầu
                </button>
              </div>
            )}
          </section>

          {/* Interactive Love Jar */}
          <section className="lv-card">
            <div className="lv-card-head">
              <h2 className="lv-card-title">✨ Những điều anh thương ở em</h2>
              <span className="lv-card-tag">
                {seenNotes.length} / {LOVE_CONFIG.loveNotes.length} điều
              </span>
            </div>

            <div key={noteIdx} className="lv-jar-note">
              <span className="lv-jar-index">Điều thương #{noteIdx + 1}</span>
              <p className="lv-jar-text">“{LOVE_CONFIG.loveNotes[noteIdx]}”</p>
            </div>

            <div className="lv-jar-actions">
              <button type="button" className="lv-primary-btn" onClick={handleNextNote}>
                <span>Rút thêm 1 điều thương</span>
                <span>♥</span>
              </button>
              <button
                type="button"
                className="lv-ghost-btn"
                onClick={() => setShowAllNotes((v) => !v)}
              >
                {showAllNotes ? 'Thu gọn' : 'Xem tất cả'}
              </button>
            </div>

            {showAllNotes && (
              <div className="lv-jar-all">
                {LOVE_CONFIG.loveNotes.map((note, idx) => (
                  <div key={idx} className="lv-jar-mini">
                    <strong style={{ color: '#fda4af' }}>#{idx + 1}.</strong> {note}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Send Hug / Heart Shower */}
          <section className="lv-card">
            <div className="lv-hug-box">
              <h2 className="lv-card-title">🤗 Trạm gửi thương nhớ</h2>
              <p className="lv-hero-quote" style={{ fontSize: '0.88rem' }}>
                Khi nào em nhớ anh hay thấy hơi mệt một chút, cứ bấm nút dưới đây để thả tim và nhận một cái ôm thật chặt nhé!
              </p>

              <button type="button" className="lv-primary-btn" onClick={handleSendHug}>
                <span>Gửi anh một cái ôm ❤️</span>
              </button>

              {hugReply && (
                <div key={hugCount} className="lv-hug-reply">
                  {hugReply}
                </div>
              )}

              <div className="lv-hug-count">
                Em đã gửi <strong>{hugCount}</strong> cái ôm & trái tim thương nhớ
              </div>
            </div>
          </section>

          {/* Sweet Promise Question */}
          <section className="lv-card">
            <div className="lv-promise-box">
              {!promiseAccepted ? (
                <>
                  <p className="lv-promise-q">
                    Em có đồng ý tiếp tục nắm tay và đi cùng anh thật lâu nữa không? 🌹
                  </p>
                  <div className="lv-promise-btns">
                    <button type="button" className="lv-primary-btn" onClick={handleAcceptPromise}>
                      Đồng ý luôn ❤️
                    </button>
                    <button
                      type="button"
                      className="lv-dodge-btn"
                      onClick={handleDodge}
                      style={{
                        transform: `translate(${dodgeOffset.x}px, ${dodgeOffset.y}px) scale(${Math.max(0.74, 1 - dodgeStep * 0.05)})`,
                      }}
                    >
                      {LOVE_CONFIG.dodgeTexts[Math.min(dodgeStep, LOVE_CONFIG.dodgeTexts.length - 1)]}
                    </button>
                  </div>
                </>
              ) : (
                <div className="lv-promise-accepted">
                  <h4>Chốt đơn trọn đời rồi nhé! 💖</h4>
                  <p>
                    Cảm ơn em vì đã chọn ở bên anh. Dù ngày nắng hay ngày mưa, anh vẫn luôn ở đây — thương em thật nhiều và trân trọng em từng ngày.
                  </p>
                </div>
              )}
            </div>
          </section>

          <footer className="lv-footer">
            Được viết riêng bằng cả trái tim ♥ · Chỉ có hai ta biết đường link này
          </footer>
        </main>
      )}
    </div>
  )
}
