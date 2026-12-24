import { ClipboardList } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useFloatStore } from '../../store/useFloatStore'
import { L } from '../../i18n/labels'

/** ปุ่มลอยมุมล่างซ้าย — เปิดกระดานจด (มี Task Planner อยู่บนสุด)
 *  กระดานจดไม่มีเมนูในแถบซ้าย ปุ่มนี้จึงเป็นทางเข้าของคนที่ไม่มีสิทธิ์ HUD */
export function BoardButton() {
  const open = useFloatStore(s => s.open)
  const shown = useFloatStore(s => s.wins.some(w => w.kind === 'board' && !w.min))
  const navigate = useNavigate()
  if (shown) return null
  const label = L('กระดานจด', 'Clipboard')
  return (
    <button type="button" title={L('เปิดกระดานจด + Task Planner', 'Open Clipboard + Task Planner')}
      // จอเล็กไม่มีที่พอให้หน้าต่างลอย → เปิดเต็มหน้า
      onClick={() => { if (window.innerWidth < 768) navigate('/clipboard'); else open({ kind: 'board', id: 0, title: label }) }}
      className="fixed bottom-32 left-3 md:bottom-[4.75rem] md:left-4 z-40 flex items-center gap-2 bg-gray-800 dark:bg-gray-700 text-white rounded-full px-3.5 py-2 shadow-lg hover:bg-gray-900 transition-colors text-sm font-medium">
      <ClipboardList size={15} /> {label}
    </button>
  )
}
