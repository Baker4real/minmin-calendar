const assert = require('node:assert/strict')
const test = require('node:test')

const { createDataOpHandler } = require('../cloudfunctions/dataOp/dataOpHandler')
const { createRoomRecords } = require('../cloudfunctions/dataOp/roomRecords')
const { drawMonthlyVinyl } = require('../pages/index/monthlyVinyl')
const { computeCalendarRowHeight } = require('../utils/calendarRowHeight')
const { buildHomeCalendarState } = require('../utils/homeCalendarState')
const { memoryNoteMinHeightPx } = require('../utils/memoryEditorLayout')
const { buildDraftKey } = require('../utils/recordDraft')
const { contrastRatio } = require('./contrast')
const { createCloudDatabase } = require('./helpers/cloudDatabase')
const { createMiniProgram } = require('./helpers/miniProgram')
const { changeEditorDate } = require('./helpers/recordPages')
const { readRaw, readSource } = require('./sourceFiles')
const { evaluateWxmlExpression, renderWxmlAttribute, wxmlOpeningTags } = require('./wxmlTemplate')

const ROOM_CODE = 'HAPPY2'
const MEMBER = 'member-me'
const PARTNER = 'member-ta'
const TODAY = '2026-06-22'
const NBSP = '\u00a0'
const WJ = '\u2060'

const indexTags = wxmlOpeningTags(readSource('pages/index/index.wxml'))
const rawIndexTags = wxmlOpeningTags(readRaw('pages/index/index.wxml'))
const memoryEditTags = wxmlOpeningTags(readSource('pages/memory/edit/edit.wxml'))
const rawMemoryEditWxml = readRaw('pages/memory/edit/edit.wxml')
const periodTabWxml = readSource('pages/period/period.wxml')

/**
 * Single cohesive synthetic paired-Room fixture shared across all 24 User Stories of #347:
 * - Periods: May 4..8 + June 1..5 (28-day cycle -> predicts June 29; June 3 overlaps single memory)
 * - Memories in June 2026:
 *   - 2026-06-03: 1 entry (coexists with silk period band)
 *   - 2026-06-10: 1 entry (wrong-date sole record for empty-day auto-close)
 *   - 2026-06-12: 2 entries (reverse _id vs createdAt order + whitespace note -> 未写正文)
 *   - 2026-06-18: 9 entries (2 legacy missing/invalid createdAt -> _id fallback + 7 timestamped)
 *   - 2026-06-19: 10 entries (Dragon Boat Festival 端午 + ♥9+ coexistence)
 * - Older months:
 *   - 2026-05-15: 1 entry (wrong-date sole May record for date-move & empty-month pruning)
 *   - 2026-04-18: 1 entry (stays behind after May is emptied)
 * - Empty past day: 2026-06-16; Today: 2026-06-22; Future day: 2026-06-28; Predict day: 2026-06-29.
 */
function createPairedHappyTimeFixture() {
  const room = {
    _id: 'room-happy2',
    roomCode: ROOM_CODE,
    createdBy: MEMBER,
    partnerOpenid: PARTNER,
    status: 'paired'
  }
  const periods = [
    {
      _id: 'p-may',
      roomCode: ROOM_CODE,
      createdBy: MEMBER,
      createdAt: '2026-05-04T09:00:00.000Z',
      startDate: '2026-05-04',
      endDate: '2026-05-08',
      status: 'known-end',
      duration: 5,
      flow: 'normal',
      symptoms: ['tired'],
      note: '五月周期平稳'
    },
    {
      _id: 'p-jun',
      roomCode: ROOM_CODE,
      createdBy: PARTNER,
      createdAt: '2026-06-01T08:00:00.000Z',
      startDate: '2026-06-01',
      endDate: '2026-06-05',
      status: 'known-end',
      duration: 5,
      flow: 'heavy',
      symptoms: ['cramps'],
      note: '六月初经期注意保暖'
    }
  ]

  // Deliberately stored out of chronological order to prove cloud dataOp sorting.
  const nineDayTimestamped = Array.from({ length: 7 }, (_, i) => {
    const seq = i + 3
    return {
      _id: `m-d9-${String(10 - seq).padStart(2, '0')}`,
      roomCode: ROOM_CODE,
      createdBy: seq % 2 === 0 ? PARTNER : MEMBER,
      createdAt: new Date(Date.UTC(2026, 5, 18, 8, seq * 10, 0)).toISOString(),
      date: '2026-06-18',
      note: seq === 3 ? '十八日有字记录' : ''
    }
  })

  const tenDayDocs = Array.from({ length: 10 }, (_, i) => ({
    _id: `m-d10-${String(10 - i).padStart(2, '0')}`,
    roomCode: ROOM_CODE,
    createdBy: i % 2 === 0 ? MEMBER : PARTNER,
    createdAt: new Date(Date.UTC(2026, 5, 19, 9, i * 12, 0)).toISOString(),
    date: '2026-06-19',
    note: i === 0 ? '端午首次记事' : i === 9 ? '端午末次记事' : ''
  }))

  const memories = [
    {
      _id: 'm-d2-a-late',
      roomCode: ROOM_CODE,
      createdBy: PARTNER,
      createdAt: '2026-06-12T20:15:00.000Z',
      date: '2026-06-12',
      note: '   \n\t '
    },
    {
      _id: 'm-d2-z-early',
      roomCode: ROOM_CODE,
      createdBy: MEMBER,
      createdAt: '2026-06-12T08:30:00.000Z',
      date: '2026-06-12',
      note: '清晨旧书店'
    },
    {
      _id: 'm-d1',
      roomCode: ROOM_CODE,
      createdBy: MEMBER,
      createdAt: '2026-06-03T19:00:00.000Z',
      date: '2026-06-03',
      note: '雨天热可可'
    },
    {
      _id: 'm-wrong-jun',
      roomCode: ROOM_CODE,
      createdBy: MEMBER,
      createdAt: '2026-06-10T18:00:00.000Z',
      date: '2026-06-10',
      note: '误记到十号的独条'
    },
    {
      _id: 'm-d9-leg-b',
      roomCode: ROOM_CODE,
      createdBy: PARTNER,
      createdAt: 'invalid-date',
      date: '2026-06-18',
      note: ''
    },
    {
      _id: 'm-d9-leg-a',
      roomCode: ROOM_CODE,
      createdBy: MEMBER,
      date: '2026-06-18',
      note: '旧记录甲'
    },
    ...nineDayTimestamped.slice().reverse(),
    ...tenDayDocs.slice().reverse(),
    {
      _id: 'm-wrong-may',
      roomCode: ROOM_CODE,
      createdBy: PARTNER,
      createdAt: '2026-06-12T07:00:00.000Z',
      date: '2026-05-15',
      note: '记错到五月的晚饭'
    },
    {
      _id: 'm-apr',
      roomCode: ROOM_CODE,
      createdBy: MEMBER,
      createdAt: '2026-04-18T18:00:00.000Z',
      date: '2026-04-18',
      note: '四月樱花步道'
    }
  ]

  return { room, periods, memories, today: TODAY }
}

function createCloudBackend(fixture = createPairedHappyTimeFixture()) {
  let seq = 0
  const db = createCloudDatabase({
    rooms: [fixture.room],
    periods: fixture.periods,
    memories: fixture.memories
  })
  const records = createRoomRecords({
    db,
    serverDate: () => new Date(Date.UTC(2026, 5, 22, 12, seq += 1, 0)).toISOString(),
    today: fixture.today,
    getOpenid: () => MEMBER
  })
  const handler = createDataOpHandler({
    getWXContext: () => ({ OPENID: MEMBER }),
    db,
    records
  })
  return { handler, db }
}

async function listFromCloud(fixture) {
  const { handler, db } = createCloudBackend(fixture)
  const periodsRes = await handler({ action: 'list', collection: 'periods', roomCode: ROOM_CODE })
  const memoriesRes = await handler({ action: 'list', collection: 'memories', roomCode: ROOM_CODE })
  return { handler, db, periodsRes, memoriesRes }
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

function attachRecordingVinylCanvas(app, { width = 390, fail = false } = {}) {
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
            app.wx.nextTick(() => fn(fail ? [null] : [{ node: canvas, width: size, height: size }]))
          }
        })
      }
    }
    return query
  }
  return { commands, canvas }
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
      shapes.push({
        op,
        color: op === 'fill' ? fillStyle : strokeStyle,
        alpha,
        lineWidth,
        curves: current.curves,
        ops: current.ops
      })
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

