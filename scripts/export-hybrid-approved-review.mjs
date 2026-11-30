import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'vite'

globalThis.fetch = () => { throw new Error('Offline export cannot call an API') }
const directory = 'artifacts/hybrid/offline-review-approved'
const model = 'gpt-6.2-sol'
const json = data => JSON.stringify(data, null, 2)
const fence = (type, text) => ['```' + type, text, '```'].join('\n')
const write = (path, text) => writeFile(`${directory}/${path}`, text + '\n')
const vite = await createServer({ appType: 'custom', logLevel: 'error', server: { middlewareMode: true, hmr: false, ws: false } })
try {
  const [{ buildReadingEvidence }, { prepareReadingRequests, promptVersion, approvedReadingStandard, validateManuscript },
    { buildResponsesRequest }] = await Promise.all([
    vite.ssrLoadModule('/src/lib/reading/hybrid/evidence.ts'),
    vite.ssrLoadModule('/src/lib/reading/hybrid/generate.ts'),
    vite.ssrLoadModule('/src/server/openAIReading.ts'),
  ])
  const fixtures = JSON.parse(await readFile(new URL('./fixtures/byeong-judgment-inputs.json', import.meta.url), 'utf8'))
  const baseline = JSON.parse(await readFile('artifacts/hybrid/offline-review-production/02-reading-evidence.json', 'utf8'))
  const prior = JSON.parse(JSON.stringify(baseline.wireInput), (_, value) =>
    typeof value === 'string' ? baseline.referenceDictionary[value] ?? value : value).evidence
  await mkdir(directory, { recursive: true })
  const summaries = []
  for (const id of ['1985', 'CS-005', 'CS-126', 'CS-127']) {
    const fixture = id === '1985' ? { date: { year: 1985, month: 1, day: 22 }, time: { hour: 14, minute: 22 } } : fixtures[id]
    const referenceTime = id === '1985' ? '2026-11-30T00:00:00Z' : id === 'CS-126' ? '2027-07-15T00:00:00Z' : '2027-01-15T00:00:00Z'
    const evidence = buildReadingEvidence({ locale: 'ko', referenceTime,
      birth: { date: fixture.date, time: { known: true, value: fixture.time }, gender: '女性', timeCorrectionMode: 'none' } })
    if (id === '1985') {
      const adjudicationHash = scopes => createHash('sha256').update(JSON.stringify(
        scopes.map(scope => ({ ...scope, structuralInterpretation: undefined })))).digest('hex')
      assert.equal(adjudicationHash(evidence.scopes), adjudicationHash(prior.scopes), 'Existing 1985 adjudications must match')
      const current = evidence.scopes.find(scope => scope.scope === 'greatLuck' && scope.placement === 'current')
      const next = evidence.scopes.find(scope => scope.scope === 'greatLuck' && scope.placement === 'next')
      const notes = scope => evidence.interpretationKnowledge.applied.filter(note => note.scopeId === scope.id)
      assert.equal(current.structuralInterpretation.earningEnvironment.length, 2)
      for (const subject of ['earning_environment', 'work_and_responsibility', 'wealth_and_work']) {
        assert.ok(notes(current).some(note => note.subject === subject))
      }
      assert.ok(notes(next).some(note => note.id.startsWith('knowledge:combination-relief:')))
      assert.equal(next.guEungStatus, prior.scopes.find(scope => scope.id === next.id).guEungStatus)
      assert.ok(!next.combinationDecisions.some(decision => [decision.sourceId, decision.targetId].some(member =>
        next.stemParticipants.some(stem => stem.id === member && stem.stem === '己'))))
    }
    const requests = prepareReadingRequests(evidence)
    const draft = buildResponsesRequest(model, ...requests.draft())
    const parameters = JSON.parse(draft.body)
    const wireInput = JSON.parse(parameters.input)
    delete parameters.input
    const original = JSON.parse(requests.draft()[2])
    const referenceDictionary = Object.create(null)
    function collectReferences(wire, raw) {
      if (wire && typeof wire === 'object') {
        for (const key of Object.keys(wire)) collectReferences(wire[key], raw[key])
      } else if (typeof wire === 'string' && wire !== raw) {
        if (Object.hasOwn(referenceDictionary, wire)) assert.equal(referenceDictionary[wire], raw)
        referenceDictionary[wire] = raw
      } else assert.equal(wire, raw)
    }
    collectReferences(wireInput, original)
    assert.deepEqual(JSON.parse(JSON.stringify(wireInput), (_, value) =>
      typeof value === 'string' ? referenceDictionary[value] ?? value : value), original)
    assert.deepEqual(draft.expand(), original)
    assert.ok(!Object.hasOwn(evidence, 'birthInput'))

    if (id === '1985') {
      const valid = { greeting: '안녕, 루네야.', chapters: Array.from({ length: 7 }, (_, index) => ({
        id: index + 1, subtitle: '검증 자료', paragraphs: [{ text: `검증 문장 ${index + 1}`, direction: 'undetermined',
          evidenceIds: [evidence.personality.natal.facts[0].id], palaceAndKinshipIds: [], periodScopeIds: [], conditional: true }],
      })) }
      assert.equal(validateManuscript(valid, evidence), true)
      for (const text of ['현재는 좋은 운을 보내고 있어.', '이번 달의 운은 좋아.', '오늘의 운은 좋지 않은 편이야.',
        '전체적으로 유리한 부분이 더 많아.', '새로운 요소의 작용이 제한돼.']) {
        assert.equal(validateManuscript({ ...valid, greeting: text }, evidence), false)
      }
      const review = JSON.parse(buildResponsesRequest(model, ...requests.review({ greeting: '', chapters: [] })).body)
      await write('01-lune-prompt.md', ['# 실제 루네 작성·검증 지침', '## 작성', fence('text', parameters.instructions),
        '## 작성 스키마', fence('json', json(parameters.text)), '## 의미 검증', fence('text', review.instructions),
        '## 의미 검증 스키마', fence('json', json(review.text))].join('\n\n'))
      await write('approved-reading-standard.md', '# 루네 승인 통변 기준\n\n' + approvedReadingStandard)
    }
    await mkdir(`${directory}/${id}`, { recursive: true })
    await write(`${id}/reading-evidence.json`, json({ promptVersion, initialRequestParameters: parameters,
      initialRequestBodyBytes: draft.bytes, wireInput, referenceDictionary }))
    const knowledge = evidence.interpretationKnowledge
    const scopeSummary = evidence.scopes.map(scope => {
      const key = scope.structuralInterpretation
      const people = new Map(scope.stemParticipants.map(stem => [stem.id, stem.stem]))
      const path = item => `${people.get(item.sourceId) ?? item.sourceId} → ${people.get(item.targetId) ?? item.targetId} (${item.action}, ${item.function ?? '미확정'}${item.block ? ', ' + item.block.kind : ''})`
      return [
        `## ${scope.incomingPillar ?? '원국'} · ${scope.scope} · ${scope.placement}`, '',
        `- 적용 기간 ${scope.scope === 'natal' ? '원국 검사용 구간' : scope.publicationPeriod?.join(' ~ ') ?? '미확정'}`,
        `- 천간·지지·종합 ${['stem', 'branch', 'overall'].map(axis => scope.structuralSuccess[axis].grade ?? '미확정').join(' / ')}`,
        `- 용신 ${scope.patternContext.effectiveManifestedYongShen.map(role => role.stem).join(', ') || '투출 없음'}. 월령 격 ${scope.patternContext.branchPattern ?? '미확정'}.`,
        `- 역할 ${scope.roleDecisions.map(role => [role.role, people.get(role.entityId) ?? role.entityId, role.current?.currentFunction].join(' ')).join(' / ') || '확정 역할 없음'}. 병 ${scope.byeongStatus}, 구응 ${scope.guEungStatus}, 감당력 ${scope.capacityBasis?.adequacy ?? '미확정'}.`,
        `- 관살의 실제 경로 ${key.officers.map(officer => [people.get(officer.entityId), officer.tenGod, officer.current, officer.root?.state, ...officer.paths.map(path)].join(' / ')).join(' / ') || '해당 없음'}`,
        `- 천간 도달 경로 ${scope.stemFlow.routes.map(flow => flow.participants.map(id => people.get(id) ?? id).join(' → ')).join(' / ') || '확인된 연쇄 없음'}`,
        `- 지지 확인 경로 ${scope.branchFlow.confirmedRoutes.map(flow => flow.participants.map(id => scope.branchContexts.find(branch => branch.id === id)?.branch ?? id).join(' → ')).join(' / ') || '확인된 연쇄 없음'}`,
        `- 도달 대상에 기록된 손상 연결 ${key.flowReceivers.filter(receiver => receiver.relatedDamageRefs.length)
          .map(receiver => `${people.get(receiver.entityId) ?? scope.branchContexts.find(branch => branch.id === receiver.entityId)?.branch ?? receiver.entityId} (${receiver.relatedDamageRefs.length}개)`).join(' / ') || '해당 없음'}`,
        `- 실제 합 성립과 이후 정지 ${key.stoppedCombinations.map(event => [event.formula ?? '합거', ...event.stoppedPaths.map(path)].join(' / ')).join(' / ') || '해당 없음'}`,
        `- 기술을 활용한 획득 환경 ${key.earningEnvironment.map(path).join(' / ') || '확인된 적용 없음'}`,
        `- 궁성 ${scope.palace.map(palace => [palace.position, palace.branch, palace.tenGod, palace.palaceState?.state, palace.effects.map(effect => effect.effect).join(', ')].filter(Boolean).join(' ')).join(' / ')}`,
        ...key.family.map(person => `- ${({ mother: '어머니', father: '아버지', partner: '배우자', child: '자녀' })[person.referent]} 근거. 궁 ${person.palaceIds.join(', ')}, 천간 ${person.stemIds.map(id => people.get(id) ?? id).join(', ') || '없음'}, 지지 ${person.branchIds.join(', ') || '없음'}.`),
        `- 해결 기제 ${scope.pressureResolution.map(item => item.mechanism).join(', ') || '별도 확인 없음'}. 인정 및 공로 귀속은 개별 Outcome 참조.`,
        `- 운의 일반 후보 ${scope.periodIntent?.generalCandidates.map(item => item.possibleMotives.join('·')).join(' / ') || '해당 없음'}. 실제 목표별 평가 ${scope.periodIntent?.goalAssessments.length ?? 0}개.`,
        ...knowledge.applied.filter(note => note.scopeId === scope.id).map(note => `- 해석 ${note.meaning}`), '',
      ].join('\n')
    })
    await write(`${id}/judgment-review.md`, [
      `# ${id} 일반 유료 경로 판단`, '', `기준 ${evidence.referenceTime}. 생시는 회귀 검증용 입력이다.`, '',
      ...scopeSummary, '## 결과와 해석의 범위', '',
      ...evidence.outcomes.map(item => `- ${item.domain} / ${item.semanticType} / ${item.certainty}`),
      '', '경로의 도달과 최종 집중은 별도다. 기능 정지, 보호 및 손상은 해당 관계의 원본 판정을 따르며, 구체 사건과 공로는 명시된 근거만 쓸 수 있다.',
    ].join('\n'))
    await write(`${id}/expert-knowledge.md`, [`# ${id} 실제 요청에 들어간 전문가 자료`,
      ...knowledge.sourcePassages.map(item => [`## ${item.id}`, item.applicability, item.text].join('\n\n')),
      ...knowledge.applied.map(item => [`## ${item.subject}`, item.meaning, item.sources.join(', ')].join('\n\n')),
    ].join('\n\n'))
    await write(`${id}/knowledge-coverage-report.md`, [`# ${id} 근거 범위`, '',
      `HTTP 본문 ${draft.bytes.toLocaleString('en-US')}바이트. 복원한 참조 ${Object.keys(referenceDictionary).length}개. 외부 호출 0회.`,
      '', `원문 ${knowledge.sourcePassages.length}개, 적용 해석 ${knowledge.applied.length}개, Outcomes ${evidence.outcomes.length}개, 승인 해석 ${evidence.approvedMeanings.length}개.`,
      '', `인용 가능 ID ${original.eligibleCitationIds.length}개. 재물 귀속 관련 근거 ${evidence.wealthAttribution.length}개.`,
      '', '판정이나 해석이 비어 있는 항목은 승인된 미확정 상태를 유지한다. 원고의 실제 품질과 토큰·실비는 미검증이다.',
    ].join('\n'))
    summaries.push(`| ${id} | ${draft.bytes} | ${knowledge.sourcePassages.length} | ${evidence.outcomes.length} |`)
    console.log(id, draft.bytes)
  }
  await write('implementation-report.md', [
    '# 구현 및 회귀 범위', '', '기존 판단 엔진 및 Authority는 변경하지 않았다. scopeEvidence에서 이미 평가된 관살 관계와 가족 표지, 독립 기능의 정지, 실제 기술→재물 경로를 읽어 통변에 연결했다.',
    '', '1985 회귀는 일반 유료 경로의 기존 평가와 새 통변 투영을 비교했다. 癸酉의 재물 획득 환경·재생살 부담·제살을 함께 확인했고, 壬申에서는 유효 합살과 정지한 실제 경로를 확인했다. 구응과 공로 상태는 엔진의 값 그대로 유지했다.',
    '', '| 검증 명식 | HTTP 바이트 | 원문 | Outcome |', '| --- | ---: | ---: | ---: |', ...summaries,
    '', '## 필수 검증 사례의 범위', '',
    '| 항목 | 오프라인 확인 범위 |', '| --- | --- |',
    '| 1–4 | 관살 자체, 뿌리, 방향, 실제 보호·손상·정지 관계를 유용한 역할과 독립적으로 전달한다. 중관·혼잡과 필요한 칠살의 예외는 판단과 지침으로 보존한다. 네 항목의 개별 고객 문장 테스트는 남아 있다. |',
    '| 5–8 | 통근과 감당력의 분리, 기존 압박·약화·정지와 역할 상태를 전달한다. 별도 재활성화나 상신 손상 후 재발은 확정 경로가 있는 판단에 한정하며, 각 변형의 개별 서술은 미검증이다. |',
    '| 9–14 | 도달 대상과 독립 생극·손상을 확인할 수 있다. 기의 우세나 집중을 새로 확정하지 않는다. 모든 십성별 집중과 도움·손해를 재현하는 표본은 부족하다. |',
    '| 15–18 | 1985에서 실제 합살과 이후 정지, 癸酉에서 획득 환경·부담·해결 기제를 함께 단언 테스트했다. 공로는 기존 근거대로 미확정이다. 다른 再生殺 원인 정지 사례의 결과와 고객 문장은 미검증이다. |',
    '| 19–22 | 국소 손상을 별도 근거로 연결하고 종합 길흉·상투어 예시를 구조 검증에서 거부했다. 어머니·아버지 표지를 분리했다. 전체 원고의 장별 의미 반복과 실제 문장 품질은 사용자 검토가 필요하다. |',
    '', '한국어 원고의 체감 품질은 이 오프라인 요청을 활용한 사용자 검토가 필요하다. 외부 OpenAI 호출 0회.',
  ].join('\n'))
} finally {
  await vite.close()
}
