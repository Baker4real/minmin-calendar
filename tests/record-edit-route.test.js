const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const { readSource } = require('./sourceFiles')

const route = require('../utils/recordEditRoute')

test('buildPeriodEditUrl builds add and edit routes with encoded optional fields', () => {
  assert.equal(route.buildPeriodEditUrl({
    startDate: '2026-06-01',
    endDate: '2026-06-05'
  }), '/pages/period/edit/edit?startDate=2026-06-01&endDate=2026-06-05')

  assert.equal(route.buildPeriodEditUrl({
    id: 'p1',
    startDate: '2026-06-01',
    endDate: '2026-06-05',
    note: '疼痛 & 休息',
    flow: 'heavy',
    symptoms: ['cramps', 'headache'],
    authorLabel: 'TA 记的'
  }), '/pages/period/edit/edit?id=p1&startDate=2026-06-01&endDate=2026-06-05&flow=heavy&symptoms=cramps%2Cheadache')
})

test('both period and memory edit routes omit authorLabel and note', () => {
  const periodUrl = route.buildPeriodEditUrl({ id: 'p-partner', startDate: '2026-06-01', note: '旧备注', authorLabel: 'TA 记的' })
  assert.doesNotMatch(periodUrl, /[?&](?:authorLabel|note)=/)
  const periodState = route.parsePeriodEditOptions({ id: 'p-partner', startDate: '2026-06-01', note: '%E6%97%A7%E5%A4%87%E6%B3%A8', authorLabel: 'TA%20%E8%AE%B0%E7%9A%84' }, { today: '2026-06-26' })
  assert.equal(Object.hasOwn(periodState, 'authorLabel'), false)
  assert.equal(Object.hasOwn(periodState, 'note'), false)

  const memoryUrl = route.buildMemoryEditUrl({ id: 'm-mine', date: '2026-06-03', note: '旧正文', authorLabel: '我记的' })
  assert.equal(memoryUrl, '/pages/memory/edit/edit?id=m-mine&date=2026-06-03')
  assert.doesNotMatch(memoryUrl, /[?&](?:authorLabel|note)=/)
  const memoryState = route.parseMemoryEditOptions(
    { id: 'm-mine', date: '2026-06-03', note: '%E6%97%A7%E6%AD%A3%E6%96%87', authorLabel: '%E6%88%91%E8%AE%B0%E7%9A%84' },
    { today: '2026-06-26' }
  )
  assert.equal(Object.hasOwn(memoryState, 'authorLabel'), false)
  assert.equal(Object.hasOwn(memoryState, 'note'), false)
  assert.equal(Object.hasOwn(memoryState, 'count'), false)
})

test('buildPeriodEditUrl carries the explicit status and omits the end date for incomplete records', () => {
  assert.equal(
    route.buildPeriodEditUrl({ id: 'p2', startDate: '2026-09-20', endDate: '', status: 'ongoing' }),
    '/pages/period/edit/edit?id=p2&startDate=2026-09-20&status=ongoing'
  )
  assert.equal(
    route.buildPeriodEditUrl({ id: 'p3', startDate: '2026-08-01', status: 'unknown-end' }),
    '/pages/period/edit/edit?id=p3&startDate=2026-08-01&status=unknown-end'
  )
})

