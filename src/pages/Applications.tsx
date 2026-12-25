import { useCallback, useEffect, useMemo, useState } from 'react'
import { hashQ } from '../utils/searchPalette'
import { useBoardLinks } from '../services/clipBoardLinks'
import { BoardLinkButton } from '../components/project/ClipLinks'
import { uiLocale } from '../utils/dateUtils'
import { AppWindow, ArrowLeft, ExternalLink, FolderOpen, Globe, Pencil, Plus, Search, Server, Siren, Ticket, Trash2, Building2 } from 'lucide-react'
import { Header } from '../components/layout/Header'
import { Button } from '../components/common/Button'
import { Modal } from '../components/common/Modal'
import { SkeletonCard } from '../components/common/Skeleton'
import { spGet, spCreate, spUpdate, spDelete } from '../services/sharepoint'
import { useAppStore } from '../store/useAppStore'
import { useCanEdit } from '../hooks/useCanEdit'
import { popoutUrl } from '../utils/popout'
import { parseIds, joinIds, type Application, type AppStatus } from '../types/application'
import { L } from '../i18n/labels'

// ── แอปพลิเคชัน: ผลงานของโครงการที่ส่งมอบให้ลูกค้าแล้ว ──
// รวม URL + บันทึก + ผูกโครงการ / Asset / Ticket / Incident / Portal ไว้ที่เดียว — ดูแลหลังส่งมอบได้ง่าย

const LIST = 'PM_Applications'

