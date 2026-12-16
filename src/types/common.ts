export type Role = 'EndUser' | 'Agent' | 'Supervisor' | 'Boss' | 'Admin'

export interface UserProfile {
  id: string
  displayName: string
  email: string
  role: Role
  agentProfile?: AgentProfile
}

export interface AgentProfile {
  id: number
  Title: string
  AgentEmail: string        // People Picker field (read-only from SP)
  EmailText: string         // Plain text email — ใช้ filter ตรงนี้
  Role: Role
  SupportGroup: string      // e.g. 'L1', 'L2'
  SpecialtyCategory?: string
  MaxTicketLoad?: number
  IsAvailable: boolean
  FloatJSON?: string         // หน้าต่างงานลอยที่เปิดค้างไว้ (JSON) — อยู่ข้าม Logout / ข้ามเครื่อง
  ThemeJSON?: string         // การตั้งค่าธีมส่วนตัว (JSON) — sync ข้ามเครื่อง
  ApproverEmail?: string     // ผู้อนุมัติการลา (Admin กำหนด)
  /** แสดงในหน้า "สถานะทีม" หรือไม่ — undefined/ไม่มีคอลัมน์ = แสดง (ค่าเริ่มต้น) */
  ShowInTeamStatus?: boolean
  Position?: string          // ตำแหน่งงาน เช่น 'IT Manager' — ต้องมีคอลัมน์ Position ใน HD_AgentProfiles
}

export interface Announcement {
  id: number
  Title: string
  Message: string
  IsActive: boolean
  SortOrder: number
}

export interface Holiday {
  id: number
  Title: string
  HolidayDate: string
  HolidayType: 'ราชการ' | 'บริษัท'
  CalendarEventId?: string
}

export interface LeaveRequest {
  id: number
  Title: string
  LeaveDate: string
  LeaveType: string
  RequestedBy: string
  RequestedEmail: string      // SP column name (was RequestedByEmail — wrong)
  ApproverEmail: string
  ApproverName?: string
  Status: 'Pending' | 'Approved' | 'Rejected'
  Note?: string               // SP column name (was ApprovalComment — wrong)
  RejectReason?: string
  ApprovedDate?: string
  Created: string
}

export interface LeaveQuota {
  id: number
  Title: string          // ชื่อประเภทการลา (ตรงกับ LeaveType) เช่น "ลาพักร้อน"
  Days: number           // จำนวนวันที่ใช้ได้ต่อปี
  EmployeeEmail: string  // อีเมลพนักงานที่ได้โควต้านี้ (โควต้ารายบุคคล)
}

export interface FocusItem {
  id: number
  Title: string
  RefID: string
  // 'Incident' ถูกเขียนลงลิสต์อยู่แล้วจากหน้าโครงการและงานของฉัน แต่หายจาก type นี้
  FocusType: 'Ticket' | 'Task' | 'Incident' | 'Project' | 'Note'
  FocusedBy: string
  FocusedEmail: string
  DueDate?: string
  Status: string
  SortOrder?: number
  PinTarget?: 'Focus' | 'Navigator'   // ปักหมุดไปที่ Focus (default) หรือ Navigator shortcut
}

export interface TrackingItem {
  id: number
  Title: string
  TrackingType: 'Ticket' | 'Task' | 'Incident'
  RefID: number           // Numeric SP ID of the referenced ticket/task
  TrackedBy: string       // Display name of who is tracking
  TrackedEmail: string    // Email of who is tracking — use this for filter
  AssignedTo: string
  Status: string
  IsAcknowledged: boolean
}

export interface SLAConfig {
  id: number
  Title: string
  Priority: 'Low' | 'Medium' | 'High' | 'Critical'
  ResponseTimeHours: number
  ResolutionTimeHours: number
}
