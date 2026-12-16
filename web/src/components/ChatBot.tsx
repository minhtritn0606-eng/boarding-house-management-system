import { useState, useRef, useEffect } from 'react'
import { useLocation, Link } from 'react-router-dom'
import { chatbotApi, type SuggestedRoom, type ChatbotContext } from '../services/api'
import { useSavedRooms } from '../context/SavedRoomsContext'

interface Message {
  id: string
  sender: 'bot' | 'user'
  text: string
  timestamp: string
  suggestedRooms?: SuggestedRoom[]
  totalMatched?: number
  viewAllUrl?: string
}

interface WindowSize {
  width: number
  height: number
}

const CHAT_STORAGE_KEY = 'nhatro_web_chatbot_v1'
const SIZE_STORAGE_KEY = 'nhatro_web_chatbot_size_v1'

const DEFAULT_SIZE: WindowSize = { width: 390, height: 540 }
const MIN_WIDTH = 320
const MIN_HEIGHT = 400

function createWelcomeMessage(): Message {
  return {
    id: 'welcome-1',
    sender: 'bot',
    text: 'Chào bạn! Tôi là **Trợ lý Tìm Phòng Trọ**. Bạn đang cần tìm phòng ở khu vực nào, tầm giá hay diện tích bao nhiêu? Bạn có thể nhắn nối tiếp nhiều điều kiện để lọc chính xác hơn.',
    timestamp: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
  }
}

function loadStoredChat(): { messages: Message[]; context: ChatbotContext } {
  try {
    const raw = sessionStorage.getItem(CHAT_STORAGE_KEY)
    if (!raw) return { messages: [createWelcomeMessage()], context: {} }
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed?.messages) && parsed.messages.length > 0) {
      return {
        messages: parsed.messages.slice(-40),
        context: parsed.context && typeof parsed.context === 'object' ? parsed.context : {},
      }
    }
  } catch {
    // ignore storage errors
  }
  return { messages: [createWelcomeMessage()], context: {} }
}

function clampSize(width: number, height: number): WindowSize {
  if (typeof window === 'undefined') {
    return { width: DEFAULT_SIZE.width, height: DEFAULT_SIZE.height }
  }
  const maxW = Math.max(MIN_WIDTH, Math.min(760, window.innerWidth - 32))
  const maxH = Math.max(MIN_HEIGHT, Math.min(820, window.innerHeight - 48))
  return {
    width: Math.round(Math.min(maxW, Math.max(MIN_WIDTH, width))),
    height: Math.round(Math.min(maxH, Math.max(MIN_HEIGHT, height))),
  }
}

function loadStoredSize(): WindowSize {
  try {
    const raw = sessionStorage.getItem(SIZE_STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (typeof parsed?.width === 'number' && typeof parsed?.height === 'number') {
        return clampSize(parsed.width, parsed.height)
      }
    }
  } catch {
    // ignore
  }
  return clampSize(DEFAULT_SIZE.width, DEFAULT_SIZE.height)
}

