import { useEffect, useRef, useState } from 'react'
import { Moon, Sun, LogOut, Languages, ChevronDown } from 'lucide-react'
import { useAppStore } from '../../store/useAppStore'
import type { AccentColor } from '../../store/useAppStore'
import { useAuth } from '../../hooks/useAuth'
import { useT } from '../../i18n/useT'
import { L } from '../../i18n/labels'

const ACCENT_OPTIONS: { value: AccentColor; bg: string; label: string; th: string }[] = [
  { value: 'blue',   bg: '#0F4C81', label: 'Blue', th: 'น้ำเงิน' },
  { value: 'teal',   bg: '#0d9488', label: 'Teal', th: 'เขียวหัวเป็ด' },
  { value: 'violet', bg: '#7c3aed', label: 'Violet', th: 'ม่วง' },
  { value: 'rose',   bg: '#e11d48', label: 'Rose', th: 'ชมพูกุหลาบ' },
  { value: 'amber',  bg: '#d97706', label: 'Amber', th: 'อำพัน' },
]

// ธีมสำเร็จรูป — ชุดสีที่เข้ากันแล้ว กดทีเดียวจบ (ไม่ต้องจับคู่สีพื้น/การ์ดเอง)
const PRESETS: { name: string; en: string; dark: boolean; accent: AccentColor; bg: string | null; card: string | null; preview: { bg: string; card: string } }[] = [
  { name: 'คลาสสิก', en: 'Classic',   dark: false, accent: 'blue',   bg: null,      card: null,      preview: { bg: '#f8fafc', card: '#ffffff' } },
  { name: 'มินต์', en: 'Mint',      dark: false, accent: 'teal',   bg: '#eef8f6', card: null,      preview: { bg: '#eef8f6', card: '#ffffff' } },
  { name: 'ลาเวนเดอร์', en: 'Lavender', dark: false, accent: 'violet', bg: '#f4f2fb', card: null,      preview: { bg: '#f4f2fb', card: '#ffffff' } },
  { name: 'มิดไนต์', en: 'Midnight',    dark: true,  accent: 'teal',   bg: null,      card: null,      preview: { bg: '#030712', card: '#111827' } },
  { name: 'โอเชียน', en: 'Ocean',    dark: true,  accent: 'blue',   bg: '#0a1628', card: '#10223a', preview: { bg: '#0a1628', card: '#10223a' } },
  { name: 'กราไฟต์', en: 'Graphite',    dark: true,  accent: 'amber',  bg: '#0f0f10', card: '#1b1b1d', preview: { bg: '#0f0f10', card: '#1b1b1d' } },
]

