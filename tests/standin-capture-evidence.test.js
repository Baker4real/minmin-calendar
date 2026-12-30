const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { createRequire } = require('node:module')
const { pathToFileURL } = require('node:url')
const test = require('node:test')
const { PNG } = require('pngjs')

const repo = path.resolve(__dirname, '..')

function loadModule(file) {
  return import(pathToFileURL(path.join(repo, file)).href)
}

function project(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'minmin-standin-capture-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(path.join(root, 'pages', 'index'), { recursive: true })
  fs.mkdirSync(path.join(root, 'utils'), { recursive: true })
  fs.writeFileSync(path.join(root, 'app.js'), 'App({})')
  fs.writeFileSync(path.join(root, 'app.json'), '{"pages":["pages/index/index"]}')
  fs.writeFileSync(path.join(root, 'app.wxss'), 'page {}')
  fs.writeFileSync(path.join(root, 'pages', 'index', 'index.wxml'), '<view>standin</view>')
  return root
}

function pngBase64() {
  const png = new PNG({ width: 1, height: 1 })
  png.data.fill(255)
  return PNG.sync.write(png).toString('base64')
}

test('stand-in close rejects incomplete restoration even after storage matches and always disconnects', async () => {
  const { StandinSession } = await loadModule('tests/tools/devtoolsStandin.mjs')
  const complete = { storageMatches: true, cloud: 'restored', realAccessor: true, stubGone: true, relaunched: true, wxMethodsMissing: [], mocksRemaining: 0 }
  for (const patch of [{}, { storageMatches: false }, { cloud: 'no-stub-present' }, { realAccessor: null },
    { mocksRemaining: undefined }, { mocksRemaining: null }, { mocksRemaining: 1 },
    { stubGone: false }, { relaunched: false }, { wxMethodsMissing: null }, { wxMethodsMissing: ['navigateBack'] }]) {
    const report = { ...complete, ...patch }
    const session = new StandinSession()
    let disconnects = 0
    session.mp = { disconnect() { disconnects++ } }
    session.doClose = async () => report
    const close = session.close()
    assert.equal(close, session.close())
    const [field] = Object.keys(patch)
    if (!field) assert.equal(await close, report)
    else await assert.rejects(close, error => error.restoreReport === report && error.message.includes(field), field)
    assert.equal(disconnects, 1)
  }
})

test('a storage retry retains the verified cloud restore and refuses lingering mocks', async t => {
  const { StandinSession } = await loadModule('tests/tools/devtoolsStandin.mjs')
  const root = project(t)
  for (const stuck of [false, true]) {
    const session = new StandinSession({ recoveryFile: path.join(root, 'recovery.json') })
    session.snapshot = []
    session.salt = 'local-test'
    session.snapshotHash = createHash('sha256').update(session.salt).update('[]').digest('hex')
    session.isConnected = () => true
    session.waitAppReady = async () => {}
    session.performGoto = async () => {}
    if (stuck) {
      session.mocks.set('showModal', {})
      session.restoreWx = async () => { throw new Error('fixture failed to unmock') }
    }
    const answers = [{ installed: true }, { cloud: 'restored', realAccessor: true }, [{ k: 'extra' }],
      { cloud: 'no-stub-present', realAccessor: null }, [], { installed: false, foreign: false }, []]
    session.evaluate = async () => answers.shift()
    if (stuck) await assert.rejects(session.close(), /mock/i)
    else {
      const report = await session.close()
      assert.equal(report.realAccessor, true)
      assert.equal(report.cloud, 'restored')
    }
    assert.equal(answers.length, 0)
  }
})

// One session/mp factory keeps each privacy or runtime negative control independent.
function mockSession(StandinSession, {
  root,
  runtimeProof,
  outDir,
  records,
  density = 'full',
  captureMeta = null,
  route = 'pages/index/index',
  loadedProbe,
  inspection = null
}) {
  const session = new StandinSession({ projectRoot: root, runtimeProof, outDir, captureMeta })
  session.journal = [{ kind: 'goto', route }]
  session.scenario = {
    room: 'paired',
    records,
    listFailure: null,
    failures: {},
    partnerWelcome: null,
    density,
    latencyMs: 0
  }
  const calls = []
  const ids = Object.values(records).flat().map(record => record._id)
  let privacyReads = 0
  let runtimeReads = 0
  let captures = 0
  session.mp = {
    evaluate: async (fn, ...args) => {
      if (fn.name === 'inspectStandin') {
        if (args[1] === true) privacyReads += 1
        calls.push(`privacy:${args[1]}`)
        const base = {
          installed: true,
          foreign: false,
          ctxId: 'standin-context',
          route,
          seq: 4,
          ids,
          codes: ['ABC123'],
          truncated: false
        }
        return inspection ? inspection(base, privacyReads) : base
      }
      if (fn.name === 'readCompiledRuntimeProbe') {
        runtimeReads += 1
        calls.push('runtime')
        return loadedProbe(runtimeReads)
      }
      throw new Error(`unexpected evaluate: ${fn.name}`)
    },
    systemInfo: async () => ({ windowWidth: 1, windowHeight: 1 }),
    screenshot: async () => {
      captures += 1
      calls.push('capture')
      return pngBase64()
    },
    currentPage: async () => ({ path: route, data: async () => ({ calendarDensity: density }) })
  }
  return {
    session,
    calls,
    getCaptures: () => captures
  }
}

