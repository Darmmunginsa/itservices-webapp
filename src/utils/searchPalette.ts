// เปิดช่องค้นหาทั้งระบบ (Ctrl+K) จากที่ไหนก็ได้
export const openSearch = () => window.dispatchEvent(new Event('hd-open-search'))

/** ค่า ?q= ใน hash (HashRouter) — หน้ารายการใช้เติมช่องค้นหาเมื่อมาจากช่องค้นหาทั้งระบบ */
export function hashQ(): string {
  const h = window.location.hash
  const i = h.indexOf('?')
  return i < 0 ? '' : new URLSearchParams(h.slice(i + 1)).get('q') ?? ''
}
