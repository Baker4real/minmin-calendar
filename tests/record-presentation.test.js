const assert = require('node:assert/strict')
const test = require('node:test')

const cycle = require('../utils/cycle')
const recordPresentation = require('../utils/recordPresentation')

const NBSP = String.fromCharCode(0x00a0)

test('recordPresentation owns the record-display surface detached from cycle.js', () => {
  const movedKeys = [
    'MEMORY_EMPTY_NOTE',
    'formatMemoryCountLabel',
    'deriveMemorySameDaySequence',
    'findMemorySameDaySequence',
    'recordAuthorLabel',
    'recordNoteSummary',
    'memoryEditAriaLabel'
  ]
  for (const key of movedKeys) {
    assert.ok(key in recordPresentation, `recordPresentation exports ${key}`)
    assert.equal(key in cycle, false, `cycle.js no longer exports ${key}`)
  }
  assert.equal(recordPresentation.MEMORY_EMPTY_NOTE, '未写正文')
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

test('recordAuthorLabel returns paired author labels only when paired is strictly true and createdByMe is boolean', () => {
  const cases = [
    [{ createdByMe: true }, { paired: true }, '我记的'],
    [{ createdByMe: false }, { paired: true }, 'TA 记的'],
    [{ createdByMe: true }, { paired: false }, ''],
    [{ createdByMe: false }, {}, ''],
    [{ createdByMe: true }, undefined, ''],
    [{ createdByMe: 'true' }, { paired: true }, ''],
    [{}, { paired: true }, ''],
    [null, { paired: true }, '']
  ]
  for (const [record, options, expected] of cases) {
    assert.equal(recordPresentation.recordAuthorLabel(record, options), expected)
  }
})

test('recordNoteSummary collapses whitespace to one line and truncates past 20 Unicode characters with ellipsis', () => {
  const exact20 = '一二三四五六七八九十一二三四五六七八九十'
  const over20 = `${exact20}多`
  const emoji21 = `${'🎉'.repeat(20)}✨`
  const cases = [
    ['', ''],
    ['   \n\t  ', ''],
    [null, ''],
    [undefined, ''],
    ['  海边\n  散步\t傍晚  ', '海边 散步 傍晚'],
    [exact20, exact20],
    [over20, `${exact20}…`],
    ['1234567890123456789 extra', '1234567890123456789…'],
    [emoji21, `${'🎉'.repeat(20)}…`]
  ]
  for (const [note, expected] of cases) {
    assert.equal(recordPresentation.recordNoteSummary(note), expected, `note=${String(note)}`)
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

test('memoryEditAriaLabel joins non-empty parts cleanly with optional sequenceLabel, note summary, and author', () => {
  const cases = [
    [
      { dateText: '6月12⁠日', note: '散步', authorLabel: '我记的' },
      '编辑欢乐时光，6月12⁠日，散步，我记的'
    ],
    [
      { dateText: '6月12⁠日', sequenceLabel: `第 1${NBSP}次`, note: '散步', authorLabel: '我记的' },
      `编辑欢乐时光，6月12⁠日，第 1${NBSP}次，散步，我记的`
    ],
    [
      { dateText: '6月12⁠日', sequenceLabel: `第 2${NBSP}次`, note: '   ', authorLabel: 'TA 记的' },
      `编辑欢乐时光，6月12⁠日，第 2${NBSP}次，TA 记的`
    ],
    [
      { dateText: '6月12⁠日', sequenceLabel: `第 2${NBSP}次`, note: '' },
      `编辑欢乐时光，6月12⁠日，第 2${NBSP}次`
    ],
    [
      { dateText: '6月12⁠日', note: '第一次一起做饭\n结果把锅烧糊了只好叫外卖再看一部电影' },
      '编辑欢乐时光，6月12⁠日，第一次一起做饭 结果把锅烧糊了只好叫外卖…'
    ]
  ]
  for (const [input, expected] of cases) {
    assert.equal(recordPresentation.memoryEditAriaLabel(input), expected)
  }
})
