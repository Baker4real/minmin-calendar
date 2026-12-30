// Stand-in wx.cloud stub & storage injection payloads, scenario normalization,
// storage snapshot hashing/comparison, recovery file persistence and restore verification.

import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { PROJECT_ROOT, StandinAbort } from './standinAutomator.mjs'

export const FAKE_ROOM_CODE = 'ABC123'
export const ID_PREFIX = 'standin-'
export const SCRATCH_DIR = path.join(PROJECT_ROOT, '.scratch', 'standin')
export const DEFAULT_OUT = path.join(SCRATCH_DIR, 'shots')
// A fixed path, so --restore still finds the snapshot after a hard kill or a host restart.
export const DEFAULT_RECOVERY = path.join(SCRATCH_DIR, 'recovery.json')
export const RESTORE_HINT = 'npm run devtools:standin -- --restore'

export function assertStandinRestored(report) {
  const missing = ['storageMatches', 'realAccessor', 'stubGone', 'relaunched'].filter(field => report?.[field] !== true)
  if (report?.cloud !== 'restored') missing.push('cloud')
  if (!Array.isArray(report?.wxMethodsMissing) || report.wxMethodsMissing.length) missing.push('wxMethodsMissing')
  if (report?.mocksRemaining !== 0) missing.push('mocksRemaining')
  if (missing.length) {
    const error = new StandinAbort(`stand-in restoration unverified: ${missing.join(', ')}`)
    Object.defineProperty(error, 'restoreReport', { value: report })
    throw error
  }
  return report
}

// ---------------------------------------------------------------------------------------------
// App-service functions. Each is stringified and sent through automator evaluate: no closures
// over this module, ES2017 syntax, JSON-serializable arguments and results.

export function readStorageEntries() {
  return wx.getStorageInfoSync().keys.slice().sort().map(function (k) {
    var v = wx.getStorageSync(k)
    if (v instanceof Date) return { k: k, t: 'date', v: v.getTime() }
    if (v === undefined) return { k: k, t: 'undefined' }
    return { k: k, t: 'json', v: v }
  })
}

// Clean slate: the stand-in run starts from exactly the scenario's keys.
export function applyStorageEntries(entries) {
  wx.getStorageInfoSync().keys.forEach(function (k) { wx.removeStorageSync(k) })
  entries.forEach(function (e) { wx.setStorageSync(e.k, e.t === 'date' ? new Date(e.v) : e.v) })
  return wx.getStorageInfoSync().keys.length
}

