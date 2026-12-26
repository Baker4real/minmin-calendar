const cloud = require('./cloud')
const room = require('./room')
const roomRecordsSnapshot = require('./roomRecordsSnapshot')

const COLLECTIONS = ['periods', 'memories']
const SYNC_FAILURE_COPY = {
  all: { refreshRetryText: '刷新失败，点按重试', refreshRetryLabel: '日历刷新失败，点按重试' },
  periods: {
    refreshRetryText: '经期同步失败，点按重试',
    refreshRetryLabel: '经期同步失败，点按重试',
    initialStatusText: '已显示欢乐时光',
    backgroundStatusText: '已保留旧经期数据'
  },
  memories: {
    refreshRetryText: '欢乐时光同步失败，点按重试',
    refreshRetryLabel: '欢乐时光同步失败，点按重试',
    initialStatusText: '已显示经期数据',
    backgroundStatusText: '已保留上次的欢乐时光'
  }
}

function refreshRetryFields(scope) {
  const copy = SYNC_FAILURE_COPY[scope]
  return copy ? {
    refreshRetryVisible: true,
    refreshRetryText: copy.refreshRetryText,
    refreshRetryLabel: copy.refreshRetryLabel
  } : { refreshRetryVisible: false }
}

// A collection holding nothing yet: the start, and what a Room change resets it to.
function emptyCollection() {
  return { records: [], revision: 0, pendingRevision: null, synced: false }
}

