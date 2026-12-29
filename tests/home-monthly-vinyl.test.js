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
        assert.match(recap.copyText, /未同步/)
      }
      await tap('copyMonthlyRecap', { revision: recap.revision })
      assert.deepEqual(app.clipboard, [recap.copyText])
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
  assert.match(data().monthlyRecap.copyText, /欢乐时光：6月8⁠日，日期打点/)
  assert.doesNotMatch(data().monthlyRecap.copyText, /更新后/)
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
  assert.doesNotMatch(JSON.stringify(home.setDataCalls), /私密标记甲|highlightItems|detailRanges|copyText|shareText|vinyl/)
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
  assert.match(data().monthlyRecap.copyText, /欢乐时光：6月3⁠日，日期打点/)
  assert.doesNotMatch(data().monthlyRecap.copyText, /私密标记甲/)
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

test('vinyl draws one heart anchor with count badges for multi-entry days, scrubs to entry 1, steps sequentially and survives canvas failure', async t => {
  const nbsp = String.fromCharCode(0x00a0)
  const records = {
    today: '2026-06-22',
    periods: [{ _id: 'p1', startDate: '2026-06-01', endDate: '2026-06-03', status: 'known-end' }],
    memories: [
      { _id: 'm1', date: '2026-06-05', note: '单条散步' },
      { _id: 'm2a', date: '2026-06-12', note: '清晨咖啡' },
      { _id: 'm2b', date: '2026-06-12', note: '' },
      ...Array.from({ length: 10 }, (_, i) => ({
        _id: `m10-${i + 1}`,
        date: '2026-06-20',
        note: i === 0 ? '第十天首次' : i === 9 ? '第十天末次' : ''
      }))
    ]
  }

  const surface = await openSurface(t, { records })
  await surface.open()
  const recap = surface.data().monthlyRecap
  assert.equal(recap.vinylReady, true)
  assert.deepEqual(recap.vinyl.hearts, [
    { day: 5, count: 1 },
    { day: 12, count: 2 },
    { day: 20, count: 10 }
  ])
  assert.doesNotMatch(JSON.stringify(surface.commands), /fillText|strokeText|清晨咖啡|第十天首次/)
  // Scrubbing pointer to day 12 lands on its first entry (第 1 次), then stepping moves through 第 2 次 and day 20's 第 1..10 次
  await surface.home.seekRecap({ revision: recap.revision, day: 12 })
  await surface.app.settle()
  assert.equal(surface.data().monthlyRecap.cursor.index, 2)
  assert.equal(surface.data().monthlyRecap.cursor.status, '12日 · 3 / 14')
  assert.equal(surface.data().monthlyRecap.cursor.label, `12日，第3条，共14条，欢乐时光：6月12⁠日，第 1${nbsp}次`)

  await surface.tap('stepRecap', { step: 1, revision: recap.revision })
  assert.equal(surface.data().monthlyRecap.cursor.index, 3)
  assert.equal(surface.data().monthlyRecap.cursor.status, '12日 · 4 / 14')
  assert.equal(surface.data().monthlyRecap.cursor.label, `12日，第4条，共14条，欢乐时光：6月12⁠日，第 2${nbsp}次`)

  // Scrubbing to 10-entry day 20 lands on 第 1 次, then next steps to 第 2 次
  await surface.home.seekRecap({ revision: recap.revision, day: 20 })
  await surface.app.settle()
  assert.equal(surface.data().monthlyRecap.cursor.index, 4)
  assert.equal(surface.data().monthlyRecap.cursor.status, '20日 · 5 / 14')
  assert.equal(surface.data().monthlyRecap.cursor.label, `20日，第5条，共14条，欢乐时光：6月20⁠日，第 1${nbsp}次`)

  await surface.tap('stepRecap', { step: 1, revision: recap.revision })
  assert.equal(surface.data().monthlyRecap.cursor.index, 5)
  assert.equal(surface.data().monthlyRecap.cursor.status, '20日 · 6 / 14')
  assert.equal(surface.data().monthlyRecap.cursor.label, `20日，第6条，共14条，欢乐时光：6月20⁠日，第 2${nbsp}次`)

  await surface.tap('stepRecap', { step: -1, revision: recap.revision })
  assert.equal(surface.data().monthlyRecap.cursor.index, 4)
  assert.equal(surface.data().monthlyRecap.cursor.label, `20日，第5条，共14条，欢乐时光：6月20⁠日，第 1${nbsp}次`)

  // Canvas failure still preserves full text recap and sequential stepping across same-day entries
  const fallback = await openSurface(t, { records, failure: 'node' })
  await fallback.open()
  const fbRecap = fallback.data().monthlyRecap
  assert.equal(fbRecap.vinyl, null)
  assert.equal(fbRecap.highlightItems.length, 14)
  await fallback.tap('stepRecap', { step: 1, revision: fbRecap.revision })
  await fallback.tap('stepRecap', { step: 1, revision: fbRecap.revision })
  assert.equal(fallback.data().monthlyRecap.cursor.index, 2)
  assert.equal(fallback.data().monthlyRecap.cursor.label, `12日，第3条，共14条，欢乐时光：6月12⁠日，第 1${nbsp}次`)
  await fallback.tap('stepRecap', { step: 1, revision: fbRecap.revision })
  assert.equal(fallback.data().monthlyRecap.cursor.index, 3)
  assert.equal(fallback.data().monthlyRecap.cursor.label, `12日，第4条，共14条，欢乐时光：6月12⁠日，第 2${nbsp}次`)
  assert.doesNotMatch(JSON.stringify(fallback.data().monthlyRecap), /清晨咖啡|第十天首次|未写正文/)
})
