import { create } from 'zustand'
import type { UserProfile } from '../types/common'
import type { DateMatch } from '../utils/detectDates'
import { spUpdate } from '../services/sharepoint'

export type AccentColor = 'blue' | 'teal' | 'violet' | 'rose' | 'amber'

interface Toast {
  id: string
  type: 'success' | 'error' | 'info'
  message: string
}

interface AppState {
  user: UserProfile | null
  /** หน้าที่ผู้ใช้ปัจจุบันเข้าได้ (null = ยังโหลดไม่เสร็จ) */
  allowedPages: Set<string> | null
  /** หน้าที่ Admin ติ๊ก "แก้ไข" ให้รายคน (ใช้ผ่าน hooks/useCanEdit) */
  editPages: Set<string> | null
  permSource: 'admin' | 'user' | 'none' | 'fallback' | null
  setPermissions: (pages: Set<string>, source: 'admin' | 'user' | 'none' | 'fallback', edit?: Set<string>) => void
  lang: 'th' | 'en'
  setLang: (l: 'th' | 'en') => void
  isDarkMode: boolean
  accentColor: AccentColor
  customAccent: string | null
  customBg: string | null
  cardBg: string | null
  cardOpacity: number
  mobileNavOpen: boolean
  /** เมนูซ้ายหดเหลือไอคอน (จำไว้ในเครื่อง) */
  navMini: boolean
  toggleNavMini: () => void
  toasts: Toast[]
  /** นับครั้งที่ปิดงานสำเร็จ — ขยับทีไร Celebration ยิงพลุรอบใหม่ */
  celebration: number
  /** always = เอาพลุเสมอ · auto = ตามค่าเครื่อง · off = ไม่เอา */
  celebrationFx: 'always' | 'auto' | 'off' 
  /** token ตายกลางทาง — ต้องบอกผู้ใช้ ไม่ใช่ปล่อยให้หน้าจอว่าง */
  sessionExpired: boolean
  setUser: (user: UserProfile | null) => void
  toggleDarkMode: () => void
  setAccentColor: (color: AccentColor) => void
  setCustomAccent: (hex: string | null) => void
  setCustomBg: (hex: string | null) => void
  setCardStyle: (hex: string | null, opacity: number) => void
  setMobileNavOpen: (open: boolean) => void
  addToast: (type: Toast['type'], message: string) => void
  celebrate: () => void
  setCelebrationFx: (m: 'always' | 'auto' | 'off') => void
  markSessionExpired: () => void
  removeToast: (id: string) => void
  dateTaskModal: DateMatch | null
  openDateTaskModal: (match: DateMatch) => void
  closeDateTaskModal: () => void
}

function applyAccent(color: AccentColor) {
  if (color === 'blue') {
    document.documentElement.removeAttribute('data-accent')
  } else {
    document.documentElement.setAttribute('data-accent', color)
  }
}

function loadAccent(email?: string): AccentColor {
  const key = email ? `accent_${email}` : 'accent'
  return (localStorage.getItem(key) as AccentColor) ?? 'blue'
}