// The app's one copy of the current Room's records (#193): it owns the records and their
// reconciliation, not just decisions for a Page to execute. Pages subscribe on load and
// unsubscribe on unload; a listener's calendarChanged/recordChange describe one atomic
// projection update, while loading and pill-only updates leave calendar feedback and
// animation marks alone. Listeners only render; prompts come from the result of load(), and
// claimPrompt keeps one result to one prompt.
function createRoomRecordsSync() {
  const collections = Object.fromEntries(COLLECTIONS.map(collection => [collection, emptyCollection()]))
  const listeners = new Set()
  // Every held record, sync mark, pending change and the pairing belong to this room code
  // ('' when the device holds no Room); null until the first checkpoint, when nothing is held yet.
  let roomCode = null
  // Moves on whenever held content is dropped for another Room; a load started before that is superseded.
  let generation = 0
  let inFlight = null
  let launchLoad = null
  let hasLoadedRecords = false
  let loading = true
  let refreshing = false
  let failedCollections = []
  let blockedOutcome = null
  let pill = null
  // Settings 与列表可能同房交错。按发起顺序比较已确认结果，缺失或失败不抢占顺序。
  let pairingSequence = 0
  let confirmedPairing = 0
  let listedStatus = ''
  let pairingInvalidated = false
  // Newly arrived partner ids wait here until a visible Home consumes them (#222).
  let newRecordIds = []
  // Load results some caller has already presented a prompt for (#194).
  const promptedResults = new WeakSet()

  function getState() {
    const scope = failedCollections.length === 2 ? 'all' : failedCollections[0]
    return {
      collections: Object.fromEntries(COLLECTIONS.map(collection => [collection, {
        records: collections[collection].records,
        synced: collections[collection].synced,
        pending: collections[collection].pendingRevision !== null
      }])),
      roomStatus: listedStatus,
      roomPaired: listedStatus === 'paired',
      awaitingListedStatus: pairingInvalidated,
      newRecordIds: newRecordIds.map(entry => ({ ...entry })),
      hasLoadedRecords,
      loading,
      refreshing,
      failedCollections: [...failedCollections],
      blockedOutcome,
      pill,
      retry: refreshRetryFields(hasLoadedRecords ? scope : undefined)
    }
  }

  function publish(calendarChanged = false, recordChange = null) {
    const state = getState()
    for (const listener of [...listeners]) listener(state, { calendarChanged, recordChange })
  }

  // A page subscribes on load and reads the state right away, so the Room ownership rule runs
  // first; earlier subscribers hear about anything dropped, the new one reads the result.
  function subscribe(listener) {
    if (claimRoom(room.getRoomCode())) publish(true)
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  }

  // The period edit session reads the held periods for its hint, its overlap question and whether they are synced
  // without loading, and it stays open while its own save's Room repair moves the device to another Room or to none.
  // So each such read checks the device's current room code too: content held for another code is dropped first,
  // subscribers hear about it, and the session finds its periods unsynced and asks for one load (#189 review).
  function readCurrentRoom() {
    if (claimRoom(room.getRoomCode())) publish(true)
    return getState()
  }

  // 设置查询只能撤销与新确认冲突的旧列表状态，不能代替列表确认作者或开启首页邀请。
  function beginRoomLookup() {
    const order = ++pairingSequence
    const startGeneration = generation
    return (code, status) => {
      // 先拒绝跨过换房的旧查询（包括换回同号），再认领这次查询自身确认的新 Room。
      if (startGeneration !== generation || !code || code !== room.getRoomCode()) return false
      if (claimRoom(code)) publish(true)
      if (order < confirmedPairing) return false
      confirmedPairing = order
      if (listedStatus && listedStatus !== status) {
        const hadAuthors = listedStatus === 'paired'
        listedStatus = ''
        pairingInvalidated = true
        publish(hadAuthors)
      }
      return true
    }
  }

  // 新增核对只拿本房间已同步的身份，不触发加载或提前发布换房清空。
  // null 表示没有可信快照，空 Set 才表示同步过且没有记录。
  function getSyncedRecordIds(collection) {
    const current = collections[collection]
    if (!current.synced || failedCollections.includes(collection) || !roomCode || roomCode !== room.getRoomCode()) return null
    return new Set(current.records.map(record => String(record._id)))
  }

  function hasPending() {
    return COLLECTIONS.some(collection => collections[collection].pendingRevision !== null)
  }

  // The Room ownership rule (#193): content found to belong to another room code than `code`,
  // including when the device no longer holds a Room, is dropped before anything else happens,
  // and a load still running for the previous code is superseded: nothing it reads lands here.
  // Returns whether anything was dropped, which is a calendar change.
  function claimRoom(code) {
    if (roomCode === null || code === roomCode) {
      roomCode = code
      return false
    }
    COLLECTIONS.forEach(collection => { Object.assign(collections[collection], emptyCollection()) })
    hasLoadedRecords = false
    failedCollections = []
    blockedOutcome = null
    pill = null
    confirmedPairing = 0
    listedStatus = ''
    pairingInvalidated = false
    newRecordIds = []
    roomCode = code
    generation += 1
    launchLoad = null
    if (inFlight) {
      inFlight = null
      loading = false
      refreshing = false
    }
    return true
  }

  // Launch validation can reject the Room after its preload has started or already landed.
  // Drop that unverified snapshot and supersede its load without changing the local Room cache.
  function discard() {
    claimRoom(room.getRoomCode())
    COLLECTIONS.forEach(collection => { Object.assign(collections[collection], emptyCollection()) })
    hasLoadedRecords = false
    loading = false
    refreshing = false
    failedCollections = []
    blockedOutcome = null
    pill = null
    confirmedPairing = 0
    listedStatus = ''
    pairingInvalidated = false
    newRecordIds = []
    generation += 1
    inFlight = null
    launchLoad = null
    publish(true)
  }

  // 取消已完成结果的复用。手动进入仍能并入在途请求，并在配对过期时补读。
  function cancelLaunchHandoff() {
    launchLoad = null
  }

  // 自发预载和借用的在途读取都要核对启动校验。校验只能撤销冲突，不能开启邀请或作者。
  function beginLaunchCheck({ preload }) {
    // 后续校验同样能撤销旧状态，但只有首次校验主动开始读取。
    if (preload) load()
    const request = inFlight
    if (preload) launchLoad = request
    if (request) request.forLaunch = true
    const confirm = beginRoomLookup()
    return ({ roomCode, status }) => {
      if (!status || !confirm(roomCode, status)) return false
      if (request) request.validation = { order: confirmedPairing, status }
      return true
    }
  }

  // Callers never choose: holding data already read for this Room makes any load a silent refresh.
  // The result is what the calling page presents from: success / partial-success (with only the
  // roomStatus this load's own lists brought back), retryable-failure / blocked (with the outcome
  // for roomAccessOutcome), or superseded when a Room change made this load stale.
  function load(source) {
    const cleared = claimRoom(room.getRoomCode())
    // 校验比预载慢时，首次首页显示仍接手同一次读取和配对结果。任何后续加载都正常刷新。
    const preload = launchLoad
    launchLoad = null
    // One promise per Room serializes all callers, which also keeps an older load from
    // arriving after a newer one. Local changes have their own revision gate.
    if (inFlight) {
      if (source === 'home-show' && inFlight.forLaunch) inFlight.homeJoinedLaunch = true
      return inFlight.promise
    }
    if (source === 'home-show' && preload && hasLoadedRecords && !failedCollections.length &&
        !hasPending() && !pairingInvalidated) return preload.promise
    const background = hasLoadedRecords
    const startGeneration = generation
    const pairingOrder = ++pairingSequence
    let startRevisions = currentRevisions()
    loading = !background
    refreshing = background
    blockedOutcome = null
    if (!background) failedCollections = []
    pill = background ? (hasPending() ? syncingPill() : refreshingPill()) : null
    const request = { homeJoinedLaunch: false }
    request.promise = Promise.resolve().then(async () => {
      try {
        let snapshot = await readSnapshot()
        // The revision gate sets aside a list read before a local change (failure mode 7). A collection with no
        // complete list yet would then rest unsynced as if its read had failed, so this load reads both lists again
        // before it ends; every caller sharing it waits for that read.
        while (startGeneration === generation && setsAsideUnsynced(snapshot, startRevisions)) {
          startRevisions = currentRevisions()
          snapshot = await readSnapshot()
        }
        if (startGeneration !== generation) return { kind: 'superseded' }
        if (snapshot.kind === 'blocked') {
          block(snapshot.outcome)
          return { kind: 'blocked', outcome: snapshot.outcome }
        }
        if (snapshot.kind === 'retryable-failure') {
          fail(snapshot.outcome, background)
          return { kind: 'retryable-failure', outcome: snapshot.outcome }
        }
        const result = resolveSnapshot(snapshot, startRevisions, background, pairingOrder, request)
        // 同房记录仍可采用。首页已并入而配对被新确认作废时，串行补读一次。
        if (inFlight === request && request.homeJoinedLaunch && pairingInvalidated) {
          inFlight = null
          return load()
        }
        return result
      } catch (error) {
        console.error('load error', error)
        if (startGeneration !== generation) return { kind: 'superseded' }
        const outcome = { kind: 'retryable-failure', message: error && error.message ? error.message : String(error || '未知错误') }
        fail(outcome, background)
        return { kind: 'retryable-failure', outcome }
      } finally {
        // 采用列表与结束在途必须在同一轮完成，避免校验落在两者之间。
        if (inFlight === request) inFlight = null
      }
    })
    inFlight = request
    publish(cleared)
    return request.promise
  }

  // A blocked load ends with the room code the device holds now: a Room repair may have moved it
  // to another Room or to none, and what was held for the previous code goes with that.
  function block(outcome) {
    const cleared = claimRoom(room.getRoomCode())
    const accessUnconfirmed = outcome.kind !== 'retryable-failure'
    if (accessUnconfirmed) {
      // A repair can still name the same Room. Its prior lists did not authorize this read,
      // and a later network failure or partial success must not bring them back.
      COLLECTIONS.forEach(collection => { collections[collection] = emptyCollection() })
      confirmedPairing = 0
      listedStatus = ''
      pairingInvalidated = false
    } else {
      COLLECTIONS.forEach(collection => { collections[collection].synced = false })
    }
    hasLoadedRecords = false
    loading = false
    refreshing = false
    failedCollections = []
    blockedOutcome = outcome
    pill = null
    newRecordIds = []
    publish(cleared || accessUnconfirmed)
  }

  function fail(outcome, background) {
    if (!background) {
      block(outcome)
      return
    }
    loading = false
    refreshing = false
    failedCollections = [...COLLECTIONS]
    pill = hasPending() ? { kind: 'failure', text: '同步失败，稍后重试', autoHide: true } : null
    publish()
  }

  function currentRevisions() {
    return Object.fromEntries(COLLECTIONS.map(collection => [collection, collections[collection].revision]))
  }

  function readSnapshot() {
    return roomRecordsSnapshot.loadSharedRecordsSnapshot({ client: cloud.createRoomDataClient() })
  }

  // Whether the revision gate would set aside a list this snapshot read for the held Room, of a collection that has
  // never synced: a local change landed while it was read. Blocked and failed snapshots reach no gate.
  function setsAsideUnsynced(snapshot, startRevisions) {
    if (snapshot.kind !== 'success' && snapshot.kind !== 'partial-success') return false
    return COLLECTIONS.some(collection => {
      const outcome = snapshot.collections[collection]
      const current = collections[collection]
      return outcome.kind === 'success' && outcome.roomCode === roomCode
        && !current.synced && current.revision !== startRevisions[collection]
    })
  }

  function resolveSnapshot(snapshot, startRevisions, startedInBackground, pairingOrder, request) {
    // Adopting list results follows the room code they were read for: a load that started without a
    // local room code reads the Room its lookup finds. Content held for another code goes first,
    // local changes included, so this load's revision baseline and background start no longer apply.
    let cleared = false
    for (const collection of COLLECTIONS) {
      const outcome = snapshot.collections[collection]
      if (outcome.kind === 'success' && claimRoom(outcome.roomCode)) cleared = true
    }
    const revisions = cleared ? currentRevisions() : startRevisions
    const background = startedInBackground && !cleared
    // Both lists of one load read the same room code; a list read for a code no longer held is not adopted.
    const adopted = COLLECTIONS.filter(collection => {
      const outcome = snapshot.collections[collection]
      return outcome.kind === 'success' && outcome.roomCode === roomCode
    })
    const wasLoaded = hasLoadedRecords
    const wasPaired = listedStatus === 'paired'
    const arrived = []
    const statuses = new Set(adopted.map(key => snapshot.collections[key].roomStatus).filter(Boolean))
    const { validation } = request
    let freshStatus = ''
    // 两份列表互相矛盾时，任何一次查询都不能维持旧的邀请或作者。
    if (statuses.size > 1) {
      listedStatus = ''
    } else if (statuses.size === 1) {
      const [status] = statuses
      if (validation?.order === confirmedPairing) {
        freshStatus = status === validation.status ? status : ''
        listedStatus = freshStatus
      } else if (pairingOrder > confirmedPairing) {
        confirmedPairing = pairingOrder
        freshStatus = status
        listedStatus = status
      }
    }
    // 旧版列表缺少状态时，不影响同房待显示的欢迎，也不能解除此前已知的冲突。
    if (statuses.size) pairingInvalidated = !listedStatus
    const loadPaired = listedStatus === 'paired'
    let recordsChanged = false
    let syncedChanged = false
    let confirmedPending = false
    for (const collection of adopted) {
      const outcome = snapshot.collections[collection]
      const current = collections[collection]
      if (current.revision !== revisions[collection]) continue
      // A successful reply only confirms the collection if no local change has
      // invalidated this load's snapshot. Other collections can still advance.
      if (current.synced && loadPaired) {
        const previousIds = new Set(current.records.map(record => record._id || record.id || ''))
        for (const record of outcome.data) {
          const id = record && (record._id || record.id || '')
          if (!id || previousIds.has(id) || record.createdByMe !== false) continue
          previousIds.add(id)
          arrived.push({ collection, id })
        }
      }
      if (!current.synced) syncedChanged = true
      current.synced = true
      if (stableRecordListKey(current.records, collection) !== stableRecordListKey(outcome.data, collection)) {
        current.records = outcome.data
        recordsChanged = true
      }
      if (current.pendingRevision !== null) confirmedPending = true
      current.pendingRevision = null
    }
    if (arrived.length) newRecordIds = newRecordIds.concat(arrived)
    hasLoadedRecords = true
    loading = false
    refreshing = false
    failedCollections = COLLECTIONS.filter(collection => !adopted.includes(collection))
    pill = resolvedPill({ background, recordsChanged, confirmedPending })
    // Record authors show only when paired, so a pairing change alone is a calendar update.
    const pairingChanged = loadPaired !== wasPaired
    publish(!wasLoaded || recordsChanged || syncedChanged || pairingChanged)
    const kind = failedCollections.length ? 'partial-success' : 'success'
    return freshStatus ? { kind, roomStatus: freshStatus } : { kind }
  }

  function resolvedPill({ background, recordsChanged, confirmedPending }) {
    if (failedCollections.length) {
      if (background && !hasPending() && !confirmedPending && !recordsChanged) return null
      const copy = SYNC_FAILURE_COPY[failedCollections[0]]
      return {
        kind: 'partial-failure',
        text: background ? copy.backgroundStatusText : copy.initialStatusText,
        autoHide: false
      }
    }
    if (hasPending()) return syncingPill()
    if (background && (confirmedPending || recordsChanged)) {
      return { kind: 'synced', text: '已同步', autoHide: true }
    }
    return null
  }

  // Edit sessions hand each confirmed save or delete over once (#195), and every one is published as
  // recordChange, even before any load has completed or when the held records already match it: the
  // record tab lands on each, while Home plays record feedback only for a calendar change over records
  // it has loaded.
  function applyRecordChange({ collection, record, mode } = {}) {
    if (!COLLECTIONS.includes(collection) || !record || typeof record !== 'object') return
    // A local change belongs to the Room this device holds now.
    launchLoad = null
    const cleared = claimRoom(room.getRoomCode())
    const current = collections[collection]
    const before = current.records
    const records = mergeRecordChange(before, record, mode, collection)
    const change = { collection, record, mode, before }
    if (stableRecordListKey(records, collection) === stableRecordListKey(before, collection)) {
      publish(cleared, change)
      return
    }
    current.records = records
    current.revision += 1
    if (hasLoadedRecords) {
      current.pendingRevision = current.revision
      pill = syncingPill()
    }
    publish(true, change)
  }

  // Every caller of one in-flight load gets the same result: a page showing, pulling down and
  // retrying at once, or two pages sharing it. The first caller in front to claim a result
  // presents its prompt; later claims of that result return false, so one failure prompts once.
  function claimPrompt(result) {
    if (!result || typeof result !== 'object' || promptedResults.has(result)) return false
    promptedResults.add(result)
    return true
  }

  // Only a visible Home consumes arrivals. Hidden pages leave them queued for a later show;
  // taking them is silent because the same listener is already committing the calendar frame.
  function consumeNewRecordIds() {
    const consumed = newRecordIds.map(entry => ({ ...entry }))
    newRecordIds = []
    return consumed
  }

  return { subscribe, load, beginLaunchCheck, cancelLaunchHandoff, discard, applyRecordChange, getState, readCurrentRoom, beginRoomLookup, getSyncedRecordIds, claimPrompt, consumeNewRecordIds }
}

