import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { Solar } from 'lunar-typescript'
import { createServer } from 'vite'

globalThis.fetch = () => { throw new Error('Offline export attempted a network request') }
const closure = process.argv.includes('--interpretation-closure')
const checkManuscripts = process.argv.includes('--check-manuscripts')
const checkCrossChart = checkManuscripts || process.argv.includes('--check-cross-chart')
const crossChart = checkCrossChart || process.argv.includes('--cross-chart')
const directory = new URL(crossChart ? '../artifacts/hybrid/offline-review-cross-chart/'
  : closure ? '../artifacts/hybrid/offline-review-interpretation-closure/'
  : '../artifacts/hybrid/offline-review-final-hybrid/', import.meta.url)
const cPath = process.argv.find(arg => arg.startsWith('--prompt-c='))?.slice('--prompt-c='.length)
const cSchemaPath = process.argv.find(arg => arg.startsWith('--schema-c='))?.slice('--schema-c='.length)
const inputPath = process.argv.find(arg => arg.startsWith('--input='))?.slice('--input='.length)
const outputPath = process.argv.find(arg => arg.startsWith('--output='))?.slice('--output='.length)
assert.ok(!inputPath || outputPath && !crossChart && !closure, 'Use --input and --output together for a new offline request')
const cPrompt = cPath ? await readFile(cPath, 'utf8') : undefined
const cSchema = cSchemaPath ? JSON.parse(await readFile(cSchemaPath, 'utf8')) : undefined
const read = path => readFile(new URL(path, import.meta.url), 'utf8')
const print = value => JSON.stringify(value, null, 2)
const comparisonC = crossChart && {
  prompt: await read('../artifacts/hybrid/comparison-input/FILUNE-C-prompt.md'),
  schema: JSON.parse(await read('../artifacts/hybrid/comparison-input/FILUNE-C-schema.json')),
  test: JSON.parse(await read('../artifacts/hybrid/comparison-input/FILUNE-reading-test-C.json')),
}
if (comparisonC) {
  assert.equal(comparisonC.test.parameters.instructions, comparisonC.prompt)
  assert.deepEqual(comparisonC.test.parameters.text.format.schema, comparisonC.schema)
}
const primary = (await read('../src/docs/source/primary/07-사주풀이예시.md')).split(/\r?\n/u)
const control = JSON.parse(await read('./fixtures/byeong-judgment-inputs.json'))['CS-005']
const cases = [
  { id: 'CS-005', gender: '女性', date: control.date, time: control.time, referenceTime: '2027-01-15T00:00:00Z',
    pillars: ['甲辰', '丙寅', '戊子', '壬戌'], source: [462, 482] },
  { id: 'SRC-07-0538', gender: '男性', pillars: ['癸亥', '己未', '癸亥', '癸丑'],
    referenceTime: '2026-12-01T00:00:00Z', source: [538, 556] },
  { id: 'SRC-07-0938', gender: '女性', pillars: ['庚午', '戊寅', '癸亥', '甲寅'],
    referenceTime: '2025-06-10T00:00:00Z', source: [938, 951] },
]

const vite = await createServer({ appType: 'custom', logLevel: 'error',
  server: { middlewareMode: true, hmr: false, ws: false } })
