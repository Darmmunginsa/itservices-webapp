import { sniffFile } from '../utils/fileSniff'
import { resolveMime } from '../utils/filePreview'
import { SHAREPOINT_API, SHAREPOINT_URL } from '../config/msal'
import { logActivity } from './activityLog'
import { uploadErrorText } from '../utils/uploadError'
import { canConvertToPdf, convertToPdf, isPdfSibling, pdfSiblingName } from './pdfConvert'

const SP_HOST = SHAREPOINT_URL.replace(/\/sites\/.*/, '')

let _getToken: (() => Promise<string>) | null = null

export function setTokenGetter(fn: () => Promise<string>) {
  _getToken = fn
}

// ── token ตายแล้วต้องบอก ไม่ใช่คืนรายการว่าง ────────────────────────────
// ทุกหน้าเรียก spGet(...).catch(() => {}) เพราะลิสต์ที่ยังไม่ได้สร้างต้องไม่ทำแอปพัง
// ผลข้างเคียงคือ 401 (token หมดอายุ) ก็เงียบไปด้วย หน้าจอจึงว่างเปล่าแบบไม่บอกสาเหตุ
// ซึ่งคือสิ่งที่ผู้ใช้เห็นเป็น "โหลดไม่ขึ้น"
let _onAuthExpired: (() => void) | null = null
let _notified = false

export function setAuthExpiredHandler(fn: () => void) {
  _onAuthExpired = fn
}

/** เรียกครั้งเดียวต่อการหมดอายุ — หน้าหนึ่งยิงหลายลิสต์พร้อมกัน จะเด้งซ้ำหลายรอบ */
function noteAuthExpired() {
  if (_notified) return
  _notified = true
  _onAuthExpired?.()
}

/** fetch ที่คอยดู 401/403 ให้ — ที่เหลือจัดการ !res.ok เหมือนเดิมทุกจุด */
async function spFetch(url: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(url, init)
  // เฉพาะ 401 = token หมดอายุ → ให้ login ใหม่
  // 403 = login ถูกแล้วแต่ "ไม่มีสิทธิ์" ลิสต์/ไซต์นั้น — login ซ้ำกี่รอบก็ได้ 403 เหมือนเดิม
  // (เคยนับ 403 ด้วย → คนที่ไม่มีสิทธิ์ไซต์ SalePro เปิดหน้า Asset แล้วถูกให้ login วนไม่จบ)
  if (res.status === 401) noteAuthExpired()
  else if (res.status === 403) console.warn('[SP] 403 ไม่มีสิทธิ์:', url.split('?')[0])
  return res
}

async function getHeaders(): Promise<HeadersInit> {
  if (!_getToken) throw new Error('Token getter not initialized')
  const token = await _getToken()
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/json;odata=nometadata',
    'Content-Type': 'application/json',
  }
}

// Fetch list items from ANY site under the same SharePoint host (same token works).
// siteRelativeUrl e.g. '/sites/SalesQuotation'
export async function spGetFromSite<T>(siteRelativeUrl: string, listName: string, select?: string, top = 999): Promise<T[]> {
  const headers = await getHeaders()
  let url = `${SP_HOST}${siteRelativeUrl}/_api/web/lists/getbytitle('${listName}')/items?$top=${top}`
  if (select) url += `&$select=${encodeURIComponent(select)}`
  const res = await spFetch(url, { headers })
  if (!res.ok) throw new Error(`SP cross-site GET failed: ${res.status} ${listName}`)
  const data = await res.json()
  const items = (data.value || []) as Array<Record<string, unknown>>
  return items.map(item => ({ ...item, id: (item['ID'] ?? item['Id']) as number })) as T[]
}

export async function spGet<T>(listName: string, filter?: string, select?: string, orderby?: string, top = 500, expand?: string): Promise<T[]> {
  const headers = await getHeaders()
  let url = `${SHAREPOINT_API}('${listName}')/items?$top=${top}`
  if (filter) url += `&$filter=${encodeURIComponent(filter)}`
  if (select) url += `&$select=${encodeURIComponent(select)}`
  if (orderby) url += `&$orderby=${encodeURIComponent(orderby)}`
  if (expand) url += `&$expand=${encodeURIComponent(expand)}`

  const res = await spFetch(url, { headers })
  if (!res.ok) {
    let body = ''
    try { body = await res.text() } catch { /* ignore */ }
    console.error(`[SP] GET ${listName} → HTTP ${res.status}`, body)
    throw new Error(`SharePoint GET failed: ${res.status} ${listName}`)
  }
  const data = await res.json()
  // SharePoint REST API returns item ID as uppercase "ID".
  // Normalise to lowercase "id" so all TypeScript interfaces work correctly.
  const items = data.value as Array<Record<string, unknown>>
  return items.map(item => {
    const out: Record<string, unknown> = { ...item, id: (item['ID'] ?? item['Id']) as number }
    // ซ่อนไฟล์ PDF คู่ที่ระบบสร้างเอง — คนใช้เห็นไฟล์เดียวต่อหนึ่งเอกสาร
    const af = item['AttachmentFiles']
    if (Array.isArray(af)) out['AttachmentFiles'] = (af as { FileName?: string }[]).filter(f => !isPdfSibling(f?.FileName ?? ''))
    return out
  }) as T[]
}

