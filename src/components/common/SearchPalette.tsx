import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Search, Loader2, CornerDownLeft } from 'lucide-react'
import { spGet } from '../../services/sharepoint'
import { useAppStore } from '../../store/useAppStore'
import { useFloatStore } from '../../store/useFloatStore'
import { PAGES } from '../../config/pages'
import { useT } from '../../i18n/useT'
import { L } from '../../i18n/labels'

interface Hit { group: string; icon: string; title: string; sub?: string; link: string; tool?: string }  // tool = แท็บใน HUD เมื่อเลือกโครงการ
type Row = Record<string, unknown> & { id: number }
const s = (v: unknown) => (v == null ? '' : String(v))

// แหล่งข้อมูล — page = สิทธิ์หน้าที่ต้องมีถึงจะค้นได้ (ไม่มีสิทธิ์ = ไม่ยิง query)
interface Src { page?: string; list: string; fields: string[]; select: string; group: () => string; icon: string; map: (r: Row, q: string) => Omit<Hit, 'group' | 'icon'> }
const SOURCES: Src[] = [
  { list: 'HD_Tickets', fields: ['Title', 'TicketNumber'], select: 'Id,Title,TicketNumber,Status', group: () => 'Ticket', icon: '🎫',
    map: r => ({ title: s(r.Title), sub: [s(r.TicketNumber), s(r.Status)].filter(Boolean).join(' · '), link: `/tickets/${r.id}` }) },
  { page: 'projects', list: 'PM_Projects', fields: ['Title'], select: 'Id,Title,Status', group: () => L('โครงการ', 'Project'), icon: '📁',
    map: r => ({ title: s(r.Title), sub: s(r.Status), link: `/projects/${r.id}` }) },
  { page: 'projects', list: 'PM_Tasks', fields: ['Title'], select: 'Id,Title,ProjectID,Status', group: () => 'Task', icon: '✅',
    map: r => ({ title: s(r.Title), sub: s(r.Status), link: `/projects/${r.ProjectID}`, tool: 'tasks' }) },
  { page: 'projects', list: 'PM_Incidents', fields: ['Title'], select: 'Id,Title,ProjectID,Severity', group: () => 'Incident', icon: '🚨',
    map: r => ({ title: s(r.Title), sub: s(r.Severity), link: `/incidents/${r.id}` }) },
  { page: 'projects', list: 'PM_Notes', fields: ['Title'], select: 'Id,Title,ProjectID', group: () => L('โน้ตโครงการ', 'Project note'), icon: '🗒️',
    map: r => ({ title: s(r.Title), link: `/projects/${r.ProjectID}`, tool: 'notes' }) },
  { page: 'assets', list: 'IT_Assets', fields: ['Title', 'AssetCode', 'SerialNumber'], select: 'Id,Title,AssetCode,Category,SerialNumber', group: () => L('อุปกรณ์', 'Asset'), icon: '🖥️',
    map: r => ({ title: s(r.Title), sub: [s(r.AssetCode) || s(r.Category), r.SerialNumber ? `S/N ${s(r.SerialNumber)}` : ''].filter(Boolean).join(' · '), link: `/assets?id=${r.id}` }) },
  { page: 'assets', list: 'IT_AssetParts', fields: ['Title', 'SerialNumber'], select: 'Id,Title,AssetID,SerialNumber', group: () => L('ชิ้นส่วน', 'Part'), icon: '🔩',
    map: r => ({ title: s(r.Title), sub: `S/N ${s(r.SerialNumber) || '-'}`, link: `/assets?id=${r.AssetID}` }) },
  { page: 'portals', list: 'IT_Portals', fields: ['Title'], select: 'Id,Title,URL', group: () => 'Portal', icon: '🌐',
    map: (r, q) => ({ title: s(r.Title), sub: s(r.URL), link: `/portals?q=${encodeURIComponent(q)}` }) },
  { page: 'applications', list: 'PM_Applications', fields: ['Title'], select: 'Id,Title,URL', group: () => 'Application', icon: '🧩',
    map: (r, q) => ({ title: s(r.Title), sub: s(r.URL), link: `/applications?q=${encodeURIComponent(q)}` }) },
  { page: 'tools', list: 'IT_Tools', fields: ['Title'], select: 'Id,Title,Category', group: () => 'Tools & Notes', icon: '📝',
    map: r => ({ title: s(r.Title), sub: s(r.Category), link: `/tools?note=${r.id}` }) },
  { page: 'vendors', list: 'IT_Vendors', fields: ['Title'], select: 'Id,Title', group: () => 'Vendor', icon: '🏢',
    map: (r, q) => ({ title: s(r.Title), link: `/vendors?q=${encodeURIComponent(q)}` }) },
  { page: 'contracts', list: 'HD_Contracts', fields: ['Title'], select: 'Id,Title', group: () => L('ผู้ติดต่อ/สัญญา', 'Contract'), icon: '📄',
    map: (r, q) => ({ title: s(r.Title), link: `/contracts?q=${encodeURIComponent(q)}` }) },
  { page: 'knowledge', list: 'HD_KBArticles', fields: ['Title'], select: 'Id,Title', group: () => L('คลังความรู้', 'Knowledge'), icon: '📚',
    map: (r, q) => ({ title: s(r.Title), link: `/knowledge?q=${encodeURIComponent(q)}` }) },
  { page: 'references', list: 'PM_References', fields: ['Title'], select: 'Id,Title', group: () => L('อ้างอิง', 'Reference'), icon: '📖',
    map: (r, q) => ({ title: s(r.Title), link: `/references?q=${encodeURIComponent(q)}` }) },
  { list: 'HD_AgentProfiles', fields: ['Title', 'EmailText'], select: 'Id,Title,EmailText,SupportGroup', group: () => L('คน', 'People'), icon: '👤',
    map: r => ({ title: s(r.Title), sub: [s(r.EmailText), s(r.SupportGroup)].filter(Boolean).join(' · '), link: '/orgchart' }) },
]

