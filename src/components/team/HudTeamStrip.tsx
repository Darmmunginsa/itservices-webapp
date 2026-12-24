import { useEffect, useMemo, useState } from 'react'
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
const MAX = 10

// แถบรูปทีมบนหัว HUD — จุดสีบอกสถานะ ชี้แล้วเห็นรายละเอียด กดเปิดหน้าต่างลอยสถานะทีม
export function HudTeamStrip() {
  const me = (useAppStore(s => s.user?.email) ?? '').toLowerCase()
  const [agents, setAgents] = useState<AgentRow[]>([])
  const [slots, setSlots] = useState<TeamStatusSlot[]>([])
  const [leaves, setLeaves] = useState<LeaveLike[]>([])
  const [cal, setCal] = useState<Busy[]>([])
  const [now, setNow] = useState(() => new Date())
  const [hover, setHover] = useState<{ email: string; x: number; y: number } | null>(null)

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
  const h = hover ? members.find(m => m.k === hover.email) : null

  return (
    <div className="flex items-center gap-1.5 rounded-md border border-cyan-400/30 bg-slate-900/80 px-1.5 py-1" onMouseLeave={() => setHover(null)}>
      <button type="button" onClick={openTeamFloat} className="font-mono text-[10px] text-cyan-300 hover:text-white px-1 tabular-nums" title={L('เปิดสถานะทีม', 'Open team status')}>
        {free}/{members.length}
      </button>
      <div className="flex -space-x-1.5">
        {shown.map(m => (
          <button key={m.k} type="button" onClick={openTeamFloat}
            onMouseEnter={e => { const r = e.currentTarget.getBoundingClientRect(); setHover({ email: m.k, x: r.left + r.width / 2, y: r.bottom }) }}
            className="relative rounded-full ring-2 ring-slate-900 hover:z-10 hover:scale-110 transition-transform">
            <PersonPhoto itemId={m.a.id} fileName={m.a.AttachmentFiles?.find(f => isPhotoFile(f.FileName))?.FileName} name={m.a.Title} size={24} />
            <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-slate-900" style={{ background: STATUS_META[m.status].color }} />
          </button>
        ))}
        {more > 0 && (
          <button type="button" onClick={openTeamFloat} className="w-6 h-6 rounded-full ring-2 ring-slate-900 bg-slate-700 text-[10px] text-cyan-200 font-mono">+{more}</button>
        )}
      </div>
      {h && hover && (
        <div className="fixed z-[10000] pointer-events-none hd-done-peek" style={{ left: Math.max(8, hover.x - 130), top: hover.y + 8, width: 260 }}>
          <div className="rounded-lg border border-cyan-400/40 bg-slate-950/95 shadow-[0_0_18px_rgba(34,211,238,.25)] p-2.5 text-xs text-slate-200">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full" style={{ background: STATUS_META[h.status].color }} />
              <span className="font-semibold text-white truncate">{h.a.Title}</span>
              <span className="ml-auto text-[10px] px-1.5 py-0.5 rounded" style={{ color: STATUS_META[h.status].color, background: `${STATUS_META[h.status].color}22` }}>{STATUS_META[h.status].label}</span>
            </div>
            {h.a.SupportGroup && <div className="text-[10px] text-slate-400 mt-0.5">{h.a.SupportGroup}</div>}
            {h.slot && (
              <div className="mt-1.5 text-slate-300">
                {h.slot.Note || STATUS_META[h.status].label}
                <span className="text-slate-500"> · {L('ถึง', 'until')} {hhmm(h.slot.EndTime)}</span>
              </div>
            )}
            {!h.slot && h.busy && (
              <div className="mt-1.5 text-slate-300">📅 {h.busy.title}<span className="text-slate-500"> · {hhmm(h.busy.start)}–{hhmm(h.busy.end)}</span></div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
