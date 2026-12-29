// Offline only. Chromium owns touch targeting, cancellation, scrolling and pixels.
// The platform harness runs the actual WXML handlers/WXS. Only the native
// scroll-into-view attribute is translated to a DOM scroll within the list.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { renderWxmlAttribute, wxmlOpeningTags } = require('../wxmlTemplate')
const jadeCalendar = require('../fixtures/jade-calendar.cjs')
const { buildProofDocument, compileProofCss, loadJimp, loadProofWxss, withProofBrowser } = require('./jadePageProof.cjs')
const { markup } = require('./monthlyRecapProof.cjs')
const { vinylSurface, tag, wxml } = require('./monthlyVinylSurface.cjs')
const root = path.resolve(__dirname, '../..')
const output = path.join(root, '.scratch/vinyl-browse')
const baseWxss = loadProofWxss(['app.wxss', 'pages/index/index.wxss'])
const ratio = 3
const Jimp = loadJimp()

function listen({ size, commands }) {
  const canvas = document.querySelector('.vinyl-canvas')
  if (canvas) {
    canvas.width = canvas.height = size
    const ctx = canvas.getContext('2d')
    for (const [op, ...args] of commands) {
      if (op === '=') ctx[args[0]] = args[1]
      else ctx[op](...args)
    }
  }
  window.events = []
  for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel', 'click']) {
    const consumeDiscTouch = type === 'touchstart' || type === 'touchmove'
    document.addEventListener(type, e => {
      const el = e.target.closest(type === 'click' ? 'button' : '.vinyl-frame, .sheet-drag-zone')
      if (!el) return
      // Match WXML catch:touchstart / catch:touchmove on .vinyl-frame so Chromium never promotes a fast
      // disc drag into a lingering compositor fling that swallows the subsequent stepper tap's click.
      if (consumeDiscTouch && el.classList.contains('vinyl-frame')) e.preventDefault()
      const points = list => Array.from(list || [], ({ identifier, clientX, clientY, pageY }) => ({ identifier, clientX, clientY, pageY }))
      events.push({ type, trusted: e.isTrusted, selector: '.' + el.classList[0], handler: el.getAttribute('bindtap'),
        event: { currentTarget: { dataset: { ...el.dataset } }, timeStamp: e.timeStamp,
          touches: points(e.touches), changedTouches: points(e.changedTouches) } })
    }, consumeDiscTouch ? { passive: false } : undefined)
  }
}

function display({ html, transform }) {
  const q = selector => document.querySelector(selector)
  if (q('.vinyl-arm')) q('.vinyl-arm').style.transform = transform || ''
  if (!html) return
  const next = new DOMParser().parseFromString(html, 'text/html')
  const list = q('.vinyl-details')
  const previous = list.getAttribute('scroll-into-view')
  for (const selector of ['.vinyl-frame', '.vinyl-pointer', '.vinyl-details', '.recap-highlight-row', '.vinyl-step', '.vinyl-status']) {
    const elements = document.querySelectorAll(selector)
    next.querySelectorAll(selector).forEach((el, i) => {
      const node = elements[i]
      for (const attr of el.attributes) node.setAttribute(attr.name, attr.value)
      if (node.tagName === 'BUTTON') node.disabled = el.disabled
      if (selector === '.vinyl-status' || selector === '.vinyl-step') node.textContent = el.textContent
    })
  }
  const anchor = list.getAttribute('scroll-into-view')
  if (anchor && anchor !== previous) {
    const row = document.getElementById(anchor)
    if (!list.contains(row)) throw new Error('missing native scroll anchor')
    list.scrollTop += row.getBoundingClientRect().top - list.getBoundingClientRect().top
  }
}

