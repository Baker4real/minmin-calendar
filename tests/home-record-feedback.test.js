const assert = require('node:assert/strict')
const test = require('node:test')
const { buildHomeCalendarState } = require('../utils/homeCalendarState')
const { declarations } = require('./designTokens')
const { createMiniProgram } = require('./helpers/miniProgram')
const { listCalls, listed, markedDates } = require('./helpers/recordPages')

const today = '2026-06-02'
const local = { _id: 'own-m', date: today, note: 'synthetic-local-note', createdByMe: true }
const partner = {
  _id: 'other-p', startDate: '2026-05-31', endDate: today, status: 'known-end',
  note: 'synthetic-partner-note', createdByMe: false
}

// motion-performance links both record animations and their reduced-motion fades to this shared token.
test('the shared record emphasis lasts 600ms', () => {
  assert.equal(declarations('app.wxss', 'page')['--duration-emphasis'], '600ms')
})

test('one projection combines a completion with an arriving heart only while its id is present', () => {
  const before = { ...partner, endDate: '', status: 'ongoing' }
  const heart = { ...local, _id: 'new-m', createdByMe: false }
  const project = memories => buildHomeCalendarState({
    year: 2026, month: 5, today, periods: [partner], memories, roomPaired: true,
    recordChange: { collection: 'periods', mode: 'update', record: partner, before: [before] },
    newRecordIds: [{ collection: 'memories', id: heart._id }]
  }).recordFeedback
  assert.deepEqual(project([local, heart]), { '2026-06-01': 'period', [today]: 'both' })
  assert.deepEqual(project([local]), { '2026-06-01': 'period', [today]: 'period' })
})

async function launch(t, periods = []) {
  const app = createMiniProgram({ storage: { roomCode: 'ROOM01' }, now: `${today}T12:00:00+08:00` })
  t.after(() => app.teardown())
  const list = collection => app.cloud.when({ name: 'dataOp', data: { action: 'list', collection } })
  const p = list('periods').reply(listed(periods, 'paired'))
  const m = list('memories').reply(listed([], 'paired'))
  const home = app.launch('/pages/index/index')
  await app.settle()
  await app.dispatch(home, 'onDayTap', { currentTarget: { dataset: { date: '2026-06-01' } } })
  await app.settle()
  assert.deepEqual(app.rendered(home).recordFeedback, {})
  return { app, home, p, m }
}

async function startRace(t) {
  const { app, home, p, m } = await launch(t)
  const old = m.defer()
  p.reply(listed([partner], 'paired'))
  const refresh = home.onPullDownRefresh()
  await app.settle()
  assert.equal(listCalls(app).length, 4)

  await app.dispatch(home, 'quickMemory')
  await app.settle()
  const edit = app.currentPage
  await app.dispatch(edit, 'onNoteInput', { detail: { value: local.note } })
  const write = app.cloud.when({ name: 'dataOp', data: { action: 'add', collection: 'memories' } }).defer()
  const saving = app.dispatch(edit, 'save')
  await app.settle()
  assert.equal(app.platformCalls.vibrateShort, undefined)
  assert.deepEqual(markedDates(app, home, 'isMemory'), [])

  async function confirm() {
    write.resolve({ code: 0, id: local._id, record: local })
    await saving
    await app.settle()
    assert.deepEqual(markedDates(app, home, 'isMemory'), [today])
    m.reply(listed([local], 'paired'))
  }
  async function finishPull(memories = []) {
    old.resolve(listed(memories, 'paired'))
    await refresh
    await app.settle()
  }
  return { app, home, confirm, finishPull }
}

function assertBoth(app, home, reads) {
  assert.equal(app.currentPage, home)
  assert.equal(listCalls(app).length, reads)
  assert.equal(app.cloud.calls.length, reads + 1, 'only one write besides the lists')
  assert.deepEqual(app.platformCalls.vibrateShort, [{ type: 'light' }])
  assert.deepEqual(markedDates(app, home, 'isMemory'), [today])
  assert.deepEqual(markedDates(app, home, 'isPeriod'), ['2026-06-01', today])
  const view = app.rendered(home)
  assert.equal(view.selectedDate, '2026-06-01')
  assert.doesNotMatch(JSON.stringify(view), /synthetic-|createdByMe|我记的|TA 记的/)
  assert.deepEqual(view.recordFeedback, { '2026-06-01': 'period', [today]: 'both' })
}

