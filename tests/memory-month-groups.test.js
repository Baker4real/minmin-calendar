const assert = require('node:assert/strict')
const test = require('node:test')

const {
  EXPANDED,
  COLLAPSED,
  buildMemoryMonthGroups,
  applyMemoryMonthExpansion,
  pruneMemoryMonthChoices
} = require('../utils/memoryMonthGroups')

const NBSP = String.fromCharCode(0x00a0)

function rowsById(groups) {
  return Object.fromEntries(groups.flatMap(group => group.records).map(row => [row._id, row]))
}

// ADR-0010 / ADR-0011：「记录」tab 欢乐时光月份列表的每一行，读屏名只说编辑动作、日期与同日次序（同日多条时），
// 不产出也不读取任何备注或作者字段；月份卡头只展示年月与次数，不产出摘录。
test('memory month rows and headers emit only date, count, and same-day sequence while omitting excerpt, note, and author', () => {
  const today = '2026-10-20'
  const longNote = '第一次一起做饭\n结果把锅烧糊了只好叫外卖再看一部电影'

  const groups = buildMemoryMonthGroups([
    { _id: 'a1', date: '2026-10-08', note: '海边散步', createdByMe: true, authorLabel: '我记的' },
    { _id: 'a2', date: '2026-10-08', note: '  ', createdByMe: false, authorLabel: 'TA 记的' },
    { _id: 'a3', date: '2026-10-02', note: longNote, createdByMe: true, authorLabel: '我记的' },
    { _id: 'nye', date: '2025-12-31', note: '跨年旧备注' }
  ], { today })

  assert.equal(groups[0].title, `2026年10月 · 3${NBSP}次`)
  assert.equal(groups[1].title, `2025年12月 · 1${NBSP}次`)
  assert.equal(Object.hasOwn(groups[0], 'excerpt'), false)
  assert.equal(Object.hasOwn(groups[1], 'excerpt'), false)

  const expanded = applyMemoryMonthExpansion(groups, {})
  assert.equal(expanded[0].expanded, true)
  assert.equal(expanded[0].ariaLabel, `2026年10月，3${NBSP}次欢乐时光，已展开`)
  assert.equal(expanded[1].expanded, false)
  assert.equal(expanded[1].ariaLabel, `2025年12月，1${NBSP}次欢乐时光，已收起`)

  const rows = rowsById(groups)
  assert.deepEqual(groups[0].records.map(row => [row._id, row.sequenceLabel]), [
    ['a1', `第 1${NBSP}次`],
    ['a2', `第 2${NBSP}次`],
    ['a3', undefined]
  ])
  assert.equal(Object.hasOwn(rows.a3, 'sequenceLabel'), false)
  assert.equal(Object.hasOwn(rows.nye, 'sequenceLabel'), false)
  assert.equal(rows.a1.ariaLabel, `编辑欢乐时光，10月8⁠日，第 1${NBSP}次`)
  assert.equal(rows.a2.ariaLabel, `编辑欢乐时光，10月8⁠日，第 2${NBSP}次`)
  assert.equal(rows.a3.ariaLabel, '编辑欢乐时光，10月2⁠日')
  assert.equal(rows.nye.ariaLabel, '编辑欢乐时光，2025年12月31⁠日')
  for (const row of Object.values(rows)) {
    assert.equal(Object.hasOwn(row, 'note'), false)
    assert.equal(Object.hasOwn(row, 'authorLabel'), false)
  }
  assert.doesNotMatch(JSON.stringify(expanded), /海边散步|第一次一起做饭|跨年旧备注|我记的|TA 记的|未写正文/)
})

test('buildMemoryMonthGroups recomputes same-day sequences across deletions while keeping chronological order without note or author', () => {
  const today = '2026-10-20'
  const three = [
    { _id: 'm1', date: '2026-10-08', note: '', authorLabel: '我记的' },
    { _id: 'm2', date: '2026-10-08', note: '晚饭', authorLabel: 'TA 记的' },
    { _id: 'm3', date: '2026-10-08', note: '   ', authorLabel: '我记的' }
  ]
  assert.deepEqual(
    buildMemoryMonthGroups(three, { today })[0].records.map(row => [row._id, row.sequenceLabel, Object.hasOwn(row, 'note'), Object.hasOwn(row, 'authorLabel')]),
    [
      ['m1', `第 1${NBSP}次`, false, false],
      ['m2', `第 2${NBSP}次`, false, false],
      ['m3', `第 3${NBSP}次`, false, false]
    ]
  )

  // 三条删掉第一条：剩下两条自动重算为第 1 次、第 2 次
  const afterFirstDelete = three.slice(1)
  assert.deepEqual(
    buildMemoryMonthGroups(afterFirstDelete, { today })[0].records.map(row => [row._id, row.sequenceLabel]),
    [
      ['m2', `第 1${NBSP}次`],
      ['m3', `第 2${NBSP}次`]
    ]
  )

  // 两条再删掉一条：剩一条去掉序号
  const afterSecondDelete = afterFirstDelete.slice(1)
  const [solo] = buildMemoryMonthGroups(afterSecondDelete, { today })[0].records
  assert.equal(Object.hasOwn(solo, 'sequenceLabel'), false)
  assert.equal(Object.hasOwn(solo, 'authorLabel'), false)
  assert.equal(solo.ariaLabel, '编辑欢乐时光，10月8⁠日')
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
