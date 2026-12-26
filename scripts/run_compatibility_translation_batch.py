"""Prepare, run, and review FILUNE EN/JA compatibility translation batches."""

import argparse
from collections import Counter
from dataclasses import dataclass
from functools import partial
from hashlib import sha256
from pathlib import Path
import re
from subprocess import CalledProcessError
import sys
from urllib.error import HTTPError, URLError

import month_branch_polish as month
import run_polish_batch as batch
from review_polish_batch import verify_service_format


ROOT = Path(__file__).resolve().parents[1]
LAB = ROOT / 'FILUNE-JUDGMENT-LAB'
WORK = ROOT / 'artifacts' / 'compatibility-translation.private.d'
MONTH_WORK = ROOT / 'artifacts' / 'compatibility-month-translation.private.d'
MONTH_TITLES = Path(__file__).with_name('month_branch_translation_titles.private.json')
PROMPT = Path(__file__).with_name('translate_compatibility_prompt.md')
RELATIONS = {'friends': '친구', 'lovers': '연인', 'workplace': '직장'}
LANGUAGES = {'en': 'English', 'ja': 'Japanese'}
SAMPLES = ('01-01', '01-02')
MONTH_SAMPLES = ('01-02', '01-05')
KEYS = tuple(f'{left:02d}-{right:02d}' for left in range(1, 61) for right in range(left, 61))
PILLARS = tuple(zip('甲乙丙丁戊己庚辛壬癸' * 6, '子丑寅卯辰巳午未申酉戌亥' * 5, strict=True))
GANZHI = re.compile('[甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥]')
DAY_TITLES = {
    'ko': re.compile(r'^# ([가-힣]{2})일주[ \t]+([一-龯]{2})[ \t]*$', re.M),
    'en': re.compile(r'^# The (.+) Day Pillar \(([一-龯]{2})\)[ \t]*$', re.M),
    'ja': re.compile(r'^# ([一-龯]{2})日柱（([ぁ-ゖ]+)）[ \t]*$', re.M),
}
PAIR_HEADER = re.compile(r'^(#{1,6})[ \t]+(?:(?:Pairing|組み合わせ|조합|\d{3,4}[ \t]+—)[ \t]+)?'
                         r'(\d{2}-\d{2})(?=[ \t|·—]|$)(.*)$', re.M)
MARKDOWN_HEADING = re.compile(r'^#{1,6}[ \t]+[^\n]+$', re.M)
NUMBERED = re.compile(r'^#{1,6}[ \t]+(\d+)[.．][ \t]*(.+)$', re.M)
BOLD = re.compile(r'^\*\*[^\n]+\*\*[ \t]*$', re.M)
NAME = re.compile(r'\{\{([AB])\}\}')
NAME_SPACING = re.compile(r'\{\{[ \t]*([AB])[ \t]*\}\}')
HANGUL = re.compile(r'[\u1100-\u11ff\u3130-\u318f\ua960-\ua97f\uac00-\ud7ff\uffa0-\uffdc]')
KANA = re.compile(r'[ぁ-ゖァ-ヺｦ-ﾟ]')
JAPANESE_LETTERS = re.compile(r'[ぁ-ゖァ-ヺｦ-ﾟ々一-龯㐀-䶿]')
RESIDUE = re.compile(r'(\{\{[AB]\}\})[ \t]*[（(]([^\n()（）]+)[）)]')
PARTICLE_FORMS = batch.PARTICLE_SUFFIXES | batch.REWRITE_PARTICLE_FIXES.keys() | {
    '(이)', '(으)', '(이/가)', '(으/로)', '(이랑/랑)',
}
FENCE = re.compile(r'^\s*(?:`{3,}|~{3,})', re.M)
FENCE_WRAPPER = re.compile(r'(`{3,}|~{3,})(?:markdown|md)?[ \t]*\n(.*)\n\1[ \t]*', re.S | re.I)
INTERNAL = re.compile(r'^\s*(?:\|[ \t]|>[ \t]|(?:Admin (?:info(?:rmation)?|metadata)|管理情報|관리 정보)'
                      r'[ \t:：]|---+[ \t]*$)', re.M | re.I)
