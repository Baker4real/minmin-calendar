const assert = require('node:assert/strict')
const test = require('node:test')
const jadeCalendar = require('./fixtures/jade-calendar.cjs')
const { createMiniProgram } = require('./helpers/miniProgram')
const { confirmInEditor, listed } = require('./helpers/recordPages')
const { readSource } = require('./sourceFiles')
const { evaluateWxmlExpression, renderWxmlAttribute, wxmlOpeningTags } = require('./wxmlTemplate')

const tags = wxmlOpeningTags(readSource('pages/index/index.wxml'))
const oldNote = '原房间六月的长文' + '沿河走过长长的小径，灯光落在水面上。'.repeat(20)

function list(app, collection, roomCode = 'ROOM01') {
  return app.cloud.when({ name: 'dataOp', data: { action: 'list', collection, roomCode } })
}

async function openHome(t, { periods, memories, today } = jadeCalendar()) {
  const app = createMiniProgram({ now: today + 'T12:00:00', storage: { roomCode: 'ROOM01' } })
  t.after(() => app.teardown())
  if (periods === null) list(app, 'periods').reject(new Error('period list unavailable'))
  else list(app, 'periods').reply(listed(periods, 'paired'))
  if (memories === null) list(app, 'memories').reject(new Error('memory list unavailable'))
  else list(app, 'memories').reply(listed(memories, 'paired'))
  const home = app.launch('/pages/index/index')
  await app.settle()
  return { app, home, data: () => app.rendered(home) }
}

// Replaying a queued event uses the dataset from the button's actual rendered frame.
function button(handler, data) {
  const node = tags.find(item => item.attrs.bindtap === handler &&
    (handler !== 'closeInfoSheet' || item.classes.includes('sheet-close')))
  assert.ok(node, `no WXML button for ${handler}`)
  const condition = node.attrs['wx:if'] || node.attrs['aria-disabled']
  if (condition) {
    const value = evaluateWxmlExpression(condition.slice(2, -2), data)
    assert.equal(Boolean(value), Boolean(node.attrs['wx:if']), `.${node.classes[0]} is not reachable`)
  }
  if (handler === 'openMonthlyRecap' || handler === 'prevMonth' || handler === 'retryRefresh') {
    assert.ok(data.hasLoadedHomeData && !data.noRoom && !data.pageHidden && !data.pageObscured)
  } else if (handler === 'copyMonthlyRecap' || handler === 'closeInfoSheet') {
    assert.equal(data.infoSheetPhase, 'open')
    assert.equal(data.infoSheetMode, 'recap')
  }
  const dataset = Object.fromEntries(Object.entries(node.attrs)
    .filter(([key]) => key.startsWith('data-'))
    .map(([key, binding]) => [key.slice(5), renderWxmlAttribute(binding, data)]))
  return { currentTarget: { dataset } }
}

async function tap({ app, home, data }, handler, event = button(handler, data())) {
  await app.dispatch(home, handler, event)
  await app.settle()
}

test('the recap ignores the previous month button and never copies the previous month after a fresh open', async t => {
  const records = jadeCalendar()
  records.memories[2].note = oldNote
  records.memories[0].note = '五月独有的正文'
  const session = await openHome(t, records)
  const { app, data } = session
  const june = button('openMonthlyRecap', data())
  await tap(session, 'openMonthlyRecap', june)
  const juneCopy = button('copyMonthlyRecap', data())
  await tap(session, 'closeInfoSheet')
  assertRecapClosed(data())
  assert.doesNotMatch(JSON.stringify(data()), /原房间六月的长文/)
  await app.advance(200)
  await tap(session, 'prevMonth')
  assert.equal(data().monthSummaryLine, '本月 经期 5 天 · 欢乐时光 2 条')
  await tap(session, 'openMonthlyRecap', june)
  assertRecapClosed(data())
  await tap(session, 'openMonthlyRecap')
  assert.equal(data().monthlyRecap.subtitle, '2026年5月')
  await tap(session, 'copyMonthlyRecap', juneCopy)
  assert.equal(copyCount(app), 0)
  await tap(session, 'copyMonthlyRecap')
  assert.equal(copyCount(app), 1)
  assert.match(app.clipboard[0], /^2026年5月小结\n/)
  assert.match(app.clipboard[0], /五月独有的正文/)
  assert.doesNotMatch(app.clipboard[0], /原房间六月的长文/)
})

