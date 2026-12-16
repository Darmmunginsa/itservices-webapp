import { createContext, useContext } from 'react'
import { useNavigate, type NavigateOptions } from 'react-router-dom'

// หน้าเดียวกันฝังใน Project HUD ได้ — ถ้าอยู่ใน HUD ให้ HUD เปิดปลายทางในพื้นที่ทำงานแทนการเปลี่ยนหน้า
export const HudOpenContext = createContext<((path: string) => void) | null>(null)

/** ใช้แทน useNavigate ในหน้าที่ฝังใน HUD ได้ */
export function useHudNavigate() {
  const navigate = useNavigate()
  const hudOpen = useContext(HudOpenContext)
  return (path: string, opts?: NavigateOptions) => (hudOpen ? hudOpen(path) : navigate(path, opts))
}
