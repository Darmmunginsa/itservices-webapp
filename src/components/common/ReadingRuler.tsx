import { useEffect, useRef, useState } from 'react'
import { X, Hand, Ruler } from 'lucide-react'
import { L } from '../../i18n/labels'

// ไม้บรรทัด — แถบโปร่งแสงไว้ไล่สายตาตามแถวในตาราง/ข้อความ
// ตัวแถบไม่รับเมาส์ (pointer-events: none) → พิมพ์ คลิก ลากเลือกข้อความ Copy ได้ตามปกติ
// จับได้เฉพาะ "ด้ามจับ" ซ้ายสุด (ลากย้าย) กับมุมขวาล่าง (ย่อขยาย) · เปิด/ปิด: ปุ่มไม้บรรทัด หรือ Alt+R

const KEY = 'readingRuler'
type St = { on: boolean; x: number; y: number; w: number; h: number; c: number }
const COLORS = ['250 204 21', '34 211 238', '244 114 182', '74 222 128']
const init = (): St => { try { return { on: false, x: 0, y: 300, w: 0, h: 28, c: 0, ...JSON.parse(localStorage.getItem(KEY) || '{}') } } catch { return { on: false, x: 0, y: 300, w: 0, h: 28, c: 0 } } }

export function RulerButton({ className = '' }: { className?: string }) {
  return <button type="button" onClick={() => window.dispatchEvent(new Event('hd-ruler-toggle'))} title={L('ไม้บรรทัด (Alt+R)', 'Reading ruler (Alt+R)')} className={`p-1.5 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 ${className}`}><Ruler size={16} /></button>
}

export function ReadingRuler() {
  const [s, setS] = useState<St>(init)
  const op = useRef<{ mode: 'move' | 'size'; sx: number; sy: number; o: St } | null>(null)
  useEffect(() => { const t = setTimeout(() => localStorage.setItem(KEY, JSON.stringify(s)), 250); return () => clearTimeout(t) }, [s])
  useEffect(() => {
    const t = () => setS(p => ({ ...p, on: !p.on }))
    // Alt+R เปิด/ปิด
    const k = (e: KeyboardEvent) => {
      if (!e.altKey) return
      if (e.key === 'r' || e.key === 'R') { e.preventDefault(); t() }
    }
    window.addEventListener('hd-ruler-toggle', t); window.addEventListener('keydown', k)
    return () => { window.removeEventListener('hd-ruler-toggle', t); window.removeEventListener('keydown', k) }
  }, [])
  if (!s.on) return null

  // หน้าต่างที่ปรับขนาดตัวอักษร (zoom ที่ html) → พิกัดเมาส์ต้องหารด้วย zoom ไม่งั้นแถบวิ่งเร็ว/ช้ากว่าเมาส์
  const zf = () => Number(getComputedStyle(document.documentElement).zoom) || 1
  const z = zf()
  const vw = window.innerWidth / z, vh = window.innerHeight / z
  const w = s.w > 0 ? Math.min(s.w, vw) : vw          // 0 = ยาวเต็มจอ
  const x = Math.min(Math.max(0, s.x), vw - 60)
  const y = Math.min(Math.max(0, s.y), vh - s.h)
  const rgb = COLORS[s.c % COLORS.length]

  function down(mode: 'move' | 'size', e: React.PointerEvent) {
    if ((e.target as HTMLElement).closest('button')) return
    e.preventDefault(); e.stopPropagation(); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    op.current = { mode, sx: e.clientX, sy: e.clientY, o: { ...s, x, y, w } }
  }
  const move = (e: React.PointerEvent) => {
    const o = op.current; if (!o) return
    const k = zf(), dx = (e.clientX - o.sx) / k, dy = (e.clientY - o.sy) / k
    setS(p => o.mode === 'move'
      ? { ...p, x: Math.round(Math.min(Math.max(0, o.o.x + dx), vw - 60)), y: Math.round(Math.min(Math.max(0, o.o.y + dy), vh - p.h)) }
      : { ...p, w: Math.round(Math.max(120, o.o.w + dx)), h: Math.round(Math.max(6, Math.min(240, o.o.h + dy))) })
  }
  const up = () => { op.current = null }

  return (
    <div className="fixed z-[180] pointer-events-none" style={{ left: x, top: y, width: w, height: s.h }}>
      {/* ตัวแถบ — ไม่รับเมาส์ */}
      <div className="absolute inset-0" style={{ background: `rgb(${rgb} / .18)`, borderTop: `2px solid rgb(${rgb} / .85)`, borderBottom: `2px solid rgb(${rgb} / .85)`, boxShadow: `0 0 12px rgb(${rgb} / .35)` }} />
      {/* ด้ามจับ: ลากย้าย · ดับเบิลคลิก = ยาวเต็มจอ */}
      <div onPointerDown={e => down('move', e)} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onDoubleClick={() => setS(p => ({ ...p, x: 0, w: 0 }))}
        title={L('จับลากย้าย · ดับเบิลคลิก = ยาวเต็มจอ', 'Drag to move · double-click = full width')}
        className="absolute left-2 top-1/2 -translate-y-1/2 flex items-center gap-1.5 pointer-events-auto rounded-md px-2 py-1.5 shadow-lg ring-1 ring-black/20 cursor-grab active:cursor-grabbing touch-none select-none"
        style={{ background: `rgb(${rgb})` }}>
        <span className="text-slate-900 flex items-center"><Hand size={16} /></span>
        <button type="button" onClick={() => setS(p => ({ ...p, c: p.c + 1 }))} title={L('เปลี่ยนสี', 'Change color')} className="w-3 h-3 rounded-full border border-slate-900/60" style={{ background: `rgb(${COLORS[(s.c + 1) % COLORS.length]})` }} />
        <button type="button" onClick={() => setS(p => ({ ...p, on: false }))} title={L('ปิด (Alt+R)', 'Close (Alt+R)')} className="text-slate-900"><X size={12} /></button>
      </div>
      {/* มุมขวาล่าง: ลากปรับยาว/หนา */}
      <span onPointerDown={e => down('size', e)} onPointerMove={move} onPointerUp={up} onPointerCancel={up} title={L('ลากปรับความยาว / ความหนา', 'Drag to adjust length / thickness')}
        className="absolute -right-2 -bottom-2 w-4 h-4 rounded-sm pointer-events-auto cursor-nwse-resize shadow touch-none" style={{ background: `rgb(${rgb})` }} />
    </div>
  )
}
