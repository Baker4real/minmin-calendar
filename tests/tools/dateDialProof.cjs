// node tests/tools/dateDialProof.cjs -- offline real Chromium pixels, not a WeChat runtime capture.
const assert = require('node:assert/strict')
const path = require('node:path')
const { readSource } = require('../sourceFiles')
const { browsersPath, workspaceRequire } = require('./playwrightBrowsers.cjs')
const { dateDialSurface, dialMarkup } = require('./dateDialSurface.cjs')
const root = path.resolve(__dirname, '../..')
const requireLocal = workspaceRequire(root)
const { Jimp } = requireLocal('jimp-modern')
const output = path.join(root, '.scratch/date-dial')

const dates = [
  ['2026-06-03', '周三', 30, 36], ['2026-06-12', '周五', 30, 144], ['2026-06-20', '周六', 30, 240],
  ['2026-07-20', '周一', 31, 232.258], ['2025-02-28', '周五', 28, 360], ['2024-02-29', '周四', 29, 360]
]

async function collect([date, weekday, length, degrees], options = {}) {
  const first = date.slice(0, 8) + '22'
  const surface = await dateDialSurface({ ...options, now: first })
  try {
    await surface.tap('day-cell', { date })
    await surface.frame(280)
    const data = surface.data()
    assert.equal(data.selectedDate, date)
    const html = dialMarkup(data)
    assert.doesNotMatch(html, /合成私密标记|ROOM01|example-/)
    const result = { html, date, weekday, length, degrees, size: surface.canvas.width, commands: surface.commands.slice() }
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
  const lights = []
  for (let i = 0; i < 3600; i++) {
    const angle = i / 10
    if (green(angle, 0.45) > 190 && green(angle - 1.6, 0.45) > 190 && green(angle + 1.6, 0.45) > 190) lights.push(angle)
  }
  assert.ok(lights.length > 12 && lights.length < 50, date + ': expected a single pearl, samples ' + lights.length)
  const offset = lights.reduce((sum, angle) => sum + (angle - degrees + 540) % 360 - 180, 0) / lights.length
  assert.ok(Math.abs(offset) < 0.6, date + ': light offset ' + offset)
  for (const left of [0.21, 0.5]) {
    let bright = 0
    for (let y = 0.2; y < 0.61; y += 1 / size) {
      for (let x = left; x < left + 0.29; x += 1 / size) if (pixel(x, y) > 160) bright++
    }
    assert.ok(bright > 0.003 * size * size, date + ': unreadable digit at ' + left)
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
  await page.evaluate(async records => {
    await Promise.all(document.getAnimations().map(animation => animation.finished))
    document.querySelectorAll('.date-dial').forEach((dial, i) => {
      dial.addEventListener('click', e => { dial.dataset.target = e.target.tagName })
      const { commands, size } = records[i]
      if (!commands.length) return
      const canvas = dial.querySelector('canvas')
      canvas.width = canvas.height = size
      const ctx = canvas.getContext('2d')
      for (const [key, ...args] of commands) {
        if (key === '=') ctx[args[0]] = args[1]
        else ctx[key](...args)
      }
    })
  }, shots)
  const image = await Jimp.read(await page.screenshot({ path: path.join(output, name + '.png') }))
  for (const [i, shot] of shots.entries()) {
    const dial = page.locator('.date-dial').nth(i)
    const [year, month, day] = shot.date.split('-').map(Number)
    assert.equal(await dial.getAttribute('aria-label'), year + '年' + month + '月' + day + '日 ' + shot.weekday + '，查看详情')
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

async function main() {
  process.env.PLAYWRIGHT_BROWSERS_PATH = browsersPath(root)
  const browser = await requireLocal('playwright').chromium.launch({ headless: true })
  try {
    await proof(browser, 'dates', dates, 3)
    await proof(browser, 'native', dates, 3, { width: 320, height: 520, reducedMotion: true })
    const week = ['日', '一', '二', '三', '四', '五', '六']
    const figures = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 20, 30].map(day => [
      '2026-06-' + String(day).padStart(2, '0'), '周' + week[day % 7], 30, day * 12
    ])
    await proof(browser, 'digits', figures, 4, { width: 320, height: 520 })
  } finally { await browser.close() }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
