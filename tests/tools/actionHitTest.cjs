// Quick-action and shared-back coordinate coverage; WeChat runtime acceptance remains separate.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { readSource } = require('../sourceFiles')
const { parseWxssRules } = require('../designTokens')

const SELECTORS = new Set([
  'page', '.quick-actions', '.quick-btn', '.quick-btn::before', '.quick-btn:active',
  '.quick-btn.quick-btn-hover', '.quick-btn.btn-ghost', '.quick-btn.btn-ghost:active',
  '.quick-btn.btn-ghost.btn-ghost-hover', '.quick-ghost-surface', '.quick-icon', '.quick-text',
  '.quick-btn.btn-ghost .quick-text', '.button-primary', '.button-outline',
  '.nav-bar', '.nav-title', '.nav-back', '.nav-back-surface', '.nav-back-icon',
  '.ui-icon', '.ui-icon-left', '.ui-icon-right', '.ui-icon-36', '.ui-icon-24', '.ui-icon-circle.ui-icon-left',
  '.nav-back:active', '.nav-back.nav-back-hover', '.nav-back:active .nav-back-surface',
  '.nav-back.nav-back-hover .nav-back-surface', '.header-gradient',
  '.header-gradient::before', '.header-gradient::after',
  '.sheet-host', '.sheet-host.home-confirmation-sheet', '.day-sheet-mask', '.day-sheet-mask.sheet-open',
  '.sheet-slide', '.sheet-slide.sheet-open', '.day-action-sheet', '.sheet-body',
  '.sheet-slide.sheet-open .sheet-body', '.day-detail-list', '.day-detail-row',
  '.day-detail-row:active', '.day-detail-row.day-detail-row-hover',
  '.day-detail-memory-item', '.detail-row-main', '.detail-row-main:active', '.detail-row-main.detail-row-main-hover',
  '.detail-delete-btn', '.detail-delete-btn:active', '.detail-delete-btn.detail-delete-btn-hover',
  '.detail-delete-icon', '.detail-marker', '.memory-facet', '.detail-copy', '.detail-arrow',
  '.detail-title', '.period-detail .detail-title', '.memory-detail .detail-title',
  '.detail-sequence', '.detail-author', '.detail-main', '.detail-main-empty', '.memory-detail .detail-main',
  '.text-pair-title', '.text-pair-desc'
])

function htmlFragment(source) {
  return source.replace(/<(\/?)view\b/g, '<$1div').replace(/<(\/?)text\b/g, '<$1span')
    .replaceAll("{{variant === 'immersive' ? ' nav-bar-immersive' : ''}}", '')
    .replaceAll("nav-title{{showPairMark ? ' nav-title-paired' : ''}}", 'nav-title')
}

function editNavbarFragment(root, pagePath, title) {
  const wxml = readSource(path.join(root, pagePath), 'utf8')
  const navStart = wxml.indexOf('<view class="nav-bar header-gradient')
  const navEnd = wxml.indexOf('<view class="content"', navStart)
  assert.ok(navStart >= 0 && navEnd > navStart, `${pagePath} must use the actual shared navbar`)
  const fragment = htmlFragment(wxml.slice(navStart, navEnd)).replaceAll('{{title}}', title)
  assert.match(fragment, /class="nav-back"[^>]*bindtap="goBack"/)
  assert.ok(fragment.includes(`<span class="nav-title-text">${title}</span>`), `${pagePath} keeps its centered title`)
  return fragment
}

