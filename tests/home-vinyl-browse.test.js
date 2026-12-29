const assert = require('node:assert/strict')
const test = require('node:test')
const jadeCalendar = require('./fixtures/jade-calendar.cjs')
const selectors = { '.vinyl-frame': { left: 50, top: 140, width: 200, height: 200 } }
const { renderWxmlAttribute } = require('./wxmlTemplate')
const { markup } = require('./tools/monthlyRecapProof.cjs')
const { vinylSurface, tag } = require('./tools/monthlyVinylSurface.cjs')

function recapEntry(frame) {
  assert.ok(frame.hasLoadedHomeData && !frame.noRoom && !frame.pageHidden && !frame.pageObscured)
  const entry = attributes('month-summary', frame)
  assert.equal(entry['wx:if'], 'true', 'recap must be reachable through the rendered Home entry')
  assert.equal(attributes('empty-guide', frame)['wx:if'], 'false')
  return entry
}

function dispatchRecap(surface, frame) {
  const entry = recapEntry(frame)
  surface.app.dispatch(surface.home, entry.bindtap, { currentTarget: { dataset: { revision: entry['data-revision'] } } })
}

async function openRecap(t, options) {
  const surface = await vinylSurface(options)
  t.after(() => surface.app.teardown())
  dispatchRecap(surface, surface.data())
  await surface.app.settle()
  assert.equal(surface.data().infoSheetMode, 'recap')
  assert.equal(surface.data().infoSheetPhase, 'open')
  return surface
}

function attributes(name, data, scope = {}) {
  const node = tag(name)
  assert.ok(node, `missing .${name}`)
  return Object.fromEntries(Object.entries(node.attrs).map(([key, value]) =>
    [key, /^(catch|change):/.test(key) ? value : renderWxmlAttribute(value, { ...data, ...scope })]))
}

function step(surface, direction, frame = surface.data()) {
  const button = attributes('vinyl-' + direction, frame)
  const dataset = Object.fromEntries(Object.entries(button).filter(([name]) => name.startsWith('data-'))
    .map(([name, value]) => [name.slice(5), value]))
  return surface.tap(button.bindtap, dataset)
}

function touch(surface, type, point, frame = surface.data()) {
  const disc = attributes('vinyl-frame', frame)
  const binding = disc['catch:touch' + type]
  assert.ok(binding, `disc must own touch${type}`)
  const dataset = Object.fromEntries(Object.entries(disc).filter(([name]) => name.startsWith('data-'))
    .map(([name, value]) => [name.slice(5), value]))
  const touches = point ? [{ identifier: 1, clientX: point[0], clientY: point[1] }] : []
  const active = type === 'start' || type === 'move'
  surface.app.dispatch(surface.home, binding.slice(2, -2), {
    currentTarget: { dataset }, touches: active ? touches : [], changedTouches: active ? [] : touches
  })
}

function assertCurrent(data, expectedIndex, day) {
  const rows = data.monthlyRecap.highlightItems
  const prev = attributes('vinyl-prev', data)
  const next = attributes('vinyl-next', data)
  const status = attributes('vinyl-status', data)
  const list = attributes('vinyl-details', data)
  const expectedPrevText = expectedIndex === 0 ? '已是首条' : '上一条'
  const expectedNextText = expectedIndex === rows.length - 1 ? '已是末条' : '下一条'
  const rendered = markup(data)
  for (const [direction, button, disabled, text] of [
    ['prev', prev, expectedIndex <= 0, expectedPrevText],
    ['next', next, expectedIndex === rows.length - 1, expectedNextText]
  ]) {
    assert.equal(tag('vinyl-' + direction).tag, 'button')
    assert.equal(button['wx:if'], 'true')
    assert.equal(button.disabled, String(disabled))
    assert.equal(button['aria-disabled'], String(disabled))
    assert.equal(button['aria-label'], text)
    assert.match(rendered, new RegExp(`class="[^"]*vinyl-${direction}[^"]*"[^>]*>${text}</button>`))
  }
  assert.equal(list['scroll-y'], 'true')
  assert.equal(tag('vinyl-details').tag, 'scroll-view')
  assert.ok(status['aria-label'].includes(`${day}日`))
  const selected = rows.map((item, index) => attributes('recap-highlight-row', data, { item, index }))
    .filter(row => row.class.split(' ').includes('vinyl-current'))
  assert.equal(selected.length, 1)
  assert.equal(list['scroll-into-view'], selected[0].id)
  assert.equal(selected[0]['aria-label'], rows[expectedIndex].text)
  assert.ok(status['aria-label'].endsWith(rows[expectedIndex].text))
}

