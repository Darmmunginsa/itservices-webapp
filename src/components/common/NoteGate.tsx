import { useEffect, useState, type ReactNode } from 'react'
import { Lock, Send } from 'lucide-react'
import { Modal } from './Modal'
import { Button } from './Button'
import { spGet } from '../../services/sharepoint'
import { requestNoteAccess, useNoteAccess, type NoteTarget } from '../../services/noteAccess'
import { L } from '../../i18n/labels'
import { useAppStore } from '../../store/useAppStore'

/**
 * แสดงหมายเหตุ (children) เฉพาะคนที่มีสิทธิ์ — Admin หรือได้รับอนุมัติและยังไม่หมดอายุ
 * คนอื่นเห็นแถบ 🔒 พร้อมปุ่ม "ขอสิทธิ์ดู" ส่งคำขอถึง Admin ที่เลือก
 */
export function NoteGate({ list, id, title, hasNote, children }: { list: NoteTarget; id: number; title: string; hasNote: boolean; children: ReactNode }) {
  const { canSee, pending } = useNoteAccess()
  const user = useAppStore(s => s.user)
  const addToast = useAppStore(s => s.addToast)
  const [open, setOpen] = useState(false)
  const [admins, setAdmins] = useState<{ Title: string; EmailText: string }[]>([])
  const [admin, setAdmin] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open || admins.length) return
    spGet<{ Title: string; EmailText: string }>('HD_AgentProfiles', "Role eq 'Admin'", 'Title,EmailText', 'Title asc', 100)
      .then(a => { const ok = a.filter(x => x.EmailText); setAdmins(ok); setAdmin(ok[0]?.EmailText ?? '') }).catch(() => {})
  }, [open, admins.length])

  if (!hasNote) return null
  if (canSee(list, id)) return <>{children}</>
  const wait = pending(list, id)
  async function send() {
    const a = admins.find(x => x.EmailText === admin)
    if (!a || !user) return
    setBusy(true)
    try {
      await requestNoteAccess({ list, id, title, adminEmail: a.EmailText, adminName: a.Title, reason: reason.trim(), me: { email: user.email, name: user.displayName } })
      addToast('success', L(`ส่งคำขอถึง ${a.Title} แล้ว`, `Request sent to ${a.Title}`)); setOpen(false); setReason('')
    } catch { addToast('error', L('ส่งคำขอไม่สำเร็จ — ตรวจว่ามีลิสต์ HD_NoteAccess แล้ว', 'Request failed — check that the HD_NoteAccess list exists')) }
    finally { setBusy(false) }
  }
  return (
    <>
      <div className="flex items-center gap-2 rounded-lg border border-dashed border-gray-300 dark:border-gray-700 px-3 py-2 text-xs text-gray-500">
        <Lock size={13} className="shrink-0" />
        <span className="flex-1">{L('หมายเหตุ (เฉพาะ Admin)', 'Note (Admin only)')}</span>
        {wait
          ? <span className="text-amber-600 dark:text-amber-400">⏳ {L('รออนุมัติ', 'Pending approval')}</span>
          : <button type="button" onClick={e => { e.stopPropagation(); setOpen(true) }} className="text-primary-600 hover:underline font-medium">{L('ขอสิทธิ์ดู', 'Request access')}</button>}
      </div>
      <Modal open={open} onClose={() => setOpen(false)} title={L('ขอสิทธิ์ดูหมายเหตุ', 'Request note access')} size="sm">
        <div className="space-y-3 text-sm">
          <p className="text-gray-500 text-xs">{L('รายการ', 'Item')}: <b className="text-gray-800 dark:text-gray-200">{title}</b></p>
          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-300 mb-1">{L('ส่งถึง Admin', 'Send to Admin')}</label>
            <select value={admin} onChange={e => setAdmin(e.target.value)} className="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 px-3 py-2 text-sm">
              {admins.length === 0 && <option value="">{L('กำลังโหลด…', 'Loading…')}</option>}
              {admins.map(a => <option key={a.EmailText} value={a.EmailText}>{a.Title}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-300 mb-1">{L('เหตุผล', 'Reason')}</label>
            <textarea value={reason} onChange={e => setReason(e.target.value)} rows={3} placeholder={L('เช่น ต้องใช้ข้อมูลเข้าเครื่องเพื่อลง Patch', 'e.g. need login details to install a patch')}
              className="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 px-3 py-2 text-sm" />
          </div>
          <Button onClick={send} disabled={busy || !admin} className="w-full justify-center"><Send size={14} /> {busy ? L('กำลังส่ง…', 'Sending…') : L('ส่งคำขอ', 'Send request')}</Button>
          <p className="text-[11px] text-gray-400">{L('Admin จะได้รับแจ้งเตือนในกระดิ่งและอีเมล เมื่ออนุมัติแล้วจะเห็นหมายเหตุของรายการนี้ตามระยะเวลาที่ Admin กำหนด', 'The Admin is notified via the bell and email. Once approved, you can see this note for the period the Admin sets.')}</p>
        </div>
      </Modal>
    </>
  )
}
