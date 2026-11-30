# FILUNE 하이브리드 통변 구현 결과

## 실행 경로

Cloudflare Pages의 유료 결과 화면이 인증·결제 확인 서비스에서 구매자와 상품을 확인한다. 구매 시점에 잠근 입력으로 기존 FILUNE 판단을 실행해 근거 패키지를 만들고, 서버에서 원고 작성과 의미 검증을 각각 요청한다. 문단별 근거, 시기, 방향, 조건을 검사한 뒤 통과한 원고를 D1에 저장한다. 고객 화면은 저장된 본문만 읽는다. 기존 만세력, 무료 풀이, 궁합과 결정론적 Renderer는 기존 경로를 사용한다.

원격 `main`과 작업 시작 시의 로컬 커밋은 `8da9ecb`였다. 원격 반영과 배포는 작업 범위에서 실행하지 않았다.

## 변경 파일

| 영역 | 파일 |
| --- | --- |
| 기존 판단 연결 | `src/lib/judgment/core/{branches,fromReading,luckScope,stems,structuralEffect}.ts`, `src/lib/judgment/evaluators/natalStemCombination/index.ts`, `src/lib/outcome/relationship/relationshipOutcome.ts`, `src/lib/product/readBirthChart.ts` |
| 근거와 통변 | `src/lib/reading/hybrid/{evidence,periodIntent,generate}.ts` |
| API와 저장 | `src/server/{worker,openAIReading,paidReading}.ts`, `migrations/0001_paid_readings.sql` |
| 화면 | `src/main.tsx`, `src/components/result/PaidReading.tsx` |
| 실행과 검증 | `package.json`, `scripts/{build-paid-reading-worker,generate-hybrid-review,verify-hybrid-reading}.mjs`, `README.md`, `.gitignore` |
| 검토 파일 | `artifacts/hybrid/` 아래 지정 명식 판정, 생시 미상 근거, 원문 사례 추적, Mock 원고와 검증 기록 |

## 지정 명식 검증

`1985-calendar-vs-specified.json`에 사용자 지정 간지의 구조 실행과 실제 달력의 생시 미상 실행을 함께 저장했다. 실제 생년월일에서 甲子·丁丑·辛酉를 확인했다. 지정 乙未를 포함한 구조 검증에서는 양 2개, 음 6개가 확인됐다. 실제 생시와 대운 전환 시점은 미확정이다. 지정 대운 癸酉의 계절방은 금이다.

| 항목 | 판정 |
| --- | --- |
| 월령 | 丑 본기 己의 편인격. 월령에서 투출해 실제 사용하는 천간 용신은 없음 |
| 천간 생조 | 甲→丁 도달 확인. 도달 경로가 丁 편관으로 이어짐. 辛의 乙 제어가 乙→丁을 차단하며 검증용 신규 丁에는 이 차단을 승계하지 않음 |
| 지지 생조 | 丑→酉는 도달 후보로 남으나 작용 확인이 보류됨. 未→酉는 확인됨. 酉→子 도달이 확인되지 않아 子로 이어지는 전체 집중은 미확정 |
| 합과 충 | 子丑 육합과 丑酉 반합을 보존. 丑未 충의 작용 완화가 기록됐으며 궁성별 관계와 통근을 별도로 저장 |
| 상신·병·구응 | 이 구조 실행의 해당 역할 배열에 추가 확정 항목 없음. 개별 작용과 유불리는 근거 파일에 별도 보존 |
| 유불리 | 지정 원국은 천간·지지·종합 모두 미확정. 지정 대운·세운·월운·일운은 지지 유리우세, 천간과 종합 미확정 |
| 해결과 귀속 | 지정 대운의 식신제살 Formula 근거를 확인. 실제 성취와 귀속은 승인된 근거가 있는 범위에서만 해석 가능 |

## 운의 방향과 실제 판정

`period-intent-source-traces.json`에 07 L1205~1210과 L2196~2202의 간지를 실제 구조 엔진에 넣은 결과를 저장했다. L1205~1210은 경제적 기회와 역할을 도모하는 후보와 종합 불리 판정이 공존한다. L2198의 甲申 표기와 辰 관련 설명은 서로 달라 명시된 甲申으로 실행했고 辰에 의존하는 결론은 검증을 보류했다. 두 사례 모두 특정 목표의 성취 확정과 종합 판정을 별개로 기록했다.

> 올해는 새 일을 벌여 수입을 늘리고 자리를 잡는 데 관심이 갈 수 있어. 다만 일을 키울수록 감당할 일이 많아지기 쉬운 시기야.

위 문장은 L1205~1210의 문체 예시다. 고객 발행 원고에는 해당 고객의 적용 범위와 판정이 필요하다.

## 검증과 남은 항목

- **IMPLEMENTED** 유료 단일 상품의 근거 추출, OpenAI Responses 요청 어댑터, 구조와 별도의 의미 검증 요청, 검증 실패 시 재생성, D1 스키마, 권한 확인, 동시 생성 잠금, 고정 기준일, 저장본 재열람을 연결했다. 이전 대운·다음 대운·다음 세운·월별 창은 기존 엔진이 평가한 범위를 사용한다.
- **IMPLEMENTATION_GAP** 일반 합이불합의 방향별 재활성화, 성과 귀속의 전 범위 규칙, 모든 운 조합의 목표별 매핑, L1565의 월별 구응 회귀는 추가가 필요하다. 궁성의 기존 상태와 역할, 손상·보호와 육친 후보를 전달하며 각 궁성의 종합 판정을 모든 가능한 조합에서 확정하는 작업은 남아 있다.
- **SOURCE_GAP** 팔통과 음양 편중의 사실은 집계한다. 여성 양팔통의 원문 조건은 근거로 연결했으며 적용 판정은 보류했다. 남성 음팔통의 직접 성향 판정과 애매한 원문 사례의 최종 판정도 미확정이다.
- **운영 연결** 구매 권한 서비스와 D1 바인딩, OpenAI 키와 모델이 필요하다. 실제 API 호출, 실제 원고와 사용량·비용, 세 언어의 문체 및 11,500자 품질 목표 검토가 남아 있다. 로컬 검토 생성 명령은 README에 있다.

검증에 사용한 명령은 `npm run build`, `npm run verify:hybrid-reading -- --write`, `npm run verify:customer-reading-phase4`, `npm run verify:expert-integrated-reading`, `npm run verify:judgment-p0`, `npm run verify:unknown-time`, `npm run verify:cs005-natal-stem-combination`이다.

Mock은 네 명식의 KO·JA·EN 일곱 장 형식 12건을 저장했다. 각 원고 본문은 한국어 73자, 일본어 54자, 영어 148자의 기계적 검증 문구이고 토큰 사용량은 0이다. `semantic-rejection.mock.json`, `truncation-retry.mock.json`, `metrics.mock.json`에서 의미 검증 실패, 응답 중단 후 재생성, 언어별 집계를 확인할 수 있다.
