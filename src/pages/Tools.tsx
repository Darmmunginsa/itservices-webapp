import { useEffect, useState } from 'react'
import { useBoardLinks } from '../services/clipBoardLinks'
import { BoardLinkButton } from '../components/project/ClipLinks'
import { useSearchParams } from 'react-router-dom'
import { Plus, Pencil, Trash2, Search, Notebook, Pin } from 'lucide-react'
import { Header } from '../components/layout/Header'
import { Button } from '../components/common/Button'
import { OptionSelect } from '../components/common/OptionSelect'
import { Modal } from '../components/common/Modal'
import { SkeletonCard } from '../components/common/Skeleton'
import { spGet, spCreate, spUpdate, spDelete } from '../services/sharepoint'
import { AttachmentSection } from '../components/common/AttachmentSection'
import { RichNote } from '../components/common/RichNote'
import { referencedFiles } from '../utils/richNote'
import { joinRich, splitRich, commentPlain } from '../utils/richComment'
import { useRichPaste } from '../hooks/useRichPaste'
import { RichPasteChip } from '../components/common/RichPaste'
import { SearchMultiSelect } from '../components/common/SearchSelect'
import type { AgentProfile } from '../types/common'
import { useAppStore } from '../store/useAppStore'
import { formatDate } from '../utils/dateUtils'
import type { FocusItem } from '../types/common'
import { useT } from '../i18n/useT'
import { L } from '../i18n/labels'

interface ToolNote {
  id: number
  Title: string
  NoteContent: string
  Category?: string
  CreatedByEmail: string
  SharedWith?: string        // อีเมลคั่นด้วย , — คนที่เจ้าของแชร์ให้เห็นโน้ตนี้
  Modified: string
  Created: string
  AttachmentFiles?: { FileName: string }[]
}

/** อีเมลที่โน้ตถูกแชร์ให้ */
const sharedList = (raw?: string): string[] =>
  (raw ?? '').split(',').map(s => s.trim()).filter(Boolean)

const EMPTY_FORM = { title: '', category: '', noteContent: '', sharedWith: [] as string[] }
const NL = String.fromCharCode(10)

const CATEGORY_COLORS: Record<string, string> = {
  'งานทั่วไป':   'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300',
  'เทคนิค':      'bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300',
  'ลูกค้า':      'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300',
  'อื่นๆ':       'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400',
}
const CATEGORIES = Object.keys(CATEGORY_COLORS)

/** ชื่อหมวดสำหรับแสดงผล (ค่าที่เก็บใน SharePoint ยังเป็นภาษาไทยเดิม) */
function catLabel(cat: string): string {
  const m: Record<string, string> = {
    'ทั้งหมด': L('ทั้งหมด', 'All'), 'งานทั่วไป': L('งานทั่วไป', 'General'), 'เทคนิค': L('เทคนิค', 'Technical'),
    'ลูกค้า': L('ลูกค้า', 'Customer'), 'อื่นๆ': L('อื่นๆ', 'Other'),
  }
  return m[cat] ?? cat
}

function categoryColor(cat?: string) {
  return cat ? (CATEGORY_COLORS[cat] ?? CATEGORY_COLORS['อื่นๆ']) : CATEGORY_COLORS['อื่นๆ']
}

