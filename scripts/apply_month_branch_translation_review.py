"""Apply reviewed Gemini corrections to the six month-branch manuscripts offline."""

import argparse
from collections import Counter, defaultdict
from hashlib import sha256
import json
from pathlib import Path

import run_compatibility_translation_review as review
from run_compatibility_translation_review import batch, month, translation


def read_jsonl(path):
    return [json.loads(line) for line in path.read_text(encoding='utf-8').splitlines()]


def apply_changes(sections, changes):
    spans = defaultdict(list)
    for change in changes:
        section, before = change['section'], change['before']
        start = sections[section].index(before)
        spans[section].append((start, start + len(before), change['after']))
    revised = sections.copy()
    for section, edits in spans.items():
        for start, end, after in sorted(edits, reverse=True):
            revised[section] = revised[section][:start] + after + revised[section][end:]
    return revised


def prepare_group(group, prefix, source_path, source, decisions, chapter_title):
    locale, relation = group.split('/')
    folder = translation.LAB / locale / 'compatibility' / relation
    stem = f'FILUNE_궁합_{translation.RELATIONS[relation]}_월지_{locale.upper()}'
    target_path = folder / f'{stem}_번역완료본.md'
    final_path = folder / f'{stem}_최종검수완료본.md'
    proposed = (review.MONTH_WORK / group / prefix)
    target = month.split_document(batch.read_source(target_path), str(target_path))
    comparisons = review.compare_month_documents(source, target, target_path, chapter_title)
    requests = read_jsonl(proposed.with_suffix('.requests.jsonl'))
    usage = batch.read_json(proposed.with_suffix('.usage.json'))
    expected = [(key, korean, localized) for key, (korean, localized) in comparisons.items()]
    saved_inputs = []
    for row in requests:
        entry = json.loads(row['request']['contents'][0]['parts'][0]['text'])
        if (entry['locale'], entry['relationship']) != (locale, relation):
            raise ValueError(f'{group}: saved request belongs to another group.')
        saved_inputs.append((entry['pair_id'], {int(k): v for k, v in entry['korean'].items()},
                             {int(k): v for k, v in entry['translation'].items()}))
    if (saved_inputs != expected or usage['validated'] != len(expected) or
            [(item['key'], item['status']) for item in usage['requests']] !=
            [(row['key'], 'validated') for row in requests] or
            batch.read_json(proposed.with_suffix('.needs-review.json'))):
        raise ValueError(f'{group}: archived reviews do not cover the current manuscript pairings.')

    rows = read_jsonl(proposed.with_suffix('.corrections.jsonl'))
    suggestions = {row['pair_id']: row for row in rows}
    if len(suggestions) != usage['manuscripts_with_corrections'] or len(suggestions) != len(rows):
        raise ValueError(f'{group}: saved corrections are incomplete or duplicated.')
    expected_ids = {f"{row['pair_id']}/{index}" for row in rows
                    for index in range(1, len(row['changes']) + 1)}
    if set(decisions) != expected_ids or suggestions.keys() - comparisons.keys():
        raise ValueError(f'{group}: a proposal is missing or has no review decision.')

    profile = translation.load_profile(locale, relation)
    rendered, audit = [], []
    changed = 0
    for korean, localized in zip(source.manuscripts, target.manuscripts, strict=True):
        key = korean.key
        _, sections = comparisons[key]
        original = suggestions.get(key, {'pair_id': key, 'changes': []})
        verified, repairs = review.verify_changes(original, key, sections, locale)
        if repairs:
            raise ValueError(f'{group}/{key}: saved proposals have unexpected section assignments.')
        accepted = []
        for index, proposal in enumerate(verified, 1):
            decision_id = f'{key}/{index}'
            choice = decisions[decision_id]
            if choice is True:
                action, replacement = 'applied', proposal['after']
            elif choice is None:
                action, replacement = 'discarded', None
            elif isinstance(choice, str) and choice != proposal['after']:
                action, replacement = 'applied_with_adjustment', choice
            else:
                raise ValueError(f'{group}/{decision_id}: invalid review decision.')
            audit.append({'id': f'{group}/{decision_id}', 'action': action, **proposal,
                          'applied_text': replacement})
            if replacement is not None:
                accepted.append({**proposal, 'after': replacement})
        edits, repairs = review.verify_changes({'pair_id': key, 'changes': accepted}, key, sections, locale)
        if repairs:
            raise ValueError(f'{group}/{key}: reviewed edits have unexpected section assignments.')
        revised = apply_changes(sections, edits)
        if len(revised[3].split('\n\n')) != 3:
            raise ValueError(f'{group}/{key}: expected three month-branch body paragraphs.')
        body = revised[0] + '\n\n' + revised[3]
        complete, normalizations, issues = translation.normalize_month_candidate(
            body, korean, locale=locale, profile=profile, chapter_title=chapter_title)
        entry = localized.render(body)
        if normalizations or issues or entry != complete:
            raise ValueError(f'{group}/{key}: {issues or "unexpected structure or normalization"}')
        rendered.append(entry)
        changed += bool(edits)

    result = target.preamble + ''.join(rendered)
    month.verify_service_format(result, str(final_path))
    data = result.encode('utf-8')
    return final_path, data, {
        'group': group, 'manuscripts': len(comparisons), 'changed_manuscripts': changed,
        'decisions': dict(Counter(item['action'] for item in audit)),
        'korean_sha256': sha256(source_path.read_bytes()).hexdigest(),
        'source_sha256': sha256(target_path.read_bytes()).hexdigest(),
        'final_sha256': sha256(data).hexdigest(),
        'file': final_path.relative_to(translation.ROOT).as_posix(),
    }, audit


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('decisions', type=Path, help='Local JSON with one decision per archived proposal.')
    args = parser.parse_args()
    versions = batch.read_json(review.MONTH_WORK / 'full-run.json')
    groups = batch.read_json(args.decisions)
    expected_groups = {f'{locale}/{relation}' for locale in translation.LANGUAGES
                       for relation in translation.RELATIONS}
    if set(versions) != expected_groups or set(groups) != expected_groups:
        raise ValueError('Expected decisions for all six month-branch review groups.')
    titles = batch.read_json(translation.MONTH_TITLES)
    sources = {relation: translation.load_month_source(relation) for relation in translation.RELATIONS}
    results = []
    for group, prefix in versions.items():
        locale, relation = group.split('/')
        source_path, source = sources[relation]
        results.append(prepare_group(group, prefix, source_path, source, groups[group], titles[locale][relation]))

    for path, data, _, _ in results:
        if path.exists() and path.read_bytes() != data:
            raise FileExistsError(f'Existing final manuscript differs from the reviewed output: {path}')
    for path, data, summary, _ in results:
        if not path.exists():
            with path.open('xb') as output:
                output.write(data)
        print(batch.encode_json(summary).strip())
    audit = {
        'groups': [summary for _, _, summary, _ in results],
        'decisions': [item for _, _, _, entries in results for item in entries],
    }
    batch.write_atomic(review.MONTH_WORK / 'final-correction-audit.private.json', batch.encode_json(audit))


if __name__ == '__main__':
    main()
