const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const test = require('node:test')

async function loadModule() {
  return import(pathToFileURL(path.join(__dirname, 'tools', 'captureEvidence.mjs')).href)
}

function project(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'minmin-capture-evidence-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(path.join(root, 'pages', 'index'), { recursive: true })
  fs.mkdirSync(path.join(root, 'utils'), { recursive: true })
  fs.writeFileSync(path.join(root, 'app.js'), 'App({})')
  fs.writeFileSync(path.join(root, 'app.json'), '{"pages":["pages/index/index"]}')
  fs.writeFileSync(path.join(root, 'app.wxss'), 'page {}')
  fs.writeFileSync(path.join(root, 'pages', 'index', 'index.wxml'), '<view>one</view>')
  fs.writeFileSync(path.join(root, 'utils', 'cycle.js'), 'module.exports = 1')
  return root
}

test('runtime source fingerprint follows app, pages and utils content only', async t => {
  const root = project(t)
  const { fingerprintRuntimeSources } = await loadModule()
  const first = fingerprintRuntimeSources(root)
  assert.match(first.fingerprint, /^[a-f0-9]{64}$/)
  assert.equal(first.scope, 'app-pages-utils')

  fs.writeFileSync(path.join(root, 'README.md'), 'unrelated documentation')
  assert.equal(fingerprintRuntimeSources(root).fingerprint, first.fingerprint)
  fs.writeFileSync(path.join(root, 'pages', 'index', 'index.wxml'), '<view>two</view>')
  assert.notEqual(fingerprintRuntimeSources(root).fingerprint, first.fingerprint)
})

test('capture evidence binds state, density, viewport and source identity', async t => {
  const root = project(t)
  const { buildCaptureEvidence, classifyCaptureEvidence, createCaptureEvidenceContext } = await loadModule()
  const evidence = buildCaptureEvidence({
    projectPath: root,
    file: 'home.png',
    route: 'pages/index/index',
    viewport: { width: 320, height: 568 },
    state: 'home:legend',
    density: 'compact',
    capturedAt: '2026-11-04T00:00:00.000Z'
  })
  const context = createCaptureEvidenceContext({ projectPath: root })

  assert.equal(evidence.captureToolVersion, 2)
  assert.equal(evidence.state, 'home:legend')
  assert.equal(evidence.density, 'compact')
  assert.deepEqual(evidence.viewport, { width: 320, height: 568 })
  assert.equal(classifyCaptureEvidence(evidence, context), 'runtime-unconfirmed')
  assert.equal(classifyCaptureEvidence(evidence, { ...context, sourceFingerprint: '0'.repeat(64) }), 'stale')
})

test('a new compile challenge rejects an old loaded build and source drift', async t => {
  const root = project(t)
  const { prepareRuntimeProbe, confirmRuntimeProbe, removeRuntimeProbe, buildCaptureEvidence, classifyCaptureEvidence, createCaptureEvidenceContext } = await loadModule()
  const first = prepareRuntimeProbe(root)
  assert.equal(first.projectPath, path.resolve(root))
  const load = require('node:module').createRequire(path.join(root, 'capture.cjs'))
  const firstLoaded = load('./utils/__captureProbe.js')
  removeRuntimeProbe(root, first)
  const second = prepareRuntimeProbe(root)
  assert.equal(load('./utils/__captureProbe.js'), firstLoaded, 'an old running loader still serves its cached build')
  assert.throws(() => confirmRuntimeProbe(root, second, load('./utils/__captureProbe.js')), /loaded build/)
  delete load.cache[load.resolve('./utils/__captureProbe.js')]
  const loaded = load('./utils/__captureProbe.js')
  const runtime = confirmRuntimeProbe(root, second, loaded)
  const wsEndpoint = 'ws://127.0.0.1:9420'
  const evidence = buildCaptureEvidence({ projectPath: root, file: 'confirmed.png', runtime, wsEndpoint })
  assert.equal(evidence.runtime.wsPort, 9420)
  assert.equal(classifyCaptureEvidence(evidence, createCaptureEvidenceContext({ projectPath: root, runtimeProof: second, wsEndpoint })), 'current')
  fs.writeFileSync(path.join(root, 'app.wxss'), 'page {color:red}')
  assert.throws(() => confirmRuntimeProbe(root, second, loaded), /source changed/)
  assert.equal(classifyCaptureEvidence(evidence, createCaptureEvidenceContext({ projectPath: root, runtimeProof: second, wsEndpoint })), 'stale')
  removeRuntimeProbe(root, second)
})

test('compile probe preparation never overwrites and cleanup refuses modified content', async t => {
  const root = project(t)
  const { prepareRuntimeProbe, removeRuntimeProbe } = await loadModule()
  const probe = prepareRuntimeProbe(root)
  assert.throws(() => prepareRuntimeProbe(root), /EEXIST/)
  fs.writeFileSync(path.join(root, probe.modulePath), 'module.exports = {changed:true}')
  assert.throws(() => removeRuntimeProbe(root, probe), /refusing cleanup/)
  assert.equal(fs.readFileSync(path.join(root, probe.modulePath), 'utf8'), 'module.exports = {changed:true}')
})

