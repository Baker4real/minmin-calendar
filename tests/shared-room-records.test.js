const assert = require('node:assert/strict')
const test = require('node:test')
const { createMiniProgram } = require('./helpers/miniProgram')
const { changeEditorDate, listCalls, listed, markedDates: marked } = require('./helpers/recordPages')

// #193: one Room record copy shared by every page, observed only through real pages,
// lifecycles, platform responses and rendered data. A and B are two Rooms this device
// holds one after the other; once B is the Room, nothing of A may show.
const A = 'ROOM01'
const B = 'ROOM02'
const period = (id, date, extra = {}) => ({ _id: id, startDate: date, endDate: date, status: 'known-end', ...extra })
const memory = (id, date, extra = {}) => ({ _id: id, date, note: '', ...extra })
const tabPeriodRows = view => view.periodGroups.flatMap(year => year.months.flatMap(group => group.records))

function homeApp(t, options = {}) {
  const app = createMiniProgram({ storage: { roomCode: A }, ...options })
  t.after(() => app.teardown())
  return app
}

function listRoute(app, collection, roomCode) {
  return app.cloud.when({ name: 'dataOp', data: { action: 'list', collection, roomCode } })
}

// Room A as Home first reads it: paired, one period and one memory, both with an author.
async function launchRoomA(app) {
  listRoute(app, 'periods', A).reply(listed([period('a-p', '2026-06-01', { createdByMe: true })], 'paired'))
  listRoute(app, 'memories', A).reply(listed([memory('a-m', '2026-06-02', { createdByMe: false })], 'paired'))
  const home = app.launch('/pages/index/index')
  await app.settle()
  assert.deepEqual(marked(app, home, 'isPeriod'), ['2026-06-01'])
  assert.deepEqual(marked(app, home, 'isMemory'), ['2026-06-02'])
  return home
}

async function dayAuthors(app, page, date) {
  await app.dispatch(page, 'onDayTap', { currentTarget: { dataset: { date } } })
  await app.dispatch(page, 'openSelectedDay')
  await app.settle()
  const detail = app.rendered(page).selectedDayDetail
  return [...detail.periods, ...detail.memories].map(item => item.authorLabel || '')
}

test('shared records expose pairing as unknown, waiting and paired and clear it for another Room', async t => {
  const app = homeApp(t)
  const roomRecordsSync = require('../utils/roomRecordsSync')
  assert.equal(roomRecordsSync.getState().roomStatus, '', 'no list has supplied a pairing status')
  const periods = listRoute(app, 'periods', A).reply(listed([], 'waiting'))
  const memories = listRoute(app, 'memories', A).reply(listed([], 'waiting'))
  app.launch('/pages/index/index')
  await app.settle()
  assert.equal(roomRecordsSync.getState().roomStatus, 'waiting')

  periods.reply(listed([], 'paired'))
  memories.reply(listed([], 'paired'))
  app.hide()
  app.show()
  await app.settle()
  assert.equal(roomRecordsSync.getState().roomStatus, 'paired')
  assert.equal(roomRecordsSync.getState().roomPaired, true)

  app.wx.setStorageSync('roomCode', B)
  assert.equal(roomRecordsSync.readCurrentRoom().roomStatus, '', 'a different Room starts unknown')
  assert.equal(roomRecordsSync.getState().roomPaired, false)
})

test('a new Home instance shows the shared records at once and refreshes them silently', async t => {
  const app = homeApp(t)
  listRoute(app, 'periods', A).reply(listed([period('a-p', '2026-06-01')]))
  listRoute(app, 'memories', A).reply(listed([memory('a-m', '2026-06-02')]))
  app.launch('/pages/index/index')
  await app.settle()
  const periods = listRoute(app, 'periods', A).defer()
  const memories = listRoute(app, 'memories', A).defer()
  const home = app.launch('/pages/index/index')
  await app.settle()
  assert.equal(listCalls(app).length, 4)
  assert.equal(app.rendered(home).hasLoadedHomeData, true)
  assert.equal(app.rendered(home).loading, false)
  assert.equal(app.rendered(home).refreshing, true)
  assert.deepEqual(marked(app, home, 'isPeriod'), ['2026-06-01'])
  assert.deepEqual(marked(app, home, 'isMemory'), ['2026-06-02'])

  periods.resolve(listed([period('a-p2', '2026-06-20')]))
  memories.resolve(listed([]))
  await app.settle()
  assert.equal(app.rendered(home).refreshing, false)
  assert.deepEqual(marked(app, home, 'isPeriod'), ['2026-06-20'])
  assert.deepEqual(marked(app, home, 'isMemory'), [])
})

