const assert = require('node:assert/strict')
const test = require('node:test')

const cycle = require('../utils/cycle')
const insights = require('../utils/calendarInsights')
const { buildHomeCalendarState, buildDaySelection, buildHomeQuickEntries, buildPeriodQuickEntry } = require('../utils/homeCalendarState')

test('Jade calendar example keeps the full prediction window and counts notes separately from hearts', () => {
  const example = require('./fixtures/jade-calendar.cjs')
  const june = buildHomeCalendarState({ ...example(), year: 2026, month: 5 })
  const july = buildHomeCalendarState({ ...example(), year: 2026, month: 6 })
  const predicted = [...june.days, ...july.days].filter(day => day.isPredict)
  assert.deepEqual(predicted.map(day => day.date), [
    '2026-06-26', '2026-06-27', '2026-06-28', '2026-06-29', '2026-06-30', '2026-07-01', '2026-07-02'
  ])
  assert.equal(june.monthlyRecap.periodDays, 5)
  assert.deepEqual(june.days.filter(day => day.isMemory).map(day => day.date), ['2026-06-03', '2026-06-12', '2026-06-20'])
  assert.equal(june.dayDetailsByDate['2026-06-12'].memories.length, 2)
  assert.equal(june.monthlyRecap.memoryCount, 4)
})

test('Jade review finds strict neighbours across May and June and counts civil days on both sides', () => {
  const example = require('./fixtures/jade-calendar.cjs')()
  const neighbours = (month, targetDay) => buildHomeCalendarState({ ...example, year: 2026, month, targetDay }).adjacentRecords
  const first = neighbours(5, 1)
  assert.equal(first.previous.date, '2026-05-28')
  assert.equal(first.previous.dateLabel, '5月28⁠日')
  assert.equal(first.previous.gap, 4)
  assert.equal(neighbours(4, 28).next.date, '2026-06-01')
  const { previous, next } = neighbours(5, 12)
  assert.equal(previous.date, '2026-06-03')
  assert.equal(previous.dateLabel, '3⁠日')
  assert.equal(previous.gap, 9)
  assert.equal(next.date, '2026-06-20')
  assert.equal(next.gap, 8)
  assert.equal(neighbours(5, 20).next, null)
  assert.equal(neighbours(4, 4).previous, null)
})

test('Jade review merges both starts once and skips coverage, invalid, future and out-of-calendar dates', () => {
  const records = {
    year: 2024, month: 2, targetDay: 1, today: '2024-03-02',
    periods: [
      { startDate: '2023-12-31', endDate: '2024-03-01' },
      { startDate: '2024-02-29', endDate: '2024-02-28' },
      { startDate: '2024-03-03', status: 'unknown-end' },
      { startDate: '2024-02-30', status: 'ongoing' }
    ],
    memories: ['2024-02-30', '2023-12-31', '2024-03-04', '2023-12-31', '2000-12-31', '2036-01-01']
      .map(date => ({ date, note: '私密正文', createdByMe: true }))
  }
  const review = overrides => buildHomeCalendarState({ ...records, ...overrides }).adjacentRecords
  const { previous, next } = review()
  assert.equal(previous.dateLabel, '2023年12月31⁠日')
  assert.equal(previous.gap, 61)
  assert.equal(previous.period, true)
  assert.equal(previous.memory, true)
  assert.doesNotMatch(JSON.stringify(previous), /私密正文|createdByMe/)
  assert.equal(next, null)
  const origin = review({ year: 2023, month: 11, targetDay: 31 })
  assert.equal(origin.previous, null)
  assert.equal(origin.next, null)
  assert.equal(review({ today: '2036-01-02', year: 2035, month: 11 }).next, null)
  const example = require('./fixtures/jade-calendar.cjs')()
  const june = review({ ...example, year: 2026, month: 5, targetDay: 12 })
  assert.equal(june.previous.period, false, 'June 3 is covered, not a period start')
  assert.equal(june.previous.memory, true)
  assert.equal(review({ ...example, year: 2026, month: 5, targetDay: 3 }).next.date, '2026-06-12')
})

test('Jade review pauses both sides until each collection has synced in this room', () => {
  const example = require('./fixtures/jade-calendar.cjs')()
  for (const [periodsSynced, memoriesSynced] of [[true, false], [false, true], [false, false]]) {
    const data = buildHomeCalendarState({ ...example, year: 2026, month: 5, targetDay: 12, periodsSynced, memoriesSynced })
    assert.equal(data.adjacentRecords.previous, null)
    assert.equal(data.adjacentRecords.next, null)
    assert.match(data.selectedDaySummary, /未同步/)
  }
})

test('Jade projects the target day within 28 to 31 day months without moving today', () => {
  for (const [year, month, targetDay, expected] of [
    [2026, 1, 31, '2026-02-28'], [2024, 1, 31, '2024-02-29'],
    [2026, 3, 31, '2026-04-30'], [2026, 2, 31, '2026-03-31'],
    [2026, 2, 20, '2026-03-20'], [2026, 2, undefined, '2026-03-22']
  ]) {
    const state = buildHomeCalendarState({ year, month, today: '2026-03-22', targetDay })
    assert.equal(state.selectedDate, expected)
    assert.equal(state.showBackToToday, expected !== '2026-03-22')
    assert.equal(state.memoryQuickAction.url, '/pages/memory/edit/edit?date=2026-03-22')
  }
})

test('Jade day summaries count covering records, omit zero categories and never count an unsynced collection', () => {
  const example = require('./fixtures/jade-calendar.cjs')()
  const summaries = overrides => buildHomeCalendarState({ ...example, year: 2026, month: 5, ...overrides }).dayDetailsByDate
  const june = summaries()
  assert.equal(june['2026-06-03'].summary, '经期 1 条 · 欢乐时光 1 条')
  assert.equal(june['2026-06-03'].actionLabel, '详情与补记')
  assert.equal(june['2026-06-12'].summary, '欢乐时光 2 条')
  assert.equal(june['2026-06-12'].actionLabel, '详情与补记')
  assert.equal(june['2026-06-16'].summary, '6月16⁠日')
  assert.equal(june['2026-06-16'].actionLabel, '补记这一天')
  assert.equal(june['2026-06-22'].summary, '6月22⁠日')
  assert.equal(june['2026-06-22'].actionLabel, '记一条')
  assert.equal(june['2026-06-28'].summary, '6月28⁠日')
  assert.equal(june['2026-06-28'].actionLabel, '查看日期说明')
  assert.equal(june['2026-06-29'].summary, '6月29⁠日', 'prediction is not a record')
  assert.equal(june['2026-06-29'].actionLabel, '查看日期说明')
  const overlap = summaries({ periods: [...example.periods, { _id: 'other', startDate: '2026-06-03', endDate: '2026-06-06' }] })
  assert.equal(overlap['2026-06-02'].summary, '经期 1 条')
  assert.equal(overlap['2026-06-03'].summary, '经期 2 条 · 欢乐时光 1 条')
  assert.equal(overlap['2026-06-04'].summary, '经期 2 条')
  assert.equal(overlap['2026-06-06'].summary, '经期 1 条')
  for (const [periodsSynced, memoriesSynced, covered, blank] of [
    [false, true, '经期未同步 · 欢乐时光 1 条', '经期未同步'],
    [true, false, '经期 1 条 · 欢乐时光未同步', '欢乐时光未同步'],
    [false, false, '经期未同步 · 欢乐时光未同步', '经期未同步 · 欢乐时光未同步']
  ]) {
    const partial = summaries({ periodsSynced, memoriesSynced })
    assert.equal(partial['2026-06-03'].summary, covered)
    assert.equal(partial['2026-06-03'].actionLabel, '详情与补记')
    assert.equal(partial['2026-06-16'].summary, blank)
    assert.equal(partial['2026-06-16'].actionLabel, '查看详情', 'unsynced past day never infers an empty backfill day')
    assert.equal(partial['2026-06-22'].summary, blank)
    assert.equal(partial['2026-06-22'].actionLabel, '查看详情', 'unsynced today never infers an empty day')
    assert.equal(partial['2026-06-28'].summary, '6月28⁠日', 'future restriction beats unsynced status')
    assert.equal(partial['2026-06-28'].actionLabel, '查看日期说明')
  }
})

test('buildDaySelection and buildHomeCalendarState project all 7 day summary states, priorities and privacy-safe ARIA', () => {
  const example = require('./fixtures/jade-calendar.cjs')()
  Object.assign(example.periods[1], { note: '私密经期备注', flow: 'heavy', symptoms: ['cramps'], createdByMe: true })
  Object.assign(example.memories[2], { note: '私密散步正文', createdByMe: false })
  const state = buildHomeCalendarState({ ...example, year: 2026, month: 5, roomPaired: true })

  // 1. Future (highest priority over prediction, sync & legacy records)
  const futureSel = buildDaySelection('2026-06-28', state.dayDetailsByDate, example.today, state.reviewDates)
  assert.equal(futureSel.selectedDaySummary, '6月28⁠日')
  assert.equal(futureSel.selectedDayActionLabel, '查看日期说明')
  assert.equal(futureSel.selectedDayAriaLabel, '6月28⁠日 周日，查看日期说明')

  const futureLegacy = buildHomeCalendarState({
    year: 2026, month: 7, today: '2026-08-01', targetDay: 12,
    periodsSynced: false, memoriesSynced: false,
    periods: [{ _id: 'legacy-future', startDate: '2026-08-12', status: 'unknown-end', note: '私密未来' }],
    memories: [{ _id: 'future-mem', date: '2026-08-12', note: '私密未来正文' }]
  })
  assert.equal(futureLegacy.selectedDaySummary, '8月12⁠日')
  assert.equal(futureLegacy.selectedDayActionLabel, '查看日期说明')
  assert.equal(futureLegacy.selectedDayAriaLabel, '8月12⁠日 周三，查看日期说明')

  const crossYearFuture = buildHomeCalendarState({ year: 2027, month: 0, today: '2026-06-22', targetDay: 5 })
  assert.equal(crossYearFuture.selectedDaySummary, '2027年1月5⁠日')
  assert.equal(crossYearFuture.selectedDayActionLabel, '查看日期说明')
  assert.equal(crossYearFuture.selectedDayAriaLabel, '2027年1月5⁠日 周二，查看日期说明')

  // 2. Unsynced non-future: known records + unsynced part, never '无记录', never infer empty
  const partialPeriods = buildHomeCalendarState({ ...example, year: 2026, month: 5, targetDay: 12, periodsSynced: false })
  assert.equal(partialPeriods.selectedDaySummary, '经期未同步 · 欢乐时光 2 条')
  assert.equal(partialPeriods.selectedDayActionLabel, '详情与补记')
  assert.equal(partialPeriods.selectedDayAriaLabel, '6月12⁠日 周五，经期未同步 · 欢乐时光 2 条，详情与补记')

  const partialPastEmpty = buildDaySelection('2026-06-16', partialPeriods.dayDetailsByDate, example.today, partialPeriods.reviewDates)
  assert.equal(partialPastEmpty.selectedDaySummary, '经期未同步')
  assert.equal(partialPastEmpty.selectedDayActionLabel, '查看详情')
  assert.equal(partialPastEmpty.selectedDayAriaLabel, '6月16⁠日 周二，经期未同步，查看详情')
  assert.doesNotMatch(partialPastEmpty.selectedDayAriaLabel, /无记录|补记这一天|记一条/)

  const partialToday = buildDaySelection('2026-06-22', partialPeriods.dayDetailsByDate, example.today, partialPeriods.reviewDates)
  assert.equal(partialToday.selectedDaySummary, '经期未同步')
  assert.equal(partialToday.selectedDayActionLabel, '查看详情')
  assert.equal(partialToday.selectedDayAriaLabel, '6月22⁠日 周一，经期未同步，查看详情')

  const bothUnsyncedEmpty = buildHomeCalendarState({
    year: 2026, month: 5, today: '2026-06-22', targetDay: 16,
    periods: [], memories: [], periodsSynced: false, memoriesSynced: false
  })
  assert.equal(bothUnsyncedEmpty.selectedDaySummary, '经期未同步 · 欢乐时光未同步')
  assert.equal(bothUnsyncedEmpty.selectedDayActionLabel, '查看详情')
  assert.equal(bothUnsyncedEmpty.selectedDayAriaLabel, '6月16⁠日 周二，经期未同步 · 欢乐时光未同步，查看详情')

  // 3. Today, no records (both synced)
  assert.equal(state.selectedDate, '2026-06-22')
  assert.equal(state.selectedDaySummary, '6月22⁠日')
  assert.equal(state.selectedDayActionLabel, '记一条')
  assert.equal(state.selectedDayAriaLabel, '6月22⁠日 周一，无记录，记一条')

  // 4. Today, has records (both synced)
  const todayWithRecords = buildHomeCalendarState({
    ...example, year: 2026, month: 5,
    periods: [...example.periods, { _id: 'today-p', startDate: '2026-06-22', status: 'ongoing' }],
    memories: [...example.memories, { _id: 'today-m', date: '2026-06-22', note: '私密今天' }]
  })
  assert.equal(todayWithRecords.selectedDaySummary, '经期 1 条 · 欢乐时光 1 条')
  assert.equal(todayWithRecords.selectedDayActionLabel, '查看详情')
  assert.equal(todayWithRecords.selectedDayAriaLabel, '6月22⁠日 周一，经期 1 条 · 欢乐时光 1 条，查看详情')

  // 5. Past, has records, backfill allowed
  const june12 = buildDaySelection('2026-06-12', state.dayDetailsByDate, example.today, state.reviewDates)
  assert.equal(june12.selectedDaySummary, '欢乐时光 2 条')
  assert.equal(june12.selectedDayActionLabel, '详情与补记')
  assert.equal(june12.selectedDayAriaLabel, '6月12⁠日 周五，欢乐时光 2 条，详情与补记')

  const june03 = buildDaySelection('2026-06-03', state.dayDetailsByDate, example.today, state.reviewDates)
  assert.equal(june03.selectedDaySummary, '经期 1 条 · 欢乐时光 1 条')
  assert.equal(june03.selectedDayActionLabel, '详情与补记')
  assert.equal(june03.selectedDayAriaLabel, '6月3⁠日 周三，经期 1 条 · 欢乐时光 1 条，详情与补记')

  // 6. Past, no records, backfill allowed
  const june16 = buildDaySelection('2026-06-16', state.dayDetailsByDate, example.today, state.reviewDates)
  assert.equal(june16.selectedDaySummary, '6月16⁠日')
  assert.equal(june16.selectedDayActionLabel, '补记这一天')
  assert.equal(june16.selectedDayAriaLabel, '6月16⁠日 周二，无记录，补记这一天')

  // 7. Has records, no backfill action
  const noBackfillDetails = {
    '2026-06-12': { ...state.dayDetailsByDate['2026-06-12'], actions: [] }
  }
  const noBackfill = buildDaySelection('2026-06-12', noBackfillDetails, example.today, state.reviewDates)
  assert.equal(noBackfill.selectedDaySummary, '欢乐时光 2 条')
  assert.equal(noBackfill.selectedDayActionLabel, '查看详情')
  assert.equal(noBackfill.selectedDayAriaLabel, '6月12⁠日 周五，欢乐时光 2 条，查看详情')

  // Privacy invariant: zero notes, authors, flow or symptoms in summary/action/ARIA
  for (const selection of [futureSel, partialPeriods, partialPastEmpty, partialToday, state, todayWithRecords, june12, june03, june16, noBackfill]) {
    const publicText = [selection.selectedDaySummary, selection.selectedDayActionLabel, selection.selectedDayAriaLabel].join(' ')
    assert.doesNotMatch(publicText, /私密|heavy|cramps|我记的|TA 记的|经量|腹痛/)
  }
})

