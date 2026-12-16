import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { msalInstance } from './config/msal'

// ตั้ง data-fx ตั้งแต่ก่อน React ขึ้น — ไฟที่แถวงานเลยกำหนดจะได้ติดตั้งแต่เฟรมแรก
// ไม่ต้องรอให้ Celebration mount (ซึ่งอยู่หลังล็อกอิน)
{
  const m = localStorage.getItem('celebrationFx') ?? 'always'
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
  document.documentElement.dataset.fx =
    m === 'always' ? 'on' : m === 'off' ? 'off' : (reduced ? 'off' : 'on')
}
import App from './App.tsx'

// ── ปุ่มอนุมัติวันลาในอีเมล ──
// ลิงก์ในเมลเป็น URL ธรรมดา (…/helpdesk/?leave=48&do=approve) ไม่ใช่ #/… เพราะตัวตรวจลิงก์ของ Outlook
// มือถือเช็กลิงก์ที่มี # ไม่ผ่าน ("Unable to verify this link")
// จำคำสั่งไว้ใน sessionStorage ก่อน — ถ้าต้องล็อกอิน (redirect) ทั้ง query และ # จะหายระหว่างทาง
{
  const q = new URLSearchParams(window.location.search)
  const h = window.location.hash.match(/^#\/leave-action\?(.*)$/)
  const hq = h ? new URLSearchParams(h[1]) : null
  const ids = q.get('leave') ?? hq?.get('ids') ?? ''
  const act = q.get('do') ?? hq?.get('do') ?? ''
  if (/^\d+(,\d+)*$/.test(ids)) {
    try { sessionStorage.setItem('pendingLeaveAction', `ids=${ids}&do=${act === 'reject' ? 'reject' : 'approve'}`) } catch { /* ignore */ }
    if (q.has('leave')) window.history.replaceState(null, '', window.location.pathname + window.location.hash)
  }
}

// หน้าต่างงานลอยที่เปิดจากหน้า HUD → ใช้ธีม HUD ทั้งกรอบ (รวมป๊อปอัป) ให้เข้าพวกกับพื้นหลัง
// หน้าต่างลอยทุกบาน: แถบเลื่อนบาง (ธีม HUD = สีฟ้าจางกลืนพื้น)
if (window.self !== window.top && window.location.hash.includes('float=1')) document.documentElement.classList.add('float-frame')
if (window.self !== window.top && window.location.hash.includes('theme=hud')) {
  document.documentElement.classList.add('hud-frame')
  document.documentElement.classList.add('dark')
  document.body.classList.add('hud-on')
}

msalInstance.initialize().then(() => {
  // With loginRedirect flow, handle the auth redirect before rendering.
  // MsalProvider handles this internally, but calling it here ensures
  // the redirect promise is settled before React mounts.
  msalInstance.handleRedirectPromise().catch(() => {}).finally(() => {
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <App />
      </StrictMode>,
    )
  })
})
