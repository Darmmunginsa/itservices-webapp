import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { L } from '../../i18n/labels'
import { createPortal } from 'react-dom'
import { CornerUpLeft, Users, Keyboard, Mic, MicOff, PhoneOff, Headphones, Phone, Lock, MonitorUp, MonitorX, Maximize2, Map as MapIcon, Expand, PictureInPicture2 } from 'lucide-react'
import {
  parseMap, tileAt, zoneAt, step, spawnPoint, clampToMap, isOnline, chatVisible, sameZone, findPath, KEY_DIR, ZONE_LABEL, type Zone, type Pos, type Dir, isWalkable, type OfficeMap, isFurnitureTile,
} from '../../utils/officeMap'
import { ensureMyPresence, getPresence, savePresence, heartbeat, getChat, sendChat, CHAT_LIST, type PresenceRow, type ChatRow } from '../../services/office'
import { STATUS_META, type StatusType, type TeamStatusSlot } from '../../types/teamStatus'
import { unreadTitle, openPopout } from '../../utils/popout'
import { OfficeTile, OfficeDefs } from './OfficeTile'
import { useOfficeVoice } from '../../hooks/useOfficeVoice'
import { useOfficeDM, dmNotice } from '../../hooks/useOfficeDM'
import { OfficeDMPanel } from './OfficeDMPanel'
import { ScreenVideo } from './ScreenVideo'
import { NotifyMenu } from './NotifyMenu'
import { FocusMusicCard } from './FocusMusicCard'
import { ambient } from '../../services/ambientAudio'
import { loadMusicSettings, saveMusicSettings, effectiveVolume, loadGardenSettings, saveGardenSettings, soundFor, waterLevel, parseSound, serializeSound, type MusicSettings, type GardenSoundSettings } from '../../utils/focusMusic'
import { GardenSoundCard } from './GardenSoundCard'
import { useMotionPause } from '../../hooks/useMotionPause'
import { RobotSprite, RobotDock } from './RobotSprite'
import { GardenLife } from './GardenLife'
import { ChatAttachment, ChatComposer, ReplyQuote } from './ChatParts'
import { decodeMsg, previewText, snippet, type ChatReply } from '../../utils/chatMeta'
import { readersOf } from '../../utils/readState'
import { useReadReceipts } from '../../hooks/useReadReceipts'
import { sendWithFiles } from '../../services/chatSend'
import { MiniOffice, type MiniPerson } from './MiniOffice'
import type { Person3D, Item3D, Robot3D } from './Office3D'
// มุมมอง 3D โหลดเฉพาะตอนเปิด — คนใช้ 2D ไม่ต้องโหลด three.js
const Office3D = lazy(() => import('./Office3D'))
import { useDocPip, pipBlockReason, pipSupported, shrinkWindow, restoreWindow, type WinBox } from '../../hooks/useDocPip'
import { AvatarSprite } from './AvatarSprite'
import { AvatarEditor } from './AvatarEditor'
import { parseAvatar, serializeAvatar, facingFrom, displayName, type Avatar, type Facing } from '../../utils/officeAvatar'
import { getAllAvatars, saveMyAvatar } from '../../services/officeAvatar'
import { robotPlan, robotNow as robotStateAt, planMissions, parseCleanRequests, robotLabel, coffeeSpot, ROBOT_STEP_MS, robotLines, ROBOT_ROOM } from '../../utils/officeRobot'
import { getMySound, saveMySound } from '../../services/officeSound'
import { notifyNew } from '../../utils/officeAlerts'
import { DecorSprite } from './DecorSprite'
import { PropSprite } from './PropArt'
import { propBlocked, propDef, seatsOf, seatAt, seatApproach, nextToSeat, canSitFrom, type Prop, type Seat } from '../../utils/officeProps'
import { meetingSeats, deskSeats, guestSeats } from '../../utils/officeSeats'
import { placePets, type OwnerState } from '../../utils/officePets'
import { PetSprite } from './PetSprite'
import { DecorPanel } from './DecorPanel'
import { DeskSprite } from './DeskSprite'
import { useOfficeDecor } from '../../hooks/useOfficeDecor'
import { deskSpots, placeableTiles, blockedTiles, walkableRows, DECOR_RADIUS, defOf, petsOf, type MyDecor } from '../../utils/officeDecor'
import { totalUnread, voiceState, type DMRow } from '../../utils/officeDM'
import { NearbyTalkBar, type NearbyTalk } from './NearbyTalkBar'
import { playSoftChime } from '../../utils/softChime'
import { decodeRoom, encodeRoom, joinMuted, shareGroups, HEAR_RADIUS } from '../../utils/voiceProximity'

// ── ออฟฟิศ 2D แบบ Gather (เฟส A: poll SharePoint ทุก 3 วิ) ──
//
// ตัวเองเดินลื่น (ขยับทันที) · คนอื่น tween ไปตำแหน่งใหม่ภายใน ~2.5 วิ ให้ดูเหมือนเดิน ไม่วาร์ป
// เข้าโซน → แจ้ง onZoneChange ให้หน้าแม่ตั้งสถานะ · แชท 2 แท็บ: ทั้งออฟฟิศ / ห้องที่ยืนอยู่

const TILE = 36

// แผนที่สำหรับเดิน — คำนวณใหม่เฉพาะเมื่อผังหรือชุดโต๊ะเปลี่ยน (cache ค่าล่าสุดค่าเดียว)
// ไม่ใช้ useMemo: React compiler ไม่ยอมให้ memo ที่อ่าน map.rows แต่ deps เป็น string ที่คำนวณต่อ render
// เก็บหลายค่า (เรียก 2 แบบต่อ render: กันเฉพาะสิ่งของ / กันสิ่งของ+โต๊ะ) — ค่าเดียวจะสลับกันทับจนไม่เคยตรง
const _walkCache = new Map<string, { rows: string[]; map: OfficeMap }>()
function walkMapFor(rows: string[], key: string): OfficeMap {
  const hit = _walkCache.get(key)
  if (hit && hit.rows === rows) return hit.map
  const m = parseMap(walkableRows(rows, new Set(key ? key.split(';') : [])))
  if (_walkCache.size > 8) _walkCache.clear()
  _walkCache.set(key, { rows, map: m })
  return m
}
const POLL_MS = 3000
const FLUSH_MS = 1500
const HEARTBEAT_MS = 30_000

export interface OfficeMember {
  email: string
  name: string
  profileId: number
  photoFile?: string
  slot: TeamStatusSlot | null
}

interface Props {
  mapRows: string[]
  members: OfficeMember[]
  meEmail: string
  meName: string
  onZoneChange: (zone: Zone) => void
  onError: (msg: string) => void
  /** ข้อความแจ้งผลสำเร็จ (เช่น บันทึกการตกแต่งแล้ว) — ไม่ส่งมา = ใช้ช่องเดียวกับ onError */
  onInfo?: (msg: string) => void
  /** สิ่งของชิ้นใหญ่บนผัง (น้ำตก ศาลา ...) */
  mapProps?: Prop[]
}

const ZONE_CHAR: Record<Zone, string> = { desk: '.', meeting: 'M', focus: 'F', cafe: 'C', site: 'S', garden: 'g' }

function hashIndex(s: string): number {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return Math.abs(h)
}

