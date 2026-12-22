import { useEffect, useState, useMemo } from 'react'
import { seriesDates, periodLabel, repeatOptions, type Repeat } from '../../utils/taskSeries'
import { label as xlabel, L } from '../../i18n/labels'
import { dfLocale } from '../../utils/dateUtils'
import { HudDate, HudTime } from '../common/HudPickers'
import { meetingBody } from '../../utils/meetingBody'
import { appLink } from '../../utils/emailTemplate'
import {
  format, parseISO, startOfWeek, endOfWeek, startOfMonth, endOfMonth,
  addDays, addWeeks, addMonths, subWeeks, subMonths, isSameDay, isSameMonth,
  isToday, startOfDay, endOfDay,
} from 'date-fns'
import { ChevronLeft, ChevronRight, Video, MapPin, Plus } from 'lucide-react'
import { useOutlook } from '../../hooks/useOutlook'
import { useAppStore } from '../../store/useAppStore'
import { spGet, spCreate } from '../../services/sharepoint'
import { createCalendarEvent } from '../../services/graph'
import { Modal } from '../common/Modal'
import { Button } from '../common/Button'
import { SearchMultiSelect, SearchSelect } from '../common/SearchSelect'
import type { OutlookEvent } from '../../services/graph'
import type { Project } from '../../types/project'
import type { AgentProfile } from '../../types/common'
import type { Contract } from '../../types/ticket'
import { useT } from '../../i18n/useT'

type ViewMode = 'day' | 'week' | 'month'

function joinUrl(ev: OutlookEvent): string | null {
  return ev.onlineMeeting?.joinUrl ?? ev.onlineMeetingUrl ?? null
}

/** Parse Graph API dateTime string to local Date, accounting for timeZone field */
function parseGraphDate(dateTime: string, timeZone: string): Date {
  // If Graph returns UTC, append 'Z' so date-fns converts to local time correctly
  const isUtc = timeZone === 'UTC' || timeZone === 'utc'
  return parseISO(isUtc ? dateTime.replace(/Z?$/, 'Z') : dateTime)
}

function timeLabel(ev: OutlookEvent): string {
  if (ev.isAllDay) return L('ทั้งวัน', 'All day')
  const s = format(parseGraphDate(ev.start.dateTime, ev.start.timeZone), 'HH:mm')
  const e = format(parseGraphDate(ev.end.dateTime, ev.end.timeZone), 'HH:mm')
  return `${s} – ${e}`
}

/** Single event card used in Day and Week views */
function EventCard({ ev }: { ev: OutlookEvent }) {
  const url = joinUrl(ev)
  return (
    <div className="rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 space-y-1 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm font-medium text-gray-900 dark:text-gray-100 leading-snug flex-1">
          {ev.subject}
        </p>
        {url && (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={e => e.stopPropagation()}
            className="flex-shrink-0 flex items-center gap-1 text-xs font-medium text-white bg-primary-600 hover:bg-primary-700 rounded-md px-2 py-0.5 transition-colors"
          >
            <Video size={10} /> {L('เข้าร่วม', 'Join')}
          </a>
        )}
      </div>
      <p className="text-xs text-primary-600 dark:text-primary-400 font-medium">{timeLabel(ev)}</p>
      {ev.location?.displayName && (
        <p className="text-xs text-gray-400 flex items-center gap-1 truncate">
          <MapPin size={10} className="flex-shrink-0" />
          {ev.location.displayName}
        </p>
      )}
    </div>
  )
}

/** Day view: events for a single date */
function DayView({ date, events }: { date: Date; events: OutlookEvent[] }) {
  const tr = useT()
  const dayEvents = events.filter(ev =>
    isSameDay(parseGraphDate(ev.start.dateTime, ev.start.timeZone), date)
  )
  return (
    <div className="space-y-2">
      <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 pb-1">
        {format(date, 'EEEE d MMMM yyyy', { locale: dfLocale() })}
      </p>
      {dayEvents.length === 0
        ? <p className="text-sm text-gray-400 text-center py-6">{tr('cal.noEvents')}</p>
        : dayEvents.map(ev => <EventCard key={ev.id} ev={ev} />)
      }
    </div>
  )
}

