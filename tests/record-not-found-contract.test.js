const assert = require('node:assert/strict')
const test = require('node:test')

const { createDataOpHandler } = require('../cloudfunctions/dataOp/dataOpHandler')
const { createRoomRecords } = require('../cloudfunctions/dataOp/roomRecords')
const { createRoomDataClient } = require('../utils/cloud')
const roomAccessOutcome = require('../utils/roomAccessOutcome')
const { createCloudDatabase } = require('./helpers/cloudDatabase')
const { createInMemoryRoomResolver } = require('./helpers/inMemoryRoomResolver')
const { createMiniProgram } = require('./helpers/miniProgram')

const ROOM_CODE = 'ROOM01'
const MEMBER = 'user-a'
const PARTNER = 'user-b'
const TODAY = '2026-06-22'

function createDataOpBackend({ periods = [], memories = [], beforeUpdate } = {}) {
  let seq = 0
  const db = createCloudDatabase({
    rooms: [{
      _id: 'room-1',
      roomCode: ROOM_CODE,
      createdBy: MEMBER,
      partnerOpenid: PARTNER,
      status: 'paired'
    }],
    periods,
    memories
  }, { beforeUpdate })
  const records = createRoomRecords({
    db,
    serverDate: () => new Date(Date.UTC(2026, 5, 22, 12, seq += 1, 0)).toISOString(),
    today: TODAY,
    getOpenid: () => MEMBER
  })
  const handler = createDataOpHandler({
    getWXContext: () => ({ OPENID: MEMBER }),
    db,
    records
  })
  return { db, handler }
}

function createHandlerBackedCloud(handler, transformResult = result => result) {
  const rawResults = []
  return {
    rawResults,
    async callFunction({ name, data }) {
      assert.equal(name, 'dataOp')
      const result = await handler(data)
      rawResults.push(result)
      return { result: transformResult(result, data) }
    }
  }
}

