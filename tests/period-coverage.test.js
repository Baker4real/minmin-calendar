const assert = require('node:assert/strict')
const test = require('node:test')

const periodCoverage = require('../utils/periodCoverage')
const recordEditRoute = require('../utils/recordEditRoute')

test('buildMergedPeriodRuns merges overlapping and adjacent ranges across months, leap days, and year boundaries', () => {
  const periods = [
    { startDate: '2026-01-01', endDate: '2026-01-02', status: 'known-end' },
    { startDate: '2025-12-30', endDate: '2025-12-31', status: 'known-end' },
    { startDate: '2024-02-28', endDate: '2024-02-29', status: 'known-end' },
    { startDate: '2024-02-29', endDate: '2024-03-02', status: 'known-end' },
    { startDate: '2026-02-28', endDate: '2026-03-02', status: 'known-end' },
    { startDate: '2026-04-29', endDate: '2026-05-03', status: 'known-end' }
  ]

  const runs = periodCoverage.buildMergedPeriodRuns(periods, '2026-06-01')
  assert.deepEqual(runs, [
    { startDate: '2024-02-28', endDate: '2024-03-02', endKind: 'closed' },
    { startDate: '2025-12-30', endDate: '2026-01-02', endKind: 'closed' },
    { startDate: '2026-02-28', endDate: '2026-03-02', endKind: 'closed' },
    { startDate: '2026-04-29', endDate: '2026-05-03', endKind: 'closed' }
  ])

  assert.deepEqual(periodCoverage.getPeriodRunDay(runs, '2024-03-01'), {
    startDate: '2024-02-28',
    endDate: '2024-03-02',
    endKind: 'closed',
    offset: 2,
    hasPrevious: true,
    hasNext: true,
    isOpenEnd: false,
    isUnknownEnd: false
  })
  assert.deepEqual(periodCoverage.getPeriodRunDay(runs, '2026-01-01'), {
    startDate: '2025-12-30',
    endDate: '2026-01-02',
    endKind: 'closed',
    offset: 2,
    hasPrevious: true,
    hasNext: true,
    isOpenEnd: false,
    isUnknownEnd: false
  })
  assert.deepEqual(periodCoverage.getPeriodRunDay(runs, '2026-03-01'), {
    startDate: '2026-02-28',
    endDate: '2026-03-02',
    endKind: 'closed',
    offset: 1,
    hasPrevious: true,
    hasNext: true,
    isOpenEnd: false,
    isUnknownEnd: false
  })
  assert.equal(periodCoverage.getPeriodRunDay(runs, '2026-03-03'), null)
})

test('buildMergedPeriodRuns computes exact endKind priority (open > closed > unknown-end) regardless of input order', () => {
  const cases = [
    {
      name: 'isolated unknown-end',
      periods: [{ startDate: '2026-05-13', status: 'unknown-end' }],
      today: '2026-05-20',
      expected: [{ startDate: '2026-05-13', endDate: '2026-05-13', endKind: 'unknown-end' }]
    },
    {
      name: 'duplicate unknown-end on same day stays unknown-end',
      periods: [
        { startDate: '2026-05-13', status: 'unknown-end' },
        { startDate: '2026-05-13', status: 'unknown-end' }
      ],
      today: '2026-05-20',
      expected: [{ startDate: '2026-05-13', endDate: '2026-05-13', endKind: 'unknown-end' }]
    },
    {
      name: 'closed range covering an unknown-end on start stays closed',
      periods: [
        { startDate: '2026-05-01', status: 'unknown-end' },
        { startDate: '2026-05-01', endDate: '2026-05-03', status: 'known-end' }
      ],
      today: '2026-05-20',
      expected: [{ startDate: '2026-05-01', endDate: '2026-05-03', endKind: 'closed' }]
    },
    {
      name: 'closed range ending on same day as unknown-end stays closed',
      periods: [
        { startDate: '2026-05-01', endDate: '2026-05-03', status: 'known-end' },
        { startDate: '2026-05-03', status: 'unknown-end' }
      ],
      today: '2026-05-20',
      expected: [{ startDate: '2026-05-01', endDate: '2026-05-03', endKind: 'closed' }]
    },
    {
      name: 'unknown-end immediately adjacent after closed range ends as unknown-end',
      periods: [
        { startDate: '2026-05-01', endDate: '2026-05-03', status: 'known-end' },
        { startDate: '2026-05-04', status: 'unknown-end' }
      ],
      today: '2026-05-20',
      expected: [{ startDate: '2026-05-01', endDate: '2026-05-04', endKind: 'unknown-end' }]
    },
    {
      name: 'ongoing ending on today beats closed and unknown-end ending on today',
      periods: [
        { startDate: '2026-05-01', endDate: '2026-05-10', status: 'known-end' },
        { startDate: '2026-05-08', status: 'ongoing' },
        { startDate: '2026-05-10', status: 'unknown-end' }
      ],
      today: '2026-05-10',
      expected: [{ startDate: '2026-05-01', endDate: '2026-05-10', endKind: 'open' }]
    }
  ]

  for (const scenario of cases) {
    for (const order of [scenario.periods, [...scenario.periods].reverse()]) {
      assert.deepEqual(periodCoverage.buildMergedPeriodRuns(order, scenario.today), scenario.expected, scenario.name)
    }
  }
})

