// Offline Chromium rendering of current WXML, WXSS and projection with synthetic records only.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { gridMarkup, legendMarkup, backgroundLock } = require('./calendarCells.cjs')
const { createMiniProgram } = require('../helpers/miniProgram')
const { workspaceRequire } = require('./playwrightBrowsers.cjs')
const { contrastRatio } = require('../contrast')
const { buildHomeCalendarState } = require('../../utils/homeCalendarState')
const { computeCalendarRowHeight } = require('../../utils/calendarRowHeight')
const { Jimp } = workspaceRequire(path.resolve(__dirname, '../..'))('jimp-modern')
const out = path.resolve(__dirname, '../../.scratch/calendar306')
const mayPrefix = '2026-05-'
const cell = (date) => `.day-cell[data-date="${date}"]`
const rowDates = ['03', '04', '05', '06', '07', '08', '09'].map(day => mayPrefix + day)

function calendar(year, month, today, periods = [], memories = []) {
  return buildHomeCalendarState({ year, month, today, periods, memories })
}

function grid(state, calendarDensity, width, height) {
  const row = computeCalendarRowHeight({ viewportWidth: width, viewportHeight: height, navBarHeightPx: 88,
    density: calendarDensity, days: state.days })
  const data = { ...state, calendarDensity, calendarInfoMerged: row.infoMerged, calendarRowHeightPx: row.heightPx }
  return '<div class="calendar-swipe">' + gridMarkup(data) + '</div>'
}

function point(image, x, y) {
  return '#' + (image.getPixelColor(Math.floor(x), Math.floor(y)) >>> 8).toString(16).padStart(6, '0')
}

