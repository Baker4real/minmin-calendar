const assert = require('node:assert/strict')
const test = require('node:test')

const cycle = require('../utils/cycle')
const {
  EXPANDED,
  COLLAPSED,
  buildMemoryMonthGroups,
  applyMemoryMonthExpansion,
  pruneMemoryMonthChoices
} = require('../utils/memoryMonthGroups')

const NBSP = String.fromCharCode(0x00a0)

test('cycle same-day sequence helper derives dynamic sequences, recomputes on deletion, and supports id lookup without mutating inputs', () => {
  assert.equal(cycle.MEMORY_EMPTY_NOTE, '未写正文')

  const three = [
    { _id: 'm1', date: '2026-06-12', note: '早' },
    { _id: 'm2', date: '2026-06-12', note: '' },
    { _id: 'm3', date: '2026-06-12', note: '晚' },
    { _id: 'solo', date: '2026-06-03', note: '独一条' },
    { date: 'invalid-date', note: '忽略非法日期' }
  ]
  const snapshot = structuredClone(three)

  assert.deepEqual(cycle.deriveMemorySameDaySequence(three), [
    { sequence: 1, sameDayCount: 3, sequenceLabel: `第 1${NBSP}次` },
    { sequence: 2, sameDayCount: 3, sequenceLabel: `第 2${NBSP}次` },
    { sequence: 3, sameDayCount: 3, sequenceLabel: `第 3${NBSP}次` },
    { sequence: 0, sameDayCount: 1, sequenceLabel: '' },
    { sequence: 0, sameDayCount: 0, sequenceLabel: '' }
  ])
  assert.deepEqual(three, snapshot, 'input array and records remain untouched')
  assert.deepEqual(cycle.findMemorySameDaySequence(three, 'm2'), {
    sequence: 2, sameDayCount: 3, sequenceLabel: `第 2${NBSP}次`
  })
  assert.deepEqual(cycle.findMemorySameDaySequence(three, 'solo'), {
    sequence: 0, sameDayCount: 1, sequenceLabel: ''
  })
  assert.deepEqual(cycle.findMemorySameDaySequence(three, 'missing'), {
    sequence: 0, sameDayCount: 0, sequenceLabel: ''
  })

  // 三条删掉第一条：剩余两条自动重算为第 1 次、第 2 次
  const two = three.slice(1, 3)
  assert.deepEqual(cycle.deriveMemorySameDaySequence(two), [
    { sequence: 1, sameDayCount: 2, sequenceLabel: `第 1${NBSP}次` },
    { sequence: 2, sameDayCount: 2, sequenceLabel: `第 2${NBSP}次` }
  ])
  assert.equal(cycle.findMemorySameDaySequence(two, 'm3').sequenceLabel, `第 2${NBSP}次`)

  // 两条删掉一条：仅剩一条时去掉序号
  const one = two.slice(1)
  assert.deepEqual(cycle.deriveMemorySameDaySequence(one), [
    { sequence: 0, sameDayCount: 1, sequenceLabel: '' }
  ])
  assert.equal(cycle.findMemorySameDaySequence(one, 'm3').sequenceLabel, '')

  // 不带 _id 的纯记录也可派生（供本月小结等投影复用）
  assert.deepEqual(cycle.deriveMemorySameDaySequence([
    { date: '2026-06-12', note: '' },
    { date: '2026-06-12', note: '散步' }
  ]).map(item => item.sequenceLabel), [`第 1${NBSP}次`, `第 2${NBSP}次`])
  assert.deepEqual(cycle.deriveMemorySameDaySequence(null), [])
})

test('cycle formatMemoryCountLabel owns the single same-day count badge threshold (0-1 empty, 2-9 digits, 10+ 9+)', () => {
  for (const [input, expected] of [
    [0, ''],
    [1, ''],
    [-2, ''],
    [NaN, ''],
    [null, ''],
    [undefined, ''],
    [2, '2'],
    [3, '3'],
    ['3', '3'],
    [9, '9'],
    [10, '9+'],
    [99, '9+']
  ]) {
    assert.equal(cycle.formatMemoryCountLabel(input), expected, `count=${String(input)}`)
  }
})

