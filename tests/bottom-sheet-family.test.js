const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const { parseWxssRules } = require('./designTokens')
const { readSource } = require('./sourceFiles')
const { renderWxmlAttribute, wxmlOpeningTags } = require('./wxmlTemplate')

const repoRoot = path.join(__dirname, '..')
const pages = [
  ['pages/index/index.wxml', 4, { sharedBottomSheet: 1, homeBottomSheet: 3 }],
  ['pages/settings/settings.wxml', 2, { sharedBottomSheet: 1, settingsHelpBottomSheet: 1 }],
  ['pages/period/edit/edit.wxml', 2, { sharedBottomSheet: 2 }],
  ['pages/memory/edit/edit.wxml', 2, { sharedBottomSheet: 2 }],
  ['pages/bind/bind.wxml', 1, { sharedBottomSheet: 1 }]
]

const SHEET_TEMPLATE_FILES = [
  { file: 'pages/shared/confirmation-sheet.wxml', shell: 'sharedBottomSheet', allowVinyl: false },
  { file: 'pages/index/home-sheets.wxml', shell: 'homeBottomSheet', allowVinyl: true },
  { file: 'pages/settings/help-sheet.wxml', shell: 'settingsHelpBottomSheet', allowVinyl: false }
]

const SHEET_SHELL_NAMES = new Set(SHEET_TEMPLATE_FILES.map(item => item.shell))

function declarations(file, selector) {
  return Object.assign({}, ...parseWxssRules(readSource(path.join(repoRoot, file), 'utf8'))
    .filter(rule => rule.selectors.includes(selector))
    .map(rule => rule.decls))
}

test('all bottom sheets use the shared sheet family shell, sharedSheetHead chrome, page guard and reduced-motion probe', () => {
  for (const [file, sheetCount, expectedShells] of pages) {
    const raw = fs.readFileSync(path.join(repoRoot, file), 'utf8')
    const invocations = wxmlOpeningTags(raw).filter(tag => tag.tag === 'template')
    const shellInvocations = invocations.filter(tag => SHEET_SHELL_NAMES.has(tag.attrs.is))
    assert.equal(shellInvocations.length, sheetCount, `${file} uses bottom-sheet shells for every sheet`)
    const actualCounts = {}
    for (const tag of shellInvocations) actualCounts[tag.attrs.is] = (actualCounts[tag.attrs.is] || 0) + 1
    assert.deepEqual(actualCounts, expectedShells, `${file} routes cross-page vs page-local sheets to their scoped shell templates`)
    assert.equal(invocations.filter(tag => tag.attrs.is === 'sharedSheetPage').length, 1, `${file} shares one page guard and probe`)

    const expanded = readSource(path.join(repoRoot, file), 'utf8')
    assert.equal((expanded.match(/<wxs\s+module="sheetDrag"\s/g) || []).length, 1, `${file} expands the template-local WXS module once`)
    const nodes = wxmlOpeningTags(expanded)
    assert.equal(nodes.filter(tag => tag.classes.includes('reduced-motion-probe')).length, 1, `${file} mounts one probe`)
    assert.equal(nodes.filter(tag => tag.tag === 'page-container' && tag.attrs.bindbeforeleave === 'onSheetSystemBack').length, 1, `${file} mounts one return guard`)
    assert.equal(nodes.filter(tag => tag.classes.includes('day-sheet-mask')).length, sheetCount, `${file} uses the shared mask`)
    assert.equal(nodes.filter(tag => tag.classes.includes('sheet-drag-zone') && tag.attrs.bindtouchcancel === '{{sheetDrag.touchCancel}}').length, sheetCount, `${file} routes every touch cancellation through sheetDrag`)
  }
})

