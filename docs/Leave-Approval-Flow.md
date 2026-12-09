# อนุมัติวันลาผ่าน Power Automate (กดใน Outlook / Teams ไม่ต้องล็อกอิน Helpdesk)

มีสองช่องทางอนุมัติ ใช้คู่กันได้:

| ช่องทาง | ผู้อนุมัติต้องทำ | ใครส่งคำขอ |
|---|---|---|
| **เว็บ** (ค่าเริ่มต้น) | กดปุ่มในเมลของเว็บ หรือหน้า Home — ต้องล็อกอิน | เว็บ (template `leave_requested`) |
| **Power Automate** | กด Approve / Reject ในเมล Approvals หรือ Teams — ไม่ต้องล็อกอิน | flow |

สลับที่ **ตั้งค่าระบบ › Email › "อนุมัติวันลาผ่าน Power Automate"**
เปิดแล้วเว็บจะ**ไม่ส่งเมลขอลาเอง** (ไม่งั้นผู้อนุมัติได้สองฉบับ) และลาหลายวันจะเป็น**คำขออนุมัติเดียว**

```
เว็บสร้าง HD_LeaveRequests วันละ 1 แถว — ทุกแถว LeaveGroup เดียวกัน
แถวแรกเท่านั้นที่มี GroupSummary  ──►  flow ทำงานเฉพาะแถวนี้ (ขออนุมัติครั้งเดียว)
                                         │
                              ผู้อนุมัติกด Approve / Reject
                                         │
                 flow อัปเดต "ทุกแถวใน LeaveGroup ที่ยัง Pending"  ──►  เมลแจ้งผู้ขอลา 1 ฉบับ
```

## ลำดับการเปิดใช้ (ทำตามลำดับนี้)

1. สร้างคอลัมน์ (ข้อ 1)
2. แก้ flow (ข้อ 2) แล้ว **Turn on**
3. ติ๊กสวิตช์ในหน้า Admin
4. ทดสอบ: ลา 1 วัน และลา 3 วัน

> ถ้าติ๊กสวิตช์ก่อนสร้างคอลัมน์ เว็บจะถอยไปส่งเมลของเว็บเองให้ คำขอลาไม่หาย
> แต่ถ้าติ๊กสวิตช์แล้ว **flow ปิดอยู่** จะไม่มีใครได้รับคำขอ — เว็บมองไม่เห็นสถานะ flow

## 1. คอลัมน์ใหม่ใน `HD_LeaveRequests`

| คอลัมน์ | ชนิด | หมายเหตุ |
|---|---|---|
| `LeaveGroup` | Single line of text | รหัสกลุ่มของคำขอ (ทุกวันในคำขอเดียวกันใช้รหัสเดียวกัน) — **ตั้ง index** (List settings › Indexed columns) |
| `GroupSummary` | Single line of text | สรุปช่วงวัน เช่น `22/12/2026 – 24/12/2026 (3 วัน)` — มีเฉพาะแถวแรกของคำขอ |

## 2. แก้ flow เดิม

### 2.1 Trigger — When an item is created
Settings → **Trigger conditions** → Add:

```
@and(equals(triggerBody()?['Status']?['Value'], 'Pending'), not(empty(triggerBody()?['GroupSummary'])))
```

ข้ามคำขอที่อนุมัติอัตโนมัติ และทำงานแค่ครั้งเดียวต่อคำขอ (แถวแรก)

### 2.2 Start and wait for an approval
แนะนำเปลี่ยนชนิดเป็น **Approve/Reject – First to respond** (แบบ "approval of text" จะให้ผู้อนุมัติแก้ข้อความเหตุผลของคนลา ซึ่งไม่ตรงงาน)

| ช่อง | ค่า |
|---|---|
| Title | `คำขอยื่นใบลาของ @{triggerBody()?['RequestedBy']} วันที่ @{triggerBody()?['GroupSummary']}` |
| Assigned to | `@{triggerBody()?['ApproverEmail']}` |
| Details | ใช้ `GroupSummary` แทน `LeaveDate` ในบรรทัด "📅 วันที่ลา" |

### 2.3 Compose ×2 (ต่อจาก approval) — ใช้ซ้ำหลายที่

| ชื่อ | Expression |
|---|---|
| `Responder` | `first(body('Start_and_wait_for_an_approval')?['responses'])?['responder']?['displayName']` |
| `Comments` | `first(body('Start_and_wait_for_an_approval')?['responses'])?['comments']` |

(ชื่อ action ใน expression ต้องตรงกับชื่อกล่อง approval ของ flow — ถ้ายังใช้กล่องเดิมคือ `Start_and_wait_for_an_approval_of_text`)

### 2.4 Get items — แถวในกลุ่มที่ยังรออยู่
List = `HD_LeaveRequests`

```
Filter Query:  LeaveGroup eq '@{triggerBody()?['LeaveGroup']}' and Status eq 'Pending'
```

ขั้นนี้กันเขียนทับด้วย: วันไหนถูกตัดสินในเว็บไปแล้วจะไม่อยู่ในผลลัพธ์

### 2.5 Condition — ยังมีแถวรออยู่ไหม
`length(body('Get_items')?['value'])` **is greater than** `0`
ถ้าไม่ → **Terminate** (Succeeded) — ถูกตัดสินในเว็บหมดแล้ว ไม่ต้องทำอะไร ไม่ส่งเมลซ้ำ

### 2.6 Condition เดิม (Outcome = Approve) — แก้ข้างใน

ลบ **For each ที่วนบน responses** ทิ้งทั้งสองฝั่ง แล้วใช้ **Apply to each บน `value` ของ Get items** แทน

**True (อนุมัติ)** — Apply to each → **Update item**

| ช่อง | ค่า |
|---|---|
| Id | `items('Apply_to_each')?['ID']` |
| Status Value | `Approved` |
| ApproverName | `outputs('Responder')` |
| ApprovedDate | `utcNow()` |

**False (ไม่อนุมัติ)** — Apply to each → **Update item**

| ช่อง | ค่า |
|---|---|
| Id | `items('Apply_to_each_1')?['ID']` |
| Status Value | `Rejected` |
| ApproverName | `outputs('Responder')` |
| RejectReason | `outputs('Comments')` ← ของเดิมใช้ `triggerBody()?['RejectReason']` ซึ่งว่างเสมอ |

### 2.7 Send an email — ย้ายออกมา**นอก** Apply to each (ส่งฉบับเดียวต่อคำขอ)

| ช่อง | ค่า |
|---|---|
| To | `triggerBody()?['RequestedEmail']` |
| วันที่ลา (ในเนื้อเมล) | `triggerBody()?['GroupSummary']` |
| อนุมัติโดย / ไม่อนุมัติโดย | `outputs('Responder')` |
| เหตุผลที่ไม่อนุมัติ | `outputs('Comments')` |

## ข้อควรรู้

- **ตัดสินในเว็บก็ยังได้** — หน้า Home และปุ่มในเมลเก่าใช้ได้ตามเดิม คำขอใน Approvals จะค้างอยู่ แต่กดทีหลังก็ไม่เขียนทับ (ข้อ 2.4–2.5)
- **คำขอ Approvals หมดอายุใน 30 วัน** — เลยแล้ว flow จะ fail แถวยังเป็น Pending ให้ตัดสินในเว็บแทน
- **connection หมดอายุ = เงียบ** — ถ้าคำขอลาไม่ถึงผู้อนุมัติ ดู Run history ของ flow ก่อน
- **ปิดสวิตช์ในหน้า Admin เมื่อปิด flow** — ไม่งั้นไม่มีใครส่งคำขอให้ผู้อนุมัติ
