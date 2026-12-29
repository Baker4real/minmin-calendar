// Offline layout only. Real WeChat scroll-view gestures and screen readers are separate checks.
const assert = require('node:assert/strict')
const path = require('node:path')
const { createMiniProgram } = require('../helpers/miniProgram')
const { readSource } = require('../sourceFiles')
const { evaluateWxmlExpression, renderWxmlAttribute, wxmlElementTree } = require('../wxmlTemplate')
const { buildProofDocument, compileProofCss, loadProofWxss, withProofBrowser } = require('./jadePageProof.cjs')

const root = path.resolve(__dirname, '../..')
const read = file => readSource(path.join(root, file), 'utf8')
const source = read('pages/index/index.wxml')
const baseWxss = loadProofWxss(['app.wxss', 'pages/index/index.wxss'])
const nbsp = '\u00a0'

function markup(data) {
  const sheet = /<view wx:if="\{\{infoSheetMounted\}\}"[\s\S]*?<\/scroll-view>\s*<\/view>\s*<\/view>\s*<\/view>/.exec(source)
  assert.ok(sheet, 'expanded information sheet')
  const [tree] = wxmlElementTree(sheet[0].replace(/>([^<>"\n]+)<\/(view|text|button)>/g, ' data-copy="$1"></$2>'))
  const escape = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
  function render(node, scope, listed = false) {
    const { tag, attrs, children } = node
    const value = expression => evaluateWxmlExpression(expression.slice(2, -2), scope)
    if (attrs['wx:for'] && !listed) return value(attrs['wx:for']).map((item, index) => render(node, { ...scope, item, index }, true)).join('')
    const condition = attrs['wx:if'] || attrs['wx:elif']
    if (condition && !value(condition)) return ''
    if (tag === 'scroll-view') assert.equal(value(attrs['scroll-y']), true)
    const element = tag === 'text' ? 'span' : ['button', 'canvas'].includes(tag) ? tag : 'div'
    const attr = name => escape(renderWxmlAttribute(attrs[name] || '', scope))
    const bindings = Object.keys(attrs).filter(name => /^(class|id|style|scroll-into-view|bindtap|aria-.*|data-(?!copy).*)$/.test(name))
      .map(name => `${name === 'aria-role' ? 'role' : name}="${attr(name)}"`).join(' ') +
      (attr('disabled') === 'true' ? ' disabled' : '')
    return `<${element} ${bindings}>${attr('data-copy')}${children.map(child => render(child, scope)).join('')}</${element}>`
  }
  return render(tree, { ...data, sheetPhase: data.infoSheetPhase, sheetCovered: false })
}

async function fixture() {
  const app = createMiniProgram({ now: '2026-06-22T12:00:00', storage: { roomCode: 'ROOM01' } })
  const memories = [
    ...Array.from({ length: 12 }, (_, index) => ({
      _id: `m-12-${index + 1}`,
      date: '2026-06-12',
      note: '不应出现的历史正文'
    })),
    { _id: 'm-20', date: '2026-06-20', note: '也不应出现' }
  ]
  try {
    for (const [collection, data] of [
      ['periods', [{ _id: 'cross', startDate: '2026-05-30', endDate: '2026-06-03' }]],
      ['memories', memories]
    ]) {
      app.cloud.when({ name: 'dataOp', data: { action: 'list', collection } }).reply({ code: 0, data, roomStatus: 'paired' })
    }
    const home = app.launch('/pages/index/index')
    await app.settle()
    const before = app.rendered(home)
    assert.equal(markup(before), '')
    assert.equal(before.pageObscured, false)
    const entry = /<view\b[^>]+class="month-summary"[^>]+>/s.exec(source)?.[0]
    const { attrs } = wxmlElementTree(entry || '')[0] || {}
    assert.ok(attrs?.bindtap, 'recap must be reachable from the month summary')
    const dataset = Object.fromEntries(Object.entries(attrs).filter(([key]) => key.startsWith('data-'))
      .map(([key, expression]) => [key.slice(5), renderWxmlAttribute(expression, before)]))
    app.dispatch(home, attrs.bindtap, { currentTarget: { dataset } })
    await app.settle()
    const after = app.rendered(home)
    assert.equal(after.infoSheetPhase, 'open')
    assert.equal(after.pageObscured, true)
    assert.equal(app.tabBar.visible, false)
    const pageMeta = wxmlElementTree(source).find(node => node.tag === 'page-meta')
    return { content: markup(after), lock: renderWxmlAttribute(pageMeta.attrs['page-style'], after), memoryCount: memories.length }
  } finally {
    app.teardown()
  }
}

async function main() {
  const { content, lock, memoryCount } = await fixture()
  await withProofBrowser(async browser => {
    for (const width of [320, 375, 390, 430]) {
      const page = await browser.newPage({ viewport: { width, height: 568 }, reducedMotion: 'reduce' })
      const style = compileProofCss(baseWxss, width)
      await page.setContent(buildProofDocument({
        css: style,
        overrideCss: `${lock ? `body{${lock}} ` : ''}#background{height:1500px}`,
        body: `<div class="page page-obscured recap-open" style="--safe-bottom:24px"><div id="background"></div>${content}</div>`
      }))
      await page.evaluate(() => document.fonts.ready)
      const body = page.locator('.sheet-body')
      const memoryTexts = await page.locator('.recap-highlight-memory .recap-highlight').allTextContents()
      assert.equal(memoryTexts.length, memoryCount)
      assert.equal(memoryTexts[0], `第 1${nbsp}次`)
      assert.equal(memoryTexts[11], `第 12${nbsp}次`)
      assert.equal(memoryTexts[12], '日期打点')
      assert.equal(memoryTexts.some(text => /历史正文|也不应出现|未写正文/.test(text)), false)
      const lastMemory = page.locator('.recap-highlight-memory').last()
      const copyScope = page.locator('.recap-copy-scope')
      const copy = page.locator('.copy-recap')
      assert.equal(await copyScope.textContent(), '含经期明细和欢乐时光打点')
      assert.equal(await copy.textContent(), '复制整月小结')
      assert.equal(await copy.getAttribute('aria-label'), '复制整月小结，含经期明细和欢乐时光打点')
      const head = page.locator('.sheet-drag-zone')
      const before = await head.boundingBox()
      const { x, y, width: w, height: h } = await body.boundingBox()
      const details = page.locator('.vinyl-details')
      const bounds = await details.boundingBox()
      const { scrollHeight, clientHeight } = await details.evaluate(el => ({ scrollHeight: el.scrollHeight, clientHeight: el.clientHeight }))
      assert.ok(scrollHeight > clientHeight, `${width}px: multi-entry recap list requires independent scrolling`)
      await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + 12)
      await page.mouse.wheel(0, 2000)
      await page.waitForFunction(() => document.querySelector('.vinyl-details').scrollTop > 0)
      const distance = await details.evaluate(el => el.scrollTop)
      assert.equal(await body.evaluate(el => el.scrollTop), 0, 'scrolling the recap rows must not move the summary')
      const end = await lastMemory.boundingBox()
      assert.ok(end.y + end.height <= bounds.y + bounds.height + 1, `${width}px: the last row fits the inner scroller`)
      if ((await copy.boundingBox()).y + (await copy.boundingBox()).height > y + h + 1) {
        await page.mouse.move(x + w / 2, y + 10)
        await page.mouse.wheel(0, 2000)
        await page.waitForFunction(() => document.querySelector('.sheet-body').scrollTop > 0)
      }
      assert.deepEqual(await head.boundingBox(), before, `${width}px: title and close must stay put`)
      const { scrollTop, scrollWidth, clientWidth } = await body.evaluate(el => ({
        scrollTop: el.scrollTop, scrollWidth: el.scrollWidth, clientWidth: el.clientWidth
      }))
      assert.equal(scrollWidth, clientWidth, `${width}px: recap list wraps without horizontal clipping`)
      const lastRowBox = await lastMemory.boundingBox()
      assert.ok(lastRowBox.y + lastRowBox.height <= y + h + 1, `${width}px: the final row fits inside the scroller`)
      const scopeBox = await copyScope.boundingBox()
      const action = await copy.boundingBox()
      assert.ok(scopeBox.y >= y && scopeBox.y + scopeBox.height <= action.y + 1, `${width}px: copy scope sits above the copy button inside the scroller`)
      assert.ok(action.y >= y && action.y + action.height <= y + h + 1, `${width}px: scrolling revealed the whole copy button`)
      assert.equal(await copy.evaluate(el => {
        const { x, y, width, height } = el.getBoundingClientRect()
        return el.contains(document.elementFromPoint(x + width / 2, y + height / 2))
      }), true, `${width}px: the copy button receives the hit without needing extra scrolling`)
      assert.equal(await page.evaluate(() => window.scrollY), 0, `${width}px: the background does not scroll`)
      console.log(`${width}px: details scrolled ${distance}px; sheet body ${scrollTop}px; multi-entry rows and copy reachable; title and background fixed`)
      await page.close()
    }
  })
}

module.exports = { markup }

if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1 })
