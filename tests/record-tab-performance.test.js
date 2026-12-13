const assert = require('node:assert/strict')
const test = require('node:test')

test('record performance fixture builds bounded multi-month data and deterministic thresholds', async () => {
  const { buildRecords, median, shouldLazyMount, performanceDecision } = await import('./tools/recordTabPerformance.mjs')
  for (const total of [500, 1000]) {
    const records = buildRecords(total, '2026-11-27')
    assert.equal(records.periods.length + records.memories.length, total)
    assert.ok(new Set(records.memories.map(record => record.date.slice(0, 7))).size >= 24)
    assert.ok(new Set(records.periods.map(record => record.startDate.slice(0, 7))).size >= 24)
    assert.ok(records.periods.every(record => record._id.startsWith('standin-')))
    assert.ok(records.memories.every(record => record._id.startsWith('standin-')))
  }
  assert.equal(median([5, 1, 3]), 3)
  assert.equal(median([10, 2, 4, 8]), 6)
  assert.equal(shouldLazyMount({ readyMs: 1500, segmentMs: 300 }), false)
  assert.equal(shouldLazyMount({ readyMs: 1500.01, segmentMs: 100 }), true)
  assert.equal(shouldLazyMount({ readyMs: 100, segmentMs: 300.01 }), true)
  assert.equal(performanceDecision({ readyMs: 1600, segmentMs: 100 }, 'eager'), 'lazy-mount-required')
  assert.equal(performanceDecision({ readyMs: 1600, segmentMs: 100 }, 'lazy'), 'lazy-mounted-above-threshold')
  assert.equal(performanceDecision({ readyMs: 100, segmentMs: 100 }, 'lazy'), 'keep-mounted')
})

test('record performance counts list requests by phase, including failed switches but excluding interception probes', async () => {
  const { listRequestsSince } = await import('./tools/recordTabPerformance.mjs')
  const log = [
    { seq: 1, name: 'dataOp', action: 'list', collection: 'periods', outcome: 'ok' },
    { seq: 2, name: 'dataOp', action: 'list', collection: 'memories', outcome: 'ok' },
    { seq: 3, name: 'dataOp', action: 'list', collection: 'periods', outcome: 'ok' },
    { seq: 4, name: 'getMyRoom' }
  ]
  assert.deepEqual(listRequestsSince(log, 1), { periods: 1, memories: 1, total: 2 })
  assert.deepEqual(listRequestsSince(log, 3), { periods: 0, memories: 0, total: 0 })
  log.push({ seq: 5, name: 'dataOp', action: 'list', collection: 'memories', outcome: 'reject' })
  assert.deepEqual(listRequestsSince(log, 3), { periods: 0, memories: 1, total: 1 })
  assert.throws(() => listRequestsSince(log.slice(1), 1), /incomplete/)
  assert.throws(() => listRequestsSince([], 5), /incomplete/)
})

test('record performance rejects missing proof, viewport drift and mixed builds or dates across scales', async () => {
  const { assertSameConditions } = await import('./tools/recordTabPerformance.mjs')
  const baseline = {
    today: '2026-09-30', viewport: { width: 390, height: 844 },
    runtime: { status: 'confirmed', nonce: 'first', sourceFingerprint: 'one', projectPath: process.cwd(), wsPort: 9420 }
  }
  assert.doesNotThrow(() => assertSameConditions(baseline, structuredClone(baseline)))
  for (const changed of [
    { today: '2026-10-01' }, { viewport: { width: 390, height: 780 } }, { runtime: null },
    { runtime: { ...baseline.runtime, nonce: 'second' } },
    { runtime: { ...baseline.runtime, sourceFingerprint: 'two' } },
    { runtime: { ...baseline.runtime, wsPort: 9421 } }
  ]) assert.throws(() => assertSameConditions(baseline, { ...baseline, ...changed }), /conditions/)
  assert.throws(
    () => assertSameConditions(baseline, { ...baseline, viewport: { width: 375, height: 844 } }),
    /viewport 390x844 -> 375x844/
  )
  assert.throws(
    () => assertSameConditions(baseline, { ...baseline, runtime: { ...baseline.runtime, sourceFingerprint: 'two' } }),
    /runtime\.sourceFingerprint changed/
  )
  const missing = { ...baseline, viewport: { width: 0, height: 0 } }
  assert.throws(() => assertSameConditions(missing, missing), /viewport=0x0/)
})

test('record performance diagnoses missing conditions without printing private runtime values', async () => {
  const { assertSameConditions } = await import('./tools/recordTabPerformance.mjs')
  const sample = {
    today: '2026-09-30', viewport: { width: 390, height: 762 },
    runtime: { status: 'confirmed', nonce: 'private-1', sourceFingerprint: 'one', projectPath: 'private-root', wsPort: 9420 }
  }
  const changed = { ...sample, runtime: { ...sample.runtime, nonce: 'private-2', projectPath: 'private-other' } }
  assert.throws(() => assertSameConditions(sample, changed), error => {
    assert.match(error.message, /runtime\.nonce changed/)
    assert.match(error.message, /runtime\.projectPath changed/)
    assert.doesNotMatch(error.message, /private/)
    return true
  })
  assert.throws(() => assertSameConditions(sample, { ...sample, viewport: null }), /viewport/)
  const undated = { ...sample, today: undefined }
  assert.throws(() => assertSameConditions(sample, undated), /today missing/)
  assert.throws(() => assertSameConditions(undated, undated), /today missing/)
})

test('record performance refuses a ready page with missing rows or the wrong initial segment', async () => {
  const { assertRecordSample } = await import('./tools/recordTabPerformance.mjs')
  const fixture = { periods: 2, memories: 1, periodMonths: 1, memoryMonths: 1 }
  const data = {
    segment: 'period', periodCount: 2, memoryCount: 1,
    periodGroups: [{ months: [{ records: [{}, {}] }] }], memoryGroups: [{ records: [{}] }]
  }
  assert.doesNotThrow(() => assertRecordSample(data, fixture))
  for (const changed of [{ segment: 'memory' }, { periodGroups: [] }, { memoryGroups: [{ records: [] }] }, { periodCount: 1 }]) {
    assert.throws(() => assertRecordSample({ ...data, ...changed }, fixture), /fixture/)
  }
})