function refreshingPill() {
  return { kind: 'syncing', text: '正在刷新', autoHide: false }
}

function syncingPill() {
  return { kind: 'syncing', text: '已更新，正在同步', autoHide: false }
}

function mergeRecordChange(records, record, mode, collection) {
  const current = [...records]
  const recordId = record._id || record.id || ''
  const normalized = recordId && !record._id ? { ...record, _id: recordId } : { ...record }
  const index = recordId ? current.findIndex(item => (item._id || item.id || '') === recordId) : -1
  if (mode === 'remove') return index >= 0 ? current.filter((_, itemIndex) => itemIndex !== index) : current
  if (collection === 'memories') {
    if (index >= 0) {
      const merged = { ...current[index], ...normalized }
      if (current[index].date === merged.date) {
        current[index] = merged
        return current
      }
      current.splice(index, 1)
      return insertMemoryInOrder(current, merged)
    }
    return insertMemoryInOrder(current, normalized)
  }
  if (index >= 0) {
    current[index] = { ...current[index], ...normalized }
    return current
  }
  return [normalized, ...current]
}

// 欢乐时光本地新增或改日期落位：同日已有记录时排在其后（与云端 createdAt 升序一致），
// 否则按日期降序插到对应位置。
function insertMemoryInOrder(records, normalized) {
  const date = typeof normalized.date === 'string' ? normalized.date : ''
  let lastSameDateIndex = -1
  for (let i = 0; i < records.length; i += 1) {
    if (records[i] && records[i].date === date) lastSameDateIndex = i
  }
  if (lastSameDateIndex >= 0) {
    const next = [...records]
    next.splice(lastSameDateIndex + 1, 0, normalized)
    return next
  }
  const insertIndex = records.findIndex(item => (item && typeof item.date === 'string' ? item.date : '') < date)
  const next = [...records]
  if (insertIndex >= 0) next.splice(insertIndex, 0, normalized)
  else next.push(normalized)
  return next
}

