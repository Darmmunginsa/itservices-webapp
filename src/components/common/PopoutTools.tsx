import { useEffect, useState } from 'react'
import { RulerButton } from './ReadingRuler'
import { L } from '../../i18n/labels'

// แถบเครื่องมือมุมขวาล่างของหน้าต่างที่ดึงไปอีกจอ — ขนาดตัวอักษร (A− / % / A+) + ไม้บรรทัด
const ZOOMS = [0.8, 0.9, 1, 1.1, 1.25, 1.4, 1.6]
const KEY = 'popoutZoom'

export function PopoutTools({ hud }: { hud: boolean }) {
  const [z, setZ] = useState(() => { const n = Number(localStorage.getItem(KEY)); return ZOOMS.includes(n) ? n : 1 })
  useEffect(() => {
    localStorage.setItem(KEY, String(z))
    const h = document.documentElement
    h.style.zoom = String(z)
    // zoom < 100% ทำให้เนื้อหาสั้นกว่าจอ → ระบายสีพื้นของ html ให้ต่อเนื่อง ไม่เหลือแถบขาวด้านล่าง
    h.style.background = hud ? '#020617' : 'var(--app-bg)'
    return () => { h.style.zoom = ''; h.style.background = '' }
  }, [z, hud])
  const step = (d: number) => setZ(v => ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, ZOOMS.indexOf(v) + d))])
  const cls = hud
    ? 'bg-slate-950/90 border-cyan-400/40 text-cyan-200 shadow-[0_0_12px_rgba(34,211,238,.25)]'
    : 'bg-white/90 dark:bg-gray-900/90 border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 shadow'
  return (
    <div className={`no-print fixed bottom-3 right-3 z-[9990] flex items-center gap-0.5 rounded-lg border px-1 text-xs ${cls}`}>
      <button type="button" onClick={() => step(-1)} className="px-1.5 py-1.5 hover:opacity-70" title={L('ตัวอักษรเล็กลง', 'Smaller text')}>A−</button>
      <button type="button" onClick={() => setZ(1)} className="px-1 py-1.5 tabular-nums hover:opacity-70" title={L('กลับเป็น 100%', 'Reset to 100%')}>{Math.round(z * 100)}%</button>
      <button type="button" onClick={() => step(1)} className="px-1.5 py-1.5 hover:opacity-70" title={L('ตัวอักษรใหญ่ขึ้น', 'Larger text')}>A+</button>
      <RulerButton />
    </div>
  )
}
