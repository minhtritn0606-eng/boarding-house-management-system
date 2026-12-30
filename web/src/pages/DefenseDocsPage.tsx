import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import flowsMarkdown from '../data/defenseDocs/HUONG_DAN_LUONG_CHUC_NANG_BAO_VE.md?raw'
import aiModelsMarkdown from '../data/defenseDocs/MO_TA_CHI_TIET_CAC_MODEL_AI_BAO_VE.md?raw'
import aiFilesMarkdown from '../data/defenseDocs/GIAI_THICH_FILE_TRAIN_VA_XU_LY_AI.md?raw'
import {
  ALL_FLOW_DIAGRAMS,
  FlowDiagramCard,
  getEmbeddedDiagramForMermaid,
  type FlowDiagramSpec,
} from '../components/DefenseFlowDiagrams'
import '../styles/defenseDocs.css'

type DocId = 'so-do' | 'luong' | 'ai-models' | 'ai-files'

interface DocDefinition {
  id: DocId
  shortTitle: string
  fullTitle: string
  aliases: string[]
  content?: string
}

const DOCS: DocDefinition[] = [
  {
    id: 'so-do',
    shortTitle: 'Sơ đồ luồng (10)',
    fullTitle: '10 Sơ đồ trực quan các luồng hoạt động hệ thống',
    aliases: ['so-do', 'sodo', 'diagrams', 'diagram'],
  },
  {
    id: 'luong',
    shortTitle: 'Luồng chức năng',
    fullTitle: 'Hướng dẫn luồng chức năng dự án',
    aliases: ['luong', 'flows', 'flow', 'chuc-nang'],
    content: flowsMarkdown,
  },
  {
    id: 'ai-models',
    shortTitle: 'Chi tiết Model AI',
    fullTitle: 'Mô tả chi tiết các Model AI & 15 câu phản biện',
    aliases: ['ai-models', 'ai', 'models', 'model'],
    content: aiModelsMarkdown,
  },
  {
    id: 'ai-files',
    shortTitle: 'File Train & Xử lý',
    fullTitle: 'Giải thích file Train, Dataset & Xử lý AI',
    aliases: ['ai-files', 'train', 'files', 'xu-ly'],
    content: aiFilesMarkdown,
  },
]

interface TocItem {
  id: string
  level: 2 | 3
  text: string
}

type BlockNode =
  | { type: 'heading'; level: 1 | 2 | 3 | 4; id: string; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'hr' }
  | { type: 'code'; lang: string; code: string }
  | { type: 'math'; expr: string }
  | { type: 'quote'; lines: string[] }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'table'; headers: string[]; rows: string[][] }

function slugifyHeading(raw: string, used: Map<string, number>): string {
  const base =
    raw
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'muc'
  const count = used.get(base) || 0
  used.set(base, count + 1)
  return count === 0 ? base : `${base}-${count + 1}`
}

function stripInlineMarkdown(raw: string): string {
  return raw
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .trim()
}

function formatMathUnicode(raw: string): string {
  let out = raw.trim()
  out = out.replace(/\\text\{([^}]*)\}/g, '$1')
  out = out.replace(/\\vec\{([^}]*)\}/g, '$1')
  out = out.replace(/\\bar\{([^}]*)\}/g, '$1̄')
  out = out.replace(/\\frac\{([^}]*)\}\{([^}]*)\}/g, '($1) / ($2)')
  out = out.replace(/\\big\(/g, '(').replace(/\\big\)/g, ')')
  out = out.replace(/\\left\(/g, '(').replace(/\\right\)/g, ')')
  out = out.replace(/\\\|/g, '‖')
  out = out.replace(/\\times/g, '×')
  out = out.replace(/\\cdot/g, '·')
  out = out.replace(/\\le\b/g, '≤')
  out = out.replace(/\\ge\b/g, '≥')
  out = out.replace(/\\cap\b/g, '∩')
  out = out.replace(/\\in\b/g, '∈')
  out = out.replace(/\\Delta\b/g, 'Δ')
  out = out.replace(/\\ln\b/g, 'ln')
  out = out.replace(/\\min\b/g, 'min')
  out = out.replace(/\\;/g, ' ')
  out = out.replace(/\{,\}/g, ',')
  out = out.replace(/_\{([^}]*)\}/g, '_$1')
  out = out.replace(/\^\{([^}]*)\}/g, '^$1')
  return out.replace(/\s+/g, ' ').trim()
}

function parseTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '')
  return trimmed.split('|').map((c) => c.trim())
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim()
  if (!trimmed.includes('|')) return false
  const cells = parseTableRow(trimmed)
  return cells.length > 0 && cells.every((c) => /^:?-{3,}:?$/.test(c))
}

function parseMarkdownBlocks(markdown: string): { blocks: BlockNode[]; toc: TocItem[] } {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  const blocks: BlockNode[] = []
  const toc: TocItem[] = []
  const usedIds = new Map<string, number>()

  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    const trimmed = line.trim()

    if (!trimmed) {
      i += 1
      continue
    }

    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim().toLowerCase()
      const codeLines: string[] = []
      i += 1
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i])
        i += 1
      }
      if (i < lines.length) i += 1
      blocks.push({ type: 'code', lang, code: codeLines.join('\n') })
      continue
    }

    if (trimmed.startsWith('$$')) {
      let expr = trimmed.slice(2)
      if (expr.endsWith('$$') && expr.length >= 2) {
        expr = expr.slice(0, -2)
        i += 1
      } else {
        const parts = [expr]
        i += 1
        while (i < lines.length && !lines[i].trim().endsWith('$$')) {
          parts.push(lines[i])
          i += 1
        }
        if (i < lines.length) {
          parts.push(lines[i].trim().slice(0, -2))
          i += 1
        }
        expr = parts.join(' ')
      }
      blocks.push({ type: 'math', expr })
      continue
    }

    if (/^[-*_]{3,}$/.test(trimmed)) {
      blocks.push({ type: 'hr' })
      i += 1
      continue
    }

    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/)
    if (headingMatch) {
      const level = headingMatch[1].length as 1 | 2 | 3 | 4
      const text = headingMatch[2].trim()
      const id = slugifyHeading(stripInlineMarkdown(text), usedIds)
      blocks.push({ type: 'heading', level, id, text })
      if (level === 2 || level === 3) {
        toc.push({ id, level, text: stripInlineMarkdown(text) })
      }
      i += 1
      continue
    }

    if (trimmed.startsWith('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = parseTableRow(trimmed)
      i += 2
      const rows: string[][] = []
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        rows.push(parseTableRow(lines[i]))
        i += 1
      }
      blocks.push({ type: 'table', headers, rows })
      continue
    }

    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = []
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''))
        i += 1
      }
      blocks.push({ type: 'quote', lines: quoteLines })
      continue
    }

    const ulMatch = line.match(/^\s*[-*]\s+(.+)$/)
    const olMatch = line.match(/^\s*\d+\.\s+(.+)$/)
    if (ulMatch || olMatch) {
      const ordered = Boolean(olMatch)
      const items: string[] = []
      while (i < lines.length) {
        const cur = lines[i]
        const m = ordered ? cur.match(/^\s*\d+\.\s+(.+)$/) : cur.match(/^\s*[-*]\s+(.+)$/)
        if (m) {
          items.push(m[1].trim())
          i += 1
          continue
        }
        if (/^\s{2,}\S/.test(cur) && items.length > 0) {
          items[items.length - 1] += `\n${cur.trim()}`
          i += 1
          continue
        }
        break
      }
      blocks.push({ type: 'list', ordered, items })
      continue
    }

    const paraLines: string[] = []
    while (i < lines.length) {
      const curRaw = lines[i]
      const curTrim = curRaw.trim()
      if (
        !curTrim ||
        curTrim.startsWith('#') ||
        curTrim.startsWith('```') ||
        curTrim.startsWith('$$') ||
        curTrim.startsWith('>') ||
        /^[-*_]{3,}$/.test(curTrim) ||
        (curTrim.startsWith('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) ||
        /^\s*[-*]\s+/.test(curRaw) ||
        /^\s*\d+\.\s+/.test(curRaw)
      ) {
        break
      }
      const hasHardBreak = /\s{2,}$/.test(curRaw)
      paraLines.push(hasHardBreak ? `${curTrim}<br />` : curTrim)
      i += 1
    }
    blocks.push({ type: 'paragraph', text: paraLines.join(' ').replace(/<br \/>\s*/g, '<br />') })
  }

  return { blocks, toc }
}

function highlightText(text: string, query: string): ReactNode {
  const q = query.trim()
  if (!q) return text
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const regex = new RegExp(`(${escaped})`, 'gi')
  const parts = text.split(regex)
  if (parts.length === 1) return text
  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <mark key={idx} className="dd-mark">
        {part}
      </mark>
    ) : (
      part
    )
  )
}