test('legacy screenshots without a source fingerprint are historical, not current', async t => {
  const root = project(t)
  const { classifyCaptureEvidence, createCaptureEvidenceContext } = await loadModule()
  const legacy = { file: 'old.png', route: 'pages/index/index', viewport: { width: 390, height: 844 } }
  assert.equal(classifyCaptureEvidence(legacy, createCaptureEvidenceContext({ projectPath: root })), 'historical-unbound')
})

test('current-only acceptance requires the expected nonce, canonical worktree and actual ws port', async t => {
  const root = project(t)
  const {
    assertCurrentCaptureEvidence,
    buildCaptureEvidence,
    confirmRuntimeProbe,
    createCaptureEvidenceContext,
    prepareRuntimeProbe,
    removeRuntimeProbe
  } = await loadModule()
  const probe = prepareRuntimeProbe(root)
  const load = require('node:module').createRequire(path.join(root, 'capture.cjs'))
  const runtime = confirmRuntimeProbe(root, probe, load('./utils/__captureProbe.js'))
  const wsEndpoint = 'ws://127.0.0.1:9420'
  const context = createCaptureEvidenceContext({ projectPath: root, runtimeProof: probe, wsEndpoint })
  const current = buildCaptureEvidence({ projectPath: root, file: 'current.png', runtime, wsEndpoint })
  const without = key => {
    const evidence = { ...current, runtime: { ...current.runtime } }
    delete evidence.runtime[key]
    return evidence
  }
  const rejected = [
    { ...current, file: 'stale.png', source: { ...current.source, fingerprint: '0'.repeat(64) } },
    { ...current, file: 'unconfirmed.png', runtime: { status: 'unconfirmed' } },
    { file: 'historical.png', route: 'pages/index/index' },
    { ...current, file: 'old-nonce.png', runtime: { ...runtime, wsPort: 9420, nonce: '123e4567-e89b-42d3-a456-426614174000' } },
    { ...without('nonce'), file: 'missing-nonce.png' },
    { ...current, file: 'other-worktree.png', runtime: { ...runtime, wsPort: 9420, projectPath: `${root}-other` } },
    { ...without('projectPath'), file: 'missing-worktree.png' },
    { ...current, file: 'other-port.png', runtime: { ...runtime, wsPort: 9421 } },
    { ...without('wsPort'), file: 'missing-port.png' },
    { ...current, file: 'other-module.png', runtime: { ...runtime, wsPort: 9420, modulePath: 'utils/other.js' } },
    { ...current, file: 'other-method.png', runtime: { ...runtime, wsPort: 9420, method: 'evaluate-assignment' } },
    { ...current, file: 'other-runtime-source.png', runtime: { ...runtime, wsPort: 9420, sourceFingerprint: '0'.repeat(64) } }
  ]
  assert.deepEqual(rejected.map(evidence => {
    assert.throws(() => assertCurrentCaptureEvidence(evidence, context), /Capture evidence rejected/, evidence.file)
    return evidence.file
  }), [
    'stale.png', 'unconfirmed.png', 'historical.png', 'old-nonce.png', 'missing-nonce.png',
    'other-worktree.png', 'missing-worktree.png', 'other-port.png', 'missing-port.png',
    'other-module.png', 'other-method.png', 'other-runtime-source.png'
  ])
  assert.throws(() => assertCurrentCaptureEvidence(current, current.source.fingerprint), /Capture evidence rejected/)

  const recovered = buildCaptureEvidence({ projectPath: root, file: 'recovered.png', runtime, wsEndpoint })
  assert.equal(assertCurrentCaptureEvidence(recovered, context), recovered)
  removeRuntimeProbe(root, probe)
})

test('runtime proof and capture evidence reject a different worktree or missing and invalid ws ports', async t => {
  const root = project(t)
  const { buildCaptureEvidence, confirmRuntimeProbe, createCaptureEvidenceContext, prepareRuntimeProbe, removeRuntimeProbe } = await loadModule()
  const probe = prepareRuntimeProbe(root)
  const load = require('node:module').createRequire(path.join(root, 'capture.cjs'))
  const loaded = load('./utils/__captureProbe.js')
  const runtime = confirmRuntimeProbe(root, probe, loaded)
  const otherWorktree = { ...probe, projectPath: `${root}-other` }
  assert.throws(() => confirmRuntimeProbe(root, otherWorktree, loaded), /worktree/)
  assert.throws(() => createCaptureEvidenceContext({ projectPath: root, runtimeProof: otherWorktree, wsEndpoint: 'ws://127.0.0.1:9420' }), /worktree/)
  for (const wsEndpoint of [undefined, '', 'not-a-url', 'ws://127.0.0.1', 'ws://127.0.0.1:abc', 'ws://127.0.0.1:0', 'ws://127.0.0.1:65536']) {
    assert.throws(() => buildCaptureEvidence({ projectPath: root, file: 'invalid-ws.png', runtime, wsEndpoint }), /ws.*port/i, String(wsEndpoint))
  }
  assert.throws(() => createCaptureEvidenceContext({ projectPath: root, runtimeProof: probe }), /ws.*port/i)
  assert.throws(() => createCaptureEvidenceContext({ projectPath: root, wsEndpoint: 'ws://127.0.0.1:9420' }), /runtime proof/i)
  removeRuntimeProbe(root, probe)
})