test('parsePeriodEditOptions hydrates period edit page state from route options', () => {
  const state = route.parsePeriodEditOptions({
    id: 'p1',
    startDate: '2026-06-01',
    endDate: '2026-06-05',
    note: '%E7%96%BC%E7%97%9B%20%26%20%E4%BC%91%E6%81%AF',
    flow: 'heavy',
    symptoms: 'cramps%2Cheadache'
  }, { today: '2026-06-26' })

  assert.deepEqual(state, {
    id: 'p1',
    startDate: '2026-06-01',
    endDate: '2026-06-05',
    status: 'known-end',
    flow: 'heavy',
    symptoms: ['cramps', 'headache'],
    isEdit: true,
    maxDate: '2026-06-26'
  })

  // 新增默认进行中：只带开始日期，结束日期为空，选择器上限为今天
  assert.deepEqual(route.parsePeriodEditOptions({}, { today: '2026-06-26' }), {
    id: '',
    startDate: '2026-06-26',
    endDate: '',
    status: 'ongoing',
    flow: '',
    symptoms: [],
    isEdit: false,
    maxDate: '2026-06-26'
  })

  // 编辑旧记录缺结束日期：保守解释为结束日期不详
  assert.deepEqual(route.parsePeriodEditOptions({ id: 'p9', startDate: '2026-06-01' }, { today: '2026-06-26' }), {
    id: 'p9',
    startDate: '2026-06-01',
    endDate: '',
    status: 'unknown-end',
    flow: '',
    symptoms: [],
    isEdit: true,
    maxDate: '2026-06-26'
  })

  // 状态权威：显式 ongoing 时路由里的残留结束日期被忽略
  assert.deepEqual(
    route.parsePeriodEditOptions({ id: 'p2', startDate: '2026-09-20', endDate: '2026-09-30', status: 'ongoing' }, { today: '2026-09-29' }),
    {
      id: 'p2',
      startDate: '2026-09-20',
      endDate: '',
      status: 'ongoing',
      flow: '',
      symptoms: [],
      isEdit: true,
      maxDate: '2026-09-29'
    }
  )
})

test('parsePeriodEditOptions derives the new-record default status from the effective start date', () => {
  // 补记过去某天：默认已结束，结束日留空，等用户自己选
  assert.deepEqual(route.parsePeriodEditOptions({ startDate: '2026-06-01' }, { today: '2026-06-26' }), {
    id: '',
    startDate: '2026-06-01',
    endDate: '',
    status: 'known-end',
    flow: '',
    symptoms: [],
    isEdit: false,
    maxDate: '2026-06-26'
  })

  // 记今天：默认进行中，结束日期为空
  assert.deepEqual(route.parsePeriodEditOptions({ startDate: '2026-06-26' }, { today: '2026-06-26' }), {
    id: '',
    startDate: '2026-06-26',
    endDate: '',
    status: 'ongoing',
    flow: '',
    symptoms: [],
    isEdit: false,
    maxDate: '2026-06-26'
  })

  // 显式状态调用方行为不变：显式 known-end 缺结束日期时不补开始日兜底
  assert.deepEqual(route.parsePeriodEditOptions({ startDate: '2026-06-01', status: 'known-end' }, { today: '2026-06-26' }), {
    id: '',
    startDate: '2026-06-01',
    endDate: '',
    status: 'known-end',
    flow: '',
    symptoms: [],
    isEdit: false,
    maxDate: '2026-06-26'
  })
})

test('buildPeriodEditUrl opens an ongoing record as ended today when the caller is finishing it', () => {
  const url = route.buildPeriodEditUrl({
    _id: 'p2',
    startDate: '2026-06-20',
    endDate: '',
    status: 'ongoing',
    note: '腹痛'
  }, { intent: 'complete', today: '2026-06-26' })

  assert.equal(
    url,
    '/pages/period/edit/edit?id=p2&startDate=2026-06-20&endDate=2026-06-26&status=known-end&intent=complete'
  )

  assert.deepEqual(route.parsePeriodEditOptions({
    id: 'p2',
    startDate: '2026-06-20',
    endDate: '2026-06-26',
    status: 'known-end',
    note: '%E8%85%B9%E7%97%9B',
    intent: 'complete'
  }, { today: '2026-06-26' }), {
    id: 'p2',
    startDate: '2026-06-20',
    endDate: '2026-06-26',
    status: 'known-end',
    flow: '',
    symptoms: [],
    isEdit: true,
    maxDate: '2026-06-26'
  })
})

