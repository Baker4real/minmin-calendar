const assert = require('node:assert/strict')
const path = require('node:path')
const test = require('node:test')
const { readSource } = require('./sourceFiles')
const { wxmlElementTree, wxmlOpeningTags } = require('./wxmlTemplate')

const settingsFlow = require('../utils/settingsFlow')

test('copyRoomCode copies a bound sync code and reports success feedback', async () => {
  assert.equal(typeof settingsFlow.copyRoomCode, 'function')

  const env = createFakeSettingsEnv()

  const result = await settingsFlow.copyRoomCode({
    roomCode: 'ROOM01',
    wx: env.wx
  })

  assert.deepEqual(result, { kind: 'success', roomCode: 'ROOM01' })
  assert.deepEqual(env.wx.clipboardCalls, ['ROOM01'])
  assert.deepEqual(env.wx.toasts, [{ title: '同步码已复制' }])
})

test('copyRoomCode normalizes casing and surrounding whitespace before copying', async () => {
  const env = createFakeSettingsEnv()

  const result = await settingsFlow.copyRoomCode({
    roomCode: '  room01\t',
    wx: env.wx
  })

  assert.deepEqual(result, { kind: 'success', roomCode: 'ROOM01' })
  assert.deepEqual(env.wx.clipboardCalls, ['ROOM01'])
  assert.deepEqual(env.wx.toasts, [{ title: '同步码已复制' }])
})

test('copyRoomCode leaves unbound states untouched and returns an explicit outcome', async () => {
  assert.equal(typeof settingsFlow.copyRoomCode, 'function')

  const env = createFakeSettingsEnv()

  const emptyResult = await settingsFlow.copyRoomCode({
    roomCode: '',
    wx: env.wx
  })
  const unboundResult = await settingsFlow.copyRoomCode({
    roomCode: '未绑定',
    wx: env.wx
  })

  assert.deepEqual(emptyResult, { kind: 'unbound' })
  assert.deepEqual(unboundResult, { kind: 'unbound' })
  assert.deepEqual(env.wx.clipboardCalls, [])
  assert.deepEqual(env.wx.toasts, [
    { title: '请先连接同步空间', icon: 'none' },
    { title: '请先连接同步空间', icon: 'none' }
  ])
})

test('copyRoomCode returns copy-failed when clipboard api is unavailable', async () => {
  assert.equal(typeof settingsFlow.copyRoomCode, 'function')

  assert.deepEqual(
    await settingsFlow.copyRoomCode({ roomCode: 'ROOM01', wx: {} }),
    { kind: 'copy-failed', message: '剪贴板不可用' }
  )
  assert.deepEqual(
    await settingsFlow.copyRoomCode({ roomCode: 'ROOM01', wx: null }),
    { kind: 'copy-failed', message: '剪贴板不可用' }
  )
})

test('exportRecordsAsJson whitelists structured fields, copies JSON directly to clipboard, and never touches file share APIs', async () => {
  assert.equal(typeof settingsFlow.exportRecordsAsJson, 'function')

  const env = createFakeSettingsEnv()
  const client = createFakeRoomDataClient({
    periods: [{
      _id: 'p1',
      startDate: '2026-06-01',
      endDate: '2026-06-05',
      status: 'known-end',
      duration: 5,
      flow: 'normal',
      symptoms: ['cramps'],
      note: '遗留经期备注',
      createdByMe: true,
      extraSecret: 'drop-me'
    }],
    memories: [{
      _id: 'm1',
      date: '2026-06-03',
      note: '遗留欢乐时光正文',
      createdByMe: false,
      roomCode: 'ROOM01'
    }]
  })

  const result = await settingsFlow.exportRecordsAsJson({
    wx: env.wx,
    cloud: { createRoomDataClient: () => client },
    now: () => '2026-06-26T08:00:00.000Z',
    confirm: env.wx.confirm
  })

  assert.deepEqual(result, { kind: 'copied' })
  assert.deepEqual(env.wx.loadingCalls, [{ title: '导出中...' }])
  assert.equal(env.wx.hideLoadingCalls, 1)
  assert.equal(env.wx.fsRequested, false, 'clipboard export must not call getFileSystemManager')
  assert.deepEqual(env.wx.shareCalls, [], 'clipboard export must never call shareFileMessage')
  assert.deepEqual(env.wx.confirmations, [], 'clipboard export must never open a share-failure panel')
  assert.deepEqual(env.wx.actionSheets, [])
  assert.deepEqual(env.wx.toasts, [{ title: '已复制到剪贴板' }])
  assert.deepEqual(client.calls, [
    { action: 'list', collection: 'periods' },
    { action: 'list', collection: 'memories' }
  ])
  assert.equal(env.wx.clipboardCalls.length, 1)
  assert.doesNotMatch(env.wx.clipboardCalls[0], /遗留|createdByMe|extraSecret|ROOM01/)
  assert.deepEqual(JSON.parse(env.wx.clipboardCalls[0]), {
    exportTime: '2026-06-26T08:00:00.000Z',
    periods: [{
      _id: 'p1',
      startDate: '2026-06-01',
      endDate: '2026-06-05',
      status: 'known-end',
      duration: 5,
      flow: 'normal',
      symptoms: ['cramps']
    }],
    memories: [{
      _id: 'm1',
      date: '2026-06-03'
    }]
  })
})

test('exportRecordsAsJson reports a failed clipboard write as copy-failed without claiming success', async () => {
  const env = createFakeSettingsEnv({
    clipboardError: { errMsg: 'setClipboardData:fail system error' }
  })
  const client = createFakeRoomDataClient({ periods: [], memories: [] })

  const result = await settingsFlow.exportRecordsAsJson({
    wx: env.wx,
    cloud: { createRoomDataClient: () => client },
    now: () => '2026-06-26T08:00:00.000Z',
    confirm: env.wx.confirm
  })

  assert.equal(result.kind, 'copy-failed')
  assert.equal(env.wx.hideLoadingCalls, 1)
  assert.equal(env.wx.clipboardCalls.length, 1)
  assert.deepEqual(env.wx.shareCalls, [])
  assert.deepEqual(env.wx.toasts, [{ title: '复制失败', icon: 'error' }])
})