export async function spGetById<T>(listName: string, id: number): Promise<T> {
  const headers = await getHeaders()
  const url = `${SHAREPOINT_API}('${listName}')/items(${id})`
  const res = await spFetch(url, { headers })
  if (!res.ok) {
    let body = ''; try { body = await res.text() } catch { /* ignore */ }
    console.error(`[SP] GET ${listName}(${id}) → HTTP ${res.status}`, body)
    throw new Error(`SharePoint GET failed: ${res.status}`)
  }
  const item = await res.json() as Record<string, unknown>
  return { ...item, id: (item['ID'] ?? item['Id']) as number } as T
}

export async function spCreate(listName: string, data: Record<string, unknown>): Promise<{ id: number }> {
  const headers = await getHeaders()
  const url = `${SHAREPOINT_API}('${listName}')/items`
  const res = await spFetch(url, { method: 'POST', headers, body: JSON.stringify(data) })
  if (!res.ok) {
    let body = ''; try { body = await res.text() } catch { /* ignore */ }
    console.error(`[SP] POST ${listName} → HTTP ${res.status}`, body)
    throw new Error(`SharePoint POST failed: ${res.status} ${listName} ${body.slice(0, 300)}`)
  }
  const item = await res.json() as Record<string, unknown>
  const created = { ...item, id: (item['ID'] ?? item['Id']) as number } as { id: number }
  logActivity({ action: 'create', listName, itemId: created.id, data })
  return created
}

export async function spUpdate(listName: string, id: number, data: Record<string, unknown>): Promise<void> {
  const headers = await getHeaders()
  const url = `${SHAREPOINT_API}('${listName}')/items(${id})`
  const res = await spFetch(url, {
    method: 'PATCH',
    headers: { ...headers, 'IF-MATCH': '*', 'X-HTTP-Method': 'MERGE' },
    body: JSON.stringify(data),
  })
  if (!res.ok) {
    let body = ''; try { body = await res.text() } catch { /* ignore */ }
    console.error(`[SP] PATCH ${listName}(${id}) → HTTP ${res.status}`, body)
    throw new Error(`SharePoint PATCH failed: ${res.status} ${listName} ${body.slice(0, 300)}`)
  }
  logActivity({ action: 'update', listName, itemId: id, data })
}

export async function spDelete(listName: string, id: number): Promise<void> {
  const headers = await getHeaders()
  const url = `${SHAREPOINT_API}('${listName}')/items(${id})`
  // ดึงชื่อรายการก่อนลบ — หลังลบแล้วจะเหลือแค่เลข ID ทำให้ log อ่านไม่รู้เรื่อง
  let snapshot: Record<string, unknown> | undefined
  try { snapshot = await spGetById<Record<string, unknown>>(listName, id) } catch { /* best-effort */ }

  const res = await spFetch(url, { method: 'DELETE', headers: { ...headers, 'IF-MATCH': '*' } })
  if (!res.ok) {
    console.error(`[SP] DELETE ${listName}(${id}) → HTTP ${res.status}`)
    throw new Error(`SharePoint DELETE failed: ${res.status} ${listName}`)
  }
  logActivity({
    action: 'delete', listName, itemId: id,
    itemTitle: typeof snapshot?.['Title'] === 'string' ? snapshot['Title'] as string : '',
    data: snapshot, note: 'ลบรายการ (ข้อมูลก่อนลบ)',
  })
}

export async function spGetAttachments(
  listName: string,
  itemId: number,
): Promise<Array<{ FileName: string; ServerRelativeUrl: string }>> {
  const headers = await getHeaders()
  const url = `${SHAREPOINT_API}('${listName}')/items(${itemId})/AttachmentFiles`
  const res = await spFetch(url, { headers })
  if (!res.ok) {
    let body = ''; try { body = await res.text() } catch { /* ignore */ }
    console.error(`[SP] GET attachments ${listName}(${itemId}) → HTTP ${res.status}`, body)
    throw new Error(`SharePoint GET attachments failed: ${res.status}`)
  }
  const data = await res.json()
  return ((data.value ?? []) as Array<{ FileName: string; ServerRelativeUrl: string }>).filter(f => !isPdfSibling(f.FileName))
}