function removeProbeAfter(t, root, probe) {
  t.after(() => {
    const file = path.join(root, probe.modulePath)
    if (fs.existsSync(file)) fs.rmSync(file)
  })
}

test('standin goto clears the outgoing synthetic scroll before reLaunch and leaves the new viewport alone', async () => {
  const { StandinSession } = await loadModule('tests/tools/devtoolsStandin.mjs')
  const session = new StandinSession()
  const actions = []
  let offset = 80
  session.currentPath = async () => 'pages/period/period'
  session.navigate = async url => actions.push(url)
  session.evaluate = async () => { actions.push(offset); return offset }
  session.mp = { callWxMethod: async (name, options) => {
    actions.push([name, options])
    offset = options.scrollTop
  } }
  const next = () => session.performGoto({ route: 'pages/index/index', settle: 0, skipReady: true })
  await next()
  assert.deepEqual(actions.splice(0), ['/pages/index/index'], 'first navigation leaves the pre-session page alone')
  session.journal = [{ kind: 'goto', route: 'pages/period/period' }]
  await next()
  assert.deepEqual(actions.splice(0), [80, ['pageScrollTo', { scrollTop: 0, duration: 0 }], 0, '/pages/index/index'])
  await next()
  assert.deepEqual(actions.splice(0), [0, '/pages/index/index'], 'no scroll event when already at the top')
  offset = undefined
  await assert.rejects(next(), /Missing viewport scroll offset/)
  assert.deepEqual(actions.splice(0), [undefined], 'missing offset must not be treated as zero')
  session.closed = true
  await next()
  assert.deepEqual(actions, ['/pages/index/index'], 'do not touch the viewport after restoring the real account')
})

test('standin screenshots confirm the compiled nonce before and after capture and bind current evidence', async t => {
  const root = project(t)
  const outDir = path.join(root, 'shots')
  const { prepareRuntimeProbe, classifyCaptureEvidence, createCaptureEvidenceContext, fingerprintRuntimeSources } = await loadModule('tests/tools/captureEvidence.mjs')
  const { StandinSession } = await loadModule('tests/tools/devtoolsStandin.mjs')
  const probe = prepareRuntimeProbe(root)
  removeProbeAfter(t, root, probe)
  const load = createRequire(path.join(root, 'capture.cjs'))
  const route = 'pages/index/index'
  const { session, calls } = mockSession(StandinSession, {
    root,
    runtimeProof: probe,
    outDir,
    captureMeta: { ticket: 297, runId: 'standin-test' },
    records: { periods: [{ _id: 'standin-period-1' }], memories: [] },
    loadedProbe: () => load('./utils/__captureProbe.js')
  })

  const evidence = await session.screenshot('home-paired', { state: 'home:paired-countdown' })

  assert.deepEqual(calls.filter(call => call === 'runtime' || call === 'capture'), ['runtime', 'capture', 'runtime'])
  assert.equal(evidence.captureToolVersion, 2)
  assert.equal(evidence.route, route)
  assert.equal(evidence.state, 'home:paired-countdown')
  assert.equal(evidence.density, 'full')
  assert.deepEqual(evidence.viewport, { width: 1, height: 1 })
  assert.equal(evidence.source.fingerprint, fingerprintRuntimeSources(root).fingerprint)
  assert.equal(evidence.runtime.nonce, probe.nonce)
  assert.equal(evidence.runtime.projectPath, path.resolve(root))
  assert.equal(evidence.runtime.wsPort, 9420)
  assert.equal(evidence.runtime.status, 'confirmed')
  assert.equal(evidence.standin.verifiedBeforeAndAfter, true)
  assert.deepEqual(evidence.standin.privacy, {
    nonStandinRecordIds: 0,
    realRoomCodePresent: false,
    pageDataTruncated: false
  })
  const context = createCaptureEvidenceContext({ projectPath: root, runtimeProof: probe, wsEndpoint: session.ws })
  assert.equal(classifyCaptureEvidence(evidence, context), 'current')
  const bytes = fs.readFileSync(evidence.file)
  assert.equal(evidence.image.sha256, createHash('sha256').update(bytes).digest('hex'))
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(outDir, 'captures.jsonl'), 'utf8')), evidence)
})

