import { useState } from 'react'
import { LayoutGrid, Table2, Radar } from 'lucide-react'
import { L } from '../../i18n/labels'

export type ViewMode = 'card' | 'table' | 'hud'

/** จำมุมมองที่เลือกไว้ต่อหน้า (แยกตาม storageKey) */
export function useViewMode(storageKey: string, initial: ViewMode = 'card') {
  const [mode, setMode] = useState<ViewMode>(() => {
    const v = localStorage.getItem(`view_${storageKey}`)
    return v === 'table' || v === 'card' || v === 'hud' ? v : initial
  })
  function set(m: ViewMode) {
    localStorage.setItem(`view_${storageKey}`, m)
    setMode(m)
  }
  return [mode, set] as const
}

// withHud = มีตัวเลือก "HUD" (ใช้ในหน้าโครงการ) · dark = วางบนพื้น HUD
export function ViewToggle({ mode, onChange, withHud, dark }: { mode: ViewMode; onChange: (m: ViewMode) => void; withHud?: boolean; dark?: boolean }) {
  const btn = (m: ViewMode) =>
    `flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors ${
      dark
        ? (mode === m ? 'bg-cyan-400/20 text-cyan-100 shadow-[0_0_10px_rgba(34,211,238,.4)]' : 'text-cyan-400/70 hover:text-cyan-100')
        : mode === m
          ? 'bg-white dark:bg-gray-900 shadow text-gray-900 dark:text-gray-100'
          : 'text-gray-500 hover:text-gray-700 dark:hover:text-gray-300'
    }`
  return (
    <div className={`flex gap-0.5 rounded-lg p-0.5 ${dark ? 'bg-slate-900/80 border border-cyan-400/30' : 'bg-gray-100 dark:bg-gray-800'}`}>
      <button type="button" onClick={() => onChange('card')} className={btn('card')} title={L('มุมมองการ์ด', 'Card view')}>
        <LayoutGrid size={13} /> {L('การ์ด', 'Cards')}
      </button>
      <button type="button" onClick={() => onChange('table')} className={btn('table')} title={L('มุมมองตาราง', 'Table view')}>
        <Table2 size={13} /> {L('ตาราง', 'Table')}
      </button>
      {withHud && (
        <button type="button" onClick={() => onChange('hud')} className={btn('hud')} title={L('มุมมอง HUD — พื้นที่ทำงานโครงการแบบเต็มจอ', 'HUD view — full-screen project workspace')}>
          <Radar size={13} /> HUD
        </button>
      )}
    </div>
  )
}