for (const rebound of [null, B]) {
  test(`after Settings clears the local room code and the device holds ${rebound ? 'another Room' : 'no Room'}, Home shows none of the previous Room`, async t => {
    const app = homeApp(t)
    const home = await launchRoomA(app)
    app.cloud.when('getMyRoom').reply({ code: 0, room: { roomCode: A, status: 'paired' } })
    app.wx.switchTab({ url: '/pages/settings/settings' })
    await app.settle()
    app.cloud.when('getMyRoom').reply({ code: 0, room: rebound && { roomCode: rebound, status: 'waiting' } })
    if (rebound) {
      // The other Room's memories fail to read: its unsynced collection must not fall back to Room A's.
      listRoute(app, 'periods', rebound).reply(listed([period('b-p', '2026-06-20', { createdByMe: true })]))
      listRoute(app, 'memories', rebound).reject(new Error('network down'))
    }
    const resyncing = app.dispatch(app.currentPage, 'clearData')
    await app.settle()
    await app.dispatch(app.currentPage, 'onConfirmationAction', { currentTarget: { dataset: { action: 'confirm' } } })
    await app.advance(200)
    await resyncing
    await app.settle()
    assert.equal(app.storage.roomCode, rebound || undefined)

    app.wx.switchTab({ url: '/pages/index/index' })
    await app.settle()
    assert.equal(app.currentPage, home)
    assert.deepEqual(marked(app, home, 'isMemory'), [])
    if (rebound) {
      assert.deepEqual(marked(app, home, 'isPeriod'), ['2026-06-20'])
      assert.equal(app.rendered(home).monthSummaryLine, '本月 经期 1 天 · 欢乐时光未同步')
      // The other Room brought back no pairing, so Room A's pairing does not name the author.
      assert.deepEqual(await dayAuthors(app, home, '2026-06-20'), [''])
    } else {
      assert.deepEqual(marked(app, home, 'isPeriod'), [])
      assert.equal(app.rendered(home).noRoom, true)
      assert.equal(app.rendered(home).roomStatusTitle, '还没绑定房间')
    }
  })
}

function tabShowsRoomA(patch) {
  const groupRows = [
    ...(patch.periodGroups || []).flatMap(year => year.months.flatMap(group => group.records)),
    ...(patch.memoryGroups || []).flatMap(group => group.records)
  ]
  const pathRows = Object.entries(patch)
    .filter(([key]) => key.endsWith('.records'))
    .flatMap(([, records]) => records)
  return [...groupRows, ...pathRows].some(row => row._id === 'a-p' || row._id === 'a-m')
}

// #194: the record tab lives on as a tab page while Settings moves the device to another Room.
test('a live record tab shows none of the previous Room once the device holds another Room, with that Room\'s memories failing', async t => {
  const app = homeApp(t)
  await launchRoomA(app)
  app.wx.switchTab({ url: '/pages/period/period' })
  await app.settle()
  const tab = app.currentPage
  assert.deepEqual(tabPeriodRows(app.rendered(tab)).map(row => [row._id, row.authorLabel]), [['a-p', undefined]])
  app.cloud.when('getMyRoom').reply({ code: 0, room: { roomCode: A, status: 'paired' } })
  app.wx.switchTab({ url: '/pages/settings/settings' })
  await app.settle()
  app.cloud.when('getMyRoom').reply({ code: 0, room: { roomCode: B, status: 'waiting' } })
  listRoute(app, 'periods', B).reply(listed([period('b-p', '2026-06-20', { createdByMe: true })]))
  listRoute(app, 'memories', B).reject(new Error('network down'))
  const resyncing = app.dispatch(app.currentPage, 'clearData')
  await app.settle()
  await app.dispatch(app.currentPage, 'onConfirmationAction', { currentTarget: { dataset: { action: 'confirm' } } })
  await app.advance(200)
  await resyncing
  await app.settle()
  assert.equal(app.storage.roomCode, B)

  const before = tab.setDataCalls.length
  const modals = app.wx.modals.length
  app.wx.switchTab({ url: '/pages/period/period' })
  await app.settle()
  assert.equal(app.currentPage, tab)
  const view = app.rendered(tab)
  // Room B brought back no pairing, so Room A's pairing does not name the author either.
  assert.deepEqual(tabPeriodRows(view).map(row => [row._id, row.authorLabel]), [['b-p', undefined]])
  assert.deepEqual(view.memoryGroups, [])
  assert.equal(view.memoryLoadFailed, true)
  assert.equal(view.memoryHasLoaded, false)
  assert.deepEqual(app.wx.modals.slice(modals), [], 'the failed memories prompt nothing')
  assert.deepEqual(tab.setDataCalls.slice(before).filter(tabShowsRoomA), [], 'no frame of the tab carries Room A')
})