MONTH_INSERT_LINE = '\n<!-- MONTH_INSERT -->'
SEPARATOR = '\n\n---\n\n'


@dataclass(frozen=True)
class Profile:
    prompt: str
    opening: str
    closing: str
    chapter_titles: tuple[str, ...]
    pair_prefix: str
    pair_separator: str
    labels: tuple[str, ...]


@dataclass(frozen=True)
class Manuscript:
    key: str
    title: str
    preface: str
    headings: tuple[str, ...]
    sections: tuple[str, ...]
    pillars: tuple[str, ...]

    def editable(self):
        return '\n\n'.join(part for part in
                           (self.title, self.preface, *chapter_parts(self.headings, self.sections)) if part)


def chapter_parts(headings, sections):
    for heading, section in zip(headings, sections, strict=True):
        yield heading
        yield section


def day_labels(locale):
    candidates = list((LAB / locale / 'day-pillars').glob('*최종확정본.md'))
    if len(candidates) != 1:
        raise ValueError(f'{locale}: expected one approved Day Pillar reference.')
    matches = DAY_TITLES[locale].findall(batch.read_source(candidates[0]))
    if locale == 'ja':
        matches = [(f'{ganzhi}（{reading}）', ganzhi) for ganzhi, reading in matches]
    if tuple(ganzhi for _, ganzhi in matches) != tuple(''.join(pillar) for pillar in PILLARS):
        raise ValueError(f'{locale}: the Day Pillar reference does not match the canonical order.')
    if locale == 'en':
        return tuple(f'{label} ({ganzhi})' for label, ganzhi in matches)
    return tuple(label for label, _ in matches)


def numbered_sections(text, headings):
    ends = [heading.start() for heading in headings[1:]] + [len(text)]
    return tuple(text[heading.end():end].strip() for heading, end in zip(headings, ends, strict=True))


def reference_entry(text, key):
    headings = list(PAIR_HEADER.finditer(text))
    index = next(i for i, heading in enumerate(headings) if heading[2] == key)
    end = headings[index + 1].start() if index + 1 < len(headings) else len(text)
    body = re.sub(r'\n[ \t]*---+\s*\Z', '', text[headings[index].end():end].strip()).strip()
    if batch.CUSTOMER_START in body:
        body = body.split(batch.CUSTOMER_START, 1)[1].split(batch.CUSTOMER_END, 1)[0].strip()
    body = re.sub(r'^(?:>[ \t]*)?(?:Admin info|管理情報)[:：].*$|^## (?:Customer-Facing Copy|お客様向け原稿)$',
                  '', body, flags=re.M).strip()
    chapters = list(batch.CHAPTER.finditer(body))
    opening = body[:chapters[0].start()].strip()
    if opening.startswith('**'):
        subtitle, separator, opening = opening.partition('\n\n')
        if not separator or not BOLD.fullmatch(subtitle):
            raise ValueError(f'Reference {key} has an invalid pairing subtitle.')
    sections = numbered_sections(body, chapters)
    closing = sections[-1].rsplit('\n\n', 1)[-1]
    return headings[index], opening.strip(), tuple(h[2] for h in chapters), closing, sections


def load_profile(locale, relation):
    tag = 'EN' if locale == 'en' else 'JP'
    reference = LAB / locale / 'compatibility' / relation / f'FILUNE_궁합_{RELATIONS[relation]}_{tag}_01-40.md'
    text = batch.read_source(reference)
    _, opening, titles, closing, _ = reference_entry(text, '01-01')
    _, opening2, titles2, closing2, example = reference_entry(text, '01-03')
    if (opening, titles, closing) != (opening2, titles2, closing2):
        raise ValueError(f'{reference}: inconsistent fixed copy.')
    if len(titles) != (4 if relation == 'lovers' else 3) or not closing.startswith(
            'That was the story' if locale == 'en' else 'ルネが届ける'):
        raise ValueError(f'{reference}: missing standard chapters or closing.')
    prefix = {'en': 'Pairing ', 'ja': '組み合わせ '}[locale] if relation == 'workplace' else ''
    separator = {'friends': ' | ', 'lovers': ' ', 'workplace': ' — '}[relation]
    excerpt = next(p for p in example[0].split('\n\n') if len(p) > 90 and not p.lstrip().startswith(('**', '#')))
    prompt = (f'Target: {LANGUAGES[locale]}. Relationship: {relation}.\n\n'
              f'{batch.read_source(PROMPT).strip()}\n\nStyle reference excerpt:\n{excerpt}')
    return Profile(prompt, opening, closing, titles, prefix, separator, day_labels(locale))


