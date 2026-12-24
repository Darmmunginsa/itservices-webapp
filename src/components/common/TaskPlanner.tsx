import { useEffect, useState } from 'react'
import { ListChecks, Plus, Trash2, ChevronDown } from 'lucide-react'
import { spGet, spCreate, spUpdate, spDelete } from '../../services/sharepoint'
import { useAppStore } from '../../store/useAppStore'
import { useT } from '../../i18n/useT'
import { L } from '../../i18n/labels'

interface PlanItem { id: number; Title: string; IsDone: boolean }

const OPEN_KEY = 'plannerOpen'

/** Task Planner — แถบบนสุดของกระดานจด (เดิมเป็นปุ่มลอยมุมล่างซ้ายทุกหน้า) · พับเก็บได้ จำไว้ในเครื่อง */
export function TaskPlanner() {
  const { user } = useAppStore()
  const tr = useT()
  const [open, setOpen] = useState(() => localStorage.getItem(OPEN_KEY) !== '0')
  const [items, setItems] = useState<PlanItem[]>([])
  const [text, setText] = useState('')
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [adding, setAdding] = useState(false)

  useEffect(() => {
    if (!user?.email) return
    let alive = true
    spGet<PlanItem>('HD_Planner', `OwnerEmail eq '${user.email.replace(/'/g, "''")}'`, 'Id,Title,IsDone', 'Created asc', 200)
      .then(rows => { if (alive) { setItems(rows); setFailed(false) } })
      .catch(() => { if (alive) setFailed(true) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [user?.email])

  async function add(e: React.FormEvent) {
    e.preventDefault()
    if (!text.trim() || !user) return
    setAdding(true)
    try {
      const res = await spCreate('HD_Planner', { Title: text.trim(), IsDone: false, OwnerEmail: user.email })
      setItems(prev => [...prev, { id: res.id, Title: text.trim(), IsDone: false }])
      setText('')
    } catch { /* ignore */ } finally { setAdding(false) }
  }

  async function toggle(it: PlanItem) {
    const next = !it.IsDone
    setItems(prev => prev.map(x => x.id === it.id ? { ...x, IsDone: next } : x))
    try { await spUpdate('HD_Planner', it.id, { IsDone: next }) }
    catch { setItems(prev => prev.map(x => x.id === it.id ? { ...x, IsDone: it.IsDone } : x)) }
  }

  async function remove(id: number) {
    setItems(prev => prev.filter(x => x.id !== id))
    try { await spDelete('HD_Planner', id) } catch { /* ignore */ }
  }

  const pending = items.filter(i => !i.IsDone).length

  function toggleOpen() {
    setOpen(o => { localStorage.setItem(OPEN_KEY, o ? '0' : '1'); return !o })
  }

  return (
    <div className="rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900">
      <button type="button" onClick={toggleOpen} aria-expanded={open} className="w-full flex items-center gap-2 px-3 py-2 text-left">
        <ListChecks size={16} className="text-primary-600 shrink-0" />
        <span className="text-sm font-semibold flex-1 min-w-0 truncate">{tr('planner.title')}</span>
        {pending > 0 && <span className="bg-primary-600 text-white text-[10px] font-bold rounded-full px-1.5 min-w-[18px] text-center">{pending}</span>}
        <ChevronDown size={16} className={`text-gray-400 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="px-3 pb-3">
          <form onSubmit={add} className="flex gap-2 mb-2">
            <input value={text} onChange={e => setText(e.target.value)} placeholder={tr('planner.placeholder')}
              className="flex-1 min-w-0 px-3 py-1.5 text-sm border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 focus:outline-none focus:ring-2 focus:ring-primary-500" />
            <button type="submit" disabled={adding || !text.trim()} aria-label={tr('planner.title')}
              className="flex items-center gap-1 px-3 py-1.5 text-sm rounded-lg bg-primary-600 text-white hover:bg-primary-700 disabled:opacity-50"><Plus size={15} /></button>
          </form>

          <div className="max-h-60 overflow-y-auto space-y-0.5">
            {loading ? <p className="text-xs text-gray-400 py-3 text-center">{tr('comp.loading')}</p>
              : failed ? <p className="text-xs text-red-500 py-3 text-center">{L('โหลดรายการไม่ได้ — ลองรีเฟรชหน้า', 'Could not load your plans — try refreshing')}</p>
              : items.length === 0 ? <p className="text-xs text-gray-400 py-3 text-center">{tr('planner.empty')}</p>
              : items.map(it => (
                <div key={it.id} className="flex items-center gap-2 group px-1 py-1 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800/50">
                  <input type="checkbox" checked={it.IsDone} onChange={() => toggle(it)} className="w-4 h-4 accent-primary-600 flex-shrink-0" />
                  <span className={`flex-1 min-w-0 break-words text-sm ${it.IsDone ? 'line-through text-gray-400' : 'text-gray-800 dark:text-gray-100'}`}>{it.Title}</span>
                  <button type="button" onClick={() => remove(it.id)} title={L('ลบ', 'Delete')} className="text-gray-300 hover:text-red-500 md:opacity-0 group-hover:opacity-100 focus:opacity-100 flex-shrink-0"><Trash2 size={14} /></button>
                </div>
              ))
            }
          </div>
          {items.length > 0 && <p className="text-[10px] text-gray-400 mt-2">{tr('planner.footerPre')} {pending} {tr('planner.footerPost')}</p>}
        </div>
      )}
    </div>
  )
}