test('standin rejects a stale post-capture build without evidence and recovers after recompilation', async t => {
  const root = project(t)
  const outDir = path.join(root, 'shots')
  const { prepareRuntimeProbe, removeRuntimeProbe, classifyCaptureEvidence, createCaptureEvidenceContext } = await loadModule('tests/tools/captureEvidence.mjs')
  const { StandinSession } = await loadModule('tests/tools/devtoolsStandin.mjs')
  const first = prepareRuntimeProbe(root)
  const load = createRequire(path.join(root, 'capture.cjs'))
  const firstLoaded = load('./utils/__captureProbe.js')
  removeRuntimeProbe(root, first)
  const second = prepareRuntimeProbe(root)
  removeProbeAfter(t, root, second)
  delete load.cache[load.resolve('./utils/__captureProbe.js')]
  const secondLoaded = load('./utils/__captureProbe.js')
  let staleAfterCapture = true
  const { session, getCaptures } = mockSession(StandinSession, {
    root,
    runtimeProof: second,
    outDir,
    density: 'compact',
    records: { periods: [], memories: [{ _id: 'standin-memory-1' }] },
    loadedProbe: read => staleAfterCapture && read === 2 ? firstLoaded : secondLoaded
  })

  await assert.rejects(session.screenshot('home-recovered'), /loaded build/)
  assert.equal(getCaptures(), 1)
  assert.equal(fs.existsSync(path.join(outDir, 'home-recovered.png')), false)
  assert.equal(fs.existsSync(path.join(outDir, 'captures.jsonl')), false)

  staleAfterCapture = false
  const recovered = await session.screenshot('home-recovered')
  assert.equal(getCaptures(), 2)
  assert.equal(recovered.runtime.nonce, second.nonce)
  const context = createCaptureEvidenceContext({ projectPath: root, runtimeProof: second, wsEndpoint: session.ws })
  assert.equal(classifyCaptureEvidence(recovered, context), 'current')
  assert.equal(fs.existsSync(path.join(outDir, 'home-recovered.png')), true)
})

test('standin refuses pre-capture truncated page data without writes and recovers on a complete scan', async t => {
  const root = project(t)
  const outDir = path.join(root, 'shots')
  const { prepareRuntimeProbe, classifyCaptureEvidence, createCaptureEvidenceContext } = await loadModule('tests/tools/captureEvidence.mjs')
  const { StandinSession } = await loadModule('tests/tools/devtoolsStandin.mjs')
  const probe = prepareRuntimeProbe(root)
  removeProbeAfter(t, root, probe)
  const load = createRequire(path.join(root, 'capture.cjs'))
  let truncatePre = true
  const { session, getCaptures } = mockSession(StandinSession, {
    root,
    runtimeProof: probe,
    outDir,
    records: { periods: [{ _id: 'standin-period-1' }], memories: [] },
    loadedProbe: () => load('./utils/__captureProbe.js'),
    inspection: (base, read) => ({ ...base, truncated: truncatePre && read === 1 })
  })

  await assert.rejects(session.screenshot('home-truncated'), /page data scan truncated/)
  assert.equal(getCaptures(), 0)
  assert.equal(fs.existsSync(path.join(outDir, 'home-truncated.png')), false)
  assert.equal(fs.existsSync(path.join(outDir, 'captures.jsonl')), false)

  truncatePre = false
  const recovered = await session.screenshot('home-truncated')
  assert.equal(getCaptures(), 1)
  assert.equal(recovered.standin.privacy.pageDataTruncated, false)
  const context = createCaptureEvidenceContext({ projectPath: root, runtimeProof: probe, wsEndpoint: session.ws })
  assert.equal(classifyCaptureEvidence(recovered, context), 'current')
  assert.equal(fs.readFileSync(path.join(outDir, 'captures.jsonl'), 'utf8').trim().split('\n').length, 1)
})

