const assert = require('node:assert/strict')
const test = require('node:test')
const { createMiniProgram } = require('./helpers/miniProgram')
const { confirmInEditor, listCalls, roomLookups } = require('./helpers/recordPages')
const { dateDialSurface } = require('./tools/dateDialSurface.cjs')
const { renderWxmlAttribute } = require('./wxmlTemplate')

const chosen = '2026-06-03'
const today = '2026-06-22'

async function selectedHome(t) {
  const surface = await dateDialSurface()
  t.after(() => surface.app.teardown())
  await surface.tap('day-cell', { date: chosen })
  assert.equal(surface.data().selectedDate, chosen)
  assert.equal(surface.data().selectedDayDetail, null)
  return surface
}

function assertRetired({ home, data }, firstPatch) {
  const view = data()
  const sent = home.setDataCalls.slice(firstPatch).some(patch => /合成私密标记|example-2/.test(JSON.stringify(patch)))
  assert.equal(sent, false, 'no Home frame may receive the old Room record')
  assert.equal(view.selectedDayDetail, null)
  assert.equal(view.dayActionsMounted, false)
  assert.equal(view.selectedDate, today)
  assert.equal(view.dialPainted, false)
  assert.equal(view.days.some(day => day.isMemory || day.isPeriod), false)
}

test('a late Settings lookup retires Home details after the returning tab failed its silent refresh', async t => {
  const surface = await selectedHome(t)
  const { app, home, data, tap } = surface
  const lookup = app.cloud.when('getMyRoom').defer()
  app.wx.switchTab({ url: '/pages/settings/settings' })
  const settings = app.currentPage
  await app.settle()
  assert.equal(roomLookups(app), 1)
  assert.equal(app.rendered(settings).roomLoading, true)

  app.cloud.when({ name: 'dataOp', data: { action: 'list', roomCode: 'ROOM01' } }).reject(new Error('offline'))
  app.wx.switchTab({ url: '/pages/index/index' })
  await app.settle()
  assert.equal(app.currentPage, home)
  assert.equal(listCalls(app).length, 4)
  assert.equal(data().refreshRetryVisible, true)
  assert.equal(data().selectedDate, chosen)
  assert.equal(app.storage.roomCode, 'ROOM01')

  const firstPatch = home.setDataCalls.length
  lookup.resolve({ code: 0, room: { roomCode: 'ROOM02', status: 'paired' } })
  await app.settle()
  assert.equal(app.storage.roomCode, 'ROOM02')
  assert.equal(app.rendered(settings).roomCodeDisplay, 'ROOM02')
  assertRetired(surface, firstPatch)
  await tap('date-dial')
  await tap('day-summary')
  assertRetired(surface, firstPatch)
  assert.equal(app.cloud.calls.length, 5)
})

test('same-Room browsing opens the selected day and edits the displayed memory without reading again', async t => {
  const { app, data, tap } = await selectedHome(t)
  const requests = app.cloud.calls.length
  for (const entry of ['day-cell', 'day-summary', 'date-dial']) {
    await tap(entry, entry === 'day-cell' ? { date: chosen } : {})
    assert.equal(data().selectedDayDetail.memories[0].recordId, 'example-2')
    assert.equal(Object.hasOwn(data().selectedDayDetail.memories[0], 'note'), false)
    if (entry !== 'date-dial') {
      await app.dispatch(app.currentPage, 'closeDayActions')
      await app.advance(200)
    }
  }
  const { memories, revision } = data().selectedDayDetail
  await tap('memory-detail', { kind: 'memory', id: memories[0].recordId, revision })
  assert.equal(app.currentPage.route, 'pages/memory/edit/edit')
  assert.equal(app.rendered(app.currentPage).id, memories[0].recordId)
  assert.equal(app.rendered(app.currentPage).date, chosen)
  assert.equal(app.rendered(app.currentPage).note, undefined)
  assert.equal(app.cloud.calls.length, requests)
})

