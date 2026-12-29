const assert = require('node:assert/strict')
const test = require('node:test')
const { createMiniProgram } = require('./helpers/miniProgram')
const { listed, listCalls } = require('./helpers/recordPages')
const jadeCalendar = require('./fixtures/jade-calendar.cjs')
const { readSource } = require('./sourceFiles')
const { dateDialSurface } = require('./tools/dateDialSurface.cjs')
const { renderWxmlAttribute, wxmlOpeningTags } = require('./wxmlTemplate')

const ROOM_A = 'ROOM01'
const ROOM_B = 'ROOM02'
const HOME = '/pages/index/index'
const list = (app, roomCode, collection) => app.cloud.when({ name: 'dataOp', data: { action: 'list', roomCode, collection } })

const wxml = readSource('pages/index/index.wxml')
const retryTag = wxmlOpeningTags(wxml).find(tag => tag.attrs.bindtap === 'retryRefresh')
const retryText = wxml.match(/<text class="refresh-retry-text">([^<]+)<\/text>/)[1]
const explanation = '同步后可回顾'

test('an unsynced collection explains paused review; retry restores both neighbours without moving the chosen day', async () => {
  const choices = []
  const date = '2026-06-03'
  for (const [failed, category] of [['periods', '经期'], ['memories', '欢乐时光']]) {
    const records = jadeCalendar()
    const app = createMiniProgram({ storage: { roomCode: ROOM_A }, now: '2026-06-22T12:00:00' })
    try {
      const known = failed === 'periods' ? 'memories' : 'periods'
      list(app, ROOM_A, known).reply(listed(records[known], 'paired'))
      const retry = list(app, ROOM_A, failed).reject(new Error('synthetic offline'))
      const home = app.launch(HOME)
      await app.settle()
      await app.dispatch(home, 'onDayTap', { currentTarget: { dataset: { date } } })
      await app.settle()
      const paused = app.rendered(home)
      assert.equal(paused.selectedDate, date)
      assert.match(paused.selectedDaySummary, new RegExp(category + '未同步'))
      assert.deepEqual(paused.adjacentRecords, { previous: null, next: null })
      assert.equal(paused.refreshRetryVisible, true)
      const label = renderWxmlAttribute(retryTag.attrs['aria-label'], paused)
      const text = renderWxmlAttribute(retryText, paused)
      assert.ok(label.includes(category) && text.includes(category))
      choices.push([category, text, label])

      const response = retry.defer()
      const retrying = app.dispatch(home, 'retryRefresh')
      await app.settle()
      assert.equal(app.rendered(home).selectedDate, date, 'the selected day stays put while retry is in flight')
      response.resolve(listed(records[failed], 'paired'))
      await retrying
      await app.settle()
      const recovered = app.rendered(home)
      assert.equal(recovered.selectedDate, date)
      assert.equal(recovered.dateDial.digits, '03')
      assert.deepEqual([recovered.adjacentRecords.previous.date, recovered.adjacentRecords.next.date], ['2026-06-01', '2026-06-12'])
      assert.equal(recovered.refreshRetryVisible, false)
      if (failed === 'memories') {
        const reads = listCalls(app).length
        await app.dispatch(home, 'nextMonth')
        await app.settle()
        const emptyMonth = app.rendered(home)
        assert.equal(emptyMonth.selectedDate, '2026-07-03')
        assert.equal(emptyMonth.days.some(day => day.isPeriod || day.isMemory), false)
        assert.equal(emptyMonth.hasRecords, true, 'an empty month is not a first-record room')
        const previous = emptyMonth.adjacentRecords.previous.date
        await app.dispatch(home, 'onReviewTap', { currentTarget: { dataset: { side: 'previous', date: previous } } })
        await app.settle()
        assert.equal(app.rendered(home).selectedDate, '2026-06-20')
        assert.equal(listCalls(app).length, reads)
      }
    } finally {
      app.teardown()
    }
  }
  assert.deepEqual(choices.filter(([, text, label]) => !text.includes(explanation) || !label.includes(explanation)), [],
    'both cases need a visible and spoken reason for paused review')
})

