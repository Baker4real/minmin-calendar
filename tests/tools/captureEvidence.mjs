import { createHash, randomUUID } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, writeFileSync, unlinkSync } from 'node:fs'
import path from 'node:path'

export const CAPTURE_TOOL_VERSION = 2
export const RUNTIME_PROBE_PATH = 'utils/__captureProbe.js'
export const CAPTURE_SOURCE_SCOPE = 'app-pages-utils'

const SOURCE_EXTENSIONS = new Set(['.js', '.json', '.wxml', '.wxss', '.wxs'])

function runtimeSourceFiles(projectPath) {
  const files = ['app.js', 'app.json', 'app.wxss']
  function visit(relativeDir) {
    const absoluteDir = path.join(projectPath, relativeDir)
    if (!existsSync(absoluteDir)) return
    for (const entry of readdirSync(absoluteDir, { withFileTypes: true })) {
      const relative = path.posix.join(relativeDir, entry.name)
      if (entry.isDirectory()) visit(relative)
      else if (entry.isFile() && relative !== RUNTIME_PROBE_PATH && SOURCE_EXTENSIONS.has(path.extname(entry.name))) files.push(relative)
    }
  }
  visit('pages')
  visit('utils')
  return files.filter(relative => existsSync(path.join(projectPath, relative))).sort()
}

export function fingerprintRuntimeSources(projectPath) {
  const hash = createHash('sha256')
  for (const relative of runtimeSourceFiles(projectPath)) {
    hash.update(relative)
    hash.update('\0')
    hash.update(readFileSync(path.join(projectPath, relative)))
    hash.update('\0')
  }
  return { algorithm: 'sha256', scope: CAPTURE_SOURCE_SCOPE, fingerprint: hash.digest('hex') }
}

// A disposable compile challenge, never assigned by evaluate into the live runtime.
// Requiring the compiled module must echo this nonce and worktree; disk identity alone is insufficient.
function probeText(probe) {
  if (probe?.modulePath !== RUNTIME_PROBE_PATH || !/^[a-f0-9-]{36}$/.test(probe?.nonce || '') ||
      !/^[a-f0-9]{64}$/.test(probe?.sourceFingerprint || '') || !path.isAbsolute(probe?.projectPath || '')) throw new Error('Invalid runtime probe')
  return `module.exports = ${JSON.stringify(probe)}`
}

function confirmProbeWorktree(projectPath, probe) {
  probeText(probe)
  if (probe.projectPath !== path.resolve(projectPath)) throw new Error('Runtime probe worktree changed; prepare and compile again')
}

function actualWsPort(wsEndpoint) {
  let parsed
  try { parsed = new URL(wsEndpoint) } catch { throw new Error('A valid ws endpoint with an explicit actual port is required') }
  const port = Number(parsed.port)
  if (!['ws:', 'wss:'].includes(parsed.protocol) || !parsed.port || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('A valid ws endpoint with an explicit actual port is required')
  }
  return port
}

export function prepareRuntimeProbe(projectPath) {
  const projectRoot = path.resolve(projectPath)
  const probe = {
    modulePath: RUNTIME_PROBE_PATH,
    nonce: randomUUID(),
    sourceFingerprint: fingerprintRuntimeSources(projectRoot).fingerprint,
    projectPath: projectRoot
  }
  writeFileSync(path.resolve(projectRoot, RUNTIME_PROBE_PATH), probeText(probe), { flag: 'wx' })
  return probe
}
export function removeRuntimeProbe(projectPath, probe) {
  confirmProbeWorktree(projectPath, probe)
  const target = path.resolve(projectPath, RUNTIME_PROBE_PATH)
  if (readFileSync(target, 'utf8') !== probeText(probe)) throw new Error('Probe changed; refusing cleanup')
  unlinkSync(target)
}
export function confirmRuntimeProbe(projectPath, probe, loaded) {
  confirmProbeWorktree(projectPath, probe)
  if (fingerprintRuntimeSources(projectPath).fingerprint !== probe.sourceFingerprint) throw new Error('Runtime probe source changed; prepare and compile again')
  if (loaded?.modulePath !== probe.modulePath || loaded?.nonce !== probe.nonce ||
      loaded?.sourceFingerprint !== probe.sourceFingerprint || loaded?.projectPath !== probe.projectPath) {
    throw new Error('The loaded build does not match this compile challenge')
  }
  return {
    status: 'confirmed',
    method: 'compiled-module-challenge',
    modulePath: probe.modulePath,
    nonce: probe.nonce,
    sourceFingerprint: probe.sourceFingerprint,
    projectPath: probe.projectPath
  }
}

export function buildCaptureEvidence({
  projectPath,
  file,
  route,
  viewport,
  state,
  density = null,
  runtime = null,
  wsEndpoint = null,
  capturedAt = new Date().toISOString()
}) {
  const projectRoot = path.resolve(projectPath)
  let boundRuntime = runtime || { status: 'unconfirmed' }
  if (runtime?.status === 'confirmed') {
    confirmProbeWorktree(projectRoot, runtime)
    boundRuntime = { ...runtime, wsPort: actualWsPort(wsEndpoint) }
  }
  return {
    file,
    route,
    viewport,
    state,
    density,
    capturedAt,
    captureToolVersion: CAPTURE_TOOL_VERSION,
    source: fingerprintRuntimeSources(projectRoot),
    runtime: boundRuntime
  }
}

export function createCaptureEvidenceContext({ projectPath, runtimeProof = null, wsEndpoint = null }) {
  const projectRoot = path.resolve(projectPath)
  const context = {
    projectPath: projectRoot,
    sourceFingerprint: fingerprintRuntimeSources(projectRoot).fingerprint,
    nonce: null,
    wsPort: null
  }
  if (!runtimeProof && wsEndpoint === null) return context
  if (!runtimeProof) throw new Error('A runtime proof is required for current capture acceptance')
  confirmProbeWorktree(projectRoot, runtimeProof)
  return { ...context, nonce: runtimeProof.nonce, wsPort: actualWsPort(wsEndpoint) }
}

export function classifyCaptureEvidence(evidence, context) {
  const fingerprint = evidence && evidence.source && evidence.source.fingerprint
  if (!fingerprint) return 'historical-unbound'
  if (!context?.sourceFingerprint) return 'runtime-unconfirmed'
  if (fingerprint !== context.sourceFingerprint) return 'stale'
  const runtime = evidence.runtime
  return evidence.captureToolVersion === CAPTURE_TOOL_VERSION &&
    runtime?.status === 'confirmed' && runtime.method === 'compiled-module-challenge' &&
    runtime.sourceFingerprint === fingerprint && runtime.modulePath === RUNTIME_PROBE_PATH &&
    /^[a-f0-9-]{36}$/.test(context.nonce || '') && runtime.nonce === context.nonce &&
    path.isAbsolute(context.projectPath || '') && runtime.projectPath === context.projectPath &&
    Number.isInteger(context.wsPort) && context.wsPort > 0 && context.wsPort <= 65535 && runtime.wsPort === context.wsPort
    ? 'current' : 'runtime-unconfirmed'
}

export function assertCurrentCaptureEvidence(evidence, context) {
  const classification = classifyCaptureEvidence(evidence, context)
  if (classification !== 'current') throw new Error(`Capture evidence rejected (${classification}): ${evidence?.file || 'unknown file'}`)
  return evidence
}
