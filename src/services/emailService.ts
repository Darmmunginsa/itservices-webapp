/**
 * Email Template Service
 * โหลด template จาก HD_EmailTemplates แล้ว sendMail ผ่าน Graph API
 */
import { spGet } from './sharepoint'
import { sendMail } from './graph'
import { findTemplate, templateProblem, renderTemplate, renderSubject, type MailVars, appLink } from '../utils/emailTemplate'
import { sendAsFallbackText, mailDetailText } from '../utils/mailSender'
import { useAppStore } from '../store/useAppStore'

// CC ทุกครั้งที่เปิด Ticket ใหม่ (ทีมวิศวกรต้องรับรู้ทุกเคส)
export const ALWAYS_CC_TICKET = 'engineer@itservices.co.th'

// เมลที่เกี่ยวกับ Ticket — ใช้ชื่อเรื่องของลูกค้าเป็นหัวข้อ (ไม่ใช่เลข Ticket)
// ทุก event ในเซ็ตนี้ใช้หัวข้อเดียวกัน = ไคลเอนต์อีเมลจัดเป็นเธรดเดียวฝั่งลูกค้า
const TICKET_EVENTS = new Set(['ticket_created', 'comment_added', 'ticket_status_changed'])

// event ที่ต้อง CC ทีมวิศวกรเสมอ — เปิดเคสใหม่ และตอบกลับลูกค้า (ทีมต้องเห็นทั้งเธรด)
const ALWAYS_CC_EVENTS = new Set(['ticket_created', 'comment_added'])

// เมลของ Incident — เปิด / มอบหมาย / ปิด ใช้ชื่อเคสเป็นหัวข้อเหมือนกันทั้งสามฉบับ
// ทุกฉบับจึงอยู่ในเธรดเดียว คนรับเห็นเรื่องเดียวต่อกันแทนที่จะเป็นเมลกระจัดกระจาย
const INCIDENT_EVENTS = new Set(['incident_created', 'incident_assigned', 'incident_resolved', 'incident_status_changed'])

/** ผลการส่ง — ok=false พร้อมเหตุผล เพื่อให้หน้าจอบอกผู้ใช้ได้ ไม่ใช่เงียบ */
export type SendResult =
  | { ok: true; /** 'self' = ส่งจากบัญชีคนกดแทนบัญชีกลาง (ไม่มีสิทธิ์ Send As) */ sentAs?: 'shared' | 'self' }
  | { ok: false; reason: 'no-template' | 'no-recipient' | 'failed'; detail?: string }

// เตือนเรื่อง Send As ครั้งเดียวต่อ session — ทุกเมลจะถอยเหมือนกันหมด เด้งทุกครั้งคือรำคาญ ไม่ใช่ข้อมูล
let _warnedSendAs = false

/**
 * แถบหัวเมลของ Incident — บอกเรื่องและความรุนแรงตั้งแต่บรรทัดแรก
 *
 * เมลปิดเคสใช้สีเขียวและไม่มีสัญญาณเตือน — แถบแดง 🚨 อยู่เหนือข้อความ
 * "แก้ไขเรียบร้อยแล้ว" ทำให้คนเปิดมาแล้วตกใจก่อนจะได้อ่านว่าเรื่องจบแล้ว
 */
function incidentBanner(title: string, severity: string, project: string, done: boolean): string {
  const hot = !done && (severity === 'Critical' || severity === 'High')
  const line = done ? '#16a34a' : hot ? '#dc2626' : '#f59e0b'
  const bg = done ? '#f0fdf4' : hot ? '#fef2f2' : '#fffbeb'
  const fg = done ? '#14532d' : hot ? '#991b1b' : '#92400e'
  const head = done ? '✅ Incident · แก้ไขแล้ว' : `🚨 Incident${severity ? ` · ${severity}` : ''}`
  return `<div style="border-left:4px solid ${line};background:${bg};padding:10px 14px;margin:0 0 14px;font-family:Segoe UI,sans-serif">
    <div style="font-size:15px;font-weight:700;color:${fg}">${head}</div>
    <div style="font-size:13px;color:#334155;margin-top:3px">${title}</div>
    ${project ? `<div style="font-size:12px;color:#64748b;margin-top:2px">โครงการ: ${project}</div>` : ''}
  </div>`
}

