// Offline, DPR 1: the actual WXSS and expanded WXML, without a WeChat account.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { readSource } = require('../sourceFiles')
const { readBrandWxml, checkSegment, checkTextContrast } = require('./jadePageProof.cjs')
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
const bind = readBrandWxml('pages/bind/bind.wxml')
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
async function checkLaunch(page, style, width, height) {
  const content = bind.match(/<view class="content"[\s\S]*?bindtap="unbind"[\s\S]*?<\/view>\s*<\/view>\s*<\/view>\s*<\/view>/)[0]
  const app = createMiniProgram({ windowInfo: { windowWidth: width }, reducedMotion: true })
  let initial, create, createError, join, keyboard, filled, retry, corrected, backToCreate
  try {
    app.cloud.when('getMyRoom').reply({ code: 0, room: null })
    const launch = app.launch('/pages/bind/bind')
    await app.settle()
    initial = app.rendered(launch)
    async function select(tab) {
      await app.dispatch(launch, 'switchTab', { currentTarget: { dataset: { tab } } })
      await app.settle()
      return app.rendered(launch)
    }
    create = await select('create')
    app.cloud.when('createRoom').reply({ code: -1, msg: '创建失败，请重试' })
    await app.dispatch(launch, 'createRoom')
    await app.settle()
    createError = app.rendered(launch)
    assert.equal(createError.errorMsg, '创建失败，请重试')
    assert.equal(createError.tab, 'create')
    join = await select('join')
    await app.dispatch(launch, 'onCodeFocus', { detail: { height: 250 } })
    await app.dispatch(launch, 'onCodeInput', { detail: { value: 'ABC123' } })
    await app.settle()
    keyboard = app.rendered(launch)
    await app.dispatch(launch, 'onCodeBlur')
    await app.settle()
    filled = app.rendered(launch)
    app.cloud.when('joinRoom').reply({ code: -1, msg: '房间不存在，请检查房间码' })
    await app.dispatch(launch, 'joinRoom')
    await app.dispatch(launch, 'onCodeFocus', { detail: { height: 250 } })
    await app.settle()
    retry = app.rendered(launch)
    assert.equal(retry.errorMsg, '房间不存在，请检查房间码')
    assert.equal(retry.joinCode, 'ABC123')
    await app.dispatch(launch, 'onCodeInput', { detail: { value: 'ABC12' } })
    await app.settle()
    corrected = app.rendered(launch)
    assert.equal(corrected.errorMsg, '')
    assert.equal(corrected.joinCode, 'ABC12')
    for (const state of [retry, corrected]) {
      assert.equal(state.keyboardHeight, 250)
      assert.equal(state.codeFocused, true)
    }
    backToCreate = await select('create')
  } finally {
    app.teardown()
  }
  const created = { bound: true, justCreated: true, roomCode: 'ABC123', roomStatus: 'waiting' }
  const states = {
    unbound: {}, create, createError, join, keyboard, filled, retry, backToCreate, created,
    paired: { bound: true, homeJumpFailed: true, roomCode: 'ABC123', roomStatus: 'paired' },
    restored: { ...created, restoredNotice: '已恢复原来的房间和 3 条记录' },
    failed: { checkFailed: true, errorMsg: '网络不太稳定，请重试' },
    joinError: { ...keyboard, errorMsg: '你已经不在这个房间里了，记录没有删除。重新加入或建房间后再继续' }
  }
  const render = state => renderWxmlAttribute(content, { ...initial, ...state }).replaceAll('\\n', '\n')
    .replace(/([\d.]+)rpx/g, (_, n) => n * width / 750 + 'px')
  const rpx = n => n * width / 750
  const shortScreen = height <= 700
  const shortCap = Math.max(rpx(160), height - 376)
  const expectedHeroHeight = name => {
    const base = name === 'unbound' ? rpx(586)
      : ['join', 'keyboard', 'filled', 'retry', 'joinError'].includes(name) ? rpx(360)
      : rpx(280)
    return shortScreen ? Math.min(base, shortCap) : base
  }
  const tabsByState = {}
  const heroByState = {}
  for (const [name, state] of Object.entries(states)) {
    const html = render(state)
    await page.setContent('<style>' + style + 'body{margin:0;--nav-bar-height:72px;--safe-bottom:24px} view{display:block} text{white-space:pre-line}</style>' +
      '<div class="page safe-top">' + html + '</div>')
    const patchTarget = name === 'create' ? { mode: 'create-appear', html: render(createError) }
      : name === 'createError' ? { mode: 'create-clear', html: render(create) }
      : name === 'keyboard' ? { mode: 'join-appear', html: render(retry) }
      : name === 'retry' ? { mode: 'join-clear', html: render(corrected) }
      : null
    const result = await page.evaluate(({ name, shortScreen, expectedHero, padMin }) => {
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
      scrollTo(0, 0)
      const contentStyle = getComputedStyle(document.querySelector('.content'))
      const contentPadTop = parseFloat(contentStyle.paddingTop)
      const contentPadBottom = parseFloat(contentStyle.paddingBottom)
      if (shortScreen) {
        const tallPadTop = Math.max(0, innerHeight * 0.185 - 72)
        if (!(contentPadTop < tallPadTop)) throw Error(`${name}: short screen did not tighten top whitespace first (${contentPadTop} >= ${tallPadTop})`)
      }
      const heroHeight = bounds('.hero-icon').height
      if (Math.abs(heroHeight - expectedHero) > 0.75) {
        throw Error(`${name}: expected hero height ${expectedHero.toFixed(2)}px, got ${heroHeight.toFixed(2)}px`)
      }
      const targets = [...document.querySelectorAll('[bindtap],button')].filter(node => !node.closest('[aria-hidden=true]'))
      function checkHit(node, bottom) {
        const rect = node.getBoundingClientRect()
        const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
        if (!node.contains(hit) || rect.top < 72 || rect.bottom > bottom) throw Error(name + ': unreachable ' + node.textContent)
      }
      for (const node of targets) {
        if (node.getAttribute('bindtap') !== 'joinRoom') checkHit(node, innerHeight - 24)
      }
      if (name === 'unbound' && (targets.length !== 2 || bounds('[data-flow=join]').height || bounds('[data-flow=create]').height)) throw Error('unexpected initial actions')
      if (name === 'join') {
        checkHit(document.querySelector('input'), innerHeight - 24)
        const inert = bounds('.join-code-inert')
        if (inert.bottom > innerHeight - 24) throw Error('join inert button clipped or stuck to bottom')
      }
      if (name === 'filled') {
        checkHit(document.querySelector('input'), innerHeight - 24)
        checkHit(document.querySelector('[bindtap=joinRoom]'), innerHeight - 24)
        const clearance = innerHeight - 24 - bounds('[bindtap=joinRoom]').bottom
        if (clearance <= 0) throw Error('filled join button stuck to bottom: ' + clearance)
      }
      if (name === 'create' || name === 'createError') {
        const createBtn = document.querySelector('[data-flow=create] .btn-premium')
        checkHit(createBtn, innerHeight - 24)
        const clearance = innerHeight - 24 - createBtn.getBoundingClientRect().bottom
        if (clearance <= 0) throw Error(name + ': create button stuck to bottom: ' + clearance)
        if (name === 'createError' && !document.querySelector('.create-code-heading .error-msg')) {
          throw Error('createError missing inline error in create heading')
        }
        return { heroHeight, contentPadTop, contentPadBottom, clearance }
      }
      if (!['keyboard', 'retry', 'joinError'].includes(name)) return { targets: targets.length, heroHeight, contentPadTop }
      const input = document.querySelector('input')
      const space = Number(input.getAttribute('cursor-spacing'))
      const edge = innerHeight - 250
      if (contentPadBottom < 250 + padMin - 0.5) {
        throw Error(`${name}: keyboard bottom padding ${contentPadBottom}px < ${250 + padMin}px`)
      }
      scrollTo(0, Math.max(0, Math.ceil(bounds('.code-input').bottom + space - edge)))
      checkHit(input, edge)
      checkHit(document.querySelector('[bindtap=joinRoom]'), edge)
      const countBox = bounds('.code-count')
      if (countBox.top < 72 || countBox.bottom > edge) throw Error(name + ': 6-char progress hidden by keyboard')
      if (name === 'joinError' || name === 'retry') {
        const errBox = bounds('.error-msg')
        if (errBox.top < 72 || errBox.bottom > edge) throw Error(name + ': keyboard hides error')
      }
      const required = Math.ceil(bounds('[bindtap=joinRoom]').bottom - bounds('.code-input').bottom)
      if (required > space) throw Error('insufficient cursor spacing')
      const gap = edge - bounds('[bindtap=joinRoom]').bottom
      if (gap <= 0) throw Error(name + ': join button stuck to keyboard edge: ' + gap)
      return { heroHeight, reserved: space, required, scroll: scrollY, gap }
    }, { name, shortScreen, expectedHero: expectedHeroHeight(name), padMin: rpx(48) })
    await page.screenshot({ path: path.join(out, name + '-' + width + '.png') })
    if (patchTarget) {
      const toggled = await page.evaluate(({ name, patchTarget }) => {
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
        const bounds = selector => document.querySelector(selector).getBoundingClientRect()
        const host = document.querySelector('.content')
        const next = new DOMParser().parseFromString(patchTarget.html, 'text/html')
        prune(next.querySelector('.content'))
        if (patchTarget.mode.startsWith('create-')) {
          const geometry = () => [scrollY, bounds('.hero-icon').height, bounds('.tab-bar').top,
            bounds('[data-flow=create] .btn-premium').top]
          const before = geometry()
          if (document.querySelector('.check-feedback') || next.querySelector('.check-feedback')) {
            throw Error(name + ': create error toggle must not mount check-feedback above tabs')
          }
          host.style.cssText = next.querySelector('.content').style.cssText
          for (const selector of ['.create-code-heading', '[data-flow=create] .btn-premium']) {
            host.querySelector(selector).replaceWith(next.querySelector(selector))
          }
          const hadErrorBefore = name === 'createError'
          const hasErrorAfter = Boolean(document.querySelector('.create-code-heading .error-msg'))
          if (hasErrorAfter === hadErrorBefore) throw Error(name + ': create error toggle state mismatch')
          return {
            before, after: geometry(),
            clearance: innerHeight - 24 - bounds('[data-flow=create] .btn-premium').bottom
          }
        }
        // Patch the join form in place. Remounting the input or repeating scrollTo would mask a jump.
        const input = document.querySelector('input')
        const edge = innerHeight - 250
        input.focus({ preventScroll: true })
        const geometry = () => [scrollY, bounds('.hero-icon').height, bounds('.tab-bar').top,
          bounds('input').top, bounds('[data-flow=join] .btn-premium').top]
        const before = geometry()
        if (patchTarget.mode === 'join-appear' && (document.querySelector('.error-msg') || !next.querySelector('.error-msg'))) {
          throw Error('wrong join-appear feedback')
        }
        if (patchTarget.mode === 'join-clear' && (!document.querySelector('.error-msg') || next.querySelector('.error-msg'))) {
          throw Error('wrong join-clear feedback')
        }
        host.style.cssText = next.querySelector('.content').style.cssText
        host.querySelector('.check-feedback')?.remove()
        for (const selector of ['.join-code-heading', '[data-flow=join] .btn-premium']) {
          host.querySelector(selector).replaceWith(next.querySelector(selector))
        }
        input.value = next.querySelector('input').value
        if (document.activeElement !== input) throw Error('lost focus during ' + patchTarget.mode)
        if (patchTarget.mode === 'join-clear' && input.value !== 'ABC12') throw Error('lost correction value')
        const afterCount = bounds('.code-count')
        if (afterCount.top < 72 || afterCount.bottom > edge) throw Error(patchTarget.mode + ': progress clipped after toggle')
        if (patchTarget.mode === 'join-appear') {
          const afterErr = bounds('.error-msg')
          if (afterErr.top < 72 || afterErr.bottom > edge) throw Error('join-appear: error clipped')
        }
        return {
          before, after: geometry(),
          buttonGap: edge - bounds('[data-flow=join] .btn-premium').bottom
        }
      }, { name, patchTarget })
      Object.assign(result, toggled)
    }
    if (['create', 'createError', 'keyboard', 'retry'].includes(name)) {
      console.log(width, name, result)
      assert.deepEqual(result.after, result.before, `${width}px: toggling error on ${name} shifted form geometry`)
      if (name === 'keyboard' || name === 'retry') {
        assert.ok(result.buttonGap > 0, `${width}px ${name}: action stuck to keyboard edge (${result.buttonGap})`)
      } else {
        assert.ok(result.clearance > 0, `${width}px ${name}: action stuck to bottom edge (${result.clearance})`)
      }
    } else if (name === 'joinError') {
      console.log(width, name, result)
      assert.ok(result.gap > 0, `${width}px joinError: action stuck to keyboard edge (${result.gap})`)
    } else {
      assert.ok(result.targets > 0, name + ' has no controls')
    }
    if (['unbound', 'create', 'join', 'backToCreate'].includes(name)) {
      const tabs = await page.locator('.tab-bar').boundingBox()
      const heroBox = await page.locator('.hero-icon').boundingBox()
      assert.ok(tabs && heroBox)
      tabsByState[name] = tabs
      heroByState[name] = heroBox.height
      if (name === 'unbound') {
        const entries = await page.locator('.tab').all()
        const boxes = await Promise.all(entries.map(entry => entry.boundingBox()))
        assert.ok(Math.abs(boxes[0].width - boxes[1].width) < 1 && boxes[0].height === boxes[1].height)
        for (const entry of entries) {
          await checkTextContrast(entry)
          const responds = await entry.evaluate(node => {
            const idle = getComputedStyle(node).backgroundColor
            const hover = node.getAttribute('hover-class')
            node.classList.add(hover)
            const pressed = getComputedStyle(node).backgroundColor
            node.classList.remove(hover)
            return idle !== pressed
          })
          assert.ok(responds, 'unselected entry needs pressed feedback')
        }
      } else {
        await checkSegment(page.locator('.tab-bar'), 'coral')
      }
    }
  }
  assert.ok(heroByState.create < heroByState.join && heroByState.join < heroByState.unbound,
    `${width}px: expected hero heights create < join < unbound, got ${JSON.stringify(heroByState)}`)
  assert.deepEqual(tabsByState.backToCreate, tabsByState.create, `${width}px: returning to create shifted choice track`)
  assert.ok(tabsByState.create.y < tabsByState.join.y && tabsByState.join.y < tabsByState.unbound.y,
    `${width}px: expected tab track y create < join < unbound`)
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
      await checkLaunch(page, style, width, height)
      await page.close()
    }
  } finally {
    await browser.close()
  }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