test('dataOp -> RoomDataClient -> roomAccessOutcome propagates RECORD_NOT_FOUND across update and remove, even when server copy changes', async () => {
  // 1. Direct missing update/remove for both collections + concurrent post-lookup delete race
  const backend = createDataOpBackend({
    memories: [{
      _id: 'm-race',
      roomCode: ROOM_CODE,
      createdBy: MEMBER,
      createdAt: '2026-06-20T08:00:00.000Z',
      date: '2026-06-20',
      note: 'before race'
    }],
    beforeUpdate({ records, id }) {
      if (id !== 'm-race') return
      const idx = records.findIndex(item => item._id === id)
      if (idx >= 0) records.splice(idx, 1)
    }
  })
  const cloud = createHandlerBackedCloud(backend.handler)
  const client = createRoomDataClient({
    cloud,
    resolver: createInMemoryRoomResolver({ kind: 'resolved', roomCode: ROOM_CODE })
  })

  const missingUpdatePeriod = await client.update('periods', 'missing-p', {
    startDate: '2026-06-10',
    endDate: '2026-06-12',
    status: 'known-end'
  })
  const raceUpdateMemory = await client.update('memories', 'm-race', {
    date: '2026-06-20',
    note: 'after race'
  })
  const missingRemovePeriod = await client.remove('periods', 'missing-p')
  const missingRemoveMemory = await client.remove('memories', 'missing-m')

  for (const [label, raw, outcome] of [
    ['update missing period', cloud.rawResults[0], missingUpdatePeriod],
    ['update deleted after lookup', cloud.rawResults[1], raceUpdateMemory],
    ['remove missing period', cloud.rawResults[2], missingRemovePeriod],
    ['remove missing memory', cloud.rawResults[3], missingRemoveMemory]
  ]) {
    assert.equal(raw.code, -1, `${label}: raw code`)
    assert.equal(raw.errorCode, 'RECORD_NOT_FOUND', `${label}: dataOp emits RECORD_NOT_FOUND`)
    assert.deepEqual(outcome, {
      kind: 'business-failure',
      errorCode: 'RECORD_NOT_FOUND',
      message: '这条记录已经不在了，请返回列表查看'
    }, `${label}: RoomDataClient preserves RECORD_NOT_FOUND`)
    assert.equal(roomAccessOutcome.isMissingRecordFailure(outcome), true, `${label}: classifier recognizes missing record`)
  }

  // 2. Rewritten server copy (no Chinese "记录不存在" substring or opaque English copy) still classifies via errorCode
  const rewordedMessages = ['目标记录已被同伴移走', 'target document gone (404)']
  for (const rewrittenMsg of rewordedMessages) {
    const rewordedCloud = createHandlerBackedCloud(backend.handler, result => (
      result.errorCode === 'RECORD_NOT_FOUND'
        ? { ...result, msg: rewrittenMsg }
        : result
    ))
    const rewordedClient = createRoomDataClient({
      cloud: rewordedCloud,
      resolver: createInMemoryRoomResolver({ kind: 'resolved', roomCode: ROOM_CODE })
    })

    const updateOutcome = await rewordedClient.update('memories', 'missing-m', { date: '2026-06-20', note: 'x' })
    const removeOutcome = await rewordedClient.remove('memories', 'missing-m')

    for (const [operation, outcome] of [['save', updateOutcome], ['delete', removeOutcome]]) {
      assert.equal(outcome.kind, 'business-failure')
      assert.equal(outcome.errorCode, 'RECORD_NOT_FOUND')
      assert.equal(roomAccessOutcome.isMissingRecordFailure(outcome), true)
      const presented = roomAccessOutcome.presentRoomAccessFailure(outcome, operation)
      assert.equal(presented.content, '这条记录已经不在了，请返回列表查看')
      assert.equal(presented.result.errorCode, 'RECORD_NOT_FOUND')
      assert.equal(roomAccessOutcome.isMissingRecordFailure(presented.result), true)
    }
  }

  // 3. Positive control: real non-missing business failures do not classify as missing records
  const futureDateFailure = await client.add('memories', { date: '2026-06-29', note: 'future' })
  assert.equal(futureDateFailure.kind, 'business-failure')
  assert.equal(Object.hasOwn(futureDateFailure, 'errorCode'), false)
  assert.equal(roomAccessOutcome.isMissingRecordFailure(futureDateFailure), false)

  const nonMissingCodedCloud = createHandlerBackedCloud(backend.handler, () => ({
    code: -1,
    errorCode: 'VALIDATION_ERROR',
    msg: '备注里包含记录不存在'
  }))
  const nonMissingClient = createRoomDataClient({
    cloud: nonMissingCodedCloud,
    resolver: createInMemoryRoomResolver({ kind: 'resolved', roomCode: ROOM_CODE })
  })
  const codedValidationFailure = await nonMissingClient.remove('memories', 'm-any')
  assert.equal(codedValidationFailure.kind, 'business-failure')
  assert.equal(codedValidationFailure.errorCode, 'VALIDATION_ERROR')
  assert.equal(roomAccessOutcome.isMissingRecordFailure(codedValidationFailure), false)
})