const calendarTargets = {
  nextMonth: '2026-07-12', prevMonth: '2026-05-12', jumpToToday: '2026-06-22',
  previous: '2026-06-03', next: '2026-06-20', swipeLeft: '2026-07-12', swipeRight: '2026-05-12'
}

function backgroundAction({ app, home }, frame, handler) {
  if (handler === 'previous' || handler === 'next') {
    const entry = attributes('review-entry', frame, { side: handler })
    const dataset = { side: entry['data-side'], date: entry['data-date'] }
    return () => app.dispatch(home, entry.bindtap, { currentTarget: { dataset } })
  }
  if (handler === 'swipeLeft' || handler === 'swipeRight') {
    const start = { identifier: 1, pageX: 150, pageY: 200 }
    const end = { ...start, pageX: handler === 'swipeLeft' ? 50 : 250 }
    return () => {
      app.dispatch(home, 'monthSwipe.touchStart', { touches: [start] })
      app.dispatch(home, 'monthSwipe.touchMove', { touches: [end] })
      app.dispatch(home, 'monthSwipe.touchEnd', { changedTouches: [end] })
    }
  }
  return () => app.dispatch(home, handler)
}

for (const handler of ['openSelectedDay', 'openMonthPicker', ...Object.keys(calendarTargets)]) {
  test(`a queued ${handler} cannot pass through a newly mounted or leaving recap`, async t => {
    const surface = await vinylSurface()
    const { app, home, data, tap } = surface
    t.after(() => app.teardown())
    await tap('onDayTap', { date: '2026-06-12' })
    const before = data()
    assert.equal(before.selectedDate, '2026-06-12')
    const send = backgroundAction(surface, before, handler)
    dispatchRecap(surface, before)
    assert.equal(data().pageObscured, false, 'the previous view can still dispatch a tap')
    send()
    await app.settle()
    const open = data()
    assert.equal(open.infoSheetPhase, 'open')
    assert.equal(open.monthlyRecap.subtitle, '2026年6月')
    assert.equal(open.selectedDate, before.selectedDate)
    assert.equal(open.dayActionsMounted, false)
    assert.equal(open.monthPickerMounted, false)
    assert.equal(open.selectedDayDetail, null)
    app.dispatch(home, 'closeInfoSheet')
    send()
    await app.settle()
    assert.equal(data().infoSheetPhase, 'leaving')
    assert.equal(data().monthlyRecap, null)
    assert.equal(data().selectedDayDetail, null)
    await app.advance(199)
    send()
    await app.advance(1)
    assert.equal(data().pageObscured, false)
    assert.equal(data().selectedDate, before.selectedDate)
    assert.equal(data().selectedDayDetail, null)
    assert.equal(data().monthlyRecap, null)
    assert.equal(app.cloud.calls.length, 2)
    send()
    await app.settle()
    if (handler === 'openSelectedDay') assert.equal(data().selectedDayDetail.memories.length, 2)
    else if (handler === 'openMonthPicker') assert.equal(data().monthPickerPhase, 'open')
    else assert.equal(data().selectedDate, calendarTargets[handler])
  })
}

test('a recap covering a same-frame month picker shields year and month until it unmounts', async t => {
  const surface = await vinylSurface()
  const { app, home, data, tap } = surface
  t.after(() => app.teardown())
  const before = data()
  app.dispatch(home, 'openMonthPicker')
  dispatchRecap(surface, before)
  await app.settle()
  assert.equal(data().monthPickerPhase, 'open')
  assert.equal(data().infoSheetPhase, 'open')
  await tap('shiftJumpYear', { delta: 1 })
  await tap('selectJumpMonth', { month: 7 })
  assert.equal(data().jumpYear, 2026)
  assert.equal(data().monthPickerPhase, 'open')
  assert.equal(data().monthlyRecap.subtitle, '2026年6月')
  await tap('closeInfoSheet')
  await app.advance(200)
  await tap('shiftJumpYear', { delta: 1 })
  await tap('selectJumpMonth', { month: 7 })
  assert.equal(data().selectedDate, '2027-08-22')
})