test('getPeriodRunDay computes exact offset without an arbitrary 400-day cap', () => {
  const runs = periodCoverage.buildMergedPeriodRuns([
    { startDate: '2024-01-01', endDate: '2026-05-05', status: 'known-end' }
  ], '2026-06-01')

  // 2024 is leap (366) + 2025 (365) + Jan..Apr 2026 (31+28+31+30 = 120) = 851 days from 2024-01-01 to 2026-05-01
  const may1 = periodCoverage.getPeriodRunDay(runs, '2026-05-01')
  assert.equal(may1.offset, 851)
  assert.equal(may1.hasPrevious, true)
  assert.equal(may1.hasNext, true)
  assert.equal(may1.isOpenEnd, false)
  assert.equal(may1.isUnknownEnd, false)
})

test('getPeriodStatus treats the explicit status as authoritative and interprets legacy data conservatively', () => {
  assert.equal(periodCoverage.getPeriodStatus({ status: 'ongoing', endDate: '' }), 'ongoing')
  assert.equal(periodCoverage.getPeriodStatus({ status: 'ongoing', endDate: '2026-06-10' }), 'ongoing')
  assert.equal(periodCoverage.getPeriodStatus({ status: 'unknown-end' }), 'unknown-end')
  assert.equal(periodCoverage.getPeriodStatus({ status: 'known-end', endDate: '2026-06-10' }), 'known-end')
  // 旧记录：带合法结束日期视为已结束，缺结束日期保守解释为结束日期不详
  assert.equal(periodCoverage.getPeriodStatus({ startDate: '2026-06-01', endDate: '2026-06-05' }), 'known-end')
  assert.equal(periodCoverage.getPeriodStatus({ startDate: '2026-06-01', duration: 9 }), 'unknown-end')
})

test('projectPeriodRange never invents future dates and decidePeriodRecordForDate locates the ongoing record', () => {
  const periods = [
    { _id: 'p1', startDate: '2026-06-01', endDate: '2026-06-05' },
    { _id: 'p2', startDate: '2026-09-20', endDate: '', status: 'ongoing' },
    { _id: 'p3', startDate: '2026-08-01', endDate: '', status: 'unknown-end' }
  ]

  const ongoingEntry = periodCoverage.decidePeriodRecordForDate(periods, '')
  assert.equal(ongoingEntry.action, 'open')
  assert.equal(ongoingEntry.reason, 'ongoing')
  assert.equal(ongoingEntry.record._id, 'p2')
  const noOngoingEntry = periodCoverage.decidePeriodRecordForDate(periods.slice(0, 1), '')
  assert.equal(noOngoingEntry.action, 'create')
  assert.equal(noOngoingEntry.record, null)

  // 进行中投影开始日至今天；结束日期不详只投已知开始日；已知结束保持含首尾
  assert.deepEqual(
    periodCoverage.projectPeriodRange(periods[1], '2026-09-24'),
    { startDate: '2026-09-20', endDate: '2026-09-24', status: 'ongoing' }
  )
  assert.deepEqual(
    periodCoverage.projectPeriodRange(periods[2], '2026-09-24'),
    { startDate: '2026-08-01', endDate: '2026-08-01', status: 'unknown-end' }
  )
  assert.deepEqual(
    periodCoverage.projectPeriodRange(periods[0], '2026-09-24'),
    { startDate: '2026-06-01', endDate: '2026-06-05', status: 'known-end' }
  )
  // 开始日期晚于今天的进行中数据不投影未来
  assert.equal(periodCoverage.projectPeriodRange({ startDate: '2026-09-30', status: 'ongoing' }, '2026-09-24'), null)
})