test('a late partner band and a confirmed local heart both appear on return despite the stale memory list', async t => {
  const { app, home, confirm, finishPull } = await startRace(t)
  await confirm()
  await finishPull()
  await app.advance(1000)
  assertBoth(app, home, 6)
})

test('a pending partner band survives a later local save on the same date', async t => {
  const { app, home, confirm, finishPull } = await startRace(t)
  await finishPull()
  assert.deepEqual(app.rendered(home).recordFeedback, {}, 'the hidden Home waits for return')
  await confirm()
  await app.advance(1000)
  assertBoth(app, home, 6)
})

test('a pull joined on return cannot cancel the local heart before its appearance starts', async t => {
  const { app, home, confirm, finishPull } = await startRace(t)
  await confirm()
  await app.advance(1000)
  assert.equal(app.currentPage, home)
  assert.deepEqual(app.rendered(home).recordFeedback, { [today]: 'memory' })
  await finishPull()
  assertBoth(app, home, 4)
})

test('switching months during the pull clips the partner band and ignores stale partner ids from the invalidated list', async t => {
  const { app, home, confirm, finishPull } = await startRace(t)
  await confirm()
  await app.advance(1000)
  await app.dispatch(home, 'prevMonth')
  await app.settle()
  assert.deepEqual(app.rendered(home).recordFeedback, {})
  await finishPull([{ _id: 'stale-m', date: '2026-05-31', createdByMe: false }])
  assert.equal(app.rendered(home).selectedDate, '2026-05-01')
  assert.deepEqual(markedDates(app, home, 'isMemory'), [])
  assert.deepEqual(app.rendered(home).recordFeedback, { '2026-05-31': 'period' })
  await app.dispatch(home, 'nextMonth')
  await app.advance(1000)
  assert.deepEqual(markedDates(app, home, 'isMemory'), [today])
  assert.deepEqual(app.rendered(home).recordFeedback, {})
  assert.equal(listCalls(app).length, 4)
})

test('hiding again drops the local heart but keeps an unseen partner arrival for one show only', async t => {
  const { app, home, confirm, finishPull } = await startRace(t)
  await confirm()
  await app.advance(1000)
  assert.deepEqual(app.rendered(home).recordFeedback, { [today]: 'memory' })
  app.hide()
  await finishPull()
  assert.deepEqual(app.rendered(home).recordFeedback, {})
  app.show()
  await app.settle()
  assert.deepEqual(app.rendered(home).recordFeedback, { '2026-06-01': 'period', [today]: 'period' })
  app.hide()
  app.show()
  await app.settle()
  assert.deepEqual(app.rendered(home).recordFeedback, {})
  assert.deepEqual(markedDates(app, home, 'isMemory'), [today])
  assert.equal(listCalls(app).length, 8)
})

