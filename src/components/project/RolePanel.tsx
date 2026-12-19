import { useState } from 'react'
import { Users, Check, X, Pencil, AlertTriangle, UserPlus } from 'lucide-react'
import { Card } from '../common/Card'
import { Button } from '../common/Button'
import { Badge } from '../common/Badge'
import { OptionSelect } from '../common/OptionSelect'
import { spCreate, spUpdate } from '../../services/sharepoint'
import { useAppStore } from '../../store/useAppStore'
import {
  membersOf, ownerMissingFromTeam, PROJECT_ROLES, UNASSIGNED_ROLE, OWNER_DEFAULT_ROLE,
  type MemberLike,
} from '../../utils/projectRoles'
import { ROLE_BADGE } from '../../utils/roleBadge'
import { L } from '../../i18n/labels'

interface Props {
  projectId: number
  members: MemberLike[]
  canEdit: boolean
  /** เจ้าของโครงการ — โครงการเก่าที่สร้างก่อนหน้านี้ยังไม่มีแถวในทีม */
  ownerEmail?: string
  ownerName?: string
  /** เรียกหลังบันทึก เพื่อให้หน้าโครงการโหลดสมาชิกใหม่ */
  onSaved: () => void
}

/**
 * บทบาทและความรับผิดชอบของทีมในโครงการ
 *
 * ใช้คนที่ถูก invite เข้ามาอยู่แล้ว ไม่ต้องเพิ่มคนซ้ำ — แค่กำหนดว่าใครทำหน้าที่อะไร
 * เพราะ "อยู่ในทีม" ไม่ได้บอกว่าใครตัดสินใจ ใครลงมือ ใครแค่ดูอยู่
 */
