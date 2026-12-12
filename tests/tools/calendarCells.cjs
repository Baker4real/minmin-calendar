// Calendar-only WXML replay. Retain leaf text alongside the existing element tree.
const assert = require('node:assert/strict')
const { readSource } = require('../sourceFiles')
const { renderWxmlAttribute, evaluateWxmlExpression, wxmlElementTree } = require('../wxmlTemplate')

const source = readSource('pages/index/index.wxml')
const walk = node => [node, ...node.children.flatMap(walk)]
const nodes = wxmlElementTree(source.replace(/>([^<>"\n]+)<\/(view|text)>/g, ' data-copy="$1"></$2>')).flatMap(walk)
const loops = nodes.filter(node => node.attrs['wx:for'] === '{{days}}')
assert.equal(loops.length, 2, 'expected the skeleton and real calendar')
const grid = loops[1].parent.parent
const legend = nodes.find(node => node.classes.includes('legend-list'))

function render(node, scope) {
  const { attrs, tag, children } = node
  const value = expression => evaluateWxmlExpression(expression.slice(2, -2), scope)
  const attr = key => renderWxmlAttribute(attrs[key] || '', scope)
  if (attrs['wx:for']) {
    return value(attrs['wx:for']).map(item => render({ ...node, attrs: { ...attrs, 'wx:for': null } }, { ...scope, item })).join('')
  }
  const condition = attrs['wx:if'] || attrs['wx:elif']
  if (condition && !value(condition)) return ''
  let body = attr('data-copy')
  for (const child of children) {
    if (child.attrs['wx:elif'] && body) continue
    const fragment = render(child, scope)
    body += fragment
    if (tag === 'block' && fragment) break // date or its non-interactive placeholder
  }
  if (tag === 'block') return body
  const element = tag === 'text' ? 'span' : 'div'
  return '<' + element + ' class="' + attr('class') + '" style="' + attr('style') + '" data-date="' + attr('data-date') + '">' +
    body + '</' + element + '>'
}

function gridMarkup(data, skeleton = false) {
  return render(skeleton ? loops[0].parent.parent : grid, {
    calendarFlip: '', calendarEmphasis: '', calendarInfoMerged: false, recordFeedback: {}, ...data
  })
}

function legendMarkup(data) {
  const sheet = source.match(/<view wx:if="\{\{infoSheetMounted\}\}"[\s\S]*?<\/scroll-view>\s*<\/view>\s*<\/view>\s*<\/view>/)
  assert.ok(sheet, 'expected expanded information sheet')
  const contents = render(legend, data)
  return sheet[0].replace(/(<scroll-view\b[^>]*>)[\s\S]*?<\/scroll-view>/, (_, open) => open + contents + '</scroll-view>')
    .replace(/<text wx:if="[^"]*"[^>]*class="[^"]*sheet-subtitle[^"]*"[^>]*>[\s\S]*?<\/text>/, '')
    .replace(/(<text class="[^"]*sheet-title">)[\s\S]*?<\/text>/, (_, open) => open + data.infoSheetName + '</text>')
    .replaceAll('{{infoSheetPhase}}', data.infoSheetPhase)
    .replace(/<(\/?)(?:view|scroll-view)\b/g, '<$1div').replace(/<(\/?)text\b/g, '<$1span')
}

function backgroundLock(data) {
  const pageMeta = wxmlElementTree(source).find(node => node.tag === 'page-meta')
  return renderWxmlAttribute(pageMeta.attrs['page-style'], data)
}

module.exports = { gridMarkup, legendMarkup, backgroundLock }