export function installStandin(cfg) {
  var KEY = '__standinState'
  var holder = Object.getOwnPropertyDescriptor(wx, KEY)
  var prev = holder && holder.value
  // A stale state (earlier run, simulated reset) still carries the true original accessor.
  var original = prev && prev.original ? prev.original : Object.getOwnPropertyDescriptor(wx, 'cloud')
  if (!original) return { ok: false, reason: 'wx.cloud descriptor missing' }
  if (!original.configurable) return { ok: false, reason: 'wx.cloud is not configurable' }
  var clone = function (v) { return JSON.parse(JSON.stringify(v)) }
  var seedStore = {
    periods: clone(cfg.scenario.records.periods),
    memories: clone(cfg.scenario.records.memories).map(function (doc, idx) {
      if (typeof doc.createdAt !== 'number') doc.createdAt = idx + 1
      return doc
    })
  }
  var state = {
    token: cfg.token,
    ctxId: cfg.ctxId,
    pid: cfg.pid,
    original: original,
    scenario: clone(cfg.scenario),
    store: seedStore,
    seq: 0,
    blocked: 0,
    log: [],
    nextId: 1,
    nextCreatedAt: seedStore.memories.reduce(function (max, doc) {
      return typeof doc.createdAt === 'number' && doc.createdAt > max ? doc.createdAt : max
    }, seedStore.memories.length) + 1,
    pendingInit: prev && prev.pendingInit ? prev.pendingInit : null
  }
  var FIELDS = {
    periods: ['startDate', 'endDate', 'status', 'duration', 'flow', 'symptoms'],
    memories: ['date']
  }
  var ok = function (result) { return { result: result } }
  var record = function (entry) {
    state.log.push(entry)
    if (state.log.length > 300) state.log.shift()
  }
  var pick = function (collection, data) {
    var out = {}
    FIELDS[collection].forEach(function (f) { if (data && Object.prototype.hasOwnProperty.call(data, f)) out[f] = clone(data[f]) })
    return out
  }
  var project = function (collection, doc) {
    var out = Object.assign({ _id: doc._id }, pick(collection, doc))
    if (typeof doc.createdByMe === 'boolean') out.createdByMe = doc.createdByMe
    return out
  }
  var sortDesc = function (collection, list) {
    var key = collection === 'periods' ? 'startDate' : 'date'
    return list.slice().sort(function (a, b) {
      var dateCmp = String(b[key] || '').localeCompare(String(a[key] || ''))
      if (dateCmp !== 0 || collection !== 'memories') return dateCmp
      var aTime = typeof a.createdAt === 'number' ? a.createdAt : Number.MAX_SAFE_INTEGER
      var bTime = typeof b.createdAt === 'number' ? b.createdAt : Number.MAX_SAFE_INTEGER
      if (aTime !== bTime) return aTime - bTime
      return String(a._id || '').localeCompare(String(b._id || ''))
    })
  }
  var roomDoc = function () {
    var paired = state.scenario.room === 'paired'
    return {
      _id: 'standin-room',
      roomCode: state.scenario.fakeRoomCode,
      createdByName: 'TA',
      partnerName: paired ? 'TA' : '',
      partnerOpenid: paired ? 'standin-partner' : '',
      status: paired ? 'paired' : 'waiting'
    }
  }
  var failureFor = function (name, data) {
    var failures = state.scenario.failures || {}
    var keys = [
      [name, data.action, data.collection].filter(Boolean).join(':'),
      [name, data.action].filter(Boolean).join(':'),
      name
    ]
    for (var i = 0; i < keys.length; i++) if (failures[keys[i]]) return failures[keys[i]]
    return null
  }
  var dataOp = function (data) {
    var collection = data.collection
    if (collection !== 'periods' && collection !== 'memories') return ok({ code: -1, msg: '不支持的数据集合' })
    if (!data.roomCode) return ok({ code: -1, msg: '缺少房间码', errorCode: 'ROOM_CODE_REQUIRED' })
    var code = String(data.roomCode).trim().toUpperCase()
    if (state.scenario.room === 'none' || code !== state.scenario.fakeRoomCode) {
      return ok({ code: -1, msg: '无权访问该房间', errorCode: 'ROOM_ACCESS_DENIED' })
    }
    var list = state.store[collection]
    var index = list.findIndex(function (r) { return r._id === data.id })
    // Like cloudfunctions/dataOp, a list answer carries the Room pairing status (waiting / paired) and omits note.
    if (data.action === 'list') {
      return ok({
        code: 0,
        data: sortDesc(collection, list).map(function (doc) { return project(collection, doc) }),
        roomStatus: state.scenario.room
      })
    }
    if (data.action === 'add') {
      var added = pick(collection, data.data)
      added._id = 'standin-' + collection + '-new-' + (state.nextId++)
      added.createdByMe = true
      if (collection === 'memories') {
        added.createdAt = state.nextCreatedAt++
        list.push(added)
      } else {
        list.unshift(added)
      }
      return ok({ code: 0, id: added._id, record: project(collection, added) })
    }
    if (data.action === 'update') {
      if (index < 0) return ok({ code: -1, msg: '记录不存在或无权修改', errorCode: 'RECORD_NOT_FOUND' })
      list[index] = Object.assign({}, list[index], pick(collection, data.data))
      return ok({ code: 0, id: data.id, record: project(collection, list[index]) })
    }
    if (data.action === 'remove') {
      if (index < 0) return ok({ code: -1, msg: '记录不存在或无权删除', errorCode: 'RECORD_NOT_FOUND' })
      list.splice(index, 1)
      return ok({ code: 0 })
    }
    return ok({ code: -1, msg: '未知操作' })
  }
  var decide = function (name, data) {
    var failure = failureFor(name, data)
    if (failure === 'network') return { reject: 'request:fail standin simulated network failure' }
    if (failure === 'business') return ok({ code: -1, msg: '操作失败' })
    if (failure && typeof failure === 'object') return ok(clone(failure))
    switch (name) {
      case '__standinProbe': return ok({ code: 0, standin: state.token })
      case 'getMyRoom':
        return state.scenario.room === 'none'
          ? ok({ code: 1, msg: '未加入任何房间', errorCode: 'NO_ACTIVE_ROOM' })
          : ok({ code: 0, room: roomDoc() })
      case 'createRoom': state.scenario.room = 'waiting'; return ok({ code: 0, room: roomDoc() })
      case 'joinRoom': state.scenario.room = 'paired'; return ok({ code: 0, msg: '加入成功', roomCode: state.scenario.fakeRoomCode })
      case 'leaveRoom': state.scenario.room = 'none'; return ok({ code: 0, removedCount: 1, deletedCount: 0 })
      case 'login': return ok({ openid: 'standin-openid' })
      case 'dataOp': return dataOp(data)
      default: return { reject: 'standin: no stand-in answer for cloud function ' + name }
    }
  }
  var callFunction = function (options) {
    var opts = options || {}
    var name = String(opts.name || '')
    var data = opts.data || {}
    var entry = { seq: ++state.seq, name: name, action: data.action || '', collection: data.collection || '', outcome: '' }
    record(entry)
    var outcome
    try { outcome = decide(name, data) } catch (e) { outcome = { reject: 'standin: ' + (e && e.message) } }
    entry.outcome = outcome.reject ? 'reject' : (outcome.result && outcome.result.code === 0 ? 'ok' : 'fail')
    var promise = new Promise(function (resolve, reject) {
      setTimeout(function () {
        if (outcome.reject) {
          var error = new Error('cloud.callFunction:fail ' + outcome.reject)
          error.errMsg = error.message
          reject(error)
        } else {
          resolve({ result: outcome.result, errMsg: 'cloud.callFunction:ok', requestID: 'standin-' + entry.seq })
        }
      }, state.scenario.latencyMs || 0)
    })
    if (typeof opts.success === 'function' || typeof opts.fail === 'function' || typeof opts.complete === 'function') {
      promise.then(function (res) {
        if (typeof opts.success === 'function') opts.success(res)
        if (typeof opts.complete === 'function') opts.complete(res)
      }, function (err) {
        if (typeof opts.fail === 'function') opts.fail(err)
        if (typeof opts.complete === 'function') opts.complete(err)
      })
      return undefined
    }
    return promise
  }
  var blocked = function (prop) {
    return function () {
      state.blocked += 1
      record({ seq: ++state.seq, name: 'wx.cloud.' + prop, action: '', collection: '', outcome: 'blocked' })
      throw new Error('standin: wx.cloud.' + prop + ' is blocked during a stand-in run')
    }
  }
  var init = function () {
    state.pendingInit = Array.prototype.slice.call(arguments).map(clone)
    record({ seq: ++state.seq, name: 'wx.cloud.init', action: '', collection: '', outcome: 'deferred' })
  }
  var standinCloud = new Proxy({}, {
    get: function (target, prop) {
      if (prop === '__standinToken') return state.token
      if (prop === 'callFunction') return callFunction
      if (prop === 'init') return init
      if (typeof prop === 'symbol' || prop === 'then' || prop === 'toJSON') return undefined
      return blocked(String(prop))
    },
    has: function (target, prop) { return prop === 'callFunction' || prop === 'init' }
  })
  var getter = function () { return standinCloud }
  var setter = function (value) {
    record({ seq: ++state.seq, name: 'wx.cloud=', action: '', collection: '', outcome: 'forwarded' })
    if (state.original.set) state.original.set.call(wx, value)
  }
  Object.defineProperty(wx, 'cloud', { get: getter, set: setter, configurable: true, enumerable: !!original.enumerable })
  Object.defineProperty(wx, KEY, { value: state, configurable: true, enumerable: false, writable: true })
  // Judge the swap by what wx.cloud answers. The runtime stores the accessor wrapped, so the descriptor's get is
  // not this getter even when the swap took effect (2026-11-15, base library 3.18.0).
  return { ok: !!wx.cloud && wx.cloud.__standinToken === cfg.token, reusedOriginal: !!(prev && prev.original) }
}

