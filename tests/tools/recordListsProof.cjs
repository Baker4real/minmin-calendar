// Synthetic Room, actual record tab bindings and styles. Native tab bar is outside the viewport.
const assert = require('node:assert/strict')
const path = require('node:path')
const { createMiniProgram } = require('../helpers/miniProgram')
const { readSource } = require('../sourceFiles')
const {
  checkSegment, checkTextContrast, buildProofDocument, compileProofCss, loadJimp, loadProofWxss, withProofBrowser
} = require('./jadePageProof.cjs')
const { evaluateWxmlExpression, renderWxmlAttribute } = require('../wxmlTemplate')

const root = path.resolve(__dirname, '../..')
const route = 'pages/period/period'
const css = loadProofWxss(['app.wxss', route + '.wxss'])
const markup = readSource(route + '.wxml').split('<view class="content">')[1]

// Evaluate wx:for in its own scope before evaluating the nested text and conditions.
function render(data) {
  function expand(parent, scope) {
    let taken = false
    for (const node of [...parent.childNodes]) {
      if (node.nodeType === 3) node.textContent = renderWxmlAttribute(node.textContent, scope)
      if (node.nodeType !== 1) continue
      const list = node.getAttribute('wx:for')
      if (list) {
        const items = evaluateWxmlExpression(list.slice(2, -2), scope)
        node.removeAttribute('wx:for')
        for (const [index, item] of items.entries()) {
          const fragment = document.createDocumentFragment()
          fragment.append(node.cloneNode(true))
          expand(fragment, { ...scope, index, [node.getAttribute('wx:for-item') || 'item']: item })
          node.before(fragment)
        }
        node.remove()
        continue
      }
      const branch = ['wx:if', 'wx:elif', 'wx:else'].find(name => node.hasAttribute(name))
      if (branch) {
        if (branch === 'wx:if') taken = false
        if (taken || (branch !== 'wx:else' && !evaluateWxmlExpression(node.getAttribute(branch).slice(2, -2), scope))) {
          node.remove()
          continue
        }
        taken = true
      }
      for (const attr of node.attributes) attr.value = renderWxmlAttribute(attr.value, scope)
      if (node.getAttribute('hidden') === 'false') node.removeAttribute('hidden')
      expand(node, scope)
    }
  }
  expand(document.querySelector('.content'), { ...data, journal: window.journal })
}

async function checkRuler(ruler, { width, monthDays, expectedDays }) {
  const rulerPaint = await ruler.evaluate(node => {
    const empty = getComputedStyle(node, '::before')
    const covered = getComputedStyle(node, '::after')
    return {
      emptyBg: empty.backgroundColor,
      emptyOpacity: parseFloat(empty.opacity),
      coveredBg: covered.backgroundColor,
      coveredOpacity: parseFloat(covered.opacity),
      pointerEvents: getComputedStyle(node).pointerEvents,
      ariaHidden: node.getAttribute('aria-hidden'),
      childCount: node.childElementCount
    }
  })
  assert.equal(rulerPaint.emptyBg, 'rgb(177, 201, 193)', 'empty ruler ticks must use neutral gray-green (--text-secondary), not mint')
  assert.ok(rulerPaint.emptyOpacity > 0 && rulerPaint.emptyOpacity <= 0.35, 'empty ruler ticks stay low luminance: ' + rulerPaint.emptyOpacity)
  assert.equal(rulerPaint.coveredBg, 'rgb(255, 171, 159)', 'covered ruler ticks use coral (--aurora-pink)')
  assert.equal(rulerPaint.coveredOpacity, 1)
  assert.equal(rulerPaint.pointerEvents, 'none')
  assert.equal(rulerPaint.ariaHidden, 'true')
  assert.equal(rulerPaint.childCount, 0)
  const Jimp = loadJimp()
  const shot = await Jimp.read(await ruler.screenshot())
  const row = shot.bitmap
  const cells = Array.from({ length: monthDays }, (_, day) => {
    const x = Math.floor((day + 0.5) * row.width / monthDays)
    const pixel = y => {
      const offset = (y * row.width + x) * 4
      return [row.data[offset], row.data[offset + 1], row.data[offset + 2]]
    }
    const bgSum = pixel(0).reduce((sum, channel) => sum + channel, 0)
    const coralRows = Array.from({ length: row.height }, (_, y) => pixel(y)).filter(([r, g]) => r > 160 && r > g).length
    const emptyRows = Array.from({ length: row.height }, (_, y) => pixel(y)).filter(([r, g, b]) => r <= 160 && (r + g + b) >= bgSum + 20).length
    return { day: day + 1, coralRows, emptyRows }
  })
  assert.deepEqual(cells.filter(cell => cell.coralRows > 0).map(cell => cell.day), expectedDays)
  const maxCoralHeight = Math.max(...cells.filter(cell => cell.coralRows > 0).map(cell => cell.coralRows))
  const uncoveredSample = cells.find(cell => !expectedDays.includes(cell.day))
  assert.ok(uncoveredSample && uncoveredSample.emptyRows > 0 && uncoveredSample.emptyRows < maxCoralHeight,
    `uncovered day must draw a shorter neutral tick than covered coral ticks: ${JSON.stringify({ uncoveredSample, maxCoralHeight })}`)
  assert.ok(row.width >= width * 0.87, 'month ruler does not span the reading column: ' + row.width)
}

