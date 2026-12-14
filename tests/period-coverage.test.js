const assert = require('node:assert/strict')
const test = require('node:test')

const periodCoverage = require('../utils/periodCoverage')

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
