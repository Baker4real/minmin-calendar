// CSS replay only. Preserve leading empty cells for week boundaries, not as date samples.
const assert = require('node:assert/strict')
const path = require('node:path')
const { readSource } = require('../sourceFiles')
const { renderWxmlAttribute } = require('../wxmlTemplate')
const { gridMarkup } = require('./calendarCells.cjs')
const { buildHomeCalendarState } = require('../../utils/homeCalendarState')
const { computeCalendarRowHeight } = require('../../utils/calendarRowHeight')
const { dateDialSurface, dialMarkup } = require('./dateDialSurface.cjs')
const { checkReview } = require('./reviewDialProof.cjs')
const { checkJadeCalendar } = require('./calendarJadeProof.cjs')
const { checkHomeLayout } = require('./homeLayout.cjs')
const { checkTurn } = require('./homeLayoutMotion.cjs')

function grids(width) {
  const wxml = readSource(path.resolve(__dirname, '../../pages/index/index.wxml'))
  const { days, dayDetailsByDate } = buildHomeCalendarState({
    year: 2026, month: 5, today: '2026-06-22',
    periods: [{ startDate: '2026-06-18', status: 'ongoing' }],
    memories: [{ date: '2026-06-20' }]
  })
  const attrs = { recordFeedback: {}, calendarEmphasis: '', calendarFlip: '', calendarDensity: 'compact', calendarInfoMerged: false, selectedDate: '2026-06-20' }
  const selected = dayDetailsByDate[attrs.selectedDate]
  const start = wxml.indexOf('<view class="day-summary"')
  const end = wxml.indexOf('<view class="home-sticky status-dock"', start)
  assert.ok(start >= 0 && end > start, 'expected the day summary before the docking status')
  const summary = wxml.slice(start, end)
  const header = renderWxmlAttribute(summary, {
    selectedDateLabel: selected.title,
    selectedDaySummary: selected.summary,
    selectedDayActionLabel: selected.actionLabel,
    selectedDayAriaLabel: selected.ariaLabel
  })
    .replaceAll('<view', '<div').replaceAll('</view>', '</div>').replaceAll('<text', '<span').replaceAll('</text>', '</span>')
  const row = computeCalendarRowHeight({ viewportWidth: width, viewportHeight: 932, days })
  const data = { ...attrs, days, calendarRowHeightPx: row.heightPx, calendarInfoMerged: row.infoMerged }
  return header + gridMarkup(data, true) + gridMarkup(data)
}

function measureCalendar() {
  const rows = new Map()
  for (const cell of document.querySelectorAll('.calendar-days .day-cell:not(.empty)')) {
    const top = cell.getBoundingClientRect().top
    if (!rows.has(top)) rows.set(top, { dates: [], bands: [] })
    rows.get(top).dates.push(cell.querySelector('.day-num').getBoundingClientRect().top)
    const band = cell.querySelector('.period-band')
    if (band) rows.get(top).bands.push(band.getBoundingClientRect().top)
  }
  const spread = key => Math.max(...Array.from(rows.values(), row => {
    const ys = row[key]
    return ys.length ? Math.max(...ys) - Math.min(...ys) : 0
  }))
  const occupied = document.querySelector('.skeleton-cell:not(.skeleton-cell-empty)')
  return {
    weeks: rows.size, dates: document.querySelectorAll('.calendar-days .day-cell:not(.empty)').length,
    bands: document.querySelectorAll('.calendar-days .period-band').length,
    tagged: document.querySelectorAll('.calendar-days .period .holiday-tag').length,
    dateDrift: spread('dates'), bandDrift: spread('bands'), clip: getComputedStyle(occupied).backgroundClip
  }
}