test('buildHomeQuickEntries and buildDaySelection distinguish today quick-add, ongoing completion and unsynced ARIA without altering buildPeriodQuickEntry', () => {
  const example = require('./fixtures/jade-calendar.cjs')()
  const today = example.today
  const state = buildHomeCalendarState({ ...example, year: 2026, month: 5 })

  // Today (June 22) without ongoing period: no '今天' prefix
  assert.equal(state.periodQuickLabel, '记经期')
  assert.equal(state.periodQuickAriaLabel, '记经期')
  assert.equal(state.periodQuickAction.url, '/pages/period/edit/edit?startDate=2026-06-22')
  assert.equal(state.memoryQuickLabel, '记欢乐时光')
  assert.equal(state.memoryQuickAriaLabel, '记欢乐时光')
  assert.equal(state.memoryQuickAction.url, '/pages/memory/edit/edit?date=2026-06-22')

  // Selecting June 12, 16, or 28 prefixes both quick buttons with '今天' while routing to June 22
  for (const date of ['2026-06-12', '2026-06-16', '2026-06-28']) {
    const sel = buildDaySelection(date, state.dayDetailsByDate, today, state.reviewDates, {
      periods: example.periods,
      periodsSynced: true
    })
    assert.equal(sel.periodQuickLabel, '今天记经期', date)
    assert.equal(sel.periodQuickAriaLabel, '今天记经期', date)
    assert.equal(sel.memoryQuickLabel, '今天记欢乐时光', date)
    assert.equal(sel.memoryQuickAriaLabel, '今天记欢乐时光', date)

    const fullState = buildHomeCalendarState({ ...example, year: 2026, month: 5, targetDay: Number(date.slice(-2)) })
    assert.equal(fullState.periodQuickLabel, '今天记经期', date)
    assert.equal(fullState.periodQuickAriaLabel, '今天记经期', date)
    assert.equal(fullState.periodQuickAction.url, '/pages/period/edit/edit?startDate=2026-06-22', date)
    assert.equal(fullState.memoryQuickLabel, '今天记欢乐时光', date)
    assert.equal(fullState.memoryQuickAriaLabel, '今天记欢乐时光', date)
    assert.equal(fullState.memoryQuickAction.url, '/pages/memory/edit/edit?date=2026-06-22', date)
  }

  // Selecting back to June 22 drops the '今天' prefix
  const backToday = buildDaySelection(today, state.dayDetailsByDate, today, state.reviewDates, {
    periods: example.periods,
    periodsSynced: true
  })
  assert.equal(backToday.periodQuickLabel, '记经期')
  assert.equal(backToday.periodQuickAriaLabel, '记经期')
  assert.equal(backToday.memoryQuickLabel, '记欢乐时光')
  assert.equal(backToday.memoryQuickAriaLabel, '记欢乐时光')

  // Ongoing period keeps '经期第 N 天 · 记结束' priority on both today and other days
  const ongoingPeriods = [...example.periods, { _id: 'live', startDate: '2026-06-16', endDate: '', status: 'ongoing' }]
  const ongoingToday = buildHomeQuickEntries({ periods: ongoingPeriods, periodsSynced: true, today, selectedDate: today })
  assert.equal(ongoingToday.periodQuickLabel, '经期第 7 天 · 记结束')
  assert.equal(ongoingToday.periodQuickAriaLabel, '经期第 7 天 · 记结束')
  assert.equal(ongoingToday.periodQuickAction.url, '/pages/period/edit/edit?id=live&startDate=2026-06-16&endDate=2026-06-22&status=known-end&intent=complete')
  assert.equal(ongoingToday.memoryQuickLabel, '记欢乐时光')
  assert.equal(ongoingToday.memoryQuickAriaLabel, '记欢乐时光')

  const ongoingOther = buildHomeQuickEntries({ periods: ongoingPeriods, periodsSynced: true, today, selectedDate: '2026-06-12' })
  assert.equal(ongoingOther.periodQuickLabel, '经期第 7 天 · 记结束')
  assert.equal(ongoingOther.periodQuickAriaLabel, '今天，经期第 7 天 · 记结束')
  assert.equal(ongoingOther.periodQuickAction.url, '/pages/period/edit/edit?id=live&startDate=2026-06-16&endDate=2026-06-22&status=known-end&intent=complete')
  assert.equal(ongoingOther.memoryQuickLabel, '今天记欢乐时光')
  assert.equal(ongoingOther.memoryQuickAriaLabel, '今天记欢乐时光')

  // Unsynced periods: label is strictly '记结束' or '记经期' (never infers days or '今天' prefix), ARIA states today
  for (const selectedDate of [today, '2026-06-12', '2026-06-28']) {
    const unsyncedOngoing = buildHomeQuickEntries({ periods: ongoingPeriods, periodsSynced: false, today, selectedDate })
    assert.equal(unsyncedOngoing.periodQuickLabel, '记结束', selectedDate)
    assert.equal(unsyncedOngoing.periodQuickAriaLabel, '今天，记结束', selectedDate)
    assert.doesNotMatch(unsyncedOngoing.periodQuickLabel + unsyncedOngoing.periodQuickAriaLabel, /经期第\s*\d+\s*天/)

    const unsyncedAdd = buildHomeQuickEntries({ periods: example.periods, periodsSynced: false, today, selectedDate })
    assert.equal(unsyncedAdd.periodQuickLabel, '记经期', selectedDate)
    assert.equal(unsyncedAdd.periodQuickAriaLabel, '今天，记经期', selectedDate)
    assert.equal(unsyncedAdd.memoryQuickLabel, selectedDate === today ? '记欢乐时光' : '今天记欢乐时光', selectedDate)
  }

  // Shared buildPeriodQuickEntry (used by Record tab) stays completely unchanged
  assert.deepEqual(
    {
      add: buildPeriodQuickEntry(example.periods, { today, periodsSynced: true }),
      addUnsynced: buildPeriodQuickEntry(example.periods, { today, periodsSynced: false }),
      ongoing: buildPeriodQuickEntry(ongoingPeriods, { today, periodsSynced: true }),
      ongoingUnsynced: buildPeriodQuickEntry(ongoingPeriods, { today, periodsSynced: false })
    },
    {
      add: { label: '记经期', ariaLabel: '记经期', mode: 'add', action: { url: '/pages/period/edit/edit?startDate=2026-06-22' } },
      addUnsynced: { label: '记经期', ariaLabel: '记经期', mode: 'add', action: { url: '/pages/period/edit/edit?startDate=2026-06-22' } },
      ongoing: {
        label: '经期第 7 天 · 记结束', ariaLabel: '经期第 7 天 · 记结束', mode: 'complete',
        action: { url: '/pages/period/edit/edit?id=live&startDate=2026-06-16&endDate=2026-06-22&status=known-end&intent=complete' }
      },
      ongoingUnsynced: {
        label: '记结束', ariaLabel: '记结束', mode: 'complete',
        action: { url: '/pages/period/edit/edit?id=live&startDate=2026-06-16&endDate=2026-06-22&status=known-end&intent=complete' }
      }
    }
  )
})

test('F2: unsynced local ongoing records keep their band and details without day counts or reminders', () => {
  const state = buildHomeCalendarState({
    year: 2026, month: 5, today: '2026-06-26', periodsSynced: false,
    periods: [{ _id: 'local', startDate: '2026-06-20', status: 'ongoing' }],
    memories: [{ _id: 'memory', date: '2026-06-26', note: '散步' }]
  })
  const today = state.days.find(day => day.date === '2026-06-26')
  assert.equal(today.ariaLabel, '6月26⁠日 周五 五月十二 今天 经期记录 经期进行中 欢乐时光')
  assert.equal(today.periodDayCount, 0)
  assert.equal(today.isPeriod, true)
  assert.equal(today.periodOpenEnd, true)
  assert.equal(state.homeStatus.text, '经期未同步，暂不预测')
  assert.equal(state.periodQuickLabel, '记结束')
  assert.equal(state.periodQuickAriaLabel, '今天，记结束')
  assert.equal(Object.hasOwn(state, 'ongoingCompletionReminder'), false)
  assert.equal(Object.hasOwn(state, 'cycleReminders'), false)
  assert.equal(state.predictionExplanation.summary, '经期未同步，暂不预测')
  assert.equal(state.days.some(day => day.isPredict), false)
  assert.equal(state.monthSummaryLine, '本月 经期未同步 · 欢乐时光 1 条')
  assert.equal(state.dayDetailsByDate['2026-06-26'].periods[0].range, '6月20⁠日–6月26⁠日（进行中）')
  assert.doesNotMatch(JSON.stringify(state), /经期第\s*\d+\s*天/)
})

test('homeCalendarState projects every status sentence with its accessible name and no reminders', () => {
  const predictable = [
    period('2026-05-18', '2026-05-22'),
    period('2026-06-15', '2026-06-19'),
    period('2026-07-13', '2026-07-17')
  ]
  const cases = [
    { name: 'before window', today: '2026-08-01', periods: predictable, status: 'before-window', text: '预计 8月10⁠日 开始', countdownText: '还有 9 天', tone: 'default' },
    { name: 'inside window', today: '2026-08-10', periods: predictable, status: 'in-window', text: '这几天可能开始', countdownText: '', tone: 'default' },
    { name: 'first day after window', today: '2026-08-12', periods: predictable, status: 'late', text: '比预计晚 2 天', countdownText: '', tone: 'neutral' },
    { name: 'seventh day after window', today: '2026-08-18', periods: predictable, status: 'late', text: '比预计晚 8 天', countdownText: '', tone: 'neutral' },
    { name: 'eighth day after window', today: '2026-08-19', periods: predictable, status: 'late-too-long', text: '上次记录 7月13⁠日 开始 · 可以补记', countdownText: '', tone: 'neutral' },
    { name: 'ongoing within five-day default', today: '2026-07-17', periods: [{ _id: 'live', startDate: '2026-07-13', status: 'ongoing' }], status: 'in-period', text: '经期第 5 天', countdownText: '', tone: 'default' },
    { name: 'ongoing beyond five-day default', today: '2026-07-18', periods: [{ _id: 'live', startDate: '2026-07-13', status: 'ongoing' }], status: 'in-period', text: '经期第 6 天 · 比预期多 1 天', countdownText: '', tone: 'default' },
    { name: 'fewer than two starts', today: '2026-08-01', periods: [], status: 'insufficient', text: '记两次经期后就能估下次', countdownText: '', tone: 'default' },
    { name: 'no usable interval', today: '2026-08-01', periods: [period('2026-06-01', '2026-06-05'), period('2026-06-08', '2026-06-10')], status: 'insufficient', text: '最近几次间隔差得多，再记几次就能估', countdownText: '', tone: 'default' }
  ]
  for (const scenario of cases) {
    const state = buildHomeCalendarState({ year: 2026, month: 7, today: scenario.today, periods: scenario.periods })
    assert.deepEqual({
      status: state.homeStatus.status,
      text: state.homeStatus.text,
      countdownText: state.homeStatus.countdownText,
      tone: state.homeStatus.tone
    }, {
      status: scenario.status,
      text: scenario.text,
      countdownText: scenario.countdownText,
      tone: scenario.tone
    }, scenario.name)
    assert.equal(state.homeStatus.ariaLabel, `${scenario.text}${scenario.countdownText ? `，${scenario.countdownText}` : ''}，点按查看预测说明`, scenario.name)
    assert.equal(Object.hasOwn(state, 'ongoingCompletionReminder'), false, scenario.name)
    assert.equal(Object.hasOwn(state, 'cycleReminders'), false, scenario.name)
    if (scenario.status === 'insufficient') {
      assert.equal(state.predictionExplanation.summary, scenario.text, scenario.name)
      assert.deepEqual(state.predictionExplanation.lines, [], scenario.name)
      assert.deepEqual(state.predictionExplanation.lineItems, [], scenario.name)
    }
  }
})

test('home status switches countdown wording between 还有 and 距今约 when browsing another day', () => {
  const example = require('./fixtures/jade-calendar.cjs')()
  const onToday = buildHomeCalendarState({ ...example, year: 2026, month: 5 })
  assert.equal(onToday.selectedDate, '2026-06-22')
  assert.equal(onToday.homeStatus.status, 'before-window')
  assert.equal(onToday.homeStatus.text, '预计 6月29⁠日 开始')
  assert.equal(onToday.homeStatus.countdownText, '还有 7 天')
  assert.equal(onToday.homeStatus.ariaLabel, '预计 6月29⁠日 开始，还有 7 天，点按查看预测说明')

  for (const date of ['2026-06-03', '2026-06-12', '2026-06-16', '2026-06-28']) {
    const sel = buildDaySelection(date, onToday.dayDetailsByDate, example.today, onToday.reviewDates, {
      periods: example.periods,
      periodsSynced: true
    })
    assert.equal(sel.homeStatus.status, 'before-window', date)
    assert.equal(sel.homeStatus.text, '预计 6月29⁠日 开始', date)
    assert.equal(sel.homeStatus.countdownText, '距今约 7 天', date)
    assert.equal(sel.homeStatus.ariaLabel, '预计 6月29⁠日 开始，距今约 7 天，点按查看预测说明', date)

    const projected = buildHomeCalendarState({ ...example, year: 2026, month: 5, targetDay: Number(date.slice(-2)) })
    assert.equal(projected.homeStatus.countdownText, '距今约 7 天', date)
    assert.equal(projected.homeStatus.ariaLabel, '预计 6月29⁠日 开始，距今约 7 天，点按查看预测说明', date)
  }

  const pastMonth = buildHomeCalendarState({ ...example, year: 2026, month: 4, targetDay: 22 })
  assert.equal(pastMonth.selectedDate, '2026-05-22')
  assert.equal(pastMonth.homeStatus.countdownText, '距今约 7 天')

  const backToToday = buildDaySelection('2026-06-22', onToday.dayDetailsByDate, example.today, onToday.reviewDates, {
    periods: example.periods,
    periodsSynced: true
  })
  assert.equal(backToToday.homeStatus.countdownText, '还有 7 天')
  assert.equal(backToToday.homeStatus.ariaLabel, '预计 6月29⁠日 开始，还有 7 天，点按查看预测说明')

  const unsynced = buildHomeCalendarState({ ...example, year: 2026, month: 5, targetDay: 12, periodsSynced: false })
  assert.equal(unsynced.homeStatus.status, 'unsynced')
  assert.equal(unsynced.homeStatus.text, '经期未同步，暂不预测')
  assert.equal(unsynced.homeStatus.countdownText, '')
  const unsyncedTap = buildDaySelection('2026-06-12', unsynced.dayDetailsByDate, example.today, unsynced.reviewDates, {
    periods: example.periods,
    periodsSynced: false
  })
  assert.equal(unsyncedTap.homeStatus.status, 'unsynced')
  assert.equal(unsyncedTap.homeStatus.text, '经期未同步，暂不预测')
  assert.equal(unsyncedTap.homeStatus.countdownText, '')
})

test('home status visual segments preserve every sentence and emphasize only its primary fact', () => {
  const predictable = [
    period('2026-05-18', '2026-05-22'),
    period('2026-06-15', '2026-06-19'),
    period('2026-07-13', '2026-07-17')
  ]
  const cases = [
    {
      today: '2026-07-18', periods: [{ _id: 'live', startDate: '2026-07-13', status: 'ongoing' }],
      segments: [{ text: '经期第 6 天', emphasis: true }, { text: ' · 比预期多 1 天', emphasis: false }]
    },
    {
      today: '2026-08-01', periods: predictable,
      segments: [{ text: '预计 ', emphasis: false }, { text: '8月10⁠日', emphasis: true }, { text: ' 开始', emphasis: false }]
    },
    { today: '2026-08-10', periods: predictable, segments: [{ text: '这几天可能开始', emphasis: true }] },
    { today: '2026-08-12', periods: predictable, segments: [{ text: '比预计晚 2 天', emphasis: true }] },
    {
      today: '2026-08-19', periods: predictable,
      segments: [{ text: '上次记录 ', emphasis: false }, { text: '7月13⁠日', emphasis: true }, { text: ' 开始 · 可以补记', emphasis: false }]
    },
    { today: '2026-08-01', periods: [], segments: [{ text: '记两次经期后就能估下次', emphasis: false }] }
  ]
  for (const scenario of cases) {
    const state = buildHomeCalendarState({ year: 2026, month: 7, today: scenario.today, periods: scenario.periods })
    assert.deepEqual(state.homeStatus.segments, scenario.segments)
    assert.equal(state.homeStatus.segments.map(segment => segment.text).join(''), state.homeStatus.text)
  }
  const unsynced = buildHomeCalendarState({ year: 2026, month: 7, today: '2026-08-01', periods: predictable, periodsSynced: false })
  assert.deepEqual(unsynced.homeStatus.segments, [{ text: '经期未同步，暂不预测', emphasis: false }])
})

