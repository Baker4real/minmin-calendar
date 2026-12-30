// Zero-side-effect live cloud probe over WeChat DevTools automator.
// Runs each cloud call in its own bounded RPC, keeps roomCode strictly inside mini-program memory,
// and reports only booleans, timings, response keys and error codes (never room codes, openids,
// record counts, dates or user content).
//
// CLI: npm run devtools:cloud-probe -- --ws ws://127.0.0.1:15080 [--timeout 15000]

import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { connectBounded, DEFAULT_WS } from './standinAutomator.mjs'

export const FORBIDDEN_RECORD_KEYS = Object.freeze([
  '_openid',
  'roomId',
  'roomCode',
  'createdBy',
  'createdAt',
  'note'
])

export function parseCloudProbeArgs(argv = []) {
  const options = { ws: DEFAULT_WS, timeoutMs: 15000 }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--ws') {
      const value = argv[i + 1]
      if (!value || !/^wss?:\/\//.test(value)) {
        throw new Error('Option --ws requires a ws:// or wss:// endpoint')
      }
      options.ws = value
      i += 1
    } else if (arg === '--timeout') {
      const value = Number(argv[i + 1])
      if (!Number.isInteger(value) || value < 1000 || value > 60000) {
        throw new Error('Option --timeout requires an integer in 1000..60000 ms')
      }
      options.timeoutMs = value
      i += 1
    } else {
      throw new Error(`Unknown option: ${arg}`)
    }
  }
  return options
}

export function evaluateCloudProbeReport(report) {
  const failures = []
  if (!report || typeof report !== 'object') {
    return { ok: false, failures: ['report must be an object'] }
  }
  if (!report.getMyRoom || report.getMyRoom.code !== 0 || report.getMyRoom.hasRoomCode !== true) {
    failures.push('getMyRoom did not return an active room')
  }
  if (!report.createRoom || report.createRoom.code !== 0 || report.createRoom.sameActiveRoom !== true) {
    failures.push('createRoom did not idempotently return the existing active room')
  }
  for (const field of ['periodsList', 'memoriesList']) {
    const entry = report[field]
    if (!entry || entry.code !== 0 || entry.hasArray !== true) {
      failures.push(`${field} failed or did not return an array`)
      continue
    }
    if (entry.anyNoteKey !== false) {
      failures.push(`${field} projected forbidden "note" field`)
    }
    if (!Array.isArray(entry.leakedKeys) || entry.leakedKeys.length > 0) {
      failures.push(`${field} leaked forbidden keys: ${(entry.leakedKeys || []).join(', ')}`)
    }
  }
  if (!report.nonexistentUpdate || report.nonexistentUpdate.code !== -1 || report.nonexistentUpdate.errorCode !== 'RECORD_NOT_FOUND') {
    failures.push('nonexistentUpdate did not return structured RECORD_NOT_FOUND')
  }
  if (!report.nonexistentRemove || report.nonexistentRemove.code !== -1 || report.nonexistentRemove.errorCode !== 'RECORD_NOT_FOUND') {
    failures.push('nonexistentRemove did not return structured RECORD_NOT_FOUND')
  }
  if (!report.futureAddRejected || report.futureAddRejected.rejected !== true) {
    failures.push('futureAddRejected did not reject future-date add')
  }
  if (!report.joinEmptyRejected || report.joinEmptyRejected.rejected !== true) {
    failures.push('joinEmptyRejected did not reject empty roomCode')
  }
  if (!report.login || report.login.hasValidOpenid !== true) {
    failures.push('login did not return a valid openid')
  }
  return { ok: failures.length === 0, failures }
}

