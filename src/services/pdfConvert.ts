// แปลงไฟล์ Office เป็น PDF ด้วยตัวแปลงของ SharePoint เอง (ไม่มีเซิร์ฟเวอร์ของเรา ไม่มีไลบรารีฝั่งเบราว์เซอร์)
//
// ไฟล์แนบของลิสต์แปลงตรง ๆ ไม่ได้ — ตัวแปลง (?format=pdf) ทำงานกับไฟล์ในคลังเอกสารเท่านั้น
// จึงวางไฟล์ชั่วคราวในคลังเอกสารของไซต์ (โฟลเดอร์ _pdfconv) → ขอ PDF → ลบไฟล์ชั่วคราวทิ้ง
//
// PDF เก็บเป็นไฟล์แนบ "คู่" ข้างต้นฉบับ ชื่อ = ชื่อต้นฉบับ + ".pdf" (เช่น report_ab12c.docx.pdf)
// ต้นฉบับไม่ถูกแตะ — ดาวน์โหลดได้ทั้งสองแบบ
import { SHAREPOINT_URL } from '../config/msal'
import { OFFICE_EXT, extOf } from '../utils/filePreview'

export const canConvertToPdf = (fileName: string): boolean => OFFICE_EXT.includes(extOf(fileName))

/** ชื่อไฟล์ PDF คู่ของต้นฉบับ */
export const pdfSiblingName = (fileName: string): string => `${fileName}.pdf`

const SIBLING_RE = new RegExp(`\\.(${OFFICE_EXT.join('|')})\\.pdf$`, 'i')
/** เป็นไฟล์ PDF คู่ที่ระบบสร้างเอง (ซ่อนจากรายการไฟล์แนบ) */
export const isPdfSibling = (fileName: string): boolean => SIBLING_RE.test(fileName)

const V2 = `${SHAREPOINT_URL}/_api/v2.0/drive`

export async function convertToPdf(token: string, file: Blob, fileName: string): Promise<Blob> {
  const auth = { Authorization: `Bearer ${token}` }
  const tmp = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${extOf(fileName)}`
  const up = await fetch(`${V2}/root:/_pdfconv/${tmp}:/content`, { method: 'PUT', headers: auth, body: file })
  if (!up.ok) {
    throw new Error(up.status === 403 || up.status === 401
      ? 'แปลงเป็น PDF ไม่ได้ — บัญชีนี้ไม่มีสิทธิ์เขียนคลังเอกสาร (Documents) ของไซต์ Helpdesk'
      : `แปลงเป็น PDF ไม่ได้ — วางไฟล์ชั่วคราวไม่สำเร็จ (${up.status})`)
  }
  const item = await up.json() as { id: string }
  try {
    const res = await fetch(`${V2}/items/${item.id}/content?format=pdf`, { headers: auth })
    if (!res.ok) throw new Error(`แปลงเป็น PDF ไม่ได้ — SharePoint แปลงไฟล์นี้ไม่สำเร็จ (${res.status})`)
    return new Blob([await res.blob()], { type: 'application/pdf' })
  } finally {
    // ลบไฟล์ชั่วคราว — พลาดก็ไม่เป็นไร (ค้างในโฟลเดอร์ _pdfconv ลบมือได้)
    fetch(`${V2}/items/${item.id}`, { method: 'DELETE', headers: auth }).catch(() => {})
  }
}