const firstScreenCases = [
  { name: 'no periods', periods: [], count: 0, status: '记两次经期后就能估下次', quick: '记经期', aria: '', range: '', highlight: '' },
  { name: 'ongoing', periods: [{ _id: 'live', startDate: '2026-06-20', status: 'ongoing' }], count: 7, status: '经期第 7 天 · 比预期多 2 天', quick: '经期第 7 天 · 记结束', aria: ' 经期第 7 天 经期进行中', range: '6月20⁠日–6月26⁠日（进行中）', highlight: '经期：6月20⁠日–6月26⁠日，进行中，本月 7 天' },
  { name: 'completed', periods: [{ _id: 'done', startDate: '2026-06-24', endDate: '2026-06-26', status: 'known-end' }], count: 3, status: '经期第 3 天', quick: '记经期', aria: ' 经期第 3 天', range: '6月24⁠日–6月26⁠日', highlight: '经期：6月24⁠日–6月26⁠日，3 天' },
  { name: 'unknown end', periods: [{ _id: 'unknown', startDate: '2026-06-26', status: 'unknown-end' }], count: 1, status: '经期第 1 天', quick: '记经期', aria: ' 经期第 1 天 结束日期不详', range: '6月26⁠日（结束日期不详）', highlight: '经期：6月26⁠日，结束日期不详' }
]
for (const scenario of firstScreenCases) {
  for (const periodsSynced of [false, true]) {
    for (const memoriesSynced of [false, true]) {
      for (const hasMemory of [false, true]) {
        test(`F2 first screen: ${scenario.name}, periods synced ${periodsSynced}, memories synced ${memoriesSynced}, memory ${hasMemory}`, () => {
          const state = buildHomeCalendarState({
            year: 2026, month: 5, today: '2026-06-26', periods: scenario.periods,
            memories: hasMemory ? [{ _id: 'memory', date: '2026-06-26', note: '散步' }] : [],
            periodsSynced, memoriesSynced
          })
          assert.equal(state.hasRecords, Boolean(scenario.periods.length || hasMemory || !periodsSynced || !memoriesSynced))
          assert.equal(state.showBackToToday, false)
          assert.equal(state.homeStatus.text, periodsSynced ? scenario.status : '经期未同步，暂不预测')
          const quick = !periodsSynced && scenario.name === 'ongoing' ? '记结束' : scenario.quick
          assert.equal(state.periodQuickLabel, quick)
          assert.equal(state.periodQuickAriaLabel, periodsSynced ? quick : `今天，${quick}`)
          assert.equal(state.memoryQuickLabel, '记欢乐时光')
          assert.equal(state.memoryQuickAriaLabel, '记欢乐时光')
          assert.equal(state.periodQuickAction.url, scenario.name === 'ongoing'
            ? '/pages/period/edit/edit?id=live&startDate=2026-06-20&endDate=2026-06-26&status=known-end&intent=complete'
            : '/pages/period/edit/edit?startDate=2026-06-26')
          assert.equal(Object.hasOwn(state.periodQuickAction, 'notice'), false)
          assert.equal(state.memoryQuickAction.url, '/pages/memory/edit/edit?date=2026-06-26')
          const aria = periodsSynced ? scenario.aria : scenario.aria.replace(/经期第\s*\d+\s*天/, '经期记录')
          const day = state.days.find(item => item.date === '2026-06-26')
          assert.equal(day.ariaLabel, `6月26⁠日 周五 五月十二 今天${aria}${hasMemory ? ' 欢乐时光' : ''}`)
          assert.equal(day.periodDayCount, periodsSynced && scenario.count ? (scenario.name === 'unknown end' ? 1 : scenario.count) : 0)
          assert.equal(day.isPeriod, scenario.count > 0)
          assert.equal(state.days.filter(item => item.isPeriod).length, scenario.count)
          assert.equal(day.isMemory, hasMemory)
          assert.equal(state.days.some(item => item.isPredict), false)
          assert.equal(Object.hasOwn(state, 'cycleReminders'), false)
          assert.equal(Object.hasOwn(state, 'ongoingCompletionReminder'), false)
          assert.equal(state.predictionExplanation.available, false)
          const expectedPredictionSummary = periodsSynced
            ? scenario.name === 'ongoing'
              ? '这次已经 7 天，比预期的 5 天多；结束了就点「记结束」\n记两次经期后就能估下次'
              : '记两次经期后就能估下次'
            : '经期未同步，暂不预测'
          assert.equal(state.predictionExplanation.summary, expectedPredictionSummary)
          const explanationLines = periodsSynced ? [] : ['经期同步后再按记录估算']
          assert.deepEqual(state.predictionExplanation.lines, explanationLines)
          assert.deepEqual(state.predictionExplanation.lineItems, explanationLines.map((text, index) => ({ key: `prediction:${index}`, text })))
          assert.equal(state.monthSummaryLine, `本月 ${periodsSynced ? `经期 ${scenario.count} 天` : '经期未同步'} · ${memoriesSynced ? `欢乐时光 ${hasMemory ? 1 : 0} 条` : '欢乐时光未同步'}`)
          assert.equal(state.monthlyRecap.periodSummary, !periodsSynced ? '本月经期未同步' : scenario.count ? `本月记录了 1 次经期，共 ${scenario.count} 天` : '本月暂无经期记录')
          assert.equal(state.monthlyRecap.memorySummary, !memoriesSynced ? '本月欢乐时光未同步' : hasMemory ? '留下 1 条欢乐时光' : '本月还没有欢乐时光')
          assert.deepEqual(state.monthlyRecap.highlights, [scenario.highlight, hasMemory ? '欢乐时光：6月26⁠日，散步' : ''].filter(Boolean))
          assert.ok(state.monthlyRecap.shareText.includes(state.monthlyRecap.periodSummary))
          assert.ok(state.monthlyRecap.shareText.includes(state.monthlyRecap.memorySummary))
          const detail = state.dayDetailsByDate['2026-06-26']
          assert.equal(detail.title, '6月26⁠日 周五')
          assert.equal(detail.subtitle, '五月十二')
          assert.equal(detail.isFuture, false)
          assert.deepEqual(detail.meanings, [])
          assert.deepEqual(detail.periods.map(item => item.range), scenario.range ? [scenario.range] : [])
          assert.deepEqual(detail.memories.map(item => item.note), hasMemory ? ['散步'] : [])
          assert.deepEqual(detail.actions.map(item => item.label), scenario.count ? ['快速记一次', '记欢乐时光'] : ['记经期', '快速记一次', '记欢乐时光'])
          assert.equal(detail.futureNotice, null)
          assert.equal(Object.hasOwn(detail, 'empty'), false)
          const future = state.dayDetailsByDate['2026-06-27']
          assert.equal(future.isFuture, true)
          assert.deepEqual(future.actions, [])
          assert.equal(future.periodAction, null)
          assert.equal(future.futureNotice.title, '未来日期不能新增记录')
          if (!periodsSynced) assert.doesNotMatch(JSON.stringify(state), /经期第\s*\d+\s*天/)
        })
      }
    }
  }
}

for (const periodsSynced of [false, true]) {
  for (const memoriesSynced of [false, true]) {
    test(`F2 prediction without reminder projections: periods synced ${periodsSynced}, memories synced ${memoriesSynced}`, () => {
      const state = buildHomeCalendarState({
        year: 2026, month: 5, today: '2026-06-26', periodsSynced, memoriesSynced,
        periods: [
          { startDate: '2026-04-28', endDate: '2026-05-02' },
          { startDate: '2026-05-26', endDate: '2026-05-30' }
        ]
      })
      assert.equal(state.hasRecords, true)
      assert.equal(state.homeStatus.text, periodsSynced ? '这几天可能开始' : '经期未同步，暂不预测')
      assert.equal(state.periodQuickLabel, '记经期')
      assert.equal(Object.hasOwn(state, 'ongoingCompletionReminder'), false)
      assert.deepEqual(state.days.filter(day => day.isPredict).map(day => day.date), periodsSynced
        ? ['2026-06-20', '2026-06-21', '2026-06-22', '2026-06-23', '2026-06-24', '2026-06-25', '2026-06-26'] : [])
      assert.equal(state.predictionExplanation.summary, periodsSynced ? '预计 6月23⁠日 开始，\n前后 3 天是可能开始的窗口' : '经期未同步，暂不预测')
      assert.equal(Object.hasOwn(state, 'cycleReminders'), false)
      assert.deepEqual(state.dayDetailsByDate['2026-06-26'].meanings.map(item => item.text), periodsSynced ? ['按之前的记录估的，前后几天都有可能。'] : [])
      assert.equal(state.monthSummaryLine, `本月 ${periodsSynced ? '经期 0 天' : '经期未同步'} · ${memoriesSynced ? '欢乐时光 0 条' : '欢乐时光未同步'}`)
    })
  }
}

test('homeCalendarState uses record rows on covered days and backfill actions without a notice on earlier blank days', () => {
  const state = buildHomeCalendarState({
    year: 2026,
    month: 5,
    today: '2026-06-26',
    periods: [
      { _id: 'finished', startDate: '2026-06-01', endDate: '2026-06-05', status: 'known-end' },
      { _id: 'ongoing', startDate: '2026-06-20', status: 'ongoing' }
    ]
  })

  const covered = state.dayDetailsByDate['2026-06-03']
  assert.equal(covered.periods.length, 1)
  assert.equal(covered.periods[0].recordId, 'finished')
  assert.ok(covered.periods[0].ariaLabel.startsWith('编辑这次经期'))
  assert.ok(covered.periods[0].ariaLabel.includes('6月1⁠日–6月5⁠日'))
  assert.deepEqual(covered.actions, [
    { key: 'quick-memory', label: '快速记一次' },
    { key: 'memory', label: '补记欢乐时光' }
  ])
  assert.equal(Object.hasOwn(covered, 'ongoingNotice'), false)
  assert.equal(covered.periodAction.url, '/pages/period/edit/edit?id=finished&startDate=2026-06-01&endDate=2026-06-05&status=known-end')

  const earlierBlank = state.dayDetailsByDate['2026-06-10']
  assert.deepEqual(earlierBlank.periods, [])
  assert.deepEqual(earlierBlank.actions, [
    { key: 'period', label: '补记经期' },
    { key: 'quick-memory', label: '快速记一次' },
    { key: 'memory', label: '补记欢乐时光' }
  ])
  assert.equal(Object.hasOwn(earlierBlank, 'ongoingNotice'), false)
  assert.equal(earlierBlank.periodAction.url, '/pages/period/edit/edit?startDate=2026-06-10')
  assert.equal(Object.hasOwn(earlierBlank.periodAction, 'notice'), false)
  assert.equal(earlierBlank.futureNotice, null)

  const today = state.dayDetailsByDate['2026-06-26']
  assert.equal(today.periods[0].recordId, 'ongoing')
  assert.deepEqual(today.actions, [
    { key: 'quick-memory', label: '快速记一次' },
    { key: 'memory', label: '记欢乐时光' }
  ])

  const future = state.dayDetailsByDate['2026-06-27']
  assert.deepEqual(future.actions, [])
  assert.equal(Object.hasOwn(future, 'ongoingNotice'), false)
  assert.equal(future.futureNotice.title, '未来日期不能新增记录')
})

test('F1: an ongoing period owns today even when a later completed record covers it', () => {
  const state = buildHomeCalendarState({
    year: 2026, month: 5, today: '2026-06-26',
    periods: [
      { _id: 'ongoing', startDate: '2026-06-20', status: 'ongoing' },
      { _id: 'later', startDate: '2026-06-24', endDate: '2026-06-26', status: 'known-end' }
    ]
  })
  assert.equal(state.homeStatus.text, '经期第 7 天 · 比预期多 4 天')
  const today = state.days.find(day => day.date === '2026-06-26')
  assert.equal(today.periodDayCount, 7)
  assert.ok(today.ariaLabel.endsWith('经期第 7 天 经期进行中'))
  assert.equal(today.isUnknownEndPeriod, false)
  assert.equal(today.periodOpenEnd, true)
  assert.deepEqual(state.days.filter(day => day.isPeriod).map(day => day.date), [
    '2026-06-20', '2026-06-21', '2026-06-22', '2026-06-23', '2026-06-24', '2026-06-25', '2026-06-26'
  ])
})

test('F1: completed records share a seven-day band and recap without changing either record duration', () => {
  const state = buildHomeCalendarState({
    year: 2026, month: 5, today: '2026-06-05',
    periods: [
      { _id: 'first', startDate: '2026-06-01', endDate: '2026-06-05' },
      { _id: 'later', startDate: '2026-06-03', endDate: '2026-06-07' }
    ]
  })
  assert.equal(state.homeStatus.text, '经期第 3 天')
  assert.deepEqual(state.days.filter(day => day.isPeriod).map(day => [day.date, day.periodDayCount]), [
    ['2026-06-01', 1], ['2026-06-02', 2], ['2026-06-03', 1], ['2026-06-04', 2],
    ['2026-06-05', 3], ['2026-06-06', 4], ['2026-06-07', 5]
  ])
  assert.equal(state.monthlyRecap.periodDays, 7)
  assert.equal(state.monthSummaryLine, '本月 经期 7 天 · 欢乐时光 0 条')
  assert.equal(state.monthlyRecap.periodSummary, '本月记录了 2 次经期，共 7 天')
  assert.deepEqual(state.monthlyRecap.highlights, ['经期：6月1⁠日–6月5⁠日，5 天', '经期：6月3⁠日–6月7⁠日，5 天'])
  assert.equal(state.dayDetailsByDate['2026-06-05'].periods.length, 2)
})

const coverageCases = [
  { name: 'ongoing beats a later unknown-end start', records: [
    { _id: 'live', startDate: '2026-06-20', status: 'ongoing' },
    { _id: 'unknown', startDate: '2026-06-26', status: 'unknown-end' }
  ], dates: ['2026-06-20', '2026-06-21', '2026-06-22', '2026-06-23', '2026-06-24', '2026-06-25', '2026-06-26'], day: 7, status: 'ongoing', count: 7, detailIds: ['live', 'unknown'] },
  { name: 'a later unknown end beats a completed record', records: [
    { _id: 'done', startDate: '2026-06-20', endDate: '2026-06-26' },
    { _id: 'unknown', startDate: '2026-06-26', status: 'unknown-end' }
  ], dates: ['2026-06-20', '2026-06-21', '2026-06-22', '2026-06-23', '2026-06-24', '2026-06-25', '2026-06-26'], day: 1, status: 'unknown-end', count: 7, detailIds: ['done', 'unknown'] },
  { name: 'an unknown end stops at its start while a completed range continues', records: [
    { _id: 'unknown', startDate: '2026-06-24', status: 'unknown-end' },
    { _id: 'done', startDate: '2026-06-24', endDate: '2026-06-26' }
  ], dates: ['2026-06-24', '2026-06-25', '2026-06-26'], day: 3, status: 'known-end', count: 3, detailIds: ['done'] },
  { name: 'multiple ongoing records choose the latest start regardless of input order', records: [
    { _id: 'old-live', startDate: '2026-06-20', status: 'ongoing' },
    { _id: 'new-live', startDate: '2026-06-24', status: 'ongoing' },
    { _id: 'unknown', startDate: '2026-06-26', status: 'unknown-end' }
  ], dates: ['2026-06-20', '2026-06-21', '2026-06-22', '2026-06-23', '2026-06-24', '2026-06-25', '2026-06-26'], day: 3, status: 'ongoing', count: 7, detailIds: ['old-live', 'new-live', 'unknown'] },
  { name: 'malformed legacy end does not steal ongoing ownership', records: [
    { _id: 'live', startDate: '2026-06-20', status: 'ongoing' },
    { _id: 'bad-end', startDate: '2026-06-26', endDate: '2026-06-32' }
  ], dates: ['2026-06-20', '2026-06-21', '2026-06-22', '2026-06-23', '2026-06-24', '2026-06-25', '2026-06-26'], day: 7, status: 'ongoing', count: 7, detailIds: ['live'] },
  { name: 'ongoing, unknown end and malformed completed dates share one attribution', records: [
    { _id: 'live', startDate: '2026-06-20', endDate: '2026-06-21', status: 'ongoing' },
    { _id: 'unknown', startDate: '2026-06-26', status: 'unknown-end' },
    { _id: 'bad-ended', startDate: '2026-06-25', endDate: '2026-06-31', status: 'known-end' }
  ], dates: ['2026-06-20', '2026-06-21', '2026-06-22', '2026-06-23', '2026-06-24', '2026-06-25', '2026-06-26'], day: 7, status: 'ongoing', count: 7, detailIds: ['live', 'unknown'] },
  { name: 'a damaged ongoing range cannot supply a day or a status word', records: [
    { _id: 'done', startDate: '2026-06-24', endDate: '2026-06-26' },
    { _id: 'bad-live', startDate: '2026-06-25', endDate: '2026-06-32', status: 'ongoing' }
  ], dates: ['2026-06-24', '2026-06-25', '2026-06-26'], day: 3, status: 'known-end', count: 3, detailIds: ['done'] },
  { name: 'future ongoing start has no projection', records: [
    { _id: 'future', startDate: '2026-06-27', status: 'ongoing' }
  ], dates: [], day: 0, status: '', count: 0, detailIds: [] },
  { name: 'invalid start, invalid end, missing known end and reversed range do not roll into valid days', records: [
    { _id: 'bad-start', startDate: '2026-06-32', status: 'ongoing' },
    { _id: 'bad-end', startDate: '2026-06-26', endDate: '2026-06-32' },
    { _id: 'missing-end', startDate: '2026-06-26', status: 'known-end' },
    { _id: 'reversed', startDate: '2026-06-26', endDate: '2026-06-25', status: 'known-end' }
  ], dates: [], day: 0, status: '', count: 0, detailIds: [] },
  { name: 'explicit unknown end ignores a valid stale end and projects only its start', records: [
    { _id: 'unknown', startDate: '2026-06-24', endDate: '2026-06-26', status: 'unknown-end' }
  ], dates: ['2026-06-24'], day: 0, status: '', count: 1, detailIds: [] }
]
for (const scenario of coverageCases) {
  test(`period coverage: ${scenario.name}`, () => {
    for (const records of [scenario.records, [...scenario.records].reverse()]) {
      const state = buildHomeCalendarState({ year: 2026, month: 5, today: '2026-06-26', periods: records })
      assert.deepEqual(state.days.filter(day => day.isPeriod).map(day => day.date), scenario.dates)
      const today = state.days.find(day => day.date === '2026-06-26')
      assert.equal(today.periodDayCount, scenario.day)
      assert.equal(today.isOngoingPeriod, scenario.status === 'ongoing')
      assert.equal(today.isUnknownEndPeriod, scenario.status === 'unknown-end')
      assert.equal(today.periodOpenEnd, scenario.status === 'ongoing')
      const expectedStatus = scenario.day
        ? `经期第 ${scenario.day} 天${scenario.status === 'ongoing' && scenario.day > 5 ? ' · 比预期多 2 天' : ''}`
        : '记两次经期后就能估下次'
      assert.equal(state.homeStatus.text, expectedStatus)
      if (scenario.day) assert.ok(today.ariaLabel.includes(`经期第 ${scenario.day} 天`))
      else assert.equal(today.ariaLabel.includes('经期第'), false)
      assert.equal(today.ariaLabel.includes('经期进行中'), scenario.status === 'ongoing')
      assert.equal(today.ariaLabel.includes('结束日期不详'), scenario.status === 'unknown-end')
      assert.equal(state.monthlyRecap.periodDays, scenario.count)
      assert.equal(state.monthSummaryLine, `本月 经期 ${scenario.count} 天 · 欢乐时光 0 条`)
      assert.deepEqual(state.dayDetailsByDate['2026-06-26'].periods.map(row => row.recordId).sort(), [...scenario.detailIds].sort())
    }
  })
}