export function RolePanel({ projectId, members, canEdit, ownerEmail, ownerName, onSaved }: Props) {
  const { addToast } = useAppStore()
  const [addingOwner, setAddingOwner] = useState(false)
  const [editing, setEditing] = useState<number | null>(null)
  const [role, setRole] = useState('')
  const [resp, setResp] = useState('')
  const [saving, setSaving] = useState(false)

  const team = membersOf(members, projectId)
  const noManager = team.length > 0 && !team.some(m => (m.Role ?? '').trim() === 'Manager')
  // โครงการที่สร้างก่อนมีระบบนี้ เจ้าของยังไม่เป็นแถวในทีม
  const ownerMissing = ownerMissingFromTeam(members, projectId, ownerEmail)

  async function addOwner() {
    if (!ownerEmail) return
    setAddingOwner(true)
    try {
      await spCreate('PM_ProjectMembers', {
        Title: ownerName || ownerEmail,
        ProjectID: projectId,
        AgentEmail: ownerEmail,
        Role: OWNER_DEFAULT_ROLE,
      })
      onSaved()
      addToast('success', L('เพิ่มเจ้าของโครงการเข้าทีมแล้ว', 'Project owner added to the team'))
    } catch {
      addToast('error', L('เพิ่มไม่สำเร็จ', 'Add failed'))
    } finally { setAddingOwner(false) }
  }

  function open(m: MemberLike) {
    setEditing(m.id)
    setRole((m.Role ?? '').trim())
    setResp(m.Responsibility ?? '')
  }

  async function save(m: MemberLike) {
    setSaving(true)
    try {
      await spUpdate('PM_ProjectMembers', m.id, {
        Role: role || undefined,
        Responsibility: resp || undefined,
      })
      setEditing(null)
      onSaved()
      addToast('success', L('บันทึกบทบาทแล้ว', 'Role saved'))
    } catch {
      // คอลัมน์ยังไม่มีก็บันทึกไม่ได้ — บอกให้ตรงจุด ไม่ใช่ "เกิดข้อผิดพลาด"
      addToast('error', L('บันทึกไม่สำเร็จ — ตรวจว่ามีคอลัมน์ Role และ Responsibility ใน PM_ProjectMembers แล้ว', 'Save failed — check that PM_ProjectMembers has Role and Responsibility columns'))
    } finally { setSaving(false) }
  }

  const ic = 'w-full px-3 py-2 text-sm border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 focus:outline-none focus:ring-2 focus:ring-primary-500'

  const ownerBanner = ownerMissing && canEdit && (
    <div className="flex items-start justify-between gap-2 px-3 py-2 rounded-lg bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-300 text-xs">
      <span className="flex items-start gap-2">
        <UserPlus size={14} className="flex-shrink-0 mt-0.5" />
        <span>
          {L('เจ้าของโครงการ', 'Project owner')} <strong>{ownerName || ownerEmail}</strong>{' '}
          {L('ยังไม่อยู่ในทีม จึงไม่โผล่ในบทบาทและมุมมองบทบาท', 'is not in the team yet, so they don\'t appear in roles or the role view')}
        </span>
      </span>
      <Button size="sm" onClick={addOwner} disabled={addingOwner} className="flex-shrink-0">
        {addingOwner ? '...' : L('เพิ่มเข้าทีม', 'Add to team')}
      </Button>
    </div>
  )

  if (team.length === 0) {
    return (
      <div className="space-y-3">
      {/* โครงการที่สร้างก่อนมีระบบนี้ — เจ้าของเข้าดูได้แต่ไม่ได้อยู่ในทีม จึงหายจากบทบาท */}
      {ownerBanner}

        <Card>
          <p className="text-sm text-gray-400 text-center py-8">
            {L('ยังไม่มีใครในทีมโครงการนี้ — เชิญคนเข้าทีมก่อน แล้วค่อยกำหนดบทบาท', 'No one is on this project team yet — invite people first, then assign roles')}
          </p>
        </Card>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {/* โครงการที่สร้างก่อนมีระบบนี้ — เจ้าของเข้าดูได้แต่ไม่ได้อยู่ในทีม จึงหายจากบทบาท */}
      {ownerBanner}

      {/* ไม่มีคนตัดสินใจคือช่องว่างที่ควรรู้ ไม่ใช่ปล่อยให้ค้นพบตอนมีปัญหา */}
      {noManager && (
        <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300 text-xs">
          <AlertTriangle size={14} className="flex-shrink-0 mt-0.5" />
          <span>{L('โครงการนี้ยังไม่มีใครเป็น', 'No one on this project is a')} <strong>Manager</strong> — {L('ยังไม่มีคนตัดสินใจแทนทีม', 'nobody makes decisions for the team yet')}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {team.map(m => {
          const isEditing = editing === m.id
          const current = (m.Role ?? '').trim()
          return (
            <Card key={m.id} className="min-w-0">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-gray-900 dark:text-gray-100 truncate">{m.Title || m.AgentEmail}</p>
                  <p className="text-xs text-gray-400 truncate">{m.AgentEmail}</p>
                </div>
                {!isEditing && (
                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    <Badge className={ROLE_BADGE[current] ?? ROLE_BADGE.default}>
                      {current || UNASSIGNED_ROLE}
                    </Badge>
                    {canEdit && (
                      <button type="button" onClick={() => open(m)} title={L('กำหนดบทบาท', 'Assign role')}
                        className="text-gray-300 hover:text-primary-600 transition-colors">
                        <Pencil size={13} />
                      </button>
                    )}
                  </div>
                )}
              </div>

              {isEditing ? (
                <div className="mt-3 space-y-2">
                  <OptionSelect category="ProjectRole" defaults={[...PROJECT_ROLES]}
                    value={role} onChange={setRole} className={ic} />
                  <textarea value={resp} onChange={e => setResp(e.target.value)} rows={3}
                    placeholder={L('รับผิดชอบอะไรในโครงการนี้ (เช่น ดูแล VDA รายวัน · อนุมัติการเปลี่ยนแปลง)', 'Responsibilities in this project (e.g. daily VDA care · approve changes)')}
                    className={ic} />
                  <div className="flex gap-2">
                    <Button size="sm" onClick={() => save(m)} disabled={saving}>
                      <Check size={13} /> {saving ? L('กำลังบันทึก...', 'Saving...') : L('บันทึก', 'Save')}
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => setEditing(null)}>
                      <X size={13} /> {L('ยกเลิก', 'Cancel')}
                    </Button>
                  </div>
                </div>
              ) : m.Responsibility?.trim() ? (
                <p className="mt-2 text-xs text-gray-600 dark:text-gray-300 whitespace-pre-wrap">{m.Responsibility}</p>
              ) : (
                <p className="mt-2 text-xs text-gray-400 italic">{L('ยังไม่ได้ระบุความรับผิดชอบ', 'No responsibilities specified')}</p>
              )}
            </Card>
          )
        })}
      </div>

      <p className="text-xs text-gray-400 flex items-center gap-1.5">
        <Users size={12} />
        {L('ดูภาพรวมทุกคนทุกโครงการได้ที่หน้า', 'See everyone across all projects at')} <span className="font-medium">{L('ผังองค์กร → มุมมองบทบาท', 'Org chart → Role view')}</span>
      </p>
    </div>
  )
}
