const assert = require('node:assert/strict')
const test = require('node:test')
const jadeCalendar = require('./fixtures/jade-calendar.cjs')
const { createMiniProgram } = require('./helpers/miniProgram')
const { confirmInEditor, listed, markedDates } = require('./helpers/recordPages')
const { readSource } = require('./sourceFiles')
const { renderWxmlAttribute, wxmlOpeningTags } = require('./wxmlTemplate')

async function openHome(t, { today, periods, memories } = jadeCalendar(), { failPeriods = false } = {}) {
  const app = createMiniProgram({ now: today + 'T12:00:00', storage: { roomCode: 'ROOM01' } })
  t.after(() => app.teardown())
  const periodList = app.cloud.when({ name: 'dataOp', data: { action: 'list', collection: 'periods' } })
  if (failPeriods) periodList.reject(new Error('network down'))
  else periodList.reply(listed(periods, 'paired'))
  app.cloud.when({ name: 'dataOp', data: { action: 'list', collection: 'memories' } }).reply(listed(memories, 'paired'))
  const home = app.launch('/pages/index/index')
  await app.settle()
  return { app, home, periodList }
}

async function tap(app, handler, dataset = {}) {
  await app.dispatch(app.currentPage, handler, { currentTarget: { dataset } })
  await app.settle()
}

test('Jade keeps the June 22 countdown and explanation while browsing June 12, May and July', async t => {
  const { app, home } = await openHome(t)
  await tap(app, 'onDayTap', { date: '2026-06-12' })
  assert.deepEqual(markedDates(app, home, 'isPredict'), ['2026-06-26', '2026-06-27', '2026-06-28', '2026-06-29', '2026-06-30'])
  for (const [date, moves] of [
    ['2026-06-12', []], ['2026-05-12', ['prevMonth']], ['2026-07-12', ['nextMonth', 'nextMonth']]
  ]) {
    for (const move of moves) await tap(app, move)
    const { selectedDate, homeStatus } = app.rendered(home)
    assert.equal(selectedDate, date)
    assert.equal(homeStatus.segments.map(item => item.text).join(''), '预计 6月29⁠日 开始')
    assert.equal(homeStatus.countdownText, '距今约 7 天')
    assert.equal(homeStatus.ariaLabel, '预计 6月29⁠日 开始，距今约 7 天，点按查看预测说明')
    await tap(app, 'openPredictionSheet')
    const { infoSheetVisible, infoSheetMode, predictionExplanation } = app.rendered(home)
    assert.equal(infoSheetVisible, true)
    assert.equal(infoSheetMode, 'prediction')
    assert.match(predictionExplanation.summary, /预计 6月29⁠日 开始，\s*前后 3 天是可能开始的窗口/)
    const lines = predictionExplanation.lineItems.map(item => item.text)
    assert.ok(lines.includes('参考最近 1 次有效周期'))
    assert.ok(lines.includes('根据记录估算，不是医疗建议'))
    await tap(app, 'closeInfoSheet')
    await app.advance(200)
    assert.equal(app.rendered(home).infoSheetMounted, false)
    assert.equal(app.rendered(home).selectedDate, date)
  }
  assert.deepEqual(markedDates(app, home, 'isPredict'), ['2026-07-01', '2026-07-02'])
  assert.equal(app.cloud.calls.length, 2)
})

