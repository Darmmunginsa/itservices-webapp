import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { L, label } from '../../i18n/labels'
import { NoteGate } from '../common/NoteGate'
import { useNoteAccess } from '../../services/noteAccess'
import { TaskReminder } from './TaskReminder'
import { ArrowUp, ArrowDown, ChevronsUpDown, Search, X, Server, Cpu, ShieldCheck, History, Plus, ArrowLeft, Globe, ExternalLink, Copy, ChevronDown, FileBadge, Shield } from 'lucide-react'
import { spGet, spCreate, spUpdate } from '../../services/sharepoint'
import { useAppStore } from '../../store/useAppStore'
import type { Asset } from '../../types/asset'
import type { Portal } from '../../types/portal'
import { formatDate } from '../../utils/dateUtils'
import { AttachmentSection } from '../common/AttachmentSection'
import { useCanEdit } from '../../hooks/useCanEdit'
import { LOT_LIST } from '../../utils/assetLots'

// ── Inventory ของ VM / Server (แนว PDQ Inventory) ──
// ซ้าย = ตารางเครื่อง · ขวา = รายละเอียด + ประวัติการ Patch/Upgrade ที่บันทึกต่อเนื่องได้
// ประวัติเก็บในลิสต์ IT_AssetPatchLog (ต้องสร้างก่อน — ถ้ายังไม่มี จะบอกวิธีสร้างแทนการพัง)

export interface PatchLog {
  id: number
  Title: string          // ทำอะไร เช่น "ติดตั้ง KB5034441", "Upgrade OpenSSL 3.0.13"
  AssetID: number
  ChangeType?: string    // Patch / Upgrade / Config / Scan / Other
  RefNo?: string         // KB / CVE / เลข Ticket
  Detail?: string
  DoneDate?: string
  DoneBy?: string
  DoneByEmail?: string
}

const LOG_LIST = 'IT_AssetPatchLog'
const TYPES = ['Patch', 'Upgrade', 'Config', 'Scan', 'Other'] as const
const TYPE_COLOR: Record<string, string> = {
  Patch: 'bg-emerald-500/15 text-emerald-400', Upgrade: 'bg-cyan-500/15 text-cyan-300',
  Config: 'bg-violet-500/15 text-violet-300', Scan: 'bg-amber-500/15 text-amber-300', Other: 'bg-gray-500/15 text-gray-300',
}
const DAY = 86_400_000

function ageColor(now: number, last?: string) {
  if (!last) return 'text-rose-400'
  const d = (now - new Date(last).getTime()) / DAY
  return d > 90 ? 'text-rose-400' : d > 30 ? 'text-amber-300' : 'text-emerald-400'
}

type SortKey = 'name' | 'owner' | 'os' | 'status' | 'patch' | 'logs' | 'issuer' | 'expiry' | 'imperva'
const VM_COLS = (): [SortKey, string][] => [['name', L('เครื่อง', 'Machine')], ['owner', L('ผู้ดูแล', 'Owner')], ['os', 'OS'], ['status', L('สถานะ', 'Status')], ['patch', L('Patch ล่าสุด', 'Last Patch')], ['logs', L('บันทึก', 'Logs')]]
const CERT_COLS = (): [SortKey, string][] => [['name', 'Certificate'], ['owner', L('ผู้ดูแล', 'Owner')], ['issuer', L('ผู้ออก', 'Issuer')], ['expiry', L('หมดอายุ', 'Expiry')], ['imperva', 'Imperva'], ['logs', L('บันทึก', 'Logs')]]
const CERT_TYPES = ['Renew', 'Imperva', 'Config', 'Other'] as const
TYPE_COLOR.Renew = 'bg-emerald-500/15 text-emerald-400'
TYPE_COLOR.Imperva = 'bg-sky-500/15 text-sky-300'

type Kind = 'vm' | 'cert'
type InvAsset = Asset & { Imperva?: string }   // Imperva: 'Pass' | 'Fail' | '' (ยังไม่ตรวจ)

// วันที่เหลือก่อนหมดอายุ (ติดลบ = หมดแล้ว)
const daysLeft = (now: number, exp?: string) => (exp ? Math.floor((new Date(exp).getTime() - now) / DAY) : null)
function expiryView(d: number | null) {
  if (d == null) return { text: L('ไม่ระบุ', 'Not set'), cls: 'text-gray-400' }
  if (d < 0) return { text: L(`หมดแล้ว ${-d} วัน`, `Expired ${-d} days ago`), cls: 'text-rose-400 font-semibold' }
  const left = L(`เหลือ ${d} วัน`, `${d} days left`)
  if (d <= 30) return { text: left, cls: 'text-rose-400' }
  if (d <= 60) return { text: left, cls: 'text-amber-300' }
  return { text: left, cls: 'text-emerald-400' }
}
function ImpervaBadge({ v }: { v?: string }) {
  if (v === 'Pass') return <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/15 text-emerald-400">✓ {L('ผ่าน', 'Pass')}</span>
  if (v === 'Fail') return <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-rose-500/15 text-rose-400">✗ {L('ไม่ผ่าน', 'Fail')}</span>
  return <span className="px-1.5 py-0.5 rounded text-[10px] bg-gray-500/15 text-gray-400">? {L('ยังไม่ตรวจ', 'Not checked')}</span>
}

