// Replay the real review controls alongside the date dial, using synthetic room data only.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { readSource } = require('../sourceFiles')
const { evaluateWxmlExpression, renderWxmlAttribute, wxmlOpeningTags } = require('../wxmlTemplate')
const { dateDialSurface, dialMarkup, paintDials } = require('./dateDialSurface.cjs')
const { browsersPath, workspaceRequire } = require('./playwrightBrowsers.cjs')
const { Jimp } = workspaceRequire(path.resolve(__dirname, '../..'))('jimp-modern')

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
    await page.setContent('<style>body{margin:0}' + css + '</style><div class="page"><div class="content">' +
      samples.map(sample => sample.html).join('') + '</div></div>')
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
    return hits
  } finally { native.app.teardown() }
}

async function main() {
  const root = path.resolve(__dirname, '../..')
  process.env.PLAYWRIGHT_BROWSERS_PATH = browsersPath(root)
  const browser = await workspaceRequire(root)('playwright').chromium.launch({ headless: true })
  try {
    for (const width of [320, 375, 390, 430]) {
      const css = ['app.wxss', 'pages/index/index.wxss'].map(file => readSource(path.join(root, file)))
        .join('\n').replace(/^page\s*\{/gm, 'body {').replace(/(\d+(?:\.\d+)?)rpx/g, (_, n) => `${n * width / 750}px`)
      const page = await browser.newPage({ viewport: { width, height: 932 } })
      try {
        const hits = await checkReview(page, width, css)
        console.log('PASS reviewDialProof', width + 'px', JSON.stringify(hits))
      } finally { await page.close() }
    }
  } finally { await browser.close() }
}

if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1 })

module.exports = { checkReview }
