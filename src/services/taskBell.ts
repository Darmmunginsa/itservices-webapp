import { getBellEvents, deleteCalendarEvent } from './graph'

// กระดิ่งของ Task ↔ นัด "🔔 …" ใน Outlook — ใช้ร่วมกันระหว่างปุ่มกระดิ่ง และตอนลบ Task
const KEY = 'taskReminders'
type Rec = { id: string; at: string; rem: number }
const load = (): Record<string, Rec> => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') } catch { return {} } }
const pad = (n: number) => String(n).padStart(2, '0')
const day = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

/** หานัดของ Task: ชื่อตรงกัน · หรือเป็นรอบของนัดซ้ำ (ชื่อ Task = "ชื่อนัด · รอบ" และวันนัด = กำหนดส่ง) */
export function matchBell<E extends { subject: string; at: string }>(evs: E[], title: string, due?: string): E | undefined {
  const t = title.trim()
  const dueDay = due ? day(new Date(due)) : ''
  const sub = (e: E) => e.subject.replace(/^🔔\s*/, '').trim()
  return evs.find(e => sub(e) === t && (!dueDay || !t.includes(' · ') || e.at.slice(0, 10) === dueDay))
    ?? (dueDay ? evs.find(e => t.startsWith(`${sub(e)} · `) && e.at.slice(0, 10) === dueDay) : undefined)
}

/** ลบ Task แล้ว → ลบนัดเตือนของ Task นั้นใน Outlook ด้วย (นัดซ้ำ = ลบเฉพาะรอบนั้น) · คืน true ถ้าลบได้ */
export async function removeTaskBell(taskId: number, title: string, due?: string): Promise<boolean> {
  const m = load()
  let id: string | undefined = m[String(taskId)]?.id
  if (!id) id = matchBell(await getBellEvents(true), title, due)?.id
  if (!id) return false
  try { await deleteCalendarEvent(id) } catch { return false }
  delete m[String(taskId)]; localStorage.setItem(KEY, JSON.stringify(m))
  void getBellEvents(true)
  return true
}