test('switching rooms invalidates a queued copy before Home shows again', async t => {
  const records = jadeCalendar()
  records.memories[2].note = oldNote
  const session = await openHome(t, records)
  const { app, data } = session
  const oldEntry = button('openMonthlyRecap', data())
  await tap(session, 'openMonthlyRecap', oldEntry)
  assert.ok(data().monthlyRecap.shareText.includes(oldNote))
  const oldCopy = button('copyMonthlyRecap', data())
  app.wx.setStorageSync('roomCode', 'ROOM02')
  await tap(session, 'copyMonthlyRecap', oldCopy)
  assert.equal(copyCount(app), 0)
  assertRecapClosed(data())
  assert.doesNotMatch(JSON.stringify(data()), /原房间六月的长文/)

  list(app, 'periods', 'ROOM02').reject(new Error('new room period list unavailable'))
  list(app, 'memories', 'ROOM02').reply(listed([{ _id: 'new-note', date: '2026-06-04', note: '新房间的正文' }], 'paired'))
  app.hide()
  app.show()
  await app.settle()
  await tap(session, 'openMonthlyRecap', oldEntry)
  assertRecapClosed(data())
  await tap(session, 'openMonthlyRecap')
  assert.match(data().monthlyRecap.shareText, /新房间的正文/)
  await tap(session, 'copyMonthlyRecap', oldCopy)
  assert.equal(copyCount(app), 0)
  await tap(session, 'copyMonthlyRecap')
  assert.equal(copyCount(app), 1)
  assert.match(app.clipboard[0], /经期未同步/)
  assert.match(app.clipboard[0], /新房间的正文/)
  assert.doesNotMatch(app.clipboard[0], /原房间六月的长文/)
})

test('a first partial sync keeps known rows and says unknown instead of zero through copy, then restores both after retry', async t => {
  const records = jadeCalendar()
  records.memories[2].note = '先读到的长文'
  const session = await openHome(t, { ...records, periods: null })
  const { app, data } = session
  assert.equal(data().monthSummaryLine, '本月 经期未同步 · 欢乐时光 4 条')
  assert.equal(data().monthSummaryCaption, '经期未同步 · 欢乐时光 4 条')
  assert.doesNotMatch(JSON.stringify(data()), /先读到的长文/)
  await tap(session, 'openMonthlyRecap')
  const { monthlyRecap } = data()
  assert.equal(monthlyRecap.periodDays, null)
  assert.equal(monthlyRecap.memoryCount, 4)
  assert.equal(monthlyRecap.periodSummary, '本月经期未同步')
  assert.equal(monthlyRecap.predictionSummary, '经期未同步，暂不预测')
  assert.equal(monthlyRecap.highlightItems.length, 4)
  assert.ok(monthlyRecap.highlightItems.some(item => item.summary === '先读到的长文'))
  await tap(session, 'copyMonthlyRecap')
  assert.match(app.clipboard[0], /本月经期未同步/)
  assert.doesNotMatch(app.clipboard[0], /暂无经期记录|经期 0 天/)

  await tap(session, 'closeInfoSheet')
  await app.advance(200)
  list(app, 'periods').reply(listed(records.periods, 'paired'))
  list(app, 'memories').reply(listed(records.memories, 'paired'))
  await tap(session, 'retryRefresh')
  assert.equal(data().monthSummaryLine, '本月 经期 5 天 · 欢乐时光 4 条')
  assertRecapClosed(data())
  await tap(session, 'openMonthlyRecap')
  assert.equal(data().monthlyRecap.periodSummary, '本月记录了 1 次经期，共 5 天')
  assert.match(data().monthlyRecap.predictionSummary, /6月29⁠日/)
  assert.deepEqual(app.clipboard, [monthlyRecap.shareText], 'neither refresh nor open recopies')
})

test('a confirmed memory can be read and copied when neither collection has ever synced', async t => {
  const session = await openHome(t, { today: '2026-06-22', periods: null, memories: null })
  const { app, home, data } = session
  assert.equal(data().noRoom, true, 'no confirmed local record yet')
  const saved = { _id: 'local-confirmed', date: '2026-06-22', note: '雨停后的散步' }
  await confirmInEditor(app, { collection: 'memories', mode: 'add', record: saved })
  await app.advance(1000)
  assert.equal(app.currentPage, home)
  assert.equal(data().monthSummaryLine, '本月 经期未同步 · 欢乐时光未同步')
  assert.doesNotMatch(JSON.stringify(data()), /雨停后的散步|ROOM01/)
  const requests = app.cloud.calls.length
  await tap(session, 'openMonthlyRecap')
  assert.deepEqual([data().monthlyRecap.periodDays, data().monthlyRecap.memoryCount], [null, null])
  assert.deepEqual(data().monthlyRecap.highlightItems.map(item => item.summary), [saved.note])
  assert.equal(copyCount(app), 0)
  await tap(session, 'copyMonthlyRecap')
  assert.deepEqual(app.clipboard, [[
    '2026年6月小结', '本月经期未同步', '本月欢乐时光未同步', '经期未同步，暂不预测',
    '欢乐时光：6月22⁠日，雨停后的散步'
  ].join('\n')])
  assert.equal(app.cloud.calls.length, requests, 'opening and copying the known local row must not retry')
})