test('cross-month coverage counts leap day once and keeps each record duration and month intersection', () => {
  const periods = [
    { _id: 'cross', startDate: '2024-02-28', endDate: '2024-03-02' },
    { _id: 'later', startDate: '2024-02-29', endDate: '2024-03-01' }
  ]
  const february = buildHomeCalendarState({ year: 2024, month: 1, today: '2024-03-02', periods })
  assert.deepEqual(february.days.filter(day => day.isPeriod).map(day => [day.date, day.periodDayCount]), [
    ['2024-02-28', 1], ['2024-02-29', 1]
  ])
  assert.equal(february.monthSummaryLine, '本月 经期 2 天 · 欢乐时光 0 条')
  assert.deepEqual(february.monthlyRecap.highlights, [
    '经期：2月28⁠日–3月2⁠日，整段 4 天，本月 2 天',
    '经期：2月29⁠日–3月1⁠日，整段 2 天，本月 1 天'
  ])
  const march = buildHomeCalendarState({ year: 2024, month: 2, today: '2024-03-02', periods })
  assert.deepEqual(march.days.filter(day => day.isPeriod).map(day => [day.date, day.periodDayCount]), [
    ['2024-03-01', 2], ['2024-03-02', 4]
  ])
  assert.equal(march.homeStatus.text, '经期第 4 天')
  assert.equal(march.monthSummaryLine, '本月 经期 2 天 · 欢乐时光 0 条')
  assert.deepEqual(march.monthlyRecap.highlights, [
    '经期：2月28⁠日–3月2⁠日，整段 4 天，本月 2 天',
    '经期：2月29⁠日–3月1⁠日，整段 2 天，本月 1 天'
  ])
})

test('buildHomeCalendarState returns fallback prediction state and explicit day details when records are insufficient', () => {
  const periods = [
    period('2026-08-01', '2026-08-05')
  ]
  const memories = [
    { date: '2026-08-03', note: '一起散步' }
  ]
  const prediction = cycle.predictNextPeriod(periods)

  const state = buildHomeCalendarState({
    year: 2026,
    month: 7,
    periods,
    memories,
    today: '2026-08-03'
  })

  assert.equal(state.homeStatus.text, '经期第 3 天')
  assert.equal(state.periodQuickLabel, '记经期')
  assert.equal(state.predictionExplanation.available, false)
  assert.equal(state.monthSummaryLine, '本月 经期 5 天 · 欢乐时光 1 条')
  assert.deepEqual(state.predictionExplanation, insights.buildPredictionExplanation(prediction, periods, { today: '2026-08-03' }))
  assert.deepEqual(
    state.legendItems.map(item => item.key),
    ['today', 'selected', 'period', 'memory', 'predict', 'holiday', 'workday']
  )
  assert.equal(new Set(state.legendItems.map(item => item.key)).size, 7)
  assert.match(state.legendItems.find(item => item.key === 'predict').text, /下次可能开始的日子/)
  assert.doesNotMatch(state.legendItems.find(item => item.key === 'predict').text, /预测区间/)
  assert.match(state.legendItems.find(item => item.key === 'memory').text, /欢乐时光/)
  assert.equal(Object.hasOwn(state, 'cycleReminders'), false)
  assert.deepEqual(
    state.monthlyRecap,
    insights.buildMonthlyRecap({ year: 2026, month: 7, periods, memories, prediction })
  )

  const day = state.days.find(item => item.date === '2026-08-03')
  assert.equal(day.isToday, true)
  assert.equal(day.isPeriod, true)
  assert.equal(day.isMemory, true)
  assert.equal(day.isPredict, false)

  const detail = state.dayDetailsByDate['2026-08-03']
  assert.deepEqual(detail.meanings.map(item => item.key), [])
  assert.equal(detail.periods.length, 1)
  assert.match(detail.periods[0].key, /^period:fallback:/)
  assert.deepEqual(
    { range: detail.periods[0].range, metaText: detail.periods[0].metaText },
    { range: '8月1⁠日–8月5⁠日', metaText: '' }
  )
  assert.equal(detail.memories.length, 1)
  assert.match(detail.memories[0].key, /^memory:fallback:/)
  assert.equal(detail.memories[0].note, '一起散步')
  assert.equal(Object.hasOwn(detail, 'empty'), false)
})

test('buildHomeCalendarState reuses cycle and insight helpers for predictable records', () => {
  const periods = [
    period('2026-01-01', '2026-01-05'),
    period('2026-01-29', '2026-02-02'),
    period('2026-02-26', '2026-03-02'),
    period('2026-04-20', '2026-04-24'),
    period('2026-05-18', '2026-05-22'),
    period('2026-06-15', '2026-06-19'),
    period('2026-07-13', '2026-07-17')
  ]
  const memories = [
    { date: '2026-08-10', note: '庆祝晚餐' }
  ]
  const prediction = cycle.predictNextPeriod(periods)

  const state = buildHomeCalendarState({
    year: 2026,
    month: 7,
    periods,
    memories,
    today: '2026-08-10'
  })

  assert.equal(state.homeStatus.text, '这几天可能开始')
  assert.equal(state.predictionExplanation.summary, '预计 8月10⁠日 开始，\n前后 1 天是可能开始的窗口')
  assert.ok(state.predictionExplanation.lines.includes('平均周期 28 天，通常持续 5 天（按最近最多 6 次已完成记录中位数）'))
  assert.deepEqual(state.predictionExplanation, insights.buildPredictionExplanation(prediction, periods, { today: '2026-08-10' }))
  assert.deepEqual(
    state.legendItems.map(item => item.key),
    ['today', 'selected', 'period', 'memory', 'predict', 'holiday', 'workday']
  )
  assert.equal(Object.hasOwn(state, 'cycleReminders'), false)
  assert.deepEqual(
    state.monthlyRecap,
    insights.buildMonthlyRecap({ year: 2026, month: 7, periods, memories, prediction })
  )

  const predictedDates = state.days.filter(item => item.isPredict).map(item => item.date)
  assert.deepEqual(predictedDates, ['2026-08-09', '2026-08-10', '2026-08-11'])

  const detail = state.dayDetailsByDate['2026-08-10']
  assert.deepEqual(detail.meanings.map(item => item.key), ['predict'])
  assert.equal(detail.memories.length, 1)
  assert.match(detail.memories[0].key, /^memory:fallback:/)
  assert.equal(detail.memories[0].note, '庆祝晚餐')
})

test('buildHomeCalendarState does not restate today, period, or happy time in the day detail', () => {
  const state = buildHomeCalendarState({
    year: 2026,
    month: 7,
    periods: [period('2026-08-10', '2026-08-10')],
    memories: [{ _id: 'memory-a', date: '2026-08-10', note: '庆祝晚餐' }],
    today: '2026-08-10'
  })

  const detail = state.dayDetailsByDate['2026-08-10']

  assert.deepEqual(detail.meanings, [])
  assert.equal(detail.periods[0].recordId, '')
  assert.equal(detail.memories[0].recordId, 'memory-a')
  assert.deepEqual(detail.actions, [
    { key: 'quick-memory', label: '快速记一次' },
    { key: 'memory', label: '记欢乐时光' }
  ])
})

test('buildHomeCalendarState applies calendar marker semantics on top of date metadata', () => {
  const periods = [
    period('2026-01-01', '2026-01-05'),
    period('2026-01-29', '2026-02-02'),
    period('2026-02-26', '2026-03-02'),
    period('2026-04-20', '2026-04-24'),
    period('2026-05-18', '2026-05-22'),
    period('2026-06-15', '2026-06-19'),
    period('2026-07-13', '2026-07-17')
  ]
  const memories = [
    { date: '2026-08-10', note: '庆祝晚餐' }
  ]

  const state = buildHomeCalendarState({
    year: 2026,
    month: 7,
    periods,
    memories,
    today: '2026-08-10'
  })

  const predictedDates = state.days.filter(day => day.isPredict).map(day => day.date)
  assert.deepEqual(predictedDates, ['2026-08-09', '2026-08-10', '2026-08-11'])

  const periodMemoryAndPredict = state.days.find(day => day.date === '2026-08-10')
  assert.equal(periodMemoryAndPredict.isToday, true)
  assert.equal(periodMemoryAndPredict.isPeriod, false)
  assert.equal(periodMemoryAndPredict.isMemory, true)
  assert.equal(periodMemoryAndPredict.isPredict, true)
  assert.equal(periodMemoryAndPredict.lunarText, '六月廿八')
})

test('buildHomeCalendarState expresses a period day inside the prediction window as period only', () => {
  const periods = [
    period('2026-01-01', '2026-01-05'),
    period('2026-01-29', '2026-02-02'),
    period('2026-02-26', '2026-03-02'),
    period('2026-04-20', '2026-04-24'),
    period('2026-05-18', '2026-05-22'),
    period('2026-06-15', '2026-06-19'),
    period('2026-07-13', '2026-08-10')
  ]
  const state = buildHomeCalendarState({
    year: 2026,
    month: 7,
    periods,
    memories: [{ date: '2026-08-10', note: '庆祝晚餐' }],
    today: '2026-08-20'
  })

  const periodOnly = state.days.find(day => day.date === '2026-08-08')
  const overlap = state.days.find(day => day.date === '2026-08-09')
  const overlapWithMemory = state.days.find(day => day.date === '2026-08-10')
  const predictOnly = state.days.find(day => day.date === '2026-08-11')

  assert.equal(periodOnly.isPeriod, true)
  assert.equal(periodOnly.isPredict, false)
  assert.equal(periodOnly.isMemory, false)
  assert.equal(overlap.isPeriod, true)
  assert.equal(overlap.isPredict, false)
  assert.equal(overlap.isMemory, false)
  assert.equal(overlapWithMemory.isPeriod, true)
  assert.equal(overlapWithMemory.isMemory, true)
  assert.equal(overlapWithMemory.isPredict, false)
  assert.equal(predictOnly.isPeriod, false)
  assert.equal(predictOnly.isMemory, false)
  assert.equal(predictOnly.isPredict, true)
  assert.deepEqual(
    state.days.filter(day => day.isPredict).map(day => day.date),
    ['2026-08-11']
  )

  assertPeriodDetailWithoutPrediction(state.dayDetailsByDate['2026-08-08'])
  assertPeriodDetailWithoutPrediction(state.dayDetailsByDate['2026-08-09'])
  assertPeriodDetailWithoutPrediction(state.dayDetailsByDate['2026-08-10'])
  assert.deepEqual(state.dayDetailsByDate['2026-08-10'].meanings, [])
  assert.equal(state.dayDetailsByDate['2026-08-10'].memories[0].note, '庆祝晚餐')
  assert.deepEqual(
    state.dayDetailsByDate['2026-08-11'].meanings.map(item => [item.key, item.title]),
    [['predict', '下次可能开始的日子']]
  )
  assert.equal(state.dayDetailsByDate['2026-08-11'].meanings[0].text, '按之前的记录估的，前后几天都有可能。')
  assert.doesNotMatch(state.dayDetailsByDate['2026-08-11'].meanings[0].text, /预测区间/)

  assert.deepEqual(segmentRow(state, '2026-08-08', '2026-08-11'), [
    ['2026-08-08', 'end', false],
    ['2026-08-09', 'start', false],
    ['2026-08-10', 'end', false],
    ['2026-08-11', 'none', false]
  ])
  assert.equal(periodOnly.ariaLabel, '8月8⁠日 周六 六月廿六 经期第 27 天')
  assert.equal(overlap.ariaLabel, '8月9⁠日 周日 六月廿七 经期第 28 天')
  assert.equal(overlapWithMemory.ariaLabel, '8月10⁠日 周一 六月廿八 经期第 29 天 欢乐时光')
  assert.equal(predictOnly.ariaLabel, '8月11⁠日 周二 六月廿九 下次可能开始的日子')
})

test('buildHomeCalendarState aligns missing endDate period markers with detail rows', () => {
  const state = buildHomeCalendarState({
    year: 2026,
    month: 7,
    periods: [
      {
        _id: 'p-missing-end',
        startDate: '2026-08-12',
        duration: 5,
        flow: 'light'
      }
    ],
    memories: [],
    today: '2026-08-01'
  })

  const day = state.days.find(item => item.date === '2026-08-12')
  assert.equal(day.isPeriod, true)

  const detail = state.dayDetailsByDate['2026-08-12']
  assert.deepEqual(detail.meanings, [])
  // 旧数据缺结束日期：保守投影为结束日期不详，只有已知开始日，不发明时长
  assert.deepEqual(detail.periods, [
    {
      key: 'period:p-missing-end',
      recordId: 'p-missing-end',
      range: '8月12⁠日（结束日期不详）',
      metaText: '经量 量少',
      ariaLabel: '编辑这次经期，8月12⁠日，结束日期不详'
    }
  ])
  assert.deepEqual(detail.actions, [])
  assert.deepEqual(detail.memories, [])
  assert.equal(Object.hasOwn(detail, 'empty'), false)
})

test('buildHomeCalendarState projects an ongoing period from its start through today only', () => {
  const state = buildHomeCalendarState({
    year: 2026,
    month: 7,
    periods: [
      { _id: 'p-ongoing', startDate: '2026-08-10', endDate: '', status: 'ongoing' }
    ],
    memories: [],
    today: '2026-08-13'
  })

  // 开始日至今天逐日有经期标记，今天之后不再发明未来日期
  const covered = state.days
    .filter(day => day.date >= '2026-08-10' && day.date <= '2026-08-13')
    .map(day => ({ date: day.date, isPeriod: day.isPeriod, isOngoingPeriod: day.isOngoingPeriod }))
  assert.deepEqual(covered, [
    { date: '2026-08-10', isPeriod: true, isOngoingPeriod: true },
    { date: '2026-08-11', isPeriod: true, isOngoingPeriod: true },
    { date: '2026-08-12', isPeriod: true, isOngoingPeriod: true },
    { date: '2026-08-13', isPeriod: true, isOngoingPeriod: true }
  ])
  assert.equal(state.days.find(day => day.date === '2026-08-14').isPeriod, false)

  // 详情行与无障碍文本说出「进行中」
  const detail = state.dayDetailsByDate['2026-08-12']
  assert.deepEqual(detail.periods, [
    {
      key: 'period:p-ongoing',
      recordId: 'p-ongoing',
      range: '8月10⁠日–8月13⁠日（进行中）',
      metaText: '',
      ariaLabel: '编辑这次经期，8月10⁠日–8月13⁠日，进行中'
    }
  ])
  assert.equal(detail.meanings.some(item => item.key === 'period'), false)
  assert.match(detail.periods[0].range, /进行中/)

  const ariaParts = state.days
    .filter(day => day.date >= '2026-08-11' && day.date <= '2026-08-13')
    .map(day => day.ariaLabel)
  assert.ok(ariaParts.every(label => label.includes('经期进行中')))
  assert.ok(state.days.find(day => day.date === '2026-08-14').ariaLabel.indexOf('经期') === -1)
})