test('exportRecordsAsJson reports unavailable clipboard cleanly without throwing', async () => {
  const env = createFakeSettingsEnv()
  delete env.wx.setClipboardData
  const client = createFakeRoomDataClient({ periods: [], memories: [] })

  const result = await settingsFlow.exportRecordsAsJson({
    wx: env.wx,
    cloud: { createRoomDataClient: () => client },
    now: () => '2026-06-26T08:00:00.000Z',
    confirm: env.wx.confirm
  })

  assert.deepEqual(result, { kind: 'copy-failed', message: '剪贴板不可用' })
  assert.equal(env.wx.hideLoadingCalls, 1)
  assert.deepEqual(env.wx.toasts, [{ title: '复制失败', icon: 'error' }])
})

test('exportRecordsAsJson surfaces a retry action and retries the export when the user confirms', async () => {
  assert.equal(typeof settingsFlow.exportRecordsAsJson, 'function')

  const env = createFakeSettingsEnv()
  let periodsCalls = 0
  let memoriesCalls = 0
  const client = createFakeRoomDataClient({
    periods: () => {
      periodsCalls += 1
      if (periodsCalls === 1) {
        return {
          kind: 'retryable-failure',
          message: '云数据库查询超时 (15000ms)',
          retry: async () => ({ kind: 'success', data: [] })
        }
      }
      return {
        kind: 'success',
        data: [{ _id: 'p1', startDate: '2026-06-01', endDate: '2026-06-05' }]
      }
    },
    memories: () => {
      memoriesCalls += 1
      return {
        kind: 'success',
        data: [{ _id: 'm1', date: '2026-06-03', note: 'legacy' }]
      }
    }
  })

  const promise = settingsFlow.exportRecordsAsJson({
    wx: env.wx,
    cloud: { createRoomDataClient: () => client },
    now: () => '2026-06-26T08:00:00.000Z',
    confirm: env.wx.confirm
  })

  await waitForAsyncTurn()
  assert.equal(env.wx.modals.length, 1)

  const result = await env.wx.resolveModal(true, promise)

  assert.deepEqual(result, { kind: 'copied' })
  assert.equal(env.wx.hideLoadingCalls, 2)
  assert.deepEqual(env.wx.toasts, [{ title: '已复制到剪贴板' }])
  assert.equal(env.wx.clipboardCalls.length, 1)
  assert.equal(periodsCalls, 2)
  assert.equal(memoriesCalls, 1)
})

test('exportRecordsAsJson returns retry fallback when wx is null', async () => {
  assert.equal(typeof settingsFlow.exportRecordsAsJson, 'function')

  const fallback = {
    kind: 'retryable-failure',
    message: 'network down'
  }
  const client = createFakeRoomDataClient({
    periods: fallback,
    memories: []
  })

  const result = await settingsFlow.exportRecordsAsJson({
    wx: null,
    cloud: { createRoomDataClient: () => client },
    now: () => '2026-06-26T08:00:00.000Z'
  })

  assert.deepEqual(result, fallback)
  assert.deepEqual(client.calls, [{ action: 'list', collection: 'periods' }])
})

test('exportRecordsAsJson returns retry fallback when modal and toast are unavailable', async () => {
  assert.equal(typeof settingsFlow.exportRecordsAsJson, 'function')

  const fallback = {
    kind: 'retryable-failure',
    message: 'network down'
  }
  const client = createFakeRoomDataClient({
    periods: fallback,
    memories: []
  })

  const result = await settingsFlow.exportRecordsAsJson({
    wx: {},
    cloud: { createRoomDataClient: () => client },
    now: () => '2026-06-26T08:00:00.000Z'
  })

  assert.deepEqual(result, fallback)
  assert.deepEqual(client.calls, [{ action: 'list', collection: 'periods' }])
})

test('exportRecordsAsJson stops before copying when memories fail after periods load', async () => {
  assert.equal(typeof settingsFlow.exportRecordsAsJson, 'function')

  const env = createFakeSettingsEnv()
  let periodsCalls = 0
  let memoriesCalls = 0
  const client = createFakeRoomDataClient({
    periods: () => {
      periodsCalls += 1
      return [{ _id: 'p1', startDate: '2026-06-01' }]
    },
    memories: () => {
      memoriesCalls += 1
      if (memoriesCalls === 1) {
        return {
          kind: 'retryable-failure',
          message: 'network down'
        }
      }
      return [{ _id: 'm1', date: '2026-06-03' }]
    }
  })

  const promise = settingsFlow.exportRecordsAsJson({
    wx: env.wx,
    cloud: { createRoomDataClient: () => client },
    now: () => '2026-06-26T08:00:00.000Z',
    confirm: env.wx.confirm
  })

  await waitForAsyncTurn()
  assert.equal(env.wx.modals.length, 1)
  assert.equal(env.wx.modals[0].title, '导出失败')
  assert.equal(env.wx.modals[0].content, '导出失败，请检查网络')
  assert.deepEqual(env.wx.shareCalls, [])
  assert.deepEqual(env.wx.clipboardCalls, [])

  const result = await env.wx.resolveModal(true, promise)

  assert.deepEqual(result, { kind: 'copied' })
  assert.equal(periodsCalls, 2)
  assert.equal(memoriesCalls, 2)
  assert.deepEqual(env.wx.toasts, [{ title: '已复制到剪贴板' }])
  assert.equal(env.wx.clipboardCalls.length, 1)
})

test('exportRecordsAsJson treats malformed collection outcomes as export failures', async () => {
  assert.equal(typeof settingsFlow.exportRecordsAsJson, 'function')

  const env = createFakeSettingsEnv()
  const client = {
    async list() {
      return null
    }
  }

  const result = await settingsFlow.exportRecordsAsJson({
    wx: env.wx,
    cloud: { createRoomDataClient: () => client },
    now: () => '2026-06-26T08:00:00.000Z',
    confirm: env.wx.confirm
  })

  assert.deepEqual(result, {
    kind: 'export-failed',
    message: '导出失败'
  })
  assert.equal(env.wx.hideLoadingCalls, 1)
  assert.deepEqual(env.wx.clipboardCalls, [])
  assert.deepEqual(env.wx.toasts, [{ title: '导出失败', icon: 'none' }])
})

