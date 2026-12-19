import { useState } from 'react'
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

export function TaskReminder({ taskId, title, due, projectName }: { taskId: number; title: string; due?: string; projectName?: string }) {
  const { addToast } = useAppStore()
  const [rec, setRec] = useState<Rec | undefined>(() => load()[taskId])
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null)
  const [at, setAt] = useState('')
  const [rem, setRem] = useState(15)
  const [busy, setBusy] = useState(false)

  function open(e: React.MouseEvent) {
    e.stopPropagation()
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    setAt(rec ? rec.at : defaultAt(due)); setRem(rec ? rec.rem : 15)
    setPos({ top: r.bottom + 4, right: window.innerWidth - r.right })
  }
  function put(next?: Rec) {
    const m = load(); if (next) m[taskId] = next; else delete m[taskId]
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
          body: `Task: ${title}${projectName ? `\nโครงการ: ${projectName}` : ''}\n${window.location.href}`,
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

  const label = rec ? new Date(rec.at).toLocaleString('th-TH', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''
  return (
    <>
      <button type="button" onClick={open} title={rec ? `เตือน ${label} — คลิกเพื่อเลื่อน` : 'ตั้งเตือนเข้า Calendar'}
        className={`flex-shrink-0 flex items-center gap-1 rounded px-1 py-0.5 text-[11px] ${rec ? 'text-amber-500 hover:bg-amber-500/10' : 'text-gray-300 dark:text-gray-600 hover:text-primary-500 hover:bg-gray-100 dark:hover:bg-gray-800'}`}>
        {rec ? <BellRing size={13} /> : <Bell size={13} />}
        {rec && <span>{label}</span>}
      </button>
      {pos && createPortal(
        <div className="fixed inset-0 z-[10000]" onClick={e => { e.stopPropagation(); setPos(null) }}>
          <div onClick={e => e.stopPropagation()} style={{ top: pos.top, right: pos.right }}
            className="hd-reminder-pop absolute w-64 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 shadow-xl p-3 space-y-2 text-xs text-gray-700 dark:text-gray-200">
            <p className="font-semibold flex items-center gap-1"><BellRing size={13} className="text-amber-500" /> {rec ? 'เลื่อนการเตือน' : 'เตือนเข้า Calendar'}</p>
            <label className="block">เวลา
              <input type="datetime-local" value={at} onChange={e => setAt(e.target.value)}
                className="mt-0.5 w-full rounded border border-gray-300 dark:border-gray-700 bg-transparent px-2 py-1" />
            </label>
            <label className="block">เด้งเตือนก่อน
              <select value={rem} onChange={e => setRem(Number(e.target.value))}
                className="mt-0.5 w-full rounded border border-gray-300 dark:border-gray-700 bg-transparent px-2 py-1 dark:[&>option]:bg-gray-900">
                {REMS.map(([v, n]) => <option key={v} value={v}>{n}</option>)}
              </select>
            </label>
            <div className="flex gap-2 pt-1">
              <button type="button" disabled={busy || !at} onClick={submit}
                className="flex-1 rounded bg-primary-600 text-white py-1.5 hover:bg-primary-700 disabled:opacity-50">{busy ? '…' : rec ? 'เลื่อน' : 'เพิ่มเข้า Calendar'}</button>
              {rec && <button type="button" disabled={busy} onClick={cancel}
                className="rounded border border-red-300 text-red-500 px-2 py-1.5 hover:bg-red-50 dark:hover:bg-red-500/10">ยกเลิก</button>}
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  )
}
