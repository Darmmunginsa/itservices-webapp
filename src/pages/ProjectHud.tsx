import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useFloatStore } from '../store/useFloatStore'
import { uiLocale } from '../utils/dateUtils'
import { L } from '../i18n/labels'
import { HudSound } from '../components/common/HudSound'
import { UnifiedCalendar } from '../components/calendar/UnifiedCalendar'
import { ScratchBoard } from '../components/project/ScratchBoard'
import { CalendarDays } from 'lucide-react'
import { openSearch } from '../utils/searchPalette'
import { HudTeamStrip } from '../components/team/HudTeamStrip'
import { useSearchParams, useLocation, Routes, Route } from 'react-router-dom'
import {
  LayoutDashboard, MessageSquare, ClipboardList, ListChecks, Ticket, StickyNote, Pin, AlertTriangle, Link2, BookOpen,
  Radio, Monitor, Paperclip, Users, Theater, ChevronLeft, ChevronRight, X, Minimize2, Expand, Search, type LucideIcon,
} from 'lucide-react'
import { spGet } from '../services/sharepoint'
import { useAppStore } from '../store/useAppStore'
import { ProjectIcon } from '../components/common/ProjectIcon'
import ProjectDetail, { type HudTab, type HudCounts } from './ProjectDetail'
import TicketDetail from './TicketDetail'
import IncidentDetail from './IncidentDetail'
import Submit from './Submit'
import MyWork from './MyWork'
import { HudOpenContext } from '../utils/hudNav'
import { NotificationBell } from '../components/layout/NotificationBell'
import { RulerButton } from '../components/common/ReadingRuler'
import { accentStyle, accentRgb } from '../utils/projectAccent'
import { ProfileMenu } from '../components/layout/ProfileMenu'
import '../styles/hud.css'

// 'mywork' = งานของฉัน (ทุกโครงการ) ทำได้ในพื้นที่ทำงานเดียวกัน ไม่ใช่เครื่องมือของโครงการ
type Tool = HudTab | 'mywork' | 'calendar' | 'team'   // clips = กระดานจดส่วนตัว ไม่ต้องเลือกโครงการ
import References from './References'

// ลิงก์ภายในที่เปิดซ้อนในพื้นที่ทำงานได้ — ที่เหลือ (เช่นกลับหน้าโครงการ) แค่ปิดแผงซ้อน ไม่ออกจาก HUD
const PEEK = [/^\/tickets\/\d+/, /^\/incidents\/\d+/, /^\/submit(\?|$)/, /^\/references(\?|$)/]
import type { Project, Task, ProjectIncident } from '../types/project'

// ── Project HUD — พื้นที่ทำงานโครงการสไตล์ Jarvis ──
// กลาง = หน้ารายละเอียดโครงการของจริง (แก้ไขได้ครบ) · ซ้าย/ขวา = เครื่องมือของโครงการ · ล่าง = การ์ดโครงการเลื่อนซ้ายขวา
// สิทธิ์เห็นโครงการเหมือนหน้า "โครงการ" (Boss/Admin เห็นทุกโครงการ คนอื่นเห็นที่ตัวเองสร้างหรือถูก Invite)

type T = Pick<Task, 'id' | 'ProjectID' | 'IsCompleted' | 'DueDate'>
type I = Pick<ProjectIncident, 'id' | 'ProjectID' | 'Severity' | 'Status'>
type Health = 'ok' | 'warn' | 'crit'

const DAY = 86_400_000
const ACTIVE = ['Planning', 'Active', 'On Hold']
const COLOR: Record<Health, string> = { ok: '#22d3ee', warn: '#fbbf24', crit: '#f43f5e' }
const LABEL: Record<Health, string> = { ok: 'NOMINAL', warn: 'AT RISK', crit: 'CRITICAL' }

const LEFT: { key: Tool; label: string; en: string; icon: LucideIcon }[] = [
  { key: 'mywork', label: 'งานของฉัน', en: 'My Work', icon: ClipboardList },
  { key: 'calendar', label: 'ปฏิทิน', en: 'Calendar', icon: CalendarDays },
  { key: 'overview', label: 'ภาพรวม', en: 'Overview', icon: LayoutDashboard },
  { key: 'tasks', label: 'Tasks', en: 'Tasks', icon: ListChecks },
  { key: 'tickets', label: 'Tickets', en: 'Tickets', icon: Ticket },
  { key: 'incidents', label: 'Incidents', en: 'Incidents', icon: AlertTriangle },
  { key: 'notes', label: 'Notes', en: 'Notes', icon: StickyNote },
  { key: 'links', label: 'ลิงก์', en: 'Links', icon: Link2 },
]
const RIGHT: { key: Tool; label: string; en: string; icon: LucideIcon }[] = [
  { key: 'comments', label: 'ความคิดเห็น', en: 'Comments', icon: MessageSquare },
  { key: 'refs', label: 'อ้างอิง', en: 'References', icon: BookOpen },
  { key: 'monitor', label: 'Monitor', en: 'Monitor', icon: Radio },
  { key: 'assets', label: 'อุปกรณ์', en: 'Assets', icon: Monitor },
  { key: 'files', label: 'ไฟล์แนบ', en: 'Attachments', icon: Paperclip },
  { key: 'customers', label: 'ลูกค้า', en: 'Customers', icon: Users },
  { key: 'roles', label: 'บทบาท', en: 'Roles', icon: Theater },
  // เครื่องมือส่วนตัว (ไม่ผูกโครงการ) — เปิดเป็นหน้าต่างลอย
  { key: 'clips', label: 'กระดานจด', en: 'Clipboard', icon: Pin },
]

