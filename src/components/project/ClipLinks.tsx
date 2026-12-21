import { useEffect, useState } from 'react'
import { Globe, Notebook, AppWindow, Link2, X, ExternalLink, Search } from 'lucide-react'
import { Modal } from '../common/Modal'
import { NoteGate } from '../common/NoteGate'
import { RichHtml } from '../common/RichHtml'
import { SmartText } from '../common/SmartText'
import { spGet } from '../../services/sharepoint'
import { splitRich } from '../../utils/richComment'
import { useAppStore } from '../../store/useAppStore'
import { L, label } from '../../i18n/labels'
import type { ClipLink, LinkKind } from '../../utils/clipLinks'

/** ลิงก์ที่ผูกกับแผ่นกระดานจด — แค่อ้างอิงไว้เปิดดู ไม่แก้ต้นทาง · เก็บเป็น JSON ในคอลัมน์ LinksJSON */

interface Item { id: number; Title: string; URL?: string; Category?: string; Username?: string; Note?: string; NoteContent?: string; Customer?: string; Status?: string; CreatedByEmail?: string; SharedWith?: string }
const SRC: Record<LinkKind, { list: string; select: string; icon: typeof Globe }> = {
  portal: { list: 'IT_Portals', select: 'Id,Title,URL,Category,Username,Note', icon: Globe },
  note: { list: 'IT_Tools', select: 'Id,Title,NoteContent,Category,CreatedByEmail,SharedWith', icon: Notebook },
  app: { list: 'PM_Applications', select: 'Id,Title,URL,Customer,Status,Note', icon: AppWindow },
}
const kindName = (k: LinkKind) => k === 'portal' ? 'Portal' : k === 'note' ? 'Tools & Notes' : 'Application'

const cache: Partial<Record<LinkKind, Promise<Item[]>>> = {}
function loadKind(k: LinkKind): Promise<Item[]> {
  return cache[k] ??= spGet<Item>(SRC[k].list, undefined, SRC[k].select, 'Title asc', 2000).catch(() => { delete cache[k]; return [] })
}

/** ชิปลิงก์บนแผ่น — กดเปิดดูรายละเอียด · × เอาออก */
export function ClipLinkChips({ links, onRemove }: { links: ClipLink[]; onRemove?: (l: ClipLink) => void }) {
  // เปิดได้หลายรายการพร้อมกัน — แต่ละป๊อปอัปลากแยกกันได้
  const [views, setViews] = useState<ClipLink[]>([])
  const same = (a: ClipLink, b: ClipLink) => a.k === b.k && a.id === b.id
  if (!links.length) return null
  return (
    <>
      <div className="flex flex-wrap gap-1.5 px-3 pt-2">
        {links.map(l => {
          const Icon = SRC[l.k].icon
          return (
            <span key={`${l.k}-${l.id}`} className="inline-flex items-center gap-1 rounded-full border border-primary-200 dark:border-primary-800 bg-primary-50 dark:bg-primary-900/20 text-primary-700 dark:text-primary-300 text-[11px] pl-2 pr-1 py-0.5">
              <button type="button" onClick={() => setViews(v => v.some(x => same(x, l)) ? v : [...v, l])} className="inline-flex items-center gap-1 hover:underline" title={L('เปิดดู', 'Open')}><Icon size={11} />{l.t}</button>
              {onRemove && <button type="button" onClick={() => onRemove(l)} className="p-0.5 rounded-full hover:bg-primary-100 dark:hover:bg-primary-900/40" title={L('เอาออก', 'Remove')}><X size={10} /></button>}
            </span>
          )
        })}
      </div>
      {views.map((v, i) => <LinkViewer key={`${v.k}-${v.id}`} link={v} shift={i} onClose={() => setViews(p => p.filter(x => !same(x, v)))} />)}
    </>
  )
}

function Row({ k, v }: { k: string; v?: string | null }) {
  return v ? <div><p className="text-[11px] text-gray-400">{k}</p><p className="text-sm break-words">{v}</p></div> : null
}

