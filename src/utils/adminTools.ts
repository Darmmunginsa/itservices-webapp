// เครื่องมือในหน้า Admin — ให้สิทธิ์รายเครื่องมือ ไม่ใช่ได้หมดทั้งหน้า
//
// เข้าหน้า Admin ได้ ≠ ใช้ได้ทุกเครื่องมือ · role Admin ใช้ได้หมดเสมอ (กันล็อกตัวเอง)
// คนอื่นเห็นเฉพาะเครื่องมือที่ได้รับสิทธิ์:
//   • ผูกกับ ✏️ "แก้ไขได้" ของหน้าที่เกี่ยวข้อง (สถานะทีม / ผังออฟฟิศ ↔ ✏️ สถานะทีม)
//   • หรือสิทธิ์ของเครื่องมือนั้นเอง เก็บเป็น 'admin.<tool>:edit' ในคอลัมน์ AllowedPages เดิม (ไม่ต้องแก้ SharePoint)
//   • "สิทธิ์เข้าหน้า" = role Admin เท่านั้น — ใครแก้สิทธิ์ได้ ก็ให้สิทธิ์ตัวเองได้ทุกอย่าง

import { L } from '../i18n/labels'

export type AdminTool = 'announcements' | 'holidays' | 'approvers' | 'team-status' | 'office-map' | 'quotas' | 'templates' | 'video' | 'permissions'

export interface AdminToolDef {
  key: AdminTool
  label: string
  icon: string
  /** สิทธิ์ที่ต้องมี (key ใน editPages) · null = role Admin เท่านั้น */
  grant: string | null
  /** ผูกกับสิทธิ์ของหน้าอื่น — บอกในหน้าจัดการสิทธิ์ว่าติ๊กที่ไหน */
  linkedPage?: string
}

export const ADMIN_TOOLS: AdminToolDef[] = [
  { key: 'announcements', get label() { return L('ข้อความวิ่ง', 'Ticker message') }, icon: '📢', grant: 'admin.announcements' },
  { key: 'holidays',      get label() { return L('วันหยุด', 'Holidays') }, icon: '📅', grant: 'admin.holidays' },
  { key: 'approvers',     get label() { return L('ผู้อนุมัติการลา', 'Leave approvers') }, icon: '✅', grant: 'admin.approvers' },
  { key: 'team-status',   get label() { return L('สถานะทีม', 'Team status') }, icon: '👥', grant: 'team-status', get linkedPage() { return L('สถานะทีม', 'Team status') } },
  { key: 'office-map',    get label() { return L('ผังออฟฟิศ', 'Office map') }, icon: '🗺️', grant: 'team-status', get linkedPage() { return L('สถานะทีม', 'Team status') } },
  { key: 'quotas',        get label() { return L('โควต้าวันลา', 'Leave quotas') }, icon: '🧮', grant: 'admin.quotas' },
  { key: 'templates',     get label() { return L('Template อีเมล', 'Email Template') }, icon: '✉️', grant: 'admin.templates' },
  { key: 'video',         get label() { return L('วิดีโอหน้าหลัก', 'Home video') }, icon: '▶️', grant: 'admin.video' },
  { key: 'permissions',   get label() { return L('สิทธิ์เข้าหน้า', 'Page access') }, icon: '🔐', grant: null },
]

/** สิทธิ์รายเครื่องมือที่ติ๊กได้ในหน้าจัดการสิทธิ์ (ไม่รวมตัวที่ผูกกับหน้าอื่น และตัวที่ Admin เท่านั้น) */
export const OWN_TOOL_GRANTS = ADMIN_TOOLS.filter(t => t.grant && !t.linkedPage)

/** เครื่องมือที่คนนี้เห็นในหน้า Admin */
export function visibleAdminTools(isAdminRole: boolean, editPages: Set<string> | null | undefined): AdminToolDef[] {
  if (isAdminRole) return ADMIN_TOOLS
  return ADMIN_TOOLS.filter(t => t.grant !== null && (editPages?.has(t.grant) ?? false))
}