test('exportRecordsAsJson keeps repaired sync export failures on the export retry copy', async () => {
  assert.equal(typeof settingsFlow.exportRecordsAsJson, 'function')

  const env = createFakeSettingsEnv()
  let periodsCalls = 0
  const client = createFakeRoomDataClient({
    periods: () => {
      periodsCalls += 1
      if (periodsCalls === 1) {
        return {
          kind: 'room-repair',
          roomCode: 'ROOM01',
          repair: {
            kind: 'success',
            bound: true,
            roomCode: 'ROOM02'
          }
        }
      }
      return [{ _id: 'p1', startDate: '2026-06-01', endDate: '2026-06-05' }]
    },
    memories: []
  })

  const promise = settingsFlow.exportRecordsAsJson({
    wx: env.wx,
    cloud: { createRoomDataClient: () => client },
    now: () => '2026-06-26T08:00:00.000Z',
    confirm: env.wx.confirm
  })

  await waitForAsyncTurn()
  assert.equal(env.wx.modals.length, 1)
  assert.equal(env.wx.modals[0].title, '已重新连上同步空间')
  assert.equal(env.wx.modals[0].content, '同步状态已更新，请重试导出')
  assert.equal(env.wx.modals[0].confirmText, '重试')

  const result = await env.wx.resolveModal(true, promise)

  assert.deepEqual(result, { kind: 'copied' })
  assert.equal(periodsCalls, 2)
  assert.equal(env.wx.hideLoadingCalls, 2)
  assert.deepEqual(env.wx.toasts, [{ title: '已复制到剪贴板' }])
})

test('exportRecordsAsJson offers to rebind when the room cache is stale and cannot be repaired', async () => {
  assert.equal(typeof settingsFlow.exportRecordsAsJson, 'function')

  const env = createFakeSettingsEnv()
  const client = createFakeRoomDataClient({
    periods: {
      kind: 'room-repair',
      roomCode: 'ROOM01',
      repair: {
        kind: 'success',
        bound: false,
        roomCode: ''
      }
    },
    memories: []
  })

  const promise = settingsFlow.exportRecordsAsJson({
    wx: env.wx,
    cloud: { createRoomDataClient: () => client },
    now: () => '2026-06-26T08:00:00.000Z',
    confirm: env.wx.confirm
  })

  await waitForAsyncTurn()
  assert.equal(env.wx.modals.length, 1)

  const result = await env.wx.resolveModal(true, promise)

  assert.deepEqual(result, {
    kind: 'room-repair',
    roomCode: 'ROOM01',
    repair: {
      kind: 'success',
      bound: false,
      roomCode: ''
    }
  })
  assert.equal(env.wx.hideLoadingCalls, 1)
  assert.deepEqual(env.wx.navigateToCalls, [{ url: '/pages/bind/bind' }])
  assert.deepEqual(env.wx.toasts, [])
  assert.deepEqual(env.wx.clipboardCalls, [])
})

test('exportRecordsAsJson keeps room repair retryable failures on the retry path', async () => {
  assert.equal(typeof settingsFlow.exportRecordsAsJson, 'function')

  const env = createFakeSettingsEnv()
  const client = createFakeRoomDataClient({
    periods: {
      kind: 'room-repair',
      roomCode: 'ROOM01',
      repair: {
        kind: 'retryable-failure',
        message: '同步状态获取失败：network down'
      }
    },
    memories: []
  })

  const promise = settingsFlow.exportRecordsAsJson({
    wx: env.wx,
    cloud: { createRoomDataClient: () => client },
    now: () => '2026-06-26T08:00:00.000Z',
    confirm: env.wx.confirm
  })

  await waitForAsyncTurn()
  assert.equal(env.wx.modals.length, 1)
  assert.equal(env.wx.modals[0].title, '同步空间核对失败')
  assert.equal(env.wx.modals[0].content, '网络不太稳定，请重试')
  assert.doesNotMatch(env.wx.modals[0].content, /network down/)
  assert.equal(env.wx.modals[0].confirmText, '重试')

  const result = await env.wx.resolveModal(false, promise)

  assert.deepEqual(result, {
    kind: 'room-repair',
    roomCode: 'ROOM01',
    repair: {
      kind: 'retryable-failure',
      message: '同步状态获取失败：network down'
    }
  })
  assert.equal(env.wx.hideLoadingCalls, 1)
  assert.deepEqual(env.wx.navigateToCalls, [])
  assert.deepEqual(env.wx.toasts, [])
  assert.deepEqual(env.wx.clipboardCalls, [])
})

test('exportRecordsAsJson hides loading and reports export failure when serialization throws', async () => {
  assert.equal(typeof settingsFlow.exportRecordsAsJson, 'function')

  const env = createFakeSettingsEnv()
  const client = createFakeRoomDataClient({
    periods: [{ _id: 'p1', startDate: '2026-06-01', duration: BigInt(5) }],
    memories: []
  })

  const result = await settingsFlow.exportRecordsAsJson({
    wx: env.wx,
    cloud: { createRoomDataClient: () => client },
    now: () => '2026-06-26T08:00:00.000Z',
    confirm: env.wx.confirm
  })

  assert.equal(result.kind, 'export-failed')
  assert.equal(result.message, '这次没有完成，请重试')
  assert.equal(env.wx.hideLoadingCalls, 1)
  assert.deepEqual(env.wx.toasts, [{ title: '导出失败', icon: 'error' }])
  assert.deepEqual(env.wx.shareCalls, [])
  assert.deepEqual(env.wx.clipboardCalls, [])
})

