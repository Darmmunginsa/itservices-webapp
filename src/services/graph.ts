import { graphConfig } from '../config/msal'
import { buildGraphMessage, isSendAsDenied, type SendAs } from '../utils/mailSender'

let _getToken: (() => Promise<string>) | null = null

export function setGraphTokenGetter(fn: () => Promise<string>) {
  _getToken = fn
}

async function graphHeaders(): Promise<HeadersInit> {
  if (!_getToken) throw new Error('Token getter not initialized')
  const token = await _getToken()
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  }
}

/**
 * Free/busy ของหลายคนในครั้งเดียว (Graph `getSchedule`) — ใช้กับหน้า "สถานะทีม"
 * ต้องมี delegated scope **Calendars.Read.Shared** ; subject จะได้เฉพาะปฏิทินที่เรามีสิทธิ์เห็นรายละเอียด
 * non-fatal: คืน {} เมื่อเรียกไม่ได้ (ยังไม่ consent / ไม่มีสิทธิ์)
 */
export async function getSchedule(
  emails: string[],
  start: Date,
  end: Date,
): Promise<Record<string, Array<{ start: string; end: string; status: string; subject?: string }>>> {
  const list = [...new Set(emails.filter(Boolean))]
  if (!list.length) return {}
  if (!_getScheduleToken) return {}
  try {
    // token แยกใบ — ยังไม่ consent ก็แค่ไม่มี overlay ไม่กระทบเมล/ปฏิทินของตัวเอง
    const token = await _getScheduleToken()
    const res = await fetch('https://graph.microsoft.com/v1.0/me/calendar/getSchedule', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Prefer: 'outlook.timezone="Asia/Bangkok"',
      },
      body: JSON.stringify({
        schedules: list,
        startTime: { dateTime: start.toISOString(), timeZone: 'UTC' },
        endTime: { dateTime: end.toISOString(), timeZone: 'UTC' },
        availabilityViewInterval: 30,
      }),
    })
    if (!res.ok) { console.warn('[graph] getSchedule failed', res.status); return {} }
    const data = await res.json() as {
      value?: Array<{
        scheduleId: string
        scheduleItems?: Array<{ start: { dateTime: string }; end: { dateTime: string }; status: string; subject?: string }>
      }>
    }
    const out: Record<string, Array<{ start: string; end: string; status: string; subject?: string }>> = {}
    for (const row of data.value ?? []) {
      out[row.scheduleId.toLowerCase()] = (row.scheduleItems ?? [])
        .filter(i => i.status !== 'free')
        .map(i => ({ start: i.start.dateTime, end: i.end.dateTime, status: i.status, subject: i.subject }))
    }
    return out
  } catch (e) {
    console.warn('[graph] getSchedule error', e)
    return {}
  }
}

export interface OutlookEvent {
  id: string
  subject: string
  start: { dateTime: string; timeZone: string }
  end: { dateTime: string; timeZone: string }
  location?: { displayName: string }
  attendees?: Array<{ emailAddress: { address: string; name: string } }>
  isAllDay: boolean
  bodyPreview?: string
  onlineMeeting?: { joinUrl: string }
  onlineMeetingUrl?: string
}

const CALENDAR_SELECT = [
  'id', 'subject', 'start', 'end', 'location', 'isAllDay',
  'bodyPreview', 'onlineMeeting', 'onlineMeetingUrl',
].join(',')

export async function getCalendarRange(startDate: Date, endDate: Date): Promise<OutlookEvent[]> {
  const headers = await graphHeaders()
  const url = `${graphConfig.graphCalendarEndpoint}` +
    `?startDateTime=${startDate.toISOString()}` +
    `&endDateTime=${endDate.toISOString()}` +
    `&$orderby=start/dateTime` +
    `&$top=100` +
    `&$select=${CALENDAR_SELECT}`
  const res = await fetch(url, { headers })
  if (!res.ok) throw new Error(`Graph calendar failed: ${res.status}`)
  const data = await res.json()
  return data.value as OutlookEvent[]
}

/** นัดเตือน 🔔 ของตัวเอง (ช่วง 30 วันก่อน – 1 ปีข้างหน้า) — เวลาเป็นเวลาเครื่อง · ใช้จับคู่กับกระดิ่งบน Task/Certificate */
let _bellCache: Promise<{ id: string; subject: string; at: string }[]> | null = null
export function getBellEvents(refresh = false) {
  if (_bellCache && !refresh) return _bellCache
  _bellCache = (async () => {
    const headers = await graphHeaders()
    const from = new Date(Date.now() - 30 * 86400000), to = new Date(Date.now() + 365 * 86400000)
    const out: { id: string; subject: string; at: string }[] = []
    let url: string | null = `${graphConfig.graphCalendarEndpoint}?startDateTime=${from.toISOString()}&endDateTime=${to.toISOString()}&$top=500&$select=id,subject,start`
    for (let i = 0; url && i < 5; i++) {
      const res: Response = await fetch(url, { headers })
      if (!res.ok) throw new Error(`Graph calendar failed: ${res.status}`)
      const d = await res.json()
      for (const e of d.value as OutlookEvent[]) {
        if (!e.subject?.startsWith('🔔')) continue
        const raw = e.start.dateTime
        const t = new Date(/Z|[+-]\d\d:?\d\d$/.test(raw) || e.start.timeZone !== 'UTC' ? raw : raw + 'Z')
        const p2 = (n: number) => String(n).padStart(2, '0')
        out.push({ id: e.id, subject: e.subject, at: `${t.getFullYear()}-${p2(t.getMonth() + 1)}-${p2(t.getDate())}T${p2(t.getHours())}:${p2(t.getMinutes())}` })
      }
      url = d['@odata.nextLink'] ?? null
    }
    return out
  })().catch(() => { _bellCache = null; return [] })
  return _bellCache
}

