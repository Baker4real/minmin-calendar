const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { browsersPath, workspaceRequire } = require('./playwrightBrowsers.cjs')
const { highPass } = require('./indexedBlueNoise.cjs')
const { declarations } = require('../designTokens')
const { tabBar } = require('../../app.json')

const root = path.resolve(__dirname, '../..')
const out = path.join(root, '.scratch', 'brand-assets')
const checkOnly = process.argv.includes('--check')
const PACKAGE_MEDIA_LIMIT = 200 * 1024
const ICON_FILES = ['calendar', 'calendar_active', 'list', 'list_active', 'settings', 'settings_active']
  .map(name => `images/${name}.png`)

const theme = declarations('app.wxss', 'page')
const coral = theme['--aurora-pink']
const mint = theme['--color-memory']
const pearl = theme['--text-primary']
const { Jimp } = workspaceRequire(root)('jimp-modern')

const { ribbonSvg } = require('./jadeRibbon.cjs')
const colors = { coral, mint, pearl }

function artworkSvg(width = 1024, height = 1024) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <g transform="">${ribbonSvg(colors, 'icon')}</g>
  </svg>`
}

function hexRgb(hex) {
  assert.match(hex, /^#[0-9a-f]{6}$/i)
  const value = Number.parseInt(hex.slice(1), 16)
  return [(value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff]
}

function createBackground(width, height, seed, withNoise) {
  const image = new Jimp({ width, height })
  const color = hexRgb('#0C2724')
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 4
      image.bitmap.data.set(color, offset)
      image.bitmap.data[offset + 3] = 255
    }
  }
  if (withNoise) addBlueNoise(image.bitmap, seed)
  return image
}

function compositeOver(background, overlay) {
  const { width, height, data } = background.bitmap
  for (let i = 0; i < width * height; i++) {
    const offset = i * 4
    const alpha = overlay.bitmap.data[offset + 3] / 255
    if (alpha === 0) continue
    for (let channel = 0; channel < 3; channel++) {
      data[offset + channel] = Math.round(overlay.bitmap.data[offset + channel] * alpha + data[offset + channel] * (1 - alpha))
    }
    data[offset + 3] = 255
  }
}

async function renderSvg(browser, width, height, svg) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 })
  try {
    await page.setContent(`<!doctype html><meta charset="utf-8"><style>body{margin:0}svg{display:block}</style>${svg}`)
    await page.evaluate(() => document.fonts.ready)
    return await page.screenshot({ type: 'png', omitBackground: true })
  } finally {
    await page.close()
  }
}

async function renderAppIcon(browser, width, height, withNoise = true) {
  const overlay = await Jimp.read(await renderSvg(browser, width, height, artworkSvg(width, height)))
  const image = createBackground(width, height, 2651024, withNoise)
  compositeOver(image, overlay)
  return image.getBuffer('image/png', { colorType: 2, deflateLevel: 9, deflateStrategy: 3 })
}

// Zero-mean high-pass noise removes low-frequency clumps. Its RMS is about one percent of 255.
function addBlueNoise(bitmap, seed) {
  const { width, height, data } = bitmap
  const source = Buffer.from(data)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const noise = highPass(x, y, seed)
      const delta = Math.round((noise - 0.0) * 4.2)
      const offset = (y * width + x) * 4
      for (let channel = 0; channel < 3; channel++) {
        data[offset + channel] = Math.max(0, Math.min(255, source[offset + channel] + delta))
      }
      data[offset + 3] = 255
    }
  }
}

function smoothstep(min, max, value) {
  const t = Math.max(0, Math.min(1, (value - min) / (max - min)))
  return t * t * (3 - 2 * t)
}

function roundedBoxDistance(x, y, cx, cy, halfWidth, halfHeight, radius) {
  const qx = Math.abs(x - cx) - halfWidth + radius
  const qy = Math.abs(y - cy) - halfHeight + radius
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius
}

function capsuleDistance(x, y, x1, y1, x2, y2) {
  const vx = x2 - x1
  const vy = y2 - y1
  const t = Math.max(0, Math.min(1, ((x - x1) * vx + (y - y1) * vy) / (vx * vx + vy * vy)))
  return Math.hypot(x - (x1 + t * vx), y - (y1 + t * vy))
}

// Half-strokes in the 108px source. A separate optical weight for each symbol
// keeps the fine calendar grid open and the shorter list strokes equally legible.
function iconPixel(kind, x, y, selected) {
  if (kind === 'calendar') {
    const stroke = selected ? 3.75 : 2.75
    const frame = Math.abs(roundedBoxDistance(x, y, 54, 57, 34, 32, 12)) <= stroke
    const divider = capsuleDistance(x, y, 23, 44, 85, 44) <= stroke
    const leftRing = capsuleDistance(x, y, 37, 15, 37, 32) <= stroke
    const rightRing = capsuleDistance(x, y, 71, 15, 71, 32) <= stroke
    const dateSquares = [43, 65].some(cx => [59, 74].some(cy => roundedBoxDistance(x, y, cx, cy, stroke + 1, stroke, 2) <= 0))
    return frame || divider || leftRing || rightRing || dateSquares
  }
  if (kind === 'list') {
    const stroke = selected ? 5.25 : 4
    for (const rowY of [25, 54, 83]) {
      if (Math.hypot(x - 18, y - rowY) <= (selected ? 7.5 : 7)) return true
      if (capsuleDistance(x, y, 37, rowY, rowY === 83 ? 84 : 93, rowY) <= stroke) return true
    }
    return false
  }
  const dx = x - 54
  const dy = y - 54
  const radius = Math.hypot(dx, dy)
  const angle = Math.atan2(dy, dx)
  const lobe = smoothstep(0.12, 0.88, 0.5 - 0.5 * Math.cos(angle * 6))
  const stroke = selected ? 4.8 : 3.4
  return Math.abs(radius - (32 + 9 * lobe)) <= stroke || Math.abs(radius - 13) <= stroke - .5
}

async function renderIcon(kind, selected) {
  // The 108px deliverable is 3x the 36px logical icon. scale=4 is only the
  // internal 4x4 coverage grid per output pixel, not a 432px delivered asset.
  const scale = 4
  const size = 108
  const high = size * scale
  const hex = selected ? tabBar.selectedColor : tabBar.color
  const color = Number.parseInt(hex.slice(1), 16)
  const rgba = {
    r: (color >>> 16) & 0xff,
    g: (color >>> 8) & 0xff,
    b: color & 0xff
  }
  const image = new Jimp({ width: size, height: size, color: 0x00000000 })
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let coverage = 0
      for (let sy = 0; sy < scale; sy++) {
        for (let sx = 0; sx < scale; sx++) {
          if (iconPixel(kind, x + (sx + 0.5) / scale, y + (sy + 0.5) / scale, selected)) coverage++
        }
      }
      const offset = (y * size + x) * 4
      image.bitmap.data[offset] = rgba.r
      image.bitmap.data[offset + 1] = rgba.g
      image.bitmap.data[offset + 2] = rgba.b
      image.bitmap.data[offset + 3] = Math.round(coverage * 255 / (scale * scale))
    }
  }
  assert.equal(high, 432)
  return image.getBuffer('image/png', { colorType: 6, deflateLevel: 9, deflateStrategy: 3 })
}

async function main() {
  fs.mkdirSync(out, { recursive: true })
  process.env.PLAYWRIGHT_BROWSERS_PATH = browsersPath(root)
  const { chromium } = workspaceRequire(root)('playwright')
  const generated = new Map()
  for (const name of ['calendar', 'list', 'settings']) {
    generated.set(`images/${name}.png`, await renderIcon(name, false))
    generated.set(`images/${name}_active.png`, await renderIcon(name, true))
  }
  const browser = await chromium.launch({ headless: true })
  let appIcon
  try {
    appIcon = await renderAppIcon(browser, 1024, 1024)
    const ribbon = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="400" viewBox="-32 87 1088 850">${ribbonSvg(colors)}</svg>`
    const mark = await Jimp.read(await renderSvg(browser, 512, 400, ribbon))
    mark.quantize({ colors: 256, imageQuantization: 'nearest' })
    generated.set('images/brand-ribbon.png', await mark.getBuffer('image/png', { colorType: 6, deflateLevel: 9 }))
  } finally {
    await browser.close()
  }
  fs.writeFileSync(path.join(out, 'app-icon-24bit.png'), appIcon)
  generated.set('images/app-icon.png', appIcon)

  const packagedMediaTotal = generated.get('images/brand-ribbon.png').length +
    ICON_FILES.reduce((sum, rel) => sum + generated.get(rel).length, 0)
  assert.ok(packagedMediaTotal < PACKAGE_MEDIA_LIMIT, `packaged media exceeds 200 KB: ${packagedMediaTotal} B`)

  if (!checkOnly) {
    for (const [rel, bytes] of generated) fs.writeFileSync(path.join(root, rel), bytes)
  }
  const report = {
    mode: checkOnly ? 'check' : 'write',
    packagedMediaTotal,
    files: [...generated].map(([rel, bytes]) => ({ rel, bytes: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex') }))
  }
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n')
  if (checkOnly) {
    for (const [rel, bytes] of generated) {
      assert.ok(fs.readFileSync(path.join(root, rel)).equals(bytes), `${rel} is not reproducible from the committed generator`)
    }
  }
  console.log(JSON.stringify(report, null, 2))
}

module.exports = { artworkSvg }
if (require.main === module) main().catch(error => {
  console.error(error)
  process.exitCode = 1
})
