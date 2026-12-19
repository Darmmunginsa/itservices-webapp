import { useEffect, useMemo, useState } from 'react'
import { ShieldCheck, Search, Save, RotateCcw, Plus, Copy, CheckCheck, Pencil } from 'lucide-react'
import { Card } from '../common/Card'
import { Button } from '../common/Button'
import { spGet } from '../../services/sharepoint'
import { getAllPagePerms, savePagePerms, clearPagePerms, type PagePermRow } from '../../services/permissions'
import { PAGES } from '../../config/pages'
import { useAppStore } from '../../store/useAppStore'
import { useT } from '../../i18n/useT'
import { L } from '../../i18n/labels'
import { parseGrants, emptyGrants, dirtyEmails, GROUP_LABEL, groupPages, type Grants } from '../../utils/pagePerms'
import { ADMIN_TOOLS } from '../../utils/adminTools'
import type { AgentProfile } from '../../types/common'

// ── Admin: กำหนดสิทธิ์เข้าถึงหน้า "รายคน" (HD_PagePermissions) ──
//
// ซ้ายเลือกคน ขวาเห็นหน้าทั้งหมดจัดกลุ่มในจอเดียว ไม่มีแนวนอน
// แก้กี่คนก็ได้แล้วกด "บันทึกที่แก้ทั้งหมด" ครั้งเดียว · คัดลอกสิทธิ์จากคนอื่นได้
//
// แต่ละหน้ามี 2 ช่อง:  ☑ เข้าดูได้  ·  ✏️ แก้ไขได้ (เฉพาะหน้าที่มีอะไรให้ปลดล็อก — ดู `edit` ใน config/pages.ts)
// "แก้ไขได้" = ทำได้เท่า role ระดับ agent/supervisor ในหน้านั้น โดยไม่ต้องยก role ทั้งคน
// เก็บเป็น 'assets:edit' ในคอลัมน์เดิม — ไม่ต้องแก้ SharePoint
//
// ผู้ที่ยังไม่ถูกกำหนด = เข้าได้เฉพาะหน้าหลัก ; role Admin = เข้าได้ทุกหน้าเสมอ (กันล็อกตัวเอง)
const MANAGED = PAGES.filter(p => !p.always)
const GROUPED = groupPages(MANAGED)
const EDITABLE = MANAGED.filter(p => p.edit).length

interface UserRow { email: string; name: string; role?: string }

const clone = (g: Grants): Grants => ({ view: new Set(g.view), edit: new Set(g.edit) })