const fmtClock = (iso: string) => {
  const d = new Date(iso)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** ป้ายชื่อเหนือหัว + จุดสีสถานะ (แบบ Gather) */
function NameTag({ name, color, mine = false }: { name: string; color: string; mine?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-0.5 text-[9px] leading-tight px-1 py-px rounded whitespace-nowrap shadow-sm ${mine ? 'bg-primary-600 text-white' : 'bg-white/90 dark:bg-gray-900/90 text-gray-700 dark:text-gray-200'}`}>
      <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: color }} />
      {name}
    </span>
  )
}

export function Office2D({ mapRows, members, meEmail, meName, onZoneChange, onError, onInfo, mapProps = [] }: Props) {
  const map = useMemo(() => parseMap(mapRows), [mapRows])
  const me = meEmail.toLowerCase()
  const [rowId, setRowId] = useState<number | null>(null)
  const [pos, setPos] = useState<Pos | null>(null)
  const [others, setOthers] = useState<PresenceRow[]>([])
  const [chat, setChat] = useState<ChatRow[]>([])
  const [tab, setTab] = useState<'all' | Zone | 'dm'>('all')
  const [dmWith, setDmWith] = useState<string | null>(null)
  const [reply, setReply] = useState<ChatReply | null>(null)
  const [sending, setSending] = useState(false)
  const [focused, setFocused] = useState(false)
  const [now, setNow] = useState(() => new Date())
  // แชทใหม่ตอนไม่ได้มองหน้าต่าง — นับขึ้นชื่อแท็บ "(3) …" และเด้ง Notification ถ้าอนุญาต
  const [unread, setUnread] = useState(0)
  const seenMaxId = useRef<number | null>(null)
  const baseTitle = useRef(document.title)
  const dirty = useRef(false)
  const posRef = useRef<Pos | null>(null)
  // ── ตัวละคร (แบบ Gather): หันตามทางเดิน · เดินอยู่ = แกว่งแขนขา ──
  const [myFace, setMyFace] = useState<Facing>('down')
  const [meMoving, setMeMoving] = useState(false)
  const stillTimer = useRef<number | undefined>(undefined)
  const markMoved = useCallback((from: Pos | null, to: Pos) => {
    if (from) setMyFace(f => facingFrom(from, to, f))
    setMeMoving(true)
    window.clearTimeout(stillTimer.current)
    stillTimer.current = window.setTimeout(() => setMeMoving(false), 320)
  }, [setMyFace])
  // ── นั่งห้อยขา: ตำแหน่งจริงยังเป็นช่องที่ยืนข้าง ๆ (โซน/เสียงคิดจากช่องนั้น) · ตัวละครไปโผล่บนที่นั่ง ──
  const [seat, setSeat] = useState<Seat | null>(null)
  const seatRef = useRef<Seat | null>(null)
  const pendingSit = useRef<Seat | null>(null)
  // ให้อาหารนก (ในสวน) — ส่งไปพร้อมตำแหน่ง ให้คนอื่นเห็นเมล็ดกับนกมารุมด้วย · ขยับตัว = เลิกให้ (นกแยกย้าย)
  const [feeding, setFeeding] = useState(false)
  const feedRef = useRef(false)
  const shareRef = useRef(false)
  const setFeed = useCallback((on: boolean) => {
    if (feedRef.current === on) return
    feedRef.current = on; setFeeding(on); dirty.current = true
  }, [setFeeding])
  const sitDown = useCallback((s: Seat | null) => {
    if ((seatRef.current?.x ?? -1) === (s?.x ?? -1) && (seatRef.current?.y ?? -1) === (s?.y ?? -1)) return
    seatRef.current = s; setSeat(s); dirty.current = true
  }, [])
  const prevOthers = useRef(new Map<string, Pos>())
  const [motion, setMotion] = useState<Record<string, { face: Facing; until: number }>>({})
  const [avatars, setAvatars] = useState<Map<string, string>>(() => new Map())
  const [dressing, setDressing] = useState(false)
  const [savingAvatar, setSavingAvatar] = useState(false)
  // แผนที่สำหรับเดิน = ผังออฟฟิศ + ตัวโต๊ะส่วนตัว 3×3 ที่ขวางทาง (อัปเดตเมื่อโหลดโต๊ะของทีม)
  const walkRef = useRef<OfficeMap>(map)
  // ไมค์เปิดอยู่ไหม — ฝากไปกับตำแหน่ง (ช่อง Room = "desk:mic") ให้คนอื่นรู้ว่าต่อสายได้
  const micRef = useRef(false)
  const mutedRef = useRef(false)
  const zoneRef = useRef<Zone | null>(null)
  const boardRef = useRef<HTMLDivElement>(null)
  useMotionPause(boardRef)
  // ── ย่อ/ขยายแผนที่: 'fit' = ย่อให้เห็นทั้งออฟฟิศในกรอบ · ตัวเลข = เท่า (จำไว้ในเครื่อง) ──
  const [zoomPref, setZoomPref] = useState<'fit' | number>(() => {
    try { const v = localStorage.getItem('hd-office-zoom'); return v === null || v === 'fit' ? 'fit' : Math.min(1.5, Math.max(0.4, Number(v) || 1)) } catch { return 'fit' }
  })
  // มุมมอง 3D (เฟส 1) — จำไว้ในเครื่อง
  // หน้าต่างลอยใน HUD = iframe ใช้เธรดเดียวกับหน้าหลัก → 3D หนักจนทั้งหน้าค้าง จึงไม่เปิด 3D ในนั้น
  const inFrame = window.self !== window.top
  const [view3d, setView3d] = useState(() => { if (inFrame) return false; try { return localStorage.getItem('hd-office-3d') === '1' } catch { return false } })
  const pick3d = (on: boolean) => {
    try { localStorage.setItem('hd-office-3d', on ? '1' : '0') } catch { /* แค่ไม่จำ */ }
    if (on && inFrame) {
      // เปิด 3D ในหน้าต่างแยกของตัวเองแทน
      if (!openPopout('/team-status')) onError(L('เบราว์เซอร์บล็อกหน้าต่างใหม่ — อนุญาต pop-up ให้เว็บนี้แล้วกดอีกครั้ง', 'The browser blocked the new window — allow pop-ups for this site and try again'))
      return
    }
    setView3d(on)
  }
  const pickZoom = (z: 'fit' | number) => { setZoomPref(z); try { localStorage.setItem('hd-office-zoom', String(z)) } catch { /* แค่ไม่จำ */ } }
  const [boardBox, setBoardBox] = useState({ w: 0, h: 0 })
  useEffect(() => {
    const el = boardRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => setBoardBox({ w: el.clientWidth, h: Math.round(window.innerHeight * 0.7) }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const chatEndRef = useRef<HTMLDivElement>(null)
  const meRef = useRef<HTMLDivElement>(null)
  const errored = useRef(false)

  // callback จากหน้าแม่เก็บใน ref — หน้าแม่สร้าง arrow ใหม่ทุก render (นาฬิกาเดินทุก 20 วิ)
  // ถ้าเอาไปเป็น deps effect "เข้าออฟฟิศ" จะรันซ้ำแล้วดึงตำแหน่งกลับจุดเดิมกลางทางเดิน
  const cb = useRef({ onZoneChange, onError })
  useEffect(() => { cb.current = { onZoneChange, onError } }, [onZoneChange, onError])
  // โหลดตัวละครทุกคน (และรีเฟรชทุก 1 นาที เผื่อเพื่อนเพิ่งแต่งตัวใหม่) · ยังไม่มีคอลัมน์ Avatar = ใช้ตัวละครเริ่มต้นจากอีเมล
  useEffect(() => {
    let alive = true
    const load = () => getAllAvatars().then(m0 => { if (alive) setAvatars(m0) }).catch(() => { /* ยังไม่มีคอลัมน์ */ })
    load()
    const t = window.setInterval(load, 60_000)
    return () => { alive = false; window.clearInterval(t) }
  }, [])
  const avatarOf = (email: string): Avatar => parseAvatar(avatars.get(email), email)
  const myAvatar = avatarOf(me)
  /** ชื่อที่โชว์ของใครก็ได้ — ชื่อเล่นที่ตั้งไว้ หรือชื่อแรกของชื่อจริง */
  const nickOf = (email: string, realName: string) => displayName(avatarOf(email.toLowerCase()), realName)
  const fail = useCallback((msg: string) => {
    // บอกครั้งเดียว — poll ทุก 3 วิ ถ้าลิสต์ยังไม่ได้สร้างจะเด้งไม่หยุด
    if (errored.current) return
    errored.current = true
    cb.current.onError(msg)
  }, [])
  const enterZone = useCallback((z: Zone) => {
    if (z === zoneRef.current) return
    zoneRef.current = z
    cb.current.onZoneChange(z)
  }, [])

  // เข้าออฟฟิศ: หาแถวของฉัน (ไม่มีก็สร้างที่จุดเกิด) — จุดเกิดกระจายตามอีเมล ไม่ทับกัน
  useEffect(() => {
    if (!meEmail) return
    const spawn = spawnPoint(map, hashIndex(me))
    ensureMyPresence(meEmail, meName, spawn)
      .then(r => {
        const p = clampToMap(map, { x: r.X, y: r.Y }, hashIndex(me))
        posRef.current = p
        setRowId(r.id); setPos(p)
        zoneRef.current = zoneAt(map, p.x, p.y)
      })
      .catch(() => fail(L('เข้าออฟฟิศไม่ได้ — ตรวจว่ามี list HD_OfficePresence แล้ว (ดู docs/Team-Status.md)', 'Can\'t enter the office — check the HD_OfficePresence list exists (see docs/Team-Status.md)')))
  }, [map, me, meEmail, meName, fail])

  // poll ตำแหน่งคนอื่น + แชท
  useEffect(() => {
    let alive = true
    const tick = () => {
      Promise.all([getPresence().catch(() => null), getChat().catch(() => null)]).then(([p, c]) => {
        if (!alive) return
        setNow(new Date())
        if (p) {
          const list = p.filter(r => (r.UserEmail ?? '').toLowerCase() !== me)
          // ใครขยับ → หันตามทาง + เดินอยู่ช่วงที่ตัวเลื่อน (2.4 วิ)
          const t = Date.now(), moved: Record<string, { from: Pos; to: Pos }> = {}
          for (const r of list) {
            const e = (r.UserEmail ?? '').toLowerCase(), old = prevOthers.current.get(e)
            if (old && (old.x !== r.X || old.y !== r.Y)) moved[e] = { from: old, to: { x: r.X, y: r.Y } }
          }
          prevOthers.current = new Map(list.map(r => [(r.UserEmail ?? '').toLowerCase(), { x: r.X, y: r.Y }]))
          if (Object.keys(moved).length) setMotion(m0 => {
            const n = { ...m0 }
            for (const [e, mv] of Object.entries(moved)) n[e] = { face: facingFrom(mv.from, mv.to, m0[e]?.face), until: t + 2400 }
            return n
          })
          setOthers(list)
        }
        if (c) {
          const list = c.slice().reverse()
          setChat(list)
          // รอบแรกแค่จำ id ล่าสุด — ไม่นับของเก่าเป็น "ใหม่"
          const maxId = list.reduce((m, r) => Math.max(m, r.id), 0)
          if (seenMaxId.current == null) seenMaxId.current = maxId
          else if (maxId > seenMaxId.current) {
            const fresh = list.filter(r => r.id > seenMaxId.current! && (r.UserEmail ?? '').toLowerCase() !== me && (r.Room ?? '') !== ROBOT_ROOM)
            seenMaxId.current = maxId
            if (fresh.length && (document.hidden || !document.hasFocus())) {
              setUnread(u => u + fresh.length)
              const last = fresh[fresh.length - 1]
              notifyNew(L(`${last.UserName} · ${last.Room ? 'ห้อง' : 'ทั้งออฟฟิศ'}`, `${last.UserName} · ${last.Room ? 'Room' : 'Whole office'}`), previewText(last.Message || last.Title), 'hd-office-chat')
            }
          }
        }
        if (!p) fail(L('อ่านตำแหน่งทีมไม่ได้ — ตรวจว่ามี list HD_OfficePresence', 'Can\'t read team positions — check the HD_OfficePresence list exists'))
        else if (!c) fail(L('อ่านแชทไม่ได้ — ตรวจว่ามี list HD_OfficeChat', 'Can\'t read chat — check the HD_OfficeChat list exists'))
      })
    }
    tick()
    const t = setInterval(tick, POLL_MS)
    return () => { alive = false; clearInterval(t) }
  }, [me, fail])

  // เขียนตำแหน่งเมื่อขยับ (รวมหลายก้าวเป็นครั้งเดียว) + heartbeat
  useEffect(() => {
    if (rowId == null) return
    const flush = () => {
      if (!dirty.current || !posRef.current) return
      dirty.current = false
      const p = posRef.current
      savePresence(rowId, { x: p.x, y: p.y, room: encodeRoom(zoneAt(map, p.x, p.y), micRef.current, mutedRef.current, seatRef.current, feedRef.current, shareRef.current) }).catch(() => { dirty.current = true })
    }
    const f = setInterval(flush, FLUSH_MS)
    const h = setInterval(() => { if (!dirty.current) heartbeat(rowId).catch(() => {}) }, HEARTBEAT_MS)
    return () => { clearInterval(f); clearInterval(h); flush() }
  }, [rowId, map])

  const walkTimer = useRef<number | null>(null)
  const stopWalk = useCallback(() => {
    const t = walkTimer.current
    walkTimer.current = null
    if (t != null) clearInterval(t)
  }, [])

  const move = useCallback((dir: Dir) => {
    const cur = posRef.current
    if (!cur) return
    stopWalk()
    const next = step(walkRef.current, cur, dir)
    setMyFace(dir)
    pendingSit.current = null
    sitDown(null)
    if (next === cur) return
    setFeed(false)
    markMoved(cur, next)
    posRef.current = next
    dirty.current = true
    setPos(next)
    enterZone(zoneAt(map, next.x, next.y))
  }, [map, enterZone, stopWalk, markMoved, sitDown, setMyFace, setPos, setFeed])

  // คีย์บอร์ด — เฉพาะตอนแผนที่โฟกัส (พิมพ์แชทอยู่จะไม่เดิน)
  useEffect(() => {
    if (!focused) return
    const held = new Set<Dir>()
    let timer: number | null = null
    const run = () => { for (const d of held) move(d) }
    const down = (e: KeyboardEvent) => {
      const d = KEY_DIR[e.key]
      if (!d) return
      e.preventDefault()
      if (!held.has(d)) { held.add(d); move(d) }
      if (timer == null) timer = window.setInterval(run, 140)
    }
    const up = (e: KeyboardEvent) => {
      const d = KEY_DIR[e.key]
      if (d) held.delete(d)
      if (!held.size && timer != null) { clearInterval(timer); timer = null }
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); if (timer != null) clearInterval(timer) }
  }, [focused, move])

  // คลิกช่องว่าง = เดินไปเอง (BFS อ้อมกำแพง) ทีละก้าวให้เห็นเดินจริงและเข้า/ออกโซนตามทาง
  const walkTo = useCallback((target: Pos) => {
    if (!posRef.current) return
    stopWalk()
    sitDown(null)
    const path = findPath(walkRef.current, posRef.current, target)
    if (!path.length) return
    setFeed(false)
    const queue = [...path]
    const tick = () => {
      const p = queue.shift()
      if (!p) {
        stopWalk()
        // เดินมาถึงข้างที่นั่ง → นั่งเลย
        const ps = pendingSit.current
        pendingSit.current = null
        if (ps && posRef.current && canSitFrom(posRef.current, ps)) sitDown(ps)
        return
      }
      markMoved(posRef.current, p)
      posRef.current = p; dirty.current = true; setPos(p)
      enterZone(zoneAt(map, p.x, p.y))
    }
    tick()
    walkTimer.current = window.setInterval(tick, 110)
  }, [map, enterZone, stopWalk, markMoved, sitDown, setPos, setFeed])
  useEffect(() => stopWalk, [stopWalk])

  async function submit(t: string, files: File[]): Promise<boolean> {
    if ((!t.trim() && !files.length) || !meEmail) return false
    setSending(true)
    try {
      const room = tab === 'all' || tab === 'dm' ? '' : tab
      const r = await sendWithFiles(CHAT_LIST, raw => sendChat({ email: meEmail, name: meName, text: raw, room }), t, files, reply)
      setChat(prev => [...prev, { id: r.id, Title: r.raw.slice(0, 255), Message: r.raw.length > 255 ? r.raw : undefined, UserEmail: meEmail, UserName: meName, Room: room, Created: new Date().toISOString() }])
      if (r.failed.length) cb.current.onError(L(`แนบไฟล์ไม่สำเร็จ: ${r.failed.join(', ')}`, `Attachment failed: ${r.failed.join(', ')}`))
      setReply(null)
      return true
    } catch { cb.current.onError(L('ส่งข้อความไม่สำเร็จ — ตรวจว่ามี list HD_OfficeChat', 'Message failed — check the HD_OfficeChat list exists')); return false }
    finally { setSending(false) }
  }

  // กลับมามอง = อ่านแล้ว
  useEffect(() => {
    const clear = () => setUnread(0)
    const vis = () => { if (!document.hidden) clear() }
    window.addEventListener('focus', clear)
    document.addEventListener('visibilitychange', vis)
    return () => { window.removeEventListener('focus', clear); document.removeEventListener('visibilitychange', vis) }
  }, [])
  useEffect(() => {
    const base = baseTitle.current
    document.title = unreadTitle(base, unread)
    return () => { document.title = base }
  }, [unread])

  const memberBy = useMemo(() => new Map(members.map(m => [m.email.toLowerCase(), m])), [members])
  const myZone: Zone = pos ? zoneAt(map, pos.x, pos.y) : 'desk'
  const fitZoom = boardBox.w ? Math.min(1, (boardBox.w - 4) / (map.width * TILE), (boardBox.h - 4) / (map.height * TILE)) : 1
  const zoom = zoomPref === 'fit' ? Math.max(0.3, fitZoom) : zoomPref
  const stepZoom = (d: number) => pickZoom(Math.round(Math.min(1.5, Math.max(0.4, zoom + d)) * 100) / 100)
  // กล้องตามตัว: เดินจนเกือบหลุดขอบกรอบ → เลื่อนแผนที่ให้ตัวเราอยู่ในกรอบเอง (ตอนพอดีจอไม่ต้อง เห็นหมดอยู่แล้ว)
  useEffect(() => {
    const el = boardRef.current
    if (!el || !pos) return
    const cx = (pos.x + 0.5) * TILE * zoom, cy = (pos.y + 0.5) * TILE * zoom, m = TILE * 2 * zoom
    if (cx < el.scrollLeft + m || cx > el.scrollLeft + el.clientWidth - m) el.scrollTo({ left: cx - el.clientWidth / 2, behavior: 'smooth' })
    if (cy < el.scrollTop + m || cy > el.scrollTop + el.clientHeight - m) el.scrollTo({ top: cy - el.clientHeight / 2, behavior: 'smooth' })
  }, [pos, zoom])
  const online = others.filter(r => isOnline(r.LastSeen, now)).map(r => ({ ...r, email: r.UserEmail, x: r.X, y: r.Y, mic: decodeRoom(r.Room).mic, muted: decodeRoom(r.Room).muted, seat: decodeRoom(r.Room).seat, feed: decodeRoom(r.Room).feed, share: decodeRoom(r.Room).share }))
  const inMyZone = pos ? sameZone(map, { x: pos.x, y: pos.y, email: meEmail }, online) : []

  // ── เสียงตามระยะ ──
  const onMicChange = useCallback((on: boolean) => { micRef.current = on; dirty.current = true }, [])
  const onVoiceError = useCallback((msg: string) => cb.current.onError(msg), [])

  // ── แชทส่วนตัว + ขอคุยเสียง ──
  // ของใหม่ตอนไม่ได้มอง/ไม่ได้เปิดห้องนั้น → นับขึ้นชื่อแท็บ + Notification (ใช้ระบบเดียวกับแชทออฟฟิศ)
  const dmOpenRef = useRef<{ tab: string; dmWith: string | null }>({ tab: 'all', dmWith: null })
  useEffect(() => { dmOpenRef.current = { tab, dmWith } }, [tab, dmWith])
  const onDMIncoming = useCallback((r: DMRow) => {
    const looking = !document.hidden && document.hasFocus()
    const inThread = dmOpenRef.current.tab === 'dm' && dmOpenRef.current.dmWith === r.FromEmail.toLowerCase()
    if (looking && inThread) return
    if (!looking) setUnread(u => u + 1)
    if (!looking) notifyNew(`💬 ${r.FromName || r.FromEmail.split('@')[0]}`, dmNotice(r), `hd-dm-${r.FromEmail}`)
  }, [setUnread])
  // อ่านแล้ว/ยังไม่อ่าน ซิงก์ข้ามเครื่อง + ใครอ่านข้อความเราแล้ว
  const receipts = useReadReceipts(meEmail, meName, onVoiceError)
  const dm = useOfficeDM({ meEmail, meName, onError: onVoiceError, onIncoming: onDMIncoming, serverRead: receipts.mine.d, onMarked: receipts.markDM })
  const openDM = useCallback((email: string) => { setTab('dm'); setDmWith(email.toLowerCase()) }, [setTab, setDmWith])
  // มีคนขอคุยด้วยเสียง → กระดิ่งเบา ๆ ทุก 8 วิ จนกว่าจะตอบ (ไม่เกิน 1 นาที — คำขอหมดอายุพอดี)
  const askKey = dm.asks.map(a => a.askId).join(',')
  useEffect(() => {
    if (!askKey) return
    playSoftChime()
    const started = Date.now()
    const t = setInterval(() => { if (Date.now() - started > 60_000) clearInterval(t); else playSoftChime() }, 8000)
    return () => clearInterval(t)
  }, [askKey])
  // แถบ "อยู่ใกล้" — กดซ่อนแล้วไม่เด้งซ้ำ 2 นาที (เวลาที่ซ่อน)
  const [nearHidden, setNearHidden] = useState<Record<string, number>>({})

  const onVoiceMoved = useCallback(() => (onInfo ?? cb.current.onError)(L('🎧 ย้ายเสียงไปใช้ที่หน้าต่างอื่นแล้ว (ใช้เสียงได้ทีละหน้าต่าง)', '🎧 Voice moved to another window (one window at a time)')), [onInfo])
  const voice = useOfficeVoice({ map, meEmail, mePos: pos, others: online, onError: onVoiceError, onMicChange, privatePeer: dm.callWith, onMoved: onVoiceMoved })

  // ปิด/เปิดไมค์ → บอกคนอื่นผ่านตำแหน่ง (ป้าย 🔇 บนตัวเรา) · กดค้างพูดไม่นับ (สั้นเกินกว่าจะส่งทัน)
  useEffect(() => { mutedRef.current = voice.muted; dirty.current = true }, [voice.muted])
  // กำลังแชร์จอ → บอกคนอื่นผ่านตำแหน่ง (คนนอกวงเห็นภาพย่อ + ได้แจ้งเตือน)
  useEffect(() => { shareRef.current = voice.sharing; dirty.current = true }, [voice.sharing])
  // วงแชร์จอที่ฉันไม่ได้อยู่ — โชว์ภาพย่อเหนือกลุ่ม (ไม่ใช่ภาพจอจริง: เนื้อหาจอเห็นเฉพาะคนในวงที่ต่อสายอยู่)
  const groups = shareGroups(map, [
    ...(pos ? [{ email: me, x: pos.x, y: pos.y, mic: voice.micOn, share: voice.sharing, UserName: meName }] : []),
    ...online.map(o => ({ email: o.email, x: o.x, y: o.y, mic: o.mic, share: o.share, UserName: o.UserName })),
  ], me).filter(g => !g.meInside)
  // มีคนเริ่มแชร์จอ → เตือนคนที่ "ว่าง" อยู่ (ไม่มีสถานะไม่ว่าง) และยังไม่ได้อยู่ในวงนั้น
  const seenSharers = useRef<Set<string> | null>(null)
  const shareKey = groups.map(g => g.sharer.email.toLowerCase()).sort().join(',')
  const amFree = !memberBy.get(me)?.slot
  useEffect(() => {
    const now = new Set(shareKey ? shareKey.split(',') : [])
    const prev = seenSharers.current
    seenSharers.current = now
    if (!prev || !amFree) return          // รอบแรกแค่จำ · ไม่ว่างอยู่ = ไม่กวน
    for (const e of now) {
      if (prev.has(e)) continue
      const who = online.find(o => o.email.toLowerCase() === e)
      const name = who ? nickOf(e, who.UserName) : e.split('@')[0]
      const zone = who ? ZONE_LABEL[zoneAt(map, who.x, who.y)] : ''
      const info = onInfo ?? cb.current.onError
      info(L(`🖥️ ${name} กำลังแชร์จอที่${zone} — คลิกภาพจอเหนือหัวเพื่อเดินไปดู (เข้าร่วมเสียงด้วยถึงจะเห็นจอ)`, `🖥️ ${name} is sharing their screen in ${zone} — click the screen above their head to walk over (join voice to see it)`))
      notifyNew(L(`🖥️ ${name} กำลังแชร์จอ`, `🖥️ ${name} is sharing their screen`), L(`ที่${zone} — เปิดออฟฟิศแล้วเดินเข้าไปดูได้`, `In ${zone} — open the office and walk over to watch`), `hd-share-${e}`)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shareKey, amFree])

  // เข้าร่วมเสียง: ห้องที่มีคนได้ยินเรา 2 คนขึ้นไป → เริ่มแบบปิดไมค์
  const joinVoice = () => {
    const crowd = joinMuted(voice.peers.length || inMyZone.filter(o => o.mic).length)
    voice.start({ muted: crowd })
    if (crowd) onVoiceError(L('เข้าร่วมแบบปิดไมค์ไว้ก่อน เพราะในห้องมีหลายคน — กด M เพื่อเปิดไมค์ หรือกดค้าง Space เพื่อพูด', 'Joined muted because the room is crowded — press M to unmute or hold Space to talk'))
  }

  // คีย์ลัด: M = เปิด/ปิดไมค์ · กดค้าง Space = พูดชั่วคราวตอนปิดไมค์ — ไม่ทำงานตอนพิมพ์ในช่องข้อความ
  const { micOn: vMicOn, toggleMute: vToggle, pushToTalk: vPtt } = voice
  useEffect(() => {
    if (!vMicOn) return
    const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)
    const down = (e: KeyboardEvent) => {
      if (typing(e.target) || e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key === 'm' || e.key === 'M') { e.preventDefault(); vToggle() }
      if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) vPtt(true) }
    }
    const up = (e: KeyboardEvent) => { if (e.code === 'Space') vPtt(false) }
    const blur = () => vPtt(false)   // สลับหน้าต่างระหว่างกดค้าง — อย่าค้างไมค์เปิดไว้
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', blur)
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', blur) }
  }, [vMicOn, vToggle, vPtt])

  // รับสายส่วนตัวแล้วไมค์ยังปิด → เปิดให้เอง · สายจบแล้วไมค์ที่เปิดเพราะสาย → ปิดคืน
  const micForCall = useRef(false)
  const { micOn, start: startMic, stop: stopMic } = voice
  useEffect(() => {
    // เปิดแบบ auto — ถ้ามีอีกหน้าต่างใช้เสียงอยู่/โฟกัสอยู่ หน้าต่างนั้นได้สายไป ไม่เปิดซ้อน (เปิดซ้อน = ไม่ได้ยินกันทั้งคู่)
    if (dm.callWith && !micOn && !micForCall.current) { micForCall.current = true; startMic({ auto: true }) }
    if (!dm.callWith && micForCall.current) { micForCall.current = false; if (micOn) stopMic() }
  }, [dm.callWith, micOn, startMic, stopMic])
  const dmUnread = totalUnread(dm.convs)
  // ภาพหน้าจอที่คนอื่นแชร์มา — เลือกดูทีละคน (ค่าเริ่มต้น = คนแรกที่แชร์)
  const screens = voice.peers.filter(p => p.screen)
  const [watching, setWatching] = useState<string | null>(null)
  const shown = screens.find(p => p.email === watching) ?? screens[0] ?? null
  const stageRef = useRef<HTMLDivElement>(null)
  // โหมดโรงหนัง: มีคนแชร์ = จอที่แชร์กินพื้นที่หลักแทนแผนที่ (แบบ Teams/Gather) · ผู้ใช้กดกลับไปดูแผนที่ได้
  // จำว่า "ปิดโรงหนังให้จอของใคร" — คนใหม่เริ่มแชร์ หรือคนเดิมแชร์รอบใหม่ = ขยายให้อีกครั้งเอง
  const [theaterOffFor, setTheaterOffFor] = useState<MediaStream | null>(null)
  const theaterOn = !!shown?.screen && theaterOffFor !== shown.screen
  const fullscreen = () => stageRef.current?.requestFullscreen?.().catch(() => {})

  // ── ตกแต่งโต๊ะ ──
  /** แจ้งข้อความทั่วไป (ไม่ใช่ error) */
  const onDecorInfo = useCallback((msg: string) => (onInfo ?? cb.current.onError)(msg), [onInfo])
  const saveAvatar = (a: Avatar) => {
    if (!meEmail) return
    const json = serializeAvatar(a)
    setSavingAvatar(true)
    saveMyAvatar(meEmail, meName, json)
      .then(() => { setAvatars(m0 => new Map(m0).set(me, json)); setDressing(false); onDecorInfo(L('👤 บันทึกตัวละครแล้ว — ทุกคนเห็นตัวใหม่ของคุณ', '👤 Character saved — everyone sees your new look')) })
      .catch(() => cb.current.onError(L('บันทึกตัวละครไม่สำเร็จ — เพิ่มคอลัมน์ Avatar ใน HD_OfficeDecor (ดู docs/Team-Status.md)', 'Couldn\'t save character — add an Avatar column to HD_OfficeDecor (see docs/Team-Status.md)')))
      .finally(() => setSavingAvatar(false))
  }
  // ช่องที่สิ่งของชิ้นใหญ่ขวาง — โต๊ะส่วนตัววางทับไม่ได้ และเดินผ่านไม่ได้
  const propKey = [...propBlocked(mapProps)].sort().join(';')
  const propMap = walkMapFor(map.rows, propKey)
  const decor = useOfficeDecor({ meEmail, meName, map: propMap, onError: onVoiceError, onInfo: onDecorInfo })
  // ของแต่งทุกคน: คนอื่นจากที่บันทึกไว้ · ของเรา = ร่างระหว่างแต่ง (เห็นผลทันที)
  const allDecor: { email: string; name: string; decor: MyDecor }[] = [
    ...decor.others,
    { email: me, name: meName, decor: decor.mine },
  ]
  // ตัวโต๊ะส่วนตัว (6 ช่อง/คน) ขวางทางเดิน — สร้างแผนที่เดินใหม่เมื่อชุดโต๊ะเปลี่ยนเท่านั้น
  const blockedKey = [...new Set([...blockedTiles(allDecor.map(d => d.decor.desk)), ...(propKey ? propKey.split(';') : [])])].sort().join(';')
  const walkMap = walkMapFor(map.rows, blockedKey)
  // ที่นั่งบนผัง (ม้านั่ง โซฟา โต๊ะปิกนิก) · ใครนั่งตรงไหนอยู่
  const seats = [...seatsOf(mapProps), ...meetingSeats(map), ...deskSeats(allDecor.map(d => ({ email: d.email, desk: d.decor.desk }))), ...guestSeats(allDecor.flatMap(d => d.decor.items))]
  const takenBy = (s: Seat) => online.find(o => o.seat && o.seat.x === s.x && o.seat.y === s.y)
  const sitOn = (s: Seat) => {
    const cur = posRef.current
    if (!cur) return
    if (s.owner && s.owner !== me) { onDecorInfo(L(`เก้าอี้โต๊ะของ ${nickOf(s.owner, allDecor.find(d => d.email === s.owner)?.name ?? s.owner)} — นั่งได้เฉพาะเจ้าของโต๊ะ`, `This is ${nickOf(s.owner, allDecor.find(d => d.email === s.owner)?.name ?? s.owner)}'s desk chair — only the owner can sit`)); return }
    const who = takenBy(s)
    if (who) { onDecorInfo(L(`มีคนนั่งตรงนั้นแล้ว 😄 (${nickOf(who.email, who.UserName)})`, `Someone's already sitting there 😄 (${nickOf(who.email, who.UserName)})`)); return }
    if (canSitFrom(cur, s)) { stopWalk(); sitDown(s); return }
    const to = seatApproach((x, y) => isWalkable(walkRef.current, x, y), s)
    if (!to) return
    walkTo(to)
    pendingSit.current = s
  }
  /** E = นั่ง/ลุก — นั่งที่ว่างที่อยู่ติดตัว */
  const toggleSit = () => {
    if (seatRef.current) { sitDown(null); return }
    const cur = posRef.current
    const mine = (x: Seat) => !x.owner || x.owner === me
    const here = cur && seats.find(x => canSitFrom(cur, x) && mine(x) && !takenBy(x))
    if (here) { sitDown(here); return }
    // เก้าอี้บนพื้นที่อยู่ติดตัว — ก้าวขึ้นไปนั่ง
    const near = cur && seats.find(x => x.walk && nextToSeat(cur, x) && mine(x) && !takenBy(x))
    if (near) { sitOn(near); return }
    onDecorInfo(L('เดินไปที่เก้าอี้ ม้านั่ง หรือโซฟาก่อน แล้วกด E หรือคลิกที่นั่ง', 'Walk to a chair, bench or sofa first, then press E or click the seat'))
  }
  const toggleSitRef = useRef(toggleSit)
  useEffect(() => { toggleSitRef.current = toggleSit })
  useEffect(() => {
    if (!focused) return
    const down = (e: KeyboardEvent) => { if ((e.key === 'e' || e.key === 'E') && !e.repeat && !e.ctrlKey && !e.metaKey) { e.preventDefault(); toggleSitRef.current() } }
    window.addEventListener('keydown', down)
    return () => window.removeEventListener('keydown', down)
  }, [focused])
  // ── หุ่นยนต์ดูดฝุ่น: เส้นทางเดียวกันทุกเครื่อง · ตำแหน่งตามนาฬิกา ──
  const { route, dock: dockPos } = robotPlan(walkMap)
  const [robotNow, setRobotNow] = useState(() => Date.now())
  useEffect(() => {
    const t = window.setInterval(() => setRobotNow(Date.now()), ROBOT_STEP_MS)
    return () => window.clearInterval(t)
  }, [])
  // คำขอทำความสะอาดวันนี้ (ส่งผ่านแชทห้อง 'robot') → ภารกิจเดียวกันทุกเครื่อง
  const dayStart = new Date(robotNow); dayStart.setHours(0, 0, 0, 0)
  const cleanReqs = parseCleanRequests(chat).filter(r => r.at >= dayStart.getTime())
  const missions = planMissions(walkMap, route, cleanReqs)
  const robot = robotStateAt(route, missions, robotNow)
  const myPending = missions.some(m2 => (m2.byEmail ? m2.byEmail === me : m2.by === meName) && robotNow < (m2.start + m2.sweepTo) * ROBOT_STEP_MS)
  const [requesting, setRequesting] = useState(false)
  const hasCoffee = !!coffeeSpot(walkMap)
  async function requestRobot(kind: 'clean' | 'coffee') {
    if (!pos || !meEmail || requesting) return
    setRequesting(true)
    try {
      const t = `${kind}:${pos.x},${pos.y}`
      const res = await sendChat({ email: meEmail, name: meName, text: t, room: ROBOT_ROOM })
      setChat(prev => [...prev, { id: res.id, Title: t, UserEmail: meEmail, UserName: meName, Room: ROBOT_ROOM, Created: new Date().toISOString() }])
      onDecorInfo(kind === 'coffee' ? L('🤖 รับทราบครับ! เดี๋ยวไปชงกาแฟมาให้ ☕', '🤖 Got it! Making you a coffee ☕') : L('🤖 รับทราบครับ! กำลังเดินไปกวาดให้', '🤖 Got it! On my way to sweep'))
    } catch { cb.current.onError(L('เรียกหุ่นไม่สำเร็จ — ตรวจว่ามี list HD_OfficeChat', 'Couldn\'t call the robot — check the HD_OfficeChat list exists')) }
    finally { setRequesting(false) }
  }
  useEffect(() => {
    walkRef.current = walkMap
    // ยืนอยู่ตรงที่กลายเป็นตัวโต๊ะ (มีคนเพิ่งวางโต๊ะทับ) → ย้ายไปจุดเกิด ไม่ให้ติดอยู่ในโต๊ะ
    const p = posRef.current
    if (p && !isWalkable(walkMap, p.x, p.y)) {
      const out = spawnPoint(walkMap, hashIndex(me))
      Promise.resolve().then(() => { posRef.current = out; dirty.current = true; setPos(out) })
    }
  }, [walkMap, me])
  const hiTiles = decor.decorating
    ? (decor.movingDesk || !decor.draft.desk ? deskSpots(map, decor.draft, decor.others) : decor.kind ? placeableTiles(map, decor.draft, decor.others, decor.kind) : [])
    : []
  const speakingSet = new Set(voice.peers.filter(p => p.speaking).map(p => p.email))
  const connected = voice.peers.filter(p => p.state === 'connected')

  // ── เพลงผ่อนคลายในห้องโฟกัส — เข้าห้อง = ค่อย ๆ ดังขึ้น · ออก = ค่อย ๆ เงียบ · คุยเสียงอยู่ = ลดเสียงลง ──
  const [music, setMusic] = useState<MusicSettings>(() => loadMusicSettings())
  const inCall = connected.length > 0
  // เสียงธรรมชาติในสวน — น้ำดังขึ้นเมื่อเดินเข้าใกล้น้ำตก/น้ำพุ
  const [garden, setGarden] = useState<GardenSoundSettings>(() => loadGardenSettings())
  // ── ค่าเสียงผูกกับบัญชี: เปิดหน้า = ดึงค่าจาก SharePoint · ปรับ = บันทึกขึ้นไป (รอหยุดลาก 1.5 วิ) ──
  const syncTimer = useRef<number | undefined>(undefined)
  const syncWarned = useRef(false)
  const pushSound = (m: MusicSettings, g: GardenSoundSettings) => {
    if (!meEmail) return
    window.clearTimeout(syncTimer.current)
    syncTimer.current = window.setTimeout(() => {
      saveMySound(meEmail, meName, serializeSound({ focus: m, garden: g })).catch(() => {
        if (syncWarned.current) return
        syncWarned.current = true
        onError?.(L('ค่าเสียงยังไม่ถูกบันทึกกับบัญชี (ใช้ได้เฉพาะเครื่องนี้) — เพิ่มคอลัมน์ Sound ใน HD_OfficeDecor (ดู docs/Team-Status.md)', 'Sound settings aren\'t saved to your account (this device only) — add a Sound column to HD_OfficeDecor (see docs/Team-Status.md)'))
      })
    }, 1500)
  }
  const changeMusic = (m: MusicSettings) => { setMusic(m); saveMusicSettings(m); pushSound(m, garden) }
  const changeGarden = (g: GardenSoundSettings) => { setGarden(g); saveGardenSettings(g); pushSound(music, g) }
  useEffect(() => {
    if (!meEmail) return
    let alive = true
    getMySound(meEmail).then(raw => {
      const p = parseSound(raw)
      if (!alive || !p) return
      setMusic(p.focus); saveMusicSettings(p.focus)
      setGarden(p.garden); saveGardenSettings(p.garden)
    }).catch(() => { /* ยังไม่มีคอลัมน์ Sound — ใช้ค่าในเครื่อง */ })
    return () => { alive = false }
  }, [meEmail])
  const waterSources = mapProps.filter(p => p.kind === 'waterfall' || p.kind === 'fountain').map(p => ({ ...p, w: propDef(p.kind)!.w, h: propDef(p.kind)!.h }))
  const water = pos ? waterLevel(pos, waterSources) : 0.2
  const sound = soundFor(myZone, music, garden)
  const soundPreset = sound?.preset ?? null
  const soundVol = sound ? effectiveVolume({ ...music, volume: sound.volume }, inCall) : 0
  useEffect(() => {
    if (soundPreset) ambient.play(soundPreset, soundVol)
    else ambient.stop()
  }, [soundPreset, soundVol])
  useEffect(() => { if (soundPreset === 'garden') ambient.setWater(water) }, [soundPreset, water])
  const mixKey = JSON.stringify(garden.mix)
  useEffect(() => { ambient.setMix(JSON.parse(mixKey)) }, [mixKey])
  useEffect(() => () => ambient.stop(), [])
  const nameOf = (email: string) => online.find(o => o.email.toLowerCase() === email)?.UserName ?? memberBy.get(email)?.name ?? email.split('@')[0]
  // ── อยู่ในระยะคุย (แบบ Gather): ห่างไม่เกิน 2.5 ช่อง · ยังไม่ได้ยินกันอยู่ · ไม่ได้คุยส่วนตัวกับคนอื่นอยู่ ──
  const TALK_RANGE = 2.5
  const meAt = seat ?? pos
  const hearing = new Set(voice.peers.filter(p => p.state === 'connected').map(p => p.email))
  const nearby: NearbyTalk[] = meAt && !dm.callWith ? online
    .map(o => { const e = o.email.toLowerCase(), st = o.seat ? seatAt(seats, o.seat.x, o.seat.y) : null, at = st ?? o; return { e, d: Math.hypot(at.x - meAt.x, at.y - meAt.y), name: nickOf(e, o.UserName) } })
    .filter(n => n.d <= TALK_RANGE && !hearing.has(n.e) && robotNow - (nearHidden[n.e] ?? 0) > 120_000)
    .sort((a, b) => a.d - b.d)
    .flatMap(n => { const k = voiceState(dm.rows, me, n.e, dm.now).kind; return k === 'none' || k === 'declined' || k === 'asking-out' ? [{ email: n.e, name: n.name, state: k === 'asking-out' ? 'asking-out' as const : 'none' as const }] : [] })
    : []
  const nearBar = {
    items: nearby, onAsk: (e: string) => dm.send(e, 'voice-ask'), onCancel: (e: string) => dm.send(e, 'voice-end'), onDismiss: (e: string) => setNearHidden(h => ({ ...h, [e]: Date.now() })),
    // แชร์จอ: เลือกจอตอนกด (เบราว์เซอร์ต้องการให้กดเอง) + ขอคุยไปด้วย ถ้ายังไม่ได้ขอ → รับสายแล้วภาพขึ้นเอง
    onShare: (e: string) => { void voice.startShare(); if (voiceState(dm.rows, me, e, dm.now).kind !== 'asking-out') dm.send(e, 'voice-ask') },
    sharing: voice.sharing, onStopShare: voice.stopShare,
  }
  // ── เดินจากหน้าต่างลอย: คลิกแผนที่ / เลือก "ไปหา" ชื่อคน ──
  const tileClick = (x: number, y: number) => {
    const st = seatAt(seats, x, y)
    if (st) { sitOn(st); return }
    if (isWalkable(propMap, x, y)) walkTo({ x, y })
  }
  const goList = [
    ...online.map(o => ({ email: o.email.toLowerCase(), name: nickOf(o.email.toLowerCase(), o.UserName), online: true })),
    ...allDecor.filter(d => d.email !== me && d.decor.desk && !online.some(o => o.email.toLowerCase() === d.email)).map(d => ({ email: d.email, name: nickOf(d.email, d.name), online: false })),
  ].sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name, 'th'))
  /** ไปหาคน: ยืนช่องว่างข้าง ๆ เขา (ใกล้เราที่สุด) · ไม่ออนไลน์ = ไปยืนหน้าโต๊ะเขา */
  const goTo = (email: string) => {
    const o = online.find(p => p.email.toLowerCase() === email)
    const st = o?.seat ? seatAt(seats, o.seat.x, o.seat.y) : null
    const desk = allDecor.find(d => d.email === email)?.decor.desk
    const target = o ? (st ?? { x: o.x, y: o.y }) : desk ? deskSeats([{ email, desk }])[0] : null
    if (!target || !meAt) return
    let best: Pos | null = null, bd = Infinity
    for (let r = 1; r <= 3 && !best; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue
      const x = Math.round(target.x) + dx, y = Math.round(target.y) + dy
      if (!isWalkable(walkMap, x, y) || online.some(p => Math.round(p.x) === x && Math.round(p.y) === y)) continue
      const d = Math.hypot(x - meAt.x, y - meAt.y)
      if (d < bd) { bd = d; best = { x, y } }
    }
    if (best) walkTo(best)
  }
  // ── หน้าต่างลอย: ย่อหน้าต่างออฟฟิศลงแล้วยังเห็นว่าใครอยู่ไหน ใครพูด · ปุ่มไมค์ · จอที่แชร์ ──
  const pip = useDocPip()
  // ยังเชื่อมต่ออยู่ (เปิดเสียง / หน้าต่างลอย / แชร์จอ / คุยส่วนตัว) → เผลอปิดหน้าหลัก ให้เบราว์เซอร์ถามยืนยันก่อน
  // (ปิดหน้าหลักจริง = เบราว์เซอร์ปิดหน้าต่างลอยและตัดสายเสมอ เว็บกันไม่ได้ — จึงกันที่ "เผลอกด" แทน)
  const keepAlive = voice.micOn || !!pip.win || voice.sharing || !!dm.callWith
  useEffect(() => {
    if (!keepAlive) return
    const guard = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [keepAlive])
  const openPip = pip.open
  // เปิดหน้าต่างลอยอัตโนมัติ: เบราว์เซอร์ไม่ให้เปิดเองโดยไม่มีการกด → เปิดทันทีที่คลิก/กดปุ่มครั้งแรกในหน้าต่างนี้
  const [pipAuto, setPipAuto] = useState(() => { try { return localStorage.getItem('hd-pip-auto') === '1' } catch { return false } })
  useEffect(() => {
    if (!pipAuto || pip.win || !pipSupported()) return
    const go = () => { void openPip() }
    window.addEventListener('pointerdown', go, { once: true })
    window.addEventListener('keydown', go, { once: true })
    return () => { window.removeEventListener('pointerdown', go); window.removeEventListener('keydown', go) }
  }, [pipAuto, pip.win, openPip])
  const togglePipAuto = () => setPipAuto(v => { const n = !v; try { localStorage.setItem('hd-pip-auto', n ? '1' : '0') } catch { /* */ } return n })
  // เปิดหน้าต่างลอย → หดหน้าต่างออฟฟิศเป็นแถบเล็กมุมซ้ายล่าง · หน้าต่างลอยปิด (ด้วยวิธีใดก็ตาม) → คืนขนาดเดิม
  const savedBox = useRef<WinBox | null>(null)
  useEffect(() => {
    if (pip.win) { if (!savedBox.current) savedBox.current = shrinkWindow() }
    else if (savedBox.current) { restoreWindow(savedBox.current); savedBox.current = null }
  }, [pip.win])
  // เข้าร่วมเสียงอยู่ → ให้เบราว์เซอร์เปิดหน้าต่างลอยเองตอนสลับไปแท็บ/หน้าต่างอื่น (Chrome/Edge รุ่นใหม่ที่รองรับ)
  useEffect(() => {
    if (!voice.micOn || !('mediaSession' in navigator)) return
    const ms = navigator.mediaSession as MediaSession & { setActionHandler(a: string, h: (() => void) | null): void }
    try { ms.setActionHandler('enterpictureinpicture', () => { openPip() }) } catch { return }
    return () => { try { ms.setActionHandler('enterpictureinpicture', null) } catch { /* */ } }
  }, [voice.micOn, openPip])
  const miniPeople: MiniPerson[] = pip.win ? [
    ...online.map(o => {
      const e = o.email.toLowerCase(), st = o.seat ? seatAt(seats, o.seat.x, o.seat.y) : null
      return { email: e, x: (st ?? o).x, y: (st ?? o).y, name: nickOf(e, o.UserName), avatar: avatarOf(e), face: st ? st.face : motion[e]?.face ?? 'down', speaking: speakingSet.has(e), muted: !!o.muted, sitting: !!st }
    }),
    ...(pos ? [{ email: me, x: (seat ?? pos).x, y: (seat ?? pos).y, name: myAvatar.nick || L('ฉัน', 'Me'), avatar: myAvatar, face: seat ? seat.face : myFace, speaking: voice.meSpeaking, muted: voice.micOn && voice.muted, me: true, sitting: !!seat }] : []),
  ] : []
  const statusDot = (slot: TeamStatusSlot | null | undefined) =>
    slot ? STATUS_META[slot.StatusType as StatusType]?.color ?? '#6366f1' : STATUS_META.Available.color
  // สัตว์เลี้ยง: วิ่งตามเจ้าของที่ออนไลน์ (ถ้าตั้งให้ตาม) ไม่งั้นนอนที่โต๊ะ — ใช้ทั้ง 2D และ 3D
  const petOwners = new Map<string, OwnerState>()
  for (const o of online) {
    const e = o.email.toLowerCase(), st = o.seat ? seatAt(seats, o.seat.x, o.seat.y) : null
    const p = st ?? clampToMap(walkMap, { x: o.X, y: o.Y }, hashIndex(o.email)), mo = motion[e]
    petOwners.set(e, { x: p.x, y: p.y, face: st ? st.face : mo?.face ?? 'down', moving: !st && !!mo && mo.until > robotNow, sitting: !!st })
  }
  if (pos) petOwners.set(me, { x: (seat ?? pos).x, y: (seat ?? pos).y, face: seat ? seat.face : myFace, moving: meMoving && !seat, sitting: !!seat })
  // อยู่ในสวน (หญ้า/ทางเดินหิน) → สัตว์วิ่งเล่นอิสระรอบ ๆ
  const inGarden = (x: number, y: number) => { const ch = map.rows[y]?.[x]; return ch === 'g' || ch === 'p' }
  const pets = placePets(allDecor, petOwners, (x, y) => isWalkable(walkMap, x, y), inGarden, robotNow)
  // คน + โต๊ะสำหรับมุมมอง 3D (คำนวณเฉพาะตอนเปิด 3D)
  const people3d: Person3D[] = view3d ? [
    ...online.map(o => {
      const e = o.email.toLowerCase(), st = o.seat ? seatAt(seats, o.seat.x, o.seat.y) : null
      const mo = motion[e]
      return { email: e, x: (st ?? o).x, y: (st ?? o).y, name: nickOf(e, o.UserName), avatar: avatarOf(e), face: st ? st.face : mo?.face ?? 'down', moving: !st && !!mo && mo.until > robotNow, sitting: !!st, speaking: speakingSet.has(e), statusColor: statusDot(memberBy.get(e)?.slot), me: false }
    }),
    ...(pos ? [{ email: me, x: (seat ?? pos).x, y: (seat ?? pos).y, name: myAvatar.nick || L('ฉัน', 'Me'), avatar: myAvatar, face: seat ? seat.face : myFace, moving: meMoving && !seat, sitting: !!seat, speaking: voice.meSpeaking, statusColor: statusDot(memberBy.get(me)?.slot), me: true }] : []),
  ] : []
  const desks3d = view3d ? allDecor.filter(d => d.decor.desk).map(d => ({ email: d.email, desk: d.decor.desk! })) : []
  const robot3d: Robot3D | null = view3d && robot ? {
    x: robot.pos.x, y: robot.pos.y, left: robot.left, label: robotLabel(robot, nickOf),
    holding: robot.phase === 'carry' || robot.phase === 'give' ? 'cup' : robot.phase === 'brew' || (robot.mission?.kind === 'coffee' && robot.phase === 'fetch') ? 'none' : 'broom',
  } : null
  const items3d: Item3D[] = view3d ? allDecor.flatMap(d => d.decor.items.map(it => ({ kind: it.kind, x: it.x, y: it.y, rot: it.rot, flip: it.flip, onDesk: defOf(it.kind)?.surface === 'desk' }))) : []
  const visibleChat = tab === 'dm' ? [] : chat.filter(c => chatVisible(c, tab))
  // เห็นแชทห้องนี้อยู่ (หน้าต่างโฟกัส) = อ่านแล้ว → บันทึกขึ้น SharePoint ให้คนส่งเห็น "อ่านแล้ว" และเครื่องอื่นไม่ขึ้นว่ายังไม่อ่าน
  const lastVisibleId = visibleChat.reduce((mx, c) => Math.max(mx, c.id), 0)
  const chatRoomKey = tab === 'all' ? '' : tab
  const { markChat } = receipts
  useEffect(() => {
    if (tab === 'dm' || !lastVisibleId) return
    const mark = () => { if (!document.hidden && document.hasFocus()) markChat(chatRoomKey, lastVisibleId) }
    mark()
    window.addEventListener('focus', mark)
    document.addEventListener('visibilitychange', mark)
    return () => { window.removeEventListener('focus', mark); document.removeEventListener('visibilitychange', mark) }
  }, [tab, lastVisibleId, chatRoomKey, markChat])

  useEffect(() => { chatEndRef.current?.scrollIntoView({ block: 'nearest' }) }, [visibleChat.length, tab])
  // จอแคบ (มือถือ) แผนที่กว้างกว่าจอ — เลื่อนตามตัวเองไว้เสมอ
  useEffect(() => { meRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }, [pos])

  // ป้ายชื่อโซน — วางที่ช่องแรก (ซ้ายบน) ของโซนนั้น
  const zoneLabels = useMemo(() => {
    const out: { zone: Zone; x: number; y: number }[] = []
    for (const z of Object.keys(ZONE_CHAR) as Zone[]) {
      const ch = ZONE_CHAR[z]
      outer: for (let y = 0; y < map.height; y++) for (let x = 0; x < map.width; x++) if (tileAt(map, x, y) === ch) { out.push({ zone: z, x, y }); break outer }
    }
    return out
  }, [map])


  return (
    <div className="flex flex-col lg:flex-row gap-3">
      {pip.win && createPortal(
        <MiniOffice rows={map.rows} people={miniPeople} zoneLabel={ZONE_LABEL[myZone]} unread={unread + dmUnread}
          micOn={voice.micOn} muted={voice.muted} onToggleMute={voice.toggleMute} onLeaveVoice={voice.stop}
          onBack={() => { pip.close(); window.focus() }}
          screen={shown?.screen ?? null} screenBy={shown ? nameOf(shown.email) : ''} nearBar={nearBar}
          onTileClick={tileClick} goList={goList} onGoTo={goTo} />,
        pip.win.document.body,
      )}
      {dressing && <AvatarEditor initial={myAvatar} seed={me} saving={savingAvatar} onSave={saveAvatar} onClose={() => setDressing(false)} />}
      {/* ── แผนที่ ── */}
      <div className="min-w-0 flex-1">
        {/* มีคนขอคุยเสียง — เด้งเหนือแผนที่ ไม่ต้องเปิดแชทก่อนถึงจะเห็น */}
        {dm.asks.slice(0, 1).map(a => (
          <div key={a.askId} className="mb-2 p-2 rounded-xl bg-primary-50 dark:bg-primary-900/20 border border-primary-200 dark:border-primary-800 text-xs flex items-center gap-2 flex-wrap shadow-sm">
            <span className="text-base animate-bounce">📞</span>
            <span className="flex-1 min-w-0"><b>{a.name}</b> {L('ถามว่า สะดวกคุยด้วยเสียงไหม?', 'asks: free for a voice call?')}</span>
            <button onClick={async () => { if (dm.callWith && dm.callWith !== a.partner) await dm.send(dm.callWith, 'voice-end'); dm.send(a.partner, 'voice-yes'); openDM(a.partner) }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-green-600 text-white hover:bg-green-700"><Phone size={11} /> {L('สะดวก', 'Accept')}</button>
            <button onClick={() => openDM(a.partner)} className="px-2.5 py-1 rounded-full border border-gray-300 dark:border-gray-600">{L('ตอบในแชท', 'Reply in chat')}</button>
          </div>
        ))}
        {dm.callWith && (
          <div className="mb-2 p-2 rounded-xl bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 text-xs flex items-center gap-2">
            <Lock size={12} className="text-green-600" />
            <span className="flex-1 min-w-0">{L('กำลังคุยส่วนตัวกับ ', 'Private call with ')}<b>{nameOf(dm.callWith)}</b>{L(' — คนรอบตัวไม่ได้ยิน', ' — people nearby can\'t hear')}
              {voice.peers.find(p => p.email === dm.callWith)?.state !== 'connected' && <span className="text-gray-400">{L(' · กำลังต่อสาย…', ' · connecting…')}</span>}</span>
            <button onClick={() => dm.send(dm.callWith!, 'voice-end')} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-red-600 text-white hover:bg-red-700"><PhoneOff size={11} /> {L('วางสาย', 'Hang up')}</button>
          </div>
        )}
        <div className="relative">
        <NearbyTalkBar {...nearBar} />
        {/* หน้าต่างลอย — ไอคอนมุมขวาบนของแผนที่ (กดก่อนย่อหน้าต่าง แล้วหน้าต่างลอยจะค้างบนจอ) */}
        <button type="button" onClick={e => {
            e.stopPropagation()
            if (pip.win) { pip.close(); return }
            const why = pipBlockReason()
            if (why) { cb.current.onError(L(`เปิดหน้าต่างลอยไม่ได้ — ${why}`, `Can't open floating window — ${why}`)); return }
            openPip().then(ok => { if (!ok) cb.current.onError(L('เปิดหน้าต่างลอยไม่ได้ — เบราว์เซอร์ปฏิเสธ (ลองกดอีกครั้ง หรือดูว่าถูกบล็อกโดยนโยบายองค์กรไหม)', 'Can\'t open floating window — the browser refused (try again, or check if org policy blocks it)')) })
          }}
          title={pip.win ? L('ปิดหน้าต่างลอย', 'Close floating window') : L('หน้าต่างลอย — ลอยอยู่บนสุดเสมอ ย่อหน้าต่างนี้ลงแล้วยังเห็นออฟฟิศ (กดก่อนย่อ)', 'Floating window — always on top, keeps the office visible when minimized (click before minimizing)')}
          aria-label={L('หน้าต่างลอย', 'Floating window')}
          className={`absolute top-2 right-2 z-30 p-1.5 rounded-lg shadow border ${pip.win ? 'bg-primary-600 text-white border-primary-600' : 'bg-white/90 dark:bg-gray-900/90 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-700 hover:text-primary-600'}`}>
          <PictureInPicture2 size={15} />
        </button>
        {pipSupported() && (
          <button type="button" onClick={e => { e.stopPropagation(); togglePipAuto() }}
            title={pipAuto ? L('เปิดหน้าต่างลอยอัตโนมัติอยู่ — คลิกครั้งแรกในหน้านี้จะเปิดให้เอง (กดเพื่อปิด)', 'Auto floating window is on — opens on your first click on this page (click to turn off)') : L('ให้เปิดหน้าต่างลอยอัตโนมัติทุกครั้งที่เข้าออฟฟิศ (เปิดตอนคลิกครั้งแรก — เบราว์เซอร์ไม่ให้เปิดเองโดยไม่มีการกด)', 'Auto-open the floating window whenever you enter the office (on first click — browsers require a click)')}
            className={`absolute top-2 right-11 z-30 px-1.5 py-1 rounded-lg shadow border text-[10px] ${pipAuto ? 'bg-primary-50 text-primary-700 border-primary-300 dark:bg-primary-900/40 dark:text-primary-300' : 'bg-white/90 dark:bg-gray-900/90 text-gray-500 border-gray-200 dark:border-gray-700'}`}>
            {pipAuto ? L('📌 ลอยอัตโนมัติ', '📌 Auto float') : '📌'}
          </button>
        )}
        {view3d && !theaterOn && (
          <div className={`rounded-2xl border-2 ${focused ? 'border-primary-400 ring-2 ring-primary-200 dark:ring-primary-900' : 'border-gray-200 dark:border-gray-800'}`} style={{ height: '70vh' }}>
            <Suspense fallback={<div className="h-full flex items-center justify-center text-xs text-gray-400">{L('กำลังโหลดมุมมอง 3D…', 'Loading 3D view…')}</div>}>
              <Office3D rows={map.rows} props={mapProps} desks={desks3d} items={items3d} people={people3d} pets={pets} onFocusChange={setFocused}
                robot={robot3d}
                feeders={[...(feeding && pos ? [pos] : []), ...online.filter(o => o.feed).map(o => ({ x: o.x, y: o.y }))]}
                onTileClick={(x, y) => {
                  const st3 = seatAt(seats, x, y)
                  if (st3) { sitOn(st3); return }
                  if (isWalkable(propMap, x, y)) walkTo({ x, y })
                }} />
            </Suspense>
          </div>
        )}
        <div ref={boardRef} tabIndex={0} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
          onClick={() => boardRef.current?.focus()}
          className={`hd-office-map relative overflow-auto rounded-2xl border-2 outline-none select-none ${theaterOn || view3d ? 'hidden' : ''} ${focused ? 'border-primary-400 ring-2 ring-primary-200 dark:ring-primary-900' : 'border-gray-200 dark:border-gray-800'}`}
          style={{ maxHeight: '70vh' }}>
          {!focused && pos && (
            <div className="absolute z-20 top-2 left-1/2 -translate-x-1/2 text-[11px] px-2 py-1 rounded-full bg-black/60 text-white pointer-events-none">{L('คลิกที่แผนที่แล้วใช้ลูกศรเดิน', 'Click the map, then walk with arrow keys')}</div>
          )}
          <div className="relative" style={{ width: map.width * TILE, height: map.height * TILE, zoom }}>
            {/* พื้น */}
            <OfficeDefs />
            {map.rows.map((row, y) => row.split('').map((ch, x) => {
              // ใช้กฎกลางของผัง — เดิมเขียนรายชื่อตัวอักษรตายตัว พอเพิ่มหญ้า/ทางเดินหิน คลิกเดินเข้าสวนจึงไม่ได้
              const walk = isWalkable(propMap, x, y)
              const st = seatAt(seats, x, y)
              return (
                <div key={`${x},${y}`} onClick={e => {
                    if (decor.decorating) { e.stopPropagation(); decor.onTileClick({ x, y }); return }
                    if (st) { e.stopPropagation(); boardRef.current?.focus(); sitOn(st); return }
                    if (walk) { e.stopPropagation(); boardRef.current?.focus(); walkTo({ x, y }) }
                  }}
                  title={st && !decor.decorating ? L('คลิกเพื่อนั่ง (หรือยืนข้าง ๆ แล้วกด E)', 'Click to sit (or stand next to it and press E)') : undefined}
                  className={`absolute ${decor.decorating ? 'cursor-crosshair' : walk || st ? 'cursor-pointer hd-tile-walk' : ''}`}
                  style={{ left: x * TILE, top: y * TILE, width: TILE, height: TILE, zIndex: isFurnitureTile(ch) ? 1 : undefined }}>
                  <OfficeTile rows={map.rows} x={x} y={y} size={TILE} />
                </div>
              )
            }))}
            {/* ── นกจิกพื้น + ใบไม้ร่วงบนหญ้าในสวน ── */}
            <GardenLife rows={map.rows} blocked={new Set(propKey ? propKey.split(';') : [])} tile={TILE}
              people={[...(pos ? [pos] : []), ...online.map(o => ({ x: o.x, y: o.y }))]}
              feeders={[...(feeding && pos ? [pos] : []), ...online.filter(o => o.feed).map(o => ({ x: o.x, y: o.y }))]} />
            {/* ── สิ่งของชิ้นใหญ่ (น้ำตก ศาลา ม้านั่ง ...) — ภาพเดียวทั้งชิ้น · คลิกทะลุไปช่องข้างใต้ ── */}
            {mapProps.map((pr, i) => {
              const d = propDef(pr.kind)
              if (!d) return null
              return (
                <div key={`prop${i}`} className="absolute pointer-events-none" title={d.label}
                  style={{ left: pr.x * TILE, top: pr.y * TILE, width: d.w * TILE, height: d.h * TILE, zIndex: 1 }}>
                  <PropSprite kind={pr.kind} size={TILE} />
                </div>
              )
            })}
            {/* ── ของแต่งของทุกคน + ป้ายชื่อโต๊ะ ── (ไม่ขวางการคลิก — คลิกตกลงที่ช่องข้างใต้) */}
            {allDecor.map(d => (<div key={d.email} className="contents">
              {d.decor.desk && (
                <div className="absolute pointer-events-none" style={{ left: (d.decor.desk.x - 1) * TILE, top: (d.decor.desk.y - 1) * TILE, width: TILE * 3, height: TILE * 3, zIndex: 2 }}>
                  <DeskSprite style={d.decor.desk.style} rot={d.decor.desk.rot} size={TILE * 3} />
                </div>
              )}
              {d.decor.items.map(it => {
                // โต๊ะ 3×3 ใหญ่พอ — ของบนมุมโต๊ะใช้ขนาดเต็มช่องได้เลย (ย่อนิดเดียวให้เห็นขอบโต๊ะ)
                const onDesk = d.decor.desk && Math.max(Math.abs(it.x - d.decor.desk.x), Math.abs(it.y - d.decor.desk.y)) <= 1
                const size = onDesk ? TILE * 0.8 : TILE
                const off = [0, 0]
                const sel = decor.decorating && d.email === me && decor.selected === it.id
                return (
                  <div key={it.id} className={`absolute pointer-events-none ${sel ? 'hd-decor-sel' : ''}`}
                    style={{ left: it.x * TILE + (TILE - size) / 2 + off[0], top: it.y * TILE + (TILE - size) / 2 + off[1], width: size, height: size, zIndex: it.kind === 'rug' ? 1 : 3 }}>
                    <DecorSprite kind={it.kind} rot={it.rot} flip={it.flip} size={size} />
                  </div>
                )
              })}
              {d.decor.desk && (
                <div className="absolute pointer-events-none z-[4] flex justify-center" style={{ left: (d.decor.desk.x - 1) * TILE, top: (d.decor.desk.y - 1) * TILE - 8, width: TILE * 3 }}>
                  <span className={`text-[10px] leading-none px-1.5 py-0.5 rounded shadow-sm truncate max-w-full ${d.email === me ? 'bg-primary-600 text-white' : 'bg-amber-900/85 text-amber-50'}`}>
                    {d.email === me ? L('โต๊ะฉัน', 'My desk') : d.name.split(/\s+/)[0]}
                  </span>
                </div>
              )}
            </div>))}
            {/* ระหว่างตกแต่ง: ช่องที่คลิกได้ (เขียว) + ขอบเขตรอบโต๊ะ */}
            {decor.decorating && decor.draft.desk && !decor.movingDesk && (
              <div className="absolute pointer-events-none z-[6] rounded-xl border-2 border-dashed border-primary-400/80"
                style={{ left: (decor.draft.desk.x - DECOR_RADIUS) * TILE, top: (decor.draft.desk.y - DECOR_RADIUS) * TILE, width: (DECOR_RADIUS * 2 + 1) * TILE, height: (DECOR_RADIUS * 2 + 1) * TILE }} />
            )}
            {hiTiles.map(t => (
              <div key={`hi${t.x},${t.y}`} className="absolute pointer-events-none z-[6] rounded-md hd-decor-hi" style={{ left: t.x * TILE + 2, top: t.y * TILE + 2, width: TILE - 4, height: TILE - 4 }} />
            ))}
            {/* แสงจากหน้าต่างซ้ายบน + ขอบมืด — ให้ทั้งห้องดูมีความลึก */}
            <div className="absolute inset-0 pointer-events-none z-[2]" style={{
              background: 'radial-gradient(ellipse at 18% 8%, rgba(255,248,220,.28), transparent 55%), radial-gradient(ellipse at 50% 50%, transparent 60%, rgba(15,23,42,.22) 100%)',
            }} />
            {/* ป้ายโซน — แผ่นป้ายติดผนัง */}
            {zoneLabels.map(l => (
              <div key={l.zone} className="absolute pointer-events-none z-[5] text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-white/85 dark:bg-gray-900/85 text-gray-700 dark:text-gray-200 shadow-sm border border-black/5"
                style={{ left: l.x * TILE + 3, top: l.y * TILE + 3 }}>{ZONE_LABEL[l.zone]}</div>
            ))}
            {/* หุ่นยนต์ดูดฝุ่น + แท่นชาร์จ */}
            {dockPos && (
              <div className="absolute pointer-events-none" style={{ left: dockPos.x * TILE, top: dockPos.y * TILE, width: TILE, height: TILE, zIndex: 2 }}><RobotDock size={TILE} /></div>
            )}
            {robot && (
              <button type="button" title={L('หุ่นยนต์ทำความสะอาด', 'Cleaning robot')}
                onClick={e => { e.stopPropagation(); onDecorInfo(robotLines()[Math.floor(robotNow / ROBOT_STEP_MS) % robotLines().length]) }}
                className="absolute z-[9] flex items-center justify-center cursor-pointer"
                style={{ left: robot.pos.x * TILE, top: robot.pos.y * TILE - 10, width: TILE, height: TILE, transition: `left ${ROBOT_STEP_MS}ms linear, top ${ROBOT_STEP_MS}ms linear` }}>
                {/* หันตามก้าวแนวนอนล่าสุด */}
                <span style={{ display: 'inline-flex', transform: robot.left ? 'scaleX(-1)' : undefined }}><RobotSprite holding={robot.phase === 'carry' || robot.phase === 'give' ? 'cup' : robot.phase === 'brew' ? 'none' : robot.mission?.kind === 'coffee' && robot.phase === 'fetch' ? 'none' : 'broom'} /></span>
                {robotLabel(robot, nickOf) && (
                  <span className="absolute -top-5 left-1/2 -translate-x-1/2 whitespace-nowrap text-[9px] px-1.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200 shadow-sm border border-amber-200 dark:border-amber-800">
                    {robotLabel(robot, nickOf)}
                  </span>
                )}
              </button>
            )}
            {/* วงแชร์จอ (ที่ฉันไม่ได้อยู่) — ภาพย่อจอเหนือกลุ่ม · คลิก = เดินไปร่วมดู */}
            {groups.map(g => {
              const all = [g.sharer, ...g.viewers]
              const cx = (Math.min(...all.map(p => p.x)) + Math.max(...all.map(p => p.x)) + 1) / 2 * TILE
              const top = Math.max(2, Math.min(...all.map(p => p.y)) * TILE - 92)
              const name = nickOf(g.sharer.email, g.sharer.UserName)
              return (
                <button key={`share-${g.sharer.email}`} type="button" onClick={e => { e.stopPropagation(); boardRef.current?.focus(); walkTo({ x: g.sharer.x, y: g.sharer.y + 1 }) }}
                  title={L(`${name} กำลังแชร์จอ — คลิกเพื่อเดินไปดู`, `${name} is sharing their screen — click to walk over`)}
                  className="absolute z-20 -translate-x-1/2 flex flex-col items-center cursor-pointer hd-share-pop" style={{ left: cx, top }}>
                  <span className="rounded-lg border-2 border-slate-700 bg-slate-800 p-[3px] shadow-lg">
                    <svg viewBox="0 0 64 36" width="64" height="36" aria-hidden="true">
                      <rect width="64" height="36" rx="2" fill="url(#hd-screen)" />
                      <rect x="5" y="5" width="22" height="3" rx="1.5" fill="#fff" opacity=".8" />
                      <rect className="hd-share-line" x="5" y="12" width="38" height="2.4" rx="1.2" fill="#fff" opacity=".55" />
                      <rect className="hd-share-line" x="5" y="17" width="30" height="2.4" rx="1.2" fill="#fff" opacity=".45" style={{ animationDelay: '.4s' }} />
                      <rect className="hd-share-line" x="5" y="22" width="34" height="2.4" rx="1.2" fill="#fff" opacity=".4" style={{ animationDelay: '.8s' }} />
                      <rect x="46" y="12" width="13" height="16" rx="1.5" fill="#fff" opacity=".25" />
                      <circle cx="58" cy="5" r="2.4" fill="#ef4444"><animate attributeName="opacity" values="1;.2;1" dur="1.4s" repeatCount="indefinite" /></circle>
                    </svg>
                  </span>
                  <span className="mt-0.5 text-[9px] px-1.5 py-px rounded-full bg-slate-800 text-white whitespace-nowrap shadow">
                    🖥️ {name} {L('แชร์จอ', 'sharing')}{g.viewers.length ? L(` · ${g.viewers.length} คนดูอยู่`, ` · ${g.viewers.length} watching`) : ''}
                  </span>
                </button>
              )
            })}
            {/* สัตว์เลี้ยง — วิ่งตามแบบหน่วงกว่าเจ้าของนิดหน่อย (transition ยาวกว่า) */}
            {pets.map(p => (
              <div key={p.id} className="absolute pointer-events-none" title={p.mode === 'sleep' ? L('หลับอยู่ข้างโต๊ะ', 'Sleeping by the desk') : undefined}
                style={{ left: p.x * TILE + (TILE - 26) / 2, top: p.y * TILE + TILE - 25, zIndex: p.mode === 'sleep' ? 3 : 9,
                  transition: p.roam ? 'left 1.3s ease-in-out, top 1.3s ease-in-out' : p.owner === me ? 'left .55s ease-out, top .55s ease-out' : 'left 2.9s linear, top 2.9s linear' }}>
                <PetSprite kind={p.kind} mode={p.mode} left={p.face === 'left'} />
              </div>
            ))}
            {/* คนอื่น — ตัวละครเดินไปตำแหน่งใหม่ (หันตามทาง แกว่งแขนขา) · ชื่ออยู่เหนือหัวแบบ Gather */}
            {online.map(r => {
              const e = r.email.toLowerCase()
              const m = memberBy.get(e)
              const p0 = clampToMap(walkMap, { x: r.X, y: r.Y }, hashIndex(r.email))
              const os = r.seat ? seatAt(seats, r.seat.x, r.seat.y) : null
              const p = os ?? p0
              const mo = motion[e]
              return (
                <button key={r.id} onClick={ev => { ev.stopPropagation(); openDM(r.UserEmail) }}
                  title={`${nickOf(e, r.UserName)}${m?.slot ? ` · ${STATUS_META[m.slot.StatusType as StatusType]?.label} · ${m.slot.Title}` : L(' · ว่าง', ' · free')}${L(' — คลิกเพื่อแชทส่วนตัว', ' — click for private chat')}`}
                  className="absolute z-10 flex flex-col items-center cursor-pointer"
                  style={{ left: p.x * TILE, top: os ? p.y * TILE + os.sy - 44 : p.y * TILE + TILE - 62, width: TILE, transition: 'left 2.4s linear, top 2.4s linear', zIndex: os?.behind ? 0 : undefined }}>
                  <NameTag name={nickOf(e, r.UserName)} color={statusDot(m?.slot)} />
                  <span className="relative">
                    {speakingSet.has(e) && <span className="absolute left-1/2 bottom-0.5 -translate-x-1/2 w-7 h-2.5 rounded-full hd-speaking" />}
                    <AvatarSprite a={avatarOf(e)} facing={os ? os.face : mo?.face ?? 'down'} moving={!os && !!mo && mo.until > robotNow} sitting={!!os} />
                    {r.mic && <span className="absolute right-0 top-3 w-3.5 h-3.5 rounded-full bg-white dark:bg-gray-900 flex items-center justify-center shadow" title={r.muted ? L('ปิดไมค์อยู่', 'Muted') : L('เปิดไมค์อยู่', 'Mic on')}>
                      {r.muted ? <MicOff size={8} className="text-red-600" /> : <Mic size={8} className="text-green-600" />}</span>}
                  </span>
                  {dm.callWith === e && <span className="absolute top-0 -right-2 text-[10px]" title={L('กำลังคุยส่วนตัว', 'In a private call')}>🔒</span>}
                </button>
              )
            })}
            {/* ฉัน */}
            {pos && (() => {
              const m = memberBy.get(me)
              return (
                <div ref={meRef} className="absolute z-10 flex flex-col items-center pointer-events-none"
                  style={{ left: (seat ?? pos).x * TILE, top: seat ? seat.y * TILE + seat.sy - 44 : pos.y * TILE + TILE - 62, width: TILE, transition: 'left .12s linear, top .12s linear', zIndex: seat?.behind ? 0 : undefined }}>
                  <NameTag name={myAvatar.nick || L('ฉัน', 'Me')} color={statusDot(m?.slot)} mine />
                  <span className="relative">
                    {voice.meSpeaking && <span className="absolute left-1/2 bottom-0.5 -translate-x-1/2 w-7 h-2.5 rounded-full hd-speaking" />}
                    <AvatarSprite a={myAvatar} facing={seat ? seat.face : myFace} moving={meMoving && !seat} sitting={!!seat} />
                    {voice.micOn && voice.muted && !voice.talking && <span className="absolute right-0 top-3 w-3.5 h-3.5 rounded-full bg-red-600 flex items-center justify-center shadow" title={L('ปิดไมค์อยู่', 'Muted')}><MicOff size={8} className="text-white" /></span>}
                  </span>
                </div>
              )
            })()}
          </div>
        </div>
        </div>
        {/* ใต้แผนที่: แถบเครื่องมือ · จอที่แชร์ · สถานะเสียง · การ์ดของห้อง (เพลง/เสียงสวน/ให้อาหารนก) */}
        <div className="mt-2">
        <div className="flex items-center gap-2 mb-2 text-xs text-gray-500 flex-wrap">
          <span className="inline-flex items-center gap-1"><Keyboard size={12} /> {L('ลูกศร / WASD เดิน · คลิกช่องว่างเพื่อเดินไป', 'Arrows / WASD to walk · click an empty tile to go there')}</span>
          <span className="ml-auto inline-flex items-center gap-1"><Users size={12} /> {L(`ออนไลน์ ${online.length + (pos ? 1 : 0)} คน`, `${online.length + (pos ? 1 : 0)} online`)}</span>
          {/* สลับ 2D / 3D */}
          <button onClick={() => pick3d(!view3d)} title={view3d ? L('กลับไปมุมมอง 2D', 'Back to 2D view') : L('มุมมอง 3D — ลากเพื่อหมุนกล้อง · ล้อเมาส์ซูม · คลิกพื้นเพื่อเดิน', '3D view — drag to rotate · scroll to zoom · click floor to walk')}
            className={`px-2.5 py-1 rounded-full border ${view3d ? 'bg-primary-600 text-white border-primary-600' : 'border-gray-200 dark:border-gray-700 hover:border-primary-400 hover:text-primary-600'}`}>
            {view3d ? '🗺️ 2D' : '🧊 3D'}
          </button>
          {/* ย่อ/ขยายแผนที่ */}
          <span className="inline-flex items-center rounded-full border border-gray-200 dark:border-gray-700 overflow-hidden">
            <button onClick={() => stepZoom(-0.1)} title={L('ย่อแผนที่', 'Zoom out')} className="px-2 py-1 hover:bg-gray-100 dark:hover:bg-gray-800">−</button>
            <button onClick={() => pickZoom(zoomPref === 'fit' ? 1 : 'fit')} title={zoomPref === 'fit' ? L('กลับขนาดจริง', 'Actual size') : L('ย่อให้เห็นทั้งออฟฟิศ', 'Fit the whole office')}
              className={`px-2 py-1 border-x border-gray-200 dark:border-gray-700 tabular-nums ${zoomPref === 'fit' ? 'bg-primary-50 text-primary-700 dark:bg-primary-900/30 dark:text-primary-300' : 'hover:bg-gray-100 dark:hover:bg-gray-800'}`}>
              {zoomPref === 'fit' ? L('พอดีจอ', 'Fit') : `${Math.round(zoom * 100)}%`}
            </button>
            <button onClick={() => stepZoom(0.1)} title={L('ขยายแผนที่', 'Zoom in')} className="px-2 py-1 hover:bg-gray-100 dark:hover:bg-gray-800">+</button>
          </span>
          {!decor.decorating && (
            <button onClick={decor.begin} title={L('วางโต๊ะของคุณตรงไหนก็ได้ เลือกแบบโต๊ะ แล้วแต่งด้วยของที่ชอบ — ทุกคนเห็น', 'Place your desk anywhere, pick a style and decorate it — everyone sees it')}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-gray-200 dark:border-gray-700 hover:border-primary-400 hover:text-primary-600">
              🎨 {decor.saved.desk ? L('ตกแต่งโต๊ะ', 'Decorate desk') : L('วางโต๊ะของฉัน', 'Place my desk')}
            </button>
          )}
          {!decor.decorating && (
            <button onClick={() => setDressing(true)} title={L('แต่งตัวละครของคุณ — ผม เสื้อผ้า ของประดับ · ทุกคนเห็น', 'Customize your character — hair, clothes, accessories · everyone sees it')}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-gray-200 dark:border-gray-700 hover:border-primary-400 hover:text-primary-600">
              👤 {L('แต่งตัวละคร', 'Customize character')}
            </button>
          )}
          {/* ปุ่มลัดสัตว์เลี้ยง: วิ่งตาม ⇄ นอนที่โต๊ะ (บันทึกทันที ไม่ต้องเข้าโหมดตกแต่ง) */}
          {!decor.decorating && petsOf(decor.saved).length > 0 && (() => {
            const following = petsOf(decor.saved).some(p => p.follow)
            return (
              <span className="inline-flex rounded-full border border-gray-200 dark:border-gray-700 overflow-hidden" title={L('สัตว์เลี้ยงของฉัน', 'My pets')}>
                <button onClick={() => decor.setPetsFollow(true)}
                  className={`px-2.5 py-1 ${following ? 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300 font-medium' : 'hover:bg-gray-100 dark:hover:bg-gray-800'}`}>🐾 {L('วิ่งตาม', 'Follow')}</button>
                <button onClick={() => decor.setPetsFollow(false)} disabled={!decor.saved.desk}
                  title={decor.saved.desk ? L('ให้นอนรอที่โต๊ะ', 'Sleep at the desk') : L('ต้องวางโต๊ะก่อน สัตว์ถึงจะมีที่นอน', 'Place a desk first so pets have a bed')}
                  className={`px-2.5 py-1 border-l border-gray-200 dark:border-gray-700 disabled:opacity-40 ${!following ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300 font-medium' : 'hover:bg-gray-100 dark:hover:bg-gray-800'}`}>💤 {L('นอนที่โต๊ะ', 'Stay at desk')}</button>
              </span>
            )
          })()}
          {pos && !decor.decorating && (
            <>
              <button onClick={() => requestRobot('clean')} disabled={requesting || myPending}
                title={L('เรียกหุ่นยนต์มากวาดตรงที่คุณยืนอยู่ — ทุกคนเห็นหุ่นเดินมา', 'Call the robot to sweep where you stand — everyone sees it come')}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-gray-200 dark:border-gray-700 hover:border-amber-400 hover:text-amber-600 disabled:opacity-50">
                🧹 {myPending ? L('หุ่นกำลังมา…', 'Robot on the way…') : 'Request Cleaning'}
              </button>
              {hasCoffee && (
                <button onClick={() => requestRobot('coffee')} disabled={requesting || myPending}
                  title={L('ให้หุ่นยนต์ไปกดกาแฟที่มุมกาแฟ แล้วถือมาส่งตรงที่คุณยืนอยู่', 'Have the robot brew coffee at the coffee corner and bring it to you')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-gray-200 dark:border-gray-700 hover:border-amber-700 hover:text-amber-800 disabled:opacity-50">
                  ☕ Request Coffee
                </button>
              )}
            </>
          )}
          {/* เสียง — เปิดไมค์แล้วได้ยินคนเปิดไมค์ที่อยู่ห้องเดียวกัน / โต๊ะใกล้กัน */}
          {!voice.micOn ? (
            <button onClick={joinVoice} title={L(`เข้าร่วมเสียง — คุยกับคนในห้องเดียวกัน หรือโต๊ะในระยะ ${HEAR_RADIUS} ช่อง (เฉพาะคนที่เข้าร่วมเสียง) · ห้องคนเยอะจะเข้าแบบปิดไมค์ไว้ก่อน`, `Join voice — talk with people in the same room or within ${HEAR_RADIUS} tiles (voice participants only) · crowded rooms join muted`)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-primary-600 text-white hover:bg-primary-700">
              <Headphones size={12} /> {L('เข้าร่วมเสียง', 'Join voice')}
            </button>
          ) : (<>
            {/* ปุ่มบอก "สิ่งที่จะเกิดเมื่อกด" ไม่ใช่สถานะ — เดิมป้าย "ไมค์เปิด" ดูเหมือนแค่ป้ายบอก คนเลยหาปุ่มปิดไมค์ไม่เจอ */}
            <button onClick={voice.toggleMute} title={voice.muted ? L('เปิดไมค์ (กด M) · หรือกดค้าง Space เพื่อพูดชั่วคราว', 'Unmute (M) · or hold Space to talk') : L('ปิดไมค์ (กด M) — ยังได้ยินคนอื่นตามปกติ', 'Mute (M) — you can still hear others')}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full font-medium shadow-sm ${voice.muted
                ? (voice.talking ? 'bg-green-600 text-white' : 'bg-red-600 text-white hover:bg-red-700')
                : `border ${voice.meSpeaking ? 'border-green-400 text-green-700 bg-green-50 dark:bg-green-900/20' : 'border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-gray-700 dark:text-gray-200 hover:border-red-400 hover:text-red-600'}`}`}>
              {voice.muted && !voice.talking ? <MicOff size={13} /> : <Mic size={13} />}
              {voice.muted ? (voice.talking ? L('กำลังพูด…', 'Talking…') : L('เปิดไมค์', 'Unmute')) : L('ปิดไมค์', 'Mute')}
              <kbd className={`text-[9px] px-1 rounded ${voice.muted ? 'bg-white/25' : 'bg-gray-100 dark:bg-gray-800 text-gray-500'}`}>M</kbd>
            </button>
            {voice.canShare && (voice.sharing ? (
              <button onClick={voice.stopShare} title={L('หยุดแชร์หน้าจอ', 'Stop screen sharing')} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-red-600 text-white hover:bg-red-700"><MonitorX size={12} /> {L('หยุดแชร์', 'Stop sharing')}</button>
            ) : (
              <button onClick={voice.startShare} title={L('แชร์หน้าจอให้คนที่กำลังคุยด้วย (ห้องเดียวกัน / สายส่วนตัว)', 'Share your screen with people you\'re talking to (same room / private call)')}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-gray-200 dark:border-gray-700 hover:border-primary-400 hover:text-primary-600"><MonitorUp size={12} /> {L('แชร์จอ', 'Share screen')}</button>
            ))}
            <button onClick={voice.stop} title={L('ออกจากเสียง — วางทุกสาย คืนไมค์', 'Leave voice — end all calls, release mic')} className="p-1.5 rounded-full text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20"><PhoneOff size={13} /></button>
          </>)}
          <span className="px-2 py-0.5 rounded-full bg-gray-100 dark:bg-gray-800">{L('คุณอยู่: ', 'You are in: ')}{ZONE_LABEL[myZone]}</span>
        </div>
        {/* จอที่แชร์ — ของคนอื่น (เลือกดูได้) + ตัวอย่างของเราเองว่ากำลังส่งอะไรอยู่ */}
        {(shown || voice.myScreen) && (
          <div ref={stageRef}
            className={`mb-2 rounded-xl overflow-hidden border border-gray-800 bg-black relative ${theaterOn ? 'flex items-center justify-center' : ''}`}
            style={theaterOn ? { height: 'calc(100vh - 12rem)', minHeight: 420 } : undefined}>
            {shown?.screen ? (
              <div onDoubleClick={fullscreen} title={L('ดับเบิลคลิก = เต็มจอ', 'Double-click = fullscreen')} className={theaterOn ? 'w-full h-full' : ''}>
                <ScreenVideo stream={shown.screen} className={theaterOn ? 'w-full h-full object-contain' : 'w-full max-h-[45vh] object-contain'} />
              </div>
            ) : (
              <div className="py-8 pr-44 pl-4 text-xs text-gray-300">
                {connected.length > 0
                  ? <>{L('กำลังแชร์หน้าจอให้ ', 'Sharing your screen with ')}<b>{connected.map(p => nameOf(p.email).split(/\s+/)[0]).join(', ')}</b></>
                  : <>{L('ยังไม่มีใครเห็นจอคุณ — เดินเข้าห้องเดียวกับคนที่เปิดไมค์ หรือขอคุยเสียงในแชทส่วนตัว แล้วเขาจะเห็นเอง', 'Nobody sees your screen yet — walk into a room with someone whose mic is on, or start a voice call in private chat')}</>}
              </div>
            )}
            <div className="absolute top-2 left-2 flex flex-wrap gap-1">
              {screens.map(p => (
                <button key={p.email} onClick={() => setWatching(p.email)}
                  className={`text-[11px] px-2 py-0.5 rounded-full ${shown?.email === p.email ? 'bg-primary-600 text-white' : 'bg-black/60 text-white hover:bg-black/80'}`}>
                  🖥️ {nameOf(p.email)}
                </button>
              ))}
            </div>
            <div className="absolute top-2 right-2 flex gap-1">
              {shown?.screen && (theaterOn ? (
                <button onClick={() => setTheaterOffFor(shown.screen)} title={L('ย่อจอ — กลับไปเห็นแผนที่ออฟฟิศ', 'Shrink — back to the office map')}
                  className="inline-flex items-center gap-1 text-[11px] px-2.5 py-1 rounded-full bg-black/60 text-white hover:bg-black/80"><MapIcon size={12} /> {L('แผนที่', 'Map')}</button>
              ) : (
                <button onClick={() => setTheaterOffFor(null)} title={L('ขยายจอที่แชร์เต็มพื้นที่', 'Expand the shared screen')}
                  className="inline-flex items-center gap-1 text-[11px] px-2.5 py-1 rounded-full bg-black/60 text-white hover:bg-black/80"><Expand size={12} /> {L('ขยาย', 'Expand')}</button>
              ))}
              {shown?.screen && (
                <button onClick={fullscreen} title={L('เต็มจอ (หรือดับเบิลคลิกที่ภาพ) — Esc เพื่อออก', 'Fullscreen (or double-click the image) — Esc to exit')}
                  className="p-1.5 rounded-full bg-black/60 text-white hover:bg-black/80"><Maximize2 size={13} /></button>
              )}
            </div>
            {voice.myScreen && (
              <div className="absolute bottom-2 right-2 w-40 rounded-lg overflow-hidden ring-2 ring-red-500 shadow-lg bg-black">
                <ScreenVideo stream={voice.myScreen} className="w-full" />
                <span className="absolute top-1 left-1 text-[10px] px-1.5 rounded bg-red-600 text-white">{L('● กำลังแชร์', '● Sharing')}</span>
              </div>
            )}
          </div>
        )}
        {myZone === 'focus' && <FocusMusicCard s={music} onChange={changeMusic} ducked={inCall} />}
        {myZone === 'garden' && <GardenSoundCard s={garden} onChange={changeGarden} water={water} ducked={inCall} />}
        {myZone === 'garden' && (
          <div className="mb-2 flex items-center gap-2 text-xs">
            <button onClick={() => setFeed(!feeding)}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border ${feeding ? 'bg-amber-100 border-amber-300 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200' : 'border-gray-200 dark:border-gray-700 hover:border-amber-400 hover:text-amber-700'}`}>
              🌾 {feeding ? L('กำลังให้อาหารนก… (กดอีกครั้งเพื่อหยุด)', 'Feeding birds… (click again to stop)') : L('ให้อาหารนก', 'Feed birds')}
            </button>
            {feeding && <span className="text-gray-500">{L('นกบินมารุมกินแล้ว — เดินออกไปเมื่อไรนกจะแยกย้ายกลับที่เดิม', 'The birds are flocking in — walk away and they\'ll scatter back')}</span>}
          </div>
        )}
        {voice.micOn && voice.muted && (
          <p className="mb-1 text-[11px] text-red-600">{L('🔇 ปิดไมค์อยู่ — คนอื่นไม่ได้ยินคุณ · กดค้าง ', '🔇 Muted — others can\'t hear you · hold ')}<kbd className="px-1 rounded bg-gray-100 dark:bg-gray-800 text-gray-600">Space</kbd>{L(' เพื่อพูดชั่วคราว หรือกด ', ' to talk, or press ')}<kbd className="px-1 rounded bg-gray-100 dark:bg-gray-800 text-gray-600">M</kbd>{L(' เปิดไมค์', ' to unmute')}</p>
        )}
        {voice.micOn && !dm.callWith && (
          <div className="flex items-center gap-1.5 mb-2 text-[11px] flex-wrap">
            {voice.peers.length === 0
              ? <span className="text-gray-400">{L('🎧 ยังไม่มีใครใกล้ ๆ ที่เปิดไมค์ — เดินเข้าห้องเดียวกัน หรือไปยืนข้างโต๊ะเพื่อน', '🎧 No one nearby has their mic on — walk into the same room or stand by a teammate\'s desk')}</span>
              : voice.peers.map(p => (
                <span key={p.email} className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border ${p.state === 'connected' ? (p.speaking ? 'border-green-400 bg-green-50 dark:bg-green-900/20 text-green-700' : 'border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300') : 'border-dashed border-gray-300 text-gray-400'}`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${p.state === 'connected' ? 'bg-green-500' : 'bg-amber-400 animate-pulse'}`} />
                  {nameOf(p.email)}
                  {p.screen && <span title={L('กำลังแชร์หน้าจอ', 'Sharing screen')}>🖥️</span>}
                  {online.find(o => o.email.toLowerCase() === p.email)?.muted && <span title={L('ปิดไมค์อยู่', 'Muted')}>🔇</span>}
                  {p.state === 'connected' ? (p.volume < 1 ? <span className="text-gray-400">· {Math.round(p.volume * 100)}%</span> : null) : <span>{L('· กำลังต่อ…', '· connecting…')}</span>}
                </span>
              ))}
            {connected.length > 0 && <span className="text-gray-400 ml-1">{L('เดินออกห่าง = เสียงเบาลง / วางสายเอง', 'Walk away = quieter / auto hang-up')}</span>}
          </div>
        )}
        </div>
      </div>

      {/* ── แชท ── */}
      <div className="lg:w-80 flex flex-col border border-gray-200 dark:border-gray-800 rounded-2xl overflow-hidden" style={{ minHeight: 320, maxHeight: theaterOn ? 'calc(100vh - 8rem)' : '70vh' }}>
        {decor.decorating ? (
          <DecorPanel draft={decor.draft} kind={decor.kind} pickKind={decor.pickKind} selectedLabel={decor.selectedLabel}
            hasSelection={!!decor.selectedItem} act={decor.act} movingDesk={decor.movingDesk} startMoveDesk={decor.startMoveDesk}
            releaseDesk={decor.releaseDesk} dirty={decor.dirty} saving={decor.saving} save={decor.save} cancel={decor.cancel}
            deskStyle={decor.deskStyle} pickDeskStyle={decor.pickDeskStyle} turnDesk={decor.turnDesk}
            togglePet={decor.togglePet} togglePetFollow={decor.togglePetFollow} />
        ) : (<>
        <div className="flex text-xs border-b border-gray-200 dark:border-gray-800 items-stretch">
          <button onClick={() => setTab('all')} className={`flex-1 py-2 ${tab === 'all' ? 'bg-primary-50 dark:bg-primary-900/20 text-primary-700 dark:text-primary-300 font-semibold' : 'text-gray-500'}`}>{L('ทั้งออฟฟิศ', 'Whole office')}</button>
          <button onClick={() => setTab(myZone)} className={`flex-1 py-2 ${tab !== 'all' && tab !== 'dm' ? 'bg-primary-50 dark:bg-primary-900/20 text-primary-700 dark:text-primary-300 font-semibold' : 'text-gray-500'}`}>
            {ZONE_LABEL[myZone]} ({inMyZone.length + 1})
          </button>
          <button onClick={() => setTab('dm')} className={`flex-1 py-2 relative ${tab === 'dm' ? 'bg-primary-50 dark:bg-primary-900/20 text-primary-700 dark:text-primary-300 font-semibold' : 'text-gray-500'}`}>
            {L('ส่วนตัว', 'Private')}
            {dmUnread > 0 && <span className="ml-1 text-[10px] px-1.5 rounded-full bg-red-500 text-white">{dmUnread}</span>}
          </button>
          {/* กระดิ่ง = เมนูตั้งค่าแจ้งเตือน (กดได้เสมอ: อนุญาต / ปิด-เปิด / ทดสอบ / วิธีแก้เมื่อถูกบล็อก / เสียง) */}
          <NotifyMenu />
        </div>
        {tab === 'dm' ? (
          <OfficeDMPanel me={me} rows={dm.rows} convs={dm.convs} now={dm.now} openWith={dmWith} setOpenWith={setDmWith}
            send={dm.send} markRead={dm.markRead} callWith={dm.callWith} partnerRead={e => receipts.all.get(e.toLowerCase())} onError={onVoiceError}
            people={members.map(mm => ({ email: mm.email, name: mm.name, profileId: mm.profileId, photoFile: mm.photoFile, online: online.some(o => o.email.toLowerCase() === mm.email.toLowerCase()) }))} />
        ) : (<>
        <div className="flex-1 overflow-y-auto p-2 space-y-1.5 bg-gray-50/60 dark:bg-gray-900/40">
          {visibleChat.length === 0 && <p className="text-[11px] text-gray-400 text-center py-6">{tab === 'all' ? L('ยังไม่มีข้อความ — ทักทายทีมได้เลย', 'No messages yet — say hi to the team') : L(`ข้อความในนี้เห็นเฉพาะคนที่อยู่${ZONE_LABEL[myZone]}`, `Only people in ${ZONE_LABEL[myZone]} see messages here`)}</p>}
          {visibleChat.map(c => {
            const mine = (c.UserEmail ?? '').toLowerCase() === me
            const { text: body, meta } = decodeMsg(c.Message || c.Title)
            const readers = mine ? readersOf(receipts.all, c.Room ?? '', c.id, me) : []
            const who = mine ? 'คุณ' : nickOf((c.UserEmail ?? '').toLowerCase(), c.UserName)
            return (
              <div key={c.id} data-chat-id={c.id} className={`group flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                {!mine && <span className="text-[10px] text-gray-400 px-1">{c.UserName}</span>}
                <div className={`flex items-center gap-1 max-w-[90%] ${mine ? 'flex-row-reverse' : ''}`}>
                  <div className={`min-w-0 px-2.5 py-1.5 rounded-2xl text-xs whitespace-pre-wrap break-words ${mine ? 'bg-primary-600 text-white rounded-br-sm' : 'bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-100 rounded-bl-sm border border-gray-100 dark:border-gray-700'}`}>
                    {meta.reply && <ReplyQuote reply={meta.reply} mine={mine} onJump={id => document.querySelector(`[data-chat-id="${id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })} />}
                    {body}
                    {meta.files?.map(f => <ChatAttachment key={f} list={CHAT_LIST} itemId={c.id} name={f} mine={mine} />)}
                  </div>
                  <button onClick={() => setReply({ id: c.id, who, text: snippet(body) })} title={L('ตอบกลับข้อความนี้', 'Reply to this message')}
                    className="shrink-0 p-1 rounded-full text-gray-400 opacity-0 group-hover:opacity-100 hover:text-primary-600 hover:bg-gray-100 dark:hover:bg-gray-800"><CornerUpLeft size={12} /></button>
                </div>
                <span className="text-[9px] text-gray-300 px-1">
                  {fmtClock(c.Created)}
                  {mine && readers.length > 0 && (
                    <span className="ml-1 text-primary-500" title={`${L('อ่านแล้ว', 'Read by')}: ${readers.map(e => nickOf(e, online.find(o => o.email.toLowerCase() === e)?.UserName ?? memberBy.get(e)?.name ?? e)).join(', ')}`}>✓✓ {L('อ่านแล้ว', 'Read')} {readers.length}</span>
                  )}
                </span>
              </div>
            )
          })}
          <div ref={chatEndRef} />
        </div>
        <ChatComposer placeholder={tab === 'all' ? L('พิมพ์ถึงทั้งออฟฟิศ…', 'Message the whole office…') : L(`พิมพ์ถึงคนใน${ZONE_LABEL[myZone]}…`, `Message people in ${ZONE_LABEL[myZone]}…`)}
          busy={sending} reply={reply} onCancelReply={() => setReply(null)} onSend={submit} onError={msg => cb.current.onError(msg)} />
        </>)}
        </>)}
      </div>
    </div>
  )
}
