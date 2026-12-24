// จัดโน้ตที่ดึงมาจากอีเมลให้อ่านได้
//
// Task ที่สร้างจาก Outlook add-in รุ่นก่อน (ถึง 2026-12) เก็บโน้ตแบบยุบทุกบรรทัดเป็นบรรทัดเดียว
// หัวเมลเก่า "From: … Sent: … To: … Subject: …" จึงติดกันหมด และ splitQuoted หาจุดตัดไม่เจอ
// ที่นี่คืนการขึ้นบรรทัดให้เฉพาะหัวเมล ตอนแสดงผลเท่านั้น — ข้อมูลใน SharePoint ไม่ถูกแก้

// ต้องครบ From → Sent/Date → To → Subject ในบรรทัดเดียวกัน ข้อความทั่วไปที่มีคำว่า "To:" จะไม่โดน
const FLAT_HEADER = /(^|[ \t])((?:From|จาก):[ \t][^\n]{1,300}?[ \t](?:Sent|Date|ส่ง|วันที่):[ \t][^\n]{1,200}?[ \t](?:To|ถึง):[ \t][^\n]{1,2000}?[ \t](?:Subject|เรื่อง):[ \t])/gi
const NEXT_HEADER = /[ \t]+(?=(?:Sent|Date|To|Cc|Subject|ส่ง|วันที่|ถึง|สำเนา|เรื่อง):[ \t])/gi

export function restoreEmailLines(raw: string | undefined): string {
  const text = (raw ?? '').replace(/\r\n/g, '\n')
  return text.replace(FLAT_HEADER, (_m, lead: string, header: string) =>
    (lead ? '\n\n' : '') + header.replace(NEXT_HEADER, '\n'))
}
