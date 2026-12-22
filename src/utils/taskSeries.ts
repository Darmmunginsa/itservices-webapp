import { L } from '../i18n/labels'
import { uiLocale } from './dateUtils'

/** งานซ้ำตามรอบ — สร้าง Task แยกให้ทุกรอบล่วงหน้า */
export type Repeat = 'none' | 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'yearly'

export const repeatOptions = (): [Repeat, string][] => [
  ['none', L('ไม่ซ้ำ', 'Does not repeat')],
  ['daily', L('ทุกวัน', 'Daily')],
  ['weekly', L('ทุกสัปดาห์', 'Weekly')],
  ['monthly', L('ทุกเดือน', 'Monthly')],
  ['quarterly', L('ทุกไตรมาส', 'Quarterly')],
  ['yearly', L('ทุกปี', 'Yearly')],
]

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** วันที่ของรอบที่ i (0 = รอบแรก) — เลื่อนเดือนแล้วไม่ล้นเดือน (31 ม.ค. → 28/29 ก.พ.) */
export function nthDate(base: string, rep: Repeat, i: number): string {
  const [y, m, d] = base.split('-').map(Number)
  if (rep === 'daily' || rep === 'weekly') return ymd(new Date(y, m - 1, d + i * (rep === 'daily' ? 1 : 7)))
  const addM = rep === 'monthly' ? i : rep === 'quarterly' ? i * 3 : rep === 'yearly' ? i * 12 : 0
  const last = new Date(y, m - 1 + addM + 1, 0).getDate()
  return ymd(new Date(y, m - 1 + addM, Math.min(d, last)))
}

/** ป้ายของรอบ — ต่อท้ายชื่อ Task เช่น "ม.ค. 2027", "Q1 2027" */
export function periodLabel(date: string, rep: Repeat): string {
  const t = new Date(`${date}T00:00:00`)
  if (rep === 'monthly') return t.toLocaleDateString(uiLocale(), { month: 'short', year: 'numeric' })
  if (rep === 'quarterly') return `Q${Math.floor(t.getMonth() / 3) + 1} ${t.toLocaleDateString(uiLocale(), { year: 'numeric' })}`
  if (rep === 'yearly') return t.toLocaleDateString(uiLocale(), { year: 'numeric' })
  return t.toLocaleDateString(uiLocale(), { day: 'numeric', month: 'short', year: 'numeric' })
}

/** วันที่ทุกรอบ — ตามจำนวนครั้ง หรือจนถึงวันสิ้นสุด (สูงสุด 60 รอบ) */
export function seriesDates(base: string, rep: Repeat, count: number, until?: string): string[] {
  if (rep === 'none' || !base) return [base]
  const out: string[] = []
  for (let i = 0; i < 60; i++) {
    const d = nthDate(base, rep, i)
    if (until ? d > until : i >= count) break
    out.push(d)
  }
  return out.length ? out : [base]
}
