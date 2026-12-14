const assert = require('node:assert/strict')
const test = require('node:test')
const jadeCalendar = require('./fixtures/jade-calendar.cjs')
const { markup } = require('./tools/monthlyRecapProof.cjs')
const { vinylSurface, tag } = require('./tools/monthlyVinylSurface.cjs')

test('Jade monthly vinyl exposes multi-colour interwoven center strokes softened by ~1/3 beyond the ring grooves', async t => {
  const { open, commands } = await openSurface(t)
  await open()
  const paths = []
  const fills = []
  let current
  let style
  let fillStyle
  let alpha = 1
  for (const [op, ...args] of commands) {
    if (op === '=' && args[0] === 'strokeStyle') style = args[1]
    if (op === '=' && args[0] === 'fillStyle') fillStyle = args[1]
    if (op === '=' && args[0] === 'globalAlpha') alpha = args[1]
    if (op === 'beginPath') current = { style, fillStyle, alpha, start: null, curves: 0 }
    if (op === 'moveTo' && current) current.start = args
    if (op === 'bezierCurveTo' && current) current.curves++
    if (op === 'fill' && current) { fills.push({ ...current, alpha }); current = null }
    if (op === 'stroke' && current) { paths.push({ ...current, alpha }); current = null }
  }
  const central = paths.filter(path => path.start && Math.hypot(path.start[0], path.start[1]) < 270 && path.curves > 0)
  const centralFills = fills.filter(path => path.start && Math.hypot(path.start[0], path.start[1]) < 270 && path.curves > 0)
  assert.ok(central.length >= 6, `expected central weave strokes, got ${central.length}`)
  assert.ok(new Set(central.map(path => path.style)).size >= 3, 'central weave has fewer than three silk colours')
  assert.ok(centralFills.length === 12, `expected 12 weave backing fans, got ${centralFills.length}`)
  const maxStrokeAlpha = Math.max(...central.map(path => path.alpha))
  const minStrokeAlpha = Math.min(...central.map(path => path.alpha))
  const maxFillAlpha = Math.max(...centralFills.map(path => path.alpha))
  const minFillAlpha = Math.min(...centralFills.map(path => path.alpha))
  assert.ok(maxStrokeAlpha <= 0.42 && minStrokeAlpha >= 0.25,
    `expected softened strand alpha in [0.25, 0.42], got [${minStrokeAlpha.toFixed(3)}, ${maxStrokeAlpha.toFixed(3)}]`)
  assert.ok(maxFillAlpha <= 0.16 && minFillAlpha >= 0.08,
    `expected softened backing fill alpha in [0.08, 0.16], got [${minFillAlpha.toFixed(3)}, ${maxFillAlpha.toFixed(3)}]`)
})

test('canvas failures and partial sync leave native summaries, separate readable rows and working copy', async t => {
  for (const failure of ['query', 'node', 'missing', 'throw', 'lost', 'periods', 'memories']) {
    await t.test(failure, async t => {
      const records = jadeCalendar()
      const partial = failure === 'periods' || failure === 'memories'
      if (partial) records[failure] = null
      const { open, app, commands, queries, data, tap } = await openSurface(t, { records, failure })
      await open()
      const recap = data().monthlyRecap
      assert.equal(recap.vinyl, null)
      assert.equal(recap.highlightItems.length, failure === 'periods' ? 4 : failure === 'memories' ? 1 : 5)
      assert.equal(recap.periodDays, failure === 'periods' ? null : 5)
      assert.equal(recap.memoryCount, failure === 'memories' ? null : 4)
      if (partial) {
        assert.equal(queries.length, 0)
        assert.equal(commands.length, 0)
        assert.match(recap.shareText, /未同步/)
      }
      await tap('copyMonthlyRecap', { revision: recap.revision })
      assert.deepEqual(app.clipboard, [recap.shareText])
    })
  }
})

test('late vinyl nodes cannot draw across close, reopen, replacement, hide, unload or a room change', async t => {
  for (const action of ['close', 'reopen', 'legend', 'hide', 'unload', 'room']) {
    await t.test(action, async t => {
      const { open, tap, app, queries, data, commands, home } = await openSurface(t, { deferred: true })
      await open()
      assert.equal(queries.length, 1)
      if (action === 'close' || action === 'reopen') await tap('closeInfoSheet')
      if (action === 'reopen') await open()
      if (action === 'legend') await tap('openLegendSheet')
      if (action === 'hide') app.hide()
      if (action === 'unload') app.launch('/pages/memory/edit/edit?date=2026-06-01')
      if (action === 'room') app.wx.setStorageSync('roomCode', 'ROOM02')
      queries[0]()
      await app.settle()
      assert.equal(commands.length, 0)
      if (action === 'reopen') {
        queries[1]()
        await app.settle()
        assert.ok(data().monthlyRecap.vinylReady)
        assert.ok(commands.length)
      } else if (action !== 'unload') assert.equal(data().monthlyRecap, null)
    })
  }
})

