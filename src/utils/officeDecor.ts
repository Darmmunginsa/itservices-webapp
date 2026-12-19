// ตกแต่งโต๊ะของตัวเองในออฟฟิศ 2D
//
// แต่ละคน "วางโต๊ะของตัวเอง" ขนาด 3×3 ช่อง ตรงไหนก็ได้บนพื้นโซนทำงาน/ห้องโฟกัส เลือกแบบโต๊ะ + ทิศได้
// (โต๊ะที่อยู่ในผังเดิม = โต๊ะส่วนกลาง hot desk ใช้ร่วมกัน ไม่มีเจ้าของ)
// ตัวโต๊ะ (6 ช่อง) ขวางทางเดิน แถวที่นั่ง (3 ช่อง) เดินเข้าไปนั่งได้ · วางที่ปิดทางเดินไม่ได้
// ของแต่งรอบโต๊ะเป็นของประดับ — เดินผ่านได้ ไม่ขวางทาง
// เก็บ 1 แถว/คน ใน HD_OfficeDecor (JSON) — โหลดทั้งทีมทีเดียว ทีมไม่กี่สิบคนเบามาก

import { L } from '../i18n/labels'
import { tileAt, isWalkable, type OfficeMap, type Pos } from './officeMap'

/** รัศมีจากกลางโต๊ะ = โต๊ะ 3×3 + รอบโต๊ะอีก 2 ช่อง (พื้นที่ 7×7) */
export const DECOR_RADIUS = 3
export const MAX_ITEMS = 24

export type Surface = 'desk' | 'floor'
export type Rot = 0 | 90 | 180 | 270

export interface DecorDef { kind: string; label: string; surface: Surface; group: string }

// แคตตาล็อก — surface บอกว่าวางได้ที่ไหน: desk = บนโต๊ะ(ของตัวเอง) · floor = พื้นรอบโต๊ะ
export const CATALOG: DecorDef[] = [
  { kind: 'mug',        get label() { return L('แก้วกาแฟ', 'Coffee mug') },      surface: 'desk',  group: 'บนโต๊ะ' },
  { kind: 'laptop',     get label() { return L('โน้ตบุ๊ก', 'Laptop') },       surface: 'desk',  group: 'บนโต๊ะ' },
  { kind: 'dualscreen', get label() { return L('จอคู่', 'Dual monitors') },          surface: 'desk',  group: 'บนโต๊ะ' },
  { kind: 'lamp',       get label() { return L('โคมไฟตั้งโต๊ะ', 'Desk lamp') },   surface: 'desk',  group: 'บนโต๊ะ' },
  { kind: 'photo',      get label() { return L('กรอบรูป', 'Photo frame') },        surface: 'desk',  group: 'บนโต๊ะ' },
  { kind: 'books',      get label() { return L('กองหนังสือ', 'Book stack') },     surface: 'desk',  group: 'บนโต๊ะ' },
  { kind: 'cactus',     get label() { return L('กระบองเพชร', 'Cactus') },     surface: 'desk',  group: 'บนโต๊ะ' },
  { kind: 'headphones', get label() { return L('หูฟัง', 'Headphones') },          surface: 'desk',  group: 'บนโต๊ะ' },
  { kind: 'trophy',     get label() { return L('ถ้วยรางวัล', 'Trophy') },     surface: 'desk',  group: 'บนโต๊ะ' },
  { kind: 'duck',       get label() { return L('เป็ดยาง (debug)', 'Rubber duck (debug)') }, surface: 'desk', group: 'บนโต๊ะ' },
  { kind: 'sticky',     get label() { return L('โพสต์อิท', 'Sticky notes') },       surface: 'desk',  group: 'บนโต๊ะ' },
  { kind: 'globe',      get label() { return L('ลูกโลก', 'Globe') },         surface: 'desk',  group: 'บนโต๊ะ' },
  { kind: 'monstera',   get label() { return L('ต้นมอนสเตอร่า', 'Monstera') },  surface: 'floor', group: 'ต้นไม้' },
  { kind: 'fern',       get label() { return L('เฟิร์น', 'Fern') },          surface: 'floor', group: 'ต้นไม้' },
  { kind: 'snake',      get label() { return L('ลิ้นมังกร', 'Snake plant') },       surface: 'floor', group: 'ต้นไม้' },
  { kind: 'bookshelf',  get label() { return L('ชั้นหนังสือ', 'Bookshelf') },     surface: 'floor', group: 'เฟอร์นิเจอร์' },
  { kind: 'rug',        get label() { return L('พรมกลม', 'Round rug') },         surface: 'floor', group: 'เฟอร์นิเจอร์' },
  { kind: 'guestchair', get label() { return L('เก้าอี้รับแขก', 'Guest chair') },  surface: 'floor', group: 'เฟอร์นิเจอร์' },
  { kind: 'beanbag',    get label() { return L('บีนแบ็ก', 'Beanbag') },        surface: 'floor', group: 'เฟอร์นิเจอร์' },
  { kind: 'floorlamp',  get label() { return L('โคมไฟตั้งพื้น', 'Floor lamp') },   surface: 'floor', group: 'เฟอร์นิเจอร์' },
  { kind: 'fridge',     get label() { return L('ตู้เย็นมินิ', 'Mini fridge') },     surface: 'floor', group: 'เฟอร์นิเจอร์' },
  { kind: 'aquarium',   get label() { return L('ตู้ปลา', 'Aquarium') },         surface: 'floor', group: 'ของเล่น' },
  { kind: 'guitar',     get label() { return L('กีตาร์', 'Guitar') },         surface: 'floor', group: 'ของเล่น' },
  { kind: 'cat',        get label() { return L('แมวนอนขด', 'Sleeping cat') },       surface: 'floor', group: 'ของเล่น' },
  { kind: 'arcade',     get label() { return L('ตู้เกม', 'Arcade machine') },          surface: 'floor', group: 'ของเล่น' },
  { kind: 'bike',       get label() { return L('จักรยาน', 'Bicycle') },        surface: 'floor', group: 'ของเล่น' },
]
const DEF = new Map(CATALOG.map(d => [d.kind, d]))
export const defOf = (kind: string): DecorDef | undefined => DEF.get(kind)

