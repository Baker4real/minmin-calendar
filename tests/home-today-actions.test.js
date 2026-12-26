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
  assert.deepEqual(app.rendered(home).selectedDayDetail.actions.map(item => item.label), ['补记经期', '快速记一次', '补记欢乐时光'])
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

test('day sheet exposes quick-memory on today and past empty/detail panels, keeps future read-only, and keeps bottom & record-tab entries navigating to the editor', async t => {
  const records = jadeCalendar()
  const { app, home } = await openHome(t, records)

  // Today (June 22) empty day panel: actions mode includes 快速记一次 alongside 记经期 and 记欢乐时光
  await tap(app, 'openSelectedDay')
  assert.equal(app.rendered(home).daySheetMode, 'actions')
  assert.deepEqual(app.rendered(home).selectedDayDetail.actions, [
    { key: 'period', label: '记经期' },
    { key: 'quick-memory', label: '快速记一次' },
    { key: 'memory', label: '记欢乐时光' }
  ])
  await tap(app, 'closeDayActions')
  await app.advance(200)

  // Past empty day panel (June 16): actions mode includes 快速记一次 alongside 补记经期 and 补记欢乐时光
  await tap(app, 'onDayTap', { date: '2026-06-16' })
  await tap(app, 'openSelectedDay')
  assert.equal(app.rendered(home).daySheetMode, 'actions')
  assert.deepEqual(app.rendered(home).selectedDayDetail.actions, [
    { key: 'period', label: '补记经期' },
    { key: 'quick-memory', label: '快速记一次' },
    { key: 'memory', label: '补记欢乐时光' }
  ])
  await tap(app, 'closeDayActions')
  await app.advance(200)

  // Past detail panel with memories only (June 12): detail mode keeps 快速记一次 alongside 补记经期 & 补记欢乐时光
  await tap(app, 'onDayTap', { date: '2026-06-12' })
  await tap(app, 'openSelectedDay')
  assert.equal(app.rendered(home).daySheetMode, 'detail')
  assert.deepEqual(app.rendered(home).selectedDayDetail.actions, [
    { key: 'period', label: '补记经期' },
    { key: 'quick-memory', label: '快速记一次' },
    { key: 'memory', label: '补记欢乐时光' }
  ])
  assert.deepEqual(app.rendered(home).selectedDayDetail.memories.map(item => item.sequenceLabel), [
    '第 1\u00a0次',
    '第 2\u00a0次'
  ])
  await tap(app, 'closeDayActions')
  await app.advance(200)

  // Past detail panel covered by period (June 3): suppresses period, keeps 快速记一次 + 补记欢乐时光
  await tap(app, 'onDayTap', { date: '2026-06-03' })
  await tap(app, 'openSelectedDay')
  assert.equal(app.rendered(home).daySheetMode, 'detail')
  assert.deepEqual(app.rendered(home).selectedDayDetail.actions, [
    { key: 'quick-memory', label: '快速记一次' },
    { key: 'memory', label: '补记欢乐时光' }
  ])
  await tap(app, 'closeDayActions')
  await app.advance(200)

  // Future day panel (June 28): notice only, zero actions, tapping quick-memory writes nothing
  await tap(app, 'onDayTap', { date: '2026-06-28' })
  await tap(app, 'openSelectedDay')
  assert.deepEqual(app.rendered(home).selectedDayDetail.actions, [])
  assert.equal(app.rendered(home).selectedDayDetail.futureNotice.title, '未来日期不能新增记录')
  const writesBeforeFuture = app.cloud.calls.filter(call => call.data?.action !== 'list').length
  await tap(app, 'onDayActionTap', { action: 'quick-memory', revision: app.rendered(home).selectedDayDetail.revision })
  assert.equal(app.cloud.calls.filter(call => call.data?.action !== 'list').length, writesBeforeFuture)
  await tap(app, 'closeDayActions')
  await app.advance(200)

  // Today detail panel (after adding a memory on today): shows 快速记一次 alongside 记经期 & 记欢乐时光
  app.cloud.when({ name: 'dataOp', data: { action: 'add', collection: 'memories' } }).replyOnce({
    code: 0,
    id: 'today-m1',
    record: { _id: 'today-m1', date: '2026-06-22', note: '', createdByMe: true }
  })
  await tap(app, 'jumpToToday')
  await tap(app, 'openSelectedDay')
  await tap(app, 'onDayActionTap', { action: 'quick-memory', revision: app.rendered(home).selectedDayDetail.revision })
  assert.equal(app.rendered(home).daySheetMode, 'detail')
  assert.deepEqual(app.rendered(home).selectedDayDetail.actions, [
    { key: 'period', label: '记经期' },
    { key: 'quick-memory', label: '快速记一次' },
    { key: 'memory', label: '记欢乐时光' }
  ])
  await tap(app, 'closeDayActions')
  await app.advance(200)

  // Home bottom quickMemory and Record tab addMemory still navigate to the editor without direct cloud writes
  const writesBeforeEntries = app.cloud.calls.filter(call => call.data?.action !== 'list').length
  await tap(app, 'quickMemory')
  assert.equal(app.navigation.at(-1).url, '/pages/memory/edit/edit?date=2026-06-22')
  assert.equal(app.currentPage.route, 'pages/memory/edit/edit')
  await tap(app, 'goBack')
  app.wx.switchTab({ url: '/pages/period/period' })
  await app.settle()
  const recordTab = app.currentPage
  await app.dispatch(recordTab, 'selectSegment', { currentTarget: { dataset: { segment: 'memory' } } })
  await app.settle()
  await app.dispatch(recordTab, 'addMemory')
  await app.settle()
  assert.equal(app.navigation.at(-1).url, '/pages/memory/edit/edit?date=2026-06-22')
  assert.equal(app.currentPage.route, 'pages/memory/edit/edit')
  assert.equal(app.cloud.calls.filter(call => call.data?.action !== 'list').length, writesBeforeEntries)
})

