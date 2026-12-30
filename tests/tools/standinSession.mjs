// Stand-in session orchestration, recovery/replay, process guards and CLI driver.

import { createRequire } from 'node:module'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import {
  DEFAULT_WS,
  HOME,
  PROJECT_ROOT,
  StandinAbort,
  StandinReset,
  appReady,
  appToday,
  bounded,
  callTopPage,
  captureWithRetry,
  clearEntryUrl,
  confirmCompiledBuild,
  connectBounded,
  isSocketOpen,
  log,
  missingWxMethods,
  persistCaptureEvidence,
  relaunchHome,
  resolveCropRect,
  sanitizeName,
  sleep,
  takeEntryUrl,
  until,
  viewportOffset,
  warn
} from './standinAutomator.mjs'
import {
  DEFAULT_OUT,
  DEFAULT_RECOVERY,
  FAKE_ROOM_CODE,
  ID_PREFIX,
  RESTORE_HINT,
  applyStorageEntries,
  assertStandinRestored,
  clearOrphanedStandinRoom,
  compareEntries,
  hashEntries,
  inspectStandin,
  installStandin,
  pidAlive,
  probeStub,
  proveAppPath,
  readRecovery,
  readStorageEntries,
  readStubLog,
  resolveScenario,
  restoreRealState,
  simulateLostStub,
  storagePlan,
  stubConfig,
  summarizeScenario,
  updateStandinScenario,
  writeRecovery
} from './standinStub.mjs'

const require = createRequire(import.meta.url)

const RECORD_TAB = 'pages/period/period'
const DEFAULT_READY = {
  [HOME]: data => data.loading === false && (data.hasLoadedHomeData === true || data.noRoom === true)
}

function describe(entry) {
  if (entry.kind === 'goto') return `goto ${entry.route}`
  if (entry.kind === 'screenshot') return `screenshot ${entry.name}`
  return `${entry.kind} ${entry.selector || entry.method || ''}`.trim()
}

// ---------------------------------------------------------------------------------------------
// Process guards: restore on signals and crashes. A hard kill cannot be caught; use --restore after it.

const ACTIVE = new Set()
let guardsInstalled = false
let emergencyStarted = false

function installProcessGuards() {
  if (guardsInstalled) return
  guardsInstalled = true
  const emergency = (code, why) => {
    if (emergencyStarted) return
    emergencyStarted = true
    console.error(`[standin] ${why}; restoring real storage and wx.cloud before exit`)
    Promise.allSettled([...ACTIVE].map(session => bounded(session.close(), 60000, 'emergency restore')))
      .then(results => {
        for (const r of results) {
          if (r.status === 'rejected') console.error(`[standin] restore failed: ${r.reason && r.reason.message}; run ${RESTORE_HINT}`)
        }
      })
      .finally(() => process.exit(code))
  }
  for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGBREAK', 149], ['SIGHUP', 129]]) {
    process.on(signal, () => emergency(code, signal))
  }
  const head = error => (error && error.stack ? error.stack.split('\n').slice(0, 4).join(' | ') : String(error))
  process.on('uncaughtException', error => emergency(1, `uncaught exception: ${head(error)}`))
  process.on('unhandledRejection', error => emergency(1, `unhandled rejection: ${head(error)}`))
  process.on('exit', () => {
    for (const session of ACTIVE) {
      if (session.snapshot && !session.restored) console.error(`[standin] exiting before restore; run: ${RESTORE_HINT}`)
    }
  })
}

// ---------------------------------------------------------------------------------------------

export class StandinSession {
  constructor(options = {}) {
    this.ws = options.ws || DEFAULT_WS
    this.projectRoot = path.resolve(options.projectRoot || PROJECT_ROOT)
    this.runtimeProof = typeof options.runtimeProof === 'string'
      ? JSON.parse(readFileSync(path.resolve(options.runtimeProof), 'utf8'))
      : options.runtimeProof || null
    this.outDir = path.resolve(options.outDir || DEFAULT_OUT)
    this.recoveryFile = options.recoveryFile || DEFAULT_RECOVERY
    // copied into every captures.jsonl record (e.g. { runId, head, ticket }) so runs can be told apart
    this.captureMeta = options.captureMeta || null
    this.token = randomUUID()
    this.journal = []
    this.mocks = new Map()
    this.resets = 0
    this.closed = false
    this.restored = false
    this.snapshot = null
  }

  // ---- public API -------------------------------------------------------------------------

