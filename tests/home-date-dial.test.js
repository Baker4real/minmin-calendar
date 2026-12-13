const assert = require('node:assert/strict')
const test = require('node:test')
const { dateDialSurface } = require('./tools/dateDialSurface.cjs')
const { evaluateWxmlExpression } = require('./wxmlTemplate')

test('Jade draws two bundles of 31 distinct silk paths once on entry with no private text', async t => {
  const surface = await dateDialSurface()
  t.after(() => surface.app.teardown())
  const { commands, canvas, tag } = surface
  assert.ok(commands.length > 0, 'no ink on the dial')
  assert.equal(tag('dial-canvas').attrs.type, '2d')
  assert.equal(tag('dial-canvas').attrs['aria-hidden'], 'true')
  assert.equal(evaluateWxmlExpression(tag('dial-number').attrs['wx:if'].slice(2, -2), surface.data()), false)
  assert.equal(canvas.width, Math.round(surface.data().dialSizePx * 3))
  assert.equal(canvas.height, canvas.width)
  const paths = []
  for (const [op, ...args] of commands) {
    if (op === 'moveTo') paths.push([args])
    if (op === 'lineTo') paths.at(-1).push(args)
  }
  assert.equal(new Set(paths.map(points => JSON.stringify(points))).size, 62)
  assert.equal(paths.length, 62)
  assert.ok(paths.every(points => points.length > 32 && points.flat().every(Number.isFinite)))
  assert.doesNotMatch(JSON.stringify(commands), /合成私密标记|example-|ROOM01|fillText|strokeText/)
  assert.equal(surface.frames.size, 0, 'static dates must sleep')
})

test('Jade keeps coral, mint and pearl reflections in the public date-dial silk output', async t => {
  const surface = await dateDialSurface()
  t.after(() => surface.app.teardown())
  const colors = new Set(surface.commands
    .filter(([op, key]) => op === '=' && key === 'strokeStyle')
    .flatMap(([, , value]) => value.stops ? value.stops.map(([, color]) => color) : [value]))
  for (const color of ['#FFAB9F', '#9DE2CF', '#E3F3EB']) {
    assert.ok(colors.has(color), `missing silk reflection ${color}`)
  }
})

test('Jade retargets from the visible silk frame, finishes in 280ms and never streams page data', async t => {
  const surface = await dateDialSurface()
  t.after(() => surface.app.teardown())
  const { commands, frames, home } = surface
  const ink = () => commands.splice(0).filter(([op]) => op === 'moveTo' || op === 'lineTo').flatMap(([, x, y]) => [x, y])
  const start = ink()
  await surface.tap('day-cell', { date: '2026-06-03' })
  assert.equal(frames.size, 1)
  await surface.frame(24)
  const midway = ink()
  assert.equal(midway.length, start.length)
  assert.ok(midway.some((x, i) => Math.abs(x - start[i]) > 1))
  await surface.tap('day-cell', { date: '2026-06-12' })
  await surface.tap('day-cell', { date: '2026-06-22' })
  assert.equal(surface.data().selectedDate, '2026-06-22')
  assert.equal(frames.size, 1, 'no animation queue')
  const calls = home.setDataCalls.length
  await surface.frame(0)
  const resumed = ink()
  assert.equal(resumed.length, midway.length)
  assert.ok(resumed.every((x, i) => Math.abs(x - midway[i]) < 0.001), 'discontinuous retarget')
  await surface.frame(32)
  const turning = ink()
  assert.ok(turning.some((x, i) => Math.abs(x - start[i]) > 1))
  assert.ok(turning.every((x, i) => Math.abs(x - start[i]) <= Math.abs(midway[i] - start[i]) + 0.001))
  await surface.frame(247)
  ink()
  assert.equal(frames.size, 1)
  await surface.frame(1)
  assert.deepEqual(ink(), start, 'the final frame must be exactly 22')
  assert.equal(frames.size, 0)
  assert.equal(home.setDataCalls.length, calls)
})

test('Jade keeps native date, weekday and details on canvas failure, missing frame APIs or reduced motion', async t => {
  for (const failure of ['no-frames', 'missing', 'throw', 'query', 'lost', 'reduced']) {
    await t.test(failure, async t => {
      const surface = await dateDialSurface({ failure, reducedMotion: failure === 'reduced' })
      t.after(() => surface.app.teardown())
      await surface.tap('day-cell', { date: '2026-06-03' })
      await surface.frame(20)
      const data = surface.data()
      assert.ok(evaluateWxmlExpression(surface.tag('dial-number').attrs['wx:if'].slice(2, -2), data))
      assert.equal(data.dateDial.digits, '03')
      assert.equal(data.dateDial.weekday, '周三')
      assert.equal(surface.frames.size, 0)
      if (failure !== 'lost') assert.equal(surface.commands.length, 0)
      await surface.tap('date-dial')
      assert.equal(surface.data().selectedDayDetail.memories[0].note, '合成私密标记')
    })
  }
})

