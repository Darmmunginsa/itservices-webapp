import { useState } from 'react'
import { createPortal } from 'react-dom'
import { L } from '../../i18n/labels'
import { Link } from 'react-router-dom'

// รายการที่ปิดแล้ว — แยกไว้คอลัมน์ขวา ย่อเหลือบรรทัดเดียว ไม่ปนกับงานที่ยังต้องทำ แต่ยังกดเปิดดูได้
export function DoneRail({ items }: { items: { key: number; to?: string; onOpen?: () => void; state?: unknown; code?: string; title: string; status?: string; date?: string }[] }) {
  // ชี้แล้วเลื่อนชื่อเต็มออกมาทางซ้าย — วาดเป็น fixed เพราะ ul มี overflow ตัดขอบ
  const [peek, setPeek] = useState<{ k: number; top: number; right: number; h: number } | null>(null)
  const shown = peek ? items.find(i => i.key === peek.k) : undefined
  return (
    <aside onMouseLeave={() => setPeek(null)} className="min-w-0 lg:border-l lg:pl-3 border-gray-200 dark:border-gray-800">
      <p className="text-[11px] font-semibold text-gray-400 mb-1.5">✓ {L('เสร็จแล้ว', 'Done')} ({items.length})</p>
      {items.length === 0
        ? <p className="text-[11px] text-gray-400">—</p>
        : <ul onScroll={() => setPeek(null)} className="space-y-1 lg:max-h-[65vh] lg:overflow-y-auto pr-0.5">
            {items.map(i => (
              <li key={i.key}
                onMouseEnter={e => { const r = e.currentTarget.getBoundingClientRect(); setPeek({ k: i.key, top: r.top, right: window.innerWidth - r.right, h: r.height }) }}
                onMouseLeave={() => setPeek(p => (p?.k === i.key ? null : p))}>
                {(() => {
                  const cls = 'w-full text-left flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] text-gray-500 opacity-70 hover:opacity-100 hover:bg-gray-100 dark:hover:bg-gray-800'
                  const body = <>
                    <span className="text-green-500">✓</span>
                    {i.code && <span className="shrink-0 text-gray-400">{i.code}</span>}
                    <span className="truncate flex-1">{i.title}</span>
                    {i.date && <span className="shrink-0 text-gray-400">{i.date}</span>}
                  </>
                  return i.to
                    ? <Link to={i.to} state={i.state} className={cls}>{body}</Link>
                    : <button type="button" onClick={i.onOpen} className={cls}>{body}</button>
                })()}
              </li>
            ))}
          </ul>}
      {peek && shown && createPortal(
        <div key={peek.k} className="hd-done-peek fixed z-[10000] pointer-events-none flex items-center gap-1.5 rounded-md px-2 text-[11px] whitespace-nowrap bg-white text-gray-700 shadow-lg ring-1 ring-gray-200 dark:bg-gray-900 dark:text-gray-200 dark:ring-gray-700"
          style={{ top: peek.top, right: peek.right, height: peek.h, maxWidth: 'min(42rem, 90vw)' }}>
          <span className="text-green-500">✓</span>
          {shown.code && <span className="shrink-0 text-gray-400">{shown.code}</span>}
          <span className="truncate">{shown.title}</span>
          {shown.date && <span className="shrink-0 text-gray-400 ml-2">{shown.date}</span>}
        </div>,
        document.body,
      )}
    </aside>
  )
}