// ── ค้นในเนื้อหา comment ──
// CommentText เป็นข้อความหลายบรรทัด → SharePoint กรอง substringof ไม่ได้ จึงดึง comment ล่าสุดมากรองในเครื่อง (แคช 2 นาที)
const AGENT_ROLES = ['Agent', 'Supervisor', 'Boss', 'Admin']
const CMT_LIMIT = 1000
type Cmt = { id: number; CommentText?: string; CommentType?: string; TicketID?: number; ProjectID?: number }
const cmtCache = new Map<string, { at: number; rows: Promise<Cmt[]> }>()
function recentComments(list: string, select: string): Promise<Cmt[]> {
  const c = cmtCache.get(list)
  if (c && Date.now() - c.at < 120_000) return c.rows
  const rows = spGet<Cmt>(list, undefined, select, 'Id desc', CMT_LIMIT).catch(() => [] as Cmt[])
  cmtCache.set(list, { at: Date.now(), rows })
  return rows
}
const plain = (h: string) => h.replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim()
function snippet(text: string, term: string): string | null {
  const t = plain(text)
  const i = t.toLowerCase().indexOf(term.toLowerCase())
  if (i < 0) return null
  const a = Math.max(0, i - 40)
  return (a > 0 ? '…' : '') + t.slice(a, i + term.length + 60) + (i + term.length + 60 < t.length ? '…' : '')
}
async function searchComments(term: string, canProjects: boolean, isAgent: boolean): Promise<Hit[]> {
  const out: Hit[] = []
  const [tc, pc] = await Promise.all([
    recentComments('HD_TicketComments', 'Id,TicketID,CommentText,CommentType'),
    canProjects ? recentComments('PM_Comments', 'Id,ProjectID,CommentText,CommentType') : Promise.resolve([] as Cmt[]),
  ])
  const g1 = L('ความคิดเห็นใน Ticket', 'Ticket comment'), g2 = L('ความคิดเห็นในโครงการ', 'Project comment')
  for (const c of tc) {
    if (!isAgent && c.CommentType === 'Internal') continue   // ผู้ใช้ทั่วไปไม่เห็นโน้ตภายใน
    const sn = c.CommentText && snippet(c.CommentText, term)
    if (sn && out.filter(h => h.group === g1).length < 8) out.push({ group: g1, icon: '💬', title: sn, sub: `Ticket #${c.TicketID}`, link: `/tickets/${c.TicketID}` })
  }
  for (const c of pc) {
    const sn = c.CommentText && snippet(c.CommentText, term)
    if (sn && out.filter(h => h.group === g2).length < 8) out.push({ group: g2, icon: '💬', title: sn, sub: L('โครงการ', 'Project') + ` #${c.ProjectID}`, link: `/projects/${c.ProjectID}?tab=comments`, tool: 'comments' })
  }
  return out
}

