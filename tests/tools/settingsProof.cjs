// The native tab bar owns the bottom inset. Replay only the remaining app viewport.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { createMiniProgram } = require('../helpers/miniProgram')
const { tapExport } = require('../helpers/settingsExport')
const { readSource } = require('../sourceFiles')
const { readBrandWxml, checkSegment, checkTextContrast } = require('./jadePageProof.cjs')
const { renderWxmlAttribute } = require('../wxmlTemplate')
const { browsersPath, workspaceRequire } = require('./playwrightBrowsers.cjs')

const root = path.resolve(__dirname, '../..')
const out = path.join(root, '.scratch', 'settings')
const css = (readSource('app.wxss') + readSource('pages/settings/settings.wxss')).replace(/^page\s*\{/gm, 'body {')
const source = readBrandWxml('pages/settings/settings.wxml')
const start = source.indexOf('<view class="page safe-top')
const end = source.indexOf('<view wx:if="{{helpMounted}}"')
assert.ok(start >= 0 && end > start, 'expected real settings content before the shared sheets')
const markup = source.slice(start, end) + '</view>'

function inspect(state) {
  for (const node of document.querySelectorAll('[wx\\:if], [wx\\:elif]')) {
    if (['', 'false', '0'].includes(node.getAttribute('wx:if') ?? node.getAttribute('wx:elif'))) node.remove()
  }
  const el = selector => document.querySelector(selector)
  const box = selector => el(selector).getBoundingClientRect()
  const check = (ok, message) => { if (!ok) throw Error(innerWidth + ' ' + state + ': ' + message) }
  scrollTo(0, 0)
  const bound = state === 'waiting' || state === 'paired'
  const busy = state === 'resyncing'
  check(box('.nav-bar').bottom <= box('.content').top + 1, 'navbar overlap')
  check(document.documentElement.scrollWidth <= innerWidth, 'horizontal overflow')
  const display = { waiting: 'WW8M2W', paired: 'WW8M2W', unbound: '未绑定', failure: '同步失败，请重试', resyncing: '正在重新同步…' }
  check(el('.room-code-value').textContent === display[state], 'wrong credential')
  check(!!el('[open-type=share]') === (state === 'waiting'), 'wrong invite state')
  check(!!el('[bindtap=copyRoomCode]') === bound && !!el('[bindtap=unbind]') === bound, 'wrong room actions')
  check(!!el('[bindtap=goBind]') === (!bound && !busy) && !!el('[bindtap=retryRoomResolve]') === (!bound && !busy), 'wrong recovery actions')
  const checked = el('[aria-checked=true]')
  check(checked.dataset.density === (state === 'paired' ? 'full' : 'compact'), 'wrong density')
  const tick = checked.querySelector('.density-check')
  check(tick && tick.getBoundingClientRect().width > 0 && document.querySelectorAll('.density-check').length === 1, 'missing standalone checkmark')
  if (state === 'paired') {
    check(el('.brand-ribbon') && box('.brand-ribbon').width > innerWidth / 3, 'room pair mark missing')
    check(box('.brand-ribbon').left > box('.copy-btn').right, 'copy button overlaps the pair mark')
    for (const action of ['clearData', 'exportData', 'openHelp', 'unbind']) {
      const item = el('[bindtap=' + action + ']')
      check(item.querySelector('.menu-text').getBoundingClientRect().left - item.getBoundingClientRect().left > innerWidth / 12, 'missing action icon: ' + action)
    }
  }
  const hits = []
  const densityHeights = {}
  for (const control of document.querySelectorAll('.content [bindtap], .content [open-type]')) {
    control.scrollIntoView({ block: 'center' })
    const rect = control.getBoundingClientRect()
    const name = control.getAttribute('aria-label')
    const disabled = busy && control.matches('.menu-item:not([bindtap=openHelp])')
    check((control.getAttribute('aria-disabled') === 'true') === disabled, name + ' disabled state')
    check(rect.height >= 88 * innerWidth / 750 - 0.1 && rect.width >= 88 * innerWidth / 750 - 0.1, name + ' too small')
    if (control.matches('.density-option')) {
      densityHeights[control.dataset.density] = rect.height
      check(rect.height >= 44, name + ' below 44px: ' + rect.height)
    }
    check(rect.top >= box('.nav-bar').bottom && rect.bottom <= innerHeight, name + ' clipped')
    const y = rect.top + rect.height / 2
    for (const x of [rect.left + 2, rect.left + rect.width / 2, rect.right - 2]) {
      check(control.contains(document.elementFromPoint(x, y)) === !disabled, name + ' hit mismatch')
      hits.push({ name, x, y, scrollY, disabled })
    }
  }
  scrollTo(0, document.documentElement.scrollHeight)
  const version = box('.settings-version')
  check(version.top >= box('[bindtap=openHelp]').bottom && version.bottom <= innerHeight, 'version hidden')
  const last = bound ? box('[bindtap=unbind]') : version
  if (bound) {
    check(box('.danger-title').top - box('.non-interactive').bottom >= 48 * innerWidth / 750 - 0.1, 'danger gap')
    check(last.top >= box('.danger-title').bottom, 'danger label overlap')
  }
  const clearance = innerHeight - last.bottom
  const bottomPadding = parseFloat(getComputedStyle(el('.content')).paddingBottom)
  check(bottomPadding >= 32 * innerWidth / 750 - 0.1, 'missing bottom padding')
  check(clearance >= bottomPadding - 1, 'last row clipped by tab bar: ' + clearance)
  return { scrollY, clearance, densityHeights, hits }
}

async function replay(browser, width, height, results) {
  const safeBottom = width >= 390 ? 34 : 0
  const windowHeight = height - 50 - safeBottom
  const page = await browser.newPage({ viewport: { width, height: windowHeight }, reducedMotion: 'reduce' })
  const windowInfo = { windowWidth: width, windowHeight, screenWidth: width, screenHeight: height, safeArea: { top: 44, bottom: height - safeBottom } }
  const app = createMiniProgram({ windowInfo })
  try {
    const style = css.replace(/([\d.]+)rpx/g, (_, n) => n * width / 750 + 'px')
    for (const state of ['waiting', 'paired', 'unbound', 'failure', 'resyncing']) {
      const request = app.cloud.when('getMyRoom')
      if (state === 'failure') request.reject(new Error('network down'))
      else request.reply({ code: 0, room: state === 'unbound' ? null : { roomCode: 'WW8M2W', status: state } })
      const settings = app.launch('/pages/settings/settings')
      await app.settle()
      if (state === 'paired') await app.dispatch(settings, 'setCalendarDensity', { currentTarget: { dataset: { density: 'full' } } })
      if (state === 'unbound') await app.dispatch(settings, 'setCalendarDensity', { currentTarget: { dataset: { density: 'compact' } } })
      let resync
      let lookup
      if (state === 'resyncing') {
        lookup = request.defer()
        resync = app.dispatch(settings, 'clearData')
        await app.settle()
        await app.dispatch(settings, 'onConfirmationAction', { currentTarget: { dataset: { action: 'confirm' } } })
        await app.advance(200)
      }
      await app.settle()
      const html = renderWxmlAttribute(markup, {
        title: '设置', variant: 'placeholder', syncStatusMounted: false, syncStatusPhase: '', syncStatusText: '',
        refreshing: false, showPairMark: false, pageHidden: false, ...app.rendered(settings)
      })
      await page.setContent('<!doctype html><style>body{margin:0}view{display:block}button{font:inherit;border:0}' + style + '</style>' + html)
      const metrics = await page.evaluate(inspect, state)
      const file = width + '-' + state
      await page.screenshot({ path: path.join(out, file + '-bottom.png') })
      await page.evaluate(() => scrollTo(0, 0))
      await page.screenshot({ path: path.join(out, file + '.png') })
      if (state === 'waiting' || state === 'paired') {
        await checkSegment(page.locator('.density-control'), 'mint')
        metrics.badgeContrast = await checkTextContrast(page.locator('.room-member-badge'))
      }
      if (state === 'paired') {
        async function verifyConfirmation({ open, expectedButtons, screenshotName, expectDanger, expectPrimary }) {
          const pending = open()
          await app.settle()
          const data = app.rendered(settings)
          assert.equal(data.confirmationHasDanger, expectDanger, `${screenshotName} confirmationHasDanger`)
          assert.equal(app.tabBar.visible, false, 'the confirmation covers the native tab bar')
          await page.setViewportSize({ width, height })
          const panel = source.match(/<view wx:if="\{\{confirmationMounted\}\}"[\s\S]*?<\/scroll-view>\s*<\/view>\s*<\/view>\s*<\/view>/)[0]
          const sheet = panel.replace(/<block wx:for="\{\{confirmationActions\}\}"[^>]*>([\s\S]*?)<\/block>/, (_, options) => {
            const buttons = options.match(/<view .*?<\/view>/g)
            return data.confirmationActions.map(item =>
              renderWxmlAttribute(buttons[item.kind === 'danger' ? 0 : item.kind === 'primary' ? 1 : 2], { item })
            ).join('')
          }).replace(/<text wx:if="[^"]*"[^>]*>[^<]*<\/text>/g, '')
          await page.locator('.page').evaluate((root, fragment) => root.insertAdjacentHTML('beforeend', fragment),
            renderWxmlAttribute(sheet, { ...data, sheetDrag: {}, sheetPhase: data.confirmationPhase, sheetCovered: false }))
          const host = page.locator('.sheet-host').last()
          const buttons = host.locator('.confirmation-action')
          assert.deepEqual(await buttons.allTextContents(), expectedButtons)
          assert.equal(await host.locator('.btn-danger').count(), expectDanger ? 1 : 0, `${screenshotName} danger action count`)
          assert.equal(await host.locator('.btn-premium').count(), expectPrimary ? 1 : 0, `${screenshotName} primary action count`)
          assert.equal(await host.locator('.confirmation-danger-actions').count(), expectDanger ? 1 : 0, `${screenshotName} danger actions class`)
          const cancelContrast = await checkTextContrast(buttons.last())
          const leadContrast = await checkTextContrast(buttons.first())
          if (expectDanger) {
            const cancelStyle = await buttons.last().evaluate(node => {
              const s = getComputedStyle(node)
              return { color: s.color, backgroundColor: s.backgroundColor, borderColor: s.borderColor }
            })
            assert.equal(cancelStyle.color, 'rgb(227, 243, 235)', 'danger cancel uses pearl text')
            assert.equal(cancelStyle.backgroundColor, 'rgb(10, 27, 27)', 'danger cancel uses jade fill')
            assert.equal(cancelStyle.borderColor, 'rgba(255, 255, 255, 0.12)', 'danger cancel uses light border')
          }
          for (const button of await buttons.all()) {
            const checkResult = await button.evaluate(node => {
              const r = node.getBoundingClientRect()
              const minH = 88 * innerWidth / 750
              const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
              return { text: node.textContent, height: r.height, minH, hitOk: node.contains(hit), hitClass: hit ? hit.className : null }
            })
            assert.ok(checkResult.height >= checkResult.minH - 0.1 && checkResult.hitOk, `${screenshotName} action clipped: ${JSON.stringify(checkResult)}`)
          }
          const sheetBox = await host.locator('.confirmation-panel').boundingBox()
          const firstBox = await buttons.first().boundingBox()
          const cancelBox = await buttons.last().boundingBox()
          assert.ok(firstBox.y + firstBox.height < cancelBox.y && Math.abs(firstBox.width - cancelBox.width) < 1)
          const bottomClearance = height - cancelBox.y - cancelBox.height
          assert.ok(bottomClearance >= safeBottom && sheetBox.y + sheetBox.height < height, `${screenshotName} must clear the system inset`)
          await page.screenshot({ path: path.join(out, `${width}-${screenshotName}.png`) })
          await host.evaluate(node => node.remove())
          await app.dispatch(settings, 'onConfirmationClose')
          await app.advance(200)
          await pending
          assert.equal(app.tabBar.visible, true)
          await page.setViewportSize({ width, height: windowHeight })
          return { sheetBox, safeBottom, bottomClearance, leadContrast, cancelContrast }
        }

        const exported = await verifyConfirmation({
          open: () => tapExport(app, settings),
          expectedButtons: ['开始导出', '取消'],
          screenshotName: 'export',
          expectDanger: false,
          expectPrimary: true
        })
        metrics.cancelContrast = exported.cancelContrast
        metrics.exportContrast = exported.leadContrast
        metrics.exportSheet = { ...exported.sheetBox, safeBottom: exported.safeBottom, bottomClearance: exported.bottomClearance }

        const resynced = await verifyConfirmation({
          open: () => app.dispatch(settings, 'clearData'),
          expectedButtons: ['重新同步', '取消'],
          screenshotName: 'resync',
          expectDanger: false,
          expectPrimary: true
        })
        metrics.resyncSheet = { leadContrast: resynced.leadContrast, cancelContrast: resynced.cancelContrast }

        const unbound = await verifyConfirmation({
          open: () => app.dispatch(settings, 'unbind'),
          expectedButtons: ['解除绑定', '取消'],
          screenshotName: 'unbind',
          expectDanger: true,
          expectPrimary: false
        })
        metrics.unbindSheet = { leadContrast: unbound.leadContrast, cancelContrast: unbound.cancelContrast }
      }
      results.push({ width, height, windowHeight, state, file, ...metrics })
      if (lookup) {
        lookup.resolve({ code: 0, room: null })
        await resync
        await app.settle()
      }
    }
  } finally {
    app.teardown()
    await page.close()
  }
}

async function main() {
  fs.mkdirSync(out, { recursive: true })
  process.env.PLAYWRIGHT_BROWSERS_PATH = browsersPath(root)
  const browser = await workspaceRequire(root)('playwright').chromium.launch({ headless: true })
  try {
    const results = []
    for (const [width, height] of [[320, 568], [375, 667], [390, 844], [430, 932]]) await replay(browser, width, height, results)
    fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(results, null, 2))
    const minDensityHeight = Math.min(...results.flatMap(row => Object.values(row.densityHeights)))
    console.log('PASS 4 export sheets,', results.length, 'settings layouts,', results.flatMap(row => row.hits).length, 'hit points, min density height', minDensityHeight + 'px, minimum bottom clearance', Math.min(...results.map(row => row.clearance)), out)
  } finally {
    await browser.close()
  }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