test('buildHomeCalendarState does not project an ongoing period into later months beyond today', () => {
  const state = buildHomeCalendarState({
    year: 2026,
    month: 8,
    periods: [
      { _id: 'p-ongoing', startDate: '2026-08-10', endDate: '', status: 'ongoing' }
    ],
    memories: [],
    today: '2026-08-13'
  })

  // 九月视图：进行中只投到今天（八月），九月不出现经期标记
  assert.equal(state.days.some(day => day.isPeriod), false)
  assert.equal(state.days.some(day => day.isOngoingPeriod), false)
})

test('buildHomeCalendarState keeps the period segment when today and a memory share the day', () => {
  const state = buildHomeCalendarState({
    year: 2026,
    month: 7,
    periods: [period('2026-08-01', '2026-08-05')],
    memories: [{ date: '2026-08-03', note: '一起散步' }],
    today: '2026-08-03'
  })

  // 8月1⁠日周六单独占第一行；2⁠日周日到5⁠日周三在下一行。今天和欢乐时光不改段位。
  assert.deepEqual(segmentRow(state, '2026-08-01', '2026-08-05'), [
    ['2026-08-01', 'single', false],
    ['2026-08-02', 'start', false],
    ['2026-08-03', 'middle', false],
    ['2026-08-04', 'middle', false],
    ['2026-08-05', 'end', false]
  ])
  const shared = state.days.find(day => day.date === '2026-08-03')
  assert.equal(shared.isToday, true)
  assert.equal(shared.isMemory, true)
  assert.equal(shared.isPredict, false)
})

test('buildHomeCalendarState names a period day by its count and says when it is ongoing', () => {
  const known = buildHomeCalendarState({
    year: 2026,
    month: 7,
    periods: [period('2026-08-10', '2026-08-13')],
    memories: [{ date: '2026-08-12', note: '散步' }],
    today: '2026-08-20'
  })
  assert.match(known.days.find(day => day.date === '2026-08-10').ariaLabel, /经期第 1 天/)
  assert.match(known.days.find(day => day.date === '2026-08-12').ariaLabel, /经期第 3 天/)
  assert.match(known.days.find(day => day.date === '2026-08-12').ariaLabel, /欢乐时光/)
  assert.equal(/进行中/.test(known.days.find(day => day.date === '2026-08-13').ariaLabel), false)

  const ongoing = buildHomeCalendarState({
    year: 2026,
    month: 7,
    periods: [{ startDate: '2026-08-10', endDate: '', status: 'ongoing' }],
    memories: [],
    today: '2026-08-13'
  })
  assert.match(ongoing.days.find(day => day.date === '2026-08-10').ariaLabel, /经期第 1 天/)
  assert.match(ongoing.days.find(day => day.date === '2026-08-10').ariaLabel, /经期进行中/)
  assert.match(ongoing.days.find(day => day.date === '2026-08-13').ariaLabel, /经期第 4 天/)
  assert.match(ongoing.days.find(day => day.date === '2026-08-13').ariaLabel, /经期进行中/)

  const crossed = buildHomeCalendarState({
    year: 2026,
    month: 9,
    periods: [period('2026-09-28', '2026-10-03')],
    memories: [],
    today: '2026-10-20'
  })
  assert.match(crossed.days.find(day => day.date === '2026-10-01').ariaLabel, /经期第 4 天/)
  assert.match(crossed.days.find(day => day.date === '2026-10-03').ariaLabel, /经期第 6 天/)
})

test('buildHomeCalendarState marks a one-day period as a single closed segment', () => {
  const state = buildHomeCalendarState({
    year: 2026,
    month: 7,
    periods: [period('2026-08-12', '2026-08-12')],
    memories: [],
    today: '2026-08-20'
  })

  const day = state.days.find(item => item.date === '2026-08-12')
  assert.equal(day.periodSegment, 'single')
  assert.equal(day.periodOpenEnd, false)
  assert.equal(state.days.find(item => item.date === '2026-08-11').periodSegment, 'none')
  assert.equal(state.days.find(item => item.date === '2026-08-13').periodSegment, 'none')
  assert.equal(state.days.find(item => item.date === '2026-08-13').periodOpenEnd, false)
})

test('buildHomeCalendarState splits a same-week period into start, middle, and end', () => {
  const state = buildHomeCalendarState({
    year: 2026,
    month: 7,
    periods: [period('2026-08-10', '2026-08-13')],
    memories: [],
    today: '2026-08-20'
  })

  assert.deepEqual(segmentRow(state, '2026-08-09', '2026-08-14'), [
    ['2026-08-09', 'none', false],
    ['2026-08-10', 'start', false],
    ['2026-08-11', 'middle', false],
    ['2026-08-12', 'middle', false],
    ['2026-08-13', 'end', false],
    ['2026-08-14', 'none', false]
  ])
})

test('buildHomeCalendarState caps a period at week-row edges', () => {
  const state = buildHomeCalendarState({
    year: 2026,
    month: 7,
    periods: [period('2026-08-07', '2026-08-10')],
    memories: [],
    today: '2026-08-20'
  })

  // 8月7⁠日周五与 8 日周六在上一行，8 月9⁠日周日换到下一行。
  assert.deepEqual(segmentRow(state, '2026-08-06', '2026-08-11'), [
    ['2026-08-06', 'none', false],
    ['2026-08-07', 'start', false],
    ['2026-08-08', 'end', false],
    ['2026-08-09', 'start', false],
    ['2026-08-10', 'end', false],
    ['2026-08-11', 'none', false]
  ])
})

test('buildHomeCalendarState caps a period that crosses the month boundary', () => {
  const october = buildHomeCalendarState({
    year: 2026,
    month: 9,
    periods: [period('2026-09-28', '2026-10-03')],
    memories: [],
    today: '2026-10-20'
  })
  // 10 月1 日周四是本月第一天，前面是空格，色带从这里收口。
  assert.deepEqual(segmentRow(october, '2026-10-01', '2026-10-04'), [
    ['2026-10-01', 'start', false],
    ['2026-10-02', 'middle', false],
    ['2026-10-03', 'end', false],
    ['2026-10-04', 'none', false]
  ])

  const november = buildHomeCalendarState({
    year: 2026,
    month: 10,
    periods: [period('2026-10-30', '2026-11-02')],
    memories: [],
    today: '2026-11-20'
  })
  // 11 月1 日周日是行首，上月末尾不在这张网格里。
  assert.deepEqual(segmentRow(november, '2026-11-01', '2026-11-03'), [
    ['2026-11-01', 'start', false],
    ['2026-11-02', 'end', false],
    ['2026-11-03', 'none', false]
  ])
})

test('buildHomeCalendarState opens the end of an ongoing period on today', () => {
  const state = buildHomeCalendarState({
    year: 2026,
    month: 7,
    periods: [{ _id: 'p-open', startDate: '2026-08-10', endDate: '', status: 'ongoing' }],
    memories: [],
    today: '2026-08-13'
  })

  assert.deepEqual(segmentRow(state, '2026-08-10', '2026-08-14'), [
    ['2026-08-10', 'start', false],
    ['2026-08-11', 'middle', false],
    ['2026-08-12', 'middle', false],
    ['2026-08-13', 'end', true],
    ['2026-08-14', 'none', false]
  ])
})

test('buildHomeCalendarState marks a period that started today as a single open segment', () => {
  const state = buildHomeCalendarState({
    year: 2026,
    month: 7,
    periods: [{ _id: 'p-today', startDate: '2026-08-12', endDate: '', status: 'ongoing' }],
    memories: [],
    today: '2026-08-12'
  })

  assert.deepEqual(segmentRow(state, '2026-08-11', '2026-08-13'), [
    ['2026-08-11', 'none', false],
    ['2026-08-12', 'single', true],
    ['2026-08-13', 'none', false]
  ])
})

test('buildHomeCalendarState marks only the known start day of an unknown-end period', () => {
  const state = buildHomeCalendarState({
    year: 2026,
    month: 7,
    periods: [
      { _id: 'p-unknown-end', startDate: '2026-08-12', endDate: '', status: 'unknown-end' }
    ],
    memories: [],
    today: '2026-08-20'
  })

  // 结束日期不详只标已知开始日：之后的日子（含今天）不延伸经期标记
  const startDay = state.days.find(day => day.date === '2026-08-12')
  assert.equal(startDay.isPeriod, true)
  assert.equal(startDay.isUnknownEndPeriod, true)
  assert.equal(startDay.isOngoingPeriod, false)
  assert.deepEqual(
    state.days.filter(day => day.isPeriod).map(day => day.date),
    ['2026-08-12']
  )
  assert.equal(state.days.find(day => day.date === '2026-08-20').isPeriod, false)

  // 详情行与含义文案说出「结束日期不详」，不用空白日期表达
  const detail = state.dayDetailsByDate['2026-08-12']
  assert.deepEqual(detail.periods, [
    {
      key: 'period:p-unknown-end',
      recordId: 'p-unknown-end',
      range: '8月12⁠日（结束日期不详）',
      metaText: '',
      ariaLabel: '编辑这次经期，8月12⁠日，结束日期不详'
    }
  ])
  assert.equal(detail.meanings.some(item => item.key === 'period'), false)
  assert.match(detail.periods[0].range, /结束日期不详/)

  // 读屏名称区分「结束日期不详」与「进行中」
  assert.equal(startDay.periodSegment, 'single')
  assert.equal(startDay.periodOpenEnd, false)
  assert.ok(startDay.ariaLabel.includes('经期第 1 天 结束日期不详'))
  assert.equal(startDay.ariaLabel.includes('进行中'), false)
})

test('buildHomeCalendarState shows an unknown-end period only in its start month', () => {
  const periods = [
    { _id: 'p-unknown-end', startDate: '2026-08-12', endDate: '', status: 'unknown-end' }
  ]

  // 八月视图：只有已知开始日带标记
  const august = buildHomeCalendarState({
    year: 2026,
    month: 7,
    periods,
    memories: [],
    today: '2026-09-05'
  })
  assert.deepEqual(
    august.days.filter(day => day.isPeriod).map(day => day.date),
    ['2026-08-12']
  )

  // 九月视图：没有已知日子落在九月，不出现经期标记，也不生成推测范围
  const september = buildHomeCalendarState({
    year: 2026,
    month: 8,
    periods,
    memories: [],
    today: '2026-09-05'
  })
  assert.equal(september.days.some(day => day.isPeriod), false)
  assert.equal(september.days.some(day => day.isUnknownEndPeriod), false)
  assert.equal(september.days.some(day => day.isPredict), false)
})

test('buildHomeCalendarState keeps dated record actions without an unreachable empty-detail projection', () => {
  const state = buildHomeCalendarState({
    year: 2026,
    month: 7,
    periods: [],
    memories: [],
    today: '2026-08-10'
  })

  const todayDetail = state.dayDetailsByDate['2026-08-10']
  assert.deepEqual(todayDetail.meanings, [])
  assert.deepEqual(todayDetail.periods, [])
  assert.deepEqual(todayDetail.memories, [])
  assert.equal(Object.hasOwn(todayDetail, 'empty'), false)
  assert.deepEqual(todayDetail.actions, [
    { key: 'period', label: '记经期' },
    { key: 'quick-memory', label: '快速记一次' },
    { key: 'memory', label: '记欢乐时光' }
  ])

  const plainDetail = state.dayDetailsByDate['2026-08-11']
  assert.deepEqual(plainDetail.meanings, [])
  assert.equal(Object.hasOwn(plainDetail, 'empty'), false)
})

test('buildHomeCalendarState gives duplicate detail rows unique render keys', () => {
  const state = buildHomeCalendarState({
    year: 2026,
    month: 7,
    periods: [
      { startDate: '2026-08-12', endDate: '2026-08-12', duration: 1 },
      { startDate: '2026-08-12', endDate: '2026-08-12', duration: 1 }
    ],
    memories: [
      { date: '2026-08-12', note: '同一天' },
      { date: '2026-08-12', note: '同一天' }
    ],
    today: '2026-08-01'
  })

  const detail = state.dayDetailsByDate['2026-08-12']

  const periodKeys = detail.periods.map(item => item.key)
  const memoryKeys = detail.memories.map(item => item.key)
  assert.equal(new Set(periodKeys).size, 2)
  assert.equal(new Set(memoryKeys).size, 2)
  assert.ok(periodKeys.every(key => key.startsWith('period:fallback:')))
  assert.ok(memoryKeys.every(key => key.startsWith('memory:fallback:')))
})

test('buildHomeCalendarState prefers record ids for period and memory detail keys', () => {
  const state = buildHomeCalendarState({
    year: 2026,
    month: 7,
    periods: [
      { _id: 'period-a', startDate: '2026-08-12', endDate: '2026-08-12', duration: 1 },
      { _id: 'period-b', startDate: '2026-08-12', endDate: '2026-08-12', duration: 1 }
    ],
    memories: [
      { _id: 'memory-a', date: '2026-08-12', note: '同一天' },
      { _id: 'memory-b', date: '2026-08-12', note: '同一天' }
    ],
    today: '2026-08-01'
  })

  const detail = state.dayDetailsByDate['2026-08-12']
  assert.deepEqual(detail.periods.map(item => item.key), ['period:period-a', 'period:period-b'])
  assert.deepEqual(detail.memories.map(item => item.key), ['memory:memory-a', 'memory:memory-b'])
})

// 同一天被多条经期盖住时，每个编辑入口的读屏名只说出日期区间与经期状态，不含作者或历史备注
test('day detail period entries read out their range and status without paired author or legacy note', () => {
  const periods = [
    { _id: 'p-mine', startDate: '2026-08-10', endDate: '2026-08-12', status: 'known-end', note: '历史经期备注一', createdByMe: true },
    { _id: 'p-theirs', startDate: '2026-08-11', endDate: '', status: 'ongoing', note: '历史经期备注二', createdByMe: false },
    { _id: 'p-legacy', startDate: '2026-08-12', endDate: '', status: 'unknown-end', note: '历史经期备注三' }
  ]
  const detailFor = roomPaired => buildHomeCalendarState({
    year: 2026,
    month: 7,
    periods,
    memories: [],
    today: '2026-08-13',
    roomPaired
  }).dayDetailsByDate['2026-08-12']

  for (const roomPaired of [true, false]) {
    const detail = detailFor(roomPaired)
    assert.deepEqual(detail.periods.map(item => item.ariaLabel), [
      '编辑这次经期，8月10⁠日–8月12⁠日，已结束',
      '编辑这次经期，8月11⁠日–8月13⁠日，进行中',
      '编辑这次经期，8月12⁠日，结束日期不详'
    ])
    assert.deepEqual(detail.periods.map(item => item.range), [
      '8月10⁠日–8月12⁠日',
      '8月11⁠日–8月13⁠日（进行中）',
      '8月12⁠日（结束日期不详）'
    ])
    for (const item of detail.periods) {
      assert.equal(Object.hasOwn(item, 'note'), false)
      assert.equal(Object.hasOwn(item, 'authorLabel'), false)
    }
    assert.doesNotMatch(JSON.stringify(detail.periods), /历史经期备注|我记的|TA 记的/)
  }
})

test('day detail period entries omit legacy multiline notes and paired author from rows and ariaLabel', () => {
  const periods = [
    { _id: 'p-note', startDate: '2026-08-12', endDate: '2026-08-12', status: 'known-end', note: '  第一天\n  有点累  ', flow: 'light', symptoms: ['tired'], createdByMe: true },
    { _id: 'p-long', startDate: '2026-08-12', endDate: '2026-08-12', status: 'known-end', note: '傍晚沿着河边慢慢走\n聊了很多以后想去的地方还买了两杯热可可', createdByMe: false },
    { _id: 'p-blank', startDate: '2026-08-12', endDate: '2026-08-12', status: 'known-end', note: ' \n\t ', createdByMe: true }
  ]
  const detail = buildHomeCalendarState({
    year: 2026,
    month: 7,
    periods,
    memories: [],
    today: '2026-08-13',
    roomPaired: true
  }).dayDetailsByDate['2026-08-12']

  for (const item of detail.periods) {
    assert.equal(Object.hasOwn(item, 'note'), false)
    assert.equal(Object.hasOwn(item, 'authorLabel'), false)
  }
  assert.equal(detail.periods[0].metaText, '经量 量少 · 疲惫')
  assert.deepEqual(detail.periods.map(item => item.ariaLabel), [
    '编辑这次经期，8月12⁠日–8月12⁠日，已结束',
    '编辑这次经期，8月12⁠日–8月12⁠日，已结束',
    '编辑这次经期，8月12⁠日–8月12⁠日，已结束'
  ])
  assert.doesNotMatch(JSON.stringify(detail.periods), /有点累|热可可|我记的|TA 记的/)
})