async function run(browser, width, fallback) {
  const page = await browser.newPage({ viewport: { width, height: 844 }, deviceScaleFactor: ratio, hasTouch: true,
    reducedMotion: fallback ? 'reduce' : 'no-preference', offline: true })
  const cdp = await page.context().newCDPSession(page)
  const records = jadeCalendar()
  records.memories[3].note = '河边的月亮'
  records.memories[4].note = '山间的灯火'
  for (let n = 1; n <= 7; n += 1) {
    records.memories.push({ _id: `extra-${n}`, date: '2026-06-21', note: '不应渲染的历史正文' })
  }
  const totalItems = 12
  const selectors = {}
  const surface = await vinylSurface({ width, selectors, records, failure: fallback ? 'lost' : '',
    calendarDensity: fallback ? 'compact' : 'full', reducedMotion: fallback })
  const { app, home, data, commands, canvas } = surface
  const name = `${width}-${fallback ? 'fallback' : 'disc'}`
  const screenshot = label => page.screenshot({ path: path.join(output, `${name}-${label}.png`) })
  const events = []
  const measure = async selector => {
    const { x, y, width, height } = await page.locator(selector).boundingBox()
    return { left: x, top: y, width, height }
  }
  const dispatch = async () => {
    const received = await page.evaluate(() => events.splice(0))
    const before = home.setDataCalls.length
    for (const { event, selector, type, trusted, handler } of received) {
      assert.ok(trusted, `${type} should come from Chromium`)
      events.push(selector + ':' + type)
      const attrs = tag(selector.slice(1)).attrs
      const binding = handler || (attrs['catch:' + type] || attrs['bind' + type]).slice(2, -2)
      app.dispatch(home, binding, event)
    }
    await app.settle()
    const render = home.setDataCalls.length !== before && data().monthlyRecap
    await page.evaluate(display, { html: render ? markup(data()) : '', transform: app.viewStyle(home, '.vinyl-arm').transform })
  }
  const finger = async (type, point) => {
    await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: point ? [point] : [] })
    await page.waitForFunction(expected => events.some(e => e.type === expected), type.toLowerCase(), { timeout: 2000 })
    await dispatch()
  }
  try {
    await surface.open()
    const lock = renderWxmlAttribute(wxmlOpeningTags(wxml).find(node => node.tag === 'page-meta').attrs['page-style'], data())
    const styles = compileProofCss(baseWxss, width)
    await page.setContent(buildProofDocument({
      css: styles,
      overrideCss: lock ? `body{${lock}}` : '',
      body: `<div class="page page-obscured recap-open"><div style="height:1700px"></div>${markup(data())}</div>`
    }))
    await page.evaluate(listen, { commands, size: canvas.width })
    await page.evaluate(() => Promise.all([document.fonts.ready, ...document.getAnimations().map(anim => anim.finished)]))
    const title = await measure('.sheet-drag-zone')
    selectors['.sheet-slide-infoSheet'] = await measure('.sheet-slide-infoSheet')
    const first = await screenshot('before')
    const status = page.getByRole('status')
    const prevBtn = page.locator('.vinyl-prev')
    const nextBtn = page.locator('.vinyl-next')
    const subtitleText = await page.locator('.sheet-subtitle').textContent()
    assert.equal(subtitleText, fallback ? '2026年6月' : '2026年6月 · 点或拖刻度选日')
    assert.equal(await page.locator('.recap-copy-scope').textContent(), '含经期明细和欢乐时光打点')
    assert.equal(await page.locator('.copy-recap').textContent(), '复制整月小结')
    assert.equal(await page.locator('.copy-recap').getAttribute('aria-label'), '复制整月小结，含经期明细和欢乐时光打点')
    const sheetBodyBox = await measure('.sheet-body')
    const copyScopeBox = await measure('.recap-copy-scope')
    const copyBtnBox = await measure('.copy-recap')
    assert.ok(copyScopeBox.top + copyScopeBox.height <= copyBtnBox.top + 1, `${width}px: copy scope sits above copy button`)
    assert.ok(copyBtnBox.top + copyBtnBox.height <= sheetBodyBox.top + sheetBodyBox.height + 1,
      `${width}px ${fallback ? 'fallback' : 'disc'}: copy button must fit inside .sheet-body without clipping`)
    const assertStepStyle = async (locator, disabled) => {
      const style = await locator.evaluate(el => {
        const cs = getComputedStyle(el)
        const range = document.createRange()
        range.selectNodeContents(el)
        return { bg: cs.backgroundColor, opacity: cs.opacity, border: cs.borderTopColor, lines: range.getClientRects().length }
      })
      assert.equal(style.lines, 1, `${width}px: stepper text must not wrap`)
      assert.equal(style.opacity, '1', `${width}px: stepper stays at full opacity for contrast`)
      if (disabled) {
        assert.equal(style.bg, 'rgba(0, 0, 0, 0)', `${width}px: disabled stepper must have transparent fill`)
        assert.equal(style.border, 'rgba(0, 0, 0, 0)', `${width}px: disabled stepper must have transparent border`)
      }
    }
    const initialPrev = await measure('.vinyl-prev')
    const initialNext = await measure('.vinyl-next')
    assert.equal(await prevBtn.textContent(), '已是首条')
    assert.ok(await page.getByRole('button', { name: '已是首条' }).isDisabled())
    await assertStepStyle(prevBtn, true)
    await assertStepStyle(nextBtn, false)
    const geometry = {}
    if (!fallback) {
      const box = selectors['.vinyl-frame'] = await measure('.vinyl-frame')
      const point = (degrees, radius) => ({ x: box.left + box.width * (0.5 + radius * Math.sin(degrees * Math.PI / 180)),
        y: box.top + box.height * (0.5 - radius * Math.cos(degrees * Math.PI / 180)) })
      const pixel = async (image, angle) => {
        // Sample the circular needle tip, not the subpixel antialiased shaft.
        const { x, y } = point(angle, 0.388)
        const { bitmap } = await Jimp.read(image)
        const offset = (Math.floor(y * ratio) * bitmap.width + Math.floor(x * ratio)) * 4
        return [...bitmap.data.subarray(offset, offset + 3)]
      }
      const original = await pixel(first, 0)
      assert.ok(original.every(n => n > 210), 'day 1 pointer')
      const { x, y } = point(48, 0.4)
      await page.touchscreen.tap(x, y)
      await dispatch()
      assert.equal(await status.textContent(), `5日 · 1 / ${totalItems}`)
      const drag = async () => {
        await finger('touchStart', point(48, 0.18))
        await finger('touchMove', point(90, 0.22))
        await finger('touchMove', point(132, 0.24))
        assert.equal(await status.textContent(), `5日 · 1 / ${totalItems}`)
      }
      await drag()
      const preview = await pixel(await screenshot('preview'), 132)
      assert.ok(preview.every(n => n > 210), 'local day 12 preview')
      await finger('touchCancel')
      assert.ok(events.includes('.vinyl-frame:touchcancel'))
      const cancelled = await screenshot('cancel')
      assert.ok((await pixel(cancelled, 48)).every(n => n > 210))
      assert.deepEqual(await pixel(cancelled, 132), await pixel(first, 132), 'cancel restores the ordinary tick')
      await drag()
      await finger('touchEnd')
      assert.equal(await status.textContent(), `12日 · 3 / ${totalItems}`)
      assert.equal(await page.locator('.vinyl-current .recap-highlight').textContent(), '第 1\u00a0次')
      const final = await pixel(await screenshot('commit'), 132)
      assert.ok(final.every(n => n > 210))
      Object.assign(geometry, { diameter: box.width, original, preview, final })
    } else {
      assert.equal(await page.locator('canvas').count(), 0)
      assert.ok(await page.getByRole('button', { name: '已是首条' }).isDisabled())
    }
    page.setDefaultTimeout(2500)
    const next = page.getByRole('button', { name: '下一条' })
    const target = await measure('.vinyl-next')
    assert.equal(await next.textContent(), '下一条')
    assert.ok(target.height >= 44 && target.width >= 44)
    for (let i = fallback ? 1 : 3; i < totalItems; i++) {
      assert.ok(await next.isEnabled())
      await page.touchscreen.tap(target.left + target.width / 2, target.top + target.height / 2)
      // Chromium may synthesize click after touchend. Wait for this button before draining events.
      await page.waitForFunction(() => events.some(e => e.type === 'click' && e.event.currentTarget.dataset.step === '1'))
      await dispatch()
      const row = page.locator('.vinyl-current')
      const label = await row.getAttribute('aria-label')
      assert.ok((await status.getAttribute('aria-label')).endsWith(label))
      if (i === 3) assert.match(label, /6月12⁠日，第 2\u00a0次$/)
      assert.doesNotMatch(label, /河边的月亮|山间的灯火|历史正文|未写正文/)
      assert.equal(await page.locator('.recap-highlight-row').nth(i).getAttribute('aria-label'), label)
      const currentStyle = await row.evaluate(el => ({
        bg: getComputedStyle(el).backgroundColor,
        barWidth: parseFloat(getComputedStyle(el, '::before').width)
      }))
      assert.equal(currentStyle.bg, 'rgba(227, 243, 235, 0.07)')
      assert.ok(currentStyle.barWidth > 0, 'current row keeps left short vertical bar')
    }
    assert.equal(await nextBtn.textContent(), '已是末条')
    assert.ok(await page.getByRole('button', { name: '已是末条' }).isDisabled())
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.vinyl-next')).transform === 'none')
    await assertStepStyle(prevBtn, false)
    await assertStepStyle(nextBtn, true)
    const endPrev = await measure('.vinyl-prev')
    const endNext = await measure('.vinyl-next')
    assert.ok(Math.abs(endPrev.left - initialPrev.left) <= 0.5 && Math.abs(endPrev.width - initialPrev.width) <= 0.5,
      `${width}px: boundary labels must not shift .vinyl-prev (${JSON.stringify(initialPrev)} -> ${JSON.stringify(endPrev)})`)
    assert.ok(Math.abs(endNext.left - initialNext.left) <= 0.5 && Math.abs(endNext.width - initialNext.width) <= 0.5,
      `${width}px: boundary labels must not shift .vinyl-next (${JSON.stringify(initialNext)} -> ${JSON.stringify(endNext)})`)
    const list = page.locator('.vinyl-details')
    await list.scrollIntoViewIfNeeded()
    const listBox = await measure('.vinyl-details')
    const selected = await measure('.vinyl-current')
    assert.ok(selected.top >= listBox.top - 1 && selected.top + selected.height <= listBox.top + listBox.height + 1,
      'last record must be visible inside .vinyl-details')
    const before = await list.evaluate(el => el.scrollTop)
    const outer = page.locator('.sheet-body')
    const outside = await outer.evaluate(el => el.scrollTop)
    await page.mouse.move(width / 2, listBox.top + 18)
    await page.mouse.wheel(0, -2200)
    await page.waitForFunction(() => document.querySelector('.vinyl-details').scrollTop <= 1, null, { timeout: 2500 })
    const distance = before - (await list.evaluate(el => el.scrollTop))
    assert.ok(distance > 100, `${width}px: expected independent inner scroll > 100px, got ${distance}`)
    assert.equal(await outer.evaluate(el => el.scrollTop), outside)
    assert.deepEqual(await measure('.sheet-drag-zone'), title)
    assert.equal(await page.evaluate(() => window.scrollY), 0)
    await screenshot('scrolled')
    await finger('touchStart', { x: width / 2, y: title.top + 5 })
    await finger('touchMove', { x: width / 2, y: title.top + 245 })
    await finger('touchEnd')
    assert.equal(data().monthlyRecap, null)
    assert.equal(data().selectedDate, records.today)
    assert.equal(app.cloud.calls.length, 2)
    assert.deepEqual(app.clipboard, [])
    return { name, ...geometry, target, distance, outerDelta: 0, background: 0, events }
  } finally {
    app.teardown()
    await page.close()
  }
}

async function main() {
  const results = []
  await withProofBrowser(async browser => {
    for (const width of [320, 375, 390, 430]) {
      for (const fallback of [false, true]) {
        const result = await run(browser, width, fallback)
        console.log(result.name, result.target.height, result.distance, result.final || 'native')
        results.push(result)
      }
    }
    fs.writeFileSync(path.join(output, 'measurements.json'), JSON.stringify(results, null, 2))
  })
}

main().catch(error => { console.error(error); process.exitCode = 1 })
