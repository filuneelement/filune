import { readFile, writeFile } from 'node:fs/promises';

const directory = process.argv[3] ? new URL(process.argv[3] + '/', import.meta.url) : new URL('./', import.meta.url);
const local = (name) => new URL(name, directory);
const customerText = (value) => value.replace(/[ \t]*\uE200filecite\uE202[^\uE201]*\uE201/gu, '');
const koreanChapterTitles = [
  '타고난 성격과 내면',
  '나의 강점과 재능',
  '어려움을 마주하는 방식',
  '인간관계와 사랑, 결혼',
  '직업운과 사회적 성취',
  '재물운',
  '인생의 흐름과 현재의 운',
];
for (const variant of process.argv[2] ? [process.argv[2]] : ['A', 'B']) {
  if (!['A', 'B'].includes(variant)) throw new Error('Expected A or B');
  let responseFile = variant + '-response.private.json';
  if (variant === 'B') {
    try {
      await readFile(local('B-review-submission.private.json'), 'utf8');
      responseFile = 'B-final-response.private.json';
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  const { data, requestId } = JSON.parse(await readFile(local(responseFile), 'utf8'));
  const searches = data.output.filter(({ type }) => type === 'file_search_call');
  const output = data.output.flatMap(({ content }) => content ?? [])
    .filter(({ type }) => type === 'output_text').map(({ text }) => text).join('');
  if (searches.length) {
    await writeFile(local(variant + '-file-search.private.json'), JSON.stringify(searches, null, 2) + '\n');
  }
  if (data.status !== 'completed' || !output) {
    console.log({ variant, requestId, status: data.status, incomplete: data.incomplete_details, usage: data.usage });
    continue;
  }
  const { greeting, chapters } = JSON.parse(output);
  let introduction = customerText(greeting);
  if (variant === 'B' && greeting === '') {
    const request = JSON.parse(await readFile(local('B-request.private.json'), 'utf8'));
    const customer = JSON.parse(request.input.find(({ role }) => role === 'user').content);
    const name = customer.displayName?.trim();
    const lastCharacter = name?.at(-1);
    const code = lastCharacter?.charCodeAt(0);
    const particle = code >= 0xac00 && code <= 0xd7a3
      ? ((code - 0xac00) % 28 === 0 ? '야' : '아')
      : '';
    const address = name ? name + particle + ', ' : '';
    introduction = [
      '# 태어난 순간부터 시작된 너의 이야기',
      '안녕, 나는 루네야.',
      address + '지금부터 네가 태어난 순간에 담긴 너의 이야기를 들려줄게.',
    ].join('\n\n');
  }
  const hasPersonalIntroduction = variant === 'B' && [
    '안녕, 루네야.',
    '지금부터 전해줄 이야기는 너를 이해하는 또 하나의 시선. 루네가 전하는 너만의 이야기야.',
  ].some(opening => greeting.trim().startsWith(opening));
  const headings = chapters.map(({ subtitle, paragraphs }, index) => {
    const cleanSubtitle = customerText(subtitle);
    const title = hasPersonalIntroduction ? koreanChapterTitles[index] : cleanSubtitle;
    const subheading = hasPersonalIntroduction && cleanSubtitle ? ['**' + cleanSubtitle + '**'] : [];
    return ['## ' + (index + 1) + '. ' + title, ...subheading, ...paragraphs.map(customerText)].join('\n\n');
  });
  await writeFile(local(variant + '-manuscript.md'), [introduction, ...headings].join('\n\n') + '\n');
  const body = [introduction, ...chapters.flatMap(({ subtitle, paragraphs }) => [subtitle, ...paragraphs].map(customerText))].join('\n');
  console.log(JSON.stringify({
    variant, requestId, responseId: data.id, status: data.status, model: data.model,
    serviceTier: data.service_tier, usage: data.usage,
    manuscriptCharacters: [...body].length,
    chapters: chapters.map(({ id, subtitle, paragraphs }) => ({ id, subtitle, paragraphs: paragraphs.length })),
    searches: searches.map(({ queries, results, status }) => ({
      queries, status, results: results?.length, files: [...new Set(results?.map(({ filename }) => filename))],
    })),
  }));
}
