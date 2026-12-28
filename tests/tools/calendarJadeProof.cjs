// Offline Chromium rendering of current WXML, WXSS and projection with synthetic records only.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { gridMarkup, legendMarkup, backgroundLock } = require('./calendarCells.cjs')
const { createMiniProgram } = require('../helpers/miniProgram')
const { buildProofDocument, compileProofCss, loadJimp, loadProofWxss, withProofBrowser } = require('./jadePageProof.cjs')
const { contrastRatio } = require('../contrast')
const { buildHomeCalendarState } = require('../../utils/homeCalendarState')
const { computeCalendarRowHeight } = require('../../utils/calendarRowHeight')
const Jimp = loadJimp()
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
  const crossYearRecords = [{ startDate: '2025-12-30', endDate: '2026-01-02', status: 'known-end' }]
  const dec2025 = calendar(2025, 11, '2026-01-15', crossYearRecords)
  const jan2026 = calendar(2026, 0, '2026-01-15', crossYearRecords)
  const special = [
    calendar(2020, 9, '2020-10-01', [], [{ date: '2020-10-01' }]),
    calendar(2015, 8, '2015-09-03', [], [{ date: '2015-09-03' }])
  ]
  const render = state => grid(state, density, width, 932)
  await page.setContent(buildProofDocument({
    css,
    overrideCss: 'body{margin:0} .calendar-swipe+.calendar-swipe{margin-top:16px}',
    body: `<div class="page"><div class="content">${[dense, august, dec2025, jan2026, ...special].map(render).join('')}</div></div>`
  }))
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
    for (const element of document.querySelectorAll('.day-num, .day-lunar, .day-tag, .memory-mark, .memory-count, .predict-mark')) {
      const range = document.createRange(); range.selectNodeContents(element)
      const box = element.getBoundingClientRect()
      const { left, top, right, bottom } = element.closest('.day-cell').getBoundingClientRect()
      const ink = element.textContent ? range.getBoundingClientRect() : box
      if (Math.min(box.left, ink.left) < left - 0.6 || Math.max(box.right, ink.right) > right + 0.6 ||
          box.top < top - 0.6 || box.bottom > bottom + 0.6) clips.push(element.textContent || element.className)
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
  assert.equal(await page.locator('.calendar-swipe:nth-child(4) .day-cell.empty .period-band').count(), 0,
    'Jan 2026 empty leading slots never render period silk')
  assert.equal(await page.locator(cell(mayPrefix + '18') + ' .period-band').count(), 1,
    'multi-period overlap renders strictly one .period-band node')
  await page.locator('.calendar-swipe').nth(0).screenshot({ path: path.join(out, `${width}-${density}-boundaries.png`) })
  await page.locator('.calendar-swipe').nth(1).screenshot({ path: path.join(out, `${width}-${density}-prediction.png`) })
  await page.locator('.calendar-swipe').nth(3).screenshot({ path: path.join(out, `${width}-${density}-crossyear-jan.png`) })
  const ends = await page.evaluate(selectors => {
    const band = selector => document.querySelector(selector + ' .period-band')
    const edge = selector => {
      const part = band(selector)
      const bounds = part.getBoundingClientRect()
      const parent = part.closest('.day-cell').getBoundingClientRect()
      const css = getComputedStyle(part)
      const before = getComputedStyle(part, '::before')
      return {
        row: parent.y,
        left: bounds.left - parent.left,
        right: parent.right - bounds.right,
        bg: css.backgroundColor,
        roundLeft: css.borderTopLeftRadius,
        roundRight: css.borderTopRightRadius,
        layers: (before.backgroundImage.match(/url\("data:/g) || []).length,
        backgroundImage: before.backgroundImage,
        opacity: css.opacity + '/' + before.opacity,
        filter: css.filter + '/' + before.filter,
        transform: before.transform
      }
    }
    return Object.fromEntries(Object.entries(selectors).map(([key, selector]) => [key, edge(selector)]))
  }, { start: cell(mayPrefix + '01'), foldOut: cell(mayPrefix + '02'), foldIn: cell(mayPrefix + '03'),
    oddMid: cell(mayPrefix + '04'), evenMid: cell(mayPrefix + '05'),
    ongoing: cell(mayPrefix + '09'), unknownEnd: cell(mayPrefix + '13'), single: cell(mayPrefix + '15'),
    overlapOdd: cell(mayPrefix + '18'), singleOdd: cell(mayPrefix + '20'), closed: cell(mayPrefix + '21'),
    yearStart: cell('2025-12-30'), yearWrapOut: cell('2025-12-31'),
    yearWrapIn: cell('2026-01-01'), yearEnd: cell('2026-01-02') })
  assert.ok(ends.foldIn.row > ends.foldOut.row, 'the silk closes the preceding row independently')
  assert.equal(ends.foldOut.right, 0)
  assert.equal(ends.foldIn.left, 0)
  assert.equal(ends.ongoing.right, 0)
  assert.equal(ends.yearWrapOut.right, 0)
  assert.equal(ends.yearWrapIn.left, 0)
  for (const [name, item] of Object.entries(ends)) {
    assert.equal(item.bg, 'rgba(0, 0, 0, 0)', `${name}: no solid backing bar`)
    assert.equal(item.roundLeft, '0px', `${name}: no left pill/corner cap`)
    assert.equal(item.roundRight, '0px', `${name}: no right pill/corner cap`)
  }
  assert.ok(ends.single.left > 0 && ends.single.right > 0, 'closed single-day fold is shortened inside its cell')
  assert.ok(ends.unknownEnd.left > 0 && ends.unknownEnd.right > 0, 'isolated unknown-end fold is shortened inside its cell')
  // True visible endpoints carry 4-point star layers; wraps, middles, and open ongoing end carry none; unknown-end carries start star only.
  assert.equal(ends.start.layers, 2, 'true start has 1 left star + 1 fold')
  assert.equal(ends.closed.layers, 2, 'true closed end has 1 right star + 1 fold')
  assert.equal(ends.single.layers, 3, 'closed single day has 2 stars + 1 fold')
  assert.equal(ends.unknownEnd.layers, 2, 'isolated unknown-end has 1 left start star + 1 tapered fold (no right star)')
  assert.equal(ends.foldOut.layers, 1, 'row wrap-out has no pseudo-star')
  assert.equal(ends.foldIn.layers, 1, 'row wrap-in has no pseudo-star')
  assert.equal(ends.oddMid.layers, 1, 'interior odd fold has no star')
  assert.equal(ends.evenMid.layers, 1, 'interior even fold has no star')
  assert.equal(ends.ongoing.layers, 1, 'open ongoing end has no closing star')
  assert.equal(ends.yearStart.layers, 2, 'Dec 30 true start has left star + fold')
  assert.equal(ends.yearWrapOut.layers, 1, 'Dec 31 month/year wrap-out has flat cut, no end star')
  assert.equal(ends.yearWrapIn.layers, 1, 'Jan 1 month/year wrap-in has flat cut, no start star')
  assert.equal(ends.yearEnd.layers, 2, 'Jan 2 true closed end has right star + fold')
  // Alternating parity preserves flip across row break and year boundary.
  assert.equal(ends.start.transform, 'none')
  assert.equal(ends.foldOut.transform, 'matrix(1, 0, 0, -1, 0, 0)')
  assert.equal(ends.foldIn.transform, 'none')
  assert.equal(ends.oddMid.transform, 'matrix(1, 0, 0, -1, 0, 0)')
  assert.equal(ends.evenMid.transform, 'none')
  assert.equal(ends.yearStart.transform, 'none')
  assert.equal(ends.yearWrapOut.transform, 'matrix(1, 0, 0, -1, 0, 0)')
  assert.equal(ends.yearWrapIn.transform, 'none')
  assert.equal(ends.yearEnd.transform, 'matrix(1, 0, 0, -1, 0, 0)')
  assert.equal(ends.overlapOdd.transform, ends.singleOdd.transform)
  assert.equal(ends.overlapOdd.layers, 1)
  assert.equal(ends.overlapOdd.backgroundImage, ends.singleOdd.backgroundImage, 'overlap paints identical single fold artwork')
  assert.equal(ends.overlapOdd.opacity, ends.singleOdd.opacity, 'overlap adds zero opacity')
  assert.equal(ends.overlapOdd.filter, ends.singleOdd.filter, 'overlap adds zero brightness filter')
  for (const item of Object.values(ends)) delete item.backgroundImage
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
    return {
      segments,
      band: box(today.querySelector('.period-band')),
      evenBand: box(select('[data-date="2026-05-07"] .period-band')),
      oddBand: box(select('[data-date="2026-05-08"] .period-band')),
      unknownBand: box(select('[data-date="2026-05-13"] .period-band')),
      singleClosedBand: box(select('[data-date="2026-05-15"] .period-band')),
      overlapBand: box(select('[data-date="2026-05-18"] .period-band')),
      singleOddBand: box(select('[data-date="2026-05-20"] .period-band')),
      heart: box(today.querySelector('.memory-mark')),
      lens: { x: bounds.left + bounds.width / 2, y: bounds.top + parseFloat(lens.top), height: parseFloat(lens.height),
        width: parseFloat(lens.width) }
    }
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
  const { band, evenBand, oddBand, unknownBand, singleClosedBand, overlapBand, singleOddBand, heart, lens } = shapes
  await page.addStyleTag({ content: '.period-band,.memory-mark{visibility:hidden}.today .day-num::before{visibility:hidden}' })
  const ground = await Jimp.read(await page.screenshot({ fullPage: true }))
  const againstGround = (x, y) => contrastRatio(point(paint, x, y), point(ground, x, y))
  assert.equal(shapes.segments.length, 7)
  // Seamless pinch join at every interior cell seam: midpoint stays luminous across x-1, x, x+1 with no vertical dropout.
  const seamMins = shapes.segments.slice(1, -1).map(segment => {
    const x = Math.round(segment.x)
    const midY = Math.round((segment.top + segment.bottom) / 2)
    const colPeak = px => Math.max(...[-2, -1, 0, 1, 2].map(dy => againstGround(px, midY + dy)))
    return Math.min(colPeak(x - 1), colPeak(x), colPeak(x + 1))
  })
  assert.ok(Math.min(...seamMins) >= 3, `${width} ${density}: silk pinch dropout at cell seam ${JSON.stringify(seamMins)}`)
  const scanFold = box => {
    const cx = Math.floor(box.x + box.width / 2)
    const y0 = Math.floor(box.y)
    const y1 = Math.ceil(box.y + box.height)
    const ratios = []
    for (let y = y0; y < y1; y++) ratios.push(againstGround(cx, y))
    const half = Math.floor(ratios.length / 2)
    const mid0 = Math.floor(ratios.length * 0.4)
    const mid1 = Math.max(mid0 + 1, Math.ceil(ratios.length * 0.6))
    const upper = ratios.slice(0, half)
    const lower = ratios.slice(half)
    return {
      topPeak: Math.max(...upper),
      bottomPeak: Math.max(...lower),
      upperSum: upper.reduce((a, b) => a + b, 0),
      lowerSum: lower.reduce((a, b) => a + b, 0),
      interiorMin: Math.min(...ratios.slice(mid0, mid1))
    }
  }
  const regionPeak = (box, xStartFrac, xEndFrac) => {
    const x0 = Math.floor(box.x + box.width * xStartFrac)
    const x1 = Math.max(x0 + 1, Math.ceil(box.x + box.width * xEndFrac))
    const y0 = Math.floor(box.y)
    const y1 = Math.ceil(box.y + box.height)
    let peak = 1
    for (let x = x0; x < x1; x++) {
      for (let y = y0; y < y1; y++) peak = Math.max(peak, againstGround(x, y))
    }
    return peak
  }
  const regionMean = (box, ranges) => {
    const y0 = Math.floor(box.y)
    const y1 = Math.ceil(box.y + box.height)
    let sum = 0
    let count = 0
    for (const [xStartFrac, xEndFrac] of ranges) {
      const x0 = Math.floor(box.x + box.width * xStartFrac)
      const x1 = Math.max(x0 + 1, Math.ceil(box.x + box.width * xEndFrac))
      for (let x = x0; x < x1; x++) {
        for (let y = y0; y < y1; y++) {
          sum += againstGround(x, y)
          count++
        }
      }
    }
    return sum / count
  }
  const evenFold = scanFold(evenBand)
  const oddFold = scanFold(oddBand)
  // Both even and odd folds expose dark jade inside the eye and flip their main coral belly top <-> bottom.
  assert.ok(evenFold.interiorMin <= 1.15 && oddFold.interiorMin <= 1.15,
    `${width} ${density}: silk lost open jade interior (even=${evenFold.interiorMin.toFixed(2)}, odd=${oddFold.interiorMin.toFixed(2)})`)
  assert.ok(evenFold.lowerSum > evenFold.upperSum,
    `${width} ${density}: even fold belly should bow downward (${evenFold.lowerSum.toFixed(2)} vs ${evenFold.upperSum.toFixed(2)})`)
  assert.ok(oddFold.upperSum > oddFold.lowerSum,
    `${width} ${density}: odd fold belly should arch upward (${oddFold.upperSum.toFixed(2)} vs ${oddFold.lowerSum.toFixed(2)})`)
  // Isolated unknown-end starts with a bright left start star/fold and tapers to transparent on the right (no end star);
  // closed single-day (positive control) keeps bright star endpoints on BOTH left and right.
  const unknownLeftPeak = regionPeak(unknownBand, 0.02, 0.45)
  const unknownRightEdgePeak = regionPeak(unknownBand, 0.90, 1.0)
  const closedSingleLeftPeak = regionPeak(singleClosedBand, 0.0, 0.16)
  const closedSingleRightPeak = regionPeak(singleClosedBand, 0.84, 1.0)
  assert.ok(unknownLeftPeak >= 3, `${width} ${density}: unknown-end left start/fold contrast ${unknownLeftPeak.toFixed(2)} < 3:1`)
  assert.ok(unknownRightEdgePeak <= 1.12, `${width} ${density}: unknown-end right edge did not taper clear (${unknownRightEdgePeak.toFixed(2)}:1)`)
  assert.ok(closedSingleLeftPeak >= 3 && closedSingleRightPeak >= 3,
    `${width} ${density}: closed single day must keep both endpoint stars (left=${closedSingleLeftPeak.toFixed(2)}, right=${closedSingleRightPeak.toFixed(2)})`)
  // Multi-period overlap (May 18) matches single-period fold (May 20) in average luminance with zero brightness doubling.
  const parityRanges = density === 'compact' ? [[0.05, 0.95]] : [[0.04, 0.22], [0.78, 0.96]]
  const overlapMean = regionMean(overlapBand, parityRanges)
  const singleOddMean = regionMean(singleOddBand, parityRanges)
  assert.ok(Math.abs(overlapMean - singleOddMean) <= 0.15,
    `${width} ${density}: overlap brightened fold (mean ${overlapMean.toFixed(2)} vs ${singleOddMean.toFixed(2)})`)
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
  const edges = []
  for (const direction of [-1, 1]) {
    const x = Math.floor(lens.x + direction * (lens.width / 2 - 0.5))
    for (const dx of [-1, 0, 1, 2]) {
      const color = point(paint, x + dx, y)
      const [r, g, b] = color.slice(1).match(/../g).map(channel => parseInt(channel, 16))
      if (b > r && r > g + 8) edges.push(againstGround(x + dx, y))
    }
  }
  const todayBand = scanFold(band)
  const marks = {
    heart: againstGround(heart.x + heart.width * 0.67, heart.y + heart.height * 0.42),
    lens: light,
    today: Math.max(0, ...edges),
    silkTop: Math.min(evenFold.topPeak, oddFold.topPeak),
    silkBottom: Math.min(evenFold.bottomPeak, oddFold.bottomPeak),
    todaySilk: Math.max(todayBand.topPeak, todayBand.bottomPeak)
  }
  for (const [key, ratio] of Object.entries(marks)) assert.ok(ratio >= 3, `${width} ${density} ${key}: ${ratio.toFixed(2)}:1`)
  return {
    text, marks, minSeamContrast: Math.min(...seamMins), evenFold, oddFold,
    unknownTaper: { leftPeak: unknownLeftPeak, rightEdgePeak: unknownRightEdgePeak },
    closedSingleStars: { leftPeak: closedSingleLeftPeak, rightPeak: closedSingleRightPeak },
    overlapParity: { overlapMean, singleOddMean }
  }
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
  await page.setContent(buildProofDocument({
    css,
    overrideCss: `body{margin:0;${backgroundLock(data)}} #background{position:absolute;inset:0;min-height:1200px}`,
    body: `<div class="page${data.pageObscured ? ' page-obscured' : ''}"><div id="background"></div>${legendMarkup(data)}</div>`
  }))
  await page.locator('.sheet-body').waitFor()
  await page.locator('.sheet-body').evaluate(node => Promise.all(node.getAnimations().map(animation => animation.finished)))
  await page.screenshot({ path: path.join(out, `${width}-${density}-legend.png`) })
  const flow = await page.evaluate(() => {
    const body = document.querySelector('.sheet-body')
    const last = body.querySelector('.legend-help')
    const header = document.querySelector('.sheet-drag-zone')
    const top = header.getBoundingClientRect().top
    body.scrollTop = body.scrollHeight
    const legendPeriod = body.querySelector('.legend-sample.period .period-band')
    const lpStyle = getComputedStyle(legendPeriod)
    const lpBefore = getComputedStyle(legendPeriod, '::before')
    const lpAfter = getComputedStyle(legendPeriod, '::after')
    const legendMemory = body.querySelector('.legend-sample.memory')
    const legendMemoryCount = legendMemory?.querySelector('.memory-count')
    const lmBox = legendMemory?.getBoundingClientRect()
    const lmcBox = legendMemoryCount?.getBoundingClientRect()
    return { slots: body.querySelectorAll('.legend-sample').length, lunars: body.querySelectorAll('.legend-sample .day-lunar').length,
      scroll: body.scrollTop, last: last.textContent, lastVisible: last.getBoundingClientRect().bottom <= body.getBoundingClientRect().bottom + 1,
      fixed: top === header.getBoundingClientRect().top, background: getComputedStyle(document.body).overflow,
      shield: document.elementFromPoint(innerWidth / 2, 30).classList.contains('day-sheet-mask'),
      legendPeriodStatic: lpStyle.backgroundColor === 'rgba(0, 0, 0, 0)' && lpStyle.borderTopLeftRadius === '0px' &&
        (lpBefore.backgroundImage.match(/url\("data:/g) || []).length === 3 &&
        lpBefore.animationName === 'none' && lpAfter.content === 'none' && lpAfter.animationName === 'none',
      legendMemoryCount: legendMemoryCount ? legendMemoryCount.textContent : '',
      legendMemoryFits: Boolean(lmBox && lmcBox && lmcBox.left >= lmBox.left - 0.5 && lmcBox.right <= lmBox.right + 0.5) }
  })
  assert.deepEqual({ ...flow, scroll: flow.scroll > 0 }, { slots: 7, lunars: density === 'full' ? 7 : 0, scroll: true,
    last: '更多用法请前往「设置 → 使用说明」。', lastVisible: true, fixed: true, background: 'hidden', shield: true,
    legendPeriodStatic: true, legendMemoryCount: '2', legendMemoryFits: true })
  await page.screenshot({ path: path.join(out, `${width}-${density}-legend-end.png`) })
  await page.setViewportSize({ width, height: 932 })
  return flow
}

async function checkThumbnailsAndSheen(page, width, density, css, state) {
  const sampleHtml = `<div class="action-sample day-cell period period-single calendar-density-${density}"><div class="period-band"></div></div>`
  const quickAndSheetHtml = `
    <div class="quick-actions">
      <div class="quick-btn button-primary"><div class="quick-icon sample-plate">${sampleHtml}</div><span class="quick-text">记经期</span></div>
    </div>
    <div class="day-action-sheet" style="margin-top:16px">
      <div class="day-detail-list">
        <div class="day-detail-row period-detail"><div class="detail-marker">${sampleHtml}</div><div class="detail-copy"><span class="detail-title">经期</span></div></div>
      </div>
      <div class="sheet-actions">
        <div class="sheet-action"><div class="sheet-action-icon sample-plate">${sampleHtml}</div><div class="sheet-action-copy"><span class="sheet-action-title">记经期</span></div></div>
      </div>
    </div>`
  const sheenGrid = grid({ ...state, selectedDate: mayPrefix + '04', calendarEmphasis: 'sheen' }, density, width, 932)

  // Render under reducedMotion: reduce first so .page is at 100% opacity (no pageEnter fade-in) for pixel contrast proof
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setContent(buildProofDocument({
    css,
    overrideCss: 'body{margin:0}',
    body: `<div class="page"><div class="content">${sheenGrid}${quickAndSheetHtml}</div></div>`
  }))
  await page.evaluate(() => document.fonts.ready)

  const reduced = await page.evaluate(selected => {
    const band = document.querySelector('[data-date="' + selected + '"] .period-band')
    const after = getComputedStyle(band, '::after')
    const samples = [
      ['quick', '.quick-icon.sample-plate .action-sample'],
      ['detail', '.detail-marker .action-sample'],
      ['action', '.sheet-action-icon.sample-plate .action-sample']
    ].map(([name, selector]) => {
      const host = document.querySelector(selector)
      const part = host.querySelector('.period-band')
      const cssBand = getComputedStyle(part)
      const before = getComputedStyle(part, '::before')
      const partAfter = getComputedStyle(part, '::after')
      return {
        name,
        box: part.getBoundingClientRect().toJSON(),
        pointerEvents: getComputedStyle(host).pointerEvents,
        bg: cssBand.backgroundColor,
        radius: cssBand.borderTopLeftRadius,
        hasSvg: /^url\("data:image\/svg\+xml,/.test(before.backgroundImage),
        beforeAnim: before.animationName,
        afterContent: partAfter.content,
        afterAnim: partAfter.animationName
      }
    })
    return { animationName: after.animationName, opacity: after.opacity, samples }
  }, mayPrefix + '04')
  assert.equal(reduced.animationName, 'none', `${width} ${density}: sheen animation stops under reduced motion`)
  assert.equal(reduced.opacity, '0', `${width} ${density}: sheen stays hidden under reduced motion`)

  // Pixel proof of the three simplified single-fold silk thumbnails (quick jade disc, day-detail marker, day-action icon)
  const painted = await Jimp.read(await page.screenshot({ fullPage: true }))
  await page.screenshot({ path: path.join(out, `${width}-${density}-thumbnails.png`), clip: { x: 0, y: Math.max(0, Math.floor(reduced.samples[0].box.y) - 24), width, height: 240 } })
  await page.addStyleTag({ content: '.action-sample .period-band{visibility:hidden}' })
  const ground = await Jimp.read(await page.screenshot({ fullPage: true }))
  const against = (x, y) => contrastRatio(point(painted, x, y), point(ground, x, y))

  const sampleMetrics = {}
  for (const sample of reduced.samples) {
    assert.equal(sample.pointerEvents, 'none', `${sample.name}: thumbnail ignores pointer events`)
    assert.equal(sample.bg, 'rgba(0, 0, 0, 0)', `${sample.name}: thumbnail has no solid pink backing`)
    assert.equal(sample.radius, '0px', `${sample.name}: thumbnail has no pill cap`)
    assert.equal(sample.hasSvg, true, `${sample.name}: thumbnail paints inline single-fold silk SVG`)
    assert.equal(sample.beforeAnim, 'none', `${sample.name}: thumbnail stays static`)
    assert.equal(sample.afterContent, 'none', `${sample.name}: thumbnail never mounts sheen`)
    assert.equal(sample.afterAnim, 'none')

    const { x, y, width: bw, height: bh } = sample.box
    const cx = Math.floor(x + bw / 2)
    const y0 = Math.floor(y)
    const y1 = Math.ceil(y + bh)
    const column = []
    for (let py = y0; py < y1; py++) column.push(against(cx, py))
    const half = Math.floor(column.length / 2)
    const topPeak = Math.max(...column.slice(0, half))
    const bottomPeak = Math.max(...column.slice(half))
    const mid0 = Math.floor(column.length * 0.35)
    const mid1 = Math.max(mid0 + 1, Math.ceil(column.length * 0.65))
    const interiorMin = Math.min(...column.slice(mid0, mid1))
    assert.ok(Math.max(topPeak, bottomPeak) >= 3, `${width} ${density} ${sample.name}: peak contrast ${Math.max(topPeak, bottomPeak).toFixed(2)} < 3:1`)
    assert.ok(topPeak >= 1.8 && bottomPeak >= 2.4, `${width} ${density} ${sample.name}: crossing contour lost (top=${topPeak.toFixed(2)}, bottom=${bottomPeak.toFixed(2)})`)
    assert.ok(interiorMin < Math.min(topPeak, bottomPeak), `${width} ${density} ${sample.name}: center dark void collapsed (${interiorMin.toFixed(2)} vs ${topPeak.toFixed(2)}/${bottomPeak.toFixed(2)})`)
    sampleMetrics[sample.name] = { topPeak, bottomPeak, interiorMin }
  }

  // Under full motion, sheen animates strictly on the selected period fold and stays off neighbors and thumbnails
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const check = await page.evaluate(selected => {
    const inspectAfter = selector => {
      const band = document.querySelector(selector + ' .period-band')
      const after = getComputedStyle(band, '::after')
      return { content: after.content, animationName: after.animationName, animationDuration: after.animationDuration, pointerEvents: after.pointerEvents }
    }
    const thumbAnims = [...document.querySelectorAll('.action-sample .period-band')].map(band => ({
      before: getComputedStyle(band, '::before').animationName,
      after: getComputedStyle(band, '::after').animationName
    }))
    return {
      selectedSheen: inspectAfter('[data-date="' + selected + '"]'),
      neighborSheen: inspectAfter('[data-date="2026-05-05"]'),
      thumbAnims
    }
  }, mayPrefix + '04')
  assert.notEqual(check.selectedSheen.content, 'none', `${width} ${density}: selected period cell mounts sheen ::after`)
  assert.equal(check.selectedSheen.animationName, 'periodSilkSheen')
  assert.equal(check.selectedSheen.animationDuration, '0.6s')
  assert.equal(check.selectedSheen.pointerEvents, 'none')
  assert.equal(check.neighborSheen.content, 'none', `${width} ${density}: adjacent period cell stays unlit`)
  assert.equal(check.neighborSheen.animationName, 'none')
  assert.deepEqual(check.thumbAnims, Array(3).fill({ before: 'none', after: 'none' }))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  return { selectedSheen: check.selectedSheen, reduced: { animationName: reduced.animationName, opacity: reduced.opacity }, sampleMetrics }
}

async function checkMemoryCounts(page, width, density, css) {
  const repeat = (date, count) => Array.from({ length: count }, (_, i) => ({ _id: `${date}-${i}`, date }))
  const predictablePeriods = [
    { startDate: '2026-04-06', endDate: '2026-04-10', status: 'known-end' },
    { startDate: '2026-05-04', endDate: '2026-05-08', status: 'known-end' },
    { startDate: '2026-06-01', endDate: '2026-06-05', status: 'known-end' }
  ]
  const juneAll = calendar(2026, 5, '2026-06-22', predictablePeriods, [
    ...repeat('2026-06-03', 2),  // silk + lunar + ♥2
    ...repeat('2026-06-04', 10), // silk + lunar + ♥9+
    ...repeat('2026-06-19', 2),  // 端午 holiday + lunar + ♥2
    ...repeat('2026-06-20', 10), // 端午 holiday + lunar + ♥9+
    ...repeat('2026-06-28', 10), // 预 + lunar + ♥9+
    ...repeat('2026-06-29', 2)   // 预 + lunar + ♥2
  ])
  const mayWorkday2 = calendar(2026, 4, '2026-05-09', [], repeat('2026-05-09', 2)) // 班 + today + ♥2 (fits merged)
  const mayWorkday10 = calendar(2026, 4, '2026-05-09', [
    { startDate: '2026-05-01', endDate: '2026-05-03', status: 'known-end' }
  ], [
    ...repeat('2026-05-01', 10), // 劳动节 + silk + ♥9+
    ...repeat('2026-05-09', 10)  // 班 + today + ♥9+ (forces 3-row fallback)
  ])
  const juneMergedPredict = calendar(2026, 5, '2026-06-22', predictablePeriods, [
    ...repeat('2026-06-28', 10),
    ...repeat('2026-06-29', 2)
  ])
  const renderShort = state => {
    const row = computeCalendarRowHeight({ viewportWidth: width, viewportHeight: 580, navBarHeightPx: 64, density, days: state.days })
    return {
      merged: row.infoMerged,
      html: '<div class="calendar-swipe">' + gridMarkup({ ...state, calendarDensity: density, calendarInfoMerged: row.infoMerged, calendarRowHeightPx: row.heightPx }) + '</div>'
    }
  }
  const boards = [
    { name: 'juneAll', ...renderShort(juneAll), expectMerged: false },
    { name: 'mayWorkday2', ...renderShort(mayWorkday2), expectMerged: density === 'compact' },
    { name: 'mayWorkday10', ...renderShort(mayWorkday10), expectMerged: false },
    { name: 'juneMergedPredict', ...renderShort(juneMergedPredict), expectMerged: density === 'compact' }
  ]
  for (const board of boards) {
    assert.equal(board.merged, board.expectMerged, `${width} ${density} ${board.name}: infoMerged`)
  }
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setContent(buildProofDocument({
    css,
    overrideCss: 'body{margin:0} .calendar-swipe+.calendar-swipe{margin-top:16px}',
    body: `<div class="page"><div class="content">${boards.map(b => b.html).join('')}</div></div>`
  }))
  await page.evaluate(() => document.fonts.ready)

  const minFontPx = 24 * width / 750
  const inspect = await page.evaluate((minFont) => {
    const overlaps = (a, b, tol = 0.5) =>
      a.left < b.right - tol && a.right > b.left + tol && a.top < b.bottom - tol && a.bottom > b.top + tol
    const clips = []
    const collisions = []
    const fontViolations = []
    const counts = []
    const swipes = [...document.querySelectorAll('.calendar-swipe')]
    swipes.forEach((swipe, boardIndex) => {
      for (const cell of swipe.querySelectorAll('.day-cell:not(.empty)')) {
        const countEl = cell.querySelector('.memory-count')
        if (!countEl) continue
        const cRect = cell.getBoundingClientRect()
        const date = cell.dataset.date
        const fontPx = parseFloat(getComputedStyle(countEl).fontSize)
        if (fontPx < minFont - 0.05) fontViolations.push(`${boardIndex}:${date}:${fontPx.toFixed(2)}<${minFont.toFixed(2)}`)
        counts.push(`${boardIndex}:${date}=${countEl.textContent}`)

        for (const el of cell.querySelectorAll('.day-num, .day-lunar, .day-tag, .memory-mark, .memory-mark-icon, .memory-count, .predict-mark')) {
          const box = el.getBoundingClientRect()
          const range = document.createRange()
          range.selectNodeContents(el)
          const ink = el.textContent ? range.getBoundingClientRect() : box
          if (Math.min(box.left, ink.left) < cRect.left - 0.6 || Math.max(box.right, ink.right) > cRect.right + 0.6 ||
              box.top < cRect.top - 0.6 || box.bottom > cRect.bottom + 0.6) {
            clips.push(`${boardIndex}:${date}:${el.className}(${el.textContent})`)
          }
        }
        const dayNum = cell.querySelector('.day-num').getBoundingClientRect()
        const memMark = cell.querySelector('.memory-mark').getBoundingClientRect()
        const iconBox = cell.querySelector('.memory-mark-icon').getBoundingClientRect()
        const countBox = countEl.getBoundingClientRect()
        if (overlaps(dayNum, memMark)) collisions.push(`${boardIndex}:${date}:dayNum-memory`)
        if (overlaps(iconBox, countBox)) collisions.push(`${boardIndex}:${date}:icon-count`)
        const band = cell.querySelector('.period-band')?.getBoundingClientRect()
        if (band && overlaps(band, memMark)) collisions.push(`${boardIndex}:${date}:band-memory`)
        const tag = cell.querySelector('.day-tag')?.getBoundingClientRect()
        if (tag && overlaps(tag, memMark)) collisions.push(`${boardIndex}:${date}:tag-memory`)
        const predict = cell.querySelector('.predict-mark')?.getBoundingClientRect()
        if (predict) {
          if (overlaps(dayNum, predict)) collisions.push(`${boardIndex}:${date}:dayNum-predict`)
          if (overlaps(memMark, predict)) collisions.push(`${boardIndex}:${date}:memory-predict`)
          if (tag && overlaps(tag, predict)) collisions.push(`${boardIndex}:${date}:tag-predict`)
        }
      }
    })
    return { clips, collisions, fontViolations, counts }
  }, minFontPx)

  assert.deepEqual(inspect.fontViolations, [], `${width} ${density}: memory count font below 24rpx`)
  assert.deepEqual(inspect.clips, [], `${width} ${density}: memory count coexistence clipped`)
  assert.deepEqual(inspect.collisions, [], `${width} ${density}: memory count coexistence overlapped`)
  for (const expected of [
    '0:2026-06-03=2', '0:2026-06-04=9+', '0:2026-06-19=2', '0:2026-06-20=9+', '0:2026-06-28=9+', '0:2026-06-29=2',
    '1:2026-05-09=2', '2:2026-05-01=9+', '2:2026-05-09=9+', '3:2026-06-28=9+', '3:2026-06-29=2'
  ]) {
    assert.ok(inspect.counts.includes(expected), `${width} ${density}: missing ${expected} in ${JSON.stringify(inspect.counts)}`)
  }
  // Verify ♥2 + 预 (2026-06-29) and ♥9+ + 预 (2026-06-28) both actually contain .predict-mark alongside .memory-count
  for (const date of ['2026-06-28', '2026-06-29']) {
    assert.equal(await page.locator(`.calendar-swipe:nth-child(1) [data-date="${date}"] .predict-mark`).count(), 1, `${width} ${density}: ${date} must coexist with 预`)
    assert.equal(await page.locator(`.calendar-swipe:nth-child(4) [data-date="${date}"] .predict-mark`).count(), 1, `${width} ${density}: merged ${date} must coexist with 预`)
  }
  await page.screenshot({ path: path.join(out, `${width}-${density}-memory-counts.png`), fullPage: true })
  return { countCells: inspect.counts.length, mergedBoards: boards.map(b => [b.name, b.merged]) }
}

async function checkJadeCalendar(page, width, css) {
  fs.mkdirSync(out, { recursive: true })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const state = calendar(2026, 4, mayPrefix + '09', [
    { startDate: mayPrefix + '01', endDate: mayPrefix + '04', flow: 'light' },
    { startDate: mayPrefix + '04', endDate: mayPrefix + '07', flow: 'heavy' },
    { startDate: mayPrefix + '08', status: 'ongoing', flow: 'normal' },
    { startDate: mayPrefix + '13', status: 'unknown-end' },
    { startDate: mayPrefix + '15', endDate: mayPrefix + '15', status: 'known-end' },
    { startDate: mayPrefix + '17', endDate: mayPrefix + '21', status: 'known-end' },
    { startDate: mayPrefix + '18', endDate: mayPrefix + '18', status: 'known-end' }
  ], rowDates.map(date => ({ date })))
  const measures = {}
  for (const density of ['compact', 'full']) {
    measures[density] = await checkDense(page, width, density, css, state)
    measures[density].memoryCounts = await checkMemoryCounts(page, width, density, css)
    measures[density].legend = await checkLegend(page, width, density, css)
    measures[density].thumbnailsAndSheen = await checkThumbnailsAndSheen(page, width, density, css, state)
  }
  fs.writeFileSync(path.join(out, `${width}-measures.json`), JSON.stringify(measures, null, 2) + '\n')
  return measures
}

async function main() {
  const baseWxss = loadProofWxss(['app.wxss', 'pages/index/index.wxss'])
  await withProofBrowser(async browser => {
    for (const width of [320, 375, 390, 430]) {
      const css = compileProofCss(baseWxss, width)
      const page = await browser.newPage({ viewport: { width, height: 932 } })
      try {
        await checkJadeCalendar(page, width, css)
        console.log(`PASS calendarJadeProof ${width}px`)
      } finally {
        await page.close()
      }
    }
  })
}

if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1 })

module.exports = { checkJadeCalendar }
