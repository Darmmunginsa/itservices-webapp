import { useState } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { cn } from '../../utils/colorUtils'

interface ModalProps {
  open: boolean
  onClose: () => void
  title?: string
  children: React.ReactNode
  size?: 'sm' | 'md' | 'lg' | 'xl'
  /** บังคับธีม HUD (กรอบมุมหัก เรืองแสง) แม้ไม่ได้อยู่ใน HUD */
  hud?: boolean
  /** ลากหัวป๊อปอัปเพื่อย้ายได้ + ไม่มีม่านดำบังหน้า (คลิกข้างนอกไม่ปิด) */
  draggable?: boolean
  /** เปิดหลายอันพร้อมกัน — เลื่อนตำแหน่งเริ่มต้นทีละขั้นไม่ให้ซ้อนทับสนิท */
  shift?: number
}

let topZ = 300   // ป๊อปอัปที่จับล่าสุดขึ้นมาอยู่หน้าสุด

export function Modal(props: ModalProps) {
  if (!props.open) return null
  return <ModalBody {...props} />
}

function ModalBody({ onClose, title, children, size = 'md', hud, draggable, shift = 0 }: ModalProps) {
  const [off, setOff] = useState({ x: shift * 36, y: shift * 36 })
  const [z, setZ] = useState(200 + shift)
  function grab(e: React.PointerEvent) {
    if (draggable) setZ(++topZ)
    if (!draggable || (e.target as HTMLElement).closest('button')) return
    e.preventDefault()
    const sx = e.clientX - off.x, sy = e.clientY - off.y
    const move = (ev: PointerEvent) => setOff({ x: ev.clientX - sx, y: ev.clientY - sy })
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up)
  }

  const sizes = {
    sm: 'max-w-sm',
    md: 'max-w-lg',
    lg: 'max-w-2xl',
    xl: 'max-w-4xl',
  }

  // Use portal so CSS transforms on parent components (e.g. CalendarDrawer's
  // translate-y animation) don't create a new containing block for this fixed element.
  return createPortal(
    // เปิดจาก Project HUD (body มีคลาส hud-on) → ป๊อปอัปใช้ธีมมืดแบบ HUD
    <div style={draggable ? { zIndex: z } : undefined} className={cn('fixed inset-0 z-[200] flex items-center justify-center p-4', draggable && 'pointer-events-none', (hud || document.body.classList.contains('hud-on')) && 'dark hud-work hud-modal', hud && 'hud-form')}>
      {!draggable && <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />}
      <div className={cn(
        'relative bg-white dark:bg-gray-900 rounded-2xl shadow-xl w-full border border-gray-200 dark:border-gray-700 flex flex-col max-h-[calc(100vh-2rem)]',
        sizes[size], draggable && 'pointer-events-auto shadow-2xl'
      )} style={draggable ? { transform: `translate(${off.x}px, ${off.y}px)` } : undefined}>
        {hud && <><span className="hf-c tl" /><span className="hf-c tr" /><span className="hf-c bl" /><span className="hf-c br" /></>}
        {title && (
          <div onPointerDown={grab} className={cn("hf-head flex-shrink-0 flex items-center justify-between px-5 py-4 border-b border-gray-200 dark:border-gray-700", draggable && "cursor-move select-none touch-none")}>
            <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">{title}</h2>
            <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-500">
              <X size={18} />
            </button>
          </div>
        )}
        <div className="flex-1 overflow-y-auto p-5">{children}</div>
      </div>
    </div>,
    document.body
  )
}
