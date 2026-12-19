# สำรวจโหมด EN / TH (2026-12-19)

## ภาพรวม

| สิ่งที่ตรวจ | ผล |
|---|---|
| ข้อความที่แปลผ่านระบบแปลแล้ว (`tr('...')`) | ~645 คำ (มีทั้ง TH และ EN) |
| ข้อความ**ภาษาไทยเขียนตายตัว**ในโค้ด (ไม่เปลี่ยนตามภาษา) | **~2,600 บรรทัด ใน 160 ไฟล์** |
| ข้อความ**ภาษาอังกฤษเขียนตายตัว** (โผล่ในโหมด TH) | ~140 จุด |
| ค่าสถานะจาก SharePoint (Open, In Progress, Active, On Hold …) | แสดงค่าดิบภาษาอังกฤษเสมอ ไม่มีตัวแปล |
| รูปแบบวันที่ | `formatDate()` / `formatDateTime()` ล็อกเป็นภาษาไทย (`locale: th`) ~105 จุด + `toLocaleString('th-TH')` อีก 16 ไฟล์ |

สรุป: โหมด EN ตอนนี้แปลได้แค่ส่วนน้อย (เมนู, หัวข้อหลักบางหน้า) ที่เหลือยังเป็นไทย และในโหมด TH ก็มีคำอังกฤษปนจากสถานะและปุ่มที่เขียนตายตัว

## จุดที่ปนมากที่สุด (บรรทัดไทยตายตัว)

| กลุ่ม | ไทยตายตัว | อังกฤษตายตัว | แปลแล้ว |
|---|---:|---:|---:|
| Virtual Office (`components/team`, `utils/office*`) | ~410 | 5 | 0 |
| คอมโพเนนต์กลาง (`components/common`) — ไฟล์แนบ, คอมเมนต์, ปุ่มเตือน, NoteGate | 242 | 11 | 68 |
| โครงการ (`components/project` + ProjectDetail + ProjectHud) | 321 | 27 | 161 |
| References / Knowledge | 211 | 6 | 1 |
| Admin + สิทธิ์หน้า | 181 | 8 | 78 |
| รายงาน (Reports, PmReport, AgentDashboard) | 222 | 13 | 19 |
| IT Assets / Lot / Applications / Portals | 178 | 28 | 118 |
| Ticket / Incident / Submit / CloseReply | 173 | 11 | 52 |
| ปฏิทิน / ขอลา / LeaveAction | 80 | 0 | 73 |
| หน้าหลัก / งานของฉัน / Tracking / เมนู | 69 | 17 | 35 |
| อื่น ๆ (Phish, OrgChart, TeamStatus, Tools, Diagnostic …) | ~500 | ~20 | ~60 |

รายละเอียดรายไฟล์: `scratchpad/i18n.tsv` (ไทย / อังกฤษ / จำนวน tr / ไฟล์)

## สิ่งที่ไม่ควรแปล

- อีเมลที่ระบบส่งออก (ตามที่ตกลง — คงภาษาไทย)
- ค่าที่**เก็บ**ใน SharePoint (สถานะ, ประเภทการลา, ข้อมูลที่ผู้ใช้พิมพ์) — แปลเฉพาะตอน**แสดง**
- รายการ changelog ("มีอะไรใหม่")

## แผนที่เสนอ (ทยอยออกเป็น beta)

1. **ฐานระบบ** — ทำให้ `formatDate`/`formatDateTime`/`timeAgo` ตามภาษา, เพิ่มตัวแปลสถานะกลาง (`statusLabel()`) สำหรับ Ticket/Incident/Task/Project/Asset/Application และประเภทการลา, ใช้ใน Badge ทั้งระบบ
2. **หน้าที่ใช้ทุกวัน** — เมนู, หน้าหลัก, งานของฉัน, Ticket/Incident, ปฏิทิน/ขอลา, HUD, คอมโพเนนต์กลาง
3. **โครงการ** — ProjectDetail, HUD tools, VM Inventory, กระดานจด
4. **Assets / Portals / Applications / Vendors / Contracts**
5. **Admin, Reports, Activity Log, Diagnostic**
6. **ที่เหลือ** — References, Knowledge, Phish, OrgChart, TeamStatus, Virtual Office

แต่ละรอบ: ย้ายข้อความเข้า `translations.ts` ทั้ง TH และ EN แล้วสลับภาษาตรวจทีละหน้า
