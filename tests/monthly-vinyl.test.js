const assert = require('node:assert/strict')
const test = require('node:test')
const { contrastRatio } = require('./contrast')
const { buildHomeCalendarState } = require('../utils/homeCalendarState')
const { drawMonthlyVinyl, vinylCursor } = require('../pages/index/monthlyVinyl')
const jadeCalendar = require('./fixtures/jade-calendar.cjs')

test('vinyl keeps month edges apart and maps each clipped range to its own recap row in original order', () => {
  const periods = [
    { startDate: '2025-12-30', endDate: '2026-01-03' },
    { startDate: '2026-01-02', endDate: '2026-01-04' },
    { startDate: '2026-01-31', endDate: '2026-02-02' },
    { startDate: '2026-01-18', status: 'unknown-end' },
    { startDate: '2026-01-17', endDate: '2026-01-17' }
  ]
  const memories = ['21', '02', '02'].map(day => ({ date: '2026-01-' + day }))
  const january = recap({ month: 0, periods, memories })
  assert.equal(january.periodDays, 7)
  assert.equal(january.vinyl.dayCount, 31)
  assert.deepEqual(january.vinyl.arcs, [
    { startDay: 1, endDay: 4, openEnd: false },
    { startDay: 17, endDay: 17, openEnd: false },
    { startDay: 18, endDay: 18, openEnd: false, point: true },
    { startDay: 31, endDay: 31, openEnd: false }
  ])
  assert.deepEqual(january.detailRanges.map(({ startDay, endDay }) => [startDay, endDay]), [
    [1, 3], [2, 4], [31, 31], [18, 18], [17, 17], [21, 21], [2, 2], [2, 2]
  ])
  assert.equal(january.detailRanges.length, january.highlightItems.length)
  assert.match(january.highlightItems[0].summary, /整段 5.天，本月 3.天/)
  assert.match(january.highlightItems[3].summary, /结束日期不详/)
  assert.deepEqual(recap({ month: 0, periods: periods.reverse(), memories: memories.reverse() }).vinyl, january.vinyl)
})

test('an ongoing arc ends open at today, including a one-day start or a continuation across February', () => {
  for (const [year, day] of [[2024, 29], [2025, 28]]) {
    const today = `${year}-02-${day}`
    for (const startDay of [1, day]) {
      const startDate = startDay === 1 ? `${year}-01-30` : today
      const feb = recap({ year, month: 1, today, periods: [{ startDate, status: 'ongoing' }] })
      assert.equal(feb.vinyl.dayCount, day)
      assert.deepEqual(feb.vinyl.arcs, [{ startDay, endDay: day, openEnd: true }])
      assert.match(feb.highlights[0], /进行中/)
      assert.doesNotMatch(feb.shareText, /整段/)
    }
  }
  const june = recap({ periods: [{ startDate: '2026-06-19', status: 'ongoing' }] })
  assert.deepEqual(june.vinyl.arcs, [{ startDay: 19, endDay: 22, openEnd: true }])
  assert.equal(june.periodDays, 4)
})

function recap(options = {}) {
  return buildHomeCalendarState({ year: 2026, month: 5, ...jadeCalendar(), ...options }).monthlyRecap
}

test('June vinyl has one 1-5 arc, three heart dates for four memories and no predicted marks', () => {
  const june = recap()
  assert.equal(june.periodDays, 5)
  assert.equal(june.memoryCount, 4)
  assert.match(june.predictionSummary, /6月29/)
  assert.deepEqual(june.vinyl, {
    year: 2026, month: 5, dayCount: 30,
    arcs: [{ startDay: 1, endDay: 5, openEnd: false }],
    hearts: [{ day: 3, count: 1 }, { day: 12, count: 2 }, { day: 20, count: 1 }]
  })
})