test('cycle memoryEditAriaLabel accepts optional sequenceLabel while preserving backward compatibility', () => {
  assert.equal(
    cycle.memoryEditAriaLabel({ dateText: '6月12⁠日', note: '散步', authorLabel: '我记的' }),
    '编辑欢乐时光，6月12⁠日，散步，我记的'
  )
  assert.equal(
    cycle.memoryEditAriaLabel({ dateText: '6月12⁠日', sequenceLabel: `第 1${NBSP}次`, note: '散步', authorLabel: '我记的' }),
    `编辑欢乐时光，6月12⁠日，第 1${NBSP}次，散步，我记的`
  )
  assert.equal(
    cycle.memoryEditAriaLabel({ dateText: '6月12⁠日', sequenceLabel: `第 2${NBSP}次`, note: '   ', authorLabel: 'TA 记的' }),
    `编辑欢乐时光，6月12⁠日，第 2${NBSP}次，TA 记的`
  )
  assert.equal(
    cycle.memoryEditAriaLabel({ dateText: '6月12⁠日', sequenceLabel: `第 2${NBSP}次`, note: '' }),
    `编辑欢乐时光，6月12⁠日，第 2${NBSP}次`
  )
})

function rowsById(groups) {
  return Object.fromEntries(groups.flatMap(group => group.records).map(row => [row._id, row]))
}

// issue #157 / #348：「记录」tab 欢乐时光月份列表的每一行，读屏名说出日期、同日次序（同日多条时）、
// 非空备注的短摘要，房间已配对时（页面给行加了作者标签）再说出作者；空白备注不留多余标点；单条日期不带序号
test('memory month rows read out the date, same-day sequence, a short note and the paired author', () => {
  const today = '2026-10-20'
  const longNote = '第一次一起做饭\n结果把锅烧糊了只好叫外卖再看一部电影'

  const pairedGroups = buildMemoryMonthGroups([
    { _id: 'a1', date: '2026-10-08', note: '海边散步', authorLabel: '我记的' },
    { _id: 'a2', date: '2026-10-08', note: '  ', authorLabel: 'TA 记的' },
    { _id: 'a3', date: '2026-10-02', note: longNote, authorLabel: '我记的' },
    { _id: 'nye', date: '2025-12-31', note: '' }
  ], { today })
  const paired = rowsById(pairedGroups)
  assert.deepEqual(pairedGroups[0].records.map(row => [row._id, row.sequenceLabel]), [
    ['a1', `第 1${NBSP}次`],
    ['a2', `第 2${NBSP}次`],
    ['a3', undefined]
  ])
  assert.equal(Object.hasOwn(paired.a3, 'sequenceLabel'), false)
  assert.equal(Object.hasOwn(paired.nye, 'sequenceLabel'), false)
  assert.equal(paired.a1.ariaLabel, `编辑欢乐时光，10月8⁠日，第 1${NBSP}次，海边散步，我记的`)
  assert.equal(paired.a2.ariaLabel, `编辑欢乐时光，10月8⁠日，第 2${NBSP}次，TA 记的`)
  assert.equal(paired.a3.ariaLabel, '编辑欢乐时光，10月2⁠日，第一次一起做饭 结果把锅烧糊了只好叫外卖…，我记的')
  assert.equal(paired.nye.ariaLabel, '编辑欢乐时光，2025年12月31⁠日')
  assert.deepEqual(
    [paired.a1.dayLabel, paired.a1.sequenceLabel, paired.a1.note, paired.a1.authorLabel],
    ['10月8⁠日', `第 1${NBSP}次`, '海边散步', '我记的']
  )
  assert.equal(paired.a3.note, longNote)

  // 未配对：页面不给作者标签，读屏名也不新增作者，同日多条仍带序号可辨
  const unpaired = rowsById(buildMemoryMonthGroups([
    { _id: 'a1', date: '2026-10-08', note: '海边散步' },
    { _id: 'a2', date: '2026-10-08', note: '  ' },
    { _id: 'a3', date: '2026-10-02', note: longNote }
  ], { today }))
  assert.equal(unpaired.a1.ariaLabel, `编辑欢乐时光，10月8⁠日，第 1${NBSP}次，海边散步`)
  assert.equal(unpaired.a2.ariaLabel, `编辑欢乐时光，10月8⁠日，第 2${NBSP}次`)
  assert.equal(unpaired.a3.ariaLabel, '编辑欢乐时光，10月2⁠日，第一次一起做饭 结果把锅烧糊了只好叫外卖…')
  assert.equal(unpaired.a1.authorLabel, undefined)
})

