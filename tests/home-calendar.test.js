const assert = require('node:assert/strict')
const path = require('node:path')
const test = require('node:test')
const { readRaw, readSource } = require('./sourceFiles')
const { createMiniProgram } = require('./helpers/miniProgram')
const jadeCalendar = require('./fixtures/jade-calendar.cjs')
const { confirmInEditor, listed, roomLookups } = require('./helpers/recordPages')
const { evaluateWxmlExpression, renderWxmlAttribute, renderWxmlClasses, wxmlOpeningTags } = require('./wxmlTemplate')
const { renderDialSilkImage } = require('../pages/index/dateDial')

const wxml = readSource(path.join(__dirname, '../pages/index/index.wxml'), 'utf8')
const tags = wxmlOpeningTags(wxml)
const success = data => ({ code: 0, data })
const period = (id, startDate, endDate = startDate, status = 'known-end') => ({ _id: id, startDate, endDate, status })
const memory = (id, date, note = '') => ({ _id: id, date, note })
function listRoute(app, collection) {
  return app.cloud.when({ name: 'dataOp', data: { action: 'list', collection } })
}
function homeApp(t, { periods = [], memories = [], roomStatus = 'waiting', ...options } = {}) {
  const app = createMiniProgram({ storage: { roomCode: 'ROOM01' }, ...options })
  t.after(() => app.teardown())
  listRoute(app, 'periods').reply(listed(periods, roomStatus))
  listRoute(app, 'memories').reply(listed(memories, roomStatus))
  return app
}
const calendarFrames = page => page.setDataCalls.filter(patch => 'days' in patch).length
async function launch(app) {
  const home = app.launch('/pages/index/index')
  await app.settle()
  app.commit(home)
  await app.settle()
  app.commit(home)
  return home
}
function event(dataset = {}) { return { currentTarget: { dataset } } }
async function tap(app, home, handler, dataset) {
  app.dispatch(home, handler, event(dataset))
  await app.settle()
  app.commit(home)
}
function tagWith(className) {
  const tag = tags.find(tag => (tag.attrs.class || '').replace(/\{\{[\s\S]*?\}\}/g, '').split(/\s+/).includes(className))
  assert.ok(tag, `expected .${className} in WXML`)
  return tag
}
function attr(className, name, data) { return renderWxmlAttribute(tagWith(className).attrs[name], data) }
function text(className, data) {
  const match = [...wxml.matchAll(/<text\b[^>]*class="([^"]*)"[^>]*>([\s\S]*?)<\/text>/g)]
    .find(candidate => candidate[1].split(/\s+/).includes(className))
  assert.ok(match, `expected .${className} text in WXML`)
  return renderWxmlAttribute(match[2], data)
}
function classes(className, data) {
  // An unset optional WXML flag renders as false on the platform.
  return renderWxmlClasses(tagWith(className).attrs.class, { pageHidden: false, ...data })
}
function infoSheetSubtitle(data) {
  const start = wxml.indexOf('class="sheet-host calendar-info-sheet"')
  assert.ok(start >= 0, 'expected the information sheet host')
  const match = wxml.slice(start).match(/<text\b[^>]*class="[^"]*sheet-subtitle[^"]*"[^>]*>([\s\S]*?)<\/text>/)
  assert.ok(match, 'expected the information sheet subtitle')
  return renderWxmlAttribute(match[1], data)
}
function legendClasses(data) {
  const item = data.legendItems.find(item => item.key === 'period')
  return classes('legend-sample', { ...data, item })
}
function actionSampleClasses(data) {
  return classes('action-sample', { ...data, ...data.periodBandSample })
}
function visible(className, data) {
  const condition = tagWith(className).attrs['wx:if']
  return !condition || Boolean(evaluateWxmlExpression(condition.replace(/^\{\{|\}\}$/g, ''), data))
}
function marked(app, home, className) {
  const data = app.rendered(home)
  return data.days.filter(item => classes('day-cell', { ...data, item }).includes(className)).map(item => item.date)
}

function jadeApp(t, records = jadeCalendar()) {
  return homeApp(t, { ...records, now: records.today + 'T12:00:00+08:00', roomStatus: 'paired' })
}

test('Jade day panels preserve every record id, prediction and dated action without cloud or storage changes', async t => {
  const app = jadeApp(t)
  const home = await launch(app)
  const storage = structuredClone(app.storage)
  const memories = {
    '2026-05-16': ['example-0'], '2026-05-28': ['example-1'], '2026-06-03': ['example-2'],
    '2026-06-12': ['example-3', 'example-4'], '2026-06-20': ['example-5']
  }
  const predicted = []
  await tap(app, home, 'prevMonth')
  for (const [month, length] of [['05', 31], ['06', 30], ['07', 31]]) {
    if (month !== '05') await tap(app, home, 'nextMonth')
    for (let number = 1; number <= length; number++) {
      const date = '2026-' + month + '-' + String(number).padStart(2, '0')
      const periods = date >= '2026-05-04' && date <= '2026-05-08' ? ['may']
        : date >= '2026-06-01' && date <= '2026-06-05' ? ['june'] : []
      await day(app, home, date)
      const detail = app.rendered(home).selectedDayDetail
      assert.deepEqual(detail.periods.map(row => row.recordId), periods, date)
      assert.deepEqual(detail.memories.map(row => row.recordId), memories[date] || [], date)
      if (detail.meanings.some(item => item.key === 'predict')) predicted.push(date)
      if (date > '2026-06-22') {
        assert.deepEqual(detail.actions, [])
        assert.equal(detail.periodAction, null)
        assert.equal(detail.memoryAction, null)
      } else {
        const prefix = date === '2026-06-22' ? '记' : '补记'
        const labels = periods.length ? [] : [prefix + '经期']
        assert.deepEqual(detail.actions.map(item => item.label), [...labels, '快速记一次', prefix + '欢乐时光'])
        const periodTarget = new URL(detail.periodAction.url, 'https://local').searchParams
        assert.equal(periodTarget.get('startDate'), periods.length ? (month === '05' ? '2026-05-04' : '2026-06-01') : date)
        assert.equal(periodTarget.get('id') || '', periods[0] || '')
        assert.equal(new URL(detail.memoryAction.url, 'https://local').searchParams.get('date'), date)
      }
      await closeSheet(app, home, 'dayActions')
    }
  }
  assert.deepEqual(predicted, ['2026-06-26', '2026-06-27', '2026-06-28', '2026-06-29', '2026-06-30', '2026-07-01', '2026-07-02'])
  assert.deepEqual(app.cloud.calls.map(call => call.data.action), ['list', 'list'])
  assert.deepEqual(app.storage, storage)
  assert.deepEqual(navigation(app), [])
})

test('Jade review selects May 28 and returns to June 1 atomically without private content or another read', async t => {
  const example = jadeCalendar()
  Object.assign(example.periods[1], { note: '私密经期', flow: 'heavy', symptoms: ['headache'], createdByMe: true })
  Object.assign(example.memories[1], { note: '私密回忆', createdByMe: false })
  const app = jadeApp(t, example)
  app.storage['recordDraft:memories:new'] = JSON.stringify({ date: '2026-05-31', note: '私密草稿' })
  const home = await launch(app)
  const initial = app.rendered(home)
  await tap(app, home, 'onDayTap', { date: '2026-06-01' })
  for (const [side, date, other, summary] of [
    ['previous', '2026-05-28', '2026-06-01', '欢乐时光 1 条'],
    ['next', '2026-06-01', '2026-05-28', '经期 1 条']
  ]) {
    const before = app.rendered(home)
    assert.equal(before.adjacentRecords[side].date, date)
    const start = home.setDataCalls.length
    await tap(app, home, 'onReviewTap', { side, date })
    const frames = home.setDataCalls.slice(start)
    assert.equal(frames.length, 1)
    assertCalendarFrames(before, frames)
    const data = app.rendered(home)
    assert.deepEqual(marked(app, home, 'selected'), [date])
    assert.equal(data.dateDial.digits, date.slice(-2))
    assert.equal(data.selectedDaySummary, summary)
    assert.equal(data.adjacentRecords[side === 'previous' ? 'next' : 'previous'].date, other)
    assert.equal(data.dayActionsMounted, false)
    assert.equal(data.selectedDayDetail, null)
    assert.equal(data.homeStatus.text, initial.homeStatus.text)
    assert.equal(data.homeStatus.countdownText, '距今约 7 天')
  }
  assert.doesNotMatch(JSON.stringify(home.setDataCalls), /私密|heavy|headache|createdByMe|TA 记的|我记的|example-/)
  assert.deepEqual(app.clipboard, [])
  assert.deepEqual(navigation(app), [])
  assert.equal(app.cloud.calls.length, 2)
  await tap(app, home, 'onDayTap', { date: '2026-06-01' })
  assert.equal(app.rendered(home).selectedDayDetail.periods[0].metaText, '经量 量多 · 头痛')
  assert.equal(Object.hasOwn(app.rendered(home).selectedDayDetail.periods[0], 'note'), false)
  assert.doesNotMatch(JSON.stringify(app.rendered(home).selectedDayDetail.periods[0]), /私密经期/)
})

test('Jade cross-month review tap updates only selection and target day while preserving short-month clamping and privacy', async t => {
  const records = {
    today: '2026-06-22',
    periods: [
      { _id: 'p-jan', startDate: '2026-01-31', endDate: '2026-02-03', status: 'known-end', note: '私密跨月经期', createdByMe: true },
      { _id: 'p-bad', startDate: '2026-02-30', endDate: '2026-03-02', status: 'known-end', note: '非法起点' },
      { _id: 'p-fut', startDate: '2026-06-25', endDate: '2026-06-26', status: 'known-end', note: '未来起点' }
    ],
    memories: [
      { _id: 'm-jan', date: '2026-01-31', note: '私密同日正文', createdByMe: false },
      { _id: 'm-mar', date: '2026-03-31', note: '私密三月正文', createdByMe: true },
      { _id: 'm-may', date: '2026-05-28', note: '私密五月正文', createdByMe: false },
      { _id: 'm-fut', date: '2026-06-29', note: '私密未来正文', createdByMe: true }
    ]
  }
  const app = jadeApp(t, records)
  const home = await launch(app)
  const initialCalls = app.cloud.calls.length
  assert.equal(initialCalls, 2)

  // On 2026-06-22: future records are excluded so next button is absent; previous is 2026-05-28.
  const onToday = app.rendered(home)
  assert.equal(onToday.adjacentRecords.next, null)
  assert.equal(visible('review-entry', { ...onToday, side: 'next' }), false)
  assert.equal(onToday.adjacentRecords.previous.date, '2026-05-28')

  // Jump across months to 2026-05-28: target day becomes 28 (verified by flipping to June -> 2026-06-28).
  await tap(app, home, 'onReviewTap', { side: 'previous', date: '2026-05-28' })
  assert.equal(app.rendered(home).selectedDate, '2026-05-28')
  assert.equal(app.rendered(home).adjacentRecords.previous.date, '2026-03-31')
  assert.equal(app.rendered(home).adjacentRecords.next, null)
  await tap(app, home, 'nextMonth')
  assert.equal(app.rendered(home).selectedDate, '2026-06-28', 'cross-month review tap sets target day to 28')

  // Jump back to 2026-05-28 -> 2026-03-31 -> 2026-01-31 (skipping covered Feb 1–3 and invalid Feb 30; deduplicating period+memory on Jan 31).
  await tap(app, home, 'onReviewTap', { side: 'previous', date: '2026-05-28' })
  await tap(app, home, 'onReviewTap', { side: 'previous', date: '2026-03-31' })
  assert.equal(app.rendered(home).selectedDate, '2026-03-31')
  assert.equal(app.rendered(home).adjacentRecords.previous.date, '2026-01-31')
  assert.equal(app.rendered(home).adjacentRecords.previous.period, true)
  assert.equal(app.rendered(home).adjacentRecords.previous.memory, true)

  // Flip from March 31 into short February: clamps to Feb 28 while preserving target day 31 into January.
  await tap(app, home, 'prevMonth')
  assert.equal(app.rendered(home).selectedDate, '2026-02-28')
  await tap(app, home, 'onReviewTap', { side: 'previous', date: '2026-01-31' })
  const onEarliest = app.rendered(home)
  assert.equal(onEarliest.selectedDate, '2026-01-31')
  assert.equal(onEarliest.adjacentRecords.previous, null, 'earliest valid record omits previous button')
  assert.equal(visible('review-entry', { ...onEarliest, side: 'previous' }), false)
  assert.equal(onEarliest.adjacentRecords.next.date, '2026-03-31')

  // ARIA labels and rendered state expose zero author/note and made zero extra cloud requests.
  for (const side of ['previous', 'next']) {
    if (onEarliest.adjacentRecords[side]) {
      assert.doesNotMatch(attr('review-entry', 'aria-label', { ...onEarliest, side }), /私密|我记的|TA 记的|createdByMe/)
    }
  }
  assert.doesNotMatch(JSON.stringify(home.setDataCalls), /私密|我记的|TA 记的|createdByMe/)
  assert.equal(app.cloud.calls.length, initialCalls)
})

test('Jade review rejects deleted, invalid, obscured and previous-room targets before following the current neighbour', async t => {
  const example = jadeCalendar()
  const app = homeApp(t, { ...example, autoCommit: false, now: '2026-06-22T12:00:00', roomStatus: 'paired' })
  const home = await launch(app)
  await tap(app, home, 'onDayTap', { date: '2026-06-01' })
  const stale = { side: 'previous', date: '2026-05-28' }
  const current = { side: 'previous', date: '2026-05-16' }
  const pending = listRoute(app, 'memories').defer()
  const refresh = home.onPullDownRefresh()
  pending.resolve(listed(example.memories.filter(row => row.date !== stale.date), 'paired'))
  await refresh
  assert.equal(app.rendered(home).adjacentRecords.previous.date, stale.date, 'the old button is still on screen')
  await tap(app, home, 'onReviewTap', stale)
  assert.equal(app.rendered(home).adjacentRecords.previous.date, current.date)
  for (const dataset of [stale, { ...current, side: 'next' }, { ...current, date: '2026-02-30' }, {}, { side: 'constructor' }]) {
    await tap(app, home, 'onReviewTap', dataset)
    assert.equal(app.rendered(home).selectedDate, '2026-06-01')
  }
  await tap(app, home, 'openSelectedDay')
  await tap(app, home, 'onReviewTap', current)
  assert.equal(app.rendered(home).selectedDate, '2026-06-01')
  await closeSheet(app, home, 'dayActions')
  await tap(app, home, 'onReviewTap', current)
  assert.equal(app.rendered(home).selectedDate, current.date)
  app.storage.roomCode = 'ROOM02'
  await tap(app, home, 'onReviewTap', { side: 'next', date: '2026-06-01' })
  const cleared = app.rendered(home)
  assert.equal(cleared.hasLoadedHomeData, false)
  assert.equal(cleared.adjacentRecords.previous, null)
  assert.equal(cleared.adjacentRecords.next, null)
  assert.equal(cleared.selectedDayDetail, null)
  assert.deepEqual(navigation(app), [])
  assert.equal(app.cloud.calls.length, 4)
})

test('Jade review keeps native directions, dates, categories and distances without canvas and omits empty ends', async t => {
  const example = jadeCalendar()
  example.periods.push(period('same', '2026-06-12'))
  const app = jadeApp(t, example)
  const home = await launch(app)
  const button = tagWith('review-entry')
  assert.equal(button.tag, 'button')
  async function visit(side, label) {
    const data = { ...app.rendered(home), side }
    assert.equal(data.dialPainted, false)
    assert.equal(visible('review-entry', data), Boolean(label))
    if (!label) return
    assert.equal(attr('review-entry', 'aria-label', data), label)
    const date = attr('review-entry', 'data-date', data)
    const start = calendarFrames(home)
    await tap(app, home, button.attrs.bindtap, { side: attr('review-entry', 'data-side', data), date })
    assert.equal(app.rendered(home).selectedDate, date)
    assert.equal(app.rendered(home).selectedDayDetail, null)
    if (data.selectedDate.slice(0, 7) === date.slice(0, 7)) assert.equal(calendarFrames(home), start)
  }
  await visit('previous', '上一条，20⁠日，欢乐时光，相隔2 天')
  await visit('next', null)
  await visit('previous', '上一条，12⁠日，经期、欢乐时光，相隔8 天')
  assert.equal(app.rendered(home).selectedDaySummary, '经期 1 条 · 欢乐时光 2 条')
  await visit('previous', '上一条，3⁠日，欢乐时光，相隔9 天')
  await visit('previous', '上一条，1⁠日，经期，相隔2 天')
  await visit('previous', '上一条，5月28⁠日，欢乐时光，相隔4 天')
  await visit('next', '下一条，6月1⁠日，经期，相隔4 天')
  await tap(app, home, 'prevMonth')
  await tap(app, home, 'onDayTap', { date: '2026-05-04' })
  await visit('previous', null)
  assert.equal(app.cloud.calls.length, 2)
})

test('Jade review draws one thread per day and bounds the 12782-day weave by visible pixels', async t => {
  const count = (data, side) => {
    const loop = tagWith('review-thread').attrs
    const items = evaluateWxmlExpression(loop['wx:for'].slice(2, -2), { ...data, side })
    return items.filter((item, index) => visible('review-thread', { ...data, side, item, index })).length
  }
  const sizes = []
  for (const width of [320, 375, 390, 430]) {
    const app = homeApp(t, { now: '2035-12-31T12:00:00',
      windowInfo: { windowWidth: width, windowHeight: 640 },
      memories: [memory('first', '2001-01-01'), memory('last', '2035-12-31')], periods: [] })
    const home = await launch(app)
    const data = app.rendered(home)
    assert.equal(data.adjacentRecords.previous.distance, '12782 天')
    const strands = count(data, 'previous')
    sizes.push(strands)
    assert.ok(strands >= 9 && strands <= Math.floor(44 * width / 750 / 2), 'leave a clear pixel between strands')
    assert.ok(JSON.stringify(data.adjacentRecords).length < 1000)
    await tap(app, home, 'onReviewTap', { side: 'previous', date: '2001-01-01' })
    assert.equal(app.rendered(home).selectedDate, '2001-01-01')
    assert.equal(app.rendered(home).prevMonthDisabled, true)
    assert.equal(app.rendered(home).adjacentRecords.next.distance, '12782 天')
    assert.equal(count(app.rendered(home), 'next'), strands)
    app.teardown()
  }
  assert.ok(sizes[0] < sizes.at(-1), 'more pixels can separate more threads')
  const app = jadeApp(t)
  const home = await launch(app)
  await tap(app, home, 'onDayTap', { date: '2026-06-12' })
  assert.equal(count(app.rendered(home), 'previous'), 9)
  assert.equal(count(app.rendered(home), 'next'), 8)
})

test('Jade starts on today, selects on first tap and opens only on an untimed repeat or explicit details', async t => {
  const app = jadeApp(t)
  const home = await launch(app)
  function browsing(date, label) {
    const data = app.rendered(home)
    assert.equal(data.selectedDate, date)
    assert.equal(data.selectedDateLabel, label)
    assert.equal(sheet(app, home, 'dayActions').mounted, false)
    assert.equal(data.selectedDayDetail, null)
    assert.equal(data.pageObscured, false)
    assert.equal(app.tabBar.visible, true)
  }
  browsing('2026-06-22', '6月22⁠日 周一')
  await tap(app, home, 'onDayTap', { date: '2026-06-22' })
  browsing('2026-06-22', '6月22⁠日 周一')
  await app.advance(60000)
  await tap(app, home, 'onDayTap', { date: '2026-06-22' })
  assert.equal(sheet(app, home, 'dayActions').pose, 'sheet-open')
  assert.deepEqual(app.rendered(home).selectedDayDetail.actions.map(item => item.label), ['记经期', '快速记一次', '记欢乐时光'])
  await closeSheet(app, home, 'dayActions')
  browsing('2026-06-22', '6月22⁠日 周一')
  await tap(app, home, 'onDayTap', { date: '2026-06-03' })
  browsing('2026-06-03', '6月3⁠日 周三')
  await tap(app, home, 'onDayTap', { date: '2026-06-12' })
  for (const date of [undefined, '', '2026-05-28', '2026-06-31']) {
    await tap(app, home, 'onDayTap', { date })
    browsing('2026-06-12', '6月12⁠日 周五')
  }
  await tap(app, home, 'openSelectedDay')
  assert.equal(sheet(app, home, 'dayActions').pose, 'sheet-open')
  assert.deepEqual(app.rendered(home).selectedDayDetail.memories.map(item => item.recordId), ['example-3', 'example-4'])
  await closeSheet(app, home, 'dayActions')
  browsing('2026-06-12', '6月12⁠日 周五')
  await tap(app, home, 'onDayTap', { date: '2026-06-12' })
  assert.equal(sheet(app, home, 'dayActions').pose, 'sheet-open')
  assert.equal(app.cloud.calls.length, 2)
})

