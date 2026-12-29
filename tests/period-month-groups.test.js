const assert = require('node:assert/strict')
const test = require('node:test')

const {
  periodStats,
  buildPeriodGroups,
  periodFoldPatch,
  prunePeriodFoldChoices
} = require('../utils/periodMonthGroups')

const NBSP = String.fromCharCode(0x00a0)

test('buildPeriodGroups attributes cross-month and cross-year periods to start month in stable descending order with clipped rulers', () => {
  const today = '2026-10-20'
  const records = [
    { _id: 'cross-year', startDate: '2025-12-29', endDate: '2026-01-02', status: 'known-end', note: '跨年休息', createdByMe: false },
    { _id: 'feb-early', startDate: '2026-02-02', endDate: '2026-02-05', status: 'known-end', flow: 'normal', symptoms: ['cramps'], createdByMe: true },
    { _id: 'feb-cross', startDate: '2026-02-27', endDate: '2026-03-03', status: 'known-end', note: '二月跨三月' },
    { _id: 'same-day-first', startDate: '2026-09-10', status: 'unknown-end', note: '第一条' },
    { _id: 'same-day-second', startDate: '2026-09-10', endDate: '2026-09-12', status: 'known-end', note: '第二条' },
    { _id: 'live', startDate: '2026-10-18', status: 'ongoing', createdByMe: true }
  ]
  const snapshot = structuredClone(records)

  const groups = buildPeriodGroups(records, {
    today,
    paired: true,
    yearChoices: { '2025': false },
    monthChoices: { '2026-02': false }
  })

  assert.deepEqual(records, snapshot, 'input array and records remain untouched')
  assert.deepEqual(
    groups.map(year => ({
      key: year.key,
      title: year.title,
      expanded: year.expanded,
      toggleLabel: year.toggleLabel,
      ariaLabel: year.ariaLabel,
      months: year.months.map(month => ({
        key: month.key,
        title: month.title,
        expanded: month.expanded,
        count: month.count,
        countText: month.countText,
        days: month.days,
        ids: month.records.map(row => row._id)
      }))
    })),
    [
      {
        key: '2026',
        title: '2026年',
        expanded: true,
        toggleLabel: '收起',
        ariaLabel: '2026年，已展开，收起经期记录',
        months: [
          { key: '2026-10', title: '10月', expanded: true, count: 1, countText: `1${NBSP}条`, days: 31, ids: ['live'] },
          { key: '2026-09', title: '9月', expanded: true, count: 2, countText: `2${NBSP}条`, days: 30, ids: ['same-day-first', 'same-day-second'] },
          { key: '2026-02', title: '2月', expanded: false, count: 2, countText: `2${NBSP}条`, days: 28, ids: ['feb-cross', 'feb-early'] }
        ]
      },
      {
        key: '2025',
        title: '2025年',
        expanded: false,
        toggleLabel: '展开',
        ariaLabel: '2025年，已收起，展开经期记录',
        months: [
          { key: '2025-12', title: '12月', expanded: true, count: 1, countText: `1${NBSP}条`, days: 31, ids: ['cross-year'] }
        ]
      }
    ]
  )

  const rowsById = Object.fromEntries(
    groups.flatMap(year => year.months.flatMap(month => month.records)).map(row => [row._id, row])
  )
  assert.deepEqual(rowsById['live'].ruler, { first: 18, last: 20 })
  assert.deepEqual(rowsById['same-day-first'].ruler, { first: 10, last: 10 })
  assert.deepEqual(rowsById['feb-cross'].ruler, { first: 27, last: 28 })
  assert.deepEqual(rowsById['cross-year'].ruler, { first: 29, last: 31 })
  assert.equal(rowsById['cross-year'].rangeSummary, `2025年12月29⁠日–1月2⁠日，5${NBSP}天`)
  assert.equal(rowsById['feb-early'].flowLabel, '正常')
  assert.deepEqual(rowsById['feb-early'].symptomLabels, ['痛经'])
  for (const row of Object.values(rowsById)) {
    assert.equal(Object.hasOwn(row, 'authorLabel'), false)
    assert.equal(Object.hasOwn(row, 'note'), false)
  }
  assert.doesNotMatch(JSON.stringify(groups), /跨年休息|二月跨三月|第一条|第二条|我记的|TA 记的/)

  // 未配对与已配对输出一致，均不暴露历史备注或作者标签
  const unpaired = buildPeriodGroups([records[0]], { today, paired: false })
  const [unpairedRow] = unpaired[0].months[0].records
  assert.equal(Object.hasOwn(unpairedRow, 'authorLabel'), false)
  assert.equal(Object.hasOwn(unpairedRow, 'note'), false)
  assert.equal(unpairedRow.rangeSummary, `2025年12月29⁠日–1月2⁠日，5${NBSP}天`)
})