test('Jade updates late guidance on July return and drops it when history shrinks while browsing June', async t => {
  const records = jadeCalendar()
  records.today = '2026-07-02'
  const { app, home, periodList } = await openHome(t, records)
  await tap(app, 'prevMonth')
  await tap(app, 'onDayTap', { date: '2026-06-12' })
  assert.equal(app.rendered(home).homeStatus.text, '这几天可能开始')
  // 窗口到 7 月 2 日，晚几天从预计的 6 月 29 日算。
  for (const [daysAway, text] of [
    [1, '比预计晚 4 天'], [6, '比预计晚 10 天'], [1, '上次记录 6月1⁠日 开始 · 可以补记']
  ]) {
    app.hide()
    await app.advance(daysAway * 86400000)
    app.show()
    await app.settle()
    const { selectedDate, homeStatus } = app.rendered(home)
    assert.equal(selectedDate, '2026-06-12')
    assert.equal(homeStatus.text, text)
    assert.equal(homeStatus.countdownText, '')
  }
  await tap(app, 'openPredictionSheet')
  const { predictionExplanation } = app.rendered(home)
  assert.equal(predictionExplanation.summary, '原本估在 6月29⁠日 前后 3 天，现在已经过了 11 天')
  assert.equal(predictionExplanation.periodAction.label, '记经期')
  await tap(app, 'quickPeriod')
  assert.equal(app.navigation.at(-1).url, '/pages/period/edit/edit?startDate=2026-07-10')
  periodList.reply(listed([records.periods[1]], 'paired'))
  await tap(app, 'goBack')
  assert.equal(app.rendered(home).selectedDate, '2026-06-12')
  assert.equal(app.rendered(home).homeStatus.text, '记两次经期后就能估下次')
  await tap(app, 'openPredictionSheet')
  assert.equal(app.rendered(home).predictionExplanation.summary, '记两次经期后就能估下次')
  assert.equal(app.rendered(home).predictionExplanation.periodAction, undefined)
})

test('Jade suppresses the selected overlap in cell, summary and detail speech while keeping the forecast elsewhere', async t => {
  const records = jadeCalendar()
  records.today = '2026-07-01'
  records.periods[1].endDate = '2026-06-26'
  records.memories.push({ _id: 'dinner', date: '2026-06-26' })
  const { app, home } = await openHome(t, records)
  await tap(app, 'prevMonth')
  await tap(app, 'onDayTap', { date: '2026-06-26' })
  const data = app.rendered(home)
  const tags = wxmlOpeningTags(readSource('pages/index/index.wxml'))
  function label(name, item) {
    const tag = tags.find(tag => tag.classes[0] === name)
    return renderWxmlAttribute(tag.attrs['aria-label'], { ...data, item })
  }
  const overlap = data.days.find(day => day.date === '2026-06-26')
  const next = data.days.find(day => day.date === '2026-06-27')
  assert.equal(overlap.isPredict, false)
  assert.match(label('day-cell', overlap), /^已选中，.*经期第 26 天.*欢乐时光/)
  assert.doesNotMatch(label('day-cell', overlap), /预|可能开始/)
  assert.equal(data.selectedDaySummary, '经期 1 条 · 欢乐时光 1 条')
  assert.equal(label('day-summary'), '6月26⁠日 周五，经期 1 条 · 欢乐时光 1 条，详情与补记')
  assert.equal(next.isPredict, true)
  assert.match(label('day-cell', next), /下次可能开始的日子/)
  assert.equal(data.homeStatus.text, '这几天可能开始')

  await tap(app, 'openSelectedDay')
  const { selectedDayDetail, selectedDateSubtitle } = app.rendered(home)
  assert.equal(selectedDayDetail.periods[0].recordId, 'june')
  assert.equal(selectedDayDetail.memories[0].recordId, 'dinner')
  assert.deepEqual(selectedDayDetail.meanings, [])
  assert.match(selectedDayDetail.periods[0].ariaLabel, /编辑这次经期/)
  assert.match(selectedDayDetail.memories[0].ariaLabel, /欢乐时光/)
  for (const text of [selectedDateSubtitle, selectedDayDetail.periods[0].ariaLabel, selectedDayDetail.memories[0].ariaLabel]) {
    assert.doesNotMatch(text, /预|可能开始/)
  }
  await tap(app, 'closeDayActions')
  await app.advance(200)
  await tap(app, 'openLegendSheet')
  assert.equal(app.rendered(home).infoSheetMode, 'legend')
  assert.ok(app.rendered(home).legendItems.some(item => item.isPredict && item.title === '下次可能开始的日子'))
  await tap(app, 'closeInfoSheet')
  await app.advance(200)
  await tap(app, 'openPredictionSheet')
  assert.equal(app.rendered(home).infoSheetMode, 'prediction')
  assert.match(app.rendered(home).predictionExplanation.summary, /预计 6月29⁠日 开始，\s*前后 3 天/)
})

