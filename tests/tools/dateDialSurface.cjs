// A canvas-only platform adapter for the existing page harness. Keep the commands so
// Chromium can rasterize them, including incomplete frames during rapid selection.
const assert = require('node:assert/strict')
const path = require('node:path')
const { createMiniProgram } = require('../helpers/miniProgram')
const { readSource } = require('../sourceFiles')
const { evaluateWxmlExpression, renderWxmlAttribute, wxmlOpeningTags } = require('../wxmlTemplate')
const jadeCalendar = require('../fixtures/jade-calendar.cjs')

const wxml = readSource(path.resolve(__dirname, '../../pages/index/index.wxml'))
const tags = wxmlOpeningTags(wxml)
const tag = name => tags.find(item => item.classes.includes(name))

async function dateDialSurface({ now = '2026-06-22', reducedMotion = false, failure, width = 390, height = 932 } = {}) {
  const app = createMiniProgram({ now: now + 'T12:00:00+08:00', reducedMotion,
    windowInfo: { windowWidth: width, windowHeight: height, pixelRatio: 3 }, storage: { roomCode: 'ROOM01' } })
  const records = jadeCalendar()
  records.memories[2].note = '合成私密标记'
  for (const collection of ['periods', 'memories']) {
    app.cloud.when({ name: 'dataOp', data: { action: 'list', collection } }).reply({ code: 0, data: records[collection], roomStatus: 'paired' })
  }
  const commands = []
  const frames = new Map()
  let frameId = 0
  const ctx = new Proxy({}, {
    get: (_, key) => (...args) => {
      if (failure === 'lost' && key === 'clearRect' && commands.some(([op]) => op === 'stroke')) throw new Error('lost canvas')
      if (key === 'createLinearGradient') {
        const stops = []
        return { args, stops, addColorStop: (offset, color) => stops.push([offset, color]) }
      }
      commands.push([key, ...args])
    },
    set: (_, key, value) => {
      commands.push(['=', key, value?.stops ? { args: value.args, stops: value.stops } : value])
      return true
    }
  })
  const canvas = {
    getContext(kind) {
      assert.equal(kind, '2d')
      if (failure === 'throw') throw new Error('canvas initialization failed')
      return failure === 'missing' ? null : ctx
    },
    requestAnimationFrame(fn) { frames.set(++frameId, fn); return frameId },
    cancelAnimationFrame(id) { frames.delete(id) }
  }
  if (failure === 'no-frames') delete canvas.requestAnimationFrame
  const query = app.wx.createSelectorQuery
  let home
  app.wx.createSelectorQuery = () => {
    const original = query()
    const select = original.select
    original.select = selector => {
      if (selector !== '.dial-canvas') return select(selector)
      if (failure === 'query') throw new Error('no node query')
      return { fields: () => ({ exec: fn => app.wx.nextTick(() => {
        const size = app.rendered(home).dialSizePx
        fn([{ node: canvas, width: size, height: size }])
      }) }) }
    }
    return original
  }
  home = app.launch('/pages/index/index')
  await app.settle()
  return {
    app, home, canvas, commands, frames, tag, wxml,
    data: () => app.rendered(home),
    async tap(name, dataset = {}) {
      app.dispatch(home, tag(name).attrs.bindtap, { currentTarget: { dataset } })
      await app.settle()
    },
    async frame(ms) {
      await app.advance(ms)
      for (const [id, fn] of [...frames]) {
        frames.delete(id)
        fn(Date.now())
      }
      await app.settle()
    }
  }
}

function dialMarkup(data) {
  const start = wxml.indexOf('<view class="dial-row"')
  const end = wxml.indexOf('<view class="day-summary"', start)
  assert.ok(start >= 0 && end > start)
  const scope = { pageHidden: false, pageObscured: false, calendarReducedMotion: false, ...data }
  const evaluate = (expr, values) => evaluateWxmlExpression(expr.slice(2, -2), values)
  const content = wxml.slice(start, end).replace(/<(text|view|canvas)\s+wx:[^\n]+/g, markup => {
    const { attrs } = wxmlOpeningTags(markup)[0]
    const items = attrs['wx:for'] ? evaluate(attrs['wx:for'], scope) : [null]
    return items.map(item => {
      const values = { ...scope, item }
      if (attrs['wx:if'] && !evaluate(attrs['wx:if'], values)) return ''
      return renderWxmlAttribute(markup.replace(/ wx:\S+?="[^"]+"/g, ''), values)
    }).join('')
  })
  return renderWxmlAttribute(content, scope).replaceAll('<view', '<div').replaceAll('</view>', '</div>')
    .replaceAll('<text', '<span').replaceAll('</text>', '</span>')
}

// Rebuild the Page's gradient strokes inside Chromium, across the serialization boundary.
function paintDials(shots) {
  document.querySelectorAll('.date-dial').forEach((dial, index) => {
    const canvas = dial.querySelector('canvas')
    if (!canvas) return
    const { commands, size } = shots[index]
    canvas.width = canvas.height = size
    const ctx = canvas.getContext('2d')
    for (const [key, ...args] of commands) {
      if (key !== '=') ctx[key](...args)
      else if (args[1]?.stops) {
        const gradient = ctx.createLinearGradient(...args[1].args)
        for (const stop of args[1].stops) gradient.addColorStop(...stop)
        ctx[args[0]] = gradient
      } else ctx[args[0]] = args[1]
    }
  })
}

module.exports = { dateDialSurface, dialMarkup, paintDials }
