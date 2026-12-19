import { useEffect, useMemo, useState } from 'react'
import { uiLocale } from '../utils/dateUtils'
import { Users, Search, ChevronDown, ChevronRight, ZoomIn, ZoomOut, FileDown, AlertTriangle, Camera, X, Pencil, GitBranch, CornerDownRight } from 'lucide-react'
import { Header } from '../components/layout/Header'
import { Card } from '../components/common/Card'
import { Button } from '../components/common/Button'
import { PersonPhoto, PHOTO_PREFIX, isPhotoFile, clearPhotoCache } from '../components/common/PersonPhoto'
import { makeSquareImageFile } from '../utils/imageFile'
import { spGet, spUpdate, spUploadAttachment, spDeleteAttachment, spGetAttachments } from '../services/sharepoint'
import { useAppStore } from '../store/useAppStore'
import { useCanEdit } from '../hooks/useCanEdit'
import { useT } from '../i18n/useT'
import { L } from '../i18n/labels'
import { SELF_APPROVE } from '../components/calendar/CompanyCalendar'
import { RoleMatrixView } from '../components/common/RoleMatrixView'
import { RoleGridView } from '../components/common/RoleGridView'
import { buildRoleMatrix, filterPeople, projectsWithoutManager } from '../utils/projectRoles'
import {
  buildOrgTree, branchOptions, pathToRoot, visibleRoots, subtreeSize,
  departmentOptions, departmentTree,
} from '../utils/orgBranch'
import type { ProjectMember, Project } from '../types/project'
import type { AgentProfile } from '../types/common'

// ── ผังองค์กร ──
// สร้างจาก HD_AgentProfiles โดยใช้ ApproverEmail เป็น "ผู้บังคับบัญชา"
// (ฟิลด์เดียวกับที่ใช้อนุมัติวันลา — ไม่ต้องเพิ่มคอลัมน์ใหม่ และข้อมูลไม่แตกเป็นสองชุด)
const norm = (e?: string) => (e ?? '').trim().toLowerCase()

const ROLE_STYLE: Record<string, string> = {
  Admin:      'bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300',
  Boss:       'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
  Supervisor: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
  Agent:      'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
  EndUser:    'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300',
}

// รายชื่อ + ชื่อไฟล์แนบ (ใช้หารูปพนักงาน)
type AgentRow = AgentProfile & { AttachmentFiles?: { FileName: string }[] }