// ── ผู้ใช้ทั่วไป (ไม่ใช่ Agent) เห็นเฉพาะ Ticket ของตัวเอง ──
// ของตัวเอง = ตัวเองแจ้ง (CustomerEmail) · ถูกมอบหมาย (AssignedEmail) · เป็นสมาชิก Ticket (HD_TicketMembers)
let myTickets: { key: string; at: number; ids: Promise<Set<number>> } | null = null
function myTicketIds(emails: string[]): Promise<Set<number>> {
  const key = emails.join('|')
  if (myTickets && myTickets.key === key && Date.now() - myTickets.at < 120_000) return myTickets.ids
  const anyOf = (col: string) => emails.map(e => `${col} eq '${e.replace(/'/g, "''")}'`).join(' or ')
  const ids = Promise.all([
    spGet<{ id: number }>('HD_Tickets', `${anyOf('CustomerEmail')} or ${anyOf('AssignedEmail')}`, 'Id', undefined, 2000).catch(() => []),
    spGet<{ TicketID: number }>('HD_TicketMembers', anyOf('AgentEmail'), 'TicketID', undefined, 2000).catch(() => []),
  ]).then(([t, m]) => new Set([...t.map(x => x.id), ...m.map(x => x.TicketID)]))
  myTickets = { key, at: Date.now(), ids }
  return ids
}

const openFloat = (w: Parameters<ReturnType<typeof useFloatStore.getState>['open']>[0]) => useFloatStore.getState().open(w)
// id คงที่ต่อ path — เปิดผลเดิมซ้ำ = ดึงหน้าต่างเดิมขึ้นมา
const pathId = (p: string) => { let h = 0; for (let i = 0; i < p.length; i++) h = (h * 31 + p.charCodeAt(i)) | 0; return Math.abs(h) }

