const assert = require('node:assert/strict')
const { artworkSvg } = require('./tools/generateBrandAssets.cjs')
const { declarations } = require('./designTokens')
const test = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const { workspaceRequire } = require('./tools/playwrightBrowsers.cjs')
const root = path.join(__dirname, '..')
const { Jimp } = workspaceRequire(root)('jimp-modern')

const noise = require('./tools/indexedBlueNoise.cjs')

test('jade app icon keeps distinct coral and mint hearts inside a legible dial at preview size', async () => {
  const file = 'app-icon.png'
  const width = 48
  const centerY = 24
  const radius = 19
  const image = await Jimp.read(path.join(root, 'images', file))
  const { data } = image.resize({ w: width }).bitmap
  let coral = 0
  let mint = 0
  const crossing = [0, 0]
  let touching = 0
  const ticks = new Set()
  for (let y = 0; y < centerY + radius + 2; y++) {
    for (let x = 0; x < width; x++) {
      const dx = x + .5 - width / 2
      const dy = y + .5 - centerY
      const distance = Math.hypot(dx, dy) / radius
      const offset = (y * width + x) * 4
      const [r, g, b] = data.subarray(offset, offset + 3)
      if (distance < .8 && dx < 0 && r > 110 && r > g + 20) coral++
      if (distance < .8 && dx > 0 && g > 110 && g > r + 30 && b > r + 15) mint++
      // The ribbon crosses the dial at the sides only. Leave the caps clear.
      if (distance >= .81 && distance < .85 && Math.abs(dy) > .74 * radius && Math.max(r, g, b) > 90) touching++
      if (Math.abs(dy) < radius * .22 && Math.abs(dx) > radius &&
        (dx < 0 ? r > g + 20 && r > 100 : g > r + 20 && g > 100)) crossing[dx < 0 ? 0 : 1]++
      if (distance >= .86 && distance <= 1.05 && g > 90) {
        ticks.add(Math.floor((Math.atan2(dy, dx) + Math.PI) * 8 / Math.PI))
      }
    }
  }
  assert.ok(coral >= radius && mint >= radius, file + ': coral=' + coral + ', mint=' + mint)
  assert.equal(ticks.size, 16, file + ' needs visible dial marks all around the pair')
  assert.equal(touching, 0, file + ' needs clear space above and below the pair')
  assert.ok(crossing.every(count => count >= Math.floor(radius / 3)), `${file} should cross both sides of the dial, got ${crossing}`)
})

test('the full-size app icon has narrow dial highlights without bright blocks', async () => {
  const { data, width, height } = (await Jimp.read(path.join(root, 'images/app-icon.png'))).bitmap
  // The upper and lower fifths contain the exposed, nearly vertical ticks.
  // Bound their horizontal footprint separately from the 48px preview test.
  for (const start of [0, Math.ceil(height * .8)]) {
    let widest = 0
    for (let y = start; y < start + Math.floor(height / 5); y++) {
      let run = 0
      for (let x = 0; x < width; x++) {
        run = data[(y * width + x) * 4 + 1] > 110 ? run + 1 : 0
        widest = Math.max(widest, run)
      }
    }
    assert.ok(widest > 0 && widest <= 16, `dial highlight spans ${widest}px`)
  }
})

test('the app icon ribbon mark keeps a light arch, an open centre and a luminous joined tip', async () => {
  const file = 'app-icon.png'
  const cx = 512
  const cy = 512
  const radius = 410
  const { data, width } = (await Jimp.read(path.join(root, 'images', file))).bitmap
  const green = (x, y) => data[(Math.round(cy + y * radius) * width + Math.round(cx + x * radius)) * 4 + 1]
  for (const x of [-.04, 0, .04]) {
    assert.ok(green(x, -.49) > 110, `${file} top arch`)
    assert.ok(green(x, 0) < 65, `${file} open centre`)
    assert.ok(green(x, .52) > 110, `${file} joined tip`)
  }
})

test('the app icon crossed fold stays luminous and the horizontal threads extend beyond both lobes', async () => {
  // Sample patches of the finished PNG. A hairline across the middle of a
  // patch should not pass as a full fan of threads, even if it is pure white.
  const file = 'app-icon.png'
  const { data, width } = (await Jimp.read(path.join(root, 'images', file))).bitmap
  function meanChannel(x, y, w, h, channel) {
    let sum = 0
    for (let row = y; row < y + h; row++) {
      for (let col = x; col < x + w; col++) sum += data[(row * width + col) * 4 + channel]
    }
    return sum / (w * h)
  }
  assert.ok(meanChannel(490, 675, 44, 40, 1) > 180, `${file} dark centre fold`)
  assert.ok(meanChannel(64, 540, 20, 18, 0) > 90, `${file} missing coral fan`)
  assert.ok(meanChannel(940, 540, 20, 18, 1) > 90, `${file} missing mint fan`)
})

test('the shared ribbon leaves the centre transparent and keeps translucent threads on both sides', async () => {
  const { data, width, height } = (await Jimp.read(path.join(root, 'images/brand-ribbon.png'))).bitmap
  assert.deepEqual([width, height], [512, 400])
  assert.equal(data[(200 * width + 256) * 4 + 3], 0)
  for (const start of [24, 386]) {
    const translucent = new Set()
    for (let x = start; x < start + 102; x++) {
      const alpha = data[(190 * width + x) * 4 + 3]
      if (alpha > 0 && alpha < 255) translucent.add(alpha)
    }
    assert.ok(translucent.size >= 8, 'each ribbon needs a graded, translucent fold')
  }
})

test('asset noise exposes only the consumed shared high-pass implementation', () => {
  assert.deepEqual(Object.keys(noise).sort(), ['highPass'])
  assert.equal(noise.highPass(2, 3, 2651024), noise.highPass(2, 3, 2651024))
  assert.notEqual(noise.highPass(2, 3, 2651024), noise.highPass(3, 3, 2651024))
})

test('brand artwork generator renders only text-free application icon SVG and no invite card exists', () => {
  const artwork = artworkSvg(1024, 1024)
  const palette = declarations('app.wxss', 'page')
  assert.ok(artwork.includes(`stop-color="${palette['--aurora-pink']}"`))
  assert.ok(artwork.includes(`stop-color="${palette['--aurora-purple']}"`))
  assert.doesNotMatch(artwork, /<text\b/)
  assert.doesNotMatch(artwork, /留给我们|邀请/)
  assert.equal(fs.existsSync(path.join(root, 'images/invite-card.png')), false)
})
