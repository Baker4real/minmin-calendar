const assert = require('node:assert/strict')
const test = require('node:test')
const { createMiniProgram } = require('./helpers/miniProgram')
const { changeEditorDate } = require('./helpers/recordPages')

const value = value => ({ detail: { value } })
const dataset = dataset => ({ currentTarget: { dataset } })
const route = (app, collection, action) => app.cloud.when({ name: 'dataOp', data: { collection, action } })
const adds = app => app.cloud.calls.filter(call => call.name === 'dataOp' && call.data.action === 'add').map(call => call.data)
const today = '2026-09-20'

function setup(t, storage) {
  const app = createMiniProgram({ now: `${today}T12:00:00+08:00`, storage: { roomCode: 'ROOM01', ...storage } })
  t.after(() => app.teardown())
  app.cloud.when('getMyRoom').reply({ code: 0, room: { roomCode: 'ROOM01', status: 'waiting' } })
  for (const collection of ['periods', 'memories']) route(app, collection, 'list').reply({ code: 0, data: [] })
  return app
}

async function openNew(app, kind, date) {
  assert.equal(app.currentPage.route, 'pages/index/index')
  if (kind === 'memory' && date) {
    app.wx.navigateTo({ url: `/pages/memory/edit/edit?date=${date}` })
  } else {
    await app.dispatch(app.currentPage, kind === 'memory' ? 'quickMemory' : 'quickPeriod')
  }
  await app.settle()
  assert.equal(app.currentPage.route, `pages/${kind}/edit/edit`)
  assert.equal(app.currentPage.data.isEdit, false)
  return app.currentPage
}

test('memory: an unread collection cannot confirm a lost add from one identical historical record', async t => {
  const app = setup(t)
  const previous = { _id: 'historical', date: '2026-09-18', createdByMe: true }
  route(app, 'memories', 'list').reject(new Error('offline'))
  const home = app.launch('/pages/index/index')
  await app.flush()
  const before = app.cloud.calls.length
  const editor = await openNew(app, 'memory')
  await changeEditorDate(app, editor, 'onDateChange', previous.date)
  app.hide()
  app.show()
  const draft = { ...app.storage }
  route(app, 'memories', 'add').reject(new Error('not delivered'))
  route(app, 'memories', 'list').reply({ code: 0, data: [previous] })
  const saving = app.dispatch(editor, 'save')
  await app.settle()
  assert.deepEqual(app.cloud.calls.slice(before).map(call => call.data.action), ['add', 'list'])
  assert.deepEqual({ submitted: editor.data.submitted, toasts: app.wx.toasts.map(item => item.title), storage: app.storage },
    { submitted: false, toasts: [], storage: draft })
  assert.equal(app.wx.modals.at(-1).content, '还不确定有没有存上。回到列表刷新看看，已经有了就不用再记')
  app.respond('showModal', app.wx.modals.length - 1, { confirm: true })
  await saving
  await app.advance(1000)
  assert.equal(app.currentPage, editor)
  assert.equal(editor.data.saving, false)
  assert.equal(editor.data.date, previous.date)
  assert.equal(home.data.days.find(day => day.date === previous.date).isMemory, false)
  assert.equal(app.platformCalls.vibrateShort, undefined)
  assert.equal(adds(app).length, 1)
})

test('memory: a failed background refresh leaves the previous snapshot unsafe for add confirmation', async t => {
  const app = setup(t)
  const home = app.launch('/pages/index/index')
  await app.flush()
  route(app, 'memories', 'list').reject(new Error('offline'))
  await home.onPullDownRefresh()
  await app.settle()
  const editor = await openNew(app, 'memory')
  route(app, 'memories', 'add').reject(new Error('not delivered'))
  route(app, 'memories', 'list').reply({ code: 0, data: [
    { _id: 'not-in-old-snapshot', date: today, createdByMe: true }
  ] })
  const saving = app.dispatch(editor, 'save')
  await app.settle()
  assert.equal(editor.data.submitted, false)
  assert.equal(app.wx.modals.at(-1).title, '保存失败')
  app.respond('showModal', app.wx.modals.length - 1, { confirm: true })
  await saving
  assert.equal(app.currentPage, editor)
})

test('memory: switching Rooms before save cannot reuse synchronized IDs from the previous Room', async t => {
  const app = setup(t)
  app.launch('/pages/index/index')
  await app.flush()
  const editor = await openNew(app, 'memory')
  app.wx.setStorageSync('roomCode', 'ROOM02')
  await changeEditorDate(app, editor, 'onDateChange', '2026-09-19')
  route(app, 'memories', 'add').reject(new Error('not delivered'))
  route(app, 'memories', 'list').reply({ code: 0, data: [
    { _id: 'historical-b', date: '2026-09-19', createdByMe: true }
  ] })
  const saving = app.dispatch(editor, 'save')
  await app.settle()
  assert.deepEqual(adds(app).map(call => call.roomCode), ['ROOM02'])
  assert.equal(editor.data.submitted, false)
  assert.equal(app.wx.modals.at(-1).title, '保存失败')
  app.respond('showModal', app.wx.modals.length - 1, { confirm: true })
  await saving
  assert.equal(app.currentPage, editor)
})

