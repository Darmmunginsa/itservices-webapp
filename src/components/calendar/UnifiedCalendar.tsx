import { useCallback, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  format, startOfMonth, endOfMonth, startOfWeek, endOfWeek, eachDayOfInterval,
  addMonths, subMonths, isSameMonth, isToday, differenceInCalendarDays,
} from 'date-fns'
import { th } from 'date-fns/locale'
import { ChevronLeft, ChevronRight, Plus, X, Video, MapPin, CalendarDays, Plane, Server, PartyPopper, Loader2, ListChecks } from 'lucide-react'
import { getCalendarRange, createCalendarEvent, type OutlookEvent } from '../../services/graph'
import { spGet } from '../../services/sharepoint'
import type { Holiday, LeaveRequest } from '../../types/common'
import type { Asset } from '../../types/asset'
import { useAppStore } from '../../store/useAppStore'
import { OutlookCalendar } from './OutlookCalendar'
import { CompanyCalendar } from './CompanyCalendar'

// ปฏิทินรวม — นัด Outlook + วันหยุด + วันลา + Asset/Certificate ครบกำหนด อยู่ในตารางเดียว
// ชิปด้านบนเปิด/ปิดแต่ละแหล่ง · คลิกวัน → รายการของวันนั้นด้านข้าง (หรือด้านล่างเมื่อจอแคบ)

type Src = 'meet' | 'holiday' | 'leave' | 'asset'
interface Ev { src: Src; date: string; title: string; time?: string; sub?: string; url?: string; tone?: string }

