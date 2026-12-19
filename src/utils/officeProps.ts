// สิ่งของชิ้นใหญ่บนผังออฟฟิศ (props) — น้ำตก ศาลา ม้านั่ง โต๊ะปิงปอง ...
//
// ผังเป็นตัวอักษร 1 ช่อง/1 ตัว จึงวาดของหลายช่อง (น้ำตก 8×4) เป็นภาพเดียวไม่ได้
// → เก็บเป็นชั้นแยก: ชนิด + มุมซ้ายบน · ภาพวาดทั้งชิ้นทีเดียว · ช่องไหนขวางทางกำหนดด้วย mask
// เก็บใน HD_Options Category='OfficeMapProps' 1 แถว/ชิ้น (Title = "ชนิด,x,y") — ไม่ต้องสร้างคอลัมน์ใหม่

import { L } from '../i18n/labels'
import type { Pos } from './officeMap'

export type PropGroup = 'สวน' | 'สันทนาการ' | 'ครัว/คาเฟ่' | 'สำนักงาน'

export interface PropDef {
  kind: string
  label: string
  group: PropGroup
  w: number
  h: number
  /** แต่ละแถว: X = ขวางทาง · . = เดินผ่าน/ใต้ได้ — ไม่ใส่ = ขวางทั้งชิ้น */
  mask?: string[]
  hint: string
}

