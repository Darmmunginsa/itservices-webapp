/**
 * ผูก Portal / Tools & Notes / Application เข้ากระดานจดส่วนตัว
 * แต่ละรายการที่ผูก = 1 แถวใน HD_Clips (ClipText ว่าง, LinksJSON มีลิงก์เดียว) — กระดานแสดงเป็นแถว "ที่ผูกไว้"
 */
import { useEffect, useState } from 'react'
import { spGet, spCreate, spDelete } from './sharepoint'
import { useAppStore } from '../store/useAppStore'
import { parseLinks, type LinkKind } from '../utils/clipLinks'

const EVT = 'hd-clips-changed'
interface Row { id: number; ClipText?: string; LinksJSON?: string; OwnerEmail?: string }

/** แถวที่เป็น "รายการผูก" ล้วน ๆ — ไม่มีเนื้อหา มีลิงก์เดียว */
export const isLinkOnly = (r: { ClipText?: string; LinksJSON?: string }) => !(r.ClipText ?? '').trim() && parseLinks(r.LinksJSON).length === 1

export function useBoardLinks() {
  const me = (useAppStore(s => s.user?.email) ?? '').toLowerCase()
  const [rows, setRows] = useState<Row[]>([])
  useEffect(() => {
    if (!me) return
    const load = () => spGet<Row>('HD_Clips', `OwnerEmail eq '${me.replace(/'/g, "''")}'`, 'Id,ClipText,LinksJSON,OwnerEmail', 'Created desc', 500)
      .then(r => setRows(r.filter(isLinkOnly))).catch(() => setRows([]))
    load(); window.addEventListener(EVT, load); return () => window.removeEventListener(EVT, load)
  }, [me])
  const find = (k: LinkKind, id: number) => rows.find(r => { const l = parseLinks(r.LinksJSON)[0]; return l.k === k && l.id === id })
  async function toggle(k: LinkKind, id: number, title: string, email: string): Promise<boolean> {
    const hit = find(k, id)
    if (hit) { await spDelete('HD_Clips', hit.id) }
    else { await spCreate('HD_Clips', { Title: title.slice(0, 255), ClipText: '', OwnerEmail: email, Pinned: false, LinksJSON: JSON.stringify([{ k, id, t: title }]) }) }
    window.dispatchEvent(new Event(EVT))
    return !hit
  }
  return { linked: (k: LinkKind, id: number) => !!find(k, id), toggle }
}