test('returning to a different Room never shows the old sync status, dial or open detail', async t => {
  const surface = await dateDialSurface()
  const { app, home, data, frames, commands } = surface
  t.after(() => app.teardown())
  const oldPeriods = list(app, ROOM_A, 'periods').defer()
  const oldMemories = list(app, ROOM_A, 'memories').defer()
  const oldRefresh = home.onPullDownRefresh()
  await app.settle()
  assert.equal(data().syncStatusMounted && data().syncStatusText, '正在刷新')

  await surface.tap('day-cell', { date: '2026-06-03' })
  await surface.frame(32)
  const [lateFrame] = frames.values()
  assert.ok(lateFrame && data().dialPainted, 'Room A actually painted the historical dial')
  await surface.tap('date-dial')
  assert.equal(data().selectedDayDetail.memories[0].recordId, 'example-2')
  assert.equal(Object.hasOwn(data().selectedDayDetail.memories[0], 'note'), false)

  const newPeriods = list(app, ROOM_B, 'periods').defer()
  const newMemories = list(app, ROOM_B, 'memories').defer()
  app.hide()
  await app.settle()
  const hidden = data()
  // The same live tab returns after another Room was stored while it was hidden.
  app.wx.setStorageSync('roomCode', ROOM_B)
  const firstNewPatch = home.setDataCalls.length
  commands.length = 0
  app.show()
  await app.settle()
  assert.deepEqual(listCalls(app).slice(-2).map(call => call.data.roomCode), [ROOM_B, ROOM_B])

  const pending = data()
  assert.equal(pending.loading, true)
  assert.equal(pending.hasLoadedHomeData, false)
  assert.equal(pending.selectedDate, '2026-06-22')
  assert.equal(pending.dialPainted, false)
  assert.equal(pending.dayActionsMounted, false)
  assert.equal(pending.selectedDayDetail, null)
  const shownSyncStatus = view => view.syncStatusMounted ? view.syncStatusText : null
  const oldStatus = [shownSyncStatus(pending)]
  const visibleBeforeLoad = []
  for (const patch of home.setDataCalls.slice(firstNewPatch)) {
    Object.assign(hidden, patch)
    if (!hidden.pageHidden) visibleBeforeLoad.push([hidden.loading, hidden.hasLoadedHomeData, hidden.selectedDate, shownSyncStatus(hidden)])
  }
  assert.ok(visibleBeforeLoad.length > 0)
  for (const frame of visibleBeforeLoad) assert.deepEqual(frame, [true, false, '2026-06-22', null])

  lateFrame(Date.now())
  oldPeriods.resolve(listed([], 'paired'))
  oldMemories.resolve(listed([{ _id: 'late-a', date: '2026-06-22', note: '合成旧房迟到正文' }], 'paired'))
  await oldRefresh
  await app.settle()
  assert.equal(data().hasLoadedHomeData, false, 'a late Room A refresh must not end the Room B skeleton')
  assert.equal(commands.length, 0, 'neither late Room A frames nor late list responses can repaint the dial')
  oldStatus.push(shownSyncStatus(data()))

  newPeriods.reject(new Error('synthetic offline'))
  newMemories.resolve(listed([{ _id: 'new-b', date: '2026-06-22', note: '合成新房正文' }], 'waiting'))
  await app.settle()
  assert.equal(data().selectedDate, '2026-06-22')
  assert.equal(data().dateDial.digits, '22')
  assert.equal(data().roomPaired, false)
  assert.match(data().selectedDaySummary, /经期未同步/)
  assert.ok(data().dialPainted && commands.length > 0, 'Room B can paint its own dial')
  await surface.tap('date-dial')
  assert.deepEqual(data().selectedDayDetail.memories.map(row => row.recordId), ['new-b'])
  assert.doesNotMatch(JSON.stringify(home.setDataCalls.slice(firstNewPatch)), /合成私密标记|合成旧房迟到正文|合成新房正文|example-2|late-a/)
  assert.deepEqual(oldStatus, [null, null], 'no previous-room sync pill while the new Room is still loading')
})

