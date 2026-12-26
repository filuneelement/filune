"""Prepare, submit and resume Korean compatibility polishing with Message Batches."""

import argparse
import codecs
from collections import Counter
from contextlib import contextmanager
from datetime import datetime, timezone
from decimal import Decimal
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import sys
from time import sleep
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener


DEFAULT_SOURCE = (Path(__file__).resolve().parents[1] / 'FILUNE-JUDGMENT-LAB' / 'ko'
                  / 'compatibility' / 'friends' / 'FILUNE_궁합_친구_KO_01-40.md')
MODEL = 'claude-sonnet-5-6'
MAX_TOKENS = 4096
ORIGINAL_PROMPT_PATH = Path(__file__).with_name('polish_prompt_original_ko.md')
REWRITE_PROMPT_PATH = Path(__file__).with_name('rewrite_prompt_ko.md')
STYLE_SAMPLE_NAME = 'FILUNE_궁합_친구_KO_윤문_샘플_01-01_01-02.md'
STYLE_TRIAL_PAIRS = ('01-01', '01-03', '01-04')
STYLE_GUIDANCE = ('첨부된 윤문 참고 원고는 자연스러운 한국어 문체, 문장 호흡, 직접적인 의미 전달 방식의 기준이다. '
                  '참고 원고의 명리 해석이나 관계 내용은 가져오지 않는다. '
                  '대상 원고의 의미를 유지하면서 참고 원고와 비슷한 수준의 자연스러운 한국어로 윤문한다. '
                  '문법적으로 성립하더라도 명사화, 불필요한 간접 표현, 어색한 어휘 조합이 남아 있다면 자연스럽게 개선한다.')
TARGET_LABEL = '윤문 대상 원고 (고정 도입부와 마무리 제외)\n\n'
REWRITE_TARGET_LABEL = '대상 원고 (고정 도입부와 마무리 제외)\n\n'
FRIENDS_OPENING = ('함께할 때 느끼는 편안함, 그리고 가까워질수록 알게 되는 서로의 모습.\n\n'
                   '루네가 전하는 두 사람의 이야기야.')
FRIENDS_CLOSING = '루네가 전하는 두 사람의 이야기였어.'
FIXED_OPENINGS = (
    FRIENDS_OPENING,
    '서로에게 마음이 움직이는 이유, 그리고 가까워질수록 발견하게 되는 서로의 모습.\n\n루네가 전하는 두 사람의 이야기야.',
    '# FILUNE · 두 사람의 직장동료 궁합\n\n두 사람은 함께 일할 때 어떤 힘을 발휘하고, 서로에게 어떤 영향을 줄까?\n\n루네가 전하는 두 사람의 이야기야.',
)
APPROVED_PROFILE_SHA256 = '73c5e61e6c261722179cf2f59fa53b6482a6c043a4cd62859647b03d534614c1'
REWRITE_PROFILE_SHA256 = '92fd9f9e7e45fa19a6b29713017c0818de344e161a084edc790cf9603a5bc8a5'
BATCH_ENDPOINT = 'https://api.anthropic.com/v1/messages/batches'
BATCH_ID = re.compile(r'msgbatch_[A-Za-z0-9]+')
MAX_BATCH_BYTES = 250_000_000
MAX_BATCH_REQUESTS = 100_000
# Batch USD per million tokens. The script does not request prompt caching.
RATES = {'input_tokens': '1', 'output_tokens': '5', 'cache_read_input_tokens': '0.05',
         'cache_creation_5m_input_tokens': '1.25', 'cache_creation_1h_input_tokens': '2'}

# The trial source's 교정 범위 and 관리 규약, its Korean polishing sample, and
# the archived common writing guide's Korean tone rules inform this prompt.
SYSTEM_PROMPT = '''FILUNE에서 루네가 전하는 한국어 궁합 원고 한 편을 문체만 윤문해.
친근하고 차분한 반말을 써. 어색하거나 번역투인 어휘·조사, 문장 연결, 반복되는 종결어미를 문맥에 맞게 다듬어. 자연스러운 일상어를 쓰고 고객용 소제목은 의미를 살려 다듬어도 돼. 직접 지시하는 조언은 ‘~하면 좋겠어’, ‘~해 보는 것도 좋아’처럼 부드럽게 권하는 표현으로 바꿔.
기존 통변의 의미와 판단, 두 사람의 성향과 역할·영향의 방향, 장단점, 서술의 강도, 구체적인 사례와 조언을 그대로 살려. 판단이나 사례를 추가·삭제·요약하지 마. 같은 일주는 원고의 대칭 서술을 유지해. 명리 판단을 새로 하지 마.
첫 줄의 조합 번호와 두 일주명, Markdown 장의 번호·제목·순서, 공통 도입부와 마무리 문구를 원문과 똑같이 유지해. 문단을 합치거나 나누거나 옮기지 말고 소제목의 굵은 표시를 유지해. {{A}}, {{B}}는 같은 문단 안에서 같은 등장 순서로 유지하고, 붙어 있는 가변 조사 표기(예: {{A}}(은/는))를 글자 그대로 유지해. 월지 궁합 삽입 표기가 있으면 표기와 위치를 그대로 두고, 없으면 새로 넣지 마. 월지 장은 별도 자료로 2장 뒤에 삽입하므로 원고의 장 번호를 바꾸지 마.
원고 첫 줄부터 마지막 고정 문구까지 고객용 Markdown 원고만 반환해. 서문, 비교표, 교정 이유, 품질 평가, 검토 보고, 관리 정보, 코드 블록을 덧붙이지 마.'''

