import type { BirthInput } from '../../canonical/types'
import type { TenGod } from '../../dayRelationships'
import { significators } from '../../outcome/relationship/relationshipOutcome'

// 십성 L1530–1540. Traditional labels are attribution candidates.
const traditionalKinship = {
  比肩: ['남자형제, 친구, 동료, 동업자', '여자형제, 친구, 동료'],
  劫財: ['여자형제, 이복형제, 경쟁자, 며느리', '남자형제, 이복형제, 경쟁자, 시부'],
  食神: ['사위, 손자, 후배', '딸, 후배'],
  傷官: ['장모, 손녀, 조모', '아들, 조모'],
  偏財: ['부친, 애인, 연인, 첩, 사업상 거래 상대', '부친, 시모, 아들의 장모'],
  正財: ['처, 재물, 처의 여자형제', '시부, 외손자, 고모'],
  偏官: ['아들, 상사, 권위자', '애인, 며느리, 시동생'],
  正官: ['딸, 직장 상사, 조직의 책임자', '남편, 직장, 딸의 시어머니'],
  偏印: ['계모, 조부, 유모, 이모, 숙모, 외삼촌', '계모, 유모, 이모, 조부, 손녀, 외삼촌'],
  印綬: ['모친, 외조부, 장인, 스승, 보호자', '모친, 사위, 손자'],
} satisfies Record<TenGod, readonly [string, string]>

export function primaryKinship(gender: BirthInput['gender']) {
  if (!gender) return undefined
  const index = gender === '男性' ? 0 : 1
  return Object.fromEntries(Object.entries(traditionalKinship).map(([god, labels]) => [god, labels[index].split(', ')]))
}

export function readingKinship(tenGod: TenGod, gender: BirthInput['gender']): ReturnType<typeof significators> {
  return gender === '男性' && (tenGod === '正官' || tenGod === '偏官') ? ['child'] : significators(tenGod, gender)
}