test('Stories S1-S8: cloud chronological ordering, calendar multi-counts/ARIA/legend, 320px geometry, monthly vinyl badges/fallback & record-tab order/sequence/pruning', async t => {
  const fixture = createPairedHappyTimeFixture()
  const { handler, db, periodsRes, memoriesRes } = await listFromCloud(fixture)

  // S6 & S7 (cloud dataOp seam): createdAt chronological order + legacy _id fallback + no createdAt leakage
  assert.equal(periodsRes.code, 0)
  assert.equal(memoriesRes.code, 0)
  assert.equal(memoriesRes.roomStatus, 'paired')
  assert.deepEqual(
    memoriesRes.data.filter(m => m.date === '2026-06-12').map(m => m._id),
    ['m-d2-z-early', 'm-d2-a-late'],
    'same-day memories sort by createdAt ascending even when _id order is reversed'
  )
  assert.deepEqual(
    memoriesRes.data.filter(m => m.date === '2026-06-18').map(m => m._id),
    ['m-d9-leg-a', 'm-d9-leg-b', 'm-d9-07', 'm-d9-06', 'm-d9-05', 'm-d9-04', 'm-d9-03', 'm-d9-02', 'm-d9-01'],
    'missing/invalid createdAt legacy records fall back deterministically to _id asc before timestamped entries'
  )
  assert.deepEqual(
    memoriesRes.data.filter(m => m.date === '2026-06-19').map(m => m._id),
    ['m-d10-10', 'm-d10-09', 'm-d10-08', 'm-d10-07', 'm-d10-06', 'm-d10-05', 'm-d10-04', 'm-d10-03', 'm-d10-02', 'm-d10-01']
  )
  for (const rec of memoriesRes.data) {
    assert.deepEqual(Object.keys(rec).sort(), ['_id', 'createdByMe', 'date'])
  }
  const cloudSerialized = JSON.stringify(memoriesRes.data)
  for (const secret of ['"note"', '"createdAt"', '"createdBy"', '"roomCode"', MEMBER, PARTNER, ROOM_CODE]) {
    assert.equal(cloudSerialized.includes(secret), false, `client projection must omit ${secret}`)
  }

  // Launch Home with cloud-ordered paired data
  const app = createMiniProgram({
    now: `${TODAY}T12:00:00+08:00`,
    storage: { roomCode: ROOM_CODE },
    selectors: { '.vinyl-frame': { left: 50, top: 140, width: 200, height: 200 } },
    windowInfo: { windowWidth: 390, windowHeight: 844, screenWidth: 390, screenHeight: 844, pixelRatio: 3 }
  })
  t.after(() => app.teardown())
  const vinylCapture = attachRecordingVinylCanvas(app, { width: 390 })

  listRoute(app, 'periods').reply({ code: 0, data: periodsRes.data, roomStatus: 'paired' })
  listRoute(app, 'memories').reply({ code: 0, data: memoriesRes.data, roomStatus: 'paired' })

  const home = app.launch('/pages/index/index')
  await app.settle()

  // S1: Calendar cell counts (♥ / ♥2 / ♥9 / ♥9+)
  assert.equal(dayCell(home, '2026-06-03').isPeriod, true)
  assert.equal(dayCell(home, '2026-06-03').isMemory, true)
  assert.equal(dayCell(home, '2026-06-03').memoryCountLabel, '', '1 memory renders single heart only')
  assert.equal(dayCell(home, '2026-06-12').memoryCountLabel, '2', '2 memories render ♥2')
  assert.equal(dayCell(home, '2026-06-18').memoryCountLabel, '9', '9 memories render ♥9')
  assert.equal(dayCell(home, '2026-06-19').memoryCountLabel, '9+', '10 memories cap at ♥9+')

  // S3: Privacy-safe exact ARIA count (10 条, NOT 9+; zero private notes or author names)
  assert.match(dayCell(home, '2026-06-12').ariaLabel, new RegExp(`欢乐时光 2${NBSP}条`))
  assert.match(dayCell(home, '2026-06-18').ariaLabel, new RegExp(`欢乐时光 9${NBSP}条`))
  assert.match(dayCell(home, '2026-06-19').ariaLabel, new RegExp(`欢乐时光 10${NBSP}条`))
  assert.doesNotMatch(dayCell(home, '2026-06-19').ariaLabel, /9\+/, 'ARIA speaks exact count, never 9+')
  for (const cell of home.data.days) {
    assert.doesNotMatch(cell.ariaLabel || '', /清晨旧书店|雨天热可可|端午首次|我记的|TA 记的/, 'calendar ARIA never leaks note or author')
  }
  await app.dispatch(home, 'onDayTap', { currentTarget: { dataset: { date: '2026-06-19' } } })
  await app.settle()
  assert.equal(home.data.selectedDaySummary, `欢乐时光 10${NBSP}条`)
  assert.doesNotMatch(home.data.selectedDayAriaLabel, /端午首次|我记的|TA 记的/)

  // S2: Legend updates memory copy and sample to multi-count heart
  await app.dispatch(home, 'openLegendSheet')
  await app.settle()
  const memLegend = home.data.legendItems.find(item => item.key === 'memory')
  assert.ok(memLegend)
  assert.equal(memLegend.memoryCount, 2)
  assert.equal(memLegend.memoryCountLabel, '2')
  assert.match(memLegend.text, /一颗心.*次数.*9\+/)
  await app.dispatch(home, 'closeInfoSheet')
  await app.advance(200)

  // S4: 320px narrow-screen geometry coexistence (holiday/workday/silk/lunar/predict + ♥2 / ♥9+)
  for (const width of [320, 375, 390, 430]) {
    const compactShort = { viewportWidth: width, viewportHeight: 580, navBarHeightPx: 64, density: 'compact' }
    const fixtureRow = computeCalendarRowHeight({ ...compactShort, days: home.data.days })
    assert.equal(fixtureRow.infoMerged, false, `${width}px June 2026 (端午 + ♥9+ on June 19) falls back to regular 3-row compact`)
    assert.ok(fixtureRow.heightPx >= 44, `${width}px row height preserves 44px touch floor`)

    const fullRow = computeCalendarRowHeight({
      viewportWidth: width,
      viewportHeight: 580,
      navBarHeightPx: 64,
      density: 'full',
      days: home.data.days
    })
    assert.equal(fullRow.infoMerged, false, `${width}px full density never squeezes lunar + silk + ♥9+`)
    assert.ok(fullRow.heightPx >= Math.round(159 * width / 750 * 100) / 100 - 0.1)

    // Predict + ♥9+ marks-only coexistence fits merged row & activates crowded-wide WXML classes
    const predictTen = buildHomeCalendarState({
      year: 2026,
      month: 5,
      today: TODAY,
      periods: periodsRes.data,
      memories: Array.from({ length: 10 }, (_, i) => ({ _id: `p9p-${i}`, date: '2026-06-29', note: '' }))
    })
    const predictTenCell = predictTen.days.find(d => d.date === '2026-06-29')
    assert.equal(predictTenCell.isPredict, true)
    assert.equal(predictTenCell.memoryCountLabel, '9+')
    const marksNode = indexTags.find(node => (node.attrs.class || '').startsWith('day-marks'))
    assert.ok(marksNode, 'expected .day-marks template node')
    const marksClass = renderWxmlAttribute(marksNode.attrs.class, { item: predictTenCell })
    assert.match(marksClass, /\bday-marks-crowded\b/)
    assert.match(marksClass, /\bday-marks-crowded-wide\b/)
    const marksOnlyRow = computeCalendarRowHeight({ ...compactShort, days: predictTen.days })
    assert.equal(marksOnlyRow.infoMerged, true, `${width}px ♥9+ + 预 (marks-only) fits merged row`)

    // Workday (调休) + ♥2 fits merged; Workday + ♥9+ falls back to 3-row compact
    const workdayTwoDays = home.data.days.map(d =>
      d.date === '2026-06-15' ? { ...d, isWorkday: true, isMemory: true, memoryCount: 2, memoryCountLabel: '2' }
        : { ...d, holidayName: '', holidayShortName: '', isHoliday: false, isWorkday: false, isMemory: false, memoryCount: 0, memoryCountLabel: '' }
    )
    assert.equal(computeCalendarRowHeight({ ...compactShort, days: workdayTwoDays }).infoMerged, true, `${width}px 调休 + ♥2 fits merged`)
    const workdayTenDays = workdayTwoDays.map(d =>
      d.date === '2026-06-15' ? { ...d, memoryCount: 10, memoryCountLabel: '9+' } : d
    )
    assert.equal(computeCalendarRowHeight({ ...compactShort, days: workdayTenDays }).infoMerged, false, `${width}px 调休 + ♥9+ falls back to 3-row`)
  }

  // S5: Monthly Vinyl single heart anchor + high-contrast vector badges (2 / 9 / 9+) + scrub & step + canvas-failure fallback
  await app.dispatch(home, 'openMonthlyRecap', { currentTarget: { dataset: { revision: home.data.recapEntryRevision } } })
  await app.settle()
  const recap = () => app.rendered(home).monthlyRecap
  assert.equal(recap().vinylReady, true)
  assert.deepEqual(recap().vinyl.hearts, [
    { day: 3, count: 1 },
    { day: 10, count: 1 },
    { day: 12, count: 2 },
    { day: 18, count: 9 },
    { day: 19, count: 10 }
  ])
  assert.doesNotMatch(JSON.stringify(vinylCapture.commands), /fillText|strokeText|清晨旧书店|端午首次/)
  const shapes = collectCanvasShapes(vinylCapture.commands)
  const heartFills = shapes.filter(s => s.op === 'fill' && s.color === '#9DE2CF' && s.curves === 2)
  assert.equal(heartFills.length, 5, '5 distinct heart dates draw strictly 5 heart anchors for 23 memories')
  const badgeRims = shapes.filter(s => s.op === 'stroke' && s.color === '#9DE2CF' && s.alpha === 1 && s.lineWidth >= 2)
  assert.equal(badgeRims.length, 3, 'only days with count >= 2 (2, 9, 9+) draw vector count pills')
  assert.ok(contrastRatio('#E3F3EB', '#0A1B1B') >= 4.5, 'vinyl pearl vector digit meets >=4.5:1 on jade pill')

  // Verify drawMonthlyVinyl directly produces distinct vector geometry for 2, 9, 9+
  const badgeSignature = count => {
    const cmds = []
    const ctx = new Proxy({}, {
      get: (_, k) => (...a) => cmds.push([k, ...a]),
      set: (_, k, v) => { cmds.push(['=', k, v]); return true }
    })
    drawMonthlyVinyl({ node: { width: 0, height: 0, getContext: () => ctx }, width: 265 }, 3, {
      year: 2026, month: 5, dayCount: 30, arcs: [], hearts: [{ day: 12, count }]
    })
    return JSON.stringify(collectCanvasShapes(cmds).filter(s => s.op === 'stroke' && s.color === '#E3F3EB' && s.alpha === 1))
  }
  assert.equal(new Set([badgeSignature(2), badgeSignature(9), badgeSignature(10)]).size, 3)

  // Scrub to day 12 -> 第 1 次, step -> 第 2 次; scrub to day 19 -> 第 1 次, step -> 第 2 次 -> back
  const rev = recap().revision
  await home.seekRecap({ revision: rev, day: 12 })
  await app.settle()
  assert.match(recap().cursor.label, new RegExp(`第 1${NBSP}次，未写正文`))
  await app.dispatch(home, 'stepRecap', { currentTarget: { dataset: { step: 1, revision: rev } } })
  await app.settle()
  assert.equal(recap().cursor.day, 12)
  assert.match(recap().cursor.label, new RegExp(`第 2${NBSP}次，未写正文`))

  await home.seekRecap({ revision: rev, day: 19 })
  await app.settle()
  assert.match(recap().cursor.label, new RegExp(`第 1${NBSP}次，未写正文`))
  await app.dispatch(home, 'stepRecap', { currentTarget: { dataset: { step: 1, revision: rev } } })
  await app.settle()
  assert.equal(recap().cursor.day, 19)
  assert.match(recap().cursor.label, new RegExp(`第 2${NBSP}次，未写正文`))
  await app.dispatch(home, 'stepRecap', { currentTarget: { dataset: { step: -1, revision: rev } } })
  await app.settle()
  assert.match(recap().cursor.label, new RegExp(`第 1${NBSP}次，未写正文`))

  await app.dispatch(home, 'closeInfoSheet')
  await app.advance(200)

  // Canvas-failure fallback preserves full text recap and same-day sequential stepping
  const fallbackApp = createMiniProgram({
    now: `${TODAY}T12:00:00+08:00`,
    storage: { roomCode: ROOM_CODE },
    windowInfo: { windowWidth: 390, windowHeight: 844, screenWidth: 390, screenHeight: 844, pixelRatio: 3 }
  })
  t.after(() => fallbackApp.teardown())
  attachRecordingVinylCanvas(fallbackApp, { width: 390, fail: true })
  listRoute(fallbackApp, 'periods').reply({ code: 0, data: periodsRes.data, roomStatus: 'paired' })
  listRoute(fallbackApp, 'memories').reply({ code: 0, data: memoriesRes.data, roomStatus: 'paired' })
  const fbHome = fallbackApp.launch('/pages/index/index')
  await fallbackApp.settle()
  await fallbackApp.dispatch(fbHome, 'openMonthlyRecap', { currentTarget: { dataset: { revision: fbHome.data.recapEntryRevision } } })
  await fallbackApp.settle()
  const fbRecap = fallbackApp.rendered(fbHome).monthlyRecap
  assert.equal(fbRecap.vinyl, null, 'canvas failure cleanly falls back to text-only recap')
  assert.equal(fbRecap.highlightItems.length, 24, '1 period + 23 June memories remain readable')
  assert.ok(fbRecap.highlightItems.some(item => item.text.includes(`第 2${NBSP}次，未写正文`)))
  await fallbackApp.dispatch(fbHome, 'stepRecap', { currentTarget: { dataset: { step: 1, revision: fbRecap.revision } } })
  await fallbackApp.settle()
  assert.equal(fallbackApp.rendered(fbHome).monthlyRecap.cursor.index, 1)
  fallbackApp.teardown()

  // S6, S7, S8: Record tab chronological intra-day order, paired authors, unified 未写正文, local add matching cloud refresh, dynamic sequence recomputation & empty-month choice pruning
  app.wx.switchTab({ url: '/pages/period/period' })
  await app.settle()
  const recordTab = app.currentPage
  await app.dispatch(recordTab, 'selectSegment', { currentTarget: { dataset: { segment: 'memory' } } })
  await app.settle()

  assert.match(periodTabWxml, /<view wx:if="\{\{!item\.note\}\}" class="memory-no-note">未写正文<\/view>/)
  const juneGroup = () => app.rendered(recordTab).memoryGroups.find(g => g.key === '2026-06')
  const june12Rows = () => juneGroup().records.filter(r => r.dayLabel === `6月12${WJ}日`)
  assert.deepEqual(
    june12Rows().map(r => [r._id, r.sequenceLabel, r.authorLabel, r.note]),
    [
      ['m-d2-z-early', `第 1${NBSP}次`, '我记的', ''],
      ['m-d2-a-late', `第 2${NBSP}次`, 'TA 记的', '']
    ],
    'Record tab renders chronological intra-day order with paired authors and note-free cloud projection'
  )

  // Local add on 2026-06-12 places new entry as 第 3 次 immediately, matching subsequent cloud dataOp refresh (S7)
  const cloudAdd = await handler({
    action: 'add',
    collection: 'memories',
    roomCode: ROOM_CODE,
    data: { date: '2026-06-12', note: '夜宵甜汤' }
  })
  assert.equal(cloudAdd.code, 0)
  const refreshedAfterAdd = await handler({ action: 'list', collection: 'memories', roomCode: ROOM_CODE })
  app.wx.switchTab({ url: '/pages/index/index' })
  await app.settle()
  await app.dispatch(home, 'onDayTap', { currentTarget: { dataset: { date: '2026-06-12' } } })
  await app.settle()
  await app.dispatch(home, 'openSelectedDay')
  await app.settle()
  app.cloud.when({ name: 'dataOp', data: { action: 'add', collection: 'memories' } }).replyOnce(cloudAdd)
  await app.dispatch(home, 'onDayActionTap', {
    currentTarget: { dataset: { action: 'quick-memory', revision: app.rendered(home).selectedDayDetail.revision } }
  })
  await app.settle()
  const localOrder = app.rendered(home).selectedDayDetail.memories.map(m => [m.recordId, m.sequenceLabel])
  assert.deepEqual(localOrder, [
    ['m-d2-z-early', `第 1${NBSP}次`],
    ['m-d2-a-late', `第 2${NBSP}次`],
    [cloudAdd.id, `第 3${NBSP}次`]
  ])
  await app.dispatch(home, 'closeDayActions')
  await app.advance(200)

  // Cloud refresh returns the exact same chronological order
  listRoute(app, 'memories').replyOnce({ code: 0, data: refreshedAfterAdd.data, roomStatus: 'paired' })
  home.onPullDownRefresh()
  await app.settle()
  await app.dispatch(home, 'openSelectedDay')
  await app.settle()
  assert.deepEqual(
    app.rendered(home).selectedDayDetail.memories.map(m => [m.recordId, m.sequenceLabel]),
    localOrder,
    'cloud refresh matches local add chronological order identically'
  )

  // S8: Delete 1st of 3 -> remaining 2 recompute to 第 1 次 / 第 2 次 preserving authors; delete another -> drops sequence
  app.cloud.when({ name: 'dataOp', data: { action: 'remove', collection: 'memories' } }).replyOnce({ code: 0 })
  const delFirst = app.dispatch(home, 'onDayMemoryDeleteTap', {
    timeStamp: 100,
    currentTarget: { dataset: { id: 'm-d2-z-early', revision: app.rendered(home).selectedDayDetail.revision } }
  })
  await app.settle()
  await app.dispatch(home, 'onConfirmationAction', { timeStamp: 200, currentTarget: { dataset: { action: 'confirm' } } })
  await app.advance(200)
  await delFirst
  await app.settle()
  assert.deepEqual(
    app.rendered(home).selectedDayDetail.memories.map(m => [m.recordId, m.sequenceLabel, m.authorLabel]),
    [
      ['m-d2-a-late', `第 1${NBSP}次`, 'TA 记的'],
      [cloudAdd.id, `第 2${NBSP}次`, '我记的']
    ]
  )
  app.cloud.when({ name: 'dataOp', data: { action: 'remove', collection: 'memories' } }).replyOnce({ code: 0 })
  const delSecond = app.dispatch(home, 'onDayMemoryDeleteTap', {
    timeStamp: 300,
    currentTarget: { dataset: { id: cloudAdd.id, revision: app.rendered(home).selectedDayDetail.revision } }
  })
  await app.settle()
  await app.dispatch(home, 'onConfirmationAction', { timeStamp: 400, currentTarget: { dataset: { action: 'confirm' } } })
  await app.advance(200)
  await delSecond
  await app.settle()
  assert.deepEqual(
    app.rendered(home).selectedDayDetail.memories.map(m => [m.recordId, m.sequenceLabel, m.authorLabel]),
    [['m-d2-a-late', undefined, 'TA 记的']]
  )
  await app.dispatch(home, 'closeDayActions')
  await app.advance(200)

  // S8: Record tab stale deleted-month expansion choice pruning (only 2026-05 manually expanded -> deleting sole May record re-opens newest remaining month 2026-06)
  const afterJuneEdits = refreshedAfterAdd.data.filter(m => m._id !== 'm-d2-z-early' && m._id !== cloudAdd.id)
  listRoute(app, 'memories').reply({ code: 0, data: afterJuneEdits, roomStatus: 'paired' })
  app.wx.switchTab({ url: '/pages/period/period' })
  await app.settle()
  await app.dispatch(recordTab, 'toggleMonth', { currentTarget: { dataset: { key: '2026-05' } } })
  await app.settle()
  assert.deepEqual(
    app.rendered(recordTab).memoryGroups.map(g => [g.key, g.expanded]),
    [['2026-06', false], ['2026-05', true], ['2026-04', false]],
    'manual choice expands only May before deletion'
  )

  // Delete sole May record via editor -> May disappears and stale May choice is pruned so June auto-expands
  await app.dispatch(recordTab, 'editMemory', { currentTarget: { dataset: { id: 'm-wrong-may' } } })
  await app.settle()
  const mayEditor = app.currentPage
  listRoute(app, 'memories').reply({ code: 0, data: afterJuneEdits.filter(m => m._id !== 'm-wrong-may'), roomStatus: 'paired' })
  app.cloud.when({ name: 'dataOp', data: { action: 'remove', collection: 'memories' } }).replyOnce({ code: 0 })
  const delMay = app.dispatch(mayEditor, 'delete')
  await app.settle()
  await app.dispatch(mayEditor, 'onConfirmationAction', { currentTarget: { dataset: { action: 'confirm' } } })
  await app.advance(200)
  await delMay
  await app.advance(1000)
  await app.settle()
  assert.equal(app.currentPage, recordTab)
  assert.deepEqual(
    app.rendered(recordTab).memoryGroups.map(g => [g.key, g.expanded]),
    [['2026-06', true], ['2026-04', false]],
    'pruning deleted 2026-05 choice restores default newest-month expansion instead of locking all months collapsed'
  )

  // Verify cloud dataOp update keeps original createdAt untouched (S7)
  const movedCloud = await handler({
    action: 'update',
    collection: 'memories',
    roomCode: ROOM_CODE,
    id: 'm-wrong-may',
    data: { date: '2026-06-12', note: '改日期保留原录入时间', createdAt: '2026-06-30T23:59:59.000Z' }
  })
  assert.equal(movedCloud.code, 0)
  assert.equal(Object.hasOwn(movedCloud.record, 'createdAt'), false)
  assert.equal(db.data.memories.find(m => m._id === 'm-wrong-may').createdAt, '2026-06-12T07:00:00.000Z')
})

