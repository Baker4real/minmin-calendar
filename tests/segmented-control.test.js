const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')

const { declarations, parseWxssRules } = require('./designTokens')
const { readRaw } = require('./sourceFiles')
const { wxmlOpeningTags } = require('./wxmlTemplate')

const repoRoot = path.join(__dirname, '..')
const SHARED = 'pages/shared/segmented-control.wxss'
const PAGES = [
  {
    file: 'pages/bind/bind.wxss', wxml: 'pages/bind/bind.wxml', container: '.tab-bar', option: '.tab', variant: 'card',
    indexClass: "segment-thumb-index-{{tab === 'join' ? 1 : 0}}"
  },
  {
    file: 'pages/period/period.wxss', wxml: 'pages/period/period.wxml', container: '.segment-control', option: '.segment-option', variant: 'canvas',
    indexClass: "segment-thumb-index-{{segment === 'memory' ? 1 : 0}}"
  },
  {
    file: 'pages/settings/settings.wxss', wxml: 'pages/settings/settings.wxml', container: '.density-control', option: '.density-option', variant: 'card',
    indexClass: "segment-thumb-index-{{calendarDensity == 'full' ? 1 : 0}}"
  }
]

test('bind, record and settings segmented options share the 26rpx quiet-rose option contract', () => {
  assert.ok(fs.existsSync(path.join(repoRoot, SHARED)), 'the shared segmented stylesheet must exist')

  for (const { file, option } of PAGES) {
    assert.match(
      readRaw(file),
      /@import '\.\.\/shared\/segmented-control\.wxss';/,
      `${file} imports the one shared segmented stylesheet`
    )
    const localOptionRules = parseWxssRules(readRaw(file))
      .filter(rule => rule.selectors.some(selector => selector === option || selector.startsWith(`${option}.`) || selector.startsWith(`${option}:`)))
    assert.deepEqual(localOptionRules, [], `${file} must not keep a local option-style copy`)

    const base = declarations(file, option)
    assert.equal(base['font-size'], 'var(--font-size-caption)')
    assert.match(base.color, /^rgba\(255,255,255,/)
    assert.equal(base['border-radius'], 'var(--radius-md)')
    assert.equal(base['min-height'], '88rpx')
    const defaultRule = parseWxssRules(readRaw(SHARED))
      .find(rule => rule.selectors.includes(option) && rule.decls.transition)
    assert.match(defaultRule.decls.transition, /border-color var\(--duration-state\) ease/)

    const active = declarations(file, `${option}.active`)
    assert.equal(active.color, 'var(--aurora-pink)')
    assert.equal(active.background, 'transparent')
    assert.equal(active['border-color'], 'transparent')

    const activePressed = declarations(file, `${option}:active.active`)
    assert.equal(activePressed.background, 'rgba(255,171,159,0.14)')
    assert.equal(activePressed['border-color'], 'rgba(255,171,159,0.58)')
  }
})

test('card and canvas segmented containers share 4rpx concentric tracks and retain 10rpx option gaps', () => {
  for (const { file, container, variant } of PAGES) {
    const box = declarations(file, container)
    assert.equal(box.display, 'grid')
    assert.equal(box['grid-template-columns'], 'repeat(2, minmax(0, 1fr))')
    assert.equal(box.gap, '10rpx')
    assert.equal(box.padding, '4rpx')
    assert.equal(box['border-radius'], 'var(--radius-card)')

    if (variant === 'canvas') {
      assert.equal(
        box.background,
        'linear-gradient(rgba(255,255,255,0.055), rgba(255,255,255,0.055)), var(--glass-fallback)'
      )
      assert.equal(box.border, '1px solid rgba(255,255,255,0.11)')
    } else {
      assert.equal(box.background, 'rgba(10,27,27,0.45)')
      assert.equal(box.border, '1px solid rgba(255,255,255,0.07)')
    }

    const localContainerRules = parseWxssRules(readRaw(file))
      .filter(rule => rule.selectors.includes(container))
    for (const rule of localContainerRules) {
      assert.deepEqual(
        Object.keys(rule.decls),
        Object.keys(rule.decls).filter(property => property === 'margin' || property.startsWith('margin-')),
        `${file} keeps only page-specific container margins locally`
      )
    }
  }
})

test('record, settings and bind tracks render the selected rose-glass thumb', () => {
  for (const { wxml, indexClass } of PAGES) {
    const thumb = wxmlOpeningTags(readRaw(wxml)).find((tag) => tag.classes.includes('segment-thumb'))
    assert.ok(thumb, `${wxml} renders one shared segment-thumb`)
    assert.equal(thumb.attrs['aria-hidden'], 'true', `${wxml} keeps the decorative thumb silent`)
    assert.ok((thumb.attrs.class || '').includes(indexClass), `${wxml} binds the selected index`)
    if (wxml === 'pages/bind/bind.wxml') {
      assert.equal(thumb.attrs['wx:if'], '{{tab}}', 'bind hides the thumb until an entry is selected')
    }
  }
})

test('two- and three-column segment thumbs keep 24/20rpx concentric radii and accurate index landings', () => {
  const shared = readRaw(SHARED)
  const thumbRule = parseWxssRules(shared).find((rule) =>
    rule.selectors.length === 1 && rule.selectors[0] === '.segment-thumb' && rule.decls.transition !== 'none')
  assert.ok(thumbRule, 'the shared thumb declares its reversible transform transition')
  const thumb = thumbRule.decls
  assert.equal(thumb.position, 'absolute')
  assert.equal(thumb.top, '4rpx')
  assert.equal(thumb.bottom, '4rpx')
  assert.equal(thumb.left, '4rpx')
  assert.equal(thumb.background, 'rgba(255,171,159,0.14)')
  assert.equal(thumb.border, '1px solid rgba(255,171,159,0.48)')
  assert.equal(thumb['border-radius'], 'var(--radius-md)')
  assert.equal(thumb['pointer-events'], 'none')
  assert.equal(thumb.transition, 'transform var(--duration-state) var(--ease-out)')

  const tokens = declarations('app.wxss', 'page')
  assert.equal(tokens['--radius-card'], '24rpx')
  assert.equal(tokens['--radius-md'], '20rpx')
  assert.equal(Number.parseInt(tokens['--radius-card'], 10) - Number.parseInt(tokens['--radius-md'], 10), 4)

  for (const { file, container } of PAGES) {
    assert.equal(declarations(file, `${container}.segment-columns-3`)['grid-template-columns'], 'repeat(3, minmax(0, 1fr))')
    assert.equal(declarations(file, `${container} .segment-thumb`).width, 'calc((100% - 18rpx) / 2)')
    assert.equal(declarations(file, `${container} .segment-thumb.segment-thumb-columns-3`).width, 'calc((100% - 28rpx) / 3)')
  }
  assert.equal(
    declarations('pages/period/edit/edit.wxss', '.segment-control .segment-thumb.segment-thumb-columns-3').width,
    'calc((100% - 28rpx) / 3)',
    'the existing Period three-way track keeps the same target formula'
  )
  for (const [index, transform] of [
    [0, 'translateX(0)'],
    [1, 'translateX(calc(100% + 10rpx))'],
    [2, 'translateX(calc(200% + 20rpx))']
  ]) {
    assert.equal(declarations(PAGES[0].file, `.segment-thumb.segment-thumb-index-${index}`).transform, transform)
  }

  const reduced = parseWxssRules(shared).find((rule) =>
    rule.selectors.includes('.segment-thumb') && rule.decls.transition === 'none')
  assert.ok(reduced, 'reduced motion disables the thumb translation transition')
})

test('settings density control keeps a 44px grid-row floor at narrow viewports while options keep 88rpx', () => {
  const control = declarations('pages/settings/settings.wxss', '.density-control')
  assert.equal(control['grid-auto-rows'], 'minmax(44px, auto)')
  const option = declarations('pages/settings/settings.wxss', '.density-option')
  assert.equal(option['min-height'], '88rpx')
})