test('a recap cancels the pending turn and restores the Home dial only after final unmount', async t => {
  const { dateDialSurface } = require('./tools/dateDialSurface.cjs')
  const surface = await dateDialSurface()
  const { app, home, data, frames } = surface
  t.after(() => app.teardown())
  app.dispatch(home, 'prevMonth')
  await app.settle()
  assert.equal(data().dialPainted, true)
  assert.notEqual(app.viewStyle(home, '.calendar-turn').transform, 'translateX(0px)')
  dispatchRecap(surface, data())
  await app.advance(32)
  assert.equal(data().infoSheetPhase, 'open')
  assert.equal(data().dialPainted, false)
  assert.equal(frames.size, 0)
  for (const selector of ['.calendar-turn', '.month-turn']) {
    const layer = app.viewStyle(home, selector)
    assert.equal(layer.transform, 'translateX(0px)')
    assert.equal(layer.transition, 'none')
  }
  app.dispatch(home, 'closeInfoSheet')
  await app.advance(199)
  assert.equal(data().dialPainted, false)
  await app.advance(1)
  assert.equal(data().dialPainted, true)
  assert.equal(data().selectedDate, '2026-05-22')
})

test('tapping a tick selects the first covering row, keeps its actual day and clears selection on empty dates', async t => {
  const records = jadeCalendar()
  records.periods[1].startDate = '2026-05-30'
  records.periods.push({ startDate: '2026-06-02', endDate: '2026-06-04' })
  const surface = await openRecap(t, { records, selectors })
  const { app, data } = surface
  const tapDay = async point => {
    touch(surface, 'start', point)
    touch(surface, 'end', point)
    await app.settle()
  }
  // June, 200px disc centred at (150,240): 132°, 24°, 48°, 180°.
  await tapDay([217, 300])
  assertCurrent(data(), 3, 12)
  assert.equal(attributes('vinyl-pointer', data()).style, 'transform:rotate(132deg)')
  await tapDay([187, 158])
  assertCurrent(data(), 0, 3)
  assert.match(attributes('vinyl-status', data())['aria-label'], /5月30.+6月5/)
  await tapDay([217, 180])
  assertCurrent(data(), 0, 5)
  assert.equal(attributes('vinyl-pointer', data()).style, 'transform:rotate(48deg)')
  await tapDay([150, 330])
  assert.equal(attributes('vinyl-status', data())['aria-label'], '16日 · 无记录')
  assert.equal(attributes('vinyl-pointer', data()).style, 'transform:rotate(180deg)')
  assert.equal(data().monthlyRecap.cursor.index, -1)
  assert.equal(attributes('vinyl-prev', data()).disabled, 'true')
  await step(surface, 'next')
  assertCurrent(data(), 0, 1)
  assert.equal(data().selectedDate, records.today)
  assert.equal(data().dayActionsMounted, false)
  assert.deepEqual(app.clipboard, [])
  assert.equal(app.cloud.calls.length, 2)
})

