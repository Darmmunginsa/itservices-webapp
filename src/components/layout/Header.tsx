import { Menu, ArrowLeft } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useAppStore } from '../../store/useAppStore'
import { ProfileMenu } from './ProfileMenu'
import { Search } from 'lucide-react'
import { L } from '../../i18n/labels'
import { openSearch } from '../../utils/searchPalette'
import { NotificationBell } from './NotificationBell'
import { RulerButton } from '../common/ReadingRuler'
import { useT } from '../../i18n/useT'
import { useInFloat } from '../../utils/floatContext'
import type { ReactNode } from 'react'

interface HeaderProps {
  title: string
  backTo?: string      // route to go back to
  backLabel?: string   // breadcrumb parent label
  actions?: ReactNode  // ปุ่มเพิ่มเติมข้างกระดิ่ง เช่น เปิดเป็นหน้าต่างลอย
}

export function Header({ title, backTo, backLabel, actions }: HeaderProps) {
  const { setMobileNavOpen } = useAppStore()
  const tr = useT()
  // ในหน้าต่างลอย ชื่ออยู่บนแถบหน้าต่างแล้ว — ไม่ต้องมีแถบหัวซ้ำ
  if (useInFloat()) return null

  return (
    <header className="no-print sticky top-0 z-[29] bg-white/80 dark:bg-gray-900/80 backdrop-blur-sm border-b border-gray-200 dark:border-gray-800 px-4 md:px-6 py-3 flex items-center gap-3">
      <button
        onClick={() => setMobileNavOpen(true)}
        className="md:hidden p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800"
      >
        <Menu size={20} />
      </button>
      {backTo && (
        <Link to={backTo} title={tr('header.back')}
          className="flex-shrink-0 p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-500 hover:text-primary-600 transition-colors">
          <ArrowLeft size={18} />
        </Link>
      )}
      <div className="flex-1 min-w-0">
        {backTo && backLabel && (
          <Link to={backTo} className="text-xs text-gray-400 hover:text-primary-600 transition-colors">{backLabel}</Link>
        )}
        <h1 className="text-base font-semibold text-gray-900 dark:text-gray-100 truncate leading-tight">{title}</h1>
      </div>
      <div className="flex items-center gap-2">
        {actions}
        {/* ใน Project HUD กระดิ่งอยู่บนแถบหัวของ HUD แล้ว และไม่ต้องมีเมนูโปรไฟล์ซ้ำ */}
        {!document.body.classList.contains('hud-on') && <><button type="button" onClick={openSearch} title={L('ค้นหาทุกอย่าง (Ctrl+K)', 'Search everything (Ctrl+K)')} className="hidden sm:flex items-center gap-2 rounded-lg border border-gray-200 dark:border-gray-700 px-2.5 py-1.5 text-xs text-gray-400 hover:text-gray-600 hover:border-primary-300"><Search size={14} /><span>{L('ค้นหา', 'Search')}</span><kbd className="text-[10px] border border-gray-200 dark:border-gray-700 rounded px-1">Ctrl K</kbd></button><RulerButton className="text-gray-500 dark:text-gray-400" /><NotificationBell /><ProfileMenu /></>}
      </div>
    </header>
  )
}