interface Opt { id: number; label: string; sub?: string; projectId?: number | null; portalId?: number | null; company?: string; status?: string }
const STATUS: { v: AppStatus; label: string; cls: string }[] = [
  { v: 'Active', get label() { return L('ใช้งานอยู่', 'Active') }, cls: 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300' },
  { v: 'Maintenance', get label() { return L('ปรับปรุง/ดูแล', 'Maintenance') }, cls: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300' },
  { v: 'Retired', get label() { return L('เลิกใช้แล้ว', 'Retired') }, cls: 'bg-gray-200 text-gray-600 dark:bg-gray-800 dark:text-gray-400' },
]
const statusOf = (s?: string) => STATUS.find(x => x.v === s) ?? STATUS[0]

/** สีจุดสถานะของรายการที่ผูก — เขียว = เรียบร้อย/ใช้งาน · ส้ม = กำลังทำ/ดูแล · ฟ้า = เปิดอยู่ · แดง = มีปัญหา · เทา = เลิกใช้ */
function statusTone(s?: string): string {
  const v = (s ?? '').toLowerCase()
  if (!v) return 'bg-gray-300'
  if (/(resolved|closed|done|completed|active|ออนไลน์|online)/.test(v)) return 'bg-green-500'
  if (/(progress|pending|waiting|maintenance|hold)/.test(v)) return 'bg-amber-500'
  if (/(open|new|assigned)/.test(v)) return 'bg-blue-500'
  if (/(down|fail|error|ติดต่อไม่ได้|critical)/.test(v)) return 'bg-red-500'
  if (/(retired|inactive|cancel)/.test(v)) return 'bg-gray-400'
  return 'bg-gray-300'
}
const STATUS_TH = (): Record<string, string> => ({
  Open: L('เปิดอยู่', 'Open'), 'In Progress': L('กำลังดำเนินการ', 'In Progress'), Pending: L('รอดำเนินการ', 'Pending'), Resolved: L('แก้แล้ว', 'Resolved'), Closed: L('ปิดแล้ว', 'Closed'),
  Active: L('ใช้งาน', 'Active'), Inactive: L('ไม่ได้ใช้', 'Inactive'), Maintenance: L('ซ่อมบำรุง', 'Maintenance'), Retired: L('ปลดระวาง', 'Retired'),
  // ค่าภายในจาก pingUrl / ระหว่างเช็ก — แปลตอนแสดงผลเท่านั้น
  'ออนไลน์': L('ออนไลน์', 'Online'), 'ติดต่อไม่ได้': L('ติดต่อไม่ได้', 'Unreachable'), 'กำลังเช็ก…': L('กำลังเช็ก…', 'Checking…'),
})
const thStatus = (s?: string) => (s ? STATUS_TH()[s] ?? s : '')

/** เช็กว่า URL ตอบไหม (ดูได้แค่ "ติดต่อได้/ไม่ได้" — เบราว์เซอร์ไม่ให้อ่านผลจริงของเว็บอื่น) */
async function pingUrl(url: string): Promise<'ออนไลน์' | 'ติดต่อไม่ได้'> {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 6000)
  try { await fetch(url, { mode: 'no-cors', cache: 'no-store', signal: ctl.signal }); return 'ออนไลน์' }
  catch { return 'ติดต่อไม่ได้' }
  finally { clearTimeout(t) }
}

interface Form { Title: string; URL: string; Note: string; Customer: string; Status: AppStatus; ProjectID: number | null; assets: number[]; tickets: number[]; incidents: number[]; portals: number[] }
const EMPTY: Form = { Title: '', URL: '', Note: '', Customer: '', Status: 'Active', ProjectID: null, assets: [], tickets: [], incidents: [], portals: [] }

/** เลือกหลายรายการ พร้อมช่องค้นหา (รายการที่เลือกแสดงเป็นชิปด้านบน) */
function MultiPick({ label, icon, options, value, onChange, hint }: { label: string; icon: React.ReactNode; options: Opt[]; value: number[]; onChange: (v: number[]) => void; hint?: string }) {
  const [q, setQ] = useState('')
  const picked = options.filter(o => value.includes(o.id))
  const shown = options.filter(o => !value.includes(o.id) && `${o.label} ${o.sub ?? ''}`.toLowerCase().includes(q.toLowerCase())).slice(0, 40)
  return (
    <div>
      <p className="flex items-center gap-1.5 text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">{icon} {label} {value.length > 0 && <span className="text-primary-600">({value.length})</span>}</p>
      {picked.length > 0 && (
        <div className="flex flex-wrap gap-1 mb-1.5">
          {picked.map(o => (
            <button key={o.id} type="button" onClick={() => onChange(value.filter(v => v !== o.id))} title={L('คลิกเพื่อเอาออก', 'Click to remove')}
              className="text-[11px] px-2 py-0.5 rounded-full bg-primary-50 text-primary-700 dark:bg-primary-900/30 dark:text-primary-300 hover:bg-red-50 hover:text-red-600">
              {o.label} ✕
            </button>
          ))}
        </div>
      )}
      <input value={q} onChange={e => setQ(e.target.value)} placeholder={hint ?? L('ค้นหาเพื่อเพิ่ม…', 'Search to add…')}
        className="w-full px-2.5 py-1.5 text-xs border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 focus:outline-none focus:ring-2 focus:ring-primary-500" />
      {q && (
        <div className="mt-1 max-h-36 overflow-y-auto rounded-lg border border-gray-200 dark:border-gray-700 divide-y divide-gray-100 dark:divide-gray-800">
          {shown.length === 0 ? <p className="px-2.5 py-2 text-xs text-gray-400">{L('ไม่พบ', 'Not found')}</p> : shown.map(o => (
            <button key={o.id} type="button" onClick={() => { onChange([...value, o.id]); setQ('') }}
              className="w-full text-left px-2.5 py-1.5 text-xs hover:bg-gray-50 dark:hover:bg-gray-800">
              {o.label}{o.sub && <span className="text-gray-400"> · {o.sub}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/** จุดสี + คำอ่านสถานะ ต่อท้ายชิป */
function Dot({ s }: { s?: string }) {
  if (!s) return null
  return <span className="inline-flex items-center gap-1 ml-1 pl-1.5 border-l border-gray-300 dark:border-gray-600 text-[10px] text-gray-500 dark:text-gray-400">
    <span className={`w-1.5 h-1.5 rounded-full ${statusTone(s)}`} />{thStatus(s)}
  </span>
}

export default function Applications() {
  const { addToast, allowedPages } = useAppStore()
  const boardEmail = useAppStore(s => s.user?.email)
  const board = useBoardLinks()
  const boardToggle = (k: 'portal' | 'note' | 'app', id: number, t: string) => {
    if (!boardEmail) return
    board.toggle(k, id, t, boardEmail)
      .then(on => addToast('success', on ? L('ผูกเข้ากระดานจดแล้ว', 'Linked to Clipboard') : L('เอาออกจากกระดานจดแล้ว', 'Removed from Clipboard')))
      .catch(() => addToast('error', L('ผูกไม่ได้ — ต้องมีคอลัมน์ LinksJSON ในลิสต์ HD_Clips', 'Cannot link — HD_Clips needs a LinksJSON column')))
  }
  const canEdit = useCanEdit('applications', ['Agent', 'Supervisor', 'Boss', 'Admin'])
  const [apps, setApps] = useState<Application[]>([])
  const [loading, setLoading] = useState(true)
  const [missing, setMissing] = useState(false)
  const [projects, setProjects] = useState<Opt[]>([])
  const [assets, setAssets] = useState<Opt[]>([])
  const [tickets, setTickets] = useState<Opt[]>([])
  const [incidents, setIncidents] = useState<Opt[]>([])
  const [portals, setPortals] = useState<(Opt & { url?: string })[]>([])
  const [search, setSearch] = useState(hashQ)
  const [statusFilter, setStatusFilter] = useState<'' | AppStatus>('')
  const [detail, setDetail] = useState<Application | null>(null)
  const [editing, setEditing] = useState<Application | null>(null)
  const [form, setForm] = useState<Form>(EMPTY)
  const [showModal, setShowModal] = useState(false)
  const [saving, setSaving] = useState(false)

  const load = useCallback(() => {
    spGet<Application>(LIST, undefined, undefined, 'Title asc', 1000)
      .then(r => { setApps(r); setMissing(false) })
      .catch(() => setMissing(true))
      .finally(() => setLoading(false))
  }, [])

  const [lastSync, setLastSync] = useState<Date | null>(null)
  const loadLinks = useCallback(() => {
    // รายการที่ผูก + สถานะ (ลิสต์ไหนไม่มีสิทธิ์ก็แค่ว่าง)
    setLastSync(new Date())
    spGet<{ id: number; Title: string; Company?: string }>('PM_Projects', undefined, 'Id,Title,Company', 'Title asc', 1000)
      .then(r => setProjects(r.map(p => ({ id: p.id, label: p.Title, company: p.Company })))).catch(() => {})
    spGet<{ id: number; Title: string; AssetCode?: string; Category?: string; PortalID?: number; Status?: string }>('IT_Assets', undefined, 'Id,Title,AssetCode,Category,PortalID,Status', 'Title asc', 2000)
      .then(r => setAssets(r.map(a => ({ id: a.id, label: a.Title, sub: [a.AssetCode, a.Category].filter(Boolean).join(' · '), portalId: a.PortalID, status: a.Status })))).catch(() => {})
    spGet<{ id: number; Title: string; TicketNumber?: string; Status?: string; ProjectID?: number }>('HD_Tickets', undefined, 'Id,Title,TicketNumber,Status,ProjectID', 'Id desc', 2000)
      .then(r => setTickets(r.map(t => ({ id: t.id, label: `${t.TicketNumber ? t.TicketNumber + ' ' : ''}${t.Title}`, sub: t.Status, status: t.Status, projectId: t.ProjectID })))).catch(() => {})
    spGet<{ id: number; Title: string; Severity?: string; Status?: string; ProjectID?: number }>('PM_Incidents', undefined, 'Id,Title,Severity,Status,ProjectID', 'Id desc', 2000)
      .then(r => setIncidents(r.map(i => ({ id: i.id, label: i.Title, sub: [i.Severity, i.Status].filter(Boolean).join(' · '), status: i.Status, projectId: i.ProjectID })))).catch(() => {})
    spGet<{ id: number; Title: string; URL?: string; Category?: string }>('IT_Portals', undefined, 'Id,Title,URL,Category', 'Title asc', 1000)
      .then(r => setPortals(r.map(p => ({ id: p.id, label: p.Title, sub: p.Category, url: p.URL })))).catch(() => {})
  }, [])

  // อัปเดตสถานะอัตโนมัติ: ทุก 30 วิ ขณะเปิดแท็บนี้อยู่ + ทันทีเมื่อกลับมาที่แท็บ (แท็บซ่อน = ไม่ยิง)
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') { load(); loadLinks() } }
    refresh()
    const t = window.setInterval(refresh, 30_000)
    document.addEventListener('visibilitychange', refresh)
    return () => { window.clearInterval(t); document.removeEventListener('visibilitychange', refresh) }
  }, [load, loadLinks])

  const byId = <T extends Opt>(list: T[]) => new Map(list.map(o => [o.id, o]))
  const projectMap = useMemo(() => byId(projects), [projects])
  const assetMap = useMemo(() => byId(assets), [assets])
  const ticketMap = useMemo(() => byId(tickets), [tickets])
  const incidentMap = useMemo(() => byId(incidents), [incidents])
  const portalMap = useMemo(() => byId(portals), [portals])

  // ── ดึงอัตโนมัติจากโครงการ: Asset ของโครงการ · Ticket/Incident ของโครงการ · Portal ที่ผูกกับ Asset เหล่านั้น · ลูกค้า (Company) ──
  // รวมกับที่เลือกไว้แล้ว (ไม่ลบของเดิม) — เลือกโครงการแล้วดึงให้เอง หรือกดปุ่ม "ดึงจากโครงการ" ซ้ำได้
  const [pulling, setPulling] = useState(false)
  const [pullNote, setPullNote] = useState('')
  async function pullFromProject(pid: number | null) {
    if (!pid) { setPullNote(''); return }
    setPulling(true)
    try {
      const pa = await spGet<{ AssetID?: number }>('PM_ProjectAssets', `ProjectID eq ${pid}`, 'AssetID', undefined, 1000).catch(() => [])
      const assetIds = pa.map(x => Number(x.AssetID)).filter(n => n > 0)
      const ticketIds = tickets.filter(t => t.projectId === pid).map(t => t.id)
      const incidentIds = incidents.filter(i => i.projectId === pid).map(i => i.id)
      const portalIds = assetIds.map(id => assetMap.get(id)?.portalId).filter((n): n is number => !!n && n > 0)
      const company = projectMap.get(pid)?.company
      setForm(f => {
        const add = (cur: number[], more: number[]) => [...new Set([...cur, ...more])]
        const next = { ...f, assets: add(f.assets, assetIds), tickets: add(f.tickets, ticketIds), incidents: add(f.incidents, incidentIds), portals: add(f.portals, portalIds), Customer: f.Customer || company || '' }
        const n = (k: 'assets' | 'tickets' | 'incidents' | 'portals') => next[k].length - f[k].length
        const parts = [[n('assets'), 'Asset'], [n('portals'), 'Portal'], [n('tickets'), 'Ticket'], [n('incidents'), 'Incident']].filter(([c]) => (c as number) > 0).map(([c, t]) => `${c} ${t}`)
        setPullNote(parts.length || (!f.Customer && company) ? L(`✨ ดึงจากโครงการแล้ว: ${[...parts, ...(!f.Customer && company ? ['ลูกค้า'] : [])].join(' · ')}`, `✨ Pulled from project: ${[...parts, ...(!f.Customer && company ? ['customer'] : [])].join(' · ')}`) : L('ไม่มีรายการใหม่จากโครงการนี้', 'No new items from this project'))
        return next
      })
    } finally { setPulling(false) }
  }

  // ── จิ้มรายการที่ผูก = โชว์ข้อมูลแบบ toast ในหน้าต่างนี้ (ไม่พาออกจากหน้า Application) ──
  // ปุ่ม "เปิดดู" ขึ้นเฉพาะคนที่มีสิทธิ์เข้าหน้านั้น และเปิดเป็นแท็บใหม่ — กลับมาหน้านี้ได้เสมอ
  type Peek = { kind: string; title: string; sub?: string; href?: string; external?: boolean }
  const [peek, setPeek] = useState<Peek | null>(null)
  // สถานะ Portal / URL แอป — เช็กตอนเปิดดูแอปนั้น (ไม่ยิงทุกการ์ดตอนโหลดหน้า)
  const [ping, setPing] = useState<Record<string, string>>({})
  const can = (k: string) => !!allowedPages?.has(k)
  const viewId = detail?.id
  useEffect(() => {
    const a = viewId ? apps.find(x => x.id === viewId) : undefined
    if (!a) return
    const urls = [a.URL, ...parseIds(a.PortalIDs).map(id => (portals.find(p => p.id === id) as (Opt & { url?: string }) | undefined)?.url)].filter((u): u is string => !!u && /^https?:/i.test(u))
    let alive = true
    const run = () => { if (document.visibilityState === 'visible') for (const u of urls) pingUrl(u).then(r => { if (alive) setPing(p => ({ ...p, [u]: r })) }) }
    run()
    const t = window.setInterval(run, 60_000)
    return () => { alive = false; window.clearInterval(t) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewId, apps.find(x => x.id === viewId)?.URL, apps.find(x => x.id === viewId)?.PortalIDs, portals.map(p => p.url).join('|')])
  const showPeek = (p: Peek) => setPeek(p)

  const openCreate = () => { setEditing(null); setForm(EMPTY); setPullNote(''); setShowModal(true) }
  const openEdit = (a: Application) => {
    setEditing(a); setPullNote('')
    setForm({
      Title: a.Title, URL: a.URL ?? '', Note: a.Note ?? '', Customer: a.Customer ?? '', Status: (a.Status as AppStatus) ?? 'Active',
      ProjectID: a.ProjectID ?? null, assets: parseIds(a.AssetIDs), tickets: parseIds(a.TicketIDs), incidents: parseIds(a.IncidentIDs), portals: parseIds(a.PortalIDs),
    })
    setShowModal(true)
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!form.Title.trim()) return
    setSaving(true)
    const payload = {
      Title: form.Title.trim(), URL: form.URL.trim() || null, Note: form.Note.trim() || null, Customer: form.Customer.trim() || null, Status: form.Status,
      ProjectID: form.ProjectID, AssetIDs: joinIds(form.assets), TicketIDs: joinIds(form.tickets), IncidentIDs: joinIds(form.incidents), PortalIDs: joinIds(form.portals),
    }
    // คอลัมน์ไหนยังไม่ได้สร้างในลิสต์ → SharePoint ตอบ "The property 'X' does not exist"
    // ตัดคอลัมน์นั้นออกแล้วบันทึกส่วนที่เหลือก่อน + บอกชื่อคอลัมน์ที่ขาดทั้งหมด (ไม่ใช่ล้มทั้งก้อน)
    const data: Record<string, unknown> = { ...payload }
    const missingCols: string[] = []
    try {
      for (let i = 0; i < 12; i++) {
        try {
          if (editing) await spUpdate(LIST, editing.id, data)
          else await spCreate(LIST, data)
          break
        } catch (err) {
          const m = /property '([^']+)' does not exist/i.exec(String((err as Error)?.message ?? err))
          if (!m || !(m[1] in data)) throw err
          missingCols.push(m[1]); delete data[m[1]]
        }
      }
      if (missingCols.length) addToast('error', L(`บันทึกแล้ว แต่ลิสต์ PM_Applications ยังไม่มีคอลัมน์: ${missingCols.join(', ')} — ข้อมูลช่องนั้นจึงยังไม่ถูกเก็บ (สร้างคอลัมน์ตาม docs/Applications-Setup.md แล้วบันทึกใหม่)`, `Saved, but list PM_Applications is missing columns: ${missingCols.join(', ')} — those fields were not stored (create the columns per docs/Applications-Setup.md and save again)`))
      else addToast('success', editing ? L('บันทึกการแก้ไขแล้ว', 'Changes saved') : L('เพิ่มแอปพลิเคชันแล้ว', 'Application added'))
      setShowModal(false); load()
    } catch { addToast('error', L('บันทึกไม่สำเร็จ — ตรวจว่ามีลิสต์ PM_Applications และคอลัมน์ครบ (docs/Applications-Setup.md)', 'Save failed — check that list PM_Applications exists with all columns (docs/Applications-Setup.md)')) }
    finally { setSaving(false) }
  }

  async function remove(a: Application) {
    if (!window.confirm(L(`ลบแอปพลิเคชัน "${a.Title}"?\n(ไม่กระทบโครงการ / Ticket / Asset ที่ผูกไว้)`, `Delete Application "${a.Title}"?\n(Linked projects / Tickets / Assets are not affected)`))) return
    try { await spDelete(LIST, a.id); setApps(p => p.filter(x => x.id !== a.id)); setDetail(null); addToast('success', L('ลบแล้ว', 'Deleted')) }
    catch { addToast('error', L('ลบไม่สำเร็จ', 'Delete failed')) }
  }

  const filtered = apps.filter(a => (!statusFilter || (a.Status ?? 'Active') === statusFilter) &&
    [a.Title, a.URL, a.Customer, a.Note, a.ProjectID ? projectMap.get(a.ProjectID)?.label : ''].some(s => (s ?? '').toLowerCase().includes(search.toLowerCase())))

  // Ticket/Incident ของโครงการที่เลือก ขึ้นก่อน (ส่วนใหญ่ผูกกับโครงการเดียวกัน)
  const sortByProject = (list: Opt[]) => form.ProjectID ? [...list].sort((a, b) => Number(b.projectId === form.ProjectID) - Number(a.projectId === form.ProjectID)) : list
  const view = detail ? apps.find(a => a.id === detail.id) ?? detail : null
  const inputClass = 'w-full px-3 py-2 text-sm border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 focus:outline-none focus:ring-2 focus:ring-primary-500'
  const labelClass = 'block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1'
  const chip = 'inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-primary-50 hover:text-primary-700 dark:hover:bg-primary-900/30'

  // งานที่ยังไม่ปิด (Ticket/Incident) — โชว์บนการ์ดให้เห็นว่าแอปไหนมีเรื่องค้าง
  const openOf = (ids: number[], map: Map<number, Opt>) => ids.filter(id => !/(resolved|closed|done|completed)/i.test(map.get(id)?.status ?? '')).length
  const counts = (a: Application) => [
    { icon: <Server size={11} />, n: parseIds(a.AssetIDs).length, t: 'Asset' },
    { icon: <Ticket size={11} />, n: parseIds(a.TicketIDs).length, t: 'Ticket', open: openOf(parseIds(a.TicketIDs), ticketMap) },
    { icon: <Siren size={11} />, n: parseIds(a.IncidentIDs).length, t: 'Incident', open: openOf(parseIds(a.IncidentIDs), incidentMap) },
    { icon: <Globe size={11} />, n: parseIds(a.PortalIDs).length, t: 'Portal' },
  ].filter(c => c.n > 0)

  return (
    <div>
      <Header title="Application" />
      <div className="p-4 md:p-6 space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 flex-1 min-w-[14rem] bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-lg px-3 py-2">
            <Search size={16} className="text-gray-400" />
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder={L('ค้นหาชื่อแอป, URL, ลูกค้า, โครงการ…', 'Search app name, URL, customer, project…')} className="flex-1 bg-transparent text-sm focus:outline-none" />
          </div>
          <select value={statusFilter} onChange={e => setStatusFilter(e.target.value as '' | AppStatus)} className="px-3 py-2 text-sm border border-gray-200 dark:border-gray-800 rounded-lg bg-white dark:bg-gray-900">
            <option value="">{L('ทุกสถานะ', 'All statuses')}</option>
            {STATUS.map(s => <option key={s.v} value={s.v}>{s.label}</option>)}
          </select>
          {lastSync && <span className="text-[11px] text-gray-400 flex items-center gap-1" title={L('อัปเดตสถานะอัตโนมัติทุก 30 วินาที', 'Status auto-refreshes every 30 seconds')}><span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" /> {L('สด', 'Live')} · {lastSync.toLocaleTimeString(uiLocale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>}
          {canEdit && <Button onClick={openCreate}><Plus size={15} /> {L('เพิ่มแอปพลิเคชัน', 'Add Application')}</Button>}
        </div>

        {missing && (
          <div className="p-3 rounded-xl border border-amber-200 bg-amber-50 dark:bg-amber-900/20 dark:border-amber-800 text-sm text-amber-800 dark:text-amber-300">
            {L('ยังไม่มีลิสต์', 'List')} <b>PM_Applications</b> {L('บน SharePoint — สร้างตามคู่มือ', 'does not exist on SharePoint yet — create it per')} <code>docs/Applications-Setup.md</code> {L('แล้วรีเฟรชหน้านี้', 'then refresh this page')}
          </div>
        )}

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">{[...Array(6)].map((_, i) => <SkeletonCard key={i} />)}</div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <AppWindow size={40} className="mx-auto mb-3 opacity-30" />
            <p className="text-sm">{apps.length ? L('ไม่พบตามที่ค้นหา', 'No matches found') : L('ยังไม่มีแอปพลิเคชัน — กด "เพิ่มแอปพลิเคชัน" เพื่อบันทึกผลงานที่ส่งมอบลูกค้าแล้ว', 'No Applications yet — click "Add Application" to record work delivered to customers')}</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filtered.map(a => {
              const st = statusOf(a.Status), proj = a.ProjectID ? projectMap.get(a.ProjectID) : undefined
              return (
                <div key={a.id} onClick={() => setDetail(a)} role="button" tabIndex={0}
                  onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setDetail(a) } }}
                  className="subpanel bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl p-4 cursor-pointer hover:border-primary-400 dark:hover:border-primary-600 hover:shadow-md transition-all focus:outline-none focus:ring-2 focus:ring-primary-500">
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div className="min-w-0 flex items-center gap-2">
                      <span className="p-1.5 rounded-lg bg-primary-50 dark:bg-primary-900/30 text-primary-600"><AppWindow size={16} /></span>
                      <h3 className="font-semibold text-sm text-gray-900 dark:text-gray-100 truncate">{a.Title}</h3>
                    </div>
                    <span className="shrink-0 flex items-center gap-1">
                      <BoardLinkButton k="app" id={a.id} title={a.Title} linked={board.linked('app', a.id)} onToggle={boardToggle} />
                      <span className={`text-[10px] px-2 py-0.5 rounded-full ${st.cls}`}>{st.label}</span>
                    </span>
                  </div>
                  <div className="space-y-1 text-xs text-gray-600 dark:text-gray-300">
                    {a.URL && <p className="flex items-center gap-1.5"><ExternalLink size={12} className="text-gray-400" /> <a href={a.URL} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()} className="text-primary-600 hover:underline truncate">{a.URL}</a></p>}
                    {proj && <p className="flex items-center gap-1.5"><FolderOpen size={12} className="text-gray-400" /> <span className="truncate">{proj.label}</span></p>}
                    {a.Customer && <p className="flex items-center gap-1.5"><Building2 size={12} className="text-gray-400" /> <span className="truncate">{a.Customer}</span></p>}
                    {a.Note && <p className="text-gray-500 line-clamp-2 pt-1">{a.Note}</p>}
                  </div>
                  {counts(a).length > 0 && (
                    <div className="mt-3 pt-2.5 border-t border-gray-100 dark:border-gray-800 flex flex-wrap gap-1.5">
                      {counts(a).map(c => <span key={c.t} className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300">{c.icon} {c.n} {c.t}{'open' in c && c.open ? <span className="ml-0.5 px-1.5 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300">{L('ค้าง', 'open')} {c.open}</span> : null}</span>)}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* รายละเอียด — แบ่งจอ: ซ้าย 1/4 ข้อมูลแอป · ขวา 3/4 หน้าที่จิ้มเปิดดู (ฝังในหน้านี้ ไม่พาออก) */}
      {view && (() => {
        const st = statusOf(view.Status), proj = view.ProjectID ? projectMap.get(view.ProjectID) : undefined
        const section = (title: string, icon: React.ReactNode, items: React.ReactNode[]) => items.length > 0 && (
          <div>
            <p className="flex items-center gap-1.5 text-xs font-semibold text-gray-500 mb-1.5">{icon} {title} ({items.length})</p>
            <div className="flex flex-wrap gap-1.5">{items}</div>
          </div>
        )
        const on = (k: string, t: string) => peek?.kind === k && peek.title === t ? ' ring-2 ring-primary-400' : ''
        const close = () => { setDetail(null); setPeek(null) }
        return (
          <div className="fixed inset-0 z-40 flex flex-col md:flex-row bg-gray-50 dark:bg-gray-950">
            {/* ── ซ้าย 1/4 ── */}
            <aside className="md:w-1/4 md:min-w-[260px] max-h-[45vh] md:max-h-none overflow-y-auto border-b md:border-b-0 md:border-r border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-4 space-y-4">
              <div className="flex items-start gap-2">
                <button type="button" onClick={close} title={L('กลับรายการ', 'Back to list')} className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800"><ArrowLeft size={16} /></button>
                <div className="min-w-0 flex-1">
                  <h2 className="font-semibold text-sm break-words">{view.Title}</h2>
                  <div className="flex flex-wrap items-center gap-1.5 mt-1">
                    <span className={`text-[10px] px-2 py-0.5 rounded-full ${st.cls}`}>{st.label}</span>
                    {view.Customer && <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-gray-100 dark:bg-gray-800"><Building2 size={10} /> {view.Customer}</span>}
                  </div>
                </div>
              </div>
              {view.URL && <button type="button" onClick={() => showPeek({ kind: L('แอปพลิเคชัน', 'Application'), title: view.Title, sub: view.URL, href: view.URL, external: true })}
                className={`w-full text-left inline-flex items-center gap-1.5 text-xs text-primary-600 hover:underline break-all rounded${on(L('แอปพลิเคชัน', 'Application'), view.Title)}`}><ExternalLink size={13} className="shrink-0" /> {view.URL}<Dot s={ping[view.URL] ?? 'กำลังเช็ก…'} /></button>}
              {proj && <p className="text-xs"><FolderOpen size={13} className="inline mr-1 text-gray-400" />{L('โครงการ', 'Project')}: <button type="button" onClick={() => showPeek({ kind: L('โครงการ', 'Project'), title: proj.label, sub: proj.company, href: can('projects') ? `/projects/${proj.id}` : undefined })} className={`text-primary-600 hover:underline rounded${on(L('โครงการ', 'Project'), proj.label)}`}>{proj.label}</button></p>}
              {view.Note && <div className="p-2.5 rounded-lg bg-gray-50 dark:bg-gray-800/50 text-xs whitespace-pre-wrap">{view.Note}</div>}
              {section('Asset', <Server size={13} />, parseIds(view.AssetIDs).map(id => { const o = assetMap.get(id), t = o?.label ?? `#${id}`; return <button type="button" key={id} className={chip + on('Asset', t)} onClick={() => showPeek({ kind: 'Asset', title: t, sub: o?.sub, href: can('assets') ? `/assets?id=${id}` : undefined })}><Server size={10} /> {t}<Dot s={o?.status} /></button> }))}
              {section('Ticket', <Ticket size={13} />, parseIds(view.TicketIDs).map(id => { const o = ticketMap.get(id), t = o?.label ?? `#${id}`; return <button type="button" key={id} className={chip + on('Ticket', t)} onClick={() => showPeek({ kind: 'Ticket', title: t, sub: o?.sub ? L(`สถานะ: ${o.sub}`, `Status: ${o.sub}`) : undefined, href: can('my-work') || can('dashboard') ? `/tickets/${id}` : undefined })}><Ticket size={10} /> {t}<Dot s={o?.status} /></button> }))}
              {section('Incident', <Siren size={13} />, parseIds(view.IncidentIDs).map(id => { const o = incidentMap.get(id), t = o?.label ?? `#${id}`; return <button type="button" key={id} className={chip + on('Incident', t)} onClick={() => showPeek({ kind: 'Incident', title: t, sub: o?.sub, href: can('my-work') || can('dashboard') ? `/incidents/${id}` : undefined })}><Siren size={10} /> {t}<Dot s={o?.status} /></button> }))}
              {section('Portal', <Globe size={13} />, parseIds(view.PortalIDs).map(id => {
                const p = portalMap.get(id) as (Opt & { url?: string }) | undefined, t = p?.label ?? `#${id}`
                return <button type="button" key={id} className={chip + on('Portal', t)} onClick={() => showPeek({ kind: 'Portal', title: t, sub: [p?.sub, p?.url].filter(Boolean).join(' · ') || undefined, href: can('portals') ? (p?.url || '/portals') : undefined, external: !!p?.url })}><Globe size={10} /> {t}<Dot s={p?.url ? ping[p.url] ?? 'กำลังเช็ก…' : undefined} /></button>
              }))}
              {canEdit && (
                <div className="flex gap-2 pt-2 border-t border-gray-100 dark:border-gray-800">
                  <Button size="sm" variant="secondary" onClick={() => { close(); openEdit(view) }}><Pencil size={13} /> {L('แก้ไข', 'Edit')}</Button>
                  <Button size="sm" variant="danger" onClick={() => remove(view)}><Trash2 size={13} /> {L('ลบ', 'Delete')}</Button>
                </div>
              )}
            </aside>

            {/* ── ขวา 3/4: หน้าที่จิ้ม ── */}
            <section className="flex-1 min-h-0 flex flex-col">
              {peek ? (<>
                <div className="flex items-center gap-2 px-3 py-2 border-b border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 text-xs">
                  <span className="text-gray-400 uppercase tracking-wide text-[10px]">{peek.kind}</span>
                  <span className="font-semibold truncate flex-1">{peek.title}</span>
                  {peek.href && <a href={peek.external ? peek.href : popoutUrl(peek.href)} target="_blank" rel="noopener noreferrer" title={L('เปิดในแท็บใหม่', 'Open in new tab')} className="inline-flex items-center gap-1 px-2 py-1 rounded-full border border-gray-200 dark:border-gray-700 hover:text-primary-600"><ExternalLink size={11} /> {L('แท็บใหม่', 'New tab')}</a>}
                  <button type="button" onClick={() => setPeek(null)} className="p-1 text-gray-400 hover:text-gray-700">✕</button>
                </div>
                {peek.href && !peek.external ? (
                  // หน้าในระบบเดียวกัน — ฝังแบบไม่มีเมนูข้าง (?popout=1) ล็อกอินเดิมใช้ต่อได้เลย
                  <iframe key={peek.href} src={popoutUrl(peek.href)} title={peek.title} className="flex-1 w-full border-0 bg-white dark:bg-gray-950" />
                ) : peek.href && peek.external ? (
                  <div className="flex-1 flex flex-col">
                    <p className="px-3 py-1.5 text-[11px] text-amber-700 bg-amber-50 dark:bg-amber-900/20 dark:text-amber-300">{L('เว็บภายนอกบางแห่งไม่ยอมให้ฝังในหน้าอื่น — ถ้าหน้าว่าง ให้กด "แท็บใหม่" ด้านบน', 'Some external sites block embedding — if the page is blank, click "New tab" above')}</p>
                    <iframe key={peek.href} src={peek.href} title={peek.title} className="flex-1 w-full border-0 bg-white" referrerPolicy="no-referrer" />
                  </div>
                ) : (
                  <div className="flex-1 flex items-center justify-center p-6">
                    <div className="max-w-sm text-center space-y-2 p-5 rounded-2xl border border-blue-200 bg-blue-50 text-blue-900 dark:bg-blue-900/20 dark:border-blue-800 dark:text-blue-100">
                      <p className="font-semibold break-words">{peek.title}</p>
                      {peek.sub && <p className="text-xs opacity-80 break-all">{peek.sub}</p>}
                      <p className="text-[11px] opacity-70">{L('คุณไม่มีสิทธิ์เปิดหน้านี้ — ดูได้เฉพาะข้อมูลสรุป', 'You do not have access to this page — summary only')}</p>
                    </div>
                  </div>
                )}
              </>) : (
                <div className="flex-1 flex items-center justify-center p-6 text-center text-gray-400">
                  <div className="space-y-2">
                    <AppWindow size={44} className="mx-auto opacity-30" />
                    <p className="text-sm">{L('เลือก URL · โครงการ · Asset · Ticket · Incident · Portal ทางซ้าย เพื่อเปิดดูที่นี่', 'Select a URL · Project · Asset · Ticket · Incident · Portal on the left to view it here')}</p>
                  </div>
                </div>
              )}
            </section>
          </div>
        )
      })()}

      {/* เพิ่ม / แก้ไข */}
      <Modal open={showModal} onClose={() => setShowModal(false)} title={editing ? L('แก้ไขแอปพลิเคชัน', 'Edit Application') : L('เพิ่มแอปพลิเคชัน', 'Add Application')} size="lg">
        <form onSubmit={save} className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="md:col-span-2">
              <label className={labelClass}>{L('ชื่อแอปพลิเคชัน', 'Application name')} *</label>
              <input required value={form.Title} onChange={e => setForm(f => ({ ...f, Title: e.target.value }))} className={inputClass} placeholder={L('เช่น ระบบใบเสนอราคา (Power Apps)', 'e.g. Quotation system (Power Apps)')} />
            </div>
            <div className="md:col-span-2">
              <label className={labelClass}>URL</label>
              <input value={form.URL} onChange={e => setForm(f => ({ ...f, URL: e.target.value }))} className={inputClass} placeholder="https://…" />
            </div>
            <div>
              <label className={labelClass}>{L('โครงการ', 'Project')}</label>
              <select value={form.ProjectID ?? ''} onChange={e => { const pid = e.target.value ? Number(e.target.value) : null; setForm(f => ({ ...f, ProjectID: pid })); void pullFromProject(pid) }} className={inputClass}>
                <option value="">{L('— ไม่ผูก —', '— None —')}</option>
                {projects.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
              </select>
            </div>
            <div>
              <label className={labelClass}>{L('สถานะ', 'Status')}</label>
              <select value={form.Status} onChange={e => setForm(f => ({ ...f, Status: e.target.value as AppStatus }))} className={inputClass}>
                {STATUS.map(s => <option key={s.v} value={s.v}>{s.label}</option>)}
              </select>
            </div>
            <div className="md:col-span-2">
              <label className={labelClass}>{L('ลูกค้า / ผู้ใช้งาน', 'Customer / Users')}</label>
              <input value={form.Customer} onChange={e => setForm(f => ({ ...f, Customer: e.target.value }))} className={inputClass} placeholder={L('ชื่อบริษัทหรือหน่วยงานที่ใช้งาน', 'Company or department using it')} />
            </div>
            <div className="md:col-span-2">
              <label className={labelClass}>{L('บันทึก (Note)', 'Notes')}</label>
              <textarea rows={3} value={form.Note} onChange={e => setForm(f => ({ ...f, Note: e.target.value }))} className={inputClass} placeholder={L('ข้อมูลการส่งมอบ, วิธีใช้, ผู้ติดต่อ, ข้อควรระวัง…', 'Handover details, usage, contacts, caveats…')} />
            </div>
          </div>
          <div className="flex items-center gap-2 pt-2 border-t border-gray-100 dark:border-gray-800 text-xs">
            <span className="flex-1 text-gray-500">{pulling ? L('กำลังดึงข้อมูลจากโครงการ…', 'Pulling data from project…') : pullNote || L('เลือกโครงการแล้วระบบจะดึง Asset · Portal · Ticket · Incident · ลูกค้า ของโครงการมาให้อัตโนมัติ (แก้/เอาออกได้)', 'Pick a project to auto-pull its Assets · Portals · Tickets · Incidents · customer (editable/removable)')}</span>
            {form.ProjectID && <button type="button" onClick={() => void pullFromProject(form.ProjectID)} disabled={pulling} className="px-2.5 py-1 rounded-full border border-primary-300 text-primary-700 dark:text-primary-300 hover:bg-primary-50 dark:hover:bg-primary-900/30 disabled:opacity-50">↻ {L('ดึงจากโครงการ', 'Pull from project')}</button>}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <MultiPick label="Asset" icon={<Server size={12} />} options={assets} value={form.assets} onChange={v => setForm(f => ({ ...f, assets: v }))} hint={L('ค้นหาเครื่อง / Asset…', 'Search device / Asset…')} />
            <MultiPick label="Portal" icon={<Globe size={12} />} options={portals} value={form.portals} onChange={v => setForm(f => ({ ...f, portals: v }))} hint={L('ค้นหา Portal…', 'Search Portal…')} />
            <MultiPick label="Ticket" icon={<Ticket size={12} />} options={sortByProject(tickets)} value={form.tickets} onChange={v => setForm(f => ({ ...f, tickets: v }))} hint={L('ค้นหาเลข Ticket / หัวข้อ…', 'Search Ticket number / subject…')} />
            <MultiPick label="Incident" icon={<Siren size={12} />} options={sortByProject(incidents)} value={form.incidents} onChange={v => setForm(f => ({ ...f, incidents: v }))} hint={L('ค้นหา Incident…', 'Search Incident…')} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setShowModal(false)}>{L('ยกเลิก', 'Cancel')}</Button>
            <Button type="submit" disabled={saving}>{saving ? L('กำลังบันทึก…', 'Saving…') : editing ? L('บันทึกการแก้ไข', 'Save changes') : L('เพิ่มแอปพลิเคชัน', 'Add Application')}</Button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
