import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { spGet } from '../services/sharepoint'
import { useAppStore } from '../store/useAppStore'
import type { Project, Task, ProjectIncident } from '../types/project'

// ── Project HUD — ภาพรวมโครงการสไตล์ Jarvis ──
// อ่านอย่างเดียว · สิทธิ์เห็นโครงการเหมือนหน้า "โครงการ" (Boss/Admin เห็นทุกโครงการ คนอื่นเห็นที่ตัวเองสร้างหรือถูก Invite)

type T = Pick<Task, 'id' | 'Title' | 'ProjectID' | 'IsCompleted' | 'DueDate' | 'AssignedTo'>
type I = Pick<ProjectIncident, 'id' | 'Title' | 'ProjectID' | 'Severity' | 'Status'>

const DAY = 86_400_000
const ACTIVE = ['Planning', 'Active', 'On Hold']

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

function Panel({ title, right, children, className = '' }: { title: string; right?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`hud-panel relative rounded-lg border border-cyan-400/25 bg-slate-900/60 backdrop-blur p-4 ${className}`}>
      <span className="hud-corner left-0 top-0 border-l-2 border-t-2" />
      <span className="hud-corner right-0 top-0 border-r-2 border-t-2" />
      <span className="hud-corner left-0 bottom-0 border-l-2 border-b-2" />
      <span className="hud-corner right-0 bottom-0 border-r-2 border-b-2" />
      <header className="flex items-center justify-between mb-3">
        <h2 className="text-[11px] tracking-[.25em] uppercase text-cyan-300/80 font-semibold">{title}</h2>
        {right}
      </header>
      {children}
    </section>
  )
}