test('Jade review reverses mid-morph without a stale month, frame stream or extra list read', async t => {
  const surface = await dateDialSurface()
  t.after(() => surface.app.teardown())
  const { app, home, data, frames, commands } = surface
  await surface.tap('day-cell', { date: '2026-06-01' })
  await surface.frame(280)
  const start = home.setDataCalls.length
  await surface.tap('review-entry', { side: 'previous', date: '2026-05-28' })
  assert.equal(surface.canvas.width, Math.round(data().dialSizePx * 3))
  await surface.frame(24)
  assert.equal(frames.size, 1)
  const late = [...frames.values()][0]
  await surface.tap('review-entry', { side: 'next', date: '2026-06-01' })
  assert.equal(surface.canvas.width, Math.round(data().dialSizePx * 3))
  const drawn = commands.length
  late(Date.now())
  assert.equal(commands.length, drawn)
  await surface.frame(280)
  const commits = home.setDataCalls.slice(start)
  assert.deepEqual(commits.map(p => [p.year, p.month, p.selectedDate, p.dateDial.digits, p.days.find(d => d.date).date]), [
    [2026, 4, '2026-05-28', '28', '2026-05-01'], [2026, 5, '2026-06-01', '01', '2026-06-01']
  ])
  assert.equal(frames.size, 0)
  assert.equal(data().dayActionsMounted, false)
  assert.equal(app.cloud.calls.length, 2)
  assert.doesNotMatch(JSON.stringify([commits, commands]), /合成私密标记|example-|ROOM01/)
})

test('scrolling under the month heading clears canvas once, keeps it positioned and restores the latest selection', async t => {
  const surface = await dateDialSurface()
  const { app, home, data, frames, tag } = surface
  t.after(() => app.teardown())
  const visible = name => evaluateWxmlExpression(tag(name).attrs['wx:if'].slice(2, -2), data())
  const scroll = async scrollTop => {
    home.onPageScroll({ scrollTop })
    await app.settle()
  }
  await surface.tap('day-cell', { date: '2026-06-12' })
  await surface.frame(20)
  await scroll(4)
  assert.equal(data().dialPainted, true, 'a slight scroll leaves the unobscured silk intact')
  await scroll(16)
  assert.equal(data().dialPainted, true)
  const late = [...frames.values()][0]
  await scroll(17)
  // Keep an empty surface in the scrolling view so native coordinates stay in sync.
  assert.equal(visible('dial-canvas'), true)
  assert.equal(data().dialPainted, false)
  assert.equal(surface.commands.at(-1)[0], 'clearRect')
  const cleared = surface.commands.length
  late(Date.now())
  assert.equal(frames.size, 0)
  await scroll(50)
  assert.equal(visible('dial-number'), true)
  await scroll(86)
  assert.equal(visible('dial-canvas'), true)
  assert.equal(surface.commands.length, cleared)
  assert.equal(visible('dial-number'), true)
  assert.equal(frames.size, 0)
  const calls = home.setDataCalls.length
  for (const y of [90, 94, 114, 86]) await scroll(y)
  assert.equal(home.setDataCalls.length, calls, 'scrolling within one region must not stream updates')
  await surface.tap('day-cell', { date: '2026-06-20' })
  assert.equal(data().dialPainted, false)
  await scroll(0)
  assert.equal(data().dialPainted, true)
  assert.equal(data().dateDial.digits, '20')
  assert.equal(surface.commands.slice(cleared).filter(([op]) => op === 'stroke').length, 62)
  assert.equal(frames.size, 0, 'resume directly at the latest date')
  assert.equal(app.cloud.calls.length, 2)
})

test('losing the drawing context while clearing a scrolled dial leaves a usable native date', async t => {
  const surface = await dateDialSurface({ failure: 'lost' })
  t.after(() => surface.app.teardown())
  for (const scrollTop of [80, 0]) {
    surface.home.onPageScroll({ scrollTop })
    await surface.app.settle()
    assert.equal(surface.data().dialPainted, false)
    assert.equal(surface.frames.size, 0)
  }
  await surface.tap('day-cell', { date: '2026-06-03' })
  assert.equal(surface.data().dateDial.digits, '03')
  await surface.tap('date-dial')
  assert.equal(surface.data().selectedDayDetail.memories[0].note, '合成私密标记')
})

test('Jade freezes on sheet cover and background, rejects late frames and resumes on the selected day', async t => {
  const surface = await dateDialSurface()
  t.after(() => surface.app.teardown())
  const { app, home, data, frames, commands } = surface
  for (const [date, trigger, close] of [
    ['2026-06-03', 'date-dial', 'closeDayActions'],
    ['2026-06-12', 'home-status', 'closeInfoSheet'],
    ['2026-06-20', 'month-title-trigger', 'closeMonthPicker'],
    ['2026-06-21']
  ]) {
    await surface.tap('day-cell', { date })
    await surface.frame(32)
    const late = [...frames.values()][0]
    assert.ok(late)
    commands.length = 0
    if (trigger) await surface.tap(trigger)
    else app.hide()
    await app.settle()
    assert.equal(frames.size, 0)
    assert.equal(data().dialPainted, false)
    late(Date.now())
    assert.equal(commands.length, 0)
    if (trigger) {
      assert.ok(data().pageObscured)
      if (trigger === 'date-dial') assert.equal(data().selectedDayDetail.memories[0].note, '合成私密标记')
      app.dispatch(home, close)
      await app.advance(199)
      assert.equal(commands.length, 0, 'even while leaving')
      await app.advance(1)
    } else app.show()
    await app.settle()
    assert.equal(data().selectedDate, date)
    assert.equal(data().dialPainted, true)
    assert.ok(commands.length > 0)
    assert.equal(frames.size, 0, 'settled immediately on return')
  }
})
