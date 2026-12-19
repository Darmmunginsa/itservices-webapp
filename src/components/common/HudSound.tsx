import { useEffect, useState } from 'react'
import { Volume2, VolumeX } from 'lucide-react'
import { L } from '../../i18n/labels'

// เสียง "ติ๊ก" เบา ๆ เวลาเมาส์ผ่านปุ่ม/การ์ด/แถวใน HUD — สังเคราะห์ด้วย Web Audio ไม่ต้องโหลดไฟล์เสียง
const KEY = 'hudSoundLv'
const LEVELS = [0, 0.12, 0.35, 0.8]   // ปิด / เบา / กลาง / ดัง
const names = () => [L('ปิด', 'Off'), L('เบา', 'Low'), L('กลาง', 'Medium'), L('ดัง', 'Loud')]
let ctx: AudioContext | null = null
let last = 0

function tick(vol: number) {
  const now = performance.now()
  if (now - last < 45) return
  last = now
  try {
    ctx = ctx ?? new AudioContext()
    if (ctx.state === 'suspended') { void ctx.resume(); return }
    const t = ctx.currentTime
    const o = ctx.createOscillator(), g = ctx.createGain()
    o.type = 'triangle'
    o.frequency.setValueAtTime(1400, t)
    o.frequency.exponentialRampToValueAtTime(700, t + 0.06)
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(vol, t + 0.005)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09)
    o.connect(g).connect(ctx.destination)
    o.start(t); o.stop(t + 0.1)
  } catch { /* เบราว์เซอร์ไม่รองรับ */ }
}

const TARGET = 'button, a, [role="button"], [data-pid], li, tr, input, select, textarea'

export function HudSound({ root }: { root: React.RefObject<HTMLElement | null> }) {
  const [lv, setLv] = useState(() => { const n = Number(localStorage.getItem(KEY) ?? 2); return n >= 0 && n < LEVELS.length ? n : 2 })
  const on = lv > 0
  useEffect(() => {
    localStorage.setItem(KEY, String(lv))
    const el = root.current
    if (!on || !el) return
    let cur: Element | null = null
    const over = (e: PointerEvent) => {
      const t = (e.target as Element | null)?.closest(TARGET) ?? null
      if (t === cur) return
      cur = t
      if (t && el.contains(t)) tick(LEVELS[lv])
    }
    // เบราว์เซอร์อนุญาตให้เล่นเสียงหลังผู้ใช้คลิกครั้งแรกเท่านั้น
    const unlock = () => { ctx = ctx ?? new AudioContext(); void ctx.resume() }
    el.addEventListener('pointerover', over)
    window.addEventListener('pointerdown', unlock, { once: true })
    return () => { el.removeEventListener('pointerover', over); window.removeEventListener('pointerdown', unlock) }
  }, [on, lv, root])
  return (
    <button type="button" title={L(`เสียงเมื่อชี้: ${names()[lv]} (คลิกเพื่อเปลี่ยน)`, `Hover sound: ${names()[lv]} (click to change)`)}
      onClick={() => { const n = (lv + 1) % LEVELS.length; setLv(n); if (n) { last = 0; tick(LEVELS[n]) } }}
      className={`flex items-center gap-1 p-1.5 rounded hover:bg-cyan-400/10 ${on ? 'text-cyan-300' : 'text-cyan-300/40'}`}>
      {on ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
      <span className="flex items-end gap-[2px] h-3">
        {[1, 2, 3].map(i => <span key={i} className={`w-[3px] rounded-sm ${i <= lv ? 'bg-cyan-300' : 'bg-cyan-300/20'}`} style={{ height: 4 + i * 3 }} />)}
      </span>
    </button>
  )
}
