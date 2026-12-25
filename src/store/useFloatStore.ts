import { create } from 'zustand'
import { spUpdate } from '../services/sharepoint'

// หน้าต่างงานลอย (Ticket / Incident / Task) — เปิดค้างไว้ทำคู่กับหน้าอื่น จำไว้ข้ามการรีเฟรช
export type FloatKind = 'ticket' | 'incident' | 'task' | 'clip' | 'board' | 'team' | 'page'   // board = กระดานจดทั้งกระดาน (id 0)
export interface FloatWin {
  key: string            // `${kind}-${id}`
  kind: FloatKind
  id: number             // ticket/incident id · task = id ของ Task
  path?: string          // page: หน้าใดก็ได้ในแอป (เปิดจากช่องค้นหาใน HUD)
  projectId?: number     // task: โครงการที่ Task อยู่ (หน้าต่างแสดงแท็บ Tasks ของโครงการนั้น)
  title: string
  x: number; y: number; w: number; h: number
  min?: boolean
}

const KEY = 'floatWins'
const load = (): FloatWin[] => { try { return JSON.parse(localStorage.getItem(KEY) || '[]') } catch { return [] } }
// เก็บในเครื่อง + ขึ้น SharePoint (HD_AgentProfiles.FloatJSON) แบบหน่วงเวลา — Logout / เปลี่ยนเครื่องแล้วยังอยู่ เหมือนงานที่ปักหมุด
let profileId: number | undefined
let timer: ReturnType<typeof setTimeout> | null = null
let lastSent = ''
const save = (w: FloatWin[]) => {
  localStorage.setItem(KEY, JSON.stringify(w))
  if (!profileId) return
  if (timer) clearTimeout(timer)
  const id = profileId
  // ค่าเดิมกับที่ส่งล่าสุด → ไม่ต้องยิงซ้ำ (คลิกหน้าต่างเพื่อดึงขึ้นหน้าเกิดบ่อยมาก)
  timer = setTimeout(() => {
    const json = JSON.stringify(w)
    if (json === lastSent) return
    lastSent = json
    spUpdate('HD_AgentProfiles', id, { FloatJSON: json }).catch(() => { lastSent = '' /* ยังไม่มีคอลัมน์ → ใช้ในเครื่องอย่างเดียว */ })
  }, 2500)
}

interface S {
  wins: FloatWin[]
  open: (w: Pick<FloatWin, 'kind' | 'id' | 'title' | 'projectId' | 'path'>) => void
  close: (key: string) => void
  patch: (key: string, p: Partial<FloatWin>) => void
  front: (key: string) => void
  /** ตอนล็อกอิน: ผูกกับโปรไฟล์ และดึงชุดหน้าต่างที่เก็บไว้บน SharePoint (ถ้ามี) */
  hydrate: (id: number | undefined, json: string | undefined) => void
}

export const useFloatStore = create<S>((set, get) => ({
  wins: load(),
  hydrate: (id, json) => {
    profileId = id
    if (json === undefined) return          // ไม่มีคอลัมน์ → คงของในเครื่องไว้
    try {
      const w = JSON.parse(json || '[]') as FloatWin[]
      if (Array.isArray(w)) { localStorage.setItem(KEY, JSON.stringify(w)); set({ wins: w }) }
    } catch { /* ignore */ }
  },
  open: ({ kind, id, title, projectId, path }) => {
    const key = `${kind}-${id}`
    const wins = get().wins
    const had = wins.find(w => w.key === key)
    // เปิดซ้ำ = ดึงมาหน้าสุดและกางออก
    const next = had
      ? [...wins.filter(w => w.key !== key), { ...had, min: false, title }]
      : [...wins, {
          key, kind, id, title, projectId, path,
          w: kind === 'page' ? 720 : 440, h: kind === 'page' ? 620 : 580,
          x: Math.max(16, window.innerWidth - 460 - wins.length * 28),
          y: Math.max(16, window.innerHeight - 600 - wins.length * 28),
        }].slice(-5)   // เปิดพร้อมกันได้สูงสุด 5 หน้าต่าง
    save(next); set({ wins: next })
  },
  close: key => { const next = get().wins.filter(w => w.key !== key); save(next); set({ wins: next }) },
  patch: (key, p) => { const next = get().wins.map(w => (w.key === key ? { ...w, ...p } : w)); save(next); set({ wins: next }) },
  front: key => {
    const wins = get().wins
    if (wins[wins.length - 1]?.key === key) return
    const w = wins.find(x => x.key === key)
    if (w) { const next = [...wins.filter(x => x.key !== key), w]; save(next); set({ wins: next }) }
  },
}))