// issue #157：同一天的多条欢乐时光，读屏名说出日期、非空备注的短摘要，房间已配对时再说出作者；
// 空白备注不留多余标点，长备注只取开头；可见行仍显示原备注
test('day detail happy-time entries read out the date, a short note and the paired author', () => {
  const memories = [
    { _id: 'm-theirs', date: '2026-08-12', note: '一起散步', createdByMe: false },
    { _id: 'm-blank', date: '2026-08-12', note: '', createdByMe: true },
    { _id: 'm-spaces', date: '2026-08-12', note: ' \n ' },
    { _id: 'm-long', date: '2026-08-12', note: '傍晚沿着河边慢慢走\n聊了很多以后想去的地方还买了两杯热可可', createdByMe: true }
  ]
  const detailFor = roomPaired => buildHomeCalendarState({
    year: 2026,
    month: 7,
    periods: [],
    memories,
    today: '2026-08-13',
    roomPaired
  }).dayDetailsByDate['2026-08-12']

  const paired = detailFor(true)
  assert.deepEqual(paired.memories.map(item => item.sequenceLabel), [
    '第 1\u00a0次',
    '第 2\u00a0次',
    '第 3\u00a0次',
    '第 4\u00a0次'
  ])
  assert.deepEqual(paired.memories.map(item => item.ariaLabel), [
    '编辑欢乐时光，8月12⁠日，第 1\u00a0次，一起散步，TA 记的',
    '编辑欢乐时光，8月12⁠日，第 2\u00a0次，我记的',
    '编辑欢乐时光，8月12⁠日，第 3\u00a0次',
    '编辑欢乐时光，8月12⁠日，第 4\u00a0次，傍晚沿着河边慢慢走 聊了很多以后想去的地…，我记的'
  ])
  assert.equal(paired.memories[0].note, '一起散步')
  assert.equal(paired.memories[0].isEmptyNote, false)
  assert.equal(paired.memories[1].note, '未写正文')
  assert.equal(paired.memories[1].isEmptyNote, true)
  assert.equal(paired.memories[2].note, '未写正文')
  assert.equal(paired.memories[2].isEmptyNote, true)
  assert.equal(paired.memories[3].note, '傍晚沿着河边慢慢走\n聊了很多以后想去的地方还买了两杯热可可')
  assert.equal(paired.memories[3].isEmptyNote, false)

  // 未配对：不新增作者，仍保留同日次序
  assert.deepEqual(detailFor(false).memories.map(item => item.ariaLabel), [
    '编辑欢乐时光，8月12⁠日，第 1\u00a0次，一起散步',
    '编辑欢乐时光，8月12⁠日，第 2\u00a0次',
    '编辑欢乐时光，8月12⁠日，第 3\u00a0次',
    '编辑欢乐时光，8月12⁠日，第 4\u00a0次，傍晚沿着河边慢慢走 聊了很多以后想去的地…'
  ])

  // 单条同日记录不带序号，空白备注仍落为「未写正文」
  const solo = buildHomeCalendarState({
    year: 2026,
    month: 7,
    periods: [],
    memories: [{ _id: 'm-solo', date: '2026-08-12', note: '   ', createdByMe: true }],
    today: '2026-08-13',
    roomPaired: true
  }).dayDetailsByDate['2026-08-12']
  assert.equal(solo.memories[0].sequenceLabel, undefined)
  assert.equal(solo.memories[0].note, '未写正文')
  assert.equal(solo.memories[0].isEmptyNote, true)
  assert.equal(solo.memories[0].ariaLabel, '编辑欢乐时光，8月12⁠日，我记的')
})

test('day detail happy-time rows expose deleteAriaLabel with date, sequence, note summary or 未写正文 and paired author, while period rows omit it', () => {
  const memories = [
    { _id: 'm-theirs', date: '2026-08-12', note: '一起散步', createdByMe: false },
    { _id: 'm-blank', date: '2026-08-12', note: '', createdByMe: true },
    { _id: 'm-spaces', date: '2026-08-12', note: ' \n ' },
    { _id: 'm-long', date: '2026-08-12', note: '傍晚沿着河边慢慢走\n聊了很多以后想去的地方还买了两杯热可可', createdByMe: true }
  ]
  const periods = [
    { _id: 'p1', startDate: '2026-08-12', endDate: '2026-08-14', status: 'known-end', note: '第一天', createdByMe: true }
  ]
  const detailFor = roomPaired => buildHomeCalendarState({
    year: 2026,
    month: 7,
    periods,
    memories,
    today: '2026-08-13',
    roomPaired
  }).dayDetailsByDate['2026-08-12']

  const paired = detailFor(true)
  assert.equal(paired.periods[0].deleteAriaLabel, undefined)
  assert.deepEqual(paired.memories.map(item => item.deleteAriaLabel), [
    '删除欢乐时光，8月12⁠日，第 1\u00a0次，一起散步，TA 记的',
    '删除欢乐时光，8月12⁠日，第 2\u00a0次，未写正文，我记的',
    '删除欢乐时光，8月12⁠日，第 3\u00a0次，未写正文',
    '删除欢乐时光，8月12⁠日，第 4\u00a0次，傍晚沿着河边慢慢走 聊了很多以后想去的地…，我记的'
  ])

  const unpaired = detailFor(false)
  assert.deepEqual(unpaired.memories.map(item => item.deleteAriaLabel), [
    '删除欢乐时光，8月12⁠日，第 1\u00a0次，一起散步',
    '删除欢乐时光，8月12⁠日，第 2\u00a0次，未写正文',
    '删除欢乐时光，8月12⁠日，第 3\u00a0次，未写正文',
    '删除欢乐时光，8月12⁠日，第 4\u00a0次，傍晚沿着河边慢慢走 聊了很多以后想去的地…'
  ])

  const solo = buildHomeCalendarState({
    year: 2026,
    month: 7,
    periods: [],
    memories: [{ _id: 'm-solo', date: '2026-08-12', note: '   ', createdByMe: true }],
    today: '2026-08-13',
    roomPaired: true
  }).dayDetailsByDate['2026-08-12']
  assert.equal(solo.memories[0].deleteAriaLabel, '删除欢乐时光，8月12⁠日，未写正文，我记的')
})

test('buildHomeCalendarState spells out a complete aria label for stacked markers', () => {
  const periods = [
    period('2026-01-01', '2026-01-05'),
    period('2026-01-29', '2026-02-02'),
    period('2026-02-26', '2026-03-02'),
    period('2026-04-20', '2026-04-24'),
    period('2026-05-18', '2026-05-22'),
    period('2026-06-15', '2026-06-19'),
    period('2026-07-13', '2026-07-17')
  ]
  const state = buildHomeCalendarState({
    year: 2026,
    month: 7,
    periods,
    memories: [{ date: '2026-08-10', note: '庆祝晚餐' }],
    today: '2026-08-10'
  })

  assert.equal(
    state.days.find(day => day.date === '2026-08-10').ariaLabel,
    '8月10⁠日 周一 六月廿八 今天 欢乐时光 下次可能开始的日子'
  )
  assert.equal(
    state.days.find(day => day.date === '2026-08-11').ariaLabel,
    '8月11⁠日 周二 六月廿九 下次可能开始的日子'
  )
})

test('buildHomeCalendarState aria labels cover plain days, single markers, holidays and workdays', () => {
  const august = buildHomeCalendarState({
    year: 2026,
    month: 7,
    periods: [period('2026-08-12', '2026-08-12')],
    memories: [],
    today: '2026-08-01'
  })
  assert.equal(
    august.days.find(day => day.date === '2026-08-12').ariaLabel,
    '8月12⁠日 周三 六月三十 经期第 1 天'
  )
  assert.equal(
    august.days.find(day => day.date === '2026-08-13').ariaLabel,
    '8月13⁠日 周四 七月初一'
  )

  const june = buildHomeCalendarState({ year: 2026, month: 5, today: '2026-06-01' })
  assert.equal(
    june.days.find(day => day.date === '2026-06-19').ariaLabel,
    '6月19⁠日 周五 五月初五 端午'
  )

  const january = buildHomeCalendarState({ year: 2026, month: 0, today: '2026-01-01' })
  assert.equal(
    january.days.find(day => day.date === '2026-01-04').ariaLabel,
    '1月4⁠日 周日 冬月十六 调休上班'
  )
})

test('buildHomeCalendarState keeps long holiday names complete for screen readers and day details', () => {
  // 可视层把超长节日名裁在格子里（issue #72），读屏名称与当日详情仍用完整节日名
  const nanjing = buildHomeCalendarState({ year: 2015, month: 8, today: '2015-09-01' })
  const commemoration = nanjing.days.find(day => day.date === '2015-09-03')
  assert.equal(commemoration.holidayName, '抗日战争暨世界反法西斯战争胜利70周年纪念日')
  assert.equal(
    commemoration.ariaLabel,
    '9月3⁠日 周四 七月廿一 抗日战争暨世界反法西斯战争胜利70周年纪念日'
  )
  const commemorationDetail = nanjing.dayDetailsByDate['2015-09-03']
  assert.deepEqual(
    commemorationDetail.meanings.map(item => [item.key, item.title]),
    [['holiday', '节日']]
  )
  assert.equal(
    commemorationDetail.meanings[0].text,
    '法定假日，按官方安排放假'
  )

  const combined = buildHomeCalendarState({ year: 2020, month: 9, today: '2020-10-01' })
  const nationalDay = combined.days.find(day => day.date === '2020-10-01')
  assert.equal(nationalDay.holidayName, '国庆/中秋')
  assert.equal(nationalDay.isToday, true)
  assert.equal(nationalDay.ariaLabel, '10月1⁠日 周四 八月十五 今天 国庆/中秋')
  const combinedDetail = combined.dayDetailsByDate['2020-10-01']
  assert.deepEqual(combinedDetail.meanings.map(item => item.key), ['holiday'])
  assert.equal(combinedDetail.meanings[0].text, '法定假日，按官方安排放假')
})

test('calendar cells show the lunar day, and the first day of a lunar month shows the month name', () => {
  const august = buildHomeCalendarState({ year: 2026, month: 7, today: '2026-08-01' })
  const twentyNine = august.days.find(day => day.date === '2026-08-11')
  const first = august.days.find(day => day.date === '2026-08-13')

  assert.equal(twentyNine.lunarText, '六月廿九')
  assert.equal(twentyNine.lunarCellText, '廿九')
  assert.equal(twentyNine.ariaLabel, '8月11⁠日 周二 六月廿九')
  assert.equal(first.lunarText, '七月初一')
  assert.equal(first.lunarCellText, '七月')
  assert.equal(first.ariaLabel, '8月13⁠日 周四 七月初一')

  const leap = buildHomeCalendarState({ year: 2020, month: 4, today: '2020-05-01' })
  const leapDay = leap.days.find(day => day.date === '2020-05-23')
  assert.equal(leapDay.lunarText, '闰四月初一')
  assert.equal(leapDay.lunarCellText, '闰四月')
  assert.equal(leapDay.ariaLabel, '5月23⁠日 周六 闰四月初一')
})

test('buildHomeCalendarState keeps the full leap-month lunar string in the day name', () => {
  const state = buildHomeCalendarState({
    year: 2020,
    month: 4,
    today: '2020-05-01'
  })
  const day = state.days.find(item => item.date === '2020-05-23')

  assert.equal(day.lunarText, '闰四月初一')
  assert.equal(day.ariaLabel, '5月23⁠日 周六 闰四月初一')
})

test('buildHomeCalendarState keeps hidden non-month cells silent for screen readers', () => {
  const state = buildHomeCalendarState({
    year: 2026,
    month: 7,
    periods: [period('2026-08-01', '2026-08-02')],
    memories: [{ date: '2026-08-01', note: '月初记录' }],
    today: '2026-08-01'
  })

  const emptyCells = state.days.filter(day => day.isEmpty)
  assert.ok(emptyCells.length > 0, 'expected leading non-month cells in the grid')
  emptyCells.forEach(day => assert.equal(day.ariaLabel, ''))
})

test('legend items use the same marker description the calendar cells draw', () => {
  const state = buildHomeCalendarState({ year: 2026, month: 7, today: '2026-08-10' })
  const legend = Object.fromEntries(state.legendItems.map(item => [item.key, item]))

  for (const sample of state.legendItems) {
    assert.ok(sample.day >= 1 && sample.day <= 31, sample.key)
    assert.ok(sample.lunarCellText, sample.key)
    assert.equal(sample.periodSegment, sample.key === 'period' ? 'single' : 'none')
  }
  assert.equal(legend.today.cellClass, 'today')
  assert.equal(legend.today.day, 8)
  assert.equal(legend.selected.cellClass, 'selected')
  assert.equal(legend.selected.title, '选中日')
  assert.match(legend.selected.text, /选中.*今天/)
  assert.match(legend.today.text, /圈.*日期.*今天/)
  assert.match(legend.today.text, /经期.*下方.*色带/)
  assert.doesNotMatch(legend.today.text, /光圈|玫瑰底|整格/)

  assert.equal(legend.period.cellClass, 'period period-single')
  assert.deepEqual(legend.period.parts, [{ kind: 'band', className: 'period-band', text: '' }])
  assert.doesNotMatch(legend.period.text, /圆点|●/)
  assert.match(legend.period.text, /开口.*进行中/)
  assert.match(legend.period.text, /不详.*起点/)

  assert.equal(legend.memory.isMemory, true)
  assert.equal(legend.memory.memoryCount, 2)
  assert.equal(legend.memory.memoryCountLabel, '2')
  assert.match(legend.memory.text, /单次.*一颗心/)
  assert.match(legend.memory.text, /多次.*次数/)
  assert.match(legend.memory.text, /9\+/)
  assert.doesNotMatch(legend.memory.text, /只显示一颗/)
  assert.equal(legend.predict.isPredict, true)
  assert.equal(legend.predict.title, '下次可能开始的日子')
  assert.match(legend.predict.text, /估算.*不是经期记录/)
  assert.doesNotMatch(legend.predict.text, /预测区间/)

  assert.equal(legend.holiday.holidayName, '中秋')
  assert.match(legend.holiday.text, /金色.*节日名称/)
  assert.doesNotMatch(legend.holiday.text, /金底/)
  assert.equal(legend.workday.isWorkday, true)
})

// issue #159：首页「记经期」和当日弹层的经期动作画的就是图例里那段单日色带，不再另有一个圆点
test('the period record actions draw the same band sample as the legend', () => {
  const state = buildHomeCalendarState({ year: 2026, month: 7, today: '2026-08-10' })
  const legendPeriod = state.legendItems.find(item => item.key === 'period')

  assert.deepEqual(state.periodBandSample, {
    cellClass: 'period period-single',
    parts: [{ kind: 'band', className: 'period-band', text: '' }]
  })
  assert.deepEqual(state.periodBandSample, { cellClass: legendPeriod.cellClass, parts: legendPeriod.parts })
})

test('buildHomeCalendarState keeps fallback detail keys stable when records are inserted', () => {
  const periodA = { startDate: '2026-08-12', endDate: '2026-08-12', duration: 1, flow: 'light' }
  const periodB = { startDate: '2026-08-12', endDate: '2026-08-12', duration: 1, flow: 'heavy' }
  const memoryA = { date: '2026-08-12', note: 'A' }
  const memoryB = { date: '2026-08-12', note: 'B' }
  const initial = buildHomeCalendarState({
    year: 2026,
    month: 7,
    periods: [periodA, periodB],
    memories: [memoryA, memoryB],
    today: '2026-08-01'
  }).dayDetailsByDate['2026-08-12']
  const afterInsert = buildHomeCalendarState({
    year: 2026,
    month: 7,
    periods: [
      { startDate: '2026-08-12', endDate: '2026-08-12', duration: 1, flow: 'medium' },
      periodA,
      periodB
    ],
    memories: [{ date: '2026-08-12', note: 'new' }, memoryA, memoryB],
    today: '2026-08-01'
  }).dayDetailsByDate['2026-08-12']

  const initialPeriodKeys = new Map(initial.periods.map(item => [item.metaText, item.key]))
  const insertedPeriodKeys = new Map(afterInsert.periods.map(item => [item.metaText, item.key]))
  assert.equal(insertedPeriodKeys.get('经量 量少'), initialPeriodKeys.get('经量 量少'))
  assert.equal(insertedPeriodKeys.get('经量 量多'), initialPeriodKeys.get('经量 量多'))

  const initialMemoryKeys = new Map(initial.memories.map(item => [item.note, item.key]))
  const insertedMemoryKeys = new Map(afterInsert.memories.map(item => [item.note, item.key]))
  assert.equal(insertedMemoryKeys.get('A'), initialMemoryKeys.get('A'))
  assert.equal(insertedMemoryKeys.get('B'), initialMemoryKeys.get('B'))
})

