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
  const now = rows === 5 ? '2026-06-30' : '2026-08-31'
  const app = createMiniProgram({ now: now + 'T12:00:00+08:00', storage: { roomCode: 'ROOM01', calendarDensity: density },
    windowInfo: { windowWidth: width, screenWidth: width, windowHeight: height, screenHeight: height + 83, safeArea: { top: 44, bottom: height + 49 } } })
  try {
    const periods = ['2025-11-03', '2025-12-01', '2025-12-29'].map(startDate => ({ startDate, endDate: startDate }))
    const roomStatus = state === 'invite' ? 'waiting' : 'paired'
    const list = collection => app.cloud.when({ name: 'dataOp', data: { action: 'list', collection } })
    list('periods').reply({ code: 0, roomStatus, data: state === 'empty' ? [] : periods })
    if (state === 'retry') list('memories').reject(new Error('synthetic offline'))
    else list('memories').reply({ code: 0, roomStatus, data: [] })
    const home = app.launch('/' + route)
    await app.settle()
    const data = app.rendered(home)
    assert.equal(data.calendarDensity, density)
    assert.equal(Math.ceil(data.days.length / 7), rows)
    assert.equal(data.partnerInvite, state === 'invite')
    assert.equal(data.refreshRetryVisible, state === 'retry')
    if (state !== 'empty') assert.match(data.homeStatus.ariaLabel, /上次记录 2025年12月29.*可以补记/)
    const navProps = evaluateWxmlExpression(navbar.attrs.data.slice(1, -1), data)
    return { data, html: markup(root, { pageHidden: false, ...data, ...navProps, ...data.periodBandSample }) }
  } finally { app.teardown() }
}

