import { useCallback, useEffect, useRef, useState } from 'react'
import { Pin, ChevronDown, ChevronRight, Minus, Plus, ExternalLink } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { spGet, spUpdate } from '../../services/sharepoint'
import { useAppStore } from '../../store/useAppStore'
import { RichHtml } from '../common/RichHtml'
import { SmartText } from '../common/SmartText'
import { splitRich } from '../../utils/richComment'

// แผ่นที่ Pin จากกระดานจด — ลอยอยู่ทุกหน้า ลากย้ายได้ ย่อทั้งแผง หรือพับ/กางทีละแผ่น
// ScratchBoard ยิง event 'hd-clips-changed' ทุกครั้งที่เพิ่ม/ลบ/Pin เพื่อให้แผงนี้รีเฟรชทันที

interface Clip { id: number; Title: string; ClipText?: string; ProjectID?: number; OwnerEmail?: string }
const KEY = 'pinnedClipsDock'
type Dock = { x: number; y: number; min: boolean; open: number[] }
const load0 = (): Dock => { try { return { x: 16, y: 80, min: false, open: [], ...JSON.parse(localStorage.getItem(KEY) || '{}') } } catch { return { x: 16, y: 80, min: false, open: [] } } }

export function PinnedClips() {
  const { user } = useAppStore()
  const nav = useNavigate()
  const me = (user?.email ?? '').toLowerCase()
  const [clips, setClips] = useState<Clip[]>([])
  const [dock, setDock] = useState<Dock>(load0)
  const [hud, setHud] = useState(() => document.body.classList.contains('hud-on'))
  const drag = useRef<{ dx: number; dy: number } | null>(null)

  const load = useCallback(async () => {
    if (!me) return
    try {
      const rows = await spGet<Clip>('HD_Clips', 'Pinned eq 1', 'Id,Title,ClipText,ProjectID,OwnerEmail', 'Created desc', 200)
      setClips(rows.filter(r => (r.OwnerEmail ?? '').toLowerCase() === me))
    } catch { setClips([]) }
  }, [me])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
    const on = () => load()
    window.addEventListener('hd-clips-changed', on)
    const mo = new MutationObserver(() => setHud(document.body.classList.contains('hud-on')))
    mo.observe(document.body, { attributes: true, attributeFilter: ['class'] })
    return () => { window.removeEventListener('hd-clips-changed', on); mo.disconnect() }
  }, [load])
  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(dock)) }, [dock])

  if (!clips.length) return null

  const toggle = (id: number) => setDock(d => ({ ...d, open: d.open.includes(id) ? d.open.filter(x => x !== id) : [...d.open, id] }))
  async function unpin(c: Clip) {
    setClips(p => p.filter(x => x.id !== c.id))
    try { await spUpdate('HD_Clips', c.id, { Pinned: false }); window.dispatchEvent(new Event('hd-clips-changed')) } catch { load() }
  }
  const x = Math.min(Math.max(0, dock.x), window.innerWidth - 120)
  const y = Math.min(Math.max(0, dock.y), window.innerHeight - 40)
  const shell = hud ? 'bg-slate-950/95 border-cyan-400/40 text-cyan-50 shadow-[0_0_24px_rgba(34,211,238,.2)]' : 'bg-white dark:bg-gray-900 border-amber-300 dark:border-amber-700 shadow-xl'

  return (
    <div className={`fixed z-[160] w-80 max-w-[calc(100vw-1rem)] rounded-xl border ${shell}`} style={{ left: x, top: y }}>
      <div className="flex items-center gap-1.5 px-2.5 py-1.5 cursor-move select-none border-b border-inherit"
        onPointerDown={e => { if ((e.target as HTMLElement).closest('button')) return; drag.current = { dx: e.clientX - x, dy: e.clientY - y }; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId) }}
        onPointerMove={e => { if (drag.current) setDock(d => ({ ...d, x: e.clientX - drag.current!.dx, y: e.clientY - drag.current!.dy })) }}
        onPointerUp={() => { drag.current = null }}>
        <Pin size={13} className="text-amber-500 fill-amber-500" />
        <span className="flex-1 text-xs font-semibold">แปะไว้ ({clips.length})</span>
        <button onClick={() => setDock(d => ({ ...d, min: !d.min }))} title={dock.min ? 'ขยาย' : 'ย่อ'} className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10">
          {dock.min ? <Plus size={13} /> : <Minus size={13} />}
        </button>
      </div>
      {!dock.min && (
        <div className="max-h-[60vh] overflow-auto divide-y divide-gray-100 dark:divide-gray-800">
          {clips.map(c => {
            const open = dock.open.includes(c.id)
            const r = splitRich(c.ClipText)
            return (
              <div key={c.id}>
                <div className="flex items-center gap-1 px-2 py-1.5">
                  <button onClick={() => toggle(c.id)} className="flex-1 min-w-0 flex items-center gap-1 text-left text-xs font-medium">
                    {open ? <ChevronDown size={13} className="shrink-0" /> : <ChevronRight size={13} className="shrink-0" />}
                    <span className="truncate">{c.Title}</span>
                  </button>
                  {c.ProjectID && <button onClick={() => nav(`/projects/${c.ProjectID}?tab=clips`)} title="ไปที่โครงการ" className="p-1 rounded opacity-60 hover:opacity-100"><ExternalLink size={12} /></button>}
                  <button onClick={() => unpin(c)} title="เลิก Pin" className="p-1 rounded text-amber-500 hover:opacity-70"><Pin size={12} /></button>
                </div>
                {open && (
                  <div className="px-3 pb-2.5 space-y-2 text-xs max-h-80 overflow-auto">
                    {r.plain && <SmartText text={r.plain} className="text-xs" />}
                    {r.html && <RichHtml html={r.html} />}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