// deep=false: installation status only. deep=true: also scan the top page's data and app-owned `_x` fields for
// record ids and 6-character room-code-like tokens (returned to Node, compared there; never printed).
export function inspectStandin(token, deep) {
  var holder = Object.getOwnPropertyDescriptor(wx, '__standinState')
  var st = holder && holder.value
  var installed = !!(st && st.token === token && wx.cloud && wx.cloud.__standinToken === token)
  var pages = typeof getCurrentPages === 'function' ? getCurrentPages() : []
  var page = pages[pages.length - 1]
  var out = {
    installed: installed,
    foreign: !!(st && st.token !== token),
    foreignPid: st && st.token !== token ? st.pid : null,
    ctxId: st ? st.ctxId : null,
    route: page ? page.route : '',
    seq: st ? st.seq : -1,
    blocked: st ? st.blocked : 0
  }
  if (!deep) return out
  var ids = {}
  var codes = {}
  var nodes = 0
  var LIMIT = 60000
  var walk = function (v, depth) {
    if (v === null || v === undefined || nodes++ > LIMIT || depth > 9) return
    if (typeof v === 'string') {
      var re = /(?:^|[^A-Z0-9])([A-Z0-9]{6})(?![A-Z0-9])/g
      var m
      while ((m = re.exec(v))) codes[m[1]] = true
      return
    }
    if (typeof v !== 'object') return
    if (Array.isArray(v)) { v.forEach(function (x) { walk(x, depth + 1) }); return }
    if (typeof v._id === 'string') ids[v._id] = true
    Object.keys(v).forEach(function (k) { walk(v[k], depth + 1) })
  }
  if (page) {
    walk(page.data, 0)
    Object.keys(page).forEach(function (k) {
      if (/^_[A-Za-z]/.test(k) && page[k] && typeof page[k] === 'object') walk(page[k], 0)
    })
  }
  out.ids = Object.keys(ids)
  out.codes = Object.keys(codes)
  out.truncated = nodes > LIMIT
  return out
}

