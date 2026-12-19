// สีขอบประจำโครงการ — เก็บเป็น hex ในคอลัมน์ AccentColor ของ PM_Projects
// หน้าโครงการ / HUD ใส่ตัวแปร CSS --acc (เลข r g b) ให้คลาส proj-accent / hud-acc เอาไปทาเส้นขอบทั้งหน้า

export const ACCENT_PRESETS = ['#22d3ee', '#3b82f6', '#8b5cf6', '#ec4899', '#ef4444', '#f97316', '#eab308', '#22c55e', '#14b8a6', '#94a3b8']

/** '#22d3ee' → '34 211 238' (ใช้กับ rgb(var(--acc) / .4)) · ค่าไม่ถูกต้อง → undefined */
export function accentRgb(hex?: string | null): string | undefined {
  const m = /^#?([0-9a-f]{6})$/i.exec((hex ?? '').trim())
  if (!m) return undefined
  const n = parseInt(m[1], 16)
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`
}

/** style สำหรับ element ราก — ไม่มีสี = ไม่ใส่อะไร (ใช้สีปกติของระบบ) */
export function accentStyle(hex?: string | null): React.CSSProperties | undefined {
  const rgb = accentRgb(hex)
  return rgb ? ({ '--acc': rgb } as React.CSSProperties) : undefined
}
