import { sendDueHolidayInvites } from './utils/holidayInvites'
import { useEffect, useRef, useState } from 'react'
import { HashRouter, Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { Calendar } from 'lucide-react'
import { MsalProvider, useIsAuthenticated, useMsal } from '@azure/msal-react'
import { EventType, InteractionRequiredAuthError } from '@azure/msal-browser'
import { msalInstance, sharepointRequest, REDIRECT_URI } from './config/msal'
import { useAppStore } from './store/useAppStore'
import { setTokenGetter } from './services/sharepoint'
import { setGraphTokenGetter, setDirectoryTokenGetter, DIRECTORY_SCOPES, setScheduleTokenGetter, SCHEDULE_SCOPES } from './services/graph'
import { spGet, setAuthExpiredHandler } from './services/sharepoint'
import { resolvePages } from './services/permissions'
import { setActivityUser, logActivity } from './services/activityLog'
import { PAGES, ALWAYS_KEYS } from './config/pages'
import type { AgentProfile } from './types/common'

import { Sidebar } from './components/layout/Sidebar'
import { PinnedProjectsDrawer } from './components/layout/PinnedProjectsDrawer'
import { BottomNav } from './components/layout/BottomNav'
import { Ticker } from './components/layout/Ticker'
import { ToastContainer } from './components/common/Toast'
import { Celebration } from './components/common/Celebration'
import { SessionGuard } from './components/common/SessionGuard'
import { CalendarDrawer } from './components/calendar/CalendarDrawer'
import { DateTaskModal } from './components/common/DateTaskModal'
import { BoardButton } from './components/common/BoardButton'
import { FloatingFocus } from './components/common/FloatingFocus'

import Login from './pages/Login'
import Home from './pages/Home'
import LeaveAction from './pages/LeaveAction'
import Submit from './pages/Submit'
import MyWork from './pages/MyWork'
import Projects from './pages/Projects'
import ProjectDetail from './pages/ProjectDetail'
import TicketDetail from './pages/TicketDetail'
import IncidentDetail from './pages/IncidentDetail'
import AgentDashboard from './pages/AgentDashboard'
import Reports from './pages/Reports'
import Assets from './pages/Assets'
import Vendors from './pages/Vendors'
import Portals from './pages/Portals'
import Applications from './pages/Applications'
import Tracking from './pages/Tracking'
import TeamStatus from './pages/TeamStatus'
import { SearchPalette } from './components/common/SearchPalette'
import Skills from './pages/Skills'
import Contracts from './pages/Contracts'
import Diagnostic from './pages/Diagnostic'
import Admin from './pages/Admin'
import NoteAccessAdmin from './pages/NoteAccessAdmin'
import Clips from './pages/Clips'
import Tools from './pages/Tools'
import ActivityLog from './pages/ActivityLog'
import OrgChart from './pages/OrgChart'
import PhishReports from './pages/PhishReports'
import References from './pages/References'
import PmReport from './pages/PmReport'
import Knowledge from './pages/Knowledge'
import './index.css'

// หน้านี้ถูกเปิดอยู่ในหน้าต่างงานลอย (iframe ?float=1)
const IN_FLOAT = window.self !== window.top && window.location.hash.includes('float=1')
import './styles/hud.css'
import { isPopout } from './utils/popout'
import { FloatingWork } from './components/common/FloatingWork'
import ClipView from './pages/ClipView'
import { L } from './i18n/labels'
import { ReadingRuler } from './components/common/ReadingRuler'
import { PopoutTools } from './components/common/PopoutTools'

// map รหัสหน้า → component (คู่กับ PAGES ใน config/pages.ts)
const PAGE_ELEMENTS: Record<string, React.ReactElement> = {
  submit: <Submit />,
  'my-work': <MyWork />,
  tracking: <Tracking />,
  'team-status': <TeamStatus />,
  projects: <Projects />,
  dashboard: <AgentDashboard />,
  reports: <Reports />,
  assets: <Assets />,
  vendors: <Vendors />,
  portals: <Portals />,
  applications: <Applications />,
  tools: <Tools />,
  skills: <Skills />,
  contracts: <Contracts />,
  orgchart: <OrgChart />,
  references: <References />,
  'pm-report': <PmReport />,
  knowledge: <Knowledge />,
  admin: <Admin />,
  activity: <ActivityLog />,
  phish: <PhishReports />,
  debug: <Diagnostic />,
  'note-access': <NoteAccessAdmin />,
  clips: <Clips />,
}

// Set active account after redirect — runs once at startup
msalInstance.addEventCallback((event) => {
  if (event.eventType === EventType.LOGIN_SUCCESS && event.payload) {
    const payload = event.payload as { account?: unknown }
    if (payload.account) {
      msalInstance.setActiveAccount(payload.account as never)
    }
  }
})

function AppContent() {
  const location = useLocation()
  const isAuthenticated = useIsAuthenticated()
  const { instance, accounts } = useMsal()
  const { user, setUser, isDarkMode, allowedPages, setPermissions, sessionExpired } = useAppStore()
  const navMini = useAppStore(s => s.navMini)
  const lang = useAppStore(s => s.lang)   // เปลี่ยนภาษา → วาดทั้งแอปใหม่ ให้ L() / วันที่ / สถานะ (อ่านภาษานอก hook) เปลี่ยนตาม
  const [calendarOpen, setCalendarOpen] = useState(false)

  useEffect(() => {
    if (isDarkMode) document.documentElement.classList.add('dark')
    else document.documentElement.classList.remove('dark')
  }, [isDarkMode])

  useEffect(() => {
    if (!isAuthenticated || !accounts[0]) return

    const account = accounts[0]
    const email = account.username
    const spReq = { ...sharepointRequest, account, redirectUri: REDIRECT_URI }

    // SP token getter — silent only; redirect fallback triggers page navigation
    const getSpToken = async (): Promise<string> => {
      try {
        const result = await instance.acquireTokenSilent(spReq)
        return result.accessToken
      } catch (e) {
        if (e instanceof InteractionRequiredAuthError) {
          await instance.acquireTokenRedirect(spReq)
        }
        throw e
      }
    }

    // Graph token getter — silent only
    const getGraphToken = async (): Promise<string> => {
      try {
        const result = await instance.acquireTokenSilent({
          scopes: ['User.Read', 'Calendars.ReadWrite', 'Mail.Send'],
          account,
          redirectUri: REDIRECT_URI,
        })
        return result.accessToken
      } catch (e) {
        if (e instanceof InteractionRequiredAuthError) {
          await instance.acquireTokenRedirect({
            scopes: ['User.Read', 'Calendars.ReadWrite', 'Mail.Send'],
            account,
            redirectUri: REDIRECT_URI,
          })
        }
        throw e
      }
    }

    // สิทธิ์อ่านรายชื่อคนทั้งองค์กร — ขอแยกใบ และขอตอนใช้จริงเท่านั้น
    // ถ้าเอาไปรวมกับ scope ปฏิทิน/เมล tenant ที่ยังไม่ได้ consent จะใช้ทั้งสองอย่างไม่ได้เลย
    const getDirectoryToken = async (interactive: boolean): Promise<string> => {
      try {
        const result = await instance.acquireTokenSilent({
          scopes: DIRECTORY_SCOPES, account, redirectUri: REDIRECT_URI,
        })
        return result.accessToken
      } catch (e) {
        if (interactive && e instanceof InteractionRequiredAuthError) {
          const result = await instance.acquireTokenPopup({ scopes: DIRECTORY_SCOPES, redirectUri: REDIRECT_URI })
          return result.accessToken
        }
        throw e
      }
    }

    // free/busy ของทีม (หน้า "สถานะทีม") — silent เท่านั้น ยังไม่ consent ก็แค่ไม่มี overlay
    const getScheduleToken = async (): Promise<string> => {
      const result = await instance.acquireTokenSilent({
        scopes: SCHEDULE_SCOPES, account, redirectUri: REDIRECT_URI,
      })
      return result.accessToken
    }

    // 401 จาก SharePoint = token ตาย → เด้งกล่องบอก แทนที่จะปล่อยหน้าจอว่าง
    setAuthExpiredHandler(() => useAppStore.getState().markSessionExpired())
    setTokenGetter(getSpToken)
    setGraphTokenGetter(getGraphToken)
    setScheduleTokenGetter(getScheduleToken)
    setDirectoryTokenGetter(getDirectoryToken)

    // SP consent is already handled inside login() — here we only need
    // acquireTokenSilent (no popup). Load profile immediately after.
    getSpToken()
      .catch(() => null)
      .then(() => spGet<AgentProfile>('HD_AgentProfiles', `EmailText eq '${email}'`).catch(() => [] as AgentProfile[]))
      .then(async profiles => {
        if (profiles.length) return profiles
        // ไม่เจอด้วยชื่อล็อกอิน (UPN) → ลองอีเมลหลัก / alias จาก Microsoft 365
        // (บางคนล็อกอินด้วย UPN แต่ Admin ใส่อีเมลเป็น alias — ได้เมลปกติ แต่ระบบหาโปรไฟล์ไม่เจอ กลายเป็น EndUser)
        try {
          const tk = await getGraphToken()
          const me = await fetch('https://graph.microsoft.com/v1.0/me?$select=mail,otherMails,proxyAddresses', { headers: { Authorization: `Bearer ${tk}` } }).then(r => r.json())
          const alts = [...new Set([me.mail, ...(me.otherMails ?? []), ...((me.proxyAddresses ?? []) as string[]).filter(p => /^smtp:/i.test(p)).map(p => p.slice(5))]
            .filter((x): x is string => !!x && x.toLowerCase() !== email.toLowerCase()))]
          for (const a of alts) {
            const r = await spGet<AgentProfile>('HD_AgentProfiles', `EmailText eq '${a.replace(/'/g, "''")}'`).catch(() => [] as AgentProfile[])
            if (r.length) return r
          }
        } catch { /* ignore */ }
        return profiles
      })
      .then(profiles => {
        const profile = (profiles as AgentProfile[])[0]
        setUser({
          id: account.localAccountId,
          displayName: account.name ?? email,
          email,
          role: profile?.Role ?? 'EndUser',
          agentProfile: profile,
        })
      })
      .catch(() => {
        setUser({
          id: account.localAccountId,
          displayName: account.name ?? email,
          email,
          role: 'EndUser',
        })
      })
  }, [isAuthenticated, accounts, instance, setUser])

  // ผูกผู้ใช้เข้ากับ activity log + บันทึกการเข้าใช้งาน (ครั้งเดียวต่อ session)
  useEffect(() => {
    if (!user?.email) return
    setActivityUser({ email: user.email, name: user.displayName })
    const k = `activityLoginLogged_${user.email}`
    if (!sessionStorage.getItem(k)) {
      sessionStorage.setItem(k, '1')
      logActivity({ action: 'login', listName: 'Session', itemTitle: user.displayName, note: `เข้าใช้งานระบบ (role: ${user.role})` })
    }
  }, [user?.email, user?.displayName, user?.role])

  // โหลดสิทธิ์การเข้าถึงหน้า (กำหนดรายคนโดย Admin ใน HD_PagePermissions)
  useEffect(() => {
    if (!user?.email) return
    resolvePages(user.email, user.role)
      .then(r => setPermissions(r.pages, r.source, r.edit))
      .catch(() => setPermissions(new Set(ALWAYS_KEYS), 'none'))
  }, [user?.email, user?.role, setPermissions])

  // วันหยุดที่เหลือไม่ถึง 1 เดือน → ส่ง Calendar invite ให้ทุกคน (Admin/Boss คนที่เปิดเว็บเป็นผู้ส่ง · เช็กทุก 3 ชม.)
  useEffect(() => {
    if (!user?.email || !['Admin', 'Boss'].includes(user.role ?? '')) return
    const run = () => { sendDueHolidayInvites(user.email).catch(() => { /* ไม่มีสิทธิ์/ลิสต์ — ข้าม */ }) }
    const first = setTimeout(run, 15_000)          // หลังหน้าโหลดเสร็จ ไม่แย่งงานตอนเปิด
    const every = setInterval(run, 60 * 60_000)
    return () => { clearTimeout(first); clearInterval(every) }
  }, [user?.email, user?.role])

  // ปุ่มอนุมัติวันลาจากอีเมล — พาไปหน้าทำรายการหลังล็อกอินเสร็จ (main.tsx จำคำสั่งไว้ให้)
  const navigate = useNavigate()
  useEffect(() => {
    if (!isAuthenticated || !user?.email) return
    let pending: string | null = null
    try { pending = sessionStorage.getItem('pendingLeaveAction'); sessionStorage.removeItem('pendingLeaveAction') } catch { /* ignore */ }
    if (pending) navigate(`/leave-action?${pending}`, { replace: true })
  }, [isAuthenticated, user?.email, navigate])

  // หน้าต่างที่ "ดึงออกไปอีกจอ" (#/...?popout=1) — ไม่มีเมนูข้าง/ticker/ปุ่มลอย เหลือแต่เนื้อหา
  const popout = isPopout(location.search)
  // หน้าต่างงานลอย: ถ้าหน้าในกรอบพาไปที่อื่น (เช่น ปิด Ticket แล้วระบบพาไปงานของฉัน) → บอกหน้าหลักให้ปิดหน้าต่างนี้
  // แทนการแสดงแอปเต็ม ๆ (มีเมนูข้าง) ซ้อนอยู่ในหน้าต่างเล็ก
  const floatStart = useRef(IN_FLOAT ? location.pathname : '')
  useEffect(() => {
    if (IN_FLOAT && location.pathname !== floatStart.current) window.parent.postMessage({ type: 'hd-float-leave' }, window.location.origin)
  }, [location.pathname])

  if (!isAuthenticated) return <Login />

  if (!user || !allowedPages) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-950">
        <div className="text-center">
          <div className="w-8 h-8 border-2 border-primary-600 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
          <p className="text-sm text-gray-500">{L('กำลังโหลดข้อมูล...', 'Loading data...')}</p>
        </div>
      </div>
    )
  }

  const routes = (
    <Routes>
            {/* หน้าหลัก — เข้าได้เสมอ (เป็นที่ลงจอดเมื่อไม่มีสิทธิ์หน้าอื่น) */}
            <Route path="/" element={<Home />} />
            {/* ปุ่มอนุมัติวันลาในอีเมล — เข้าได้ทุกคนที่ล็อกอิน (หน้าเช็กเองว่าเป็นผู้อนุมัติของคำขอนั้น) */}
            <Route path="/leave-action" element={<LeaveAction />} />
            {/* หน้ารายละเอียด — ไม่ผูกกับสิทธิ์หน้า (มีการคุมสิทธิ์ในตัวเอง) */}
            <Route path="/projects/:id" element={<ProjectDetail />} />
            <Route path="/tickets/:id" element={<TicketDetail />} />
            <Route path="/clips/:id" element={<ClipView />} />
            {/* กระดานจดส่วนตัว — เปิดเป็นหน้าต่างลอยจาก HUD (ของตัวเอง ไม่ผูกสิทธิ์หน้า) */}
            <Route path="/clipboard" element={<Clips />} />
            {/* Incident มีพื้นที่ทำงานของตัวเองเหมือน Ticket — ลักษณะงานเหมือนกัน */}
            <Route path="/incidents/:id" element={<IncidentDetail />} />
            {/* หน้าที่คุมด้วยสิทธิ์รายคน — สร้างจาก PAGES registry */}
            {PAGES.filter(p => !p.always && !p.feature).map(p => (
              <Route key={p.key} path={p.path}
                element={allowedPages.has(p.key) ? PAGE_ELEMENTS[p.key] : <Navigate to="/" replace />} />
            ))}
            <Route path="*" element={<Navigate to="/" />} />
    </Routes>
  )

  if (popout) {
    const floatHud = window.location.hash.includes('theme=hud')   // กรอบลอยในหน้า หรือหน้าต่างที่ลากออกจาก HUD
    // ป๊อปอัป (Modal) อ่านคลาส hud-on จาก body เพื่อใช้ธีมมืด — หน้าต่างลอย/ที่ดึงออกจาก HUD ต้องตั้งเอง
    if (floatHud) document.body.classList.add('hud-on')
    return (
      <div className={floatHud ? 'hud hud-work dark relative min-h-screen overflow-x-hidden text-gray-100' : 'min-h-screen bg-gray-50 dark:bg-gray-950'}
        style={floatHud ? undefined : { background: 'var(--app-bg)' }}>
        <main className="min-h-screen">{routes}</main>
        {/* หน้าต่างที่ดึงไปอีกจอ (ไม่ใช่กรอบลอยในหน้า) — มีไม้บรรทัดของตัวเอง: ปุ่มมุมขวาล่าง หรือ Alt+R */}
        {window.self === window.top && <>
          <ReadingRuler />
          <PopoutTools hud={floatHud} />
        </>}
        <div className="no-print">
          <ToastContainer />
          {/* หน้าต่างงานลอย (iframe) ไม่ตัด session เอง — ผู้ใช้อาจทำงานแค่หน้าหลัก กรอบนี้จะนึกว่าไม่ได้ใช้งานแล้วสั่งออกจากระบบทั้งแอป */}
          <SessionGuard active={!!user && !(window.self !== window.top && window.location.hash.includes('float=1'))} expired={sessionExpired}
            onExpire={() => { try { sessionStorage.setItem('hdLogoutReason', 'idle') } catch { /* ignore */ }; void instance.logoutRedirect({ postLogoutRedirectUri: REDIRECT_URI }) }} />
        </div>
      </div>
    )
  }

  return (
    <div key={lang} className="flex min-h-screen bg-gray-50 dark:bg-gray-950" style={{ background: 'var(--app-bg)' }}>
      <Sidebar />
      <PinnedProjectsDrawer />
      <div className={`flex-1 ${navMini ? 'md:ml-14' : 'md:ml-56'} transition-[margin] duration-200 flex flex-col min-h-screen min-w-0 overflow-x-hidden`}>
        <Ticker />
        <main className="flex-1 pb-16 md:pb-0">
          {routes}
        </main>
        <BottomNav />
        <FloatingWork />
        {!IN_FLOAT && <ReadingRuler />}
        {!IN_FLOAT && <SearchPalette />}
        <div className="no-print">
          <ToastContainer />
      <Celebration />
          {/* ตัด session เมื่อไม่ได้ใช้งาน 1 ชม. — เตือนก่อน 5 นาที */}
          <SessionGuard
            active={!!user}
            expired={sessionExpired}
            onExpire={() => {
              // บอกเหตุผลไว้ก่อนออก เพื่อให้อธิบายได้ว่าทำไมหลุด
              try { sessionStorage.setItem('hdLogoutReason', 'idle') } catch { /* ignore */ }
              void instance.logoutRedirect({ postLogoutRedirectUri: REDIRECT_URI })
            }}
          />
          <DateTaskModal />
          <FloatingFocus />
          <BoardButton />
        </div>

        {/* Floating calendar toggle — above BottomNav on mobile, bottom-right on desktop */}
        {!calendarOpen && (
          <button
            onClick={() => setCalendarOpen(true)}
            className="no-print fixed bottom-[4.75rem] right-3 md:bottom-4 md:right-4 z-40 flex items-center gap-2 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-full px-3.5 py-2 shadow-lg hover:shadow-xl transition-shadow text-sm font-medium text-gray-700 dark:text-gray-300"
            title={L('เปิดปฏิทิน', 'Open calendar')}
          >
            <Calendar size={15} className="text-primary-600" />
            <span className="hidden sm:inline">{L('ปฏิทิน', 'Calendar')}</span>
          </button>
        )}
        <div className="no-print"><CalendarDrawer open={calendarOpen} onClose={() => setCalendarOpen(false)} /></div>
      </div>
    </div>
  )
}

export default function App() {
  return (
    <MsalProvider instance={msalInstance}>
      <HashRouter>
        <AppContent />
      </HashRouter>
    </MsalProvider>
  )
}
