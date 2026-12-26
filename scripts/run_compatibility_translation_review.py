"""Prepare and collect minimal FILUNE translation corrections with Gemini Batch."""

import argparse
from collections import Counter, defaultdict
from contextlib import ExitStack
from dataclasses import dataclass
from datetime import datetime, timezone
from decimal import Decimal
from hashlib import sha256
import json
import os
from pathlib import Path
import re
from subprocess import CalledProcessError
import sys
from time import sleep
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request, build_opener

import month_branch_polish as month
import run_polish_batch as batch
from review_polish_batch import verify_service_format
import run_compatibility_translation_batch as translation


MODEL = 'gemini-3.8-flash'
WORK = translation.ROOT / 'artifacts' / 'compatibility-translation-review.private.d'
MONTH_WORK = translation.ROOT / 'artifacts' / 'compatibility-month-translation-review.private.d'
PROMPT = Path(__file__).with_name('review_compatibility_translation_prompt.md')
MONTH_GUIDANCE = (
    'This is a standalone month-branch insert. Section 0 is the bold customer subtitle, and section 3 '
    'contains the body paragraphs. Review only these sections against the Korean copy. Preserve the '
    'established relationship interpretation and insertion rules. Do not infer Day Pillar traits, '
    'assign fixed roles, or introduce name variables. The fixed chapter title, management table and '
    'metadata are outside the supplied editable text.'
)
BASE = 'https://generativelanguage.googleapis.com'
BATCH_ID = re.compile(r'batches/[A-Za-z0-9_-]+')
FILE_ID = re.compile(r'files/[A-Za-z0-9_.-]+')
SUCCESSFUL_STATES = {'BATCH_STATE_SUCCEEDED', 'BATCH_STATE_PARTIALLY_SUCCEEDED',
                     'JOB_STATE_SUCCEEDED', 'JOB_STATE_PARTIALLY_SUCCEEDED'}
FAILED_STATES = {f'{prefix}_STATE_{state}' for prefix in ('BATCH', 'JOB')
                 for state in ('FAILED', 'CANCELLED', 'EXPIRED')}
ACTIVE_STATES = {f'{prefix}_STATE_{state}' for prefix in ('BATCH', 'JOB')
                 for state in ('PENDING', 'QUEUED', 'RUNNING', 'UPDATING', 'CANCELLING')}
LOCAL_REVIEW_STATES = {'invalid', 'incomplete'}
MAX_BATCH_INPUT = 2_000_000
POLL_SECONDS = 60
OUTPUT_LIMIT = 2048
SCHEMA = {
    'type': 'object',
    'properties': {
        'pair_id': {'type': 'string'},
        'changes': {'type': 'array', 'items': {
            'type': 'object',
            'properties': {'section': {'type': 'integer'}, 'before': {'type': 'string'},
                           'after': {'type': 'string'}},
            'required': ['section', 'before', 'after'],
        }},
    },
    'required': ['pair_id', 'changes'],
}
HANGUL = re.compile(r'[가-힣]')
JAPANESE = translation.JAPANESE_LETTERS
VARIABLE = re.compile(r'\{\{[^{}]*\}\}|[{}]')
TOKEN_WEIGHTS = ((0.65, 0.65, 0.24), (0.85, 0.9, 0.27), (1.1, 1.15, 0.32))


def compact(data):
    return json.dumps(data, ensure_ascii=False, separators=(',', ':'))


def load_comparisons(locale, relation):
    profile = translation.load_profile(locale, relation)
    source_path, sources = translation.load_manuscripts(relation, profile)
    target_path = (translation.LAB / locale / 'compatibility' / relation /
                   f'FILUNE_궁합_{translation.RELATIONS[relation]}_{locale.upper()}_번역완료본.md')
    text = batch.read_source(target_path)
    verify_service_format(text, relation)
    entries = text.strip().split(translation.SEPARATOR)
    if len(entries) != len(sources):
        raise ValueError(f'{target_path}: expected {len(sources)} translated manuscripts.')
    comparisons = {}
    for (key, source), entry in zip(sources.items(), entries, strict=True):
        complete, _, issues = translation.normalize_candidate(entry, source, profile, locale)
        if issues or complete != entry:
            raise ValueError(f'{target_path} {key}: translation structure differs. {issues}')
        headings = list(translation.NUMBERED.finditer(entry))
        target = list(translation.numbered_sections(entry, headings))
        target[-1] = target[-1].removesuffix('\n\n' + profile.closing)
        korean = {index: section.removesuffix(translation.MONTH_INSERT_LINE)
                  for index, section in enumerate(source.sections, 1)}
        translated = dict(enumerate(target, 1))
        if source.preface:
            lead = entry[len(source.title):headings[0].start()].strip()
            translated[0] = lead.removesuffix('\n\n' + profile.opening)
            korean[0] = source.preface
        comparisons[key] = (dict(sorted(korean.items())), dict(sorted(translated.items())))
    return source_path, target_path, comparisons