export const PROPS: PropDef[] = [
  // ── สวน ──
  { kind: 'waterfall', get label() { return L('น้ำตก + บ่อปลา', 'Waterfall + fish pond') }, group: 'สวน', w: 8, h: 4, get hint() { return L('น้ำตกไหลลงบ่อ มีปลาคาร์ฟว่าย เป็ดลอย', 'Waterfall into a pond with koi and ducks') } },
  { kind: 'bench',     get label() { return L('ม้านั่งสวน', 'Garden bench') },      group: 'สวน', w: 2, h: 1, get hint() { return L('ม้านั่งไม้ขาเหล็ก', 'Wooden bench, iron legs') } },
  { kind: 'fountain',  get label() { return L('น้ำพุ', 'Fountain') },           group: 'สวน', w: 2, h: 2, get hint() { return L('น้ำพุหินพุ่งเป็นสาย', 'Stone fountain with jets') } },
  { kind: 'gazebo',    get label() { return L('ศาลาพักผ่อน', 'Gazebo') },     group: 'สวน', w: 3, h: 3, mask: ['X.X', '...', 'X.X'], get hint() { return L('ศาลาหลังคาจั่ว เดินเข้าไปนั่งข้างในได้', 'Gabled pavilion, walk in and sit') } },
  { kind: 'arch',      get label() { return L('ซุ้มดอกไม้', 'Flower arch') },       group: 'สวน', w: 3, h: 1, mask: ['X.X'], get hint() { return L('ซุ้มโค้งมีดอกไม้เลื้อย เดินลอดได้', 'Arch with climbing flowers, walk through') } },
  { kind: 'swing',     get label() { return L('ชิงช้า', 'Swing') },          group: 'สวน', w: 2, h: 2, get hint() { return L('ชิงช้าไม้แกว่งเบา ๆ', 'Gently swaying wooden swing') } },
  { kind: 'gardenlamp', get label() { return L('โคมไฟสวน', 'Garden lamp') },      group: 'สวน', w: 1, h: 1, get hint() { return L('เสาไฟสวนสไตล์วินเทจ', 'Vintage garden lamp post') } },
  { kind: 'birdbath',  get label() { return L('อ่างน้ำนก', 'Bird bath') },       group: 'สวน', w: 1, h: 1, get hint() { return L('อ่างหินมีนกกระจอกเล่นน้ำ', 'Stone basin with bathing sparrows') } },
  { kind: 'picnic',    get label() { return L('โต๊ะปิกนิก', 'Picnic table') },       group: 'สวน', w: 3, h: 2, get hint() { return L('โต๊ะไม้มีม้านั่งสองฝั่ง ร่มกันแดด', 'Wooden table, benches both sides, parasol') } },
  { kind: 'duck',      get label() { return L('เป็ดว่ายน้ำ', 'Swimming duck') },      group: 'สวน', w: 1, h: 1, mask: ['.'], get hint() { return L('วางบนบ่อน้ำ — ว่ายไปมา', 'Place on a pond — swims around') } },
  { kind: 'stones',    get label() { return L('กองหินประดับ', 'Decorative rocks') },     group: 'สวน', w: 2, h: 1, get hint() { return L('หินแม่น้ำกับมอสเขียว', 'River stones with green moss') } },
  // ── สันทนาการ ──
  { kind: 'pingpong',  get label() { return L('โต๊ะปิงปอง', 'Ping-pong table') },       group: 'สันทนาการ', w: 3, h: 2, get hint() { return L('โต๊ะเขียวมีตาข่าย', 'Green table with net') } },
  { kind: 'pool',      get label() { return L('โต๊ะพูล', 'Pool table') },          group: 'สันทนาการ', w: 3, h: 2, get hint() { return L('โต๊ะสนุ้กเกอร์ผ้าเขียว', 'Green-felt snooker table') } },
  { kind: 'foosball',  get label() { return L('โต๊ะฟุตบอล', 'Foosball table') },       group: 'สันทนาการ', w: 2, h: 1, get hint() { return L('โต๊ะโกล์หมุน', 'Spinning-rod table') } },
  { kind: 'sofa',      get label() { return L('โซฟายาว', 'Long sofa') },          group: 'สันทนาการ', w: 3, h: 1, get hint() { return L('โซฟาผ้าสามที่นั่ง', 'Three-seat fabric sofa') } },
  { kind: 'hammock',   get label() { return L('เปลญวน', 'Hammock') },          group: 'สันทนาการ', w: 3, h: 1, get hint() { return L('เปลผ้าห้อยระหว่างเสา', 'Fabric hammock between posts') } },
  { kind: 'tvwall',    get label() { return L('จอทีวีใหญ่', 'Big TV') },       group: 'สันทนาการ', w: 3, h: 1, get hint() { return L('ทีวีจอใหญ่บนตู้วาง', 'Big TV on a stand') } },
  // ── ครัว/คาเฟ่ ──
  { kind: 'bar',       get label() { return L('เคาน์เตอร์บาร์', 'Bar counter') },    group: 'ครัว/คาเฟ่', w: 4, h: 1, get hint() { return L('บาร์ไม้กับเก้าอี้สูง', 'Wooden bar with tall stools') } },
  { kind: 'vending',   get label() { return L('ตู้ขายขนม', 'Vending machine') },        group: 'ครัว/คาเฟ่', w: 1, h: 1, get hint() { return L('ตู้กดขนม/น้ำ ไฟสว่าง', 'Lit snack/drink machine') } },
  { kind: 'bigfridge', get label() { return L('ตู้เย็นสองประตู', 'Double-door fridge') },   group: 'ครัว/คาเฟ่', w: 1, h: 1, get hint() { return L('ตู้เย็นสแตนเลส', 'Stainless fridge') } },
  { kind: 'microwave', get label() { return L('ไมโครเวฟ', 'Microwave') },         group: 'ครัว/คาเฟ่', w: 1, h: 1, get hint() { return L('บนชั้นวาง', 'On a shelf') } },
  { kind: 'fruits',    get label() { return L('ตะกร้าผลไม้', 'Fruit basket') },      group: 'ครัว/คาเฟ่', w: 1, h: 1, get hint() { return L('ผลไม้สดบนโต๊ะเล็ก', 'Fresh fruit on a side table') } },
  // ── สำนักงาน ──
  { kind: 'printer',   get label() { return L('เครื่องพิมพ์', 'Printer') },      group: 'สำนักงาน', w: 1, h: 1, get hint() { return L('เครื่องพิมพ์ใหญ่ มีกระดาษออกมา', 'Big printer printing paper') } },
  { kind: 'cabinet',   get label() { return L('ตู้เอกสาร', 'File cabinet') },        group: 'สำนักงาน', w: 1, h: 1, get hint() { return L('ตู้เหล็ก 4 ลิ้นชัก', '4-drawer steel cabinet') } },
  { kind: 'cooler',    get label() { return L('ตู้กดน้ำ', 'Water cooler') },          group: 'สำนักงาน', w: 1, h: 1, get hint() { return L('ถังน้ำมีฟองลอย', 'Water jug with bubbles') } },
  { kind: 'notice',    get label() { return L('บอร์ดประกาศ', 'Notice board') },      group: 'สำนักงาน', w: 2, h: 1, get hint() { return L('บอร์ดไม้ก๊อก ปักกระดาษ', 'Corkboard with pinned notes') } },
  { kind: 'logo',      get label() { return L('ป้ายโลโก้บริษัท', 'Company logo sign') },   group: 'สำนักงาน', w: 3, h: 1, get hint() { return L('ป้ายเรืองแสง iT Services', 'Glowing iT Services sign') } },
  { kind: 'clock',     get label() { return L('นาฬิกาตั้งพื้น', 'Grandfather clock') },    group: 'สำนักงาน', w: 1, h: 1, get hint() { return L('เข็มเดินตามเวลาจริง', 'Shows the real time') } },
]
const DEF = new Map(PROPS.map(p => [p.kind, p]))
export const propDef = (kind: string): PropDef | undefined => DEF.get(kind)
export const PROP_GROUPS: PropGroup[] = ['สวน', 'สันทนาการ', 'ครัว/คาเฟ่', 'สำนักงาน']