test('periodStats covers unsynced placeholders, typical recent-6 median, arithmetic-mean fallback, and default-duration guard', () => {
  const cases = [
    {
      name: 'unsynced keeps null metrics and fallback label',
      input: {
        synced: false,
        records: [
          { startDate: '2026-04-01', endDate: '2026-04-05' },
          { startDate: '2026-04-29', endDate: '2026-05-03' }
        ]
      },
      expected: { avgCycle: null, avgDuration: null, durationLabel: '平均持续' }
    },
    {
      name: 'predictable completed history uses typical median label',
      input: {
        synced: true,
        records: [
          { startDate: '2026-04-01', endDate: '2026-04-04' }, // 4
          { startDate: '2026-04-29', endDate: '2026-05-02' }, // 4
          { startDate: '2026-05-27', endDate: '2026-06-02' }  // 7 -> median 4, mean 5
        ]
      },
      expected: { avgCycle: 28, avgDuration: 4, durationLabel: '通常持续' }
    },
    {
      name: 'no valid cycle intervals falls back to completed arithmetic mean and 平均持续',
      input: {
        synced: true,
        records: [
          { startDate: '2026-01-01', endDate: '2026-01-04' }, // 4
          { startDate: '2026-04-01', endDate: '2026-04-04' }, // 4
          { startDate: '2026-07-01', endDate: '2026-07-07' }, // 7 -> mean 5
          { startDate: '2026-10-18', status: 'ongoing', duration: 99 }
        ]
      },
      expected: { avgCycle: null, avgDuration: 5, durationLabel: '平均持续' }
    },
    {
      name: 'predictable unknown-end history refuses five-day default as known average',
      input: {
        synced: true,
        records: [
          { startDate: '2026-07-01', status: 'unknown-end', duration: 9 },
          { startDate: '2026-07-29', status: 'unknown-end', duration: 9 }
        ]
      },
      expected: { avgCycle: 28, avgDuration: null, durationLabel: '平均持续' }
    },
    {
      name: 'empty synced collection keeps null placeholders',
      input: { synced: true, records: [] },
      expected: { avgCycle: null, avgDuration: null, durationLabel: '平均持续' }
    }
  ]

  for (const scenario of cases) {
    assert.deepEqual(periodStats(scenario.input), scenario.expected, scenario.name)
  }
})

test('periodFoldPatch produces targeted setData patch keys for year and month headers', () => {
  assert.deepEqual(periodFoldPatch('periodGroups[0]', '2026年', false), {
    'periodGroups[0].expanded': false,
    'periodGroups[0].toggleLabel': '展开',
    'periodGroups[0].ariaLabel': '2026年，已收起，展开经期记录'
  })
  assert.deepEqual(periodFoldPatch('periodGroups[0].months[1]', '2026年8月', true), {
    'periodGroups[0].months[1].expanded': true,
    'periodGroups[0].months[1].toggleLabel': '收起',
    'periodGroups[0].months[1].ariaLabel': '2026年8月，已展开，收起经期记录'
  })
})

test('prunePeriodFoldChoices drops emptied year and month keys while preserving choices for populated groups', () => {
  const groups = buildPeriodGroups([
    { _id: 'p-sep', startDate: '2026-09-02', endDate: '2026-09-06' },
    { _id: 'p-jul', startDate: '2026-07-04', endDate: '2026-07-08' }
  ], { today: '2026-10-20' })

  const pruned = prunePeriodFoldChoices({
    yearChoices: { '2026': true, '2025': false },
    monthChoices: { '2026-08': false, '2026-07': false, '2025-12': false },
    groups
  })
  assert.deepEqual(pruned, {
    yearChoices: { '2026': true },
    monthChoices: { '2026-07': false }
  })

  // 重新在曾删空的 2026-08 与 2025-12 出现记录时，不再被旧 false 键锁死在收起态
  const regrown = buildPeriodGroups([
    { _id: 'p-sep', startDate: '2026-09-02', endDate: '2026-09-06' },
    { _id: 'p-aug-new', startDate: '2026-08-12', endDate: '2026-08-16' },
    { _id: 'p-jul', startDate: '2026-07-04', endDate: '2026-07-08' },
    { _id: 'p-dec-new', startDate: '2025-12-10', endDate: '2025-12-14' }
  ], { today: '2026-10-20', ...pruned })
  assert.deepEqual(
    regrown.map(year => [year.key, year.expanded, year.months.map(month => [month.key, month.expanded])]),
    [
      ['2026', true, [['2026-09', true], ['2026-08', true], ['2026-07', false]]],
      ['2025', true, [['2025-12', true]]]
    ]
  )

  // 空组或缺失输入时返回空选择表
  assert.deepEqual(prunePeriodFoldChoices({ yearChoices: { '2026': false }, monthChoices: { '2026-09': false }, groups: [] }), {
    yearChoices: {},
    monthChoices: {}
  })
  assert.deepEqual(prunePeriodFoldChoices(), { yearChoices: {}, monthChoices: {} })
})
