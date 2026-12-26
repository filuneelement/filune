"""Review collected Korean --rewrite results locally, without changing Batch archives."""

import argparse
from collections import defaultdict
from pathlib import Path
import re
import subprocess
import sys

import run_polish_batch as batch


def repair_structure(source, response):
    """Restore source headings only when the response has the same pair and numbered chapters."""
    source_title = batch.PAIR.match(source)
    response_title = batch.PAIR.match(response)
    if not response_title or response_title.groups() != source_title.groups():
        raise ValueError('Pair title needs review before structure can be restored.')

    source_chapters = list(batch.CHAPTER.finditer(source))
    response_chapters = list(batch.CHAPTER.finditer(response))
    if [heading[1] for heading in response_chapters] != [heading[1] for heading in source_chapters]:
        raise ValueError('Chapter count or order needs review before headings can be restored.')

    editable, opening, _ = batch.split_fixed_copy(source)
    source_preface = editable[batch.PAIR.match(editable).end():batch.CHAPTER.search(editable).start()].strip()
    preface = response[response_title.end():response_chapters[0].start()].strip()
    blocks = re.split(r'\n[ \t]*\n+', preface) if preface else []
    prefix = blocks[:1] if source_preface else []
    remaining = blocks[len(prefix):]
    fixed_blocks = opening.strip().split('\n\n')
    if remaining and remaining == fixed_blocks[-len(remaining):]:
        preface = '\n\n'.join(prefix)

    parts = [source_title[0]]
    if preface:
        parts.append(preface)
    for index, (original, returned) in enumerate(zip(source_chapters, response_chapters, strict=True)):
        source_end = source_chapters[index + 1].start() if index + 1 < len(source_chapters) else len(source)
        response_end = response_chapters[index + 1].start() if index + 1 < len(response_chapters) else len(response)
        body = response[returned.end():response_end].strip()
        if re.match(r'\*\*[^\n]+\*\*(?:\n|$)', source[original.end():source_end].lstrip()):
            body = re.sub(r'^#{2,6}[ \t]+([^\n]+)(?=\n|$)', r'**\1**', body, count=1)
        parts.extend((original[0], body))
    return batch.restore_fixed_copy(source, '\n\n'.join(parts))


def repair_particles(text):
    text = batch.normalize_name_particles(text, fix_notation=True)
    text = re.sub(r'(\{\{[AB]\}\})\(으\)로서는(?![가-힣])', r'\1(으로서는/로서는)', text)
    # These are the connective uses reviewed in the lovers manuscripts.
    return re.sub(r'(\{\{[AB]\}\})(?:\(이\)랑|\(이랑/랑\))(?= (?:함께|이야기))', r'\1(과/와)', text)


def review_issues(source, answer):
    issues = batch.validation_errors(source, answer, allow_paragraph_reflow=True, approved=True)
    context = []
    for number, line in enumerate(answer.splitlines(), 1):
        forms = [m[0] for m in batch.unsupported_name_particles(line)]
        forms.extend(m[0] for m in batch.NAME_WITH_SUFFIX.finditer(line)
                     if m[0][5:] in {'라는', '라고', '였는데', '잖아'})
        if forms:
            context.append({'line': number, 'forms': forms, 'text': line})
    return issues, context


def review_result(source, rows):
    report, answer, _ = batch.check_result(source, rows, allow_paragraph_reflow=True, restore_fixed=True,
                                           approved=True, rewrite=True)
    if len(rows) != 1:
        return answer, [report['status']]
    result = rows[0]['result']
    if result['type'] != 'succeeded' or result['message'].get('stop_reason') != 'end_turn':
        return None, [report['status']]
    message = result['message']
    raw = batch.response_body(message).strip()
    if not raw:
        return None, ['No manuscript text in the response.']
    if any(block['type'] not in ('text', 'thinking', 'redacted_thinking') for block in message.get('content') or []):
        return None, ['Unexpected response content block.']
    if report['status'] == 'invalid':
        try:
            answer = repair_structure(source, raw)
        except ValueError as error:
            return answer or raw, [str(error)]
    if answer is None:
        return raw, report.get('issues', [report['status']])
    return repair_particles(answer), []