// Settings unbind: the server leave succeeds and the app relaunches on the bind page, unbound.
// Settings looks Room A up on show; `status` is the pairing that lookup sees.
async function leaveFromSettings(app, status = 'paired') {
  app.cloud.when('getMyRoom').reply({ code: 0, room: { roomCode: A, status } })
  app.wx.switchTab({ url: '/pages/settings/settings' })
  await app.settle()
  app.cloud.when('leaveRoom').reply({ code: 0 })
  app.cloud.when('getMyRoom').reply({ code: 0, room: null })
  const leaving = app.dispatch(app.currentPage, 'unbind')
  await app.settle()
  await app.dispatch(app.currentPage, 'onConfirmationAction', { currentTarget: { dataset: { action: 'confirm' } } })
  await app.advance(200)
  await leaving
  await app.settle()
  assert.equal(app.currentPage.route, 'pages/bind/bind')
  assert.equal(app.storage.roomCode, undefined)
  return app.currentPage
}

// Create or join Room B on the bind page and enter Home the way a member does.
async function enterRoomB(app, bind, entry) {
  if (entry === 'createRoom') {
    app.cloud.when('createRoom').reply({ code: 0, room: { roomCode: B } })
    await app.dispatch(bind, 'createRoom')
    await app.settle()
    await app.dispatch(bind, 'goHome')
  } else {
    app.cloud.when('joinRoom').reply({ code: 0, roomCode: B })
    await app.dispatch(bind, 'switchTab', { currentTarget: { dataset: { tab: 'join' } } })
    await app.dispatch(bind, 'onCodeInput', { detail: { value: B } })
    await app.dispatch(bind, 'joinRoom')
  }
  await app.settle()
  assert.equal(app.currentPage.route, 'pages/index/index')
  assert.equal(app.storage.roomCode, B)
  return app.currentPage
}

function showsRoomA(patch) {
  return (patch.days || []).some(day => (day.isPeriod && day.date === '2026-06-01') || (day.isMemory && day.date === '2026-06-02'))
}

for (const [entry, failed] of [['createRoom', 'memories'], ['joinRoom', 'periods']]) {
  test(`after Room leave and ${entry === 'createRoom' ? 'creating' : 'joining'} another Room, Home never shows the previous Room, with the new Room's ${failed} failing`, async t => {
    const app = homeApp(t)
    const previous = await launchRoomA(app)
    const bind = await leaveFromSettings(app)
    const previousRenders = previous.setDataCalls.length
    listRoute(app, 'periods', B).reply(listed([period('b-p', '2026-06-20', { createdByMe: true })]))
    listRoute(app, 'memories', B).reply(listed([memory('b-m', '2026-06-12', { createdByMe: true })]))
    listRoute(app, failed, B).reject(new Error('network down'))
    const home = await enterRoomB(app, bind, entry)
    assert.notEqual(home, previous)
    assert.deepEqual(marked(app, home, 'isPeriod'), failed === 'periods' ? [] : ['2026-06-20'])
    assert.deepEqual(marked(app, home, 'isMemory'), failed === 'memories' ? [] : ['2026-06-12'])
    assert.equal(app.rendered(home).monthSummaryLine, failed === 'periods'
      ? '本月 经期未同步 · 欢乐时光 1 条' : '本月 经期 1 天 · 欢乐时光未同步')
    assert.deepEqual(home.setDataCalls.filter(showsRoomA), [], 'no frame of the new Home carries Room A')
    // Room A's pairing went with its records: Room B brought back none, so no author is named.
    assert.deepEqual(await dayAuthors(app, home, failed === 'periods' ? '2026-06-12' : '2026-06-20'), [''])
    assert.equal(previous.setDataCalls.length, previousRenders, 'the unloaded Home no longer renders')
  })
}