test('completing a cross-month period closes and lights only the visible band while a note edit stays quiet', async t => {
  const ongoing = { ...partner, endDate: '', status: 'ongoing' }
  const { app, home, p } = await launch(t, [ongoing])
  const end = () => app.rendered(home).days.find(day => day.date === today)
  assert.equal(end().periodOpenEnd, true)
  await app.dispatch(home, 'quickPeriod')
  await app.settle()
  const edit = app.currentPage
  assert.equal(app.rendered(edit).endDate, today)
  const update = app.cloud.when({ name: 'dataOp', data: { action: 'update', collection: 'periods', id: partner._id } })
  update.replyOnce({ code: -9, msg: '保存失败，请稍后重试' }).reply({ code: 0, record: partner })
  await app.dispatch(edit, 'save')
  await app.settle()
  assert.equal(app.currentPage, edit)
  assert.equal(end().periodOpenEnd, true)
  assert.deepEqual(app.rendered(home).recordFeedback, {})
  assert.equal(app.platformCalls.vibrateShort, undefined)

  await app.dispatch(edit, 'save')
  p.reply(listed([partner], 'paired'))
  await app.advance(1000)
  assert.equal(app.currentPage, home)
  assert.equal(end().periodOpenEnd, false)
  assert.deepEqual(app.rendered(home).recordFeedback, { '2026-06-01': 'period', [today]: 'period' })
  assert.equal(app.rendered(home).selectedDate, '2026-06-01')
  assert.deepEqual(app.platformCalls.vibrateShort, [{ type: 'light' }])

  await app.dispatch(home, 'openSelectedDay')
  await app.settle()
  const detail = app.rendered(home).selectedDayDetail
  await app.dispatch(home, 'onDayRecordTap', { currentTarget: { dataset: {
    kind: 'period', id: detail.periods[0].recordId, revision: detail.revision
  } } })
  await app.settle()
  const changed = { ...partner, note: 'synthetic-correction' }
  update.reply({ code: 0, record: changed })
  p.reply(listed([changed], 'paired'))
  await app.dispatch(app.currentPage, 'onNoteInput', { detail: { value: changed.note } })
  await app.dispatch(app.currentPage, 'save')
  await app.advance(1000)
  assert.equal(app.currentPage, home)
  assert.deepEqual(app.rendered(home).recordFeedback, {})
  assert.deepEqual(app.platformCalls.vibrateShort, [{ type: 'light' }, { type: 'light' }])
  assert.equal(listCalls(app).length, 6, 'launch and two returns only')
  assert.equal(app.cloud.calls.length, 9, 'including one rejected and two confirmed updates')
})

test('a pull landing behind a sheet never replays either marker on the other side of the month boundary', async t => {
  const { app, home, p, m } = await launch(t)
  const pending = p.defer()
  const heart = { ...local, createdByMe: false }
  m.reply(listed([heart], 'paired'))
  const refresh = home.onPullDownRefresh()
  await app.dispatch(home, 'openLegendSheet')
  await app.settle()
  assert.equal(app.rendered(home).pageObscured, true)
  p.reply(listed([partner], 'paired'))
  pending.resolve(listed([partner], 'paired'))
  await refresh
  await app.settle()
  assert.deepEqual(markedDates(app, home, 'isPeriod'), ['2026-06-01', today])
  assert.deepEqual(markedDates(app, home, 'isMemory'), [today])
  await app.dispatch(home, 'closeInfoSheet')
  await app.advance(200)
  assert.equal(app.rendered(home).pageObscured, false)
  assert.equal(app.rendered(home).selectedDate, '2026-06-01')
  const afterClose = home.setDataCalls.length
  await app.dispatch(home, 'prevMonth')
  await app.settle()
  assert.deepEqual(markedDates(app, home, 'isPeriod'), ['2026-05-31'])
  assert.deepEqual(app.rendered(home).recordFeedback, {})
  await app.dispatch(home, 'nextMonth')
  await app.advance(1000)
  assert.equal(app.cloud.calls.length, 4, 'no reads for panels or month changes')
  await home.onPullDownRefresh()
  await app.settle()
  assert.deepEqual(app.rendered(home).recordFeedback, {})
  assert.equal(home.setDataCalls.slice(afterClose).some(patch => Object.keys(patch.recordFeedback || {}).length), false)
  assert.equal(app.cloud.calls.length, 6)
  assert.equal(app.platformCalls.vibrateShort, undefined)
})

test('changing Room before return discards the confirmed heart and the late partner band even on matching dates', async t => {
  const { app, home, confirm, finishPull } = await startRace(t)
  await confirm()
  assert.deepEqual(app.rendered(home).recordFeedback, { [today]: 'memory' })
  app.wx.setStorageSync('roomCode', 'ROOM02')
  for (const [collection, record] of [['periods', partner], ['memories', local]]) {
    app.cloud.when({ name: 'dataOp', data: { action: 'list', collection, roomCode: 'ROOM02' } })
      .reply(listed([{ ...record, _id: `next-${collection}`, createdByMe: false }], 'paired'))
  }
  const start = home.setDataCalls.length
  await app.advance(1000)
  assert.equal(app.currentPage, home)
  await finishPull()
  assert.deepEqual(listCalls(app).map(call => call.data.roomCode), ['ROOM01', 'ROOM01', 'ROOM01', 'ROOM01', 'ROOM02', 'ROOM02'])
  assert.deepEqual(markedDates(app, home, 'isMemory'), [today])
  assert.deepEqual(markedDates(app, home, 'isPeriod'), ['2026-06-01', today])
  assert.deepEqual(app.rendered(home).recordFeedback, {})
  assert.equal(home.setDataCalls.slice(start).some(patch => Object.keys(patch.recordFeedback || {}).length), false)
})

