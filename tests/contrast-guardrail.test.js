const assert = require('node:assert/strict')
const path = require('node:path')
const test = require('node:test')
const { readSource: readFile } = require('./sourceFiles')

const { contrastGrounds, contrastRatio, meetsContrast, surfaceFill } = require('./contrast')
const { declarations: cascadedDeclarations, findOffScaleTextOpacities, listWxssFiles, parseWxssRules } = require('./designTokens')

test('white on black is the WCAG 21:1 reference pair and meets 4.5:1', () => {
  assert.equal(contrastRatio('#FFFFFF', '#000000'), 21)
  assert.equal(meetsContrast('#FFFFFF', '#000000'), true)
})

test('white on rose #FFAB9F fails the 4.5:1 guardrail', () => {
  assert.equal(meetsContrast('#FFFFFF', '#FFAB9F'), false)
})

test('canvas sampling rejects unaccounted overlays and missing gradient stops', () => {
  const css = 'page { background: #202020; } .page::before { background: linear-gradient(180deg, #303030 0%, #202020 60%, #101010 100%); }'
  assert.deepEqual(contrastGrounds(css), [['canvas', '#202020'], ['top', '#303030'], ['bottom', '#101010']])
  assert.throws(() => contrastGrounds(css + '.aurora-bloom-a { background: rgba(255,255,255,0.5); }'), /unexpected canvas layers/)
  assert.throws(() => contrastGrounds(css.replace('#202020 60%, ', '')), /unexpected canvas layers/)
})

test('jade canvas tests all three stops and the native underlay without decorative blooms', () => {
  const css = readSource('app.wxss')
  assert.deepEqual(contrastGrounds(css), [
    ['canvas', '#0A1B1B'], ['top', '#143A32'], ['bottom', '#091B1B']
  ])
  assert.doesNotMatch(css, /radial-gradient|\.aurora-bloom-/)
  assert.match(surfaceFill(css, '.page::before'), /^linear-gradient\(180deg, var\(--aurora-mid\) 0%, var\(--aurora-bg\) \d+%, var\(--aurora-bg2\) 100%\)$/)
})

test('a surface fill is the cascaded background, or the background-color a tint layer writes', () => {
  const css = `
    .row { background: rgba(255,255,255,0.05); }
    .row::before { position: absolute; }
    .row::before { background-color: rgba(255,255,255,0.08); }
    .row.row-hover::before { background-color: rgba(255,255,255,0.12); }
  `
  assert.equal(surfaceFill(css, '.row'), 'rgba(255,255,255,0.05)')
  assert.equal(surfaceFill(css, '.row::before'), 'rgba(255,255,255,0.08)')
  assert.throws(() => surfaceFill('.row { color: #FFFFFF; }', '.row'), /background or background-color on \.row/)
})

// ===== issue #77：颜色角色护栏 =====
// 不可点标题（导航标题、未绑定/加载失败标题、设置名称、绑定页大标题、年份数字）用中性文字色；
// 月份标题、经期数字与今天保持玫瑰；清除本地数据行在点之前就是警告红字 + 警告红描边。

const repoRoot = path.join(__dirname, '..')
const NEUTRAL_TITLE_COLOR = 'rgba(255,255,255,0.92)'
const ROSE = 'var(--aurora-pink)'
const LIGHT_HEART = 'var(--color-memory)'
const WARNING_RED = 'var(--color-danger)'
const WARNING_RED_BORDER = 'rgba(249,115,115,0.28)'

function readSource(relativePath) {
  return readFile(path.join(repoRoot, relativePath), 'utf8')
}

test('jade navigation text and pressed tools clear 4.5:1 with blur and on the opaque fallback', () => {
  const file = 'pages/shared/nav-bar.wxss'
  const header = parseWxssRules(readSource(file)).filter(rule => rule.selectors.includes('.header-gradient'))
  assert.equal(header.length, 2)
  const fallback = layerPaint(header[0].decls.background)
  assert.equal(fallback.a, 1)
  const grounds = contrastGrounds(readSource('app.wxss')).map(([, value]) => hex(value))
  // A white area scrolling under the navbar bounds the brightest possible blurred backdrop.
  const surfaces = [fallback, ...gradientStops(header[1].decls.background).flatMap(stop =>
    [...grounds, hex('#FFFFFF')].map(ground => composite(ground, stop, stop.a)))]
  for (const surface of surfaces) {
    for (const selector of ['.nav-title', '.nav-tool', '.nav-back']) {
      const text = layerPaint(exactDeclaration(file, selector, 'color'))
      assert.ok(contrastOn(text, surface) >= 4.5, selector)
      if (selector === '.nav-title') continue
      for (const target of [selector + '-surface', selector + ':active ' + selector + '-surface']) {
        const tint = layerPaint(surfaceFill(readSource(file), target))
        assert.ok(contrastOn(text, composite(surface, tint, tint.a)) >= 4.5, target)
      }
    }
  }
  for (const panel of stackSurfaces([[file, '.sync-pill']])) {
    assert.ok(contrastOn(layerPaint(exactDeclaration(file, '.sync-pill', 'color')), panel) >= 4.5)
    for (const selector of ['.sync-dot', '.sync-pill.syncing .sync-dot']) {
      const fill = layerPaint(surfaceFill(readSource(file), selector))
      assert.ok(contrastOn(fill, panel) >= 3, selector)
    }
  }
})

test('contrast-checked neutral text uses only the five opacity tiers', () => {
  const violations = []
  for (const file of listWxssFiles(repoRoot)) {
    const relative = path.relative(repoRoot, file).replaceAll('\\', '/')
    for (const violation of findOffScaleTextOpacities(readSource(relative))) {
      violations.push(`${relative} ${violation.selector} ${violation.property} alpha=${violation.alpha}`)
    }
  }
  assert.deepEqual(violations, [])
})