def load_manuscripts(relation, profile):
    folder = LAB / 'ko' / 'compatibility' / relation
    path = folder / f'FILUNE_궁합_{RELATIONS[relation]}_KO_윤문완료본.md'
    text = batch.read_source(path)
    copies = batch.split_manuscripts(text)
    if tuple(key for key, _ in copies) != KEYS:
        raise ValueError(f'{path}: expected all 1,830 pairs in canonical order.')
    korean = day_labels('ko')
    manuscripts = {}
    expected_opening = batch.FIXED_OPENINGS[list(RELATIONS).index(relation)]
    for key, copy in copies:
        editable, opening, _ = batch.split_fixed_copy(copy)
        pair = batch.PAIR.match(editable)
        indices = tuple(int(part) - 1 for part in key.split('-'))
        if pair.groups()[1:] != tuple(korean[index] for index in indices) or opening.strip() != expected_opening:
            raise ValueError(f'{path} {key}: incorrect Day Pillars or fixed greeting.')
        sections = list(batch.CHAPTER.finditer(editable))
        preface = editable[pair.end():sections[0].start()].strip()
        body = numbered_sections(editable, sections)
        if (tuple(int(m[1]) for m in sections) != tuple(range(1, len(profile.chapter_titles) + 1))
                or preface and not BOLD.fullmatch(preface) or not all(body)
                or MARKDOWN_HEADING.findall(editable) != [pair[0], *(m[0] for m in sections)]):
            raise ValueError(f'{path} {key}: unexpected source chapters or subtitle.')
        level = pair[0].split()[0]
        labels = ' × '.join(profile.labels[i] for i in indices)
        title = f'{level} {profile.pair_prefix}{key}{profile.pair_separator}{labels}'
        headings = tuple(f'{m[0].split()[0]} {m[1]}. {title}'
                         for m, title in zip(sections, profile.chapter_titles, strict=True))
        manuscripts[key] = Manuscript(key, title, preface, headings, body,
                                      tuple(''.join(PILLARS[i]) for i in indices))
    return path, manuscripts


def translation_params(prompt, content):
    return {
        'model': batch.MODEL,
        'max_tokens': 8192,
        'thinking': {'type': 'adaptive'},
        'output_config': {'effort': 'medium'},
        'system': prompt,
        'messages': [{'role': 'user', 'content': content}],
    }


def make_request(locale, relation, profile, manuscript):
    params = translation_params(profile.prompt, manuscript.editable())
    revision = sha256(batch.encode_json([params, profile.opening, profile.closing]).encode()).hexdigest()[:24]
    return {'custom_id': f'{locale}-{relation}-{manuscript.key}-{revision}', 'params': params}


def count_letters(text):
    return sum(char.isalpha() for char in re.sub(r'\{\{[AB]\}\}', '', text))


