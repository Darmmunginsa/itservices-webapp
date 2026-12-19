// อนุมัติ / ไม่อนุมัติวันลาจากปุ่มในอีเมล — ไม่ต้องเข้าเมนูหาคำขอเอง
//
// ลิงก์ในเมล: #/leave-action?ids=12,13,14&do=approve|reject
//   approve → ทำทันทีที่เปิดหน้า (คลิกเดียวจบ)
//   reject  → ถามเหตุผล (ไม่บังคับ) แล้วกดยืนยัน
//
// ความปลอดภัยมาจากการล็อกอิน ไม่ใช่จากลิงก์: ทำรายการได้เฉพาะคำขอที่ ApproverEmail = คนที่ล็อกอินอยู่
// และยังเป็น Pending — เมลถูกส่งต่อให้คนอื่น หรือกดซ้ำ ก็ไม่เกิดอะไร
import { label } from '../i18n/labels'
import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { CheckCircle2, XCircle, Loader2, AlertTriangle } from 'lucide-react'
import { spGet, spUpdate } from '../services/sharepoint'
import { sendTemplateEmail } from '../services/emailService'
import { appLink } from '../utils/emailTemplate'
import { useAppStore } from '../store/useAppStore'
import type { LeaveRequest } from '../types/common'

type Phase = 'loading' | 'confirm-reject' | 'working' | 'done' | 'nothing' | 'error'

