/** ลิงก์ที่ผูกกับแผ่นกระดานจด (เก็บเป็น JSON ในคอลัมน์ LinksJSON ของ HD_Clips) */
export type LinkKind = 'portal' | 'note' | 'app'
export interface ClipLink { k: LinkKind; id: number; t: string }

export function parseLinks(raw?: string): ClipLink[] {
  try { const a = JSON.parse(raw || '[]'); return Array.isArray(a) ? a.filter(x => x && x.k && x.id) : [] } catch { return [] }
}