test('Stories S9-S13, S23: empty/populated today & past quick-add, busy lock, empty->detail transition, future read-only, Home/Record editor entry & synced vs unsynced timeout reconciliation', async t => {
  const fixture = createPairedHappyTimeFixture()
  const { periodsRes, memoriesRes } = await listFromCloud(fixture)

  const app = createMiniProgram({
    now: `${TODAY}T12:00:00+08:00`,
    storage: { roomCode: ROOM_CODE },
    windowInfo: { windowWidth: 390, windowHeight: 844, screenWidth: 390, screenHeight: 844, pixelRatio: 3 }
  })
  t.after(() => app.teardown())

  listRoute(app, 'periods').reply({ code: 0, data: periodsRes.data, roomStatus: 'paired' })
  listRoute(app, 'memories').reply({ code: 0, data: memoriesRes.data, roomStatus: 'paired' })
  const addRoute = app.cloud.when({ name: 'dataOp', data: { action: 'add', collection: 'memories' } })

  const home = app.launch('/pages/index/index')
  await app.settle()

  // S9: Today (2026-06-22, empty) shows 快速记一次 alongside 记欢乐时光
  await app.dispatch(home, 'openSelectedDay')
  await app.settle()
  assert.deepEqual(
    app.rendered(home).selectedDayDetail.actions.map(a => [a.key, a.label]),
    [['period', '记经期'], ['quick-memory', '快速记一次'], ['memory', '记欢乐时光']]
  )
  await app.dispatch(home, 'closeDayActions')
  await app.advance(200)

  // S9: Populated past day (2026-06-12) also exposes 快速记一次 alongside 补记欢乐时光
  await app.dispatch(home, 'onDayTap', { currentTarget: { dataset: { date: '2026-06-12' } } })
  await app.settle()
  await app.dispatch(home, 'openSelectedDay')
  await app.settle()
  assert.deepEqual(
    app.rendered(home).selectedDayDetail.actions.map(a => [a.key, a.label]),
    [['period', '补记经期'], ['quick-memory', '快速记一次'], ['memory', '补记欢乐时光']]
  )
  await app.dispatch(home, 'closeDayActions')
  await app.advance(200)

  // S9, S10, S11: Empty past day (2026-06-16) quick-add with busy lock -> in-place empty->detail transition + toast/haptic/heart feedback
  await app.dispatch(home, 'onDayTap', { currentTarget: { dataset: { date: '2026-06-16' } } })
  await app.settle()
  await app.dispatch(home, 'openSelectedDay')
  await app.settle()
  assert.equal(app.rendered(home).daySheetMode, 'actions')
  const rev16 = app.rendered(home).selectedDayDetail.revision
  const firstAdd = addRoute.defer()
  const firstPending = app.dispatch(home, 'onDayActionTap', {
    currentTarget: { dataset: { action: 'quick-memory', revision: rev16 } }
  })
  await app.settle()
  assert.equal(app.rendered(home).dayActionBusy, true)

  // Rapid clicks while busy produce zero duplicate writes and zero navigations
  const navBefore = app.navigation.length
  await app.dispatch(home, 'onDayActionTap', { currentTarget: { dataset: { action: 'quick-memory', revision: rev16 } } })
  await app.dispatch(home, 'onDayActionTap', { currentTarget: { dataset: { action: 'memory', revision: rev16 } } })
  await app.dispatch(home, 'onDayActionTap', { currentTarget: { dataset: { action: 'period', revision: rev16 } } })
  assert.equal(writeCalls(app).length, 1, 'busy lock sends strictly 1 add call')
  assert.equal(app.navigation.length, navBefore)

  const q1 = { _id: 'q16-1', date: '2026-06-16', note: '', createdByMe: true }
  firstAdd.resolve({ code: 0, id: q1._id, record: q1 })
  await firstPending
  await app.settle()

  const afterFirst = app.rendered(home)
  assert.equal(afterFirst.dayActionBusy, false)
  assert.equal(afterFirst.dayActionsVisible, true)
  assert.equal(afterFirst.daySheetMode, 'detail', 'empty day transitions in-place to detail')
  assert.equal(afterFirst.dayDetailFade, true)
  assert.deepEqual(afterFirst.selectedDayDetail.memories.map(m => [m.recordId, m.note, m.sequenceLabel, m.authorLabel]), [
    ['q16-1', '未写正文', undefined, '我记的']
  ])
  assert.equal(dayCell(home, '2026-06-16').isMemory, true)
  assert.equal(dayCell(home, '2026-06-16').memoryCountLabel, '')
  assert.equal(afterFirst.recordFeedback['2026-06-16'], 'memory')
  assert.deepEqual(app.wx.toasts.at(-1), { title: '已存进你们的欢乐时光', icon: 'none' })
  assert.deepEqual(app.platformCalls.vibrateShort, [{ type: 'light' }])

  // S23 (synced timeout reconciliation):
  // 1) Timeout where server did NOT save -> save-not-applied modal, zero fabricated record
  const syncedMemoriesNow = [...memoriesRes.data, q1]
  const notSavedAdd = addRoute.defer()
  const notSavedList = listRoute(app, 'memories').defer()
  const attemptMiss = app.dispatch(home, 'onDayActionTap', {
    currentTarget: { dataset: { action: 'quick-memory', revision: app.rendered(home).selectedDayDetail.revision } }
  })
  await app.advance(15000)
  notSavedList.resolve({ code: 0, data: syncedMemoriesNow, roomStatus: 'paired' })
  await app.settle()
  assert.equal(app.wx.modals.at(-1).content, '没有保存成功，请重试')
  app.respond('showModal', app.wx.modals.length - 1, { confirm: true })
  await attemptMiss
  await app.settle()
  assert.equal(app.rendered(home).selectedDayDetail.memories.length, 1)
  notSavedAdd.resolve({ code: 0, id: 'late-ignored', record: { _id: 'late-ignored', date: '2026-06-16', note: '', createdByMe: true } })
  await app.settle()

  // 2) Timeout where server DID save unique new id -> read-back confirms success, appends 第 2 次 + ♥2
  const q2 = { _id: 'q16-2', date: '2026-06-16', note: '', createdByMe: true }
  const savedAdd = addRoute.defer()
  const savedList = listRoute(app, 'memories').defer()
  const attemptHit = app.dispatch(home, 'onDayActionTap', {
    currentTarget: { dataset: { action: 'quick-memory', revision: app.rendered(home).selectedDayDetail.revision } }
  })
  await app.advance(15000)
  savedList.resolve({ code: 0, data: [...syncedMemoriesNow, q2], roomStatus: 'paired' })
  await attemptHit
  await app.settle()
  assert.deepEqual(app.rendered(home).selectedDayDetail.memories.map(m => [m.recordId, m.sequenceLabel]), [
    ['q16-1', `第 1${NBSP}次`],
    ['q16-2', `第 2${NBSP}次`]
  ])
  assert.equal(dayCell(home, '2026-06-16').memoryCountLabel, '2')
  assert.equal(app.wx.toasts.at(-1).title, '已保存')
  assert.equal(app.platformCalls.vibrateShort.length, 2)
  savedAdd.resolve({ code: 0, id: q2._id, record: q2 })
  await app.settle()
  await app.dispatch(home, 'closeDayActions')
  await app.advance(200)

  // S12: Future day (2026-06-28) is strictly read-only with zero actions
  await app.dispatch(home, 'onDayTap', { currentTarget: { dataset: { date: '2026-06-28' } } })
  await app.settle()
  await app.dispatch(home, 'openSelectedDay')
  await app.settle()
  assert.deepEqual(app.rendered(home).selectedDayDetail.actions, [])
  assert.ok(app.rendered(home).selectedDayDetail.futureNotice)
  const writesBeforeFuture = writeCalls(app).length
  const navBeforeFuture = app.navigation.length
  await app.dispatch(home, 'onDayActionTap', {
    currentTarget: { dataset: { action: 'quick-memory', revision: app.rendered(home).selectedDayDetail.revision } }
  })
  await app.settle()
  assert.equal(writeCalls(app).length, writesBeforeFuture)
  assert.equal(app.navigation.length, navBeforeFuture)
  await app.dispatch(home, 'closeDayActions')
  await app.advance(200)

  // S13: Home bottom quickMemory & Record tab addMemory both open editor without direct write
  const writesBeforeNav = writeCalls(app).length
  const navHomeQuick = app.navigation.length
  await app.dispatch(home, 'quickMemory')
  await app.settle()
  assert.equal(app.navigation[navHomeQuick].url, `/pages/memory/edit/edit?date=${TODAY}`)
  assert.equal(writeCalls(app).length, writesBeforeNav)
  app.wx.navigateBack()
  await app.settle()

  listRoute(app, 'memories').reply({ code: 0, data: [...syncedMemoriesNow, q2], roomStatus: 'paired' })
  app.wx.switchTab({ url: '/pages/period/period' })
  await app.settle()
  const recordTab = app.currentPage
  await app.dispatch(recordTab, 'selectSegment', { currentTarget: { dataset: { segment: 'memory' } } })
  await app.settle()
  const navRecAdd = app.navigation.length
  await app.dispatch(recordTab, 'addMemory')
  await app.settle()
  assert.equal(app.navigation[navRecAdd].url, `/pages/memory/edit/edit?date=${TODAY}`)
  assert.equal(writeCalls(app).length, writesBeforeNav)
  app.wx.navigateBack()
  await app.settle()
  app.teardown()

  // S23 (unsynced memories timeout): never guesses success, keeps known local records usable, retry succeeds
  const unsyncedApp = createMiniProgram({
    now: `${TODAY}T12:00:00+08:00`,
    storage: { roomCode: ROOM_CODE },
    windowInfo: { windowWidth: 390, windowHeight: 844, screenWidth: 390, screenHeight: 844, pixelRatio: 3 }
  })
  t.after(() => unsyncedApp.teardown())
  listRoute(unsyncedApp, 'periods').reply({ code: 0, data: periodsRes.data, roomStatus: 'paired' })
  const unsyncedMemList = listRoute(unsyncedApp, 'memories').reject(new Error('memories offline'))
  const uHome = unsyncedApp.launch('/pages/index/index')
  await unsyncedApp.settle()

  // First add succeeds locally while memories collection remains unsynced -> record is visible and deletable
  await unsyncedApp.dispatch(uHome, 'onDayTap', { currentTarget: { dataset: { date: '2026-06-16' } } })
  await unsyncedApp.settle()
  await unsyncedApp.dispatch(uHome, 'openSelectedDay')
  await unsyncedApp.settle()
  unsyncedApp.cloud.when({ name: 'dataOp', data: { action: 'add', collection: 'memories' } }).replyOnce({
    code: 0,
    id: 'local-known-1',
    record: { _id: 'local-known-1', date: '2026-06-16', note: '', createdByMe: true }
  })
  await unsyncedApp.dispatch(uHome, 'onDayActionTap', {
    currentTarget: { dataset: { action: 'quick-memory', revision: unsyncedApp.rendered(uHome).selectedDayDetail.revision } }
  })
  await unsyncedApp.settle()
  assert.deepEqual(unsyncedApp.rendered(uHome).selectedDayDetail.memories.map(m => m.recordId), ['local-known-1'])

  // Next quick-add times out while memories is still unsynced -> even if list returns a blank record, MUST NOT guess success
  unsyncedApp.cloud.when({ name: 'dataOp', data: { action: 'add', collection: 'memories' } }).reject(new Error('request:fail timeout'))
  unsyncedMemList.replyOnce({
    code: 0,
    data: [
      { _id: 'local-known-1', date: '2026-06-16', note: '', createdByMe: true },
      { _id: 'ambiguous-old', date: '2026-06-16', note: '', createdByMe: true }
    ],
    roomStatus: 'paired'
  })
  const unsyncedAttempt = unsyncedApp.dispatch(uHome, 'onDayActionTap', {
    currentTarget: { dataset: { action: 'quick-memory', revision: unsyncedApp.rendered(uHome).selectedDayDetail.revision } }
  })
  await unsyncedApp.settle()
  assert.equal(unsyncedApp.wx.modals.at(-1).title, '保存失败')
  assert.equal(unsyncedApp.wx.modals.at(-1).content, '还不确定有没有存上。回到列表刷新看看，已经有了就不用再记')
  unsyncedApp.respond('showModal', unsyncedApp.wx.modals.length - 1, { confirm: true })
  await unsyncedAttempt
  await unsyncedApp.settle()
  assert.deepEqual(unsyncedApp.rendered(uHome).selectedDayDetail.memories.map(m => m.recordId), ['local-known-1'], 'must not fabricate record')

  // Known local record remains deletable while unsynced
  unsyncedApp.cloud.when({ name: 'dataOp', data: { action: 'remove', collection: 'memories' } }).replyOnce({ code: 0 })
  const delLocal = unsyncedApp.dispatch(uHome, 'onDayMemoryDeleteTap', {
    timeStamp: 100,
    currentTarget: { dataset: { id: 'local-known-1', revision: unsyncedApp.rendered(uHome).selectedDayDetail.revision } }
  })
  await unsyncedApp.settle()
  await unsyncedApp.dispatch(uHome, 'onConfirmationAction', { timeStamp: 200, currentTarget: { dataset: { action: 'confirm' } } })
  await unsyncedApp.advance(200)
  await delLocal
  await unsyncedApp.advance(200)
  await unsyncedApp.settle()
  assert.equal(unsyncedApp.rendered(uHome).dayActionsMounted, false)
  assert.equal(dayCell(uHome, '2026-06-16').isMemory, false)
})