export default function Tools() {
  const { user, addToast } = useAppStore()
  const boardEmail = user?.email
  const board = useBoardLinks()
  const boardToggle = (k: 'portal' | 'note' | 'app', id: number, t: string) => {
    if (!boardEmail) return
    board.toggle(k, id, t, boardEmail)
      .then(on => addToast('success', on ? L('ผูกเข้ากระดานจดแล้ว', 'Linked to Clipboard') : L('เอาออกจากกระดานจดแล้ว', 'Removed from Clipboard')))
      .catch(() => addToast('error', L('ผูกไม่ได้ — ต้องมีคอลัมน์ LinksJSON ในลิสต์ HD_Clips', 'Cannot link — HD_Clips needs a LinksJSON column')))
  }
  const tr = useT()
  const [notes, setNotes] = useState<ToolNote[]>([])
  const [agents, setAgents] = useState<AgentProfile[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [catFilter, setCatFilter] = useState('ทั้งหมด')

  const [showModal, setShowModal] = useState(false)
  const [editing, setEditing] = useState<ToolNote | null>(null)
  const [form, setForm] = useState({ ...EMPTY_FORM })
  const [saving, setSaving] = useState(false)

  const [viewing, setViewing] = useState<ToolNote | null>(null)
  // รูปแบบต้นฉบับที่วางมา (ตาราง/ลิงก์/รูป) — เก็บต่อท้ายเนื้อหา
  // ไวยากรณ์เดิมของโน้ต (## หัวข้อ, -, [[ไฟล์]]) จึงยังทำงานกับส่วนที่พิมพ์เองครบ
  const rich = useRichPaste(msg => addToast('info', msg))
  const [focusNotes, setFocusNotes] = useState<FocusItem[]>([])
  const [pinBusy, setPinBusy] = useState<number | null>(null)

  // เจ้าของโน้ตเท่านั้นที่แก้/ลบ/แนบไฟล์ได้ — คนที่ถูกแชร์ให้ดูอย่างเดียว
  const isOwner = (n: ToolNote) => (n.CreatedByEmail ?? '').toLowerCase() === (user?.email ?? '').toLowerCase()

  async function load() {
    if (!user) return
    setLoading(true)
    try {
      // โน้ตของเรา + โน้ตที่คนอื่นแชร์ให้เรา — ดึงแยกกันแล้วรวม
      // (substringof ใน SharePoint ใช้กับคอลัมน์ข้อความยาวไม่ได้เสมอไป จึงกรองฝั่งเราเอง)
      const [mine, shared] = await Promise.all([
        spGet<ToolNote>('IT_Tools', `CreatedByEmail eq '${user.email}'`,
          '*,AttachmentFiles/FileName', 'Modified desc', 500, 'AttachmentFiles')
          .catch(() => spGet<ToolNote>('IT_Tools', `CreatedByEmail eq '${user.email}'`, undefined, 'Modified desc')),
        spGet<ToolNote>('IT_Tools', `CreatedByEmail ne '${user.email}'`,
          '*,AttachmentFiles/FileName', 'Modified desc', 500, 'AttachmentFiles')
          .catch(() => [] as ToolNote[]),
      ])
      const me = user.email.toLowerCase()
      const sharedToMe = shared.filter(n => sharedList(n.SharedWith).some(e => e.toLowerCase() === me))
      setNotes([...mine, ...sharedToMe])
    } catch {
      addToast('error', L('โหลดข้อมูล Tools ไม่ได้', 'Failed to load Tools'))
    } finally {
      setLoading(false)
    }
  }

  function loadAgents() {
    spGet<AgentProfile>('HD_AgentProfiles', undefined, 'Id,Title,EmailText', 'Title asc', 500)
      .then(setAgents).catch(() => {})
  }

  async function loadFocus() {
    if (!user) return
    try {
      const f = await spGet<FocusItem>('HD_Focus', `FocusedEmail eq '${user.email}' and FocusType eq 'Note'`)
      setFocusNotes(f)
    } catch { /* ignore */ }
  }

  useEffect(() => { load(); loadFocus(); loadAgents() }, [user])

  // เปิด note อัตโนมัติเมื่อมาจากลิงก์ Focus (/tools?note=<id>)
  const [searchParams, setSearchParams] = useSearchParams()
  useEffect(() => {
    const noteId = searchParams.get('note')
    if (!noteId || notes.length === 0) return
    const target = notes.find(n => String(n.id) === noteId)
    if (target) {
      setViewing(target)
      searchParams.delete('note')
      setSearchParams(searchParams, { replace: true })
    }
  }, [notes, searchParams, setSearchParams])

  // set ของ note id ที่ pin แล้ว (RefID เก็บเป็น string)
  const pinnedSet = new Set(focusNotes.map(f => String(f.RefID)))

  async function togglePin(note: ToolNote, e: React.MouseEvent) {
    e.stopPropagation()
    if (!user) return
    setPinBusy(note.id)
    try {
      const existing = focusNotes.find(f => String(f.RefID) === String(note.id))
      if (existing) {
        await spDelete('HD_Focus', existing.id)
        setFocusNotes(prev => prev.filter(f => f.id !== existing.id))
        addToast('success', L('เอาออกจาก Focus แล้ว', 'Removed from Focus'))
      } else {
        const res = await spCreate('HD_Focus', {
          Title: note.Title,
          RefID: String(note.id),
          FocusType: 'Note',
          FocusedBy: user.displayName,
          FocusedEmail: user.email,
          Status: 'Note',
        })
        setFocusNotes(prev => [...prev, {
          id: res.id, Title: note.Title, RefID: String(note.id),
          FocusType: 'Note', FocusedBy: user.displayName, FocusedEmail: user.email, Status: 'Note',
        }])
        addToast('success', L('Pin ไว้ที่ Focus แล้ว', 'Pinned to Focus'))
      }
    } catch { addToast('error', L('เกิดข้อผิดพลาด', 'An error occurred')) }
    finally { setPinBusy(null) }
  }

  function openCreate() {
    setEditing(null)
    setForm({ ...EMPTY_FORM })
    rich.clear()          // ไม่ให้รูปแบบจากโน้ตที่เพิ่งแก้ค้างมาถึงโน้ตใหม่
    setShowModal(true)
  }

  function openEdit(note: ToolNote) {
    setEditing(note)
    // แยกบล็อกรูปแบบออกจากข้อความ ไม่งั้นแท็กจะไปโผล่ในช่องพิมพ์ให้แก้มือ
    const { plain, html } = splitRich(note.NoteContent)
    rich.setHtml(html)
    setForm({ title: note.Title, category: note.Category ?? '', noteContent: plain, sharedWith: sharedList(note.SharedWith) })
    setShowModal(true)
    setViewing(null)
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!form.title.trim() || (!form.noteContent.trim() && !rich.html)) return
    setSaving(true)
    const payload = {
      Title: form.title.trim(),
      NoteContent: joinRich(form.noteContent, rich.html),
      Category: form.category || undefined,
      SharedWith: form.sharedWith.join(', '),
    }
    try {
      if (editing) {
        await spUpdate('IT_Tools', editing.id, payload)
        addToast('success', L('อัปเดต Notes แล้ว', 'Note updated'))
      } else {
        await spCreate('IT_Tools', { ...payload, CreatedByEmail: user!.email })
        addToast('success', L('บันทึก Notes แล้ว', 'Note saved'))
      }
      setShowModal(false)
      rich.clear()
      load()
    } catch {
      addToast('error', L('เกิดข้อผิดพลาด', 'An error occurred'))
    } finally {
      setSaving(false)
    }
  }

  async function remove(note: ToolNote) {
    if (!window.confirm(L(`ลบ "${note.Title}"?`, `Delete "${note.Title}"?`))) return
    try {
      await spDelete('IT_Tools', note.id)
      setNotes(prev => prev.filter(n => n.id !== note.id))
      if (viewing?.id === note.id) setViewing(null)
      addToast('success', L('ลบ Notes แล้ว', 'Note deleted'))
    } catch {
      addToast('error', L('เกิดข้อผิดพลาด', 'An error occurred'))
    }
  }

  const allCats = ['ทั้งหมด', ...CATEGORIES]
  const filtered = notes.filter(n => {
    const matchSearch = n.Title.toLowerCase().includes(search.toLowerCase()) ||
      commentPlain(n.NoteContent).toLowerCase().includes(search.toLowerCase())
    const matchCat = catFilter === 'ทั้งหมด' || n.Category === catFilter
    return matchSearch && matchCat
  })

  const ic = 'w-full border border-gray-200 dark:border-gray-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-gray-900 focus:outline-none focus:ring-2 focus:ring-primary-500'
  const lc = 'block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1'

  return (
    <div className="min-h-screen">
      <Header title="Tools & Notes" />
      <div className="p-4 md:p-6">

        {/* Title */}
        <div className="flex items-center justify-between mb-5">
          <div>
            <h1 className="text-xl font-bold text-gray-900 dark:text-gray-100 flex items-center gap-2">
              <Notebook size={20} className="text-primary-600" /> Tools &amp; Notes
            </h1>
            <p className="text-xs text-gray-400 mt-0.5">{tr('tools.subtitle')}</p>
          </div>
          <Button onClick={openCreate} className="flex items-center gap-2">
            <Plus size={15} /> {tr('tools.create')}
          </Button>
        </div>

        {/* Filters */}
        <div className="flex flex-col sm:flex-row gap-2 mb-4">
          <div className="relative flex-1">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder={tr('tools.search')}
              className="w-full pl-8 pr-3 py-2 text-sm border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 focus:outline-none focus:ring-2 focus:ring-primary-500"
            />
          </div>
          <div className="flex gap-1.5 flex-wrap">
            {allCats.map(c => (
              <button
                key={c}
                onClick={() => setCatFilter(c)}
                className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                  catFilter === c
                    ? 'bg-primary-600 text-white'
                    : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-400 border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700'
                }`}
              >
                {catLabel(c)}
              </button>
            ))}
          </div>
        </div>

        {/* Content */}
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[...Array(6)].map((_, i) => <SkeletonCard key={i} />)}
          </div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-20 text-gray-400">
            <Notebook size={40} className="mx-auto mb-3 opacity-30" />
            <p className="text-sm">{notes.length === 0 ? tr('tools.createNote') : '-'}</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filtered.map(note => (
              <div
                key={note.id}
                onClick={() => setViewing(note)}
                className="subpanel bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl p-4 cursor-pointer hover:shadow-md hover:border-primary-300 dark:hover:border-primary-700 transition-all group"
              >
                <div className="flex items-start justify-between gap-2 mb-2">
                  <h3 className="font-semibold text-sm text-gray-900 dark:text-gray-100 line-clamp-1 flex-1">
                    {note.Title}
                  </h3>
                  <div className="flex gap-1 flex-shrink-0" onClick={e => e.stopPropagation()}>
                    <BoardLinkButton k="note" id={note.id} title={note.Title} linked={board.linked('note', note.id)} onToggle={boardToggle} />
                    <button onClick={e => togglePin(note, e)} disabled={pinBusy === note.id} title={pinnedSet.has(String(note.id)) ? L('เอาออกจาก Focus', 'Remove from Focus') : L('Pin ไว้ที่ Focus', 'Pin to Focus')}
                      className={`p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors ${pinnedSet.has(String(note.id)) ? 'text-primary-600' : 'text-gray-400 hover:text-primary-600 opacity-0 group-hover:opacity-100'}`}>
                      <Pin size={13} className={pinnedSet.has(String(note.id)) ? 'fill-current' : ''} />
                    </button>
                    {/* คนที่ถูกแชร์ให้ดูอย่างเดียว — ไม่มีปุ่มแก้/ลบ */}
                    {isOwner(note) && (<>
                      <button onClick={() => openEdit(note)}
                        className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-400 hover:text-primary-600 transition-colors opacity-0 group-hover:opacity-100">
                        <Pencil size={13} />
                      </button>
                      <button onClick={() => remove(note)}
                        className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-400 hover:text-red-500 transition-colors opacity-0 group-hover:opacity-100">
                        <Trash2 size={13} />
                      </button>
                    </>)}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 mb-2">
                  {note.Category && (
                    <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${categoryColor(note.Category)}`}>
                      {catLabel(note.Category)}
                    </span>
                  )}
                  {!isOwner(note) && (
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-300"
                      title={L(`เจ้าของ: ${note.CreatedByEmail}`, `Owner: ${note.CreatedByEmail}`)}>
                      {L('แชร์มาให้', 'Shared with you')}
                    </span>
                  )}
                  {isOwner(note) && sharedList(note.SharedWith).length > 0 && (
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300">
                      🔗 {L('แชร์', 'Shared')} {sharedList(note.SharedWith).length}
                    </span>
                  )}
                  {(note.AttachmentFiles ?? []).length > 0 && (
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300">
                      📎 {(note.AttachmentFiles ?? []).length}
                    </span>
                  )}
                </div>
                <p className="text-xs text-gray-500 dark:text-gray-400 line-clamp-4 whitespace-pre-wrap leading-relaxed">
                  {commentPlain(note.NoteContent)}
                </p>
                <p className="text-xs text-gray-300 dark:text-gray-600 mt-3 text-right">
                  {formatDate(note.Modified)}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ── View Note Modal ── */}
      <Modal open={!!viewing} onClose={() => setViewing(null)} title={viewing?.Title ?? ''} size="lg">
        {viewing && (
          <div>
            <div className="flex items-center gap-2 mb-4">
              {viewing.Category && (
                <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${categoryColor(viewing.Category)}`}>
                  {catLabel(viewing.Category)}
                </span>
              )}
              <span className="text-xs text-gray-400 ml-auto">{tr('tools.lastEdit')}: {formatDate(viewing.Modified)}</span>
            </div>
            <div className="bg-gray-50 dark:bg-gray-800 rounded-lg p-4 max-h-[55vh] overflow-y-auto">
              {/* หัวข้อ/ลิงก์/ไฟล์แนบกลางเนื้อหา — ชุดเดียวกับแหล่งอ้างอิง */}
              <RichNote text={viewing.NoteContent} defaultOpenFirst={false} className="!text-sm"
                files={{ listName: 'IT_Tools', itemId: viewing.id, names: (viewing.AttachmentFiles ?? []).map(f => f.FileName) }} />
            </div>
            <div className="mt-3">
              <AttachmentSection listName="IT_Tools" itemId={viewing.id} readOnly={!isOwner(viewing)} />
            </div>
            {sharedList(viewing.SharedWith).length > 0 && (
              <p className="text-xs text-gray-400 mt-2">
                🔗 {L('แชร์ให้', 'Shared with')}: {sharedList(viewing.SharedWith).join(', ')}
              </p>
            )}
            <div className="flex justify-end gap-2 mt-4">
              <Button variant="ghost" onClick={() => setViewing(null)}>{tr('common.close')}</Button>
              {isOwner(viewing) && (
                <Button onClick={() => openEdit(viewing)} className="flex items-center gap-2">
                  <Pencil size={14} /> {tr('common.edit')}
                </Button>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* ── Create / Edit Modal ── */}
      <Modal
        open={showModal}
        onClose={() => setShowModal(false)}
        title={editing ? tr('tools.editNote') : tr('tools.createNote')}
        size="lg"
      >
        <form onSubmit={save} className="space-y-4">
          <div>
            <label className={lc}>{tr('tools.noteName')} *</label>
            <input
              required
              value={form.title}
              onChange={e => setForm(f => ({ ...f, title: e.target.value }))}
              className={ic}
              placeholder={tr('tools.namePlaceholder')}
            />
          </div>
          <div>
            <label className={lc}>{tr('common.category')}</label>
            <OptionSelect category="ToolNoteCategory" defaults={[...CATEGORIES]} value={form.category} onChange={v => setForm(f => ({ ...f, category: v }))} className={ic} />
          </div>
          <div>
            <label className={lc}>{tr('tools.content')} *</label>
            <textarea
              required={!rich.html}
              value={form.noteContent}
              onChange={e => setForm(f => ({ ...f, noteContent: e.target.value }))}
              onPaste={e => {
                // เก็บรูปแบบเฉพาะตอนที่มีรูปแบบจริง ไม่ใช่ทุกครั้งที่วาง
                // ไม่งั้นข้อความธรรมดาจะหลุดจากไวยากรณ์โน้ต (## / - / [[ไฟล์]]) ทั้งที่ไม่มีเหตุ
                if (rich.capture(e.clipboardData.getData('text/html'))) e.preventDefault()
              }}
              className={ic}
              rows={14}
              placeholder={tr('tools.contentPlaceholder')}
            />
            <div className="mt-1.5">
              <RichPasteChip html={rich.html}
                onFlatten={() => rich.flatten(t => setForm(f => ({
                  ...f,
                  noteContent: f.noteContent.trim() ? `${f.noteContent.replace(/\s+$/, '')}\n${t}` : t,
                })))}
                onDiscard={rich.clear} />
            </div>
            <p className="text-[11px] text-gray-400 mt-1">
              {L('หัวข้อใหม่', 'New heading')} <code className="bg-gray-100 dark:bg-gray-800 px-1 rounded">{L('## ชื่อหัวข้อ', '## Heading')}</code> ·{' '}
              {L('รายการย่อย', 'Bullet')} <code className="bg-gray-100 dark:bg-gray-800 px-1 rounded">-</code> ·{' '}
              {L('วาง URL ได้เลย · แทรกไฟล์แนบด้วย', 'Paste URLs directly · Insert attachments with')} <code className="bg-gray-100 dark:bg-gray-800 px-1 rounded">{L('[[ชื่อไฟล์.png]]', '[[filename.png]]')}</code> ·{' '}
              {L('ก็อปตารางจากเมล/Excel มาวางได้ รูปแบบจะถูกเก็บไว้', 'Tables pasted from email/Excel keep their formatting')}
            </p>
          </div>

          {/* แชร์ให้เพื่อนในทีม — เห็นอย่างเดียว แก้ไม่ได้ */}
          <div>
            <SearchMultiSelect
              label={L('แชร์ให้ (เห็นอย่างเดียว)', 'Share with (view only)')}
              options={agents
                .filter(a => a.EmailText && a.EmailText.toLowerCase() !== (user?.email ?? '').toLowerCase())
                .map(a => ({ value: a.EmailText as string, label: a.Title }))}
              selected={form.sharedWith}
              onToggle={v => setForm(f => ({
                ...f,
                sharedWith: f.sharedWith.includes(v) ? f.sharedWith.filter(x => x !== v) : [...f.sharedWith, v],
              }))}
            />
            <p className="text-[11px] text-amber-600 mt-1">
              ⚠ {L('การแชร์นี้คุมที่หน้าจอเท่านั้น — คนที่เข้า SharePoint ตรงยังเห็นได้ทุกโน้ต อย่าเก็บรหัสผ่านไว้ที่นี่', 'Sharing is enforced only in this UI — anyone with direct SharePoint access can see all notes. Do not store passwords here')}
            </p>
          </div>

          {/* ไฟล์แนบ — แนบได้หลังบันทึกครั้งแรก (ต้องมี id ก่อน) */}
          {editing ? (
            <div className="border-t border-gray-100 dark:border-gray-800 pt-3 space-y-2">
              <AttachmentSection listName="IT_Tools" itemId={editing.id} />
              {(editing.AttachmentFiles ?? []).length > 0 && (
                <div>
                  <p className="text-[11px] text-gray-500 mb-1">{L('แทรกไฟล์ลงในเนื้อหา (กดเพื่อเพิ่มท้ายเนื้อหา)', 'Insert file into content (click to append)')}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {(editing.AttachmentFiles ?? []).map(f => (
                      <button key={f.FileName} type="button"
                        onClick={() => setForm(fm => ({
                          ...fm,
                          noteContent: fm.noteContent + (!fm.noteContent || fm.noteContent.endsWith(NL) ? '' : NL) + '[[' + f.FileName + ']]' + NL,
                        }))}
                        className="text-[11px] px-2 py-1 rounded-lg border border-gray-200 dark:border-gray-700 hover:border-primary-400 text-gray-600 dark:text-gray-300">
                        + {f.FileName}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {(() => {
                const attached = (editing.AttachmentFiles ?? []).map(f => f.FileName.toLowerCase())
                // [[ไฟล์]] ใช้ได้แค่ในส่วนข้อความ บล็อกรูปแบบไม่ได้ผ่านตัวแกะนี้
                const missingFiles = referencedFiles(form.noteContent).filter(n => !attached.includes(n.toLowerCase()))
                return missingFiles.length > 0 ? (
                  <p className="text-[11px] text-amber-600">⚠ {L('เนื้อหาอ้างถึงไฟล์ที่ยังไม่ได้แนบ', 'Content references files not yet attached')}: {missingFiles.join(', ')}</p>
                ) : null
              })()}
            </div>
          ) : (
            <p className="text-[11px] text-gray-400">{L('แนบไฟล์ได้หลังบันทึกโน้ตแล้ว (กดแก้ไขอีกครั้ง)', 'Attach files after saving the note (click Edit again)')}</p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setShowModal(false)}>{tr('common.cancel')}</Button>
            <Button type="submit" disabled={saving}>
              {saving ? tr('common.saving') : editing ? tr('common.saveEdit') : tr('common.save')}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
