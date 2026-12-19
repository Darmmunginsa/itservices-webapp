import { useRef, useState } from 'react'
import { Loader2, Save, X } from 'lucide-react'
import { spUpdate } from '../../services/sharepoint'
import { useAppStore } from '../../store/useAppStore'
import { sanitizeHtml } from '../../utils/sanitizeDom'
import { joinRich, splitRich, plainSnippet } from '../../utils/richComment'
import { L } from '../../i18n/labels'

// แก้ไขแผ่นกระดานจด — หัวข้อ + ข้อความ + แก้ตารางตรง ๆ ในตัว (contentEditable)
// บันทึกกลับเข้า HD_Clips รูปแบบเดียวกับตอนแปะ (ข้อความล้วน + HTML ที่กรองแล้ว)
export function ClipEditor({ id, title, text, onDone }: { id: number; title: string; text?: string; onDone: (saved?: { Title: string; ClipText: string }) => void }) {
  const { addToast } = useAppStore()
  const r = splitRich(text)
  const [t, setT] = useState(title)
  const [plain, setPlain] = useState(r.plain)
  const [saving, setSaving] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const [initHtml] = useState(() => sanitizeHtml(r.html).html)

  async function save() {
    const html = box.current ? sanitizeHtml(box.current.innerHTML).html : ''
    const body = joinRich(plain, html)
    const Title = t.trim() || plainSnippet(body, 80) || 'ข้อมูลที่แปะไว้'
    setSaving(true)
    try {
      await spUpdate('HD_Clips', id, { Title, ClipText: body })
      window.dispatchEvent(new Event('hd-clips-changed'))
      addToast('success', L('บันทึกแล้ว', 'Saved'))
      onDone({ Title, ClipText: body })
    } catch { addToast('error', L('บันทึกไม่สำเร็จ', 'Save failed')) } finally { setSaving(false) }
  }

  const ic = 'w-full text-sm border border-gray-200 dark:border-gray-700 rounded-lg px-3 py-1.5 bg-white dark:bg-gray-900'
  return (
    <div className="space-y-2" onKeyDown={e => { if (e.key === 's' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save() } }}>
      <input value={t} onChange={e => setT(e.target.value)} placeholder={L('หัวข้อ', 'Title')} className={`${ic} font-semibold`} />
      <textarea value={plain} onChange={e => setPlain(e.target.value)} rows={Math.min(10, Math.max(2, plain.split('\n').length + 1))} placeholder={L('ข้อความ', 'Text')} className={`${ic} resize-y`} />
      {initHtml && <>
        <p className="text-[11px] text-gray-400">{L('คลิกในตารางเพื่อแก้ค่าได้เลย', 'Click inside the table to edit values')}</p>
        <div ref={box} contentEditable suppressContentEditableWarning
          className="hd-rich rounded-lg border border-dashed border-primary-400 p-2 outline-none focus:ring-2 focus:ring-primary-500/30 overflow-auto text-sm"
          dangerouslySetInnerHTML={{ __html: initHtml }} />
      </>}
      <div className="flex justify-end gap-2">
        <button onClick={() => onDone()} className="px-3 py-1.5 rounded-lg text-xs border border-gray-200 dark:border-gray-700 inline-flex items-center gap-1"><X size={12} /> {L('ยกเลิก', 'Cancel')}</button>
        <button onClick={save} disabled={saving} className="px-3 py-1.5 rounded-lg bg-primary-600 text-white text-xs font-medium disabled:opacity-40 inline-flex items-center gap-1">
          {saving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} {L('บันทึก', 'Save')} <span className="opacity-60">Ctrl+S</span>
        </button>
      </div>
    </div>
  )
}