test('Jade date marker, weekday and accessible count summary follow the last tap together', async t => {
  const app = jadeApp(t)
  const home = await launch(app)
  const initial = app.rendered(home)
  for (const [date, label, summary, action, aria] of [
    ['2026-06-22', '6月22⁠日 周一', '6月22⁠日', '记一条', '6月22⁠日 周一，无记录，记一条'],
    ['2026-06-03', '6月3⁠日 周三', '经期 1 条 · 欢乐时光 1 条', '详情与补记', '6月3⁠日 周三，经期 1 条 · 欢乐时光 1 条，详情与补记'],
    ['2026-06-12', '6月12⁠日 周五', '欢乐时光 2 条', '详情与补记', '6月12⁠日 周五，欢乐时光 2 条，详情与补记'],
    ['2026-06-16', '6月16⁠日 周二', '6月16⁠日', '补记这一天', '6月16⁠日 周二，无记录，补记这一天'],
    ['2026-06-20', '6月20⁠日 周六', '欢乐时光 1 条', '详情与补记', '6月20⁠日 周六，欢乐时光 1 条，详情与补记'],
    ['2026-06-28', '6月28⁠日 周日', '6月28⁠日', '查看日期说明', '6月28⁠日 周日，查看日期说明']
  ]) {
    if (date !== '2026-06-22') await tap(app, home, 'onDayTap', { date })
    const data = app.rendered(home)
    assert.deepEqual(marked(app, home, 'today'), ['2026-06-22'])
    assert.deepEqual(marked(app, home, 'selected'), [date])
    const spoken = data.days.filter(item => attr('day-cell', 'aria-label', { ...data, item }).includes('已选中'))
    assert.deepEqual(spoken.map(item => item.date), [date])
    assert.equal(data.selectedDateLabel, label)
    assert.equal(text('dial-weekday', data), label.slice(-2))
    assert.equal(text('dial-number', data), date.slice(-2))
    assert.equal(text('day-summary-count', data), summary)
    assert.equal(text('day-summary-link', data), action)
    assert.equal(attr('day-summary', 'aria-label', data), aria)
    const otherDay = date !== '2026-06-22'
    assert.equal(data.homeStatus.text, initial.homeStatus.text)
    assert.equal(data.homeStatus.countdownText, otherDay ? '距今约 7 天' : '还有 7 天')
    assert.equal(attr('home-status', 'aria-label', data), `预计 6月29⁠日 开始，${otherDay ? '距今约 7 天' : '还有 7 天'}，点按查看预测说明`)
    assert.equal(data.periodQuickLabel, otherDay ? '今天记经期' : '记经期')
    assert.equal(data.periodQuickAriaLabel, otherDay ? '今天记经期' : '记经期')
    assert.equal(data.memoryQuickLabel, otherDay ? '今天记欢乐时光' : '记欢乐时光')
    assert.equal(data.memoryQuickAriaLabel, otherDay ? '今天记欢乐时光' : '记欢乐时光')
    assert.equal(data.dayActionsMounted, false)
  }
  await tap(app, home, 'onDayTap', { date: '2026-06-22' })
  assert.equal(app.rendered(home).homeStatus.countdownText, '还有 7 天')
  assert.equal(app.rendered(home).periodQuickLabel, '记经期')
  assert.equal(app.rendered(home).memoryQuickLabel, '记欢乐时光')
  assert.equal(calendarFrames(home), 1, 'selection does not resend the grid')
  assert.equal(app.cloud.calls.length, 2)
})

test('Jade native dial announces the actual date and opens the latest selection without canvas', async t => {
  const app = jadeApp(t)
  const home = await launch(app)
  assert.equal(tagWith('date-dial').tag, 'button')
  for (const [digits, weekday, length, angle, action] of [
    ['22', '周一', 30, 264, '记一条'], ['03', '周三', 30, 36, '详情与补记'], ['12', '周五', 30, 144, '详情与补记'],
    ['20', '周六', 30, 240, '详情与补记'], ['20', '周一', 31, 232.25806451612902, '查看日期说明']
  ]) {
    if (length === 31) await tap(app, home, 'nextMonth')
    else if (digits !== '22') await tap(app, home, 'onDayTap', { date: '2026-06-' + digits })
    const data = app.rendered(home)
    assert.equal(visible('dial-silk', data), true)
    assert.equal(visible('dial-number', data), false)
    assert.equal(data.dialSilkImage, renderDialSilkImage(digits))
    assert.equal(visible('dial-number', { ...data, dialSilkImage: '' }), true)
    assert.equal(text('dial-number', data), digits)
    assert.equal(text('dial-weekday', data), weekday)
    const label = '2026年' + (length === 30 ? '6' : '7') + '月' + Number(digits) + '日 ' + weekday
    assert.equal(attr('date-dial', 'aria-label', data), label + '，' + action)
    assert.equal(attr('date-dial', 'aria-role', data), 'button')
    assert.ok(Math.abs(parseFloat(attr('dial-light', 'style', data).split('rotate(')[1]) - angle) < 0.001)
    assert.equal(data.dayActionsMounted, false)
  }
  await tap(app, home, 'prevMonth')
  for (const date of ['2026-06-03', '2026-06-20', '2026-06-12']) app.dispatch(home, 'onDayTap', event({ date }))
  await tap(app, home, tagWith('date-dial').attrs.bindtap)
  assert.deepEqual(app.rendered(home).selectedDayDetail.memories.map(item => item.recordId), ['example-3', 'example-4'])
  await closeSheet(app, home, 'dayActions')
  assert.equal(text('dial-number', app.rendered(home)), '12')
  assert.equal(app.cloud.calls.length, 2)
})

test('Jade day summary routes past backfill, same-day twin memories, today with records and future notice accurately', async t => {
  const example = jadeCalendar()
  example.memories[3].note = '午后公园散步'
  example.memories[4].note = '晚上一起吃西瓜'
  const app = jadeApp(t, example)
  const home = await launch(app)

  // Past empty day 16: untimed second tap, summary tap and dial tap open the same backfill sheet; backfill enters 16's form
  await tap(app, home, 'onDayTap', { date: '2026-06-16' })
  assert.equal(text('day-summary-count', app.rendered(home)), '6月16⁠日')
  assert.equal(text('day-summary-link', app.rendered(home)), '补记这一天')
  assert.equal(sheet(app, home, 'dayActions').mounted, false)
  await app.advance(60000)
  await tap(app, home, 'onDayTap', { date: '2026-06-16' })
  assert.equal(sheet(app, home, 'dayActions').pose, 'sheet-open')
  assert.deepEqual(app.rendered(home).selectedDayDetail.actions.map(item => item.label), ['补记经期', '快速记一次', '补记欢乐时光'])
  await closeSheet(app, home, 'dayActions')
  assert.equal(app.rendered(home).selectedDate, '2026-06-16')
  assert.equal(app.rendered(home).selectedDayDetail, null)

  await tap(app, home, tagWith('day-summary').attrs.bindtap)
  const periodRev = app.rendered(home).selectedDayDetail.revision
  await tap(app, home, 'onDayActionTap', { action: 'period', revision: periodRev })
  assert.equal(navigation(app).at(-1), '/pages/period/edit/edit?startDate=2026-06-16')
  assert.equal(app.rendered(app.currentPage).startDate, '2026-06-16')
  await tap(app, app.currentPage, 'goBack')
  await app.advance(200)
  assert.equal(app.rendered(home).selectedDate, '2026-06-16')

  await tap(app, home, tagWith('date-dial').attrs.bindtap)
  const memoryRev = app.rendered(home).selectedDayDetail.revision
  await tap(app, home, 'onDayActionTap', { action: 'memory', revision: memoryRev })
  assert.equal(navigation(app).at(-1), '/pages/memory/edit/edit?date=2026-06-16')
  assert.equal(app.rendered(app.currentPage).date, '2026-06-16')
  await tap(app, app.currentPage, 'goBack')
  await app.advance(200)
  assert.equal(app.rendered(home).selectedDate, '2026-06-16')

  // Past day 12 with two memories: each row opens its own record; closing keeps position and purges plaintext
  await tap(app, home, 'onDayTap', { date: '2026-06-12' })
  assert.equal(text('day-summary-count', app.rendered(home)), '欢乐时光 2 条')
  assert.equal(text('day-summary-link', app.rendered(home)), '详情与补记')
  assert.doesNotMatch(JSON.stringify(app.rendered(home)), /午后公园散步|晚上一起吃西瓜/)
  for (const [entry, id, seq] of [
    [tagWith('day-summary').attrs.bindtap, 'example-3', '当天第 1\xA0次'],
    [tagWith('date-dial').attrs.bindtap, 'example-4', '当天第 2\xA0次']
  ]) {
    await tap(app, home, entry)
    const detail = app.rendered(home).selectedDayDetail
    assert.deepEqual(detail.memories.map(item => item.recordId), ['example-3', 'example-4'])
    await tap(app, home, 'onDayRecordTap', { kind: 'memory', id, revision: detail.revision })
    assert.equal(app.currentPage.route, 'pages/memory/edit/edit')
    assert.equal(app.rendered(app.currentPage).id, id)
    assert.equal(app.rendered(app.currentPage).memorySequenceNotice, seq)
    assert.equal(app.rendered(app.currentPage).note, undefined)
    await tap(app, app.currentPage, 'goBack')
    await app.advance(200)
    assert.equal(app.rendered(home).selectedDate, '2026-06-12')
    assert.equal(app.rendered(home).selectedDayDetail, null)
    assert.doesNotMatch(JSON.stringify(app.rendered(home)), /午后公园散步|晚上一起吃西瓜/)
  }

  // Future day 28: date explanation only, zero add/edit actions, no navigation
  await tap(app, home, 'onDayTap', { date: '2026-06-28' })
  assert.equal(text('day-summary-count', app.rendered(home)), '6月28⁠日')
  assert.equal(text('day-summary-link', app.rendered(home)), '查看日期说明')
  await tap(app, home, 'onDayTap', { date: '2026-06-28' })
  const futureDetail = app.rendered(home).selectedDayDetail
  assert.equal(futureDetail.isFuture, true)
  assert.deepEqual(futureDetail.actions, [])
  assert.deepEqual(futureDetail.periods, [])
  assert.deepEqual(futureDetail.memories, [])
  assert.equal(futureDetail.futureNotice.title, '未来日期不能新增记录')
  assert.ok(futureDetail.meanings.some(item => item.key === 'predict'))
  const navCount = navigation(app).length
  await tap(app, home, 'onDayActionTap', { action: 'period', revision: futureDetail.revision })
  await tap(app, home, 'onDayActionTap', { action: 'memory', revision: futureDetail.revision })
  assert.equal(navigation(app).length, navCount)
  await closeSheet(app, home, 'dayActions')
  assert.equal(app.rendered(home).selectedDate, '2026-06-28')
  assert.equal(app.rendered(home).selectedDayDetail, null)

  // Today with records (no backfill): summary shows counts and '查看详情'; re-entry keeps privacy
  const withToday = jadeCalendar()
  withToday.memories.push({ _id: 'today-m', date: '2026-06-22', note: '今天私密备注', createdByMe: true })
  const todayApp = jadeApp(t, withToday)
  const todayHome = await launch(todayApp)
  const todayData = todayApp.rendered(todayHome)
  assert.equal(text('day-summary-count', todayData), '欢乐时光 1 条')
  assert.equal(text('day-summary-link', todayData), '查看详情')
  assert.equal(attr('day-summary', 'aria-label', todayData), '6月22⁠日 周一，欢乐时光 1 条，查看详情')
  assert.equal(attr('date-dial', 'aria-label', todayData), '2026年6月22日 周一，查看详情')
  todayApp.hide()
  todayApp.show()
  await todayApp.settle()
  const reentered = todayApp.rendered(todayHome)
  assert.equal(reentered.selectedDayDetail, null)
  assert.doesNotMatch(JSON.stringify(reentered), /今天私密备注|我记的|createdByMe/)
  assert.doesNotMatch(attr('day-summary', 'aria-label', reentered), /今天私密备注|我记的/)
  assert.doesNotMatch(attr('date-dial', 'aria-label', reentered), /今天私密备注|我记的/)
})

test('Jade reduced motion keeps all native month divisions and an operable leap day', async t => {
  const app = homeApp(t, { now: '2024-02-29T12:00:00+08:00', reducedMotion: true })
  const home = await launch(app)
  for (const [length, weekday] of [[29, '周四'], [28, '周五']]) {
    if (length === 28) {
      await tap(app, home, 'openMonthPicker')
      await tap(app, home, 'shiftJumpYear', { delta: 1 })
      await tap(app, home, 'selectJumpMonth', { month: 1 })
      await app.advance(200)
    }
    const data = app.rendered(home)
    const marks = evaluateWxmlExpression(tagWith('dial-tick').attrs['wx:for'].slice(2, -2), data)
    const shown = marks.filter(item => visible('dial-tick', { ...data, item }))
    assert.equal(shown.length, length)
    assert.ok(shown.every(item => classes('dial-tick', { ...data, item }).includes('lit')))
    assert.equal(text('dial-number', data), String(length))
    assert.equal(text('dial-weekday', data), weekday)
    assert.equal(attr('dial-light', 'style', data), 'transform:rotate(360deg)')
    await tap(app, home, tagWith('date-dial').attrs.bindtap)
    assert.equal(app.rendered(home).dayActionsMounted, true)
    await closeSheet(app, home, 'dayActions')
  }
})

test('Jade keeps private text out of home and hidden panels until explicitly opened, then unmounts it', async t => {
  const example = jadeCalendar()
  Object.assign(example.periods[1], { note: '核验甲经期', flow: 'heavy', symptoms: ['headache'], createdByMe: true })
  Object.assign(example.memories[2], { note: '核验乙散步', createdByMe: false })
  Object.assign(example.memories[3], { note: '核验丙' + '长备注'.repeat(150), createdByMe: true })
  const app = jadeApp(t, example)
  const home = await launch(app)
  const privateText = /核验|长备注|我记的|TA 记的|经量|头痛|heavy|headache|authorLabel|createdByMe/
  function assertPrivate() {
    const data = app.rendered(home)
    assert.doesNotMatch(JSON.stringify(data), privateText, 'even data for hidden previews must be safe')
    for (const item of data.days) assert.doesNotMatch(attr('day-cell', 'aria-label', { ...data, item }), privateText)
    assert.doesNotMatch(attr('day-summary', 'aria-label', data), privateText)
    assert.doesNotMatch(attr('date-dial', 'aria-label', data), privateText)
    assert.equal(sheet(app, home, 'dayActions').mounted, false)
    assert.equal(sheet(app, home, 'infoSheet').mounted, false)
    assert.equal(data.selectedDayDetail, null)
    assert.deepEqual(app.clipboard, [])
  }
  assertPrivate()
  await tap(app, home, 'prevMonth')
  assertPrivate()
  await tap(app, home, 'nextMonth')
  await tap(app, home, 'onDayTap', { date: '2026-06-03' })
  assertPrivate()
  assert.doesNotMatch(JSON.stringify(home.setDataCalls), privateText, 'no transient preview on the bridge')
  await tap(app, home, tagWith('day-summary').attrs.bindtap)
  assert.equal(sheet(app, home, 'dayActions').pose, 'sheet-open')
  const data = app.rendered(home)
  const { periods, memories } = data.selectedDayDetail
  assert.equal(Object.hasOwn(periods[0], 'note'), false)
  assert.equal(Object.hasOwn(periods[0], 'authorLabel'), false)
  assert.match(periods[0].metaText, /经量.*头痛/)
  assert.equal(Object.hasOwn(memories[0], 'note'), false)
  assert.equal(Object.hasOwn(memories[0], 'authorLabel'), false)
  assert.equal(attr('memory-detail', 'aria-label', { item: memories[0] }), '编辑欢乐时光，6月3⁠日')
  assert.doesNotMatch(JSON.stringify(data), /核验|我记的|TA 记的/)
  await closeSheet(app, home, 'dayActions')
  assertPrivate()
  assert.equal(app.rendered(home).selectedDate, '2026-06-03')
  await tap(app, home, 'openMonthlyRecap')
  assert.match(app.rendered(home).monthlyRecap.copyText, /经量 量多.*头痛/)
  assert.match(app.rendered(home).monthlyRecap.copyText, /欢乐时光：6月3⁠日，日期打点/)
  assert.doesNotMatch(app.rendered(home).monthlyRecap.copyText, /核验|长备注/)
  await closeSheet(app, home, 'infoSheet')
  assertPrivate()
})

test('cloud records render the calendar, summary and the selected day detail', async t => {
  const app = homeApp(t, { periods: [period('p1', '2026-06-01', '2026-06-03')], memories: [memory('m1', '2026-06-02', '散步')] })
  const home = await launch(app)
  assert.deepEqual(marked(app, home, 'period'), ['2026-06-01', '2026-06-02', '2026-06-03'])
  assert.deepEqual(marked(app, home, 'memory'), ['2026-06-02'])
  assert.equal(app.rendered(home).monthSummaryLine, '本月 经期 3 天 · 欢乐时光 1 条')
  await tap(app, home, 'onDayTap', { date: '2026-06-02' })
  assert.equal(sheet(app, home, 'dayActions').mounted, false)
  await tap(app, home, 'onDayTap', { date: '2026-06-02' })
  const detail = app.rendered(home).selectedDayDetail
  assert.equal(detail.periods[0].range, '6月1⁠日–6月3⁠日')
  assert.equal(detail.memories[0].recordId, 'm1')
  assert.equal(Object.hasOwn(detail.memories[0], 'note'), false)
  assert.equal(Object.hasOwn(detail.memories[0], 'authorLabel'), false)
  assert.equal(app.wx.actionSheets.length, 0)
  assert.equal(app.wx.modals.length, 0)
})

test('cold display submits only skeleton geometry until one whole-month frame reveals the calendar', async t => {
  const app = homeApp(t, { autoCommit: false, roomStatus: 'paired' })
  const pendingPeriods = listRoute(app, 'periods').defer()
  const pendingMemories = listRoute(app, 'memories').defer()
  const home = await launch(app)

  assert.equal(app.rendered(home).loading, true)
  assert.equal(app.rendered(home).hasLoadedHomeData, false)
  assert.equal(calendarFrames(home), 0, 'the skeleton must not submit a whole month')
  const skeletonRowHeight = app.rendered(home).calendarRowHeightPx
  const placeholderSize = attr('skeleton-dial', 'style', app.rendered(home))

  pendingPeriods.resolve(listed([], 'paired'))
  pendingMemories.resolve(listed([], 'paired'))
  await app.settle()
  app.commit(home)
  await app.settle()
  app.commit(home)

  assert.equal(calendarFrames(home), 1, 'the first records snapshot reveals one whole month')
  const reveal = home.setDataCalls.find(patch => 'days' in patch)
  assert.equal(reveal.loading, false)
  assert.equal(reveal.hasLoadedHomeData, true)
  assert.ok(reveal.days.length > 0)
  assert.equal(reveal.calendarRowHeightPx, skeletonRowHeight, 'the skeleton used the revealed month geometry')
  assert.equal(attr('date-dial', 'style', app.rendered(home)), placeholderSize)
})

test('whole-month commits include only fields referenced by the day-cell template', async t => {
  const app = homeApp(t, { periods: [period('p1', '2026-06-01', '2026-06-03')], memories: [memory('m1', '2026-06-02', '散步')] })
  const home = await launch(app)
  const templateStart = wxml.indexOf('class="day-cell {{item.')
  const templateEnd = wxml.indexOf('<!-- 首页记录入口', templateStart)
  assert.ok(templateStart >= 0 && templateEnd > templateStart)
  const templateFields = new Set([...wxml.slice(templateStart, templateEnd).matchAll(/\bitem\.([A-Za-z][A-Za-z0-9]*)/g)].map(match => match[1]))
  assert.ok(templateFields.has('periodOpenEnd'))
  assert.ok(templateFields.has('periodUnknownEnd'))

  function assertTemplateOnly(days) {
    assert.ok(days.some(day => !day.isEmpty))
    for (const day of days) {
      for (const key of Object.keys(day)) assert.ok(templateFields.has(key), `unexpected day-cell field: ${key}`)
    }
  }

  assertTemplateOnly(app.rendered(home).days)
  assertTemplateOnly(home.setDataCalls.find(patch => 'days' in patch).days)
  await tap(app, home, 'nextMonth')
  assertTemplateOnly(home.setDataCalls.filter(patch => 'days' in patch).at(-1).days)
})

test('first show measures the viewport once and later commits reuse it while sheets are open', async t => {
  const app = homeApp(t, { roomStatus: 'paired' })
  await launch(app) // Warm safe-area caches; the next Home isolates calendar viewport reads.

  const readWindowInfo = app.wx.getWindowInfo
  let viewportReads = 0
  app.wx.getWindowInfo = () => {
    viewportReads++
    return readWindowInfo()
  }
  const home = await launch(app)
  assert.equal(calendarFrames(home), 1, 'an existing snapshot also reveals one whole month')
  assert.equal(viewportReads, 1, 'first show measures the calendar viewport once')
  const firstRowHeight = app.rendered(home).calendarRowHeightPx
  assert.equal(app.rendered(home).dialSizePx, 128)
  assert.equal(firstRowHeight, 70.2) // (812 - 84 - 249 - 128) / 5

  app.wx.getWindowInfo = () => {
    viewportReads++
    return { ...readWindowInfo(), windowHeight: 619, screenHeight: 619 }
  }
  await tap(app, home, 'openMonthPicker')
  app.hide()
  app.show()
  await app.settle()
  app.commit(home)
  assert.equal(app.rendered(home).monthPickerMounted, true)
  assert.equal(app.rendered(home).calendarRowHeightPx, firstRowHeight)

  await tap(app, home, 'selectJumpMonth', { month: 7 })
  await app.advance(200)
  app.commit(home)
  await tap(app, home, 'nextMonth')
  assert.equal(app.rendered(home).calendarRowHeightPx, firstRowHeight)
  assert.equal(viewportReads, 1, 'sheet, show, jump and arrow commits never remeasure the viewport')
})

test('a preloaded snapshot on a later month still reveals the current month once', async t => {
  const app = homeApp(t, { roomStatus: 'paired' })
  await launch(app)
  await app.advance(5 * 24 * 60 * 60 * 1000)

  const home = await launch(app)
  assert.deepEqual([app.rendered(home).year, app.rendered(home).month], [2026, 6])
  assert.equal(app.rendered(home).days.find(item => item.date).date, '2026-07-01')
  assert.equal(calendarFrames(home), 1)
})

test('welcome hearts mount once on pairing and leave the legend immediately usable in both motion modes', async t => {
  for (const reducedMotion of [false, true]) {
    await t.test(reducedMotion ? 'reduced' : 'normal', async t => {
      const app = homeApp(t, { reducedMotion })
      const home = await launch(app)
      const hearts = () => visible('welcome-pair', app.rendered(home))
      assert.equal(hearts(), false)
      assert.equal(app.share(home).path, '/pages/bind/bind?roomCode=ROOM01')
      app.hide()
      app.show()
      await app.settle()
      assert.equal(hearts(), false)
      assert.deepEqual(app.clipboard, [])
      for (const collection of ['periods', 'memories']) listRoute(app, collection).reply(listed([], 'paired'))
      await home.onPullDownRefresh()
      await app.settle()
      assert.equal(hearts(), true)
      assert.equal(tagWith('welcome-pair').attrs['aria-hidden'], 'true')
      assert.equal(app.rendered(home).partnerInvite, false)
      await tap(app, home, tagWith('partner-welcome').attrs.bindtap)
      assert.equal(sheet(app, home, 'infoSheet').name, '日历图例')
      await closeSheet(app, home, 'infoSheet')
      const start = home.setDataCalls.length
      await home.onPullDownRefresh()
      await app.settle()
      assert.equal(hearts(), true)
      assert.ok(home.setDataCalls.slice(start).every(patch => patch.partnerWelcome !== false))
      app.hide()
      app.show()
      await app.settle()
      assert.equal(hearts(), false)
      app.wx.reLaunch({ url: '/pages/index/index' })
      await app.settle()
      assert.equal(visible('welcome-pair', app.rendered(app.currentPage)), false)
      assert.equal(roomLookups(app), 0)
    })
  }
})

