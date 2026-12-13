// Offline CSS proof with synthetic data only. Native tab switching and capsule geometry still need WeChat.
const assert = require('node:assert/strict')
const path = require('node:path')
const { readSource } = require('../sourceFiles')
const { contrastRatio } = require('../contrast')
const { browsersPath, workspaceRequire } = require('./playwrightBrowsers.cjs')

const root = path.resolve(__dirname, '../..')
const requireLocal = workspaceRequire(root)
const { Jimp } = requireLocal('jimp-modern')
const css = ['app.wxss', 'pages/index/index.wxss', 'pages/period/period.wxss', 'pages/settings/settings.wxss']
  .map(file => readSource(path.join(root, file), 'utf8')).join('\n').replace(/^page\s*\{/gm, 'body {')

// The small currentColor patch samples actual paint, including ancestor opacity, without font antialiasing.
const fixture = `
<div class="page">
  <div class="nav-bar header-gradient">
    <div class="nav-tool"><div class="nav-tool-surface" data-ink>图例</div></div>
    <div class="nav-title" data-ink>记录</div>
  </div>
  <main class="content">
    <div class="cycle-card glass-surface">
      <div class="cycle-stats">
        <div class="cycle-item"><div class="cycle-label" data-ink>平均周期</div>
          <div class="cycle-value"><span class="cycle-num">11</span><span class="cycle-unit">天</span></div>
        </div>
        <div class="cycle-item"><span class="day-num">11</span></div>
      </div>
    </div>
    <div class="quick-actions">
      <div class="quick-btn button-primary"><span class="quick-text" data-ink>记经期</span></div>
      <div class="quick-ghost-surface"><div class="quick-btn btn-ghost button-outline"><span class="quick-text" data-ink>记欢乐时光</span></div></div>
    </div>
    <div class="btn-premium button-primary" data-ink>保存</div>
    <div class="btn-premium loading button-primary" data-ink>保存中</div>
    <div class="btn-danger loading button-danger" data-ink>删除中</div>
    <div class="menu-item"><div class="menu-text" data-ink>重新同步房间</div></div>
    <div class="menu-item danger button-danger"><div class="menu-text" data-ink>解除绑定</div></div>
    <div class="room-credential-ticket">
      <span class="room-code-value">111111</span>
      <div class="copy-btn button-primary"><span class="copy-btn-surface" data-ink>复制</span></div>
    </div>
    <div class="sync-pill sync-open syncing"><div class="sync-dot"></div><span class="sync-text" data-ink>同步中</span></div>
  </main>
</div>`

async function check(page, width, blur) {
  const style = css.replace(/(-?[\d.]+)rpx/g, (_, n) => n * width / 750 + 'px')
  const simulated = blur ? style : style.replace(/@supports [^{]*backdrop-filter[^{]*\{/g, '@supports (unknown-effect: unsupported) {')
  await page.setContent('<style>' + simulated + `
    body { margin: 0; --safe-top: 44px; --nav-bar-height: 88px; --capsule-right: 96px; }
    main.content { padding-top: 100px; }
    [data-ink] { position: relative; }
    [data-ink] > i { position: absolute; inset: 50% auto auto 50%; width: 4px; height: 4px; background: currentColor; }
  </style>` + fixture)
  const probes = await page.evaluate(expected => {
    const navbar = getComputedStyle(document.querySelector('.header-gradient'))
    if (navbar.backdropFilter !== (expected ? 'blur(14px)' : 'none')) throw Error('unexpected blur mode')
    if (!expected && navbar.backgroundColor !== 'rgb(10, 27, 27)') throw Error('missing opaque fallback')
    const bounds = () => ['.day-num', '.cycle-num', '.cycle-unit', '.copy-btn', '.btn-ghost'].map(selector => {
      const { x, width } = document.querySelector(selector).getBoundingClientRect()
      return [x, width]
    })
    const before = bounds()
    for (const node of document.querySelectorAll('.day-num, .cycle-num, .room-code-value')) {
      node.textContent = node.textContent.replaceAll('1', '8')
    }
    if (JSON.stringify(before) !== JSON.stringify(bounds())) throw Error('numeric layout shifted')
    for (const selector of ['.btn-premium', '.btn-danger']) {
      const button = document.querySelector(selector + '.loading')
      button.classList.add(selector.slice(1) + '-hover')
      for (const state of ['disabled', 'loading']) {
        button.classList.remove('disabled', 'loading')
        button.classList.add(state)
        if (getComputedStyle(button).transform !== 'none') throw Error('inert button scaled: ' + selector + state)
      }
    }
    return [...document.querySelectorAll('[data-ink], .sync-dot')].map(element => {
      const dot = element.matches('.sync-dot')
      const probe = dot ? element : element.appendChild(document.createElement('i'))
      const rect = probe.getBoundingClientRect()
      if (!rect.width || !rect.height || rect.top < 0 || rect.bottom > innerHeight) throw Error('invalid paint probe: ' + element.className)
      return { name: element.className, x: Math.floor(rect.x + rect.width / 2), y: Math.floor(rect.y + rect.height / 2), dot }
    })
  }, blur)
  const ink = await Jimp.read(await page.screenshot())
  await page.addStyleTag({ content: '[data-ink] { color: transparent !important; } .sync-dot { visibility: hidden; }' })
  const ground = await Jimp.read(await page.screenshot())
  const ratios = probes.map(({ name, x, y, dot }) => {
    const sample = image => '#' + (image.getPixelColor(x, y) >>> 8).toString(16).padStart(6, '0')
    const ratio = contrastRatio(sample(ink), sample(ground))
    assert.ok(ratio >= (dot ? 3 : 4.5), JSON.stringify({ width, blur, name, ratio }))
    return { name, dot, ratio }
  })
  assert.ok(ratios.some(row => row.dot) && ratios.some(row => !row.dot))
  const min = dot => Math.min(...ratios.filter(row => row.dot === dot).map(row => row.ratio)).toFixed(2)
  console.log({ width, blur, textMin: min(false), dotMin: min(true), stableDigits: true })
}

async function main() {
  process.env.PLAYWRIGHT_BROWSERS_PATH = browsersPath(root)
  const browser = await requireLocal('playwright').chromium.launch({ headless: true })
  try {
    for (const width of [320, 375, 390, 430]) {
      const page = await browser.newPage({ viewport: { width, height: 932 }, reducedMotion: 'reduce' })
      for (const blur of [false, true]) await check(page, width, blur)
      await page.close()
    }
  } finally {
    await browser.close()
  }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