test('memory: a Room repair cannot resend first input from the still-open editor to another Room', async t => {
  const app = setup(t)
  app.launch('/pages/index/index')
  await app.flush()
  const editor = await openNew(app, 'memory')
  assert.equal(editor.data.draftRestored, false)
  await app.dispatch(editor, 'increaseCount')
  assert.equal(editor.data.count, 2)
  route(app, 'memories', 'add').reply({ code: -1, errorCode: 'ROOM_ACCESS_DENIED', msg: '无权访问该房间' })
  app.cloud.when('getMyRoom').reply({ code: 0, room: { roomCode: 'ROOM02', status: 'waiting' } })
  const saving = app.dispatch(editor, 'save')
  await app.settle()
  app.respond('showModal', app.wx.modals.length - 1, { confirm: true })
  await saving
  assert.equal(app.storage.roomCode, 'ROOM02')
  route(app, 'memories', 'add').reply({ code: 0, record: { _id: 'leak' } })
  await app.dispatch(editor, 'save')
  assert.deepEqual(adds(app).map(call => [call.roomCode, call.data.date]), [['ROOM01', today]])
  assert.equal(editor.data.count, 1)
  assert.equal(app.storage.recordTabSegment, undefined)
})

test('memory: a Room repair cannot send a restored draft to the newly discovered Room on retry', async t => {
  const app = setup(t)
  app.launch('/pages/index/index')
  await app.flush()
  const first = await openNew(app, 'memory')
  await app.dispatch(first, 'increaseCount')
  await app.dispatch(first, 'goBack')
  await app.settle()
  const reopened = await openNew(app, 'memory')
  assert.equal(reopened.data.draftRestored, true)
  assert.equal(reopened.data.count, 2)
  route(app, 'memories', 'add').reply({ code: -1, errorCode: 'ROOM_ACCESS_DENIED', msg: '无权访问该房间' })
  app.cloud.when('getMyRoom').reply({ code: 0, room: { roomCode: 'ROOM02', status: 'waiting' } })
  const saving = app.dispatch(reopened, 'save')
  await app.settle()
  app.respond('showModal', app.wx.modals.length - 1, { confirm: true })
  await saving
  assert.equal(app.storage.roomCode, 'ROOM02')
  route(app, 'memories', 'add').reply({ code: 0, record: { _id: 'leaked' } })
  await app.dispatch(reopened, 'save')
  assert.deepEqual(adds(app).map(call => call.roomCode), ['ROOM01'])
  assert.equal(reopened.data.count, 1)
  assert.equal(reopened.data.draftRestored, false)
})

test('period: a Room repair during the unsynced preflight cannot submit the restored draft to the new Room', async t => {
  const app = setup(t)
  route(app, 'periods', 'list').reject(new Error('offline'))
  app.launch('/pages/index/index')
  await app.flush()
  const first = await openNew(app, 'period')
  await app.dispatch(first, 'selectFlow', dataset({ value: 'heavy' }))
  await app.dispatch(first, 'goBack')
  await app.settle()
  const editor = await openNew(app, 'period')
  assert.equal(editor.data.draftRestored, true)
  assert.equal(editor.data.flow, 'heavy')
  const preflight = route(app, 'periods', 'list').defer()
  route(app, 'periods', 'add').reply({ code: 0, record: { _id: 'leak' } })
  app.cloud.when('getMyRoom').reply({ code: 0, room: { roomCode: 'ROOM02', status: 'waiting' } })
  const saving = app.dispatch(editor, 'save')
  await app.settle()
  assert.equal(editor.data.saving, true)
  assert.deepEqual(adds(app), [])
  preflight.resolve({ code: -1, errorCode: 'ROOM_ACCESS_DENIED', msg: '无权访问该房间' })
  await saving
  assert.equal(app.storage.roomCode, 'ROOM02')
  assert.deepEqual(adds(app), [])
  assert.equal(editor.data.submitted, false)
})

