import { useEffect, useState } from 'react'
import { L, label } from '../i18n/labels'
import { Link, useNavigate } from 'react-router-dom'
import { Search, FolderOpen, Plus, Trash2 } from 'lucide-react'
import { Header } from '../components/layout/Header'
import { useT } from '../i18n/useT'
import { Button } from '../components/common/Button'
import { SkeletonCard } from '../components/common/Skeleton'
import { Modal } from '../components/common/Modal'
import { OptionSelect } from '../components/common/OptionSelect'
import { spGet, spCreate } from '../services/sharepoint'
import { OWNER_DEFAULT_ROLE } from '../utils/projectRoles'
import { countProjectChildren, deleteProjectCascade } from '../services/projectService'
import { useAppStore } from '../store/useAppStore'
import { useCanEdit } from '../hooks/useCanEdit'
import type { Project, ProjectStatus } from '../types/project'
import ProjectHud from './ProjectHud'
import { formatDate } from '../utils/dateUtils'
import { ProjectIcon } from '../components/common/ProjectIcon'
import { DataTable } from '../components/common/DataTable'
import { ViewToggle, useViewMode } from '../components/common/ViewToggle'
import { Badge } from '../components/common/Badge'
import { getStatusColor } from '../utils/colorUtils'

const PROJECT_GROUPS = ['Internal', 'External', 'R&D', 'Maintenance', 'อื่นๆ']
const PROJECT_STATUSES: ProjectStatus[] = ['Planning', 'Active', 'On Hold', 'Completed', 'Cancelled']
const ACTIVE_STATUSES: ProjectStatus[] = ['Planning', 'Active', 'On Hold']

const EMPTY_FORM = {
  title: '', company: '', projectGroup: 'Internal',
  status: 'Planning', startDate: '', endDate: '', daysCount: '',
  progress: '0', comment: '', description: '',
}

