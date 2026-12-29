const assert = require('node:assert/strict')
const path = require('node:path')
const test = require('node:test')
const { PALETTE_HEXES, parseWxssRules } = require('./designTokens')
const { readSource } = require('./sourceFiles')
const { dateDialSurface } = require('./tools/dateDialSurface.cjs')
const { evaluateWxmlExpression } = require('./wxmlTemplate')
const { renderDialSilkImage } = require('../pages/index/dateDial')

test('Jade draws two bundles of 31 distinct silk paths once on entry with no private text', async t => {
  const surface = await dateDialSurface()
  t.after(() => surface.app.teardown())
  const { commands, canvas, tag } = surface
  assert.ok(commands.length > 0, 'no ink on the dial')
  assert.equal(tag('dial-canvas').attrs.type, '2d')
  assert.equal(tag('dial-canvas').attrs['aria-hidden'], 'true')
  assert.equal(evaluateWxmlExpression(tag('dial-silk').attrs['wx:if'].slice(2, -2), surface.data()), false)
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
  const startCalls = home.setDataCalls.length
  await surface.tap('day-cell', { date: '2026-06-03' })
  assert.equal(home.setDataCalls.slice(startCalls).some(patch => 'dialSilkImage' in patch), false, 'normal painted tap does not resend static silk SVG')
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

test('Jade keeps static silk digits, weekday and details on canvas failure, missing frame APIs or reduced motion', async t => {
  for (const failure of ['no-frames', 'missing', 'throw', 'query', 'lost', 'reduced']) {
    await t.test(failure, async t => {
      const surface = await dateDialSurface({ failure, reducedMotion: failure === 'reduced' })
      t.after(() => surface.app.teardown())
      await surface.tap('day-cell', { date: '2026-06-03' })
      await surface.frame(20)
      const data = surface.data()
      assert.equal(Boolean(evaluateWxmlExpression(surface.tag('dial-silk').attrs['wx:if'].slice(2, -2), data)), true)
      assert.equal(Boolean(evaluateWxmlExpression(surface.tag('dial-number').attrs['wx:if'].slice(2, -2), data)), false)
      assert.equal(data.dialSilkImage, renderDialSilkImage('03'))
      assert.match(data.dialSilkImage, /%23FFAB9F/)
      assert.match(data.dialSilkImage, /%239DE2CF/)
      assert.match(data.dialSilkImage, /%23E3F3EB/)
      assert.doesNotMatch(data.dialSilkImage, /合成私密标记|example-|ROOM01/)
      assert.equal(evaluateWxmlExpression(surface.tag('dial-number').attrs['wx:if'].slice(2, -2), { ...data, dialSilkImage: '' }), true)
      assert.equal(data.dateDial.digits, '03')
      assert.equal(data.dateDial.weekday, '周三')
      assert.equal(surface.frames.size, 0)
      if (failure !== 'lost') assert.equal(surface.commands.length, 0)
      await surface.tap('date-dial')
      assert.equal(surface.data().selectedDayDetail.memories[0].recordId, 'example-2')
      assert.equal(Object.hasOwn(surface.data().selectedDayDetail.memories[0], 'note'), false)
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
  const visible = name => Boolean(evaluateWxmlExpression(tag(name).attrs['wx:if'].slice(2, -2), data()))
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
  // Keep an empty surface in the scrolling view so native coordinates stay in sync while static silk SVG takes over.
  assert.equal(visible('dial-canvas'), true)
  assert.equal(data().dialPainted, false)
  assert.equal(visible('dial-silk'), true)
  assert.equal(visible('dial-number'), false)
  assert.equal(data().dialSilkImage, renderDialSilkImage('12'))
  assert.equal(surface.commands.at(-1)[0], 'clearRect')
  const cleared = surface.commands.length
  late(Date.now())
  assert.equal(frames.size, 0)
  await scroll(50)
  assert.equal(visible('dial-silk'), true)
  assert.equal(visible('dial-number'), false)
  await scroll(86)
  assert.equal(visible('dial-canvas'), true)
  assert.equal(surface.commands.length, cleared)
  assert.equal(visible('dial-silk'), true)
  assert.equal(visible('dial-number'), false)
  assert.equal(frames.size, 0)
  const calls = home.setDataCalls.length
  for (const y of [90, 94, 114, 86]) await scroll(y)
  assert.equal(home.setDataCalls.length, calls, 'scrolling within one region must not stream updates')
  await surface.tap('day-cell', { date: '2026-06-20' })
  assert.equal(data().dialPainted, false)
  assert.equal(visible('dial-silk'), true)
  assert.equal(data().dialSilkImage, renderDialSilkImage('20'))
  assert.notEqual(data().dialSilkImage, renderDialSilkImage('12'))
  await scroll(0)
  assert.equal(data().dialPainted, true)
  assert.equal(visible('dial-silk'), false)
  assert.equal(visible('dial-number'), false)
  assert.equal(data().dateDial.digits, '20')
  assert.equal(surface.commands.slice(cleared).filter(([op]) => op === 'stroke').length, 62)
  assert.equal(frames.size, 0, 'resume directly at the latest date')
  assert.equal(app.cloud.calls.length, 2)
})

test('rapid scroll bounce past 16px and back to top mid-morph never clears or freezes the repainted canvas', async t => {
  const surface = await dateDialSurface()
  t.after(() => surface.app.teardown())
  const { app, home, data, frames, commands } = surface
  await surface.tap('day-cell', { date: '2026-06-12' })
  await surface.frame(20)
  assert.equal(frames.size, 1)
  const beforeBounce = commands.length
  // Bounce down and immediately back up before the first setData render callback executes.
  home.onPageScroll({ scrollTop: 18 })
  home.onPageScroll({ scrollTop: 0 })
  await app.settle()
  assert.equal(data().dialUnderHeader, false)
  assert.equal(data().dialPainted, true)
  assert.equal(data().dateDial.digits, '12')
  // Either finishes morphing or repaints cleanly; never ends cleared.
  if (frames.size > 0) await surface.frame(280)
  assert.equal(frames.size, 0)
  assert.ok(commands.slice(beforeBounce).some(([op]) => op === 'stroke'))
  assert.notEqual(commands.at(-1)[0], 'clearRect')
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
  assert.equal(surface.data().selectedDayDetail.memories[0].recordId, 'example-2')
  assert.equal(Object.hasOwn(surface.data().selectedDayDetail.memories[0], 'note'), false)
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
    assert.equal(data().dialSilkImage, renderDialSilkImage(date.slice(-2)))
    late(Date.now())
    assert.equal(commands.length, 0)
    if (trigger) {
      assert.ok(data().pageObscured)
      if (trigger === 'date-dial') {
        assert.equal(data().selectedDayDetail.memories[0].recordId, 'example-2')
        assert.equal(Object.hasOwn(data().selectedDayDetail.memories[0], 'note'), false)
      }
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

test('native dial scale tracks dialSizePx and viewport width so scroll handoff keeps canvas digit height across 320px and 390px', async t => {
  const rendered = []
  for (const [width, height] of [[390, 932], [390, 844], [320, 520]]) {
    const surface = await dateDialSurface({ width, height, reducedMotion: true })
    t.after(() => surface.app.teardown())
    const data = surface.data()
    const baseFontPx = 44 * width / 750
    const normalized = data.dialNativeScale * baseFontPx / data.dialSizePx
    assert.ok(Number.isFinite(data.dialNativeScale) && data.dialNativeScale > 2.5, `${width}x${height} scale=${data.dialNativeScale}`)
    assert.ok(Math.abs(normalized - 0.375 / 0.67) < 0.01, `${width}x${height} normalized ratio=${normalized}`)
    assert.match(surface.tag('dial-number').attrs.style || '', /--dial-number-scale:\{\{dialNativeScale\}\}/)
    assert.equal(surface.tag('date-dial').attrs.style, 'width:{{dialSizePx}}px;height:{{dialSizePx}}px')
    rendered.push({ width, height, dialSizePx: data.dialSizePx, dialNativeScale: data.dialNativeScale })
  }
  assert.ok(rendered[0].dialNativeScale > rendered[1].dialNativeScale, 'larger 390px dial scales native digits higher than clamped 128px dial')
  assert.ok(rendered[2].dialNativeScale > rendered[1].dialNativeScale, 'narrower 320px rpx requires larger scale for the same 128px dial')

  // Switching from 5-row June to 6-row August shrinks dialSizePx on 390x932 and updates dialNativeScale in the same frame.
  const surface = await dateDialSurface({ width: 390, height: 932, reducedMotion: true })
  t.after(() => surface.app.teardown())
  const june = surface.data()
  assert.equal(june.dialSizePx, 179.4)
  surface.app.dispatch(surface.home, 'nextMonth')
  await surface.app.settle()
  surface.app.dispatch(surface.home, 'nextMonth')
  await surface.app.settle()
  const august = surface.data()
  assert.equal(august.month, 7)
  assert.ok(august.dialSizePx < june.dialSizePx)
  assert.ok(august.dialNativeScale < june.dialNativeScale)
  const augRatio = august.dialNativeScale * (44 * 390 / 750) / august.dialSizePx
  assert.ok(Math.abs(augRatio - 0.375 / 0.67) < 0.01)
})

test('scrolling, switching into a short month and jumping back to today never reveal a stale selected day', async t => {
  const surface = await dateDialSurface({ now: '2026-03-31', width: 390, height: 932 })
  t.after(() => surface.app.teardown())
  const { app, home, data, frames } = surface
  const scroll = async scrollTop => {
    home.onPageScroll({ scrollTop })
    await app.settle()
  }

  assert.equal(data().selectedDate, '2026-03-31')
  assert.equal(data().dateDial.digits, '31')
  assert.equal(data().dialPainted, true)

  // Flip into 28-day February: targetDay 31 clamps cleanly to 2026-02-28.
  app.dispatch(home, 'prevMonth')
  await app.settle()
  await surface.frame(280)
  assert.equal(data().selectedDate, '2026-02-28')
  assert.equal(data().dateDial.digits, '28')
  assert.equal(data().dateDial.monthLength, 28)
  assert.equal(data().showBackToToday, true)

  // Scroll down past the sticky threshold: canvas clears once, static silk SVG takes over.
  await scroll(72)
  assert.equal(data().dialUnderHeader, true)
  assert.equal(data().dialPainted, false)
  assert.equal(data().dialSilkImage, renderDialSilkImage('28'))
  const cleared = surface.commands.length

  // Navigate to April (30-day short month) while scrolled: static silk updates to 30, canvas stays silent.
  app.dispatch(home, 'nextMonth')
  await app.settle()
  assert.equal(data().selectedDate, '2026-03-31', 'targetDay 31 is preserved after leaving short February')
  assert.equal(data().dialSilkImage, renderDialSilkImage('31'))
  app.dispatch(home, 'nextMonth')
  await app.settle()
  assert.equal(data().selectedDate, '2026-04-30')
  assert.equal(data().dateDial.digits, '30')
  assert.equal(data().dateDial.monthLength, 30)
  assert.equal(data().dialPainted, false)
  assert.equal(data().dialSilkImage, renderDialSilkImage('30'))
  assert.equal(surface.commands.length, cleared, 'canvas stays silent while scrolled under sticky header')

  // Jump back to today while scrolled: repositions to 2026-03-31 without revealing stale day 30.
  app.dispatch(home, 'jumpToToday')
  await app.settle()
  assert.equal(data().selectedDate, '2026-03-31')
  assert.equal(data().dateDial.digits, '31')
  assert.equal(data().showBackToToday, false)
  assert.equal(data().dialPainted, false)
  assert.equal(data().dialSilkImage, renderDialSilkImage('31'))
  assert.equal(surface.commands.length, cleared)

  // Scroll back to top: canvas repaints 31 directly with zero stale-day morph frames.
  await scroll(0)
  assert.equal(data().dialUnderHeader, false)
  assert.equal(data().dialPainted, true)
  assert.equal(data().dateDial.digits, '31')
  assert.equal(frames.size, 0, 'scroll return settles immediately on today without replaying stale digits')
  assert.equal(surface.commands.slice(cleared).filter(([op]) => op === 'stroke').length, 62)
})

test('review date 32rpx token, ~20% softened review weave and native dial optical alignment stay pinned in index.wxss', () => {
  const rules = parseWxssRules(readSource(path.join(__dirname, '../pages/index/index.wxss'), 'utf8'))
  const declsOf = selector => {
    const merged = {}
    for (const rule of rules) {
      if (rule.selectors.includes(selector)) Object.assign(merged, rule.decls)
    }
    return merged
  }
  assert.equal(declsOf('.review-date')['font-size'], 'var(--font-size-body)')
  assert.equal(declsOf('.review-date:first-child')['font-size'], 'var(--font-size-calendar-date-compact)')
  const weave = declsOf('.review-weave')
  assert.equal(weave.opacity, '0.8')
  assert.equal(weave['pointer-events'], 'none')
  assert.equal(declsOf('.review-next .review-weave').transform, 'scaleX(-1)')
  const silkDial = declsOf('.dial-silk')
  assert.equal(silkDial['pointer-events'], 'none')
  assert.equal(silkDial['background-size'], '100% 100%')
  const nativeDial = declsOf('.date-dial .dial-number')
  assert.equal(nativeDial['font-size'], 'var(--font-size-month-title)')
  assert.equal(nativeDial.top, '43%')
  assert.equal(nativeDial.transform, 'translate(-50%, -50%) scale(var(--dial-number-scale, 2))')
  assert.equal(nativeDial.color, 'var(--text-primary)')
})

test('renderDialSilkImage keeps strict DESIGN palette, safe CSS URI encoding, 62 finite paths and distinct outputs across all 31 days', () => {
  const palette = new Set(PALETTE_HEXES.map(hex => hex.toUpperCase()))
  const seen = new Set()
  for (let day = 1; day <= 31; day++) {
    const digits = String(day).padStart(2, '0')
    const uri = renderDialSilkImage(digits)
    assert.equal(renderDialSilkImage(digits), uri, `${digits}: cached reference identity`)
    assert.match(uri, /^url\('data:image\/svg\+xml,[^"'#<>;\r\n]+'\)$/, `${digits}: safe CSS data URI`)
    seen.add(uri)
    const decoded = decodeURIComponent(uri.slice("url('data:image/svg+xml,".length, -2))
    const hexes = [...decoded.matchAll(/#[0-9a-fA-F]{6}\b/g)].map(match => match[0].toUpperCase())
    assert.ok(hexes.length > 0, `${digits}: expected palette colors`)
    for (const hex of hexes) {
      assert.ok(palette.has(hex), `${digits}: off-palette color ${hex}`)
    }
    for (const required of ['#FFAB9F', '#9DE2CF', '#E3F3EB']) {
      assert.ok(hexes.includes(required), `${digits}: missing silk color ${required}`)
    }
    const paths = [...decoded.matchAll(/<path\b[^>]*d='([^']+)'/g)]
    assert.equal(paths.length, 62, `${digits}: expected 62 silk strand paths`)
    for (const [, d] of paths) {
      assert.match(d, /^M-?\d+ -?\d+(?:l[- \d]+)?$/, `${digits}: path uses finite integer coords`)
    }
  }
  assert.equal(seen.size, 31, 'every day 01..31 must render a distinct silk SVG')
  for (const invalid of ['', '1', '123', 'ab', null, undefined]) {
    assert.equal(renderDialSilkImage(invalid), '', `invalid digits ${String(invalid)} must fall back to empty`)
  }
})

test('visible room switch after tapping another day keeps dialSilkImage synced to the new room day on scroll', async t => {
  const surface = await dateDialSurface()
  t.after(() => surface.app.teardown())
  const { app, home, data } = surface
  assert.equal(data().dateDial.digits, '22')
  assert.equal(data().dialPainted, true)
  // Tap day 12 while canvas is painted (dialSilkImage remains at initial '22').
  await surface.tap('day-cell', { date: '2026-06-12' })
  await surface.frame(280)
  assert.equal(data().dateDial.digits, '12')
  assert.equal(data().dialPainted, true)

  // Switch rooms while the page is visible (resets selection back to today '22' with hasLoadedHomeData: false).
  app.storage.roomCode = 'ROOM02'
  for (const collection of ['periods', 'memories']) {
    app.cloud.when({ name: 'dataOp', data: { action: 'list', collection } }).reply({ code: 0, data: [], roomStatus: 'waiting' })
  }
  app.dispatch(home, 'retryRefresh')
  await app.settle()
  assert.equal(data().dateDial.digits, '22')
  assert.equal(data().dialSilkImage, renderDialSilkImage('22'), 'room-switch reset must not leave previous day 12 silk')

  // Scrolling under header in the new room must show '22', never stale old-room '12'.
  home.onPageScroll({ scrollTop: 72 })
  await app.settle()
  assert.equal(data().dialUnderHeader, true)
  assert.equal(data().dialPainted, false)
  assert.equal(data().dialSilkImage, renderDialSilkImage('22'))
})

test('scrolled dial handles sheet cover, hide/show, double bounce and same-day cross-month without stale silk or redundant payload', async t => {
  const surface = await dateDialSurface()
  t.after(() => surface.app.teardown())
  const { app, home, data, frames, commands } = surface
  const scroll = async scrollTop => {
    home.onPageScroll({ scrollTop })
    await app.settle()
  }

  // Select day 12, then scroll under header.
  await surface.tap('day-cell', { date: '2026-06-12' })
  await surface.frame(280)
  await scroll(72)
  assert.equal(data().dialUnderHeader, true)
  assert.equal(data().dialPainted, false)
  assert.equal(data().dialSilkImage, renderDialSilkImage('12'))
  const cleared = commands.length

  // Same-day cross-month navigation (June 12 -> July 12) while scrolled must not resend dialSilkImage.
  const beforeFlip = home.setDataCalls.length
  app.dispatch(home, 'nextMonth')
  await app.settle()
  assert.equal(data().dateDial.digits, '12')
  assert.equal(data().dialSilkImage, renderDialSilkImage('12'))
  assert.equal(home.setDataCalls.slice(beforeFlip).some(patch => 'dialSilkImage' in patch), false, 'same-day month flip must not resend ~15KB SVG')
  assert.equal(commands.length, cleared)

  // Opening and closing dayActions / monthPicker while scrolled keeps canvas silent and silk accurate.
  await surface.tap('date-dial')
  assert.equal(data().pageObscured, true)
  assert.equal(data().dialPainted, false)
  assert.equal(data().dialSilkImage, renderDialSilkImage('12'))
  app.dispatch(home, 'closeDayActions')
  await app.advance(200)
  await app.settle()
  assert.equal(data().pageObscured, false)
  assert.equal(data().dialUnderHeader, true)
  assert.equal(data().dialPainted, false)
  assert.equal(commands.length, cleared)

  await surface.tap('month-title-trigger')
  app.dispatch(home, 'selectJumpMonth', { currentTarget: { dataset: { month: 5 } } })
  await app.advance(200)
  await app.settle()
  assert.equal(data().month, 5)
  assert.equal(data().dialPainted, false)
  assert.equal(data().dialSilkImage, renderDialSilkImage('12'))
  assert.equal(commands.length, cleared)

  // Hide and show while scrolled keeps canvas silent and silk intact.
  app.hide()
  await app.settle()
  app.show()
  await app.settle()
  assert.equal(data().dialUnderHeader, true)
  assert.equal(data().dialPainted, false)
  assert.equal(data().dialSilkImage, renderDialSilkImage('12'))
  assert.equal(commands.length, cleared)

  // Return to top, then rapid double bounce 0 -> 18 -> 0 -> 18 settles cleanly scrolled with cleared canvas.
  await scroll(0)
  assert.equal(data().dialPainted, true)
  home.onPageScroll({ scrollTop: 18 })
  home.onPageScroll({ scrollTop: 0 })
  home.onPageScroll({ scrollTop: 18 })
  await app.settle()
  assert.equal(data().dialUnderHeader, true)
  assert.equal(data().dialPainted, false)
  assert.equal(frames.size, 0)
  assert.equal(commands.at(-1)[0], 'clearRect')
  assert.equal(data().dialSilkImage, renderDialSilkImage('12'))
})