test('exportRecordsAsJson reports export failure when toast is unavailable', async () => {
  assert.equal(typeof settingsFlow.exportRecordsAsJson, 'function')

  const wxApi = {
    loadingCalls: [],
    hideLoadingCalls: 0,
    showLoading(options) {
      this.loadingCalls.push(options)
    },
    hideLoading() {
      this.hideLoadingCalls += 1
    }
  }
  const client = createFakeRoomDataClient({
    periods: [{ _id: 'p1', duration: BigInt(1) }],
    memories: []
  })

  const result = await settingsFlow.exportRecordsAsJson({
    wx: wxApi,
    cloud: { createRoomDataClient: () => client },
    now: () => '2026-06-26T08:00:00.000Z'
  })

  assert.deepEqual(result, {
    kind: 'export-failed',
    message: '这次没有完成，请重试'
  })
  assert.deepEqual(wxApi.loadingCalls, [{ title: '导出中...' }])
  assert.equal(wxApi.hideLoadingCalls, 1)
})

test('leaveRoom shared panel explains paired, waiting and unknown consequences in neutral sync copy', async () => {
  const cases = [
    {
      roomStatus: 'paired',
      content: '解除后本设备将不再显示这本日历；记录仍保留在云端，另一端照常同步。如需重新连接，输入同步码 ROOM01 即可'
    },
    {
      roomStatus: 'waiting',
      content: '当前仅本设备使用。解除后云端同步空间会归档保存，记录不会删除；之后点「新建同步空间」即可恢复原来的同步空间和记录'
    },
    {
      roomStatus: '',
      content: '解除后本设备将不再显示这本日历，记录不会删除。另一端仍保持连接时，可用同步码 ROOM01 重新连接；仅剩本设备时，点「新建同步空间」恢复'
    }
  ]
  for (const { roomStatus, content } of cases) {
    const panels = []
    const results = []
    let leaveCalls = 0
    const result = await settingsFlow.leaveRoom({
      wx: {},
      roomStatus,
      roomCode: 'ROOM01',
      roomSession: {
        async leaveRoom() {
          leaveCalls += 1
          return { code: 0, archivedCount: 0 }
        }
      },
      confirm: async panel => {
        panels.push(panel)
        return null
      },
      onResult: outcome => results.push(outcome)
    })
    assert.deepEqual(panels, [{
      name: '解除绑定',
      title: '解除绑定？',
      content,
      actions: [
        { id: 'confirm', text: '解除绑定', kind: 'danger' },
        { id: 'cancel', text: '取消', kind: 'secondary' }
      ]
    }])
    assert.deepEqual(result, { kind: 'cancelled' })
    assert.deepEqual(results, [{ kind: 'cancelled' }])
    assert.equal(leaveCalls, 0)
  }
})

test('leaveRoom hands the archive result and original code to Bind in memory without storage', async () => {
  for (const [archivedCount, recoveryText] of [
    [1, '原来的同步空间已归档保存，点「新建同步空间」即可恢复'],
    [0, '如需重新连接，请输入同步码 ROOM01']
  ]) {
    const wx = {
      reads: 0,
      writes: 0,
      removals: 0,
      toasts: [],
      getStorageSync() { this.reads += 1 },
      setStorageSync() { this.writes += 1 },
      removeStorageSync() { this.removals += 1 },
      showToast(options) { this.toasts.push(options) }
    }
    const results = []
    const result = await settingsFlow.leaveRoom({
      wx,
      roomStatus: 'paired',
      roomCode: 'ROOM01',
      notifyOnBind: true,
      roomSession: { leaveRoom: async () => ({ code: 0, archivedCount }) },
      confirm: async () => 'confirm',
      onResult: outcome => results.push(outcome)
    })
    const expected = { kind: 'success', archived: archivedCount === 1, roomCode: 'ROOM01' }
    assert.deepEqual(result, expected)
    assert.deepEqual(results, [expected])
    assert.deepEqual(settingsFlow.consumeRoomLeaveOutcome({ wx }), { ...expected, recoveryText })
    assert.deepEqual(wx.toasts, [{ title: '已解除绑定', icon: 'none' }])
    assert.equal(settingsFlow.consumeRoomLeaveOutcome({ wx }), null)
    assert.equal(wx.toasts.length, 1)
    assert.equal(wx.reads, 0)
    assert.equal(wx.writes, 0)
    assert.equal(wx.removals, 0)
  }
})

test('confirmResync presents the exact shared-sheet choice and maps every non-confirm result to cancellation', async () => {
  assert.equal(typeof settingsFlow.confirmResync, 'function')
  const panels = []
  const confirmed = await settingsFlow.confirmResync({
    confirm: async panel => {
      panels.push(panel)
      return 'confirm'
    }
  })
  assert.deepEqual(confirmed, { kind: 'confirmed' })
  assert.deepEqual(panels, [{
    name: '重新同步数据',
    title: '重新同步数据？',
    content: '重新从云端核对当前同步空间状态，不会删除任何记录',
    actions: [
      { id: 'confirm', text: '重新同步', kind: 'primary' },
      { id: 'cancel', text: '取消', kind: 'secondary' }
    ]
  }])
  assert.deepEqual(await settingsFlow.confirmResync({ confirm: async () => null }), { kind: 'cancelled' })
  assert.deepEqual(await settingsFlow.confirmResync({}), { kind: 'cancelled' })
})

test('clearLocalCache only clears the local room cache, never leaves the sync space, and re-resolves the active room', async () => {
  assert.equal(typeof settingsFlow.clearLocalCache, 'function')

  const env = createFakeSettingsEnv()
  let clearCalls = 0
  let leaveCalls = 0
  let deleteCalls = 0
  let resolveCalls = 0
  const roomSession = {
    clearLocalRoom() {
      clearCalls += 1
    },
    getRoomCode() {
      assert.equal(clearCalls, 1, 'clear before rechecking')
      return ''
    },
    async repairCachedRoom(expected) {
      assert.equal(expected, '')
      resolveCalls += 1
      return { kind: 'success', bound: true, roomCode: 'ROOM01' }
    },
    leaveRoom() {
      leaveCalls += 1
    }
  }
  const cloud = {
    async deleteMemory() {
      deleteCalls += 1
    }
  }

  const result = await settingsFlow.clearLocalCache({
    wx: env.wx,
    roomSession,
    cloud
  })

  assert.deepEqual(result, {
    kind: 'success',
    room: { kind: 'success', bound: true, roomCode: 'ROOM01' }
  })
  assert.equal(clearCalls, 1)
  assert.equal(resolveCalls, 1)
  assert.equal(leaveCalls, 0)
  assert.equal(deleteCalls, 0)
  assert.deepEqual(env.wx.toasts, [{ title: '已重新同步' }])
})

