const assert = require('node:assert/strict')
const test = require('node:test')
const { readRaw, readSource } = require('./sourceFiles')
const { parseWxssRules } = require('./designTokens')
const { buildHomeCalendarState } = require('../utils/homeCalendarState')
const { renderWxmlAttribute, evaluateWxmlExpression, wxmlElementTree } = require('./wxmlTemplate')
const jadeCalendar = require('./fixtures/jade-calendar.cjs')
const { gridMarkup } = require('./tools/calendarCells.cjs')

const page = 'pages/index/index.wxml'
const sheet = 'pages/shared/confirmation-sheet.wxml'
const flatten = node => [node, ...node.children.flatMap(flatten)]
const elements = wxmlElementTree(readSource(page)).flatMap(flatten)
const grid = elements.find(node => node.attrs.bindtap === 'onDayTap')
const legend = elements.find(node => node.classes.includes('legend-sample'))

function square(state, day, calendarDensity) {
  const item = state.days.find(value => value.day === day)
  const data = { ...state, item, calendarDensity }
  const marks = painted(grid, data)
  assert.equal(marks.includes('day-lunar'), calendarDensity === 'full' && !!day)
  return { marks, label: renderWxmlAttribute(grid.attrs['aria-label'], data) }
}

function painted(cell, data) {
  const result = []
  function visit(node) {
    const condition = node.attrs['wx:if'] || node.attrs['wx:elif']
    if (condition && !evaluateWxmlExpression(condition.slice(2, -2), data)) return
    result.push(...renderWxmlAttribute(node.attrs.class || '', data).split(/\s+/).filter(Boolean))
    node.children.forEach(visit)
  }
  visit(cell)
  return result
}

test('Jade legend reuses the live day template and switches all seven silent samples with density', () => {
  const call = /<template is="calendarCellContent" data="\{\{item: item, calendarDensity: calendarDensity\}\}" \/>/
  assert.match(readRaw(page), call)
  assert.match(readRaw(sheet), call)
  assert.equal(legend.attrs['aria-hidden'], 'true')
  assert.ok(flatten(legend).every(node => !node.attrs.bindtap && !node.attrs['aria-role']))
  const { legendItems } = buildHomeCalendarState({ ...jadeCalendar(), year: 2026, month: 5 })
  const marks = { today: 'today', selected: 'selected', period: 'period-band', memory: 'memory-mark',
    predict: 'predict-mark', holiday: 'holiday-tag', workday: 'workday-tag' }
  assert.deepEqual(legendItems.map(item => item.key), Object.keys(marks))
  for (const calendarDensity of ['compact', 'full']) {
    for (const item of legendItems) {
      const classes = painted(legend, { item, calendarDensity })
      assert.ok(classes.includes('calendar-density-' + calendarDensity))
      assert.ok(classes.includes('day-num'))
      assert.equal(classes.includes('day-lunar'), calendarDensity === 'full')
      assert.deepEqual(classes.filter(name => Object.values(marks).includes(name)), [marks[item.key]])
    }
  }
})

test('Jade dates show one faceted heart alongside the ribbon, holiday or prediction and silence overlapped predictions', () => {
  const june = buildHomeCalendarState({ ...jadeCalendar(), year: 2026, month: 5 })
  const august = buildHomeCalendarState({
    year: 2026, month: 7, today: '2026-08-20', targetDay: 10,
    periods: [
      { startDate: '2026-06-15', endDate: '2026-06-19' },
      { startDate: '2026-07-13', endDate: '2026-08-10' }
    ],
    memories: [{ date: '2026-08-10' }, { date: '2026-08-11' }]
  })
  for (const density of ['compact', 'full']) {
    for (const [state, day, expected, speech] of [
      [june, 3, 'period-band', /经期第 3/], [june, 12, null, /欢乐时光/],
      [june, 20, 'holiday-tag', /端午/], [august, 10, 'period-band', /^已选中，.*经期第 29/],
      [august, 11, 'predict-mark', /下次可能开始的日子/]
    ]) {
      const { marks, label } = square(state, day, density)
      for (const marker of ['memory-mark', 'memory-facet', 'period-band', 'holiday-tag', 'predict-mark']) {
        const count = ['memory-mark', 'memory-facet', expected].includes(marker) ? 1 : 0
        assert.equal(marks.filter(name => name === marker).length, count, day + ': ' + marker)
      }
      assert.match(label, speech)
      assert.equal(label.match(/欢乐时光/g).length, 1)
      if (day === 10) assert.doesNotMatch(label, /预|可能开始/)
    }
    const plain = square(june, 22, density)
    assert.ok(!plain.marks.includes('memory-mark'))
    assert.match(plain.label, /^已选中，.*今天/)
  }
  assert.ok(grid.children.every(node => node.attrs['aria-hidden'] === 'true'))
})

