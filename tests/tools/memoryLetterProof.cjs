// Offline layout replay. Native scrolling and keyboard motion still need WeChat.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { createMiniProgram } = require('../helpers/miniProgram')
const { readSource, readRaw } = require('../sourceFiles')
const { readBrandWxml, checkTextContrast } = require('./jadePageProof.cjs')
const { evaluateWxmlExpression, renderWxmlAttribute, wxmlOpeningTags } = require('../wxmlTemplate')
const { browsersPath, workspaceRequire } = require('./playwrightBrowsers.cjs')

const root = path.resolve(__dirname, '../..')
const out = path.join(root, '.scratch', 'memory-letter')
const route = 'pages/memory/edit/edit'
const css = (readSource('app.wxss') + readSource(route + '.wxss')).replace(/^page\s*\{/gm, 'body {')
const expanded = readBrandWxml(route + '.wxml')
const form = expanded.match(/<view class="page safe-top[\s\S]*?(?=<view [^>]*class="sheet-host )/)[0]
const calls = wxmlOpeningTags(readRaw(route + '.wxml') + readRaw('pages/shared/form-controls.wxml'))

function render(data) {
  const props = name => {
    const call = calls.find(node => node.attrs.is === name)
    return evaluateWxmlExpression(call.attrs.data.slice(1, -1), data)
  }
  // The navbar and date field have distinct template scopes.
  const [nav, content] = form.split('<view class="content"')
  const header = renderWxmlAttribute(nav, {
    pageHidden: false, ...data, ...props('sharedNavbar'), showPairMark: false, syncStatusMounted: false,
    syncStatusPhase: '', syncStatusText: '', refreshing: false
  })
  const wxs = readRaw('pages/shared/form-controls.wxml').match(/<wxs module="letter">([\s\S]*?)<\/wxs>/)[1]
  const module = { exports: {} }
  new Function('module', wxs)(module)
  const letter = renderWxmlAttribute(content, {
    authorLabel: '', actionsHidden: false, ...data, ...props('sharedDateField'), ...props('sharedRecordActions'),
    letter: module.exports
  })
  return header + '<view class="content"' + letter.replace(/<textarea\b[^>]*\/>/, tag => tag.slice(0, -2) + '></textarea>') + '</view>'
}

