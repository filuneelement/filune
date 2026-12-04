# FILUNE B 통변 시험

한국어 고객용 7장 원고를 GPT-6.2 Sol High와 File Search로 생성한다. 원자료는 [9개 경로](B-source-files.json)를 사용한다. 새 요청은 웹과 같은 라우터·현행판단기준·원자료참조표와 [B 집필 지침](approved-guidance.md)을 읽어 developer 메시지를 조립한다. 제출된 요청과 응답은 시험 당시 내용으로 보관한다.

저장소 루트에서 실행한다. API 요청에는 환경 변수 `OPENAI_API_KEY`가 필요하다.

1. 활성 시험용 인덱스가 없으면 `node artifacts/review/filune-api-ab/run-trial.mjs prepare`로 원자료를 등록한다.
2. 로컬 입력 JSON에 `date`의 `year`·`month`·`day`, `hour`, `minute`, `gender` (`男性` 또는 `女性`), `locationCode`, 새 `directory`를 지정한다. `displayName`과 `expectedDay`는 선택 항목이다. `node artifacts/review/filune-api-ab/prepare-b-run.mjs now <입력-JSON>`으로 계산과 요청을 준비한다.
3. `node artifacts/review/filune-api-ab/run-trial.mjs B <디렉터리> background`로 한 번 제출한다. 조회가 중단되면 같은 명령의 마지막 인자를 `resume`으로 바꿔 기존 응답 ID를 조회한다. 백그라운드 방식은 API 측 응답 저장을 사용한다.
4. `node artifacts/review/filune-api-ab/extract-trial.mjs B <디렉터리>`로 고정 도입부가 붙은 원고와 File Search 결과를 저장한다.

개별 명식 입력, 생성된 원고, 응답, 검색 결과, 벡터 저장소 ID와 개별 시험 기록은 로컬에 보관한다.

## 판단과 집필을 분리한 시험

준비한 별도 작업 폴더에 `node artifacts/review/filune-api-ab/run-trial.mjs B <디렉터리> split`을 실행한다. 판단 단계는 File Search를 사용하고, 집필 단계에는 그 결과와 공통 작성 지침을 전달한다. 이 시험에서는 비교 대상 원고와 승인 발췌를 두 단계의 입력에서 제외한다. 한 시험에서 생성 요청은 최대 두 건이다. 중간에 조회를 멈춘 경우 같은 명령으로 저장된 응답을 이어서 조회한다.

새 판단 응답에는 일곱 장의 근거와 별도로 지정된 규칙 ID별 적용 여부·근거·판단을 기록한다. 필수 기록과 검색 출처를 확인한 후 집필한다. 단일 호출에서도 고객 원고와 규칙별 검토 기록을 다른 필드로 받는다. 원고 검사에는 일곱 장 순서, 가족 소제목, 기간 표기 단위, 지정 명리 용어를 포함한다. 구조 검사만으로 해석과 문장 품질을 통과 처리하지 않는다. 원고 추출에는 기존 `extract-trial.mjs`를 사용한다.

## 판단 결과 대조

- G-15는 `07-사주풀이예시.md` L1180~1194의 辰 세 자리·申 한 자리와 L1804~1809의 午 네 자리를 비교한다. 남은 궁과 십성의 손상, 천간이 얻는 뿌리와 생조, 다른 기운이 들어오는 운의 작용을 구분했는지 본다.
- Z-03은 子丑 합과 丑未 충이 공존하는 입력에서 두 글자 모두 해당 충의 손상이 제외되고 변화가 남는지 확인한다.
- T-09·T-12는 세운에서 대운과의 극을 먼저 평가하는 경우와, 월운에서 대운이 원국에 남긴 변화만 승계하는 경우를 대조한다.
- P-04는 여덟 글자가 모두 같은 음양인 경우와 한 글자라도 다른 경우를 대조한다. 음양의 단순 비율을 성격 근거로 사용했는지 확인한다.
