/**
 * สถานะความว่างของทีม (HD_TeamStatus) — แต่ละแถวคือ "slot" ช่วงเวลาหนึ่งของคนหนึ่ง
 * ไม่มี slot ครอบเวลาปัจจุบัน = ว่าง (Available) โดยปริยาย
 * ต้องตรงกับฝั่งมือถือ (itservices-helpdesk-phone/src/types/teamStatus.ts)
 */
import { L } from '../i18n/labels'

export type StatusType = 'Available' | 'Busy' | 'Meeting' | 'OnSite' | 'Break' | 'Off'

export interface TeamStatusSlot {
  id: number
  Title: string
  UserEmail: string
  UserName: string
  StatusType: StatusType
  StartTime: string
  EndTime: string
  Note?: string
  Created?: string
}

export interface CalendarBusySlot {
  UserEmail: string
  Title: string
  StartTime: string
  EndTime: string
  Kind: string
}

export const STATUS_META: Record<StatusType, { label: string; /** ภาษาไทยคงที่ — ใช้เป็นค่าที่บันทึกลง SharePoint */ th: string; color: string; bg: string; free: boolean }> = {
  Available: { get label() { return L('ว่าง', 'Available') }, th: 'ว่าง', color: '#16a34a', bg: '#dcfce7', free: true },
  Busy: { get label() { return L('ไม่ว่าง', 'Busy') }, th: 'ไม่ว่าง', color: '#dc2626', bg: '#fee2e2', free: false },
  Meeting: { get label() { return L('ประชุม', 'Meeting') }, th: 'ประชุม', color: '#d97706', bg: '#fef3c7', free: false },
  OnSite: { get label() { return L('ออกไซต์', 'On-site') }, th: 'ออกไซต์', color: '#7c3aed', bg: '#ede9fe', free: false },
  Break: { get label() { return L('พัก', 'Break') }, th: 'พัก', color: '#0891b2', bg: '#cffafe', free: true },
  Off: { get label() { return L('เลิกงาน/ลา', 'Off / Leave') }, th: 'เลิกงาน/ลา', color: '#6b7280', bg: '#f3f4f6', free: false },
}

export const STATUS_ORDER: StatusType[] = ['Available', 'Busy', 'Meeting', 'OnSite', 'Break', 'Off']

export const REASON_PRESETS: Record<StatusType, string[]> = {
  Available: [],
  Busy: ['โฟกัสงาน', 'แก้ปัญหาด่วน', 'ทำเอกสาร', 'ติดงานลูกค้า'],
  Meeting: ['ประชุมภายใน', 'ประชุมลูกค้า', 'สัมภาษณ์', 'อบรม'],
  OnSite: ['ออกไซต์ลูกค้า', 'ติดตั้งอุปกรณ์', 'ตรวจเช็คระบบ', 'เดินทาง'],
  Break: ['พักเที่ยง', 'พักเบรก'],
  Off: ['ลาพักร้อน', 'ลาป่วย', 'ลากิจ', 'เลิกงานแล้ว'],
}

export const DURATION_PRESETS: { label: string; minutes: number }[] = [
  { get label() { return L('15 นาที', '15 min') }, minutes: 15 },
  { get label() { return L('30 นาที', '30 min') }, minutes: 30 },
  { get label() { return L('1 ชม.', '1 hr') }, minutes: 60 },
  { get label() { return L('2 ชม.', '2 hr') }, minutes: 120 },
  { get label() { return L('3 ชม.', '3 hr') }, minutes: 180 },
  { get label() { return L('ถึงสิ้นวัน', 'Until end of day') }, minutes: 0 },
]

export const DAY_START_HOUR = 8
export const DAY_END_HOUR = 20
