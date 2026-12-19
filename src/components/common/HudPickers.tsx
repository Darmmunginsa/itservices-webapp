import { useState } from 'react'
import { createPortal } from 'react-dom'
import { CalendarDays, Clock, ChevronLeft, ChevronRight } from 'lucide-react'

// ตัวเลือกวัน / เวลาแบบ HUD — แทน <input type="date|time"> ของเบราว์เซอร์ (ปฏิทินเดิมหน้าตาไม่เข้ากับระบบ)
// ค่าเข้า-ออกเป็นสตริงรูปแบบเดียวกับ input เดิม: 'yyyy-MM-dd' และ 'HH:mm'

const pad = (n: number) => String(n).padStart(2, '0')
const toYmd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const WD = ['จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส', 'อา']

type Pos = { left: number; top: number }
function place(el: HTMLElement, w: number, h: number): Pos {
  const r = el.getBoundingClientRect()
  const top = r.bottom + 6 + h > window.innerHeight ? Math.max(8, r.top - h - 6) : r.bottom + 6
  return { left: Math.max(8, Math.min(r.left, window.innerWidth - w - 8)), top }
}

function Pop({ pos, w, onClose, children }: { pos: Pos; w: number; onClose: () => void; children: React.ReactNode }) {
  return createPortal(
    <div className="fixed inset-0 z-[10001]" onClick={onClose}>
      <div onClick={e => e.stopPropagation()} style={{ left: pos.left, top: pos.top, width: w }} className="hpk-pop absolute p-3">
        <span className="hpk-c tl" /><span className="hpk-c br" />
        {children}
      </div>
    </div>, document.body)
}

const fieldCls = 'hpk-field w-full flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-left text-sm'

export function HudDate({ value, onChange, min, placeholder = 'เลือกวัน', className = '' }: { value: string; onChange: (v: string) => void; min?: string; placeholder?: string; className?: string }) {
  const [pos, setPos] = useState<Pos | null>(null)
  const [view, setView] = useState(() => { const d = value ? new Date(value) : new Date(); return new Date(d.getFullYear(), d.getMonth(), 1) })
  const today = toYmd(new Date())
  const label = value ? new Date(value).toLocaleDateString('th-TH', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : placeholder
  const first = (view.getDay() + 6) % 7
  const days = new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate()
  const cells: (number | null)[] = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)]
  const k = (d: number) => `${view.getFullYear()}-${pad(view.getMonth() + 1)}-${pad(d)}`
  const shift = (n: number) => setView(new Date(view.getFullYear(), view.getMonth() + n, 1))
  const pick = (v: string) => { onChange(v); setPos(null) }
  const jump = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return toYmd(d) }
  return (
    <>
      <button type="button" className={`${fieldCls} ${className}`}
        onClick={e => { if (value) { const d = new Date(value); setView(new Date(d.getFullYear(), d.getMonth(), 1)) } setPos(place(e.currentTarget, 280, 330)) }}>
        <CalendarDays size={14} className="hpk-ic shrink-0" /><span className={value ? '' : 'opacity-50'}>{label}</span>
      </button>
      {pos && (
        <Pop pos={pos} w={280} onClose={() => setPos(null)}>
          <div className="flex items-center justify-between mb-2">
            <button type="button" onClick={() => shift(-1)} className="hpk-nav p-1 rounded"><ChevronLeft size={15} /></button>
            <span className="hpk-title font-semibold text-sm">{view.toLocaleDateString('th-TH', { month: 'long', year: 'numeric' })}</span>
            <button type="button" onClick={() => shift(1)} className="hpk-nav p-1 rounded"><ChevronRight size={15} /></button>
          </div>
          <div className="grid grid-cols-7 gap-0.5 text-center">
            {WD.map((w, i) => <span key={w} className={`py-1 text-[10px] ${i >= 5 ? 'text-rose-400' : 'hpk-dim'}`}>{w}</span>)}
            {cells.map((d, i) => {
              if (!d) return <span key={`e${i}`} />
              const v = k(d), off = !!min && v < min
              return (
                <button key={v} type="button" disabled={off} onClick={() => pick(v)}
                  className={`hpk-day h-8 rounded text-xs ${v === value ? 'on' : ''} ${v === today ? 'today' : ''} ${off ? 'off' : ''}`}>{d}</button>
              )
            })}
          </div>
          <div className="flex gap-1.5 mt-2.5">
            {[['วันนี้', 0], ['พรุ่งนี้', 1], ['+7 วัน', 7]].map(([n, o]) => {
              const v = jump(o as number)
              return <button key={n} type="button" disabled={!!min && v < min} onClick={() => pick(v)} className="hpk-chip flex-1 rounded px-2 py-1 text-[11px]">{n}</button>
            })}
          </div>
        </Pop>
      )}
    </>
  )
}

const HOURS = Array.from({ length: 14 }, (_, i) => i + 7)   // 07–20
const MINS = [0, 15, 30, 45]

export function HudTime({ value, onChange, className = '' }: { value: string; onChange: (v: string) => void; className?: string }) {
  const [pos, setPos] = useState<Pos | null>(null)
  const [h, m] = (value || '09:00').split(':').map(Number)
  const set = (hh: number, mm: number) => onChange(`${pad(hh)}:${pad(mm)}`)
  return (
    <>
      <button type="button" className={`${fieldCls} ${className}`} onClick={e => setPos(place(e.currentTarget, 236, 250))}>
        <Clock size={14} className="hpk-ic shrink-0" /><span className="font-mono tabular-nums">{value || '--:--'}</span>
      </button>
      {pos && (
        <Pop pos={pos} w={236} onClose={() => setPos(null)}>
          <p className="hpk-dim text-[10px] font-mono tracking-widest mb-1">HOUR</p>
          <div className="grid grid-cols-7 gap-1">
            {HOURS.map(x => <button key={x} type="button" onClick={() => set(x, m || 0)} className={`hpk-day h-7 rounded text-xs font-mono ${x === h ? 'on' : ''}`}>{pad(x)}</button>)}
          </div>
          <p className="hpk-dim text-[10px] font-mono tracking-widest mt-2.5 mb-1">MINUTE</p>
          <div className="grid grid-cols-4 gap-1">
            {MINS.map(x => <button key={x} type="button" onClick={() => { set(h || 9, x); setPos(null) }} className={`hpk-day h-7 rounded text-xs font-mono ${x === m ? 'on' : ''}`}>:{pad(x)}</button>)}
          </div>
          <input type="time" value={value} onChange={e => e.target.value && onChange(e.target.value)} className="hpk-in mt-2.5 w-full rounded border px-2 py-1 text-xs font-mono" title="พิมพ์เวลาเอง" />
        </Pop>
      )}
    </>
  )
}