def load_month_comparisons(locale, relation):
    source_path, source = translation.load_month_source(relation)
    target_path = (translation.LAB / locale / 'compatibility' / relation /
                   f'FILUNE_궁합_{translation.RELATIONS[relation]}_월지_{locale.upper()}_번역완료본.md')
    target = month.split_document(batch.read_source(target_path), str(target_path))
    chapter_title = batch.read_json(translation.MONTH_TITLES)[locale][relation]
    return source_path, target_path, compare_month_documents(source, target, target_path, chapter_title)


def compare_month_documents(source, target, target_path, chapter_title):
    if target.preamble != source.preamble:
        raise ValueError(f'{target_path}: management preamble or insertion map differs from the Korean source.')

    comparisons = {}
    for original, localized in zip(source.manuscripts, target.manuscripts, strict=True):
        if (localized.key != original.key or localized.footer != original.footer or
                localized.header != translation.localized_month_header(original, chapter_title)):
            raise ValueError(f'{target_path} {original.key}: pairing metadata or approved chapter title differs.')
        korean_subtitle, korean_body = original.body.split('\n\n', 1)
        translated_subtitle, translated_body = localized.body.split('\n\n', 1)
        comparisons[original.key] = ({0: korean_subtitle, 3: korean_body},
                                     {0: translated_subtitle, 3: translated_body})
    return comparisons


def make_request(locale, relation, key, comparison, prompt, *, month_branches=False):
    korean, translated = comparison
    text = compact({'pair_id': key, 'target_language': translation.LANGUAGES[locale], 'locale': locale,
                    'relationship': relation, 'korean': korean, 'translation': translated})
    request = {'systemInstruction': {'parts': [{'text': prompt}]},
               'contents': [{'role': 'user', 'parts': [{'text': text}]}],
               'generationConfig': {'responseMimeType': 'application/json', 'responseJsonSchema': SCHEMA,
                                    'thinkingConfig': {'thinkingLevel': 'LOW'}, 'maxOutputTokens': OUTPUT_LIMIT}}
    revision = sha256(compact([MODEL, request]).encode('utf-8')).hexdigest()[:24]
    scope = 'month-' if month_branches else ''
    return {'key': f'{scope}{locale}-{relation}-{key}-{revision}', 'request': request}


def input_estimates(request, overhead):
    text = request['request']['contents'][0]['parts'][0]['text']
    ko, ja = len(HANGUL.findall(text)), len(JAPANESE.findall(text))
    rest = len(text) - ko - ja
    return tuple(round(ko * k + ja * j + rest * r + fixed)
                 for (k, j, r), fixed in zip(TOKEN_WEIGHTS, overhead, strict=True))


def fixed_token_estimates(prompt):
    text = prompt + compact(SCHEMA)
    return tuple(round(len(text) * weight) + 24 for _, _, weight in TOKEN_WEIGHTS)


def usd(inputs, outputs, *, introductory=True):
    input_rate, output_rate = ('0.375', '1.875') if introductory else ('0.75', '3.75')
    return str((inputs * Decimal(input_rate) + outputs * Decimal(output_rate)) / 1_000_000)


def estimate(requests, inputs, comparisons):
    outputs = [0, 0, 0]
    for _, target in comparisons.values():
        body = '\n'.join(target.values())
        sentences = re.split(r'(?<=[.!?])\s+|(?<=[。！？])|\n+', body)
        sentences = [sentence for sentence in sentences if sentence.strip()]
        ja = len(JAPANESE.findall(body))
        average = (ja * 0.9 + (len(body) - ja) * 0.27) / len(sentences)
        for index, (edits, thinking) in enumerate(((0.5, 100), (1.5, 250), (4, 650))):
            outputs[index] += round(16 + edits * (2 * average + 18) + thinking)
    scenarios = {}
    for index, name in enumerate(('light', 'expected', 'heavy')):
        input_count = sum(inputs[row['key']][index] for row in requests)
        output_count = outputs[index]
        scenarios[name] = {'input_tokens': input_count, 'output_tokens_including_thinking': output_count,
                           'december_usd': usd(input_count, output_count),
                           'january_usd': usd(input_count, output_count, introductory=False)}
    return {'model': MODEL, 'requests': len(requests), 'scenarios': scenarios}