test('buildHomeCalendarState keeps fallback detail keys stable when records are reordered', () => {
  const crampsFirst = {
    startDate: '2026-08-12',
    endDate: '2026-08-12',
    duration: 1,
    symptoms: ['cramps', 'headache']
  }
  const headacheFirst = {
    startDate: '2026-08-12',
    endDate: '2026-08-12',
    duration: 1,
    symptoms: ['headache', 'cramps']
  }
  const initial = buildHomeCalendarState({
    year: 2026,
    month: 7,
    periods: [crampsFirst, headacheFirst],
    memories: [
      { date: '2026-08-12', note: 'A' },
      { date: '2026-08-12', note: 'B' }
    ],
    today: '2026-08-01'
  }).dayDetailsByDate['2026-08-12']
  const reordered = buildHomeCalendarState({
    year: 2026,
    month: 7,
    periods: [headacheFirst, crampsFirst],
    memories: [
      { date: '2026-08-12', note: 'B' },
      { date: '2026-08-12', note: 'A' }
    ],
    today: '2026-08-01'
  }).dayDetailsByDate['2026-08-12']

  const initialPeriodKeys = new Map(initial.periods.map(item => [item.metaText, item.key]))
  const reorderedPeriodKeys = new Map(reordered.periods.map(item => [item.metaText, item.key]))
  assert.equal(reorderedPeriodKeys.get('痛经、头痛'), initialPeriodKeys.get('痛经、头痛'))
  assert.equal(reorderedPeriodKeys.get('头痛、痛经'), initialPeriodKeys.get('头痛、痛经'))

  const initialMemoryKeys = new Map(initial.memories.map(item => [item.note, item.key]))
  const reorderedMemoryKeys = new Map(reordered.memories.map(item => [item.note, item.key]))
  assert.equal(reorderedMemoryKeys.get('A'), initialMemoryKeys.get('A'))
  assert.equal(reorderedMemoryKeys.get('B'), initialMemoryKeys.get('B'))
})

test('buildHomeCalendarState ignores impossible dates in markers and details', () => {
  const state = buildHomeCalendarState({
    year: 2026,
    month: 2,
    periods: [
      { startDate: '2026-02-31', endDate: '2026-03-02', duration: 3, note: 'invalid' },
      { startDate: '2026-03-04', endDate: '2026-03-32', duration: 29, note: 'invalid end' },
      { startDate: '2026-03-03', endDate: '2026-03-03', duration: 1, note: 'valid' }
    ],
    memories: [
      { date: '2026-02-31', note: 'invalid memory' },
      { date: '2026-03-03', note: 'valid memory' }
    ],
    today: '2026-03-03'
  })

  const invalidRolledDay = state.days.find(day => day.date === '2026-03-02')
  assert.equal(invalidRolledDay.isPeriod, false)
  assert.equal(invalidRolledDay.isMemory, false)
  assert.deepEqual(state.dayDetailsByDate['2026-03-02'].periods, [])
  assert.deepEqual(state.dayDetailsByDate['2026-03-02'].memories, [])

  const invalidEndDay = state.days.find(day => day.date === '2026-03-04')
  assert.equal(invalidEndDay.isPeriod, false)
  assert.deepEqual(state.dayDetailsByDate['2026-03-04'].periods, [])

  const validDay = state.days.find(day => day.date === '2026-03-03')
  assert.equal(validDay.isPeriod, true)
  assert.equal(validDay.isMemory, true)
  const validDetails = state.dayDetailsByDate['2026-03-03']
  assert.equal(validDetails.periods.length, 1)
  assert.match(validDetails.periods[0].key, /^period:fallback:/)
  assert.deepEqual(
    { range: validDetails.periods[0].range, metaText: validDetails.periods[0].metaText },
    { range: '3月3⁠日–3月3⁠日', metaText: '' }
  )
  assert.equal(validDetails.memories.length, 1)
  assert.match(validDetails.memories[0].key, /^memory:fallback:/)
  assert.equal(validDetails.memories[0].note, 'valid memory')
})

test('buildHomeCalendarState invents no prediction or marks when there is no history', () => {
  const state = buildHomeCalendarState({
    year: 2026,
    month: 7,
    periods: [],
    memories: [],
    today: '2026-08-10'
  })

  // 无历史：不产出预测，也不出现任何预测或经期标记
  assert.equal(state.days.some(day => day.isPredict), false)
  assert.equal(state.days.some(day => day.isPeriod), false)
  assert.equal(state.predictionExplanation.available, false)
  assert.equal(state.monthlyRecap.periodSummary, '本月暂无经期记录')
})

test('a single ongoing record projects start-through-today without inventing a prediction', () => {
  const state = buildHomeCalendarState({
    year: 2026,
    month: 7,
    periods: [
      { _id: 'p-ongoing', startDate: '2026-08-10', endDate: '', status: 'ongoing', duration: 9 }
    ],
    memories: [],
    today: '2026-08-13'
  })

  // 仅一条进行中：开始日至今天有标记，但没有周期间隔，不编造预测或持续天数
  assert.deepEqual(
    state.days.filter(day => day.isPeriod).map(day => day.date),
    ['2026-08-10', '2026-08-11', '2026-08-12', '2026-08-13']
  )
  assert.equal(state.days.some(day => day.isPredict), false)
  assert.equal(state.predictionExplanation.available, false)
  assert.equal(state.monthlyRecap.highlights[0], '经期：8月10⁠日–8月13⁠日，进行中，本月 4 天')
})

test('homepage prediction keeps durations from completed history when an ongoing record exists', () => {
  const periods = [
    period('2026-05-18', '2026-05-20'),
    period('2026-06-15', '2026-06-19'),
    period('2026-07-13', '2026-07-17'),
    { _id: 'p-ongoing', startDate: '2026-08-10', endDate: '', status: 'ongoing', duration: 99 }
  ]
  const state = buildHomeCalendarState({
    year: 2026,
    month: 7,
    periods,
    memories: [],
    today: '2026-08-12'
  })

  // 进行中的开始日参与周期起点（下次预测从 08-10 起算），
  // 持续时长取已完成历史 3、5、5 的中位数 5，存库的 99 不进统计
  assert.equal(state.predictionExplanation.summary, '预计 9月7⁠日 开始，\n前后 1 天是可能开始的窗口')
  assert.ok(state.predictionExplanation.lines.includes('平均周期 28 天，通常持续 5 天（按最近最多 6 次已完成记录中位数）'))

  // 八月标记只来自进行中投影：08-10 到今天 08-12
  assert.deepEqual(
    state.days.filter(day => day.isPeriod).map(day => day.date),
    ['2026-08-10', '2026-08-11', '2026-08-12']
  )
  assert.equal(state.monthlyRecap.highlights[0], '经期：8月10⁠日–8月12⁠日，进行中，本月 3 天')
})

test('homepage prediction excludes an unknown-end record from duration but marks its start day', () => {
  const periods = [
    period('2026-05-18', '2026-05-22'),
    period('2026-06-15', '2026-06-17'),
    period('2026-07-13', '2026-07-17'),
    { _id: 'p-unknown', startDate: '2026-08-10', endDate: '', status: 'unknown-end', duration: 9 }
  ]
  const state = buildHomeCalendarState({
    year: 2026,
    month: 7,
    periods,
    memories: [],
    today: '2026-08-20'
  })

  // 结束日期不详的开始日可作为最近周期起点，但存库 9 天不进持续时长中位数
  assert.equal(state.predictionExplanation.summary, '预计 9月7⁠日 开始，\n前后 1 天是可能开始的窗口')

  // 日历上只有已知开始日带经期标记，不延伸范围
  assert.deepEqual(
    state.days.filter(day => day.isPeriod).map(day => day.date),
    ['2026-08-10']
  )
  assert.equal(state.days.find(day => day.date === '2026-08-10').isUnknownEndPeriod, true)
  assert.equal(state.monthlyRecap.highlights[0], '经期：8月10⁠日，结束日期不详')
})

test('homepage projection keeps prediction dates, status sentence, and 通常持续 median explanation aligned for 4, 4, 7-day history', () => {
  const periods = [
    period('2026-04-01', '2026-04-04'),
    period('2026-04-29', '2026-05-02'),
    period('2026-05-27', '2026-06-02')
  ]
  const snapshot = structuredClone(periods)
  const prediction = cycle.predictNextPeriod(periods, { today: '2026-06-15' })
  const state = buildHomeCalendarState({
    year: 2026,
    month: 5,
    periods,
    memories: [],
    today: '2026-06-15'
  })

  assert.equal(prediction.usedCycleCount, 2)
  assert.equal(prediction.nextStart, '2026-06-24')
  assert.equal(prediction.nextEnd, '2026-06-27')
  assert.equal(prediction.rangeStart, '2026-06-23')
  assert.equal(prediction.rangeEnd, '2026-06-25')
  assert.equal(state.homeStatus.status, 'before-window')
  assert.equal(state.homeStatus.text, '预计 6月24⁠日 开始')
  assert.equal(state.homeStatus.countdownText, '还有 9 天')
  assert.deepEqual(
    state.days.filter(day => day.isPredict).map(day => day.date),
    ['2026-06-23', '2026-06-24', '2026-06-25']
  )
  assert.equal(state.predictionExplanation.summary, '预计 6月24⁠日 开始，\n前后 1 天是可能开始的窗口')
  assert.deepEqual(state.predictionExplanation.lines, [
    '参考最近 2 次有效周期',
    '平均周期 28 天，通常持续 4 天（按最近最多 6 次已完成记录中位数）',
    '记录还不多，仅供参考',
    '根据记录估算，不是医疗建议'
  ])
  assert.deepEqual(periods, snapshot)

  // 无已完成时长时，预测说明明确标明默认 5 天估，不冒充历史结果
  const defaultState = buildHomeCalendarState({
    year: 2026,
    month: 6,
    periods: [
      { _id: 'u1', startDate: '2026-06-01', endDate: '', status: 'unknown-end', duration: 9 },
      { _id: 'u2', startDate: '2026-06-29', endDate: '', status: 'unknown-end', duration: 9 }
    ],
    memories: [],
    today: '2026-07-15'
  })
  assert.equal(defaultState.homeStatus.text, '预计 7月27⁠日 开始')
  assert.ok(defaultState.predictionExplanation.lines.includes('平均周期 28 天，经期时长暂无已知记录，先按默认 5 天估'))
  assert.equal(defaultState.predictionExplanation.lines.some(line => line.includes('通常持续') || line.includes('平均持续')), false)
})

test('day detail explains prediction, published and unpublished holidays, and adjusted workdays', () => {
  const predicted = buildHomeCalendarState({
    year: 2026,
    month: 8,
    periods: [
      period('2026-05-08', '2026-05-12'),
      period('2026-06-05', '2026-06-09'),
      period('2026-07-03', '2026-07-07'),
      period('2026-07-31', '2026-08-04'),
      period('2026-08-28', '2026-09-01')
    ],
    memories: [],
    today: '2026-09-22'
  })
  assert.deepEqual(predicted.dayDetailsByDate['2026-09-24'].meanings.map(item => item.text), [
    '按之前的记录估的，前后几天都有可能。'
  ])

  const published = buildHomeCalendarState({ year: 2026, month: 8, today: '2026-09-22' })
  assert.deepEqual(published.dayDetailsByDate['2026-09-25'].meanings.map(item => item.text), [
    '法定假日，按官方安排放假'
  ])

  const unpublished = buildHomeCalendarState({ year: 2028, month: 4, today: '2028-05-20' })
  assert.deepEqual(unpublished.dayDetailsByDate['2028-05-01'].meanings.map(item => item.text), [
    '节日按历法标出，放假和调休等官方公布后更新'
  ])

  const january = buildHomeCalendarState({ year: 2026, month: 0, today: '2026-01-01' })
  assert.deepEqual(january.dayDetailsByDate['2026-01-04'].meanings.map(item => item.text), [
    '这天是周末，按官方安排调成上班'
  ])
})

test('day detail names record actions by date and keeps workday sentences', () => {
  const past = buildHomeCalendarState({
    year: 2026,
    month: 7,
    periods: [],
    memories: [],
    today: '2026-08-20'
  })
  assert.deepEqual(past.dayDetailsByDate['2026-08-11'].actions, [
    { key: 'period', label: '补记经期' },
    { key: 'quick-memory', label: '快速记一次' },
    { key: 'memory', label: '补记欢乐时光' }
  ])

  const january = buildHomeCalendarState({ year: 2026, month: 0, today: '2026-01-01' })
  const workday = january.dayDetailsByDate['2026-01-04']
  assert.deepEqual(workday.meanings.map(item => [item.key, item.title, item.text]), [
    ['workday', '调休上班', '这天是周末，按官方安排调成上班']
  ])
  assert.deepEqual(workday.actions, [])
})

// issue #152：晚于今天的日子没有记录动作，当日弹层用一句持久说明给出下一步；
// 预测、节日和调休句照常可看，今天与过去的日子不出现这句说明
test('a future day explains why it cannot be recorded and keeps its prediction and holiday sentences', () => {
  const state = buildHomeCalendarState({
    year: 2026,
    month: 8,
    periods: [
      period('2026-05-08', '2026-05-12'),
      period('2026-06-05', '2026-06-09'),
      period('2026-07-03', '2026-07-07'),
      period('2026-07-31', '2026-08-04'),
      period('2026-08-28', '2026-09-01')
    ],
    memories: [],
    today: '2026-09-22'
  })
  const futureNotice = { title: '未来日期不能新增记录', text: '到了这一天，再来记经期或欢乐时光' }

  const plain = state.dayDetailsByDate['2026-09-29']
  assert.deepEqual(plain.meanings, [])
  assert.deepEqual(plain.actions, [])
  assert.deepEqual(plain.futureNotice, futureNotice)

  const predicted = state.dayDetailsByDate['2026-09-24']
  assert.deepEqual(predicted.meanings.map(item => item.key), ['predict'])
  assert.deepEqual(predicted.actions, [])
  assert.deepEqual(predicted.futureNotice, futureNotice)

  const holiday = state.dayDetailsByDate['2026-09-27']
  assert.deepEqual(holiday.meanings.map(item => item.text), ['法定假日，按官方安排放假'])
  assert.deepEqual(holiday.actions, [])
  assert.deepEqual(holiday.futureNotice, futureNotice)

  const january = buildHomeCalendarState({ year: 2026, month: 0, today: '2026-01-01' })
  const workday = january.dayDetailsByDate['2026-01-04']
  assert.deepEqual(workday.meanings.map(item => item.key), ['workday'])
  assert.deepEqual(workday.futureNotice, futureNotice)

  const today = state.dayDetailsByDate['2026-09-22']
  assert.equal(today.futureNotice, null)
  assert.deepEqual(today.actions.map(item => item.label), ['记经期', '快速记一次', '记欢乐时光'])

  const past = state.dayDetailsByDate['2026-09-10']
  assert.equal(past.futureNotice, null)
  assert.deepEqual(past.actions.map(item => item.label), ['补记经期', '快速记一次', '补记欢乐时光'])

  const pastWorkday = state.dayDetailsByDate['2026-09-20']
  assert.deepEqual(pastWorkday.meanings.map(item => item.key), ['workday'])
  assert.equal(pastWorkday.futureNotice, null)
})

