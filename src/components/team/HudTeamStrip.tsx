import { useEffect, useMemo, useRef, useState } from 'react'
import { spGet } from '../../services/sharepoint'
import { getSchedule } from '../../services/graph'
import { activeSlotAt, endOfDay, getLeavesAround, getSlotsForDay, startOfDay } from '../../services/teamStatus'
import { leaveSlotsForDay, type LeaveLike } from '../../utils/teamStatusAuto'
import { PersonPhoto, isPhotoFile } from '../common/PersonPhoto'
import { openTeamFloat } from '../../utils/teamFloat'
import { useAppStore } from '../../store/useAppStore'
import { L } from '../../i18n/labels'
import type { AgentProfile } from '../../types/common'
import { STATUS_META, type StatusType, type TeamStatusSlot } from '../../types/teamStatus'

type AgentRow = AgentProfile & { AttachmentFiles?: { FileName: string }[]; ShowInTeamStatus?: boolean }
type Busy = { email: string; title: string; start: string; end: string }


const hhmm = (iso: string) => { const d = new Date(iso); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }
const MAX = 5

// แถบรูปทีมบนหัว HUD — จุดสีบอกสถานะ ชี้แล้วเห็นรายละเอียด กดเปิดหน้าต่างลอยสถานะทีม
export function HudTeamStrip() {
  const me = (useAppStore(s => s.user?.email) ?? '').toLowerCase()
  const [agents, setAgents] = useState<AgentRow[]>([])
  const [slots, setSlots] = useState<TeamStatusSlot[]>([])
  const [leaves, setLeaves] = useState<LeaveLike[]>([])
  const [cal, setCal] = useState<Busy[]>([])
  const [now, setNow] = useState(() => new Date())
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null)
  const closeT = useRef<number | undefined>(undefined)

  useEffect(() => {
    const shown = (r: AgentRow[]) => setAgents(r.filter(a => a.EmailText && a.ShowInTeamStatus !== false))
    spGet<AgentRow>('HD_AgentProfiles', undefined, '*,AttachmentFiles/FileName', 'Title asc', 500, 'AttachmentFiles')
      .then(shown)
      .catch(() => spGet<AgentRow>('HD_AgentProfiles', undefined, '*', 'Title asc', 500).then(shown).catch(() => {}))
  }, [])

  useEffect(() => {
    const load = () => {
      const d = new Date()
      setNow(d)
      getSlotsForDay(d).then(setSlots).catch(() => {})
      getLeavesAround(d).then(setLeaves).catch(() => {})
    }
    load()
    const t = setInterval(load, 60_000)
    return () => clearInterval(t)
  }, [])

  useEffect(() => {
    const emails = agents.map(a => a.EmailText)
    if (!emails.length) return
    let alive = true
    const load = () => {
      const d = new Date()
      getSchedule(emails, startOfDay(d), endOfDay(d)).then(map => {
        if (!alive) return
        const out: Busy[] = []
        for (const [email, items] of Object.entries(map))
          for (const it of items) out.push({ email: email.toLowerCase(), title: it.subject || L('ประชุม (Outlook)', 'Meeting (Outlook)'), start: it.start, end: it.end })
        setCal(out)
      }).catch(() => {})
    }
    load()
    const t = setInterval(load, 5 * 60_000)
    return () => { alive = false; clearInterval(t) }
  }, [agents])

  const members = useMemo(() => {
    const all = [...slots, ...leaveSlotsForDay(leaves, now)]
    const t = now.getTime()
    return agents.map(a => {
      const k = a.EmailText.toLowerCase()
      const slot = activeSlotAt(all.filter(s => (s.UserEmail ?? '').toLowerCase() === k), now)
      const busy = cal.find(c => c.email === k && new Date(c.start).getTime() <= t && new Date(c.end).getTime() > t) ?? null
      const status: StatusType = slot?.StatusType ?? (busy ? 'Meeting' : 'Available')
      return { a, k, slot, busy, status }
    }).sort((x, y) => {
      if (x.k === me) return -1
      if (y.k === me) return 1
      const fx = STATUS_META[x.status].free ? 1 : 0, fy = STATUS_META[y.status].free ? 1 : 0
      return fx - fy || x.a.Title.localeCompare(y.a.Title, 'th')
    })
  }, [agents, slots, leaves, cal, now, me])

  if (!members.length) return null
  const shown = members.slice(0, MAX)
  const more = members.length - shown.length
  const free = members.filter(m => STATUS_META[m.status].free).length
  const show = (el: HTMLElement) => { window.clearTimeout(closeT.current); const r = el.getBoundingClientRect(); setPos({ x: r.left + r.width / 2, y: r.bottom }) }
  const hide = () => { window.clearTimeout(closeT.current); closeT.current = window.setTimeout(() => setPos(null), 180) }
  const W = 560

  return (
    <>
      <button type="button" onClick={openTeamFloat} onMouseEnter={e => show(e.currentTarget)} onMouseLeave={hide}
        className="flex items-center gap-1.5 rounded-md border border-cyan-400/30 bg-slate-900/80 px-1.5 py-1 hover:border-cyan-300/70">
        <span className="font-mono text-[10px] text-cyan-300 px-0.5 tabular-nums">{free}/{members.length}</span>
        <span className="flex -space-x-2">
          {shown.map(m => (
            <span key={m.k} className="relative rounded-full ring-2 ring-slate-900">
              <PersonPhoto itemId={m.a.id} fileName={m.a.AttachmentFiles?.find(f => isPhotoFile(f.FileName))?.FileName} name={m.a.Title} size={22} />
              <span className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full ring-1 ring-slate-900" style={{ background: STATUS_META[m.status].color }} />
            </span>
          ))}
          {more > 0 && <span className="w-[22px] h-[22px] rounded-full ring-2 ring-slate-900 bg-slate-700 text-[9px] text-cyan-200 font-mono flex items-center justify-center">+{more}</span>}
        </span>
      </button>
      {pos && (
        <div className="fixed z-[10000] hd-done-peek" onMouseEnter={() => window.clearTimeout(closeT.current)} onMouseLeave={hide}
          style={{ left: Math.min(Math.max(8, pos.x - W / 2), window.innerWidth - W - 8), top: pos.y + 6, width: W }}>
          <div className="rounded-xl border border-cyan-400/40 bg-slate-950/95 shadow-[0_0_24px_rgba(34,211,238,.25)] p-3 text-xs text-slate-200">
            <div className="flex items-center gap-2 mb-2 font-mono text-[11px] text-cyan-300">
              <span>{L('สถานะทีม', 'Team status')}</span>
              <span className="text-slate-400">· {L('ว่าง', 'Available')} {free}/{members.length}</span>
              <button type="button" onClick={() => { setPos(null); openTeamFloat() }} className="ml-auto px-2 py-0.5 rounded border border-cyan-400/40 hover:text-white hover:border-cyan-300">
                {L('เปิดไทม์ไลน์ / ตั้งสถานะ', 'Timeline / set status')}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1.5 max-h-[60vh] overflow-y-auto pr-1">
              {members.map(m => (
                <div key={m.k} className="flex items-center gap-2 rounded-lg px-2 py-1.5 bg-slate-900/70 border border-slate-800">
                  <span className="relative shrink-0">
                    <PersonPhoto itemId={m.a.id} fileName={m.a.AttachmentFiles?.find(f => isPhotoFile(f.FileName))?.FileName} name={m.a.Title} size={30} />
                    <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-slate-950" style={{ background: STATUS_META[m.status].color }} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold text-white truncate">{m.a.Title}</span>
                      <span className="ml-auto shrink-0 text-[10px] px-1.5 rounded" style={{ color: STATUS_META[m.status].color, background: `${STATUS_META[m.status].color}22` }}>{STATUS_META[m.status].label}</span>
                    </div>
                    <div className="text-[10px] text-slate-400 truncate">
                      {m.slot ? <>{m.slot.Note || m.slot.Title} · {L('ถึง', 'until')} {hhmm(m.slot.EndTime)}</>
                        : m.busy ? <>📅 {m.busy.title} · {hhmm(m.busy.start)}–{hhmm(m.busy.end)}</>
                        : (m.a.SupportGroup || '\u00a0')}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  )
}