export default function ChatBot() {
  const location = useLocation()
  const { isSaved, toggleSave } = useSavedRooms()
  const [isOpen, setIsOpen] = useState(false)
  const [inputMessage, setInputMessage] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [unreadCount, setUnreadCount] = useState(0)

  // Resizable window state
  const [size, setSize] = useState<WindowSize>(loadStoredSize)
  const [isResizing, setIsResizing] = useState(false)
  const resizeStateRef = useRef<{
    dir: 'nw' | 'w' | 'n'
    startX: number
    startY: number
    startW: number
    startH: number
  } | null>(null)

  // Extract currentRoomId if user is on /rooms/:id
  const matchRoom = location.pathname.match(/\/rooms\/(\d+)/)
  const currentRoomId = matchRoom ? matchRoom[1] : undefined

  const initialStored = useRef(loadStoredChat())
  const [messages, setMessages] = useState<Message[]>(initialStored.current.messages)
  const [chatContext, setChatContext] = useState<ChatbotContext>(initialStored.current.context)

  const messagesEndRef = useRef<HTMLDivElement>(null)

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }

  // Persist messages & context in sessionStorage
  useEffect(() => {
    try {
      sessionStorage.setItem(
        CHAT_STORAGE_KEY,
        JSON.stringify({ messages: messages.slice(-40), context: chatContext })
      )
    } catch {
      // ignore storage quota errors
    }
  }, [messages, chatContext])

  // Persist chat window size
  useEffect(() => {
    try {
      sessionStorage.setItem(SIZE_STORAGE_KEY, JSON.stringify(size))
    } catch {
      // ignore
    }
  }, [size])

  // Keep window within viewport on browser resize
  useEffect(() => {
    const onWinResize = () => {
      setSize((prev) => clampSize(prev.width, prev.height))
    }
    window.addEventListener('resize', onWinResize)
    return () => window.removeEventListener('resize', onWinResize)
  }, [])

  // Pointer drag listeners for resizing
  useEffect(() => {
    if (!isResizing) return

    const handlePointerMove = (e: PointerEvent) => {
      const st = resizeStateRef.current
      if (!st) return
      const deltaX = st.startX - e.clientX
      const deltaY = st.startY - e.clientY
      const nextW = st.dir === 'nw' || st.dir === 'w' ? st.startW + deltaX : st.startW
      const nextH = st.dir === 'nw' || st.dir === 'n' ? st.startH + deltaY : st.startH
      setSize(clampSize(nextW, nextH))
    }

    const handlePointerUp = () => {
      resizeStateRef.current = null
      setIsResizing(false)
    }

    window.addEventListener('pointermove', handlePointerMove)
    window.addEventListener('pointerup', handlePointerUp)
    return () => {
      window.removeEventListener('pointermove', handlePointerMove)
      window.removeEventListener('pointerup', handlePointerUp)
    }
  }, [isResizing])

  const startResize = (dir: 'nw' | 'w' | 'n') => (e: React.PointerEvent) => {
    e.preventDefault()
    resizeStateRef.current = {
      dir,
      startX: e.clientX,
      startY: e.clientY,
      startW: size.width,
      startH: size.height,
    }
    setIsResizing(true)
  }

  useEffect(() => {
    if (isOpen) {
      scrollToBottom()
      setUnreadCount(0)
    }
  }, [messages, isOpen])

  const handleResetChat = () => {
    setMessages([createWelcomeMessage()])
    setChatContext({})
    try {
      sessionStorage.removeItem(CHAT_STORAGE_KEY)
    } catch {
      // ignore
    }
  }

  const handleSend = async (textToSend?: string) => {
    const text = (textToSend || inputMessage).trim()
    if (!text || isLoading) return

    const userMsg: Message = {
      id: `user-${Date.now()}`,
      sender: 'user',
      text,
      timestamp: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
    }

    setMessages((prev) => [...prev, userMsg])
    setInputMessage('')
    setIsLoading(true)

    try {
      const res = await chatbotApi.sendMessage(text, currentRoomId, chatContext)
      if (res.context !== undefined) {
        setChatContext(res.context)
      }
      const botMsg: Message = {
        id: `bot-${Date.now()}`,
        sender: 'bot',
        text: res.reply || 'Cảm ơn câu hỏi của bạn. Tôi có thể hỗ trợ gì thêm không?',
        timestamp: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
        suggestedRooms: res.suggestedRooms || [],
        totalMatched: res.totalMatched,
        viewAllUrl: res.viewAllUrl,
      }
      setMessages((prev) => [...prev, botMsg])

      if (!isOpen) {
        setUnreadCount((c) => c + 1)
      }
    } catch {
      const errorMsg: Message = {
        id: `err-${Date.now()}`,
        sender: 'bot',
        text: 'Xin lỗi, không thể kết nối tới máy chủ trợ lý. Bạn vui lòng thử lại sau nhé!',
        timestamp: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
      }
      setMessages((prev) => [...prev, errorMsg])
    } finally {
      setIsLoading(false)
    }
  }

  const formatPrice = (price: number) => {
    return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(price || 0)
  }

  const renderFormattedText = (content: string) => {
    const parts = content.split(/(\*\*.*?\*\*)/g)
    return parts.map((part, index) => {
      if (part.startsWith('**') && part.endsWith('**')) {
        return <strong key={index}>{part.slice(2, -2)}</strong>
      }
      return part
    })
  }

  return (
    <div
      style={{
        position: 'fixed',
        bottom: '20px',
        right: '20px',
        zIndex: 9999,
        fontFamily: 'Inter, system-ui, -apple-system, sans-serif',
      }}
    >
      {/* Floating Toggle Button — Minimalist, synced with site primary blue */}
      {!isOpen && (
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '11px 18px',
            borderRadius: '999px',
            background: '#2563eb',
            color: '#ffffff',
            border: '1px solid #1d4ed8',
            boxShadow: '0 8px 22px rgba(37, 99, 235, 0.28)',
            cursor: 'pointer',
            fontWeight: 600,
            fontSize: '0.88rem',
            position: 'relative',
            transition: 'transform 0.16s ease, background 0.16s ease',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.background = '#1d4ed8'
            e.currentTarget.style.transform = 'translateY(-1px)'
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.background = '#2563eb'
            e.currentTarget.style.transform = 'translateY(0)'
          }}
        >
          <span>Trợ lý tìm phòng</span>
          {unreadCount > 0 && (
            <span
              style={{
                position: 'absolute',
                top: '-5px',
                right: '-5px',
                background: '#ef4444',
                color: '#fff',
                fontSize: '0.72rem',
                fontWeight: 700,
                width: '20px',
                height: '20px',
                borderRadius: '50%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                border: '2px solid #fff',
              }}
            >
              {unreadCount}
            </span>
          )}
        </button>
      )}

      {/* Resizable Chat Window */}
      {isOpen && (
        <div
          style={{
            width: `${size.width}px`,
            height: `${size.height}px`,
            maxWidth: 'calc(100vw - 24px)',
            maxHeight: 'calc(100vh - 36px)',
            background: '#ffffff',
            borderRadius: '16px',
            boxShadow: '0 14px 36px rgba(15, 23, 42, 0.14)',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            border: '1px solid #e2e8f0',
            position: 'relative',
            userSelect: isResizing ? 'none' : 'auto',
          }}
        >
          {/* Resize Handle: Top-Left Corner (Width + Height) */}
          <div
            onPointerDown={startResize('nw')}
            title="Kéo để thay đổi kích thước"
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              width: '16px',
              height: '16px',
              cursor: 'nwse-resize',
              zIndex: 20,
              display: 'flex',
              alignItems: 'flex-start',
              justifyContent: 'flex-start',
              padding: '4px',
            }}
          >
            <span
              style={{
                width: '7px',
                height: '7px',
                borderTop: '2px solid #cbd5e1',
                borderLeft: '2px solid #cbd5e1',
                borderTopLeftRadius: '2px',
                display: 'block',
              }}
            />
          </div>

          {/* Resize Handle: Left Edge (Width) */}
          <div
            onPointerDown={startResize('w')}
            title="Kéo ngang để đổi chiều rộng"
            style={{
              position: 'absolute',
              top: '16px',
              left: 0,
              bottom: '16px',
              width: '6px',
              cursor: 'ew-resize',
              zIndex: 15,
            }}
          />

          {/* Resize Handle: Top Edge (Height) */}
          <div
            onPointerDown={startResize('n')}
            title="Kéo dọc để đổi chiều cao"
            style={{
              position: 'absolute',
              top: 0,
              left: '16px',
              right: '16px',
              height: '6px',
              cursor: 'ns-resize',
              zIndex: 15,
            }}
          />

          {/* Clean Light Header — Synced with Website Navbar & Cards */}
          <div
            style={{
              padding: '12px 16px',
              background: '#ffffff',
              borderBottom: '1px solid #e2e8f0',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '10px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
              <div
                style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: '50%',
                  background: '#2563eb',
                  color: '#ffffff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  flexShrink: 0,
                }}
              >
                AI
              </div>
              <div style={{ minWidth: 0 }}>
                <div
                  style={{
                    fontWeight: 700,
                    fontSize: '0.92rem',
                    color: '#0f172a',
                    lineHeight: 1.25,
                  }}
                >
                  Trợ lý tìm phòng
                </div>
                <div style={{ fontSize: '0.74rem', color: '#64748b' }}>
                  Tư vấn & lọc phòng trọ tự động
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
              <button
                type="button"
                onClick={handleResetChat}
                title="Làm mới cuộc trò chuyện"
                style={{
                  background: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  color: '#475569',
                  cursor: 'pointer',
                  fontSize: '0.76rem',
                  fontWeight: 600,
                  padding: '4px 9px',
                  borderRadius: '6px',
                }}
              >
                Làm mới
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                title="Đóng"
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: '#64748b',
                  cursor: 'pointer',
                  fontSize: '1.05rem',
                  padding: '4px 7px',
                  borderRadius: '6px',
                  lineHeight: 1,
                }}
              >
                ✕
              </button>
            </div>
          </div>

          {/* Context Banner if viewing a specific room */}
          {currentRoomId && (
            <div
              style={{
                background: '#eff6ff',
                padding: '7px 14px',
                fontSize: '0.76rem',
                color: '#1d4ed8',
                borderBottom: '1px solid #dbeafe',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              <span>
                Đang xem phòng <strong>#{currentRoomId}</strong>
              </span>
              <button
                type="button"
                onClick={() => handleSend('Cho tôi biết thêm thông tin về phòng này')}
                style={{
                  background: '#ffffff',
                  color: '#2563eb',
                  border: '1px solid #bfdbfe',
                  padding: '3px 9px',
                  borderRadius: '6px',
                  fontSize: '0.72rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Hỏi về phòng này
              </button>
            </div>
          )}

          {/* Message History */}
          <div
            style={{
              flex: 1,
              padding: '14px',
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
              background: '#f8fbff',
            }}
          >
            {messages.map((msg) => (
              <div
                key={msg.id}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: msg.sender === 'user' ? 'flex-end' : 'flex-start',
                }}
              >
                <div
                  style={{
                    maxWidth: '88%',
                    padding: '10px 13px',
                    borderRadius: msg.sender === 'user' ? '12px 12px 2px 12px' : '12px 12px 12px 2px',
                    background: msg.sender === 'user' ? '#2563eb' : '#ffffff',
                    color: msg.sender === 'user' ? '#ffffff' : '#0f172a',
                    fontSize: '0.86rem',
                    lineHeight: 1.5,
                    whiteSpace: 'pre-wrap',
                    border: msg.sender === 'bot' ? '1px solid #e2e8f0' : 'none',
                  }}
                >
                  {renderFormattedText(msg.text)}

                  {/* Suggested Room Cards — Click entire card to view detail */}
                  {msg.suggestedRooms && msg.suggestedRooms.length > 0 && (
                    <div style={{ marginTop: '10px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {msg.suggestedRooms.map((room) => (
                        <Link
                          key={room.id}
                          to={`/rooms/${room.id}`}
                          style={{
                            background: '#f8fafc',
                            border: '1px solid #e2e8f0',
                            borderRadius: '10px',
                            display: 'flex',
                            gap: '10px',
                            padding: '8px',
                            textDecoration: 'none',
                            color: 'inherit',
                            transition: 'border-color 0.15s ease, background 0.15s ease',
                          }}
                          onMouseEnter={(e) => {
                            e.currentTarget.style.borderColor = '#93c5fd'
                            e.currentTarget.style.background = '#eff6ff'
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.style.borderColor = '#e2e8f0'
                            e.currentTarget.style.background = '#f8fafc'
                          }}
                        >
                          <img
                            src={room.image || 'https://images.unsplash.com/photo-1522771739844-6a9f6d5f14af?w=400'}
                            alt={room.title}
                            onError={(e) => {
                              e.currentTarget.src = 'https://images.unsplash.com/photo-1522771739844-6a9f6d5f14af?w=400'
                            }}
                            style={{
                              width: '66px',
                              height: '58px',
                              borderRadius: '7px',
                              objectFit: 'cover',
                              flexShrink: 0,
                            }}
                          />
                          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                            <div>
                              <div
                                style={{
                                  fontWeight: 600,
                                  fontSize: '0.82rem',
                                  color: '#0f172a',
                                  whiteSpace: 'nowrap',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                }}
                              >
                                {room.title}
                              </div>
                              <div style={{ color: '#2563eb', fontWeight: 700, fontSize: '0.82rem', marginTop: '1px' }}>
                                {formatPrice(room.price)}/tháng
                              </div>
                            </div>
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                marginTop: '3px',
                                gap: '6px',
                              }}
                            >
                              <span
                                style={{
                                  fontSize: '0.72rem',
                                  color: '#64748b',
                                  whiteSpace: 'nowrap',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                }}
                              >
                                {room.district} • {room.area}m²
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.preventDefault()
                                  e.stopPropagation()
                                  toggleSave(room.id)
                                }}
                                style={{
                                  background: isSaved(room.id) ? '#eff6ff' : '#ffffff',
                                  color: isSaved(room.id) ? '#2563eb' : '#475569',
                                  border: `1px solid ${isSaved(room.id) ? '#bfdbfe' : '#cbd5e1'}`,
                                  borderRadius: '6px',
                                  padding: '2px 8px',
                                  fontSize: '0.7rem',
                                  fontWeight: 600,
                                  cursor: 'pointer',
                                  flexShrink: 0,
                                }}
                              >
                                {isSaved(room.id) ? 'Đã lưu' : 'Lưu tin'}
                              </button>
                            </div>
                          </div>
                        </Link>
                      ))}

                      {msg.viewAllUrl && msg.totalMatched && msg.totalMatched > 0 && (
                        <Link
                          to={msg.viewAllUrl}
                          onClick={() => setIsOpen(false)}
                          style={{
                            display: 'block',
                            textAlign: 'center',
                            padding: '7px 10px',
                            borderRadius: '8px',
                            background: '#eff6ff',
                            border: '1px solid #bfdbfe',
                            color: '#1d4ed8',
                            fontSize: '0.77rem',
                            fontWeight: 600,
                            textDecoration: 'none',
                          }}
                        >
                          Xem tất cả {msg.totalMatched} phòng phù hợp &rarr;
                        </Link>
                      )}
                    </div>
                  )}
                </div>

                <span style={{ fontSize: '0.68rem', color: '#94a3b8', marginTop: '3px', padding: '0 4px' }}>
                  {msg.timestamp}
                </span>
              </div>
            ))}

            {isLoading && (
              <div
                style={{
                  padding: '8px 12px',
                  background: '#ffffff',
                  borderRadius: '10px',
                  width: 'fit-content',
                  border: '1px solid #e2e8f0',
                  fontSize: '0.8rem',
                  color: '#64748b',
                }}
              >
                Đang tìm phòng phù hợp...
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Input Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault()
              handleSend()
            }}
            style={{
              padding: '10px 12px',
              background: '#ffffff',
              borderTop: '1px solid #e2e8f0',
              display: 'flex',
              gap: '8px',
            }}
          >
            <input
              type="text"
              placeholder="Nhập khu vực, tầm giá hoặc câu hỏi..."
              value={inputMessage}
              onChange={(e) => setInputMessage(e.target.value)}
              disabled={isLoading}
              style={{
                flex: 1,
                padding: '9px 12px',
                borderRadius: '8px',
                border: '1px solid #cbd5e1',
                fontSize: '0.85rem',
                color: '#0f172a',
                background: '#f8fafc',
                outline: 'none',
              }}
            />
            <button
              type="submit"
              disabled={isLoading || !inputMessage.trim()}
              style={{
                padding: '9px 16px',
                background: '#2563eb',
                color: '#ffffff',
                border: 'none',
                borderRadius: '8px',
                fontWeight: 600,
                fontSize: '0.85rem',
                cursor: isLoading || !inputMessage.trim() ? 'not-allowed' : 'pointer',
                opacity: isLoading || !inputMessage.trim() ? 0.55 : 1,
              }}
            >
              Gửi
            </button>
          </form>
        </div>
      )}
    </div>
  )
}