test('vinyl grooves reproduce across viewers and edits but respond to month, coverage and same-day count', async () => {
  async function capture(records) {
    const surface = await vinylSurface({ records })
    try {
      await surface.open()
      return surface.commands
    } finally { surface.app.teardown() }
  }
  const june = jadeCalendar()
  const original = await capture(june)
  for (const record of [...june.periods.reverse(), ...june.memories.reverse()]) {
    Object.assign(record, { _id: 'alternate-' + record._id, createdByMe: true, note: '合成私密备注' })
  }
  assert.deepEqual(await capture(june), original)
  for (const record of [...june.periods, ...june.memories]) record.createdByMe = false
  assert.deepEqual(await capture(june), original)
  june.memories.pop()
  june.memories.push({ _id: 'third', date: '2026-06-12' })
  assert.notDeepEqual(await capture(june), original, 'a third memory on June 12 changes its grooves')
  const empty = { periods: [], memories: [] }
  assert.notDeepEqual(await capture({ ...empty, today: '2026-06-01' }), await capture({ ...empty, today: '2026-09-01' }))
})

test('a pending refresh replaces the open vinyl and rejects the earlier canvas query without another list read', async t => {
  const { app, queries, commands, data, open } = await openSurface(t, { deferred: true })
  app.hide()
  const pending = collection => app.cloud.when({ name: 'dataOp', data: { action: 'list', collection } }).defer()
  const periods = pending('periods')
  const memories = pending('memories')
  app.show()
  await app.settle()
  await open()
  assert.equal(queries.length, 1)
  const previous = data().monthlyRecap.revision
  periods.resolve({ code: 0, data: [], roomStatus: 'paired' })
  memories.resolve({ code: 0, data: [{ _id: 'new', date: '2026-06-08', note: '更新后' }], roomStatus: 'paired' })
  await app.settle()
  assert.notEqual(data().monthlyRecap.revision, previous)
  assert.equal(queries.length, 2)
  queries[0]()
  assert.equal(commands.length, 0)
  queries[1]()
  await app.settle()
  assert.ok(commands.length)
  assert.equal(data().monthlyRecap.vinylReady, true)
  assert.deepEqual(data().monthlyRecap.vinyl.hearts, [{ day: 8, count: 1 }])
  assert.match(data().monthlyRecap.shareText, /更新后/)
  assert.equal(app.cloud.calls.length, 4)
})

async function openSurface(t, options) {
  const surface = await vinylSurface(options)
  t.after(() => surface.app.teardown())
  return surface
}

test('the first Home render sends no recap details and opening draws only the viewed month without I/O', async t => {
  const records = jadeCalendar()
  records.memories[2].note = '私密标记甲'
  const { app, home, commands, queries, canvas, data, open } = await openSurface(t, { records })
  assert.doesNotMatch(JSON.stringify(home.setDataCalls), /私密标记甲|highlightItems|detailRanges|shareText|vinyl/)
  assert.equal(queries.length, 0)
  const storage = structuredClone(app.storage)
  await open()
  assert.equal(queries.length, 1)
  assert.equal(tag('vinyl-canvas').attrs.type, '2d')
  assert.equal(tag('vinyl-frame').attrs['aria-hidden'], 'true')
  assert.ok(commands.some(([op]) => op === 'stroke'))
  assert.equal(canvas.width, Math.round(390 * 510 / 750 * 3))
  assert.equal(canvas.height, canvas.width)
  assert.equal(data().monthlyRecap.vinylReady, true)
  assert.match(data().monthlyRecap.shareText, /私密标记甲/)
  assert.doesNotMatch(JSON.stringify(commands), /私密标记甲|ROOM01|example-|fillText|strokeText/)
  assert.equal(app.cloud.calls.length, 2)
  assert.deepEqual(app.storage, storage)
  assert.deepEqual(app.clipboard, [])
})

test('recap sheet subtitle appends the disc-scrubbing hint only when vinylReady is true, preserving monthlyRecap.subtitle', async t => {
  const subtitleOf = data => /class="[^"]*sheet-subtitle[^"]*"[^>]*>([^<]*)<\/span>/.exec(markup(data))?.[1] || ''

  const pending = await openSurface(t, { deferred: true })
  await pending.open()
  assert.equal(pending.data().monthlyRecap.subtitle, '2026年6月')
  assert.equal(subtitleOf(pending.data()), '2026年6月')
  pending.queries[0]()
  await pending.app.settle()
  assert.equal(pending.data().monthlyRecap.vinylReady, true)
  assert.equal(pending.data().monthlyRecap.subtitle, '2026年6月')
  assert.equal(subtitleOf(pending.data()), '2026年6月 · 点或拖刻度选日')

  for (const [label, opts] of [
    ['canvas failure', { failure: 'node' }],
    ['partial periods', { records: { ...jadeCalendar(), periods: null } }],
    ['partial memories', { records: { ...jadeCalendar(), memories: null } }]
  ]) {
    const surface = await openSurface(t, opts)
    await surface.open()
    assert.equal(surface.data().monthlyRecap.subtitle, '2026年6月', `${label} keeps monthlyRecap.subtitle`)
    assert.equal(subtitleOf(surface.data()), '2026年6月', `${label} omits the disc-scrubbing hint`)
  }
})