test('Jade distinguishes today from the selection and leaves non-month slots out of the hit and reading order', () => {
  const may = targetDay => buildHomeCalendarState({ year: 2026, month: 4, today: '2026-05-09', targetDay })
  for (const density of ['full', 'compact']) {
    const todaySelected = square(may(9), 9, density)
    assert.deepEqual(todaySelected.marks.filter(name => ['today', 'selected', 'workday-tag'].includes(name)),
      ['today', 'selected', 'workday-tag'])
    assert.match(todaySelected.label, /^已选中，.*今天 调休上班/)
    const todayOnly = square(may(8), 9, density)
    assert.ok(!todayOnly.marks.includes('selected'))
    assert.doesNotMatch(todayOnly.label, /已选中/)
    const selectedOnly = square(may(8), 8, density)
    assert.ok(selectedOnly.marks.includes('selected'))
    assert.doesNotMatch(selectedOnly.label, /今天/)
  }
  const rules = parseWxssRules(readSource('pages/index/index.wxss'))
  const lens = Object.assign({}, ...rules.filter(rule => rule.selectors.includes('.day-cell.selected .day-num::before')).map(rule => rule.decls))
  assert.match(lens['background-image'], /gradient/)
  assert.match(lens['box-shadow'], /0 [1-9]\d*rpx [1-9]\d*rpx rgba\(0,0,0,/)
  const empty = may(9).days[0]
  assert.equal(empty.isEmpty, true)
  assert.equal(renderWxmlAttribute(grid.attrs['wx:if'], { item: empty }), 'false')
  const placeholder = grid.parent.children.find(node => node.classes.includes('empty'))
  assert.equal(placeholder.attrs['aria-hidden'], 'true')
  assert.equal(placeholder.attrs.bindtap, undefined)
  assert.equal(placeholder.attrs['aria-role'], undefined)
})

test('Jade ribbon weaves the union by week, tapers unknown starts, closes known single days, and opens only ongoing today regardless of flow', () => {
  const records = [
    { startDate: '2026-05-01', status: 'unknown-end' },
    { startDate: '2026-05-04', endDate: '2026-05-08' },
    { startDate: '2026-05-06', endDate: '2026-05-10' },
    { startDate: '2026-05-09', status: 'ongoing' },
    { startDate: '2026-05-15', endDate: '2026-05-15', status: 'known-end' }
  ]
  for (const flow of ['light', 'normal', 'heavy']) {
    const state = buildHomeCalendarState({ year: 2026, month: 4, today: '2026-05-11',
      periods: records.map(period => ({ ...period, flow })) })
    for (const density of ['compact', 'full']) {
      const rows = state.days.filter(item => item.isPeriod).map(item => {
        const { marks } = square(state, item.day, density)
        assert.equal(marks.filter(name => name === 'period-band').length, 1)
        assert.equal(marks.some(name => name.includes(flow)), false)
        return [item.day, ...marks.filter(name => /^period-(start|middle|end|single|open|unknown-end|wrap-in|wrap-out)$/.test(name))]
      })
      assert.deepEqual(rows, [
        [1, 'period-single', 'period-unknown-end'], [4, 'period-start'], [5, 'period-middle'], [6, 'period-middle'],
        [7, 'period-middle'], [8, 'period-middle'], [9, 'period-end', 'period-wrap-out'],
        [10, 'period-start', 'period-wrap-in'], [11, 'period-end', 'period-open'],
        [15, 'period-single']
      ])
      assert.match(square(state, 1, density).label, /结束日期不详/)
      assert.match(square(state, 11, density).label, /今天.*进行中/)
    }
  }
  const css = readSource('pages/index/index.wxss')
  assert.match(css, /\.period-slot \.period-band::before\s*\{[^}]+background-image:/)
  assert.match(css, /\.day-cell\.period-single \.period-slot \.period-band\s*\{[^}]+left:\s*[1-9]\d*rpx;[^}]+right:\s*[1-9]\d*rpx;/)
  assert.match(css, /\.day-cell\.period-single\.period-unknown-end:not\(\.period-wrap-in\) \.period-slot \.period-band::before\s*\{/)
  assert.match(css, /\.calendar-density-compact \.day-cell\.period-single\.period-unknown-end:not\(\.period-wrap-in\) \.period-slot \.period-band::before\s*\{/)
  assert.match(css, /\.day-cell\.period-single:not\(\.period-wrap-in\):not\(\.period-wrap-out\):not\(\.period-open\):not\(\.period-unknown-end\)/)
})

test('Jade silk keeps cross-year flat wraps, advancing ongoing open end, unknown-end closure transition, and single-fold overlap', () => {
  const crossYear = [{ _id: 'yr', startDate: '2025-12-30', endDate: '2026-01-02', status: 'known-end' }]
  const dec = buildHomeCalendarState({ year: 2025, month: 11, today: '2026-01-15', periods: crossYear })
  const jan = buildHomeCalendarState({ year: 2026, month: 0, today: '2026-01-15', periods: crossYear })
  const pickClasses = (state, day, density) =>
    square(state, day, density).marks.filter(name => /^period-(start|middle|end|single|fold-even|fold-odd|open|unknown-end|wrap-in|wrap-out)$/.test(name)).sort()

  for (const density of ['compact', 'full']) {
    assert.deepEqual(pickClasses(dec, 30, density), ['period-fold-even', 'period-start'])
    assert.deepEqual(pickClasses(dec, 31, density), ['period-end', 'period-fold-odd', 'period-wrap-out'])
    assert.deepEqual(pickClasses(jan, 1, density), ['period-fold-even', 'period-start', 'period-wrap-in'])
    assert.deepEqual(pickClasses(jan, 2, density), ['period-end', 'period-fold-odd'])
  }
  const janMarkup = gridMarkup({ ...jan, calendarDensity: 'compact', calendarRowHeightPx: 80 })
  assert.equal((janMarkup.match(/day-cell empty/g) || []).length, 4)
  assert.equal((janMarkup.match(/class="period-band"/g) || []).length, 2, 'non-month empty cells never render period silk')

  // Advancing today +1 day moves period-open strictly to the new today across a week break
  const live = [{ _id: 'live', startDate: '2026-05-08', status: 'ongoing' }]
  const may9 = buildHomeCalendarState({ year: 2026, month: 4, today: '2026-05-09', periods: live })
  const may10 = buildHomeCalendarState({ year: 2026, month: 4, today: '2026-05-10', periods: live })
  for (const density of ['compact', 'full']) {
    assert.deepEqual(pickClasses(may9, 9, density), ['period-end', 'period-fold-odd', 'period-open'])
    assert.deepEqual(pickClasses(may9, 10, density), [])
    assert.deepEqual(pickClasses(may10, 9, density), ['period-end', 'period-fold-odd', 'period-wrap-out'])
    assert.deepEqual(pickClasses(may10, 10, density), ['period-fold-even', 'period-open', 'period-single', 'period-wrap-in'])
    assert.deepEqual(pickClasses(may10, 11, density), [])
  }

  // Completing an unknown-end record clears period-unknown-end into a closed boundary
  const beforeClose = buildHomeCalendarState({
    year: 2026, month: 4, today: '2026-05-20',
    periods: [{ _id: 'unk', startDate: '2026-05-13', status: 'unknown-end' }]
  })
  const afterClose = buildHomeCalendarState({
    year: 2026, month: 4, today: '2026-05-20',
    periods: [{ _id: 'unk', startDate: '2026-05-13', endDate: '2026-05-13', status: 'known-end' }]
  })
  for (const density of ['compact', 'full']) {
    assert.deepEqual(pickClasses(beforeClose, 13, density), ['period-fold-even', 'period-single', 'period-unknown-end'])
    assert.deepEqual(pickClasses(afterClose, 13, density), ['period-fold-even', 'period-single'])
  }
})

test('Jade silk alternates fold parity across June 1-5 and across week/month boundaries regardless of flow', () => {
  const june = buildHomeCalendarState({ ...jadeCalendar(), year: 2026, month: 5 })
  for (const density of ['compact', 'full']) {
    const folds = [1, 2, 3, 4, 5].map(day => [
      day,
      ...square(june, day, density).marks.filter(name => /^period-fold-(even|odd)$/.test(name))
    ])
    assert.deepEqual(folds, [
      [1, 'period-fold-even'], [2, 'period-fold-odd'], [3, 'period-fold-even'],
      [4, 'period-fold-odd'], [5, 'period-fold-even']
    ])
    assert.deepEqual(square(june, 6, density).marks.filter(name => name.startsWith('period-fold-')), [])
  }

  // Cross-week (May 1 Fri -> May 5 Tue) and cross-month (Apr 30 -> May 1) preserve alternating parity.
  const crossMonth = buildHomeCalendarState({
    year: 2026, month: 4, today: '2026-05-15',
    periods: [{ startDate: '2026-04-30', endDate: '2026-05-04', status: 'known-end', flow: 'heavy' }]
  })
  const crossFolds = [1, 2, 3, 4].map(day => [
    day,
    ...square(crossMonth, day, 'compact').marks.filter(name => /^period-(fold-even|fold-odd|wrap-in|wrap-out)$/.test(name)).sort()
  ])
  assert.deepEqual(crossFolds, [
    [1, 'period-fold-odd', 'period-wrap-in'],
    [2, 'period-fold-even', 'period-wrap-out'],
    [3, 'period-fold-odd', 'period-wrap-in'],
    [4, 'period-fold-even']
  ])
})

test('Jade shortens only exceptional historical holiday labels while readers and detail retain the full name', () => {
  for (const [date, short, full] of [
    ['2020-10-01', '双节', '国庆/中秋'],
    ['2015-09-03', '胜利日', '抗日战争暨世界反法西斯战争胜利70周年纪念日']
  ]) {
    const [year, month, day] = date.split('-').map(Number)
    const state = buildHomeCalendarState({ year, month: month - 1, today: date })
    for (const calendarDensity of ['full', 'compact']) {
      const cell = gridMarkup({ ...state, calendarDensity, calendarRowHeightPx: 80 })
      const tags = [...cell.matchAll(/holiday-tag[^>]*>([^<]+)/g)].map(match => match[1])
      assert.ok(tags.includes(short))
      assert.ok(!tags.includes(full))
      assert.equal(square(state, day, calendarDensity).label.endsWith(full), true)
      assert.equal(state.dayDetailsByDate[date].subtitle.endsWith(full), true)
    }
  }
})

test('Jade day cells render single heart, 2-9 counts, 9+ overflow and crowded mark classes while keeping exact ARIA', () => {
  const counts = [
    { day: 6, count: 0, expectedCountText: '', crowded: false, crowdedWide: false },
    { day: 7, count: 1, expectedCountText: '', crowded: false, crowdedWide: false },
    { day: 8, count: 2, expectedCountText: '2', crowded: false, crowdedWide: false },
    { day: 9, count: 9, expectedCountText: '9', crowded: false, crowdedWide: false },
    { day: 10, count: 10, expectedCountText: '9+', crowded: false, crowdedWide: false },
    { day: 29, count: 2, expectedCountText: '2', crowded: true, crowdedWide: false },
    { day: 30, count: 10, expectedCountText: '9+', crowded: true, crowdedWide: true }
  ]
  const example = jadeCalendar()
  const memories = counts.flatMap(({ day, count }) =>
    Array.from({ length: count }, (_, index) => ({
      _id: `c-${day}-${index}`,
      date: `2026-06-${String(day).padStart(2, '0')}`,
      note: `私密正文${day}-${index}`,
      createdByMe: index % 2 === 0
    }))
  )
  const state = buildHomeCalendarState({ ...example, year: 2026, month: 5, roomPaired: true, memories })
  for (const density of ['compact', 'full']) {
    const markup = gridMarkup({ ...state, calendarDensity: density, calendarRowHeightPx: 80 })
    for (const scenario of counts) {
      const date = `2026-06-${String(scenario.day).padStart(2, '0')}`
      const { marks, label } = square(state, scenario.day, density)
      assert.equal(marks.includes('memory-mark'), scenario.count > 0, `${density} day ${scenario.day}`)
      assert.equal(marks.includes('memory-facet'), scenario.count > 0, `${density} day ${scenario.day}`)
      assert.equal(marks.includes('memory-count'), scenario.count >= 2, `${density} day ${scenario.day}`)
      assert.equal(marks.includes('day-marks-crowded'), scenario.crowded, `${density} day ${scenario.day}`)
      assert.equal(marks.includes('day-marks-crowded-wide'), scenario.crowdedWide, `${density} day ${scenario.day}`)
      const cellMatch = new RegExp(`data-date="${date}"[\\s\\S]*?(?=class="day-cell |$)`).exec(markup)
      assert.ok(cellMatch, `expected rendered cell for ${date}`)
      const countMatch = /class="memory-count"[^>]*>([^<]*)<\/span>/.exec(cellMatch[0])
      assert.equal(countMatch ? countMatch[1] : '', scenario.expectedCountText, `${density} day ${scenario.day} count text`)
      if (scenario.count >= 2) {
        assert.match(label, new RegExp(`欢乐时光 ${scenario.count}\\s*条`), `${density} day ${scenario.day} exact ARIA`)
      }
      assert.doesNotMatch(label, /9\+|私密正文|我记的|TA 记的/)
    }
  }
  const { legendItems } = state
  const memoryLegend = legendItems.find(item => item.key === 'memory')
  assert.equal(memoryLegend.memoryCountLabel, '2')
  for (const calendarDensity of ['compact', 'full']) {
    const classes = painted(legend, { item: memoryLegend, calendarDensity })
    assert.ok(classes.includes('memory-mark'))
    assert.ok(classes.includes('memory-facet'))
    assert.ok(classes.includes('memory-count'))
  }
})