test('standin discards a post-capture truncated scan without evidence and recovers on a complete scan', async t => {
  const root = project(t)
  const outDir = path.join(root, 'shots')
  const { prepareRuntimeProbe, classifyCaptureEvidence, createCaptureEvidenceContext } = await loadModule('tests/tools/captureEvidence.mjs')
  const { StandinSession } = await loadModule('tests/tools/devtoolsStandin.mjs')
  const probe = prepareRuntimeProbe(root)
  removeProbeAfter(t, root, probe)
  const load = createRequire(path.join(root, 'capture.cjs'))
  let truncatePost = true
  const { session, getCaptures } = mockSession(StandinSession, {
    root,
    runtimeProof: probe,
    outDir,
    records: { periods: [], memories: [{ _id: 'standin-memory-1' }] },
    loadedProbe: () => load('./utils/__captureProbe.js'),
    inspection: (base, read) => ({ ...base, truncated: truncatePost && read === 2 })
  })

  await assert.rejects(session.screenshot('memory-truncated'), /page data scan truncated/)
  assert.equal(getCaptures(), 1)
  assert.equal(fs.existsSync(path.join(outDir, 'memory-truncated.png')), false)
  assert.equal(fs.existsSync(path.join(outDir, 'captures.jsonl')), false)

  truncatePost = false
  const recovered = await session.screenshot('memory-truncated')
  assert.equal(getCaptures(), 2)
  assert.equal(recovered.standin.privacy.pageDataTruncated, false)
  const context = createCaptureEvidenceContext({ projectPath: root, runtimeProof: probe, wsEndpoint: session.ws })
  assert.equal(classifyCaptureEvidence(recovered, context), 'current')
  assert.equal(fs.readFileSync(path.join(outDir, 'captures.jsonl'), 'utf8').trim().split('\n').length, 1)
})