test('quick-memory writes in-place on empty and occupied days with busy lock, sequence recomputation, 未写正文, toast, haptic and heart feedback', async t => {
  const records = jadeCalendar()
  const { app, home } = await openHome(t, records)
  const addRoute = app.cloud.when({ name: 'dataOp', data: { action: 'add', collection: 'memories' } })
  const addCalls = () => app.cloud.calls.filter(call => call.name === 'dataOp' && call.data.action === 'add')
  const actionTag = wxmlOpeningTags(readSource('pages/index/index.wxml')).find(tag => tag.attrs.bindtap === 'onDayActionTap')
  assert.ok(actionTag, 'expected .sheet-action template node')

  // 1. Empty historical day (2026-06-16): rapid taps issue one cloud add and lock mutually exclusive actions
  await tap(app, 'onDayTap', { date: '2026-06-16' })
  await tap(app, 'openSelectedDay')
  assert.equal(app.rendered(home).daySheetMode, 'actions')
  const rev1 = app.rendered(home).selectedDayDetail.revision
  const firstAdd = addRoute.defer()
  const firstPending = app.dispatch(home, 'onDayActionTap', { currentTarget: { dataset: { action: 'quick-memory', revision: rev1 } } })
  await app.settle()

  assert.equal(app.rendered(home).dayActionBusy, true)
  const busyScope = { ...app.rendered(home), item: app.rendered(home).selectedDayDetail.actions[1] }
  assert.equal(renderWxmlAttribute(actionTag.attrs['aria-disabled'], busyScope), 'true')
  assert.match(renderWxmlAttribute(actionTag.attrs.class, busyScope), /\bdisabled\b/)

  // Rapid taps on quick-memory, memory, and period are ignored while in flight
  const navBefore = app.navigation.length
  await tap(app, 'onDayActionTap', { action: 'quick-memory', revision: rev1 })
  await tap(app, 'onDayActionTap', { action: 'memory', revision: rev1 })
  await tap(app, 'onDayActionTap', { action: 'period', revision: rev1 })
  assert.equal(addCalls().length, 1, 'rapid taps produce only one cloud add')
  assert.deepEqual(addCalls()[0].data, {
    action: 'add',
    collection: 'memories',
    data: { date: '2026-06-16', note: '' },
    id: '',
    roomCode: 'ROOM01'
  })
  assert.equal(app.navigation.length, navBefore, 'mutually exclusive editor actions stay blocked while busy')

  firstAdd.resolve({
    code: 0,
    id: 'quick-1',
    record: { _id: 'quick-1', date: '2026-06-16', note: '', createdByMe: true }
  })
  await firstPending
  await app.settle()

  const afterFirst = app.rendered(home)
  assert.equal(afterFirst.dayActionBusy, false)
  assert.equal(afterFirst.dayActionsVisible, true, 'stays inside the day panel')
  assert.equal(afterFirst.dayActionsPhase, 'open')
  assert.equal(afterFirst.daySheetMode, 'detail', 'empty day transitions in-place to detail mode')
  assert.equal(afterFirst.dayDetailFade, true)
  assert.equal(app.navigation.filter(item => item.method === 'navigateBack').length, 0, 'never navigates back')
  assert.equal(afterFirst.selectedDayDetail.memories.length, 1)
  assert.equal(afterFirst.selectedDayDetail.memories[0].recordId, 'quick-1')
  assert.equal(afterFirst.selectedDayDetail.memories[0].note, '未写正文')
  assert.equal(afterFirst.selectedDayDetail.memories[0].isEmptyNote, true)
  assert.equal(afterFirst.selectedDayDetail.memories[0].sequenceLabel, undefined)
  assert.equal(afterFirst.selectedDayDetail.memories[0].authorLabel, '我记的')
  assert.equal(afterFirst.days.find(day => day.date === '2026-06-16').isMemory, true)
  assert.equal(afterFirst.days.find(day => day.date === '2026-06-16').memoryCountLabel, '')
  assert.equal(afterFirst.recordFeedback['2026-06-16'], 'memory')
  assert.deepEqual(app.wx.toasts.at(-1), { title: '已存进你们的欢乐时光', icon: 'none' })
  assert.deepEqual(app.platformCalls.vibrateShort, [{ type: 'light' }])

  // 2. Occupied day (second quick-add on 2026-06-16): blocks row edit taps while busy, promotes to 第 1 次 → 第 2 次
  const rev2 = afterFirst.selectedDayDetail.revision
  const secondAdd = addRoute.defer()
  const secondPending = app.dispatch(home, 'onDayActionTap', { currentTarget: { dataset: { action: 'quick-memory', revision: rev2 } } })
  await app.settle()
  assert.equal(app.rendered(home).dayActionBusy, true)
  await tap(app, 'onDayRecordTap', { kind: 'memory', id: 'quick-1', revision: rev2 })
  await tap(app, 'onDayActionTap', { action: 'quick-memory', revision: rev2 })
  assert.equal(app.navigation.length, navBefore, 'row edit taps are ignored while quick-add is in flight')
  assert.equal(addCalls().length, 2)

  secondAdd.resolve({
    code: 0,
    id: 'quick-2',
    record: { _id: 'quick-2', date: '2026-06-16', note: '', createdByMe: true }
  })
  await secondPending
  await app.settle()

  const afterSecond = app.rendered(home)
  assert.equal(afterSecond.dayActionBusy, false)
  assert.equal(afterSecond.daySheetMode, 'detail')
  assert.deepEqual(afterSecond.selectedDayDetail.memories.map(row => ({
    id: row.recordId,
    seq: row.sequenceLabel,
    note: row.note,
    empty: row.isEmptyNote
  })), [
    { id: 'quick-1', seq: '第 1\u00a0次', note: '未写正文', empty: true },
    { id: 'quick-2', seq: '第 2\u00a0次', note: '未写正文', empty: true }
  ])
  assert.equal(afterSecond.days.find(day => day.date === '2026-06-16').memoryCountLabel, '2')
  assert.equal(afterSecond.recordFeedback['2026-06-16'], 'memory')
  assert.equal(app.wx.toasts.length, 2)
  assert.deepEqual(app.wx.toasts.at(-1), { title: '已存进你们的欢乐时光', icon: 'none' })
  assert.equal(app.platformCalls.vibrateShort.length, 2)
})

