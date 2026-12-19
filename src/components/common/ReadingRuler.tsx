import { useEffect, useRef, useState } from 'react'
import { X, GripVertical, Ruler, MousePointer2 } from 'lucide-react'

// ไม้บรรทัด — แถบโปร่งแสงไว้ไล่สายตาตามแถวในตาราง/ข้อความ
// ตัวแถบไม่รับเมาส์ (pointer-events: none) → พิมพ์ คลิก ลากเลือกข้อความ Copy ได้ตามปกติ
// จับได้เฉพาะ "ด้ามจับ" ซ้ายสุด (ลากย้าย) กับมุมขวาล่าง (ย่อขยาย) · เปิด/ปิด: ปุ่มไม้บรรทัด หรือ Alt+R

const KEY = 'readingRuler'
type St = { on: boolean; x: number; y: number; w: number; h: number; c: number; f: boolean }   // f = เลื่อนตามเมาส์
const COLORS = ['250 204 21', '34 211 238', '244 114 182', '74 222 128']
const init = (): St => { try { return { on: false, x: 0, y: 300, w: 0, h: 28, c: 0, f: true, ...JSON.parse(localStorage.getItem(KEY) || '{}') } } catch { return { on: false, x: 0, y: 300, w: 0, h: 28, c: 0, f: true } } }

export function RulerButton({ className = '' }: { className?: string }) {
  return <button type="button" onClick={() => window.dispatchEvent(new Event('hd-ruler-toggle'))} title="ไม้บรรทัด (Alt+R)" className={`p-1.5 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 ${className}`}><Ruler size={16} /></button>
}

export function ReadingRuler() {
  const [s, setS] = useState<St>(init)
  const op = useRef<{ mode: 'move' | 'size'; sx: number; sy: number; o: St } | null>(null)
  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(s)) }, [s])
  useEffect(() => {
    const t = () => setS(p => ({ ...p, on: !p.on }))
    // Alt+R เปิด/ปิด · Alt+F สลับ ตามเมาส์ ↔ ตรึง (ตรึงไว้ที่แถวปัจจุบันเพื่อเอาเมาส์ไปทำอย่างอื่น)
    const k = (e: KeyboardEvent) => {
      if (!e.altKey) return
      if (e.key === 'r' || e.key === 'R') { e.preventDefault(); t() }
      else if (e.key === 'f' || e.key === 'F') { e.preventDefault(); setS(p => (p.on ? { ...p, f: !p.f } : p)) }
    }
    window.addEventListener('hd-ruler-toggle', t); window.addEventListener('keydown', k)
    return () => { window.removeEventListener('hd-ruler-toggle', t); window.removeEventListener('keydown', k) }
  }, [])
  // โหมดตามเมาส์: แถบเลื่อนขึ้นลงให้กึ่งกลางอยู่ที่ตัวชี้ (แนวนอนอยู่ที่เดิม) — หยุดตามระหว่างลากด้ามจับ
  useEffect(() => {
    if (!s.on || !s.f) return
    let raf = 0
    const mv = (e: PointerEvent) => {
      if (op.current) return
      cancelAnimationFrame(raf)
      // ขยับเฉพาะตอนเมาส์ออกนอกแถบ (เผื่อขอบ 6px) — เมาส์ขยับในแถวเดิม แถบนิ่ง ไม่สั่นตาม
      raf = requestAnimationFrame(() => setS(p => {
        const top = p.y, bot = p.y + p.h
        if (e.clientY >= top - 6 && e.clientY <= bot + 6) return p
        return { ...p, y: e.clientY - p.h / 2 }
      }))
    }
    window.addEventListener('pointermove', mv)
    return () => { window.removeEventListener('pointermove', mv); cancelAnimationFrame(raf) }
  }, [s.on, s.f])
  if (!s.on) return null

  const vw = window.innerWidth
  const w = s.w > 0 ? Math.min(s.w, vw) : vw          // 0 = ยาวเต็มจอ
  const x = Math.min(Math.max(0, s.x), vw - 60)
  const y = Math.min(Math.max(0, s.y), window.innerHeight - s.h)
  const rgb = COLORS[s.c % COLORS.length]

  function down(mode: 'move' | 'size', e: React.PointerEvent) {
    e.preventDefault(); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    op.current = { mode, sx: e.clientX, sy: e.clientY, o: { ...s, x, y, w } }
  }
  const move = (e: React.PointerEvent) => {
    const o = op.current; if (!o) return
    const dx = e.clientX - o.sx, dy = e.clientY - o.sy
    setS(p => o.mode === 'move' ? { ...p, x: o.o.x + dx, y: o.o.y + dy } : { ...p, w: Math.max(120, o.o.w + dx), h: Math.max(6, Math.min(240, o.o.h + dy)) })
  }
  const up = () => { op.current = null }

  return (
    <div className="fixed z-[180] pointer-events-none" style={{ left: x, top: y, width: w, height: s.h, transition: s.f ? 'top 180ms ease-out' : undefined }}>
      {/* ตัวแถบ — ไม่รับเมาส์ */}
      <div className="absolute inset-0" style={{ background: `rgb(${rgb} / .18)`, borderTop: `2px solid rgb(${rgb} / .85)`, borderBottom: `2px solid rgb(${rgb} / .85)`, boxShadow: `0 0 12px rgb(${rgb} / .35)` }} />
      {/* ด้ามจับ: ลากย้าย · ดับเบิลคลิก = ยาวเต็มจอ */}
      <div className="absolute -left-0 top-1/2 -translate-y-1/2 -translate-x-full flex items-center gap-0.5 pointer-events-auto rounded-l-md px-0.5 py-0.5 shadow"
        style={{ background: `rgb(${rgb})` }}>
        <span onPointerDown={e => down('move', e)} onPointerMove={move} onPointerUp={up} onDoubleClick={() => setS(p => ({ ...p, x: 0, w: 0 }))}
          title="ลากย้าย · ดับเบิลคลิก = ยาวเต็มจอ" className="cursor-move text-slate-900"><GripVertical size={14} /></span>
        <button type="button" onClick={() => setS(p => ({ ...p, f: !p.f }))} title={s.f ? 'เลื่อนตามเมาส์: เปิด (กดเพื่อตรึงไว้)' : 'ตรึงอยู่กับที่ (กดเพื่อให้เลื่อนตามเมาส์)'}
          className={`rounded ${s.f ? 'bg-slate-900 text-white' : 'text-slate-900'}`}><MousePointer2 size={12} /></button>
        <button type="button" onClick={() => setS(p => ({ ...p, c: p.c + 1 }))} title="เปลี่ยนสี" className="w-3 h-3 rounded-full border border-slate-900/60" style={{ background: `rgb(${COLORS[(s.c + 1) % COLORS.length]})` }} />
        <button type="button" onClick={() => setS(p => ({ ...p, on: false }))} title="ปิด (Alt+R)" className="text-slate-900"><X size={12} /></button>
      </div>
      {/* มุมขวาล่าง: ลากปรับยาว/หนา */}
      <span onPointerDown={e => down('size', e)} onPointerMove={move} onPointerUp={up} title="ลากปรับความยาว / ความหนา"
        className="absolute -right-1.5 -bottom-1.5 w-3 h-3 rounded-sm pointer-events-auto cursor-nwse-resize shadow" style={{ background: `rgb(${rgb})` }} />
    </div>
  )
}
