import { Link } from 'react-router-dom'

// รายการที่ปิดแล้ว — แยกไว้คอลัมน์ขวา ย่อเหลือบรรทัดเดียว ไม่ปนกับงานที่ยังต้องทำ แต่ยังกดเปิดดูได้
export function DoneRail({ items }: { items: { key: number; to?: string; onOpen?: () => void; state?: unknown; code?: string; title: string; status?: string; date?: string }[] }) {
  return (
    <aside className="min-w-0 lg:border-l lg:pl-3 border-gray-200 dark:border-gray-800">
      <p className="text-[11px] font-semibold text-gray-400 mb-1.5">✓ เสร็จแล้ว ({items.length})</p>
      {items.length === 0
        ? <p className="text-[11px] text-gray-400">—</p>
        : <ul className="space-y-1 lg:max-h-[65vh] lg:overflow-y-auto pr-0.5">
            {items.map(i => (
              <li key={i.key}>
                {(() => {
                  const cls = 'w-full text-left flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] text-gray-500 opacity-70 hover:opacity-100 hover:bg-gray-100 dark:hover:bg-gray-800'
                  const body = <>
                    <span className="text-green-500">✓</span>
                    {i.code && <span className="shrink-0 text-gray-400">{i.code}</span>}
                    <span className="truncate flex-1">{i.title}</span>
                    {i.date && <span className="shrink-0 text-gray-400">{i.date}</span>}
                  </>
                  return i.to
                    ? <Link to={i.to} state={i.state} title={i.title} className={cls}>{body}</Link>
                    : <button type="button" onClick={i.onOpen} title={i.title} className={cls}>{body}</button>
                })()}
              </li>
            ))}
          </ul>}
    </aside>
  )
}
