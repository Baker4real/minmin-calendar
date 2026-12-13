const assert = require('node:assert/strict')
const { createMiniProgram } = require('../helpers/miniProgram')
const { readSource } = require('../sourceFiles')
const { wxmlOpeningTags } = require('../wxmlTemplate')
const jadeCalendar = require('../fixtures/jade-calendar.cjs')

const wxml = readSource('pages/index/index.wxml')
const tags = wxmlOpeningTags(wxml)
const tag = name => tags.find(item => item.classes.includes(name))

// Record the actual Page's Canvas 2D commands for Chromium. Only the platform node is simulated.
async function vinylSurface({ records = jadeCalendar(), width = 390, reducedMotion = false, failure, deferred = false, calendarDensity = 'full', selectors } = {}) {
  const app = createMiniProgram({ now: records.today + 'T12:00:00', storage: { roomCode: 'ROOM01', calendarDensity }, reducedMotion, selectors,
    windowInfo: { windowWidth: width, pixelRatio: 3 } })
  for (const collection of ['periods', 'memories']) {
    const list = app.cloud.when({ name: 'dataOp', data: { action: 'list', collection } })
    if (records[collection] === null) list.reject(new Error('list unavailable'))
    else list.reply({ code: 0, data: records[collection], roomStatus: 'paired' })
  }
  const commands = []
  const queries = []
  const context = new Proxy({}, {
    get: (_, key) => (...args) => {
      if (failure === 'lost' && key === 'stroke') throw new Error('lost canvas')
      commands.push([key, ...args])
    },
    set: (_, key, value) => { commands.push(['=', key, value]); return true }
  })
  const canvas = { getContext(kind) {
    assert.equal(kind, '2d')
    if (failure === 'throw') throw new Error('canvas initialization failed')
    return failure === 'missing' ? null : context
  } }
  const query = app.wx.createSelectorQuery
  app.wx.createSelectorQuery = () => {
    const original = query()
    const select = original.select
    original.select = selector => {
      if (selector !== '.vinyl-canvas') return select(selector)
      if (failure === 'query') throw new Error('cannot query node')
      return { fields: () => ({ exec: fn => {
        const size = width * 510 / 750
        const respond = () => fn([failure === 'node' ? null : { node: canvas, width: size, height: size }])
        queries.push(respond)
        if (!deferred) app.wx.nextTick(respond)
      } }) }
    }
    return original
  }
  const home = app.launch('/pages/index/index')
  await app.settle()
  const data = () => app.rendered(home)
  const tap = async (handler, dataset = {}) => {
    assert.ok(tags.some(tag => tag.attrs.bindtap === handler), handler)
    await app.dispatch(home, handler, { currentTarget: { dataset } })
    await app.settle()
  }
  const open = () => tap('openMonthlyRecap', { revision: data().recapEntryRevision })
  return { app, home, commands, canvas, queries, data, tap, open }
}

module.exports = { vinylSurface, tag, wxml }
