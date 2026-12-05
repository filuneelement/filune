// 이전 GPT 단일 호출 및 GPT 판단·집필 분리 시험. 현재 GPT → Claude 시험은 WORKFLOW.md 참조.
import { readFile, writeFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { applyJudgmentCitationCorrections, applyManuscriptRevision, buildJudgmentRequest, buildManuscriptReviewRequest,
  buildManuscriptRevisionRequest, buildWritingRequest, readManuscriptReview, verifyWritingResponse } from './split-b.mjs';
import { loadCurrentBRequest } from './current-b-request.mjs';

const key = process.env.OPENAI_API_KEY;
if (!key) throw new Error('OPENAI_API_KEY is unavailable');
const directory = process.argv[3] ? new URL(process.argv[3] + '/', import.meta.url) : new URL('./', import.meta.url);
const local = (name) => new URL(name, directory);
const read = async (name) => JSON.parse(await readFile(local(name), 'utf8'));
const save = (name, value) => writeFile(local(name), JSON.stringify(value, null, 2) + '\n');

async function api(path, body) {
  const headers = { Authorization: 'Bearer ' + key };
  const multipart = body instanceof FormData;
  if (body && !multipart) headers['Content-Type'] = 'application/json';
  const response = await fetch('https://api.openai.com/v1/' + path, {
    method: body ? 'POST' : 'GET',
    headers,
    body: multipart ? body : body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json();
  const requestId = response.headers.get('x-request-id');
  if (!response.ok) {
    throw new Error(path + ' HTTP ' + response.status + ' ' + requestId + ' ' + JSON.stringify(data.error));
  }
  return { data, requestId };
}

if (process.argv[2] === 'prepare') {
  const paths = await read('B-source-files.json');
  const sources = await Promise.all(paths.map((path) => readFile(path)));
  const { data: store } = await api('vector_stores', {
    name: 'FILUNE Sol High AB trial',
    expires_after: { anchor: 'last_active_at', days: 7 },
  });
  const manifest = { store_id: store.id, files: [] };
  await save('B-index.private.json', manifest);
  for (const [index, path] of paths.entries()) {
    const form = new FormData();
    form.append('purpose', 'assistants');
    form.append('file', new Blob([sources[index]], { type: 'text/markdown' }), basename(path));
    const { data: file } = await api('files', form);
    manifest.files.push({ path, id: file.id });
    await save('B-index.private.json', manifest);
  }
  const route = 'vector_stores/' + store.id + '/file_batches';
  const { data: batch } = await api(route, { file_ids: manifest.files.map(({ id }) => id) });
  manifest.batch_id = batch.id;
  await save('B-index.private.json', manifest);
  for (;;) {
    const { data: status } = await api(route + '/' + batch.id);
    if (status.status === 'in_progress') {
      await delay(4000);
      continue;
    }
    manifest.index = status;
    await save('B-index.private.json', manifest);
    if (status.status !== 'completed' || status.file_counts.completed !== paths.length) {
      throw new Error('Indexing incomplete: ' + JSON.stringify(status.file_counts));
    }
    console.log('Indexed ' + status.file_counts.completed + ' sources');
    break;
  }
} else {
  const variant = process.argv[2];
  if (variant !== 'B') throw new Error('Expected prepare or B');
  const mode = process.argv[4];
  async function finish(result) {
    await save(variant + '-response.private.json', result);
    console.log(JSON.stringify({ requestId: result.requestId, status: result.data.status, usage: result.data.usage }));
  }
  async function poll({ data, requestId }, includeSearch = true) {
    while (data.status === 'queued' || data.status === 'in_progress') {
      await delay(10000);
      ({ data } = await api('responses/' + data.id + (includeSearch ? '?include%5B%5D=file_search_call.results' : '')));
    }
    return { data, requestId };
  }
  if (mode === 'resume') {
    const completed = await poll(await read(variant + '-background.private.json'));
    await finish(completed);
    const submitted = await read('B-request.private.json');
    if (submitted.text.format.schema.required.includes('ruleReview')) {
      verifyWritingResponse(completed.data, { requireRuleReview: true });
    }
    process.exit(0);
  }
  const request = await loadCurrentBRequest(local('B-request.template.json'));
  if (mode === 'background') {
    request.background = true;
    request.store = true;
  }
  const manifest = JSON.parse(await readFile(new URL('B-index.private.json', import.meta.url), 'utf8'));
  if (manifest.index?.status !== 'completed' || manifest.index.file_counts.completed !== 9) {
    throw new Error('B requires nine indexed files');
  }
  request.tools[0].vector_store_ids = [manifest.store_id];
  if (mode === 'split' || mode === 'trace') {
    async function optional(name) {
      try { return await read(name); }
      catch (error) { if (error.code !== 'ENOENT') throw error; return undefined; }
    }
    async function executeStage(prefix, build, includeSearch) {
      const completed = await optional(prefix + '-response.private.json');
      if (completed) return completed;
      let pending = await optional(prefix + '-background.private.json');
      if (!pending) {
        const body = { ...build(), background: true, store: true };
        await writeFile(local(prefix + '-submission.private.json'),
          JSON.stringify({ submitted_at: new Date().toISOString() }), { flag: 'wx' });
        await save(prefix + '-request.private.json', body);
        pending = await api('responses', body);
        await save(prefix + '-background.private.json', pending);
        console.log(prefix + ' submitted: ' + pending.data.status);
      }
      const result = await poll(pending, includeSearch);
      await save(prefix + '-response.private.json', result);
      console.log(JSON.stringify({ stage: prefix, status: result.data.status, usage: result.data.usage }));
      return result;
    }
    const originalJudgment = await executeStage('B-judgment', () => buildJudgmentRequest(request), true);
    const citationCorrections = await optional('B-judgment-citation-corrections.private.json');
    const judgment = citationCorrections
      ? { ...originalJudgment, data: applyJudgmentCitationCorrections(originalJudgment.data, citationCorrections) }
      : originalJudgment;
    const submittedJudgment = await optional('B-judgment-request.private.json');
    const requireRuleReview = !submittedJudgment || submittedJudgment.text.format.schema.required.includes('ruleReview');
    if (mode === 'trace') {
      const writingRequest = buildWritingRequest(request, judgment.data, { requireRuleReview });
      await save('B-writing-preflight.private.json', writingRequest);
      console.log('Judgment sources verified against the returned search passages. No writing request sent.');
      process.exit(0);
    }
    const manuscript = await executeStage('B', () => buildWritingRequest(request, judgment.data, { requireRuleReview }), false);
    const submittedWriting = await optional('B-request.private.json');
    const strictFormat = !submittedWriting || submittedWriting.input[0].content.includes('Use chapter IDs 1 through 7 in order.');
    const draftFormat = verifyWritingResponse(manuscript.data, { strictFormat });
    const review = await executeStage('B-review', () =>
      buildManuscriptReviewRequest(request, judgment.data, manuscript.data), false);
    const issues = readManuscriptReview(review.data, manuscript.data);
    let final = manuscript;
    let revisionUsage = null;
    if (issues.length) {
      const revision = await executeStage('B-revision', () =>
        buildManuscriptRevisionRequest(request, judgment.data, manuscript.data, issues), false);
      final = { ...manuscript, data: applyManuscriptRevision(manuscript.data, revision.data, issues, { strictFormat }) };
      revisionUsage = revision.data.usage ?? null;
    }
    const finalFormat = verifyWritingResponse(final.data, { strictFormat });
    await save('B-final-response.private.json', final);
    const evaluation = { format: { draft: draftFormat, final: finalFormat }, editorial: {
      issues, appliedReplacements: issues.length, reviewUsage: review.data.usage ?? null, revisionUsage,
    } };
    await save('B-evaluation.private.json', evaluation);
    console.log(JSON.stringify({ structure: 'verified', editorialIssues: issues.length, ...finalFormat }));
    process.exit();
  }
  const lock = local(variant + '-submission.private.json');
  await writeFile(lock, JSON.stringify({ submitted_at: new Date().toISOString() }), { flag: 'wx' });
  try {
    await save('B-request.private.json', request);
    const result = await api('responses', request);
    if (mode === 'background') {
      await save(variant + '-background.private.json', result);
      console.log(JSON.stringify({ responseId: result.data.id, requestId: result.requestId, status: result.data.status }));
      const completed = await poll(result);
      await finish(completed);
      verifyWritingResponse(completed.data, { requireRuleReview: true });
    } else {
      await finish(result);
      verifyWritingResponse(result.data, { requireRuleReview: true });
    }
  } catch (error) {
    await save(variant + '-error.private.json', { message: error.message, cause: error.cause?.message });
    throw error;
  }
}