// The same leave as seen from the record tab and the period editor's duration hint (spec Testing Decisions).
for (const [entry, failed] of [['createRoom', 'memories'], ['joinRoom', 'periods']]) {
  test(`after Room leave and ${entry === 'createRoom' ? 'creating' : 'joining'} another Room, the record tab and the period editor's hint never show the previous Room, with the new Room's ${failed} failing`, async t => {
    const app = homeApp(t)
    await launchRoomA(app)
    app.wx.switchTab({ url: '/pages/period/period' })
    await app.settle()
    assert.deepEqual(tabPeriodRows(app.rendered(app.currentPage)).map(row => row._id), ['a-p'])
    const bind = await leaveFromSettings(app)
    // Room A's one period lasts one day and Room B's three: a three-day range is longer only than Room A's.
    listRoute(app, 'periods', B).reply(listed([period('b-p', '2026-06-20', { endDate: '2026-06-22', createdByMe: true })]))
    listRoute(app, 'memories', B).reply(listed([memory('b-m', '2026-06-12', { createdByMe: true })]))
    listRoute(app, failed, B).reject(new Error('network down'))
    await enterRoomB(app, bind, entry)

    app.wx.switchTab({ url: '/pages/period/period' })
    await app.settle()
    const tab = app.currentPage
    await app.dispatch(tab, 'toggleMonth', { currentTarget: { dataset: { key: '2026-06' } } })
    await app.settle()
    const view = app.rendered(tab)
    assert.deepEqual(tabPeriodRows(view).map(row => row._id), failed === 'periods' ? [] : ['b-p'])
    assert.deepEqual(view.memoryGroups.flatMap(group => group.records.map(row => row._id)), failed === 'memories' ? [] : ['b-m'])
    assert.equal(view[failed === 'periods' ? 'loadFailed' : 'memoryLoadFailed'], true)
    assert.deepEqual(tab.setDataCalls.filter(tabShowsRoomA), [], 'no frame of the tab carries Room A')

    app.wx.navigateTo({ url: '/pages/period/edit/edit?startDate=2026-06-10&endDate=2026-06-12' })
    await app.settle()
    const edit = app.currentPage
    assert.equal(app.rendered(edit).periodDayCountText, '共 3 天')
    assert.equal(app.rendered(edit).periodLengthHint, '', 'Room A\'s one-day period is no history here')
  })
}

test('switching Rooms drops pending partner arrivals without rendering them into the next Room', async t => {
  const app = homeApp(t)
  const home = await launchRoomA(app)
  app.hide()
  listRoute(app, 'periods', A).reply(listed([period('a-p', '2026-06-01', { createdByMe: true })], 'paired'))
  listRoute(app, 'memories', A).reply(listed([
    memory('a-m', '2026-06-02', { createdByMe: false }),
    memory('a-new', '2026-06-15', { createdByMe: false })
  ], 'paired'))
  await home.onPullDownRefresh()
  await app.settle()
  assert.deepEqual(app.rendered(home).recordFeedback, {})

  app.wx.setStorageSync('roomCode', B)
  listRoute(app, 'periods', B).reply(listed([period('b-p', '2026-06-20', { createdByMe: false })], 'paired'))
  listRoute(app, 'memories', B).reply(listed([memory('b-m', '2026-06-12', { createdByMe: false })], 'paired'))
  const frames = home.setDataCalls.length
  app.show()
  app.commit(home)
  assert.deepEqual(marked(app, home, 'isMemory'), [], 'Room A is cleared before Room B answers')
  await app.settle()
  assert.equal(home.setDataCalls.slice(frames).some(patch => (
    patch.recordFeedback && patch.recordFeedback['2026-06-15']
  )), false, 'Room A never lights during the Room B show')
  assert.deepEqual(home.setDataCalls.slice(frames).filter(showsRoomA), [], 'no Room A calendar survives the ownership checkpoint')
  assert.deepEqual(app.rendered(home).recordFeedback, {}, 'the first load of Room B is not an arrival')
  assert.deepEqual(marked(app, home, 'isPeriod'), ['2026-06-20'])
  assert.deepEqual(marked(app, home, 'isMemory'), ['2026-06-12'])
})

