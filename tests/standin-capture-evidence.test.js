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

test('standin screenshots confirm the compiled nonce before and after capture and bind current evidence', async t => {
  const root = project(t)
  const outDir = path.join(root, 'shots')
  const { prepareRuntimeProbe, classifyCaptureEvidence, fingerprintRuntimeSources } = await loadModule('tests/tools/captureEvidence.mjs')
  const { StandinSession } = await loadModule('tests/tools/devtoolsStandin.mjs')
  const probe = prepareRuntimeProbe(root)
  t.after(() => {
    const file = path.join(root, probe.modulePath)
    if (fs.existsSync(file)) fs.rmSync(file)
  })
  const load = createRequire(path.join(root, 'capture.cjs'))
  const calls = []
  const route = 'pages/index/index'
  const session = new StandinSession({
    projectRoot: root,
    runtimeProof: probe,
    outDir,
    captureMeta: { ticket: 297, runId: 'standin-test' }
  })
  session.journal = [{ kind: 'goto', route }]
  session.scenario = {
    room: 'paired',
    records: { periods: [{ _id: 'standin-period-1' }], memories: [] },
    listFailure: null,
    failures: {},
    partnerWelcome: null,
    density: 'full',
    latencyMs: 0
  }
  session.mp = {
    evaluate: async (fn, ...args) => {
      if (fn.name === 'inspectStandin') {
        calls.push(`privacy:${args[1]}`)
        return {
          installed: true,
          foreign: false,
          ctxId: 'standin-context',
          route,
          seq: 4,
          ids: ['standin-period-1'],
          codes: ['ABC123'],
          truncated: false
        }
      }
      if (fn.name === 'readCompiledRuntimeProbe') {
        calls.push('runtime')
        return load('./utils/__captureProbe.js')
      }
      throw new Error(`unexpected evaluate: ${fn.name}`)
    },
    systemInfo: async () => ({ windowWidth: 1, windowHeight: 1 }),
    screenshot: async () => {
      calls.push('capture')
      return pngBase64()
    },
    currentPage: async () => ({ path: route, data: async () => ({ calendarDensity: 'full' }) })
  }

  const evidence = await session.screenshot('home-paired', { state: 'home:paired-countdown' })

  assert.deepEqual(calls.filter(call => call === 'runtime' || call === 'capture'), ['runtime', 'capture', 'runtime'])
  assert.equal(evidence.captureToolVersion, 2)
  assert.equal(evidence.route, route)
  assert.equal(evidence.state, 'home:paired-countdown')
  assert.equal(evidence.density, 'full')
  assert.deepEqual(evidence.viewport, { width: 1, height: 1 })
  assert.equal(evidence.source.fingerprint, fingerprintRuntimeSources(root).fingerprint)
  assert.equal(evidence.runtime.nonce, probe.nonce)
  assert.equal(evidence.runtime.status, 'confirmed')
  assert.equal(evidence.standin.verifiedBeforeAndAfter, true)
  assert.deepEqual(evidence.standin.privacy, {
    nonStandinRecordIds: 0,
    realRoomCodePresent: false,
    pageDataTruncated: false
  })
  assert.equal(classifyCaptureEvidence(evidence, fingerprintRuntimeSources(root).fingerprint), 'current')
  const bytes = fs.readFileSync(evidence.file)
  assert.equal(evidence.image.sha256, createHash('sha256').update(bytes).digest('hex'))
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(outDir, 'captures.jsonl'), 'utf8')), evidence)
})

test('standin rejects a stale post-capture build without evidence and recovers after recompilation', async t => {
  const root = project(t)
  const outDir = path.join(root, 'shots')
  const { prepareRuntimeProbe, removeRuntimeProbe, classifyCaptureEvidence, fingerprintRuntimeSources } = await loadModule('tests/tools/captureEvidence.mjs')
  const { StandinSession } = await loadModule('tests/tools/devtoolsStandin.mjs')
  const first = prepareRuntimeProbe(root)
  const load = createRequire(path.join(root, 'capture.cjs'))
  const firstLoaded = load('./utils/__captureProbe.js')
  removeRuntimeProbe(root, first)
  const second = prepareRuntimeProbe(root)
  delete load.cache[load.resolve('./utils/__captureProbe.js')]
  const secondLoaded = load('./utils/__captureProbe.js')
  t.after(() => {
    const file = path.join(root, second.modulePath)
    if (fs.existsSync(file)) fs.rmSync(file)
  })
  const route = 'pages/index/index'
  let runtimeReads = 0
  let captures = 0
  let staleAfterCapture = true
  const session = new StandinSession({ projectRoot: root, runtimeProof: second, outDir })
  session.journal = [{ kind: 'goto', route }]
  session.scenario = {
    room: 'paired',
    records: { periods: [], memories: [{ _id: 'standin-memory-1' }] },
    listFailure: null,
    failures: {},
    partnerWelcome: null,
    density: 'compact',
    latencyMs: 0
  }
  session.mp = {
    evaluate: async (fn, ...args) => {
      if (fn.name === 'inspectStandin') return {
        installed: true,
        foreign: false,
        ctxId: 'standin-context',
        route,
        seq: 2,
        ids: ['standin-memory-1'],
        codes: ['ABC123'],
        truncated: false
      }
      if (fn.name === 'readCompiledRuntimeProbe') {
        runtimeReads += 1
        return staleAfterCapture && runtimeReads === 2 ? firstLoaded : secondLoaded
      }
      throw new Error(`unexpected evaluate: ${fn.name}`)
    },
    systemInfo: async () => ({ windowWidth: 1, windowHeight: 1 }),
    screenshot: async () => {
      captures += 1
      return pngBase64()
    },
    currentPage: async () => ({ path: route, data: async () => ({ calendarDensity: 'compact' }) })
  }

  await assert.rejects(session.screenshot('home-recovered'), /loaded build/)
  assert.equal(captures, 1)
  assert.equal(fs.existsSync(path.join(outDir, 'home-recovered.png')), false)
  assert.equal(fs.existsSync(path.join(outDir, 'captures.jsonl')), false)

  staleAfterCapture = false
  runtimeReads = 0
  const recovered = await session.screenshot('home-recovered')
  assert.equal(captures, 2)
  assert.equal(recovered.runtime.nonce, second.nonce)
  assert.equal(classifyCaptureEvidence(recovered, fingerprintRuntimeSources(root).fingerprint), 'current')
  assert.equal(fs.existsSync(path.join(outDir, 'home-recovered.png')), true)
})