test('navbar legend button and one-time partner welcome both open the legend directly', async t => {
  const app = homeApp(t, { roomStatus: 'paired', storage: { roomCode: 'ROOM01', partnerWelcome: 'pending' } })
  const home = await launch(app)
  assert.equal(tagWith('nav-tool').attrs.bindtap, 'openLegendSheet')
  await tap(app, home, tagWith('nav-tool').attrs.bindtap)
  assert.equal(sheet(app, home, 'infoSheet').name, '日历图例')
  assert.equal(sheet(app, home, 'infoSheet').pose, 'sheet-open')
  await closeSheet(app, home, 'infoSheet')

  assert.equal(visible('partner-welcome', app.rendered(home)), true)
  assert.equal(tagWith('partner-welcome').attrs.bindtap, 'openLegendSheet')
  await tap(app, home, tagWith('partner-welcome').attrs.bindtap)
  assert.equal(sheet(app, home, 'infoSheet').name, '日历图例')
  assert.equal(sheet(app, home, 'infoSheet').pose, 'sheet-open')
  assert.equal(home.data.toolsMenuVisible, undefined)
  assert.equal(home.data.infoSheetHandoff, undefined)
})

test('legend entries and band samples stay in initial data instead of calendar commits', async t => {
  const app = homeApp(t, { roomStatus: 'paired' })
  const home = await launch(app)
  assert.equal(home.data.legendItems.length, 7)
  assert.deepEqual(home.data.periodBandSample, {
    cellClass: 'period period-single',
    parts: [{ kind: 'band', className: 'period-band', text: '' }]
  })

  function assertNoConstantResubmission() {
    for (const patch of home.setDataCalls) {
      assert.equal(Object.hasOwn(patch, 'legendItems'), false)
      assert.equal(Object.hasOwn(patch, 'periodBandSample'), false)
    }
  }

  assertNoConstantResubmission()
  await tap(app, home, 'nextMonth')
  assert.equal(home.setDataCalls.filter(patch => 'days' in patch).length, 2)
  assertNoConstantResubmission()
  await tap(app, home, 'openLegendSheet')
  assert.equal(sheet(app, home, 'infoSheet').name, '日历图例')
  assert.equal(sheet(app, home, 'infoSheet').pose, 'sheet-open')
  assertNoConstantResubmission()
})

// #195: a record change reaches Home only from a confirmed save or delete in a real editor opened from
// Home (confirmInEditor), which hides Home until the editor returns. The editor hands over the cloud's canonical record.
// A confirmed save returns to Home on its timer, and Home refreshes as it shows.
async function returnHome(app) { await app.advance(1000) }
// Home's refreshes stay on their way, so Home shows what the editors handed over.
function holdRefresh(app) {
  listRoute(app, 'periods').defer()
  listRoute(app, 'memories').defer()
}

test('record notifications refresh the day details and removed rows do not leak into later opens', async t => {
  const app = homeApp(t, { periods: [period('p1', '2026-06-01', '2026-06-03')], memories: [memory('m1', '2026-06-04', '只有四号的备注')] })
  const home = await launch(app)
  await day(app, home, '2026-06-04')
  assert.equal(app.rendered(home).selectedDayDetail.memories[0].recordId, 'm1')
  assert.equal(Object.hasOwn(app.rendered(home).selectedDayDetail.memories[0], 'note'), false)
  await closeSheet(app, home, 'dayActions')
  holdRefresh(app)
  await confirmInEditor(app, { collection: 'memories', mode: 'update', before: memory('m1', '2026-06-04', '只有四号的备注'), record: memory('m1', '2026-06-05', '只有四号的备注') })
  await returnHome(app)
  await confirmInEditor(app, { collection: 'periods', mode: 'update', before: period('p1', '2026-06-01', '2026-06-03'), record: period('p1', '2026-06-01', '2026-06-04') })
  await returnHome(app)
  await day(app, home, '2026-06-04')
  assert.deepEqual(app.rendered(home).selectedDayDetail.memories, [])
  assert.equal(app.rendered(home).selectedDayDetail.periods[0].range, '6月1⁠日–6月4⁠日')
  await closeSheet(app, home, 'dayActions')
  await day(app, home, '2026-06-05')
  assert.equal(app.rendered(home).selectedDayDetail.memories[0].recordId, 'm1')
  await closeSheet(app, home, 'dayActions')
  await confirmInEditor(app, { collection: 'memories', mode: 'remove', record: { _id: 'm1', date: '2026-06-05' } })
  await confirmInEditor(app, { collection: 'periods', mode: 'remove', record: { _id: 'p1' } })
  await day(app, home, '2026-06-04')
  assert.deepEqual(app.rendered(home).selectedDayDetail.periods, [])
  assert.deepEqual(app.rendered(home).selectedDayDetail.memories, [])
  assert.deepEqual(app.rendered(home).selectedDayDetail.actions.map(item => item.label), ['补记经期', '快速记一次', '补记欢乐时光'])
  assert.equal(visible('day-detail-list', app.rendered(home)), false)
})

function sheetTags(id) {
  const at = tags.findIndex(tag => tag.classes.includes(`sheet-slide-${id}`))
  assert.ok(at > 0, `expected ${id} sheet`)
  const host = tags.slice(0, at).reverse().find(tag => tag.classes.includes('sheet-host'))
  return { host, mask: tags[at - 1], slide: tags[at], panel: tags[at + 1] }
}
function expression(value, data) { return evaluateWxmlExpression(value.replace(/^\{\{|\}\}$/g, ''), data) }
function sheet(app, home, id) {
  return renderedSheet(app.rendered(home), id)
}
function renderedSheet(data, id) {
  const { host, mask, slide, panel } = sheetTags(id)
  const mounted = Boolean(expression(host.attrs['wx:if'], data))
  const renderedClasses = renderWxmlClasses(slide.attrs.class, data)
  return {
    mounted,
    pose: mounted ? renderedClasses.find(value => ['sheet-open', 'sheet-closed', 'sheet-leaving'].includes(value)) : 'unmounted',
    name: renderWxmlAttribute(panel.attrs['aria-label'], data),
    maskName: renderWxmlAttribute(mask.attrs['aria-label'], data)
  }
}
const openers = { monthPicker: 'openMonthPicker', dayActions: 'openSelectedDay', infoSheet: 'openPredictionSheet' }
const closers = { monthPicker: 'closeMonthPicker', dayActions: 'closeDayActions', infoSheet: 'closeInfoSheet' }
async function openSheet(app, home, id) { await tap(app, home, openers[id]) }
async function closeSheet(app, home, id) { await tap(app, home, closers[id]); await app.advance(200); app.commit(home) }
async function selectMonth(app, home, year, month) {
  await tap(app, home, 'openMonthPicker')
  while (app.rendered(home).jumpYear !== year) {
    const delta = year > app.rendered(home).jumpYear ? 1 : -1
    await tap(app, home, 'shiftJumpYear', { delta })
  }
  await tap(app, home, 'selectJumpMonth', { month })
  await app.advance(200)
  app.commit(home)
}
async function day(app, home, date) {
  assert.ok(app.rendered(home).days.some(item => item.date === date), 'tap a date actually displayed in the grid')
  if (app.rendered(home).selectedDate !== date) await tap(app, home, 'onDayTap', { date })
  await tap(app, home, 'openSelectedDay')
}
function navigation(app) { return app.navigation.filter(call => call.method === 'navigateTo').map(call => call.url) }
async function back(app) { app.wx.navigateBack(); await app.settle() }
async function swipe(app, home, dx, dy = 0) {
  const start = { identifier: 1, pageX: 150, pageY: 200 }
  const end = { ...start, pageX: start.pageX + dx, pageY: start.pageY + dy }
  app.dispatch(home, 'monthSwipe.touchStart', { touches: [start] })
  app.dispatch(home, 'monthSwipe.touchMove', { touches: [end] })
  app.dispatch(home, 'monthSwipe.touchEnd', { changedTouches: [end] })
  await app.settle()
  app.commit(home)
}
function feedback(app, home) {
  const data = app.rendered(home)
  return data.days.flatMap(item => classes('day-cell', { ...data, item }).filter(name => name.startsWith('record-feedback-')).map(name => [item.date, name]))
}
function calendarAnimation(app, home, kind) {
  return classes('calendar-days', app.rendered(home)).find(name => name.startsWith(`calendar-${kind}-`)) || ''
}

for (const roomStatus of ['paired', 'waiting', null, 'archived']) {
  const statusLabel = roomStatus === null ? 'no status' : `status ${roomStatus}`
  test(`day details distinguish records without author or note semantics when the lists bring back ${statusLabel}`, async t => {
    const app = homeApp(t, {
      roomStatus,
      periods: [
        { ...period('p1', '2026-06-01', '2026-06-03'), createdByMe: true },
        { ...period('p2', '2026-06-02'), createdByMe: false },
        period('legacy', '2026-06-04')
      ],
      memories: [{ ...memory('m1', '2026-06-02', '散步'), createdByMe: false }, { ...memory('m2', '2026-06-02'), createdByMe: true }]
    })
    const home = await launch(app)
    // The cold skeleton submits no month; both lists reveal one frame with pairing and no Room lookup.
    assert.equal(calendarFrames(home), 1)
    assert.equal(roomLookups(app), 0)
    await day(app, home, '2026-06-02')
    const detail = app.rendered(home).selectedDayDetail
    const names = [...detail.periods.map(item => attr('period-detail', 'aria-label', { item })), ...detail.memories.map(item => attr('memory-detail', 'aria-label', { item }))]
    assert.deepEqual(names, [
      '编辑这次经期，6月1⁠日–6月3⁠日，已结束',
      '编辑这次经期，6月2⁠日–6月2⁠日，已结束',
      '编辑欢乐时光，6月2⁠日，第 1\u00a0次',
      '编辑欢乐时光，6月2⁠日，第 2\u00a0次'
    ])
    assert.deepEqual(detail.periods.map(item => item.authorLabel || ''), ['', ''])
    assert.deepEqual(detail.memories.map(item => item.authorLabel || ''), ['', ''])
    assert.deepEqual(detail.memories.map(item => Object.hasOwn(item, 'note')), [false, false])
    await closeSheet(app, home, 'dayActions')
    await day(app, home, '2026-06-04')
    assert.equal(app.rendered(home).selectedDayDetail.periods[0].authorLabel, undefined)
    assert.equal(app.rendered(home).selectedDayDetail.memories.length, 0, 'previous day rows are replaced')
  })
}

function selectedMemoryAuthors(app, home) {
  return app.rendered(home).selectedDayDetail.memories.map(item => item.authorLabel)
}

test('without a new status the Room keeps its last pairing, while a Room that never had one stays unpaired', async t => {
  const memories = [{ ...memory('m1', '2026-06-02', '散步'), createdByMe: true }]
  const app = homeApp(t, { roomStatus: 'paired', memories })
  const home = await launch(app)
  assert.equal(app.rendered(home).roomPaired, true)
  await day(app, home, '2026-06-02')
  assert.deepEqual(selectedMemoryAuthors(app, home), [undefined])
  await closeSheet(app, home, 'dayActions')
  // Lists from a dataOp that returns no status, then a refresh where both lists fail: no new value either time.
  listRoute(app, 'periods').reply(listed([], null))
  listRoute(app, 'memories').reply(listed(memories, null))
  app.hide(); app.show(); await app.settle()
  listRoute(app, 'periods').reject(new Error('network down'))
  listRoute(app, 'memories').reject(new Error('network down'))
  app.hide(); app.show(); await app.settle()
  assert.equal(app.rendered(home).roomPaired, true)
  await day(app, home, '2026-06-02')
  assert.deepEqual(selectedMemoryAuthors(app, home), [undefined])
  await closeSheet(app, home, 'dayActions')
  // This device now holds another Room whose lists bring back no status.
  app.wx.setStorageSync('roomCode', 'ROOM02')
  listRoute(app, 'periods').reply(listed([], null))
  listRoute(app, 'memories').reply(listed(memories, null))
  app.hide(); app.show(); await app.settle()
  assert.deepEqual(app.cloud.calls.slice(-2).map(call => call.data.roomCode), ['ROOM02', 'ROOM02'])
  assert.equal(app.rendered(home).roomPaired, false)
  await day(app, home, '2026-06-02')
  assert.deepEqual(selectedMemoryAuthors(app, home), [undefined])
  assert.equal(roomLookups(app), 0)
})

test('a refresh that only changes pairing updates roomPaired while keeping an open day detail free of author labels', async t => {
  const memories = [{ ...memory('m1', '2026-06-02', '散步'), createdByMe: false }]
  const app = homeApp(t, { roomStatus: 'waiting', memories })
  const home = await launch(app)
  for (const [status, before, after] of [['paired', false, true], ['waiting', true, false]]) {
    const pending = listRoute(app, 'periods').defer()
    listRoute(app, 'memories').reply(listed(memories, status))
    const task = home.onPullDownRefresh()
    await day(app, home, '2026-06-02')
    assert.equal(app.rendered(home).roomPaired, before)
    assert.deepEqual(selectedMemoryAuthors(app, home), [undefined])
    pending.resolve(listed([], status))
    await task
    await app.settle()
    assert.equal(sheet(app, home, 'dayActions').pose, 'sheet-open')
    assert.equal(app.rendered(home).roomPaired, after)
    assert.deepEqual(selectedMemoryAuthors(app, home), [undefined])
    await closeSheet(app, home, 'dayActions')
  }
})

const ownershipScreens = [
  { name: 'F1 ongoing plus a later completed record', records: [period('live', '2026-06-20', '', 'ongoing'), period('later', '2026-06-24', '2026-06-26')], status: '经期第 7 天 · 比预期多 4 天', quick: '经期第 7 天 · 记结束', aria: '经期第 7 天 经期进行中', recap: '本月 经期 7 天 · 欢乐时光 0 条', date: '2026-06-26' },
  { name: 'F1 overlapping completed records', now: '2026-06-05T12:00:00+08:00', records: [period('first', '2026-06-01', '2026-06-05'), period('later', '2026-06-03', '2026-06-07')], status: '经期第 3 天', quick: '记经期', aria: '经期第 3 天', recap: '本月 经期 7 天 · 欢乐时光 0 条', date: '2026-06-05' },
  { name: 'multiple ongoing records plus an unknown end', records: [period('old', '2026-06-20', '', 'ongoing'), period('latest', '2026-06-24', '', 'ongoing'), period('unknown', '2026-06-26', '', 'unknown-end')], status: '经期第 3 天', quick: '经期第 3 天 · 记结束', aria: '经期第 3 天 经期进行中', recap: '本月 经期 7 天 · 欢乐时光 0 条', date: '2026-06-26' },
  { name: 'damaged ongoing range supplies no quick-action day', records: [period('done', '2026-06-24', '2026-06-26'), period('bad-live', '2026-06-25', '2026-06-32', 'ongoing')], status: '经期第 3 天', quick: '记结束', aria: '经期第 3 天', recap: '本月 经期 3 天 · 欢乐时光 0 条', date: '2026-06-26' }
]
for (const scenario of ownershipScreens) {
  test(`same-screen ownership: ${scenario.name}`, async t => {
    const app = homeApp(t, { periods: scenario.records, ...(scenario.now ? { now: scenario.now } : {}) })
    const home = await launch(app)
    const data = app.rendered(home)
    assert.equal(attr('home-status', 'aria-label', data), `${scenario.status}，点按查看预测说明`)
    assert.equal(data.homeStatus.text, scenario.status)
    assert.equal(data.periodQuickLabel, scenario.quick)
    assert.equal(attr('quick-btn', 'aria-label', data), scenario.quick)
    const item = data.days.find(day => day.date === scenario.date)
    assert.ok(attr('day-cell', 'aria-label', { ...data, item }).endsWith(scenario.aria))
    assert.equal(Object.hasOwn(item, 'isUnknownEndPeriod'), false)
    assert.equal(data.monthSummaryLine, scenario.recap)
    await tap(app, home, 'openMonthlyRecap')
    assert.equal(app.rendered(home).monthlyRecap.summaryLine, scenario.recap)
    await closeSheet(app, home, 'infoSheet')
    await day(app, home, scenario.date)
    assert.equal(app.rendered(home).selectedDayDetail.periods.length, scenario.name.includes('damaged') ? 1 : scenario.records.length)
    assert.equal(app.cloud.calls.some(call => call.name === 'dataOp' && call.data.action !== 'list'), false)
  })
}

test('home status row reads its countdown, switches layout modifiers and never revives reminders', async t => {
  const app = homeApp(t, {
    now: '2026-08-01T12:00:00+08:00',
    periods: [
      period('p1', '2026-05-18', '2026-05-22'),
      period('p2', '2026-06-15', '2026-06-19'),
      period('p3', '2026-07-13', '2026-07-17')
    ]
  })
  const home = await launch(app)
  const data = app.rendered(home)
  assert.equal(data.homeStatus.text, '预计 8月10⁠日 开始')
  assert.equal(data.homeStatus.countdownText, '还有 9 天')
  assert.equal(attr('home-status', 'aria-label', data), '预计 8月10⁠日 开始，还有 9 天，点按查看预测说明')
  assert.ok(classes('home-status', data).includes('has-countdown'))
  assert.equal(classes('home-status', data).includes('no-countdown'), false)
  assert.equal(Object.hasOwn(data, 'ongoingCompletionReminder'), false)
  assert.equal(Object.hasOwn(data, 'cycleReminders'), false)
  await tap(app, home, 'openPredictionSheet')
  assert.equal(sheet(app, home, 'infoSheet').name, '预测说明')
  await closeSheet(app, home, 'infoSheet')
  app.hide()
  app.show()
  await app.settle()
  assert.equal(app.storage.ongoingPeriodReminderShown, undefined)
  assert.equal(Object.hasOwn(app.rendered(home), 'ongoingCompletionReminder'), false)
  assert.equal(Object.hasOwn(app.rendered(home), 'cycleReminders'), false)

  const noCountdownApp = homeApp(t, {
    periods: [period('ongoing', '2026-06-24', '', 'ongoing')]
  })
  const noCountdownHome = await launch(noCountdownApp)
  const noCountdownData = noCountdownApp.rendered(noCountdownHome)
  assert.ok(!noCountdownData.homeStatus.countdownText)
  assert.ok(classes('home-status', noCountdownData).includes('no-countdown'))
  assert.equal(classes('home-status', noCountdownData).includes('has-countdown'), false)
  assert.equal(attr('home-status', 'aria-label', noCountdownData), '经期第 3 天，点按查看预测说明')
})

test('home paired state reaches the navbar and names the shared title', async t => {
  for (const roomStatus of ['waiting', 'paired']) {
    const app = homeApp(t, { roomStatus })
    const home = await launch(app)
    assert.equal(app.rendered(home).roomPaired, roomStatus === 'paired')
  }
  assert.match(readRaw('pages/index/index.wxml'), /showPairMark: roomPaired/)
  assert.equal(attr('nav-title', 'aria-label', { title: '美少女的日历', showPairMark: true }), '美少女的日历，已与 TA 共享')
  assert.equal(tagWith('nav-pair-mark').attrs['wx:if'], '{{showPairMark}}')
})

test('empty rooms show the first-record guide and records supply status, recap and back-to-today', async t => {
  const app = homeApp(t)
  const home = await launch(app)
  assert.equal(visible('empty-guide', app.rendered(home)), true)
  assert.equal(visible('month-summary', app.rendered(home)), false)
  assert.equal(attr('home-status', 'aria-label', app.rendered(home)), '记两次经期后就能估下次，点按查看预测说明')
  listRoute(app, 'periods').reply(success([period('p1', '2026-06-15', '2026-06-19'), period('p2', '2026-06-24', '', 'ongoing')]))
  listRoute(app, 'memories').reply(success([memory('m1', '2026-06-04')]))
  await home.onPullDownRefresh()
  await app.settle()
  assert.equal(visible('empty-guide', app.rendered(home)), false)
  assert.equal(attr('home-status', 'aria-label', app.rendered(home)), '经期第 3 天，点按查看预测说明')
  assert.equal(attr('month-summary', 'aria-label', app.rendered(home)), '查看本月小结，本月 经期 8 天 · 欢乐时光 1 条')
  await tap(app, home, 'openMonthlyRecap')
  assert.equal(sheet(app, home, 'infoSheet').name, '本月小结')
  assert.match(app.rendered(home).monthlyRecap.periodSummary, /8 天/)
  const copyText = app.rendered(home).monthlyRecap.copyText
  await tap(app, home, 'copyMonthlyRecap')
  assert.match(app.clipboard[0], /经期/)
  assert.match(app.clipboard[0], /欢乐时光/)
  assert.equal(app.clipboard[0], copyText)
  assert.equal(app.wx.toasts.at(-1).title, '已复制小结')
  app.respondNext('setClipboardData', new Error('setClipboardData:fail system error'))
  await tap(app, home, 'copyMonthlyRecap')
  assert.deepEqual(app.wx.toasts.at(-1), { title: '复制失败，请重试', icon: 'none' })
  assert.equal(app.wx.toasts.filter(toast => toast.title === '已复制小结').length, 1)
  await closeSheet(app, home, 'infoSheet')
  await tap(app, home, 'prevMonth')
  assert.equal(visible('back-today-inline', app.rendered(home)), true)
  await tap(app, home, 'jumpToToday')
  assert.equal(visible('back-today-inline', app.rendered(home)), false)
})

