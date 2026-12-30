const assert = require('node:assert/strict')
const test = require('node:test')

const room = require('../utils/room')
const roomPresence = require('../utils/roomPresence')
const { createRoomSession } = room

test('RoomSession exposes waiting or paired status from getMyRoom without changing the cached room code path', async () => {
  const storage = createMemoryStorage({ roomCode: 'ROOM01' })
  const cloud = createFakeCloud({
    getMyRoom: { code: 0, room: { roomCode: 'ROOM01', status: 'paired', createdBy: 'openid-a', partnerOpenid: 'openid-b' } }
  })
  const session = createRoomSession({ storage, cloud })

  const verified = await session.getVerifiedActiveRoom()

  assert.deepEqual(verified, {
    kind: 'success',
    bound: true,
    roomCode: 'ROOM01',
    status: 'paired'
  })
  assert.equal(storage.get('roomCode'), 'ROOM01')
  assert.deepEqual(cloud.calls, [{ name: 'getMyRoom' }])

  const uncached = createMemoryStorage()
  const waitingCloud = createFakeCloud({
    getMyRoom: { code: 0, room: { roomCode: 'ROOM02', status: 'waiting' } }
  })
  const waiting = await createRoomSession({ storage: uncached, cloud: waitingCloud }).getActiveRoom()

  assert.deepEqual(waiting, {
    kind: 'success',
    bound: true,
    roomCode: 'ROOM02',
    status: 'waiting'
  })
  assert.equal(uncached.get('roomCode'), 'ROOM02')
})

test('RoomSession leaves room lookup results unchanged when getMyRoom has no waiting or paired status', async () => {
  const storage = createMemoryStorage({ roomCode: 'ROOM01' })
  const cloud = createFakeCloud({
    getMyRoom: { code: 0, room: { roomCode: 'ROOM01', status: 'archived', createdBy: 'openid-a' } }
  })
  const session = createRoomSession({ storage, cloud })

  const result = await session.repairCachedRoom('ROOM01')

  assert.deepEqual(result, { kind: 'success', bound: true, roomCode: 'ROOM01' })
  assert.equal(storage.get('roomCode'), 'ROOM01')
})

test('RoomSession uses cached room code without calling recovery cloud function', async () => {
  const storage = createMemoryStorage({ roomCode: 'ROOM01' })
  const cloud = createFakeCloud()
  const session = createRoomSession({ storage, cloud })

  const result = await session.getActiveRoom()

  assert.deepEqual(result, { kind: 'success', bound: true, roomCode: 'ROOM01' })
  assert.deepEqual(cloud.calls, [])
})

test('RoomSession recovers the current room from cloud and caches it locally', async () => {
  const storage = createMemoryStorage()
  const cloud = createFakeCloud({
    getMyRoom: { code: 0, room: { roomCode: 'ROOM02' } }
  })
  const session = createRoomSession({ storage, cloud })

  const result = await session.getActiveRoom()

  assert.deepEqual(result, { kind: 'success', bound: true, roomCode: 'ROOM02' })
  assert.equal(storage.get('roomCode'), 'ROOM02')
  assert.deepEqual(cloud.calls, [{ name: 'getMyRoom' }])
})

test('RoomSession returns a recoverable error when cloud room sync fails', async () => {
  const storage = createMemoryStorage()
  const cloud = createFakeCloud({
    getMyRoom: new Error('network down')
  })
  const session = createRoomSession({ storage, cloud })

  const result = await session.getActiveRoom()

  assert.deepEqual(result, {
    kind: 'retryable-failure',
    bound: false,
    roomCode: '',
    errorMsg: '网络不太稳定，请重试'
  })
  assert.equal(storage.get('roomCode'), '')
})

test('RoomSession verified active room clears stale cache when cloud reports no active room', async () => {
  const storage = createMemoryStorage({ roomCode: 'ROOM01' })
  const cloud = createFakeCloud({
    getMyRoom: { code: 1, msg: '未加入任何房间' }
  })
  const session = createRoomSession({ storage, cloud })

  const result = await session.getVerifiedActiveRoom()

  assert.deepEqual(result, {
    kind: 'no-room',
    bound: false,
    roomCode: ''
  })
  assert.equal(storage.get('roomCode'), '')
  assert.deepEqual(cloud.calls, [{ name: 'getMyRoom' }])
})

