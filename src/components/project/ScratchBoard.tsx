import { useCallback, useEffect, useRef, useState } from 'react'
import { Pencil, Pin, Trash2, StickyNote, MessageSquare, ClipboardPaste, Loader2, LayoutGrid } from 'lucide-react'
import { spGet, spCreate, spUpdate, spDelete } from '../../services/sharepoint'
import { useAppStore } from '../../store/useAppStore'
import { useRichPaste } from '../../hooks/useRichPaste'
import { RichPasteChip } from '../common/RichPaste'
import { RichHtml } from '../common/RichHtml'
import { SmartText } from '../common/SmartText'
import { joinRich, splitRich, plainSnippet } from '../../utils/richComment'
import { timeAgo } from '../../utils/dateUtils'
import { useFloatStore } from '../../store/useFloatStore'
import { ClipEditor } from './ClipEditor'
import { TaskPlanner } from '../common/TaskPlanner'
import { L } from '../../i18n/labels'
import { ClipLinkChips, ClipLinkPicker } from './ClipLinks'
import { parseLinks, type ClipLink } from '../../utils/clipLinks'
import { isLinkOnly } from '../../services/clipBoardLinks'
import { MoveToProject } from './MoveToProject'

// กระดานจดชั่วคราว — แปะข้อมูลที่หามาระหว่างแก้ปัญหา (ตาราง/ข้อความจากเมล เว็บ Excel)
// เก็บรูปแบบต้นฉบับแบบเดียวกับคอมเมนต์ · เห็นเฉพาะเจ้าของ · ใช้เสร็จลบทิ้ง หรือย้ายเข้า Note / Comment ของโครงการ
// เก็บในลิสต์ HD_Clips: Title, ClipText (Multiple lines, plain), ProjectID (Number), OwnerEmail (Text), Pinned (Yes/No), LinksJSON (Multiple lines, plain)
// กระดานเป็นของส่วนตัว ไม่ผูกโครงการ — แผ่นเก่าที่มี ProjectID ยังย้ายเข้า Notes / Comment ของโครงการนั้นได้

const LAYOUT_KEY = 'clipLayout'
type Box = { x: number; y: number; w: number; h: number }
interface Clip { id: number; Title: string; ClipText?: string; ProjectID?: number | null; OwnerEmail?: string; Pinned?: boolean; LinksJSON?: string; Created: string }