test('disc drags preview locally, cancel restores the committed day and only release publishes a selection', async t => {
  const surface = await openRecap(t, { selectors, reducedMotion: true })
  const { data, home, app } = surface
  const before = home.setDataCalls.length
  const preview = () => app.viewStyle(home, '.vinyl-arm').transform
  const drag = () => {
    touch(surface, 'start', [150, 150])
    for (const point of [[198, 181], [220, 225], [230, 260], [217, 300]]) touch(surface, 'move', point)
    assert.equal(preview(), 'rotate(132deg)')
  }
  drag()
  touch(surface, 'cancel')
  touch(surface, 'end', [217, 300])
  await app.settle()
  assert.equal(preview(), '')
  assertCurrent(data(), 0, 1)
  drag()
  assert.equal(home.setDataCalls.length, before)
  touch(surface, 'end', [217, 300])
  await app.settle()
  assertCurrent(data(), 2, 12)
  assert.equal(home.setDataCalls.length, before + 2)
  assert.deepEqual(Object.keys(home.setDataCalls.at(-1)), ['monthlyRecap.cursor.scrollIntoView'])
  assert.equal(preview(), '')
  assert.equal(data().infoSheetPhase, 'open')
  assert.equal(data().pageObscured, true)
  assert.equal(app.tabBar.visible, false)
  assert.equal(data().selectedDate, '2026-06-22')
  assert.equal(app.cloud.calls.length, 2)
  assert.deepEqual(app.clipboard, [])
})

test('reopening while dragging discards the old preview, release and queued step even in the same month', async t => {
  const surface = await openRecap(t, { selectors })
  const { app, home, tap, data, open } = surface
  await step(surface, 'next')
  const old = data()
  touch(surface, 'start', [150, 150])
  touch(surface, 'move', [217, 300])
  assert.ok(app.viewStyle(home, '.vinyl-arm').transform)
  await tap('closeInfoSheet')
  assert.equal(data().monthlyRecap, null)
  await open()
  assert.equal(app.viewStyle(home, '.vinyl-arm').transform, '')
  touch(surface, 'end', [217, 300], old)
  await step(surface, 'next', old)
  await app.advance(240)
  assertCurrent(data(), 0, 1)
  touch(surface, 'start', [150, 150])
  touch(surface, 'move', [217, 300], old)
  touch(surface, 'end', [217, 300], old)
  await app.settle()
  assertCurrent(data(), 0, 1)
  touch(surface, 'end', [187, 158])
  await app.settle()
  assertCurrent(data(), 0, 3)
  await tap('closeInfoSheet')
  await app.advance(200)
  await tap('prevMonth')
  await open()
  assertCurrent(data(), 0, 4)
  await step(surface, 'next', old)
  assertCurrent(data(), 0, 4)
  assert.equal(data().monthlyRecap.subtitle, '2026年5月')
  assert.doesNotMatch(data().monthlyRecap.copyText, /6月12/)
  touch(surface, 'start', [150, 150])
  app.wx.setStorageSync('roomCode', 'ROOM02')
  touch(surface, 'end', [217, 300])
  await app.settle()
  assert.equal(data().monthlyRecap, null)
  assert.equal(app.cloud.calls.length, 2)
  assert.deepEqual(app.clipboard, [])
})

test('a fully synced empty Room shows the first-record guide instead of a recap entry', async t => {
  const surface = await vinylSurface({ records: { ...jadeCalendar(), periods: [], memories: [] } })
  t.after(() => surface.app.teardown())
  const frame = surface.data()
  assert.ok(frame.hasLoadedHomeData && !frame.noRoom && !frame.pageObscured)
  assert.equal(attributes('empty-guide', frame)['wx:if'], 'true')
  assert.equal(attributes('month-summary', frame)['wx:if'], 'false')
  assert.equal(frame.monthlyRecap, null)
})

for (const missing of ['periods', 'memories']) {
  test(`an empty synced collection with ${missing} unavailable shows incomplete text and no empty-day controls`, async t => {
    const records = { ...jadeCalendar(), periods: [], memories: [], [missing]: null }
    const { data, queries, app } = await openRecap(t, { records })
    const frame = data()
    const recap = frame.monthlyRecap
    assert.equal(recap.subtitle, '2026年6月')
    assert.equal(recap.periodDays, missing === 'periods' ? null : 0)
    assert.equal(recap.memoryCount, missing === 'memories' ? null : 0)
    assert.match(recap.copyText, missing === 'periods' ? /本月经期未同步/ : /本月欢乐时光未同步/)
    assert.doesNotMatch(recap.copyText, /无记录/)
    assert.equal(recap.vinyl, null)
    assert.equal(queries.length, 0)
    assert.deepEqual(recap.highlightItems, [])
    assert.equal(attributes('vinyl-nav', frame)['wx:if'], '')
    assert.equal(app.cloud.calls.length, 2)
  })
}