function stableRecordListKey(records, collection) {
  if (collection === 'memories') {
    // 欢乐时光同日内顺序代表录入先后与同日次序，稳定按日期降序保留同日内相对顺序
    return JSON.stringify(records.map(stableValue).sort(compareMemoryDatesDesc))
  }
  return JSON.stringify(records.map(stableValue).sort(compareStableRecordValues))
}

function compareMemoryDatesDesc(left, right) {
  const leftDate = left && typeof left.date === 'string' ? left.date : ''
  const rightDate = right && typeof right.date === 'string' ? right.date : ''
  if (leftDate === rightDate) return 0
  return leftDate > rightDate ? -1 : 1
}

function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue)
  if (!value || typeof value !== 'object') return value
  return Object.keys(value).sort().reduce((result, key) => {
    result[key] = stableValue(value[key])
    return result
  }, {})
}

function compareStableRecordValues(left, right) {
  const leftIdentity = getStableRecordIdentity(left)
  const rightIdentity = getStableRecordIdentity(right)
  if (leftIdentity < rightIdentity) return -1
  if (leftIdentity > rightIdentity) return 1
  const leftJson = JSON.stringify(left)
  const rightJson = JSON.stringify(right)
  if (leftJson < rightJson) return -1
  if (leftJson > rightJson) return 1
  return 0
}

function getStableRecordIdentity(record) {
  if (!record || typeof record !== 'object') return ''
  return record._id || record.id || record.date || record.startDate || ''
}

const shared = createRoomRecordsSync()

module.exports = {
  subscribe: shared.subscribe,
  load: shared.load,
  beginLaunchCheck: shared.beginLaunchCheck,
  cancelLaunchHandoff: shared.cancelLaunchHandoff,
  discard: shared.discard,
  applyRecordChange: shared.applyRecordChange,
  getState: shared.getState,
  readCurrentRoom: shared.readCurrentRoom,
  beginRoomLookup: shared.beginRoomLookup,
  getSyncedRecordIds: shared.getSyncedRecordIds,
  claimPrompt: shared.claimPrompt,
  consumeNewRecordIds: shared.consumeNewRecordIds,
  refreshRetryFields
}
