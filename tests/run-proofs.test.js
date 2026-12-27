const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')

const { PROOFS, selectProofs } = require('./tools/runProofs.cjs')

test('verify:proofs registers existing offline Playwright proof scripts and validates --only', () => {
  assert.ok(PROOFS.length >= 7)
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