test('buildHomeCalendarState projects continuous silk fold parity and flat wraps across single-day, week, month, leap-day, and year boundaries', () => {
  const pickBoundary = (state, dates) => dates.map(date => {
    const day = state.days.find(item => item.date === date)
    return [day.date, day.periodSegment, day.periodFold, Boolean(day.periodWrapIn), Boolean(day.periodWrapOut), day.periodOpenEnd, day.periodUnknownEnd]
  })

  // Single-day closed + cross-month Apr 29 (Wed) - May 3 (Sun)
  const crossMonthPeriods = [
    { _id: 'cross-month', startDate: '2026-04-29', endDate: '2026-05-03', status: 'known-end' },
    { _id: 'single-closed', startDate: '2026-05-15', endDate: '2026-05-15', status: 'known-end' }
  ]
  const april = buildHomeCalendarState({ year: 2026, month: 3, today: '2026-05-20', periods: crossMonthPeriods })
  const may = buildHomeCalendarState({ year: 2026, month: 4, today: '2026-05-20', periods: crossMonthPeriods })
  assert.deepEqual(pickBoundary(april, ['2026-04-29', '2026-04-30']), [
    ['2026-04-29', 'start', 'even', false, false, false, false],
    ['2026-04-30', 'end', 'odd', false, true, false, false]
  ])
  assert.deepEqual(pickBoundary(may, ['2026-05-01', '2026-05-02', '2026-05-03', '2026-05-15']), [
    ['2026-05-01', 'start', 'even', true, false, false, false],
    ['2026-05-02', 'end', 'odd', false, true, false, false],
    ['2026-05-03', 'single', 'even', true, false, false, false],
    ['2026-05-15', 'single', 'even', false, false, false, false]
  ])
  for (const empty of may.days.filter(day => day.isEmpty)) {
    assert.equal(empty.periodSegment, 'none')
    assert.equal(empty.periodFold, '')
    assert.equal(empty.periodOpenEnd, false)
    assert.equal(empty.periodUnknownEnd, false)
  }

  // Cross-year Dec 30 2025 (Tue) - Jan 2 2026 (Fri)
  const crossYearPeriods = [{ _id: 'cross-year', startDate: '2025-12-30', endDate: '2026-01-02', status: 'known-end' }]
  const dec = buildHomeCalendarState({ year: 2025, month: 11, today: '2026-01-15', periods: crossYearPeriods })
  const jan = buildHomeCalendarState({ year: 2026, month: 0, today: '2026-01-15', periods: crossYearPeriods })
  assert.deepEqual(pickBoundary(dec, ['2025-12-30', '2025-12-31']), [
    ['2025-12-30', 'start', 'even', false, false, false, false],
    ['2025-12-31', 'end', 'odd', false, true, false, false]
  ])
  assert.deepEqual(pickBoundary(jan, ['2026-01-01', '2026-01-02']), [
    ['2026-01-01', 'start', 'even', true, false, false, false],
    ['2026-01-02', 'end', 'odd', false, false, false, false]
  ])
  assert.ok(jan.days.filter(day => day.isEmpty).every(day => day.periodSegment === 'none' && day.periodFold === ''))

  // Long (>400 day) continuous run preserves exact offset parity without cap
  const longRun = buildHomeCalendarState({
    year: 2026, month: 4, today: '2026-05-20',
    periods: [{ _id: 'long', startDate: '2024-01-01', endDate: '2026-05-05', status: 'known-end' }]
  })
  assert.equal(longRun.days.find(day => day.date === '2026-05-01').periodFold, 'odd')
  assert.equal(longRun.days.find(day => day.date === '2026-05-02').periodFold, 'even')
})

test('buildHomeCalendarState advances ongoing strictly with today, flags isolated unknown-end, omits durations, and closes when endDate is filled', () => {
  const ongoing = [{ _id: 'live', startDate: '2026-05-08', status: 'ongoing' }]
  const dayOne = buildHomeCalendarState({ year: 2026, month: 4, today: '2026-05-09', periods: ongoing })
  assert.deepEqual(
    ['2026-05-08', '2026-05-09', '2026-05-10'].map(date => {
      const day = dayOne.days.find(item => item.date === date)
      return [day.date, day.periodSegment, day.periodFold, Boolean(day.periodWrapIn), Boolean(day.periodWrapOut), day.periodOpenEnd, day.periodUnknownEnd]
    }),
    [
      ['2026-05-08', 'start', 'even', false, false, false, false],
      ['2026-05-09', 'end', 'odd', false, false, true, false],
      ['2026-05-10', 'none', '', false, false, false, false]
    ]
  )
  assert.equal(dayOne.dayDetailsByDate['2026-05-09'].periods[0].range, '5月8⁠日–5月9⁠日（进行中）')
  assert.doesNotMatch(dayOne.dayDetailsByDate['2026-05-09'].periods[0].range, /\d+\s*天/)

  // Advance today +1 day across Sat -> Sun week wrap
  const dayTwo = buildHomeCalendarState({ year: 2026, month: 4, today: '2026-05-10', periods: ongoing })
  assert.deepEqual(
    ['2026-05-08', '2026-05-09', '2026-05-10', '2026-05-11'].map(date => {
      const day = dayTwo.days.find(item => item.date === date)
      return [day.date, day.periodSegment, day.periodFold, Boolean(day.periodWrapIn), Boolean(day.periodWrapOut), day.periodOpenEnd, day.periodUnknownEnd]
    }),
    [
      ['2026-05-08', 'start', 'even', false, false, false, false],
      ['2026-05-09', 'end', 'odd', false, true, false, false],
      ['2026-05-10', 'single', 'even', true, false, true, false],
      ['2026-05-11', 'none', '', false, false, false, false]
    ]
  )
  assert.equal(dayTwo.dayDetailsByDate['2026-05-10'].periods[0].range, '5月8⁠日–5月10⁠日（进行中）')
  assert.doesNotMatch(dayTwo.dayDetailsByDate['2026-05-10'].periods[0].range, /\d+\s*天/)

  // Fill endDate on that same ongoing record -> closed boundary
  const closedOngoing = buildHomeCalendarState({
    year: 2026, month: 4, today: '2026-05-10',
    periods: [{ _id: 'live', startDate: '2026-05-08', endDate: '2026-05-10', status: 'known-end' }]
  })
  assert.equal(closedOngoing.days.find(day => day.date === '2026-05-10').periodOpenEnd, false)
  assert.equal(closedOngoing.days.find(day => day.date === '2026-05-10').periodUnknownEnd, false)
  assert.equal(closedOngoing.dayDetailsByDate['2026-05-10'].periods[0].range, '5月8⁠日–5月10⁠日')

  // Isolated unknown-end record: single day with periodUnknownEnd: true and no duration in detail
  const unknown = buildHomeCalendarState({
    year: 2026, month: 4, today: '2026-05-20',
    periods: [{ _id: 'unk', startDate: '2026-05-13', status: 'unknown-end' }]
  })
  const unkDay = unknown.days.find(day => day.date === '2026-05-13')
  assert.equal(unkDay.periodSegment, 'single')
  assert.equal(unkDay.periodFold, 'even')
  assert.equal(unkDay.periodOpenEnd, false)
  assert.equal(unkDay.periodUnknownEnd, true)
  assert.equal(unknown.days.find(day => day.date === '2026-05-14').isPeriod, false)
  assert.equal(unknown.days.find(day => day.date === '2026-05-14').periodUnknownEnd, false)
  assert.equal(unknown.dayDetailsByDate['2026-05-13'].periods[0].range, '5月13⁠日（结束日期不详）')
  assert.doesNotMatch(unknown.dayDetailsByDate['2026-05-13'].periods[0].range, /\d+\s*天/)

  // Fill endDate on that same unknown-end record -> switches cleanly to closed boundary
  const closedSingle = buildHomeCalendarState({
    year: 2026, month: 4, today: '2026-05-20',
    periods: [{ _id: 'unk', startDate: '2026-05-13', endDate: '2026-05-13', status: 'known-end' }]
  })
  assert.equal(closedSingle.days.find(day => day.date === '2026-05-13').periodSegment, 'single')
  assert.equal(closedSingle.days.find(day => day.date === '2026-05-13').periodUnknownEnd, false)
  assert.equal(closedSingle.dayDetailsByDate['2026-05-13'].periods[0].range, '5月13⁠日–5月13⁠日')

  const closedMulti = buildHomeCalendarState({
    year: 2026, month: 4, today: '2026-05-20',
    periods: [{ _id: 'unk', startDate: '2026-05-13', endDate: '2026-05-15', status: 'known-end' }]
  })
  assert.equal(closedMulti.days.find(day => day.date === '2026-05-13').periodSegment, 'start')
  assert.equal(closedMulti.days.find(day => day.date === '2026-05-13').periodUnknownEnd, false)
  assert.equal(closedMulti.days.find(day => day.date === '2026-05-15').periodSegment, 'end')
  assert.equal(closedMulti.days.find(day => day.date === '2026-05-15').periodUnknownEnd, false)
  assert.equal(closedMulti.dayDetailsByDate['2026-05-15'].periods[0].range, '5月13⁠日–5月15⁠日')

  // Unknown-end covered by a closed record does NOT flip the closed boundary to periodUnknownEnd
  const coveredUnknown = buildHomeCalendarState({
    year: 2026, month: 4, today: '2026-05-20',
    periods: [
      { _id: 'done', startDate: '2026-05-01', endDate: '2026-05-03', status: 'known-end' },
      { _id: 'unk-end', startDate: '2026-05-03', status: 'unknown-end' }
    ]
  })
  assert.equal(coveredUnknown.days.find(day => day.date === '2026-05-03').periodUnknownEnd, false)
  assert.equal(coveredUnknown.dayDetailsByDate['2026-05-03'].periods.length, 2)

  // Unknown-end immediately adjacent after a closed record marks the union tail as periodUnknownEnd
  const adjacentUnknown = buildHomeCalendarState({
    year: 2026, month: 4, today: '2026-05-20',
    periods: [
      { _id: 'done', startDate: '2026-05-01', endDate: '2026-05-03', status: 'known-end' },
      { _id: 'unk-next', startDate: '2026-05-04', status: 'unknown-end' }
    ]
  })
  const may4 = adjacentUnknown.days.find(day => day.date === '2026-05-04')
  assert.equal(may4.periodSegment, 'end')
  assert.equal(may4.periodFold, 'odd')
  assert.equal(may4.periodUnknownEnd, true)
})

test('buildHomeCalendarState merges overlapping periods with owner attribution and hides overlapped 预 while keeping heart and global prediction', () => {
  // Two overlapping closed periods (p1: 06-15..08-10, p2: 07-13..08-10) produce a 28-day cycle
  // whose prediction window covers 2026-08-10..2026-08-11 alongside a memory heart on 2026-08-10.
  const overlapPredict = buildHomeCalendarState({
    year: 2026, month: 7, today: '2026-08-20',
    periods: [
      { _id: 'p1', startDate: '2026-06-15', endDate: '2026-08-10', status: 'known-end' },
      { _id: 'p2', startDate: '2026-07-13', endDate: '2026-08-10', status: 'known-end' }
    ],
    memories: [{ _id: 'm1', date: '2026-08-10', note: '晚风散步' }]
  })
  const overlapDay = overlapPredict.days.find(day => day.date === '2026-08-10')
  assert.equal(overlapDay.isPeriod, true)
  assert.equal(overlapDay.isPredict, false)
  assert.equal(overlapDay.isMemory, true)
  assert.equal(overlapDay.periodDayCount, 29, 'latest startDate p2 (07-13) owns 08-10 when neither is ongoing')
  assert.doesNotMatch(overlapDay.ariaLabel, /预|可能开始/)
  assert.match(overlapDay.ariaLabel, /经期第 29\s*天.*欢乐时光/)
  const overlapDetail = overlapPredict.dayDetailsByDate['2026-08-10']
  assert.equal(overlapDetail.periods.length, 2)
  assert.equal(overlapDetail.memories.length, 1)
  assertPeriodDetailWithoutPrediction(overlapDetail)
  // Non-overlapped day in prediction window + global status & prediction explanation stay intact
  assert.equal(overlapPredict.days.find(day => day.date === '2026-08-11').isPredict, true)
  assert.equal(overlapPredict.predictionExplanation.available, true)
  assert.match(overlapPredict.homeStatus.text, /上次记录 7月13⁠日 开始|比预计晚/)

  // Ongoing takes ownership over an overlapping closed record even when closed starts later
  const ongoingWins = buildHomeCalendarState({
    year: 2026, month: 7, today: '2026-08-10',
    periods: [
      { _id: 'live', startDate: '2026-08-06', status: 'ongoing' },
      { _id: 'later-closed', startDate: '2026-08-09', endDate: '2026-08-10', status: 'known-end' }
    ]
  })
  const aug10 = ongoingWins.days.find(day => day.date === '2026-08-10')
  assert.equal(aug10.periodDayCount, 5)
  assert.equal(aug10.isOngoingPeriod, true)
  assert.equal(aug10.periodOpenEnd, true)
  assert.equal(ongoingWins.dayDetailsByDate['2026-08-10'].periods.length, 2)
})

test('same-day memory counts project 0/1/2/9/10 badges, exact privacy-safe ARIA and updated legend', () => {
  const nbsp = String.fromCharCode(0x00a0)
  const cases = [
    { count: 0, isMemory: false, label: '', ariaSuffix: '' },
    { count: 1, isMemory: true, label: '', ariaSuffix: ' 欢乐时光' },
    { count: 2, isMemory: true, label: '2', ariaSuffix: ` 欢乐时光 2${nbsp}条` },
    { count: 9, isMemory: true, label: '9', ariaSuffix: ` 欢乐时光 9${nbsp}条` },
    { count: 10, isMemory: true, label: '9+', ariaSuffix: ` 欢乐时光 10${nbsp}条` }
  ]

  for (const scenario of cases) {
    const memories = Array.from({ length: scenario.count }, (_, index) => ({
      _id: `mem-${scenario.count}-${index}`,
      date: '2026-06-12',
      note: `私密备注${index + 1}`,
      createdByMe: index % 2 === 0
    }))
    const state = buildHomeCalendarState({
      year: 2026,
      month: 5,
      today: '2026-06-22',
      roomPaired: true,
      periods: [{ _id: 'p-secret', startDate: '2026-06-01', endDate: '2026-06-05', flow: 'heavy', symptoms: ['cramps'], note: '私密经期' }],
      memories
    })
    const day = state.days.find(item => item.date === '2026-06-12')
    assert.equal(day.isMemory, scenario.isMemory, `count=${scenario.count} isMemory`)
    assert.equal(day.memoryCount, scenario.count, `count=${scenario.count} memoryCount`)
    assert.equal(day.memoryCountLabel, scenario.label, `count=${scenario.count} memoryCountLabel`)
    assert.equal(day.ariaLabel, `6月12⁠日 周五 四月廿七${scenario.ariaSuffix}`, `count=${scenario.count} ariaLabel`)
    assert.doesNotMatch(day.ariaLabel, /9\+|私密|我记的|TA 记的|经量|heavy|cramps|腹痛/, `count=${scenario.count} privacy`)

    const empty = state.days.find(item => item.isEmpty)
    assert.equal(empty.ariaLabel, '')
    assert.equal(empty.memoryCount, undefined)
  }

  // Coexistence on a period + multi-memory day still reads exact count without leaking flow/symptoms/note/author
  const stacked = buildHomeCalendarState({
    year: 2026,
    month: 5,
    today: '2026-06-22',
    roomPaired: true,
    periods: [{ _id: 'p-1', startDate: '2026-06-01', endDate: '2026-06-05', flow: 'heavy', symptoms: ['cramps'], note: '私密经期' }],
    memories: Array.from({ length: 10 }, (_, index) => ({
      _id: `m-${index}`, date: '2026-06-03', note: `秘密${index}`, createdByMe: false
    }))
  })
  const june3 = stacked.days.find(item => item.date === '2026-06-03')
  assert.equal(june3.memoryCount, 10)
  assert.equal(june3.memoryCountLabel, '9+')
  assert.equal(june3.ariaLabel, `6月3⁠日 周三 四月十八 经期第 3${nbsp}天 欢乐时光 10${nbsp}条`)
  assert.doesNotMatch(june3.ariaLabel, /9\+|秘密|私密|我记的|TA 记的|经量|量多|腹痛|cramps/)
})

function segmentRow(state, startDate, endDate) {
  return state.days
    .filter(day => day.date >= startDate && day.date <= endDate)
    .map(day => [day.date, day.periodSegment, day.periodOpenEnd])
}

function assertPeriodDetailWithoutPrediction(detail) {
  assert.equal(detail.meanings.some(item => item.key === 'period' || item.key === 'today' || item.key === 'memory'), false)
  assert.equal(detail.meanings.some(item => item.key === 'predict' || /预测区间/.test(`${item.title} ${item.text}`)), false)
  assert.equal(detail.periods.length > 0, true)
  assert.equal(detail.actions.some(action => action.key === 'period'), false)
}

function period(startDate, endDate) {
  return {
    startDate,
    endDate,
    duration: daysBetween(startDate, endDate) + 1
  }
}

function daysBetween(startDate, endDate) {
  const start = parseDate(startDate)
  const end = parseDate(endDate)
  return Math.round((end - start) / (24 * 60 * 60 * 1000))
}

function parseDate(dateStr) {
  const [year, month, day] = dateStr.split('-').map(Number)
  return new Date(year, month - 1, day)
}
