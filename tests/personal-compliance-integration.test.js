const assert = require('node:assert/strict')
const path = require('node:path')
const test = require('node:test')

const { createDataOpHandler } = require('../cloudfunctions/dataOp/dataOpHandler')
const { createRoomRecords } = require('../cloudfunctions/dataOp/roomRecords')
const { buildDraftKey } = require('../utils/recordDraft')
const roomAccessOutcome = require('../utils/roomAccessOutcome')
const { createCloudDatabase } = require('./helpers/cloudDatabase')
const { createMiniProgram } = require('./helpers/miniProgram')
const { loadPackagedFiles } = require('./helpers/packageFiles')
const { scanPersonalCompliance, formatComplianceViolations } = require('./helpers/personalCompliance')
const { changeEditorDate } = require('./helpers/recordPages')
const { tapExport } = require('./helpers/settingsExport')
const { readRaw, readSource } = require('./sourceFiles')
const { renderWxmlAttribute, wxmlOpeningTags } = require('./wxmlTemplate')

const repoRoot = path.resolve(__dirname, '..')
const ROOM_CODE = 'SYNC06'
const DEVICE_A = 'device-a'
const DEVICE_B = 'device-b'
const TODAY = '2026-06-22'
const NBSP = '\u00a0'
const WJ = '\u2060'

const LEGACY_PERIOD_NOTE_MAY = '云端历史五月经期私密备注-禁止泄露'
const LEGACY_PERIOD_NOTE_JUN = '云端历史六月经期私密备注-禁止泄露'
const LEGACY_PERIOD_NOTE_ONGOING = '云端历史进行中经期备注-更新不得覆写'
const LEGACY_MEMORY_NOTE_D1 = '云端历史单条欢乐时光正文-禁止泄露'
const LEGACY_MEMORY_NOTE_D2 = '云端历史双条欢乐时光正文-禁止泄露'
const LEGACY_MEMORY_NOTE_MAY = '云端历史五月旧记录摘录-收起卡头禁止出现'

const bindWxml = readSource('pages/bind/bind.wxml')
const indexWxml = readSource('pages/index/index.wxml')
const periodTabWxml = readSource('pages/period/period.wxml')
const periodEditWxml = readSource('pages/period/edit/edit.wxml')
const memoryEditWxml = readSource('pages/memory/edit/edit.wxml')
const settingsWxml = readSource('pages/settings/settings.wxml')
const indexTags = wxmlOpeningTags(indexWxml)

const FORBIDDEN_DISPLAY_PATTERNS = [
  /云端历史/,
  /禁止泄露/,
  /禁止出现/,
  /更新不得覆写/,
  /旧服务端遗留/,
  /我记的/,
  /TA\s*记的/,
  /未写正文/,
  /共同点滴/,
  /已与\s*TA\s*共享/,
  /发给\s*TA/,
  /TA\s*还没加入/,
  /TA\s*已加入/,
  /两个人的专属空间/,
  /再发邀请/,
  /分享没有完成/,
  /重试分享/
]

function assertNoComplianceLeak(payload, label) {
  const serialized = typeof payload === 'string' ? payload : JSON.stringify(payload)
  for (const pattern of FORBIDDEN_DISPLAY_PATTERNS) {
    assert.doesNotMatch(serialized, pattern, `${label} must not leak ${pattern}`)
  }
}

/**
 * Single cohesive synthetic dual-device sync-space fixture shared across all 24 User Stories of #364:
 * - Room SYNC06 (creator device-a, second device device-b)
 * - Periods carrying legacy cloud `note` fields and mixed `createdBy`:
 *   - 2026-05-04..2026-05-08 (known-end, normal, tired)
 *   - 2026-06-01..2026-06-05 (known-end, heavy, cramps)
 *   - 2026-06-20 (ongoing, light, mood)
 * - Memories carrying legacy cloud `note` fields and single-day counts 1 / 2 / 9 / 10:
 *   - 2026-06-03: 1 entry (coexists with period band)
 *   - 2026-06-10: 1 entry (sole record for quick-delete auto-close)
 *   - 2026-06-12: 2 entries (reverse _id vs createdAt order + whitespace note)
 *   - 2026-06-18: 9 entries (♥9)
 *   - 2026-06-19: 10 entries (♥9+ on Dragon Boat Festival)
 *   - 2026-05-15: 1 entry (older collapsed month: must omit excerpt)
 *   - 2026-04-18: 1 entry
 */
function createPersonalComplianceFixture({ roomStatus = 'paired', includeOngoing = false } = {}) {
  const room = {
    _id: 'room-sync06',
    roomCode: ROOM_CODE,
    createdBy: DEVICE_A,
    partnerOpenid: roomStatus === 'paired' ? DEVICE_B : '',
    status: roomStatus
  }
  const periods = [
    {
      _id: 'p-may',
      roomCode: ROOM_CODE,
      createdBy: DEVICE_A,
      createdAt: '2026-05-04T09:00:00.000Z',
      startDate: '2026-05-04',
      endDate: '2026-05-08',
      status: 'known-end',
      duration: 5,
      flow: 'normal',
      symptoms: ['tired'],
      note: LEGACY_PERIOD_NOTE_MAY
    },
    {
      _id: 'p-jun',
      roomCode: ROOM_CODE,
      createdBy: DEVICE_B,
      createdAt: '2026-06-01T08:00:00.000Z',
      startDate: '2026-06-01',
      endDate: '2026-06-05',
      status: 'known-end',
      duration: 5,
      flow: 'heavy',
      symptoms: ['cramps'],
      note: LEGACY_PERIOD_NOTE_JUN
    },
    ...(includeOngoing
      ? [{
          _id: 'p-ongoing',
          roomCode: ROOM_CODE,
          createdBy: DEVICE_B,
          createdAt: '2026-06-20T08:00:00.000Z',
          startDate: '2026-06-20',
          endDate: '',
          status: 'ongoing',
          duration: 0,
          flow: 'light',
          symptoms: ['mood'],
          note: LEGACY_PERIOD_NOTE_ONGOING
        }]
      : [])
  ]

  const nineDayDocs = Array.from({ length: 9 }, (_, i) => ({
    _id: `m-d9-${String(9 - i).padStart(2, '0')}`,
    roomCode: ROOM_CODE,
    createdBy: i % 2 === 0 ? DEVICE_A : DEVICE_B,
    createdAt: new Date(Date.UTC(2026, 5, 18, 8, i * 10, 0)).toISOString(),
    date: '2026-06-18',
    note: i === 0 ? '云端历史九条记录备注-禁止泄露' : ''
  }))

  const tenDayDocs = Array.from({ length: 10 }, (_, i) => ({
    _id: `m-d10-${String(10 - i).padStart(2, '0')}`,
    roomCode: ROOM_CODE,
    createdBy: i % 2 === 0 ? DEVICE_B : DEVICE_A,
    createdAt: new Date(Date.UTC(2026, 5, 19, 9, i * 10, 0)).toISOString(),
    date: '2026-06-19',
    note: i === 0 ? '云端历史十条记录备注-禁止泄露' : ''
  }))

  const memories = [
    {
      _id: 'm-d2-late',
      roomCode: ROOM_CODE,
      createdBy: DEVICE_B,
      createdAt: '2026-06-12T20:15:00.000Z',
      date: '2026-06-12',
      note: '   \n\t '
    },
    {
      _id: 'm-d2-early',
      roomCode: ROOM_CODE,
      createdBy: DEVICE_A,
      createdAt: '2026-06-12T08:30:00.000Z',
      date: '2026-06-12',
      note: LEGACY_MEMORY_NOTE_D2
    },
    {
      _id: 'm-d1',
      roomCode: ROOM_CODE,
      createdBy: DEVICE_A,
      createdAt: '2026-06-03T19:00:00.000Z',
      date: '2026-06-03',
      note: LEGACY_MEMORY_NOTE_D1
    },
    {
      _id: 'm-sole-jun',
      roomCode: ROOM_CODE,
      createdBy: DEVICE_A,
      createdAt: '2026-06-10T18:00:00.000Z',
      date: '2026-06-10',
      note: '云端历史十号独条备注-禁止泄露'
    },
    ...nineDayDocs.slice().reverse(),
    ...tenDayDocs.slice().reverse(),
    {
      _id: 'm-may',
      roomCode: ROOM_CODE,
      createdBy: DEVICE_B,
      createdAt: '2026-05-15T18:00:00.000Z',
      date: '2026-05-15',
      note: LEGACY_MEMORY_NOTE_MAY
    },
    {
      _id: 'm-apr',
      roomCode: ROOM_CODE,
      createdBy: DEVICE_A,
      createdAt: '2026-04-18T18:00:00.000Z',
      date: '2026-04-18',
      note: '云端历史四月旧记录-禁止泄露'
    }
  ]

  return { room, periods, memories, today: TODAY }
}

