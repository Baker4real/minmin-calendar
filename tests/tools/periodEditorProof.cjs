// Offline Period editor layout replay. The keyboard edge is simulated, not a native IME.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { createMiniProgram } = require('../helpers/miniProgram')
const { readRaw, readSource } = require('../sourceFiles')
const { checkSegment, checkTextContrast } = require('./jadePageProof.cjs')
const { evaluateWxmlExpression, renderWxmlAttribute, wxmlOpeningTags } = require('../wxmlTemplate')
const { browsersPath, workspaceRequire } = require('./playwrightBrowsers.cjs')

const root = path.resolve(__dirname, '../..')
const out = path.join(root, '.scratch', 'period-editor')
const route = 'pages/period/edit/edit'
const css = (readSource('app.wxss') + readSource(route + '.wxss')).replace(/^page\s*\{/gm, 'body {')
const source = readRaw(route + '.wxml')
const form = source.slice(source.indexOf('<view class="page safe-top'), source.indexOf('<template is="sharedBottomSheet"'))
const shared = readRaw('pages/shared/nav-bar.wxml') + readRaw('pages/shared/form-controls.wxml')
const letter = { exports: {} }
new Function('module', shared.match(/<wxs module="letter">([\s\S]*?)<\/wxs>/)[1])(letter)
const templates = new Map([...shared.matchAll(/<template name="(\w+)">([\s\S]*?)<\/template>/g)].map(([, name, body]) => [name, body]))

// Evaluate the actual invocation bindings, including each repeated choice in its own scope.
function render(data) {
  const scope = { pageHidden: false, authorLabel: '', ...data }
  function expand(markup, values) {
    return markup.replace(/<template is="\w+"[^>]+\/>/g, tag => {
      const { attrs } = wxmlOpeningTags(tag)[0]
      const items = attrs['wx:for'] ? evaluateWxmlExpression(attrs['wx:for'].slice(2, -2), values) : [null]
      return items.map(item => {
        const props = evaluateWxmlExpression(attrs.data.slice(1, -1), { ...values, item })
        const body = templates.get(attrs.is).replace(/<template is="brandPairMark"[^>]+\/>/g, '')
          .replace(/<view wx:for="\{\{degreeDots\}\}"[^>]+><\/view>/, dot => dot.repeat(props.degreeDots?.length || 0))
        return renderWxmlAttribute(body, {
          journal: false, letter: letter.exports, syncStatusMounted: false, refreshing: false, syncStatusText: '', syncStatusPhase: '',
          showPairMark: false, degreeDots: null, ...props
        })
      }).join('')
    })
  }
  const grouped = form.replace(/<view\s+wx:for="\{\{symptomGroups\}\}"[\s\S]*?<\/view>\s*<\/view>/, block =>
    data.symptomGroups.map(group => renderWxmlAttribute(expand(block, { ...scope, group }), { ...scope, group })).join(''))
  return renderWxmlAttribute(expand(grouped, scope), scope).replace(/<textarea\b[^>]*\/>/, tag => tag.slice(0, -2) + '></textarea>') + '</view>'
}

function measure({ state, keyboard, note }) {
  function prune(parent) {
    let taken = false
    for (const node of Array.from(parent.children)) {
      const branch = ['wx:if', 'wx:elif', 'wx:else'].find(key => node.hasAttribute(key))
      if (branch) {
        if (branch === 'wx:if') taken = false
        if (taken || (branch !== 'wx:else' && ['', 'false', '0'].includes(node.getAttribute(branch)))) {
          node.remove()
          continue
        }
        taken = true
      }
      prune(node)
    }
  }
  prune(document.body)
  const check = (ok, message) => { if (!ok) throw Error(innerWidth + ' ' + state + ': ' + message) }
  const el = selector => document.querySelector(selector)
  const rect = node => node.getBoundingClientRect()
  const input = el('textarea')
  if (input.getAttribute('disabled') === 'false') input.removeAttribute('disabled')
  input.value = input.getAttribute('value')
  check(input.value === note && input.hasAttribute('auto-height'), 'note or auto-height lost')
  input.style.height = input.scrollHeight + 2 + 'px'
  scrollTo(0, 0)
  const bar = el('.record-actions-fixed')
  const nav = rect(el('.nav-bar'))
  const hit = node => {
    const box = rect(node)
    const target = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
    check(node.contains(target), 'missed ' + node.className)
  }
  check(document.documentElement.scrollWidth <= innerWidth && input.scrollHeight <= input.clientHeight, 'clipped content')
  const accent = getComputedStyle(el('[bindtap=save]')).backgroundColor
  check(getComputedStyle(el('.status-options')).backgroundColor === 'rgba(10, 27, 27, 0.88)', 'status track must use jade well: ' + getComputedStyle(el('.status-options')).backgroundColor)
  check(getComputedStyle(input).backgroundColor === 'rgb(9, 27, 27)', 'note input must use jade well: ' + getComputedStyle(input).backgroundColor)
  const date = el('#field-startDate .form-picker')
  for (const [node, focused] of [[input, state === 'focus'], [date, state === 'picker']]) {
    const style = getComputedStyle(node)
    const ring = style.boxShadow.split(/, (?=rgba?\()/).some(layer => layer !== 'none' && !layer.includes('inset'))
    check((style.borderColor === accent) === focused && ring === focused, node.className + ' unexpected focus border or halo: ' + style.borderColor + ' / ' + style.boxShadow)
  }
  if (state === 'ongoing') {
    date.classList.add(date.getAttribute('hover-class'))
    check(getComputedStyle(date).borderColor === accent, 'pressed date missing outline: ' + getComputedStyle(date).borderColor)
    date.classList.remove(date.getAttribute('hover-class'))
  }
  check(Boolean(el('[bindtap=save]').closest('[aria-hidden=true]')) === (Boolean(keyboard) || state === 'picker'), 'wrong save accessibility')
  // Only replay the underlying form here, not the date sheet obscuring it.
  if (state === 'picker') return { dateFocused: true }
  if (keyboard) {
    check(getComputedStyle(bar).pointerEvents === 'none' && getComputedStyle(bar).opacity === '0', 'save active behind keyboard')
    const space = Number(input.getAttribute('cursor-spacing'))
    check(space > 0 && input.getAttribute('adjust-position') === 'true', 'no caret clearance')
    scrollTo(0, rect(input).bottom + space - innerHeight + keyboard)
    const gap = innerHeight - keyboard - rect(input).bottom
    check(gap >= space - 1 && rect(input).bottom > nav.bottom, 'last line unreachable')
    return { gap, saveHidden: true }
  }
  hit(el('[bindtap=save]'))
  const optional = el('.form-section-title')
  const secondary = getComputedStyle(el('.form-hint')).color
  check(
    getComputedStyle(optional).color === secondary && secondary !== accent && secondary !== getComputedStyle(el('.form-label')).color,
    'optional heading must use secondary text color distinct from coral accent and primary labels'
  )
  check(rect(el('.flow-options')).width >= innerWidth * 0.87, 'flow blocks too narrow')
  const flowDots = [...document.querySelectorAll('.flow-chip')].map(node => [...node.querySelectorAll('.flow-degree-dot')])
  check(flowDots.map(dots => dots.length).join(',') === '1,2,3', 'flow degree dots count mismatch')
  for (const dot of flowDots.flat()) {
    const dotBox = rect(dot)
    check(dotBox.width > 0 && dotBox.height > 0, 'flow degree dot collapsed')
  }
  const symptomGroups = [...document.querySelectorAll('.symptom-group-label')]
  check(symptomGroups.map(node => node.textContent.trim()).join('|') === '身体|情绪与睡眠', 'symptom group labels missing')
  for (const groupLabel of symptomGroups) {
    const labelBox = rect(groupLabel)
    check(labelBox.width > 0 && labelBox.height > 0, 'symptom group label hidden: ' + groupLabel.textContent)
  }
  check(rect(el('.symptom-options')).right - rect(el('.symptom-options').lastElementChild).right > innerWidth * 0.1, 'symptoms stretch across the whole row')
  const choices = [...document.querySelectorAll('[aria-checked]')]
  check(choices.length === 13, 'missing choices')
  const heights = []
  for (const choice of choices) {
    choice.scrollIntoView({ block: 'center' })
    hit(choice)
    heights.push(rect(choice).height)
    const label = choice.querySelector('.choice-chip-label')
    check(rect(label).height <= parseFloat(getComputedStyle(label).fontSize) * 1.6, 'wrapped ' + label.textContent)
    if (choice.getAttribute('aria-role') !== 'checkbox') continue
    const checked = choice.getAttribute('aria-checked') === 'true'
    const tick = getComputedStyle(choice, '::before')
    check(tick.opacity === (checked ? '1' : '0'), 'tick disagrees with ARIA')
    check(parseFloat(tick.borderRightWidth) && parseFloat(tick.borderBottomWidth) && tick.transform !== 'none', 'missing tick')
    check(rect(label).left > rect(choice).left + parseFloat(tick.left) + parseFloat(tick.width) + 2, 'tick overlaps ' + label.textContent)
    const glow = getComputedStyle(choice, '::after')
    check(glow.opacity === (checked ? '1' : '0'), 'chip glow opacity disagrees with ARIA')
    const glowAlpha = Number(/rgba\(255,\s*171,\s*159,\s*([\d.]+)\)/.exec(glow.boxShadow)?.[1] || 0)
    check(glowAlpha >= 0.1 && glowAlpha <= 0.15, 'chip glow must be toned down within [0.1, 0.15]: ' + glow.boxShadow)
    if (checked) {
      const chipStyle = getComputedStyle(choice)
      check(chipStyle.color === accent, 'selected chip text must use coral accent')
      check(chipStyle.borderColor.includes('255, 171, 159'), 'selected chip must keep coral border: ' + chipStyle.borderColor)
      check(chipStyle.backgroundColor !== 'rgba(0, 0, 0, 0)' || chipStyle.backgroundImage !== 'none', 'selected chip must keep light fill')
    }
  }
  const expanded = state === 'known-end'
  check((rect(el('#field-endDate')).height > 0) === expanded, 'wrong end-date visibility')
  scrollTo(0, 0)
  for (const field of document.querySelectorAll('.form-picker:not(.disabled)')) {
    hit(field.querySelector('.form-label'))
    hit(field.querySelector('.date-field-value'))
  }
  if (state === 'blur') {
    scrollTo(0, document.body.scrollHeight)
    const remove = el('[bindtap=delete]')
    check(rect(remove).top > rect(input).bottom && rect(remove).bottom < rect(bar).top, 'delete obscured')
    hit(remove)
    hit(el('[bindtap=save]'))
  } else if (state === 'checks') {
    el('.flow-options').scrollIntoView({ block: 'center' })
    check(document.querySelectorAll('[aria-role=checkbox][aria-checked=true]').length === 3, 'missing selected choices')
  }
  return { minChoiceHeight: Math.min(...heights), hits: choices.length }
}

const widths = [[320, 568], [375, 667], [390, 844], [430, 932]]
const states = ['ongoing', 'known-end', 'unknown-end', 'checks', 'focus', 'blur', 'picker']
async function replay(browser, width, height, report) {
  const windowInfo = { windowWidth: width, windowHeight: height, screenWidth: width, screenHeight: height,
    safeArea: { top: 44, bottom: height - (width >= 390 ? 34 : 0) } }
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' })
  const app = createMiniProgram({ windowInfo, now: '2026-06-22T12:00:00+08:00', storage: { roomCode: 'ROOM01' } })
  try {
    app.cloud.when('getMyRoom').reply({ code: 0, room: { roomCode: 'ROOM01', status: 'waiting' } })
    app.cloud.when('dataOp').reply({ code: 0, data: [] })
    const capsule = app.wx.getMenuButtonBoundingClientRect()
    app.wx.getMenuButtonBoundingClientRect = () => ({ ...capsule, left: width - 10 - capsule.width, right: width - 10 })
    const editor = app.launch('/' + route + '?id=sample&startDate=2026-06-15&status=ongoing')
    const style = css.replace(/([\d.]+)rpx/g, (_, n) => n * width / 750 + 'px')
    const choose = (handler, value) => app.dispatch(editor, handler, { currentTarget: { dataset: { value } } })
    const long = '今天早点休息一下。\n'.repeat(50)
    for (const state of states) {
      if (state.endsWith('-end')) await choose('selectStatus', state)
      if (state === 'checks') {
        await choose('selectFlow', 'heavy')
        await choose('toggleSymptom', 'cramps')
        await choose('toggleSymptom', 'mood')
      }
      if (state === 'focus') {
        await app.dispatch(editor, 'onNoteFocus', { detail: { height: 260 } })
        await app.dispatch(editor, 'onNoteInput', { detail: { value: long } })
      }
      if (state === 'blur') await app.dispatch(editor, 'onNoteBlur')
      if (state === 'picker') await app.dispatch(editor, 'openStartDatePicker')
      await app.settle()
      const html = render(app.rendered(editor))
      await page.setContent('<!doctype html><style>body{margin:0}view{display:block}block{display:contents}textarea{font-family:inherit;resize:none}textarea::placeholder{color:var(--text-placeholder)}' + style + '</style>' + html)
      const keyboard = state === 'focus' ? 260 : 0
      const metrics = await page.evaluate(measure, { state, keyboard, note: ['focus', 'blur', 'picker'].includes(state) ? long : '' })
      if (state === 'ongoing' || state.endsWith('-end')) await checkSegment(page.locator('.status-options'), 'coral')
      if (state === 'ongoing') {
        await checkTextContrast(page.locator('[bindtap=save]'))
        await checkTextContrast(page.locator('.form-section-title'))
        await page.evaluate(() => scrollTo(0, 0))
      }
      const file = state + '-' + width + '.png'
      const png = await page.screenshot({ path: path.join(out, file), clip: { x: 0, y: 0, width, height: height - keyboard } })
      report.push({ width, height, state, file, ...metrics, sha256: createHash('sha256').update(png).digest('hex') })
      if (!keyboard && state !== 'picker') assert.ok(metrics.minChoiceHeight >= 44, width + ' ' + state + ' choice below 44px: ' + metrics.minChoiceHeight)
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
  const report = []
  try {
    for (const [width, height] of widths) await replay(browser, width, height, report)
    assert.equal(report.length, widths.length * states.length)
    fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(report, null, 2))
    console.log('PASS', report.length, 'period editor layouts:', out)
  } finally {
    await browser.close()
  }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
