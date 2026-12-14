// node tests/tools/dateDialProof.cjs -- offline real Chromium pixels, not a WeChat runtime capture.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { readSource } = require('../sourceFiles')
const { browsersPath, workspaceRequire } = require('./playwrightBrowsers.cjs')
const { dateDialSurface, dialMarkup, paintDials } = require('./dateDialSurface.cjs')
const root = path.resolve(__dirname, '../..')
const requireLocal = workspaceRequire(root)
const { Jimp } = requireLocal('jimp-modern')
const output = path.join(root, '.scratch/date-dial')

const dates = [
  ['2026-06-03', '周三', 30, 36, '详情与补记'], ['2026-06-12', '周五', 30, 144, '详情与补记'], ['2026-06-20', '周六', 30, 240, '详情与补记'],
  ['2026-07-20', '周一', 31, 232.258, '补记这一天'], ['2025-02-28', '周五', 28, 360, '查看日期说明'], ['2024-02-29', '周四', 29, 360, '查看日期说明']
]

async function collect([date, weekday, length, degrees, actionLabel], options = {}) {
  const first = date.slice(0, 8) + '22'
  const surface = await dateDialSurface({ ...options, now: first })
  try {
    await surface.tap('day-cell', { date })
    await surface.frame(280)
    const data = surface.data()
    assert.equal(data.selectedDate, date)
    const html = dialMarkup(data)
    assert.doesNotMatch(html, /合成私密标记|ROOM01|example-/)
    const result = { html, date, weekday, length, degrees, actionLabel, size: surface.canvas.width, commands: surface.commands.slice() }
    await surface.tap('date-dial')
    assert.equal(surface.data().dayActionsMounted, true)
    return result
  } finally { surface.app.teardown() }
}