test('Home quick-delete wired to real dataOpHandler recognizes RECORD_NOT_FOUND with rewritten server copy and silently refreshes stale rows', async t => {
  const backend = createDataOpBackend({
    periods: [{
      _id: 'p-1',
      roomCode: ROOM_CODE,
      createdBy: MEMBER,
      createdAt: '2026-06-01T08:00:00.000Z',
      startDate: '2026-06-01',
      endDate: '2026-06-05',
      status: 'known-end',
      duration: 5,
      note: '',
      flow: 'normal',
      symptoms: []
    }],
    memories: [
      {
        _id: 'm-partner-gone',
        roomCode: ROOM_CODE,
        createdBy: PARTNER,
        createdAt: '2026-06-12T08:00:00.000Z',
        date: '2026-06-12',
        note: '对方即将删除的记录'
      },
      {
        _id: 'm-kept',
        roomCode: ROOM_CODE,
        createdBy: MEMBER,
        createdAt: '2026-06-12T09:00:00.000Z',
        date: '2026-06-12',
        note: '留下来的记录'
      }
    ]
  })

  const app = createMiniProgram({ now: `${TODAY}T12:00:00+08:00`, storage: { roomCode: ROOM_CODE } })
  t.after(() => app.teardown())

  let overrideNextRemove = null
  const cloudLog = []
  app.wx.cloud.callFunction = async options => {
    cloudLog.push({ name: options.name, data: structuredClone(options.data) })
    assert.equal(options.name, 'dataOp')
    let result
    if (options.data.action === 'remove' && overrideNextRemove) {
      const override = overrideNextRemove
      overrideNextRemove = null
      result = await override(() => backend.handler(options.data))
    } else {
      result = await backend.handler(options.data)
    }
    const response = { result }
    if (options.success) options.success(response)
    if (options.complete) options.complete(response)
    return response
  }

  const home = app.launch('/pages/index/index')
  await app.settle()

  await app.dispatch(home, 'onDayTap', { currentTarget: { dataset: { date: '2026-06-12' } } })
  await app.settle()
  await app.dispatch(home, 'openSelectedDay')
  await app.settle()
  assert.deepEqual(
    app.rendered(home).selectedDayDetail.memories.map(item => item.recordId),
    ['m-partner-gone', 'm-kept']
  )
  assert.equal(app.rendered(home).days.find(day => day.date === '2026-06-12').memoryCountLabel, '2')

  // Partner deletes m-partner-gone on the server before user confirms inline delete;
  // server also returns completely new Chinese wording alongside real RECORD_NOT_FOUND.
  const goneIdx = backend.db.data.memories.findIndex(item => item._id === 'm-partner-gone')
  assert.ok(goneIdx >= 0)
  backend.db.data.memories.splice(goneIdx, 1)
  let observedErrorCode = ''
  overrideNextRemove = async invokeReal => {
    const real = await invokeReal()
    observedErrorCode = real.errorCode
    return { ...real, msg: '云端已找不到这条内容' }
  }

  const listCallsBefore = cloudLog.filter(call => call.data.action === 'list').length
  const deleteTask = app.dispatch(home, 'onDayMemoryDeleteTap', {
    timeStamp: 100,
    currentTarget: { dataset: { id: 'm-partner-gone', revision: app.rendered(home).selectedDayDetail.revision } }
  })
  await app.settle()
  await app.dispatch(home, 'onConfirmationAction', {
    timeStamp: 200,
    currentTarget: { dataset: { action: 'confirm' } }
  })
  await app.advance(200)
  await deleteTask
  await app.settle()

  assert.equal(observedErrorCode, 'RECORD_NOT_FOUND')
  assert.equal(app.wx.toasts.at(-1).title, '这条记录已经不在了，请返回列表查看')
  assert.ok(
    cloudLog.filter(call => call.data.action === 'list').length > listCallsBefore,
    'RECORD_NOT_FOUND triggers silent roomRecordsSync.load() even with rewritten copy'
  )
  const afterRefresh = app.rendered(home)
  assert.equal(afterRefresh.dayActionBusy, false)
  assert.equal(afterRefresh.dayActionsVisible, true)
  assert.deepEqual(afterRefresh.selectedDayDetail.memories.map(item => [item.recordId, item.sequenceLabel]), [
    ['m-kept', undefined]
  ])
  assert.equal(afterRefresh.days.find(day => day.date === '2026-06-12').isMemory, true)
  assert.equal(afterRefresh.days.find(day => day.date === '2026-06-12').memoryCountLabel, '')

  // Positive control: a structured non-missing error does NOT trigger silent refresh
  const listCallsBeforeOther = cloudLog.filter(call => call.data.action === 'list').length
  overrideNextRemove = () => ({
    code: -1,
    errorCode: 'VALIDATION_ERROR',
    msg: '参数校验失败'
  })
  const nonMissingTask = app.dispatch(home, 'onDayMemoryDeleteTap', {
    timeStamp: 300,
    currentTarget: { dataset: { id: 'm-kept', revision: app.rendered(home).selectedDayDetail.revision } }
  })
  await app.settle()
  await app.dispatch(home, 'onConfirmationAction', {
    timeStamp: 400,
    currentTarget: { dataset: { action: 'confirm' } }
  })
  await app.advance(200)
  await nonMissingTask
  await app.settle()

  assert.equal(
    cloudLog.filter(call => call.data.action === 'list').length,
    listCallsBeforeOther,
    'non-missing structured error must not trigger silent list refresh'
  )
  assert.equal(app.wx.toasts.at(-1).title, '参数校验失败')
  assert.deepEqual(app.rendered(home).selectedDayDetail.memories.map(item => item.recordId), ['m-kept'])
})