// กระดานจด = หน้าต่างลอย ติดไปทุกหน้าเหมือน Ticket
const openBoard = () => useFloatStore.getState().open({ kind: 'board', id: 0, title: L('กระดานจด', 'Clipboard') })

function Ring({ value, size = 64, stroke = 5, color = '#22d3ee', children }: { value: number; size?: number; stroke?: number; color?: string; children?: React.ReactNode }) {
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const v = Math.max(0, Math.min(100, value))
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(34,211,238,.12)" strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - v / 100)}
          style={{ transition: 'stroke-dashoffset 1.2s ease', filter: `drop-shadow(0 0 4px ${color})` }} />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">{children}</div>
    </div>
  )
}

function Rail({ items, active, counts, onPick, side }: { items: typeof LEFT; active: Tool; counts: HudCounts; onPick: (k: Tool) => void; side: 'l' | 'r' }) {
  return (
    <nav className="shrink-0 flex lg:flex-col gap-2 overflow-x-auto lg:overflow-y-auto lg:overflow-x-visible py-1.5 px-1.5 -mx-1.5">
      {items.map(({ key, label: th, en, icon: Icon }) => {
        const label = L(th, en)
        const on = active === key
        const n = key === 'mywork' || key === 'calendar' || key === 'clips' || key === 'team' ? 0 : counts[key]
        return (
          <button key={key} type="button" onClick={() => onPick(key)} title={label}
            className={`hud-tool group relative flex lg:flex-col items-center gap-2 lg:gap-1 shrink-0 rounded-md border px-3 py-2 lg:w-[84px] lg:py-3 transition
              ${on ? 'border-cyan-300 bg-cyan-400/15 text-cyan-100' : 'border-cyan-400/20 bg-slate-900/60 text-cyan-300/70 hover:text-cyan-100 hover:border-cyan-400/50'}`}
            style={on ? { boxShadow: '0 0 14px rgba(34,211,238,.45), inset 0 0 12px rgba(34,211,238,.2)' } : undefined}>
            {on && <span className={`hidden lg:block absolute top-2 bottom-2 w-0.5 bg-cyan-300 ${side === 'l' ? '-right-[9px]' : '-left-[9px]'}`} style={{ boxShadow: '0 0 8px #22d3ee' }} />}
            {key === 'mywork' && <span className="hidden lg:block absolute -bottom-[5px] left-1 right-1 h-px bg-cyan-400/30" />}
            <Icon size={18} className={key === 'mywork' ? 'text-amber-300' : ''} />
            <span className="text-[10px] tracking-wider whitespace-nowrap">{label}</span>
            {(() => {
              if (!n) return null
              // งาน (Tasks / Tickets / Incidents) ค้าง = ป้ายเหลืองอำพัน · มีเลยกำหนด/ระดับสูง = แดงกะพริบ · อย่างอื่น = ฟ้า
              const work = key === 'tasks' || key === 'tickets' || key === 'incidents'
              const lateN = work ? counts[`${key}Late` as keyof HudCounts] ?? 0 : 0
              const cls = !work ? 'bg-cyan-400 text-slate-950' : lateN ? 'bg-rose-500 text-white' : 'bg-amber-400 text-slate-950'
              const tip = !work ? '' : lateN ? L(`ค้าง ${n} · ${key === 'incidents' ? 'ระดับสูง' : 'เลยกำหนด'} ${lateN}`, `${n} open · ${key === 'incidents' ? 'high severity' : 'overdue'} ${lateN}`) : L(`ค้าง ${n}`, `${n} open`)
              return <span title={tip} className={`absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold flex items-center justify-center ${cls}`}
                style={lateN ? { boxShadow: '0 0 8px #f43f5e' } : work ? { boxShadow: '0 0 6px rgba(251,191,36,.7)' } : undefined}>
                {lateN > 0 && <span className="absolute inset-0 rounded-full bg-rose-500 animate-ping opacity-60" />}
                <span className="relative">{n}</span>
              </span>
            })()}
          </button>
        )
      })}
    </nav>
  )
}