export interface DecorItem { id: string; kind: string; x: number; y: number; rot: Rot; flip: boolean }

// ── แบบโต๊ะ ──
export interface DeskStyle { style: string; label: string; hint: string }
export const DESK_STYLES: DeskStyle[] = [
  { style: 'classic',   get label() { return L('ไม้คลาสสิก', 'Classic wood') },     get hint() { return L('โต๊ะไม้อบอุ่น เก้าอี้สำนักงาน', 'Warm wood desk, office chair') } },
  { style: 'white',     get label() { return L('มินิมอลขาว', 'Minimal white') },      get hint() { return L('ท็อปขาว ขาเหล็กบาง จอ all-in-one', 'White top, slim steel legs, all-in-one') } },
  { style: 'standing',  get label() { return L('โต๊ะยืน', 'Standing desk') },         get hint() { return L('ปรับระดับไฟฟ้า มีแผ่นรองยืน', 'Electric height, standing mat') } },
  { style: 'gaming',    get label() { return L('เกมมิ่ง RGB', 'RGB gaming') },      get hint() { return L('ไฟ RGB วิ่ง จอโค้ง เก้าอี้เกมมิ่ง', 'RGB lights, curved screen, gaming chair') } },
  { style: 'executive', get label() { return L('ผู้บริหาร', 'Executive') },        get hint() { return L('ไม้มะฮอกกานีเข้ม เก้าอี้หนัง โคมเขียว', 'Dark mahogany, leather chair, green lamp') } },
  { style: 'lshape',    get label() { return L('ตัว L', 'L-shaped') },           get hint() { return L('โต๊ะเข้ามุม จอสองจอ', 'Corner desk, two monitors') } },
  { style: 'glass',     get label() { return L('กระจก', 'Glass') },           get hint() { return L('ท็อปกระจกใส ขาโครเมียม', 'Clear glass top, chrome legs') } },
  { style: 'drafting',  get label() { return L('โต๊ะเขียนแบบ', 'Drafting table') },     get hint() { return L('ท็อปเอียง กระดาษแบบ เก้าอี้สูง', 'Tilted top, blueprints, tall stool') } },
  { style: 'cafe',      get label() { return L('โต๊ะกลมคาเฟ่', 'Café table') },     get hint() { return L('แนวฟรีแลนซ์ โน้ตบุ๊ก + กาแฟ', 'Freelancer vibe, laptop + coffee') } },
]
const STYLE_SET = new Set(DESK_STYLES.map(d => d.style))

