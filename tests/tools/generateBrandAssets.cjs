const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const { browsersPath, workspaceRequire } = require('./playwrightBrowsers.cjs')
const { addIndexedBlueNoise, highPass } = require('./indexedBlueNoise.cjs')
const { declarations } = require('../designTokens')
const { tabBar } = require('../../app.json')

const root = path.resolve(__dirname, '../..')
const out = path.join(root, '.scratch', 'brand-assets')
const checkOnly = process.argv.includes('--check')
const TRUECOLOR_LIMIT = 115 * 1024
const TRUECOLOR_MEDIA_LIMIT = 180 * 1024
const QUANTIZED_LIMIT = 95 * 1024
const PACKAGE_MEDIA_LIMIT = 200 * 1024
const ICON_FILES = ['calendar', 'calendar_active', 'list', 'list_active', 'settings', 'settings_active']
  .map(name => `images/${name}.png`)

const theme = declarations('app.wxss', 'page')
const coral = theme['--aurora-pink']
const mint = theme['--color-memory']
const pearl = theme['--text-primary']
const { Jimp } = workspaceRequire(root)('jimp-modern')

const HEART = 'M 0 82 C -11 69 -82 19 -82 -34 C -82 -76 -28 -92 0 -50 C 28 -92 82 -76 82 -34 C 82 19 11 69 0 82 Z'

function heart(id, color, side, applicationIcon) {
  // A broad strand survives the app launcher. The card has room for finer, separate threads.
  const strand = applicationIcon ? 11 : 7
  return `
    <linearGradient id="${id}-silk" x1="0" y1="0" x2=".25" y2="1">
      <stop stop-color="${color}"/>
      <stop offset=".26" stop-color="${pearl}"/>
      <stop offset=".48" stop-color="${color}"/>
      <stop offset="1" stop-color="${color}"/>
    </linearGradient>
    <g id="${id}" transform="translate(${side * 57} 6) rotate(${side * 6})"
        fill="none" stroke="${color}" stroke-linejoin="round">
      <path d="${HEART}" stroke="${theme['--aurora-bg']}" stroke-width="${strand + 18}"/>
      <path d="${HEART}" stroke="url(#${id}-silk)" stroke-width="${strand + 10}"/>
      <path d="${HEART}" stroke="${theme['--aurora-bg']}" stroke-width="${strand + 6}"/>
      <path d="${HEART}" stroke-width="${strand}"/>
    </g>`
}

function dial(applicationIcon) {
  const marks = Array.from({ length: 31 }, (_, i) => {
    const major = i === 0 || i === 8 || i === 23
    const length = major ? 22 : 14
    const weight = applicationIcon ? 9 : 4
    return `<path transform="rotate(${360 * i / 31})" d="M0 -208 v${length}" stroke-width="${weight}" stroke-opacity="${major ? 1 : .72}"/>`
  })
  return `<g stroke="${pearl}" stroke-linecap="round">${marks.join('')}</g>`
}

function artworkSvg(width, height, applicationIcon = false) {
  const transform = applicationIcon ? 'translate(512 512) scale(2.05)' : 'translate(500 280)'
  const lettering = applicationIcon ? '' : `
    <text x="500" y="625" text-anchor="middle" fill="${pearl}"
      font-family="Microsoft YaHei, PingFang SC, sans-serif" font-size="66" font-weight="600">美少女的日历</text>
    <text x="500" y="716" text-anchor="middle" fill="${mint}"
      font-family="Microsoft YaHei, PingFang SC, sans-serif" font-size="40" font-weight="400">把这一份温柔，留给我们</text>`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <defs>
      ${heart('mint', mint, 1, applicationIcon)}
      ${heart('coral', coral, -1, applicationIcon)}
      <clipPath id="lower-crossing"><rect x="-160" y="0" width="320" height="110"/></clipPath>
    </defs>
    <g transform="${transform}">
      ${dial(applicationIcon)}
      <use href="#mint"/>
      <use href="#coral"/>
      <use href="#mint" clip-path="url(#lower-crossing)"/>
    </g>
    ${lettering}
  </svg>`
}

function hexRgb(hex) {
  assert.match(hex, /^#[0-9a-f]{6}$/i)
  const value = Number.parseInt(hex.slice(1), 16)
  return [(value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff]
}

function createBackground(width, height, seed, withNoise) {
  const image = new Jimp({ width, height })
  const top = hexRgb(theme['--aurora-mid'])
  const middle = hexRgb(theme['--aurora-bg'])
  const bottom = hexRgb(theme['--aurora-bg2'])
  for (let y = 0; y < height; y++) {
    const t = y / (height - 1)
    const from = t < .7 ? top : middle
    const to = t < .7 ? middle : bottom
    const fraction = t < .7 ? t / .7 : (t - .7) / .3
    const color = from.map((value, channel) => Math.round(value + (to[channel] - value) * fraction))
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

async function renderArtwork(browser, width, height, applicationIcon = false, withNoise = true) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 })
  try {
    await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;width:${width}px;height:${height}px;overflow:hidden;background:transparent}svg{display:block}</style></head><body>${artworkSvg(width, height, applicationIcon)}</body></html>`)
    await page.evaluate(() => document.fonts.ready)
    const screenshot = await page.screenshot({ type: 'png', omitBackground: true })
    const overlay = await Jimp.read(screenshot)
    const image = createBackground(width, height, applicationIcon ? 2651024 : 2651000, withNoise)
    compositeOver(image, overlay)
    return image.getBuffer('image/png', { colorType: 2, deflateLevel: 9, deflateStrategy: 3 })
  } finally {
    await page.close()
  }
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