test('Jade opens both quick editors for June 22 from a covered May date and a future July date', async t => {
  const { app, home } = await openHome(t)
  await tap(app, 'onDayTap', { date: '2026-06-04' })
  for (const [date, moves] of [
    ['2026-05-04', ['prevMonth']], ['2026-07-04', ['nextMonth', 'nextMonth']]
  ]) {
    for (const move of moves) await tap(app, move)
    assert.equal(app.rendered(home).selectedDate, date)
    await tap(app, 'quickPeriod')
    assert.equal(app.navigation.at(-1).url, '/pages/period/edit/edit?startDate=2026-06-22')
    assert.equal(app.rendered(app.currentPage).startDate, '2026-06-22')
    assert.equal(app.rendered(app.currentPage).status, 'ongoing')
    await tap(app, 'goBack')
    assert.equal(app.rendered(home).selectedDate, date)
    await tap(app, 'quickMemory')
    assert.equal(app.navigation.at(-1).url, '/pages/memory/edit/edit?date=2026-06-22')
    assert.equal(app.rendered(app.currentPage).date, '2026-06-22')
    await tap(app, 'goBack')
    assert.equal(app.rendered(home).selectedDate, date)
  }
  assert.ok(app.cloud.calls.every(call => call.data.action === 'list'))
})

test('Jade leaves the original period open after backing out of June 22 completion from May', async t => {
  const records = jadeCalendar()
  const ongoing = { _id: 'live', startDate: '2026-06-16', endDate: '', status: 'ongoing' }
  records.periods.push(ongoing)
  const { app, home, periodList } = await openHome(t, records)
  await tap(app, 'prevMonth')
  await tap(app, 'onDayTap', { date: '2026-05-04' })
  assert.equal(app.rendered(home).homeStatus.text, '经期第 7 天 · 比预期多 2 天')
  await tap(app, 'openPredictionSheet')
  assert.match(app.rendered(home).predictionExplanation.summary, /^这次已经 7 天，比预期的 5 天多；结束了就点「记结束」/)
  await tap(app, 'closeInfoSheet')
  await app.advance(200)
  await tap(app, 'quickPeriod')
  assert.equal(app.navigation.at(-1).url, '/pages/period/edit/edit?id=live&startDate=2026-06-16&endDate=2026-06-22&status=known-end&intent=complete')
  const editor = app.rendered(app.currentPage)
  assert.equal(editor.id, ongoing._id)
  assert.equal(editor.pageTitle, '记结束')
  assert.equal(editor.status, 'known-end')
  assert.equal(editor.endDate, '2026-06-22')

  // 先看返回时的本地状态，避免下一次列表响应掩盖误结束。
  const refresh = periodList.defer()
  await tap(app, 'goBack')
  assert.equal(app.currentPage, home)
  assert.equal(app.rendered(home).selectedDate, '2026-05-04')
  assert.ok(app.cloud.calls.every(call => call.data.action === 'list'))
  assert.equal(app.rendered(home).periodQuickLabel, '经期第 7 天 · 记结束')
  await tap(app, 'jumpToToday')
  assert.deepEqual(markedDates(app, home, 'periodOpenEnd'), ['2026-06-22'])
  refresh.resolve(listed(records.periods, 'paired'))
  await app.settle()
})