def verify_changes(answer, key, target, locale):
    if (not isinstance(answer, dict) or set(answer) != {'pair_id', 'changes'}
            or answer['pair_id'] != key or not isinstance(answer['changes'], list)):
        raise ValueError('Incorrect pair_id or correction format.')
    positions = defaultdict(list)
    changes, repairs = [], []
    for index, change in enumerate(answer['changes'], 1):
        if not isinstance(change, dict) or set(change) != {'section', 'before', 'after'}:
            raise ValueError('Incorrect correction fields.')
        section, before, after = change['section'], change['before'], change['after']
        if (type(section) is not int or section not in target or not isinstance(before, str)
                or not isinstance(after, str) or not before.strip() or not after.strip()
                or before != before.strip() or after != after.strip() or '\n' in before or '\r' in before
                or '\n' in after or '\r' in after):
            raise ValueError('Incorrect section or original/replacement sentence.')
        if before == after:
            raise ValueError('A correction repeats the same text before and after.')
        text = target[section]
        start = text.find(before)
        if start < 0:
            # A verbatim span in just one other section identifies a misplaced section number.
            matches = [number for number, body in target.items() if before in body]
            if len(matches) != 1:
                raise ValueError('The original sentence is missing or ambiguous in its section.')
            corrected, = matches
            repairs.append({'change': index, 'field': 'section', 'from': section, 'to': corrected})
            section = corrected
            text = target[section]
            start = text.find(before)
        if text.find(before, start + 1) >= 0:
            raise ValueError('The original sentence is missing or ambiguous in its section.')
        end = start + len(before)
        if any(start < other_end and other_start < end for other_start, other_end in positions[section]):
            raise ValueError('Corrections overlap.')
        positions[section].append((start, end))
        # Keep the name tokens and Markdown characters in the original span.
        if Counter(VARIABLE.findall(before)) != Counter(VARIABLE.findall(after)):
            raise ValueError('A replacement changes name tokens.')
        if re.findall(r'[*_`#\[\]<>~]', before) != re.findall(r'[*_`#\[\]<>~]', after):
            raise ValueError('A replacement changes Markdown.')
        if translation.HANGUL.search(after) or locale == 'en' and translation.KANA.search(after):
            raise ValueError('A replacement uses an unexpected script.')
        changes.append({**change, 'section': section})
    return changes, repairs


def http(url, key, *, payload=None, headers=None):
    request = Request(url, data=payload, headers=headers or {})
    if key:
        request.add_header('x-goog-api-key', key)
    with build_opener(batch.NoRedirect).open(request, timeout=120) as response:
        return response.read(), response.headers


def api(key, path, payload=None):
    body = None if payload is None else compact(payload).encode('utf-8')
    return json.loads(http(BASE + '/v1beta/' + path, key, payload=body,
                           headers={'Content-Type': 'application/json'})[0])


def file_upload(key, path):
    data = path.read_bytes()
    headers = {'Content-Type': 'application/json', 'X-Goog-Upload-Protocol': 'resumable',
               'X-Goog-Upload-Command': 'start', 'X-Goog-Upload-Header-Content-Type': 'application/jsonl',
               'X-Goog-Upload-Header-Content-Length': str(len(data))}
    meta = compact({'file': {'displayName': path.name}}).encode('utf-8')
    _, response_headers = http(BASE + '/upload/v1beta/files', key, payload=meta, headers=headers)
    url = response_headers.get('X-Goog-Upload-URL', '')
    address = urlsplit(url)
    if address.scheme != 'https' or address.netloc != urlsplit(BASE).netloc:
        raise ValueError('Gemini returned an invalid resumable upload URL.')
    raw, _ = http(url, None, payload=data, headers={'Content-Length': str(len(data)),
                  'X-Goog-Upload-Offset': '0', 'X-Goog-Upload-Command': 'upload, finalize'})
    name = json.loads(raw)['file']['name']
    if not FILE_ID.fullmatch(name):
        raise ValueError('Gemini returned an invalid input file name.')
    return name


def save_requests(path, requests):
    content = ''.join(compact(row) + '\n' for row in requests)
    size = len(content.encode('utf-8'))
    if size > 2_000_000_000:
        raise ValueError('The Batch input file exceeds 2 GB.')
    batch.write_atomic(path, content)
    return size


