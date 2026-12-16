import { useRef } from 'react'
import { Routes, Route, useLocation, useNavigate } from 'react-router-dom'
import { X, Minus, Maximize2, ExternalLink, Ticket, AlertTriangle, ListChecks, PictureInPicture2 } from 'lucide-react'
import { useFloatStore, type FloatWin, type FloatKind } from '../../store/useFloatStore'
import TicketDetail from '../../pages/TicketDetail'
import IncidentDetail from '../../pages/IncidentDetail'
import ProjectDetail from '../../pages/ProjectDetail'

import { FloatContext, useInFloat } from '../../utils/floatContext'

const ICON: Record<FloatKind, typeof Ticket> = { ticket: Ticket, incident: AlertTriangle, task: ListChecks }
const LABEL: Record<FloatKind, string> = { ticket: 'Ticket', incident: 'Incident', task: 'Task' }

/** ปุ่มเปิดเป็นหน้าต่างลอย — ใส่ได้ทุกที่ที่มี Ticket / Incident / Task */
export function PopOutButton({ kind, id, title, projectId, size = 14, className = '' }: { kind: FloatKind; id: number; title: string; projectId?: number; size?: number; className?: string }) {
  const open = useFloatStore(s => s.open)
  if (useInFloat()) return null
  return (
    <button type="button" title="เปิดเป็นหน้าต่างลอย — ทำงานคู่กับหน้าอื่นได้"
      onClick={e => { e.preventDefault(); e.stopPropagation(); open({ kind, id, title, projectId }) }}
      className={`inline-flex items-center gap-1 p-1 rounded-md text-gray-400 hover:text-primary-600 hover:bg-gray-100 dark:hover:bg-gray-800 ${className}`}>
      <PictureInPicture2 size={size} />
    </button>
  )
}

function Win({ w, top }: { w: FloatWin; top: boolean }) {
  const { close, patch, front } = useFloatStore()
  const navigate = useNavigate()
  const location = useLocation()
  const box = useRef<HTMLDivElement>(null)
  const Icon = ICON[w.kind]
  const path = w.kind === 'ticket' ? `/tickets/${w.id}` : w.kind === 'incident' ? `/incidents/${w.id}` : `/projects/${w.projectId}`

  // ลากด้วยแถบหัว
  function dragStart(e: React.PointerEvent) {
    if ((e.target as HTMLElement).closest('button')) return
    front(w.key)
    const sx = e.clientX - w.x, sy = e.clientY - w.y
    const move = (ev: PointerEvent) => {
      const el = box.current
      if (!el) return
      el.style.left = `${Math.min(Math.max(0, ev.clientX - sx), window.innerWidth - 120)}px`
      el.style.top = `${Math.min(Math.max(0, ev.clientY - sy), window.innerHeight - 40)}px`
    }
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up)
      const el = box.current
      if (el) patch(w.key, { x: el.offsetLeft, y: el.offsetTop })
    }
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up)
  }
  // ย่อ/ขยายด้วยมุมขวาล่าง (CSS resize) — จำขนาดตอนปล่อยเมาส์
  const saveSize = () => { const el = box.current; if (el && !w.min) patch(w.key, { w: el.offsetWidth, h: el.offsetHeight }) }

  const loc = { pathname: path, search: '', hash: '', state: { from: location.pathname + location.search }, key: `float-${w.key}` }

  return (
    <div ref={box} onPointerDown={() => front(w.key)} onPointerUp={saveSize}
      className={`fixed flex flex-col rounded-xl border bg-white dark:bg-gray-900 shadow-2xl overflow-hidden ${top ? 'border-primary-500/60' : 'border-gray-200 dark:border-gray-700'}`}
      style={{ left: w.x, top: w.y, width: w.min ? 260 : w.w, height: w.min ? 'auto' : w.h, resize: w.min ? 'none' : 'both', minWidth: 260, minHeight: w.min ? 0 : 200 }}>
      <div onPointerDown={dragStart}
        className={`shrink-0 flex items-center gap-1.5 px-2.5 py-1.5 cursor-move select-none text-xs ${top ? 'bg-primary-600 text-white' : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300'}`}>
        <Icon size={13} className="shrink-0" />
        <span className="opacity-80 shrink-0">{LABEL[w.kind]}</span>
        <span className="truncate font-medium flex-1" title={w.title}>{w.title}</span>
        <button type="button" title={w.min ? 'กางออก' : 'ย่อเก็บ'} onClick={() => patch(w.key, { min: !w.min })} className="p-0.5 rounded hover:bg-black/15">{w.min ? <Maximize2 size={13} /> : <Minus size={13} />}</button>
        <button type="button" title="เปิดเต็มหน้า" onClick={() => { navigate(path); close(w.key) }} className="p-0.5 rounded hover:bg-black/15"><ExternalLink size={13} /></button>
        <button type="button" title="ปิด" onClick={() => close(w.key)} className="p-0.5 rounded hover:bg-black/15"><X size={14} /></button>
      </div>
      {!w.min && (
        // เนื้อหาย่อ 85% ให้กระชับ เห็นข้อมูลมากขึ้นในหน้าต่างเล็ก
        <div className="flex-1 min-h-0 overflow-y-auto" style={{ zoom: 0.85 }}>
          <FloatContext.Provider value={true}>
            <Routes location={loc}>
              <Route path="/tickets/:id" element={<TicketDetail />} />
              <Route path="/incidents/:id" element={<IncidentDetail />} />
              <Route path="/projects/:id" element={<div className="p-3"><ProjectDetail embedId={w.projectId} hudTab="tasks" /></div>} />
            </Routes>
          </FloatContext.Provider>
        </div>
      )}
    </div>
  )
}

/** ชั้นหน้าต่างลอยทั้งหมด — วางไว้ครั้งเดียวใน layout หลัก */
export function FloatingWork() {
  const wins = useFloatStore(s => s.wins)
  if (!wins.length) return null
  return (
    <div className="no-print fixed inset-0 z-[160] pointer-events-none">
      {wins.map((w, i) => (
        <div key={w.key} className="pointer-events-auto"><Win w={w} top={i === wins.length - 1} /></div>
      ))}
    </div>
  )
}
