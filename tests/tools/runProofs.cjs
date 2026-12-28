#!/usr/bin/env node
// Unified runner for core offline Playwright visual/layout/interaction proof scripts.
// Keeps `npm run verify` fast while catching silent drift in UI proof scripts before closeout.

const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { sharedNodeModulesPath } = require('./playwrightBrowsers.cjs')

const root = path.resolve(__dirname, '../..')
const PROOFS = [
  'calendarJadeProof.cjs',
  'monthlyVinylProof.cjs',
  'vinylBrowseProof.cjs',
  'memoryLetterProof.cjs',
  'monthlyRecapProof.cjs',
  'recordListsProof.cjs',
  'sheetHelpProof.cjs',
  'periodEditorProof.cjs',
  'settingsProof.cjs',
  'reviewDialProof.cjs'
]

// Shared offline proof harness modules (not standalone CLI proof scripts).
const PROOF_HELPERS = [
  'jadePageProof.cjs'
]

function findUnregisteredProofs(files, { proofs = PROOFS, helpers = PROOF_HELPERS } = {}) {
  const registered = new Set([...proofs, ...helpers])
  return [...files]
    .filter(name => /Proof\.cjs$/.test(name) && !registered.has(name))
    .sort()
}

function selectProofs(argv) {
  let only = null
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--only' && argv[i + 1]) {
      only = argv[++i].split(',').map(name => name.trim()).filter(Boolean)
    } else {
      throw new Error('Usage: node tests/tools/runProofs.cjs [--only name1,name2]')
    }
  }
  if (!only) return PROOFS
  const selected = only.map(name => (name.endsWith('.cjs') ? name : `${name}.cjs`))
  const unknown = selected.filter(name => !PROOFS.includes(name))
  if (unknown.length) throw new Error(`Unknown proof script(s): ${unknown.join(', ')}`)
  return selected
}

function formatProofOutcome(script, elapsedSeconds, res) {
  const ok = res && res.status === 0 && !res.error
  if (ok) return `PASS proof ${script} (${elapsedSeconds}s)`
  const details = []
  if (res && res.error) details.push(`error=${res.error.code || res.error.message || 'unknown'}`)
  if (res && res.signal) details.push(`signal=${res.signal}`)
  if (res && typeof res.status === 'number') details.push(`exit=${res.status}`)
  return details.length
    ? `FAIL proof ${script} (${elapsedSeconds}s; ${details.join(', ')})`
    : `FAIL proof ${script} (${elapsedSeconds}s)`
}

function main(argv = process.argv.slice(2)) {
  const selected = selectProofs(argv)
  const env = { ...process.env }
  const shared = sharedNodeModulesPath(root)
  if (shared) env.NODE_PATH = env.NODE_PATH ? `${shared}${path.delimiter}${env.NODE_PATH}` : shared

  let allOk = true
  for (const script of selected) {
    const started = Date.now()
    const fullPath = path.join(__dirname, script)
    const res = spawnSync(process.execPath, [fullPath], { cwd: root, env, stdio: 'inherit', timeout: 180000 })
    const elapsed = ((Date.now() - started) / 1000).toFixed(1)
    const ok = res.status === 0 && !res.error
    console.log(formatProofOutcome(script, elapsed, res))
    if (!ok) {
      allOk = false
      break
    }
  }
  process.exitCode = allOk ? 0 : 1
}

if (require.main === module) main()
module.exports = { PROOFS, PROOF_HELPERS, selectProofs, findUnregisteredProofs, formatProofOutcome }
