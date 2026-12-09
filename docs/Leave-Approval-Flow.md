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
2. สร้าง flow ใหม่ (ข้อ 2) แล้ว **Turn on** — flow เก่าปิดไว้
3. ติ๊กสวิตช์ในหน้า Admin
4. ทดสอบตามข้อ 3

> ถ้าติ๊กสวิตช์ก่อนสร้างคอลัมน์ เว็บจะถอยไปส่งเมลของเว็บเองให้ คำขอลาไม่หาย
> แต่ถ้าติ๊กสวิตช์แล้ว **flow ปิดอยู่** จะไม่มีใครได้รับคำขอ — เว็บมองไม่เห็นสถานะ flow

## 1. คอลัมน์ใหม่ใน `HD_LeaveRequests`

| คอลัมน์ | ชนิด | หมายเหตุ |
|---|---|---|
| `LeaveGroup` | Single line of text | รหัสกลุ่มของคำขอ (ทุกวันในคำขอเดียวกันใช้รหัสเดียวกัน) — **ตั้ง index** (List settings › Indexed columns) |
| `GroupSummary` | Single line of text | สรุปช่วงวัน เช่น `22/12/2026 – 24/12/2026 (3 วัน)` — มีเฉพาะแถวแรกของคำขอ |

## 2. สร้าง flow ใหม่

https://make.powerautomate.com → **Create** → **Automated cloud flow** → ชื่อ `Helpdesk - Leave Approval`
flow เก่าปล่อยปิดไว้ (หรือลบ) — **ห้ามเปิดสองตัวพร้อมกัน** ไม่งั้นได้คำขออนุมัติซ้ำ

โครงทั้งหมด (8 กล่อง เรียงจากบนลงล่าง):

```
1 When an item is created          (+ Trigger condition)
2 Start and wait for an approval   (Approve/Reject – First to respond)
3 Compose  "Responder"
4 Compose  "Comments"
5 Get items                        (แถวในกลุ่มที่ยัง Pending)
6 Condition "HasPending"           ไม่มี → Terminate
7 Condition "IsApproved"
      True  → Apply to each → Update item (Approved)
      False → Apply to each → Update item (Rejected)
8 Send an email (V2)               ฉบับเดียว ใช้ได้ทั้งสองผล
```

> ตั้งชื่อกล่องตามนี้ให้ตรงตัว — expression ข้างล่างอ้างชื่อกล่อง
> (ชื่อ `Start and wait for an approval` → ใน expression คือ `Start_and_wait_for_an_approval`)

### กล่อง 1 — When an item is created (SharePoint)

| ช่อง | ค่า |
|---|---|
| Site Address | `https://rpaexpert.sharepoint.com/sites/iTServicesCo.Ltd` |
| List Name | `HD_LeaveRequests` |

**Settings → Trigger conditions → Add** (วางทั้งบรรทัด):

```
@and(equals(triggerBody()?['Status']?['Value'], 'Pending'), not(empty(triggerBody()?['GroupSummary'])))
```

ข้ามคำขอที่อนุมัติอัตโนมัติ และทำงานครั้งเดียวต่อคำขอ (เฉพาะแถวแรกที่มี GroupSummary)

### กล่อง 2 — Start and wait for an approval

| ช่อง | ค่า |
|---|---|
| Approval type | **Approve/Reject – First to respond** |
| Title | `คำขอลาของ @{triggerBody()?['RequestedBy']} — @{triggerBody()?['GroupSummary']}` |
| Assigned to | `@{triggerBody()?['ApproverEmail']}` |
| Details | ดูด้านล่าง |
| Enable notifications | Yes |
| Enable reassignment | ตามต้องการ (Yes = ส่งต่อให้คนอื่นกดแทนได้) |

Details:

```
👤 ผู้ขอลา: @{triggerBody()?['RequestedBy']}
📅 วันที่ลา: @{triggerBody()?['GroupSummary']}
📋 ประเภท: @{triggerBody()?['LeaveType']?['Value']}
📝 เหตุผล: @{triggerBody()?['Note']}
```

(ถ้าคอลัมน์ `LeaveType` เป็น Single line of text ไม่ใช่ Choice ให้ใช้ `triggerBody()?['LeaveType']`)

### กล่อง 3–4 — Compose

| ชื่อกล่อง | Inputs (แท็บ Expression) |
|---|---|
| `Responder` | `first(body('Start_and_wait_for_an_approval')?['responses'])?['responder']?['displayName']` |
| `Comments` | `coalesce(first(body('Start_and_wait_for_an_approval')?['responses'])?['comments'], '')` |

### กล่อง 5 — Get items (SharePoint)

List = `HD_LeaveRequests`

```
Filter Query:  LeaveGroup eq '@{triggerBody()?['LeaveGroup']}' and Status eq 'Pending'
Top Count:     100
```

กันเขียนทับไปในตัว: วันไหนถูกตัดสินในเว็บไปแล้วจะไม่อยู่ในผลลัพธ์

### กล่อง 6 — Condition `HasPending`

ซ้าย (Expression): `length(body('Get_items')?['value'])` · **is equal to** · ขวา: `0`

- **True** → **Terminate** (Status: Succeeded) — ถูกตัดสินในเว็บหมดแล้ว ไม่ต้องทำอะไร ไม่ส่งเมลซ้ำ
- **False** → เว้นว่าง (flow เดินต่อไปกล่อง 7)

### กล่อง 7 — Condition `IsApproved`

ซ้าย: `Outcome` (จากกล่อง 2) · **is equal to** · ขวา: `Approve`

**True** → **Apply to each** บน `value` ของ Get items → **Update item**

