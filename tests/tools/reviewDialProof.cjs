// Replay the real review controls alongside the date dial, using synthetic room data only.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { evaluateWxmlExpression, renderWxmlAttribute, wxmlOpeningTags } = require('../wxmlTemplate')
const { dateDialSurface, dialMarkup, paintDials } = require('./dateDialSurface.cjs')
const { buildProofDocument, compileProofCss, loadJimp, loadProofWxss, withProofBrowser } = require('./jadePageProof.cjs')
const Jimp = loadJimp()

function reviewMarkup({ wxml, data }) {
  const start = wxml.indexOf('<view class="review-track"')
  const end = wxml.indexOf('<view class="dial-row"', start)
  assert.ok(start >= 0 && end > start)
  const track = wxml.slice(start, end)
  const [loop, button] = wxmlOpeningTags(track).slice(1, 3)
  const evaluate = (expression, scope) => evaluateWxmlExpression(expression.slice(2, -2), scope)
  const body = track.replace(/<block[^>]*>([\s\S]+?)<\/block>/, (_, markup) => {
    return evaluate(loop.attrs['wx:for'], data()).map(side => {
      const scope = { ...data(), [loop.attrs['wx:for-item']]: side }
      if (!evaluate(button.attrs['wx:if'], scope)) return ''
      const content = markup.replace(/<(?:text|view) wx:[^\n]+/g, line => {
        const { attrs } = wxmlOpeningTags(line)[0]
        const list = attrs['wx:for'] ? evaluate(attrs['wx:for'], scope) : [null]
        return list.map((item, index) => {
          const values = { ...scope, item, index }
          if (!evaluate(attrs['wx:if'], values)) return ''
          return renderWxmlAttribute(line.replace(/ wx:[\w-]+="[^"]+"/g, ''), values)
        }).join('')
      })
      return renderWxmlAttribute(content, scope)
    }).join('')
  })
  const html = body.replaceAll('<view', '<div').replaceAll('</view>', '</div>')
    .replaceAll('<text', '<span').replaceAll('</text>', '</span>') + dialMarkup(data())
  assert.doesNotMatch(html, /合成私密标记|example-|ROOM01/)
  return '<section>' + html + '</section>'
}

async function checkReview(page, width, css) {
  const surface = await dateDialSurface({ width })
  const samples = []
  function capture(view) {
    const scale = view.commands.findLastIndex(([op]) => op === 'scale')
    samples.push({ html: reviewMarkup(view), size: view.canvas.width, commands: view.commands.slice(scale) })
  }
  try {
    for (const date of ['2026-06-12', '2026-06-01', '2026-06-20']) {
      await surface.tap('day-cell', { date })
      await surface.frame(280)
      capture(surface)
    }
  } finally { surface.app.teardown() }

  const native = await dateDialSurface({ width, height: 560, now: '2035-12-31', reducedMotion: true })
  try {
    const { app } = native
    app.hide()
    app.storage.calendarDensity = 'full'
    const date = '2001-01-01'
    for (const [collection, data] of Object.entries({
      periods: [{ _id: 'first', startDate: date }, { _id: 'last', startDate: '2035-12-31' }],
      memories: [{ _id: 'one', date }, { _id: 'two', date: '2035-12-31' }]
    })) {
      app.cloud.when({ name: 'dataOp', data: { action: 'list', collection } }).reply({ code: 0, data, roomStatus: 'paired' })
    }
    app.show()
    await app.settle()
    assert.equal(native.data().calendarDensity, 'full')
    await native.tap('review-entry', { side: 'previous', date })
    assert.equal(native.data().selectedDate, date)
    capture(native)
    await page.setContent(buildProofDocument({
      css,
      body: '<div class="page"><div class="content">' + samples.map(sample => sample.html).join('') + '</div></div>'
    }))
    await page.evaluate(paintDials, samples)
    await page.evaluate(async () => {
      await Promise.all(document.getAnimations().map(animation => animation.finished))
      document.addEventListener('click', event => {
        const button = event.target.closest('button')
        document.body.dataset.hit = button ? button.dataset.date || 'dial' : ''
      })
    })
    const rows = page.locator('section')
    const outDir = path.resolve(__dirname, '../../.scratch/review-dial')
    fs.mkdirSync(outDir, { recursive: true })
    const image = await Jimp.read(await page.locator('.content').screenshot({ path: path.join(outDir, width + '.png') }))
    assert.equal(await rows.nth(2).locator('.review-next').count(), 0)
    assert.equal(await rows.nth(3).locator('.review-previous,canvas').count(), 0)
    assert.equal(await rows.nth(3).locator('.dial-silk').count(), 1)
    assert.equal(await rows.nth(3).locator('.dial-number').count(), 0)
    // Verify the non-canvas static silk dial renders chromatic coral + mint strands rather than monochrome white text.
    const staticDialBox = await rows.nth(3).locator('.date-dial').boundingBox()
    let coralPixels = 0
    let mintPixels = 0
    for (let py = Math.floor(staticDialBox.y + staticDialBox.height * 0.22); py < Math.ceil(staticDialBox.y + staticDialBox.height * 0.62); py++) {
      for (let px = Math.floor(staticDialBox.x + staticDialBox.width * 0.2); px < Math.ceil(staticDialBox.x + staticDialBox.width * 0.8); px++) {
        const offset = (py * image.bitmap.width + px) * 4
        const r = image.bitmap.data[offset]
        const g = image.bitmap.data[offset + 1]
        const b = image.bitmap.data[offset + 2]
        if (r > 110 && r - g >= 18) coralPixels++
        if (g > 110 && g - r >= 18) mintPixels++
      }
    }
    assert.ok(coralPixels > 20 && mintPixels > 20,
      `${width}px: static silk dial must keep coral & mint strokes (coral=${coralPixels}, mint=${mintPixels})`)
    const hits = []
    for (const [index, side, expected, strands] of [
      [0, 'previous', '2026-06-03', 9], [0, 'next', '2026-06-20', 8], [1, 'previous', '2026-05-28', 4],
      [3, 'next', '2035-12-31']
    ]) {
      const row = rows.nth(index)
      const entry = row.locator('.review-' + side)
      const box = await entry.boundingBox()
      const dial = await row.locator('.date-dial').boundingBox()
      assert.ok(box.width >= 44 && box.height >= 44 && box.x >= 0 && box.x + box.width <= width)
      assert.ok(side === 'previous' ? box.x + box.width <= dial.x + 0.1 : box.x >= dial.x + dial.width - 0.1)
      const fits = await entry.evaluate(button => {
        const bounds = button.getBoundingClientRect()
        return [...button.children].every(child => {
          const rect = child.getBoundingClientRect()
          return rect.left >= bounds.left - 0.1 && rect.right <= bounds.right + 0.1 && rect.top >= bounds.top && rect.bottom <= bounds.bottom
        })
      })
      assert.ok(fits, width + 'px: clipped date, type or distance for ' + expected)
      const expectedDateRpx = index < 3 ? 32 : 30
      const dateFontPx = await entry.locator('.review-date').evaluate(el => parseFloat(getComputedStyle(el).fontSize))
      assert.ok(Math.abs(dateFontPx - expectedDateRpx * width / 750) < 0.05,
        `${width}px ${expected}: expected review-date ${expectedDateRpx}rpx (${(expectedDateRpx * width / 750).toFixed(2)}px), got ${dateFontPx.toFixed(2)}px`)
      const weave = entry.locator('.review-weave')
      const weaveOpacity = await weave.evaluate(el => parseFloat(getComputedStyle(el).opacity))
      assert.ok(weaveOpacity >= 0.76 && weaveOpacity <= 0.84,
        `${width}px ${expected}: expected ~20% softened review-weave opacity in [0.76, 0.84], got ${weaveOpacity}`)
      const lines = await weave.locator('.review-thread').count()
      if (strands) assert.equal(lines, strands)
      else {
        assert.match(await entry.innerText(), /2035年[\s\S]*12月31.日[\s\S]*经期[\s\S]*欢乐时光[\s\S]*12782\s*天后/)
        assert.ok(lines >= 9 && lines <= (await weave.boundingBox()).height)
      }
      const target = await weave.boundingBox()
      if (index === 0) {
        const date = await entry.locator('.review-date').boundingBox()
        const gap = await entry.locator('.review-gap').boundingBox()
        const category = await entry.locator('.review-memory').first().boundingBox()
        assert.ok(date.height > category.height && date.y + date.height <= target.y, 'date leads the review')
        assert.ok(target.y + target.height <= gap.y && gap.y + gap.height <= category.y, 'distance and category follow the silk')
      }
      // Count distinct strokes on the composited centre line, not just DOM nodes.
      // Measure the dominant ink channel max(R, G) so coral (#FFAB9F, R=255) and mint (#9DE2CF, G=226)
      // are judged consistently against the dark jade canvas (R<=20, G<=58) without relaxing the 100/90 thresholds.
      const inkAt = (px, py) => {
        const offset = (py * image.bitmap.width + px) * 4
        return Math.max(image.bitmap.data[offset], image.bitmap.data[offset + 1])
      }
      const x = Math.floor(target.x + target.width / 2)
      let painted = 0
      let bright = false
      let peakInk = 0
      for (let y = Math.floor(target.y); y < target.y + target.height; y++) {
        const ink = inkAt(x, y)
        if (ink > peakInk) peakInk = ink
        if (ink > 100 && !bright) painted++
        bright = ink > 100
      }
      assert.equal(painted, lines, width + 'px: distinct strokes at ' + expected)
      const [minPeak, maxPeak] = index < 3 ? [150, 205] : [180, 225]
      assert.ok(peakInk > minPeak && peakInk < maxPeak,
        `${width}px ${expected}: expected ~20% softened weave peakInk in (${minPeak}, ${maxPeak}), got ${peakInk}`)
      if (index === 0) {
        // At the inner crossing the bundle must narrow, then fan out again at the dial.
        const thickness = fraction => {
          const x = Math.floor(target.x + target.width * (side === 'previous' ? fraction : 1 - fraction))
          const rows = []
          for (let y = Math.floor(target.y); y < target.y + target.height; y++) {
            if (inkAt(x, y) > 90) rows.push(y)
          }
          return rows.length ? rows.at(-1) - rows[0] + 1 : 0
        }
        assert.ok(thickness(.84) > target.height / 2 && thickness(.68) < target.height / 3,
          `${width}px ${side} needs a second lobe, got ${thickness(.68)} then ${thickness(.84)}`)
      }
      // Use the first fully covered pixel on both sides of a fractional CSS box.
      for (const edge of [Math.ceil(target.x), Math.floor(target.x + target.width) - 1]) {
        const ink = []
        for (let y = Math.floor(target.y); y < target.y + target.height; y++) {
          if (inkAt(Math.floor(edge), y) > 100) ink.push(y)
        }
        assert.ok(ink.length && ink.at(-1) - ink[0] < target.height / 3, `${width}px ${expected} at x=${edge}: silk must converge at both ends, got ${ink}`)
      }
      await page.mouse.click(target.x + target.width / 2, target.y + target.height / 2)
      assert.equal(await page.locator('body').getAttribute('data-hit'), expected)
      hits.push({ date: expected, lines, painted, dateFontPx: Number(dateFontPx.toFixed(2)), weaveOpacity, peakInk })
      if (index === 3) {
        await native.tap('review-entry', await entry.evaluate(button => ({ ...button.dataset })))
        assert.equal(native.data().selectedDate, expected)
        assert.equal(native.data().dayActionsMounted, false)
      }
    }
    const scrolled = await checkScrolledDial(page, width, css, outDir)
    return { hits, scrolled }
  } finally { native.app.teardown() }
}

async function checkScrolledDial(page, width, css, outDir) {
  const surface = await dateDialSurface({ width, height: 844, now: '2026-06-28' })
  try {
    const { app, home } = surface
    assert.equal(surface.data().calendarDensity, 'compact')
    assert.equal(surface.data().dialPainted, true)
    const canvasScale = surface.commands.findLastIndex(([op]) => op === 'scale')
    const canvasSample = { size: surface.canvas.width, commands: surface.commands.slice(canvasScale) }
    const topDialHtml = dialMarkup(surface.data())

    // Scroll past 16px so .home-sticky covers the top half of the dial numeral.
    home.onPageScroll({ scrollTop: 72 })
    await app.settle()
    const scrolled28 = surface.data()
    assert.equal(scrolled28.dialUnderHeader, true)
    assert.equal(scrolled28.dialPainted, false)
    const scrolled28Html = dialMarkup(scrolled28)

    // Tap day 12 while scrolled: static silk updates immediately to '12'.
    await surface.tap('day-cell', { date: '2026-06-12' })
    const scrolled12 = surface.data()
    assert.equal(scrolled12.dialUnderHeader, true)
    assert.equal(scrolled12.dialPainted, false)
    assert.equal(scrolled12.dateDial.digits, '12')
    const scrolled12Html = dialMarkup(scrolled12)

    // Fallback text state when dialSilkImage is empty.
    const fallbackHtml = dialMarkup({ ...scrolled28, dialSilkImage: '' })

    // Position the dial so .home-sticky (height 68px) slices across the middle of the digits on every width.
    const stickyHeight = 68
    const dialTop = Math.round(stickyHeight - scrolled28.dialSizePx * 0.44)
    const stickyHtml = `<div class="home-sticky" style="position:absolute;top:0;left:0;right:0;height:${stickyHeight}px;display:flex;align-items:center;justify-content:center"><span class="month-title"><span class="month-year">2026年</span>6月</span></div>`
    await page.setContent(buildProofDocument({
      css,
      overrideCss: `.dial-proof-stage{position:relative;padding:12px;display:flex;flex-direction:column;gap:16px}.dial-scroll-box{position:relative;height:${Math.ceil(dialTop + scrolled28.dialSizePx + 12)}px;overflow:hidden;background:#102d28}.dial-scroll-offset{position:relative;top:${dialTop}px}`,
      body: `<div class="page"><div class="dial-proof-stage">` +
        `<div id="pair-canvas" style="background:#102d28">${topDialHtml}</div>` +
        `<div id="pair-svg" style="background:#102d28">${scrolled28Html}</div>` +
        `<div id="scroll-28" class="dial-scroll-box"><div class="dial-scroll-offset">${scrolled28Html}</div>${stickyHtml}</div>` +
        `<div id="scroll-12" class="dial-scroll-box"><div class="dial-scroll-offset">${scrolled12Html}</div>${stickyHtml}</div>` +
        `<div id="fallback-text" style="background:#102d28">${fallbackHtml}</div>` +
        `</div></div>`
    }))
    await page.evaluate(sample => {
      const canvas = document.querySelector('#pair-canvas canvas')
      if (!canvas) return
      canvas.width = canvas.height = sample.size
      const ctx = canvas.getContext('2d')
      for (const [key, ...args] of sample.commands) {
        if (key !== '=') ctx[key](...args)
        else if (args[1]?.stops) {
          const gradient = ctx.createLinearGradient(...args[1].args)
          for (const stop of args[1].stops) gradient.addColorStop(...stop)
          ctx[args[0]] = gradient
        } else ctx[args[0]] = args[1]
      }
    }, canvasSample)
    await page.evaluate(async () => {
      await Promise.all(document.getAnimations().map(animation => animation.finished))
    })

    // 1. Verify fallback .dial-number resolves to pearl var(--text-primary) (#E3F3EB), never .day-num pure white.
    const fallbackColor = await page.locator('#fallback-text .dial-number').evaluate(el => getComputedStyle(el).color)
    assert.equal(fallbackColor, 'rgb(227, 243, 235)', `${width}px: empty-silk fallback must resolve to --text-primary #E3F3EB, got ${fallbackColor}`)

    // 2. Verify .dial-silk never steals clicks from .date-dial, and negative control proves detection.
    const svgDial = page.locator('#pair-svg .date-dial')
    const svgBox = await svgDial.boundingBox()
    await svgDial.evaluate(node => node.addEventListener('click', event => { node.dataset.hit = event.target.className || event.target.tagName }))
    await page.mouse.click(svgBox.x + svgBox.width / 2, svgBox.y + svgBox.height / 2)
    assert.equal(await svgDial.getAttribute('data-hit'), 'date-dial', `${width}px: .dial-silk must not intercept clicks`)
    const hijack = await page.addStyleTag({ content: '#pair-svg .dial-silk { pointer-events: auto }' })
    await page.mouse.click(svgBox.x + svgBox.width / 2, svgBox.y + svgBox.height / 2)
    assert.equal(await svgDial.getAttribute('data-hit'), 'dial-silk', `${width}px: negative control must detect .dial-silk intercepting hits`)
    await hijack.evaluate(node => node.remove())

    // 3. Verify .home-sticky sits above .dial-silk at the overlapped header coordinates.
    const scrollBox = await page.locator('#scroll-28').boundingBox()
    const topHit = await page.evaluate(({ x, y }) => {
      const target = document.elementFromPoint(x, y)
      return Boolean(target && target.closest('.home-sticky'))
    }, { x: scrollBox.x + scrollBox.width / 2, y: scrollBox.y + 34 })
    assert.equal(topHit, true, `${width}px: .home-sticky must stay on top of scrolled .dial-silk`)

    // 4. Measure pixel parity (canvas vs SVG silk), exposed scrolled chromatic pixels (not pure white), and day 28 -> 12 diff.
    const shot = await Jimp.read(await page.locator('.dial-proof-stage').screenshot({ path: path.join(outDir, `${width}-scrolled.png`) }))
    const boxes = await page.evaluate(() => {
      const origin = document.querySelector('.dial-proof-stage').getBoundingClientRect()
      const rel = selector => {
        const r = document.querySelector(selector).getBoundingClientRect()
        return { x: r.x - origin.x, y: r.y - origin.y, width: r.width, height: r.height }
      }
      return {
        canvasDial: rel('#pair-canvas .date-dial'),
        svgDial: rel('#pair-svg .date-dial'),
        fallbackDial: rel('#fallback-text .date-dial'),
        scroll28: rel('#scroll-28'),
        scroll28Sticky: rel('#scroll-28 .home-sticky'),
        scroll12: rel('#scroll-12')
      }
    })
    const dialRmse = (a, b) => {
      const w = Math.floor(a.width)
      const h = Math.floor(a.height)
      let sumSq = 0
      let channels = 0
      for (let dy = Math.floor(h * 0.2); dy < Math.ceil(h * 0.65); dy++) {
        for (let dx = Math.floor(w * 0.18); dx < Math.ceil(w * 0.82); dx++) {
          const i1 = (Math.round(a.y + dy) * shot.bitmap.width + Math.round(a.x + dx)) * 4
          const i2 = (Math.round(b.y + dy) * shot.bitmap.width + Math.round(b.x + dx)) * 4
          for (let c = 0; c < 3; c++) {
            const diff = shot.bitmap.data[i1 + c] - shot.bitmap.data[i2 + c]
            sumSq += diff * diff
          }
          channels += 3
        }
      }
      return Math.sqrt(sumSq / channels)
    }
    const rmse = dialRmse(boxes.canvasDial, boxes.svgDial)
    const fallbackRmse = dialRmse(boxes.canvasDial, boxes.fallbackDial)
    assert.ok(rmse < 16 && fallbackRmse > 30 && rmse < fallbackRmse / 2,
      `${width}px: canvas vs SVG silk dial RMSE ${rmse.toFixed(2)} must stay tight vs monochrome fallback ${fallbackRmse.toFixed(2)}`)

    // Exposed lower half of digits directly below .home-sticky in #scroll-28 must keep chromatic silk and zero bright monochrome white.
    const exposedY0 = Math.ceil(boxes.scroll28Sticky.y + boxes.scroll28Sticky.height) + 1
    const exposedY1 = Math.min(Math.floor(boxes.scroll28.y + boxes.scroll28.height) - 24, exposedY0 + Math.ceil(scrolled28.dialSizePx * 0.22))
    const exposedX0 = Math.floor(boxes.scroll28.x + boxes.scroll28.width * 0.28)
    const exposedX1 = Math.ceil(boxes.scroll28.x + boxes.scroll28.width * 0.72)
    let exposedChromatic = 0
    let exposedWhite = 0
    let dayDiffPixels = 0
    for (let y = exposedY0; y < exposedY1; y++) {
      const y12 = Math.round(boxes.scroll12.y + (y - boxes.scroll28.y))
      for (let x = exposedX0; x < exposedX1; x++) {
        const i28 = (y * shot.bitmap.width + x) * 4
        const i12 = (y12 * shot.bitmap.width + x) * 4
        const r = shot.bitmap.data[i28]
        const g = shot.bitmap.data[i28 + 1]
        const b = shot.bitmap.data[i28 + 2]
        if ((r > 100 && r - g >= 14) || (g > 100 && g - r >= 14)) exposedChromatic++
        if (r >= 225 && g >= 225 && b >= 225 && Math.max(r, g, b) - Math.min(r, g, b) <= 8) exposedWhite++
        if (Math.abs(r - shot.bitmap.data[i12]) + Math.abs(g - shot.bitmap.data[i12 + 1]) + Math.abs(b - shot.bitmap.data[i12 + 2]) > 35) {
          dayDiffPixels++
        }
      }
    }
    assert.ok(exposedChromatic > 20, `${width}px: scrolled dial below .home-sticky lost chromatic silk (chromatic=${exposedChromatic})`)
    assert.equal(exposedWhite, 0, `${width}px: scrolled dial below .home-sticky turned bright monochrome white (${exposedWhite} px)`)
    assert.ok(dayDiffPixels > 40, `${width}px: tapping day 12 while scrolled did not update exposed silk pixels (diff=${dayDiffPixels})`)
    return { rmse: Number(rmse.toFixed(2)), fallbackRmse: Number(fallbackRmse.toFixed(2)), exposedChromatic, exposedWhite, dayDiffPixels, fallbackColor }
  } finally {
    surface.app.teardown()
  }
}

async function main() {
  const baseWxss = loadProofWxss(['app.wxss', 'pages/index/index.wxss'])
  await withProofBrowser(async browser => {
    for (const width of [320, 375, 390, 430]) {
      const css = compileProofCss(baseWxss, width)
      const page = await browser.newPage({ viewport: { width, height: 932 } })
      try {
        const hits = await checkReview(page, width, css)
        console.log('PASS reviewDialProof', width + 'px', JSON.stringify(hits))
      } finally { await page.close() }
    }
  })
}

if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1 })

module.exports = { checkReview }