function measureHome({ state, rows, density, merged, monthEnd, nav, rowHeight }) {
  const find = selector => document.querySelector(selector)
  const rect = selector => find(selector).getBoundingClientRect()
  const failures = []
  const check = (ok, reason) => { if (!ok) failures.push(`${innerWidth}px ${rows} rows ${density} ${state}: ${reason}`) }
  const close = (a, b) => Math.abs(a - b) < 0.25
  const rpx = innerWidth / 750
  scrollTo(0, 0)
  const cells = [...document.querySelectorAll('.calendar-days .day-cell')].map(node => node.getBoundingClientRect())
  const minimum = Math.max(44, (density === 'full' ? 159 : merged ? 108 : 146) * rpx)
  check(new Set(cells.map(box => box.y)).size === rows, 'incorrect number of rows')
  check(cells.every(box => box.width >= 40 && box.height >= 44 && box.height + 1 / 64 >= minimum && close(box.height, rowHeight)), 'cell below its floor or ledger mismatch')
  check(document.documentElement.scrollWidth === innerWidth, 'horizontal overflow')
  if (state === 'retry') {
    check(find('.refresh-retry-text').textContent === '欢乐时光同步失败，点按重试 · 同步后可回顾', 'missing recovery hint')
    check(find('.refresh-retry').getAttribute('aria-label') === '欢乐时光同步失败，点按重试，同步后可回顾', 'missing recovery name')
  }
  const copy = [['.home-status', '.home-status-text']]
  if (state === 'retry') copy.push(['.refresh-retry', '.refresh-retry-text'])
  for (const [selector, label] of copy) {
    const text = find(label)
    const range = document.createRange()
    range.selectNodeContents(text)
    const box = text.getBoundingClientRect()
    check(text.scrollWidth <= text.clientWidth && [...range.getClientRects()].every(r => r.left >= box.left - 0.25 && r.right <= box.right + 0.25), 'clipped ' + selector)
    check(close(rect(selector).height, 88 * rpx) && box.height <= parseFloat(getComputedStyle(text).lineHeight) + 0.25, 'copy left its single-line slot')
  }
  const notice = state === 'invite' ? ['.partner-invite'] : state === 'retry' ? ['.refresh-retry'] : []
  const footer = state === 'empty' ? '.empty-guide' : '.month-summary'
  const sequence = ['.nav-bar', '.month-nav', '.date-dial', '.day-summary', '.home-status', ...notice, '.week-header', '.calendar-grid', '.quick-actions', footer]
  const boxes = sequence.map(rect)
  const firstDate = monthEnd.slice(0, -2) + '01'
  const first = `[data-date="${firstDate}"]`
  const last = `[data-date="${monthEnd}"]`
  const hits = []
  function center(selector, handler) {
    const target = find(selector)
    const { x, y, width, height } = target.getBoundingClientRect()
    const hit = document.elementFromPoint(x + width / 2, y + height / 2)
    check(target.contains(hit) && width > 0 && height > 0, `${selector} center blocked by ${hit?.className}`)
    if (handler) check(hit?.closest('[bindtap]')?.getAttribute('bindtap') === handler, 'wrong action on ' + selector)
    hits.push({ selector, x: x + width / 2, y: y + height / 2, scrollY })
  }
  center('.date-dial', 'openSelectedDay')
  center('.day-summary', 'openSelectedDay')
  if (state === 'retry') center('.refresh-retry', 'retryRefresh')
  if (state === 'invite') center('.home-share-invite')
  const edge = nav + 218 * rpx + 1
  scrollTo(0, rect(first).top - edge - 2)
  center(first, 'onDayTap')
  scrollTo(0, document.documentElement.scrollHeight)
  check(scrollY > 0 && rect('.day-summary').bottom <= edge, 'dial and summary did not scroll away')
  check(close(rect('.month-nav').top, boxes[1].top) && close(rect('.month-title').height, 88 * rpx), 'month moved or changed height')
  check(close(rect('.home-status').bottom, edge) && close(rect('.home-status').top, rect('.home-sticky').bottom),
    `status must dock flush below the month: expected ${edge}, measured ${rect('.home-status').bottom}`)
  center('.month-title', 'openMonthPicker')
  center('.home-status', 'openPredictionSheet')
  center(last, 'onDayTap')
  center('.quick-btn.button-primary', 'quickPeriod')
  center('.quick-btn.btn-ghost', 'quickMemory')
  center(footer, state === 'empty' ? null : 'openMonthlyRecap')
  check(rect(footer).bottom <= innerHeight, 'footer underneath native tab bar')
  if (state !== 'empty') {
    const title = find('.month-summary-title')
    const line = find('.month-summary-text')
    check(title?.textContent === '本月小结' && getComputedStyle(title).color !== getComputedStyle(line).color,
      'a visible mint title identifies the recap independently of the totals')
    check(find('.month-summary-disc')?.getBoundingClientRect().width >= 22, 'missing disc')
    check(line.scrollWidth <= line.clientWidth && line.textContent.startsWith('经期 ') &&
      line.textContent.includes(state === 'retry' ? '欢乐时光未同步' : '欢乐时光 0'), 'recap clips counts or hides partial sync')
  }
  for (let i = 1; i < boxes.length; i++) check(boxes[i].top >= boxes[i - 1].bottom - 0.25, sequence[i] + ' overlaps or precedes ' + sequence[i - 1])
  return { rows, density, state, merged, rowHeight, hits, scrollY, failures }
}

async function checkHomeLayout(page, width, css) {
  if (width === 390) {
    // navBarHeight is 84px in this harness. Keep the 46% dial until its upper gap is gone.
    for (const [height, diameter, gap, merged] of [[932, 179.4, 12.48, false], [883, 155.36, 0, false], [843, 128, 0, true]]) {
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
      for (const state of ['invite', 'retry', 'empty']) {
        const { data, html } = await homeFixture({ width, height, density, rows, state })
        await page.setContent(`<!doctype html><style>body{margin:0}${css}</style>${html}`)
        const result = await page.evaluate(measureHome, { state, rows, density, merged: data.calendarInfoMerged,
          monthEnd: data.selectedDate, nav: data.navBarHeight, rowHeight: data.calendarRowHeightPx })
        for (const point of result.hits) {
          await page.evaluate(({ selector, scrollY }) => {
            scrollTo(0, scrollY)
            document.body.onclick = event => { document.body.dataset.hit = String(!!event.target.closest(selector)) }
            delete document.body.dataset.hit
          }, point)
          await page.mouse.click(point.x, point.y)
          assert.equal(await page.evaluate(() => document.body.dataset.hit), 'true', `${width} ${state} ${density} ${rows} ${point.selector}`)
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
