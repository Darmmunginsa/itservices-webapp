import { useEffect, useMemo, useState } from 'react'
import { Search, StickyNote, MessageSquare, Loader2 } from 'lucide-react'
import { Modal } from '../common/Modal'
import { spGet } from '../../services/sharepoint'
import { L, label } from '../../i18n/labels'

type P = { id: number; Title: string; Status?: string }
const DONE = ['Completed', 'Closed', 'Cancelled']

// เลือกโครงการปลายทาง ก่อนย้ายแผ่นจากกระดานจดเข้า Notes / Comment
export function MoveToProject({ dest, defaultId, onClose, onPick }: {
  dest: 'note' | 'comment'
  defaultId?: number
  onClose: () => void
  onPick: (projectId: number) => void
}) {
  const [rows, setRows] = useState<P[] | null>(null)
  const [q, setQ] = useState('')
  const [sel, setSel] = useState<number | undefined>(defaultId)
  useEffect(() => { spGet<P>('PM_Projects', undefined, 'Id,Title,Status', 'Modified desc', 1000).then(setRows).catch(() => setRows([])) }, [])
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase()
    const list = (rows ?? []).filter(p => !t || p.Title.toLowerCase().includes(t))
    // โครงการที่ยังเปิดอยู่ขึ้นก่อน · ปลายทางเดิมอยู่บนสุด
    return list.sort((a, b) => Number(b.id === defaultId) - Number(a.id === defaultId) || Number(DONE.includes(a.Status ?? '')) - Number(DONE.includes(b.Status ?? '')))
  }, [rows, q, defaultId])

  return (
    <Modal open onClose={onClose} size="sm"
      title={dest === 'note' ? L('ย้ายเข้า Notes ของโครงการ', 'Move to project Notes') : L('ย้ายเข้า Comment ของโครงการ', 'Move to project Comment')}>
      <div className="space-y-2">
        <div className="flex items-center gap-2 border border-gray-200 dark:border-gray-700 rounded-lg px-2.5 py-1.5">
          <Search size={14} className="text-gray-400" />
          <input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder={L('ค้นหาโครงการ…', 'Search projects…')}
            className="flex-1 bg-transparent text-sm focus:outline-none" />
        </div>
        <div className="max-h-72 overflow-y-auto rounded-lg border border-gray-100 dark:border-gray-800">
          {rows === null ? <p className="p-4 text-center text-sm text-gray-400"><Loader2 size={14} className="inline animate-spin" /> {L('กำลังโหลด…', 'Loading…')}</p>
            : !shown.length ? <p className="p-4 text-center text-sm text-gray-400">{L('ไม่พบโครงการ', 'No projects found')}</p>
            : shown.map(p => (
              <button key={p.id} type="button" onClick={() => setSel(p.id)} onDoubleClick={() => onPick(p.id)}
                className={`w-full flex items-center gap-2 px-3 py-2 text-left text-sm border-b border-gray-50 dark:border-gray-800/60 last:border-0 ${sel === p.id ? 'bg-primary-50 dark:bg-primary-900/30 text-primary-700 dark:text-primary-300' : 'hover:bg-gray-50 dark:hover:bg-gray-800/60'}`}>
                <span className="flex-1 truncate">{p.Title}</span>
                {p.id === defaultId && <span className="text-[10px] text-primary-500">{L('เดิม', 'current')}</span>}
                {p.Status && <span className="text-[10px] text-gray-400">{label(p.Status)}</span>}
              </button>
            ))}
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="px-3 py-1.5 rounded-lg text-sm text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800">{L('ยกเลิก', 'Cancel')}</button>
          <button type="button" disabled={!sel} onClick={() => sel && onPick(sel)}
            className="px-3 py-1.5 rounded-lg bg-primary-600 text-white text-sm disabled:opacity-40 inline-flex items-center gap-1.5">
            {dest === 'note' ? <StickyNote size={14} /> : <MessageSquare size={14} />} {L('ย้าย', 'Move')}
          </button>
        </div>
      </div>
    </Modal>
  )
}
