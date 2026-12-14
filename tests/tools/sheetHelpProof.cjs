// Offline layout and hit testing only. Native scroll-view gestures and assistive technology need WeChat.
const assert = require('node:assert/strict')
const path = require('node:path')
const { createMiniProgram } = require('../helpers/miniProgram')
const { readSource } = require('../sourceFiles')
const { renderWxmlAttribute } = require('../wxmlTemplate')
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

async function longConfirmationFixture() {
  const source = read('pages/settings/settings.wxml')
  const host = source.match(/<view wx:if="\{\{confirmationMounted\}\}"[\s\S]*?<\/scroll-view>\s*<\/view>\s*<\/view>\s*<\/view>/)
  assert.ok(host, 'expanded confirmation sheet')
  const data = {
    exportConfirmation: false,
    confirmationMounted: true,
    confirmationPhase: 'open',
    confirmationName: '删除欢乐时光确认',
    confirmationTitle: '删除这条欢乐时光？',
    confirmationDateText: '2026年6月12日',
    confirmationHasDanger: true,
    confirmationDragClear: '',
    confirmationContent: [
      'https://example.com/minmin-calendar/very-long-unbroken-token-for-320px-narrow-screen-check',
      '这是一段用于验证窄屏和长内容下标题、把手、关闭键固定且正文可独立滚动到底部的确认说明文字。'.repeat(6),
      '这条是 TA 记的；删除后，你和 TA 都将看不到这条记录'
    ].join(' '),
    confirmationActions: [
      { id: 'confirm', text: '删除', kind: 'danger' },
      { id: 'cancel', text: '取消', kind: 'secondary' }
    ]
  }
  const sheet = host[0].replace(/<block wx:for="\{\{confirmationActions\}\}"[^>]*>([\s\S]*?)<\/block>/, (_, options) => {
    const buttons = options.match(/<view .*?<\/view>/g)
    return data.confirmationActions.map(item =>
      renderWxmlAttribute(buttons[item.kind === 'danger' ? 0 : item.kind === 'primary' ? 1 : 2], { item })
    ).join('')
  })
  return renderWxmlAttribute(sheet, { ...data, sheetDrag: {}, sheetPhase: data.confirmationPhase, sheetCovered: false })
    .replace(/<(\/?)(?:view|scroll-view)\b/g, (_, end) => '<' + end + 'div')
    .replace(/<(\/?)text\b/g, (_, end) => '<' + end + 'span')
}

async function checkLongConfirmation(page, html, width) {
  const style = css.replace(/(-?[\d.]+)rpx/g, (_, n) => n * width / 750 + 'px')
  await page.setContent('<style>' + style + 'body{margin:0; --safe-bottom:24px} #entry{position:fixed;inset:0}</style>' +
    '<div class="page page-obscured"><div class="content" aria-hidden="true"><div id="entry">删除此记录</div></div>' + html + '</div>')
  const layout = await page.evaluate(async () => {
    await document.fonts.ready
    await new Promise(requestAnimationFrame)
    const body = document.querySelector('.sheet-body')
    const chrome = document.querySelector('.sheet-drag-zone')
    const actions = body.querySelector('.confirmation-actions')
    const buttons = [...body.querySelectorAll('.confirmation-action')]
    const last = buttons.at(-1)
    if (!actions.classList.contains('confirmation-danger-actions')) throw Error('missing danger actions class')
    if (body.querySelectorAll('.btn-danger').length !== 1) throw Error('expected exactly one danger action')
    if (buttons.map(node => node.textContent).join(',') !== '删除,取消') throw Error('unexpected button order')
    const top = chrome.getBoundingClientRect().top
    const end = last.getBoundingClientRect().bottom
    body.scrollTop = body.scrollHeight
    await new Promise(requestAnimationFrame)
    if (body.scrollTop <= 0 || last.getBoundingClientRect().bottom >= end) throw Error('long confirmation body did not scroll')
    if (last.getBoundingClientRect().bottom > body.getBoundingClientRect().bottom + 1) throw Error('cancel button clipped after scrolling to bottom')
    if (chrome.getBoundingClientRect().top !== top || top < 0) throw Error('confirmation chrome drifted while scrolling')
    if (body.scrollWidth > body.clientWidth) throw Error(`confirmation copy overflowed horizontally: ${body.scrollWidth} > ${body.clientWidth}`)
    const close = document.querySelector('.sheet-close')
    window.hits = []
    document.addEventListener('click', event => {
      const control = event.target.closest('[bindtap], #entry')
      window.hits.push(control ? control.getAttribute('bindtap') || control.id : 'shield')
    })
    const rect = close.getBoundingClientRect()
    return { scroll: body.scrollTop, close: [rect.x + rect.width / 2, rect.y + rect.height / 2] }
  })
  await page.screenshot({ path: path.join(root, '.scratch', 'sheet-help', width + '-long-danger-confirm.png') })
  await page.touchscreen.tap(width / 2, 20)
  await page.touchscreen.tap(...layout.close)
  assert.deepEqual(await page.evaluate(() => window.hits), ['onConfirmationMask', 'onConfirmationClose'])
  await page.evaluate(() => document.querySelectorAll('.sheet-open').forEach(node => node.classList.replace('sheet-open', 'sheet-leaving')))
  await page.touchscreen.tap(width / 2, 20)
  assert.equal(await page.evaluate(() => window.hits.at(-1)), 'shield', 'leaving confirmation cannot leak taps to background')
  await page.evaluate(() => {
    document.querySelector('.sheet-host').remove()
    document.querySelector('.page').classList.remove('page-obscured')
  })
  await page.touchscreen.tap(width / 2, 20)
  assert.equal(await page.evaluate(() => window.hits.at(-1)), 'entry', 'background tap restores after confirmation unmounts')
  console.log({ width, scenario: 'long-danger-confirm', scroll: layout.scroll, hits: await page.evaluate(() => window.hits) })
}

async function main() {
  const html = await fixture()
  const confirmHtml = await longConfirmationFixture()
  process.env.PLAYWRIGHT_BROWSERS_PATH = browsersPath(root)
  const browser = await workspaceRequire(root)('playwright').chromium.launch({ headless: true })
  try {
    for (const width of [320, 375, 390, 430]) {
      const page = await browser.newPage({ viewport: { width, height: 568 }, hasTouch: true, reducedMotion: 'reduce' })
      for (const blur of [false, true]) await check(page, html, width, blur)
      await checkLongConfirmation(page, confirmHtml, width)
      await page.close()
    }
  } finally {
    await browser.close()
  }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