test('clearLocalCache keeps the unbound state when re-resolution finds no room', async () => {
  assert.equal(typeof settingsFlow.clearLocalCache, 'function')

  const env = createFakeSettingsEnv()
  const roomSession = {
    clearLocalRoom() {},
    getRoomCode() { return '' },
    async repairCachedRoom(expected) {
      assert.equal(expected, '')
      return { kind: 'success', bound: false, roomCode: '' }
    }
  }

  const result = await settingsFlow.clearLocalCache({
    wx: env.wx,
    roomSession
  })

  assert.deepEqual(result, {
    kind: 'success',
    room: { kind: 'no-room', bound: false, roomCode: '' }
  })
  assert.deepEqual(env.wx.toasts, [{ title: '已重新同步' }])
})

test('settings labels local resync as an ordinary action with neutral copy', () => {
  const wxml = readPageFile('pages/settings/settings.wxml')
  assert.match(wxml, /aria-label="重新同步数据"/)
  assert.match(wxml, />重新同步数据<\//)
  assert.doesNotMatch(wxml, /清除本地数据|重新同步房间/)
  assert.doesNotMatch(wxml, /bindtap="clearData"[^>]*danger/)
})

test('confirmExport presents neutral structured clipboard backup explanation and confirmed result', async () => {
  assert.equal(typeof settingsFlow.confirmExport, 'function')
  const panels = []
  const result = await settingsFlow.confirmExport({
    confirm: async panel => {
      panels.push(panel)
      return 'confirm'
    }
  })
  assert.deepEqual(result, { kind: 'confirmed' })
  assert.deepEqual(panels, [{
    name: '导出数据',
    title: '导出数据',
    content: '会将全部结构化经期和欢乐时光打点记录复制到剪贴板，便于自行备份保存。目前还不能导入恢复。',
    actions: [
      { id: 'confirm', text: '开始导出', kind: 'primary' },
      { id: 'cancel', text: '取消', kind: 'secondary' }
    ]
  }])
})

test('confirmExport returns cancelled for every non-confirm shared-sheet result', async () => {
  assert.deepEqual(await settingsFlow.confirmExport({ confirm: async () => null }), { kind: 'cancelled' })
  assert.deepEqual(await settingsFlow.confirmExport({ confirm: async () => 'cancel' }), { kind: 'cancelled' })
})

test('confirmExport cancels when the shared sheet is unavailable', async () => {
  assert.deepEqual(await settingsFlow.confirmExport({}), { kind: 'cancelled' })
  assert.deepEqual(await settingsFlow.confirmExport({ confirm: null }), { kind: 'cancelled' })
})

test('settings about group shows the version once and opens a short help sheet', async () => {
  const wxml = readPageFile('pages/settings/settings.wxml')
  const about = wxml.slice(wxml.indexOf('>关于<'), wxml.indexOf('settings-danger-zone'))

  assert.equal((wxml.match(/1\.0\.0/g) || []).length, 1)
  assert.match(about, /v1\.0\.0/)
  assert.match(wxssRuleBody(readPageFile('pages/settings/settings.wxss'), '.settings-version'), /color:\s*var\(--text-secondary\)/)
  assert.match(about, /bindtap="openHelp"/)
  assert.match(about, /aria-label="使用说明"/)

  const helpStart = wxml.indexOf('class="day-action-sheet help-sheet')
  assert.ok(helpStart !== -1, 'expected the help sheet')
  const help = wxml.slice(helpStart)
  assert.match(help, /wx:for="\{\{helpTopics\}\}"/)
  assert.match(help, /wx:for="\{\{item.paragraphs\}\}"/)
  assert.match(help, /class="help-topic-title"/)
  assert.match(wxml, /aria-label="关闭使用说明"/)
})

test('settings runtime proof follows the preference group and requires zero invite controls', async () => {
  const { verifySettingsSurface } = await import('./tools/aestheticRuntimeProof.mjs')
  const markup = readPageFile('pages/settings/settings.wxml')
  const walk = node => [node, ...node.children.flatMap(walk)]
  const tags = wxmlElementTree(markup).flatMap(walk)
  assert.equal(tags.some(tag => tag.classes.includes('settings-share-invite') || tag.attrs['open-type'] === 'share'), false)
  const preferences = tags.filter(tag => tag.classes.includes('settings-preferences'))
  const blocks = preferences.flatMap(walk)
  const count = name => blocks.filter(tag => tag.classes.includes(name)).length
  for (const roomStatus of ['paired', 'waiting']) {
    const counts = { preferences: preferences.length, groups: count('settings-group'), density: count('density-control'), invites: 0 }
    verifySettingsSurface(counts, roomStatus)
    for (const key of Object.keys(counts)) {
      assert.throws(() => verifySettingsSurface({ ...counts, [key]: counts[key] + 1 }, roomStatus), /settings/)
    }
  }
})

test('settings help topics keep body-scale titles, wrapping copy and no trailing gaps', () => {
  const wxss = readPageFile('pages/settings/settings.wxss')
  const copy = wxssRuleBody(wxss, '.help-copy')
  assert.match(copy, /font-size:\s*var\(--font-size-body\)/)
  assert.doesNotMatch(copy, /white-space:\s*nowrap|text-overflow:\s*ellipsis|-webkit-line-clamp/)
  assert.match(wxssRuleBody(wxss, '.help-topic:last-child'), /margin-bottom:\s*0/)
  assert.match(wxssRuleBody(wxss, '.help-topic .help-copy:last-child'), /margin-bottom:\s*0/)

  const title = wxssRuleBody(wxss, '.help-topic-title')
  assert.match(title, /font-size:\s*var\(--font-size-body\)/)
  assert.match(title, /font-weight:\s*var\(--font-weight-control\)/)
  assert.match(title, /color:\s*rgba\(255,255,255,0\.92\)/)
})

test('settings help binds lifecycle, accessibility and system-back state in WXML', () => {
  const wxml = readPageFile('pages/settings/settings.wxml')
  assert.match(wxml, /wx:if="\{\{helpMounted\}\}"/)
  assert.match(wxml, /class="day-sheet-mask sheet-\{\{helpPhase\}\}" bindtap="closeHelp"/)
  assert.match(wxml, /class="sheet-slide sheet-slide-help sheet-\{\{helpPhase\}\}"/)
  const container = /<page-container\b[^>]*>/.exec(wxml)
  assert.ok(container)
  assert.match(container[0], /wx:if="\{\{sheetExitGuard\}\}"/)
  assert.match(container[0], /show="\{\{true\}\}"/)
  assert.match(container[0], /bindbeforeleave="onSheetSystemBack"/)
  assert.match(container[0], /overlay="\{\{false\}\}"/)
  assert.match(container[0], /\bduration="0"/)
  for (const cls of ['nav-bar', 'content']) {
    const tag = new RegExp(`<view\\b[^>]*\\bclass="${cls}[\\s"][^>]*>`).exec(wxml)
    assert.ok(tag, `expected the ${cls} region`)
    assert.match(tag[0], /aria-hidden="\{\{pageObscured\}\}"/)
  }
})

test('exportRecordsAsJson explains the clipboard export and proceeds after shared-sheet confirmation when confirmBeforeExport is set', async () => {
  const env = createFakeSettingsEnv()
  const client = createFakeRoomDataClient({ periods: [], memories: [] })
  const panels = []
  let confirm
  const promise = settingsFlow.exportRecordsAsJson({
    wx: env.wx,
    cloud: { createRoomDataClient: () => client },
    now: () => '2026-06-26T08:00:00.000Z',
    confirmBeforeExport: true,
    confirm: panel => {
      panels.push(panel)
      return new Promise(resolve => { confirm = () => resolve('confirm') })
    }
  })

  await waitForAsyncTurn()
  assert.equal(panels.length, 1)
  assert.equal(panels[0].title, '导出数据')
  assert.match(panels[0].content, /剪贴板/)
  assert.doesNotMatch(panels[0].content, /文件传输助手|分享/)
  assert.match(panels[0].content, /不能导入恢复/)
  assert.deepEqual(env.wx.modals, [])
  assert.deepEqual(env.wx.loadingCalls, [])
  assert.deepEqual(client.calls, [])

  confirm()
  const result = await promise

  assert.deepEqual(result, { kind: 'copied' })
  assert.deepEqual(env.wx.loadingCalls, [{ title: '导出中...' }])
  assert.deepEqual(client.calls, [
    { action: 'list', collection: 'periods' },
    { action: 'list', collection: 'memories' }
  ])
  assert.equal(env.wx.clipboardCalls.length, 1)
  assert.deepEqual(env.wx.shareCalls, [])
})

test('exportRecordsAsJson stops without touching data when the shared-sheet explanation is cancelled', async () => {
  const env = createFakeSettingsEnv()
  const client = createFakeRoomDataClient({ periods: [], memories: [] })

  const result = await settingsFlow.exportRecordsAsJson({
    wx: env.wx,
    cloud: { createRoomDataClient: () => client },
    now: () => '2026-06-26T08:00:00.000Z',
    confirmBeforeExport: true,
    confirm: async () => null
  })

  assert.deepEqual(result, { kind: 'cancelled' })
  assert.deepEqual(env.wx.loadingCalls, [])
  assert.deepEqual(client.calls, [])
  assert.deepEqual(env.wx.shareCalls, [])
  assert.deepEqual(env.wx.clipboardCalls, [])
})

test('settings sync-code card swaps the dead sentence for tappable retry and go-bind rows when no code is available', () => {
  const wxml = readPageFile('pages/settings/settings.wxml')
  const cardStart = wxml.indexOf('class="room-code-item')
  const cardEnd = wxml.indexOf('日历显示')
  assert.ok(cardStart !== -1 && cardEnd > cardStart, 'expected the sync-code card')
  const card = wxml.slice(cardStart, cardEnd)

  assert.match(card, /class="room-code-value \{\{roomCode \? '' : 'muted'\}\}"/)
  assert.match(wxssRuleBody(readPageFile('pages/settings/settings.wxss'), '.room-code-value.muted'), /color:\s*var\(--text-secondary\)/)

  assert.match(card, /wx:if="\{\{roomCodeLoaded && !roomCode\}\}" class="room-code-actions"/)
  assert.match(card, /bindtap="retryRoomResolve"[\s\S]*?aria-role="button"[\s\S]*?aria-label="重试获取同步码"/)
  assert.match(card, />重试<\//)
  assert.match(card, /bindtap="goBind"[\s\S]*?aria-role="button"[\s\S]*?aria-label="去绑定同步空间"/)
  assert.match(card, />去绑定<\//)

  assert.match(card, /wx:if="\{\{roomCode\}\}" class="copy-btn button-primary"/)
})

test('settings room actions are rose tappable rows with the shared small-action treatment', () => {
  const wxss = readPageFile('pages/settings/settings.wxss')
  const btn = wxssRuleBody(wxss, '.room-action-btn')

  assert.match(btn, /min-height:\s*88rpx/)
  assert.match(btn, /color:\s*var\(--aurora-pink\)/i)
  assert.match(btn, /border-radius:\s*var\(--radius-sm\)/)
  assert.match(btn, /background:\s*rgba\(255,171,159,0\.08\)/)
  assert.doesNotMatch(btn, /linear-gradient/i)

  const active = wxssRuleBody(wxss, '.room-action-btn:active')
  assert.match(active, /transform:\s*scale\(0\.9[458]\)/)

  const reduced = wxss.slice(wxss.indexOf('@media (prefers-reduced-motion: reduce)'))
  assert.match(reduced, /\.room-action-btn/)
})

test('settings cloud-sync group keeps copy and retry, and does not host unbind', () => {
  const wxml = readPageFile('pages/settings/settings.wxml')
  const cardStart = wxml.indexOf('class="room-code-item')
  const cardEnd = wxml.indexOf('日历显示')
  assert.ok(cardStart !== -1 && cardEnd > cardStart, 'expected the sync-code card')
  const card = wxml.slice(cardStart, cardEnd)

  assert.match(card, /wx:if="\{\{roomCode\}\}" class="copy-btn button-primary"/)
  assert.doesNotMatch(card, /bindtap="unbind"|解除绑定/)
})

test('settings page leads with cloud-sync info in named groups and keeps unbind in the bottom danger zone', () => {
  const wxml = readPageFile('pages/settings/settings.wxml')

  assert.doesNotMatch(wxml, /profile-card|profile-avatar|goMemory|查看欢乐时光/)

  const titles = [...wxml.matchAll(/class="settings-group-title">([^<]+)</g)].map((match) => match[1])
  assert.deepEqual(titles, ['云端同步', '日历显示', '数据', '关于'])

  const sync = wxml.slice(wxml.indexOf('>云端同步<'), wxml.indexOf('>日历显示<'))
  assert.doesNotMatch(sync, /quiet-card/)
  const about = wxml.slice(wxml.indexOf('>关于<'), wxml.indexOf('settings-danger-zone'))
  assert.deepEqual(wxmlOpeningTags(about).filter(tag => tag.attrs.bindtap).map(tag => tag.attrs.bindtap), ['openHelp'],
    'help is the only action in About; version is not a button')
  assert.ok(about.indexOf('bindtap="openHelp"') < about.indexOf('class="settings-version"'),
    'the read-only version separates the help action from the danger zone')
  assert.match(sync, /class="room-code-item/)
  assert.match(sync, /bindtap="copyRoomCode"/)
  assert.doesNotMatch(sync, /bindtap="clearData"/)
  assert.doesNotMatch(sync, /bindtap="unbind"/)

  const calendar = wxml.slice(wxml.indexOf('>日历显示<'), wxml.indexOf('>数据<'))
  assert.ok(wxmlOpeningTags(calendar).some(tag => tag.classes.includes('density-control') && tag.attrs['aria-role'] === 'radiogroup'))
  assert.match(calendar, /data-density="compact"[\s\S]*清爽/)
  assert.match(calendar, /data-density="full"[\s\S]*完整/)
  assert.doesNotMatch(calendar, /class="menu-item/)

  const data = wxml.slice(wxml.indexOf('>数据<'), wxml.indexOf('>关于<'))
  const resync = wxmlOpeningTags(data).find(tag => tag.attrs.bindtap === 'clearData')
  assert.ok(resync.classes.includes('menu-item') && resync.classes.includes('resync-room-btn'))
  assert.match(data, /bindtap="exportData"/)
  assert.ok(data.indexOf('bindtap="clearData"') < data.indexOf('bindtap="exportData"'), 'resync and export share one ordered data card')
  assert.equal(wxmlOpeningTags(data).filter(tag => tag.classes.includes('menu-item')).length, 2, 'the data group is one two-row card')
  assert.doesNotMatch(data, /class="[^"]*danger/)

  const aboutAt = wxml.indexOf('>关于<')
  const dangerAt = wxml.indexOf('settings-danger-zone')
  assert.ok(dangerAt > aboutAt, 'the danger zone sits after the about group')
  const danger = wxml.slice(dangerAt)
  assert.match(danger, /wx:if="\{\{roomCode\}\}" class="menu-item danger button-danger" hover-start-time="20" hover-stay-time="70" hover-class="danger-hover" bindtap="unbind"/)
  assert.match(danger, />解除绑定<\//)
  assert.doesNotMatch(wxml.slice(0, dangerAt), /bindtap="unbind"/)

  const density = wxssRuleBody(readPageFile('pages/settings/settings.wxss'), '.density-control')
  assert.doesNotMatch(density, /background\s*:/)
  assert.doesNotMatch(density, /\bborder\s*:/)
  assert.doesNotMatch(density, /border-radius\s*:/)
  assert.doesNotMatch(density, /box-shadow\s*:/)
})

test('settings cloud-sync group keeps status badge separate from the danger zone', () => {
  const wxml = readPageFile('pages/settings/settings.wxml')
  const sync = wxml.slice(wxml.indexOf('>云端同步<'), wxml.indexOf('>日历显示<'))
  assert.match(sync, /roomMemberLabel/)
  assert.doesNotMatch(sync, /bindtap="unbind"/)
  assert.doesNotMatch(wxml.slice(0, wxml.indexOf('settings-danger-zone')), /bindtap="unbind"/)
})

test('settings sync card left-clusters its status badge and removes all native share buttons', () => {
  const wxml = readPageFile('pages/settings/settings.wxml')
  const sync = wxml.slice(wxml.indexOf('>云端同步<'), wxml.indexOf('>日历显示<'))
  const heading = /<view class="room-code-heading">([\s\S]*?)<\/view>/.exec(sync)
  assert.ok(heading, 'the sync-code label and status badge share one heading row')
  assert.match(heading[1], /class="room-code-label">我的同步码/)
  assert.match(heading[1], /class="room-member-badge \{\{roomStatus === 'paired' \? 'paired' : 'waiting'\}\}"/)
  assert.match(heading[1], /\{\{roomMemberLabel\}\}/)
  assert.doesNotMatch(sync, /class="menu-item non-interactive">\s*<text class="menu-text">\{\{roomMemberLabel\}\}/)

  const invites = wxmlOpeningTags(wxml).filter(tag => tag.attrs['open-type'] === 'share')
  assert.deepEqual(invites, [], 'settings must not render any open-type="share" button')
  assert.doesNotMatch(wxml, /再发邀请|settings-share-invite/)
  assert.doesNotMatch(sync, /bindtap="clearData"|重新同步数据/)

  const wxss = readPageFile('pages/settings/settings.wxss')
  assert.doesNotMatch(wxssRuleBody(wxss, '.room-credential-ticket .room-code-value'), /text-indent/)
  assert.match(wxssRuleBody(wxss, '.room-code-heading'), /display:\s*flex/)
  assert.match(wxssRuleBody(wxss, '.room-code-heading'), /justify-content:\s*flex-start/)
  assert.match(wxssRuleBody(wxss, '.room-code-heading'), /gap:\s*12rpx/)
  assert.doesNotMatch(wxss, /settings-share-invite/)
  assert.match(wxssRuleBody(wxss, '.room-member-badge'), /border-radius:\s*var\(--radius-full\)/)
})

test('settings calendar display says compact keeps holidays and adjusted workdays, and full adds the lunar day', () => {
  const wxml = readPageFile('pages/settings/settings.wxml')
  const calendar = wxml.slice(wxml.indexOf('>日历显示<'), wxml.indexOf('>数据<'))

  assert.match(calendar, /清爽只看日期与标记（含节日和调休）；<text class="density-menu-desc-full">完整另外显示农历<\/text>/)
  assert.doesNotMatch(calendar, /完整加显农历与节日|完整显示农历和节假日/)
  assert.match(calendar, /aria-label="清爽显示日期与标记"/)
  assert.match(calendar, /aria-label="完整显示农历"/)
  assert.match(wxssRuleBody(readPageFile('pages/settings/settings.wxss'), '.density-menu-desc-full'), /white-space:\s*nowrap/)
})

test('settings page no longer offers a second happy-time entry', () => {
  const wxml = readPageFile('pages/settings/settings.wxml')

  assert.doesNotMatch(wxml, /goMemory|查看欢乐时光/)
  assert.doesNotMatch(wxml, /class="menu-text">欢乐时光</)
})

function wxssRuleBody(wxss, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = wxss.match(new RegExp(`(?:^|[\\n},])\\s*${escaped}\\s*(?:,[^{]*)?\\{([^}]+)\\}`))
  assert.ok(match, `expected rule for ${selector}`)
  return match[1]
}

function createFakeSettingsEnv(options = {}) {
  const wx = {
    fsRequested: false,
    clipboardCalls: [],
    shareCalls: [],
    toasts: [],
    loadingCalls: [],
    modals: [],
    actionSheets: [],
    confirmations: [],
    confirmationResolvers: [],
    navigateToCalls: [],
    hideLoadingCalls: 0,
    setClipboardData({ data, success, fail }) {
      wx.clipboardCalls.push(data)
      if (options.clipboardError) {
        if (fail) fail(options.clipboardError)
        return
      }
      if (success) success()
    },
    showToast(options) {
      wx.toasts.push(options)
    },
    showLoading(options) {
      wx.loadingCalls.push(options)
    },
    showModal(options) {
      wx.modals.push(options)
    },
    hideLoading() {
      wx.hideLoadingCalls += 1
    },
    getFileSystemManager() {
      wx.fsRequested = true
      throw new Error('getFileSystemManager must not be called by clipboard export')
    },
    shareFileMessage({ filePath }) {
      wx.shareCalls.push(filePath)
      throw new Error('shareFileMessage must not be called by clipboard export')
    },
    confirm(panel) {
      wx.confirmations.push(panel)
      return new Promise(resolve => { wx.confirmationResolvers.push(resolve) })
    },
    tapConfirmation(action) {
      assert.ok(wx.confirmationResolvers.length > 0, 'expected a pending shared-sheet choice')
      wx.confirmationResolvers.shift()(action)
    },
    showActionSheet(options) {
      wx.actionSheets.push(options)
    },
    navigateTo(options) {
      wx.navigateToCalls.push(options)
    },
    async resolveModal(confirm, promise) {
      const modal = wx.modals[0]
      assert.ok(modal, 'expected a pending modal')
      await modal.success({ confirm, cancel: !confirm })
      return promise
    }
  }

  return { wx }
}

function createFakeRoomDataClient(results = {}) {
  return {
    calls: [],
    async list(collection) {
      this.calls.push({ action: 'list', collection })
      const result = typeof results[collection] === 'function'
        ? results[collection]()
        : results[collection]
      if (result && result.kind) {
        return result
      }
      return {
        kind: 'success',
        data: result || []
      }
    }
  }
}

function readPageFile(relativePath) {
  return readSource(path.join(__dirname, '..', relativePath), 'utf8')
}

function waitForAsyncTurn() {
  return new Promise(resolve => setImmediate(resolve))
}

test('copyTextToClipboard guards re-entrant fail callback and synchronous throw after success against double toasts', async () => {
  const { copyTextToClipboard } = require('../utils/wxPlatform')

  const toastsAfterReentrantFail = []
  const reentrantResult = await copyTextToClipboard({
    text: 'ROOM01',
    successToast: { title: '已复制' },
    failToast: { title: '复制失败', icon: 'none' },
    wx: {
      showToast(options) { toastsAfterReentrantFail.push(options) },
      setClipboardData({ success, fail }) {
        success()
        fail(new Error('late fail'))
      }
    }
  })
  assert.deepEqual(reentrantResult, { ok: true })
  assert.deepEqual(toastsAfterReentrantFail, [{ title: '已复制' }])

  const toastsAfterPostSuccessThrow = []
  const throwResult = await copyTextToClipboard({
    text: 'ROOM01',
    successToast: { title: '已复制' },
    failToast: { title: '复制失败', icon: 'none' },
    wx: {
      showToast(options) { toastsAfterPostSuccessThrow.push(options) },
      setClipboardData({ success }) {
        success()
        throw new Error('post-success native throw')
      }
    }
  })
  assert.deepEqual(throwResult, { ok: true })
  assert.deepEqual(toastsAfterPostSuccessThrow, [{ title: '已复制' }])

  const toastsAfterReentrantSuccess = []
  const err = new Error('clipboard denied')
  const failFirstResult = await copyTextToClipboard({
    text: 'ROOM01',
    successToast: { title: '已复制' },
    failToast: { title: '复制失败', icon: 'none' },
    wx: {
      showToast(options) { toastsAfterReentrantSuccess.push(options) },
      setClipboardData({ success, fail }) {
        fail(err)
        success()
      }
    }
  })
  assert.deepEqual(failFirstResult, { ok: false, unavailable: false, error: err })
  assert.deepEqual(toastsAfterReentrantSuccess, [{ title: '复制失败', icon: 'none' }])
})