test('Jade returns from another day this month, resets the target and keeps quick entries on today', async t => {
  const app = jadeApp(t)
  const home = await launch(app)
  const initialStatus = app.rendered(home).homeStatus
  assert.equal(initialStatus.countdownText, '还有 7 天')
  await tap(app, home, 'onDayTap', { date: '2026-06-03' })
  const browsing = app.rendered(home)
  assert.equal(visible('back-today-inline', browsing), true)
  assert.equal(browsing.homeStatus.text, initialStatus.text)
  assert.equal(browsing.homeStatus.countdownText, '距今约 7 天')
  assert.equal(attr('home-status', 'aria-label', browsing), '预计 6月29⁠日 开始，距今约 7 天，点按查看预测说明')
  await tap(app, home, 'openPredictionSheet')
  assert.equal(sheet(app, home, 'infoSheet').name, '预测说明')
  await closeSheet(app, home, 'infoSheet')
  await tap(app, home, 'quickMemory')
  assert.equal(navigation(app).at(-1), '/pages/memory/edit/edit?date=2026-06-22')
  await back(app)
  await tap(app, home, 'quickPeriod')
  assert.equal(app.rendered(app.currentPage).startDate, '2026-06-22')
  await back(app)
  assert.equal(app.rendered(home).selectedDate, '2026-06-03')
  await tap(app, home, attr('back-today-inline', 'bindtap', browsing))
  assert.equal(app.rendered(home).selectedDate, '2026-06-22')
  assert.equal(app.rendered(home).homeStatus.countdownText, '还有 7 天')
  assert.equal(visible('back-today-inline', app.rendered(home)), false)
  await tap(app, home, 'nextMonth')
  assert.equal(app.rendered(home).selectedDate, '2026-07-22')
  assert.equal(app.rendered(home).homeStatus.countdownText, '距今约 7 天')
  await tap(app, home, 'prevMonth')
  assert.equal(app.rendered(home).homeStatus.countdownText, '还有 7 天')
  await tap(app, home, 'onDayTap', { date: '2026-06-21' })
  assert.equal(app.rendered(home).homeStatus.countdownText, '距今约 7 天')
  await tap(app, home, 'onDayTap', { date: '2026-06-22' })
  assert.equal(app.rendered(home).homeStatus.countdownText, '还有 7 天')
  assert.equal(visible('back-today-inline', app.rendered(home)), false)
})

test('inline back-to-today preserves sticky geometry and triggers the today halo without shifting the month title', async t => {
  // July and June both have five rows: only the inline today control changes.
  const app = homeApp(t, { now: '2026-07-26T12:00:00+08:00' })
  const home = await launch(app)
  const current = app.rendered(home)
  assert.equal(visible('back-today-inline', current), false)
  const currentRowHeight = current.calendarRowHeightPx
  const currentStickyClass = attr('home-sticky-spacer', 'class', current)

  await tap(app, home, 'prevMonth')
  const previous = app.rendered(home)
  assert.equal(visible('back-today-inline', previous), true)
  assert.equal(attr('back-today-inline', 'aria-label', previous), '回到今天')
  assert.equal(attr('back-today-inline', 'bindtap', previous), 'jumpToToday')
  assert.equal(previous.calendarRowHeightPx, currentRowHeight)
  assert.equal(attr('home-sticky-spacer', 'class', previous), currentStickyClass)
  assert.doesNotMatch(currentStickyClass, /with-back-today/)

  const monthTitle = tagWith('month-title-trigger')
  const nav = tagWith('month-nav')
  assert.equal(monthTitle.attrs.class.includes('month-title-trigger'), true)
  assert.equal(nav.attrs.class.includes('glass-surface'), false)
  await tap(app, home, 'jumpToToday')
  assert.equal(visible('back-today-inline', app.rendered(home)), false)
  assert.equal(calendarAnimation(app, home, 'emphasis'), 'calendar-emphasis-today-a')
})

for (const ongoing of [false, true]) {
  test(`quick and dated period entries ${ongoing ? 'complete from the quick entry and backfill earlier blank days' : 'edit coverage or create for the selected day'}`, async t => {
    const app = homeApp(t, { periods: [period('p1', '2026-06-01', '2026-06-05'), ...(ongoing ? [period('p2', '2026-06-20', '', 'ongoing')] : [])] })
    const home = await launch(app)
    assert.equal(attr('quick-btn', 'aria-label', app.rendered(home)), ongoing ? '经期第 7 天 · 记结束' : '记经期')
    await tap(app, home, 'quickPeriod')
    assert.equal(navigation(app).at(-1), ongoing ? '/pages/period/edit/edit?id=p2&startDate=2026-06-20&endDate=2026-06-26&status=known-end&intent=complete' : '/pages/period/edit/edit?startDate=2026-06-26')
    await back(app)

    await day(app, home, '2026-06-03')
    let detail = app.rendered(home).selectedDayDetail
    assert.equal(detail.periods[0].recordId, 'p1')
    assert.ok(detail.periods[0].ariaLabel.startsWith('编辑这次经期'))
    assert.equal(detail.actions.some(item => item.key === 'period'), false)
    await tap(app, home, 'onDayRecordTap', { kind: 'period', id: 'p1' })
    assert.equal(navigation(app).at(-1), '/pages/period/edit/edit?id=p1&startDate=2026-06-01&endDate=2026-06-05&status=known-end')
    await back(app)
    await app.advance(200)

    await day(app, home, '2026-06-10')
    detail = app.rendered(home).selectedDayDetail
    assert.equal(detail.actions.some(item => item.key === 'memory'), true)
    assert.equal(Object.hasOwn(detail, 'ongoingNotice'), false)
    const action = detail.actions.find(item => item.key === 'period')
    assert.ok(action)
    assert.equal(action.label, '补记经期')
    await tap(app, home, 'onDayActionTap', { action: action.key })
    assert.equal(navigation(app).at(-1), '/pages/period/edit/edit?startDate=2026-06-10')
    assert.equal(app.rendered(app.currentPage).status, 'known-end')
    assert.equal(app.rendered(app.currentPage).endDate, '')
    await back(app)
    await app.advance(200)
    assert.deepEqual(app.wx.toasts.map(item => item.title), [])
    assert.equal(app.cloud.calls.some(call => call.name === 'dataOp' && call.data.action !== 'list'), false)
  })
}

test('home period entries complete the latest ongoing record and backfill earlier days without notices', async t => {
  const app = homeApp(t, { periods: [
    period('old-live', '2026-06-10', '', 'ongoing'),
    period('latest-live', '2026-06-20', '', 'ongoing'),
    period('later-done', '2026-06-24', '2026-06-26')
  ] })
  const home = await launch(app)
  assert.equal(app.rendered(home).homeStatus.text, '经期第 7 天 · 比预期多 4 天')
  assert.equal(Object.hasOwn(app.rendered(home), 'ongoingCompletionReminder'), false)
  await tap(app, home, 'quickPeriod')
  assert.equal(navigation(app).at(-1), '/pages/period/edit/edit?id=latest-live&startDate=2026-06-20&endDate=2026-06-26&status=known-end&intent=complete')
  await back(app)
  await day(app, home, '2026-06-03')
  await tap(app, home, 'onDayActionTap', { action: 'period' })
  assert.equal(navigation(app).at(-1), '/pages/period/edit/edit?startDate=2026-06-03')
  assert.equal(app.rendered(app.currentPage).status, 'known-end')
  assert.equal(app.rendered(app.currentPage).endDate, '')
  assert.deepEqual(app.wx.toasts.map(item => item.title), [])
  assert.equal(app.cloud.calls.some(call => call.name === 'dataOp' && call.data.action !== 'list'), false)
})

test('real day rows open their own editor and blank days offer dated actions', async t => {
  const app = homeApp(t, { periods: [period('p1', '2026-06-01', '2026-06-05')], memories: [memory('m1', '2026-06-20', '散步')] })
  const home = await launch(app)
  for (const [date, kind, id, expected] of [
    ['2026-06-03', 'period', 'p1', '/pages/period/edit/edit?id=p1&startDate=2026-06-01&endDate=2026-06-05&status=known-end'],
    ['2026-06-20', 'memory', 'm1', '/pages/memory/edit/edit?id=m1&date=2026-06-20']
  ]) {
    await day(app, home, date)
    assert.equal(visible('day-detail-list', app.rendered(home)), true)
    assert.equal(classes('day-detail-list', app.rendered(home)).includes('day-detail-fade'), false)
    await tap(app, home, 'onDayRecordTap', { kind, id })
    assert.equal(navigation(app).at(-1), expected)
    await back(app)
    await app.advance(200)
  }
  for (const [date, labels] of [['2026-06-10', ['补记经期', '快速记一次', '补记欢乐时光']], ['2026-06-26', ['记经期', '快速记一次', '记欢乐时光']]]) {
    await day(app, home, date)
    assert.equal(visible('day-detail-list', app.rendered(home)), false)
    assert.deepEqual(app.rendered(home).selectedDayDetail.actions.map(item => item.label), labels)
    await closeSheet(app, home, 'dayActions')
  }
  await day(app, home, '2026-06-10')
  await tap(app, home, 'onDayActionTap', { action: 'memory' })
  assert.equal(navigation(app).at(-1), '/pages/memory/edit/edit?date=2026-06-10')
  await back(app)
  await app.advance(200)
  await tap(app, home, 'quickMemory')
  assert.equal(navigation(app).at(-1), '/pages/memory/edit/edit?date=2026-06-26')
})

test('same-day rows edit only their own identity and reject deleted, moved or mismatched records', async t => {
  const date = '2026-06-03'
  const periods = [
    { ...period('first', '2026-06-01', '2026-06-05'), createdByMe: true },
    { ...period('second', date, '', 'ongoing'), createdByMe: false }
  ]
  const memories = [memory('first', date, '一起散步'), { ...memory('second', date, '看星星'), createdByMe: false }]
  const app = homeApp(t, { periods, memories, roomStatus: 'paired' })
  const home = await launch(app)
  await tap(app, home, 'onDayTap', { date })
  for (const [kind, id] of [
    ['period', 'first'], ['period', 'second'],
    ['memory', 'first'], ['memory', 'second']
  ]) {
    await tap(app, home, 'openSelectedDay')
    const data = app.rendered(home)
    const rows = kind === 'period' ? data.selectedDayDetail.periods : data.selectedDayDetail.memories
    const item = rows.find(row => row.recordId === id)
    assert.equal(item.authorLabel, undefined)
    const row = kind + '-detail'
    await tap(app, home, attr(row, 'bindtap', data), {
      kind: attr(row, 'data-kind', data), id: attr(row, 'data-id', { ...data, item })
    })
    assert.equal(app.currentPage.route, 'pages/' + kind + '/edit/edit')
    assert.equal(app.rendered(app.currentPage).id, id)
    assert.equal(app.rendered(app.currentPage).authorLabel, undefined)
    assertRedacted(app.rendered(home))
    await back(app)
  }
  const pending = listRoute(app, 'memories').defer()
  const task = home.onPullDownRefresh()
  await tap(app, home, 'openSelectedDay')
  pending.resolve(listed([memory('replacement', date), memory('second', '2026-06-05')], 'paired'))
  await task
  await app.settle()
  assert.deepEqual(app.rendered(home).selectedDayDetail.memories.map(item => item.recordId), ['replacement'])
  for (const dataset of [{ kind: 'memory', id: 'first', index: 0 }, { kind: 'memory', id: 'second' }, { kind: 'unknown', id: 'first' }]) {
    await tap(app, home, 'onDayRecordTap', dataset)
    assert.equal(navigation(app).length, 4)
  }
  await tap(app, home, 'onDayRecordTap', { kind: 'memory', id: 'replacement' })
  assert.equal(app.rendered(app.currentPage).id, 'replacement')
})

test('refreshing an open day switches between actions and details when its first row arrives or last row disappears', async t => {
  const app = homeApp(t)
  const home = await launch(app)
  const date = '2026-06-03'
  for (const rows of [[period('added', date)], []]) {
    const pending = listRoute(app, 'periods').defer()
    const task = home.onPullDownRefresh()
    await day(app, home, date)
    assert.equal(visible('day-detail-list', app.rendered(home)), !rows.length)
    pending.resolve(listed(rows, 'waiting'))
    await task
    await app.settle()
    const data = app.rendered(home)
    assert.equal(data.selectedDate, date)
    assert.equal(visible('day-detail-list', data), Boolean(rows.length))
    assert.equal(data.dayDetailFade, Boolean(rows.length))
    assert.deepEqual(data.selectedDayDetail.actions.map(item => item.key), rows.length ? ['quick-memory', 'memory'] : ['period', 'quick-memory', 'memory'])
    await closeSheet(app, home, 'dayActions')
  }
})

test('blank day actions reject the retired detail action and show no empty record state', async t => {
  const app = homeApp(t)
  const home = await launch(app)
  await day(app, home, '2026-06-10')
  assert.equal(app.rendered(home).daySheetMode, 'actions')

  await tap(app, home, 'onDayActionTap', { action: 'detail' })
  assert.equal(app.rendered(home).daySheetMode, 'actions')
  assert.equal(visible('day-detail-list', app.rendered(home)), false)
  assert.equal(visible('day-detail-empty', app.rendered(home)), false)
})

test('future days expose only an explanation and reject record and action taps even with dated records', async t => {
  const date = '2026-06-30'
  const app = homeApp(t, {
    periods: [{ ...period('p', date), note: '未来备注' }],
    memories: [memory('m', date, '未来正文')]
  })
  const home = await launch(app)
  await day(app, home, date)
  const data = app.rendered(home)
  assert.equal(visible('future-notice', data), true)
  assert.equal(visible('day-detail-list', data), false)
  assert.deepEqual(data.selectedDayDetail.actions, [])
  assert.doesNotMatch(JSON.stringify(data), /未来备注|未来正文|编辑这次经期|编辑欢乐时光/)
  for (const [kind, id] of [['period', 'p'], ['memory', 'm']]) {
    await tap(app, home, 'onDayRecordTap', { kind, id })
    await tap(app, home, 'onDayActionTap', { action: kind })
  }
  assert.deepEqual(navigation(app), [])
  assert.equal(sheet(app, home, 'dayActions').pose, 'sheet-open')
})

test('future dates keep holiday and workday meanings with a persistent no-record notice', async t => {
  const app = homeApp(t)
  const home = await launch(app)
  const notice = { title: '未来日期不能新增记录', text: '到了这一天，再来记经期或欢乐时光' }
  for (const [date, year, month, meanings, subtitle] of [
    ['2026-06-30', 2026, 5, [], null],
    ['2026-09-25', 2026, 8, ['法定假日，按官方安排放假'], '八月十五 · 中秋'],
    ['2026-09-20', 2026, 8, ['这天是周末，按官方安排调成上班'], null],
    ['2026-10-01', 2026, 9, ['法定假日，按官方安排放假'], '八月廿一 · 国庆']
  ]) {
    await selectMonth(app, home, year, month)
    await day(app, home, date)
    const data = app.rendered(home)
    assert.deepEqual(data.selectedDayDetail.actions, [])
    assert.deepEqual(data.selectedDayDetail.meanings.map(item => item.text), meanings)
    assert.equal(visible('detail-meaning-list', data), true)
    assert.equal(visible('future-notice', data), true)
    assert.deepEqual(data.selectedDayDetail.futureNotice, notice)
    if (subtitle) assert.equal(data.selectedDateSubtitle, subtitle)
    await closeSheet(app, home, 'dayActions')
  }
  assert.deepEqual(navigation(app), [])
  await selectMonth(app, home, 2026, 5)
  await day(app, home, '2026-06-19')
  assert.equal(app.rendered(home).selectedDateLabel, '6月19⁠日 周五')
  assert.equal(app.rendered(home).selectedDateSubtitle, '五月初五 · 端午')
  assert.equal(visible('future-notice', app.rendered(home)), false)
  await closeSheet(app, home, 'dayActions')
  await selectMonth(app, home, 2020, 4)
  await day(app, home, '2020-05-23')
  assert.equal(app.rendered(home).selectedDateLabel, '2020年5月23⁠日 周六')
  assert.equal(app.rendered(home).selectedDateSubtitle, '闰四月初一')
})

test('Jade keeps the chosen day after a month change and midnight while forecasts and actions advance', async t => {
  const app = homeApp(t, {
    now: '2026-07-31T23:59:59',
    periods: [period('may', '2026-05-18', '2026-05-22'), period('june', '2026-06-15', '2026-06-19'), period('july', '2026-07-13', '2026-07-17')]
  })
  const home = await launch(app)
  await tap(app, home, 'onDayTap', { date: '2026-07-20' })
  await tap(app, home, 'nextMonth')
  assert.equal(app.rendered(home).selectedDate, '2026-08-20')
  assert.equal(app.rendered(home).homeStatus.countdownText, '距今约 10 天')
  await tap(app, home, 'openMonthPicker')
  app.hide()
  await app.advance(2000)
  app.show()
  await app.settle()
  const data = app.rendered(home)
  assert.deepEqual(data.jumpMonths.filter(item => item.isRealTodayMonth).map(item => item.value), [7])
  assert.equal(data.homeStatus.countdownText, '距今约 9 天')
  assert.deepEqual(marked(app, home, 'today'), ['2026-08-01'])
  assert.deepEqual(marked(app, home, 'selected'), ['2026-08-20'])
  await closeSheet(app, home, 'monthPicker')
  await tap(app, home, 'onDayTap', { date: '2026-08-20' })
  assert.equal(sheet(app, home, 'dayActions').mounted, false)
  await tap(app, home, 'onDayTap', { date: '2026-08-20' })
  assert.deepEqual(app.rendered(home).selectedDayDetail.actions, [])
  await closeSheet(app, home, 'dayActions')
  await day(app, home, '2026-08-01')
  assert.equal(app.rendered(home).homeStatus.countdownText, '还有 9 天')
  assert.deepEqual(app.rendered(home).selectedDayDetail.actions.map(item => item.label), ['记经期', '快速记一次', '记欢乐时光'])
})

test('Jade holds a month-only landing across midnight until today resumes following', async t => {
  const app = homeApp(t, { now: '2026-01-31T23:59:59' })
  const home = await launch(app)
  await swipe(app, home, -80)
  assert.equal(app.rendered(home).selectedDate, '2026-02-28')
  app.hide()
  await app.advance(2000)
  app.show()
  await app.settle()
  assert.deepEqual(marked(app, home, 'today'), ['2026-02-01'])
  assert.deepEqual(marked(app, home, 'selected'), ['2026-02-28'])
  assert.equal(visible('back-today-inline', app.rendered(home)), true)
  await tap(app, home, 'nextMonth')
  assert.equal(app.rendered(home).selectedDate, '2026-03-31')
  await tap(app, home, 'jumpToToday')
  assert.equal(app.rendered(home).selectedDate, '2026-02-01')
  app.hide()
  await app.advance(24 * 60 * 60 * 1000)
  app.show()
  await app.settle()
  assert.equal(app.rendered(home).selectedDate, '2026-02-02')
  assert.equal(visible('back-today-inline', app.rendered(home)), false)
})

test('returning on a later day updates status and editor dates even when cloud records are unchanged', async t => {
  const app = homeApp(t, { now: '2026-06-24T12:00:00+08:00', periods: [period('live', '2026-06-20', '', 'ongoing')] })
  const home = await launch(app)
  assert.equal(app.rendered(home).homeStatus.text, '经期第 5 天')
  assert.equal(Object.hasOwn(app.rendered(home), 'ongoingCompletionReminder'), false)
  const listCalls = () => app.cloud.calls.filter(call => call.name === 'dataOp' && call.data.action === 'list')
  const before = listCalls().length
  app.hide()
  await app.advance(24 * 60 * 60 * 1000)
  app.show()
  await app.settle()
  assert.deepEqual(listCalls().slice(before).map(call => call.data.collection), ['periods', 'memories'])
  const data = app.rendered(home)
  assert.equal(data.homeStatus.text, '经期第 6 天 · 比预期多 1 天')
  assert.equal(data.periodQuickLabel, '经期第 6 天 · 记结束')
  assert.equal(Object.hasOwn(data, 'ongoingCompletionReminder'), false)
  assert.deepEqual(data.days.filter(item => item.isToday).map(item => item.date), ['2026-06-25'])
  assert.equal(data.syncStatusVisible, false)

  await tap(app, home, 'quickMemory')
  assert.equal(navigation(app).at(-1), '/pages/memory/edit/edit?date=2026-06-25')
  assert.equal(app.rendered(app.currentPage).date, '2026-06-25')
  assert.equal(app.rendered(app.currentPage).maxDate, '2026-06-25')
  await back(app)
  await tap(app, home, 'quickPeriod')
  assert.equal(navigation(app).at(-1), '/pages/period/edit/edit?id=live&startDate=2026-06-20&endDate=2026-06-25&status=known-end&intent=complete')
  assert.equal(app.rendered(app.currentPage).status, 'known-end')
  assert.equal(app.rendered(app.currentPage).endDate, '2026-06-25')
  assert.equal(app.rendered(app.currentPage).maxDate, '2026-06-25')
})

test('day titles and quick entries keep the rendered today across midnight until the next calendar projection', async t => {
  // Match the calendar's host-local midnight in both UTC CI and local DevTools.
  const app = homeApp(t, { now: '2026-12-31T23:59:59', periods: [period('live', '2026-12-25', '', 'ongoing')] })
  const home = await launch(app)
  assert.equal(app.rendered(home).homeStatus.text, '经期第 7 天 · 比预期多 2 天')
  await app.advance(2000)
  await day(app, home, '2026-12-31')
  assert.equal(app.rendered(home).selectedDateLabel, '12月31⁠日 周四')
  assert.equal(app.rendered(home).selectedDayDetail.periods[0].range, '12月25⁠日–12月31⁠日（进行中）')
  await closeSheet(app, home, 'dayActions')
  await tap(app, home, 'quickPeriod')
  assert.equal(navigation(app).at(-1), '/pages/period/edit/edit?id=live&startDate=2026-12-25&endDate=2026-12-31&status=known-end&intent=complete')
  await back(app)
  assert.deepEqual(marked(app, home, 'selected'), ['2027-01-01'])
  assert.deepEqual(marked(app, home, 'today'), ['2027-01-01'])
  assert.equal(app.rendered(home).showBackToToday, false)
  await tap(app, home, 'prevMonth')
  assert.equal(app.rendered(home).selectedDate, '2026-12-01')
  await tap(app, home, 'nextMonth')
  const january = app.rendered(home)
  assert.equal(january.selectedDate, '2027-01-01')
  assert.equal(january.showBackToToday, false)
  assert.equal(january.homeStatus.text, '经期第 8 天 · 比预期多 3 天')
  assert.deepEqual(january.days.filter(item => item.isToday).map(item => item.date), ['2027-01-01'])
  assert.equal(january.periodQuickLabel, '经期第 8 天 · 记结束')
  await tap(app, home, 'quickMemory')
  assert.equal(navigation(app).at(-1), '/pages/memory/edit/edit?date=2027-01-01')
})

function acrossMidnight(action) {
  const Clock = global.Date
  let todayReads = 0
  function MidnightDate(...args) {
    if (args.length) return new Clock(...args)
    return new Clock(todayReads++ === 0 ? '2026-12-31T23:59:59' : '2027-01-01T00:00:00')
  }
  MidnightDate.prototype = Clock.prototype
  Object.setPrototypeOf(MidnightDate, Clock)
  try {
    global.Date = MidnightDate
    action()
  } finally {
    global.Date = Clock
  }
  assert.equal(todayReads, 1)
}