PAIR = re.compile(
    r'^#{1,4}[ \t]+(?:(?:조합|\d{3,4}[ \t]+—)[ \t]+)?'
    r'(\d{2}-\d{2})[ \t]*(?:[|—·][ \t]*)?([가-힣]{2})(?:\([一-龯]{2}\))?'
    r'[ \t]*×[ \t]*([가-힣]{2})(?:\([一-龯]{2}\))?[ \t]*$',
    re.MULTILINE,
)
PAIR_LIKE = re.compile(r'^#{1,4}[ \t]+(?:(?:조합|\d{3,4}[ \t]+—)[ \t]+)?\d{2}-\d{2}(?=[ \t|·—]|$)', re.MULTILINE)
CHAPTER = re.compile(r'^#{2,4}[ \t]+(\d+)[.．][ \t]*(.+)$', re.MULTILINE)
MONTH = re.compile(r'^.*(?:월지|month[ _-]*(?:branch|pillar)|month[ _-]*insert).*$', re.I | re.M)
NAME = re.compile(r'\{\{[AB]\}\}(?:\([^()\n]+\)|\[[^\[\]\n]+\]|\{[^{}\n]+\})?')
NAME_WITH_SUFFIX = re.compile(NAME.pattern + r'(?:[가-힣]+)?')
RENDER_NAME = re.compile(r'\{\{([AB])\}\}(?:\(([^()]+/[^()]+)\))?')
# Keep these choices in sync with Korean name rendering in src/server/fixedManuscripts.ts.
PARTICLES = {form: tuple(form.split('/')) for form in (
    '은/는', '이/가', '을/를', '과/와', '이라면/라면', '이든/든', '이나/나', '으로서는/로서는',
)}
PARTICLE_SUFFIXES = {f'({form})' for form in PARTICLES}
FIXED_PARTICLES = {choice: f'({form})' for form, choices in PARTICLES.items() for choice in choices}
FIXED_PARTICLES.update({base + suffix: f'(과/와){suffix}' for base in ('과', '와') for suffix in ('의', '는', '도')})
REWRITE_PARTICLE_FIXES = {f'({second}/{first})': f'({form})' for form, (first, second) in PARTICLES.items()}
REWRITE_PARTICLE_FIXES.update(dict.fromkeys(('(도)', '(도/도)', '(도/이도)'), '도'))
UNSUPPORTED_PARTICLES = 'Unsupported name-particle forms: '
INTERNAL = re.compile(r'^\s*(?:```|~~~|\|[ \t]|(?:>[ \t]*)?관리\s*(?:정보|:)|## 고객용 원고)', re.M)
CUSTOMER_START = '<!-- CUSTOMER_START -->'
CUSTOMER_END = '<!-- CUSTOMER_END -->'


def read_source(path):
    data = path.read_bytes()
    encoding = 'utf-16' if data.startswith((codecs.BOM_UTF16_LE, codecs.BOM_UTF16_BE)) else 'utf-8-sig'
    return data.decode(encoding).replace('\r\n', '\n').replace('\r', '\n')


def split_manuscripts(source):
    headings = list(PAIR.finditer(source))
    if not headings or len(headings) != len(PAIR_LIKE.findall(source)):
        raise ValueError('No pair headings found, or a pair title could not be parsed.')
    manuscripts = []
    numbers = set()
    for index, heading in enumerate(headings):
        number = heading[1]
        if number in numbers:
            raise ValueError(f'Duplicate source pair: {number}')
        numbers.add(number)
        end = headings[index + 1].start() if index + 1 < len(headings) else len(source)
        body = source[heading.end():end].strip()
        if CUSTOMER_START in body or CUSTOMER_END in body:
            before, start, remainder = body.partition(CUSTOMER_START)
            body, end_marker, after = remainder.partition(CUSTOMER_END)
            if not start or not end_marker or CUSTOMER_END in before or CUSTOMER_START in body or CUSTOMER_END in after:
                raise ValueError(f'Unpaired customer markers: {number}')
        else:
            body = re.sub(r'^(?:>[ \t]*)?관리\s*정보[ \t]*[:：].*$|^#{2,4}[ \t]+고객용 원고[ \t]*$', '', body, flags=re.M)
        body = re.sub(r'\n[ \t]*---+[ \t]*\s*\Z', '', body.strip()).strip()
        manuscripts.append((number, heading[0].rstrip() + '\n\n' + body))
    return manuscripts


def split_fixed_copy(manuscript):
    title = PAIR.match(manuscript)
    chapter = CHAPTER.search(manuscript)
    closing = re.search(r'\n+' + re.escape(FRIENDS_CLOSING) + r'\Z', manuscript)
    if not title or not chapter or not closing or closing.start() <= chapter.end():
        raise ValueError('Cannot identify the fixed opening and closing in this manuscript.')
    lead = manuscript[title.end():chapter.start()]
    # Keep the pairing-specific bold subtitle in lovers' requests.
    fixed = next((opening for opening in FIXED_OPENINGS if lead.rstrip().endswith('\n\n' + opening)), None)
    if fixed is None:
        raise ValueError('The source manuscript does not contain the expected fixed opening and closing.')
    preface = lead[:lead.rfind(fixed)].rstrip()
    opening = lead[len(preface):]
    editable = title[0] + preface + '\n\n' + manuscript[chapter.start():closing.start()]
    return editable, opening, closing[0]


def restore_fixed_copy(source, answer):
    original_editable, opening, closing = split_fixed_copy(source)
    title = PAIR.match(answer)
    chapter = CHAPTER.search(answer)
    if not title or not chapter:
        raise ValueError('Returned copy needs a pair title and the first chapter for restoration.')
    preface = answer[title.end():chapter.start()].strip().removesuffix(opening.strip()).strip()
    has_subtitle = bool(original_editable[PAIR.match(original_editable).end():CHAPTER.search(original_editable).start()].strip())
    if (has_subtitle and not re.fullmatch(r'\*\*[^\n]+\*\*', preface)) or (not has_subtitle and preface):
        raise ValueError('Returned copy includes an unexpected opening before the first chapter.')
    editable = answer[chapter.start():]
    editable = re.sub(r'\n+' + re.escape(FRIENDS_CLOSING) + r'\Z', '', editable)
    fixed_phrases = [phrase.strip() for phrase in opening.split('\n\n') if phrase.strip()]
    if any(phrase in editable for phrase in [*fixed_phrases, closing.strip()]):
        raise ValueError('Returned copy includes a fixed phrase that was reserved for restoration.')
    subtitle = '\n\n' + preface if preface else ''
    return answer[:title.end()] + subtitle + opening + editable + closing