function renderInline(text: string, query: string): ReactNode[] {
  const segments = text.split(/<br\s*\/?>/gi)
  const output: ReactNode[] = []

  segments.forEach((segment, segIdx) => {
    if (segIdx > 0) {
      output.push(<br key={`br-${segIdx}`} />)
    }
    const tokenRegex = /(\[[^\]]+\]\([^)]+\)|`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\$[^$]+\$)/g
    let lastIndex = 0
    let match: RegExpExecArray | null
    let tokIdx = 0

    while ((match = tokenRegex.exec(segment)) !== null) {
      if (match.index > lastIndex) {
        output.push(
          <Fragment key={`t-${segIdx}-${tokIdx++}`}>
            {highlightText(segment.slice(lastIndex, match.index), query)}
          </Fragment>
        )
      }
      const token = match[0]
      if (token.startsWith('[')) {
        const m = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/)
        if (m) {
          const [, label, href] = m
          if (href.startsWith('http://') || href.startsWith('https://')) {
            output.push(
              <a key={`a-${segIdx}-${tokIdx++}`} href={href} target="_blank" rel="noreferrer">
                {highlightText(label, query)}
              </a>
            )
          } else {
            output.push(
              <span key={`f-${segIdx}-${tokIdx++}`} className="dd-file-pill">
                {highlightText(label, query)}
              </span>
            )
          }
        }
      } else if (token.startsWith('`')) {
        output.push(
          <code key={`c-${segIdx}-${tokIdx++}`} className="dd-inline-code">
            {highlightText(token.slice(1, -1), query)}
          </code>
        )
      } else if (token.startsWith('**')) {
        output.push(
          <strong key={`b-${segIdx}-${tokIdx++}`}>
            {renderInline(token.slice(2, -2), query)}
          </strong>
        )
      } else if (token.startsWith('*')) {
        output.push(
          <em key={`i-${segIdx}-${tokIdx++}`}>
            {renderInline(token.slice(1, -1), query)}
          </em>
        )
      } else if (token.startsWith('$')) {
        output.push(
          <span key={`m-${segIdx}-${tokIdx++}`} className="dd-math-inline">
            {highlightText(formatMathUnicode(token.slice(1, -1)), query)}
          </span>
        )
      }
      lastIndex = tokenRegex.lastIndex
    }

    if (lastIndex < segment.length) {
      output.push(
        <Fragment key={`tail-${segIdx}`}>
          {highlightText(segment.slice(lastIndex), query)}
        </Fragment>
      )
    }
  })

  return output
}

function blockMatchesQuery(block: BlockNode, normalizedQuery: string): boolean {
  if (!normalizedQuery) return true
  const check = (s: string) => s.toLowerCase().includes(normalizedQuery)
  switch (block.type) {
    case 'heading':
    case 'paragraph':
      return check(block.text)
    case 'code':
      return check(block.code)
    case 'math':
      return check(block.expr)
    case 'quote':
      return block.lines.some(check)
    case 'list':
      return block.items.some(check)
    case 'table':
      return block.headers.some(check) || block.rows.some((r) => r.some(check))
    case 'hr':
      return false
  }
}

function diagramMatchesQuery(spec: FlowDiagramSpec, normalizedQuery: string): boolean {
  if (!normalizedQuery) return true
  const hay = [
    spec.number,
    spec.title,
    spec.subtitle,
    spec.takeaway,
    ...spec.steps.flatMap((s) => {
      if (s.kind === 'node') return [s.node.badge || '', s.node.title, s.node.detail || '']
      if (s.kind === 'row') return s.nodes.flatMap((n) => [n.badge || '', n.title, n.detail || ''])
      if (s.kind === 'arrow') return [s.label || '']
      return [s.question, ...s.branches.flatMap((b) => [b.condition, b.title, b.detail])]
    }),
  ]
    .join(' ')
    .toLowerCase()
  return hay.includes(normalizedQuery)
}