test('RoomSession verified active room keeps cached room when verification fails retryably', async () => {
  const storage = createMemoryStorage({ roomCode: 'ROOM01' })
  const cloud = createFakeCloud({
    getMyRoom: new Error('network down')
  })
  const session = createRoomSession({ storage, cloud })

  const result = await session.getVerifiedActiveRoom()

  assert.deepEqual(result, {
    kind: 'retryable-failure',
    bound: false,
    roomCode: '',
    errorMsg: '网络不太稳定，请重试'
  })
  assert.equal(storage.get('roomCode'), 'ROOM01')
  assert.deepEqual(cloud.calls, [{ name: 'getMyRoom' }])
})

test('RoomSession repairCachedRoom recovers and caches the current room from cloud', async () => {
  const storage = createMemoryStorage({ roomCode: 'ROOM01' })
  const cloud = createFakeCloud({
    getMyRoom: { code: 0, room: { roomCode: ' room02 ' } }
  })
  const session = createRoomSession({ storage, cloud })

  const result = await session.repairCachedRoom('ROOM01')

  assert.deepEqual(result, {
    kind: 'success',
    bound: true,
    roomCode: 'ROOM02'
  })
  assert.equal(storage.get('roomCode'), 'ROOM02')
  assert.deepEqual(cloud.calls, [{ name: 'getMyRoom' }])
})

test('RoomSession repairCachedRoom clears stale local room state when cloud reports no active room', async () => {
  const storage = createMemoryStorage({ roomCode: 'ROOM01' })
  const cloud = createFakeCloud({
    getMyRoom: { code: 1, msg: '未加入任何房间' }
  })
  const session = createRoomSession({ storage, cloud })

  const result = await session.repairCachedRoom(' room01 ')

  assert.deepEqual(result, {
    kind: 'success',
    bound: false,
    roomCode: ''
  })
  assert.equal(storage.get('roomCode'), '')
  assert.deepEqual(cloud.calls, [{ name: 'getMyRoom' }])
})

test('RoomSession repairCachedRoom clears stale local room state from a structured no-room code', async () => {
  const storage = createMemoryStorage({ roomCode: 'ROOM01' })
  const cloud = createFakeCloud({
    getMyRoom: { code: 1, errorCode: 'NO_ACTIVE_ROOM', msg: '当前没有绑定房间' }
  })
  const session = createRoomSession({ storage, cloud })

  const result = await session.repairCachedRoom('ROOM01')

  assert.deepEqual(result, {
    kind: 'success',
    bound: false,
    roomCode: ''
  })
  assert.equal(storage.get('roomCode'), '')
  assert.deepEqual(cloud.calls, [{ name: 'getMyRoom' }])
})

test('RoomSession repairCachedRoom keeps cache when code 1 carries a non-room errorCode', async () => {
  const storage = createMemoryStorage({ roomCode: 'ROOM01' })
  const cloud = createFakeCloud({
    getMyRoom: { code: 1, errorCode: 'VALIDATION_ERROR', msg: '临时业务失败' }
  })
  const session = createRoomSession({ storage, cloud })

  const result = await session.repairCachedRoom('ROOM01')

  assert.deepEqual(result, {
    kind: 'retryable-failure',
    message: '这次没有完成，请重试'
  })
  assert.equal(storage.get('roomCode'), 'ROOM01')
  assert.deepEqual(cloud.calls, [{ name: 'getMyRoom' }])
})

test('RoomSession repairCachedRoom returns a retryable failure when cloud room sync fails', async () => {
  const storage = createMemoryStorage({ roomCode: 'ROOM01' })
  const cloud = createFakeCloud({
    getMyRoom: new Error('network down')
  })
  const session = createRoomSession({ storage, cloud })

  const result = await session.repairCachedRoom('ROOM01')

  assert.deepEqual(result, {
    kind: 'retryable-failure',
    message: '网络不太稳定，请重试'
  })
  assert.equal(storage.get('roomCode'), 'ROOM01')
})

test('RoomSession repairCachedRoom keeps a newer cached room when a stale repair resolves after rebinding', async () => {
  const storage = createMemoryStorage({ roomCode: 'ROOM01' })
  const cloud = {
    calls: [],
    async callFunction(options) {
      cloud.calls.push(options)
      storage.set('roomCode', 'ROOM02')
      return { result: { code: 1, msg: '未加入任何房间' } }
    }
  }
  const session = createRoomSession({ storage, cloud })

  const result = await session.repairCachedRoom('ROOM01')

  assert.deepEqual(result, {
    kind: 'success',
    bound: true,
    roomCode: 'ROOM02'
  })
  assert.equal(storage.get('roomCode'), 'ROOM02')
  assert.deepEqual(cloud.calls, [{ name: 'getMyRoom' }])
})