test('memory: a late Room repair immediately removes the previous Room from the open Home recap', async t => {
  const app = setup(t)
  const record = { _id: 'a', startDate: '2026-09-12', endDate: '', status: 'ongoing', note: '原房间经期正文' }
  route(app, 'periods', 'list').reply({ code: 0, data: [record] })
  route(app, 'memories', 'list').reply({ code: 0, data: [{ _id: 'a-m', date: today, note: '原房间信笺正文' }] })
  const home = app.launch('/pages/index/index')
  await app.flush()
  const editor = await openNew(app, 'memory')
  await changeEditorDate(app, editor, 'onDateChange', '2026-09-19')
  const pending = route(app, 'memories', 'add').defer()
  const saving = app.dispatch(editor, 'save')
  await app.settle()
  await app.dispatch(editor, 'goBack')
  await app.settle()
  await app.dispatch(home, 'openMonthlyRecap', dataset({ revision: home.data.recapEntryRevision }))
  await app.settle()
  assert.match(app.rendered(home).monthlyRecap.copyText, /欢乐时光：9月20⁠日，日期打点/)
  assert.doesNotMatch(app.rendered(home).monthlyRecap.copyText, /原房间信笺正文/)
  const before = app.cloud.calls.length
  app.cloud.when('getMyRoom').reply({ code: 0, room: { roomCode: 'ROOM02', status: 'waiting' } })
  pending.resolve({ code: -1, errorCode: 'ROOM_ACCESS_DENIED', msg: '无权访问该房间' })
  await saving
  await app.settle()
  assert.equal(app.storage.roomCode, 'ROOM02')
  assert.deepEqual(app.cloud.calls.slice(before).map(call => call.name), ['getMyRoom'])
  const frame = app.rendered(home)
  assert.equal(frame.days.some(day => day.isPeriod), false)
  assert.equal(frame.monthlyRecap, null)
  assert.doesNotMatch(JSON.stringify(frame), /原房间信笺正文/)
  assert.deepEqual(app.wx.toasts, [])
})

test('period: an overlap edit choice cannot reopen the old identity after the Room changes', async t => {
  const app = setup(t)
  const previous = { _id: 'previous', startDate: today, endDate: today, status: 'known-end', note: 'A-only-owner' }
  route(app, 'periods', 'list').reply({ code: 0, data: [previous] })
  app.launch('/pages/index/index')
  await app.flush()
  app.wx.navigateTo({ url: `/pages/period/edit/edit?startDate=${today}` })
  await app.settle()
  const editor = app.currentPage
  await app.dispatch(editor, 'selectFlow', dataset({ value: 'heavy' }))
  const saving = app.dispatch(editor, 'save')
  await app.settle()
  assert.equal(editor.data.confirmationMounted, true)
  const before = app.navigation.length
  await app.dispatch(editor, 'onConfirmationAction', dataset({ action: 'edit' }))
  app.wx.setStorageSync('roomCode', 'ROOM02')
  await app.advance(200)
  await saving
  assert.deepEqual(app.navigation.slice(before).filter(item => item.method === 'navigateTo'), [])
  assert.deepEqual(adds(app), [])
})

test('memory: a cache miss resolving to a different Room cannot redirect an existing input', async t => {
  const app = setup(t)
  app.launch('/pages/index/index')
  await app.flush()
  const editor = await openNew(app, 'memory')
  await app.dispatch(editor, 'increaseCount')
  app.wx.removeStorageSync('roomCode')
  const lookup = app.cloud.when('getMyRoom').defer()
  route(app, 'memories', 'add').reply({ code: 0, record: { _id: 'leak' } })
  const saving = app.dispatch(editor, 'save')
  await app.settle()
  assert.equal(editor.data.saving, true)
  lookup.resolve({ code: 0, room: { roomCode: 'ROOM02' } })
  await saving
  assert.deepEqual(adds(app), [])
  assert.deepEqual(app.wx.toasts, [])
  assert.equal(app.storage.roomCode, 'ROOM02')
})

test('memory: an unbound retry keeps the recovered form until the same Room resolves again', async t => {
  const app = setup(t)
  app.launch('/pages/index/index')
  await app.flush()
  const first = await openNew(app, 'memory')
  await app.dispatch(first, 'increaseCount')
  await app.dispatch(first, 'goBack')
  await app.settle()
  const editor = await openNew(app, 'memory')
  const key = 'recordDraft:memories:new:bound'
  const before = app.storage[key]
  app.wx.removeStorageSync('roomCode')
  app.cloud.when('getMyRoom').reply({ code: 0, room: null })
  const saving = app.dispatch(editor, 'save')
  await app.settle()
  assert.equal(app.wx.modals.at(-1).confirmText, '去绑定')
  app.respond('showModal', app.wx.modals.length - 1, { cancel: true, confirm: false })
  await saving
  assert.equal(app.currentPage, editor)
  assert.equal(editor.data.count, 2)
  assert.equal(app.storage[key], before)
  assert.deepEqual(adds(app), [])
  app.cloud.when('getMyRoom').reply({ code: 0, room: { roomCode: 'ROOM01' } })
  route(app, 'memories', 'add').reply({ code: 0, record: { _id: 'saved', date: today } })
  await app.dispatch(editor, 'save')
  assert.deepEqual(adds(app).map(call => [call.roomCode, call.data]), [
    ['ROOM01', { date: today }],
    ['ROOM01', { date: today }]
  ])
  assert.equal(editor.data.submitted, true)
  assert.equal(app.storage[key], undefined)
})

