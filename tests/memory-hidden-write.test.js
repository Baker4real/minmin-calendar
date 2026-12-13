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

test('memory letter ignores a late save while hidden and saves the retained note once on return', async t => {
  const { app, page } = openEditor(t)
  const note = '一起散步\n还没写完'
  app.cloud.when({ name: 'dataOp', data: { action: 'add', collection: 'memories' } })
    .reply({ code: 0, record: { _id: 'saved', date, note } })
  await app.dispatch(page, 'onNoteFocus', { detail: { height: 280 } })
  await app.dispatch(page, 'onNoteInput', { detail: { value: note } })
  app.hide()
  await app.dispatch(page, 'save')
  await app.settle()
  assert.deepEqual(writes(app), [])
  assert.equal(JSON.parse(app.storage['recordDraft:memories:new:bound']).note, note)

  app.show()
  await app.settle()
  assert.equal(app.rendered(page).note, note)
  await app.dispatch(page, 'save')
  assert.deepEqual(writes(app), [{ action: 'add', collection: 'memories', id: '', roomCode: 'ROOM01', data: { date, note } }])
  assert.equal(app.storage['recordDraft:memories:new:bound'], undefined)
})

test('memory letter ignores a late delete while hidden and allows cancellation after return', async t => {
  const { app, page } = openEditor(t, '&id=kept&note=original')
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

test('memory: a hidden cancel keeps a late confirmation from deleting the letter on return', async t => {
  const { app, page } = openEditor(t, '&id=kept&note=original')
  await cancelHiddenConfirmation(app, page, 'delete', ['confirm'])
  assert.equal(app.rendered(page).note, 'original')
})

test('memory: a foreground delete choice survives a hidden cancel during exit', async t => {
  const { app, page } = openEditor(t, '&id=chosen&note=original')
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

test('memory letter ignores a hidden delete confirmation until the user confirms on return', async t => {
  const { app, page } = openEditor(t, '&id=kept&note=original')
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

test('memory letter ignores late focus and keyboard height while hidden until the next visible focus', async t => {
  const { app, page } = openEditor(t)
  const focus = () => app.dispatch(page, 'onNoteFocus', { detail: { height: 280 } })
  await focus()
  app.hide()
  await focus()
  await app.dispatch(page, 'onNoteKeyboardHeightChange', { detail: { height: 315 } })
  app.show()
  await app.settle()
  assert.equal(app.rendered(page).noteFocused, false)
  assert.equal(app.rendered(page).keyboardHeight, 0)

  await focus()
  await app.settle()
  assert.equal(app.rendered(page).noteFocused, true)
  assert.equal(app.rendered(page).keyboardHeight, 280)
})