test('a load still in flight for the previous Room is not shared with the next Room and never lands in it', async t => {
  const app = homeApp(t)
  listRoute(app, 'periods', A).reply(listed([period('a-p', '2026-06-01', { createdByMe: true })], 'waiting'))
  listRoute(app, 'memories', A).reply(listed([memory('a-m', '2026-06-02', { createdByMe: false })], 'waiting'))
  app.launch('/pages/index/index')
  await app.settle()
  // A silent refresh of Room A still waits for both lists when the member leaves.
  const latePeriods = listRoute(app, 'periods', A).defer()
  const lateMemories = listRoute(app, 'memories', A).defer()
  app.hide()
  app.show()
  await app.settle()
  const bind = await leaveFromSettings(app, 'waiting')
  listRoute(app, 'periods', B).reply(listed([period('b-p', '2026-06-20', { createdByMe: true })], 'waiting'))
  listRoute(app, 'memories', B).reply(listed([], 'waiting'))
  const home = await enterRoomB(app, bind, 'joinRoom')
  assert.deepEqual(listCalls(app).slice(-2).map(call => call.data.roomCode), [B, B])
  assert.deepEqual(marked(app, home, 'isPeriod'), ['2026-06-20'])

  // Room A answers late, now paired and with one more record: none of it lands, nobody announces TA.
  latePeriods.resolve(listed([period('a-p', '2026-06-01'), period('a-late', '2026-06-15')], 'paired'))
  lateMemories.resolve(listed([memory('a-m', '2026-06-02')], 'paired'))
  await app.settle()
  assert.deepEqual(marked(app, home, 'isPeriod'), ['2026-06-20'])
  assert.deepEqual(marked(app, home, 'isMemory'), [])
  assert.deepEqual(home.setDataCalls.filter(showsRoomA), [])
  assert.deepEqual(await dayAuthors(app, home, '2026-06-20'), [''])
  assert.equal(app.wx.toasts.some(toast => toast.title === 'TA 已加入'), false)
})

test('a save that lands after the device moved to another Room drops the previous Room and keeps the saved record', async t => {
  const app = homeApp(t)
  const home = await launchRoomA(app)
  await app.dispatch(home, 'quickMemory')
  const edit = app.currentPage
  // While the editor is open, another flow leaves this device holding Room B.
  app.wx.setStorageSync('roomCode', B)
  const saved = memory('b-saved', '2026-06-26', { note: '测试新记录', createdByMe: true })
  app.cloud.when({ name: 'dataOp', data: { action: 'add', collection: 'memories', roomCode: B } }).reply({ code: 0, id: saved._id, record: saved })
  const periods = listRoute(app, 'periods', B).defer()
  listRoute(app, 'memories', B).reply(listed([saved]))
  await app.dispatch(edit, 'onNoteInput', { detail: { value: saved.note } })
  await app.dispatch(edit, 'save')
  await app.advance(1000)
  assert.equal(app.currentPage, home)
  assert.deepEqual(marked(app, home, 'isPeriod'), [])
  assert.deepEqual(marked(app, home, 'isMemory'), ['2026-06-26'])

  periods.resolve(listed([period('b-p', '2026-06-20')]))
  await app.settle()
  assert.deepEqual(marked(app, home, 'isPeriod'), ['2026-06-20'])
  assert.deepEqual(marked(app, home, 'isMemory'), ['2026-06-26'])
  assert.deepEqual(listCalls(app).slice(-2).map(call => call.data.roomCode), [B, B])
})