def normalize_name_particles(text, *, fix_notation=False):
    def normalize(match):
        token = match[0]
        name, suffix = token[:5], token[5:]
        if fix_notation and suffix.startswith('('):
            notation, closing, remainder = suffix.partition(')')
            replacement = REWRITE_PARTICLE_FIXES.get(notation + closing)
            if replacement is not None:
                return name + replacement + remainder
        return name + FIXED_PARTICLES.get(suffix, suffix)

    return NAME_WITH_SUFFIX.sub(normalize, text)


def unsupported_name_particles(text):
    return [match for match in NAME.finditer(text)
            if len(match[0]) > 5 and match[0][5:] not in PARTICLE_SUFFIXES]


def render_names(text, names):
    def replace(match):
        person, form = match.groups()
        name = names[0 if person == 'A' else 1]
        if form not in PARTICLES:
            return name + match[0][5:]
        last = ord(name[-1])
        final_consonant = (last - 0xAC00) % 28 if 0xAC00 <= last <= 0xD7A3 else 0
        use_consonant = final_consonant != 0 and not (form == '으로서는/로서는' and final_consonant == 8)
        return name + PARTICLES[form][0 if use_consonant else 1]

    return RENDER_NAME.sub(replace, text)


def structure(text, *, allow_paragraph_reflow=False):
    chapters = list(CHAPTER.finditer(text))
    headings = [chapter[0] for chapter in chapters]
    if not chapters or [int(chapter[1]) for chapter in chapters] != list(range(1, len(chapters) + 1)):
        raise ValueError('Missing or out-of-order chapter headings.')
    boundaries = [chapter.start() for chapter in chapters] + [len(text)]
    sections = [text[:boundaries[0]]] + [text[chapter.end():end] for chapter, end in zip(chapters, boundaries[1:])]
    blocks = [re.split(r'\n[ \t]*\n+', section.strip()) for section in sections]
    if any(not all(section) for section in blocks):
        raise ValueError('Empty chapter.')
    signature = {
        'chapter headings': headings,
        'fixed closing': blocks[-1][-1],
        'Markdown headings': re.findall(r'^#{1,6}[ \t]+.+$', text, re.M),
    }
    if allow_paragraph_reflow:
        signature.update({
            'pair title and fixed opening': re.sub(r'[ \t]*(?:\n[ \t]*)+', ' ', sections[0].strip()),
            'name variables and particles': Counter(NAME.findall(text)),
            # Preserve the chapter and whether the marker is at its beginning or end.
            'month insertion markers': [
                [(marker[0], bool(section[:marker.start()].strip()), bool(section[marker.end():].strip()))
                 for marker in MONTH.finditer(section)] for section in sections
            ],
        })
    else:
        signature.update({
            'pair title and fixed opening': blocks[0],
            'paragraph and subtitle layout': [[block.startswith('**') and block.endswith('**') for block in section] for section in blocks],
            'name variables and particles': [[NAME.findall(block) for block in section] for section in blocks],
            'month insertion markers': [[MONTH.findall(block) for block in section] for section in blocks],
        })
    return signature


def validation_errors(source, answer, *, allow_paragraph_reflow=False, approved=False):
    issues = []
    source_pairs = PAIR.findall(source)
    if PAIR.findall(answer) != source_pairs or len(PAIR_LIKE.findall(answer)) != 1:
        issues.append('Pair number, day pillars or number of manuscripts changed.')
    if INTERNAL.search(answer):
        issues.append('Unexpected management text, table or code fence.')
    unprotected = NAME.sub('', MONTH.sub('', answer))
    if re.search(r'\{\{|\}\}|\{\s*[AB]\s*\}|<!--|-->', unprotected):
        issues.append('Malformed name variable or unexpected markup.')
    try:
        original = structure(source, allow_paragraph_reflow=allow_paragraph_reflow)
        polished = structure(answer, allow_paragraph_reflow=allow_paragraph_reflow)
        if approved:
            for text, signature in ((source, original), (answer, polished)):
                _, opening, closing = split_fixed_copy(text)
                signature['pair title and fixed opening'] = (PAIR.match(text)[0], opening)
                signature['fixed closing'] = closing
                signature['name variables and particles'] = {name[:5] for name in NAME.findall(text)}
            unsupported = sorted({match[0] for match in unsupported_name_particles(answer)})
            if unsupported:
                issues.append(UNSUPPORTED_PARTICLES + ', '.join(unsupported))
            for names in (('지훈', '민아'), ('민아', '지훈')):
                rendered = render_names(answer, names)
                expected_names = [name for token, name in zip(('{{A}}', '{{B}}'), names) if token in answer]
                if any(token in rendered for token in ('{{A}}', '{{B}}')) or any(name not in rendered for name in expected_names):
                    issues.append('A name variable was not rendered.')
                    break
    except ValueError as error:
        return issues + [str(error)]
    if allow_paragraph_reflow and not approved:
        closing = original['fixed closing']
        if re.search(r'(?<!\S)' + re.escape(closing) + r'\Z', answer.rstrip()):
            polished['fixed closing'] = closing
    return issues + [f'Changed {part}.' for part in original if original[part] != polished[part]]


def request_for(number, manuscript, *, original_prompt=None, style_reference=None, rewrite=False):
    params = {'model': MODEL, 'max_tokens': MAX_TOKENS, 'output_config': {'effort': 'low'},
              'system': SYSTEM_PROMPT,
              'messages': [{'role': 'user', 'content': manuscript}]}
    if original_prompt is not None:
        params.update(max_tokens=8192, output_config={'effort': 'medium'},
                      thinking={'type': 'adaptive'}, system=original_prompt)
    if style_reference is not None:
        editable, _, _ = split_fixed_copy(manuscript)
        guidance = [] if rewrite else [{'type': 'text', 'text': STYLE_GUIDANCE}]
        params['messages'][0]['content'] = guidance + [
            {'type': 'text', 'text': '문체 참고 원고\n\n' + style_reference},
            {'type': 'text', 'text': (REWRITE_TARGET_LABEL if rewrite else TARGET_LABEL) + editable},
        ]
    return identify_request(number, params)


def identify_request(number, params):
    digest = sha256(json.dumps(params, sort_keys=True).encode()).hexdigest()[:32]
    return {'custom_id': f'ko-{number}-{digest}', 'params': params}