def status(workdir, name, api_key=None):
    if not BATCH_ID.fullmatch(name):
        raise ValueError('Invalid Gemini batch ID.')
    path = workdir / (name.split('/')[-1] + '.batch.json')
    if api_key is None:
        reply = batch.read_json(path) if path.exists() else {}
    else:
        reply = api(api_key, name)
        batch.write_atomic(path, batch.encode_json(reply))
    return reply, reply.get('metadata', {}).get('state', reply.get('state', 'UNKNOWN'))


def fetch(workdir, name, reply, api_key):
    path = workdir / (name.split('/')[-1] + '.jsonl')
    if not path.exists():
        file = (reply.get('response', {}).get('responsesFile')
                or reply.get('metadata', {}).get('output', {}).get('responsesFile')
                or reply.get('dest', {}).get('fileName'))
        if not file or not FILE_ID.fullmatch(file):
            raise ValueError(f'{name}: finished operation lacks a valid result file.')
        data, _ = http(f'{BASE}/download/v1beta/{file}:download?alt=media', api_key)
        temporary = path.with_suffix('.jsonl.tmp')
        temporary.write_bytes(data)
        temporary.replace(path)
    return path


def row_has_api_error(row):
    return bool(row.get('error') or (row.get('status') and not row.get('response')))


def parse_result(row, key, target):
    if row_has_api_error(row):
        return {'status': 'api_error', 'error': row.get('error') or row['status']}
    response = row.get('response')
    if not isinstance(response, dict) or not response:
        return {'status': 'missing', 'error': 'Gemini result row lacks a response.'}
    usage = response.get('usageMetadata') or {}
    candidates = response.get('candidates') or []
    report = {'usage': usage, 'model_version': response.get('modelVersion')}
    if len(candidates) != 1 or candidates[0].get('finishReason') != 'STOP':
        return {**report, 'status': 'incomplete', 'finish_reason': [c.get('finishReason') for c in candidates]}
    parts = (candidates[0].get('content') or {}).get('parts') or []
    raw = ''.join(part.get('text', '') for part in parts if not part.get('thought'))
    locale = row['key'].removeprefix('month-').split('-', 1)[0]
    try:
        changes, repairs = verify_changes(json.loads(raw), key, target, locale)
    except ValueError as error:
        return {**report, 'status': 'invalid', 'error': str(error)}
    if repairs:
        report['local_repairs'] = repairs
    return {**report, 'status': 'validated', 'changes': changes}


def collect(workdir, ledger, selected, api_key=None):
    attempts = defaultdict(list)
    for record in ledger['batches']:
        expected = set(record['request_ids'])
        relevant = expected & selected.keys()
        if not relevant:
            continue
        name = record['batch_id']
        reply, state = status(workdir, name)
        path = workdir / (name.split('/')[-1] + '.jsonl')
        if api_key and not path.exists() and state not in SUCCESSFUL_STATES | FAILED_STATES:
            reply, state = status(workdir, name, api_key)
        if api_key and state in SUCCESSFUL_STATES and not path.exists():
            path = fetch(workdir, name, reply, api_key)
        failed_batch = state in FAILED_STATES or reply.get('error')
        rows = defaultdict(list)
        if path.exists():
            with path.open(encoding='utf-8-sig') as raw:
                for line in raw:
                    if not line.strip():
                        continue
                    row = json.loads(line)
                    rows[row['key']].append(row)
            if rows.keys() - expected:
                raise ValueError(f'{name}: result file contains unregistered request keys.')
            stats = reply.get('metadata', reply).get('batchStats', {})
            failed_count = int(stats.get('failedRequestCount', 0))
            if failed_count:
                successful = sum(len(matches) == 1 and bool(matches[0].get('response'))
                                 and not row_has_api_error(matches[0]) for matches in rows.values())
                if failed_count > len(expected) - successful:
                    raise ValueError(f'{name}: Gemini failures could not be reconciled with the saved results. '
                                     f'Batch stats: {compact(stats)}.')
        for request_id in relevant:
            matches = rows.get(request_id, [])
            if failed_batch:
                outcome = {'status': 'failed', 'error': reply.get('error') or state}
            elif not path.exists():
                outcome = {'status': 'awaiting_results'}
            elif len(matches) != 1:
                outcome = {'status': 'missing' if not matches else 'duplicate'}
            else:
                key, target = selected[request_id]
                outcome = parse_result(matches[0], key, target)
            attempts[request_id].append({'batch_id': name, **outcome})
    return attempts


