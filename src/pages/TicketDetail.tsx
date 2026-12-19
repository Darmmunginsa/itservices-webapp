import { useEffect, useState, useRef } from 'react'
import { label, L } from '../i18n/labels'
import { useParams, Link, useLocation, useNavigate } from 'react-router-dom'
import { CheckCircle2, Send, UserCheck, UserPlus, X, ChevronDown, ThumbsUp, MessageSquare, ImagePlus } from 'lucide-react'
import { Header } from '../components/layout/Header'
import { PopOutButton } from '../components/common/FloatingWork'
import { Badge } from '../components/common/Badge'
import { Button } from '../components/common/Button'
import { Card } from '../components/common/Card'
import { Skeleton } from '../components/common/Skeleton'
import { SearchSelect } from '../components/common/SearchSelect'
import { AttachmentSection } from '../components/common/AttachmentSection'
import { FloatingComposer } from '../components/common/FloatingComposer'
import { SmartText } from '../components/common/SmartText'
import { CloseReply } from '../components/common/CloseReply'
import { QuotedText } from '../components/common/QuotedText'
import { RichHtml } from '../components/common/RichHtml'
import { useRichPaste } from '../hooks/useRichPaste'
import { RichPasteChip } from '../components/common/RichPaste'
import { joinRich, splitRich, plainSnippet } from '../utils/richComment'
import { isTicketRequester, requesterActions } from '../utils/ticketOwner'
import { html, textToHtml, appLink, mailFailText } from '../utils/emailTemplate'
import { pickFiles, pastedName, dedupeName, previewKind, prettySize } from '../utils/filePreview'
import { spGet, spCreate, spUpdate, spDelete, spUploadAttachment, spWaitForItem } from '../services/sharepoint'
import { AttachmentThumb } from '../components/common/AttachmentThumb'
import { createNotification } from '../services/notificationService'
import { sendTemplateEmail } from '../services/emailService'
import { notifyAcknowledged, ackFailMessage, notifyAssigned, assignFailMessage } from '../services/ackNotify'
import { useAppStore } from '../store/useAppStore'
import type { Ticket, TicketComment, TicketStatus, TicketMember } from '../types/ticket'
import type { Project } from '../types/project'
import type { AgentProfile } from '../types/common'
import { getStatusColor, getPriorityColor, TICKET_STATUS_DESC } from '../utils/colorUtils'
import { formatDate, timeAgo } from '../utils/dateUtils'
import { useT } from '../i18n/useT'
import { assignWork, ackColumnWarning } from '../services/assignWork'

/** หน่วงก่อนเด้งออกหลังปิดงาน — สั้นพอที่จะไม่รู้สึกค้าง ยาวพอให้เห็นว่าสำเร็จ */
const CLOSE_EXIT_MS = 1400

// Deterministic avatar color from name (YouTube-style colored circles)
const AVATAR_COLORS = ['#2563eb', '#7c3aed', '#db2777', '#dc2626', '#ea580c', '#ca8a04', '#16a34a', '#0891b2', '#4f46e5']
function avatarColor(name: string): string {
  let h = 0
  for (let i = 0; i < name.length; i++) h = name.charCodeAt(i) + ((h << 5) - h)
  return AVATAR_COLORS[Math.abs(h) % AVATAR_COLORS.length]
}

// คอมเมนต์ที่ระบบอื่นเขียนเข้ามาแทนคน (เช่น flow ที่ดึงเมลตอบกลับของลูกค้าเข้า Ticket)
// ขึ้นต้นด้วย "จาก: ชื่อ (เวลา)" — แกะออกมาแสดงเป็นชื่อคนพูดจริง ไม่ใช่บัญชีที่เขียนแถวนั้น
// (รูปแบบเดียวกับที่ ClientBoard ใช้ตอนนำเข้าคอมเมนต์จาก Trello)
function parseRelayed(textIn: string): { name: string; when?: string; body: string } | null {
  const m = textIn.match(/^จาก:\s*([^\n(]+?)\s*(?:\(([^)]*)\))?\s*\n+/)
  return m ? { name: m[1].trim(), when: m[2]?.trim(), body: textIn.slice(m[0].length) } : null
}

// ไอคอนของไฟล์ที่รอส่ง — บอกก่อนกดว่าไฟล์นี้จะเปิดดูในหน้าได้ไหม
const TICKET_QUEUE_ICON: Record<string, string> = {
  image: '🖼️', pdf: '📕', video: '▶️', audio: '🎵', text: '📄', office: '📘', none: '📎',
}

