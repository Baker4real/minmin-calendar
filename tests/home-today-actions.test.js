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
    assert.equal(homeStatus.countdownText, '还有 7 天')
    assert.equal(homeStatus.ariaLabel, '预计 6月29⁠日 开始，还有 7 天，点按查看预测说明')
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
  assert.equal(synced.homeStatus.countdownText, '还有 7 天')
  assert.ok(markedDates(app, home, 'isPredict').includes('2026-06-29'))
})