def select_batch(requests, inputs, eligible, limit):
    candidates = []
    queued = 0
    for row in requests:
        if row['key'] not in eligible:
            continue
        tokens = inputs[row['key']][2]
        if limit and queued + tokens > limit:
            if not candidates:
                raise ValueError(f"Request {row['key']} exceeds the high input estimate limit ({limit:,}).")
            break
        candidates.append(row)
        queued += tokens
    return candidates, queued


def submit(workdir, ledger, requests, selected, inputs, api_key, *,
           limit=None, retry_failed=False, keep_pending_on_error=False):
    ledger_path = workdir / 'ledger.json'
    if ledger['pending']:
        raise ValueError('A submission has an unknown outcome. Use --status and --recover-batch-id.')
    recorded = {request_id for record in ledger['batches'] for request_id in record['request_ids']}
    if retry_failed:
        attempts = collect(workdir, ledger, selected)
        eligible = {key for key, history in attempts.items()
                    if all(item['status'] not in {'validated', 'awaiting_results'} for item in history)}
    else:
        eligible = selected.keys() - recorded
    candidates, queued = select_batch(requests, inputs, eligible, limit)
    if not candidates:
        print('No eligible requests. Use --status or --resume for recorded batches.')
        return
    request_ids = [row['key'] for row in candidates]
    revision = sha256(' '.join(request_ids).encode('utf-8')).hexdigest()[:16]
    attempt = 1 + len(ledger['batches'])
    label = 'FILUNE-month-review' if workdir.parent.parent == MONTH_WORK else 'FILUNE-review'
    display = f'{label}-{workdir.parent.name}-{workdir.name}-{revision}-{attempt}'
    path = workdir / (display + '.requests.jsonl')
    save_requests(path, candidates)
    print(f'Uploading {display}: {len(candidates)} requests, high input estimate {queued:,}.')
    file = file_upload(api_key, path)
    pending = {'request_ids': request_ids, 'submitted_at_utc': datetime.now(timezone.utc).isoformat(),
               'display_name': display, 'file_name': file}
    ledger['pending'] = pending
    batch.write_atomic(ledger_path, batch.encode_json(ledger))
    print(f"Creating {display} at {pending['submitted_at_utc']}. Submission intent saved in {ledger_path}.")
    try:
        reply = api(api_key, f'models/{MODEL}:batchGenerateContent',
                    {'batch': {'displayName': display, 'inputConfig': {'fileName': file}}})
    except HTTPError as error:
        if not keep_pending_on_error and error.code in (400, 401, 403, 404, 413, 422, 429):
            ledger['pending'] = None
            batch.write_atomic(ledger_path, batch.encode_json(ledger))
        raise
    register(workdir, ledger_path, ledger, reply)
    print(f'{len(candidates)}/{len(eligible)} eligible requests submitted. High input estimate: {queued:,}.')
    return ledger['batches'][-1]


def register(workdir, ledger_path, ledger, reply):
    name = reply.get('name', '')
    if not BATCH_ID.fullmatch(name) or any(item['batch_id'] == name for item in ledger['batches']):
        raise ValueError('Invalid or already registered Gemini batch ID. Pending submission was kept.')
    ledger['batches'].append({**ledger['pending'], 'batch_id': name})
    ledger['pending'] = None
    batch.write_atomic(ledger_path, batch.encode_json(ledger))
    batch.write_atomic(workdir / (name.split('/')[-1] + '.batch.json'), batch.encode_json(reply))
    print(f'Saved {name} in {ledger_path}.')


def save_results(prefix, selected, attempts):
    usage = Counter()
    corrections, report, review = [], [], []
    for request_id, (key, _) in selected.items():
        history = attempts.get(request_id, ())
        outcome = next((item for item in reversed(history) if item['status'] == 'validated'),
                       history[-1] if history else {'status': 'not_submitted'})
        for item in history:
            usage.update({field: count for field, count in item.get('usage', {}).items()
                          if type(count) is int})
        report.append({'key': request_id, 'status': outcome['status'],
                       'attempts': [{field: value for field, value in item.items() if field != 'changes'}
                                    for item in history]})
        if outcome.get('changes'):
            corrections.append({'pair_id': key, 'changes': outcome['changes']})
        if outcome['status'] in LOCAL_REVIEW_STATES:
            review.append({'request_id': request_id, 'pair_id': key, **{
                field: outcome[field] for field in ('batch_id', 'status', 'error', 'finish_reason')
                if field in outcome
            }})
    validated = sum(item['status'] == 'validated' for item in report)
    batch.write_atomic(prefix.with_suffix('.corrections.jsonl'), ''.join(compact(row) + '\n' for row in corrections))
    batch.write_atomic(prefix.with_suffix('.usage.json'), batch.encode_json({
        'model': MODEL, 'requested': len(selected), 'validated': validated, 'needs_review': len(review),
        'manuscripts_with_corrections': len(corrections), 'usage_metadata': dict(usage), 'requests': report,
    }))
    batch.write_atomic(prefix.with_suffix('.needs-review.json'), batch.encode_json(review))
    print(f'{validated}/{len(selected)} reviews validated. {len(corrections)} manuscripts have suggestions. '
          f'{len(review)} need local review. {prefix}')
    return validated, review


