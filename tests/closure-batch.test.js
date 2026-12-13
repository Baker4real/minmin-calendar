const assert = require('node:assert/strict')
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