// ── Custom theme (free color picker) ──
function hexToRgb(h: string): [number, number, number] {
  h = h.replace('#', '')
  if (h.length === 3) h = h.split('').map(c => c + c).join('')
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
}
function mix([r, g, b]: [number, number, number], t: number, target: number): string {
  const m = (c: number) => Math.round(c + (target - c) * t)
  return `#${[m(r), m(g), m(b)].map(x => x.toString(16).padStart(2, '0')).join('')}`
}
// Generate primary-50..950 from a base color (treated as 600), apply to :root
function applyCustomAccent(hex: string | null) {
  const root = document.documentElement
  const vars = ['--primary-50','--primary-100','--primary-200','--primary-300','--primary-400','--primary-500','--primary-600','--primary-700','--primary-800','--primary-900','--primary-950']
  if (!hex) { vars.forEach(v => root.style.removeProperty(v)); return }
  const rgb = hexToRgb(hex)
  const scale: Record<string, string> = {
    '--primary-50':  mix(rgb, 0.92, 255),
    '--primary-100': mix(rgb, 0.82, 255),
    '--primary-200': mix(rgb, 0.65, 255),
    '--primary-300': mix(rgb, 0.45, 255),
    '--primary-400': mix(rgb, 0.22, 255),
    '--primary-500': mix(rgb, 0.08, 255),
    '--primary-600': hex,
    '--primary-700': mix(rgb, 0.18, 0),
    '--primary-800': mix(rgb, 0.34, 0),
    '--primary-900': mix(rgb, 0.50, 0),
    '--primary-950': mix(rgb, 0.66, 0),
  }
  Object.entries(scale).forEach(([k, v]) => root.style.setProperty(k, v))
}
// สีพื้น/การ์ดที่ตั้งเองใช้ได้เฉพาะโหมดที่ "เข้ากัน" — พื้นเข้มในโหมดสว่าง (หรือกลับกัน) ทำให้ตัวหนังสืออ่านไม่ออก
// ไม่ลบค่าที่ผู้ใช้ตั้งไว้ แค่ไม่ใช้ในโหมดที่ไม่เข้ากัน สลับกลับมาก็ได้สีเดิม
// ตั้งคลาส dark ก่อนค่าเริ่มต้นของ store จะใส่สีพื้น/การ์ด (fitsMode อ่านจากคลาสนี้)
if (typeof localStorage !== 'undefined' && localStorage.getItem('darkMode') === 'true') document.documentElement.classList.add('dark')
function fitsMode(hex: string): boolean {
  const [r, g, b] = hexToRgb(hex)
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255
  return document.documentElement.classList.contains('dark') ? lum < 0.42 : lum > 0.6
}
let _bg: string | null = null, _card: [string | null, number] = [null, 100]
function reapplyThemeColors() { applyCustomBg(_bg); applyCardStyle(..._card) }
function applyCustomBg(hex: string | null) {
  const root = document.documentElement
  _bg = hex
  if (!hex || !fitsMode(hex)) root.style.removeProperty('--app-bg')
  else root.style.setProperty('--app-bg', hex)
}
// Card background (hex) + opacity (0-100). Sets --card-bg (rgba) + --card-blur.
function applyCardStyle(hex: string | null, opacity: number) {
  const root = document.documentElement
  _card = [hex, opacity]
  if (!hex || !fitsMode(hex)) {
    root.style.removeProperty('--card-bg')
    root.style.removeProperty('--card-blur')
    return
  }
  const [r, g, b] = hexToRgb(hex)
  const a = Math.max(0, Math.min(100, opacity)) / 100
  root.style.setProperty('--card-bg', `rgba(${r},${g},${b},${a})`)
  root.style.setProperty('--card-blur', a < 0.95 ? 'blur(8px)' : 'none')
}

// ── Sync ธีมขึ้น HD_AgentProfiles (ตามผู้ใช้ทุกเครื่อง) ──
interface ThemeSnapshot {
  isDarkMode: boolean
  accentColor: AccentColor
  customAccent: string | null
  customBg: string | null
  cardBg: string | null
  cardOpacity: number
}
let _themeSaveTimer: ReturnType<typeof setTimeout> | null = null
function persistTheme(snapshot: ThemeSnapshot, profileId?: number) {
  if (!profileId) return  // EndUser ไม่มี profile → ใช้ localStorage อย่างเดียว
  if (_themeSaveTimer) clearTimeout(_themeSaveTimer)
  _themeSaveTimer = setTimeout(() => {
    spUpdate('HD_AgentProfiles', profileId, { ThemeJSON: JSON.stringify(snapshot) }).catch(() => {})
  }, 600)  // debounce — กัน spam ตอนลาก slider
}
// อ่าน snapshot ปัจจุบันจาก store แล้ว sync ขึ้น SharePoint
function syncTheme(get: () => AppState) {
  const s = get()
  persistTheme({
    isDarkMode: s.isDarkMode,
    accentColor: s.accentColor,
    customAccent: s.customAccent,
    customBg: s.customBg,
    cardBg: s.cardBg,
    cardOpacity: s.cardOpacity,
  }, s.user?.agentProfile?.id)
}

