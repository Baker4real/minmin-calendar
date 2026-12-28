const assert = require('node:assert/strict')
const test = require('node:test')

const wxWindow = require('../utils/wxWindow')
const { computeCalendarRowHeight } = require('../utils/calendarRowHeight')
const { createMiniProgram } = require('./helpers/miniProgram')

test('wxWindow prefers getWindowInfo and falls back to getSystemInfoSync only when missing, invalid, or throwing', (t) => {
  const originalWx = global.wx
  t.after(() => { global.wx = originalWx })

  let legacyCalls = 0
  global.wx = {
    getWindowInfo: () => ({
      windowWidth: 390,
      windowHeight: 844,
      statusBarHeight: 47,
      screenHeight: 844,
      safeArea: { top: 47, bottom: 810, left: 0, right: 390 },
      pixelRatio: 3
    }),
    getSystemInfoSync: () => {
      legacyCalls += 1
      return {
        windowWidth: 320,
        windowHeight: 568,
        statusBarHeight: 20,
        screenHeight: 568,
        safeArea: { top: 20, bottom: 548, left: 0, right: 320 },
        pixelRatio: 2
      }
    }
  }

  assert.equal(wxWindow.getWindowWidth(), 390)
  assert.equal(wxWindow.getWindowHeight(), 844)
  assert.equal(wxWindow.getStatusBarHeight(), 47)
  assert.equal(wxWindow.getSafeBottomInset(), 34)
  assert.deepEqual(wxWindow.getViewportMetrics(), { viewportWidth: 390, viewportHeight: 844, pixelRatio: 3 })
  assert.equal(legacyCalls, 0)

  // Modern returns invalid or missing fields -> falls back per metric.
  global.wx.getWindowInfo = () => ({
    windowWidth: 0,
    windowHeight: -1,
    statusBarHeight: 0,
    screenHeight: 800
  })
  assert.equal(wxWindow.getWindowWidth(), 320)
  assert.equal(wxWindow.getWindowHeight(), 568)
  assert.equal(wxWindow.getStatusBarHeight(), 20)
  assert.equal(wxWindow.getSafeBottomInset(), 20)
  assert.deepEqual(wxWindow.getViewportMetrics(), { viewportWidth: 320, viewportHeight: 568, pixelRatio: 2 })
  assert.equal(legacyCalls, 5)

  // Modern throws -> still falls back to getSystemInfoSync.
  global.wx.getWindowInfo = () => { throw new Error('getWindowInfo unavailable') }
  assert.equal(wxWindow.getWindowWidth(), 320)
  assert.equal(wxWindow.getStatusBarHeight(), 20)
  assert.equal(wxWindow.getSafeBottomInset(), 20)
  assert.deepEqual(wxWindow.getViewportMetrics(), { viewportWidth: 320, viewportHeight: 568, pixelRatio: 2 })
  assert.equal(legacyCalls, 9)
})

test('wxWindow treats zero bottom inset as valid without falling back and returns null when unavailable', (t) => {
  const originalWx = global.wx
  t.after(() => { global.wx = originalWx })

  let legacyCalls = 0
  global.wx = {
    getWindowInfo: () => ({ screenHeight: 800, safeArea: { bottom: 800 } }),
    getSystemInfoSync: () => { legacyCalls += 1; return { screenHeight: 800, safeArea: { bottom: 766 } } }
  }
  assert.equal(wxWindow.getSafeBottomInset(), 0)
  assert.equal(legacyCalls, 0)

  global.wx = {
    getSystemInfoSync: () => ({
      windowWidth: Number.NaN,
      windowHeight: 0,
      statusBarHeight: -5,
      screenHeight: 800,
      safeArea: {}
    })
  }
  assert.equal(wxWindow.getWindowWidth(), null)
  assert.equal(wxWindow.getWindowHeight(), null)
  assert.equal(wxWindow.getStatusBarHeight(), null)
  assert.equal(wxWindow.getSafeBottomInset(), null)
  assert.equal(wxWindow.getViewportMetrics(), null)

  delete global.wx
  assert.equal(wxWindow.getWindowWidth(), null)
  assert.equal(wxWindow.getWindowHeight(), null)
  assert.equal(wxWindow.getStatusBarHeight(), null)
  assert.equal(wxWindow.getSafeBottomInset(), null)
  assert.equal(wxWindow.getViewportMetrics(), null)
})

