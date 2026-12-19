import { RotateCw, FlipHorizontal2, Trash2, Save, X, MoveRight, LogOut, RotateCcwSquare } from 'lucide-react'
import { CATALOG, DESK_STYLES, MAX_ITEMS, DESK_ITEM_SLOTS, PET_KINDS, petsOf, type MyDecor, type PetKind } from '../../utils/officeDecor'
import { PetSprite } from './PetSprite'
import { DecorSprite } from './DecorSprite'
import { DeskSprite } from './DeskSprite'
import { L } from '../../i18n/labels'

// ── แผงตกแต่งโต๊ะ (แทนช่องแชทระหว่างตกแต่ง): แคตตาล็อก + เครื่องมือของชิ้นที่เลือก + บันทึก ──

interface Props {
  draft: MyDecor
  kind: string | null
  pickKind: (k: string | null) => void
  selectedLabel: string
  hasSelection: boolean
  act: (what: 'rotate' | 'flip' | 'remove') => void
  movingDesk: boolean
  startMoveDesk: () => void
  releaseDesk: () => void
  dirty: boolean
  saving: boolean
  save: () => void
  cancel: () => void
  deskStyle: string
  pickDeskStyle: (style: string) => void
  turnDesk: () => void
  togglePet: (k: PetKind) => void
  togglePetFollow: (k: PetKind) => void
}

const GROUPS = [...new Set(CATALOG.map(c => c.group))]