test('two failed first reads keep confirmed local records with inline retry, but never survive loss of access', async t => {
  const app = createMiniProgram({ storage: { roomCode: ROOM_A }, now: '2026-06-22T12:00:00' })
  t.after(() => app.teardown())
  const offline = new Error('synthetic offline')
  const periods = list(app, ROOM_A, 'periods').reject(offline)
  const memories = list(app, ROOM_A, 'memories').reject(offline)
  const home = app.launch(HOME)
  const data = () => app.rendered(home)
  await app.settle()
  assert.equal(data().noRoom, true, 'without a record, show full-page retry')
  assert.equal(data().roomStatusAction, 'retry')
  assert.equal(data().refreshRetryVisible, false)

  const recordsTab = '/pages/period/period'
  app.wx.switchTab({ url: recordsTab })
  await app.settle()
  const records = app.currentPage
  const recordIds = () => app.rendered(records).memoryGroups.flatMap(group => group.records.map(record => record._id))
  await app.dispatch(records, 'selectSegment', { currentTarget: { dataset: { segment: 'memory' } } })
  await app.dispatch(records, 'addMemory')
  const saved = { _id: 'saved-a', date: '2026-06-22', note: '合成仅本机已确认记录' }
  app.cloud.when({ name: 'dataOp', data: { action: 'add', roomCode: ROOM_A, collection: 'memories' } })
    .reply({ code: 0, id: saved._id, record: saved })
  const editor = app.currentPage
  await app.dispatch(editor, 'save')
  await app.advance(1000)
  assert.deepEqual(recordIds(), [saved._id], 'the write was confirmed and is readable before access loss')
  assert.doesNotMatch(JSON.stringify(app.rendered(records).memoryGroups), /合成仅本机已确认记录/)
  app.wx.switchTab({ url: HOME })
  await app.settle()
  assert.equal(app.currentPage, home)

  function showsSaved() { return data().days.some(day => day.date === saved.date && day.isMemory) }
  const local = [data().noRoom, data().refreshRetryVisible, showsSaved(), data().selectedDaySummary]
  await app.dispatch(home, 'openSelectedDay')
  await app.settle()
  const detailIds = data().selectedDayDetail?.memories.map(row => row.recordId)
  await app.dispatch(home, 'closeDayActions')
  await app.advance(200)

  const denied = { code: -1, errorCode: 'ROOM_ACCESS_DENIED' }
  periods.reply(denied)
  memories.reply(denied)
  // The server re-check still points to A; its records must stay hidden until a fresh list succeeds.
  app.cloud.when('getMyRoom').reply({ code: 0, room: { roomCode: ROOM_A, status: 'waiting' } })
  app.hide()
  app.show()
  await app.settle()
  assert.equal(data().noRoom, true, 'a repair result is not an ordinary network failure')
  assert.equal(showsSaved(), false)
  assert.equal(data().selectedDayDetail, null)

  periods.reject(offline)
  memories.reject(offline)
  await app.dispatch(home, 'handleRoomStatusAction')
  await app.settle()
  assert.equal(data().noRoom, true, 'offline retry after denial must not revive old records')
  assert.equal(showsSaved(), false)
  app.wx.switchTab({ url: recordsTab })
  await app.settle()
  assert.deepEqual(recordIds(), [], 'offline retry must not revive the old record on the record tab either')

  periods.reply(listed([{ _id: 'fresh-p', startDate: saved.date, endDate: saved.date, status: 'known-end' }], 'waiting'))
  await app.dispatch(records, 'loadMemoryData')
  await app.settle()
  assert.deepEqual(recordIds(), [], 'one successful list cannot revive the failed collection on the record tab')
  app.wx.switchTab({ url: HOME })
  await app.settle()
  assert.equal(data().noRoom, false)
  assert.equal(data().days.find(day => day.date === saved.date).isPeriod, true)
  assert.equal(showsSaved(), false, 'one successful list cannot revive the failed collection on Home')
  await app.dispatch(home, 'openSelectedDay')
  await app.settle()
  assert.deepEqual(data().selectedDayDetail.memories, [])

  app.hide()
  app.wx.setStorageSync('roomCode', ROOM_B)
  list(app, ROOM_B, 'periods').reject(offline)
  list(app, ROOM_B, 'memories').reject(offline)
  app.show()
  await app.settle()
  assert.equal(data().noRoom, true, 'the next Room has no confirmed local record')
  assert.equal(showsSaved(), false)

  assert.deepEqual(local, [false, true, true, '经期未同步 · 欢乐时光未同步'])
  assert.deepEqual(detailIds, [saved._id])
})