export async function probeStub(token) {
  var st = (Object.getOwnPropertyDescriptor(wx, '__standinState') || {}).value
  if (!st || st.token !== token || !wx.cloud || wx.cloud.__standinToken !== token) return { installed: false, marker: null }
  var res = await wx.cloud.callFunction({ name: '__standinProbe' })
  return { installed: true, marker: res && res.result ? res.result.standin : null }
}

// Calls the app's own modules (the same singletons the pages use) and reports only what reached the stub.
export async function proveAppPath(token, expect) {
  var st = (Object.getOwnPropertyDescriptor(wx, '__standinState') || {}).value
  if (!st || st.token !== token) return { reason: 'stub missing before app-path probe' }
  var before = st.seq
  var room = await require('utils/room.js').getVerifiedActiveRoom()
  var list = await require('utils/cloud.js').createRoomDataClient().list(expect.collection)
  var calls = st.log.filter(function (e) { return e.seq > before }).map(function (e) {
    return [e.name, e.action, e.collection].filter(Boolean).join(':')
  })
  var ids = list && Array.isArray(list.data) ? list.data.map(function (r) { return String(r && r._id) }) : null
  return {
    calls: calls,
    roomBound: !!(room && room.bound),
    roomIsFake: !!(room && room.roomCode === expect.fakeRoomCode),
    listKind: list && list.kind,
    listIdsStandin: ids ? ids.every(function (id) { return id.indexOf('standin-') === 0 }) : null,
    listCount: ids ? ids.length : null
  }
}

export function updateStandinScenario(token, cfg, resetStore) {
  var st = (Object.getOwnPropertyDescriptor(wx, '__standinState') || {}).value
  if (!st || st.token !== token) return false
  st.scenario = JSON.parse(JSON.stringify(cfg))
  if (resetStore) {
    var nextMemories = JSON.parse(JSON.stringify(cfg.records.memories)).map(function (doc, idx) {
      if (typeof doc.createdAt !== 'number') doc.createdAt = idx + 1
      return doc
    })
    st.store = { periods: JSON.parse(JSON.stringify(cfg.records.periods)), memories: nextMemories }
    st.nextCreatedAt = nextMemories.reduce(function (max, doc) {
      return typeof doc.createdAt === 'number' && doc.createdAt > max ? doc.createdAt : max
    }, nextMemories.length) + 1
  }
  return true
}

export function readStubLog(token) {
  var st = (Object.getOwnPropertyDescriptor(wx, '__standinState') || {}).value
  if (!st || st.token !== token) return null
  return st.log.map(function (e) { return { seq: e.seq, name: e.name, action: e.action, collection: e.collection, outcome: e.outcome } })
}

