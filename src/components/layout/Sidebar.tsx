import { useState } from 'react'
import { WhatsNew, ChannelBadge } from './WhatsNew'
import { CURRENT } from '../../data/changelog'
import { NavLink, Link } from 'react-router-dom'
import { ChevronRight, ChevronDown, X, PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { useAppStore } from '../../store/useAppStore'
import { useT } from '../../i18n/useT'
import { PAGES, GROUP_TITLE } from '../../config/pages'
import { L } from '../../i18n/labels'
import { cn } from '../../utils/colorUtils'

function SidebarContent({ onNavigate, mini = false }: { onNavigate?: () => void; mini?: boolean }) {
  const { user, allowedPages, toggleNavMini } = useAppStore()  // โครงการที่ปักหมุด ย้ายไปเป็นลิ้นชักขวาจอ (PinnedProjectsDrawer)
  const t = useT()

  // เมนูสร้างจาก PAGES registry + กรองด้วยสิทธิ์รายคน (Admin กำหนดใน HD_PagePermissions)
  const navGroups = (['main', 'work', 'resources', 'system'] as const).map(g => ({
    titleKey: GROUP_TITLE[g],
    items: PAGES.filter(p => p.group === g && !p.feature && (allowedPages?.has(p.key) ?? false)),
  })).filter(g => g.items.length > 0)

  // กลุ่มที่ย่อ (เก็บใน localStorage)
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(() => {
    try { return JSON.parse(localStorage.getItem('navCollapsed') || '{}') } catch { return {} }
  })
  function toggleGroup(t: string) {
    setCollapsed(prev => { const next = { ...prev, [t]: !prev[t] }; localStorage.setItem('navCollapsed', JSON.stringify(next)); return next })
  }

  const linkCls = ({ isActive }: { isActive: boolean }) => cn(
    'flex items-center gap-3 px-4 py-2 mx-2 rounded-lg text-sm transition-colors group',
    isActive
      ? 'bg-primary-50 dark:bg-primary-900/20 text-primary-600 dark:text-primary-400 font-medium'
      : 'text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-800 hover:text-gray-900 dark:hover:text-gray-100'
  )

  return (
    <div className="flex flex-col h-full">
      <div className={`border-b border-gray-200 dark:border-gray-800 flex items-center ${mini ? 'justify-center py-4' : 'px-5 py-4'}`}>
        {!mini && <div className="flex-1 min-w-0">
          <span className="text-primary-600 font-bold text-lg leading-tight">iT Services</span>
          <p className="text-xs text-gray-400 mt-0.5">Helpdesk & PM</p>
        </div>}
        {!onNavigate && (
          <button type="button" onClick={toggleNavMini} title={mini ? L('ขยายเมนู', 'Expand menu') : L('หดเมนู', 'Collapse menu')}
            className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800 dark:hover:text-gray-200">
            {mini ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
          </button>
        )}
      </div>

      <nav className="flex-1 py-2 overflow-y-auto">
        {navGroups.map(group => {
          const items = group.items
          const isCol = collapsed[group.titleKey]
          return (
            <div key={group.titleKey} className="mb-1">
              {mini ? <div className="mx-3 my-1.5 border-t border-gray-100 dark:border-gray-800" /> : <button onClick={() => toggleGroup(group.titleKey)}
                className="w-full flex items-center justify-between px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-gray-400 hover:text-gray-600 dark:hover:text-gray-300">
                <span>{t(group.titleKey)}</span>
                <ChevronDown size={12} className={`transition-transform ${isCol ? '-rotate-90' : ''}`} />
              </button>}
              {mini ? items.map(item => (
                <NavLink key={item.path} to={item.path} end={item.path === '/'} title={t(item.labelKey)}
                  className={({ isActive }) => cn('flex items-center justify-center mx-2 my-0.5 py-2 rounded-lg transition-colors',
                    isActive ? 'bg-primary-50 dark:bg-primary-900/20 text-primary-600 dark:text-primary-400' : 'text-gray-500 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-800 hover:text-gray-900 dark:hover:text-gray-100')}>
                  <item.icon size={18} />
                </NavLink>
              )) : !isCol && items.map(item => (
                <NavLink key={item.path} to={item.path} end={item.path === '/'} onClick={onNavigate} className={linkCls}>
                  <item.icon size={16} />
                  <span className="flex-1">{t(item.labelKey)}</span>
                  <ChevronRight size={12} className="opacity-0 group-hover:opacity-50 transition-opacity" />
                </NavLink>
              ))}
            </div>
          )
        })}

      </nav>

      {/* เวอร์ชันแทนชื่อคน — ชื่อ/ตำแหน่งดูได้ที่เมนูโปรไฟล์มุมบนอยู่แล้ว
          ส่วน "ใช้ตัวไหนอยู่" คือสิ่งที่ต้องบอกได้ตอนแจ้งปัญหา · กดแล้วไปหน้า Diagnostic */}
      {mini ? (
        <div className="p-2 border-t border-gray-200 dark:border-gray-800 flex flex-col items-center gap-1">
          <Link to="/debug" title={`Helpdesk v${__APP_VERSION__}`} className="text-[9px] font-mono text-gray-400 hover:text-gray-600 text-center leading-tight break-all">v{__APP_VERSION__.replace('-beta.', 'β')}</Link>
          <WhatsNew />
        </div>
      ) : <div className="p-3 border-t border-gray-200 dark:border-gray-800 flex items-center gap-1">
        <Link to="/debug" className="flex-1 min-w-0 block px-3 py-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
          title={`${user?.displayName ?? ''}${user?.role ? ` · ${user.role}` : ''} — ${L('กดเพื่อเปิดหน้า Diagnostic', 'Click to open Diagnostic')}`}>
          <p className="text-xs font-medium text-gray-700 dark:text-gray-200 flex items-center gap-1.5">Helpdesk v{__APP_VERSION__} <ChannelBadge channel={CURRENT.channel} /></p>
          <p className="text-[10px] text-gray-400 truncate">
            build {__BUILD_DATE__}{__GIT_SHA__ ? ` · ${__GIT_SHA__}` : ''}
          </p>
        </Link>
        <WhatsNew />
      </div>}
    </div>
  )
}

export function Sidebar() {
  const { mobileNavOpen, setMobileNavOpen, navMini } = useAppStore()

  return (
    <>
      {/* Desktop sidebar */}
      <aside className={`no-print fixed left-0 top-0 h-full ${navMini ? 'w-14' : 'w-56'} transition-[width] duration-200 bg-white dark:bg-gray-900 border-r border-gray-200 dark:border-gray-800 z-40 hidden md:flex flex-col`}>
        <SidebarContent mini={navMini} />
      </aside>

      {/* Mobile overlay */}
      {mobileNavOpen && (
        <div className="no-print fixed inset-0 z-50 md:hidden flex">
          {/* Backdrop */}
          <div
            className="absolute inset-0 bg-black/50"
            onClick={() => setMobileNavOpen(false)}
          />
          {/* Drawer */}
          <div className="relative w-64 bg-white dark:bg-gray-900 h-full flex flex-col shadow-xl">
            <button
              onClick={() => setMobileNavOpen(false)}
              className="absolute top-3 right-3 p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-500"
            >
              <X size={18} />
            </button>
            <SidebarContent onNavigate={() => setMobileNavOpen(false)} />
          </div>
        </div>
      )}
    </>
  )
}