def normalize_candidate(raw, manuscript, profile, locale):
    """Repair formatting only after the pair, pillars, and chapter order agree."""
    changes = []
    text = raw.strip().replace('\r\n', '\n').replace('\r', '\n')
    wrapper = FENCE_WRAPPER.fullmatch(text)
    if wrapper:
        text = wrapper[2].strip()
        changes.append('Removed an enclosing Markdown code fence.')
    pair = PAIR_HEADER.match(text)
    if not pair or PAIR_HEADER.search(text, pair.end()) or pair[2] != manuscript.key:
        return text, changes, ['Missing, duplicate or different pair ID.']
    if tuple(GANZHI.findall(pair[3])) != manuscript.pillars:
        return text, changes, ['Day Pillars in the response title need review.']
    headings = list(NUMBERED.finditer(text))
    if tuple(int(h[1]) for h in headings) != tuple(range(1, len(manuscript.headings) + 1)):
        return text, changes, ['Missing, extra or out-of-order numbered chapters.']
    preface = text[pair.end():headings[0].start()].strip()
    if preface == profile.opening or preface.endswith('\n\n' + profile.opening):
        preface = preface.removesuffix(profile.opening).rstrip()
    sections = list(numbered_sections(text, headings))
    if manuscript.sections[1].endswith(MONTH_INSERT_LINE) and sections[1].endswith(MONTH_INSERT_LINE):
        # The service inserts the month chapter from its mapping after chapter 2.
        sections[1] = sections[1].removesuffix(MONTH_INSERT_LINE).rstrip()
        changes.append('Removed the copied month insertion marker after chapter 2.')
    if sections[-1].endswith('\n\n' + profile.closing):
        sections[-1] = sections[-1].removesuffix(profile.closing).rstrip()
    if pair[0] != manuscript.title or tuple(h[0] for h in headings) != manuscript.headings:
        changes.append('Restored the localized pair or chapter headings.')
    for index, (source, answer) in enumerate(zip(manuscript.sections, sections, strict=True)):
        heading = MARKDOWN_HEADING.match(answer)
        if (heading and BOLD.match(source) and len(BOLD.findall(answer)) + 1 == len(BOLD.findall(source))
                and len(MARKDOWN_HEADING.findall(answer)) == 1):
            sections[index] = f'**{heading[0].split(maxsplit=1)[1].strip()}**' + answer[heading.end():]
            changes.append(f'Restored bold formatting for the chapter {index + 1} subheading.')
    text = '\n\n'.join(part for part in
                       (manuscript.title, preface, *chapter_parts(manuscript.headings, sections)) if part)
    normalized = NAME_SPACING.sub(r'{{\1}}', text)
    if normalized != text:
        changes.append('Restored whitespace in name variables.')
    def remove_particle(match):
        return match[1] if f'({match[2].strip()})' in PARTICLE_FORMS else match[0]

    text = RESIDUE.sub(remove_particle, normalized)
    if text != normalized:
        changes.append('Removed Korean name-particle notation.')
    issues = []
    if MARKDOWN_HEADING.findall(text) != [manuscript.title, *manuscript.headings]:
        issues.append('Unexpected Markdown headings.')
    if bool(preface) != bool(manuscript.preface) or (preface and not BOLD.fullmatch(preface)):
        issues.append('Unexpected, missing or malformed pairing subtitle.')
    if FENCE.search(text) or INTERNAL.search(text) or '<!--' in text or '-->' in text:
        issues.append('Unexpected internal material or Markdown.')
    if HANGUL.search(text):
        issues.append('Hangul or Korean name-particle notation remains.')
    if locale == 'en' and KANA.search(text):
        issues.append('Japanese kana found in the English translation.')
    if profile.closing in text or any(part in text for part in profile.opening.split('\n\n')):
        issues.append('Unexpected placement or repetition of fixed copy.')
    restored_headings = list(batch.CHAPTER.finditer(text))
    restored_preface = text[len(manuscript.title):restored_headings[0].start()].strip()
    for index, (source, answer) in enumerate(zip(
            (manuscript.preface, *manuscript.sections),
            (restored_preface, *numbered_sections(text, restored_headings)), strict=True)):
        if not source and not answer:
            continue
        label = f'Chapter {index}' if index else 'Pairing subtitle'
        residual = NAME.sub('', answer)
        if (set(NAME.findall(source)) != set(NAME.findall(answer))
                or re.search(r'[{}]|\[\s*[AB]\s*\]', residual)
                or re.search(r'(\{\{[AB]\}\})[（(][^\n()（）]+/[^\n()（）]+[）)]', answer)):
            issues.append(f'{label}: incorrect name variables or residual particle syntax.')
        if len(BOLD.findall(source)) != len(BOLD.findall(answer)):
            issues.append(f'{label}: bold subheadings differ in number.')
        original_length, translated_length = count_letters(source), count_letters(answer)
        lower, upper = (1.05, 5.5) if locale == 'en' else (0.45, 2.7)
        wrong_script = locale == 'ja' and (
            not KANA.search(answer) or len(JAPANESE_LETTERS.findall(answer)) < 0.5 * translated_length)
        if index and (not lower * original_length <= translated_length <= upper * original_length or wrong_script):
            issues.append(f'{label}: unusual {locale} length or script ({original_length} → {translated_length} letters).')
    if issues:
        return text, changes, issues
    complete = (manuscript.title, restored_preface, profile.opening,
                text[restored_headings[0].start():], profile.closing)
    return '\n\n'.join(part for part in complete if part), changes, []