test('vinylCursor derives first/last boundary labels across multi-item, single-item, empty-day and zero-item months', () => {
  const june = { ...recap(), revision: 7 }
  const first = vinylCursor(june, 0)
  assert.equal(first.prevDisabled, true)
  assert.equal(first.prevText, '已是首条')
  assert.equal(first.nextDisabled, false)
  assert.equal(first.nextText, '下一条')

  const middle = vinylCursor(june, 2)
  assert.equal(middle.prevDisabled, false)
  assert.equal(middle.prevText, '上一条')
  assert.equal(middle.nextDisabled, false)
  assert.equal(middle.nextText, '下一条')

  const last = vinylCursor(june, 4)
  assert.equal(last.prevDisabled, false)
  assert.equal(last.prevText, '上一条')
  assert.equal(last.nextDisabled, true)
  assert.equal(last.nextText, '已是末条')

  const emptyDay = vinylCursor(june, -1, 16)
  assert.equal(emptyDay.status, '16日 · 无记录')
  assert.equal(emptyDay.prevDisabled, true)
  assert.equal(emptyDay.prevText, '上一条')
  assert.equal(emptyDay.nextDisabled, false)
  assert.equal(emptyDay.nextText, '下一条')

  const single = { ...recap({ periods: [], memories: [{ _id: 'one', date: '2026-06-12', note: '独一条' }] }), revision: 8 }
  const only = vinylCursor(single, 0)
  assert.equal(only.prevDisabled, true)
  assert.equal(only.prevText, '已是首条')
  assert.equal(only.nextDisabled, true)
  assert.equal(only.nextText, '已是末条')

  const singleEmpty = vinylCursor(single, -1, 16)
  assert.equal(singleEmpty.prevDisabled, true)
  assert.equal(singleEmpty.prevText, '上一条')
  assert.equal(singleEmpty.nextDisabled, false)
  assert.equal(singleEmpty.nextText, '下一条')

  const empty = { ...recap({ periods: [], memories: [] }), revision: 9 }
  const zero = vinylCursor(empty, -1, 16)
  assert.equal(zero.status, '16日 · 无记录')
  assert.equal(zero.prevDisabled, true)
  assert.equal(zero.prevText, '上一条')
  assert.equal(zero.nextDisabled, true)
  assert.equal(zero.nextText, '下一条')
})

function recordVinylCommands(vinyl) {
  const commands = []
  const ctx = new Proxy({}, {
    get: (_, key) => (...args) => commands.push([key, ...args]),
    set: (_, key, value) => { commands.push(['=', key, value]); return true }
  })
  const node = { width: 0, height: 0, getContext: () => ctx }
  drawMonthlyVinyl({ node, width: 265 }, 3, vinyl)
  return commands
}

function collectShapes(commands) {
  const shapes = []
  let fillStyle = ''
  let strokeStyle = ''
  let alpha = 1
  let lineWidth = 1
  let current = null
  for (const [op, ...args] of commands) {
    if (op === '=') {
      if (args[0] === 'fillStyle') fillStyle = args[1]
      else if (args[0] === 'strokeStyle') strokeStyle = args[1]
      else if (args[0] === 'globalAlpha') alpha = args[1]
      else if (args[0] === 'lineWidth') lineWidth = args[1]
      continue
    }
    if (op === 'beginPath') {
      current = { ops: [], curves: 0 }
      continue
    }
    if (!current) continue
    if (op === 'fill' || op === 'stroke') {
      shapes.push({
        op,
        color: op === 'fill' ? fillStyle : strokeStyle,
        alpha,
        lineWidth,
        curves: current.curves,
        ops: current.ops
      })
      continue
    }
    if (op === 'bezierCurveTo') current.curves += 1
    current.ops.push([op, ...args])
  }
  return shapes
}

