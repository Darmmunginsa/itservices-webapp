import { useState } from 'react'
import { uiLocale } from '../../utils/dateUtils'
import { Sparkles } from 'lucide-react'
import { Modal } from '../common/Modal'
import { L } from '../../i18n/labels'
import { CHANGELOG, type Channel } from '../../data/changelog'

export function ChannelBadge({ channel, className = '' }: { channel: Channel; className?: string }) {
  return channel === 'beta'
    ? <span className={`inline-flex items-center rounded px-1.5 py-px text-[9px] font-bold tracking-wider bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300 ${className}`}>BETA</span>
    : <span className={`inline-flex items-center rounded px-1.5 py-px text-[9px] font-bold tracking-wider bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300 ${className}`}>RELEASE</span>
}

const SEEN = 'seenVersion'
let autoShown = false   // แถบเมนูมีทั้งแบบมือถือและเดสก์ท็อป — เด้งเองแค่ตัวเดียว

/** ปุ่ม "มีอะไรใหม่" + หน้าต่างบันทึกการปรับปรุง — เปิดเองครั้งแรกหลังอัปเดตเวอร์ชัน */
export function WhatsNew() {
  const [open, setOpen] = useState(() => {
    const seen = localStorage.getItem(SEEN)
    if (!seen) { localStorage.setItem(SEEN, __APP_VERSION__); return false }   // เครื่องใหม่ ไม่ต้องเด้ง
    if (seen === __APP_VERSION__ || autoShown) return false
    autoShown = true
    return true
  })
  const close = () => { localStorage.setItem(SEEN, __APP_VERSION__); setOpen(false) }
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} title={L('มีอะไรใหม่', "What's new")}
        className="p-1.5 rounded-md text-gray-400 hover:text-primary-600 hover:bg-gray-100 dark:hover:bg-gray-800">
        <Sparkles size={14} />
      </button>
      <Modal open={open} onClose={close} title={L('มีอะไรใหม่', "What's new")} size="md">
        <div className="space-y-5">
          {CHANGELOG.map((e, i) => (
            <section key={e.version}>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm font-bold text-gray-900 dark:text-gray-100">v{e.version}</h3>
                <ChannelBadge channel={e.channel} />
                {i === 0 && e.version === __APP_VERSION__ && <span className="text-[10px] text-primary-600">● {L('ใช้อยู่', 'Current')}</span>}
                {e.date && <span className="ml-auto text-[11px] text-gray-400">{new Date(e.date).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'short', year: 'numeric' })}</span>}
              </div>
              {e.title && <p className="text-xs text-gray-500 mt-0.5">{e.title}</p>}
              <ul className="mt-2 space-y-1 text-xs text-gray-700 dark:text-gray-300 list-disc pl-5">
                {e.items.map((it, j) => <li key={j}>{it}</li>)}
              </ul>
            </section>
          ))}
        </div>
      </Modal>
    </>
  )
}
