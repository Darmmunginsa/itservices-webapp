import { useEffect, useMemo, useState } from 'react'
import { hashQ } from '../utils/searchPalette'
import { Link } from 'react-router-dom'
import { Plus, Edit2, Trash2, ExternalLink, Search, Copy, Check, BookOpen, Paperclip, FolderOpen, FileSpreadsheet, X, Folder, FolderPlus, ChevronRight, FolderInput, Inbox } from 'lucide-react'
import { Header } from '../components/layout/Header'
import { Button } from '../components/common/Button'
import { Modal } from '../components/common/Modal'
import { Badge } from '../components/common/Badge'
import { AttachmentSection } from '../components/common/AttachmentSection'
import { DataTable, type Column } from '../components/common/DataTable'
import { ViewToggle, useViewMode } from '../components/common/ViewToggle'
import { spGet, spCreate, spUpdate, spDelete } from '../services/sharepoint'
import { useAppStore } from '../store/useAppStore'
import { useCanEdit } from '../hooks/useCanEdit'
import { formatCitation, formatBibliography } from '../utils/citation'
import { ReferenceContent } from '../components/project/ReferenceContent'
import { parseMediaLinks } from '../utils/youtube'
import { parseSections, countLinks, referencedFiles } from '../utils/richNote'
import { RichNote } from '../components/common/RichNote'
import { REF_TYPES, REF_TYPE_TH, REF_TYPE_ICON, type ProjectReference, type ProjectReferenceLink } from '../types/reference'
import {
  buildTree, flatten, subtreeIds, pathLabel, moveTargets, countsWithDescendants, ROOT,
  type FolderRow, type FolderNode,
} from '../utils/folderTree'
import { useT } from '../i18n/useT'
import { L } from '../i18n/labels'

const LIST = 'PM_References'
const NL = String.fromCharCode(10)
const LINK_LIST = 'PM_ProjectReferences'
const FOLDER_LIST = 'PM_RefFolders'

const EMPTY = {
  Title: '', RefType: 'Book', Authors: '', Year: '', Publisher: '',
  Edition: '', Identifier: '', Locator: '', URL: '', Summary: '', Topics: '', Media: '',
}
type Form = typeof EMPTY

