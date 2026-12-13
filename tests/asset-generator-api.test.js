const assert = require('node:assert/strict')
const { artworkSvg } = require('./tools/generateBrandAssets.cjs')
const { declarations } = require('./designTokens')
const test = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const jadeCalendar = require('./fixtures/jade-calendar.cjs')
const { createMiniProgram } = require('./helpers/miniProgram')
const { listed } = require('./helpers/recordPages')
const { workspaceRequire } = require('./tools/playwrightBrowsers.cjs')
const root = path.join(__dirname, '..')
const { Jimp } = workspaceRequire(root)('jimp-modern')

const noise = require('./tools/indexedBlueNoise.cjs')

test('jade icon and invite keep distinct coral and mint hearts inside a legible dial at preview size', async () => {
  for (const [file, width, centerY, radius] of [['app-icon.png', 48, 24, 19], ['invite-card.png', 250, 70, 59]]) {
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
  }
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

test('both ribbon marks share a light arch, an open centre and a luminous joined tip', async () => {
  for (const [file, cx, cy, radius] of [['app-icon.png', 512, 512, 410], ['invite-card.png', 500, 280, 236]]) {
    const { data, width } = (await Jimp.read(path.join(root, 'images', file))).bitmap
    const green = (x, y) => data[(Math.round(cy + y * radius) * width + Math.round(cx + x * radius)) * 4 + 1]
    for (const x of [-.04, 0, .04]) {
      assert.ok(green(x, -.49) > 110, `${file} top arch`)
      assert.ok(green(x, 0) < 65, `${file} open centre`)
      assert.ok(green(x, .52) > 110, `${file} joined tip`)
    }
  }
})

test('the crossed fold stays luminous and the horizontal threads extend beyond both lobes', async () => {
  // Sample patches of the finished PNGs. A hairline across the middle of a
  // patch should not pass as a full fan of threads, even if it is pure white.
  for (const [file, scale, centerX, centerY] of [['app-icon.png', 1, 512, 512], ['invite-card.png', .605, 500, 286]]) {
    const { data, width } = (await Jimp.read(path.join(root, 'images', file))).bitmap
    function meanChannel(x, y, w, h, channel) {
      const left = Math.round(centerX + (x - 512) * scale)
      const top = Math.round(centerY + (y - 512) * scale)
      const cols = Math.round(w * scale)
      const rows = Math.round(h * scale)
      let sum = 0
      for (let row = top; row < top + rows; row++) {
        for (let col = left; col < left + cols; col++) sum += data[(row * width + col) * 4 + channel]
      }
      return sum / (cols * rows)
    }
    assert.ok(meanChannel(490, 675, 44, 40, 1) > 180, `${file} dark centre fold`)
    assert.ok(meanChannel(64, 540, 20, 18, 0) > 90, `${file} missing coral fan`)
    assert.ok(meanChannel(940, 540, 20, 18, 1) > 90, `${file} missing mint fan`)
  }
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

test('asset noise exposes only the consumed dither and shared high-pass implementation', () => {
  assert.deepEqual(Object.keys(noise).sort(), ['addIndexedBlueNoise', 'highPass', 'inviteDitherProfile'])
  assert.equal(noise.highPass(2, 3, 2651000), noise.highPass(2, 3, 2651000))
  assert.notEqual(noise.highPass(2, 3, 2651000), noise.highPass(3, 3, 2651000))
})

test('invite artwork keeps its wording and title baseline while widening subtitle breathing room', () => {
  const artwork = artworkSvg(1000, 800)
  const palette = declarations('app.wxss', 'page')
  assert.ok(artwork.includes(`fill="${palette['--color-memory']}"`))
  assert.ok(artwork.includes(`stop-color="${palette['--aurora-pink']}"`))
  assert.ok(artwork.includes(`stop-color="${palette['--aurora-purple']}"`))
  assert.doesNotMatch(artworkSvg(1024, 1024, true), /<text\b/)
  const title = /<text x="500" y="(\d+)" text-anchor="middle" fill="(#[\dA-F]{6})"[^>]*font-size="66"[^>]*>美少女的日历<\/text>/.exec(artwork)
  const subtitle = /<text x="500" y="(\d+)" text-anchor="middle" fill="(#[\dA-F]{6})"[^>]*font-size="40"[^>]*>把这一份温柔，留给我们<\/text>/.exec(artwork)
  assert.ok(title && subtitle, 'the 250px preview needs a 16.5px title and 10px subtitle')
  assert.equal(title[2], palette['--text-primary'])
  assert.equal(subtitle[2], palette['--color-memory'])
  const visibleText = [...artwork.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/g)].map(match => match[1])
  assert.deepEqual(visibleText, ['美少女的日历', '把这一份温柔，留给我们'], 'artwork contains no room code, period wording or other text')
  assert.equal(Number(title[1]), 625, 'the main title baseline stays fixed')
  const baselineGap = Number(subtitle[1]) - Number(title[1])
  assert.ok(baselineGap >= 84, `title/subtitle baselines need at least 84px of breathing room, got ${baselineGap}`)
  assert.ok(Number(subtitle[1]) <= 735, 'the lowered subtitle stays inside the protected lettering field')
})

test('two waiting Rooms share one static PNG with both lines fully inside the protected field', async () => {
  const images = []
  for (const [roomCode, records, createdByMe] of [
    ['JADE01', jadeCalendar(), true],
    ['JADE02', { today: '2026-07-08', periods: [], memories: [{ _id: 'other', date: '2026-07-07' }] }, false]
  ]) {
    const app = createMiniProgram({ storage: { roomCode }, now: records.today + 'T12:00:00+08:00' })
    try {
      for (const collection of ['periods', 'memories']) {
        const rows = records[collection].map(item => ({ ...item, createdByMe, note: 'private-' + roomCode }))
        app.cloud.when({ name: 'dataOp', data: { action: 'list', collection } }).reply(listed(rows, 'waiting'))
      }
      const home = app.launch('/pages/index/index')
      await app.settle()
      const card = app.share(home)
      assert.equal(card.path, '/pages/bind/bind?roomCode=' + roomCode)
      assert.equal(card.imageUrl, '/images/invite-card.png')
      images.push(fs.readFileSync(path.join(root, card.imageUrl)))
    } finally {
      app.teardown()
    }
  }
  assert.ok(images[0].equals(images[1]), 'changing Room, author, notes and dates must not change artwork')
  const { data, width, height } = (await Jimp.read(images[0])).bitmap
  for (const [start, end, minWidth] of [[520, 655, 380], [655, height, 420]]) {
    let left = width
    let right = 0
    for (let y = start; y < end; y++) {
      for (let x = 0; x < width; x++) {
        if (data[(y * width + x) * 4 + 1] < 128) continue
        assert.ok(y >= 535 && y <= 750, 'lettering must not touch the dial or bottom edge')
        left = Math.min(left, x)
        right = Math.max(right, x)
      }
    }
    assert.ok(left >= 250 && right <= 750 && right - left >= minWidth,
      `unexpected lettering bounds at y=${start}: ${left}..${right}`)
  }
})

test('invite dither strengthens dark outer radial gradients and protects the revised lettering bounds', () => {
  const dark = [21, 20, 26]
  assert.deepEqual(
    noise.inviteDitherProfile(0, 0, 1000, 800, dark),
    { protected: false, threshold: 1.02 },
    'the darkest outer corner receives the full microdither strength'
  )
  assert.deepEqual(
    noise.inviteDitherProfile(500, 500, 1000, 800, dark),
    { protected: false, threshold: 1.1 },
    'the inner field keeps the original sparse threshold'
  )
  assert.deepEqual(
    noise.inviteDitherProfile(0, 0, 1000, 800, [255, 171, 159]),
    { protected: false, threshold: 1.1 },
    'bright brand colors do not receive the dark-gradient boost'
  )
  assert.deepEqual(
    noise.inviteDitherProfile(500, 735, 1000, 800, dark),
    { protected: true, threshold: null },
    'the lowered subtitle and its descenders stay free of palette shifts'
  )
  assert.deepEqual(
    noise.inviteDitherProfile(500, 300, 1000, 800, dark),
    { protected: true, threshold: null },
    'the interwoven hearts remain crisp'
  )
})
