import { useContext, useEffect, useState, type ReactNode } from 'react'
import { label, L } from '../i18n/labels'
import { Link } from 'react-router-dom'
import { useHudNavigate, HudOpenContext } from '../utils/hudNav'
import { Search, Pin, CheckCircle2, AlertTriangle } from 'lucide-react'
import { Header } from '../components/layout/Header'
import { PopOutButton } from '../components/common/FloatingWork'
import { useT } from '../i18n/useT'
import { Badge } from '../components/common/Badge'
import { SkeletonRow } from '../components/common/Skeleton'
import { DataTable, type Column } from '../components/common/DataTable'
import { ViewToggle, useViewMode } from '../components/common/ViewToggle'
import { spGet, spCreate, spUpdate } from '../services/sharepoint'
import { useAppStore } from '../store/useAppStore'
import { AckInbox } from '../components/common/AckInbox'
import { DoneRail } from '../components/common/DoneRail'
import { useFloatStore } from '../store/useFloatStore'
import { TaskReminder } from '../components/project/TaskReminder'
import { buildAckInbox, type AckRow } from '../utils/ackInbox'
import type { Ticket, TicketMember } from '../types/ticket'
import type { Task, ProjectIncident } from '../types/project'
import type { FocusItem } from '../types/common'
import { getDueDateColor, getDueDateRowClass, getDueDateBadgeClass, getDueDateEmoji, formatDate } from '../utils/dateUtils'
import { getPriorityColor, getSeverityColor, getStatusColor } from '../utils/colorUtils'

type TabType = 'tickets' | 'tasks' | 'incidents'

const DONE_TICKET_STATUSES = new Set(['Resolved', 'Closed'])