export interface Desk extends Pos { style: string; rot: Rot }

// ── สัตว์เลี้ยง: หมา กระต่าย อย่างละตัว · follow = วิ่งตามเจ้าของ · ไม่ตาม/เจ้าของออฟไลน์ = นอนที่โต๊ะ ──
export type PetKind = 'dog' | 'cat' | 'rabbit'
export interface Pet { kind: PetKind; follow: boolean }
export const PET_KINDS: { kind: PetKind; label: string }[] = [
  // แมวเอาออกจากตัวเลือกแล้ว (เคยเลือกไว้ = ไม่แสดง) — โค้ดโมเดลยังเก็บไว้
  { kind: 'dog', get label() { return L('หมา', 'Dog') } }, { kind: 'rabbit', get label() { return L('กระต่าย', 'Rabbit') } },
]
const PET_SET = new Set<string>(PET_KINDS.map(p => p.kind))

export interface MyDecor { desk: Desk | null; items: DecorItem[]; pets?: Pet[] }
export const emptyDecor = (): MyDecor => ({ desk: null, items: [], pets: [] })
export const petsOf = (d: MyDecor): Pet[] => d.pets ?? []
/** มี/ไม่มีสัตว์ชนิดนี้ (เพิ่มใหม่ = วิ่งตามเป็นค่าเริ่มต้น) */
export const togglePet = (d: MyDecor, kind: PetKind): MyDecor => {
  const has = petsOf(d).some(p => p.kind === kind)
  return { ...d, pets: has ? petsOf(d).filter(p => p.kind !== kind) : [...petsOf(d), { kind, follow: true }] }
}
export const togglePetFollow = (d: MyDecor, kind: PetKind): MyDecor =>
  ({ ...d, pets: petsOf(d).map(p => (p.kind === kind ? { ...p, follow: !p.follow } : p)) })
/** ที่นอนของสัตว์ข้างโต๊ะ (ข้างเก้าอี้ซ้าย/ขวา + หลังเก้าอี้) ตามทิศโต๊ะ */
export function petHomes(d: Desk): Pos[] {
  return [[-1, 1], [1, 1], [0, 2]].map(([dx, dy]) => world(d, dx, dy))
}

/** อ่าน JSON จาก SharePoint แบบไม่เชื่อ — ของเสีย/ชนิดที่ไม่รู้จักทิ้ง ไม่ให้ทั้งแผนที่พัง */
export function parseDecor(raw?: string): MyDecor {
  try {
    const j = JSON.parse(raw || '{}') as { desk?: unknown; items?: unknown }
    const jd = j.desk as Partial<Desk> | undefined
    const desk: Desk | null = jd && typeof jd === 'object' && Number.isInteger(jd.x) && Number.isInteger(jd.y)
      ? {
          x: jd.x!, y: jd.y!,
          style: typeof jd.style === 'string' && STYLE_SET.has(jd.style) ? jd.style : 'classic',
          rot: ([0, 90, 180, 270] as const).includes(jd.rot as Rot) ? jd.rot as Rot : 0,
        }
      : null
    const items: DecorItem[] = Array.isArray(j.items) ? (j.items as Partial<DecorItem>[])
      .filter(i => i && typeof i.kind === 'string' && DEF.has(i.kind) && Number.isInteger(i.x) && Number.isInteger(i.y))
      .slice(0, MAX_ITEMS)
      .map((i, n) => ({
        id: typeof i.id === 'string' && i.id ? i.id : `i${n}`,
        kind: i.kind!, x: i.x!, y: i.y!,
        rot: ([0, 90, 180, 270] as const).includes(i.rot as Rot) ? i.rot as Rot : 0,
        flip: !!i.flip,
      })) : []
    const pets: Pet[] = Array.isArray((j as { pets?: unknown }).pets)
      ? ((j as { pets: Partial<Pet>[] }).pets).filter(p => p && PET_SET.has(p.kind as string))
          .filter((p, i, a) => a.findIndex(q => q.kind === p.kind) === i)
          .map(p => ({ kind: p.kind as PetKind, follow: p.follow !== false }))
      : []
    return { desk, items, pets }
  } catch { return emptyDecor() }
}

