const assert = require('node:assert/strict')
const test = require('node:test')
const { createMiniProgram } = require('./helpers/miniProgram')
const { cancelHiddenConfirmation, recordWrites: writes } = require('./helpers/recordPages')

const ongoing = { _id: 'current', startDate: '2026-02-22', endDate: '', status: 'ongoing' }
const today = '2026-03-01'
const note = '今天早点休息一下。\n'.repeat(50)
const choice = action => ({ currentTarget: { dataset: { action } } })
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

test('period: a queued save after hiding the focused completion editor cannot end the period', async t => {
  const { app, page, home } = await openEditor(t, [ongoing])
  const saved = { ...ongoing, status: 'known-end', endDate: today, duration: 8, note }
  periods(app, 'update').reply({ code: 0, record: saved })
  await app.dispatch(page, 'onNoteFocus', { detail: { height: 280 } })
  await app.dispatch(page, 'onNoteInput', { detail: { value: note } })
  app.hide()
  await app.dispatch(page, 'save')
  await app.settle()
  assert.deepEqual(writes(app).map(call => call.action), [])
  assert.equal(JSON.parse(app.storage['recordDraft:periods:current']).note, note)
  assert.equal(app.rendered(page).submitted, false)

  app.show()
  await app.settle()
  assert.equal(app.rendered(page).note, note)
  await app.dispatch(page, 'save')
  assert.deepEqual(writes(app).map(({ action, id, data }) => [action, id, data.status, data.endDate, data.duration, data.note]),
    [['update', ongoing._id, 'known-end', today, 8, note]])
  periods(app, 'list').reply({ code: 0, data: [saved] })
  await app.flush()
  assert.equal(app.currentPage, home)
  const day = app.rendered(home).days.find(day => day.date === today)
  assert.equal(day.isPeriod, true)
  assert.equal(day.periodOpenEnd, false)
})

test('period: hidden save and focus events leave a new note ready for an explicit foreground save', async t => {
  const { app, page } = await openEditor(t, [])
  const saved = { _id: 'new-period', startDate: today, status: 'ongoing', endDate: '', note }
  periods(app, 'add').reply({ code: 0, record: saved })
  const focus = () => app.dispatch(page, 'onNoteFocus', { detail: { height: 260 } })
  await focus()
  await app.dispatch(page, 'onNoteInput', { detail: { value: note } })
  app.hide()
  await app.dispatch(page, 'save')
  await focus()
  await app.dispatch(page, 'onNoteKeyboardHeightChange', { detail: { height: 310 } })
  await app.settle()
  assert.deepEqual(writes(app), [])

  app.show()
  await app.settle()
  assert.equal(app.rendered(page).noteFocused, false)
  assert.equal(app.rendered(page).keyboardHeight, 0)
  await focus()
  await app.dispatch(page, 'save')
  assert.deepEqual(writes(app), [])
  await app.dispatch(page, 'onNoteBlur')
  await app.dispatch(page, 'save')
  assert.deepEqual(writes(app).map(call => [call.action, call.data.status, call.data.note]), [['add', 'ongoing', note]])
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
  await app.dispatch(page, 'onNoteInput', { detail: { value: note } })
  await cancelHiddenConfirmation(app, page, 'save', ['create', 'edit'])
  assert.equal(app.rendered(page).note, note)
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
  const saved = { _id: 'separate', startDate: today, status: 'ongoing', endDate: '', note }
  periods(app, 'add').reply({ code: 0, record: saved })
  await app.dispatch(page, 'onNoteInput', { detail: { value: note } })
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
  assert.deepEqual(writes(app).map(call => [call.action, call.id, call.data.note]), [['add', '', note]])
})