export function DecorPanel(p: Props) {
  const btn = 'inline-flex items-center gap-1 text-[11px] px-2 py-1 rounded-lg border border-gray-200 dark:border-gray-700 hover:border-primary-400 hover:text-primary-600 disabled:opacity-40'
  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div className="px-3 py-2 border-b border-gray-200 dark:border-gray-800 bg-primary-50/60 dark:bg-primary-900/10">
        <p className="text-xs font-semibold">{L('🎨 ตกแต่งโต๊ะของฉัน', '🎨 Decorate my desk')}</p>
        <p className="text-[10px] text-gray-500 mt-0.5">
          {!p.draft.desk
            ? L('เลือกแบบโต๊ะ แล้วคลิกช่องเขียว = ตำแหน่งกลางโต๊ะ (โต๊ะกิน 3×3 ช่อง แถวล่างเป็นที่นั่ง)', 'Pick a desk style, then click a green tile = desk center (desk takes 3×3 tiles, bottom row is the seat)')
            : p.movingDesk ? L('คลิกช่องเขียว (กลางโต๊ะ) เพื่อย้ายโต๊ะไปที่นั่น — ของแต่งย้ายตาม', 'Click a green tile (desk center) to move the desk there — decorations move with it')
            : L(`เลือกของแล้วคลิกช่องสีเขียว · ของบนโต๊ะวางที่มุมโต๊ะ ${DESK_ITEM_SLOTS} จุด · ของวางพื้นรอบโต๊ะ 2 ช่อง · ${p.draft.items.length}/${MAX_ITEMS} ชิ้น`, `Pick an item, then click a green tile · desk items go in ${DESK_ITEM_SLOTS} desk-corner spots · floor items within 2 tiles of the desk · ${p.draft.items.length}/${MAX_ITEMS} items`)}
        </p>
      </div>

      {/* ชิ้นที่เลือกอยู่ */}
      {p.hasSelection && (
        <div className="px-3 py-2 border-b border-gray-200 dark:border-gray-800 flex items-center gap-1.5 flex-wrap">
          <span className="text-[11px] font-medium flex-1 min-w-0 truncate">✋ {p.selectedLabel}</span>
          <button onClick={() => p.act('rotate')} className={btn} title={L('หมุน 90° (R)', 'Rotate 90° (R)')}><RotateCw size={11} /> {L('หมุน', 'Rotate')}</button>
          <button onClick={() => p.act('flip')} className={btn} title={L('กลับซ้าย-ขวา (F)', 'Flip horizontally (F)')}><FlipHorizontal2 size={11} /> {L('กลับ', 'Flip')}</button>
          <button onClick={() => p.act('remove')} className={`${btn} hover:!border-red-400 hover:!text-red-600`} title={L('เอาออก (Delete)', 'Remove (Delete)')}><Trash2 size={11} /></button>
          <p className="w-full text-[10px] text-gray-400">{L('คลิกช่องว่างเพื่อย้ายชิ้นนี้ · R หมุน · F กลับ · Delete ลบ · Esc เลิกเลือก', 'Click an empty tile to move this item · R rotate · F flip · Delete remove · Esc deselect')}</p>
        </div>
      )}

      {/* แคตตาล็อก */}
      <div className="flex-1 overflow-y-auto p-2 space-y-3 bg-gray-50/60 dark:bg-gray-900/40">
        {/* แบบโต๊ะ — เปลี่ยนได้ตลอด ของบนโต๊ะไม่หาย */}
        <div>
          <div className="flex items-center gap-1 mb-1 px-1">
            <p className="text-[10px] font-semibold text-gray-500 flex-1">{L('แบบโต๊ะ', 'Desk style')}</p>
            {p.draft.desk && <button onClick={p.turnDesk} className="inline-flex items-center gap-1 text-[10px] text-primary-600 hover:underline" title={L('หมุนโต๊ะ 90° (หันเก้าอี้ไปทิศอื่น)', 'Rotate desk 90° (turn the chair another way)')}><RotateCcwSquare size={11} /> {L('หมุนโต๊ะ', 'Rotate desk')}</button>}
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {DESK_STYLES.map(d => {
              const on = p.deskStyle === d.style
              return (
                <button key={d.style} onClick={() => p.pickDeskStyle(d.style)} title={d.hint}
                  className={`flex flex-col items-center gap-0.5 pt-1.5 pb-1 rounded-lg border bg-amber-50/60 dark:bg-gray-900 ${on ? 'border-primary-500 ring-2 ring-primary-200 dark:ring-primary-900' : 'border-gray-200 dark:border-gray-700 hover:border-primary-300'}`}>
                  <DeskSprite style={d.style} size={44} />
                  <span className="text-[9px] leading-tight mt-1.5 text-gray-600 dark:text-gray-300">{d.label}</span>
                </button>
              )
            })}
          </div>
        </div>
        {/* สัตว์เลี้ยง — อย่างละตัว · วิ่งตาม หรือ นอนที่โต๊ะ */}
        <div>
          <p className="text-[10px] font-semibold text-gray-500 mb-1 px-1">{L('สัตว์เลี้ยง', 'Pets')}</p>
          <div className="grid grid-cols-3 gap-1.5">
            {PET_KINDS.map(k => {
              const pet = petsOf(p.draft).find(x => x.kind === k.kind)
              return (
                <div key={k.kind} className={`flex flex-col items-center gap-1 p-1.5 rounded-lg border bg-white dark:bg-gray-900 ${pet ? 'border-primary-500 ring-2 ring-primary-200 dark:ring-primary-900' : 'border-gray-200 dark:border-gray-700'}`}>
                  <button onClick={() => p.togglePet(k.kind)} className="flex flex-col items-center" title={pet ? L(`เอา${k.label}ออก`, `Remove ${k.label}`) : L(`รับ${k.label}มาเลี้ยง`, `Adopt ${k.label}`)}>
                    <PetSprite kind={k.kind} mode={pet ? (pet.follow ? 'idle' : 'sleep') : 'idle'} left={false} size={36} />
                    <span className="text-[9px] text-gray-600 dark:text-gray-300 mt-0.5">{pet ? `✓ ${k.label}` : `+ ${k.label}`}</span>
                  </button>
                  {pet && (
                    <button onClick={() => p.togglePetFollow(k.kind)}
                      className={`w-full text-[9px] px-1 py-0.5 rounded ${pet.follow ? 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300' : 'bg-indigo-50 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300'}`}
                      title={L('สลับ: วิ่งตามฉัน / นอนที่โต๊ะ', 'Toggle: follow me / sleep at desk')}>
                      {pet.follow ? L('🐾 วิ่งตาม', '🐾 Following') : L('💤 นอนที่โต๊ะ', '💤 Sleeping at desk')}
                    </button>
                  )}
                </div>
              )
            })}
          </div>
          <p className="text-[9px] text-gray-400 mt-1 px-1">{L('ไม่ได้ออนไลน์ สัตว์จะกลับไปนอนที่โต๊ะ (ต้องมีโต๊ะ) · กดบันทึกถึงจะมีผล', 'When you\'re offline, pets go back to sleep at your desk (desk required) · takes effect after saving')}</p>
        </div>
        {GROUPS.map(g => (
          <div key={g}>
            <p className="text-[10px] font-semibold text-gray-500 mb-1 px-1">{g}</p>
            <div className="grid grid-cols-4 gap-1.5">
              {CATALOG.filter(c => c.group === g).map(c => {
                const on = p.kind === c.kind
                return (
                  <button key={c.kind} onClick={() => p.pickKind(on ? null : c.kind)} disabled={!p.draft.desk || p.movingDesk}
                    title={`${c.label} — ${c.surface === 'desk' ? L('วางบนโต๊ะ', 'goes on the desk') : L('วางบนพื้นรอบโต๊ะ', 'goes on the floor around the desk')}`}
                    className={`flex flex-col items-center gap-0.5 p-1 rounded-lg border bg-white dark:bg-gray-900 disabled:opacity-40 ${on ? 'border-primary-500 ring-2 ring-primary-200 dark:ring-primary-900' : 'border-gray-200 dark:border-gray-700 hover:border-primary-300'}`}>
                    <DecorSprite kind={c.kind} size={34} />
                    <span className="text-[9px] leading-tight text-center text-gray-600 dark:text-gray-300 line-clamp-1">{c.label}</span>
                  </button>
                )
              })}
            </div>
          </div>
        ))}
      </div>

      <div className="p-2 border-t border-gray-200 dark:border-gray-800 space-y-1.5">
        {p.draft.desk && !p.movingDesk && (
          <div className="flex gap-1.5">
            <button onClick={p.startMoveDesk} className={btn}><MoveRight size={11} /> {L('ย้ายโต๊ะ', 'Move desk')}</button>
            <button onClick={p.releaseDesk} className={`${btn} hover:!border-red-400 hover:!text-red-600`}><LogOut size={11} /> {L('คืนโต๊ะ', 'Release desk')}</button>
          </div>
        )}
        <div className="flex gap-1.5">
          <button onClick={p.save} disabled={p.saving || !p.dirty}
            className="flex-1 inline-flex items-center justify-center gap-1 text-xs py-1.5 rounded-lg bg-primary-600 text-white hover:bg-primary-700 disabled:opacity-50">
            <Save size={12} /> {p.saving ? L('กำลังบันทึก…', 'Saving…') : p.dirty ? L('บันทึก', 'Save') : L('ยังไม่มีอะไรเปลี่ยน', 'No changes yet')}
          </button>
          <button onClick={p.cancel} className="inline-flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700"><X size={12} /> {p.dirty ? L('ยกเลิก', 'Cancel') : L('ปิด', 'Close')}</button>
        </div>
      </div>
    </div>
  )
}