test('legacy dataOp responses without errorCode still classify as missing-record failures and drive Home quick-delete silent refresh', async t => {
  // 1. Direct RoomDataClient -> roomAccessOutcome backward compatibility (pre-deploy / rollback window)
  const legacyResponses = [
    { result: { code: -1, msg: '记录不存在或无权修改' } },
    { result: { code: -1, msg: '记录不存在或无权删除' } }
  ]
  const client = createRoomDataClient({
    cloud: { callFunction: async () => legacyResponses.shift() },
    resolver: createInMemoryRoomResolver({ kind: 'resolved', roomCode: ROOM_CODE })
  })

  const legacyUpdate = await client.update('periods', 'p-old', { startDate: '2026-06-10', status: 'ongoing' })
  const legacyRemove = await client.remove('memories', 'm-old')

  for (const outcome of [legacyUpdate, legacyRemove]) {
    assert.deepEqual(outcome, {
      kind: 'business-failure',
      message: '这条记录已经不在了，请返回列表查看'
    })
    assert.equal(Object.hasOwn(outcome, 'errorCode'), false)
    assert.equal(roomAccessOutcome.isMissingRecordFailure(outcome), true)
  }

  // 2. Home quick-delete with legacy remove response (no errorCode) still silently refreshes away stale row
  const app = createMiniProgram({ now: `${TODAY}T12:00:00+08:00`, storage: { roomCode: ROOM_CODE } })
  t.after(() => app.teardown())
  app.cloud.when({ name: 'dataOp', data: { action: 'list', collection: 'periods' } })
    .reply({ code: 0, roomStatus: 'paired', data: [] })
  const memoryList = app.cloud.when({ name: 'dataOp', data: { action: 'list', collection: 'memories' } })
    .reply({
      code: 0,
      roomStatus: 'paired',
      data: [{ _id: 'm-legacy-gone', date: '2026-06-12', note: '旧云函数已删', createdByMe: false }]
    })
  app.cloud.when({ name: 'dataOp', data: { action: 'remove', collection: 'memories' } })
    .replyOnce({ code: -1, msg: '记录不存在或无权删除' })

  const home = app.launch('/pages/index/index')
  await app.settle()
  await app.dispatch(home, 'onDayTap', { currentTarget: { dataset: { date: '2026-06-12' } } })
  await app.settle()
  await app.dispatch(home, 'openSelectedDay')
  await app.settle()
  assert.deepEqual(app.rendered(home).selectedDayDetail.memories.map(item => item.recordId), ['m-legacy-gone'])

  const listsBefore = app.cloud.calls.filter(call => call.data?.action === 'list').length
  memoryList.replyOnce({ code: 0, roomStatus: 'paired', data: [] })
  const task = app.dispatch(home, 'onDayMemoryDeleteTap', {
    timeStamp: 100,
    currentTarget: { dataset: { id: 'm-legacy-gone', revision: app.rendered(home).selectedDayDetail.revision } }
  })
  await app.settle()
  await app.dispatch(home, 'onConfirmationAction', {
    timeStamp: 200,
    currentTarget: { dataset: { action: 'confirm' } }
  })
  await app.advance(200)
  await task
  await app.settle()

  assert.equal(app.wx.toasts.at(-1).title, '这条记录已经不在了，请返回列表查看')
  assert.ok(app.cloud.calls.filter(call => call.data?.action === 'list').length > listsBefore)
  assert.equal(app.rendered(home).days.find(day => day.date === '2026-06-12').isMemory, false)
  assert.deepEqual(app.rendered(home).selectedDayDetail.memories, [])
})

