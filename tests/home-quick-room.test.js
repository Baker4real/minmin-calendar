const assert = require('node:assert/strict')
const test = require('node:test')
const { createMiniProgram } = require('./helpers/miniProgram')
const { listCalls, roomLookups } = require('./helpers/recordPages')

const { readSource } = require('./sourceFiles')
const { wxmlOpeningTags } = require('./wxmlTemplate')
const ongoing = { _id: 'old-id', startDate: '2026-06-25', endDate: '', status: 'ongoing', note: '合成旧房备注' }

async function openHome(t, periods = [ongoing]) {
  const app = createMiniProgram({ storage: { roomCode: 'ROOM01' } })
  t.after(() => app.teardown())
  for (const collection of ['periods', 'memories']) {
    const data = collection === 'periods' ? periods : []
    app.cloud.when({ name: 'dataOp', data: { collection, action: 'list' } }).reply({ code: 0, data })
  }
  const home = app.launch('/pages/index/index')
  await app.settle()
  return { home, app }
}

test('quickPeriod cannot reopen the previous Room note after a late Memory save repairs the Room', async t => {
  const { app, home } = await openHome(t)
  assert.match(app.rendered(home).periodQuickLabel, /记结束/)
  const save = app.cloud.when({ name: 'dataOp', data: { action: 'add', collection: 'memories' } }).defer()
  await app.dispatch(home, 'quickMemory')
  await app.settle()
  const editor = app.currentPage
  assert.equal(editor.route, 'pages/memory/edit/edit')
  app.dispatch(editor, 'save')
  await app.settle()
  assert.equal(app.cloud.calls.at(-1).data.action, 'add')
  app.wx.navigateBack({})
  await app.settle()
  assert.equal(app.currentPage, home)
  assert.equal(listCalls(app).length, 4)
  app.cloud.when('getMyRoom').reply({ code: 0, room: { roomCode: 'ROOM02' } })
  save.resolve({ code: -1, errorCode: 'ROOM_ACCESS_DENIED' })
  await app.settle()
  assert.equal(app.storage.roomCode, 'ROOM02')
  const requests = app.cloud.calls.length
  await app.dispatch(home, 'quickPeriod')
  await app.settle()
  assert.doesNotMatch(JSON.stringify(app.navigation), /old-id/)
  assert.equal(app.currentPage, home)
  assert.equal(app.rendered(home).days.some(day => day.isPeriod), false)
  assert.equal(roomLookups(app), 1)
  assert.equal(app.cloud.calls.length, requests)
})

for (const entry of ['quickMemory', 'quickPeriod', 'openPredictionSheet', 'prediction-period-action']) {
  test(`${entry} rechecks the Room even without an intervening sync notification`, async t => {
    const periods = [
      { startDate: '2026-03-02', endDate: '2026-03-06' },
      { startDate: '2026-03-30', endDate: '2026-04-03' },
      { startDate: '2026-04-27', endDate: '2026-05-01' }
    ]
    const { app, home } = await openHome(t, entry === 'quickPeriod' ? [ongoing] : periods)
    let handler = entry
    if (entry === 'prediction-period-action') {
      await app.dispatch(home, 'openPredictionSheet')
      await app.settle()
      assert.equal(app.rendered(home).infoSheetPhase, 'open')
      assert.equal(app.rendered(home).predictionExplanation.periodAction.label, '记经期')
      const button = wxmlOpeningTags(readSource('pages/index/index.wxml')).find(tag => tag.classes.includes(entry))
      handler = button.attrs.bindtap
    }
    const requests = app.cloud.calls.length
    app.wx.setStorageSync('roomCode', 'ROOM02')
    await app.dispatch(home, handler)
    await app.advance(200)
    assert.equal(app.navigation.length, 1)
    assert.equal(app.rendered(home).infoSheetMounted, false)
    assert.equal(app.rendered(home).hasLoadedHomeData, false)
    assert.equal(app.cloud.calls.length, requests)
  })
}