async function callOne(mp, name, data, mode, useResolvedRoom = false) {
  return mp.evaluate(async (fnName, payload, inspectMode, attachRoom, forbiddenKeys) => {
    const req = { ...(payload || {}) }
    if (attachRoom) req.roomCode = globalThis.__cloudProbeRoomCode
    const t0 = Date.now()
    const raw = await wx.cloud.callFunction({ name: fnName, data: req })
    const ms = Date.now() - t0
    const res = raw && raw.result ? raw.result : null
    if (inspectMode === 'getMyRoom') {
      const room = res && res.room ? res.room : null
      const roomCode = room && typeof room.roomCode === 'string' ? room.roomCode : ''
      globalThis.__cloudProbeRoomCode = roomCode
      return {
        ms,
        code: res ? res.code : null,
        hasRoomCode: Boolean(roomCode),
        status: room ? room.status : null
      }
    }
    if (inspectMode === 'createRoomIdempotent') {
      const room = res && res.room ? res.room : null
      const returnedCode = room && typeof room.roomCode === 'string' ? room.roomCode : ''
      return {
        ms,
        code: res ? res.code : null,
        sameActiveRoom: Boolean(returnedCode && returnedCode === globalThis.__cloudProbeRoomCode),
        status: room ? room.status : null
      }
    }
    if (inspectMode === 'list') {
      const list = Array.isArray(res && res.data) ? res.data : null
      const responseKeys = res && typeof res === 'object' ? Object.keys(res).sort() : []
      const anyNoteKey = list ? list.some(item => item && Object.prototype.hasOwnProperty.call(item, 'note')) : null
      const leakedKeys = list
        ? [...new Set(list.flatMap(item => item && typeof item === 'object'
            ? forbiddenKeys.filter(k => Object.prototype.hasOwnProperty.call(item, k))
            : []))]
        : null
      const sampleKeys = list && list.length > 0 && list[0] && typeof list[0] === 'object'
        ? Object.keys(list[0]).sort()
        : []
      return {
        ms,
        code: res ? res.code : null,
        roomStatus: res ? res.roomStatus : null,
        responseKeys,
        hasArray: Array.isArray(list),
        hasRecords: Array.isArray(list) ? list.length > 0 : false,
        anyNoteKey,
        leakedKeys,
        sampleKeys
      }
    }
    if (inspectMode === 'notFound') {
      return { ms, code: res ? res.code : null, errorCode: res ? res.errorCode : null }
    }
    if (inspectMode === 'rejected') {
      return { ms, code: res ? res.code : null, rejected: Boolean(res && res.code !== 0) }
    }
    if (inspectMode === 'login') {
      return { ms, hasValidOpenid: Boolean(res && typeof res.openid === 'string' && res.openid.length > 0) }
    }
    return { ms, code: res ? res.code : null }
  }, name, data, mode, useResolvedRoom, [...FORBIDDEN_RECORD_KEYS])
}

export async function runCloudLiveProbe({ ws = DEFAULT_WS, timeoutMs = 15000 } = {}) {
  const { mp, socket } = await connectBounded(ws, timeoutMs)
  try {
    const report = {}
    report.getMyRoom = await callOne(mp, 'getMyRoom', {}, 'getMyRoom')
    report.createRoom = await callOne(mp, 'createRoom', {}, 'createRoomIdempotent')
    report.periodsList = await callOne(mp, 'dataOp', { collection: 'periods', action: 'list', data: {}, id: '' }, 'list', true)
    report.memoriesList = await callOne(mp, 'dataOp', { collection: 'memories', action: 'list', data: {}, id: '' }, 'list', true)
    report.nonexistentUpdate = await callOne(mp, 'dataOp', {
      collection: 'memories',
      action: 'update',
      id: 'nonexistent-probe-id-live-check',
      data: { date: '2026-01-01', note: 'ignored-legacy-note' }
    }, 'notFound', true)
    report.nonexistentRemove = await callOne(mp, 'dataOp', {
      collection: 'periods',
      action: 'remove',
      id: 'nonexistent-probe-id-live-check',
      data: {}
    }, 'notFound', true)
    report.futureAddRejected = await callOne(mp, 'dataOp', {
      collection: 'memories',
      action: 'add',
      id: '',
      data: { date: '2035-12-31', note: 'ignored-legacy-note' }
    }, 'rejected', true)
    report.joinEmptyRejected = await callOne(mp, 'joinRoom', { roomCode: '' }, 'rejected')
    report.login = await callOne(mp, 'login', {}, 'login')
    return { report, verdict: evaluateCloudProbeReport(report) }
  } finally {
    try { await mp.evaluate(() => { delete globalThis.__cloudProbeRoomCode }) } catch {}
    socket.terminate()
  }
}

async function main() {
  let options
  try {
    options = parseCloudProbeArgs(process.argv.slice(2))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 2
    return
  }
  const { report, verdict } = await runCloudLiveProbe(options)
  console.log(JSON.stringify({ ok: verdict.ok, failures: verdict.failures, report }, null, 2))
  if (!verdict.ok) process.exitCode = 1
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(error.message || error)
    process.exitCode = 1
  })
}