// ช่องค้นหาทั้งระบบ — Ctrl+K / ปุ่มค้นหาบนแถบหัว · ค้นเมนู + ทุกลิสต์ที่มีสิทธิ์ พร้อมกัน
export function SearchPalette() {
  const navigate = useNavigate()
  const tr = useT()
  const allowed = useAppStore(st => st.allowedPages)
  const user = useAppStore(st => st.user)
  const isAgent = AGENT_ROLES.includes(user?.role ?? '')
  const myEmails = useMemo(() => [...new Set([user?.email, user?.agentProfile?.EmailText].filter((x): x is string => !!x).map(x => x.trim()))], [user])
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<Hit[]>([])
  const [loading, setLoading] = useState(false)
  const [sel, setSel] = useState(0)
  const req = useRef(0)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen(o => !o) }
    }
    const onOpen = () => setOpen(true)
    window.addEventListener('keydown', onKey)
    window.addEventListener('hd-open-search', onOpen)
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('hd-open-search', onOpen) }
  }, [])
  useEffect(() => { if (open) setTimeout(() => input.current?.focus(), 0) }, [open])

  // เมนู — ค้นในเครื่อง ไม่ต้องรอ
  const pageHits = useMemo<Hit[]>(() => {
    const t = q.trim().toLowerCase()
    if (!t) return []
    return PAGES.filter(p => allowed?.has(p.key) && (tr(p.labelKey).toLowerCase().includes(t) || p.key.includes(t)))
      .slice(0, 5).map(p => ({ group: L('เมนู', 'Menu'), icon: '🧭', title: tr(p.labelKey), sub: p.path, link: p.path }))
  }, [q, allowed, tr])

  useEffect(() => {
    const term = q.trim().replace(/'/g, "''")
    const my = ++req.current
    if (term.length < 2) return
    const t = setTimeout(() => {
      setLoading(true)
      const srcs = SOURCES.filter(x => !x.page || allowed?.has(x.page))
      const cmts = searchComments(q.trim(), !!allowed?.has('projects'), isAgent).catch(() => [] as Hit[])
      Promise.all([...srcs.map(x =>
        spGet<Row>(x.list, x.fields.map(f => `substringof('${term}',${f})`).join(' or '), x.select, undefined, 6)
          .then(rows => rows.map(r => ({ group: x.group(), icon: x.icon, ...x.map(r, q.trim()) })))
          .catch(() => [] as Hit[]),
      ), cmts, isAgent ? Promise.resolve(null) : myTicketIds(myEmails)]).then(res => {
        if (my !== req.current) return
        const mine = res.pop() as Set<number> | null
        let flat = (res as Hit[][]).flat()
        // ไม่ใช่ Agent → ตัด Ticket และความคิดเห็นของ Ticket ที่ไม่ใช่ของตัวเองออก
        if (mine) flat = flat.filter(h => { const m = /^\/tickets\/(\d+)/.exec(h.link); return !m || mine.has(Number(m[1])) })
        setHits(flat); setSel(0)
        setLoading(false)
      })
    }, 300)
    return () => clearTimeout(t)
  }, [q, allowed, isAgent, myEmails])

  const short = q.trim().length < 2
  const all = useMemo(() => [...pageHits, ...(short ? [] : hits)], [pageHits, hits, short])

  if (!open) return null
  const close = () => { setOpen(false); setQ(''); setHits([]) }
  const go = (h: Hit) => {
    close()
    // อยู่ใน HUD → เปิดผลเป็นหน้าต่างลอยใน HUD ไม่ออกจาก HUD
    if (document.body.classList.contains('hud-on')) {
      // โครงการ / Task / โน้ต / ความคิดเห็นโครงการ → เลือกโครงการนั้นในแถบล่างของ HUD
      const pj = /^\/projects\/(\d+)/.exec(h.link)
      if (pj) { window.dispatchEvent(new CustomEvent('hd-hud-project', { detail: { id: Number(pj[1]), tool: h.tool } })); return }
      const m = /^\/(tickets|incidents)\/(\d+)$/.exec(h.link)
      if (m) openFloat({ kind: m[1] === 'tickets' ? 'ticket' : 'incident', id: Number(m[2]), title: h.title })
      else openFloat({ kind: 'page', id: pathId(h.link), path: h.link, title: `${h.icon} ${h.title}` })
      return
    }
    navigate(h.link)
  }
  const hud = document.body.classList.contains('hud-on')

  let last = ''
  return (
    <div className="fixed inset-0 z-[10050] flex items-start justify-center pt-[10vh] px-3 bg-black/40 backdrop-blur-[2px]" onMouseDown={close}>
      <div onMouseDown={e => e.stopPropagation()}
        className={`w-full max-w-2xl rounded-2xl shadow-2xl overflow-hidden border ${hud ? 'bg-slate-950/95 border-cyan-400/40 text-slate-200' : 'bg-white dark:bg-gray-900 border-gray-200 dark:border-gray-700'}`}>
        <div className={`flex items-center gap-2 px-4 py-3 border-b ${hud ? 'border-cyan-400/20' : 'border-gray-100 dark:border-gray-800'}`}>
          <Search size={18} className="text-gray-400 shrink-0" />
          <input ref={input} value={q} onChange={e => { setQ(e.target.value); setSel(0); if (e.target.value.trim().length < 2) setLoading(false) }}
            onKeyDown={e => {
              if (e.key === 'Escape') close()
              else if (e.key === 'ArrowDown') { e.preventDefault(); setSel(i => Math.min(all.length - 1, i + 1)) }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setSel(i => Math.max(0, i - 1)) }
              else if (e.key === 'Enter' && all[sel]) go(all[sel])
            }}
            placeholder={L('ค้นหาทุกอย่างใน Helpdesk — Ticket, โครงการ, Task, อุปกรณ์, Portal, คน, เมนู…', 'Search everything — tickets, projects, tasks, assets, portals, people, menus…')}
            className="flex-1 bg-transparent text-sm focus:outline-none" />
          {loading && !short && <Loader2 size={16} className="animate-spin text-gray-400" />}
          <kbd className="text-[10px] text-gray-400 border border-gray-300/40 rounded px-1.5 py-0.5">Esc</kbd>
        </div>
        <div className="max-h-[60vh] overflow-y-auto py-1">
          {q.trim().length < 2 && !pageHits.length && (
            <p className="px-4 py-6 text-center text-sm text-gray-400">{L('พิมพ์อย่างน้อย 2 ตัวอักษร · ↑↓ เลือก · Enter เปิด · Ctrl+K เปิด/ปิดได้ทุกหน้า', 'Type at least 2 characters · ↑↓ select · Enter open · Ctrl+K anywhere')}</p>
          )}
          {!short && !loading && !all.length && (
            <p className="px-4 py-6 text-center text-sm text-gray-400">{L('ไม่พบผลลัพธ์สำหรับ', 'No results for')} "{q}"</p>
          )}
          {all.map((h, i) => {
            const head = h.group !== last ? h.group : ''
            last = h.group
            return (
              <div key={i}>
                {head && <p className={`px-4 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wide ${hud ? 'text-cyan-400/80' : 'text-gray-400'}`}>{head}</p>}
                <button type="button" onMouseEnter={() => setSel(i)} onClick={() => go(h)}
                  className={`w-full flex items-center gap-3 px-4 py-2 text-left ${i === sel ? (hud ? 'bg-cyan-400/10' : 'bg-primary-50 dark:bg-gray-800') : ''}`}>
                  <span className="text-base shrink-0">{h.icon}</span>
                  <span className="min-w-0 flex-1">
                    <span className={`block text-sm truncate ${hud ? 'text-white' : 'text-gray-800 dark:text-gray-100'}`}>{h.title}</span>
                    {h.sub && <span className="block text-xs text-gray-400 truncate">{h.sub}</span>}
                  </span>
                  {i === sel && <CornerDownLeft size={14} className="text-gray-400 shrink-0" />}
                </button>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
