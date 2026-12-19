import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { spGetById } from '../services/sharepoint'
import { RichHtml } from '../components/common/RichHtml'
import { SmartText } from '../components/common/SmartText'
import { splitRich } from '../utils/richComment'
import { ClipEditor } from '../components/project/ClipEditor'
import { Pencil } from 'lucide-react'

// หน้าของแผ่นกระดานจดหนึ่งแผ่น — ใช้เป็นเนื้อหาของหน้าต่างลอยเวลา Pin (แบบเดียวกับ Ticket)
export default function ClipView() {
  const { id } = useParams()
  const [clip, setClip] = useState<{ Title: string; ClipText?: string } | null>(null)
  const [err, setErr] = useState(false)
  const [edit, setEdit] = useState(false)
  useEffect(() => {
    spGetById<{ Title: string; ClipText?: string }>('HD_Clips', Number(id)).then(setClip).catch(() => setErr(true))
  }, [id])
  if (err) return <p className="p-6 text-sm text-gray-400">ไม่พบแผ่นนี้ (อาจถูกลบไปแล้ว)</p>
  if (!clip) return <p className="p-6 text-sm text-gray-400">กำลังโหลด…</p>
  if (edit) return <div className="p-4"><ClipEditor id={Number(id)} title={clip.Title} text={clip.ClipText} onDone={s => { setEdit(false); if (s) setClip(s) }} /></div>
  const r = splitRich(clip.ClipText)
  return (
    <div className="p-4 space-y-3" onDoubleClick={() => setEdit(true)}>
      <div className="flex items-center gap-2">
        <h1 className="flex-1 text-base font-semibold">{clip.Title}</h1>
        <button onClick={() => setEdit(true)} title="แก้ไข" className="p-1.5 rounded hover:bg-black/10 dark:hover:bg-white/10 text-gray-400 hover:text-primary-500"><Pencil size={14} /></button>
      </div>
      {r.plain && <SmartText text={r.plain} className="text-sm" />}
      {r.html && <RichHtml html={r.html} />}
    </div>
  )
}