const SRC: Record<Src, { label: string; dot: string; chip: string; icon: typeof CalendarDays }> = {
  meet:    { label: 'นัดหมาย', dot: 'bg-sky-400',     chip: 'bg-sky-500/15 text-sky-600 dark:text-sky-300',             icon: CalendarDays },
  holiday: { label: 'วันหยุด', dot: 'bg-rose-400',    chip: 'bg-rose-500/15 text-rose-600 dark:text-rose-300',          icon: PartyPopper },
  leave:   { label: 'วันลา',   dot: 'bg-amber-400',   chip: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',       icon: Plane },
  asset:   { label: 'Asset / Cert', dot: 'bg-violet-400', chip: 'bg-violet-500/15 text-violet-600 dark:text-violet-300', icon: Server },
}
const ORDER: Src[] = ['holiday', 'leave', 'meet', 'asset']
const WD = ['จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส', 'อา']
const FKEY = 'ucalFilter'
const ymd = (d: Date) => format(d, 'yyyy-MM-dd')

export function UnifiedCalendar({ compact = false }: { compact?: boolean }) {
  const { addToast } = useAppStore()
  const [cursor, setCursor] = useState(() => new Date())
  const [sel, setSel] = useState(() => ymd(new Date()))
  const [on, setOn] = useState<Record<Src, boolean>>(() => {
    try { return { meet: true, holiday: true, leave: true, asset: true, ...JSON.parse(localStorage.getItem(FKEY) || '{}') } } catch { return { meet: true, holiday: true, leave: true, asset: true } }
  })
  const [meets, setMeets] = useState<OutlookEvent[]>([])
  const [holidays, setHolidays] = useState<Holiday[]>([])
  const [leaves, setLeaves] = useState<LeaveRequest[]>([])
  const [assets, setAssets] = useState<Asset[]>([])
  const [loading, setLoading] = useState(false)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const [tool, setTool] = useState<'task' | 'leave' | null>(null)
  const [quick, setQuick] = useState<{ title: string; start: string; end: string } | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => { localStorage.setItem(FKEY, JSON.stringify(on)) }, [on])

  const days = useMemo(() => eachDayOfInterval({
    start: startOfWeek(startOfMonth(cursor), { weekStartsOn: 1 }),
    end: endOfWeek(endOfMonth(cursor), { weekStartsOn: 1 }),
  }), [cursor])

  const loadMeets = useCallback(() => {
    setLoading(true)
    const e = new Date(days[days.length - 1]); e.setHours(23, 59, 59)
    getCalendarRange(days[0], e).then(setMeets).catch(() => setMeets([])).finally(() => setLoading(false))
  }, [days])
  // eslint-disable-next-line react-hooks/set-state-in-effect -- โหลดนัดใหม่ทุกครั้งที่เปลี่ยนเดือน
  useEffect(() => { loadMeets() }, [loadMeets])

  useEffect(() => {
    spGet<Holiday>('HD_Holidays').then(setHolidays).catch(() => {})
    spGet<LeaveRequest>('HD_LeaveRequests', "Status eq 'Approved'").then(setLeaves).catch(() => {})
    spGet<Asset>('IT_Assets', "Status ne 'Retired'", 'Id,Title,AssetCode,Category,Status,WarrantyDate,ExpiryDate', 'Title asc', 2000).then(setAssets).catch(() => {})
  }, [])

  const byDay = useMemo(() => {
    const m = new Map<string, Ev[]>()
    const add = (e: Ev) => { if (!on[e.src]) return; const a = m.get(e.date) ?? []; a.push(e); m.set(e.date, a) }
    for (const h of holidays) if (h.HolidayDate) add({ src: 'holiday', date: h.HolidayDate.slice(0, 10), title: h.Title, sub: `วันหยุด${h.HolidayType}` })
    for (const l of leaves) if (l.LeaveDate) add({ src: 'leave', date: l.LeaveDate.slice(0, 10), title: l.RequestedBy || l.Title, sub: l.LeaveType })
    for (const ev of meets) {
      const s = new Date(ev.start.dateTime + (ev.start.dateTime.endsWith('Z') ? '' : 'Z'))
      add({
        src: 'meet', date: ev.isAllDay ? ev.start.dateTime.slice(0, 10) : ymd(s), title: ev.subject || '(ไม่มีชื่อ)',
        time: ev.isAllDay ? 'ทั้งวัน' : format(s, 'HH:mm'), sub: ev.location?.displayName || undefined,
        url: ev.onlineMeeting?.joinUrl || ev.onlineMeetingUrl || undefined,
      })
    }
    const today = new Date()
    for (const a of assets) {
      for (const [raw, kind] of [[a.ExpiryDate, 'หมดอายุ'], [a.WarrantyDate, 'หมดประกัน']] as const) {
        if (!raw) continue
        const d = raw.slice(0, 10), left = differenceInCalendarDays(new Date(d), today)
        add({ src: 'asset', date: d, title: a.Title, sub: `${a.Category === 'Certificate' ? 'Certificate ' : ''}${kind}`, tone: left < 0 ? 'past' : left <= 30 ? 'hot' : undefined })
      }
    }
    for (const a of m.values()) a.sort((x, y) => ORDER.indexOf(x.src) - ORDER.indexOf(y.src) || (x.time ?? '').localeCompare(y.time ?? ''))
    return m
  }, [holidays, leaves, meets, assets, on])

  const selEvents = byDay.get(sel) ?? []
  const counts = useMemo(() => {
    const c: Record<Src, number> = { meet: 0, holiday: 0, leave: 0, asset: 0 }
    for (const [d, evs] of byDay) if (isSameMonth(new Date(d), cursor)) for (const e of evs) c[e.src]++
    return c
  }, [byDay, cursor])

  function openQuick() {
    setMenu(null)
    const d = sel || ymd(new Date())
    setQuick({ title: '', start: `${d}T09:00`, end: `${d}T10:00` })
  }
  async function saveQuick() {
    if (!quick?.title.trim()) return
    setSaving(true)
    try {
      await createCalendarEvent({ subject: quick.title.trim(), start: `${quick.start}:00`, end: `${quick.end}:00`, reminderMinutes: 15 })
      addToast('success', 'เพิ่มนัดใน Outlook แล้ว'); setQuick(null); loadMeets()
    } catch (e) { addToast('error', `เพิ่มนัดไม่สำเร็จ: ${(e as Error).message}`) } finally { setSaving(false) }
  }

  useEffect(() => {
    if (!menu) return
    const k = (e: KeyboardEvent) => {
      const c = e.key.toLowerCase()
      if (c === 'escape') setMenu(null)
      else if (c === 'n') openQuick()
      else if (c === 't') { setMenu(null); setTool('task') }
      else if (c === 'l') { setMenu(null); setTool('leave') }
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  })

  const maxChips = compact ? 2 : 3

  return (
    <div className={`ucal flex ${compact ? 'flex-col' : 'flex-col xl:flex-row'} gap-3 text-sm`}>
      {/* ── ตารางเดือน ── */}
      <div className="flex-1 min-w-0 space-y-2">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => setCursor(d => subMonths(d, 1))} className="ucal-btn p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800"><ChevronLeft size={16} /></button>
            <h3 className="min-w-[9rem] text-center font-semibold text-gray-900 dark:text-gray-100">{format(cursor, 'LLLL yyyy', { locale: th })}</h3>
            <button type="button" onClick={() => setCursor(d => addMonths(d, 1))} className="ucal-btn p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800"><ChevronRight size={16} /></button>
          </div>
          <button type="button" onClick={() => { setCursor(new Date()); setSel(ymd(new Date())) }}
            className="ucal-chip rounded-full border border-amber-400 text-amber-600 dark:text-amber-300 px-2.5 py-0.5 text-xs hover:bg-amber-500/10">วันนี้</button>
          {loading && <Loader2 size={14} className="animate-spin text-gray-400" />}
        </div>

        {/* ชิปกรองแหล่งข้อมูล */}
        <div className="flex flex-wrap gap-1.5">
          {ORDER.map(s => {
            const C = SRC[s], Icon = C.icon
            return (
              <button key={s} type="button" onClick={() => setOn(o => ({ ...o, [s]: !o[s] }))}
                className={`ucal-chip flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition ${on[s] ? 'border-transparent ' + C.chip : 'border-gray-200 dark:border-gray-700 text-gray-400 line-through opacity-60'}`}>
                <Icon size={12} /> {C.label}{on[s] && counts[s] > 0 && <span className="tabular-nums opacity-70">{counts[s]}</span>}
              </button>
            )
          })}
        </div>

        <div className="ucal-grid rounded-2xl border border-gray-200 dark:border-gray-800 overflow-hidden">
          <div className="grid grid-cols-7 text-[11px] text-gray-400 bg-gray-50 dark:bg-gray-900/60">
            {WD.map((w, i) => <div key={w} className={`py-1.5 text-center ${i >= 5 ? 'text-rose-400' : ''}`}>{w}</div>)}
          </div>
          <div className="grid grid-cols-7">
            {days.map(d => {
              const k = ymd(d), evs = byDay.get(k) ?? [], inM = isSameMonth(d, cursor), isSel = k === sel
              const hol = evs.some(e => e.src === 'holiday')
              return (
                <div key={k} role="button" tabIndex={0} onClick={() => setSel(k)} onKeyDown={e => e.key === 'Enter' && setSel(k)}
                  className={`ucal-cell group relative cursor-pointer text-left border-t border-l border-gray-100 dark:border-gray-800 p-1 ${compact ? 'min-h-[3.6rem]' : 'min-h-[5.5rem]'} transition-colors
                    ${!inM ? 'opacity-35' : ''} ${hol ? 'bg-rose-500/[.06]' : ''} ${isSel ? 'ucal-sel bg-amber-500/10 ring-2 ring-inset ring-amber-400' : 'hover:bg-gray-50 dark:hover:bg-gray-800/50'}`}>
                  <span className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-xs ${isToday(d) ? 'bg-amber-500 text-white font-bold' : hol || d.getDay() === 0 || d.getDay() === 6 ? 'text-rose-500' : 'text-gray-700 dark:text-gray-200'}`}>{d.getDate()}</span>
                  <button type="button" title="เพิ่มรายการวันนี้"
                    onClick={e => { e.stopPropagation(); setSel(k); const r = e.currentTarget.getBoundingClientRect(); setMenu({ x: r.left, y: r.bottom + 6 }) }}
                    className="ucal-plus absolute top-1 right-1 w-5 h-5 grid place-items-center rounded-md opacity-0 group-hover:opacity-100 focus:opacity-100 transition bg-amber-500 text-white hover:scale-110"><Plus size={12} /></button>
                  <div className="mt-0.5 space-y-0.5">
                    {evs.slice(0, maxChips).map((e, i) => (
                      <div key={i} className={`truncate rounded px-1 text-[10px] leading-4 ${SRC[e.src].chip} ${e.tone === 'hot' ? 'ring-1 ring-red-400' : ''}`}>
                        {e.time && e.time !== 'ทั้งวัน' && <span className="opacity-70 mr-0.5">{e.time}</span>}{e.title}
                      </div>
                    ))}
                    {evs.length > maxChips && (
                      <div className="flex items-center gap-0.5 px-0.5">
                        {evs.slice(maxChips, maxChips + 5).map((e, i) => <span key={i} className={`w-1.5 h-1.5 rounded-full ${SRC[e.src].dot}`} />)}
                        <span className="text-[10px] text-gray-400 ml-0.5">+{evs.length - maxChips}</span>
                      </div>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </div>

      {/* ── รายการของวันที่เลือก ── */}
      <aside className={`ucal-agenda ${compact ? '' : 'xl:w-80'} shrink-0 rounded-2xl border border-gray-200 dark:border-gray-800 p-3 space-y-2`}>
        <div className="flex items-baseline justify-between">
          <p className="font-semibold text-gray-900 dark:text-gray-100">{format(new Date(sel), 'EEEE d MMMM', { locale: th })}</p>
          <button type="button" onClick={openQuick} className="text-xs text-amber-600 dark:text-amber-300 hover:underline">+ นัดวันนี้</button>
        </div>
        {selEvents.length === 0
          ? <p className="text-xs text-gray-400 py-6 text-center">ว่าง ไม่มีรายการ</p>
          : <ul className="space-y-1.5">
              {selEvents.map((e, i) => {
                const C = SRC[e.src], Icon = C.icon
                return (
                  <li key={i} className="ucal-item flex gap-2 rounded-xl border border-gray-100 dark:border-gray-800 p-2">
                    <span className={`mt-0.5 w-1 rounded-full ${C.dot}`} />
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-medium text-gray-900 dark:text-gray-100 break-words">{e.title}</p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-gray-400">
                        <span className="flex items-center gap-1"><Icon size={11} /> {e.time ?? C.label}</span>
                        {e.sub && <span className="flex items-center gap-1">{e.src === 'meet' && <MapPin size={10} />}{e.sub}</span>}
                        {e.tone === 'hot' && <span className="text-red-500">ใกล้ครบกำหนด</span>}
                      </p>
                    </div>
                    {e.url && <a href={e.url} target="_blank" rel="noreferrer" title="เข้าประชุม" className="self-center rounded-lg bg-sky-500 text-white p-1.5 hover:bg-sky-600"><Video size={13} /></a>}
                  </li>
                )
              })}
            </ul>}
      </aside>

      {menu && createPortal(
              <>
                <div className="fixed inset-0 z-[9999]" onClick={() => setMenu(null)} />
                <div className="ucal-add fixed z-[10000] w-[19rem] p-3" style={{ left: Math.max(8, Math.min(menu.x, window.innerWidth - 312)), top: Math.min(menu.y, window.innerHeight - 250) }}>
                  <span className="ucal-add-c tl" /><span className="ucal-add-c tr" /><span className="ucal-add-c bl" /><span className="ucal-add-c br" />
                  <div className="ucal-add-scan" />
                  <p className="relative mb-2 flex items-center justify-between font-mono text-[10px] tracking-[.25em] text-cyan-400/80">
                    <span>// NEW ENTRY</span><span className="text-cyan-400/50">{format(new Date(sel), 'dd.MM.yy')}</span>
                  </p>
                  <div className="relative space-y-1.5">
                    {([
                      { k: 'N', icon: CalendarDays, t: 'นัดหมาย', d: 'ส่งเข้า Outlook · เตือน 15 นาที', c: '56,189,248', go: openQuick },
                      { k: 'T', icon: ListChecks, t: 'Task + นัด', d: 'สร้างงานในโครงการพร้อมนัด', c: '52,211,153', go: () => { setMenu(null); setTool('task') } },
                      { k: 'L', icon: Plane, t: 'ขอลา / วันหยุด', d: 'ส่งอนุมัติผ่านอีเมล', c: '251,191,36', go: () => { setMenu(null); setTool('leave') } },
                    ] as const).map((o, i) => (
                      <button key={o.k} type="button" onClick={o.go} style={{ '--c': o.c, animationDelay: `${i * 60}ms` } as React.CSSProperties}
                        className="ucal-add-item group w-full flex items-center gap-3 rounded-lg px-2.5 py-2 text-left">
                        <span className="ucal-add-ic grid place-items-center w-9 h-9 rounded-md shrink-0"><o.icon size={17} /></span>
                        <span className="flex-1 min-w-0">
                          <span className="block text-[13px] font-semibold">{o.t}</span>
                          <span className="block text-[10px] opacity-60 truncate">{o.d}</span>
                        </span>
                        <kbd className="ucal-add-k font-mono text-[10px] rounded px-1.5 py-0.5">{o.k}</kbd>
                      </button>
                    ))}
                  </div>
                </div>
              </>
            , document.body)}

      {/* นัดด่วน */}
      {quick && createPortal(
        <div className="fixed inset-0 z-[10000] bg-black/40 flex items-center justify-center p-4" onClick={() => setQuick(null)}>
          <div onClick={e => e.stopPropagation()} className="ucal-pop w-full max-w-sm rounded-2xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 shadow-2xl p-4 space-y-3 text-xs">
            <div className="flex items-center justify-between"><p className="font-semibold text-sm">📅 นัดหมายใหม่ (Outlook)</p><button type="button" onClick={() => setQuick(null)}><X size={16} /></button></div>
            <input autoFocus value={quick.title} onChange={e => setQuick({ ...quick, title: e.target.value })} onKeyDown={e => e.key === 'Enter' && saveQuick()}
              placeholder="ชื่อนัด" className="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-3 py-2 text-sm" />
            <div className="grid grid-cols-2 gap-2">
              <label>เริ่ม<input type="datetime-local" value={quick.start} onChange={e => setQuick({ ...quick, start: e.target.value })} className="mt-0.5 w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2 py-1.5" /></label>
              <label>จบ<input type="datetime-local" value={quick.end} onChange={e => setQuick({ ...quick, end: e.target.value })} className="mt-0.5 w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent px-2 py-1.5" /></label>
            </div>
            <button type="button" disabled={saving || !quick.title.trim()} onClick={saveQuick}
              className="w-full rounded-lg bg-amber-500 hover:bg-amber-600 text-white py-2 font-semibold disabled:opacity-50">{saving ? 'กำลังบันทึก…' : 'เพิ่มนัด (เตือนก่อน 15 นาที)'}</button>
          </div>
        </div>, document.body)}

      {/* เครื่องมือเดิม (Task+นัด / ขอลา) เปิดเป็นหน้าต่าง */}
      {tool && createPortal(
        <div className="fixed inset-0 z-[10000] bg-black/40 flex items-center justify-center p-4" onClick={() => { setTool(null); loadMeets() }}>
          <div onClick={e => e.stopPropagation()} className="ucal-pop w-full max-w-md max-h-[85vh] overflow-y-auto rounded-2xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 shadow-2xl p-4">
            <div className="flex items-center justify-between mb-2"><p className="font-semibold text-sm">{tool === 'task' ? '✅ Task + นัด' : '🏖 ขอลา / วันหยุด'}</p><button type="button" onClick={() => { setTool(null); loadMeets() }}><X size={16} /></button></div>
            {tool === 'task' ? <OutlookCalendar /> : <CompanyCalendar />}
          </div>
        </div>, document.body)}
    </div>
  )
}