/** Week view: grouped by day Mon–Sun */
function WeekView({ weekStart, events }: { weekStart: Date; events: OutlookEvent[] }) {
  const tr = useT()
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i))
  return (
    <div className="space-y-3">
      {days.map(day => {
        const dayEvents = events.filter(ev =>
          isSameDay(parseGraphDate(ev.start.dateTime, ev.start.timeZone), day)
        )
        return (
          <div key={day.toISOString()}>
            <div className={`flex items-center gap-2 mb-1.5 pb-1 border-b border-gray-300 dark:border-gray-600 ${
              isToday(day) ? 'text-primary-600' : 'text-gray-500 dark:text-gray-400'
            }`}>
              <span className={`text-xs font-bold w-6 h-6 flex items-center justify-center rounded-full ${
                isToday(day) ? 'bg-primary-600 text-white' : ''
              }`}>
                {format(day, 'd')}
              </span>
              <span className="text-xs font-medium">{format(day, 'EEEE', { locale: dfLocale() })}</span>
              {dayEvents.length > 0 && (
                <span className="ml-auto text-xs text-gray-400">{dayEvents.length} {tr('assets.items')}</span>
              )}
            </div>
            {dayEvents.length === 0
              ? <p className="text-xs text-gray-300 dark:text-gray-600 pl-1">—</p>
              : <div className="space-y-1.5">
                  {dayEvents.map(ev => <EventCard key={ev.id} ev={ev} />)}
                </div>
            }
          </div>
        )
      })}
    </div>
  )
}

/** Month view: calendar grid */
function MonthView({
  monthStart, events, onDayClick,
}: {
  monthStart: Date
  events: OutlookEvent[]
  onDayClick: (d: Date) => void
}) {
  const tr = useT()
  const gridStart = startOfWeek(monthStart, { weekStartsOn: 1 })
  const gridEnd = endOfWeek(endOfMonth(monthStart), { weekStartsOn: 1 })
  const days: Date[] = []
  let cur = gridStart
  while (cur <= gridEnd) {
    days.push(cur)
    cur = addDays(cur, 1)
  }

  const DOW = [tr('cal.dowMon'), tr('cal.dowTue'), tr('cal.dowWed'), tr('cal.dowThu'), tr('cal.dowFri'), tr('cal.dowSat'), tr('cal.dowSun')]

  return (
    <div>
      {/* Day-of-week header */}
      <div className="grid grid-cols-7 mb-1">
        {DOW.map(d => (
          <div key={d} className="text-center text-[10px] font-medium text-gray-400 py-1">{d}</div>
        ))}
      </div>
      {/* Day cells */}
      <div className="grid grid-cols-7 gap-px bg-gray-300 dark:bg-gray-600 rounded-lg overflow-hidden border border-gray-300 dark:border-gray-600">
        {days.map(day => {
          const dayEvents = events.filter(ev =>
            isSameDay(parseGraphDate(ev.start.dateTime, ev.start.timeZone), day)
          )
          const hasJoin = dayEvents.some(ev => joinUrl(ev))
          const inMonth = isSameMonth(day, monthStart)
          return (
            <button
              key={day.toISOString()}
              onClick={() => onDayClick(day)}
              className={`bg-white dark:bg-gray-900 min-h-[48px] p-1 text-left transition-colors hover:bg-primary-50 dark:hover:bg-primary-900/20 ${
                !inMonth ? 'opacity-30' : ''
              }`}
            >
              <span className={`text-xs font-medium flex items-center justify-center w-5 h-5 rounded-full ${
                isToday(day)
                  ? 'bg-primary-600 text-white'
                  : 'text-gray-700 dark:text-gray-300'
              }`}>
                {format(day, 'd')}
              </span>
              {/* Event dots / chips */}
              <div className="mt-0.5 space-y-0.5">
                {dayEvents.slice(0, 2).map(ev => (
                  <div
                    key={ev.id}
                    className={`text-[9px] leading-tight truncate rounded px-1 py-px ${
                      joinUrl(ev)
                        ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300'
                        : 'bg-primary-100 text-primary-700 dark:bg-primary-900/40 dark:text-primary-300'
                    }`}
                  >
                    {ev.subject}
                  </div>
                ))}
                {dayEvents.length > 2 && (
                  <div className="text-[9px] text-gray-400">+{dayEvents.length - 2}</div>
                )}
              </div>
              {hasJoin && dayEvents.length === 0 && null}
            </button>
          )
        })}
      </div>
    </div>
  )
}