test('drawMonthlyVinyl keeps one heart anchor per day and draws high-contrast vector badges for 2-9 and 9+', () => {
  const baseVinyl = {
    year: 2026,
    month: 5,
    dayCount: 30,
    arcs: [{ startDay: 1, endDay: 5, openEnd: false }],
    hearts: [{ day: 3, count: 1 }, { day: 12, count: 2 }, { day: 18, count: 9 }, { day: 25, count: 10 }]
  }
  const commands = recordVinylCommands(baseVinyl)
  assert.doesNotMatch(JSON.stringify(commands), /fillText|strokeText/, 'vinyl never calls text canvas APIs')

  const shapes = collectShapes(commands)
  // Mint heart fills use exactly 2 cubic bezier curves per heart anchor — strictly 4 hearts for 22 memories
  const heartFills = shapes.filter(s => s.op === 'fill' && s.color === '#9DE2CF' && s.curves === 2)
  assert.equal(heartFills.length, 4, 'draws strictly one heart anchor per distinct day regardless of count')

  // Single-entry day draws no badge; multi-entry days draw pearl vector glyph strokes over jade pills with mint rim
  const singleOnly = recordVinylCommands({ ...baseVinyl, hearts: [{ day: 12, count: 1 }] })
  const singleGlyphs = collectShapes(singleOnly).filter(s => s.op === 'stroke' && s.color === '#E3F3EB' && s.alpha === 1 && s.lineWidth >= 3)
  assert.equal(singleGlyphs.length, 0, 'count=1 draws no count badge')

  // Every count 2..9 and 9+ draws distinct vector glyph strokes with >= 4.5:1 contrast on #0A1B1B
  assert.ok(contrastRatio('#E3F3EB', '#0A1B1B') >= 4.5, 'pearl vector digits clear 4.5:1 on jade pill')
  assert.ok(contrastRatio('#9DE2CF', '#0A1B1B') >= 4.5, 'mint badge border clears 4.5:1 on jade pill')
  const signatures = new Map()
  for (const count of [2, 3, 4, 5, 6, 7, 8, 9, 10, 15]) {
    const dayCommands = recordVinylCommands({ ...baseVinyl, hearts: [{ day: 12, count }] })
    const dayShapes = collectShapes(dayCommands)
    assert.equal(dayShapes.filter(s => s.op === 'fill' && s.color === '#9DE2CF' && s.curves === 2).length, 1)
    const glyphStrokes = dayShapes.filter(s => s.op === 'stroke' && s.color === '#E3F3EB' && s.alpha === 1 && s.lineWidth >= 3)
    const rimStrokes = dayShapes.filter(s => s.op === 'stroke' && s.color === '#9DE2CF' && s.alpha === 1 && s.lineWidth >= 2)
    assert.ok(glyphStrokes.length >= 1, `count=${count} draws pearl vector digit strokes`)
    assert.equal(rimStrokes.length, 1, `count=${count} draws one mint badge border`)
    assert.ok(glyphStrokes.every(s => s.curves === 0), `count=${count} glyph strokes use arc/lineTo without disturbing weave curves`)
    // Verify badge points stay strictly inside [115, 344] radial band (no collision with hub or period arc)
    for (const stroke of [...glyphStrokes, ...rimStrokes]) {
      for (const [op, x, y] of stroke.ops) {
        if (op === 'moveTo' || op === 'lineTo' || op === 'arc') {
          const r = Math.hypot(x, y)
          assert.ok(r > 130 && r < 330, `count=${count} ${op} radius ${r.toFixed(1)} stays clear of hub and period arc`)
        }
      }
    }
    signatures.set(count, JSON.stringify(glyphStrokes.map(s => s.ops)))
  }
  assert.equal(signatures.get(10), signatures.get(15), 'counts > 9 cap identically at 9+')
  const uniqueLabels = new Set([2, 3, 4, 5, 6, 7, 8, 9, 10].map(c => signatures.get(c)))
  assert.equal(uniqueLabels.size, 9, 'digits 2-9 and 9+ each have distinct vector geometry')
})