test('Jade reveals a preloaded calendar with one sample even across New Year', async t => {
  const app = homeApp(t, { now: '2026-12-31T23:59:59' })
  await launch(app)
  acrossMidnight(() => app.launch('/pages/index/index'))
  await app.settle()
  const home = app.currentPage
  assert.equal(calendarFrames(home), 1)
  assert.deepEqual(marked(app, home, 'today'), ['2026-12-31'])
  assert.equal(app.rendered(home).selectedDate, '2026-12-31')
})

test('Jade uses one date for the today button, month picker and future restrictions', async t => {
  const app = homeApp(t, { now: '2026-12-31T23:59:59' })
  const home = await launch(app)
  await tap(app, home, 'prevMonth')
  await tap(app, home, 'openMonthPicker')
  acrossMidnight(() => app.dispatch(home, 'jumpToToday'))
  await app.settle()
  const data = app.rendered(home)
  assert.equal(data.selectedDate, '2026-12-31')
  assert.deepEqual(data.jumpMonths.filter(item => item.isRealTodayMonth).map(item => item.value), [11])
  await app.advance(200)
  await tap(app, home, 'openSelectedDay')
  assert.deepEqual(app.rendered(home).selectedDayDetail.actions.map(item => item.label), ['记经期', '快速记一次', '记欢乐时光'])
})

test('a calendar render samples today once even when the system clock crosses midnight during projection', async t => {
  const app = homeApp(t, { now: '2026-12-31T23:59:59', periods: [period('live', '2026-12-25', '', 'ongoing')] })
  const home = await launch(app)
  acrossMidnight(() => app.dispatch(home, 'nextMonth'))
  await app.settle()
  const data = app.rendered(home)
  assert.equal(data.showBackToToday, true)
  assert.equal(data.homeStatus.text, '经期第 7 天 · 比预期多 2 天')
  assert.equal(data.periodQuickLabel, '经期第 7 天 · 记结束')
  assert.deepEqual(data.days.filter(item => item.isToday), [])
  await day(app, home, '2027-01-01')
  assert.equal(app.rendered(home).selectedDateLabel, '2027年1月1⁠日 周五')
  assert.equal(app.rendered(home).selectedDateIsFuture, true)
  assert.deepEqual(app.rendered(home).selectedDayDetail.actions, [])
})

test('a short ongoing period has no overdue suffix and only its own editor save writes', async t => {
  const app = homeApp(t, { periods: [period('p2', '2026-06-24', '', 'ongoing')] })
  const home = await launch(app)
  assert.equal(app.rendered(home).homeStatus.text, '经期第 3 天')
  assert.equal(Object.hasOwn(app.rendered(home), 'ongoingCompletionReminder'), false)
  await confirmInEditor(app, { collection: 'periods', mode: 'update', before: period('p2', '2026-06-24', '', 'ongoing'), record: period('p2', '2026-06-24', '2026-06-26') })
  assert.equal(app.storage.ongoingPeriodReminderShown, undefined)
  assert.deepEqual(app.cloud.calls.filter(call => call.name === 'dataOp' && call.data.action !== 'list').map(call => call.data.action), ['update'], 'only the member\'s own save writes')
})

test('settings density changes resize a real six-row calendar on return before cloud responses', async t => {
  const app = homeApp(t, { now: '2026-08-15T12:00:00+08:00', storage: { roomCode: 'ROOM01', calendarDensity: 'full' }, windowInfo: { windowWidth: 375, windowHeight: 619 } })
  const home = await launch(app)
  assert.equal(Math.ceil(app.rendered(home).days.length / 7), 6)
  assert.ok(legendClasses(app.rendered(home)).includes('calendar-density-full'))
  assert.ok(actionSampleClasses(app.rendered(home)).includes('calendar-density-full'))
  assert.equal(attr('calendar-grid', 'style', app.rendered(home)), '--calendar-row-height: 79.5px')
  assert.equal(classes('calendar-grid', app.rendered(home)).includes('calendar-info-merged'), false)
  app.cloud.when('getMyRoom').reply({ code: 0, room: { roomCode: 'ROOM01', status: 'waiting' } })
  app.wx.switchTab({ url: '/pages/settings/settings' })
  await app.settle()
  await tap(app, app.currentPage, 'setCalendarDensity', { density: 'compact' })
  assert.equal(app.storage.calendarDensity, 'compact')
  const pending = listRoute(app, 'periods').defer()
  const densityPatchStart = home.setDataCalls.length
  app.wx.switchTab({ url: '/pages/index/index' })
  await app.settle()
  assert.equal(app.currentPage, home)
  assert.ok(classes('calendar-grid', app.rendered(home)).includes('calendar-density-compact'))
  assert.ok(legendClasses(app.rendered(home)).includes('calendar-density-compact'))
  assert.ok(actionSampleClasses(app.rendered(home)).includes('calendar-density-compact'))
  const densityPatches = home.setDataCalls.slice(densityPatchStart).filter(patch => patch.calendarDensity === 'compact')
  assert.ok(densityPatches.length > 0, 'the density change is submitted')
  for (const patch of densityPatches) {
    assert.equal(Object.hasOwn(patch, 'legendItems'), false, 'density changes do not resend legend items')
    assert.equal(Object.hasOwn(patch, 'periodBandSample'), false, 'density changes do not resend the band sample')
  }
  assert.ok(classes('calendar-grid', app.rendered(home)).includes('calendar-info-merged'))
  assert.equal(app.rendered(home).partnerInvite, true, 'the waiting invitation keeps using the shared slot during the density change')
  assert.equal(attr('calendar-grid', 'style', app.rendered(home)), '--calendar-row-height: 58px')
  pending.resolve(success([]))
  await app.settle()
  assert.equal(attr('calendar-grid', 'style', app.rendered(home)), '--calendar-row-height: 58px')
  app.wx.setStorageSync('calendarDensity', 'invalid')
  app.hide(); app.show(); await app.settle()
  assert.ok(classes('calendar-grid', app.rendered(home)).includes('calendar-density-compact'))
})

test('homepage renders safe-area insets and keeps its navbar fallback without a capsule rectangle', async t => {
  const app = homeApp(t)
  app.wx.getMenuButtonBoundingClientRect = () => null
  const home = await launch(app)
  const style = attr('page', 'style', app.rendered(home))
  assert.match(style, /--safe-top: 44px/)
  assert.match(style, /--safe-bottom: 34px/)
  assert.match(style, /--nav-bar-height: 84px/)
  assert.match(style, /--capsule-right: 94px/)
})

test('homepage decorations resume before pending cloud responses and pause on hide', async t => {
  const app = homeApp(t)
  const pending = listRoute(app, 'periods').defer()
  const home = await launch(app)
  assert.equal(classes('page', app.rendered(home)).includes('page-hidden'), false)
  app.hide(); app.hide(); await app.settle()
  assert.equal(classes('page', app.rendered(home)).includes('page-hidden'), true)
  app.show(); app.show(); await app.settle()
  assert.equal(classes('page', app.rendered(home)).includes('page-hidden'), false)
  assert.equal(app.rendered(home).loading, true)
  pending.resolve(success([]))
  await app.settle()
})

for (const id of Object.keys(openers)) {
  test(`${id} enters in two poses, leaves for the exit duration, and can reopen mid-leave`, async t => {
    const app = homeApp(t, { autoCommit: false })
    const home = await launch(app)
    app.dispatch(home, openers[id], event())
    app.commit(home)
    assert.equal(sheet(app, home, id).pose, 'sheet-closed')
    assert.equal(classes('page', app.rendered(home)).includes('page-obscured'), true)
    assert.equal(app.tabBar.visible, false)
    assert.equal(app.rendered(home).sheetExitGuard, true)
    const calls = app.cloud.calls.length
    home.onPullDownRefresh()
    assert.equal(app.platformCalls.stopPullDownRefresh.length, 1)
    assert.equal(app.cloud.calls.length, calls)
    await app.settle(); app.commit(home)
    assert.equal(sheet(app, home, id).pose, 'sheet-open')
    assert.equal(classes('page', app.rendered(home)).includes('page-obscured'), true)
    assert.equal(app.tabBar.visible, false)
    await tap(app, home, closers[id])
    assert.equal(sheet(app, home, id).pose, 'sheet-leaving')
    await app.advance(199); app.commit(home)
    assert.equal(sheet(app, home, id).pose, 'sheet-leaving')
    assert.equal(app.tabBar.visible, false)
    await app.advance(1); app.commit(home)
    assert.equal(sheet(app, home, id).pose, 'unmounted')
    assert.equal(classes('page', app.rendered(home)).includes('page-obscured'), false)
    assert.equal(app.tabBar.visible, true)
    await openSheet(app, home, id)
    await tap(app, home, closers[id])
    await app.advance(100)
    await openSheet(app, home, id)
    assert.equal(sheet(app, home, id).pose, 'sheet-open')
    await app.advance(200); app.commit(home)
    assert.equal(sheet(app, home, id).pose, 'sheet-open')
    assert.equal(app.tabBar.visible, false)
    assert.deepEqual(navigation(app), [])
  })
}

test('close controls start leaving and remove private content in their first frame, retaining the shell until unmount', async t => {
  const app = homeApp(t, { autoCommit: false })
  const home = await launch(app)
  for (const id of Object.keys(openers)) {
    await openSheet(app, home, id)
    const before = app.rendered(home)
    const start = home.setDataCalls.length
    app.dispatch(home, closers[id])
    const frame = { ...before }
    const patches = home.setDataCalls.slice(start)
    assert.ok(patches.length, `${id} submits its close`)
    for (const patch of patches) {
      Object.assign(frame, patch)
      assert.equal(renderedSheet(frame, id).pose, 'sheet-leaving', `${id} closes in the same frame as its leave pose`)
    }
    app.commit(home)
    assert.equal(sheet(app, home, id).name, renderedSheet(before, id).name)
    if (id === 'dayActions') {
      assert.equal(app.rendered(home).selectedDayDetail, null)
      assert.equal(app.rendered(home).selectedDateSubtitle, before.selectedDateSubtitle)
    }
    await app.advance(200)
    app.commit(home)
    assert.equal(sheet(app, home, id).pose, 'unmounted')
    if (id === 'dayActions') assert.equal(app.rendered(home).selectedDayDetail, null)
  }
})

const privatePanels = { dayActions: 'openSelectedDay', infoSheet: 'openMonthlyRecap' }
function privateHome(t) {
  return homeApp(t, {
    roomStatus: 'paired',
    selectors: { '.sheet-slide-dayActions': { height: 400 }, '.sheet-slide-infoSheet': { height: 400 } },
    periods: [{ ...period('p', '2026-06-03'), note: '私密甲', symptoms: ['headache'], flow: 'heavy', createdByMe: true }],
    memories: [{ ...memory('m', '2026-06-03', '私密乙'), createdByMe: false }]
  })
}

function assertRedacted(data) {
  assert.equal(data.selectedDate, '2026-06-03')
  assert.equal(data.selectedDayDetail, null)
  assert.equal(data.monthlyRecap, null)
  assert.doesNotMatch(JSON.stringify(data), /私密|我记的|TA 记的|经量|头痛|heavy|headache|authorLabel|createdByMe/)
}

async function leavePanel(app, home, id, exit) {
  const { mask, slide } = sheetTags(id)
  if (exit === 'drag') {
    const currentTarget = { dataset: { sheet: id } }
    const touch = { identifier: 1, pageX: 100, pageY: 100 }
    const end = { ...touch, pageY: 240 }
    app.dispatch(home, 'sheetDrag.touchStart', { currentTarget, touches: [touch] })
    app.dispatch(home, 'sheetDrag.touchMove', { currentTarget, touches: [end] })
    await app.advance(80)
    app.dispatch(home, 'sheetDrag.touchEnd', { currentTarget, changedTouches: [end] })
  } else {
    const close = tags.slice(tags.indexOf(slide)).find(tag => tag.classes.includes('sheet-close'))
    const back = tags.find(tag => tag.attrs.bindbeforeleave === 'onSheetSystemBack')
    const handler = { mask: mask.attrs.bindtap, close: close.attrs.bindtap, back: back.attrs.bindbeforeleave }
    app.dispatch(home, handler[exit], event())
  }
  await app.settle()
}

test('day and recap redact on close, mask, drag and system back before any late tap or unmount', async t => {
  const app = privateHome(t)
  const home = await launch(app)
  await tap(app, home, 'onDayTap', { date: '2026-06-03' })
  for (const [id, open] of Object.entries(privatePanels)) {
    const { mask, slide } = sheetTags(id)
    const hidden = (node, data) => expression(node.attrs['aria-hidden'], { sheetPhase: data[id + 'Phase'], sheetCovered: false })
    for (const exit of ['close', 'mask', 'drag', 'back']) {
      await tap(app, home, open)
      const frame = { ...app.rendered(home) }
      assert.match(JSON.stringify(frame), /经量 量多.*头痛/)
      assert.doesNotMatch(JSON.stringify(frame), /私密|我记的|TA 记的/)
      for (const node of [mask, slide]) assert.equal(hidden(node, frame), false)
      const start = home.setDataCalls.length
      await leavePanel(app, home, id, exit)
      assert.equal(sheet(app, home, id).pose, 'sheet-leaving', id + ': ' + exit)
      for (const patch of home.setDataCalls.slice(start)) {
        Object.assign(frame, patch)
        assertRedacted(frame)
        assert.equal(frame.pageObscured, true)
        for (const node of [mask, slide]) assert.equal(hidden(node, frame), true)
      }
      await tap(app, home, 'onDayRecordTap', { kind: 'period', id: 'p' })
      await tap(app, home, 'onDayActionTap', { action: 'memory' })
      await tap(app, home, 'copyMonthlyRecap')
      assert.deepEqual(navigation(app), [])
      assert.deepEqual(app.clipboard, [])
      await app.advance(200)
      assertRedacted(app.rendered(home))
      assert.equal(sheet(app, home, id).mounted, false)
      assert.equal(app.tabBar.visible, true)
    }
  }
})

test('an upper sheet blocks reading and tapping the day below until it unmounts', async t => {
  const app = privateHome(t)
  const home = await launch(app)
  await day(app, home, '2026-06-03')
  const raw = readRaw('pages/index/index.wxml')
  const call = wxmlOpeningTags(raw).find(tag => tag.attrs.data?.includes("sheetId: 'dayActions'"))
  const { slide, mask } = sheetTags('dayActions')
  function checkReading(hidden) {
    const scope = evaluateWxmlExpression(call.attrs.data.slice(1, -1), app.rendered(home))
    for (const node of [slide, mask]) assert.equal(expression(node.attrs['aria-hidden'], { sheetCovered: false, ...scope }), hidden)
  }
  checkReading(false)
  for (const id of ['monthPicker', 'infoSheet']) {
    await openSheet(app, home, id)
    for (const phase of ['sheet-open', 'sheet-leaving']) {
      assert.equal(sheet(app, home, id).pose, phase)
      checkReading(true)
      await tap(app, home, 'onDayRecordTap', { kind: 'period', id: 'p' })
      await tap(app, home, 'onDayActionTap', { action: 'memory' })
      assert.deepEqual(navigation(app), [])
      if (phase === 'sheet-open') await tap(app, home, closers[id])
    }
    await app.advance(200)
    checkReading(false)
  }
  await tap(app, home, 'onDayRecordTap', { kind: 'period', id: 'p' })
  assert.equal(app.rendered(app.currentPage).id, 'p')
})

test('only the open panel accepts edits, dated actions and copies, never a tap queued before reopen', async t => {
  const app = privateHome(t)
  const home = await launch(app)
  await tap(app, home, 'onDayTap', { date: '2026-06-03' })
  for (const [id, open] of Object.entries(privatePanels)) {
    const controls = id === 'dayActions' ? ['period-detail', 'memory-detail', 'detail-delete-btn', 'sheet-action'] : ['copy-recap']
    function sendTaps(data) {
      const detail = data.selectedDayDetail
      for (const name of controls) {
        const node = tagWith(name)
        const item = detail && ({ 'period-detail': detail.periods[0], 'memory-detail': detail.memories[0], 'detail-delete-btn': detail.memories[0], 'sheet-action': detail.actions[0] })[name]
        const dataset = {}
        for (const [key, binding] of Object.entries(node.attrs)) {
          if (key.startsWith('data-')) dataset[key.slice(5)] = renderWxmlAttribute(binding, { ...data, item })
        }
        app.dispatch(home, node.attrs.bindtap, event(dataset))
      }
    }
    app.dispatch(home, open)
    app.commit(home)
    assert.equal(sheet(app, home, id).pose, 'sheet-closed')
    sendTaps(app.rendered(home))
    await app.settle()
    assert.deepEqual(navigation(app), [])
    assert.deepEqual(app.clipboard, [])
    const old = app.rendered(home)
    await tap(app, home, closers[id])
    await tap(app, home, open)
    sendTaps(old)
    await app.settle()
    assert.deepEqual(navigation(app), [])
    assert.deepEqual(app.clipboard, [])
    assert.equal(sheet(app, home, id).pose, 'sheet-open')
    if (id === 'infoSheet') {
      sendTaps(app.rendered(home))
      await app.settle()
      assert.deepEqual(app.clipboard, [app.rendered(home).monthlyRecap.copyText])
    }
    await closeSheet(app, home, id)
  }
})

test('a refresh during leave cannot republish private rows; reopening shows only current details', async t => {
  const app = privateHome(t)
  const home = await launch(app)
  await tap(app, home, 'onDayTap', { date: '2026-06-03' })
  for (const [id, open] of Object.entries(privatePanels)) {
    const pending = listRoute(app, 'memories').defer()
    listRoute(app, 'periods').reply(listed([{ ...period('p-new', '2026-06-03', '2026-06-03'), flow: 'light', symptoms: ['cramps'] }], 'paired'))
    const task = home.onPullDownRefresh()
    await tap(app, home, open)
    await tap(app, home, closers[id])
    const start = home.setDataCalls.length
    const note = '私密新内容' + id
    pending.resolve(listed([memory('new', '2026-06-03', note)], 'paired'))
    await task
    await app.settle()
    assertRedacted(app.rendered(home))
    assert.doesNotMatch(JSON.stringify(home.setDataCalls.slice(start)), /私密|量少|痛经/)
    await tap(app, home, open)
    await app.advance(200)
    assert.equal(sheet(app, home, id).pose, 'sheet-open')
    const data = app.rendered(home)
    if (id === 'dayActions') {
      assert.equal(data.selectedDayDetail.memories[0].recordId, 'new')
      assert.equal(Object.hasOwn(data.selectedDayDetail.memories[0], 'note'), false)
      assert.match(data.selectedDayDetail.periods[0].metaText, /量少.*痛经/)
    } else {
      assert.match(data.monthlyRecap.copyText, /经量 量少.*痛经/)
      assert.match(data.monthlyRecap.copyText, /欢乐时光：6月3⁠日，日期打点/)
    }
    assert.doesNotMatch(JSON.stringify(data), /私密/)
    await closeSheet(app, home, id)
  }
})

test('background and tab switches discard private panels before hiding and retain the selection on return', async t => {
  const app = privateHome(t)
  const home = await launch(app)
  await tap(app, home, 'onDayTap', { date: '2026-06-03' })
  app.cloud.when('getMyRoom').reply({ code: 0, room: { roomCode: 'ROOM01', status: 'paired' } })
  for (const [id, open] of Object.entries(privatePanels)) {
    for (const switchTab of [false, true]) {
      await tap(app, home, open)
      const frame = { ...app.rendered(home) }
      assert.match(JSON.stringify(frame), /经量 量多.*头痛/)
      assert.doesNotMatch(JSON.stringify(frame), /私密|我记的|TA 记的/)
      const start = home.setDataCalls.length
      if (switchTab) app.wx.switchTab({ url: '/pages/settings/settings' })
      else app.hide()
      await app.settle()
      assertRedacted(Object.assign(frame, home.setDataCalls[start]))
      assert.equal(app.rendered(home).pageHidden, true)
      assert.equal(sheet(app, home, id).mounted, false)
      await tap(app, home, open)
      assertRedacted(app.rendered(home))
      if (switchTab) app.wx.switchTab({ url: '/pages/index/index' })
      else app.show()
      await app.settle()
      assertRedacted(app.rendered(home))
      assert.equal(app.rendered(home).pageObscured, false)
      assert.equal(app.tabBar.visible, true)
    }
  }
})

test('relaunch cancels pending private panel exits without unlocking the next home', async t => {
  const app = privateHome(t)
  const home = await launch(app)
  await day(app, home, '2026-06-03')
  await tap(app, home, 'closeDayActions')
  const replacement = await launch(app)
  await tap(app, replacement, 'openMonthlyRecap')
  await app.advance(200)
  assert.equal(sheet(app, replacement, 'infoSheet').pose, 'sheet-open')
  assert.equal(app.tabBar.visible, false)
  await closeSheet(app, replacement, 'infoSheet')
  assert.equal(app.tabBar.visible, true)
})

test('loss of Room access while reading dismisses private panels and prevents late reopening', async t => {
  for (const [id, open] of Object.entries(privatePanels)) {
    const app = privateHome(t)
    const home = await launch(app)
    const denied = { code: -1, errorCode: 'ROOM_ACCESS_DENIED' }
    app.cloud.when('getMyRoom').reply({ code: 0, room: null })
    const periods = listRoute(app, 'periods').defer()
    const memories = listRoute(app, 'memories').defer()
    const task = home.onPullDownRefresh()
    await tap(app, home, 'onDayTap', { date: '2026-06-03' })
    await tap(app, home, open)
    assert.match(JSON.stringify(app.rendered(home)), /经量 量多.*头痛/)
    assert.doesNotMatch(JSON.stringify(app.rendered(home)), /私密|我记的|TA 记的/)
    periods.resolve(denied)
    memories.resolve(denied)
    await task
    await app.settle()
    assert.equal(app.rendered(home).noRoom, true)
    assert.equal(sheet(app, home, id).mounted, false)
    await tap(app, home, open)
    assert.equal(app.rendered(home).selectedDate, '2026-06-26')
    assert.equal(app.rendered(home).pageObscured, false)
    assert.equal(app.rendered(home).selectedDayDetail, null)
    assert.equal(app.rendered(home).monthlyRecap, null)
    assert.doesNotMatch(JSON.stringify(app.rendered(home)), /私密|我记的|TA 记的|经量|头痛/)
  }
})

