const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')

const runProofs = require('./tools/runProofs.cjs')
const jadePageProof = require('./tools/jadePageProof.cjs')
const { PROOFS, selectProofs } = runProofs

test('verify:proofs registers existing offline Playwright proof scripts and validates --only', () => {
  assert.ok(PROOFS.length >= 9)
  assert.ok(PROOFS.includes('periodEditorProof.cjs'), 'periodEditorProof.cjs must be managed by verify:proofs')
  assert.ok(PROOFS.includes('settingsProof.cjs'), 'settingsProof.cjs must be managed by verify:proofs')
  for (const script of PROOFS) {
    assert.equal(fs.existsSync(path.join(__dirname, 'tools', script)), true, `${script} must exist`)
  }
  assert.deepEqual(selectProofs([]), PROOFS)
  assert.deepEqual(selectProofs(['--only', 'monthlyVinylProof,vinylBrowseProof.cjs']), [
    'monthlyVinylProof.cjs',
    'vinylBrowseProof.cjs'
  ])
  assert.throws(() => selectProofs(['--only', 'nonexistentProof']), /Unknown proof/)
  assert.throws(() => selectProofs(['--bad-flag']), /Usage:/)
})

test('every tests/tools/*Proof.cjs file is registered in PROOFS or PROOF_HELPERS and rejects unregistered proof scripts', () => {
  const helpers = runProofs.PROOF_HELPERS || []
  const overlap = PROOFS.filter(script => helpers.includes(script))
  assert.deepEqual(overlap, [], 'a script cannot be registered in both PROOFS and PROOF_HELPERS')
  for (const helper of helpers) {
    assert.equal(fs.existsSync(path.join(__dirname, 'tools', helper)), true, `${helper} must exist`)
  }
  const proofFiles = fs.readdirSync(path.join(__dirname, 'tools'))
    .filter(name => /Proof\.cjs$/.test(name))
    .sort()
  assert.equal(typeof runProofs.findUnregisteredProofs, 'function', 'runProofs must export findUnregisteredProofs')
  assert.deepEqual(
    runProofs.findUnregisteredProofs(proofFiles),
    [],
    'every tests/tools/*Proof.cjs file must be registered in PROOFS or PROOF_HELPERS'
  )
  // Negative control: a newly dropped unregistered *Proof.cjs must be flagged immediately.
  assert.deepEqual(
    runProofs.findUnregisteredProofs([...proofFiles, 'unregisteredOrphanProof.cjs']),
    ['unregisteredOrphanProof.cjs']
  )
})

test('jadePageProof centralizes WXSS page->body rewrite, rpx->px conversion, HTML shell and browser launch across managed proofs', () => {
  const {
    rewritePageSelector,
    rpxToPx,
    loadProofWxss,
    compileProofCss,
    buildProofDocument,
    launchProofBrowser,
    withProofBrowser,
    readBrandWxml,
    checkSegment,
    checkTextContrast
  } = jadePageProof
  for (const fn of [
    rewritePageSelector, rpxToPx, loadProofWxss, compileProofCss, buildProofDocument,
    launchProofBrowser, withProofBrowser, readBrandWxml, checkSegment, checkTextContrast
  ]) {
    assert.equal(typeof fn, 'function')
  }
  assert.equal(rewritePageSelector('page {\n  color: red;\n}\n.page { color: blue; }'), 'body {\n  color: red;\n}\n.page { color: blue; }')
  assert.equal(rpxToPx('margin: -12rpx 0.5rpx 750rpx; height: 100px;', 375), 'margin: -6px 0.25px 375px; height: 100px;')
  assert.throws(() => rpxToPx('10rpx', 0), /positive/)
  const compiled = compileProofCss(['app.wxss'], 375)
  assert.match(compiled, /^body \{/m)
  assert.doesNotMatch(compiled, /\d+rpx/)
  const doc = buildProofDocument({
    resetCss: 'view{display:block}',
    css: '.card{width:10px}',
    overrideCss: 'body{overflow:hidden}',
    body: '<div class="card"></div>'
  })
  assert.equal(
    doc,
    '<!doctype html><style>body{margin:0}view{display:block}.card{width:10px}body{overflow:hidden}</style><div class="card"></div>'
  )

  for (const script of PROOFS) {
    const source = fs.readFileSync(path.join(__dirname, 'tools', script), 'utf8')
    assert.match(source, /require\(['"]\.\/jadePageProof\.cjs['"]\)/, `${script} must reuse jadePageProof.cjs`)
    assert.doesNotMatch(source, /PLAYWRIGHT_BROWSERS_PATH/, `${script} must launch Chromium through jadePageProof.cjs`)
    assert.doesNotMatch(source, /\.replace\(\/\^page\\s\*\\\{\/gm/, `${script} must rewrite page->body through jadePageProof.cjs`)
  }
})

test('runProofs formats timeout, signal and non-zero exit details explicitly on proof failure', () => {
  assert.equal(typeof runProofs.formatProofOutcome, 'function', 'runProofs must export formatProofOutcome')
  assert.equal(
    runProofs.formatProofOutcome('vinylBrowseProof.cjs', '24.5', { status: 0, signal: null, error: null }),
    'PASS proof vinylBrowseProof.cjs (24.5s)'
  )
  assert.equal(
    runProofs.formatProofOutcome('vinylBrowseProof.cjs', '4.2', { status: 1, signal: null, error: null }),
    'FAIL proof vinylBrowseProof.cjs (4.2s; exit=1)'
  )
  assert.equal(
    runProofs.formatProofOutcome('vinylBrowseProof.cjs', '180.0', {
      status: null,
      signal: 'SIGTERM',
      error: Object.assign(new Error('spawnSync ETIMEDOUT'), { code: 'ETIMEDOUT' })
    }),
    'FAIL proof vinylBrowseProof.cjs (180.0s; error=ETIMEDOUT, signal=SIGTERM)'
  )
})