export async function getWeeklyCalendar(): Promise<OutlookEvent[]> {
  const now = new Date()
  const start = new Date(now)
  start.setDate(now.getDate() - now.getDay() + 1)
  start.setHours(0, 0, 0, 0)
  const end = new Date(start)
  end.setDate(start.getDate() + 6)
  end.setHours(23, 59, 59, 999)
  return getCalendarRange(start, end)
}

export async function deleteCalendarEvent(eventId: string): Promise<void> {
  const headers = await graphHeaders()
  await fetch(`https://graph.microsoft.com/v1.0/me/events/${eventId}`, {
    method: 'DELETE',
    headers,
  })
}

export interface SentInfo { sentAs: SendAs; from?: string }

/**
 * ส่งเมลผ่าน Graph — ในนามบัญชีกลาง (opts.from) ถ้ามีสิทธิ์ Send As
 * ไม่มีสิทธิ์ → ส่งจากตัวเองพร้อม reply-to กลับบัญชีกลาง ดีกว่าลูกค้าไม่ได้เมลเลย (ดู utils/mailSender.ts)
 */
export async function sendMail(
  to: string | string[],
  subject: string,
  body: string,
  opts?: { from?: string; cc?: string[] },
): Promise<SentInfo> {
  const headers = await graphHeaders()
  const toArr = (Array.isArray(to) ? to : [to]).filter(Boolean)
  const post = (sendAs: SendAs) => fetch('https://graph.microsoft.com/v1.0/me/sendMail', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      message: buildGraphMessage({ to: toArr, cc: opts?.cc, subject, html: body, from: opts?.from, sendAs }),
      saveToSentItems: true,
    }),
  })
  const first: SendAs = opts?.from ? 'shared' : 'self'
  let res = await post(first)
  let sentAs = first
  if (!res.ok && first === 'shared') {
    const text = await res.text().catch(() => '')
    if (!isSendAsDenied(res.status, text)) throw new Error(`sendMail ${res.status}: ${text.slice(0, 200)}`)
    res = await post('self')
    sentAs = 'self'
  }
  // เดิมไม่เช็คผล → ส่งไม่ออกก็เงียบ ตอบลูกค้าแล้วคิดว่าถึงแล้ว
  if (!res.ok) throw new Error(`sendMail ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`)
  return { sentAs, from: opts?.from }
}

function graphRecurrence(startDate: string, r: { repeat: 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'yearly'; count?: number; until?: string }) {
  const d = new Date(`${startDate}T00:00:00`)
  const dow = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][d.getDay()]
  const pattern = r.repeat === 'daily' ? { type: 'daily', interval: 1 }
    : r.repeat === 'weekly' ? { type: 'weekly', interval: 1, daysOfWeek: [dow], firstDayOfWeek: 'monday' }
    : r.repeat === 'yearly' ? { type: 'absoluteYearly', interval: 1, dayOfMonth: d.getDate(), month: d.getMonth() + 1 }
    : { type: 'absoluteMonthly', interval: r.repeat === 'quarterly' ? 3 : 1, dayOfMonth: d.getDate() }
  const range = r.until
    ? { type: 'endDate', startDate, endDate: r.until, recurrenceTimeZone: 'Asia/Bangkok' }
    : { type: 'numbered', startDate, numberOfOccurrences: r.count ?? 1, recurrenceTimeZone: 'Asia/Bangkok' }
  return { pattern, range }
}