test('open and leaving sheets suppress pull-down sync and immediately stop native refresh', async t => {
  const app = homeApp(t)
  const home = await launch(app)
  for (const [index, id] of Object.keys(openers).entries()) {
    await openSheet(app, home, id)
    const callsBeforePull = app.cloud.calls.length
    await home.onPullDownRefresh()
    await app.settle()
    assert.equal(app.cloud.calls.length, callsBeforePull, `${id} open starts no records sync`)
    assert.equal(app.platformCalls.stopPullDownRefresh.length, index * 2 + 1, `${id} open stops native refresh immediately`)

    app.dispatch(home, closers[id])
    await app.settle()
    assert.equal(sheet(app, home, id).pose, 'sheet-leaving')
    await home.onPullDownRefresh()
    await app.settle()
    assert.equal(app.cloud.calls.length, callsBeforePull, `${id} leaving starts no records sync`)
    assert.equal(app.platformCalls.stopPullDownRefresh.length, index * 2 + 2, `${id} leaving stops native refresh immediately`)
    await app.advance(200)
    app.commit(home)
  }
})

for (const reducedMotion of [false, true]) {
  test(`sheets restore native tabs only after the last leave, reduced motion ${reducedMotion}`, async t => {
    const app = homeApp(t, { reducedMotion })
    const home = await launch(app)
    assert.equal(app.tabBar.visible, true)
    await openSheet(app, home, 'monthPicker')
    assert.deepEqual(app.tabBar.calls.at(-1), { visible: false, animation: !reducedMotion })
    app.hide(); app.show(); await app.settle()
    assert.equal(app.tabBar.visible, false)
    await openSheet(app, home, 'dayActions')
    await closeSheet(app, home, 'monthPicker')
    assert.equal(app.tabBar.visible, false)
    assert.equal(classes('page', app.rendered(home)).includes('page-obscured'), true)
    await closeSheet(app, home, 'dayActions')
    assert.deepEqual(app.tabBar.calls.at(-1), { visible: true, animation: !reducedMotion })
    await openSheet(app, home, 'infoSheet')
    app.wx.reLaunch({ url: '/pages/index/index' })
    await app.settle()
    assert.equal(app.tabBar.visible, true, 'a new home gives back the shared tab bar')
  })
}

test('system back closes sheets in priority order and remains intercepted through leave', async t => {
  const app = homeApp(t)
  const home = await launch(app)
  for (const id of ['dayActions', 'monthPicker', 'infoSheet']) await openSheet(app, home, id)
  const guard = tags.find(tag => tag.attrs.bindbeforeleave === 'onSheetSystemBack')
  const guardMounted = () => Boolean(expression(guard.attrs['wx:if'], app.rendered(home)))
  const order = ['infoSheet', 'monthPicker', 'dayActions']
  for (let index = 0; index < order.length; index += 1) {
    assert.equal(guardMounted(), true)
    app.dispatch(home, 'onSheetSystemBack')
    app.dispatch(home, 'onSheetSystemBack') // native beforeleave re-entry in the same frame
    await app.settle()
    assert.equal(sheet(app, home, order[index]).pose, 'sheet-leaving')
    for (const lower of order.slice(index + 1)) assert.equal(sheet(app, home, lower).pose, 'sheet-open')
    assert.equal(guardMounted(), true)
    await app.advance(200)
    assert.equal(sheet(app, home, order[index]).pose, 'unmounted')
  }
  assert.equal(guardMounted(), false)
  assert.equal(app.currentPage, home)
  assert.deepEqual(app.navigation.map(call => call.method), ['reLaunch'])
})

test('overlapping sheets and repeated system back keep lower sheets covered until their own leave', async t => {
  const app = homeApp(t, { autoCommit: false, periods: [period('p1', '2026-04-28', '2026-05-02'), period('p2', '2026-05-26', '2026-05-30')] })
  const home = await launch(app)
  const tabCalls = app.tabBar.calls.length
  for (const id of ['dayActions', 'monthPicker', 'infoSheet']) await openSheet(app, home, id)
  app.commit(home)
  for (const id of ['infoSheet', 'monthPicker', 'dayActions']) assert.equal(sheet(app, home, id).pose, 'sheet-open')
  assert.equal(classes('page', app.rendered(home)).includes('page-obscured'), true)

  app.dispatch(home, 'onSheetSystemBack')
  app.dispatch(home, 'onSheetSystemBack')
  await app.settle(); app.commit(home)
  assert.equal(sheet(app, home, 'infoSheet').pose, 'sheet-leaving')
  assert.equal(sheet(app, home, 'monthPicker').pose, 'sheet-open')
  assert.equal(calendarAnimation(app, home, 'emphasis'), 'calendar-emphasis-predict-a')
  app.dispatch(home, 'onSheetSystemBack')
  await app.settle(); app.commit(home)
  assert.equal(sheet(app, home, 'monthPicker').pose, 'sheet-leaving')
  assert.equal(sheet(app, home, 'dayActions').pose, 'sheet-open')
  await app.advance(200); app.commit(home)
  for (const id of ['infoSheet', 'monthPicker']) assert.equal(sheet(app, home, id).pose, 'unmounted')
  assert.equal(classes('page', app.rendered(home)).includes('page-obscured'), true)
  assert.equal(app.tabBar.visible, false)

  app.dispatch(home, 'onSheetSystemBack')
  await app.settle(); app.commit(home)
  assert.equal(sheet(app, home, 'dayActions').pose, 'sheet-leaving')
  await app.advance(199); app.commit(home)
  assert.equal(app.rendered(home).sheetExitGuard, true)
  assert.equal(app.tabBar.visible, false)
  await app.advance(1); app.commit(home)
  assert.equal(sheet(app, home, 'dayActions').pose, 'unmounted')
  assert.equal(app.rendered(home).sheetExitGuard, false)
  assert.equal(classes('page', app.rendered(home)).includes('page-obscured'), false)
  assert.deepEqual(app.tabBar.calls.slice(tabCalls), [{ visible: false, animation: true }, { visible: true, animation: true }])
  assert.equal(app.currentPage, home)
  assert.deepEqual(app.navigation.map(call => call.method), ['reLaunch'])
})

test('information sheets open directly as named content and recap can reopen during leave', async t => {
  const app = homeApp(t, { autoCommit: false })
  const home = await launch(app)
  const monthBefore = [app.rendered(home).year, app.rendered(home).month]
  await tap(app, home, 'openPredictionSheet')
  assert.equal(sheet(app, home, 'infoSheet').name, '预测说明')
  await tap(app, home, 'closeInfoSheet')
  await tap(app, home, 'openMonthlyRecap')
  assert.equal(sheet(app, home, 'infoSheet').pose, 'sheet-open')
  assert.equal(sheet(app, home, 'infoSheet').name, '本月小结')
  await closeSheet(app, home, 'infoSheet')
  for (const [handler, name] of [['openLegendSheet', '日历图例'], ['openPredictionSheet', '预测说明'], ['openMonthlyRecap', '本月小结']]) {
    await tap(app, home, handler)
    assert.equal(sheet(app, home, 'infoSheet').pose, 'sheet-open')
    assert.equal(sheet(app, home, 'infoSheet').name, name)
    assert.equal(sheet(app, home, 'infoSheet').maskName, `关闭${name}`)
    assert.equal(classes('page', app.rendered(home)).includes('page-obscured'), true)
    assert.equal(app.tabBar.visible, false)
    if (handler === 'openLegendSheet') assert.ok(app.rendered(home).legendItems.some(item => item.title === '欢乐时光'))
    if (handler === 'openPredictionSheet') assert.ok(app.rendered(home).predictionExplanation.summary)
    await tap(app, home, 'closeInfoSheet')
    assert.equal(sheet(app, home, 'infoSheet').pose, 'sheet-leaving')
    assert.equal(sheet(app, home, 'infoSheet').name, name)
    await app.advance(200); app.commit(home)
    assert.equal(sheet(app, home, 'infoSheet').mounted, false)
  }
  assert.deepEqual([app.rendered(home).year, app.rendered(home).month], monthBefore)
  assert.deepEqual(navigation(app), [])
  assert.equal(app.wx.modals.length, 0)
  assert.equal(app.wx.actionSheets.length, 0)
})

test('only the monthly recap information sheet shows the browsed year and month', async t => {
  const app = homeApp(t, { now: '2026-11-08T12:00:00+08:00' })
  const home = await launch(app)
  for (const [handler, expected] of [
    ['openLegendSheet', ''],
    ['openPredictionSheet', ''],
    ['openMonthlyRecap', '2026年11月']
  ]) {
    await tap(app, home, handler)
    assert.equal(infoSheetSubtitle(app.rendered(home)), expected)
    await closeSheet(app, home, 'infoSheet')
  }
})

for (const id of Object.keys(openers)) {
  test(`${id} real WXS drag uses speed, distance and direction`, async t => {
    const app = homeApp(t, { selectors: { [`.sheet-slide-${id}`]: { height: 400 } } })
    const home = await launch(app)
    for (const [dy, elapsed, closes] of [[12, 60, true], [101, 10000, true], [40, 1000, false], [-120, 50, false]]) {
      await openSheet(app, home, id)
      const touch = { identifier: 1, pageX: 100, pageY: 100 }
      const currentTarget = { dataset: { sheet: id } }
      app.dispatch(home, 'sheetDrag.touchStart', { currentTarget, touches: [touch] })
      app.dispatch(home, 'sheetDrag.touchMove', { currentTarget, touches: [{ ...touch, pageY: 100 + dy }] })
      await app.advance(elapsed)
      app.dispatch(home, 'sheetDrag.touchEnd', { currentTarget, changedTouches: [{ ...touch, pageY: 100 + dy }] })
      await app.settle()
      assert.equal(sheet(app, home, id).pose, closes ? 'sheet-leaving' : 'sheet-open')
      await app.advance(16)
      assert.equal(app.viewStyle(home, `.sheet-slide-${id}`).transform, '', 'the real WXS change binding clears the drag displacement')
      assert.equal(app.viewStyle(home, `.sheet-slide-${id}`).transition, '')
      await app.advance(200)
      assert.equal(sheet(app, home, id).mounted, !closes)
      if (!closes) await closeSheet(app, home, id)
    }
  })
}

test('real WXS sheet release uses the latest 80ms for pause-then-flick and upward reversal', async t => {
  const app = homeApp(t, { selectors: { '.sheet-slide-monthPicker': { height: 400 } } })
  const home = await launch(app)
  const currentTarget = { dataset: { sheet: 'monthPicker' } }
  const touch = { identifier: 1, pageX: 100, pageY: 100 }
  const dispatch = (handler, pageY, timeStamp, changed = false) => {
    app.dispatch(home, handler, {
      currentTarget,
      [changed ? 'changedTouches' : 'touches']: [{ ...touch, pageY }],
      timeStamp
    })
  }

  await openSheet(app, home, 'monthPicker')
  dispatch('sheetDrag.touchStart', 100, 1000)
  dispatch('sheetDrag.touchMove', 140, 1100)
  dispatch('sheetDrag.touchMove', 150, 2020)
  dispatch('sheetDrag.touchMove', 170, 2040)
  dispatch('sheetDrag.touchEnd', 190, 2060, true)
  await app.settle()
  assert.equal(sheet(app, home, 'monthPicker').pose, 'sheet-leaving', 'a fresh downward flick closes after a long stationary hold')
  await app.advance(200)

  await openSheet(app, home, 'monthPicker')
  dispatch('sheetDrag.touchStart', 100, 3000)
  dispatch('sheetDrag.touchMove', 260, 3100)
  dispatch('sheetDrag.touchMove', 250, 3120)
  dispatch('sheetDrag.touchEnd', 220, 3140, true)
  await app.settle()
  assert.equal(sheet(app, home, 'monthPicker').pose, 'sheet-open', 'an upward release faster than -0.08 px/ms cancels a pull that remains beyond the distance threshold')
  await app.advance(16)
  assert.equal(app.viewStyle(home, '.sheet-slide-monthPicker').transform, '')
  await closeSheet(app, home, 'monthPicker')
})

test('real WXS same-frame A→B→A resets keep each sheet latest clear signal', async t => {
  const app = homeApp(t, {
    selectors: {
      '.sheet-slide-monthPicker': { height: 400 },
      '.sheet-slide-infoSheet': { height: 400 },
      '.sheet-slide-dayActions': { height: 400 }
    }
  })
  const home = await launch(app)
  await openSheet(app, home, 'monthPicker')
  await openSheet(app, home, 'infoSheet')
  await openSheet(app, home, 'dayActions')

  const startDrag = (id, dy, timeStamp) => {
    const currentTarget = { dataset: { sheet: id } }
    const touch = { identifier: 1, pageX: 100, pageY: 100 }
    app.dispatch(home, 'sheetDrag.touchStart', { currentTarget, touches: [touch], timeStamp })
    app.dispatch(home, 'sheetDrag.touchMove', { currentTarget, touches: [{ ...touch, pageY: 100 + dy }], timeStamp })
    return { currentTarget, touch }
  }
  const resetDrag = (id, dy, timeStamp) => {
    const { currentTarget, touch } = startDrag(id, dy, timeStamp)
    app.dispatch(home, 'sheetDrag.touchCancel', { currentTarget, changedTouches: [{ ...touch, pageY: 100 + dy }], timeStamp })
  }

  resetDrag('monthPicker', 40, 1000)
  const closing = startDrag('infoSheet', 140, 2000)
  app.dispatch(home, 'sheetDrag.touchEnd', {
    currentTarget: closing.currentTarget,
    changedTouches: [{ ...closing.touch, pageY: 240 }],
    timeStamp: 2100
  })
  resetDrag('monthPicker', 80, 3000)
  resetDrag('dayActions', 60, 4000)

  assert.equal(app.viewStyle(home, '.sheet-slide-monthPicker').transform, 'translateY(80px)')
  assert.equal(app.viewStyle(home, '.sheet-slide-infoSheet').transform, 'translateY(140px)')
  assert.equal(app.viewStyle(home, '.sheet-slide-dayActions').transform, 'translateY(60px)')
  app.commit(home)
  await app.advance(16)

  assert.deepEqual([
    app.viewStyle(home, '.sheet-slide-monthPicker').transform,
    app.viewStyle(home, '.sheet-slide-infoSheet').transform,
    app.viewStyle(home, '.sheet-slide-dayActions').transform
  ], ['', '', ''], 'no same-frame clear may be overwritten by another sheet or an older reset')
  assert.deepEqual(home.data.sheetDragClear, {
    confirmation: { token: 0, action: '', sheet: 'confirmation' },
    monthPicker: { token: 2, action: 'reset', sheet: 'monthPicker' },
    dayActions: { token: 1, action: 'reset', sheet: 'dayActions' },
    infoSheet: { token: 1, action: 'close', sheet: 'infoSheet' }
  })
  assert.equal(sheet(app, home, 'monthPicker').pose, 'sheet-open')
  assert.equal(sheet(app, home, 'dayActions').pose, 'sheet-open')
  assert.equal(sheet(app, home, 'infoSheet').pose, 'sheet-leaving')
})

test('real WXS reset RAF checks sheet token and instance against newer gestures', async t => {
  const app = homeApp(t, {
    selectors: {
      '.sheet-slide-monthPicker': { height: 400 },
      '.sheet-slide-infoSheet': { height: 400 }
    }
  })
  const home = await launch(app)
  await openSheet(app, home, 'monthPicker')
  await openSheet(app, home, 'infoSheet')

  const startDrag = (id, dy, timeStamp) => {
    const currentTarget = { dataset: { sheet: id } }
    const touch = { identifier: 1, pageX: 100, pageY: 100 }
    app.dispatch(home, 'sheetDrag.touchStart', { currentTarget, touches: [touch], timeStamp })
    app.dispatch(home, 'sheetDrag.touchMove', { currentTarget, touches: [{ ...touch, pageY: 100 + dy }], timeStamp })
    return { currentTarget, touch }
  }
  const cancelDrag = (id, dy, timeStamp) => {
    const { currentTarget, touch } = startDrag(id, dy, timeStamp)
    app.dispatch(home, 'sheetDrag.touchCancel', {
      currentTarget,
      changedTouches: [{ ...touch, pageY: 100 + dy }],
      timeStamp
    })
  }

  cancelDrag('monthPicker', 40, 1000)
  app.commit(home)
  startDrag('monthPicker', 80, 2000)
  await app.advance(16)
  assert.equal(
    app.viewStyle(home, '.sheet-slide-monthPicker').transform,
    'translateY(80px)',
    'touchStart invalidates the old RAF instead of letting it clear the new transform'
  )

  app.dispatch(home, 'sheetDrag.touchCancel', {
    currentTarget: { dataset: { sheet: 'monthPicker' } },
    changedTouches: [{ identifier: 1, pageX: 100, pageY: 180 }],
    timeStamp: 2100
  })
  app.commit(home)
  cancelDrag('monthPicker', 120, 3000)
  app.commit(home)
  await app.advance(16)
  assert.equal(app.viewStyle(home, '.sheet-slide-monthPicker').transform, '', 'the newest same-id reset wins')
  assert.equal(home.data.sheetDragClear.monthPicker.token, 3)

  cancelDrag('monthPicker', 40, 4000)
  app.commit(home)
  cancelDrag('infoSheet', 60, 5000)
  app.commit(home)
  startDrag('monthPicker', 80, 6000)
  await app.advance(16)
  assert.equal(app.viewStyle(home, '.sheet-slide-monthPicker').transform, 'translateY(80px)', 'the new same-id gesture stays intact')
  assert.equal(app.viewStyle(home, '.sheet-slide-infoSheet').transform, '', 'the other sheet still flushes its own reset')
})

test('real WXS sheet touchcancel restores the open pose and clears drag displacement', async t => {
  const app = homeApp(t, { selectors: { '.sheet-slide-monthPicker': { height: 400 } } })
  const home = await launch(app)
  await openSheet(app, home, 'monthPicker')
  const currentTarget = { dataset: { sheet: 'monthPicker' } }
  const touch = { identifier: 1, pageX: 100, pageY: 100 }
  app.dispatch(home, 'sheetDrag.touchStart', { currentTarget, touches: [touch] })
  app.dispatch(home, 'sheetDrag.touchMove', { currentTarget, touches: [{ ...touch, pageY: 240 }] })
  assert.equal(app.viewStyle(home, '.sheet-slide-monthPicker').transform, 'translateY(140px)')
  app.dispatch(home, 'sheetDrag.touchCancel', { currentTarget, changedTouches: [{ ...touch, pageY: 240 }] })
  await app.settle()
  await app.advance(16)
  assert.equal(sheet(app, home, 'monthPicker').pose, 'sheet-open')
  assert.equal(app.viewStyle(home, '.sheet-slide-monthPicker').transform, '')
  const nextTouch = { identifier: 2, pageX: 100, pageY: 100 }
  app.dispatch(home, 'sheetDrag.touchStart', { currentTarget, touches: [nextTouch] })
  await app.advance(100)
  app.dispatch(home, 'sheetDrag.touchEnd', { currentTarget, changedTouches: [{ ...nextTouch, pageY: 300 }] })
  await app.settle()
  assert.equal(sheet(app, home, 'monthPicker').pose, 'sheet-leaving', 'a later gesture is tracked normally')
})

test('real WXS sheet release clears tracking before reading changed touches', async t => {
  const app = homeApp(t, { selectors: { '.sheet-slide-monthPicker': { height: 400 } } })
  const home = await launch(app)
  await openSheet(app, home, 'monthPicker')
  const currentTarget = { dataset: { sheet: 'monthPicker' } }
  const firstTouch = { identifier: 1, pageX: 100, pageY: 100 }
  const nextTouch = { identifier: 2, pageX: 100, pageY: 100 }
  app.dispatch(home, 'sheetDrag.touchStart', { currentTarget, touches: [firstTouch] })
  app.dispatch(home, 'sheetDrag.touchEnd', { currentTarget, changedTouches: [nextTouch] })
  assert.equal(sheet(app, home, 'monthPicker').pose, 'sheet-open')
  app.dispatch(home, 'sheetDrag.touchStart', { currentTarget, touches: [nextTouch] })
  await app.advance(100)
  app.dispatch(home, 'sheetDrag.touchEnd', { currentTarget, changedTouches: [{ ...nextTouch, pageY: 300 }] })
  await app.settle()
  assert.equal(sheet(app, home, 'monthPicker').pose, 'sheet-leaving', 'a missing released touch cannot block the next drag')
})

test('WXS attribute changes reach the view only after render commit and style observations are read-only', async t => {
  const app = homeApp(t, { autoCommit: false, selectors: { '.sheet-slide-monthPicker': { height: 400 } } })
  const home = await launch(app)
  await openSheet(app, home, 'monthPicker')
  const currentTarget = { dataset: { sheet: 'monthPicker' } }
  const touch = { identifier: 1, pageX: 100, pageY: 100 }
  app.dispatch(home, 'sheetDrag.touchStart', { currentTarget, touches: [touch] })
  app.dispatch(home, 'sheetDrag.touchMove', { currentTarget, touches: [{ ...touch, pageY: 140 }] })
  assert.equal(app.viewStyle(home, '.sheet-slide-monthPicker').transform, 'translateY(40px)')
  const observed = app.viewStyle(home, '.sheet-slide-monthPicker')
  observed.transform = 'changed by test'
  assert.equal(app.viewStyle(home, '.sheet-slide-monthPicker').transform, 'translateY(40px)')
  await app.advance(1000)
  app.dispatch(home, 'sheetDrag.touchEnd', { currentTarget, changedTouches: [{ ...touch, pageY: 140 }] })
  await app.advance(16)
  assert.equal(app.viewStyle(home, '.sheet-slide-monthPicker').transform, 'translateY(40px)', 'uncommitted data cannot reset the view')
  app.commit(home)
  await app.advance(16)
  assert.equal(app.viewStyle(home, '.sheet-slide-monthPicker').transform, '')
  assert.equal(sheet(app, home, 'monthPicker').pose, 'sheet-open')
})

function assertCalendarFrames(before, patches) {
  const data = { ...before }
  for (const patch of patches) {
    Object.assign(data, patch)
    const first = data.days.find(item => item.date)?.date
    const expected = `${data.year}-${String(data.month + 1).padStart(2, '0')}-01`
    assert.equal(first, expected, 'each platform render frame pairs its month title with the same month grid')
  }
}

