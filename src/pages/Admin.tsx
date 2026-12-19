import { useEffect, useState, useRef } from 'react'
import { L, label } from '../i18n/labels'
import { useSearchParams } from 'react-router-dom'
import { Plus, Trash2, CalendarDays, Megaphone, Pencil, ToggleLeft, ToggleRight, Plane, Mail, Eye, Users } from 'lucide-react'
import { Header } from '../components/layout/Header'
import { Badge } from '../components/common/Badge'
import { Button } from '../components/common/Button'
import { Card } from '../components/common/Card'
import { Modal } from '../components/common/Modal'
import { SkeletonRow } from '../components/common/Skeleton'
import { PagePermissionsPanel } from '../components/admin/PagePermissionsPanel'
import { OfficeMapEditor } from '../components/admin/OfficeMapEditor'
import { TeamStatusVisibility } from '../components/team/TeamStatusVisibility'
import { visibleAdminTools, type AdminTool } from '../utils/adminTools'
import { spGet, spCreate, spDelete, spUpdate } from '../services/sharepoint'
import { clearEmailTemplateCache } from '../services/emailService'
import { appLink, escapeHtml } from '../utils/emailTemplate'
import type { EmailTemplate } from '../services/emailService'
import { deleteCalendarEvent } from '../services/graph'
import { sendHolidayInvite, withinLead, INVITE_LEAD_DAYS } from '../utils/holidayInvites'
import { useAppStore } from '../store/useAppStore'
import type { Holiday, Announcement, AgentProfile, LeaveQuota } from '../types/common'
import { formatDate } from '../utils/dateUtils'
import { useT } from '../i18n/useT'

const HOLIDAY_TYPES: Holiday['HolidayType'][] = ['ราชการ', 'บริษัท']
const EMPTY_FORM = { title: '', holidayDate: '', holidayType: 'บริษัท' as Holiday['HolidayType'] }

const EMPTY_ANN = { title: '', message: '', isActive: true, sortOrder: 0 }

type AdminTab = AdminTool