const EMPTY_TASK = {
  title: '', date: '', startTime: '09:00', endTime: '10:00', note: '',
  taskType: 'personal' as 'personal' | 'project',
  projectId: '',
  isOnlineMeeting: false,
  externalAttendees: '',
  repeat: 'none' as Repeat, repeatCount: '12', repeatUntil: '', repeatLabel: true,
}

export function OutlookCalendar({ formOnly }: { formOnly?: { date: Date; onClose: () => void } } = {}) {
  const { events, loading, fetchRange } = useOutlook()
  const { user, addToast } = useAppStore()
  const tr = useT()
  const [view, setView] = useState<ViewMode>('month')
  const [cursor, setCursor] = useState(new Date())

  // Task modal
  const [showTaskModal, setShowTaskModal] = useState(!!formOnly)
  const [taskForm, setTaskForm] = useState(() => ({ ...EMPTY_TASK, ...(formOnly ? { date: format(formOnly.date, 'yyyy-MM-dd') } : {}) }))
  const [projects, setProjects] = useState<Project[]>([])
  const [activeProjectsOnly, setActiveProjectsOnly] = useState(true)
  const [saving, setSaving] = useState(false)
  const [agents, setAgents] = useState<AgentProfile[]>([])
  const [contracts, setContracts] = useState<Contract[]>([])
  const [internalEmails, setInternalEmails] = useState<string[]>([])
  const [customerEmails, setCustomerEmails] = useState<string[]>([])

  useEffect(() => {
    spGet<Project>('PM_Projects', undefined, undefined, 'Title asc')
      .then(setProjects).catch(() => {})
    spGet<AgentProfile>('HD_AgentProfiles', undefined, undefined, 'Title asc')
      .then(setAgents).catch(() => {})
    spGet<Contract>('HD_Contracts', "Status ne 'Expired'", undefined, 'Title asc')
      .then(setContracts).catch(() => {})
  }, [])

  const internalOptions = agents
    .map(a => ({ value: a.EmailText ?? '', label: `${a.Title}${a.SupportGroup ? ` · ${a.SupportGroup}` : ''}` }))
    .filter(o => o.value)
  const customerOptions = contracts
    .filter(c => c.CustomerEmail)
    .map(c => ({ value: c.CustomerEmail ?? '', label: `${c.Title}${c.Company ? ` (${c.Company})` : ''}` }))
    .filter(o => o.value)

  function openTaskModal(date?: Date) {
    setTaskForm({ ...EMPTY_TASK, date: format(date ?? new Date(), 'yyyy-MM-dd') })
    setInternalEmails([]); setCustomerEmails([])
    setShowTaskModal(true)
  }

  async function submitTask(e: React.FormEvent) {
    e.preventDefault()
    if (!user) return
    if (taskForm.taskType === 'project' && !taskForm.projectId) {
      addToast('error', L('กรุณาเลือกโครงการ', 'Please select a project'))
      return
    }
    const rep = taskForm.repeat !== 'none'
    const dates = rep ? seriesDates(taskForm.date, taskForm.repeat, Number(taskForm.repeatCount) || 1, taskForm.repeatUntil || undefined) : [taskForm.date]
    setSaving(true)
    try {
      if (taskForm.taskType === 'project') {
        // Project task → save to SharePoint PM_Tasks · งานซ้ำ = สร้าง Task แยกทุกรอบล่วงหน้า
        for (const d of dates) {
          await spCreate('PM_Tasks', {
            Title:          rep && taskForm.repeatLabel ? `${taskForm.title} · ${periodLabel(d, taskForm.repeat)}` : taskForm.title,
            ProjectID:      Number(taskForm.projectId),
            IsCompleted:    false,
            IsAcknowledged: false,
            AssignedTo:     user.displayName,
            AssignedEmail:  user.email,
            DueDate:        `${d}T${taskForm.endTime}:00`,
            TaskNote:       taskForm.note || undefined,
          })
        }
      }
      // Always create Outlook Calendar event
      await createCalendarEvent({
        subject:         taskForm.title,
        start:           `${taskForm.date}T${taskForm.startTime}:00`,
        end:             `${taskForm.date}T${taskForm.endTime}:00`,
        bodyHtml:        meetingBody({
          kind: taskForm.taskType === 'project' ? 'Task' : 'Meeting',
          title: taskForm.title,
          projectName: projects.find(p => String(p.id) === taskForm.projectId)?.Title,
          assigneeName: taskForm.taskType === 'project' ? user.displayName : undefined,
          description: taskForm.note, organizer: user.displayName,
          link: taskForm.taskType === 'project' && taskForm.projectId ? appLink(`/projects/${taskForm.projectId}`) : undefined,
          isOnlineMeeting: taskForm.isOnlineMeeting,
        }),
        attendees:       [...internalEmails, ...customerEmails, ...taskForm.externalAttendees.split(/[,;\s]+/).map(s => s.trim()).filter(Boolean)],
        isOnlineMeeting: taskForm.isOnlineMeeting,
        // นัดซ้ำเป็น series เดียวใน Outlook (ไม่ใช่นัดแยกหลายสิบอัน)
        ...(rep && taskForm.repeat !== 'none' ? { recurrence: { repeat: taskForm.repeat, count: dates.length, until: taskForm.repeatUntil || undefined } } : {}),
      })
      addToast('success', rep
        ? L(`สร้างงานซ้ำ ${dates.length} รอบ${taskForm.taskType === 'project' ? ' (Task + นัดซ้ำใน Calendar)' : ' ใน Calendar'} แล้ว`, `Created ${dates.length} recurring ${taskForm.taskType === 'project' ? 'Tasks + Calendar series' : 'Calendar events'}`)
        : taskForm.taskType === 'project' ? L('สร้าง Task และเพิ่มใน Calendar แล้ว', 'Task created and added to Calendar') : L('เพิ่มนัดหมายใน Calendar แล้ว', 'Meeting added to Calendar'))
      closeTask()
    } catch {
      addToast('error', L('เกิดข้อผิดพลาด กรุณาลองใหม่', 'Something went wrong. Please try again.'))
    } finally { setSaving(false) }
  }



  // Compute date range to fetch based on view
  const { rangeStart, rangeEnd, label } = useMemo(() => {
    if (view === 'day') {
      const s = startOfDay(cursor)
      const e = endOfDay(cursor)
      return {
        rangeStart: s, rangeEnd: e,
        label: format(cursor, 'd MMMM yyyy', { locale: dfLocale() }),
      }
    }
    if (view === 'week') {
      const s = startOfWeek(cursor, { weekStartsOn: 1 })
      const e = endOfWeek(cursor, { weekStartsOn: 1 })
      return {
        rangeStart: s, rangeEnd: e,
        label: `${format(s, 'd MMM', { locale: dfLocale() })} – ${format(e, 'd MMM yyyy', { locale: dfLocale() })}`,
      }
    }
    // month
    const s = startOfMonth(cursor)
    const e = endOfMonth(cursor)
    return {
      rangeStart: startOfWeek(s, { weekStartsOn: 1 }),
      rangeEnd: endOfWeek(e, { weekStartsOn: 1 }),
      label: format(cursor, 'MMMM yyyy', { locale: dfLocale() }),
    }
  }, [view, cursor])

  useEffect(() => {
    fetchRange(rangeStart, rangeEnd)
  }, [rangeStart, rangeEnd, fetchRange])

  function navigate(dir: 1 | -1) {
    if (view === 'day') setCursor(d => addDays(d, dir))
    else if (view === 'week') setCursor(d => (dir === 1 ? addWeeks(d, 1) : subWeeks(d, 1)))
    else setCursor(d => (dir === 1 ? addMonths(d, 1) : subMonths(d, 1)))
  }

  function goToday() { setCursor(new Date()) }

  // Month view: clicking a day switches to day view
  function handleDayClick(day: Date) {
    setCursor(day)
    setView('day')
  }

  const weekStart = startOfWeek(cursor, { weekStartsOn: 1 })
  const monthStart = startOfMonth(cursor)

  function closeTask() { setShowTaskModal(false); formOnly?.onClose() }
  const taskModal = (
      <Modal hud={!!formOnly} open={showTaskModal} onClose={() => closeTask()} title={tr('cal.newTask')} size="sm">
        <form onSubmit={submitTask} className="space-y-4">

          {/* Personal / Project toggle */}
          <div className="flex gap-1 bg-gray-100 dark:bg-gray-800 rounded-lg p-1">
            {(['personal', 'project'] as const).map(t => (
              <button key={t} type="button"
                onClick={() => setTaskForm(f => ({ ...f, taskType: t, projectId: '' }))}
                className={`flex-1 py-1.5 rounded-md text-sm font-medium transition-colors ${
                  taskForm.taskType === t
                    ? 'bg-white dark:bg-gray-900 shadow text-gray-900 dark:text-gray-100'
                    : 'text-gray-500'
                }`}>
                {t === 'personal' ? tr('cal.personal') : tr('cal.inProject')}
              </button>
            ))}
          </div>

          {/* Project dropdown */}
          {taskForm.taskType === 'project' && (
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-xs text-gray-400">{tr('cal.project')}</span>
                <label className="flex items-center gap-1.5 text-xs text-gray-500 cursor-pointer select-none">
                  <input type="checkbox" checked={activeProjectsOnly} onChange={e => setActiveProjectsOnly(e.target.checked)} className="w-3 h-3 accent-primary-600" />
                  {tr('cal.onlyActive')}
                </label>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-base">📁</span>
                <SearchSelect className="flex-1 min-w-0" value={taskForm.projectId} placeholder={tr('cal.selectProject')}
                  onChange={v => setTaskForm(f => ({ ...f, projectId: v }))}
                  options={(activeProjectsOnly ? projects.filter(p => p.Status === 'Active') : projects).map(p => ({
                    value: String(p.id),
                    label: `${p.Title}${p.Status !== 'Active' ? ` [${xlabel(p.Status)}]` : ''}${p.Company ? ` (${p.Company})` : ''}`,
                  }))} />
              </div>
            </div>
          )}

          {/* Title */}
          <input
            required
            autoFocus
            value={taskForm.title}
            onChange={e => setTaskForm(f => ({ ...f, title: e.target.value }))}
            className="w-full px-0 py-1 text-base font-medium border-0 border-b-2 border-gray-200 dark:border-gray-700 bg-transparent focus:outline-none focus:border-primary-500 placeholder-gray-300 dark:placeholder-gray-600"
            placeholder={tr('cal.taskNamePlaceholder')}
          />

          {/* Date + Time */}
          <div className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400">
            <span className="text-base">🗓</span>
            <HudDate value={taskForm.date} onChange={v => setTaskForm(f => ({ ...f, date: v }))} className="max-w-[16rem]" />
          </div>

          <div className="flex items-center gap-3 text-sm">
            <span className="text-base">🕐</span>
            <div className="flex items-center gap-2">
              <HudTime value={taskForm.startTime} onChange={v => setTaskForm(f => ({ ...f, startTime: v }))} className="w-28" />
              <span className="text-gray-400">–</span>
              <HudTime value={taskForm.endTime} onChange={v => setTaskForm(f => ({ ...f, endTime: v }))} className="w-28" />
            </div>
          </div>

          {/* ทำซ้ำตามรอบ */}
          <div className="flex items-start gap-2">
            <span className="text-base mt-1">🔁</span>
            <div className="flex-1 space-y-2">
              <select value={taskForm.repeat} onChange={e => setTaskForm(f => ({ ...f, repeat: e.target.value as Repeat }))}
                className="w-full text-sm border border-gray-200 dark:border-gray-700 rounded-lg px-2 py-1.5 bg-white dark:bg-gray-900">
                {repeatOptions().map(([v, t]) => <option key={v} value={v}>{t}</option>)}
              </select>
              {taskForm.repeat !== 'none' && (() => {
                const dates = taskForm.date ? seriesDates(taskForm.date, taskForm.repeat, Number(taskForm.repeatCount) || 1, taskForm.repeatUntil || undefined) : []
                return <>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-xs text-gray-500">{L('จำนวนรอบ', 'Occurrences')}
                      <input type="number" min="2" max="60" value={taskForm.repeatCount} disabled={!!taskForm.repeatUntil}
                        onChange={e => setTaskForm(f => ({ ...f, repeatCount: e.target.value }))}
                        className="mt-1 w-full text-sm border border-gray-200 dark:border-gray-700 rounded-lg px-2 py-1.5 bg-white dark:bg-gray-900" /></label>
                    <label className="text-xs text-gray-500">{L('หรือจนถึงวันที่', 'Or until')}
                      <HudDate value={taskForm.repeatUntil} onChange={v => setTaskForm(f => ({ ...f, repeatUntil: v }))} /></label>
                  </div>
                  {taskForm.taskType === 'project' && (
                    <label className="flex items-center gap-2 text-xs text-gray-600 dark:text-gray-300">
                      <input type="checkbox" checked={taskForm.repeatLabel} onChange={e => setTaskForm(f => ({ ...f, repeatLabel: e.target.checked }))} />
                      {L('ต่อท้ายชื่อ Task ด้วยรอบ', 'Append the period to Task titles')}
                    </label>
                  )}
                  <p className="text-xs text-primary-600">📅 {L(`${dates.length} รอบ`, `${dates.length} occurrences`)}: {dates.slice(0, 4).map(d => periodLabel(d, taskForm.repeat)).join(', ')}{dates.length > 4 ? ` … ${periodLabel(dates[dates.length - 1], taskForm.repeat)}` : ''}</p>
                </>
              })()}
            </div>
          </div>

          {/* Note */}
          <div className="flex items-start gap-2">
            <span className="text-base mt-1">📝</span>
            <textarea
              value={taskForm.note}
              onChange={e => setTaskForm(f => ({ ...f, note: e.target.value }))}
              rows={3}
              placeholder={tr('cal.notePlaceholder')}
              className="flex-1 border-0 bg-transparent focus:outline-none text-sm text-gray-700 dark:text-gray-300 placeholder-gray-300 dark:placeholder-gray-600 resize-none"
            />
          </div>

          {/* Teams online meeting */}
          <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300 cursor-pointer">
            <input type="checkbox" checked={taskForm.isOnlineMeeting}
              onChange={e => setTaskForm(f => ({ ...f, isOnlineMeeting: e.target.checked }))}
              className="rounded accent-primary-600" />
            <span className="text-base">💻</span> {tr('cal.addTeams')}
          </label>

          {/* Attendees — shown only after checking Teams */}
          {taskForm.isOnlineMeeting && (
            <div className="space-y-2">
              <SearchMultiSelect label={tr('dtm.attendeesInternal')} options={internalOptions} selected={internalEmails}
                onToggle={v => setInternalEmails(prev => prev.includes(v) ? prev.filter(x => x !== v) : [...prev, v])} />
              <SearchMultiSelect label={tr('dtm.attendeesCustomer')} options={customerOptions} selected={customerEmails}
                onToggle={v => setCustomerEmails(prev => prev.includes(v) ? prev.filter(x => x !== v) : [...prev, v])} />
              <input
                value={taskForm.externalAttendees}
                onChange={e => setTaskForm(f => ({ ...f, externalAttendees: e.target.value }))}
                placeholder={tr('dtm.externalPlaceholder')}
                className="w-full border border-gray-200 dark:border-gray-700 rounded-lg px-3 py-2 bg-white dark:bg-gray-900 focus:outline-none focus:ring-2 focus:ring-primary-500 text-sm"
              />
            </div>
          )}

          {/* Footer */}
          <div className="flex justify-end gap-2 pt-2 border-t border-gray-100 dark:border-gray-800">
            <Button type="button" variant="outline" size="sm" onClick={() => closeTask()}>
              {tr('common.cancel')}
            </Button>
            <Button type="submit" size="sm" disabled={saving}>
              {saving ? tr('common.saving') : tr('common.save')}
            </Button>
          </div>
        </form>
      </Modal>
  )
  if (formOnly) return taskModal

  return (
    <div className="space-y-3">
      {/* View switcher */}
      <div className="flex items-center gap-1 bg-gray-100 dark:bg-gray-800 rounded-lg p-0.5">
        {(['day', 'week', 'month'] as ViewMode[]).map(v => (
          <button
            key={v}
            onClick={() => setView(v)}
            className={`flex-1 py-1 rounded-md text-xs font-medium transition-colors ${
              view === v
                ? 'bg-white dark:bg-gray-900 shadow text-gray-900 dark:text-gray-100'
                : 'text-gray-500 hover:text-gray-700 dark:hover:text-gray-300'
            }`}
          >
            {v === 'day' ? tr('cal.day') : v === 'week' ? tr('cal.week') : tr('cal.month')}
          </button>
        ))}
      </div>

      {/* Navigation */}
      <div className="flex items-center justify-between gap-2">
        <button
          onClick={() => openTaskModal(cursor)}
          className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-primary-600 hover:bg-primary-700 text-white rounded-lg transition-colors"
        >
          <Plus size={12} /> Task
        </button>
        <button
          onClick={() => navigate(-1)}
          className="p-1 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-500 transition-colors"
        >
          <ChevronLeft size={16} />
        </button>
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-gray-700 dark:text-gray-300">{label}</span>
          <button
            onClick={goToday}
            className="text-[10px] px-2 py-0.5 rounded-full border border-primary-300 dark:border-primary-700 text-primary-600 dark:text-primary-400 hover:bg-primary-50 dark:hover:bg-primary-900/20 transition-colors font-medium"
          >
            {tr('cal.today')}
          </button>
        </div>
        <button
          onClick={() => navigate(1)}
          className="p-1 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-500 transition-colors"
        >
          <ChevronRight size={16} />
        </button>
      </div>

      {/* Calendar content */}
      {loading ? (
        <div className="space-y-2">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-14 bg-gray-100 dark:bg-gray-800 rounded-lg animate-pulse" />
          ))}
        </div>
      ) : (
        <>
          {view === 'day' && <DayView date={cursor} events={events} />}
          {view === 'week' && <WeekView weekStart={weekStart} events={events} />}
          {view === 'month' && (
            <MonthView monthStart={monthStart} events={events} onDayClick={handleDayClick} />
          )}
        </>
      )}

      {taskModal}
    </div>
  )
}