  goto(route, options = {}) {
    const clean = String(route).replace(/^\//, '')
    return this.step({ kind: 'goto', route: clean, waitFor: options.waitFor, settle: options.settle ?? 1200, root: options.root || '.page' })
  }

  tapSelector(selector, options = {}) {
    return this.step({ kind: 'tap', selector, settle: options.settle ?? 900 })
  }

  tapText(selector, text, options = {}) {
    return this.step({ kind: 'tapText', selector, text, settle: options.settle ?? 900 })
  }

  setData(data, options = {}) {
    return this.step({ kind: 'setData', data, settle: options.settle ?? 500 })
  }

  callMethod(method, ...args) {
    return this.step({ kind: 'callMethod', method, args, settle: 600 })
  }

  // Opens the page an entry method of the current page navigates to (e.g. 'addMemory', or 'editMemory' with
  // { currentTarget: { dataset: { id } } }): the entry runs with wx.navigateTo recording the URL it builds, then
  // automator opens that URL on top of the current page, so the page gets the same query as a tap on the entry.
  // Under automator, a page opened by the app's own wx.navigateTo often cannot be popped (2026-11-14: navigateBack
  // reported ok and the stack stayed, 6/6), while automator-opened pages pop (5/5): save, delete and back return.
  openFrom(method, ...args) {
    return this.step({ kind: 'open', method, args, settle: 800, root: '.page' })
  }

  // After a save or delete navigates back: waits until the current route is `route`.
  async waitForRoute(route, ms = 8000) {
    const target = String(route).replace(/^\//, '').split('?')[0]
    await this.until(async () => (await this.currentPath()) === target, ms, `route ${target}`)
  }

  scrollTo(top, options = {}) {
    return this.step({ kind: 'scroll', top, settle: options.settle ?? 500 })
  }

  // Returns { file, route, viewport, image, crop, ... } and appends the same record to <outDir>/captures.jsonl.
  // options.crop: CSS selector or { x, y, width, height } in viewport CSS px; options.padding: CSS px around it.
  screenshot(name, options = {}) {
    return this.step({ kind: 'screenshot', name: sanitizeName(name), state: options.state || name, crop: options.crop || null, padding: options.padding || 0 })
  }

  // Mock a wx API in the app-service context (automator mockWxMethod); re-applied after a context reset,
  // restored by close().
  async mockWx(method, result, ...args) {
    await this.call(`mock ${method}`, mp => mp.mockWxMethod(method, result, ...args), 10000)
    this.mocks.set(method, { result, args })
  }

  // DevTools dispatches a mocked result by its errMsg: ':fail' runs fail/complete and rejects the promise
  // form. (A function mock gets a copy of the options without callbacks, so it cannot fail them itself.)
  mockWxFailure(method, errMsg = 'standin simulated failure') {
    return this.mockWx(method, { errMsg: `${method}:fail ${errMsg}` })
  }

  // Restores only methods this session mocked: automator's restoreWxMethod on any other method sets it to
  // undefined (2026-11-14: showModal and navigateTo vanished until the project was closed and reopened).
  async restoreWx(method) {
    if (!this.mocks.has(method)) return
    await this.call(`restore ${method}`, mp => mp.restoreWxMethod(method), 10000)
    this.mocks.delete(method)
  }

  // Change the scenario mid-run (e.g. { listFailure: 'periods' }); goto() afterwards to load it.
  async setScenario(patch) {
    await this.ensureStandin()
    this.scenario = resolveScenario(patch, this.today, this.scenario)
    const updated = await this.evaluate(updateStandinScenario, this.token, stubConfig(this.scenario), patch.records !== undefined)
    if (!updated) await this.recover(false)
    await this.evaluate(applyStorageEntries, storagePlan(this.scenario))
  }

  // Current page data, read only after the same checks as a capture (stand-in data only).
  async pageData(dataPath) {
    await this.ensureStandin()
    await this.guardCapture()
    const page = await this.page()
    return this.call('page data', () => page.data(dataPath), 10000)
  }

  async stubLog() {
    await this.ensureStandin()
    return this.evaluate(readStubLog, this.token)
  }

  // Test aid: invalidate the harness's view of the install (the stand-in keeps blocking the cloud) so the
  // next step exercises detect -> re-install -> replay -> retry, as after a DevTools recompile.
  async simulateReset() {
    return this.evaluate(simulateLostStub, this.token)
  }

  // ---- lifecycle --------------------------------------------------------------------------

  async open(scenarioInput) {
    installProcessGuards()
    await recoverStaleRun({ ws: this.ws, recoveryFile: this.recoveryFile })
    await this.connect()
    await this.waitAppReady()
    const status = await this.evaluate(inspectStandin, this.token, false)
    if (status.foreign && status.foreignPid !== process.pid && pidAlive(status.foreignPid)) {
      throw new StandinAbort(`another stand-in session (pid ${status.foreignPid}) owns this simulator`)
    }
    if (status.foreign) warn('replacing a stale stand-in stub left by an earlier run (its saved real wx.cloud is kept)')
    const entries = await this.evaluate(readStorageEntries)
    const roomEntry = entries.find(e => e.k === 'roomCode')
    const realRoomCode = roomEntry && roomEntry.t === 'json' ? String(roomEntry.v || '').trim().toUpperCase() : ''
    if (realRoomCode === FAKE_ROOM_CODE) {
      throw new StandinAbort('storage already holds the stand-in room code, so it is not the real state; run --restore or re-open the project first')
    }
    this.salt = randomBytes(16).toString('hex')
    this.snapshot = entries
    this.snapshotHash = hashEntries(entries, this.salt)
    this.realRoomCode = realRoomCode
    writeRecovery(this.recoveryFile, { active: true, pid: process.pid, startedAt: new Date().toISOString(), ws: this.ws, salt: this.salt, hash: this.snapshotHash, entries })
    ACTIVE.add(this)
    this.today = await this.evaluate(appToday)
    this.scenario = resolveScenario(scenarioInput, this.today)
    await this.installStub()
    log(`stub installed and proven (app path: ${this.lastProof.join(', ')}); storage snapshot ${entries.length} key(s) salted-sha256:${this.snapshotHash.slice(0, 12)}`)
  }

  // Restores mocks, storage and wx.cloud, verifies storage against the snapshot hash, reLaunches the homepage.
  close() {
    if (!this.closing) this.closing = this.doClose().then(assertStandinRestored).finally(() => {
      try { if (this.mp) this.mp.disconnect() } catch {}
    })
    return this.closing
  }

  async doClose() {
    this.closed = true
    const report = { keys: [], beforeSha256: this.snapshotHash || null, afterSha256: null, storageMatches: false, cloud: null, realAccessor: null, relaunched: false, stubGone: null, wxMethodsMissing: null, resetsRecovered: this.resets }
    if (!this.snapshot) { ACTIVE.delete(this); return report }
    if (!this.isConnected()) await this.reconnect()
    await this.waitAppReady().catch(() => {})
    for (const method of [...this.mocks.keys()]) {
      try { await this.restoreWx(method) } catch (error) { warn(`restoreWxMethod ${method} failed: ${error.message}`) }
    }
    report.mocksRemaining = this.mocks.size
    const status = await this.evaluate(inspectStandin, this.token, false)
    const removeStub = status.installed || !status.foreign || status.foreignPid === process.pid || !pidAlive(status.foreignPid)
    let result = await this.evaluate(restoreRealState, this.snapshot, removeStub)
    let after = await this.evaluate(readStorageEntries)
    if (hashEntries(after, this.salt) !== this.snapshotHash) {
      warn('storage differs after restore; restoring once more')
      // The first restore may already have removed the stub. Keep its accessor check in that case.
      const retry = await this.evaluate(restoreRealState, this.snapshot, removeStub)
      if (retry.cloud !== 'no-stub-present') result = retry
      after = await this.evaluate(readStorageEntries)
    }
    report.afterSha256 = hashEntries(after, this.salt)
    report.storageMatches = report.afterSha256 === this.snapshotHash
    report.keys = compareEntries(this.snapshot, after)
    report.cloud = result.cloud
    report.realAccessor = result.realAccessor
    if (!report.storageMatches) {
      throw new Error(`storage restore not verified (recovery file kept: ${this.recoveryFile}); run --restore`)
    }
    writeRecovery(this.recoveryFile, { active: false, restoredAt: new Date().toISOString() })
    this.restored = true
    ACTIVE.delete(this)
    try {
      await this.performGoto({ route: HOME, settle: 800, root: '.page', waitFor: null, skipReady: true })
      report.relaunched = true
    } catch (error) {
      warn(`reLaunch ${HOME} after restore failed: ${error.message}`)
    }
    const final = await this.evaluate(inspectStandin, this.token, false)
    report.stubGone = !final.installed && !final.foreign
    try {
      report.wxMethodsMissing = await this.evaluate(missingWxMethods, ['showModal', 'showToast', 'navigateTo', 'navigateBack', 'switchTab', 'reLaunch'])
      if (report.wxMethodsMissing.length) warn(`wx.${report.wxMethodsMissing.join(', wx.')} missing after restore; close and reopen the project with npm run devtools:cli`)
    } catch (error) {
      warn(`wx method check after restore failed: ${error.message}`)
    }
    return report
  }

  // ---- internals --------------------------------------------------------------------------

  isConnected() {
    return isSocketOpen(this.socket)
  }

  async connect() {
    const { mp, socket } = await connectBounded(this.ws)
    this.mp = mp
    this.socket = socket
  }

  async reconnect() {
    try { if (this.mp) this.mp.disconnect() } catch {}
    warn('automator connection lost; reconnecting')
    await this.connect()
  }

  call(label, fn, ms) {
    return bounded(fn(this.mp), ms, label)
  }

  evaluate(fn, ...args) {
    return this.call(`evaluate ${fn.name}`, mp => mp.evaluate(fn, ...args), 15000)
  }

  until(predicate, ms, label) {
    return until(predicate, ms, label)
  }

  async waitAppReady() {
    await this.until(() => this.evaluate(appReady), 30000, 'app service ready')
  }

  async page() {
    return this.call('currentPage', mp => mp.currentPage(), 10000)
  }

  async currentPath() {
    const page = await this.page()
    return page ? page.path : ''
  }

  async installStub() {
    const result = await this.evaluate(installStandin, { token: this.token, ctxId: randomUUID(), pid: process.pid, scenario: stubConfig(this.scenario) })
    if (!result || !result.ok) throw new StandinAbort(`stub install failed: ${(result && result.reason) || 'accessor not replaced'}`)
    await this.evaluate(applyStorageEntries, storagePlan(this.scenario))
    for (const [method, mock] of this.mocks) await this.call(`mock ${method}`, mp => mp.mockWxMethod(method, mock.result, ...mock.args), 10000)
    await this.proveInterception()
  }

  async proveInterception() {
    const probe = await this.evaluate(probeStub, this.token)
    if (!probe.installed || probe.marker !== this.token) throw new StandinAbort('stub not in place (probe marker missing); no capture will run')
    const sc = this.scenario
    const failures = stubConfig(sc).failures
    const collection = failures['dataOp:list:periods'] && !failures['dataOp:list:memories'] ? 'memories' : 'periods'
    const app = await this.evaluate(proveAppPath, this.token, { collection, fakeRoomCode: FAKE_ROOM_CODE })
    const problems = []
    if (!app || app.reason) problems.push(app ? app.reason : 'no result')
    else {
      if (!app.calls.includes('getMyRoom')) problems.push('room session call did not reach the stub')
      if (sc.room !== 'none' && !app.calls.includes(`dataOp:list:${collection}`)) problems.push(`list ${collection} did not reach the stub`)
      if (sc.room !== 'none' && !failures.getMyRoom && !app.roomIsFake) problems.push('room session did not resolve the stand-in room')
      if (app.listKind === 'success' && !(app.listIdsStandin && app.listCount === sc.records[collection].length)) problems.push('list returned non-stand-in records')
    }
    if (problems.length) throw new StandinAbort(`app path not intercepted: ${problems.join('; ')}`)
    this.lastProof = app.calls
  }

  async ensureStandin() {
    if (this.closed) throw new Error('stand-in session is closed')
    let status
    try {
      status = await this.evaluate(inspectStandin, this.token, false)
    } catch (error) {
      await this.recover(true)
      return
    }
    if (!status.installed) await this.recover(true)
  }

  // Lost connection or reset context: reconnect, wait for the app, re-install + re-prove the stub (fresh
  // stand-in store, scenario storage, mocks), then replay navigation/interaction since the last goto.
  async recover(replay) {
    if (!this.isConnected()) await this.reconnect()
    await this.waitAppReady()
    const status = await this.evaluate(inspectStandin, this.token, false)
    if (!status.installed) {
      if (status.foreign && status.foreignPid !== process.pid && pidAlive(status.foreignPid)) {
        throw new StandinAbort(`another stand-in session (pid ${status.foreignPid}) took over the simulator`)
      }
      this.resets += 1
      warn(`stand-in stub missing (context reset #${this.resets}); re-installing before continuing`)
      await this.installStub()
    }
    if (replay) for (const entry of this.journal) await this.perform(entry)
  }

  async step(entry) {
    await this.ensureStandin()
    try {
      const out = await this.perform(entry)
      this.remember(entry)
      return out
    } catch (error) {
      if (error instanceof StandinAbort || this.closed) throw error
      warn(`${describe(entry)} failed (${error.message}); checking the context and retrying once`)
      await this.recover(entry.kind !== 'goto')
      const out = await this.perform(entry)
      this.remember(entry)
      return out
    }
  }

  remember(entry) {
    if (entry.kind === 'goto') this.journal = [entry]
    else if (entry.kind !== 'screenshot') this.journal.push(entry)
  }

  async perform(entry) {
    switch (entry.kind) {
      case 'goto': return this.performGoto(entry)
      case 'open': return this.performOpen(entry)
      case 'tap': {
        const page = await this.page()
        const element = await this.call(`find ${entry.selector}`, () => page.$(entry.selector), 10000)
        if (!element) throw new Error(`element not found: ${entry.selector}`)
        await this.call(`tap ${entry.selector}`, () => element.tap(), 10000)
        await sleep(entry.settle)
        return undefined
      }
      case 'tapText': {
        const page = await this.page()
        const candidates = await this.call(`find ${entry.selector}`, () => page.$$(entry.selector), 10000)
        for (const element of candidates) {
          const text = await this.call('element text', () => element.text(), 10000)
          if (text && text.includes(entry.text)) {
            await this.call(`tap ${entry.text}`, () => element.tap(), 10000)
            await sleep(entry.settle)
            return undefined
          }
        }
        throw new Error(`"${entry.text}" not found among ${candidates.length} ${entry.selector} elements`)
      }
      case 'setData': {
        const page = await this.page()
        await this.call('setData', () => page.setData(entry.data), 10000)
        await sleep(entry.settle)
        return undefined
      }
      case 'callMethod': {
        const result = await this.callOnTopPage(entry.method, entry.args)
        await sleep(entry.settle)
        return result
      }
      case 'scroll':
        await this.call('pageScrollTo', mp => mp.pageScrollTo(entry.top), 10000)
        await sleep(entry.settle)
        return undefined
      case 'screenshot': return this.performScreenshot(entry)
      default: throw new Error(`unknown step ${entry.kind}`)
    }
  }

  async navigate(url) {
    const target = url.replace(/^\//, '').split('?')[0]
    await this.call(`reLaunch ${target}`, mp => mp.callWxMethod('reLaunch', { url }), 20000)
    await this.until(async () => (await this.currentPath()) === target, 15000, `route ${target}`)
  }

  // DevTools can carry the previous page's scroll into native canvas pixels on reLaunch,
  // even when the new viewport reports 0. Reset only the outgoing stand-in page, never a capture.
  async resetOutgoingScroll() {
    const offset = () => this.evaluate(viewportOffset)
    const top = await offset()
    if (!Number.isFinite(top)) throw new StandinAbort('Missing viewport scroll offset before reLaunch')
    if (top === 0) return
    await this.call('reset outgoing scroll', mp => mp.callWxMethod('pageScrollTo', { scrollTop: 0, duration: 0 }), 10000)
    await this.until(async () => (await offset()) === 0, 3000, 'outgoing viewport at top')
  }

  // Always lands on a fresh page instance: reLaunching to the current route does not return in automator,
  // so detour through another tab page first.
  async performGoto({ route, waitFor, settle, root, skipReady }) {
    const target = route.split('?')[0]
    if (this.journal.length && !this.closed) await this.resetOutgoingScroll()
    if ((await this.currentPath()) === target) {
      await this.navigate(target === 'pages/settings/settings' ? `/${HOME}` : '/pages/settings/settings')
      await sleep(600)
    }
    await this.navigate(`/${route}`)
    if (!skipReady) {
      await this.waitRendered(target, root)
      const ready = waitFor || DEFAULT_READY[target]
      if (ready) {
        await this.until(async () => {
          const page = await this.page()
          const data = await this.call('page data', () => page.data(), 10000)
          return typeof ready === 'function' ? ready(data) : Object.entries(ready).every(([k, v]) => data[k] === v)
        }, 12000, `${target} ready`)
      }
    }
    await sleep(settle)
    return target
  }

  // A missing method or a rejected promise stops the run without the one-step retry: calling again could
  // repeat a save or delete that already reached the stand-in.
  async callOnTopPage(method, args) {
    const out = await this.evaluate(callTopPage, method, args)
    if (!out.called) throw new StandinAbort(`page ${out.route || '(none)'} has no method ${method}`)
    if (out.error) throw new StandinAbort(`${method} rejected: ${out.error}`)
    if (out.pending) warn(`${method} still pending after 10 s; continuing`)
    return out.value
  }

  async waitRendered(target, root) {
    await this.until(async () => {
      const page = await this.page()
      if (!page || page.path !== target) return false
      const element = await this.call('page root', () => page.$(root), 5000)
      if (!element) return false
      const size = await this.call('page root size', () => element.size(), 5000)
      return Number(size.width) > 0 && Number(size.height) > 0
    }, 10000, `${root} rendered`)
  }

  async performOpen({ method, args, settle, root }) {
    if (this.mocks.has('navigateTo')) throw new Error('openFrom needs wx.navigateTo unmocked; restoreWx("navigateTo") first')
    await this.evaluate(clearEntryUrl)
    await this.mockWx('navigateTo', function (options) {
      getApp().__standinEntryUrl = (options && options.url) || ''
      return { errMsg: 'navigateTo:ok' }
    })
    let url = null
    try {
      await this.callOnTopPage(method, args)
      await this.until(async () => Boolean(url = await this.evaluate(takeEntryUrl)), 3000, `${method} calling wx.navigateTo`)
    } finally {
      await this.restoreWx('navigateTo')
    }
    const target = url.replace(/^\//, '').split('?')[0]
    await this.call(`navigateTo ${target}`, mp => mp.navigateTo(`/${url.replace(/^\//, '')}`), 20000)
    await this.waitRendered(target, root)
    await sleep(settle)
    return target
  }

  async guardCapture() {
    if (!this.journal.length) throw new StandinAbort('call goto() first: the page on screen was loaded before the stub and may hold real data')
    const s = await this.evaluate(inspectStandin, this.token, true)
    if (!s.installed) throw new StandinReset('stand-in stub not installed at capture time')
    const foreign = s.ids.filter(id => !id.startsWith(ID_PREFIX))
    if (foreign.length) throw new StandinAbort(`${foreign.length} non-stand-in record id(s) in page data; capture refused (goto a page after opening the stand-in first)`)
    if (this.realRoomCode && s.codes.includes(this.realRoomCode)) throw new StandinAbort('the real room code is present in page data; capture refused')
    if (s.truncated) throw new StandinAbort('page data scan truncated before every node was checked; capture refused')
    return s
  }

  cropRect(crop, padding) {
    return resolveCropRect({
      crop,
      padding,
      evaluate: (fn, ...args) => this.evaluate(fn, ...args),
      page: () => this.page(),
      call: (label, fn, ms) => this.call(label, fn, ms)
    })
  }

  capture() {
    return captureWithRetry((label, fn, ms) => this.call(label, fn, ms))
  }

  confirmLoadedBuild() {
    return confirmCompiledBuild({
      evaluate: (fn, ...args) => this.evaluate(fn, ...args),
      projectRoot: this.projectRoot,
      runtimeProof: this.runtimeProof
    })
  }

  async performScreenshot({ name, state, crop, padding }) {
    const pre = await this.guardCapture()
    await this.confirmLoadedBuild()
    const info = await this.call('systemInfo', mp => mp.systemInfo(), 10000)
    if (!(info.windowWidth > 0 && info.windowHeight > 0)) throw new Error('missing actual viewport dimensions')
    const rect = crop ? await this.cropRect(crop, padding) : null
    const base64 = await this.capture()
    const post = await this.guardCapture()
    if (!post.installed || post.ctxId !== pre.ctxId || post.route !== pre.route) {
      throw new StandinReset('context changed during capture; image discarded')
    }
    const runtime = await this.confirmLoadedBuild()
    const page = await this.page()
    const pageData = await this.call('page data', () => page.data(), 10000)
    return persistCaptureEvidence({
      outDir: this.outDir,
      name,
      base64,
      info,
      rect,
      projectRoot: this.projectRoot,
      route: pre.route,
      state,
      density: pageData && pageData.calendarDensity ? pageData.calendarDensity : (pre.route === HOME ? this.scenario.density : null),
      runtime,
      wsEndpoint: this.ws,
      captureMeta: this.captureMeta,
      scenarioSummary: summarizeScenario(this.scenario),
      standinMeta: {
        verifiedBeforeAndAfter: true,
        recordIds: pre.ids.length,
        stubCalls: pre.seq,
        resetsRecovered: this.resets,
        privacy: {
          nonStandinRecordIds: 0,
          realRoomCodePresent: false,
          pageDataTruncated: Boolean(pre.truncated || post.truncated)
        }
      }
    })
  }
}

export async function openStandin(options = {}) {
  const session = new StandinSession(options)
  try {
    await session.open(options.scenario || {})
    return session
  } catch (error) {
    if (session.snapshot) {
      try { await session.close() } catch (closeError) { warn(`restore after failed open: ${closeError.message}`) }
    } else {
      ACTIVE.delete(session)
      try { if (session.mp) session.mp.disconnect() } catch {}
    }
    throw error
  }
}

// Runs fn(session) and always restores. Resolves { result, report }; a failure from fn is rethrown after
// the restore with error.restoreReport attached.
export async function withStandin(options, fn) {
  const session = await openStandin(options)
  let result
  let failure = null
  try { result = await fn(session) } catch (error) { failure = error }
  let report
  try { report = await session.close() } catch (closeError) {
    if (failure) closeError.cause = failure
    throw closeError
  }
  if (failure) { failure.restoreReport = report; throw failure }
  return { result, report }
}

// Puts back the storage snapshot of a run that died before close() (hard kill, closed DevTools) and
// removes its stub. Refuses while the owning process is still alive.
export async function recoverStaleRun({ ws = DEFAULT_WS, recoveryFile = DEFAULT_RECOVERY, allowSyntheticFallback = false, connect = connectBounded } = {}) {
  const saved = readRecovery(recoveryFile)
  if (!saved || !saved.active) {
    if (!allowSyntheticFallback) return { recovered: false }
    const { mp } = await connect(ws)
    try {
      const outcome = await bounded(mp.evaluate(clearOrphanedStandinRoom, FAKE_ROOM_CODE), 15000, 'clear orphaned stand-in')
      if (!outcome || (!outcome.hadSyntheticRoom && outcome.cloud === 'no-stub-present')) return { recovered: false }
      let relaunched = false
      try { await relaunchHome(mp, HOME); relaunched = true } catch (error) { warn(`reLaunch ${HOME} after synthetic clear failed: ${error.message}`) }
      return { recovered: true, mode: 'orphaned-standin-cleared', cloud: outcome.cloud, relaunched }
    } finally {
      mp.disconnect()
    }
  }
  if (saved.pid !== process.pid && pidAlive(saved.pid)) {
    throw new StandinAbort(`stand-in run pid ${saved.pid} is still active (${recoveryFile})`)
  }
  warn(`run pid ${saved.pid} (started ${saved.startedAt}) did not restore; restoring its storage snapshot now`)
  const { mp } = await connect(ws)
  try {
    const result = await bounded(mp.evaluate(restoreRealState, saved.entries, true), 15000, 'restore')
    const after = await bounded(mp.evaluate(readStorageEntries), 15000, 'read storage')
    if (hashEntries(after, saved.salt || '') !== saved.hash) throw new Error('recovered storage does not match the saved snapshot hash')
    writeRecovery(recoveryFile, { active: false, restoredAt: new Date().toISOString() })
    log(`recovered storage salted-sha256:${saved.hash.slice(0, 12)} (verified); wx.cloud ${result.cloud}`)
    let relaunched = false
    try { await relaunchHome(mp, HOME); relaunched = true } catch (error) { warn(`reLaunch ${HOME} after recovery failed: ${error.message}`) }
    return { recovered: true, cloud: result.cloud, relaunched }
  } finally {
    mp.disconnect()
  }
}

// ---------------------------------------------------------------------------------------------
// CLI

function homeMarks(data) {
  const pick = flag => (data.days || []).filter(day => day && !day.isEmpty && day[flag]).map(day => day.date)
  return { period: pick('isPeriod'), memory: pick('isMemory'), predict: pick('isPredict'), today: pick('isToday') }
}

function expectedMarks(session, periods, memories) {
  const { buildHomeCalendarState } = require(path.join(PROJECT_ROOT, 'utils', 'homeCalendarState.js'))
  const [year, month] = session.today.split('-').map(Number)
  return homeMarks(buildHomeCalendarState({ year, month: month - 1, periods, memories, today: session.today }))
}

// Record-tab edit page opened through its entry: saving adds one pure date-dot record and deleting removes it
// through the in-app confirmation sheet, returning to the record tab each time.
export async function editRoundTrip(h) {
  await h.goto(RECORD_TAB, { waitFor: d => d.hasLoaded === true && d.memoryHasLoaded === true })
  await h.callMethod('selectSegment', { currentTarget: { dataset: { segment: 'memory' } } })
  await h.until(async () => (await h.pageData()).segment === 'memory', 3000, 'memory segment active')
  const since = Math.max(0, ...(await h.stubLog()).map(e => e.seq))
  await h.openFrom('addMemory')
  await h.callMethod('save')
  await h.waitForRoute(RECORD_TAB)
  const newId = (JSON.stringify(await h.pageData()).match(/standin-memories-new-\d+/) || [null])[0]
  if (newId) {
    await h.openFrom('editMemory', { currentTarget: { dataset: { id: newId } } })
    await h.tapSelector('.delete-zone .btn-danger', { settle: 0 })
    await h.until(async () => (await h.pageData()).confirmationPhase === 'open', 3000, 'delete confirmation open')
    await h.tapSelector('.confirmation-panel .btn-danger', { settle: 0 })
    await h.waitForRoute(RECORD_TAB)
  }
  const stillListed = newId ? JSON.stringify(await h.pageData()).includes(newId) : null
  const writes = (await h.stubLog()).filter(e => e.seq > since && e.name === 'dataOp' && e.action !== 'list')
  const count = action => writes.filter(e => e.action === action && e.collection === 'memories' && e.outcome === 'ok').length
  return { newId, stillListed, adds: count('add'), removes: count('remove'), otherWrites: writes.length - count('add') - count('remove') }
}

export function parseStandinCliArgs(argv) {
  const args = {}
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i].replace(/^--/, '')
    const next = argv[i + 1]
    if (next && !next.startsWith('--')) { args[key] = next; i++ } else args[key] = true
  }
  return args
}

async function demo(args) {
  const outDir = args.out ? path.resolve(args.out) : DEFAULT_OUT
  mkdirSync(outDir, { recursive: true })
  writeFileSync(path.join(outDir, 'captures.jsonl'), '') // the demo regenerates its evidence set each run
  const { result: first, report: firstReport } = await withStandin({ ws: args.ws, outDir, runtimeProof: args['runtime-proof'] || null }, async h => {
    const records = h.scenario.records
    await h.goto(HOME)
    const full = await h.screenshot('home-standin')
    const calendar = await h.screenshot('home-standin-calendar', { crop: '.calendar-swipe' })
    const okMarks = homeMarks(await h.pageData())
    const okExpected = expectedMarks(h, records.periods, records.memories)
    if (args['simulate-reset']) {
      await h.simulateReset()
      log('simulated a lost stub; the next step must detect it, re-install and replay')
    }
    const roundTrip = await editRoundTrip(h)
    const stub = await h.stubLog()
    return { full, calendar, okMarks, okExpected, roundTrip, stub }
  })
  // Fresh stand-in session so roomRecordsSync starts cold on ABC123 (no cached periods from the first pass).
  const { result: second, report } = await withStandin({ ws: args.ws, outDir, runtimeProof: args['runtime-proof'] || null, scenario: { listFailure: 'periods' } }, async h => {
    const records = h.scenario.records
    await h.goto(HOME, { waitFor: d => d.loading === false && d.syncStatusPhase === 'open' })
    const failed = await h.screenshot('home-periods-list-failed')
    const failData = await h.pageData()
    const failMarks = homeMarks(failData)
    const failExpected = expectedMarks(h, [], records.memories)
    const stub = await h.stubLog()
    return { failed, failMarks, failExpected, syncText: failData.syncStatusText, stub }
  })
  const result = { ...first, ...second, stub: [...first.stub, ...second.stub] }
  report.resetsRecovered += firstReport.resetsRecovered
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
  console.log('\n=== demo summary ===')
  for (const shot of [result.full, result.calendar, result.failed]) {
    console.log(`${path.relative(PROJECT_ROOT, shot.file)}  route=${shot.route} viewport=${shot.viewport.width}x${shot.viewport.height} image=${shot.image.width}x${shot.image.height}${shot.crop ? ` crop=${shot.crop.selector} css(${shot.crop.cssRect.x},${shot.crop.cssRect.y},${shot.crop.cssRect.width}x${shot.crop.cssRect.height})` : ''} recordIds=${shot.standin.recordIds} resets=${shot.standin.resetsRecovered}`)
  }
  console.log(`stand-in marks (rendered): ${JSON.stringify(result.okMarks)}`)
  console.log(`rendered == derived from stand-in records only: ${same(result.okMarks, result.okExpected)}`)
  const trip = result.roundTrip
  const tripOk = Boolean(trip.newId) && trip.stillListed === false && trip.adds === 1 && trip.removes === 1 && trip.otherWrites === 0
  console.log(`edit page via openFrom: add=${trip.adds} remove=${trip.removes} other writes=${trip.otherWrites}; new row listed after save=${Boolean(trip.newId)}, gone after delete=${trip.stillListed === false}`)
  console.log(`periods-failed marks (rendered): ${JSON.stringify(result.failMarks)}; == memories-only derivation: ${same(result.failMarks, result.failExpected)}; sync pill: ${result.syncText}`)
  const calls = result.stub.reduce((acc, e) => { const key = [e.name, e.action, e.collection].filter(Boolean).join(':') + `=${e.outcome}`; acc[key] = (acc[key] || 0) + 1; return acc }, {})
  console.log(`stub answered: ${JSON.stringify(calls)}`)
  console.log(`storage keys: ${report.keys.map(k => `${k.key}:${k.same ? 'same' : 'DIFFERENT'}`).join(', ')}`)
  console.log(`storage salted-sha256 before ${report.beforeSha256.slice(0, 16)}… after ${report.afterSha256.slice(0, 16)}… match=${report.storageMatches}`)
  const wxIntact = Array.isArray(report.wxMethodsMissing) && report.wxMethodsMissing.length === 0
  console.log(`wx.cloud ${report.cloud}, real accessor back=${report.realAccessor}, stub gone=${report.stubGone}, wx methods intact=${wxIntact}, reLaunched ${HOME}=${report.relaunched}, resets recovered=${report.resetsRecovered}`)
  if (!tripOk || !same(result.okMarks, result.okExpected) || !same(result.failMarks, result.failExpected)) process.exitCode = 1
}

export async function runStandinCli(argv = process.argv.slice(2)) {
  const args = parseStandinCliArgs(argv)
  if (args.restore) {
    const outcome = await recoverStaleRun({ ws: args.ws, allowSyntheticFallback: true })
    log(outcome.recovered ? `restore done (${outcome.mode || 'snapshot'}); reLaunched ${HOME}=${outcome.relaunched}` : 'no active recovery snapshot or orphaned stand-in room; nothing to restore')
    return
  }
  if (args.demo) return demo(args)
  console.log('Usage: npm run devtools:standin -- --demo [--simulate-reset] [--runtime-proof <file>] [--out <dir>] [--ws <url>] | --restore [--ws <url>]')
}
