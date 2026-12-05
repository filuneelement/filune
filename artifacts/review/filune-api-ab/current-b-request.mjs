import { readFile } from 'node:fs/promises';
import { koreanPersonalFormatInstructions, personalJudgmentGuidance, ruleReviewInstructions, ruleReviewSchema } from '../../../src/server/personalReadingChecks.ts';

const template = new URL('B-request.template.json', import.meta.url);
const ruleFiles = [
  '../../../src/docs/router/01-현행판단기준.md',
  '../../../src/docs/router/00-통합명리라우터.md',
  '../../../src/docs/router/02-원자료참조표.md',
  'approved-guidance.md',
];

export async function loadCurrentBRequest(requestUrl = template) {
  const [raw, ...documents] = await Promise.all(
    [requestUrl, ...ruleFiles.map(path => new URL(path, import.meta.url))].map(url => readFile(url, 'utf8')),
  );
  const request = JSON.parse(raw);
  const selected = personalJudgmentGuidance(documents[0], documents[1]);
  documents[0] = selected.standards;
  documents[1] = selected.router;
  const developer = request.input.find(({ role }) => role === 'developer');
  const start = developer?.content.indexOf('# FILUNE 현행');
  if (!(start >= 0)) throw new Error('B request is missing the FILUNE rule marker');
  developer.content = [developer.content.slice(0, start).trimEnd(), ...documents.map(text => text.trim()),
    ruleReviewInstructions, koreanPersonalFormatInstructions,
  ].join('\n\n');
  const schema = request.text.format.schema;
  schema.required = [...schema.required.filter(key => key !== 'ruleReview'), 'ruleReview'];
  schema.properties.ruleReview = ruleReviewSchema;
  return request;
}