const load = name => vite.ssrLoadModule('/src/' + name + '.ts')
const normalize = value => value.replace(/[\s\p{P}]/gu, '')
try {
  const [{ buildReadingEvidence }, { prepareReadingRequests, promptVersion, validateManuscript, normalizePalaceCitationIds }, { buildResponsesRequest }] = await Promise.all([
    load('lib/reading/hybrid/evidence'), load('lib/reading/hybrid/generate'), load('server/openAIReading'),
  ])
  const { publicationFacts, contradictsPublicationFacts } = await load('lib/reading/hybrid/publicationFacts')
  if (inputPath) {
    const input = JSON.parse(await readFile(inputPath, 'utf8'))
    const parts = prepareReadingRequests(buildReadingEvidence(input)).draft()
    const call = buildResponsesRequest('gpt-6.2-sol', ...parts)
    const { input: packed, ...parameters } = JSON.parse(call.body)
    const wireInput = JSON.parse(packed)
    const referenceDictionary = Object.create(null)
    JSON.stringify(wireInput, (key, value) => {
      if (typeof value === 'string' && /^@ref_*[a-z0-9]+$/u.test(value)) {
        const original = call.restore(JSON.stringify({ evidenceIds: [value] })).evidenceIds[0]
        if (original !== value) referenceDictionary[value] = original
      }
      return value
    })
    assert.deepEqual(JSON.parse(packed, (_, value) => typeof value === 'string' ? referenceDictionary[value] ?? value : value),
      JSON.parse(parts[2]))
    await writeFile(outputPath, print({ promptVersion, parameters, wireInput, referenceDictionary }) + '\n', { flag: 'wx' })
    console.log('Offline paid request written', outputPath, call.bytes)
  }
  if (!inputPath) await mkdir(directory, { recursive: true })
  for (const fixture of inputPath ? [] : cases) {
    const { id, gender, pillars, referenceTime, source: [first, last] } = fixture
    const dates = fixture.date ? [] : Solar.fromBaZi(...pillars, 2, 1900)
    if (!fixture.date) assert.equal(dates.length, 1, id + ' representative calendar match')
    const date = fixture.date ?? { year: dates[0].getYear(), month: dates[0].getMonth(), day: dates[0].getDay() }
    const time = fixture.time ?? { hour: dates[0].getHour(), minute: 0 }
    const evidence = buildReadingEvidence({ locale: 'ko', referenceTime,
      birth: { date, time: { known: true, value: time }, gender, timeCorrectionMode: 'none' } })
    assert.deepEqual(['year', 'month', 'day', 'time'].map(key => evidence.chart.pillars[key].value.ganZhi), pillars)
    const requestParts = prepareReadingRequests(evidence).draft()
    const draft = buildResponsesRequest('gpt-6.2-sol', ...requestParts)
    if (cSchema) assert.deepEqual(cSchema, requestParts[3], 'Comparison C must use the same output schema')
    const comparison = closure && cPrompt
      ? buildResponsesRequest('gpt-6.2-sol', requestParts[0], cPrompt, requestParts[2], requestParts[3])
      : undefined
    const before = JSON.parse(await read('../artifacts/hybrid/offline-review-source-first-blind/' + id + '-02-reading-evidence.json'))
    assert.equal(before.promptVersion, 'lune-hybrid-11')
    const legacy = buildResponsesRequest('gpt-6.2-sol', requestParts[0], before.parameters.instructions, requestParts[2], requestParts[3])
    assert.equal(JSON.parse(legacy.body).input, JSON.parse(draft.body).input)
    assert.ok(draft.bytes <= 2_000_000, id + ' paid request budget')
    const { input, ...parameters } = JSON.parse(draft.body)
    const wireInput = JSON.parse(input)
    const full = draft.expand()
    assert.deepEqual(full, JSON.parse(prepareReadingRequests(evidence).draft()[2]))
    assert.deepEqual(full.feedback, [])
    assert.equal(full.evidence.confirmedCustomerContext, undefined)
    assert.deepEqual(full.evidence.confirmedCustomerGoals, [])
    if (closure) {
      const previous = JSON.parse(await read('../artifacts/hybrid/offline-review-final-hybrid/' + id + '-02-reading-evidence.json'))
      const original = JSON.parse(JSON.stringify(previous.wireInput), (_, value) =>
        typeof value === 'string' ? previous.referenceDictionary[value] ?? value : value)
      const judgment = ['patternContext', 'structuralSuccess', 'roleDecisions', 'damagePaths', 'capacityBasis',
        'stemFacts', 'actualFunctions', 'branchFacts', 'branchFlow', 'palace', 'formationFacts']
      assert.equal(original.evidence.scopes.length, full.evidence.scopes.length)
      for (const [index, scope] of full.evidence.scopes.entries()) {
        for (const key of judgment) assert.deepEqual(scope[key], original.evidence.scopes[index][key], id + ':' + key)
      }
      assert.deepEqual(full.evidence.outcomes, original.evidence.outcomes)
      const registry = new Set(full.eligibleCitationIds)
      const interpretation = (payload, scopeId) => payload.evidence.interpretationKnowledge.applied
        .filter(note => note.scopeId === scopeId && /^(branch_earning_opportunity|period_earning_activity|officer_work_friction|palace_protective_role|earning_environment)$/.test(note.subject))
      const changes = full.evidence.scopes.map(scope => {
        const before = interpretation(original, scope.id)
        const after = interpretation(full, scope.id)
        if (scope.publicationPeriod || scope.scope === 'natal') for (const note of after) {
          assert.ok(note.basisIds.some(ref => registry.has(ref)), note.id + ': missing citable basis')
        }
        return { scopeId: scope.id, scope: scope.scope, placement: scope.placement, pillar: scope.incomingPillar, before, after }
      })
      if (id === 'SRC-07-0938') {
        for (const scope of full.evidence.scopes.slice(0, 3)) {
          assert.ok(scope.structuralInterpretation.branchEarning.length)
          assert.ok(interpretation(full, scope.id).some(note => note.subject === 'branch_earning_opportunity'))
        }
        assert.ok(full.evidence.scopes[2].periodIntent.candidates.some(candidate => candidate.sourceId === 'primary-07:L946-L949'))
        assert.ok(interpretation(full, full.evidence.scopes[2].id).some(note => note.subject === 'period_earning_activity'))
      }
      const comparisonBody = comparison && JSON.parse(comparison.body)
      if (comparisonBody) {
        assert.equal(comparisonBody.input, input)
        assert.deepEqual(comparisonBody.text, parameters.text)
        await writeFile(new URL(id + '-C-lune-prompt.md', directory), cPrompt)
        await writeFile(new URL(id + '-D-request.json', directory), comparison.body)
      }
      await writeFile(new URL(id + '-03-interpretation-before-after.json', directory), print({
        judgmentUnchanged: judgment, outcomesUnchanged: true,
        beforeBytes: previous.initialRequestBodyBytes, afterProductionBytes: draft.bytes,
        comparisonDBytes: comparison?.bytes, cPromptAvailable: Boolean(cPrompt), changes,
      }) + '\n')
    }
    for (const [index, scope] of evidence.scopes.entries()) {
      const wireScope = full.evidence.scopes[index]
      assert.equal(wireScope.branchDamage.flowEdges, undefined)
      for (const edge of scope.branchDamage.flowEdges ?? []) {
        const projected = wireScope.branchFlow.edges.find(item => item.id === edge.id)
        assert.deepEqual(projected, JSON.parse(JSON.stringify({
          id: edge.id, sourceId: edge.source.id, targetId: edge.target.id,
          reachable: edge.reachable, confirmed: edge.confirmed, evidenceRefs: edge.evidenceRefs,
          sourceRestrictionRefs: edge.sourceRestrictionRefs,
        })))
        assert.ok(wireScope.branchContexts.some(item => item.id === edge.source.id))
        assert.ok(wireScope.branchContexts.some(item => item.id === edge.target.id))
      }
    }
    const referenceDictionary = Object.create(null)
    function collect(packed, unpacked) {
      if (packed && typeof packed === 'object') {
        for (const key of Object.keys(packed)) collect(packed[key], unpacked[key])
      } else if (typeof packed === 'string' && packed !== unpacked) {
        if (Object.hasOwn(referenceDictionary, packed)) assert.equal(referenceDictionary[packed], unpacked)
        referenceDictionary[packed] = unpacked
      }
    }
    collect(wireInput, full)
    assert.deepEqual(JSON.parse(input, (_, value) => typeof value === 'string' ? referenceDictionary[value] ?? value : value), full)
    const request = normalize(JSON.stringify(full))
    for (const [sourceFirst, sourceLast] of crossChart ? cases.map(item => item.source) : [[first, last]]) {
      for (const line of primary.slice(sourceFirst - 1, sourceLast)) {
        const text = normalize(line)
        if (text.length >= 24) assert.ok(!request.includes(text.slice(0, 24)), id + ' contains a validation source answer')
      }
      for (const { id: passage } of full.evidence.interpretationKnowledge.sourcePassages) {
        const match = /^primary-07:L(\d+)-L(\d+)$/u.exec(passage)
        assert.ok(!match || Number(match[2]) < sourceFirst || Number(match[1]) > sourceLast, id + ' contains a validation source excerpt')
      }
    }
    if (id === 'CS-005') {
      const natal = evidence.scopes[0]
      const attack = natal.stemFacts.find(fact => fact.action === 'control'
        && fact.source.position === 'time' && fact.target.position === 'month')
      const attackFunction = natal.actualFunctions.find(actual => actual.relationFactId === attack?.id)
      assert.equal(attackFunction?.structuralEffect?.blockedBy?.kind, 'intervening_control')
      const day = evidence.scopes.find(scope => scope.scope === 'dailyLuck' && scope.placement === 'current')
      const feed = day?.stemFacts.find(fact => fact.action === 'generate' && fact.source.position === 'time'
        && fact.target.stem === '甲' && fact.target.scope === 'dailyLuck')
      assert.ok(day?.actualFunctions.some(actual => actual.relationFactId === feed?.id
        && actual.structuralEffect?.currentlyEffective))
      const pressure = day.stemFacts.find(fact => fact.action === 'control'
        && fact.source.id === feed.target.id && fact.target.dayMaster)
      assert.equal(day.actualFunctions.find(actual => actual.relationFactId === pressure?.id)
        ?.structuralEffect?.blockedBy?.kind, 'active_protection')
      const help = evidence.interpretationKnowledge.applied.find(note => note.scopeId === natal.id
        && note.subject === 'palace_protective_role' && note.meaning.includes('children'))
      assert.ok(help?.basisIds.every(ref => full.eligibleCitationIds.includes(ref)))
    } else if (id === 'SRC-07-0538') {
      const [natal, great] = evidence.scopes
      assert.equal(natal.capacityBasis.adequacy, 'killing_capacity_adequate')
      assert.ok(natal.branchDamage.paths.some(path => path.damagedFunction === 'branch_killing_pressure'))
      assert.ok(natal.branchFacts.some(fact => fact.kind === 'half_combination'))
      assert.ok(!natal.formationFacts.some(fact => fact.elementStem === '甲'))
      assert.ok(great.formationFacts.some(fact => fact.kind === 'three' && fact.elementStem === '甲'))
    } else {
      const [natal, , annual] = evidence.scopes
      assert.ok(natal.branchDamage.flowEdges.some(edge => edge.confirmed && edge.source.branch === '寅' && edge.target.branch === '午'))
      assert.ok(annual.branchDamage.mainActions.some(edge => edge.confirmed && edge.source.scope === 'greatLuck'
        && edge.source.branch === '亥' && edge.target.branch === '巳'))
      assert.ok(annual.branchDamage.paths.some(path => path.damagedFunction === 'branch_wealth'))
    }
    if (comparisonC) {
      const baseline = JSON.parse(await read('../artifacts/hybrid/offline-review-interpretation-closure/' + id + '-02-reading-evidence.json'))
      const historical = id === 'SRC-07-0938'
        ? JSON.parse(await read('../artifacts/hybrid/offline-review-interpretation-closure/FILUNE-reading-test-D.json'))
        : baseline
      assert.deepEqual(historical.wireInput, baseline.wireInput)
      const beforeFull = JSON.parse(JSON.stringify(historical.wireInput), (_, value) =>
        typeof value === 'string' ? baseline.referenceDictionary[value] ?? value : value)
      for (const key of ['chart', 'scopes', 'outcomes', 'approvedMeanings', 'natalJudgments', 'wealthAttribution', 'eventTiming']) {
        assert.deepEqual(full.evidence[key], beforeFull.evidence[key], id + ': ' + key)
      }
      if (checkCrossChart && id !== 'SRC-07-0938') {
        const prior = JSON.parse(await read('../artifacts/hybrid/offline-review-cross-chart/FILUNE-reading-test-' + id + '.json'))
        const previous = JSON.parse(JSON.stringify(prior.wireInput), (_, value) =>
          typeof value === 'string' ? prior.referenceDictionary[value] ?? value : value)
        for (const key of ['chart', 'scopes', 'outcomes', 'approvedMeanings', 'natalJudgments', 'wealthAttribution', 'eventTiming']) {
          assert.deepEqual(full.evidence[key], previous.evidence[key], id + ' previous cross-chart: ' + key)
        }
        assert.ok(previous.eligibleCitationIds.every(ref => full.eligibleCitationIds.includes(ref)))
        if (checkManuscripts) {
          const facts = publicationFacts(previous.evidence)
          const expectedErrors = id === 'CS-005' ? ['4.6', '7.2']
            : ['2.3', '5.3', '6.2', '7.1', '7.2', '7.4', '7.5', '7.6', '7.7', '7.9']
          const formatDate = date => {
            const [year, month, day] = date.split('-')
            return `${year}년 ${Number(month)}월 ${Number(day)}일`
          }
          for (const suffix of ['-manuscript', '']) {
            const name = 'FILUNE-reading-' + id + suffix + '.json'
            const stored = JSON.parse(await read('../artifacts/hybrid/offline-review-cross-chart/manuscripts/' + name))
            const errors = []
            let scopedPalaceIds = 0
            const manuscript = { ...stored, chapters: stored.chapters.map(chapter => ({
              ...chapter, paragraphs: chapter.paragraphs.map(paragraph => {
                const resolve = ids => ids.map(ref => prior.referenceDictionary[ref] ?? ref)
                return { ...paragraph, evidenceIds: resolve(paragraph.evidenceIds),
                  periodScopeIds: resolve(paragraph.periodScopeIds), palaceAndKinshipIds: resolve(paragraph.palaceAndKinshipIds) }
              }),
            })) }
            assert.equal(manuscript.chapters.length, 7)
            for (const chapter of manuscript.chapters) {
              for (const [index, paragraph] of chapter.paragraphs.entries()) {
                const { text, evidenceIds, periodScopeIds, palaceAndKinshipIds } = paragraph
                assert.ok(evidenceIds.length && evidenceIds.every(ref => previous.eligibleCitationIds.includes(ref)))
                assert.ok(periodScopeIds.every(ref => facts.some(fact => fact.scopeId === ref)))
                for (const ref of palaceAndKinshipIds) {
                  const direct = previous.evidence.scopes.some(scope => scope.palace.some(palace => palace.id === ref))
                    || previous.evidence.outcomes.some(outcome => outcome.domain === 'relationship' && outcome.id === ref)
                  if (direct) continue
                  assert.ok(previous.scopedCitationIndex.some(item => item.id === ref && item.kind === 'palace'))
                  scopedPalaceIds++
                }
                if (!contradictsPublicationFacts(text, periodScopeIds, facts)) continue
                errors.push(chapter.id + '.' + (index + 1))
                let corrected = text.replace('지지에서는 미토가 추가돼', '지지에서는 유금이 추가돼')
                for (const fact of facts.filter(fact => periodScopeIds.includes(fact.scopeId))) {
                  corrected = corrected.replaceAll(formatDate(fact.startUtcDate), formatDate(fact.startLocalDate))
                    .replaceAll(formatDate(fact.endUtcDateExclusive), formatDate(fact.endLocalDateExclusive))
                }
                assert.ok(!contradictsPublicationFacts(corrected, periodScopeIds, facts), name + ': corrected ' + errors.at(-1))
                paragraph.text = corrected
              }
            }
            assert.deepEqual(errors, suffix ? expectedErrors : [], name)
            const corrected = normalizePalaceCitationIds(manuscript, evidence)
            const residualAliases = corrected.chapters.flatMap(chapter => chapter.paragraphs)
              .flatMap(paragraph => paragraph.palaceAndKinshipIds).filter(ref => ref.startsWith('palace:')).length
            assert.equal(residualAliases, 0, name + ': original scoped aliases must resolve uniquely')
            console.log(name, { factConflicts: errors, scopedPalaceIds, residualAliases,
              passesFullPublicationAfterFactAndIdCorrections: validateManuscript(corrected, evidence) })
          }
        }
      }
      assert.deepEqual(full.scopedCitationIndex, beforeFull.scopedCitationIndex)
      const allowed = new Set(full.eligibleCitationIds)
      assert.ok(beforeFull.eligibleCitationIds.every(ref => allowed.has(ref)))
      assert.equal(allowed.size, full.eligibleCitationIds.length)
      for (const chapter of full.evidence.writingGuide.chapters) {
        assert.ok(chapter.semanticUnitIds.every(ref => allowed.has(ref)))
        assert.ok(chapter.structuralExplanationIds.every(ref => full.evidence.approvedMeanings.some(unit => unit.id === ref)))
        for (const mapping of chapter.mappings) {
          assert.ok(allowed.has(mapping.id) && mapping.basisIds.length && mapping.basisIds.every(ref => allowed.has(ref)))
          const note = full.evidence.interpretationKnowledge.applied.find(note => note.id === mapping.id)
          assert.ok(note?.sources.length && mapping.basisIds.every(ref => note.basisIds.includes(ref)))
        }
      }
      const reviewed = JSON.parse(prepareReadingRequests(evidence).review({ greeting: '', chapters: [] })[2])
      assert.deepEqual(reviewed.eligibleCitationIds, full.eligibleCitationIds)
      assert.deepEqual(reviewed.evidence.semanticUnits, beforeFull.evidence.semanticUnits)
      for (const period of full.evidence.writingGuide.periods) {
        const scope = full.evidence.scopes.find(scope => scope.id === period.scopeId)
        assert.ok(scope?.publicationPeriod?.every(date => Number.isFinite(Date.parse(date))))
        if (period.activityCandidateId) assert.ok(allowed.has(period.activityCandidateId) && scope.periodIntent.candidates.length)
        assert.ok((period.mechanismIds ?? []).every(ref => allowed.has(ref)))
      }
      const scope = pillar => full.evidence.scopes.find(scope => scope.scope === 'greatLuck' && scope.incomingPillar === pillar)
      const expectMechanisms = (pillar, subjects) => {
        const selected = scope(pillar)
        const period = full.evidence.writingGuide.periods.find(period => period.scopeId === selected.id)
        const notes = full.evidence.interpretationKnowledge.applied.filter(note => period.mechanismIds.includes(note.id))
        assert.ok(subjects.every(subject => notes.some(note => note.subject === subject)), id + ': ' + pillar)
      }
      if (id === 'CS-005') {
        expectMechanisms('甲子', ['childhood_wealth_pressure', 'wealth_and_work'])
        expectMechanisms('庚申', ['incoming_skill_checks_pressure', 'wealth_and_work'])
        expectMechanisms('己未', ['killing_functions_stopped', 'wealth_and_work'])
        expectMechanisms('戊午', ['formed_resource_support', 'wealth_and_work'])
      }
      if (id === 'SRC-07-0538') {
        expectMechanisms('乙卯', ['incoming_skill_checks_pressure'])
        expectMechanisms('戊午', ['childhood_wealth_pressure', 'peer_checks_wealth_pressure'])
        expectMechanisms('丁巳', ['childhood_wealth_pressure', 'peer_checks_wealth_pressure'])
        for (const subject of ['peer_support_limits', 'absence_of_stem_wealth_feed']) {
          assert.ok(full.evidence.writingGuide.chapters.some(chapter => chapter.mappings.some(note => note.subject === subject)))
        }
        for (const [locale, wrongDay, wrongBranch, correctDay, utcDay] of [
          ['ko', '2026년 11월 30일은 기유일이야.', '기유일의 지지는 未야.', '2026년 12월 1일은 기유일이야.', '2026년 11월 30일 UTC부터 기유일이 시작해.'],
          ['ja', '2026年11月30日は己酉日です。', '己酉日の支は未です。', '2026年12月1日は己酉日です。', '2026年11月30日 UTCに己酉日が始まる。'],
          ['en', '30 November 2026 is the 己酉 day.', 'For the 己酉 day, the day branch is 未.', '1 December 2026 is the 己酉 day.', 'The 己酉 day starts on 30 November 2026 UTC.'],
        ]) {
          const facts = publicationFacts({ ...evidence, locale })
          const day = facts.find(fact => fact.scope === 'dailyLuck')
          assert.equal(day.pillar, '己酉')
          assert.equal(day.startLocalDate, '2026-12-01')
          assert.equal(day.endLocalDateExclusive, '2026-12-02')
          const cited = [day.scopeId, scope('乙卯').id]
          for (const wrong of [wrongDay, wrongBranch]) assert.ok(contradictsPublicationFacts(wrong, cited, facts), wrong)
          for (const correct of [correctDay, utcDay, '기유일에는 원국 월지 未와 달라.', '기유일과 함께 乙卯와 원국 未의 작용도 봐.',
            '기유일엔 2026년 12월 3일 약속을 준비할 수 있어.', 'The 己酉 day ends on 1 December 2026.']) {
            assert.ok(!contradictsPublicationFacts(correct, cited, facts), correct)
          }
          assert.ok(contradictsPublicationFacts('乙卯 begins on 3 April 2022.', cited, facts))
          assert.ok(!contradictsPublicationFacts('乙卯 begins on 4 April 2022.', cited, facts))
        }
        const day = full.evidence.publicationFacts.find(fact => fact.scope === 'dailyLuck')
        const sample = {
          greeting: '루네야.',
          chapters: Array.from({ length: 7 }, (_, index) => ({
            id: index + 1, subtitle: '흐름',
            paragraphs: [{ text: `${index + 1}번 이야기를 살펴봐.`, direction: 'neutral', conditional: true,
              evidenceIds: [day.scopeId], periodScopeIds: [day.scopeId], palaceAndKinshipIds: [] }],
          })),
        }
        const paragraph = sample.chapters[6].paragraphs[0]
        paragraph.text = '2026년 12월 1일은 기유일이야.'
        assert.ok(validateManuscript(sample, evidence))
        const natal = full.evidence.scopes.find(scope => scope.scope === 'natal')
        const palaceAlias = full.scopedCitationIndex.find(item => item.scopeId === natal.id && item.kind === 'palace')
        const wrongScopeAlias = full.scopedCitationIndex.find(item => item.scopeId === scope('乙卯').id && item.kind === 'palace')
        paragraph.palaceAndKinshipIds = [palaceAlias.subjectId]
        assert.ok(validateManuscript(sample, evidence))
        paragraph.palaceAndKinshipIds = [palaceAlias.id]
        assert.ok(!validateManuscript(sample, evidence))
        assert.ok(validateManuscript(normalizePalaceCitationIds(sample, evidence), evidence))
        const ambiguous = { ...evidence, scopes: [...evidence.scopes, evidence.scopes.find(item => item.id === natal.id)] }
        assert.deepEqual(normalizePalaceCitationIds(sample, ambiguous), sample)
        paragraph.palaceAndKinshipIds = [wrongScopeAlias.id]
        assert.ok(!validateManuscript(normalizePalaceCitationIds(sample, evidence), evidence))
        paragraph.palaceAndKinshipIds = [day.scopeId]
        assert.ok(!validateManuscript(normalizePalaceCitationIds(sample, evidence), evidence))
        paragraph.palaceAndKinshipIds = []
        paragraph.periodScopeIds = [scope('乙卯').id]
        assert.ok(!validateManuscript(sample, evidence))
        paragraph.periodScopeIds = [day.scopeId]
        paragraph.text = '2026년 11월 30일은 기유일이야.'
        assert.ok(!validateManuscript(sample, evidence))
        paragraph.text = '기유일의 가지는 未야.'
        assert.ok(!validateManuscript(sample, evidence))
      }
      assert.deepEqual(comparisonC.schema, requestParts[3])
      const model = comparisonC.test.parameters.model
      const formatted = buildResponsesRequest(model, requestParts[0], comparisonC.prompt, requestParts[2], comparisonC.schema)
      const { input: packed, ...settings } = JSON.parse(formatted.body)
      assert.deepEqual(settings, comparisonC.test.parameters)
      assert.equal(packed, input)
      const originalId = full.eligibleCitationIds.find(ref => Object.values(referenceDictionary).includes(ref))
      const wireId = wireInput.eligibleCitationIds[full.eligibleCitationIds.indexOf(originalId)]
      assert.ok(wireId && originalId && wireId !== originalId)
      assert.deepEqual(formatted.restore(JSON.stringify({ evidenceIds: [wireId] })), { evidenceIds: [originalId] })
      if (id !== 'SRC-07-0938' && !checkCrossChart) {
        await writeFile(new URL('FILUNE-reading-test-' + id + '.json', directory), print({
          parameters: settings, wireInput, referenceDictionary,
        }) + '\n')
      } else if (id === 'SRC-07-0938') {
        for (const subject of ['officer_work_friction', 'branch_earning_opportunity', 'period_earning_activity']) {
          assert.ok(full.evidence.writingGuide.chapters.some(chapter => chapter.mappings.some(note => note.subject === subject)))
        }
        assert.ok(full.evidence.writingGuide.periods.some(period => period.activityRefs?.length && period.interferenceIds.length))
      }
      const priorBytes = Buffer.byteLength(JSON.stringify({ ...settings, input: JSON.stringify(historical.wireInput) }))
      console.log(id, { judgmentAndOutcomesUnchanged: true, beforeBytesWithC: priorBytes, afterBytesWithC: formatted.bytes,
        linkedMappings: full.evidence.writingGuide.chapters.map(chapter => chapter.mappings.length),
        previousCitationIds: beforeFull.eligibleCitationIds.length, citationIds: allowed.size })
      continue
    }
    await writeFile(new URL(id + '-01-lune-prompt.md', directory), parameters.instructions + '\n')
    await writeFile(new URL(id + '-01-lune-prompt-legacy.md', directory), before.parameters.instructions + '\n')
    await writeFile(new URL(id + '-02-reading-evidence.json', directory), print({
      promptVersion, initialRequestBodyBytes: draft.bytes, previousRequestBodyBytes: before.initialRequestBodyBytes,
      sameEvidenceLegacyPromptBytes: legacy.bytes, parameters, wireInput, referenceDictionary,
    }) + '\n')
    console.log(id, date, time, evidence.scopes[0].patternContext.branchPattern,
      evidence.scopes.slice(1, 5).map(scope => scope.incomingPillar), draft.bytes)
  }
} finally {
  await vite.close()
}