function createCloudBackend(fixture = createPersonalComplianceFixture(), callerOpenid = DEVICE_A) {
  let seq = 0
  let currentCaller = callerOpenid
  const db = createCloudDatabase({
    rooms: [fixture.room],
    periods: fixture.periods,
    memories: fixture.memories
  })
  const records = createRoomRecords({
    db,
    serverDate: () => new Date(Date.UTC(2026, 5, 22, 12, seq += 1, 0)).toISOString(),
    today: fixture.today,
    getOpenid: () => currentCaller
  })
  const handler = createDataOpHandler({
    getWXContext: () => ({ OPENID: currentCaller }),
    db,
    records
  })
  return {
    db,
    handler,
    setCaller(openid) { currentCaller = openid },
    list: collection => handler({ action: 'list', collection, roomCode: ROOM_CODE })
  }
}

function listRoute(app, collection, roomCode = ROOM_CODE) {
  return app.cloud.when({ name: 'dataOp', data: { action: 'list', collection, roomCode } })
}

function writeCalls(app) {
  return app.cloud.calls.filter(call =>
    call.name === 'dataOp' && ['add', 'update', 'remove'].includes(call.data?.action)
  )
}

function dayCell(home, date) {
  const found = home.data.days.find(item => item.date === date)
  assert.ok(found, `expected day cell ${date}`)
  return found
}

function attachRecordingVinylCanvas(app, width = 390) {
  const commands = []
  const context = new Proxy({}, {
    get: (_, key) => (...args) => commands.push([key, ...args]),
    set: (_, key, value) => { commands.push(['=', key, value]); return true }
  })
  const canvas = {
    width: 0,
    height: 0,
    getContext(kind) {
      assert.equal(kind, '2d')
      return context
    }
  }
  const originalCreate = app.wx.createSelectorQuery
  app.wx.createSelectorQuery = () => {
    const query = originalCreate()
    const originalSelect = query.select
    query.select = selector => {
      if (selector !== '.vinyl-canvas') return originalSelect(selector)
      return {
        fields: () => ({
          exec: fn => {
            const size = width * 510 / 750
            app.wx.nextTick(() => fn([{ node: canvas, width: size, height: size }]))
          }
        })
      }
    }
    return query
  }
  return { commands }
}

function collectCanvasShapes(commands) {
  const shapes = []
  let fillStyle = ''
  let strokeStyle = ''
  let alpha = 1
  let lineWidth = 1
  let current = null
  for (const [op, ...args] of commands) {
    if (op === '=') {
      if (args[0] === 'fillStyle') fillStyle = args[1]
      else if (args[0] === 'strokeStyle') strokeStyle = args[1]
      else if (args[0] === 'globalAlpha') alpha = args[1]
      else if (args[0] === 'lineWidth') lineWidth = args[1]
      continue
    }
    if (op === 'beginPath') {
      current = { ops: [], curves: 0 }
      continue
    }
    if (!current) continue
    if (op === 'fill' || op === 'stroke') {
      shapes.push({ op, color: op === 'fill' ? fillStyle : strokeStyle, alpha, lineWidth, curves: current.curves })
      continue
    }
    if (op === 'bezierCurveTo') current.curves += 1
    current.ops.push([op, ...args])
  }
  return shapes
}

function sheetDismissals(app, page, sheet = 'confirmation') {
  return [
    {
      name: 'cancel button',
      run: () => app.dispatch(page, 'onConfirmationAction', {
        currentTarget: { dataset: { action: 'cancel' } }
      })
    },
    { name: 'close button', run: () => app.dispatch(page, 'onConfirmationClose') },
    { name: 'mask tap', run: () => app.dispatch(page, 'onConfirmationMask') },
    {
      name: 'sheet drag',
      run: async () => {
        const currentTarget = { dataset: { sheet } }
        const touch = { identifier: 1, pageX: 100, pageY: 100 }
        app.dispatch(page, 'sheetDrag.touchStart', { currentTarget, touches: [touch] })
        app.dispatch(page, 'sheetDrag.touchMove', { currentTarget, touches: [{ ...touch, pageY: 220 }] })
        await app.advance(60)
        app.dispatch(page, 'sheetDrag.touchEnd', { currentTarget, changedTouches: [{ ...touch, pageY: 220 }] })
      }
    },
    { name: 'system back', run: () => app.dispatch(page, 'onSheetSystemBack') }
  ]
}

// ============================================================================
// Stories 15-18, 21: Launch screen, 6-char sync code across 2 devices,
// zero WeChat share, one-time neutral connected banner & paired navbar ARIA
// ============================================================================

