"""Extract editable Korean month chapters and assemble structurally checked results."""

from dataclasses import dataclass
from pathlib import Path
import re
import subprocess


TARGET_LABEL = '윤문 대상 월지 삽입 원고\n\n'
GUIDANCE = '''대상은 두 사람의 일주별 풀이에 끼워 넣는 독립된 월지 궁합 원고의 소제목과 본문이다. 이 원고에는 이름 변수가 없으며 새로 쓰지 않는다. 위의 조합 번호, 이름 변수, 장 구성에 관한 지시는 이 독립 원고에는 적용되지 않는다.
관계 해석과 판단, 장점과 어려움, 감정과 행동을 주고받는 방향, 가능성을 나타내는 말의 강도, 기존 사례와 조언의 의미를 보존한다. 월지 관계를 다시 판정하지 않는다. 일주별 성격이나 고정된 인물 역할을 부여하지 않는다. 사례, 조언 또는 관계 판단을 새로 추가하지 않는다.
대상 관계에 맞는 친근하고 차분한 반말로 다듬는다. 제목과 본문에 있는 번역투, 반복, 어색한 어휘 조합은 자연스럽게 고친다. 첨부된 문체 참고 문단에서는 글의 호흡과 표현 수준만 참고한다.
첫 줄에는 기존 소제목을 다듬어 **굵은 표시**를 유지하고, 한 줄을 비운 뒤 본문만 쓴다. 관리 정보, 매핑표, 조합 ID, 장 제목, 삽입 표시, 도입 인사, 맺음말, 윤문 설명을 넣지 않는다.'''

PAIR = re.compile(r'^# (?P<key>\d{2}-\d{2}) (?P<branches>[가-힣] × [가-힣])$', re.M)
HEADER = re.compile(
    PAIR.pattern.removesuffix('$') + r'\n\n> 관리 정보: (?P<label>친구|연인|직장) '
    r'\| 월지 관계: (?P<relation>[^|\n]+) \| 상태: [^\n]+\n\n'
    r'## 3\. [^\n]+\n\n', re.M)
MAPPING = re.compile(
    r'^\| (\d{2}-\d{2}) \| ([가-힣] × [가-힣]) \| ([^|\n]+) \| (\d{2}-\d{2}|생략) \|$', re.M)
END = re.compile(r'(?:\n\n---)?\n*\Z')
BOLD = re.compile(r'\*\*[^*\n]+\*\*')
EXTRA_MARKUP = re.compile(
    r'^[ \t]*(?:[#>|]|(?:`{3,}|~{3,})|(?:[-*_][ \t]*){3,}$|(?:관리 정보|관리용 매핑표)[ \t:：])', re.M)
EXCLUDED = re.compile(
    r'[{}｛｝]|\[\s*[AB]\s*\]|<!--|-->|MONTH_INSERT|루네가 전하는|월지[ \t]*(?:삽입|관계|조합)|일주|일간|일지|왕지')


@dataclass(frozen=True)
class Manuscript:
    key: str
    header: str
    body: str
    footer: str

    def render(self, body):
        return self.header + body + self.footer


@dataclass(frozen=True)
class Document:
    label: str
    preamble: str
    manuscripts: tuple[Manuscript, ...]

    def format_output(self, ordered, complete):
        output = ''.join(ordered)
        if complete:
            output = self.preamble + output
            verify_service_format(output, f'{self.label} 월지 윤문 결과')
        return output


def body_issues(text):
    subtitle, separator, body = text.partition('\n\n')
    issues = []
    if not BOLD.fullmatch(subtitle) or not separator or not body.strip():
        issues.append('Expected a bold customer subtitle followed by the body.')
    if EXTRA_MARKUP.search(text) or BOLD.search(body) or EXCLUDED.search(text):
        issues.append('Unexpected heading, name variable, day-pillar term or management markup.')
    return issues


def verify_service_format(text, label):
    result = subprocess.run([
        'node', '--input-type=module', '--eval',
        'import {readFileSync} from "node:fs"; '
        'import {parseMonthBranches} from "./scripts/prepare-fixed-manuscripts.mjs"; '
        'parseMonthBranches(readFileSync(0,"utf8"), process.argv[1]);', label,
    ], input=text.encode('utf-8'), cwd=Path(__file__).resolve().parents[1], capture_output=True)
    if result.returncode:
        raise ValueError(result.stderr.decode('utf-8', errors='replace').strip())


def split_document(text, label):
    pairs = list(PAIR.finditer(text))
    if len(pairs) != 39:
        raise ValueError(f'{label}: expected 39 month-branch manuscripts.')
    preamble = text[:pairs[0].start()]
    rows = MAPPING.findall(preamble)
    if len(rows) != 78 or any((relation == '없음') != (target == '생략')
                              for _, _, relation, target in rows):
        raise ValueError(f'{label}: inconsistent month-branch relation and insertion table.')
    mapping = {key: (branches, relation) for key, branches, relation, target in rows if target == key}
    manuscripts = []
    labels = set()
    ends = [pair.start() for pair in pairs[1:]] + [len(text)]
    for pair, end in zip(pairs, ends, strict=True):
        key = pair['key']
        header = HEADER.match(text, pair.start())
        if not header or (header['branches'], header['relation']) != mapping.get(key):
            raise ValueError(f'{label} {key}: unexpected month-branch header or metadata.')
        labels.add(header['label'])
        remainder = text[header.end():end]
        footer = END.search(remainder)
        body = remainder[:footer.start()]
        issues = body_issues(body)
        if issues:
            raise ValueError(f'{label} {key}: {" ".join(issues)}')
        manuscripts.append(Manuscript(key, header[0], body, footer[0]))
    if len(labels) != 1:
        raise ValueError(f'{label}: mixed relationship labels.')
    verify_service_format(text, label)
    return Document(labels.pop(), preamble, tuple(manuscripts))