test('Jade restores January 31 after either February until a tap replaces the target day', async t => {
  const app = homeApp(t, { now: '2026-01-15T12:00:00' })
  const home = await launch(app)
  for (const [year, last] of [[2026, '2026-02-28'], [2024, '2024-02-29']]) {
    await selectMonth(app, home, year, 0)
    await tap(app, home, 'onDayTap', { date: year + '-01-31' })
    await tap(app, home, 'nextMonth')
    assert.deepEqual(marked(app, home, 'selected'), [last])
    await swipe(app, home, -80)
    assert.deepEqual(marked(app, home, 'selected'), [year + '-03-31'])
    await selectMonth(app, home, year, 1)
    assert.deepEqual(marked(app, home, 'selected'), [last])
    await tap(app, home, 'onDayTap', { date: year + '-02-20' })
    await tap(app, home, 'nextMonth')
    const date = year + '-03-20'
    assert.deepEqual(marked(app, home, 'selected'), [date])
    await tap(app, home, 'onDayTap', { date })
    assert.equal(sheet(app, home, 'dayActions').mounted, false)
    await tap(app, home, 'onDayTap', { date })
    assert.equal(sheet(app, home, 'dayActions').pose, 'sheet-open')
    await closeSheet(app, home, 'dayActions')
  }
  assert.deepEqual(app.cloud.calls.map(call => call.data.action), ['list', 'list'])
})

test('Jade crosses years by arrow, swipe and picker without reading lists or accepting a cancelled jump', async t => {
  const app = homeApp(t, { now: '2026-12-26T12:00:00' })
  const home = await launch(app)
  await tap(app, home, 'onDayTap', { date: '2026-12-31' })
  await tap(app, home, 'openMonthPicker')
  await tap(app, home, 'shiftJumpYear', { delta: 1 })
  await tap(app, home, 'closeMonthPicker')
  assert.equal(sheet(app, home, 'monthPicker').pose, 'sheet-leaving')
  await tap(app, home, 'selectJumpMonth', { month: 1 })
  await app.advance(200)
  assert.deepEqual(marked(app, home, 'selected'), ['2026-12-31'])
  await tap(app, home, 'onDayTap', { date: '2026-12-31' })
  assert.equal(sheet(app, home, 'dayActions').pose, 'sheet-open')
  await closeSheet(app, home, 'dayActions')
  await tap(app, home, 'nextMonth')
  assert.equal(app.rendered(home).selectedDate, '2027-01-31')
  await swipe(app, home, 80)
  assert.equal(app.rendered(home).selectedDate, '2026-12-31')
  await selectMonth(app, home, 2027, 1)
  assert.equal(app.rendered(home).selectedDate, '2027-02-28')
  await selectMonth(app, home, 2026, 11)
  assert.equal(app.rendered(home).selectedDate, '2026-12-31')
  assert.equal(sheet(app, home, 'dayActions').mounted, false)
  assert.deepEqual(app.cloud.calls.map(call => call.data.action), ['list', 'list'])
})

test('month picker year browsing preserves the active month and one month selection commits once', async t => {
  const app = homeApp(t, { now: '2026-11-08T12:00:00+08:00' })
  const home = await launch(app)
  await tap(app, home, 'openMonthPicker')
  const activeDays = app.rendered(home).days
  const framesBeforeBrowsing = calendarFrames(home)

  await tap(app, home, 'shiftJumpYear', { delta: 1 })
  const browsing = app.rendered(home)
  assert.equal(browsing.jumpYear, 2027)
  assert.deepEqual([browsing.year, browsing.month], [2026, 10])
  assert.deepEqual(browsing.days, activeDays)
  assert.equal(calendarFrames(home), framesBeforeBrowsing, 'browsing a year must not submit a calendar month')
  assert.equal(text('sheet-subtitle', browsing), '2026年11月')
  assert.equal(classes('jump-option', { ...browsing, item: { value: 10 } }).includes('active'), false)
  assert.equal(attr('jump-option', 'aria-checked', { ...browsing, item: { value: 10 } }), 'false')

  await tap(app, home, 'selectJumpMonth', { month: 2 })
  assert.deepEqual([app.rendered(home).year, app.rendered(home).month], [2027, 2])
  assert.equal(calendarFrames(home), framesBeforeBrowsing + 1, 'one selection submits exactly one whole month')
  assert.equal(sheet(app, home, 'monthPicker').pose, 'sheet-leaving')
  assert.equal(classes('jump-option', { ...app.rendered(home), item: { value: 2 } }).includes('active'), true)
})

test('month picker marks the real today month across year browsing and active selection', async t => {
  const app = homeApp(t, { now: '2026-11-08T12:00:00+08:00' })
  const home = await launch(app)
  await tap(app, home, 'openMonthPicker')

  let data = app.rendered(home)
  assert.deepEqual(data.jumpMonths.filter(item => item.isRealTodayMonth).map(item => item.value), [10])
  assert.ok(classes('jump-option', { ...data, item: data.jumpMonths[10] }).includes('active'))
  assert.ok(classes('jump-option', { ...data, item: data.jumpMonths[10] }).includes('real-today'))
  assert.equal(attr('jump-option', 'aria-label', { ...data, item: data.jumpMonths[10] }), '选择11月，本月')

  await tap(app, home, 'shiftJumpYear', { delta: 1 })
  data = app.rendered(home)
  assert.deepEqual(data.jumpMonths.filter(item => item.isRealTodayMonth), [])
  assert.equal(attr('jump-option', 'aria-label', { ...data, item: data.jumpMonths[10] }), '选择11月')

  await tap(app, home, 'shiftJumpYear', { delta: -1 })
  await tap(app, home, 'selectJumpMonth', { month: 2 })
  data = app.rendered(home)
  const currentMonthClasses = classes('jump-option', { ...data, item: data.jumpMonths[10] })
  assert.ok(currentMonthClasses.includes('real-today'))
  assert.equal(currentMonthClasses.includes('active'), false)
  assert.equal(attr('jump-option', 'aria-label', { ...data, item: data.jumpMonths[10] }), '选择11月，本月')
})

test('month button accessible name includes the active year and month', async t => {
  const app = homeApp(t, { now: '2026-11-08T12:00:00+08:00' })
  const home = await launch(app)
  assert.equal(attr('month-title-trigger', 'aria-label', app.rendered(home)), '2026年11月，选择年份和月份')
  await tap(app, home, 'nextMonth')
  assert.equal(attr('month-title-trigger', 'aria-label', app.rendered(home)), '2026年12月，选择年份和月份')
})

test('month selection, arrows, year rollover and back-to-today commit a matching title and grid', async t => {
  const app = homeApp(t, { autoCommit: false, now: '2026-11-08T12:00:00+08:00' })
  const home = await launch(app)
  await selectMonth(app, home, 2019, 10)
  for (const [handler, expected] of [['nextMonth', [2019, 11]], ['nextMonth', [2020, 0]], ['prevMonth', [2019, 11]]]) {
    const before = app.rendered(home)
    const start = home.setDataCalls.length
    app.dispatch(home, handler)
    assertCalendarFrames(before, home.setDataCalls.slice(start))
    app.commit(home)
    assert.deepEqual([app.rendered(home).year, app.rendered(home).month], expected)
  }
  await tap(app, home, 'openMonthPicker')
  assert.equal(app.rendered(home).jumpYear, 2019)
  assert.equal(app.rendered(home).jumpMonth, 11)
  await tap(app, home, 'shiftJumpYear', { delta: 1 })
  await tap(app, home, 'shiftJumpYear', { delta: 1 })
  assert.equal(app.rendered(home).jumpYear, 2021)
  assert.deepEqual([app.rendered(home).year, app.rendered(home).month], [2019, 11])
  for (const [handler, dataset, expected] of [['selectJumpMonth', { month: 11 }, [2021, 11]], ['jumpToToday', {}, [2026, 10]]]) {
    const before = app.rendered(home)
    const start = home.setDataCalls.length
    app.dispatch(home, handler, event(dataset))
    assertCalendarFrames(before, home.setDataCalls.slice(start))
    app.commit(home)
    assert.deepEqual([app.rendered(home).year, app.rendered(home).month], expected)
    assert.equal(sheet(app, home, 'monthPicker').pose, 'sheet-leaving')
    await app.advance(200); app.commit(home)
    await tap(app, home, 'openMonthPicker')
  }
  assert.equal(visible('back-today-inline', app.rendered(home)), false)
  assert.equal(app.wx.modals.length, 0)
  assert.equal(app.wx.actionSheets.length, 0)
})

for (const [year, month, blockedArrow, dx] of [[2001, 0, 'prevMonth', 80], [2035, 11, 'nextMonth', -80]]) {
  test(`month arrows, WXS swipe and year stepper stop quietly at ${year}-${month + 1}`, async t => {
    const app = homeApp(t)
    const home = await launch(app)
    await tap(app, home, 'onDayTap', { date: '2026-06-20' })
    await selectMonth(app, home, year, month)
    const selected = year === 2001 ? '2001-01-20' : '2035-12-20'
    assert.deepEqual(marked(app, home, 'selected'), [selected])
    const arrow = tags.find(tag => tag.attrs.bindtap === blockedArrow)
    assert.equal(renderWxmlAttribute(arrow.attrs['aria-disabled'], app.rendered(home)), 'true')
    assert.ok(renderWxmlClasses(arrow.attrs.class, app.rendered(home)).includes('disabled'))
    const before = app.rendered(home).days
    const frames = calendarFrames(home)
    await tap(app, home, blockedArrow)
    await swipe(app, home, dx)
    assert.equal(calendarFrames(home), frames)
    assert.deepEqual(marked(app, home, 'selected'), [selected])
    assert.equal(sheet(app, home, 'dayActions').mounted, false)
    assert.deepEqual([app.rendered(home).year, app.rendered(home).month], [year, month])
    assert.deepEqual(app.rendered(home).days, before)
    assert.deepEqual(app.wx.toasts, [])
    await tap(app, home, 'openMonthPicker')
    const delta = year === 2001 ? -1 : 1
    const step = tags.find(tag => tag.attrs.bindtap === 'shiftJumpYear' && tag.attrs['data-delta'] === String(delta))
    assert.equal(renderWxmlAttribute(step.attrs['aria-disabled'], app.rendered(home)), 'true')
    await tap(app, home, 'shiftJumpYear', { delta })
    assert.equal(app.rendered(home).jumpYear, year)
    await tap(app, home, 'shiftJumpYear', { delta: -delta })
    assert.equal(app.rendered(home).jumpYear, year - delta)
    await tap(app, home, 'jumpToToday')
    assert.equal(app.rendered(home).selectedDate, '2026-06-26')
    assert.deepEqual(app.cloud.calls.map(call => call.data.action), ['list', 'list'])
    assert.equal(renderWxmlAttribute(arrow.attrs['aria-disabled'], app.rendered(home)), 'false')
  })
}

test('real calendar WXS touchcancel resets without flipping and allows a later swipe', async t => {
  const app = homeApp(t)
  const home = await launch(app)
  const before = app.rendered(home)
  const start = { identifier: 1, pageX: 150, pageY: 200 }
  const end = { ...start, pageX: 50 }
  app.dispatch(home, 'monthSwipe.touchStart', { touches: [start] })
  app.dispatch(home, 'monthSwipe.touchMove', { touches: [end] })
  app.dispatch(home, 'monthSwipe.touchCancel', { changedTouches: [end] })
  await app.settle()
  app.commit(home)
  assert.equal(app.rendered(home).selectedDate, before.selectedDate)
  assert.equal(sheet(app, home, 'dayActions').mounted, false)
  assert.deepEqual([app.rendered(home).year, app.rendered(home).month], [before.year, before.month])
  assert.deepEqual(app.rendered(home).days, before.days)
  await swipe(app, home, -80)
  assert.equal(app.rendered(home).month, before.month + 1)
})

test('real WXS follows horizontal drags at 0.28 damping and springs back below the threshold without flipping', async t => {
  const app = homeApp(t)
  const home = await launch(app)
  const before = app.rendered(home)
  const start = { identifier: 1, pageX: 150, pageY: 200 }
  const move = { ...start, pageX: 110 }
  app.dispatch(home, 'monthSwipe.touchStart', { touches: [start] })
  app.dispatch(home, 'monthSwipe.touchMove', { touches: [move] })
  assert.equal(app.viewStyle(home, '.calendar-days').transform, 'translateX(-11.2px)')
  app.dispatch(home, 'monthSwipe.touchEnd', { changedTouches: [move] })
  const settled = app.viewStyle(home, '.calendar-days')
  assert.equal(settled.transform, 'translateX(0px)')
  assert.match(settled.transition, /var\(--duration-state\)/)
  assert.deepEqual([app.rendered(home).year, app.rendered(home).month], [before.year, before.month])

  const end = { ...start, pageX: 70 }
  app.dispatch(home, 'monthSwipe.touchStart', { touches: [start] })
  app.dispatch(home, 'monthSwipe.touchMove', { touches: [end] })
  assert.equal(app.viewStyle(home, '.calendar-days').transform, 'translateX(-22.4px)')
  app.dispatch(home, 'monthSwipe.touchEnd', { changedTouches: [end] })
  await app.settle()
  app.commit(home)
  assert.equal(app.rendered(home).month, before.month + 1)
  assert.equal(app.viewStyle(home, '.calendar-days').transform, 'translateX(0px)')
})

for (const [year, month, dx] of [[2001, 0, 80], [2035, 11, -80]]) {
  test(`real WXS applies 0.12 edge damping at ${year}-${month + 1} and springs back without crossing the boundary`, async t => {
    const app = homeApp(t)
    const home = await launch(app)
    await selectMonth(app, home, year, month)
    const start = { identifier: 1, pageX: 150, pageY: 200 }
    const end = { ...start, pageX: 150 + dx }
    const dataset = { prevDisabled: year === 2001, nextDisabled: year === 2035 }
    app.dispatch(home, 'monthSwipe.touchStart', { currentTarget: { dataset }, touches: [start] })
    app.dispatch(home, 'monthSwipe.touchMove', { currentTarget: { dataset }, touches: [end] })
    assert.equal(app.viewStyle(home, '.calendar-days').transform, `translateX(${dx * 0.12}px)`)
    app.dispatch(home, 'monthSwipe.touchCancel', { currentTarget: { dataset }, changedTouches: [end] })
    assert.equal(app.viewStyle(home, '.calendar-days').transform, 'translateX(0px)')
    assert.match(app.viewStyle(home, '.calendar-days').transition, /var\(--duration-state\)/)
    assert.deepEqual([app.rendered(home).year, app.rendered(home).month], [year, month])
  })
}

test('reduced-motion calendar swipes never follow the finger and replace the month immediately', async t => {
  const app = homeApp(t, { reducedMotion: true })
  const home = await launch(app)
  const before = app.rendered(home)
  assert.equal(before.calendarReducedMotion, true)
  const start = { identifier: 1, pageX: 150, pageY: 200 }
  const end = { ...start, pageX: 70 }
  app.dispatch(home, 'monthSwipe.touchStart', { currentTarget: { dataset: { reducedMotion: true } }, touches: [start] })
  app.dispatch(home, 'monthSwipe.touchMove', { currentTarget: { dataset: { reducedMotion: true } }, touches: [end] })
  assert.deepEqual(app.viewStyle(home, '.calendar-days'), {})
  app.dispatch(home, 'monthSwipe.touchEnd', { currentTarget: { dataset: { reducedMotion: true } }, changedTouches: [end] })
  await app.settle()
  app.commit(home)
  assert.equal(app.rendered(home).month, before.month + 1)
  assert.equal(app.viewStyle(home, '.calendar-days').transform, 'translateX(0px)')
  assert.equal(app.viewStyle(home, '.calendar-days').transition, 'none')
})

for (const [dx, dy, delta] of [[-49, 0, 1], [49, 0, -1], [-80, 79, 1], [80, 10, -1], [-48, 0, 0], [48, 0, 0], [-49, 49, 0], [-49, 50, 0], [10, 0, 0], [0, 80, 0]]) {
  test(`real calendar WXS swipe (${dx}, ${dy}) changes month by ${delta}`, async t => {
    const app = homeApp(t)
    const home = await launch(app)
    const before = app.rendered(home)
    const start = home.setDataCalls.length
    await swipe(app, home, dx, dy)
    assert.equal(app.rendered(home).month, 5 + delta)
    assertCalendarFrames(before, home.setDataCalls.slice(start))
  })
}

test('month slide continues quick repeats, restarts at the duration and reverses with the grid', async t => {
  const app = homeApp(t, { now: '2026-11-08T12:00:00+08:00' })
  const home = await launch(app)
  const css = readSource(path.join(__dirname, '../app.wxss'), 'utf8')
  const enterMs = Number(/--duration-enter:\s*(\d+)ms/.exec(css)[1])
  assert.equal(calendarAnimation(app, home, 'flip'), '')
  await tap(app, home, 'nextMonth')
  assert.equal(calendarAnimation(app, home, 'flip'), 'calendar-flip-next-a')
  await app.advance(enterMs - 1)
  await swipe(app, home, -80)
  assert.deepEqual([app.rendered(home).year, app.rendered(home).month], [2027, 0])
  assert.equal(calendarAnimation(app, home, 'flip'), 'calendar-flip-next-a')
  await app.advance(1)
  await tap(app, home, 'nextMonth')
  assert.equal(calendarAnimation(app, home, 'flip'), 'calendar-flip-next-b')
  await app.advance(60)
  await tap(app, home, 'prevMonth')
  assert.equal(calendarAnimation(app, home, 'flip'), 'calendar-flip-prev-a')
  await app.advance(60)
  await swipe(app, home, 80)
  assert.equal(calendarAnimation(app, home, 'flip'), 'calendar-flip-prev-a')
  await app.advance(60)
  await tap(app, home, 'nextMonth')
  assert.equal(calendarAnimation(app, home, 'flip'), 'calendar-flip-next-b')
  await selectMonth(app, home, 2027, 3)
  assert.equal(calendarAnimation(app, home, 'flip'), '')
  await tap(app, home, 'prevMonth')
  assert.equal(calendarAnimation(app, home, 'flip'), 'calendar-flip-prev-a')
  await tap(app, home, 'jumpToToday')
  assert.equal(calendarAnimation(app, home, 'flip'), '')
  assert.equal(app.rendered(home).month, 10)
})

test('back-to-today emphasis replays on request and clears on record, month and changed refresh', async t => {
  const app = homeApp(t)
  const home = await launch(app)
  assert.equal(calendarAnimation(app, home, 'emphasis'), '')
  await tap(app, home, 'prevMonth')
  await tap(app, home, 'jumpToToday')
  assert.equal(calendarAnimation(app, home, 'emphasis'), 'calendar-emphasis-today-a')
  await tap(app, home, 'openMonthPicker')
  await tap(app, home, 'jumpToToday')
  assert.equal(calendarAnimation(app, home, 'emphasis'), 'calendar-emphasis-today-b')
  const saved = memory('m1', '2026-06-03')
  await confirmInEditor(app, { collection: 'memories', mode: 'add', record: saved })
  assert.equal(calendarAnimation(app, home, 'emphasis'), '')
  listRoute(app, 'memories').reply(success([saved]))
  await returnHome(app)
  for (const action of ['nextMonth', 'select', 'refresh']) {
    await tap(app, home, 'jumpToToday')
    if (action === 'select') await selectMonth(app, home, 2026, 1)
    else if (action === 'refresh') {
      listRoute(app, 'memories').reply(success([memory('m2', '2026-06-04')]))
      await home.onPullDownRefresh(); await app.settle()
    } else await tap(app, home, action)
    assert.equal(calendarAnimation(app, home, 'emphasis'), '')
  }
})

test('closing real prediction content emphasizes only predicted days and does not replay during leave', async t => {
  const app = homeApp(t, { periods: [period('p1', '2026-04-28', '2026-05-02'), period('p2', '2026-05-26', '2026-05-30')] })
  const home = await launch(app)
  assert.ok(marked(app, home, 'predict').length)
  for (const token of ['a', 'b']) {
    await tap(app, home, 'openPredictionSheet')
    await tap(app, home, 'closeInfoSheet')
    assert.equal(calendarAnimation(app, home, 'emphasis'), `calendar-emphasis-predict-${token}`)
    await tap(app, home, 'closeInfoSheet')
    assert.equal(calendarAnimation(app, home, 'emphasis'), `calendar-emphasis-predict-${token}`)
    await app.advance(200)
  }
  for (const handler of ['openLegendSheet', 'openMonthlyRecap']) {
    await tap(app, home, 'nextMonth'); await tap(app, home, 'prevMonth')
    await tap(app, home, handler)
    await closeSheet(app, home, 'infoSheet')
    assert.equal(calendarAnimation(app, home, 'emphasis'), '')
  }
  await tap(app, home, 'nextMonth')
  assert.deepEqual(marked(app, home, 'predict'), [])
  await tap(app, home, 'openPredictionSheet')
  await closeSheet(app, home, 'infoSheet')
  assert.equal(calendarAnimation(app, home, 'emphasis'), '')
})

test('a saved memory blooms on return, confirmation refresh preserves it, later hiding clears it', async t => {
  const app = homeApp(t, { memories: [memory('m1', '2026-06-02')] })
  const home = await launch(app)
  assert.deepEqual(feedback(app, home), [])
  const saved = memory('m2', '2026-06-10')
  await confirmInEditor(app, { collection: 'memories', mode: 'add', record: saved })
  assert.deepEqual(feedback(app, home), [['2026-06-10', 'record-feedback-memory']])
  listRoute(app, 'memories').reply(success([saved, memory('m1', '2026-06-02')]))
  await returnHome(app)
  assert.equal(app.currentPage, home)
  assert.equal(classes('page', app.rendered(home)).includes('page-hidden'), false)
  assert.deepEqual(feedback(app, home), [['2026-06-10', 'record-feedback-memory']])
  app.hide(); await app.settle()
  assert.deepEqual(feedback(app, home), [])
  app.show(); await app.settle()
  assert.deepEqual(feedback(app, home), [])
})