test('browsing sheen performs zero writes while confirmed period saves fade in all visible folds, memory saves bloom one heart, and failed or cancelled saves stay quiet', async t => {
  const existing = { _id: 'p-live', startDate: '2026-06-01', endDate: '', status: 'ongoing', createdByMe: true }
  const { app, home, p, m } = await launch(t, [existing])
  const baseCalls = app.cloud.calls.length
  const baseStorage = structuredClone(app.storage)

  // launch() tapped 2026-06-01 (period start); tapping today switches local sheen cleanly with zero writes or save feedback
  assert.equal(app.rendered(home).periodSheenDate, '2026-06-01')
  assert.equal(app.rendered(home).calendarEmphasis, 'sheen-a')
  await app.dispatch(home, 'onDayTap', { currentTarget: { dataset: { date: today } } })
  await app.settle()
  assert.equal(app.rendered(home).periodSheenDate, today)
  assert.equal(app.rendered(home).calendarEmphasis, 'sheen-b')
  assert.deepEqual(app.rendered(home).recordFeedback, {})
  assert.equal(app.cloud.calls.length, baseCalls, 'sheen triggers zero cloud calls')
  assert.deepEqual(app.storage, baseStorage, 'sheen triggers zero storage writes')

  // Cancelled edit produces zero save feedback and never replays tap sheen on return
  await app.dispatch(home, 'quickMemory')
  await app.settle()
  assert.equal(app.rendered(home).periodSheenDate, '')
  app.wx.navigateBack()
  await app.settle()
  assert.equal(app.currentPage, home)
  assert.deepEqual(app.rendered(home).recordFeedback, {})
  assert.equal(app.rendered(home).periodSheenDate, '')
  assert.equal(app.rendered(home).calendarEmphasis, '')

  // Failed save produces zero save feedback and never replays sheen
  await app.dispatch(home, 'quickMemory')
  await app.settle()
  const memEdit = app.currentPage
  await app.dispatch(memEdit, 'onNoteInput', { detail: { value: 'will-fail' } })
  const addMem = app.cloud.when({ name: 'dataOp', data: { action: 'add', collection: 'memories' } })
  addMem.replyOnce({ code: -9, msg: '保存失败，请稍后重试' }).reply({ code: 0, id: local._id, record: local })
  await app.dispatch(memEdit, 'save')
  await app.settle()
  assert.deepEqual(app.rendered(home).recordFeedback, {})

  // Confirmed new memory blooms only that day's heart
  m.reply(listed([local], 'paired'))
  await app.dispatch(memEdit, 'save')
  await app.advance(1000)
  assert.equal(app.currentPage, home)
  assert.deepEqual(app.rendered(home).recordFeedback, { [today]: 'memory' })
  assert.equal(app.rendered(home).periodSheenDate, '')

  // Completing the ongoing period fades in all visible covered folds together and clears any tap sheen
  const completed = { ...existing, endDate: today, status: 'known-end' }
  await app.dispatch(home, 'quickPeriod')
  await app.settle()
  const periodEdit = app.currentPage
  app.cloud.when({ name: 'dataOp', data: { action: 'update', collection: 'periods', id: existing._id } })
    .reply({ code: 0, record: completed })
  p.reply(listed([completed], 'paired'))
  await app.dispatch(periodEdit, 'save')
  await app.advance(1000)
  assert.equal(app.currentPage, home)
  assert.deepEqual(app.rendered(home).recordFeedback, { '2026-06-01': 'period', [today]: 'period' })
  assert.equal(app.rendered(home).periodSheenDate, '')
  assert.equal(app.rendered(home).calendarEmphasis, '')
})