def inspect_result(custom_id, batch_id, rows, *, manuscripts, validate, workdir, candidates):
    if len(rows) != 1 or rows[0]['result']['type'] != 'succeeded':
        return batch.check_result('', rows)
    message = rows[0]['result']['message']
    usage = batch.message_usage(message)
    stop = message.get('stop_reason')
    report = {'stop_reason': stop, 'usage': dict(usage), 'cost_usd': str(batch.cost(usage))}
    if stop != 'end_turn':
        return {**report, 'status': 'truncated' if stop == 'max_tokens' else 'incomplete'}, None, usage
    if any(block['type'] not in ('text', 'thinking', 'redacted_thinking') for block in message.get('content', [])):
        return {**report, 'status': 'invalid', 'issues': ['Unexpected API content block.']}, None, usage
    filename = f'{batch_id}.{custom_id}.md'
    reviewed = workdir / 'reviewed' / filename
    raw = batch.response_body(message)
    if reviewed.is_file():
        raw = batch.read_source(reviewed)
        report['reviewed_file'] = str(reviewed.relative_to(workdir))
    answer, changes, issues = validate(raw, manuscripts[custom_id])
    if changes:
        report['format_repairs'] = changes
    if issues:
        candidates.mkdir(exist_ok=True)
        candidate = candidates / filename
        batch.write_atomic(candidate, answer + '\n')
        report.update(status='invalid', issues=issues, candidate_file=str(candidate.relative_to(workdir)))
        return report, None, usage
    return {**report, 'status': 'validated'}, answer, usage


def load_month_source(relation):
    stem = f'FILUNE_궁합_{RELATIONS[relation]}_월지_KO'
    folder = LAB / 'ko' / 'compatibility' / relation
    path = folder / f'{stem}_윤문완료본.md'
    document = month.split_document(batch.read_source(path), str(path))
    original = month.split_document(batch.read_source(folder / f'{stem}_39종.md'), f'{stem}_39종')
    if (document.label != RELATIONS[relation] or document.preamble != original.preamble or
            [(copy.header, copy.footer) for copy in document.manuscripts] !=
            [(copy.header, copy.footer) for copy in original.manuscripts]):
        raise ValueError(f'{path}: month-branch mapping or manuscript metadata changed.')
    return path, document


def load_month_translation(relation, profile):
    path, document = load_month_source(relation)
    paragraphs = profile.prompt.split('\n\n')
    structure = 'The title and numbered headings are already localized in the input.'
    names = 'Keep the exact standalone tokens {{A}} and {{B}}'
    if not paragraphs[3].startswith(structure) or not paragraphs[4].startswith(names):
        raise ValueError('The shared translation prompt structure changed. Review the month-branch adaptation.')
    paragraphs[2] = paragraphs[2].replace('ideas, chapters and bold subheadings.', 'ideas and the bold subtitle.')
    paragraphs[3] = (
        'Translate one standalone month-branch insert. Return only the translated customer subtitle, on the first '
        'line in bold Markdown, followed by a blank line and the translated body. Keep the sequence of ideas. '
        'The fixed chapter heading and management material are restored locally. Do not add a chapter heading, '
        'pairing ID, mapping table, greeting, closing, comment, or code fence.'
    )
    paragraphs[4] = (
        'There are no name variables in this manuscript. Do not introduce any. Keep the people gender-neutral, '
        'keep conditional examples symmetric where appropriate, and do not assign either person a fixed role '
        'or infer Day Pillar traits. Use the relationship dynamics in the source at their original strength.'
    )
    paragraphs[5] = paragraphs[5].removesuffix(
        ' The localized pair title supplies the established spellings of the two Day Pillars.')
    return path, document, '\n\n'.join(paragraphs)