test('backgrounding an open recap clears its text and blocks its queued copy without changing the selected date', async t => {
  const records = jadeCalendar()
  records.memories[2].note = oldNote
  const session = await openHome(t, records)
  const { app, home, data } = session
  await app.dispatch(home, 'onDayTap', { currentTarget: { dataset: { date: '2026-06-03' } } })
  await app.settle()
  await tap(session, 'openMonthlyRecap')
  const before = data()
  assert.match(before.monthlyRecap.shareText, /原房间六月的长文/)
  const queuedCopy = button('copyMonthlyRecap', before)
  app.respondNext('setClipboardData', undefined)
  await tap(session, 'copyMonthlyRecap', queuedCopy)
  assert.equal(copyCount(app), 1, 'one user-initiated copy is pending')
  const start = home.setDataCalls.length
  const feedbackCount = app.wx.toasts.length
  app.hide()
  assertRecapClosed({ ...before, ...home.setDataCalls[start] })
  await tap(session, 'copyMonthlyRecap', queuedCopy)
  assert.equal(copyCount(app), 1, 'backgrounding drops the queued second tap')
  app.respond('setClipboardData', 0, new Error('late response'))
  assert.equal(app.wx.toasts.length, feedbackCount, 'no late feedback on the hidden panel')
  assert.doesNotMatch(JSON.stringify(data()), /原房间六月的长文/)
  list(app, 'periods').reply(listed(records.periods, 'paired'))
  list(app, 'memories').reply(listed(records.memories, 'paired'))
  app.show()
  await app.settle()
  assertRecapClosed(data())
  assert.equal(data().selectedDate, '2026-06-03')
  await tap(session, 'openMonthlyRecap')
  await tap(session, 'copyMonthlyRecap')
  assert.equal(copyCount(app), 2)
  assert.match(app.clipboard[0], /原房间六月的长文/)
})

function assertRecapClosed(data) {
  assert.equal(data.monthlyRecap, null)
  assert.equal(data.infoSheetVisible, false)
}

function copyCount(app) {
  return (app.platformCalls.setClipboardData || []).length
}

test('a failed clipboard API keeps the recap readable and the same copy button retries', async t => {
  const records = jadeCalendar()
  records.memories[2].note = oldNote
  const session = await openHome(t, records)
  const { app, data } = session
  assertRecapClosed(data())
  assert.equal(data().monthSummaryLine, '本月 经期 5 天 · 欢乐时光 4 条')
  assert.doesNotMatch(JSON.stringify(data()), /原房间六月的长文/)
  await tap(session, 'openMonthlyRecap')
  assert.equal(data().infoSheetMode, 'recap')
  assert.equal(data().monthlyRecap.subtitle, '2026年6月')
  assert.equal(copyCount(app), 0)
  const original = app.wx.setClipboardData
  const shareCalls = (app.platformCalls.showShareMenu || []).length
  const navigation = app.navigation.length
  const readCount = app.cloud.calls.length
  const content = data().monthlyRecap.highlightItems
  assert.ok(content.some(item => item.summary === oldNote))
  const attempt = button('copyMonthlyRecap', data())
  for (const clipboard of [undefined, () => { throw new Error('native clipboard unavailable') }, original]) {
    app.wx.setClipboardData = clipboard
    if (clipboard === original) app.respondNext('setClipboardData', new Error('clipboard failed'))
    await tap(session, 'copyMonthlyRecap', attempt)
    assert.equal(app.wx.toasts.at(-1).title, '复制失败')
    assert.equal(data().infoSheetVisible, true)
    assert.deepEqual(data().monthlyRecap.highlightItems, content)
    assert.deepEqual(app.clipboard, [])
  }

  await tap(session, 'copyMonthlyRecap', attempt)
  assert.equal(copyCount(app), 2, 'one rejected native call and one explicit retry')
  assert.deepEqual(app.clipboard, [data().monthlyRecap.shareText])
  assert.match(app.clipboard[0], /^2026年6月小结\n/)
  assert.ok(app.clipboard[0].includes(oldNote))
  assert.equal(app.wx.toasts.at(-1).title, '已复制小结')
  assert.equal((app.platformCalls.showShareMenu || []).length, shareCalls)
  assert.deepEqual(app.platformCalls.shareFileMessage || [], [])
  assert.equal(app.navigation.length, navigation)
  assert.equal(app.cloud.calls.length, readCount)
})