export function VmInventory({ projectAssetIds, onClose }: { projectAssetIds: Set<number>; onClose: () => void }) {
  const { user, addToast } = useAppStore()
  const canEditFiles = useCanEdit('assets', ['Admin', 'Boss'])   // สิทธิ์เดียวกับหน้า IT Assets
  const [all, setAll] = useState<InvAsset[]>([])
  // VM / Server หรือ Certificate — ใช้ตาราง ตัวกรอง และฟอร์มบันทึกชุดเดียวกัน
  const [kind, setKind] = useState<Kind>('vm')
  const [impervaMissing, setImpervaMissing] = useState(false)
  const assets = useMemo(() => all.filter(a => (kind === 'cert' ? a.Category === 'Certificate' : a.Category === 'VM' || a.Category === 'Server')), [all, kind])
  const COLS = kind === 'cert' ? CERT_COLS() : VM_COLS()
  // เรียงตาราง — กดหัวคอลัมน์ซ้ำเพื่อสลับ น้อย→มาก / มาก→น้อย
  const [sort, setSort] = useState<{ k: SortKey; dir: 1 | -1 }>({ k: 'name', dir: 1 })
  const [logs, setLogs] = useState<PatchLog[]>([])
  const [portals, setPortals] = useState<Portal[]>([])
  const [portalOpen, setPortalOpen] = useState(false)
  const [logMissing, setLogMissing] = useState(false)
  const [loading, setLoading] = useState(true)
  const [q, setQ] = useState('')
  // ตัวกรอง — ค่าว่าง = ทั้งหมด
  const NO_F = { cat: '', owner: '', os: '', status: '', age: '', issuer: '', exp: '', imp: '' }
  const [f, setF] = useState(NO_F)
  const setFilter = (k: keyof typeof f, v: string) => setF(x => ({ ...x, [k]: v }))
  // "ทั้งหมด" (ทุกเครื่องในระบบ) ให้เฉพาะ Admin — คนอื่นเห็นแค่ที่ผูกกับโครงการ
  const isAdmin = user?.role === 'Admin'
  const { canSee } = useNoteAccess()
  const [scopePick, setScope] = useState<'project' | 'all'>(projectAssetIds.size ? 'project' : 'all')
  const scope = isAdmin ? scopePick : 'project'
  const [selId, setSelId] = useState<number | null>(null)
  const [now] = useState(() => Date.now())
  const today = new Date(now).toISOString().slice(0, 10)
  const blank = { type: kind === 'cert' ? 'Renew' : 'Patch', title: '', ref: '', detail: '', date: today, newOS: '', newExp: '', imp: 'Pass' }
  const [form, setForm] = useState(blank)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    const [a, l] = await Promise.all([
      // กรองประเภทในเบราว์เซอร์ — กรองฝั่ง SharePoint ด้วยคอลัมน์ไม่มี index จะโดนเพดาน 5,000 แถว
      (async () => {
        const base = 'Id,Title,AssetCode,Category,Status,OS,IPAddress,Spec,AssignedTo,Note,Vendor,PortalID,PortalURL,ExpiryDate,AppName,LotID,Modified'
        const keep = (r: InvAsset[]) => r.filter(x => ['VM', 'Server', 'Certificate'].includes(x.Category)).sort((x, y) => x.Title.localeCompare(y.Title))
        // คอลัมน์ Imperva อาจยังไม่ได้สร้าง → ถอยไปอ่านแบบไม่มีคอลัมน์นี้
        try { const r = await spGet<InvAsset>('IT_Assets', undefined, `${base},Imperva`, 'Id desc', 5000); setImpervaMissing(false); return keep(r) }
        catch { setImpervaMissing(true); return keep(await spGet<InvAsset>('IT_Assets', undefined, base, 'Id desc', 5000).catch(() => [] as InvAsset[])) }
      })(),
      spGet<PatchLog>(LOG_LIST, undefined, 'Id,Title,AssetID,ChangeType,RefNo,Detail,DoneDate,DoneBy,DoneByEmail', 'Id desc', 5000)
        .then(r => { setLogMissing(false); return r })
        .catch(() => { setLogMissing(true); return [] as PatchLog[] }),
    ])
    setAll(a); setLogs(l); setLoading(false)
    spGet<Portal>('IT_Portals', undefined, 'Id,Title,URL,Category,Username,Note', 'Title asc', 2000).then(setPortals).catch(() => {})
  }, [])
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load() }, [load])

  const byAsset = useMemo(() => {
    const m = new Map<number, PatchLog[]>()
    for (const l of logs) { const arr = m.get(l.AssetID) ?? []; arr.push(l); m.set(l.AssetID, arr) }
    for (const arr of m.values()) arr.sort((x, y) => (y.DoneDate ?? '').localeCompare(x.DoneDate ?? '') || y.id - x.id)
    return m
  }, [logs])

  const ql = q.trim().toLowerCase()
  const rows = assets
    .filter(a => scope === 'all' || projectAssetIds.has(a.id))
    .filter(a => !ql || `${a.Title} ${a.AssetCode ?? ''} ${a.IPAddress ?? ''} ${a.OS ?? ''} ${a.AssignedTo ?? ''} ${a.AppName ?? ''} ${a.Vendor ?? ''}`.toLowerCase().includes(ql))
    .filter(a => {
      if (kind !== 'cert') return true
      if (f.issuer && (a.Vendor || '—') !== f.issuer) return false
      if (f.imp && (f.imp === 'none' ? !!a.Imperva : a.Imperva !== f.imp)) return false
      if (f.exp) {
        const d = daysLeft(now, a.ExpiryDate)
        if (f.exp === 'none') return d == null
        if (d == null) return false
        return f.exp === 'expired' ? d < 0 : f.exp === '30' ? d >= 0 && d <= 30 : f.exp === '60' ? d > 30 && d <= 60 : d > 60
      }
      return true
    })
    .filter(a => (!f.cat || a.Category === f.cat) && (!f.owner || (a.AssignedTo || '—') === f.owner)
      && (!f.os || (a.OS || '—') === f.os) && (!f.status || a.Status === f.status))
    .filter(a => {
      if (!f.age) return true
      const l = byAsset.get(a.id)?.[0]?.DoneDate
      if (f.age === 'never') return !l
      if (!l) return false
      const d = (now - new Date(l).getTime()) / DAY
      return f.age === 'ok' ? d <= 30 : f.age === 'warn' ? d > 30 && d <= 90 : d > 90
    })
    .sort((x, y) => {
      const lx = byAsset.get(x.id), ly = byAsset.get(y.id)
      const v = (a: InvAsset, l?: PatchLog[]): string | number => {
        switch (sort.k) {
          case 'owner': return (a.AssignedTo || '').toLowerCase()
          case 'os': return (a.OS || '').toLowerCase()
          case 'status': return a.Status || ''
          case 'patch': return l?.[0]?.DoneDate ? new Date(l[0].DoneDate).getTime() : 0   // ยังไม่เคย = เก่าสุด
          case 'logs': return l?.length ?? 0
          case 'issuer': return (a.Vendor || '').toLowerCase()
          case 'expiry': return a.ExpiryDate ? new Date(a.ExpiryDate).getTime() : Number.MAX_SAFE_INTEGER   // ไม่ระบุ = ท้ายสุด
          case 'imperva': return a.Imperva === 'Fail' ? 0 : !a.Imperva ? 1 : 2                                 // ไม่ผ่านขึ้นก่อน
          default: return a.Title.toLowerCase()
        }
      }
      const a = v(x, lx), b = v(y, ly)
      const c = typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), 'th')
      return (c || x.Title.localeCompare(y.Title)) * sort.dir
    })
  // ตัวเลือกของ dropdown มาจากข้อมูลจริง (ตามขอบเขตที่เลือก)
  const pool = assets.filter(a => scope === 'all' || projectAssetIds.has(a.id))
  const opts = (get: (a: InvAsset) => string) => [...new Set(pool.map(get))].sort((x, y) => x.localeCompare(y))
  const activeFilters = Object.values(f).filter(Boolean).length
  const sel = assets.find(a => a.id === selId) ?? null
  const selLogs = sel ? byAsset.get(sel.id) ?? [] : []
  const soon = rows.filter(a => { const d = daysLeft(now, a.ExpiryDate); return d != null && d <= 30 }).length
  const impFail = rows.filter(a => a.Imperva === 'Fail').length
  const stale = rows.filter(a => { const l = byAsset.get(a.id)?.[0]?.DoneDate; return !l || now - new Date(l).getTime() > 30 * DAY }).length

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!sel || !form.title.trim()) return
    setSaving(true)
    try {
      await spCreate(LOG_LIST, {
        Title: form.title.trim(), AssetID: sel.id, ChangeType: form.type, RefNo: form.ref.trim(),
        Detail: form.detail.trim(), DoneDate: form.date, DoneBy: user?.displayName ?? '', DoneByEmail: user?.email ?? '',
      })
      // อัปเกรด OS → แก้ค่า OS ของเครื่องด้วย ให้ Inventory ตรงความจริงเสมอ
      if (form.newOS.trim()) await spUpdate('IT_Assets', sel.id, { OS: form.newOS.trim() })
      // ต่ออายุ Certificate → แก้วันหมดอายุ · ตรวจ Imperva → เก็บผลล่าสุดไว้ที่ตัว Certificate
      if (form.type === 'Renew' && form.newExp) await spUpdate('IT_Assets', sel.id, { ExpiryDate: form.newExp })
      if (form.type === 'Imperva') await spUpdate('IT_Assets', sel.id, { Imperva: form.imp }).catch(() => addToast('error', L('บันทึกผล Imperva ไม่ได้ — ยังไม่มีคอลัมน์ Imperva ใน IT_Assets', 'Cannot save Imperva result — IT_Assets has no Imperva column yet')))
      addToast('success', L(`บันทึก "${form.title.trim()}" แล้ว`, `Saved "${form.title.trim()}"`))
      setForm({ ...blank, type: form.type })
      load()
    } catch {
      addToast('error', logMissing ? L(`ยังไม่มีลิสต์ ${LOG_LIST} — ดูวิธีสร้างด้านบน`, `List ${LOG_LIST} does not exist — see setup steps above`) : L('บันทึกไม่สำเร็จ', 'Save failed'))
    } finally { setSaving(false) }
  }

  const input = 'w-full px-2.5 py-1.5 text-sm rounded-md border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900'

  return (
    <div className="space-y-3">
      {/* แถบควบคุม */}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={onClose} className="inline-flex items-center gap-1 text-xs text-gray-400 hover:text-cyan-300"><ArrowLeft size={14} /> {L('กลับไปอุปกรณ์', 'Back to devices')}</button>
        <div className="flex rounded-md border border-cyan-500/40 p-0.5 text-xs ml-2">
          {([['vm', 'VM / Server', Server], ['cert', 'Certificate', FileBadge]] as const).map(([k, label, Icon]) => (
            <button key={k} type="button" onClick={() => { setKind(k); setF(NO_F); setSelId(null); setSort({ k: k === 'cert' ? 'expiry' : 'name', dir: 1 }) }}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded font-semibold ${kind === k ? 'bg-cyan-500/20 text-cyan-200' : 'text-gray-400'}`}><Icon size={13} /> {label}</button>
          ))}
        </div>
        {kind === 'cert'
          ? <span className="text-[11px] text-gray-400">{rows.length} {L('ใบ', 'certs')}{soon ? <> · <b className="text-rose-400">{soon}</b> {L('ใบหมด/ใกล้หมด (≤30 วัน)', 'expired/expiring (≤30 days)')}</> : ''}{impFail ? <> · <b className="text-rose-400">{impFail}</b> {L('ไม่ผ่าน Imperva', 'failed Imperva')}</> : ''}</span>
          : <span className="text-[11px] text-gray-400">{rows.length} {L('เครื่อง', 'machines')}{stale ? <> · <b className="text-amber-300">{stale}</b> {L('เครื่องไม่ได้ Patch เกิน 30 วัน', 'not patched in over 30 days')}</> : ''}</span>}
        <div className="ml-auto flex items-center gap-2">
          {isAdmin && <div className="flex rounded-md border border-gray-200 dark:border-gray-700 p-0.5 text-[11px]">
            {(['project', 'all'] as const).map(s => (
              <button key={s} type="button" onClick={() => setScope(s)}
                className={`px-2 py-1 rounded ${scope === s ? 'bg-cyan-500/20 text-cyan-200' : 'text-gray-400'}`}>{s === 'project' ? L(`โครงการนี้ (${projectAssetIds.size})`, `This project (${projectAssetIds.size})`) : L('ทั้งหมด', 'All')}</button>
            ))}
          </div>}
          <label className="relative">
            <Search size={13} className="absolute left-2 top-1/2 -translate-y-1/2 text-gray-400" />
            <input value={q} onChange={e => setQ(e.target.value)} placeholder={kind === 'cert' ? L('ชื่อ / โดเมน / ผู้ออก / ผู้ดูแล', 'Name / domain / issuer / owner') : L('ชื่อ / IP / OS / ผู้ดูแล', 'Name / IP / OS / owner')} className={`${input} !w-48 pl-7 !py-1 text-xs`} />
          </label>
        </div>
      </div>

      {/* ตัวกรอง */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {(kind === 'cert' ? [
          ['owner', L('ผู้ดูแล', 'Owner'), opts(a => a.AssignedTo || '—')],
          ['issuer', L('ผู้ออก', 'Issuer'), opts(a => a.Vendor || '—')],
          ['status', L('สถานะ', 'Status'), opts(a => a.Status)],
        ] as const : [
          ['cat', L('ประเภท', 'Type'), opts(a => a.Category)],
          ['owner', L('ผู้ดูแล', 'Owner'), opts(a => a.AssignedTo || '—')],
          ['os', 'OS', opts(a => a.OS || '—')],
          ['status', L('สถานะ', 'Status'), opts(a => a.Status)],
        ] as const).map(([k, head, list]) => (
          <select key={k} value={f[k]} onChange={e => setFilter(k, e.target.value)}
            className={`px-2 py-1 rounded-md border bg-white dark:bg-gray-900 max-w-[12rem] ${f[k] ? 'border-cyan-400 text-cyan-300' : 'border-gray-200 dark:border-gray-700'}`}>
            <option value="">{head}: {L('ทั้งหมด', 'All')}</option>
            {list.map(o => <option key={o} value={o}>{label(o)}</option>)}
          </select>
        ))}
        {kind === 'cert' ? <>
          <select value={f.exp} onChange={e => setFilter('exp', e.target.value)}
            className={`px-2 py-1 rounded-md border bg-white dark:bg-gray-900 ${f.exp ? 'border-cyan-400 text-cyan-300' : 'border-gray-200 dark:border-gray-700'}`}>
            <option value="">{L('หมดอายุ: ทั้งหมด', 'Expiry: All')}</option>
            <option value="expired">{L('หมดแล้ว', 'Expired')}</option>
            <option value="30">{L('ภายใน 30 วัน', 'Within 30 days')}</option>
            <option value="60">{L('31–60 วัน', '31–60 days')}</option>
            <option value="ok">{L('เกิน 60 วัน', 'Over 60 days')}</option>
            <option value="none">{L('ไม่ระบุวัน', 'No date')}</option>
          </select>
          <select value={f.imp} onChange={e => setFilter('imp', e.target.value)}
            className={`px-2 py-1 rounded-md border bg-white dark:bg-gray-900 ${f.imp ? 'border-cyan-400 text-cyan-300' : 'border-gray-200 dark:border-gray-700'}`}>
            <option value="">Imperva: {L('ทั้งหมด', 'All')}</option>
            <option value="Pass">{L('ผ่าน', 'Pass')}</option>
            <option value="Fail">{L('ไม่ผ่าน', 'Fail')}</option>
            <option value="none">{L('ยังไม่ตรวจ', 'Not checked')}</option>
          </select>
        </> :
        <select value={f.age} onChange={e => setFilter('age', e.target.value)}
          className={`px-2 py-1 rounded-md border bg-white dark:bg-gray-900 ${f.age ? 'border-cyan-400 text-cyan-300' : 'border-gray-200 dark:border-gray-700'}`}>
          <option value="">{L('Patch ล่าสุด: ทั้งหมด', 'Last Patch: All')}</option>
          <option value="ok">{L('ภายใน 30 วัน', 'Within 30 days')}</option>
          <option value="warn">{L('30–90 วัน', '30–90 days')}</option>
          <option value="old">{L('เกิน 90 วัน', 'Over 90 days')}</option>
          <option value="never">{L('ยังไม่เคยบันทึก', 'Never logged')}</option>
        </select>}
        {activeFilters > 0 && (
          <button type="button" onClick={() => setF(NO_F)} className="inline-flex items-center gap-1 text-gray-400 hover:text-cyan-300">
            <X size={12} /> {L('ล้างตัวกรอง', 'Clear filters')} ({activeFilters})
          </button>
        )}
      </div>

      {kind === 'cert' && impervaMissing && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-50 dark:bg-amber-900/10 p-3 text-xs text-amber-700 dark:text-amber-300">
          {L('ยังเก็บผลตรวจ Imperva ไม่ได้ — เพิ่มคอลัมน์', 'Imperva results cannot be saved yet — add the column')} <b>Imperva</b> (Single line of text) {L('ในลิสต์', 'to the list')} <b>IT_Assets</b> {L('ก่อน ส่วนวันหมดอายุและการต่ออายุใช้ได้แล้ว', 'first. Expiry dates and renewals already work.')}
        </div>
      )}
      {logMissing && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-50 dark:bg-amber-900/10 p-3 text-xs text-amber-700 dark:text-amber-300">
          {L('ยังบันทึกประวัติไม่ได้ เพราะยังไม่มีลิสต์', 'History cannot be saved because the list')} <b>{LOG_LIST}</b> {L('ใน SharePoint ไซต์ Helpdesk — สร้างลิสต์ชื่อนี้ แล้วเพิ่มคอลัมน์:', 'does not exist on the Helpdesk SharePoint site — create it, then add columns:')}
          <b> AssetID</b> (Number) · <b>ChangeType</b>, <b>RefNo</b>, <b>DoneBy</b>, <b>DoneByEmail</b> (Single line of text) · <b>Detail</b> (Multiple lines, {L('ข้อความธรรมดา', 'plain text')}) · <b>DoneDate</b> (Date)
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] gap-4 items-start">
        {/* ตารางเครื่อง */}
        <div className="rounded-lg border border-gray-200 dark:border-gray-800 overflow-auto max-h-[calc(100vh-20rem)]">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-gray-50 dark:bg-gray-900 text-gray-400 text-left">
              <tr>{COLS.map(([k, h]) => {
                const on = sort.k === k
                return (
                  <th key={k} className="px-2.5 py-2 font-medium whitespace-nowrap">
                    <button type="button" onClick={() => setSort(s => ({ k, dir: s.k === k ? (s.dir === 1 ? -1 : 1) : 1 }))}
                      className={`inline-flex items-center gap-1 hover:text-cyan-400 ${on ? 'text-cyan-400' : ''}`}>
                      {h}{on ? (sort.dir === 1 ? <ArrowUp size={11} /> : <ArrowDown size={11} />) : <ChevronsUpDown size={11} className="opacity-40" />}
                    </button>
                  </th>
                )
              })}</tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
              {loading ? <tr><td colSpan={6} className="text-center py-10 text-gray-400">{L('กำลังโหลด…', 'Loading…')}</td></tr>
                : rows.length === 0 ? <tr><td colSpan={6} className="text-center py-10 text-gray-400">{scope === 'project'
                  ? L(`ไม่มี${kind === 'cert' ? ' Certificate' : ' VM / Server'} ที่ผูกกับโครงการนี้ ${isAdmin ? ' — ลองเลือก "ทั้งหมด"' : ''}`, `No ${kind === 'cert' ? 'Certificate' : 'VM / Server'} linked to this project${isAdmin ? ' — try "All"' : ''}`)
                  : L('ไม่พบรายการ', 'No items found')}</td></tr>
                : rows.map(a => {
                  const last = byAsset.get(a.id)?.[0]?.DoneDate
                  const on = a.id === selId
                  return (
                    <tr key={a.id} onClick={() => { setSelId(a.id); setForm(blank); setPortalOpen(false) }}
                      className={`cursor-pointer ${on ? 'bg-cyan-500/15' : 'hover:bg-gray-50 dark:hover:bg-gray-800/60'}`}
                      style={on ? { boxShadow: 'inset 3px 0 0 #22d3ee' } : undefined}>
                      {kind === 'cert' ? (() => {
                        const ev = expiryView(daysLeft(now, a.ExpiryDate))
                        return <>
                          <td className="px-2.5 py-1.5"><p className="font-medium text-gray-900 dark:text-gray-100 whitespace-nowrap">{a.Title}</p><p className="text-[10px] text-gray-400 truncate max-w-[16rem]">{a.AppName || a.AssetCode || 'Certificate'}</p></td>
                          <td className="px-2.5 py-1.5 max-w-[9rem] truncate" title={a.AssignedTo}>{a.AssignedTo || '—'}</td>
                          <td className="px-2.5 py-1.5 max-w-[9rem] truncate" title={a.Vendor}>{a.Vendor || '—'}</td>
                          <td className="px-2.5 py-1.5 whitespace-nowrap"><div className="flex items-center gap-1.5"><div><p className={ev.cls}>{ev.text}</p>{a.ExpiryDate && <p className="text-[10px] text-gray-400">{formatDate(a.ExpiryDate)}</p>}</div>
                            {a.ExpiryDate && <span onClick={e => e.stopPropagation()} className="inline-flex"><TaskReminder taskId={a.id} storeKey={`cert-${a.id}`} title={`ต่ออายุ Certificate ${a.Title}`} due={a.ExpiryDate} dueLabel={L('วันหมดอายุ', 'Expiry date')} leadDays={30} kindLabel="Certificate" /></span>}</div></td>
                          <td className="px-2.5 py-1.5"><ImpervaBadge v={a.Imperva} /></td>
                        </>
                      })() : <>
                      <td className="px-2.5 py-1.5"><p className="font-medium text-gray-900 dark:text-gray-100 whitespace-nowrap">{a.Title}</p><p className="text-[10px] text-gray-400">{a.Category}{a.IPAddress ? ` · ${a.IPAddress}` : a.AssetCode ? ` · ${a.AssetCode}` : ''}</p></td>
                      <td className="px-2.5 py-1.5 max-w-[9rem] truncate" title={a.AssignedTo}>{a.AssignedTo || '—'}</td>
                      <td className="px-2.5 py-1.5 max-w-[11rem] truncate" title={a.OS}>{a.OS || '—'}</td>
                      <td className="px-2.5 py-1.5"><span className={a.Status === 'Active' ? 'text-emerald-400' : a.Status === 'Maintenance' ? 'text-amber-300' : 'text-gray-400'}>● {label(a.Status)}</span></td>
                      <td className={`px-2.5 py-1.5 whitespace-nowrap ${ageColor(now, last)}`}>{last ? formatDate(last) : L('ยังไม่เคย', 'Never')}</td>
                      </>}
                      <td className="px-2.5 py-1.5 text-center text-gray-400">{byAsset.get(a.id)?.length ?? 0}</td>
                    </tr>
                  )
                })}
            </tbody>
          </table>
        </div>

        {/* รายละเอียด + ประวัติ */}
        {!sel ? (
          <div className="rounded-lg border border-dashed border-gray-200 dark:border-gray-800 py-16 text-center text-sm text-gray-400">
            <Cpu size={28} className="mx-auto mb-2 opacity-40" /> {kind === 'cert' ? L('เลือก Certificate จากตารางเพื่อดูรายละเอียด ต่ออายุ และบันทึกผลตรวจ Imperva', 'Select a Certificate from the table to view details, renew, and log Imperva checks') : L('เลือกเครื่องจากตารางเพื่อดูรายละเอียดและบันทึกการ Patch', 'Select a machine from the table to view details and log Patches')}
          </div>
        ) : (
          <div className="space-y-3 xl:max-h-[calc(100vh-20rem)] xl:overflow-y-auto pr-0.5">
            <div className="rounded-lg border border-gray-200 dark:border-gray-800 p-3">
              <div className="flex items-start gap-2">
                {kind === 'cert' ? <FileBadge size={18} className="text-cyan-400 mt-0.5" /> : <Server size={18} className="text-cyan-400 mt-0.5" />}
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-gray-900 dark:text-gray-100">{sel.Title}</p>
                  <p className="text-[11px] text-gray-400">{sel.Category}{sel.AssetCode ? ` · ${sel.AssetCode}` : ''}{sel.Vendor ? ` · ${sel.Vendor}` : ''}</p>
                </div>
                <button type="button" onClick={() => setSelId(null)} className="text-gray-400 hover:text-white"><X size={15} /></button>
              </div>
              <dl className="grid grid-cols-[6rem_1fr] gap-x-3 gap-y-1 mt-3 text-xs">
                {/* key = คีย์คงที่ (ใช้กรอง/React key) · h = หัวข้อที่แสดงตามภาษา */}
                {(kind === 'cert' ? [['domain', L('โดเมน / ใช้กับ', 'Domain / used for'), sel.AppName], ['issuer', L('ผู้ออก', 'Issuer'), sel.Vendor], ['expiry', L('หมดอายุ', 'Expiry'), sel.ExpiryDate ? `${formatDate(sel.ExpiryDate)} (${expiryView(daysLeft(now, sel.ExpiryDate)).text})` : ''],
                  ['imperva', 'Imperva', sel.Imperva === 'Pass' ? `✓ ${L('ผ่าน', 'Pass')}` : sel.Imperva === 'Fail' ? `✗ ${L('ไม่ผ่าน', 'Fail')}` : L('ยังไม่ตรวจ', 'Not checked')], ['status', L('สถานะ', 'Status'), label(sel.Status)], ['owner', L('ผู้ดูแล', 'Owner'), sel.AssignedTo],
                  ['renew', L('ต่ออายุล่าสุด', 'Last renewed'), selLogs.find(l => l.ChangeType === 'Renew')?.DoneDate ? formatDate(selLogs.find(l => l.ChangeType === 'Renew')!.DoneDate!) : L('ยังไม่เคยบันทึก', 'Never logged')], ['note', L('หมายเหตุ', 'Notes'), sel.Note]] as const
                  : [['ip', 'IP', sel.IPAddress], ['os', 'OS', sel.OS], ['spec', 'Spec', sel.Spec], ['status', L('สถานะ', 'Status'), label(sel.Status)], ['owner', L('ผู้ดูแล', 'Owner'), sel.AssignedTo],
                  ['patch', L('Patch ล่าสุด', 'Last Patch'), selLogs[0]?.DoneDate ? `${formatDate(selLogs[0].DoneDate)} — ${selLogs[0].Title}` : L('ยังไม่เคยบันทึก', 'Never logged')], ['note', L('หมายเหตุ', 'Notes'), sel.Note]] as const)
                  .filter(([k]) => k !== 'note')   // หมายเหตุแสดงแยกด้านล่างผ่าน NoteGate
                  .map(([k, h, v]) => <Fragment key={k}><dt className="text-gray-400">{h}</dt><dd className="text-gray-800 dark:text-gray-200 break-words whitespace-pre-wrap">{v || '—'}</dd></Fragment>)}
              </dl>
              {sel.Note && <div className="mt-2"><NoteGate list="IT_Assets" id={sel.id} title={sel.Title} hasNote>
                <dl className="grid grid-cols-[6rem_1fr] gap-x-3 text-xs"><dt className="text-gray-400">{L('หมายเหตุ', 'Notes')}</dt><dd className="text-gray-800 dark:text-gray-200 break-words whitespace-pre-wrap">{sel.Note}</dd></dl>
              </NoteGate></div>}

              {/* Portal ของเครื่อง — กดแล้วกางรายละเอียด */}
              {(() => {
                const pt = sel.PortalID ? portals.find(x => x.id === sel.PortalID) : undefined
                const url = pt?.URL || sel.PortalURL
                if (!pt && !url) return <p className="mt-2 text-[11px] text-gray-400 flex items-center gap-1"><Globe size={12} /> {L('ไม่ได้ผูก Portal', 'No Portal linked')}</p>
                return (
                  <div className="mt-3 rounded-md border border-cyan-500/30 overflow-hidden">
                    <button type="button" onClick={() => setPortalOpen(o => !o)}
                      className="w-full flex items-center gap-2 px-2.5 py-2 text-xs hover:bg-cyan-500/10">
                      <Globe size={14} className="text-cyan-400 shrink-0" />
                      <span className="text-gray-400">Portal</span>
                      <span className="font-medium text-gray-900 dark:text-gray-100 truncate">{pt?.Title || url}</span>
                      <ChevronDown size={14} className={`ml-auto text-gray-400 transition-transform ${portalOpen ? 'rotate-180' : ''}`} />
                    </button>
                    {portalOpen && (
                      <dl className="grid grid-cols-[6rem_1fr] gap-x-3 gap-y-1 px-2.5 pb-2.5 text-xs">
                        {url && <><dt className="text-gray-400">URL</dt><dd className="min-w-0">
                          <a href={url.startsWith('http') ? url : `https://${url}`} target="_blank" rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-cyan-400 hover:underline break-all">{url} <ExternalLink size={11} className="shrink-0" /></a></dd></>}
                        {pt?.Category && <><dt className="text-gray-400">{L('หมวด', 'Category')}</dt><dd>{pt.Category}</dd></>}
                        {pt?.Username && <><dt className="text-gray-400">{L('ชื่อผู้ใช้', 'Username')}</dt><dd className="flex items-center gap-1.5">
                          <span className="font-mono">{pt.Username}</span>
                          <button type="button" title={L('คัดลอก', 'Copy')} onClick={() => { navigator.clipboard?.writeText(pt.Username ?? ''); addToast('success', L('คัดลอกชื่อผู้ใช้แล้ว', 'Username copied')) }}
                            className="text-gray-400 hover:text-cyan-300"><Copy size={12} /></button></dd></>}
                        {pt?.Note && canSee('IT_Portals', pt.id) && <><dt className="text-gray-400">{L('หมายเหตุ', 'Notes')}</dt><dd className="whitespace-pre-wrap break-words">{pt.Note}</dd></>}
                        {!pt && <><dt className="text-gray-400">{L('หมายเหตุ', 'Notes')}</dt><dd className="text-gray-400">{L('มีแค่ลิงก์ ยังไม่ได้ผูกกับรายการในหน้า Portal', 'Link only — not linked to an entry on the Portal page')}</dd></>}
                      </dl>
                    )}
                  </div>
                )
              })()}
            </div>

            {/* ไฟล์แนบของอุปกรณ์ (และของตะกร้าที่ซื้อมาด้วยกัน ถ้ามี) — ชุดเดียวกับหน้า IT Assets */}
            <div className="rounded-lg border border-gray-200 dark:border-gray-800 p-3 space-y-3">
              <AttachmentSection key={`a-${sel.id}`} listName="IT_Assets" itemId={sel.id} readOnly={!canEditFiles} />
              {sel.LotID ? <div>
                <p className="text-[11px] text-gray-400 mb-1">{L('เอกสารของตะกร้าที่ซื้อมาด้วยกัน', 'Documents for the purchase lot')}</p>
                <AttachmentSection key={`l-${sel.LotID}`} listName={LOT_LIST} itemId={sel.LotID} readOnly />
              </div> : null}
            </div>

            <form onSubmit={save} className="rounded-lg border border-cyan-500/30 p-3 space-y-2">
              <p className="text-xs font-semibold flex items-center gap-1.5"><ShieldCheck size={14} className="text-emerald-400" /> {kind === 'cert' ? L('บันทึกการต่ออายุ / ตรวจ Imperva', 'Log renewal / Imperva check') : L('บันทึกการ Patch / Upgrade', 'Log Patch / Upgrade')}</p>
              <div className="grid grid-cols-[7rem_1fr] gap-2">
                <select value={form.type} onChange={e => setForm(f => ({ ...f, type: e.target.value }))} className={input}>{(kind === 'cert' ? CERT_TYPES : TYPES).map(t => <option key={t}>{t}</option>)}</select>
                <input required value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))}
                  placeholder={kind === 'cert' ? (form.type === 'Imperva' ? L('เช่น ตรวจ CNAME ชี้ไป incapdns.net', 'e.g. CNAME points to incapdns.net') : L('เช่น ต่ออายุ Wildcard SSL 1 ปี', 'e.g. Renew Wildcard SSL for 1 year')) : L('ทำอะไร เช่น ติดตั้ง Cumulative Update 2026-12', 'What was done, e.g. installed Cumulative Update 2026-12')} className={input} />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input value={form.ref} onChange={e => setForm(f => ({ ...f, ref: e.target.value }))} placeholder={kind === 'cert' ? L('เลข Order / PO / Ticket', 'Order / PO / Ticket no.') : L('KB / CVE / เลข Ticket', 'KB / CVE / Ticket no.')} className={input} />
                <input type="date" value={form.date} onChange={e => setForm(f => ({ ...f, date: e.target.value }))} className={input} />
              </div>
              <textarea value={form.detail} onChange={e => setForm(f => ({ ...f, detail: e.target.value }))} rows={2} placeholder={L('รายละเอียด / ผลลัพธ์ / rollback plan (ไม่บังคับ)', 'Details / result / rollback plan (optional)')} className={input} />
              {form.type === 'Upgrade' && (
                <input value={form.newOS} onChange={e => setForm(f => ({ ...f, newOS: e.target.value }))} placeholder={L(`อัปเดตค่า OS ของเครื่องเป็น… (ตอนนี้: ${sel.OS || '—'}) — เว้นว่างถ้าไม่เปลี่ยน`, `Update machine OS to… (current: ${sel.OS || '—'}) — leave blank if unchanged`)} className={input} />
              )}
              {form.type === 'Renew' && (
                <label className="flex items-center gap-2 text-xs text-gray-400">{L('วันหมดอายุใหม่', 'New expiry date')}
                  <input type="date" value={form.newExp} onChange={e => setForm(f => ({ ...f, newExp: e.target.value }))} className={`${input} !w-auto`} />
                  <span>({L('ตอนนี้:', 'current:')} {sel.ExpiryDate ? formatDate(sel.ExpiryDate) : '—'})</span>
                </label>
              )}
              {form.type === 'Imperva' && <>
                <div className="flex items-center gap-3 text-xs">
                  <span className="text-gray-400 flex items-center gap-1"><Shield size={12} /> {L('ผลตรวจ', 'Result')}</span>
                  {(['Pass', 'Fail'] as const).map(v => (
                    <label key={v} className="flex items-center gap-1 cursor-pointer">
                      <input type="radio" checked={form.imp === v} onChange={() => setForm(f => ({ ...f, imp: v }))} /> {v === 'Pass' ? L('ผ่าน Imperva', 'Passes Imperva') : L('ไม่ผ่าน (เข้าตรงได้)', 'Fail (direct access possible)')}
                    </label>
                  ))}
                </div>
                <p className="text-[10px] text-gray-400 leading-relaxed">{L('วิธีตรวจ:', 'How to check:')} <span className="font-mono">nslookup -type=CNAME {L('โดเมน', 'domain')}</span> {L('ต้องชี้ไป', 'must point to')} <span className="font-mono">*.incapdns.net</span> · {L('หรือ', 'or')} <span className="font-mono">curl -sI https://{L('โดเมน', 'domain')}</span> {L('ต้องมี header', 'must return header')} <span className="font-mono">X-CDN: Imperva</span> / <span className="font-mono">X-Iinfo</span> · {L('และยิงตรงไป IP ต้นทางต้องเข้าไม่ได้', 'and direct requests to the origin IP must fail')}</p>
              </>}
              <div className="flex justify-end">
                <button type="submit" disabled={saving || !form.title.trim()} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-primary-600 text-white text-xs font-medium hover:bg-primary-700 disabled:opacity-50">
                  <Plus size={13} /> {saving ? L('กำลังบันทึก…', 'Saving…') : L('บันทึก', 'Save')}
                </button>
              </div>
            </form>

            <div>
              <p className="text-xs font-semibold flex items-center gap-1.5 mb-2"><History size={14} className="text-cyan-400" /> {L('ประวัติ', 'History')} ({selLogs.length})</p>
              {selLogs.length === 0 ? <p className="text-xs text-gray-400">{L('ยังไม่มีประวัติ', 'No history yet')}</p> : (
                <ol className="relative border-l border-cyan-500/30 ml-1.5 space-y-2.5">
                  {selLogs.map(l => (
                    <li key={l.id} className="pl-3.5 relative">
                      <span className="absolute -left-[5px] top-1.5 w-2.5 h-2.5 rounded-full bg-cyan-400" style={{ boxShadow: '0 0 6px #22d3ee' }} />
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <span className={`px-1.5 rounded text-[10px] font-semibold ${TYPE_COLOR[l.ChangeType ?? 'Other'] ?? TYPE_COLOR.Other}`}>{l.ChangeType || 'Other'}</span>
                        <span className="font-medium text-gray-900 dark:text-gray-100">{l.Title}</span>
                        {l.RefNo && <span className="font-mono text-[10px] text-gray-400">{l.RefNo}</span>}
                      </div>
                      <p className="text-[10px] text-gray-400">{l.DoneDate ? formatDate(l.DoneDate) : '—'}{l.DoneBy ? ` · ${l.DoneBy}` : ''}</p>
                      {l.Detail && <p className="text-[11px] text-gray-500 dark:text-gray-300 whitespace-pre-wrap mt-0.5">{l.Detail}</p>}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