def approved_profile_hash(request):
    params = request['params']
    content = params['messages'][0]['content']
    profile = {key: value for key, value in params.items() if key != 'messages'}
    profile['style_instruction'] = content[0]['text']
    profile['style_reference'] = content[1]['text']
    return sha256(encode_json(profile).encode('utf-8')).hexdigest()


def rewrite_profile_hash(request):
    params = request['params']
    profile = {key: value for key, value in params.items() if key != 'messages'}
    profile['fixed_blocks'] = [block['text'] for block in params['messages'][0]['content'][:-1]]
    return sha256((json.dumps(profile, ensure_ascii=False, indent=2, sort_keys=True) + '\n').encode('utf-8')).hexdigest()


def encode_json(data):
    return json.dumps(data, ensure_ascii=False, indent=2) + '\n'


def write_atomic(path, content):
    temporary = path.with_suffix(path.suffix + '.tmp')
    temporary.write_text(content, encoding='utf-8', newline='\n')
    temporary.replace(path)


def read_json(path):
    return json.loads(path.read_text(encoding='utf-8'))


def cost(usage):
    return sum(Decimal(rate) * usage.get(key, 0) for key, rate in RATES.items()) / 1_000_000


def estimate(requests, *, target_labels=(TARGET_LABEL, REWRITE_TARGET_LABEL)):
    # Offline scenarios, not an Anthropic token count. Thinking is part of output.
    def tokens(text, upper):
        hangul = len(re.findall('[가-힣]', text))
        return round(hangul * (1.35 if upper else 0.75) + (len(text) - hangul) * (0.65 if upper else 0.35))

    params = [request['params'] for request in requests]
    scenarios = {}
    for name, upper in [('low', False), ('high', True), ('at_output_limits', True)]:
        input_tokens = 0
        output_tokens = 0
        for request in params:
            content = request['messages'][0]['content']
            if isinstance(content, list):
                input_text = '\n\n'.join(block['text'] for block in content)
                manuscript = content[-1]['text']
                for label in target_labels:
                    manuscript = manuscript.removeprefix(label)
            else:
                input_text = manuscript = content
            input_tokens += tokens(request['system'] + input_text, upper) + 40
            low_thinking, high_thinking = (400, 1500) if request['output_config']['effort'] == 'medium' else (100, 400)
            thinking = high_thinking if upper else low_thinking
            output_limit = request['max_tokens']
            output_tokens += output_limit if name == 'at_output_limits' else min(output_limit, tokens(manuscript, upper) + thinking)
        usage = {
            'input_tokens': input_tokens,
            'output_tokens': output_tokens,
        }
        scenarios[name] = {**usage, 'cost_usd': str(cost(usage))}
    return scenarios


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def api(suffix='', payload=None):
    key = os.getenv('ANTHROPIC_API_KEY')
    if not key or not key.strip():
        raise ValueError('ANTHROPIC_API_KEY is missing from the environment.')
    headers = {'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json'}
    data = encode_json(payload).encode('utf-8') if payload is not None else None
    request = Request(BATCH_ENDPOINT + suffix, data=data, headers=headers)
    with build_opener(NoRedirect).open(request, timeout=90) as response:
        return response.read().decode('utf-8')


