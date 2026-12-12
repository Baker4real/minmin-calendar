// Offline check of the actual welcome fragment, including the space the hearts take from the copy.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { readSource } = require('../sourceFiles')
const { browsersPath, workspaceRequire } = require('./playwrightBrowsers.cjs')

const root = path.resolve(__dirname, '../..')
const read = file => readSource(path.join(root, file), 'utf8')
const css = (read('app.wxss') + read('pages/index/index.wxss')).replace(/^page\s*\{/gm, 'body {')
const slot = read('pages/index/index.wxml').match(/<view class="welcome-slot">[\s\S]*?<\/view>\s*<\/view>\s*<\/view>/)[0]
const out = path.join(root, '.scratch', 'partner-welcome')

async function sample(page, time, reduced) {
  const result = await page.evaluate(({ time, reduced }) => {
    const pair = document.querySelector('.welcome-pair')
    const bar = document.querySelector('.partner-welcome')
    const animations = pair.getAnimations({ subtree: true })
    if (animations.length !== (reduced ? 0 : 2)) throw Error('unexpected moving hearts: ' + animations.length)
    for (const animation of animations) {
      const timing = animation.effect.getTiming()
      if (timing.iterations !== 1 || timing.delay !== 0) throw Error('delayed or looping welcome')
      animation.pause()
      animation.currentTime = timing.duration * time
    }
    const rect = bar.getBoundingClientRect()
    const range = document.createRange()
    range.selectNodeContents(bar)
    const lines = [...range.getClientRects()]
    const hearts = [...pair.children].map(node => {
      if (!getComputedStyle(node).backgroundImage.includes('data:image/svg+xml')) throw Error('missing outline')
      const heart = node.getBoundingClientRect()
      const hit = document.elementFromPoint(heart.x + heart.width / 2, heart.y + heart.height / 2)
      if (hit !== bar) throw Error('heart blocks legend')
      if (heart.left < rect.left || heart.right > lines[0].left) throw Error('heart crosses the text or edge')
      return heart.x
    })
    return { hearts, lines: lines.length, height: rect.height }
  }, { time, reduced })
  assert.equal(result.lines, 2)
  assert.ok(Math.abs(result.height - 103.2 * page.viewportSize().width / 750) < 1, 'welcome exceeds its ledger')
  const file = page.viewportSize().width + '-' + (reduced ? 'reduced' : time) + '.png'
  await page.locator('.welcome-slot').screenshot({ path: path.join(out, file) })
  return result.hearts
}

async function main() {
  fs.mkdirSync(out, { recursive: true })
  process.env.PLAYWRIGHT_BROWSERS_PATH = browsersPath(root)
  const browser = await workspaceRequire(root)('playwright').chromium.launch({ headless: true })
  try {
    for (const width of [320, 375, 390, 430]) {
      const page = await browser.newPage({ viewport: { width, height: 200 } })
      const style = css.replace(/(-?[\d.]+)rpx/g, (_, n) => n * width / 750 + 'px')
      await page.setContent('<style>body{margin:0;background:#0A1B1B}view{display:block}' + style + '</style><div class="content">' + slot + '</div>')
      const start = await sample(page, 0, false)
      const middle = await sample(page, 0.25, false)
      const end = await sample(page, 1, false)
      assert.ok(start[0] < middle[0] && middle[0] < end[0] && end[0] < end[1])
      assert.ok(start[1] > middle[1] && middle[1] > end[1])
      await page.emulateMedia({ reducedMotion: 'reduce' })
      assert.deepEqual(await sample(page, 1, true), end)
      console.log(width, 'two lines, both hearts hit legend, inward positions:', start, middle, end, 'reduced = end')
      await page.close()
    }
  } finally {
    await browser.close()
  }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