test('RoomSession createRoom tells the user to retry and keeps a raw cloud timeout out of the message', async () => {
  const logs = []
  const storage = createMemoryStorage()
  const cloud = createFakeCloud({
    createRoom: new Error('云数据库查询超时 (15000ms)')
  })
  const session = createRoomSession({
    storage,
    cloud,
    logger: {
      error(...args) {
        logs.push(args.map(String).join(' '))
      }
    }
  })

  const result = await session.createRoom()

  assert.deepEqual(result, { code: -1, reason: 'other-failure', msg: '网络不太稳定，请重试' })
  assert.equal(JSON.stringify(result).includes('15000'), false)
  assert.match(logs.join('\n'), /15000ms/)
})

test('RoomSession createRoom rewrites a raw timeout returned by the cloud function', async () => {
  const logs = []
  const storage = createMemoryStorage()
  const cloud = createFakeCloud({
    createRoom: { code: -1, msg: '云数据库查询超时 (15000ms)' }
  })
  const session = createRoomSession({
    storage,
    cloud,
    logger: {
      error(...args) {
        logs.push(args.map(String).join(' '))
      }
    }
  })

  const result = await session.createRoom()

  assert.deepEqual(result, { code: -1, reason: 'other-failure', msg: '网络不太稳定，请重试' })
  assert.equal(JSON.stringify(result).includes('15000'), false)
  assert.match(logs.join('\n'), /15000ms/)
})

test('RoomSession createRoom hides an empty room code and asks the user to retry', async () => {
  const logs = []
  const session = createRoomSession({
    storage: createMemoryStorage(),
    cloud: createFakeCloud({
      createRoom: { code: 0, room: {} }
    }),
    logger: {
      error(...args) {
        logs.push(args.map(String).join(' '))
      }
    }
  })

  const result = await session.createRoom()

  assert.deepEqual(result, { code: -1, reason: 'other-failure', msg: '这次没有完成，请重试' })
  assert.equal(JSON.stringify(result).includes('同步码为空'), false)
  assert.match(logs.join('\n'), /同步码为空/)
})

test('RoomSession createRoom caches the created room code', async () => {
  const storage = createMemoryStorage()
  const cloud = createFakeCloud({
    createRoom: { code: 0, room: { roomCode: 'ROOM03' } }
  })
  const session = createRoomSession({ storage, cloud })

  const result = await session.createRoom()

  assert.deepEqual(result, { code: 0, roomCode: 'ROOM03', room: { roomCode: 'ROOM03' } })
  assert.equal(storage.get('roomCode'), 'ROOM03')
  assert.deepEqual(cloud.calls, [{ name: 'createRoom' }])
})

test('RoomSession joinRoom tells the user to retry and keeps a raw cloud timeout out of the message', async () => {
  const logs = []
  const storage = createMemoryStorage()
  const cloud = createFakeCloud({
    joinRoom: new Error('云数据库查询超时 (15000ms)')
  })
  const session = createRoomSession({
    storage,
    cloud,
    logger: {
      error(...args) {
        logs.push(args.map(String).join(' '))
      }
    }
  })

  const result = await session.joinRoom('ROOM04')

  assert.deepEqual(result, { code: -1, reason: 'other-failure', msg: '网络不太稳定，请重试' })
  assert.equal(JSON.stringify(result).includes('15000'), false)
  assert.match(logs.join('\n'), /15000ms/)
})

test('RoomSession joinRoom rewrites a raw error returned by the cloud function', async () => {
  const logs = []
  const storage = createMemoryStorage()
  const cloud = createFakeCloud({
    joinRoom: { code: -1, msg: "TypeError: Cannot read property 'room' of undefined" }
  })
  const session = createRoomSession({
    storage,
    cloud,
    logger: {
      error(...args) {
        logs.push(args.map(String).join(' '))
      }
    }
  })

  const result = await session.joinRoom('ROOM04')

  assert.deepEqual(result, { code: -1, reason: 'other-failure', msg: '这次没有完成，请重试' })
  assert.equal(JSON.stringify(result).includes('TypeError'), false)
  assert.match(logs.join('\n'), /TypeError/)
})