/** ปุ่ม อนุมัติ / ไม่อนุมัติ ท้ายเมลขอลา — เปิดหน้า #/leave-action ที่ทำรายการให้ทันที */
function leaveButtons(ids: string, note: string): string {
  // URL ธรรมดา ไม่มี # — ตัวตรวจลิงก์ของ Outlook มือถือเช็กลิงก์ที่มี # ไม่ผ่าน (main.tsx แปลงเป็นหน้า leave-action ให้)
  const url = (act: string) => `${appLink()}/?leave=${ids}&do=${act}`
  const btn = (act: string, label: string, bg: string) =>
    `<a href="${url(act)}" style="display:inline-block;background:${bg};color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:10px 22px;border-radius:8px;margin:0 8px 8px 0;font-family:Segoe UI,sans-serif">${label}</a>`
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  return `<div style="margin:18px 0 6px;font-family:Segoe UI,sans-serif">
    ${note ? `<div style="font-size:13px;color:#334155;margin-bottom:12px">เหตุผล: ${esc(note)}</div>` : ''}
    ${btn('approve', '✔ อนุมัติ', '#16a34a')}${btn('reject', '✖ ไม่อนุมัติ', '#dc2626')}
    <div style="font-size:11px;color:#64748b;margin-top:4px">กดแล้วระบบบันทึกให้ทันที (ต้องล็อกอินด้วยบัญชีผู้อนุมัติ)</div>
  </div>`
}

/** แถบเลข Ticket บนหัวเนื้อเมล (รูปแบบเดียวกับ Add-in) */
function ticketBanner(ticketNo: string): string {
  return `<div style="border-left:4px solid #2563eb;background:#eff6ff;padding:10px 14px;margin:0 0 14px;font-family:Segoe UI,sans-serif">
    <div style="font-size:15px;font-weight:700;color:#1e40af">Ticket No. ${ticketNo}</div>
    <div style="font-size:12px;color:#475569;margin-top:2px">กรุณาตอบกลับในอีเมลฉบับนี้เพื่อให้ข้อมูลอยู่ใน Ticket เดียวกัน</div>
  </div>`
}

export interface EmailTemplate {
  id: number
  Title: string
  EventKey: string
  Subject: string
  Body: string
  IsEnabled: boolean
  Recipients: string   // "customer" | "agent" | "approver" | "requester" | comma-separated
}

// Cache templates in memory (โหลดครั้งแรกครั้งเดียว)
let _cache: EmailTemplate[] | null = null
let _cacheTime = 0
const CACHE_TTL = 5 * 60 * 1000  // 5 min

// Cache sender address (บัญชีกลางที่ใช้ส่งอีเมล — เก็บใน HD_Options Category='EmailConfig')
let _sender: string | null = null
let _senderTime = 0

interface HDOption { id: number; Title: string; Category: string }

async function getTemplates(): Promise<EmailTemplate[]> {
  const now = Date.now()
  if (_cache && now - _cacheTime < CACHE_TTL) return _cache
  _cache = await spGet<EmailTemplate>('HD_EmailTemplates', undefined,
    'Id,Title,EventKey,Subject,Body,IsEnabled,Recipients')
  _cacheTime = now
  return _cache
}

// บัญชีกลาง default — ใช้เมื่อยังไม่ได้ตั้งค่าใน Admin (แก้ทับจาก HD_Options ได้)
const DEFAULT_SENDER = 'support@itservices.co.th'

/** ดึงบัญชีกลาง (sender) จาก HD_Options — ถ้าไม่ตั้งค่าจะใช้ DEFAULT_SENDER */
async function getSender(): Promise<string> {
  const now = Date.now()
  if (_sender !== null && now - _senderTime < CACHE_TTL) return _sender
  try {
    const opts = await spGet<HDOption>('HD_Options', "Category eq 'EmailConfig'", 'Id,Title,Category')
    _sender = opts[0]?.Title?.trim() || DEFAULT_SENDER
  } catch {
    _sender = DEFAULT_SENDER
  }
  _senderTime = now
  return _sender
}

/** ล้าง cache เมื่อ Admin บันทึก template หรือ sender ใหม่ */
export function clearEmailTemplateCache() {
  _cache = null
  _sender = null
}

/**
 * ส่ง email ตาม eventKey — ส่ง "ฉบับเดียว" เพื่อให้ทุกคนอยู่ใน thread เดียวกัน
 * @param eventKey   เช่น 'ticket_created'
 * @param vars       ตัวแปรสำหรับแทนใน template
 * @param recipients ผู้รับหลัก (To)
 * @param cc         ผู้รับ CC (อยู่ใน loop เดียวกัน reply ได้) — ตัดที่ซ้ำกับ To ออกอัตโนมัติ
 */
