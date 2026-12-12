const assert = require('node:assert/strict')
const test = require('node:test')
const { createMiniProgram } = require('./helpers/miniProgram')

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

async function openNew(app, kind) {
  assert.equal(app.currentPage.route, 'pages/index/index')
  await app.dispatch(app.currentPage, kind === 'memory' ? 'quickMemory' : 'quickPeriod')
  await app.settle()
  assert.equal(app.currentPage.route, `pages/${kind}/edit/edit`)
  assert.equal(app.currentPage.data.isEdit, false)
  return app.currentPage
}

test('memory: an unread collection cannot confirm a lost add from one identical historical record', async t => {
  const app = setup(t)
  const previous = { _id: 'historical', date: today, note: '同日同内容', createdByMe: true }
  route(app, 'memories', 'list').reject(new Error('offline'))
  const home = app.launch('/pages/index/index')
  await app.flush()
  const before = app.cloud.calls.length
  const editor = await openNew(app, 'memory')
  await app.dispatch(editor, 'onNoteInput', value(previous.note))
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
  assert.equal(editor.data.note, previous.note)
  assert.equal(home.data.days.find(day => day.date === today).isMemory, false)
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
  await app.dispatch(editor, 'onNoteInput', value('相同正文'))
  route(app, 'memories', 'add').reject(new Error('not delivered'))
  route(app, 'memories', 'list').reply({ code: 0, data: [
    { _id: 'not-in-old-snapshot', date: today, note: '相同正文', createdByMe: true }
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
  await app.dispatch(editor, 'onNoteInput', value('新房间的输入'))
  route(app, 'memories', 'add').reject(new Error('not delivered'))
  route(app, 'memories', 'list').reply({ code: 0, data: [
    { _id: 'historical-b', date: today, note: '新房间的输入', createdByMe: true }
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

test('memory: a Room repair cannot send a restored draft to the newly discovered Room on retry', async t => {
  const app = setup(t)
  app.launch('/pages/index/index')
  await app.flush()
  const first = await openNew(app, 'memory')
  await app.dispatch(first, 'onNoteInput', value('原房间草稿'))
  await app.dispatch(first, 'goBack')
  await app.settle()
  const reopened = await openNew(app, 'memory')
  assert.equal(reopened.data.draftRestored, true)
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
  assert.equal(reopened.data.note, '')
  assert.equal(reopened.data.draftRestored, false)
})

test('memory: same-Room verification and a failed leave preserve the draft for retry', async t => {
  const app = setup(t)
  app.launch('/pages/index/index')
  await app.flush()
  const page = await openNew(app, 'memory')
  await app.dispatch(page, 'onNoteInput', value('仍在原房间'))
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
  assert.equal(retry.data.note, '仍在原房间')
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

async function leaveSaving(app, kind, collection, note) {
  const first = await openNew(app, kind)
  await app.dispatch(first, 'onNoteInput', value(note))
  const pending = route(app, collection, 'add').defer()
  const saving = app.dispatch(first, 'save')
  await app.settle()
  const [request] = adds(app)
  assert.equal(request.roomCode, 'ROOM01')
  assert.equal(request.data.note, note)
  await app.dispatch(first, 'goBack')
  await app.settle()
  return async () => {
    pending.resolve({ code: 0, record: { _id: 'first', ...request.data, createdByMe: true } })
    await saving
    await app.settle()
  }
}

for (const [kind, collection] of [['memory', 'memories'], ['period', 'periods']]) {
  test(`${kind}: saving a restored draft after its late success never creates a second record`, async t => {
    const app = setup(t)
    const home = app.launch('/pages/index/index')
    await app.flush()
    const finish = await leaveSaving(app, kind, collection, '未改动的第一笔')
    const reopened = await openNew(app, kind)
    assert.equal(reopened.data.draftRestored, true)
    assert.equal(reopened.data.note, '未改动的第一笔')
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

  test(`${kind}: saving the unchanged recovery while its original add is pending shares that result`, async t => {
    const app = setup(t)
    const home = app.launch('/pages/index/index')
    await app.flush()
    const finish = await leaveSaving(app, kind, collection, '正在保存')
    const reopened = await openNew(app, kind)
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

  test(`${kind}: a restored add releases after write and check timeouts and allows one explicit retry`, async t => {
    const app = setup(t)
    app.launch('/pages/index/index')
    await app.flush()
    const finish = await leaveSaving(app, kind, collection, '超时保留')
    const reopened = await openNew(app, kind)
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
    assert.equal(reopened.data.note, '超时保留')
    assert.equal(JSON.parse(app.storage[`recordDraft:${collection}:new:bound`]).note, '超时保留')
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
    const finish = await leaveSaving(app, kind, collection, '第一笔')
    const reopened = await openNew(app, kind)
    await finish()
    await app.dispatch(reopened, 'onNoteInput', value('真正新输入'))
    route(app, collection, 'add').reply({ code: 0, record: { _id: 'next', ...adds(app)[0].data, note: '真正新输入' } })
    const saving = app.dispatch(reopened, 'save')
    await app.settle()
    if (reopened.data.confirmationMounted) {
      await app.dispatch(reopened, 'onConfirmationAction', dataset({ action: 'create' }))
      await app.advance(200)
    }
    await saving
    assert.deepEqual(adds(app).map(call => call.data.note), ['第一笔', '真正新输入'])
  })

  test(`${kind}: discarding a restored draft and retyping the same text starts a distinct add`, async t => {
    const app = setup(t)
    app.launch('/pages/index/index')
    await app.flush()
    const finish = await leaveSaving(app, kind, collection, '同日同内容')
    const reopened = await openNew(app, kind)
    await app.dispatch(reopened, 'discardDraft')
    await app.dispatch(reopened, 'onNoteInput', value('同日同内容'))
    await app.dispatch(reopened, 'goBack')
    await app.settle()
    const fresh = await openNew(app, kind)
    assert.equal(fresh.data.draftRestored, true)
    assert.equal(fresh.data.note, '同日同内容')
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
    assert.deepEqual(adds(app).map(call => call.data.note), ['同日同内容', '同日同内容'])
  })

  test(`${kind}: an unscoped legacy new draft is neither displayed nor claimed by the current Room`, async t => {
    const key = `recordDraft:${collection}:new`
    const legacy = JSON.stringify({ note: '无法核实归属', ...(kind === 'memory' ? { date: today }
      : { startDate: today, status: 'ongoing', endDate: '', symptoms: [], flow: '' }) })
    const app = setup(t, { [key]: legacy })
    app.launch('/pages/index/index')
    await app.flush()
    const editor = await openNew(app, kind)
    assert.equal(editor.data.draftRestored, false)
    assert.doesNotMatch(JSON.stringify(editor.setDataCalls), /无法核实归属/)
    await app.dispatch(editor, 'onNoteInput', value('本房间的草稿'))
    await app.dispatch(editor, 'goBack')
    await app.settle()
    const reopened = await openNew(app, kind)
    assert.equal(reopened.data.draftRestored, true)
    assert.equal(reopened.data.note, '本房间的草稿')
    await app.dispatch(reopened, 'discardDraft')
    assert.equal(app.storage[key], legacy)
  })

  test(`${kind}: successful leave retires the old Room's new draft before a late response reaches the next editor`, async t => {
    const app = setup(t)
    app.launch('/pages/index/index')
    await app.flush()
    const finish = await leaveSaving(app, kind, collection, '解绑前的正文')
    await leaveAndJoin(app)
    const drafts = () => Object.entries(app.storage).filter(([key]) => key.startsWith('recordDraft:'))
    assert.deepEqual(drafts(), [])
    const current = await openNew(app, kind)
    await app.dispatch(current, 'onNoteInput', value('重新写一条'))
    app.hide()
    app.show()
    const before = drafts()
    await finish()
    assert.deepEqual(drafts(), before)
    await app.dispatch(current, 'goBack')
    await app.settle()
    const reopened = await openNew(app, kind)
    assert.equal(reopened.data.note, '重新写一条')
    assert.doesNotMatch(JSON.stringify(drafts()), /ROOM01|解绑前的正文/)
  })

  test(`${kind}: after leave and join, a late add cannot restore or submit the previous Room's same-day draft`, async t => {
    const app = setup(t)
    app.launch('/pages/index/index')
    await app.flush()
    const finish = await leaveSaving(app, kind, collection, '原房间私密内容')
    await leaveAndJoin(app)
    await finish()
    const second = await openNew(app, kind)
    const { draftRestored, note } = app.rendered(second)
    route(app, collection, 'add').reply({ code: 0, record: { _id: 'other' } })
    await app.dispatch(second, 'save')
    assert.deepEqual({ draftRestored, note, writes: adds(app).map(call => [call.roomCode, call.data.note]) }, {
      draftRestored: false, note: '', writes: [['ROOM01', '原房间私密内容'], ['ROOM02', '']]
    })
    assert.doesNotMatch(JSON.stringify(second.setDataCalls), /原房间私密内容/)
  })
}