export function simulateLostStub(token) {
  var st = (Object.getOwnPropertyDescriptor(wx, '__standinState') || {}).value
  if (!st || st.token !== token) return false
  st.token = 'simulated-reset'
  st.ctxId = 'simulated-reset'
  return true // the stand-in keeps answering; only the harness's view of its install is invalidated
}

// One synchronous turn: storage back to the snapshot, then the original wx.cloud accessor. No app code
// can run in between, so nothing reaches the real cloud with stand-in storage.
export function restoreRealState(entries, removeStub) {
  var keep = {}
  entries.forEach(function (e) { keep[e.k] = true })
  wx.getStorageInfoSync().keys.forEach(function (k) { if (!keep[k]) wx.removeStorageSync(k) })
  entries.forEach(function (e) {
    wx.setStorageSync(e.k, e.t === 'date' ? new Date(e.v) : (e.t === 'undefined' ? undefined : e.v))
  })
  var st = (Object.getOwnPropertyDescriptor(wx, '__standinState') || {}).value
  var cloud = 'no-stub-present'
  var realAccessor = null
  if (st && removeStub) {
    Object.defineProperty(wx, 'cloud', st.original)
    delete wx.__standinState
    var now = Object.getOwnPropertyDescriptor(wx, 'cloud')
    realAccessor = now.get === st.original.get && now.set === st.original.set && !(wx.cloud && wx.cloud.__standinToken)
    if (st.pendingInit) { try { wx.cloud.init.apply(wx.cloud, st.pendingInit) } catch (e) {} }
    cloud = 'restored'
  } else if (st) {
    cloud = 'left-in-place'
  }
  return { cloud: cloud, realAccessor: realAccessor }
}

export function clearOrphanedStandinRoom(fakeCode) {
  var current = ''
  try { current = String(wx.getStorageSync('roomCode') || '').trim().toUpperCase() } catch (e) {}
  var hadSyntheticRoom = current === fakeCode
  if (hadSyntheticRoom) {
    try { wx.removeStorageSync('roomCode') } catch (e) {}
  }
  var desc = Object.getOwnPropertyDescriptor(wx, '__standinState')
  var st = desc && desc.value
  var cloud = 'no-stub-present'
  if (st && st.original) {
    Object.defineProperty(wx, 'cloud', st.original)
    try { delete wx.__standinState } catch (e) {}
    cloud = 'restored'
  }
  var after = ''
  try { after = String(wx.getStorageSync('roomCode') || '').trim().toUpperCase() } catch (e) {}
  return { hadSyntheticRoom: hadSyntheticRoom, cleared: hadSyntheticRoom && after !== fakeCode, cloud: cloud }
}

// ---------------------------------------------------------------------------------------------
// Node-side storage snapshot, recovery & scenario helpers

export function stableStringify(value) {
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']'
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + stableStringify(value[k])).join(',') + '}'
  }
  return JSON.stringify(value === undefined ? null : value)
}

// Salted per run: storage is low-entropy (a 6-character room code), so a bare digest that ends up in a
// shared log could be brute-forced back to the code. The salt lives only in the active recovery file.
export function hashEntries(entries, salt) {
  const sorted = [...entries].sort((a, b) => a.k.localeCompare(b.k))
  return createHash('sha256').update(salt).update(stableStringify(sorted)).digest('hex')
}

export function compareEntries(before, after) {
  const keys = [...new Set([...before.map(e => e.k), ...after.map(e => e.k)])].sort()
  return keys.map(key => {
    const a = before.find(e => e.k === key)
    const b = after.find(e => e.k === key)
    return { key, same: !!a && !!b && stableStringify(a) === stableStringify(b) }
  })
}

export function pidAlive(pid) {
  if (!pid) return false
  try { process.kill(pid, 0); return true } catch (error) { return error.code === 'EPERM' }
}

export function readRecovery(file) {
  if (!existsSync(file)) return null
  try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return null }
}

export function writeRecovery(file, content) {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(content, null, 1))
}