test('Stories 15-18, 21: Launch screen 6-char sync code create/join on two devices, zero WeChat share, one-time neutral connected banner & paired navbar ARIA', async t => {
  // Static WXML verification across Bind, Home & Settings: zero share controls and zero waiting invite bar
  for (const [name, wxml] of [['bind', bindWxml], ['index', indexWxml], ['settings', settingsWxml]]) {
    assert.doesNotMatch(wxml, /open-type=["']share["']/, `${name} must not expose open-type="share"`)
    assertNoComplianceLeak(wxml, `${name}.wxml`)
  }
  assert.doesNotMatch(indexWxml, /partnerInvite|partner-invite/, 'Home waiting invite bar must stay retired')
  assert.match(bindWxml, /新建同步空间/)
  assert.match(bindWxml, /已有同步码/)
  assert.match(bindWxml, /进入应用/)

  const fixture = createPersonalComplianceFixture({ roomStatus: 'waiting' })
  const backend = createCloudBackend(fixture, DEVICE_A)
  const waitingPeriods = await backend.list('periods')
  const waitingMemories = await backend.list('memories')

  // Device A cold-starts unbound with a legacy ?roomCode= query parameter that must be ignored
  const deviceA = createMiniProgram({
    now: `${TODAY}T12:00:00+08:00`,
    storage: {},
    windowInfo: { windowWidth: 390, windowHeight: 844, screenWidth: 390, screenHeight: 844, pixelRatio: 3 }
  })
  t.after(() => deviceA.teardown())

  deviceA.cloud.when('getMyRoom').reply({ code: 1, msg: '未加入任何房间', errorCode: 'NO_ACTIVE_ROOM' })
  deviceA.cloud.when('createRoom').reply({ code: 0, room: { roomCode: ROOM_CODE, status: 'waiting' } })
  listRoute(deviceA, 'periods').reply(waitingPeriods)
  listRoute(deviceA, 'memories').reply(waitingMemories)

  const bindA = deviceA.launch('/pages/bind/bind?roomCode=OLDINV')
  await deviceA.settle()

  assert.equal(bindA.onShareAppMessage, undefined)
  assert.equal(bindA.onShareTimeline, undefined)
  assert.ok((deviceA.platformCalls.hideShareMenu || []).length >= 1)
  assert.equal((deviceA.platformCalls.showShareMenu || []).length, 0)
  assert.equal(deviceA.rendered(bindA).joinCode, '', 'Launch screen must ignore legacy ?roomCode= query param')
  assert.equal(deviceA.rendered(bindA).tab, '', 'Launch screen opens neutrally without auto-selecting join tab')

  // Device A creates a 6-char sync space -> ticket + copy + single primary CTA "进入应用"
  await deviceA.dispatch(bindA, 'switchTab', { currentTarget: { dataset: { tab: 'create' } } })
  await deviceA.settle()
  await deviceA.dispatch(bindA, 'createRoom')
  await deviceA.settle()

  assert.equal(deviceA.rendered(bindA).bound, true)
  assert.equal(deviceA.rendered(bindA).justCreated, true)
  assert.equal(deviceA.rendered(bindA).roomCode, ROOM_CODE)
  assert.equal(deviceA.rendered(bindA).roomStatus, 'waiting')
  assert.deepEqual(deviceA.platformCalls.vibrateShort, [{ type: 'light' }])

  await deviceA.dispatch(bindA, 'copyRoomCode')
  await deviceA.settle()
  assert.equal(deviceA.clipboard.at(-1), ROOM_CODE)
  assert.equal(deviceA.wx.toasts.at(-1).title, '同步码已复制')

  // Device A enters Home in single-device waiting state -> zero waiting invite bar, zero share callbacks
  await deviceA.dispatch(bindA, 'goHome')
  await deviceA.settle()
  const homeA = deviceA.currentPage
  assert.equal(homeA.route, 'pages/index/index')
  assert.equal(homeA.onShareAppMessage, undefined)
  assert.equal(homeA.onShareTimeline, undefined)
  assert.equal((deviceA.platformCalls.showShareMenu || []).length, 0)
  assert.equal(deviceA.rendered(homeA).roomPaired, false)
  assert.equal(deviceA.rendered(homeA).partnerWelcome, false)
  assert.equal(deviceA.rendered(homeA).partnerInvite, undefined)
  assertNoComplianceLeak(deviceA.rendered(homeA), 'Device A waiting Home')

  // Capture Device A storage snapshot before switching mini-program instance to Device B
  const deviceAStorage = structuredClone(deviceA.storage)
  deviceA.teardown()

  // Simulate Device B joining room SYNC06 in shared DB
  backend.db.data.rooms[0].partnerOpenid = DEVICE_B
  backend.db.data.rooms[0].status = 'paired'
  backend.setCaller(DEVICE_B)
  const pairedPeriodsB = await backend.list('periods')
  const pairedMemoriesB = await backend.list('memories')

  const deviceB = createMiniProgram({
    now: `${TODAY}T12:05:00+08:00`,
    storage: {},
    windowInfo: { windowWidth: 390, windowHeight: 844, screenWidth: 390, screenHeight: 844, pixelRatio: 3 }
  })
  t.after(() => deviceB.teardown())

  deviceB.cloud.when('getMyRoom').reply({ code: 1, msg: '未加入任何房间', errorCode: 'NO_ACTIVE_ROOM' })
  deviceB.cloud.when({ name: 'joinRoom', data: { roomCode: ROOM_CODE } }).reply({ code: 0, msg: '加入成功', roomCode: ROOM_CODE })
  listRoute(deviceB, 'periods').reply(pairedPeriodsB)
  listRoute(deviceB, 'memories').reply(pairedMemoriesB)

  const bindB = deviceB.launch('/pages/bind/bind')
  await deviceB.settle()
  await deviceB.dispatch(bindB, 'switchTab', { currentTarget: { dataset: { tab: 'join' } } })
  await deviceB.dispatch(bindB, 'onCodeInput', { detail: { value: ' sync 06 ' } })
  await deviceB.settle()
  assert.equal(deviceB.rendered(bindB).joinCode, ROOM_CODE)

  await deviceB.dispatch(bindB, 'joinRoom')
  await deviceB.settle()
  const homeB = deviceB.currentPage
  assert.equal(homeB.route, 'pages/index/index')
  assert.equal(deviceB.rendered(homeB).roomPaired, true)
  assert.equal(deviceB.rendered(homeB).partnerWelcome, true, 'joining device sees one-time neutral connected banner')
  assert.equal(dayCell(homeB, '2026-06-03').isPeriod, true)
  assert.equal(dayCell(homeB, '2026-06-19').memoryCountLabel, '9+')

  // Verify navbar paired ARIA announces "已多端同步" (never "已与 TA 共享")
  const navTitleNode = indexTags.find(node => (node.attrs.class || '').includes('nav-title'))
  assert.ok(navTitleNode, 'expected shared navbar title node')
  const navAria = renderWxmlAttribute(navTitleNode.attrs['aria-label'], {
    title: '美少女的日历',
    showPairMark: deviceB.rendered(homeB).roomPaired
  })
  assert.equal(navAria, '美少女的日历，已多端同步')

  // Same-visit refresh keeps the banner; leaving Home collapses it permanently
  homeB.onPullDownRefresh()
  await deviceB.settle()
  assert.equal(deviceB.rendered(homeB).partnerWelcome, true)

  deviceB.hide()
  await deviceB.settle()
  assert.equal(deviceB.rendered(homeB).partnerWelcome, false, 'leaving Home auto-collapses the one-time connected banner')
  deviceB.show()
  await deviceB.settle()
  assert.equal(deviceB.rendered(homeB).partnerWelcome, false, 'returning to Home does not replay the connected banner')

  // Device B adds a new memory while connected (real dataOp)
  const deviceBAdded = await backend.handler({
    action: 'add',
    collection: 'memories',
    roomCode: ROOM_CODE,
    data: { date: '2026-06-16' }
  })
  assert.equal(deviceBAdded.code, 0)
  deviceB.teardown()

  // Device A returns to Home: waiting -> paired transition shows one-time neutral banner,
  // and refreshing after Device B's new entry still lights up recordFeedback without showing author tags (Story 21)
  backend.setCaller(DEVICE_A)
  const pairedPeriodsA = await backend.list('periods')
  const pairedMemoriesABefore = await backend.list('memories')
  const deviceAResumed = createMiniProgram({
    now: `${TODAY}T12:10:00+08:00`,
    storage: deviceAStorage,
    windowInfo: { windowWidth: 390, windowHeight: 844, screenWidth: 390, screenHeight: 844, pixelRatio: 3 }
  })
  t.after(() => deviceAResumed.teardown())

  listRoute(deviceAResumed, 'periods').reply(pairedPeriodsA)
  listRoute(deviceAResumed, 'memories').replyOnce({
    code: 0,
    data: pairedMemoriesABefore.data.filter(m => m._id !== deviceBAdded.id),
    roomStatus: 'paired'
  })
  const homeAResumed = deviceAResumed.launch('/pages/index/index')
  await deviceAResumed.settle()
  assert.equal(deviceAResumed.rendered(homeAResumed).roomPaired, true)
  assert.equal(deviceAResumed.rendered(homeAResumed).partnerWelcome, true, 'creator sees one-time neutral banner on waiting -> paired')

  // Hide and re-show collapses the one-time banner
  deviceAResumed.hide()
  await deviceAResumed.settle()
  assert.equal(deviceAResumed.rendered(homeAResumed).partnerWelcome, false)

  // Refresh brings back Device B's new entry (createdByMe === false) -> lights recordFeedback without author tags
  listRoute(deviceAResumed, 'memories').reply(pairedMemoriesABefore)
  deviceAResumed.show()
  await deviceAResumed.settle()
  assert.equal(deviceAResumed.rendered(homeAResumed).partnerWelcome, false)
  assert.equal(deviceAResumed.rendered(homeAResumed).recordFeedback['2026-06-16'], 'memory')
  assertNoComplianceLeak(deviceAResumed.rendered(homeAResumed), 'Device A paired Home with partner new record')
})

// ============================================================================
// Stories 1-4, 22: Period structured-only CRUD, ongoing completion preserving
// legacy cloud note, structured draft recovery, neutral delete & legacy-server compat
// ============================================================================

test('Stories 1-4, 22: Period structured-only CRUD, ongoing completion preserving DB legacy note, structured draft recovery ignoring legacy note, neutral delete & zero leak across Home/Record/Recap', async t => {
  assert.doesNotMatch(periodEditWxml, /<\s*textarea\b/i)
  assert.doesNotMatch(periodEditWxml, /note-count|noteFocused|onNoteInput|record-author/)

  const fixture = createPersonalComplianceFixture({ roomStatus: 'paired', includeOngoing: true })
  const backend = createCloudBackend(fixture, DEVICE_A)

  // Cloud dataOp list omits `note` on every projected record while DB retains historical notes
  const listedPeriods = await backend.list('periods')
  const listedMemories = await backend.list('memories')
  assert.equal(listedPeriods.code, 0)
  for (const period of listedPeriods.data) {
    assert.equal(Object.hasOwn(period, 'note'), false, 'dataOp list must omit note from periods projection')
  }
  assert.equal(backend.db.data.periods.find(p => p._id === 'p-ongoing').note, LEGACY_PERIOD_NOTE_ONGOING)

  // Cloud dataOp add/update silently ignores legacy `note` from older clients without error:
  // add writes note: '' in DB; update preserves existing DB note untouched
  const legacyClientAdd = await backend.handler({
    action: 'add',
    collection: 'periods',
    roomCode: ROOM_CODE,
    data: { startDate: '2026-04-02', endDate: '2026-04-06', status: 'known-end', flow: 'normal', symptoms: [], note: '旧客户端传参' }
  })
  assert.equal(legacyClientAdd.code, 0)
  assert.equal(Object.hasOwn(legacyClientAdd.record, 'note'), false)
  assert.equal(backend.db.data.periods.find(p => p._id === legacyClientAdd.id).note, '')

  // Prepare app with legacy local draft containing retired `note` fields
  const newPeriodDraftKey = buildDraftKey({ collection: 'periods' })
  const app = createMiniProgram({
    now: `${TODAY}T12:00:00+08:00`,
    storage: {
      roomCode: ROOM_CODE,
      [newPeriodDraftKey]: JSON.stringify({
        roomCode: ROOM_CODE,
        startDate: '2026-06-14',
        endDate: '',
        status: 'known-end',
        flow: '',
        symptoms: [],
        note: '本地历史备注草稿-应被忽略'
      })
    },
    windowInfo: { windowWidth: 390, windowHeight: 844, screenWidth: 390, screenHeight: 844, pixelRatio: 3 }
  })
  t.after(() => app.teardown())

  // Simulate legacy deployed cloud server that STILL includes `note` + `createdByMe` in list responses (Story 22)
  const legacyServerPeriods = listedPeriods.data.map(p => ({ ...p, note: '旧服务端遗留经期备注', createdByMe: false }))
  const legacyServerMemories = listedMemories.data.map(m => ({ ...m, note: '旧服务端遗留欢乐时光备注', createdByMe: false }))
  listRoute(app, 'periods').reply({ code: 0, data: legacyServerPeriods, roomStatus: 'paired' })
  listRoute(app, 'memories').reply({ code: 0, data: legacyServerMemories, roomStatus: 'paired' })

  const home = app.launch('/pages/index/index')
  await app.settle()

  // Story 2 & 22: Home day detail for period day (2026-06-03) and Monthly recap never leak note or author
  await app.dispatch(home, 'onDayTap', { currentTarget: { dataset: { date: '2026-06-03' } } })
  await app.settle()
  await app.dispatch(home, 'openSelectedDay')
  await app.settle()
  const dayDetail = app.rendered(home).selectedDayDetail
  assert.equal(dayDetail.periods.length, 1)
  assert.equal(Object.hasOwn(dayDetail.periods[0], 'note'), false)
  assert.equal(Object.hasOwn(dayDetail.periods[0], 'authorLabel'), false)
  assertNoComplianceLeak(dayDetail, 'Home day detail with legacy-server period note')
  await app.dispatch(home, 'closeDayActions')
  await app.advance(200)

  await app.dispatch(home, 'openMonthlyRecap', { currentTarget: { dataset: { revision: home.data.recapEntryRevision } } })
  await app.settle()
  assertNoComplianceLeak(app.rendered(home).monthlyRecap, 'Monthly recap with legacy-server notes')
  await app.dispatch(home, 'closeInfoSheet')
  await app.advance(200)

  // Record tab period segment never leaks legacy note or author
  app.wx.switchTab({ url: '/pages/period/period' })
  await app.settle()
  const recordTab = app.currentPage
  assertNoComplianceLeak(app.rendered(recordTab), 'Record tab period list with legacy-server notes')

  // Story 1 & 3: Open new period editor on 2026-06-14 -> retired-note-only draft must NOT restore
  app.wx.navigateTo({ url: '/pages/period/edit/edit?startDate=2026-06-14' })
  await app.settle()
  const newPeriodEditor = app.currentPage
  assert.equal(newPeriodEditor.onNoteInput, undefined)
  assert.equal(app.rendered(newPeriodEditor).draftRestored, false, 'draft differing only by retired note is ignored')
  assert.equal(Object.hasOwn(app.rendered(newPeriodEditor), 'note'), false)

  // Edit structured fields, hide -> structured-only draft persisted without `note`; reopen -> restores structured fields, discard resets
  await app.dispatch(newPeriodEditor, 'selectFlow', { currentTarget: { dataset: { value: 'heavy' } } })
  await app.dispatch(newPeriodEditor, 'toggleSymptom', { currentTarget: { dataset: { value: 'cramps' } } })
  app.hide()
  await app.settle()
  const savedDraft = JSON.parse(app.storage[newPeriodDraftKey])
  assert.equal(savedDraft.flow, 'heavy')
  assert.deepEqual(savedDraft.symptoms, ['cramps'])
  assert.equal(Object.hasOwn(savedDraft, 'note'), false, 'structured draft must never persist note')

  // Inject legacy `note` alongside structured draft to confirm reopen restores only structured fields
  app.storage[newPeriodDraftKey] = JSON.stringify({ ...savedDraft, note: '旧草稿夹带备注' })
  app.wx.navigateBack()
  await app.settle()
  app.wx.navigateTo({ url: '/pages/period/edit/edit?startDate=2026-06-14' })
  await app.settle()
  const reopenedPeriodEditor = app.currentPage
  assert.equal(app.rendered(reopenedPeriodEditor).draftRestored, true)
  assert.equal(app.rendered(reopenedPeriodEditor).flow, 'heavy')
  assert.deepEqual(app.rendered(reopenedPeriodEditor).symptoms, ['cramps'])
  assert.equal(Object.hasOwn(app.rendered(reopenedPeriodEditor), 'note'), false)

  await app.dispatch(reopenedPeriodEditor, 'discardDraft')
  await app.settle()
  assert.equal(app.rendered(reopenedPeriodEditor).draftRestored, false)
  assert.equal(app.rendered(reopenedPeriodEditor).flow, '')
  assert.equal(app.storage[newPeriodDraftKey], undefined)

  // Create structured period -> payload contains strictly structured fields (zero `note`)
  await changeEditorDate(app, reopenedPeriodEditor, 'onEndChange', '2026-06-15')
  await app.dispatch(reopenedPeriodEditor, 'selectFlow', { currentTarget: { dataset: { value: 'light' } } })
  const createdCloud = await backend.handler({
    action: 'add',
    collection: 'periods',
    roomCode: ROOM_CODE,
    data: { startDate: '2026-06-14', endDate: '2026-06-15', status: 'known-end', duration: 2, flow: 'light', symptoms: [] }
  })
  assert.equal(createdCloud.code, 0)
  app.cloud.when({ name: 'dataOp', data: { action: 'add', collection: 'periods' } }).replyOnce(createdCloud)
  await app.dispatch(reopenedPeriodEditor, 'save')
  await app.advance(1000)
  await app.settle()
  const periodAddCall = writeCalls(app).at(-1)
  assert.equal(Object.hasOwn(periodAddCall.data.data, 'note'), false, 'frontend period add payload must omit note')

  // Complete ongoing period (intent=complete) -> updates via real dataOp, DB preserves legacy note, projection omits note
  app.wx.navigateTo({ url: `/pages/period/edit/edit?id=p-ongoing&startDate=2026-06-20&endDate=${TODAY}&status=known-end&flow=light&symptoms=mood&intent=complete` })
  await app.settle()
  const completeEditor = app.currentPage
  assert.equal(app.rendered(completeEditor).pageTitle, '记结束')
  const completedCloud = await backend.handler({
    action: 'update',
    collection: 'periods',
    roomCode: ROOM_CODE,
    id: 'p-ongoing',
    data: { startDate: '2026-06-20', endDate: TODAY, status: 'known-end', duration: 3, flow: 'light', symptoms: ['mood'] }
  })
  assert.equal(completedCloud.code, 0)
  assert.equal(Object.hasOwn(completedCloud.record, 'note'), false)
  assert.equal(
    backend.db.data.periods.find(p => p._id === 'p-ongoing').note,
    LEGACY_PERIOD_NOTE_ONGOING,
    'completing ongoing period must not destructively overwrite legacy DB note'
  )
  app.cloud.when({ name: 'dataOp', data: { action: 'update', collection: 'periods' } }).replyOnce(completedCloud)
  await app.dispatch(completeEditor, 'save')
  await app.advance(1000)
  await app.settle()

  // Story 4: Delete period confirmation -> structured summary + neutral sync consequence, 5 dismissals = 0 writes, confirm deletes
  app.wx.navigateTo({ url: '/pages/period/edit/edit?id=p-jun&startDate=2026-06-01&endDate=2026-06-05&status=known-end&flow=heavy&symptoms=cramps' })
  await app.settle()
  const delEditor = app.currentPage
  const writesBeforeDelete = writeCalls(app).length
  for (const dismissal of sheetDismissals(app, delEditor)) {
    const pending = app.dispatch(delEditor, 'delete')
    await app.settle()
    const sheet = app.rendered(delEditor)
    assert.equal(sheet.confirmationPhase, 'open')
    assert.match(sheet.confirmationContent, /5\u00a0天/)
    assert.match(sheet.confirmationContent, /经量 量多/)
    assert.match(sheet.confirmationContent, /痛经/)
    assert.match(sheet.confirmationContent, /删除后各同步设备都将移除这条记录/)
    assertNoComplianceLeak(sheet.confirmationContent, `period delete confirmation (${dismissal.name})`)
    await dismissal.run()
    await app.advance(200)
    await pending
    await app.settle()
    assert.equal(writeCalls(app).length, writesBeforeDelete, `${dismissal.name} must perform zero cloud writes`)
  }

  const cloudRemoved = await backend.handler({ action: 'remove', collection: 'periods', roomCode: ROOM_CODE, id: 'p-jun' })
  assert.equal(cloudRemoved.code, 0)
  app.cloud.when({ name: 'dataOp', data: { action: 'remove', collection: 'periods' } }).replyOnce(cloudRemoved)
  const confirmedDelete = app.dispatch(delEditor, 'delete')
  await app.settle()
  await app.dispatch(delEditor, 'onConfirmationAction', { currentTarget: { dataset: { action: 'confirm' } } })
  await app.advance(200)
  await confirmedDelete
  await app.advance(1000)
  await app.settle()
  assert.equal(writeCalls(app).length, writesBeforeDelete + 1)
  assert.equal(backend.db.data.periods.some(p => p._id === 'p-jun'), false)
})

// ============================================================================
// Stories 5-9, 11-12: Happy time date+count (1-9) stepper, boundary disable,
// structured draft, single-save timeout reconciliation, multi-save (3x) success
// & mid-flight failure rollback-free recovery, edit mode date move & delete
// ============================================================================

test('Stories 5-9, 11-12: Happy time date+count (1-9) stepper, boundaries, draft, single timeout read-back, multi-save (3x) & mid-flight failure recovery, edit date move & delete', async t => {
  assert.doesNotMatch(memoryEditWxml, /<\s*textarea\b/i)
  assert.match(memoryEditWxml, /memory-count-stepper/)
  assert.match(memoryEditWxml, /只记录日期与次数，不存文字内容/)
  assert.match(memoryEditWxml, /memory-sequence-section/)

  const fixture = createPersonalComplianceFixture({ roomStatus: 'paired' })
  const backend = createCloudBackend(fixture, DEVICE_A)
  const initialPeriods = await backend.list('periods')
  const initialMemories = await backend.list('memories')

  const app = createMiniProgram({
    now: `${TODAY}T12:00:00+08:00`,
    storage: { roomCode: ROOM_CODE },
    windowInfo: { windowWidth: 390, windowHeight: 844, screenWidth: 390, screenHeight: 844, pixelRatio: 3 }
  })
  t.after(() => app.teardown())

  listRoute(app, 'periods').reply(initialPeriods)
  listRoute(app, 'memories').reply(initialMemories)
  const addRoute = app.cloud.when({ name: 'dataOp', data: { action: 'add', collection: 'memories' } })

  const home = app.launch('/pages/index/index')
  await app.settle()

  // Stories 5 & 7: Open new Memory editor -> stepper 1..9 boundaries, default 1, structured draft & discard
  app.wx.navigateTo({ url: '/pages/memory/edit/edit?date=2026-06-16' })
  await app.settle()
  const editor = app.currentPage
  assert.equal(editor.onNoteInput, undefined)
  assert.equal(app.rendered(editor).count, 1)
  await app.dispatch(editor, 'decreaseCount')
  await app.settle()
  assert.equal(app.rendered(editor).count, 1, 'count=1 decrease is a no-op')

  for (let i = 0; i < 10; i += 1) await app.dispatch(editor, 'increaseCount')
  await app.settle()
  assert.equal(app.rendered(editor).count, 9, 'count caps at 9 and extra increase is a no-op')

  // Save draft on hide -> persists date & count only (no note); reopen restores count=9, discard resets to 1
  const draftKey = buildDraftKey({ collection: 'memories' })
  app.hide()
  await app.settle()
  const storedMemDraft = JSON.parse(app.storage[draftKey])
  assert.deepEqual(storedMemDraft, { date: '2026-06-16', count: 9, roomCode: ROOM_CODE })
  app.storage[draftKey] = JSON.stringify({ ...storedMemDraft, note: '旧草稿备注-应忽略' })
  app.wx.navigateBack()
  await app.settle()

  app.wx.navigateTo({ url: '/pages/memory/edit/edit?date=2026-06-16' })
  await app.settle()
  const restoredEditor = app.currentPage
  assert.equal(app.rendered(restoredEditor).draftRestored, true)
  assert.equal(app.rendered(restoredEditor).count, 9)
  assert.equal(Object.hasOwn(app.rendered(restoredEditor), 'note'), false)
  await app.dispatch(restoredEditor, 'discardDraft')
  await app.settle()
  assert.equal(app.rendered(restoredEditor).count, 1)
  assert.equal(app.storage[draftKey], undefined)

  // Story 9 (part 1 - synced single-save timeout read-back): unique new id converges to success
  const timeoutCloudAdd = await backend.handler({
    action: 'add',
    collection: 'memories',
    roomCode: ROOM_CODE,
    data: { date: '2026-06-16' }
  })
  const listAfterSingle = await backend.list('memories')
  const hungAdd = addRoute.defer()
  const readbackList = listRoute(app, 'memories').defer()
  listRoute(app, 'memories').reply(listAfterSingle)
  const singleSaveTask = app.dispatch(restoredEditor, 'save')
  await app.advance(15000)
  readbackList.resolve(listAfterSingle)
  await singleSaveTask
  await app.advance(1000)
  await app.settle()
  hungAdd.resolve(timeoutCloudAdd)
  await app.settle()
  assert.equal(app.currentPage, home)
  assert.equal(dayCell(home, '2026-06-16').isMemory, true)
  assert.equal(dayCell(home, '2026-06-16').memoryCountLabel, '')

  // Story 6: Multi-save (3x) full success on 2026-06-17 -> serial 3 adds, toast "已记录 3 次", calendar shows ♥3
  app.wx.navigateTo({ url: '/pages/memory/edit/edit?date=2026-06-17' })
  await app.settle()
  const multiEditor = app.currentPage
  await app.dispatch(multiEditor, 'increaseCount')
  await app.dispatch(multiEditor, 'increaseCount')
  await app.settle()
  assert.equal(app.rendered(multiEditor).count, 3)

  const multiReplies = []
  for (let i = 0; i < 3; i += 1) {
    const res = await backend.handler({ action: 'add', collection: 'memories', roomCode: ROOM_CODE, data: { date: '2026-06-17' } })
    assert.equal(res.code, 0)
    multiReplies.push(res)
    addRoute.replyOnce(res)
  }
  listRoute(app, 'memories').reply(await backend.list('memories'))
  const writesBeforeMulti = writeCalls(app).length
  await app.dispatch(multiEditor, 'save')
  await app.settle()
  assert.equal(writeCalls(app).length - writesBeforeMulti, 3)
  for (const call of writeCalls(app).slice(writesBeforeMulti)) {
    assert.deepEqual(call.data.data, { date: '2026-06-17' }, 'each serial add sends pure { date } payload')
  }
  assert.deepEqual(app.wx.toasts.at(-1), { title: '已记录 3 次', icon: 'none' })
  await app.advance(1000)
  await app.settle()
  assert.equal(app.currentPage, home)
  assert.equal(dayCell(home, '2026-06-17').memoryCountLabel, '3')

  // Story 8: Multi-save (3x) mid-flight failure on 2nd write -> stops 3rd, keeps 1st synced, rewrites count to 2, clears draft, retry writes remaining 2 with zero duplicates
  app.wx.navigateTo({ url: '/pages/memory/edit/edit?date=2026-06-15' })
  await app.settle()
  const partialEditor = app.currentPage
  await app.dispatch(partialEditor, 'increaseCount')
  await app.dispatch(partialEditor, 'increaseCount')
  app.hide()
  await app.settle()
  assert.equal(JSON.parse(app.storage[draftKey]).count, 3)
  app.show()
  await app.settle()

  const step1 = await backend.handler({ action: 'add', collection: 'memories', roomCode: ROOM_CODE, data: { date: '2026-06-15' } })
  const listAfterStep1 = await backend.list('memories')
  const writesBeforePartial = writeCalls(app).length
  addRoute.replyOnce(step1)
  const step2Defer = addRoute.defer()
  const step2Readback = listRoute(app, 'memories').defer()
  const partialTask = app.dispatch(partialEditor, 'save')
  await app.advance(15000)
  step2Readback.resolve(listAfterStep1)
  await app.settle()

  assert.equal(writeCalls(app).length - writesBeforePartial, 2, 'must stop immediately on 2nd failure and never dispatch 3rd add')
  const partialModal = app.wx.modals.at(-1)
  assert.equal(partialModal.title, '部分已记录')
  assert.match(partialModal.content, /已记录 1 次，剩余 2 次未保存/)
  app.respond('showModal', app.wx.modals.length - 1, { confirm: true })
  await partialTask
  await app.settle()
  step2Defer.resolve({ code: -1, msg: 'late ignored' })
  await app.settle()

  assert.equal(app.rendered(partialEditor).count, 2, 'remaining count written back to form')
  assert.equal(app.storage[draftKey], undefined, 'original 3x draft cleared so reopening cannot duplicate')
  assert.equal(dayCell(home, '2026-06-15').isMemory, true, '1st saved record already synced to Home calendar')

  // Retry saves ONLY the remaining 2 records -> total 3 on 2026-06-15, zero duplicates
  const rem1 = await backend.handler({ action: 'add', collection: 'memories', roomCode: ROOM_CODE, data: { date: '2026-06-15' } })
  const rem2 = await backend.handler({ action: 'add', collection: 'memories', roomCode: ROOM_CODE, data: { date: '2026-06-15' } })
  addRoute.replyOnce(rem1)
  addRoute.replyOnce(rem2)
  listRoute(app, 'memories').reply(await backend.list('memories'))
  const writesBeforeRetry = writeCalls(app).length
  await app.dispatch(partialEditor, 'save')
  await app.advance(1000)
  await app.settle()
  assert.equal(writeCalls(app).length - writesBeforeRetry, 2, 'retry writes strictly the 2 remaining records')
  assert.equal(dayCell(home, '2026-06-15').memoryCountLabel, '3', 'final total is exactly 3 with zero duplicates')

  // Stories 11 & 12: Edit existing Memory -> no stepper, read-only sequence notice, unchanged save = 0 writes, move to occupied date succeeds & recomputes sequences
  app.wx.navigateTo({ url: '/pages/memory/edit/edit?id=m-d2-late&date=2026-06-12' })
  await app.settle()
  const editMulti = app.currentPage
  assert.equal(app.rendered(editMulti).isEdit, true)
  assert.equal(app.rendered(editMulti).memorySequenceNotice, `当天第 2${NBSP}次`)

  // Unchanged save returns immediately with zero cloud writes
  const writesBeforeUnchanged = writeCalls(app).length
  await app.dispatch(editMulti, 'save')
  await app.settle()
  assert.equal(writeCalls(app).length, writesBeforeUnchanged, 'unchanged existing memory save performs zero cloud writes')
  assert.equal(app.currentPage, home)

  // Move m-d2-late from 2026-06-12 (2 entries -> becomes 1) to occupied 2026-06-03 (1 entry -> becomes 2)
  app.wx.navigateTo({ url: '/pages/memory/edit/edit?id=m-d2-late&date=2026-06-12' })
  await app.settle()
  const moveEditor = app.currentPage
  await changeEditorDate(app, moveEditor, 'onDateChange', '2026-06-03')
  const movedCloud = await backend.handler({
    action: 'update',
    collection: 'memories',
    roomCode: ROOM_CODE,
    id: 'm-d2-late',
    data: { date: '2026-06-03' }
  })
  assert.equal(movedCloud.code, 0)
  app.cloud.when({ name: 'dataOp', data: { action: 'update', collection: 'memories' } }).replyOnce(movedCloud)
  listRoute(app, 'memories').reply(await backend.list('memories'))
  await app.dispatch(moveEditor, 'save')
  await app.advance(1000)
  await app.settle()
  assert.equal(app.currentPage, home)
  assert.equal(dayCell(home, '2026-06-12').memoryCountLabel, '', 'source date recomputes from 2 to single heart')
  assert.equal(dayCell(home, '2026-06-03').memoryCountLabel, '2', 'target occupied date accepts move without overlap block')

  // Single-entry edit displays "单次日期打点", neutral delete confirmation, cancel = 0 writes, confirm = removes record
  app.wx.navigateTo({ url: '/pages/memory/edit/edit?id=m-d2-early&date=2026-06-12' })
  await app.settle()
  const editSingle = app.currentPage
  assert.equal(app.rendered(editSingle).memorySequenceNotice, '单次日期打点')
  const writesBeforeMemDel = writeCalls(app).length
  const delPending = app.dispatch(editSingle, 'delete')
  await app.settle()
  assert.equal(app.rendered(editSingle).confirmationContent, '删除后各同步设备都将移除这条记录')
  assertNoComplianceLeak(app.rendered(editSingle).confirmationContent, 'memory edit delete confirmation')
  await app.dispatch(editSingle, 'onConfirmationAction', { currentTarget: { dataset: { action: 'cancel' } } })
  await app.advance(200)
  await delPending
  assert.equal(writeCalls(app).length, writesBeforeMemDel)

  const removedMemCloud = await backend.handler({ action: 'remove', collection: 'memories', roomCode: ROOM_CODE, id: 'm-d2-early' })
  assert.equal(removedMemCloud.code, 0)
  app.cloud.when({ name: 'dataOp', data: { action: 'remove', collection: 'memories' } }).replyOnce(removedMemCloud)
  listRoute(app, 'memories').reply(await backend.list('memories'))
  const delConfirm = app.dispatch(editSingle, 'delete')
  await app.settle()
  await app.dispatch(editSingle, 'onConfirmationAction', { currentTarget: { dataset: { action: 'confirm' } } })
  await app.advance(200)
  await delConfirm
  await app.advance(1000)
  await app.settle()
  assert.equal(app.currentPage, home)
  assert.equal(dayCell(home, '2026-06-12').isMemory, false)
  app.teardown()

  // Story 9 (part 2 - unsynced single-save timeout): never guesses success even when read-back returns a same-date record
  const unsyncedApp = createMiniProgram({
    now: `${TODAY}T12:00:00+08:00`,
    storage: { roomCode: ROOM_CODE },
    windowInfo: { windowWidth: 390, windowHeight: 844, screenWidth: 390, screenHeight: 844, pixelRatio: 3 }
  })
  t.after(() => unsyncedApp.teardown())
  const unsyncedAdd = unsyncedApp.cloud.when({ name: 'dataOp', data: { action: 'add', collection: 'memories' } }).defer()
  listRoute(unsyncedApp, 'memories').reply({
    code: 0,
    data: [{ _id: 'ambiguous-existing', date: '2026-06-22', createdByMe: true }],
    roomStatus: 'paired'
  })
  const unsyncedEditor = unsyncedApp.launch('/pages/memory/edit/edit?date=2026-06-22')
  await unsyncedApp.settle()
  const unsyncedSave = unsyncedApp.dispatch(unsyncedEditor, 'save')
  await unsyncedApp.advance(15000)
  await unsyncedApp.settle()
  assert.match(unsyncedApp.wx.modals.at(-1).content, /还不确定有没有存上/)
  unsyncedApp.respond('showModal', unsyncedApp.wx.modals.length - 1, { confirm: true })
  await unsyncedSave
  unsyncedAdd.resolve({ code: 0, id: 'late-unsynced', record: { _id: 'late-unsynced', date: '2026-06-22' } })
  await unsyncedApp.settle()
})

// ============================================================================
// Stories 6, 10, 13-14, 22: Calendar counts (1/2/9/10), monthly vinyl badges,
// Home day-sheet quick-add & inline quick-delete (5 dismissals + auto-close),
// Record tab 欢乐时光统计 without excerpt & Monthly recap without note/未写正文
// ============================================================================

test('Stories 6, 10, 13-14, 22: Calendar ♥/♥2/♥9/♥9+, vinyl badges, day-sheet quick-add & inline quick-delete (5 dismissals + auto-close), Record tab 欢乐时光统计 & Monthly recap', async t => {
  assert.doesNotMatch(periodTabWxml, /共同点滴|month-excerpt|memory-author|memory-no-note|未写正文/)
  assert.match(periodTabWxml, /欢乐时光统计/)

  const fixture = createPersonalComplianceFixture({ roomStatus: 'paired' })
  const backend = createCloudBackend(fixture, DEVICE_A)
  const periodsRes = await backend.list('periods')
  const memoriesRes = await backend.list('memories')

  const app = createMiniProgram({
    now: `${TODAY}T12:00:00+08:00`,
    storage: { roomCode: ROOM_CODE },
    windowInfo: { windowWidth: 390, windowHeight: 844, screenWidth: 390, screenHeight: 844, pixelRatio: 3 }
  })
  t.after(() => app.teardown())
  const vinylCapture = attachRecordingVinylCanvas(app, 390)

  listRoute(app, 'periods').reply(periodsRes)
  listRoute(app, 'memories').reply(memoriesRes)

  const home = app.launch('/pages/index/index')
  await app.settle()

  // Story 6: Calendar cell counts 1 / 2 / 9 / 10 -> ♥ / ♥2 / ♥9 / ♥9+ and exact ARIA
  assert.equal(dayCell(home, '2026-06-03').memoryCountLabel, '')
  assert.equal(dayCell(home, '2026-06-12').memoryCountLabel, '2')
  assert.equal(dayCell(home, '2026-06-18').memoryCountLabel, '9')
  assert.equal(dayCell(home, '2026-06-19').memoryCountLabel, '9+')
  assert.match(dayCell(home, '2026-06-19').ariaLabel, new RegExp(`欢乐时光 10${NBSP}条`))
  assert.doesNotMatch(dayCell(home, '2026-06-19').ariaLabel, /9\+/)

  // Monthly vinyl & Monthly recap (Stories 6, 13)
  await app.dispatch(home, 'openMonthlyRecap', { currentTarget: { dataset: { revision: home.data.recapEntryRevision } } })
  await app.settle()
  const recap = app.rendered(home).monthlyRecap
  assert.equal(recap.vinylReady, true)
  assert.deepEqual(recap.vinyl.hearts, [
    { day: 3, count: 1 },
    { day: 10, count: 1 },
    { day: 12, count: 2 },
    { day: 18, count: 9 },
    { day: 19, count: 10 }
  ])
  const shapes = collectCanvasShapes(vinylCapture.commands)
  assert.equal(shapes.filter(s => s.op === 'fill' && s.color === '#9DE2CF' && s.curves === 2).length, 5)
  assert.equal(shapes.filter(s => s.op === 'stroke' && s.color === '#9DE2CF' && s.alpha === 1 && s.lineWidth >= 2).length, 3)
  assert.equal(recap.copyScopeHint, '含经期明细和欢乐时光打点')
  assert.equal(Object.hasOwn(recap, 'shareTitle'), false)
  assert.equal(Object.hasOwn(recap, 'shareText'), false)
  assert.ok(typeof recap.copyTitle === 'string' && typeof recap.copyText === 'string')
  assertNoComplianceLeak(recap, 'Monthly recap')
  await app.dispatch(home, 'closeInfoSheet')
  await app.advance(200)

  // Story 10: Home day sheet "快速记一次" on empty past day -> { date } only, toast "已记录", in-place empty->detail
  await app.dispatch(home, 'onDayTap', { currentTarget: { dataset: { date: '2026-06-16' } } })
  await app.settle()
  await app.dispatch(home, 'openSelectedDay')
  await app.settle()
  const quickRes = await backend.handler({ action: 'add', collection: 'memories', roomCode: ROOM_CODE, data: { date: '2026-06-16' } })
  app.cloud.when({ name: 'dataOp', data: { action: 'add', collection: 'memories' } }).replyOnce(quickRes)
  const writesBeforeQuick = writeCalls(app).length
  await app.dispatch(home, 'onDayActionTap', {
    currentTarget: { dataset: { action: 'quick-memory', revision: app.rendered(home).selectedDayDetail.revision } }
  })
  await app.settle()
  assert.deepEqual(writeCalls(app)[writesBeforeQuick].data.data, { date: '2026-06-16' })
  assert.deepEqual(app.wx.toasts.at(-1), { title: '已记录', icon: 'none' })
  assert.equal(app.rendered(home).daySheetMode, 'detail')
  assertNoComplianceLeak(app.rendered(home).selectedDayDetail, 'Home day detail after quick-add')
  await app.dispatch(home, 'closeDayActions')
  await app.advance(200)

  // Story 14: Inline quick-delete on 2-entry day (2026-06-12): 5 dismissals = 0 writes, delete 1 -> stays in detail & drops sequence
  await app.dispatch(home, 'onDayTap', { currentTarget: { dataset: { date: '2026-06-12' } } })
  await app.settle()
  await app.dispatch(home, 'openSelectedDay')
  await app.settle()
  const writesBeforeInlineDel = writeCalls(app).length
  for (const dismissal of sheetDismissals(app, home)) {
    const pending = app.dispatch(home, 'onDayMemoryDeleteTap', {
      timeStamp: 100,
      currentTarget: { dataset: { id: 'm-d2-early', revision: app.rendered(home).selectedDayDetail.revision } }
    })
    await app.settle()
    const sheet = app.rendered(home)
    assert.equal(sheet.confirmationPhase, 'open')
    assert.match(sheet.confirmationDateText, new RegExp(`第 1${NBSP}次`))
    assert.equal(sheet.confirmationContent, '删除后各同步设备都将移除这条记录')
    assertNoComplianceLeak(sheet.confirmationContent, `Home quick-delete (${dismissal.name})`)
    await dismissal.run()
    await app.advance(200)
    await pending
    await app.settle()
    assert.equal(writeCalls(app).length, writesBeforeInlineDel, `Home quick-delete ${dismissal.name} must perform 0 writes`)
  }

  app.cloud.when({ name: 'dataOp', data: { action: 'remove', collection: 'memories' } }).replyOnce({ code: 0 })
  const delOneOfTwo = app.dispatch(home, 'onDayMemoryDeleteTap', {
    timeStamp: 200,
    currentTarget: { dataset: { id: 'm-d2-early', revision: app.rendered(home).selectedDayDetail.revision } }
  })
  await app.settle()
  await app.dispatch(home, 'onConfirmationAction', { timeStamp: 300, currentTarget: { dataset: { action: 'confirm' } } })
  await app.advance(200)
  await delOneOfTwo
  await app.settle()
  assert.equal(app.rendered(home).dayActionsVisible, true, 'deleting 1 of 2 keeps day detail open')
  assert.deepEqual(app.rendered(home).selectedDayDetail.memories.map(m => [m.recordId, m.sequenceLabel]), [
    ['m-d2-late', undefined]
  ])
  await app.dispatch(home, 'closeDayActions')
  await app.advance(200)

  // Story 14: Deleting sole record on 2026-06-10 auto-closes day sheet back to calendar
  await app.dispatch(home, 'onDayTap', { currentTarget: { dataset: { date: '2026-06-10' } } })
  await app.settle()
  await app.dispatch(home, 'openSelectedDay')
  await app.settle()
  app.cloud.when({ name: 'dataOp', data: { action: 'remove', collection: 'memories' } }).replyOnce({ code: 0 })
  const delSole = app.dispatch(home, 'onDayMemoryDeleteTap', {
    timeStamp: 400,
    currentTarget: { dataset: { id: 'm-sole-jun', revision: app.rendered(home).selectedDayDetail.revision } }
  })
  await app.settle()
  await app.dispatch(home, 'onConfirmationAction', { timeStamp: 500, currentTarget: { dataset: { action: 'confirm' } } })
  await app.advance(200)
  await delSole
  await app.advance(200)
  await app.settle()
  assert.equal(app.rendered(home).dayActionsMounted, false, 'deleting sole record auto-closes dayActions sheet')
  assert.equal(dayCell(home, '2026-06-10').isMemory, false)

  // Story 13: Record tab Memory segment -> collapsed May header has zero excerpt, rows show 第 N 次 / 日期打点
  listRoute(app, 'memories').reply(await backend.list('memories'))
  app.wx.switchTab({ url: '/pages/period/period' })
  await app.settle()
  const recordTab = app.currentPage
  await app.dispatch(recordTab, 'selectSegment', { currentTarget: { dataset: { segment: 'memory' } } })
  await app.settle()

  const mayGroup = app.rendered(recordTab).memoryGroups.find(g => g.key === '2026-05')
  assert.ok(mayGroup)
  assert.equal(mayGroup.expanded, false)
  assert.equal(Object.hasOwn(mayGroup, 'excerpt'), false, 'collapsed month header must omit excerpt')
  assert.equal(mayGroup.title, `2026年5月 · 1${NBSP}次`)

  const juneGroup = app.rendered(recordTab).memoryGroups.find(g => g.key === '2026-06')
  const june18Row = juneGroup.records.find(r => r.dayLabel === `6月18${WJ}日`)
  const june03Row = juneGroup.records.find(r => r.dayLabel === `6月3${WJ}日`)
  assert.equal(june18Row.sequenceLabel, `第 1${NBSP}次`)
  assert.equal(june03Row.sequenceLabel, undefined, 'single-entry row renders 日期打点 in WXML without sequenceLabel')
  assertNoComplianceLeak(app.rendered(recordTab), 'Record tab Memory segment')
})

// ============================================================================
// Stories 18-20, 22-24: Settings neutral multi-device UI, 4 help topics,
// pure-clipboard whitelisted JSON export, leave/archive/recover full history,
// room-switch stale-submit abort, legacy Chinese error compat & static guard
// ============================================================================

test('Stories 18-20, 22-24: Settings neutral sync UI, 4 help topics, pure-clipboard whitelisted export, leave/archive/recover, stale-room abort, legacy Chinese errors & same-build compliance guard', async t => {
  assert.match(settingsWxml, /云端同步/)
  assert.match(settingsWxml, /我的同步码/)
  assert.match(settingsWxml, /重新同步数据/)

  const fixture = createPersonalComplianceFixture({ roomStatus: 'paired' })
  const backend = createCloudBackend(fixture, DEVICE_A)
  const cloudPeriods = await backend.list('periods')
  const cloudMemories = await backend.list('memories')

  // Simulate legacy-server export list that still returns `note` and `createdByMe` (Story 20 & 22)
  const legacyExportPeriods = cloudPeriods.data.map(p => ({ ...p, note: '旧服务端经期导出备注-必须裁剪', createdByMe: true }))
  const legacyExportMemories = cloudMemories.data.map(m => ({ ...m, note: '旧服务端欢乐时光导出备注-必须裁剪', createdByMe: false }))

  const app = createMiniProgram({
    now: `${TODAY}T12:00:00+08:00`,
    storage: { roomCode: ROOM_CODE },
    windowInfo: { windowWidth: 390, windowHeight: 844, screenWidth: 390, screenHeight: 844, pixelRatio: 3 }
  })
  t.after(() => app.teardown())

  app.cloud.when('getMyRoom').replyOnce({ code: 0, room: { roomCode: ROOM_CODE, status: 'waiting' } })
  const settings = app.launch('/pages/settings/settings')
  await app.settle()

  assert.equal(settings.onShareAppMessage, undefined)
  assert.equal(settings.onShareTimeline, undefined)
  assert.ok((app.platformCalls.hideShareMenu || []).length >= 1)
  assert.equal((app.platformCalls.showShareMenu || []).length, 0)
  assert.equal(app.rendered(settings).roomMemberLabel, '单端使用')

  // Transition to paired on resync -> badge updates to "已多端同步"
  app.cloud.when('getMyRoom').reply({ code: 0, room: { roomCode: ROOM_CODE, status: 'paired' } })
  const resyncTask = app.dispatch(settings, 'clearData')
  await app.settle()
  await app.dispatch(settings, 'onConfirmationAction', { currentTarget: { dataset: { action: 'confirm' } } })
  await app.advance(200)
  await resyncTask
  await app.settle()
  assert.equal(app.rendered(settings).roomMemberLabel, '已多端同步')

  // Verify 4 neutral help topics
  assert.deepEqual(
    app.rendered(settings).helpTopics.map(topic => topic.title),
    ['云端同步与同步码', '记录经期与欢乐时光', '预测与日历标记', '数据同步与备份']
  )
  assertNoComplianceLeak(app.rendered(settings).helpTopics, 'Settings helpTopics')

  // Story 20: Confirm export -> whitelisted structured JSON copied directly to clipboard, zero shareFileMessage, zero temp files
  listRoute(app, 'periods').reply({ code: 0, data: legacyExportPeriods, roomStatus: 'paired' })
  listRoute(app, 'memories').reply({ code: 0, data: legacyExportMemories, roomStatus: 'paired' })
  const exportTask = tapExport(app, settings)
  await app.settle()
  assert.match(app.rendered(settings).confirmationContent, /复制到剪贴板/)
  await app.dispatch(settings, 'onConfirmationAction', { currentTarget: { dataset: { action: 'confirm' } } })
  await app.advance(200)
  await exportTask
  await app.settle()

  assert.equal((app.platformCalls.shareFileMessage || []).length, 0, 'export must never call wx.shareFileMessage')
  assert.equal(app.files.length, 0, 'export must never write temp files for file sharing')
  assert.equal(app.wx.toasts.at(-1).title, '已复制到剪贴板')
  const exported = JSON.parse(app.clipboard.at(-1))
  assert.equal(exported.periods.length, legacyExportPeriods.length)
  assert.equal(exported.memories.length, legacyExportMemories.length)
  for (const period of exported.periods) {
    assert.equal(Object.hasOwn(period, 'note'), false, 'exported period must omit legacy note')
    assert.equal(Object.hasOwn(period, 'createdByMe'), false, 'exported period must omit createdByMe')
    assert.ok(Object.keys(period).every(k => ['_id', 'startDate', 'endDate', 'status', 'duration', 'flow', 'symptoms'].includes(k)))
  }
  for (const memory of exported.memories) {
    assert.deepEqual(Object.keys(memory).sort(), ['_id', 'date'])
  }
  assertNoComplianceLeak(app.clipboard.at(-1), 'Exported clipboard JSON')

  // Story 19: Leave room -> archive empty room -> re-create sync space restores original room & full structured history
  app.cloud.when('leaveRoom').replyOnce({ code: 0, removedCount: 1, archivedCount: 1 })
  app.cloud.when('getMyRoom').replyOnce({ code: 1, msg: '未加入任何房间', errorCode: 'NO_ACTIVE_ROOM' })
  const leaveTask = app.dispatch(settings, 'unbind')
  await app.settle()
  assertNoComplianceLeak(app.rendered(settings).confirmationContent, 'Settings leave confirmation')
  await app.dispatch(settings, 'onConfirmationAction', { currentTarget: { dataset: { action: 'confirm' } } })
  await app.advance(200)
  await leaveTask
  await app.settle()

  const bindAfterLeave = app.currentPage
  assert.equal(bindAfterLeave.route, 'pages/bind/bind')
  assert.match(app.rendered(bindAfterLeave).leaveRecoveryNotice, /原来的同步空间已归档保存，点「新建同步空间」即可恢复/)

  // Recover archived room via "新建同步空间"
  app.cloud.when('createRoom').replyOnce({ code: 0, room: { roomCode: ROOM_CODE, status: 'waiting' } })
  listRoute(app, 'periods').reply(cloudPeriods)
  listRoute(app, 'memories').reply(cloudMemories)
  await app.dispatch(bindAfterLeave, 'switchTab', { currentTarget: { dataset: { tab: 'create' } } })
  await app.dispatch(bindAfterLeave, 'createRoom')
  await app.settle()
  const totalExpected = cloudPeriods.data.length + cloudMemories.data.length
  assert.equal(app.rendered(bindAfterLeave).roomCode, ROOM_CODE)
  assert.equal(app.rendered(bindAfterLeave).restoredNotice, `已恢复原来的同步空间和 ${totalExpected}${NBSP}条记录`)

  await app.dispatch(bindAfterLeave, 'goHome')
  await app.settle()
  const restoredHome = app.currentPage
  assert.equal(dayCell(restoredHome, '2026-06-03').isPeriod, true)
  assert.equal(dayCell(restoredHome, '2026-06-19').memoryCountLabel, '9+')

  // Story 23 (part 1): Room-switch while edit form is open aborts stale submission with zero writes
  listRoute(app, 'periods', 'OTH999').reply({ code: 0, data: [], roomStatus: 'waiting' })
  listRoute(app, 'memories', 'OTH999').reply({ code: 0, data: [], roomStatus: 'waiting' })
  app.wx.navigateTo({ url: '/pages/memory/edit/edit?date=2026-06-22' })
  await app.settle()
  const staleEditor = app.currentPage
  await app.dispatch(staleEditor, 'increaseCount')
  await app.settle()
  app.storage.roomCode = 'OTH999'
  const writesBeforeStale = writeCalls(app).length
  await app.dispatch(staleEditor, 'save')
  await app.settle()
  assert.equal(writeCalls(app).length, writesBeforeStale, 'room change must abort stale edit submission with 0 writes')
  assert.equal(app.currentPage, restoredHome)

  // Story 23 (part 2): Legacy Chinese room error messages from existing cloud functions are still recognized and presented neutrally
  for (const legacyMsg of ['无权访问该房间', '未加入任何房间', '未加入该房间', '房间不存在']) {
    assert.equal(roomAccessOutcome.isStaleRoomFailure({ code: -1, msg: legacyMsg }), true, `must recognize legacy msg "${legacyMsg}"`)
    const presented = roomAccessOutcome.presentUserFailure(legacyMsg, { error() {} })
    assert.match(presented, /同步空间/)
    assertNoComplianceLeak(presented, `presented legacy error "${legacyMsg}"`)
  }
  const rebindPresentation = roomAccessOutcome.presentRoomAccessFailure(
    { kind: 'room-repair', repair: { kind: 'success', bound: false, roomCode: '' } },
    'home'
  )
  assert.equal(rebindPresentation.action, 'bind')
  assert.match(rebindPresentation.title, /同步空间/)
  assertNoComplianceLeak(rebindPresentation, 'rebind presentation')

  // Story 24: Same-build static personal compliance guard passes with zero violations
  const packaged = loadPackagedFiles(repoRoot, { tracked: process.env.MINMIN_VERIFY_TRACKED === '1' })
  const compliance = scanPersonalCompliance(packaged)
  assert.equal(compliance.ok, true, formatComplianceViolations(compliance.violations))
  assert.deepEqual(compliance.violations, [])
  assert.equal(readRaw('pages/memory/edit/edit.wxml').includes('<textarea'), false)
  assert.equal(readRaw('pages/period/edit/edit.wxml').includes('<textarea'), false)
})
