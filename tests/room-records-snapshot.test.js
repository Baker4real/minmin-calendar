const assert = require('node:assert/strict')
const test = require('node:test')

const {
  loadExportRecordsSnapshot,
  loadRestoredRoomRecordCount,
  loadSharedRecordsSnapshot
} = require('../utils/roomRecordsSnapshot')

test('loadSharedRecordsSnapshot returns both room-scoped record collections on success', async () => {
  const client = createFakeRoomDataClient({
    periods: [{ _id: 'p1', startDate: '2026-07-01' }],
    memories: [{ _id: 'm1', date: '2026-07-02' }]
  })

  const snapshot = await loadSharedRecordsSnapshot({ client })

  assert.equal(snapshot.kind, 'success')
  assert.deepEqual(snapshot.collections.periods.data, [{ _id: 'p1', startDate: '2026-07-01' }])
  assert.deepEqual(snapshot.collections.memories.data, [{ _id: 'm1', date: '2026-07-02' }])
  assert.deepEqual(client.calls, [
    { action: 'list', collection: 'periods' },
    { action: 'list', collection: 'memories' }
  ])
})

test('loadSharedRecordsSnapshot requires RoomDataClient instead of legacy cloud getters', async () => {
  await assert.rejects(
    () => loadSharedRecordsSnapshot({
      cloud: {
        async getPeriods() {
          return [{ _id: 'p1' }]
        },
        async getMemories() {
          return [{ _id: 'm1' }]
        }
      }
    }),
    /RoomDataClient is required/
  )
})

test('loadSharedRecordsSnapshot keeps partial-success semantics for retryable collection failures', async () => {
  const snapshot = await loadSharedRecordsSnapshot({
    client: createFakeRoomDataClient({
      periods: { kind: 'retryable-failure', message: 'network down' },
      memories: [{ _id: 'm1', date: '2026-07-02' }]
    })
  })

  assert.equal(snapshot.kind, 'partial-success')
  assert.deepEqual(snapshot.collections.periods, { kind: 'retryable-failure', message: 'network down' })
  assert.deepEqual(snapshot.collections.memories.data, [{ _id: 'm1', date: '2026-07-02' }])
  assert.equal(snapshot.collections.periods.kind, 'retryable-failure')
  assert.equal(snapshot.collections.memories.kind, 'success')
})

test('loadSharedRecordsSnapshot returns blocking room outcomes without hiding the cause', async () => {
  const noRoom = { kind: 'no-room' }
  const snapshot = await loadSharedRecordsSnapshot({
    client: createFakeRoomDataClient({
      periods: noRoom,
      memories: { kind: 'retryable-failure', message: 'network down' }
    })
  })

  assert.equal(snapshot.kind, 'blocked')
  assert.equal(snapshot.outcome, noRoom)
})

test('loadExportRecordsSnapshot requires both collections and stops after the first failure', async () => {
  const client = createFakeRoomDataClient({
    periods: { kind: 'retryable-failure', message: 'network down' },
    memories: [{ _id: 'm1' }]
  })

  const snapshot = await loadExportRecordsSnapshot({ client })

  assert.equal(snapshot.kind, 'failure')
  assert.deepEqual(snapshot.outcome, { kind: 'retryable-failure', message: 'network down' })
  assert.deepEqual(client.calls, [
    { action: 'list', collection: 'periods' }
  ])
})

test('loadExportRecordsSnapshot returns an all-or-nothing backup payload source', async () => {
  const client = createFakeRoomDataClient({
    periods: [{ _id: 'p1' }],
    memories: [{ _id: 'm1' }]
  })

  const snapshot = await loadExportRecordsSnapshot({ client })

  assert.equal(snapshot.kind, 'success')
  assert.deepEqual(snapshot.collections.periods.data, [{ _id: 'p1' }])
  assert.deepEqual(snapshot.collections.memories.data, [{ _id: 'm1' }])
  assert.deepEqual(client.calls, [
    { action: 'list', collection: 'periods' },
    { action: 'list', collection: 'memories' }
  ])
})

test('loadRestoredRoomRecordCount sums periods and memories in parallel and returns null on incomplete snapshots', async () => {
  const periods = Promise.withResolvers()
  const memories = Promise.withResolvers()
  const calls = []
  const parallelClient = {
    list(collection) {
      calls.push(collection)
      return collection === 'periods' ? periods.promise : memories.promise
    }
  }

  const pending = loadRestoredRoomRecordCount({ client: parallelClient })
  assert.deepEqual(calls, ['periods', 'memories'], 'both collections start in parallel')
  periods.resolve({ kind: 'success', data: [{ _id: 'p1' }, { _id: 'p2' }] })
  memories.resolve({ kind: 'success', data: [{ _id: 'm1' }] })
  assert.equal(await pending, 3)

  assert.equal(
    await loadRestoredRoomRecordCount({ client: createFakeRoomDataClient({ periods: [], memories: [] }) }),
    0
  )
  assert.equal(
    await loadRestoredRoomRecordCount({
      client: createFakeRoomDataClient({
        periods: { kind: 'retryable-failure', message: 'network down' },
        memories: [{ _id: 'm1' }]
      })
    }),
    null
  )
  assert.equal(
    await loadRestoredRoomRecordCount({
      client: createFakeRoomDataClient({
        periods: { kind: 'no-room' },
        memories: [{ _id: 'm1' }]
      })
    }),
    null
  )
  await assert.rejects(() => loadRestoredRoomRecordCount({ client: null }), /RoomDataClient is required/)
})

function createFakeRoomDataClient(results = {}) {
  return {
    calls: [],
    async list(collection) {
      this.calls.push({ action: 'list', collection })
      const result = typeof results[collection] === 'function'
        ? results[collection]()
        : results[collection]
      if (result && result.kind) return result
      return { kind: 'success', data: result || [] }
    }
  }
}
