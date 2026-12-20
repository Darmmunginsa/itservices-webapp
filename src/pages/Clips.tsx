import { Header } from '../components/layout/Header'
import { ScratchBoard } from '../components/project/ScratchBoard'
import { L } from '../i18n/labels'

/** กระดานจดส่วนตัว — ไม่ผูกโครงการ ผูก Portal / Tools & Notes / Application ไว้เปิดดูได้ */
export default function Clips() {
  return (
    <div>
      <Header title={L('📌 กระดานจด', '📌 Clipboard')} />
      <div className="p-4 md:p-6 max-w-6xl"><ScratchBoard /></div>
    </div>
  )
}