test('recoverStaleRun clears orphaned synthetic ABC123 room only when --restore fallback is enabled and leaves real rooms untouched', async t => {
  const { recoverStaleRun } = await loadModule('tests/tools/devtoolsStandin.mjs')
  const root = project(t)
  const recoveryFile = path.join(root, 'missing-recovery.json')

  let connected = 0
  const silent = await recoverStaleRun({
    recoveryFile,
    connect: async () => { connected += 1; throw new Error('should not connect') }
  })
  assert.deepEqual(silent, { recovered: false })
  assert.equal(connected, 0)

  const makeMockConnect = initialRoom => {
    const store = initialRoom ? { roomCode: initialRoom } : {}
    let route = 'pages/bind/bind'
    let disconnected = 0
    let relaunched = 0
    const connect = async () => ({
      mp: {
        async evaluate(fn, ...args) {
          const prevWx = global.wx
          global.wx = {
            getStorageSync: k => store[k] || '',
            removeStorageSync: k => { delete store[k] }
          }
          try { return fn(...args) } finally { global.wx = prevWx }
        },
        async currentPage() { return { path: route } },
        async callWxMethod(name, opts) {
          if (name === 'reLaunch') {
            relaunched += 1
            route = String(opts?.url || '').replace(/^\//, '')
          }
        },
        disconnect() { disconnected += 1 }
      }
    })
    return { store, connect, stats: () => ({ disconnected, relaunched }) }
  }

  const real = makeMockConnect('REAL99')
  const realOutcome = await recoverStaleRun({ recoveryFile, allowSyntheticFallback: true, connect: real.connect })
  assert.deepEqual(realOutcome, { recovered: false })
  assert.equal(real.store.roomCode, 'REAL99')
  assert.equal(real.stats().disconnected, 1)

  const orphan = makeMockConnect('ABC123')
  const orphanOutcome = await recoverStaleRun({ recoveryFile, allowSyntheticFallback: true, connect: orphan.connect })
  assert.equal(orphanOutcome.recovered, true)
  assert.equal(orphanOutcome.mode, 'orphaned-standin-cleared')
  assert.equal(orphanOutcome.relaunched, true)
  assert.equal(orphan.store.roomCode, undefined)
  assert.equal(orphan.stats().disconnected, 1)
  assert.equal(orphan.stats().relaunched, 1)
})

test('devtoolsStandin facade preserves full public export contract across its three internal modules', async () => {
  const facade = await loadModule('tests/tools/devtoolsStandin.mjs')
  const automator = await loadModule('tests/tools/standinAutomator.mjs')
  const stub = await loadModule('tests/tools/standinStub.mjs')
  const session = await loadModule('tests/tools/standinSession.mjs')

  assert.equal(facade.FAKE_ROOM_CODE, 'ABC123')
  assert.equal(facade.FAKE_ROOM_CODE, stub.FAKE_ROOM_CODE)
  assert.equal(facade.StandinAbort, automator.StandinAbort)
  assert.equal(facade.assertStandinRestored, stub.assertStandinRestored)
  assert.equal(facade.defaultRecords, stub.defaultRecords)
  assert.equal(facade.StandinSession, session.StandinSession)
  assert.equal(facade.openStandin, session.openStandin)
  assert.equal(facade.withStandin, session.withStandin)
  assert.equal(facade.recoverStaleRun, session.recoverStaleRun)
  assert.equal(fs.existsSync(path.join(repo, 'tests', 'devtoolsCapture.mjs')), false, 'legacy devtoolsCapture.mjs must stay retired')

  // standinAutomator: bounded timeout & filename sanitization
  await assert.rejects(
    automator.bounded(new Promise(() => {}), 15, 'probe'),
    error => error instanceof automator.StandinTimeout && /probe timed out after 15ms/.test(error.message)
  )
  assert.equal(automator.sanitizeName('home:legend.png'), 'home_legend')
  assert.throws(() => automator.sanitizeName(''), /required/)

  // standinStub: scenario normalization, storage plan & salted order-independent hashing
  const scenario = stub.resolveScenario({ room: 'waiting', density: 'compact', listFailure: 'periods' }, '2026-06-22')
  assert.equal(scenario.room, 'waiting')
  assert.equal(stub.stubConfig(scenario).failures['dataOp:list:periods'], 'network')
  assert.deepEqual(stub.storagePlan(scenario), [
    { k: 'roomCode', t: 'json', v: 'ABC123' },
    { k: 'roomStatusSeen', t: 'json', v: 'waiting' },
    { k: 'calendarDensity', t: 'json', v: 'compact' }
  ])
  assert.throws(() => stub.normalizeRecords({ periods: [{ _id: 'real-1' }], memories: [] }), /must start with "standin-"/)
  const h1 = stub.hashEntries([{ k: 'b', t: 'json', v: 2 }, { k: 'a', t: 'json', v: 1 }], 'salt-1')
  const h2 = stub.hashEntries([{ k: 'a', t: 'json', v: 1 }, { k: 'b', t: 'json', v: 2 }], 'salt-1')
  const h3 = stub.hashEntries([{ k: 'a', t: 'json', v: 1 }, { k: 'b', t: 'json', v: 2 }], 'salt-2')
  assert.equal(h1, h2)
  assert.notEqual(h1, h3)

  // standinSession: CLI arg parser supports --demo, --runtime-proof, --ws, --out and --restore
  assert.deepEqual(
    session.parseStandinCliArgs(['--demo', '--simulate-reset', '--runtime-proof', '.scratch/runtime-probe.json', '--ws', 'ws://127.0.0.1:9420']),
    { demo: true, 'simulate-reset': true, 'runtime-proof': '.scratch/runtime-probe.json', ws: 'ws://127.0.0.1:9420' }
  )
  assert.deepEqual(session.parseStandinCliArgs(['--restore']), { restore: true })
})

test('standin dataOp stub emits structured RECORD_NOT_FOUND for missing update and remove records', async t => {
  const stub = await loadModule('tests/tools/standinStub.mjs')
  const originalWx = global.wx
  t.after(() => { global.wx = originalWx })

  let realCloud = {}
  const mockWx = {}
  Object.defineProperty(mockWx, 'cloud', {
    get: () => realCloud,
    set: value => { realCloud = value },
    configurable: true,
    enumerable: true
  })
  global.wx = mockWx

  const scenario = stub.resolveScenario({ room: 'paired', latencyMs: 0 }, '2026-06-22')
  const installed = stub.installStandin({
    token: 'standin-error-code-test',
    ctxId: 'ctx-1',
    pid: process.pid,
    scenario: stub.stubConfig(scenario)
  })
  assert.equal(installed.ok, true)

  for (const collection of ['periods', 'memories']) {
    const missingUpdate = await global.wx.cloud.callFunction({
      name: 'dataOp',
      data: {
        action: 'update',
        collection,
        roomCode: stub.FAKE_ROOM_CODE,
        id: 'standin-missing',
        data: collection === 'periods' ? { startDate: '2026-06-10', status: 'ongoing' } : { date: '2026-06-10', note: 'x' }
      }
    })
    assert.deepEqual(missingUpdate.result, {
      code: -1,
      msg: '记录不存在或无权修改',
      errorCode: 'RECORD_NOT_FOUND'
    })

    const missingRemove = await global.wx.cloud.callFunction({
      name: 'dataOp',
      data: {
        action: 'remove',
        collection,
        roomCode: stub.FAKE_ROOM_CODE,
        id: 'standin-missing'
      }
    })
    assert.deepEqual(missingRemove.result, {
      code: -1,
      msg: '记录不存在或无权删除',
      errorCode: 'RECORD_NOT_FOUND'
    })
  }
})

test('standin dataOp stub strips note from list/add/update projections while silently ignoring legacy note input', async t => {
  const stub = await loadModule('tests/tools/standinStub.mjs')
  const originalWx = global.wx
  t.after(() => { global.wx = originalWx })

  let realCloud = {}
  const mockWx = {}
  Object.defineProperty(mockWx, 'cloud', {
    get: () => realCloud,
    set: value => { realCloud = value },
    configurable: true,
    enumerable: true
  })
  global.wx = mockWx

  const defaults = stub.defaultRecords('2026-06-22')
  for (const record of [...defaults.periods, ...defaults.memories]) {
    assert.equal(Object.hasOwn(record, 'note'), false, 'defaultRecords should stay pure structured without note')
  }

  const legacyFixture = {
    periods: [
      { _id: 'standin-period-leg', startDate: '2026-06-01', endDate: '2026-06-05', status: 'known-end', duration: 5, flow: 'normal', symptoms: ['tired'], note: '遗留经期备注', createdByMe: true }
    ],
    memories: [
      { _id: 'standin-memory-leg', date: '2026-06-12', note: '遗留欢乐时光正文', createdByMe: false }
    ]
  }
  const scenario = stub.resolveScenario({ room: 'paired', records: legacyFixture, latencyMs: 0 }, '2026-06-22')
  stub.installStandin({
    token: 'standin-no-note-test',
    ctxId: 'ctx-no-note',
    pid: process.pid,
    scenario: stub.stubConfig(scenario)
  })

  const listedPeriods = await global.wx.cloud.callFunction({
    name: 'dataOp',
    data: { action: 'list', collection: 'periods', roomCode: stub.FAKE_ROOM_CODE }
  })
  assert.equal(listedPeriods.result.code, 0)
  assert.equal(Object.hasOwn(listedPeriods.result.data[0], 'note'), false)

  const listedMemories = await global.wx.cloud.callFunction({
    name: 'dataOp',
    data: { action: 'list', collection: 'memories', roomCode: stub.FAKE_ROOM_CODE }
  })
  assert.equal(listedMemories.result.code, 0)
  assert.equal(Object.hasOwn(listedMemories.result.data[0], 'note'), false)

  const added = await global.wx.cloud.callFunction({
    name: 'dataOp',
    data: { action: 'add', collection: 'memories', roomCode: stub.FAKE_ROOM_CODE, data: { date: '2026-06-18', note: '旧客户端传入备注' } }
  })
  assert.equal(added.result.code, 0)
  assert.equal(added.result.record.date, '2026-06-18')
  assert.equal(Object.hasOwn(added.result.record, 'note'), false)

  const updated = await global.wx.cloud.callFunction({
    name: 'dataOp',
    data: { action: 'update', collection: 'memories', roomCode: stub.FAKE_ROOM_CODE, id: added.result.id, data: { date: '2026-06-19', note: '不应透出' } }
  })
  assert.equal(updated.result.code, 0)
  assert.equal(updated.result.record.date, '2026-06-19')
  assert.equal(Object.hasOwn(updated.result.record, 'note'), false)

  const seqIds = []
  for (let i = 0; i < 3; i++) {
    const res = await global.wx.cloud.callFunction({
      name: 'dataOp',
      data: { action: 'add', collection: 'memories', roomCode: stub.FAKE_ROOM_CODE, data: { date: '2026-06-20' } }
    })
    seqIds.push(res.result.id)
  }
  const sameDayList = await global.wx.cloud.callFunction({
    name: 'dataOp',
    data: { action: 'list', collection: 'memories', roomCode: stub.FAKE_ROOM_CODE }
  })
  assert.deepEqual(
    sameDayList.result.data.filter(item => item.date === '2026-06-20').map(item => item._id),
    seqIds,
    'same-day memories should preserve ascending creation order matching real dataOp'
  )
})

test('standin editRoundTrip switches to memory segment, saves date-only memory without onNoteInput, and deletes via in-app confirmation sheet', async () => {
  const { editRoundTrip } = await loadModule('tests/tools/standinSession.mjs')
  assert.equal(typeof editRoundTrip, 'function')

  const calls = []
  let segment = 'period'
  let confirmationPhase = 'closed'
  const log = []
  const records = new Set()
  const harness = {
    async goto(route) {
      calls.push(['goto', route])
      segment = 'period'
    },
    async stubLog() { return log },
    async openFrom(method, arg) {
      calls.push(['openFrom', method, arg || null])
      if (method === 'addMemory' || method === 'editMemory') {
        assert.equal(segment, 'memory', `editRoundTrip must switch record tab to memory segment before ${method}`)
      }
    },
    async callMethod(method, arg) {
      calls.push(['callMethod', method, arg || null])
      assert.notEqual(method, 'onNoteInput', 'editRoundTrip must not call retired onNoteInput')
      assert.notEqual(method, 'delete', 'editRoundTrip must tap in-app delete button rather than hanging callMethod')
      if (method === 'selectSegment') {
        segment = arg?.currentTarget?.dataset?.segment || segment
      }
      if (method === 'save') {
        records.add('standin-memories-new-1')
        log.push({ seq: log.length + 1, name: 'dataOp', action: 'add', collection: 'memories', outcome: 'ok' })
      }
    },
    async tapSelector(selector) {
      calls.push(['tapSelector', selector])
      if (selector === '.delete-zone .btn-danger') confirmationPhase = 'open'
      if (selector === '.confirmation-panel .btn-danger') {
        confirmationPhase = 'closed'
        records.delete('standin-memories-new-1')
        log.push({ seq: log.length + 1, name: 'dataOp', action: 'remove', collection: 'memories', outcome: 'ok' })
      }
    },
    async until(predicate) { assert.equal(await predicate(), true) },
    async pageData() { return { segment, confirmationPhase, ids: [...records] } },
    async waitForRoute(route) { calls.push(['waitForRoute', route]) },
    async mockWx() { throw new Error('editRoundTrip must not mock wx.showModal for in-app delete confirmation') },
    async restoreWx() { throw new Error('editRoundTrip must not restore unmocked wx.showModal') }
  }

  const result = await editRoundTrip(harness)
  assert.deepEqual(result, {
    newId: 'standin-memories-new-1',
    stillListed: false,
    adds: 1,
    removes: 1,
    otherWrites: 0
  })
  assert.ok(calls.some(entry => entry[0] === 'tapSelector' && entry[1] === '.delete-zone .btn-danger'))
  assert.ok(calls.some(entry => entry[0] === 'tapSelector' && entry[1] === '.confirmation-panel .btn-danger'))
})

test('aestheticRuntimeProof surface validators enforce zero textarea/invite/share and structured editors/bind', async () => {
  const {
    verifyHomeSurface,
    verifyMemoryEditorSurface,
    verifyPeriodEditorSurface,
    verifyBindSurface
  } = await loadModule('tests/tools/aestheticRuntimeProof.mjs')
  assert.equal(typeof verifyHomeSurface, 'function')
  assert.equal(typeof verifyMemoryEditorSurface, 'function')
  assert.equal(typeof verifyPeriodEditorSurface, 'function')
  assert.equal(typeof verifyBindSurface, 'function')

  verifyHomeSurface({ roomPaired: true, pairMarks: 1, pairedTitles: 1, partnerInvites: 0, shareButtons: 0 }, 'paired')
  verifyHomeSurface({ roomPaired: false, pairMarks: 0, partnerInvites: 0, shareButtons: 0 }, 'waiting')
  for (const broken of [
    [{ roomPaired: true, pairMarks: 0, pairedTitles: 1, partnerInvites: 0, shareButtons: 0 }, 'paired'],
    [{ roomPaired: true, pairMarks: 1, pairedTitles: 1, partnerInvites: 1, shareButtons: 0 }, 'paired'],
    [{ roomPaired: false, pairMarks: 0, partnerInvites: 1, shareButtons: 0 }, 'waiting'],
    [{ roomPaired: false, pairMarks: 0, partnerInvites: 0, shareButtons: 1 }, 'waiting'],
    [{ roomPaired: true, pairMarks: 1, partnerInvites: 0, shareButtons: 0 }, 'waiting']
  ]) {
    assert.throws(() => verifyHomeSurface(broken[0], broken[1]))
  }

  const cleanMemory = { textareas: 0, noteInputs: 0, steppers: 1, stepButtons: 2, count: 1, shareButtons: 0 }
  verifyMemoryEditorSurface(cleanMemory)
  for (const patch of [
    { textareas: 1 },
    { noteInputs: 1 },
    { steppers: 0 },
    { stepButtons: 1 },
    { count: 2 },
    { shareButtons: 1 }
  ]) {
    assert.throws(() => verifyMemoryEditorSurface({ ...cleanMemory, ...patch }))
  }

  const cleanPeriod = { textareas: 0, shareButtons: 0, statusOptions: 3 }
  verifyPeriodEditorSurface(cleanPeriod)
  for (const patch of [{ textareas: 1 }, { shareButtons: 1 }, { statusOptions: 1 }]) {
    assert.throws(() => verifyPeriodEditorSurface({ ...cleanPeriod, ...patch }))
  }

  const cleanBind = { textareas: 0, shareButtons: 0, tabs: 2 }
  verifyBindSurface(cleanBind)
  for (const patch of [{ textareas: 1 }, { shareButtons: 1 }, { tabs: 1 }]) {
    assert.throws(() => verifyBindSurface({ ...cleanBind, ...patch }))
  }

  // Shift-left selector lock: every positive DOM selector queried by aestheticRuntimeProof.mjs must exist in real WXML.
  const repoRoot = path.resolve(__dirname, '..')
  const proofSource = fs.readFileSync(path.join(repoRoot, 'tests/tools/aestheticRuntimeProof.mjs'), 'utf8')
  const pageSources = [
    'pages/index/index.wxml',
    'pages/shared/nav-bar.wxml',
    'pages/shared/brand-hearts.wxml',
    'pages/period/period.wxml',
    'pages/period/edit/edit.wxml',
    'pages/memory/edit/edit.wxml',
    'pages/settings/settings.wxml',
    'pages/bind/bind.wxml',
    'pages/shared/form-controls.wxml'
  ].map(rel => fs.readFileSync(path.join(repoRoot, rel), 'utf8')).join('\n')
  const positiveSelectors = [
    '.settings-preferences',
    '.settings-group',
    '.density-control',
    '.nav-pair-mark',
    '.nav-title-paired',
    '.month-card.quiet-card',
    '.segment-option',
    '.memory-count-stepper',
    '.memory-count-btn',
    '.status-options .segment-option',
    '.tab-bar .tab'
  ]
  for (const selector of positiveSelectors) {
    assert.equal(proofSource.includes(selector), true, `aestheticRuntimeProof should query ${selector}`)
    for (const token of selector.split(/\s+/).flatMap(part => part.split('.').filter(Boolean))) {
      assert.equal(pageSources.includes(token), true, `WXML templates must define class token "${token}" from "${selector}"`)
    }
  }
})

test('selectorRect avoids selectViewport().fields() bridge clone errors and reads rect, viewportHeight and scrollTop', async t => {
  const { selectorRect } = await loadModule('tests/tools/standinAutomator.mjs')
  const prevGetCurrentPages = global.getCurrentPages
  const prevWx = global.wx
  t.after(() => {
    global.getCurrentPages = prevGetCurrentPages
    global.wx = prevWx
  })

  const calls = []
  const makeQuery = () => {
    const results = []
    let target = null
    const query = {
      select(selector) {
        target = selector
        return query
      },
      selectViewport() {
        target = ':viewport'
        return query
      },
      fields() {
        throw new Error('An object could not be cloned.')
      },
      boundingClientRect() {
        calls.push(`${target}.boundingClientRect`)
        if (target === '.calendar-swipe') {
          results.push({ left: 12, top: 140, width: 366, height: 392 })
        } else if (target === ':viewport') {
          results.push({ width: 390, height: 762 })
        } else {
          results.push(null)
        }
        return query
      },
      scrollOffset() {
        calls.push(`${target}.scrollOffset`)
        results.push({ scrollLeft: 0, scrollTop: 28 })
        return query
      },
      exec(cb) {
        cb(results)
      }
    }
    return query
  }

  global.getCurrentPages = () => [{ createSelectorQuery: makeQuery }]
  global.wx = { createSelectorQuery: makeQuery }

  const rect = await selectorRect('.calendar-swipe')
  assert.deepEqual(rect, {
    left: 12,
    top: 140,
    width: 366,
    height: 392,
    scrollTop: 28,
    viewportHeight: 762
  })
  assert.deepEqual(calls, [
    '.calendar-swipe.boundingClientRect',
    ':viewport.boundingClientRect',
    ':viewport.scrollOffset'
  ])

  const missing = await selectorRect('.does-not-exist')
  assert.equal(missing, null)
})