function LinkViewer({ link, shift = 0, onClose }: { link: ClipLink; shift?: number; onClose: () => void }) {
  const [it, setIt] = useState<Item | null | undefined>(undefined)
  useEffect(() => { loadKind(link.k).then(a => setIt(a.find(x => x.id === link.id) ?? null)) }, [link])
  return (
    <Modal open onClose={onClose} title={`${kindName(link.k)} · ${link.t}`} size="md" draggable shift={shift}>
      {it === undefined ? <p className="text-sm text-gray-400 py-6 text-center">{L('กำลังโหลด…', 'Loading…')}</p>
        : it === null ? <p className="text-sm text-gray-400 py-6 text-center">{L('ไม่พบรายการนี้แล้ว (อาจถูกลบหรือไม่มีสิทธิ์)', 'Item not found (deleted or no access)')}</p>
        : <div className="space-y-3">
            {it.URL && <a href={it.URL} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-primary-600 hover:underline break-all"><ExternalLink size={13} />{it.URL}</a>}
            <div className="grid grid-cols-2 gap-3">
              <Row k={L('หมวด', 'Category')} v={it.Category} />
              <Row k="Username" v={it.Username} />
              <Row k={L('ลูกค้า', 'Customer')} v={it.Customer} />
              <Row k={L('สถานะ', 'Status')} v={it.Status ? label(it.Status) : undefined} />
            </div>
            {link.k === 'note' && (() => { const r = splitRich(it.NoteContent); return <div className="space-y-2">{r.plain && <SmartText text={r.plain} className="text-sm" />}{r.html && <RichHtml html={r.html} />}</div> })()}
            {link.k === 'portal' && <NoteGate list="IT_Portals" id={it.id} title={it.Title} hasNote={!!it.Note}><Row k={L('หมายเหตุ', 'Note')} v={it.Note} /></NoteGate>}
            {link.k === 'app' && it.Note && <p className="text-xs whitespace-pre-wrap rounded-lg bg-gray-50 dark:bg-gray-800/50 p-2.5">{it.Note}</p>}
            <a href={`#/${link.k === 'portal' ? 'portals' : link.k === 'note' ? 'tools' : 'applications'}`} className="inline-block text-xs text-gray-400 hover:text-primary-600">{L('เปิดหน้า', 'Go to')} {kindName(link.k)} →</a>
          </div>}
    </Modal>
  )
}

/** ปุ่ม 🔗 + ป๊อปอัปเลือกรายการมาผูก */
export function ClipLinkPicker({ have, onPick }: { have: ClipLink[]; onPick: (l: ClipLink) => void }) {
  const me = (useAppStore(s => s.user?.email) ?? '').toLowerCase()
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState<LinkKind>('portal')
  const [items, setItems] = useState<Item[] | null>(null)
  const [q, setQ] = useState('')
  useEffect(() => {
    if (!open) return
    let live = true
    loadKind(kind).then(a => { if (live) setItems(a) })
    return () => { live = false; setItems(null) }
  }, [open, kind])
  const visible = (items ?? [])
    .filter(x => kind !== 'note' || (x.CreatedByEmail ?? '').toLowerCase() === me || (x.SharedWith ?? '').toLowerCase().split(',').map(s => s.trim()).includes(me))
    .filter(x => !q || `${x.Title} ${x.URL ?? ''} ${x.Customer ?? ''} ${x.Category ?? ''}`.toLowerCase().includes(q.toLowerCase()))
    .slice(0, 200)
  const has = (id: number) => have.some(h => h.k === kind && h.id === id)
  return (
    <>
      <button onClick={() => setOpen(true)} title={L('ผูก Portal / Tools & Notes / Application', 'Link Portal / Tools & Notes / Application')} className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-400 hover:text-primary-600"><Link2 size={13} /></button>
      <Modal open={open} onClose={() => setOpen(false)} title={L('ผูกรายการเข้ากับแผ่นนี้', 'Link items to this clip')} size="md">
        <div className="space-y-3">
          <div className="flex gap-1 bg-gray-100 dark:bg-gray-800 rounded-lg p-1">
            {(['portal', 'note', 'app'] as LinkKind[]).map(k => {
              const Icon = SRC[k].icon
              return <button key={k} onClick={() => { setKind(k); setQ('') }} className={`flex-1 inline-flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-md text-xs font-medium ${kind === k ? 'bg-white dark:bg-gray-900 shadow text-gray-900 dark:text-gray-100' : 'text-gray-500'}`}><Icon size={13} />{kindName(k)}</button>
            })}
          </div>
          <label className="flex items-center gap-2 rounded-lg border border-gray-200 dark:border-gray-700 px-3 py-1.5">
            <Search size={14} className="text-gray-400" />
            <input value={q} onChange={e => setQ(e.target.value)} autoFocus placeholder={L('ค้นหา…', 'Search…')} className="flex-1 bg-transparent text-sm outline-none" />
          </label>
          <div className="max-h-80 overflow-y-auto divide-y divide-gray-100 dark:divide-gray-800 rounded-lg border border-gray-200 dark:border-gray-800">
            {items === null ? <p className="text-sm text-gray-400 py-6 text-center">{L('กำลังโหลด…', 'Loading…')}</p>
              : visible.length === 0 ? <p className="text-sm text-gray-400 py-6 text-center">{L('ไม่พบรายการ', 'No items')}</p>
              : visible.map(x => (
                <button key={x.id} disabled={has(x.id)} onClick={() => onPick({ k: kind, id: x.id, t: x.Title })}
                  className="w-full text-left px-3 py-2 hover:bg-gray-50 dark:hover:bg-gray-800/60 disabled:opacity-40 flex items-center gap-2">
                  <span className="flex-1 min-w-0"><span className="block text-sm truncate">{x.Title}</span>
                    <span className="block text-[11px] text-gray-400 truncate">{[x.Category, x.Customer, x.URL].filter(Boolean).join(' · ')}</span></span>
                  {has(x.id) ? <span className="text-[11px] text-gray-400">{L('ผูกแล้ว', 'Linked')}</span> : <span className="text-[11px] text-primary-600">+ {L('ผูก', 'Link')}</span>}
                </button>
              ))}
          </div>
        </div>
      </Modal>
    </>
  )
}

/** ปุ่ม 🔗 บนการ์ด Portal / Tools & Notes / Application — ผูก/เลิกผูกเข้ากระดานจดส่วนตัว */
export function BoardLinkButton({ k, id, title, linked, onToggle }: { k: LinkKind; id: number; title: string; linked: boolean; onToggle: (k: LinkKind, id: number, title: string) => void }) {
  return (
    <button type="button" onClick={e => { e.stopPropagation(); onToggle(k, id, title) }}
      title={linked ? L('เอาออกจากกระดานจด', 'Remove from Clipboard') : L('ผูกเข้ากระดานจด', 'Link to Clipboard')}
      className={`p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800 ${linked ? 'text-amber-500' : 'text-gray-400 hover:text-primary-600'}`}>
      <Link2 size={13} />
    </button>
  )
}