test('parsePeriodEditOptions tolerates malformed encoded route options', () => {
  const state = route.parsePeriodEditOptions({
    id: 'p1',
    startDate: '2026-06-01',
    endDate: '2026-06-05',
    note: '%',
    flow: 'heavy',
    symptoms: '%E0%A4%A'
  }, { today: '2026-06-26' })

  assert.deepEqual(state, {
    id: 'p1',
    startDate: '2026-06-01',
    endDate: '2026-06-05',
    status: 'known-end',
    flow: 'heavy',
    symptoms: [],
    isEdit: true,
    maxDate: '2026-06-26'
  })
})

test('buildMemoryEditUrl builds add and edit routes with date and id only', () => {
  assert.equal(route.buildMemoryEditUrl({
    date: '2026-06-03'
  }), '/pages/memory/edit/edit?date=2026-06-03')

  assert.equal(route.buildMemoryEditUrl({
    id: 'm1',
    date: '2026-06-03',
    note: '电影 & 夜宵',
    authorLabel: 'TA 记的'
  }), '/pages/memory/edit/edit?id=m1&date=2026-06-03')
})

test('parseMemoryEditOptions hydrates structured date and count without note or author', () => {
  assert.deepEqual(route.parseMemoryEditOptions({
    id: 'm1',
    date: '2026-06-03',
    note: '%E7%94%B5%E5%BD%B1%20%26%20%E5%A4%9C%E5%AE%B5',
    authorLabel: 'TA%20%E8%AE%B0%E7%9A%84',
    count: '4'
  }, { today: '2026-06-26' }), {
    id: 'm1',
    date: '2026-06-03',
    isEdit: true,
    maxDate: '2026-06-26'
  })

  assert.deepEqual(route.parseMemoryEditOptions({}, { today: '2026-06-26' }), {
    id: '',
    date: '2026-06-26',
    count: 1,
    isEdit: false,
    maxDate: '2026-06-26'
  })

  assert.deepEqual(route.parseMemoryEditOptions({ date: '2026-06-03', count: '3' }, { today: '2026-06-26' }), {
    id: '',
    date: '2026-06-03',
    count: 3,
    isEdit: false,
    maxDate: '2026-06-26'
  })

  for (const invalidCount of ['0', '-2', '10', '2.5', 'abc', '']) {
    assert.equal(
      route.parseMemoryEditOptions({ date: '2026-06-03', count: invalidCount }, { today: '2026-06-26' }).count,
      1,
      `invalid count ${invalidCount} falls back to 1`
    )
  }
})

test('parseMemoryEditOptions keeps the original date when editing while clamping the picker to today', () => {
  const state = route.parseMemoryEditOptions({
    id: 'm1',
    date: '2026-06-03'
  }, { today: '2026-06-26' })

  assert.equal(state.date, '2026-06-03')
  assert.equal(state.maxDate, '2026-06-26')
  assert.equal(state.isEdit, true)
  assert.equal(Object.hasOwn(state, 'count'), false)
})

test('memory edit page routes its shared date field into the custom panel', () => {
  const memoryEditWxml = readSource(
    path.join(__dirname, '..', 'pages/memory/edit/edit.wxml'),
    'utf8'
  )
  assert.doesNotMatch(memoryEditWxml, /<picker mode="date"/)
  const raw = fs.readFileSync(path.join(__dirname, '..', 'pages/memory/edit/edit.wxml'), 'utf8')
  assert.match(raw, /bodyTemplate: 'datePickerSheetBody'/)
  assert.match(raw, /<template is="sharedDateField" data="\{\{label: '日期', journal: true, value: date, displayValue: dateJournalLabel,[\s\S]*maxDate: maxDate, saving: saving \|\| deleting \|\| submitted, tapHandler: 'openMemoryDatePicker', focused: datePickerMounted && datePickerName === '日期'\}\}" \/>/)
})

test('parseMemoryEditOptions ignores malformed legacy note route parameters', () => {
  assert.deepEqual(route.parseMemoryEditOptions({
    date: '2026-06-03',
    note: '%E0%A4%A'
  }, { today: '2026-06-26' }), {
    id: '',
    date: '2026-06-03',
    count: 1,
    isEdit: false,
    maxDate: '2026-06-26'
  })
})