export default function OrgChart() {
  const { user, addToast } = useAppStore()
  const tr = useT()
  const [agents, setAgents] = useState<AgentRow[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [zoom, setZoom] = useState(1)
  // มุมมองบทบาท — ตอบคำถาม "คนนี้ถืออะไรอยู่" ที่ผังบังคับบัญชาตอบไม่ได้
  const [view, setView] = useState<'chart' | 'roles'>('chart')
  // ในมุมมองบทบาท: การ์ดตอบ "คนนี้ถืออะไร" · ตารางตอบ "โครงการนี้ทีมครบไหม"
  const [roleLayout, setRoleLayout] = useState<'cards' | 'table'>('cards')
  const [projects, setProjects] = useState<Project[]>([])
  const [members, setMembers] = useState<ProjectMember[]>([])
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  // ดูเฉพาะสายบังคับบัญชาของใครคนหนึ่ง — ว่าง = ทั้งใบ
  const [branch, setBranch] = useState('')
  // ดูเฉพาะแผนกเดียว (SupportGroup) — ว่าง = ทุกแผนก
  const [dept, setDept] = useState('')

  // โหลดทีมโครงการเมื่อเข้ามุมมองบทบาท — ไม่ดึงตอนเปิดหน้าเพราะคนส่วนใหญ่มาดูผังปกติ
  useEffect(() => {
    if (view !== 'roles' || projects.length > 0) return
    spGet<Project>('PM_Projects', undefined, '*', 'Title asc', 1000)
      .then(setProjects).catch(() => {})
    spGet<ProjectMember>('PM_ProjectMembers', undefined, '*', undefined, 5000)
      .then(setMembers).catch(() => {})
  }, [view, projects.length])

  // ดึงชื่อไฟล์รูปมาพร้อมรายชื่อในคำขอเดียว ($expand) — ไม่ต้องยิงถามไฟล์แนบทีละคน
  function loadAgents() {
    // ใช้ '*' ไม่ระบุชื่อคอลัมน์ทีละตัว — ทนต่อ schema ที่ยังไม่มีคอลัมน์ Position
    // (ถ้า $select ระบุคอลัมน์ที่ไม่มีอยู่ SharePoint จะตอบ 400 ทำให้ทั้งหน้าโหลดไม่ขึ้น)
    spGet<AgentRow>('HD_AgentProfiles', undefined, '*,AttachmentFiles/FileName', 'Title asc', 500, 'AttachmentFiles')
      .then(setAgents)
      .catch(() => {
        // เผื่อ $expand ใช้ไม่ได้ → โหลดแบบไม่มีรูป ยังเห็นผังปกติ
        spGet<AgentRow>('HD_AgentProfiles', undefined, undefined, 'Title asc', 500)
          .then(setAgents).catch(() => {})
      })
      .finally(() => setLoading(false))
  }
  useEffect(() => { loadAgents() }, [])

  const photoOf = (a?: AgentRow) => a?.AttachmentFiles?.find(f => isPhotoFile(f.FileName))?.FileName

  /** อัปโหลดรูปได้: ของตัวเอง หรือ Admin/Boss / คนที่ถูกติ๊ก "แก้ไข" หน้านี้ (แก้ให้คนอื่นได้) */
  const canEditOthers = useCanEdit('orgchart', ['Admin', 'Boss'])
  const canEditPhoto = (a: AgentRow) =>
    norm(a.EmailText) === norm(user?.email) || canEditOthers

  const [uploadingId, setUploadingId] = useState<number | null>(null)
  async function uploadPhoto(a: AgentRow, file: File) {
    setUploadingId(a.id)
    try {
      const photo = await makeSquareImageFile(file, 128, PHOTO_PREFIX)
      // ต้องใช้ชื่อที่ SharePoint บันทึกจริง (ถูก sanitize + เติมสุ่มกันซ้ำ)
      const storedName = await spUploadAttachment('HD_AgentProfiles', a.id, photo)
      // ลบรูปเก่าทุกไฟล์ ไม่ให้เหลือหลายรูปแล้วเลือกผิดใบ
      try {
        const files = await spGetAttachments('HD_AgentProfiles', a.id)
        for (const f of files) {
          if (f.FileName !== storedName && isPhotoFile(f.FileName)) {
            try { await spDeleteAttachment('HD_AgentProfiles', a.id, f.FileName) } catch { /* ข้าม */ }
          }
        }
      } catch { /* อ่านรายการไฟล์ไม่ได้ — รูปใหม่ยังใช้ได้ */ }
      clearPhotoCache(a.id)
      addToast('success', L(`อัปเดตรูปของ ${a.Title} แล้ว`, `Updated ${a.Title}'s photo`))
      loadAgents()
    } catch { addToast('error', L('อัปโหลดรูปไม่สำเร็จ', 'Photo upload failed')) }
    finally { setUploadingId(null) }
  }

  // ── แก้ตำแหน่งงาน (inline) — สิทธิ์เดียวกับการเปลี่ยนรูป ──
  const [editPosId, setEditPosId] = useState<number | null>(null)
  const [posDraft, setPosDraft] = useState('')
  const [savingPos, setSavingPos] = useState(false)

  function startEditPos(a: AgentRow) {
    setEditPosId(a.id)
    setPosDraft(a.Position ?? '')
  }
  async function savePosition(a: AgentRow) {
    const value = posDraft.trim()
    if (value === (a.Position ?? '')) { setEditPosId(null); return }
    setSavingPos(true)
    try {
      await spUpdate('HD_AgentProfiles', a.id, { Position: value || null })
      addToast('success', L(`อัปเดตตำแหน่งของ ${a.Title} แล้ว`, `Updated ${a.Title}'s position`))
      setEditPosId(null)
      loadAgents()
    } catch {
      // ยังไม่มีคอลัมน์ Position → บอกให้ชัดว่าต้องไปสร้างก่อน (ไม่ใช่ error ลอยๆ)
      addToast('error', L('บันทึกไม่ได้ — ต้องเพิ่มคอลัมน์ Position (Single line of text) ใน HD_AgentProfiles ก่อน', 'Cannot save — add a Position (Single line of text) column to HD_AgentProfiles first'))
    } finally { setSavingPos(false) }
  }

  async function removePhoto(a: AgentRow) {
    const f = photoOf(a)
    if (!f || !window.confirm(L(`ลบรูปของ ${a.Title}?`, `Delete ${a.Title}'s photo?`))) return
    try {
      await spDeleteAttachment('HD_AgentProfiles', a.id, f)
      clearPhotoCache(a.id)
      addToast('success', L('ลบรูปแล้ว', 'Photo deleted'))
      loadAgents()
    } catch { addToast('error', L('ลบรูปไม่สำเร็จ', 'Failed to delete photo')) }
  }

  // ── สร้างโครงต้นไม้จาก ApproverEmail (ตรรกะอยู่ใน utils/orgBranch มีเทสต์) ──
  const tree = useMemo(() => buildOrgTree(agents, SELF_APPROVE), [agents])
  const { parentOf, byEmail, orphans } = tree

  // หัวสายที่เลือกดูได้ — เฉพาะคนที่มีลูกน้อง
  const branches = useMemo(() => branchOptions(tree), [tree])

  // แผนก (SupportGroup) — กรองอีกทางหนึ่ง เพราะหัวหน้าคนเดียวอาจคุมหลายแผนก
  // และคนแผนกเดียวกันอาจกระจายอยู่ใต้หัวหน้าหลายคน ซึ่งเลือกด้วยสายทำไม่ได้
  const depts = useMemo(() => departmentOptions(agents), [agents])
  const deptCut = useMemo(() => departmentTree(tree, dept), [tree, dept])
  const childrenOf = deptCut.childrenOf
  const inDept = deptCut.view.members
  const deptContext = deptCut.view.context

  const roots = useMemo(() => {
    // เลือกทั้งแผนกและสาย: วาดจากหัวสาย แต่ใช้กิ่งที่ตัดตามแผนกแล้ว
    // ถ้าหัวสายไม่เหลืออยู่ในแผนกนี้ ตัวเลือกสายจะไม่มีความหมาย — ใช้ผังของแผนก
    if (dept && branch) {
      const keep = new Set([...inDept, ...deptContext])
      return keep.has(branch) ? [branch] : deptCut.roots
    }
    if (dept) return deptCut.roots
    return visibleRoots(tree, branch)
  }, [tree, branch, dept, deptCut, inDept, deptContext])
  // ทางเดินจากบนสุดลงมา — ไม่ให้หลงว่าสายที่ดูอยู่ตรงไหนขององค์กร
  const trail = useMemo(
    () => (branch && byEmail.has(branch) ? pathToRoot(branch, parentOf) : []),
    [branch, byEmail, parentOf])

  const matches = (email: string) => {
    if (!search.trim()) return false
    const a = byEmail.get(email)
    return [a?.Title, a?.EmailText, a?.SupportGroup, a?.SpecialtyCategory, a?.Position]
      .some(s => (s ?? '').toLowerCase().includes(search.toLowerCase()))
  }

  function toggle(email: string) {
    setCollapsed(prev => {
      const n = new Set(prev)
      n.has(email) ? n.delete(email) : n.add(email)
      return n
    })
  }

  function exportPdf() {
    const root = document.documentElement
    const wasDark = root.classList.contains('dark')
    if (wasDark) root.classList.remove('dark')
    const restore = () => { if (wasDark) root.classList.add('dark'); window.removeEventListener('afterprint', restore) }
    window.addEventListener('afterprint', restore)
    setTimeout(restore, 60_000)
    window.print()
  }

  // ── การ์ดหนึ่งคน ──
  function NodeCard({ email }: { email: string }) {
    const a = byEmail.get(email)
    if (!a) return null
    const kids = childrenOf.get(email) ?? []
    const isMe = norm(user?.email) === email
    const hit = matches(email)
    const isCollapsed = collapsed.has(email)
    // เลือกแผนกไว้ แต่คนนี้อยู่แผนกอื่น — วาดไว้เป็นบริบทว่าแผนกขึ้นกับใคร
    const outsideDept = !!dept && !inDept.has(email)
    return (
      <div className={`group relative w-52 rounded-xl border px-3 py-2.5 bg-white dark:bg-gray-900 transition-colors ${
        outsideDept ? 'border-dashed border-gray-200 dark:border-gray-700 opacity-60'
        : isMe ? 'border-primary-500 ring-2 ring-primary-200 dark:ring-primary-900'
        : hit ? 'border-amber-400 ring-2 ring-amber-200 dark:ring-amber-900/50'
        : 'border-gray-200 dark:border-gray-700'}`}>
        <div className="flex items-start gap-2">
          <span className="relative flex-shrink-0">
            <PersonPhoto itemId={a.id} fileName={photoOf(a)} name={a.Title || email} size={38} />
            {canEditPhoto(a) && (
              <>
                <label title={L('เปลี่ยนรูป', 'Change photo')}
                  className={`no-print absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-600 flex items-center justify-center text-gray-400 hover:text-primary-600 cursor-pointer opacity-0 group-hover:opacity-100 transition-opacity ${uploadingId === a.id ? 'opacity-100 pointer-events-none' : ''}`}>
                  <Camera size={10} />
                  <input type="file" accept="image/*" className="hidden"
                    onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) uploadPhoto(a, f) }} />
                </label>
                {photoOf(a) && uploadingId !== a.id && (
                  <button onClick={() => removePhoto(a)} title={L('ลบรูป', 'Delete photo')}
                    className="no-print absolute -top-1 -right-1 w-4 h-4 rounded-full bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-600 flex items-center justify-center text-gray-300 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-opacity">
                    <X size={8} />
                  </button>
                )}
              </>
            )}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-gray-900 dark:text-gray-100 truncate" title={a.Title}>{a.Title}</p>
            {/* ตำแหน่งงาน — คลิกดินสอเพื่อแก้ (เจ้าตัว หรือ Admin/Boss) */}
            {editPosId === a.id ? (
              <input autoFocus value={posDraft} disabled={savingPos}
                onChange={e => setPosDraft(e.target.value)}
                onBlur={() => savePosition(a)}
                onKeyDown={e => {
                  if (e.key === 'Enter') { e.preventDefault(); savePosition(a) }
                  if (e.key === 'Escape') setEditPosId(null)
                }}
                placeholder={L('เช่น IT Manager', 'e.g. IT Manager')}
                className="no-print w-full mt-0.5 px-1 py-0.5 text-[11px] border border-primary-400 rounded bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-100 outline-none" />
            ) : (
              <p className="flex items-center gap-1 mt-0.5">
                <span className={`text-[11px] truncate ${a.Position ? 'text-gray-600 dark:text-gray-300 font-medium' : 'text-gray-300 dark:text-gray-600 italic'}`}
                  title={a.Position || ''}>
                  {a.Position || L('ยังไม่ระบุตำแหน่ง', 'No position set')}
                </span>
                {canEditPhoto(a) && (
                  <button onClick={() => startEditPos(a)} title={L('แก้ตำแหน่งงาน', 'Edit position')}
                    className="no-print flex-shrink-0 text-gray-300 hover:text-primary-600 opacity-0 group-hover:opacity-100 transition-opacity">
                    <Pencil size={9} />
                  </button>
                )}
              </p>
            )}
            <p className="text-[10px] text-gray-400 truncate" title={a.EmailText}>{a.EmailText}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1 mt-2">
          <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${ROLE_STYLE[a.Role] ?? ROLE_STYLE.EndUser}`}>{a.Role}</span>
          {a.SupportGroup && (
            <span className={`text-[9px] px-1.5 py-0.5 rounded-full ${
              dept && a.SupportGroup.trim() === dept
                ? 'bg-primary-100 text-primary-700 dark:bg-primary-900/40 dark:text-primary-300 font-semibold'
                : 'bg-gray-100 dark:bg-gray-800 text-gray-500'}`}>
              {a.SupportGroup}
            </span>
          )}
          {outsideDept && (
            <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-gray-50 dark:bg-gray-800/60 text-gray-400 border border-dashed border-gray-200 dark:border-gray-700"
              title={L('ไม่ได้อยู่ในแผนกที่เลือก — แสดงไว้ให้เห็นว่าแผนกนี้ขึ้นกับใคร', 'Not in the selected department — shown to indicate who this department reports to')}>
              {L('คนละแผนก', 'Other dept.')}
            </span>
          )}
          {a.IsAvailable === false && <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-400">{L('ไม่ว่าง', 'Unavailable')}</span>}
          {orphans.has(email) && (
            <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-300 inline-flex items-center gap-0.5"
              title={L('สายบังคับบัญชาวนกลับมาที่ตัวเอง — ตรวจ ApproverEmail ใน HD_AgentProfiles', 'Reporting line loops back to itself — check ApproverEmail in HD_AgentProfiles')}>
              <AlertTriangle size={8} /> {L('สายวน', 'Loop')}
            </span>
          )}
        </div>
        {/* เจาะดูเฉพาะสายนี้ — เร็วกว่าไปหาชื่อในรายการเลือก */}
        {kids.length > 0 && branch !== email && (
          <button onClick={() => { setBranch(email); setCollapsed(new Set()) }} title={L('ดูเฉพาะสายนี้', 'View this branch only')}
            className="no-print absolute top-1.5 right-1.5 text-gray-300 hover:text-primary-600 opacity-0 group-hover:opacity-100 transition-opacity">
            <GitBranch size={11} />
          </button>
        )}
        {kids.length > 0 && (
          <button onClick={() => toggle(email)}
            className="no-print absolute -bottom-2.5 left-1/2 -translate-x-1/2 z-10 flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded-full border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-500 hover:text-primary-600 hover:border-primary-300">
            {isCollapsed ? <ChevronRight size={9} /> : <ChevronDown size={9} />}{kids.length}
          </button>
        )}
      </div>
    )
  }

  // ── ต้นไม้ (recursive) — มี visited กันข้อมูลวนทำให้ render ไม่จบ ──
  function Node({ email, visited }: { email: string; visited: Set<string> }) {
    if (visited.has(email)) return null
    const kids = childrenOf.get(email) ?? []
    const showKids = kids.length > 0 && !collapsed.has(email)
    const nextVisited = new Set(visited).add(email)
    return (
      <div className="flex flex-col items-center">
        <NodeCard email={email} />
        {showKids && (
          <>
            {/* เส้นตั้งจากหัวหน้าลงมาถึงเส้นนอน */}
            <span className="w-px h-6 bg-gray-300 dark:bg-gray-700" />
            <div className="flex items-start">
              {kids.map((k, i) => (
                <div key={k} className="relative px-3 pt-6">
                  {/* เส้นตั้งขึ้นไปหาเส้นนอน */}
                  <span className="absolute left-1/2 top-0 w-px h-6 bg-gray-300 dark:bg-gray-700" />
                  {/* เส้นนอน: ครึ่งซ้าย (ไม่วาดที่ลูกคนแรก) + ครึ่งขวา (ไม่วาดที่ลูกคนสุดท้าย) */}
                  {i > 0 && <span className="absolute top-0 left-0 w-1/2 h-px bg-gray-300 dark:bg-gray-700" />}
                  {i < kids.length - 1 && <span className="absolute top-0 left-1/2 w-1/2 h-px bg-gray-300 dark:bg-gray-700" />}
                  <Node email={k} visited={nextVisited} />
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    )
  }

  const matchCount = search.trim() ? [...byEmail.keys()].filter(matches).length : 0

  // ค้นเจอคน แต่คนนั้นอยู่นอกสายที่กำลังดู — ต้องบอก ไม่งั้นดูเหมือนค้นไม่เจอ
  const hitsOutsideBranch = useMemo(() => {
    if (!search.trim() || !branch || !byEmail.has(branch)) return 0
    const inBranch = new Set<string>([branch])
    const queue = [...(childrenOf.get(branch) ?? [])]
    while (queue.length) {
      const cur = queue.shift()!
      if (inBranch.has(cur)) continue
      inBranch.add(cur)
      for (const k of childrenOf.get(cur) ?? []) queue.push(k)
    }
    return [...byEmail.keys()].filter(e => matches(e) && !inBranch.has(e)).length
    // matches อ่านจาก search/byEmail ซึ่งอยู่ใน deps อยู่แล้ว
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, branch, byEmail, childrenOf])

  // เตรียมข้อมูลมุมมองบทบาท — ค้นหาใช้ช่องเดียวกับผังปกติ
  const people = useMemo(() => buildRoleMatrix(projects, members), [projects, members])
  const shownPeople = useMemo(() => filterPeople(people, search), [people, search])
  const managerGaps = useMemo(() => projectsWithoutManager(projects, members), [projects, members])

  /** หา id + ไฟล์รูปจากอีเมล เพื่อให้รูปในมุมมองบทบาทเป็นรูปเดียวกับผัง */
  const photoByEmail = (email: string) => {
    const a = agents.find(x => norm(x.EmailText) === norm(email))
    return a ? { itemId: a.id, fileName: photoOf(a) } : null
  }

  return (
    <div>
      <Header title={L('ผังองค์กร', 'Org Chart')} />
      <div className="p-4 md:p-6 space-y-4">

        {/* หัวเอกสาร — เฉพาะตอนพิมพ์ */}
        <div className="print-only mb-4 pb-3" style={{ borderBottom: '2px solid #111' }}>
          <h1 style={{ fontSize: 20, fontWeight: 700, margin: 0 }}>{L('ผังองค์กร — iT Services', 'Org Chart — iT Services')}</h1>
          <p style={{ fontSize: 11, color: '#555', marginTop: 4 }}>
            {L('พิมพ์เมื่อ', 'Printed')} {new Date().toLocaleString(uiLocale())} · {L(`ทั้งหมด ${agents.length} คน`, `${agents.length} people total`)}
          </p>
        </div>

        {/* สลับมุมมอง — ผังบังคับบัญชา กับ บทบาทในโครงการ */}
        <div className="flex gap-1 bg-gray-100 dark:bg-gray-800 rounded-xl p-1 w-fit no-print">
          {([
            { v: 'chart', label: L('สายบังคับบัญชา', 'Reporting lines') },
            { v: 'roles', label: L('🎭 บทบาทในโครงการ', '🎭 Project roles') },
          ] as const).map(o => (
            <button key={o.v} onClick={() => setView(o.v)}
              className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                view === o.v ? 'bg-white dark:bg-gray-900 shadow text-gray-900 dark:text-gray-100' : 'text-gray-500'}`}>
              {o.label}
            </button>
          ))}
        </div>

        {/* การ์ด กับ ตาราง — สองคำถามที่ต่างกัน ไม่ใช่แค่หน้าตา */}
        {view === 'roles' && (
          <div className="flex gap-1 bg-gray-100 dark:bg-gray-800 rounded-xl p-1 w-fit no-print">
            {([
              { v: 'cards', label: L('รายคน', 'By person'), hint: L('คนนี้ถือโครงการอะไรอยู่', 'Which projects this person holds') },
              { v: 'table', label: L('ตารางโครงการ × บทบาท', 'Project × role table'), hint: L('โครงการนี้ทีมครบไหม', 'Is this project team complete?') },
            ] as const).map(o => (
              <button key={o.v} onClick={() => setRoleLayout(o.v)} title={o.hint}
                className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors ${
                  roleLayout === o.v ? 'bg-white dark:bg-gray-900 shadow text-gray-900 dark:text-gray-100' : 'text-gray-500'}`}>
                {o.label}
              </button>
            ))}
          </div>
        )}

        {/* Toolbar */}
        <div className="flex flex-wrap items-center gap-2 no-print">
          <div className="relative flex-1 min-w-48">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
            <input value={search} onChange={e => setSearch(e.target.value)}
              placeholder={L('ค้นหาชื่อ / อีเมล / ทีม', 'Search name / email / team')}
              className="pl-8 pr-3 py-1.5 text-sm border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 w-full" />
          </div>
          {search.trim() && (
            <span className="text-xs text-gray-400">
              {L(`พบ ${view === 'roles' ? shownPeople.length : matchCount} คน`, `${view === 'roles' ? shownPeople.length : matchCount} found`)}
            </span>
          )}
          {view === 'chart' && hitsOutsideBranch > 0 && (
            <button onClick={() => setBranch('')} className="text-xs text-amber-600 underline">
              {L(`อีก ${hitsOutsideBranch} คนอยู่นอกสายนี้ — ดูทั้งองค์กร`, `${hitsOutsideBranch} more outside this branch — view whole org`)}
            </button>
          )}
          {/* ย่อ/ขยาย/กาง มีความหมายกับผังเท่านั้น — มุมมองบทบาทเป็นการ์ด ไม่ใช่ผัง */}
          {view === 'chart' && (
          <>
          {/* เลือกดูเฉพาะแผนกเดียว */}
          {depts.length > 0 && (
            <select value={dept} onChange={e => { setDept(e.target.value); setCollapsed(new Set()) }}
              className="px-2 py-1.5 text-sm border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 max-w-44">
              <option value="">{L('ทุกแผนก', 'All departments')}</option>
              {depts.map(d => (
                <option key={d.group} value={d.group}>{d.group} ({d.count})</option>
              ))}
            </select>
          )}
          {/* เลือกดูเฉพาะสาย — ย่อหน้าในรายการบอกว่าใครอยู่ใต้ใคร */}
          <select value={branch} onChange={e => { setBranch(e.target.value); setCollapsed(new Set()) }}
            className="px-2 py-1.5 text-sm border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 max-w-56">
            <option value="">{L('ทุกสายบังคับบัญชา', 'All reporting lines')}</option>
            {branches.map(o => (
              <option key={o.email} value={o.email}>
                {'\u00A0'.repeat(o.depth * 3)}{o.name} ({o.size})
              </option>
            ))}
          </select>
          <span className="text-[10px] text-gray-400 w-10 text-center tabular-nums">{Math.round(zoom * 100)}%</span>
          <button onClick={() => setZoom(z => Math.max(0.5, Math.round((z - 0.1) * 10) / 10))} title={L('ย่อ', 'Zoom out')}
            className="p-1.5 rounded-lg border border-gray-200 dark:border-gray-700 text-gray-500 hover:text-primary-600"><ZoomOut size={13} /></button>
          <button onClick={() => setZoom(z => Math.min(1.5, Math.round((z + 0.1) * 10) / 10))} title={L('ขยาย', 'Zoom in')}
            className="p-1.5 rounded-lg border border-gray-200 dark:border-gray-700 text-gray-500 hover:text-primary-600"><ZoomIn size={13} /></button>
          <button onClick={() => setCollapsed(new Set())}
            className="text-xs text-primary-600 underline">{L('กางทั้งหมด', 'Expand all')}</button>
          </>
          )}
          <Button size="sm" variant="secondary" onClick={exportPdf} disabled={loading}>
            <FileDown size={14} /> Export PDF
          </Button>
        </div>

        {loading ? (
          <p className="text-sm text-gray-400 py-12 text-center">{tr('comp.loading')}</p>
        ) : agents.length === 0 ? (
          <Card className="text-center py-14">
            <Users size={32} className="mx-auto text-gray-300 dark:text-gray-600 mb-3" />
            <p className="text-sm text-gray-500">{L('ยังไม่มีข้อมูลพนักงานใน HD_AgentProfiles', 'No staff data in HD_AgentProfiles yet')}</p>
          </Card>
        ) : view === 'roles' ? (
          roleLayout === 'table' ? (
            <RoleGridView people={shownPeople} gaps={managerGaps} totalPeople={agents.length} />
          ) : (
            <RoleMatrixView people={shownPeople} gaps={managerGaps}
              photoOf={photoByEmail} totalPeople={agents.length} />
          )
        ) : (
          <>
            {trail.length > 0 && (
              <div className="flex items-center flex-wrap gap-1 text-xs text-gray-500">
                <CornerDownRight size={13} className="text-gray-300" />
                {trail.map((e, i) => (
                  <span key={e} className="flex items-center gap-1">
                    {i > 0 && <span className="text-gray-300">/</span>}
                    {/* กดชื่อกลางทางเพื่อถอยขึ้นไปดูสายที่กว้างกว่า */}
                    <button onClick={() => setBranch(i === 0 && trail.length === 1 ? '' : e)}
                      disabled={i === trail.length - 1}
                      className={i === trail.length - 1
                        ? 'font-semibold text-gray-700 dark:text-gray-200'
                        : 'no-print text-primary-600 hover:underline'}>
                      {byEmail.get(e)?.Title || e}
                    </button>
                  </span>
                ))}
                <button onClick={() => setBranch('')}
                  className="no-print ml-2 text-primary-600 underline">{L('ดูทั้งองค์กร', 'View whole org')}</button>
                <span className="text-gray-400">
                  · {L(`สายนี้ ${subtreeSize(branch, childrenOf) + 1} คน`, `${subtreeSize(branch, childrenOf) + 1} in this branch`)}
                </span>
              </div>
            )}
            <div className="overflow-x-auto pb-6">
              <div className="inline-flex items-start gap-10 min-w-full justify-center px-4 py-2"
                style={{ transform: `scale(${zoom})`, transformOrigin: 'top center' }}>
                {roots.map(r => <Node key={r} email={r} visited={new Set()} />)}
              </div>
            </div>
            <p className="text-xs text-gray-400">
              {dept
                ? L(`แผนก ${dept} ${inDept.size} คน · หัวหน้าเหนือขึ้นไป ${deptContext.size} คน (เส้นประ) · ทั้งองค์กร ${agents.length} คน`, `Department ${dept}: ${inDept.size} people · ${deptContext.size} managers above (dashed) · ${agents.length} in whole org`)
                : trail.length > 0
                  ? L(`กำลังดูเฉพาะสายของ ${byEmail.get(branch)?.Title ?? ''} · ทั้งองค์กร ${agents.length} คน`, `Viewing ${byEmail.get(branch)?.Title ?? ''}'s branch only · ${agents.length} in whole org`)
                  : L(`ทั้งหมด ${agents.length} คน`, `${agents.length} people total`)}
              {' · '}{L('สายบังคับบัญชาอ่านจากช่อง “ผู้อนุมัติ” (ApproverEmail) ใน HD_AgentProfiles', 'Reporting lines come from the “Approver” field (ApproverEmail) in HD_AgentProfiles')}
            </p>
          </>
        )}
      </div>
    </div>
  )
}