@contextmanager
def job_lock(path):
    # The OS releases this lock even when the process is interrupted or killed.
    with path.open('a+b') as lock:
        try:
            if os.name == 'nt':
                import msvcrt
                msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(lock.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError as error:
            raise ValueError(f'Another run is using {path.parent}.') from error
        yield


def message_usage(message):
    usage = Counter({key: message['usage'].get(key) or 0 for key in ['input_tokens', 'output_tokens', 'cache_read_input_tokens']})
    cache_creation = message['usage'].get('cache_creation') or {}
    usage['cache_creation_1h_input_tokens'] = cache_creation.get('ephemeral_1h_input_tokens') or 0
    usage['cache_creation_5m_input_tokens'] = ((message['usage'].get('cache_creation_input_tokens') or 0)
                                               - usage['cache_creation_1h_input_tokens'])
    return usage


def response_body(message):
    return ''.join(block['text'] for block in message.get('content') or [] if block['type'] == 'text')


def check_result(source, rows, *, allow_paragraph_reflow=False, restore_fixed=False, approved=False, rewrite=False):
    if not rows:
        return {'status': 'missing'}, None, Counter()
    if len(rows) > 1:
        # A repeated JSONL line is not another billed message.
        distinct = {row['result']['message'].get('id') or json.dumps(row, sort_keys=True): row['result']['message']
                    for row in rows if row['result']['type'] == 'succeeded'}
        usage = sum((message_usage(message) for message in distinct.values()), Counter())
        return {'status': 'duplicate', 'usage': dict(usage), 'cost_usd': str(cost(usage))}, None, usage
    result = rows[0]['result']
    if result['type'] != 'succeeded':
        return {'status': result['type'], 'error_type': result.get('error', {}).get('error', {}).get('type')}, None, Counter()
    message = result['message']
    stop_reason = message.get('stop_reason')
    usage = message_usage(message)
    report = {'stop_reason': stop_reason, 'usage': dict(usage), 'cost_usd': str(cost(usage))}
    answer = response_body(message).strip()
    if restore_fixed:
        report['name_and_particle_usage'] = {
            'source': dict(Counter(NAME_WITH_SUFFIX.findall(source))),
            'response': dict(Counter(NAME_WITH_SUFFIX.findall(answer))),
        }
    if stop_reason != 'end_turn':
        report['status'] = 'truncated' if stop_reason == 'max_tokens' else 'incomplete'
        return report, None, usage
    blocks = message.get('content') or []
    if restore_fixed:
        try:
            answer = restore_fixed_copy(source, answer)
        except ValueError as error:
            report.update(status='invalid', issues=[str(error)])
            return report, None, usage
    if approved:
        answer = normalize_name_particles(answer, fix_notation=rewrite)
        report['name_and_particle_usage']['restored'] = dict(Counter(NAME_WITH_SUFFIX.findall(answer)))
        report['meaning_review_required'] = True
    issues = validation_errors(source, answer, allow_paragraph_reflow=allow_paragraph_reflow, approved=approved)
    if any(block['type'] not in ('text', 'thinking', 'redacted_thinking') for block in blocks):
        issues.append('Unexpected response content block.')
    report['status'] = 'invalid' if issues else 'validated'
    if rewrite and approved:
        particle_review = [
            {'line': number, 'form': match[0], 'context': line[max(0, match.start() - 65):match.end() + 85]}
            for number, line in enumerate(answer.split('\n'), 1)
            for match in unsupported_name_particles(line)
        ] if issues else []
        if particle_review:
            report['name_particle_review'] = particle_review
            if len(issues) == 1 and issues[0].startswith(UNSUPPORTED_PARTICLES):
                report['status'] = 'particle_review'
    if issues:
        report['issues'] = issues
    return report, answer if restore_fixed or not issues else None, usage


def result_rows(text):
    for line in text.splitlines():
        if line.strip():
            yield json.loads(line)


def batch_status(batch_id, workdir):
    path = workdir / f'{batch_id}.batch.json'
    if path.exists():
        return read_json(path)
    reply = json.loads(api(f'/{batch_id}'))
    if reply['processing_status'] == 'ended':
        write_atomic(path, encode_json(reply))
    return reply


def reuse_archived_batches(pilot_dir, workdir, batches, request_ids):
    if not pilot_dir or not (pilot_dir / 'ledger.json').exists():
        return False
    registered = {batch['batch_id'] for batch in batches}
    reused = False
    for batch in read_json(pilot_dir / 'ledger.json')['batches']:
        batch_id = batch['batch_id']
        archive = pilot_dir / f'{batch_id}.jsonl'
        if batch_id in registered or not request_ids.intersection(batch['request_ids']) or not archive.exists():
            continue
        results = archive.read_text(encoding='utf-8')
        if Counter(row['custom_id'] for row in result_rows(results)) != Counter(batch['request_ids']):
            raise ValueError(f'Cannot reuse the incomplete pilot archive for {batch_id}.')
        write_atomic(workdir / archive.name, results)
        metadata = pilot_dir / f'{batch_id}.batch.json'
        if metadata.exists():
            write_atomic(workdir / metadata.name, metadata.read_text(encoding='utf-8'))
        batches.append({**batch, 'reused': True})
        registered.add(batch_id)
        reused = True
    return reused


def collect(requests, batches, workdir, *, allow_paragraph_reflow=False, original_manuscripts=None, approved=False,
            rewrite=False, inspect_result=None):
    outcomes = {request['custom_id']: {'status': 'not_submitted', 'attempts': []} for request in requests}
    answers = {}
    total = Counter()
    sources = original_manuscripts or {request['custom_id']: request['params']['messages'][0]['content'] for request in requests}
    unexpected_ids = {}
    for batch in batches:
        relevant = [custom_id for custom_id in batch['request_ids'] if custom_id in sources]
        if not relevant:
            continue
        batch_id = batch['batch_id']
        result_path = workdir / f'{batch_id}.jsonl'
        rows = {}
        if result_path.exists():
            for row in result_rows(result_path.read_text(encoding='utf-8')):
                rows.setdefault(row['custom_id'], []).append(row)
            extra = sorted(set(rows) - set(batch['request_ids']))
            if extra:
                unexpected_ids[batch_id] = extra
        for custom_id in relevant:
            outcome = outcomes[custom_id]
            if result_path.exists():
                matching_rows = rows.get(custom_id, [])
                if inspect_result is None:
                    attempt, answer, usage = check_result(sources[custom_id], matching_rows,
                                                          allow_paragraph_reflow=allow_paragraph_reflow,
                                                          restore_fixed=original_manuscripts is not None,
                                                          approved=approved, rewrite=rewrite)
                else:
                    attempt, answer, usage = inspect_result(custom_id, batch_id, matching_rows)
                total.update(usage)
                if original_manuscripts is not None and len(matching_rows) == 1 and matching_rows[0]['result']['type'] == 'succeeded':
                    pair = custom_id[3:8]
                    body_path = workdir / f'{batch_id}.{pair}.body.md'
                    write_atomic(body_path, response_body(matching_rows[0]['result']['message']))
                    attempt['response_file'] = body_path.name
                    if answer is not None:
                        restored_path = workdir / f'{batch_id}.{pair}.restored.md'
                        if attempt['status'] == 'particle_review' and restored_path.exists():
                            # A later collection can reuse a local correction without resending the request.
                            reviewed = read_source(restored_path)
                            if reviewed != answer:
                                reviewed_issues = validation_errors(sources[custom_id], reviewed,
                                                                   allow_paragraph_reflow=allow_paragraph_reflow,
                                                                   approved=approved)
                                if not reviewed_issues:
                                    answer = reviewed
                                    attempt['status'] = 'validated'
                                    attempt['name_particle_review_resolved'] = True
                                    attempt.pop('issues')
                                    attempt['name_and_particle_usage']['restored'] = dict(
                                        Counter(NAME_WITH_SUFFIX.findall(reviewed)))
                                else:
                                    attempt['local_restoration_issues'] = reviewed_issues
                        else:
                            write_atomic(restored_path, answer)
                        attempt['restored_file'] = restored_path.name
                if attempt['status'] == 'validated':
                    answers[custom_id] = answer
            else:
                attempt = {'status': 'awaiting_results'}
            outcome['attempts'].append({'batch_id': batch_id, **attempt})
            outcome['status'] = 'validated' if custom_id in answers else attempt['status']
    return outcomes, answers, total, unexpected_ids


def fetch_results(batch, workdir):
    batch_id = batch['batch_id']
    result_path = workdir / f'{batch_id}.jsonl'
    if result_path.exists():
        return
    while True:
        reply = batch_status(batch_id, workdir)
        status = reply['processing_status']
        print(f'{batch_id}: {status}', flush=True)
        if status == 'ended':
            results = api(f'/{batch_id}/results')
            for row in result_rows(results):
                if 'custom_id' not in row or 'result' not in row:
                    raise ValueError('Invalid Anthropic result row. Resume to download it again.')
            write_atomic(result_path, results)
            return
        if status not in ('in_progress', 'canceling'):
            raise ValueError(f'Unexpected batch status: {status}')
        sleep(30)


def run_live(args, requests, workdir, prefix, source_count, *, allow_paragraph_reflow=False,
             original_manuscripts=None, approved=False, pilot_dir=None, inspect_result=None, verify_complete=None,
             retry_only=False, local_only=False, format_output=None):
    ledger_path = workdir / 'ledger.json'
    ledger = read_json(ledger_path) if ledger_path.exists() else {'pending': None, 'batches': []}
    pending = ledger['pending']
    batches = ledger['batches']
    request_ids = {request['custom_id'] for request in requests}
    if reuse_archived_batches(pilot_dir, workdir, batches, request_ids):
        write_atomic(ledger_path, encode_json(ledger))
    if getattr(args, 'clear_pending', False):
        if not pending:
            raise ValueError('No unconfirmed submission is recorded.')
        ledger['pending'] = None
        write_atomic(ledger_path, encode_json(ledger))
        print('Cleared the unconfirmed attempt. Registered batches were kept.')
        return 0
    if getattr(args, 'status', False):
        relevant = [batch for batch in batches if request_ids.intersection(batch['request_ids'])]
        if pending:
            print(f"Unconfirmed submission at {pending['submitted_at_utc']}: {len(pending['request_ids'])} requests.")
        for batch in relevant:
            reply = batch_status(batch['batch_id'], workdir)
            print(f"{batch['batch_id']}: {reply['processing_status']} {reply['request_counts']}")
        if not relevant and not pending:
            print('No submitted batches for this selection.')
        return 0
    if args.recover_batch_id:
        if not pending or not BATCH_ID.fullmatch(args.recover_batch_id):
            raise ValueError('Recovery requires a pending submission and a valid Anthropic batch ID.')
        if any(batch['batch_id'] == args.recover_batch_id for batch in batches):
            raise ValueError('This batch ID is already registered.')
        reply = batch_status(args.recover_batch_id, workdir)
        if sum(reply['request_counts'].values()) != len(pending['request_ids']):
            raise ValueError('The recovered batch request count differs from the pending submission.')
        recovered = {**pending, 'batch_id': args.recover_batch_id}
        fetch_results(recovered, workdir)
        results = (workdir / f'{args.recover_batch_id}.jsonl').read_text(encoding='utf-8')
        if Counter(row['custom_id'] for row in result_rows(results)) != Counter(pending['request_ids']):
            raise ValueError('The recovered batch request IDs differ from the pending submission.')
        batches.append(recovered)
        ledger['pending'] = None
        write_atomic(ledger_path, encode_json(ledger))
    elif pending and args.submit:
        raise ValueError('A submission has an unknown outcome. Check Anthropic for the batch ID, then use --recover-batch-id.')

    detach = getattr(args, 'detach', False)
    for batch in batches:
        if not detach and not local_only and request_ids.intersection(batch['request_ids']):
            fetch_results(batch, workdir)
    outcomes, answers, total, unexpected = collect(requests, batches, workdir,
                                                   allow_paragraph_reflow=allow_paragraph_reflow,
                                                   original_manuscripts=original_manuscripts, approved=approved,
                                                   rewrite=args.rewrite, inspect_result=inspect_result)
    if args.submit:
        eligible = set() if retry_only else {'not_submitted'}
        if args.retry_failed:
            eligible.update(('errored', 'canceled', 'expired', 'truncated', 'incomplete', 'invalid'))
            if retry_only:
                eligible.update(('missing', 'duplicate'))
        candidates = [request for request in requests if outcomes[request['custom_id']]['status'] in eligible]
        if candidates:
            payload = {'requests': candidates}
            if len(candidates) > MAX_BATCH_REQUESTS or len(encode_json(payload).encode('utf-8')) > MAX_BATCH_BYTES:
                raise ValueError('The requests exceed the batch size limit. Use the existing source volumes separately.')
            if not os.getenv('ANTHROPIC_API_KEY', '').strip():
                raise ValueError('ANTHROPIC_API_KEY is missing from the environment.')
            pending = {'request_ids': [request['custom_id'] for request in candidates],
                       'submitted_at_utc': datetime.now(timezone.utc).isoformat()}
            ledger['pending'] = pending
            write_atomic(ledger_path, encode_json(ledger))
            try:
                reply = json.loads(api(payload=payload))
            except HTTPError as error:
                if error.code in (400, 401, 403, 404, 413, 422, 429):
                    ledger['pending'] = None
                    write_atomic(ledger_path, encode_json(ledger))
                raise
            if not BATCH_ID.fullmatch(reply.get('id', '')):
                raise ValueError('Anthropic did not return a usable batch ID. The pending submission was saved.')
            batch = {**pending, 'batch_id': reply['id']}
            batches.append(batch)
            ledger['pending'] = None
            write_atomic(ledger_path, encode_json(ledger))
            print(f"Saved batch ID {batch['batch_id']} to {ledger_path}", flush=True)
            if detach:
                return 0
            fetch_results(batch, workdir)
            outcomes, answers, total, unexpected = collect(requests, batches, workdir,
                                                           allow_paragraph_reflow=allow_paragraph_reflow,
                                                           original_manuscripts=original_manuscripts, approved=approved,
                                                           rewrite=args.rewrite, inspect_result=inspect_result)
    if detach and any(item['status'] == 'awaiting_results' for item in outcomes.values()):
        print('Selected requests are already submitted. Use --status or --resume.')
        return 0

    ordered = [answers[request['custom_id']] for request in requests if request['custom_id'] in answers]
    complete = len(ordered) == len(requests) and not unexpected
    report = {'model': MODEL, 'requested': len(requests), 'validated': len(ordered),
              'usage': dict(total), 'cost_usd': str(cost(total)), 'unexpected_ids': unexpected,
              'manuscripts': [{'custom_id': custom_id, **outcome} for custom_id, outcome in outcomes.items()]}
    if args.rewrite:
        review_count = sum(outcome['status'] == 'particle_review' for outcome in outcomes.values())
        report['particle_review'] = review_count
        if review_count:
            print(f'{review_count} manuscripts require local name-particle review. See name_particle_review in the usage report.')
    if complete:
        if verify_complete is not None:
            verify_complete(ordered)
        report['projected_source_cost_usd'] = str(cost(total) * source_count / len(requests))
    if ordered:
        suffix = 'polished' if complete else 'validated-partial'
        output = prefix.with_suffix(f'.{suffix}.md')
        text = format_output(ordered, complete) if format_output else '\n\n---\n\n'.join(ordered) + '\n'
        write_atomic(output, text)
        print(output)
    report_path = prefix.with_suffix('.usage.json')
    write_atomic(report_path, encode_json(report))
    print(f'{len(ordered)}/{len(requests)} validated, ${cost(total)}. {report_path}')
    return 0 if complete else 1


def rewrite_month_branches(args, source):
    import month_branch_polish as month

    document = month.split_document(read_source(source), str(source))
    sample_file = DEFAULT_SOURCE.with_name(STYLE_SAMPLE_NAME)
    sample = dict(split_manuscripts(read_source(sample_file)))['01-02']
    prompt = REWRITE_PROMPT_PATH.read_text(encoding='utf-8').removesuffix('\n')
    baseline = request_for('01-02', sample, original_prompt=prompt, style_reference=sample, rewrite=True)
    if rewrite_profile_hash(baseline) != REWRITE_PROFILE_SHA256:
        raise ValueError('The approved rewrite settings or reference have changed.')
    editable_sample, _, _ = split_fixed_copy(sample)
    style = '\n\n'.join(block for block in editable_sample.split('\n\n')
                        if not block.startswith(('#', '**')) and not NAME.search(block) and not MONTH.search(block))
    if not style:
        raise ValueError('The approved reference has no plain paragraphs for month-branch style.')
    base = baseline['params']
    system = f'{base["system"]}\n\n월지 삽입 원고 지침\n{month.GUIDANCE}'
    requests = []
    by_id = {}
    for manuscript in document.manuscripts:
        content = [
            {'type': 'text', 'text': f'대상 관계: {document.label}\n\n문체 참고 문단\n\n{style}'},
            {'type': 'text', 'text': month.TARGET_LABEL + manuscript.body},
        ]
        request = identify_request(manuscript.key, {**base, 'system': system,
                                                   'messages': [{'role': 'user', 'content': content}]})
        requests.append(request)
        by_id[request['custom_id']] = manuscript

    def inspect(custom_id, _batch_id, rows):
        if len(rows) != 1 or rows[0]['result']['type'] != 'succeeded':
            return check_result('', rows)
        message = rows[0]['result']['message']
        usage = message_usage(message)
        stop = message.get('stop_reason')
        report = {'stop_reason': stop, 'usage': dict(usage), 'cost_usd': str(cost(usage))}
        if stop != 'end_turn':
            return {**report, 'status': 'truncated' if stop == 'max_tokens' else 'incomplete'}, None, usage
        body = response_body(message).replace('\r\n', '\n').replace('\r', '\n').strip()
        issues = month.body_issues(body)
        if any(block['type'] not in ('text', 'thinking', 'redacted_thinking') for block in message.get('content') or []):
            issues.append('Unexpected response content block.')
        if issues:
            return {**report, 'status': 'invalid', 'issues': issues}, None, usage
        return {**report, 'status': 'validated', 'meaning_review_required': True}, by_id[custom_id].render(body), usage

    default_workdir = source.parent / '.polish-batch.private.d' / 'month-branches-rewrite'
    workdir = (args.work_dir or default_workdir).resolve()
    if workdir in {default_workdir.parent, *(default_workdir.parent / name for name in
                                          ('rewrite', 'approved', 'original-prompt', 'style-reference', 'rewrite-trial'))}:
        raise ValueError('Choose a separate work directory for the month-branch rewrite.')
    workdir.mkdir(parents=True, exist_ok=True)
    revision = sha256(' '.join(by_id).encode()).hexdigest()[:12]
    prefix = workdir / f'{source.stem.replace(".", "_")}-{len(requests)}-{revision}'
    payload = encode_json({'requests': requests})
    request_path = prefix.with_suffix('.requests.json')
    if len(payload.encode('utf-8')) > MAX_BATCH_BYTES or len(requests) > MAX_BATCH_REQUESTS:
        raise ValueError('The requests exceed the Batch payload limit.')
    is_live = args.submit or args.resume or args.status or args.clear_pending or args.recover_batch_id
    with job_lock(workdir / 'run.lock'):
        if not is_live or args.submit:
            write_atomic(request_path, payload)
        if is_live:
            originals = {custom_id: copy.body for custom_id, copy in by_id.items()}
            return run_live(args, requests, workdir, prefix, len(requests), original_manuscripts=originals,
                            inspect_result=inspect, format_output=document.format_output)
        estimate_data = estimate(requests, target_labels=(month.TARGET_LABEL,))
        write_atomic(prefix.with_suffix('.estimate.json'), encode_json(estimate_data))
    print(f'{len(requests)} month-branch manuscripts. {request_path}')
    print(encode_json(estimate_data), end='')
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, default=DEFAULT_SOURCE)
    selection = parser.add_mutually_exclusive_group()
    selection.add_argument('--count', type=int, help='Number of manuscripts from the start of the source.')
    selection.add_argument('--all', action='store_true', help='Process the entire selected source.')
    variant = parser.add_mutually_exclusive_group()
    variant.add_argument('--original-prompt', action='store_true', help='Use the original Claude Code editing guidelines and retest settings.')
    variant.add_argument('--style-reference', action='store_true', help='Use the original prompt and the Claude Code style sample on 01-01, 01-03 and 01-04.')
    variant.add_argument('--approved', action='store_true', help='Use the locked Korean polishing settings for the selected source.')
    variant.add_argument('--rewrite', action='store_true', help='Use the locked single-pass rewriting settings for the selected source.')
    parser.add_argument('--month-branches', action='store_true', help='Use --rewrite --all on a 39-entry Korean month-branch source.')
    parser.add_argument('--work-dir', type=Path, help='Use the same directory when resuming or extending a run.')
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--submit', action='store_true', help='Submit requests after approval and wait for results.')
    mode.add_argument('--resume', action='store_true', help='Retrieve existing results without submitting new requests.')
    mode.add_argument('--status', action='store_true', help='Show current server status without submitting or waiting.')
    mode.add_argument('--recover-batch-id', help='Attach a confirmed Anthropic batch ID to an interrupted submission.')
    mode.add_argument('--clear-pending', action='store_true', help='Clear an unconfirmed submission after verifying that Anthropic did not accept it.')
    mode.add_argument('--render-names', type=Path, help='Print a Korean manuscript with actual names and service-compatible particles without using the API.')
    parser.add_argument('--names', nargs=2, metavar=('A', 'B'), help='Names for --render-names (default: 지훈 민아).')
    parser.add_argument('--detach', action='store_true', help='With --submit, exit after saving the batch ID.')
    parser.add_argument('--retry-failed', action='store_true', help='With --submit, also resend unsuccessful manuscripts.')
    args = parser.parse_args()
    if (args.detach or args.retry_failed) and not args.submit:
        parser.error('--detach and --retry-failed require --submit.')
    if args.names and not args.render_names:
        parser.error('--names requires --render-names.')
    if args.month_branches and (not args.rewrite or not args.all or args.render_names):
        parser.error('--month-branches requires --rewrite --all and a Korean month-branch source.')

    source = args.source.resolve()
    try:
        if args.month_branches:
            return rewrite_month_branches(args, source)
        if args.render_names:
            names = tuple(name.strip() for name in (args.names or ('지훈', '민아')))
            if not all(names):
                raise ValueError('Both names must be nonempty.')
            print(render_names(read_source(args.render_names), names), end='')
            return 0
        locked = args.approved or args.rewrite
        use_reference = args.style_reference or locked
        allow_paragraph_reflow = args.original_prompt or use_reference
        prompt_path = REWRITE_PROMPT_PATH if args.rewrite else ORIGINAL_PROMPT_PATH
        original_prompt = prompt_path.read_text(encoding='utf-8').removesuffix('\n') if allow_paragraph_reflow else None
        manuscripts = split_manuscripts(read_source(source))
        default_count = min(40, len(manuscripts)) if locked else (3 if allow_paragraph_reflow else 10)
        count = len(manuscripts) if args.all else args.count if args.count is not None else default_count
        if not 1 <= count <= len(manuscripts):
            raise ValueError(f'--count must be between 1 and {len(manuscripts)} for this file.')
        selected = manuscripts[:count]
        style_reference = None
        if args.style_reference:
            if count != len(STYLE_TRIAL_PAIRS):
                raise ValueError('--style-reference uses exactly three designated manuscripts.')
            originals = dict(manuscripts)
            selected = [(pair, originals[pair]) for pair in STYLE_TRIAL_PAIRS]
        if use_reference:
            sample_file = DEFAULT_SOURCE.with_name(STYLE_SAMPLE_NAME)
            style_reference = dict(split_manuscripts(read_source(sample_file)))['01-02']
        requests = []
        for number, manuscript in selected:
            issues = validation_errors(manuscript, manuscript, allow_paragraph_reflow=allow_paragraph_reflow, approved=locked)
            if issues:
                raise ValueError(f'Source {number}: {" ".join(issues)}')
            requests.append(request_for(number, manuscript, original_prompt=original_prompt, style_reference=style_reference,
                                        rewrite=args.rewrite))
        if args.approved and approved_profile_hash(requests[0]) != APPROVED_PROFILE_SHA256:
            raise ValueError('The approved prompt, style sample or model settings have changed. No requests were sent.')
        if args.rewrite and rewrite_profile_hash(requests[0]) != REWRITE_PROFILE_SHA256:
            raise ValueError('The rewriting prompt, style sample or model settings have changed. No requests were sent.')
        default_workdir = source.parent / '.polish-batch.private.d'
        pilot_dir = default_workdir / 'style-reference' if args.approved else None
        if args.rewrite:
            pilot_dir = default_workdir / 'rewrite-trial'
        if args.original_prompt:
            default_workdir /= 'original-prompt'
        if args.style_reference:
            default_workdir /= 'style-reference'
        if args.approved:
            default_workdir /= 'approved'
        if args.rewrite:
            default_workdir /= 'rewrite'
        workdir = (args.work_dir or default_workdir).resolve()
        if args.approved and workdir in (pilot_dir, pilot_dir.parent, pilot_dir.parent / 'original-prompt'):
            raise ValueError('Choose a separate work directory for the approved run.')
        if args.rewrite and workdir in (pilot_dir, pilot_dir.parent, *(pilot_dir.parent / name for name in ('approved', 'original-prompt', 'style-reference'))):
            raise ValueError('Choose a separate work directory for the rewriting run.')
        workdir.mkdir(parents=True, exist_ok=True)
        revision = sha256(' '.join(request['custom_id'] for request in requests).encode()).hexdigest()[:12]
        prefix = workdir / f'{source.stem.replace(".", "_")}-{count}-{revision}'
        if args.submit or args.resume or args.recover_batch_id or args.status or args.clear_pending:
            original_manuscripts = None
            if use_reference:
                original_manuscripts = {request['custom_id']: manuscript for request, (_, manuscript) in zip(requests, selected, strict=True)}
            with job_lock(workdir / 'run.lock'):
                return run_live(args, requests, workdir, prefix, len(manuscripts),
                                allow_paragraph_reflow=allow_paragraph_reflow,
                                original_manuscripts=original_manuscripts, approved=locked, pilot_dir=pilot_dir)
        request_path = prefix.with_suffix('.requests.json')
        write_atomic(request_path, encode_json({'requests': requests}))
        print(f'{len(requests)}/{len(manuscripts)} manuscripts. {request_path}')
        print(encode_json(estimate(requests)), end='')
        return 0
    except HTTPError as error:
        print(f'Anthropic HTTP {error.code}. Check the ledger before retrying a submission.', file=sys.stderr)
    except KeyError as error:
        print(f'Missing required manuscript or response field: {error}', file=sys.stderr)
    except (URLError, TimeoutError):
        print('Anthropic connection interrupted. Check the ledger, then use --resume for a saved batch.', file=sys.stderr)
    except (OSError, ValueError) as error:
        print(str(error), file=sys.stderr)
    except KeyboardInterrupt:
        print('Interrupted. Use --resume to retrieve a saved batch.', file=sys.stderr)
    return 1


if __name__ == '__main__':
    sys.exit(main())