test('period: an untouched add merged into an ongoing record cannot later delete that ID in another Room', async t => {
  const app = setup(t)
  app.launch('/pages/index/index')
  await app.flush()
  const editor = await openNew(app, 'period')
  const record = { _id: 'old-ongoing', startDate: today, endDate: '', status: 'ongoing', note: '旧记录', symptoms: [] }
  route(app, 'periods', 'add').reply({ code: 0, reopened: true, record })
  app.respondNext('showModal', { confirm: true })
  await app.dispatch(editor, 'save')
  assert.equal(editor.data.id, 'old-ongoing')
  route(app, 'periods', 'remove').reply({ code: 0 })
  const deleting = app.dispatch(editor, 'delete')
  await app.settle()
  app.wx.setStorageSync('roomCode', 'ROOM02')
  await app.dispatch(editor, 'onConfirmationAction', dataset({ action: 'confirm' }))
  await app.advance(200)
  await deleting
  assert.deepEqual(app.cloud.calls.filter(call => call.name === 'dataOp' && call.data.action === 'remove'), [])
})

test('memory: same-Room verification and a failed leave preserve the draft for retry', async t => {
  const app = setup(t)
  app.launch('/pages/index/index')
  await app.flush()
  const page = await openNew(app, 'memory')
  await app.dispatch(page, 'increaseCount')
  await app.dispatch(page, 'goBack')
  await app.settle()
  app.wx.switchTab({ url: '/pages/settings/settings' })
  await app.settle()
  const settings = app.currentPage
  app.cloud.when('leaveRoom').reject(new Error('offline'))
  const leaving = app.dispatch(settings, 'unbind')
  await app.settle()
  await app.dispatch(settings, 'onConfirmationAction', dataset({ action: 'confirm' }))
  await app.advance(200)
  await leaving
  assert.equal(app.storage.roomCode, 'ROOM01')
  assert.equal(app.cloud.calls.filter(call => call.name === 'leaveRoom').length, 1)
  app.wx.switchTab({ url: '/pages/index/index' })
  await app.settle()
  const retry = await openNew(app, 'memory')
  assert.equal(retry.data.draftRestored, true)
  assert.equal(retry.data.count, 2)
})

async function leaveAndJoin(app) {
  app.wx.switchTab({ url: '/pages/settings/settings' })
  await app.settle()
  const settings = app.currentPage
  app.cloud.when('leaveRoom').reply({ code: 0 })
  app.cloud.when('getMyRoom').reply({ code: 0, room: null })
  const leaving = app.dispatch(settings, 'unbind')
  await app.settle()
  await app.dispatch(settings, 'onConfirmationAction', dataset({ action: 'confirm' }))
  await app.advance(200)
  await leaving
  await app.settle()
  assert.equal(app.storage.roomCode, undefined)
  const bind = app.currentPage
  assert.equal(bind.route, 'pages/bind/bind')
  app.cloud.when('joinRoom').reply({ code: 0, roomCode: 'ROOM02' })
  await app.dispatch(bind, 'switchTab', dataset({ tab: 'join' }))
  await app.dispatch(bind, 'onCodeInput', value('ROOM02'))
  await app.dispatch(bind, 'joinRoom')
  await app.settle()
  assert.equal(app.storage.roomCode, 'ROOM02')
}

const DRAFT_FIELD = {
  memory: {
    name: 'date',
    initial: today,
    first: '2026-09-18',
    second: '2026-09-17',
    apply: (app, page, next) => changeEditorDate(app, page, 'onDateChange', next)
  },
  period: {
    name: 'flow',
    initial: '',
    first: 'heavy',
    second: 'light',
    apply: async (app, page, next) => {
      if (page.data.flow === next) return
      await app.dispatch(page, 'selectFlow', dataset({ value: next || page.data.flow }))
    }
  }
}

async function openForRestoredDraft(app, kind, draftDate) {
  return openNew(app, kind, kind === 'memory' ? draftDate : undefined)
}

async function leaveSaving(app, kind, collection, initialValue) {
  const field = DRAFT_FIELD[kind]
  const first = await openNew(app, kind)
  await field.apply(app, first, initialValue)
  const pending = route(app, collection, 'add').defer()
  const saving = app.dispatch(first, 'save')
  await app.settle()
  const [request] = adds(app)
  assert.equal(request.roomCode, 'ROOM01')
  assert.equal(request.data[field.name], initialValue)
  await app.dispatch(first, 'goBack')
  await app.settle()
  return async () => {
    pending.resolve({ code: 0, record: { _id: 'first', ...request.data, createdByMe: true } })
    await saving
    await app.settle()
  }
}

