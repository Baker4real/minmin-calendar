const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const test = require('node:test')

async function loadModule() {
  return import(pathToFileURL(path.join(__dirname, 'tools', 'sheetRuntimeProof.mjs')).href)
}

test('CLI accepts ws and out overrides and otherwise uses the documented defaults', async () => {
  const { parseCliArgs } = await loadModule()
  const root = path.resolve(__dirname, '..')
  assert.deepEqual(parseCliArgs([]), {
    ws: 'ws://127.0.0.1:9420',
    outDir: path.join(root, '.scratch', 'standin', 'sheet-runtime-proof')
  })
  assert.deepEqual(parseCliArgs(['--ws', 'ws://127.0.0.1:9275', '--out', 'evidence/sheet']), {
    ws: 'ws://127.0.0.1:9275',
    outDir: path.resolve('evidence/sheet')
  })
})

test('CLI rejects unknown flags, missing values and non-websocket endpoints', async () => {
  const { parseCliArgs } = await loadModule()
  for (const argv of [
    ['--ws'],
    ['--out'],
    ['--unknown', 'value'],
    ['--ws', 'http://127.0.0.1:9420'],
    ['--ws', 'ws://127.0.0.1:9420', '--ws', 'ws://127.0.0.1:9275']
  ]) assert.throws(() => parseCliArgs(argv))
})

function validResult() {
  const bounds = () => ({
    renderViewport: { width: 390, height: 844, top: 0, bottom: 0 },
    host: { top: 0, bottom: 844, width: 390.4, height: 844 },
    mask: { top: 0, bottom: 844, width: 390.4, height: 844 }
  })
  const runtime = {
    status: 'confirmed', method: 'compiled-module-challenge', nonce: 'proof-a',
    modulePath: 'utils/__captureProbe.js', sourceFingerprint: 'source-a', projectPath: 'fixture'
  }
  return {
    viewport: { width: 390, height: 844 },
    runtime,
    runtimeAfter: { ...runtime },
    originalScroll: {
      viewportHeight: 565.075, scrollHeight: 598,
      before: { ...bounds(), topicCount: 4, scrollTop: 0, bodyHeight: 565.075, bodyBottom: 788.2, lastTopicTop: 720, lastTopicBottom: 821.525, chrome: { top: 154.125, height: 69 } },
      after: { ...bounds(), topicCount: 4, scrollTop: 33.6, bodyHeight: 565.075, bodyBottom: 788.2, lastTopicTop: 686.4, lastTopicBottom: 787.925, chrome: { top: 154.125, height: 69 } }
    },
    scroll: {
      viewportHeight: 565,
      scrollHeight: 1320,
      before: { ...bounds(), topicCount: 5, scrollTop: 0, bodyHeight: 565, bodyBottom: 788, lastTopicTop: 840, chrome: { top: 154, height: 69 } },
      after: { ...bounds(), topicCount: 5, scrollTop: 60, bodyHeight: 565, bodyBottom: 788, lastTopicTop: 780, chrome: { top: 154, height: 69 } }
    },
    gestures: {
      settings: {
        pauseMs: 220,
        duringTransform: 'translateY(85px)',
        releasePhase: 'leaving',
        finalPhase: 'closed',
        finalMounted: false
      },
      home: { duringTransform: 'matrix(1, 0, 0, 1, 0, 85)' },
      upwardReset: {
        panelHeight: 600,
        beyondDisplacement: 280,
        releaseDisplacement: 190,
        beyondTransform: 'translateY(280px)',
        afterTransform: 'matrix(1, 0, 0, 1, 0, 0)',
        dragClear: { action: 'reset' },
        phase: 'open',
        mounted: true
      }
    },
    restore: { storageMatches: true, cloud: 'restored', realAccessor: true, stubGone: true }
  }
}

test('help geometry uses the rendered viewport height while retaining the smaller native window', async () => {
  const { assertSheetRuntimeProof } = await loadModule()
  const result = validResult()
  result.viewport.height = 762
  assert.doesNotThrow(() => assertSheetRuntimeProof(result))
  assert.equal(result.viewport.height, 762)
  for (const scenario of ['originalScroll', 'scroll']) {
    for (const phase of ['before', 'after']) {
      for (const [label, mutate] of [
        ['no rendered viewport', sample => { delete sample.renderViewport }],
        ['viewport height is not its bottom', sample => { sample.renderViewport.height = 0 }],
        ['host below rendered bounds', sample => { sample.host.bottom += 1 }],
        ['mask above rendered bounds', sample => { sample.mask.top = -1 }],
        ['body outside host', sample => { sample.host.bottom = 780; sample.host.height = 780 }],
        ['rendered viewport too short', sample => { sample.renderViewport.height = 787 }],
        ['body below rendered bounds', sample => { sample.bodyBottom = 845 }]
      ]) {
        const broken = structuredClone(result)
        mutate(broken[scenario][phase])
        assert.throws(() => assertSheetRuntimeProof(broken), undefined, [scenario, phase, label].join(' '))
      }
    }
  }
})