export function ProfileMenu() {
  const { user, isDarkMode, toggleDarkMode, accentColor, setAccentColor, customAccent, customBg, setCustomAccent, setCustomBg, cardBg, cardOpacity, setCardStyle, lang, setLang, celebrationFx, setCelebrationFx, celebrate } = useAppStore()
  const { logout } = useAuth()
  const t = useT()
  const [open, setOpen] = useState(false)
  const [adv, setAdv] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    function onClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onClick)
    return () => document.removeEventListener('mousedown', onClick)
  }, [open])

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen(o => !o)}
        className="w-8 h-8 rounded-full bg-primary-600 text-white flex items-center justify-center text-xs font-bold hover:ring-2 hover:ring-primary-300 transition-all"
        title={t('pm.profileSettings')}
      >
        {user?.displayName?.charAt(0).toUpperCase() ?? '?'}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-72 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl shadow-xl z-50 overflow-hidden">
          {/* Profile header */}
          <div className="px-4 py-3 border-b border-gray-100 dark:border-gray-800 flex items-center gap-3">
            <div className="w-9 h-9 rounded-full bg-primary-600 text-white flex items-center justify-center text-sm font-bold flex-shrink-0">
              {user?.displayName?.charAt(0).toUpperCase() ?? '?'}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-medium text-gray-900 dark:text-gray-100 truncate">{user?.displayName}</p>
              <p className="text-xs text-gray-400 truncate">{user?.role}</p>
            </div>
          </div>

          {/* Theme controls — โหมด · ธีมสำเร็จรูป · สีหลัก · (ปรับแต่งเองซ่อนไว้) */}
          <div className="px-4 py-3 space-y-3">
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-gray-100 dark:bg-gray-800 p-0.5 text-xs">
              {([[false, 'สว่าง', 'Light', Sun], [true, 'มืด', 'Dark', Moon]] as const).map(([d, label, en, Icon]) => (
                <button key={label} type="button" onClick={() => { if (isDarkMode !== d) toggleDarkMode() }}
                  className={`flex items-center justify-center gap-1.5 py-1.5 rounded-md font-medium transition ${isDarkMode === d ? 'bg-white dark:bg-gray-900 shadow text-gray-900 dark:text-gray-100' : 'text-gray-500'}`}>
                  <Icon size={13} /> {L(label, en)}
                </button>
              ))}
            </div>

            <div>
              <p className="text-[11px] text-gray-400 mb-1.5">{L('ธีมสำเร็จรูป', 'Theme presets')}</p>
              <div className="grid grid-cols-3 gap-1.5">
                {PRESETS.map(pr => {
                  const on = isDarkMode === pr.dark && !customAccent && accentColor === pr.accent && (customBg ?? null) === pr.bg && (cardBg ?? null) === pr.card
                  const acc = ACCENT_OPTIONS.find(o => o.value === pr.accent)!.bg
                  return (
                    <button key={pr.name} type="button" title={L(pr.name, pr.en)}
                      onClick={() => {
                        if (isDarkMode !== pr.dark) toggleDarkMode()
                        setCustomAccent(null); setAccentColor(pr.accent); setCustomBg(pr.bg); setCardStyle(pr.card, pr.card ? 92 : 100)
                      }}
                      className={`rounded-lg p-1 border transition ${on ? 'border-primary-500 ring-2 ring-primary-500/30' : 'border-gray-200 dark:border-gray-700 hover:border-gray-400'}`}>
                      <div className="h-9 rounded-md p-1 flex gap-1" style={{ background: pr.preview.bg }}>
                        <div className="w-2 rounded-sm" style={{ background: acc }} />
                        <div className="flex-1 rounded-sm p-0.5 space-y-0.5" style={{ background: pr.preview.card }}>
                          <div className="h-1 w-3/4 rounded-full" style={{ background: acc }} />
                          <div className="h-1 w-1/2 rounded-full opacity-40" style={{ background: pr.dark ? '#fff' : '#000' }} />
                        </div>
                      </div>
                      <p className="mt-1 text-[10px] text-gray-600 dark:text-gray-300 truncate">{L(pr.name, pr.en)}</p>
                    </button>
                  )
                })}
              </div>
            </div>

            <div>
              <p className="text-[11px] text-gray-400 mb-1.5">{t('profile.accent')}</p>
              <div className="flex items-center gap-2">
                {ACCENT_OPTIONS.map(opt => (
                  <button key={opt.value} title={L(opt.th, opt.label)}
                    onClick={() => { setCustomAccent(null); setAccentColor(opt.value) }}
                    className="w-6 h-6 rounded-full transition-transform hover:scale-110 focus:outline-none"
                    style={{ backgroundColor: opt.bg, boxShadow: (!customAccent && accentColor === opt.value) ? `0 0 0 2px ${isDarkMode ? '#111827' : '#fff'}, 0 0 0 4px ${opt.bg}` : undefined }} />
                ))}
                <label title={t('pm.pickColor')} className="relative w-6 h-6 rounded-full cursor-pointer overflow-hidden"
                  style={{ background: customAccent ?? 'conic-gradient(red,orange,yellow,lime,cyan,blue,magenta,red)', boxShadow: customAccent ? `0 0 0 2px ${isDarkMode ? '#111827' : '#fff'}, 0 0 0 4px ${customAccent}` : undefined }}>
                  <input type="color" value={customAccent ?? '#0F4C81'} onChange={e => setCustomAccent(e.target.value)}
                    className="absolute inset-0 opacity-0 cursor-pointer" />
                </label>
              </div>
            </div>

            <div>
              <button type="button" onClick={() => setAdv(v => !v)} className="w-full flex items-center justify-between text-[11px] text-gray-400 hover:text-gray-600 dark:hover:text-gray-200">
                <span>{L('ปรับแต่งเอง (พื้นหลัง / การ์ด)', 'Customize (background / card)')}</span><ChevronDown size={13} className={`transition-transform ${adv ? 'rotate-180' : ''}`} />
              </button>
              {adv && (
                <div className="mt-2 space-y-2 rounded-lg bg-gray-50 dark:bg-gray-800/60 p-2.5">
                  <div className="flex items-center gap-2 text-[11px] text-gray-500">
                    <span className="w-14">{t('profile.background')}</span>
                    <label title={t('pm.pickBg')} className="relative w-6 h-6 rounded-md cursor-pointer overflow-hidden border border-gray-300 dark:border-gray-600" style={{ background: customBg ?? (isDarkMode ? '#030712' : '#f8fafc') }}>
                      <input type="color" value={customBg ?? (isDarkMode ? '#030712' : '#f8fafc')} onChange={e => setCustomBg(e.target.value)} className="absolute inset-0 opacity-0 cursor-pointer" />
                    </label>
                    <span className="w-10 ml-2">{t('profile.card')}</span>
                    <label title={t('pm.cardBg')} className="relative w-6 h-6 rounded-md cursor-pointer overflow-hidden border border-gray-300 dark:border-gray-600" style={{ background: cardBg ?? (isDarkMode ? '#111827' : '#ffffff') }}>
                      <input type="color" value={cardBg ?? (isDarkMode ? '#111827' : '#ffffff')} onChange={e => setCardStyle(e.target.value, cardOpacity)} className="absolute inset-0 opacity-0 cursor-pointer" />
                    </label>
                  </div>
                  {cardBg && (
                    <div className="flex items-center gap-2 text-[11px] text-gray-500">
                      <span className="w-14">{t('pm.opaque')}</span>
                      <input type="range" min={20} max={100} value={cardOpacity} onChange={e => setCardStyle(cardBg, Number(e.target.value))} className="flex-1 accent-primary-600 h-1" />
                      <span className="w-8 text-right">{cardOpacity}%</span>
                    </div>
                  )}
                  {(customAccent || customBg || cardBg) && (
                    <button type="button" onClick={() => { setCustomAccent(null); setCustomBg(null); setCardStyle(null, 100) }}
                      className="w-full rounded-md border border-gray-200 dark:border-gray-700 py-1 text-[11px] text-gray-500 hover:text-red-500 hover:border-red-300">{t('pm.reset')} {L('สีทั้งหมด', 'all colors')}</button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Language */}
          <div className="border-t border-gray-100 dark:border-gray-800 px-4 py-2.5 flex items-center gap-2">
            <Languages size={15} className="text-gray-400" />
            <span className="text-xs text-gray-500 flex-1">{t('profile.language')}</span>
            <div className="flex rounded-lg border border-gray-200 dark:border-gray-700 overflow-hidden text-xs">
              {(['th', 'en'] as const).map(l => (
                <button key={l} onClick={() => setLang(l)}
                  className={`px-2.5 py-1 font-medium transition-colors ${lang === l ? 'bg-primary-600 text-white' : 'text-gray-500 hover:bg-gray-50 dark:hover:bg-gray-800'}`}>
                  {l.toUpperCase()}
                </button>
              ))}
            </div>
          </div>

          {/* พลุตอนปิดงาน — ตั้งต้นเปิดไว้ ใครไม่ไหวปิดได้ตรงนี้ ไม่ต้องไปแก้ค่าเครื่อง */}
          <div className="border-t border-gray-100 dark:border-gray-800 px-3 py-2.5">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <span className="text-xs font-medium text-gray-600 dark:text-gray-400">🎆 {L('พลุตอนปิดงาน', 'Fireworks on completion')}</span>
              <button type="button" onClick={celebrate}
                className="text-[11px] text-primary-600 hover:underline">{L('ลองดู', 'Try it')}</button>
            </div>
            <div className="flex gap-1">
              {([
                { v: 'always', label: L('เปิด', 'On') },
                { v: 'auto', label: L('ตามเครื่อง', 'System') },
                { v: 'off', label: L('ปิด', 'Off') },
              ] as const).map(o => (
                <button key={o.v} type="button" onClick={() => setCelebrationFx(o.v)}
                  className={`flex-1 px-2 py-1 rounded-lg text-[11px] transition-colors ${celebrationFx === o.v ? 'bg-primary-600 text-white' : 'bg-gray-100 dark:bg-gray-800 text-gray-500 hover:bg-gray-200 dark:hover:bg-gray-700'}`}>
                  {o.label}
                </button>
              ))}
            </div>
          </div>

          {/* Actions */}
          <div className="border-t border-gray-100 dark:border-gray-800 p-1.5">
            <button onClick={logout}
              className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm text-red-600 hover:bg-red-50 dark:hover:bg-red-900/10">
              <LogOut size={16} />
              {t('profile.logout')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