// Sample the final composited screenshot, not the angle declarations or canvas alpha.
function checkRing(image, { date, length, degrees, commands }, rect, digits = date.slice(-2)) {
  const { data, width } = image.bitmap
  assert.equal(rect.width, rect.height)
  const size = rect.width * 3
  function pixel(u, v) {
    const x = Math.floor(rect.x * 3 + size * u)
    const y = Math.floor(rect.y * 3 + size * v)
    return data[(y * width + x) * 4 + 1]
  }
  function green(angle, radius) {
    const theta = angle * Math.PI / 180
    return pixel(0.5 + radius * Math.sin(theta), 0.5 - radius * Math.cos(theta))
  }
  const day = Number(date.slice(-2))
  for (let index = 1; index <= length; index++) {
    const center = (index - 0.5) * 360 / length
    const peak = radius => Math.max(...[-0.5, -0.25, 0, 0.25, 0.5].map(offset => green(center + offset, radius)))
    assert.ok(peak(0.44) > 105, date + ': missing division ' + index)
    assert.equal(peak(0.465) > 175, index <= day, date + ': wrong lit division ' + index)
  }
  // A bent silk tick has ink on opposite sides of the radial centre line.
  // Stay clear of the selected day's pearl and its dark rim, even on day one.
  const tick = (day === 1 ? 2.5 : 0.5) * 360 / length
  for (const side of [-1, 1]) {
    const wing = Array.from({ length: 35 }, (_, i) => green(tick + side * 2.3, 0.394 + i * 0.002))
    assert.ok(Math.max(...wing) > 130, date + ': missing curved tick wing ' + side)
  }
  const lights = []
  for (let i = 0; i < 3600; i++) {
    const angle = i / 10
    if (green(angle, 0.45) > 190 && green(angle - 1.6, 0.45) > 190 && green(angle + 1.6, 0.45) > 190) lights.push(angle)
  }
  assert.ok(lights.length > 12 && lights.length < 50, date + ': expected a single pearl, samples ' + lights.length)
  const offset = lights.reduce((sum, angle) => sum + (angle - degrees + 540) % 360 - 180, 0) / lights.length
  assert.ok(Math.abs(offset) < 0.6, date + ': light offset ' + offset)
  for (const left of [0.21, 0.5]) {
    let bright = 0, coral = 0, mint = 0, pearl = 0
    for (let y = 0.2; y < 0.61; y += 1 / size) {
      for (let x = left; x < left + 0.29; x += 1 / size) {
        const p = (Math.floor(rect.y * 3 + size * y) * width + Math.floor(rect.x * 3 + size * x)) * 4
        const [r, g, b] = data.subarray(p, p + 3)
        if (g > 160) bright++
        if (r > g + 10 && g > b && r > 115 && b > 80) coral++
        if (g > r + 22 && b > r + 9 && g > 130) mint++
        if (Math.min(r, g, b) > 185) pearl++
      }
    }
    assert.ok(bright > 0.003 * size * size, date + ': unreadable digit at ' + left)
    // Each silk figure in plate 01 has a warm reflection, a cool one and a bright ridge.
    if (commands.length) {
      assert.ok(Math.min(coral, mint, pearl) > 0.001 * size * size,
        `${date}: missing silk reflections at ${left}: coral ${coral}, mint ${mint}, pearl ${pearl}`)
    }
  }
  // Plate 01: the trunk and diagonal are broad translucent ribbons. Ignore the
  // silhouette and count abrupt jumps inside the material, across both digits.
  if (commands.length && digits === '12') {
    for (const left of [0.21, 0.5]) {
      let interior = 0, jumps = 0, middle = 0
      for (let y = 0.4; y < 0.52; y += 1 / size) {
        const row = []
        for (let x = left; x < left + 0.29; x += 1 / size) row.push(pixel(x, y))
        const first = row.findIndex(g => g > 98)
        const last = row.findLastIndex(g => g > 98)
        for (let i = first + 2; i < last; i++) {
          interior++
          if (Math.abs(row[i] - row[i - 1]) > 32) jumps++
          if (row[i] >= 98 && row[i] < 175) middle++
        }
      }
      assert.ok(interior > 0.004 * size * size && middle > interior * 0.35 && jumps < interior * 0.05,
        `${date}: broken silk at ${left}: ${interior} interior samples, ${middle} midtones, ${jumps} jumps`)
    }
  }
  // The four shoulders and the waist distinguish the figures in the acceptance dates.
  // Probe the finished pixels, independent of path coordinates and the native label.
  const shapes = {
    0: '11110', 1: '00001', 2: '01001', 3: '01011', 8: '11111', 9: '11011'
  }
  if (commands.length) [...digits].forEach((digit, index) => {
    if (!shapes[digit]) return
    function inkAt(cx, cy) {
      for (let x = cx - 0.018; x < cx + 0.018; x += 1 / size) {
        for (let y = cy - 0.016; y < cy + 0.016; y += 1 / size) {
          if (pixel(x + 0.285 * index, y) > 165) return 1
        }
      }
      return 0
    }
    const signature = [inkAt(0.28, 0.37), inkAt(0.44, 0.37), inkAt(0.26, 0.49), inkAt(0.44, 0.49), inkAt(0.36, 0.41)].join('')
    assert.equal(signature, shapes[digit], date + ': unexpected contour for ' + digit + ': ' + signature)
  })
  return (degrees + offset).toFixed(2)
}