test('RoomSession joinRoom keeps a room-code refusal the user can act on', async () => {
  const logs = []
  const session = createRoomSession({
    storage: createMemoryStorage(),
    cloud: createFakeCloud({
      joinRoom: { code: -2, msg: '房间不存在，请检查房间码' }
    }),
    logger: {
      error() {
        logs.push('logged')
      }
    }
  })

  const result = await session.joinRoom('ROOM04')

  assert.deepEqual(result, { code: -1, reason: 'other-failure', msg: '同步空间不存在，请检查同步码' })
  assert.deepEqual(logs, [])
})

test('RoomSession createRoom keeps the still-in-a-room refusal the bind page uses to offer unbind', async () => {
  const logs = []
  const session = createRoomSession({
    storage: createMemoryStorage(),
    cloud: createFakeCloud({
      createRoom: { code: -5, msg: '你已加入其他房间，请先解除绑定后再创建新房间' }
    }),
    logger: {
      error() {
        logs.push('logged')
      }
    }
  })

  const result = await session.createRoom()

  assert.deepEqual(result, { code: -1, reason: 'already-in-other-room', msg: '当前设备已连接其他同步空间，请先解除绑定后再新建' })
  assert.deepEqual(logs, [])
})

test('RoomSession joinRoom remembers a pending homepage welcome after a successful join', async () => {
  const storage = createMemoryStorage()
  const cloud = createFakeCloud({
    joinRoom: { code: 0 }
  })
  const session = createRoomSession({ storage, cloud })

  const result = await session.joinRoom('ROOM04')

  assert.equal(result.code, 0)
  assert.equal(storage.get('partnerWelcome'), 'pending')
  assert.equal(storage.get('roomCode'), 'ROOM04')
})

test('RoomSession joinRoom normalizes the code and caches the joined room', async () => {
  const storage = createMemoryStorage()
  const cloud = createFakeCloud({
    joinRoom: { code: 0 }
  })
  const session = createRoomSession({ storage, cloud })

  const result = await session.joinRoom(' room04 ')

  assert.deepEqual(result, { code: 0, roomCode: 'ROOM04' })
  assert.equal(storage.get('roomCode'), 'ROOM04')
  assert.deepEqual(cloud.calls, [{ name: 'joinRoom', data: { roomCode: 'ROOM04' } }])
})

test('RoomSession joinRoom rejects invalid room codes before cloud calls', async () => {
  const storage = createMemoryStorage()
  const cloud = createFakeCloud()
  const session = createRoomSession({ storage, cloud })

  const result = await session.joinRoom('ABC')

  assert.deepEqual(result, { code: -1, reason: 'other-failure', msg: '请输入 6 位同步码' })
  assert.deepEqual(cloud.calls, [])
})

test('RoomSession clearLocalRoom removes the cached room code', () => {
  const storage = createMemoryStorage({ roomCode: 'ROOM01' })
  const session = createRoomSession({ storage, cloud: createFakeCloud() })

  session.clearLocalRoom()

  assert.equal(storage.get('roomCode'), '')
})

test('RoomSession leaveRoom revokes the server room, clears the cached code and passes through the archive count', async () => {
  const storage = createMemoryStorage({ roomCode: 'ROOM01' })
  const cloud = createFakeCloud({
    leaveRoom: { code: 0, archivedCount: 1 }
  })
  const session = createRoomSession({ storage, cloud })

  const result = await session.leaveRoom()

  assert.deepEqual(result, { code: 0, archivedCount: 1 })
  assert.equal(storage.get('roomCode'), '')
  assert.deepEqual(cloud.calls, [{ name: 'leaveRoom' }])
})

test('RoomSession leaveRoom keeps the cached room code when cloud revoke fails', async () => {
  const storage = createMemoryStorage({ roomCode: 'ROOM01' })
  const cloud = createFakeCloud({
    leaveRoom: new Error('network down')
  })
  const session = createRoomSession({ storage, cloud })

  const result = await session.leaveRoom()

  assert.deepEqual(result, {
    code: -1,
    msg: '网络不太稳定，请重试'
  })
  assert.equal(storage.get('roomCode'), 'ROOM01')
})