export const useAppStore = create<AppState>((set, get) => ({
  user: null,
  allowedPages: null,
  editPages: null,
  permSource: null,
  setPermissions: (pages, source, edit) => set({ allowedPages: pages, permSource: source, editPages: edit ?? new Set() }),
  lang: (localStorage.getItem('lang') as 'th' | 'en') || 'th',
  setLang: (l) => { localStorage.setItem('lang', l); set({ lang: l }) },
  isDarkMode: localStorage.getItem('darkMode') === 'true',
  mobileNavOpen: false,
  navMini: localStorage.getItem('navMini') === '1',
  accentColor: (() => {
    const saved = (localStorage.getItem('accent') as AccentColor) ?? 'blue'
    applyAccent(saved)
    return saved
  })(),
  customAccent: (() => {
    const v = localStorage.getItem('customAccent'); if (v) applyCustomAccent(v); return v
  })(),
  customBg: (() => {
    const v = localStorage.getItem('customBg'); if (v) applyCustomBg(v); return v
  })(),
  cardBg: (() => {
    const v = localStorage.getItem('cardBg') || null
    const op = Number(localStorage.getItem('cardOpacity') ?? '100')
    if (v) applyCardStyle(v, op)
    return v
  })(),
  cardOpacity: Number(localStorage.getItem('cardOpacity') ?? '100'),
  toasts: [],
  celebration: 0,
  sessionExpired: false,
  // ตั้งต้นเป็น always เพราะเจ้าของระบบขอไว้ชัดเจน — ใครไม่ไหวปิดได้จากเมนูโปรไฟล์
  celebrationFx: ((localStorage.getItem('celebrationFx') as 'always' | 'auto' | 'off') ?? 'always'),
  dateTaskModal: null,

  setUser: (user) => {
    set({ user })
    if (!user?.email) return

    // 1) ลองโหลดธีมจาก HD_AgentProfiles ก่อน (sync ข้ามเครื่อง)
    const themeJson = user.agentProfile?.ThemeJSON
    if (themeJson) {
      try {
        const t = JSON.parse(themeJson) as Partial<ThemeSnapshot>
        const color = (t.accentColor ?? 'blue') as AccentColor
        const ca = t.customAccent ?? null
        const cb = t.customBg ?? null
        const cardb = t.cardBg ?? null
        const cardo = t.cardOpacity ?? 100
        const dark = !!t.isDarkMode
        // apply + cache ลง localStorage ให้โหลดเร็วครั้งหน้า
        if (dark) document.documentElement.classList.add('dark')
        else document.documentElement.classList.remove('dark')
        applyAccent(color); applyCustomAccent(ca); applyCustomBg(cb); applyCardStyle(cardb, cardo)
        localStorage.setItem('darkMode', String(dark))
        localStorage.setItem('accent', color)
        if (ca) localStorage.setItem('customAccent', ca); else localStorage.removeItem('customAccent')
        if (cb) localStorage.setItem('customBg', cb); else localStorage.removeItem('customBg')
        if (cardb) { localStorage.setItem('cardBg', cardb); localStorage.setItem('cardOpacity', String(cardo)) }
        else { localStorage.removeItem('cardBg'); localStorage.removeItem('cardOpacity') }
        set({ isDarkMode: dark, accentColor: color, customAccent: ca, customBg: cb, cardBg: cardb, cardOpacity: cardo })
        return
      } catch { /* JSON เสีย → ตกไปใช้ localStorage */ }
    }

    // 2) Fallback — โหลดจาก localStorage รายผู้ใช้ (เครื่องเดิม)
    const color = loadAccent(user.email)
    applyAccent(color)
    const ca = localStorage.getItem(`customAccent_${user.email}`) || null
    const cb = localStorage.getItem(`customBg_${user.email}`) || null
    const cardb = localStorage.getItem(`cardBg_${user.email}`) || null
    const cardo = Number(localStorage.getItem(`cardOpacity_${user.email}`) ?? '100')
    applyCustomAccent(ca)
    applyCustomBg(cb)
    applyCardStyle(cardb, cardo)
    set({ accentColor: color, customAccent: ca, customBg: cb, cardBg: cardb, cardOpacity: cardo })
  },

  toggleDarkMode: () => {
    set((s) => {
      const next = !s.isDarkMode
      localStorage.setItem('darkMode', String(next))
      if (next) document.documentElement.classList.add('dark')
      else document.documentElement.classList.remove('dark')
      reapplyThemeColors()
      return { isDarkMode: next }
    })
    syncTheme(get)
  },

  setCustomAccent: (hex) => {
    const email = get().user?.email
    const key = email ? `customAccent_${email}` : 'customAccent'
    if (hex) localStorage.setItem(key, hex); else localStorage.removeItem(key)
    localStorage.setItem('customAccent', hex ?? '')
    if (!hex) localStorage.removeItem('customAccent')
    applyCustomAccent(hex)
    set({ customAccent: hex })
    syncTheme(get)
  },

  setCustomBg: (hex) => {
    const email = get().user?.email
    const key = email ? `customBg_${email}` : 'customBg'
    if (hex) localStorage.setItem(key, hex); else localStorage.removeItem(key)
    localStorage.setItem('customBg', hex ?? '')
    if (!hex) localStorage.removeItem('customBg')
    applyCustomBg(hex)
    set({ customBg: hex })
    syncTheme(get)
  },

  setCardStyle: (hex, opacity) => {
    const email = get().user?.email
    if (hex) {
      localStorage.setItem('cardBg', hex); localStorage.setItem('cardOpacity', String(opacity))
      if (email) { localStorage.setItem(`cardBg_${email}`, hex); localStorage.setItem(`cardOpacity_${email}`, String(opacity)) }
    } else {
      localStorage.removeItem('cardBg'); localStorage.removeItem('cardOpacity')
      if (email) { localStorage.removeItem(`cardBg_${email}`); localStorage.removeItem(`cardOpacity_${email}`) }
    }
    applyCardStyle(hex, opacity)
    set({ cardBg: hex, cardOpacity: opacity })
    syncTheme(get)
  },

  setMobileNavOpen: (open) => set({ mobileNavOpen: open }),
  toggleNavMini: () => set(st => { localStorage.setItem('navMini', st.navMini ? '0' : '1'); return { navMini: !st.navMini } }),

  setAccentColor: (color) => {
    const email = get().user?.email
    if (email) localStorage.setItem(`accent_${email}`, color)
    localStorage.setItem('accent', color)   // key กลาง — ให้ apply ทันทีตอนโหลดก่อน login
    applyAccent(color)
    set({ accentColor: color })
    syncTheme(get)
  },

  addToast: (type, message) => set((s) => {
    const id = crypto.randomUUID()
    setTimeout(() => { s.removeToast(id) }, 4000)
    return { toasts: [...s.toasts, { id, type, message }] }
  }),

  removeToast: (id) => set((s) => ({
    toasts: s.toasts.filter(t => t.id !== id),
  })),

  celebrate: () => set((s) => ({ celebration: s.celebration + 1 })),

  markSessionExpired: () => set({ sessionExpired: true }),

  setCelebrationFx: (m) => { localStorage.setItem('celebrationFx', m); set({ celebrationFx: m }) },

  openDateTaskModal: (match) => set({ dateTaskModal: match }),
  closeDateTaskModal: () => set({ dateTaskModal: null }),
}))
