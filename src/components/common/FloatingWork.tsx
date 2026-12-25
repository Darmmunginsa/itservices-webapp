import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { X, Minus, Maximize2, ExternalLink, Ticket, AlertTriangle, ListChecks, PictureInPicture2, Pin, ClipboardList, UserCheck, Search } from 'lucide-react'
import { useFloatStore, type FloatWin, type FloatKind } from '../../store/useFloatStore'
import { useInFloat } from '../../utils/floatContext'
import { useAppStore } from '../../store/useAppStore'
import { popoutUrl } from '../../utils/popout'
import { spUpdate } from '../../services/sharepoint'
import { L } from '../../i18n/labels'

/** ปิดหน้าต่างของแผ่นกระดานจด = เลิก Pin */
function unpinClip(id: number) {
  spUpdate('HD_Clips', id, { Pinned: false }).then(() => window.dispatchEvent(new Event('hd-clips-changed'))).catch(() => {})
}

const ICON: Record<FloatKind, typeof Ticket> = { ticket: Ticket, incident: AlertTriangle, task: ListChecks, clip: Pin, board: ClipboardList, team: UserCheck, page: Search }
const LABEL: Record<FloatKind, string> = { ticket: 'Ticket', incident: 'Incident', task: 'Task', get clip() { return L('แปะไว้', 'Pinned') }, get board() { return L('กระดานจด', 'Clipboard') }, get team() { return L('สถานะทีม', 'Team status') }, get page() { return L('ผลค้นหา', 'Search result') } }

/** ปุ่มเปิดเป็นหน้าต่างลอย — ใส่ได้ทุกที่ที่มี Ticket / Incident / Task */
export function PopOutButton({ kind, id, title, projectId, size = 14, className = '' }: { kind: FloatKind; id: number; title: string; projectId?: number; size?: number; className?: string }) {
  const open = useFloatStore(s => s.open)
  if (useInFloat()) return null
  return (
    <button type="button" title={L('เปิดเป็นหน้าต่างลอย — ทำงานคู่กับหน้าอื่นได้', 'Open as a floating window — work alongside other pages')}
      onClick={e => { e.preventDefault(); e.stopPropagation(); open({ kind, id, title, projectId }) }}
      className={`inline-flex items-center gap-1 p-1 rounded-md text-gray-400 hover:text-primary-600 hover:bg-gray-100 dark:hover:bg-gray-800 ${className}`}>
      <PictureInPicture2 size={size} />
    </button>
  )
}

// ตอนนี้อยู่ในหน้าธีม HUD ไหม (Project HUD ตั้ง body.hud-on ไว้) — เปลี่ยนเมื่อเข้า/ออกหน้า HUD
function useHudOn() {
  const [on, setOn] = useState(() => document.body.classList.contains('hud-on'))
  useEffect(() => {
    const ob = new MutationObserver(() => setOn(document.body.classList.contains('hud-on')))
    ob.observe(document.body, { attributes: true, attributeFilter: ['class'] })
    return () => ob.disconnect()
  }, [])
  return on
}

