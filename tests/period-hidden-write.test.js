const assert = require('node:assert/strict')
const test = require('node:test')
const { createMiniProgram } = require('./helpers/miniProgram')
const { cancelHiddenConfirmation, recordWrites: writes } = require('./helpers/recordPages')

const ongoing = { _id: 'current', startDate: '2026-02-22', endDate: '', status: 'ongoing' }
const today = '2026-03-01'
const choice = action => ({ currentTarget: { dataset: { action } } })
const option = value => ({ currentTarget: { dataset: { value } } })
const periods = (app, action) => app.cloud.when({ name: 'dataOp', data: { collection: 'periods', action } })

async function openEditor(t, records) {
  const app = createMiniProgram({ now: '2026-03-01T12:00:00+08:00', storage: { roomCode: 'ROOM01' } })
  t.after(() => app.teardown())
  app.cloud.when('getMyRoom').reply({ code: 0, room: { roomCode: 'ROOM01', status: 'waiting' } })
  app.cloud.when({ name: 'dataOp', data: { collection: 'memories', action: 'list' } }).reply({ code: 0, data: [] })
  periods(app, 'list').reply({ code: 0, data: records })
  const home = app.launch('/pages/index/index')
  await app.flush()
  await app.dispatch(home, 'quickPeriod')
  await app.settle()
  return { app, home, page: app.currentPage }
}

test('period: a queued save after hiding the completion editor cannot end the period', async t => {
  const { app, page, home } = await openEditor(t, [ongoing])
  const saved = { ...ongoing, status: 'known-end', endDate: today, duration: 8, flow: 'heavy', symptoms: ['cramps'] }
  periods(app, 'update').reply({ code: 0, record: saved })
  await app.dispatch(page, 'selectFlow', option('heavy'))
  await app.dispatch(page, 'toggleSymptom', option('cramps'))
  app.hide()
  await app.dispatch(page, 'save')
  await app.settle()
  assert.deepEqual(writes(app).map(call => call.action), [])
  assert.equal(JSON.parse(app.storage['recordDraft:periods:current']).flow, 'heavy')
  assert.deepEqual(JSON.parse(app.storage['recordDraft:periods:current']).symptoms, ['cramps'])
  assert.equal(Object.hasOwn(JSON.parse(app.storage['recordDraft:periods:current']), 'note'), false)
  assert.equal(app.rendered(page).submitted, false)

  app.show()
  await app.settle()
  assert.equal(app.rendered(page).flow, 'heavy')
  assert.deepEqual(app.rendered(page).symptoms, ['cramps'])
  await app.dispatch(page, 'save')
  assert.deepEqual(writes(app).map(({ action, id, data }) => [action, id, data.status, data.endDate, data.duration, data.flow, data.symptoms]),
    [['update', ongoing._id, 'known-end', today, 8, 'heavy', ['cramps']]])
  assert.equal(Object.hasOwn(writes(app)[0].data, 'note'), false)
  periods(app, 'list').reply({ code: 0, data: [saved] })
  await app.flush()
  assert.equal(app.currentPage, home)
  const day = app.rendered(home).days.find(day => day.date === today)
  assert.equal(day.isPeriod, true)
  assert.equal(day.periodOpenEnd, false)
})

test('period: hidden save leaves structured input ready for an explicit foreground save without note-focus blocking', async t => {
  const { app, page } = await openEditor(t, [])
  const saved = { _id: 'new-period', startDate: today, status: 'ongoing', endDate: '', flow: 'normal', symptoms: ['tired'] }
  periods(app, 'add').reply({ code: 0, record: saved })
  await app.dispatch(page, 'selectFlow', option('normal'))
  await app.dispatch(page, 'toggleSymptom', option('tired'))
  app.hide()
  await app.dispatch(page, 'save')
  await app.settle()
  assert.deepEqual(writes(app), [])

  app.show()
  await app.settle()
  // Even if noteFocused were toggled directly on the shared page mixin, Period no longer blocks save while noteFocused.
  page.onNoteFocus({ detail: { height: 260 } })
  await app.dispatch(page, 'save')
  assert.deepEqual(writes(app).map(call => [call.action, call.data.status, call.data.flow, call.data.symptoms]), [['add', 'ongoing', 'normal', ['tired']]])
  assert.equal(Object.hasOwn(writes(app)[0].data, 'note'), false)
})

