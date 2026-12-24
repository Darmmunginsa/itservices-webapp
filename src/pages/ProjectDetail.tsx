import { useCanEdit } from '../hooks/useCanEdit'
import { L, label } from '../i18n/labels'
import { NoteGate } from '../components/common/NoteGate'
import { useEffect, useState, lazy, Suspense } from 'react'
import { useParams, useSearchParams, useNavigate, Link } from 'react-router-dom'
import { CheckCircle2, Edit2, Eye, EyeOff, ExternalLink, Link as LinkIcon, Lock, Pin, Plus, Trash2, ChevronDown, ChevronUp, Monitor, UserPlus, X, ImagePlus, AlertTriangle, Maximize2 } from 'lucide-react'
import { Header } from '../components/layout/Header'
import { Badge } from '../components/common/Badge'
import { SmartText } from '../components/common/SmartText'
import { QuotedText } from '../components/common/QuotedText'
import { restoreEmailLines } from '../utils/noteText'
import { Button } from '../components/common/Button'
import { Card } from '../components/common/Card'
import { Modal } from '../components/common/Modal'
import { Skeleton } from '../components/common/Skeleton'
import { AttachmentSection } from '../components/common/AttachmentSection'
import { CloseReply } from '../components/common/CloseReply'
import { CustomerPanel } from '../components/project/CustomerPanel'
import { RolePanel } from '../components/project/RolePanel'
import { DoneRail } from '../components/common/DoneRail'
import { TaskReminder } from '../components/project/TaskReminder'
import { VmInventory } from '../components/project/VmInventory'
import { markSeen, readSeen, SEEN_KEY } from '../utils/projectActivity'
import { ReferencesPanel } from '../components/project/ReferencesPanel'
import { SearchSelect, SearchMultiSelect } from '../components/common/SearchSelect'
import { spGet, spCreate, spUpdate, spDelete, spUploadAttachment, spDeleteAttachment, spGetAttachments } from '../services/sharepoint'
import { countProjectChildren, deleteProjectCascade } from '../services/projectService'
import { createCalendarEvent } from '../services/graph'
import { useAppStore } from '../store/useAppStore'
import { assignFields } from '../utils/ackInbox'
import { customerOptions, presetCustomerEmails, type ProjectCustomer } from '../utils/customerGroups'
import { mailFailText } from '../utils/emailTemplate'
import { reporterLine } from '../utils/reporter'
import { meetingBody } from '../utils/meetingBody'
import { appLink } from '../utils/emailTemplate'
import { createNotification } from '../services/notificationService'
import { sendTemplateEmail } from '../services/emailService'
import { notifyAcknowledged, ackFailMessage } from '../services/ackNotify'
import { incidentMailPlan, justResolved, justAssigned } from '../utils/incidentMail'
import { CommentSection } from '../components/common/CommentSection'
import type { Project, Task, Note, ProjectIncident, ProjectLink, ProjectAsset, ProjectMember } from '../types/project'
import type { Ticket } from '../types/ticket'
import type { AgentProfile, FocusItem } from '../types/common'
import type { Contract } from '../types/ticket'
import type { Asset } from '../types/asset'
import { OptionSelect } from '../components/common/OptionSelect'
import { getStatusColor, getSeverityColor, getPriorityColor } from '../utils/colorUtils'
import { SLA_OPTIONS, SLA_BY_SEVERITY, computeSlaDue, slaInfo, slaCountdown, SLA_STATE_META } from '../utils/sla'
import { ACCENT_PRESETS, accentStyle } from '../utils/projectAccent'
import { projectIcon, ICON_CHOICES, IMG_PREFIX, isImageIcon, iconFileName, makeIconFile } from '../utils/projectIcon'
import { ProjectIcon, clearProjectIconCache } from '../components/common/ProjectIcon'
import { removeTaskBell } from '../services/taskBell'
import { seriesDates, periodLabel, repeatOptions, type Repeat } from '../utils/taskSeries'
import { getDueDateColor, getDueDateRowClass, getDueDateEmoji, formatDate, daysUntil, uiLocale } from '../utils/dateUtils'
import { useT } from '../i18n/useT'
import { splitRich, plainSnippet } from '../utils/richComment'
import { RichHtml } from '../components/common/RichHtml'

// จอ Monitor ประจำโปรเจกต์หนัก (react-grid-layout + iframe) → lazy ไม่ให้ถ่วง bundle หลัก
const ProjectMonitor = lazy(() => import('../components/monitor/ProjectMonitor'))

const LINK_TYPES = ['GitHub', 'Docs', 'Drive', 'Jira', 'Confluence', 'Dashboard', 'Other']
const PROJECT_GROUPS = ['Internal', 'External', 'R&D', 'Maintenance', 'อื่นๆ']
const PROJECT_STATUSES = ['Planning', 'Active', 'On Hold', 'Completed', 'Cancelled']

// สถานะ monitor (Uptime Kuma bridge ผ่าน HD_MonitorStatus)
interface MonitorStatusRow { id: number; MonitorId: number; Status: string; LastCheck?: string; Uptime24?: number }
function monitorIdFromUrl(url?: string): number | null {
  if (!url) return null
  const m = url.match(/\/dashboard\/(\d+)/)
  return m ? Number(m[1]) : null
}

const HOURS = Array.from({ length: 29 }, (_, i) => {
  const h = String(Math.floor(i / 2) + 7).padStart(2, '0')
  const m = i % 2 === 0 ? '00' : '30'
  return `${h}:${m}`
})

const EMPTY_TASK = { title: '', assignedEmail: '', dueDate: '', daysCount: '', taskNote: '', calendarDate: '', startHour: '09:00', endHour: '10:00', externalAttendees: '', repeat: 'none' as Repeat, repeatCount: '12', repeatUntil: '', repeatLabel: true, repeatCal: true, repeatTime: '09:00' }
const EMPTY_INCIDENT = {
  title: '', severity: 'Medium', status: 'Open',
  incidentDate: new Date().toISOString().slice(0, 10),
  resolvedDate: '', description: '', assignedAgentEmail: '', resolution: '',
  slaHours: String(SLA_BY_SEVERITY.Medium),   // ตั้งต้นตามความรุนแรง เปลี่ยนได้
}
const EMPTY_LINK = { title: '', url: '', linkType: 'Other', linkNote: '' }
const EMPTY_PROJECT_FORM = {
  title: '', company: '', projectGroup: 'Internal', status: 'Planning',
  startDate: '', endDate: '', daysCount: '', progress: '0',
  comment: '', secureNote: '', quotationRef: '', icon: '', accent: '',
}

/** Resolve a SharePoint Hyperlink field to a plain URL string */
function resolveUrl(raw: unknown): string {
  if (!raw) return ''
  if (typeof raw === 'object') return (raw as { Url?: string }).Url ?? ''
  return raw as string
}

const norm = (e?: string): string => (e ?? '').trim().toLowerCase()

/**
 * ฟิลด์เรื่องการรับงานตอนเปลี่ยนผู้รับผิดชอบ
 * ใช้ assignFields ตัวเดียวกับหน้าอื่น แล้วเอาแต่ส่วน ack เพราะที่นี่เขียนฟอร์มทั้งใบอยู่แล้ว
 */
const ackFieldsFor = (assigneeEmail: string, actorEmail?: string): Record<string, unknown> =>
  assignFields(assigneeEmail, '', actorEmail, 'AssignedTo').ack

export type HudTab = 'overview' | 'comments' | 'tasks' | 'tickets' | 'notes' | 'incidents' | 'links' | 'refs' | 'monitor' | 'assets' | 'files' | 'customers' | 'roles' | 'clips'
// late = งานค้างที่เลยกำหนด / Incident ระดับสูง — ใช้ทำป้ายเตือนสีแดงบนแถบเครื่องมือของ HUD
export type HudCounts = Partial<Record<HudTab | 'tasksLate' | 'ticketsLate' | 'incidentsLate', number>>