export const serializeDecor = (d: MyDecor): string => JSON.stringify(d)

export interface OthersDecor { email: string; name: string; decor: MyDecor }

const dist = (a: Pos, b: Pos) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y))
const k = (p: Pos) => `${p.x},${p.y}`

export type PlaceCheck = { ok: true } | { ok: false; reason: string }

// ── รูปทรงของโต๊ะ 3×3 ──
// พิกัดในโต๊ะ (dx,dy) -1..1 ก่อนหมุน: แถวบน dy=-1 + แถวกลาง dy=0 = ตัวโต๊ะ (เดินผ่านไม่ได้)
// แถวล่าง dy=1 = ที่นั่ง (เดินเข้าไปนั่งได้) · หมุนทั้งชุดรอบช่องกลางตามทิศของโต๊ะ
const ROT = (dx: number, dy: number, rot: Rot): [number, number] =>
  rot === 90 ? [-dy, dx] : rot === 180 ? [-dx, -dy] : rot === 270 ? [dy, -dx] : [dx, dy]
const world = (d: Pos & { rot: Rot }, dx: number, dy: number): Pos => {
  const [x, y] = ROT(dx, dy, d.rot)
  return { x: d.x + x, y: d.y + y }
}

/** ทั้ง 9 ช่องที่โต๊ะกิน */
export function deskFootprint(d: Pos): Pos[] {
  const out: Pos[] = []
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) out.push({ x: d.x + dx, y: d.y + dy })
  return out
}

/** 6 ช่องที่เป็นตัวโต๊ะ (ขวางทาง) — ไม่รวมแถวที่นั่ง */
export function deskSurface(d: Pos & { rot: Rot }): Pos[] {
  const out: Pos[] = []
  for (const dy of [-1, 0]) for (const dx of [-1, 0, 1]) out.push(world(d, dx, dy))
  return out
}

/** จุดวางของบนโต๊ะ 4 จุด = มุมโต๊ะ (จอกลางแถวบน กับคีย์บอร์ดกลางโต๊ะ เป็นของโต๊ะอยู่แล้ว) */
export const DESK_ITEM_SLOTS = 4
export function deskItemSlots(d: Pos & { rot: Rot }): Pos[] {
  return [[-1, -1], [1, -1], [-1, 0], [1, 0]].map(([dx, dy]) => world(d, dx, dy))
}

/** ช่องที่ขวางทางเดินจากโต๊ะของทุกคน — ใช้สร้างแผนที่สำหรับเดิน */
export function blockedTiles(desks: (Desk | null | undefined)[]): Set<string> {
  const s = new Set<string>()
  for (const d of desks) if (d) for (const p of deskSurface(d)) s.add(k(p))
  return s
}

/** แผนที่สำหรับเดิน: ช่องที่เป็นตัวโต๊ะส่วนตัวกลายเป็น X (เดินไม่ได้) — แผนที่ที่วาดยังใช้ของเดิม */
export function walkableRows(rows: string[], blocked: Set<string>): string[] {
  if (!blocked.size) return rows
  return rows.map((r, y) => r.split('').map((ch, x) => (blocked.has(`${x},${y}`) ? 'X' : ch)).join(''))
}