test('period: a late delete tap cannot open a confirmation behind the hidden page', async t => {
  const { app, page } = await openEditor(t, [ongoing])
  app.hide()
  const lateDelete = app.dispatch(page, 'delete')
  await app.settle()
  assert.equal(app.rendered(page).confirmationMounted, false)
  await lateDelete
  app.show()
  const pending = app.dispatch(page, 'delete')
  await app.settle()
  assert.equal(app.rendered(page).confirmationPhase, 'open')
  await app.dispatch(page, 'onConfirmationMask')
  await app.advance(200)
  await pending
  assert.deepEqual(writes(app), [])
})

test('period: a hidden cancel keeps a late confirmation from deleting the period on return', async t => {
  const { app, page } = await openEditor(t, [ongoing])
  await cancelHiddenConfirmation(app, page, 'delete', ['confirm'])
  assert.equal(app.rendered(page).id, ongoing._id)
})

test('period: a hidden cancel rejects late create and edit choices for an overlap on return', async t => {
  const existing = { _id: 'existing', startDate: today, endDate: today, status: 'known-end' }
  const { app, page } = await openEditor(t, [existing])
  await app.dispatch(page, 'selectFlow', option('light'))
  await cancelHiddenConfirmation(app, page, 'save', ['create', 'edit'])
  assert.equal(app.rendered(page).flow, 'light')
  assert.equal(app.rendered(page).isEdit, false)
  assert.equal(app.rendered(page).saving, false)
})

test('period: only a foreground confirmation can delete the period after hiding an open sheet', async t => {
  const { app, page, home } = await openEditor(t, [ongoing])
  periods(app, 'remove').reply({ code: 0 })
  const pending = app.dispatch(page, 'delete')
  await app.settle()
  assert.equal(app.rendered(page).confirmationPhase, 'open')
  app.hide()
  await app.dispatch(page, 'onConfirmationAction', choice('confirm'))
  await app.advance(200)
  assert.deepEqual(writes(app).map(call => call.action), [])

  app.show()
  await app.settle()
  assert.equal(app.rendered(page).confirmationPhase, 'open')
  periods(app, 'list').reply({ code: 0, data: [] })
  await app.dispatch(page, 'onConfirmationAction', choice('confirm'))
  await app.advance(200)
  await pending
  assert.deepEqual(writes(app).map(call => [call.action, call.id]), [['remove', ongoing._id]])
  assert.equal(app.currentPage, home)
})

test('period: a hidden overlap choice cannot create or reopen a record before the user returns', async t => {
  const existing = { _id: 'existing', startDate: today, endDate: today, status: 'known-end' }
  const { app, page } = await openEditor(t, [existing])
  const saved = { _id: 'separate', startDate: today, status: 'ongoing', endDate: '', flow: 'heavy', symptoms: [] }
  periods(app, 'add').reply({ code: 0, record: saved })
  await app.dispatch(page, 'selectFlow', option('heavy'))
  const pending = app.dispatch(page, 'save')
  await app.settle()
  assert.equal(app.rendered(page).confirmationTitle, '这一天已有经期')
  app.hide()
  for (const action of ['create', 'edit']) {
    await app.dispatch(page, 'onConfirmationAction', choice(action))
    await app.advance(200)
    assert.deepEqual(writes(app).map(call => call.action), [])
    assert.equal(app.currentPage, page)
    assert.equal(app.rendered(page).confirmationPhase, 'open')
  }

  app.show()
  await app.dispatch(page, 'onConfirmationAction', choice('create'))
  await app.advance(200)
  await pending
  assert.deepEqual(writes(app).map(call => [call.action, call.id, call.data.flow]), [['add', '', 'heavy']])
  assert.equal(Object.hasOwn(writes(app)[0].data, 'note'), false)
})