test('Stories S14, S15, S17, S20, S21: existing Memory editor first-screen layout, long-note auto-height & fixed save-only bar, occupied date-move & 3-way delete timeout read-back for Period and Memory', async t => {
  const fixture = createPairedHappyTimeFixture()
  const { periodsRes, memoriesRes } = await listFromCloud(fixture)

  // S14 & S20: Pure layout ledger across 320/375/390/430px proves header + writing well (>=280rpx) + delete-zone fit above fixed save-only bar
  const NON_TEXTAREA_RPX = 726.4
  const BORDER_PX = 3
  const FIXED_SAVE_BAR_RPX = 138
  for (const vp of [
    { windowWidth: 320, windowHeight: 568, navBarHeight: 64, safeBottom: 0 },
    { windowWidth: 375, windowHeight: 667, navBarHeight: 64, safeBottom: 0 },
    { windowWidth: 390, windowHeight: 844, navBarHeight: 88, safeBottom: 34 },
    { windowWidth: 430, windowHeight: 932, navBarHeight: 98, safeBottom: 34 }
  ]) {
    const scale = vp.windowWidth / 750
    const floorPx = Math.round(280 * scale * 100) / 100
    const createPx = memoryNoteMinHeightPx({ ...vp, isEdit: false })
    const editPx = memoryNoteMinHeightPx({ ...vp, isEdit: true })
    assert.ok(editPx < createPx && editPx >= floorPx)
    const deleteBottomY = vp.navBarHeight + NON_TEXTAREA_RPX * scale + BORDER_PX + editPx
    const saveBarTopY = vp.windowHeight - vp.safeBottom - FIXED_SAVE_BAR_RPX * scale
    assert.ok(deleteBottomY <= saveBarTopY, `${vp.windowWidth}x${vp.windowHeight}: 改日期 + 删除此记录 fit above fixed save bar`)
  }

  // WXML structural check (S14 & S20): auto-height textarea, delete in scroll flow, fixed save bar has save only
  assert.match(rawMemoryEditWxml, /<textarea\b[^>]*\bauto-height\b/)
  assert.ok(rawMemoryEditWxml.indexOf('sharedRecordDelete') < rawMemoryEditWxml.indexOf('sharedRecordActions'))
  assert.match(rawMemoryEditWxml, /actionsClass:\s*'record-actions-fixed'/)
  assert.equal(memoryEditTags.filter(node => node.classes.includes('record-actions')).length, 1)
  assert.equal(memoryEditTags.filter(node => node.attrs.bindtap === 'save').length, 1)
  assert.equal(memoryEditTags.filter(node => node.attrs.bindtap === 'delete').length, 1)

  const app = createMiniProgram({
    now: `${TODAY}T12:00:00+08:00`,
    storage: { roomCode: ROOM_CODE },
    windowInfo: { windowWidth: 390, windowHeight: 844, screenWidth: 390, screenHeight: 844, pixelRatio: 3 }
  })
  t.after(() => app.teardown())

  listRoute(app, 'periods').reply({ code: 0, data: periodsRes.data, roomStatus: 'paired' })
  listRoute(app, 'memories').reply({ code: 0, data: memoriesRes.data, roomStatus: 'paired' })

  const home = app.launch('/pages/index/index')
  await app.settle()
  // Measure create vs edit noteMinHeightPx on real Memory editor page
  app.wx.navigateTo({ url: `/pages/memory/edit/edit?date=${TODAY}` })
  await app.settle()
  const createMinHeight = app.currentPage.data.noteMinHeightPx
  app.wx.navigateBack()
  await app.settle()

  // Navigate to Record tab -> open existing empty-note 2nd memory on 2026-06-12 (S14, S17, S20)
  app.wx.switchTab({ url: '/pages/period/period' })
  await app.settle()
  const recordTab = app.currentPage
  await app.dispatch(recordTab, 'selectSegment', { currentTarget: { dataset: { segment: 'memory' } } })
  await app.settle()
  const listsBeforeEdit = app.cloud.calls.filter(c => c.data?.action === 'list').length
  await app.dispatch(recordTab, 'editMemory', { currentTarget: { dataset: { id: 'm-d2-a-late' } } })
  await app.settle()
  const memEdit = app.currentPage
  assert.equal(memEdit.data.isEdit, true)
  assert.ok(memEdit.data.noteMinHeightPx < createMinHeight, 'existing editor tightens empty writing well for first-screen delete visibility')

  // S20: Long note input + keyboard height updates cleanly while preserving scroll-flow delete
  const longNote = '一起散步记下的长文。'.repeat(40)
  await app.dispatch(memEdit, 'onNoteFocus')
  await app.dispatch(memEdit, 'onNoteKeyboardHeightChange', { detail: { height: 280 } })
  await app.dispatch(memEdit, 'onNoteInput', { detail: { value: longNote } })
  await app.settle()
  assert.equal(memEdit.data.noteFocused, true)
  assert.equal(memEdit.data.keyboardHeight, 280)
  assert.equal(memEdit.data.noteCountText, `${longNote.length} / 500`)
  await app.dispatch(memEdit, 'onNoteBlur')
  await app.settle()

  // S17: Edit-page delete confirmation reads same-day sequence without extra cloud list & all 5 cancel paths write nothing
  for (const dismiss of sheetDismissals(app, memEdit)) {
    const pending = app.dispatch(memEdit, 'delete')
    await app.settle()
    assert.equal(app.cloud.calls.filter(c => c.data?.action === 'list').length, listsBeforeEdit, `${dismiss.name}: zero extra list reads`)
    assert.equal(memEdit.data.confirmationDateText, `6月12${WJ}日 · 第 2${NBSP}次`)
    assert.equal(memEdit.data.confirmationContent, '未写正文；这条是 TA 记的；删除后，你和 TA 都将看不到这条记录')
    await dismiss.run()
    await app.advance(200)
    await pending
    assert.equal(memEdit.data.confirmationMounted, false)
    assert.equal(memEdit.data.note, longNote, `${dismiss.name}: unsaved long draft preserved`)
  }
  assert.equal(writeCalls(app).length, 0)
  app.wx.navigateBack()
  await app.settle()

  // S15: Move wrong-date May memory (2026-05-15) onto occupied 2026-06-12 without overlap prompt -> old heart removed, target month expanded, empty May pruned
  await app.dispatch(recordTab, 'toggleMonth', { currentTarget: { dataset: { key: '2026-06' } } })
  await app.dispatch(recordTab, 'toggleMonth', { currentTarget: { dataset: { key: '2026-05' } } })
  await app.settle()
  assert.deepEqual(
    app.rendered(recordTab).memoryGroups.map(g => [g.key, g.expanded]),
    [['2026-06', false], ['2026-05', true], ['2026-04', false]]
  )
  await app.dispatch(recordTab, 'editMemory', { currentTarget: { dataset: { id: 'm-wrong-may' } } })
  await app.settle()
  const moveEditor = app.currentPage
  await changeEditorDate(app, moveEditor, 'onDateChange', '2026-06-12')
  const movedRecord = { _id: 'm-wrong-may', date: '2026-06-12', note: '记错到五月的晚饭', createdByMe: false }
  app.cloud.when({ name: 'dataOp', data: { action: 'update', collection: 'memories' } }).replyOnce({ code: 0, record: movedRecord })
  await app.dispatch(moveEditor, 'save')
  assert.equal(moveEditor.data.confirmationMounted, false, 'moving memory to occupied date triggers zero overlap prompt')
  assert.deepEqual(app.wx.modals, [])
  assert.equal(app.wx.toasts.at(-1).title, '已存进你们的欢乐时光')

  const afterMoveMemories = memoriesRes.data.map(m => (m._id === 'm-wrong-may' ? movedRecord : m))
  listRoute(app, 'memories').reply({ code: 0, data: afterMoveMemories, roomStatus: 'paired' })
  await app.advance(1000)
  await app.settle()
  assert.equal(app.currentPage, recordTab)
  assert.deepEqual(
    app.rendered(recordTab).memoryGroups.map(g => [g.key, g.expanded]),
    [['2026-06', true], ['2026-04', false]],
    'target month 2026-06 expands automatically and emptied 2026-05 is removed'
  )
  assert.deepEqual(
    app.rendered(recordTab).memoryGroups[0].records
      .filter(r => r.dayLabel === `6月12${WJ}日`)
      .map(r => [r._id, r.sequenceLabel]),
    [
      ['m-d2-z-early', `第 1${NBSP}次`],
      ['m-d2-a-late', `第 2${NBSP}次`],
      ['m-wrong-may', `第 3${NBSP}次`]
    ]
  )

  // Verify Home reflects June 12 -> ♥3 and May 15 -> heart cleared
  app.wx.switchTab({ url: '/pages/index/index' })
  await app.settle()
  assert.equal(dayCell(home, '2026-06-12').memoryCountLabel, '3')
  await app.dispatch(home, 'prevMonth')
  await app.settle()
  assert.equal(dayCell(home, '2026-05-15').isMemory, false, 'old wrong date loses its heart')
  await app.dispatch(home, 'nextMonth')
  await app.settle()

  // S21: Three-way delete timeout read-back for BOTH Period (p-may) and Memory (m-apr)
  const deleteTargets = [
    {
      kind: 'period',
      collection: 'periods',
      id: 'p-may',
      url: '/pages/period/edit/edit?id=p-may&startDate=2026-05-04&endDate=2026-05-08&status=known-end&note=%E4%BA%94%E6%9C%88%E5%91%A8%E6%9C%9F%E5%B9%B3%E7%A8%B3',
      allRecords: periodsRes.data,
      remainingRecords: periodsRes.data.filter(p => p._id !== 'p-may')
    },
    {
      kind: 'memory',
      collection: 'memories',
      id: 'm-apr',
      url: '/pages/memory/edit/edit?id=m-apr&date=2026-04-18&note=%E5%9B%9B%E6%9C%88%E6%A8%B1%E8%8A%B1%E6%AD%A5%E9%81%93',
      allRecords: afterMoveMemories,
      remainingRecords: afterMoveMemories.filter(m => m._id !== 'm-apr')
    }
  ]

  for (const target of deleteTargets) {
    app.wx.navigateTo({ url: target.url })
    await app.settle()
    const editor = app.currentPage
    if (target.kind === 'period') {
      await app.dispatch(editor, 'selectFlow', { currentTarget: { dataset: { value: 'heavy' } } })
    } else {
      await app.dispatch(editor, 'onNoteInput', { detail: { value: '删除前未存草稿' } })
    }
    app.hide()
    app.show()
    const dKey = buildDraftKey({ collection: target.collection, id: target.id })
    assert.ok(app.storage[dKey], `${target.kind}: draft persisted before delete`)

    const triggerTimeoutDelete = async () => {
      const pendingRemove = app.cloud.when({ name: 'dataOp', data: { action: 'remove', collection: target.collection } }).defer()
      const checkList = listRoute(app, target.collection).defer()
      const task = app.dispatch(editor, 'delete')
      await app.settle()
      await app.dispatch(editor, 'onConfirmationAction', { currentTarget: { dataset: { action: 'confirm' } } })
      await app.advance(200)
      await app.advance(15000)
      await app.settle()
      return { task, pendingRemove, checkList }
    }

    // 1) Still present -> 没有删除成功，请重试 (draft & record preserved)
    {
      const { task, pendingRemove, checkList } = await triggerTimeoutDelete()
      checkList.resolve({ code: 0, data: target.allRecords, roomStatus: 'paired' })
      await app.settle()
      assert.equal(app.wx.modals.at(-1).content, '没有删除成功，请重试', `${target.kind}: still present`)
      app.respond('showModal', app.wx.modals.length - 1, { confirm: true })
      await task
      await app.settle()
      assert.ok(app.storage[dKey], `${target.kind}: draft preserved on delete-not-applied`)
      pendingRemove.reject(new Error('late ignored'))
    }

    // 2) Refetch failure -> 还不确定有没有删掉。回到列表刷新看看
    {
      const { task, pendingRemove, checkList } = await triggerTimeoutDelete()
      checkList.reject(new Error('list timeout'))
      await app.settle()
      assert.equal(app.wx.modals.at(-1).content, '还不确定有没有删掉。回到列表刷新看看', `${target.kind}: refetch failure`)
      app.respond('showModal', app.wx.modals.length - 1, { confirm: true })
      await task
      await app.settle()
      assert.ok(app.storage[dKey], `${target.kind}: draft preserved on refetch failure`)
      pendingRemove.reject(new Error('late ignored'))
    }

    // 3) Removed -> succeeds (已删除), clears draft, syncs local state & navigates back
    {
      const { task, pendingRemove, checkList } = await triggerTimeoutDelete()
      checkList.resolve({ code: 0, data: target.remainingRecords, roomStatus: 'paired' })
      await task
      await app.settle()
      assert.equal(app.wx.toasts.at(-1).title, '已删除', `${target.kind}: read-back confirms deletion`)
      assert.equal(app.storage[dKey], undefined, `${target.kind}: confirmed deletion clears draft`)
      listRoute(app, target.collection).reply({ code: 0, data: target.remainingRecords, roomStatus: 'paired' })
      await app.advance(1000)
      await app.settle()
      assert.equal(app.currentPage, home)
      pendingRemove.resolve({ code: 0 })
    }
  }
})