function wxssRuleBody(relativePath, selector) {
  const css = readSource(relativePath).replace(/\/\*[\s\S]*?\*\//g, '')
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = new RegExp(`(?:^|[}\\s])${escaped}\\s*\\{([^}]*)\\}`).exec(css)
  return match ? match[1] : null
}

function declarationOf(relativePath, selector, property) {
  const body = wxssRuleBody(relativePath, selector)
  assert.ok(body, `expected rule ${selector} in ${relativePath}`)
  const match = new RegExp(`(?:^|\\s)${property}\\s*:\\s*([^;]+);`).exec(body)
  return match ? match[1].trim() : undefined
}

test('non-interactive titles use the neutral text color, not rose', () => {
  // 导航标题只有共享基类的一处中性白；六个有标题的页面不再各自覆盖。
  assert.equal(
    declarationOf('pages/shared/nav-bar.wxss', '.nav-title', 'color'),
    'var(--text-primary)',
    'the shared nav title must be neutral'
  )
  const NAV_TITLE_PAGES = [
    'pages/index/index.wxss',
    'pages/period/period.wxss',
    'pages/period/edit/edit.wxss',
    'pages/memory/memory.wxss',
    'pages/memory/edit/edit.wxss',
    'pages/settings/settings.wxss'
  ]
  for (const file of NAV_TITLE_PAGES) {
    assert.equal(wxssRuleBody(file, '.nav-title'), null, `${file} must not override the shared nav title`)
  }

  // 未绑定标题、绑定页大标题、选月年份数字
  assert.equal(declarationOf('pages/index/index.wxss', '.no-room-title', 'color'), NEUTRAL_TITLE_COLOR)
  assert.equal(declarationOf('pages/bind/bind.wxss', '.hero-title', 'color'), NEUTRAL_TITLE_COLOR)
  const yearText = layerPaint(declarationOf('pages/index/index.wxss', '.jump-year-value', 'color'))
  assert.deepEqual([yearText.r, yearText.g, yearText.b], [1, 1, 1], 'the year readout must be neutral')

  // 加载失败标题：无独立颜色声明，继承 .empty-state 的中性白（不是玫瑰）
  for (const file of ['pages/period/period.wxss']) {
    assert.equal(wxssRuleBody(file, '.load-failed-text'), null,
      `${file} load-failed title must not override the neutral empty-state color`)
    assert.equal(declarationOf(file, '.record-empty', 'color'), 'var(--text-secondary)')
    assert.deepEqual(layerPaint('var(--text-secondary)'), layerPaint('#B1C9C1'))
  }

  // 设置分组标题
  assert.equal(declarationOf('pages/settings/settings.wxss', '.settings-group-title', 'color'), NEUTRAL_TITLE_COLOR)
})

test('legacy opacity values use nearest tiers and round ties upward', () => {
  for (const [file, selector, expected] of [
    ['pages/index/index.wxss', '.detail-main', 'rgba(255,255,255,0.85)'],
    ['pages/index/index.wxss', '.legend-title', 'rgba(255,255,255,0.85)'],
    ['pages/period/edit/edit.wxss', '.flow-chip', 'rgba(255,255,255,0.72)']
  ]) {
    assert.equal(cascadedDeclarations(file, selector).color, expected, `${selector} uses the nearest legacy mapping`)
  }
})

// issue #159：记录动作上的经期标记改为图例色带样本，颜色随 .period-band（下一条测试钉住），不再有单独的玫瑰圆点
test('month title and today stay rose', () => {
  assert.equal(declarationOf('pages/index/index.wxss', '.month-title', 'color'), ROSE,
    'the month title opens the month picker, it keeps rose')
  assert.equal(declarationOf('pages/index/index.wxss', '.day-cell.today .day-num', 'color'), ROSE,
    "today's date stays rose")
})

test('R5 sticky hairline composites white 8% beyond the observed 8-channel trigger', () => {
  const file = 'pages/index/index.wxss'
  const declared = exactDeclaration(file, '.home-sticky', 'border-bottom')
  assert.match(declared, /^1px solid\s+/)
  const stroke = strokeColor(declared)
  assert.deepEqual([stroke.r, stroke.g, stroke.b].map(channel => Math.round(channel * 255)), [255, 255, 255])
  assert.equal(stroke.a, 0.08)
  const stops = gradientStops(exactDeclaration(file, '.home-sticky', 'background'))
  assert.deepEqual(stops.map(stop => stop.a), [0.86, 0.94], 'static D1 keeps the 86% to 94% jade stops')
  for (const [name, groundValue] of contrastGrounds(readSource('app.wxss'))) {
    const ground = hex(groundValue)
    for (const stop of stops) {
      const sticky = composite(ground, stop, stop.a)
      const line = composite(sticky, stroke, stroke.a)
      const deltas = ['r', 'g', 'b'].map(channel => Math.abs(line[channel] - ground[channel]) * 255)
      assert.ok(deltas.some(delta => delta > 8), `${name} ${stop.source} still satisfies the R5 hairline trigger: ${deltas.map(delta => delta.toFixed(2)).join(', ')}`)
    }
  }
})

test('home status text, countdown and arrow clear 4.5:1 at both sticky stops without relying on blur', () => {
  const file = 'pages/index/index.wxss'
  const stops = gradientStops(exactDeclaration(file, '.home-sticky', 'background'))
  const grounds = contrastGrounds(readSource('app.wxss'))
  for (const selector of ['.home-status', '.home-status.neutral', '.home-status-countdown', '.home-status-arrow']) {
    const text = layerPaint(exactDeclaration(file, selector, 'color'))
    for (const [groundName, groundValue] of grounds) {
      for (const stop of stops) {
        const surface = composite(hex(groundValue), stop, stop.a)
        const ratio = contrastOn(text, surface)
        assert.ok(ratio >= 4.5, `${selector} on ${groundName} + ${stop.source} = ${ratio.toFixed(2)}:1`)
      }
    }
  }
})

test('period silk uses a transparent slot with clean jade center so lunar text clears 4.5:1', () => {
  const file = 'pages/index/index.wxss'
  assert.equal(exactDeclaration(file, '.period-band', 'background'), 'transparent')
  const wash = layerPaint(exactDeclaration(file, '.day-cell.workday', 'background'))
  for (const grid of stackSurfaces([[file, '.calendar-swipe']])) {
    for (const surface of [grid, composite(grid, wash, wash.a)]) {
      for (const selector of ['.day-lunar', '.day-cell.holiday .day-lunar']) {
        const lunar = exactDeclaration(file, selector, 'color')
        assert.ok(meetsContrast(paint(lunar, surface), toHex(surface)), `${selector} stays readable on ${toHex(surface)}`)
      }
    }
  }
})

test('period silk SVGs stay strictly off honey-gold and their coral contour clears 3:1 in both densities', () => {
  const file = 'pages/index/index.wxss'
  const grid = gridSurface()
  const wash = layerPaint(exactDeclaration(file, '.day-cell.workday', 'background'))
  const surfaces = [grid, composite(grid, wash, wash.a)]

  for (const [density, selector] of [
    ['full', '.period-slot .period-band::before'],
    ['full-open', '.day-cell.period-open .period-slot .period-band::before'],
    ['full-unknown-end', '.day-cell.period-unknown-end .period-slot .period-band::before'],
    ['full-single-unknown-end', '.day-cell.period-single.period-unknown-end:not(.period-wrap-in) .period-slot .period-band::before'],
    ['compact', '.calendar-density-compact .period-slot .period-band::before'],
    ['compact-open', '.calendar-density-compact .day-cell.period-open .period-slot .period-band::before'],
    ['compact-unknown-end', '.calendar-density-compact .day-cell.period-unknown-end .period-slot .period-band::before'],
    ['compact-single-unknown-end', '.calendar-density-compact .day-cell.period-single.period-unknown-end:not(.period-wrap-in) .period-slot .period-band::before']
  ]) {
    const bgImage = exactDeclaration(file, selector, 'background-image')
    assert.match(bgImage, /^url\("data:image\/svg\+xml,/, `${density} silk uses inline SVG`)
    assert.doesNotMatch(bgImage, /%23f4c57c|#f4c57c/i, `${density} silk must never introduce honey-gold`)
    const coralStops = [...bgImage.matchAll(/stop-color='%23FFAB9F'\s+stop-opacity='([0-9.]+)'/gi)].map(m => Number(m[1]))
    assert.ok(coralStops.length >= 2, `${density} silk defines a coral gradient`)
    const peakAlpha = Math.max(...coralStops)
    const coral = cssColor('rgba(255, 171, 159, 1)')
    for (const surface of surfaces) {
      const painted = composite(surface, coral, peakAlpha)
      const ratio = contrastRatio(toHex(painted), toHex(surface))
      assert.ok(ratio >= 3, `${density} silk peak coral (${peakAlpha}) on ${toHex(surface)} is ${ratio.toFixed(2)}:1, need >=3:1`)
    }
  }
})

test('action and quick period thumbnails render a simplified static single-fold silk over jade surfaces at >= 3:1 in both densities', () => {
  const file = 'pages/index/index.wxss'
  const rules = parseWxssRules(readSource(file))
  const legacyQuickBar = rules.filter(rule => rule.selectors.includes('.quick-icon.sample-plate .action-sample .period-band'))
  assert.deepEqual(legacyQuickBar, [], 'legacy solid rose quick-button override must stay removed')

  const disc = cssColor(exactDeclaration(file, '.quick-btn.button-primary .quick-icon.sample-plate', 'background'))
  assert.deepEqual([disc.r, disc.g, disc.b].map(channel => Math.round(channel * 255)), [10, 27, 27], 'quick sample disc uses jade ink')
  assert.ok(disc.a >= 0.78, `quick sample disc alpha ${disc.a} is below 0.78`)

  const sampleBand = cascadedDeclarations(file, '.action-sample .period-band')
  assert.equal(sampleBand.background, 'transparent')
  assert.equal(sampleBand.border, '0')
  assert.equal(sampleBand['border-radius'], '0')
  assert.equal(sampleBand.animation, undefined)
  assert.equal(sampleBand.transition, undefined)

  const sampleSvg = exactDeclaration(file, '.action-sample .period-band::before', 'background-image')
  assert.match(sampleSvg, /^url\("data:image\/svg\+xml,/, 'thumbnail uses inline single-fold silk SVG')
  assert.doesNotMatch(sampleSvg, /%23f4c57c|#f4c57c/i, 'thumbnail silk must never introduce honey-gold')
  const compactCellSvg = exactDeclaration(file, '.calendar-density-compact .period-slot .period-band::before', 'background-image')
  const decodedSample = decodeURIComponent(sampleSvg)
  const decodedCell = decodeURIComponent(compactCellSvg)
  const countPaths = svg => (svg.match(/<path\b/g) || []).length
  assert.ok(countPaths(decodedSample) < countPaths(decodedCell), 'thumbnail simplifies fine strands compared with the full calendar fold')
  assert.match(decodedSample, /<path\s+fill='url\(#g\)'/, 'thumbnail retains main tapered coral ribbon')
  assert.match(decodedSample, /<path\s+stroke='#FFAB9F'/, 'thumbnail retains auxiliary crossing contour')

  const coralStops = [...sampleSvg.matchAll(/stop-color='%23FFAB9F'\s+stop-opacity='([0-9.]+)'/gi)].map(m => Number(m[1]))
  assert.ok(coralStops.length >= 2, 'thumbnail silk defines a coral gradient')
  const peakAlpha = Math.max(...coralStops)
  const coral = cssColor('rgba(255, 171, 159, 1)')

  // 同一 .action-sample 覆盖在 full / compact 两个密度下都生效；核对快捷圆盘、当日动作圆盘与详情底面。
  const actionSurfaces = stackSurfaces([
    [file, '.day-sheet-mask'],
    [file, '.day-action-sheet'],
    [file, '.sheet-action'],
    [file, '.sheet-action-icon']
  ])
  const detailSurfaces = stackSurfaces([
    [file, '.day-sheet-mask'],
    [file, '.day-action-sheet']
  ])
  for (const density of ['full', 'compact']) {
    for (const button of stackSurfaces([[file, '.quick-btn']])) {
      const discSurface = composite(button, disc, disc.a)
      const discRatio = contrastRatio(toHex(discSurface), toHex(button))
      assert.ok(discRatio >= 3, `${density} jade disc on the coral button is ${discRatio.toFixed(2)}:1`)
      const painted = composite(discSurface, coral, peakAlpha)
      const silkRatio = contrastRatio(toHex(painted), toHex(discSurface))
      assert.ok(silkRatio >= 3, `${density} thumbnail silk on the quick jade disc is ${silkRatio.toFixed(2)}:1`)
    }
    for (const [label, surfaces] of [['day action icon', actionSurfaces], ['day detail marker', detailSurfaces]]) {
      for (const surface of surfaces) {
        const painted = composite(surface, coral, peakAlpha)
        const ratio = contrastRatio(toHex(painted), toHex(surface))
        assert.ok(ratio >= 3, `${density} thumbnail silk on ${label} (${toHex(surface)}) is ${ratio.toFixed(2)}:1`)
      }
    }
  }
})

// issue #162：今天胶囊只包住日期，「预」在胶囊外（几何由 calendar-micro-labels 钉住），今天落在预测窗口时
// 「预」照样直接落在日历网格面上
test('the in-cell 预 stays at least 4.5:1 on the grid, outside the today capsule', () => {
  const chip = cssLayer(exactDeclaration('pages/index/index.wxss', '.predict-mark', 'background'))
  const surface = composite(gridSurface(), chip.color, chip.alpha)
  const foreground = resolvePaint(exactDeclaration('pages/index/index.wxss', '.predict-mark', 'color'))
  const ratio = contrastRatio(foreground, toHex(surface))
  assert.ok(ratio >= 4.5, `预 on the grid ${toHex(surface)} is ${ratio.toFixed(2)}:1`)
})

// #306：今天保持玫瑰字，独立细圈不染底；选中才铺珠母贝。
const TODAY_CAPSULE = '.day-cell.today .day-num::before'

test('today ring and selection lens meet contrast on the grid, workday wash, and legend sample', () => {
  const file = 'pages/index/index.wxss'
  const fill = cssColor(exactDeclaration(file, TODAY_CAPSULE, 'background'))
  assert.equal(fill.a, 0, 'today alone never fills the date')
  const stroke = strokeColor(exactDeclaration(file, TODAY_CAPSULE, 'border'))
  assert.deepEqual([stroke.r, stroke.g, stroke.b].map(channel => Math.round(channel * 255)), [196, 160, 210], 'the capsule edge is lavender')
  const date = resolvePaint(exactDeclaration(file, '.day-cell.today .day-num', 'color'))
  const lens = '.day-cell.selected .day-num::before'
  const lensFill = layerPaint(exactDeclaration(file, lens, 'background-color'))
  const lensStops = gradientStops(exactDeclaration(file, lens, 'background-image'))
  assert.ok(lensStops.length >= 2, 'measure the pearl reflection at every colored stop')
  const selectedDate = layerPaint(exactDeclaration(file, '.day-cell.selected .day-num', 'color'))
  const combined = '.day-cell.today.selected .day-num::before'
  const combinedStroke = strokeColor(exactDeclaration(file, combined, 'border'))
  assert.equal(exactDeclaration(file, combined, 'padding'), '1px')
  assert.equal(exactDeclaration(file, combined, 'background-clip'), 'content-box', 'the ring borders a dark gap')
  // 今天是调休日时，胶囊叠在调休格的低对比底上
  const wash = cssColor(exactDeclaration(file, '.day-cell.workday', 'background'))
  const workdaySurface = composite(gridSurface(), wash, wash.a)
  // 图例行不再铺设第二张卡：遮罩 → 信息弹层 → 样本格的网格玻璃底。
  const legendSurfaces = stackSurfaces([
    [file, '.day-sheet-mask'],
    [file, '.day-action-sheet'],
    [file, '.legend-sample.day-cell']
  ]).map(surface => [`legend sample ${toHex(surface)}`, surface])

  for (const [name, outside] of [['grid', gridSurface()], ['workday wash', workdaySurface], ...legendSurfaces]) {
    const capsule = composite(outside, fill, fill.a)
    const edge = composite(capsule, stroke, stroke.a)
    const dateRatio = contrastRatio(date, toHex(capsule))
    assert.ok(dateRatio >= 4.5, `today's date on the capsule over the ${name} ${toHex(capsule)} is ${dateRatio.toFixed(2)}:1`)
    const edgeRatio = contrastRatio(toHex(edge), toHex(outside))
    assert.ok(contrastOn(combinedStroke, outside) >= 3, name + ': the combined ring remains distinct')
    for (const reflection of [lensFill, ...lensStops.map(stop => composite(lensFill, stop, stop.a))]) {
      assert.ok(contrastOn(selectedDate, reflection) >= 4.5, name + ': ink on the lens')
      assert.ok(contrastRatio(toHex(reflection), toHex(outside)) >= 3, name + ': the lens remains distinct')
    }
    assert.ok(edgeRatio >= 3, `the capsule edge ${toHex(edge)} on the ${name} ${toHex(outside)} is ${edgeRatio.toFixed(2)}:1`)
  }
})

// issue #165 的状态强调光晕整层叠在胶囊或「预」上（epic #161：新增光效要检查合成后的关键标记）。光晕的峰值是
// 关键帧里透明度最高的一帧，那一刻今天的日期和「预」仍 ≥4.5:1。网格面在墨玉画布各色标都算；调休格的淡白底和
// 经期色带按上一条的口径（画布）。光晕的描边落在框边上，不压在日期和「预」字上，不进这笔账
test('the emphasis halos keep today\'s date and the 预 at 4.5:1 at their peak', () => {
  const file = 'pages/index/index.wxss'
  const css = readSource(file)
  const haloAtPeak = (selector) => {
    const rules = parseWxssRules(css).filter(rule => rule.selectors.includes(selector))
    assert.ok(rules.length > 0, `expected ${selector}`)
    const halo = Object.assign({}, ...rules.map(rule => rule.decls))
    const name = String(halo.animation || '').split(/\s+/)[0]
    const frames = new RegExp(`@keyframes\\s+${name}\\s*\\{([\\s\\S]*?)\\n\\}`).exec(css)
    assert.ok(frames, `expected the @keyframes ${name} that ${selector} plays`)
    const peak = Math.max(...[...frames[1].matchAll(/opacity:\s*([\d.]+)/g)].map(match => Number(match[1])))
    const fill = cssLayer(halo.background || 'transparent')
    return { color: fill.color, alpha: fill.alpha * peak }
  }
  const grids = stackSurfaces([[file, '.calendar-swipe']])
  const capsuleFill = cssColor(exactDeclaration(file, TODAY_CAPSULE, 'background'))
  const date = resolvePaint(exactDeclaration(file, '.day-cell.today .day-num', 'color'))
  const wash = cssColor(exactDeclaration(file, '.day-cell.workday', 'background'))

  for (const token of ['today-a', 'today-b']) {
    const halo = haloAtPeak(`.calendar-days.calendar-emphasis-${token} .day-cell.today .day-num::after`)
    for (const [name, outside] of [
      ...grids.map(grid => [`the grid ${toHex(grid)}`, grid]),
      ['the workday wash', composite(gridSurface(), wash, wash.a)]
    ]) {
      const peak = composite(composite(outside, capsuleFill, capsuleFill.a), halo.color, halo.alpha)
      const ratio = contrastRatio(date, toHex(peak))
      assert.ok(ratio >= 4.5, `${token}: today's date at the halo peak over the capsule on ${name} is ${ratio.toFixed(2)}:1`)
    }
  }

  const chip = cssLayer(exactDeclaration(file, '.predict-mark', 'background'))
  const predict = resolvePaint(exactDeclaration(file, '.predict-mark', 'color'))
  for (const token of ['predict-a', 'predict-b']) {
    const halo = haloAtPeak(`.calendar-days.calendar-emphasis-${token} .predict-mark::after`)
    for (const grid of grids) {
      const peak = composite(composite(grid, chip.color, chip.alpha), halo.color, halo.alpha)
      const ratio = contrastRatio(predict, toHex(peak))
      assert.ok(ratio >= 4.5, `${token}: 预 at the halo peak on the grid ${toHex(grid)} is ${ratio.toFixed(2)}:1`)
    }
  }
})

// 日历网格面：画布 → 玻璃回退海军 → 网格的 5% 白平涂层，层值都读 CSS
function gridSurface() {
  return stackSurfaces([['pages/index/index.wxss', '.calendar-swipe']])[0]
}

// border 简写里的颜色（rgba）
function strokeColor(declared) {
  const color = /rgba\([^)]*\)/.exec(declared)
  assert.ok(color, `expected an rgba stroke, got ${declared}`)
  return cssColor(color[0])
}

test('R10 focused form controls keep the rose border at least 3:1 on their field surfaces', () => {
  const focus = declarationOf('pages/shared/form-control.wxss', '.form-control.form-control-focused', 'border-color')
  assert.equal(focus, ROSE)
  const rose = layerPaint(focus)
  for (const [file, selector] of [
    ['pages/bind/bind.wxss', '.code-input'],
    ['pages/shared/record-form.wxss', '.form-picker']
  ]) {
    for (const surface of stackSurfaces([[file, selector]])) {
      const ratio = contrastOn(rose, surface)
      assert.ok(ratio >= 3, `${selector} focused border on ${toHex(surface)} = ${ratio.toFixed(2)}:1`)
    }
  }
  const memoryDateFocus = ['pages/memory/edit/edit.wxss', '.memory-date-letter.form-control-focused']
  for (const surface of stackSurfaces([['app.wxss', '.premium-card'], memoryDateFocus])) {
    const ratio = contrastOn(rose, surface)
    assert.ok(ratio >= 3, `memory focused date border on its letter surface ${toHex(surface)} = ${ratio.toFixed(2)}:1`)
  }
})

test('memory count stepper buttons, value, hint and edit sequence notice clear 4.5:1 across rest and pressed surfaces', () => {
  const file = 'pages/memory/edit/edit.wxss'
  const checks = [
    { selector: '.memory-count-btn', stack: [['app.wxss', '.premium-card'], [file, '.memory-count-stepper'], [file, '.memory-count-btn']], label: 'stepper button rest' },
    { selector: '.memory-count-btn', stack: [['app.wxss', '.premium-card'], [file, '.memory-count-stepper'], [file, '.memory-count-btn:active']], label: 'stepper button pressed' },
    { selector: '.memory-count-value', stack: [['app.wxss', '.premium-card'], [file, '.memory-count-stepper']], label: 'stepper count value' },
    { selector: '.memory-count-hint', stack: [['app.wxss', '.premium-card']], label: 'stepper quiet hint' },
    { selector: '.memory-sequence-label', stack: [['app.wxss', '.premium-card'], [file, '.memory-sequence-row']], label: 'edit sequence label' },
    { selector: '.memory-sequence-value', stack: [['app.wxss', '.premium-card'], [file, '.memory-sequence-row']], label: 'edit sequence value' }
  ]
  for (const { selector, stack, label } of checks) {
    const fg = layerPaint(exactDeclaration(file, selector, 'color'))
    for (const surface of stackSurfaces(stack)) {
      const ratio = contrastOn(fg, surface)
      assert.ok(ratio >= 4.5, `${label} (${selector}) on ${toHex(surface)} = ${ratio.toFixed(2)}:1`)
    }
  }
})

test('settings clear-local-data uses warning-red text and warning-red border before any tap', () => {
  const wxss = 'pages/settings/settings.wxss'
  assert.equal(declarationOf(wxss, '.menu-item.danger .menu-text', 'color'), WARNING_RED)
  assert.equal(declarationOf(wxss, '.menu-item.danger', 'border'), `1px solid ${WARNING_RED_BORDER}`)
  // 不是第二种红：与 .btn-danger 家族同色
  assert.equal(declarationOf('app.wxss', '.btn-danger', 'color'), WARNING_RED)
  assert.equal(declarationOf('app.wxss', '.btn-danger', 'border'), `1px solid ${WARNING_RED_BORDER}`)
})

test('jade help and confirmation text, close and drag handle stay legible on both mask composites', () => {
  const file = 'pages/settings/settings.wxss'
  const css = readSource(file)
  const masks = parseWxssRules(css).filter(rule => rule.selectors.includes('.day-sheet-mask') && rule.decls.background)
  assert.equal(masks.length, 2)
  const grounds = contrastGrounds(readSource('app.wxss')).map(([, value]) => hex(value)).concat(hex('#FFFFFF'))
  const text = ['.sheet-title', '.sheet-subtitle', '.help-topic-title', '.help-copy', '.confirmation-copy', '.confirmation-date']
  for (const mask of masks) {
    const ink = layerPaint(mask.decls.background)
    const panels = stackSurfaces([[file, '.day-action-sheet']], grounds.map(bg => composite(bg, ink, ink.a)))
    assert.ok(panels.length > 0)
    for (const panel of panels) {
      for (const selector of text) {
        assert.ok(contrastOn(layerPaint(exactDeclaration(file, selector, 'color')), panel) >= 4.5, selector)
      }
      for (const selector of ['.sheet-handle', '.sheet-drag-zone:active .sheet-handle']) {
        const ratio = contrastOn(layerPaint(surfaceFill(css, selector)), panel)
        assert.ok(ratio >= 3, [selector, toHex(panel), ratio].join(' '))
      }
      for (const [target, active] of [['.sheet-close-surface', '.sheet-close:active '], ['.confirmation-secondary', '']]) {
        const label = layerPaint(exactDeclaration(file, target, 'color'))
        for (const selector of [target, active ? active + target : target + ':active']) {
          const tint = layerPaint(surfaceFill(css, selector))
          assert.ok(contrastOn(label, composite(panel, tint, tint.a)) >= 4.5, selector)
        }
      }
    }
  }
})

test('confirmation danger action keeps warning-red text above 4.5:1 on every dark panel surface', () => {
  const color = declarationOf('app.wxss', '.btn-danger', 'color')
  assert.equal(color, WARNING_RED)
  const base = layerPaint(declarationOf('app.wxss', '.btn-danger', 'background'))
  const tints = [
    ['default', '.btn-danger::before'],
    ['pressed', '.btn-danger.btn-danger-hover::before']
  ]
  for (const panel of stackSurfaces([['pages/shared/confirmation-sheet.wxss', '.confirmation-panel']])) {
    for (const [state, selector] of tints) {
      const tint = layerPaint(surfaceFill(readSource('app.wxss'), selector))
      const button = composite(composite(panel, base, base.a), tint, tint.a)
      const ratio = contrastOn(layerPaint(color), button)
      assert.ok(ratio >= 4.5, `${state} danger action on ${toHex(panel)} is ${ratio.toFixed(2)}:1, below 4.5:1`)
    }
  }
})

test('prediction hero keeps its emphasized summary above 4.5:1 on every sheet composite', () => {
  const text = layerPaint(declarationOf('pages/index/index.wxss', '.prediction-summary', 'color'))
  for (const surface of stackSurfaces([
    ['pages/shared/confirmation-sheet.wxss', '.day-action-sheet'],
    ['pages/index/index.wxss', '.prediction-hero']
  ])) {
    const ratio = contrastOn(text, surface)
    assert.ok(ratio >= 4.5, `prediction summary on ${toHex(surface)} is ${ratio.toFixed(2)}:1, below 4.5:1`)
  }
})

test('day detail empty text clears 4.5:1 on canvas and jade canvas sheet composites', () => {
  for (const selector of ['.detail-empty-title', '.detail-empty-desc']) {
    const text = layerPaint(declarationOf('pages/index/index.wxss', selector, 'color'))
    for (const surface of stackSurfaces([
      ['pages/shared/confirmation-sheet.wxss', '.day-action-sheet'],
      ['pages/index/index.wxss', '.day-detail-empty']
    ])) {
      const ratio = contrastOn(text, surface)
      assert.ok(ratio >= 4.5, `${selector} on ${toHex(surface)} is ${ratio.toFixed(2)}:1, below 4.5:1`)
    }
  }
})

test('day detail authors use secondary neutral text above 4.5:1 on sheet row composites', () => {
  const file = 'pages/index/index.wxss'
  const color = declarationOf(file, '.detail-author', 'color')
  assert.equal(color, 'var(--text-secondary)')
  const text = layerPaint(color)
  for (const surface of stackSurfaces([
    ['pages/shared/confirmation-sheet.wxss', '.day-action-sheet'],
    [file, '.day-detail-row']
  ])) {
    const ratio = contrastOn(text, surface)
    assert.ok(ratio >= 4.5, `day detail author on ${toHex(surface)} is ${ratio.toFixed(2)}:1, below 4.5:1`)
  }
})

test('day detail inline memory delete icon clears 4.5:1 at rest and 3:1 when pressed on every sheet composite', () => {
  const file = 'pages/index/index.wxss'
  const color = exactDeclaration(file, '.detail-delete-btn', 'color')
  assert.equal(color, WARNING_RED)
  const iconPaint = layerPaint(color)
  const pressedTint = layerPaint(surfaceFill(readSource(file), '.detail-delete-btn:active'))
  for (const panel of stackSurfaces([['pages/shared/confirmation-sheet.wxss', '.day-action-sheet']])) {
    const restRatio = contrastOn(iconPaint, panel)
    assert.ok(restRatio >= 4.5, `rest inline delete icon on ${toHex(panel)} is ${restRatio.toFixed(2)}:1, below 4.5:1`)
    const pressedSurface = composite(panel, pressedTint, pressedTint.a)
    const pressedRatio = contrastOn(iconPaint, pressedSurface)
    assert.ok(pressedRatio >= 3, `pressed inline delete icon on ${toHex(pressedSurface)} is ${pressedRatio.toFixed(2)}:1, below 3:1`)
  }
})

test('quick-memory action title, empty detail note, memory sequence and calendar memory count clear 4.5:1 across rest and pressed surfaces', () => {
  const indexFile = 'pages/index/index.wxss'
  const periodFile = 'pages/period/period.wxss'

  // 1. .sheet-action.sheet-action-quick-memory .sheet-action-title (rest & pressed/hover)
  const quickTitleDeclared = exactDeclaration(indexFile, '.sheet-action.sheet-action-quick-memory .sheet-action-title', 'color')
  assert.equal(quickTitleDeclared, LIGHT_HEART)
  const quickTitle = layerPaint(quickTitleDeclared)
  for (const [label, bgSelector] of [
    ['rest', '.sheet-action.sheet-action-quick-memory'],
    ['active', '.sheet-action:active.sheet-action-quick-memory'],
    ['hover', '.sheet-action.sheet-action-hover.sheet-action-quick-memory']
  ]) {
    for (const surface of stackSurfaces([
      ['pages/shared/confirmation-sheet.wxss', '.day-action-sheet'],
      [indexFile, bgSelector]
    ])) {
      const ratio = contrastOn(quickTitle, surface)
      assert.ok(ratio >= 4.5, `quick-memory title (${label}) on ${toHex(surface)} is ${ratio.toFixed(2)}:1, below 4.5:1`)
    }
  }

  // 2. .detail-main-empty (rest & pressed)
  const emptyNoteDeclared = exactDeclaration(indexFile, '.detail-main-empty', 'color')
  assert.equal(emptyNoteDeclared, 'var(--text-secondary)')
  const emptyNote = layerPaint(emptyNoteDeclared)
  for (const [label, rowSelector] of [
    ['rest', '.detail-row-main'],
    ['active', '.detail-row-main:active'],
    ['hover', '.detail-row-main.detail-row-main-hover']
  ]) {
    for (const surface of stackSurfaces([
      ['pages/shared/confirmation-sheet.wxss', '.day-action-sheet'],
      [indexFile, rowSelector]
    ])) {
      const ratio = contrastOn(emptyNote, surface)
      assert.ok(ratio >= 4.5, `.detail-main-empty (${label}) on ${toHex(surface)} is ${ratio.toFixed(2)}:1, below 4.5:1`)
    }
  }

  // 3. .memory-sequence in record tab (rest & pressed)
  const seqDeclared = exactDeclaration(periodFile, '.memory-sequence', 'color')
  assert.equal(seqDeclared, LIGHT_HEART)
  const seqPaint = layerPaint(seqDeclared)
  for (const [label, stack] of [
    ['rest', [['app.wxss', '.premium-card']]],
    ['active', [['app.wxss', '.premium-card'], [periodFile, '.list-item:active']]],
    ['hover', [['app.wxss', '.premium-card'], [periodFile, '.list-item.list-item-hover']]]
  ]) {
    for (const surface of stackSurfaces(stack)) {
      const ratio = contrastOn(seqPaint, surface)
      assert.ok(ratio >= 4.5, `.memory-sequence (${label}) on ${toHex(surface)} is ${ratio.toFixed(2)}:1, below 4.5:1`)
    }
  }

  // 4. .memory-count in calendar cells (grid, workday wash, pressed cell, and legend sample)
  const countDeclared = exactDeclaration(indexFile, '.memory-count', 'color')
  assert.equal(countDeclared, LIGHT_HEART)
  const countPaint = layerPaint(countDeclared)
  const workdayWash = layerPaint(exactDeclaration(indexFile, '.day-cell.workday', 'background'))
  const cellPressed = layerPaint(surfaceFill(readSource(indexFile), '.day-cell:active'))
  const grid = gridSurface()
  const countSurfaces = [
    ['grid', grid],
    ['workday', composite(grid, workdayWash, workdayWash.a)],
    ['pressed cell', composite(grid, cellPressed, cellPressed.a)],
    ...stackSurfaces([
      [indexFile, '.day-sheet-mask'],
      [indexFile, '.day-action-sheet'],
      [indexFile, '.legend-sample.day-cell']
    ]).map(surface => [`legend sample ${toHex(surface)}`, surface])
  ]
  for (const [label, surface] of countSurfaces) {
    const ratio = contrastOn(countPaint, surface)
    assert.ok(ratio >= 4.5, `.memory-count on ${label} (${toHex(surface)}) is ${ratio.toFixed(2)}:1, below 4.5:1`)
  }
})

test('monthly recap date badges keep semantic text above 4.5:1 on their sheet composite', () => {
  const cases = [
    ['period', '.recap-date-badge', 'var(--aurora-pink)'],
    ['memory', '.recap-highlight-memory .recap-date-badge', 'var(--color-memory)']
  ]
  for (const [kind, selector, expectedColor] of cases) {
    const declared = declarationOf('pages/index/index.wxss', selector, 'color')
    assert.equal(declared, expectedColor, `${kind} badges keep their independent semantic color`)
    const text = layerPaint(declared)
    for (const surface of stackSurfaces([
      ['pages/shared/confirmation-sheet.wxss', '.day-action-sheet'],
      ['pages/index/index.wxss', '.recap-date-badge']
    ])) {
      const ratio = contrastOn(text, surface)
      assert.ok(ratio >= 4.5, `${kind} date badge on ${toHex(surface)} is ${ratio.toFixed(2)}:1, below 4.5:1`)
    }
  }
})

test('monthly vinyl current highlight row and active/disabled steppers clear 4.5:1 on the recap sheet surface', () => {
  const file = 'pages/index/index.wxss'
  const panelSurfaces = [
    ...stackSurfaces([['pages/shared/confirmation-sheet.wxss', '.day-action-sheet']]),
    ...stackSurfaces([[file, '.recap-open .calendar-info-panel']])
  ]
  const currentTint = layerPaint(exactDeclaration(file, '.vinyl-details .vinyl-current', 'background'))
  const currentText = layerPaint(exactDeclaration(file, '.vinyl-details .vinyl-current .recap-highlight', 'color'))
  const barPaint = layerPaint(exactDeclaration(file, '.vinyl-details .vinyl-current::before', 'background'))
  const badgeTint = layerPaint(exactDeclaration(file, '.recap-date-badge', 'background'))
  const periodBadge = layerPaint(exactDeclaration(file, '.recap-date-badge', 'color'))
  const memoryBadge = layerPaint(exactDeclaration(file, '.recap-highlight-memory .recap-date-badge', 'color'))

  for (const panel of panelSurfaces) {
    const rowSurface = composite(panel, currentTint, currentTint.a)
    assert.ok(contrastOn(currentText, rowSurface) >= 4.5, `current highlight text on ${toHex(rowSurface)}`)
    assert.ok(contrastOn(barPaint, rowSurface) >= 3, `current highlight bar on ${toHex(rowSurface)}`)
    const badgeSurface = composite(rowSurface, badgeTint, badgeTint.a)
    assert.ok(contrastOn(periodBadge, badgeSurface) >= 4.5, `period badge on current row ${toHex(badgeSurface)}`)
    assert.ok(contrastOn(memoryBadge, badgeSurface) >= 4.5, `memory badge on current row ${toHex(badgeSurface)}`)
  }

  const activeBg = layerPaint(exactDeclaration(file, '.vinyl-step', 'background'))
  const activeText = layerPaint(exactDeclaration(file, '.vinyl-step', 'color'))
  const disabledSelector = 'button.vinyl-step[disabled]:not([type])'
  assert.equal(exactDeclaration(file, disabledSelector, 'background'), 'transparent')
  assert.equal(exactDeclaration(file, disabledSelector, 'border-color'), 'transparent')
  assert.equal(exactDeclaration(file, disabledSelector, 'opacity'), '1')
  const disabledText = layerPaint(exactDeclaration(file, disabledSelector, 'color'))

  for (const panel of panelSurfaces) {
    const activeSurface = composite(panel, activeBg, activeBg.a)
    assert.ok(contrastOn(activeText, activeSurface) >= 4.5, `active vinyl-step on ${toHex(activeSurface)}`)
    assert.ok(contrastOn(disabledText, panel) >= 4.5, `disabled vinyl-step on ${toHex(panel)}`)
  }

  const copyScopeDeclared = exactDeclaration(file, '.recap-copy-scope', 'color')
  assert.equal(copyScopeDeclared, 'var(--text-secondary)')
  const copyScopeText = layerPaint(copyScopeDeclared)
  for (const panel of panelSurfaces) {
    const ratio = contrastOn(copyScopeText, panel)
    assert.ok(ratio >= 4.5, `.recap-copy-scope on ${toHex(panel)} is ${ratio.toFixed(2)}:1, below 4.5:1`)
  }
})

test('edit-form field errors reuse the one warning red and clear 4.5:1 on the form card', () => {
  // issue #156：字段错误是警示红族的一种形态，不另立一种红；红字直接落在表单玻璃卡上
  // 两个编辑页共用 app.wxss 的同一条规则
  const color = declarationOf('app.wxss', '.field-error', 'color')
  assert.equal(color, WARNING_RED, 'field errors must reuse the warning red')
  for (const surface of stackSurfaces([['app.wxss', '.premium-card']])) {
    const card = toHex(surface)
    const ratio = contrastOn(layerPaint(color), surface)
    assert.ok(ratio >= 4.5, `.field-error ${color} on ${card} is ${ratio.toFixed(2)}:1, below 4.5:1`)
  }
})

test('the faceted memory heart stays mint without a filter on memory rows', () => {
  assert.equal(wxssRuleBody('pages/settings/settings.wxss', '.menu-heart'), null)
  assert.equal(declarationOf('pages/period/period.wxss', '.memory-heart', 'color'), LIGHT_HEART)
  assert.equal(declarationOf('pages/period/period.wxss', '.memory-heart', 'background'), 'currentColor')
  assert.match(declarationOf('pages/period/period.wxss', '.memory-heart', 'clip-path'), /^polygon\(/)
  assert.equal(declarationOf('pages/period/period.wxss', '.memory-heart', 'filter'), undefined)
})

test('year and month expansion carets share the secondary text color', () => {
  assert.equal(declarationOf('pages/period/period.wxss', '.fold-caret', 'color'), 'var(--text-secondary)')
})

test('read-only flow and symptom tags clear 4.5:1 on quiet-card composites', () => {
  const file = 'pages/period/period.wxss'
  for (const [selector, expectedColor, expectedFill] of [
    ['.item-tag.flow', ROSE, 'rgba(255,171,159,0.12)'],
    ['.item-tag', 'var(--text-secondary)', 'rgba(255,255,255,0.07)']
  ]) {
    const color = declarationOf(file, selector, 'color')
    assert.equal(color, expectedColor)
    assert.equal(declarationOf(file, selector, 'background'), expectedFill)
    const fill = cssColor(expectedFill)
    for (const card of stackSurfaces([['app.wxss', '.quiet-card']])) {
      const surface = composite(card, fill, fill.a)
      const ratio = contrastOn(layerPaint(color), surface)
      assert.ok(ratio >= 4.5, `${selector} ${color} on ${toHex(surface)} is ${ratio.toFixed(2)}:1, below 4.5:1`)
    }
  }
})

test('in-progress duration chip text clears 4.5:1 on the list-card composite', () => {
  // 进行中胶囊叠在经期列表卡上：背景 → 玻璃卡（回退海军 + 8% 白）→ 胶囊底
  const color = declarationOf('pages/period/period.wxss', '.item-duration.ongoing', 'color')
  const fill = cssColor(declarationOf('pages/period/period.wxss', '.item-duration.ongoing', 'background'))
  for (const card of stackSurfaces([['app.wxss', '.premium-card']])) {
    const surface = composite(card, fill, fill.a)
    const ratio = contrastOn(layerPaint(color), surface)
    assert.ok(
      ratio >= 4.5,
      `in-progress duration chip ${color} on ${toHex(surface)} is ${ratio.toFixed(2)}:1, below 4.5:1`
    )
  }
})

test('cycle overview labels clear 4.5:1 across the entire jade canvas and actual overview surface', () => {
  const file = 'pages/period/period.wxss'
  const surfaces = [
    ...contrastGrounds(readSource('app.wxss')).map(([name, value]) => [name, hex(value)]),
    ...stackSurfaces([[file, '.cycle-card']]).map(surface => ['overview', surface])
  ]

  const failures = []
  for (const selector of ['.card-label', '.cycle-label', '.cycle-num', '.cycle-unit', '.memory-overview .cycle-num']) {
    const text = layerPaint(exactDeclaration(file, selector, 'color'))
    for (const [name, surface] of surfaces) {
      const ratio = contrastOn(text, surface)
      if (ratio < 4.5) failures.push(`${selector} on ${name} (${toHex(surface)}) = ${ratio.toFixed(2)}:1`)
    }
  }
  assert.deepEqual(failures, [])

  for (const selector of ['.card-label', '.cycle-label']) {
    assert.equal(exactDeclaration(file, selector, 'color'), 'var(--text-secondary)',
      `${selector} rides the secondary text tier`)
  }
})

// issue #158：承载操作后果、记录内容或关键说明的辅助文字不弱于 --text-secondary 档，
// 并在实际合成表面上 ≥4.5:1。stacks 列出元素可能落在的表面栈：自下而上叠在背景上
// （墨玉画布各色标各算一次，issue #163），空栈就是背景本身。只登记关键文字，
// 其余文字同样归并到五档中性文字透明度（DESIGN.md）。
const KEY_ASSIST_TEXT = [
  { file: 'pages/period/period.wxss', selector: '.memory-note', stacks: [[['app.wxss', '.premium-card']]], note: '欢乐时光行的作者与备注' },
  { file: 'pages/period/period.wxss', selector: '.month-excerpt', stacks: [[['app.wxss', '.premium-card']]], note: '收起月份卡的备注摘要' },
  { file: 'pages/period/period.wxss', selector: '.record-empty', stacks: [[['pages/period/period.wxss', '.record-empty']]], note: '记录 tab 空态引导与加载失败标题' },
  { file: 'pages/period/edit/edit.wxss', selector: '.form-hint', stacks: [[['app.wxss', '.premium-card']]], note: '经期状态的后果、天数与时长确认' },
  { file: 'pages/period/edit/edit.wxss', selector: '.form-label', stacks: [[['app.wxss', '.premium-card']]], note: '经期编辑页的字段名' },
  { file: 'pages/memory/edit/edit.wxss', selector: '.form-label', stacks: [[['app.wxss', '.premium-card']]], note: '欢乐时光编辑页的字段名' },
  { file: 'pages/index/index.wxss', selector: '.no-room-desc', stacks: [[]], note: '未绑定与加载失败说明' }
]

// 不承载后果或内容的分组文字按最近档归并，仍须 ≥4.5:1
const QUIET_ASSIST_TEXT = [
  { file: 'pages/period/edit/edit.wxss', selector: '.symptom-group-label', stacks: [[['app.wxss', '.premium-card']]], note: '症状分组标题（芯片自己说明内容）' }
]

test('key auxiliary text is no weaker than secondary text and clears 4.5:1 on its real surfaces', () => {
  const secondary = layerPaint('var(--text-secondary)')
  const failures = []
  for (const item of KEY_ASSIST_TEXT) {
    const text = layerPaint(exactDeclaration(item.file, item.selector, 'color'))
    for (const surface of item.stacks.flatMap(stackSurfaces)) {
      const ratio = contrastOn(text, surface)
      const secondaryRatio = contrastOn(secondary, surface)
      if (ratio < 4.5 || ratio + 1e-9 < secondaryRatio) {
        failures.push(`${item.note} ${item.selector} on ${toHex(surface)} = ${ratio.toFixed(2)}:1 (secondary ${secondaryRatio.toFixed(2)}:1)`)
      }
    }
  }
  assert.deepEqual(failures, [])
})

// issue #164：编辑表单里字段名和字段下的说明是同一档辅助文字，直接引用 --text-secondary，不抄一份同值字面量
test('edit form field labels and hints ride the secondary text token', () => {
  for (const [file, selector] of [
    ['pages/period/edit/edit.wxss', '.form-label'],
    ['pages/period/edit/edit.wxss', '.form-hint'],
    ['pages/memory/edit/edit.wxss', '.form-label']
  ]) {
    assert.equal(exactDeclaration(file, selector, 'color'), 'var(--text-secondary)', `${file} ${selector}`)
  }
})

test('period editor selected flow and symptom text clears 4.5:1 on card and jade canvas composites', () => {
  const file = 'pages/period/edit/edit.wxss'
  const failures = []
  for (const selector of ['.flow-chip.active', '.symptom-chip.active']) {
    const text = layerPaint(exactDeclaration(file, selector, 'color'))
    const surfaces = stackSurfaces([['app.wxss', '.premium-card'], [file, selector]])
    for (const surface of surfaces) {
      const ratio = contrastOn(text, surface)
      if (ratio < 4.5) failures.push(`${selector} on ${toHex(surface)} = ${ratio.toFixed(2)}:1`)
    }
  }
  assert.deepEqual(failures, [])
})

test('non-key grouping labels use the nearest secondary tier and still clear 4.5:1', () => {
  const secondary = layerPaint('var(--text-secondary)')
  for (const item of QUIET_ASSIST_TEXT) {
    const text = layerPaint(exactDeclaration(item.file, item.selector, 'color'))
    assert.deepEqual(text, secondary, `${item.note} ${item.selector} rounds 0.5 to 0.6`)
    for (const surface of item.stacks.flatMap(stackSurfaces)) {
      const ratio = contrastOn(text, surface)
      assert.ok(ratio >= 4.5, `${item.note} ${item.selector} on ${toHex(surface)} = ${ratio.toFixed(2)}:1`)
    }
  }
})

// issue #163：内容画在墨玉画布之上。直接压在背景上的文字和叠在半透明行上的文字，在墨玉画布各色标
// 都要 ≥4.5:1。那几条半透明行（刷新重试、记录分段与记录 tab 重试行、绑定页错误条与重试）因此都叠在
// var(--glass-fallback) 上，淡白或淡红只是上面的一层平涂。上面关键辅助文字表里登记过的不重复。
const TEXT_ON_CANVAS = [
  { file: 'pages/index/index.wxss', selector: '.partner-welcome', stacks: [[['pages/index/index.wxss', '.partner-welcome']]], note: '首页配对欢迎轻玻璃横幅' },
  { file: 'pages/index/index.wxss', selector: '.partner-invite', stacks: [[['pages/index/index.wxss', '.partner-invite']]], note: '首页等待邀请轻玻璃横幅' },
  { file: 'pages/index/index.wxss', selector: '.month-summary', stacks: [[['pages/index/index.wxss', '.month-summary']]], note: '首页本月小结轻玻璃横幅' },
  { file: 'pages/shared/retry-row.wxss', selector: '.refresh-retry', stacks: [[['pages/index/index.wxss', '.refresh-retry'], ['pages/index/index.wxss', '.refresh-retry::before']]], note: '首页刷新失败重试行' },
  { file: 'pages/index/index.wxss', selector: '.empty-guide-text', stacks: [[['pages/index/index.wxss', '.empty-guide']]], note: '首页空态引导' },
  { file: 'pages/index/index.wxss', selector: '.no-room-title', stacks: [[]], note: '未绑定与加载失败标题' },
  { file: 'pages/period/period.wxss', selector: '.segment-option', stacks: [[['pages/period/period.wxss', '.segment-control']]], note: '记录 tab 分段未选项' },
  { file: 'pages/period/period.wxss', selector: '.segment-option.active', stacks: [[['pages/period/period.wxss', '.segment-control'], ['pages/period/period.wxss', '.segment-option.active']]], note: '记录 tab 分段选中项' },
  { file: 'pages/shared/retry-row.wxss', selector: '.list-retry', stacks: [[['pages/period/period.wxss', '.list-retry'], ['pages/period/period.wxss', '.list-retry::before']]], note: '记录 tab 刷新失败重试行' },
  { file: 'pages/settings/settings.wxss', selector: '.settings-group-title', stacks: [[]], note: '设置分组标题' },
  { file: 'pages/bind/bind.wxss', selector: '.hero-title', stacks: [[]], note: '绑定页大标题' },
  { file: 'pages/bind/bind.wxss', selector: '.hero-desc', stacks: [[]], note: '绑定页说明' },
  { file: 'pages/bind/bind.wxss', selector: '.error-msg', stacks: [[['pages/bind/bind.wxss', '.error-msg']]], note: '绑定页错误条' },
  { file: 'pages/shared/retry-row.wxss', selector: '.error-retry', stacks: [[['pages/bind/bind.wxss', '.error-retry'], ['pages/bind/bind.wxss', '.error-retry::before']]], note: '绑定页校验失败重试' },
  // 这几条行按下时平涂层加深，按下的那一刻文字也要读得清
  { file: 'pages/shared/retry-row.wxss', selector: '.refresh-retry', stacks: [[['pages/index/index.wxss', '.refresh-retry'], ['pages/index/index.wxss', '.refresh-retry.refresh-retry-hover::before']]], note: '首页刷新失败重试行（按下）' },
  { file: 'pages/shared/retry-row.wxss', selector: '.error-retry', stacks: [[['pages/bind/bind.wxss', '.error-retry'], ['pages/bind/bind.wxss', '.error-retry.error-retry-hover::before']]], note: '绑定页校验失败重试（按下）' },
  { file: 'pages/shared/retry-row.wxss', selector: '.list-retry', stacks: [[['pages/period/period.wxss', '.list-retry'], ['pages/period/period.wxss', '.list-retry.list-retry-hover::before']]], note: '记录 tab 刷新失败重试行（按下）' }
]

test('text on jade and on translucent rows clears 4.5:1 across all canvas stops', () => {
  const failures = []
  for (const item of TEXT_ON_CANVAS) {
    const text = layerPaint(exactDeclaration(item.file, item.selector, 'color'))
    for (const surface of item.stacks.flatMap(stackSurfaces)) {
      const ratio = contrastOn(text, surface)
      if (ratio < 4.5) failures.push(`${item.note} ${item.selector} on ${toHex(surface)} = ${ratio.toFixed(2)}:1`)
    }
  }
  assert.deepEqual(failures, [])
})

test('mint selection clears 4.5:1 through both the thumb and the native pressed layer', () => {
  for (const [file, track, option] of [
    ['pages/period/period.wxss', '.segment-control', '.segment-option'],
    ['pages/settings/settings.wxss', '.density-control', '.density-option']
  ]) {
    const text = layerPaint(exactDeclaration(file, `.segment-mint ${option}.active`, 'color'))
    for (const state of ['', ':active', `${option}-hover`]) {
      const layers = [[file, track], [file, '.segment-mint .segment-thumb']]
      if (state) layers.push([file, `.segment-mint ${option}${state}.active`])
      for (const surface of stackSurfaces(layers)) {
        const ratio = contrastOn(text, surface)
        assert.ok(ratio >= 4.5, `${option}${state} on ${toHex(surface)} gives ${ratio.toFixed(2)}:1`)
      }
    }
  }
})

test('settings membership badges and help topic titles clear 4.5:1 on their real surfaces', () => {
  const cases = [
    { selector: '.room-member-badge.paired', stacks: [[['app.wxss', '.premium-card'], ['pages/settings/settings.wxss', '.room-member-badge.paired']]], note: '已加入徽标' },
    { selector: '.room-member-badge.waiting', stacks: [[['app.wxss', '.premium-card'], ['pages/settings/settings.wxss', '.room-member-badge.waiting']]], note: '未加入徽标' },
    { selector: '.help-topic-title', stacks: [[['pages/shared/confirmation-sheet.wxss', '.day-action-sheet'], ['pages/settings/settings.wxss', '.help-topic']]], note: '使用说明主题标题' }
  ]
  const failures = []
  for (const item of cases) {
    const text = layerPaint(exactDeclaration('pages/settings/settings.wxss', item.selector, 'color'))
    for (const surface of item.stacks.flatMap(stackSurfaces)) {
      const ratio = contrastOn(text, surface)
      if (ratio < 4.5) failures.push(`${item.note} ${item.selector} on ${toHex(surface)} = ${ratio.toFixed(2)}:1`)
    }
  }
  assert.deepEqual(failures, [])
})

// 表面栈自下而上叠在各处背景（墨玉画布各色标，见 tests/contrast.js）上；渐变层在每个色标处各算一次
function stackSurfaces(stack, grounds) {
  let surfaces = grounds || contrastGrounds(readSource('app.wxss')).map(([, value]) => hex(value))
  for (const [file, selector] of stack) {
    const layers = backgroundLayers(surfaceFill(readSource(file), selector)).reverse()
    for (const layer of layers) {
      const paints = layer.startsWith('linear-gradient(') ? gradientStops(layer) : [layerPaint(layer)]
      surfaces = surfaces.flatMap(surface => paints.map(paintLayer => composite(surface, paintLayer, paintLayer.a)))
    }
  }
  return [...new Map(surfaces.map(surface => [toHex(surface), surface])).values()]
}

function contrastOn(text, surface) {
  return contrastRatio(toHex(composite(surface, text, text.a)), toHex(surface))
}

// background 按顶层逗号分层，顶层在前；颜色只能是最后一层（DESIGN.md 玻璃叠层）
function backgroundLayers(declared) {
  const layers = []
  let depth = 0
  let start = 0
  for (let index = 0; index < declared.length; index += 1) {
    const char = declared[index]
    if (char === '(') depth += 1
    else if (char === ')') depth -= 1
    else if (char === ',' && depth === 0) {
      layers.push(declared.slice(start, index).trim())
      start = index + 1
    }
  }
  layers.push(declared.slice(start).trim())
  return layers
}

// 渐变层的各个色标（含 var() token）；角度与色标位置不参与取色
function gradientStops(layer) {
  const match = /^linear-gradient\(([\s\S]*)\)$/.exec(layer.trim())
  assert.ok(match, `expected a linear-gradient layer, got ${layer}`)
  return [...match[1].matchAll(/var\(--[a-z0-9-]+\)|rgba\([^)]*\)|#[0-9a-f]{6}\b/gi)]
    .map(stop => ({ ...layerPaint(stop[0]), source: stop[0] }))
}

// 单个颜色：token 先解析成 app.wxss 里的值；transparent 是零透明度
function layerPaint(value) {
  const trimmed = String(value).trim()
  const token = /^var\((--[a-z0-9-]+)\)$/i.exec(trimmed)
  if (token) return layerPaint(tokenValue(token[1]))
  if (trimmed === 'transparent') return { r: 0, g: 0, b: 0, a: 0 }
  return cssColor(trimmed)
}

function tokenValue(name) {
  const match = new RegExp(`${name}\\s*:\\s*([^;]+);`).exec(readSource('app.wxss'))
  assert.ok(match, `expected ${name} in app.wxss`)
  return match[1].trim()
}

function cssColor(value) {
  const resolved = String(value).trim()
  if (/^#[0-9a-f]{6}$/i.test(resolved)) return { ...hex(resolved), a: 1 }
  const rgba = /^rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([\d.]+)\s*\)$/.exec(resolved)
  assert.ok(rgba, `expected a hex or rgba color, got ${value}`)
  return {
    r: Number(rgba[1]) / 255,
    g: Number(rgba[2]) / 255,
    b: Number(rgba[3]) / 255,
    a: Number(rgba[4])
  }
}

function exactRuleBody(relativePath, selector) {
  const css = readSource(relativePath).replace(/\/\*[\s\S]*?\*\//g, '')
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = new RegExp(`(?:^|[}\\n])\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(css)
  if (match) return match[1]

  // 共享分段样式把同一组声明写给三页类名；原精确规则未命中时才读取选择器组成员。
  const rule = parseWxssRules(readSource(relativePath))
    .find(candidate => candidate.selectors.includes(selector))
  assert.ok(rule, `expected exact rule ${selector}`)
  return Object.entries(rule.decls).map(([property, value]) => `${property}: ${value};`).join('\n')
}

function exactDeclaration(relativePath, selector, property) {
  const decl = new RegExp(`(?:^|\\s)${property}\\s*:\\s*([^;]+);`).exec(exactRuleBody(relativePath, selector))
  assert.ok(decl, `expected ${property} on ${selector}`)
  return decl[1].trim()
}

function hex(value) {
  const match = /^#([0-9a-f]{6})$/i.exec(value)
  return {
    r: Number.parseInt(match[1].slice(0, 2), 16) / 255,
    g: Number.parseInt(match[1].slice(2, 4), 16) / 255,
    b: Number.parseInt(match[1].slice(4, 6), 16) / 255
  }
}

function composite(background, foreground, alpha) {
  return {
    r: foreground.r * alpha + background.r * (1 - alpha),
    g: foreground.g * alpha + background.g * (1 - alpha),
    b: foreground.b * alpha + background.b * (1 - alpha)
  }
}

function toHex(color) {
  const channel = (value) => Math.round(value * 255).toString(16).padStart(2, '0')
  return `#${channel(color.r)}${channel(color.g)}${channel(color.b)}`
}

function cssLayer(declared) {
  const value = declared.trim()
  if (value === 'transparent' || value === 'none') return { color: { r: 0, g: 0, b: 0 }, alpha: 0 }
  const rgba = /^rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(0?\.\d+|1(?:\.0*)?)\s*\)$/.exec(value)
  assert.ok(rgba, `expected a color layer, got ${value}`)
  return {
    color: {
      r: Number(rgba[1]) / 255,
      g: Number(rgba[2]) / 255,
      b: Number(rgba[3]) / 255
    },
    alpha: Number(rgba[4])
  }
}

function resolvePaint(declared) {
  const value = declared.trim()
  if (value.startsWith('var(')) {
    const name = value.slice(4, -1).trim()
    const match = new RegExp(`${name}\\s*:\\s*(#[0-9a-f]{6})`, 'i').exec(readSource('app.wxss'))
    assert.ok(match, `expected ${name} in app.wxss`)
    return match[1]
  }
  assert.match(value, /^#[0-9a-f]{6}$/i)
  return value
}

function paint(declared, background) {
  const rgba = /^rgba\(\s*255\s*,\s*255\s*,\s*255\s*,\s*(0?\.\d+|1(?:\.0*)?)\s*\)$/.exec(declared.trim())
  if (rgba) return toHex(composite(background, { r: 1, g: 1, b: 1 }, Number(rgba[1])))
  assert.match(declared.trim(), /^#[0-9a-f]{6}$/i)
  return declared.trim()
}