test('Jade withholds the countdown and day numbers across months until both local periods sync', async t => {
  const records = jadeCalendar()
  const { app, home, periodList } = await openHome(t, records, { failPeriods: true })
  for (const record of records.periods) {
    await confirmInEditor(app, { collection: 'periods', mode: 'add', record })
    await app.flush()
    assert.equal(app.currentPage, home)
  }
  await tap(app, 'prevMonth')
  for (const date of ['2026-05-04', '2026-06-01']) {
    if (date === '2026-06-01') await tap(app, 'nextMonth')
    await tap(app, 'onDayTap', { date })
    const data = app.rendered(home)
    const cell = data.days.find(item => item.date === date)
    assert.equal(cell.isPeriod, true)
    assert.match(cell.ariaLabel, /经期记录/)
    assert.doesNotMatch(cell.ariaLabel, /经期第/)
    assert.equal(data.homeStatus.text, '经期未同步，暂不预测')
    assert.equal(data.homeStatus.countdownText, '')
    assert.doesNotMatch(data.homeStatus.ariaLabel, /还有|经期第|预计/)
    assert.deepEqual(markedDates(app, home, 'isPredict'), [])
  }
  await tap(app, 'openPredictionSheet')
  assert.equal(app.rendered(home).predictionExplanation.summary, '经期未同步，暂不预测')
  await tap(app, 'closeInfoSheet')
  await app.advance(200)
  periodList.reply(listed(records.periods, 'paired'))
  await tap(app, 'retryRefresh')
  const synced = app.rendered(home)
  assert.equal(synced.selectedDate, '2026-06-01')
  assert.match(synced.days.find(item => item.date === synced.selectedDate).ariaLabel, /经期第 1 天/)
  assert.equal(synced.homeStatus.countdownText, '距今约 7 天')
  assert.ok(markedDates(app, home, 'isPredict').includes('2026-06-29'))
})

test('Jade prefixes quick-add buttons with today on June 12, 16 and 28, routes to June 22, and drops the prefix back on today', async t => {
  const { app, home } = await openHome(t)
  const tags = wxmlOpeningTags(readSource('pages/index/index.wxml'))
  const quickAria = (handler, data) => {
    const tag = tags.find(node => node.attrs.bindtap === handler && node.classes.includes('quick-btn'))
    return renderWxmlAttribute(tag.attrs['aria-label'], data)
  }
  const initialFrames = home.setDataCalls.filter(patch => patch.days).length

  // Initial today (June 22): no '今天' prefix
  assert.equal(app.rendered(home).periodQuickLabel, '记经期')
  assert.equal(quickAria('quickPeriod', app.rendered(home)), '记经期')
  assert.equal(app.rendered(home).memoryQuickLabel, '记欢乐时光')
  assert.equal(quickAria('quickMemory', app.rendered(home)), '记欢乐时光')

  for (const date of ['2026-06-12', '2026-06-16', '2026-06-28']) {
    await tap(app, 'onDayTap', { date })
    const data = app.rendered(home)
    assert.equal(data.selectedDate, date)
    assert.equal(data.periodQuickLabel, '今天记经期', date)
    assert.equal(quickAria('quickPeriod', data), '今天记经期', date)
    assert.equal(data.memoryQuickLabel, '今天记欢乐时光', date)
    assert.equal(quickAria('quickMemory', data), '今天记欢乐时光', date)

    await tap(app, 'quickPeriod')
    assert.equal(app.navigation.at(-1).url, '/pages/period/edit/edit?startDate=2026-06-22', date)
    assert.equal(app.rendered(app.currentPage).startDate, '2026-06-22', date)
    assert.equal(app.rendered(app.currentPage).status, 'ongoing', date)
    await tap(app, 'goBack')
    assert.equal(app.rendered(home).selectedDate, date)

    await tap(app, 'quickMemory')
    assert.equal(app.navigation.at(-1).url, '/pages/memory/edit/edit?date=2026-06-22', date)
    assert.equal(app.rendered(app.currentPage).date, '2026-06-22', date)
    await tap(app, 'goBack')
    assert.equal(app.rendered(home).selectedDate, date)
  }

  // Same-month day taps do not resend the grid
  assert.equal(home.setDataCalls.filter(patch => patch.days).length, initialFrames)

  // Selecting back to June 22 drops the '今天' prefix
  await tap(app, 'onDayTap', { date: '2026-06-22' })
  assert.equal(app.rendered(home).periodQuickLabel, '记经期')
  assert.equal(quickAria('quickPeriod', app.rendered(home)), '记经期')
  assert.equal(app.rendered(home).memoryQuickLabel, '记欢乐时光')
  assert.equal(quickAria('quickMemory', app.rendered(home)), '记欢乐时光')
  assert.ok(app.cloud.calls.every(call => call.data.action === 'list'))
})

