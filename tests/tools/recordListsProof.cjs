// Synthetic Room, actual record tab bindings and styles. Native tab bar is outside the viewport.
const assert = require('node:assert/strict')
const path = require('node:path')
const { createMiniProgram } = require('../helpers/miniProgram')
const { readSource } = require('../sourceFiles')
const { checkSegment, checkTextContrast } = require('./jadePageProof.cjs')
const { evaluateWxmlExpression, renderWxmlAttribute } = require('../wxmlTemplate')
const { browsersPath, workspaceRequire } = require('./playwrightBrowsers.cjs')

const root = path.resolve(__dirname, '../..')
const route = 'pages/period/period'
const css = (readSource('app.wxss') + readSource(route + '.wxss')).replace(/^page\s*\{/gm, 'body {')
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
    const style = css.replace(/([\d.]+)rpx/g, (_, n) => n * width / 750 + 'px')
    async function draw() {
      await app.settle()
      await page.setContent('<!doctype html><style>body{margin:0}view{display:block}block{display:contents}[hidden]{display:none}' + style + '</style><view class="page safe-top"><view class="content">' + markup)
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
        return { value: number.textContent, bottom: number.getBoundingClientRect().bottom, top: label.getBoundingClientRect().top,
          ratio: parseFloat(getComputedStyle(number).fontSize) / parseFloat(getComputedStyle(label).fontSize) }
      }))
      assert.deepEqual(stats.map(item => item.value), segment === 'period' ? ['2', '28', '5'] : ['2', '2'])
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
          const { Jimp } = workspaceRequire(root)('jimp-modern')
          const shot = await Jimp.read(await ruler.screenshot())
          const row = shot.bitmap
          const cells = Array.from({ length: i ? 31 : 30 }, (_, day) => {
            const x = Math.floor((day + 0.5) * row.width / (i ? 31 : 30))
            const ink = y => row.data[(y * row.width + x) * 4]
            return Array.from({ length: row.height }, (_, y) => ink(y)).filter(r => r > 160).length
          })
          assert.deepEqual(cells.flatMap((h, day) => h ? [day + 1] : []), i ? [4, 5, 6, 7, 8] : [1, 2, 3, 4, 5])
          assert.ok(row.width >= width * 0.87, 'month ruler does not span the reading column: ' + row.width)
        }
      }
      if (segment === 'memory') {
        assert.deepEqual(await panel.locator('.memory-date').allInnerTexts().then(rows => rows.map(text => text.trim().split(/\s+/)[0])), ['20', '03'])
        const body = await panel.locator('.memory-note').first().boundingBox()
        assert.ok(body.x < width / 4 && body.width > width * 0.62, 'narrow date and wide journal columns')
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

async function main() {
  process.env.PLAYWRIGHT_BROWSERS_PATH = browsersPath(root)
  const browser = await workspaceRequire(root)('playwright').chromium.launch({ headless: true })
  try {
    for (const [width, height] of [[390, 760], [320, 518], [375, 617], [430, 848]]) await replay(browser, width, height)
    console.log('PASS 8 record tab layouts')
  } finally {
    await browser.close()
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