async function checkDense(page, width, density, css, dense) {
  const august = calendar(2026, 7, '2026-08-20', [
    { startDate: '2026-06-15', endDate: '2026-06-19' }, { startDate: '2026-07-13', endDate: '2026-08-10' }
  ], [{ date: '2026-08-10' }, { date: '2026-08-11' }])
  const special = [
    calendar(2020, 9, '2020-10-01', [], [{ date: '2020-10-01' }]),
    calendar(2015, 8, '2015-09-03', [], [{ date: '2015-09-03' }])
  ]
  const render = state => grid(state, density, width, 932)
  await page.setContent(`<style>${css}body{margin:0} .calendar-swipe+.calendar-swipe{margin-top:16px}</style>` +
    `<div class="page"><div class="content">${[dense, august, ...special].map(render).join('')}</div></div>`)
  await page.evaluate(() => document.fonts.ready)
  const geometry = await page.evaluate(dates => {
    const scope = document.querySelector('.calendar-swipe')
    const row = dates.map(date => scope.querySelector('[data-date="' + date + '"]'))
    const bounds = (node, selector) => node.querySelector(selector).getBoundingClientRect()
    const spread = values => Math.max(...values) - Math.min(...values)
    const digits = bounds(row[6], '.day-num').width
    row[6].querySelector('.day-num').textContent = '18'
    const pair = bounds(row[6], '.day-num').width
    row[6].querySelector('.day-num').textContent = '11'
    const otherPair = bounds(row[6], '.day-num').width
    row[6].querySelector('.day-num').textContent = '9'
    const clips = []
    for (const element of document.querySelectorAll('.day-num, .day-lunar, .day-tag, .memory-mark, .predict-mark')) {
      const range = document.createRange(); range.selectNodeContents(element)
      const box = element.getBoundingClientRect()
      const { left, top, right, bottom } = element.closest('.day-cell').getBoundingClientRect()
      const ink = element.textContent ? range.getBoundingClientRect() : box
      if (ink.left < left - 0.6 || ink.right > right + 0.6 || box.top < top - 0.6 || box.bottom > bottom + 0.6) clips.push(element.textContent || element.className)
    }
    // The band stays on its track and never crosses date ink or the holiday / marks track.
    const collisions = row.filter(node => {
      const band = bounds(node, '.period-band')
      const date = bounds(node, '.day-num')
      const label = node.querySelector('.day-tag')?.getBoundingClientRect()
      const heart = bounds(node, '.memory-mark')
      return date.bottom > band.top || band.bottom > Math.min(heart.top, label?.top ?? Infinity)
    }).map(node => node.dataset.date)
    const empty = scope.querySelector('.day-cell.empty')
    const hits = row.map(node => {
      const { x, y, width, height } = node.getBoundingClientRect()
      return document.elementFromPoint(x + width / 2, y + height / 2).closest('.day-cell')?.dataset.date
    })
    const first = row[0].getBoundingClientRect()
    const end = row[6].getBoundingClientRect()
    return { columns: spread(row.map(node => node.getBoundingClientRect().width)), rowHeight: first.height,
      dateDrift: spread(row.map(node => bounds(node, '.day-num').top)),
      bandTopDrift: spread(row.map(node => bounds(node, '.period-band').top)),
      bandBottomDrift: spread(row.map(node => bounds(node, '.period-band').bottom)),
      clips, collisions, digits, pair, otherPair, hits, emptyHit: getComputedStyle(empty).pointerEvents,
      crop: { x: 0, y: Math.floor(first.top), width: innerWidth, height: Math.ceil(end.bottom - first.top) + 2 } }
  }, rowDates)
  assert.deepEqual(geometry.hits, rowDates)
  assert.equal(geometry.emptyHit, 'none')
  assert.ok(geometry.rowHeight >= 44 && geometry.columns < 0.02)
  assert.deepEqual([geometry.dateDrift, geometry.bandTopDrift, geometry.bandBottomDrift], [0, 0, 0])
  assert.deepEqual(geometry.collisions, [])
  assert.deepEqual(geometry.clips, [], `${width} ${density}: clipped ink`)
  assert.equal(geometry.pair, geometry.otherPair)
  assert.ok(Math.abs(geometry.pair - 2 * geometry.digits) <= 1 / 64, 'single-glyph advance agrees within Chromium layout precision')

  await page.screenshot({ path: path.join(out, `${width}-${density}-dense.png`), clip: geometry.crop })
  assert.equal(await page.locator(cell('2026-08-10') + ' .predict-mark').count(), 0)
  assert.equal(await page.locator(cell('2026-08-11') + ' .predict-mark').textContent(), '预')
  assert.equal(await page.locator(cell('2020-10-01') + ' .holiday-tag').textContent(), '双节')
  assert.equal(await page.locator(cell('2015-09-03') + ' .holiday-tag').textContent(), '胜利日')
  await page.locator('.calendar-swipe').nth(1).screenshot({ path: path.join(out, `${width}-${density}-prediction.png`) })
  const ends = await page.evaluate(selectors => {
    const band = selector => document.querySelector(selector + ' .period-band')
    const edge = selector => {
      const part = band(selector)
      const bounds = part.getBoundingClientRect()
      const parent = part.closest('.day-cell').getBoundingClientRect()
      const css = getComputedStyle(part)
      return { row: parent.y, left: bounds.left - parent.left, right: parent.right - bounds.right,
        roundLeft: css.borderTopLeftRadius, roundRight: css.borderTopRightRadius }
    }
    return Object.fromEntries(Object.entries(selectors).map(([key, selector]) => [key, edge(selector)]))
  }, { start: cell(mayPrefix + '01'), foldOut: cell(mayPrefix + '02'), foldIn: cell(mayPrefix + '03'),
    ongoing: cell(mayPrefix + '09'), single: cell(mayPrefix + '13'), closed: cell(mayPrefix + '21') })
  assert.ok(ends.foldIn.row > ends.foldOut.row, 'the silk closes the preceding row independently')
  assert.equal(ends.foldOut.right, 0)
  assert.equal(ends.foldIn.left, 0)
  assert.ok(parseFloat(ends.foldIn.roundLeft) > 0 && parseFloat(ends.foldIn.roundLeft) < 4)
  assert.ok(parseFloat(ends.foldOut.roundRight) > 0 && parseFloat(ends.foldOut.roundRight) < 4)
  assert.equal(ends.start.roundLeft, ends.closed.roundRight)
  assert.ok(parseFloat(ends.closed.roundRight) > 4)
  assert.ok(ends.single.left > 0 && ends.single.right > 0)
  assert.equal(ends.single.roundLeft, ends.closed.roundRight)
  assert.equal(ends.ongoing.roundRight, '0px')
  return { geometry, ends, paint: await checkPaint(page, width, density) }
}