def read_prompt(*, month_branches):
    prompt = batch.read_source(PROMPT).strip()
    return prompt + '\n\n' + MONTH_GUIDANCE if month_branches else prompt


def prepare_requests(locale, relation, comparisons, prompt, *, month_branches=False):
    requests = [make_request(locale, relation, key, pair, prompt, month_branches=month_branches)
                for key, pair in comparisons.items()]
    selected = {row['key']: (key, pair[1]) for row, (key, pair) in zip(requests, comparisons.items(), strict=True)}
    overhead = fixed_token_estimates(prompt)
    inputs = {row['key']: input_estimates(row, overhead) for row in requests}
    return requests, selected, inputs


def result_prefix(workdir, selected):
    revision = sha256(' '.join(selected).encode('utf-8')).hexdigest()[:16]
    return workdir / f'FILUNE-review-{workdir.parent.name}-{workdir.name}-{len(selected)}-{revision}'


def read_ledger(workdir):
    path = workdir / 'ledger.json'
    return batch.read_json(path) if path.exists() else {'pending': None, 'batches': []}


def require_api_key():
    key = os.getenv('GEMINI_API_KEY', '').strip()
    if not key:
        raise ValueError('GEMINI_API_KEY is missing from the environment.')
    return key


def wait_for_batch(workdir, name, api_key):
    reply, state = status(workdir, name)
    if state not in SUCCESSFUL_STATES | FAILED_STATES:
        print(f'Checking registered batch {name}.')
    while state not in SUCCESSFUL_STATES | FAILED_STATES:
        reply, state = status(workdir, name, api_key)
        if state in SUCCESSFUL_STATES | FAILED_STATES:
            break
        if state not in ACTIVE_STATES or reply.get('done') or reply.get('error'):
            raise ValueError(f'{name}: unexpected Gemini status {state}. See the saved batch status in {workdir}.')
        print(f'{name} {state}. Checking again in {POLL_SECONDS} seconds.')
        sleep(POLL_SECONDS)
    print(f'{name} {state}')
    return reply, state


@dataclass
class ReviewGroup:
    workdir: Path
    ledger: dict
    requests: list
    selected: dict
    inputs: dict


def check_execution_failures(prefix, attempts):
    failed = [history[-1] for history in attempts.values()
              if history and history[-1]['status'] not in LOCAL_REVIEW_STATES
              and all(item['status'] != 'validated' for item in history)]
    if failed:
        counts = compact(dict(Counter(item['status'] for item in failed)))
        raise ValueError(f'{len(failed)} recorded requests have execution failures ({counts}). '
                         f'See {prefix.with_suffix(".usage.json")}.')