function renderQuoteLines(lines: string[], searchQuery: string): ReactNode {
  const output: ReactNode[] = []
  let i = 0
  while (i < lines.length) {
    const raw = lines[i].trim()
    if (!raw) {
      i += 1
      continue
    }
    const ulMatch = raw.match(/^[-*]\s+(.+)$/)
    const olMatch = raw.match(/^\d+\.\s+(.+)$/)
    if (ulMatch || olMatch) {
      const ordered = Boolean(olMatch)
      const items: string[] = []
      while (i < lines.length) {
        const cur = lines[i].trim()
        const m = ordered ? cur.match(/^\d+\.\s+(.+)$/) : cur.match(/^[-*]\s+(.+)$/)
        if (!m) break
        items.push(m[1].trim())
        i += 1
      }
      const Tag = ordered ? 'ol' : 'ul'
      output.push(
        <Tag key={`ql-${i}`} className={ordered ? 'dd-ol' : 'dd-ul'}>
          {items.map((it, idx) => (
            <li key={idx}>{renderInline(it, searchQuery)}</li>
          ))}
        </Tag>
      )
      continue
    }
    output.push(
      <p key={`qp-${i}`} className="dd-p">
        {renderInline(raw, searchQuery)}
      </p>
    )
    i += 1
  }
  return output
}