test('a June without rows still names an empty tick without rendering empty stepper buttons', async t => {
  const records = { ...jadeCalendar(), periods: [], memories: [{ _id: 'may', date: '2026-05-01', note: '五月散步' }] }
  const surface = await openRecap(t, { records, selectors })
  assert.equal(surface.data().monthlyRecap.subtitle, '2026年6月')
  assert.equal(surface.data().monthlyRecap.vinylReady, true)
  assert.doesNotMatch(surface.data().monthlyRecap.copyText, /5月1⁠日|五月散步/)
  touch(surface, 'start', [150, 330])
  touch(surface, 'end', [150, 330])
  await surface.app.settle()
  const frame = surface.data()
  assert.equal(attributes('vinyl-nav', frame)['wx:if'], 'true')
  assert.equal(attributes('vinyl-status', frame)['aria-label'], '16日 · 无记录')
  for (const name of ['vinyl-prev', 'vinyl-next']) assert.equal(attributes(name, frame)['wx:if'], 'false')
  assert.doesNotMatch(markup(frame), /class="[^"]*vinyl-step/)
  assert.deepEqual(frame.monthlyRecap.highlightItems, [])
})

test('a single-item month disables both steppers with 已是首条/已是末条 and recovers from an empty tick', async t => {
  const records = { ...jadeCalendar(), periods: [], memories: [{ _id: 'only', date: '2026-06-12', note: '独一条记录' }] }
  const surface = await openRecap(t, { records, selectors })
  const { app, data } = surface
  assertCurrent(data(), 0, 12)
  await step(surface, 'prev')
  assertCurrent(data(), 0, 12)
  await step(surface, 'next')
  assertCurrent(data(), 0, 12)
  touch(surface, 'start', [150, 330])
  touch(surface, 'end', [150, 330])
  await app.settle()
  const empty = data()
  assert.equal(empty.monthlyRecap.cursor.index, -1)
  assert.equal(attributes('vinyl-status', empty)['aria-label'], '16日 · 无记录')
  assert.equal(attributes('vinyl-prev', empty).disabled, 'true')
  assert.equal(attributes('vinyl-prev', empty)['aria-label'], '上一条')
  assert.equal(attributes('vinyl-next', empty).disabled, 'false')
  assert.equal(attributes('vinyl-next', empty)['aria-label'], '下一条')
  await step(surface, 'next')
  assertCurrent(data(), 0, 12)
  assert.equal(data().selectedDate, records.today)
})

test('stepping across the five June items highlights two June 12 memories separately without moving the disc pointer', async t => {
  const records = jadeCalendar()
  records.memories[3].note = '一起做了手擀面'
  records.memories[4].note = '饭后散步，遇到一只猫'
  const surface = await openRecap(t, { records, selectors })
  const { data } = surface
  assert.equal(data().monthlyRecap.vinylReady, true)
  assertCurrent(data(), 0, 1)
  assert.equal(attributes('vinyl-pointer', data()).style, 'transform:rotate(0deg)')
  await step(surface, 'prev')
  assertCurrent(data(), 0, 1)
  for (const [index, day, degrees] of [[1, 3, 24], [2, 12, 132], [3, 12, 132], [4, 20, 228]]) {
    await step(surface, 'next')
    assertCurrent(data(), index, day)
    assert.equal(attributes('vinyl-pointer', data()).style, `transform:rotate(${degrees}deg)`)
  }
  await step(surface, 'next')
  assertCurrent(data(), 4, 20)
  assert.equal(data().selectedDate, records.today)
})

test('partial sync omits the vinyl disc while keeping known rows browsable with boundary labels', async t => {
  const records = { ...jadeCalendar(), periods: null }
  records.memories[3].note = '半同步第一条'
  records.memories[4].note = '半同步第二条'
  const surface = await openRecap(t, { records })
  const { data } = surface
  assert.equal(data().monthlyRecap.vinyl, null)
  assert.ok(!data().monthlyRecap.vinylReady)
  assert.equal(data().monthlyRecap.highlightItems.length, 4)
  assertCurrent(data(), 0, 3)
  await step(surface, 'next')
  assertCurrent(data(), 1, 12)
  await step(surface, 'next')
  assertCurrent(data(), 2, 12)
  await step(surface, 'next')
  assertCurrent(data(), 3, 20)
  await step(surface, 'next')
  assertCurrent(data(), 3, 20)
  assert.equal(data().selectedDate, records.today)
})