test('loading, partial sync and failure never infer an empty day or show the first-record guide until both collections sync empty', async t => {
  const emptyGuideText = wxml.match(/<text class="empty-guide-text">([^<]+)<\/text>/)[1]
  assert.equal(emptyGuideText, '选好日期，再点这一天开始记录')

  // Partial sync with known records: unsynced states clear, known content & retry kept, future beats sync, never infer empty
  const records = jadeCalendar()
  const partialApp = createMiniProgram({ storage: { roomCode: ROOM_A }, now: '2026-06-22T12:00:00' })
  t.after(() => partialApp.teardown())
  const pendingPeriods = list(partialApp, ROOM_A, 'periods').defer()
  const pendingMemories = list(partialApp, ROOM_A, 'memories').defer()
  const partialHome = partialApp.launch(HOME)
  await partialApp.settle()
  assert.equal(partialApp.rendered(partialHome).loading, true)
  assert.equal(partialApp.rendered(partialHome).selectedDaySummary, '')
  assert.equal(partialApp.rendered(partialHome).selectedDayActionLabel, '')

  pendingPeriods.reject(new Error('synthetic offline'))
  pendingMemories.resolve(listed(records.memories, 'paired'))
  await partialApp.settle()
  const atToday = partialApp.rendered(partialHome)
  assert.equal(atToday.selectedDaySummary, '经期未同步')
  assert.equal(atToday.selectedDayActionLabel, '查看详情')
  assert.equal(atToday.refreshRetryVisible, true)
  assert.equal(atToday.hasRecords, true, 'partial sync must never show the first-record guide')
  assert.doesNotMatch(atToday.selectedDayAriaLabel, /无记录|记一条/)

  await partialApp.dispatch(partialHome, 'onDayTap', { currentTarget: { dataset: { date: '2026-06-16' } } })
  await partialApp.settle()
  const atEmptyPast = partialApp.rendered(partialHome)
  assert.equal(atEmptyPast.selectedDaySummary, '经期未同步')
  assert.equal(atEmptyPast.selectedDayActionLabel, '查看详情')
  assert.doesNotMatch(atEmptyPast.selectedDayAriaLabel, /无记录|补记这一天/)

  await partialApp.dispatch(partialHome, 'onDayTap', { currentTarget: { dataset: { date: '2026-06-12' } } })
  await partialApp.settle()
  const atKnownPast = partialApp.rendered(partialHome)
  assert.equal(atKnownPast.selectedDaySummary, '经期未同步 · 欢乐时光 2 条')
  assert.equal(atKnownPast.selectedDayActionLabel, '详情与补记')
  await partialApp.dispatch(partialHome, 'openSelectedDay')
  await partialApp.settle()
  assert.equal(partialApp.rendered(partialHome).selectedDayDetail.memories.length, 2)
  await partialApp.dispatch(partialHome, 'closeDayActions')
  await partialApp.advance(200)

  await partialApp.dispatch(partialHome, 'onDayTap', { currentTarget: { dataset: { date: '2026-06-28' } } })
  await partialApp.settle()
  const atFuture = partialApp.rendered(partialHome)
  assert.equal(atFuture.selectedDaySummary, '6月28⁠日')
  assert.equal(atFuture.selectedDayActionLabel, '查看日期说明')

  // Empty room: guide stays hidden during loading, total failure and partial empty sync; appears only when both collections sync empty
  const emptyApp = createMiniProgram({ storage: { roomCode: ROOM_A }, now: '2026-06-22T12:00:00' })
  t.after(() => emptyApp.teardown())
  const emptyPeriods = list(emptyApp, ROOM_A, 'periods')
  const emptyMemories = list(emptyApp, ROOM_A, 'memories')
  emptyPeriods.reject(new Error('synthetic offline'))
  emptyMemories.reply(listed([], 'waiting'))
  const emptyHome = emptyApp.launch(HOME)
  await emptyApp.settle()
  assert.equal(emptyApp.rendered(emptyHome).hasRecords, true, 'one empty collection plus one failed collection must not show the empty guide')
  assert.equal(emptyApp.rendered(emptyHome).selectedDaySummary, '经期未同步')
  assert.equal(emptyApp.rendered(emptyHome).selectedDayActionLabel, '查看详情')

  emptyPeriods.reply(listed([], 'waiting'))
  await emptyApp.dispatch(emptyHome, 'retryRefresh')
  await emptyApp.settle()
  const syncedEmpty = emptyApp.rendered(emptyHome)
  assert.equal(syncedEmpty.hasRecords, false)
  assert.equal(syncedEmpty.selectedDaySummary, '6月22⁠日')
  assert.equal(syncedEmpty.selectedDayActionLabel, '记一条')
})
