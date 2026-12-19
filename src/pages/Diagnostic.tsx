import { useEffect, useState } from 'react'
import { CheckCircle, XCircle, Loader } from 'lucide-react'
import { Header } from '../components/layout/Header'
import { Card } from '../components/common/Card'
import { spGet, spListInfo } from '../services/sharepoint'
import { sendMail } from '../services/graph'
import { useAppStore } from '../store/useAppStore'
import { L } from '../i18n/labels'
import { sendAsFallbackText, mailDetailText } from '../utils/mailSender'
import { listHealth, listHealthText } from '../utils/uploadError'
import { findTemplate, templateProblem, placeholdersOf, EVENT_VARS, KNOWN_EVENTS, type TemplateRow } from '../utils/emailTemplate'

const ALL_LISTS = [
  'HD_AgentProfiles',
  'HD_Announcements',
  'HD_Tickets',
  'HD_TicketComments',
  'HD_Focus',
  'HD_LeaveRequests',
  'HD_Holidays',
  'HD_Tracking',
  'HD_Contracts',
  'HD_Skills',
  'IT_Assets',
  'PM_Projects',
  'PM_Tasks',
  'PM_Notes',
  'PM_Incidents',
]

/**
 * EventKey ที่โค้ดเรียกใช้จริง — ต้องตรงกับที่กรอกใน HD_EmailTemplates
 *
 * ทำหน้านี้เพราะเคยเจอว่า EventKey มีช่องว่างท้ายบรรทัด ระบบจึงบอกว่า
 * "ยังไม่ได้เปิด template" ทั้งที่แถวนั้นเปิดอยู่ — ไม่มีทางรู้เลยถ้าไม่เทียบทีละตัว
 */

interface TplRow extends TemplateRow { id: number; Title: string }

interface TplResult {
  key: string
  ok: boolean
  note: string
}

type Status = 'pending' | 'ok' | 'error'

interface Result {
  list: string
  status: Status
  count?: number
  error?: string
  /** แนบไฟล์ได้ไหม (สิทธิ์ของคนที่ล็อกอิน + ลิสต์เปิดแนบไฟล์) */
  attach?: { ok: boolean; note: string }
}

async function testList(name: string): Promise<Result> {
  try {
    const items = await spGet<Record<string, unknown>>(name, undefined, 'Id', undefined, 1)
    // ถามลิสต์ตรง ๆ ว่าคนนี้แนบไฟล์ได้ไหม — คำตอบของ "ทำไมบางคนแนบไม่ได้" อยู่ตรงนี้
    let attach: Result['attach']
    try {
      const h = listHealth(await spListInfo(name))
      attach = { ok: h.canAttach, note: listHealthText(h) }
    } catch { /* อ่านข้อมูลลิสต์ไม่ได้ — ไม่ใช่เรื่องใหญ่ */ }
    return { list: name, status: 'ok', count: items.length, attach }
  } catch (e) {
    return { list: name, status: 'error', error: (e as Error).message }
  }
}

