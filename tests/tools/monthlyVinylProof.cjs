// Offline Chromium proof. Replay the Page's graphics commands in the expanded WXML sheet.
const assert = require('node:assert/strict')
const path = require('node:path')
const { readSource } = require('../sourceFiles')
const { browsersPath, workspaceRequire } = require('./playwrightBrowsers.cjs')
const { vinylSurface } = require('./monthlyVinylSurface.cjs')
const { markup } = require('./monthlyRecapProof.cjs')
const jadeCalendar = require('../fixtures/jade-calendar.cjs')
const root = path.resolve(__dirname, '../..')
const local = workspaceRequire(root)
const { Jimp } = local('jimp-modern')
const css = ['app.wxss', 'pages/index/index.wxss'].map(file => readSource(path.join(root, file))).join('\n')
const output = path.join(root, '.scratch/monthly-vinyl')
const ratio = 3

async function show(page, name, options) {
  const { width, reducedMotion } = options
  const surface = await vinylSurface({ ...options, deferred: true })
  let before, after, size
  try {
    assert.equal(markup(surface.data()), '')
    await surface.open()
    before = markup(surface.data())
    if (surface.queries.length) surface.queries[0]()
    await surface.app.settle()
    after = markup(surface.data())
    size = surface.canvas.width
  } finally { surface.app.teardown() }
  await page.emulateMedia({ reducedMotion: reducedMotion ? 'reduce' : 'no-preference' })
  const style = css.replace(/^page\s*\{/gm, 'body{').replace(/(-?[\d.]+)rpx/g, (_, n) => n * width / 750 + 'px')
  await page.setContent(`<style>${style}body{margin:0}</style><div class="page page-obscured recap-open">${before}</div>`)
  await page.evaluate(async () => {
    await document.fonts.ready
    await Promise.all(document.getAnimations().map(animation => animation.finished))
  })
  const canvas = page.locator('.vinyl-canvas')
  if (options.failure || options.records?.periods === null) {
    await page.locator('.page').evaluate((el, html) => { el.innerHTML = html }, after)
    assert.equal(await canvas.count(), 0)
    assert.doesNotMatch(await page.locator('.sheet-subtitle').textContent(), /点或拖刻度选日/)
    assert.match(await page.locator('.recap-main').innerText(), options.failure ? /5.天/ : /未同步/)
    assert.equal(await page.locator('.recap-highlight-memory').count(), 4)
    const expectedLabel = options.records?.periods === null ? '复制已知小结' : '复制整月小结'
    const expectedScope = options.records?.periods === null ? '含欢乐时光正文，经期未同步' : '含经期明细和欢乐时光正文'
    assert.equal(await page.locator('.recap-copy-scope').textContent(), expectedScope)
    assert.equal(await page.locator('.copy-recap').textContent(), expectedLabel)
    assert.equal(await page.locator('.copy-recap').getAttribute('aria-label'), `${expectedLabel}，${expectedScope}`)
    assert.ok(await page.locator('.copy-recap').isVisible())
    await page.screenshot({ path: path.join(output, `${name}-${width}.png`) })
    return
  }
  assert.equal(await canvas.count(), 1)
  assert.doesNotMatch(await page.locator('.sheet-subtitle').textContent(), /点或拖刻度选日/)
  const box = await canvas.boundingBox()
  assert.ok(Math.abs(box.width * ratio - size) <= 1 && box.width === box.height)
  const transition = await page.evaluate(({ after, commands, size }) => {
    const frame = document.querySelector('.vinyl-frame')
    const node = frame.querySelector('canvas')
    node.width = node.height = size
    const ctx = node.getContext('2d')
    for (const [op, ...args] of commands) {
      if (op === '=') ctx[args[0]] = args[1]
      else ctx[op](...args)
    }
    const parsed = new DOMParser().parseFromString(after, 'text/html')
    frame.className = parsed.querySelector('.vinyl-frame').className
    const subtitle = document.querySelector('.sheet-subtitle')
    const nextSubtitle = parsed.querySelector('.sheet-subtitle')
    if (subtitle && nextSubtitle) subtitle.textContent = nextSubtitle.textContent
    return frame.getAnimations({ subtree: true }).map(anim => ({
      duration: anim.effect.getTiming().duration,
      transforms: anim.effect.getKeyframes().map(item => item.transform)
    }))
  }, { after, commands: surface.commands, size })
  assert.match(await page.locator('.sheet-subtitle').textContent(), / · 点或拖刻度选日$/)
  await page.evaluate(() => Promise.all(document.getAnimations().map(animation => animation.finished)))
  const image = await Jimp.read(await page.screenshot({ path: path.join(output, `${name}-${width}.png`) }))
  const rect = await canvas.boundingBox()
  const body = await page.locator('.sheet-body').boundingBox()
  assert.ok(rect.x > body.x && rect.x + rect.width < body.x + body.width)
  assert.ok(rect.y >= body.y - 1 && rect.y + rect.height <= body.y + body.height + 1)
  function sample(degrees, radius) {
    const angle = degrees * Math.PI / 180
    const x = Math.floor((rect.x + rect.width * (0.5 + radius * Math.sin(angle))) * ratio)
    const y = Math.floor((rect.y + rect.height * (0.5 - radius * Math.cos(angle))) * ratio)
    const offset = (y * image.bitmap.width + x) * 4
    return [...image.bitmap.data.subarray(offset, offset + 3)]
  }
  const ticks = await page.locator('.vinyl-tick').count()
  const scroller = await page.locator('.sheet-body').evaluate(el => [el.scrollWidth, el.clientWidth])
  assert.equal(scroller[0], scroller[1], 'rotating the scale must not widen the scroller')
  for (let index = 0; index < ticks; index++) {
    const angle = index * 360 / ticks
    const peak = Math.max(...[-0.25, 0, 0.25].map(delta => sample(angle + delta, 0.398)[1]))
    assert.ok(peak >= 145, `missing tick ${index + 1} at ${angle} degrees`)
    assert.ok(sample(angle + 180 / ticks, 0.398)[1] < 110, `unexpected mark between ticks ${index + 1} and ${index + 2}`)
  }
  for (const label of await page.locator('.vinyl-number').all()) {
    const number = Number(await label.textContent())
    const center = (number - 1) * 360 / ticks
    let ink = 0
    for (let dy = 0.43; dy <= 0.48; dy += 0.002) {
      for (let dx = -3; dx <= 3; dx += 0.25) if (sample(center + dx, dy)[1] > 175) ink++
    }
    assert.ok(ink > 20, `lost number ${number}`)
  }
  const labels = await page.locator('.vinyl-number').allTextContents()
  assert.deepEqual(labels, Array.from({ length: ticks }, (_, i) => String(i + 1)))
  const dates = await page.locator('.vinyl-number').evaluateAll(nodes => nodes.map(node => {
    const range = document.createRange()
    range.selectNodeContents(node)
    return range.getBoundingClientRect().toJSON()
  }))
  for (const [index, date] of dates.entries()) {
    const next = dates[(index + 1) % ticks]
    assert.ok(date.right <= next.left || next.right <= date.left || date.bottom <= next.top || next.bottom <= date.top,
      `${width}px: day ${index + 1} overlaps the following day`)
  }
  const month = options.records?.today || jadeCalendar().today
  for (const [selector, expected] of [['.vinyl-month', month.slice(5, 7)], ['.vinyl-year', month.slice(0, 4)]]) {
    const label = page.locator(selector)
    assert.deepEqual(await label.allTextContents(), [expected])
    const box = await label.boundingBox()
    assert.ok(Math.abs(box.x + box.width / 2 - rect.x - rect.width / 2) < 1)
    assert.ok(box.y > rect.y + rect.height * 0.37 && box.y + box.height < rect.y + rect.height * 0.63)
  }
  return { sample, transition, ticks, labels }
}

const coral = ([r, g, b]) => r > 230 && g < 190 && b < 185
const mint = ([r, g, b]) => g >= 210 && g - r > 50 && b > 185

// At fixed radii compare both sets of finished grooves in each date sector. Sample
// away from joins so a change local to one day cannot be hidden by antialiasing.
function grooves(sample, inner) {
  return Array.from({ length: 30 }, (_, index) => {
    const pixels = []
    const [from, to] = inner ? [0.086, 0.22] : [0.232, 0.268]
    for (let r = from; r < to; r += 0.002) pixels.push(sample(index * 12, r))
    return JSON.stringify(pixels)
  })
}

async function compareGrooves(page, width, reference) {
  const records = jadeCalendar()
  records.memories.reverse()
  records.periods.reverse()
  for (const record of [...records.periods, ...records.memories]) {
    record.createdByMe = true
    record.note = '漫步'
  }
  const reordered = await show(page, 'edited', { width, records })
  const inner = grooves(reference, true)
  const outer = grooves(reference, false)
  assert.deepEqual(grooves(reordered.sample, true), inner)
  assert.deepEqual(grooves(reordered.sample, false), outer)
  records.memories.push({ _id: 'third', date: '2026-06-12', note: '停留' })
  const extra = await show(page, 'third', { width, records })
  junePixels(extra.sample)
  const changed = (before, after) => before.flatMap((value, i) => value === after[i] ? [] : [i + 1])
  assert.deepEqual(changed(inner, grooves(extra.sample, true)), [12])
  // Day 12's count badge sits at r=0.246 inside the outer sample band; updating 2 -> 3 changes day 12 only.
  assert.deepEqual(changed(outer, grooves(extra.sample, false)), [12])
  records.periods[0].endDate = '2026-06-06'
  const extended = await show(page, 'longer', { width, records })
  assert.deepEqual(changed(grooves(extra.sample, true), grooves(extended.sample, true)), [])
  assert.deepEqual(changed(grooves(extra.sample, false), grooves(extended.sample, false)), [1, 2, 3, 4, 5, 6])
  const tenRecords = jadeCalendar()
  for (let i = 3; i <= 10; i++) tenRecords.memories.push({ _id: `m-${i}`, date: '2026-06-12', note: `第${i}条` })
  const ten = await show(page, 'ten', { width, records: tenRecords })
  junePixels(ten.sample)
}

function junePixels(sample) {
  // The outer folds in plate 03 reach into the last clear band before the hearts.
  // Offset the sweep from both day centres and joins to avoid radial seams.
  let folds = 0, glints = 0, samples = 0
  for (let angle = 0.5; angle < 360; angle++) {
    for (let i = 0; i < 10; i++) {
      const [, green] = sample(angle, 0.258 + i * 0.002)
      if (green >= 70 && green < 165) folds++
      const [, rim] = sample(angle, 0.309 + i * 0.003)
      const [, next] = sample(angle, 0.311 + i * 0.003)
      if (Math.abs(rim - next) > 70) glints++
      samples++
    }
  }
  assert.ok(folds > samples * 0.13, `missing translucent folds at the rim: ${folds}/${samples}`)
  assert.ok(glints < samples * 0.08, `grooves overpower the weave: ${glints}/${samples}`)
  for (let angle = 0; angle < 360; angle += 12) {
    assert.equal(coral(sample(angle, 0.355)), angle <= 48, `period at ${angle}deg`)
    assert.equal(mint(sample(angle, 0.295)), [24, 132, 228].includes(angle), `heart at ${angle}deg`)
    assert.ok(!coral(sample(angle + 6, 0.355)) || angle < 48, 'coral over the month seam')
  }
  for (const angle of [6, 18, 30, 42]) assert.ok(coral(sample(angle, 0.355)), 'continuous June coverage')
}

async function main() {
  process.env.PLAYWRIGHT_BROWSERS_PATH = browsersPath(root)
  const browser = await local('playwright').chromium.launch({ headless: true })
  try {
    for (const width of [320, 375, 390, 430]) {
      const page = await browser.newPage({ viewport: { width, height: 800 }, deviceScaleFactor: ratio })
      const june = await show(page, 'june', { width })
      junePixels(june.sample)
      assert.equal(june.ticks, 30)
      assert.equal(await page.locator('.recap-copy-scope').textContent(), '含经期明细和欢乐时光正文')
      assert.equal(await page.locator('.copy-recap').textContent(), '复制整月小结')
      assert.equal(await page.locator('.copy-recap').getAttribute('aria-label'), '复制整月小结，含经期明细和欢乐时光正文')
      if (width <= 390) {
        const scope = await page.locator('.recap-copy-scope').boundingBox()
        const copy = await page.locator('.copy-recap').boundingBox()
        const body = await page.locator('.sheet-body').boundingBox()
        assert.ok(scope.y + scope.height <= copy.y + 1, `${width}px: copy scope sits cleanly above Copy`)
        assert.ok(copy.y + copy.height <= body.y + body.height + 1, `${width}px: the short monthly recap keeps Copy inside the sheet`)
      }
      assert.equal(june.labels.length, 30)
      assert.deepEqual(june.transition.map(item => item.duration), [280])
      const [from, to] = june.transition[0].transforms
      assert.ok(parseFloat(from.slice(6)) > 1 && to === 'scale(1)', `${from} to ${to}`)
      const reduced = await show(page, 'reduced', { width, reducedMotion: true, calendarDensity: 'compact' })
      assert.deepEqual(reduced.transition, [])
      junePixels(reduced.sample)
      await show(page, 'fallback', { width, failure: 'lost' })
      await show(page, 'partial', { width, records: { ...jadeCalendar(), periods: null } })
      const edge = await show(page, 'edge', { width, reducedMotion: true, records: {
        ...jadeCalendar(), today: '2026-06-30', periods: [
          { startDate: '2026-05-31', endDate: '2026-06-02' },
          { startDate: '2026-06-06', status: 'unknown-end' },
          { startDate: '2026-06-10', endDate: '2026-06-10' },
          { startDate: '2026-06-28', status: 'ongoing' }
        ]
      } })
      assert.ok(!coral(edge.sample(354, 0.355)), '1 and 30 must not touch')
      assert.ok(coral(edge.sample(60, 0.355)) && !coral(edge.sample(63, 0.355)), 'unknown end only marks its start')
      assert.ok(coral(edge.sample(345, 0.355)) && !coral(edge.sample(348, 0.355)), 'hollow ongoing endpoint')
      assert.ok(coral(edge.sample(105, 0.355)) && coral(edge.sample(111, 0.355)), 'completed single day spans both sides')
      const rows = await page.locator('.recap-highlight-period').evaluateAll(list => list.map(row => row.getAttribute('aria-label')))
      assert.match(rows[1], /6月6.日，结束日期不详/)
      assert.match(rows[2], /6月10.日，1.天/)
      assert.match(rows[3], /进行中，本月 3.天/)
      console.log(`${width}px June: 1-5, hearts at 24/132/228 degrees, month seam, three endpoint shapes and native labels`)
      if (width === 390) {
        await compareGrooves(page, width, june.sample)
        for (const [today, length] of [['2024-02-29', 29], ['2025-02-28', 28], ['2026-07-31', 31]]) {
          const records = { today, periods: [{ startDate: today, endDate: today }], memories: [{ date: today }] }
          const last = await show(page, `month-${length}`, { width, records, reducedMotion: true })
          assert.equal(last.ticks, length)
          assert.ok(coral(last.sample(360 - 360 / length, 0.355)))
          assert.ok(mint(last.sample(360 - 360 / length, 0.295)))
          assert.ok(!coral(last.sample(0, 0.355)))
        }
      }
      await page.close()
    }
  } finally { await browser.close() }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
