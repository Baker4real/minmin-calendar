// Shared offline Playwright proof harness: WXSS rewriting, rpx->px conversion,
// HTML document shell assembly, Chromium launch, packaged artwork & contrast checks.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { readSource } = require('../sourceFiles')
const { contrastRatio } = require('../contrast')
const { browsersPath, workspaceRequire } = require('./playwrightBrowsers.cjs')
const root = path.resolve(__dirname, '../..')

let cachedJimp = null

function loadJimp() {
  if (!cachedJimp) cachedJimp = workspaceRequire(root)('jimp-modern').Jimp
  return cachedJimp
}

function rewritePageSelector(wxss) {
  return String(wxss).replace(/^page\s*\{/gm, 'body {')
}

function rpxToPx(text, width) {
  assert.ok(Number.isFinite(width) && width > 0, `proof viewport width must be positive, got ${width}`)
  return String(text).replace(/(-?(?:\d+\.?\d*|\.\d+))rpx/g, (_, n) => `${Number(n) * width / 750}px`)
}

function loadProofWxss(files) {
  assert.ok(Array.isArray(files) && files.length > 0, 'loadProofWxss requires a non-empty array of WXSS paths')
  return rewritePageSelector(
    files.map(file => readSource(path.isAbsolute(file) ? file : path.join(root, file), 'utf8')).join('\n')
  )
}

function compileProofCss(filesOrWxss, width) {
  const base = Array.isArray(filesOrWxss) ? loadProofWxss(filesOrWxss) : rewritePageSelector(filesOrWxss)
  return rpxToPx(base, width)
}

function buildProofDocument({ css = '', resetCss = '', overrideCss = '', body = '', doctype = true } = {}) {
  const prefix = doctype ? '<!doctype html>' : ''
  return `${prefix}<style>body{margin:0}${resetCss}${css}${overrideCss}</style>${body}`
}

function launchProofBrowser(options = {}) {
  process.env.PLAYWRIGHT_BROWSERS_PATH = browsersPath(root)
  return workspaceRequire(root)('playwright').chromium.launch({ headless: true, ...options })
}

async function withProofBrowser(work, options = {}) {
  const browser = await launchProofBrowser(options)
  try {
    return await work(browser)
  } finally {
    await browser.close()
  }
}

function readBrandWxml(file) {
  const ribbon = fs.readFileSync(path.join(root, 'images/brand-ribbon.png')).toString('base64')
  return readSource(file).replaceAll('/images/brand-ribbon.png', 'data:image/png;base64,' + ribbon)
}

// Sample currentColor and the composited surface at the same point, including translucent tracks.
async function checkTextContrast(locator) {
  const Jimp = loadJimp()
  const original = await locator.evaluate(node => {
    const style = node.getAttribute('style')
    node.style.webkitTextFillColor = 'transparent'
    return style
  })
  const sample = async () => {
    const image = await Jimp.read(await locator.screenshot())
    const color = image.getPixelColor(Math.floor(image.width / 2), Math.floor(image.height / 2))
    return '#' + (color >>> 8).toString(16).padStart(6, '0')
  }
  const ground = await sample()
  await locator.evaluate(node => { node.style.boxShadow = 'inset 0 0 0 100vw currentColor' })
  const ink = await sample()
  await locator.evaluate((node, style) => style === null ? node.removeAttribute('style') : node.setAttribute('style', style), original)
  const ratio = contrastRatio(ink, ground)
  assert.ok(ratio >= 4.5, `${locator}: ${ink} on ${ground} gives ${ratio}:1`)
  return ratio
}

async function checkSegment(track, tone) {
  const choice = track.locator('[aria-checked=true]')
  const thumb = await track.locator('.segment-thumb').boundingBox()
  const box = await choice.boundingBox()
  for (const key of ['x', 'y', 'width', 'height']) {
    assert.ok(Math.abs(box[key] - thumb[key]) < 1, `${tone} thumb misses selected option: ${key}`)
  }
  const appearance = () => choice.evaluate(node => {
    const thumb = getComputedStyle(node.parentElement.querySelector('.segment-thumb'))
    const option = getComputedStyle(node)
    return { ink: option.color, fill: option.backgroundColor, border: option.borderColor, transform: option.transform,
      thumbFill: thumb.backgroundColor, thumbBorder: thumb.borderColor }
  })
  const idle = await appearance()
  const restingRatio = await checkTextContrast(choice)
  const hover = await choice.getAttribute('hover-class')
  assert.ok(hover, 'selected option needs native pressed feedback')
  let pressed
  try {
    await choice.evaluate((node, name) => node.classList.add(name), hover)
    pressed = await appearance()
    assert.notEqual(pressed.fill, idle.fill)
    const pressedRatio = await checkTextContrast(choice)
    console.log(`${tone} ${track}: contrast ${restingRatio.toFixed(2)}:1, pressed ${pressedRatio.toFixed(2)}:1`)
  } finally {
    await choice.evaluate((node, name) => node.classList.remove(name), hover)
  }
  assert.deepEqual(await appearance(), idle, 'releasing the selected option must restore its resting appearance')
  assert.equal(await checkTextContrast(choice), restingRatio)
  const colors = [idle.ink, idle.thumbFill, idle.thumbBorder, pressed.ink, pressed.fill, pressed.border]
  for (const color of colors) {
    const [red, green] = color.match(/\d+/g).map(Number)
    assert.ok(tone === 'mint' ? green > red : red > green, `${tone} selection changes tone when pressed: ${colors}`)
  }
}

module.exports = {
  readBrandWxml,
  checkSegment,
  checkTextContrast,
  rewritePageSelector,
  rpxToPx,
  loadProofWxss,
  compileProofCss,
  buildProofDocument,
  launchProofBrowser,
  withProofBrowser,
  loadJimp
}