def verify_service_format(text, relationship):
    subprocess.run([
        'node', '--input-type=module', '--eval',
        'import {readFileSync} from "node:fs"; '
        'import {parseDayPairs} from "./scripts/prepare-fixed-manuscripts.mjs"; '
        'parseDayPairs(readFileSync(0,"utf8"), process.argv[1], "locally reviewed Batch manuscripts");',
        relationship,
    ], input=text.encode('utf-8'), cwd=Path(__file__).resolve().parents[1], check=True)


def run(source_path, usage_path, output):
    sources = dict(batch.split_manuscripts(batch.read_source(source_path)))
    usage = batch.read_json(usage_path)
    entries = usage['manuscripts']
    ids = [entry['custom_id'] for entry in entries]
    keys = [custom_id[3:8] for custom_id in ids]
    request_path = usage_path.with_name(usage_path.name.removesuffix('.usage.json') + '.requests.json')
    requests = batch.read_json(request_path)['requests']
    if (keys != list(sources) or len(keys) != 1830 or usage['requested'] != len(keys)
            or ids != [request['custom_id'] for request in requests] or usage.get('unexpected_ids')):
        raise ValueError('The source, requests and usage report must cover the same 1,830 pairs.')
    for key, request in zip(keys, requests, strict=True):
        target = request['params']['messages'][0]['content'][-1]['text']
        if (batch.rewrite_profile_hash(request) != batch.REWRITE_PROFILE_SHA256
                or target != batch.REWRITE_TARGET_LABEL + batch.split_fixed_copy(sources[key])[0]):
            raise ValueError(f'{key}: the archived request differs from the locked rewrite profile or source.')

    archives = {}
    for batch_id in {attempt['batch_id'] for entry in entries for attempt in entry['attempts']}:
        if not batch.BATCH_ID.fullmatch(batch_id):
            raise ValueError(f'Invalid archived Batch ID: {batch_id}')
        rows = defaultdict(list)
        path = usage_path.parent / f'{batch_id}.jsonl'
        if path.exists():
            for row in batch.result_rows(batch.read_source(path)):
                rows[row['custom_id']].append(row)
        archives[batch_id] = rows

    candidates = output / 'candidates'
    reviewed = output / 'reviewed'
    candidates.mkdir(parents=True, exist_ok=True)
    reviewed.mkdir(exist_ok=True)
    complete = []
    pending = []
    for key, entry in zip(keys, entries, strict=True):
        source = sources[key]
        answer, issues, context = None, ['No response in the usage report.'], []
        for attempt in reversed(entry['attempts']):
            rows = archives[attempt['batch_id']][entry['custom_id']]
            answer, issues = review_result(source, rows)
            if answer is not None:
                break
        reviewed_file = reviewed / f'{key}.md'
        if answer is not None:
            if reviewed_file.is_file():
                answer = batch.read_source(reviewed_file).strip()
                issues = []
            failures, context = review_issues(source, answer)
            issues.extend(failures)
        if not issues and not context:
            complete.append(answer)
            continue
        if answer is not None:
            batch.write_atomic(candidates / f'{key}.md', answer + '\n')
        pending.append({'pair': key, 'issues': issues, 'name_context': context})

    report = {'requested': len(keys), 'validated': len(complete), 'pending': pending}
    batch.write_atomic(output / 'review.json', batch.encode_json(report))
    print(f'{len(complete)}/{len(keys)} ready. {output / "review.json"}')
    if pending:
        return 1
    text = '\n\n---\n\n'.join(complete) + '\n'
    verify_service_format(text, source_path.parent.name)
    batch.write_atomic(output / (source_path.stem + '.reviewed.md'), text)
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', required=True, type=Path)
    parser.add_argument('--usage', required=True, type=Path)
    parser.add_argument('--output-dir', required=True, type=Path)
    args = parser.parse_args()
    try:
        return run(args.source, args.usage, args.output_dir)
    except (KeyError, OSError, ValueError, subprocess.CalledProcessError) as error:
        print(str(error), file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