test('quick-memory reconciles timeouts on synced memories via knownIds snapshot, never guesses when unsynced, and drops stale results on room switch or access loss', async t => {
  // 1. Synced memories + timeout -> unique new identity confirms success, missing identity reports save-not-applied & permits retry
  const syncedRecords = jadeCalendar()
  syncedRecords.memories.push({ _id: 'known-blank', date: '2026-06-16', note: '', createdByMe: true })
  const { app: syncedApp, home: syncedHome } = await openHome(t, syncedRecords)
  await tap(syncedApp, 'onDayTap', { date: '2026-06-16' })
  await tap(syncedApp, 'openSelectedDay')

  // 1a. Timeout when server did NOT save (only known-blank exists) -> save-not-applied modal, zero fabricated record, retryable
  const notAppliedAdd = syncedApp.cloud.when({ name: 'dataOp', data: { action: 'add', collection: 'memories' } }).defer()
  const notAppliedList = syncedApp.cloud.when({ name: 'dataOp', data: { action: 'list', collection: 'memories' } }).defer()
  const revA = syncedApp.rendered(syncedHome).selectedDayDetail.revision
  const attemptA = syncedApp.dispatch(syncedHome, 'onDayActionTap', { currentTarget: { dataset: { action: 'quick-memory', revision: revA } } })
  await syncedApp.advance(15000)
  assert.equal(syncedApp.rendered(syncedHome).dayActionBusy, true)
  notAppliedList.resolve(listed(syncedRecords.memories, 'paired'))
  await syncedApp.settle()
  assert.equal(syncedApp.wx.toasts.length, 0)
  assert.equal(syncedApp.platformCalls.vibrateShort, undefined)
  assert.equal(syncedApp.wx.modals.at(-1).title, '保存失败')
  assert.equal(syncedApp.wx.modals.at(-1).content, '没有保存成功，请重试')
  syncedApp.respond('showModal', syncedApp.wx.modals.length - 1, { confirm: true })
  await attemptA
  await syncedApp.settle()
  assert.equal(syncedApp.rendered(syncedHome).dayActionBusy, false)
  assert.deepEqual(syncedApp.rendered(syncedHome).selectedDayDetail.memories.map(r => r.recordId), ['known-blank'])
  notAppliedAdd.resolve({ code: 0, id: 'ignored-late', record: { _id: 'ignored-late', date: '2026-06-16', note: '', createdByMe: true } })
  await syncedApp.settle()

  // 1b. Timeout when server DID save unique new identity -> read-back confirms success, appends 第 2 次
  const confirmedAdd = syncedApp.cloud.when({ name: 'dataOp', data: { action: 'add', collection: 'memories' } }).defer()
  const confirmedList = syncedApp.cloud.when({ name: 'dataOp', data: { action: 'list', collection: 'memories' } }).defer()
  const revB = syncedApp.rendered(syncedHome).selectedDayDetail.revision
  const attemptB = syncedApp.dispatch(syncedHome, 'onDayActionTap', { currentTarget: { dataset: { action: 'quick-memory', revision: revB } } })
  await syncedApp.advance(15000)
  const confirmedRecord = { _id: 'reconciled-2', date: '2026-06-16', note: '', createdByMe: true }
  confirmedList.resolve(listed([...syncedRecords.memories, confirmedRecord], 'paired'))
  await attemptB
  await syncedApp.settle()
  assert.equal(syncedApp.rendered(syncedHome).dayActionBusy, false)
  assert.deepEqual(syncedApp.rendered(syncedHome).selectedDayDetail.memories.map(r => [r.recordId, r.sequenceLabel]), [
    ['known-blank', '第 1\u00a0次'],
    ['reconciled-2', '第 2\u00a0次']
  ])
  assert.equal(syncedApp.wx.toasts.at(-1).title, '已保存')
  assert.equal(syncedApp.wx.toasts.at(-1).icon, 'none')
  assert.deepEqual(syncedApp.platformCalls.vibrateShort, [{ type: 'light' }])
  assert.equal(syncedApp.rendered(syncedHome).recordFeedback['2026-06-16'], 'memory')
  confirmedAdd.resolve({ code: 0, id: 'reconciled-2', record: confirmedRecord })
  await syncedApp.settle()
  syncedApp.teardown()

  // 2. Unsynced memories (periods loaded, memories list failed) + timeout -> NEVER guesses success even when read-back returns a matching record
  const partialRecords = jadeCalendar()
  const partialApp = createMiniProgram({ now: partialRecords.today + 'T12:00:00', storage: { roomCode: 'ROOM01' } })
  t.after(() => partialApp.teardown())
  partialApp.cloud.when({ name: 'dataOp', data: { action: 'list', collection: 'periods' } }).reply(listed(partialRecords.periods, 'paired'))
  const partialMemList = partialApp.cloud.when({ name: 'dataOp', data: { action: 'list', collection: 'memories' } }).reject(new Error('memories offline'))
  const partialHome = partialApp.launch('/pages/index/index')
  await partialApp.settle()

  await tap(partialApp, 'onDayTap', { date: '2026-06-16' })
  await tap(partialApp, 'openSelectedDay')
  assert.equal(partialApp.rendered(partialHome).daySheetMode, 'actions')
  partialApp.cloud.when({ name: 'dataOp', data: { action: 'add', collection: 'memories' } }).reject(new Error('request:fail timeout'))
  // Even if read-back returns a matching blank record on that date, memories was unsynced so it cannot guess whether this record is historical
  partialMemList.replyOnce(listed([{ _id: 'maybe-old', date: '2026-06-16', note: '', createdByMe: true }], 'paired'))
  const partialRev = partialApp.rendered(partialHome).selectedDayDetail.revision
  const partialPending = partialApp.dispatch(partialHome, 'onDayActionTap', { currentTarget: { dataset: { action: 'quick-memory', revision: partialRev } } })
  await partialApp.settle()
  assert.deepEqual(partialApp.wx.toasts, [])
  assert.equal(partialApp.platformCalls.vibrateShort, undefined)
  assert.equal(partialApp.wx.modals.at(-1).title, '保存失败')
  assert.equal(partialApp.wx.modals.at(-1).content, '还不确定有没有存上。回到列表刷新看看，已经有了就不用再记')
  partialApp.respond('showModal', partialApp.wx.modals.length - 1, { confirm: true })
  await partialPending
  await partialApp.settle()
  assert.equal(partialApp.rendered(partialHome).dayActionBusy, false)
  assert.equal(partialApp.rendered(partialHome).daySheetMode, 'actions', 'must not fabricate a local record')
  assert.equal(partialApp.rendered(partialHome).days.find(d => d.date === '2026-06-16').isMemory, false)

  // Retry succeeds cleanly once network recovers
  partialApp.cloud.when({ name: 'dataOp', data: { action: 'add', collection: 'memories' } }).replyOnce({
    code: 0,
    id: 'retry-ok',
    record: { _id: 'retry-ok', date: '2026-06-16', note: '', createdByMe: true }
  })
  await tap(partialApp, 'onDayActionTap', { action: 'quick-memory', revision: partialApp.rendered(partialHome).selectedDayDetail.revision })
  assert.equal(partialApp.rendered(partialHome).daySheetMode, 'detail')
  assert.deepEqual(partialApp.rendered(partialHome).selectedDayDetail.memories.map(r => r.recordId), ['retry-ok'])
  partialApp.teardown()

  // 3. Room switch mid-write drops stale result, never mutates new room, closes panel and clears private plaintext
  const switchRecords = jadeCalendar()
  switchRecords.memories = [{ _id: 'secret-a', date: '2026-06-12', note: '甲房私密正文', createdByMe: true }]
  const { app: switchApp, home: switchHome } = await openHome(t, switchRecords)
  await tap(switchApp, 'onDayTap', { date: '2026-06-12' })
  await tap(switchApp, 'openSelectedDay')
  assert.match(JSON.stringify(switchApp.rendered(switchHome)), /甲房私密正文/)
  const staleAdd = switchApp.cloud.when({ name: 'dataOp', data: { action: 'add', collection: 'memories' } }).defer()
  const switchPending = switchApp.dispatch(switchHome, 'onDayActionTap', {
    currentTarget: { dataset: { action: 'quick-memory', revision: switchApp.rendered(switchHome).selectedDayDetail.revision } }
  })
  await switchApp.settle()
  assert.equal(switchApp.rendered(switchHome).dayActionBusy, true)

  switchApp.wx.setStorageSync('roomCode', 'ROOM02')
  staleAdd.resolve({
    code: 0,
    id: 'stale-room-a',
    record: { _id: 'stale-room-a', date: '2026-06-12', note: '', createdByMe: true }
  })
  await switchPending
  await switchApp.settle()

  const afterSwitch = switchApp.rendered(switchHome)
  assert.equal(afterSwitch.dayActionsMounted, false, 'room switch dismisses day panel')
  assert.equal(afterSwitch.selectedDayDetail, null, 'room switch clears private detail')
  assert.equal(afterSwitch.dayActionBusy, false)
  assert.doesNotMatch(JSON.stringify(afterSwitch), /甲房私密正文/, 'no old-room plaintext survives on Home')
  assert.deepEqual(switchApp.wx.toasts, [], 'superseded write shows no toast')
  assert.deepEqual(switchApp.wx.modals, [], 'superseded write shows no modal')
  assert.equal(switchApp.platformCalls.vibrateShort, undefined)
  assert.equal(afterSwitch.days.find(d => d.date === '2026-06-12').isMemory, false, 'stale add does not enter new room')
  switchApp.teardown()

  // 4. Server access loss (ROOM_ACCESS_DENIED -> getMyRoom null) mid-write closes panel, wipes plaintext and prompts rebind
  const lostRecords = jadeCalendar()
  lostRecords.memories = [{ _id: 'secret-lost', date: '2026-06-12', note: '失权前私密正文', createdByMe: true }]
  const { app: lostApp, home: lostHome } = await openHome(t, lostRecords)
  await tap(lostApp, 'onDayTap', { date: '2026-06-12' })
  await tap(lostApp, 'openSelectedDay')
  assert.match(JSON.stringify(lostApp.rendered(lostHome)), /失权前私密正文/)
  lostApp.cloud.when({ name: 'dataOp', data: { action: 'add', collection: 'memories' } })
    .reply({ code: -1, errorCode: 'ROOM_ACCESS_DENIED', msg: '无权访问该房间' })
  lostApp.cloud.when('getMyRoom').reply({ code: 0, room: null })
  const lostPending = lostApp.dispatch(lostHome, 'onDayActionTap', {
    currentTarget: { dataset: { action: 'quick-memory', revision: lostApp.rendered(lostHome).selectedDayDetail.revision } }
  })
  await lostApp.settle()
  assert.equal(lostApp.rendered(lostHome).dayActionsMounted, false, 'access loss immediately closes day panel')
  assert.equal(lostApp.rendered(lostHome).selectedDayDetail, null, 'access loss immediately wipes private detail')
  assert.doesNotMatch(JSON.stringify(lostApp.rendered(lostHome)), /失权前私密正文/)
  assert.equal(lostApp.wx.modals.at(-1).title, '已不在这个房间')
  assert.equal(lostApp.wx.modals.at(-1).confirmText, '去绑定')
  lostApp.respond('showModal', lostApp.wx.modals.length - 1, { confirm: false })
  await lostPending
  await lostApp.settle()
  assert.equal(lostApp.rendered(lostHome).dayActionBusy, false)
  assert.deepEqual(lostApp.wx.toasts, [])
  lostApp.teardown()

  // 5. Synced read-back failure keeps unconfirmed prompt & permits retry; direct quickAddMemory rejects future/invalid dates
  const failRefetchRecords = jadeCalendar()
  const { app: failRefetchApp, home: failRefetchHome } = await openHome(t, failRefetchRecords)
  const recordCommands = require('../utils/recordCommands')
  for (const badDate of ['', '2026-02-31', '2026-06-28']) {
    const busyEvents = []
    const invalid = await recordCommands.quickAddMemory({
      date: badDate,
      onBusyChange: state => busyEvents.push(state)
    })
    assert.equal(invalid.kind, 'validation', `invalid date "${badDate}" rejected`)
    assert.ok(invalid.fieldErrors.date)
    assert.deepEqual(busyEvents, [], 'rejected date never toggles busy lock')
  }

  await tap(failRefetchApp, 'onDayTap', { date: '2026-06-16' })
  await tap(failRefetchApp, 'openSelectedDay')
  failRefetchApp.cloud.when({ name: 'dataOp', data: { action: 'add', collection: 'memories' } }).reject(new Error('network timeout'))
  failRefetchApp.cloud.when({ name: 'dataOp', data: { action: 'list', collection: 'memories' } }).reject(new Error('list timeout'))
  const failPending = failRefetchApp.dispatch(failRefetchHome, 'onDayActionTap', {
    currentTarget: { dataset: { action: 'quick-memory', revision: failRefetchApp.rendered(failRefetchHome).selectedDayDetail.revision } }
  })
  await failRefetchApp.settle()
  assert.equal(failRefetchApp.wx.modals.at(-1).title, '保存失败')
  assert.equal(failRefetchApp.wx.modals.at(-1).content, '还不确定有没有存上。回到列表刷新看看，已经有了就不用再记')
  failRefetchApp.respond('showModal', failRefetchApp.wx.modals.length - 1, { confirm: true })
  await failPending
  await failRefetchApp.settle()
  assert.equal(failRefetchApp.rendered(failRefetchHome).dayActionBusy, false)
  assert.equal(failRefetchApp.rendered(failRefetchHome).daySheetMode, 'actions')
})