async function checkPaint(page, width, density) {
  await page.evaluate(() => scrollTo(0, 0))
  const shapes = await page.evaluate(date => {
    const select = selector => document.querySelector(selector)
    const today = select('[data-date="' + date + '"]')
    const dateBox = today.querySelector('.day-num')
    const lens = getComputedStyle(dateBox, '::before')
    const bounds = dateBox.getBoundingClientRect()
    const box = node => node.getBoundingClientRect().toJSON()
    const segments = [...document.querySelectorAll('.calendar-swipe:first-child .period-band')]
      .filter(node => node.getBoundingClientRect().top === today.querySelector('.period-band').getBoundingClientRect().top)
      .map(box)
    return { segments, band: box(today.querySelector('.period-band')), heart: box(today.querySelector('.memory-mark')),
      lens: { x: bounds.left + bounds.width / 2, y: bounds.top + parseFloat(lens.top), height: parseFloat(lens.height),
        width: parseFloat(lens.width) } }
  }, mayPrefix + '09')
  const probes = await page.evaluate(date => {
    const more = '.calendar-swipe:nth-child(2) .predict-mark'
    const nodes = ['.day-num', '.day-lunar', '.workday-tag'].map(selector => document.querySelector('[data-date="' + date + '"] ' + selector))
    nodes.push(document.querySelector('.calendar-swipe .holiday-tag'), document.querySelector(more))
    return nodes.filter(Boolean).map(node => {
      const css = getComputedStyle(node)
      const swatch = document.createElement('i')
      const { x, y, width, height } = node.getBoundingClientRect()
      swatch.style.cssText = 'position:absolute;width:4px;height:4px;left:calc(50% - 2px);top:calc(50% - 2px);z-index:4;background:' + css.color
      if (css.position === 'static') node.style.position = 'relative'
      node.style.color = 'transparent'
      node.append(swatch)
      swatch.className = 'ink-probe'
      return { key: node.className, x: Math.floor(x + width / 2), y: Math.floor(y + height / 2) }
    })
  }, mayPrefix + '09')
  const ink = await Jimp.read(await page.screenshot({ fullPage: true }))
  await page.addStyleTag({ content: '.ink-probe{visibility:hidden}' })
  const paint = await Jimp.read(await page.screenshot({ fullPage: true }))
  const text = Object.fromEntries(probes.map(({ key, x, y }) => [key, contrastRatio(point(ink, x, y), point(paint, x, y))]))
  for (const [key, ratio] of Object.entries(text)) assert.ok(ratio >= 4.5, `${width} ${density} ${key}: ${ratio.toFixed(2)}:1`)
  const { band, heart, lens } = shapes
  // Compare both continuations near the seam, outside glyphs and before the workday wash.
  const seams = shapes.segments.slice(1, -1).map(segment => {
    const x = Math.round(segment.x)
    const rows = [Math.round(segment.top), Math.round((segment.top + segment.bottom) / 2), Math.round(segment.bottom) - 1]
    return Math.max(...rows.flatMap(y => [x - 1, x, x + 1].map(px => contrastRatio(point(paint, x - 3, y), point(paint, px, y)))))
  })
  assert.equal(shapes.segments.length, 7)
  assert.ok(Math.max(...seams) <= 1.04, `${width} ${density}: ribbon seams ${JSON.stringify(seams)}`)
  await page.addStyleTag({ content: '.period-band,.memory-mark{visibility:hidden}.today .day-num::before{visibility:hidden}' })
  const ground = await Jimp.read(await page.screenshot({ fullPage: true }))
  const cx = Math.floor(band.x + band.width / 2)
  const againstGround = (x, y) => contrastRatio(point(paint, x, y), point(ground, x, y))
  const bandAt = y => againstGround(cx, y)
  const first = Math.round(band.top)
  const last = Math.round(band.bottom) - 1
  const light = againstGround(lens.x, lens.y + lens.height / 2)
  const y = lens.y + lens.height / 2
  const shell = []
  for (let dx = -0.3; dx <= 0.3; dx += 0.1) {
    for (let dy = -0.25; dy <= 0.25; dy += 0.05) {
      const color = point(paint, lens.x + dx * lens.width, y + dy * lens.height)
      const [r, g] = color.slice(1).match(/../g).map(channel => parseInt(channel, 16))
      shell.push(r - g)
    }
  }
  assert.ok(Math.max(...shell) > 5 && Math.min(...shell) < -24, 'selected pearl needs warm and cool reflections')
  if (density === 'compact') {
    const row = Math.floor(band.top + band.height / 2)
    const samples = Array.from({ length: Math.floor(band.width) - 6 }, (_, dx) => point(paint, band.x + 3 + dx, row))
    assert.ok(new Set(samples).size > 4, 'the compact ribbon needs crossing highlights along its length')
    // The two halves of a woven strip tilt in opposite directions.
    const ridge = fraction => {
      const x = Math.floor(band.x + fraction * band.width)
      const green = Array.from({ length: last - first + 1 }, (_, dy) => paint.bitmap.data[((first + dy) * paint.bitmap.width + x) * 4 + 1])
      return green.indexOf(Math.max(...green))
    }
    assert.ok(Math.abs(ridge(.28) - ridge(.72)) >= 2, `${width}: flat ribbon at ${ridge(.28)} and ${ridge(.72)}`)
  }
  const edges = []
  for (const direction of [-1, 1]) {
    const x = Math.floor(lens.x + direction * (lens.width / 2 - 0.5))
    for (const dx of [-1, 0, 1, 2]) {
      const color = point(paint, x + dx, y)
      const [r, g, b] = color.slice(1).match(/../g).map(channel => parseInt(channel, 16))
      if (b > r && r > g + 8) edges.push(againstGround(x + dx, y))
    }
  }
  const marks = { heart: againstGround(heart.x + heart.width * 0.67, heart.y + heart.height * 0.42),
    lens: light, today: Math.max(0, ...edges), ribbonTop: bandAt(first), ribbonBottom: bandAt(last) }
  for (const [key, ratio] of Object.entries(marks)) assert.ok(ratio >= 3, `${width} ${density} ${key}: ${ratio.toFixed(2)}:1`)
  return { text, marks, maxSeamContrast: Math.max(...seams) }
}