test('a confirmed local memory can still be opened and edited before either list succeeds', async t => {
  const app = createMiniProgram({ now: today + 'T12:00:00', storage: { roomCode: 'ROOM01' } })
  t.after(() => app.teardown())
  app.cloud.when({ name: 'dataOp', data: { action: 'list' } }).reject(new Error('offline'))
  const home = app.launch('/pages/index/index')
  await app.settle()
  const record = { _id: 'local', date: chosen, note: '本机已保存' }
  await confirmInEditor(app, { collection: 'memories', mode: 'add', record })
  await app.advance(1000)
  assert.equal(app.currentPage, home)
  const requests = app.cloud.calls.length
  const cell = { currentTarget: { dataset: { date: chosen } } }
  await app.dispatch(home, 'onDayTap', cell)
  await app.settle()
  assert.equal(app.rendered(home).selectedDaySummary, '经期未同步 · 欢乐时光未同步')
  assert.equal(app.rendered(home).selectedDayActionLabel, '详情与补记')
  await app.dispatch(home, 'onDayTap', cell)
  await app.settle()
  const { memories, revision } = app.rendered(home).selectedDayDetail
  assert.equal(memories[0].recordId, record._id)
  assert.equal(Object.hasOwn(memories[0], 'note'), false)
  const dataset = { kind: 'memory', id: memories[0].recordId, revision }
  await app.dispatch(home, 'onDayRecordTap', { currentTarget: { dataset } })
  await app.settle()
  assert.equal(app.currentPage.route, 'pages/memory/edit/edit')
  assert.equal(app.rendered(app.currentPage).id, record._id)
  assert.equal(app.cloud.calls.length, requests)
})

// Capture the rendered button (including the panel revision) before the Room changes.
function queuedDataset({ data, tag }, entry) {
  const view = data()
  const detail = view.selectedDayDetail
  const item = {
    'day-cell': view.days.find(day => day.date === chosen),
    'memory-detail': detail?.memories[0],
    'period-detail': detail?.periods[0],
    'sheet-action': detail?.actions[0]
  }[entry]
  const dataset = {}
  for (const [key, binding] of Object.entries(tag(entry).attrs)) {
    if (key.startsWith('data-')) dataset[key.slice(5)] = renderWxmlAttribute(binding, { ...view, item, side: 'next' })
  }
  return dataset
}

test('a queued first tap cannot select another date in the old calendar', async t => {
  const surface = await selectedHome(t)
  const { app, home, data, tap } = surface
  const next = data().adjacentRecords.next.date
  const firstPatch = home.setDataCalls.length
  const requests = app.cloud.calls.length
  app.wx.setStorageSync('roomCode', 'ROOM02')
  await tap('day-cell', { date: next })
  assertRetired(surface, firstPatch)
  assert.equal(app.cloud.calls.length, requests)
})

for (const roomCode of ['ROOM02', '']) {
  for (const entry of ['day-cell', 'day-summary', 'date-dial', 'period-detail', 'memory-detail', 'sheet-action', 'review-entry']) {
    test(`queued ${entry} cannot use Room A after the cache ${roomCode ? 'changes to B' : 'clears'}`, async t => {
      const surface = await selectedHome(t)
      const { app, home, data, tap } = surface
      if (['period-detail', 'memory-detail', 'sheet-action'].includes(entry)) {
        await tap('date-dial')
        assert.equal(data().dayActionsPhase, 'open')
        assert.equal(data().selectedDayDetail.memories[0].recordId, 'example-2')
        assert.equal(Object.hasOwn(data().selectedDayDetail.memories[0], 'note'), false)
      }
      const dataset = queuedDataset(surface, entry)
      app.cloud.when('getMyRoom').reply({ code: 0, room: null })
      const firstPatch = home.setDataCalls.length
      const requests = app.cloud.calls.length
      if (roomCode) app.wx.setStorageSync('roomCode', roomCode)
      else app.wx.removeStorageSync('roomCode')
      await tap(entry, dataset)
      assert.equal(app.navigation.some(item => item.method === 'navigateTo'), false, 'old edit must not navigate')
      assertRetired(surface, firstPatch)
      assert.equal(app.cloud.calls.length, requests)
    })
  }
}
