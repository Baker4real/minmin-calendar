const assert = require('node:assert/strict')
const test = require('node:test')
const { buildHomeCalendarState } = require('../utils/homeCalendarState')
const { vinylCursor } = require('../pages/index/monthlyVinyl')
const jadeCalendar = require('./fixtures/jade-calendar.cjs')

test('vinyl keeps month edges apart and maps each clipped range to its own recap row in original order', () => {
  const periods = [
    { startDate: '2025-12-30', endDate: '2026-01-03' },
    { startDate: '2026-01-02', endDate: '2026-01-04' },
    { startDate: '2026-01-31', endDate: '2026-02-02' },
    { startDate: '2026-01-18', status: 'unknown-end' },
    { startDate: '2026-01-17', endDate: '2026-01-17' }
  ]
  const memories = ['21', '02', '02'].map(day => ({ date: '2026-01-' + day }))
  const january = recap({ month: 0, periods, memories })
  assert.equal(january.periodDays, 7)
  assert.equal(january.vinyl.dayCount, 31)
  assert.deepEqual(january.vinyl.arcs, [
    { startDay: 1, endDay: 4, openEnd: false },
    { startDay: 17, endDay: 17, openEnd: false },
    { startDay: 18, endDay: 18, openEnd: false, point: true },
    { startDay: 31, endDay: 31, openEnd: false }
  ])
  assert.deepEqual(january.detailRanges.map(({ startDay, endDay }) => [startDay, endDay]), [
    [1, 3], [2, 4], [31, 31], [18, 18], [17, 17], [21, 21], [2, 2], [2, 2]
  ])
  assert.equal(january.detailRanges.length, january.highlightItems.length)
  assert.match(january.highlightItems[0].summary, /整段 5.天，本月 3.天/)
  assert.match(january.highlightItems[3].summary, /结束日期不详/)
  assert.deepEqual(recap({ month: 0, periods: periods.reverse(), memories: memories.reverse() }).vinyl, january.vinyl)
})

test('an ongoing arc ends open at today, including a one-day start or a continuation across February', () => {
  for (const [year, day] of [[2024, 29], [2025, 28]]) {
    const today = `${year}-02-${day}`
    for (const startDay of [1, day]) {
      const startDate = startDay === 1 ? `${year}-01-30` : today
      const feb = recap({ year, month: 1, today, periods: [{ startDate, status: 'ongoing' }] })
      assert.equal(feb.vinyl.dayCount, day)
      assert.deepEqual(feb.vinyl.arcs, [{ startDay, endDay: day, openEnd: true }])
      assert.match(feb.highlights[0], /进行中/)
      assert.doesNotMatch(feb.shareText, /整段/)
    }
  }
  const june = recap({ periods: [{ startDate: '2026-06-19', status: 'ongoing' }] })
  assert.deepEqual(june.vinyl.arcs, [{ startDay: 19, endDay: 22, openEnd: true }])
  assert.equal(june.periodDays, 4)
})

function recap(options = {}) {
  return buildHomeCalendarState({ year: 2026, month: 5, ...jadeCalendar(), ...options }).monthlyRecap
}

test('June vinyl has one 1-5 arc, three heart dates for four memories and no predicted marks', () => {
  const june = recap()
  assert.equal(june.periodDays, 5)
  assert.equal(june.memoryCount, 4)
  assert.match(june.predictionSummary, /6月29/)
  assert.deepEqual(june.vinyl, {
    year: 2026, month: 5, dayCount: 30,
    arcs: [{ startDay: 1, endDay: 5, openEnd: false }],
    hearts: [{ day: 3, count: 1 }, { day: 12, count: 2 }, { day: 20, count: 1 }]
  })
})

test('vinylCursor derives first/last boundary labels across multi-item, single-item, empty-day and zero-item months', () => {
  const june = { ...recap(), revision: 7 }
  const first = vinylCursor(june, 0)
  assert.equal(first.prevDisabled, true)
  assert.equal(first.prevText, '已是首条')
  assert.equal(first.nextDisabled, false)
  assert.equal(first.nextText, '下一条')

  const middle = vinylCursor(june, 2)
  assert.equal(middle.prevDisabled, false)
  assert.equal(middle.prevText, '上一条')
  assert.equal(middle.nextDisabled, false)
  assert.equal(middle.nextText, '下一条')

  const last = vinylCursor(june, 4)
  assert.equal(last.prevDisabled, false)
  assert.equal(last.prevText, '上一条')
  assert.equal(last.nextDisabled, true)
  assert.equal(last.nextText, '已是末条')

  const emptyDay = vinylCursor(june, -1, 16)
  assert.equal(emptyDay.status, '16日 · 无记录')
  assert.equal(emptyDay.prevDisabled, true)
  assert.equal(emptyDay.prevText, '上一条')
  assert.equal(emptyDay.nextDisabled, false)
  assert.equal(emptyDay.nextText, '下一条')

  const single = { ...recap({ periods: [], memories: [{ _id: 'one', date: '2026-06-12', note: '独一条' }] }), revision: 8 }
  const only = vinylCursor(single, 0)
  assert.equal(only.prevDisabled, true)
  assert.equal(only.prevText, '已是首条')
  assert.equal(only.nextDisabled, true)
  assert.equal(only.nextText, '已是末条')

  const singleEmpty = vinylCursor(single, -1, 16)
  assert.equal(singleEmpty.prevDisabled, true)
  assert.equal(singleEmpty.prevText, '上一条')
  assert.equal(singleEmpty.nextDisabled, false)
  assert.equal(singleEmpty.nextText, '下一条')

  const empty = { ...recap({ periods: [], memories: [] }), revision: 9 }
  const zero = vinylCursor(empty, -1, 16)
  assert.equal(zero.status, '16日 · 无记录')
  assert.equal(zero.prevDisabled, true)
  assert.equal(zero.prevText, '上一条')
  assert.equal(zero.nextDisabled, true)
  assert.equal(zero.nextText, '下一条')
})
