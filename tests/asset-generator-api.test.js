const assert = require('node:assert/strict')
const { artworkSvg } = require('./tools/generateBrandAssets.cjs')
const { declarations } = require('./designTokens')
const test = require('node:test')

const noise = require('./tools/indexedBlueNoise.cjs')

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
  const title = /<text x="500" y="(\d+)" text-anchor="middle" fill="#FFFFFF"[\s\S]*?font-size="66"[\s\S]*?>美少女的日历<\/text>/.exec(artwork)
  const subtitle = /<text x="500" y="(\d+)" text-anchor="middle" fill="(#[\dA-F]{6})"[^>]*font-size="31"[^>]*>把这一份温柔，留给我们<\/text>/.exec(artwork)
  assert.ok(title && subtitle, 'the approved invitation wording and type sizes stay in the offline SVG')
  assert.equal(subtitle[2], palette['--color-memory'])
  const visibleText = [...artwork.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/g)].map(match => match[1])
  assert.deepEqual(visibleText, ['美少女的日历', '把这一份温柔，留给我们'], 'artwork contains no room code, period wording or other text')
  assert.equal(Number(title[1]), 625, 'the main title baseline stays fixed')
  const baselineGap = Number(subtitle[1]) - Number(title[1])
  assert.ok(baselineGap >= 84, `title/subtitle baselines need at least 84px of breathing room, got ${baselineGap}`)
  assert.ok(Number(subtitle[1]) <= 735, 'the lowered subtitle stays inside the protected lettering field')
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
    'the glass hearts remain crisp'
  )
})
