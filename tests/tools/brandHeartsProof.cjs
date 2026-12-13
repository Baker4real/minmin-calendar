// Offline, DPR 1: the actual WXSS and expanded WXML, without a WeChat account.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { readSource } = require('../sourceFiles')
const { contrastRatio } = require('../contrast')
const { renderWxmlAttribute } = require('../wxmlTemplate')
const { createMiniProgram } = require('../helpers/miniProgram')
const { browsersPath, workspaceRequire } = require('./playwrightBrowsers.cjs')

const root = path.resolve(__dirname, '../..')
const out = path.join(root, '.scratch', 'brand-hearts')
const requireLocal = workspaceRequire(root)
const { Jimp } = requireLocal('jimp-modern')
const read = file => readSource(path.join(root, file), 'utf8')
const css = (read('app.wxss') + read('pages/bind/bind.wxss')).replace(/^page\s*\{/gm, 'body {')
const bind = read('pages/bind/bind.wxml').replace('/images/brand-ribbon.png', 'data:image/png;base64,' + fs.readFileSync(path.join(process.env.JADE_ASSET_ROOT || root, 'images/brand-ribbon.png')).toString('base64'))
const mark = bind.match(/<view [^>]*class="nav-pair-mark"[\s\S]*?<\/view>\s*<\/view>/)[0]
const badge = bind.slice(bind.indexOf('<view class="hero-icon"'), bind.indexOf('<text wx:if="{{openingCalendarHint}}"'))

async function pixels(page, selector, width) {
  const shot = await page.locator(selector).screenshot({ path: path.join(out, selector.slice(1) + '-' + width + '.png') })
  const image = await Jimp.read(shot)
  const colors = { coral: [], mint: [] }
  image.scan((x, y, i) => {
    const [r, g, b] = image.bitmap.data.subarray(i, i + 3)
    const ink = '#' + image.bitmap.data.subarray(i, i + 3).toString('hex')
    if (contrastRatio(ink, '#143A32') < 3) return
    if (r > g + 30 && r > b + 30) colors.coral.push([x, y])
    if (g > r + 30 && b > r + 20) colors.mint.push([x, y])
  })
  const { width: w, height: h } = image.bitmap
  console.log(width, selector, w, h, 'coral', colors.coral.length, 'mint', colors.mint.length)
  for (const [tone, points] of Object.entries(colors)) {
    assert.ok(points.length >= w * h * 0.025, selector + ' lacks ' + tone + ' ink at 3:1')
    const span = axis => Math.max(...points.map(p => p[axis])) - Math.min(...points.map(p => p[axis]))
    assert.ok(span(0) >= w * 0.32 && span(1) >= h * 0.32, tone + ' outline collapsed')
  }
  const mean = points => points.reduce((sum, p) => sum + p[0], 0) / points.length
  assert.ok(mean(colors.mint) - mean(colors.coral) > w * 0.15, selector + ' hearts merged')
}

// The Bind content has no loops or nested templates after source expansion.
// Only simulate conditional nodes here; native keyboard motion is a separate WeChat check.
async function checkLaunch(page, style, width) {
  const content = bind.match(/<view class="content"[\s\S]*?bindtap="unbind"[\s\S]*?<\/view>\s*<\/view>\s*<\/view>\s*<\/view>/)[0]
  const app = createMiniProgram({ windowInfo: { windowWidth: width }, reducedMotion: true })
  let initial
  try {
    app.cloud.when('getMyRoom').reply({ code: 0, room: null })
    const launch = app.launch('/pages/bind/bind')
    await app.settle()
    initial = app.rendered(launch)
  } finally {
    app.teardown()
  }
  const created = { bound: true, justCreated: true, roomCode: 'ABC123', roomStatus: 'waiting' }
  const states = {
    unbound: {}, create: { tab: 'create' }, created,
    paired: { bound: true, homeJumpFailed: true, roomCode: 'ABC123', roomStatus: 'paired' },
    restored: { ...created, restoredNotice: '已恢复原来的房间和 3 条记录' },
    failed: { checkFailed: true, errorMsg: '网络不太稳定，请重试' },
    join: { tab: 'join', joinCode: 'ABC123', codeFocused: true, errorMsg: '你已经不在这个房间里了，记录没有删除。重新加入或建房间后再继续' }
  }
  let initialTabs
  for (const [name, state] of Object.entries(states)) {
    const html = renderWxmlAttribute(content, { ...initial, ...state }).replaceAll('\\n', '\n')
      .replace(/([\d.]+)rpx/g, (_, n) => n * width / 750 + 'px')
    await page.setContent('<style>' + style + 'body{margin:0;--nav-bar-height:72px;--safe-bottom:24px} view{display:block} text{white-space:pre-line}</style>' +
      '<div class="page safe-top">' + html + '</div>')
    const result = await page.evaluate(name => {
      function prune(parent) {
        let taken = false
        for (const node of Array.from(parent.children)) {
          if (node.hasAttribute('wx:if')) taken = false
          const branch = ['wx:if', 'wx:elif', 'wx:else'].find(key => node.hasAttribute(key))
          if (branch) {
            const active = branch === 'wx:else' || !['', '0', 'false'].includes(node.getAttribute(branch))
            if (taken || !active) {
              node.remove()
              continue
            }
            taken = true
          }
          if (node.getAttribute('disabled') === 'false') node.removeAttribute('disabled')
          prune(node)
        }
      }
      prune(document.querySelector('.content'))
      const bounds = selector => document.querySelector(selector).getBoundingClientRect()
      if (document.documentElement.scrollWidth > innerWidth) throw Error(name + ': horizontal overflow')
      if (document.getAnimations().length) throw Error(name + ': reduced motion still running')
      const targets = [...document.querySelectorAll('[bindtap],button')].filter(node => !node.closest('[aria-hidden=true]'))
      for (const node of targets) {
        const rect = node.getBoundingClientRect()
        const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
        if (!node.contains(hit) || rect.bottom > innerHeight - 24) throw Error(name + ': unreachable ' + node.textContent)
      }
      if (name === 'unbound' && (targets.length !== 2 || bounds('[data-flow=join]').height || bounds('[data-flow=create]').height)) throw Error('unexpected initial actions')
      if (name !== 'join') return targets.length
      const space = Number(document.querySelector('input').getAttribute('cursor-spacing'))
      const input = bounds('.code-input')
      const button = bounds('[bindtap=joinRoom]')
      const error = bounds('.error-msg')
      const shift = Math.max(0, input.bottom + space - (innerHeight - 250))
      if (!(space > 0) || error.top - shift < 72 || button.bottom - shift > innerHeight - 250) {
        throw Error('keyboard model: error top ' + (error.top - shift) + ', submit bottom ' + (button.bottom - shift))
      }
      return { reserved: space, required: Math.ceil(button.bottom - input.bottom) }
    }, name)
    if (name === 'join') console.log(width, 'keyboard model', result)
    else assert.ok(result > 0, name + ' has no controls')
    if (name === 'unbound' || name === 'create') {
      const tabs = await page.locator('.tab-bar').boundingBox()
      assert.ok(tabs)
      if (name === 'unbound') initialTabs = tabs
      else assert.deepEqual(tabs, initialTabs, 'the choice track must not jump on selection')
    }
    await page.screenshot({ path: path.join(out, name + '-' + width + '.png') })
  }
}

async function main() {
  fs.mkdirSync(out, { recursive: true })
  process.env.PLAYWRIGHT_BROWSERS_PATH = browsersPath(root)
  const browser = await requireLocal('playwright').chromium.launch({ headless: true })
  try {
    for (const [width, height] of [[320, 568], [375, 667], [390, 844], [430, 932]]) {
      const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' })
      const style = css.replace(/(-?[\d.]+)rpx/g, (_, n) => n * width / 750 + 'px')
      await page.setContent('<style>' + style + 'body{margin:0;background:#143A32} view{display:block}</style>' +
        mark + '<view class="hero hero-bloom">' + badge + '</view>')
      assert.equal(await page.evaluate(() => document.getAnimations().length), 0)
      const hero = await page.locator('.hero-icon').boundingBox()
      assert.ok(hero.width >= width * 0.96 && hero.height > width * 0.7, 'launch emblem should fill the page width')
      await pixels(page, '.hero-icon', width)
      await pixels(page, '.nav-pair-mark', width)
      await page.emulateMedia({ reducedMotion: 'no-preference' })
      const names = await page.evaluate(() => document.getAnimations().map(a => a.animationName).sort())
      assert.deepEqual(names, ['heroBloom', 'heroBloom', 'heroIn'])
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await checkLaunch(page, style, width)
      await page.close()
    }
  } finally {
    await browser.close()
  }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
