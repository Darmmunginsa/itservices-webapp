import { useEffect, useState } from 'react'
import { Volume2, VolumeX } from 'lucide-react'

// เสียง "ติ๊ก" เบา ๆ เวลาเมาส์ผ่านปุ่ม/การ์ด/แถวใน HUD — สังเคราะห์ด้วย Web Audio ไม่ต้องโหลดไฟล์เสียง
const KEY = 'hudSound'
let ctx: AudioContext | null = null
let last = 0

function tick() {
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
    g.gain.exponentialRampToValueAtTime(0.35, t + 0.005)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09)
    o.connect(g).connect(ctx.destination)
    o.start(t); o.stop(t + 0.1)
  } catch { /* เบราว์เซอร์ไม่รองรับ */ }
}

const TARGET = 'button, a, [role="button"], [data-pid], li, tr, input, select, textarea'

export function HudSound({ root }: { root: React.RefObject<HTMLElement | null> }) {
  const [on, setOn] = useState(() => localStorage.getItem(KEY) !== '0')
  useEffect(() => {
    localStorage.setItem(KEY, on ? '1' : '0')
    const el = root.current
    if (!on || !el) return
    let cur: Element | null = null
    const over = (e: PointerEvent) => {
      const t = (e.target as Element | null)?.closest(TARGET) ?? null
      if (t === cur) return
      cur = t
      if (t && el.contains(t)) tick()
    }
    // เบราว์เซอร์อนุญาตให้เล่นเสียงหลังผู้ใช้คลิกครั้งแรกเท่านั้น
    const unlock = () => { ctx = ctx ?? new AudioContext(); void ctx.resume() }
    el.addEventListener('pointerover', over)
    window.addEventListener('pointerdown', unlock, { once: true })
    return () => { el.removeEventListener('pointerover', over); window.removeEventListener('pointerdown', unlock) }
  }, [on, root])
  return (
    <button type="button" onClick={() => setOn(v => !v)} title={on ? 'ปิดเสียงเมื่อชี้' : 'เปิดเสียงเมื่อชี้'}
      className={`p-1.5 rounded hover:bg-cyan-400/10 ${on ? 'text-cyan-300' : 'text-cyan-300/40'}`}>
      {on ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
    </button>
  )
}
