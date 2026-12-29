// Replay Home's rendered page data in the real, expanded WXML and WXSS. The
// viewport is windowHeight, i.e. the part of the screen above the native tab bar.
const assert = require('node:assert/strict')
const { createMiniProgram } = require('../helpers/miniProgram')
const { readRaw, readSource } = require('../sourceFiles')
const { evaluateWxmlExpression, renderWxmlAttribute, wxmlElementTree, wxmlOpeningTags } = require('../wxmlTemplate')

const route = 'pages/index/index'
const navbar = wxmlOpeningTags(readRaw(route + '.wxml')).find(tag => tag.attrs.is === 'sharedNavbar')
const source = readSource(route + '.wxml').replace(/<wxs\b[^>]*>[\s\S]*?<\/wxs>/g, '')
// Preserve text nodes (including the month after the year) and valueless wx:else.
const root = wxmlElementTree(source.replace(/>([^<>"\n]+)</g, '><copy text="$1"/><')
  .replace(/\bwx:else(?=\s|>)/g, 'wx:else="true"')).find(node => node.classes.includes('page'))

function markup(node, scope) {
  const { tag, attrs, children } = node
  const value = binding => evaluateWxmlExpression(binding.slice(2, -2), scope)
  if (attrs['wx:for']) {
    const body = { ...node, attrs: { ...attrs, 'wx:for': null } }
    return value(attrs['wx:for']).map((item, index) => markup(body, { ...scope, [attrs['wx:for-item'] || 'item']: item, index })).join('')
  }
  const condition = attrs['wx:if'] || attrs['wx:elif']
  if (condition && !value(condition)) return ''
  if (tag === 'copy') return renderWxmlAttribute(attrs.text, scope)
  let body = ''
  let taken = false
  for (const child of children) {
    if (taken && (child.attrs['wx:elif'] || child.attrs['wx:else'])) continue
    const part = markup(child, scope)
    taken = !!part
    body += part
  }
  if (tag === 'block') return body
  const name = { view: 'div', text: 'span' }[tag] || tag
  const props = Object.entries(attrs).filter(([key]) => /^(class|style|bindtap|open-type|data-date|aria-role|aria-label)$/.test(key))
    .map(([key, text]) => ` ${key.replace('aria-role', 'role')}="${renderWxmlAttribute(text, scope)}"`).join('')
  return `<${name}${props}>${body}</${name}>`
}

async function homeFixture({ width, height, density, rows, state }) {
  const browsing = state === 'browsing'
  const now = browsing
    ? (rows === 5 ? '2026-06-22' : '2026-08-22')
    : (rows === 5 ? '2026-06-30' : '2026-08-31')
  const app = createMiniProgram({
    now: now + 'T12:00:00+08:00',
    storage: { roomCode: 'ROOM01', calendarDensity: density, ...(state === 'welcome' ? { partnerWelcome: 'pending' } : {}) },
    windowInfo: { windowWidth: width, screenWidth: width, windowHeight: height, screenHeight: height + 83, safeArea: { top: 44, bottom: height + 49 } }
  })
  try {
    const periods = browsing
      ? (rows === 5
        ? [{ startDate: '2026-05-04', endDate: '2026-05-08' }, { startDate: '2026-06-01', endDate: '2026-06-05' }]
        : [{ startDate: '2026-07-04', endDate: '2026-07-08' }, { startDate: '2026-08-01', endDate: '2026-08-05' }])
      : ['2025-11-03', '2025-12-01', '2025-12-29'].map(startDate => ({ startDate, endDate: startDate }))
    const memories = browsing
      ? (rows === 5
        ? [{ date: '2026-06-03' }, { date: '2026-06-12' }, { date: '2026-06-12' }, { date: '2026-06-20' }]
        : [{ date: '2026-08-12' }])
      : []
    const roomStatus = 'paired'
    const list = collection => app.cloud.when({ name: 'dataOp', data: { action: 'list', collection } })
    list('periods').reply({ code: 0, roomStatus, data: state === 'empty' ? [] : periods })
    if (state === 'retry') list('memories').reject(new Error('synthetic offline'))
    else list('memories').reply({ code: 0, roomStatus, data: memories })
    const home = app.launch('/' + route)
    await app.settle()
    if (browsing) {
      app.dispatch(home, 'onDayTap', { currentTarget: { dataset: { date: rows === 5 ? '2026-06-12' : '2026-08-12' } } })
      await app.settle()
    }
    const data = app.rendered(home)
    assert.equal(data.calendarDensity, density)
    assert.equal(Math.ceil(data.days.length / 7), rows)
    assert.equal(data.partnerInvite, undefined)
    assert.equal(data.partnerWelcome, state === 'welcome')
    assert.equal(data.refreshRetryVisible, state === 'retry')
    if (browsing) {
      assert.equal(data.showBackToToday, true)
      assert.equal(data.homeStatus.countdownText, '距今约 7 天')
    } else if (state !== 'empty') {
      assert.match(data.homeStatus.ariaLabel, /上次记录 2025年12月29.*可以补记/)
    }
    const navProps = evaluateWxmlExpression(navbar.attrs.data.slice(1, -1), data)
    const scope = { pageHidden: false, ...data, ...navProps, ...data.periodBandSample }
    return {
      data,
      monthEnd: rows === 5 ? '2026-06-30' : '2026-08-31',
      html: markup(root, scope),
      skeletonHtml: markup(root, { ...scope, loading: true, hasLoadedHomeData: false })
    }
  } finally { app.teardown() }
}

function measureSkeletonGeometry() {
  scrollTo(0, 0)
  const box = selector => {
    const node = document.querySelector(selector)
    if (!node) return null
    const r = node.getBoundingClientRect()
    return { top: r.top, bottom: r.bottom, height: r.height, width: r.width }
  }
  return {
    sticky: box('.home-sticky'),
    monthNav: box('.month-nav'),
    dial: box('.skeleton-dial'),
    summary: box('.skeleton-day-summary'),
    status: box('.skeleton-status-bar'),
    week: box('.skeleton-week'),
    grid: box('.skeleton-grid'),
    quick: box('.skeleton-quick-actions')
  }
}

function measureHome({ state, rows, density, merged, monthEnd, nav, rowHeight }) {
  const find = selector => document.querySelector(selector)
  const rect = selector => find(selector).getBoundingClientRect()
  const failures = []
  const check = (ok, reason) => { if (!ok) failures.push(`${innerWidth}px ${rows} rows ${density} ${state}: ${reason}`) }
  const close = (a, b) => Math.abs(a - b) < 0.25
  const rpx = innerWidth / 750
  const touchHeight = Math.max(88 * rpx, 44)
  scrollTo(0, 0)
  const cells = [...document.querySelectorAll('.calendar-days .day-cell')].map(node => node.getBoundingClientRect())
  const minimum = Math.max(44, (density === 'full' ? 159 : merged ? 116 : 154) * rpx)
  check(new Set(cells.map(box => box.y)).size === rows, 'incorrect number of rows')
  check(cells.every(box => box.width >= 40 && box.height >= 44 && box.height + 1 / 64 >= minimum && close(box.height, rowHeight)), 'cell below its floor or ledger mismatch')
  check(document.documentElement.scrollWidth === innerWidth, 'horizontal overflow')
  if (state === 'retry') {
    check(find('.refresh-retry-text').textContent === '欢乐时光同步失败，点按重试 · 同步后可回顾', 'missing recovery hint')
    check(find('.refresh-retry').getAttribute('aria-label') === '欢乐时光同步失败，点按重试，同步后可回顾', 'missing recovery name')
  }
  const copy = [['.home-status', '.home-status-text', touchHeight]]
  if (state === 'retry') copy.push(['.refresh-retry', '.refresh-retry-text', 88 * rpx])
  for (const [selector, label, expectedHeight] of copy) {
    const text = find(label)
    const range = document.createRange()
    range.selectNodeContents(text)
    const box = text.getBoundingClientRect()
    check(text.scrollWidth <= text.clientWidth && [...range.getClientRects()].every(r => r.left >= box.left - 0.25 && r.right <= box.right + 0.25), 'clipped ' + selector)
    check(close(rect(selector).height, expectedHeight) && box.height <= parseFloat(getComputedStyle(text).lineHeight) + 0.25, 'copy left its single-line slot')
  }
  check(rect('.home-status').height >= 44 - 1 / 64, `status row height ${rect('.home-status').height} below 44px`)
  const prevBtn = '.month-nav > .nav-btn:first-child'
  const nextBtn = '.month-nav > .nav-btn:last-child'
  const prevRect = rect(prevBtn)
  const titleRect = rect('.month-title-trigger')
  const nextRect = rect(nextBtn)
  check(prevRect.height >= 44 - 1 / 64 && close(prevRect.height, touchHeight), `prev nav height ${prevRect.height} below 44px`)
  check(titleRect.height >= 44 - 1 / 64 && close(titleRect.height, touchHeight), `month title height ${titleRect.height} below 44px`)
  check(nextRect.height >= 44 - 1 / 64 && close(nextRect.height, touchHeight), `next nav height ${nextRect.height} below 44px`)
  check(Math.abs((titleRect.left + titleRect.right) / 2 - innerWidth / 2) <= 0.25, 'month title shifted off screen axis')
  for (const surface of document.querySelectorAll('.month-nav .nav-btn-surface')) {
    const s = surface.getBoundingClientRect()
    check(Math.abs(s.width - s.height) < 0.25, `nav-btn-surface must stay circular (${s.width}x${s.height})`)
  }
  const notice = state === 'welcome' ? ['.partner-welcome'] : state === 'retry' ? ['.refresh-retry'] : []
  const footer = state === 'empty' ? '.empty-guide' : '.month-summary'
  const sequence = ['.nav-bar', '.month-nav', '.date-dial', '.day-summary', '.home-status', ...notice, '.week-header', '.calendar-grid', '.quick-actions', footer]
  const boxes = sequence.map(rect)
  const liveLayout = {
    sticky: { top: rect('.home-sticky').top, bottom: rect('.home-sticky').bottom, height: rect('.home-sticky').height },
    monthNav: { top: boxes[1].top, bottom: boxes[1].bottom, height: boxes[1].height },
    dial: { top: boxes[2].top, bottom: boxes[2].bottom, height: boxes[2].height },
    summary: { top: boxes[3].top, bottom: boxes[3].bottom, height: boxes[3].height },
    status: { top: boxes[4].top, bottom: boxes[4].bottom, height: boxes[4].height },
    week: { top: rect('.week-header').top, bottom: rect('.week-header').bottom, height: rect('.week-header').height },
    grid: { top: rect('.calendar-grid').top, bottom: rect('.calendar-grid').bottom, height: rect('.calendar-grid').height },
    quick: { top: rect('.quick-actions').top, bottom: rect('.quick-actions').bottom, height: rect('.quick-actions').height }
  }
  const firstDate = monthEnd.slice(0, -2) + '01'
  const first = `.day-cell[data-date="${firstDate}"]`
  const last = `.day-cell[data-date="${monthEnd}"]`
  const hits = []
  function hitAt(selector, handler, x, y, label = 'center') {
    const target = find(selector)
    const hit = document.elementFromPoint(x, y)
    check(target && target.contains(hit), `${selector} (${label}) blocked by ${hit?.className}`)
    if (handler) check(hit?.closest('[bindtap]')?.getAttribute('bindtap') === handler, `wrong action on ${selector} (${label}): got ${hit?.closest('[bindtap]')?.getAttribute('bindtap')}`)
    hits.push({ selector, handler: handler || null, label, x, y, scrollY })
  }
  function center(selector, handler) {
    const target = find(selector)
    const { x, y, width, height } = target.getBoundingClientRect()
    check(width > 0 && height > 0, `${selector} has zero dimensions`)
    hitAt(selector, handler, x + width / 2, y + height / 2, 'center')
  }
  center(prevBtn, 'prevMonth')
  center(nextBtn, 'nextMonth')
  if (state === 'browsing') {
    const todayRect = rect('.back-today-inline')
    check(todayRect.height >= 44 - 1 / 64 && close(todayRect.height, touchHeight), `back-today height ${todayRect.height} below 44px`)
    check(prevRect.right < titleRect.left, `prev arrow overlaps month title (${prevRect.right} >= ${titleRect.left})`)
    check(titleRect.right + 4 <= todayRect.left, `month title too close to back-today (${todayRect.left - titleRect.right}px)`)
    check(todayRect.right + 4 <= nextRect.left, `back-today too close to next arrow (${nextRect.left - todayRect.right}px)`)
    const midY = todayRect.top + todayRect.height / 2
    const titleEdgeHit = document.elementFromPoint(titleRect.right - 2, midY)
    check(find('.month-title-trigger').contains(titleEdgeHit), `.month-title-trigger (right-edge -2px) blocked by ${titleEdgeHit?.className}`)
    hitAt('.month-title-trigger', 'openMonthPicker', titleRect.right - 4, midY, 'right-edge')
    hitAt('.back-today-inline', 'jumpToToday', todayRect.left + 2, midY, 'left-edge')
    hitAt('.back-today-inline', 'jumpToToday', todayRect.left + todayRect.width / 2, midY, 'center')
    hitAt('.back-today-inline', 'jumpToToday', todayRect.right - 2, midY, 'right-edge')
    hitAt(nextBtn, 'nextMonth', nextRect.left + 2, midY, 'left-edge')
    hitAt(nextBtn, 'nextMonth', nextRect.right - 2, midY, 'right-edge')
    const gapMidX = (todayRect.right + nextRect.left) / 2
    const gapHit = document.elementFromPoint(gapMidX, midY)
    check(!gapHit?.closest('[bindtap]'), `gap midpoint between 今 and 下一月 must not hit a button (hit ${gapHit?.closest('[bindtap]')?.getAttribute('bindtap')})`)
  }
  center('.date-dial', 'openSelectedDay')
  center('.day-summary', 'openSelectedDay')
  if (state === 'retry') center('.refresh-retry', 'retryRefresh')
  if (state === 'welcome') {
    const welcomeRect = rect('.partner-welcome')
    check(welcomeRect.height >= 44 - 1 / 64, `partner-welcome height ${welcomeRect.height} below 44px`)
    check(welcomeRect.height <= 103.2 * rpx + 0.5, `partner-welcome height ${welcomeRect.height.toFixed(2)}px exceeded 2-line ledger slot ${(103.2 * rpx).toFixed(2)}px`)
    check(find('.partner-welcome').scrollWidth <= find('.partner-welcome').clientWidth + 0.25, 'partner-welcome overflowed horizontally')
    center('.partner-welcome', 'openLegendSheet')
  }
  const edge = nav + 42 * rpx + 2 * touchHeight + 1
  scrollTo(0, rect(first).top - edge - 2)
  center(first, 'onDayTap')
  scrollTo(0, document.documentElement.scrollHeight)
  check(scrollY > 0 && rect('.day-summary').bottom <= edge, 'dial and summary did not scroll away')
  check(close(rect('.month-nav').top, boxes[1].top) && close(rect('.month-title').height, touchHeight), 'month moved or changed height')
  check(close(rect('.home-status').bottom, edge) && close(rect('.home-status').top, rect('.home-sticky').bottom),
    `status must dock flush below the month: expected ${edge}, measured ${rect('.home-status').bottom}`)
  center('.month-title', 'openMonthPicker')
  center('.home-status', 'openPredictionSheet')
  if (state === 'browsing') {
    const todayRect = rect('.back-today-inline')
    const nextScrolledRect = rect(nextBtn)
    const midY = todayRect.top + todayRect.height / 2
    hitAt('.back-today-inline', 'jumpToToday', todayRect.right - 2, midY, 'scrolled-right-edge')
    hitAt(nextBtn, 'nextMonth', nextScrolledRect.left + 2, midY, 'scrolled-left-edge')
  }
  center(last, 'onDayTap')
  center('.quick-btn.button-primary', 'quickPeriod')
  center('.quick-btn.btn-ghost', 'quickMemory')
  if (state === 'browsing') {
    for (const [selector, expectedText] of [
      ['.quick-btn.button-primary', '今天记经期'],
      ['.quick-btn.btn-ghost', '今天记欢乐时光']
    ]) {
      const btn = find(selector)
      const label = btn.querySelector('.quick-text')
      const btnRect = btn.getBoundingClientRect()
      const labelRect = label.getBoundingClientRect()
      const range = document.createRange()
      range.selectNodeContents(label)
      const rects = [...range.getClientRects()]
      check(label.textContent === expectedText, `${selector} expected "${expectedText}", got "${label.textContent}"`)
      check(btnRect.height <= 104 * rpx + 0.5, `${selector} grew to ${btnRect.height.toFixed(2)}px (> 104rpx=${(104 * rpx).toFixed(2)}px)`)
      check(label.scrollWidth <= label.clientWidth + 0.25 &&
        rects.every(r => r.left >= btnRect.left - 0.25 && r.right <= btnRect.right + 0.25 &&
          r.top >= btnRect.top - 0.25 && r.bottom <= btnRect.bottom + 0.25 &&
          r.left >= labelRect.left - 0.25 && r.right <= labelRect.right + 0.25),
        `${selector} ("${expectedText}") clipped inside ${btnRect.width.toFixed(1)}x${btnRect.height.toFixed(1)}`)
    }
  }
  center(footer, state === 'empty' ? null : 'openMonthlyRecap')
  check(rect(footer).bottom <= innerHeight, 'footer underneath native tab bar')
  if (state !== 'empty') {
    const title = find('.month-summary-title')
    const line = find('.month-summary-text')
    check(title?.textContent === '本月小结' && getComputedStyle(title).color !== getComputedStyle(line).color,
      'a visible mint title identifies the recap independently of the totals')
    check(find('.month-summary-disc')?.getBoundingClientRect().width >= 22, 'missing disc')
    if (state === 'browsing') {
      check(line.scrollWidth <= line.clientWidth && line.textContent.startsWith('经期 '), 'recap clips browsing counts')
    } else {
      check(line.scrollWidth <= line.clientWidth && line.textContent.startsWith('经期 ') &&
        line.textContent.includes(state === 'retry' ? '欢乐时光未同步' : '欢乐时光 0'), 'recap clips counts or hides partial sync')
    }
  }
  for (let i = 1; i < boxes.length; i++) check(boxes[i].top >= boxes[i - 1].bottom - 0.25, sequence[i] + ' overlaps or precedes ' + sequence[i - 1])
  return { rows, density, state, merged, rowHeight, hits, scrollY, liveLayout, failures }
}

async function checkHomeLayout(page, width, css) {
  if (width === 390) {
    // navBarHeight is 84px in this harness. Keep the 46% dial until its upper gap is gone.
    for (const [height, diameter, gap, merged] of [[953, 179.4, 12.48, false], [903, 154.56, 0, false], [863, 128, 0, true]]) {
      const { data, html } = await homeFixture({ width, height, density: 'compact', rows: 5, state: 'empty' })
      await page.setViewportSize({ width, height })
      await page.setContent(`<!doctype html><style>body{margin:0}${css}</style>${html}`)
      const boxes = await page.evaluate(() => {
        const rect = selector => document.querySelector(selector).getBoundingClientRect()
        return [rect('.date-dial').width, rect('.date-dial').top - rect('.home-sticky').bottom, rect('.quick-actions').bottom]
      })
      assert.ok(Math.abs(boxes[0] - diameter) < 0.25 && Math.abs(boxes[1] - gap) < 0.25 && boxes[2] <= height, `${height}px: ${boxes}`)
      assert.equal(data.calendarInfoMerged, merged)
    }
  }
  const height = 520
  const results = []
  await page.setViewportSize({ width, height })
  for (const density of ['compact', 'full']) {
    for (const rows of [5, 6]) {
      for (const state of ['browsing', 'welcome', 'retry', 'empty']) {
        const { data, monthEnd, html, skeletonHtml } = await homeFixture({ width, height, density, rows, state })
        let skeletonLayout = null
        if (state === 'empty') {
          await page.setContent(`<!doctype html><style>body{margin:0}${css}</style>${skeletonHtml}`)
          skeletonLayout = await page.evaluate(measureSkeletonGeometry)
        }
        await page.setContent(`<!doctype html><style>body{margin:0}${css}</style>${html}`)
        const result = await page.evaluate(measureHome, { state, rows, density, merged: data.calendarInfoMerged,
          monthEnd, nav: data.navBarHeight, rowHeight: data.calendarRowHeightPx })
        if (skeletonLayout) {
          for (const key of ['sticky', 'monthNav', 'dial', 'summary', 'status', 'week', 'grid', 'quick']) {
            const sk = skeletonLayout[key]
            const live = result.liveLayout[key]
            assert.ok(sk && live, `${width}px ${rows} rows ${density}: missing skeleton/live ${key}`)
            assert.ok(Math.abs(sk.top - live.top) < 0.25, `${width}px ${rows} rows ${density}: skeleton→live ${key} top jumped (${sk.top} -> ${live.top})`)
            if (key !== 'quick') {
              assert.ok(Math.abs(sk.height - live.height) < 0.25, `${width}px ${rows} rows ${density}: skeleton→live ${key} height jumped (${sk.height} -> ${live.height})`)
            }
          }
        }
        for (const point of result.hits) {
          await page.evaluate(({ selector, handler, scrollY }) => {
            scrollTo(0, scrollY)
            document.body.onclick = event => {
              const matchedSelector = !!event.target.closest(selector)
              const actualHandler = event.target.closest('[bindtap]')?.getAttribute('bindtap') || null
              const matchedHandler = !handler || actualHandler === handler
              document.body.dataset.hit = String(matchedSelector && matchedHandler)
              document.body.dataset.actualHandler = String(actualHandler)
            }
            delete document.body.dataset.hit
            delete document.body.dataset.actualHandler
          }, point)
          await page.mouse.click(point.x, point.y)
          assert.equal(await page.evaluate(() => document.body.dataset.hit), 'true', `${width} ${state} ${density} ${rows} ${point.selector} (${point.label})`)
        }
        results.push(result)
      }
    }
  }
  const failures = results.flatMap(result => result.failures)
  assert.equal(failures.length, 0, failures.join('\n'))
  return results
}

module.exports = { checkHomeLayout }
