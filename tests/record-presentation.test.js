const assert = require('node:assert/strict')
const test = require('node:test')

const cycle = require('../utils/cycle')
const recordPresentation = require('../utils/recordPresentation')

const NBSP = String.fromCharCode(0x00a0)

test('recordPresentation owns only the structured count/sequence/aria surface and retires author/note helpers', () => {
  const keptKeys = [
    'formatMemoryCountLabel',
    'deriveMemorySameDaySequence',
    'findMemorySameDaySequence',
    'memoryEditAriaLabel'
  ]
  const retiredKeys = [
    'MEMORY_EMPTY_NOTE',
    'recordAuthorLabel',
    'recordNoteSummary'
  ]
  assert.deepEqual(Object.keys(recordPresentation).sort(), [...keptKeys].sort())
  for (const key of keptKeys) {
    assert.ok(key in recordPresentation, `recordPresentation exports ${key}`)
    assert.equal(key in cycle, false, `cycle.js no longer exports ${key}`)
  }
  for (const key of retiredKeys) {
    assert.equal(key in recordPresentation, false, `recordPresentation retires ${key}`)
    assert.equal(key in cycle, false, `cycle.js does not export ${key}`)
  }
})

test('formatMemoryCountLabel enforces the single same-day count badge threshold (0-1 empty, 2-9 digits, 10+ 9+)', () => {
  const cases = [
    [0, ''],
    [1, ''],
    [1.9, ''],
    [-2, ''],
    [NaN, ''],
    [Infinity, ''],
    [null, ''],
    [undefined, ''],
    [2, '2'],
    [2.8, '2'],
    [3, '3'],
    ['3', '3'],
    [9, '9'],
    [10, '9+'],
    [99, '9+']
  ]
  for (const [input, expected] of cases) {
    assert.equal(recordPresentation.formatMemoryCountLabel(input), expected, `count=${String(input)}`)
  }
})

test('deriveMemorySameDaySequence and findMemorySameDaySequence derive dynamic sequences, recompute on deletion, and never mutate inputs', () => {
  const three = [
    { _id: 'm1', date: '2026-06-12', note: '早' },
    { _id: 'm2', date: '2026-06-12', note: '' },
    { _id: 'm3', date: '2026-06-12', note: '晚' },
    { _id: 'solo', date: '2026-06-03', note: '独一条' },
    { date: 'invalid-date', note: '忽略非法日期' }
  ]
  const snapshot = structuredClone(three)

  assert.deepEqual(recordPresentation.deriveMemorySameDaySequence(three), [
    { sequence: 1, sameDayCount: 3, sequenceLabel: `第 1${NBSP}次` },
    { sequence: 2, sameDayCount: 3, sequenceLabel: `第 2${NBSP}次` },
    { sequence: 3, sameDayCount: 3, sequenceLabel: `第 3${NBSP}次` },
    { sequence: 0, sameDayCount: 1, sequenceLabel: '' },
    { sequence: 0, sameDayCount: 0, sequenceLabel: '' }
  ])
  assert.deepEqual(three, snapshot, 'input array and records remain untouched')
  assert.deepEqual(recordPresentation.findMemorySameDaySequence(three, 'm2'), {
    sequence: 2, sameDayCount: 3, sequenceLabel: `第 2${NBSP}次`
  })
  assert.deepEqual(recordPresentation.findMemorySameDaySequence(three, 'solo'), {
    sequence: 0, sameDayCount: 1, sequenceLabel: ''
  })
  assert.deepEqual(recordPresentation.findMemorySameDaySequence(three, 'missing'), {
    sequence: 0, sameDayCount: 0, sequenceLabel: ''
  })
  assert.deepEqual(recordPresentation.findMemorySameDaySequence(null, 'm1'), {
    sequence: 0, sameDayCount: 0, sequenceLabel: ''
  })
  assert.deepEqual(recordPresentation.findMemorySameDaySequence([{ id: 'alt-1', date: '2026-06-12' }, { id: 'alt-2', date: '2026-06-12' }], 'alt-2'), {
    sequence: 2, sameDayCount: 2, sequenceLabel: `第 2${NBSP}次`
  })

  // 三条删掉第一条：剩余两条自动重算为第 1 次、第 2 次
  const two = three.slice(1, 3)
  assert.deepEqual(recordPresentation.deriveMemorySameDaySequence(two), [
    { sequence: 1, sameDayCount: 2, sequenceLabel: `第 1${NBSP}次` },
    { sequence: 2, sameDayCount: 2, sequenceLabel: `第 2${NBSP}次` }
  ])
  assert.equal(recordPresentation.findMemorySameDaySequence(two, 'm3').sequenceLabel, `第 2${NBSP}次`)

  // 两条删掉一条：仅剩一条时去掉序号
  const one = two.slice(1)
  assert.deepEqual(recordPresentation.deriveMemorySameDaySequence(one), [
    { sequence: 0, sameDayCount: 1, sequenceLabel: '' }
  ])
  assert.equal(recordPresentation.findMemorySameDaySequence(one, 'm3').sequenceLabel, '')

  // 不带 _id 的纯记录也可派生（供本月小结等投影复用）
  assert.deepEqual(recordPresentation.deriveMemorySameDaySequence([
    { date: '2026-06-12', note: '' },
    { date: '2026-06-12', note: '散步' }
  ]).map(item => item.sequenceLabel), [`第 1${NBSP}次`, `第 2${NBSP}次`])
  assert.deepEqual(recordPresentation.deriveMemorySameDaySequence(null), [])
})

test('memoryEditAriaLabel joins only edit action, date, and optional sequenceLabel while ignoring legacy note/author fields', () => {
  const cases = [
    [
      { dateText: '6月12⁠日' },
      '编辑欢乐时光，6月12⁠日'
    ],
    [
      { dateText: '6月12⁠日', sequenceLabel: `第 1${NBSP}次` },
      `编辑欢乐时光，6月12⁠日，第 1${NBSP}次`
    ],
    [
      { dateText: '6月12⁠日', sequenceLabel: `第 2${NBSP}次`, note: '散步', authorLabel: '我记的' },
      `编辑欢乐时光，6月12⁠日，第 2${NBSP}次`
    ],
    [
      { dateText: '6月12⁠日', note: '历史旧正文', authorLabel: 'TA 记的' },
      '编辑欢乐时光，6月12⁠日'
    ],
    [
      {},
      '编辑欢乐时光'
    ]
  ]
  for (const [input, expected] of cases) {
    assert.equal(recordPresentation.memoryEditAriaLabel(input), expected)
  }
})
