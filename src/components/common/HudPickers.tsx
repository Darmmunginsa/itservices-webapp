import { useState } from 'react'
import { uiLocale } from '../../utils/dateUtils'
import { createPortal } from 'react-dom'
import { CalendarDays, Clock, ChevronLeft, ChevronRight } from 'lucide-react'
import { L } from '../../i18n/labels'

// ตัวเลือกวัน / เวลาแบบ HUD — แทน <input type="date|time"> ของเบราว์เซอร์ (ปฏิทินเดิมหน้าตาไม่เข้ากับระบบ)
// ค่าเข้า-ออกเป็นสตริงรูปแบบเดียวกับ input เดิม: 'yyyy-MM-dd' และ 'HH:mm'

const pad = (n: number) => String(n).padStart(2, '0')
const toYmd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const WD_TH = ['จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส', 'อา']
const WD_EN = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']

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

/** ปฏิทินเดือนแบบฝัง — ใช้ทั้งในป๊อปอัปเลือกวัน กล่องตั้งเตือน และการเลือกวันลาหลายวัน */
export function HudCalendar({ selected, onPick, min, marks, holidays }: {
  selected: Set<string>; onPick: (v: string, e: React.MouseEvent) => void; min?: string
  /** วันที่มีจุดแดงกำกับ เช่น วันครบกำหนด */
  marks?: Set<string>; holidays?: Set<string>
}) {
  const [view, setView] = useState(() => {
    const f = [...selected].sort()[0]
    const d = f ? new Date(f) : new Date()
    return new Date(d.getFullYear(), d.getMonth(), 1)
  })
  const today = toYmd(new Date())
  const first = (view.getDay() + 6) % 7
  const n = new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate()
  const cells: (number | null)[] = [...Array(first).fill(null), ...Array.from({ length: n }, (_, i) => i + 1)]
  const key = (d: number) => `${view.getFullYear()}-${pad(view.getMonth() + 1)}-${pad(d)}`
  const shift = (m: number) => setView(new Date(view.getFullYear(), view.getMonth() + m, 1))
  return (
    <div className="hpk-cal">
      <div className="flex items-center justify-between mb-2">
        <button type="button" onClick={() => shift(-1)} className="hpk-nav p-1 rounded"><ChevronLeft size={15} /></button>
        <span className="hpk-title font-semibold text-sm">{view.toLocaleDateString(uiLocale(), { month: 'long', year: 'numeric' })}</span>
        <button type="button" onClick={() => shift(1)} className="hpk-nav p-1 rounded"><ChevronRight size={15} /></button>
      </div>
      <div className="grid grid-cols-7 gap-0.5 text-center">
        {(L('th', 'en') === 'en' ? WD_EN : WD_TH).map((w, i) => <span key={w} className={`py-1 text-[10px] ${i >= 5 ? 'text-rose-400' : 'hpk-dim'}`}>{w}</span>)}
        {cells.map((d, i) => {
          if (!d) return <span key={`e${i}`} />
          const v = key(d), off = !!min && v < min, on = selected.has(v)
          const wk = i % 7 >= 5 || holidays?.has(v)
          return (
            <button key={v} type="button" disabled={off} onClick={e => onPick(v, e)} title={holidays?.has(v) ? L('วันหยุด', 'Holiday') : undefined}
              className={`hpk-day relative h-8 rounded text-xs ${on ? 'on' : ''} ${v === today ? 'today' : ''} ${off ? 'off' : ''} ${wk && !on ? 'wk' : ''}`}>
              {d}
              {marks?.has(v) && <span className="absolute bottom-0.5 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-rose-500" />}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/** เลือกหลายวัน — คลิกสลับทีละวัน, Shift+คลิกเลือกเป็นช่วง (ข้ามเสาร์-อาทิตย์และวันหยุด) */
export function HudMultiDate({ value, onChange, min, holidays }: { value: Set<string>; onChange: (v: Set<string>) => void; min?: string; holidays?: Set<string> }) {
  const [anchor, setAnchor] = useState<string | null>(null)
  function pick(v: string, e: React.MouseEvent) {
    const next = new Set(value)
    if (e.shiftKey && anchor) {
      const [a, b] = [anchor, v].sort()
      for (const d = new Date(a); toYmd(d) <= b; d.setDate(d.getDate() + 1)) {
        const y = toYmd(d), dow = d.getDay()
        if (dow !== 0 && dow !== 6 && !holidays?.has(y) && (!min || y >= min)) next.add(y)
      }
    } else if (next.has(v)) next.delete(v)
    else next.add(v)
    setAnchor(v); onChange(next)
  }
  const list = [...value].sort()
  return (
    <div className="hpk-multi rounded-md border p-2.5 space-y-2">
      <HudCalendar selected={value} onPick={pick} min={min} holidays={holidays} />
      <p className="hpk-dim text-[10px]">{L('คลิกเพื่อเลือก/ยกเลิกทีละวัน · ', 'Click to toggle a day · ')}<b>{L('Shift+คลิก', 'Shift+click')}</b>{L(' เลือกเป็นช่วง (ข้ามเสาร์-อาทิตย์และวันหยุดให้)', ' selects a range (skips weekends and holidays)')}</p>
      {list.length > 0 && (
        <div className="flex flex-wrap items-center gap-1">
          {list.map(d => (
            <button key={d} type="button" onClick={() => { const n = new Set(value); n.delete(d); onChange(n) }} title={L('เอาออก', 'Remove')}
              className="hpk-chip rounded px-1.5 py-0.5 text-[11px]">{new Date(d).toLocaleDateString(uiLocale(), { weekday: 'short', day: 'numeric', month: 'short' })} ×</button>
          ))}
          <button type="button" onClick={() => onChange(new Set())} className="ml-auto text-[11px] text-rose-400 hover:underline">{L('ล้างทั้งหมด', 'Clear all')}</button>
        </div>
      )}
    </div>
  )
}

const fieldCls = 'hpk-field w-full flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-left text-sm'

export function HudDate({ value, onChange, min, placeholder, className = '' }: { value: string; onChange: (v: string) => void; min?: string; placeholder?: string; className?: string }) {
  const [pos, setPos] = useState<Pos | null>(null)
  const label = value ? new Date(value).toLocaleDateString(uiLocale(), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : (placeholder ?? L('เลือกวัน', 'Pick a date'))
  const pick = (v: string) => { onChange(v); setPos(null) }
  const jump = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return toYmd(d) }
  return (
    <>
      <button type="button" className={`${fieldCls} ${className}`} onClick={e => setPos(place(e.currentTarget, 280, 330))}>
        <CalendarDays size={14} className="hpk-ic shrink-0" /><span className={value ? '' : 'opacity-50'}>{label}</span>
      </button>
      {pos && (
        <Pop pos={pos} w={280} onClose={() => setPos(null)}>
          <HudCalendar selected={new Set(value ? [value] : [])} onPick={v => pick(v)} min={min} />
          <div className="flex gap-1.5 mt-2.5">
            {([[L('วันนี้', 'Today'), 0], [L('พรุ่งนี้', 'Tomorrow'), 1], [L('+7 วัน', '+7 days'), 7]] as const).map(([n, o]) => {
              const v = jump(o)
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

/** ตารางเลือกเวลาแบบฝัง */
export function HudTimeGrid({ value, onChange, onDone }: { value: string; onChange: (v: string) => void; onDone?: () => void }) {
  const [h, m] = (value || '09:00').split(':').map(Number)
  const set = (hh: number, mm: number) => onChange(`${pad(hh)}:${pad(mm)}`)
  return (
    <div>
      <p className="hpk-dim text-[10px] font-mono tracking-widest mb-1">{L('ชั่วโมง', 'HOUR')}</p>
      <div className="grid grid-cols-7 gap-1">
        {HOURS.map(x => <button key={x} type="button" onClick={() => set(x, m || 0)} className={`hpk-day h-7 rounded text-xs font-mono ${x === h ? 'on' : ''}`}>{pad(x)}</button>)}
      </div>
      <p className="hpk-dim text-[10px] font-mono tracking-widest mt-2.5 mb-1">{L('นาที', 'MINUTE')}</p>
      <div className="grid grid-cols-4 gap-1">
        {MINS.map(x => <button key={x} type="button" onClick={() => { set(h || 9, x); onDone?.() }} className={`hpk-day h-7 rounded text-xs font-mono ${x === m ? 'on' : ''}`}>:{pad(x)}</button>)}
      </div>
      <input type="time" value={value} onChange={e => e.target.value && onChange(e.target.value)} className="hpk-in mt-2.5 w-full rounded border px-2 py-1 text-xs font-mono" title={L('พิมพ์เวลาเอง', 'Type a time')} />
    </div>
  )
}

export function HudTime({ value, onChange, className = '' }: { value: string; onChange: (v: string) => void; className?: string }) {
  const [pos, setPos] = useState<Pos | null>(null)
  return (
    <>
      <button type="button" className={`${fieldCls} ${className}`} onClick={e => setPos(place(e.currentTarget, 236, 250))}>
        <Clock size={14} className="hpk-ic shrink-0" /><span className="font-mono tabular-nums">{value || '--:--'}</span>
      </button>
      {pos && (
        <Pop pos={pos} w={236} onClose={() => setPos(null)}>
          <HudTimeGrid value={value} onChange={onChange} onDone={() => setPos(null)} />
        </Pop>
      )}
    </>
  )
}