test('Stories S16-S19, S21, S22, S24: Home inline Memory delete (Period protected), 5 cancel paths, remaining refresh vs empty auto-close, partner-already-deleted healing, inline 3-way read-back & double-sheet privacy dismissal', async t => {
  const fixture = createPairedHappyTimeFixture()
  const { periodsRes, memoriesRes } = await listFromCloud(fixture)

  const app = createMiniProgram({
    now: `${TODAY}T12:00:00+08:00`,
    storage: { roomCode: ROOM_CODE },
    windowInfo: { windowWidth: 390, windowHeight: 844, screenWidth: 390, screenHeight: 844, pixelRatio: 3 }
  })
  t.after(() => app.teardown())

  listRoute(app, 'periods').reply({ code: 0, data: periodsRes.data, roomStatus: 'paired' })
  listRoute(app, 'memories').reply({ code: 0, data: memoriesRes.data, roomStatus: 'paired' })
  const removeRoute = app.cloud.when({ name: 'dataOp', data: { action: 'remove', collection: 'memories' } })

  const home = app.launch('/pages/index/index')
  await app.settle()

  const dayActionsCall = rawIndexTags.find(tag =>
    tag.tag === 'template' && (tag.attrs.data || '').includes("sheetId: 'dayActions'")
  )
  const isDayActionsCovered = () => {
    const scope = evaluateWxmlExpression(dayActionsCall.attrs.data.slice(1, -1), app.rendered(home))
    return Boolean(scope.sheetCovered)
  }

  async function confirmHomeDelete(id) {
    const rev = app.rendered(home).selectedDayDetail.revision
    const task = app.dispatch(home, 'onDayMemoryDeleteTap', {
      timeStamp: 100,
      currentTarget: { dataset: { id, revision: rev } }
    })
    await app.settle()
    await app.dispatch(home, 'onConfirmationAction', {
      timeStamp: 200,
      currentTarget: { dataset: { action: 'confirm' } }
    })
    await app.advance(200)
    await app.settle()
    return task
  }

  // S16: June 3 has Period + 1 Memory -> Period row has NO deleteAriaLabel and ignores inline delete; Memory row deletes cleanly while keeping dayActions open for Period (S18)
  await app.dispatch(home, 'onDayTap', { currentTarget: { dataset: { date: '2026-06-03' } } })
  await app.settle()
  await app.dispatch(home, 'openSelectedDay')
  await app.settle()
  const june3Detail = app.rendered(home).selectedDayDetail
  assert.equal(june3Detail.periods[0].deleteAriaLabel, undefined)
  assert.equal(june3Detail.memories[0].deleteAriaLabel, `删除欢乐时光，6月3${WJ}日，未写正文，我记的`)
  await app.dispatch(home, 'onDayMemoryDeleteTap', {
    currentTarget: { dataset: { id: 'p-jun', revision: june3Detail.revision } }
  })
  await app.settle()
  assert.equal(app.rendered(home).confirmationMounted, false)
  assert.equal(writeCalls(app).length, 0)

  // Deleting sole Memory on June 3 keeps day detail open showing remaining Period (S18)
  removeRoute.replyOnce({ code: 0 })
  await confirmHomeDelete('m-d1')
  await app.settle()
  assert.equal(app.rendered(home).dayActionsVisible, true)
  assert.equal(app.rendered(home).daySheetMode, 'detail')
  assert.equal(app.rendered(home).selectedDayDetail.periods.length, 1)
  assert.equal(app.rendered(home).selectedDayDetail.memories.length, 0)
  assert.equal(dayCell(home, '2026-06-03').isMemory, false)
  assert.equal(dayCell(home, '2026-06-03').isPeriod, true)
  await app.dispatch(home, 'closeDayActions')
  await app.advance(200)

  // S16 & S17: June 12 (2 Memories) -> split row edit opens editor; inline delete opens confirmation above dayActions, all 5 cancel paths write 0
  await app.dispatch(home, 'onDayTap', { currentTarget: { dataset: { date: '2026-06-12' } } })
  await app.settle()
  await app.dispatch(home, 'openSelectedDay')
  await app.settle()
  const june12 = app.rendered(home).selectedDayDetail
  assert.deepEqual(june12.memories.map(m => m.deleteAriaLabel), [
    `删除欢乐时光，6月12${WJ}日，第 1${NBSP}次，未写正文，我记的`,
    `删除欢乐时光，6月12${WJ}日，第 2${NBSP}次，未写正文，TA 记的`
  ])

  // Tapping the left split row body opens that memory's editor; navigating back preserves Home selection
  const navBeforeEditRow = app.navigation.length
  await app.dispatch(home, 'onDayRecordTap', {
    currentTarget: { dataset: { kind: 'memory', id: 'm-d2-z-early', revision: june12.revision } }
  })
  await app.settle()
  assert.match(app.navigation[navBeforeEditRow].url, /^\/pages\/memory\/edit\/edit\?.*id=m-d2-z-early/)
  app.wx.navigateBack()
  await app.settle()
  await app.dispatch(home, 'openSelectedDay')
  await app.settle()

  const writesBeforeCancel = writeCalls(app).length
  for (const dismiss of sheetDismissals(app, home)) {
    const rev = app.rendered(home).selectedDayDetail.revision
    const pending = app.dispatch(home, 'onDayMemoryDeleteTap', {
      currentTarget: { dataset: { id: 'm-d2-a-late', revision: rev } }
    })
    await app.settle()
    assert.equal(app.rendered(home).confirmationPhase, 'open')
    assert.equal(isDayActionsCovered(), true, `${dismiss.name}: confirmation obscures dayActions`)
    assert.equal(app.rendered(home).confirmationDateText, `6月12${WJ}日 · 第 2${NBSP}次`)
    assert.equal(app.rendered(home).confirmationContent, '未写正文；这条是 TA 记的；删除后，你和 TA 都将看不到这条记录')
    await dismiss.run()
    await app.advance(200)
    await pending
    await app.settle()
    assert.equal(app.rendered(home).confirmationMounted, false)
    assert.equal(app.rendered(home).dayActionsMounted, true)
    assert.equal(isDayActionsCovered(), false)
  }
  assert.equal(writeCalls(app).length, writesBeforeCancel, 'all 5 Home delete cancel paths write nothing')

  // S18: Delete 第 1 次 on June 12 -> stays in detail with remaining entry & drops sequence
  removeRoute.replyOnce({ code: 0 })
  await confirmHomeDelete('m-d2-z-early')
  await app.settle()
  assert.equal(app.rendered(home).dayActionsVisible, true)
  assert.deepEqual(
    app.rendered(home).selectedDayDetail.memories.map(m => [m.recordId, m.sequenceLabel, m.note]),
    [['m-d2-a-late', undefined, '未写正文']]
  )
  assert.equal(dayCell(home, '2026-06-12').memoryCountLabel, '')

  // S21 (Home inline 3-way delete timeout read-back on remaining June 12 entry m-d2-a-late):
  const currentMemList = memoriesRes.data.filter(m => m._id !== 'm-d1' && m._id !== 'm-d2-z-early')
  removeRoute.reject(new Error('request:fail timeout'))
  listRoute(app, 'memories').replyOnce({ code: 0, data: currentMemList, roomStatus: 'paired' })
  const notApplied = confirmHomeDelete('m-d2-a-late')
  await app.settle()
  assert.equal(app.wx.modals.at(-1).content, '没有删除成功，请重试')
  app.respond('showModal', app.wx.modals.length - 1, { confirm: true })
  await notApplied
  await app.settle()
  assert.equal(app.rendered(home).selectedDayDetail.memories.length, 1)

  listRoute(app, 'memories').reject(new Error('list timeout'))
  const refetchFail = confirmHomeDelete('m-d2-a-late')
  await app.settle()
  assert.equal(app.wx.modals.at(-1).content, '还不确定有没有删掉。回到列表刷新看看')
  app.respond('showModal', app.wx.modals.length - 1, { confirm: true })
  await refetchFail
  await app.settle()

  const afterJune12Empty = currentMemList.filter(m => m._id !== 'm-d2-a-late')
  listRoute(app, 'memories').replyOnce({ code: 0, data: afterJune12Empty, roomStatus: 'paired' })
  await confirmHomeDelete('m-d2-a-late')
  await app.advance(200)
  await app.settle()
  assert.equal(app.wx.toasts.at(-1).title, '已删除')
  assert.equal(app.rendered(home).dayActionsMounted, false, 'read-back confirmed last-record deletion auto-closes dayActions')
  assert.equal(dayCell(home, '2026-06-12').isMemory, false)

  // S19: Wrong-date sole Memory on 2026-06-10 -> direct inline delete auto-closes dayActions, restores tabBar, removes heart
  await app.dispatch(home, 'onDayTap', { currentTarget: { dataset: { date: '2026-06-10' } } })
  await app.settle()
  await app.dispatch(home, 'openSelectedDay')
  await app.settle()
  assert.equal(app.tabBar.visible, false)
  removeRoute.replyOnce({ code: 0 })
  await confirmHomeDelete('m-wrong-jun')
  await app.settle()
  assert.equal(app.rendered(home).dayActionsPhase, 'leaving')
  await app.advance(200)
  await app.settle()
  assert.equal(app.rendered(home).dayActionsMounted, false)
  assert.equal(app.rendered(home).selectedDayDetail, null)
  assert.equal(app.tabBar.visible, true)
  assert.equal(dayCell(home, '2026-06-10').isMemory, false)

  // S22: Partner already deleted m-d9-leg-a on 2026-06-18 -> safe toast + silent sync removes stale row & drops count 9 -> 8
  await app.dispatch(home, 'onDayTap', { currentTarget: { dataset: { date: '2026-06-18' } } })
  await app.settle()
  await app.dispatch(home, 'openSelectedDay')
  await app.settle()
  assert.equal(app.rendered(home).selectedDayDetail.memories.length, 9)
  removeRoute.replyOnce({ code: -1, msg: '记录不存在或无权删除' })
  const afterPartnerDelete = afterJune12Empty.filter(m => m._id !== 'm-wrong-jun' && m._id !== 'm-d9-leg-a')
  listRoute(app, 'memories').replyOnce({ code: 0, data: afterPartnerDelete, roomStatus: 'paired' })
  await confirmHomeDelete('m-d9-leg-a')
  await app.settle()
  assert.equal(app.wx.toasts.at(-1).title, '这条记录已经不在了，请返回列表查看')
  assert.equal(app.rendered(home).dayActionsVisible, true)
  assert.equal(app.rendered(home).selectedDayDetail.memories.length, 8)
  assert.equal(app.rendered(home).selectedDayDetail.memories[0].recordId, 'm-d9-leg-b')
  assert.equal(app.rendered(home).selectedDayDetail.memories[0].sequenceLabel, `第 1${NBSP}次`)
  assert.equal(dayCell(home, '2026-06-18').memoryCountLabel, '8')
  app.teardown()

  // S24: Double-sheet dismissal (confirmation + dayActions) on onHide, onUnload, room switch & server access loss wipes all private plaintext & restores native tabBar
  for (const interruption of ['onHide', 'onUnload', 'room-switch', 'access-loss']) {
    const sApp = createMiniProgram({
      now: `${TODAY}T12:00:00+08:00`,
      storage: { roomCode: ROOM_CODE },
      windowInfo: { windowWidth: 390, windowHeight: 844, screenWidth: 390, screenHeight: 844, pixelRatio: 3 }
    })
    t.after(() => sApp.teardown())
    listRoute(sApp, 'periods').reply({ code: 0, data: periodsRes.data, roomStatus: 'paired' })
    listRoute(sApp, 'memories').reply({ code: 0, data: memoriesRes.data, roomStatus: 'paired' })
    const sHome = sApp.launch('/pages/index/index')
    await sApp.settle()

    await sApp.dispatch(sHome, 'onDayTap', { currentTarget: { dataset: { date: '2026-06-12' } } })
    await sApp.settle()
    await sApp.dispatch(sHome, 'openSelectedDay')
    await sApp.settle()
    const pending = sApp.dispatch(sHome, 'onDayMemoryDeleteTap', {
      timeStamp: 100,
      currentTarget: { dataset: { id: 'm-d2-z-early', revision: sApp.rendered(sHome).selectedDayDetail.revision } }
    })
    await sApp.settle()
    assert.equal(sApp.rendered(sHome).confirmationMounted, true, `${interruption}: confirmation mounted`)
    assert.match(sApp.rendered(sHome).confirmationContent, /未写正文/)
    assert.equal(sApp.tabBar.visible, false)

    if (interruption === 'onHide') {
      sApp.hide()
      await pending
    } else if (interruption === 'onUnload') {
      sHome.onUnload()
      await pending
    } else if (interruption === 'room-switch') {
      sApp.wx.setStorageSync('roomCode', 'ROOM99')
      await sApp.dispatch(sHome, 'onConfirmationAction', {
        timeStamp: 200,
        currentTarget: { dataset: { action: 'confirm' } }
      })
      await pending
    } else {
      sApp.cloud.when({ name: 'dataOp', data: { action: 'remove', collection: 'memories' } })
        .replyOnce({ code: -1, errorCode: 'ROOM_ACCESS_DENIED', msg: '无权访问该房间' })
      sApp.cloud.when('getMyRoom').replyOnce({ code: 0, room: null })
      await sApp.dispatch(sHome, 'onConfirmationAction', {
        timeStamp: 200,
        currentTarget: { dataset: { action: 'confirm' } }
      })
      await sApp.advance(200)
      await sApp.settle()
      assert.equal(sApp.wx.modals.at(-1).title, '已不在这个房间')
      sApp.respond('showModal', sApp.wx.modals.length - 1, { confirm: false })
      await pending
    }
    await sApp.settle()

    const after = sApp.rendered(sHome)
    assert.equal(after.confirmationMounted, false, `${interruption}: confirmation dismissed`)
    assert.equal(after.dayActionsMounted, false, `${interruption}: dayActions dismissed`)
    assert.equal(after.selectedDayDetail, null, `${interruption}: day detail cleared`)
    assert.equal(after.confirmationContent, '', `${interruption}: confirmation copy cleared`)
    assert.equal(after.confirmationTitle, '')
    assert.equal(after.confirmationDateText, '')
    if (interruption !== 'onUnload') {
      assert.equal(after.dayActionBusy, false, `${interruption}: busy lock resets`)
    }
    assert.equal(sApp.tabBar.visible, true, `${interruption}: native tabBar restored`)
    assert.doesNotMatch(JSON.stringify(after), /清晨旧书店|雨天热可可|端午首次/, `${interruption}: zero private plaintext survives`)
    if (interruption !== 'access-loss') {
      assert.equal(writeCalls(sApp).length, 0, `${interruption}: zero cloud writes`)
    }
    sApp.teardown()
  }
})
