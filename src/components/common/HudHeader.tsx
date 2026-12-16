import { useEffect, useState, type ReactNode } from 'react'
import { NotificationBell } from '../layout/NotificationBell'
import { ProfileMenu } from '../layout/ProfileMenu'

// แถบหัวสไตล์ HUD — วงแหวนหมุน + ชื่อ + นาฬิกาเดินทุกวินาที (แยก component ไว้ ไม่ให้ทั้งหน้า render ใหม่ทุกวินาที)
export function HudHeader({ kicker, title, sub, ring, right }: { kicker: string; title: ReactNode; sub?: ReactNode; ring?: ReactNode; right?: ReactNode }) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t) }, [])
  return (
    <header className="relative flex flex-wrap items-center gap-4 px-4 md:px-6 pt-4">
      <div className="relative w-14 h-14 flex items-center justify-center shrink-0">
        <svg viewBox="0 0 100 100" className="absolute inset-0 hud-spin"><circle cx="50" cy="50" r="47" fill="none" stroke="#22d3ee" strokeOpacity=".5" strokeDasharray="10 6 2 6" /></svg>
        <svg viewBox="0 0 100 100" className="absolute -inset-2 hud-spin-r" style={{ width: 'calc(100% + 16px)', height: 'calc(100% + 16px)' }}><circle cx="50" cy="50" r="48" fill="none" stroke="#22d3ee" strokeOpacity=".25" strokeDasharray="1 5" /></svg>
        {ring}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[10px] tracking-[.4em] text-cyan-400/70 font-mono">{kicker}</p>
        <h1 className="truncate text-xl md:text-2xl font-bold tracking-wide text-cyan-100" style={{ textShadow: '0 0 12px rgba(34,211,238,.5)' }}>{title}</h1>
        {sub && <p className="text-[11px] text-cyan-300/60 truncate">{sub}</p>}
      </div>
      {right}
      <div className="text-right font-mono">
        <p className="text-2xl tabular-nums text-cyan-100" style={{ textShadow: '0 0 10px rgba(34,211,238,.5)' }}>{now.toLocaleTimeString('th-TH', { hour12: false })}</p>
        <p className="text-[10px] text-cyan-400/70">{now.toLocaleDateString('th-TH', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</p>
      </div>
      <div className="flex items-center gap-2"><NotificationBell /><ProfileMenu /></div>
    </header>
  )
}