export default function Admin() {
  const { addToast, user, editPages } = useAppStore()
  // เข้าหน้า Admin ได้ ≠ ใช้ได้ทุกเครื่องมือ — role Admin เห็นหมด · คนอื่นเห็นเฉพาะที่ได้รับสิทธิ์
  const ADMIN_TABS = visibleAdminTools(user?.role === 'Admin', editPages)
  const tr = useT()

  // Holidays state
  const [holidays, setHolidays] = useState<Holiday[]>([])
  const [loading, setLoading] = useState(true)
  const [showAdd, setShowAdd] = useState(false)
  const [form, setForm] = useState({ ...EMPTY_FORM })
  const [saving, setSaving] = useState(false)
  const [yearFilter, setYearFilter] = useState(String(new Date().getFullYear()))

  // Announcements state
  const [announcements, setAnnouncements] = useState<Announcement[]>([])
  const [annLoading, setAnnLoading] = useState(true)
  const [showAnnModal, setShowAnnModal] = useState(false)
  const [editingAnn, setEditingAnn] = useState<Announcement | null>(null)
  const [annForm, setAnnForm] = useState({ ...EMPTY_ANN })
  const [savingAnn, setSavingAnn] = useState(false)

  function load() {
    setLoading(true)
    spGet<Holiday>('HD_Holidays', undefined, undefined, 'HolidayDate asc', 200)
      .then(setHolidays).catch(() => {}).finally(() => setLoading(false))
  }

  function loadAnn() {
    setAnnLoading(true)
    spGet<Announcement>('HD_Announcements', undefined, undefined, 'SortOrder asc', 200)
      .then(setAnnouncements).catch(() => {}).finally(() => setAnnLoading(false))
  }

  // Leave quota state (per-employee)
  const [agentsList, setAgentsList] = useState<AgentProfile[]>([])
  const [savingApprover, setSavingApprover] = useState<number | null>(null)
  const [quotaEmail, setQuotaEmail] = useState('')      // พนักงานที่เลือก
  const [quotas, setQuotas] = useState<LeaveQuota[]>([]) // โควต้าของพนักงานที่เลือก
  const [quotaLoading, setQuotaLoading] = useState(false)
  const [qForm, setQForm] = useState({ title: '', days: '' })
  const [savingQuota, setSavingQuota] = useState(false)

  const LEAVE_TYPES = ['ลาพักร้อน', 'ลาป่วย', 'ลากิจ', 'ลาคลอด', 'ลาอื่นๆ']

  function loadAgentsList() {
    // ShowInTeamStatus เป็นคอลัมน์ใหม่ — ถ้ายังไม่ได้สร้าง $select จะพัง จึง fallback เป็นชุดเดิม
    spGet<AgentProfile>('HD_AgentProfiles', undefined, 'Id,Title,EmailText,Role,ApproverEmail,ShowInTeamStatus', 'Title asc', 500)
      .then(setAgentsList)
      .catch(() => {
        spGet<AgentProfile>('HD_AgentProfiles', undefined, 'Id,Title,EmailText,Role,ApproverEmail', 'Title asc', 500)
          .then(setAgentsList).catch(() => {})
      })
  }

  // เปิด/ปิดการแสดงรายคนในหน้า "สถานะทีม" (เช่น ซ่อนผู้บริหาร)
  function loadQuotas(email: string) {
    if (!email) { setQuotas([]); return }
    setQuotaLoading(true)
    spGet<LeaveQuota>('HD_LeaveQuota', `EmployeeEmail eq '${email}'`, 'Id,Title,Days,EmployeeEmail', 'Title asc', 100)
      .then(setQuotas).catch(() => {}).finally(() => setQuotaLoading(false))
  }

  async function addQuota(e: React.FormEvent) {
    e.preventDefault()
    if (!quotaEmail) { addToast('error', L('เลือกพนักงานก่อน', 'Select an employee first')); return }
    if (!qForm.title.trim() || qForm.days === '') return
    if (quotas.some(q => q.Title === qForm.title.trim())) { addToast('error', L('ประเภทนี้มีอยู่แล้ว', 'This type already exists')); return }
    setSavingQuota(true)
    try {
      await spCreate('HD_LeaveQuota', { Title: qForm.title.trim(), Days: Number(qForm.days), EmployeeEmail: quotaEmail })
      setQForm({ title: '', days: '' })
      addToast('success', L('เพิ่มโควต้าวันลาแล้ว', 'Leave quota added'))
      loadQuotas(quotaEmail)
    } catch { addToast('error', L('เกิดข้อผิดพลาด', 'An error occurred')) } finally { setSavingQuota(false) }
  }

  async function updateQuotaDays(q: LeaveQuota, days: number) {
    if (days === q.Days) return
    setQuotas(prev => prev.map(x => x.id === q.id ? { ...x, Days: days } : x))
    try { await spUpdate('HD_LeaveQuota', q.id, { Days: days }) }
    catch { addToast('error', L('บันทึกไม่สำเร็จ', 'Save failed')); loadQuotas(quotaEmail) }
  }

  async function deleteQuota(id: number, title: string) {
    if (!window.confirm(L(`ลบโควต้า "${title}"?`, `Delete quota "${label(title)}"?`))) return
    try {
      await spDelete('HD_LeaveQuota', id)
      setQuotas(prev => prev.filter(q => q.id !== id))
      addToast('success', L('ลบแล้ว', 'Deleted'))
    } catch { addToast('error', L('เกิดข้อผิดพลาด', 'An error occurred')) }
  }

  // คัดลอกโควต้าเริ่มต้นให้พนักงานที่เลือก (เฉพาะประเภทที่ยังไม่มี)
  async function applyDefaultQuota() {
    if (!quotaEmail) { addToast('error', L('เลือกพนักงานก่อน', 'Select an employee first')); return }
    const defaults: Record<string, number> = { 'ลาพักร้อน': 6, 'ลาป่วย': 30, 'ลากิจ': 3 }
    const missing = Object.entries(defaults).filter(([t]) => !quotas.some(q => q.Title === t))
    if (missing.length === 0) { addToast('error', L('มีครบแล้ว', 'All defaults already exist')); return }
    setSavingQuota(true)
    try {
      for (const [title, days] of missing) {
        await spCreate('HD_LeaveQuota', { Title: title, Days: days, EmployeeEmail: quotaEmail })
      }
      addToast('success', L(`เพิ่มโควต้าเริ่มต้น ${missing.length} ประเภทแล้ว`, `Added ${missing.length} default quota types`))
      loadQuotas(quotaEmail)
    } catch { addToast('error', L('เกิดข้อผิดพลาด', 'An error occurred')) } finally { setSavingQuota(false) }
  }

  // Home video (HD_Options Category=HomeVideo, single row)
  const [videoUrl, setVideoUrl] = useState('')
  const [videoRowId, setVideoRowId] = useState<number | null>(null)
  const [savingVideo, setSavingVideo] = useState(false)

  function loadVideo() {
    spGet<{ id: number; Title: string; Category: string }>('HD_Options', "Category eq 'HomeVideo'", 'Id,Title,Category')
      .then(rows => { if (rows[0]) { setVideoRowId(rows[0].id); setVideoUrl(rows[0].Title || '') } })
      .catch(() => {})
  }

  async function saveVideo() {
    setSavingVideo(true)
    try {
      if (videoRowId) await spUpdate('HD_Options', videoRowId, { Title: videoUrl })
      else {
        const res = await spCreate('HD_Options', { Title: videoUrl, Category: 'HomeVideo', SortOrder: 0 })
        setVideoRowId(res.id)
      }
      addToast('success', L('บันทึกวิดีโอหน้าหลักแล้ว', 'Home video saved'))
    } catch { addToast('error', L('เกิดข้อผิดพลาด', 'An error occurred')) } finally { setSavingVideo(false) }
  }

  useEffect(() => { load(); loadAnn(); loadVideo(); loadAgentsList() }, [])
  useEffect(() => { loadQuotas(quotaEmail) }, [quotaEmail])

  async function addHoliday(e: React.FormEvent) {
    e.preventDefault()
    if (!form.title || !form.holidayDate) return
    setSaving(true)
    try {
      await spCreate('HD_Holidays', {
        Title: form.title,
        HolidayDate: form.holidayDate,
        HolidayType: form.holidayType,
      })

      // Calendar invite ให้ทุกคน: ถึงช่วง 1 เดือนก่อนวันหยุดแล้ว → ส่งเลย · ยังไกล → ระบบส่งเองเมื่อเหลือ 1 เดือน
      if (withinLead({ HolidayDate: form.holidayDate })) {
        try {
          const [created] = await spGet<Holiday>('HD_Holidays', `Title eq '${form.title.replace(/'/g, "''")}' and HolidayDate eq '${form.holidayDate}'`)
          const n = created ? await sendHolidayInvite(created) : 0
          addToast('success', L(`เพิ่มวันหยุดและส่ง Calendar invite ให้ทีม ${n} คนแล้ว`, `Holiday added and Calendar invite sent to ${n} team members`))
        } catch {
          addToast('success', L('เพิ่มวันหยุดสำเร็จ (Calendar invite ไม่สำเร็จ — ระบบจะลองส่งใหม่เอง)', 'Holiday added (Calendar invite failed — the system will retry automatically)'))
        }
      } else {
        addToast('success', L(`เพิ่มวันหยุดแล้ว — จะส่ง Calendar invite ให้ทุกคนอัตโนมัติล่วงหน้า ${INVITE_LEAD_DAYS} วัน`, `Holiday added — a Calendar invite will be sent to everyone automatically ${INVITE_LEAD_DAYS} days ahead`))
      }

      setForm({ ...EMPTY_FORM })
      setShowAdd(false)
      load()
    } catch { addToast('error', L('เกิดข้อผิดพลาด', 'An error occurred')) } finally { setSaving(false) }
  }

  async function deleteHoliday(id: number, title: string, calEventId?: string) {
    if (!window.confirm(L(`ลบ "${title}"?\nจะยกเลิก Calendar event ของทีมด้วย`, `Delete "${title}"?\nThe team's Calendar event will also be cancelled`))) return
    try {
      // ลบ Calendar event (ส่ง cancellation ให้ attendees อัตโนมัติ)
      if (calEventId && !calEventId.startsWith('pending:')) {
        try { await deleteCalendarEvent(calEventId) } catch { /* non-critical */ }
      }
      await spDelete('HD_Holidays', id)
      setHolidays(prev => prev.filter(h => h.id !== id))
      addToast('success', calEventId ? L('ลบวันหยุดและยกเลิก Calendar event แล้ว', 'Holiday deleted and Calendar event cancelled') : L('ลบวันหยุดแล้ว', 'Holiday deleted'))
    } catch { addToast('error', L('เกิดข้อผิดพลาด', 'An error occurred')) }
  }

  function openNewAnn() {
    setEditingAnn(null)
    setAnnForm({ ...EMPTY_ANN })
    setShowAnnModal(true)
  }

  function openEditAnn(ann: Announcement) {
    setEditingAnn(ann)
    setAnnForm({ title: ann.Title, message: ann.Message, isActive: ann.IsActive, sortOrder: ann.SortOrder })
    setShowAnnModal(true)
  }

  async function saveAnn(e: React.FormEvent) {
    e.preventDefault()
    if (!annForm.title.trim() || !annForm.message.trim()) return
    setSavingAnn(true)
    const payload = {
      Title: annForm.title,
      Message: annForm.message,
      IsActive: annForm.isActive,
      SortOrder: Number(annForm.sortOrder),
    }
    try {
      if (editingAnn) {
        await spUpdate('HD_Announcements', editingAnn.id, payload)
        addToast('success', L('บันทึกสำเร็จ', 'Saved'))
      } else {
        await spCreate('HD_Announcements', payload)
        addToast('success', L('เพิ่มประกาศสำเร็จ', 'Announcement added'))
      }
      setShowAnnModal(false)
      loadAnn()
    } catch { addToast('error', L('เกิดข้อผิดพลาด', 'An error occurred')) } finally { setSavingAnn(false) }
  }

  async function toggleAnn(ann: Announcement) {
    try {
      await spUpdate('HD_Announcements', ann.id, { IsActive: !ann.IsActive })
      setAnnouncements(prev => prev.map(a => a.id === ann.id ? { ...a, IsActive: !a.IsActive } : a))
    } catch { addToast('error', L('เกิดข้อผิดพลาด', 'An error occurred')) }
  }

  async function deleteAnn(id: number, title: string) {
    if (!window.confirm(L(`ลบ "${title}"?`, `Delete "${title}"?`))) return
    try {
      await spDelete('HD_Announcements', id)
      setAnnouncements(prev => prev.filter(a => a.id !== id))
      addToast('success', L('ลบประกาศแล้ว', 'Announcement deleted'))
    } catch { addToast('error', L('เกิดข้อผิดพลาด', 'An error occurred')) }
  }

  const years = [...new Set(holidays.map(h => h.HolidayDate?.slice(0, 4)).filter(Boolean))].sort()
  const filtered = yearFilter
    ? holidays.filter(h => h.HolidayDate?.startsWith(yearFilter))
    : holidays

  // ── Email Templates ──────────────────────────────────────────────────────────
  // ชื่อ event ทั้งหมดที่ระบบรองรับ (ใช้ตรวจว่ามี template ครบไหม + สร้างที่ขาด)
  const TPL_LABELS: Record<string, string> = {
    ticket_created:          'Ticket Created',
    task_assigned:           'Task Assigned',
    ticket_status_changed:   'Ticket Status Changed',
    comment_added:           'Comment Added',
    comment_mention:         'Comment Mention (@)',
    incident_created:        'Incident Created',
    incident_status_changed: 'Incident Status Changed',
    leave_requested:         'Leave Requested',
    leave_decision:          'Leave Approved/Rejected',
  }

  const TPL_VARS: Record<string, { key: string; desc: string }[]> = {
    ticket_created: [
      { key: 'ticket_number', desc: L('หมายเลข Ticket', 'Ticket number') },
      { key: 'ticket_title',  desc: L('ชื่อ Ticket', 'Ticket title') },
      { key: 'priority',      desc: L('ความสำคัญ', 'Priority') },
      { key: 'category',      desc: L('ประเภท', 'Category') },
      { key: 'description',   desc: L('รายละเอียด', 'Description') },
      { key: 'customer_name', desc: L('ชื่อลูกค้า', 'Customer name') },
      { key: 'assigned_name', desc: L('ชื่อ Agent', 'Agent name') },
      { key: 'link',          desc: L('ลิงก์เข้าระบบ', 'System link') },
    ],
    task_assigned: [
      { key: 'task_title',    desc: L('ชื่อ Task', 'Task title') },
      { key: 'assigned_name', desc: L('ชื่อ Agent', 'Agent name') },
      { key: 'due_date',      desc: L('กำหนดส่ง', 'Due date') },
      { key: 'task_note',     desc: L('รายละเอียด/Task Note', 'Details/Task Note') },
      { key: 'link',          desc: L('ลิงก์เข้าระบบ', 'System link') },
    ],
    ticket_status_changed: [
      { key: 'ticket_number',  desc: L('หมายเลข Ticket', 'Ticket number') },
      { key: 'ticket_title',   desc: L('ชื่อ Ticket', 'Ticket title') },
      { key: 'ticket_status',  desc: L('สถานะใหม่', 'New status') },
      { key: 'customer_name',  desc: L('ชื่อลูกค้า', 'Customer name') },
      { key: 'assigned_name',  desc: L('ชื่อ Agent', 'Agent name') },
      { key: 'link',           desc: L('ลิงก์เข้าระบบ', 'System link') },
    ],
    comment_added: [
      { key: 'ticket_number', desc: L('หมายเลข Ticket', 'Ticket number') },
      { key: 'ticket_title',  desc: L('ชื่อ Ticket', 'Ticket title') },
      { key: 'customer_name', desc: L('ชื่อลูกค้า', 'Customer name') },
      { key: 'assigned_name', desc: L('ชื่อ Agent', 'Agent name') },
      { key: 'comment_text',  desc: L('ข้อความ Comment', 'Comment text') },
      { key: 'link',          desc: L('ลิงก์เข้าระบบ', 'System link') },
    ],
    comment_mention: [
      { key: 'ticket_number', desc: L('หมายเลข Ticket', 'Ticket number') },
      { key: 'ticket_title',  desc: L('ชื่อ Ticket', 'Ticket title') },
      { key: 'mentioned_by',  desc: L('คนที่ tag คุณ', 'Who tagged you') },
      { key: 'comment_text',  desc: L('ข้อความ/คำถาม', 'Message/question') },
      { key: 'link',          desc: L('ลิงก์เข้าระบบ', 'System link') },
    ],
    incident_created: [
      { key: 'incident_title',  desc: L('ชื่อ Incident', 'Incident title') },
      { key: 'severity',        desc: L('ระดับความรุนแรง', 'Severity') },
      { key: 'incident_status', desc: L('สถานะ', 'Status') },
      { key: 'assigned_name',   desc: L('ชื่อ Agent', 'Agent name') },
      { key: 'description',     desc: L('รายละเอียด', 'Description') },
      { key: 'link',            desc: L('ลิงก์เข้าระบบ', 'System link') },
    ],
    incident_status_changed: [
      { key: 'incident_title',  desc: L('ชื่อ Incident', 'Incident title') },
      { key: 'incident_status', desc: L('สถานะใหม่', 'New status') },
      { key: 'severity',        desc: L('ระดับความรุนแรง', 'Severity') },
      { key: 'assigned_name',   desc: L('ชื่อ Agent', 'Agent name') },
      { key: 'resolution',      desc: L('แนวทางแก้ไข', 'Resolution') },
      { key: 'link',            desc: L('ลิงก์เข้าระบบ', 'System link') },
    ],
    leave_requested: [
      { key: 'requester_name', desc: L('ชื่อพนักงานผู้ขอลา', 'Requester name') },
      { key: 'leave_type',     desc: L('ประเภทการลา', 'Leave type') },
      { key: 'leave_date',     desc: L('วันที่ลา', 'Leave date') },
      { key: 'approver_name',  desc: L('ชื่อผู้อนุมัติ', 'Approver name') },
      { key: 'link',           desc: L('ลิงก์เข้าระบบ', 'System link') },
    ],
    leave_decision: [
      { key: 'requester_name', desc: L('ชื่อพนักงานผู้ขอลา', 'Requester name') },
      { key: 'leave_type',     desc: L('ประเภทการลา', 'Leave type') },
      { key: 'leave_date',     desc: L('วันที่ลา', 'Leave date') },
      { key: 'leave_status',   desc: L('ผลการพิจารณา (อนุมัติ/ไม่อนุมัติ)', 'Decision (approved/rejected)') },
      { key: 'approver_name',  desc: L('ชื่อผู้อนุมัติ', 'Approver name') },
      { key: 'link',           desc: L('ลิงก์เข้าระบบ', 'System link') },
    ],
  }

  const [emailTemplates, setEmailTemplates] = useState<EmailTemplate[]>([])
  const [emailLoading, setEmailLoading] = useState(true)
  const [editingTpl, setEditingTpl] = useState<EmailTemplate | null>(null)
  const [tplForm, setTplForm] = useState({ Subject: '', Body: '', IsEnabled: true, Recipients: '' })
  const [savingTpl, setSavingTpl] = useState(false)
  const [previewTpl, setPreviewTpl] = useState<EmailTemplate | null>(null)

  // refs สำหรับแทรกตัวแปรลงช่องที่กำลังเลือก (Subject / Body)
  const subjectRef = useRef<HTMLInputElement>(null)
  const bodyRef = useRef<HTMLTextAreaElement>(null)
  const lastFocused = useRef<'Subject' | 'Body'>('Body')

  /** แทรก {{tag}} ลงช่องที่ focus ล่าสุด ณ ตำแหน่ง cursor */
  function insertVar(key: string) {
    const tag = `{{${key}}}`
    const field = lastFocused.current
    const el = field === 'Subject' ? subjectRef.current : bodyRef.current
    if (!el) {
      setTplForm(f => ({ ...f, [field]: f[field] + tag }))
      return
    }
    const start = el.selectionStart ?? el.value.length
    const end = el.selectionEnd ?? el.value.length
    const cur = tplForm[field]
    const next = cur.slice(0, start) + tag + cur.slice(end)
    setTplForm(f => ({ ...f, [field]: next }))
    // คืน focus + ตั้ง cursor หลัง tag ที่แทรก
    requestAnimationFrame(() => {
      el.focus()
      const pos = start + tag.length
      el.setSelectionRange(pos, pos)
    })
  }

  // บัญชีกลางสำหรับส่งอีเมล (Send As) — เก็บใน HD_Options Category='EmailConfig'
  const [senderRow, setSenderRow] = useState<{ id: number; Title: string } | null>(null)
  const [senderInput, setSenderInput] = useState('')
  const [savingSender, setSavingSender] = useState(false)

  // อนุมัติวันลาผ่าน Power Automate — HD_Options Category='LeaveApproval' Title='flow' = เปิด
  const [leaveFlowRow, setLeaveFlowRow] = useState<{ id: number; Title: string } | null>(null)
  const [savingLeaveFlow, setSavingLeaveFlow] = useState(false)
  async function toggleLeaveFlow(on: boolean) {
    setSavingLeaveFlow(true)
    try {
      const value = on ? 'flow' : 'app'
      if (leaveFlowRow) { await spUpdate('HD_Options', leaveFlowRow.id, { Title: value }); setLeaveFlowRow({ ...leaveFlowRow, Title: value }) }
      else { const res = await spCreate('HD_Options', { Title: value, Category: 'LeaveApproval', SortOrder: 0 }); setLeaveFlowRow({ id: res.id, Title: value }) }
      addToast('success', on ? L('เปิดแล้ว — คำขอลาใหม่จะส่งให้ Power Automate ขออนุมัติ', 'Enabled — new leave requests go to Power Automate for approval') : L('ปิดแล้ว — เว็บส่งเมลขอลาเองเหมือนเดิม', 'Disabled — the web app sends leave request emails as before'))
    } catch { addToast('error', L('เกิดข้อผิดพลาด', 'An error occurred')) }
    finally { setSavingLeaveFlow(false) }
  }

  useEffect(() => {
    spGet<{ id: number; Title: string }>('HD_Options', "Category eq 'LeaveApproval'", 'Id,Title,Category')
      .then(rows => { if (rows[0]) setLeaveFlowRow(rows[0]) }).catch(() => {})
    spGet<EmailTemplate>('HD_EmailTemplates', undefined,
      'Id,Title,EventKey,Subject,Body,IsEnabled,Recipients')
      .then(setEmailTemplates).catch(() => {}).finally(() => setEmailLoading(false))
    spGet<{ id: number; Title: string; Category: string }>('HD_Options', "Category eq 'EmailConfig'", 'Id,Title,Category')
      .then(rows => {
        if (rows[0]) { setSenderRow(rows[0]); setSenderInput(rows[0].Title || '') }
      }).catch(() => {})
  }, [])

  // ร่างเริ่มต้นของ template ที่มีรูปแบบตายตัว — สร้างแล้วใช้ได้เลย ไม่ต้องพิมพ์เอง
  // comment_added = ข้อความที่ Agent ตอบลูกค้า (หัวข้อจะถูกแทนด้วยชื่อเรื่องของลูกค้าอัตโนมัติ
  // เพื่อให้อยู่เธรดเดิม และเลข Ticket จะถูกแปะเป็นแถบบนเนื้อเมลให้)
  const TPL_DEFAULTS: Record<string, { Subject: string; Body: string }> = {
    comment_added: {
      Subject: '{{ticket_title}}',
      Body: `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#0f172a;line-height:1.6">
  <p>เรียน คุณ{{customer_name}}</p>
  <div style="border-left:3px solid #e2e8f0;padding-left:12px;margin:12px 0">{{comment_text}}</div>
  <p style="margin-top:16px">ตอบกลับอีเมลฉบับนี้ได้เลยครับ ข้อความจะถูกบันทึกไว้ใน Ticket เดียวกัน</p>
  <p style="color:#64748b;font-size:12px">{{assigned_name}} · iT Services Helpdesk</p>
</div>`,
    },
  }

  // สร้าง template ที่ยังไม่มีใน HD_EmailTemplates (เช่น task_assigned ที่ขาด)
  const [creatingKey, setCreatingKey] = useState<string | null>(null)
  async function createTpl(eventKey: string) {
    setCreatingKey(eventKey)
    try {
      const title = TPL_LABELS[eventKey] ?? eventKey
      const draft = TPL_DEFAULTS[eventKey] ?? { Subject: '', Body: '' }
      const res = await spCreate('HD_EmailTemplates', {
        Title: title,
        EventKey: eventKey,
        Subject: draft.Subject,
        Body: draft.Body,
        IsEnabled: false,
        Recipients: '',
      })
      const row: EmailTemplate = { id: res.id, Title: title, EventKey: eventKey, ...draft, IsEnabled: false, Recipients: '' }
      setEmailTemplates(prev => [...prev, row])
      clearEmailTemplateCache()
      addToast('success', L(`สร้าง Template "${title}" แล้ว — กดแก้ไขเพื่อตั้งค่า`, `Template "${title}" created — click edit to configure`))
      openEditTpl(row)
    } catch { addToast('error', L('เกิดข้อผิดพลาด', 'An error occurred')) }
    finally { setCreatingKey(null) }
  }

  // กำหนดผู้อนุมัติการลาให้พนักงาน (Admin)
  async function setApprover(agentId: number, approverEmail: string) {
    setSavingApprover(agentId)
    try {
      await spUpdate('HD_AgentProfiles', agentId, { ApproverEmail: approverEmail || '' })
      setAgentsList(prev => prev.map(a => a.id === agentId ? { ...a, ApproverEmail: approverEmail } : a))
      addToast('success', L('บันทึกผู้อนุมัติแล้ว', 'Approver saved'))
    } catch { addToast('error', L('เกิดข้อผิดพลาด', 'An error occurred')) }
    finally { setSavingApprover(null) }
  }

  async function saveSender() {
    setSavingSender(true)
    try {
      const value = senderInput.trim()
      if (senderRow) {
        await spUpdate('HD_Options', senderRow.id, { Title: value })
        setSenderRow({ ...senderRow, Title: value })
      } else {
        const res = await spCreate('HD_Options', { Title: value, Category: 'EmailConfig', SortOrder: 0 })
        setSenderRow({ id: res.id, Title: value })
      }
      clearEmailTemplateCache()
      addToast('success', L('บันทึกบัญชีผู้ส่งแล้ว', 'Sender account saved'))
    } catch { addToast('error', L('เกิดข้อผิดพลาด', 'An error occurred')) }
    finally { setSavingSender(false) }
  }

  function openEditTpl(tpl: EmailTemplate) {
    setEditingTpl(tpl)
    setTplForm({ Subject: tpl.Subject || '', Body: tpl.Body || '', IsEnabled: tpl.IsEnabled, Recipients: tpl.Recipients || '' })
  }

  async function saveTpl(e: React.FormEvent) {
    e.preventDefault()
    if (!editingTpl) return
    setSavingTpl(true)
    try {
      await spUpdate('HD_EmailTemplates', editingTpl.id, {
        Subject: tplForm.Subject,
        Body: tplForm.Body,
        IsEnabled: tplForm.IsEnabled,
        Recipients: tplForm.Recipients,
      })
      clearEmailTemplateCache()
      setEmailTemplates(prev => prev.map(t => t.id === editingTpl.id
        ? { ...t, ...tplForm } : t))
      setEditingTpl(null)
      addToast('success', L('บันทึก Template แล้ว', 'Template saved'))
    } catch { addToast('error', L('เกิดข้อผิดพลาด', 'An error occurred')) } finally { setSavingTpl(false) }
  }

  async function toggleTpl(tpl: EmailTemplate) {
    await spUpdate('HD_EmailTemplates', tpl.id, { IsEnabled: !tpl.IsEnabled })
    clearEmailTemplateCache()
    setEmailTemplates(prev => prev.map(t => t.id === tpl.id ? { ...t, IsEnabled: !t.IsEnabled } : t))
  }

  const SAMPLE_VARS: Record<string, string> = {
    ticket_number: 'HD-2026-0042',
    ticket_title: 'ไม่สามารถเข้าใช้งาน VPN ได้',
    customer_name: 'คุณสมชาย ใจดี',
    agent_name: 'Darm Munginsa',
    status: 'In Progress',
    link: appLink(),
    requester_name: 'คุณสมชาย ใจดี',
    leave_type: 'ลาพักร้อน',
    leave_date: '10 มิ.ย. 2569',
    leave_status: 'อนุมัติ',
    approver_name: 'ผู้จัดการ',
    comment_text: 'เราได้รับเรื่องของคุณแล้วและกำลังดำเนินการ',
    task_title: 'ติดตั้ง Windows 11',
  }

  // ใช้ตัว render เดียวกับตอนส่งจริง — ตัวอย่างต้องเห็นสิ่งเดียวกับที่ลูกค้าจะเห็น
  // ตัวแปรที่ไม่รู้จักโชว์เป็น {{x}} ไว้ให้เห็นว่าพิมพ์ผิด (ตอนส่งจริงจะถูกลบ)
  function renderPreview(text: string): string {
    return text.replace(/\{\{(\w+)\}\}/g, (_, k) => (k in SAMPLE_VARS ? escapeHtml(SAMPLE_VARS[k]) : `{{${k}}}`))
  }

  // หมวดที่เปิดอยู่ — อ่านจาก URL เพื่อให้ลิงก์ตรงหมวดได้ (เช่นจาก Diagnostic ไป templates)
  const [searchParams, setSearchParams] = useSearchParams()
  const tabParam = searchParams.get('tab') ?? ''
  const tab: AdminTab | null = ADMIN_TABS.some(t => t.key === tabParam) ? (tabParam as AdminTab) : (ADMIN_TABS[0]?.key ?? null)
  const setTab = (k: AdminTab) => setSearchParams({ tab: k }, { replace: true })

  const inputClass = 'w-full px-3 py-2 text-sm border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 focus:outline-none focus:ring-2 focus:ring-primary-500'
  const labelClass = 'block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1'

  return (
    <div>
      <Header title={tr('admin.title')} />
      <div className="p-4 md:p-6 space-y-6 max-w-4xl">
        {/* แยกเป็นหน้าย่อยตามหมวด — หน้าเดียวยาว 7 หมวดต้องเลื่อนหาทุกครั้ง
            เก็บแท็บไว้ใน ?tab= เพื่อให้รีเฟรช/ส่งลิงก์แล้วเปิดหมวดเดิมได้ */}
        <nav className="flex flex-wrap gap-1 bg-gray-100 dark:bg-gray-800 rounded-xl p-1 sticky top-0 z-10">
          {ADMIN_TABS.map(t => (
            <button key={t.key} onClick={() => setTab(t.key)}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                tab === t.key ? 'bg-white dark:bg-gray-900 shadow text-gray-900 dark:text-gray-100' : 'text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'}`}>
              {t.icon} {t.label}
            </button>
          ))}
        </nav>


        {!tab && (
          <Card>
            <p className="text-sm text-gray-500">{L('ยังไม่ได้รับสิทธิ์ใช้เครื่องมือใดในหน้านี้ — ขอให้ Admin ติ๊กเครื่องมือที่ต้องใช้ให้ที่ "สิทธิ์เข้าหน้า" → Admin', 'You have no tool permissions on this page — ask an Admin to tick the tools you need under "Page access" → Admin')}</p>
          </Card>
        )}

        {/* สิทธิ์การเข้าถึงหน้า รายคน (Admin เท่านั้น) */}
        {tab === 'permissions' && <PagePermissionsPanel />}

        {/* Announcements Management */}
        {tab === 'announcements' && (
        <Card>
          <div className="flex items-center gap-3 mb-4">
            <Megaphone size={18} className="text-primary-600" />
            <h2 className="text-sm font-semibold">{tr('admin.announcements')}</h2>
            <div className="ml-auto">
              <Button size="sm" onClick={openNewAnn}><Plus size={14} /> {tr('admin.addAnnouncement')}</Button>
            </div>
          </div>

          <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl overflow-hidden">
            {annLoading
              ? Array.from({ length: 3 }).map((_, i) => <SkeletonRow key={i} />)
              : announcements.length === 0
                ? <p className="text-center text-sm text-gray-400 py-10">{tr('admin.noAnnouncement')}</p>
                : announcements.map(ann => (
                    <div key={ann.id} className="flex items-start gap-3 p-3 border-b border-gray-100 dark:border-gray-800 last:border-0 hover:bg-gray-50 dark:hover:bg-gray-800/50">
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{ann.Title}</p>
                        <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5 truncate">{ann.Message}</p>
                      </div>
                      <div className="flex items-center gap-1 flex-shrink-0">
                        <span className="text-xs text-gray-400 mr-1">#{ann.SortOrder}</span>
                        <Badge className={ann.IsActive
                          ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400'
                          : 'bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-500'}>
                          {ann.IsActive ? tr('admin.show') : tr('admin.hide')}
                        </Badge>
                        <button onClick={() => toggleAnn(ann)}
                          className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-500">
                          {ann.IsActive ? <ToggleRight size={16} className="text-primary-600" /> : <ToggleLeft size={16} />}
                        </button>
                        <button onClick={() => openEditAnn(ann)}
                          className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-500">
                          <Pencil size={14} />
                        </button>
                        <button onClick={() => deleteAnn(ann.id, ann.Title)}
                          className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800 text-red-400">
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))
            }
          </div>
          <p className="text-xs text-gray-400 mt-2">{announcements.length} {tr('admin.announcementsUnit')}</p>
        </Card>
        )}

        {/* Holiday Management */}
        {tab === 'holidays' && (
        <Card>
          <div className="flex items-center gap-3 mb-4">
            <CalendarDays size={18} className="text-primary-600" />
            <h2 className="text-sm font-semibold">{tr('admin.holidays')}</h2>
            <div className="ml-auto flex items-center gap-2">
              {years.length > 0 && (
                <select value={yearFilter} onChange={e => setYearFilter(e.target.value)}
                  className="px-2 py-1 text-xs border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900">
                  <option value="">{tr('admin.allYears')}</option>
                  {years.map(y => <option key={y}>{y}</option>)}
                </select>
              )}
              <Button size="sm" onClick={() => setShowAdd(true)}><Plus size={14} /> {tr('admin.addHoliday')}</Button>
            </div>
          </div>

          <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl overflow-hidden">
            {loading
              ? Array.from({ length: 5 }).map((_, i) => <SkeletonRow key={i} />)
              : filtered.length === 0
                ? <p className="text-center text-sm text-gray-400 py-10">{tr('admin.noHoliday')}</p>
                : filtered.map(h => (
                    <div key={h.id} className="flex items-center gap-3 p-3 border-b border-gray-100 dark:border-gray-800 last:border-0 hover:bg-gray-50 dark:hover:bg-gray-800/50">
                      <div className="flex-1">
                        <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{h.Title}</p>
                        <p className="text-xs text-gray-400">{formatDate(h.HolidayDate)}</p>
                      </div>
                      <Badge className={h.HolidayType === 'ราชการ'
                        ? 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400'
                        : 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400'}>
                        {label(h.HolidayType)}
                      </Badge>
                      <button onClick={() => deleteHoliday(h.id, h.Title, h.CalendarEventId)}
                        className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800 text-red-400">
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))
            }
          </div>
          <p className="text-xs text-gray-400 mt-2">{filtered.length} {tr('admin.daysUnit')}</p>
        </Card>
        )}

        {/* Leave Approver Management (per-employee) */}
        {tab === 'approvers' && (
        <Card>
          <div className="flex items-center gap-3 mb-4">
            <Plane size={18} className="text-primary-600" />
            <h2 className="text-sm font-semibold">{tr('admin.approvers')}</h2>
          </div>
          <p className="text-xs text-gray-400 mb-3">{tr('admin.approversDesc')}</p>
          <div className="space-y-1.5 max-h-96 overflow-y-auto">
            {agentsList.map(a => (
              <div key={a.id} className="flex items-center gap-3 p-2 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800/50">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-gray-800 dark:text-gray-100 truncate">{a.Title}</p>
                  <p className="text-xs text-gray-400 truncate">{a.EmailText}</p>
                </div>
                <select
                  value={a.ApproverEmail ?? ''}
                  disabled={savingApprover === a.id}
                  onChange={e => setApprover(a.id, e.target.value)}
                  className={`${inputClass} max-w-[55%]`}>
                  <option value="">{tr('admin.notSet')}</option>
                  <option value="__SELF__">{tr('admin.selfApprove')}</option>
                  {agentsList.filter(x => x.EmailText && x.EmailText !== a.EmailText).map(x => (
                    <option key={x.id} value={x.EmailText}>{x.Title} ({x.Role})</option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        </Card>
        )}

        {/* ใครแสดงในหน้า "สถานะทีม" บ้าง */}
        {tab === 'team-status' && (
        <Card>
          <div className="flex items-center gap-3 mb-4">
            <Users size={18} className="text-primary-600" />
            <h2 className="text-sm font-semibold">{L('แสดงในหน้า "สถานะทีม"', 'Shown on "Team status"')}</h2>
          </div>
          <TeamStatusVisibility />
        </Card>
        )}

        {tab === 'office-map' && <OfficeMapEditor />}

        {/* Leave Quota Management (per-employee) */}
        {tab === 'quotas' && (
        <Card>
          <div className="flex items-center gap-3 mb-4">
            <Plane size={18} className="text-primary-600" />
            <h2 className="text-sm font-semibold">{tr('admin.quotas')}</h2>
          </div>
          <p className="text-xs text-gray-400 mb-3">{tr('admin.quotasDesc')}</p>

          {/* Employee selector */}
          <div className="mb-3">
            <label className={labelClass}>{tr('admin.employee')}</label>
            <select value={quotaEmail} onChange={e => setQuotaEmail(e.target.value)} className={inputClass}>
              <option value="">{tr('admin.selectEmployee')}</option>
              {agentsList.map(a => <option key={a.id} value={a.EmailText}>{a.Title} ({a.Role})</option>)}
            </select>
          </div>

          {quotaEmail && (
            <>
              {/* Add row */}
              <form onSubmit={addQuota} className="bg-gray-50 dark:bg-gray-800/50 rounded-xl p-3 mb-3 space-y-2 border border-gray-200 dark:border-gray-700">
                <p className="text-xs font-medium text-gray-500 mb-1">{tr('admin.addQuotaType')}</p>
                <div className="flex gap-2">
                  <div className="flex-1">
                    <label className={labelClass}>{tr('admin.leaveType')}</label>
                    <select value={qForm.title} onChange={e => setQForm(f => ({ ...f, title: e.target.value }))} className={inputClass}>
                      <option value="">{tr('admin.selectType')}</option>
                      {LEAVE_TYPES.filter(t => !quotas.some(q => q.Title === t)).map(t => (
                        <option key={t} value={t}>{label(t)}</option>
                      ))}
                    </select>
                  </div>
                  <div className="w-28">
                    <label className={labelClass}>{tr('admin.daysPerYear')}</label>
                    <input type="number" min={0} value={qForm.days}
                      onChange={e => setQForm(f => ({ ...f, days: e.target.value }))}
                      placeholder="0" className={inputClass} />
                  </div>
                </div>
                <Button type="submit" size="sm" disabled={savingQuota} className="w-full justify-center">
                  <Plus size={14} /> {tr('admin.addQuota')}
                </Button>
              </form>

              <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl overflow-hidden">
                {quotaLoading
                  ? Array.from({ length: 2 }).map((_, i) => <SkeletonRow key={i} />)
                  : quotas.length === 0
                    ? <div className="text-center py-8">
                        <p className="text-sm text-gray-400 mb-3">{tr('admin.noQuota')}</p>
                        <Button size="sm" variant="secondary" onClick={applyDefaultQuota} disabled={savingQuota}>{tr('admin.useDefault')}</Button>
                      </div>
                    : quotas.map(q => (
                        <div key={q.id} className="flex items-center gap-3 p-3 border-b border-gray-100 dark:border-gray-800 last:border-0 hover:bg-gray-50 dark:hover:bg-gray-800/50">
                          <span className="flex-1 text-sm font-medium text-gray-900 dark:text-gray-100">{label(q.Title)}</span>
                          <input type="number" min={0} defaultValue={q.Days}
                            onBlur={e => updateQuotaDays(q, Number(e.target.value))}
                            className="w-20 px-2 py-1 text-sm text-right border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 focus:outline-none focus:ring-2 focus:ring-primary-500" />
                          <span className="text-xs text-gray-400 w-10">{tr('admin.dayPerYearShort')}</span>
                          <button onClick={() => deleteQuota(q.id, q.Title)}
                            className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800 text-red-400">
                            <Trash2 size={14} />
                          </button>
                        </div>
                      ))
                }
              </div>
              <p className="text-xs text-gray-400 mt-2">{tr('admin.quotaAutoSave')}</p>
            </>
          )}
        </Card>
        )}

        {/* Home Video */}
        {tab === 'video' && (
        <Card>
          <div className="flex items-center gap-2 mb-3">
            <CalendarDays size={16} className="text-red-600" />
            <h2 className="text-sm font-semibold">{tr('admin.homeVideo')}</h2>
          </div>
          <p className="text-xs text-gray-400 mb-2">{tr('admin.homeVideoDesc')}</p>
          <div className="flex gap-2">
            <input value={videoUrl} onChange={e => setVideoUrl(e.target.value)}
              placeholder="https://youtu.be/..."
              className="flex-1 px-3 py-2 text-sm border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 focus:outline-none focus:ring-2 focus:ring-primary-500" />
            <Button size="sm" onClick={saveVideo} disabled={savingVideo}>{savingVideo ? '...' : L('บันทึก', 'Save')}</Button>
          </div>
        </Card>
        )}
        {/* Email Templates */}
        {tab === 'templates' && (
        <Card>
          <div className="flex items-center gap-3 mb-4">
            <Mail size={18} className="text-primary-600" />
            <h2 className="text-sm font-semibold">Email Templates (HD_EmailTemplates)</h2>
          </div>

          {/* บัญชีกลางสำหรับส่งอีเมล (Send As) */}
          <div className="mb-4 p-3 bg-gray-50 dark:bg-gray-800/50 rounded-lg border border-gray-200 dark:border-gray-700">
            <label className="text-xs font-semibold text-gray-700 dark:text-gray-300">{tr('admin.senderAccount')}</label>
            <div className="flex items-center gap-2 mt-1.5">
              <input value={senderInput} onChange={e => setSenderInput(e.target.value)}
                type="email" placeholder={tr('admin.senderPlaceholder')}
                className={`${inputClass} flex-1`} />
              <Button type="button" onClick={saveSender} disabled={savingSender} className="flex-shrink-0">
                {savingSender ? tr('common.saving') : tr('common.save')}
              </Button>
            </div>
            <p className="text-xs text-gray-400 mt-1.5">
              {tr('admin.senderDesc')}
            </p>
          </div>
          {/* อนุมัติวันลาผ่าน Power Automate */}
          <div className="mb-4 p-3 bg-gray-50 dark:bg-gray-800/50 rounded-lg border border-gray-200 dark:border-gray-700">
            <label className="flex items-center gap-2 text-xs font-semibold text-gray-700 dark:text-gray-300 cursor-pointer">
              <input type="checkbox" checked={leaveFlowRow?.Title === 'flow'} disabled={savingLeaveFlow}
                onChange={e => toggleLeaveFlow(e.target.checked)} />
              {L('อนุมัติวันลาผ่าน Power Automate (กดอนุมัติใน Outlook/Teams ได้เลย ไม่ต้องล็อกอิน Helpdesk)', 'Approve leave via Power Automate (approve directly in Outlook/Teams, no Helpdesk sign-in needed)')}
            </label>
            <p className="text-xs text-gray-400 mt-1.5">
              {L('เปิดแล้วเว็บจะไม่ส่งเมลขอลาเอง — flow เป็นคนส่งคำขออนุมัติ และลาหลายวันจะเป็นคำขอเดียว ต้องเปิด flow และสร้างคอลัมน์', 'When enabled, the web app stops sending leave emails — the flow sends approval requests, and multi-day leave becomes a single request. Turn on the flow and create columns')}{' '}
              <code>LeaveGroup</code>, <code>GroupSummary</code> {L('ใน HD_LeaveRequests ก่อน (คู่มือ: docs/Leave-Approval-Flow.md)', 'in HD_LeaveRequests first (guide: docs/Leave-Approval-Flow.md)')}
            </p>
          </div>
          <p className="text-xs text-gray-400 mb-3">
            {tr('admin.varsHint')}
          </p>
          {emailLoading
            ? Array.from({ length: 5 }).map((_, i) => <SkeletonRow key={i} />)
            : emailTemplates.map(tpl => (
              <div key={tpl.id} className="flex items-center gap-3 p-3 border-b border-gray-100 dark:border-gray-800 last:border-0 hover:bg-gray-50 dark:hover:bg-gray-800/50">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{tpl.Title}</p>
                    <code className="text-[10px] text-gray-400 bg-gray-100 dark:bg-gray-800 px-1.5 py-0.5 rounded">{tpl.EventKey}</code>
                  </div>
                  {tpl.Subject
                    ? <p className="text-xs text-gray-500 mt-0.5 truncate">{tpl.Subject}</p>
                    : <p className="text-xs text-orange-400 mt-0.5">{tr('admin.noSubject')}</p>}
                  {tpl.Recipients && <p className="text-xs text-gray-400 mt-0.5">{tr('admin.sentTo')}: {tpl.Recipients}</p>}
                </div>
                <div className="flex items-center gap-1 flex-shrink-0">
                  <Badge className={tpl.IsEnabled
                    ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400'
                    : 'bg-gray-100 text-gray-500 dark:bg-gray-800'}>
                    {tpl.IsEnabled ? tr('admin.enabled') : tr('admin.disabled')}
                  </Badge>
                  <button onClick={() => setPreviewTpl(tpl)} title={L('ตัวอย่าง', 'Preview')}
                    className="p-1.5 rounded hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-400">
                    <Eye size={14} />
                  </button>
                  <button onClick={() => openEditTpl(tpl)} title={tr('common.edit')}
                    className="p-1.5 rounded hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-400">
                    <Pencil size={14} />
                  </button>
                  <button onClick={() => toggleTpl(tpl)} title={tr('admin.toggleTitle')}
                    className="p-1.5 rounded hover:bg-gray-100 dark:hover:bg-gray-800">
                    {tpl.IsEnabled
                      ? <ToggleRight size={16} className="text-primary-600" />
                      : <ToggleLeft size={16} className="text-gray-400" />}
                  </button>
                </div>
              </div>
            ))}

          {/* Template ที่ยังไม่มี — กดสร้างได้เลย */}
          {!emailLoading && Object.keys(TPL_LABELS)
            .filter(k => !emailTemplates.some(t => t.EventKey === k))
            .map(k => (
              <div key={k} className="flex items-center gap-3 p-3 border-b border-gray-100 dark:border-gray-800 last:border-0 bg-orange-50/40 dark:bg-orange-900/10">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-medium text-gray-500">{TPL_LABELS[k]}</p>
                    <code className="text-[10px] text-gray-400 bg-gray-100 dark:bg-gray-800 px-1.5 py-0.5 rounded">{k}</code>
                  </div>
                  <p className="text-xs text-orange-500 mt-0.5">{tr('admin.noTemplate')}</p>
                </div>
                <Button type="button" size="sm" disabled={creatingKey === k}
                  onClick={() => createTpl(k)} className="flex-shrink-0">
                  <Plus size={14} /> {creatingKey === k ? tr('admin.creating') : tr('admin.create')}
                </Button>
              </div>
            ))}
        </Card>
        )}

      </div>

      {/* Edit Template Modal */}
      <Modal open={!!editingTpl} onClose={() => setEditingTpl(null)}
        title={`${tr('admin.editTemplate')}: ${editingTpl?.Title ?? ''}`} size="lg">
        <form onSubmit={saveTpl} className="space-y-4">

          {/* Variables reference */}
          {editingTpl && TPL_VARS[editingTpl.EventKey] && (
            <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg p-3">
              <p className="text-xs font-semibold text-blue-700 dark:text-blue-400 mb-2">{tr('admin.varsGuide')}</p>
              <div className="flex flex-wrap gap-1.5">
                {TPL_VARS[editingTpl.EventKey].map(v => (
                  <button key={v.key} type="button"
                    title={v.desc}
                    onClick={() => insertVar(v.key)}
                    className="flex items-center gap-1 bg-white dark:bg-gray-800 border border-blue-300 dark:border-blue-700 rounded px-2 py-0.5 text-xs text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/40 transition-colors">
                    <code>{`{{${v.key}}}`}</code>
                    <span className="text-gray-400 text-[10px]">— {v.desc}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div>
            <label className={labelClass}>Subject *</label>
            <input ref={subjectRef} required value={tplForm.Subject}
              onChange={e => setTplForm(f => ({ ...f, Subject: e.target.value }))}
              onFocus={() => { lastFocused.current = 'Subject' }}
              className={inputClass} placeholder={tr('admin.subjectPlaceholder')} />
          </div>
          <div>
            <label className={labelClass}>{tr('admin.recipients')}</label>
            <input value={tplForm.Recipients} onChange={e => setTplForm(f => ({ ...f, Recipients: e.target.value }))}
              className={inputClass} placeholder={tr('admin.recipientsPlaceholder')} />
            <p className="text-xs text-gray-400 mt-1">{tr('admin.recipientsDesc')}</p>
          </div>
          <div>
            <label className={labelClass}>Body (HTML)</label>
            <textarea ref={bodyRef} required value={tplForm.Body}
              onChange={e => setTplForm(f => ({ ...f, Body: e.target.value }))}
              onFocus={() => { lastFocused.current = 'Body' }}
              onKeyDown={e => e.key === 'Enter' && e.stopPropagation()}
              rows={10} className={`${inputClass} font-mono text-xs resize-y`}
              placeholder={'<p>สวัสดีคุณ <strong>{{customer_name}}</strong>,</p>\n<p>Ticket <strong>{{ticket_number}}</strong> ...</p>'} />
          </div>
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input type="checkbox" checked={tplForm.IsEnabled}
              onChange={e => setTplForm(f => ({ ...f, IsEnabled: e.target.checked }))}
              className="w-4 h-4 accent-primary-600" />
            {tr('admin.enableTemplate')}
          </label>
          <Button type="submit" disabled={savingTpl} className="w-full justify-center">
            {savingTpl ? tr('common.saving') : tr('admin.saveTemplate')}
          </Button>
        </form>
      </Modal>

      {/* Preview Modal */}
      <Modal open={!!previewTpl} onClose={() => setPreviewTpl(null)}
        title={`${L('ตัวอย่าง', 'Preview')}: ${previewTpl?.Title ?? ''}`} size="lg">
        {previewTpl && (
          <div className="space-y-3">
            <div>
              <p className="text-xs font-medium text-gray-500 mb-1">Subject</p>
              <p className="text-sm bg-gray-50 dark:bg-gray-800 rounded-lg px-3 py-2">
                {renderPreview(previewTpl.Subject || tr('admin.empty'))}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-gray-500 mb-1">{L('Body (แสดงผล)', 'Body (rendered)')}</p>

              <div className="text-sm bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-lg p-4 max-h-80 overflow-y-auto"
                dangerouslySetInnerHTML={{ __html: renderPreview(previewTpl.Body || `<em>${L('(ว่าง)', '(empty)')}</em>`) }} />
            </div>
          </div>
        )}
      </Modal>

      {/* Add Holiday Modal */}
      <Modal open={showAdd} onClose={() => setShowAdd(false)} title={tr('admin.addHoliday')} size="sm">
        <form onSubmit={addHoliday} className="space-y-4">
          <div>
            <label className={labelClass}>{tr('admin.holidayName')} *</label>
            <input required value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))}
              className={inputClass} placeholder={tr('admin.holidayNamePlaceholder')} />
          </div>
          <div>
            <label className={labelClass}>{tr('admin.date')} *</label>
            <input required type="date" value={form.holidayDate}
              onChange={e => setForm(f => ({ ...f, holidayDate: e.target.value }))} className={inputClass} />
          </div>
          <div>
            <label className={labelClass}>{tr('cc.type')}</label>
            <div className="flex gap-2">
              {HOLIDAY_TYPES.map(t => (
                <button key={t} type="button" onClick={() => setForm(f => ({ ...f, holidayType: t }))}
                  className={`flex-1 py-2 rounded-lg text-sm font-medium border transition-colors ${
                    form.holidayType === t
                      ? 'bg-primary-600 text-white border-primary-600'
                      : 'border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-400'
                  }`}>
                  {label(t)}
                </button>
              ))}
            </div>
          </div>
          <Button type="submit" disabled={saving} className="w-full justify-center">
            {saving ? tr('common.saving') : tr('admin.addHoliday')}
          </Button>
        </form>
      </Modal>

      {/* Add/Edit Announcement Modal */}
      <Modal open={showAnnModal} onClose={() => setShowAnnModal(false)}
        title={editingAnn ? tr('admin.editAnnouncement') : tr('admin.addAnnouncement')} size="sm">
        <form onSubmit={saveAnn} className="space-y-4">
          <div>
            <label className={labelClass}>{tr('admin.announcementName')} *</label>
            <input required value={annForm.title}
              onChange={e => setAnnForm(f => ({ ...f, title: e.target.value }))}
              className={inputClass} placeholder={tr('admin.announcementNamePlaceholder')} />
          </div>
          <div>
            <label className={labelClass}>{tr('admin.marqueeText')} *</label>
            <textarea required rows={3} value={annForm.message}
              onChange={e => setAnnForm(f => ({ ...f, message: e.target.value }))}
              className={inputClass} placeholder={tr('admin.marqueePlaceholder')} />
          </div>
          <div className="flex gap-4">
            <div className="flex-1">
              <label className={labelClass}>{tr('admin.sortOrder')}</label>
              <input type="number" min={0} value={annForm.sortOrder}
                onChange={e => setAnnForm(f => ({ ...f, sortOrder: Number(e.target.value) }))}
                className={inputClass} />
            </div>
            <div className="flex-1">
              <label className={labelClass}>{tr('assets.statusLabel')}</label>
              <div className="flex gap-2 mt-1">
                {[true, false].map(v => (
                  <button key={String(v)} type="button"
                    onClick={() => setAnnForm(f => ({ ...f, isActive: v }))}
                    className={`flex-1 py-2 rounded-lg text-sm font-medium border transition-colors ${
                      annForm.isActive === v
                        ? 'bg-primary-600 text-white border-primary-600'
                        : 'border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-400'
                    }`}>
                    {v ? tr('admin.show') : tr('admin.hide')}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <Button type="submit" disabled={savingAnn} className="w-full justify-center">
            {savingAnn ? tr('common.saving') : editingAnn ? tr('common.save') : tr('admin.addAnnouncement')}
          </Button>
        </form>
      </Modal>
    </div>
  )
}