export default function References() {
  const { user, addToast } = useAppStore()
  const tr = useT()
  const canEdit = useCanEdit('references', ['Agent', 'Supervisor', 'Boss', 'Admin'])
  const canDelete = ['Boss', 'Admin'].includes(user?.role ?? '')

  const [rows, setRows] = useState<ProjectReference[]>([])
  const [usage, setUsage] = useState<ProjectReferenceLink[]>([])
  const [projectNames, setProjectNames] = useState<Record<number, string>>({})
  const [loading, setLoading] = useState(true)
  const [missing, setMissing] = useState(false)
  const [search, setSearch] = useState(hashQ)
  const [typeFilter, setTypeFilter] = useState('')
  const [showModal, setShowModal] = useState(false)
  const [editing, setEditing] = useState<ProjectReference | null>(null)
  const [form, setForm] = useState<Form>({ ...EMPTY })
  const [saving, setSaving] = useState(false)
  const [copied, setCopied] = useState('')
  const [openId, setOpenId] = useState<number | null>(null)
  const [view, setView] = useViewMode('references')
  const [topicFilter, setTopicFilter] = useState('')
  const [detail, setDetail] = useState<ProjectReference | null>(null)   // รายละเอียดเต็ม (ใช้กับมุมมองตาราง)
  // ── ตะกร้าเก็บ (โฟลเดอร์ซ้อนชั้น) ──
  const [folders, setFolders] = useState<FolderRow[]>([])
  const [folderFilter, setFolderFilter] = useState<number | null>(null)   // null = ทั้งหมด
  const [withSub, setWithSub] = useState(true)                            // รวมโฟลเดอร์ย่อย
  const [expanded, setExpanded] = useState<Set<number>>(new Set())
  const [showFolderMgr, setShowFolderMgr] = useState(false)
  const [fName, setFName] = useState('')
  const [fParent, setFParent] = useState<number>(ROOT)
  const [fEditId, setFEditId] = useState<number | null>(null)
  const [movingRef, setMovingRef] = useState<ProjectReference | null>(null)
  const [preview, setPreview] = useState(false)   // ดูตัวอย่างเนื้อหาในฟอร์มก่อนบันทึก

  function load() {
    setLoading(true)
    // select='*' — ลิสต์ที่สร้างเองอาจมีคอลัมน์ไม่ครบ ระบุชื่อคอลัมน์ตรง ๆ จะ 400 ทั้งคำขอ
    // $expand=AttachmentFiles — ได้ชื่อไฟล์แนบมาพร้อมกัน ไม่ต้องยิงทีละรายการ
    spGet<ProjectReference>(LIST, undefined, '*,AttachmentFiles/FileName', 'Title asc', 1000, 'AttachmentFiles')
      .then(r => { setRows(r); setMissing(false) })
      .catch(() => spGet<ProjectReference>(LIST, undefined, '*', 'Title asc', 1000)
        .then(r => { setRows(r); setMissing(false) }))
      .catch(() => { setMissing(true); setRows([]) })
      .finally(() => setLoading(false))
    // ผูกอยู่กับโครงการไหนบ้าง — ลิสต์เชื่อมยังไม่มีก็ไม่เป็นไร
    spGet<ProjectReferenceLink>(LINK_LIST, undefined, 'Id,Title,ProjectID,ReferenceID,Locator,AppliedTo', undefined, 2000)
      .then(setUsage).catch(() => setUsage([]))
    spGet<{ id: number; Title: string }>('PM_Projects', undefined, 'Id,Title', 'Title asc', 500)
      .then(ps => setProjectNames(Object.fromEntries(ps.map(p => [p.id, p.Title]))))
      .catch(() => {})
    // ตะกร้าเก็บ — ลิสต์ยังไม่มีก็ใช้งานได้ปกติ แค่ไม่มีโฟลเดอร์ให้เลือก
    spGet<FolderRow>(FOLDER_LIST, undefined, 'Id,Title,ParentID,SortOrder', 'Title asc', 500)
      .then(setFolders).catch(() => setFolders([]))
  }
  useEffect(() => { load() }, [])

  const set = (k: keyof Form, v: string) => setForm(f => ({ ...f, [k]: v }))

  function openAdd() { setEditing(null); setForm({ ...EMPTY }); setPreview(false); setShowModal(true) }
  function openEdit(r: ProjectReference) {
    setEditing(r)
    setPreview(false)
    setForm({
      Title: r.Title || '', RefType: r.RefType || 'Book', Authors: r.Authors || '',
      Year: r.Year || '', Publisher: r.Publisher || '', Edition: r.Edition || '',
      Identifier: r.Identifier || '', Locator: r.Locator || '', URL: r.URL || '',
      Summary: r.Summary || '', Topics: r.Topics || '', Media: r.Media || '',
    })
    setShowModal(true)
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!form.Title.trim()) return
    setSaving(true)
    const payload = {
      Title: form.Title.trim(),
      RefType: form.RefType || undefined,
      Authors: form.Authors || undefined,
      Year: form.Year || undefined,
      Publisher: form.Publisher || undefined,
      Edition: form.Edition || undefined,
      Identifier: form.Identifier || undefined,
      Locator: form.Locator || undefined,
      URL: form.URL || undefined,
      Summary: form.Summary || undefined,
      Topics: form.Topics || undefined,
      Media: form.Media || undefined,
    }
    try {
      if (editing) { await spUpdate(LIST, editing.id, payload); addToast('success', L('อัปเดตแหล่งอ้างอิงแล้ว', 'Reference updated')) }
      else { await spCreate(LIST, payload); addToast('success', L('เพิ่มเข้าคลังแล้ว', 'Added to library')) }
      setShowModal(false); load()
    } catch { addToast('error', L('บันทึกไม่สำเร็จ', 'Save failed')) } finally { setSaving(false) }
  }

  async function remove(r: ProjectReference) {
    const used = usage.filter(u => u.ReferenceID === r.id)
    const warn = used.length
      ? L(`\n\nแหล่งนี้ถูกอ้างอิงอยู่ใน ${used.length} โครงการ — ลบแล้วโครงการเหล่านั้นจะเสียแหล่งที่มาไปด้วย`, `\n\nThis source is cited in ${used.length} projects — deleting it removes the source from those projects too`)
      : ''
    if (!window.confirm(L(`ลบ "${r.Title}" ออกจากคลัง?${warn}`, `Delete "${r.Title}" from the library?${warn}`))) return
    try {
      await spDelete(LIST, r.id)
      // เก็บกวาดลิสต์เชื่อม ไม่ให้เหลือรายการชี้ไปหาของที่ไม่มีแล้ว
      for (const u of used) { try { await spDelete(LINK_LIST, u.id) } catch { /* ข้ามไป */ } }
      setRows(prev => prev.filter(x => x.id !== r.id))
      setUsage(prev => prev.filter(u => u.ReferenceID !== r.id))
      addToast('success', L('ลบแล้ว', 'Deleted'))
    } catch { addToast('error', L('ลบไม่สำเร็จ', 'Delete failed')) }
  }

  async function copy(text: string, key: string) {
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text)
      else {
        const ta = document.createElement('textarea')
        ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0'
        document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove()
      }
      setCopied(key); setTimeout(() => setCopied(''), 1500)
    } catch { addToast('error', L('คัดลอกไม่สำเร็จ', 'Copy failed')) }
  }

  // หัวข้อทั้งหมดที่มีในคลัง เรียงตามจำนวนที่ใช้ — พอหนังสือเยอะ ตัวกรองนี้แคบกว่าประเภท
  const topicCounts = useMemo(() => {
    const m = new Map<string, number>()
    for (const r of rows) {
      for (const t of (r.Topics || '').split(',').map(x => x.trim()).filter(Boolean)) {
        m.set(t, (m.get(t) ?? 0) + 1)
      }
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'th'))
  }, [rows])

  const tree = useMemo(() => buildTree(folders), [folders])

  // นับของในแต่ละตะกร้า (รวมลูกหลาน) — แม่ที่ลูกมีของต้องไม่ขึ้น 0
  const folderCounts = useMemo(() => {
    const direct = new Map<number, number>()
    for (const r of rows) {
      const f = Number(r.FolderID ?? 0)
      if (f) direct.set(f, (direct.get(f) ?? 0) + 1)
    }
    return countsWithDescendants(tree, direct)
  }, [rows, tree])

  const unfiled = useMemo(() => rows.filter(r => !Number(r.FolderID ?? 0)).length, [rows])

  const filtered = useMemo(() => rows.filter(r => {
    if (folderFilter !== null) {
      const rf = Number(r.FolderID ?? 0)
      if (folderFilter === ROOT) { if (rf) return false }                       // ยังไม่จัดเข้าตะกร้า
      else {
        const allow = withSub ? subtreeIds(tree, folderFilter) : [folderFilter]
        if (!allow.includes(rf)) return false
      }
    }
    if (typeFilter && (r.RefType || 'Other') !== typeFilter) return false
    if (topicFilter && !(r.Topics || '').split(',').map(x => x.trim()).includes(topicFilter)) return false
    if (!search.trim()) return true
    const q = search.toLowerCase()
    return [r.Title, r.Authors, r.Publisher, r.Identifier, r.Summary, r.Topics, r.Media]
      .some(v => (v || '').toLowerCase().includes(q))
  }), [rows, search, typeFilter, topicFilter, folderFilter, withSub, tree])

  const grouped = useMemo(() => {
    const m = new Map<string, ProjectReference[]>()
    for (const r of filtered) m.set(r.RefType || 'Other', [...(m.get(r.RefType || 'Other') ?? []), r])
    return [...m.entries()].sort(([a], [b]) => REF_TYPES.indexOf(a as never) - REF_TYPES.indexOf(b as never))
  }, [filtered])

  const typeCounts = useMemo(() => {
    const m = new Map<string, number>()
    for (const r of rows) m.set(r.RefType || 'Other', (m.get(r.RefType || 'Other') ?? 0) + 1)
    return m
  }, [rows])

  const usageByRef = useMemo(() => {
    const m = new Map<number, ProjectReferenceLink[]>()
    for (const u of usage) m.set(u.ReferenceID, [...(m.get(u.ReferenceID) ?? []), u])
    return m
  }, [usage])

  // ── ตะกร้าเก็บ ──
  async function saveFolder(e: React.FormEvent) {
    e.preventDefault()
    const name = fName.trim()
    if (!name) return
    try {
      if (fEditId) {
        await spUpdate(FOLDER_LIST, fEditId, { Title: name, ParentID: fParent })
        setFolders(prev => prev.map(f => f.id === fEditId ? { ...f, Title: name, ParentID: fParent } : f))
        addToast('success', L('บันทึกตะกร้าแล้ว', 'Folder saved'))
      } else {
        const res = await spCreate(FOLDER_LIST, { Title: name, ParentID: fParent })
        setFolders(prev => [...prev, { id: res.id, Title: name, ParentID: fParent }])
        // กางตะกร้าแม่ให้เห็นตัวที่เพิ่งสร้าง ไม่ต้องไปหาเอง
        if (fParent) setExpanded(prev => new Set(prev).add(fParent))
        addToast('success', L('สร้างตะกร้าแล้ว', 'Folder created'))
      }
      setFName(''); setFEditId(null); setFParent(ROOT)
    } catch { addToast('error', L('บันทึกไม่สำเร็จ — ลิสต์ PM_RefFolders มีหรือยัง', 'Save failed — does the PM_RefFolders list exist?')) }
  }

  async function removeFolder(node: FolderNode) {
    const ids = subtreeIds(tree, node.id)
    const items = rows.filter(r => ids.includes(Number(r.FolderID ?? 0)))
    const msg = ids.length > 1
      ? L(`ลบ "${node.name}" และตะกร้าย่อยอีก ${ids.length - 1} อัน?`, `Delete "${node.name}" and ${ids.length - 1} subfolders?`)
      : L(`ลบตะกร้า "${node.name}"?`, `Delete folder "${node.name}"?`)
    const warn = items.length
      ? L(`\n\nรายการ ${items.length} ชิ้นข้างในจะถูกย้ายไป "ยังไม่จัดเข้าตะกร้า" (ไม่ถูกลบ)`, `\n\nThe ${items.length} items inside will be moved to "Unfiled" (not deleted)`)
      : ''
    if (!window.confirm(msg + warn)) return
    try {
      // ย้ายของออกก่อน แล้วค่อยลบตะกร้า — ลบก่อนจะเหลือของที่ชี้ไปหาตะกร้าที่ไม่มีแล้ว
      for (const r of items) {
        await spUpdate(LIST, r.id, { FolderID: null })
      }
      for (const id of ids) {
        try { await spDelete(FOLDER_LIST, id) } catch { /* ลบไปแล้วก็ข้าม */ }
      }
      setRows(prev => prev.map(r => ids.includes(Number(r.FolderID ?? 0)) ? { ...r, FolderID: 0 } : r))
      setFolders(prev => prev.filter(f => !ids.includes(f.id)))
      if (folderFilter !== null && ids.includes(folderFilter)) setFolderFilter(null)
      addToast('success', L('ลบตะกร้าแล้ว', 'Folder deleted'))
    } catch { addToast('error', L('ลบไม่สำเร็จ', 'Delete failed')) }
  }

  async function moveRefTo(r: ProjectReference, folderId: number) {
    try {
      await spUpdate(LIST, r.id, { FolderID: folderId || null })
      setRows(prev => prev.map(x => x.id === r.id ? { ...x, FolderID: folderId } : x))
      setMovingRef(null)
      addToast('success', folderId ? L(`ย้ายไป "${pathLabel(tree, folderId)}" แล้ว`, `Moved to "${pathLabel(tree, folderId)}"`) : L('นำออกจากตะกร้าแล้ว', 'Removed from folder'))
    } catch { addToast('error', L('ย้ายไม่สำเร็จ', 'Move failed')) }
  }

  async function exportExcel() {
    try {
      const XLSX = await import('xlsx')
      const rowsOut = filtered.map(r => ({
        [L('ประเภท', 'Type')]: REF_TYPE_TH[r.RefType ?? 'Other'] ?? r.RefType ?? '',
        [L('ชื่อเรื่อง', 'Title')]: r.Title,
        [L('ผู้แต่ง', 'Authors')]: r.Authors ?? '',
        [L('ปี', 'Year')]: r.Year ?? '',
        [L('สำนักพิมพ์', 'Publisher')]: r.Publisher ?? '',
        [L('ครั้งที่พิมพ์', 'Edition')]: r.Edition ?? '',
        [L('เลขอ้างอิง', 'Identifier')]: r.Identifier ?? '',
        [L('ตำแหน่งที่อ้างถึง', 'Location cited')]: r.Locator ?? '',
        [L('ตะกร้าเก็บ', 'Folder')]: pathLabel(tree, Number(r.FolderID ?? 0)),
        [L('หัวข้อ', 'Topics')]: r.Topics ?? '',
        'URL': r.URL ?? '',
        [L('จำนวนคลิป/ลิงก์', 'Clips/links')]: parseMediaLinks(r.Media).length,
        [L('จำนวนหัวข้อ', 'Sections')]: parseSections(r.Summary).filter(x => x.heading).length,
        [L('ลิงก์ในเนื้อหา', 'Links in content')]: countLinks(r.Summary),
        [L('ใช้ในโครงการ', 'Used in projects')]: (usageByRef.get(r.id) ?? []).map(u => projectNames[u.ProjectID] ?? `#${u.ProjectID}`).join(', '),
        [L('สรุปสาระ', 'Summary')]: r.Summary ?? '',
        [L('บรรทัดอ้างอิง', 'Citation')]: formatCitation(r),
      }))
      const ws = XLSX.utils.json_to_sheet(rowsOut)
      ws['!cols'] = [12, 40, 24, 6, 20, 12, 20, 18, 26, 22, 34, 14, 11, 13, 28, 60, 60].map(w => ({ wch: w }))
      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, L('แหล่งอ้างอิง', 'References'))
      XLSX.writeFile(wb, `references-${new Date().toISOString().slice(0, 10)}.xlsx`)
    } catch { addToast('error', L('สร้างไฟล์ Excel ไม่สำเร็จ', 'Failed to create Excel file')) }
  }

  // ── มุมมองตาราง — ใช้ตอนคลังใหญ่ เรียง/กวาดสายตาได้เร็วกว่าการ์ด ──
  const columns: Column<ProjectReference>[] = [
    {
      key: 'type', label: L('ประเภท', 'Type'), sortValue: r => REF_TYPE_TH[r.RefType ?? 'Other'] ?? '',
      render: r => (
        <span className="whitespace-nowrap text-gray-600 dark:text-gray-300">
          {REF_TYPE_ICON[r.RefType ?? 'Other'] ?? '🔖'} {REF_TYPE_TH[r.RefType ?? 'Other'] ?? r.RefType}
        </span>
      ),
    },
    {
      key: 'title', label: L('ชื่อเรื่อง', 'Title'), sortValue: r => r.Title ?? '',
      render: r => (
        <div className="min-w-0">
          <p className="font-medium text-gray-900 dark:text-gray-100 truncate max-w-[320px]">{r.Title}</p>
          {r.Topics && <p className="text-[11px] text-gray-400 truncate max-w-[320px]">{r.Topics}</p>}
        </div>
      ),
    },
    { key: 'authors', label: L('ผู้แต่ง', 'Authors'), sortValue: r => r.Authors ?? '',
      render: r => <span className="text-gray-600 dark:text-gray-300 truncate block max-w-[180px]">{r.Authors || '-'}</span> },
    { key: 'year', label: L('ปี', 'Year'), align: 'center', sortValue: r => r.Year ?? '',
      render: r => <span className="text-gray-500">{r.Year || '-'}</span> },
    { key: 'ident', label: L('เลขอ้างอิง', 'Identifier'), sortValue: r => r.Identifier ?? '',
      render: r => <span className="text-gray-500 truncate block max-w-[160px]">{r.Identifier || '-'}</span> },
    {
      key: 'folder', label: L('ตะกร้า', 'Folder'), sortValue: r => pathLabel(tree, Number(r.FolderID ?? 0)),
      render: r => {
        const f = Number(r.FolderID ?? 0)
        return f
          ? <span className="text-gray-600 dark:text-gray-300 truncate block max-w-[200px]">{pathLabel(tree, f)}</span>
          : <span className="text-gray-300">-</span>
      },
    },
    {
      key: 'sections', label: L('หัวข้อ', 'Sections'), align: 'center',
      sortValue: r => parseSections(r.Summary).filter(x => x.heading).length,
      render: r => {
        const n = parseSections(r.Summary).filter(x => x.heading).length
        const l = countLinks(r.Summary)
        return n || l
          ? <span className="text-gray-500 whitespace-nowrap">{n || '-'}{l > 0 && <span className="text-gray-400"> · 🔗{l}</span>}</span>
          : <span className="text-gray-300">-</span>
      },
    },
    {
      key: 'media', label: L('คลิป', 'Clips'), align: 'center', sortValue: r => parseMediaLinks(r.Media).length,
      render: r => {
        const n = parseMediaLinks(r.Media).length
        return n ? <span className="text-red-600 dark:text-red-400 font-medium">▶ {n}</span> : <span className="text-gray-300">-</span>
      },
    },
    {
      key: 'usage', label: L('ใช้ในโครงการ', 'Used in projects'), align: 'center', sortValue: r => (usageByRef.get(r.id) ?? []).length,
      render: r => {
        const n = (usageByRef.get(r.id) ?? []).length
        return n ? <span className="text-primary-600 font-medium">{n}</span> : <span className="text-gray-300">-</span>
      },
    },
    {
      key: 'actions', label: '', align: 'right',
      render: r => (
        <div className="flex items-center gap-1 justify-end" onClick={e => e.stopPropagation()}>
          <button onClick={() => copy(formatCitation(r), String(r.id))} title={L('คัดลอกบรรทัดอ้างอิง', 'Copy citation')}
            className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-400 hover:text-primary-600">
            {copied === String(r.id) ? <Check size={13} className="text-emerald-500" /> : <Copy size={13} />}
          </button>
          {canEdit && (
            <button onClick={() => openEdit(r)} title={L('แก้ไข', 'Edit')}
              className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-400 hover:text-primary-600">
              <Edit2 size={13} />
            </button>
          )}
          {canDelete && (
            <button onClick={() => remove(r)} title={L('ลบออกจากคลัง', 'Delete from library')}
              className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800 text-red-400 hover:text-red-600">
              <Trash2 size={13} />
            </button>
          )}
        </div>
      ),
    },
  ]

  // ชื่อไฟล์แนบของรายการ — ใช้ให้ [[ชื่อไฟล์]] ในเนื้อหาหาไฟล์เจอ
  const noteFiles = (r: ProjectReference) => ({
    listName: LIST, itemId: r.id,
    names: (r.AttachmentFiles ?? []).map(f => f.FileName),
  })

  const inputCx = 'w-full px-3 py-2 text-sm border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 focus:outline-none focus:ring-2 focus:ring-primary-500'
  const labelCx = 'block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1'

  return (
    <div>
      <Header title={tr('nav.references')} />
      <div className="p-4 md:p-6 space-y-4">

        {missing ? (
          <div className="text-center py-16 text-gray-400">
            <BookOpen size={36} className="mx-auto mb-3 opacity-30" />
            <p className="text-sm">{L('ยังไม่มีลิสต์', 'Missing list')} <code className="text-xs bg-gray-100 dark:bg-gray-800 px-1.5 py-0.5 rounded">PM_References</code> {L('ใน SharePoint', 'in SharePoint')}</p>
            <p className="text-xs mt-1">{L('ดูคอลัมน์ที่ต้องสร้างในเอกสาร References-Setup.md', 'See the required columns in References-Setup.md')}</p>
          </div>
        ) : (<>
          <div className="flex flex-wrap items-center gap-2">
            {canEdit && <Button onClick={openAdd}><Plus size={15} /> {L('เพิ่มแหล่งอ้างอิง', 'Add reference')}</Button>}
            <div className="flex items-center gap-2 flex-1 min-w-[200px] bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-lg px-3 py-2">
              <Search size={16} className="text-gray-400" />
              <input value={search} onChange={e => setSearch(e.target.value)} placeholder={L('ค้นหาชื่อเรื่อง / ผู้แต่ง / ISBN / หัวข้อ...', 'Search title / author / ISBN / topic...')}
                className="flex-1 bg-transparent text-sm focus:outline-none" />
            </div>
            {canEdit && (
              <Button variant="secondary" onClick={() => { setFName(''); setFEditId(null); setFParent(ROOT); setShowFolderMgr(true) }}>
                <FolderPlus size={15} /> {L('ตะกร้าเก็บ', 'Folders')}
              </Button>
            )}
            {rows.length > 0 && (<>
              <ViewToggle mode={view} onChange={setView} />
              <Button variant="secondary" onClick={() => copy(formatBibliography(filtered), '__all__')}
                title={L('คัดลอกบรรณานุกรมของรายการที่เห็นอยู่', 'Copy bibliography of visible items')}>
                {copied === '__all__' ? <Check size={15} className="text-emerald-500" /> : <Copy size={15} />}
                {L('คัดลอกบรรณานุกรม', 'Copy bibliography')}
              </Button>
              <Button variant="secondary" onClick={exportExcel} title={L('ส่งออกรายการที่กรองอยู่', 'Export filtered items')}>
                <FileSpreadsheet size={15} /> Excel
              </Button>
            </>)}
          </div>

          {typeCounts.size > 1 && (
            <div className="flex flex-wrap gap-1.5">
              <button onClick={() => setTypeFilter('')}
                className={`text-xs px-2.5 py-1 rounded-full border transition-colors ${!typeFilter ? 'bg-primary-600 text-white border-primary-600' : 'border-gray-200 dark:border-gray-700 text-gray-500'}`}>
                {L('ทั้งหมด', 'All')} ({rows.length})
              </button>
              {REF_TYPES.filter(t => typeCounts.has(t)).map(t => (
                <button key={t} onClick={() => setTypeFilter(typeFilter === t ? '' : t)}
                  className={`text-xs px-2.5 py-1 rounded-full border transition-colors ${typeFilter === t ? 'bg-primary-600 text-white border-primary-600' : 'border-gray-200 dark:border-gray-700 text-gray-500'}`}>
                  {REF_TYPE_ICON[t]} {REF_TYPE_TH[t]} ({typeCounts.get(t)})
                </button>
              ))}
            </div>
          )}

          {topicCounts.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-gray-400 mr-0.5">{L('หัวข้อ', 'Topics')}</span>
              {topicCounts.slice(0, 14).map(([t, n]) => (
                <button key={t} onClick={() => setTopicFilter(topicFilter === t ? '' : t)}
                  className={`text-xs px-2.5 py-1 rounded-full border transition-colors ${topicFilter === t ? 'bg-primary-600 text-white border-primary-600' : 'border-gray-200 dark:border-gray-700 text-gray-500'}`}>
                  {t} ({n})
                </button>
              ))}
              {topicFilter && (
                <button onClick={() => setTopicFilter('')} className="text-xs text-gray-400 hover:text-red-500 inline-flex items-center gap-0.5">
                  <X size={11} /> {L('ล้าง', 'Clear')}
                </button>
              )}
            </div>
          )}

          {/* ── ตะกร้าเก็บ (โฟลเดอร์ซ้อนชั้น) ── */}
          {(folders.length > 0 || unfiled > 0) && (
            <div className="border border-gray-200 dark:border-gray-800 rounded-xl p-2">
              <div className="flex flex-wrap items-center gap-2 mb-1.5">
                <span className="text-[11px] text-gray-400">{L('ตะกร้าเก็บ', 'Folders')}</span>
                {folders.length > 0 && (
                  <label className="flex items-center gap-1 text-[11px] text-gray-500 cursor-pointer select-none">
                    <input type="checkbox" checked={withSub} onChange={e => setWithSub(e.target.checked)}
                      className="w-3 h-3 accent-primary-600" />
                    {L('รวมตะกร้าย่อย', 'Include subfolders')}
                  </label>
                )}
                {folderFilter !== null && (
                  <span className="text-[11px] text-primary-600">
                    {folderFilter === ROOT ? L('ยังไม่จัดเข้าตะกร้า', 'Unfiled') : pathLabel(tree, folderFilter)}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap gap-1">
                <button onClick={() => setFolderFilter(null)}
                  className={`text-xs px-2.5 py-1 rounded-lg transition-colors ${folderFilter === null ? 'bg-primary-600 text-white' : 'text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800'}`}>
                  {L('ทั้งหมด', 'All')} ({rows.length})
                </button>
                {unfiled > 0 && (
                  <button onClick={() => setFolderFilter(folderFilter === ROOT ? null : ROOT)}
                    className={`text-xs px-2.5 py-1 rounded-lg inline-flex items-center gap-1 transition-colors ${folderFilter === ROOT ? 'bg-primary-600 text-white' : 'text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800'}`}>
                    <Inbox size={12} /> {L('ยังไม่จัดเข้าตะกร้า', 'Unfiled')} ({unfiled})
                  </button>
                )}
              </div>

              {folders.length > 0 && (
                <div className="mt-1 space-y-0.5 max-h-56 overflow-y-auto pr-1">
                  {flatten(tree, expanded).map(n => (
                    <div key={n.id} className="flex items-center gap-1 group/f"
                      style={{ paddingLeft: n.depth * 14 }}>
                      {n.children.length > 0 ? (
                        <button onClick={() => setExpanded(prev => {
                          const next = new Set(prev)
                          if (next.has(n.id)) next.delete(n.id); else next.add(n.id)
                          return next
                        })} className="p-0.5 text-gray-400 hover:text-primary-600 flex-shrink-0">
                          <ChevronRight size={12} className={`transition-transform ${expanded.has(n.id) ? 'rotate-90' : ''}`} />
                        </button>
                      ) : <span className="w-[17px] flex-shrink-0" />}

                      <button onClick={() => setFolderFilter(folderFilter === n.id ? null : n.id)}
                        className={`flex-1 min-w-0 text-left text-xs px-2 py-0.5 rounded-lg inline-flex items-center gap-1.5 transition-colors ${
                          folderFilter === n.id ? 'bg-primary-600 text-white' : 'text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800'}`}>
                        <Folder size={12} className="flex-shrink-0" />
                        <span className="truncate">{n.name}</span>
                        <span className={folderFilter === n.id ? 'text-white/70' : 'text-gray-400'}>
                          ({folderCounts.get(n.id) ?? 0})
                        </span>
                      </button>

                      {canEdit && (
                        <span className="flex items-center gap-0.5 opacity-0 group-hover/f:opacity-100 transition-opacity flex-shrink-0">
                          <button onClick={() => { setFEditId(null); setFParent(n.id); setFName(''); setShowFolderMgr(true) }}
                            title={L('สร้างตะกร้าย่อยข้างใน', 'Create subfolder inside')} className="p-0.5 text-gray-400 hover:text-primary-600"><FolderPlus size={12} /></button>
                          <button onClick={() => { setFEditId(n.id); setFName(n.name); setFParent(n.parentId); setShowFolderMgr(true) }}
                            title={L('เปลี่ยนชื่อ / ย้าย', 'Rename / Move')} className="p-0.5 text-gray-400 hover:text-primary-600"><Edit2 size={12} /></button>
                          {canDelete && (
                            <button onClick={() => removeFolder(n)} title={L('ลบตะกร้า', 'Delete folder')}
                              className="p-0.5 text-gray-400 hover:text-red-500"><Trash2 size={12} /></button>
                          )}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* จำนวนที่เห็นอยู่ตอนนี้ — พอกรองแล้วต้องรู้ว่าเหลือเท่าไหร่จากทั้งหมด */}
          {!loading && rows.length > 0 && (
            <p className="text-[11px] text-gray-400">
              {L(`แสดง ${filtered.length} จาก ${rows.length} รายการ`, `Showing ${filtered.length} of ${rows.length} items`)}
              {(typeFilter || topicFilter || search.trim()) && L(' (กรองอยู่)', ' (filtered)')}
            </p>
          )}

          {loading ? (
            <p className="text-center text-sm text-gray-400 py-12">{L('กำลังโหลด...', 'Loading...')}</p>
          ) : filtered.length === 0 ? (
            <div className="text-center py-16 text-gray-400">
              <BookOpen size={32} className="mx-auto mb-3 opacity-30" />
              <p className="text-sm">{rows.length === 0 ? L('ยังไม่มีแหล่งอ้างอิงในคลัง', 'No references in the library yet') : L('ไม่พบรายการที่ค้นหา', 'No matching items')}</p>
            </div>
          ) : view === 'table' ? (
            <DataTable
              rows={filtered}
              columns={columns}
              rowKey={r => r.id}
              onRowClick={r => setDetail(r)}
              emptyText={L('ไม่พบรายการ', 'No items found')}
            />
          ) : (
            <div className="space-y-5">
              {grouped.map(([type, items]) => (
                <div key={type}>
                  <div className="flex items-center gap-2 mb-2">
                    <h2 className="text-sm font-semibold text-gray-700 dark:text-gray-200">
                      {REF_TYPE_ICON[type] ?? '🔖'} {REF_TYPE_TH[type] ?? type}
                    </h2>
                    <span className="text-xs text-gray-400">({items.length})</span>
                    <div className="flex-1 h-px bg-gray-100 dark:bg-gray-800" />
                  </div>
                  <div className="space-y-2">
                    {items.map(r => {
                      const citation = formatCitation(r)
                      const open = openId === r.id
                      const used = usageByRef.get(r.id) ?? []
                      return (
                        <div key={r.id} className="subpanel rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-3">
                          <div className="flex items-start gap-2">
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{r.Title}</p>
                              {citation && citation !== `${r.Title}.` && (
                                <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5 break-words">{citation}</p>
                              )}
                              {/* เนื้อหาโชว์บนการ์ดเลย ไม่ต้องกดเปิด */}
                              <ReferenceContent summary={r.Summary} media={r.Media} files={noteFiles(r)} />
                              <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                                {(r.Topics || '').split(',').map(t => t.trim()).filter(Boolean).map(t => (
                                  <Badge key={t} className="bg-primary-50 text-primary-700 dark:bg-primary-900/20 dark:text-primary-300">{t}</Badge>
                                ))}
                                {r.Identifier && <Badge className="bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400">{r.Identifier}</Badge>}
                                {Number(r.FolderID ?? 0) > 0 && (
                                  <Badge className="bg-amber-50 text-amber-700 dark:bg-amber-900/20 dark:text-amber-300">
                                    📁 {pathLabel(tree, Number(r.FolderID))}
                                  </Badge>
                                )}
                                {parseSections(r.Summary).filter(x => x.heading).length > 0 && (
                                  <Badge className="bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400">
                                    {L(`${parseSections(r.Summary).filter(x => x.heading).length} หัวข้อ`, `${parseSections(r.Summary).filter(x => x.heading).length} sections`)}
                                  </Badge>
                                )}
                                {countLinks(r.Summary) > 0 && (
                                  <Badge className="bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400">
                                    🔗 {countLinks(r.Summary)}
                                  </Badge>
                                )}
                                {parseMediaLinks(r.Media).length > 0 && (
                                  <Badge className="bg-red-50 text-red-600 dark:bg-red-900/20 dark:text-red-400">
                                    ▶ {L(`${parseMediaLinks(r.Media).length} คลิป`, `${parseMediaLinks(r.Media).length} clips`)}
                                  </Badge>
                                )}
                                {r.URL && (
                                  <a href={r.URL} target="_blank" rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-xs text-primary-600 hover:underline">
                                    {L('เปิดลิงก์', 'Open link')} <ExternalLink size={10} />
                                  </a>
                                )}
                              </div>
                              {/* ถูกใช้ในโครงการไหนบ้าง — กดไปดูบริบทที่ใช้จริงได้ */}
                              {used.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1.5 mt-2">
                                  <FolderOpen size={11} className="text-gray-400" />
                                  {used.map(u => (
                                    <Link key={u.id} to={`/projects/${u.ProjectID}`}
                                      className="text-[11px] px-2 py-0.5 rounded-full bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:bg-primary-100 dark:hover:bg-primary-900/30 transition-colors"
                                      title={u.AppliedTo || undefined}>
                                      {projectNames[u.ProjectID] ?? L(`โครงการ #${u.ProjectID}`, `Project #${u.ProjectID}`)}
                                    </Link>
                                  ))}
                                </div>
                              )}
                            </div>
                            <div className="flex items-center gap-1 flex-shrink-0">
                              <button onClick={() => copy(citation, String(r.id))} title={L('คัดลอกบรรทัดอ้างอิง', 'Copy citation')}
                                className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-400 hover:text-primary-600 transition-colors">
                                {copied === String(r.id) ? <Check size={13} className="text-emerald-500" /> : <Copy size={13} />}
                              </button>
                              {canEdit && (
                            <button onClick={() => setMovingRef(r)} title={L('ย้ายเข้าตะกร้า', 'Move to folder')}
                              className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-400 hover:text-primary-600 transition-colors">
                              <FolderInput size={13} />
                            </button>
                          )}
                          <button onClick={() => setOpenId(open ? null : r.id)} title={L('สรุป / ไฟล์แนบ', 'Summary / Attachments')}
                                className={`p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors ${open ? 'text-primary-600' : 'text-gray-400 hover:text-primary-600'}`}>
                                <Paperclip size={13} />
                              </button>
                              {canEdit && (
                                <button onClick={() => openEdit(r)} title={L('แก้ไข', 'Edit')}
                                  className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-400 hover:text-primary-600 transition-colors">
                                  <Edit2 size={13} />
                                </button>
                              )}
                              {canDelete && (
                                <button onClick={() => remove(r)} title={L('ลบออกจากคลัง', 'Delete from library')}
                                  className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800 text-red-400 hover:text-red-600 transition-colors">
                                  <Trash2 size={13} />
                                </button>
                              )}
                            </div>
                          </div>

                          {open && (
                            <div className="mt-3 pt-3 border-t border-gray-100 dark:border-gray-800 space-y-3">
                              <AttachmentSection listName={LIST} itemId={r.id} readOnly={!canEdit} />
                              {r.Author?.Title && <p className="text-[11px] text-gray-400">{L(`เพิ่มเข้าคลังโดย ${r.Author.Title}`, `Added by ${r.Author.Title}`)}</p>}
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>)}
      </div>

      {/* ── สร้าง / แก้ตะกร้าเก็บ ── */}
      <Modal open={showFolderMgr} onClose={() => setShowFolderMgr(false)}
        title={fEditId ? L('แก้ไขตะกร้าเก็บ', 'Edit folder') : L('สร้างตะกร้าเก็บ', 'Create folder')} size="md">
        <form onSubmit={e => { void saveFolder(e); }} className="space-y-3">
          <div>
            <label className={labelCx}>{L('ชื่อตะกร้า *', 'Folder name *')}</label>
            <input required autoFocus value={fName} onChange={e => setFName(e.target.value)}
              className={inputCx} placeholder={L('เช่น Network, Firewall, Fortigate', 'e.g. Network, Firewall, Fortigate')} />
          </div>
          <div>
            <label className={labelCx}>{L('อยู่ใต้ตะกร้า', 'Parent folder')}</label>
            <select value={String(fParent)} onChange={e => setFParent(Number(e.target.value))} className={inputCx}>
              <option value="0">{L('— ชั้นบนสุด —', '— Top level —')}</option>
              {/* ตอนแก้ไข ต้องไม่ให้เลือกตัวเองหรือลูกหลาน ไม่งั้นกิ่งจะหลุดหายทั้งกิ่ง */}
              {(fEditId ? moveTargets(tree, fEditId) : flatten(tree)).map(n => (
                <option key={n.id} value={String(n.id)}>
                  {'\u00a0'.repeat(n.depth * 3)}{n.name}
                </option>
              ))}
            </select>
            {fEditId && (
              <p className="text-[11px] text-gray-400 mt-1">
                {L('ตะกร้าของตัวเองและตะกร้าย่อยไม่ขึ้นในรายการนี้ — ย้ายเข้าไปในตัวเองไม่ได้', 'This folder and its subfolders are not listed — a folder cannot be moved into itself')}
              </p>
            )}
          </div>
          <div className="flex gap-2">
            <Button type="submit" className="flex-1 justify-center">{fEditId ? L('บันทึก', 'Save') : L('สร้าง', 'Create')}</Button>
            <Button type="button" variant="ghost" onClick={() => setShowFolderMgr(false)}>{L('ปิด', 'Close')}</Button>
          </div>
          {!fEditId && folders.length > 0 && (
            <p className="text-[11px] text-gray-400">
              {L('สร้างแล้วหน้าต่างนี้ไม่ปิด — พิมพ์ชื่อถัดไปได้เลย สร้างหลายอันรวดเดียว', 'This window stays open after creating — type the next name to create several at once')}
            </p>
          )}
        </form>
      </Modal>

      {/* ── ย้ายรายการเข้าตะกร้า ── */}
      <Modal open={!!movingRef} onClose={() => setMovingRef(null)} title={L('ย้ายเข้าตะกร้าเก็บ', 'Move to folder')} size="md">
        {movingRef && (
          <div className="space-y-2">
            <p className="text-sm text-gray-700 dark:text-gray-200 truncate">{movingRef.Title}</p>
            <p className="text-[11px] text-gray-400">
              {L('อยู่ที่:', 'Currently in:')} {Number(movingRef.FolderID ?? 0) ? pathLabel(tree, Number(movingRef.FolderID)) : L('ยังไม่จัดเข้าตะกร้า', 'Unfiled')}
            </p>
            <div className="max-h-[45vh] overflow-y-auto space-y-0.5 border-t border-gray-100 dark:border-gray-800 pt-2">
              <button onClick={() => void moveRefTo(movingRef, 0)}
                className="w-full text-left text-xs px-2 py-1.5 rounded-lg inline-flex items-center gap-1.5 hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-600 dark:text-gray-300">
                <Inbox size={12} /> {L('— นำออกจากตะกร้า —', '— Remove from folder —')}
              </button>
              {flatten(tree).map(n => (
                <button key={n.id} onClick={() => void moveRefTo(movingRef, n.id)}
                  style={{ paddingLeft: 8 + n.depth * 14 }}
                  className={`w-full text-left text-xs pr-2 py-1.5 rounded-lg inline-flex items-center gap-1.5 hover:bg-primary-50 dark:hover:bg-primary-900/20 ${
                    Number(movingRef.FolderID ?? 0) === n.id ? 'text-primary-600 font-medium' : 'text-gray-600 dark:text-gray-300'}`}>
                  <Folder size={12} className="flex-shrink-0" /> {n.name}
                  {Number(movingRef.FolderID ?? 0) === n.id && <Check size={12} />}
                </button>
              ))}
            </div>
            {folders.length === 0 && (
              <p className="text-xs text-gray-400 text-center py-3">{L('ยังไม่มีตะกร้า — กด "ตะกร้าเก็บ" เพื่อสร้างก่อน', 'No folders yet — click "Folders" to create one first')}</p>
            )}
          </div>
        )}
      </Modal>

      {/* รายละเอียดเต็ม — ใช้ตอนกดแถวในมุมมองตาราง */}
      <Modal open={!!detail} onClose={() => setDetail(null)} title={detail?.Title} size="lg">
        {detail && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge className="bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400">
                {REF_TYPE_ICON[detail.RefType ?? 'Other'] ?? '🔖'} {REF_TYPE_TH[detail.RefType ?? 'Other'] ?? detail.RefType}
              </Badge>
              {Number(detail.FolderID ?? 0) > 0 && (
                <Badge className="bg-amber-50 text-amber-700 dark:bg-amber-900/20 dark:text-amber-300">
                  📁 {pathLabel(tree, Number(detail.FolderID))}
                </Badge>
              )}
              {canEdit && (
                <button onClick={() => { const r = detail; setDetail(null); setMovingRef(r) }}
                  className="text-[11px] text-primary-600 hover:underline inline-flex items-center gap-1">
                  <FolderInput size={11} /> {L('ย้ายตะกร้า', 'Move folder')}
                </button>
              )}
              {(detail.Topics || '').split(',').map(t => t.trim()).filter(Boolean).map(t => (
                <Badge key={t} className="bg-primary-50 text-primary-700 dark:bg-primary-900/20 dark:text-primary-300">{t}</Badge>
              ))}
            </div>

            <div className="flex items-start gap-2 bg-gray-50 dark:bg-gray-800/50 rounded-lg p-2.5">
              <p className="text-xs text-gray-700 dark:text-gray-200 break-words flex-1">{formatCitation(detail)}</p>
              <button onClick={() => copy(formatCitation(detail), `d${detail.id}`)} title={L('คัดลอกบรรทัดอ้างอิง', 'Copy citation')}
                className="p-1 rounded hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-400 hover:text-primary-600 flex-shrink-0">
                {copied === `d${detail.id}` ? <Check size={13} className="text-emerald-500" /> : <Copy size={13} />}
              </button>
            </div>

            {detail.URL && (
              <a href={detail.URL} target="_blank" rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs text-primary-600 hover:underline break-all">
                {detail.URL} <ExternalLink size={11} className="flex-shrink-0" />
              </a>
            )}

            <ReferenceContent summary={detail.Summary} media={detail.Media} files={noteFiles(detail)} />

            {(usageByRef.get(detail.id) ?? []).length > 0 && (
              <div>
                <p className="text-xs font-semibold text-gray-500 mb-1.5">{L('ใช้ในโครงการ', 'Used in projects')}</p>
                <div className="flex flex-wrap gap-1.5">
                  {(usageByRef.get(detail.id) ?? []).map(u => (
                    <Link key={u.id} to={`/projects/${u.ProjectID}`} onClick={() => setDetail(null)}
                      className="text-[11px] px-2 py-0.5 rounded-full bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:bg-primary-100 dark:hover:bg-primary-900/30 transition-colors"
                      title={u.AppliedTo || undefined}>
                      {projectNames[u.ProjectID] ?? L(`โครงการ #${u.ProjectID}`, `Project #${u.ProjectID}`)}
                    </Link>
                  ))}
                </div>
              </div>
            )}

            <div className="pt-1 border-t border-gray-100 dark:border-gray-800">
              <AttachmentSection listName={LIST} itemId={detail.id} readOnly={!canEdit} />
            </div>

            {canEdit && (
              <Button variant="secondary" className="w-full justify-center"
                onClick={() => { const r = detail; setDetail(null); openEdit(r) }}>
                <Edit2 size={14} /> {L('แก้ไขรายการนี้', 'Edit this item')}
              </Button>
            )}
          </div>
        )}
      </Modal>

      <Modal open={showModal} onClose={() => setShowModal(false)} title={editing ? L('แก้ไขแหล่งอ้างอิง', 'Edit reference') : L('เพิ่มแหล่งอ้างอิงเข้าคลัง', 'Add reference to library')} size="lg">
        <form onSubmit={save} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className={labelCx}>{L('ชื่อเรื่อง / ชื่อหนังสือ *', 'Title / Book title *')}</label>
              <input required value={form.Title} onChange={e => set('Title', e.target.value)} className={inputCx}
                placeholder={L('เช่น Site Reliability Engineering', 'e.g. Site Reliability Engineering')} />
            </div>
            <div>
              <label className={labelCx}>{L('ประเภท', 'Type')}</label>
              <select value={form.RefType} onChange={e => set('RefType', e.target.value)} className={inputCx}>
                {REF_TYPES.map(t => <option key={t} value={t}>{REF_TYPE_ICON[t]} {REF_TYPE_TH[t]}</option>)}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className={labelCx}>{L('ผู้แต่ง / องค์กร', 'Authors / Organization')}</label>
              <input value={form.Authors} onChange={e => set('Authors', e.target.value)} className={inputCx}
                placeholder={L('เช่น Beyer, B., Jones, C.', 'e.g. Beyer, B., Jones, C.')} />
            </div>
            <div>
              <label className={labelCx}>{L('ปี', 'Year')}</label>
              <input value={form.Year} onChange={e => set('Year', e.target.value)} className={inputCx} placeholder="2016" />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCx}>{L('สำนักพิมพ์ / ผู้เผยแพร่', 'Publisher')}</label>
              <input value={form.Publisher} onChange={e => set('Publisher', e.target.value)} className={inputCx} placeholder="O'Reilly Media" />
            </div>
            <div>
              <label className={labelCx}>{L('ครั้งที่พิมพ์ / เวอร์ชัน', 'Edition / Version')}</label>
              <input value={form.Edition} onChange={e => set('Edition', e.target.value)} className={inputCx} placeholder="2nd ed. / v3.1" />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCx}>{L('เลขอ้างอิง (ISBN / DOI / RFC)', 'Identifier (ISBN / DOI / RFC)')}</label>
              <input value={form.Identifier} onChange={e => set('Identifier', e.target.value)} className={inputCx} placeholder="ISBN 978-1491929124" />
            </div>
            <div>
              <label className={labelCx}>{L('ตำแหน่งที่มักอ้างถึง', 'Commonly cited location')}</label>
              <input value={form.Locator} onChange={e => set('Locator', e.target.value)} className={inputCx} placeholder={L('บทที่ 4 น.120-135', 'Ch. 4 pp.120-135')} />
            </div>
          </div>

          <div>
            <label className={labelCx}>URL</label>
            <input value={form.URL} onChange={e => set('URL', e.target.value)} className={inputCx} placeholder="https://..." />
          </div>

          <div>
            <label className={labelCx}>{L('หัวข้อ / แท็ก (คั่นด้วย ,)', 'Topics / Tags (comma-separated)')}</label>
            <input value={form.Topics} onChange={e => set('Topics', e.target.value)} className={inputCx} placeholder="SRE, SLO, Monitoring" />
          </div>

          <div>
            <label className={labelCx}>{L('คลิป / ลิงก์ (บรรทัดละ 1 ใส่ได้ไม่จำกัด)', 'Clips / Links (one per line, unlimited)')}</label>
            <textarea value={form.Media} onChange={e => set('Media', e.target.value)} rows={3} className={inputCx}
              placeholder={['https://youtu.be/xxxxxxxxxxx', L('ตอนที่ 2 SLO | https://youtu.be/yyyyyyyyyyy', 'Part 2 SLO | https://youtu.be/yyyyyyyyyyy')].join('\n')} />
            <p className="text-[11px] text-gray-400 mt-1">
              {L('คลิป YouTube เล่นได้ในหน้าเลย · ตั้งชื่อคลิปด้วยรูปแบบ', 'YouTube clips play inline · Name a clip with the format')} <code>{L('ชื่อ | ลิงก์', 'name | link')}</code>
              {parseMediaLinks(form.Media).length > 0 && L(` · ตอนนี้ ${parseMediaLinks(form.Media).length} รายการ`, ` · ${parseMediaLinks(form.Media).length} items now`)}
            </p>
          </div>

          <div>
            <div className="flex items-center gap-2 mb-1">
              <label className={labelCx + ' !mb-0'}>{L('เนื้อหา / บันทึกความรู้', 'Content / Knowledge notes')}</label>
              {parseSections(form.Summary).filter(x => x.heading).length > 0 && (
                <span className="text-[11px] text-gray-400">
                  {L(`${parseSections(form.Summary).filter(x => x.heading).length} หัวข้อ · ${countLinks(form.Summary)} ลิงก์`, `${parseSections(form.Summary).filter(x => x.heading).length} sections · ${countLinks(form.Summary)} links`)}
                </span>
              )}
              <button type="button" onClick={() => setPreview(p => !p)}
                className="ml-auto text-[11px] text-primary-600 hover:underline">
                {preview ? L('กลับไปแก้ไข', 'Back to edit') : L('ดูตัวอย่าง', 'Preview')}
              </button>
            </div>
            {preview ? (
              <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-3 min-h-[8rem] bg-gray-50 dark:bg-gray-800/40">
                {form.Summary.trim()
                  ? <RichNote text={form.Summary} defaultOpenFirst={false} />
                  : <p className="text-xs text-gray-400">{L('ยังไม่มีเนื้อหา', 'No content yet')}</p>}
              </div>
            ) : (
              <textarea value={form.Summary} onChange={e => set('Summary', e.target.value)} rows={10}
                className={inputCx + ' font-mono text-[13px] leading-relaxed'}
                placeholder={[
                  L('สรุปสั้น ๆ ว่าแหล่งนี้บอกอะไร', 'A short summary of what this source says'),
                  '',
                  L('## การตั้ง SLO', '## Setting SLOs'),
                  L('- เริ่มจาก SLI ที่ลูกค้ารู้สึกได้จริง', '- Start with SLIs customers actually feel'),
                  L('- อ้างอิงเพิ่ม https://sre.google/workbook/implementing-slos/', '- Further reading https://sre.google/workbook/implementing-slos/'),
                  '',
                  '## Error budget',
                  L('ดูตัวอย่างการคำนวณที่ [หน้า workbook](https://sre.google/workbook/) ประกอบ', 'See the calculation example on the [workbook page](https://sre.google/workbook/)'),
                ].join(String.fromCharCode(10))} />
            )}
            <p className="text-[11px] text-gray-400 mt-1">
              {L('เพิ่มหัวข้อใหม่ด้วย', 'Add a heading with')} <code className="bg-gray-100 dark:bg-gray-800 px-1 rounded">{L('## ชื่อหัวข้อ', '## Heading')}</code> ·
              {L('รายการย่อยด้วย', 'bullets with')} <code className="bg-gray-100 dark:bg-gray-800 px-1 rounded">-</code> ·
              {L('วาง URL ตรงไหนก็กดได้ หรือตั้งชื่อลิงก์ด้วย', 'URLs are clickable anywhere, or name a link with')} <code className="bg-gray-100 dark:bg-gray-800 px-1 rounded">{L('[ชื่อ](url)', '[name](url)')}</code> ·
              {L('แทรกไฟล์แนบด้วย', 'insert attachments with')} <code className="bg-gray-100 dark:bg-gray-800 px-1 rounded">{L('[[ชื่อไฟล์.png]]', '[[filename.png]]')}</code>
            </p>
          </div>

          <div className="bg-gray-50 dark:bg-gray-800/50 rounded-lg p-2.5">
            <p className="text-[11px] text-gray-500 mb-1">{L('บรรทัดอ้างอิงที่จะได้', 'Resulting citation')}</p>
            <p className="text-xs text-gray-700 dark:text-gray-200 break-words">{formatCitation(form) || '—'}</p>
          </div>

          {editing && (
            <div className="pt-1 border-t border-gray-100 dark:border-gray-800 space-y-2">
              <AttachmentSection listName={LIST} itemId={editing.id} />
              {/* กดชื่อไฟล์เพื่อแทรกลงในเนื้อหา — พิมพ์ [[ชื่อไฟล์]] เองก็ได้ แต่พิมพ์ผิดง่าย */}
              {(editing.AttachmentFiles ?? []).length > 0 && (
                <div>
                  <p className="text-[11px] text-gray-500 mb-1">{L('แทรกไฟล์ลงในเนื้อหา (กดเพื่อเพิ่มท้ายเนื้อหา)', 'Insert file into content (click to append)')}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {(editing.AttachmentFiles ?? []).map(f => (
                      <button key={f.FileName} type="button"
                        onClick={() => set('Summary', form.Summary + (!form.Summary || form.Summary.endsWith(NL) ? '' : NL) + '[[' + f.FileName + ']]' + NL)}
                        className="text-[11px] px-2 py-1 rounded-lg border border-gray-200 dark:border-gray-700 hover:border-primary-400 text-gray-600 dark:text-gray-300">
                        + {f.FileName}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {/* อ้างถึงไฟล์ที่ยังไม่ได้แนบ — เตือนตั้งแต่ตอนเขียน ไม่ต้องรอไปเจอบนการ์ด */}
              {(() => {
                const attached = (editing.AttachmentFiles ?? []).map(f => f.FileName.toLowerCase())
                const missingFiles = referencedFiles(form.Summary).filter(n => !attached.includes(n.toLowerCase()))
                return missingFiles.length > 0 ? (
                  <p className="text-[11px] text-amber-600">
                    {L('⚠ เนื้อหาอ้างถึงไฟล์ที่ยังไม่ได้แนบ:', '⚠ Content references files not yet attached:')} {missingFiles.join(', ')}
                  </p>
                ) : null
              })()}
            </div>
          )}

          <Button type="submit" disabled={saving} className="w-full justify-center">
            {saving ? L('กำลังบันทึก...', 'Saving...') : editing ? L('บันทึกการแก้ไข', 'Save changes') : L('เพิ่มเข้าคลัง', 'Add to library')}
          </Button>
          {!editing && <p className="text-[11px] text-gray-400 text-center">{L('แนบไฟล์ได้หลังบันทึกแล้ว (กดแก้ไขอีกครั้ง)', 'Files can be attached after saving (open Edit again)')}</p>}
        </form>
      </Modal>
    </div>
  )
}