test('sheet template files own their WXS module scope and keep vinylTouch isolated to Home', () => {
  for (const { file, shell, allowVinyl } of SHEET_TEMPLATE_FILES) {
    const raw = fs.readFileSync(path.join(repoRoot, file), 'utf8')
    assert.equal(
      (raw.match(/<wxs\s+module="sheetDrag"\s+src="\.\.\/\.\.\/utils\/sheetDrag\.wxs"><\/wxs>/g) || []).length,
      1,
      `${file} must declare sheetDrag once inside its template scope`
    )
    assert.equal(
      raw.includes('vinylTouch'),
      allowVinyl,
      allowVinyl ? `${file} owns Home vinylTouch.wxs` : `${file} must not reference Home vinylTouch.wxs`
    )
    const tags = wxmlOpeningTags(raw)
    assert.ok(tags.some(tag => tag.tag === 'template' && tag.attrs.name === shell), `${file} defines ${shell}`)
    assert.ok(
      tags.some(tag => tag.tag === 'template' && tag.attrs.is === 'sharedSheetHead'),
      `${file} reuses sharedSheetHead for the drag-zone header chrome`
    )
  }
  for (const [file] of pages) {
    const raw = fs.readFileSync(path.join(repoRoot, file), 'utf8')
    assert.equal(raw.includes('<wxs module="sheetDrag"'), false, `${file} must consume the template-local WXS binding`)
    if (file !== 'pages/index/index.wxml') {
      const expanded = readSource(path.join(repoRoot, file), 'utf8')
      assert.equal(expanded.includes('vinylTouch'), false, `${file} must never load Home vinylTouch.wxs`)
    }
  }
})

test('shared sheet drag zones light the handle rose while pressed and instantly under reduced motion', () => {
  const sharedWxml = fs.readFileSync(path.join(repoRoot, 'pages/shared/confirmation-sheet.wxml'), 'utf8')
  const dragZone = wxmlOpeningTags(sharedWxml).find(tag => tag.classes.includes('sheet-drag-zone'))
  assert.ok(dragZone)
  assert.equal(dragZone.attrs['hover-class'], 'sheet-drag-zone-hover')

  const sharedWxss = readSource(path.join(repoRoot, 'pages/shared/confirmation-sheet.wxss'), 'utf8')
  assert.match(sharedWxss, /\.sheet-handle\s*\{[^}]*transition:\s*background-color var\(--duration-press\) ease/)
  assert.match(sharedWxss, /\.sheet-drag-zone:active \.sheet-handle,\s*\.sheet-drag-zone\.sheet-drag-zone-hover \.sheet-handle\s*\{[^}]*background-color:\s*rgba\(255,171,159,0\.55\)/)
  const reduced = sharedWxss.slice(sharedWxss.indexOf('@media (prefers-reduced-motion: reduce)'))
  assert.match(reduced, /\.sheet-handle,[\s\S]*?transition:\s*none/)
})

test('shared sheet masks catch touch move and page-meta locks scrolling only while obscured', () => {
  const sharedDir = path.join(repoRoot, 'pages/shared')
  const templateFiles = [
    ...fs.readdirSync(sharedDir).filter(file => file.endsWith('.wxml')).map(name => `pages/shared/${name}`),
    ...SHEET_TEMPLATE_FILES.map(item => item.file).filter(file => !file.startsWith('pages/shared/'))
  ]
  for (const rel of templateFiles) {
    const templateRaw = fs.readFileSync(path.join(repoRoot, rel), 'utf8')
    for (const restricted of ['page-meta', 'navigation-bar']) {
      assert.equal(
        wxmlOpeningTags(templateRaw).filter(tag => tag.tag === restricted).length,
        0,
        `${rel}: <${restricted}> must live directly at page root, never inside a <template> virtual wrapper`
      )
    }
  }

  const appPages = JSON.parse(fs.readFileSync(path.join(repoRoot, 'app.json'), 'utf8')).pages || []
  for (const route of appPages) {
    const pageRaw = fs.readFileSync(path.join(repoRoot, `${route}.wxml`), 'utf8')
    const rawRendered = wxmlOpeningTags(pageRaw).filter(tag => tag.tag !== 'import' && tag.tag !== 'wxs')
    const rawMetas = rawRendered.filter(tag => tag.tag === 'page-meta')
    if (rawMetas.length > 0) {
      assert.equal(rawMetas.length, 1, `${route}.wxml mounts at most one page-meta`)
      assert.equal(rawRendered[0], rawMetas[0], `${route}.wxml keeps page-meta as its first direct node`)
      for (const forbidden of ['wx:if', 'wx:elif', 'wx:else', 'wx:for']) {
        assert.equal(Object.hasOwn(rawMetas[0].attrs, forbidden), false, `${route}.wxml page-meta must not use ${forbidden}`)
      }
    }
  }

  for (const [file, sheetCount] of pages) {
    const raw = fs.readFileSync(path.join(repoRoot, file), 'utf8')
    const rawTags = wxmlOpeningTags(raw)
    const rawRendered = rawTags.filter(tag => tag.tag !== 'import' && tag.tag !== 'wxs')
    const rawMetas = rawRendered.filter(tag => tag.tag === 'page-meta')
    assert.equal(rawMetas.length, 1, `${file} declares one direct top-level page-meta`)
    assert.equal(rawRendered[0], rawMetas[0], `${file} keeps page-meta as its first direct node (not inside <template>)`)
    for (const forbidden of ['wx:if', 'wx:elif', 'wx:else', 'wx:for']) {
      assert.equal(Object.hasOwn(rawMetas[0].attrs, forbidden), false, `${file} page-meta must not use ${forbidden}`)
    }

    const pageInvocation = rawTags.find(tag => tag.tag === 'template' && tag.attrs.is === 'sharedSheetPage')
    assert.ok(pageInvocation, `${file} invokes the shared sheet page`)

    const nodes = wxmlOpeningTags(readSource(path.join(repoRoot, file), 'utf8'))
    const masks = nodes.filter(tag => tag.classes.includes('day-sheet-mask'))
    assert.equal(masks.filter(tag => tag.attrs.catchtouchmove === 'noop').length, sheetCount, `${file} catches movement on every shared mask`)
    const metas = nodes.filter(tag => tag.tag === 'page-meta')
    assert.equal(metas.length, 1, `${file} mounts one page-meta`)
    assert.equal(nodes[0], metas[0], `${file} keeps page-meta as its first rendered node`)
    assert.equal(renderWxmlAttribute(metas[0].attrs['page-style'], { pageObscured: true }), 'overflow: hidden;')
    assert.equal(renderWxmlAttribute(metas[0].attrs['page-style'], { pageObscured: false }), '')
  }
})

