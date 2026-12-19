import { useEffect, useState } from 'react'
import { uiLocale } from '../utils/dateUtils'
import { Navigate } from 'react-router-dom'
import { Header } from '../components/layout/Header'
import { Button } from '../components/common/Button'
import { decideNoteAccess, listNoteRequests, revokeNoteAccess, type NoteAccess } from '../services/noteAccess'
import { useAppStore } from '../store/useAppStore'

const DAYS = [1, 7, 30, 90]
const fmt = (s?: string) => s ? new Date(s).toLocaleString(uiLocale(), { day: 'numeric', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—'

/** หน้า Admin: อนุมัติ / ปฏิเสธ / ถอนสิทธิ์ ดูหมายเหตุ Asset · Portal */
export default function NoteAccessAdmin() {
  const user = useAppStore(s => s.user)
  const addToast = useAppStore(s => s.addToast)
  const [rows, setRows] = useState<NoteAccess[] | null>(null)
  const [days, setDays] = useState<Record<number, number>>({})
  const [err, setErr] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const load = () => listNoteRequests().then(r => { setRows(r); setErr(false); setNow(Date.now()) }).catch(() => { setRows([]); setErr(true) })
  useEffect(() => { load() }, [])
  if (user && user.role !== 'Admin') return <Navigate to="/" />

  const pending = (rows ?? []).filter(r => r.Status === 'Pending')
  const active = (rows ?? []).filter(r => r.Status === 'Approved' && r.ExpiresAt && new Date(r.ExpiresAt).getTime() > now)
  const past = (rows ?? []).filter(r => !pending.includes(r) && !active.includes(r)).slice(0, 50)
  async function decide(r: NoteAccess, ok: boolean) {
    try { await decideNoteAccess(r, ok, days[r.id] ?? 7, user?.displayName ?? 'Admin'); addToast('success', ok ? 'อนุมัติแล้ว' : 'ปฏิเสธแล้ว'); load() }
    catch { addToast('error', 'บันทึกไม่สำเร็จ') }
  }
  const kind = (r: NoteAccess) => r.TargetList === 'IT_Assets' ? 'Asset' : 'Portal'
  const Who = ({ r }: { r: NoteAccess }) => <span><b>{r.RequesterName || r.RequesterEmail}</b> · {kind(r)}: {r.Title}</span>

  return (
    <div>
      <Header title="คำขอดูหมายเหตุ" />
      <div className="p-4 md:p-6 space-y-6 max-w-4xl">
        {err && <p className="text-sm rounded-lg bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-300 p-3">ยังไม่มีลิสต์ <code>HD_NoteAccess</code> ใน SharePoint — สร้างลิสต์ตามคอลัมน์ใน src/services/noteAccess.ts ก่อน</p>}
        <section>
          <h2 className="text-sm font-semibold mb-2">รออนุมัติ ({pending.length})</h2>
          {rows === null ? <p className="text-xs text-gray-400">กำลังโหลด…</p> : pending.length === 0 ? <p className="text-xs text-gray-400">ไม่มีคำขอค้าง</p> :
            <div className="space-y-2">{pending.map(r => (
              <div key={r.id} className="rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2"><Who r={r} /><span className="ml-auto text-[11px] text-gray-400">{fmt(r.Created)} · ส่งถึง {r.AdminEmail}</span></div>
                {r.Reason && <p className="text-xs text-gray-500 mt-1 whitespace-pre-wrap">เหตุผล: {r.Reason}</p>}
                <div className="flex flex-wrap items-center gap-2 mt-2">
                  <span className="text-xs text-gray-500">ให้ดูได้</span>
                  {DAYS.map(d => (
                    <button key={d} type="button" onClick={() => setDays(s => ({ ...s, [r.id]: d }))}
                      className={`px-2 py-0.5 rounded-md text-xs border ${(days[r.id] ?? 7) === d ? 'border-primary-600 bg-primary-50 text-primary-700' : 'border-gray-200 dark:border-gray-700 text-gray-500'}`}>{d} วัน</button>
                  ))}
                  <span className="flex-1" />
                  <Button variant="secondary" onClick={() => decide(r, false)}>ปฏิเสธ</Button>
                  <Button onClick={() => decide(r, true)}>อนุมัติ</Button>
                </div>
              </div>))}</div>}
        </section>
        <section>
          <h2 className="text-sm font-semibold mb-2">สิทธิ์ที่ใช้งานอยู่ ({active.length})</h2>
          {active.length === 0 ? <p className="text-xs text-gray-400">—</p> :
            <div className="divide-y divide-gray-100 dark:divide-gray-800 rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900">{active.map(r => (
              <div key={r.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
                <Who r={r} /><span className="ml-auto text-[11px] text-gray-400">ถึง {fmt(r.ExpiresAt)}</span>
                <button type="button" onClick={async () => { await revokeNoteAccess(r).catch(() => {}); load() }} className="text-xs text-red-600 hover:underline">ถอนสิทธิ์</button>
              </div>))}</div>}
        </section>
        {past.length > 0 && <section>
          <h2 className="text-sm font-semibold mb-2 text-gray-500">ประวัติ</h2>
          <div className="text-xs text-gray-500 space-y-1">{past.map(r => (
            <div key={r.id} className="flex gap-2"><span>{r.Status === 'Rejected' ? '❌' : '⌛'}</span><Who r={r} /><span className="ml-auto">{r.DecidedBy ?? ''} · {fmt(r.ExpiresAt || r.Created)}</span></div>))}</div>
        </section>}
      </div>
    </div>
  )
}