test('original help reaches the last topic at its native limit or fits without scrolling', async () => {
  const { assertSheetRuntimeProof } = await loadModule()
  assert.doesNotThrow(() => assertSheetRuntimeProof(validResult()))
  const fits = validResult()
  fits.originalScroll.scrollHeight = 565
  fits.originalScroll.before.lastTopicBottom = 788.2
  fits.originalScroll.after = structuredClone(fits.originalScroll.before)
  assert.doesNotThrow(() => assertSheetRuntimeProof(fits))
  const broken = [
    ['stuck native view', scroll => { scroll.after = structuredClone(scroll.before) }],
    ['native offset without movement', scroll => { scroll.after.lastTopicTop = scroll.before.lastTopicTop }],
    ['clipped last topic', scroll => { scroll.after.lastTopicBottom = 788.5 }],
    ['moving chrome', scroll => { scroll.after.chrome.top += 1 }],
    ['missing native measurement', scroll => { delete scroll.scrollHeight }],
    ['off-screen scroll view', scroll => { scroll.after.bodyBottom = 900 }]
  ]
  for (const [label, mutate] of broken) {
    const result = validResult()
    mutate(result.originalScroll)
    assert.throws(() => assertSheetRuntimeProof(result), undefined, label)
  }
  fits.originalScroll.after.lastTopicBottom += 0.5
  assert.throws(() => assertSheetRuntimeProof(fits), undefined, 'no overflow cannot excuse a clipped ending')
})

test('the appended help topic must render separately and scroll a full 60px even if the original fits', async () => {
  const { assertSheetRuntimeProof } = await loadModule()
  const broken = [
    ['original topic omitted', result => { result.originalScroll.before.topicCount = 3 }],
    ['no synthetic topic', result => { result.scroll.before.topicCount = result.scroll.after.topicCount = 4 }],
    ['topic disappears during scroll', result => { result.scroll.after.topicCount = 4 }],
    ['native range too short', result => { result.scroll.scrollHeight = 598 }],
    ['short original offset reused', result => { result.scroll.after.scrollTop = 33.6 }],
    ['below native tolerance', result => { result.scroll.after.scrollTop = 59.49 }],
    ['outside actual offset tolerance', result => { result.scroll.after.lastTopicTop += 1.01 }]
  ]
  for (const [label, mutate] of broken) {
    const result = validResult()
    mutate(result)
    assert.throws(() => assertSheetRuntimeProof(result), undefined, label)
  }
})

test('proof assertions accept the worked example and reject every broken critical observable', async () => {
  const { assertSheetRuntimeProof } = await loadModule()
  assert.doesNotThrow(() => assertSheetRuntimeProof(validResult()))
  const broken = [
    ['native overflow', result => { result.scroll.scrollHeight = result.scroll.viewportHeight }],
    ['native scrollTop', result => { result.scroll.after.scrollTop = 0 }],
    ['actual content offset', result => { result.scroll.after.lastTopicTop = result.scroll.before.lastTopicTop }],
    ['fixed chrome', result => { result.scroll.after.chrome.top += 2 }],
    ['Settings follow', result => { result.gestures.settings.duringTransform = 'none' }],
    ['Home follow', result => { result.gestures.home.duringTransform = 'translateY(2px)' }],
    ['pause duration', result => { result.gestures.settings.pauseMs = 80 }],
    ['leaving phase', result => { result.gestures.settings.releasePhase = 'open' }],
    ['closed phase', result => { result.gestures.settings.finalPhase = 'leaving' }],
    ['distance threshold', result => { result.gestures.upwardReset.releaseDisplacement = 150 }],
    ['reset decision', result => { result.gestures.upwardReset.dragClear.action = 'close' }],
    ['open phase', result => { result.gestures.upwardReset.phase = 'leaving' }],
    ['identity transform', result => { result.gestures.upwardReset.afterTransform = 'translateY(20px)' }],
    ['storage restore', result => { result.restore.storageMatches = false }],
    ['stub removal', result => { result.restore.stubGone = false }],
    ['runtime confirmation', result => { result.runtime.status = 'unconfirmed' }]
  ]
  for (const [label, mutate] of broken) {
    const result = validResult()
    mutate(result)
    assert.throws(() => assertSheetRuntimeProof(result), undefined, label)
  }
})

test('the same compiled challenge must be confirmed before and after sheet interactions', async () => {
  const { assertSheetRuntimeProof } = await loadModule()
  for (const field of ['status', 'method', 'nonce', 'modulePath', 'sourceFingerprint', 'projectPath']) {
    const result = validResult()
    result.runtimeAfter[field] = 'changed'
    assert.throws(() => assertSheetRuntimeProof(result), undefined, field)
  }
  const result = validResult()
  delete result.runtimeAfter
  assert.throws(() => assertSheetRuntimeProof(result))
})

test('runtime proof cleanup runs after a stand-in failure without simulating DevTools', async t => {
  const { runSheetRuntimeProof } = await loadModule()
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'minmin-sheet-proof-cleanup-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const proofFile = path.join(root, '.scratch', 'runtime-probe.json')
  fs.mkdirSync(path.dirname(proofFile), { recursive: true })
  fs.writeFileSync(proofFile, '{}')
  const expected = new Error('stop before any runtime interaction')
  const events = []
  await assert.rejects(runSheetRuntimeProof({ projectRoot: root, proofFile }, {
    withStandin: async () => {
      events.push('standin')
      throw expected
    },
    runtimeProbeCommand: (action, file, projectRoot) => {
      events.push(`${action}:${file}:${projectRoot}`)
      return { status: 'cleaned' }
    }
  }), error => error === expected)
  assert.deepEqual(events, ['standin', `clean:${proofFile}:${root}`])
})