// Status column config
const STATUS_COLUMNS: { status: ProjectStatus; color: string; dot: string }[] = [
  { status: 'Planning',  color: 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300',    dot: 'bg-gray-400' },
  { status: 'Active',    color: 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400', dot: 'bg-green-500' },
  { status: 'On Hold',   color: 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400', dot: 'bg-yellow-500' },
  { status: 'Completed', color: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400',  dot: 'bg-blue-500' },
  { status: 'Cancelled', color: 'bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-400',      dot: 'bg-red-400' },
]

export default function Projects() {
  const { user, addToast, allowedPages } = useAppStore()
  // ปุ่มมุมมอง HUD — เห็นเฉพาะคนที่ Admin ให้สิทธิ์ "ปุ่มมุมมอง HUD" (key project-hud)
  const canHud = allowedPages?.has('project-hud') ?? false
  const tr = useT()
  const navigate = useNavigate()
  const [view, setView] = useViewMode('projects')
  const [projects, setProjects] = useState<Project[]>([])
  const [loading, setLoading] = useState(true)
  // จำคำค้น / ตัวกรองไว้ระหว่างสลับหน้า (ในแท็บเดียวกัน) — กลับมาจากเมนูข้างไม่ต้องค้นใหม่
  const saved = (() => { try { return JSON.parse(sessionStorage.getItem('projectsFilter') || '{}') as { search?: string; group?: string; done?: boolean } } catch { return {} } })()
  const [search, setSearch] = useState(saved.search ?? '')
  const [groupFilter, setGroupFilter] = useState(saved.group ?? '')
  const [showCompleted, setShowCompleted] = useState(saved.done ?? false)
  useEffect(() => { sessionStorage.setItem('projectsFilter', JSON.stringify({ search, group: groupFilter, done: showCompleted })) }, [search, groupFilter, showCompleted])
  const [showCreate, setShowCreate] = useState(false)
  const [form, setForm] = useState({ ...EMPTY_FORM })
  const [creating, setCreating] = useState(false)
  // สรุปบอร์ด (จาก ClientBoard ผ่าน PM_BoardSummary) — key = ProjectRef
  const [boards, setBoards] = useState<Record<number, { progress: number; openCards: number; boardUrl?: string }>>({})

  // โครงการที่ฉันถูก Invite (PM_ProjectMembers) — ใช้กรองรายการให้เห็นเฉพาะที่เกี่ยวข้อง
  const [myProjectIds, setMyProjectIds] = useState<Set<number>>(new Set())
  const [membersLoaded, setMembersLoaded] = useState(false)

  function fetchProjects() {
    setLoading(true)
    // ดึง Author (SP Created By) มาด้วย เพื่อแสดงชื่อผู้สร้างและตัดสินสิทธิ์ลบ
    spGet<Project>('PM_Projects', undefined, '*,Author/Title,Author/EMail', 'Modified desc', 500, 'Author')
      .then(setProjects)
      .catch(() => spGet<Project>('PM_Projects', undefined, undefined, 'Modified desc').then(setProjects).catch(() => {}))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    if (!user?.email) return
    spGet<{ ProjectID: number }>('PM_ProjectMembers', `AgentEmail eq '${user.email}'`, 'Id,ProjectID', undefined, 500)
      .then(rows => setMyProjectIds(new Set(rows.map(r => r.ProjectID).filter(Boolean))))
      .catch(() => setMyProjectIds(new Set()))
      .finally(() => setMembersLoaded(true))
  }, [user?.email])

  useEffect(() => {
    fetchProjects()
    spGet<{ ProjectRef?: number; Progress?: number; OpenCards?: number; BoardUrl?: string }>(
      'PM_BoardSummary', undefined, 'Id,ProjectRef,Progress,OpenCards,BoardUrl', undefined, 500)
      .then(rows => {
        const m: Record<number, { progress: number; openCards: number; boardUrl?: string }> = {}
        for (const r of rows) if (r.ProjectRef != null) m[r.ProjectRef] = { progress: r.Progress ?? 0, openCards: r.OpenCards ?? 0, boardUrl: r.BoardUrl }
        setBoards(m)
      }).catch(() => {})
  }, [])

  const set = (key: keyof typeof EMPTY_FORM, val: string) =>
    setForm(f => ({ ...f, [key]: val }))

  const computedEndDate = () => {
    if (form.daysCount && Number(form.daysCount) > 0 && form.startDate) {
      const d = new Date(form.startDate)
      d.setDate(d.getDate() + Number(form.daysCount))
      return d.toISOString().slice(0, 10)
    }
    return form.endDate || undefined
  }

  async function createProject(e: React.FormEvent) {
    e.preventDefault()
    if (!user) return
    setCreating(true)
    try {
      const created = await spCreate('PM_Projects', {
        Title: form.title,
        Company: form.company,
        ProjectGroup: form.projectGroup,
        Progress: Number(form.progress),
        StartDate: form.startDate || undefined,
        EndDate: computedEndDate() ?? null,
        Status: form.status,
        CreatedByEmail: user.email,
        Comment: form.comment || undefined,
      })
      addToast('success', L('สร้างโครงการเรียบร้อย', 'Project created'))

      // คนสร้างเข้าทีมเลย ไม่ต้องเชิญตัวเอง
      // เดิมเข้าดูได้อยู่แล้ว (เช็คจาก CreatedByEmail) แต่ไม่ได้เป็นแถวในทีม
      // จึงหายไปจากรายชื่อทีม แท็บบทบาท และมุมมองบทบาท ทั้งที่เป็นคนรับผิดชอบ
      try {
        await spCreate('PM_ProjectMembers', {
          Title: user.displayName,
          ProjectID: created.id,
          AgentEmail: user.email,
          AddedBy: user.displayName,
          Role: OWNER_DEFAULT_ROLE,
        })
      } catch {
        // โครงการสร้างสำเร็จแล้ว อย่าทำให้ดูเหมือนล้มเหลวทั้งหมด — บอกเฉพาะส่วนที่ขาด
        addToast('error', L('สร้างโครงการแล้ว แต่เพิ่มตัวเองเข้าทีมไม่สำเร็จ — เชิญตัวเองในหน้าโครงการได้', 'Project created, but adding yourself to the team failed — invite yourself from the project page'))
      }
      setShowCreate(false)
      setForm({ ...EMPTY_FORM })
      fetchProjects()
    } catch {
      addToast('error', L('เกิดข้อผิดพลาด', 'Something went wrong'))
    } finally {
      setCreating(false)
    }
  }

  // Boss/Admin เห็นทุกโครงการ ; role อื่นเห็นเฉพาะที่ตัวเองสร้าง หรือถูก Invite เข้าทีม
  const seesAll = ['Boss', 'Admin'].includes(user?.role ?? '')
  const myEmail = (user?.email ?? '').toLowerCase()
  // ผู้สร้าง = CreatedByEmail หรือ SP Author (โครงการเก่าบางรายการอาจไม่มี CreatedByEmail)
  const isCreator = (p: Project) =>
    (p.CreatedByEmail ?? '').toLowerCase() === myEmail ||
    (p.Author?.EMail ?? '').toLowerCase() === myEmail
  const creatorName = (p: Project) => p.Author?.Title || p.CreatedByEmail || '—'

  const visibleProjects = seesAll
    ? projects
    : projects.filter(p => isCreator(p) || myProjectIds.has(p.id))

  // ลบโครงการ — ผู้สร้าง หรือ Boss/Admin เท่านั้น (ลบข้อมูลลูกทั้งหมดด้วย)
  const [deletingId, setDeletingId] = useState<number | null>(null)
  async function handleDelete(e: React.MouseEvent, p: Project) {
    e.preventDefault(); e.stopPropagation()   // อยู่ใน <Link> — กันเด้งเข้าโครงการ
    setDeletingId(p.id)
    try {
      const children = await countProjectChildren(p.id)
      const detail = children.length
        ? L('\n\nข้อมูลที่จะถูกลบไปด้วย:\n', '\n\nData that will also be deleted:\n') + children.map(c => L(`• ${c.list}: ${c.count} รายการ`, `• ${c.list}: ${c.count} items`)).join('\n')
        : ''
      if (!window.confirm(L(`ลบโครงการ "${p.Title}" ?${detail}\n\n⚠ การลบนี้กู้คืนไม่ได้`, `Delete project "${p.Title}"?${detail}\n\n⚠ This cannot be undone`))) { setDeletingId(null); return }
      const n = await deleteProjectCascade(p.id)
      setProjects(prev => prev.filter(x => x.id !== p.id))
      addToast('success', L(`ลบโครงการแล้ว${n ? ` (พร้อมข้อมูลย่อย ${n} รายการ)` : ''}`, `Project deleted${n ? ` (with ${n} related items)` : ''}`))
    } catch { addToast('error', L('ลบไม่สำเร็จ — อาจไม่มีสิทธิ์ลบใน SharePoint', 'Delete failed — you may lack delete permission in SharePoint')) }
    finally { setDeletingId(null) }
  }

  const baseFiltered = visibleProjects.filter(p =>
    (!search || p.Title.toLowerCase().includes(search.toLowerCase()) || p.Company?.toLowerCase().includes(search.toLowerCase())) &&
    (!groupFilter || p.ProjectGroup === groupFilter)
  )

  const columns = STATUS_COLUMNS
    .filter(col => showCompleted || ACTIVE_STATUSES.includes(col.status))
    .map(col => ({
      ...col,
      items: baseFiltered.filter(p => p.Status === col.status),
    }))

  const inputClass = 'w-full px-3 py-2 text-sm border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 focus:outline-none focus:ring-2 focus:ring-primary-500'
  const labelClass = 'block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1'
  const canCreate = useCanEdit('projects', ['Admin', 'Boss', 'Supervisor'])

  const totalActive = baseFiltered.filter(p => ACTIVE_STATUSES.includes(p.Status)).length
  const totalDone = baseFiltered.filter(p => !ACTIVE_STATUSES.includes(p.Status)).length

  // มุมมอง HUD — ฝังหน้า Project HUD ทั้งหน้า ปุ่มสลับมุมมองย้ายไปอยู่ในแถบ HUD
  if (view === 'hud' && canHud) return <ProjectHud toolbar={<ViewToggle mode={view} onChange={setView} withHud dark />} />

  return (
    <div>
      <Header title={tr('projects.header')} />
      <div className="p-4 md:p-6 space-y-4">

        {/* Filters row */}
        <div className="flex flex-wrap gap-2 items-center">
          <div className="relative flex-1 min-w-48">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
            <input placeholder={tr('projects.search')} value={search} onChange={e => setSearch(e.target.value)}
              className="pl-8 pr-3 py-1.5 text-sm border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 w-full" />
          </div>
          <select value={groupFilter} onChange={e => setGroupFilter(e.target.value)}
            className="px-3 py-1.5 text-sm border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900">
            <option value="">{tr('projects.allGroups')}</option>
            {PROJECT_GROUPS.map(g => <option key={g}>{g}</option>)}
          </select>
          <button
            onClick={() => setShowCompleted(s => !s)}
            className="text-xs text-primary-600 underline whitespace-nowrap"
          >
            {showCompleted ? L('ซ่อน Completed/Cancelled', 'Hide Completed/Cancelled') : L(`ดูทั้งหมด (+${totalDone} รายการ)`, `Show all (+${totalDone} items)`)}
          </button>
          <ViewToggle mode={view === 'hud' ? 'card' : view} onChange={setView} withHud={canHud} />
          {canCreate && (
            <Button onClick={() => setShowCreate(true)} size="sm">
              <Plus size={14} /> {L('สร้างโครงการ', 'New Project')}
            </Button>
          )}
        </div>

        {/* Kanban columns — รอรายชื่อสมาชิกด้วย กันรายการกะพริบตอนกรอง */}
        {(loading || (!seesAll && !membersLoaded)) ? (
          <div className="flex gap-4 overflow-x-auto pb-4">
            {ACTIVE_STATUSES.map(s => (
              <div key={s} className="flex-shrink-0 w-72 space-y-3">
                <div className="h-6 bg-gray-200 dark:bg-gray-700 rounded w-24 animate-pulse" />
                {Array.from({ length: 2 }).map((_, i) => <SkeletonCard key={i} />)}
              </div>
            ))}
          </div>
        ) : view === 'table' ? (
          <DataTable
            rows={baseFiltered.filter(p => showCompleted || ACTIVE_STATUSES.includes(p.Status))}
            rowKey={p => p.id}
            onRowClick={p => navigate(`/projects/${p.id}`)}
            emptyText={tr('projects.none')}
            columns={[
              { key: 'icon', label: '', render: p => <ProjectIcon project={p} size={26} /> },
              { key: 'title', label: tr('pd.projectName'), sortValue: p => p.Title,
                render: p => <span className="font-medium text-gray-900 dark:text-gray-100">{p.Title}</span> },
              { key: 'company', label: tr('pd.company'), sortValue: p => p.Company ?? '',
                render: p => <span className="text-gray-500">{p.Company || '—'}</span> },
              { key: 'group', label: tr('pd.group'), sortValue: p => p.ProjectGroup ?? '',
                render: p => p.ProjectGroup
                  ? <span className="text-xs bg-gray-100 dark:bg-gray-800 text-gray-500 px-1.5 py-0.5 rounded">{p.ProjectGroup}</span>
                  : <span className="text-gray-300">—</span> },
              { key: 'status', label: tr('common.status'), sortValue: p => p.Status,
                render: p => <Badge className={getStatusColor(p.Status)}>{label(p.Status)}</Badge> },
              { key: 'progress', label: tr('projects.progress'), sortValue: p => p.Progress ?? 0, align: 'right',
                render: p => (
                  <span className="inline-flex items-center gap-2">
                    <span className="w-16 h-1.5 bg-gray-100 dark:bg-gray-800 rounded-full overflow-hidden">
                      <span className="block bg-primary-600 h-full rounded-full" style={{ width: `${p.Progress ?? 0}%` }} />
                    </span>
                    <span className="text-xs text-gray-500 tabular-nums w-9 text-right">{p.Progress ?? 0}%</span>
                  </span>
                ) },
              { key: 'start', label: tr('pd.start'), sortValue: p => p.StartDate ?? '',
                render: p => <span className="text-xs text-gray-500">{formatDate(p.StartDate)}</span> },
              { key: 'end', label: tr('pd.end'), sortValue: p => p.EndDate ?? '',
                render: p => <span className="text-xs text-gray-500">{formatDate(p.EndDate)}</span> },
              { key: 'creator', label: L('ผู้สร้าง', 'Created by'), sortValue: p => creatorName(p),
                render: p => <span className="text-xs text-gray-500">{creatorName(p)}</span> },
              { key: 'del', label: '', align: 'right',
                render: p => (isCreator(p) || seesAll)
                  ? <button onClick={e => handleDelete(e, p)} disabled={deletingId === p.id} title={L('ลบโครงการ', 'Delete project')}
                      className="p-1 rounded text-gray-300 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 disabled:opacity-40"><Trash2 size={13} /></button>
                  : null },
            ]}
          />
        ) : (
          <div className="flex gap-4 overflow-x-auto pb-4 -mx-1 px-1">
            {columns.map(col => (
              <div key={col.status} className="flex-shrink-0 w-72">
                {/* Column header */}
                <div className="flex items-center gap-2 mb-3 px-1">
                  <span className={`w-2 h-2 rounded-full flex-shrink-0 ${col.dot}`} />
                  <span className="text-sm font-semibold text-gray-700 dark:text-gray-300">{label(col.status)}</span>
                  <span className={`text-xs px-1.5 py-0.5 rounded-full font-medium ${col.color}`}>{col.items.length}</span>
                </div>

                {/* Project cards */}
                <div className="space-y-3 min-h-[120px]">
                  {col.items.length === 0
                    ? (
                      <div className="border-2 border-dashed border-gray-200 dark:border-gray-700 rounded-xl p-6 text-center">
                        <FolderOpen size={20} className="mx-auto mb-1 text-gray-300 dark:text-gray-600" />
                        <p className="text-xs text-gray-400">{tr('projects.none')}</p>
                      </div>
                    )
                    : col.items.map(p => (
                        <Link key={p.id} to={`/projects/${p.id}`}
                          className="block bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl p-4 hover:border-primary-300 dark:hover:border-primary-700 transition-all hover:shadow-md group">
                          <div className="flex items-start gap-2 mb-1.5">
                            <ProjectIcon project={p} size={32} />
                            <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100 line-clamp-2 flex-1 group-hover:text-primary-600 transition-colors">
                              {p.Title}
                            </h3>
                            {(isCreator(p) || seesAll) && (
                              <button onClick={e => handleDelete(e, p)} disabled={deletingId === p.id}
                                title={L('ลบโครงการ', 'Delete project')}
                                className="flex-shrink-0 p-1 rounded text-gray-300 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 opacity-0 group-hover:opacity-100 transition-opacity disabled:opacity-40">
                                <Trash2 size={13} />
                              </button>
                            )}
                          </div>
                          {p.Company && <p className="text-xs text-gray-400 mb-1 truncate">{p.Company}</p>}
                          {p.ProjectGroup && (
                            <span className="inline-block text-xs bg-gray-100 dark:bg-gray-800 text-gray-500 px-1.5 py-0.5 rounded mb-2">
                              {p.ProjectGroup}
                            </span>
                          )}
                          {/* Progress bar */}
                          <div className="mb-2">
                            <div className="flex justify-between text-xs text-gray-400 mb-1">
                              <span>{tr('projects.progress')}</span>
                              <span className="font-medium">{p.Progress ?? 0}%</span>
                            </div>
                            <div className="w-full bg-gray-100 dark:bg-gray-800 rounded-full h-1.5">
                              <div className="bg-primary-600 h-1.5 rounded-full transition-all" style={{ width: `${p.Progress ?? 0}%` }} />
                            </div>
                          </div>
                          {boards[p.id] && (
                            <div className="flex items-center gap-1 mb-2 text-xs">
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-300">
                                🗂 {tr('board.label')} {boards[p.id].progress}%
                                {boards[p.id].openCards > 0 && <span>· {tr('board.open')} {boards[p.id].openCards}</span>}
                              </span>
                            </div>
                          )}
                          <div className="flex justify-between text-xs text-gray-400">
                            <span>{formatDate(p.StartDate)}</span>
                            <span>{formatDate(p.EndDate)}</span>
                          </div>
                          {/* ผู้สร้างโครงการ */}
                          <div className="flex items-center gap-1.5 mt-2 pt-2 border-t border-gray-100 dark:border-gray-800">
                            <span className="w-5 h-5 rounded-full bg-primary-100 dark:bg-primary-900/40 text-primary-700 dark:text-primary-300 flex items-center justify-center text-[9px] font-bold flex-shrink-0">
                              {creatorName(p).charAt(0).toUpperCase()}
                            </span>
                            <span className="text-[11px] text-gray-400 truncate">{creatorName(p)}</span>
                          </div>
                        </Link>
                      ))
                  }
                </div>
              </div>
            ))}
          </div>
        )}

        <p className="text-xs text-gray-400">{L(`${totalActive} โครงการที่ดำเนินการ`, `${totalActive} active projects`)}{showCompleted ? L(` · ${totalDone} เสร็จ/ยกเลิก`, ` · ${totalDone} completed/cancelled`) : ''}</p>
      </div>

      {/* Create Modal */}
      <Modal open={showCreate} onClose={() => setShowCreate(false)} title={tr('projects.create')} size="md">
        <form onSubmit={createProject} className="space-y-4 max-h-[70vh] overflow-y-auto pr-1">
          <div>
            <label className={labelClass}>{tr('projects.name')} *</label>
            <input required value={form.title} onChange={e => set('title', e.target.value)} className={inputClass} placeholder={tr('projects.namePlaceholder')} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>{tr('projects.company')}</label>
              <OptionSelect category="ProjectCompany" defaults={[]} value={form.company} onChange={v => set('company', v)} className={inputClass} />
            </div>
            <div>
              <label className={labelClass}>{tr('projects.group')}</label>
              <OptionSelect category="ProjectGroup" defaults={[...PROJECT_GROUPS]} value={form.projectGroup} onChange={v => set('projectGroup', v)} className={inputClass} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>{tr('projects.startStatus')}</label>
              <OptionSelect category="ProjectStatus" defaults={[...PROJECT_STATUSES]} value={form.status} onChange={v => set('status', v)} className={inputClass} />
            </div>
            <div>
              <label className={labelClass}>{tr('projects.progressPct')}</label>
              <div className="flex items-center gap-2">
                <input type="range" min="0" max="100" value={form.progress}
                  onChange={e => set('progress', e.target.value)}
                  className="flex-1 accent-primary-600" />
                <span className="text-sm font-medium w-8 text-right">{form.progress}</span>
              </div>
            </div>
          </div>
          <div>
            <label className={labelClass}>{tr('projects.startDate')}</label>
            <input type="date" value={form.startDate} onChange={e => set('startDate', e.target.value)} className={inputClass} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>{tr('projects.endDate')}</label>
              <input type="date" value={form.endDate} onChange={e => set('endDate', e.target.value)}
                disabled={!!form.daysCount} className={inputClass} />
            </div>
            <div>
              <label className={labelClass}>{tr('projects.daysFromStart')}</label>
              <input type="number" min="1" placeholder={tr('projects.daysEg')} value={form.daysCount}
                onChange={e => set('daysCount', e.target.value)} className={inputClass} />
            </div>
          </div>
          {form.daysCount && Number(form.daysCount) > 0 && form.startDate && (
            <p className="text-xs text-primary-600">📅 {L('วันสิ้นสุด', 'End date')}: {computedEndDate()}</p>
          )}
          <div>
            <label className={labelClass}>{tr('projects.descNote')}</label>
            <textarea value={form.comment} onChange={e => set('comment', e.target.value)} className={inputClass} rows={3} placeholder={tr('projects.descPlaceholder')} />
          </div>
          <Button type="submit" disabled={creating} className="w-full justify-center">{creating ? L('กำลังสร้าง...', 'Creating...') : L('สร้างโครงการ', 'Create Project')}</Button>
        </form>
      </Modal>
    </div>
  )
}
