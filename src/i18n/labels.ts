/**
 * ตัวแปลค่าที่มาจาก SharePoint ตอน "แสดงผล" เท่านั้น — ค่าที่เก็บใน SharePoint ไม่เปลี่ยน
 * ใช้: label('In Progress') → 'กำลังดำเนินการ' (TH) / 'In Progress' (EN)
 *      label('ลาพักร้อน')  → 'ลาพักร้อน' (TH) / 'Annual leave' (EN)
 */
import { useAppStore } from '../store/useAppStore'

type Pair = { th: string; en: string }
const MAP: Record<string, Pair> = {
  // สถานะงาน
  'Open': { th: 'เปิด', en: 'Open' },
  'In Progress': { th: 'กำลังดำเนินการ', en: 'In Progress' },
  'Pending': { th: 'รอดำเนินการ', en: 'Pending' },
  'Resolved': { th: 'แก้ไขแล้ว', en: 'Resolved' },
  'Closed': { th: 'ปิดแล้ว', en: 'Closed' },
  'Not Started': { th: 'ยังไม่เริ่ม', en: 'Not Started' },
  'Done': { th: 'เสร็จแล้ว', en: 'Done' },
  'Blocked': { th: 'ติดขัด', en: 'Blocked' },
  // โครงการ
  'Planning': { th: 'วางแผน', en: 'Planning' },
  'Active': { th: 'ใช้งาน', en: 'Active' },
  'On Hold': { th: 'พักไว้', en: 'On Hold' },
  'Completed': { th: 'เสร็จสิ้น', en: 'Completed' },
  'Cancelled': { th: 'ยกเลิก', en: 'Cancelled' },
  // Asset / Application
  'Inactive': { th: 'ไม่ใช้งาน', en: 'Inactive' },
  'Maintenance': { th: 'ซ่อมบำรุง', en: 'Maintenance' },
  'Retired': { th: 'ปลดระวาง', en: 'Retired' },
  // อนุมัติ
  'Approved': { th: 'อนุมัติแล้ว', en: 'Approved' },
  'Rejected': { th: 'ไม่อนุมัติ', en: 'Rejected' },
  // ความสำคัญ / ความรุนแรง
  'Critical': { th: 'วิกฤต', en: 'Critical' },
  'High': { th: 'สูง', en: 'High' },
  'Medium': { th: 'กลาง', en: 'Medium' },
  'Low': { th: 'ต่ำ', en: 'Low' },
  // Phishing
  'New': { th: 'ใหม่', en: 'New' },
  'Investigating': { th: 'กำลังตรวจสอบ', en: 'Investigating' },
  'Confirmed': { th: 'ยืนยันแล้ว', en: 'Confirmed' },
  'False positive': { th: 'ไม่ใช่ภัย', en: 'False positive' },
  // ประเภทการลา (เก็บเป็นไทย)
  'ลาพักร้อน': { th: 'ลาพักร้อน', en: 'Annual leave' },
  'ลาป่วย': { th: 'ลาป่วย', en: 'Sick leave' },
  'ลากิจ': { th: 'ลากิจ', en: 'Personal leave' },
  'ลาคลอด': { th: 'ลาคลอด', en: 'Maternity leave' },
  'ลาบวช': { th: 'ลาบวช', en: 'Ordination leave' },
  'ลาไม่รับค่าจ้าง': { th: 'ลาไม่รับค่าจ้าง', en: 'Unpaid leave' },
  'ลาอื่นๆ': { th: 'ลาอื่นๆ', en: 'Other leave' },
  'ลาอื่น ๆ': { th: 'ลาอื่น ๆ', en: 'Other leave' },
  'บริษัท': { th: 'บริษัท', en: 'Company' },
  'ราชการ': { th: 'ราชการ', en: 'Public' },
}

/** แปลค่าจาก SharePoint ตามภาษาปัจจุบัน — ไม่รู้จักก็คืนค่าเดิม */
export function label(v: string | null | undefined): string {
  if (v == null || v === '') return ''
  const p = MAP[v] ?? MAP[v.trim()]
  if (!p) return v
  return useAppStore.getState().lang === 'en' ? p.en : p.th
}

/**
 * ข้อความ 2 ภาษาแบบ inline — ใช้กับข้อความบนหน้าจอที่ไม่ได้อยู่ใน translations.ts
 * L('บันทึก', 'Save') → ตามภาษาที่เลือก (ทั้งแอปวาดใหม่เมื่อสลับภาษา จึงไม่ต้องเป็น hook)
 */
export function L(th: string, en: string): string {
  return useAppStore.getState().lang === 'en' ? en : th
}