def make_month_request(locale, relation, prompt, manuscript):
    params = translation_params(prompt, manuscript.body)
    revision = sha256(batch.encode_json(params).encode()).hexdigest()[:24]
    return {'custom_id': f'month-{locale}-{relation}-{manuscript.key}-{revision}', 'params': params}


def localized_month_header(manuscript, chapter_title):
    return re.sub(r'(?m)^## 3\. [^\n]+$', lambda _: f'## 3. {chapter_title}', manuscript.header)


def normalize_month_candidate(raw, manuscript, *, locale, profile, chapter_title):
    body = raw.strip().replace('\r\n', '\n').replace('\r', '\n')
    wrapper = FENCE_WRAPPER.fullmatch(body)
    changes = []
    if wrapper:
        body = wrapper[2].strip()
        changes.append('Removed an enclosing Markdown code fence.')
    issues = month.body_issues(body)
    if HANGUL.search(body) or INTERNAL.search(body) or FENCE.search(body):
        issues.append('Unexpected Korean, management material or Markdown.')
    if locale == 'en' and KANA.search(body):
        issues.append('Japanese kana found in the English translation.')
    if profile.closing in body or any(part in body for part in profile.opening.split('\n\n')):
        issues.append('Unexpected fixed greeting or closing.')
    for label, source, answer in zip(('Subtitle', 'Body'), manuscript.body.split('\n\n', 1),
                                     body.split('\n\n', 1)):
        letters = count_letters(answer)
        expected = count_letters(source)
        lower, upper = (1.05, 5.5) if locale == 'en' else (0.45, 2.7)
        if (not lower * expected <= letters <= upper * expected or
                locale == 'ja' and (not KANA.search(answer) or len(JAPANESE_LETTERS.findall(answer)) < 0.5 * letters)):
            issues.append(f'{label}: unusual {locale} length or script ({expected} → {letters} letters).')
    if issues:
        return body, changes, issues
    return localized_month_header(manuscript, chapter_title) + body + manuscript.footer, changes, []


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--locale', required=True, choices=LANGUAGES)
    parser.add_argument('--relationship', required=True, choices=RELATIONS)
    parser.add_argument('--month-branches', action='store_true')
    parser.add_argument('--month-title', help='Approved title of the localized month chapter, without its number.')
    selection = parser.add_mutually_exclusive_group(required=True)
    selection.add_argument('--all', action='store_true')
    selection.add_argument('--sample', action='store_true', help='The same two requests as in the full run.')
    selection.add_argument('--pair', action='append', metavar='NN-NN', help='Repeat to select multiple pairs.')
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--submit', action='store_true')
    mode.add_argument('--status', action='store_true')
    mode.add_argument('--resume', action='store_true')
    mode.add_argument('--local-review', action='store_true', help='Recheck downloaded responses without network access.')
    mode.add_argument('--recover-batch-id')
    mode.add_argument('--clear-pending', action='store_true')
    parser.add_argument('--detach', action='store_true')
    parser.add_argument('--retry-failed', action='store_true', help='Resubmit only selected, collected failures.')
    parser.set_defaults(rewrite=False)
    args = parser.parse_args()
    if args.detach and not args.submit:
        parser.error('--detach requires --submit.')
    if args.retry_failed and not (args.submit and args.pair):
        parser.error('--retry-failed requires --submit and explicit --pair selection.')
    if args.month_title and not args.month_branches:
        parser.error('--month-title requires --month-branches.')

    locale, relation = args.locale, args.relationship
    try:
        profile = load_profile(locale, relation)
        if args.month_branches:
            source, document, prompt = load_month_translation(relation, profile)
            manuscripts = {copy.key: copy for copy in document.manuscripts}
            workdir = MONTH_WORK / locale / relation
            request_for = partial(make_month_request, locale, relation, prompt)
            title = (args.month_title or '').strip()
            if not title and MONTH_TITLES.is_file():
                title = batch.read_json(MONTH_TITLES).get(locale, {}).get(relation, '').strip()
            if title and (title.casefold() in {heading.casefold() for heading in profile.chapter_titles} or
                          HANGUL.search(title) or re.search(r'[\r\n#{}<>]', title) or
                          re.match(r'\d+[.．]', title) or (locale == 'en' and KANA.search(title)) or
                          (locale == 'ja' and not JAPANESE_LETTERS.search(title))):
                raise ValueError('Invalid localized month chapter title. Supply the approved wording without its number.')
            if (args.submit or args.resume or args.local_review or args.recover_batch_id) and not title:
                raise ValueError(f'Provide the approved {locale}/{relation} month chapter title via --month-title or {MONTH_TITLES}.')
            validate = partial(normalize_month_candidate, locale=locale, profile=profile, chapter_title=title)
            format_output = document.format_output if args.all else lambda ordered, _: ''.join(ordered)
            verify = None
            samples = MONTH_SAMPLES
        else:
            source, manuscripts = load_manuscripts(relation, profile)
            workdir = WORK / locale / relation
            request_for = partial(make_request, locale, relation, profile)
            validate = partial(normalize_candidate, profile=profile, locale=locale)
            format_output = None
            verify = (lambda ordered: verify_service_format(SEPARATOR.join(ordered), relation)) if args.all else None
            samples = SAMPLES
        keys = manuscripts if args.all else samples if args.sample else args.pair
        lookup = set(keys)
        if unknown := lookup - manuscripts.keys():
            raise ValueError(f'No source manuscript for: {", ".join(sorted(unknown))}.')
        selected = [copy for key, copy in manuscripts.items() if key in lookup]
        requests = [request_for(copy) for copy in selected]
        by_id = {r['custom_id']: copy for r, copy in zip(requests, selected, strict=True)}
        workdir.mkdir(parents=True, exist_ok=True)
        revision = sha256(' '.join(by_id).encode()).hexdigest()[:12]
        prefix = workdir / f'FILUNE-{relation}-{locale}-{len(selected)}-{revision}'
        is_live = args.submit or args.status or args.resume or args.local_review or args.recover_batch_id or args.clear_pending
        with batch.job_lock(workdir / 'run.lock'):
            if args.local_review:
                output = workdir / 'local-review'
                output.mkdir(exist_ok=True)
                prefix = output / prefix.name
            request_path = prefix.with_suffix('.requests.json')
            if not is_live or args.submit:
                payload = batch.encode_json({'requests': requests})
                size = len(payload.encode())
                if size > batch.MAX_BATCH_BYTES or len(requests) > batch.MAX_BATCH_REQUESTS:
                    raise ValueError('This selection exceeds the Batch payload limit.')
                batch.write_atomic(request_path, payload)
                print(f'{len(requests)}/{len(manuscripts)} requests, {size:,} bytes. {request_path}', flush=True)
            if not is_live:
                print(f'Source: {source}\nOffline preview only. No requests sent.')
                return 0
            inspect = partial(inspect_result, manuscripts=by_id, validate=validate, workdir=workdir,
                              candidates=prefix.parent / 'candidates')
            return batch.run_live(args, requests, workdir, prefix, len(manuscripts), inspect_result=inspect,
                                  verify_complete=verify, retry_only=args.retry_failed, local_only=args.local_review,
                                  format_output=format_output)
    except HTTPError as error:
        print(f'Anthropic HTTP {error.code}. Check the ledger before retrying.', file=sys.stderr)
    except (URLError, TimeoutError):
        print('Anthropic connection interrupted. Check the ledger and resume any saved batch.', file=sys.stderr)
    except (KeyError, OSError, ValueError, StopIteration, CalledProcessError) as error:
        print(f'{locale}/{relation}: {error}', file=sys.stderr)
    except KeyboardInterrupt:
        print('Interrupted. Use --resume to retrieve a saved batch.', file=sys.stderr)
    return 1


if __name__ == '__main__':
    sys.exit(main())