| ช่อง | ค่า |
|---|---|
| List Name | `HD_LeaveRequests` |
| Id | `items('Apply_to_each')?['ID']` |
| Status Value | `Approved` |
| ApproverName | `outputs('Responder')` |
| ApprovedDate | `utcNow()` |

**False** → **Apply to each** บน `value` ของ Get items → **Update item**

| ช่อง | ค่า |
|---|---|
| List Name | `HD_LeaveRequests` |
| Id | `items('Apply_to_each_1')?['ID']` |
| Status Value | `Rejected` |
| ApproverName | `outputs('Responder')` |
| RejectReason | `outputs('Comments')` |

> ถ้า Update item บังคับกรอก `Title` ให้ใส่ `items('Apply_to_each')?['Title']` (ค่าเดิม)
> Apply to each ทั้งสอง: Settings → Concurrency Control = On, Degree = 1

### กล่อง 8 — Send an email (V2) — อยู่**นอก** Condition (ต่อท้ายกล่อง 7)

| ช่อง | ค่า |
|---|---|
| To | `triggerBody()?['RequestedEmail']` |
| From (Send as) | `support@itservices.co.th` |
| Subject | `@{if(equals(body('Start_and_wait_for_an_approval')?['outcome'], 'Approve'), '✅ คำขอลาของคุณได้รับการอนุมัติแล้ว', '❌ คำขอลาไม่ได้รับการอนุมัติ')}` |

Body (สลับเป็น code view `</>` แล้ววาง):

```html
<div style="font-family:Calibri,sans-serif;max-width:600px;margin:0 auto;border:1px solid #E0E0E0;border-radius:12px;overflow:hidden;">
  <div style="background:@{if(equals(body('Start_and_wait_for_an_approval')?['outcome'], 'Approve'), '#0F4C81', '#C62828')};padding:24px;text-align:center;">
    <h2 style="color:white;margin:0;font-size:22px;">@{if(equals(body('Start_and_wait_for_an_approval')?['outcome'], 'Approve'), '✅ คำขอลาได้รับการอนุมัติ', '❌ คำขอลาไม่ได้รับการอนุมัติ')}</h2>
  </div>
  <div style="padding:24px;background:#FFFFFF;">
    <p style="color:#424242;font-size:15px;">เรียน <strong>@{triggerBody()?['RequestedBy']}</strong></p>
    <div style="background:#F5F5F5;border-radius:8px;padding:16px;margin:16px 0;">
      <table style="width:100%;border-collapse:collapse;">
        <tr><td style="padding:8px;color:#757575;width:40%;">📅 วันที่ลา</td><td style="padding:8px;color:#212121;font-weight:bold;">@{triggerBody()?['GroupSummary']}</td></tr>
        <tr><td style="padding:8px;color:#757575;">📋 ประเภทการลา</td><td style="padding:8px;color:#212121;font-weight:bold;">@{triggerBody()?['LeaveType']?['Value']}</td></tr>
        <tr><td style="padding:8px;color:#757575;">📝 เหตุผล</td><td style="padding:8px;color:#212121;">@{triggerBody()?['Note']}</td></tr>
        <tr><td style="padding:8px;color:#757575;">👤 ผู้พิจารณา</td><td style="padding:8px;color:#212121;font-weight:bold;">@{outputs('Responder')}</td></tr>
        <tr><td style="padding:8px;color:#757575;">💬 ความเห็น</td><td style="padding:8px;color:#212121;">@{outputs('Comments')}</td></tr>
      </table>
    </div>
  </div>
  <div style="background:#F5F5F5;padding:16px;text-align:center;">
    <p style="color:#9E9E9E;font-size:12px;margin:0;">iT Services Co., Ltd.</p>
  </div>
</div>
```

**Configure run after** ของกล่อง 8: ติ๊กเฉพาะ **is successful** (ค่าเริ่มต้น) — ถ้า Update item พัง จะไม่ส่งเมลหลอกว่าเสร็จ

## 3. ทดสอบ

| ทดสอบ | ผลที่ต้องได้ |
|---|---|
| ลา 1 วัน → กด Approve ในเมล | แถวเป็น Approved · มี ApproverName, ApprovedDate · ผู้ขอลาได้เมล 1 ฉบับ |
| ลา 3 วัน → กด Approve | ผู้อนุมัติได้คำขอ **ฉบับเดียว** · 3 แถวเป็น Approved · เมลแจ้งผล 1 ฉบับ |
| ลา 1 วัน → Reject พร้อมความเห็น | แถวเป็น Rejected · RejectReason = ความเห็น |
| ลา 1 วัน → อนุมัติในหน้า Home ก่อน แล้วค่อยกดในเมล Approvals | flow จบที่ Terminate · ไม่มีเมลซ้ำ · ผลเดิมไม่ถูกทับ |
| คนที่ตั้ง "ไม่ต้องขออนุมัติ" ลา | flow **ไม่ทำงาน** (ไม่มีรันใน Run history) |

## ข้อควรรู้

- **ตัดสินในเว็บก็ยังได้** — หน้า Home และปุ่มในเมลเก่าใช้ได้ตามเดิม คำขอใน Approvals จะค้างอยู่ แต่กดทีหลังก็ไม่เขียนทับ (ข้อ 2.4–2.5)
- **คำขอ Approvals หมดอายุใน 30 วัน** — เลยแล้ว flow จะ fail แถวยังเป็น Pending ให้ตัดสินในเว็บแทน
- **connection หมดอายุ = เงียบ** — ถ้าคำขอลาไม่ถึงผู้อนุมัติ ดู Run history ของ flow ก่อน
- **ปิดสวิตช์ในหน้า Admin เมื่อปิด flow** — ไม่งั้นไม่มีใครส่งคำขอให้ผู้อนุมัติ