test('a pending partner arrival and a later saved memory both bloom on the same Home return', async t => {
  const app = homeApp(t, { roomStatus: 'paired' })
  const home = await launch(app)
  app.wx.navigateTo({ url: '/pages/memory/edit/edit?date=2026-06-10' })
  await app.settle()
  const edit = app.currentPage
  const partner = { ...memory('partner', '2026-06-18'), createdByMe: false }
  listRoute(app, 'periods').reply(listed([], 'paired'))
  listRoute(app, 'memories').reply(listed([partner], 'paired'))
  await home.onPullDownRefresh()
  await app.settle()
  assert.deepEqual(feedback(app, home), [])

  const saved = { ...memory('own', '2026-06-10'), createdByMe: true }
  app.cloud.when({ name: 'dataOp', data: { action: 'add', collection: 'memories' } })
    .reply({ code: 0, id: saved._id, record: saved })
  await app.dispatch(edit, 'save')
  await app.settle()
  assert.deepEqual(feedback(app, home), [['2026-06-10', 'record-feedback-memory']])

  listRoute(app, 'memories').reply(listed([partner, saved], 'paired'))
  await returnHome(app)
  assert.deepEqual(feedback(app, home), [
    ['2026-06-10', 'record-feedback-memory'],
    ['2026-06-18', 'record-feedback-memory']
  ])
})

test('same-day partner period and memory reuse both appearance effects', async t => {
  const app = homeApp(t, { roomStatus: 'paired' })
  const home = await launch(app)
  listRoute(app, 'periods').reply(listed([
    { ...period('partner-p', '2026-06-10', '2026-06-11'), createdByMe: false }
  ], 'paired'))
  listRoute(app, 'memories').reply(listed([
    { ...memory('partner-m', '2026-06-10'), createdByMe: false }
  ], 'paired'))
  await home.onPullDownRefresh()
  await app.settle()
  assert.deepEqual(feedback(app, home), [
    ['2026-06-10', 'record-feedback-memory'],
    ['2026-06-10', 'record-feedback-period'],
    ['2026-06-11', 'record-feedback-period']
  ])
})

const earlier = period('p1', '2026-06-01', '2026-06-03')
const ongoing = period('p2', '2026-06-24', '', 'ongoing')
const unknownEnd = period('p3', '2026-06-08', '', 'unknown-end')
for (const [label, initial, mode, saved, dates] of [
  ['new across rows', [ongoing, unknownEnd, earlier], 'add', period('p9', '2026-06-12', '2026-06-15'), ['2026-06-12', '2026-06-13', '2026-06-14', '2026-06-15']],
  ['new ongoing', [unknownEnd, earlier], 'add', period('p9', '2026-06-20', '', 'ongoing'), ['2026-06-20', '2026-06-21', '2026-06-22', '2026-06-23', '2026-06-24', '2026-06-25', '2026-06-26']],
  ['completed ongoing', [ongoing, unknownEnd, earlier], 'update', period('p2', '2026-06-24', '2026-06-25'), ['2026-06-24', '2026-06-25']],
  ['completed unknown end', [ongoing, unknownEnd, earlier], 'update', period('p3', '2026-06-08', '2026-06-10'), ['2026-06-08', '2026-06-09', '2026-06-10']]
]) {
  test(`confirmed ${label} period blooms on every covered date`, async t => {
    const app = homeApp(t, { periods: initial })
    const home = await launch(app)
    await confirmInEditor(app, { collection: 'periods', mode, before: initial.find(record => record._id === saved._id), record: saved })
    assert.deepEqual(feedback(app, home), dates.map(date => [date, 'record-feedback-period']))
    assert.ok(dates.every(date => marked(app, home, 'period').includes(date)))
  })
}

for (const [label, collection, change, editor] of [
  ['memory note edit', 'memories', { mode: 'update', before: memory('m1', '2026-06-02'), record: memory('m1', '2026-06-02', '补一句') }],
  ['memory date edit', 'memories', { mode: 'update', before: memory('m1', '2026-06-02'), record: memory('m1', '2026-06-05') }],
  ['memory delete', 'memories', { mode: 'remove', record: { _id: 'm1' } }],
  ['other month', 'memories', { mode: 'add', record: memory('m9', '2026-05-01') }],
  // A new ongoing period the cloud merges into the existing one comes back as an update of that record.
  ['merged into ongoing', 'periods', { mode: 'update', record: { ...ongoing, note: '已经记录过的经期' } },
    { query: 'startDate=2026-06-10&status=ongoing', write: 'add', reopened: true }],
  ['unknown end', 'periods', { mode: 'update', before: ongoing, record: { ...ongoing, status: 'unknown-end' } }],
  ['completed record date edit', 'periods', { mode: 'update', before: earlier, record: { ...earlier, endDate: '2026-06-04' } }],
  ['period delete', 'periods', { mode: 'remove', record: { _id: 'p1' } }],
  // The cloud answers a new period with a record Home already holds.
  ['duplicate add notification', 'periods', { mode: 'add', record: { ...earlier, note: '重复回流' } },
    { query: 'startDate=2026-06-12&endDate=2026-06-13' }]
]) {
  test(`${label} does not play new-record feedback`, async t => {
    const app = homeApp(t, { periods: [ongoing, earlier], memories: [memory('m1', '2026-06-02')] })
    const home = await launch(app)
    await confirmInEditor(app, { collection, ...change }, editor)
    assert.deepEqual(feedback(app, home), [])
  })
}

test('an unshown loading calendar accepts a record notification without playing feedback', async t => {
  const app = homeApp(t)
  const pending = listRoute(app, 'periods').defer()
  const home = await launch(app)
  await confirmInEditor(app, { collection: 'memories', mode: 'add', record: memory('m9', '2026-06-09') })
  assert.equal(app.rendered(home).loading, true)
  assert.deepEqual(feedback(app, home), [])
  pending.resolve(success([]))
  await app.settle()
})

test('later saves replace feedback; month changes and changed cloud records clear it', async t => {
  const app = homeApp(t)
  const home = await launch(app)
  const records = { periods: [], memories: [] }
  async function save(collection, record) {
    records[collection].push(record)
    listRoute(app, collection).reply(success(records[collection]))
    await confirmInEditor(app, { collection, mode: 'add', record })
    await returnHome(app)
  }
  await save('memories', memory('m1', '2026-06-10'))
  await save('periods', period('p1', '2026-06-12', '2026-06-13'))
  assert.deepEqual(feedback(app, home), [['2026-06-12', 'record-feedback-period'], ['2026-06-13', 'record-feedback-period']])
  await tap(app, home, 'nextMonth'); await tap(app, home, 'prevMonth')
  assert.deepEqual(feedback(app, home), [])
  await save('memories', memory('m2', '2026-06-18'))
  await home.onPullDownRefresh(); await app.settle()
  assert.deepEqual(feedback(app, home), [['2026-06-18', 'record-feedback-memory']])
  listRoute(app, 'memories').reply(success([...records.memories, memory('m3', '2026-06-19')]))
  await home.onPullDownRefresh(); await app.settle()
  assert.ok(marked(app, home, 'memory').includes('2026-06-19'))
  assert.deepEqual(feedback(app, home), [])
})

test('room loss clears calendar feedback, flip and emphasis before a recovered calendar appears', async t => {
  const app = homeApp(t)
  const home = await launch(app)
  await tap(app, home, 'nextMonth')
  assert.ok(calendarAnimation(app, home, 'flip'))
  await tap(app, home, 'jumpToToday')
  assert.ok(calendarAnimation(app, home, 'emphasis'))
  await confirmInEditor(app, { collection: 'memories', mode: 'add', record: memory('m1', '2026-06-10') })
  app.wx.removeStorageSync('roomCode')
  app.cloud.when('getMyRoom').reply({ code: 0, room: null })
  await returnHome(app)
  assert.equal(app.rendered(home).noRoom, true)
  assert.equal(calendarAnimation(app, home, 'flip'), '')
  assert.equal(calendarAnimation(app, home, 'emphasis'), '')
  assert.deepEqual(feedback(app, home), [])
  app.wx.setStorageSync('roomCode', 'ROOM01')
  app.cloud.when('getMyRoom').reply({ code: 0, room: { roomCode: 'ROOM01', status: 'waiting' } })
  app.hide(); app.show(); await app.settle()
  assert.equal(app.rendered(home).noRoom, false)
  assert.equal(calendarAnimation(app, home, 'flip'), '')
  assert.equal(calendarAnimation(app, home, 'emphasis'), '')
})

test('home advances ongoing silk strictly with today, tapers unknown-end until endDate is filled, and keeps overlapping details', async t => {
  const unk = period('unk', '2026-06-08', '', 'unknown-end')
  const closed = period('closed', '2026-06-14', '2026-06-18')
  const overlap = period('overlap', '2026-06-16', '2026-06-19')
  const live = period('live', '2026-06-22', '', 'ongoing')
  const records = [unk, closed, overlap, live]
  const app = homeApp(t, { now: '2026-06-24T12:00:00+08:00', periods: records })
  const home = await launch(app)
  const cell = date => app.rendered(home).days.find(item => item.date === date)

  // Isolated unknown-end starts with periodUnknownEnd: true and omits exact duration in detail
  assert.equal(cell('2026-06-08').periodSegment, 'single')
  assert.equal(cell('2026-06-08').periodUnknownEnd, true)
  assert.equal(cell('2026-06-08').periodOpenEnd, false)
  assert.equal(cell('2026-06-09').isPeriod, false)
  await day(app, home, '2026-06-08')
  assert.equal(app.rendered(home).selectedDayDetail.periods[0].range, '6月8⁠日（结束日期不详）')
  assert.doesNotMatch(app.rendered(home).selectedDayDetail.periods[0].range, /\d+\s*天/)
  await closeSheet(app, home, 'dayActions')

  // Ongoing stops at today (06-24) with periodOpenEnd: true; tomorrow (06-25) has no silk
  assert.equal(cell('2026-06-24').periodOpenEnd, true)
  assert.equal(cell('2026-06-25').isPeriod, false)

  // Advance today +1 day -> ongoing extends strictly to 06-25 with open right end; 06-26 stays uncovered
  app.hide()
  await app.advance(24 * 60 * 60 * 1000)
  app.show()
  await app.settle()
  assert.equal(cell('2026-06-24').periodOpenEnd, false)
  assert.equal(cell('2026-06-25').isPeriod, true)
  assert.equal(cell('2026-06-25').periodOpenEnd, true)
  assert.equal(cell('2026-06-26').isPeriod, false)
  await day(app, home, '2026-06-25')
  assert.equal(app.rendered(home).selectedDayDetail.periods[0].range, '6月22⁠日–6月25⁠日（进行中）')
  assert.doesNotMatch(app.rendered(home).selectedDayDetail.periods[0].range, /\d+\s*天/)
  await closeSheet(app, home, 'dayActions')

  // Save endDate on that same unknown-end record -> switches cleanly to closed boundary
  const closedUnk = period('unk', '2026-06-08', '2026-06-08', 'known-end')
  listRoute(app, 'periods').reply(success([closedUnk, closed, overlap, live]))
  await confirmInEditor(app, { collection: 'periods', mode: 'update', before: unk, record: closedUnk })
  await returnHome(app)
  assert.equal(cell('2026-06-08').periodSegment, 'single')
  assert.equal(cell('2026-06-08').periodUnknownEnd, false)
  await day(app, home, '2026-06-08')
  assert.equal(app.rendered(home).selectedDayDetail.periods[0].range, '6月8⁠日–6月8⁠日')
  await closeSheet(app, home, 'dayActions')

  // Overlapping periods render one covered day while detail preserves both records
  assert.equal(cell('2026-06-17').isPeriod, true)
  assert.equal(cell('2026-06-17').periodSegment, 'middle')
  await day(app, home, '2026-06-17')
  assert.deepEqual(
    app.rendered(home).selectedDayDetail.periods.map(row => row.recordId).sort(),
    ['closed', 'overlap']
  )
})

test('tapping a period day plays one-shot 600ms sheen on that fold only, switches cleanly on rapid tap, opens immediately on repeat tap, and never resends the grid or writes cloud/storage', async t => {
  const app = jadeApp(t)
  const home = await launch(app)
  const baseCalls = app.cloud.calls.length
  const baseStorage = structuredClone(app.storage)
  assert.equal(calendarFrames(home), 1)
  assert.equal(calendarAnimation(app, home, 'emphasis'), '')
  assert.equal('periodSheenDate' in app.rendered(home), false, 'unrendered sheen fields stay out of setData')
  assert.equal('periodSheenToken' in app.rendered(home), false, 'unrendered sheen fields stay out of setData')

  // First tap on June 3 (period day) lights only June 3's fold without resending days[]
  await tap(app, home, 'onDayTap', { date: '2026-06-03' })
  assert.equal(app.rendered(home).selectedDate, '2026-06-03')
  assert.equal(calendarAnimation(app, home, 'emphasis'), 'calendar-emphasis-sheen')
  assert.deepEqual(marked(app, home, 'selected'), ['2026-06-03'])
  assert.equal(calendarFrames(home), 1, 'period sheen never resends the days grid')
  assert.deepEqual(feedback(app, home), [])

  // Immediately tapping June 4 moves .selected to June 4's cell and resets the 600ms window
  await app.advance(300)
  assert.equal(calendarAnimation(app, home, 'emphasis'), 'calendar-emphasis-sheen')
  await tap(app, home, 'onDayTap', { date: '2026-06-04' })
  assert.equal(app.rendered(home).selectedDate, '2026-06-04')
  assert.equal(calendarAnimation(app, home, 'emphasis'), 'calendar-emphasis-sheen')
  assert.deepEqual(marked(app, home, 'selected'), ['2026-06-04'])

  // Passing June 3's old 600ms mark must NOT wipe June 4; June 4 clears strictly at its own 600ms
  await app.advance(350)
  assert.equal(calendarAnimation(app, home, 'emphasis'), 'calendar-emphasis-sheen')
  await app.advance(249)
  assert.equal(calendarAnimation(app, home, 'emphasis'), 'calendar-emphasis-sheen')
  await app.advance(1)
  app.commit(home)
  assert.equal(calendarAnimation(app, home, 'emphasis'), '')

  // Tapping a non-period day immediately clears active sheen
  await tap(app, home, 'onDayTap', { date: '2026-06-03' })
  assert.equal(calendarAnimation(app, home, 'emphasis'), 'calendar-emphasis-sheen')
  await tap(app, home, 'onDayTap', { date: '2026-06-12' })
  assert.equal(app.rendered(home).selectedDate, '2026-06-12')
  assert.equal(calendarAnimation(app, home, 'emphasis'), '')

  // Re-tapping the same selected period day clears sheen immediately and opens day detail without replaying on close
  await tap(app, home, 'onDayTap', { date: '2026-06-03' })
  assert.equal(calendarAnimation(app, home, 'emphasis'), 'calendar-emphasis-sheen')
  await tap(app, home, 'onDayTap', { date: '2026-06-03' })
  assert.equal(calendarAnimation(app, home, 'emphasis'), '')
  assert.equal(sheet(app, home, 'dayActions').pose, 'sheet-open')
  await closeSheet(app, home, 'dayActions')
  assert.equal(calendarAnimation(app, home, 'emphasis'), '')

  assert.equal(calendarFrames(home), 1, 'repeated period taps never resend the grid')
  assert.equal(app.cloud.calls.length, baseCalls, 'period sheen triggers zero cloud requests')
  assert.deepEqual(app.storage, baseStorage, 'period sheen performs zero storage writes')
  assert.equal(home.setDataCalls.some(patch => 'periodSheenDate' in patch || 'periodSheenToken' in patch), false)
})

test('non-tap navigation, refresh, swipe cancel, sheet obscure, hide, unload, room loss, and reduced motion never trigger or replay period sheen', async t => {
  // Initial auto-select when today IS a period day must not trigger sheen
  const todayPeriodApp = homeApp(t, {
    ...jadeCalendar(),
    now: '2026-06-03T12:00:00+08:00',
    roomStatus: 'paired'
  })
  const todayPeriodHome = await launch(todayPeriodApp)
  assert.equal(todayPeriodApp.rendered(todayPeriodHome).selectedDate, '2026-06-03')
  assert.equal(calendarAnimation(todayPeriodApp, todayPeriodHome, 'emphasis'), '')

  // Month flip, month jump, jumpToToday, and same-month/cross-month onReviewTap never trigger sheen
  await tap(todayPeriodApp, todayPeriodHome, 'prevMonth')
  assert.equal(calendarAnimation(todayPeriodApp, todayPeriodHome, 'emphasis'), '')
  await tap(todayPeriodApp, todayPeriodHome, 'nextMonth')
  assert.equal(calendarAnimation(todayPeriodApp, todayPeriodHome, 'emphasis'), '')
  await selectMonth(todayPeriodApp, todayPeriodHome, 2026, 4)
  assert.equal(calendarAnimation(todayPeriodApp, todayPeriodHome, 'emphasis'), '')
  await tap(todayPeriodApp, todayPeriodHome, 'jumpToToday')
  assert.equal(calendarAnimation(todayPeriodApp, todayPeriodHome, 'emphasis'), 'calendar-emphasis-today-a')
  // Same-month review jump onto June 1 (period start) stays quiet and clears any active tap sheen
  await tap(todayPeriodApp, todayPeriodHome, 'onDayTap', { date: '2026-06-02' })
  assert.equal(calendarAnimation(todayPeriodApp, todayPeriodHome, 'emphasis'), 'calendar-emphasis-sheen')
  await tap(todayPeriodApp, todayPeriodHome, 'onReviewTap', { side: 'previous', date: '2026-06-01' })
  assert.equal(todayPeriodApp.rendered(todayPeriodHome).selectedDate, '2026-06-01')
  assert.equal(calendarAnimation(todayPeriodApp, todayPeriodHome, 'emphasis'), '')
  // Cross-month review jumps (2026-06-01 -> 2026-05-28 -> 2026-05-16 -> 2026-05-04 period start) stay quiet
  for (const targetDate of ['2026-05-28', '2026-05-16', '2026-05-04']) {
    await tap(todayPeriodApp, todayPeriodHome, 'onReviewTap', { side: 'previous', date: targetDate })
    assert.equal(todayPeriodApp.rendered(todayPeriodHome).selectedDate, targetDate)
    assert.equal(calendarAnimation(todayPeriodApp, todayPeriodHome, 'emphasis'), '')
  }

  // Sheet obscure, pull-down refresh, swipe cancel, hide/show, room loss, and unload cancel sheen with no replay
  const app = jadeApp(t)
  const home = await launch(app)
  for (const [openHandler, sheetId] of [
    ['openLegendSheet', 'infoSheet'],
    ['openMonthPicker', 'monthPicker'],
    ['openSelectedDay', 'dayActions']
  ]) {
    await tap(app, home, 'onDayTap', { date: '2026-06-03' })
    assert.equal(calendarAnimation(app, home, 'emphasis'), 'calendar-emphasis-sheen')
    await tap(app, home, openHandler)
    assert.equal(calendarAnimation(app, home, 'emphasis'), '')
    await closeSheet(app, home, sheetId)
    assert.equal(calendarAnimation(app, home, 'emphasis'), '')
    await tap(app, home, 'onDayTap', { date: '2026-06-12' })
  }

  // Unchanged pull-down refresh cancels sheen and never replays
  await tap(app, home, 'onDayTap', { date: '2026-06-03' })
  assert.equal(calendarAnimation(app, home, 'emphasis'), 'calendar-emphasis-sheen')
  await home.onPullDownRefresh()
  await app.settle()
  app.commit(home)
  assert.equal(calendarAnimation(app, home, 'emphasis'), '')

  // Swipe cancel clears active sheen and suppresses late tap
  await tap(app, home, 'onDayTap', { date: '2026-06-04' })
  assert.equal(calendarAnimation(app, home, 'emphasis'), 'calendar-emphasis-sheen')
  const start = { identifier: 1, pageX: 150, pageY: 200 }
  const move = { ...start, pageX: 110 }
  app.dispatch(home, 'monthSwipe.touchStart', { touches: [start] })
  app.dispatch(home, 'monthSwipe.touchMove', { touches: [move] })
  app.dispatch(home, 'monthSwipe.touchCancel', { timeStamp: 1000, changedTouches: [move] })
  await app.settle()
  app.commit(home)
  assert.equal(calendarAnimation(app, home, 'emphasis'), '')
  app.dispatch(home, 'onDayTap', { timeStamp: 1020, currentTarget: { dataset: { date: '2026-06-05' } } })
  await app.settle()
  app.commit(home)
  assert.equal(calendarAnimation(app, home, 'emphasis'), '')

  // onHide cancels sheen and returning via onShow never replays it
  app.dispatch(home, 'monthSwipe.touchStart', { touches: [start] })
  await tap(app, home, 'onDayTap', { date: '2026-06-03' })
  assert.equal(calendarAnimation(app, home, 'emphasis'), 'calendar-emphasis-sheen')
  app.hide()
  await app.settle()
  app.commit(home)
  assert.equal(calendarAnimation(app, home, 'emphasis'), '')
  app.show()
  await app.settle()
  app.commit(home)
  assert.equal(calendarAnimation(app, home, 'emphasis'), '')

  // Room loss cancels sheen and recovery never replays it
  await tap(app, home, 'onDayTap', { date: '2026-06-04' })
  assert.equal(calendarAnimation(app, home, 'emphasis'), 'calendar-emphasis-sheen')
  app.wx.removeStorageSync('roomCode')
  app.cloud.when('getMyRoom').reply({ code: 0, room: null })
  app.hide(); app.show(); await app.settle(); app.commit(home)
  assert.equal(app.rendered(home).noRoom, true)
  assert.equal(calendarAnimation(app, home, 'emphasis'), '')

  // Reduced motion never triggers sheen on period tap
  const reducedApp = homeApp(t, { ...jadeCalendar(), now: '2026-06-22T12:00:00+08:00', roomStatus: 'paired', reducedMotion: true })
  const reducedHome = await launch(reducedApp)
  await tap(reducedApp, reducedHome, 'onDayTap', { date: '2026-06-03' })
  assert.equal(reducedApp.rendered(reducedHome).selectedDate, '2026-06-03')
  assert.equal(calendarAnimation(reducedApp, reducedHome, 'emphasis'), '')

  // Unloading mid-sheen clears timer cleanly with no stale update after 600ms
  const unloadApp = jadeApp(t)
  const unloadHome = await launch(unloadApp)
  await tap(unloadApp, unloadHome, 'onDayTap', { date: '2026-06-03' })
  assert.equal(calendarAnimation(unloadApp, unloadHome, 'emphasis'), 'calendar-emphasis-sheen')
  unloadHome.onUnload()
  const callsAfterUnload = unloadHome.setDataCalls.length
  await unloadApp.advance(1000)
  assert.equal(unloadHome.setDataCalls.length, callsAfterUnload, 'unloaded page fires no late sheen clear')
})
