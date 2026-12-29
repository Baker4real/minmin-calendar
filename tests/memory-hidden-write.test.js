const assert = require('node:assert/strict')
const test = require('node:test')
const { createMiniProgram } = require('./helpers/miniProgram')
const { cancelHiddenConfirmation, recordWrites: writes } = require('./helpers/recordPages')

const date = '2026-09-20'

function openEditor(t, query = '') {
  const app = createMiniProgram({ now: '2026-09-20T12:00:00+08:00', storage: { roomCode: 'ROOM01' } })
  t.after(() => app.teardown())
  const page = app.launch(`/pages/memory/edit/edit?date=${date}${query}`)
  return { app, page }
}

test('memory edit ignores a late save while hidden and saves the retained count once on return', async t => {
  const { app, page } = openEditor(t)
  const addRoute = app.cloud.when({ name: 'dataOp', data: { action: 'add', collection: 'memories' } })
  addRoute.replyOnce({ code: 0, record: { _id: 'saved-1', date } })
  addRoute.replyOnce({ code: 0, record: { _id: 'saved-2', date } })
  await app.dispatch(page, 'increaseCount')
  app.hide()
  await app.dispatch(page, 'save')
  await app.settle()
  assert.deepEqual(writes(app), [])
  assert.deepEqual(JSON.parse(app.storage['recordDraft:memories:new:bound']), { roomCode: 'ROOM01', date, count: 2 })

  app.show()
  await app.settle()
  assert.equal(app.rendered(page).count, 2)
  await app.dispatch(page, 'save')
  assert.deepEqual(writes(app), [
    { action: 'add', collection: 'memories', id: '', roomCode: 'ROOM01', data: { date } },
    { action: 'add', collection: 'memories', id: '', roomCode: 'ROOM01', data: { date } }
  ])
  assert.equal(app.storage['recordDraft:memories:new:bound'], undefined)
})

test('memory edit ignores a late delete while hidden and allows cancellation after return', async t => {
  const { app, page } = openEditor(t, '&id=kept')
  app.hide()
  const late = app.dispatch(page, 'delete')
  await app.settle()
  assert.equal(app.rendered(page).confirmationMounted, false)
  await late

  app.show()
  const pending = app.dispatch(page, 'delete')
  await app.settle()
  assert.equal(app.rendered(page).confirmationMounted, true)
  await app.dispatch(page, 'onConfirmationClose')
  await app.advance(200)
  await pending
  assert.equal(app.rendered(page).confirmationMounted, false)
  assert.deepEqual(writes(app), [])
})

test('memory: a hidden cancel keeps a late confirmation from deleting the record on return', async t => {
  const { app, page } = openEditor(t, '&id=kept')
  await cancelHiddenConfirmation(app, page, 'delete', ['confirm'])
  assert.equal(app.rendered(page).date, date)
})

test('memory: a foreground delete choice survives a hidden cancel during exit', async t => {
  const { app, page } = openEditor(t, '&id=chosen')
  app.cloud.when({ name: 'dataOp', data: { action: 'remove', collection: 'memories' } }).reply({ code: 0 })
  const pending = app.dispatch(page, 'delete')
  await app.settle()
  await app.dispatch(page, 'onConfirmationAction', { currentTarget: { dataset: { action: 'confirm' } } })
  await app.settle()
  assert.equal(app.rendered(page).confirmationPhase, 'leaving')
  app.hide()
  await app.dispatch(page, 'onConfirmationAction', { currentTarget: { dataset: { action: 'cancel' } } })
  await app.advance(200)
  await pending
  assert.deepEqual(writes(app).map(({ action, id }) => [action, id]), [['remove', 'chosen']])
})

test('memory edit ignores a hidden delete confirmation until the user confirms on return', async t => {
  const { app, page } = openEditor(t, '&id=kept')
  app.cloud.when({ name: 'dataOp', data: { action: 'remove', collection: 'memories' } }).reply({ code: 0 })
  const confirm = () => app.dispatch(page, 'onConfirmationAction', { currentTarget: { dataset: { action: 'confirm' } } })
  const pending = app.dispatch(page, 'delete')
  await app.settle()
  assert.equal(app.rendered(page).confirmationMounted, true)
  app.hide()
  await confirm()
  await app.advance(200)
  assert.deepEqual(writes(app), [])

  app.show()
  await app.settle()
  assert.equal(app.rendered(page).confirmationPhase, 'open')
  await confirm()
  await app.advance(200)
  await pending
  assert.deepEqual(writes(app).map(({ action, id }) => [action, id]), [['remove', 'kept']])
})

test('memory edit ignores stepper changes while hidden until the page is visible again', async t => {
  const { app, page } = openEditor(t)
  await app.settle()
  await app.dispatch(page, 'increaseCount')
  await app.settle()
  assert.equal(app.rendered(page).count, 2)
  app.hide()
  await app.dispatch(page, 'increaseCount')
  await app.dispatch(page, 'decreaseCount')
  await app.settle()
  assert.equal(app.rendered(page).count, 2)

  app.show()
  await app.settle()
  await app.dispatch(page, 'increaseCount')
  await app.settle()
  assert.equal(app.rendered(page).count, 3)
})