export default function ProjectHud({ toolbar }: { toolbar?: React.ReactNode } = {}) {
  const { user } = useAppStore()
  const [params, setParams] = useSearchParams()
  // จำโครงการ / เครื่องมือ / คำค้นไว้ — กดเมนูข้างไปหน้าอื่นแล้วกลับมา (URL ไม่มี ?p=) จะอยู่ที่เดิม
  useEffect(() => {
    if (params.get('p') || params.get('tool')) return
    try {
      const s = JSON.parse(sessionStorage.getItem('hudState') || '{}') as { p?: string; tool?: string }
      if (s.p || s.tool) setParams(prev => { const n = new URLSearchParams(prev); if (s.p) n.set('p', s.p); if (s.tool) n.set('tool', s.tool); return n }, { replace: true })
    } catch { /* ignore */ }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const p = params.get('p'), t = params.get('tool')
    if (p || t) sessionStorage.setItem('hudState', JSON.stringify({ p: p ?? undefined, tool: t ?? undefined }))
  }, [params])
  const [projects, setProjects] = useState<Project[]>([])
  const [tasks, setTasks] = useState<T[]>([])
  const [incidents, setIncidents] = useState<I[]>([])
  const [mine, setMine] = useState<Set<number> | null>(null)
  const [now, setNow] = useState(() => new Date())
  const [synced, setSynced] = useState<Date | null>(null)
  const [counts, setCounts] = useState<HudCounts>({})
  const strip = useRef<HTMLDivElement>(null)
  const root = useRef<HTMLDivElement>(null)
  // เต็มจอ 100%: ขยายทับเมนูข้าง + ขอ Fullscreen ของเบราว์เซอร์ (กด Esc หรือปุ่มเดิมเพื่อออก)
  const [full, setFull] = useState(false)
  useEffect(() => {
    const sync = () => setFull(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])
  function toggleFull() {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
    else document.documentElement.requestFullscreen().then(() => setFull(true)).catch(() => setFull(f => !f))
  }
  // ป๊อปอัป (Modal) ลอยนอกพื้นที่ทำงาน — ติดธงที่ body ให้มันใช้ธีม HUD ระหว่างอยู่หน้านี้
  useEffect(() => { document.body.classList.add('hud-on'); return () => document.body.classList.remove('hud-on') }, [])
  // ขนาดตัวอักษรของพื้นที่ทำงาน (ย่อ/ขยายทั้งเนื้อหา) — จำไว้ในเครื่อง
  const ZOOMS = [0.7, 0.8, 0.9, 1, 1.1, 1.25]
  const [zoom, setZoom] = useState(() => { const z = Number(localStorage.getItem('hudZoom')); return ZOOMS.includes(z) ? z : 1 })
  const stepZoom = (d: number) => setZoom(z => { const n = ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, ZOOMS.indexOf(z) + d))]; localStorage.setItem('hudZoom', String(n)); return n })
  // ส่งขนาดตัวอักษรให้ส่วนที่อยู่นอก HUD (toast แจ้งเตือน) ใช้ค่าเดียวกัน — ออกจาก HUD แล้วคืนค่าเดิม
  useEffect(() => {
    document.documentElement.style.setProperty('--hud-zoom', String(zoom))
    window.dispatchEvent(new Event('hd-hud-zoom'))
    return () => { document.documentElement.style.removeProperty('--hud-zoom'); window.dispatchEvent(new Event('hd-hud-zoom')) }
  }, [zoom])
  const [q, setQ] = useState(() => sessionStorage.getItem('hudQ') ?? '')
  useEffect(() => { sessionStorage.setItem('hudQ', q) }, [q])
  // สูงพอดีจอจริง: วัดจากขอบบนของ HUD (แถบประกาศด้านบนมีบ้างไม่มีบ้าง) ถึงล่างสุดของหน้าต่าง
  const [fitH, setFitH] = useState<number | null>(null)
  useEffect(() => {
    const fit = () => {
      if (!root.current || window.innerWidth < 1024) { setFitH(null); return }
      setFitH(Math.floor(window.innerHeight - root.current.getBoundingClientRect().top - (window.scrollY || 0)))
    }
    const raf = requestAnimationFrame(fit)
    window.addEventListener('resize', fit)
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', fit) }
  }, [])
  const location = useLocation()
  const selIdRef = useRef<number | undefined>(undefined)
  const visibleIds = useRef<Set<number>>(new Set())
  // แผงซ้อน: จำ location.key ตอนเปิดไว้ — หน้าในแผงสั่ง navigate กลับมา (เช่นปิด Ticket) key เปลี่ยน แผงก็ปิดเอง
  const [peek, setPeek] = useState<{ path: string; key: string; follow?: boolean } | null>(null)
  // สลับโครงการตาม Ticket/Incident ที่เปิด → URL เปลี่ยน key ใหม่ แต่แผงซ้อนต้องเปิดค้างไว้
  useEffect(() => { setPeek(pk => (pk?.follow ? { path: pk.path, key: location.key } : pk)) }, [location.key]) // eslint-disable-line react-hooks/set-state-in-effect
  const peekOpen = peek && peek.key === location.key ? peek.path : null
  const here = location.pathname + location.search
  function catchLinks(e: React.MouseEvent) {
    const a = (e.target as HTMLElement).closest('a')
    const href = a?.getAttribute('href') ?? ''
    if (!href.startsWith('#/') || a?.target === '_blank' || e.ctrlKey || e.metaKey) return
    e.preventDefault(); e.stopPropagation()
    openPath(href.slice(1))
  }
  // ปลายทางภายใน: Ticket/Incident/ฟอร์ม → แผงซ้อน · โครงการ → เลือกการ์ดนั้นแล้วเปิด Tasks · อื่น ๆ → แค่ปิดแผงซ้อน
  function openPath(path: string) {
    const proj = path.match(/^\/projects\/(\d+)/)
    if (proj) { setPeek(null); setCounts({}); pick({ p: proj[1], tool: 'tasks' }); return }
    setPeek(PEEK.some(r => r.test(path)) ? { path, key: location.key } : null)
    // Ticket / Incident ที่ผูกกับโครงการ → เลือกการ์ดโครงการนั้นด้วย (ถ้าผู้ใช้เห็นโครงการนั้น)
    const m = path.match(/^\/(tickets|incidents)\/(\d+)/)
    if (m) {
      const list = m[1] === 'tickets' ? 'HD_Tickets' : 'PM_Incidents'
      spGet<{ ProjectID?: number }>(list, `Id eq ${m[2]}`, 'Id,ProjectID', undefined, 1).then(r => {
        const pid = r[0]?.ProjectID
        if (!pid || pid === selIdRef.current || !visibleIds.current.has(pid)) return
        setPeek(pk => (pk && pk.path === path ? { ...pk, follow: true } : pk))
        setCounts({})
        pick({ p: String(pid), tool: m[1] })
      }).catch(() => {})
    }
  }
  const peekLoc = peekOpen ? {
    pathname: location.pathname.replace(/\/$/, '') + peekOpen.split('?')[0], search: peekOpen.includes('?') ? `?${peekOpen.split('?')[1]}` : '',
    hash: '', state: { from: here, fromLabel: 'Project HUD' }, key: 'hud-peek',
  } : null

  const tool = (params.get('tool') as Tool) || 'overview'
  const pick = (patch: Record<string, string>) => setParams(p => { const n = new URLSearchParams(p); for (const [k, v] of Object.entries(patch)) n.set(k, v); return n }, { replace: true })

  // ช่องค้นหา (Ctrl+K) กดผลโครงการ → เลือกโครงการนั้น (และแท็บที่เกี่ยวข้อง) ใน HUD
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ id: number; tool?: string }>).detail
      if (!d?.id) return
      // โครงการที่ปิดแล้ว / ไม่อยู่ในแถบ → เปิดหน้าโครงการเป็นหน้าต่างลอยแทน
      if (!visibleIds.current.has(d.id)) {
        const path = `/projects/${d.id}${d.tool === 'comments' ? '?tab=comments' : ''}`
        useFloatStore.getState().open({ kind: 'page', id: d.id, path, title: L('โครงการ', 'Project') + ` #${d.id}` })
        return
      }
      setPeek(null); setCounts({})
      pick(d.tool ? { p: String(d.id), tool: d.tool } : { p: String(d.id) })
      requestAnimationFrame(() => document.querySelector(`[data-pid="${d.id}"]`)?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' }))
    }
    window.addEventListener('hd-hud-project', on)
    return () => window.removeEventListener('hd-hud-project', on)
  })

  const load = useCallback(async () => {
    const [p, t, i] = await Promise.all([
      spGet<Project>('PM_Projects', undefined, '*,Author/Title,Author/EMail', 'Modified desc', 500, 'Author')
        .catch(() => spGet<Project>('PM_Projects', undefined, undefined, 'Modified desc').catch(() => [] as Project[])),
      spGet<T>('PM_Tasks', undefined, 'Id,ProjectID,IsCompleted,DueDate', 'Id desc', 4000).catch(() => [] as T[]),
      spGet<I>('PM_Incidents', undefined, 'Id,ProjectID,Severity,Status', 'Id desc', 2000).catch(() => [] as I[]),
    ])
    setProjects(p); setTasks(t); setIncidents(i); setSynced(new Date())
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
    const poll = setInterval(() => { if (document.visibilityState === 'visible') load() }, 60_000)
    const clock = setInterval(() => setNow(new Date()), 1000)
    return () => { clearInterval(poll); clearInterval(clock) }
  }, [load])

  useEffect(() => {
    if (!user?.email) return
    spGet<{ ProjectID: number }>('PM_ProjectMembers', `AgentEmail eq '${user.email}'`, 'Id,ProjectID', undefined, 500)
      .then(rows => setMine(new Set(rows.map(r => r.ProjectID).filter(Boolean))))
      .catch(() => setMine(new Set()))
  }, [user?.email])

  const rows = useMemo(() => {
    const seesAll = ['Boss', 'Admin'].includes(user?.role ?? '')
    const me = (user?.email ?? '').toLowerCase()
    const today = new Date(); today.setHours(0, 0, 0, 0)
    const t0 = today.getTime()
    return projects
      .filter(p => ACTIVE.includes(p.Status))
      .filter(p => seesAll || (p.CreatedByEmail ?? '').toLowerCase() === me || (p.Author?.EMail ?? '').toLowerCase() === me || mine?.has(p.id))
      .map(p => {
        const open = tasks.filter(t => t.ProjectID === p.id && !t.IsCompleted)
        const overdue = open.filter(t => t.DueDate && new Date(t.DueDate).getTime() < t0).length
        const inc = incidents.filter(i => i.ProjectID === p.id && i.Status !== 'Resolved')
        const crit = inc.filter(i => i.Severity === 'Critical' || i.Severity === 'High').length
        const start = p.StartDate ? new Date(p.StartDate).getTime() : NaN
        const end = p.EndDate ? new Date(p.EndDate).getTime() : NaN
        const timePct = isFinite(start) && isFinite(end) && end > start ? Math.max(0, Math.min(100, ((t0 - start) / (end - start)) * 100)) : NaN
        const daysLeft = isFinite(end) ? Math.ceil((end - t0) / DAY) : NaN
        const progress = Number(p.Progress) || 0
        // วิกฤต: เลยกำหนดแต่ยังไม่ครบ / มี incident High-Critical · เสี่ยง: ตามหลังเวลา >15% / มีงานเลยกำหนด / On Hold
        const health: Health =
          (daysLeft < 0 && progress < 100) || crit > 0 ? 'crit'
            : (isFinite(timePct) && timePct - progress > 15) || overdue > 0 || p.Status === 'On Hold' ? 'warn' : 'ok'
        return { p, progress, open: open.length, overdue, inc: inc.length, timePct, daysLeft, health }
      })
      .sort((a, b) => ({ crit: 0, warn: 1, ok: 2 }[a.health] - { crit: 0, warn: 1, ok: 2 }[b.health]) || (a.daysLeft || 9e9) - (b.daysLeft || 9e9))
  }, [projects, tasks, incidents, mine, user])

  const selId = Number(params.get('p')) || rows[0]?.p.id
  const sel = rows.find(r => r.p.id === selId) ?? rows[0]
  selIdRef.current = sel?.p.id
  visibleIds.current = new Set(rows.map(r => r.p.id))
  const ql = q.trim().toLowerCase()
  const shown = ql ? rows.filter(r => `${r.p.Title} ${r.p.Company ?? ''} ${r.p.ProjectGroup ?? ''}`.toLowerCase().includes(ql)) : rows
  const avg = rows.length ? Math.round(rows.reduce((s, r) => s + r.progress, 0) / rows.length) : 0
  const crit = rows.filter(r => r.health === 'crit').length
  const warn = rows.filter(r => r.health === 'warn').length
  const sys: Health = crit ? 'crit' : warn ? 'warn' : 'ok'
  const onCounts = useCallback((c: HudCounts) => setCounts(c), [])

  // เลื่อนการ์ดที่เลือกมาให้เห็นในแถบล่าง
  useEffect(() => {
    strip.current?.querySelector<HTMLElement>(`[data-pid="${sel?.p.id}"]`)?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' })
  }, [sel?.p.id])

  // ลากแถบการ์ดด้วยเมาส์ (มือจับ) — ลากเกิน 5px ถือว่าลาก ไม่นับเป็นคลิกเลือกการ์ด
  const drag = useRef<{ x: number; left: number; moved: boolean } | null>(null)
  const [dragging, setDragging] = useState(false)
  function dragStart(e: React.PointerEvent) {
    if (e.pointerType !== 'mouse' || e.button !== 0 || !strip.current) return
    drag.current = { x: e.clientX, left: strip.current.scrollLeft, moved: false }
  }
  function dragMove(e: React.PointerEvent) {
    const d = drag.current
    if (!d || !strip.current) return
    const dx = e.clientX - d.x
    if (!d.moved && Math.abs(dx) > 5) { d.moved = true; setDragging(true); strip.current.setPointerCapture(e.pointerId) }
    if (d.moved) strip.current.scrollLeft = d.left - dx
  }
  function dragEnd() {
    const moved = drag.current?.moved
    drag.current = null
    setDragging(false)
    // กันคลิกที่ตามหลังการลากไม่ให้ไปเลือกการ์ด
    if (moved) window.addEventListener('click', ev => { ev.stopPropagation(); ev.preventDefault() }, { capture: true, once: true })
  }

  const slide = (dir: 1 | -1) => strip.current?.scrollBy({ left: dir * strip.current.clientWidth * 0.8, behavior: 'smooth' })

  return (
    <div ref={root} style={{ ...(full ? {} : fitH ? { height: fitH } : {}), ...accentStyle(sel?.p.AccentColor) }} className={`${full ? 'fixed inset-0 z-[150] h-screen' : ''} ${accentStyle(sel?.p.AccentColor) ? 'hud-acc' : ''} hud min-h-screen lg:min-h-0 p-3 text-cyan-50 font-mono overflow-hidden flex flex-col gap-3 ${full ? '' : 'relative'}`}>

      {/* ── แถบหัว ── */}
      <header className="relative shrink-0 flex flex-wrap items-center gap-4">
        <div className="relative w-14 h-14 flex items-center justify-center">
          <svg viewBox="0 0 100 100" className="absolute inset-0 hud-spin"><circle cx="50" cy="50" r="47" fill="none" stroke="#22d3ee" strokeOpacity=".5" strokeDasharray="10 6 2 6" /></svg>
          <Ring value={avg} size={46} stroke={4} color={COLOR[sys]}><span className="text-[11px] font-bold" style={{ color: COLOR[sys] }}>{avg}%</span></Ring>
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[10px] tracking-[.4em] text-cyan-400/70">PROJECT HUD · <span style={{ color: COLOR[sys] }}>SYSTEM {LABEL[sys]}</span></p>
          {sel ? (
            <h1 className="truncate text-xl md:text-2xl font-bold tracking-wide text-cyan-100 hud-work" style={{ textShadow: '0 0 12px rgba(34,211,238,.5)' }}>
              <ProjectIcon project={sel.p} size={28} className="inline-flex align-middle mr-2" />{sel.p.Title}
              <span className="ml-3 align-middle text-[11px] font-mono tracking-widest" style={{ color: COLOR[sel.health] }}>● {LABEL[sel.health]}</span>
            </h1>
          ) : <h1 className="text-xl font-bold text-cyan-200">{synced ? L('ไม่มีโครงการที่กำลังดำเนินการ', 'No active projects') : 'INITIALIZING…'}</h1>}
          {sel && <p className="text-[11px] text-cyan-300/60 hud-work truncate">{sel.p.Company || '—'}{isFinite(sel.daysLeft) ? ` · ${sel.daysLeft < 0 ? L(`เลยกำหนด ${-sel.daysLeft} วัน`, `${-sel.daysLeft} days overdue`) : L(`เหลือ ${sel.daysLeft} วัน`, `${sel.daysLeft} days left`)}` : ''} · {L('คืบหน้า', 'Progress')} {sel.progress}%</p>}
        </div>
        <div className="hidden md:flex gap-4 text-center">
          {[{ k: 'ACTIVE', v: rows.length, c: COLOR.ok }, { k: 'AT RISK', v: warn, c: COLOR.warn }, { k: 'CRITICAL', v: crit, c: COLOR.crit }].map(s => (
            <div key={s.k}><p className="text-xl font-bold tabular-nums" style={{ color: s.c, textShadow: `0 0 8px ${s.c}` }}>{s.v}</p><p className="text-[9px] tracking-[.25em] text-cyan-400/60">{s.k}</p></div>
          ))}
        </div>
        {toolbar}
        {/* กระดิ่งอยู่บนแถบหัวของ HUD — หน้าย่อยในแผงซ้อนไม่แสดงซ้ำ */}
        <div className="flex items-center rounded-md border border-cyan-400/30 bg-slate-900/80 text-cyan-300 font-mono text-xs" title={L('ขนาดตัวอักษรในพื้นที่ทำงาน', 'Workspace text size')}>
          <button type="button" onClick={() => stepZoom(-1)} disabled={zoom === ZOOMS[0]} className="px-2 py-1.5 hover:text-white disabled:opacity-30">A−</button>
          <button type="button" onClick={() => { setZoom(1); localStorage.setItem('hudZoom', '1') }} className="px-1 py-1.5 tabular-nums hover:text-white" title={L('กลับเป็น 100%', 'Reset to 100%')}>{Math.round(zoom * 100)}%</button>
          <button type="button" onClick={() => stepZoom(1)} disabled={zoom === ZOOMS[ZOOMS.length - 1]} className="px-2 py-1.5 text-sm hover:text-white disabled:opacity-30">A+</button>
        </div>
        <button type="button" onClick={openSearch} title={L('ค้นหาทุกอย่าง (Ctrl+K)', 'Search everything (Ctrl+K)')} className="p-2 rounded-md border border-cyan-400/30 bg-slate-900/80 text-cyan-300 hover:text-white hover:shadow-[0_0_10px_rgba(34,211,238,.4)]"><Search size={16} /></button>
        <HudTeamStrip />
        <div className="flex items-center gap-1 rounded-md border border-cyan-400/30 bg-slate-900/80 text-cyan-300 pr-1"><HudSound root={root} /><RulerButton /><NotificationBell /><ProfileMenu /></div>
        <button type="button" onClick={toggleFull} title={full ? L('ออกจากเต็มจอ (Esc)', 'Exit full screen (Esc)') : L('เต็มจอ', 'Full screen')}
          className="p-2 rounded-md border border-cyan-400/30 bg-slate-900/80 text-cyan-300 hover:text-white hover:shadow-[0_0_10px_rgba(34,211,238,.4)]">
          {full ? <Minimize2 size={16} /> : <Expand size={16} />}
        </button>
        <div className="text-right">
          <p className="text-2xl tabular-nums text-cyan-100" style={{ textShadow: '0 0 10px rgba(34,211,238,.5)' }}>{now.toLocaleTimeString(uiLocale(), { hour12: false })}</p>
          <p className="text-[10px] text-cyan-400/70"><span className="hud-blink" style={{ color: COLOR[sys] }}>●</span> {synced ? `SYNC ${synced.toLocaleTimeString(uiLocale(), { hour12: false })}` : 'CONNECTING…'}</p>
        </div>
      </header>

      {/* ── เครื่องมือซ้าย · พื้นที่ทำงาน · เครื่องมือขวา ── */}
      <div className="relative flex-1 min-h-0 flex flex-col lg:flex-row gap-4">
        <Rail items={LEFT} active={tool} counts={counts} onPick={k => { if (k === 'clips') { openBoard(); return } setPeek(null); pick({ tool: k }) }} side="l" />
        <main onClickCapture={catchLinks} className="dark hud-frame hud-work relative flex-1 min-w-0 min-h-[60vh] lg:min-h-0 rounded-lg bg-slate-950/55 backdrop-blur text-gray-100 overflow-hidden">
          {peekLoc && (
            <div className="hud-peek absolute inset-0 z-20 flex flex-col">
              <div className="shrink-0 flex items-center gap-2 px-3 py-1.5 bg-slate-950 text-cyan-200 font-mono text-[11px] tracking-wider border-b border-cyan-400/40">
                <span className="hud-blink text-cyan-400">●</span>
                <span className="truncate flex-1">{peekOpen}</span>
                <button type="button" onClick={() => setPeek(null)} title={L('ปิด (กลับไปที่โครงการ)', 'Close (back to project)')} className="p-1 hover:text-white"><X size={16} /></button>
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto"><div style={{ zoom }}>
                <Routes location={peekLoc}>
                  <Route path="tickets/:id" element={<TicketDetail />} />
                  <Route path="incidents/:id" element={<IncidentDetail />} />
                  <Route path="submit" element={<Submit />} />
                  <Route path="references" element={<References />} />
                </Routes>
              </div></div>
            </div>
          )}
          <div className="h-full overflow-y-auto p-4"><div style={{ zoom }}>
          {tool === 'mywork'
            ? <HudOpenContext.Provider value={openPath}><MyWork /></HudOpenContext.Provider>
            : tool === 'calendar'
            ? <UnifiedCalendar />
            : tool === 'clips'
            ? <ScratchBoard />
            : sel
            ? <ProjectDetail key={sel.p.id} embedId={sel.p.id} hudTab={tool === 'team' ? undefined : tool} onCounts={onCounts} />
            : <p className="text-center text-gray-400 py-20">{synced ? L('เลือกโครงการจากแถบด้านล่าง', 'Pick a project from the bar below') : L('กำลังโหลด…', 'Loading…')}</p>}
          </div></div>
        </main>
        <Rail items={RIGHT} active={tool} counts={counts} onPick={k => { if (k === 'clips') { openBoard(); return } setPeek(null); pick({ tool: k }) }} side="r" />
      </div>

      {/* ── แถบการ์ดโครงการ เลื่อนซ้ายขวา ── */}
      <div className="relative shrink-0">
        <label className="absolute left-10 top-1/2 -translate-y-1/2 z-10 w-60 flex items-center gap-2 rounded-md border border-cyan-400/40 bg-slate-950/90 px-2.5 py-2 focus-within:border-cyan-300 focus-within:shadow-[0_0_12px_rgba(34,211,238,.4)]">
          <Search size={14} className="text-cyan-400 shrink-0" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder={L('ค้นหาโครงการ / บริษัท', 'Search project / company')}
            className="w-full bg-transparent text-xs text-cyan-50 placeholder:text-cyan-400/50 outline-none font-sans" />
          {q && <button type="button" onClick={() => setQ('')} aria-label={L('ล้าง', 'Clear')} className="text-cyan-400 hover:text-white"><X size={13} /></button>}
          <span className="text-[10px] text-cyan-400/60 tabular-nums">{shown.length}</span>
        </label>
        <button type="button" onClick={() => slide(-1)} aria-label={L('เลื่อนซ้าย', 'Scroll left')}
          className="absolute left-0 top-1/2 -translate-y-1/2 z-10 w-8 h-16 rounded-r-md bg-slate-950/80 border border-cyan-400/30 text-cyan-300 hover:text-white flex items-center justify-center"><ChevronLeft size={18} /></button>
        <div ref={strip} onPointerDown={dragStart} onPointerMove={dragMove} onPointerUp={dragEnd} onPointerCancel={dragEnd}
          className={`hud-strip flex gap-3 overflow-x-auto pl-[17.5rem] pr-10 pt-3 pb-2 select-none ${dragging ? 'cursor-grabbing hud-dragging' : 'cursor-grab'}`}>
          {shown.length === 0 && <p className="self-center text-xs text-cyan-400/60 px-4">{L(`ไม่พบโครงการที่ตรงกับ “${q}”`, `No projects match “${q}”`)}</p>}
          {shown.map(r => {
            const on = r.p.id === sel?.p.id
            const c = COLOR[r.health]
            return (
              <button key={r.p.id} data-pid={r.p.id} type="button" onClick={() => { setPeek(null); pick({ p: String(r.p.id) }); setCounts({}) }}
                className={`relative shrink-0 w-64 text-left rounded-md border p-2.5 transition cursor-[inherit] ${on ? 'bg-cyan-950/60 -translate-y-1 hud-pulse' : 'bg-slate-950/60 hover:bg-cyan-950/30 opacity-70 hover:opacity-100'}`}
                // ขอบ + แสงเรือง = สีประจำโครงการ (ถ้าตั้งไว้) · แถบซ้าย = สีสถานะ (ปกติ/เสี่ยง/วิกฤต) เสมอ
                style={(() => { const b = accentRgb(r.p.AccentColor) ? `#${r.p.AccentColor!.trim().replace('#', '')}` : c; return { borderColor: on ? b : `${b}${accentRgb(r.p.AccentColor) ? '99' : '44'}`, boxShadow: on ? `0 0 16px ${b}66, inset 3px 0 0 ${c}` : `inset 3px 0 0 ${c}`, ['--hud-c' as string]: b } })()}>
                {/* การ์ดที่เลือก: ป้าย "กำลังดู" + วงแหวนหมุนรอบเปอร์เซ็นต์ แบบเดียวกับมุมซ้ายบน */}
                {on && <span className="absolute -top-2.5 left-3 px-1.5 rounded text-[9px] font-bold tracking-[.2em] text-slate-950" style={{ background: c, boxShadow: `0 0 8px ${c}` }}>◉ VIEWING</span>}
                <div className="flex items-center gap-2.5">
                  <div className="relative shrink-0 w-11 h-11 flex items-center justify-center">
                    {on && <>
                      <svg viewBox="0 0 100 100" className="absolute -inset-1.5 hud-spin" style={{ width: 'calc(100% + 12px)', height: 'calc(100% + 12px)' }}><circle cx="50" cy="50" r="47" fill="none" stroke={c} strokeOpacity=".7" strokeDasharray="10 6 2 6" /></svg>
                      <svg viewBox="0 0 100 100" className="absolute -inset-3 hud-spin-r" style={{ width: 'calc(100% + 24px)', height: 'calc(100% + 24px)' }}><circle cx="50" cy="50" r="48" fill="none" stroke={c} strokeOpacity=".3" strokeDasharray="1 5" /></svg>
                    </>}
                    <Ring value={r.progress} size={44} stroke={4} color={c}><span className="text-[10px] font-bold" style={{ color: c }}>{r.progress}%</span></Ring>
                  </div>
                  <div className="min-w-0 flex-1 hud-work">
                    <p className="truncate text-sm font-semibold text-cyan-50 flex items-center gap-1.5"><ProjectIcon project={r.p} size={18} /><span className="truncate">{r.p.Title}</span></p>
                    <p className="truncate text-[10px] text-cyan-300/60">{r.p.Company || '—'}</p>
                  </div>
                </div>
                {isFinite(r.timePct) && (
                  <div className="relative h-1 mt-2 rounded bg-cyan-400/10 overflow-hidden">
                    <div className="absolute inset-y-0 left-0" style={{ width: `${r.progress}%`, background: c }} />
                    <div className="absolute inset-y-0 w-0.5 bg-white/80" style={{ left: `${r.timePct}%` }} />
                  </div>
                )}
                <div className="flex gap-2.5 mt-1.5 text-[10px] text-cyan-300/70">
                  <span style={{ color: c }}>{LABEL[r.health]}</span>
                  <span>{L('งาน', 'Tasks')} {r.open}</span>
                  {r.overdue > 0 && <span className="text-amber-300">{L('เลย', 'Late')} {r.overdue}</span>}
                  {r.inc > 0 && <span className="text-rose-300">INC {r.inc}</span>}
                  {isFinite(r.daysLeft) && <span className="ml-auto">{r.daysLeft < 0 ? <b className="text-rose-400">-{-r.daysLeft}d</b> : `${r.daysLeft}d`}</span>}
                </div>
              </button>
            )
          })}
        </div>
        <button type="button" onClick={() => slide(1)} aria-label={L('เลื่อนขวา', 'Scroll right')}
          className="absolute right-0 top-1/2 -translate-y-1/2 z-10 w-8 h-16 rounded-l-md bg-slate-950/80 border border-cyan-400/30 text-cyan-300 hover:text-white flex items-center justify-center"><ChevronRight size={18} /></button>
      </div>
    </div>
  )
}