/** นับกลุ่มพื้นที่เดินได้ที่ต่อถึงกัน — วางโต๊ะแล้วจำนวนเพิ่ม = ไปปิดทางจนบางส่วนเดินไปไม่ถึง */
function walkComponents(m: OfficeMap, blocked: Set<string>): number {
  const seen = new Set<string>()
  let n = 0
  for (let y = 0; y < m.height; y++) for (let x = 0; x < m.width; x++) {
    const key0 = `${x},${y}`
    if (seen.has(key0) || blocked.has(key0) || !isWalkable(m, x, y)) continue
    n++
    const q: Pos[] = [{ x, y }]
    seen.add(key0)
    while (q.length) {
      const c = q.shift()!
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = c.x + dx, ny = c.y + dy, nk = `${nx},${ny}`
        if (seen.has(nk) || blocked.has(nk) || !isWalkable(m, nx, ny)) continue
        seen.add(nk); q.push({ x: nx, y: ny })
      }
    }
  }
  return n
}

/** พื้นที่วางโต๊ะส่วนตัวได้: โซนโต๊ะทำงาน (.) และห้องโฟกัส (F) — ไม่วางกลางห้องประชุม/มุมกาแฟ/ทางออก */
const DESK_FLOORS = new Set(['.', 'F'])
/** ระยะห่างกึ่งกลางโต๊ะขั้นต่ำ = โต๊ะ 3 ช่อง + เว้นทางเดิน 1 ช่อง */
export const DESK_GAP = 4

/** วางโต๊ะของฉันโดยให้ช่องกลางอยู่ที่ at ได้ไหม (ทิศ = ทิศโต๊ะปัจจุบัน หรือ rot ที่ส่งมา) */
export function canPlaceDesk(m: OfficeMap, mine: MyDecor, others: OthersDecor[], at: Pos, rot: Rot = mine.desk?.rot ?? 0): PlaceCheck {
  const zone = tileAt(m, at.x, at.y)
  const fp = deskFootprint(at)
  if (!DESK_FLOORS.has(zone) || fp.some(p => tileAt(m, p.x, p.y) !== zone)) {
    return { ok: false, reason: L('โต๊ะกิน 3×3 ช่อง — ทั้ง 9 ช่องต้องอยู่บนพื้นโซนเดียวกัน (โซนโต๊ะทำงาน หรือห้องโฟกัส) ไม่ทับกำแพง/เฟอร์นิเจอร์', 'A desk takes 3×3 tiles — all 9 must be on one floor zone (work area or focus room), not over walls/furniture') }
  }
  if (others.some(o => o.decor.desk && dist(o.decor.desk, at) < DESK_GAP)) return { ok: false, reason: L('ชิดโต๊ะคนอื่นเกินไป — ต้องเว้นทางเดินอย่างน้อย 1 ช่อง', 'Too close to another desk — leave at least 1 tile of walkway') }
  const fpSet = new Set(fp.map(k))
  if (others.some(o => o.decor.items.some(i => fpSet.has(k(i))))) return { ok: false, reason: L('ทับของแต่งของคนอื่น', 'Overlaps someone else\'s decor') }
  if (mine.items.some(i => defOf(i.kind)?.surface === 'floor' && fpSet.has(k(i)))) return { ok: false, reason: L('มีของแต่งของคุณวางอยู่ตรงนั้น — ย้ายออกก่อน', 'Your decor is there — move it first') }
  // ห้ามปิดทาง: นับพื้นที่ที่ต่อถึงกันก่อน/หลังวาง
  const before = blockedTiles(others.map(o => o.decor.desk))
  const after = new Set(before)
  for (const p of deskSurface({ ...at, rot })) after.add(k(p))
  if (walkComponents(m, after) > walkComponents(m, before)) return { ok: false, reason: L('วางตรงนี้จะปิดทางเดิน จนบางส่วนของออฟฟิศเดินไปไม่ถึง', 'This would block the walkway and cut off part of the office') }
  return { ok: true }
}

/** ช่องกลางที่วางโต๊ะได้ — ไฮไลต์ตอนเลือกที่วางโต๊ะ */
export function deskSpots(m: OfficeMap, mine: MyDecor, others: OthersDecor[]): Pos[] {
  const out: Pos[] = []
  for (let y = 1; y < m.height - 1; y++) for (let x = 1; x < m.width - 1; x++) if (canPlaceDesk(m, mine, others, { x, y }).ok) out.push({ x, y })
  return out
}