test('retapping a date reissues the same row anchor after a free scroll, without resending the list', async t => {
  const surface = await openRecap(t, { selectors })
  const { app, data, home } = surface
  const first = attributes('vinyl-details', data())['scroll-into-view']
  const before = home.setDataCalls.length
  touch(surface, 'start', [150, 150])
  touch(surface, 'end', [150, 150])
  await app.settle()
  assertCurrent(data(), 0, 1)
  assert.notEqual(attributes('vinyl-details', data())['scroll-into-view'], first)
  assert.doesNotMatch(JSON.stringify(home.setDataCalls.slice(before)), /detailRanges|highlightItems|copyText|shareText/)
})

test('native buttons visit every recap row in list order without canvas, including two memories on one day', async t => {
  const records = jadeCalendar()
  records.memories[3].note = '清晨沿河散步'
  records.memories[4].note = '夜里看月亮'
  const surface = await openRecap(t, { records, failure: 'node', reducedMotion: true })
  const { data, app } = surface
  const before = data()
  assert.equal(before.monthlyRecap.vinyl, null)
  const nbsp = String.fromCharCode(0x00a0)
  assert.deepEqual(before.monthlyRecap.highlightItems.slice(2, 4).map(item => item.summary), [
    `第 1${nbsp}次`,
    `第 2${nbsp}次`
  ])
  assert.doesNotMatch(JSON.stringify(before.monthlyRecap), /清晨沿河散步|夜里看月亮/)
  assertCurrent(before, 0, 1)
  for (const [direction, index, day] of [['prev', 0, 1], ['next', 1, 3], ['next', 2, 12], ['next', 3, 12], ['next', 4, 20], ['next', 4, 20], ['prev', 3, 12]]) {
    await step(surface, direction)
    assertCurrent(data(), index, day)
  }
  assert.equal(data().monthlyRecap.copyText, before.monthlyRecap.copyText)
  assert.equal(data().selectedDate, before.selectedDate)
  assert.equal(data().dayActionsMounted, false)
  assert.equal(app.cloud.calls.length, 2)
  assert.deepEqual(app.clipboard, [])
})

test('stepping or picking a recap row commits the row id before scroll-into-view and ignores stale or closed callbacks', async t => {
  const surface = await vinylSurface({ selectors })
  const { app, home, data } = surface
  t.after(() => app.teardown())
  dispatchRecap(surface, data())
  await app.settle()

  const before = home.setDataCalls.length
  await step(surface, 'next')
  const patches = home.setDataCalls.slice(before)
  assert.equal(patches.length, 2, 'seekRecap mounts the new row id first, then commits scroll-into-view')
  const firstPatch = patches[0]['monthlyRecap.cursor']
  assert.ok(firstPatch && firstPatch.anchor, 'first commit mounts the new row anchor id')
  assert.equal(firstPatch.scrollIntoView, '', 'first commit clears scroll-into-view until the child id renders')
  assert.equal(patches[1]['monthlyRecap.cursor.scrollIntoView'], firstPatch.anchor, 'second commit triggers native scroll-into-view on the mounted id')
  assertCurrent(data(), 1, 3)

  // Closing the sheet before the first commit settles suppresses the delayed scroll-into-view patch
  const closeStart = home.setDataCalls.length
  app.dispatch(home, 'stepRecap', { currentTarget: { dataset: { step: 1, revision: data().monthlyRecap.revision } } })
  app.dispatch(home, 'closeInfoSheet')
  await app.settle()
  assert.equal(
    home.setDataCalls.slice(closeStart).some(patch => Object.prototype.hasOwnProperty.call(patch, 'monthlyRecap.cursor.scrollIntoView')),
    false,
    'closing the recap suppresses the pending scroll-into-view commit'
  )
})