async function proof(browser, name, cases, columns, options = {}) {
  const css = ['app.wxss', 'pages/index/index.wxss'].map(file => readSource(path.join(root, file)))
    .join('\n').replace(/^page\s*\{/gm, 'body {').replace(/(\d+(?:\.\d+)?)rpx/g, (_, n) => String(n * (options.width || 390) / 750) + 'px')
  const rows = Math.ceil(cases.length / columns)
  const page = await browser.newPage({ viewport: { width: columns * 204, height: rows * 204 }, deviceScaleFactor: 3 })
  const shots = []
  for (const sample of cases) shots.push(await collect(sample, options))
  const markup = shots.map(shot => shot.html).join('')
  await page.setContent('<style>body{margin:0}' + css + '.content{display:grid;grid-template-columns:repeat(' + columns + ',204px);grid-auto-rows:204px;padding:0}</style><div class="page"><div class="content">' + markup + '</div></div>')
  await page.evaluate(paintDials, shots)
  await page.evaluate(async () => {
    await Promise.all(document.getAnimations().map(animation => animation.finished))
    document.querySelectorAll('.date-dial').forEach(dial => {
      dial.addEventListener('click', e => { dial.dataset.target = e.target.tagName })
    })
  })
  const image = await Jimp.read(await page.screenshot({ path: path.join(output, name + '.png') }))
  for (const [i, shot] of shots.entries()) {
    const dial = page.locator('.date-dial').nth(i)
    const [year, month, day] = shot.date.split('-').map(Number)
    assert.equal(await dial.getAttribute('aria-label'), year + '年' + month + '月' + day + '日 ' + shot.weekday + '，' + shot.actionLabel)
    assert.equal(await dial.locator('.dial-weekday').innerText(), shot.weekday)
    const rect = await dial.boundingBox()
    const angle = checkRing(image, shot, rect)
    if (name === 'dates' && i === 0) {
      assert.throws(() => checkRing(image, shot, rect, '20'), /unexpected contour/)
      assert.throws(() => checkRing(image, { ...shot, degrees: 24 }, rect), /light offset/)
      assert.throws(() => checkRing(image, { ...shot, date: '2026-06-02' }, rect), /wrong lit division/)
    }
    if (!shot.commands.length) assert.equal(await dial.locator('.dial-number').innerText(), shot.date.slice(-2))
    await page.mouse.click(rect.x + rect.width / 2, rect.y + rect.height / 2)
    assert.equal(await dial.getAttribute('data-target'), 'BUTTON', 'canvas blocked the button')
    console.log(name, shot.date, shot.weekday, day + '/' + shot.length, angle + 'deg')
  }
  await page.close()
}

// Measure rendered digit ink strictly inside the inner ring (r <= 0.345) and above the weekday row.
function measureDigitInk(image, rect) {
  const { data, width } = image.bitmap
  const size = rect.width * 3
  let minY = Infinity, maxY = -Infinity, minX = Infinity, maxX = -Infinity
  for (let py = Math.floor(rect.y * 3 + size * 0.15); py < Math.floor(rect.y * 3 + size * 0.64); py++) {
    for (let px = Math.floor(rect.x * 3 + size * 0.15); px < Math.floor(rect.x * 3 + size * 0.85); px++) {
      const vx = (px - rect.x * 3) / size
      const vy = (py - rect.y * 3) / size
      if (Math.hypot(vx - 0.5, vy - 0.5) > 0.345) continue
      const offset = (py * width + px) * 4
      const ink = Math.max(data[offset], data[offset + 1])
      if (ink > 110) {
        if (vy < minY) minY = vy
        if (vy > maxY) maxY = vy
        if (vx < minX) minX = vx
        if (vx > maxX) maxX = vx
      }
    }
  }
  assert.ok(Number.isFinite(minY) && Number.isFinite(maxY), 'expected visible digit ink inside the dial')
  return {
    top: minY,
    bottom: maxY,
    centerY: (minY + maxY) / 2,
    height: maxY - minY,
    centerX: (minX + maxX) / 2,
    width: maxX - minX
  }
}

async function proofParity(browser, label, options) {
  const parityDates = [
    ['2026-06-03', '周三', 30, 36, '详情与补记'],
    ['2026-06-12', '周五', 30, 144, '详情与补记'],
    ['2026-06-20', '周六', 30, 240, '详情与补记'],
    ['2026-06-28', '周日', 30, 336, '查看日期说明'],
    ['2024-02-29', '周四', 29, 360, '查看日期说明']
  ]
  const css = ['app.wxss', 'pages/index/index.wxss'].map(file => readSource(path.join(root, file)))
    .join('\n').replace(/^page\s*\{/gm, 'body {').replace(/(\d+(?:\.\d+)?)rpx/g, (_, n) => String(n * options.width / 750) + 'px')
  const canvasShots = []
  const nativeShots = []
  for (const sample of parityDates) {
    canvasShots.push(await collect(sample, { ...options, reducedMotion: false }))
    nativeShots.push(await collect(sample, { ...options, reducedMotion: true }))
  }
  const columns = parityDates.length
  const page = await browser.newPage({ viewport: { width: columns * 204, height: 2 * 204 }, deviceScaleFactor: 3 })
  try {
    const allShots = [...canvasShots, ...nativeShots]
    const markup = allShots.map(shot => shot.html).join('')
    await page.setContent('<style>body{margin:0}' + css + '.content{display:grid;grid-template-columns:repeat(' + columns + ',204px);grid-auto-rows:204px;padding:0}</style><div class="page"><div class="content">' + markup + '</div></div>')
    await page.evaluate(paintDials, allShots)
    await page.evaluate(async () => {
      await Promise.all(document.getAnimations().map(animation => animation.finished))
    })
    fs.mkdirSync(output, { recursive: true })
    const image = await Jimp.read(await page.screenshot({ path: path.join(output, 'parity-' + label + '.png') }))
    for (let i = 0; i < columns; i++) {
      const canvasDial = page.locator('.date-dial').nth(i)
      const nativeDial = page.locator('.date-dial').nth(columns + i)
      const canvasRect = await canvasDial.boundingBox()
      const nativeRect = await nativeDial.boundingBox()
      const weekdayRect = await nativeDial.locator('.dial-weekday').boundingBox()
      const canvasInk = measureDigitInk(image, canvasRect)
      const nativeInk = measureDigitInk(image, nativeRect)
      const weekdayTop = (weekdayRect.y - nativeRect.y) / nativeRect.height
      const dCenter = Math.abs(nativeInk.centerY - canvasInk.centerY)
      const dHeight = Math.abs(nativeInk.height - canvasInk.height)
      assert.ok(dCenter <= 0.025,
        `${label} ${parityDates[i][0]}: native centerY ${(nativeInk.centerY * 100).toFixed(2)}% drifted from canvas ${(canvasInk.centerY * 100).toFixed(2)}% (diff ${(dCenter * 100).toFixed(2)}%)`)
      assert.ok(dHeight <= 0.035,
        `${label} ${parityDates[i][0]}: native height ${(nativeInk.height * 100).toFixed(2)}% drifted from canvas ${(canvasInk.height * 100).toFixed(2)}% (diff ${(dHeight * 100).toFixed(2)}%)`)
      assert.ok(Math.abs(nativeInk.centerX - canvasInk.centerX) <= 0.03,
        `${label} ${parityDates[i][0]}: native centerX ${(nativeInk.centerX * 100).toFixed(2)}% drifted from canvas ${(canvasInk.centerX * 100).toFixed(2)}%`)
      assert.ok(nativeInk.bottom < weekdayTop - 0.01,
        `${label} ${parityDates[i][0]}: native bottom ${(nativeInk.bottom * 100).toFixed(2)}% crowds weekday top ${(weekdayTop * 100).toFixed(2)}%`)
      console.log(`parity-${label}`, parityDates[i][0],
        `canvas(ctr=${(canvasInk.centerY * 100).toFixed(1)}%,h=${(canvasInk.height * 100).toFixed(1)}%)`,
        `native(ctr=${(nativeInk.centerY * 100).toFixed(1)}%,h=${(nativeInk.height * 100).toFixed(1)}%)`,
        `dCtr=${(dCenter * 100).toFixed(2)}%`, `dH=${(dHeight * 100).toFixed(2)}%`)
    }
  } finally { await page.close() }
}

async function main() {
  fs.mkdirSync(output, { recursive: true })
  process.env.PLAYWRIGHT_BROWSERS_PATH = browsersPath(root)
  const browser = await requireLocal('playwright').chromium.launch({ headless: true })
  try {
    await proof(browser, 'dates', dates, 3)
    await proof(browser, 'native', dates, 3, { width: 320, height: 520, reducedMotion: true })
    const week = ['日', '一', '二', '三', '四', '五', '六']
    const figures = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 20, 30].map(day => [
      '2026-06-' + String(day).padStart(2, '0'),
      '周' + week[day % 7],
      30,
      day * 12,
      day > 22 ? '查看日期说明' : (day <= 5 || day === 20) ? '详情与补记' : '补记这一天'
    ])
    await proof(browser, 'digits', figures, 4, { width: 320, height: 520 })
    await proofParity(browser, '390x932', { width: 390, height: 932 })
    await proofParity(browser, '390x844', { width: 390, height: 844 })
    await proofParity(browser, '320x520', { width: 320, height: 520 })
  } finally { await browser.close() }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
