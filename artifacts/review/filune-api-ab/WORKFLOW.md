# FILUNE B 통변 시험

한국어 고객용 7장 원고를 GPT-6.2 Sol High와 File Search로 생성한다. 원자료는 [9개 경로](B-source-files.json)를 사용한다. [집필 지침](approved-guidance.md)이 개정되면 [요청 템플릿](B-request.template.json)의 developer 메시지에도 반영한다.

저장소 루트에서 실행한다. API 요청에는 환경 변수 `OPENAI_API_KEY`가 필요하다.

1. 활성 시험용 인덱스가 없으면 `node artifacts/review/filune-api-ab/run-trial.mjs prepare`로 원자료를 등록한다.
2. 로컬 입력 JSON에 `date`의 `year`·`month`·`day`, `hour`, `minute`, `gender` (`男性` 또는 `女性`), `locationCode`, 새 `directory`를 지정한다. `displayName`과 `expectedDay`는 선택 항목이다. `node artifacts/review/filune-api-ab/prepare-b-run.mjs now <입력-JSON>`으로 계산과 요청을 준비한다.
3. `node artifacts/review/filune-api-ab/run-trial.mjs B <디렉터리> background`로 한 번 제출한다. 조회가 중단되면 같은 명령의 마지막 인자를 `resume`으로 바꿔 기존 응답 ID를 조회한다. 백그라운드 방식은 API 측 응답 저장을 사용한다.
4. `node artifacts/review/filune-api-ab/extract-trial.mjs B <디렉터리>`로 고정 도입부가 붙은 원고와 File Search 결과를 저장한다.

개별 명식 입력, 생성된 원고, 응답, 검색 결과, 벡터 저장소 ID와 개별 시험 기록은 로컬에 보관한다.

## 판단과 집필을 분리한 시험

준비한 별도 작업 폴더에 `node artifacts/review/filune-api-ab/run-trial.mjs B <디렉터리> split`을 실행한다. 판단 단계는 File Search를 사용하고, 집필 단계에는 그 결과와 공통 작성 지침을 전달한다. 이 시험에서는 비교 대상 원고와 승인 발췌를 두 단계의 입력에서 제외한다. 한 시험에서 생성 요청은 최대 두 건이다. 중간에 조회를 멈춘 경우 같은 명령으로 저장된 응답을 이어서 조회한다.

스크립트는 일곱 장의 판단이 모두 있는지 확인한 후 집필을 시작한다. 집필이 끝나면 개인화 도입과 일곱 장, 맺음말을 검사하고 본문 글자 수를 출력한다. 구조 검사만으로 해석과 문장 품질을 통과 처리하지 않는다. 원고 추출에는 기존 `extract-trial.mjs`를 사용한다.
