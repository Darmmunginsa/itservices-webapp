import { create } from 'zustand'

// หน้าต่างงานลอย (Ticket / Incident / Task) — เปิดค้างไว้ทำคู่กับหน้าอื่น จำไว้ข้ามการรีเฟรช
export type FloatKind = 'ticket' | 'incident' | 'task'
export interface FloatWin {
  key: string            // `${kind}-${id}`
  kind: FloatKind
  id: number             // ticket/incident id · task = id ของ Task
  projectId?: number     // task: โครงการที่ Task อยู่ (หน้าต่างแสดงแท็บ Tasks ของโครงการนั้น)
  title: string
  x: number; y: number; w: number; h: number
  min?: boolean
}

const KEY = 'floatWins'
const load = (): FloatWin[] => { try { return JSON.parse(localStorage.getItem(KEY) || '[]') } catch { return [] } }
const save = (w: FloatWin[]) => localStorage.setItem(KEY, JSON.stringify(w))

interface S {
  wins: FloatWin[]
  open: (w: Pick<FloatWin, 'kind' | 'id' | 'title' | 'projectId'>) => void
  close: (key: string) => void
  patch: (key: string, p: Partial<FloatWin>) => void
  front: (key: string) => void
}

export const useFloatStore = create<S>((set, get) => ({
  wins: load(),
  open: ({ kind, id, title, projectId }) => {
    const key = `${kind}-${id}`
    const wins = get().wins
    const had = wins.find(w => w.key === key)
    // เปิดซ้ำ = ดึงมาหน้าสุดและกางออก
    const next = had
      ? [...wins.filter(w => w.key !== key), { ...had, min: false, title }]
      : [...wins, {
          key, kind, id, title, projectId,
          w: 440, h: 580,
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