export async function createCalendarEvent(event: {
  subject: string
  start: string
  end: string
  location?: string
  attendees?: string[]
  body?: string
  /** HTML สำเร็จรูป (เช่นจาก meetingBody) — ใช้ตามนั้น ไม่แปลงบรรทัด */
  bodyHtml?: string
  isOnlineMeeting?: boolean
  isAllDay?: boolean
  /** แสดงสถานะในปฏิทิน — วันหยุดใช้ 'oof' (ไม่อยู่) */
  showAs?: 'free' | 'busy' | 'oof' | 'tentative'
  /** นาทีก่อนเริ่มที่ Outlook จะเด้งเตือน */
  reminderMinutes?: number
  /** นัดซ้ำใน Outlook (series เดียว) — ใช้ร่วมกับ Task ซ้ำตามรอบ */
  recurrence?: { repeat: 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'yearly'; count?: number; until?: string }
}): Promise<OutlookEvent> {
  const headers = await graphHeaders()
  const payload = {
    subject: event.subject,
    isAllDay: event.isAllDay ?? false,
    start: { dateTime: event.start, timeZone: 'Asia/Bangkok' },
    end: { dateTime: event.end, timeZone: 'Asia/Bangkok' },
    showAs: event.showAs ?? (event.isAllDay ? 'free' : undefined),
    location: event.location ? { displayName: event.location } : undefined,
    attendees: event.attendees?.filter(Boolean).map(email => ({
      emailAddress: { address: email },
      type: 'required',
    })),
    body: event.bodyHtml
      ? { contentType: 'HTML', content: event.bodyHtml }
      : event.body ? { contentType: 'HTML', content: event.body.replace(/\n/g, '<br>') } : undefined,
    isOnlineMeeting: event.isOnlineMeeting ?? false,
    onlineMeetingProvider: event.isOnlineMeeting ? 'teamsForBusiness' : undefined,
    ...(event.reminderMinutes != null ? { isReminderOn: true, reminderMinutesBeforeStart: event.reminderMinutes } : {}),
    ...(event.recurrence ? { recurrence: graphRecurrence(event.start.slice(0, 10), event.recurrence) } : {}),
  }
  const res = await fetch(graphConfig.graphEventsEndpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  })
  if (!res.ok) throw new Error(`Graph create event failed: ${res.status}`)
  return res.json()
}

// ── รายชื่อคนทั้ง domain ────────────────────────────────────────────────────
// ใช้ token คนละใบกับ calendar/mail โดยตั้งใจ: สิทธิ์ User.ReadBasic.All อาจยัง
// ไม่ได้ consent ในบาง tenant ถ้าเอาไปรวมกับ scope เดิม การขอ token จะพังทั้งชุด
// แล้วปฏิทินกับเมลจะใช้ไม่ได้ไปด้วย ทั้งที่ไม่เกี่ยวกัน

export const DIRECTORY_SCOPES = ['User.ReadBasic.All']

/** อ่าน free/busy ของเพื่อนร่วมทีม (หน้า "สถานะทีม") — ขอแยกใบด้วยเหตุผลเดียวกับ DIRECTORY_SCOPES */
export const SCHEDULE_SCOPES = ['Calendars.Read.Shared']

let _getScheduleToken: (() => Promise<string>) | null = null
export function setScheduleTokenGetter(fn: () => Promise<string>) {
  _getScheduleToken = fn
}

let _getDirToken: ((interactive: boolean) => Promise<string>) | null = null
export function setDirectoryTokenGetter(fn: (interactive: boolean) => Promise<string>) {
  _getDirToken = fn
}

/** ยังขอสิทธิ์อ่านรายชื่อไม่ได้ = ต้องให้ผู้ใช้กดยินยอมก่อน ไม่ใช่ความผิดพลาด */
export class DirectoryConsentError extends Error {}

const DIR_SELECT = 'displayName,mail,userPrincipalName,jobTitle,department,userType'
const DIR_PAGE_CAP = 10   // 10 × 999 ≈ 10,000 คน — กันวนไม่รู้จบใน tenant ใหญ่

/**
 * ดึงรายชื่อคนในองค์กรจาก Microsoft 365
 * interactive = true จะเด้งหน้าต่างขอความยินยอมถ้ายังไม่เคยให้
 */
export async function getDirectoryPeople(interactive = false): Promise<Record<string, string>[]> {
  if (!_getDirToken) throw new DirectoryConsentError('Directory token getter not initialized')
  let token: string
  try {
    token = await _getDirToken(interactive)
  } catch {
    throw new DirectoryConsentError('ยังไม่ได้รับสิทธิ์อ่านรายชื่อในองค์กร')
  }

  const people: Record<string, string>[] = []
  let url = `https://graph.microsoft.com/v1.0/users?$select=${DIR_SELECT}&$top=999`
  for (let page = 0; page < DIR_PAGE_CAP && url; page++) {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } })
    if (res.status === 401 || res.status === 403) throw new DirectoryConsentError('ไม่มีสิทธิ์อ่านรายชื่อในองค์กร')
    if (!res.ok) throw new Error(`Graph users failed: ${res.status}`)
    const json = await res.json()
    people.push(...(json.value ?? []))
    url = json['@odata.nextLink'] ?? ''
  }
  return people
}

/** เลื่อนเวลานัด / เปลี่ยนเวลาเตือน — คืน false ถ้านัดถูกลบไปแล้วใน Outlook (404) */
export async function rescheduleCalendarEvent(eventId: string, start: string, end: string, reminderMinutes: number): Promise<boolean> {
  const headers = await graphHeaders()
  const res = await fetch(`https://graph.microsoft.com/v1.0/me/events/${eventId}`, {
    method: 'PATCH', headers,
    body: JSON.stringify({
      start: { dateTime: start, timeZone: 'Asia/Bangkok' },
      end: { dateTime: end, timeZone: 'Asia/Bangkok' },
      isReminderOn: true, reminderMinutesBeforeStart: reminderMinutes,
    }),
  })
  if (res.status === 404) return false
  if (!res.ok) throw new Error(`Graph update event failed: ${res.status}`)
  return true
}