function measure({ keyboard, note, noteMinHeightPx, focused }) {
  function prune(parent) {
    let taken = false
    for (const node of Array.from(parent.children)) {
      const branch = ['wx:if', 'wx:elif', 'wx:else'].find(key => node.hasAttribute(key))
      if (branch) {
        if (branch === 'wx:if') taken = false
        if (taken || (branch !== 'wx:else' && ['', '0', 'false'].includes(node.getAttribute(branch)))) {
          node.remove()
          continue
        }
        taken = true
      }
      prune(node)
    }
  }
  prune(document.body)
  const el = selector => document.querySelector(selector)
  const bounds = selector => el(selector).getBoundingClientRect()
  const check = (ok, reason) => { if (!ok) throw Error(reason) }
  const input = el('textarea')
  if (input.getAttribute('disabled') === 'false') input.removeAttribute('disabled')
  input.value = input.getAttribute('value')
  check(input.value === note && input.hasAttribute('auto-height'), 'wrong note or fixed height')
  check(input.getAttribute('placeholder') === '记下想留住的小事…', 'wrong placeholder: ' + input.getAttribute('placeholder'))
  if (focused) {
    check(getComputedStyle(input).backgroundColor === 'rgba(10, 27, 27, 0.12)', 'focused well must use jade tint: ' + getComputedStyle(input).backgroundColor)
  }
  input.style.height = input.scrollHeight + 2 + 'px'
  scrollTo(0, 0)
  const counter = el('.note-count')
  check((counter?.textContent || '') === (note.length >= 350 ? note.length + ' / 500' : ''), 'wrong count')
  check(document.documentElement.scrollWidth <= innerWidth && input.scrollHeight <= input.clientHeight, 'clipped content')
  const date = bounds('.memory-date-letter')
  const title = el('.nav-title-text')
  check(title.textContent === '补记欢乐时光', 'wrong backfill title: ' + title.textContent)
  check(title.getClientRects().length === 1 && bounds('.nav-title-text').bottom <= bounds('.nav-bar').bottom, 'wrapped navbar title at ' + innerWidth)
  check(date.bottom < bounds('textarea').top, 'header overlaps note')
  for (const selector of ['.brand-ribbon', '.memory-date-value', '.memory-date-action']) {
    const rect = bounds(selector)
    const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
    check(rect.width && hit?.closest('[bindtap=openMemoryDatePicker]'), 'missed date: ' + selector + ' at y=' + rect.y)
  }
  const threads = el('.memory-letter-threads')
  check(threads.getAttribute('aria-hidden') === 'true', 'threads must stay aria-hidden')
  check(getComputedStyle(threads).pointerEvents === 'none', 'threads must not intercept pointer events')
  const footer = bounds('.memory-letter-threads')
  const body = bounds('textarea')
  if (!note) {
    check(body.height >= innerWidth * 280 / 750 - 1, 'writing well below its touch and reading floor')
    check(Math.abs(body.height - noteMinHeightPx) < 1, `layout supplied ${noteMinHeightPx}px, rendered ${body.height}px`)
  }
  check(footer.width >= innerWidth - 1 && footer.height > innerWidth * 0.2, 'letter needs a full-width ribbon below the note')
  check(date.height > innerWidth * 0.21 && bounds('.brand-ribbon').width > innerWidth * 0.2, 'letter needs a large pair mark')
  const dateCopy = el('.memory-date-copy').innerText
  check(dateCopy.includes('2026') && dateCopy.includes('周五') && dateCopy.includes('6 月 12 日'), 'year, month/day, or weekday missing from letter')
  check(footer.top > body.bottom && (!counter || (bounds('.note-count').top >= body.bottom && bounds('.note-count').bottom < footer.top)), 'writing over threads')
  const bar = bounds('.record-actions-fixed')
  check(Math.abs(innerHeight - keyboard - bar.bottom) < 1, 'save bar behind keyboard')
  if (keyboard) {
    check(getComputedStyle(el('.content')).getPropertyValue('--safe-bottom').trim() === '0px', 'keyboard avoidance double-counted safe-bottom')
    const space = Number(input.getAttribute('cursor-spacing'))
    check(space > bar.height && input.getAttribute('adjust-position') === 'true', 'caret clearance')
    scrollTo(0, body.bottom + space - bar.bottom)
    check(bounds('textarea').bottom < bar.top && bounds('textarea').bottom > bounds('.nav-bar').bottom, 'last line unreachable')
  } else if (counter || note.length >= 349) scrollTo(0, document.body.scrollHeight)
  if (!keyboard) {
    const end = bounds('.memory-letter-threads')
    check(end.bottom < bar.top && end.top > bounds('.nav-bar').bottom, 'footer behind save or header')
    check(bounds('textarea').bottom < bar.top, 'last line behind save bar after keyboard dismiss')
    const hitFooter = document.elementFromPoint(end.x + end.width / 2, end.y + end.height / 2)
    check(hitFooter !== threads, 'footer threads intercepted pointer hit')
  }
  const button = bounds('[bindtap=save]')
  check(document.elementFromPoint(innerWidth / 2, button.y + button.height / 2)?.closest('[bindtap=save]'), 'save unreachable')
  return { footer: Math.round(footer.top), gap: Math.round(footer.top - body.bottom), bar: Math.round(bar.height) }
}