export function ScratchBoard({ onMoved }: { onMoved?: () => void } = {}) {
  const { user, addToast } = useAppStore()
  const me = (user?.email ?? '').toLowerCase()
  const [clips, setClips] = useState<Clip[]>([])
  const [loading, setLoading] = useState(true)
  const [missing, setMissing] = useState(false)
  const [title, setTitle] = useState('')
  const [text, setText] = useState('')
  const [saving, setSaving] = useState(false)
  const [busy, setBusy] = useState<number | null>(null)
  const [editing, setEditing] = useState<number | null>(null)
  const rich = useRichPaste(msg => addToast('info', msg))
  const { open: openFloat, close: closeFloat } = useFloatStore()

  const load = useCallback(async () => {
    try {
      const filter = `OwnerEmail eq '${me.replace(/'/g, "''")}'`
      const rows = await spGet<Clip>('HD_Clips', filter, 'Id,Title,ClipText,ProjectID,OwnerEmail,Pinned,LinksJSON,Created', 'Created desc', 500)
        .catch(() => spGet<Clip>('HD_Clips', filter, 'Id,Title,ClipText,ProjectID,OwnerEmail,Pinned,Created', 'Created desc', 500))   // ยังไม่มีคอลัมน์ LinksJSON
      setClips(rows.filter(r => (r.OwnerEmail ?? '').toLowerCase() === me))
      setMissing(false)
    } catch { setMissing(true) } finally { setLoading(false) }
  }, [me])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
    // เลิก Pin จากแผงลอย → ให้กระดานนี้อัปเดตตาม
    window.addEventListener('hd-clips-changed', load)
    return () => window.removeEventListener('hd-clips-changed', load)
  }, [load])

  async function add() {
    const body = joinRich(text, rich.html)
    if (!body.trim()) return
    setSaving(true)
    try {
      await spCreate('HD_Clips', { Title: title.trim() || plainSnippet(body, 80) || 'ข้อมูลที่แปะไว้', ClipText: body, OwnerEmail: user?.email, Pinned: false })
      setTitle(''); setText(''); rich.clear(); load()
    } catch { addToast('error', L('บันทึกไม่ได้ — ต้องสร้างลิสต์ HD_Clips ก่อน', 'Cannot save — create the HD_Clips list first')) } finally { setSaving(false) }
  }
  async function togglePin(c: Clip) {
    setClips(p => p.map(x => x.id === c.id ? { ...x, Pinned: !c.Pinned } : x))
    // Pin = เปิดเป็นหน้าต่างลอยแบบ Ticket (อยู่ทุกหน้า ลาก/ย่อขยาย/ย่อเก็บได้) · เลิก Pin = ปิดหน้าต่าง
    if (c.Pinned) closeFloat(`clip-${c.id}`); else openFloat({ kind: 'clip', id: c.id, title: c.Title })
    try { await spUpdate('HD_Clips', c.id, { Pinned: !c.Pinned }) } catch { addToast('error', L('Pin ไม่ได้', 'Pin failed')); load() }
  }
  async function remove(c: Clip, silent = false) {
    if (!silent && !confirm(L(`ลบ "${c.Title}" ?`, `Delete "${c.Title}"?`))) return
    closeFloat(`clip-${c.id}`)
    try { await spDelete('HD_Clips', c.id); setClips(p => p.filter(x => x.id !== c.id)); window.dispatchEvent(new Event('hd-clips-changed')) } catch { addToast('error', L('ลบไม่ได้', 'Delete failed')) }
  }
  const [moving, setMoving] = useState<{ c: Clip; dest: 'note' | 'comment' } | null>(null)
  async function moveTo(c: Clip, dest: 'note' | 'comment', projectId: number) {
    setMoving(null)
    if (!user || !projectId) return
    setBusy(c.id)
    try {
      if (dest === 'note') await spCreate('PM_Notes', { Title: c.Title, NoteText: c.ClipText ?? '', ProjectID: projectId, NoteBy: user.displayName })
      else await spCreate('PM_Comments', { ProjectID: projectId, Title: plainSnippet(c.ClipText ?? c.Title, 100) || c.Title, CommentText: c.ClipText ?? c.Title, CommentType: 'Internal', CommentDate: new Date().toISOString(), ParentID: 0 })
      await remove(c, true)
      addToast('success', dest === 'note' ? L('ย้ายเข้า Notes แล้ว', 'Moved to Notes') : L('ย้ายเข้า Comment แล้ว', 'Moved to Comment'))
      onMoved?.()
    } catch { addToast('error', L('ย้ายไม่สำเร็จ', 'Move failed')) } finally { setBusy(null) }
  }

  async function setLinks(c: Clip, links: ClipLink[]) {
    const LinksJSON = JSON.stringify(links)
    setClips(p => p.map(x => x.id === c.id ? { ...x, LinksJSON } : x))
    try { await spUpdate('HD_Clips', c.id, { LinksJSON }) }
    catch { addToast('error', L('ผูกไม่ได้ — เพิ่มคอลัมน์ LinksJSON (Multiple lines, plain) ในลิสต์ HD_Clips ก่อน', 'Cannot link — add a LinksJSON column (Multiple lines, plain) to HD_Clips first')); load() }
  }

  // รายการที่ผูกจากหน้า Portal / Tools & Notes / Application (ไม่มีเนื้อหา) — แสดงเป็นแถวชิปด้านบน
  const linkRows = clips.filter(isLinkOnly)
  // ── จัดวางอิสระ: ลากหัวการ์ดเพื่อย้าย · ลากมุมขวาล่างเพื่อย่อขยาย · จำตำแหน่งไว้ในเครื่อง ──
  const [layout, setLayout] = useState<Record<number, Box>>(() => { try { return JSON.parse(localStorage.getItem(LAYOUT_KEY) || '{}') } catch { return {} } })
  const [topId, setTopId] = useState<number | null>(null)
  const canvasRef = useRef<HTMLDivElement>(null)
  const boxOf = (id: number, i: number): Box => layout[id] ?? { x: (i % 2) * 540, y: Math.floor(i / 2) * 400, w: 520, h: 380 }
  function grab(e: React.PointerEvent, id: number, i: number, mode: 'move' | 'size') {
    if (mode === 'move' && (e.target as HTMLElement).closest('button,a,input')) return
    e.preventDefault(); e.stopPropagation(); setTopId(id)
    const o = boxOf(id, i), sx = e.clientX, sy = e.clientY
    const z = Number(document.documentElement.style.zoom) || 1
    // ย้ายขึ้นไปทับช่องแปะ/แถบที่ผูกไว้ได้ — ไม่ติดขอบบนของพื้นที่การ์ด
    const minY = -(canvasRef.current?.offsetTop ?? 0)
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - sx) / z, dy = (ev.clientY - sy) / z
      setLayout(p => ({ ...p, [id]: mode === 'move'
        ? { ...o, x: Math.max(0, Math.round(o.x + dx)), y: Math.max(minY, Math.round(o.y + dy)) }
        : { ...o, w: Math.max(260, Math.round(o.w + dx)), h: Math.max(160, Math.round(o.h + dy)) } }))
    }
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up)
      setLayout(p => { localStorage.setItem(LAYOUT_KEY, JSON.stringify(p)); return p })
    }
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up)
  }

  const sorted = [...clips.filter(c => !isLinkOnly(c))].sort((a, b) => Number(!!b.Pinned) - Number(!!a.Pinned))

  // ส่วนบน (ที่ผูกไว้ / ช่องแปะ) ซ่อนได้ — ค่อยเปิดตอนใช้ · จำไว้ในเครื่อง
  const [showLinks, setShowLinks] = useState(() => localStorage.getItem('clipShowLinks') === '1')
  const [showAdd, setShowAdd] = useState(() => localStorage.getItem('clipShowAdd') === '1')
  const toggleLinks = () => setShowLinks(v => { localStorage.setItem('clipShowLinks', v ? '0' : '1'); return !v })
  const toggleAdd = () => setShowAdd(v => { localStorage.setItem('clipShowAdd', v ? '0' : '1'); return !v })
  const addRef = useRef<HTMLTextAreaElement>(null)

  // จัดระเบียบ — เรียงทุกแผ่นเป็นตารางเต็มความกว้างพื้นที่ (แผ่นที่ Pin อยู่ก่อน) ขนาดเท่ากัน ไม่ทับกัน
  function tidy() {
    const W = canvasRef.current?.clientWidth ?? 1080, GAP = 16, H = 380
    const cols = Math.max(1, Math.floor((W + GAP) / (420 + GAP)))
    const w = Math.floor((W - GAP * (cols - 1)) / cols)
    const next: Record<number, Box> = {}
    sorted.forEach((c, i) => { next[c.id] = { x: (i % cols) * (w + GAP), y: Math.floor(i / cols) * (H + GAP), w, h: H } })
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(next))
    setLayout(next)
  }

  const canvasH = Math.max(420, ...sorted.map((c, i) => { const b = boxOf(c.id, i); return b.y + b.h + 24 }))
  return (
    <div className="relative space-y-3"
      onPaste={e => {
        // ช่องแปะซ่อนอยู่ แล้วกด Ctrl+V บนกระดาน (ไม่ได้อยู่ในช่องพิมพ์) → เปิดช่องแปะพร้อมข้อมูลที่วาง
        const t = e.target as HTMLElement
        if (showAdd || t.closest('input,textarea,[contenteditable="true"]')) return
        const html = e.clipboardData.getData('text/html'), txt = e.clipboardData.getData('text/plain')
        if (!html && !txt) return
        e.preventDefault()
        if (!rich.capture(html)) setText(p => (p.trim() ? `${p}\n${txt}` : txt))
        setShowAdd(true); localStorage.setItem('clipShowAdd', '1')
        setTimeout(() => addRef.current?.focus(), 0)
      }}>
      <TaskPlanner />
      {/* แถบเครื่องมือ — กดเพื่อเปิด/ซ่อนแต่ละส่วน */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <button type="button" onClick={toggleAdd}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border ${showAdd ? 'border-primary-400 text-primary-600 dark:text-primary-300 bg-primary-50 dark:bg-primary-900/20' : 'border-gray-200 dark:border-gray-700 text-gray-500 hover:border-primary-300'}`}>
          <ClipboardPaste size={13} /> {L('แปะข้อมูล', 'Paste')}{showAdd ? ' ▴' : ' ▾'}
        </button>
        {linkRows.length > 0 && (
          <button type="button" onClick={toggleLinks}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border ${showLinks ? 'border-primary-400 text-primary-600 dark:text-primary-300 bg-primary-50 dark:bg-primary-900/20' : 'border-gray-200 dark:border-gray-700 text-gray-500 hover:border-primary-300'}`}>
            🔗 {L('ที่ผูกไว้', 'Linked')} ({linkRows.length}){showLinks ? ' ▴' : ' ▾'}
          </button>
        )}
        {sorted.length > 0 && (
          <button type="button" onClick={tidy} title={L('เรียงทุกแผ่นเป็นตาราง ขนาดเท่ากัน ไม่ทับกัน', 'Arrange all cards in a tidy grid')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 text-gray-500 hover:border-primary-300 hover:text-primary-600">
            <LayoutGrid size={13} /> {L('จัดระเบียบ', 'Tidy up')}
          </button>
        )}
        {!showAdd && <span className="text-gray-400">{L('กด Ctrl+V บนกระดานเพื่อแปะได้ทันที', 'Press Ctrl+V on the board to paste')}</span>}
      </div>
      {missing && <p className="text-xs rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300 p-2">{L('ยังไม่มีลิสต์', 'The list')} <b>HD_Clips</b> {L('ใน SharePoint — สร้างก่อนแล้วรีเฟรช (คอลัมน์: ClipText, ProjectID, OwnerEmail, Pinned, LinksJSON)', 'does not exist in SharePoint yet — create it, then refresh (columns: ClipText, ProjectID, OwnerEmail, Pinned, LinksJSON)')}</p>}
      {showLinks && linkRows.length > 0 && (
        <div className="rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 pb-2">
          <p className="px-3 pt-2 text-xs font-semibold text-gray-500">{L(`🔗 ที่ผูกไว้ (${linkRows.length})`, `🔗 Linked (${linkRows.length})`)} <span className="font-normal text-gray-400">· {L('กดเพื่อเปิดดู', 'click to open')}</span></p>
          <ClipLinkChips links={linkRows.map(c => parseLinks(c.LinksJSON)[0])}
            onRemove={l => { const c = linkRows.find(r => { const x = parseLinks(r.LinksJSON)[0]; return x.k === l.k && x.id === l.id }); if (c) remove(c, true) }} />
        </div>
      )}
      {/* ช่องแปะ — วางตารางจากเมล/Excel/เว็บ รูปแบบต้นฉบับจะถูกเก็บไว้ */}
      {showAdd && <div className="rounded-xl border border-dashed border-gray-300 dark:border-gray-700 p-3 space-y-2">
        <div className="flex items-center gap-2 text-xs text-gray-500"><ClipboardPaste size={14} /> {L('แปะข้อมูลชั่วคราว (เห็นเฉพาะคุณ) — วางตารางได้ รูปแบบไม่เพี้ยน', 'Temporary scratch pad (only you can see it) — paste tables with formatting intact')}</div>
        <input value={title} onChange={e => setTitle(e.target.value)} placeholder={L('หัวข้อ (ไม่ใส่ก็ได้)', 'Title (optional)')}
          className="w-full text-sm border border-gray-200 dark:border-gray-700 rounded-lg px-3 py-1.5 bg-white dark:bg-gray-900" />
        <textarea ref={addRef} value={text} onChange={e => setText(e.target.value)} rows={3} placeholder={L('วางหรือพิมพ์ที่นี่… (Ctrl+V)', 'Paste or type here… (Ctrl+V)')}
          onPaste={e => { if (rich.capture(e.clipboardData.getData('text/html'))) e.preventDefault() }}
          onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); add() } }}
          className="w-full text-sm border border-gray-200 dark:border-gray-700 rounded-lg px-3 py-2 bg-white dark:bg-gray-900 resize-y" />
        {rich.html && <RichPasteChip html={rich.html} onFlatten={() => rich.flatten(t => setText(p => (p.trim() ? `${p}\n${t}` : t)))} onDiscard={rich.clear} />}
        <div className="flex justify-end">
          <button onClick={add} disabled={saving || (!text.trim() && !rich.html)}
            className="px-3 py-1.5 rounded-lg bg-primary-600 text-white text-xs font-medium disabled:opacity-40 inline-flex items-center gap-1">
            {saving ? <Loader2 size={12} className="animate-spin" /> : <Pin size={12} />} {L('แปะไว้', 'Pin it')} <span className="opacity-60">Ctrl+Enter</span>
          </button>
        </div>
      </div>}

      {loading ? <p className="text-sm text-gray-400 text-center py-6">{L('กำลังโหลด…', 'Loading…')}</p>
        : sorted.length === 0 ? (linkRows.length ? null : <p className="text-sm text-gray-400 text-center py-6">{L('ยังไม่มีอะไรแปะไว้', 'Nothing pinned yet')}</p>)
        : <div ref={canvasRef} className="relative" style={{ height: canvasH }}>
            {sorted.map((c, i) => {
              const r = splitRich(c.ClipText)
              const b = boxOf(c.id, i)
              return (
                <div key={c.id} style={{ left: b.x, top: b.y, width: b.w, height: b.h, zIndex: topId === c.id ? 30 : 20 }} onPointerDown={() => setTopId(c.id)}
                  className={`hd-clip-card absolute flex flex-col rounded-xl border bg-white dark:bg-gray-900 overflow-hidden ${c.Pinned ? 'border-amber-400 shadow-[0_0_0_1px_rgba(251,191,36,.35)]' : 'border-gray-200 dark:border-gray-800'}`}>
                  <div onPointerDown={e => grab(e, c.id, i, 'move')} title={L('ลากเพื่อย้าย', 'Drag to move')}
                    className="flex items-center gap-1.5 px-3 py-2 border-b border-gray-100 dark:border-gray-800 cursor-move select-none touch-none">
                    {c.Pinned && <Pin size={12} className="text-amber-500 fill-amber-500 shrink-0" />}
                    <p className="flex-1 min-w-0 text-sm font-semibold truncate">{c.Title}</p>
                    <span className="text-[10px] text-gray-400 shrink-0">{timeAgo(c.Created)}</span>
                    <button onClick={() => setEditing(editing === c.id ? null : c.id)} title={L('แก้ไข', 'Edit')} className={`p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800 ${editing === c.id ? 'text-primary-600' : 'text-gray-400'}`}><Pencil size={13} /></button>
                    <button onClick={() => togglePin(c)} title={c.Pinned ? L('เลิก Pin', 'Unpin') : L('Pin ไว้บนสุด', 'Pin to top')} className={`p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800 ${c.Pinned ? 'text-amber-500' : 'text-gray-400'}`}><Pin size={13} /></button>
                    <ClipLinkPicker have={parseLinks(c.LinksJSON)} onPick={l => setLinks(c, [...parseLinks(c.LinksJSON), l])} />
                    <button onClick={() => setMoving({ c, dest: 'note' })} disabled={busy === c.id} title={L('ย้ายเข้า Notes ของโครงการ', 'Move to project Notes')} className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-400 hover:text-primary-600"><StickyNote size={13} /></button>
                    <button onClick={() => setMoving({ c, dest: 'comment' })} disabled={busy === c.id} title={L('ย้ายเข้า Comment ของโครงการ (ภายใน)', 'Move to project Comment (internal)')} className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-400 hover:text-primary-600"><MessageSquare size={13} /></button>
                    <button onClick={() => remove(c)} title={L('ลบ', 'Delete')} className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-400 hover:text-red-500"><Trash2 size={13} /></button>
                  </div>
                  <ClipLinkChips links={parseLinks(c.LinksJSON)} onRemove={l => setLinks(c, parseLinks(c.LinksJSON).filter(x => !(x.k === l.k && x.id === l.id)))} />
                  {editing === c.id
                    ? <div className="p-3 flex-1 min-h-0 overflow-auto"><ClipEditor id={c.id} title={c.Title} text={c.ClipText} onDone={saved => { setEditing(null); if (saved) setClips(p => p.map(x => x.id === c.id ? { ...x, ...saved } : x)) }} /></div>
                    : <div className="p-3 space-y-2 flex-1 min-h-0 overflow-auto" onDoubleClick={() => setEditing(c.id)} title={L('ดับเบิลคลิกเพื่อแก้ไข', 'Double-click to edit')}>
                        {r.plain && <SmartText text={r.plain} className="text-sm text-gray-700 dark:text-gray-300" />}
                        {r.html && <RichHtml html={r.html} />}
                      </div>}
                  <span onPointerDown={e => grab(e, c.id, i, 'size')} title={L('ลากเพื่อย่อ/ขยาย', 'Drag to resize')}
                    className="absolute right-0 bottom-0 w-4 h-4 cursor-nwse-resize touch-none bg-[linear-gradient(135deg,transparent_50%,rgba(148,163,184,.7)_50%)]" />
                </div>
              )
            })}
          </div>}
      {moving && <MoveToProject dest={moving.dest} defaultId={moving.c.ProjectID ?? undefined} onClose={() => setMoving(null)} onPick={pid => moveTo(moving.c, moving.dest, pid)} />}
    </div>
  )
}