function Win({ w, top }: { w: FloatWin; top: boolean }) {
  const { close, patch, front } = useFloatStore()
  const navigate = useNavigate()
  const box = useRef<HTMLDivElement>(null)
  const Icon = ICON[w.kind]
  const path = w.kind === 'ticket' ? `/tickets/${w.id}` : w.kind === 'incident' ? `/incidents/${w.id}` : w.kind === 'clip' ? `/clips/${w.id}` : w.kind === 'board' ? '/clipboard' : w.kind === 'team' ? '/team-status' : w.kind === 'page' ? (w.path || '/') : `/projects/${w.projectId}`

  // ลากย้าย (แถบหัว) / ลากย่อขยาย (มุมขวาล่าง) — ระหว่างลาก ปิดการรับเมาส์ของ iframe ไม่งั้นเมาส์หลุดเข้าไปในหน้าต่าง
  function drag(e: React.PointerEvent, mode: 'move' | 'size') {
    if (mode === 'move' && (e.target as HTMLElement).closest('button')) return
    e.preventDefault()
    front(w.key)
    const el = box.current
    if (!el) return
    document.body.classList.add('float-dragging')
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId) } catch { /* ข้าม */ }
    let out = false   // ลากเมาส์ออกนอกหน้าต่างเบราว์เซอร์ → ปล่อยแล้วดึงออกไปเป็นหน้าต่างใหม่ (วางอีกจอได้)
    let last = { sx: e.screenX, sy: e.screenY }
    const sx = e.clientX, sy = e.clientY, ox = el.offsetLeft, oy = el.offsetTop, ow = el.offsetWidth, oh = el.offsetHeight
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - sx, dy = ev.clientY - sy
      if (mode === 'move') {
        out = ev.clientX < 0 || ev.clientY < 0 || ev.clientX > window.innerWidth || ev.clientY > window.innerHeight
        last = { sx: ev.screenX, sy: ev.screenY }
        el.style.opacity = out ? '0.45' : ''
        el.style.left = `${Math.min(Math.max(0, ox + dx), window.innerWidth - 120)}px`
        el.style.top = `${Math.min(Math.max(0, oy + dy), window.innerHeight - 40)}px`
      } else {
        el.style.width = `${Math.max(300, ow + dx)}px`
        el.style.height = `${Math.max(220, oh + dy)}px`
      }
    }
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up)
      document.body.classList.remove('float-dragging')
      el.style.opacity = ''
      if (mode === 'move' && out) {
        const ww = el.offsetWidth, hh = el.offsetHeight
        const nw = window.open(popoutUrl(`${path}${path.includes('?') ? '&' : '?'}${hud ? 'theme=hud' : ''}`), `hd-float-${w.key}`,
          `popup=yes,width=${ww},height=${hh},left=${Math.round(last.sx - 40)},top=${Math.round(last.sy - 20)},resizable=yes,scrollbars=yes`)
        if (nw) { nw.focus(); close(w.key); return }
      }
      patch(w.key, mode === 'move' ? { x: el.offsetLeft, y: el.offsetTop } : { w: el.offsetWidth, h: el.offsetHeight })
    }
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up)
  }

  // หน้าจริงของแอปในโหมดหน้าต่างเล็ก (ไม่มีเมนู) — หน้าจัดคอลัมน์ตามความกว้างของหน้าต่างเอง เหมือนเปิดบนมือถือ
  const hud = useHudOn()
  // หน้าในกรอบพาออกไปที่อื่น (เช่น ปิดงานแล้ว) → ปิดหน้าต่างนี้
  const frame = useRef<HTMLIFrameElement>(null)
  // ขนาดตัวอักษรตาม A−/A+ ของ HUD — iframe เป็น origin เดียวกัน จึงตั้ง zoom ให้หน้าข้างในได้ตรง ๆ
  const applyZoom = () => {
    const z = getComputedStyle(document.documentElement).getPropertyValue('--hud-zoom').trim() || '1'
    try { const d = frame.current?.contentDocument; if (d) d.documentElement.style.zoom = z } catch { /* ข้าม */ }
  }
  useEffect(() => {
    window.addEventListener('hd-hud-zoom', applyZoom)
    return () => window.removeEventListener('hd-hud-zoom', applyZoom)
  })
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.origin === window.location.origin && e.data?.type === 'hd-float-leave' && e.source === frame.current?.contentWindow) close(w.key)
    }
    window.addEventListener('message', on)
    return () => window.removeEventListener('message', on)
  }, [close, w.key])
  // ?v=<เวอร์ชัน> ก่อน # — กันเบราว์เซอร์ใช้หน้าเก่าจากแคชในหน้าต่างลอย (ส่วนหลัง # ไม่ช่วยล้างแคช)
  const src = `${popoutUrl(path).replace('#', `?v=${__APP_VERSION__}#`)}&float=1${hud ? '&theme=hud' : ''}`

  const [peek, setPeek] = useState<{ top: number; right: number; h: number } | null>(null)
  return (
    <div ref={box} onPointerDown={() => front(w.key)}
      className={`fixed flex flex-col rounded-xl border shadow-2xl overflow-hidden ${hud
        ? `bg-slate-950 ${top ? 'border-cyan-400/70 shadow-[0_0_24px_rgba(34,211,238,.35)]' : 'border-cyan-400/25'}`
        : `bg-white dark:bg-gray-900 ${top ? 'border-primary-500/60' : 'border-gray-200 dark:border-gray-700'}`}`}
      style={{ left: w.x, top: w.y, width: w.min ? 260 : w.w, height: w.min ? 'auto' : w.h }}>
      <div onPointerDown={e => drag(e, 'move')}
        className={`shrink-0 flex items-center gap-1.5 px-2.5 py-1.5 cursor-move select-none text-xs ${hud
          ? `bg-slate-900 font-mono tracking-wide border-b border-cyan-400/30 ${top ? 'text-cyan-100' : 'text-cyan-400/60'}`
          : top ? 'bg-primary-600 text-white' : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300'}`}>
        <Icon size={13} className="shrink-0" />
        <span className="opacity-80 shrink-0">{LABEL[w.kind]}</span>
        <span className="truncate font-medium flex-1" title={w.min ? undefined : w.title}
          onMouseEnter={e => { if (!w.min) return; const r = box.current?.getBoundingClientRect(); if (r && e.currentTarget.scrollWidth > e.currentTarget.clientWidth) setPeek({ top: r.top, right: window.innerWidth - r.left + 6, h: r.height }) }}
          onMouseLeave={() => setPeek(null)}>{w.title}</span>
        {peek && w.min && createPortal(
          <div className={`hd-float-peek fixed z-[10000] pointer-events-none flex items-center gap-1.5 rounded-xl border px-3 text-xs whitespace-nowrap shadow-xl ${hud ? 'bg-slate-950 text-cyan-100 border-cyan-400/60 font-mono shadow-[0_0_18px_rgba(34,211,238,.3)]' : 'bg-white dark:bg-gray-900 text-gray-700 dark:text-gray-200 border-gray-200 dark:border-gray-700'}`}
            style={{ top: peek.top, right: peek.right, height: peek.h, maxWidth: 'min(42rem, 70vw)' }}>
            <Icon size={13} className="shrink-0" /><span className="truncate">{w.title}</span>
          </div>, document.body)}
        <button type="button" title={w.min ? L('กางออก', 'Expand') : L('ย่อเก็บ', 'Minimize')} onClick={() => patch(w.key, { min: !w.min })} className="p-0.5 rounded hover:bg-black/15">{w.min ? <Maximize2 size={13} /> : <Minus size={13} />}</button>
        <button type="button" title={L('เปิดเต็มหน้า', 'Open full page')} onClick={() => { navigate(path); close(w.key) }} className="p-0.5 rounded hover:bg-black/15"><ExternalLink size={13} /></button>
        <button type="button" title={w.kind === 'clip' ? L('ปิด (เลิก Pin)', 'Close (unpin)') : L('ปิด', 'Close')} onClick={() => { close(w.key); if (w.kind === 'clip') unpinClip(w.id) }} className="p-0.5 rounded hover:bg-black/15"><X size={14} /></button>
      </div>
      {!w.min && <>
        <iframe ref={frame} src={src} title={w.title} onLoad={applyZoom} className={`flex-1 w-full border-0 ${hud ? 'bg-slate-950' : 'bg-white dark:bg-gray-950'}`} />
        <div onPointerDown={e => drag(e, 'size')} title={L('ลากเพื่อย่อ/ขยาย', 'Drag to resize')}
          className="absolute right-0 bottom-0 w-4 h-4 cursor-nwse-resize"
          style={{ background: 'linear-gradient(135deg, transparent 50%, rgba(148,163,184,.7) 50%)' }} />
      </>}
    </div>
  )
}

/** ชั้นหน้าต่างลอยทั้งหมด — วางไว้ครั้งเดียวใน layout หลัก */
export function FloatingWork() {
  const wins = useFloatStore(s => s.wins)
  const hydrate = useFloatStore(s => s.hydrate)
  const prof = useAppStore(s => s.user?.agentProfile)
  // ล็อกอินแล้ว → โหลดหน้าต่างที่เก็บไว้ของผู้ใช้คนนี้ (ครั้งเดียวต่อโปรไฟล์)
  useEffect(() => { hydrate(prof?.id, prof?.FloatJSON) }, [prof?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!wins.length) return null
  return (
    <div className="no-print fixed inset-0 z-[160] pointer-events-none">
      <style>{'.float-dragging iframe{pointer-events:none}.float-dragging{user-select:none}'}</style>
      {wins.map((w, i) => (
        <div key={w.key} className="pointer-events-auto"><Win w={w} top={i === wins.length - 1} /></div>
      ))}
    </div>
  )
}