test('buildMemoryMonthGroups recomputes same-day sequences across deletions while keeping chronological order and paired authors', () => {
  const today = '2026-10-20'
  const three = [
    { _id: 'm1', date: '2026-10-08', note: '', authorLabel: '我记的' },
    { _id: 'm2', date: '2026-10-08', note: '晚饭', authorLabel: 'TA 记的' },
    { _id: 'm3', date: '2026-10-08', note: '   ', authorLabel: '我记的' }
  ]
  assert.deepEqual(
    buildMemoryMonthGroups(three, { today })[0].records.map(row => [row._id, row.sequenceLabel, row.note, row.authorLabel]),
    [
      ['m1', `第 1${NBSP}次`, '', '我记的'],
      ['m2', `第 2${NBSP}次`, '晚饭', 'TA 记的'],
      ['m3', `第 3${NBSP}次`, '', '我记的']
    ]
  )

  // 三条删掉第一条：剩下两条自动重算为第 1 次、第 2 次
  const afterFirstDelete = three.slice(1)
  assert.deepEqual(
    buildMemoryMonthGroups(afterFirstDelete, { today })[0].records.map(row => [row._id, row.sequenceLabel, row.authorLabel]),
    [
      ['m2', `第 1${NBSP}次`, 'TA 记的'],
      ['m3', `第 2${NBSP}次`, '我记的']
    ]
  )

  // 两条再删掉一条：剩一条去掉序号，仍保留作者
  const afterSecondDelete = afterFirstDelete.slice(1)
  const [solo] = buildMemoryMonthGroups(afterSecondDelete, { today })[0].records
  assert.equal(Object.hasOwn(solo, 'sequenceLabel'), false)
  assert.equal(solo.authorLabel, '我记的')
  assert.equal(solo.ariaLabel, '编辑欢乐时光，10月8⁠日，我记的')
})

test('pruneMemoryMonthChoices and applyMemoryMonthExpansion drop stale deleted month keys without locking remaining months collapsed', () => {
  const groups = buildMemoryMonthGroups([
    { _id: 'sep', date: '2026-09-18', note: '九月' },
    { _id: 'aug', date: '2026-08-05', note: '八月' }
  ], { today: '2026-10-20' })

  // 只有已删掉的 2026-10 存在旧手动键时，清理后回退默认（展开剩余最新月 2026-09）
  assert.deepEqual(pruneMemoryMonthChoices({ '2026-10': COLLAPSED }, groups), {})
  assert.deepEqual(
    applyMemoryMonthExpansion(groups, { '2026-10': COLLAPSED }).map(g => [g.key, g.expanded]),
    [['2026-09', true], ['2026-08', false]]
  )

  // 仍存在月份的手动选择保留，只移除已删空月份的过期键
  const pruned = pruneMemoryMonthChoices({ '2026-10': COLLAPSED, '2026-08': EXPANDED }, groups)
  assert.deepEqual(pruned, { '2026-08': EXPANDED })
  assert.deepEqual(
    applyMemoryMonthExpansion(groups, pruned).map(g => [g.key, g.expanded]),
    [['2026-09', false], ['2026-08', true]]
  )
})
