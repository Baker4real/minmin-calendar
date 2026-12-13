const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')

const { contrastRatio } = require('./contrast')
const { workspaceRequire } = require('./tools/playwrightBrowsers.cjs')
const root = path.join(__dirname, '..')
const { Jimp } = workspaceRequire(root)('jimp-modern')

const appJson = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', 'app.json'), 'utf8')
)

const TAB_CANVAS = '#0A1B1B'
const SELECTED_ROSE = '#FFAB9F'

test('unselected tab text meets 4.5:1 against the tab canvas', () => {
  assert.equal(appJson.tabBar.backgroundColor, TAB_CANVAS)
  assert.equal(appJson.window.navigationBarBackgroundColor, TAB_CANVAS)
  assert.equal(appJson.window.backgroundColor, TAB_CANVAS)
  assert.equal(appJson.tabBar.color, '#B1C9C1')
  assert.deepEqual(appJson.tabBar.list.map(({ pagePath, text }) => [pagePath, text]), [
    ['pages/index/index', '首页'], ['pages/period/period', '记录'], ['pages/settings/settings', '设置']
  ])
  for (const { pagePath } of appJson.tabBar.list) {
    const config = JSON.parse(fs.readFileSync(path.join(__dirname, '..', pagePath + '.json'), 'utf8'))
    assert.equal(config.backgroundColor ?? appJson.window.backgroundColor, TAB_CANVAS, pagePath)
    assert.equal(config.navigationStyle ?? appJson.window.navigationStyle, 'custom', pagePath)
  }
  assert.ok(
    contrastRatio(appJson.tabBar.color, TAB_CANVAS) >= 4.5,
    `tabBar.color ${appJson.tabBar.color} on ${TAB_CANVAS} must be at least 4.5:1`
  )
})

test('selected tab color stays rose', () => {
  assert.equal(appJson.tabBar.selectedColor, SELECTED_ROSE)
  assert.ok(contrastRatio(appJson.tabBar.selectedColor, TAB_CANVAS) >= 4.5)
})

test('selected tab icons gain visible stroke weight without relying on color at 24 and 36 px', async () => {
  for (const { iconPath, selectedIconPath } of appJson.tabBar.list) {
    const idle = await Jimp.read(path.join(root, iconPath))
    const active = await Jimp.read(path.join(root, selectedIconPath))
    for (const size of [24, 36]) {
      const ink = image => {
        const { data } = image.clone().resize({ w: size, h: size }).bitmap
        let pixels = 0
        for (let i = 3; i < data.length; i += 4) if (data[i] >= 128) pixels++
        return pixels
      }
      const normal = ink(idle)
      const selected = ink(active)
      assert.ok(normal > 0 && selected >= normal * 1.2,
        iconPath + ' at ' + size + 'px: ' + normal + ' vs ' + selected + ' visible pixels')
    }
  }
})