test('period: legacy local drafts with note-only edits are ignored while structured fields restore without note', async t => {
  const newKey = 'recordDraft:periods:new:bound'
  const editKey = 'recordDraft:periods:p-legacy'
  const noteOnlyNew = JSON.stringify({
    startDate: today, endDate: '', status: 'ongoing', flow: '', symptoms: [], note: '旧版仅改了备注', roomCode: 'ROOM01'
  })
  const noteOnlyEdit = JSON.stringify({
    startDate: '2026-09-10', endDate: '2026-09-12', status: 'known-end', flow: 'light', symptoms: ['tired'], note: '旧版仅改了编辑备注'
  })
  const app = setup(t, { [newKey]: noteOnlyNew, [editKey]: noteOnlyEdit })
  app.launch('/pages/index/index')
  await app.flush()

  const newEditor = await openNew(app, 'period')
  assert.equal(newEditor.data.draftRestored, false)
  assert.equal(newEditor.data.note, undefined)
  assert.doesNotMatch(JSON.stringify(newEditor.setDataCalls), /旧版仅改了备注/)
  await app.dispatch(newEditor, 'goBack')
  await app.settle()

  app.wx.navigateTo({ url: '/pages/period/edit/edit?id=p-legacy&startDate=2026-09-10&endDate=2026-09-12&status=known-end&flow=light&symptoms=tired' })
  await app.settle()
  const editEditor = app.currentPage
  assert.equal(editEditor.data.draftRestored, false)
  assert.equal(editEditor.data.note, undefined)
  assert.doesNotMatch(JSON.stringify(editEditor.setDataCalls), /旧版仅改了编辑备注/)
  await app.dispatch(editEditor, 'goBack')
  await app.settle()

  // Legacy draft with both structured change and legacy note restores only structured fields and drops note on persist
  app.wx.setStorageSync(newKey, JSON.stringify({
    startDate: today, endDate: '', status: 'ongoing', flow: 'heavy', symptoms: ['cramps'], note: '旧版混合草稿备注', roomCode: 'ROOM01'
  }))
  const mixed = await openNew(app, 'period')
  assert.equal(mixed.data.draftRestored, true)
  assert.equal(mixed.data.flow, 'heavy')
  assert.deepEqual(mixed.data.symptoms, ['cramps'])
  assert.equal(mixed.data.note, undefined)
  assert.doesNotMatch(JSON.stringify(mixed.setDataCalls), /旧版混合草稿备注/)
  app.hide()
  assert.equal(Object.hasOwn(JSON.parse(app.storage[newKey]), 'note'), false)
  app.show()
  await app.dispatch(mixed, 'discardDraft')
  assert.equal(app.storage[newKey], undefined)
  assert.equal(mixed.data.draftRestored, false)
  assert.equal(mixed.data.flow, '')
  assert.deepEqual(mixed.data.symptoms, [])
})

test('memory: legacy local drafts with note-only edits are ignored while structured fields restore without note', async t => {
  const newKey = 'recordDraft:memories:new:bound'
  const editKey = 'recordDraft:memories:m-legacy'
  const noteOnlyNew = JSON.stringify({
    date: today, note: '旧版仅改了欢乐时光文字', roomCode: 'ROOM01'
  })
  const noteOnlyEdit = JSON.stringify({
    date: '2026-09-12', note: '旧版仅改了编辑文字'
  })
  const app = setup(t, { [newKey]: noteOnlyNew, [editKey]: noteOnlyEdit })
  app.launch('/pages/index/index')
  await app.flush()

  const newEditor = await openNew(app, 'memory')
  assert.equal(newEditor.data.draftRestored, false)
  assert.equal(newEditor.data.count, 1)
  assert.equal(newEditor.data.note, undefined)
  assert.doesNotMatch(JSON.stringify(newEditor.setDataCalls), /旧版仅改了欢乐时光文字/)
  await app.dispatch(newEditor, 'goBack')
  await app.settle()

  app.wx.navigateTo({ url: '/pages/memory/edit/edit?id=m-legacy&date=2026-09-12' })
  await app.settle()
  const editEditor = app.currentPage
  assert.equal(editEditor.data.draftRestored, false)
  assert.equal(editEditor.data.date, '2026-09-12')
  assert.equal(editEditor.data.note, undefined)
  assert.doesNotMatch(JSON.stringify(editEditor.setDataCalls), /旧版仅改了编辑文字/)
  await app.dispatch(editEditor, 'goBack')
  await app.settle()

  // Legacy draft with count change + retired note restores count only and drops note on persist
  app.wx.setStorageSync(newKey, JSON.stringify({
    date: today, count: 3, note: '旧版混合欢乐时光文字', roomCode: 'ROOM01'
  }))
  const mixed = await openNew(app, 'memory')
  assert.equal(mixed.data.draftRestored, true)
  assert.equal(mixed.data.date, today)
  assert.equal(mixed.data.count, 3)
  assert.equal(mixed.data.note, undefined)
  assert.doesNotMatch(JSON.stringify(mixed.setDataCalls), /旧版混合欢乐时光文字/)
  app.hide()
  assert.equal(Object.hasOwn(JSON.parse(app.storage[newKey]), 'note'), false)
  assert.equal(JSON.parse(app.storage[newKey]).count, 3)
  app.show()
  await app.dispatch(mixed, 'discardDraft')
  assert.equal(app.storage[newKey], undefined)
  assert.equal(mixed.data.draftRestored, false)
  assert.equal(mixed.data.date, today)
  assert.equal(mixed.data.count, 1)

  // Legacy edit draft with date change + retired note restores date only and strips note
  app.wx.setStorageSync(editKey, JSON.stringify({
    date: '2026-09-15', note: '旧版编辑混合文字'
  }))
  app.wx.navigateTo({ url: '/pages/memory/edit/edit?id=m-legacy&date=2026-09-12' })
  await app.settle()
  const mixedEdit = app.currentPage
  assert.equal(mixedEdit.data.draftRestored, true)
  assert.equal(mixedEdit.data.date, '2026-09-15')
  assert.equal(mixedEdit.data.note, undefined)
  assert.doesNotMatch(JSON.stringify(mixedEdit.setDataCalls), /旧版编辑混合文字/)
  app.hide()
  assert.deepEqual(JSON.parse(app.storage[editKey]), { date: '2026-09-15' })
})