/** วางของชิ้นนี้ที่ช่องนี้ได้ไหม (มุมมองของฉัน) */
export function canPlace(m: OfficeMap, mine: MyDecor, others: OthersDecor[], kind: string, at: Pos, ignoreId?: string): PlaceCheck {
  const def = defOf(kind)
  if (!def) return { ok: false, reason: L('ไม่รู้จักของชิ้นนี้', 'Unknown item') }
  if (!mine.desk) return { ok: false, reason: L('วางโต๊ะก่อน แล้วค่อยแต่งรอบโต๊ะ', 'Place your desk first, then decorate around it') }
  if (dist(mine.desk, at) > DECOR_RADIUS) return { ok: false, reason: L(`วางได้เฉพาะรอบโต๊ะตัวเอง (${DECOR_RADIUS - 1} ช่องรอบโต๊ะ)`, `Only around your own desk (${DECOR_RADIUS - 1} tiles around it)`) }
  const here = mine.items.filter(i => i.id !== ignoreId && i.x === at.x && i.y === at.y)
  if (def.surface === 'desk') {
    if (!deskItemSlots(mine.desk).some(p => p.x === at.x && p.y === at.y)) return { ok: false, reason: L(`${def.label} วางได้ที่มุมโต๊ะของคุณ (${DESK_ITEM_SLOTS} จุด)`, `${def.label} goes on your desk corners (${DESK_ITEM_SLOTS} spots)`) }
    if (here.length) return { ok: false, reason: L('มุมโต๊ะนี้มีของอยู่แล้ว', 'This desk corner is already taken') }
  } else {
    if (deskFootprint(mine.desk).some(p => p.x === at.x && p.y === at.y)) return { ok: false, reason: L(`${def.label} วางบนพื้นรอบโต๊ะ ไม่ใช่บนโต๊ะ / ที่นั่ง`, `${def.label} goes on the floor around the desk, not on the desk/seat`) }
    if (!isWalkable(m, at.x, at.y)) return { ok: false, reason: L(`${def.label} ต้องวางบนพื้น`, `${def.label} must go on the floor`) }
    // อยู่โซนเดียวกับโต๊ะเท่านั้น — รัศมีเลยกำแพงไปถึงห้องประชุม/มุมกาแฟ ซึ่งเป็นพื้นที่ส่วนกลาง
    if (tileAt(m, at.x, at.y) !== tileAt(m, mine.desk.x, mine.desk.y)) return { ok: false, reason: L('วางได้เฉพาะในโซนเดียวกับโต๊ะ — ห้องประชุม/มุมกาแฟเป็นพื้นที่ส่วนกลาง', 'Only in the same zone as your desk — meeting room/coffee corner are shared') }
    if (here.length) return { ok: false, reason: L('ช่องนี้มีของอยู่แล้ว', 'This tile is already taken') }
  }
  if (others.some(o => o.decor.items.some(i => i.x === at.x && i.y === at.y))) return { ok: false, reason: L('ช่องนี้เป็นของแต่งของคนอื่น', 'This tile has someone else\'s decor') }
  if (others.some(o => o.decor.desk && deskFootprint(o.decor.desk).some(p => p.x === at.x && p.y === at.y))) return { ok: false, reason: L('โต๊ะของคนอื่น', 'Someone else\'s desk') }
  if (!ignoreId && mine.items.length >= MAX_ITEMS) return { ok: false, reason: L(`แต่งได้สูงสุด ${MAX_ITEMS} ชิ้น`, `Up to ${MAX_ITEMS} items`) }
  return { ok: true }
}

/** ช่องที่ของชิ้นนี้วางได้ — ใช้ไฮไลต์ตอนเลือกของ */
export function placeableTiles(m: OfficeMap, mine: MyDecor, others: OthersDecor[], kind: string): Pos[] {
  if (!mine.desk) return []
  const out: Pos[] = []
  for (let dy = -DECOR_RADIUS; dy <= DECOR_RADIUS; dy++) for (let dx = -DECOR_RADIUS; dx <= DECOR_RADIUS; dx++) {
    const p = { x: mine.desk.x + dx, y: mine.desk.y + dy }
    if (canPlace(m, mine, others, kind, p).ok) out.push(p)
  }
  return out
}