function dayDetailFragment(root) {
  const wxml = readSource(path.join(root, 'pages/index/index.wxml'), 'utf8')
  const detailStart = wxml.indexOf('<view wx:if="{{daySheetMode == \'detail\'}}"')
  const actionsStart = wxml.indexOf('<view wx:if="{{selectedDayDetail.actions && selectedDayDetail.actions.length}}"', detailStart)
  assert.ok(detailStart >= 0 && actionsStart > detailStart, 'day-detail fixture must use the actual dayActionsSheetBody rows')
  const detailWxml = wxml.slice(detailStart, actionsStart)
  const memoryStart = detailWxml.indexOf('<view\n      wx:for="{{selectedDayDetail.memories}}"')
  assert.ok(memoryStart > 0, 'day-detail fixture must contain the split memory row template')
  const periodWxml = detailWxml.slice(detailWxml.indexOf('<view\n      wx:for="{{selectedDayDetail.periods}}"'), memoryStart)
  const memoryWxml = detailWxml.slice(memoryStart, detailWxml.lastIndexOf('</view>'))
  assert.doesNotMatch(periodWxml, /detail-delete-btn|onDayMemoryDeleteTap/, 'period detail row must not include inline delete')
  assert.match(memoryWxml, /class="day-detail-memory-item"/)
  assert.match(memoryWxml, /class="detail-row-main memory-detail/)
  assert.match(memoryWxml, /class="detail-delete-btn/)

  const renderMemoryRow = ({ recordId, sequenceLabel, authorLabel, note, isEmptyNote }) => htmlFragment(memoryWxml)
    .replace(/\s+wx:(?:for|key|if)="[^"]*"/g, '')
    .replaceAll("{{dayActionBusy ? 'disabled' : ''}}", '')
    .replaceAll("{{item.isEmptyNote ? 'detail-main-empty' : ''}}", isEmptyNote ? 'detail-main-empty' : '')
    .replaceAll('{{selectedDayDetail.revision}}', '1')
    .replaceAll('{{item.recordId}}', recordId)
    .replaceAll('{{item.ariaLabel}}', `编辑欢乐时光，${sequenceLabel}`)
    .replaceAll('{{item.deleteAriaLabel}}', `删除欢乐时光，${sequenceLabel}`)
    .replaceAll('{{dayActionBusy}}', 'false')
    .replaceAll('{{item.sequenceLabel}}', sequenceLabel)
    .replaceAll('{{item.authorLabel}}', authorLabel)
    .replaceAll('{{item.note}}', note)

  const periodHtml = htmlFragment(periodWxml)
    .replace(/\s+wx:(?:for|key|if)="[^"]*"/g, '')
    .replaceAll("{{dayActionBusy ? 'disabled' : ''}}", '')
    .replaceAll('{{dayActionBusy}}', 'false')
    .replaceAll('{{selectedDayDetail.revision}}', '1')
    .replaceAll('{{item.recordId}}', 'p1')
    .replaceAll('{{item.ariaLabel}}', '编辑这次经期')
    .replaceAll('{{item.authorLabel}}', '我记的')
    .replaceAll('{{item.range}}', '6月1日–6月5日')
    .replaceAll('{{item.note}}', '')
    .replaceAll('{{item.metaText}}', '')

  return [
    '<div class="sheet-host"><div class="sheet-slide sheet-open"><div class="day-action-sheet"><div class="sheet-body"><div class="day-detail-list">',
    periodHtml,
    renderMemoryRow({ recordId: 'm1', sequenceLabel: '第 1\u00a0次', authorLabel: '我记的', note: '未写正文', isEmptyNote: true }),
    renderMemoryRow({
      recordId: 'm2',
      sequenceLabel: '第 2\u00a0次',
      authorLabel: 'TA 记的',
      note: '这是一段很长且没有空格的欢乐时光正文测试用于验证窄屏下编辑主区不会挤压或覆盖右侧快捷删除按钮',
      isEmptyNote: false
    }),
    '</div></div></div></div></div>'
  ].join('')
}

function actionFixtures(root) {
  const wxml = readSource(path.join(root, 'pages/index/index.wxml'), 'utf8')
  const quickStart = wxml.indexOf('<view class="quick-actions">')
  const quickEnd = wxml.indexOf('<view\n      wx:if="{{hasRecords}}"', quickStart)
  assert.ok(quickStart >= 0 && quickEnd > quickStart, 'quick-action fixture must use the actual homepage controls')
  const quick = htmlFragment(wxml.slice(quickStart, quickEnd))
  assert.match(quick, /quick-btn button-primary/)
  assert.match(quick, /quick-btn btn-ghost/)

  const backs = [
    { key: 'period', title: '补记经期', fragment: editNavbarFragment(root, 'pages/period/edit/edit.wxml', '补记经期') },
    { key: 'memory', title: '补记欢乐时光', fragment: editNavbarFragment(root, 'pages/memory/edit/edit.wxml', '补记欢乐时光') }
  ]
  const dayDetail = dayDetailFragment(root)
  return { quick, backs, dayDetail }
}

function actionCss(root, width) {
  const sources = [
    'app.wxss', 'pages/index/index.wxss', 'pages/shared/nav-bar.wxss'
  ].map(file => readSource(path.join(root, file), 'utf8'))
  return sources.flatMap(parseWxssRules).filter(rule => rule.selectors.some(selector => SELECTORS.has(selector))).map(rule => {
    const names = rule.selectors.filter(selector => SELECTORS.has(selector)).map(selector => selector === 'page' ? 'body' : selector)
    const decls = Object.entries(rule.decls).map(([key, value]) => `${key}:${value.replace(/(-?\d+(?:\.\d+)?)rpx/g, (_, number) => Number(number) * width / 750 + 'px')}`)
    return `${names.join(',')}{${decls.join(';')}}`
  }).join('\n')
}

async function clickAndExpect(page, locator, result, edge, surface = null) {
  const box = await (edge && surface ? surface : locator).boundingBox()
  assert.ok(box && box.width > 0 && box.height > 0, 'coordinate target must have a visible box')
  const x = box.x + (edge ? box.width - 1 : box.width / 2)
  const y = box.y + box.height / 2
  const hit = await page.evaluate(({ x, y }) => {
    const element = document.elementFromPoint(x, y)
    return element ? element.closest('.quick-btn,.nav-back')?.className || element.className : null
  }, { x, y })
  await page.mouse.move(x, y)
  if (edge) await page.mouse.click(x, y)
  else {
    await page.mouse.down()
    await page.waitForTimeout(200)
    await page.mouse.up()
  }
  assert.equal(await page.locator(result).evaluate(element => element.hidden), false, `${edge ? 'edge' : 'center'} coordinate click did not reach ${result}; ${JSON.stringify({ hit, box })}`)
  return { hit, point: { x, y }, edge }
}

async function runActionHitTest(browser, out, screenshot = (page, options) => page.screenshot(options)) {
  const root = path.resolve(__dirname, '../..')
  const fixtures = actionFixtures(root)
  const evidence = []
  fs.mkdirSync(out, { recursive: true })
  try {
    for (const width of [320, 375, 390, 430]) {
      const css = actionCss(root, width)
      const record = { viewport: { width, height: 932 }, quick: [], back: [], dayMemoryDelete: null }

      const quickPage = await browser.newPage({ viewport: { width, height: 932 } })
      await quickPage.setContent(`<body class="page" style="margin:0">${fixtures.quick}<div id="period-result" hidden></div><div id="memory-result" hidden></div><style>${css}</style></body>`)
      await quickPage.evaluate(() => {
        document.querySelector('.quick-btn.button-primary').addEventListener('click', () => { document.querySelector('#period-result').hidden = false })
        document.querySelector('.quick-btn.btn-ghost').addEventListener('click', () => { document.querySelector('#memory-result').hidden = false })
      })
      for (const [selector, result, key] of [
        ['.quick-btn.button-primary', '#period-result', 'period'],
        ['.quick-btn.btn-ghost', '#memory-result', 'memory']
      ]) {
        for (const edge of [false, true]) {
          const locator = quickPage.locator(selector)
          record.quick.push({ action: key, ...(await clickAndExpect(quickPage, locator, result, edge)) })
        }
      }
      await quickPage.evaluate(() => {
        document.querySelector('#period-result').hidden = true
        document.querySelector('#memory-result').hidden = true
      })
      await quickPage.addStyleTag({ content: '.quick-actions{pointer-events:none}' })
      await quickPage.mouse.click(record.quick[0].point.x, record.quick[0].point.y)
      assert.equal(await quickPage.locator('#period-result').evaluate(element => element.hidden), true, 'quick-action interception negative control must fail to activate')
      record.quickNegativeControl = true
      await quickPage.close()

      console.log(`PASS ${width}x932 quick-action center/edge coordinate clicks; interception negative controls`)
      for (const fixture of fixtures.backs) {
        const backPage = await browser.newPage({ viewport: { width, height: 932 } })
        const contentHeight = width === 320 ? 40 : 44
        const leftSlot = (30 + 88) * width / 750
        const compensation = 96 - leftSlot
        const bodyStyle = `margin:0;--safe-top:44px;--nav-bar-height:${44 + contentHeight}px;--capsule-right:96px;--nav-title-padding-left:${Math.max(0, compensation)}px;--nav-title-padding-right:${Math.max(0, -compensation)}px`
        await backPage.setContent(`<body class="page" style="${bodyStyle}">${fixture.fragment}<div id="back-result" hidden></div><style>${css}</style></body>`)
        await backPage.evaluate(() => {
          for (const selector of ['.nav-tool', '.nav-placeholder', '.sync-pill', '.nav-pair-mark']) document.querySelector(selector)?.remove()
          document.querySelector('.nav-back').addEventListener('click', () => { document.querySelector('#back-result').hidden = false })
        })
        const back = backPage.locator('.nav-back')
        const backBox = await back.boundingBox()
        const surfaceBox = await backPage.locator('.nav-back-surface').boundingBox()
        const navbarBox = await backPage.locator('.nav-bar').boundingBox()
        assert.ok(backBox && surfaceBox && navbarBox, `${fixture.key}: back hit slot, surface and navbar boxes must exist`)
        const touchFloor = 88 * width / 750
        const expectedSurface = 64 * width / 750
        assert.ok(backBox.width + 0.02 >= touchFloor && backBox.height + 0.02 >= touchFloor, `${fixture.key}: back hit slot must stay at least 88rpx at ${width}px`)
        assert.ok(Math.abs(surfaceBox.width - expectedSurface) <= 0.04 && Math.abs(surfaceBox.height - expectedSurface) <= 0.04, `${fixture.key}: visual surface must be 64rpx at ${width}px; ${JSON.stringify(surfaceBox)}`)
        const contentTop = navbarBox.y + 44
        const contentBottom = contentTop + contentHeight
        assert.ok(surfaceBox.y >= contentTop - 0.01 && surfaceBox.y + surfaceBox.height <= contentBottom + 0.01, `${fixture.key}: surface escapes the navbar content row at ${width}px`)
        const title = await backPage.locator('.nav-title').evaluate(element => {
          const range = document.createRange()
          range.selectNodeContents(element)
          const textRect = range.getBoundingClientRect()
          const rect = element.getBoundingClientRect()
          const style = getComputedStyle(element)
          const paddingLeft = parseFloat(style.paddingLeft)
          const paddingRight = parseFloat(style.paddingRight)
          return {
            center: rect.left + paddingLeft + (rect.width - paddingLeft - paddingRight) / 2,
            textCenter: textRect.left + textRect.width / 2,
            left: textRect.left,
            right: textRect.right
          }
        })
        const tolerance = 0.25 + 1 / 64
        assert.ok(Math.abs(title.center - width / 2) <= tolerance, `${fixture.key}: title content box must stay centered at ${width}px; ${JSON.stringify(title)}`)
        assert.ok(Math.abs(title.textCenter - title.center) <= 0.3, `${fixture.key}: title glyphs exceed the subpixel centering budget at ${width}px; ${JSON.stringify(title)}`)
        assert.ok(title.left >= backBox.x + backBox.width - 0.02, `${fixture.key}: back hit slot overlaps the title at ${width}px`)
        assert.ok(title.right <= width - 96 + tolerance, `${fixture.key}: title enters the capsule slot at ${width}px`)
        const backRecord = { page: fixture.key, title: fixture.title, titleCenter: title.center, box: backBox, surfaceBox, clicks: [] }
        for (const edge of [false, true]) {
          await backPage.evaluate(() => { document.querySelector('#back-result').hidden = true })
          backRecord.clicks.push(await clickAndExpect(backPage, back, '#back-result', edge, backPage.locator('.nav-back-surface')))
        }
        await screenshot(backPage, { path: path.join(out, `back-${fixture.key}-${width}.png`) })
        await backPage.evaluate(() => { document.querySelector('#back-result').hidden = true })
        await backPage.evaluate(() => {
          const overlay = document.createElement('div')
          overlay.id = 'action-negative-overlay'
          overlay.style.cssText = 'position:absolute;inset:0;z-index:999;background:transparent'
          document.body.append(overlay)
        })
        await backPage.mouse.click(backRecord.clicks[0].point.x, backRecord.clicks[0].point.y)
        assert.equal(await backPage.locator('#back-result').evaluate(element => element.hidden), true, `${fixture.key}: back interception negative control must fail to activate`)
        backRecord.negativeControl = true
        record.back.push(backRecord)
        await backPage.close()
        console.log(`PASS ${width}x932 ${fixture.key} edit back geometry, centered title and center/edge coordinate clicks; interception negative control`)
      }

      const detailPage = await browser.newPage({ viewport: { width, height: 932 } })
      await detailPage.setContent(`<body class="page" style="margin:0;--safe-bottom:0px">${fixtures.dayDetail}<style>${css}</style></body>`)
      await detailPage.evaluate(() => {
        window.__detailHits = []
        document.querySelectorAll('.detail-row-main').forEach(el => {
          el.addEventListener('click', () => window.__detailHits.push(`edit:${el.getAttribute('data-id')}`))
        })
        document.querySelectorAll('.detail-delete-btn').forEach(el => {
          el.addEventListener('click', () => window.__detailHits.push(`delete:${el.getAttribute('data-id')}`))
        })
      })
      assert.equal(await detailPage.locator('.period-detail .detail-delete-btn').count(), 0, `${width}px: period row must never render an inline delete button`)
      const listBox = await detailPage.locator('.day-detail-list').boundingBox()
      assert.ok(listBox && listBox.width > 0, `${width}px: day-detail-list box must exist`)
      const rowEvidence = []
      const memoryItems = detailPage.locator('.day-detail-memory-item')
      const memoryCount = await memoryItems.count()
      assert.equal(memoryCount, 2, `${width}px: expected both short and long memory rows`)
      for (let index = 0; index < memoryCount; index += 1) {
        const row = memoryItems.nth(index)
        const main = row.locator('.detail-row-main')
        const del = row.locator('.detail-delete-btn')
        const id = await main.getAttribute('data-id')
        const mainBox = await main.boundingBox()
        const deleteBox = await del.boundingBox()
        assert.ok(mainBox && deleteBox, `${width}px ${id}: edit and delete bounding boxes must exist`)
        assert.ok(mainBox.width > 0 && mainBox.height >= 43.98, `${width}px ${id}: edit row height ${mainBox.height}px below 44px`)
        assert.ok(deleteBox.width >= 43.98 && deleteBox.height >= 43.98, `${width}px ${id}: delete button ${JSON.stringify(deleteBox)} below 44x44px touch floor`)
        assert.ok(mainBox.x + mainBox.width <= deleteBox.x + 0.01, `${width}px ${id}: edit and delete rects overlap (${mainBox.x + mainBox.width} > ${deleteBox.x})`)
        assert.ok(mainBox.x >= listBox.x - 0.02 && deleteBox.x + deleteBox.width <= listBox.x + listBox.width + 0.02, `${width}px ${id}: row overflows day-detail-list`)

        const restEdgeMain = await detailPage.evaluate(({ x, y }) => {
          const el = document.elementFromPoint(x, y)
          return el ? Boolean(el.closest('.detail-row-main')) && !el.closest('.detail-delete-btn') : false
        }, { x: mainBox.x + mainBox.width - 1, y: mainBox.y + mainBox.height / 2 })
        const restEdgeDelete = await detailPage.evaluate(({ x, y }) => {
          const el = document.elementFromPoint(x, y)
          return el ? Boolean(el.closest('.detail-delete-btn')) && !el.closest('.detail-row-main') : false
        }, { x: deleteBox.x + 1, y: deleteBox.y + deleteBox.height / 2 })
        assert.equal(restEdgeMain, true, `${width}px ${id}: 1px inside main right edge must target only .detail-row-main`)
        assert.equal(restEdgeDelete, true, `${width}px ${id}: 1px inside delete left edge must target only .detail-delete-btn`)

        const probes = [
          { name: 'main-center', point: { x: mainBox.x + mainBox.width / 2, y: mainBox.y + mainBox.height / 2 }, expected: [`edit:${id}`] },
          { name: 'main-right-boundary', point: { x: mainBox.x + mainBox.width - 6, y: mainBox.y + mainBox.height / 2 }, expected: [`edit:${id}`] },
          { name: 'delete-center', point: { x: deleteBox.x + deleteBox.width / 2, y: deleteBox.y + deleteBox.height / 2 }, expected: [`delete:${id}`] },
          { name: 'delete-left-boundary', point: { x: deleteBox.x + 2, y: deleteBox.y + deleteBox.height / 2 }, expected: [`delete:${id}`] }
        ]
        const clicks = []
        for (const probe of probes) {
          await detailPage.evaluate(() => { window.__detailHits = [] })
          await detailPage.mouse.click(probe.point.x, probe.point.y)
          const hits = await detailPage.evaluate(() => window.__detailHits.slice())
          assert.deepEqual(hits, probe.expected, `${width}px ${id} ${probe.name}: unexpected hits ${JSON.stringify(hits)}`)
          clicks.push({ probe: probe.name, point: probe.point, hits })
        }
        rowEvidence.push({ id, mainBox, deleteBox, gapPx: Number((deleteBox.x - (mainBox.x + mainBox.width)).toFixed(2)), clicks })
      }
      await screenshot(detailPage, { path: path.join(out, `day-memory-delete-${width}.png`) })
      // Negative control: upper home-confirmation-sheet host (z-index 66 > 60) blocks both targets underneath
      await detailPage.evaluate(() => {
        window.__detailHits = []
        const upper = document.createElement('div')
        upper.className = 'sheet-host home-confirmation-sheet'
        const mask = document.createElement('div')
        mask.className = 'day-sheet-mask sheet-open'
        upper.append(mask)
        document.body.append(upper)
      })
      for (const point of [rowEvidence[0].clicks[0].point, rowEvidence[0].clicks[2].point]) {
        await detailPage.mouse.click(point.x, point.y)
      }
      assert.deepEqual(await detailPage.evaluate(() => window.__detailHits), [], `${width}px: upper confirmation sheet must intercept hits to dayActions underneath`)
      record.dayMemoryDelete = { rows: rowEvidence, negativeControl: true }
      await detailPage.close()
      console.log(`PASS ${width}x932 day-detail memory dual hit-targets (>=44px delete, disjoint center/edge clicks, confirmation-layer negative control)`)

      evidence.push(record)
    }
  } finally {
    fs.writeFileSync(path.join(out, 'action-evidence.json'), JSON.stringify(evidence, null, 2))
  }
}

module.exports = { runActionHitTest, actionFixtures }