export function addDays(dateString, offset) {
  const [y, m, d] = dateString.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d + offset))
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`
}

export function defaultRecords(today) {
  const day = offset => addDays(today, offset)
  return {
    periods: [
      { _id: 'standin-period-3', startDate: day(-2), endDate: '', status: 'ongoing', duration: 0, flow: 'normal', symptoms: ['tired'], createdByMe: true },
      { _id: 'standin-period-2', startDate: day(-30), endDate: day(-26), status: 'known-end', duration: 5, flow: 'light', symptoms: [], createdByMe: false },
      { _id: 'standin-period-1', startDate: day(-58), endDate: day(-54), status: 'known-end', duration: 5, flow: 'normal', symptoms: ['cramps'], createdByMe: true }
    ],
    memories: [
      { _id: 'standin-memory-1', date: day(-3), createdByMe: true },
      { _id: 'standin-memory-2', date: day(-17), createdByMe: false }
    ]
  }
}

export function normalizeRecords(records) {
  const out = {}
  for (const collection of ['periods', 'memories']) {
    const list = records && Array.isArray(records[collection]) ? records[collection] : []
    out[collection] = list.map((record, index) => {
      const id = record._id || `${ID_PREFIX}${collection}-${index + 1}`
      if (!String(id).startsWith(ID_PREFIX)) throw new Error(`stand-in record ids must start with "${ID_PREFIX}" (got one in ${collection})`)
      return { ...record, _id: String(id) }
    })
  }
  return out
}

export function resolveScenario(input = {}, today, previous = null) {
  const prev = previous || {}
  const pickValue = (key, fallback) => (input[key] !== undefined ? input[key] : (prev[key] !== undefined ? prev[key] : fallback))
  const room = pickValue('room', 'paired')
  if (!['paired', 'waiting', 'none'].includes(room)) throw new Error(`scenario.room must be paired|waiting|none, got ${room}`)
  const listFailure = pickValue('listFailure', null)
  if (![null, 'periods', 'memories', 'both'].includes(listFailure)) throw new Error('scenario.listFailure must be null|periods|memories|both')
  let records = prev.records
  if (input.records !== undefined) {
    const raw = typeof input.records === 'function' ? input.records({ today, day: offset => addDays(today, offset) }) : input.records
    records = normalizeRecords(raw)
  }
  if (!records) records = normalizeRecords(defaultRecords(today))
  return {
    room,
    records,
    listFailure,
    failures: { ...pickValue('failures', {}) },
    partnerWelcome: pickValue('partnerWelcome', null),
    roomStatusSeen: pickValue('roomStatusSeen', undefined),
    density: pickValue('density', null),
    storage: { ...(prev.storage || {}), ...(input.storage || {}) },
    latencyMs: pickValue('latencyMs', 60)
  }
}

export function stubConfig(scenario) {
  const failures = { ...scenario.failures }
  if (scenario.listFailure === 'periods' || scenario.listFailure === 'both') failures['dataOp:list:periods'] ??= 'network'
  if (scenario.listFailure === 'memories' || scenario.listFailure === 'both') failures['dataOp:list:memories'] ??= 'network'
  return { room: scenario.room, records: scenario.records, failures, latencyMs: scenario.latencyMs, fakeRoomCode: FAKE_ROOM_CODE }
}

export function encodeEntry(k, v) {
  if (v instanceof Date) return { k, t: 'date', v: v.getTime() }
  return { k, t: 'json', v }
}

export function storagePlan(scenario) {
  const set = []
  if (scenario.room !== 'none') set.push(encodeEntry('roomCode', FAKE_ROOM_CODE))
  const seen = scenario.roomStatusSeen === undefined ? (scenario.room === 'none' ? null : scenario.room) : scenario.roomStatusSeen
  if (seen) set.push(encodeEntry('roomStatusSeen', seen))
  if (scenario.partnerWelcome) set.push(encodeEntry('partnerWelcome', scenario.partnerWelcome))
  if (scenario.density) set.push(encodeEntry('calendarDensity', scenario.density))
  for (const [k, v] of Object.entries(scenario.storage)) set.push(encodeEntry(k, v))
  return set
}

export function summarizeScenario(scenario) {
  return {
    room: scenario.room,
    listFailure: scenario.listFailure,
    failures: Object.keys(stubConfig(scenario).failures),
    partnerWelcome: scenario.partnerWelcome,
    density: scenario.density || 'app-default',
    records: { periods: scenario.records.periods.length, memories: scenario.records.memories.length }
  }
}