// #195: the period editor reads the shared periods, so it subscribes before reading them.
test('a period editor opened after the device moved to another Room hints and asks from that Room only', async t => {
  const app = homeApp(t)
  const home = await launchRoomA(app)
  // Another flow leaves this device holding Room B before the editor opens.
  app.wx.setStorageSync('roomCode', B)
  const periods = listRoute(app, 'periods', B).defer()
  listRoute(app, 'memories', B).reply(listed([]))
  app.wx.navigateTo({ url: '/pages/period/edit/edit?startDate=2026-06-01&endDate=2026-06-03' })
  await app.settle()
  const edit = app.currentPage
  // Room A's one-day period is no history here: three days stay within the default five.
  assert.equal(app.rendered(edit).periodDayCountText, '共 3 天')
  assert.equal(app.rendered(edit).periodLengthHint, '')
  assert.deepEqual(marked(app, home, 'isPeriod'), [])
  const saved = period('b-new', '2026-06-01', { endDate: '2026-06-03' })
  app.cloud.when({ name: 'dataOp', data: { action: 'add', collection: 'periods', roomCode: B } }).reply({ code: 0, id: saved._id, record: saved })
  const saving = app.dispatch(edit, 'save')
  await app.settle()
  periods.resolve(listed([]))
  await saving
  // Room A's period on the same start day asks nothing: only Room B's periods count.
  assert.deepEqual(app.wx.modals, [])
  assert.deepEqual(app.cloud.calls.filter(call => call.name === 'dataOp' && call.data.action !== 'list').map(call => call.data.roomCode), [B])
  assert.deepEqual(listCalls(app).slice(-2).map(call => call.data.roomCode), [B, B])
})

// Spec decision 21 / failure mode 5: the editor stays open while its own save's Room repair moves the device.
test('a period editor whose save moved the device to another Room hints and asks from that Room only', async t => {
  const app = homeApp(t)
  listRoute(app, 'periods', A).reply(listed([period('a-p', '2026-06-01', { endDate: '2026-06-03', createdByMe: true })], 'paired'))
  listRoute(app, 'memories', A).reply(listed([], 'paired'))
  const home = app.launch('/pages/index/index')
  await app.settle()
  app.wx.navigateTo({ url: '/pages/period/edit/edit?startDate=2026-06-10&endDate=2026-06-13' })
  await app.settle()
  const edit = app.currentPage
  assert.equal(app.rendered(edit).periodLengthHint, '比你通常的 3 天长，确认一下结束日？', 'Room A\'s three-day period is this Room\'s history')

  // The add into Room A is refused as stale; the repair finds this member in Room B now.
  app.cloud.when({ name: 'dataOp', data: { action: 'add', collection: 'periods', roomCode: A } })
    .reply({ code: -1, errorCode: 'ROOM_ACCESS_DENIED', msg: '无权访问该房间' })
  app.cloud.when('getMyRoom').reply({ code: 0, room: { roomCode: B, status: 'waiting' } })
  const repaired = app.dispatch(edit, 'save')
  await app.settle()
  app.respond('showModal', app.wx.modals.length - 1, { confirm: true })
  await repaired
  await app.settle()
  assert.equal(app.storage.roomCode, B)
  assert.equal(app.rendered(edit).periodLengthHint, '', 'Room A\'s history no longer counts')
  assert.deepEqual(marked(app, home, 'isPeriod'), [], 'Home under the editor drops Room A too')

  // A start day inside Room A's period asks nothing: Room B's periods are read once, then the save goes on.
  await changeEditorDate(app, edit, 'onStartChange', '2026-06-02')
  assert.equal(app.rendered(edit).periodLengthHint, '比你通常的 5 天长，确认一下结束日？', 'Room B has no history, so the default rather than Room A\'s three-day history applies')
  const periodsB = listRoute(app, 'periods', B).defer()
  listRoute(app, 'memories', B).reply(listed([]))
  const saved = period('b-new', '2026-06-02', { endDate: '2026-06-13' })
  app.cloud.when({ name: 'dataOp', data: { action: 'add', collection: 'periods', roomCode: B } }).reply({ code: 0, id: saved._id, record: saved })
  const modals = app.wx.modals.length
  const saving = app.dispatch(edit, 'save')
  await app.settle()
  periodsB.resolve(listed([]))
  await saving
  assert.deepEqual(app.wx.modals.slice(modals), [], 'Room A\'s period on that day asks nothing')
  assert.deepEqual(app.cloud.calls.filter(call => call.name === 'dataOp' && call.data.action === 'add').map(call => call.data.roomCode), [A, B])
  assert.deepEqual(listCalls(app).slice(2).map(call => [call.data.collection, call.data.roomCode]), [['periods', B], ['memories', B]])
})

