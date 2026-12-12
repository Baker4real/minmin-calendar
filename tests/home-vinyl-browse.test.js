const assert = require('node:assert/strict')
const test = require('node:test')
const jadeCalendar = require('./fixtures/jade-calendar.cjs')
const selectors = { '.vinyl-frame': { left: 50, top: 140, width: 200, height: 200 } }
const { renderWxmlAttribute } = require('./wxmlTemplate')
const { vinylSurface, tag } = require('./tools/monthlyVinylSurface.cjs')

async function openRecap(t, options) {
  const surface = await vinylSurface(options)
  t.after(() => surface.app.teardown())
  await surface.open()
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
  for (const [direction, button, disabled] of [['prev', prev, expectedIndex <= 0], ['next', next, expectedIndex === rows.length - 1]]) {
    assert.equal(tag('vinyl-' + direction).tag, 'button')
    assert.equal(button.disabled, String(disabled))
    assert.equal(button['aria-disabled'], String(disabled))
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
  assert.equal(home.setDataCalls.length, before + 1)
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
  assert.doesNotMatch(data().monthlyRecap.shareText, /6月12/)
  touch(surface, 'start', [150, 150])
  app.wx.setStorageSync('roomCode', 'ROOM02')
  touch(surface, 'end', [217, 300])
  await app.settle()
  assert.equal(data().monthlyRecap, null)
  assert.equal(app.cloud.calls.length, 2)
  assert.deepEqual(app.clipboard, [])
})

test('a whole month without rows still names an empty tick without claiming missing data is empty', async t => {
  const records = { ...jadeCalendar(), periods: [], memories: [] }
  const surface = await openRecap(t, { records, selectors })
  touch(surface, 'start', [150, 330])
  touch(surface, 'end', [150, 330])
  await surface.app.settle()
  const frame = surface.data()
  assert.equal(attributes('vinyl-nav', frame)['wx:if'], 'true')
  assert.equal(attributes('vinyl-status', frame)['aria-label'], '16日 · 无记录')
  for (const name of ['vinyl-prev', 'vinyl-next']) assert.equal(attributes(name, frame).disabled, 'true')
  assert.deepEqual(frame.monthlyRecap.highlightItems, [])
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
  assert.doesNotMatch(JSON.stringify(home.setDataCalls.slice(before)), /detailRanges|highlightItems|shareText/)
})

test('native buttons visit every recap row in list order without canvas, including two memories on one day', async t => {
  const records = jadeCalendar()
  records.memories[3].note = '清晨沿河散步'
  records.memories[4].note = '夜里看月亮'
  const surface = await openRecap(t, { records, failure: 'node', reducedMotion: true })
  const { data, app } = surface
  const before = data()
  assert.equal(before.monthlyRecap.vinyl, null)
  assert.deepEqual(before.monthlyRecap.highlightItems.slice(2, 4).map(item => item.summary), ['清晨沿河散步', '夜里看月亮'])
  assertCurrent(before, 0, 1)
  for (const [direction, index, day] of [['prev', 0, 1], ['next', 1, 3], ['next', 2, 12], ['next', 3, 12], ['next', 4, 20], ['next', 4, 20], ['prev', 3, 12]]) {
    await step(surface, direction)
    assertCurrent(data(), index, day)
  }
  assert.equal(data().monthlyRecap.shareText, before.monthlyRecap.shareText)
  assert.equal(data().selectedDate, before.selectedDate)
  assert.equal(data().dayActionsMounted, false)
  assert.equal(app.cloud.calls.length, 2)
  assert.deepEqual(app.clipboard, [])
})