test('RoomSession uncached reads and repairs cannot replace a newer binding or undo a completed leave', async () => {
  for (const operation of ['getActiveRoom', 'repairCachedRoom']) {
    for (const leave of [false, true]) {
      const storage = createMemoryStorage()
      const lookup = Promise.withResolvers()
      const cloud = { callFunction: ({ name }) => name === 'getMyRoom' ? lookup.promise : { result: { code: 0 } } }
      const session = createRoomSession({ storage, cloud })
      const pending = session[operation]('')
      await session.joinRoom('ROOM02')
      if (leave) await session.leaveRoom()
      lookup.resolve({ result: { code: 0, room: { roomCode: 'ROOM01', status: 'waiting' } } })
      const result = await pending
      assert.equal(storage.get('roomCode'), leave ? '' : 'ROOM02', operation)
      assert.notEqual(result.roomCode, 'ROOM01')
      assert.equal(result.status, undefined)
    }
  }
})

test('RoomSession only retires bound new drafts when the corresponding membership is lost', async () => {
  const key = 'recordDraft:memories:new:bound'
  const nextKey = 'recordDraft:periods:new:bound'
  const current = JSON.stringify({ roomCode: 'ROOM01', note: '原房间' })
  const next = JSON.stringify({ roomCode: 'ROOM02', note: '其他房间' })
  const storage = createMemoryStorage({ roomCode: 'ROOM01', [key]: current, [nextKey]: next })
  const leave = Promise.withResolvers()
  const session = createRoomSession({ storage, cloud: { callFunction: () => leave.promise } })
  const leaving = session.leaveRoom()
  storage.set('roomCode', 'ROOM02')
  leave.resolve({ result: { code: 0 } })
  assert.deepEqual(await leaving, { kind: 'superseded' })
  assert.equal(storage.get(key), current)
  assert.equal(storage.get(nextKey), next)
  await session.leaveRoom()
  assert.equal(storage.get(key), current)
  assert.equal(storage.get(nextKey), '')
})

test('RoomSession retains drafts across unknown and same-Room lookups and drops them on confirmed change', async () => {
  const key = 'recordDraft:memories:new:bound'
  const draft = JSON.stringify({ roomCode: 'ROOM01', note: '待恢复' })
  const storage = createMemoryStorage({ roomCode: 'ROOM01', [key]: draft })
  const results = { getMyRoom: new Error('offline') }
  const session = createRoomSession({ storage, cloud: createFakeCloud(results) })
  await session.getVerifiedActiveRoom()
  assert.equal(storage.get(key), draft)
  session.clearLocalRoom()
  assert.equal(storage.get(key), draft)
  results.getMyRoom = { code: 0, room: { roomCode: ' room01 ' } }
  await session.getVerifiedActiveRoom()
  assert.equal(storage.get(key), draft)
  results.getMyRoom = { code: 0, room: { roomCode: 'ROOM02' } }
  await session.getVerifiedActiveRoom()
  assert.equal(storage.get(key), '')
})

test('RoomSession isolates leaveGeneration across independent createRoomSession instances', async () => {
  const storageA = createMemoryStorage()
  const lookupA = Promise.withResolvers()
  const sessionA = createRoomSession({
    storage: storageA,
    cloud: { callFunction: () => lookupA.promise }
  })

  const storageRepair = createMemoryStorage({ roomCode: 'ROOMR1' })
  const repairLookup = Promise.withResolvers()
  const sessionRepair = createRoomSession({
    storage: storageRepair,
    cloud: { callFunction: () => repairLookup.promise }
  })

  const storageB = createMemoryStorage({ roomCode: 'ROOMB1' })
  const sessionB = createRoomSession({
    storage: storageB,
    cloud: createFakeCloud({ leaveRoom: { code: 0, archivedCount: 1 } })
  })

  const pendingA = sessionA.getActiveRoom()
  const pendingRepair = sessionRepair.repairCachedRoom('ROOMR1')
  assert.deepEqual(await sessionB.leaveRoom(), { code: 0, archivedCount: 1 })
  assert.equal(storageB.get('roomCode'), '')

  lookupA.resolve({ result: { code: 0, room: { roomCode: 'ROOMA1', status: 'waiting' } } })
  repairLookup.resolve({ result: { code: 1, msg: '未加入任何房间' } })
  const [resultA, resultRepair] = await Promise.all([pendingA, pendingRepair])

  assert.deepEqual(resultA, {
    kind: 'success',
    bound: true,
    roomCode: 'ROOMA1',
    status: 'waiting'
  })
  assert.equal(storageA.get('roomCode'), 'ROOMA1')
  assert.deepEqual(resultRepair, {
    kind: 'success',
    bound: false,
    roomCode: ''
  })
  assert.equal(storageRepair.get('roomCode'), '')
})

