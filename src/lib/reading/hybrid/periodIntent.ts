import type { TenGod } from '../../dayRelationships'

// These are interpretation candidates for a period, never assertions about the customer.
export function periodIntent(stem: TenGod | undefined, branch: TenGod | undefined) {
  if (stem === '偏財' && branch === '正官') return [{
    domain: 'wealth_and_work', direction: 'economic opportunity or a new undertaking alongside seeking an established role',
    sourceId: 'primary-07:L1205-L1210', applicability: 'Consider only in context of the evaluated natal and annual-parent paths.',
  }]
  if (stem === '正官' && (branch === '正財' || branch === '偏財')) return [{
    domain: 'wealth_and_work', direction: 'seeking a role or responsibilities that could improve earnings',
    sourceId: 'primary-07:L2196-L2202', applicability: 'Check annual effects on both the role and earnings before judging either goal.',
  }]
  return []
}