async function checkLegend(page, width, density, css) {
  await page.setViewportSize({ width, height: 512 })
  const app = createMiniProgram({ now: '2026-05-09T12:00:00+08:00', reducedMotion: true,
    windowInfo: { windowWidth: width, windowHeight: 512 }, storage: { roomCode: 'ROOM01', calendarDensity: density } })
  let data
  try {
    for (const collection of ['periods', 'memories']) {
      app.cloud.when({ name: 'dataOp', data: { action: 'list', collection } }).reply({ code: 0, data: [], roomStatus: 'paired' })
    }
    const home = app.launch('/pages/index/index')
    await app.settle()
    assert.equal(backgroundLock(app.rendered(home)), '')
    app.dispatch(home, 'openLegendSheet')
    await app.settle()
    data = app.rendered(home)
    assert.equal(data.infoSheetPhase, 'open')
    assert.equal(data.calendarDensity, density)
    assert.equal(app.tabBar.visible, false)
    app.dispatch(home, 'closeInfoSheet')
    await app.settle()
    await app.advance(200)
    await app.settle()
    assert.equal(backgroundLock(app.rendered(home)), '')
    assert.equal(app.tabBar.visible, true)
  } finally {
    app.teardown()
  }
  await page.setContent(`<style>${css}body{margin:0;${backgroundLock(data)}} #background{position:absolute;inset:0;min-height:1200px}</style>` +
    `<div class="page${data.pageObscured ? ' page-obscured' : ''}"><div id="background"></div>${legendMarkup(data)}</div>`)
  await page.locator('.sheet-body').waitFor()
  await page.locator('.sheet-body').evaluate(node => Promise.all(node.getAnimations().map(animation => animation.finished)))
  await page.screenshot({ path: path.join(out, `${width}-${density}-legend.png`) })
  const flow = await page.evaluate(() => {
    const body = document.querySelector('.sheet-body')
    const last = body.querySelector('.legend-help')
    const header = document.querySelector('.sheet-drag-zone')
    const top = header.getBoundingClientRect().top
    body.scrollTop = body.scrollHeight
    return { slots: body.querySelectorAll('.legend-sample').length, lunars: body.querySelectorAll('.legend-sample .day-lunar').length,
      scroll: body.scrollTop, last: last.textContent, lastVisible: last.getBoundingClientRect().bottom <= body.getBoundingClientRect().bottom + 1,
      fixed: top === header.getBoundingClientRect().top, background: getComputedStyle(document.body).overflow,
      shield: document.elementFromPoint(innerWidth / 2, 30).classList.contains('day-sheet-mask') }
  })
  assert.deepEqual({ ...flow, scroll: flow.scroll > 0 }, { slots: 7, lunars: density === 'full' ? 7 : 0, scroll: true,
    last: '更多用法请前往「设置 → 使用说明」。', lastVisible: true, fixed: true, background: 'hidden', shield: true })
  await page.screenshot({ path: path.join(out, `${width}-${density}-legend-end.png`) })
  await page.setViewportSize({ width, height: 932 })
  return flow
}

async function checkJadeCalendar(page, width, css) {
  fs.mkdirSync(out, { recursive: true })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const state = calendar(2026, 4, mayPrefix + '09', [
    { startDate: mayPrefix + '01', endDate: mayPrefix + '04', flow: 'light' },
    { startDate: mayPrefix + '04', endDate: mayPrefix + '07', flow: 'heavy' },
    { startDate: mayPrefix + '08', status: 'ongoing', flow: 'normal' },
    { startDate: mayPrefix + '13', status: 'unknown-end' },
    { startDate: mayPrefix + '19', endDate: mayPrefix + '21' }
  ], rowDates.map(date => ({ date })))
  const measures = {}
  for (const density of ['compact', 'full']) {
    measures[density] = await checkDense(page, width, density, css, state)
    measures[density].legend = await checkLegend(page, width, density, css)
  }
  fs.writeFileSync(path.join(out, `${width}-measures.json`), JSON.stringify(measures, null, 2) + '\n')
  return measures
}

module.exports = { checkJadeCalendar }