test('shared sheets keep chrome fixed above a cropped independently scrolling body with concentric close geometry', () => {
  for (const { file } of SHEET_TEMPLATE_FILES) {
    const nativeWxml = fs.readFileSync(path.join(repoRoot, file), 'utf8')
    const nativeBody = wxmlOpeningTags(nativeWxml).find(tag => tag.classes.includes('sheet-body'))
    assert.ok(nativeBody, `${file} defines .sheet-body`)
    assert.equal(nativeBody.tag, 'scroll-view')
    assert.equal(nativeBody.attrs['scroll-y'], '{{true}}')
    assert.equal(nativeBody.attrs.enhanced, '{{true}}')
    assert.equal(nativeBody.attrs['show-scrollbar'], '{{false}}')
    assert.equal(nativeBody.attrs['scroll-top'], undefined, `${file}: scrolling remains native and uncontrolled`)
  }

  const panel = declarations('pages/shared/confirmation-sheet.wxss', '.day-action-sheet')
  assert.equal(panel.display, 'flex')
  assert.equal(panel['flex-direction'], 'column')
  assert.equal(panel.overflow, 'hidden')
  assert.equal(panel['overflow-y'], undefined, 'the rounded outer frame no longer owns vertical scrolling')
  assert.equal(panel.padding, '18rpx 28rpx 22rpx')
  assert.equal(declarations('pages/shared/confirmation-sheet.wxss', '.sheet-drag-zone').flex, '0 0 auto')

  const body = declarations('app.wxss', '.sheet-body')
  assert.equal(body.flex, '0 0 auto')
  assert.equal(body.height, undefined, 'short sheets remain content-sized')
  assert.equal(body['max-height'], 'calc(82vh - 176rpx - 2px - var(--safe-bottom, env(safe-area-inset-bottom, 0px)))')
  assert.equal(declarations('app.wxss', '.calendar-jump-sheet .sheet-body')['max-height'], 'calc(86vh - 178rpx - 2px - var(--safe-bottom, env(safe-area-inset-bottom, 0px)))')
  assert.equal(declarations('app.wxss', '.calendar-info-panel .sheet-body')['max-height'], 'calc(84vh - 176rpx - 2px - var(--safe-bottom, env(safe-area-inset-bottom, 0px)))')
  assert.equal(body['min-height'], '0')
  assert.equal(body['overflow-y'], 'auto')
  assert.equal(body['scrollbar-width'], 'none')
  assert.equal(body['scrollbar-color'], 'transparent transparent')
  const scrollbar = declarations('app.wxss', '.sheet-body::-webkit-scrollbar')
  assert.equal(scrollbar.width, '0')
  assert.equal(scrollbar.height, '0')
  assert.equal(scrollbar.color, 'transparent')

  const close = declarations('pages/shared/confirmation-sheet.wxss', '.sheet-close')
  assert.equal(close.width, '88rpx')
  assert.equal(close.height, '88rpx')
  assert.equal(close.background, 'transparent')
  const surface = declarations('pages/shared/confirmation-sheet.wxss', '.sheet-close-surface')
  assert.equal(surface.width, '64rpx')
  assert.equal(surface.height, '64rpx')
  assert.equal(surface['border-radius'], 'var(--radius-circle)')
  assert.equal(surface.background, 'var(--glass-bg)')
  assert.equal(surface.border, '1px solid rgba(255,255,255,0.20)')

  const shared = fs.readFileSync(path.join(repoRoot, 'pages/shared/confirmation-sheet.wxml'), 'utf8')
  const closeNode = wxmlOpeningTags(shared).find(tag => tag.classes.includes('sheet-close'))
  const surfaceNode = wxmlOpeningTags(shared).find(tag => tag.classes.includes('sheet-close-surface'))
  const closeIcon = wxmlOpeningTags(shared).find(tag => tag.classes.includes('ui-icon-close'))
  assert.ok(closeNode && surfaceNode && closeIcon)
  assert.equal(closeNode.attrs['aria-label'], '关闭{{sheetName}}')
  assert.ok(closeIcon.classes.includes('ui-icon-36'), 'the #266 geometric vector close icon is preserved')
  assert.equal(closeIcon.attrs['aria-hidden'], 'true')
})