test('Jade keeps ongoing completion priority, unsynced today ARIA, covered-day attribution and earlier blank-day backfill rules', async t => {
  const records = jadeCalendar()
  const overlap = { _id: 'overlap', startDate: '2026-06-03', endDate: '2026-06-06', status: 'known-end', note: '较晚开始' }
  const ongoing = { _id: 'live', startDate: '2026-06-16', endDate: '', status: 'ongoing', note: '本次进行中' }
  records.periods.push(overlap, ongoing)
  const { app, home } = await openHome(t, records)

  // On today: ongoing quick entry has highest priority; memory has no '今天' prefix
  assert.equal(app.rendered(home).periodQuickLabel, '经期第 7 天 · 记结束')
  assert.equal(app.rendered(home).periodQuickAriaLabel, '经期第 7 天 · 记结束')
  assert.equal(app.rendered(home).memoryQuickLabel, '记欢乐时光')

  // On another day (June 12): ongoing label stays unchanged, ARIA clarifies today, memory adds '今天'
  await tap(app, 'onDayTap', { date: '2026-06-12' })
  assert.equal(app.rendered(home).periodQuickLabel, '经期第 7 天 · 记结束')
  assert.equal(app.rendered(home).periodQuickAriaLabel, '今天，经期第 7 天 · 记结束')
  assert.equal(app.rendered(home).memoryQuickLabel, '今天记欢乐时光')
  assert.equal(app.rendered(home).memoryQuickAriaLabel, '今天记欢乐时光')

  // Quick end opens original ongoing record with today preselected; backing out writes nothing
  await tap(app, 'quickPeriod')
  assert.equal(app.navigation.at(-1).url, '/pages/period/edit/edit?id=live&startDate=2026-06-16&endDate=2026-06-22&status=known-end&note=%E6%9C%AC%E6%AC%A1%E8%BF%9B%E8%A1%8C%E4%B8%AD&intent=complete')
  assert.equal(app.rendered(app.currentPage).id, 'live')
  assert.equal(app.rendered(app.currentPage).note, '本次进行中')
  assert.equal(app.rendered(app.currentPage).status, 'known-end')
  assert.equal(app.rendered(app.currentPage).endDate, '2026-06-22')
  await tap(app, 'goBack')
  assert.ok(app.cloud.calls.every(call => call.data.action === 'list'))
  assert.equal(app.rendered(home).periodQuickLabel, '经期第 7 天 · 记结束')

  // Earlier uncovered historical day (June 10 < ongoing start June 16) backfills as known-end with blank endDate
  await tap(app, 'onDayTap', { date: '2026-06-10' })
  await tap(app, 'openSelectedDay')
  const blankRev = app.rendered(home).selectedDayDetail.revision
  assert.deepEqual(app.rendered(home).selectedDayDetail.actions.map(item => item.label), ['补记经期', '补记欢乐时光'])
  await tap(app, 'onDayActionTap', { action: 'period', revision: blankRev })
  assert.equal(app.navigation.at(-1).url, '/pages/period/edit/edit?startDate=2026-06-10')
  assert.equal(app.rendered(app.currentPage).isEdit, false)
  assert.equal(app.rendered(app.currentPage).startDate, '2026-06-10')
  assert.equal(app.rendered(app.currentPage).status, 'known-end')
  assert.equal(app.rendered(app.currentPage).endDate, '')
  await tap(app, 'goBack')
  await app.advance(200)

  // Covered day (June 4 covered by june & overlap) edits by attribution (latest start 'overlap') and lists each record
  await tap(app, 'onDayTap', { date: '2026-06-04' })
  await tap(app, 'openSelectedDay')
  const coveredDetail = app.rendered(home).selectedDayDetail
  assert.equal(coveredDetail.periodAction.url, '/pages/period/edit/edit?id=overlap&startDate=2026-06-03&endDate=2026-06-06&status=known-end&note=%E8%BE%83%E6%99%9A%E5%BC%80%E5%A7%8B')
  assert.deepEqual(coveredDetail.periods.map(row => row.recordId), ['june', 'overlap'])
  await tap(app, 'onDayRecordTap', { kind: 'period', id: 'overlap', revision: coveredDetail.revision })
  assert.equal(app.rendered(app.currentPage).id, 'overlap')
  assert.equal(app.rendered(app.currentPage).note, '较晚开始')
  await tap(app, 'goBack')
  await app.advance(200)

  // Unsynced periods without local ongoing: label stays '记经期' even on another day, ARIA specifies today
  const unsynced = await openHome(t, jadeCalendar(), { failPeriods: true })
  assert.equal(unsynced.app.rendered(unsynced.home).periodQuickLabel, '记经期')
  assert.equal(unsynced.app.rendered(unsynced.home).periodQuickAriaLabel, '今天，记经期')
  assert.equal(unsynced.app.rendered(unsynced.home).memoryQuickLabel, '记欢乐时光')
  await tap(unsynced.app, 'onDayTap', { date: '2026-06-12' })
  assert.equal(unsynced.app.rendered(unsynced.home).periodQuickLabel, '记经期')
  assert.equal(unsynced.app.rendered(unsynced.home).periodQuickAriaLabel, '今天，记经期')
  assert.equal(unsynced.app.rendered(unsynced.home).memoryQuickLabel, '今天记欢乐时光')
  assert.equal(unsynced.app.rendered(unsynced.home).memoryQuickAriaLabel, '今天记欢乐时光')
  assert.doesNotMatch(JSON.stringify(unsynced.app.rendered(unsynced.home)), /经期第\s*\d+\s*天/)
})