def run_all(*, month_branches=False):
    api_key = require_api_key()
    work = MONTH_WORK if month_branches else WORK
    load = load_month_comparisons if month_branches else load_comparisons
    prompt = read_prompt(month_branches=month_branches)
    with ExitStack() as locks:
        ledgers = {}
        for locale in translation.LANGUAGES:
            for relation in translation.RELATIONS:
                workdir = work / locale / relation
                workdir.mkdir(parents=True, exist_ok=True)
                locks.enter_context(batch.job_lock(workdir / 'run.lock'))
                ledger = read_ledger(workdir)
                pending = ledger['pending']
                if pending:
                    raise ValueError(f"Unresolved submission {pending['display_name']} at "
                                     f"{pending['submitted_at_utc']}. See {workdir / 'ledger.json'}.")
                ledgers[workdir] = ledger

        print('Checking all six manuscript groups before submitting.')
        groups = []
        for workdir, ledger in ledgers.items():
            locale, relation = workdir.parent.name, workdir.name
            _, _, comparisons = load(locale, relation)
            if not month_branches and tuple(comparisons) != translation.KEYS:
                raise ValueError(f'{locale}/{relation}: expected all 1,830 pairs in canonical order.')
            requests, selected, inputs = prepare_requests(
                locale, relation, comparisons, prompt, month_branches=month_branches)
            if any(tokens[2] > MAX_BATCH_INPUT for tokens in inputs.values()):
                raise ValueError(f'{locale}/{relation}: a request exceeds the batch input estimate limit.')
            groups.append(ReviewGroup(workdir, ledger, requests, selected, inputs))

        # A changed request key would bypass the existing ledger's duplicate check.
        manifest_path = work / 'full-run.json'
        manifest = {group.workdir.relative_to(work).as_posix(): result_prefix(group.workdir, group.selected).name
                    for group in groups}
        if manifest_path.exists():
            if batch.read_json(manifest_path) != manifest:
                raise ValueError(f'Full-run request revisions changed. See {manifest_path}.')
        else:
            batch.write_atomic(manifest_path, batch.encode_json(manifest))

        # Finish registered work across every group before creating a new batch.
        histories, reports = {}, {}
        for group in groups:
            prefix = result_prefix(group.workdir, group.selected)
            for record in group.ledger['batches']:
                if group.selected.keys() & set(record['request_ids']):
                    wait_for_batch(group.workdir, record['batch_id'], api_key)
            attempts = collect(group.workdir, group.ledger, group.selected, api_key)
            histories[group.workdir] = attempts
            if attempts:
                reports[group.workdir] = save_results(prefix, group.selected, attempts)
                check_execution_failures(prefix, attempts)

        for group in groups:
            prefix = result_prefix(group.workdir, group.selected)
            attempts = histories[group.workdir]
            while len(attempts) < len(group.selected):
                record = submit(group.workdir, group.ledger, group.requests, group.selected, group.inputs,
                                api_key, limit=MAX_BATCH_INPUT, keep_pending_on_error=True)
                if record is None:
                    raise ValueError(f'{prefix}: recorded requests could not be reconciled with the results.')
                wait_for_batch(group.workdir, record['batch_id'], api_key)
                collected = collect(group.workdir, {'batches': [record]}, group.selected, api_key)
                for key, history in collected.items():
                    attempts[key].extend(history)
                reports[group.workdir] = save_results(prefix, group.selected, attempts)
                check_execution_failures(prefix, attempts)

        validated = sum(count for count, _ in reports.values())
        review = [{'locale': workdir.parent.name, 'relationship': workdir.name, **item}
                  for workdir, (_, items) in reports.items() for item in items]
        queue_path = work / 'needs-review.json'
        batch.write_atomic(queue_path, batch.encode_json(review))

    print(f'All six groups collected. {validated:,} reviews validated, {len(review):,} need local review. '
          f'See {queue_path}.')
    return 0


