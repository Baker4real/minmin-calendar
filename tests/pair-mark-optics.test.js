const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')

const { parseWxssRules } = require('./designTokens')
const { createMiniProgram } = require('./helpers/miniProgram')
const { listed } = require('./helpers/recordPages')
const { readSource } = require('./sourceFiles')
const { evaluateWxmlExpression, wxmlOpeningTags } = require('./wxmlTemplate')

const root = path.join(__dirname, '..')
const brandCss = fs.readFileSync(path.join(root, 'pages/shared/brand-hearts.wxss'), 'utf8')
const brandRules = parseWxssRules(brandCss)

function declarations(selector, rules = brandRules) {
  const rule = rules.find(candidate => candidate.selectors.includes(selector))
  assert.ok(rule, `expected ${selector}`)
  return rule.decls
}

function inlineSvg(selector) {
  const asset = /url\("(data:image\/svg\+xml,[^"]+)"\)/.exec(declarations(selector)['background-image'] || '')
  assert.ok(asset, `${selector} must use an inline SVG rather than a requested image`)
  return decodeURIComponent(asset[1])
}

function gradient(svg, id) {
  const match = svg.match(new RegExp(`<linearGradient id="${id}"[\\s\\S]*?<\\/linearGradient>`))
  assert.ok(match, `expected ${id}`)
  return match[0]
}

test('paired navbar hearts use dedicated small-size optics without changing the large badge', () => {
  const generator = fs.readFileSync(path.join(root, 'tests/tools/generateBrandAssets.cjs'), 'utf8')
  const sourceHeart = /const HEART = '([^']+)'/.exec(generator)
  assert.ok(sourceHeart, 'the shared heart geometry comes from the brand generator')

  for (const [name, color] of [['rose', '#FFAB9F'], ['lavender', '#C4A0D2']]) {
    const svg = inlineSvg(`.nav-pair-mark .nav-pair-heart-${name}`)
    assert.ok(svg.includes(sourceHeart[1]), `${name} keeps the same heart outline`)
    const fill = gradient(svg, `${name}-fill`)
    const fillOpacities = [...fill.matchAll(/stop-opacity="([^"]+)"/g)].map(match => match[1])
    assert.deepEqual(fillOpacities, ['.52', '.34', '.20'], `${name} uses the 52%-20% small-size fill staircase`)
    assert.ok(fill.includes(`stop-color="${color}"`))
    const edge = gradient(svg, `${name}-edge`)
    assert.ok(edge.includes('stop-color="#FFFFFF" stop-opacity=".92"'), `${name} has a 92% edge highlight`)
    assert.ok(!svg.includes('M -52 35'), `${name} drops the weak lower reflection at small size`)
    assert.ok(!svg.includes('<filter'), `${name} does not shrink an expensive blur filter into the navbar`)
    assert.ok(!/\b(?:href|src)=/.test(svg), `${name} has no external resource reference`)

    const largeBadge = inlineSvg(`.brand-heart-${name}`)
    assert.ok(largeBadge.includes(`stop-color="${color}" stop-opacity=".36"`), `${name} large badge keeps its 36% fill`)
  }
})

test('pair mark follows only a paired Room and yields the whole title slot to the sync pill', async t => {
  const wxml = readSource(path.join(root, 'pages/index/index.wxml'), 'utf8')
  const tags = wxmlOpeningTags(wxml)
  const hasClass = (tag, name) => (tag.attrs.class || '').replace(/\{\{[\s\S]*?\}\}/g, '').split(/\s+/).includes(name)
  const pairTag = tags.find(tag => hasClass(tag, 'nav-pair-mark'))
  const titleTag = tags.find(tag => hasClass(tag, 'nav-title'))
  const syncTag = tags.find(tag => hasClass(tag, 'sync-pill'))
  assert.ok(pairTag && titleTag && syncTag)
  assert.equal(titleTag.attrs['wx:elif'], '{{title}}')
  assert.equal(syncTag.attrs['wx:if'], '{{syncStatusMounted}}')
  assert.match(fs.readFileSync(path.join(root, 'pages/index/index.wxml'), 'utf8'), /showPairMark: roomPaired/)

  const pairVisible = data => {
    const scoped = { title: '美少女的日历', ...data, showPairMark: data.roomPaired }
    const evaluate = (tag, name) => Boolean(evaluateWxmlExpression(
      tag.attrs[name].replace(/^\{\{|\}\}$/g, ''),
      scoped
    ))
    const syncMounted = evaluate(syncTag, 'wx:if')
    const titleVisible = !syncMounted && evaluate(titleTag, 'wx:elif')
    return titleVisible && evaluate(pairTag, 'wx:if')
  }

  for (const [roomStatus, expected] of [['paired', true], ['waiting', false], [null, false]]) {
    const app = createMiniProgram({ storage: { roomCode: 'ROOM01' } })
    t.after(() => app.teardown())
    for (const collection of ['periods', 'memories']) {
      app.cloud.when({ name: 'dataOp', data: { action: 'list', collection } }).reply(listed([], roomStatus))
    }
    const home = app.launch('/pages/index/index')
    await app.settle()
    const data = app.rendered(home)
    assert.equal(data.roomPaired, expected, `${roomStatus} Room pairing projection`)
    assert.equal(pairVisible(data), expected, `${roomStatus} Room pair-mark visibility`)
    assert.equal(pairVisible({ ...data, syncStatusMounted: true, syncStatusPhase: 'open' }), false, 'the sync pill replaces the paired title group')
  }

  const app = createMiniProgram({ storage: { roomCode: 'ROOM01' } })
  t.after(() => app.teardown())
  for (const collection of ['periods', 'memories']) {
    app.cloud.when({ name: 'dataOp', data: { action: 'list', collection } }).reply(listed([], 'paired'))
  }
  const home = app.launch('/pages/index/index')
  await app.settle()
  assert.equal(pairVisible(app.rendered(home)), true)
  app.wx.removeStorageSync('roomCode')
  app.cloud.when('getMyRoom').reply({ code: 0, room: null })
  app.hide()
  app.show()
  await app.settle()
  assert.equal(app.rendered(home).noRoom, true)
  assert.equal(pairVisible(app.rendered(home)), false, 'unbound Home hides the pair mark')
})

test('paired navbar heart assets preserve their geometry and add no animation or network request', () => {
  const navRules = parseWxssRules(fs.readFileSync(path.join(root, 'pages/shared/nav-bar.wxss'), 'utf8'))
  assert.equal(declarations('.nav-pair-mark', navRules).width, '44rpx')
  assert.equal(declarations('.nav-pair-mark', navRules).height, '40rpx')
  assert.equal(declarations('.nav-pair-mark .nav-pair-heart-lavender', navRules).left, '10rpx')
  assert.equal(declarations('.nav-pair-mark .nav-pair-heart-lavender', navRules).top, '0')
  assert.equal(declarations('.nav-pair-mark .nav-pair-heart-rose', navRules).left, '0')
  assert.equal(declarations('.nav-pair-mark .nav-pair-heart-rose', navRules).top, '3rpx')

  for (const rule of brandRules.filter(candidate => candidate.selectors.some(selector => selector.includes('nav-pair')))) {
    assert.ok(!Object.keys(rule.decls).some(property => property === 'animation' || property === 'transition'))
    for (const value of Object.values(rule.decls)) {
      for (const match of String(value).matchAll(/url\("([^"]+)"\)/g)) {
        assert.ok(match[1].startsWith('data:image/svg+xml,'), 'pair artwork must not issue a network request')
      }
    }
  }
})