export async function sendTemplateEmail(
  eventKey: string,
  vars: MailVars,
  recipients: string[],
  cc: string[] = [],
): Promise<SendResult> {
  try {
    const templates = await getTemplates()
    const found = findTemplate(templates, eventKey)
    // "ไม่มี template" กับ "มีแต่ยังไม่เปิด" กับ "เปิดแล้วแต่เนื้อว่าง" คนละเรื่องกัน
    // เดิมตอบเหมือนกันหมดว่า "ยังไม่ได้เปิด" ซึ่งพาคนไปแก้ผิดจุด
    if (!found) return { ok: false, reason: 'no-template', detail: templateProblem(templates, eventKey) }
    const tpl = found

    // ตัวแปรถูกหนีอักขระเป็นค่าเริ่มต้น — ตัวที่เป็น HTML จริงต้องห่อ html() มาจากผู้เรียก
    let subject = renderSubject(tpl.Subject || '', vars)
    const rendered = renderTemplate(tpl.Body || '', vars)
    let body = rendered.text
    // template อ้างตัวแปรที่โค้ดไม่ได้ส่ง — ลบทิ้งแล้วบอกไว้ ดีกว่าปล่อย {{x}} ถึงลูกค้า
    if (rendered.missing.length) {
      console.warn(`[mail] template "${eventKey}" ใช้ตัวแปรที่ไม่มี: ${rendered.missing.join(', ')}`)
    }
    if (!subject || !body) {
      return {
        ok: false, reason: 'no-template',
        detail: `template "${eventKey}" เปิดอยู่ แต่ช่อง ${!subject ? 'Subject' : 'Body'} ว่าง`,
      }
    }

    // ── เมลของ Ticket: ใช้ "ชื่อเรื่องของลูกค้า" เป็นหัวข้อ ไม่ใช่เลข Ticket ──
    // (หลักการเดียวกับ Add-in) เลข Ticket ย้ายไปเป็นแถบบนเนื้อเมลแทน
    // ผลพลอยได้: ทุกเมลของ ticket เดียวกันใช้หัวข้อเดียวกัน → ไคลเอนต์อีเมลจัดเป็นเธรดเดียว
    const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')
    if (TICKET_EVENTS.has(eventKey) && str(vars.ticket_title)) {
      subject = str(vars.ticket_title)
      if (str(vars.ticket_number)) body = ticketBanner(str(vars.ticket_number)) + body
    }

    // ── เมลขอลา: ต่อปุ่มอนุมัติ/ไม่อนุมัติท้ายเมล ──
    if (eventKey === 'leave_requested' && /^\d+(,\d+)*$/.test(str(vars.leave_ids))) {
      body += leaveButtons(str(vars.leave_ids), str(vars.leave_note))
    }

    // ── เมลของ Incident: หัวข้อเดียวกันทั้งสามฉบับ → รวมเป็นเธรดเดียว ──
    if (INCIDENT_EVENTS.has(eventKey) && str(vars.incident_title)) {
      subject = `[Incident] ${str(vars.incident_title)}`
      body = incidentBanner(str(vars.incident_title), str(vars.severity), str(vars.project_name), eventKey === 'incident_resolved') + body
    }

    // dedupe (case-insensitive) + ตัด CC ที่ซ้ำกับ To
    const norm = (e: string) => e.trim().toLowerCase()
    const to = [...new Map(recipients.filter(Boolean).map(e => [norm(e), e])).values()]
    if (to.length === 0) return { ok: false, reason: 'no-recipient' }
    const toSet = new Set(to.map(norm))
    // เปิดเคสใหม่ / ตอบลูกค้า → CC ทีมวิศวกรเสมอ (ทำที่ service layer เพื่อครอบคลุมทุกจุดที่เรียก)
    const ccAll = ALWAYS_CC_EVENTS.has(eventKey) ? [...cc, ALWAYS_CC_TICKET] : cc
    const ccFinal = [...new Map(ccAll.filter(Boolean).map(e => [norm(e), e])).values()]
      .filter(e => !toSet.has(norm(e)))

    const from = await getSender()
    const sent = await sendMail(to, subject, body, { from: from || undefined, cc: ccFinal })
    if (sent.sentAs === 'self' && from && !_warnedSendAs) {
      _warnedSendAs = true
      useAppStore.getState().addToast('info', sendAsFallbackText(from, useAppStore.getState().user?.email))
    }
    return { ok: true, sentAs: sent.sentAs }
  } catch (e) {
    // email fail = non-critical, ไม่ throw — แต่คืนผลให้ผู้เรียกแจ้งผู้ใช้ได้ (แปลเป็นภาษาคนก่อน)
    const raw = e instanceof Error ? e.message : String(e)
    return { ok: false, reason: 'failed', detail: mailDetailText(raw, _sender ?? undefined) }
  }
}