test('records Home read after its own Room lookup belong to the Room the lookup found, so the next show refreshes them silently', async t => {
  const app = homeApp(t)
  const home = await launchRoomA(app)
  app.cloud.when('getMyRoom').reply({ code: 0, room: { roomCode: A, status: 'paired' } })
  app.wx.switchTab({ url: '/pages/settings/settings' })
  await app.settle()
  // Settings clears the local room code while the server has no Room for this member.
  app.cloud.when('getMyRoom').reply({ code: 0, room: null })
  const resyncing = app.dispatch(app.currentPage, 'clearData')
  await app.settle()
  await app.dispatch(app.currentPage, 'onConfirmationAction', { currentTarget: { dataset: { action: 'confirm' } } })
  await app.advance(200)
  await resyncing
  await app.settle()
  assert.equal(app.storage.roomCode, undefined)

  // By the time Home shows, the member is in Room B, which Home's load finds with no local room code.
  app.cloud.when('getMyRoom').reply({ code: 0, room: { roomCode: B, status: 'waiting' } })
  listRoute(app, 'periods', B).reply(listed([period('b-p', '2026-06-20')]))
  listRoute(app, 'memories', B).reply(listed([memory('b-m', '2026-06-12')]))
  app.wx.switchTab({ url: '/pages/index/index' })
  await app.settle()
  assert.equal(app.storage.roomCode, B)
  assert.deepEqual(marked(app, home, 'isPeriod'), ['2026-06-20'])
  assert.deepEqual(marked(app, home, 'isMemory'), ['2026-06-12'])

  const periods = listRoute(app, 'periods', B).defer()
  const memories = listRoute(app, 'memories', B).defer()
  app.hide()
  app.show()
  await app.settle()
  assert.equal(app.rendered(home).loading, false)
  assert.equal(app.rendered(home).refreshing, true)
  assert.deepEqual(marked(app, home, 'isPeriod'), ['2026-06-20'])
  assert.deepEqual(marked(app, home, 'isMemory'), ['2026-06-12'])
  periods.resolve(listed([period('b-p', '2026-06-20')]))
  memories.resolve(listed([memory('b-m', '2026-06-12')]))
  await app.settle()
  assert.equal(app.rendered(home).refreshing, false)
  assert.deepEqual(marked(app, home, 'isPeriod'), ['2026-06-20'])
})

for (const [repair, rebound, title] of [
  [{ code: 0, room: { roomCode: B, status: 'waiting' } }, B, '已重新连上房间'],
  [{ code: 0, room: null }, undefined, '已不在这个房间']
]) {
  test(`a Room repair that leaves the device ${rebound ? 'in another Room' : 'without a Room'} keeps nothing of the previous Room behind the Room status`, async t => {
    const app = homeApp(t)
    const home = await launchRoomA(app)
    // Room A refuses its lists as stale; the repair finds where this member is now.
    listRoute(app, 'periods', A).reply({ code: -1, errorCode: 'ROOM_ACCESS_DENIED' })
    listRoute(app, 'memories', A).reply({ code: -1, errorCode: 'ROOM_ACCESS_DENIED' })
    app.cloud.when('getMyRoom').reply(repair)
    app.hide()
    app.show()
    await app.settle()
    assert.equal(app.storage.roomCode, rebound)
    assert.equal(app.rendered(home).noRoom, true)
    assert.equal(app.rendered(home).roomStatusTitle, title)
    assert.deepEqual(marked(app, home, 'isPeriod'), [])
    assert.deepEqual(marked(app, home, 'isMemory'), [])
    if (!rebound) return

    listRoute(app, 'periods', B).reply(listed([period('b-p', '2026-06-20')]))
    listRoute(app, 'memories', B).reply(listed([]))
    await app.dispatch(home, 'handleRoomStatusAction')
    await app.settle()
    assert.equal(app.rendered(home).noRoom, false)
    assert.deepEqual(marked(app, home, 'isPeriod'), ['2026-06-20'])
    assert.deepEqual(marked(app, home, 'isMemory'), [])
  })
}