function quantizeInvite(smoothCandidate) {
  const input = path.join(out, 'invite-card-smooth.png')
  const palette = path.join(out, 'invite-palette.png')
  const baseOutput = path.join(out, 'invite-card-quantized-base.png')
  const output = path.join(out, 'invite-card-quantized.png')
  fs.writeFileSync(input, smoothCandidate)
  const common = ['-hide_banner', '-loglevel', 'error', '-y']
  execFileSync('ffmpeg', [...common, '-i', input, '-vf', 'palettegen=max_colors=256:stats_mode=full', '-frames:v', '1', palette], { stdio: ['ignore', 'ignore', 'inherit'] })
  execFileSync('ffmpeg', [...common, '-i', input, '-i', palette, '-lavfi', 'paletteuse=dither=floyd_steinberg:diff_mode=rectangle', '-frames:v', '1', '-compression_level', '9', '-pred', 'mixed', baseOutput], { stdio: ['ignore', 'ignore', 'inherit'] })
  const result = addIndexedBlueNoise(fs.readFileSync(baseOutput))
  fs.writeFileSync(output, result.bytes)
  return result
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
  let candidate
  let smoothCandidate
  let appIcon
  try {
    candidate = await renderArtwork(browser, 1000, 800)
    smoothCandidate = await renderArtwork(browser, 1000, 800, false, false)
    appIcon = await renderArtwork(browser, 1024, 1024, true)
  } finally {
    await browser.close()
  }
  fs.writeFileSync(path.join(out, 'invite-card-24bit.png'), candidate)
  fs.writeFileSync(path.join(out, 'app-icon-24bit.png'), appIcon)
  generated.set('images/app-icon.png', appIcon)

  const prospectiveMediaTotal = inviteSize => inviteSize + ICON_FILES.reduce((sum, rel) => sum + generated.get(rel).length, 0)
  const truecolorMediaTotal = prospectiveMediaTotal(candidate.length)
  let invite = candidate
  let selection = '24-bit RGB'
  let noiseStats = null
  if (candidate.length > TRUECOLOR_LIMIT || truecolorMediaTotal > TRUECOLOR_MEDIA_LIMIT) {
    const quantized = quantizeInvite(smoothCandidate)
    invite = quantized.bytes
    noiseStats = quantized.stats
    selection = '256-color Floyd-Steinberg error diffusion with indexed blue-noise microdither'
  }
  const quantizedMediaTotal = prospectiveMediaTotal(invite.length)
  assert.ok(invite.length <= (selection === '24-bit RGB' ? TRUECOLOR_LIMIT : QUANTIZED_LIMIT), `selected invite exceeds its D1 limit: ${invite.length} B`)
  assert.ok(quantizedMediaTotal < PACKAGE_MEDIA_LIMIT, `packaged media exceeds 200 KB: ${quantizedMediaTotal} B`)
  generated.set('images/invite-card.png', invite)

  if (!checkOnly) {
    for (const [rel, bytes] of generated) fs.writeFileSync(path.join(root, rel), bytes)
  }
  const report = {
    mode: checkOnly ? 'check' : 'write',
    selection,
    truecolorBytes: candidate.length,
    truecolorMediaTotal,
    inviteBytes: invite.length,
    packagedMediaTotal: quantizedMediaTotal,
    quantizedBytes: selection === '24-bit RGB' ? null : invite.length,
    indexedBlueNoise: noiseStats,
    files: [...generated].map(([rel, bytes]) => ({ rel, bytes: bytes.length, sha256: require('node:crypto').createHash('sha256').update(bytes).digest('hex') }))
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
