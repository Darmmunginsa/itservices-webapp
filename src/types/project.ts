export type ProjectStatus = 'Planning' | 'Active' | 'On Hold' | 'Completed' | 'Cancelled'
export type IncidentSeverity = 'Low' | 'Medium' | 'High' | 'Critical'

export interface Project {
  id: number
  Title: string
  Company: string
  Progress: number
  StartDate: string
  EndDate: string
  Status: ProjectStatus
  SecureNote?: string
  CreatedByEmail: string
  Description?: string
  Comment?: string
  ProjectGroup?: string
  QuotationRef?: string   // อ้างอิงใบเสนอราคาจาก SalePro (เลขที่ QT)
  AccentColor?: string    // สีขอบประจำโครงการ (hex) — ต้องมีคอลัมน์ AccentColor ใน PM_Projects
  Icon?: string           // อีโมจิประจำโครงการ (optional — ต้องมีคอลัมน์ Icon ใน PM_Projects ถึงจะตั้งเองได้)
  Author?: { Title: string; EMail?: string }  // SP Created By — ผู้สร้างโครงการ (expand via $expand=Author)
  Modified: string
}

// สมาชิกโปรเจกต์ (PM_ProjectMembers) — invite เพื่อให้สิทธิ์เข้าดู Project Detail
export interface ProjectMember {
  id: number
  Title: string              // ชื่อสมาชิก
  ProjectID: number          // Number field in SP — no quotes in filter
  AgentEmail: string
  AddedBy?: string
  // บทบาทในโครงการนี้ — คนเดียวกันคนละโครงการมีบทบาทต่างกันได้
  Role?: string
  Responsibility?: string
}

export interface Task {
  id: number
  Title: string
  ProjectID: number          // Number field in SP — no quotes in filter
  IsCompleted: boolean
  IsAcknowledged: boolean
  AcknowledgedBy?: string
  AcknowledgedDate?: string
  Author?: { Title: string; EMail?: string }   // ผู้สั่งงาน — ใช้ส่งเมลกลับตอนกดรับ
  CreatedByEmail?: string
  // คนแจ้งสำรอง — คนนอกที่ทีมรับเรื่องมาแล้วเปิดงานแทน
  ReporterName?: string
  ReporterEmail?: string
  AssignedTo: string
  AssignedEmail?: string
  DueDate?: string
  IsFocused?: boolean
  Priority?: number
  TaskNote?: string
  ApproverName?: string
  Created: string
}

export interface Note {
  id: number
  Title: string
  ProjectID: number          // Number field in SP — no quotes in filter
  NoteText: string
  NoteBy: string
  Created: string
}

export interface ProjectIncident {
  id: number
  Title: string
  ProjectID: number          // Number field in SP — no quotes in filter
  Severity: IncidentSeverity
  Status: 'Open' | 'In Progress' | 'Resolved'
  Description: string
  AssignedTo: string
  AssignedEmail?: string
  IncidentDate?: string
  ResolvedDate?: string
  // รับทราบงาน — ถูกมอบหมายแล้วยังไม่กดรับ จะรออยู่ในกล่อง "รอรับงาน"
  IsAcknowledged?: boolean
  AcknowledgedBy?: string
  AcknowledgedDate?: string
  SLAHours?: number        // เวลาที่ต้องแก้ให้จบ (ชม.) — วัด SLA ที่ Incident เท่านั้น
  SLADue?: string          // เส้นตายที่คำนวณไว้ตอนบันทึก (Created + SLAHours)
  Resolution?: string
  Created: string
  CreatedByEmail?: string
  Author?: { Title: string; EMail?: string }  // SP Created By — ผู้แจ้ง (expand via $expand=Author)
  // คนแจ้งสำรอง — เจ้าของปัญหาจริงที่อยู่นอกทีม
  ReporterName?: string
  ReporterEmail?: string
}

export interface ProjectLink {
  id: number
  Title: string
  ProjectID: number          // Number field in SP — no quotes in filter
  URL: string | { Url: string; Description?: string }
  LinkType?: string          // e.g. 'GitHub', 'Docs', 'Drive', 'Other'
  LinkNote?: string
}

// Many-to-many link between Projects and IT_Assets
export interface ProjectAsset {
  id: number
  Title: string
  ProjectID: number
  AssetID: number
  AssetTitle?: string
  AssetCode?: string
}
