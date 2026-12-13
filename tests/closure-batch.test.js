const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const test = require('node:test')
const { checkClosureBatch } = require('./tools/checkClosureBatch.cjs')

const child = (number, changes) => ({
  number, html_url: `https://github.com/Baker4real/minmin-calendar/issues/${number}`,
  parent_issue_url: 'https://api.github.com/repos/Baker4real/minmin-calendar/issues/100',
  state: 'closed', state_reason: 'completed', ...changes
})

test('only the approved children are verified across pages, including when other children change', () => {
  const pages = [[child(102), child(103)], [child(101), child(104, { state: 'open', state_reason: null })]]
  assert.deepEqual(checkClosureBatch(100, [101, 102], pages), { parent: 100, verified: [101, 102], outsideBatch: 2 })
})

test('an unrelated child cannot replace a missing, reopened, moved or abandoned target', () => {
  for (const replacement of [child(102), child(101, { state: 'open' }), child(101, { state_reason: 'not_planned' }),
    child(101, { parent_issue_url: 'https://api.github.com/repos/Baker4real/minmin-calendar/issues/99' }),
    child(101, { html_url: 'https://github.com/other/project/issues/101' })]) {
    assert.throws(() => checkClosureBatch(100, [101], [[replacement]]), /#101/)
  }
})

test('closure batches require explicit distinct child numbers and unambiguous readbacks', () => {
  for (const ids of [[], [0], [-1], [1.2], [NaN], [100], [101, 101]]) {
    assert.throws(() => checkClosureBatch(100, ids, [[child(101)]]), /batch/)
  }
  assert.throws(() => checkClosureBatch(100, [101], [[child(101)], [child(101)]]), /#101/)
  assert.throws(() => checkClosureBatch(100, [101], [child(101)]), /pages/)
})

test('parent closure binds the frozen child list to the tracker total and every REST page', () => {
  const pages = [[child(102)], [child(101)]]
  const full = (ids, total, input = pages) => checkClosureBatch(100, ids, input, { expectedTotal: total })
  assert.equal(full([101, 102], 2).outsideBatch, 0)
  assert.throws(() => full([102], 2, [pages[0]]), /total/)
  assert.throws(() => full([101, 102], 2, [...pages, [child(103)]]), /total/)
  assert.throws(() => full([101], 2), /total/)
  assert.throws(() => full([101, 103], 2), /missing child #103/)
  assert.throws(() => full([101, 102], 2, [[child(101)], [child(102, { state_reason: null })]]), /#102/)
  for (const count of [0, -1, null, '2', 2.5, NaN]) assert.throws(() => full([101, 102], count), /total/)
})

test('closure CLI keeps partial batches separate from explicit parent checks', () => {
  const run = (...args) => spawnSync(process.execPath, [require.resolve('./tools/checkClosureBatch.cjs'), '100', ...args], {
    input: JSON.stringify([[child(101)], [child(102)]]), encoding: 'utf8'
  })
  assert.equal(JSON.parse(run('101').stdout).outsideBatch, 1)
  assert.equal(run('101,102', '--expect-total', '2').status, 0)
  assert.match(run('101', '--expect-total', '2').stderr, /total/)
  for (const args of [['--expect-total'], ['--expect-total', '2x'], ['--wrong', '2'], ['--expect-total', '2', '3']]) {
    assert.equal(run('101,102', ...args).status, 1)
  }
})