async function replay(browser, width, height) {
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' })
  const app = createMiniProgram({ now: '2026-06-22T12:00:00+08:00', storage: { roomCode: 'ROOM01' } })
  try {
    const records = {
      periods: [{ _id: 'p1', startDate: '2026-06-01', endDate: '2026-06-05', flow: 'normal', symptoms: ['cramps', 'tired'], createdByMe: true },
        { _id: 'p2', startDate: '2026-05-04', endDate: '2026-05-08', flow: 'normal', symptoms: ['headache'], createdByMe: false }],
      memories: [{ _id: 'm1', date: '2026-06-20', note: '在江边等晚霞，月亮先出来了。', createdByMe: false },
        { _id: 'm2', date: '2026-06-03', note: '一起做了手擀面。', createdByMe: true }]
    }
    for (const [collection, data] of Object.entries(records)) {
      app.cloud.when({ name: 'dataOp', data: { collection } }).reply({ code: 0, data, roomStatus: 'paired' })
    }
    const tab = app.launch('/' + route)
    const style = compileProofCss(css, width)
    async function draw() {
      await app.settle()
      await page.setContent(buildProofDocument({
        resetCss: 'view{display:block}block{display:contents}[hidden]{display:none}',
        css: style,
        body: '<view class="page safe-top"><view class="content">' + markup
      }))
      const journal = readSource(route + '.wxml').match(/<wxs module="journal">([\s\S]*?)<\/wxs>/)[1]
      await page.addScriptTag({ content: `${evaluateWxmlExpression}\n${renderWxmlAttribute}\nconst module = {}; ${journal}\nwindow.journal = module.exports` })
      await page.evaluate(render, app.rendered(tab))
    }
    async function tapHeader(fraction, expected) {
      const hit = await page.locator('.period-year').first().evaluate((row, fraction) => {
        const { x, width } = row.getBoundingClientRect()
        const { y, height } = row.querySelector('[bindtap=togglePeriodYear]').getBoundingClientRect()
        const target = document.elementFromPoint(x + width * fraction, y + height / 2)?.closest('[bindtap]')
        return { handler: target?.getAttribute('bindtap'), key: target?.dataset.key }
      }, fraction)
      assert.equal(hit.handler, expected, `${width}px: header hit at ${fraction * 100}%`)
      await app.dispatch(tab, hit.handler, { currentTarget: { dataset: { key: hit.key } } })
      await draw()
    }
    for (const segment of ['period', 'memory']) {
      if (segment === 'memory') await app.dispatch(tab, 'selectSegment', { currentTarget: { dataset: { segment } } })
      await draw()
      const panel = page.locator('.record-segment:visible')
      await checkSegment(page.locator('.segment-control'), segment === 'memory' ? 'mint' : 'coral')
      const stats = await panel.locator('.cycle-item').evaluateAll(items => items.map(item => {
        const number = item.querySelector('.cycle-num')
        const label = item.querySelector('.cycle-label')
        return { label: label.textContent.trim(), value: number.textContent, bottom: number.getBoundingClientRect().bottom, top: label.getBoundingClientRect().top,
          ratio: parseFloat(getComputedStyle(number).fontSize) / parseFloat(getComputedStyle(label).fontSize) }
      }))
      assert.deepEqual(stats.map(item => item.value), segment === 'period' ? ['2', '28', '5'] : ['2', '2'])
      assert.deepEqual(stats.map(item => item.label), segment === 'period' ? ['总记录', '平均周期', '通常持续'] : ['总记录', '本年'])
      for (const item of stats) {
        assert.ok(item.bottom <= item.top && item.ratio >= 2, 'large figures precede their captions: ' + JSON.stringify(item))
      }
      if (segment === 'period') {
        const year = await panel.locator('[bindtap=togglePeriodYear]').boundingBox()
        const month = await panel.locator('[bindtap=togglePeriodMonth]').first().boundingBox()
        assert.ok(year.x + year.width <= month.x && Math.abs(year.y - month.y) < 1, 'year and month share one row with separate controls')
        await tapHeader(0.95, 'togglePeriodMonth')
        await tapHeader(0.1, 'togglePeriodYear')
        assert.equal(await panel.locator('[bindtap=togglePeriodYear]').getAttribute('aria-expanded'), 'false')
        await tapHeader(0.95, 'togglePeriodYear')
        assert.equal(await panel.locator('[bindtap=togglePeriodMonth]').first().getAttribute('aria-expanded'), 'false')
        await tapHeader(0.95, 'togglePeriodMonth')
        const rulers = await panel.locator('.period-ruler').all()
        assert.equal(rulers.length, 2)
        for (const [i, ruler] of rulers.entries()) {
          await checkRuler(ruler, { width, monthDays: i ? 31 : 30, expectedDays: i ? [4, 5, 6, 7, 8] : [1, 2, 3, 4, 5] })
        }
      }
      if (segment === 'memory') {
        assert.deepEqual(await panel.locator('.memory-date').allInnerTexts().then(rows => rows.map(text => text.trim().split(/\s+/)[0])), ['20', '03'])
        assert.equal((await panel.locator('.overview-heading .card-label').first().textContent()).trim(), '欢乐时光统计')
        const body = await panel.locator('.memory-info').first().boundingBox()
        assert.ok(body.x < width / 4 && body.width > width * 0.62, 'narrow date and wide info columns')
        assert.equal((await panel.locator('.memory-sequence').first().textContent()).trim(), '日期打点')
        assert.equal(await panel.locator('.month-excerpt, .memory-author, .memory-note, .memory-no-note').count(), 0)
        await checkTextContrast(panel.locator('.memory-sequence').first())
        await checkTextContrast(panel.locator('[bindtap=addMemory]'))
      }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      await page.screenshot({ path: path.join(root, '.scratch', 'record-lists', segment + '-' + width + '.png') })
    }
  } finally {
    app.teardown()
    await page.close()
  }
}