export default function MyWork() {
  const { user, addToast } = useAppStore()
  const tr = useT()
  const navigate = useHudNavigate()
  // อยู่ใน Project HUD → จัดแบบกะทัดรัด: ไม่มีแถบหัว · รอรับงานเป็นแถบบาง · รายการงานกว้างเต็มพื้นที่
  const inHud = useContext(HudOpenContext) != null
  const floatWins = useFloatStore(s => s.wins)
  const [view, setView] = useViewMode('mywork')
  const [tab, setTab] = useState<TabType>('tickets')
  const [tickets, setTickets] = useState<Ticket[]>([])
  const [tasks, setTasks] = useState<Task[]>([])
  const [incidents, setIncidents] = useState<ProjectIncident[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')

  // Show-all toggles (default: hide done items)
  const [focusItems, setFocusItems] = useState<FocusItem[]>([])

  useEffect(() => {
    if (!user) return
    setLoading(true)
    const isAgent = ['Agent', 'Supervisor', 'Boss', 'Admin'].includes(user.role)
    // อีเมลของผู้ใช้ทุกแบบ — ชื่อล็อกอิน (UPN) กับอีเมลในโปรไฟล์อาจไม่ตรงกัน (alias)
    // งานที่มอบหมายเก็บอีเมลตามโปรไฟล์ ถ้าค้นด้วย UPN อย่างเดียวจะไม่เจอ ทั้งที่ได้เมลแจ้งปกติ
    const emails = [...new Set([user.email, user.agentProfile?.EmailText].filter((x): x is string => !!x).map(x => x.trim()))]
    const anyOf = (col: string) => emails.map(e => `${col} eq '${e.replace(/'/g, "''")}'`).join(' or ')
    // ทุกคนเห็นงานที่ถูกมอบหมาย · คนที่ไม่ใช่ Agent เห็น Ticket ที่ตัวเองแจ้งด้วย
    const ticketFilter = isAgent ? anyOf('AssignedEmail') : `${anyOf('AssignedEmail')} or ${anyOf('CustomerEmail')}`
    const safe = <T,>(p: Promise<T[]>) => p.catch(() => [] as T[])   // ลิสต์ไหนพัง อย่าให้ทั้งหน้าว่าง

    Promise.all([
      // ดึงผู้แจ้งมาด้วย (Author) — กล่องรอรับงานต้องรู้ว่าใครมอบหมายมา
      // เพื่อบอกบนการ์ดและส่งเมลกลับตอนกดรับ
      safe(spGet<Ticket>('HD_Tickets', ticketFilter, '*,Author/Title,Author/EMail', 'Modified desc', 500, 'Author')),
      safe(spGet<Task>('PM_Tasks', anyOf('AssignedEmail'), '*,Author/Title,Author/EMail', 'DueDate asc', 500, 'Author')),
      safe(spGet<ProjectIncident>('PM_Incidents', anyOf('AssignedEmail'), '*,Author/Title,Author/EMail', 'Created desc', 500, 'Author')),
      safe(spGet<FocusItem>('HD_Focus', anyOf('FocusedEmail'))),
      safe(spGet<TicketMember>('HD_TicketMembers', anyOf('AgentEmail'))),
    ]).then(async ([assigned, tk, inc, focus, memberships]) => {
      // Load member tickets that aren't already in assigned list
      let memberTickets: Ticket[] = []
      if (memberships.length > 0) {
        const assignedIds = new Set(assigned.map(t => t.id))
        const memberIds = [...new Set(memberships.map(m => m.TicketID))].filter(id => !assignedIds.has(id))
        if (memberIds.length > 0) {
          const filter = memberIds.map(id => `Id eq ${id}`).join(' or ')
          memberTickets = await spGet<Ticket>('HD_Tickets', filter, undefined, 'Modified desc').catch(() => [])
        }
      }
      setTickets([...assigned, ...memberTickets])
      setTasks(tk)
      setIncidents(inc)
      setFocusItems(focus)
    }).catch(() => {}).finally(() => setLoading(false))
  }, [user])

  async function pinFocus(type: 'Ticket' | 'Task' | 'Incident', item: Ticket | Task | ProjectIncident) {
    if (!user) return
    try {
      // Ticket และ Incident มีหน้าของตัวเอง → เก็บ id ของตัวเอง
      // Task ยังไม่มี → เก็บ id โครงการ เพื่อให้ลิงก์พาไปหน้าโครงการได้
      const refId = type === 'Task'
        ? String((item as Task).ProjectID)
        : String(item.id)
      await spCreate('HD_Focus', {
        Title: item.Title,
        RefID: refId,
        FocusType: type,
        FocusedBy: user.displayName,
        FocusedEmail: user.email,
        DueDate: (item as Ticket).DueDate ?? (item as Task).DueDate ?? null,
        Status: type === 'Incident'
          ? (item as ProjectIncident).Status
          : (item as Ticket).Status ?? ((item as Task).IsCompleted ? 'Completed' : 'Active'),
      })
      setFocusItems(prev => [...prev, {
        id: Date.now(), Title: item.Title, RefID: refId,
        FocusType: type as FocusItem['FocusType'],
        FocusedBy: user.displayName, FocusedEmail: user.email,
        Status: '', DueDate: undefined,
      }])
      addToast('success', L('Pin ไว้ใน Focus Items แล้ว', 'Pinned to Focus Items'))
    } catch {
      addToast('error', L('ไม่สามารถ Pin ได้', 'Could not pin'))
    }
  }

  const pinnedSet = new Set(focusItems.map(f => `${f.FocusType}|${f.Title}`))

  async function acknowledgeTicket(ticket: Ticket) {
    if (!user) return
    try {
      await spUpdate('HD_Tickets', ticket.id, {
        IsAcknowledged: true,
        AcknowledgedBy: user.displayName,
        AcknowledgedDate: new Date().toISOString(),
      })
      setTickets(prev => prev.map(t => t.id === ticket.id ? { ...t, IsAcknowledged: true } : t))
      addToast('success', L('รับทราบ Ticket แล้ว', 'Ticket acknowledged'))
    } catch {
      addToast('error', L('เกิดข้อผิดพลาด', 'Something went wrong'))
    }
  }

  // Filtered & sorted data
  // งานที่ยังไม่กดรับ อยู่ในกล่องรอรับงานเท่านั้น — ไม่นับเป็นงานของเราจนกดรับ
  // ไม่งั้นแยกไม่ออกว่าอันไหนเรารู้แล้วกำลังทำ กับอันไหนมีคนโยนมาแต่ยังไม่เห็น
  const ackRows = buildAckInbox(tickets, tasks, incidents, [user?.email, user?.agentProfile?.EmailText])
  const pending = new Set(ackRows.map(r => r.key))
  // งานที่เปิดเป็นหน้าต่างลอยอยู่แล้ว → ซ่อนจากแถว ไม่ให้ซ้ำ (ปิดหน้าต่างแล้วกลับมาเอง)
  const floating = new Set(floatWins.map(w => w.key))
  const mine = (kind: 'Ticket' | 'Task' | 'Incident', id: number) => !pending.has(`${kind}-${id}`) && !floating.has(`${kind.toLowerCase()}-${id}`)

  const filteredTickets = tickets
    .filter(t =>
      mine('Ticket', t.id) &&
      !DONE_TICKET_STATUSES.has(t.Status) &&
      (!search || t.Title.toLowerCase().includes(search.toLowerCase()) || t.TicketNumber?.includes(search)) &&
      (!statusFilter || t.Status === statusFilter)
    )
    .sort((a, b) => {
      const order: Record<string, number> = { red: 0, orange: 1, yellow: 2, normal: 3, gray: 4 }
      return (order[getDueDateColor(a.DueDate, a.Status === 'Closed')] ?? 3) -
             (order[getDueDateColor(b.DueDate, b.Status === 'Closed')] ?? 3)
    })

  const filteredTasks = tasks
    .filter(t =>
      mine('Task', t.id) &&
      !t.IsCompleted &&
      (!search || t.Title.toLowerCase().includes(search.toLowerCase()))
    )
    .sort((a, b) => {
      const order: Record<string, number> = { red: 0, orange: 1, yellow: 2, normal: 3, gray: 4 }
      return (order[getDueDateColor(a.DueDate, a.IsCompleted)] ?? 3) -
             (order[getDueDateColor(b.DueDate, b.IsCompleted)] ?? 3)
    })

  const filteredIncidents = incidents.filter(inc =>
    mine('Incident', inc.id) &&
    inc.Status !== 'Resolved' &&
    (!search || inc.Title.toLowerCase().includes(search.toLowerCase())) &&
    (!statusFilter || inc.Status === statusFilter)
  )

  // งานที่เสร็จแล้ว — ย่อไว้คอลัมน์ขวา (กรองตามคำค้นด้วย) ใหม่สุดอยู่บน
  const q = search.toLowerCase()
  const doneItems = tab === 'tickets'
    ? tickets.filter(t => mine('Ticket', t.id) && DONE_TICKET_STATUSES.has(t.Status) && (!q || t.Title.toLowerCase().includes(q) || t.TicketNumber?.includes(search)))
        .sort((a, b) => b.id - a.id).map(t => ({ key: t.id, to: `/tickets/${t.id}`, state: { from: '/my-work' }, code: t.TicketNumber, title: t.Title }))
    : tab === 'tasks'
    ? tasks.filter(t => mine('Task', t.id) && t.IsCompleted && (!q || t.Title.toLowerCase().includes(q)))
        .sort((a, b) => b.id - a.id).map(t => ({ key: t.id, to: t.ProjectID ? `/projects/${t.ProjectID}` : undefined, title: t.Title, date: t.DueDate ? formatDate(t.DueDate) : undefined }))
    : incidents.filter(i => mine('Incident', i.id) && i.Status === 'Resolved' && (!q || i.Title.toLowerCase().includes(q)))
        .sort((a, b) => b.id - a.id).map(i => ({ key: i.id, to: `/incidents/${i.id}`, state: { from: '/my-work' }, title: i.Title }))

  const tabCounts = {
    // ไม่รวมงานที่ยังไม่รับ — เลขบนแท็บต้องตรงกับจำนวนที่เห็นในรายการ
    tickets: tickets.filter(t => mine('Ticket', t.id) && !DONE_TICKET_STATUSES.has(t.Status)).length,
    tasks: tasks.filter(t => mine('Task', t.id) && !t.IsCompleted).length,
    incidents: incidents.filter(inc => mine('Incident', inc.id) && inc.Status !== 'Resolved').length,
  }

  // ── Card renderers ──
  function ticketCard(t: Ticket) {
    const color = getDueDateColor(t.DueDate, t.Status === 'Closed')
    return (
      <div key={t.id} className={`flex flex-col gap-2 p-3 subpanel rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 hover:shadow-md transition-shadow ${getDueDateRowClass(color)}`}>
        <div className="flex items-start gap-2">
          <span className="text-base flex-shrink-0">{getDueDateEmoji(color)}</span>
          <Link to={`/tickets/${t.id}`} state={{ from: '/my-work' }} className="text-sm font-medium text-gray-900 dark:text-gray-100 hover:text-primary-600 flex-1 leading-snug">{t.Title}</Link>
          <PopOutButton kind="ticket" id={t.id} title={`${t.TicketNumber ?? ''} ${t.Title}`.trim()} />
          {!inHud && <button onClick={() => pinFocus('Ticket', t)} className={`p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors flex-shrink-0 ${pinnedSet.has(`Ticket|${t.Title}`) ? 'text-primary-600' : 'text-gray-400 hover:text-primary-600'}`} title={L('ปักหมุด', 'Pin')}><Pin size={14} /></button>}
        </div>
        <span className="text-xs text-gray-400">{t.TicketNumber}</span>
        <div className="flex flex-wrap items-center gap-1.5 mt-auto pt-1">
          <Badge className={getPriorityColor(t.Priority)}>{label(t.Priority)}</Badge>
          {t.DueDate && <span className={`text-xs px-1.5 py-0.5 rounded ${getDueDateBadgeClass(color)}`}>{formatDate(t.DueDate)}</span>}
          {!t.IsAcknowledged && ['Agent', 'Supervisor', 'Boss', 'Admin'].includes(user?.role ?? '') && (
            <button onClick={() => acknowledgeTicket(t)} className="ml-auto p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-400 hover:text-green-600" title={tr('common.acknowledge')}><CheckCircle2 size={15} /></button>
          )}
        </div>
      </div>
    )
  }

  function taskCard(task: Task) {
    const color = getDueDateColor(task.DueDate, task.IsCompleted)
    return (
      <div key={task.id} className={`flex flex-col gap-2 p-3 subpanel rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 hover:shadow-md transition-shadow ${getDueDateRowClass(color)}`}>
        <div className="flex items-start gap-2">
          <span className="text-base flex-shrink-0">{getDueDateEmoji(color)}</span>
          {task.ProjectID
            ? <Link to={`/projects/${task.ProjectID}`} className="text-sm font-medium text-gray-900 dark:text-gray-100 hover:text-primary-600 flex-1 leading-snug">{task.Title}</Link>
            : <p className="text-sm font-medium text-gray-900 dark:text-gray-100 flex-1 leading-snug">{task.Title}</p>}
          {task.ProjectID ? <PopOutButton kind="task" id={task.id} projectId={task.ProjectID} title={task.Title} /> : null}
          {!task.IsCompleted && <TaskReminder taskId={task.id} title={task.Title} due={task.DueDate} />}
          {!inHud && <button onClick={() => pinFocus('Task', task)} className={`p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors flex-shrink-0 ${pinnedSet.has(`Task|${task.Title}`) ? 'text-primary-600' : 'text-gray-400 hover:text-primary-600'}`} title={L('ปักหมุด', 'Pin')}><Pin size={14} /></button>}
        </div>
        {task.TaskNote && <p className="text-xs text-gray-500 italic line-clamp-2">{task.TaskNote}</p>}
        <div className="flex flex-wrap items-center gap-1.5 mt-auto pt-1">
          {task.DueDate && <span className={`text-xs px-1.5 py-0.5 rounded ${getDueDateBadgeClass(color)}`}>{formatDate(task.DueDate)}</span>}
          {task.IsAcknowledged && <span className="text-xs text-green-600 flex items-center gap-0.5"><CheckCircle2 size={11} /> {tr('common.acknowledge')}</span>}
        </div>
      </div>
    )
  }

  /** กดรับแล้ว: ทำเครื่องหมายในหน่วยความจำเลย งานจะย้ายจากกล่องไปรายการทันที */
  function markAcked(row: AckRow) {
    if (row.kind === 'Ticket') setTickets(prev => prev.map(t => t.id === row.id ? { ...t, IsAcknowledged: true } : t))
    else if (row.kind === 'Task') setTasks(prev => prev.map(t => t.id === row.id ? { ...t, IsAcknowledged: true } : t))
    else setIncidents(prev => prev.map(i => i.id === row.id ? { ...i, IsAcknowledged: true } : i))
  }

  function incidentCard(inc: ProjectIncident) {
    return (
      <div key={inc.id} className="flex flex-col gap-2 p-3 subpanel rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 hover:shadow-md transition-shadow">
        <div className="flex items-start gap-2">
          <AlertTriangle size={15} className="flex-shrink-0 text-orange-500 mt-0.5" />
          <Link to={`/incidents/${inc.id}`} state={{ from: '/my-work' }}
            className="text-sm font-medium text-gray-900 dark:text-gray-100 hover:text-primary-600 flex-1 leading-snug">{inc.Title}</Link>
          <PopOutButton kind="incident" id={inc.id} title={inc.Title} />
          {!inHud && <button onClick={() => pinFocus('Incident', inc)} className={`p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors flex-shrink-0 ${pinnedSet.has(`Incident|${inc.Title}`) ? 'text-primary-600' : 'text-gray-400 hover:text-primary-600'}`} title={L('ปักหมุด', 'Pin')}><Pin size={14} /></button>}
        </div>
        {inc.Description && <p className="text-xs text-gray-500 line-clamp-2">{inc.Description}</p>}
        <div className="flex flex-wrap items-center gap-1.5 mt-auto pt-1">
          <Badge className={getSeverityColor(inc.Severity)}>{label(inc.Severity)}</Badge>
          {inc.IncidentDate && <span className="text-xs text-gray-400">{formatDate(inc.IncidentDate)}</span>}
        </div>
      </div>
    )
  }

  // Kanban column wrapper
  function Columns<T>({ cols, items, keyOf, render }: { cols: { key: string; label: string; color?: string }[]; items: T[]; keyOf: (i: T) => string; render: (i: T) => ReactNode }) {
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

  // ── Table columns (มุมมองตาราง) ──
  const dueCell = (date?: string, done?: boolean) => {
    if (!date) return <span className="text-gray-300">—</span>
    const color = getDueDateColor(date, done)
    return <span className={`text-xs px-1.5 py-0.5 rounded ${getDueDateBadgeClass(color)}`}>{getDueDateEmoji(color)} {formatDate(date)}</span>
  }
  const pinCell = (type: string, item: { id: number; Title: string }, onPin: () => void) => (
    <button onClick={e => { e.stopPropagation(); onPin() }} title={L('ปักหมุด', 'Pin')}
      className={`p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800 ${pinnedSet.has(`${type}|${item.Title}`) ? 'text-primary-600' : 'text-gray-300 hover:text-primary-600'}`}>
      <Pin size={13} />
    </button>
  )

  const ticketTableCols: Column<Ticket>[] = [
    { key: 'no', label: 'Ticket', sortValue: t => t.TicketNumber ?? '',
      render: t => <span className="text-xs font-mono text-gray-500">{t.TicketNumber || '—'}</span> },
    { key: 'title', label: tr('pd.projectName'), sortValue: t => t.Title,
      render: t => <span className="font-medium text-gray-900 dark:text-gray-100">{t.Title}</span> },
    { key: 'status', label: tr('common.status'), sortValue: t => t.Status,
      render: t => <Badge className={getStatusColor(t.Status)}>{label(t.Status)}</Badge> },
    { key: 'priority', label: tr('common.priority'), sortValue: t => t.Priority ?? '',
      render: t => <Badge className={getPriorityColor(t.Priority)}>{label(t.Priority)}</Badge> },
    { key: 'due', label: tr('common.dueDate'), sortValue: t => t.DueDate ?? '',
      render: t => dueCell(t.DueDate, t.Status === 'Closed') },
    { key: 'ack', label: '', align: 'right', render: t =>
      !t.IsAcknowledged && ['Agent', 'Supervisor', 'Boss', 'Admin'].includes(user?.role ?? '')
        ? <button onClick={e => { e.stopPropagation(); acknowledgeTicket(t) }} title={tr('common.acknowledge')}
            className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-400 hover:text-green-600"><CheckCircle2 size={14} /></button>
        : <CheckCircle2 size={14} className="text-green-500 inline" /> },
    ...(inHud ? [] : [{ key: 'pin', label: '', align: 'right' as const, render: (t: Ticket) => pinCell('Ticket', t, () => pinFocus('Ticket', t)) }]),
  ]

  const taskTableCols: Column<Task>[] = [
    { key: 'title', label: tr('pd.projectName'), sortValue: t => t.Title,
      render: t => <span className={`font-medium ${t.IsCompleted ? 'text-gray-400 line-through' : 'text-gray-900 dark:text-gray-100'}`}>{t.Title}</span> },
    { key: 'note', label: tr('common.note'), sortValue: t => t.TaskNote ?? '',
      render: t => <span className="text-xs text-gray-500 italic line-clamp-1 max-w-xs">{t.TaskNote || '—'}</span> },
    { key: 'status', label: tr('common.status'), sortValue: t => (t.IsCompleted ? 1 : 0),
      render: t => t.IsCompleted
        ? <Badge className="bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400">{L('เสร็จแล้ว', 'Done')}</Badge>
        : <Badge className="bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400">{L('กำลังทำ', 'In progress')}</Badge> },
    { key: 'due', label: tr('common.dueDate'), sortValue: t => t.DueDate ?? '',
      render: t => dueCell(t.DueDate, t.IsCompleted) },
    { key: 'remind', label: '', align: 'right', render: t => t.IsCompleted ? null : <span onClick={e => e.stopPropagation()} className="inline-flex"><TaskReminder taskId={t.id} title={t.Title} due={t.DueDate} /></span> },
    ...(inHud ? [] : [{ key: 'pin', label: '', align: 'right' as const, render: (t: Task) => pinCell('Task', t, () => pinFocus('Task', t)) }]),
  ]

  const incidentTableCols: Column<ProjectIncident>[] = [
    { key: 'title', label: tr('pd.projectName'), sortValue: i => i.Title,
      render: i => <span className="font-medium text-gray-900 dark:text-gray-100">{i.Title}</span> },
    { key: 'desc', label: tr('common.note'), sortValue: i => i.Description ?? '',
      render: i => <span className="text-xs text-gray-500 line-clamp-1 max-w-xs">{i.Description || '—'}</span> },
    { key: 'severity', label: L('ความรุนแรง', 'Severity'), sortValue: i => i.Severity ?? '',
      render: i => <Badge className={getSeverityColor(i.Severity)}>{label(i.Severity)}</Badge> },
    { key: 'status', label: tr('common.status'), sortValue: i => i.Status ?? '',
      render: i => <Badge className={getStatusColor(i.Status)}>{label(i.Status)}</Badge> },
    { key: 'date', label: tr('common.dueDate'), sortValue: i => i.IncidentDate ?? '',
      render: i => <span className="text-xs text-gray-500">{i.IncidentDate ? formatDate(i.IncidentDate) : '—'}</span> },
    ...(inHud ? [] : [{ key: 'pin', label: '', align: 'right' as const, render: (i: ProjectIncident) => pinCell('Incident', i, () => pinFocus('Incident', i)) }]),
  ]

  const TICKET_COLS = [
    { key: 'Open', label: label('Open'), color: 'bg-blue-500' },
    { key: 'In Progress', label: label('In Progress'), color: 'bg-amber-500' },
    { key: 'Pending', label: label('Pending'), color: 'bg-purple-500' },
    { key: 'Resolved', label: label('Resolved'), color: 'bg-green-500' },
    { key: 'Closed', label: label('Closed'), color: 'bg-gray-400' },
  ]
  const INCIDENT_COLS = [
    { key: 'Open', label: label('Open'), color: 'bg-red-500' },
    { key: 'In Progress', label: label('In Progress'), color: 'bg-amber-500' },
    { key: 'Resolved', label: label('Resolved'), color: 'bg-green-500' },
  ]
  const TASK_COLS = [
    { key: 'open', label: L('กำลังทำ', 'In progress'), color: 'bg-blue-500' },
    { key: 'done', label: L('เสร็จแล้ว', 'Done'), color: 'bg-green-500' },
  ]

  return (
    <div>
      {!inHud && <Header title={tr('mywork.header')} />}
      {/* กล่องรอรับงานอยู่ซ้ายครึ่งจอ — เห็นทันทีที่เข้าหน้านี้ว่ามีอะไรรอเราอยู่
          จอแคบกว่า lg เรียงลงล่าง โดยให้กล่องอยู่บน เพราะเป็นของที่ต้องตอบก่อน */}
      {/* ไม่มีงานรอรับ → ซ่อนกล่องทั้งกล่อง ให้รายการงานได้พื้นที่เต็ม · มีงานเข้ามาค่อยแสดง */}
      <div className={inHud ? 'space-y-3' : `p-4 md:p-6 grid grid-cols-1 ${ackRows.length ? 'lg:grid-cols-2' : ''} gap-4 items-start`}>
        {ackRows.length > 0 && <AckInbox rows={ackRows} loading={loading} onAcked={markAcked} compact={inHud} />}
        <div className="min-w-0">

        {/* Tabs */}
        <div className="flex gap-1 bg-gray-100 dark:bg-gray-800 rounded-xl p-1 mb-4 w-full md:w-fit">
          {(['tickets', 'tasks', 'incidents'] as TabType[]).map(t => (
            <button
              key={t}
              onClick={() => { setTab(t); setSearch(''); setStatusFilter('') }}
              className={`flex-1 md:flex-none px-3 md:px-4 py-1.5 rounded-lg text-sm font-medium transition-colors text-center ${
                tab === t ? 'bg-white dark:bg-gray-900 shadow text-gray-900 dark:text-gray-100' : 'text-gray-500'
              }`}
            >
              {t === 'tickets'
                ? `Tickets (${tabCounts.tickets})`
                : t === 'tasks'
                ? `Tasks (${tabCounts.tasks})`
                : `Incidents (${tabCounts.incidents})`}
            </button>
          ))}
        </div>

        {/* Filters */}
        <div className="flex flex-wrap gap-2 mb-4 items-center">
          <div className="relative w-full sm:w-48">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              placeholder={tr('common.search')}
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="pl-8 pr-3 py-1.5 text-sm border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 w-full"
            />
          </div>

          {tab === 'tickets' && (
            <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)}
              className="px-3 py-1.5 text-sm border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900">
              <option value="">{tr('common.allStatus')}</option>
              {['Open', 'In Progress', 'Pending', 'Resolved', 'Closed'].map(s => <option key={s} value={s}>{label(s)}</option>)}
            </select>
          )}
          {tab === 'incidents' && (
            <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)}
              className="px-3 py-1.5 text-sm border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900">
              <option value="">{tr('common.allStatus')}</option>
              {['Open', 'In Progress', 'Resolved'].map(s => <option key={s} value={s}>{label(s)}</option>)}
            </select>
          )}

          <div className="ml-auto"><ViewToggle mode={view} onChange={setView} /></div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[1fr_240px] gap-4 items-start">
        <div className="min-w-0">
        {/* Tickets */}
        {tab === 'tickets' && (
          loading
            ? <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">{Array.from({ length: 6 }).map((_, i) => <SkeletonRow key={i} />)}</div>
            : filteredTickets.length === 0
              ? <p className="text-center text-sm text-gray-400 py-12">{tr('mywork.noTickets')}</p>
              : view === 'table'
                ? <DataTable rows={filteredTickets} columns={ticketTableCols} rowKey={t => t.id}
                    onRowClick={t => navigate(`/tickets/${t.id}`, { state: { from: '/my-work' } })} emptyText={tr('mywork.noTickets')}
                    rowClass={t => getDueDateRowClass(getDueDateColor(t.DueDate, t.Status === 'Closed'))} />
                : <Columns cols={TICKET_COLS.filter(c => !DONE_TICKET_STATUSES.has(c.key))} items={filteredTickets} keyOf={t => t.Status} render={t => ticketCard(t)} />
        )}

        {/* Tasks */}
        {tab === 'tasks' && (
          loading
            ? <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">{Array.from({ length: 6 }).map((_, i) => <SkeletonRow key={i} />)}</div>
            : filteredTasks.length === 0
              ? <p className="text-center text-sm text-gray-400 py-12">{tr('mywork.noTasks')}</p>
              : view === 'table'
                ? <DataTable rows={filteredTasks} columns={taskTableCols} rowKey={t => t.id}
                    onRowClick={t => t.ProjectID && navigate(`/projects/${t.ProjectID}`)} emptyText={tr('mywork.noTasks')}
                    rowClass={t => getDueDateRowClass(getDueDateColor(t.DueDate, t.IsCompleted))} />
                : <Columns cols={TASK_COLS.filter(c => c.key !== 'done')} items={filteredTasks} keyOf={t => t.IsCompleted ? 'done' : 'open'} render={t => taskCard(t)} />
        )}

        {/* Incidents */}
        {tab === 'incidents' && (
          loading
            ? <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">{Array.from({ length: 6 }).map((_, i) => <SkeletonRow key={i} />)}</div>
            : filteredIncidents.length === 0
              ? <p className="text-center text-sm text-gray-400 py-12">{tr('mywork.noIncidents')}</p>
              : view === 'table'
                ? <DataTable rows={filteredIncidents} columns={incidentTableCols} rowKey={i => i.id}
                    onRowClick={i => navigate(`/incidents/${i.id}`, { state: { from: '/my-work' } })} emptyText={tr('mywork.noIncidents')} />
                : <Columns cols={INCIDENT_COLS.filter(c => c.key !== 'Resolved')} items={filteredIncidents} keyOf={i => i.Status} render={i => incidentCard(i)} />
        )}
        </div>
        {!loading && <DoneRail items={doneItems} />}
        </div>
        </div>
      </div>
    </div>
  )
}
