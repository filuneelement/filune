import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'vite'

globalThis.fetch = () => { throw new Error('External requests are disabled in this verification') }
const option = name => {
  const index = process.argv.indexOf(name)
  return index < 0 ? undefined : process.argv[index + 1]
}
const server = await createServer({ appType: 'custom', logLevel: 'error', server: { middlewareMode: true, hmr: false, ws: false } })
const load = name => server.ssrLoadModule('/src/' + name + '.ts')
try {
  const [{ buildReadingEvidence, scopeEvidence }, { runJudgmentCore }, { calculateCanonicalChart },
    { birthReadingContext }, { prepareReadingRequests, promptVersion }, { buildResponsesRequest }] = await Promise.all([
    load('lib/reading/hybrid/evidence'), load('lib/judgment/core/luckScope'), load('lib/canonical/calculateCanonicalChart'),
    load('lib/product/readBirthChart'), load('lib/reading/hybrid/generate'), load('server/openAIReading'),
  ])
  const referenceTime = '2026-12-01T00:00:00.000Z'
  const calculation = birthReadingContext(referenceTime).calculation
  const validity = { periodId: 'branch-coverage', from: { kind: 'exact', instant: referenceTime },
    to: { kind: 'exact', instant: '2027-01-01T00:00:00.000Z' } }
  const observed = new Set()
  for (let month = 1; month <= 12; month++) {
    const canonical = calculateCanonicalChart({ date: { year: 2000, month, day: 16 },
      time: { known: true, value: { hour: 12, minute: 0 } }, timeCorrectionMode: 'none' }, calculation)
    const natal = Object.fromEntries(Object.entries(canonical.chart.pillars).map(([pos, { value }]) =>
      [pos, { stem: { id: pos + ':stem', value: value.stem }, branch: { id: pos + ':branch', value: value.branch } }]))
    const [snapshot] = runJudgmentCore({ executionId: 'branch-coverage', natal, natalValidity: validity,
      natalCombinations: [], stemReachPolicy: 'intervening-control-v1', luck: [] })
    const evidence = scopeEvidence(snapshot, natal.day.stem.value, undefined)
    const branch = evidence.palace.find(item => item.position === 'month')
    const expected = canonical.chart.basicRelations.month.value.relationships
    observed.add(branch.branch)
    assert.deepEqual(branch.calendarHiddenStems, expected.hiddenStems)
    assert.equal(branch.tenGod, expected.mainHiddenTenGod)
    assert.equal(snapshot.patternContext.monthHiddenStemCandidates.find(item => item.sourceClass === 'main').stem,
      expected.mainHiddenStem)
  }
  assert.equal(observed.size, 12)
  const mode = (day, month, year, time) => runJudgmentCore({ executionId: 'manifestation-coverage',
    natalValidity: validity, natalCombinations: [], luck: [], natal: {
      day: { stem: { id: 'day', value: day } },
      month: { stem: { id: 'month', value: day }, branch: { id: 'month-branch', value: month } },
      ...(year && { year: { stem: { id: 'year', value: year } } }),
      ...(time && { time: { stem: { id: 'time', value: time } } }),
    } })[0].patternContext
  assert.equal(mode('癸', '申', '壬').effectiveManifestedYongShen.length, 0)
  assert.equal(mode('癸', '申', '辛', '庚').patternMode, 'proper')
  assert.equal(mode('癸', '申', '辛', '庚').heavenlyPatterns.length, 1)
  assert.equal(mode('癸', '申', '己').patternMode, 'transformed')
  assert.equal(mode('癸', '申', '庚', '戊').patternMode, 'combined')
  assert.equal(mode('癸', '子', '壬').branchPattern, '比肩')
  assert.equal(mode('甲', '卯', '辛').branchPattern, '羊刃')
  const neutralCapacity = (suppliedCapacity) => runJudgmentCore({
    executionId: 'capacity-applicability', natalValidity: validity, natalCombinations: [],
    stemReachPolicy: 'intervening-control-v1',
    natal: {
      day: { stem: { id: 'day', value: '癸' }, branch: { id: 'day-branch', value: '亥' } },
      month: { stem: { id: 'month', value: '壬' }, branch: { id: 'month-branch', value: '子' } },
    },
    natalCapacityEvidence: suppliedCapacity,
    luck: [{ scope: 'greatLuck', pillar: { stem: { id: 'new', value: '壬' },
      branch: { id: 'new-branch', value: '子' } }, validity }],
  })
  assert.equal(neutralCapacity()[0].capacityBasis.adequacy, 'not_applicable')
  const [reviewed, next] = neutralCapacity({ state: 'output_capacity_insufficient', evidenceIds: ['reviewed-natal'] })
  assert.equal(reviewed.capacityBasis.adequacy, 'output_capacity_insufficient')
  assert.equal(next.capacityBasis.adequacy, 'not_applicable')
  const { evaluateRoleEngine } = await load('lib/judgment/core/roleEngine')
  const killing = { id: 'killing', stem: '己', tenGod: '偏官', scope: 'natal', position: 'month' }
  const output = { id: 'output', stem: '甲', tenGod: '傷官', scope: 'monthlyLuck', position: 'luck' }
  const combinationFact = { id: 'combine', source: output, target: killing, action: 'combine' }
  const relationRoles = (direction, necessary = false) => evaluateRoleEngine({
    scope: 'monthlyLuck', stems: [killing, output], pattern: mode('癸', '丑', '己'),
    completeNatal: true, runtime: new Map([[killing.id, 'stopped'], [output.id, 'stopped']]), rootStates: [],
    paths: [{ fact: combinationFact, actual: { direction, structuralEffect: { currentlyEffective: true } } }],
    effectiveCombinations: [{ relation: combinationFact, effect: 'stopped', participants: [killing.id, output.id] }],
    natalFacts: [], policyRoles: { sangShen: [], byeong: [], guEung: [], luckEffects: [] },
    existingRoles: [], existingCurrent: [], conditionalByeong: [],
    requiredControllerIds: new Set(necessary ? [killing.id] : []),
    prior: { roleHistory: [{ roleId: 'main', role: 'YongShen', entityId: killing.id, pathRefs: [] }] },
  })
  assert.deepEqual(relationRoles('favorable').relievedYongShenStops, [{ entityId: killing.id, relationId: combinationFact.id }])
  assert.ok(relationRoles('deferred').incompleteDamageChecks.includes('STOPPED_KILLING_FUNCTION_UNRESOLVED'))
  assert.ok(relationRoles('favorable', true).damagePaths.some(path => path.targetEntityId === killing.id))
  const inputPath = option('--input')
  if (!inputPath) {
    if (process.argv.includes('--export')) throw new Error('--export requires a private --input file')
    console.log('12 branch role tables and manifestation controls passed.')
  } else {
    const evidence = buildReadingEvidence(JSON.parse(await readFile(inputPath, 'utf8')))
    const [natal, great, annual, month, day] = evidence.scopes
    assert.deepEqual([great, annual, month, day].map(scope => scope.incomingPillar), ['戊辰', '丙午', '己亥', '己酉'])
    assert.equal(natal.patternContext.branchPattern, '印綬')
    assert.equal(natal.structuralSuccess.stem.grade, null)
    assert.deepEqual(natal.structuralSuccess.stem.reasonCodes, ['NO_MANIFESTED_STEM_ROLE'])
    assert.deepEqual(natal.structuralSuccess.overall.reasonCodes, ['NO_STEM_GRADE_WITHOUT_MANIFESTATION'])
    const request = JSON.parse(prepareReadingRequests(evidence).draft()[2])
    assert.ok(evidence.versions.authority.every(version => !version.includes('A_rev180')))
    assert.ok(evidence.factIndex.length)
    assert.ok(!('factIndex' in request.evidence))
    assert.ok(!('byeong' in request.evidence.natalJudgments))
    assert.ok(!('guEung' in request.evidence.natalJudgments))
    assert.deepEqual(request.evidence.scopes[0].damagePaths, natal.damagePaths)
    assert.deepEqual(request.evidence.scopes[0].resolutionPaths, natal.resolutionPaths)
    assert.deepEqual(request.evidence.outcomes, evidence.outcomes)
    assert.ok(request.eligibleCitationIds.length)
    console.log('Paid request diagnostic bytes excluded:',
      Buffer.byteLength(JSON.stringify({ ...request.evidence, factIndex: evidence.factIndex }))
      - Buffer.byteLength(JSON.stringify(request.evidence)))
    assert.equal(natal.palace.find(p => p.position === 'month').tenGod, '印綬')
    assert.equal(natal.palace.find(p => p.position === 'time').tenGod, '正財')
    assert.equal(evidence.natalJudgments.hiddenStemAuthority.length, 12)
    assert.ok(evidence.natalJudgments.hiddenStemAuthority.find(entry => entry.branch === '亥').excluded.includes('戊'))
    assert.notEqual(evidence.natalJudgments.hiddenStemAuthority.find(entry => entry.branch === '申').completeness, 'complete')
    assert.equal(evidence.personality.refinement.tenGods.find(item => item.tenGod === '正印').channel, 'month_command')
    const branchPairs = [
      ['申', '子', 'generate'], ['子', '卯', 'generate'], ['卯', '巳', 'generate'],
      ['申', '卯', 'control'], ['子', '巳', 'control'], ['巳', '申', 'control'],
    ]
    for (const [source, target, action] of branchPairs) {
      const candidates = action === 'generate' ? natal.branchDamage.flowEdges : natal.branchDamage.mainActions
      assert.ok(candidates.some(edge => edge.source.branch === source && edge.target.branch === target), source + target)
    }
    assert.ok(natal.branchDamage.flowEdges.some(edge => edge.source.branch === '申' && edge.target.branch === '子' && edge.confirmed))
    assert.ok(natal.branchDamage.mainActions.some(edge => edge.source.branch === '申' && edge.target.branch === '卯' && edge.confirmed))
    assert.ok(natal.branchDamage.mainActions.some(edge => edge.source.branch === '巳' && edge.target.branch === '申' && !edge.confirmed))
    const combination = natal.branchFacts.find(fact => fact.kind === 'six_combination')
    assert.deepEqual(natal.branchRelationEffects.find(effect => effect.relationId === combination.id).interveningBranchIds,
      [natal.palace.find(palace => palace.position === 'day').id])
    assert.ok(natal.formationFacts.some(formation => formation.kind === 'half' && formation.elementStem === '壬'))
    for (const [scope, subject] of [[natal, 'conditional_natal_peer_resource_protection'],
      [natal, 'stopped_father_wealth_function'], [annual, 'active_peer_resource_protection'],
      [evidence.scopes.find(scope => scope.incomingPillar === '庚午'), 'active_peer_resource_protection']]) {
      assert.ok(evidence.interpretationKnowledge.applied.some(note => note.scopeId === scope.id && note.subject === subject), subject)
    }
    const preserved = (scope, stem, position) => scope.stemParticipants.find(item => item.stem === stem && item.position === position)
    assert.equal(preserved(natal, '壬', 'month').currentFunction, 'inactive')
    assert.equal(preserved(natal, '丁', 'time').currentFunction, 'inactive')
    assert.notEqual(preserved(great, '戊', 'luck').currentFunction, 'inactive')
    assert.equal(preserved(month, '甲', 'year').currentFunction, 'inactive')
    assert.ok(day.actualFunctions.some(path => path.structuralEffect?.currentlyEffective && day.stemFacts.some(fact =>
      fact.id === path.relationFactId && fact.action === 'control' && fact.source.scope === 'dailyLuck' && fact.target.dayMaster)))
    assert.ok(annual.actualFunctions.some(path => path.policyId === 'OFF-01' && path.structuralEffect?.currentlyEffective))
    assert.ok(annual.roleDecisions.some(role => role.role === 'SangShen' && annual.stemParticipants.some(stem =>
      stem.id === role.entityId && stem.stem === '丙')))
    assert.ok(great.actualFunctions.some(path => path.policyId === 'OFF-03' && path.byeongCandidate))
    assert.ok(month.branchRelationEffects.some(effect => effect.clashBasis?.protectedParticipantIds.some(id =>
      month.branchContexts.some(branch => branch.id === id && branch.branch === '子'))))
    console.log('Paid chart, 12 branch role tables, distinct stem states, officer policies and carried protection passed.')

    if (process.argv.includes('--export')) {
      const branchConsistency = process.argv.includes('--branch-consistency')
      const directory = 'artifacts/hybrid/' + (branchConsistency ? 'offline-review-blind-1984-female-branch-consistency'
        : 'offline-review-blind-1984-female-corrected')
      await mkdir(directory, { recursive: true })
      const save = (name, data) => writeFile(directory + '/' + name, (typeof data === 'string' ? data : JSON.stringify(data, null, 2)) + '\n')
      const request = prepareReadingRequests(evidence)
      const draft = buildResponsesRequest('gpt-6.2-sol', ...request.draft())
      const review = buildResponsesRequest('gpt-6.2-sol', ...request.review({ greeting: '', chapters: [] }))
      assert.ok(draft.bytes <= 2_000_000 && review.bytes <= 2_000_000)
      const parameters = JSON.parse(draft.body)
      const wireInput = JSON.parse(parameters.input)
      delete parameters.input
      const original = JSON.parse(request.draft()[2])
      const referenceDictionary = Object.create(null)
      function collect(packed, unpacked) {
        if (packed && typeof packed === 'object') {
          for (const key of Object.keys(packed)) collect(packed[key], unpacked[key])
        } else if (typeof packed === 'string' && packed !== unpacked) {
          if (Object.hasOwn(referenceDictionary, packed)) assert.equal(referenceDictionary[packed], unpacked)
          referenceDictionary[packed] = unpacked
        } else assert.equal(packed, unpacked)
      }
      collect(wireInput, original)
      const expand = (wire, dictionary) => JSON.parse(JSON.stringify(wire), (_, value) =>
        typeof value === 'string' ? dictionary[value] ?? value : value)
      assert.deepEqual(expand(wireInput, referenceDictionary), original)
      assert.deepEqual(draft.expand(), original)
      const reviewed = JSON.parse(review.body)
      await save('01-lune-prompt.md', ['# 루네 작성·의미 검증', parameters.instructions, JSON.stringify(parameters.text, null, 2),
        reviewed.instructions, JSON.stringify(reviewed.text, null, 2)].join('\n\n'))
      const priorDir = 'artifacts/hybrid/offline-review-blind-1984-female' + (branchConsistency ? '-corrected' : '')
      const prior = JSON.parse(await readFile(priorDir + '/02-reading-evidence.json', 'utf8'))
      await save('02-reading-evidence.json', { promptVersion, initialRequestBodyBytes: draft.bytes,
        reviewRequestBodyBytesWithEmptyManuscript: review.bytes, parameters, wireInput, referenceDictionary,
        calendarAuditOutsideRequest: prior.calendarAuditOutsideRequest })
      const before = expand(prior.wireInput, prior.referenceDictionary).evidence
      assert.deepEqual(before.chart, evidence.chart)
      const summary = e => ({
        chart: e.chart.pillars, pattern: e.natalJudgments.pattern, expression: e.personality.refinement.tenGods,
        scopes: e.scopes.map(s => ({ scope: s.scope, placement: s.placement, pillar: s.incomingPillar, pattern: s.patternContext,
          grades: s.structuralSuccess, roles: s.roleDecisions, byeong: s.byeongStatus, gueung: s.guEungStatus,
          palace: s.palace, stemParticipants: s.stemParticipants, actualFunctions: s.actualFunctions, combinations: s.combinationDecisions,
          branchDamage: s.branchDamage, branchRelationEffects: s.branchRelationEffects, periodIntent: s.periodIntent })),
      })
      const regressionGrades = []
      const regressionInputPath = option('--regression-inputs')
      if (regressionInputPath) {
        const fixtures = JSON.parse(await readFile(regressionInputPath, 'utf8'))
        for (const id of ['1985-female', '1985-male', 'CS-005', 'CS-126', 'CS-127']) {
          const old = JSON.parse(await readFile(`artifacts/hybrid/offline-review-integrated-final/${id}/reading-evidence.json`, 'utf8'))
          const baseline = expand(old.wireInput, old.referenceDictionary).evidence
          const current = buildReadingEvidence(fixtures[id])
          assert.deepEqual(current.chart, baseline.chart)
          const grades = s => ['stem', 'branch', 'overall'].map(axis => s.structuralSuccess[axis])
          const compared = baseline.scopes.map(s => {
            const match = current.scopes.find(item => item.scope === s.scope && item.placement === s.placement && item.incomingPillar === s.incomingPillar)
            assert.ok(match)
            return { placement: s.placement, scope: s.scope, pillar: s.incomingPillar, before: grades(s), after: grades(match) }
          })
          regressionGrades.push({ id, compared })
          console.log('Compared checkpoint grades', id, compared.length)
        }
      }
      await save('07-before-after.json', { before: summary(before), after: summary(evidence), regressionGrades })
      const knowledge = evidence.interpretationKnowledge
      await save('04-expert-knowledge.md', ['# 실제 요청의 전문가 자료',
        ...knowledge.sourcePassages.map(item => `## ${item.id}\n\n${item.applicability}\n\n${item.text}`),
        '## 적용 해석', ...knowledge.applied.map(note => `- ${note.subject} / ${note.sources.join(', ')}\n  ${note.meaning}`),
      ].join('\n\n'))
      await save('05-knowledge-coverage-report.md', ['# 근거 적용 범위',
        `작성 요청 ${draft.bytes}바이트. 빈 원고 의미 검증 요청 ${review.bytes}바이트. 압축 참조 ${Object.keys(referenceDictionary).length}개를 원본과 대조했다.`,
        `원문 발췌 ${knowledge.sourcePassages.length}개, 적용 해석 ${knowledge.applied.length}개, 인용 가능 ID ${original.eligibleCitationIds.length}개.`,
        '외부 OpenAI 호출 0회. 실제 원고 생성 및 품질 평가는 실행하지 않았다.',
      ].join('\n\n'))
      for (const scope of evidence.scopes) console.log(scope.incomingPillar ?? 'natal', scope.placement,
        ['stem', 'branch', 'overall'].map(axis => scope.structuralSuccess[axis].grade),
        scope.roleDecisions.map(role => [role.role, scope.stemParticipants.find(stem => stem.id === role.entityId)?.stem,
          role.current?.currentFunction]), scope.byeongStatus, scope.guEungStatus)
      console.log('request', draft.bytes, 'refs', Object.keys(referenceDictionary).length)
    }
  }
} finally {
  await server.close()
}
