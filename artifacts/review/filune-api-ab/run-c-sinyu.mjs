import { readFile, writeFile, mkdir, rename } from 'node:fs/promises'
import { loadCurrentBRequest } from './current-b-request.mjs'
import { buildJudgmentRequest } from './split-b.mjs'

const here = name => new URL(name, import.meta.url)
const run = process.argv[3] ?? 'c-sinyu-sonnet55'
if (!/^[a-z0-9-]+$/.test(run)) throw Error('Invalid trial directory')
const out = name => here(run + '/' + name)
const read = url => readFile(url, 'utf8')
const save = (name, value) => writeFile(out(name), typeof value === 'string' ? value : JSON.stringify(value, null, 2), {flag:'wx'})
await mkdir(out(''), {recursive:true})
const mode = process.argv[2]
const writingOut = name => out('writing-v2/'+name)

async function writingRequest(judgment) {
  const opening = '지금부터 전해줄 이야기는 너를 이해하는 또 하나의 시선. 루네가 전하는 너만의 이야기야.'
  const reference = await read(here('reference/approved-manuscript.md'))
  const document = await read(here('approved-guidance.md'))
  const guidance = document.split('## ④ 집필 기준')[1]?.split('## 집필 기준 끝')[0]
  if (!guidance?.includes('### 승인본을 집필에 사용하는 방법')) throw Error('승인본 활용 규칙 누락')
  const edits = JSON.parse(await read(out('meaning-edits.private.json')))
  const reviewed = new Map(edits.map(edit => [edit.original, edit.customerConclusion]))
  const handoff = judgment.chapters.map(({id, findings}) => ({
    id, findings: findings.map(({period, meaning, basis, limit}) => ({
      period, customerConclusion: reviewed.get(meaning) ?? meaning, internalNotes: {basis, limit},
    })),
  }))
  const system = [
    'FILUNE 집필 전담. 각 customerConclusion에서 해당 독자에게 전할 내용만 골라 구체적인 생활어로 풀어라. 이미 작성된 의미에 검토자 말투가 섞여 있어도 고객에게 옮기지 않는다. internalNotes는 해당 결론의 범위를 지키는 데만 쓴다. 두 필드가 어긋나면 근거가 지지하는 좁은 범위만 남긴다. 특히 가족의 구체적인 지원이 확인되지 않으면 궁의 작용까지만 쓴다.',
    '승인본은 문체 참고 전문이다. 원고는 한국어 Markdown으로 작성한다. 첫 문구는 '+opening+' 한 문장 한 줄로 도입, 7장, 마무리를 쓴다. 기간과 소제목에도 명리 용어나 한자를 쓰지 않는다. JSON 필드 지시는 결과 형식에 적용하지 않는다.',
    guidance,
  ].join('\n\n')
  return {model:'claude-sonnet-5-5',max_tokens:36000,system,
    messages:[{role:'user',content:[
      {type:'text',text:'<집필_인수인계>'+JSON.stringify(handoff)+'</집필_인수인계>'},
      {type:'text',text:'<문체참고>'+reference+'</문체참고>'},
    ]}]}
}
if (mode === 'judge') {
  const request = buildJudgmentRequest(await loadCurrentBRequest(here('editorial-sinyu-1985/B-request.template.json')))
  const previous = JSON.parse(await read(here('editorial-sinyu-1985/B-judgment-request.private.json')))
  Object.assign(request, {model:'gpt-6.2-sol', reasoning:{effort:'high'}, tools:previous.tools, include:['file_search_call.results'], background:true, store:true, max_output_tokens:20000})
  request.input[0].content += '\n각 장의 의미와 근거를 충분히 상세하게 기술한다. 성격은 해당 일주론을 적극 반영한다. 여성의 부친은 정편재 각각, 자녀는 식상 각각에 대해 용신 중심의 실제 상신·병·구응 작용을 궁에 연결한다. 구체적인 영향이 확인되지 않으면 궁의 작용까지만 쓴다. 가족 사건을 만들어내지 않는다. 문제 해결과 실제 수입을 구별한다. 지정된 9개 원자료에서 각 장에 해당하는 원문을 검색하고 인용한다.'
  const headers = {Authorization:'Bearer ' + process.env.OPENAI_API_KEY, 'Content-Type':'application/json'}
  request.input[0].content += '\nmeaning에는 고객에게 전달할 결론과 실제 생활에 영향을 주는 조건만 작성한다. 내부 근거는 basis에, 추론 한계와 언급을 피할 미확인 사건은 limit에만 적는다. 의미가 근거보다 구체적이지 않은지 확인한다.'
  const endpoint = 'https://api.openai.com/v1/responses'
  let id
  try { id = await read(out('response-id.txt')) } catch (e) { if(e.code !== 'ENOENT') throw e }
  if (!id) {
    const res = await fetch(endpoint,{method:'POST',headers,body:JSON.stringify(request)})
    if (!res.ok) throw Error(res.status + ' ' + (await res.json()).error?.code)
    id = (await res.json()).id
    await save('response-id.txt',id)
  }
  while (true) {
    const res = await fetch(endpoint+'/'+id+'?include[]=file_search_call.results',{headers})
    if (!res.ok) throw Error('OpenAI poll '+res.status)
    const result = await res.json()
    if (result.status === 'completed') {
      await save('gpt-response.private.json',result)
      const judgment = JSON.parse(result.output.find(x=>x.type==='message').content.find(x=>x.type==='output_text').text)
      await save('judgment.private.json',judgment)
      console.log(result.model, judgment.chapters.length, result.usage)
      break
    }
    if (!['queued','in_progress'].includes(result.status)) {
      await rename(out('response-id.txt'),out('attempt-'+id+'.txt'))
      throw Error('GPT judgment '+result.status+': '+(result.error?.code ?? result.incomplete_details?.reason ?? 'unknown'))
    }
    await new Promise(resolve=>setTimeout(resolve,15000))
  }
} else if (mode === 'write' || mode === 'preview') {
  const request = await writingRequest(JSON.parse(await read(out('judgment.private.json'))))
  await mkdir(writingOut(''), {recursive:true})
  if (mode === 'preview') {
    await writeFile(writingOut('request-preview.private.json'),JSON.stringify(request,null,2))
    process.exit(0)
  }
  const res = await fetch('https://api.anthropic.com/v1/messages',{method:'POST',headers:{'x-api-key':process.env.ANTHROPIC_API_KEY,'anthropic-version':'2023-06-01','Content-Type':'application/json'},body:JSON.stringify(request),signal:AbortSignal.timeout(570000)})
  const result = await res.json()
  if (!res.ok) throw Error(res.status+' '+JSON.stringify(result.error))
  await save('writing-v2/claude-response.private.json',result)
  if (result.stop_reason !== 'end_turn') throw Error('Incomplete manuscript: '+result.stop_reason)
  const manuscript = result.content.filter(x=>x.type==='text').map(x=>x.text).join('\n')
  await save('writing-v2/manuscript.md',manuscript)
  console.log(result.model,manuscript.length,result.usage)
} else if (mode === 'finish') {
  const prior = JSON.parse(await read(writingOut('claude-response.private.json')))
  if (prior.stop_reason !== 'max_tokens') throw Error('Expected a truncated response')
  const draft = prior.content.filter(x=>x.type==='text').map(x=>x.text).join('\n')
  const prefix = draft.slice(0,draft.lastIndexOf('\n\n')+2)
  const judgment = JSON.parse(await read(out('judgment.private.json')))
  const request = await writingRequest(judgment)
  const res = await fetch('https://api.anthropic.com/v1/messages',{method:'POST',headers:{'x-api-key':process.env.ANTHROPIC_API_KEY,'anthropic-version':'2023-06-01','Content-Type':'application/json'},body:JSON.stringify({
    model:'claude-sonnet-5-5',max_tokens:8000,
    system:request.system+'\n이번 요청은 이어쓰기다. 원고가 끊긴 대목부터 남은 장과 마무리만 쓴다. 도입과 앞부분을 반복하지 않는다.',
    messages:[{role:'user',content:[...request.messages[0].content,{type:'text',text:'<기존원고>'+prefix+'</기존원고>'}]}]
  }),signal:AbortSignal.timeout(300000)})
  const result = await res.json()
  if (!res.ok || result.stop_reason !== 'end_turn') throw Error('Continuation failed '+res.status+' '+result.stop_reason)
  await save('writing-v2/claude-continuation.private.json',result)
  await save('writing-v2/manuscript.md',prefix+result.content.filter(x=>x.type==='text').map(x=>x.text).join('\n').trim()+'\n')
} else throw Error('Specify judge, preview, write or finish')