// embedId = ฝังในหน้า Project HUD: ไม่มี Header / แถบแท็บ — HUD เป็นคนเลือกเครื่องมือผ่าน hudTab
export default function ProjectDetail({ embedId, hudTab = 'overview', onCounts }: { embedId?: number; hudTab?: HudTab; onCounts?: (c: HudCounts) => void } = {}) {
  const params = useParams()
  const hud = embedId != null
  const id = hud ? String(embedId) : params.id
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { user, addToast, celebrate } = useAppStore()
  const tr = useT()
  const [project, setProject] = useState<Project | null>(null)
  const [tasks, setTasks] = useState<Task[]>([])
  const [notes, setNotes] = useState<Note[]>([])
  const [incidents, setIncidents] = useState<ProjectIncident[]>([])
  const [links, setLinks] = useState<ProjectLink[]>([])
  const [agents, setAgents] = useState<AgentProfile[]>([])
  const [focusItems, setFocusItems] = useState<FocusItem[]>([])
  const [loading, setLoading] = useState(true)
  // ทีมโปรเจกต์ (PM_ProjectMembers)
  const [members, setMembers] = useState<ProjectMember[]>([])
  const [membersLoaded, setMembersLoaded] = useState(false)
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviting, setInviting] = useState(false)
  const [tab, setTab] = useState<'tasks' | 'tickets' | 'notes' | 'incidents' | 'links' | 'refs' | 'monitor' | 'assets' | 'files' | 'customers' | 'roles' | 'clips'>('tasks')
  // Ticket ที่ผูกกับโครงการนี้ — คำขอให้ทำบางอย่าง (ไม่ใช่ปัญหา จึงไม่มี SLA)
  const [tickets, setTickets] = useState<Ticket[]>([])
  const tabNow = hud && hudTab !== 'overview' && hudTab !== 'comments' ? hudTab : tab
  // จำนวนแหล่งอ้างอิง — ให้ panel รายงานกลับมาโชว์บนแท็บ (โหลดแยกจาก load() หลัก)
  const [refCount, setRefCount] = useState(0)
  // กล่องงานค้างเหนือแท็บ — พับเก็บได้ และจำไว้ต่อเครื่อง
  const [pinOpen, setPinOpen] = useState(() => localStorage.getItem('pdPinOpen') !== '0')
  const [showSecure, setShowSecure] = useState(false)
  const [infoOpen, setInfoOpen] = useState(true)

  // Linked assets (PM_ProjectAssets) + asset picker
  const [linkedAssets, setLinkedAssets] = useState<ProjectAsset[]>([])
  // HUD: เปิด Inventory ของ VM/Server ในแท็บอุปกรณ์
  const [showInv, setShowInv] = useState(false)
  useEffect(() => {
    const late = (d?: string) => !!d && new Date(d).getTime() < Date.now()
    const openTk = tickets.filter(t => !['Resolved', 'Closed'].includes(t.Status))
    const openInc = incidents.filter(i => i.Status !== 'Resolved')
    // ตัวเลขของงาน = เฉพาะที่ยังค้าง (เดิม Tickets นับรวมที่ปิดแล้ว ไม่ตรงกับ Tasks / Incidents)
    onCounts?.({ tasks: tasks.filter(t => !t.IsCompleted).length, tickets: openTk.length, notes: notes.length,
      tasksLate: tasks.filter(t => !t.IsCompleted && late(t.DueDate)).length,
      ticketsLate: openTk.filter(t => late(t.DueDate)).length,
      incidentsLate: openInc.filter(i => ['Critical', 'High'].includes(i.Severity ?? '')).length,
      incidents: openInc.length, links: links.filter(l => l.LinkType !== 'Dashboard').length,
      refs: refCount, monitor: links.filter(l => l.LinkType === 'Dashboard').length, assets: linkedAssets.length, roles: members.length })
  }, [onCounts, tasks, tickets, notes, incidents, links, refCount, linkedAssets, members])
  const [allAssets, setAllAssets] = useState<Asset[]>([])
  const [showAssetPicker, setShowAssetPicker] = useState(false)
  const [assetSearch, setAssetSearch] = useState('')
  const [viewAsset, setViewAsset] = useState<Asset | null>(null)
  const [monitorStatus, setMonitorStatus] = useState<Record<number, MonitorStatusRow>>({})
  const [portals, setPortals] = useState<{ id: number; Title: string; URL?: string; Username?: string }[]>([])
  const [board, setBoard] = useState<{ progress: number; openCards: number; boardUrl?: string } | null>(null)

  // Attachment panel toggle key: 'task-42' | 'note-7' | 'incident-3'
  const [expandedKey, setExpandedKey] = useState<string | null>(null)

  // Project edit modal
  const [showEditProject, setShowEditProject] = useState(false)
  const [projectForm, setProjectForm] = useState({ ...EMPTY_PROJECT_FORM })
  const [savingProject, setSavingProject] = useState(false)

  // Task modal (create & edit)
  const [showTaskModal, setShowTaskModal] = useState(false)
  const [editingTask, setEditingTask] = useState<Task | null>(null)
  const [taskForm, setTaskForm] = useState({ ...EMPTY_TASK })
  const [savingTask, setSavingTask] = useState(false)
  // Task: Track + Outlook Calendar (เหมือนหน้าแจ้งงาน)
  const [contracts, setContracts] = useState<Contract[]>([])
  // ลูกค้าที่ผูกกับโครงการนี้ — ถูกเลือกไว้ให้ก่อนตอนสร้างงานในโครงการ
  const [projectCustomers, setProjectCustomers] = useState<ProjectCustomer[]>([])
  const [trackTask, setTrackTask] = useState(false)
  const [addCalendar, setAddCalendar] = useState(false)
  const [isOnlineMeeting, setIsOnlineMeeting] = useState(false)
  const [calInternalEmails, setCalInternalEmails] = useState<string[]>([])
  const [calCustomerEmails, setCalCustomerEmails] = useState<string[]>([])

  // Note modal (create & edit)
  const [showNoteModal, setShowNoteModal] = useState(false)
  const [editingNote, setEditingNote] = useState<Note | null>(null)
  const [noteTitle, setNoteTitle] = useState('')
  const [noteText, setNoteText] = useState('')

  // Incident modal (create & edit)
  const [showIncidentModal, setShowIncidentModal] = useState(false)
  const [editingIncident, setEditingIncident] = useState<ProjectIncident | null>(null)
  const [incidentForm, setIncidentForm] = useState({ ...EMPTY_INCIDENT })
  const [savingIncident, setSavingIncident] = useState(false)

  // Link modal (create & edit)
  const [showLinkModal, setShowLinkModal] = useState(false)
  const [editingLink, setEditingLink] = useState<ProjectLink | null>(null)
  const [linkForm, setLinkForm] = useState({ ...EMPTY_LINK })
  const [savingLink, setSavingLink] = useState(false)

  const canSeeSecure = user?.role === 'Admin' || project?.CreatedByEmail === user?.email
  // สิทธิ์ "แก้ไข" หน้าโครงการที่ Admin ติ๊กให้รายคน (หน้าสิทธิ์การเข้าถึง) — ไม่ผูกกับ role อย่างเดียว
  const canEditProjects = useCanEdit('projects', ['Agent', 'Supervisor', 'Boss', 'Admin'])
  const canEditAssets = useCanEdit('assets', ['Admin', 'Boss'])   // แนบไฟล์อุปกรณ์ — สิทธิ์เดียวกับหน้า IT Assets
  const isBossAdmin = ['Boss', 'Admin'].includes(user?.role ?? '')

  // ── สิทธิ์เข้าดูโปรเจกต์: Admin/Boss ∪ ผู้สร้าง ∪ สมาชิกที่ถูก invite (PM_ProjectMembers) ──
  // ผู้สร้าง = CreatedByEmail หรือ SP Author (โครงการเก่าอาจไม่มี CreatedByEmail)
  const isOwner = !!user?.email && (
    (project?.CreatedByEmail ?? '').toLowerCase() === user.email.toLowerCase() ||
    (project?.Author?.EMail ?? '').toLowerCase() === user.email.toLowerCase()
  )
  const isMember = members.some(m => m.AgentEmail?.toLowerCase() === user?.email?.toLowerCase())
  const canView = isBossAdmin || isOwner || isMember
  const canDeleteProject = isBossAdmin || isOwner   // ผู้สร้าง หรือ Boss/Admin เท่านั้น

  // ลบโครงการ + ข้อมูลลูกทั้งหมด
  const [deletingProject, setDeletingProject] = useState(false)
  async function handleDeleteProject() {
    if (!project) return
    setDeletingProject(true)
    try {
      const children = await countProjectChildren(project.id)
      const detail = children.length
        ? L('\n\nข้อมูลที่จะถูกลบไปด้วย:\n', '\n\nData that will also be deleted:\n') + children.map(c => L(`• ${c.list}: ${c.count} รายการ`, `• ${c.list}: ${c.count} items`)).join('\n')
        : ''
      if (!window.confirm(L(`ลบโครงการ "${project.Title}" ?${detail}\n\n⚠ การลบนี้กู้คืนไม่ได้`, `Delete project "${project.Title}"?${detail}\n\n⚠ This cannot be undone`))) { setDeletingProject(false); return }
      const n = await deleteProjectCascade(project.id)
      addToast('success', L(`ลบโครงการแล้ว${n ? ` (พร้อมข้อมูลย่อย ${n} รายการ)` : ''}`, `Project deleted${n ? ` (with ${n} related items)` : ''}`))
      navigate('/projects')
    } catch { addToast('error', L('ลบไม่สำเร็จ — อาจไม่มีสิทธิ์ลบใน SharePoint', 'Delete failed — you may lack delete permission in SharePoint')) }
    finally { setDeletingProject(false) }
  }
  const canManageTeam = isBossAdmin || isOwner || isMember   // สมาชิกทุกคนเชิญเพื่อนร่วมทีมต่อได้
  // ทำงานในโครงการได้ (สร้าง/แก้ Task, ลิงก์, ลูกค้า …): role ทีมงาน หรือได้สิทธิ์แก้ไขหน้าโครงการ หรือเป็นเจ้าของ/สมาชิกโครงการ
  // เดิมเช็ก role อย่างเดียว → คนที่ Admin ให้สิทธิ์แก้ไขโครงการแต่ role ไม่ใช่ทีมงาน สร้าง Task ไม่ได้
  const isAgent = canEditProjects || isOwner || isMember
  const canEditProject = ['Admin', 'Boss', 'Supervisor'].includes(user?.role ?? '') || isOwner || (canEditProjects && isMember)

  // Agent options for SearchSelect
  const agentOptions = agents.map(a => ({
    value: a.EmailText ?? '',
    label: `${a.Title}${a.SupportGroup ? ` · ${a.SupportGroup}` : ''}`,
  }))

  // ตัวเลือกลูกค้า = สัญญา + ผู้ติดต่อในโครงการ — ไม่งั้นคนที่ถูกเลือกไว้ให้จะเห็นเป็นอีเมลลอย ๆ ไม่มีชื่อ
  const contractEmailOptions = customerOptions(contracts, projectCustomers)
  const projectCustomerEmails = presetCustomerEmails(projectCustomers, Number(id))

  const buildCalendarAttendees = () => [...new Set([
    // คนที่ถูก assign → ใส่เป็น attendee อัตโนมัติ เพื่อให้ Outlook ส่ง invite
    ...(taskForm.assignedEmail ? [taskForm.assignedEmail] : []),
    ...calInternalEmails,
    ...calCustomerEmails,
    ...taskForm.externalAttendees.split(',').map(s => s.trim()).filter(Boolean),
  ].filter(Boolean))]

  function load() {
    if (!id || !/^\d+$/.test(id)) return
    const numId = Number(id)
    setLoading(true)
    Promise.all([
      spGet<Project>('PM_Projects', `Id eq ${numId}`, '*,Author/Title,Author/EMail', undefined, 1, 'Author')
        .catch(() => spGet<Project>('PM_Projects', `Id eq ${numId}`)),
      spGet<Task>('PM_Tasks', `ProjectID eq ${numId}`, undefined, 'DueDate asc'),
      spGet<Note>('PM_Notes', `ProjectID eq ${numId}`, undefined, 'Created desc'),
      spGet<ProjectIncident>('PM_Incidents', `ProjectID eq ${numId}`, '*,Author/Title,Author/EMail', undefined, 500, 'Author'),
      spGet<ProjectLink>('PM_Links', `ProjectID eq ${numId}`, undefined, 'Title asc'),
      spGet<ProjectAsset>('PM_ProjectAssets', `ProjectID eq ${numId}`).catch(() => []),
      // นับแหล่งอ้างอิงไว้โชว์บนแท็บตั้งแต่แรก ไม่ต้องรอให้กดเข้าไปก่อนถึงจะเห็นเลข
      spGet<{ id: number }>('PM_ProjectReferences', `ProjectID eq ${numId}`, 'Id', undefined, 500).catch(() => []),
      spGet<Ticket>('HD_Tickets', `ProjectID eq ${numId}`, 'Id,Title,TicketNumber,Status,Priority,Category,DueDate,Created,AssignedToName,AssignedEmail,CustomerName', 'Created desc', 500).catch(() => [] as Ticket[]),
    ]).then(([proj, t, n, inc, lnk, pa, refs, tk]) => {
      setProject(proj[0] ?? null)
      setTasks(t)
      setNotes(n)
      setIncidents(inc)
      setLinks(lnk)
      setLinkedAssets(pa as ProjectAsset[])
      setRefCount((refs as { id: number }[]).length)
      setTickets(tk as Ticket[])
    }).catch(() => {}).finally(() => setLoading(false))
  }

  // โหลดสมาชิกโปรเจกต์ — ลิสต์ยังไม่มี/โหลดพลาด → ถือว่าไม่มีสมาชิก (ผู้สร้าง/Admin ยังเข้าได้)
  // เปิดดูแล้ว = เห็นแล้ว — ป้าย "มีอัปเดต" บนหน้าหลักต้องหายไป
  // บันทึกตอนโหลดเสร็จ ไม่ใช่ตอนเข้าหน้า เพราะถ้ายังโหลดไม่ได้ก็ยังไม่ได้เห็นอะไร
  useEffect(() => {
    if (!project) return
    try {
      const next = markSeen(readSeen(localStorage.getItem(SEEN_KEY)), project.id, new Date().toISOString())
      localStorage.setItem(SEEN_KEY, JSON.stringify(next))
    } catch { /* โหมดส่วนตัวเขียนไม่ได้ก็ไม่เป็นไร */ }
  }, [project])

  function loadMembers() {
    if (!id || !/^\d+$/.test(id)) return
    spGet<ProjectMember>('PM_ProjectMembers', `ProjectID eq ${Number(id)}`)
      .then(setMembers).catch(() => setMembers([]))
      .finally(() => setMembersLoaded(true))
  }

  async function inviteMember() {
    if (!project || !inviteEmail || !user) return
    const agent = agents.find(a => a.EmailText === inviteEmail)
    if (!agent) return
    if (members.some(m => m.AgentEmail === inviteEmail)) {
      addToast('info', L('สมาชิกนี้อยู่ในทีมแล้ว', 'This member is already on the team')); return
    }
    setInviting(true)
    try {
      await spCreate('PM_ProjectMembers', {
        Title: agent.Title,
        ProjectID: project.id,
        AgentEmail: inviteEmail,
        AddedBy: user.displayName,
      })
      // แจ้งเตือนในแอป (กระดิ่ง) ให้คนที่ถูกเชิญ
      createNotification({
        recipients: [inviteEmail],
        title: `👥 ${user.displayName} เชิญคุณเข้าโปรเจกต์ ${project.Title}`,
        message: project.Company ?? '',
        linkPath: `/projects/${project.id}`,
        eventType: 'project_invite',
      })
      setInviteEmail('')
      loadMembers()
      addToast('success', L(`เพิ่ม ${agent.Title} เข้าทีมแล้ว`, `Added ${agent.Title} to the team`))
    } catch { addToast('error', L('เกิดข้อผิดพลาด', 'Something went wrong')) } finally { setInviting(false) }
  }

  async function removeMember(member: ProjectMember) {
    try {
      await spDelete('PM_ProjectMembers', member.id)
      setMembers(prev => prev.filter(m => m.id !== member.id))
      addToast('success', L(`ลบ ${member.Title} ออกจากทีมแล้ว`, `Removed ${member.Title} from the team`))
    } catch { addToast('error', L('เกิดข้อผิดพลาด', 'Something went wrong')) }
  }

  useEffect(() => {
    load()
    loadMembers()
    spGet<AgentProfile>('HD_AgentProfiles', undefined, undefined, 'Title asc')
      .then(setAgents).catch(() => {})
    spGet<Asset>('IT_Assets', undefined, undefined, 'Title asc')
      .then(setAllAssets).catch(() => {})
    spGet<Contract>('HD_Contracts', undefined, 'Id,Title,CustomerEmail,Company', 'Title asc', 500)
      .then(setContracts).catch(() => {})
    // ยังไม่ได้สร้างลิสต์นี้ก็ไม่เป็นไร — แค่ไม่มีลูกค้ามารอไว้ให้
    spGet<ProjectCustomer>('PM_ProjectCustomers', `ProjectID eq ${Number(id)}`, undefined, 'Title asc', 500)
      .then(setProjectCustomers).catch(() => {})
    spGet<MonitorStatusRow>('HD_MonitorStatus', undefined, 'Id,MonitorId,Status,LastCheck,Uptime24', undefined, 500)
      .then(rows => {
        const m: Record<number, MonitorStatusRow> = {}
        for (const r of rows) if (r.MonitorId != null) m[r.MonitorId] = r
        setMonitorStatus(m)
      }).catch(() => {})
    spGet<{ id: number; Title: string; URL?: string; Username?: string }>('IT_Portals', undefined, 'Id,Title,URL,Username', 'Title asc', 500)
      .then(setPortals).catch(() => {})
    // สรุปบอร์ดลูกค้า (ClientBoard ผ่าน PM_BoardSummary)
    spGet<{ ProjectRef?: number; Progress?: number; OpenCards?: number; BoardUrl?: string }>(
      'PM_BoardSummary', `ProjectRef eq ${id}`, 'Id,ProjectRef,Progress,OpenCards,BoardUrl', undefined, 1)
      .then(rows => { const r = rows[0]; if (r) setBoard({ progress: r.Progress ?? 0, openCards: r.OpenCards ?? 0, boardUrl: r.BoardUrl }) })
      .catch(() => {})
    if (user?.email) {
      spGet<FocusItem>('HD_Focus', `FocusedEmail eq '${user.email}'`)
        .then(setFocusItems).catch(() => {})
    }
  }, [id, user?.email])

  // เปิดแท็บ comments อัตโนมัติเมื่อมาจากลิงก์แจ้งเตือน (?tab=comments)
  // ลิงก์เก่าจากอีเมล/แจ้งเตือนยังชี้ ?tab=comments — คอมเมนต์ไม่ใช่แท็บแล้ว จึงเลื่อนไปหาแทน
  useEffect(() => {
    if (searchParams.get('tab') !== 'comments') return
    const el = document.getElementById('project-comments')
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [searchParams])

  // ── Asset linking ───────────────────────────────────────────────────────────
  async function linkAsset(asset: Asset) {
    if (!id) return
    if (linkedAssets.some(la => la.AssetID === asset.id)) { addToast('info', L('อุปกรณ์นี้ผูกอยู่แล้ว', 'This device is already linked')); return }
    try {
      const res = await spCreate('PM_ProjectAssets', {
        Title: asset.Title,
        ProjectID: Number(id),
        AssetID: asset.id,
        AssetTitle: asset.Title,
        AssetCode: asset.AssetCode || '',
      })
      setLinkedAssets(prev => [...prev, { id: res.id, ProjectID: Number(id), AssetID: asset.id, AssetTitle: asset.Title, AssetCode: asset.AssetCode || '', Title: asset.Title }])
      addToast('success', L(`ผูก ${asset.Title} แล้ว`, `Linked ${asset.Title}`))
    } catch { addToast('error', L('เกิดข้อผิดพลาด', 'Something went wrong')) }
  }
  async function unlinkAsset(la: ProjectAsset) {
    try {
      await spDelete('PM_ProjectAssets', la.id)
      setLinkedAssets(prev => prev.filter(x => x.id !== la.id))
      addToast('success', L('นำอุปกรณ์ออกแล้ว', 'Device removed'))
    } catch { addToast('error', L('เกิดข้อผิดพลาด', 'Something went wrong')) }
  }

  // ── Project Edit ────────────────────────────────────────────────────────────
  function openEditProject() {
    if (!project) return
    setProjectForm({
      title: project.Title,
      company: project.Company ?? '',
      projectGroup: project.ProjectGroup ?? 'Internal',
      status: project.Status,
      startDate: project.StartDate ? project.StartDate.slice(0, 10) : '',
      endDate: project.EndDate ? project.EndDate.slice(0, 10) : '',
      daysCount: '',
      progress: String(project.Progress ?? 0),
      comment: project.Comment ?? '',
      secureNote: canSeeSecure ? (project.SecureNote ?? '') : '',
      quotationRef: project.QuotationRef ?? '',
      icon: project.Icon ?? '',
      accent: project.AccentColor ?? '',
    })
    setShowEditProject(true)
  }

  // อัปโหลดรูปเป็นไอคอนโครงการ — ย่อ 64px → แนบกับ item โครงการ → ตั้ง Icon = 'img:<ไฟล์>'
  const [iconUploading, setIconUploading] = useState(false)
  async function uploadIcon(file: File) {
    if (!project) return
    setIconUploading(true)
    try {
      const iconFile = await makeIconFile(file, 64)
      // ต้องใช้ชื่อที่ SharePoint บันทึกจริง (ถูก sanitize + เติมสุ่มกันซ้ำ) ไม่ใช่ iconFile.name
      const storedName = await spUploadAttachment('PM_Projects', project.id, iconFile)
      // เก็บกวาดไฟล์ไอคอนเก่าทุกอันที่ค้างอยู่ (รวมไฟล์กำพร้าจากการอัปโหลดที่เคยพลาด)
      try {
        const existing = await spGetAttachments('PM_Projects', project.id)
        for (const f of existing) {
          if (f.FileName !== storedName && /^_*icon[-_]/i.test(f.FileName)) {
            try { await spDeleteAttachment('PM_Projects', project.id, f.FileName) } catch { /* ข้าม */ }
          }
        }
      } catch { /* อ่านรายการไฟล์ไม่ได้ — ไม่เป็นไร ไอคอนใหม่ใช้ได้อยู่ */ }
      pf('icon', `${IMG_PREFIX}${storedName}`)
      clearProjectIconCache(project.id)
      addToast('success', L('อัปโหลดไอคอนแล้ว — กดบันทึกเพื่อยืนยัน', 'Icon uploaded — click Save to confirm'))
    } catch { addToast('error', L('อัปโหลดไอคอนไม่สำเร็จ', 'Icon upload failed')) }
    finally { setIconUploading(false) }
  }

  async function saveProject(e: React.FormEvent) {
    e.preventDefault()
    if (!project) return
    setSavingProject(true)
    let endDate: string | null = null
    if (projectForm.daysCount && Number(projectForm.daysCount) > 0 && projectForm.startDate) {
      const d = new Date(projectForm.startDate)
      d.setDate(d.getDate() + Number(projectForm.daysCount))
      endDate = d.toISOString().slice(0, 10)
    } else {
      endDate = projectForm.endDate || null
    }
    try {
      await spUpdate('PM_Projects', project.id, {
        Title: projectForm.title,
        Company: projectForm.company || undefined,
        ProjectGroup: projectForm.projectGroup || undefined,
        Status: projectForm.status,
        Progress: Number(projectForm.progress),
        StartDate: projectForm.startDate || undefined,
        EndDate: endDate,
        Comment: projectForm.comment || undefined,
        QuotationRef: projectForm.quotationRef || undefined,
        ...(canSeeSecure ? { SecureNote: projectForm.secureNote || undefined } : {}),
      })
      // บันทึก Icon แยก — ถ้ายังไม่มีคอลัมน์ Icon ใน PM_Projects จะพลาดเฉพาะส่วนนี้
      // (ไม่ทำให้การบันทึกข้อมูลหลักล้มทั้งฟอร์ม)
      if ((projectForm.icon ?? '') !== (project.Icon ?? '')) {
        // เปลี่ยนจากรูปเป็นอีโมจิ/อัตโนมัติ → ลบไฟล์รูปเดิมทิ้ง ไม่ให้ค้างใน item
        const oldFile = iconFileName(project.Icon)
        if (oldFile && oldFile !== iconFileName(projectForm.icon)) {
          try { await spDeleteAttachment('PM_Projects', project.id, oldFile) } catch { /* ไม่มีไฟล์เดิม — ข้าม */ }
        }
        try { await spUpdate('PM_Projects', project.id, { Icon: projectForm.icon || null }) }
        catch { addToast('info', L('บันทึกไอคอนไม่ได้ — ต้องเพิ่มคอลัมน์ Icon (Single line of text) ใน PM_Projects ก่อน', 'Could not save icon — add an Icon column (Single line of text) to PM_Projects first')) }
        clearProjectIconCache(project.id)
      }
      if ((projectForm.accent ?? '') !== (project.AccentColor ?? '')) {
        try { await spUpdate('PM_Projects', project.id, { AccentColor: projectForm.accent || null }) }
        catch { addToast('info', L('บันทึกสีขอบไม่ได้ — ต้องเพิ่มคอลัมน์ AccentColor (Single line of text) ใน PM_Projects ก่อน', 'Could not save accent color — add an AccentColor column (Single line of text) to PM_Projects first')) }
      }
      addToast('success', L('อัปเดตโครงการแล้ว', 'Project updated'))
      setShowEditProject(false)
      load()
    } catch { addToast('error', L('เกิดข้อผิดพลาด', 'Something went wrong')) } finally { setSavingProject(false) }
  }

  // ── Acknowledge / Complete ──────────────────────────────────────────────────
  async function acknowledgeTask(task: Task) {
    if (!user) return
    try {
      await spUpdate('PM_Tasks', task.id, {
        IsAcknowledged: true,
        AcknowledgedBy: user.displayName,
        AcknowledgedDate: new Date().toISOString(),
      })
      setTasks(prev => prev.map(t => t.id === task.id
        ? { ...t, IsAcknowledged: true, AcknowledgedBy: user.displayName } : t))
      addToast('success', L('รับทราบ Task แล้ว', 'Task acknowledged'))
      // แจ้งคนสั่งงาน — เหมือนที่กล่องรอรับงานและหน้า Ticket ทำ
      const res = await notifyAcknowledged({
        kind: 'Task', id: task.id, title: task.Title,
        link: `/projects/${id}`,
        fromEmail: task.Author?.EMail || task.CreatedByEmail,
        fromName: task.Author?.Title,
        due: task.DueDate, status: task.IsCompleted ? 'Completed' : 'Active',
        agentName: user.displayName, agentEmail: user.email,
      })
      const msg = res.sent ? null : ackFailMessage(res.reason, res.detail)
      if (msg) addToast('error', msg)
    } catch { addToast('error', L('เกิดข้อผิดพลาด', 'Something went wrong')) }
  }

  async function completeTask(task: Task) {
    try {
      await spUpdate('PM_Tasks', task.id, { IsCompleted: !task.IsCompleted })
      setTasks(prev => prev.map(t => t.id === task.id ? { ...t, IsCompleted: !t.IsCompleted } : t))
      // ติ๊กเสร็จเท่านั้น — ติ๊กกลับเป็นยังไม่เสร็จไม่ใช่เรื่องน่าฉลอง
      if (!task.IsCompleted) celebrate()
    } catch { addToast('error', L('เกิดข้อผิดพลาด', 'Something went wrong')) }
  }

  // ── Task CRUD ───────────────────────────────────────────────────────────────
  function resetTaskExtras() {
    setTrackTask(false); setAddCalendar(false); setIsOnlineMeeting(false)
    setCalInternalEmails([]); setCalCustomerEmails([])
  }
  function openAddTask() {
    setEditingTask(null)
    setTaskForm({ ...EMPTY_TASK })
    resetTaskExtras()
    // ลูกค้าของโครงการรอไว้ให้ก่อน — จะเอาออกก็ค่อยตัด ง่ายกว่าให้เพิ่มทีละคนทุกครั้ง
    setCalCustomerEmails(projectCustomerEmails)
    setShowTaskModal(true)
  }

  function openEditTask(task: Task) {
    setEditingTask(task)
    setTaskForm({
      ...EMPTY_TASK,
      title: task.Title,
      assignedEmail: task.AssignedEmail ?? '',
      dueDate: task.DueDate ? task.DueDate.slice(0, 10) : '',
      daysCount: '',
      taskNote: task.TaskNote ?? '',
    })
    resetTaskExtras()
    setShowTaskModal(true)
  }

  async function saveTask(e: React.FormEvent) {
    e.preventDefault()
    if (!taskForm.title.trim()) return
    setSavingTask(true)
    const agent = agents.find(a => a.EmailText === taskForm.assignedEmail)
    let dueDate: string | null = null
    if (taskForm.daysCount && Number(taskForm.daysCount) > 0) {
      const d = new Date()
      d.setDate(d.getDate() + Number(taskForm.daysCount))
      dueDate = d.toISOString().slice(0, 10)
    } else if (taskForm.dueDate) {
      dueDate = taskForm.dueDate
    }
    const payload: Record<string, unknown> = {
      Title: taskForm.title,
      AssignedTo: agent?.Title ?? taskForm.assignedEmail,
      AssignedEmail: taskForm.assignedEmail || undefined,
      DueDate: dueDate,
      TaskNote: taskForm.taskNote || undefined,
    }
    try {
      if (editingTask) {
        // เปลี่ยนผู้รับผิดชอบ = ต้องกดรับใหม่ ของคนก่อนหน้าใช้กับคนใหม่ไม่ได้
        // ถ้าไม่ล้าง งานจะวิ่งเข้ารายการของคนใหม่ทันทีโดยไม่ผ่านกล่องรอรับงาน
        const handedOver = norm(taskForm.assignedEmail) !== norm(editingTask.AssignedEmail)
        if (handedOver) Object.assign(payload, ackFieldsFor(taskForm.assignedEmail, user?.email))
        await spUpdate('PM_Tasks', editingTask.id, payload)
        addToast('success', L('อัปเดต Task แล้ว', 'Task updated'))
      } else {
        // งานซ้ำตามรอบ → สร้าง Task แยกทุกรอบล่วงหน้า (รอบแรก = กำหนดส่งที่เลือก)
        const series = taskForm.repeat !== 'none' && dueDate
          ? seriesDates(dueDate, taskForm.repeat, Number(taskForm.repeatCount) || 1, taskForm.repeatUntil || undefined) : null
        const created = await spCreate('PM_Tasks', { ...payload, ...(series ? { DueDate: series[0], Title: taskForm.repeatLabel ? `${taskForm.title} · ${periodLabel(series[0], taskForm.repeat)}` : taskForm.title } : {}), ProjectID: Number(id), IsCompleted: false, IsAcknowledged: false })
        if (series && series.length > 1) {
          for (const d of series.slice(1)) {
            await spCreate('PM_Tasks', { ...payload, DueDate: d, Title: taskForm.repeatLabel ? `${taskForm.title} · ${periodLabel(d, taskForm.repeat)}` : taskForm.title, ProjectID: Number(id), IsCompleted: false, IsAcknowledged: false })
          }
          addToast('success', L(`เพิ่ม Task ซ้ำ ${series.length} รอบแล้ว`, `Added ${series.length} recurring Tasks`))
        } else addToast('success', L('เพิ่ม Task แล้ว', 'Task added'))

        // เพิ่มนัดหมาย Outlook Calendar (+ Teams ถ้าติ๊ก)
        if (addCalendar && taskForm.calendarDate) {
          try {
            await createCalendarEvent({
              subject: taskForm.title,
              start: `${taskForm.calendarDate}T${taskForm.startHour}:00`,
              end: `${taskForm.calendarDate}T${taskForm.endHour}:00`,
              attendees: buildCalendarAttendees(),
              bodyHtml: meetingBody({
                kind: 'Task', title: taskForm.title, projectName: project?.Title,
                assigneeName: agent?.Title ?? taskForm.assignedEmail, due: dueDate ?? undefined,
                description: taskForm.taskNote, organizer: user?.displayName,
                link: appLink(`/projects/${id}`), isOnlineMeeting,
              }),
              isOnlineMeeting,
              // งานซ้ำ → นัดซ้ำ series เดียวใน Outlook ครบทุกรอบ
              ...(series && series.length > 1 && taskForm.repeat !== 'none'
                ? { recurrence: { repeat: taskForm.repeat, count: series.length, until: taskForm.repeatUntil || undefined } } : {}),
            })
          } catch { addToast('error', L('สร้าง Task แล้ว แต่สร้างนัดหมายไม่สำเร็จ', 'Task created, but creating the appointment failed')) }
        }

        // งานซ้ำ + "ลง Outlook ทุกรอบ" (ไม่ได้ตั้งนัดประชุมด้านล่าง) → นัดเตือนซ้ำ series เดียว ไม่มีผู้เข้าร่วม
        if (series && series.length > 1 && taskForm.repeat !== 'none' && taskForm.repeatCal && !addCalendar) {
          const [hh, mm] = taskForm.repeatTime.split(':').map(Number)
          const endT = `${String(hh + (mm + 30 >= 60 ? 1 : 0)).padStart(2, '0')}:${String((mm + 30) % 60).padStart(2, '0')}`
          try {
            await createCalendarEvent({
              subject: `🔔 ${taskForm.title}`, start: `${series[0]}T${taskForm.repeatTime}:00`, end: `${series[0]}T${endT}:00`,
              reminderMinutes: 15, showAs: 'free',
              body: `Task: ${taskForm.title}${project?.Title ? `\nโครงการ: ${project.Title}` : ''}\n${appLink(`/projects/${id}`)}`,
              recurrence: { repeat: taskForm.repeat, count: series.length, until: taskForm.repeatUntil || undefined },
            })
          } catch { addToast('error', L('สร้าง Task แล้ว แต่ลง Outlook ไม่สำเร็จ', 'Tasks created, but adding to Outlook failed')) }
        }

        // Track Task
        if (trackTask && created?.id && user) {
          await spCreate('HD_Tracking', {
            Title: taskForm.title,
            TrackingType: 'Task',
            RefID: created.id,
            TrackedBy: user.displayName,
            TrackedEmail: user.email,
            AssignedTo: agent?.Title ?? taskForm.assignedEmail,
            Status: 'Pending',
            IsAcknowledged: false,
          }).catch(() => {})
        }

        // แจ้ง agent ที่ถูก assign (in-app) — ยกเว้นคนสร้างเอง
        if (taskForm.assignedEmail && taskForm.assignedEmail.toLowerCase() !== (user?.email?.toLowerCase() ?? '')) {
          createNotification({
            recipients: [taskForm.assignedEmail],
            title: `📋 ได้รับมอบหมาย Task: ${taskForm.title}`,
            message: taskForm.repeat !== 'none' && dueDate ? `งานซ้ำ ${seriesDates(dueDate, taskForm.repeat, Number(taskForm.repeatCount) || 1, taskForm.repeatUntil || undefined).length} รอบ เริ่ม ${dueDate}` : taskForm.taskNote || (dueDate ? `กำหนดส่ง ${dueDate}` : 'มี Task ใหม่'),
            linkPath: `/projects/${id}`,
            eventType: 'task_assigned',
          })
        }
      }
      setShowTaskModal(false)
      load()
    } catch { addToast('error', L('เกิดข้อผิดพลาด', 'Something went wrong')) } finally { setSavingTask(false) }
  }

  async function deleteTask(taskId: number) {
    if (!window.confirm(L('ลบ Task นี้?', 'Delete this Task?'))) return
    try {
      await spDelete('PM_Tasks', taskId)
      // นัดเตือน 🔔 ใน Outlook ของ Task นี้ — ลบตามไปด้วย (นัดซ้ำ = เฉพาะรอบนี้)
      const t = tasks.find(x => x.id === taskId)
      if (t) void removeTaskBell(taskId, t.Title, t.DueDate)
      setTasks(prev => prev.filter(t => t.id !== taskId))
      addToast('success', L('ลบ Task แล้ว', 'Task deleted'))
    } catch { addToast('error', L('เกิดข้อผิดพลาด', 'Something went wrong')) }
  }

  // ── Note CRUD ───────────────────────────────────────────────────────────────
  function openAddNote() {
    setEditingNote(null)
    setNoteTitle('')
    setNoteText('')
    setShowNoteModal(true)
  }

  function openEditNote(note: Note) {
    setEditingNote(note)
    setNoteTitle(note.Title ?? '')
    setNoteText(note.NoteText)
    setShowNoteModal(true)
  }

  async function saveNote(e: React.FormEvent) {
    e.preventDefault()
    if (!user || !noteTitle.trim()) return
    const payload: Record<string, unknown> = {
      Title: noteTitle.trim(),
      NoteText: noteText || undefined,
    }
    try {
      if (editingNote) {
        await spUpdate('PM_Notes', editingNote.id, payload)
        addToast('success', L('อัปเดต Note แล้ว', 'Note updated'))
      } else {
        await spCreate('PM_Notes', { ...payload, ProjectID: Number(id), NoteBy: user.displayName })
        addToast('success', L('บันทึก Note แล้ว', 'Note saved'))
      }
      setNoteTitle('')
      setNoteText('')
      setShowNoteModal(false)
      load()
    } catch { addToast('error', L('เกิดข้อผิดพลาด', 'Something went wrong')) }
  }

  async function deleteNote(noteId: number) {
    if (!window.confirm(L('ลบ Note นี้?', 'Delete this Note?'))) return
    try {
      await spDelete('PM_Notes', noteId)
      setNotes(prev => prev.filter(n => n.id !== noteId))
      addToast('success', L('ลบ Note แล้ว', 'Note deleted'))
    } catch { addToast('error', L('เกิดข้อผิดพลาด', 'Something went wrong')) }
  }

  // ── Incident CRUD ───────────────────────────────────────────────────────────
  function openAddIncident() {
    setEditingIncident(null)
    setIncidentForm({ ...EMPTY_INCIDENT })
    setShowIncidentModal(true)
  }

  async function mailIncident(eventKey: string, label: string) {
    const agent = agents.find(a => a.EmailText === incidentForm.assignedAgentEmail)
    const plan = incidentMailPlan({
      title: incidentForm.title,
      severity: incidentForm.severity,
      status: incidentForm.status,
      description: incidentForm.description,
      resolution: incidentForm.resolution,
      incidentDate: incidentForm.incidentDate,
      slaHours: incidentForm.slaHours ? Number(incidentForm.slaHours) : null,
      projectName: project?.Title,
      projectId: id,
      assignedName: agent?.Title,
      assignedEmail: incidentForm.assignedAgentEmail,
      requesterEmail: editingIncident?.Author?.EMail || editingIncident?.CreatedByEmail || user?.email,
      // ผู้รับต้องเหมือนกันทุกหน้า: หน้า Incident / แจ้งงาน / Dashboard CC เจ้าของโครงการเท่านั้น
      // เดิมหน้านี้ CC สมาชิกทีมทั้งหมดด้วย — เหตุการณ์เดียวกันแต่คนได้เมลต่างกันแล้วแต่กดจากหน้าไหน
      // ลูกค้าของโครงการอยู่ใน loop เมลด้วย — โมดัลนี้ไม่มีช่องเลือก จึงใช้ทั้งชุด
      watchers: [project?.CreatedByEmail, ...projectCustomerEmails],
      actorEmail: user?.email,
      baseUrl: window.location.origin + window.location.pathname,
    })
    if (plan.to.length === 0) return   // ไม่มีใครให้ส่ง — ไม่ใช่ความผิดพลาด
    const res = await sendTemplateEmail(eventKey, plan.vars, plan.to, plan.cc)
    const warn = mailFailText(L(`บันทึกแล้ว (เมล${label})`, `Saved (email: ${label})`), res, eventKey, L('ผู้เกี่ยวข้องยังไม่รู้เรื่อง', 'stakeholders have not been notified'))
    if (warn) addToast('error', warn)
  }

  async function saveIncident(e: React.FormEvent) {
    e.preventDefault()
    setSavingIncident(true)
    const agent = agents.find(a => a.EmailText === incidentForm.assignedAgentEmail)
    const payload: Record<string, unknown> = {
      Title: incidentForm.title,
      Severity: incidentForm.severity,
      Status: incidentForm.status,
      IncidentDate: incidentForm.incidentDate || undefined,
      ResolvedDate: incidentForm.resolvedDate || undefined,
      Description: incidentForm.description || undefined,
      AssignedTo: agent?.Title ?? '',
      AssignedEmail: incidentForm.assignedAgentEmail || undefined,
      Resolution: incidentForm.resolution || undefined,
      SLAHours: incidentForm.slaHours ? Number(incidentForm.slaHours) : null,
    }
    // ปิดเคสแล้วต้องรู้ว่าปิดเมื่อไหร่ ไม่งั้นวัด SLA ไม่ได้ — ประทับเวลาให้ถ้าผู้ใช้ไม่ได้กรอก
    if (incidentForm.status === 'Resolved' && !incidentForm.resolvedDate) {
      payload.ResolvedDate = new Date().toISOString()
    }
    // เส้นตายนับจากเวลาที่ "เปิดเคส" ของเดิม ไม่ใช่เวลาที่มากดแก้
    payload.SLADue = computeSlaDue(
      incidentForm.slaHours ? Number(incidentForm.slaHours) : null,
      editingIncident?.Created,
    )
    try {
      const actorEmail = user?.email?.toLowerCase() ?? ''
      if (editingIncident) {
        // เปลี่ยนผู้รับผิดชอบ = ต้องกดรับใหม่
        if (norm(incidentForm.assignedAgentEmail) !== norm(editingIncident.AssignedEmail)) {
          Object.assign(payload, ackFieldsFor(incidentForm.assignedAgentEmail, user?.email))
        }
        await spUpdate('PM_Incidents', editingIncident.id, payload)
        addToast('success', L('อัปเดต Incident แล้ว', 'Incident updated'))
        // ส่งเฉพาะจังหวะที่เปลี่ยนจริง — บันทึกซ้ำแล้วเมลออกทุกครั้ง คนจะเลิกอ่าน
        if (justResolved(incidentForm.status, editingIncident.Status)) {
          void mailIncident('incident_resolved', L('แจ้งปิดเคส', 'case closed notice'))
        } else if (justAssigned(incidentForm.assignedAgentEmail, editingIncident.AssignedEmail)) {
          void mailIncident('incident_assigned', L('แจ้งผู้รับผิดชอบ', 'assignee notice'))
        }
        // แจ้ง Requester (ผู้แจ้ง) เมื่อสถานะเปลี่ยน (in-app)
        const requester = editingIncident.Author?.EMail || editingIncident.CreatedByEmail
        if (incidentForm.status !== editingIncident.Status && requester && requester.toLowerCase() !== actorEmail) {
          createNotification({
            recipients: [requester],
            title: `🚨 Incident เปลี่ยนสถานะเป็น ${incidentForm.status}`,
            message: incidentForm.title,
            linkPath: `/projects/${id}`,
            eventType: 'incident_status_changed',
          })
        }
      } else {
        await spCreate('PM_Incidents', { ...payload, ProjectID: Number(id) })
        addToast('success', L('บันทึก Incident แล้ว', 'Incident saved'))
        void mailIncident('incident_created', L('แจ้งเปิดเคส', 'case opened notice'))
        // แจ้ง Assigned เมื่อสร้าง Incident (in-app) — ยกเว้นคนสร้างเอง
        if (incidentForm.assignedAgentEmail && incidentForm.assignedAgentEmail.toLowerCase() !== actorEmail) {
          createNotification({
            recipients: [incidentForm.assignedAgentEmail],
            title: `🚨 ได้รับมอบหมาย Incident: ${incidentForm.title}`,
            message: `ความรุนแรง ${incidentForm.severity}${incidentForm.description ? ' — ' + incidentForm.description.slice(0, 120) : ''}`,
            linkPath: `/projects/${id}`,
            eventType: 'incident_created',
          })
        }
      }
      // เพิ่งเปลี่ยนเป็นแก้ไขเสร็จเท่านั้น — แก้เคสที่ปิดไปแล้วไม่ต้องยิงพลุซ้ำ
      if (incidentForm.status === 'Resolved' && editingIncident?.Status !== 'Resolved') celebrate()
      setShowIncidentModal(false)
      load()
    } catch { addToast('error', L('เกิดข้อผิดพลาด', 'Something went wrong')) } finally { setSavingIncident(false) }
  }

  function openAddLink() {
    setEditingLink(null)
    setLinkForm({ ...EMPTY_LINK })
    setShowLinkModal(true)
  }

  function openEditLink(link: ProjectLink) {
    setEditingLink(link)
    setLinkForm({
      title: link.Title ?? '',
      url: resolveUrl(link.URL),
      linkType: link.LinkType ?? 'Other',
      linkNote: link.LinkNote ?? '',
    })
    setShowLinkModal(true)
  }

  async function saveLink(e: React.FormEvent) {
    e.preventDefault()
    if (!linkForm.url.trim()) return
    setSavingLink(true)
    const payload: Record<string, unknown> = {
      Title: linkForm.title || linkForm.url.slice(0, 100),
      URL: { Url: linkForm.url, Description: linkForm.title || linkForm.url },
      LinkType: linkForm.linkType,
      LinkNote: linkForm.linkNote || undefined,
    }
    try {
      if (editingLink) {
        await spUpdate('PM_Links', editingLink.id, payload)
        addToast('success', L('อัปเดต Link แล้ว', 'Link updated'))
      } else {
        await spCreate('PM_Links', { ...payload, ProjectID: Number(id) })
        addToast('success', L('เพิ่ม Link แล้ว', 'Link added'))
      }
      setShowLinkModal(false)
      load()
    } catch { addToast('error', L('เกิดข้อผิดพลาด', 'Something went wrong')) } finally { setSavingLink(false) }
  }

  async function deleteLink(linkId: number) {
    if (!window.confirm(L('ลบ Link นี้?', 'Delete this Link?'))) return
    try {
      await spDelete('PM_Links', linkId)
      setLinks(prev => prev.filter(l => l.id !== linkId))
      addToast('success', L('ลบ Link แล้ว', 'Link deleted'))
    } catch { addToast('error', L('เกิดข้อผิดพลาด', 'Something went wrong')) }
  }

  function toggleExpand(key: string) {
    setExpandedKey(prev => prev === key ? null : key)
  }

  // Kanban columns wrapper for project sections
  function PdColumns<T>({ cols, items, keyOf, render }: { cols: { key: string; label: string; color?: string }[]; items: T[]; keyOf: (i: T) => string; render: (i: T) => React.ReactNode }) {
    return (
      <div className="flex gap-3 overflow-x-auto pb-2">
        {cols.map(col => {
          const list = items.filter(i => keyOf(i) === col.key)
          return (
            <div key={col.key} className="flex-shrink-0 w-72">
              <div className="flex items-center gap-2 mb-2 px-1">
                <span className={`w-2 h-2 rounded-full ${col.color ?? 'bg-gray-400'}`} />
                <span className="text-xs font-semibold text-gray-600 dark:text-gray-300">{col.label}</span>
                <span className="text-xs text-gray-400">({list.length})</span>
              </div>
              <div className="space-y-3">
                {list.length === 0 ? <p className="text-xs text-gray-300 dark:text-gray-600 text-center py-6 border border-dashed border-gray-200 dark:border-gray-800 rounded-xl">—</p> : list.map(render)}
              </div>
            </div>
          )
        })}
      </div>
    )
  }

  function renderTaskCard(task: Task) {
    const color = getDueDateColor(task.DueDate, task.IsCompleted)
    const ak = `task-${task.id}`
    return (
      <div key={task.id} className={`subpanel rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 overflow-hidden ${getDueDateRowClass(color)}`}>
        <div className="flex items-start gap-2 p-3 cursor-pointer" onClick={() => toggleExpand(ak)}>
          <button onClick={(e) => { e.stopPropagation(); completeTask(task) }}
            className={`flex-shrink-0 mt-0.5 w-5 h-5 rounded border-2 flex items-center justify-center transition-colors ${task.IsCompleted ? 'bg-green-500 border-green-500' : 'border-gray-300 hover:border-primary-500'}`}>
            {task.IsCompleted && <CheckCircle2 size={12} className="text-white" />}
          </button>
          <div className="flex-1 min-w-0">
            <p className={`text-sm font-medium leading-snug ${task.IsCompleted ? 'line-through text-gray-400' : 'text-gray-900 dark:text-gray-100'}`}>{getDueDateEmoji(color)} {task.Title}</p>
            <div className="flex items-center gap-2 mt-1 text-xs text-gray-400 flex-wrap">
              {task.DueDate && <span>{formatDate(task.DueDate)}</span>}
              {task.IsAcknowledged && <span className="text-green-600 flex items-center gap-0.5"><CheckCircle2 size={10} /> {tr('tracking.ack')}</span>}
            </div>
          </div>
          {!task.IsCompleted && <TaskReminder taskId={task.id} title={task.Title} due={task.DueDate} projectName={project?.Title} />}
          <Maximize2 size={13} className="text-gray-300 dark:text-gray-600 flex-shrink-0 mt-0.5" />
        </div>
      </div>
    )
  }

  // เนื้อหาเต็มของ Task — แสดงในโมดัลกลางจอ ไม่ใช่กางในการ์ด
  // การกางในการ์ดทำให้เนื้อหายาว ๆ ถูกบีบอยู่ในคอลัมน์แคบ และดันการ์ดอื่นเลื่อนหนี
  function renderTaskDetail(task: Task) {
    const ak = `task-${task.id}`
    return (
          <div className="space-y-2">
            {task.DueDate && <p className="text-xs text-gray-500">{tr('common.dueDate')}: {formatDate(task.DueDate)}</p>}
            {task.AssignedTo && <p className="text-xs text-gray-500">{tr('pd.assignee')}: {task.AssignedTo}</p>}
            {reporterLine(task.ReporterName, task.ReporterEmail) && (
              <p className="text-xs text-amber-700 dark:text-amber-300">🙋 {L('แจ้งแทน', 'Reported on behalf of')}: {reporterLine(task.ReporterName, task.ReporterEmail)}</p>
            )}
            {task.TaskNote && (
              <div className="rounded-lg bg-gray-50 dark:bg-gray-800/50 p-3">
                <QuotedText text={restoreEmailLines(task.TaskNote)} className="text-sm leading-relaxed break-words text-gray-800 dark:text-gray-200" />
              </div>
            )}
            <div className="flex items-center gap-1 flex-wrap">
              {!task.IsAcknowledged && task.AssignedEmail === user?.email && (
                <Button size="sm" variant="outline" onClick={() => acknowledgeTask(task)}>{tr('tracking.ack')}</Button>
              )}
              <button onClick={() => pinFocusItem('Task', task)} title="Pin"
                className={`p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors ${pinnedSet.has(`Task|${task.Title}`) ? 'text-primary-600' : 'text-gray-400 hover:text-primary-600'}`}>
                <Pin size={14} />
              </button>
              {isAgent && (<>
                <button onClick={() => { setExpandedKey(null); openEditTask(task) }} title={tr('common.edit')}
                  className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-400 hover:text-primary-600 transition-colors">
                  <Edit2 size={14} />
                </button>
                <button onClick={() => { setExpandedKey(null); deleteTask(task.id) }} title={tr('assets.delete')}
                  className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800 text-red-400 hover:text-red-600 transition-colors">
                  <Trash2 size={14} />
                </button>
              </>)}
            </div>
            {/* ไฟล์แนบแสดงเลย ไม่ต้องกดเปิด — แนบได้ทุกคนที่เห็นงาน (สิทธิ์จริงคุมที่ SharePoint) */}
            <div className="border-t border-gray-100 dark:border-gray-800 pt-3"><AttachmentSection key={ak} listName="PM_Tasks" itemId={task.id} /></div>
          </div>
    )
  }

  function renderIncidentCard(inc: ProjectIncident) {
    const isResolved = ['Resolved', 'Closed', 'Done', 'Completed'].includes(inc.Status)
    return (
      <div key={inc.id} className={`subpanel rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 overflow-hidden ${isResolved ? 'opacity-60' : ''}`}>
        {/* กดการ์ดแล้วเข้าพื้นที่ทำงานของเคส — ที่นั่นคุยกัน แนบไฟล์ และปิดเคสได้ครบ */}
        <Link to={`/incidents/${inc.id}`}
          state={{ from: `/projects/${id}`, fromLabel: project?.Title }}
          className="flex items-start gap-2 p-3">
          <div className="flex-1 min-w-0">
            <p className={`text-sm font-medium leading-snug ${isResolved ? 'line-through text-gray-400 dark:text-gray-500' : 'text-gray-900 dark:text-gray-100'}`}>{inc.Title}</p>
            <div className="flex items-center gap-1.5 mt-1 flex-wrap">
              <Badge className={getStatusColor(inc.Status)}>{label(inc.Status)}</Badge>
              {/* นาฬิกา SLA — เคสที่ยังไม่ปิดต้องเห็นว่าเหลือเวลาเท่าไหร่ ไม่ใช่รู้ตอนเลยไปแล้ว */}
              {(() => {
                const info = slaInfo(inc)
                if (info.state === 'none') return null
                const meta = SLA_STATE_META[info.state]
                const urgent = info.state === 'running' && (info.hoursLeft ?? 99) < 2
                return (
                  <span title={info.due ? L(`ครบกำหนด ${info.due.toLocaleString(uiLocale())}`, `Due ${info.due.toLocaleString(uiLocale())}`) : undefined}
                    className={`text-[10px] px-1.5 py-0.5 rounded-full font-medium ${urgent ? SLA_STATE_META.overdue.cls : meta.cls}`}>
                    ⏱ {info.hoursLeft !== null ? slaCountdown(info.hoursLeft) : meta.label}
                  </span>
                )
              })()}
              {inc.IncidentDate && <span className="text-xs text-gray-400">{formatDate(inc.IncidentDate)}</span>}
            </div>
          </div>
          <Maximize2 size={13} className="text-gray-300 dark:text-gray-600 flex-shrink-0 mt-0.5" />
        </Link>
      </div>
    )
  }

  function renderNoteDetail(note: Note) {
    const ak = `note-${note.id}`
    const canEdit = user?.role === 'Admin' || note.NoteBy === user?.displayName
    return (
      <div className="space-y-3">
        <p className="text-xs text-gray-400">{note.NoteBy} • {formatDate(note.Created)}</p>
        {note.NoteText && (() => { const r = splitRich(note.NoteText); return <>{r.plain && <SmartText text={r.plain} className="text-sm text-gray-700 dark:text-gray-300" />}{r.html && <RichHtml html={r.html} />}</> })()}
        <div className="flex items-center gap-2 text-gray-400 border-t border-gray-100 dark:border-gray-800 pt-2.5">
          {canEdit && (<>
            <button onClick={() => { setExpandedKey(null); openEditNote(note) }} className="hover:text-primary-600 transition-colors"><Edit2 size={14} /></button>
            <button onClick={() => { setExpandedKey(null); deleteNote(note.id) }} className="text-red-400 hover:text-red-600 transition-colors"><Trash2 size={14} /></button>
          </>)}
        </div>
        <AttachmentSection key={ak} listName="PM_Notes" itemId={note.id} />
      </div>
    )
  }

  /**
   * รายละเอียดของสิ่งที่กำลังเปิดอยู่ — ทั้งสามชนิดใช้โมดัลใบเดียวกัน
   * ยึด id ไม่ใช่ตัว object เพราะข้อมูลถูกโหลดใหม่ได้ระหว่างเปิดอยู่
   */
  function openedDetail(): { title: string; body: React.ReactNode } | null {
    if (!expandedKey) return null
    const [kind, rawId] = expandedKey.split('-')
    const id = Number(rawId)
    if (kind === 'task') {
      const t = tasks.find(x => x.id === id)
      return t ? { title: t.Title, body: renderTaskDetail(t) } : null
    }
    if (kind === 'note') {
      const n = notes.find(x => x.id === id)
      return n ? { title: n.Title || tr('pd.untitled'), body: renderNoteDetail(n) } : null
    }
    return null
  }

  const PD_INCIDENT_COLS = [
    { key: 'Critical', label: 'Critical', color: 'bg-red-600' },
    { key: 'High', label: 'High', color: 'bg-orange-500' },
    { key: 'Medium', label: 'Medium', color: 'bg-amber-500' },
    { key: 'Low', label: 'Low', color: 'bg-green-500' },
  ]

  async function pinFocusItem(type: 'Task' | 'Incident', item: Task | ProjectIncident) {
    if (!user || !project) return
    try {
      // Incident มีหน้าของตัวเองแล้ว → เก็บ id ของเคส · Task ยังไม่มี → เก็บ id โครงการ
      const refId = type === 'Incident' ? String(item.id) : String(project.id)
      await spCreate('HD_Focus', {
        Title: item.Title,
        RefID: refId,
        FocusType: type,
        FocusedBy: user.displayName,
        FocusedEmail: user.email,
        DueDate: type === 'Task' ? (item as Task).DueDate ?? null : null,
        Status: type === 'Task'
          ? ((item as Task).IsCompleted ? 'Completed' : 'Active')
          : (item as ProjectIncident).Status,
      })
      setFocusItems(prev => [...prev, {
        id: Date.now(), Title: item.Title, RefID: refId,
        FocusType: type as FocusItem['FocusType'],
        FocusedBy: user.displayName, FocusedEmail: user.email,
        Status: '', DueDate: undefined,
      }])
      addToast('success', L('Pin ไว้ใน Focus Items แล้ว', 'Pinned to Focus Items'))
    } catch { addToast('error', L('ไม่สามารถ Pin ได้', 'Could not pin')) }
  }

  const pinnedSet = new Set(focusItems.map(f => `${f.FocusType}|${f.Title}`))

  // Pin/unpin ตัวโครงการเอง — เลือกปลายทางได้ (Focus หรือ Navigator)
  const pinnedFocus = focusItems.find(f => f.FocusType === 'Project' && String(f.RefID) === String(project?.id) && f.PinTarget !== 'Navigator')
  const pinnedNav = focusItems.find(f => f.FocusType === 'Project' && String(f.RefID) === String(project?.id) && f.PinTarget === 'Navigator')
  async function togglePinProject(target: 'Focus' | 'Navigator') {
    if (!user || !project) return
    const existing = target === 'Navigator' ? pinnedNav : pinnedFocus
    try {
      if (existing) {
        await spDelete('HD_Focus', existing.id)
        setFocusItems(prev => prev.filter(f => f.id !== existing.id))
        addToast('success', L(`เอาออกจาก ${target} แล้ว`, `Removed from ${target}`))
      } else {
        const res = await spCreate('HD_Focus', {
          Title: project.Title, RefID: String(project.id), FocusType: 'Project',
          FocusedBy: user.displayName, FocusedEmail: user.email, Status: project.Status, PinTarget: target,
        })
        setFocusItems(prev => [...prev, {
          id: res.id, Title: project.Title, RefID: String(project.id),
          FocusType: 'Project', FocusedBy: user.displayName, FocusedEmail: user.email, Status: project.Status, PinTarget: target,
        }])
        addToast('success', target === 'Navigator' ? L('Pin ไว้ที่เมนูซ้าย (Navigator) แล้ว', 'Pinned to the sidebar (Navigator)') : L('Pin ไว้ที่ Focus แล้ว', 'Pinned to Focus'))
      }
    } catch { addToast('error', L('เกิดข้อผิดพลาด', 'Something went wrong')) }
  }
  const [pinMenuOpen, setPinMenuOpen] = useState(false)

  const sortedTasks = [...tasks].sort((a, b) => {
    const order: Record<string, number> = { red: 0, orange: 1, yellow: 2, normal: 3, gray: 4 }
    return (order[getDueDateColor(a.DueDate, a.IsCompleted)] ?? 3) - (order[getDueDateColor(b.DueDate, b.IsCompleted)] ?? 3)
  })

  // ── งานค้าง (ปักไว้เหนือแท็บ) ──
  // Task ที่ยังไม่เสร็จ เรียงเลยกำหนดขึ้นก่อน แล้วค่อยตามวันครบกำหนด
  // ตัวที่ไม่ได้ตั้ง due date ไปท้ายสุด — ไม่ใช่หายไป เพราะมันก็ยังค้างอยู่
  const openTasks = sortedTasks.filter(t => !t.IsCompleted)
  const overdueTasks = openTasks.filter(t => getDueDateColor(t.DueDate, false) === 'red')
  const SEV_ORDER: Record<string, number> = { Critical: 0, High: 1, Medium: 2, Low: 3 }
  // เรียงตามเวลาที่เหลือของ SLA ก่อน (เลยกำหนดขึ้นบนสุด) แล้วค่อยตามความรุนแรง
  // เคสที่ไม่ได้กำหนด SLA ไปต่อท้ายของที่มีนาฬิกาเดินอยู่ แต่ยังเรียงตามความรุนแรงกันเอง
  const openIncidents = incidents
    .filter(i => i.Status !== 'Resolved')
    .sort((a, b) => {
      const la = slaInfo(a).hoursLeft, lb = slaInfo(b).hoursLeft
      if (la !== null && lb !== null) return la - lb
      if (la !== null) return -1
      if (lb !== null) return 1
      return (SEV_ORDER[a.Severity] ?? 9) - (SEV_ORDER[b.Severity] ?? 9)
    })
  const criticalOpen = openIncidents.filter(i => i.Severity === 'Critical')

  const ic = 'w-full px-3 py-2 text-sm border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 focus:outline-none focus:ring-2 focus:ring-primary-500'
  const lc = 'block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1'
  const pf = (key: keyof typeof EMPTY_PROJECT_FORM, val: string) =>
    setProjectForm(f => ({ ...f, [key]: val }))

  if (loading || !membersLoaded) return <div className="p-6"><Skeleton className="h-64" /></div>
  if (!project) return <div className="p-6 text-gray-400">{tr('pd.notFound')}</div>

  // ── ไม่ใช่ Admin/Boss/ผู้สร้าง/สมาชิก → มองเห็นแค่ชื่อ + วิธีขอสิทธิ์ ──
  if (!canView) {
    return (
      <div>
        {!hud && <Header title={project.Title} backTo="/projects" backLabel={tr('pd.backLabel')} />}
        <div className="p-6 flex justify-center">
          <Card className="max-w-md w-full text-center py-10">
            <Lock size={36} className="mx-auto text-gray-300 dark:text-gray-600 mb-4" />
            <h2 className="text-base font-semibold text-gray-800 dark:text-gray-100 mb-1">{project.Title}</h2>
            {project.Company && <p className="text-sm text-gray-500 mb-4">{project.Company}</p>}
            <p className="text-sm text-gray-500">{L('โปรเจกต์นี้เปิดให้เฉพาะสมาชิกที่ถูกเชิญ', 'This project is open to invited members only')}</p>
            <p className="text-xs text-gray-400 mt-2">{L('ติดต่อผู้สร้างโปรเจกต์เพื่อขอเข้าร่วมทีม', 'Contact the project creator to request access')}</p>
          </Card>
        </div>
      </div>
    )
  }

  const projectEndDate = projectForm.daysCount && Number(projectForm.daysCount) > 0 && projectForm.startDate
    ? (() => { const d = new Date(projectForm.startDate); d.setDate(d.getDate() + Number(projectForm.daysCount)); return d.toISOString().slice(0, 10) })()
    : null

  return (
    <div className={project.AccentColor ? 'proj-accent' : undefined} style={accentStyle(project.AccentColor)}>
      {!hud && <Header title={project.Title} backTo="/projects" backLabel={tr('pd.backLabel')} />}
      <div className={hud ? 'space-y-4' : 'p-4 md:p-6 space-y-5'}>
        {(!hud || hudTab === 'overview') && <>

        {/* Info Card */}
        <Card>
          <div className="flex items-start justify-between mb-4">
            <div className="flex-1 min-w-0 mr-3">
              <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100 flex items-center gap-2">
                <ProjectIcon project={project} size={36} />
                <span className="min-w-0">{project.Title}</span>
              </h2>
              {project.Company && <p className="text-sm text-gray-500 mt-1">{project.Company}</p>}
              {/* ผู้สร้างโครงการ */}
              <p className="flex items-center gap-1.5 text-xs text-gray-400 mt-1.5">
                <span className="w-5 h-5 rounded-full bg-primary-100 dark:bg-primary-900/40 text-primary-700 dark:text-primary-300 flex items-center justify-center text-[9px] font-bold flex-shrink-0">
                  {(project.Author?.Title || project.CreatedByEmail || '—').charAt(0).toUpperCase()}
                </span>
                {L('สร้างโดย', 'Created by')} {project.Author?.Title || project.CreatedByEmail || '—'}
              </p>
            </div>
            <div className="flex items-center gap-2 flex-shrink-0">
              <Badge className={getStatusColor(project.Status)}>{label(project.Status)}</Badge>
              <div className="relative">
                <button onClick={() => setPinMenuOpen(o => !o)} title={tr('pd.pinProject')}
                  className={`p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors ${(pinnedFocus || pinnedNav) ? 'text-primary-600' : 'text-gray-400 hover:text-primary-600'}`}>
                  <Pin size={14} className={(pinnedFocus || pinnedNav) ? 'fill-current' : ''} />
                </button>
                {pinMenuOpen && (
                  <>
                    <div className="fixed inset-0 z-30" onClick={() => setPinMenuOpen(false)} />
                    <div className="absolute right-0 mt-1 w-52 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-lg shadow-xl z-40 py-1 text-sm">
                      <p className="px-3 py-1 text-[10px] uppercase tracking-wide text-gray-400">{tr('pd.pinTo')}</p>
                      <button onClick={() => togglePinProject('Focus')}
                        className="w-full flex items-center justify-between gap-2 px-3 py-2 hover:bg-gray-50 dark:hover:bg-gray-800">
                        <span>{tr('pd.pinFocus')}</span>
                        {pinnedFocus && <span className="text-xs text-primary-600">✓</span>}
                      </button>
                      <button onClick={() => togglePinProject('Navigator')}
                        className="w-full flex items-center justify-between gap-2 px-3 py-2 hover:bg-gray-50 dark:hover:bg-gray-800">
                        <span>{tr('pd.pinNav')}</span>
                        {pinnedNav && <span className="text-xs text-primary-600">✓</span>}
                      </button>
                    </div>
                  </>
                )}
              </div>
              {canEditProject && (
                <button onClick={openEditProject} title={tr('pd.editProject')}
                  className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-400 hover:text-primary-600 transition-colors">
                  <Edit2 size={14} />
                </button>
              )}
              {canDeleteProject && (
                <button onClick={handleDeleteProject} disabled={deletingProject} title={L('ลบโครงการ', 'Delete project')}
                  className="p-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20 text-gray-400 hover:text-red-500 transition-colors disabled:opacity-40">
                  <Trash2 size={14} />
                </button>
              )}
              <button onClick={() => setInfoOpen(o => !o)} title={infoOpen ? tr('pd.hideDetail') : tr('pd.showDetail')}
                className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-400 hover:text-primary-600 transition-colors">
                <ChevronDown size={16} className={`transition-transform ${infoOpen ? 'rotate-180' : ''}`} />
              </button>
            </div>
          </div>
          {infoOpen && (<>
          <div className="mb-4">
            <div className="flex justify-between text-xs text-gray-500 mb-1.5">
              <span>{tr('pd.progress')}</span><span className="font-medium">{project.Progress ?? 0}%</span>
            </div>
            <div className="w-full bg-gray-100 dark:bg-gray-800 rounded-full h-2">
              <div className="bg-primary-600 h-2 rounded-full transition-all" style={{ width: `${project.Progress ?? 0}%` }} />
            </div>
          </div>
          {board && (
            <div className="mb-4">
              {board.boardUrl
                ? <a href={board.boardUrl} target="_blank" rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-300 hover:bg-violet-200 dark:hover:bg-violet-900/50 transition-colors">
                    🗂 {tr('board.label')} {board.progress}%{board.openCards > 0 ? ` · ${tr('board.open')} ${board.openCards}` : ''} <ExternalLink size={11} />
                  </a>
                : <span className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-300">
                    🗂 {tr('board.label')} {board.progress}%{board.openCards > 0 ? ` · ${tr('board.open')} ${board.openCards}` : ''}
                  </span>}
            </div>
          )}
          <div className="grid grid-cols-2 gap-4 text-sm">
            <div><span className="text-gray-400 text-xs">{tr('pd.start')}</span><p>{formatDate(project.StartDate)}</p></div>
            <div><span className="text-gray-400 text-xs">{tr('pd.end')}</span><p>{formatDate(project.EndDate)}</p></div>
          </div>
          {project.ProjectGroup && (
            <span className="inline-block mt-3 text-xs bg-gray-100 dark:bg-gray-800 text-gray-500 px-2 py-0.5 rounded">
              {project.ProjectGroup}
            </span>
          )}
          {project.Comment && (
            <SmartText text={project.Comment} className="mt-3 text-sm text-gray-600 dark:text-gray-400" />
          )}

          {/* Secure Note */}
          <div className="mt-4 pt-4 border-t border-gray-100 dark:border-gray-800">
            <div className="flex items-center gap-2 mb-2">
              <Lock size={14} className="text-gray-400" />
              <span className="text-xs font-medium text-gray-500">{L('บันทึกลับ', 'Secure Note')}</span>
              {canSeeSecure && project.SecureNote && (
                <button onClick={() => setShowSecure(s => !s)} className="ml-auto">
                  {showSecure ? <EyeOff size={14} className="text-gray-400" /> : <Eye size={14} className="text-gray-400" />}
                </button>
              )}
            </div>
            {canSeeSecure
              ? showSecure
                ? <pre className="text-xs bg-gray-50 dark:bg-gray-800 p-3 rounded-lg font-mono text-gray-700 dark:text-gray-300 whitespace-pre-wrap">{project.SecureNote || tr('pd.empty')}</pre>
                : <p className="text-xs text-gray-400 italic">{project.SecureNote ? tr('pd.clickToView') : tr('pd.empty')}</p>
              : <p className="text-xs text-gray-400 flex items-center gap-1"><Lock size={12} /> {tr('pd.secret')}</p>
            }
          </div>
          </>)}
        </Card>

        {/* ── Team Members (สิทธิ์เข้าดูโปรเจกต์) ── */}
        <Card>
          <h3 className="text-sm font-semibold mb-3 flex items-center gap-2">
            <UserPlus size={15} className="text-primary-600" /> {tr('ticket.team')}
          </h3>
          {members.length > 0 && (
            <div className="flex flex-wrap gap-2 mb-3">
              {members.map(m => (
                <div key={m.id} className="flex items-center gap-1.5 bg-gray-100 dark:bg-gray-800 rounded-full pl-1 pr-2 py-1">
                  <div className="w-6 h-6 rounded-full bg-primary-600 flex items-center justify-center text-white text-xs font-bold flex-shrink-0">
                    {m.Title.charAt(0).toUpperCase()}
                  </div>
                  <span className="text-xs font-medium text-gray-700 dark:text-gray-300">{m.Title}</span>
                  {canManageTeam && (
                    <button onClick={() => removeMember(m)}
                      className="text-gray-400 hover:text-red-500 transition-colors ml-0.5">
                      <X size={12} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
          {canManageTeam && (
            <div className="flex gap-2">
              <SearchSelect
                options={agentOptions.filter(o => !members.some(m => m.AgentEmail === o.value) && o.value !== project.CreatedByEmail)}
                value={inviteEmail}
                onChange={setInviteEmail}
                placeholder={tr('ticket.searchAgentAdd')}
                emptyLabel={tr('ticket.selectAgent')}
                className="flex-1"
              />
              <Button size="sm" onClick={inviteMember} disabled={inviting || !inviteEmail}>
                {inviting ? '...' : '+ Invite'}
              </Button>
            </div>
          )}
          {members.length === 0 && !canManageTeam && (
            <p className="text-sm text-gray-400">{tr('ticket.noMembers')}</p>
          )}
        </Card>

        {/* ── งานค้าง — ปักไว้เหนือแท็บ เข้ามาปุ๊บเห็นเลยว่ามีอะไรค้าง ไม่ต้องไล่เปิดแท็บ ── */}
        {(openTasks.length > 0 || openIncidents.length > 0) && (
          <Card className={overdueTasks.length > 0 || criticalOpen.length > 0 ? '!border-red-200 dark:!border-red-900/40' : ''}>
            <button onClick={() => setPinOpen(o => { localStorage.setItem('pdPinOpen', o ? '0' : '1'); return !o })}
              className="w-full flex items-center gap-2 text-left">
              <Pin size={15} className="text-primary-600 flex-shrink-0" />
              <h3 className="text-sm font-semibold">{tr('pd.openWork')}</h3>
              <div className="flex items-center gap-1.5 flex-wrap">
                {openTasks.length > 0 && (
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400">
                    Task {openTasks.length}
                  </span>
                )}
                {overdueTasks.length > 0 && (
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400">
                    {tr('pd.overdue')} {overdueTasks.length}
                  </span>
                )}
                {openIncidents.length > 0 && (
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400">
                    Incident {openIncidents.length}
                  </span>
                )}
              </div>
              {pinOpen ? <ChevronUp size={15} className="ml-auto text-gray-400" /> : <ChevronDown size={15} className="ml-auto text-gray-400" />}
            </button>

            {pinOpen && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mt-3">
                {/* Task ที่ยังไม่เสร็จ — ติ๊กปิดได้จากตรงนี้เลย ไม่ต้องเข้าแท็บ */}
                <div>
                  <p className="text-[11px] uppercase tracking-wide text-gray-400 mb-1.5">
                    {tr('pd.openTasks')} ({openTasks.length})
                  </p>
                  {openTasks.length === 0 ? (
                    <p className="text-xs text-gray-400 py-2">{tr('pd.allTasksDone')}</p>
                  ) : (
                    <div className="max-h-56 overflow-y-auto pr-1 space-y-1">
                      {openTasks.map(t => {
                        const color = getDueDateColor(t.DueDate, false)
                        return (
                          <div key={t.id}
                            className={`flex items-center gap-2 p-1.5 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors ${color === 'red' ? 'bg-red-50/60 dark:bg-red-900/10' : ''}`}>
                            <button onClick={() => completeTask(t)} title={tr('pd.markDone')}
                              className="w-4 h-4 rounded border border-gray-300 dark:border-gray-600 hover:border-primary-500 hover:bg-primary-50 dark:hover:bg-primary-900/20 flex-shrink-0 transition-colors" />
                            <button onClick={() => setTab('tasks')} className="flex-1 min-w-0 text-left">
                              <span className="block text-xs text-gray-800 dark:text-gray-200 truncate">
                                {getDueDateEmoji(color)} {t.Title}
                              </span>
                              {t.DueDate && (
                                <span className={`block text-[10px] ${color === 'red' ? 'text-red-500 font-medium' : 'text-gray-400'}`}>
                                  {formatDate(t.DueDate)}
                                  {color === 'red' && ` · ${tr('pd.lateBy')} ${Math.abs(daysUntil(t.DueDate))} ${tr('pd.days')}`}
                                </span>
                              )}
                            </button>
                            {t.AssignedTo && <span className="text-[10px] text-gray-400 truncate max-w-[70px] flex-shrink-0">{t.AssignedTo}</span>}
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>

                {/* Incident ที่ยังไม่ Resolved — เรียงตามความรุนแรง */}
                <div>
                  <p className="text-[11px] uppercase tracking-wide text-gray-400 mb-1.5">
                    {tr('pd.openIncidents')} ({openIncidents.length})
                  </p>
                  {openIncidents.length === 0 ? (
                    <p className="text-xs text-gray-400 py-2">{tr('pd.noOpenIncident')}</p>
                  ) : (
                    <div className="max-h-56 overflow-y-auto pr-1 space-y-1">
                      {openIncidents.map(i => (
                        <Link key={i.id} to={`/incidents/${i.id}`}
                          state={{ from: `/projects/${id}`, fromLabel: project?.Title }}
                          className={`w-full flex items-center gap-2 p-1.5 rounded-lg text-left hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors ${i.Severity === 'Critical' ? 'bg-red-50/60 dark:bg-red-900/10' : ''}`}>
                          <AlertTriangle size={12} className={`flex-shrink-0 ${i.Severity === 'Critical' ? 'text-red-500' : i.Severity === 'High' ? 'text-orange-500' : 'text-gray-400'}`} />
                          <span className="flex-1 min-w-0">
                            <span className="block text-xs text-gray-800 dark:text-gray-200 truncate">{i.Title}</span>
                            <span className="block text-[10px] text-gray-400 truncate">{i.AssignedTo || tr('pd.unassigned')}</span>
                          </span>
                          {/* นาฬิกา SLA — สิ่งแรกที่ควรเห็นในกล่องงานค้าง */}
                          {(() => {
                            const info = slaInfo(i)
                            if (info.hoursLeft === null) return null
                            const late = info.state === 'overdue'
                            return (
                              <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-medium flex-shrink-0 ${
                                late || info.hoursLeft < 2 ? SLA_STATE_META.overdue.cls : SLA_STATE_META.running.cls}`}>
                                ⏱ {slaCountdown(info.hoursLeft)}
                              </span>
                            )
                          })()}
                          <Badge className={`${getSeverityColor(i.Severity)} !text-[10px] !px-1.5 !py-0 flex-shrink-0`}>{label(i.Severity)}</Badge>
                          <Badge className={`${getStatusColor(i.Status)} !text-[10px] !px-1.5 !py-0 flex-shrink-0`}>{label(i.Status)}</Badge>
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </Card>
        )}

        </>}

        {/* งานอยู่ซ้าย คอมเมนต์อยู่ขวาแบ่งครึ่ง — คุยกันไปพร้อมกับดูงานได้ ไม่ต้องสลับแท็บ
            จอแคบกว่า lg ให้เรียงลงล่างแทน ไม่งั้นสองคอลัมน์แคบจนอ่านไม่ได้ทั้งคู่ */}
        <div className={hud ? '' : 'grid grid-cols-1 lg:grid-cols-2 gap-4 items-start'}>
          <div className={`space-y-4 min-w-0 ${hud && (hudTab === 'overview' || hudTab === 'comments') ? 'hidden' : ''}`}>

        {/* Tabs */}
        {!hud && <div className="flex gap-1 bg-gray-100 dark:bg-gray-800 rounded-xl p-1 w-fit flex-wrap">
          {(['tasks', 'tickets', 'notes', 'incidents', 'links', 'refs', 'monitor', 'assets', 'files', 'customers', 'roles'] as const).map(t => (
            <button key={t} onClick={() => setTab(t)}
              className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-colors ${tab === t ? 'bg-white dark:bg-gray-900 shadow text-gray-900 dark:text-gray-100' : 'text-gray-500'}`}>
              {t === 'tasks' ? `Tasks (${tasks.length})` : t === 'tickets' ? `🎫 Tickets (${tickets.length})` : t === 'notes' ? `Notes (${notes.length})` : t === 'incidents' ? `Incidents (${incidents.length})` : t === 'links' ? `Links (${links.filter(l => l.LinkType !== 'Dashboard').length})` : t === 'refs' ? L(`📚 อ้างอิง (${refCount})`, `📚 References (${refCount})`) : t === 'monitor' ? `📡 Monitor (${links.filter(l => l.LinkType === 'Dashboard').length})` : t === 'assets' ? `${tr('pd.devices')} (${linkedAssets.length})` : t === 'customers' ? L('👥 ลูกค้า', '👥 Customers') : t === 'roles' ? L(`🎭 บทบาท (${members.length})`, `🎭 Roles (${members.length})`) : tr('ticket.attachments')}
            </button>
          ))}
        </div>}

        {/* ── Tasks ── */}
        {tabNow === 'tasks' && (
          <div className="space-y-3">
            {isAgent && (
              <Button size="sm" onClick={openAddTask}><Plus size={14} /> {tr('pd.addTask')}</Button>
            )}
            {sortedTasks.length === 0
              ? <p className="text-center text-sm text-gray-400 py-10">{tr('pd.noTask')}</p>
              : <div className="grid grid-cols-1 lg:grid-cols-[1fr_240px] gap-4 items-start">
                  {sortedTasks.some(t => !t.IsCompleted)
                    ? <div className="space-y-2">{sortedTasks.filter(t => !t.IsCompleted).map(t => renderTaskCard(t))}</div>
                    : <p className="text-center text-sm text-gray-400 py-10">{tr('pd.noTask')} 🎉</p>}
                  <DoneRail items={sortedTasks.filter(t => t.IsCompleted).map(t => ({
                    key: t.id, onOpen: () => toggleExpand(`task-${t.id}`), title: t.Title,
                    code: t.AssignedTo || undefined, date: t.DueDate ? formatDate(t.DueDate) : undefined }))} />
                </div>
            }
          </div>
        )}

        {/* ── Notes ── */}
        {tabNow === 'notes' && (
          <div className="space-y-3">
            <Button size="sm" onClick={openAddNote}><Plus size={14} /> {tr('pd.addNote')}</Button>
            {notes.length === 0
              ? <p className="text-sm text-gray-400 text-center py-8">{tr('pd.noNote')}</p>
              : <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {notes.map(note => {
                    const ak = `note-${note.id}`
                    return (
                      <div key={note.id} className="subpanel rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 overflow-hidden">
                        <div className="flex items-start gap-2 p-3 cursor-pointer" onClick={() => toggleExpand(ak)}>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-semibold text-gray-900 dark:text-gray-100 truncate">{note.Title || tr('pd.untitled')}</p>
                            {note.NoteText && <p className="text-xs text-gray-400 truncate mt-0.5">{plainSnippet(note.NoteText, 120)}</p>}
                            <p className="text-xs text-gray-400 mt-1">{note.NoteBy} • {formatDate(note.Created)}</p>
                          </div>
                          <Maximize2 size={13} className="text-gray-300 dark:text-gray-600 flex-shrink-0 mt-0.5" />
                        </div>
                      </div>
                    )
                  })}
                </div>
            }
          </div>
        )}

        {/* ── Incidents ── */}

        {tabNow === 'incidents' && (
          <div className="space-y-3">
            <Button size="sm" variant="outline" onClick={openAddIncident}><Plus size={14} /> {tr('pd.reportIncident')}</Button>
            {incidents.length === 0
              ? <p className="text-center text-sm text-gray-400 py-10">{tr('pd.noIncident')}</p>
              : <div className="grid grid-cols-1 lg:grid-cols-[1fr_240px] gap-4 items-start">
                  <PdColumns cols={PD_INCIDENT_COLS} items={incidents.filter(i => i.Status !== 'Resolved')} keyOf={i => i.Severity} render={i => renderIncidentCard(i)} />
                  <DoneRail items={incidents.filter(i => i.Status === 'Resolved').map(i => ({
                    key: i.id, to: `/incidents/${i.id}`, state: { from: `/projects/${id}`, fromLabel: project.Title },
                    title: i.Title, status: i.Status, date: i.ResolvedDate ? formatDate(i.ResolvedDate) : undefined }))} />
                </div>
            }
          </div>
        )}

        {/* ── Links ── */}
        {tabNow === 'links' && (
          <div className="space-y-3">
            <Button size="sm" onClick={openAddLink}><Plus size={14} /> {tr('pd.addLink')}</Button>
            {links.filter(l => l.LinkType !== 'Dashboard').length === 0
              ? <p className="text-center text-sm text-gray-400 py-10">{tr('pd.noLink')}</p>
              : <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {links.filter(l => l.LinkType !== 'Dashboard').map(link => (
                    <div key={link.id} className="flex items-start gap-2 p-4 subpanel rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 hover:shadow-md transition-shadow">
                      <LinkIcon size={15} className="text-gray-400 flex-shrink-0 mt-0.5" />
                      <div className="flex-1 min-w-0">
                        <a href={resolveUrl(link.URL)} target="_blank" rel="noopener noreferrer"
                          className="text-sm font-medium text-primary-600 hover:underline flex items-center gap-1">
                          <span className="truncate">{link.Title || resolveUrl(link.URL)}</span>
                          <ExternalLink size={11} className="flex-shrink-0" />
                        </a>
                        {link.LinkNote && <p className="text-xs text-gray-400 mt-0.5">{link.LinkNote}</p>}
                        {link.LinkType && <Badge className="bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400 mt-1.5">{link.LinkType}</Badge>}
                      </div>
                      <div className="flex items-center gap-1 flex-shrink-0">
                        <button onClick={() => openEditLink(link)} title={tr('common.edit')}
                          className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-400 hover:text-primary-600 transition-colors">
                          <Edit2 size={13} />
                        </button>
                        {isBossAdmin && (
                          <button onClick={() => deleteLink(link.id)} title={tr('assets.delete')}
                            className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800 text-red-400 hover:text-red-600 transition-colors">
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
            }
          </div>
        )}

        {/* ── Ticket ของโครงการนี้ ── */}
        {/* Ticket = "ขอให้ทำบางอย่าง" ต่างจาก Incident ที่เป็นปัญหาต้องแก้เร่งด่วน
            จึงไม่มี SLA ที่นี่ — SLA วัดที่ Incident อย่างเดียว */}
        {tabNow === 'tickets' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Link to={`/submit?project=${id}`}>
                <Button size="sm"><Plus size={14} /> {tr('pd.newTicket')}</Button>
              </Link>
              <p className="text-[11px] text-gray-400">
                {tr('pd.ticketHint')}
              </p>
            </div>
            {tickets.length === 0 ? (
              <p className="text-center text-sm text-gray-400 py-10">{tr('pd.noTicket')}</p>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-[1fr_240px] gap-4 items-start">
              {tickets.every(t => ['Resolved', 'Closed'].includes(t.Status))
                ? <p className="text-center text-sm text-gray-400 py-10">{L('ไม่มี Ticket ค้าง', 'No open Tickets')} 🎉</p>
                : <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                {tickets.filter(t => !['Resolved', 'Closed'].includes(t.Status)).map(t => {
                  const color = getDueDateColor(t.DueDate, ['Resolved', 'Closed'].includes(t.Status))
                  return (
                    <Link key={t.id} to={`/tickets/${t.id}`}
                      state={{ from: `/projects/${id}`, fromLabel: project.Title }}
                      className={`subpanel rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-3 hover:shadow-md transition-shadow ${getDueDateRowClass(color)}`}>
                      <div className="flex items-start gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="text-[11px] text-gray-400">{t.TicketNumber}</p>
                          <p className="text-sm font-medium text-gray-900 dark:text-gray-100 truncate">{t.Title}</p>
                        </div>
                        <Badge className={getPriorityColor(t.Priority)}>{label(t.Priority)}</Badge>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-2">
                        <Badge className={getStatusColor(t.Status)}>{label(t.Status)}</Badge>
                        {t.DueDate && (
                          <span className={`text-[11px] ${color === 'red' ? 'text-red-500 font-medium' : 'text-gray-400'}`}>
                            {getDueDateEmoji(color)} {formatDate(t.DueDate)}
                          </span>
                        )}
                        {t.AssignedToName && <span className="text-[11px] text-gray-400 truncate">· {t.AssignedToName}</span>}
                      </div>
                    </Link>
                  )
                })}
              </div>}
                <DoneRail items={tickets.filter(t => ['Resolved', 'Closed'].includes(t.Status)).map(t => ({
                  key: t.id, to: `/tickets/${t.id}`, state: { from: `/projects/${id}`, fromLabel: project.Title },
                  code: t.TicketNumber, title: t.Title, status: t.Status }))} />
              </div>
            )}
          </div>
        )}

        {/* ── แหล่งอ้างอิงความรู้ (PM_References) ── */}
        {tabNow === 'refs' && (
          <ReferencesPanel
            projectId={Number(id)}
            canEdit={isAgent}
            onCount={setRefCount}
          />
        )}

        {/* ── Monitor (dashboard ที่ผูกกับโปรเจกต์ — PM_Links LinkType='Dashboard') ── */}
        {tabNow === 'monitor' && (() => {
          const dashes = links.filter(l => l.LinkType === 'Dashboard')
          return (
            <div className="space-y-3">
              <div className="flex items-center gap-2 flex-wrap">
                <Button size="sm" onClick={() => { openAddLink(); setLinkForm(f => ({ ...f, linkType: 'Dashboard' })) }}>
                  <Plus size={14} /> {tr('pd.addDashboard')}
                </Button>
                <p className="text-xs text-gray-400">{tr('mon.vpnHint')}</p>
                <p className="text-xs text-gray-400 hidden md:block">· {tr('mon.dragHint')}</p>
              </div>
              {dashes.length === 0
                ? <p className="text-center text-sm text-gray-400 py-10">{tr('pd.noDashboard')}</p>
                : <Suspense fallback={<p className="text-sm text-gray-400">{tr('comp.loading')}</p>}>
                    <ProjectMonitor
                      projectId={project.id}
                      tiles={dashes.map(l => ({ id: l.id, name: l.Title || resolveUrl(l.URL), url: resolveUrl(l.URL) })).filter(t => t.url)}
                      onEdit={(lid) => { const lnk = links.find(x => x.id === lid); if (lnk) openEditLink(lnk) }}
                    />
                  </Suspense>
              }
            </div>
          )
        })()}

        {/* ── Assets (linked IT_Assets) ── */}
        {/* ── Files (project-level attachments) ── */}
        {/* บทบาทของทีม — ใช้คนที่ถูก invite อยู่แล้ว กำหนดว่าใครทำหน้าที่อะไร */}
        {tabNow === 'roles' && (
          <RolePanel projectId={project.id} members={members} canEdit={canManageTeam}
            ownerEmail={project.CreatedByEmail || project.Author?.EMail}
            ownerName={project.Author?.Title || project.CreatedByEmail}
            onSaved={loadMembers} />
        )}

        {/* กลุ่มลูกค้า — ตั้งที่นี่ แล้วเลือกทั้งชุดได้ตอนสร้าง Ticket/Task */}
        {tabNow === 'customers' && (
          <CustomerPanel projectId={project.id} projectTitle={project.Title} canEdit={isAgent} />
        )}

        {tabNow === 'files' && (
          <Card>
            <AttachmentSection listName="PM_Projects" itemId={project.id} />
          </Card>
        )}

        {tabNow === 'assets' && hud && showInv && (
          <VmInventory projectAssetIds={new Set(linkedAssets.map(la => la.AssetID))} onClose={() => setShowInv(false)} />
        )}
        {tabNow === 'assets' && !(hud && showInv) && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
            {isAgent && (
              <Button size="sm" onClick={() => { setAssetSearch(''); setShowAssetPicker(true) }}><Plus size={14} /> {tr('pd.addDevice')}</Button>
            )}
            {hud && (
              <Button size="sm" variant="outline" onClick={() => setShowInv(true)}><Monitor size={14} /> {L('เปิดดู Inventory ที่นี่', 'View Inventory here')}</Button>
            )}
            </div>
            {linkedAssets.length === 0
              ? <p className="text-center text-sm text-gray-400 py-10">{tr('pd.noLinkedDevice')}</p>
              : <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {linkedAssets.map(la => {
                    const asset = allAssets.find(a => a.id === la.AssetID)
                    return (
                      <div key={la.id} className="flex items-start gap-2 p-4 subpanel rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 hover:shadow-md transition-shadow">
                        <Monitor size={16} className="text-primary-600 flex-shrink-0 mt-0.5" />
                        <button onClick={() => asset && setViewAsset(asset)} className="flex-1 min-w-0 text-left">
                          <p className="text-sm font-medium text-gray-900 dark:text-gray-100 hover:text-primary-600 leading-snug">{asset?.Title || la.AssetTitle}</p>
                          {(asset?.AssetCode || la.AssetCode) && <p className="text-xs text-gray-400 font-mono">{asset?.AssetCode || la.AssetCode}</p>}
                          {asset && <Badge className="bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400 mt-1.5">{asset.Category}</Badge>}
                          {!asset && <p className="text-xs text-amber-500 mt-1">{tr('pd.deviceRemoved')}</p>}
                        </button>
                        {isAgent && (
                          <button onClick={() => unlinkAsset(la)} title={tr('pd.remove')}
                            className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800 text-red-400 hover:text-red-600 transition-colors flex-shrink-0">
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    )
                  })}
                </div>
            }
          </div>
        )}

          </div>

          {/* คอมเมนต์ — ติดหนึบไว้ด้านบนตอนเลื่อนดูงานยาว ๆ */}
          <div id="project-comments" className={hud ? (hudTab === 'comments' ? 'min-w-0' : 'hidden') : 'min-w-0 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto'}>
            {project && (
              <CommentSection
                listName="PM_Comments"
                parentField="ProjectID"
                parentId={project.id}
                titleLabel={project.Title}
                linkPath={`/projects/${id}?tab=comments`}
                mentionCandidates={agents.map(a => ({ name: a.Title, email: a.EmailText })).filter(c => c.email)}
                notifyEmails={[...new Set([project.CreatedByEmail, ...members.map(m => m.AgentEmail), ...tasks.map(t => t.AssignedEmail), ...incidents.map(i => i.AssignedEmail)].filter(Boolean) as string[])]}
              />
            )}
          </div>
        </div>
      </div>

      {/* ── รายละเอียด Task / Incident / Note — ลอยกลางจอ ── */}
      {(() => {
        const d = openedDetail()
        return (
          <Modal open={!!d} onClose={() => setExpandedKey(null)} title={d?.title ?? ''} size="lg">
            {d?.body}
          </Modal>
        )
      })()}

      {/* ── Asset Picker Modal ── */}
      <Modal open={showAssetPicker} onClose={() => setShowAssetPicker(false)} title={tr('pd.pickDevice')} size="md">
        <div className="space-y-3">
          <input value={assetSearch} onChange={e => setAssetSearch(e.target.value)}
            placeholder={tr('pd.searchDevice')} autoFocus
            className="w-full px-3 py-2 text-sm border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 focus:outline-none focus:ring-2 focus:ring-primary-500" />
          <div className="max-h-[50vh] overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2">
            {allAssets
              .filter(a => !assetSearch || a.Title.toLowerCase().includes(assetSearch.toLowerCase()) || a.AssetCode?.toLowerCase().includes(assetSearch.toLowerCase()))
              .map(a => {
                const linked = linkedAssets.some(la => la.AssetID === a.id)
                return (
                  <button key={a.id} disabled={linked} onClick={() => linkAsset(a)}
                    className={`flex items-start gap-2 p-3 rounded-lg border text-left transition-colors ${linked ? 'border-gray-100 dark:border-gray-800 opacity-50 cursor-default' : 'border-gray-200 dark:border-gray-700 hover:border-primary-400 hover:bg-primary-50 dark:hover:bg-primary-900/10'}`}>
                    <Monitor size={15} className="text-gray-400 flex-shrink-0 mt-0.5" />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-gray-900 dark:text-gray-100 truncate">{a.Title}</p>
                      <p className="text-xs text-gray-400">{a.Category}{a.AssetCode ? ` · ${a.AssetCode}` : ''}</p>
                    </div>
                    {linked && <span className="text-xs text-green-600 flex-shrink-0">{tr('pd.linked')}</span>}
                  </button>
                )
              })}
          </div>
        </div>
      </Modal>

      {/* ── View Asset Detail Modal ── */}
      <Modal open={!!viewAsset} onClose={() => setViewAsset(null)} title={viewAsset?.Title ?? ''} size="md">
        {viewAsset && (() => {
          const expiryDate = viewAsset.ExpiryDate || viewAsset.WarrantyDate
          const daysLeft = expiryDate ? daysUntil(expiryDate) : null
          const expiryColor = daysLeft === null ? '' : daysLeft < 0 ? 'text-red-500' : daysLeft <= 30 ? 'text-orange-500' : 'text-green-600 dark:text-green-400'
          // Dynamic SSL note: strip stored "เหลือ:" line, inject live calculation
          const liveNote = (() => {
            if (!viewAsset.Note) return ''
            if (!viewAsset.Note.includes('🔒 SSL Certificate') || !expiryDate) return viewAsset.Note
            const stripped = viewAsset.Note.replace(/เหลือ:.*วัน[^\n]*\n?/, '')
            const marker = 'หมดอายุ:'
            const idx = stripped.indexOf(marker)
            if (idx === -1) return stripped
            const end = stripped.indexOf('\n', idx)
            const pos = end === -1 ? stripped.length : end
            const icon = daysLeft !== null && daysLeft < 0 ? '❌' : daysLeft !== null && daysLeft <= 30 ? '⚠️' : '✅'
            return stripped.slice(0, pos) + `\nเหลือ: ${daysLeft ?? '-'} วัน ${icon}` + stripped.slice(pos)
          })()
          return (
            <div className="grid grid-cols-2 gap-3 text-sm">
              {viewAsset.AssetCode && <div><p className="text-xs text-gray-400">{tr('pd.code')}</p><p className="font-mono">{viewAsset.AssetCode}</p></div>}
              <div><p className="text-xs text-gray-400">{tr('common.category')}</p><p>{viewAsset.Category}</p></div>
              <div><p className="text-xs text-gray-400">{tr('assets.statusLabel')}</p><p>{label(viewAsset.Status)}</p></div>
              {viewAsset.IPAddress && <div><p className="text-xs text-gray-400">IP</p><p className="font-mono whitespace-pre-line">{viewAsset.IPAddress}</p></div>}
              {viewAsset.SerialNumber && <div><p className="text-xs text-gray-400">{L('ซีเรียล', 'Serial')}</p><p>{viewAsset.SerialNumber}</p></div>}
              {viewAsset.OS && <div><p className="text-xs text-gray-400">OS</p><p>{viewAsset.OS}</p></div>}
              {viewAsset.Vendor && <div><p className="text-xs text-gray-400">{L('ผู้ขาย', 'Vendor')}</p><p>{viewAsset.Vendor}</p></div>}
              {viewAsset.Spec && <div className="col-span-2"><p className="text-xs text-gray-400">{L('สเปก', 'Spec')}</p><p>{viewAsset.Spec}</p></div>}
              {viewAsset.AssignedTo && <div><p className="text-xs text-gray-400">{tr('assets.user')}</p><p>{viewAsset.AssignedTo}</p></div>}
              {viewAsset.PurchaseDate && <div><p className="text-xs text-gray-400">{tr('assets.purchaseDate')}</p><p>{formatDate(viewAsset.PurchaseDate)}</p></div>}
              {expiryDate && (
                <div>
                  <p className="text-xs text-gray-400">{viewAsset.Category === 'Certificate' ? tr('assets.sslExpiry') : tr('assets.warrantyDate')}</p>
                  <p className={expiryColor}>{formatDate(expiryDate)}{daysLeft !== null && <span className="ml-1 text-xs">({daysLeft < 0 ? tr('assets.expired') : `${daysLeft}`})</span>}</p>
                </div>
              )}
              {viewAsset.PortalID != null && (() => {
                const por = portals.find(p => p.id === viewAsset.PortalID)
                if (!por) return null
                return (
                  <div className="col-span-2">
                    <p className="text-xs text-gray-400">🌐 Portal</p>
                    {por.URL
                      ? <a href={por.URL} target="_blank" rel="noopener noreferrer" className="text-primary-600 hover:underline break-all">{por.Title}</a>
                      : <p>{por.Title}</p>}
                    {por.Username && <p className="text-gray-400 text-[11px]">{por.Username}</p>}
                  </div>
                )
              })()}
              {viewAsset.PortalURL && (
                <div className="col-span-2">
                  <p className="text-xs text-gray-400">🌐 Portal URL</p>
                  <a href={viewAsset.PortalURL} target="_blank" rel="noopener noreferrer" className="text-primary-600 hover:underline break-all">{viewAsset.PortalURL}</a>
                </div>
              )}
              {(() => {
                const mid = monitorIdFromUrl(viewAsset.MonitorUrl)
                const st = mid != null ? monitorStatus[mid] : undefined
                if (!viewAsset.MonitorUrl) return null
                const up = st?.Status === 'up' || st?.Status === '1'
                const pending = st?.Status === 'pending'
                return (
                  <div className="col-span-2">
                    <p className="text-xs text-gray-400">📊 Monitor</p>
                    <div className="flex items-center gap-2">
                      {st ? (
                        <span className={`inline-flex items-center gap-1 text-sm font-medium ${up ? 'text-green-600' : pending ? 'text-amber-500' : 'text-red-600'}`}>
                          <span className={`w-2 h-2 rounded-full ${up ? 'bg-green-500' : pending ? 'bg-amber-400' : 'bg-red-500'}`} />
                          {up ? tr('assets.up') : pending ? tr('assets.waitingData') : tr('assets.down')}
                          {st.Uptime24 != null && <span className="text-xs text-gray-400">· {st.Uptime24}% (24h)</span>}
                        </span>
                      ) : <span className="text-sm text-gray-400">{tr('pd.noData')}</span>}
                      <a href={viewAsset.MonitorUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-primary-600 hover:underline">{tr('pd.viewInKuma')}</a>
                    </div>
                  </div>
                )
              })()}
              {viewAsset.AccessMethod && <div className="col-span-2"><p className="text-xs text-gray-400">Access / URL</p><p className="break-all">{viewAsset.AccessMethod}</p></div>}
              <div className="col-span-2"><NoteGate list="IT_Assets" id={viewAsset.id} title={viewAsset.Title} hasNote={!!liveNote}><p className="text-xs text-gray-400">{tr('common.note')}</p><p className="whitespace-pre-wrap text-xs">{liveNote}</p></NoteGate></div>
              {/* ไฟล์แนบของอุปกรณ์ — ชุดเดียวกับหน้า IT Assets (คนที่แก้หน้า IT Assets ได้ เพิ่ม/ลบไฟล์ได้ตรงนี้) */}
              <div className="col-span-2 pt-2 border-t border-gray-100 dark:border-gray-800">
                <AttachmentSection key={viewAsset.id} listName="IT_Assets" itemId={viewAsset.id} readOnly={!canEditAssets} />
              </div>
            </div>
          )
        })()}
      </Modal>

      {/* ── Edit Project Modal ── */}
      <Modal open={showEditProject} onClose={() => setShowEditProject(false)} title={tr('pd.editProject')} size="md">
        <form onSubmit={saveProject} className="space-y-4 max-h-[70vh] overflow-y-auto pr-1">
          <div>
            <label className={lc}>{tr('pd.projectName')} *</label>
            <input required value={projectForm.title} onChange={e => pf('title', e.target.value)}
              className={ic} placeholder={tr('pd.projectNamePlaceholder')} />
          </div>
          {/* ไอคอนโครงการ — ไม่เลือก = ใช้ไอคอนอัตโนมัติตามกลุ่มโครงการ */}
          <div>
            <label className={lc}>{L('ไอคอน', 'Icon')}</label>
            <div className="flex flex-wrap gap-1.5">
              <button type="button" onClick={() => pf('icon', '')}
                title={L('อัตโนมัติตามกลุ่มโครงการ', 'Auto by project group')}
                className={`w-9 h-9 rounded-lg border text-[10px] font-medium flex items-center justify-center transition-colors ${
                  !projectForm.icon
                    ? 'border-primary-500 bg-primary-50 dark:bg-primary-900/30 text-primary-600'
                    : 'border-gray-200 dark:border-gray-700 text-gray-400 hover:border-primary-300'}`}>
                {L('อัตโน', 'Auto')}
              </button>
              {ICON_CHOICES.map(em => (
                <button key={em} type="button" onClick={() => pf('icon', em)}
                  className={`w-9 h-9 rounded-lg border text-lg leading-none flex items-center justify-center transition-colors ${
                    projectForm.icon === em
                      ? 'border-primary-500 bg-primary-50 dark:bg-primary-900/30'
                      : 'border-gray-200 dark:border-gray-700 hover:border-primary-300'}`}>
                  {em}
                </button>
              ))}
            </div>
            {/* อัปโหลดรูปเป็นไอคอน (เช่น โลโก้ Grafana) — ย่อเป็น 64px อัตโนมัติ */}
            <div className="flex items-center gap-2 mt-2">
              <label className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 text-xs cursor-pointer hover:border-primary-300 transition-colors ${iconUploading ? 'opacity-50 pointer-events-none' : ''}`}>
                <ImagePlus size={13} /> {iconUploading ? L('กำลังอัปโหลด…', 'Uploading…') : L('อัปโหลดรูป', 'Upload image')}
                <input type="file" accept="image/*" className="hidden"
                  onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) uploadIcon(f) }} />
              </label>
              <span className="text-[11px] text-gray-400">
                {L('ตัวอย่าง:', 'Preview:')}&nbsp;
                {isImageIcon(projectForm.icon)
                  ? <span className="inline-block align-middle"><ProjectIcon project={{ id: project.id, ProjectGroup: projectForm.projectGroup, Icon: projectForm.icon }} size={24} /></span>
                  : <span className="text-base align-middle">{projectForm.icon || projectIcon({ ProjectGroup: projectForm.projectGroup })}</span>}
                {!projectForm.icon && L(' (อัตโนมัติจากกลุ่มโครงการ)', ' (auto from project group)')}
              </span>
            </div>
          </div>
          {/* สีขอบประจำโครงการ — มีผลกับเส้นขอบทั้งหน้าโครงการและ HUD */}
          <div>
            <label className={lc}>{L('สีขอบของโครงการ', 'Project accent color')}</label>
            <div className="flex flex-wrap items-center gap-1.5">
              <button type="button" onClick={() => pf('accent', '')} title={L('ใช้สีปกติของระบบ', 'Use the default system color')}
                className={`h-7 px-2 rounded-lg border text-[10px] ${!projectForm.accent ? 'border-primary-500 ring-2 ring-primary-500/30' : 'border-gray-200 dark:border-gray-700'}`}>{L('ปกติ', 'Default')}</button>
              {ACCENT_PRESETS.map(c => (
                <button key={c} type="button" onClick={() => pf('accent', c)} title={c}
                  className={`w-7 h-7 rounded-full border-2 ${projectForm.accent === c ? 'border-gray-900 dark:border-white scale-110' : 'border-transparent'}`}
                  style={{ background: c, boxShadow: `0 0 8px ${c}80` }} />
              ))}
              <label title={L('เลือกสีเอง', 'Pick a custom color')} className="relative w-7 h-7 rounded-full border border-dashed border-gray-400 cursor-pointer overflow-hidden flex items-center justify-center text-[10px] text-gray-400"
                style={projectForm.accent && !ACCENT_PRESETS.includes(projectForm.accent) ? { background: projectForm.accent } : undefined}>
                +<input type="color" value={projectForm.accent || '#22d3ee'} onChange={e => pf('accent', e.target.value)} className="absolute inset-0 opacity-0 cursor-pointer" />
              </label>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={lc}>{tr('pd.company')}</label>
              <OptionSelect category="ProjectCompany" defaults={[]} value={projectForm.company} onChange={v => pf('company', v)} className={ic} />
            </div>
            <div>
              <label className={lc}>{tr('pd.group')}</label>
              <OptionSelect category="ProjectGroup" defaults={[...PROJECT_GROUPS]} value={projectForm.projectGroup} onChange={v => pf('projectGroup', v)} className={ic} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={lc}>{tr('assets.statusLabel')}</label>
              <OptionSelect category="ProjectStatus" defaults={[...PROJECT_STATUSES]} value={projectForm.status} onChange={v => pf('status', v)} className={ic} />
            </div>
            <div>
              <label className={lc}>{tr('pd.progressPct')}</label>
              <div className="flex items-center gap-2">
                <input type="range" min="0" max="100" value={projectForm.progress}
                  onChange={e => pf('progress', e.target.value)}
                  className="flex-1 accent-primary-600" />
                <span className="text-sm font-medium w-8 text-right">{projectForm.progress}</span>
              </div>
            </div>
          </div>
          <div>
            <label className={lc}>{L('อ้างอิงใบเสนอราคา (SalePro)', 'Quotation reference (SalePro)')} <span className="text-gray-400 font-normal">{L('เลขที่ QT', 'QT number')}</span></label>
            <input value={projectForm.quotationRef} onChange={e => pf('quotationRef', e.target.value)} className={`${ic} font-mono`} placeholder="QT-2026-06-001" />
          </div>
          <div>
            <label className={lc}>{tr('pd.startDate')}</label>
            <input type="date" value={projectForm.startDate} onChange={e => pf('startDate', e.target.value)} className={ic} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={lc}>{tr('pd.endDate')}</label>
              <input type="date" value={projectForm.endDate} onChange={e => pf('endDate', e.target.value)}
                disabled={!!projectForm.daysCount} className={ic} />
            </div>
            <div>
              <label className={lc}>{tr('pd.orDays')}</label>
              <input type="number" min="1" placeholder="30" value={projectForm.daysCount}
                onChange={e => pf('daysCount', e.target.value)} className={ic} />
            </div>
          </div>
          {projectEndDate && <p className="text-xs text-primary-600">📅 {L('วันสิ้นสุด', 'End date')}: {projectEndDate}</p>}
          <div>
            <label className={lc}>{tr('pd.detailNote')}</label>
            <textarea value={projectForm.comment} onChange={e => pf('comment', e.target.value)}
              className={ic} rows={4} placeholder={tr('pd.detailNotePlaceholder')} />
          </div>
          {canSeeSecure && (
            <div className="border border-yellow-300 dark:border-yellow-700 rounded-lg p-3 bg-yellow-50 dark:bg-yellow-900/10">
              <label className="flex items-center gap-1.5 text-xs font-medium text-yellow-700 dark:text-yellow-400 mb-1.5">
                <Lock size={12} /> Secure Note <span className="font-normal opacity-70">{tr('pd.creatorAdmin')}</span>
              </label>
              <textarea value={projectForm.secureNote} onChange={e => pf('secureNote', e.target.value)}
                className={ic} rows={3} placeholder={tr('pd.secretPlaceholder')} />
            </div>
          )}
          <Button type="submit" disabled={savingProject} className="w-full justify-center">
            {savingProject ? tr('common.saving') : tr('common.saveEdit')}
          </Button>
        </form>
      </Modal>

      {/* ── Task Modal (Create / Edit) ── */}
      <Modal open={showTaskModal} onClose={() => setShowTaskModal(false)}
        title={editingTask ? tr('pd.editTask') : tr('pd.addTask')} size="md">
        <form onSubmit={saveTask} className="space-y-4">
          <div>
            <label className={lc}>{tr('pd.taskName')} *</label>
            <input required value={taskForm.title}
              onChange={e => setTaskForm(f => ({ ...f, title: e.target.value }))}
              className={ic} placeholder={tr('pd.taskNamePlaceholder')} />
          </div>
          <div>
            <label className={lc}>{tr('pd.assignTo')}</label>
            <SearchSelect
              options={agentOptions}
              value={taskForm.assignedEmail}
              onChange={v => setTaskForm(f => ({ ...f, assignedEmail: v }))}
              emptyLabel={tr('pd.notAssigned')}
              placeholder={tr('ticket.searchAgent')}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={lc}>{L('กำหนดส่ง', 'Due Date')}</label>
              <input type="date" value={taskForm.dueDate}
                disabled={!!taskForm.daysCount}
                onChange={e => setTaskForm(f => ({ ...f, dueDate: e.target.value }))}
                className={ic} />
            </div>
            <div>
              <label className={lc}>{tr('pd.orDaysToday')}</label>
              <input type="number" min="1" placeholder="7"
                value={taskForm.daysCount}
                onChange={e => setTaskForm(f => ({ ...f, daysCount: e.target.value }))}
                className={ic} />
            </div>
          </div>
          {taskForm.daysCount && Number(taskForm.daysCount) > 0 && (
            <p className="text-xs text-primary-600">
              📅 {L('กำหนดส่ง', 'Due date')}: {(() => { const d = new Date(); d.setDate(d.getDate() + Number(taskForm.daysCount)); return d.toISOString().slice(0, 10) })()}
            </p>
          )}
          {!editingTask && (
            <div className="rounded-lg border border-gray-200 dark:border-gray-700 p-3 space-y-2">
              <div className="flex items-center gap-2">
                <label className={`${lc} mb-0 shrink-0`}>🔁 {L('ทำซ้ำ', 'Repeat')}</label>
                <select value={taskForm.repeat} onChange={e => setTaskForm(f => ({ ...f, repeat: e.target.value as Repeat }))} className={`${ic} flex-1`}>
                  {repeatOptions().map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                </select>
              </div>
              {taskForm.repeat !== 'none' && (() => {
                const base = taskForm.daysCount && Number(taskForm.daysCount) > 0
                  ? (() => { const d = new Date(); d.setDate(d.getDate() + Number(taskForm.daysCount)); return d.toISOString().slice(0, 10) })()
                  : taskForm.dueDate
                const dates = base ? seriesDates(base, taskForm.repeat, Number(taskForm.repeatCount) || 1, taskForm.repeatUntil || undefined) : []
                return <>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className={lc}>{L('จำนวนรอบ', 'Occurrences')}</label>
                      <input type="number" min="2" max="60" value={taskForm.repeatCount} disabled={!!taskForm.repeatUntil}
                        onChange={e => setTaskForm(f => ({ ...f, repeatCount: e.target.value }))} className={ic} />
                    </div>
                    <div>
                      <label className={lc}>{L('หรือจนถึงวันที่', 'Or until')}</label>
                      <input type="date" value={taskForm.repeatUntil} onChange={e => setTaskForm(f => ({ ...f, repeatUntil: e.target.value }))} className={ic} />
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-xs text-gray-600 dark:text-gray-300">
                    <input type="checkbox" checked={taskForm.repeatLabel} onChange={e => setTaskForm(f => ({ ...f, repeatLabel: e.target.checked }))} />
                    {L('ต่อท้ายชื่อด้วยรอบ', 'Append the period to the title')}{base && taskForm.title ? <span className="text-gray-400 truncate">— {taskForm.repeatLabel ? `${taskForm.title} · ${periodLabel(base, taskForm.repeat)}` : taskForm.title}</span> : null}
                  </label>
                  {!addCalendar && (
                    <label className="flex flex-wrap items-center gap-2 text-xs text-gray-600 dark:text-gray-300">
                      <input type="checkbox" checked={taskForm.repeatCal} onChange={e => setTaskForm(f => ({ ...f, repeatCal: e.target.checked }))} />
                      📅 {L('ลง Outlook ทุกรอบ เวลา', 'Add every round to Outlook at')}
                      <input type="time" value={taskForm.repeatTime} disabled={!taskForm.repeatCal} onChange={e => setTaskForm(f => ({ ...f, repeatTime: e.target.value || '09:00' }))}
                        className="border border-gray-200 dark:border-gray-700 rounded px-1.5 py-0.5 bg-white dark:bg-gray-900" />
                      <span className="text-gray-400">{L('· เตือนก่อน 15 นาที', '· reminder 15 min before')}</span>
                    </label>
                  )}
                  {!base
                    ? <p className="text-xs text-amber-600">{L('เลือกกำหนดส่งของรอบแรกก่อน', 'Pick the first due date first')}</p>
                    : <p className="text-xs text-primary-600">📅 {L(`จะสร้าง ${dates.length} Task`, `Will create ${dates.length} Tasks`)}: {dates.slice(0, 4).map(d => periodLabel(d, taskForm.repeat)).join(', ')}{dates.length > 4 ? ` … ${periodLabel(dates[dates.length - 1], taskForm.repeat)}` : ''}</p>}
                </>
              })()}
            </div>
          )}
          <div>
            <label className={lc}>{L('บันทึก Task', 'Task Note')}</label>
            <textarea value={taskForm.taskNote}
              onChange={e => setTaskForm(f => ({ ...f, taskNote: e.target.value }))}
              rows={3} className={ic} placeholder={tr('pd.taskNotePlaceholder')} />
          </div>

          {/* Track + Outlook Calendar (เฉพาะตอนสร้างใหม่ — เหมือนหน้าแจ้งงาน) */}
          {!editingTask && (
            <>
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input type="checkbox" checked={trackTask} onChange={e => setTrackTask(e.target.checked)}
                  className="rounded accent-primary-600" />
                <span className="text-sm text-gray-600 dark:text-gray-400">{tr('pd.trackTask')}</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input type="checkbox" checked={addCalendar} onChange={e => setAddCalendar(e.target.checked)}
                  className="rounded accent-primary-600" />
                <span className="text-sm text-gray-600 dark:text-gray-400">{taskForm.repeat !== 'none' ? L('📅 นัดประชุมซ้ำ (มีผู้เข้าร่วม / Teams)', '📅 Recurring meeting (attendees / Teams)') : tr('pd.addCalendar')}</span>
              </label>

              {addCalendar && (
                <div className="space-y-3 pl-4 border-l-2 border-primary-200 dark:border-primary-800">
                  <p className="text-xs font-medium text-primary-600">{tr('pd.calSettings')}</p>
                  <div className="grid grid-cols-3 gap-2">
                    <div className="col-span-3 sm:col-span-1">
                      <label className={lc}>{tr('pd.date')} *</label>
                      <input required={addCalendar} type="date" value={taskForm.calendarDate}
                        onChange={e => setTaskForm(f => ({ ...f, calendarDate: e.target.value }))} className={ic} />
                    </div>
                    <div>
                      <label className={lc}>{tr('pd.timeStart')}</label>
                      <select value={taskForm.startHour} onChange={e => setTaskForm(f => ({ ...f, startHour: e.target.value }))} className={ic}>
                        {HOURS.map(h => <option key={h}>{h}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className={lc}>{tr('pd.timeEnd')}</label>
                      <select value={taskForm.endHour} onChange={e => setTaskForm(f => ({ ...f, endHour: e.target.value }))} className={ic}>
                        {HOURS.map(h => <option key={h}>{h}</option>)}
                      </select>
                    </div>
                  </div>
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input type="checkbox" checked={isOnlineMeeting} onChange={e => setIsOnlineMeeting(e.target.checked)}
                      className="rounded accent-primary-600" />
                    <span className="text-sm text-gray-600 dark:text-gray-400">{tr('pd.addTeams')}</span>
                  </label>
                  <div>
                    <label className={lc}>{tr('pd.attendeesInternal')}</label>
                    <SearchMultiSelect label="Internal" options={agentOptions} selected={calInternalEmails}
                      onToggle={v => setCalInternalEmails(prev => prev.includes(v) ? prev.filter(e => e !== v) : [...prev, v])} />
                    {calInternalEmails.length > 0 && <p className="text-xs text-gray-400 mt-1 truncate">{calInternalEmails.join(', ')}</p>}
                  </div>
                  <div>
                    <label className={lc}>{tr('pd.attendeesCustomer')}</label>
                    <SearchMultiSelect label={tr('pd.customer')} options={contractEmailOptions} selected={calCustomerEmails}
                      onToggle={v => setCalCustomerEmails(prev => prev.includes(v) ? prev.filter(e => e !== v) : [...prev, v])} />
                    {calCustomerEmails.length > 0 && <p className="text-xs text-gray-400 mt-1 truncate">{calCustomerEmails.join(', ')}</p>}
                  </div>
                  <div>
                    <label className={lc}>{tr('pd.externalEmail')}</label>
                    <input value={taskForm.externalAttendees} onChange={e => setTaskForm(f => ({ ...f, externalAttendees: e.target.value }))}
                      className={ic} placeholder="ext@company.com, partner@co.th" />
                  </div>
                  {buildCalendarAttendees().length > 0 && (
                    <p className="text-xs text-primary-600">{tr('pd.totalAttendeesPre')} {buildCalendarAttendees().length} {tr('pd.totalAttendeesPost')}</p>
                  )}
                </div>
              )}
            </>
          )}

          <Button type="submit" disabled={savingTask} className="w-full justify-center">
            {savingTask ? tr('common.saving') : editingTask ? tr('common.saveEdit') : tr('pd.addTask')}
          </Button>
        </form>
      </Modal>

      {/* ── Note Modal (Create / Edit) ── */}
      <Modal open={showNoteModal} onClose={() => setShowNoteModal(false)}
        title={editingNote ? tr('pd.editNote') : tr('pd.addNote')}>
        <form onSubmit={saveNote} className="space-y-3">
          <div>
            <label className={lc}>{tr('tools.noteName')} *</label>
            <input required value={noteTitle} onChange={e => setNoteTitle(e.target.value)}
              className={ic} placeholder={tr('pd.noteNamePlaceholder')} />
          </div>
          <div>
            <label className={lc}>{tr('ticket.description')}</label>
            <textarea value={noteText} onChange={e => setNoteText(e.target.value)}
              rows={5} className={ic} placeholder={tr('pd.noteDetailPlaceholder')} />
          </div>
          <Button type="submit" className="w-full justify-center">
            {editingNote ? tr('common.saveEdit') : tr('common.save')}
          </Button>
        </form>
      </Modal>

      {/* ── Incident Modal (Create / Edit) ── */}
      <Modal open={showIncidentModal} onClose={() => setShowIncidentModal(false)}
        title={editingIncident ? tr('pd.editIncident') : tr('pd.reportIncident')} size="md">
        <form onSubmit={saveIncident} className="space-y-4">
          <div>
            <label className={lc}>{tr('pd.incidentName')} *</label>
            <input required value={incidentForm.title}
              onChange={e => setIncidentForm(f => ({ ...f, title: e.target.value }))}
              className={ic} placeholder={tr('pd.incidentNamePlaceholder')} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={lc}>{tr('pd.severity')}</label>
              <OptionSelect category="IncidentSeverity" defaults={['Low', 'Medium', 'High', 'Critical']} value={incidentForm.severity}
                onChange={v => setIncidentForm(f => ({
                  ...f, severity: v,
                  // เคสใหม่: เลื่อน SLA ตามความรุนแรงให้อัตโนมัติ · เคสเก่า: ไม่แตะของที่ตั้งไว้แล้ว
                  slaHours: editingIncident ? f.slaHours : String(SLA_BY_SEVERITY[v] ?? f.slaHours),
                }))} className={ic} />
            </div>
            <div>
              <label className={lc}>{tr('assets.statusLabel')}</label>
              <OptionSelect category="IncidentStatus" defaults={['Open', 'In Progress', 'Resolved']} value={incidentForm.status} onChange={v => setIncidentForm(f => ({ ...f, status: v }))} className={ic} />
            </div>
          </div>
          <div>
            <label className={lc}>{L('SLA — ต้องแก้ให้จบภายใน', 'SLA — must be resolved within')}</label>
            <select value={incidentForm.slaHours}
              onChange={e => setIncidentForm(f => ({ ...f, slaHours: e.target.value }))} className={ic}>
              <option value="">{L('ไม่กำหนด SLA', 'No SLA')}</option>
              {SLA_OPTIONS.map(o => <option key={o.hours} value={o.hours}>{o.labelTh}</option>)}
            </select>
            <p className="text-[11px] text-gray-400 mt-1">
              {L('นับจากเวลาที่เปิดเคส · SLA วัดที่ Incident เท่านั้น (Ticket = คำขอ ไม่ใช่ปัญหา)', 'Counted from when the case is opened · SLA applies to Incidents only (Ticket = request, not a problem)')}
              {incidentForm.slaHours && !editingIncident && (() => {
                const due = computeSlaDue(Number(incidentForm.slaHours))
                return due ? L(` · ครบกำหนด ${new Date(due).toLocaleString(uiLocale(), { dateStyle: 'short', timeStyle: 'short' })}`, ` · Due ${new Date(due).toLocaleString(uiLocale(), { dateStyle: 'short', timeStyle: 'short' })}`) : ''
              })()}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={lc}>{tr('pd.incidentDate')}</label>
              <input type="date" value={incidentForm.incidentDate}
                onChange={e => setIncidentForm(f => ({ ...f, incidentDate: e.target.value }))} className={ic} />
            </div>
            <div>
              <label className={lc}>{tr('pd.incidentResolvedDate')}</label>
              <input type="date" value={incidentForm.resolvedDate}
                onChange={e => setIncidentForm(f => ({ ...f, resolvedDate: e.target.value }))} className={ic} />
            </div>
          </div>
          <div>
            <label className={lc}>{tr('ticket.description')}</label>
            <textarea value={incidentForm.description}
              onChange={e => setIncidentForm(f => ({ ...f, description: e.target.value }))}
              rows={3} className={ic} placeholder={tr('pd.incidentDescPlaceholder')} />
          </div>
          <div>
            <label className={lc}>{tr('pd.assignAgent')}</label>
            <SearchSelect
              options={agentOptions}
              value={incidentForm.assignedAgentEmail}
              onChange={v => setIncidentForm(f => ({ ...f, assignedAgentEmail: v }))}
              emptyLabel={tr('pd.notAssigned')}
              placeholder={tr('ticket.searchAgent')}
            />
          </div>
          <div>
            <label className={lc}>{tr('pd.howToFix')}</label>
            {/* ปิดเคสแล้วค่อยเลือกข้อความตอบกลับ — ตอนยังไม่ปิดไม่ต้องรก */}
            {incidentForm.status === 'Resolved' && (
              <CloseReply
                kind="Incident"
                vars={{
                  ticket_number: project?.Title ?? '',
                  title: incidentForm.title,
                  customer_name: project?.Company ?? '',
                  agent_name: user?.displayName ?? '',
                  resolution: incidentForm.resolution,
                }}
                value={incidentForm.resolution}
                onChange={v => setIncidentForm(f => ({ ...f, resolution: v }))}
                className="mb-2"
              />
            )}
            <textarea value={incidentForm.resolution}
              onChange={e => setIncidentForm(f => ({ ...f, resolution: e.target.value }))}
              rows={incidentForm.status === 'Resolved' ? 8 : 2} className={ic} placeholder={tr('ticket.resolutionPlaceholder')} />
          </div>
          <Button type="submit" disabled={savingIncident} className="w-full justify-center">
            {savingIncident ? tr('common.saving') : editingIncident ? tr('common.saveEdit') : tr('pd.saveIncident')}
          </Button>
        </form>
      </Modal>

      {/* ── Link Modal (Create / Edit) ── */}
      <Modal open={showLinkModal} onClose={() => setShowLinkModal(false)}
        title={editingLink ? tr('pd.editLink') : tr('pd.addLink')}>
        <form onSubmit={saveLink} className="space-y-4">
          <div>
            <label className={lc}>URL *</label>
            <input required type="url" value={linkForm.url}
              onChange={e => setLinkForm(f => ({ ...f, url: e.target.value }))}
              className={ic} placeholder="https://..." />
          </div>
          <div>
            <label className={lc}>{tr('pd.linkName')}</label>
            <input value={linkForm.title}
              onChange={e => setLinkForm(f => ({ ...f, title: e.target.value }))}
              className={ic} placeholder={tr('pd.linkNamePlaceholder')} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={lc}>{tr('pd.type')}</label>
              <OptionSelect category="LinkType" defaults={[...LINK_TYPES]} value={linkForm.linkType} onChange={v => setLinkForm(f => ({ ...f, linkType: v }))} className={ic} />
            </div>
            <div>
              <label className={lc}>{tr('common.note')}</label>
              <input value={linkForm.linkNote}
                onChange={e => setLinkForm(f => ({ ...f, linkNote: e.target.value }))}
                className={ic} placeholder="..." />
            </div>
          </div>
          <Button type="submit" disabled={savingLink} className="w-full justify-center">
            {savingLink ? tr('common.saving') : editingLink ? tr('common.saveEdit') : tr('common.save')}
          </Button>
        </form>
      </Modal>
    </div>
  )
}