test('legacy WeChat base library with only getSystemInfoSync supplies real safe-area and Home viewport geometry', async (t) => {
  const legacyViewport = {
    windowWidth: 414,
    windowHeight: 896,
    screenWidth: 414,
    screenHeight: 896,
    statusBarHeight: 48,
    safeArea: { top: 48, bottom: 862, left: 0, right: 414 },
    pixelRatio: 3
  }
  const app = createMiniProgram({
    storage: { roomCode: 'ROOM01' },
    now: '2026-06-26T12:00:00+08:00',
    windowInfo: legacyViewport
  })
  t.after(() => app.teardown())

  delete app.wx.getWindowInfo
  app.cloud.when({ name: 'dataOp', data: { action: 'list', collection: 'periods' } })
    .reply({ code: 0, data: [], roomStatus: 'paired' })
  app.cloud.when({ name: 'dataOp', data: { action: 'list', collection: 'memories' } })
    .reply({ code: 0, data: [], roomStatus: 'paired' })

  const home = app.launch('/pages/index/index')
  await app.settle()
  const rendered = app.rendered(home)

  assert.equal(rendered.safeTop, 48, 'safeArea reads statusBarHeight from getSystemInfoSync')
  assert.equal(rendered.safeBottom, 34, 'safeArea computes bottom inset from getSystemInfoSync')

  const expectedLegacy = computeCalendarRowHeight({
    viewportWidth: 414,
    viewportHeight: 896,
    navBarHeightPx: rendered.navBarHeight,
    density: 'compact',
    days: rendered.days
  })
  const fallbackGeometry = computeCalendarRowHeight({
    viewportWidth: 390,
    viewportHeight: 761,
    navBarHeightPx: rendered.navBarHeight,
    density: 'compact',
    days: rendered.days
  })
  assert.notEqual(
    expectedLegacy.heightPx,
    fallbackGeometry.heightPx,
    'test viewport must distinguish real legacy metrics from the 390x761 fallback'
  )
  assert.equal(rendered.calendarRowHeightPx, expectedLegacy.heightPx, 'Home row height uses real legacy viewport')
  assert.equal(rendered.dialSizePx, expectedLegacy.dialSizePx, 'Home dial uses real legacy viewport width/height')
})

test('safeArea and Home still fall back to default geometry when both modern and legacy viewport APIs fail', async (t) => {
  const app = createMiniProgram({
    storage: { roomCode: 'ROOM01' },
    now: '2026-06-26T12:00:00+08:00'
  })
  t.after(() => app.teardown())

  app.wx.getWindowInfo = () => { throw new Error('unavailable') }
  app.wx.getSystemInfoSync = () => { throw new Error('unavailable') }
  app.cloud.when({ name: 'dataOp', data: { action: 'list', collection: 'periods' } })
    .reply({ code: 0, data: [], roomStatus: 'paired' })
  app.cloud.when({ name: 'dataOp', data: { action: 'list', collection: 'memories' } })
    .reply({ code: 0, data: [], roomStatus: 'paired' })

  const home = app.launch('/pages/index/index')
  await app.settle()
  const rendered = app.rendered(home)

  assert.equal(rendered.safeTop, 44)
  assert.equal(rendered.safeBottom, 0)
  const expectedFallback = computeCalendarRowHeight({
    viewportWidth: 390,
    viewportHeight: 761,
    navBarHeightPx: rendered.navBarHeight,
    density: 'compact',
    days: rendered.days
  })
  assert.equal(rendered.dialSizePx, expectedFallback.dialSizePx)
  assert.equal(rendered.calendarRowHeightPx, expectedFallback.heightPx)
})

test('wxWindow falls back to getSystemInfoSync when getWindowInfo reports zero screenHeight or omits pixelRatio', (t) => {
  const originalWx = global.wx
  t.after(() => { global.wx = originalWx })

  let legacyCalls = 0
  global.wx = {
    getWindowInfo: () => ({
      windowWidth: 390,
      windowHeight: 844,
      screenHeight: 0,
      safeArea: { top: 0, bottom: 0, left: 0, right: 0 }
    }),
    getSystemInfoSync: () => {
      legacyCalls += 1
      return {
        windowWidth: 390,
        windowHeight: 844,
        screenHeight: 844,
        safeArea: { top: 47, bottom: 810, left: 0, right: 390 },
        pixelRatio: 3
      }
    }
  }

  // Unready zero screenHeight must fall back to legacy safe-area metrics instead of short-circuiting to 0.
  assert.equal(wxWindow.getSafeBottomInset(), 34)
  assert.equal(legacyCalls, 1)

  // Missing pixelRatio in getWindowInfo supplements positive pixelRatio from getSystemInfoSync.
  assert.deepEqual(wxWindow.getViewportMetrics(), {
    viewportWidth: 390,
    viewportHeight: 844,
    pixelRatio: 3
  })
  assert.equal(legacyCalls, 2)

  // Non-positive pixelRatio (0 / -1) in getWindowInfo also supplements from getSystemInfoSync.
  global.wx.getWindowInfo = () => ({ windowWidth: 390, windowHeight: 844, pixelRatio: 0 })
  assert.deepEqual(wxWindow.getViewportMetrics(), {
    viewportWidth: 390,
    viewportHeight: 844,
    pixelRatio: 3
  })
  assert.equal(legacyCalls, 3)

  // When neither API yields a positive pixelRatio, viewport metrics still return width/height with pixelRatio: null.
  global.wx.getSystemInfoSync = () => {
    legacyCalls += 1
    return { windowWidth: 390, windowHeight: 844, pixelRatio: 0 }
  }
  assert.deepEqual(wxWindow.getViewportMetrics(), {
    viewportWidth: 390,
    viewportHeight: 844,
    pixelRatio: null
  })
  assert.equal(legacyCalls, 4)

  // Legacy throwing while supplementing pixelRatio still preserves modern width/height with pixelRatio: null.
  global.wx.getSystemInfoSync = () => {
    legacyCalls += 1
    throw new Error('legacy unavailable')
  }
  assert.deepEqual(wxWindow.getViewportMetrics(), {
    viewportWidth: 390,
    viewportHeight: 844,
    pixelRatio: null
  })
  assert.equal(legacyCalls, 5)
})