async function replay(browser, width, height) {
  const safeBottom = width >= 390 ? 34 : 0
  const windowInfo = { windowWidth: width, windowHeight: height, screenWidth: width, screenHeight: height,
    safeArea: { top: 44, bottom: height - safeBottom } }
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' })
  const app = createMiniProgram({ now: '2026-06-22T12:00:00+08:00', windowInfo })
  try {
    // The shared platform fixture's capsule is positioned for 375px only.
    const capsule = app.wx.getMenuButtonBoundingClientRect()
    app.wx.getMenuButtonBoundingClientRect = () => ({ ...capsule, left: width - 10 - capsule.width, right: width - 10 })
    const editor = app.launch('/' + route + '?date=2026-06-12')
    const opacityMatch = /%3Cg opacity='([.\d]+)'%3E/.exec(css)
    assert.ok(opacityMatch, 'footer silk ribbon SVG declares group opacity')
    const ribbonOpacity = Number(opacityMatch[1])
    assert.ok(ribbonOpacity >= 0.3 && ribbonOpacity <= 0.4, `footer ribbon opacity ${ribbonOpacity} outside toned-down range 0.30-0.40`)
    const style = css.replace(/([\d.]+)rpx/g, (_, n) => n * width / 750 + 'px')
    const long = '傍晚的风吹过河岸。\n'.repeat(50)
    const results = {}
    for (const [name, note, keyboard = 0, blur = false] of [
      ['empty', ''], ['short', '我们沿着河堤散步。'],
      ['349', long.slice(0, 349)], ['350', long.slice(0, 350)], ['500', long],
      ['keyboard', long, 260], ['blurred', long, 0, true]
    ]) {
      if (keyboard) await app.dispatch(editor, 'onNoteFocus', { detail: { height: keyboard } })
      else if (blur) await app.dispatch(editor, 'onNoteBlur')
      await app.dispatch(editor, 'onNoteInput', { detail: { value: note } })
      await app.settle()
      const html = render(app.rendered(editor)).replace(/([\d.]+)rpx/g, (_, n) => n * width / 750 + 'px')
      await page.setContent('<!doctype html><style>body{margin:0}view{display:block}block{display:contents}textarea{font-family:inherit;resize:none}textarea::placeholder{color:var(--text-placeholder)}' + style + '</style>' + html)
      results[name] = await page.evaluate(measure, {
        keyboard, note, noteMinHeightPx: app.rendered(editor).noteMinHeightPx, focused: Boolean(keyboard)
      })
      if (!note) {
        const ratios = []
        for (const selector of ['.memory-date-year', '.memory-date-value', '.memory-date-action', '[bindtap=save]']) {
          ratios.push(await checkTextContrast(page.locator(selector)))
        }
        results.empty.minContrast = Math.min(...ratios)
        const { Jimp } = workspaceRequire(root)('jimp-modern')
        const { bitmap } = await Jimp.read(await page.locator('.memory-letter-threads').screenshot())
        // An empty middle leaves two disconnected strips instead of a woven footer.
        // At toned-down opacity (~.36 vs legacy .58), green > 35 (bg #0A1B1B G=27 + 8) tracks the same weave edges.
        const lit = []
        const lit40 = []
        let maxG = 0
        for (let y = 0; y < bitmap.height; y++) {
          const i = (y * bitmap.width + Math.floor(bitmap.width / 2)) * 4
          const g = bitmap.data[i + 1]
          if (g > maxG) maxG = g
          if (g > 35) lit.push(y)
          if (g > 40) lit40.push(y)
        }
        assert.ok(lit.length > bitmap.height * .32, `${width}px: middle of the weave only covers ${lit.length}/${bitmap.height}`)
        assert.ok(maxG >= 70 && maxG <= 92, `${width}px: toned-down ribbon peak green ${maxG} outside 70..92`)
        results.empty.weave = `${lit.length}/${bitmap.height} (${(100 * lit.length / bitmap.height).toFixed(1)}%, >40:${lit40.length}/${bitmap.height}, maxG=${maxG})`
      }
      await page.screenshot({ path: path.join(out, name + '-' + width + '.png'), clip: { x: 0, y: 0, width, height: height - keyboard } })
    }
    assert.equal(results.empty.footer, results.short.footer)
    assert.ok(results['349'].footer > results.short.footer && results['500'].footer > results['350'].footer)
    assert.ok(Math.abs((results['500'].bar - results.keyboard.bar) - safeBottom) <= 1, `${width}px: save bar safe-area shift mismatch`)
    assert.equal(results.blurred.bar, results['500'].bar, `${width}px: save bar did not restore after blur`)
    console.log(width, height, results)
  } finally {
    app.teardown()
    await page.close()
  }
}

async function main() {
  fs.mkdirSync(out, { recursive: true })
  process.env.PLAYWRIGHT_BROWSERS_PATH = browsersPath(root)
  const browser = await workspaceRequire(root)('playwright').chromium.launch({ headless: true })
  try {
    for (const [width, height] of [[320, 568], [375, 667], [390, 844], [430, 932]]) await replay(browser, width, height)
  } finally {
    await browser.close()
  }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