def run(args):
    work = MONTH_WORK if args.month_branches else WORK
    load = load_month_comparisons if args.month_branches else load_comparisons
    source_path, target_path, comparisons = load(args.locale, args.relationship)
    samples = translation.MONTH_SAMPLES if args.month_branches else translation.SAMPLES
    pairs = set(samples if args.sample else args.pair or comparisons)
    if unknown := pairs - comparisons.keys():
        raise ValueError(f'No source manuscript for: {", ".join(sorted(unknown))}.')
    comparisons = {key: value for key, value in comparisons.items() if key in pairs}
    prompt = read_prompt(month_branches=args.month_branches)
    requests, selected, inputs = prepare_requests(
        args.locale, args.relationship, comparisons, prompt, month_branches=args.month_branches)
    workdir = work / args.locale / args.relationship
    workdir.mkdir(parents=True, exist_ok=True)
    prefix = result_prefix(workdir, selected)
    ledger_path = workdir / 'ledger.json'
    with batch.job_lock(workdir / 'run.lock'):
        ledger = read_ledger(workdir)
        if not any((args.submit, args.status, args.resume, args.local_review, args.recover_batch_id,
                    args.clear_pending)):
            request_path = prefix.with_suffix('.requests.jsonl')
            size = save_requests(request_path, requests)
            summary = estimate(requests, inputs, comparisons)
            summary.update(source=str(source_path.relative_to(translation.ROOT)),
                           translation=str(target_path.relative_to(translation.ROOT)), bytes=size)
            batch.write_atomic(prefix.with_suffix('.estimate.json'), batch.encode_json(summary))
            print(f'{len(requests)} requests, {size:,} bytes. Local only. {request_path}')
            print(compact(summary['scenarios']))
            return 0
        pending = ledger['pending']
        relevant = [record for record in ledger['batches'] if selected.keys() & set(record['request_ids'])]
        if pending:
            print(f"Unconfirmed submission: {pending['display_name']} at {pending['submitted_at_utc']}.")
        if args.clear_pending:
            if not pending:
                raise ValueError('No unconfirmed attempt to clear.')
            ledger['pending'] = None
            batch.write_atomic(ledger_path, batch.encode_json(ledger))
            return 0
        if not relevant and args.status:
            print('No registered batches for the selected pairs.')
            return 0
        api_key = None
        if args.submit or args.status or args.resume or args.recover_batch_id:
            api_key = require_api_key()
        if args.submit:
            submit(workdir, ledger, requests, selected, inputs, api_key,
                   limit=args.max_input_estimate, retry_failed=args.retry_failed)
        elif args.status:
            for record in relevant:
                reply, state = status(workdir, record['batch_id'], api_key)
                print(record['batch_id'], state, compact(reply.get('metadata', {}).get('batchStats', {})))
        elif args.recover_batch_id:
            if not pending or not BATCH_ID.fullmatch(args.recover_batch_id):
                raise ValueError('Recovery requires a pending submission and a valid batches/... ID.')
            reply = api(api_key, args.recover_batch_id)
            metadata = reply.get('metadata', reply)
            file = metadata.get('inputConfig', {}).get('fileName')
            if (reply.get('name') != args.recover_batch_id or metadata.get('displayName') != pending['display_name']
                    or file and file != pending['file_name']):
                raise ValueError('The server batch does not match the pending submission.')
            register(workdir, ledger_path, ledger, reply)
        else:
            validated, _ = save_results(prefix, selected, collect(workdir, ledger, selected, api_key))
            return 0 if validated == len(selected) else 1
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--locale', choices=translation.LANGUAGES)
    parser.add_argument('--relationship', choices=translation.RELATIONS)
    parser.add_argument('--month-branches', action='store_true', help='Review the month-branch inserts.')
    selection = parser.add_mutually_exclusive_group()
    selection.add_argument('--all', action='store_true')
    selection.add_argument('--sample', action='store_true')
    selection.add_argument('--pair', action='append', choices=translation.KEYS, metavar='NN-NN')
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--run-all', action='store_true', help='Run or continue all six groups sequentially.')
    mode.add_argument('--submit', action='store_true', help='Submit eligible requests and exit.')
    mode.add_argument('--status', action='store_true')
    mode.add_argument('--resume', action='store_true', help='Collect finished responses and validate suggestions.')
    mode.add_argument('--local-review', action='store_true', help='Validate already downloaded responses.')
    mode.add_argument('--recover-batch-id')
    mode.add_argument('--clear-pending', action='store_true')
    parser.add_argument('--max-input-estimate', type=int, help='Limit one submission using the high input estimate.')
    parser.add_argument('--retry-failed', action='store_true')
    args = parser.parse_args()
    if args.run_all:
        if args.locale or args.relationship or args.all or args.sample or args.pair:
            parser.error('--run-all selects all locales, relationships, and pairs automatically.')
    elif not (args.locale and args.relationship and (args.all or args.sample or args.pair)):
        parser.error('Specify --locale, --relationship, and one of --all, --sample, or --pair.')
    if args.retry_failed and not (args.submit and args.pair):
        parser.error('--retry-failed requires --submit and explicit --pair selection.')
    if args.max_input_estimate is not None and (not args.submit or args.max_input_estimate <= 0):
        parser.error('--max-input-estimate requires --submit and a positive value.')
    try:
        return run_all(month_branches=args.month_branches) if args.run_all else run(args)
    except HTTPError as error:
        message = ''
        try:
            service_error = json.loads(error.read(8192)).get('error', {})
            message = ' '.join(str(service_error.get('message', '')).split())[:1000]
        except (OSError, ValueError, AttributeError):
            pass
        key = os.getenv('GEMINI_API_KEY', '').strip()
        if key:
            message = message.replace(key, '[redacted]')
        print(f'Gemini HTTP {error.code}. {message} Check the ledger before restarting.', file=sys.stderr)
    except (URLError, TimeoutError):
        print('Gemini connection interrupted. Check the ledger before retrying.', file=sys.stderr)
    except (KeyError, OSError, ValueError, StopIteration, CalledProcessError) as error:
        scope = 'Full review' if args.run_all else f'{args.locale}/{args.relationship}'
        print(f'{scope} stopped: {error}', file=sys.stderr)
    except KeyboardInterrupt:
        print('Interrupted. Registered batches remain available on restart. Check any pending submission.',
              file=sys.stderr)
    return 1


if __name__ == '__main__':
    sys.exit(main())
