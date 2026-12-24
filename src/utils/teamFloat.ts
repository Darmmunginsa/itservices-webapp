import { useFloatStore } from '../store/useFloatStore'
import { L } from '../i18n/labels'

// สถานะทีม = หน้าต่างลอย ติดไปทุกหน้าเหมือนกระดานจด
export const openTeamFloat = () => useFloatStore.getState().open({ kind: 'team', id: 0, title: L('สถานะทีม', 'Team status') })