test('recordCommands logs unconfirmed save and delete reconciliation failures explicitly without calling presentUserFailure for side effects', async t => {
  // 1. Unconfirmed save + failed read-back on Memory edit page
  {
    const app = createMiniProgram({ now: `${TODAY}T12:00:00+08:00`, storage: { roomCode: ROOM_CODE } })
    t.after(() => app.teardown())
    app.cloud.when({ name: 'dataOp', data: { action: 'update', collection: 'memories' } })
      .reject(new Error('request:fail save timeout'))
    app.cloud.when({ name: 'dataOp', data: { action: 'list', collection: 'memories' } })
      .reject(new Error('list save refetch timeout'))

    const editor = app.launch('/pages/memory/edit/edit?id=m-save-1&date=2026-06-20&note=%E6%97%A7%E6%AD%A3%E6%96%87')
    await app.settle()
    await app.dispatch(editor, 'onNoteInput', { detail: { value: '修改后的正文' } })

    const activeRoomAccess = require('../utils/roomAccessOutcome')
    const originalPresent = activeRoomAccess.presentUserFailure
    const originalError = console.error
    const presentCalls = []
    const errorLogs = []
    activeRoomAccess.presentUserFailure = (...args) => {
      presentCalls.push(args[0])
      return originalPresent(...args)
    }
    console.error = (...args) => {
      errorLogs.push(args.map(item => String(item)).join(' '))
    }

    try {
      const saving = app.dispatch(editor, 'save')
      await app.settle()
      assert.equal(app.wx.modals.at(-1).title, '保存失败')
      assert.equal(app.wx.modals.at(-1).content, '还不确定有没有存上。回到列表刷新看看，已经有了就不用再记')
      app.respond('showModal', app.wx.modals.length - 1, { confirm: true })
      await saving
      await app.settle()
    } finally {
      activeRoomAccess.presentUserFailure = originalPresent
      console.error = originalError
    }

    assert.deepEqual(presentCalls, ['request:fail save timeout', 'list save refetch timeout'])
    assert.ok(
      errorLogs.some(line => line.includes('[recordCommands] unconfirmed save:') && line.includes('网络不太稳定，请重试')),
      `expected explicit unconfirmed save log, got: ${JSON.stringify(errorLogs)}`
    )
    assert.ok(
      errorLogs.some(line => line.includes('[recordCommands] unconfirmed save refetch failed:') && line.includes('网络不太稳定，请重试')),
      `expected explicit save refetch failure log, got: ${JSON.stringify(errorLogs)}`
    )
    app.teardown()
  }

  // 2. Unconfirmed quick-delete + failed read-back on Home
  {
    const app = createMiniProgram({ now: `${TODAY}T12:00:00+08:00`, storage: { roomCode: ROOM_CODE } })
    t.after(() => app.teardown())
    app.cloud.when({ name: 'dataOp', data: { action: 'list', collection: 'periods' } })
      .reply({ code: 0, roomStatus: 'paired', data: [] })
    const memoryList = app.cloud.when({ name: 'dataOp', data: { action: 'list', collection: 'memories' } })
      .reply({
        code: 0,
        roomStatus: 'paired',
        data: [{ _id: 'm-del-1', date: '2026-06-12', note: '待删记录', createdByMe: true }]
      })
    app.cloud.when({ name: 'dataOp', data: { action: 'remove', collection: 'memories' } })
      .reject(new Error('request:fail delete timeout'))

    const home = app.launch('/pages/index/index')
    await app.settle()
    await app.dispatch(home, 'onDayTap', { currentTarget: { dataset: { date: '2026-06-12' } } })
    await app.settle()
    await app.dispatch(home, 'openSelectedDay')
    await app.settle()
    memoryList.reject(new Error('list delete refetch timeout'))

    const activeRoomAccess = require('../utils/roomAccessOutcome')
    const originalPresent = activeRoomAccess.presentUserFailure
    const originalError = console.error
    const presentCalls = []
    const errorLogs = []
    activeRoomAccess.presentUserFailure = (...args) => {
      presentCalls.push(args[0])
      return originalPresent(...args)
    }
    console.error = (...args) => {
      errorLogs.push(args.map(item => String(item)).join(' '))
    }

    try {
      const deleting = app.dispatch(home, 'onDayMemoryDeleteTap', {
        timeStamp: 100,
        currentTarget: { dataset: { id: 'm-del-1', revision: app.rendered(home).selectedDayDetail.revision } }
      })
      await app.settle()
      await app.dispatch(home, 'onConfirmationAction', {
        timeStamp: 200,
        currentTarget: { dataset: { action: 'confirm' } }
      })
      await app.advance(200)
      await app.settle()
      assert.equal(app.wx.modals.at(-1).title, '删除失败')
      assert.equal(app.wx.modals.at(-1).content, '还不确定有没有删掉。回到列表刷新看看')
      app.respond('showModal', app.wx.modals.length - 1, { confirm: true })
      await deleting
      await app.settle()
    } finally {
      activeRoomAccess.presentUserFailure = originalPresent
      console.error = originalError
    }

    assert.deepEqual(presentCalls, ['request:fail delete timeout', 'list delete refetch timeout'])
    assert.ok(
      errorLogs.some(line => line.includes('[recordCommands] unconfirmed delete:') && line.includes('网络不太稳定，请重试')),
      `expected explicit unconfirmed delete log, got: ${JSON.stringify(errorLogs)}`
    )
    assert.ok(
      errorLogs.some(line => line.includes('[recordCommands] unconfirmed delete refetch failed:') && line.includes('网络不太稳定，请重试')),
      `expected explicit delete refetch failure log, got: ${JSON.stringify(errorLogs)}`
    )
    assert.equal(app.rendered(home).dayActionBusy, false)
    app.teardown()
  }
})