async function checkCalendarLayout(page, width) {
  const css = ['app.wxss', 'pages/index/index.wxss'].map(file => readSource(path.resolve(__dirname, '../..', file)))
    .join('\n').replace(/^page\s*\{/gm, 'body {').replace(/(\d+(?:\.\d+)?)rpx/g, (_, n) => `${n * width / 750}px`)
  await page.setContent(`<style>body{margin:0}${css}</style><div class="content">${grids(width)}</div>`)
  const surface = await dateDialSurface({ width })
  let dial
  try {
    await surface.tap('day-cell', { date: '2026-06-20' })
    const data = surface.data()
    assert.equal(data.dialPainted, true)
    dial = dialMarkup(data)
  } finally { surface.app.teardown() }
  await page.locator('.content').evaluate((node, html) => node.insertAdjacentHTML('afterbegin', html), dial)
  const button = page.locator('.date-dial')
  const box = await button.boundingBox()
  assert.ok(Math.abs(box.x + box.width / 2 - width / 2) < 0.1 && box.width >= 128 && box.height === box.width)
  assert.ok(box.x >= width / 4, 'reserve both sides of the dial')
  const summaryBox = await page.locator('.day-summary').boundingBox()
  assert.equal(summaryBox.y, box.y + box.height, 'summary follows the dial without overlap')
  await button.evaluate(node => node.addEventListener('click', event => { node.dataset.hit = event.target.tagName }))
  const click = () => page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await click()
  assert.equal(await button.getAttribute('data-hit'), 'BUTTON')
  const intercept = await page.addStyleTag({ content: '.dial-canvas { pointer-events:auto }' })
  await click()
  assert.equal(await button.getAttribute('data-hit'), 'CANVAS', 'detect a canvas stealing the hit')
  await intercept.evaluate(node => node.remove())
  const result = await page.evaluate(measureCalendar)
  const summary = page.locator('.day-summary')
  const measured = await summary.evaluate(row => {
    const link = row.querySelector('.day-summary-link').getBoundingClientRect()
    const count = row.querySelector('.day-summary-count')
    const marker = document.querySelector('.calendar-days .selected .day-num')
    row.addEventListener('click', () => { row.dataset.hit = 'yes' })
    return {
      x: link.left + link.width / 2, y: link.top + link.height / 2,
      height: row.getBoundingClientRect().height,
      centered: Math.abs(count.getBoundingClientRect().left + row.lastElementChild.getBoundingClientRect().right - innerWidth) < 2 &&
        link.left - count.getBoundingClientRect().right <= innerWidth * .04 && count.getBoundingClientRect().width < innerWidth * .67,
      fits: count.scrollWidth <= count.clientWidth && count.getBoundingClientRect().right <= link.left,
      selected: marker.textContent, fill: getComputedStyle(marker, '::before').backgroundColor,
      linkText: row.querySelector('.day-summary-link').textContent
    }
  })
  assert.equal(measured.selected, '20')
  assert.equal(measured.linkText, '详情与补记')
  assert.notEqual(measured.fill, 'rgba(0, 0, 0, 0)', 'selection needs a visible fill')
  assert.ok(measured.centered, width + 'px: center the count and link below the dial')
  assert.ok(measured.fits && Math.abs(measured.height - 88 * width / 750) < 1, width + 'px: both categories fit the summary slot')
  await page.mouse.click(measured.x, measured.y)
  assert.equal(await summary.getAttribute('data-hit'), 'yes', width + 'px: detail link reaches the summary button')
  assert.deepEqual(result, { weeks: 5, dates: 30, bands: 5, tagged: 3, dateDrift: 0, bandDrift: 0, clip: 'content-box' }, `${width}px calendar: ${JSON.stringify(result)}`)
  if (width === 390) {
    const fault = await page.addStyleTag({ content: '.calendar-density-compact .day-info { height:auto } .skeleton-cell { background: gray } .day-cell.selected .day-num::before { background:transparent; box-shadow:none }' })
    const fill = await page.locator('.calendar-days .selected .day-num').evaluate(marker => getComputedStyle(marker, '::before').backgroundColor)
    assert.equal(fill, 'rgba(0, 0, 0, 0)', 'must detect a lost selection mark')
    const broken = await page.evaluate(measureCalendar)
    assert.ok(broken.dateDrift > 0 && broken.bandDrift > 0, 'must detect a missing holiday track')
    assert.equal(broken.clip, 'border-box', 'must detect shorthand resetting the inset')
    await fault.evaluate(element => element.remove())
    assert.deepEqual(await page.evaluate(measureCalendar), result)
  }
  const review = await checkReview(page, width, css)
  const jade = await checkJadeCalendar(page, width, css)
  const home = await checkHomeLayout(page, width, css)
  const turn = await checkTurn(page, width)
  return { ...result, summary: measured, review, jade, home, turn }
}

module.exports = { checkCalendarLayout }