test('Jade keeps today, cells and quick targets consistent across midnight with failed refresh, preserves browse position, and blocks stale room taps', async t => {
  // 1. Cross-midnight + refresh failure while actively browsing June 22 (becomes yesterday after midnight)
  const example = jadeCalendar()
  const app = createMiniProgram({ now: '2026-06-22T23:59:30', storage: { roomCode: 'ROOM01' } })
  t.after(() => app.teardown())
  const periodList = app.cloud.when({ name: 'dataOp', data: { action: 'list', collection: 'periods' } }).reply(listed(example.periods, 'paired'))
  const memoryList = app.cloud.when({ name: 'dataOp', data: { action: 'list', collection: 'memories' } }).reply(listed(example.memories, 'paired'))
  const home = app.launch('/pages/index/index')
  await app.settle()

  // Explicitly select June 22 so browsing position is active rather than auto-following today
  await tap(app, 'onDayTap', { date: '2026-06-22' })
  assert.equal(app.rendered(home).periodQuickLabel, '记经期')
  assert.equal(app.rendered(home).memoryQuickLabel, '记欢乐时光')

  app.hide()
  await app.advance(60 * 1000)
  periodList.reject(new Error('network down'))
  memoryList.reject(new Error('network down'))
  app.show()
  await app.settle()

  const afterMidnight = app.rendered(home)
  assert.equal(afterMidnight.refreshRetryVisible, true)
  assert.equal(afterMidnight.selectedDate, '2026-06-22', 'actively browsed date survives midnight + refresh failure')
  assert.deepEqual(markedDates(app, home, 'isToday'), ['2026-06-23'])
  assert.equal(afterMidnight.showBackToToday, true)
  assert.equal(afterMidnight.periodQuickLabel, '今天记经期')
  assert.equal(afterMidnight.periodQuickAriaLabel, '今天记经期')
  assert.equal(afterMidnight.memoryQuickLabel, '今天记欢乐时光')
  assert.equal(afterMidnight.memoryQuickAriaLabel, '今天记欢乐时光')

  await tap(app, 'quickPeriod')
  assert.equal(app.navigation.at(-1).url, '/pages/period/edit/edit?startDate=2026-06-23')
  await tap(app, 'goBack')
  assert.equal(app.rendered(home).selectedDate, '2026-06-22')
  await tap(app, 'quickMemory')
  assert.equal(app.navigation.at(-1).url, '/pages/memory/edit/edit?date=2026-06-23')
  await tap(app, 'goBack')
  assert.equal(app.rendered(home).selectedDate, '2026-06-22')

  // Stale old-room events after room switch never navigate
  const navBeforeSwitch = app.navigation.length
  app.wx.setStorageSync('roomCode', 'ROOM02')
  await tap(app, 'quickPeriod')
  await tap(app, 'quickMemory')
  assert.equal(app.navigation.length, navBeforeSwitch, 'stale old-room quick taps must not navigate')
  assert.equal(app.currentPage, home)

  // 2. Cross-midnight + unsynced local ongoing + refresh failure: never infers day count, updates end target to new today
  const unsyncedApp = createMiniProgram({ now: '2026-06-22T23:59:30', storage: { roomCode: 'ROOM01' } })
  t.after(() => unsyncedApp.teardown())
  unsyncedApp.cloud.when({ name: 'dataOp', data: { action: 'list', collection: 'periods' } }).reject(new Error('network down'))
  unsyncedApp.cloud.when({ name: 'dataOp', data: { action: 'list', collection: 'memories' } }).reply(listed(example.memories, 'paired'))
  const unsyncedHome = unsyncedApp.launch('/pages/index/index')
  await unsyncedApp.settle()
  const localOngoing = { _id: 'local-live', startDate: '2026-06-20', endDate: '', status: 'ongoing' }
  await confirmInEditor(unsyncedApp, { collection: 'periods', mode: 'add', record: localOngoing })
  await unsyncedApp.flush()
  await tap(unsyncedApp, 'onDayTap', { date: '2026-06-12' })

  unsyncedApp.hide()
  await unsyncedApp.advance(60 * 1000)
  unsyncedApp.show()
  await unsyncedApp.settle()

  const unsyncedAfter = unsyncedApp.rendered(unsyncedHome)
  assert.equal(unsyncedAfter.selectedDate, '2026-06-12')
  assert.deepEqual(markedDates(unsyncedApp, unsyncedHome, 'isToday'), ['2026-06-23'])
  assert.deepEqual(markedDates(unsyncedApp, unsyncedHome, 'periodOpenEnd'), ['2026-06-23'])
  assert.equal(unsyncedAfter.periodQuickLabel, '记结束')
  assert.equal(unsyncedAfter.periodQuickAriaLabel, '今天，记结束')
  assert.equal(unsyncedAfter.memoryQuickLabel, '今天记欢乐时光')
  assert.doesNotMatch(JSON.stringify(unsyncedAfter), /经期第\s*\d+\s*天/)
  await tap(unsyncedApp, 'quickPeriod')
  assert.equal(unsyncedApp.navigation.at(-1).url, '/pages/period/edit/edit?id=local-live&startDate=2026-06-20&endDate=2026-06-23&status=known-end&intent=complete')
})