test('RoomSession top-level exports reuse one default session instance while staying isolated from custom instances', async (t) => {
  const originalDescriptor = Object.getOwnPropertyDescriptor(global, 'wx')
  t.after(() => {
    if (originalDescriptor) Object.defineProperty(global, 'wx', originalDescriptor)
    else delete global.wx
  })

  const defaultStore = {}
  const defaultLookup = Promise.withResolvers()
  global.wx = {
    getStorageSync: key => defaultStore[key] || '',
    setStorageSync: (key, value) => { defaultStore[key] = value },
    removeStorageSync: key => { delete defaultStore[key] },
    cloud: {
      callFunction({ name }) {
        if (name === 'getMyRoom') return defaultLookup.promise
        return Promise.resolve({ result: { code: 0, archivedCount: 0 } })
      }
    }
  }

  const customStorage = createMemoryStorage()
  const customLookup = Promise.withResolvers()
  const customSession = createRoomSession({
    storage: customStorage,
    cloud: { callFunction: () => customLookup.promise }
  })

  const pendingDefault = room.getActiveRoom()
  const pendingCustom = customSession.getActiveRoom()

  assert.deepEqual(await room.joinRoom('ROOM02'), { code: 0, roomCode: 'ROOM02' })
  assert.deepEqual(await room.leaveRoom(), { code: 0, archivedCount: 0 })
  assert.equal(room.getRoomCode(), '')

  defaultLookup.resolve({ result: { code: 0, room: { roomCode: 'ROOM01', status: 'waiting' } } })
  customLookup.resolve({ result: { code: 0, room: { roomCode: 'ROOM99', status: 'waiting' } } })

  assert.deepEqual(await pendingDefault, { kind: 'no-room', bound: false, roomCode: '' })
  assert.equal(defaultStore.roomCode, undefined)
  assert.deepEqual(await pendingCustom, { kind: 'success', bound: true, roomCode: 'ROOM99', status: 'waiting' })
  assert.equal(customStorage.get('roomCode'), 'ROOM99')

  // Replacing global.wx at runtime still resolves dynamically through the reused default session.
  const swappedStore = { roomCode: ' room77 ' }
  global.wx = {
    getStorageSync: key => swappedStore[key] || '',
    setStorageSync: (key, value) => { swappedStore[key] = value },
    removeStorageSync: key => { delete swappedStore[key] },
    cloud: { callFunction: () => Promise.resolve({ result: { code: 0 } }) }
  }
  assert.equal(room.getRoomCode(), 'ROOM77')
})

test('roomPresence normalizes room codes with casing or whitespace differences and clears stale welcomes across rooms', () => {
  const storage = createMemoryStorage({
    roomCode: ' room01 ',
    roomStatusSeen: { roomCode: 'ROOM01', status: 'waiting' }
  })

  assert.equal(roomPresence.rememberRoomStatus('paired', storage), true)
  assert.deepEqual(storage.get('roomStatusSeen'), { roomCode: 'ROOM01', status: 'paired' })
  assert.equal(storage.get('partnerWelcome'), 'pending')

  storage.set('roomCode', '  RoOm01\t')
  assert.equal(roomPresence.isPartnerWelcomePending(storage), true)

  // Switching to another Room must neither treat the old welcome as pending nor carry it over.
  storage.set('roomCode', ' room02 ')
  assert.equal(roomPresence.isPartnerWelcomePending(storage), false)
  assert.equal(roomPresence.rememberRoomStatus('paired', storage), false)
  assert.equal(storage.get('partnerWelcome'), '')
  assert.deepEqual(storage.get('roomStatusSeen'), { roomCode: 'ROOM02', status: 'paired' })

  // Whitespace-only cached code is treated as unbound.
  storage.set('roomCode', '   ')
  assert.equal(roomPresence.rememberRoomStatus('waiting', storage), false)
})

function createMemoryStorage(initial = {}) {
  const values = { ...initial }

  return {
    get(key) {
      return values[key] || ''
    },
    set(key, value) {
      values[key] = value
    },
    remove(key) {
      delete values[key]
    }
  }
}

function createFakeCloud(results = {}) {
  const cloud = {
    calls: [],
    async callFunction(options) {
      cloud.calls.push(options)
      const result = results[options.name]
      if (result instanceof Error) throw result
      return { result: result || {} }
    }
  }

  return cloud
}