export interface Prop extends Pos { kind: string }

/** ช่องทั้งหมดที่ชิ้นนี้กิน */
export function propTiles(p: Prop): Pos[] {
  const d = propDef(p.kind)
  if (!d) return []
  const out: Pos[] = []
  for (let dy = 0; dy < d.h; dy++) for (let dx = 0; dx < d.w; dx++) out.push({ x: p.x + dx, y: p.y + dy })
  return out
}

/** ช่องที่ขวางทางของทุกชิ้น */
export function propBlocked(props: Prop[]): Set<string> {
  const s = new Set<string>()
  for (const p of props) {
    const d = propDef(p.kind)
    if (!d) continue
    for (let dy = 0; dy < d.h; dy++) for (let dx = 0; dx < d.w; dx++) {
      if ((d.mask?.[dy]?.[dx] ?? 'X') === 'X') s.add(`${p.x + dx},${p.y + dy}`)
    }
  }
  return s
}

export type PropCheck = { ok: true } | { ok: false; reason: string }

/** วางชิ้นนี้ที่มุมซ้ายบน at ได้ไหม */
export function canPlaceProp(rows: string[], props: Prop[], kind: string, at: Pos): PropCheck {
  const d = propDef(kind)
  if (!d) return { ok: false, reason: L('ไม่รู้จักของชิ้นนี้', 'Unknown item') }
  const h = rows.length, w = rows[0]?.length ?? 0
  if (at.x < 1 || at.y < 1 || at.x + d.w > w - 1 || at.y + d.h > h - 1) return { ok: false, reason: L(`${d.label} (${d.w}×${d.h}) ล้นขอบผัง`, `${d.label} (${d.w}×${d.h}) goes off the map`) }
  const tiles = propTiles({ kind, ...at })
  if (tiles.some(t => rows[t.y][t.x] === '#')) return { ok: false, reason: L('ทับกำแพง', 'Overlaps a wall') }
  if (kind === 'duck' && rows[at.y][at.x] !== 'w') return { ok: false, reason: L('เป็ดต้องอยู่บนบ่อน้ำ', 'The duck must be on a pond') }
  const taken = new Set(props.flatMap(p => propTiles(p)).map(t => `${t.x},${t.y}`))
  if (tiles.some(t => taken.has(`${t.x},${t.y}`))) return { ok: false, reason: L('ทับของชิ้นอื่น', 'Overlaps another item') }
  return { ok: true }
}

/** ชิ้นที่อยู่ตรงช่องนี้ (ใช้ตอนลบ) */
export function propAt(props: Prop[], at: Pos): Prop | undefined {
  return props.find(p => propTiles(p).some(t => t.x === at.x && t.y === at.y))
}

// ── เก็บ/อ่าน: 1 บรรทัด = "ชนิด,x,y" ──
export const serializeProp = (p: Prop): string => `${p.kind},${p.x},${p.y}`

/** อ่านแบบไม่เชื่อ — ชนิดไม่รู้จัก/ตัวเลขเสีย/ทับกัน ทิ้ง ไม่ให้ทั้งผังพัง */
export function parseProps(lines: string[], rows?: string[]): Prop[] {
  const out: Prop[] = []
  for (const line of lines) {
    const [kind, xs, ys] = (line ?? '').split(',').map(s => s.trim())
    const x = Number(xs), y = Number(ys)
    if (!propDef(kind) || !Number.isInteger(x) || !Number.isInteger(y)) continue
    const p = { kind, x, y }
    if (rows && !canPlaceProp(rows, out, kind, p).ok) continue
    out.push(p)
  }
  return out
}