test('adding a same-day memory places it after existing records of that date before refresh and matches cloud order', async t => {
  const app = homeApp(t, { now: '2026-06-22T12:00:00+08:00', storage: { roomCode: A, recordTabSegment: 'memory' } })
  const roomRecordsSync = require('../utils/roomRecordsSync')
  const existing = [
    memory('m-newer', '2026-06-20', { note: '二十日', createdByMe: true }),
    memory('m-first', '2026-06-12', { note: '早', createdByMe: true }),
    memory('m-older', '2026-06-03', { note: '三日', createdByMe: false })
  ]
  listRoute(app, 'periods', A).reply(listed([], 'paired'))
  listRoute(app, 'memories', A).reply(listed(existing, 'paired'))
  const tab = app.launch('/pages/period/period')
  await app.flush()

  await app.dispatch(tab, 'addMemory')
  await changeEditorDate(app, app.currentPage, 'onDateChange', '2026-06-12')
  await app.dispatch(app.currentPage, 'onNoteInput', { detail: { value: '晚' } })
  const second = memory('m-second', '2026-06-12', { note: '晚', createdByMe: false })
  app.cloud.when({ name: 'dataOp', data: { action: 'add', collection: 'memories', roomCode: A } })
    .reply({ code: 0, id: second._id, record: second })
  await app.dispatch(app.currentPage, 'save')

  const pendingPeriods = listRoute(app, 'periods', A).defer()
  const pendingMemories = listRoute(app, 'memories', A).defer()
  await app.advance(1000)
  assert.equal(app.currentPage, tab)

  assert.deepEqual(
    roomRecordsSync.getState().collections.memories.records.map(item => item._id),
    ['m-newer', 'm-first', 'm-second', 'm-older'],
    'locally added same-day memory lands after existing entries of that date'
  )
  assert.deepEqual(
    app.rendered(tab).memoryGroups[0].records.map(row => row._id),
    ['m-newer', 'm-first', 'm-second', 'm-older']
  )

  pendingPeriods.resolve(listed([], 'paired'))
  pendingMemories.resolve(listed([existing[0], existing[1], second, existing[2]], 'paired'))
  await app.settle()
  assert.deepEqual(
    app.rendered(tab).memoryGroups[0].records.map(row => row._id),
    ['m-newer', 'm-first', 'm-second', 'm-older'],
    'cloud refresh keeps the exact same order without flipping'
  )
})

test('editing a same-day memory note keeps its slot, moving its date places it at the target date tail, and cloud refresh adopts true createdAt order', async t => {
  const app = homeApp(t, { now: '2026-06-22T12:00:00+08:00', storage: { roomCode: A, recordTabSegment: 'memory' } })
  const roomRecordsSync = require('../utils/roomRecordsSync')
  const earlierCreated = memory('m-earlier', '2026-06-20', { note: '丙', createdByMe: true })
  const first = memory('m-first', '2026-06-12', { note: '甲', createdByMe: true })
  const second = memory('m-second', '2026-06-12', { note: '乙', createdByMe: false })
  listRoute(app, 'periods', A).reply(listed([], 'paired'))
  listRoute(app, 'memories', A).reply(listed([earlierCreated, first, second], 'paired'))
  const tab = app.launch('/pages/period/period')
  await app.flush()

  // 同日只改备注：保持原来第 1 位，不挪到第 2 位之后
  const editedFirst = { ...first, note: '甲改' }
  roomRecordsSync.applyRecordChange({ collection: 'memories', mode: 'update', record: editedFirst })
  await app.settle()
  assert.deepEqual(
    roomRecordsSync.getState().collections.memories.records.map(item => item._id),
    ['m-earlier', 'm-first', 'm-second']
  )

  // 改日期从 2026-06-20 移到已有记录的 2026-06-12：本地从队首挪到该日既有记录之后
  const movedEarlier = { ...earlierCreated, date: '2026-06-12' }
  roomRecordsSync.applyRecordChange({ collection: 'memories', mode: 'update', record: movedEarlier })
  await app.settle()
  assert.deepEqual(
    roomRecordsSync.getState().collections.memories.records.map(item => item._id),
    ['m-first', 'm-second', 'm-earlier']
  )
  assert.deepEqual(
    app.rendered(tab).memoryGroups[0].records.map(row => row._id),
    ['m-first', 'm-second', 'm-earlier']
  )

  // 云端刷新返回按原始 createdAt 排好的顺序（m-earlier 更早创建）：同步模块识别同日顺序变化并采纳
  listRoute(app, 'memories', A).reply(listed([movedEarlier, editedFirst, second], 'paired'))
  await tab.onPullDownRefresh()
  await app.settle()
  assert.deepEqual(
    roomRecordsSync.getState().collections.memories.records.map(item => item._id),
    ['m-earlier', 'm-first', 'm-second']
  )
  assert.deepEqual(
    app.rendered(tab).memoryGroups[0].records.map(row => row._id),
    ['m-earlier', 'm-first', 'm-second']
  )
})