test('nav back and sheet close glass surfaces share rest and pressed treatments without changing their hit slots or scales', () => {
  const controls = [
    {
      file: 'pages/shared/nav-bar.wxss',
      hit: '.nav-back',
      surface: '.nav-back-surface',
      pressedHit: '.nav-back:active',
      pressedSurface: '.nav-back:active .nav-back-surface',
      scale: 'scale(0.94)'
    },
    {
      file: 'pages/shared/confirmation-sheet.wxss',
      hit: '.sheet-close',
      surface: '.sheet-close-surface',
      pressedHit: '.sheet-close:active',
      pressedSurface: '.sheet-close:active .sheet-close-surface',
      scale: 'scale(0.96)'
    }
  ]
  for (const control of controls) {
    const hit = declarations(control.file, control.hit)
    assert.ok(Number.parseFloat(hit.width) >= 88)
    assert.ok(Number.parseFloat(hit.height) >= 88)
    assert.equal(hit.background, 'transparent')
    assert.equal(declarations(control.file, control.pressedHit).transform, control.scale)

    const rules = parseWxssRules(readSource(path.join(repoRoot, control.file), 'utf8'))
    const surfaceRule = rules.find(rule => rule.selectors.includes(control.surface))
    const surface = declarations(control.file, control.surface)
    assert.equal(surface.background, 'var(--glass-bg)')
    assert.equal(surface.border, '1px solid rgba(255,255,255,0.20)')
    assert.match(surfaceRule.decls.transition, /border-color/)

    const pressedRule = rules.find(rule => rule.selectors.includes(control.pressedSurface))
    const pressed = declarations(control.file, control.pressedSurface)
    assert.equal(pressed.background, 'rgba(255,255,255,0.14)')
    assert.equal(pressed['border-color'], 'rgba(255,255,255,0.34)')
    assert.match(pressedRule.decls.transition, /border-color/)
  }
})