export default function Diagnostic() {
  const [results, setResults] = useState<Result[]>(ALL_LISTS.map(l => ({ list: l, status: 'pending' })))
  const [done, setDone] = useState(false)
  const [tpl, setTpl] = useState<TplResult[] | null>(null)
  const [tplError, setTplError] = useState('')
  const { user } = useAppStore()
  // บัญชีกลางที่ตั้งไว้ + ผลทดสอบส่งจริงหาตัวเอง — คำตอบของ "ทำไมลูกค้าไม่ได้เมล" ทั้งที่ template ผ่านหมด
  const [sender, setSender] = useState<string | null>(null)
  const [sendTest, setSendTest] = useState<{ busy: boolean; note?: string; ok?: boolean }>({ busy: false })
  useEffect(() => {
    spGet<{ Title: string }>('HD_Options', "Category eq 'EmailConfig'", 'Id,Title,Category', undefined, 1)
      .then(r => setSender(r[0]?.Title?.trim() || L('support@itservices.co.th (ค่าเริ่มต้น — ยังไม่ตั้งใน Admin)', 'support@itservices.co.th (default — not set in Admin)')))
      .catch(() => setSender(L('อ่าน HD_Options ไม่ได้', 'Cannot read HD_Options')))
  }, [])
  function testSendAs() {
    if (!user?.email || !sender) return
    const from = sender.split(' ')[0]
    setSendTest({ busy: true })
    sendMail(user.email, '[Helpdesk] ทดสอบสิทธิ์ส่งเมลในนามบัญชีกลาง', `<p>ทดสอบจากหน้า Diagnostic โดย ${user.email}</p>`, { from })
      .then(r => setSendTest(r.sentAs === 'shared'
        ? { busy: false, ok: true, note: L(`ส่งในนาม ${from} ได้ — เช็กกล่องขาเข้าของคุณ`, `Sent as ${from} — check your inbox`) }
        : { busy: false, ok: false, note: sendAsFallbackText(from, user.email) }))
      .catch(e => setSendTest({ busy: false, ok: false, note: mailDetailText((e as Error).message, from) }))
  }

  // ตรวจ template อีเมลด้วยกฎเดียวกับตอนส่งจริง — ไม่ใช่กฎที่เขียนใหม่ให้หน้านี้
  // ถ้าเขียนใหม่ หน้านี้จะบอกว่าผ่านทั้งที่ส่งจริงแล้วไม่ออก
  useEffect(() => {
    let cancelled = false
    spGet<TplRow>('HD_EmailTemplates', undefined, 'Id,Title,EventKey,Subject,Body,IsEnabled')
      .then(rows => {
        if (cancelled) return
        const known = new Set(KNOWN_EVENTS)
        const checks: TplResult[] = KNOWN_EVENTS.map(key => {
          const hit = findTemplate(rows, key)
          if (!hit) return { key, ok: false, note: templateProblem(rows, key) }
          if (!hit.Subject?.trim()) return { key, ok: false, note: L('เปิดอยู่ แต่ช่อง Subject ว่าง', 'Enabled, but Subject is empty') }
          if (!hit.Body?.trim()) return { key, ok: false, note: L('เปิดอยู่ แต่ช่อง Body ว่าง', 'Enabled, but Body is empty') }
          // template อ้างตัวแปรที่โค้ดไม่ได้ส่ง — ตอนส่งจริงช่องนั้นจะว่าง ต้องจับตรงนี้ก่อนถึงลูกค้า
          const supplied = new Set(EVENT_VARS[key])
          const unknown = [...placeholdersOf(hit.Subject), ...placeholdersOf(hit.Body)].filter(v => !supplied.has(v))
          if (unknown.length) {
            return { key, ok: false, note: L(`เปิดอยู่ แต่ใช้ตัวแปรที่ระบบไม่ได้ส่ง: {{${unknown.join('}} {{')}}} — ช่องนี้จะว่างในเมลจริง`, `Enabled, but uses variables the system doesn't provide: {{${unknown.join('}} {{')}}} — they will be blank in real emails`) }
          }
          // ช่องว่างมองไม่เห็นด้วยตา ต้องบอกให้รู้ว่าค่าจริงไม่ตรงกับที่ตาเห็น
          const raw = String(hit.EventKey ?? '')
          const spaces = raw !== raw.trim() ? L(' · EventKey มีช่องว่างหน้า/หลัง (ระบบทนให้ แต่ควรลบ)', ' · EventKey has leading/trailing spaces (tolerated, but should be removed)') : ''
          return { key, ok: true, note: L(`พร้อมใช้ (แถว "${hit.Title}")${spaces}`, `Ready (row "${hit.Title}")${spaces}`) }
        })
        // แถวที่โค้ดไม่เคยส่ง — สร้างไว้ก็ไม่มีอะไรเกิดขึ้น ควรรู้ว่ามันไม่ทำงาน
        for (const r of rows) {
          const k = String(r.EventKey ?? '').trim()
          if (k && !known.has(k.toLowerCase())) {
            checks.push({ key: k, ok: false, note: L('ระบบไม่มีเหตุการณ์ชื่อนี้ — แถวนี้ไม่เคยถูกส่ง (ตรวจการสะกด หรือลบทิ้ง)', 'No such event in the system — this row is never sent (check spelling or delete it)') })
          }
        }
        setTpl(checks)
      })
      .catch(e => { if (!cancelled) setTplError((e as Error).message) })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      for (const name of ALL_LISTS) {
        if (cancelled) break
        const r = await testList(name)
        if (!cancelled) {
          setResults(prev => prev.map(x => x.list === name ? r : x))
        }
      }
      if (!cancelled) setDone(true)
    })()
    return () => { cancelled = true }
  }, [])

  const ok = results.filter(r => r.status === 'ok').length
  const fail = results.filter(r => r.status === 'error').length
  const pending = results.filter(r => r.status === 'pending').length

  return (
    <div>
      <Header title={L('SharePoint Diagnostic — ทดสอบการเข้าถึง Lists', 'SharePoint Diagnostic — List access test')} />
      <div className="p-4 md:p-6 space-y-4">

        <div className="flex gap-4 text-sm font-medium">
          <span className="text-green-600">{ok} OK</span>
          <span className="text-red-500">{fail} FAIL</span>
          {pending > 0 && <span className="text-gray-400">{L(`${pending} กำลังทดสอบ...`, `${pending} testing...`)}</span>}
          {done && <span className="text-gray-500 font-normal">{L('เสร็จสิ้น', 'Done')}</span>}
        </div>

        {/* บัญชีส่งเมล — template ผ่านหมดแต่ลูกค้าไม่ได้เมล มักติดตรงนี้ (สิทธิ์ Send As เป็นของ Exchange ไม่ใช่ของแอป) */}
        <Card>
          <p className="text-sm font-semibold mb-1">{L('บัญชีส่งเมล (HD_Options › EmailConfig)', 'Sender mailbox (HD_Options › EmailConfig)')}</p>
          <p className="text-xs text-gray-500 mb-2">
            {L('ส่งในนาม:', 'Send as:')} <span className="font-mono">{sender ?? '…'}</span> {L('— ทุกคนที่กดสร้าง/ตอบงานต้องมีสิทธิ์', '— everyone who creates/replies to tickets needs')} <b>Send As</b> {L('บนกล่องนี้ ไม่งั้นระบบจะส่งจากชื่อคนกดแทน (reply-to ยังกลับกล่องกลาง)', 'on this mailbox, otherwise mail is sent from their own name (reply-to still goes to the shared mailbox)')}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={testSendAs} disabled={sendTest.busy || !sender}
              className="text-xs px-3 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 hover:border-primary-400 disabled:opacity-50">
              {sendTest.busy ? L('กำลังส่ง…', 'Sending…') : L('ส่งเมลทดสอบหาตัวเอง', 'Send test email to myself')}
            </button>
            {sendTest.note && (
              <span className={`text-xs ${sendTest.ok ? 'text-green-600' : 'text-amber-600'}`}>{sendTest.note}</span>
            )}
          </div>
        </Card>

        {/* Template อีเมล — เช็คด้วยกฎเดียวกับตอนส่งจริง */}
        <Card>
          <p className="text-sm font-semibold mb-2">{L('Template อีเมล (HD_EmailTemplates)', 'Email Template (HD_EmailTemplates)')}</p>
          {tplError ? (
            <p className="text-xs text-red-500">{L('อ่านลิสต์ไม่ได้:', 'Cannot read list:')} {tplError}</p>
          ) : !tpl ? (
            <p className="text-xs text-gray-400">{L('กำลังตรวจ...', 'Checking...')}</p>
          ) : (
            <div className="divide-y divide-gray-100 dark:divide-gray-800">
              {tpl.map(t => (
                <div key={t.key} className="flex items-start gap-3 py-2 text-sm">
                  {t.ok
                    ? <CheckCircle size={16} className="text-green-500 flex-shrink-0 mt-0.5" />
                    : <XCircle size={16} className="text-red-500 flex-shrink-0 mt-0.5" />}
                  <span className="font-mono text-xs w-44 flex-shrink-0">{t.key}</span>
                  <span className={`text-xs ${t.ok ? 'text-gray-500' : 'text-red-500'}`}>{t.note}</span>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="divide-y divide-gray-100 dark:divide-gray-800">
          {results.map(r => (
            <div key={r.list} className="flex items-center gap-3 py-2.5 px-1 text-sm">
              {r.status === 'pending' && <Loader size={16} className="animate-spin text-gray-400 flex-shrink-0" />}
              {r.status === 'ok' && <CheckCircle size={16} className="text-green-500 flex-shrink-0" />}
              {r.status === 'error' && <XCircle size={16} className="text-red-500 flex-shrink-0" />}
              <span className="font-mono font-medium w-52 flex-shrink-0">{r.list}</span>
              {r.status === 'ok' && (
                <span className="text-green-600 text-xs">{L(`เข้าถึงได้ (ดึง ${r.count} item ทดสอบ)`, `Accessible (fetched ${r.count} test items)`)}</span>
              )}
              {r.status === 'ok' && r.attach && (
                <span className={`text-xs ${r.attach.ok ? 'text-gray-400' : 'text-red-500 font-medium'}`}>
                  · {r.attach.ok ? L('📎 แนบไฟล์ได้', '📎 Attachments OK') : `📎 ${r.attach.note}`}
                </span>
              )}
              {r.status === 'error' && (
                <span className="text-red-500 text-xs truncate">{r.error}</span>
              )}
              {r.status === 'pending' && (
                <span className="text-gray-400 text-xs">{L('กำลังทดสอบ...', 'Testing...')}</span>
              )}
            </div>
          ))}
        </Card>

        {done && fail > 0 && (
          <div className="text-sm text-gray-500 space-y-1">
            <p className="font-medium text-gray-700 dark:text-gray-300">{L('สาเหตุที่พบบ่อย:', 'Common causes:')}</p>
            <ul className="list-disc list-inside space-y-1 text-xs">
              <li>{L('List ยังไม่ถูกสร้างใน SharePoint (ชื่อผิด หรือยังไม่มี)', 'List not created in SharePoint (wrong name or missing)')}</li>
              <li>{L('Permission ไม่เพียงพอ (ต้อง Grant Admin Consent ใน Azure Portal)', 'Insufficient permission (Grant Admin Consent in Azure Portal)')}</li>
              <li>{L('URL ของ SharePoint Site ผิด (ตรวจสอบใน config/msal.ts)', 'Wrong SharePoint Site URL (check config/msal.ts)')}</li>
            </ul>
            <p className="text-xs mt-2 text-gray-400">
              {L('ดูรายละเอียด error เพิ่มเติมได้ที่ Browser Console (F12 → Console) ค้นหา', 'See more error details in the Browser Console (F12 → Console), search for')} <code
 className="bg-gray-100 dark:bg-gray-800 px-1 rounded">[SP]</code>
            </p>
          </div>
        )}
      </div>
    </div>
  )
}
