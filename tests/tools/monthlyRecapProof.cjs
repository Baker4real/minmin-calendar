// Offline layout only. Real WeChat scroll-view gestures and screen readers are separate checks.
const assert = require('node:assert/strict')
const path = require('node:path')
const { createMiniProgram } = require('../helpers/miniProgram')
const { readSource } = require('../sourceFiles')
const { evaluateWxmlExpression, renderWxmlAttribute, wxmlElementTree } = require('../wxmlTemplate')
const { browsersPath, workspaceRequire } = require('./playwrightBrowsers.cjs')

const root = path.resolve(__dirname, '../..')
const read = file => readSource(path.join(root, file), 'utf8')
const source = read('pages/index/index.wxml')
const css = read('app.wxss') + '\n' + read('pages/index/index.wxss')
const lastLine = '行末的踏青故事'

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
  const longNote = '无断点的短句'.repeat(58) + '\n' + '两人一起走到安静的河堤。'.repeat(11) + '\n' + lastLine
  try {
    for (const [collection, data] of [
      ['periods', [{ _id: 'cross', startDate: '2026-05-30', endDate: '2026-06-03' }]],
      ['memories', [{ _id: 'long-note', date: '2026-06-12', note: longNote }]]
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
    return { content: markup(after), lock: renderWxmlAttribute(pageMeta.attrs['page-style'], after), longNote }
  } finally {
    app.teardown()
  }
}

async function main() {
  const { content, lock, longNote } = await fixture()
  process.env.PLAYWRIGHT_BROWSERS_PATH = browsersPath(root)
  const browser = await workspaceRequire(root)('playwright').chromium.launch({ headless: true })
  try {
    for (const width of [320, 375, 390, 430]) {
      const page = await browser.newPage({ viewport: { width, height: 568 }, reducedMotion: 'reduce' })
      const style = css.replace(/^page\s*\{/gm, 'body{').replace(/(-?[\d.]+)rpx/g, (_, n) => Number(n) * width / 750 + 'px')
      await page.setContent(`<style>${style}body{margin:0;${lock}} #background{height:1500px}</style>` +
        `<div class="page page-obscured recap-open" style="--safe-bottom:24px"><div id="background"></div>${content}</div>`)
      await page.evaluate(() => document.fonts.ready)
      const body = page.locator('.sheet-body')
      const note = page.locator('.recap-highlight-memory .recap-highlight')
      assert.equal(await note.textContent(), longNote)
      const copyScope = page.locator('.recap-copy-scope')
      const copy = page.locator('.copy-recap')
      assert.equal(await copyScope.textContent(), '含经期明细和欢乐时光正文')
      assert.equal(await copy.textContent(), '复制整月小结')
      assert.equal(await copy.getAttribute('aria-label'), '复制整月小结，含经期明细和欢乐时光正文')
      const head = page.locator('.sheet-drag-zone')
      const before = await head.boundingBox()
      const { x, y, width: w, height: h } = await body.boundingBox()
      const details = page.locator('.vinyl-details')
      const bounds = await details.boundingBox()
      assert.ok(bounds.height < (await note.boundingBox()).height, `${width}px: long text requires independent scrolling`)
      await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + 12)
      await page.mouse.wheel(0, 2000)
      await page.waitForFunction(() => document.querySelector('.vinyl-details').scrollTop > 0)
      const distance = await details.evaluate(el => el.scrollTop)
      assert.equal(await body.evaluate(el => el.scrollTop), 0, 'reading the note must not move the summary')
      const end = await note.boundingBox()
      assert.ok(end.y + end.height <= bounds.y + bounds.height + 1, `${width}px: the last line fits the inner scroller`)
      if ((await copy.boundingBox()).y + (await copy.boundingBox()).height > y + h + 1) {
        await page.mouse.move(x + w / 2, y + 10)
        await page.mouse.wheel(0, 2000)
        await page.waitForFunction(() => document.querySelector('.sheet-body').scrollTop > 0)
      }
      assert.deepEqual(await head.boundingBox(), before, `${width}px: title and close must stay put`)
      const { scrollTop, scrollWidth, clientWidth } = await body.evaluate(el => ({
        scrollTop: el.scrollTop, scrollWidth: el.scrollWidth, clientWidth: el.clientWidth
      }))
      assert.equal(scrollWidth, clientWidth, `${width}px: long text wraps without horizontal clipping`)
      const noteBox = await note.boundingBox()
      assert.ok(noteBox.y + noteBox.height <= y + h + 1, `${width}px: the final line fits inside the scroller`)
      const scopeBox = await copyScope.boundingBox()
      const action = await copy.boundingBox()
      assert.ok(scopeBox.y >= y && scopeBox.y + scopeBox.height <= action.y + 1, `${width}px: copy scope sits above the copy button inside the scroller`)
      assert.ok(action.y >= y && action.y + action.height <= y + h + 1, `${width}px: scrolling revealed the whole copy button`)
      assert.equal(await copy.evaluate(el => {
        const { x, y, width, height } = el.getBoundingClientRect()
        return el.contains(document.elementFromPoint(x + width / 2, y + height / 2))
      }), true, `${width}px: the copy button receives the hit without needing extra scrolling`)
      assert.equal(await page.evaluate(() => window.scrollY), 0, `${width}px: the background does not scroll`)
      console.log(`${width}px: details scrolled ${distance}px; sheet body ${scrollTop}px; long note and copy reachable; title and background fixed`)
      await page.close()
    }
  } finally {
    await browser.close()
  }
}

module.exports = { markup }

if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1 })