test('settings help adopts home sheet geometry while month and day keep their visual modifiers', () => {
  const rawSettings = fs.readFileSync(path.join(repoRoot, 'pages/settings/settings.wxml'), 'utf8')
  const settings = readSource(path.join(repoRoot, 'pages/settings/settings.wxml'), 'utf8')
  assert.match(rawSettings, /sheetId: 'help'/)
  assert.match(rawSettings, /bodyTemplate: 'settingsHelpSheetBody'/)
  assert.match(rawSettings, /helpTopics: helpTopics/)
  assert.match(rawSettings, /sheetDragClear: helpDragClear/)
  assert.doesNotMatch(settings, /help-layer|help-mask|help-slide|help-head/)

  const shared = declarations('pages/shared/confirmation-sheet.wxss', '.day-action-sheet')
  const host = declarations('pages/shared/confirmation-sheet.wxss', '.sheet-host')
  assert.equal(shared['max-height'], '82vh')
  assert.equal(shared.overflow, 'hidden')
  assert.equal(shared['border-radius'], 'var(--radius-xl) var(--radius-xl) var(--radius-lg) var(--radius-lg)')
  assert.equal(host['z-index'], '60')
  assert.equal(host.padding, '0 20rpx')

  const month = declarations('pages/index/index.wxss', '.calendar-jump-sheet')
  const info = declarations('pages/index/index.wxss', '.calendar-info-panel')
  assert.equal(month['max-height'], '86vh')
  assert.equal(info['max-height'], '84vh')
  for (const panel of [shared, month, info]) {
    const fill = panel.background || shared.background
    assert.match(fill, /linear-gradient\([^,]+, var\(--aurora-mid\), var\(--aurora-bg\)/)
    assert.ok(fill.endsWith('var(--aurora-bg2)), var(--glass-fallback)'), fill)
    assert.doesNotMatch(fill, /rgba\(/, 'the reading surface stays opaque over any mask')
  }
})

test('date picker disables native masks, aligns pixel geometry and keeps the disabled confirm contract', () => {
  const shared = fs.readFileSync(path.join(repoRoot, 'pages/shared/confirmation-sheet.wxml'), 'utf8')
  const nodes = wxmlOpeningTags(shared)
  const frame = nodes.find(tag => tag.classes.includes('date-picker-columns'))
  const picker = nodes.find(tag => tag.tag === 'picker-view')
  assert.ok(frame)
  assert.ok(picker)
  assert.equal(frame.attrs.style, 'height: {{datePickerHeight}}px; --date-picker-mask-height: {{datePickerMaskHeight}}px;')
  assert.equal(picker.attrs.style, 'height: {{datePickerHeight}}px;')
  assert.equal(picker.attrs['mask-style'], 'background-image: none; border: 0;')

  const indicator = Object.fromEntries(picker.attrs['indicator-style'].split(';').map(part => part.trim()).filter(Boolean).map(part => {
    const separator = part.indexOf(':')
    return [part.slice(0, separator).trim(), part.slice(separator + 1).trim()]
  }))
  assert.equal(indicator.height, '{{datePickerRowHeight}}px')
  assert.equal(indicator.top, '{{datePickerIndicatorTop}}px')
  assert.equal(indicator['box-sizing'], 'border-box')
  assert.equal(indicator['background-color'], 'rgba(255,171,159,0.10)')
  assert.equal(indicator.border, '0', 'the default bright column separators are cleared')
  assert.equal(indicator['border-top'], '1px solid rgba(255,171,159,0.32)')
  assert.equal(indicator['border-bottom'], '1px solid rgba(255,171,159,0.32)')

  const options = nodes.filter(tag => tag.classes.includes('date-picker-option'))
  assert.equal(options.length, 3)
  for (const option of options) {
    assert.equal(option.attrs.style, 'height: {{datePickerRowHeight}}px; line-height: {{datePickerRowHeight}}px;')
  }

  const columns = declarations('pages/shared/confirmation-sheet.wxss', '.date-picker-columns')
  assert.equal(columns.position, 'relative')
  assert.equal(columns.padding, '0 24rpx')
  assert.equal(columns['box-sizing'], 'border-box')
  assert.equal(columns.height, undefined, 'runtime pixels replace the fixed rpx container height')
  assert.equal(declarations('pages/shared/confirmation-sheet.wxss', '.date-picker-view').height, undefined)
  const option = declarations('pages/shared/confirmation-sheet.wxss', '.date-picker-option')
  assert.equal(option.height, undefined)
  assert.equal(option['line-height'], undefined)

  for (const [selector, edge, direction] of [
    ['.date-picker-columns::before', 'top', 'bottom'],
    ['.date-picker-columns::after', 'bottom', 'top']
  ]) {
    const mask = declarations('pages/shared/confirmation-sheet.wxss', selector)
    assert.equal(mask.content, "''")
    assert.equal(mask.position, 'absolute')
    assert.equal(mask[edge], '0')
    assert.equal(mask.left, '0')
    assert.equal(mask.right, '0')
    assert.equal(mask.height, 'var(--date-picker-mask-height)')
    assert.equal(mask['background-image'], `linear-gradient(to ${direction}, var(--glass-fallback) 0%, rgba(33,30,40,0) 100%)`)
    assert.equal(mask['background-repeat'], 'no-repeat')
    assert.equal(mask['pointer-events'], 'none')
  }
  assert.doesNotMatch(shared, /rgba\(28,32,71/)
  assert.doesNotMatch(fs.readFileSync(path.join(repoRoot, 'pages/shared/confirmation-sheet.wxss'), 'utf8'), /rgba\(28,32,71/)

  const confirm = nodes.find(tag => tag.attrs.bindtap === 'onDatePickerConfirm')
  assert.ok(confirm)
  assert.equal(confirm.tag, 'button')
  assert.equal(confirm.attrs.disabled, '{{datePickerPicking}}')
  assert.equal(confirm.attrs['aria-disabled'], '{{datePickerPicking}}')
  assert.equal(declarations('app.wxss', '.btn-premium.disabled').opacity, '0.55')
  const disabled = declarations('pages/shared/confirmation-sheet.wxss', 'button.date-picker-confirm[disabled]')
  assert.equal(disabled.background, 'var(--aurora-pink)', 'native disabled buttons keep the rose surface instead of the UA gray fill')
  assert.equal(disabled.color, 'var(--text-on-accent)', 'native disabled buttons keep navy label text')
})

test('bottom sheet calls keep template data flat and narrow forwarded fields to each shell scope', () => {
  for (const [file] of pages) {
    const raw = fs.readFileSync(path.join(repoRoot, file), 'utf8')
    const invocations = wxmlOpeningTags(raw).filter(tag => tag.tag === 'template' && SHEET_SHELL_NAMES.has(tag.attrs.is))
    for (const tag of invocations) {
      assert.doesNotMatch(tag.attrs.data || '', /\bbody\s*:\s*\{/, `${file} must not nest an object literal in template data`)
    }
  }

  const shared = fs.readFileSync(path.join(repoRoot, 'pages/shared/confirmation-sheet.wxml'), 'utf8')
  const homeSheets = fs.readFileSync(path.join(repoRoot, 'pages/index/home-sheets.wxml'), 'utf8')
  const helpSheet = fs.readFileSync(path.join(repoRoot, 'pages/settings/help-sheet.wxml'), 'utf8')

  const sharedFields = [
    'confirmationDateText', 'confirmationContent', 'confirmationActions', 'confirmationHasDanger',
    'datePickerName', 'datePickerYears', 'datePickerMonths', 'datePickerDays', 'datePickerValue', 'datePickerPicking',
    'datePickerRowHeight', 'datePickerHeight', 'datePickerMaskHeight', 'datePickerIndicatorTop',
    'datePickerYearAria', 'datePickerMonthAria', 'datePickerDayAria', 'datePickerConfirmAria'
  ]
  const homeFields = [
    'year', 'month', 'jumpYear', 'jumpMonth', 'jumpYearAtMin', 'jumpYearAtMax', 'jumpMonths',
    'selectedDayDetail', 'daySheetMode', 'dayDetailFade', 'dayActionBusy', 'periodBandSample', 'calendarDensity',
    'infoSheetMode', 'predictionExplanation', 'monthlyRecap', 'legendItems'
  ]
  const settingsFields = ['helpTopics']

  for (const field of sharedFields) assert.ok(shared.includes(`${field}: ${field}`), `sharedBottomSheet forwards ${field}`)
  for (const field of [...homeFields, ...settingsFields]) {
    assert.equal(shared.includes(`${field}: ${field}`), false, `sharedBottomSheet must not forward page-local field ${field}`)
  }
  for (const field of homeFields) assert.ok(homeSheets.includes(`${field}: ${field}`), `homeBottomSheet forwards ${field}`)
  for (const field of [...sharedFields, ...settingsFields]) {
    assert.equal(homeSheets.includes(`${field}: ${field}`), false, `homeBottomSheet must not forward unrelated field ${field}`)
  }
  for (const field of settingsFields) assert.ok(helpSheet.includes(`${field}: ${field}`), `settingsHelpBottomSheet forwards ${field}`)
  for (const field of [...sharedFields, ...homeFields]) {
    assert.equal(helpSheet.includes(`${field}: ${field}`), false, `settingsHelpBottomSheet must not forward unrelated field ${field}`)
  }

  for (const file of ['pages/index/index.wxml', 'pages/settings/settings.wxml', 'pages/period/edit/edit.wxml', 'pages/memory/edit/edit.wxml', 'pages/bind/bind.wxml']) {
    const raw = fs.readFileSync(path.join(repoRoot, file), 'utf8')
    const confirmationSheet = wxmlOpeningTags(raw).find(tag =>
      tag.tag === 'template' && tag.attrs.is === 'sharedBottomSheet' && (tag.attrs.data || '').includes("sheetId: 'confirmation'")
    )
    assert.ok(confirmationSheet, `${file} renders the shared confirmation sheet`)
    assert.ok(
      confirmationSheet.attrs.data.includes('confirmationHasDanger: confirmationHasDanger'),
      `${file} forwards confirmationHasDanger to sharedBottomSheet`
    )
  }
})

function findSameTickScrollIntoViewConflicts(wxml) {
  const { wxmlElementTree } = require('./wxmlTemplate')
  const expressions = value => [...String(value || '').matchAll(/\{\{([\s\S]*?)\}\}/g)].map(m => m[1])
  const valueBranches = expr => {
    const q = expr.indexOf('?')
    if (q === -1) return [expr]
    return expr.slice(q + 1).split(':')
  }
  const valuePaths = attr => [...new Set(
    expressions(attr)
      .flatMap(valueBranches)
      .flatMap(branch => [...branch.matchAll(/\b[A-Za-z_][\w]*(?:\.[A-Za-z_][\w]*)+\b/g)].map(m => m[0]))
  )]
  const conflicts = []
  function walkDescendants(node, scrollPaths, scrollExpr) {
    for (const child of node.children || []) {
      const idAttr = child.attrs && child.attrs.id
      if (idAttr && idAttr.includes('{{')) {
        const childPaths = valuePaths(idAttr)
        const shared = scrollPaths.filter(p => childPaths.includes(p))
        if (shared.length) conflicts.push({ scrollExpr, idAttr, shared })
      }
      walkDescendants(child, scrollPaths, scrollExpr)
    }
  }
  function visit(nodes) {
    for (const node of nodes || []) {
      const siv = node.tag === 'scroll-view' && node.attrs && node.attrs['scroll-into-view']
      if (siv && siv.includes('{{')) {
        const scrollPaths = valuePaths(siv)
        if (scrollPaths.length) walkDescendants(node, scrollPaths, siv)
      }
      visit(node.children)
    }
  }
  visit(wxmlElementTree(wxml))
  return conflicts
}

test('scroll-view scroll-into-view never shares the same dynamic binding as a descendant conditional id', () => {
  const buggy = `<scroll-view scroll-y="{{true}}" scroll-into-view="{{monthlyRecap.cursor.index < 0 ? '' : monthlyRecap.cursor.anchor}}"><view id="{{monthlyRecap.cursor.index == index ? monthlyRecap.cursor.anchor : ''}}"></view></scroll-view>`
  const bugHits = findSameTickScrollIntoViewConflicts(buggy)
  assert.equal(bugHits.length, 1, 'negative control must catch same-tick dynamic id + scroll-into-view race')
  assert.deepEqual(bugHits[0].shared, ['monthlyRecap.cursor.anchor'])

  const wxmlFiles = []
  const scan = dir => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) scan(full)
      else if (entry.name.endsWith('.wxml')) wxmlFiles.push(path.relative(repoRoot, full).replaceAll('\\', '/'))
    }
  }
  scan(path.join(repoRoot, 'pages'))
  assert.ok(wxmlFiles.length > 0)
  for (const file of wxmlFiles) {
    const raw = fs.readFileSync(path.join(repoRoot, file), 'utf8')
    const hits = findSameTickScrollIntoViewConflicts(raw)
    assert.deepEqual(hits, [], `${file} must commit descendant dynamic id before updating scroll-into-view`)
  }
})

test('non-home sheets share one page-obscuring decorator so help, confirmation and datePicker stay synchronized through switches and overlapping exits', async (t) => {
  const { createMiniProgram } = require('./helpers/miniProgram')
  const { confirmationSheet, confirmationSheetData, settingsHelpSheet } = require('../utils/confirmationSheet')
  const { datePickerSheet, datePickerSheetData } = require('../utils/datePickerSheet')

  function makeNonHomePage() {
    const page = {
      data: {
        ...confirmationSheetData(),
        ...datePickerSheetData(),
        helpOpen: false,
        helpMounted: false,
        helpPhase: 'closed',
        helpDragClear: { token: 0, action: '', sheet: 'help' }
      },
      setData(patch, callback) {
        Object.assign(this.data, patch)
        if (typeof callback === 'function') callback()
      }
    }
    return page
  }

  await t.test('unmounting datePicker while help stays open keeps pageObscured, sheetExitGuard and native tabBar hidden', async (t) => {
    const app = createMiniProgram()
    t.after(() => app.teardown())
    const page = makeNonHomePage()

    settingsHelpSheet(page).open(page)
    await app.settle()
    assert.equal(page.data.helpPhase, 'open')
    assert.equal(page.data.pageObscured, true)
    assert.equal(page.data.sheetExitGuard, true)
    assert.equal(app.tabBar.visible, false)

    datePickerSheet(page).open({ label: '开始日期', value: '2026-06-20', maxDate: '2026-06-26', onConfirm() {} })
    await app.settle()
    assert.equal(page.data.datePickerPhase, 'open')
    assert.equal(page.data.pageObscured, true)
    assert.equal(app.tabBar.visible, false)

    datePickerSheet(page).cancel()
    await app.advance(199)
    assert.equal(page.data.datePickerMounted, true)
    assert.equal(page.data.pageObscured, true)
    await app.advance(1)
    assert.equal(page.data.datePickerMounted, false)
    assert.equal(page.data.helpMounted, true)
    assert.equal(page.data.pageObscured, true, 'help is still mounted so pageObscured must remain true')
    assert.equal(page.data.sheetExitGuard, true, 'help is still mounted so sheetExitGuard must remain true')
    assert.equal(app.tabBar.visible, false, 'help is still mounted so native tabBar must stay hidden')

    settingsHelpSheet(page).leave(page)
    await app.advance(200)
    assert.equal(page.data.helpMounted, false)
    assert.equal(page.data.pageObscured, false)
    assert.equal(page.data.sheetExitGuard, false)
    assert.equal(app.tabBar.visible, true)
  })

  await t.test('overlapping leave handoffs between datePicker and help keep page lock and tabBar synchronized', async (t) => {
    const app = createMiniProgram()
    t.after(() => app.teardown())
    const page = makeNonHomePage()

    // datePicker leaving -> help opens -> datePicker unmounts
    datePickerSheet(page).open({ label: '日期', value: '2026-06-20', maxDate: '2026-06-26', onConfirm() {} })
    await app.settle()
    datePickerSheet(page).cancel()
    assert.equal(page.data.datePickerPhase, 'leaving')

    settingsHelpSheet(page).open(page)
    await app.settle()
    assert.equal(page.data.helpPhase, 'open')
    await app.advance(200)
    assert.equal(page.data.datePickerMounted, false)
    assert.equal(page.data.helpPhase, 'open')
    assert.equal(page.data.pageObscured, true)
    assert.equal(page.data.sheetExitGuard, true)
    assert.equal(app.tabBar.visible, false)

    // help leaving -> datePicker opens -> help unmounts
    settingsHelpSheet(page).leave(page)
    assert.equal(page.data.helpPhase, 'leaving')
    datePickerSheet(page).open({ label: '日期', value: '2026-06-20', maxDate: '2026-06-26', onConfirm() {} })
    await app.settle()
    assert.equal(page.data.datePickerPhase, 'open')
    await app.advance(200)
    assert.equal(page.data.helpMounted, false)
    assert.equal(page.data.datePickerPhase, 'open')
    assert.equal(page.data.pageObscured, true)
    assert.equal(page.data.sheetExitGuard, true)
    assert.equal(app.tabBar.visible, false)

    datePickerSheet(page).cancel()
    await app.advance(200)
    assert.equal(page.data.datePickerMounted, false)
    assert.equal(page.data.pageObscured, false)
    assert.equal(page.data.sheetExitGuard, false)
    assert.equal(app.tabBar.visible, true)
  })

  await t.test('confirmation and help share systemBack priority and keep sheetExitGuard until all mounted sheets exit', async (t) => {
    const app = createMiniProgram()
    t.after(() => app.teardown())
    const page = makeNonHomePage()

    settingsHelpSheet(page).open(page)
    await app.settle()
    const pending = confirmationSheet(page).open({
      name: '确认操作',
      title: '确认吗？',
      content: '测试堆叠',
      actions: [{ id: 'cancel', text: '取消', kind: 'secondary' }]
    })
    await app.settle()
    assert.equal(page.data.confirmationPhase, 'open')
    assert.equal(page.data.helpPhase, 'open')

    confirmationSheet(page).systemBack()
    await app.settle()
    assert.equal(page.data.confirmationPhase, 'leaving')
    assert.equal(page.data.helpPhase, 'open')
    assert.equal(page.data.sheetExitGuard, true)
    await app.advance(200)
    assert.equal(await pending, null)
    assert.equal(page.data.confirmationMounted, false)
    assert.equal(page.data.helpMounted, true)
    assert.equal(page.data.pageObscured, true)
    assert.equal(page.data.sheetExitGuard, true)
    assert.equal(app.tabBar.visible, false)

    settingsHelpSheet(page).systemBack(page)
    await app.settle()
    assert.equal(page.data.helpPhase, 'leaving')
    await app.advance(200)
    assert.equal(page.data.helpMounted, false)
    assert.equal(page.data.pageObscured, false)
    assert.equal(page.data.sheetExitGuard, false)
    assert.equal(app.tabBar.visible, true)
  })
})
