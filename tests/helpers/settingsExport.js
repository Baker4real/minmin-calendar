const { readSource } = require('../sourceFiles')
const { renderWxmlAttribute, wxmlOpeningTags } = require('../wxmlTemplate')

// 读取实际提交到视图的按钮参数。保留返回的事件可模拟换房前已排队的点击。
function exportTap(app, page) {
  const { attrs } = wxmlOpeningTags(readSource('pages/settings/settings.wxml')).find(tag => tag.attrs.bindtap === 'exportData')
  const dataset = {}
  for (const [key, binding] of Object.entries(attrs)) {
    if (key.startsWith('data-')) dataset[key.slice(5)] = renderWxmlAttribute(binding, app.rendered(page))
  }
  return { currentTarget: { dataset } }
}

function tapExport(app, page, event = exportTap(app, page)) {
  return app.dispatch(page, 'exportData', event)
}

module.exports = { exportTap, tapExport }