/** ของในสวนของผังมาตรฐาน */
export const DEFAULT_PROPS: Prop[] = [
  { kind: 'waterfall', x: 29, y: 1 },
  { kind: 'bench', x: 31, y: 7 },
  { kind: 'bench', x: 35, y: 7 },
  { kind: 'fountain', x: 35, y: 9 },
  { kind: 'gardenlamp', x: 28, y: 7 },
  { kind: 'gardenlamp', x: 38, y: 11 },
  { kind: 'birdbath', x: 37, y: 9 },
  { kind: 'duck', x: 30, y: 9 },
  { kind: 'stones', x: 31, y: 5 },
  { kind: 'vending', x: 23, y: 1 },
]

// ── ที่นั่ง: เดินไปข้าง ๆ แล้วนั่งห้อยขาได้ (ม้านั่ง โซฟา โต๊ะปิกนิก) ──
export type SeatFace = 'down' | 'up' | 'left' | 'right'
export interface Seat {
  x: number; y: number; face: SeatFace; kind: string
  /** ระดับที่นั่งในช่อง (px จากขอบบน) */ sy: number
  /** อยู่หลังโต๊ะ — วาดตัวละครใต้ชิ้นของ */ behind: boolean
  /** ช่องที่นั่งเดินทับได้ (เก้าอี้บนพื้น) — ต้องเดินไปยืนบนช่องนั้นก่อนนั่ง · false = ที่นั่งขวางทาง (ม้านั่ง/โซฟา) ยืนข้าง ๆ แล้วนั่ง */
  walk: boolean
  /** เก้าอี้โต๊ะส่วนตัว — นั่งได้เฉพาะเจ้าของ (อีเมลตัวเล็ก) */
  owner?: string
}
/** ช่องที่นั่งได้ในแต่ละชิ้น (นับจากมุมซ้ายบน) + หันหน้าทางไหนตอนนั่ง */
const SEATS: Record<string, { dx: number; dy: number; face: SeatFace; sy: number; behind?: boolean }[]> = {
  bench: [{ dx: 0, dy: 0, face: 'down', sy: 19 }, { dx: 1, dy: 0, face: 'down', sy: 19 }],
  sofa: [{ dx: 0, dy: 0, face: 'down', sy: 20 }, { dx: 1, dy: 0, face: 'down', sy: 20 }, { dx: 2, dy: 0, face: 'down', sy: 20 }],
  picnic: [{ dx: 0, dy: 0, face: 'down', sy: 11, behind: true }, { dx: 2, dy: 0, face: 'down', sy: 11, behind: true }, { dx: 0, dy: 1, face: 'up', sy: 26 }, { dx: 2, dy: 1, face: 'up', sy: 26 }],
}
export const SEAT_KINDS = Object.keys(SEATS)

export function seatsOf(props: Prop[]): Seat[] {
  const out: Seat[] = []
  for (const p of props) for (const s of SEATS[p.kind] ?? []) out.push({ x: p.x + s.dx, y: p.y + s.dy, face: s.face, kind: p.kind, sy: s.sy, behind: !!s.behind, walk: false })
  return out
}
export const seatAt = (seats: Seat[], x: number, y: number): Seat | null => seats.find(s => s.x === x && s.y === y) ?? null

/** ช่องที่ต้องยืนก่อนนั่ง — ด้านหน้าที่นั่งก่อน (นั่งหันลง = ยืนข้างล่าง) แล้วค่อยข้าง ๆ */
export function seatApproach(walkable: (x: number, y: number) => boolean, s: Seat): { x: number; y: number } | null {
  if (s.walk) return walkable(s.x, s.y) ? { x: s.x, y: s.y } : null
  const front = s.face === 'down' ? [0, 1] : s.face === 'up' ? [0, -1] : s.face === 'left' ? [-1, 0] : [1, 0]
  const order = [front, [-1, 0], [1, 0], [-front[0], -front[1]]]
  for (const [dx, dy] of order) if (walkable(s.x + dx, s.y + dy)) return { x: s.x + dx, y: s.y + dy }
  return null
}
/** อยู่ติดที่นั่งไหม (4 ทิศ) */
export const nextToSeat = (p: { x: number; y: number }, s: Seat): boolean => Math.abs(p.x - s.x) + Math.abs(p.y - s.y) === 1
/** นั่งได้จากตรงที่ยืนอยู่ไหม — เก้าอี้บนพื้นต้องยืนบนช่องนั้น · ม้านั่ง/โซฟาต้องยืนติด */
export const canSitFrom = (p: { x: number; y: number }, s: Seat): boolean => (s.walk ? p.x === s.x && p.y === s.y : nextToSeat(p, s))
