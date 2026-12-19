import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { GripHorizontal, Minus, PanelBottom, PictureInPicture2, MessageSquare } from 'lucide-react'
import { L } from '../../i18n/labels'

// กล่องพิมพ์คอมเมนต์แบบลอย — ลากไปวางตรงไหนก็ได้ เลื่อนอ่านคอมเมนต์เก่าได้อิสระโดยกล่องไม่หาย
// จำตำแหน่ง / ขนาด / โหมด (ลอย หรือ ติดท้ายรายการ) ไว้ในเครื่อง ใช้ร่วมกันทุกหน้า (Ticket, Incident, โครงการ)

const KEY = 'composerFloat'
interface St { float: boolean; min: boolean; x: number; y: number; w: number }
const load = (): St => {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || '') as St
    if (typeof s.x === 'number') return s
  } catch { /* ignore */ }
  return { float: true, min: false, x: -1, y: -1, w: 520 }
}
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi))

export function FloatingComposer({ title, children }: { title: string; children: ReactNode }) {
  const [st, setSt] = useState<St>(load)
  const box = useRef<HTMLDivElement>(null)
  const save = (n: St) => { localStorage.setItem(KEY, JSON.stringify(n)); setSt(n) }

  // ตำแหน่งเริ่มต้น = มุมขวาล่าง · หน้าต่างย่อ/ขยายแล้วกล่องหลุดจอ → ดึงกลับเข้ามา
  useEffect(() => {
    const fit = () => setSt(s => {
      const w = Math.min(s.w, window.innerWidth - 16)
      const x = s.x < 0 ? window.innerWidth - w - 24 : clamp(s.x, 8, window.innerWidth - w - 8)
      const y = s.y < 0 ? window.innerHeight - 260 : clamp(s.y, 8, window.innerHeight - 60)
      return x === s.x && y === s.y && w === s.w ? s : { ...s, x, y, w }
    })
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [])

  function drag(e: React.PointerEvent, mode: 'move' | 'size') {
    if (mode === 'move' && (e.target as HTMLElement).closest('button')) return
    e.preventDefault()
    const el = box.current
    if (!el) return
    const sx = e.clientX, sy = e.clientY, ox = el.offsetLeft, oy = el.offsetTop, ow = el.offsetWidth
    document.body.style.userSelect = 'none'
    const move = (ev: PointerEvent) => {
      if (mode === 'move') {
        el.style.left = `${clamp(ox + ev.clientX - sx, 0, window.innerWidth - 120)}px`
        el.style.top = `${clamp(oy + ev.clientY - sy, 0, window.innerHeight - 40)}px`
      } else el.style.width = `${clamp(ow + ev.clientX - sx, 320, window.innerWidth - el.offsetLeft - 8)}px`
    }
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up)
      document.body.style.userSelect = ''
      save({ ...st, x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth })
    }
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up)
  }

  // โหมดติดท้ายรายการ (แบบเดิม) — มีปุ่มให้ลอยออกมา
  if (!st.float) {
    return (
      <div className="sticky bottom-0 z-10 pt-2 border-t border-gray-100 dark:border-gray-800 bg-white/95 dark:bg-gray-900/95 backdrop-blur">
        <div className="flex justify-end">
          <button type="button" onClick={() => save({ ...st, float: true, min: false })} title={L('แยกเป็นกล่องลอย ลากไปวางตรงไหนก็ได้', 'Pop out as a floating box you can drag anywhere')}
            className="inline-flex items-center gap-1.5 mb-1 px-3 py-1 rounded-full text-xs font-semibold bg-primary-600 text-white shadow hover:bg-primary-700 hover:shadow-md ring-2 ring-primary-500/30 transition"><PictureInPicture2 size={13} /> {L('ลอยกล่องพิมพ์', 'Float composer')}</button>
        </div>
        {children}
      </div>
    )
  }

  const hud = document.body.classList.contains('hud-on')
  return (
    <>
      {/* ที่ว่างท้ายรายการ — บอกว่ากล่องพิมพ์ลอยอยู่ และเรียกกลับมาได้ */}
      <div className="pt-3 border-t border-gray-100 dark:border-gray-800 flex items-center justify-center gap-3 text-[11px] text-gray-400">
        <span className="inline-flex items-center gap-1"><MessageSquare size={12} /> {L('กล่องพิมพ์คอมเมนต์ลอยอยู่บนหน้าจอ', 'Comment composer is floating on screen')}</span>
        {st.min && <button type="button" onClick={() => save({ ...st, min: false })} className="px-3 py-1 rounded-full text-xs font-semibold bg-primary-600 text-white shadow hover:bg-primary-700">{L('เปิดกล่อง', 'Open box')}</button>}
      </div>
      {createPortal(
        <div ref={box}
          className={`no-print fixed z-[170] rounded-xl border shadow-2xl overflow-hidden ${hud
            ? 'dark hud-work hud-modal bg-slate-950/95 border-cyan-400/50 shadow-[0_0_24px_rgba(34,211,238,.3)] text-gray-100'
            : 'bg-white dark:bg-gray-900 border-gray-200 dark:border-gray-700'}`}
          style={{ left: Math.max(0, st.x), top: Math.max(0, st.y), width: st.min ? 260 : st.w }}>
          <div onPointerDown={e => drag(e, 'move')}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs cursor-move select-none ${hud ? 'bg-slate-900 text-cyan-200 border-b border-cyan-400/30 font-mono' : 'bg-primary-600 text-white'}`}>
            <GripHorizontal size={13} className="opacity-70" />
            <span className="truncate flex-1 font-medium">💬 {title}</span>
            <button type="button" title={st.min ? L('กางออก', 'Expand') : L('ย่อเก็บ', 'Minimize')} onClick={() => save({ ...st, min: !st.min })} className="p-0.5 rounded hover:bg-black/20"><Minus size={13} /></button>
            <button type="button" title={L('กลับไปติดท้ายรายการคอมเมนต์', 'Dock back below the comments')} onClick={() => save({ ...st, float: false })} className="p-0.5 rounded hover:bg-black/20"><PanelBottom size={13} /></button>
          </div>
          {/* ย่อเก็บแล้วยังคงฟอร์มไว้ (ซ่อน) — ข้อความที่พิมพ์ค้างไม่หาย */}
          <div className={st.min ? 'hidden' : 'p-3 max-h-[60vh] overflow-y-auto'}>{children}</div>
          {!st.min && <div onPointerDown={e => drag(e, 'size')} title={L('ลากเพื่อปรับความกว้าง', 'Drag to resize width')}
            className="absolute right-0 bottom-0 w-4 h-4 cursor-ew-resize"
            style={{ background: 'linear-gradient(135deg, transparent 50%, rgba(148,163,184,.6) 50%)' }} />}
        </div>,
        document.body,
      )}
    </>
  )
}