export default function TicketDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  // เปิด Ticket จากหน้าไหน ปุ่มย้อนกลับต้องพากลับหน้านั้น
  // เดิมยิงไป /my-work ตายตัว คนที่เข้ามาจากโครงการจึงหลุดออกจากโครงการทุกครั้ง
  const location = useLocation()
  const from = (location.state as { from?: string; fromLabel?: string } | null) ?? null
  const { user, addToast, celebrate } = useAppStore()
  const tr = useT()
  const [ticket, setTicket] = useState<Ticket | null>(null)
  const [comments, setComments] = useState<TicketComment[]>([])
  const [agents, setAgents] = useState<AgentProfile[]>([])
  const [loading, setLoading] = useState(true)
  const [comment, setComment] = useState('')
  const [commentType, setCommentType] = useState<'Internal' | 'External'>('Internal')
  // โครงการที่ ticket นี้สังกัด — Ticket ก็เป็นงานของโครงการได้ (ต่างจาก Incident ตรงที่ไม่ใช่ปัญหา)
  const [projects, setProjects] = useState<Project[]>([])
  const [linkingProject, setLinkingProject] = useState(false)
  const [sending, setSending] = useState(false)
  const [commentFiles, setCommentFiles] = useState<File[]>([])
  // ลากไฟล์มาทิ้ง — นับชั้น enter/leave เพราะเลื่อนผ่านลูกทุกตัวจะยิง leave ตลอด
  const [dragDepth, setDragDepth] = useState(0)
  // รูปแบบต้นฉบับที่วางมา — เก็บแยกจากคำที่พิมพ์เอง เพื่อไม่ให้ @mention/จับวันที่/
  // พับเนื้อเมลเก่า (ซึ่งเกาะบนข้อความล้วน) ต้องเขียนใหม่บน HTML
  const rich = useRichPaste(msg => addToast('info', msg))
  // @mention เพื่อนในทีม
  const commentRef = useRef<HTMLTextAreaElement>(null)
  const [mentionOpen, setMentionOpen] = useState(false)
  const [mentionQuery, setMentionQuery] = useState('')
  const [mentionStart, setMentionStart] = useState(-1)
  const [newStatus, setNewStatus] = useState<TicketStatus>('Open')
  const [resolutionNote, setResolutionNote] = useState('')
  const [replyOnClose, setReplyOnClose] = useState(true)
  // เหตุผลที่ผู้แจ้งพิมพ์ตอนเปิดกลับ/ปิดเอง — คนละช่องกับบันทึกปิดงานของ agent
  const [requesterNote, setRequesterNote] = useState('')
  const [requesterBusy, setRequesterBusy] = useState(false)
  const [newAssignedEmail, setNewAssignedEmail] = useState('')
  const [reassigning, setReassigning] = useState(false)
  const [commentsOpen, setCommentsOpen] = useState(true)
  const [likeBusy, setLikeBusy] = useState<number | null>(null)
  const [replyTo, setReplyTo] = useState<{ id: number; author: string } | null>(null)
  const [openThreads, setOpenThreads] = useState<Record<number, boolean>>({})
  const [members, setMembers] = useState<TicketMember[]>([])
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviting, setInviting] = useState(false)

  // ตัวจับเวลาเด้งออกหลังปิดงาน — ต้องยกเลิกถ้าผู้ใช้เปลี่ยนหน้าเองก่อน
  // ไม่งั้นกดปิดงานแล้วรีบไปทำอย่างอื่น จะโดนดึงกลับมาที่หน้าเดิมแบบไม่รู้ตัว
  const exitTimer = useRef<number | null>(null)
  useEffect(() => () => { if (exitTimer.current) clearTimeout(exitTimer.current) }, [])

  function load() {
    if (!id || !/^\d+$/.test(id)) return   // guard: id must be numeric
    Promise.all([
      spGet<Ticket>('HD_Tickets', `Id eq ${id}`, '*,Author/Title,Author/EMail', undefined, 500, 'Author'),
      // TicketID is a Number field — no quotes in the filter
      spGet<TicketComment>('HD_TicketComments', `TicketID eq ${id}`, 'Id,TicketID,CommentText,CommentType,CommentDate,LikedBy,ParentID,Author/Title,AttachmentFiles/FileName,AttachmentFiles/ServerRelativeUrl', 'CommentDate asc', 500, 'Author,AttachmentFiles'),
    ]).then(([t, c]) => {
      setTicket(t[0] ?? null)
      if (t[0]) {
        setNewStatus(t[0].Status)
        setResolutionNote(t[0].ResolutionNote ?? '')
      }
      setComments(c)
    }).catch(() => {}).finally(() => setLoading(false))
  }

  // โหลดเฉพาะคอมเมนต์ (เบา + isolated เหมือนฝั่ง Project) — ใช้ refresh หลังแนบไฟล์ ไม่พึ่ง fetch ก้อน ticket
  function loadComments() {
    if (!id || !/^\d+$/.test(id)) return
    spGet<TicketComment>('HD_TicketComments', `TicketID eq ${id}`, 'Id,TicketID,CommentText,CommentType,CommentDate,LikedBy,ParentID,Author/Title,AttachmentFiles/FileName,AttachmentFiles/ServerRelativeUrl', 'CommentDate asc', 500, 'Author,AttachmentFiles')
      .then(setComments).catch(() => {})
  }

  function loadMembers() {
    if (!id) return
    spGet<TicketMember>('HD_TicketMembers', `TicketID eq ${id}`)
      .then(setMembers).catch(() => {})
    spGet<Project>('PM_Projects', undefined, 'Id,Title,Company,Status', 'Title asc', 500)
      .then(setProjects).catch(() => {})
  }

  useEffect(() => {
    load()
    loadMembers()
    spGet<AgentProfile>('HD_AgentProfiles', undefined, undefined, 'Title asc')
      .then(setAgents).catch(() => {})
  }, [id])

  async function inviteMember() {
    if (!ticket || !inviteEmail || !user) return
    const agent = agents.find(a => a.EmailText === inviteEmail)
    if (!agent) return
    // Prevent duplicates
    if (members.some(m => m.AgentEmail === inviteEmail)) {
      addToast('info', L('สมาชิกนี้อยู่ในทีมแล้ว', 'This member is already on the team')); return
    }
    setInviting(true)
    try {
      await spCreate('HD_TicketMembers', {
        Title: agent.Title,
        TicketID: ticket.id,
        TicketTitle: ticket.Title,
        TicketNumber: ticket.TicketNumber ?? '',
        AgentEmail: inviteEmail,
        AddedBy: user.displayName,
      })
      // แจ้งเตือนในแอป (กระดิ่ง) ให้คนที่ถูกเชิญ
      createNotification({
        recipients: [inviteEmail],
        title: `👥 ${user.displayName} เชิญคุณเข้า Ticket ${ticket.TicketNumber ?? ''}`,
        message: ticket.Title,
        linkPath: `/tickets/${ticket.id}`,
        eventType: 'ticket_invite',
      })
      setInviteEmail('')
      loadMembers()
      addToast('success', L(`เพิ่ม ${agent.Title} เข้าทีมแล้ว`, `Added ${agent.Title} to the team`))
    } catch { addToast('error', L('เกิดข้อผิดพลาด', 'Something went wrong')) } finally { setInviting(false) }
  }

  async function removeMember(member: TicketMember) {
    try {
      await spDelete('HD_TicketMembers', member.id)
      setMembers(prev => prev.filter(m => m.id !== member.id))
      addToast('success', L(`ลบ ${member.Title} ออกจากทีมแล้ว`, `Removed ${member.Title} from the team`))
    } catch { addToast('error', L('เกิดข้อผิดพลาด', 'Something went wrong')) }
  }

  // รายชื่อที่ @mention ได้ — เฉพาะคนใน Ticket (assignee + สมาชิกที่ invite)
  const mentionCandidates = (() => {
    const list: { name: string; email: string }[] = []
    if (ticket?.AssignedEmail) list.push({ name: ticket.AssignedToName || ticket.AssignedEmail, email: ticket.AssignedEmail })
    for (const m of members) if (m.AgentEmail) list.push({ name: m.Title, email: m.AgentEmail })
    // dedupe ตามอีเมล
    return list.filter((c, i, arr) => arr.findIndex(x => x.email.toLowerCase() === c.email.toLowerCase()) === i)
  })()

  const mentionMatches = mentionCandidates.filter(c =>
    c.name.toLowerCase().includes(mentionQuery.toLowerCase()))

  // ตรวจ @ ที่ตำแหน่ง cursor แล้วเปิด dropdown
  function onCommentChange(e: React.ChangeEvent<HTMLTextAreaElement>) {
    const val = e.target.value
    setComment(val)
    const pos = e.target.selectionStart ?? val.length
    const before = val.slice(0, pos)
    const at = before.lastIndexOf('@')
    // @ ต้องอยู่ต้นข้อความ หรือมีช่องว่าง/ขึ้นบรรทัดนำหน้า และยังไม่ขึ้นบรรทัดใหม่หลัง @
    if (at >= 0 && (at === 0 || /\s/.test(before[at - 1])) && !/\n/.test(before.slice(at))) {
      setMentionStart(at)
      setMentionQuery(before.slice(at + 1))
      setMentionOpen(true)
    } else {
      setMentionOpen(false)
    }
  }

  function selectMention(c: { name: string; email: string }) {
    const el = commentRef.current
    const pos = el?.selectionStart ?? comment.length
    const tag = `@${c.name} `
    const next = comment.slice(0, mentionStart) + tag + comment.slice(pos)
    setComment(next)
    setMentionOpen(false)
    requestAnimationFrame(() => {
      if (el) { el.focus(); const p = mentionStart + tag.length; el.setSelectionRange(p, p) }
    })
  }

  /**
   * ทางเข้าเดียวของไฟล์แนบ — ปุ่มเลือก, วาง (Ctrl+V) และลากมาทิ้ง ใช้ตัวนี้ทั้งหมด
   * กฎเดียวกับคอมเมนต์ในโครงการ/Incident (utils/filePreview)
   */
  function addFiles(incoming: File[], pasted = false) {
    const { accepted, rejected } = pickFiles(incoming)
    for (const r of rejected) addToast('error', `${r.name} — ${r.reason}`)
    if (!accepted.length) return
    setCommentFiles(prev => {
      const taken = prev.map(f => f.name)
      const next = [...prev]
      for (const f of accepted) {
        const wanted = pasted ? pastedName(f.name, f.type, new Date()) : f.name
        const name = dedupeName(wanted, taken)
        taken.push(name)
        next.push(name === f.name ? f : new File([f], name, { type: f.type }))
      }
      return next
    })
  }

  async function sendComment(e: React.FormEvent) {
    e.preventDefault()
    if (!user || (!comment.trim() && commentFiles.length === 0 && !rich.html)) return
    setSending(true)
    const effType: 'Internal' | 'External' = isAgent ? commentType : 'External'
    const stored = joinRich(comment, rich.html)
    const text = comment
    const richForMail = rich.html
    const fileCount = commentFiles.length
    try {
      const createdComment = await spCreate('HD_TicketComments', {
        // หัวข้อต้องเป็นข้อความล้วน — แท็กหลุดไปโผล่ในรายการของ SharePoint ไม่ได้
        Title: plainSnippet(stored, 100) || '(แนบไฟล์)',
        TicketID: Number(id),
        CommentText: stored,
        CommentType: effType,
        CommentDate: new Date().toISOString(),
        ParentID: replyTo?.id ?? 0,
      })
      // อัปโหลดรูปแนบของ comment นี้ (ผูกกับ comment item โดยตรง)
      if (commentFiles.length) {
        if (!createdComment?.id) {
          addToast('error', L('แนบไฟล์ไม่สำเร็จ: ไม่พบรหัส comment', 'Attachment failed: comment ID not found'))
        } else {
          await spWaitForItem('HD_TicketComments', createdComment.id)   // รอ item พร้อมก่อน (กัน race)
          let failedUploads = 0, lastErr = ''
          for (let i = 0; i < commentFiles.length; i++) {
            if (i > 0) await new Promise(r => setTimeout(r, 400))   // เว้นจังหวะ กัน burst throttle
            try { await spUploadAttachment('HD_TicketComments', createdComment.id, commentFiles[i]) }
            catch (e) { failedUploads++; lastErr = e instanceof Error ? e.message : String(e) }
          }
          if (failedUploads > 0) addToast('error', L(`แนบไฟล์ไม่สำเร็จ ${failedUploads} ไฟล์ (${lastErr})`, `${failedUploads} attachment(s) failed (${lastErr})`))
        }
      }
      const hadFiles = commentFiles.length > 0
      setComment('')
      setCommentFiles([])
      rich.clear()
      if (replyTo) setOpenThreads(p => ({ ...p, [replyTo.id]: true }))
      setReplyTo(null)
      loadComments()
      // attachment อาจยัง index ไม่ทันตอน $expand → โหลดซ้ำให้รูปโผล่เองไม่ต้อง F5
      if (hadFiles) { setTimeout(loadComments, 2000); setTimeout(loadComments, 5000) }
      // แจ้งเตือนภายใน (in-app) — agent + ผู้แจ้ง + สมาชิก ยกเว้นคนที่กดเอง
      if (ticket) {
        const submitter = ticket.Author?.EMail || ticket.CreatedByEmail
        const memberEmails = members.map(m => m.AgentEmail)
        const mentioned = mentionCandidates.filter(c =>
          comment.includes(`@${c.name}`) && c.email.toLowerCase() !== user.email.toLowerCase())
        const mentionedSet = new Set(mentioned.map(m => m.email.toLowerCase()))
        const link = `/tickets/${id}`
        const snippet = comment.slice(0, 200)

        // คนที่ถูก @ → แจ้งแบบเจาะจง (ไม่ให้ซ้ำกับ comment ปกติ)
        if (mentioned.length) {
          createNotification({
            recipients: mentioned.map(m => m.email),
            title: `📣 ${user.displayName} ถามถึงคุณใน ${ticket.TicketNumber}`,
            message: snippet,
            linkPath: link,
            eventType: 'comment_mention',
          })
          // ถูก @ = มีคนรอคำตอบจากคุณ — กระดิ่งในแอปเห็นก็ต่อเมื่อเปิดแอปอยู่
          const res = await sendTemplateEmail('comment_mention', {
            ticket_number: ticket.TicketNumber,
            ticket_title: ticket.Title,
            comment_text: textToHtml(text),
            mentioned_by: user.displayName,
            link: appLink(link),
          }, mentioned.map(m => m.email))
          const warn = mailFailText(L('บันทึกแล้ว', 'Saved'), res, 'comment_mention', L('คนที่ถูก @ ยังไม่ได้เมล', 'mentioned people have not been emailed'))
          if (warn) addToast('error', warn)
        }
        // คนภายในอื่นๆ → แจ้ง comment ปกติ (ตัดคนที่ถูก @ และคนกดเองออก)
        const internal = [...new Set([ticket.AssignedEmail, submitter, ...memberEmails].filter(Boolean) as string[])]
          .filter(e => e.toLowerCase() !== user.email.toLowerCase() && !mentionedSet.has(e.toLowerCase()))
        if (internal.length) {
          createNotification({
            recipients: internal,
            title: `💬 ${user.displayName} คอมเมนต์ใน ${ticket.TicketNumber}`,
            message: snippet,
            linkPath: link,
            eventType: 'comment_added',
          })
        }
      }

      // ── External = คุยกับลูกค้า → ส่งเข้าเธรดอีเมลเดิม ──
      // หัวข้อใช้ชื่อเรื่องที่ลูกค้าแจ้ง (emailService จัดให้) → ไคลเอนต์เมลจัดเป็นเธรดเดียว
      // ทุกคนใน loop อยู่ในเมลฉบับเดียว กด Reply All ต่อกันได้ทั้งวง
      if (effType === 'External' && ticket) {
        const me = user.email.toLowerCase()
        const submitter = ticket.Author?.EMail || ticket.CreatedByEmail
        const customer = [ticket.CustomerEmail, submitter].find(e => e && e.toLowerCase() !== me)
        if (!customer) {
          addToast('success', L('บันทึก Comment แล้ว (ไม่ได้ส่งเมล — ไม่พบอีเมลลูกค้า)', 'Comment saved (no email sent — customer email not found)'))
        } else {
          const cc = [ticket.AssignedEmail, submitter, ...members.map(m => m.AgentEmail)]
            .filter((e): e is string => !!e && e.toLowerCase() !== me && e.toLowerCase() !== customer.toLowerCase())
          // ข้อความที่คนพิมพ์เป็นข้อความล้วน — ต้องหนีอักขระ HTML ไม่งั้นข้อความอย่าง "<3"
          // จะทำให้เมลเพี้ยน และเป็นช่องฉีด HTML เข้าเมลถึงลูกค้า
          // ตารางที่วางมาส่งเป็นตารางจริงในเมล ไม่ใช่ข้อความคั่น tab
          // ผ่านตัวกรองมาแล้วตอนวาง จึงเหลือแต่แท็กในรายการขาว
          const bodyText = textToHtml(text || '(แนบไฟล์)').__html
            + (richForMail ? `<div style="margin-top:8px">${richForMail}</div>` : '')
            + (fileCount ? `<p style="color:#64748b;font-size:12px">📎 มีไฟล์แนบ ${fileCount} ไฟล์ — เปิดดูได้ใน Ticket (ไฟล์ไม่ได้แนบมากับอีเมลฉบับนี้)</p>` : '')
          const res = await sendTemplateEmail('comment_added', {
            ticket_number: ticket.TicketNumber,
            ticket_title:  ticket.Title,
            customer_name: ticket.CustomerName || '',
            assigned_name: ticket.AssignedToName || '-',
            // ผ่านการหนีอักขระและกรองมาแล้ว — บอกตัว render ว่าตัวนี้เป็น HTML จริง
            comment_text:  html(bodyText),
            link: appLink(`/tickets/${ticket.id}`),
          }, [customer], cc)
          const warn = mailFailText(L('บันทึกแล้ว', 'Saved'), res, 'comment_added', L('ลูกค้ายังไม่เห็นข้อความนี้', 'the customer has not seen this message'))
          if (warn) addToast('error', warn)
          else addToast('success', L(`ส่งถึงลูกค้าแล้ว (${customer})`, `Sent to customer (${customer})`))
        }
      } else {
        addToast('success', L('บันทึก Comment แล้ว', 'Comment saved'))
      }
    } catch { addToast('error', L('เกิดข้อผิดพลาด', 'Something went wrong')) } finally { setSending(false) }
  }

  function parseLikes(raw: string | undefined): string[] {
    if (!raw) return []
    try { const a = JSON.parse(raw); return Array.isArray(a) ? a : [] } catch { return [] }
  }

  async function toggleLike(c: TicketComment) {
    if (!user?.email || likeBusy === c.id) return
    const current = parseLikes(c.LikedBy)
    const next = current.includes(user.email)
      ? current.filter(e => e !== user.email)
      : [...current, user.email]
    const json = JSON.stringify(next)
    // optimistic
    setComments(prev => prev.map(x => x.id === c.id ? { ...x, LikedBy: json } : x))
    setLikeBusy(c.id)
    try {
      await spUpdate('HD_TicketComments', c.id, { LikedBy: json })
    } catch {
      // revert on failure
      setComments(prev => prev.map(x => x.id === c.id ? { ...x, LikedBy: c.LikedBy } : x))
      addToast('error', L('กดถูกใจไม่สำเร็จ', 'Could not like'))
    } finally { setLikeBusy(null) }
  }

  async function linkProject(projectId: string) {
    if (!ticket) return
    setLinkingProject(true)
    try {
      const value = projectId ? Number(projectId) : null
      await spUpdate('HD_Tickets', ticket.id, { ProjectID: value })
      setTicket(prev => prev ? { ...prev, ProjectID: value ?? undefined } : prev)
      addToast('success', value ? L('ผูกกับโครงการแล้ว', 'Linked to project') : L('นำออกจากโครงการแล้ว', 'Removed from project'))
    } catch { addToast('error', L('บันทึกไม่สำเร็จ', 'Save failed')) } finally { setLinkingProject(false) }
  }

  /**
   * เปลี่ยนสถานะ — agent ใช้ค่าจาก dropdown/ช่องบันทึก
   * ผู้แจ้งส่ง override มาตรง ๆ (ปุ่ม "ปิดงาน" / "เปิดกลับ") โดยไม่แตะ state ของฝั่ง agent
   */
  async function updateStatus(override?: { status: TicketStatus; note?: string }) {
    if (!ticket) return
    const status: TicketStatus = override?.status ?? newStatus
    const note = override ? (override.note ?? '') : resolutionNote
    const isClosing = ['Resolved', 'Closed'].includes(status)
    try {
      await spUpdate('HD_Tickets', ticket.id, {
        Status: status,
        ...(isClosing && {
          ResolvedDate: new Date().toISOString(),
          ResolutionNote: note,
        }),
      })
      setTicket(prev => prev ? {
        ...prev,
        Status: status,
        ...(isClosing && { ResolvedDate: new Date().toISOString(), ResolutionNote: note }),
      } : prev)
      // ปิดงานพร้อมตอบลูกค้า — บันทึกเป็นคอมเมนต์ "ถึงลูกค้า" แล้วส่งเข้าเธรดเมลเดิม
      // (เส้นทางเดียวกับ sendComment ฝั่ง External เพื่อให้ลูกค้าเห็นในเมลฉบับเดิม)
      if (isClosing && replyOnClose && isAgent && note.trim()) {
        try {
          await spCreate('HD_TicketComments', {
            Title: note.slice(0, 100),
            TicketID: ticket.id,
            CommentText: note,
            CommentType: 'External',
            CommentDate: new Date().toISOString(),
            ParentID: 0,
          })
          loadComments()
          const me = user?.email?.toLowerCase() ?? ''
          const submitterEmail = ticket.Author?.EMail || ticket.CreatedByEmail
          const customer = [ticket.CustomerEmail, submitterEmail].find(e => e && e.toLowerCase() !== me)
          if (customer) {
            const cc = [ticket.AssignedEmail, submitterEmail, ...members.map(m => m.AgentEmail)]
              .filter((e): e is string => !!e && e.toLowerCase() !== me && e.toLowerCase() !== customer.toLowerCase())
            const res = await sendTemplateEmail('comment_added', {
              ticket_number: ticket.TicketNumber,
              ticket_title: ticket.Title,
              customer_name: ticket.CustomerName || '',
              assigned_name: ticket.AssignedToName || '-',
              // ข้อความปิดงานเป็นข้อความล้วน (ลิงก์ KB เป็น URL เปล่า) — หนีอักขระเหมือนคอมเมนต์ปกติ
              // เดิมทางนี้ไม่ได้หนี ทั้งที่ทางคอมเมนต์ปกติหนีแล้ว
              comment_text: textToHtml(note),
              link: appLink(`/tickets/${ticket.id}`),
            }, [customer], cc)
            const warn = mailFailText(L('ปิดงานแล้ว', 'Closed'), res, 'comment_added', L('ลูกค้ายังไม่เห็นข้อความนี้', 'the customer has not seen this message'))
            if (warn) addToast('error', warn)
            else addToast('success', L(`ปิดงานและส่งถึงลูกค้าแล้ว (${customer})`, `Closed and sent to customer (${customer})`))
          } else {
            addToast('success', L('ปิดงานแล้ว (ไม่ได้ส่งเมล — ไม่พบอีเมลลูกค้า)', 'Closed (no email sent — customer email not found)'))
          }
        } catch {
          addToast('error', L('ปิดงานแล้ว แต่บันทึกข้อความตอบกลับไม่สำเร็จ', 'Closed, but the reply could not be saved'))
        }
      }

      // แจ้งเตือนภายใน (in-app) — agent + ผู้แจ้ง + สมาชิก ยกเว้นคนที่กดเอง
      {
        const actorEmail = user?.email?.toLowerCase() ?? ''
        const submitter = ticket.Author?.EMail || ticket.CreatedByEmail
        const memberEmails = members.map(m => m.AgentEmail)
        const internal = [...new Set([ticket.AssignedEmail, submitter, ...memberEmails].filter(Boolean) as string[])]
          .filter(e => e.toLowerCase() !== actorEmail)
        if (internal.length) {
          createNotification({
            recipients: internal,
            title: `🔄 ${ticket.TicketNumber} เปลี่ยนสถานะเป็น ${status}`,
            message: ticket.Title,
            linkPath: `/tickets/${id}`,
            eventType: 'ticket_status_changed',
          })
        }
      }
      // เมลถึงลูกค้าเมื่อสถานะเปลี่ยน — ถ้าปิดงานพร้อมตอบลูกค้า เมล comment_added ออกไปแล้ว ไม่ส่งซ้ำ
      const mailedViaReply = isClosing && replyOnClose && isAgent && !!note.trim()
      if (status !== ticket.Status && !mailedViaReply) {
        const me = user?.email?.toLowerCase() ?? ''
        const submitterEmail = ticket.Author?.EMail || ticket.CreatedByEmail
        const customer = [ticket.CustomerEmail, submitterEmail].find(e => e && e.toLowerCase() !== me)
        if (customer) {
          const cc = [ticket.AssignedEmail, submitterEmail, ...members.map(m => m.AgentEmail)]
            .filter((e): e is string => !!e && e.toLowerCase() !== me && e.toLowerCase() !== customer.toLowerCase())
          const res = await sendTemplateEmail('ticket_status_changed', {
            ticket_number: ticket.TicketNumber,
            ticket_title: ticket.Title,
            ticket_status: status,
            customer_name: ticket.CustomerName || '',
            assigned_name: ticket.AssignedToName || '-',
            link: appLink(`/tickets/${ticket.id}`),
          }, [customer], cc)
          const warn = mailFailText(L('อัปเดตสถานะแล้ว', 'Status updated'), res, 'ticket_status_changed', L('ลูกค้ายังไม่รู้สถานะใหม่', 'the customer does not know the new status'))
          if (warn) addToast('error', warn)
        }
      }
      addToast('success', L('อัปเดตสถานะแล้ว', 'Status updated'))
      // ปิดได้แล้วค่อยฉลอง — ไม่ใช่ทุกการเปลี่ยนสถานะ ไม่งั้นพลุจะกลายเป็นเรื่องน่ารำคาญ
      if (isClosing && !['Resolved', 'Closed'].includes(ticket.Status)) {
        celebrate()
        // ปิดงานแล้วไม่มีอะไรให้ทำต่อในหน้านี้ — พากลับที่มาให้เลย
        // หน่วงไว้ให้ทันเห็นว่า "สำเร็จ" ก่อน แล้วพลุจะตามไปเล่นต่อที่หน้าปลายทางเอง
        // (พลุอยู่ระดับแอป ไม่ได้ผูกกับหน้านี้)
        exitTimer.current = window.setTimeout(() => navigate(from?.from ?? '/my-work'), CLOSE_EXIT_MS)
      }
    } catch { addToast('error', L('เกิดข้อผิดพลาด', 'Something went wrong')) }
  }

  async function reassignAgent() {
    if (!ticket || !newAssignedEmail) return
    const agent = agents.find(a => a.EmailText === newAssignedEmail)
    setReassigning(true)
    try {
      // โยนงานให้คนอื่นต้องล้างสถานะ "รับงานแล้ว" ของคนก่อนหน้า
      // ไม่งั้นงานจะวิ่งเข้ารายการของคนใหม่ทันทีโดยไม่ผ่านกล่องรอรับงาน
      const res = await assignWork('HD_Tickets', ticket.id, newAssignedEmail,
        agent?.Title ?? '', user?.email, 'AssignedToName')
      if (res.missingAckColumns) addToast('error', ackColumnWarning('HD_Tickets'))
      const selfAssign = newAssignedEmail.toLowerCase() === (user?.email?.toLowerCase() ?? '')
      setTicket(prev => prev ? {
        ...prev,
        AssignedEmail: newAssignedEmail,
        AssignedToName: agent?.Title ?? '',
        IsAcknowledged: res.ackApplied ? selfAssign : prev.IsAcknowledged,
      } : prev)
      // แจ้งเตือนในแอป (กระดิ่ง) ให้คนรับช่วง — ยกเว้นถ้า reassign ให้ตัวเอง
      if (newAssignedEmail.toLowerCase() !== (user?.email?.toLowerCase() ?? '')) {
        createNotification({
          recipients: [newAssignedEmail],
          title: `🔁 คุณได้รับมอบหมาย Ticket ${ticket.TicketNumber ?? ''}`,
          message: ticket.Title,
          linkPath: `/tickets/${ticket.id}`,
          eventType: 'ticket_reassigned',
        })
      }
      addToast('success', L(`Reassign ให้ ${agent?.Title} แล้ว`, `Reassigned to ${agent?.Title}`))
      // งานไปรออยู่ในกล่อง "รอรับงาน" ของเขา — ต้องบอกเขาด้วย
      // ไม่งั้นเขาต้องบังเอิญเปิดหน้างานของฉันถึงจะรู้ว่ามีงานเข้า
      if (!selfAssign) {
        const mail = await notifyAssigned({
          kind: 'Ticket', id: ticket.id, title: ticket.Title,
          link: `/tickets/${ticket.id}`,
          fromEmail: user?.email, fromName: user?.displayName,
          due: ticket.DueDate, tag: ticket.Priority, status: ticket.Status,
          agentName: agent?.Title ?? newAssignedEmail, agentEmail: newAssignedEmail,
        })
        const warn = mail.sent ? null : assignFailMessage(mail.reason, mail.detail)
        if (warn) addToast('error', warn)
      }
      setNewAssignedEmail('')
    } catch { addToast('error', L('เกิดข้อผิดพลาด', 'Something went wrong')) } finally { setReassigning(false) }
  }

  async function acknowledge() {
    if (!ticket || !user) return
    try {
      await spUpdate('HD_Tickets', ticket.id, {
        IsAcknowledged: true,
        AcknowledgedBy: user.displayName,
        AcknowledgedDate: new Date().toISOString(),
      })
      setTicket(prev => prev ? { ...prev, IsAcknowledged: true } : prev)
      addToast('success', L('รับทราบ Ticket แล้ว', 'Ticket acknowledged'))
      // แจ้งคนที่มอบหมายมา — ไม่ว่าจะกดรับจากที่ไหนก็ต้องแจ้งเหมือนกัน
      const res = await notifyAcknowledged({
        kind: 'Ticket', id: ticket.id, title: ticket.Title,
        link: `/tickets/${ticket.id}`,
        fromEmail: ticket.Author?.EMail || ticket.CreatedByEmail || ticket.CustomerEmail,
        fromName: ticket.Author?.Title || ticket.CustomerName,
        due: ticket.DueDate, tag: ticket.Priority, status: ticket.Status,
        agentName: user.displayName, agentEmail: user.email,
      })
      const msg = res.sent ? null : ackFailMessage(res.reason, res.detail)
      if (msg) addToast('error', msg)
    } catch { addToast('error', L('เกิดข้อผิดพลาด', 'Something went wrong')) }
  }

  const isAgent = ['Agent', 'Supervisor', 'Boss', 'Admin'].includes(user?.role ?? '')
  // ผู้แจ้งจัดการ Ticket ของตัวเองได้ — จบ/ยังไม่จบ เป็นเรื่องที่เจ้าของปัญหาตัดสินได้ดีที่สุด
  const isRequester = !!ticket && isTicketRequester(ticket, user?.email)
  const isClosingStatus = ['Resolved', 'Closed'].includes(newStatus)

  const agentOptions = agents.map(a => ({
    value: a.EmailText ?? '',
    label: `${a.Title}${a.SupportGroup ? ` · ${a.SupportGroup}` : ''}${a.EmailText === ticket?.AssignedEmail ? ` ${tr('ticket.current')}` : ''}`,
  })).filter(o => o.value)

  if (loading) return <div className="p-6"><Skeleton className="h-96" /></div>
  if (!ticket) return <div className="p-6 text-gray-400">{tr('ticket.notFound')}</div>

  // group replies under their parent
  const repliesByParent = new Map<number, TicketComment[]>()
  comments.forEach(c => {
    if (c.ParentID) {
      const arr = repliesByParent.get(c.ParentID) ?? []
      arr.push(c)
      repliesByParent.set(c.ParentID, arr)
    }
  })
  // ใหม่สุดขึ้นบน — เมลลูกค้าที่เพิ่งตอบกลับต้องเห็นทันที ไม่ใช่ไปอยู่ล่างสุดจนดูเหมือนไม่มา
  // ส่วนคำตอบในเธรดยังเรียงเก่า→ใหม่ เพราะอ่านเป็นบทสนทนา
  // ใช้ CommentDate ก่อน ถ้าไม่มี (แถวจาก Power Automate บางตัว) ใช้ Id แทน
  const newestFirst = (a: TicketComment, b: TicketComment) =>
    (b.CommentDate ?? '').localeCompare(a.CommentDate ?? '') || b.id - a.id
  const topComments = comments.filter(c => !c.ParentID).sort(newestFirst)

  const renderComment = (c: TicketComment, isReply: boolean) => {
    // แยกบล็อกรูปแบบออกก่อน แล้วค่อยแกะเมลที่ relay มาจากส่วนข้อความ
    // ถ้าสลับลำดับ ตัวแกะเมลจะเจอแท็ก HTML แล้วตัดผิดที่
    const { plain: cPlain, html: cHtml } = splitRich(c.CommentText || '')
    const relayed = parseRelayed(cPlain)
    const author = relayed?.name ?? c.Author?.Title ?? '—'
    const handle = '@' + author.replace(/\s+/g, '')
    const likeList = parseLikes(c.LikedBy)
    const liked = !!user?.email && likeList.includes(user.email)
    const avatarSize = isReply ? 'w-7 h-7 text-xs' : 'w-9 h-9 text-sm'
    return (
      <div key={c.id} className="flex gap-3">
        <div className={`${avatarSize} rounded-full flex items-center justify-center text-white font-semibold flex-shrink-0`}
          style={{ backgroundColor: avatarColor(author) }} title={author}>
          {author.charAt(0).toUpperCase()}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap mb-0.5">
            <span className="text-[13px] font-medium text-gray-900 dark:text-gray-100">{handle}</span>
            <span className="text-xs text-gray-400">{timeAgo(c.CommentDate)}</span>
            {c.CommentType === 'Internal' ? (
              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400 font-medium">{tr('ticket.internal')}</span>
            ) : (
              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400 font-medium"
                title={relayed ? L('ลูกค้าตอบกลับทางอีเมล', 'Customer replied by email') : L('ส่งถึงลูกค้าทางอีเมล', 'Sent to customer by email')}>
                {relayed ? L('📩 จากลูกค้า', '📩 From customer') : L('✉️ ถึงลูกค้า', '✉️ To customer')}
              </span>
            )}
          </div>
          {/* เมลตอบกลับพ่วงบทสนทนาเก่ามาเสมอ — พับไว้ ไม่งั้นคอมเมนต์เดียวยาวกว่าทั้งเธรด */}
          <QuotedText text={relayed?.body ?? cPlain} className="text-sm text-gray-800 dark:text-gray-200 leading-relaxed" />
          {cHtml && <RichHtml html={cHtml} className="mt-1.5" />}
          {c.AttachmentFiles && c.AttachmentFiles.length > 0 && (
            <div className="flex flex-wrap gap-2 mt-2">
              {c.AttachmentFiles.map(f => (
                <AttachmentThumb key={f.FileName} listName="HD_TicketComments" itemId={c.id} fileName={f.FileName} />
              ))}
            </div>
          )}
          <div className="flex items-center gap-1 mt-1.5 -ml-1.5">
            <button type="button" disabled={likeBusy === c.id} onClick={() => toggleLike(c)}
              className={`flex items-center gap-1 px-1.5 py-1 rounded-full text-xs transition-colors disabled:opacity-50 ${liked ? 'text-primary-600' : 'text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800'}`}>
              <ThumbsUp size={14} fill={liked ? 'currentColor' : 'none'} />
              {likeList.length > 0 && <span>{likeList.length}</span>}
            </button>
            <button type="button"
              onClick={() => { setReplyTo({ id: isReply ? (c.ParentID as number) : c.id, author }); document.getElementById('comment-box')?.focus() }}
              className="flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors">
              <MessageSquare size={13} /> {tr('ticket.reply')}
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div>
      <Header title={ticket.TicketNumber ?? 'Ticket'}
        backTo={from?.from ?? '/my-work'}
        backLabel={from?.fromLabel ?? tr('ticket.myWork')}
        actions={<PopOutButton kind="ticket" id={ticket.id} title={`${ticket.TicketNumber ?? ''} ${ticket.Title}`.trim()} size={17} />} />
      {/* โครงเดียวกับหน้า Incident — งานอยู่ซ้าย บทสนทนาอยู่ขวา
          และเครื่องมือจัดการอยู่ในหน้าเลย ไม่ต้องกดปุ่มลอยเปิดลิ้นชักก่อน
          จอแคบกว่า lg เรียงลงล่าง เพราะสองคอลัมน์ครึ่งจอบนโน้ตบุ๊กอ่านไม่ได้ทั้งคู่ */}
      <div className="p-4 md:p-6 grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        <div className="space-y-4 min-w-0">

        {/* Main Info */}
        <Card>
          <div className="flex items-start justify-between mb-4 gap-3">
            <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100 flex-1">{ticket.Title}</h2>
            <div className="flex gap-2 flex-shrink-0">
              <Badge className={getPriorityColor(ticket.Priority)}>{label(ticket.Priority)}</Badge>
              <span className="relative group/badge inline-flex">
                <Badge className={getStatusColor(ticket.Status)}>{label(ticket.Status)}</Badge>
                {TICKET_STATUS_DESC[ticket.Status] && (
                  <span className="absolute left-0 top-full mt-1.5 z-50 hidden group-hover/badge:block w-60 bg-gray-900 dark:bg-gray-700 text-white text-xs rounded-lg px-3 py-2 shadow-xl pointer-events-none whitespace-normal">
                    <span className="font-semibold block mb-0.5">{label(ticket.Status)}</span>
                    <span className="text-gray-300">{TICKET_STATUS_DESC[ticket.Status].desc}</span>
                  </span>
                )}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm mb-4">
            <div>
              <p className="text-xs text-gray-400">{tr('ticket.reporter')}</p>
              <p className="font-medium">{ticket.CustomerName || '-'}</p>
              <p className="text-xs text-gray-400 truncate">{ticket.CustomerEmail}</p>
            </div>
            <div>
              <p className="text-xs text-gray-400">{L('ผู้รับผิดชอบ', 'Assigned')}</p>
              <p className="font-medium">{ticket.AssignedToName || '-'}</p>
              <p className="text-xs text-gray-400 truncate">{ticket.AssignedEmail}</p>
            </div>
            <div><p className="text-xs text-gray-400">{tr('ticket.createdAt')}</p><p>{formatDate(ticket.Created)}</p></div>
            <div><p className="text-xs text-gray-400">{L('กำหนดส่ง', 'Due Date')}</p><p>{formatDate(ticket.DueDate)}</p></div>
          </div>

          {/* โครงการที่สังกัด — Agent เปลี่ยนได้ คนอื่นเห็นเป็นลิงก์ */}
          <div className="flex flex-wrap items-center gap-2 mb-4 text-sm">
            <span className="text-xs text-gray-400">{tr('ticket.project')}</span>
            {isAgent ? (
              // ช่องค้นหาแบบกำหนดเอง — รายการกว้างเท่าช่องเสมอ (select ของเบราว์เซอร์ยืดตามชื่อที่ยาวที่สุด) และพิมพ์ค้นโครงการได้
              <SearchSelect className="w-full min-w-0" disabled={linkingProject}
                value={ticket.ProjectID ? String(ticket.ProjectID) : ''}
                onChange={v => linkProject(v)}
                placeholder={tr('ticket.noProject')}
                options={[{ value: '', label: tr('ticket.noProject') }, ...projects.map(p => ({
                  value: String(p.id),
                  label: `${p.Title}${p.Status !== 'Active' ? ` [${label(p.Status)}]` : ''}${p.Company ? ` (${p.Company})` : ''}`,
                }))]} />
            ) : ticket.ProjectID ? (
              <Link to={`/projects/${ticket.ProjectID}`} className="text-primary-600 hover:underline font-medium">
                {projects.find(p => p.id === ticket.ProjectID)?.Title ?? L(`โครงการ #${ticket.ProjectID}`, `Project #${ticket.ProjectID}`)}
              </Link>
            ) : (
              <span className="text-gray-400 text-xs">{tr('ticket.noProject')}</span>
            )}
            {isAgent && ticket.ProjectID && (
              <Link to={`/projects/${ticket.ProjectID}`} className="text-xs text-primary-600 hover:underline">
                {tr('ticket.openProject')} →
              </Link>
            )}
          </div>

          {ticket.IsAcknowledged && (() => {
            const by = ticket.AcknowledgedBy?.trim()
            const at = ticket.AcknowledgedDate ? formatDate(ticket.AcknowledgedDate) : ''
            const label = by && at
              ? tr('ticket.ackByAt').replace('{by}', by).replace('{at}', at)
              : by
                ? `${tr('tracking.acked')} — ${by}`
                : tr('tracking.acked')
            return (
              <div className="flex items-center gap-2 text-green-600 text-sm mb-4 bg-green-50 dark:bg-green-900/10 rounded-lg px-3 py-2">
                <CheckCircle2 size={15} />
                <span>{label}</span>
              </div>
            )
          })()}

          {ticket.Description && (
            <div className="bg-gray-50 dark:bg-gray-800 rounded-lg p-4 mb-3">
              <p className="text-xs text-gray-400 mb-1">{tr('ticket.description')}</p>
              <SmartText text={ticket.Description} className="text-sm text-gray-700 dark:text-gray-300" />
            </div>
          )}

          {/* ไฟล์แนบอยู่ใต้รายละเอียดเลย — เห็นรูปประกอบคู่กับเนื้อเรื่อง ไม่ต้องเลื่อนลงไปหาการ์ดแยก */}
          <div className="mb-3">
            <AttachmentSection listName="HD_Tickets" itemId={ticket.id} />
          </div>

          {ticket.ResolutionNote && (
            <div className="bg-green-50 dark:bg-green-900/10 border border-green-200 dark:border-green-900 rounded-lg p-4">
              <p className="text-xs text-green-600 dark:text-green-400 mb-1 font-medium">{tr('ticket.resolution')}</p>
              <p className="text-sm text-gray-700 dark:text-gray-300 whitespace-pre-wrap">{ticket.ResolutionNote}</p>
              {ticket.ResolvedDate && <p className="text-xs text-gray-400 mt-1">{tr('ticket.at')} {formatDate(ticket.ResolvedDate)}</p>}
            </div>
          )}
        </Card>

        {/* Actions */}
        {isAgent && (
          <Card>
            <h3 className="text-sm font-semibold mb-3">{tr('ticket.statusReassign')}</h3>

            {/* Status + Acknowledge */}
            <div className="space-y-3 mb-4">
              <div className="flex flex-wrap gap-2 items-center">
                <div className="relative group/status">
                  <select value={newStatus} onChange={e => setNewStatus(e.target.value as TicketStatus)}
                    className="px-3 py-1.5 text-sm border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 pr-8">
                    {(['Open', 'In Progress', 'Pending', 'Resolved', 'Closed'] as TicketStatus[]).map(s => (
                      <option key={s} value={s}>{label(s)}</option>
                    ))}
                  </select>
                  {/* Tooltip คำจำกัดความของสถานะที่เลือกอยู่ */}
                  {TICKET_STATUS_DESC[newStatus] && (
                    <div className="absolute left-0 top-full mt-1.5 z-50 hidden group-hover/status:block w-64 bg-gray-900 dark:bg-gray-700 text-white text-xs rounded-lg px-3 py-2 shadow-xl pointer-events-none">
                      <p className="font-semibold mb-0.5">{newStatus}</p>
                      <p className="text-gray-300">{TICKET_STATUS_DESC[newStatus].desc}</p>
                    </div>
                  )}
                </div>
                <Button size="sm" onClick={() => updateStatus()} disabled={newStatus === ticket.Status}>{tr('ticket.updateStatus')}</Button>
                {!ticket.IsAcknowledged && (
                  <Button size="sm" variant="outline" onClick={acknowledge}>
                    <CheckCircle2 size={14} /> {tr('tracking.ack')}
                  </Button>
                )}
              </div>

              {/* ResolutionNote — required when closing */}
              {isClosingStatus && (
                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1">
                    {tr('ticket.resolution')} {newStatus === 'Resolved' || newStatus === 'Closed' ? tr('ticket.recommendFill') : ''}
                  </label>
                  {/* เลือกข้อความสำเร็จรูป + แนบลิงก์บทความ แล้วค่อยแก้ข้อความได้ */}
                  <CloseReply
                    kind="Ticket"
                    category={ticket.Category}
                    vars={{
                      ticket_number: ticket.TicketNumber ?? '',
                      title: ticket.Title,
                      customer_name: ticket.CustomerName || '',
                      agent_name: user?.displayName ?? '',
                      resolution: resolutionNote,
                    }}
                    value={resolutionNote}
                    onChange={setResolutionNote}
                    className="mb-2"
                  />
                  <textarea
                    value={resolutionNote}
                    onChange={e => setResolutionNote(e.target.value)}
                    rows={8}
                    placeholder={tr('ticket.resolutionPlaceholder')}
                    className="w-full px-3 py-2 text-sm border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 focus:outline-none focus:ring-2 focus:ring-primary-500"
                  />
                  {/* ปิดงานคือจังหวะที่ลูกค้ารอคำตอบอยู่ — ให้ส่งได้จากตรงนี้เลย */}
                  {isAgent && (
                    <label className="flex items-center gap-2 text-xs text-gray-600 dark:text-gray-300 mt-2 cursor-pointer select-none">
                      <input type="checkbox" checked={replyOnClose} onChange={e => setReplyOnClose(e.target.checked)}
                        className="w-3.5 h-3.5 accent-primary-600" />
                      {L('ส่งข้อความนี้ถึงลูกค้าด้วย (เพิ่มเป็นคอมเมนต์ "ถึงลูกค้า" และส่งอีเมลในเธรดเดิม)', 'Also send this to the customer (adds a "To customer" comment and emails the existing thread)')}
                    </label>
                  )}
                </div>
              )}
            </div>

            {/* Reassign Agent */}
            <div className="border-t border-gray-100 dark:border-gray-800 pt-3">
              <p className="text-xs font-medium text-gray-500 mb-2 flex items-center gap-1">
                <UserCheck size={12} /> {L('มอบหมาย Agent ใหม่', 'Reassign Agent')}
              </p>
              <div className="flex gap-2">
                <SearchSelect
                  options={agentOptions}
                  value={newAssignedEmail}
                  onChange={setNewAssignedEmail}
                  placeholder={tr('ticket.searchAgent')}
                  emptyLabel={tr('ticket.selectAgent')}
                  className="flex-1"
                />
                <Button size="sm" variant="outline" onClick={reassignAgent}
                  disabled={reassigning || !newAssignedEmail || newAssignedEmail === ticket.AssignedEmail}>
                  {reassigning ? '...' : L('มอบหมายใหม่', 'Reassign')}
                </Button>
              </div>
            </div>
          </Card>
        )}

        {/* ผู้แจ้ง (ไม่ใช่ agent) จัดการงานของตัวเอง — เดิมไม่มีปุ่มอะไรเลย ต้องรอทีมมาปิดให้ */}
        {!isAgent && isRequester && (
          <Card>
            <h3 className="text-sm font-semibold mb-1">{L('งานของคุณ', 'Your request')}</h3>
            <p className="text-xs text-gray-400 mb-3">
              {L('สถานะตอนนี้', 'Current status')}: <span className="font-medium text-gray-600 dark:text-gray-300">{label(ticket.Status)}</span>
              {ticket.Status === 'Resolved' && L(' — ทีมแจ้งว่าแก้ไขแล้ว รอคุณยืนยัน', ' — the team reports it as resolved, awaiting your confirmation')}
            </p>
            <div className="space-y-2">
              {requesterActions(ticket.Status).map(act => (
                <div key={act.status + act.label} className="space-y-1.5">
                  {act.askNote && (
                    <textarea value={requesterNote} onChange={e => setRequesterNote(e.target.value)} rows={2}
                      placeholder={L('บอกทีมหน่อยว่ายังติดอะไร / เกิดอะไรขึ้นอีก', 'Tell the team what is still wrong / what happened again')}
                      className="w-full px-3 py-2 text-sm border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 focus:outline-none focus:ring-2 focus:ring-primary-500" />
                  )}
                  <Button size="sm" variant={act.tone === 'green' ? 'primary' : 'outline'} disabled={requesterBusy}
                    onClick={async () => {
                      setRequesterBusy(true)
                      try {
                        // เหตุผลที่พิมพ์ไปเป็นคอมเมนต์ด้วย ทีมจะได้เห็นในเธรด ไม่ใช่แค่สถานะเปลี่ยน
                        if (act.askNote && requesterNote.trim()) {
                          await spCreate('HD_TicketComments', {
                            Title: requesterNote.slice(0, 100), TicketID: ticket.id, CommentText: requesterNote,
                            CommentType: 'External', CommentDate: new Date().toISOString(), ParentID: 0,
                          })
                          loadComments()
                        }
                        await updateStatus({ status: act.status, note: act.status === 'Closed' ? 'ผู้แจ้งปิดงานเอง' : requesterNote })
                        setRequesterNote('')
                      } finally { setRequesterBusy(false) }
                    }}>
                    {act.label}
                  </Button>
                </div>
              ))}
            </div>
            <p className="text-[11px] text-gray-400 mt-3">
              {L('ปิดงานแล้วเปิดกลับได้ถ้าปัญหากลับมา — ไม่ต้องเปิด Ticket ใหม่ ประวัติจะอยู่ที่เดียว', 'You can reopen a closed request if the problem returns — no new Ticket needed, history stays in one place')}
            </p>
          </Card>
        )}

        {/* Team Members */}
        <Card>
          <h3 className="text-sm font-semibold mb-3 flex items-center gap-2">
            <UserPlus size={15} className="text-primary-600" /> {tr('ticket.team')}
          </h3>

          {/* Current members */}
          {members.length > 0 && (
            <div className="flex flex-wrap gap-2 mb-3">
              {members.map(m => (
                <div key={m.id} className="flex items-center gap-1.5 bg-gray-100 dark:bg-gray-800 rounded-full pl-1 pr-2 py-1">
                  <div className="w-6 h-6 rounded-full bg-primary-600 flex items-center justify-center text-white text-xs font-bold flex-shrink-0">
                    {m.Title.charAt(0).toUpperCase()}
                  </div>
                  <span className="text-xs font-medium text-gray-700 dark:text-gray-300">{m.Title}</span>
                  {isAgent && (
                    <button onClick={() => removeMember(m)}
                      className="text-gray-400 hover:text-red-500 transition-colors ml-0.5">
                      <X size={12} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Add member */}
          {isAgent && (
            <div className="flex gap-2">
              <SearchSelect
                options={agentOptions.filter(o => !members.some(m => m.AgentEmail === o.value) && o.value !== ticket.AssignedEmail)}
                value={inviteEmail}
                onChange={setInviteEmail}
                placeholder={tr('ticket.searchAgentAdd')}
                emptyLabel={tr('ticket.selectAgent')}
                className="flex-1"
              />
              <Button size="sm" onClick={inviteMember}
                disabled={inviting || !inviteEmail}>
                {inviting ? '...' : L('+ เชิญ', '+ Invite')}
              </Button>
            </div>
          )}

          {members.length === 0 && !isAgent && (
            <p className="text-sm text-gray-400">{tr('ticket.noMembers')}</p>
          )}
        </Card>
        </div>

        {/* คอมเมนต์อยู่ขวาแบ่งครึ่ง — ตอบลูกค้าไปพร้อมกับดูข้อมูลเคสได้ ไม่ต้องเลื่อนหา
            ติดหนึบด้านบน แต่จำกัดความสูงแค่ 1 หน้าจอแล้วเลื่อนในตัวเอง
            ไม่งั้นพอคอมเมนต์เยอะ ช่องพิมพ์จะเลื่อนไปไม่ถึง */}
        <div className="min-w-0 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto">
        {/* Comments */}
        <Card>
          <button onClick={() => setCommentsOpen(o => !o)} className="w-full flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold">{L('ความคิดเห็น', 'Comments')} ({comments.length})</h3>
            <ChevronDown size={16} className={`text-gray-400 transition-transform ${commentsOpen ? 'rotate-180' : ''}`} />
          </button>
          {commentsOpen && (
            <div className="space-y-5 mb-6">
              {comments.length === 0 && <p className="text-sm text-gray-400 text-center py-4">{tr('ticket.noComments')}</p>}
              {topComments.map(c => {
                const kids = repliesByParent.get(c.id) ?? []
                const open = openThreads[c.id]
                return (
                  <div key={c.id}>
                    {renderComment(c, false)}
                    {kids.length > 0 && (
                      <div className="ml-12 mt-2">
                        <button type="button" onClick={() => setOpenThreads(p => ({ ...p, [c.id]: !p[c.id] }))}
                          className="flex items-center gap-1 text-xs font-medium text-primary-600 hover:bg-primary-50 dark:hover:bg-primary-900/20 px-2 py-1 rounded-full transition-colors">
                          <ChevronDown size={14} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
                          {kids.length} {tr('ticket.replies')}
                        </button>
                        {open && <div className="space-y-4 mt-3">{kids.map(k => renderComment(k, true))}</div>}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}

          <FloatingComposer title={L(`ตอบ ${ticket.TicketNumber ?? 'Ticket'}`, `Reply to ${ticket.TicketNumber ?? 'Ticket'}`)}>
          <form onSubmit={sendComment} className="flex gap-3 pb-1">
            <div className="w-9 h-9 rounded-full flex items-center justify-center text-white text-sm font-semibold flex-shrink-0"
              style={{ backgroundColor: avatarColor(user?.displayName ?? 'U') }} title={user?.displayName}>
              {(user?.displayName ?? 'U').charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1 space-y-2">
              {replyTo && (
                <div className="flex items-center gap-1.5 text-xs">
                  <span className="text-gray-400">{tr('ticket.replyingTo')}</span>
                  <span className="font-medium text-primary-600">@{replyTo.author.replace(/\s+/g, '')}</span>
                  <button type="button" onClick={() => setReplyTo(null)} className="text-gray-400 hover:text-red-500">
                    <X size={12} />
                  </button>
                </div>
              )}
              {isAgent && (
                <div className="flex gap-2">
                  {(['Internal', 'External'] as const).map(t => (
                    <button key={t} type="button" onClick={() => setCommentType(t)}
                      className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors ${commentType === t ? 'bg-primary-600 text-white border-primary-600' : 'border-gray-200 dark:border-gray-700 text-gray-500'}`}>
                      {t === 'Internal' ? tr('ticket.internal') : tr('ticket.toCustomer')}
                    </button>
                  ))}
                  <span className="self-center text-[11px] text-gray-400">
                    {commentType === 'External'
                      ? L(`✉️ ส่งอีเมลถึง ${ticket?.CustomerEmail || 'ผู้แจ้ง'} ในเธรดเดิม`, `✉️ Emails ${ticket?.CustomerEmail || 'the requester'} in the existing thread`)
                      : L('🔒 เห็นเฉพาะทีมภายใน ไม่ส่งอีเมล', '🔒 Internal team only, no email')}
                  </span>
                </div>
              )}
              <div className="relative"
                onDragEnter={e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDragDepth(d => d + 1) } }}
                onDragOver={e => { if (e.dataTransfer.types.includes('Files')) e.preventDefault() }}
                onDragLeave={() => setDragDepth(d => Math.max(0, d - 1))}
                onDrop={e => {
                  if (!e.dataTransfer.files.length) return
                  e.preventDefault()
                  setDragDepth(0)
                  addFiles(Array.from(e.dataTransfer.files))
                }}>
                {/* คลุมทั้งกล่องตอนลากอยู่ — ทิ้งตรงไหนก็ได้ ไม่ต้องเล็งช่องเล็ก ๆ */}
                {dragDepth > 0 && (
                  <div className="absolute inset-0 z-20 flex items-center justify-center rounded-xl border-2 border-dashed border-primary-400 bg-primary-50/90 dark:bg-primary-900/40 pointer-events-none">
                    <span className="text-xs font-medium text-primary-700 dark:text-primary-200">{L('วางไฟล์ที่นี่ · แนบได้ทุกนามสกุล', 'Drop files here · any file type')}</span>
                  </div>
                )}
                <textarea ref={commentRef} id="comment-box" value={comment} onChange={onCommentChange} rows={1}
                  placeholder={tr('ticket.commentPlaceholder')}
                  onInput={e => { const t = e.currentTarget; t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px' }}
                  onPaste={e => {
                    // ไฟล์ที่ติดมา (เช่นภาพที่ capture หน้าจอ) แนบเสมอ
                    const files = Array.from(e.clipboardData.files)
                    if (files.length) addFiles(files, true)
                    // รูปแบบต้นฉบับ: เก็บเฉพาะตอนที่มีรูปแบบจริง ไม่ใช่ทุกครั้งที่วาง
                    const kept = rich.capture(e.clipboardData.getData('text/html'))
                    if (files.length || kept) e.preventDefault()
                  }}
                  className="w-full px-0 py-1.5 text-sm bg-transparent border-0 border-b border-gray-200 dark:border-gray-700 focus:outline-none focus:border-primary-500 resize-none transition-colors" />
                {/* @mention dropdown */}
                {mentionOpen && mentionMatches.length > 0 && (
                  <div className="absolute z-20 left-0 bottom-full mb-1 w-64 max-h-56 overflow-y-auto bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-lg shadow-lg">
                    <p className="px-3 py-1.5 text-[10px] uppercase tracking-wide text-gray-400 border-b border-gray-100 dark:border-gray-800">{tr('ticket.askTeam')}</p>
                    {mentionMatches.map(c => (
                      <button key={c.email} type="button" onClick={() => selectMention(c)}
                        className="w-full flex items-center gap-2 px-3 py-2 text-left text-sm hover:bg-primary-50 dark:hover:bg-primary-900/20">
                        <span className="w-6 h-6 rounded-full bg-primary-100 dark:bg-primary-900/40 text-primary-600 flex items-center justify-center text-xs font-semibold flex-shrink-0">{c.name.charAt(0)}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-gray-800 dark:text-gray-100">{c.name}</span>
                          <span className="block truncate text-[11px] text-gray-400">{c.email}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="flex justify-end gap-2">
                {(comment || replyTo) && (
                  <button type="button" onClick={() => { setComment(''); setReplyTo(null) }}
                    className="px-3 py-1.5 rounded-full text-xs font-medium text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors">
                    {tr('common.cancel')}
                  </button>
                )}
                <label className="flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs font-medium text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer">
                  <ImagePlus size={14} /> {tr('ticket.attachImage')}
                  <span className="hidden sm:inline text-[10px] text-gray-400">· {L('วางหรือลากก็ได้', 'or paste / drag')}</span>
                  <input type="file" multiple className="hidden"
                    onChange={e => { addFiles(e.target.files ? Array.from(e.target.files) : []); e.target.value = '' }} />
                </label>
                <Button type="submit" size="sm" disabled={sending || (!comment.trim() && commentFiles.length === 0 && !rich.html)}>
                  <Send size={14} /> {sending ? tr('ticket.sending') : L('ส่งความคิดเห็น', 'Comment')}
                </Button>
              </div>
              <RichPasteChip html={rich.html}
                onFlatten={() => rich.flatten(t => setComment(p => (p.trim() ? `${p.replace(/\s+$/, '')}\n${t}` : t)))}
                onDiscard={rich.clear} />
              {commentFiles.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {commentFiles.map((f, i) => (
                    <div key={i} className="relative">
                      {f.type.startsWith('image/')
                        ? <img src={URL.createObjectURL(f)} alt={f.name} title={`${f.name} · ${prettySize(f.size)}`}
                            className="w-14 h-14 object-cover rounded-lg border border-gray-200 dark:border-gray-700" />
                        : <div title={`${f.name} · ${prettySize(f.size)}`}
                            className="w-14 h-14 flex flex-col items-center justify-center gap-0.5 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 p-1">
                            <span className="text-lg leading-none">{TICKET_QUEUE_ICON[previewKind(f.type, f.name, f.size)]}</span>
                            <span className="text-[8px] text-gray-500 truncate w-full text-center">{f.name}</span>
                          </div>}
                      <button type="button" onClick={() => setCommentFiles(prev => prev.filter((_, x) => x !== i))}
                        className="absolute -top-1.5 -right-1.5 bg-red-500 text-white rounded-full w-4 h-4 flex items-center justify-center"><X size={10} /></button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </form>
          </FloatingComposer>
        </Card>
        </div>
      </div>
    </div>
  )
}
