// Offline layout and hit testing only. Native scroll-view gestures and assistive technology need WeChat.
const assert = require('node:assert/strict')
const path = require('node:path')
const { createMiniProgram } = require('../helpers/miniProgram')
const { readSource } = require('../sourceFiles')
const { browsersPath, workspaceRequire } = require('./playwrightBrowsers.cjs')

const root = path.resolve(__dirname, '../..')
const read = file => readSource(path.join(root, file), 'utf8')
const css = (read('app.wxss') + '\n' + read('pages/settings/settings.wxss')).replace(/^page\s*\{/gm, 'body {')

async function fixture() {
  const app = createMiniProgram()
  try {
    app.cloud.when('getMyRoom').reply({ code: 0, room: { roomCode: 'ROOM01', status: 'waiting' } })
    const page = app.launch('/pages/settings/settings')
    await app.settle()
    await app.dispatch(page, 'openHelp')
    await app.settle()
    const { helpTopics, helpPhase } = app.rendered(page)
    assert.equal(helpPhase, 'open')
    const source = read('pages/settings/settings.wxml')
    const host = source.match(/<view wx:if="\{\{helpMounted\}\}"[\s\S]*?<\/scroll-view>\s*<\/view>\s*<\/view>\s*<\/view>/)
    assert.ok(host, 'expanded help sheet')
    const topics = helpTopics.map(topic => '<div class="help-topic"><span class="help-topic-title">' + topic.title + '</span>' +
      topic.paragraphs.map(text => '<span class="help-copy">' + text + '</span>').join('') + '</div>').join('')
    return host[0].replace(/(<scroll-view\b[^>]*>)[\s\S]*?<\/scroll-view>/, (_, tag) => tag + topics + '</scroll-view>')
      .replace(/<text wx:if=""[^>]*><\/text>/g, '')
      .replaceAll('{{helpPhase}}', helpPhase).replace(/<(\/?)(?:view|scroll-view)\b/g, (_, end) => '<' + end + 'div')
  } finally {
    app.teardown()
  }
}

async function check(page, html, width, blur) {
  const style = css.replace(/(-?[\d.]+)rpx/g, (_, n) => n * width / 750 + 'px')
  const simulated = blur ? style : style.replace(/@supports [^{]*backdrop-filter[^{]*\{/g, '@supports (unknown-effect: unsupported) {')
  await page.setContent('<style>' + simulated + 'body{margin:0; --safe-bottom:24px} #entry{position:fixed;inset:0}</style>' +
    '<div class="page page-obscured"><div class="content"><div id="entry">使用说明</div></div>' + html + '</div>')
  const layout = await page.evaluate(async () => {
    await document.fonts.ready
    await new Promise(requestAnimationFrame)
    const body = document.querySelector('.sheet-body')
    const chrome = document.querySelector('.sheet-drag-zone')
    const last = body.querySelector('.help-topic:last-child .help-copy:last-child')
    const bodyText = body.textContent || ''
    if (!bodyText.includes('补记过去的日子分两步') || !bodyText.includes('始终记录今天')) {
      throw Error('missing two-step backfill or today quick-add help copy')
    }
    const top = chrome.getBoundingClientRect().top
    const end = last.getBoundingClientRect().bottom
    body.scrollTop = body.scrollHeight
    await new Promise(requestAnimationFrame)
    if (body.scrollTop <= 0 || last.getBoundingClientRect().bottom >= end) throw Error('article did not scroll')
    if (last.getBoundingClientRect().bottom > body.getBoundingClientRect().bottom + 1) throw Error('last paragraph clipped')
    if (chrome.getBoundingClientRect().top !== top || top < 0 || body.scrollWidth > body.clientWidth) throw Error('chrome drift or overflow')
    const mask = document.querySelector('.day-sheet-mask')
    const close = document.querySelector('.sheet-close')
    window.hits = []
    document.addEventListener('click', event => {
      const control = event.target.closest('[bindtap], #entry')
      window.hits.push(control ? control.getAttribute('bindtap') || control.id : 'shield')
    })
    const rect = close.getBoundingClientRect()
    return { scroll: body.scrollTop, blur: getComputedStyle(mask).backdropFilter, close: [rect.x + rect.width / 2, rect.y + rect.height / 2] }
  })
  assert.equal(layout.blur, blur ? 'blur(8px)' : 'none')
  await page.screenshot({ path: path.join(root, '.scratch', 'sheet-help', width + '-' + blur + '.png') })
  assert.equal(await page.locator('.sheet-body').evaluate(node => node.scrollTop), layout.scroll)
  await page.touchscreen.tap(width / 2, 30)
  await page.touchscreen.tap(...layout.close)
  assert.deepEqual(await page.evaluate(() => window.hits), ['closeHelp', 'closeHelp'])
  await page.evaluate(() => document.querySelectorAll('.sheet-open').forEach(node => node.classList.replace('sheet-open', 'sheet-leaving')))
  await page.touchscreen.tap(width / 2, 30)
  assert.equal(await page.evaluate(() => window.hits.at(-1)), 'shield', 'exit cannot deliver a tap to settings')
  await page.evaluate(() => {
    document.querySelector('.sheet-host').remove()
    document.querySelector('.page').classList.remove('page-obscured')
  })
  await page.touchscreen.tap(width / 2, 30)
  assert.equal(await page.evaluate(() => window.hits.at(-1)), 'entry')
  console.log({ width, blur, scroll: layout.scroll, hits: await page.evaluate(() => window.hits) })
}

async function main() {
  const html = await fixture()
  process.env.PLAYWRIGHT_BROWSERS_PATH = browsersPath(root)
  const browser = await workspaceRequire(root)('playwright').chromium.launch({ headless: true })
  try {
    for (const width of [320, 375, 390, 430]) {
      const page = await browser.newPage({ viewport: { width, height: 568 }, hasTouch: true, reducedMotion: 'reduce' })
      for (const blur of [false, true]) await check(page, html, width, blur)
      await page.close()
    }
  } finally {
    await browser.close()
  }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