export function PagePermissionsPanel() {
  const { user, addToast } = useAppStore()
  const tr = useT()
  const [users, setUsers] = useState<UserRow[]>([])
  const [perms, setPerms] = useState<Map<string, PagePermRow>>(new Map())
  const [draft, setDraft] = useState<Map<string, Grants>>(new Map())
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [search, setSearch] = useState('')
  const [newEmail, setNewEmail] = useState('')
  const [selected, setSelected] = useState('')
  const [copyFrom, setCopyFrom] = useState('')

  // ตั้ง state ใน .then เท่านั้น — ไม่มี setState ตรง ๆ ระหว่าง effect
  function load() {
    Promise.all([
      spGet<AgentProfile>('HD_AgentProfiles', undefined, 'Id,Title,EmailText,Role', 'Title asc', 500).catch(() => [] as AgentProfile[]),
      getAllPagePerms().catch(() => [] as PagePermRow[]),
    ]).then(([profiles, rows]) => {
      const permMap = new Map<string, PagePermRow>()
      for (const r of rows) if (r.UserEmail) permMap.set(r.UserEmail.toLowerCase(), r)

      // รายชื่อ = คนใน AgentProfiles + คนที่มีแถวสิทธิ์อยู่แล้ว (เผื่อไม่มี profile)
      const byEmail = new Map<string, UserRow>()
      for (const p of profiles) {
        const em = (p.EmailText ?? '').toLowerCase()
        if (em) byEmail.set(em, { email: p.EmailText, name: p.Title, role: p.Role })
      }
      for (const [em, r] of permMap) if (!byEmail.has(em)) byEmail.set(em, { email: r.UserEmail, name: r.UserEmail })

      const list = [...byEmail.values()].sort((a, b) => a.name.localeCompare(b.name, 'th'))
      const d = new Map<string, Grants>()
      for (const u of list) d.set(u.email.toLowerCase(), parseGrants(permMap.get(u.email.toLowerCase())?.AllowedPages))
      setUsers(list); setPerms(permMap); setDraft(d); setLoading(false)
      // เลือกคนแรกให้ ไม่ปล่อยฝั่งขวาว่าง
      setSelected(prev => (prev && list.some(u => u.email.toLowerCase() === prev) ? prev : (list[0]?.email.toLowerCase() ?? '')))
    })
  }
  useEffect(() => { load() }, [])

  const saved = useMemo(() => {
    const m = new Map<string, Grants>()
    for (const [em, r] of perms) m.set(em, parseGrants(r.AllowedPages))
    return m
  }, [perms])
  // คนที่แก้แล้วยังไม่บันทึก — โชว์จุดที่ชื่อ และเป็นชุดที่ "บันทึกทั้งหมด" จะเขียน
  const dirty = useMemo(() => dirtyEmails(draft, saved), [draft, saved])

  const filtered = useMemo(() =>
    users.filter(u => [u.name, u.email].some(s => (s ?? '').toLowerCase().includes(search.toLowerCase()))),
    [users, search])

  const cur = users.find(u => u.email.toLowerCase() === selected)
  const curG = draft.get(selected) ?? emptyGrants()
  const curIsAdmin = cur?.role === 'Admin'

  function setGrants(email: string, g: Grants) {
    setDraft(prev => new Map(prev).set(email.toLowerCase(), g))
  }
  // เลิกดู = เลิกแก้ด้วย (แก้โดยไม่เห็นหน้า ไม่มีความหมาย)
  function toggleView(key: string) {
    const g = clone(curG)
    if (g.view.has(key)) {
      g.view.delete(key); g.edit.delete(key)
      // เลิกให้เข้าหน้า Admin = เลิกสิทธิ์เครื่องมือในหน้านั้นด้วย (ไม่ค้างไว้เงียบ ๆ)
      if (key === 'admin') for (const k of [...g.view, ...g.edit]) if (k.startsWith('admin.')) { g.view.delete(k); g.edit.delete(k) }
    } else g.view.add(key)
    setGrants(selected, g)
  }
  // ติ๊กแก้ = ติ๊กดูให้ด้วย
  function toggleEdit(key: string) {
    const g = clone(curG)
    if (g.edit.has(key)) g.edit.delete(key); else { g.edit.add(key); g.view.add(key) }
    setGrants(selected, g)
  }
  function toggleGroup(keys: string[], on: boolean) {
    const g = clone(curG)
    for (const k of keys) { if (on) g.view.add(k); else { g.view.delete(k); g.edit.delete(k) } }
    setGrants(selected, g)
  }
  function toggleGroupEdit(keys: string[], on: boolean) {
    const g = clone(curG)
    for (const k of keys) { if (on) { g.edit.add(k); g.view.add(k) } else g.edit.delete(k) }
    setGrants(selected, g)
  }

  async function saveMany(emails: string[]) {
    if (!emails.length) return
    setSaving(true)
    let ok = 0, fail = 0
    // ทีละคนตามลำดับ — กัน SharePoint throttle เมื่อกดบันทึก 20 คนพร้อมกัน
    for (const em of emails) {
      const u = users.find(x => x.email.toLowerCase() === em)
      if (!u) continue
      try {
        await savePagePerms(u.email, draft.get(em) ?? emptyGrants(), perms.get(em)?.id)
        ok++
      } catch { fail++ }
    }
    setSaving(false)
    if (fail) addToast('error', L(`บันทึกได้ ${ok} คน ไม่สำเร็จ ${fail} คน — ลองใหม่อีกครั้ง`, `Saved ${ok}, failed ${fail} — please try again`))
    else addToast('success', emails.length === 1 ? L(`บันทึกสิทธิ์ของ ${users.find(x => x.email.toLowerCase() === emails[0])?.name} แล้ว`, `Saved permissions for ${users.find(x => x.email.toLowerCase() === emails[0])?.name}`) : L(`บันทึกสิทธิ์ ${ok} คนแล้ว`, `Saved permissions for ${ok} people`))
    load()
  }

  async function reset(u: UserRow) {
    const existing = perms.get(u.email.toLowerCase())
    if (!existing) return
    if (!window.confirm(L(`ล้างสิทธิ์ของ ${u.name}? (จะกลับไปเป็น "ยังไม่ถูกกำหนด" = เข้าได้เฉพาะหน้าหลัก)`, `Clear permissions for ${u.name}? (reverts to "unassigned" = Home page only)`))) return
    try { await clearPagePerms(existing.id); addToast('success', L('ล้างสิทธิ์แล้ว', 'Permissions cleared')); load() }
    catch { addToast('error', tr('common.error')) }
  }

  function addUser() {
    const em = newEmail.trim().toLowerCase()
    if (!em || !em.includes('@')) { addToast('error', L('กรุณาใส่อีเมลให้ถูกต้อง', 'Please enter a valid email')); return }
    if (users.some(u => u.email.toLowerCase() === em)) { addToast('info', L('มีผู้ใช้นี้อยู่แล้ว', 'This user already exists')); setSelected(em); return }
    setUsers(prev => [...prev, { email: em, name: em }].sort((a, b) => a.name.localeCompare(b.name, 'th')))
    setDraft(prev => new Map(prev).set(em, emptyGrants()))
    setSelected(em)
    setNewEmail('')
  }

  // คัดลอกสิทธิ์ (ทั้งดูและแก้) จากคนอื่นมาเป็นร่าง — ตั้งคนใหม่ให้เหมือนคนในทีมเดียวกันได้ทันที
  function copyPerms() {
    if (!copyFrom || copyFrom === selected) return
    setGrants(selected, clone(draft.get(copyFrom) ?? emptyGrants()))
    setCopyFrom('')
  }

  // เฉพาะ Admin เท่านั้นที่แก้สิทธิ์คนอื่นได้
  if (user?.role !== 'Admin') return null

  const smallBtn = 'text-[11px] px-2 py-1 rounded-lg border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:border-primary-400'

  return (
    <Card>
      <div className="flex flex-wrap items-center gap-3 mb-1">
        <ShieldCheck size={18} className="text-primary-600" />
        <h2 className="text-sm font-semibold">{L('สิทธิ์การเข้าถึงหน้า (รายคน)', 'Page access (per person)')}</h2>
        {/* บันทึกทุกคนที่แก้ — ปุ่มเดียว ไม่ต้องกดทีละคน */}
        <div className="ml-auto flex items-center gap-2">
          {dirty.length > 0 && (
            <span className="text-xs text-amber-600 dark:text-amber-400">{L(`แก้แล้วยังไม่บันทึก ${dirty.length} คน`, `${dirty.length} unsaved changes`)}</span>
          )}
          <Button size="sm" onClick={() => saveMany(dirty)} disabled={saving || dirty.length === 0}>
            <CheckCheck size={14} /> {saving ? L('กำลังบันทึก…', 'Saving…') : L('บันทึกที่แก้ทั้งหมด', 'Save all changes') + (dirty.length ? ` (${dirty.length})` : '')}
          </Button>
        </div>
      </div>
      <p className="text-xs text-gray-400 mb-1">
        {L('เลือกคนทางซ้าย แล้วติ๊กหน้าที่ให้เข้าทางขวา · คนที่ยังไม่ถูกกำหนดเข้าได้เฉพาะหน้าหลัก · role', 'Pick a person on the left, then tick pages on the right · unassigned people can only access Home · role')}{' '}
        <b>Admin</b> {L('เข้าได้ทุกหน้าเสมอ (ป้องกันล็อกตัวเองออกจากระบบ)', 'always has access to every page (prevents self-lockout)')}
      </p>
      <p className="text-xs text-gray-400 mb-4 flex items-center gap-1.5 flex-wrap">
        <span>{L('☑ = เข้าดูได้', '☑ = can view')}</span>
        <span className="text-gray-300 dark:text-gray-600">·</span>
        <span className="inline-flex items-center gap-1"><Pencil size={11} className="text-amber-600" /> = <b>{L('แก้ไขได้', 'can edit')}</b> {L('ในหน้านั้น (เพิ่ม / แก้ / จัดการ เท่าทีม) โดยไม่ต้องเปลี่ยน role — ชี้ที่ดินสอเพื่อดูว่าปลดล็อกอะไร', 'on that page (add / edit / manage like the team) without changing role — hover the pencil to see what it unlocks')}</span>
      </p>

      {loading ? (
        <p className="text-sm text-gray-400 py-6 text-center">{tr('comp.loading')}</p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-[260px_1fr] gap-4">
          {/* ── ซ้าย: รายชื่อ ── */}
          <div className="space-y-2">
            <div className="relative">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
              <input value={search} onChange={e => setSearch(e.target.value)} placeholder={L('ค้นหาชื่อ / อีเมล', 'Search name / email')}
                className="pl-8 pr-3 py-1.5 text-sm border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 w-full" />
            </div>
            <div className="border border-gray-200 dark:border-gray-800 rounded-xl overflow-hidden max-h-[28rem] overflow-y-auto">
              {filtered.map(u => {
                const em = u.email.toLowerCase()
                const isDirty = dirty.includes(em)
                const isAdminUser = u.role === 'Admin'
                const g = draft.get(em) ?? emptyGrants()
                return (
                  <button key={em} onClick={() => setSelected(em)}
                    className={`w-full text-left px-3 py-2 border-b border-gray-100 dark:border-gray-800 last:border-0 transition-colors ${
                      selected === em ? 'bg-primary-50 dark:bg-primary-900/20' : 'hover:bg-gray-50 dark:hover:bg-gray-800/40'}`}>
                    <div className="flex items-center gap-1.5">
                      {isDirty && <span className="w-1.5 h-1.5 rounded-full bg-amber-500 flex-shrink-0" title={L('แก้แล้วยังไม่บันทึก', 'Unsaved changes')} />}
                      <p className="text-sm font-medium text-gray-800 dark:text-gray-100 truncate">{u.name}</p>
                    </div>
                    <p className="text-[10px] text-gray-400 truncate">{u.email}</p>
                    <p className="text-[10px] mt-0.5">
                      {isAdminUser
                        ? <span className="text-violet-600 dark:text-violet-300">{L('Admin — ทุกหน้า', 'Admin — all pages')}</span>
                        : !perms.has(em)
                          ? <span className="text-amber-600 dark:text-amber-400">{L('ยังไม่กำหนด', 'Unassigned')}</span>
                          : <span className="text-gray-400">
                              {L(`เข้าได้ ${[...g.view].filter(k => !k.startsWith('admin.')).length}/${MANAGED.length} หน้า`, `Access ${[...g.view].filter(k => !k.startsWith('admin.')).length}/${MANAGED.length} pages`)}
                              {g.edit.size > 0 && <span className="text-amber-600 dark:text-amber-400"> · {L('แก้ได้', 'edit')} {[...g.edit].filter(k => !k.startsWith('admin.')).length}{[...g.edit].some(k => k.startsWith('admin.')) ? L(` · เครื่องมือ Admin ${[...g.edit].filter(k => k.startsWith('admin.')).length}`, ` · Admin tools ${[...g.edit].filter(k => k.startsWith('admin.')).length}`) : ''}</span>}
                            </span>}
                    </p>
                  </button>
                )
              })}
              {filtered.length === 0 && <p className="text-center text-xs text-gray-400 py-6">{L('ไม่พบผู้ใช้', 'No users found')}</p>}
            </div>
            <div className="flex gap-1">
              <input value={newEmail} onChange={e => setNewEmail(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addUser() } }}
                placeholder={L('เพิ่มผู้ใช้ด้วยอีเมล...', 'Add user by email...')}
                className="flex-1 px-3 py-1.5 text-sm border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 min-w-0" />
              <Button size="sm" variant="secondary" onClick={addUser}><Plus size={14} /></Button>
            </div>
          </div>

          {/* ── ขวา: หน้าของคนที่เลือก จัดกลุ่ม ไม่มีเลื่อนแนวนอน ── */}
          {!cur ? (
            <p className="text-sm text-gray-400 py-10 text-center">{L('เลือกผู้ใช้ทางซ้าย', 'Select a user on the left')}</p>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-gray-800 dark:text-gray-100 truncate">{cur.name}</p>
                  <p className="text-xs text-gray-400 truncate">{cur.email}</p>
                </div>
                {!curIsAdmin && (
                  <div className="ml-auto flex flex-wrap items-center gap-1.5">
                    <button onClick={() => toggleGroup(MANAGED.map(p => p.key), true)} className={smallBtn}>{L('ดูได้ทั้งหมด', 'View all')}</button>
                    <button onClick={() => toggleGroupEdit(MANAGED.filter(p => p.edit).map(p => p.key), true)} className={smallBtn}
                      title={L(`ติ๊กแก้ไขให้ทุกหน้าที่มีช่องนี้ (${EDITABLE} หน้า)`, `Tick edit on every page that has it (${EDITABLE} pages)`)}>
                      <span className="inline-flex items-center gap-1"><Pencil size={10} /> {L('แก้ได้ทั้งหมด', 'Edit all')}</span>
                    </button>
                    <button onClick={() => setGrants(selected, emptyGrants())} className={smallBtn}>{L('ล้าง', 'Clear')}</button>
                    <select value={copyFrom} onChange={e => setCopyFrom(e.target.value)}
                      className="text-[11px] px-2 py-1 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 max-w-44">
                      <option value="">{L('คัดลอกสิทธิ์จาก…', 'Copy permissions from…')}</option>
                      {users.filter(u => u.email.toLowerCase() !== selected && u.role !== 'Admin').map(u => (
                        <option key={u.email} value={u.email.toLowerCase()}>{u.name}</option>
                      ))}
                    </select>
                    <button onClick={copyPerms} disabled={!copyFrom} title={L('คัดลอก', 'Copy')}
                      className="p-1.5 rounded-lg border border-gray-200 dark:border-gray-700 text-gray-500 hover:text-primary-600 disabled:opacity-40"><Copy size={13} /></button>
                    <Button size="sm" onClick={() => saveMany([selected])} disabled={saving || !dirty.includes(selected)}>
                      <Save size={14} /> {L('บันทึกคนนี้', 'Save this person')}
                    </Button>
                    {perms.has(selected) && (
                      <button onClick={() => reset(cur)} title={L('ล้างสิทธิ์ (กลับเป็นยังไม่กำหนด)', 'Clear permissions (revert to unassigned)')}
                        className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-400 hover:text-red-500"><RotateCcw size={14} /></button>
                    )}
                  </div>
                )}
              </div>

              {curIsAdmin ? (
                <p className="text-sm text-violet-700 dark:text-violet-300 bg-violet-50 dark:bg-violet-900/20 rounded-lg px-3 py-2">
                  {L('role Admin เข้าได้และแก้ได้ทุกหน้าเสมอ — ไม่ต้องกำหนด และกำหนดไม่ได้ (กันล็อกตัวเองออก)', 'role Admin can always view and edit every page — no need to (and cannot) assign (prevents self-lockout)')}
                </p>
              ) : (
                GROUPED.map(g => {
                  const keys = g.pages.map(p => p.key)
                  const editKeys = g.pages.filter(p => p.edit).map(p => p.key)
                  const on = keys.filter(k => curG.view.has(k)).length
                  const onEdit = editKeys.filter(k => curG.edit.has(k)).length
                  return (
                    <div key={g.group} className="border border-gray-200 dark:border-gray-800 rounded-xl p-3">
                      <div className="flex items-center gap-2 mb-2 flex-wrap">
                        <p className="text-xs font-semibold text-gray-700 dark:text-gray-200">{GROUP_LABEL[g.group]}</p>
                        <span className="text-[10px] text-gray-400">
                          {on}/{keys.length}
                          {editKeys.length > 0 && onEdit > 0 && <span className="text-amber-600 dark:text-amber-400"> · {L('แก้', 'edit')} {onEdit}</span>}
                        </span>
                        <div className="ml-auto flex items-center gap-2">
                          {editKeys.length > 0 && (
                            <button onClick={() => toggleGroupEdit(editKeys, onEdit < editKeys.length)}
                              className="text-[10px] text-amber-600 hover:underline inline-flex items-center gap-0.5">
                              <Pencil size={9} /> {onEdit < editKeys.length ? L('แก้ได้ทั้งกลุ่ม', 'Edit whole group') : L('เลิกแก้ทั้งกลุ่ม', 'Unedit whole group')}
                            </button>
                          )}
                          <button onClick={() => toggleGroup(keys, on < keys.length)}
                            className="text-[10px] text-primary-600 hover:underline">
                            {on < keys.length ? L('เลือกทั้งกลุ่ม', 'Select group') : L('ล้างกลุ่ม', 'Clear group')}
                          </button>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                        {g.pages.map(p => {
                          const view = curG.view.has(p.key)
                          const edit = curG.edit.has(p.key)
                          return (
                            <div key={p.key} className={`flex items-center gap-1.5 pl-2 pr-1.5 py-1.5 rounded-lg border text-xs select-none ${
                              view
                                ? edit
                                  ? 'border-amber-300 bg-amber-50 dark:bg-amber-900/15 dark:border-amber-800 text-gray-800 dark:text-gray-100'
                                  : 'border-primary-300 bg-primary-50 dark:bg-primary-900/20 dark:border-primary-800 text-gray-800 dark:text-gray-100'
                                : 'border-gray-200 dark:border-gray-800 text-gray-600 dark:text-gray-300 hover:border-gray-300'}`}>
                              <label className="flex items-center gap-2 flex-1 min-w-0 cursor-pointer">
                                <input type="checkbox" checked={view} onChange={() => toggleView(p.key)}
                                  className="w-3.5 h-3.5 accent-primary-600 flex-shrink-0" />
                                <span className="truncate">{tr(p.labelKey)}</span>
                              </label>
                              {/* ช่อง "แก้ไขได้" — เฉพาะหน้าที่มีอะไรให้ปลดล็อก · จางเมื่อยังไม่ให้ดู (ติ๊กแล้วจะติ๊กดูให้เอง) */}
                              {p.edit && (
                                <label title={L(`แก้ไขได้: ${p.edit}`, `Can edit: ${p.edit}`)}
                                  className={`flex items-center gap-1 px-1 py-0.5 rounded cursor-pointer flex-shrink-0 ${
                                    edit ? 'text-amber-700 dark:text-amber-300' : view ? 'text-gray-400 hover:text-amber-600' : 'text-gray-300 dark:text-gray-600 hover:text-amber-600'}`}>
                                  <input type="checkbox" checked={edit} onChange={() => toggleEdit(p.key)}
                                    className="w-3.5 h-3.5 accent-amber-600" />
                                  <Pencil size={11} />
                                </label>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )
                })
              )}
              {/* เครื่องมือในหน้า Admin — เข้าหน้า Admin ได้ ≠ ใช้ได้ทุกเครื่องมือ · ติ๊กให้เป็นรายเครื่องมือ */}
              {!curIsAdmin && curG.view.has('admin') && (
                <div className="rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/40 dark:bg-amber-900/10 p-3">
                  <p className="text-xs font-semibold text-gray-700 dark:text-gray-200 mb-0.5">{L('🛠️ เครื่องมือในหน้า Admin', '🛠️ Admin page tools')}</p>
                  <p className="text-[11px] text-gray-500 mb-2">{L('เข้าหน้า Admin ได้ ไม่ได้แปลว่าใช้ได้ทุกเครื่องมือ — ติ๊กเฉพาะที่ให้ใช้ (ดู + แก้ไขได้)', 'Access to the Admin page does not mean every tool — tick only the ones allowed (view + edit)')}</p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                    {ADMIN_TOOLS.map(t => {
                      const on = !!t.grant && curG.edit.has(t.grant)
                      return (
                        <label key={t.key} title={t.grant === null ? L('เฉพาะ role Admin — ใครแก้สิทธิ์ได้ ก็ให้สิทธิ์ตัวเองได้ทุกอย่าง', 'role Admin only — whoever can edit permissions can grant themselves anything') : t.linkedPage ? L(`ผูกกับ ✏️ แก้ไขได้ ของหน้า "${t.linkedPage}" (ติ๊กที่นี่ = ติ๊กที่นั่นด้วย)`, `Linked to ✏️ edit on the "${t.linkedPage}" page (ticking here ticks there too)`) : L(`ใช้เครื่องมือ "${t.label}" ได้`, `Can use the "${t.label}" tool`)}
                          className={`flex items-center gap-2 px-2 py-1.5 rounded-lg border text-xs ${t.grant === null ? 'opacity-50 cursor-not-allowed border-gray-200 dark:border-gray-800' : on ? 'cursor-pointer border-amber-300 bg-amber-50 dark:bg-amber-900/20 dark:border-amber-800' : 'cursor-pointer border-gray-200 dark:border-gray-800 hover:border-amber-300'}`}>
                          <input type="checkbox" disabled={t.grant === null} checked={on} onChange={() => t.grant && toggleEdit(t.grant)} className="w-3.5 h-3.5 accent-amber-600" />
                          <span className="truncate">{t.icon} {t.label}</span>
                          {t.linkedPage && <span className="ml-auto text-[10px] text-amber-700 dark:text-amber-300 whitespace-nowrap">↔ ✏️ {t.linkedPage}</span>}
                          {t.grant === null && <span className="ml-auto text-[10px] text-violet-600 whitespace-nowrap">{L('Admin เท่านั้น', 'Admin only')}</span>
}
                        </label>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </Card>
  )
}