for (const [kind, collection] of [['memory', 'memories'], ['period', 'periods']]) {
  const field = DRAFT_FIELD[kind]

  for (const action of ['update', 'remove']) {
    test(`${kind}: a Room change before ${action} cannot send the previous document ID`, async t => {
      const app = setup(t)
      app.launch('/pages/index/index')
      await app.flush()
      const date = kind === 'memory' ? `date=${today}` : `startDate=${today}&status=ongoing`
      app.wx.navigateTo({ url: `/pages/${kind}/edit/edit?id=old-id&${date}` })
      await app.settle()
      const editor = app.currentPage
      assert.equal(editor.data.id, 'old-id')
      await field.apply(app, editor, field.first)
      route(app, collection, action).reply({ code: 0 })
      const request = app.dispatch(editor, action === 'update' ? 'save' : 'delete')
      if (action === 'remove') {
        await app.settle()
        assert.equal(editor.data.confirmationMounted, true)
        await app.dispatch(editor, 'onConfirmationAction', dataset({ action: 'confirm' }))
      }
      app.wx.setStorageSync('roomCode', 'ROOM02')
      await app.advance(200)
      await request
      assert.deepEqual(app.cloud.calls.filter(call => call.name === 'dataOp' && call.data.action !== 'list'), [])
      assert.equal(app.storage.recordTabSegment, undefined)
    })
  }

  test(`${kind}: saving a restored draft after its late success never creates a second record`, async t => {
    const app = setup(t)
    const home = app.launch('/pages/index/index')
    await app.flush()
    const finish = await leaveSaving(app, kind, collection, field.first)
    const reopened = await openForRestoredDraft(app, kind, field.first)
    assert.equal(reopened.data.draftRestored, true)
    assert.equal(reopened.data[field.name], field.first)
    await finish()
    assert.equal(app.currentPage, reopened)
    assert.deepEqual(app.wx.toasts, [])
    route(app, collection, 'add').reply({ code: 0, record: { _id: 'duplicate', ...adds(app)[0].data } })
    const saving = app.dispatch(reopened, 'save')
    await app.settle()
    if (reopened.data.confirmationMounted) {
      await app.dispatch(reopened, 'onConfirmationAction', dataset({ action: 'create' }))
      await app.advance(200)
    }
    await saving
    assert.equal(adds(app).length, 1)
    assert.equal(app.currentPage, home)
    assert.equal(app.navigation.filter(item => item.method === 'navigateBack').length, 2)
  })

  test(`${kind}: changing a recovered field and then reverting it retains the original add`, async t => {
    const app = setup(t)
    const home = app.launch('/pages/index/index')
    await app.flush()
    const finish = await leaveSaving(app, kind, collection, field.first)
    const editor = await openForRestoredDraft(app, kind, field.first)
    await field.apply(app, editor, field.second)
    await field.apply(app, editor, field.first)
    await finish()
    route(app, collection, 'add').reply({ code: 0, record: { _id: 'duplicate', ...adds(app)[0].data } })
    const saving = app.dispatch(editor, 'save')
    await app.settle()
    if (editor.data.confirmationMounted) {
      await app.dispatch(editor, 'onConfirmationAction', dataset({ action: 'create' }))
      await app.advance(200)
    }
    await saving
    assert.equal(adds(app).length, 1)
    assert.equal(app.currentPage, home)
  })

  test(`${kind}: saving the unchanged recovery while its original add is pending shares that result`, async t => {
    const app = setup(t)
    const home = app.launch('/pages/index/index')
    await app.flush()
    const finish = await leaveSaving(app, kind, collection, field.first)
    const reopened = await openForRestoredDraft(app, kind, field.first)
    route(app, collection, 'add').reply({ code: 0, record: { _id: 'duplicate', ...adds(app)[0].data } })
    const saving = app.dispatch(reopened, 'save')
    await app.settle()
    assert.equal(adds(app).length, 1)
    assert.equal(reopened.data.saving, true)
    await finish()
    await saving
    await app.settle()
    assert.equal(app.currentPage, home)
    assert.equal(adds(app).length, 1)
    assert.deepEqual(app.wx.toasts, [])
  })

  test(`${kind}: losing the Room while waiting for a restored add never confirms it or resends it`, async t => {
    const app = setup(t)
    app.launch('/pages/index/index')
    await app.flush()
    const finish = await leaveSaving(app, kind, collection, field.first)
    const reopened = await openForRestoredDraft(app, kind, field.first)
    const waiting = app.dispatch(reopened, 'save')
    await app.settle()
    assert.equal(reopened.data.saving, true)
    app.wx.setStorageSync('roomCode', 'ROOM02')
    await finish()
    await waiting
    await app.settle()
    assert.equal(reopened.data.submitted, false)
    assert.equal(reopened.data.draftRestored, false)
    assert.equal(reopened.data[field.name], kind === 'memory' ? field.first : field.initial)
    assert.equal(app.storage.recordTabSegment, undefined)
    assert.deepEqual(app.wx.toasts, [])
    assert.equal(adds(app).length, 1)
  })

  test(`${kind}: missing Room cache while waiting leaves the original form and draft available`, async t => {
    const app = setup(t)
    app.launch('/pages/index/index')
    await app.flush()
    const finish = await leaveSaving(app, kind, collection, field.first)
    const reopened = await openForRestoredDraft(app, kind, field.first)
    const waiting = app.dispatch(reopened, 'save')
    await app.settle()
    app.wx.removeStorageSync('roomCode')
    await finish()
    await waiting
    assert.equal(app.currentPage.route, `pages/${kind}/edit/edit`)
    assert.equal(reopened.data[field.name], field.first)
    assert.equal(reopened.data.saving, false)
    assert.equal(reopened.data.submitted, false)
    assert.equal(JSON.parse(app.storage[`recordDraft:${collection}:new:bound`])[field.name], reopened.data[field.name])
    assert.equal(adds(app).length, 1)
    assert.deepEqual(app.wx.toasts, [])
    app.wx.setStorageSync('roomCode', 'ROOM01')
    route(app, collection, 'add').reply({ code: 0, record: { _id: 'retry', ...adds(app)[0].data } })
    await app.dispatch(reopened, 'save')
    assert.equal(reopened.data.submitted, true)
    assert.deepEqual(adds(app).map(call => call.roomCode), ['ROOM01', 'ROOM01'])
  })

  test(`${kind}: a restored add releases after write and check timeouts and allows one explicit retry`, async t => {
    const app = setup(t)
    app.launch('/pages/index/index')
    await app.flush()
    const finish = await leaveSaving(app, kind, collection, field.first)
    const reopened = await openForRestoredDraft(app, kind, field.first)
    const check = route(app, collection, 'list').defer()
    const saving = app.dispatch(reopened, 'save')
    await app.advance(15000)
    assert.equal(reopened.data.saving, true)
    assert.equal(adds(app).length, 1)
    await app.advance(15000)
    assert.equal(app.wx.modals.at(-1).title, '保存失败')
    app.respond('showModal', app.wx.modals.length - 1, { confirm: true })
    await saving
    assert.equal(reopened.data.saving, false)
    assert.equal(reopened.data.submitted, false)
    assert.equal(reopened.data[field.name], field.first)
    assert.equal(JSON.parse(app.storage[`recordDraft:${collection}:new:bound`])[field.name], field.first)
    await finish()
    check.resolve({ code: 0, data: [] })
    await app.settle()
    assert.equal(app.currentPage, reopened)
    route(app, collection, 'add').reply({ code: 0, record: { _id: 'retry', ...adds(app)[0].data } })
    await app.dispatch(reopened, 'save')
    assert.equal(adds(app).length, 2)
    assert.equal(reopened.data.submitted, true)
  })

  test(`${kind}: editing a restored draft after late success still submits the new fields`, async t => {
    const app = setup(t)
    app.launch('/pages/index/index')
    await app.flush()
    const finish = await leaveSaving(app, kind, collection, field.first)
    const reopened = await openForRestoredDraft(app, kind, field.first)
    await finish()
    await field.apply(app, reopened, field.second)
    route(app, collection, 'add').reply({ code: 0, record: { _id: 'next', ...adds(app)[0].data, [field.name]: field.second } })
    const saving = app.dispatch(reopened, 'save')
    await app.settle()
    if (reopened.data.confirmationMounted) {
      await app.dispatch(reopened, 'onConfirmationAction', dataset({ action: 'create' }))
      await app.advance(200)
    }
    await saving
    assert.deepEqual(adds(app).map(call => call.data[field.name]), [field.first, field.second])
  })

  test(`${kind}: discarding a restored draft and re-entering the same value starts a distinct add`, async t => {
    const app = setup(t)
    app.launch('/pages/index/index')
    await app.flush()
    const finish = await leaveSaving(app, kind, collection, field.first)
    const reopened = await openForRestoredDraft(app, kind, field.first)
    await app.dispatch(reopened, 'discardDraft')
    if (kind === 'memory') {
      await app.dispatch(reopened, 'goBack')
      await app.settle()
      const next = await openNew(app, 'memory')
      await field.apply(app, next, field.first)
      await app.dispatch(next, 'goBack')
      await app.settle()
    } else {
      await field.apply(app, reopened, field.first)
      await app.dispatch(reopened, 'goBack')
      await app.settle()
    }
    const fresh = await openForRestoredDraft(app, kind, field.first)
    assert.equal(fresh.data.draftRestored, true)
    assert.equal(fresh.data[field.name], field.first)
    const current = app.storage[`recordDraft:${collection}:new:bound`]
    await finish()
    assert.ok(current)
    assert.equal(app.storage[`recordDraft:${collection}:new:bound`], current)
    route(app, collection, 'add').reply({ code: 0, record: { _id: 'intentional', ...adds(app)[0].data } })
    const saving = app.dispatch(fresh, 'save')
    await app.settle()
    if (fresh.data.confirmationMounted) {
      await app.dispatch(fresh, 'onConfirmationAction', dataset({ action: 'create' }))
      await app.advance(200)
    }
    await saving
    assert.deepEqual(adds(app).map(call => call.data[field.name]), [field.first, field.first])
  })

  test(`${kind}: an unscoped legacy new draft is neither displayed nor claimed by the current Room`, async t => {
    const key = `recordDraft:${collection}:new`
    const legacy = JSON.stringify(kind === 'memory'
      ? { date: today, count: 4, note: '无法核实归属' }
      : { [field.name]: field.first, startDate: today, status: 'ongoing', endDate: '', symptoms: [], note: '无法核实归属' })
    const app = setup(t, { [key]: legacy })
    app.launch('/pages/index/index')
    await app.flush()
    const editor = await openNew(app, kind)
    assert.equal(editor.data.draftRestored, false)
    assert.equal(editor.data[field.name], field.initial)
    if (kind === 'memory') assert.equal(editor.data.count, 1)
    assert.doesNotMatch(JSON.stringify(editor.setDataCalls), /无法核实归属/)
    await field.apply(app, editor, field.second)
    await app.dispatch(editor, 'goBack')
    await app.settle()
    const reopened = await openForRestoredDraft(app, kind, field.second)
    assert.equal(reopened.data.draftRestored, true)
    assert.equal(reopened.data[field.name], field.second)
    await app.dispatch(reopened, 'discardDraft')
    assert.equal(app.storage[key], legacy)
  })

  test(`${kind}: successful leave retires the old Room's new draft before a late response reaches the next editor`, async t => {
    const app = setup(t)
    app.launch('/pages/index/index')
    await app.flush()
    const finish = await leaveSaving(app, kind, collection, field.first)
    await leaveAndJoin(app)
    const drafts = () => Object.entries(app.storage).filter(([key]) => key.startsWith('recordDraft:'))
    assert.deepEqual(drafts(), [])
    const current = await openNew(app, kind)
    await field.apply(app, current, field.second)
    app.hide()
    app.show()
    const before = drafts()
    await finish()
    assert.deepEqual(drafts(), before)
    await app.dispatch(current, 'goBack')
    await app.settle()
    const reopened = await openForRestoredDraft(app, kind, field.second)
    assert.equal(reopened.data[field.name], field.second)
    assert.doesNotMatch(JSON.stringify(drafts()), new RegExp(`ROOM01|${field.first}`))
  })

  test(`${kind}: first input after a blank editor changes Rooms restores only in the new Room`, async t => {
    const app = setup(t)
    app.launch('/pages/index/index')
    await app.flush()
    const editor = await openNew(app, kind)
    app.wx.setStorageSync('roomCode', 'ROOM02')
    await field.apply(app, editor, field.first)
    await app.dispatch(editor, 'goBack')
    await app.settle()
    const reopened = await openForRestoredDraft(app, kind, field.first)
    assert.equal(reopened.data.draftRestored, true)
    assert.equal(reopened.data[field.name], field.first)
    await app.dispatch(reopened, 'goBack')
    await app.settle()
    app.wx.setStorageSync('roomCode', 'ROOM01')
    app.hide()
    app.show()
    await app.settle()
    const originalRoom = await openNew(app, kind)
    assert.equal(originalRoom.data.draftRestored, false)
    assert.equal(originalRoom.data[field.name], field.initial)
    assert.deepEqual(adds(app), [])
  })

  test(`${kind}: after leave and join, a late add cannot restore or submit the previous Room's same-day draft`, async t => {
    const app = setup(t)
    app.launch('/pages/index/index')
    await app.flush()
    const finish = await leaveSaving(app, kind, collection, field.first)
    await leaveAndJoin(app)
    await finish()
    const second = await openNew(app, kind)
    const { draftRestored } = app.rendered(second)
    const valueAfterRebind = app.rendered(second)[field.name]
    route(app, collection, 'add').reply({ code: 0, record: { _id: 'other' } })
    await app.dispatch(second, 'save')
    assert.deepEqual({ draftRestored, valueAfterRebind, writes: adds(app).map(call => [call.roomCode, call.data[field.name]]) }, {
      draftRestored: false, valueAfterRebind: field.initial, writes: [['ROOM01', field.first], ['ROOM02', field.initial]]
    })
  })
}