async function replayStatusesAndCrossYear(browser, width, height) {
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' })
  const app = createMiniProgram({ now: '2026-06-22T12:00:00+08:00', storage: { roomCode: 'ROOM01' } })
  try {
    const records = {
      periods: [
        { _id: 'p-live', startDate: '2026-06-19', status: 'ongoing', createdByMe: true },
        { _id: 'p-unknown', startDate: '2026-05-10', status: 'unknown-end', createdByMe: false },
        { _id: 'p-cross', startDate: '2025-12-29', endDate: '2026-01-02', createdByMe: true }
      ],
      memories: [
        { _id: 'm-a', date: '2026-06-12', note: '午后咖啡', createdByMe: true },
        { _id: 'm-b', date: '2026-06-12', note: '晚风散步', createdByMe: false }
      ]
    }
    for (const [collection, data] of Object.entries(records)) {
      app.cloud.when({ name: 'dataOp', data: { collection } }).reply({ code: 0, data, roomStatus: 'paired' })
    }
    const tab = app.launch('/' + route)
    const style = compileProofCss(css, width)
    await app.settle()
    await page.setContent(buildProofDocument({
      resetCss: 'view{display:block}block{display:contents}[hidden]{display:none}',
      css: style,
      body: '<view class="page safe-top"><view class="content">' + markup
    }))
    const journal = readSource(route + '.wxml').match(/<wxs module="journal">([\s\S]*?)<\/wxs>/)[1]
    await page.addScriptTag({ content: `${evaluateWxmlExpression}\n${renderWxmlAttribute}\nconst module = {}; ${journal}\nwindow.journal = module.exports` })
    await page.evaluate(render, app.rendered(tab))

    const panel = page.locator('.record-segment:visible')
    const years = await panel.locator('[bindtap=togglePeriodYear]').allInnerTexts()
    assert.deepEqual(years.map(text => text.trim()), ['2026年', '2025年'])
    const months = await panel.locator('[bindtap=togglePeriodMonth] .month-header-text').allInnerTexts()
    assert.deepEqual(months.map(text => text.trim()), ['6月', '2026年 5月', '12月'], 'cross-year period is grouped strictly under its start year-month')

    const readDurationStyle = locator => locator.evaluate(node => {
      const computed = getComputedStyle(node)
      return {
        text: node.textContent.trim(),
        color: computed.color,
        backgroundColor: computed.backgroundColor,
        padding: [computed.paddingTop, computed.paddingRight, computed.paddingBottom, computed.paddingLeft],
        borderRadius: computed.borderTopLeftRadius
      }
    })

    const ongoing = panel.locator('.item-duration.ongoing')
    const ongoingStyle = await readDurationStyle(ongoing)
    assert.equal(ongoingStyle.text, '进行中')
    assert.equal(ongoingStyle.color, 'rgb(10, 27, 27)', 'ongoing pill uses dark jade ink')
    assert.equal(ongoingStyle.backgroundColor, 'rgba(255, 171, 159, 0.92)', 'ongoing uses solid coral emphasis')
    assert.ok(parseFloat(ongoingStyle.padding[1]) > 0 && parseFloat(ongoingStyle.borderRadius) > 0, 'ongoing keeps pill geometry')
    await checkTextContrast(ongoing)

    const unknownEnd = panel.locator('.item-duration.unknown-end')
    const unknownStyle = await readDurationStyle(unknownEnd)
    assert.equal(unknownStyle.text, '结束日期不详')
    assert.equal(unknownStyle.color, 'rgb(177, 201, 193)', 'unknown-end uses plain neutral secondary text')
    assert.equal(unknownStyle.backgroundColor, 'rgba(0, 0, 0, 0)', 'unknown-end has no glass pill background')
    assert.deepEqual(unknownStyle.padding, ['0px', '0px', '0px', '0px'], 'unknown-end has no pill padding')
    assert.equal(unknownStyle.borderRadius, '0px', 'unknown-end has no pill border-radius')
    await checkTextContrast(unknownEnd)

    const knownEnd = panel.locator('.item-duration:not(.ongoing):not(.unknown-end)')
    const knownStyle = await readDurationStyle(knownEnd)
    assert.equal(knownStyle.text, '5\u00a0天')
    assert.equal(knownStyle.color, 'rgb(255, 171, 159)', 'known-end uses coral text')
    assert.equal(knownStyle.backgroundColor, 'rgba(0, 0, 0, 0)', 'known-end has no pill background')
    assert.deepEqual(knownStyle.padding, ['0px', '0px', '0px', '0px'])
    assert.equal(knownStyle.borderRadius, '0px')
    await checkTextContrast(knownEnd)

    const rulers = await panel.locator('.period-ruler').all()
    assert.equal(rulers.length, 3)
    await checkRuler(rulers[0], { width, monthDays: 30, expectedDays: [19, 20, 21, 22] })
    await checkRuler(rulers[1], { width, monthDays: 31, expectedDays: [10] })
    await checkRuler(rulers[2], { width, monthDays: 31, expectedDays: [29, 30, 31] })

    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await page.screenshot({ path: path.join(root, '.scratch', 'record-lists', 'period-states-' + width + '.png') })
  } finally {
    app.teardown()
    await page.close()
  }
}

async function main() {
  await withProofBrowser(async browser => {
    for (const [width, height] of [[390, 760], [320, 518], [375, 617], [430, 848]]) {
      await replay(browser, width, height)
      await replayStatusesAndCrossYear(browser, width, height)
    }
    console.log('PASS 12 record tab layouts')
  })
}
main().catch(error => { console.error(error); process.exitCode = 1 })
