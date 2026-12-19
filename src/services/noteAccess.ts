/**
 * คำขอดูหมายเหตุของ Asset / Portal (ผู้ที่ไม่ใช่ Admin มองไม่เห็นหมายเหตุ)
 * ลิสต์ SharePoint: HD_NoteAccess
 *   Title (Single line)          — ชื่อรายการที่ขอ
 *   RequesterEmail (Single line) · RequesterName (Single line)
 *   AdminEmail (Single line)     — Admin ที่ผู้ขอเลือก
 *   TargetList (Single line)     — IT_Assets | IT_Portals
 *   TargetID (Number)
 *   Reason (Multiple lines, plain)
 *   Status (Single line)         — Pending | Approved | Rejected
 *   ExpiresAt (Date and Time)    — ใช้ได้ถึงเมื่อไร (Admin กำหนดตอนอนุมัติ)
 *   DecidedBy (Single line)
 */
import { useEffect, useState } from 'react'
import { spGet, spCreate, spUpdate } from './sharepoint'
import { createNotification } from './notificationService'
import { sendMail } from './graph'
import { useAppStore } from '../store/useAppStore'

export type NoteTarget = 'IT_Assets' | 'IT_Portals'
export interface NoteAccess {
  id: number; Title: string; RequesterEmail: string; RequesterName?: string; AdminEmail: string
  TargetList: NoteTarget; TargetID: number; Reason?: string; Status: 'Pending' | 'Approved' | 'Rejected'
  ExpiresAt?: string; DecidedBy?: string; Created?: string
}
const LIST = 'HD_NoteAccess'
const EVT = 'hd-note-access-changed'
const esc = (s: string) => s.replace(/'/g, "''")
const appUrl = (p: string) => `${location.origin}${location.pathname.replace(/\/$/, '')}#${p}`.replace(/#\/?#/, '#')

/** สิทธิ์ของฉัน — Admin เห็นทุกอัน · คนอื่นเห็นเฉพาะรายการที่ได้รับอนุมัติและยังไม่หมดอายุ */
export function useNoteAccess() {
  const user = useAppStore(s => s.user)
  const isAdmin = user?.role === 'Admin'
  const [mine, setMine] = useState<NoteAccess[]>([])
  const [now, setNow] = useState(() => Date.now())
  const email = user?.email
  useEffect(() => {
    if (!email || isAdmin) return
    const load = () => spGet<NoteAccess>(LIST, `RequesterEmail eq '${esc(email)}'`, 'Id,Title,TargetList,TargetID,Status,ExpiresAt,AdminEmail', 'Id desc', 500)
      .then(r => { setMine(r); setNow(Date.now()) }).catch(() => setMine([]))
    load(); window.addEventListener(EVT, load); return () => window.removeEventListener(EVT, load)
  }, [email, isAdmin])
  const canSee = (list: NoteTarget, id: number) => isAdmin || mine.some(g => g.TargetList === list && g.TargetID === id && g.Status === 'Approved' && (!g.ExpiresAt || new Date(g.ExpiresAt).getTime() > now))
  const pending = (list: NoteTarget, id: number) => mine.some(g => g.TargetList === list && g.TargetID === id && g.Status === 'Pending')
  return { isAdmin, canSee, pending }
}

export async function requestNoteAccess(p: { list: NoteTarget; id: number; title: string; adminEmail: string; adminName: string; reason: string; me: { email: string; name: string } }) {
  await spCreate(LIST, {
    Title: p.title.slice(0, 255), RequesterEmail: p.me.email, RequesterName: p.me.name, AdminEmail: p.adminEmail,
    TargetList: p.list, TargetID: p.id, Reason: p.reason, Status: 'Pending',
  })
  const kind = p.list === 'IT_Assets' ? 'Asset' : 'Portal'
  await createNotification({
    recipients: [p.adminEmail], eventType: 'note_access_request', linkPath: '/note-access',
    title: `🔒 ${p.me.name} ขอดูหมายเหตุ ${kind}: ${p.title}`, message: p.reason || '(ไม่ได้ระบุเหตุผล)',
  })
  sendMail(p.adminEmail, `[Helpdesk] คำขอดูหมายเหตุ ${kind}: ${p.title}`,
    `<div style="font-family:Segoe UI,sans-serif;font-size:14px;color:#222">
      <p>เรียน ${p.adminName}</p>
      <p><b>${p.me.name}</b> (${p.me.email}) ขอสิทธิ์ดูหมายเหตุของ ${kind} <b>${p.title}</b></p>
      <p>เหตุผล: ${p.reason ? p.reason.replace(/</g, '&lt;') : '-'}</p>
      <p><a href="${appUrl('/note-access')}" style="display:inline-block;background:#0F4C81;color:#fff;padding:8px 16px;border-radius:6px;text-decoration:none">เปิดหน้าอนุมัติ</a></p>
    </div>`).catch(() => {})
  window.dispatchEvent(new Event(EVT))
}

export async function decideNoteAccess(r: NoteAccess, approve: boolean, days: number, adminName: string) {
  const ExpiresAt = approve ? new Date(Date.now() + days * 86400000).toISOString() : null
  await spUpdate(LIST, r.id, { Status: approve ? 'Approved' : 'Rejected', ExpiresAt, DecidedBy: adminName })
  const kind = r.TargetList === 'IT_Assets' ? 'Asset' : 'Portal'
  await createNotification({
    recipients: [r.RequesterEmail], eventType: 'note_access_decided', linkPath: r.TargetList === 'IT_Assets' ? '/assets' : '/portals',
    title: approve ? `✅ อนุมัติให้ดูหมายเหตุ ${kind}: ${r.Title} (${days} วัน)` : `❌ ไม่อนุมัติคำขอดูหมายเหตุ ${kind}: ${r.Title}`,
    message: approve ? `ใช้ได้ถึง ${new Date(ExpiresAt!).toLocaleString('th-TH')} · โดย ${adminName}` : `โดย ${adminName}`,
  })
  window.dispatchEvent(new Event(EVT))
}

export async function revokeNoteAccess(r: NoteAccess) {
  await spUpdate(LIST, r.id, { ExpiresAt: new Date().toISOString() })
  window.dispatchEvent(new Event(EVT))
}

export function listNoteRequests() {
  return spGet<NoteAccess>(LIST, undefined, 'Id,Title,RequesterEmail,RequesterName,AdminEmail,TargetList,TargetID,Reason,Status,ExpiresAt,DecidedBy,Created', 'Id desc', 500)
}
