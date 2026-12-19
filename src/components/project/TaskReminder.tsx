import { useState } from 'react'
import { uiLocale } from '../../utils/dateUtils'
import { HudCalendar, HudTime } from '../common/HudPickers'
import { createPortal } from 'react-dom'
import { BellRing, Bell } from 'lucide-react'
import { createCalendarEvent, rescheduleCalendarEvent, deleteCalendarEvent } from '../../services/graph'
import { useAppStore } from '../../store/useAppStore'

// ปุ่มกระดิ่งบน Task → สร้างนัดใน Outlook Calendar ของตัวเอง (มีเด้งเตือน) แล้วเลื่อน/ยกเลิกได้ตลอด
// จำว่า Task ไหนผูกกับนัดไหนไว้ในเครื่อง (localStorage) — นัดจริงอยู่ใน Outlook ลากเลื่อนที่นั่นก็ได้
const KEY = 'taskReminders'
type Rec = { id: string; at: string; rem: number }
const load = (): Record<string, Rec> => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') } catch { return {} } }
const save = (m: Record<string, Rec>) => localStorage.setItem(KEY, JSON.stringify(m))
const REMS: [number, string][] = [[0, 'ตอนถึงเวลา'], [5, '5 นาที'], [15, '15 นาที'], [30, '30 นาที'], [60, '1 ชม.'], [1440, '1 วัน']]
const pad = (n: number) => String(n).padStart(2, '0')
const local = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`

function defaultAt(due?: string) {
  const d = due ? new Date(due) : new Date(Date.now() + 86400000)
  d.setHours(9, 0, 0, 0)
  if (d.getTime() < Date.now()) { const n = new Date(Date.now() + 3600000); n.setMinutes(0, 0, 0); return local(n) }
  return local(d)
}

export function TaskReminder({ taskId, title, due, projectName, storeKey, dueLabel = 'วันครบกำหนด', leadDays = 0, kindLabel = 'Task' }: {
  taskId: number; title: string; due?: string; projectName?: string
  /** ใช้ key อื่นแทน taskId เช่น 'cert-12' เพื่อไม่ชนกับ Task */
  storeKey?: string; dueLabel?: string
  /** ตั้งเวลาเริ่มต้นก่อนวันครบกำหนดกี่วัน (Certificate = 30) */
  leadDays?: number; kindLabel?: string
}) {
  const key = storeKey ?? String(taskId)
  const leadDue = due && leadDays ? new Date(new Date(due).getTime() - leadDays * 86400000).toISOString() : due
  const { addToast } = useAppStore()
  const [rec, setRec] = useState<Rec | undefined>(() => load()[key])
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null)
  const [at, setAt] = useState('')
  const [rem, setRem] = useState(15)
  const [busy, setBusy] = useState(false)

  function open(e: React.MouseEvent) {
    e.stopPropagation()
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    setAt(rec ? rec.at : defaultAt(leadDue)); setRem(rec ? rec.rem : 15)
    setPos({ top: r.bottom + 4, right: window.innerWidth - r.right })
  }
  function put(next?: Rec) {
    const m = load(); if (next) m[key] = next; else delete m[key]
    save(m); setRec(next)
  }
  async function submit() {
    if (!at) return
    setBusy(true)
    const start = `${at}:00`
    const endD = new Date(at); endD.setMinutes(endD.getMinutes() + 30)
    const end = `${local(endD)}:00`
    try {
      if (rec && await rescheduleCalendarEvent(rec.id, start, end, rem)) {
        put({ ...rec, at, rem }); addToast('success', 'เลื่อนนัดใน Calendar แล้ว')
      } else {
        const ev = await createCalendarEvent({
          subject: `🔔 ${title}`, start, end, reminderMinutes: rem, showAs: 'free',
          body: `${kindLabel}: ${title}${due && kindLabel !== 'Task' ? `\n${dueLabel}: ${new Date(due).toLocaleDateString(uiLocale())}` : ''}${projectName ? `\nโครงการ: ${projectName}` : ''}\n${window.location.href}`,
        })
        put({ id: ev.id, at, rem }); addToast('success', 'เพิ่มเข้า Calendar แล้ว')
      }
      setPos(null)
    } catch (err) {
      addToast('error', `เพิ่มเข้า Calendar ไม่สำเร็จ: ${(err as Error).message}`)
    } finally { setBusy(false) }
  }
  async function cancel() {
    if (!rec) return
    setBusy(true)
    try { await deleteCalendarEvent(rec.id) } catch { /* ลบไปแล้วใน Outlook */ }
    put(undefined); setBusy(false); setPos(null); addToast('success', 'ยกเลิกการเตือนแล้ว')
  }

  const label = rec ? new Date(rec.at).toLocaleString(uiLocale(), { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''
  return (
    <>
      <button type="button" onClick={open} title={rec ? `เตือน ${label} — คลิกเพื่อเลื่อน` : 'ตั้งเตือนเข้า Calendar'}
        className={`flex-shrink-0 flex items-center gap-1 rounded px-1 py-0.5 text-[11px] ${rec ? 'text-amber-500 hover:bg-amber-500/10' : 'text-gray-300 dark:text-gray-600 hover:text-primary-500 hover:bg-gray-100 dark:hover:bg-gray-800'}`}>
        {rec ? <BellRing size={13} /> : <Bell size={13} />}
        {rec && <span>{label}</span>}
      </button>
      {pos && createPortal(
        <div className="fixed inset-0 z-[10000]" onClick={e => { e.stopPropagation(); setPos(null) }}>
          <div onClick={e => e.stopPropagation()} style={{ top: Math.min(pos.top, window.innerHeight - 520), right: pos.right }}
            className="hpk-pop absolute w-[300px] p-4 space-y-3 text-xs">
            <span className="hpk-c tl" /><span className="hpk-c br" />
            <div className="flex items-center justify-between gap-2">
              <p className="hpk-title font-mono tracking-wider text-[13px] flex items-center gap-1.5"><BellRing size={14} /> {rec ? 'RESCHEDULE' : 'REMIND'}</p>
              <span className="hpk-chip rounded px-2 py-0.5 font-mono">{at ? new Date(at).toLocaleString(uiLocale(), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—'}</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {quick(due, dueLabel, leadDays).map(q => (
                <button key={q.n} type="button" onClick={() => setAt(q.v)} className={`hpk-day rounded px-2.5 py-1 ${at === q.v ? 'on' : 'hpk-chip'}`}>{q.n}</button>
              ))}
            </div>
            <HudCalendar key={at.slice(0, 7)} selected={new Set([at.slice(0, 10)])} onPick={d => setAt(`${d}T${at.slice(11) || '09:00'}`)}
              min={local(new Date()).slice(0, 10)} marks={due ? new Set([local(new Date(due)).slice(0, 10)]) : undefined} />
            <div>
              <p className="hpk-dim mb-1 font-mono text-[10px] tracking-widest">TIME</p>
              <div className="flex items-center gap-1.5">
                {['09:00', '13:00', '16:00'].map(t => (
                  <button key={t} type="button" onClick={() => setAt(`${at.slice(0, 10)}T${t}`)} className={`hpk-day rounded px-2 py-1 font-mono ${at.slice(11) === t ? 'on' : 'hpk-chip'}`}>{t}</button>
                ))}
                <HudTime value={at.slice(11)} onChange={v => setAt(`${at.slice(0, 10)}T${v}`)} className="flex-1 min-w-0 py-1" />
              </div>
            </div>
            <div>
              <p className="hpk-dim mb-1 font-mono text-[10px] tracking-widest">ALERT BEFORE</p>
              <div className="flex flex-wrap gap-1">
                {REMS.map(([v, n]) => (
                  <button key={v} type="button" onClick={() => setRem(v)} className={`hpk-day rounded px-2 py-1 ${rem === v ? 'on' : 'hpk-chip'}`}>{n}</button>
                ))}
              </div>
            </div>
            <div className="flex gap-2 pt-1">
              <button type="button" disabled={busy || !at} onClick={submit} className="hpk-go flex-1 rounded py-2 font-bold disabled:opacity-40">{busy ? '…' : rec ? 'เลื่อนนัด' : 'เพิ่มเข้า Calendar'}</button>
              {rec && <button type="button" disabled={busy} onClick={cancel} className="rounded border border-rose-400/60 text-rose-300 px-3 py-2 hover:bg-rose-500/15">ยกเลิก</button>}
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  )
}

function quick(due?: string, dueLabel = 'วันครบกำหนด', leadDays = 0) {
  const at = (d: Date, h: number) => { const x = new Date(d); x.setHours(h, 0, 0, 0); return local(x) }
  const now = new Date()
  const inHour = new Date(now.getTime() + 3600000); inHour.setMinutes(inHour.getMinutes() < 30 ? 30 : 60, 0, 0)
  const tmr = new Date(now); tmr.setDate(tmr.getDate() + 1)
  const mon = new Date(now); mon.setDate(mon.getDate() + ((8 - mon.getDay()) % 7 || 7))
  const list = [
    { n: 'อีก 1 ชม.', v: local(inHour) },
    ...(now.getHours() < 15 ? [{ n: 'บ่ายนี้', v: at(now, 16) }] : []),
    { n: 'พรุ่งนี้เช้า', v: at(tmr, 9) },
    { n: 'จันทร์หน้า', v: at(mon, 9) },
  ]
  if (due) {
    const d = new Date(due)
    if (!isNaN(+d)) {
      for (const n of leadDays ? [leadDays, 7] : []) { const x = new Date(d.getTime() - n * 86400000); if (x > now) list.push({ n: `ก่อน ${n} วัน`, v: at(x, 9) }) }
      list.push({ n: dueLabel, v: at(d, 9) })
    }
  }
  return list
}