export default function DefenseDocsPage() {
  const { slug } = useParams<{ slug?: string }>()
  const navigate = useNavigate()

  const activeDoc = useMemo(() => {
    const clean = (slug || '').trim().toLowerCase()
    if (!clean) return DOCS[0]
    return DOCS.find((d) => d.aliases.includes(clean)) || DOCS[0]
  }, [slug])

  const [searchQuery, setSearchQuery] = useState('')
  const [tocMobileOpen, setTocMobileOpen] = useState(false)
  const [fontSize, setFontSize] = useState<number>(() => {
    const saved = Number(localStorage.getItem('dd_font_size'))
    return saved >= 13 && saved <= 20 ? saved : 15
  })
  const [darkMode, setDarkMode] = useState<boolean>(() => localStorage.getItem('dd_dark_mode') === '1')
  const [showTopBtn, setShowTopBtn] = useState(false)

  useEffect(() => {
    document.title = `${activeDoc.shortTitle} — Tài liệu bảo vệ`
    let meta = document.querySelector('meta[name="robots"]') as HTMLMetaElement | null
    const created = !meta
    if (!meta) {
      meta = document.createElement('meta')
      meta.name = 'robots'
      document.head.appendChild(meta)
    }
    const prevContent = meta.content
    meta.content = 'noindex, nofollow'
    return () => {
      if (created && meta) {
        meta.remove()
      } else if (meta) {
        meta.content = prevContent
      }
    }
  }, [activeDoc])

  useEffect(() => {
    localStorage.setItem('dd_font_size', String(fontSize))
  }, [fontSize])

  useEffect(() => {
    localStorage.setItem('dd_dark_mode', darkMode ? '1' : '0')
  }, [darkMode])

  useEffect(() => {
    const onScroll = () => setShowTopBtn(window.scrollY > 360)
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  const isDiagramsTab = activeDoc.id === 'so-do'

  const { blocks, toc } = useMemo(() => {
    if (isDiagramsTab) {
      return {
        blocks: [] as BlockNode[],
        toc: ALL_FLOW_DIAGRAMS.map((d) => ({
          id: `diagram-${d.id}`,
          level: 2 as const,
          text: `${d.number}: ${d.title}`,
        })),
      }
    }
    return parseMarkdownBlocks(activeDoc.content || '')
  }, [activeDoc, isDiagramsTab])

  const normalizedQuery = searchQuery.trim().toLowerCase()

  const visibleBlocks = useMemo(() => {
    if (!normalizedQuery) return blocks
    return blocks.filter((b) => blockMatchesQuery(b, normalizedQuery))
  }, [blocks, normalizedQuery])

  const visibleDiagrams = useMemo(() => {
    if (!normalizedQuery) return ALL_FLOW_DIAGRAMS
    return ALL_FLOW_DIAGRAMS.filter((d) => diagramMatchesQuery(d, normalizedQuery))
  }, [normalizedQuery])

  const jumpToHeading = (id: string) => {
    setTocMobileOpen(false)
    if (searchQuery) setSearchQuery('')
    window.setTimeout(() => {
      const el = document.getElementById(id)
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 30)
  }

  const handleSelectDoc = (docId: DocId) => {
    setSearchQuery('')
    setTocMobileOpen(false)
    navigate(`/docs/${docId}`)
  }

  return (
    <div className={`dd-page ${darkMode ? 'dd-dark' : ''}`}>
      <header className="dd-topbar">
        <div className="dd-topbar-inner">
          <div className="dd-topbar-row">
            <div className="dd-brand">
              <span className="dd-brand-badge">DOCS</span>
              <span className="dd-brand-title">Ôn Bảo Vệ Đồ Án · 22IT313</span>
            </div>
            <div className="dd-controls">
              <button
                type="button"
                className="dd-ctrl-btn"
                onClick={() => setFontSize((s) => Math.max(13, s - 1))}
                title="Giảm cỡ chữ"
              >
                A-
              </button>
              <button
                type="button"
                className="dd-ctrl-btn"
                onClick={() => setFontSize((s) => Math.min(20, s + 1))}
                title="Tăng cỡ chữ"
              >
                A+
              </button>
              <button
                type="button"
                className={`dd-ctrl-btn ${darkMode ? 'active' : ''}`}
                onClick={() => setDarkMode((d) => !d)}
              >
                {darkMode ? 'Sáng' : 'Tối'}
              </button>
            </div>
          </div>

          <nav className="dd-tabs" aria-label="Danh sách tài liệu ôn bảo vệ">
            {DOCS.map((doc) => (
              <button
                key={doc.id}
                type="button"
                className={`dd-tab ${activeDoc.id === doc.id ? 'active' : ''}`}
                onClick={() => handleSelectDoc(doc.id)}
              >
                {doc.shortTitle}
              </button>
            ))}
          </nav>

          <div className="dd-search-row">
            <input
              type="search"
              className="dd-search-input"
              placeholder="Tìm nhanh (VD: dHash, Hungarian, VietQR, SSE, 93,37%)..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            {searchQuery && (
              <button type="button" className="dd-search-clear" onClick={() => setSearchQuery('')}>
                Xóa
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="dd-shell">
        <aside className="dd-toc-sidebar" aria-label="Mục lục tài liệu">
          <div className="dd-toc-title">Mục lục ({toc.length})</div>
          <ul className="dd-toc-list">
            {toc.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className={`dd-toc-link level-${item.level}`}
                  onClick={() => jumpToHeading(item.id)}
                >
                  {item.text}
                </button>
              </li>
            ))}
          </ul>
        </aside>

        <div className="dd-main-col">
          <div className="dd-toc-mobile">
            <button
              type="button"
              className="dd-ctrl-btn"
              style={{ width: '100%', justifyContent: 'space-between', height: '34px' }}
              onClick={() => setTocMobileOpen((o) => !o)}
            >
              <span>Mục lục nhanh ({toc.length} mục)</span>
              <span>{tocMobileOpen ? 'Thu gọn' : 'Mở ra'}</span>
            </button>
            {tocMobileOpen && (
              <ul className="dd-toc-list" style={{ marginTop: '8px', maxHeight: '52vh', overflowY: 'auto' }}>
                {toc.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      className={`dd-toc-link level-${item.level}`}
                      onClick={() => jumpToHeading(item.id)}
                    >
                      {item.text}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {isDiagramsTab ? (
            <div style={{ fontSize: `${fontSize}px` }}>
              <div className="dd-diagrams-intro">
                <h1>10 Sơ Đồ Luồng Hoạt Động Toàn Hệ Thống</h1>
                <p>
                  Trình bày trực quan theo từng bước & nhánh rẽ điều kiện — nhìn nhanh để nắm chắc luồng
                  trước khi trình bày trước Hội đồng.
                </p>
                <div className="dd-legend">
                  <span className="dd-legend-chip dd-tone-client">Giao diện / Proxy</span>
                  <span className="dd-legend-chip dd-tone-backend">Backend Node.js</span>
                  <span className="dd-legend-chip dd-tone-ai">AI / OCR / NLP</span>
                  <span className="dd-legend-chip dd-tone-db">CSDL MySQL</span>
                  <span className="dd-legend-chip dd-tone-success">Hoàn tất / Duyệt</span>
                  <span className="dd-legend-chip dd-tone-danger">Bảo vệ / Cảnh báo</span>
                </div>
              </div>

              {normalizedQuery && (
                <div className="dd-search-summary">
                  Tìm thấy {visibleDiagrams.length} / {ALL_FLOW_DIAGRAMS.length} sơ đồ khớp từ khóa “
                  {searchQuery.trim()}”.
                </div>
              )}

              {visibleDiagrams.length === 0 ? (
                <div className="dd-article">
                  <p className="dd-p" style={{ color: 'var(--dd-muted)' }}>
                    Không tìm thấy sơ đồ nào khớp từ khóa này. Bạn có thể chuyển sang các tab tài liệu chi
                    tiết ở trên.
                  </p>
                </div>
              ) : (
                <div className="dd-diagrams-stack">
                  {visibleDiagrams.map((spec) => (
                    <FlowDiagramCard key={spec.id} spec={spec} />
                  ))}
                </div>
              )}
            </div>
          ) : (
            <article className="dd-article" style={{ fontSize: `${fontSize}px` }}>
              {normalizedQuery && (
                <div className="dd-search-summary">
                  Tìm thấy {visibleBlocks.length} đoạn chứa từ khóa “{searchQuery.trim()}” trong{' '}
                  {activeDoc.shortTitle}.
                </div>
              )}

              {visibleBlocks.length === 0 ? (
                <p className="dd-p" style={{ color: 'var(--dd-muted)' }}>
                  Không tìm thấy nội dung phù hợp trong tài liệu này. Hãy thử chuyển sang tab khác ở phía
                  trên.
                </p>
              ) : (
                visibleBlocks.map((block, idx) => {
                  if (block.type === 'heading') {
                    if (block.level === 1) {
                      return (
                        <h1 key={idx} id={block.id} className="dd-h1">
                          {renderInline(block.text, searchQuery)}
                        </h1>
                      )
                    }
                    if (block.level === 2) {
                      return (
                        <h2 key={idx} id={block.id} className="dd-h2">
                          {renderInline(block.text, searchQuery)}
                        </h2>
                      )
                    }
                    if (block.level === 3) {
                      return (
                        <h3 key={idx} id={block.id} className="dd-h3">
                          {renderInline(block.text, searchQuery)}
                        </h3>
                      )
                    }
                    return (
                      <h4 key={idx} id={block.id} className="dd-h4">
                        {renderInline(block.text, searchQuery)}
                      </h4>
                    )
                  }

                  if (block.type === 'paragraph') {
                    return (
                      <p key={idx} className="dd-p">
                        {renderInline(block.text, searchQuery)}
                      </p>
                    )
                  }

                  if (block.type === 'hr') {
                    return <hr key={idx} className="dd-hr" />
                  }

                  if (block.type === 'math') {
                    return (
                      <div key={idx} className="dd-math-block">
                        {highlightText(formatMathUnicode(block.expr), searchQuery)}
                      </div>
                    )
                  }

                  if (block.type === 'code') {
                    if (block.lang === 'mermaid') {
                      const matchedDiagram = getEmbeddedDiagramForMermaid(block.code)
                      if (matchedDiagram) {
                        return <FlowDiagramCard key={idx} spec={matchedDiagram} />
                      }
                    }
                    return (
                      <pre key={idx} className="dd-pre">
                        {highlightText(block.code, searchQuery)}
                      </pre>
                    )
                  }

                  if (block.type === 'quote') {
                    return (
                      <blockquote key={idx} className="dd-quote">
                        {renderQuoteLines(block.lines, searchQuery)}
                      </blockquote>
                    )
                  }

                  if (block.type === 'list') {
                    const Tag = block.ordered ? 'ol' : 'ul'
                    return (
                      <Tag key={idx} className={block.ordered ? 'dd-ol' : 'dd-ul'}>
                        {block.items.map((item, itIdx) => {
                          const subLines = item.split('\n')
                          return (
                            <li key={itIdx}>
                              {renderInline(subLines[0], searchQuery)}
                              {subLines.length > 1 && (
                                <ul className="dd-ul">
                                  {subLines.slice(1).map((sub, sIdx) => (
                                    <li key={sIdx}>
                                      {renderInline(
                                        sub.replace(/^[-*]\s+/, '').replace(/^\d+\.\s+/, ''),
                                        searchQuery
                                      )}
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </li>
                          )
                        })}
                      </Tag>
                    )
                  }

                  if (block.type === 'table') {
                    return (
                      <div key={idx} className="dd-table-wrap">
                        <table className="dd-table">
                          <thead>
                            <tr>
                              {block.headers.map((h, hIdx) => (
                                <th key={hIdx}>{renderInline(h, searchQuery)}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {block.rows.map((row, rIdx) => (
                              <tr key={rIdx}>
                                {block.headers.map((_, cIdx) => (
                                  <td key={cIdx}>{renderInline(row[cIdx] || '', searchQuery)}</td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )
                  }

                  return null
                })
              )}
            </article>
          )}
        </div>
      </main>

      <footer className="dd-footer">
        Đường dẫn nhanh: <strong>/docs/so-do</strong> · <strong>/docs/luong</strong> ·{' '}
        <strong>/docs/ai-models</strong> · <strong>/docs/ai-files</strong>
      </footer>

      {showTopBtn && (
        <button
          type="button"
          className="dd-top-fab"
          aria-label="Lên đầu trang"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
        >
          ↑
        </button>
      )}
    </div>
  )
}