// เดานามสกุลไฟล์จาก MIME type (กรณีไฟล์ต้นทางไม่มีนามสกุล เช่นรูปวางจาก clipboard)
const MIME_EXT: Record<string, string> = {
  'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp',
  'image/bmp': '.bmp', 'image/svg+xml': '.svg', 'application/pdf': '.pdf', 'text/plain': '.txt',
  'application/zip': '.zip', 'message/rfc822': '.eml',
  'application/msword': '.doc', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/vnd.ms-excel': '.xls', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
}

// ทำชื่อไฟล์แนบให้ปลอดภัยกับ SharePoint: ตัดอักขระต้องห้าม + กันชื่อซ้ำ + เติมนามสกุลถ้าไม่มี
export function safeAttachmentName(name: string, mime?: string): string {
  const dot = name.lastIndexOf('.')
  let ext = dot > 0 ? name.slice(dot).replace(/[^.\w]/g, '') : ''
  if (!ext && mime && MIME_EXT[mime]) ext = MIME_EXT[mime]   // เดานามสกุลจาก MIME
  let base = (dot > 0 ? name.slice(0, dot) : name)
  // อักขระต้องห้ามของ SharePoint + single quote (พัง OData) + เว้นวรรค → _
  base = base.replace(/[~"#%&*:<>?/\\{|}'\s]+/g, '_').replace(/_+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60)
  if (!base) base = 'file'
  const uniq = Math.random().toString(36).slice(2, 7)
  return `${base}_${uniq}${ext}`
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

// รอให้ item ที่เพิ่งสร้าง GET ได้จริง (SharePoint read-after-write lag) ก่อนแนบไฟล์
export async function spWaitForItem(listName: string, id: number, tries = 5): Promise<void> {
  if (!_getToken) return
  const url = `${SHAREPOINT_API}('${listName}')/items(${id})?$select=Id`
  for (let i = 0; i < tries; i++) {
    try {
      const token = await _getToken()
      const res = await spFetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json;odata=nometadata' } })
      if (res.ok) return
    } catch { /* network/CORS hiccup — ลองใหม่ */ }
    await sleep(500 + i * 400)   // 0.5, 0.9, 1.3, 1.7, 2.1s
  }
}

/**
 * แนบไฟล์เข้า item — คืน "ชื่อไฟล์จริงที่ถูกบันทึก"
 * (สำคัญ: ชื่อถูก sanitize + เติมสุ่มกันซ้ำ จึงไม่เท่ากับ file.name เดิม
 *  ผู้เรียกที่ต้องอ้างอิงไฟล์ทีหลังต้องใช้ค่าที่คืนกลับนี้เท่านั้น)
 */
export async function spUploadAttachment(listName: string, itemId: number, file: File, fileName?: string): Promise<string> {
  if (!_getToken) throw new Error('Token getter not initialized')
  // fileName: ชื่อที่ตั้งไว้ก่อนแล้ว (เช่นอ้างถึงในข้อความแชท) — ต้องผ่าน safeAttachmentName มาแล้ว
  const safeName = fileName ?? safeAttachmentName(file.name, file.type)
  const url = `${SHAREPOINT_API}('${listName}')/items(${itemId})/AttachmentFiles/add(FileName='${spName(safeName)}')`
  const buffer = await file.arrayBuffer()
  // retry: item ที่เพิ่งสร้างอาจยัง sync ไม่เสร็จ (404/CORS ชั่วคราว) / throttle 429/5xx → ลองซ้ำ
  let lastStatus = 0, lastBody = ''
  for (let attempt = 1; attempt <= 5; attempt++) {
    const token = await _getToken()
    try {
      const res = await spFetch(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json;odata=nometadata' },
        body: buffer,
      })
      if (res.ok) {
        logActivity({ action: 'attach', listName, itemId, itemTitle: safeName, note: `แนบไฟล์ (${Math.round(file.size / 1024)} KB)` })
        // ไฟล์ Office → สร้าง PDF คู่ไว้เบื้องหลัง (ไม่หน่วงการอัปโหลด · พลาดก็แปลงซ้ำตอนเปิดดู)
        if (canConvertToPdf(safeName)) spEnsurePdf(listName, itemId, safeName, file).catch(e => console.warn('[PDF]', e))
        return safeName
      }
      lastStatus = res.status
      try { lastBody = await res.text() } catch { /* ignore */ }
      // error ถาวร (403 สิทธิ์, 400 ข้อมูลผิด) ไม่ต้อง retry
      if (![404, 408, 429, 500, 502, 503].includes(res.status) || attempt === 5) break
    } catch (e) {
      // fetch reject = network/CORS (มักเพราะ SP ตอบ error ชั่วคราวโดยไม่มี CORS header) → retry
      lastStatus = -1; lastBody = e instanceof Error ? e.message : String(e)
      if (attempt === 5) break
    }
    await sleep(attempt * 700)   // 0.7, 1.4, 2.1, 2.8s
  }
  console.error(`[SP] UPLOAD attachment ${listName}(${itemId}) → ${lastStatus}`, lastBody)
  // ข้อความต้องบอกว่าไปแก้ที่ไหน — "ไม่มีสิทธิ์" กับ "ลิสต์ปิดแนบไฟล์" เป็นคนละที่
  throw new Error(uploadErrorText(lastStatus, lastBody, listName))
}

export interface ListInfo {
  Title: string
  EnableAttachments?: boolean
  EffectiveBasePermissions?: { High: string | number; Low: string | number }
}

/** ข้อมูลลิสต์ + สิทธิ์ของคนที่ล็อกอิน — ใช้ตรวจว่าทำไมแนบไฟล์ไม่ได้ */
export async function spListInfo(listName: string): Promise<ListInfo> {
  const headers = await getHeaders()
  const url = `${SHAREPOINT_API}('${listName}')?$select=Title,EnableAttachments,EffectiveBasePermissions`
  const res = await spFetch(url, { headers })
  if (!res.ok) throw new Error(`SharePoint GET list failed: ${res.status} ${listName}`)
  return res.json() as Promise<ListInfo>
}

export async function spDeleteAttachment(listName: string, itemId: number, fileName: string): Promise<void> {
  const headers = await getHeaders()
  const url = `${SHAREPOINT_API}('${listName}')/items(${itemId})/AttachmentFiles('${spName(fileName)}')`
  const res = await spFetch(url, { method: 'POST', headers: { ...headers, 'IF-MATCH': '*', 'X-HTTP-Method': 'DELETE' } })
  if (!res.ok) {
    let body = ''; try { body = await res.text() } catch { /* ignore */ }
    console.error(`[SP] DELETE attachment ${listName}(${itemId})/${fileName} → HTTP ${res.status}`, body)
    throw new Error(`SharePoint attachment delete failed: ${res.status}`)
  }
  // ลบ PDF คู่ไปด้วย (ไม่มีก็ไม่เป็นไร)
  if (canConvertToPdf(fileName)) {
    const sib = `${SHAREPOINT_API}('${listName}')/items(${itemId})/AttachmentFiles('${spName(pdfSiblingName(fileName))}')`
    fetch(sib, { method: 'POST', headers: { ...headers, 'IF-MATCH': '*', 'X-HTTP-Method': 'DELETE' } }).catch(() => {})
  }
  logActivity({ action: 'detach', listName, itemId, itemTitle: fileName, note: 'ลบไฟล์แนบ' })
}

// ── PDF คู่ของไฟล์ Office ──
const _pdfJobs = new Map<string, Promise<Blob>>()

/**
 * คืน PDF ของไฟล์แนบ Office — มี PDF คู่อยู่แล้วก็ใช้เลย ไม่มีก็แปลงแล้วเก็บไว้ให้ครั้งหน้า
 * (ไฟล์เก่าก่อนมีฟีเจอร์นี้ / ไฟล์ที่เข้ามาทาง Add-in / Power Automate จึงได้ PDF ตอนเปิดดูครั้งแรก)
 * @param original ต้นฉบับถ้ามีอยู่ในมือแล้ว — ไม่ต้องดึงซ้ำ
 */
/** ชื่อไฟล์ในวงเล็บ OData ('...') — ต้องเปลี่ยน ' เป็น '' ก่อน ไม่งั้นชื่อที่มี ' (เช่น John's.png) ได้ 400 Bad Request */
function spName(name: string): string { return encodeURIComponent(name.replace(/'/g, "''")) }

export function spEnsurePdf(listName: string, itemId: number, fileName: string, original?: Blob): Promise<Blob> {
  const key = `${listName}|${itemId}|${fileName}`
  const running = _pdfJobs.get(key)
  if (running) return running
  const job = (async () => {
    if (!_getToken) throw new Error('Token getter not initialized')
    const token = await _getToken()
    const base = `${SHAREPOINT_API}('${listName}')/items(${itemId})/AttachmentFiles`
    const sibName = pdfSiblingName(fileName)
    const have = await fetch(`${base}('${spName(sibName)}')/$value`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => null)
    if (have?.ok) return new Blob([await have.blob()], { type: 'application/pdf' })
    let src = original
    if (!src) {
      const res = await spFetch(`${base}('${spName(fileName)}')/$value`, { headers: { Authorization: `Bearer ${token}` } })
      if (!res.ok) throw new Error(`SharePoint attachment fetch failed: ${res.status}`)
      src = await res.blob()
    }
    const pdf = await convertToPdf(token, src, fileName)
    // เก็บ PDF คู่ไว้ — คนที่มีแค่สิทธิ์อ่านจะเก็บไม่ได้ ก็ยังได้ดู (แปลงใหม่ทุกครั้งที่เปิด)
    fetch(`${base}/add(FileName='${spName(sibName)}')`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, Accept: 'application/json;odata=nometadata' }, body: pdf,
    }).catch(() => {})
    return pdf
  })()
  _pdfJobs.set(key, job)
  job.finally(() => _pdfJobs.delete(key)).catch(() => {})
  return job
}

export function spAttachmentUrl(serverRelativeUrl: string): string {
  return `${SP_HOST}${serverRelativeUrl}`
}

// ดึงไฟล์แนบด้วย bearer token แล้วคืนเป็น blob URL
// ใช้ /_api .../$value (เปิด CORS) แทน URL ไฟล์ตรงๆ (โดน CORS บล็อก) → ไม่ต้อง login cookie ซ้ำ
export async function spAttachmentBlobUrl(listName: string, itemId: number, fileName: string): Promise<string> {
  if (!_getToken) throw new Error('Token getter not initialized')
  const token = await _getToken()
  const url = `${SHAREPOINT_API}('${listName}')/items(${itemId})/AttachmentFiles('${spName(fileName)}')/$value`
  const res = await spFetch(url, { headers: { Authorization: `Bearer ${token}` } })
  if (!res.ok) throw new Error(`SharePoint attachment fetch failed: ${res.status}`)
  const blob = await res.blob()
  return URL.createObjectURL(blob)
}

export interface AttachmentBlob { url: string; type: string; size: number; isImage: boolean; blob: Blob }

/**
 * เหมือน spAttachmentBlobUrl แต่คืนชนิดไฟล์จริงมาด้วย
 * ชื่อไฟล์เชื่อไม่ได้เสมอ — รูปที่มากับเมลบางทีชื่อ .jfif .heic หรือไม่มีนามสกุลเลย
 * ถ้าดูแต่นามสกุล รูปจะกลายเป็นลิงก์ชื่อไฟล์เฉย ๆ ทั้งที่แสดงเป็นรูปได้
 */
export async function spAttachmentBlob(listName: string, itemId: number, fileName: string): Promise<AttachmentBlob> {
  if (!_getToken) throw new Error('Token getter not initialized')
  const token = await _getToken()
  const url = `${SHAREPOINT_API}('${listName}')/items(${itemId})/AttachmentFiles('${spName(fileName)}')/$value`
  const res = await spFetch(url, { headers: { Authorization: `Bearer ${token}` } })
  if (!res.ok) throw new Error(`SharePoint attachment fetch failed: ${res.status}`)
  const blob = await res.blob()
  // SharePoint คืน Content-Type เป็น application/octet-stream ให้ไฟล์แนบเกือบทุกไฟล์
  // เชื่อ header ไม่ได้ และเชื่อชื่อไฟล์ก็ไม่ได้ — อ่านไบต์แรกดูเองจึงจบ
  const head = new Uint8Array(await blob.slice(0, 32).arrayBuffer())
  const sniffed = sniffFile(head)
  const type = resolveMime(sniffed, fileName, blob.type)
  // สร้าง blob ใหม่ให้ติดชนิดที่ถูก — blob ที่เป็น application/octet-stream
  // จะถูกเบราว์เซอร์สั่งดาวน์โหลดแทนที่จะเปิดดู แม้จะเป็น PDF หรือวิดีโอก็ตาม
  const typed = type && type !== blob.type ? new Blob([blob], { type }) : blob
  return {
    url: URL.createObjectURL(typed),
    type,
    size: blob.size,
    isImage: !!sniffed && sniffed.startsWith('image/'),
    blob: typed,
  }
}