test('periodCoverage entry destinations create an ended empty-end record before ongoing start and open covered owners', () => {
  const today = '2026-06-26'
  const finished = { _id: 'finished', startDate: '2026-06-01', endDate: '2026-06-05', status: 'known-end' }
  const ongoing = { _id: 'ongoing', startDate: '2026-06-20', endDate: '', status: 'ongoing' }

  // 被覆盖的日子先问归属：另一条已结束记录覆盖时，不再被进行中记录抢走去向。
  const covered = periodCoverage.decidePeriodRecordForDate([finished, ongoing], '2026-06-03', { today })
  assert.equal(covered.action, 'open')
  assert.equal(covered.reason, 'coverage')
  assert.equal(covered.record._id, 'finished')
  assert.equal(covered.startDate, '2026-06-01')
  assert.equal(Object.hasOwn(covered, 'notice'), false)

  const duringOngoing = periodCoverage.decidePeriodRecordForDate([finished, ongoing], '2026-06-22', { today })
  assert.equal(duringOngoing.action, 'open')
  assert.equal(duringOngoing.reason, 'ongoing')
  assert.equal(duringOngoing.record._id, 'ongoing')
  assert.equal(Object.hasOwn(duringOngoing, 'notice'), false)

  // 进行中开始日之前的未覆盖日按所选日新建，沿用过去日期的已结束、空结束日默认值。
  const earlierBlank = periodCoverage.decidePeriodRecordForDate([finished, ongoing], '2026-06-10', { today })
  assert.deepEqual(
    {
      action: earlierBlank.action,
      startDate: earlierBlank.startDate,
      record: earlierBlank.record
    },
    { action: 'create', startDate: '2026-06-10', record: null }
  )
  assert.equal(Object.hasOwn(earlierBlank, 'notice'), false)
  assert.equal(Object.hasOwn(earlierBlank, 'ongoingNotice'), false)
  const form = recordEditRoute.parsePeriodEditOptions({ startDate: earlierBlank.startDate }, { today })
  assert.equal(form.status, 'known-end')
  assert.equal(form.endDate, '')

  const insideFinished = periodCoverage.decidePeriodRecordForDate([finished], '2026-06-03', { today })
  assert.equal(insideFinished.action, 'open')
  assert.equal(insideFinished.record._id, 'finished')
  assert.equal(Object.hasOwn(insideFinished, 'notice'), false)

  const freeDay = periodCoverage.decidePeriodRecordForDate([finished], '2026-06-10', { today })
  assert.deepEqual(
    {
      action: freeDay.action,
      startDate: freeDay.startDate,
      record: freeDay.record
    },
    { action: 'create', startDate: '2026-06-10', record: null }
  )
})

test('period record projection crosses months and keeps an unknown end on its start day', () => {
  const today = '2026-06-26'
  const crossMonth = {
    _id: 'cross',
    startDate: '2026-01-30',
    endDate: '2026-02-02',
    status: 'known-end'
  }
  assert.equal(periodCoverage.decidePeriodRecordForDate([crossMonth], '2026-01-30', { today }).record._id, 'cross')
  assert.equal(periodCoverage.decidePeriodRecordForDate([crossMonth], '2026-01-31', { today }).record._id, 'cross')
  assert.equal(periodCoverage.decidePeriodRecordForDate([crossMonth], '2026-02-01', { today }).record._id, 'cross')
  assert.equal(periodCoverage.decidePeriodRecordForDate([crossMonth], '2026-02-02', { today }).record._id, 'cross')
  assert.equal(periodCoverage.decidePeriodRecordForDate([crossMonth], '2026-01-29', { today }).action, 'create')
  assert.equal(periodCoverage.decidePeriodRecordForDate([crossMonth], '2026-02-03', { today }).startDate, '2026-02-03')

  const unknownEnd = { _id: 'unknown', startDate: '2026-08-12', endDate: '', status: 'unknown-end' }
  assert.equal(periodCoverage.decidePeriodRecordForDate([unknownEnd], '2026-08-12', { today }).record._id, 'unknown')
  assert.equal(periodCoverage.decidePeriodRecordForDate([unknownEnd], '2026-08-13', { today }).action, 'create')
  assert.equal(periodCoverage.decidePeriodRecordForDate([unknownEnd], '2026-09-12', { today }).action, 'create')
})