export default function ProjectHud() {
  const { user } = useAppStore()
  const navigate = useNavigate()
  const [projects, setProjects] = useState<Project[]>([])
  const [tasks, setTasks] = useState<T[]>([])
  const [incidents, setIncidents] = useState<I[]>([])
  const [mine, setMine] = useState<Set<number> | null>(null)
  const [now, setNow] = useState(() => new Date())
  const [synced, setSynced] = useState<Date | null>(null)

  const load = useCallback(async () => {
    const [p, t, i] = await Promise.all([
      spGet<Project>('PM_Projects', undefined, '*,Author/Title,Author/EMail', 'Modified desc', 500, 'Author')
        .catch(() => spGet<Project>('PM_Projects', undefined, undefined, 'Modified desc').catch(() => [] as Project[])),
      spGet<T>('PM_Tasks', undefined, 'Id,Title,ProjectID,IsCompleted,DueDate,AssignedTo', 'Id desc', 4000).catch(() => [] as T[]),
      spGet<I>('PM_Incidents', undefined, 'Id,Title,ProjectID,Severity,Status', 'Id desc', 2000).catch(() => [] as I[]),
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

  const data = useMemo(() => {
    const seesAll = ['Boss', 'Admin'].includes(user?.role ?? '')
    const me = (user?.email ?? '').toLowerCase()
    const visible = projects.filter(p => seesAll
      || (p.CreatedByEmail ?? '').toLowerCase() === me
      || (p.Author?.EMail ?? '').toLowerCase() === me
      || mine?.has(p.id))
    const ids = new Set(visible.map(p => p.id))
    const today = new Date(); today.setHours(0, 0, 0, 0)
    const t0 = today.getTime()

    const rows = visible.filter(p => ACTIVE.includes(p.Status)).map(p => {
      const pt = tasks.filter(t => t.ProjectID === p.id)
      const open = pt.filter(t => !t.IsCompleted)
      const overdue = open.filter(t => t.DueDate && new Date(t.DueDate).getTime() < t0)
      const inc = incidents.filter(i => i.ProjectID === p.id && i.Status !== 'Resolved')
      const crit = inc.filter(i => i.Severity === 'Critical' || i.Severity === 'High')
      const start = p.StartDate ? new Date(p.StartDate).getTime() : NaN
      const end = p.EndDate ? new Date(p.EndDate).getTime() : NaN
      const timePct = isFinite(start) && isFinite(end) && end > start ? Math.max(0, Math.min(100, ((t0 - start) / (end - start)) * 100)) : NaN
      const daysLeft = isFinite(end) ? Math.ceil((end - t0) / DAY) : NaN
      const progress = Number(p.Progress) || 0
      // สุขภาพ: เลยกำหนด / incident รุนแรง = วิกฤต · ความคืบหน้าตามเวลาไม่ทัน >15% หรือมีงานเลยกำหนด = เสี่ยง
      const health: 'ok' | 'warn' | 'crit' =
        (isFinite(daysLeft) && daysLeft < 0 && progress < 100) || crit.length > 0 ? 'crit'
          : (isFinite(timePct) && timePct - progress > 15) || overdue.length > 0 || p.Status === 'On Hold' ? 'warn' : 'ok'
      return { p, progress, open: open.length, overdue, inc, crit, timePct, daysLeft, health }
    }).sort((a, b) => ({ crit: 0, warn: 1, ok: 2 }[a.health] - { crit: 0, warn: 1, ok: 2 }[b.health]) || a.daysLeft - b.daysLeft)

    const avg = rows.length ? Math.round(rows.reduce((s, r) => s + r.progress, 0) / rows.length) : 0
    const myTasks = tasks.filter(t => ids.has(t.ProjectID))
    const alerts = [
      ...rows.filter(r => r.health === 'crit' && r.daysLeft < 0).map(r => ({ id: `d${r.p.id}`, lvl: 'crit' as const, text: `${r.p.Title} เลยกำหนด ${-r.daysLeft} วัน`, pid: r.p.id })),
      ...rows.flatMap(r => r.crit.map(i => ({ id: `i${i.id}`, lvl: 'crit' as const, text: `[${i.Severity}] ${i.Title} · ${r.p.Title}`, pid: r.p.id }))),
      ...rows.flatMap(r => r.overdue.slice(0, 3).map(t => ({ id: `t${t.id}`, lvl: 'warn' as const, text: `งานเลยกำหนด: ${t.Title}${t.AssignedTo ? ` (${t.AssignedTo})` : ''} · ${r.p.Title}`, pid: r.p.id }))),
      ...rows.filter(r => r.daysLeft >= 0 && r.daysLeft <= 7 && r.progress < 100).map(r => ({ id: `s${r.p.id}`, lvl: 'warn' as const, text: `${r.p.Title} ส่งมอบใน ${r.daysLeft} วัน (คืบหน้า ${r.progress}%)`, pid: r.p.id })),
    ].slice(0, 14)

    return {
      rows, avg, alerts,
      total: visible.length,
      active: rows.length,
      done: visible.filter(p => p.Status === 'Completed').length,
      openTasks: myTasks.filter(t => !t.IsCompleted).length,
      doneTasks: myTasks.filter(t => t.IsCompleted).length,
      openInc: incidents.filter(i => ids.has(i.ProjectID) && i.Status !== 'Resolved').length,
      crit: rows.filter(r => r.health === 'crit').length,
      warn: rows.filter(r => r.health === 'warn').length,
    }
  }, [projects, tasks, incidents, mine, user])

  const color = { ok: '#22d3ee', warn: '#fbbf24', crit: '#f43f5e' }
  const label = { ok: 'NOMINAL', warn: 'AT RISK', crit: 'CRITICAL' }
  const status = data.crit ? 'crit' : data.warn ? 'warn' : 'ok'
  const taskPct = data.openTasks + data.doneTasks ? Math.round((data.doneTasks / (data.openTasks + data.doneTasks)) * 100) : 0

  return (
    <div className="hud -m-4 md:-m-6 min-h-[calc(100vh-4rem)] p-4 md:p-6 text-cyan-50 font-mono relative overflow-hidden">
      <style>{`
        .hud{background:radial-gradient(ellipse at 50% -10%,#0e3a52 0%,#050b16 55%,#02050b 100%)}
        .hud::before{content:'';position:absolute;inset:0;pointer-events:none;background-image:linear-gradient(rgba(34,211,238,.05) 1px,transparent 1px),linear-gradient(90deg,rgba(34,211,238,.05) 1px,transparent 1px);background-size:40px 40px;mask-image:radial-gradient(ellipse at center,#000 30%,transparent 80%)}
        .hud::after{content:'';position:absolute;inset:0;pointer-events:none;background:linear-gradient(transparent 50%,rgba(34,211,238,.025) 50%);background-size:100% 4px}
        .hud-corner{position:absolute;width:12px;height:12px;border-color:#22d3ee}
        .hud-panel{box-shadow:0 0 0 1px rgba(34,211,238,.05),inset 0 0 30px rgba(34,211,238,.04)}
        .hud-spin{animation:hudspin 18s linear infinite}.hud-spin-r{animation:hudspin 28s linear infinite reverse}
        @keyframes hudspin{to{transform:rotate(360deg)}}
        .hud-sweep{background:conic-gradient(from 0deg,rgba(34,211,238,.35),transparent 25%);animation:hudspin 4s linear infinite;border-radius:9999px}
        .hud-blink{animation:hudblink 1.4s steps(2) infinite}@keyframes hudblink{50%{opacity:.25}}
        .hud-in{animation:hudin .6s ease both}@keyframes hudin{from{opacity:0;transform:translateY(8px)}}
      `}</style>

      {/* แถบหัว */}
      <div className="relative flex flex-wrap items-end justify-between gap-3 mb-5">
        <div>
          <p className="text-[10px] tracking-[.4em] text-cyan-400/70">iT SERVICES · PROJECT INTELLIGENCE</p>
          <h1 className="text-2xl md:text-3xl font-bold tracking-widest text-cyan-200" style={{ textShadow: '0 0 12px rgba(34,211,238,.6)' }}>PROJECT HUD</h1>
        </div>
        <div className="text-right">
          <p className="text-3xl tabular-nums text-cyan-100" style={{ textShadow: '0 0 10px rgba(34,211,238,.5)' }}>{now.toLocaleTimeString('th-TH', { hour12: false })}</p>
          <p className="text-[11px] text-cyan-400/70">
            {now.toLocaleDateString('th-TH', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
            {' · '}<span className="hud-blink" style={{ color: color[status] }}>●</span> {synced ? `SYNC ${synced.toLocaleTimeString('th-TH', { hour12: false })}` : 'CONNECTING…'}
          </p>
        </div>
      </div>

      <div className="relative grid gap-4 lg:grid-cols-[320px_1fr_340px]">
        {/* คอลัมน์ซ้าย: เตาปฏิกรณ์ + ตัวเลขหลัก */}
        <div className="space-y-4">
          <Panel title="Core status">
            <div className="relative mx-auto w-56 h-56 flex items-center justify-center">
              <div className="absolute inset-0 hud-sweep opacity-60" />
              <svg viewBox="0 0 200 200" className="absolute inset-0 hud-spin">
                <circle cx="100" cy="100" r="96" fill="none" stroke="#22d3ee" strokeOpacity=".35" strokeDasharray="2 6" />
              </svg>
              <svg viewBox="0 0 200 200" className="absolute inset-0 hud-spin-r">
                <circle cx="100" cy="100" r="84" fill="none" stroke="#22d3ee" strokeOpacity=".5" strokeWidth="2" strokeDasharray="40 14 4 14" />
              </svg>
              <Ring value={data.avg} size={150} stroke={8} color={color[status]}>
                <div className="text-center">
                  <p className="text-4xl font-bold tabular-nums" style={{ color: color[status], textShadow: `0 0 14px ${color[status]}` }}>{data.avg}%</p>
                  <p className="text-[9px] tracking-[.3em] text-cyan-300/70">AVG PROGRESS</p>
                </div>
              </Ring>
            </div>
            <p className="text-center mt-2 text-xs tracking-[.3em]" style={{ color: color[status] }}>SYSTEM {label[status]}</p>
          </Panel>

          <div className="grid grid-cols-2 gap-3">
            {[
              { k: 'ACTIVE', v: data.active, c: color.ok },
              { k: 'COMPLETED', v: data.done, c: '#34d399' },
              { k: 'AT RISK', v: data.warn, c: color.warn },
              { k: 'CRITICAL', v: data.crit, c: color.crit },
              { k: 'OPEN TASKS', v: data.openTasks, c: color.ok },
              { k: 'INCIDENTS', v: data.openInc, c: data.openInc ? color.crit : color.ok },
            ].map(s => (
              <div key={s.k} className="hud-panel rounded-md border border-cyan-400/20 bg-slate-900/50 px-3 py-2">
                <p className="text-[9px] tracking-[.25em] text-cyan-400/60">{s.k}</p>
                <p className="text-2xl font-bold tabular-nums" style={{ color: s.c, textShadow: `0 0 8px ${s.c}` }}>{s.v}</p>
              </div>
            ))}
          </div>

          <Panel title="Task throughput">
            <div className="flex items-center gap-4">
              <Ring value={taskPct} size={72} color="#34d399"><span className="text-sm font-bold text-emerald-300">{taskPct}%</span></Ring>
              <div className="text-xs space-y-1 text-cyan-200/80">
                <p>เสร็จแล้ว <b className="text-emerald-300">{data.doneTasks}</b></p>
                <p>คงค้าง <b className="text-cyan-200">{data.openTasks}</b></p>
                <p>โครงการทั้งหมด <b className="text-cyan-200">{data.total}</b></p>
              </div>
            </div>
          </Panel>
        </div>

        {/* คอลัมน์กลาง: โครงการที่กำลังดำเนินการ */}
        <Panel title={`Active projects · ${data.active}`} right={<span className="text-[10px] text-cyan-400/60">เรียงตามความเสี่ยง</span>}>
          {!synced ? (
            <p className="text-center text-cyan-400/70 py-16 hud-blink">INITIALIZING…</p>
          ) : data.rows.length === 0 ? (
            <p className="text-center text-cyan-400/60 py-16">ไม่มีโครงการที่กำลังดำเนินการ</p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 max-h-[calc(100vh-13rem)] overflow-y-auto pr-1">
              {data.rows.map((r, n) => (
                <button key={r.p.id} type="button" onClick={() => navigate(`/projects/${r.p.id}`)}
                  className="hud-in text-left rounded-md border bg-slate-950/60 p-3 transition hover:bg-cyan-950/40 focus:outline-none focus:ring-2 focus:ring-cyan-400"
                  style={{ animationDelay: `${n * 40}ms`, borderColor: `${color[r.health]}55`, boxShadow: `inset 3px 0 0 ${color[r.health]}` }}>
                  <div className="flex items-center gap-3">
                    <Ring value={r.progress} size={54} stroke={4} color={color[r.health]}>
                      <span className="text-[11px] font-bold tabular-nums" style={{ color: color[r.health] }}>{r.progress}%</span>
                    </Ring>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold text-cyan-50 font-sans">{r.p.Icon ? `${r.p.Icon} ` : ''}{r.p.Title}</p>
                      <p className="truncate text-[11px] text-cyan-300/60 font-sans">{r.p.Company || '—'}</p>
                      <p className="text-[10px] tracking-widest mt-0.5" style={{ color: color[r.health] }}>
                        {label[r.health]}{r.p.Status === 'On Hold' ? ' · ON HOLD' : r.p.Status === 'Planning' ? ' · PLANNING' : ''}
                      </p>
                    </div>
                  </div>
                  {/* แถบเวลา vs ความคืบหน้า */}
                  {isFinite(r.timePct) && (
                    <div className="mt-2.5">
                      <div className="relative h-1.5 rounded bg-cyan-400/10 overflow-hidden">
                        <div className="absolute inset-y-0 left-0 rounded" style={{ width: `${r.progress}%`, background: color[r.health], boxShadow: `0 0 6px ${color[r.health]}` }} />
                        <div className="absolute inset-y-[-2px] w-0.5 bg-white/80" style={{ left: `${r.timePct}%` }} title="วันนี้" />
                      </div>
                      <div className="flex justify-between text-[10px] text-cyan-400/60 mt-1">
                        <span>เวลาผ่านไป {Math.round(r.timePct)}%</span>
                        <span>{r.daysLeft < 0 ? <b className="text-rose-400">เลย {-r.daysLeft} วัน</b> : `เหลือ ${r.daysLeft} วัน`}</span>
                      </div>
                    </div>
                  )}
                  <div className="flex gap-3 mt-2 text-[10px] text-cyan-300/70">
                    <span>งานค้าง <b className="text-cyan-100">{r.open}</b></span>
                    {r.overdue.length > 0 && <span className="text-amber-300">เลยกำหนด <b>{r.overdue.length}</b></span>}
                    {r.inc.length > 0 && <span className="text-rose-300">Incident <b>{r.inc.length}</b></span>}
                  </div>
                </button>
              ))}
            </div>
          )}
        </Panel>

        {/* คอลัมน์ขวา: แจ้งเตือน */}
        <Panel title="Threat feed" right={<span className="text-[10px] hud-blink" style={{ color: data.alerts.length ? color.crit : color.ok }}>● {data.alerts.length ? 'ALERT' : 'CLEAR'}</span>}>
          {data.alerts.length === 0 ? (
            <p className="text-center text-cyan-400/60 py-10 text-sm">ไม่มีสิ่งผิดปกติ<br /><span className="text-[10px] tracking-[.3em]">ALL SYSTEMS NOMINAL</span></p>
          ) : (
            <ul className="space-y-2 max-h-[calc(100vh-13rem)] overflow-y-auto pr-1">
              {data.alerts.map((a, n) => (
                <li key={a.id} className="hud-in" style={{ animationDelay: `${n * 50}ms` }}>
                  <button type="button" onClick={() => navigate(`/projects/${a.pid}`)}
                    className="w-full text-left text-xs font-sans rounded border px-2.5 py-2 hover:bg-white/5"
                    style={{ borderColor: `${color[a.lvl]}44`, color: a.lvl === 'crit' ? '#fecdd3' : '#fde68a' }}>
                    <span className="font-mono mr-1.5" style={{ color: color[a.lvl] }}>{a.lvl === 'crit' ? '▲' : '◆'}</span>{a.text}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  )
}