let seq = 0
export function placeItem(mine: MyDecor, kind: string, at: Pos): MyDecor {
  const id = `${Date.now().toString(36)}${(seq++).toString(36)}`
  return { ...mine, items: [...mine.items, { id, kind, x: at.x, y: at.y, rot: 0, flip: false }] }
}

export const rotateItem = (mine: MyDecor, id: string): MyDecor => ({
  ...mine, items: mine.items.map(i => (i.id === id ? { ...i, rot: ((i.rot + 90) % 360) as Rot } : i)),
})
export const flipItem = (mine: MyDecor, id: string): MyDecor => ({
  ...mine, items: mine.items.map(i => (i.id === id ? { ...i, flip: !i.flip } : i)),
})
export const removeItem = (mine: MyDecor, id: string): MyDecor => ({ ...mine, items: mine.items.filter(i => i.id !== id) })
export const moveItem = (mine: MyDecor, id: string, at: Pos): MyDecor => ({
  ...mine, items: mine.items.map(i => (i.id === id ? { ...i, x: at.x, y: at.y } : i)),
})

/** วาง / ย้ายโต๊ะ — ของแต่งเดิมย้ายตามโดยรักษาตำแหน่งสัมพัทธ์ ตัวที่ที่ใหม่วางไม่ได้ทิ้ง (บอกจำนวน) */
export function placeDesk(m: OfficeMap, mine: MyDecor, others: OthersDecor[], at: Pos, style?: string): { decor: MyDecor; dropped: number } | { error: string } {
  const c = canPlaceDesk(m, { ...mine, items: [] }, others, at)
  if (!c.ok) return { error: c.reason }
  const desk: Desk = { x: at.x, y: at.y, style: style ?? mine.desk?.style ?? 'classic', rot: mine.desk?.rot ?? 0 }
  if (!mine.desk) return { decor: { desk, items: [], pets: mine.pets }, dropped: 0 }
  const dx = at.x - mine.desk.x, dy = at.y - mine.desk.y
  let next: MyDecor = { desk, items: [], pets: mine.pets }
  let dropped = 0
  for (const i of mine.items) {
    const to = { x: i.x + dx, y: i.y + dy }
    if (canPlace(m, next, others, i.kind, to).ok) next = { ...next, items: [...next.items, { ...i, ...to }] }
    else dropped++
  }
  return { decor: next, dropped }
}

export const setDeskStyle = (mine: MyDecor, style: string): MyDecor =>
  mine.desk && STYLE_SET.has(style) ? { ...mine, desk: { ...mine.desk, style } } : mine

/**
 * หมุนโต๊ะ 90° — ของบนมุมโต๊ะหมุนตาม (ยังอยู่มุมเดิมของโต๊ะ) · ของวางพื้นอยู่ที่เดิม
 * ทิศใหม่อาจไปปิดทางเดิน (ตัวโต๊ะย้ายแถว) → ปฏิเสธพร้อมเหตุผล
 */
export function rotateDesk(m: OfficeMap, mine: MyDecor, others: OthersDecor[]): { decor: MyDecor } | { error: string } {
  if (!mine.desk) return { error: L('ยังไม่มีโต๊ะ', 'No desk yet') }
  const d = mine.desk
  const rot = ((d.rot + 90) % 360) as Rot
  const c = canPlaceDesk(m, { ...mine, items: mine.items.filter(i => !deskFootprint(d).some(p => p.x === i.x && p.y === i.y)) }, others, d, rot)
  if (!c.ok) return { error: c.reason }
  const turn = (p: Pos): Pos => { const [x, y] = ROT(p.x - d.x, p.y - d.y, 90); return { x: d.x + x, y: d.y + y } }
  const onDesk = (i: DecorItem) => defOf(i.kind)?.surface === 'desk'
  return { decor: { ...mine, desk: { ...d, rot }, items: mine.items.map(i => (onDesk(i) ? { ...i, ...turn(i) } : i)) } }
}