export default function LeaveAction() {
  const [params] = useSearchParams()
  const user = useAppStore(s => s.user)
  const ids = (params.get('ids') ?? '').split(',').map(Number).filter(n => Number.isInteger(n) && n > 0).slice(0, 60)
  const approve = params.get('do') !== 'reject'
  const [phase, setPhase] = useState<Phase>(ids.length ? 'loading' : 'nothing')
  const [mine, setMine] = useState<LeaveRequest[]>([])       // คำขอที่ฉันอนุมัติได้ และยังรออยู่
  const [already, setAlready] = useState<LeaveRequest[]>([]) // ตัดสินไปแล้ว
  const [reason, setReason] = useState('')
  const [mailWarn, setMailWarn] = useState('')
  const started = useRef(false)

  async function decide(rows: LeaveRequest[], ok: boolean, why: string) {
    setPhase('working')
    try {
      for (const l of rows) {
        await spUpdate('HD_LeaveRequests', l.id, ok
          ? { Status: 'Approved', ApproverName: user?.displayName ?? '', ApprovedDate: new Date().toISOString() }
          : { Status: 'Rejected', ApproverName: user?.displayName ?? '', RejectReason: why })
      }
      const first = rows[0]
      if (first?.RequestedEmail) {
        const res = await sendTemplateEmail('leave_decision', {
          requester_name: first.RequestedBy ?? '',
          leave_type:     first.LeaveType ?? '',
          leave_date:     rows.map(r => r.LeaveDate).sort().join(', '),
          leave_status:   ok ? 'อนุมัติ' : 'ไม่อนุมัติ',
          approver_name:  user?.displayName ?? '',
          link:           appLink(),
        }, [first.RequestedEmail])
        if (!res.ok) setMailWarn('บันทึกผลแล้ว แต่ส่งเมลแจ้งผู้ขอลาไม่สำเร็จ — ช่วยแจ้งเขาเองด้วย')
      }
      setPhase('done')
    } catch { setPhase('error') }
  }

  useEffect(() => {
    if (started.current || !user?.email || !ids.length) return
    started.current = true
    const me = user.email.toLowerCase()
    spGet<LeaveRequest>('HD_LeaveRequests', ids.map(i => `Id eq ${i}`).join(' or '))
      .then(rows => {
        const forMe = rows.filter(r => (r.ApproverEmail ?? '').toLowerCase() === me)
        const pending = forMe.filter(r => r.Status === 'Pending')
        setMine(pending)
        setAlready(forMe.filter(r => r.Status !== 'Pending'))
        if (!pending.length) setPhase('nothing')
        else if (approve) void decide(pending, true, '')
        else setPhase('confirm-reject')
      })
      .catch(() => setPhase('error'))
  }, [user?.email])  // eslint-disable-line react-hooks/exhaustive-deps

  const who = mine[0] ?? already[0]
  const summary = (rows: LeaveRequest[]) => rows.length > 0 && (
    <div className="text-sm text-gray-600 dark:text-gray-300 bg-gray-50 dark:bg-gray-800 rounded-lg p-3 text-left">
      <p><b>{who?.RequestedBy}</b> · {label(who?.LeaveType)}</p>
      <p className="text-xs text-gray-500 mt-1">{rows.map(r => r.LeaveDate).sort().join(', ')} ({rows.length} วัน)</p>
      {who?.Note && <p className="text-xs text-gray-500 mt-1">เหตุผล: {who.Note}</p>}
    </div>
  )

  return (
    <div className="min-h-[70vh] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl p-6 text-center space-y-4">
        {(phase === 'loading' || phase === 'working') && (
          <>
            <Loader2 className="mx-auto animate-spin text-primary-600" size={36} />
            <p className="text-sm text-gray-500">{phase === 'loading' ? 'กำลังเปิดคำขอลา…' : 'กำลังบันทึก…'}</p>
          </>
        )}

        {phase === 'confirm-reject' && (
          <>
            <XCircle className="mx-auto text-red-500" size={36} />
            <h2 className="font-semibold">ไม่อนุมัติการลานี้?</h2>
            {summary(mine)}
            <textarea value={reason} onChange={e => setReason(e.target.value)} rows={2} placeholder="เหตุผล (ไม่บังคับ)"
              className="w-full text-sm border border-gray-200 dark:border-gray-700 rounded-lg px-3 py-2 bg-white dark:bg-gray-800" />
            <div className="flex gap-2">
              <button onClick={() => decide(mine, false, reason.trim())} className="flex-1 bg-red-600 hover:bg-red-700 text-white text-sm font-medium rounded-lg py-2">ยืนยันไม่อนุมัติ</button>
              <button onClick={() => decide(mine, true, '')} className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium rounded-lg py-2">เปลี่ยนใจ — อนุมัติ</button>
            </div>
          </>
        )}

        {phase === 'done' && (
          <>
            <CheckCircle2 className="mx-auto text-emerald-500" size={40} />
            <h2 className="font-semibold">บันทึกผลแล้ว</h2>
            {summary(mine)}
            <p className="text-xs text-gray-500">{mailWarn || 'ผู้ขอลาได้รับเมลแจ้งผลแล้ว — ปิดหน้านี้ได้เลย'}</p>
          </>
        )}

        {phase === 'nothing' && (
          <>
            <AlertTriangle className="mx-auto text-amber-500" size={36} />
            <h2 className="font-semibold">{already.length ? 'คำขอนี้ถูกตัดสินไปแล้ว' : 'ไม่มีคำขอที่คุณอนุมัติได้ในลิงก์นี้'}</h2>
            {already.length > 0
              ? <>{summary(already)}<p className="text-xs text-gray-500">สถานะ: {already[0].Status === 'Approved' ? 'อนุมัติแล้ว' : 'ไม่อนุมัติ'}</p></>
              : <p className="text-xs text-gray-500">อาจถูกยกเลิกไปแล้ว หรือบัญชีที่ล็อกอินอยู่ ({user?.email}) ไม่ใช่ผู้อนุมัติของคำขอนี้</p>}
          </>
        )}

        {phase === 'error' && (
          <>
            <AlertTriangle className="mx-auto text-red-500" size={36} />
            <h2 className="font-semibold">ทำรายการไม่สำเร็จ</h2>
            <p className="text-xs text-gray-500">ลองกดลิงก์ในเมลอีกครั้ง หรืออนุมัติจากหน้าแรกของ Helpdesk</p>
          </>
        )}

        {phase !== 'loading' && phase !== 'working' && (
          <Link to="/" className="inline-block text-xs text-primary-600 hover:underline">ไปหน้าแรก Helpdesk</Link>
        )}
      </div>
    </div>
  )
}
