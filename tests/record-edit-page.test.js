const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const { createMiniProgram } = require('./helpers/miniProgram')
const { changeEditorDate, confirmDelete } = require('./helpers/recordPages')
const { readSource } = require('./sourceFiles')
const { evaluateWxmlExpression, renderWxmlAttribute, renderWxmlClasses, wxmlOpeningTags } = require('./wxmlTemplate')

const value = value => ({ detail: { value } })
const dataset = value => ({ currentTarget: { dataset: value } })
const homeRoute = '/pages/index/index'
const tabRoute = '/pages/period/period'
const records = [
  { kind: 'period', collection: 'periods', dateField: 'startDate', changeDate: 'onStartChange', quick: 'quickPeriod', marker: 'isPeriod',
    fields: { startDate: '2026-09-20', endDate: '', status: 'ongoing', flow: '', symptoms: [] },
    payload: { startDate: '2026-09-20', endDate: '', status: 'ongoing', duration: 0, flow: '', symptoms: [] },
    editField: 'flow',
    success: '保存成功', deleteTitle: '删除这条经期？' },
  { kind: 'memory', collection: 'memories', dateField: 'date', changeDate: 'onDateChange', quick: 'quickMemory', marker: 'isMemory',
    fields: { date: '2026-09-20', count: 1 }, editFields: { date: '2026-09-20' }, payload: { date: '2026-09-20' },
    editField: 'date',
    success: '已记录', deleteTitle: '删除这条欢乐时光？' }
]
const period = records[0]
async function applyEdit(app, page, spec, nextValue) {
  if (spec.kind === 'period') {
    await app.dispatch(page, 'selectFlow', dataset({ value: nextValue || page.data.flow }))
    return
  }
  if (typeof nextValue === 'number') {
    while (page.data.count < nextValue) await app.dispatch(page, 'increaseCount')
    while (page.data.count > nextValue) await app.dispatch(page, 'decreaseCount')
    return
  }
  await changeEditorDate(app, page, 'onDateChange', nextValue)
}
const cloudRoute = (app, spec, action) => app.cloud.when({ name: 'dataOp', data: { action, collection: spec.collection } })
const writes = app => app.cloud.calls.filter(call => call.name === 'dataOp' && call.data.action !== 'list').map(call => call.data)
const form = (page, spec) => {
  const shape = page.data.isEdit && spec.editFields ? spec.editFields : spec.fields
  return Object.fromEntries(Object.keys(shape).map(key => [key, page.data[key]]))
}
const draftKey = (spec, id = 'new') => `recordDraft:${spec.collection}:${id === 'new' ? 'new:bound' : id}`
const newDraft = fields => ({ roomCode: 'ROOM01', ...fields })
const editUrl = (spec, options = {}) => `/pages/${spec.kind}/edit/edit?${new URLSearchParams(options)}`
const cell = (page, date = '2026-09-20') => page.data.days.find(day => day.date === date)

function sharedTemplateData(spec, templateName, handlerKey, handler, data) {
  const file = path.join(__dirname, `../pages/${spec.kind}/edit/edit.wxml`)
  const invocations = wxmlOpeningTags(fs.readFileSync(file, 'utf8'))
    .filter(tag => tag.tag === 'template' && tag.attrs.is === templateName)
  for (const invocation of invocations) {
    const expression = /^\{\{([\s\S]*)\}\}$/.exec(invocation.attrs.data || '')
    assert.ok(expression, `${spec.kind} ${templateName} passes a data object`)
    const mapped = evaluateWxmlExpression(`{${expression[1]}}`, data)
    if (mapped[handlerKey] === handler) return mapped
  }
  assert.fail(`${spec.kind} binds ${handler} through ${templateName}`)
}

function datePickerName(spec, handler, data) {
  const mapped = sharedTemplateData(spec, 'sharedDateField', 'tapHandler', handler, data)
  const file = path.join(__dirname, `../pages/${spec.kind}/edit/edit.wxml`)
  const picker = wxmlOpeningTags(readSource(file, 'utf8')).find(tag => tag.classes.includes('form-picker') && tag.attrs.bindtap === '{{tapHandler}}')
  assert.ok(picker, `${spec.kind} exposes its ${handler} date field through the shared template`)
  return renderWxmlAttribute(picker.attrs['aria-label'], mapped)
}

function setup(t, options = {}) {
  const app = createMiniProgram({ now: '2026-09-20T12:00:00+08:00', ...options, storage: { roomCode: 'ROOM01', ...options.storage } })
  t.after(() => app.teardown())
  app.cloud.when('getMyRoom').reply({ code: 0, room: { roomCode: 'ROOM01', status: 'waiting' } })
  for (const spec of records) cloudRoute(app, spec, 'list').reply({ code: 0, data: [] })
  return app
}

// Periods this device has not read yet: a new period's save first asks the shared records to load them.
function periodsUnread(app) {
  cloudRoute(app, period, 'list').reject(new Error('network down'))
}

async function openEditor(app, spec, options = {}) {
  const home = app.launch(homeRoute)
  await app.flush()
  app.wx.navigateTo({ url: editUrl(spec, options) })
  await app.settle()
  return { home, page: app.currentPage }
}

test('edit pages name new, backfill, completion and existing-record actions', async (t) => {
  for (const spec of records) {
    const noun = spec.kind === 'period' ? '经期' : '欢乐时光'
    const scenarios = [
      { name: 'today', options: {}, title: `记${noun}` },
      { name: 'past', options: { [spec.dateField]: '2026-09-18' }, title: `补记${noun}` },
      { name: 'existing', options: { id: 'existing', ...spec.fields }, title: `编辑${noun}` }
    ]
    if (spec.kind === 'period') scenarios.push({ name: 'completion', options: { id: 'existing', ...spec.fields, intent: 'complete', endDate: '2026-09-20', status: 'known-end' }, title: '记结束' })
    for (const scenario of scenarios) {
      await t.test(`${spec.kind}: ${scenario.name}`, async (t) => {
        const app = setup(t)
        const { page } = await openEditor(app, spec, scenario.options)
        assert.equal(page.data.pageTitle, scenario.title)
      })
    }
  }
})

test('paired and unpaired entries omit editor author labels and use neutral delete confirmation copy', async (t) => {
  for (const spec of records) {
    for (const paired of [true, false]) {
      await t.test(`${spec.kind}: ${paired ? 'paired' : 'unpaired'}`, async (t) => {
        const app = setup(t)
        const fields = spec.kind === 'period'
          ? { ...spec.fields, startDate: '2026-09-18', endDate: '2026-09-20', status: 'known-end' }
          : spec.editFields
        const saved = { _id: 'authored', ...fields, createdByMe: false }
        cloudRoute(app, spec, 'list').reply({ code: 0, data: [saved], roomStatus: paired ? 'paired' : 'waiting' })
        const home = app.launch(homeRoute)
        await app.flush()
        await app.dispatch(home, 'onDayTap', dataset({ date: '2026-09-20' }))
        await app.dispatch(home, 'openSelectedDay')
        await app.settle()
        await app.dispatch(home, 'onDayRecordTap', dataset({ kind: spec.kind, id: 'authored' }))
        await app.settle()
        const page = app.currentPage
        assert.equal(page.data.authorLabel, undefined)
        const cancelled = app.dispatch(page, 'delete')
        await app.settle()
        assert.equal(page.data.confirmationContent, spec.kind === 'period'
          ? '3\xA0天；删除后各同步设备都将移除这条记录'
          : '删除后各同步设备都将移除这条记录')
        await app.dispatch(page, 'onConfirmationAction', dataset({ action: 'cancel' }))
        await app.advance(200)
        await cancelled
      })
    }
  }
})

test('period: a legacy malformed end is unknown in both the calendar and the real editor', async (t) => {
  const app = setup(t)
  cloudRoute(app, period, 'list').reply({ code: 0, data: [
    { _id: 'legacy-bad-end', startDate: '2026-09-18', endDate: '2026-09-32' }
  ] })
  const { home, page } = await openEditor(app, period, { id: 'legacy-bad-end', startDate: '2026-09-18', endDate: '2026-09-32' })
  assert.equal(cell(home, '2026-09-18').isPeriod, false, 'a damaged range has no calendar projection')
  assert.equal(page.data.status, 'unknown-end')
  assert.equal(page.data.endDate, '')
  assert.equal(page.data.statusHint, '结束日不清楚，日历只标开始那天')
  assert.equal(page.data.periodDayCountText, '')
  assert.deepEqual(writes(app), [])
})

const statusCases = [
  { name: 'complete ongoing', route: { id: 'p1', startDate: '2026-09-10', status: 'ongoing' }, target: 'known-end', defaultEnd: '2026-09-20', end: '2026-09-14', duration: 5 },
  { name: 'complete unknown end', route: { id: 'p1', startDate: '2026-09-10', status: 'unknown-end' }, target: 'known-end', defaultEnd: '', end: '2026-09-13', duration: 4 },
  { name: 'forget known end', route: { id: 'p1', startDate: '2026-09-10', endDate: '2026-09-14' }, target: 'unknown-end', end: '', duration: 0 },
  { name: 'backfill unknown end', route: { startDate: '2026-09-10' }, target: 'unknown-end', end: '', duration: 0 }
]
for (const scenario of statusCases) {
  test(`period: ${scenario.name} preserves confirmed dates and saves the exact status`, async (t) => {
    const app = setup(t)
    const { home, page } = await openEditor(app, period, scenario.route)
    await app.dispatch(page, 'selectStatus', dataset({ value: scenario.target }))
    if (scenario.target === 'known-end') {
      assert.equal(page.data.endDate, scenario.defaultEnd)
      assert.equal(page.data.periodDayCountText, scenario.defaultEnd ? '共 11 天' : '')
      assert.equal(page.data.periodLengthHint, scenario.defaultEnd ? '比你通常的 5 天长，确认一下结束日？' : '')
      await changeEditorDate(app, page, 'onEndChange', scenario.end)
      assert.equal(page.data.periodDayCountText, `共 ${scenario.duration} 天`)
      assert.equal(page.data.periodLengthHint, '')
    }
    const payload = { ...period.payload, startDate: '2026-09-10', endDate: scenario.end, status: scenario.target, duration: scenario.duration }
    const action = scenario.route.id ? 'update' : 'add'
    cloudRoute(app, period, action).reply({ code: 0, record: { _id: 'p1', ...payload } })
    await app.dispatch(page, 'save')
    assert.deepEqual(writes(app).map(call => [call.action, call.id, call.data]), [[action, scenario.route.id || '', payload]])
    assert.equal(cell(home, '2026-09-10').isPeriod, true)
    assert.equal(cell(home, '2026-09-11').isPeriod, scenario.target === 'known-end')
  })
}

for (const status of ['known-end', 'unknown-end']) {
  test(`period: ${status} draft survives reentry over an ongoing route`, async (t) => {
    const app = setup(t)
    const route = { id: 'drafted', startDate: '2026-09-10', status: 'ongoing' }
    const { page } = await openEditor(app, period, route)
    await app.dispatch(page, 'selectStatus', dataset({ value: status }))
    if (status === 'known-end') await changeEditorDate(app, page, 'onEndChange', '2026-09-14')
    await app.dispatch(page, 'goBack')
    await app.flush()
    app.wx.navigateTo({ url: editUrl(period, route) })
    await app.settle()
    assert.equal(app.currentPage.data.status, status)
    assert.equal(app.currentPage.data.endDate, status === 'known-end' ? '2026-09-14' : '')
    assert.equal(app.currentPage.data.draftRestored, true)
  })
}

test('period: constant options are initial page data, not session render patches', async (t) => {
  const app = setup(t)
  const { page } = await openEditor(app, period)
  assert.deepEqual(page.data.statusOptions.map(item => item.value), ['ongoing', 'unknown-end', 'known-end'])
  assert.deepEqual(page.data.flowOptions.map(item => item.value), ['light', 'normal', 'heavy'])
  assert.deepEqual(page.data.symptomGroups.flatMap(group => group.options).map(item => item.value), ['cramps', 'headache', 'tired', 'acne', 'mood', 'sleep', 'cravings'])
  const constantKeys = ['statusOptions', 'flowOptions', 'symptomGroups']
  assert.equal(page.setDataCalls.some(patch => constantKeys.some(key => key in patch)), false)
  await app.dispatch(page, 'selectFlow', dataset({ value: 'heavy' }))
  await app.dispatch(page, 'toggleSymptom', dataset({ value: 'cramps' }))
  assert.equal(page.setDataCalls.some(patch => constantKeys.some(key => key in patch)), false)
  assert.deepEqual(page.data.selectedSymptoms, { cramps: true })
})

test('period: status thumb follows public selection and flow degree dots preserve tap-again cancellation', async (t) => {
  const app = setup(t)
  const { page } = await openEditor(app, period)
  assert.deepEqual(page.data.flowOptions.map(item => item.degreeDots?.length), [1, 2, 3])

  const thumb = wxmlOpeningTags(readSource(path.join(__dirname, '../pages/period/edit/edit.wxml'), 'utf8'))
    .find(tag => tag.classes.includes('segment-thumb'))
  assert.ok(thumb, 'the public status control renders its shared thumb')
  assert.ok(renderWxmlClasses(thumb.attrs.class, page.data).includes('segment-thumb-index-0'))
  await app.dispatch(page, 'selectStatus', dataset({ value: 'known-end' }))
  assert.ok(renderWxmlClasses(thumb.attrs.class, page.data).includes('segment-thumb-index-2'))
  await app.dispatch(page, 'selectStatus', dataset({ value: 'unknown-end' }))
  assert.ok(renderWxmlClasses(thumb.attrs.class, page.data).includes('segment-thumb-index-1'))

  await app.dispatch(page, 'selectFlow', dataset({ value: 'heavy' }))
  assert.equal(page.data.flow, 'heavy')
  await app.dispatch(page, 'selectFlow', dataset({ value: 'heavy' }))
  assert.equal(page.data.flow, '', 'the same checkbox tap cancels the flow without changing its role')
})

test('period: backfilling before an ongoing record keeps checks accessible and projects only the unknown-end start', async t => {
  const app = setup(t)
  const ongoing = { _id: 'current', ...period.payload, startDate: '2026-09-19' }
  cloudRoute(app, period, 'list').reply({ code: 0, data: [ongoing] })
  const home = app.launch(homeRoute)
  await app.flush()
  await app.dispatch(home, 'onDayTap', dataset({ date: '2026-09-02' }))
  await app.dispatch(home, 'openSelectedDay')
  await app.settle()
  await app.dispatch(home, 'onDayActionTap', dataset({ action: 'period' }))
  await app.advance(200)
  const page = app.currentPage
  assert.deepEqual(form(page, period), { ...period.fields, status: 'known-end', startDate: '2026-09-02' })
  assert.equal(page.data.isEdit, false)
  await app.dispatch(page, 'selectStatus', dataset({ value: 'unknown-end' }))

  const chip = wxmlOpeningTags(readSource('pages/period/edit/edit.wxml')).find(node => node.attrs['aria-checked'] === '{{checked}}')
  async function choose(handler, choice, selected) {
    await app.dispatch(page, handler, dataset({ value: choice }))
    await app.settle()
    const data = app.rendered(page)
    const options = handler === 'selectFlow' ? data.flowOptions : data.symptomGroups.flatMap(group => group.options)
    for (const item of options) {
      const props = sharedTemplateData(period, 'sharedChoiceChip', 'tapHandler', handler, { ...data, item })
      const checked = selected.includes(item.value)
      assert.equal(renderWxmlAttribute(chip.attrs['aria-checked'], props), String(checked), item.label)
      assert.equal(renderWxmlClasses(chip.attrs.class, props).includes('active'), checked, item.label)
    }
  }
  await choose('selectFlow', 'light', ['light'])
  await choose('selectFlow', 'normal', ['normal'])
  await choose('selectFlow', 'normal', [])
  await choose('toggleSymptom', 'cramps', ['cramps'])
  await choose('toggleSymptom', 'sleep', ['cramps', 'sleep'])
  await choose('toggleSymptom', 'cramps', ['sleep'])
  await choose('toggleSymptom', 'tired', ['sleep', 'tired'])
  const payload = { ...period.payload, startDate: '2026-09-02', status: 'unknown-end', symptoms: ['sleep', 'tired'] }
  const saved = { _id: 'earlier', ...payload }
  cloudRoute(app, period, 'add').reply({ code: 0, record: saved })
  await app.dispatch(page, 'save')
  assert.deepEqual(writes(app).map(call => [call.action, call.id, call.data]), [['add', '', payload]])
  assert.equal(cell(home, payload.startDate).isPeriod, true)
  cloudRoute(app, period, 'list').reply({ code: 0, data: [ongoing, saved] })
  await app.flush()
  assert.equal(app.currentPage, home)
  assert.deepEqual(app.rendered(home).days.filter(day => day.isPeriod).map(day => day.date), ['2026-09-02', '2026-09-19', '2026-09-20'])
  assert.equal(cell(home).periodOpenEnd, true)
})

test('period: legacy draft restores its known dates, labels, flow and selected symptoms without legacy note', async (t) => {
  const app = setup(t, { storage: { 'recordDraft:periods:legacy': JSON.stringify({ startDate: '2026-09-02', endDate: '2026-09-04', note: '旧草稿', flow: 'light', symptoms: ['cramps'] }) } })
  const { page } = await openEditor(app, period, { id: 'legacy', startDate: '2026-09-01', endDate: '2026-09-03' })
  assert.deepEqual(form(page, period), { startDate: '2026-09-02', endDate: '2026-09-04', status: 'known-end', flow: 'light', symptoms: ['cramps'] })
  assert.equal(page.data.note, undefined)
  assert.equal(page.data.startDateLabel, '9月2⁠日')
  assert.equal(page.data.endDateLabel, '9月4⁠日')
  assert.equal(page.data.draftRestored, true)
  assert.deepEqual(Object.keys(page.data.selectedSymptoms || {}).filter(key => page.data.selectedSymptoms[key]), ['cramps'])
})

test('R2 date panel: period start opens three bounded columns and confirms the draft', async (t) => {
  const app = setup(t)
  const { page } = await openEditor(app, period, { startDate: '2025-12-30' })
  assert.equal(sharedTemplateData(period, 'sharedDateField', 'tapHandler', 'openStartDatePicker', page.data).focused, false)

  await app.dispatch(page, 'openStartDatePicker')
  await app.settle()
  assert.equal(sharedTemplateData(period, 'sharedDateField', 'tapHandler', 'openStartDatePicker', page.data).focused, true)
  assert.equal(page.data.datePickerPhase, 'open')
  assert.equal(page.data.datePickerTitle, '开始日期')
  assert.equal(page.data.datePickerYears[0].label, '1900年')
  assert.equal(page.data.datePickerYears.at(-1).label, '2026年')
  assert.equal(page.data.datePickerMonths.at(-1).label, '12月')
  assert.equal(page.data.datePickerDays.at(-1).label, '31⁠日')
  assert.deepEqual(page.data.datePickerValue, [125, 11, 29])

  const expanded = readSource(path.join(__dirname, '../pages/period/edit/edit.wxml'), 'utf8')
  const columns = wxmlOpeningTags(expanded).filter(tag => tag.tag === 'picker-view-column')
  assert.equal(columns.length, 3)
  assert.deepEqual(columns.map(column => renderWxmlAttribute(column.attrs['aria-label'], page.data)), [
    '年份，2025年', '月份，12月', '日，30⁠日'
  ])
  const confirm = wxmlOpeningTags(expanded).find(tag => tag.attrs.bindtap === 'onDatePickerConfirm')
  assert.ok(confirm)
  assert.equal(renderWxmlAttribute(confirm.attrs['aria-label'], page.data), '确定，2025年12月30⁠日')

  await app.dispatch(page, 'onDatePickerChange', { detail: { value: [126, 11, 29] } })
  assert.equal(page.data.datePickerDraft, '2026-09-20', 'today is the inclusive upper bound')
  assert.equal(page.data.datePickerMonths.at(-1).label, '9月')
  assert.equal(page.data.datePickerDays.at(-1).label, '20⁠日')

  await app.dispatch(page, 'onDatePickerChange', { detail: { value: [125, 0, 0] } })
  assert.equal(page.data.datePickerDraft, '2025-01-01')
  assert.deepEqual(columns.map(column => renderWxmlAttribute(column.attrs['aria-label'], page.data)), [
    '年份，2025年', '月份，1月', '日，1⁠日'
  ])
  assert.equal(renderWxmlAttribute(confirm.attrs['aria-label'], page.data), '确定，2025年1月1⁠日')
  await app.dispatch(page, 'onDatePickerConfirm')
  await app.settle()
  assert.equal(page.data.startDate, '2025-01-01')
  assert.equal(page.data.datePickerPhase, 'leaving')
  await app.advance(200)
  assert.equal(page.data.datePickerMounted, false)
})

test('date wheel carries each date row name through the shared sheet to its listbox', async (t) => {
  for (const [spec, handler, label] of [
    [period, 'openStartDatePicker', '开始日期'],
    [period, 'openEndDatePicker', '结束日期'],
    [records[1], 'openMemoryDatePicker', '日期']
  ]) {
    await t.test(label, async (t) => {
      const app = setup(t)
      const { page } = await openEditor(app, spec, { [spec.dateField]: '2024-02-29' })
      const field = sharedTemplateData(spec, 'sharedDateField', 'tapHandler', handler, page.data)
      assert.ok(datePickerName(spec, handler, page.data).startsWith(label + '，'))
      await app.dispatch(page, field.tapHandler)
      await app.settle()
      const sheet = sharedTemplateData(spec, 'sharedBottomSheet', 'bodyTemplate', 'datePickerSheetBody', app.rendered(page))
      const picker = wxmlOpeningTags(readSource(path.join(__dirname, '..', page.route + '.wxml'), 'utf8'))
        .find(tag => tag.tag === 'picker-view')
      assert.equal(sheet.sheetName, label)
      assert.equal(renderWxmlAttribute(picker.attrs['aria-label'], { datePickerName: sheet.datePickerName }), label)
      await app.dispatch(page, sheet.maskHandler)
      await app.advance(200)
      assert.equal(page.data[spec.dateField], '2024-02-29')
      if (spec === period) assert.equal(page.data.endDate, '')
      assert.deepEqual(writes(app), [])
    })
  }
})

test('R2 date panel: all three date fields synchronize rounded pixel geometry across viewport widths', async (t) => {
  const viewports = [
    { name: '320px', width: 320, row: 38, height: 190, mask: 76, top: 76 },
    { name: '390px', width: 390, row: 46, height: 230, mask: 92, top: 92 },
    { name: '430px', width: 430, row: 50, height: 250, mask: 100, top: 100 },
    { name: 'missing window width', width: undefined, row: 44, height: 220, mask: 88, top: 88 }
  ]
  const panels = [
    { name: 'period start', spec: period, open: 'openStartDatePicker', options: { startDate: '2025-12-30', endDate: '2025-12-30' } },
    { name: 'period end', spec: period, open: 'openEndDatePicker', options: { startDate: '2025-12-30', endDate: '2025-12-30' } },
    { name: 'memory date', spec: records[1], open: 'openMemoryDatePicker', options: { date: '2025-12-30' } }
  ]
  for (const viewport of viewports) {
    for (const panel of panels) {
      await t.test(`${viewport.name}: ${panel.name}`, async (t) => {
        const app = setup(t, { windowInfo: { windowWidth: viewport.width } })
        const { page } = await openEditor(app, panel.spec, panel.options)
        await app.dispatch(page, panel.open)
        await app.settle()

        assert.equal(page.data.datePickerRowHeight, viewport.row)
        assert.equal(page.data.datePickerHeight, viewport.height)
        assert.equal(page.data.datePickerMaskHeight, viewport.mask)
        assert.equal(page.data.datePickerIndicatorTop, viewport.top)
        const mapped = sharedTemplateData(panel.spec, 'sharedBottomSheet', 'bodyTemplate', 'datePickerSheetBody', page.data)
        assert.equal(mapped.datePickerRowHeight, viewport.row)
        assert.equal(mapped.datePickerHeight, viewport.height)
        assert.equal(mapped.datePickerMaskHeight, viewport.mask)
        assert.equal(mapped.datePickerIndicatorTop, viewport.top)

        const expanded = readSource(path.join(__dirname, `../pages/${panel.spec.kind}/edit/edit.wxml`), 'utf8')
        const nodes = wxmlOpeningTags(expanded)
        const frame = nodes.find(tag => tag.classes.includes('date-picker-columns'))
        const picker = nodes.find(tag => tag.tag === 'picker-view')
        assert.equal(renderWxmlAttribute(frame.attrs.style, page.data), `height: ${viewport.height}px; --date-picker-mask-height: ${viewport.mask}px;`)
        assert.equal(renderWxmlAttribute(picker.attrs.style, page.data), `height: ${viewport.height}px;`)
        const indicator = renderWxmlAttribute(picker.attrs['indicator-style'], page.data)
        assert.match(indicator, new RegExp(`height: ${viewport.row}px;`))
        assert.match(indicator, new RegExp(`top: ${viewport.top}px;`))
        const options = nodes.filter(tag => tag.classes.includes('date-picker-option'))
        assert.equal(options.length, 3)
        for (const option of options) {
          assert.equal(renderWxmlAttribute(option.attrs.style, page.data), `height: ${viewport.row}px; line-height: ${viewport.row}px;`)
        }
      })
    }
  }
})

test('R2 date panel: inertia locks confirmation until the settled draft can submit', async (t) => {
  const scenarios = [
    { spec: period, open: 'openStartDatePicker' },
    { spec: records[1], open: 'openMemoryDatePicker' }
  ]
  for (const { spec, open } of scenarios) {
    await t.test(spec.kind, async (t) => {
      const app = setup(t)
      const { page } = await openEditor(app, spec, { [spec.dateField]: '2025-12-30' })
      await app.dispatch(page, open)
      await app.settle()

      const expanded = readSource(path.join(__dirname, `../pages/${spec.kind}/edit/edit.wxml`), 'utf8')
      const picker = wxmlOpeningTags(expanded).find(tag => tag.tag === 'picker-view')
      assert.ok(picker)
      assert.equal(picker.attrs.bindpickstart, 'onDatePickerPickStart')
      assert.equal(picker.attrs.bindpickend, 'onDatePickerPickEnd')
      const confirm = wxmlOpeningTags(expanded).find(tag => tag.attrs.bindtap === 'onDatePickerConfirm')
      assert.ok(confirm)
      assert.equal(confirm.tag, 'button', 'confirm has a native disabled state')

      let mapped = sharedTemplateData(spec, 'sharedBottomSheet', 'bodyTemplate', 'datePickerSheetBody', page.data)
      assert.equal(mapped.datePickerPicking, false, 'opening resets the scroll lock')
      assert.equal(renderWxmlAttribute(confirm.attrs.disabled, page.data), 'false')
      assert.equal(renderWxmlAttribute(confirm.attrs['aria-disabled'], page.data), 'false')
      assert.equal(renderWxmlClasses(confirm.attrs.class, page.data).includes('disabled'), false)

      await app.dispatch(page, 'onDatePickerPickStart')
      assert.equal(page.data.datePickerPicking, true)
      mapped = sharedTemplateData(spec, 'sharedBottomSheet', 'bodyTemplate', 'datePickerSheetBody', page.data)
      assert.equal(mapped.datePickerPicking, true, 'the page forwards the lock through the shared shell')
      assert.equal(renderWxmlAttribute(confirm.attrs.disabled, page.data), 'true')
      assert.equal(renderWxmlAttribute(confirm.attrs['aria-disabled'], page.data), 'true')
      assert.equal(renderWxmlClasses(confirm.attrs.class, page.data).includes('disabled'), true)

      await app.dispatch(page, 'onDatePickerConfirm')
      assert.equal(page.data.datePickerPhase, 'open', 'a rolling confirm does not close the panel')
      assert.equal(page.data[spec.dateField], '2025-12-30', 'a rolling confirm cannot write the old date')

      await app.dispatch(page, 'onDatePickerChange', { detail: { value: [125, 0, 0] } })
      assert.equal(page.data.datePickerDraft, '2025-01-01')
      await app.dispatch(page, 'onDatePickerPickEnd')
      await app.settle()
      assert.equal(page.data.datePickerPicking, false, 'settling releases the scroll lock after the value renders')
      assert.equal(renderWxmlAttribute(confirm.attrs.disabled, page.data), 'false')
      assert.equal(renderWxmlAttribute(confirm.attrs['aria-disabled'], page.data), 'false')
      assert.equal(renderWxmlClasses(confirm.attrs.class, page.data).includes('disabled'), false)

      await app.dispatch(page, 'onDatePickerConfirm')
      await app.settle()
      assert.equal(page.data[spec.dateField], '2025-01-01', 'the settled draft submits')
      assert.equal(page.data.datePickerPhase, 'leaving')
      assert.equal(page.data.datePickerPicking, false, 'closing resets the scroll lock')
      await app.advance(200)
      assert.equal(page.data.datePickerMounted, false)

      await app.dispatch(page, open)
      await app.settle()
      assert.equal(page.data.datePickerPicking, false, 'reopening starts unlocked')
      await app.dispatch(page, 'onDatePickerPickStart')
      await app.dispatch(page, 'onDatePickerClose')
      assert.equal(page.data.datePickerPicking, false, 'cancellation also resets the scroll lock immediately')
      await app.advance(200)
    })
  }
})

test('R2 date panel: pick settlement follows public value semantics across event orders', async (t) => {
  await t.test('pickend before the final change stays locked until clamp renders', async (t) => {
    const app = setup(t)
    const { page } = await openEditor(app, period, { startDate: '2025-12-30' })
    await app.dispatch(page, 'openStartDatePicker', { timeStamp: 50 })
    await app.settle()
    const expanded = readSource(path.join(__dirname, '../pages/period/edit/edit.wxml'), 'utf8')
    const picker = wxmlOpeningTags(expanded).find(tag => tag.tag === 'picker-view')
    assert.equal(picker.attrs['immediate-change'], '{{true}}', 'the final value is emitted at release, before native pickend')

    await app.dispatch(page, 'onDatePickerPickStart', { timeStamp: 100 })
    await app.dispatch(page, 'onDatePickerPickEnd', { timeStamp: 110 })
    assert.equal(page.data.datePickerPicking, true, 'pickend alone cannot reopen confirmation')
    await app.dispatch(page, 'onDatePickerConfirm')
    assert.equal(page.data.startDate, '2025-12-30')
    assert.equal(page.data.datePickerPhase, 'open')

    await app.dispatch(page, 'onDatePickerChange', { timeStamp: 120, detail: { value: [126, 11, 30] } })
    assert.equal(page.data.datePickerDraft, '2026-09-20', 'the final change applies the inclusive upper-bound clamp')
    assert.equal(page.data.datePickerPicking, true, 'the lock survives until the clamped value render completes')
    await app.settle()
    assert.equal(page.data.datePickerPicking, false)
    await app.dispatch(page, 'onDatePickerConfirm')
    await app.settle()
    assert.equal(page.data.startDate, '2026-09-20')
    assert.equal(page.data.datePickerPhase, 'leaving')
    await app.advance(200)
  })

  await t.test('a pick without a final change unlocks without a timer delay', async (t) => {
    const app = setup(t)
    const { page } = await openEditor(app, period, { startDate: '2025-12-30' })
    await app.dispatch(page, 'openStartDatePicker', { timeStamp: 50 })
    await app.settle()
    await app.dispatch(page, 'onDatePickerPickStart', { timeStamp: 100 })
    await app.dispatch(page, 'onDatePickerPickEnd', { timeStamp: 110 })
    assert.equal(page.data.datePickerPicking, true)
    await app.settle()
    assert.equal(page.data.datePickerPicking, false, 'the render barrier settles a no-change gesture')
    await app.dispatch(page, 'onDatePickerConfirm')
    await app.settle()
    assert.equal(page.data.startDate, '2025-12-30')
    assert.equal(page.data.datePickerPhase, 'leaving')
    await app.advance(200)
  })

  await t.test('stale end work and timestamped end events cannot unlock a newer pick', async (t) => {
    const app = setup(t)
    const { page } = await openEditor(app, period, { startDate: '2025-12-30' })
    await app.dispatch(page, 'openStartDatePicker', { timeStamp: 50 })
    await app.settle()
    await app.dispatch(page, 'onDatePickerPickStart', { timeStamp: 100 })
    await app.dispatch(page, 'onDatePickerPickEnd', { timeStamp: 110 })
    await app.dispatch(page, 'onDatePickerPickStart', { timeStamp: 200 })
    await app.dispatch(page, 'onDatePickerChange', { timeStamp: 150, detail: { value: [125, 0, 0] } })
    await app.dispatch(page, 'onDatePickerPickEnd', { timeStamp: 110 })
    await app.settle()
    assert.equal(page.data.datePickerPicking, true, 'neither stale callback nor stale native event ends the new pick')
    assert.equal(page.data.datePickerDraft, '2025-12-30', 'a stale change cannot overwrite the new pick draft')
    assert.equal(page.data.datePickerPhase, 'open')

    await app.dispatch(page, 'onDatePickerChange', { timeStamp: 210, detail: { value: [125, 0, 0] } })
    await app.dispatch(page, 'onDatePickerPickEnd', { timeStamp: 220 })
    await app.settle()
    assert.equal(page.data.datePickerPicking, false)
    await app.dispatch(page, 'onDatePickerConfirm')
    await app.settle()
    assert.equal(page.data.startDate, '2025-01-01')
    await app.advance(200)
  })

  await t.test('cancel and reopen invalidate pending end work', async (t) => {
    const app = setup(t)
    const { page } = await openEditor(app, period, { startDate: '2025-12-30' })
    await app.dispatch(page, 'openStartDatePicker', { timeStamp: 50 })
    await app.settle()
    await app.dispatch(page, 'onDatePickerPickStart', { timeStamp: 100 })
    await app.dispatch(page, 'onDatePickerPickEnd', { timeStamp: 110 })
    await app.dispatch(page, 'onDatePickerClose')
    assert.equal(page.data.datePickerPicking, false)

    await app.dispatch(page, 'openStartDatePicker', { timeStamp: 150 })
    await app.dispatch(page, 'onDatePickerPickStart', { timeStamp: 200 })
    await app.settle()
    assert.equal(page.data.datePickerPhase, 'open')
    assert.equal(page.data.datePickerPicking, true, 'the cancelled pick cannot settle the reopened panel')
    await app.dispatch(page, 'onDatePickerClose')
    assert.equal(page.data.datePickerPicking, false)
    await app.advance(200)
    assert.equal(page.data.datePickerMounted, false)
  })
})

test('R2 date panel: retained picks and the confirm render barrier reject stale submission orders', async (t) => {
  await t.test('settle then confirm then a late final change submits the rendered final draft', async (t) => {
    const app = setup(t)
    const { page } = await openEditor(app, period, { startDate: '2025-12-30' })
    await app.dispatch(page, 'openStartDatePicker', { timeStamp: 50 })
    await app.settle()
    await app.dispatch(page, 'onDatePickerPickStart', { timeStamp: 100 })
    await app.dispatch(page, 'onDatePickerPickEnd', { timeStamp: 110 })
    await app.settle()
    assert.equal(page.data.datePickerPicking, false)

    await app.dispatch(page, 'onDatePickerConfirm', { timeStamp: 115 })
    assert.equal(page.data.datePickerPicking, true, 'confirm disables itself before its render barrier')
    assert.equal(page.data.datePickerPhase, 'open')
    await app.dispatch(page, 'onDatePickerChange', { timeStamp: 120, detail: { value: [126, 11, 30] } })
    await app.settle()

    assert.equal(page.data.startDate, '2026-09-20', 'the change before the confirm barrier is the submitted draft')
    assert.equal(page.data.datePickerPhase, 'leaving')
    await app.dispatch(page, 'onDatePickerChange', { timeStamp: 130, detail: { value: [125, 0, 0] } })
    assert.equal(page.data.startDate, '2026-09-20')
    assert.equal(page.data.datePickerDraft, '2026-09-20', 'a change after confirm starts leaving cannot rewrite the panel')
    await app.advance(200)
  })

  await t.test('settle then a late change relocks before a same-turn confirm', async (t) => {
    const app = setup(t)
    const { page } = await openEditor(app, period, { startDate: '2025-12-30' })
    await app.dispatch(page, 'openStartDatePicker', { timeStamp: 50 })
    await app.settle()
    await app.dispatch(page, 'onDatePickerPickStart', { timeStamp: 100 })
    await app.dispatch(page, 'onDatePickerPickEnd', { timeStamp: 110 })
    await app.settle()

    await app.dispatch(page, 'onDatePickerChange', { timeStamp: 120, detail: { value: [126, 11, 30] } })
    assert.equal(page.data.datePickerPicking, true, 'a late change on the retained pick relocks confirmation')
    await app.dispatch(page, 'onDatePickerConfirm', { timeStamp: 130 })
    assert.equal(page.data.startDate, '2025-12-30')
    assert.equal(page.data.datePickerPhase, 'open', 'confirm early-returns while the late draft is rendering')
    await app.settle()
    assert.equal(page.data.datePickerPicking, false)
    await app.dispatch(page, 'onDatePickerConfirm', { timeStamp: 140 })
    await app.settle()
    assert.equal(page.data.startDate, '2026-09-20')
    assert.equal(page.data.datePickerPhase, 'leaving')
    await app.advance(200)
  })

  await t.test('a no-change confirmation uses one render barrier and ignores repeated taps', async (t) => {
    const app = setup(t)
    const { page } = await openEditor(app, period, { startDate: '2025-12-30' })
    await app.dispatch(page, 'openStartDatePicker', { timeStamp: 50 })
    await app.settle()
    await app.dispatch(page, 'onDatePickerPickStart', { timeStamp: 100 })
    await app.dispatch(page, 'onDatePickerPickEnd', { timeStamp: 110 })
    await app.settle()
    assert.equal(page.data.datePickerPicking, false)

    await app.dispatch(page, 'onDatePickerConfirm', { timeStamp: 115 })
    await app.dispatch(page, 'onDatePickerConfirm', { timeStamp: 116 })
    assert.equal(page.data.startDate, '2025-12-30')
    assert.equal(page.data.datePickerPhase, 'open')
    assert.equal(page.data.datePickerPicking, true)
    await app.settle()
    assert.equal(page.data.startDate, '2025-12-30')
    assert.equal(page.data.datePickerPhase, 'leaving')
    await app.advance(200)
    assert.equal(page.data.datePickerMounted, false)
  })

  await t.test('an old confirm barrier and old change cannot finish or overwrite a newer pick', async (t) => {
    const app = setup(t)
    const { page } = await openEditor(app, period, { startDate: '2025-12-30' })
    await app.dispatch(page, 'openStartDatePicker', { timeStamp: 50 })
    await app.settle()
    await app.dispatch(page, 'onDatePickerPickStart', { timeStamp: 100 })
    await app.dispatch(page, 'onDatePickerPickEnd', { timeStamp: 110 })
    await app.settle()
    await app.dispatch(page, 'onDatePickerConfirm', { timeStamp: 115 })

    await app.dispatch(page, 'onDatePickerPickStart', { timeStamp: 200 })
    await app.dispatch(page, 'onDatePickerChange', { timeStamp: 150, detail: { value: [125, 0, 0] } })
    await app.dispatch(page, 'onDatePickerPickEnd', { timeStamp: 110 })
    await app.settle()
    assert.equal(page.data.datePickerPhase, 'open', 'the old confirm barrier cannot close the new gesture')
    assert.equal(page.data.datePickerPicking, true)
    assert.equal(page.data.datePickerDraft, '2025-12-30')

    await app.dispatch(page, 'onDatePickerChange', { timeStamp: 210, detail: { value: [125, 0, 0] } })
    await app.dispatch(page, 'onDatePickerPickEnd', { timeStamp: 220 })
    await app.settle()
    assert.equal(page.data.datePickerPicking, false)
    await app.dispatch(page, 'onDatePickerConfirm', { timeStamp: 230 })
    await app.settle()
    assert.equal(page.data.startDate, '2025-01-01')
    assert.equal(page.data.datePickerPhase, 'leaving')
    await app.advance(200)
  })

  await t.test('cancel and reopen reject old changes before and after the new panel opens', async (t) => {
    const app = setup(t)
    const { page } = await openEditor(app, period, { startDate: '2025-12-30' })
    await app.dispatch(page, 'openStartDatePicker', { timeStamp: 50 })
    await app.settle()
    await app.dispatch(page, 'onDatePickerPickStart', { timeStamp: 100 })
    await app.dispatch(page, 'onDatePickerPickEnd', { timeStamp: 110 })
    await app.dispatch(page, 'onDatePickerClose', { timeStamp: 115 })
    await app.dispatch(page, 'onDatePickerChange', { timeStamp: 120, detail: { value: [125, 0, 0] } })
    assert.equal(page.data.datePickerDraft, '2025-12-30', 'a cancelled panel has no active pick to write')

    await app.dispatch(page, 'openStartDatePicker', { timeStamp: 200 })
    await app.dispatch(page, 'onDatePickerChange', { timeStamp: 120, detail: { value: [125, 0, 0] } })
    await app.settle()
    assert.equal(page.data.datePickerPhase, 'open')
    assert.equal(page.data.datePickerPicking, false)
    assert.equal(page.data.datePickerDraft, '2025-12-30', 'the reopened generation rejects the old change by its openedAt boundary')

    await app.dispatch(page, 'onDatePickerChange', { timeStamp: 210, detail: { value: [125, 0, 0] } })
    await app.dispatch(page, 'onDatePickerConfirm', { timeStamp: 220 })
    await app.settle()
    assert.equal(page.data.startDate, '2025-01-01')
    assert.equal(page.data.datePickerPhase, 'leaving')
    await app.advance(200)
  })
})

test('date wheel cancels without keyboard dismissal, note persistence, or writing a date', async (t) => {
  await t.test('memory', async (t) => {
    const spec = records[1]
    const app = setup(t)
    const { page } = await openEditor(app, spec, { [spec.dateField]: '2024-02-29' })
    let dismissals = 0
    app.wx.hideKeyboard = () => { dismissals += 1 }
    await app.dispatch(page, 'increaseCount')
    await app.dispatch(page, 'increaseCount')
    await app.dispatch(page, 'openMemoryDatePicker')
    assert.equal(dismissals, 0)
    assert.equal(page.data.pageObscured, true)
    await app.dispatch(page, 'onDatePickerChange', value([0, 0, 0]))
    await app.dispatch(page, 'onDatePickerClose')
    await app.advance(200)
    assert.equal(app.rendered(page).count, 3)
    assert.equal(page.data[spec.dateField], '2024-02-29')
    await app.dispatch(page, 'openMemoryDatePicker')
    assert.equal(dismissals, 0)
    await app.dispatch(page, 'onDatePickerMask')
    await app.advance(200)
    app.hide()
    assert.equal(JSON.parse(app.storage[draftKey(spec)]).count, 3)
    assert.equal(JSON.parse(app.storage[draftKey(spec)]).note, undefined)
    assert.deepEqual(writes(app), [])
  })

  await t.test('period', async (t) => {
    const app = setup(t)
    const { page } = await openEditor(app, period, { startDate: '2024-02-29' })
    let dismissals = 0
    app.wx.hideKeyboard = () => { dismissals += 1 }
    await app.dispatch(page, 'selectFlow', dataset({ value: 'heavy' }))
    await app.dispatch(page, 'openEndDatePicker')
    assert.equal(dismissals, 0)
    assert.equal(page.data.pageObscured, true)
    await app.dispatch(page, 'onDatePickerChange', value([0, 0, 0]))
    await app.dispatch(page, 'onDatePickerClose')
    await app.advance(200)
    assert.equal(app.rendered(page).flow, 'heavy')
    assert.equal(page.data.startDate, '2024-02-29')
    assert.equal(page.data.endDate, '')
    await app.dispatch(page, 'openEndDatePicker')
    await app.dispatch(page, 'onDatePickerMask')
    await app.advance(200)
    app.hide()
    assert.equal(JSON.parse(app.storage[draftKey(period)]).flow, 'heavy')
    assert.equal(JSON.parse(app.storage[draftKey(period)]).note, undefined)
    assert.deepEqual(writes(app), [])
  })
})

test('date wheel shields save through exit and restores one explicit save after unmount', async (t) => {
  for (const spec of records) {
    await t.test(spec.kind, async (t) => {
      const app = setup(t)
      const { page } = await openEditor(app, spec)
      const edited = spec.kind === 'period' ? { flow: 'heavy' } : {}
      const saved = { _id: 'record', ...spec.payload, [spec.dateField]: '2026-09-19', ...edited }
      cloudRoute(app, spec, 'add').reply({ code: 0, record: saved })
      if (spec.kind === 'period') await applyEdit(app, page, spec, edited.flow)
      await app.dispatch(page, spec === period ? 'openStartDatePicker' : 'openMemoryDatePicker')
      await app.dispatch(page, 'save')
      await app.settle()
      assert.deepEqual(writes(app), [])
      await app.dispatch(page, 'onDatePickerChange', value([126, 8, 18]))
      await app.dispatch(page, 'onDatePickerConfirm')
      await app.settle()
      assert.equal(page.data[spec.dateField], '2026-09-19')
      assert.equal(page.data.datePickerPhase, 'leaving')
      await app.dispatch(page, 'save')
      assert.deepEqual(writes(app), [])
      await app.advance(200)
      await app.dispatch(page, 'save')
      assert.deepEqual(writes(app).map(call => call.data), [{ ...spec.payload, [spec.dateField]: '2026-09-19', ...edited }])
    })
  }
})

test('date wheel waits for the last rendered change before applying a pending confirmation', async (t) => {
  const app = setup(t, { autoCommit: false })
  const { page } = await openEditor(app, records[1], { date: '2024-01-31' })
  await app.dispatch(page, 'openMemoryDatePicker')
  await app.settle()
  app.commit(page)

  await app.dispatch(page, 'onDatePickerChange', value([124, 1, 30]))
  assert.equal(page.data.datePickerDraft, '2024-02-29')
  await app.dispatch(page, 'onDatePickerConfirm')
  await app.dispatch(page, 'onDatePickerChange', value([125, 1, 28]))
  app.commit(page)
  assert.equal(app.rendered(page).datePickerDraft, '2025-02-28')
  assert.equal(page.data.date, '2024-01-31', 'the first change cannot release a newer render queued after confirm')
  assert.equal(page.data.datePickerPhase, 'open')
  app.commit(page)
  assert.equal(page.data.date, '2025-02-28')
  assert.equal(page.data.datePickerPhase, 'leaving')
  assert.deepEqual(writes(app), [])
})

test('date wheel keeps its active field on body drag and only the header drags it away', async (t) => {
  const app = setup(t)
  const { page } = await openEditor(app, period, { startDate: '2025-12-30' })
  const drag = async handler => {
    const currentTarget = { dataset: { sheet: 'datePicker' } }
    const touch = { identifier: 1, pageX: 100, pageY: 100 }
    const moved = { ...touch, pageY: 260 }
    app.dispatch(page, handler, { currentTarget, touches: [touch] })
    await app.advance(50)
    app.dispatch(page, 'sheetDrag.touchMove', { currentTarget, touches: [moved] })
    app.dispatch(page, 'sheetDrag.touchEnd', { currentTarget, changedTouches: [moved] })
  }
  await app.dispatch(page, 'openEndDatePicker')
  await app.settle()
  await app.dispatch(page, 'onDatePickerPickStart')
  await drag('sheetDrag.bodyStart')
  assert.equal(page.data.datePickerPhase, 'open')
  await app.dispatch(page, 'onDatePickerChange', value([0, 0, 1]))
  await app.dispatch(page, 'openStartDatePicker')
  assert.equal(page.data.datePickerName, '结束日期')
  assert.equal(page.data.datePickerPicking, true)
  assert.equal(page.data.datePickerDraft, '2025-12-31')
  await drag('sheetDrag.touchStart')
  assert.equal(page.data.datePickerPhase, 'leaving')
  await app.dispatch(page, 'onDatePickerPickEnd')
  await app.advance(200)
  await app.dispatch(page, 'openEndDatePicker')
  await app.settle()
  assert.equal(page.data.datePickerDraft, '2025-12-30')
  assert.equal(page.data.endDate, '')
  assert.deepEqual(writes(app), [])
})

test('date wheel rejects old gestures after system back reopens an empty end date', async (t) => {
  const app = setup(t)
  const { page } = await openEditor(app, period, { startDate: '2025-12-30' })
  await app.dispatch(page, 'openStartDatePicker', { timeStamp: 10 })
  await app.settle()
  await app.dispatch(page, 'onDatePickerChange', { timeStamp: 20, ...value([0, 0, 0]) })
  assert.equal(page.data.datePickerDraft, '1900-01-01')
  await app.dispatch(page, 'onSheetSystemBack')
  await app.dispatch(page, 'openEndDatePicker', { timeStamp: 100 })
  await app.settle()
  assert.equal(page.data.datePickerDraft, '2025-12-30')
  assert.equal(page.data.sheetExitGuard, true)

  await app.dispatch(page, 'onDatePickerPickStart', { timeStamp: 30 })
  await app.dispatch(page, 'onDatePickerChange', { timeStamp: 40, ...value([0, 0, 1]) })
  await app.dispatch(page, 'onDatePickerPickEnd', { timeStamp: 50 })
  await app.settle()
  assert.equal(page.data.datePickerDraft, '2025-12-30')
  assert.equal(page.data.datePickerPicking, false)
  await app.dispatch(page, 'onSheetSystemBack')
  await app.advance(200)
  assert.equal(page.data.endDate, '')
  assert.equal(page.data.startDate, '2025-12-30')
  assert.equal(page.data.datePickerDraft, '')
  assert.equal(page.data.pageObscured, false)
  assert.equal(app.currentPage, page)
  assert.deepEqual(writes(app), [])
})

test('date wheel ignores a delayed confirm from a closed panel or a moving wheel', async (t) => {
  const app = setup(t)
  const { page } = await openEditor(app, period, { startDate: '2025-12-31' })
  await app.dispatch(page, 'openStartDatePicker', { timeStamp: 10 })
  await app.settle()
  await app.dispatch(page, 'onDatePickerClose')
  await app.dispatch(page, 'openEndDatePicker', { timeStamp: 100 })
  await app.dispatch(page, 'onDatePickerConfirm', { timeStamp: 20 })
  await app.settle()
  assert.equal(page.data.endDate, '')
  assert.equal(page.data.datePickerPhase, 'open')

  await app.dispatch(page, 'onDatePickerPickStart', { timeStamp: 120 })
  await app.dispatch(page, 'onDatePickerChange', { timeStamp: 130, ...value([1, 0, 0]) })
  await app.dispatch(page, 'onDatePickerPickEnd', { timeStamp: 150 })
  await app.settle()
  assert.equal(page.data.datePickerDraft, '2026-09-20')
  await app.dispatch(page, 'onDatePickerConfirm', { timeStamp: 140 })
  await app.settle()
  assert.equal(page.data.endDate, '')
  assert.equal(page.data.datePickerPhase, 'open')
  await app.dispatch(page, 'onDatePickerConfirm', { timeStamp: 160 })
  await app.settle()
  assert.equal(page.data.endDate, '2026-09-20')
  assert.deepEqual(writes(app), [])
})

test('R2 date panel: period end and memory date reuse one shared panel with existing lower bounds', async (t) => {
  await t.test('period end starts at its start-date lower bound', async (t) => {
    const app = setup(t)
    const { page } = await openEditor(app, period, { startDate: '2025-12-30' })
    sharedTemplateData(period, 'sharedDateField', 'tapHandler', 'openEndDatePicker', page.data)
    sharedTemplateData(period, 'sharedBottomSheet', 'bodyTemplate', 'datePickerSheetBody', page.data)

    await app.dispatch(page, 'openEndDatePicker')
    await app.settle()
    assert.equal(page.data.datePickerTitle, '结束日期')
    assert.equal(page.data.datePickerDraft, '2025-12-30')
    assert.equal(page.data.datePickerYears[0].label, '2025年')
    assert.equal(page.data.datePickerYears.at(-1).label, '2026年')
    assert.equal(page.data.datePickerMonths[0].label, '12月')
    assert.equal(page.data.datePickerDays[0].label, '30⁠日')
    assert.equal(page.data.datePickerYearAria, '年份，2025年')
    assert.equal(page.data.datePickerMonthAria, '月份，12月')
    assert.equal(page.data.datePickerDayAria, '日，30⁠日')
    assert.equal(page.data.datePickerConfirmAria, '确定，2025年12月30⁠日')

    await app.dispatch(page, 'onDatePickerChange', { detail: { value: [0, 0, 1] } })
    await app.dispatch(page, 'onDatePickerConfirm')
    await app.settle()
    assert.equal(page.data.endDate, '2025-12-31')
    assert.equal(page.data.startDate, '2025-12-30')
  })

  await t.test('memory date uses the default native lower bound and today ceiling', async (t) => {
    const app = setup(t)
    const memory = records[1]
    const { page } = await openEditor(app, memory, { date: '2025-12-31' })
    sharedTemplateData(memory, 'sharedDateField', 'tapHandler', 'openMemoryDatePicker', page.data)
    sharedTemplateData(memory, 'sharedBottomSheet', 'bodyTemplate', 'datePickerSheetBody', page.data)

    await app.dispatch(page, 'openMemoryDatePicker')
    await app.settle()
    assert.equal(page.data.datePickerTitle, '日期')
    assert.equal(page.data.datePickerYears[0].label, '1900年')
    assert.equal(page.data.datePickerYears.at(-1).label, '2026年')
    assert.equal(page.data.datePickerDraft, '2025-12-31')
    assert.equal(page.data.datePickerConfirmAria, '确定，2025年12月31⁠日')
    await app.dispatch(page, 'onDatePickerChange', { detail: { value: [125, 0, 0] } })
    await app.dispatch(page, 'onDatePickerConfirm')
    await app.settle()
    assert.equal(page.data.date, '2025-01-01')
  })
})

test('R2 date panel: mask, close, drag and system back cancel; touchcancel only resets', async (t) => {
  const app = setup(t)
  const { page } = await openEditor(app, period, { startDate: '2025-12-30' })
  const closes = [
    { name: 'mask', handler: 'onDatePickerMask' },
    { name: 'close button', handler: 'onDatePickerClose' },
    { name: 'drag' },
    { name: 'system back', handler: 'onSheetSystemBack' }
  ]
  for (const close of closes) {
    await app.dispatch(page, 'openStartDatePicker')
    await app.settle()
    await app.dispatch(page, 'onDatePickerChange', { detail: { value: [125, 0, 0] } })
    assert.equal(page.data.datePickerDraft, '2025-01-01')
    if (close.name === 'drag') {
      const currentTarget = { dataset: { sheet: 'datePicker' } }
      const touch = { identifier: 1, pageX: 100, pageY: 100 }
      app.dispatch(page, 'sheetDrag.touchStart', { currentTarget, touches: [touch] })
      app.dispatch(page, 'sheetDrag.touchMove', { currentTarget, touches: [{ ...touch, pageY: 200 }] })
      await app.advance(60)
      app.dispatch(page, 'sheetDrag.touchEnd', { currentTarget, changedTouches: [{ ...touch, pageY: 200 }] })
    } else {
      await app.dispatch(page, close.handler)
    }
    assert.equal(page.data.datePickerPhase, 'leaving', `${close.name} uses the shared exit`)
    assert.equal(page.data.startDate, '2025-12-30', `${close.name} discards the draft`)
    await app.advance(200)
    assert.equal(page.data.datePickerMounted, false)
    assert.equal(page.data.pageObscured, false)
  }

  await app.dispatch(page, 'openStartDatePicker')
  await app.settle()
  await app.dispatch(page, 'onDatePickerChange', { detail: { value: [125, 0, 0] } })
  const currentTarget = { dataset: { sheet: 'datePicker' } }
  const touch = { identifier: 1, pageX: 100, pageY: 100 }
  const dragToken = page.data.datePickerDragClear.token
  app.dispatch(page, 'sheetDrag.touchStart', { currentTarget, touches: [touch] })
  app.dispatch(page, 'sheetDrag.touchMove', { currentTarget, touches: [{ ...touch, pageY: 180 }] })
  app.dispatch(page, 'sheetDrag.touchCancel', { currentTarget, changedTouches: [{ ...touch, pageY: 180 }] })
  assert.equal(page.data.datePickerPhase, 'open')
  assert.deepEqual(page.data.datePickerDragClear, { token: dragToken + 1, action: 'reset', sheet: 'datePicker' })
  assert.equal(page.data.startDate, '2025-12-30')
  await app.advance(16)
  assert.equal(app.viewStyle(page, '.sheet-slide-datePicker').transform, '')
  await app.dispatch(page, 'onDatePickerMask')
  await app.advance(200)
})

test('date fields read the same current and cross-year display dates, then append their errors', async (t) => {
  await t.test('period start and selected end dates', async (t) => {
    const app = setup(t)
    const { page } = await openEditor(app, period, { id: 'p-date', startDate: '2025-12-30', endDate: '2026-01-02' })
    assert.equal(page.data.startDateLabel, '2025年12月30⁠日')
    assert.equal(page.data.endDateLabel, '1月2⁠日')
    assert.equal(datePickerName(period, 'openStartDatePicker', page.data), `开始日期，${page.data.startDateLabel}，点按修改`)
    assert.equal(datePickerName(period, 'openEndDatePicker', page.data), `结束日期，${page.data.endDateLabel}，点按修改`)

    page.onStartChange(value('2026-09-25'))
    assert.equal(page.data.endDate, '2026-01-02')
    page.onEndChange(value('2026-09-26'))
    await app.dispatch(page, 'save')
    assert.deepEqual(page.data.fieldErrors, { startDate: '开始日期不能晚于今天', endDate: '结束日期不能晚于今天' })
    assert.equal(page.data.endDateLabel, '9月26⁠日')
    assert.equal(page.data.startDateLabel, '9月25⁠日')
    assert.equal(datePickerName(period, 'openStartDatePicker', page.data), `开始日期，${page.data.startDateLabel}，点按修改，${page.data.fieldErrors.startDate}`)
    assert.equal(datePickerName(period, 'openEndDatePicker', page.data), `结束日期，${page.data.endDateLabel}，点按修改，${page.data.fieldErrors.endDate}`)
  })

  await t.test('empty period end date', async (t) => {
    const app = setup(t)
    const { page } = await openEditor(app, period, { startDate: '2026-09-10' })
    assert.equal(page.data.endDateLabel, '')
    assert.equal(datePickerName(period, 'openEndDatePicker', page.data), '结束日期，还没选，点按选择')
    await app.dispatch(page, 'save')
    assert.equal(datePickerName(period, 'openEndDatePicker', page.data), `结束日期，还没选，点按选择，${page.data.fieldErrors.endDate}`)
  })

  await t.test('memory date', async (t) => {
    const app = setup(t)
    const { page } = await openEditor(app, records[1], { date: '2025-12-31' })
    assert.equal(page.data.dateLabel, '2025年12月31⁠日')
    assert.equal(datePickerName(records[1], 'openMemoryDatePicker', page.data), `日期，${page.data.dateLabel}，点按修改`)
    page.onDateChange(value('2026-09-21'))
    await app.dispatch(page, 'save')
    assert.equal(page.data.dateLabel, '9月21⁠日')
    assert.equal(datePickerName(records[1], 'openMemoryDatePicker', page.data), `日期，${page.data.dateLabel}，点按修改，${page.data.fieldErrors.date}`)
  })
})

test('memory journal date field opens the bounded date panel and saves the edited day without note', async (t) => {
  const app = setup(t)
  const memory = records[1]
  const { page } = await openEditor(app, memory, { date: '2026-09-20' })
  assert.equal(page.data.dateJournalLabel, '9月20⁠日 星期日')
  const field = sharedTemplateData(memory, 'sharedDateField', 'tapHandler', 'openMemoryDatePicker', page.data)
  assert.equal(field.journal, true)
  assert.equal(field.displayValue, '9月20⁠日 星期日')
  assert.equal(field.maxDate, '2026-09-20')

  await app.dispatch(page, 'openMemoryDatePicker')
  await app.settle()
  assert.equal(page.data.datePickerTitle, '日期')
  assert.equal(page.data.datePickerDraft, '2026-09-20')
  const previousDay = [...page.data.datePickerValue]
  previousDay[2] -= 1
  await app.dispatch(page, 'onDatePickerChange', { detail: { value: previousDay } })
  await app.dispatch(page, 'onDatePickerConfirm')
  await app.settle()
  assert.equal(page.data.date, '2026-09-19')
  assert.equal(page.data.dateJournalLabel, '9月19⁠日 星期六')
  await app.advance(200)
  assert.equal(page.data.datePickerMounted, false)

  const saved = { _id: 'journal-saved', date: '2026-09-19' }
  cloudRoute(app, memory, 'add').reply({ code: 0, record: saved })
  await app.dispatch(page, 'save')
  assert.deepEqual(writes(app).at(-1).data, { date: '2026-09-19' })
  await app.flush()
  assert.equal(app.wx.toasts.at(-1).title, '已记录')
})

test('memory journal letter keeps mounted focus only while its date panel exists', async (t) => {
  const app = setup(t)
  const memory = records[1]
  const { page } = await openEditor(app, memory)
  const picker = wxmlOpeningTags(readSource(path.join(__dirname, '../pages/memory/edit/edit.wxml'), 'utf8'))
    .find(tag => tag.classes.includes('form-picker') && tag.attrs.bindtap === '{{tapHandler}}')
  assert.ok(picker, 'the shared journal date field exposes its state classes')
  const field = () => sharedTemplateData(memory, 'sharedDateField', 'tapHandler', 'openMemoryDatePicker', page.data)
  const classes = () => renderWxmlClasses(picker.attrs.class, field())

  assert.equal(field().focused, false)
  assert.equal(classes().includes('form-control-focused'), false)
  await app.dispatch(page, 'openMemoryDatePicker')
  await app.settle()
  assert.equal(page.data.datePickerMounted, true)
  assert.equal(field().focused, true)
  assert.equal(classes().includes('form-control-focused'), true)

  await app.dispatch(page, 'onDatePickerClose')
  assert.equal(page.data.datePickerPhase, 'leaving')
  assert.equal(field().focused, true, 'the mounted exit keeps its focus feedback')
  await app.advance(200)
  assert.equal(page.data.datePickerMounted, false)
  assert.equal(field().focused, false)
  assert.equal(classes().includes('form-control-focused'), false)
})

test('period: completion intent keeps route status and end date while restoring the remaining draft fields', async (t) => {
  const app = setup(t, { storage: { 'recordDraft:periods:p2': JSON.stringify({
    startDate: '2026-09-10', endDate: '', status: 'ongoing', note: '草稿备注', flow: 'heavy', symptoms: ['cramps']
  }) } })
  const { page } = await openEditor(app, period, {
    id: 'p2', startDate: '2026-09-10', endDate: '2026-09-20', status: 'known-end',
    note: '原备注', flow: 'light', symptoms: 'tired', intent: 'complete'
  })
  assert.equal(page.data.status, 'known-end')
  assert.equal(page.data.endDate, '2026-09-20')
  assert.equal(page.data.startDate, '2026-09-10')
  assert.equal(page.data.note, undefined)
  assert.equal(page.data.flow, 'heavy')
  assert.deepEqual(page.data.symptoms, ['cramps'])
  assert.equal(page.data.draftRestored, true)
})

test('period: status option screen-reader names include each option consequence', async (t) => {
  const app = setup(t)
  const { page } = await openEditor(app, period)
  const template = readSource(path.join(__dirname, '../pages/period/edit/edit.wxml'), 'utf8')
  const option = wxmlOpeningTags(template).find(tag => tag.attrs.bindtap === '{{tapHandler}}' && tag.attrs['aria-checked'] === '{{checked}}')
  assert.ok(option)
  assert.deepEqual(page.data.statusOptions.map(item => {
    const mapped = sharedTemplateData(period, 'sharedChoiceChip', 'tapHandler', 'selectStatus', { ...page.data, item })
    assert.equal(mapped.role, 'radio')
    return renderWxmlAttribute(option.attrs['aria-label'], mapped)
  }), [
    '经期状态 进行中，进行中可稍后补结束日期',
    '经期状态 结束日期不详，结束日不清楚，日历只标开始那天',
    '经期状态 已结束，选好结束日期，这次经期才有确定的天数'
  ])
})

test('period: end-date grid is inert while collapsed and preserves validation scroll and save when expanded', async (t) => {
  const app = setup(t)
  const { page } = await openEditor(app, period)
  const region = wxmlOpeningTags(readSource(path.join(__dirname, '../pages/period/edit/edit.wxml'), 'utf8'))
    .find(tag => tag.attrs.id === 'field-endDate')
  assert.ok(region, 'the end-date region keeps its public validation anchor')
  assert.ok(region.attrs['aria-hidden'], 'the region exposes its collapsed state to screen readers')
  const renderedRegion = () => ({
    hidden: renderWxmlAttribute(region.attrs['aria-hidden'], page.data),
    classes: renderWxmlClasses(region.attrs.class, page.data),
    pickerSaving: sharedTemplateData(period, 'sharedDateField', 'tapHandler', 'openEndDatePicker', page.data).saving
  })

  assert.equal(page.data.status, 'ongoing')
  assert.equal(renderedRegion().hidden, 'true')
  assert.equal(renderedRegion().classes.includes('end-date-expanded'), false)
  assert.equal(renderedRegion().pickerSaving, true)
  await app.dispatch(page, 'openEndDatePicker')
  assert.equal(page.data.datePickerMounted, false, 'a collapsed picker cannot open even through a direct event')

  await app.dispatch(page, 'selectStatus', dataset({ value: 'known-end' }))
  assert.equal(renderedRegion().hidden, 'false')
  assert.ok(renderedRegion().classes.includes('end-date-expanded'))
  assert.equal(renderedRegion().pickerSaving, false)
  await app.dispatch(page, 'openEndDatePicker')
  await app.settle()
  assert.equal(page.data.datePickerPhase, 'open')
  await app.dispatch(page, 'onDatePickerClose')
  await app.advance(200)

  page.onEndChange(value(''))
  await app.dispatch(page, 'save')
  assert.deepEqual(page.data.fieldErrors, { endDate: '请选择结束日期；还没结束可以选「进行中」' })
  assert.equal(app.platformCalls.pageScrollTo.at(-1).selector, '#field-endDate')
  assert.deepEqual(writes(app), [])

  await app.dispatch(page, 'selectStatus', dataset({ value: 'ongoing' }))
  assert.deepEqual(page.data.fieldErrors, {})
  assert.equal(renderedRegion().hidden, 'true')
  await app.dispatch(page, 'selectStatus', dataset({ value: 'known-end' }))
  cloudRoute(app, period, 'add').reply({ code: 0, record: {
    _id: 'saved', startDate: '2026-09-20', endDate: '2026-09-20', status: 'known-end',
    note: '', duration: 1, flow: '', symptoms: []
  } })
  await app.dispatch(page, 'save')
  assert.deepEqual(writes(app).map(call => [call.action, call.data.status, call.data.endDate, call.data.duration]), [
    ['add', 'known-end', '2026-09-20', 1]
  ])
})

test('period: status hints change without inventing a backfill end; history drives the length warning', async (t) => {
  const app = setup(t)
  cloudRoute(app, period, 'list').reply({ code: 0, data: [
    { _id: 'old1', startDate: '2026-05-01', endDate: '2026-05-03' },
    { _id: 'old2', startDate: '2026-06-01', endDate: '2026-06-03' }
  ] })
  const { page } = await openEditor(app, period, { startDate: '2026-09-10' })
  assert.equal(page.data.status, 'known-end')
  assert.equal(page.data.endDate, '')
  assert.equal(page.data.periodDayCountText, '')
  assert.equal(page.data.statusHint, '选好结束日期，这次经期才有确定的天数')
  await changeEditorDate(app, page, 'onStartChange', '2026-09-11')
  assert.equal(page.data.endDate, '')
  await app.dispatch(page, 'save')
  assert.deepEqual(page.data.fieldErrors, { endDate: '请选择结束日期；还没结束可以选「进行中」' })
  await changeEditorDate(app, page, 'onEndChange', '2026-09-14')
  assert.equal(page.data.periodDayCountText, '共 4 天')
  assert.equal(page.data.periodLengthHint, '比你通常的 3 天长，确认一下结束日？')
  for (const [status, hint] of [['unknown-end', '结束日不清楚，日历只标开始那天'], ['ongoing', '进行中可稍后补结束日期']]) {
    await app.dispatch(page, 'selectStatus', dataset({ value: status }))
    assert.equal(page.data.statusHint, hint)
    assert.equal(page.data.periodDayCountText, '')
  }
  assert.deepEqual(writes(app), [])
})

test('period: errors stay beside their own dates, hide with the field and retain the whole draft', async (t) => {
  const fields = { startDate: '2026-09-25', endDate: '2026-09-27', status: 'known-end', flow: 'heavy', symptoms: ['cramps'] }
  const app = setup(t, { storage: { 'recordDraft:periods:p1': JSON.stringify({ ...fields, note: '旧草稿备注' }) } })
  const { page } = await openEditor(app, period, { id: 'p1', ...period.fields })
  await app.dispatch(page, 'toggleSymptom', dataset({ value: 'tired' }))
  await app.dispatch(page, 'save')
  await app.settle()
  assert.deepEqual(page.data.fieldErrors, { startDate: '开始日期不能晚于今天', endDate: '结束日期不能晚于今天' })
  assert.equal(app.platformCalls.pageScrollTo[0].selector, '#field-startDate')
  assert.deepEqual(form(page, period), { ...fields, symptoms: ['cramps', 'tired'] })
  assert.equal(page.data.note, undefined)
  assert.equal(page.data.draftRestored, true)
  assert.equal(app.wx.toasts.length, 0, 'the alert row replaces the restore toast')
  app.hide()
  app.show()
  assert.deepEqual(JSON.parse(app.storage['recordDraft:periods:p1']), { ...fields, symptoms: ['cramps', 'tired'] })
  await changeEditorDate(app, page, 'onStartChange', '2026-09-15')
  assert.deepEqual(page.data.fieldErrors, { endDate: '结束日期不能晚于今天' })
  await app.dispatch(page, 'selectStatus', dataset({ value: 'ongoing' }))
  assert.deepEqual(page.data.fieldErrors, {})
  await app.dispatch(page, 'selectStatus', dataset({ value: 'known-end' }))
  assert.deepEqual(page.data.fieldErrors, {})
  for (const [end, message] of [['2026-09-27', '结束日期不能晚于今天'], ['', '请选择结束日期；还没结束可以选「进行中」'], ['2026-02-31', '请选择有效的结束日期'], ['2026-09-14', '结束日期不能早于开始']]) {
    page.onEndChange(value(end))
    await app.dispatch(page, 'save')
    assert.deepEqual(page.data.fieldErrors, { endDate: message })
    assert.deepEqual(writes(app), [])
  }
  cloudRoute(app, period, 'remove').reply({ code: 0 })
  await confirmDelete(app, page)
  assert.equal(writes(app).length, 1, 'validation does not prevent deleting the record')
  assert.equal(app.storage['recordDraft:periods:p1'], undefined)
})

test('period: moving the start past a confirmed end requires a correction before saving', async t => {
  const app = setup(t)
  const record = { _id: 'past', ...period.payload, startDate: '2026-09-03', endDate: '2026-09-06', duration: 4, status: 'known-end' }
  cloudRoute(app, period, 'list').reply({ code: 0, data: [record] })
  const home = app.launch(homeRoute)
  await app.flush()
  await app.dispatch(home, 'onDayTap', dataset({ date: '2026-09-05' }))
  await app.dispatch(home, 'openSelectedDay')
  await app.settle()
  await app.dispatch(home, 'onDayRecordTap', dataset({ kind: 'period', id: record._id }))
  await app.advance(200)
  const page = app.currentPage
  assert.equal(app.rendered(page).id, record._id)
  await changeEditorDate(app, page, 'onStartChange', '2026-09-08')
  assert.equal(app.rendered(page).endDate, '2026-09-06', 'changing the start is not consent to a one-day period')
  await app.dispatch(page, 'save')
  await app.settle()
  assert.deepEqual(writes(app), [])
  assert.deepEqual(app.rendered(page).fieldErrors, { endDate: '结束日期不能早于开始' })
  assert.equal(app.platformCalls.pageScrollTo.at(-1).selector, '#field-endDate')
  await changeEditorDate(app, page, 'onEndChange', '2026-09-10')
  assert.deepEqual(app.rendered(page).fieldErrors, {})
  const corrected = { ...period.payload, startDate: '2026-09-08', endDate: '2026-09-10', duration: 3, status: 'known-end' }
  const saved = { _id: record._id, ...corrected }
  cloudRoute(app, period, 'update').reply({ code: 0, record: saved })
  await app.dispatch(page, 'save')
  assert.deepEqual(writes(app).map(call => [call.action, call.id, call.data]), [['update', record._id, corrected]])
  cloudRoute(app, period, 'list').reply({ code: 0, data: [saved] })
  await app.flush()
  assert.equal(app.currentPage, home)
  assert.deepEqual(app.rendered(home).days.filter(day => day.isPeriod).map(day => day.date), ['2026-09-08', '2026-09-09', '2026-09-10'])
})

test('period: status disclosure, wheel cancel, inversion fix and confirmed save update both calendar and list while keeping dates readable', async t => {
  const app = setup(t)
  const record = { _id: 'past-1', ...period.payload, startDate: '2026-09-03', endDate: '2026-09-06', duration: 4, status: 'known-end' }
  cloudRoute(app, period, 'list').reply({ code: 0, data: [record] })
  const home = app.launch(homeRoute)
  await app.flush()
  await app.dispatch(home, 'onDayTap', dataset({ date: '2026-09-05' }))
  await app.dispatch(home, 'openSelectedDay')
  await app.settle()
  await app.dispatch(home, 'onDayRecordTap', dataset({ kind: 'period', id: record._id }))
  await app.advance(200)
  const page = app.currentPage

  const region = wxmlOpeningTags(readSource(path.join(__dirname, '../pages/period/edit/edit.wxml'), 'utf8'))
    .find(tag => tag.attrs.id === 'field-endDate')
  const endExpanded = () => ({
    hidden: renderWxmlAttribute(region.attrs['aria-hidden'], page.data),
    expanded: renderWxmlClasses(region.attrs.class, page.data).includes('end-date-expanded')
  })

  // Only known-end expands the end-date field across all three statuses.
  assert.deepEqual(endExpanded(), { hidden: 'false', expanded: true })
  for (const collapsed of ['ongoing', 'unknown-end']) {
    await app.dispatch(page, 'selectStatus', dataset({ value: collapsed }))
    assert.deepEqual(endExpanded(), { hidden: 'true', expanded: false }, `${collapsed} keeps end-date hidden`)
    await app.dispatch(page, 'openEndDatePicker')
    assert.equal(page.data.datePickerMounted, false, `${collapsed} rejects direct end-date picker taps`)
  }
  await app.dispatch(page, 'selectStatus', dataset({ value: 'known-end' }))
  assert.deepEqual(endExpanded(), { hidden: 'false', expanded: true })

  // Move start past end: endDate is preserved untouched; wheel cancel keeps the inverted date until confirmed.
  await changeEditorDate(app, page, 'onStartChange', '2026-09-08')
  assert.equal(app.rendered(page).endDate, '2026-09-06')
  await app.dispatch(page, 'openEndDatePicker')
  await app.settle()
  await app.dispatch(page, 'onDatePickerChange', value([0, 0, 2]))
  await app.dispatch(page, 'onDatePickerClose')
  await app.advance(200)
  assert.equal(app.rendered(page).endDate, '2026-09-06', 'cancelling the date wheel leaves endDate unchanged')

  // Saving while inverted points to endDate without writing.
  await app.dispatch(page, 'save')
  await app.settle()
  assert.deepEqual(writes(app), [])
  assert.deepEqual(app.rendered(page).fieldErrors, { endDate: '结束日期不能早于开始' })
  assert.equal(app.platformCalls.pageScrollTo.at(-1).selector, '#field-endDate')

  // Correct via wheel, then rapid double-tap save: single update write, dates stay visible during saving.
  await changeEditorDate(app, page, 'onEndChange', '2026-09-10')
  assert.deepEqual(app.rendered(page).fieldErrors, {})
  const corrected = { ...period.payload, startDate: '2026-09-08', endDate: '2026-09-10', duration: 3, status: 'known-end' }
  const saved = { _id: record._id, ...corrected }
  const pending = cloudRoute(app, period, 'update').defer()
  const saving = app.dispatch(page, 'save')
  await app.settle()
  await app.dispatch(page, 'save')
  assert.equal(app.rendered(page).saving, true)
  assert.equal(app.rendered(page).startDateLabel, '9月8⁠日')
  assert.equal(app.rendered(page).endDateLabel, '9月10⁠日')
  assert.equal(writes(app).length, 1, 'rapid double-tap sends only one update')
  assert.deepEqual(writes(app)[0], { action: 'update', collection: 'periods', id: record._id, data: corrected, roomCode: 'ROOM01' })

  pending.resolve({ code: 0, record: saved })
  await saving
  cloudRoute(app, period, 'list').reply({ code: 0, data: [saved] })
  await app.flush()
  assert.equal(app.currentPage, home)
  assert.deepEqual(app.rendered(home).days.filter(day => day.isPeriod).map(day => day.date), ['2026-09-08', '2026-09-09', '2026-09-10'])

  app.wx.switchTab({ url: tabRoute })
  await app.flush()
  const tab = app.currentPage
  const rows = app.rendered(tab).periodGroups.flatMap(year => year.months.flatMap(month => month.records))
  assert.deepEqual(rows.map(row => [row._id, row.status, row.ruler, row.durationText]), [
    [record._id, 'known-end', { first: 8, last: 10 }, '3 天']
  ])
  assert.match(rows[0].dateLabel, /9月8.*9月10/)
})

test('period: new start date shows its owning period inline only while covered', async (t) => {
  const app = setup(t)
  const existing = { _id: 'covered', startDate: '2026-09-01', endDate: '2026-09-05', status: 'known-end' }
  cloudRoute(app, period, 'list').reply({ code: 0, data: [existing] })
  const { page } = await openEditor(app, period, { startDate: '2026-09-03' })
  assert.equal(page.data.startDateOwnerText, '这一天已在 9月1⁠日 开始的那次经期里')

  const template = readSource(path.join(__dirname, '../pages/period/edit/edit.wxml'), 'utf8')
  const startField = template.slice(template.indexOf('id="field-startDate"'), template.indexOf('id="field-endDate"'))
  assert.match(startField, /<view wx:if="\{\{startDateOwnerText\}\}" class="form-hint start-date-owner micro-notice">[\s\S]*<text class="micro-notice-text">\{\{startDateOwnerText\}\}<\/text>/)

  await changeEditorDate(app, page, 'onStartChange', '2026-09-06')
  assert.equal(page.data.startDateOwnerText, '')
  await changeEditorDate(app, page, 'onStartChange', '2026-09-04')
  assert.equal(page.data.startDateOwnerText, '这一天已在 9月1⁠日 开始的那次经期里')

  app.wx.navigateTo({ url: editUrl(period, { id: existing._id, ...existing }) })
  await app.settle()
  assert.equal(app.currentPage.data.isEdit, true)
  assert.equal(app.currentPage.data.startDateOwnerText, '')
})

test('period: inline owner uses the existing cross-year display date', async (t) => {
  const app = setup(t)
  const existing = { _id: 'cross-year', startDate: '2025-12-28', endDate: '2026-01-03', status: 'known-end' }
  cloudRoute(app, period, 'list').reply({ code: 0, data: [existing] })
  const { page } = await openEditor(app, period, { startDate: '2026-01-02' })
  assert.equal(page.data.startDateOwnerText, '这一天已在 2025年12月28⁠日 开始的那次经期里')
})

test('period: opening the inline owner matches editing that owner and preserves the new draft', async (t) => {
  const app = setup(t)
  const existing = { _id: 'covered', startDate: '2026-09-01', endDate: '2026-09-05', status: 'known-end', createdByMe: false }
  cloudRoute(app, period, 'list').reply({ code: 0, data: [existing], roomStatus: 'paired' })
  const { page } = await openEditor(app, period, { startDate: '2026-09-03' })
  await changeEditorDate(app, page, 'onEndChange', '2026-09-04')
  await app.dispatch(page, 'selectFlow', dataset({ value: 'heavy' }))

  const template = readSource(path.join(__dirname, '../pages/period/edit/edit.wxml'), 'utf8')
  const openAction = wxmlOpeningTags(template).find(tag => tag.attrs.bindtap === 'openStartDateOwner')
  assert.ok(openAction, 'the inline owner exposes an open action')
  assert.equal(openAction.attrs['aria-role'], 'button')
  assert.equal(openAction.attrs['aria-label'], '打开那条')
  assert.equal(openAction.attrs['hover-class'], 'start-date-owner-action-hover')
  assert.match(template, /bindtap="openStartDateOwner"[^>]*>打开那条<\/text>/)

  await app.dispatch(page, 'openStartDateOwner')
  await app.settle()
  const inlineUrl = app.navigation.at(-1).url
  assert.notEqual(app.currentPage, page)
  assert.equal(app.currentPage.data.id, existing._id)
  assert.equal(app.currentPage.data.isEdit, true)
  assert.equal(app.currentPage.data.authorLabel, undefined)
  assert.deepEqual(JSON.parse(app.storage[draftKey(period)]), { roomCode: 'ROOM01',
    startDate: '2026-09-03', endDate: '2026-09-04', status: 'known-end', flow: 'heavy', symptoms: []
  })

  await app.dispatch(app.currentPage, 'goBack')
  await app.settle()
  assert.equal(app.currentPage, page)
  assert.equal(page.data.flow, 'heavy')
  const saving = app.dispatch(page, 'save')
  await app.settle()
  assert.equal(page.data.confirmationTitle, '这一天已有经期')
  await app.dispatch(page, 'onConfirmationAction', dataset({ action: 'edit' }))
  await app.advance(200)
  await saving
  await app.settle()
  assert.equal(app.navigation.at(-1).url, inlineUrl, 'inline and confirmation actions build the same destination')
  assert.equal(app.currentPage.data.id, existing._id)
})

for (const choice of [
  { action: 'edit', name: 'edit opens the real existing editor and preserves the new draft' },
  { action: 'create', name: 'create saves the new record' },
  { action: 'cancel', name: 'cancel keeps the form without creating or navigating' }
]) {
  test(`period: overlap panel ${choice.name} without duplicate submissions`, async (t) => {
    const app = setup(t)
    const existing = { _id: 'covered', startDate: '2026-09-01', endDate: '2026-09-05', status: 'known-end' }
    cloudRoute(app, period, 'list').reply({ code: 0, data: [existing] })
    cloudRoute(app, period, 'add').reply({ code: 0, record: { _id: 'new', ...period.payload, startDate: '2026-09-03', endDate: '2026-09-04', status: 'known-end', duration: 2 } })
    const { page } = await openEditor(app, period, { startDate: '2026-09-03' })
    await changeEditorDate(app, page, 'onEndChange', '2026-09-04')
    app.hide()
    app.show()
    const originalForm = form(page, period)
    const navigationCount = app.navigation.length
    const saving = app.dispatch(page, 'save')
    await app.settle()
    assert.equal(page.data.confirmationTitle, '这一天已有经期')
    assert.equal(page.data.confirmationContent, '开始日落在 9月1⁠日 开始的那次经期里；仍然新建会另存一条，这几天会被两条经期覆盖')
    assert.deepEqual(page.data.confirmationActions, [
      { id: 'edit', text: '编辑那条', kind: 'primary' },
      { id: 'create', text: '仍然新建', kind: 'secondary' },
      { id: 'cancel', text: '取消', kind: 'secondary' }
    ])
    assert.equal(page.data.confirmationHasDanger, false, 'overlap confirmation keeps primary/secondary styling')
    assert.equal(page.data.confirmationPhase, 'open')
    assert.deepEqual(app.wx.modals, [], 'overlap confirmation must not call native showModal')
    await app.dispatch(page, 'save')
    assert.equal(page.data.confirmationMounted, true)
    assert.deepEqual(writes(app), [])
    await app.dispatch(page, 'onConfirmationAction', dataset({ action: choice.action }))
    assert.equal(page.data.confirmationPhase, 'leaving')
    assert.deepEqual(writes(app), [], 'closing the panel does not itself save')
    await app.advance(200)
    await saving
    await app.settle()
    if (choice.action === 'edit') {
      assert.notEqual(app.currentPage, page)
      assert.equal(app.currentPage.data.isEdit, true)
      assert.equal(app.currentPage.data.startDate, '2026-09-01')
      assert.equal(app.currentPage.data.endDate, '2026-09-05')
      assert.deepEqual(writes(app), [])
      assert.deepEqual(JSON.parse(app.storage[draftKey(period)]), { roomCode: 'ROOM01',
        startDate: '2026-09-03', endDate: '2026-09-04', status: 'known-end', flow: '', symptoms: []
      }, 'editing the owner keeps the unfinished new-record draft')
      await app.dispatch(app.currentPage, 'goBack')
      await app.settle()
      assert.equal(app.currentPage, page)
      assert.deepEqual(form(page, period), originalForm)
      assert.equal(page.data.isEdit, false)
      assert.equal(page.data.saving, false)
      assert.deepEqual(writes(app), [])
    } else if (choice.action === 'create') {
      assert.deepEqual(writes(app).map(call => [call.action, call.id]), [['add', '']])
      assert.deepEqual(writes(app).map(call => call.data), [{ ...period.payload, startDate: '2026-09-03', endDate: '2026-09-04', status: 'known-end', duration: 2 }])
      assert.equal(app.storage[draftKey(period)], undefined)
    } else {
      assert.deepEqual(writes(app), [])
      assert.equal(app.currentPage, page)
      assert.equal(app.navigation.length, navigationCount)
      assert.deepEqual(form(page, period), originalForm)
      assert.equal(page.data.saving, false)
      assert.equal(page.data.submitted, false)
      assert.deepEqual(app.wx.toasts, [])
    }
  })
}

test('period: overlap panel mask, close, drag and system back all cancel without native confirmation', async (t) => {
  const app = setup(t)
  const existing = { _id: 'covered', startDate: '2026-09-01', endDate: '2026-09-05', status: 'known-end' }
  cloudRoute(app, period, 'list').reply({ code: 0, data: [existing] })
  const { page } = await openEditor(app, period, { startDate: '2026-09-03' })
  await changeEditorDate(app, page, 'onEndChange', '2026-09-04')
  await app.dispatch(page, 'selectFlow', dataset({ value: 'heavy' }))
  const originalForm = form(page, period)
  const navigationCount = app.navigation.length
  const closes = [
    { name: 'mask', handler: 'onConfirmationMask' },
    { name: 'close button', handler: 'onConfirmationClose' },
    { name: 'drag' },
    { name: 'system back', handler: 'onSheetSystemBack' }
  ]
  for (const close of closes) {
    const saving = app.dispatch(page, 'save')
    await app.settle()
    assert.equal(page.data.confirmationPhase, 'open', `${close.name} starts from an open panel`)
    if (close.name === 'drag') {
      const currentTarget = { dataset: { sheet: 'confirmation' } }
      const touch = { identifier: 1, pageX: 100, pageY: 100 }
      app.dispatch(page, 'sheetDrag.touchStart', { currentTarget, touches: [touch] })
      app.dispatch(page, 'sheetDrag.touchMove', { currentTarget, touches: [{ ...touch, pageY: 200 }] })
      await app.advance(60)
      app.dispatch(page, 'sheetDrag.touchEnd', { currentTarget, changedTouches: [{ ...touch, pageY: 200 }] })
      assert.deepEqual(page.data.confirmationDragClear, { token: 1, action: 'close', sheet: 'confirmation' })
    } else {
      await app.dispatch(page, close.handler)
    }
    assert.equal(page.data.confirmationPhase, 'leaving', `${close.name} uses the shared exit`)
    assert.deepEqual(writes(app), [], `${close.name} must not save while leaving`)
    await app.advance(200)
    await saving
    assert.equal(page.data.confirmationMounted, false, `${close.name} unmounts the panel`)
    assert.equal(page.data.pageObscured, false, `${close.name} restores the background`)
    assert.equal(app.currentPage, page)
    assert.equal(app.navigation.length, navigationCount)
    assert.deepEqual(form(page, period), originalForm)
    assert.equal(page.data.saving, false)
    assert.equal(page.data.submitted, false)
    assert.deepEqual(app.wx.toasts, [])
  }
  assert.deepEqual(app.wx.modals, [])
})

const overlapOwners = [
  { name: 'ongoing beats later completed', records: [
    { _id: 'live', startDate: '2026-09-10', status: 'ongoing' },
    { _id: 'done', startDate: '2026-09-18', endDate: '2026-09-20', status: 'known-end' }
  ], owner: 'live', day: 9, status: 'ongoing' },
  { name: 'latest ongoing wins', records: [
    { _id: 'old-live', startDate: '2026-09-01', status: 'ongoing' },
    { _id: 'new-live', startDate: '2026-09-15', status: 'ongoing' },
    { _id: 'done', startDate: '2026-09-18', endDate: '2026-09-20', status: 'known-end' }
  ], owner: 'new-live', day: 4, status: 'ongoing' },
  { name: 'later unknown end wins over completed', records: [
    { _id: 'done', startDate: '2026-09-10', endDate: '2026-09-20', status: 'known-end' },
    { _id: 'unknown', startDate: '2026-09-18', status: 'unknown-end' }
  ], owner: 'unknown', day: 1, status: 'unknown-end' },
  { name: 'an ongoing record outside the selected day does not override that day owner', records: [
    { _id: 'done', startDate: '2026-09-10', endDate: '2026-09-20', status: 'known-end' },
    { _id: 'live-after', startDate: '2026-09-19', status: 'ongoing' }
  ], owner: 'done', day: 9, status: 'known-end' },
  { name: 'latest completed wins', records: [
    { _id: 'first', startDate: '2026-09-10', endDate: '2026-09-20', status: 'known-end' },
    { _id: 'later', startDate: '2026-09-16', endDate: '2026-09-19', status: 'known-end' }
  ], owner: 'later', day: 3, status: 'known-end' }
]
for (const scenario of overlapOwners) {
  for (const editExisting of [true, false]) {
    test(`period overlap owner: ${scenario.name}, ${editExisting ? 'edit owner' : 'still create'}`, async (t) => {
      const app = setup(t)
      cloudRoute(app, period, 'list').reply({ code: 0, data: scenario.records })
      const { home, page } = await openEditor(app, period, { startDate: '2026-09-18', status: 'unknown-end' })
      const ownerCell = cell(home, '2026-09-18')
      assert.ok(ownerCell.ariaLabel.includes(`经期第 ${scenario.day} 天`))
      assert.equal(ownerCell.ariaLabel.includes('经期进行中'), scenario.status === 'ongoing')
      assert.equal(ownerCell.ariaLabel.includes('结束日期不详'), scenario.status === 'unknown-end')
      assert.equal(Object.hasOwn(ownerCell, 'periodDayCount'), false)
      assert.equal(Object.hasOwn(ownerCell, 'isOngoingPeriod'), false)
      assert.equal(Object.hasOwn(ownerCell, 'isUnknownEndPeriod'), false)
      const saved = { _id: 'new-overlap', ...period.payload, startDate: '2026-09-18', status: 'unknown-end' }
      cloudRoute(app, period, 'add').reply({ code: 0, record: saved })
      const saving = app.dispatch(page, 'save')
      await app.settle()
      assert.equal(page.data.confirmationTitle, '这一天已有经期')
      assert.deepEqual(page.data.confirmationActions.map(action => action.id), ['edit', 'create', 'cancel'])
      assert.deepEqual(app.wx.modals, [])
      await app.dispatch(page, 'onConfirmationAction', dataset({ action: editExisting ? 'edit' : 'create' }))
      await app.advance(200)
      await saving
      await app.settle()
      if (editExisting) {
        assert.equal(app.currentPage.data.id, scenario.owner)
        assert.equal(app.currentPage.data.status, scenario.status)
        assert.deepEqual(writes(app), [])
      } else {
        assert.deepEqual(writes(app).map(call => call.action), ['add'])
        assert.equal(writes(app)[0].data.status, 'unknown-end')
      }
    })
  }
}

test('period: merged save replaces the form, updates home once and moves drafts to the reopened identity', async (t) => {
  const app = setup(t)
  const existing = { _id: 'ongoing', ...period.payload, startDate: '2026-09-01', flow: 'normal', symptoms: ['tired'] }
  // This device has not read the existing ongoing record yet; the cloud write is the final constraint.
  const home = app.launch(homeRoute)
  await app.flush()
  app.wx.navigateTo({ url: editUrl(period) })
  await app.settle()
  const page = app.currentPage
  await app.dispatch(page, 'selectFlow', dataset({ value: 'heavy' }))
  app.hide()
  app.show()
  cloudRoute(app, period, 'add').reply({ code: 0, reopened: true, record: { ...existing, note: '旧备注' } })
  const saving = app.dispatch(page, 'save')
  await app.settle()
  assert.deepEqual(app.wx.toasts, [])
  assert.equal(app.wx.modals.at(-1).title, '已打开进行中的经期')
  assert.equal(app.wx.modals.at(-1).content, '当前同步空间已有一条进行中的经期，已为你打开它')
  assert.equal(app.wx.modals.at(-1).showCancel, false)
  app.respond('showModal', 0, { confirm: true })
  await saving
  assert.equal(app.platformCalls.vibrateShort, undefined, 'a cloud merge that reopens an existing record stays silent')
  assert.deepEqual(form(page, period), { ...period.fields, startDate: '2026-09-01', flow: 'normal', symptoms: ['tired'] })
  assert.equal(page.data.note, undefined)
  assert.equal(page.data.isEdit, true)
  assert.equal(page.data.draftRestored, false)
  assert.equal(app.storage[draftKey(period)], undefined)
  assert.equal(app.storage.recordTabSegment, 'period')
  assert.equal(cell(home, '2026-09-01').isPeriod, true)
  assert.deepEqual(Object.keys(page.data.selectedSymptoms || {}).filter(key => page.data.selectedSymptoms[key]), ['tired'])
  await app.advance(1000)
  assert.equal(app.currentPage, page, 'merge explains and stays open instead of returning')
  await app.dispatch(page, 'selectStatus', dataset({ value: 'known-end' }))
  await changeEditorDate(app, page, 'onEndChange', '2026-09-05')
  app.hide()
  app.show()
  assert.equal(app.storage[draftKey(period)], undefined)
  assert.deepEqual(JSON.parse(app.storage[draftKey(period, 'ongoing')]), { ...period.fields, startDate: '2026-09-01', endDate: '2026-09-05', status: 'known-end', flow: 'normal', symptoms: ['tired'] })
  const refresh = cloudRoute(app, period, 'list').defer()
  await app.dispatch(page, 'goBack')
  await app.settle()
  await app.dispatch(home, 'onDayTap', dataset({ date: '2026-09-01' }))
  await app.dispatch(home, 'openSelectedDay')
  await app.settle()
  assert.equal(home.data.selectedDayDetail.periods.length, 1, 'the optimistic update cannot duplicate the existing record before refresh')
  refresh.resolve({ code: 0, data: [existing] })
  cloudRoute(app, period, 'list').reply({ code: 0, data: [existing] })
  await app.flush()
  await app.dispatch(home, 'onDayRecordTap', dataset({ kind: 'period', id: home.data.selectedDayDetail.periods[0].recordId }))
  await app.flush()
  assert.equal(app.currentPage.data.draftRestored, true)
  assert.equal(app.currentPage.data.endDate, '2026-09-05')
  cloudRoute(app, period, 'update').reply({ code: 0, record: { ...existing, endDate: '2026-09-05', status: 'known-end', duration: 5 } })
  await app.dispatch(app.currentPage, 'save')
  assert.deepEqual(writes(app).map(call => [call.action, call.id]), [['add', ''], ['update', 'ongoing']])
  assert.deepEqual(app.platformCalls.vibrateShort, [{ type: 'light' }], 'only the later confirmed update adds a haptic')
  assert.equal(app.storage[draftKey(period, 'ongoing')], undefined)
  assert.equal(cell(home, '2026-09-06').isPeriod, false, 'completion updates the original band instead of adding another period')
})

test('period: merge replaces visible labels and draft baseline before the same editor saves an update', async (t) => {
  const app = setup(t)
  const { page } = await openEditor(app, period)
  const existing = { _id: 'ongoing', ...period.payload, startDate: '2026-09-01', flow: 'light', symptoms: ['tired'] }
  await app.dispatch(page, 'selectFlow', dataset({ value: 'heavy' }))
  app.hide()
  app.show()
  cloudRoute(app, period, 'add').reply({ code: 0, reopened: true, record: existing })
  app.respondNext('showModal', { confirm: true })
  await app.dispatch(page, 'save')
  assert.equal(page.data.id, 'ongoing')
  assert.equal(page.data.startDateLabel, '9月1⁠日')
  assert.equal(page.data.endDateLabel, '')
  assert.equal(page.data.flow, 'light')
  assert.equal(page.data.note, undefined)
  app.hide()
  app.show()
  assert.equal(app.storage[draftKey(period)], undefined)
  assert.equal(app.storage[draftKey(period, 'ongoing')], undefined, 'unchanged merged fields are the new baseline')
  await app.dispatch(page, 'selectFlow', dataset({ value: 'heavy' }))
  app.hide()
  app.show()
  assert.deepEqual(JSON.parse(app.storage[draftKey(period, 'ongoing')]), {
    startDate: '2026-09-01', endDate: '', status: 'ongoing', flow: 'heavy', symptoms: ['tired']
  })
  await app.dispatch(page, 'selectFlow', dataset({ value: 'light' }))
  app.hide()
  app.show()
  assert.deepEqual(JSON.parse(app.storage[draftKey(period, 'ongoing')]), {
    startDate: '2026-09-01', endDate: '', status: 'ongoing', flow: 'heavy', symptoms: ['tired']
  }, 'returning to the new baseline neither writes nor clears the earlier draft')
  await app.dispatch(page, 'selectFlow', dataset({ value: 'normal' }))
  cloudRoute(app, period, 'update').reply({ code: 0, record: { ...existing, flow: 'normal' } })
  await app.dispatch(page, 'save')
  assert.deepEqual(writes(app).map(call => [call.action, call.id]), [['add', ''], ['update', 'ongoing']])
  assert.deepEqual(writes(app)[1].data, {
    startDate: '2026-09-01', endDate: '', status: 'ongoing', duration: 0, flow: 'normal', symptoms: ['tired']
  })
  assert.equal(app.storage[draftKey(period)], undefined)
  assert.equal(app.storage[draftKey(period, 'ongoing')], undefined)
})

test('period: a late merge cannot discard edits made after opening the ongoing record separately', async t => {
  const app = setup(t)
  const { home, page } = await openEditor(app, period)
  const existing = { _id: 'ongoing', ...period.payload, startDate: '2026-09-18' }
  const pending = cloudRoute(app, period, 'add').defer()
  await app.dispatch(page, 'selectFlow', dataset({ value: 'heavy' }))
  const saving = app.dispatch(page, 'save')
  await app.settle()
  cloudRoute(app, period, 'list').reply({ code: 0, data: [existing] })
  await app.dispatch(page, 'goBack')
  await app.settle()
  await app.dispatch(home, 'quickPeriod')
  await app.settle()
  const next = app.currentPage
  assert.equal(next.data.id, 'ongoing')
  await app.dispatch(next, 'selectFlow', dataset({ value: 'light' }))
  app.hide()
  app.show()
  pending.resolve({ code: 0, reopened: true, record: existing })
  await saving
  assert.equal(app.storage[draftKey(period)], undefined)
  assert.equal(JSON.parse(app.storage[draftKey(period, 'ongoing')]).flow, 'light')
  assert.equal(app.currentPage, next)
  assert.deepEqual(app.wx.modals, [])
  assert.deepEqual(app.wx.toasts, [])
  assert.equal(writes(app).length, 1)
})

test('period: leaving during preflight keeps the draft without starting a late write', async t => {
  const app = setup(t)
  periodsUnread(app)
  const { home, page } = await openEditor(app, period)
  await app.dispatch(page, 'selectFlow', dataset({ value: 'heavy' }))
  const history = cloudRoute(app, period, 'list').defer()
  cloudRoute(app, period, 'add').reply({ code: 0, record: { _id: 'late', ...period.payload } })
  const saving = app.dispatch(page, 'save')
  await app.settle()
  assert.equal(page.data.saving, true)
  assert.deepEqual(writes(app), [])
  await app.dispatch(page, 'goBack')
  history.resolve({ code: 0, data: [] })
  await saving
  await app.settle()
  assert.equal(app.currentPage, home)
  assert.deepEqual(writes(app), [])
  assert.equal(JSON.parse(app.storage[draftKey(period)]).flow, 'heavy')
  assert.equal(app.storage.recordTabSegment, undefined)
})

for (const exit of ['invalid', 'edit existing', 'still create', 'cancel']) {
  test(`period: delayed preflight ${exit} releases saving and preserves the correct outcome guard`, async (t) => {
    const app = setup(t)
    periodsUnread(app)
    const { page } = await openEditor(app, period, exit === 'invalid' ? { startDate: '2026-09-18' } : {})
    await app.dispatch(page, 'selectFlow', dataset({ value: 'heavy' }))
    const history = cloudRoute(app, period, 'list').defer()
    const saved = { _id: 'saved', ...period.payload, flow: 'heavy' }
    cloudRoute(app, period, 'add').reply({ code: 0, record: saved })
    const saving = app.dispatch(page, 'save')
    await app.settle()
    assert.equal(app.rendered(page).saving, true)
    const existing = { _id: 'covered', startDate: '2026-09-18', status: 'ongoing' }
    history.resolve({ code: 0, data: exit === 'invalid' ? [] : [existing] })
    await app.settle()
    if (exit !== 'invalid') {
      assert.equal(app.rendered(page).saving, true, 'the overlap question is part of this save')
      await app.dispatch(page, 'selectFlow', dataset({ value: 'light' }))
      await app.dispatch(page, 'save')
      await app.dispatch(page, 'delete')
      assert.equal(page.data.flow, 'heavy')
      assert.equal(page.data.confirmationPhase, 'open')
      assert.deepEqual(app.wx.modals, [])
      assert.deepEqual(writes(app), [])
      const action = { 'edit existing': 'edit', 'still create': 'create', cancel: 'cancel' }[exit]
      await app.dispatch(page, 'onConfirmationAction', dataset({ action }))
      await app.advance(200)
    }
    await saving
    await app.settle()
    assert.equal(app.rendered(page).saving, false)
    assert.equal(page.data.submitted, exit === 'still create')
    assert.equal(writes(app).length, exit === 'still create' ? 1 : 0)
    if (exit === 'edit existing') {
      assert.equal(app.currentPage.data.id, 'covered')
      assert.equal(app.rendered(app.currentPage).saving, false)
      app.wx.navigateBack({})
      await app.settle()
    }
    assert.equal(app.currentPage, page)
    if (exit === 'invalid') assert.deepEqual(page.data.fieldErrors, { endDate: '请选择结束日期；还没结束可以选「进行中」' })
    if (exit === 'cancel') assert.deepEqual(app.wx.toasts, [])
    if (exit === 'still create') {
      await app.dispatch(page, 'save')
      assert.equal(writes(app).length, 1, 'confirmed success remains submitted until return')
    } else {
      await app.dispatch(page, 'selectFlow', dataset({ value: 'light' }))
      assert.equal(page.data.flow, 'light', 'an early exit must not leave the form locked')
    }
  })
}

test('both edit pages omit free-text inputs, author badges, and keyboard insets while keeping fixed actions permanently visible', async (t) => {
  for (const spec of records) {
    await t.test(spec.kind, async (t) => {
      const app = setup(t)
      const { page } = await openEditor(app, spec)
      const template = readSource(path.join(__dirname, `../pages/${spec.kind}/edit/edit.wxml`), 'utf8')
      const tags = wxmlOpeningTags(template)
      assert.equal(tags.some(tag => tag.tag === 'textarea' || tag.tag === 'input'), false, `${spec.kind} edit contains no free-text inputs`)
      assert.equal(tags.some(tag => tag.classes.includes('record-author')), false, `${spec.kind} edit contains no author badge`)
      const content = tags.find(tag => tag.classes.includes('content'))
      assert.doesNotMatch(content.attrs.style || '', /--keyboard-inset/)
      const actionBar = tags.find(tag => tag.classes.includes('record-actions'))
      assert.ok(actionBar, 'the fixed action bar stays in the expanded public template')
      assert.equal(actionBar.attrs['wx:if'], undefined)
      assert.equal(actionBar.attrs['aria-hidden'], undefined)
      const actions = sharedTemplateData(spec, 'sharedRecordActions', 'actionsClass', 'record-actions-fixed', page.data)
      assert.equal(Object.hasOwn(actions, 'actionsHidden'), false)
      assert.equal(renderWxmlClasses(actionBar.attrs.class, actions).includes('record-actions-hidden'), false)
      assert.equal(page.onNoteFocus, undefined)
      assert.equal(page.onNoteInput, undefined)

      const pending = cloudRoute(app, spec, 'add').defer()
      const saving = app.dispatch(page, 'save')
      await app.settle()
      await app.dispatch(page, 'save')
      assert.equal(writes(app).length, 1, 'a repeated save cannot add a second record')
      assert.equal(page.setDataCalls.filter(patch => patch.saving === true).length, 1)
      pending.resolve({ code: 0, record: { _id: 'saved', ...spec.payload } })
      await saving
      await app.settle()
    })
  }
})

test('period: quickPeriod saves structured fields for today without textarea or keyboard inset', async t => {
  const app = setup(t)
  const home = app.launch(homeRoute)
  await app.flush()
  await app.dispatch(home, 'quickPeriod')
  await app.settle()
  const page = app.currentPage
  assert.deepEqual(form(page, period), period.fields)
  const tags = wxmlOpeningTags(readSource('pages/period/edit/edit.wxml'))
  assert.equal(tags.some(tag => tag.tag === 'textarea'), false)
  const content = tags.find(tag => tag.classes.includes('content'))
  assert.doesNotMatch(content.attrs.style || '', /--keyboard-inset/)
  await app.dispatch(page, 'selectFlow', dataset({ value: 'normal' }))
  await app.dispatch(page, 'toggleSymptom', dataset({ value: 'tired' }))
  await app.settle()
  app.hide()
  app.show()
  await app.settle()
  assert.equal(app.rendered(page).flow, 'normal')
  assert.deepEqual(app.rendered(page).symptoms, ['tired'])
  assert.deepEqual(writes(app), [])
  const expectedPayload = { ...period.payload, flow: 'normal', symptoms: ['tired'] }
  const saved = { _id: 'today', ...expectedPayload }
  cloudRoute(app, period, 'add').reply({ code: 0, record: saved })
  await app.dispatch(page, 'save')
  assert.deepEqual(writes(app).map(call => [call.action, call.data]), [['add', expectedPayload]])
  cloudRoute(app, period, 'list').reply({ code: 0, data: [saved] })
  await app.flush()
  assert.equal(app.currentPage, home)
  assert.equal(cell(home).periodOpenEnd, true)
})

test('memory editor restores two same-day edit drafts independently and discards each to its own original date', async t => {
  const app = setup(t)
  const date = '2026-09-19'
  const originals = [
    { _id: 'a', date },
    { _id: 'b', date }
  ]
  cloudRoute(app, records[1], 'list').reply({ code: 0, data: originals })
  const tab = app.launch(tabRoute)
  await app.flush()
  await app.dispatch(tab, 'selectSegment', dataset({ segment: 'memory' }))
  async function open(id) {
    await app.dispatch(tab, 'editMemory', dataset({ id }))
    await app.settle()
    const editor = app.currentPage
    assert.equal(app.rendered(editor).id, id)
    return editor
  }
  const drafts = ['2026-09-18', '2026-09-17']
  for (const [i, record] of originals.entries()) {
    const editor = await open(record._id)
    assert.equal(app.rendered(editor).date, record.date)
    assert.equal(app.rendered(editor).draftRestored, false)
    await changeEditorDate(app, editor, 'onDateChange', drafts[i])
    app.hide()
    app.show()
    await app.settle()
    assert.deepEqual(JSON.parse(app.storage[draftKey(records[1], record._id)]), { date: drafts[i] })
    await app.dispatch(editor, 'goBack')
    await app.flush()
  }
  for (const [i, record] of originals.entries()) {
    const editor = await open(record._id)
    assert.equal(app.rendered(editor).draftRestored, true)
    assert.equal(app.rendered(editor).date, drafts[i])
    await app.dispatch(editor, 'discardDraft')
    await app.settle()
    assert.equal(app.rendered(editor).draftRestored, false)
    assert.equal(app.rendered(editor).date, date)
    await app.dispatch(editor, 'goBack')
    await app.flush()
    assert.equal(app.storage[draftKey(records[1], record._id)], undefined)
  }
  assert.deepEqual(writes(app), [])
})

test('memory editor saves from Home and Records without replacing a same-day entry or leaking drafts on Home', async t => {
  const app = setup(t)
  const memory = records[1]
  const date = '2026-09-12'
  const first = { _id: 'home', date }
  const second = { _id: 'tab', date }
  const home = app.launch(homeRoute)
  await app.flush()
  await app.dispatch(home, 'onDayTap', dataset({ date }))
  async function startMemory() {
    await app.dispatch(home, 'openSelectedDay')
    await app.settle()
    await app.dispatch(home, 'onDayActionTap', dataset({ action: 'memory' }))
    await app.advance(200)
    assert.equal(app.rendered(app.currentPage).date, date)
    return app.currentPage
  }
  function privateHome(summary) {
    const data = app.rendered(home)
    assert.equal(data.selectedDate, date)
    assert.equal(data.selectedDaySummary, summary)
    assert.equal(data.dayActionsMounted, false)
    assert.equal(data.selectedDayDetail, null)
  }
  async function saveFrom(parent, saved, listed) {
    const editor = app.currentPage
    const pending = cloudRoute(app, memory, 'add').defer()
    const saving = app.dispatch(editor, 'save')
    await app.settle()
    await app.dispatch(editor, 'save')
    assert.equal(writes(app).length, listed.length)
    assert.deepEqual(writes(app).at(-1), {
      action: 'add', collection: 'memories', id: '', roomCode: 'ROOM01', data: { date }
    })
    pending.resolve({ code: 0, record: saved })
    await saving
    cloudRoute(app, memory, 'list').reply({ code: 0, data: listed })
    await app.flush()
    assert.equal(app.currentPage, parent)
    assert.equal(app.storage[draftKey(memory)], undefined)
  }

  const draftEditor = await startMemory()
  await app.dispatch(draftEditor, 'increaseCount')
  await app.dispatch(draftEditor, 'goBack')
  await app.flush()
  privateHome('9月12⁠日')
  const resumed = await startMemory()
  assert.equal(app.rendered(resumed).count, 2)
  await app.dispatch(resumed, 'decreaseCount')
  await saveFrom(home, first, [first])
  privateHome('欢乐时光 1 条')

  app.wx.switchTab({ url: tabRoute })
  await app.flush()
  const tab = app.currentPage
  assert.equal(app.rendered(tab).segment, 'memory')
  await app.dispatch(tab, 'addMemory')
  const editor = app.currentPage
  await changeEditorDate(app, editor, 'onDateChange', date)
  await saveFrom(tab, second, [first, second])
  const recordsView = app.rendered(tab)
  assert.equal(recordsView.segment, 'memory')
  const group = recordsView.memoryGroups.find(group => group.key === '2026-09')
  assert.equal(group.expanded, true)
  assert.deepEqual(group.records.map(row => row._id), ['home', 'tab'])
  app.wx.switchTab({ url: homeRoute })
  await app.flush()
  privateHome('欢乐时光 2 条')
  await app.dispatch(home, 'openSelectedDay')
  await app.settle()
  const details = app.rendered(home).selectedDayDetail.memories
  assert.deepEqual(details.map(row => row.recordId), ['home', 'tab'])
  await app.dispatch(home, 'closeDayActions')
  await app.flush()
  privateHome('欢乐时光 2 条')
})

test('memory editor backfills a past empty day in a prior month, respects wheel inertia and cancel, and returns with heart feedback', async (t) => {
  const app = setup(t)
  const memory = records[1]
  const home = app.launch(homeRoute)
  await app.flush()
  await app.dispatch(home, 'prevMonth')
  await app.settle()
  assert.equal(app.rendered(home).year, 2026)
  assert.equal(app.rendered(home).month, 7)

  await app.dispatch(home, 'onDayTap', dataset({ date: '2026-08-12' }))
  await app.dispatch(home, 'openSelectedDay')
  await app.settle()
  await app.dispatch(home, 'onDayActionTap', dataset({ action: 'memory' }))
  await app.advance(200)
  const editor = app.currentPage
  assert.equal(editor.route, 'pages/memory/edit/edit')
  assert.equal(editor.data.pageTitle, '补记欢乐时光')
  assert.equal(editor.data.date, '2026-08-12')
  assert.equal(editor.data.dateJournalLabel, '8月12⁠日 星期三')
  const headerField = sharedTemplateData(memory, 'sharedDateField', 'tapHandler', 'openMemoryDatePicker', editor.data)
  assert.equal(headerField.value, '2026-08-12')
  assert.equal(headerField.displayValue, '8月12⁠日 星期三')

  await app.dispatch(editor, 'openMemoryDatePicker')
  await app.settle()
  const targetDay = [...editor.data.datePickerValue]
  targetDay[2] += 3
  await app.dispatch(editor, 'onDatePickerPickStart')
  assert.equal(editor.data.datePickerPicking, true)
  await app.dispatch(editor, 'onDatePickerConfirm')
  assert.equal(editor.data.datePickerPhase, 'open')
  assert.equal(editor.data.date, '2026-08-12')

  await app.dispatch(editor, 'onDatePickerChange', value(targetDay))
  await app.dispatch(editor, 'onDatePickerPickEnd')
  await app.settle()
  assert.equal(editor.data.datePickerDraft, '2026-08-15')
  await app.dispatch(editor, 'onDatePickerMask')
  await app.advance(200)
  assert.equal(editor.data.datePickerMounted, false)
  assert.equal(editor.data.date, '2026-08-12')
  assert.equal(editor.data.dateJournalLabel, '8月12⁠日 星期三')

  await app.dispatch(editor, 'openMemoryDatePicker')
  await app.settle()
  await app.dispatch(editor, 'onDatePickerPickStart')
  await app.dispatch(editor, 'onDatePickerChange', value(targetDay))
  await app.dispatch(editor, 'onDatePickerPickEnd')
  await app.settle()
  await app.dispatch(editor, 'onDatePickerConfirm')
  await app.advance(200)
  assert.equal(editor.data.date, '2026-08-15')
  assert.equal(editor.data.dateJournalLabel, '8月15⁠日 星期六')

  const pending = cloudRoute(app, memory, 'add').defer()
  const saving = app.dispatch(editor, 'save')
  await app.settle()
  await app.dispatch(editor, 'save')
  assert.equal(writes(app).length, 1)
  assert.deepEqual(writes(app)[0].data, { date: '2026-08-15' })
  const saved = { _id: 'aug-15', date: '2026-08-15', createdByMe: true }
  pending.resolve({ code: 0, record: saved })
  await saving
  cloudRoute(app, memory, 'list').reply({ code: 0, data: [saved] })
  await app.advance(1000)
  assert.equal(app.currentPage, home)
  assert.equal(app.rendered(home).year, 2026)
  assert.equal(app.rendered(home).month, 7)
  assert.equal(cell(home, '2026-08-15').isMemory, true)
  assert.deepEqual(app.rendered(home).recordFeedback, { '2026-08-15': 'memory' })
})

test('memory editor isolates two same-day edits and another day new draft across leave, re-entry, and discard', async (t) => {
  const app = setup(t)
  const memory = records[1]
  const sameDay = '2026-09-19'
  const originals = [
    { _id: 'm-am', date: sameDay },
    { _id: 'm-pm', date: sameDay }
  ]
  cloudRoute(app, memory, 'list').reply({ code: 0, data: originals })
  const tab = app.launch(tabRoute)
  await app.flush()
  await app.dispatch(tab, 'selectSegment', dataset({ segment: 'memory' }))

  async function openExisting(id) {
    await app.dispatch(tab, 'editMemory', dataset({ id }))
    await app.settle()
    return app.currentPage
  }
  async function openNewFor(date) {
    app.wx.navigateTo({ url: editUrl(memory, { date }) })
    await app.settle()
    return app.currentPage
  }

  const amEdit = await openExisting('m-am')
  await changeEditorDate(app, amEdit, 'onDateChange', '2026-09-18')
  await app.dispatch(amEdit, 'goBack')
  await app.flush()

  const pmEdit = await openExisting('m-pm')
  await changeEditorDate(app, pmEdit, 'onDateChange', '2026-09-17')
  await app.dispatch(pmEdit, 'goBack')
  await app.flush()

  const otherDayNew = await openNewFor('2026-09-15')
  await app.dispatch(otherDayNew, 'increaseCount')
  await app.dispatch(otherDayNew, 'increaseCount')
  await app.dispatch(otherDayNew, 'goBack')
  await app.flush()

  const unrelatedDay = await openNewFor('2026-09-16')
  assert.equal(unrelatedDay.data.draftRestored, false)
  assert.equal(unrelatedDay.data.count, 1)
  await app.dispatch(unrelatedDay, 'goBack')
  await app.flush()

  const amReopened = await openExisting('m-am')
  assert.equal(amReopened.data.draftRestored, true)
  assert.equal(amReopened.data.date, '2026-09-18')
  await app.dispatch(amReopened, 'discardDraft')
  assert.equal(amReopened.data.draftRestored, false)
  assert.equal(amReopened.data.date, sameDay)
  await app.dispatch(amReopened, 'goBack')
  await app.flush()

  const pmReopened = await openExisting('m-pm')
  assert.equal(pmReopened.data.draftRestored, true)
  assert.equal(pmReopened.data.date, '2026-09-17')
  await app.dispatch(pmReopened, 'discardDraft')
  assert.equal(pmReopened.data.draftRestored, false)
  assert.equal(pmReopened.data.date, sameDay)
  await app.dispatch(pmReopened, 'goBack')
  await app.flush()

  const otherDayReopened = await openNewFor('2026-09-15')
  assert.equal(otherDayReopened.data.draftRestored, true)
  assert.equal(otherDayReopened.data.count, 3)
  await app.dispatch(otherDayReopened, 'discardDraft')
  assert.equal(otherDayReopened.data.draftRestored, false)
  assert.equal(otherDayReopened.data.count, 1)
  assert.equal(otherDayReopened.data.date, '2026-09-15')
  await app.dispatch(otherDayReopened, 'goBack')
  await app.flush()

  assert.equal(app.storage[draftKey(memory, 'm-am')], undefined)
  assert.equal(app.storage[draftKey(memory, 'm-pm')], undefined)
  assert.equal(app.storage[draftKey(memory)], undefined)
  assert.deepEqual(writes(app), [])
})

test('existing records with baseline fields save as unchanged without any record side effects', async (t) => {
  for (const spec of records) {
    await t.test(spec.kind, async (t) => {
      const id = 'unchanged'
      const fields = spec.kind === 'period'
        ? { startDate: '2026-09-18', endDate: '2026-09-19', status: 'known-end', flow: 'light', symptoms: ['cramps', 'tired'] }
        : { date: '2026-09-18' }
      const key = draftKey(spec, id)
      const app = setup(t, { storage: { [key]: JSON.stringify(fields) } })
      const { home, page } = await openEditor(app, spec, { id, ...fields })
      assert.equal(page.data.draftRestored, true)
      cloudRoute(app, spec, 'update').reply({ code: 0, record: { _id: id, ...fields } })

      await app.dispatch(page, 'save')
      await app.settle()

      assert.equal(app.currentPage, home, 'unchanged save returns immediately without the success delay')
      assert.equal(app.navigation.filter(item => item.method === 'navigateBack').length, 1)
      assert.equal(app.storage[key], undefined, 'return and unload cannot resurrect the identity draft')
      assert.deepEqual(writes(app), [], 'unchanged save does not call the cloud update')
      assert.deepEqual(app.wx.toasts, [], 'unchanged save has no success toast')
      assert.equal(app.platformCalls.vibrateShort, undefined, 'unchanged save has no light haptic')
      assert.equal(app.storage.recordTabSegment, undefined, 'unchanged save publishes no record-tab intent')
      assert.equal(cell(home, fields[spec.dateField])[spec.marker], false, 'unchanged save does not apply a local record change')
      assert.deepEqual(app.rendered(home).recordFeedback, {}, 'unchanged save triggers no homepage record feedback')
      await app.advance(1000)
      assert.equal(app.navigation.filter(item => item.method === 'navigateBack').length, 1, 'no delayed success return follows the direct return')
    })
  }
})

test('restored drafts returned to baseline and reordered symptoms save as unchanged', async (t) => {
  for (const spec of records) {
    await t.test(spec.kind, async (t) => {
      const id = 'restored-baseline'
      const fields = spec.kind === 'period'
        ? { startDate: '2026-09-18', endDate: '2026-09-19', status: 'known-end', flow: 'light', symptoms: ['cramps', 'tired'] }
        : { date: '2026-09-18' }
      const draftValue = spec.kind === 'period' ? 'heavy' : '2026-09-17'
      const key = draftKey(spec, id)
      const app = setup(t, { storage: { [key]: JSON.stringify({ ...fields, [spec.editField]: draftValue }) } })
      const { home, page } = await openEditor(app, spec, { id, ...fields })
      assert.equal(page.data[spec.editField], draftValue)
      assert.equal(page.data.draftRestored, true)

      await applyEdit(app, page, spec, fields[spec.editField])
      if (spec.kind === 'period') {
        await app.dispatch(page, 'toggleSymptom', dataset({ value: 'cramps' }))
        await app.dispatch(page, 'toggleSymptom', dataset({ value: 'cramps' }))
        assert.deepEqual(page.data.symptoms, ['tired', 'cramps'], 'the public controls reorder the same semantic set')
      }
      app.hide()
      app.show()
      assert.ok(app.storage[key], 'the restored draft remains stored until save')
      cloudRoute(app, spec, 'update').reply({ code: 0, record: { _id: id, ...fields } })

      await app.dispatch(page, 'save')
      await app.settle()

      assert.equal(app.currentPage, home, 'returning every field to the baseline is unchanged')
      assert.equal(app.storage[key], undefined, 'unchanged save removes the stale restored draft')
      assert.deepEqual(writes(app), [])
      assert.deepEqual(app.wx.toasts, [])
      assert.equal(app.platformCalls.vibrateShort, undefined)
      assert.equal(app.storage.recordTabSegment, undefined)
      assert.deepEqual(app.rendered(home).recordFeedback, {})
    })
  }
})

test('new and genuinely edited record saves use the same iconless success capsule on both edit pages', async (t) => {
  for (const spec of records) {
    for (const mode of ['new', 'edit']) {
      await t.test(`${spec.kind}: ${mode}`, async (t) => {
        const app = setup(t)
        const action = mode === 'edit' ? 'update' : 'add'
        const editedValue = spec.kind === 'period' ? 'heavy' : '2026-09-18'
        const { page } = await openEditor(app, spec, {
          ...(mode === 'edit' && spec.editFields ? spec.editFields : spec.fields),
          ...(mode === 'edit' ? { id: 'existing' } : {})
        })
        if (mode === 'edit') await applyEdit(app, page, spec, editedValue)
        const saved = { _id: 'saved', ...spec.payload, ...(mode === 'edit' ? { [spec.editField]: editedValue } : {}) }
        cloudRoute(app, spec, action).reply({ code: 0, record: saved })
        await app.dispatch(page, 'save')
        assert.equal(writes(app).length, 1, 'new records and real edits still reach the cloud')
        assert.equal(app.wx.toasts.at(-1).title, spec.success)
        assert.equal(app.wx.toasts.at(-1).icon, 'none')
        assert.deepEqual(app.platformCalls.vibrateShort, [{ type: 'light' }])
        assert.equal(app.storage.recordTabSegment, spec.kind)
      })
    }
  }
})

test('period: Home completion stays open through cancellation and saves directly without note focus blocking', async t => {
  const app = setup(t)
  const ongoing = { _id: 'open', ...period.payload, startDate: '2026-09-13' }
  const completed = { ...ongoing, status: 'known-end', endDate: '2026-09-20', duration: 8, flow: 'light', symptoms: ['tired'] }
  cloudRoute(app, period, 'list').reply({ code: 0, data: [ongoing] })
  cloudRoute(app, period, 'update').reply({ code: 0, record: completed })
  const home = app.launch(homeRoute)
  await app.flush()
  async function complete() {
    await app.dispatch(home, 'quickPeriod')
    await app.settle()
    const current = app.rendered(app.currentPage)
    assert.equal(current.id, ongoing._id)
    assert.equal(current.pageTitle, '记结束')
    assert.equal(current.status, 'known-end')
    assert.equal(current.endDate, '2026-09-20')
    assert.equal(current.periodDayCountText, '共 8 天')
    assert.equal(current.periodLengthHint, '比你通常的 5 天长，确认一下结束日？')
    return app.currentPage
  }
  await app.dispatch(await complete(), 'goBack')
  await app.flush()
  assert.equal(app.currentPage, home)
  assert.equal(cell(home).periodOpenEnd, true)
  assert.deepEqual(writes(app), [])
  const page = await complete()
  await app.dispatch(page, 'selectFlow', dataset({ value: 'light' }))
  await app.dispatch(page, 'toggleSymptom', dataset({ value: 'tired' }))
  assert.equal(page.onNoteFocus, undefined)
  await app.dispatch(page, 'save')
  assert.deepEqual(writes(app).map(call => [call.action, call.id, call.data]), [
    ['update', ongoing._id, { ...period.payload, startDate: '2026-09-13', endDate: '2026-09-20', status: 'known-end', duration: 8, flow: 'light', symptoms: ['tired'] }]
  ])
  assert.equal(cell(home).periodOpenEnd, false)
  cloudRoute(app, period, 'list').reply({ code: 0, data: [completed] })
  await app.flush()
  assert.equal(app.currentPage, home)
  assert.equal(cell(home).isPeriod, true)
  assert.equal(app.rendered(home).periodQuickLabel, '记经期')
})

test('period: completion intent keeps the confirmed update flow even when its routed fields match the baseline', async (t) => {
  const app = setup(t)
  const ongoing = { _id: 'complete-me', startDate: '2026-09-18', endDate: '', status: 'ongoing', note: '', flow: '', symptoms: [] }
  cloudRoute(app, period, 'list').reply({ code: 0, data: [ongoing] })
  const { home, page } = await openEditor(app, period, {
    id: ongoing._id,
    ...period.fields,
    startDate: ongoing.startDate,
    intent: 'complete',
    status: 'known-end',
    endDate: '2026-09-20'
  })
  assert.equal(page.data.endDate, '2026-09-20')
  const completed = { ...ongoing, endDate: '2026-09-20', status: 'known-end', duration: 3 }
  cloudRoute(app, period, 'update').reply({ code: 0, record: completed })

  await app.dispatch(page, 'save')
  await app.settle()

  assert.deepEqual(writes(app).map(call => [call.action, call.id]), [['update', ongoing._id]])
  assert.equal(app.currentPage, page, 'confirmed completion keeps the ordinary success delay')
  assert.equal(app.wx.toasts.at(-1).title, period.success)
  assert.deepEqual(app.platformCalls.vibrateShort, [{ type: 'light' }])
  assert.equal(app.storage.recordTabSegment, 'period')
  assert.deepEqual(app.rendered(home).recordFeedback, {
    '2026-09-18': 'period',
    '2026-09-19': 'period',
    '2026-09-20': 'period'
  })
})

for (const spec of records) {
  test(`${spec.kind}: one save publishes the saving state exactly once`, async (t) => {
    const app = setup(t)
    const { page } = await openEditor(app, spec)
    const pending = cloudRoute(app, spec, 'add').defer()
    const saving = app.dispatch(page, 'save')
    await app.settle()
    const savingWrites = page.setDataCalls.filter(patch => patch.saving === true).length
    pending.resolve({ code: 0, record: { _id: 'saved', ...spec.payload } })
    await saving
    await app.settle()
    assert.equal(savingWrites, 1)
  })

  test(`${spec.kind}: saving is visible from the tap through preflight and keeps the tapped form stable`, async (t) => {
    const app = setup(t)
    if (spec.kind === 'period') periodsUnread(app)
    const { home, page } = await openEditor(app, spec)
    const initialVal = spec.kind === 'period' ? 'light' : '2026-09-19'
    const blockedVal = spec.kind === 'period' ? 'heavy' : '2026-09-18'
    await applyEdit(app, page, spec, initialVal)
    const history = spec.kind === 'period' ? cloudRoute(app, spec, 'list').defer() : null
    const pending = cloudRoute(app, spec, 'add').defer()
    const saving = app.dispatch(page, 'save')
    assert.equal(page.data.saving, true, 'the tap publishes busy state before yielding')
    await app.settle()
    assert.equal(app.rendered(page).saving, true)
    await app.dispatch(page, spec.kind === 'period' ? 'openStartDatePicker' : 'openMemoryDatePicker')
    if (spec.kind === 'period') {
      await applyEdit(app, page, spec, blockedVal)
      await app.dispatch(page, 'openEndDatePicker')
      await app.dispatch(page, 'selectStatus', dataset({ value: 'known-end' }))
      await app.dispatch(page, 'toggleSymptom', dataset({ value: 'cramps' }))
    } else {
      assert.equal(page.data.datePickerMounted, false, 'date picker stays blocked while saving')
      await app.dispatch(page, 'increaseCount')
      await app.dispatch(page, 'decreaseCount')
    }
    assert.deepEqual(form(page, spec), { ...spec.fields, [spec.editField]: initialVal })
    await app.dispatch(page, 'save')
    await app.dispatch(page, 'delete')
    assert.equal(writes(app).length, history ? 0 : 1)
    assert.deepEqual(app.wx.modals, [])
    if (history) history.resolve({ code: 0, data: [] })
    await app.settle()
    assert.equal(app.rendered(page).saving, true)
    assert.deepEqual(writes(app), [{ action: 'add', collection: spec.collection,
      data: { ...spec.payload, [spec.editField]: initialVal }, id: '', roomCode: 'ROOM01' }])
    pending.resolve({ code: 0, record: { _id: 'saved', ...spec.payload, [spec.editField]: initialVal } })
    await saving
    await app.settle()
    assert.equal(app.rendered(page).saving, false)
    assert.equal(app.rendered(page).submitted, true)
    await app.dispatch(page, 'save')
    await app.dispatch(page, 'delete')
    assert.equal(writes(app).length, 1)
    await app.advance(999)
    assert.equal(app.currentPage, page)
    await app.advance(1)
    assert.equal(app.currentPage, home)
  })

  test(`${spec.kind}: cancelling a binding prompt and returning from binding both leave the form retryable`, async (t) => {
    const app = setup(t)
    const { page } = await openEditor(app, spec)
    app.wx.removeStorageSync('roomCode')
    app.cloud.when('getMyRoom').reply({ code: 1, msg: '未加入任何房间' })
    const cancelVal = spec.kind === 'period' ? 'light' : '2026-09-19'
    const bindVal = spec.kind === 'period' ? 'heavy' : '2026-09-18'
    for (const confirm of [false, true]) {
      const saving = app.dispatch(page, 'save')
      await app.settle()
      assert.equal(app.wx.modals.at(-1).confirmText, '去绑定')
      app.respond('showModal', app.wx.modals.length - 1, { confirm, cancel: !confirm })
      await saving
      await app.settle()
      assert.equal(app.rendered(page).saving, false)
      assert.equal(page.data.submitted, false)
      assert.deepEqual(writes(app), [])
      if (confirm) {
        assert.equal(app.currentPage.route, 'pages/bind/bind')
        app.wx.navigateBack({})
        await app.settle()
      }
      assert.equal(app.currentPage, page)
      await applyEdit(app, page, spec, confirm ? bindVal : cancelVal)
      assert.equal(page.data[spec.editField], confirm ? bindVal : cancelVal)
    }
    app.wx.setStorageSync('roomCode', 'ROOM01')
    app.cloud.when('getMyRoom').reply({ code: 0, room: { roomCode: 'ROOM01', status: 'waiting' } })
    const saved = { _id: 'saved', ...spec.payload, [spec.editField]: bindVal }
    cloudRoute(app, spec, 'add').reply({ code: 0, record: saved })
    await app.dispatch(page, 'save')
    assert.equal(writes(app).length, 1)
    assert.equal(writes(app)[0].data[spec.editField], bindVal)
    assert.equal(page.data.submitted, true)
  })

  test(`${spec.kind}: malformed route text is ignored and legacy success does not invent a home record`, async (t) => {
    const app = setup(t)
    const { home, page } = await openEditor(app, spec, { [spec.dateField]: '2026-09-18', note: '%E0%A4%A', ...(spec.kind === 'period' ? { endDate: '2026-09-19', symptoms: '%E0%A4%A' } : {}) })
    assert.equal(page.data.note, undefined)
    assert.equal(page.data[spec.dateField], '2026-09-18')
    if (spec.kind === 'period') {
      assert.deepEqual(page.data.symptoms, [])
      assert.equal(page.data.status, 'known-end')
      assert.equal(page.data.endDate, '2026-09-19')
    } else {
      assert.equal(page.data.count, 1)
    }
    cloudRoute(app, spec, 'add').reply({ code: 0, id: 'legacy' })
    await app.dispatch(page, 'save')
    assert.equal(page.data.submitted, true)
    assert.equal(app.wx.toasts.at(-1).title, spec.success)
    assert.equal(cell(home, '2026-09-18')[spec.marker], false)
    await app.advance(1000)
    assert.equal(app.currentPage, home)
  })

  for (const mode of ['new', 'edit']) {
    test(`${spec.kind}: ${mode} draft restore notice offers discard and restores route values without a toast`, async (t) => {
      const routeDate = spec.kind === 'period' && mode === 'new' ? '2025-09-18' : '2026-09-18'
      const endDate = spec.kind === 'period' && mode === 'new' ? '2025-09-19' : '2026-09-19'
      const routeForm = spec.kind === 'period'
        ? { startDate: routeDate, endDate, status: 'known-end', flow: 'light', symptoms: ['tired'] }
        : (mode === 'new' ? { date: routeDate, count: 1 } : { date: routeDate })
      const stored = spec.kind === 'period'
        ? { ...routeForm, flow: 'heavy', symptoms: ['cramps'] }
        : (mode === 'new' ? { date: routeDate, count: 4 } : { date: '2026-09-17' })
      const id = mode === 'edit' ? 'existing' : 'new'
      const app = setup(t, { storage: { [draftKey(spec, id)]: JSON.stringify(mode === 'new' ? newDraft(stored) : stored) } })
      const routeOptions = {
        ...(mode === 'edit' ? { id } : {}),
        [spec.dateField]: routeDate,
        ...(spec.kind === 'period'
          ? { endDate, status: 'known-end', flow: 'light', symptoms: 'tired' }
          : {})
      }
      const { page } = await openEditor(app, spec, routeOptions)
      assert.deepEqual(form(page, spec), stored)
      assert.equal(page.data.draftRestored, true)
      assert.equal(page.data.draftNoticeText, mode === 'new'
        ? `已恢复 ${routeDate.startsWith('2025-') ? '2025年9月18⁠日' : '9月18⁠日'} 没填完的内容`
        : '已恢复上次没保存的修改')
      assert.equal(page.data.draftDiscardText, mode === 'new' ? '放弃' : '放弃修改')
      assert.deepEqual(app.wx.toasts, [], 'the alert row replaces the restore toast')

      await app.dispatch(page, 'discardDraft')
      assert.deepEqual(form(page, spec), routeForm)
      assert.equal(page.data.draftRestored, false)
      assert.equal(app.storage[draftKey(spec, id)], undefined)
      assert.deepEqual(app.wx.toasts, [])
    })
  }

  test(`${spec.kind}: new record drafts restore only on the same route date and survive a different-date visit`, async (t) => {
    const stored = spec.kind === 'period'
      ? { startDate: '2026-09-18', endDate: '2026-09-19', status: 'known-end', flow: 'heavy', symptoms: ['cramps'] }
      : { date: '2026-09-18', count: 3 }
    const app = setup(t, { storage: { [draftKey(spec)]: JSON.stringify(newDraft(stored)) } })
    const otherRoute = { [spec.dateField]: '2026-09-20' }
    const { page: otherDate } = await openEditor(app, spec, otherRoute)
    assert.equal(otherDate.data[spec.dateField], '2026-09-20')
    assert.equal(spec.kind === 'period' ? otherDate.data.flow : otherDate.data.count, spec.kind === 'period' ? '' : 1)
    assert.equal(otherDate.data.draftRestored, false)
    assert.deepEqual(JSON.parse(app.storage[draftKey(spec)]), newDraft(stored), 'a different date does not consume the draft')
    await app.dispatch(otherDate, 'goBack')
    await app.flush()
    assert.deepEqual(JSON.parse(app.storage[draftKey(spec)]), newDraft(stored), 'an unchanged different-date visit neither writes nor clears')

    app.wx.navigateTo({ url: editUrl(spec, { [spec.dateField]: '2026-09-18' }) })
    await app.settle()
    assert.deepEqual(form(app.currentPage, spec), stored)
    assert.equal(app.currentPage.data.draftRestored, true)
  })

  test(`${spec.kind}: saving an untouched new form preserves the draft for another date`, async t => {
    const stored = spec.kind === 'period'
      ? { ...spec.fields, startDate: '2026-09-18', flow: 'heavy' }
      : { date: '2026-09-18', count: 3 }
    const app = setup(t, { storage: { [draftKey(spec)]: JSON.stringify(newDraft(stored)) } })
    const { home, page } = await openEditor(app, spec)
    assert.equal(page.data.draftRestored, false)
    app.hide()
    app.show()
    const saved = { _id: 'today', ...spec.payload }
    cloudRoute(app, spec, 'add').reply({ code: 0, record: saved })
    await app.dispatch(page, 'save')
    assert.equal(writes(app).length, 1)
    assert.deepEqual(writes(app)[0].data, spec.payload)
    cloudRoute(app, spec, 'list').reply({ code: 0, data: [saved] })
    await app.advance(1000)
    assert.equal(app.currentPage, home)
    assert.equal(app.storage[draftKey(spec)], JSON.stringify(newDraft(stored)))
    app.wx.navigateTo({ url: editUrl(spec, { [spec.dateField]: '2026-09-18' }) })
    await app.settle()
    assert.equal(app.currentPage.data.draftRestored, true)
    assert.deepEqual(form(app.currentPage, spec), stored)
  })

  test(`${spec.kind}: drafts persist on hide and unload, restore only their record, and stay untouched at the baseline`, async (t) => {
    const app = setup(t)
    const initialVal = spec.kind === 'period' ? 'light' : '2026-09-18'
    const firstEdit = spec.kind === 'period' ? 'heavy' : '2026-09-17'
    const unloadEdit = spec.kind === 'period' ? 'normal' : '2026-09-16'
    const route = { id: 'existing', [spec.dateField]: '2026-09-18', ...(spec.kind === 'period' ? { flow: initialVal, status: 'ongoing' } : {}) }
    const { home, page } = await openEditor(app, spec, route)
    const baseline = form(page, spec)
    assert.equal(page.data.draftRestored, false)
    assert.deepEqual(app.wx.toasts, [])
    app.hide()
    assert.equal(page.data.pageHidden, true)
    assert.equal(app.storage[draftKey(spec, 'existing')], undefined)
    app.show()
    assert.equal(page.data.pageHidden, false)
    if (spec.kind === 'period') {
      await changeEditorDate(app, page, spec.changeDate, '2026-09-17')
      await applyEdit(app, page, spec, firstEdit)
      await app.dispatch(page, 'toggleSymptom', dataset({ value: 'cramps' }))
    } else {
      await applyEdit(app, page, spec, firstEdit)
    }
    const expected = { ...baseline, [spec.dateField]: '2026-09-17', [spec.editField]: firstEdit, ...(spec.kind === 'period' ? { symptoms: ['cramps'] } : {}) }
    app.hide()
    assert.deepEqual(JSON.parse(app.storage[draftKey(spec, 'existing')]), expected)
    app.show()
    await applyEdit(app, page, spec, unloadEdit)
    await app.dispatch(page, 'goBack')
    await app.flush()
    assert.equal(app.currentPage, home)
    const afterUnload = { ...expected, [spec.editField]: unloadEdit }
    assert.deepEqual(JSON.parse(app.storage[draftKey(spec, 'existing')]), afterUnload)
    for (const id of ['other', '']) {
      app.wx.navigateTo({ url: editUrl(spec, { ...route, id }) })
      await app.settle()
      assert.equal(app.currentPage.data[spec.editField], initialVal)
      assert.equal(app.currentPage.data.draftRestored, false)
      await app.dispatch(app.currentPage, 'goBack')
      await app.flush()
    }
    app.wx.navigateTo({ url: editUrl(spec, route) })
    await app.settle()
    const restored = app.currentPage
    assert.deepEqual(form(restored, spec), afterUnload)
    assert.equal(restored.data.draftRestored, true)
    assert.deepEqual(app.wx.toasts, [], 'the alert row replaces the restore toast')
    assert.equal(restored.data[spec.kind === 'period' ? 'startDateLabel' : 'dateLabel'], spec.kind === 'period' ? '9月17⁠日' : '9月16⁠日')
    if (spec.kind === 'period') {
      assert.deepEqual(Object.keys(restored.data.selectedSymptoms || {}).filter(key => restored.data.selectedSymptoms[key]), ['cramps'])
      await app.dispatch(restored, 'toggleSymptom', dataset({ value: 'cramps' }))
      await changeEditorDate(app, restored, spec.changeDate, '2026-09-18')
    }
    await applyEdit(app, restored, spec, initialVal)
    await app.dispatch(restored, 'goBack')
    await app.flush()
    assert.deepEqual(JSON.parse(app.storage[draftKey(spec, 'existing')]), afterUnload, 'an unchanged form neither writes nor clears the stored draft')
    assert.deepEqual(writes(app), [])
  })

  const errors = spec.kind === 'period'
    ? ['', '2026-02-31', '2026-09-21'].map((date, index) => [date, ['请选择开始日期', '请选择有效的开始日期', '开始日期不能晚于今天'][index]])
    : ['', '2026-02-31', '2026-09-21'].map((date, index) => [date, ['请选择日期', '请选择有效日期', '日期不能晚于今天'][index]])
  for (const [date, message] of errors) {
    test(`${spec.kind}: ${date || 'missing date'} shows its field error without losing input or writing`, async (t) => {
      const app = setup(t)
      const keepVal = spec.kind === 'period' ? 'heavy' : date
      const { home, page } = await openEditor(app, spec, { id: 'invalid', ...(spec.editFields || spec.fields) })
      page[spec.changeDate](value(date))
      if (spec.kind === 'period') await applyEdit(app, page, spec, keepVal)
      assert.deepEqual(page.data.fieldErrors, {}, 'editing a pristine field does not announce an error')
      await app.dispatch(page, 'save')
      await app.settle()
      assert.deepEqual(page.data.fieldErrors, { [spec.dateField]: message })
      assert.equal(page.data.saving, false)
      assert.equal(page.data.submitted, false)
      assert.equal(page.data[spec.editField], keepVal)
      assert.deepEqual(writes(app), [])
      assert.deepEqual(app.wx.toasts, [])
      assert.equal(cell(home)[spec.marker], false)
      assert.deepEqual(app.platformCalls.pageScrollTo, [{ selector: `#field-${spec.dateField}`, offsetTop: -page.data.navBarHeight, duration: 0 }])
      app.hide()
      assert.equal(JSON.parse(app.storage[draftKey(spec, 'invalid')])[spec.dateField], date)
      app.show()
      await changeEditorDate(app, page, spec.changeDate, '2026-09-19')
      assert.deepEqual(page.data.fieldErrors, {})
      const expectedPayload = spec.kind === 'period'
        ? { ...spec.payload, [spec.dateField]: '2026-09-19', flow: keepVal }
        : { date: '2026-09-19' }
      cloudRoute(app, spec, 'update').reply({ code: 0, record: { _id: 'invalid', ...expectedPayload } })
      await app.dispatch(page, 'save')
      assert.equal(writes(app).length, 1)
      assert.equal(writes(app)[0].id, 'invalid')
      assert.equal(writes(app)[0].data[spec.dateField], '2026-09-19')
      assert.equal(app.storage[draftKey(spec, 'invalid')], undefined)
      await app.dispatch(page, 'save')
      assert.equal(writes(app).length, 1)
    })
  }

  for (const action of ['add', 'update']) {
    const outcomes = ['match', 'different fields', 'empty list', 'refetch failure',
      ...(action === 'update' ? ['different identity'] : ['missing identity', 'partner record'])]
    for (const result of outcomes) {
      test(`${spec.kind}: unconfirmed ${action} checks ${result} before permitting another write`, async (t) => {
        const app = setup(t)
        const pendingVal = spec.kind === 'period' ? 'heavy' : '2026-09-19'
        const differentVal = spec.kind === 'period' ? 'light' : '2026-09-17'
        const checkDate = spec.kind === 'period' ? '2026-09-20' : pendingVal
        const { home, page } = await openEditor(app, spec, { ...(action === 'update' && spec.editFields ? spec.editFields : spec.fields), ...(action === 'update' ? { id: 'edited' } : {}) })
        await applyEdit(app, page, spec, pendingVal)
        app.hide()
        app.show()
        const key = draftKey(spec, action === 'update' ? 'edited' : 'new')
        const before = app.cloud.calls.length
        const pending = cloudRoute(app, spec, action).defer()
        const saving = app.dispatch(page, 'save')
        await app.settle()
        const check = cloudRoute(app, spec, 'list').defer()
        pending.reject(new Error('network down'))
        await app.settle()
        assert.deepEqual(app.cloud.calls.slice(before).map(call => [call.data.action, call.data.collection, call.data.roomCode]), [
          [action, spec.collection, 'ROOM01'], ['list', spec.collection, 'ROOM01']
        ])
        assert.equal(page.data.saving, true)
        assert.equal(cell(home, checkDate)[spec.marker], false)
        await app.dispatch(page, 'save')
        assert.equal(writes(app).length, 1)
        const saved = { _id: 'edited', ...spec.payload, [spec.editField]: pendingVal }
        if (result === 'refetch failure') check.reject(new Error('network down'))
        else check.resolve({ code: 0, data: result === 'empty list' ? [] : [{ ...saved,
          ...(result === 'different fields' ? { [spec.editField]: differentVal } : {}),
          ...(result === 'missing identity' ? { _id: '' } : {}),
          ...(result === 'partner record' ? { createdByMe: false } : {}),
          ...(result === 'different identity' ? { _id: 'other' } : {}) }] })
        await app.settle()
        if (result === 'match') {
          await saving
          assert.equal(app.wx.toasts.at(-1).title, '已保存')
          assert.equal(app.wx.toasts.at(-1).icon, 'none', 'read-back confirmation keeps the same iconless capsule')
          assert.equal(page.data.submitted, true)
          assert.equal(cell(home, checkDate)[spec.marker], true)
          assert.equal(app.storage[key], undefined)
          cloudRoute(app, spec, 'list').reply({ code: 0, data: [saved] })
          await app.advance(1000)
          assert.equal(app.currentPage, home)
        } else {
          const modal = app.wx.modals.at(-1)
          assert.deepEqual(app.wx.toasts, [], 'an unconfirmed result is not a success')
          assert.equal(modal.title, '保存失败')
          assert.equal(modal.showCancel, false)
          assert.equal(modal.content, result === 'refetch failure'
            ? '还不确定有没有存上。回到列表刷新看看，已经有了就不用再记'
            : '没有保存成功，请重试')
          app.respond('showModal', app.wx.modals.length - 1, { confirm: true })
          await saving
          assert.equal(page.data.saving, false)
          assert.equal(page.data.submitted, false)
          assert.equal(page.data[spec.editField], pendingVal)
          assert.ok(app.storage[key])
          assert.equal(app.storage.recordTabSegment, undefined)
          assert.equal(cell(home, checkDate)[spec.marker], false)
          await app.advance(1000)
          assert.equal(app.currentPage, page)
        }
        assert.deepEqual(app.platformCalls.vibrateShort, result === 'match' ? [{ type: 'light' }] : undefined,
          'only a read-back that confirms the saved record produces one light haptic')
        assert.equal(writes(app).length, 1, 'reconciliation must not replay the mutation')
      })
    }
  }

  for (const candidates of [[], ['new-id'], ['new-id', 'another-id']]) {
    test(`${spec.kind}: identical add excludes the known id (new identities: ${candidates.length})`, async t => {
      const app = setup(t)
      const options = spec.kind === 'period' ? { status: 'unknown-end' } : {}
      const dupVal = spec.kind === 'period' ? 'heavy' : '2026-09-19'
      const targetDate = spec.kind === 'period' ? '2026-09-20' : dupVal
      const existing = { _id: 'known', ...spec.payload, ...options, [spec.editField]: dupVal, createdByMe: true }
      cloudRoute(app, spec, 'list').reply({ code: 0, data: [existing] })
      const { page, home } = await openEditor(app, spec, options)
      assert.equal(cell(home, targetDate)[spec.marker], true)
      await applyEdit(app, page, spec, existing[spec.editField])
      app.hide()
      app.show()
      const before = app.cloud.calls.length
      cloudRoute(app, spec, 'add').reject(new Error('response lost'))
      cloudRoute(app, spec, 'list').reply({ code: 0, data: [existing, ...candidates.map(_id => ({ ...existing, _id }))] })
      const saving = app.dispatch(page, 'save')
      await app.settle()
      if (spec.kind === 'period') {
        assert.equal(page.data.confirmationTitle, '这一天已有经期')
        await app.dispatch(page, 'onConfirmationAction', dataset({ action: 'create' }))
        await app.advance(200)
      }
      assert.deepEqual(app.cloud.calls.slice(before).map(call => call.data.action), ['add', 'list'])
      if (candidates.length === 1) {
        await saving
        assert.equal(page.data.submitted, true)
        assert.equal(app.storage[draftKey(spec)], undefined)
        assert.deepEqual(app.wx.toasts.map(toast => toast.title), ['已保存'])
        const refresh = cloudRoute(app, spec, 'list').defer()
        await app.advance(1000)
        assert.equal(app.currentPage, home)
        if (targetDate !== '2026-09-20') await app.dispatch(home, 'onDayTap', dataset({ date: targetDate }))
        await app.dispatch(home, 'openSelectedDay')
        await app.settle()
        const rows = app.rendered(home).selectedDayDetail[spec.collection]
        assert.deepEqual(rows.map(row => row.recordId).sort(), ['known', 'new-id'])
        refresh.resolve({ code: 0, data: [existing, { ...existing, _id: 'new-id' }] })
      } else {
        assert.deepEqual(app.wx.toasts, [], 'old or ambiguous matches cannot prove this add succeeded')
        assert.equal(app.wx.modals.at(-1).title, '保存失败')
        assert.equal(app.wx.modals.at(-1).content, candidates.length > 1
          ? '还不确定有没有存上。回到列表刷新看看，已经有了就不用再记'
          : '没有保存成功，请重试')
        app.respond('showModal', 0, { confirm: true })
        await saving
        await app.advance(1000)
        assert.equal(app.currentPage, page)
        assert.equal(page.data.submitted, false)
        assert.equal(page.data.saving, false)
        assert.equal(page.data[spec.editField], existing[spec.editField])
        assert.equal(JSON.parse(app.storage[draftKey(spec)])[spec.editField], existing[spec.editField])
        assert.equal(app.storage.recordTabSegment, undefined)
        assert.equal(app.platformCalls.vibrateShort, undefined)
      }
      assert.equal(writes(app).length, 1)
    })
  }

  test(`${spec.kind}: a timed-out add confirmed by read-back ignores the late response and returns only once`, async t => {
    const app = setup(t)
    const { home, page } = await openEditor(app, spec)
    const editVal = spec.kind === 'period' ? 'heavy' : '2026-09-19'
    const checkDate = spec.kind === 'period' ? '2026-09-20' : editVal
    const saved = { _id: 'confirmed', ...spec.payload, [spec.editField]: editVal }
    await applyEdit(app, page, spec, saved[spec.editField])
    const before = app.cloud.calls.length
    const pending = cloudRoute(app, spec, 'add').defer()
    const check = cloudRoute(app, spec, 'list').defer()
    const saving = app.dispatch(page, 'save')
    await app.advance(15000)
    assert.equal(app.rendered(page).saving, true)
    await app.dispatch(page, 'save')
    assert.deepEqual(app.cloud.calls.slice(before).map(call => call.data.action), ['add', 'list'])
    check.resolve({ code: 0, data: [saved] })
    await saving
    assert.equal(page.data.submitted, true)
    assert.equal(cell(home, checkDate)[spec.marker], true)
    pending.resolve({ code: 0, record: saved })
    await app.settle()
    assert.deepEqual(app.wx.toasts.map(toast => toast.title), ['已保存'])
    assert.deepEqual(app.platformCalls.vibrateShort, [{ type: 'light' }])
    assert.equal(writes(app).length, 1)
    cloudRoute(app, spec, 'list').reply({ code: 0, data: [saved] })
    await app.dispatch(page, 'goBack')
    await app.advance(1000)
    assert.equal(app.currentPage, home)
    assert.equal(app.navigation.filter(item => item.method === 'navigateBack').length, 1)
  })

  for (const response of ['success', 'read-back', 'network failure']) {
    test(`${spec.kind}: an old Room add with a late ${response} never lands in the new Room`, async t => {
      const app = setup(t)
      const { home, page } = await openEditor(app, spec)
      const editVal = spec.kind === 'period' ? 'heavy' : '2026-09-18'
      const oldDate = spec.kind === 'period' ? '2026-09-20' : editVal
      const saved = { _id: 'room-a', ...spec.payload, [spec.editField]: editVal }
      await applyEdit(app, page, spec, saved[spec.editField])
      const pending = cloudRoute(app, spec, 'add').defer()
      const saving = app.dispatch(page, 'save')
      await app.settle()
      assert.deepEqual(writes(app).map(call => call.roomCode), ['ROOM01'])
      let check
      if (response === 'read-back') {
        check = cloudRoute(app, spec, 'list').defer()
        pending.reject(new Error('response lost'))
        await app.settle()
        assert.equal(app.cloud.calls.at(-1).data.action, 'list')
        assert.equal(app.cloud.calls.at(-1).data.roomCode, 'ROOM01')
      }

      app.wx.setStorageSync('roomCode', 'ROOM02')
      const other = { ...spec.payload, [spec.dateField]: '2026-09-19', _id: 'room-b',
        ...(spec.kind === 'period' ? { status: 'unknown-end' } : {}) }
      cloudRoute(app, spec, 'list').reply({ code: 0, data: [other] })
      await app.dispatch(page, 'goBack')
      await app.settle()
      assert.equal(cell(home, '2026-09-19')[spec.marker], true)
      assert.equal(cell(home, oldDate)[spec.marker], false)
      const before = app.cloud.calls.length
      if (check) check.resolve({ code: 0, data: [saved] })
      else if (response === 'success') pending.resolve({ code: 0, record: saved })
      else pending.reject(new Error('response lost'))
      await saving
      await app.advance(1000)
      assert.equal(app.cloud.calls.length, before, 'never check an old write against the new Room')
      assert.equal(cell(home, oldDate)[spec.marker], false, 'the old record is not a change in the new Room')
      assert.equal(cell(home, '2026-09-19')[spec.marker], true)
      assert.equal(app.storage.recordTabSegment, undefined)
      assert.deepEqual(app.wx.toasts, [])
      assert.equal(app.navigation.filter(item => item.method === 'navigateBack').length, 1)
    })
  }

  test(`${spec.kind}: a late save updates the calendar without clearing or closing the next editor`, async t => {
    const app = setup(t)
    const firstVal = spec.kind === 'period' ? 'heavy' : '2026-09-19'
    const nextVal = spec.kind === 'period' ? 'light' : '2026-09-17'
    const firstDate = spec.kind === 'period' ? '2026-09-20' : firstVal
    const { home, page } = await openEditor(app, spec)
    await applyEdit(app, page, spec, firstVal)
    const pending = cloudRoute(app, spec, 'add').defer()
    const saving = app.dispatch(page, 'save')
    await app.settle()
    await app.dispatch(page, 'goBack')
    await app.settle()
    assert.equal(JSON.parse(app.storage[draftKey(spec)])[spec.editField], firstVal)

    app.wx.navigateTo({ url: editUrl(spec, { [spec.dateField]: '2026-09-18' }) })
    await app.settle()
    const next = app.currentPage
    await applyEdit(app, next, spec, nextVal)
    app.hide()
    app.show()
    pending.resolve({ code: 0, record: { _id: 'first', ...spec.payload, [spec.editField]: firstVal } })
    await saving
    assert.equal(cell(home, firstDate)[spec.marker], true)
    assert.equal(writes(app).length, 1)
    assert.equal(app.storage.recordTabSegment, spec.kind)
    await app.advance(1000)
    assert.equal(app.navigation.filter(item => item.method === 'navigateBack').length, 1)
    assert.equal(app.currentPage, next)
    assert.equal(JSON.parse(app.storage[draftKey(spec)])[spec.editField], nextVal)
    assert.deepEqual(app.wx.toasts, [])
  })

  test(`${spec.kind}: business rejection and acknowledged room repair preserve input without touching home`, async (t) => {
    const app = setup(t)
    const keptVal = spec.kind === 'period' ? 'heavy' : '2026-09-18'
    const checkDate = spec.kind === 'period' ? '2026-09-20' : keptVal
    const { home, page } = await openEditor(app, spec)
    await applyEdit(app, page, spec, keptVal)
    cloudRoute(app, spec, 'add').reply({ code: -9, msg: '保存失败，请稍后重试' })
    await app.dispatch(page, 'save')
    assert.equal(app.wx.toasts.at(-1).title, '保存失败，请稍后重试')
    cloudRoute(app, spec, 'add').reply({ code: -1, errorCode: 'ROOM_ACCESS_DENIED', msg: '无权访问该房间' })
    const saving = app.dispatch(page, 'save')
    await app.settle()
    assert.equal(app.wx.modals.at(-1).title, '已重新连上同步空间')
    assert.equal(app.wx.modals.at(-1).content, '已重新连上同步空间\n\n还不确定有没有存上。回到列表刷新看看，已经有了就不用再记')
    assert.equal(app.wx.modals.at(-1).confirmText, '知道了')
    assert.equal(app.wx.modals.at(-1).showCancel, false)
    app.respond('showModal', app.wx.modals.length - 1, { confirm: true })
    await saving
    assert.equal(cell(home, checkDate)[spec.marker], false)
    assert.equal(page.data.saving, false)
    assert.equal(page.data.submitted, false)
    assert.equal(app.storage.recordTabSegment, undefined)
    assert.equal(writes(app).length, 2)
    assert.equal(app.platformCalls.vibrateShort, undefined, 'rejected and unconfirmed writes stay silent')
    app.hide()
    assert.equal(JSON.parse(app.storage[draftKey(spec)])[spec.editField], keptVal)
  })

  test(`${spec.kind}: delete uses the shared sheet with its date and consequence, and only the danger action removes the record`, async (t) => {
    const app = setup(t)
    const fields = spec.kind === 'period'
      ? { ...spec.fields, startDate: '2026-09-18', endDate: '2026-09-20', status: 'known-end' }
      : spec.editFields
    const saved = { _id: 'deleted', ...fields }
    const draftVal = spec.kind === 'period' ? 'heavy' : '2026-09-18'
    cloudRoute(app, spec, 'list').reply({ code: 0, data: [saved] })
    const { home, page } = await openEditor(app, spec, { id: 'deleted', ...fields })
    await applyEdit(app, page, spec, draftVal)
    app.hide()
    app.show()
    const cancelled = app.dispatch(page, 'delete')
    await app.settle()
    assert.equal(page.data.confirmationTitle, spec.deleteTitle)
    if (spec.kind === 'period') assert.match(page.data.confirmationDateText, /^9月18⁠日.*9月20⁠日$/)
    else assert.equal(page.data.confirmationDateText, '9月20⁠日')
    assert.equal(page.data.confirmationContent, spec.kind === 'period'
      ? '3\xA0天；删除后各同步设备都将移除这条记录'
      : '删除后各同步设备都将移除这条记录')
    assert.deepEqual(page.data.confirmationActions, [
      { id: 'confirm', text: '删除', kind: 'danger' },
      { id: 'cancel', text: '取消', kind: 'secondary' }
    ])
    assert.equal(page.data.confirmationHasDanger, true, 'delete confirmation uses danger-sheet cancel styling')
    assert.equal(page.data.confirmationPhase, 'open')
    assert.equal(page.data.pageObscured, true)
    assert.equal(page.data.deleting, false)
    assert.equal(app.wx.modals.length, 0, 'delete confirmation must not call native showModal')
    await app.dispatch(page, 'delete')
    assert.equal(page.data.confirmationMounted, true)
    await app.dispatch(page, 'onConfirmationAction', dataset({ action: 'cancel' }))
    await app.advance(200)
    await cancelled
    assert.equal(page.data.confirmationMounted, false)
    assert.equal(page.data.confirmationHasDanger, false)
    assert.equal(page.data.pageObscured, false)
    assert.deepEqual(writes(app), [])
    assert.equal(cell(home)[spec.marker], true)
    assert.equal(page.data[spec.editField], draftVal, 'cancelling delete keeps unsaved form input intact')
    assert.equal(JSON.parse(app.storage[draftKey(spec, 'deleted')])[spec.editField], draftVal, 'cancelling delete keeps the saved draft intact')

    const pending = cloudRoute(app, spec, 'remove').defer()
    const deleting = app.dispatch(page, 'delete')
    await app.settle()
    await app.dispatch(page, 'onConfirmationAction', dataset({ action: 'confirm' }))
    assert.equal(page.data.confirmationPhase, 'leaving')
    assert.deepEqual(writes(app), [], 'closing the sheet does not itself delete')
    await app.advance(200)
    await app.settle()
    assert.equal(app.rendered(page).deleting, true)
    await app.dispatch(page, 'delete')
    await app.dispatch(page, 'save')
    assert.equal(app.wx.modals.length, 0)
    assert.equal(writes(app).length, 1)
    assert.equal(cell(home)[spec.marker], true)
    pending.resolve({ code: 0 })
    await deleting
    assert.equal(page.data.deleting, false)
    assert.equal(page.data.submitted, true)
    assert.equal(app.currentPage, page)
    assert.equal(cell(home)[spec.marker], false)
    assert.equal(app.wx.toasts.at(-1).title, '已删除')
    assert.equal(app.platformCalls.vibrateShort, undefined, 'delete confirmation and success stay silent')
    assert.equal(app.storage[draftKey(spec, 'deleted')], undefined)
    assert.equal(app.storage.recordTabSegment, spec.kind)
    await app.dispatch(page, 'delete')
    await app.dispatch(page, 'save')
    assert.equal(writes(app).length, 1)
    assert.deepEqual(writes(app)[0], { action: 'remove', collection: spec.collection, data: {}, id: 'deleted', roomCode: 'ROOM01' })
    cloudRoute(app, spec, 'list').reply({ code: 0, data: [] })
    await app.advance(0)
    assert.equal(app.currentPage, home)
    assert.equal(app.navigation.filter(item => item.method === 'navigateBack').length, 1)
    assert.equal(app.storage[draftKey(spec, 'deleted')], undefined)
    app.wx.switchTab({ url: tabRoute })
    await app.flush()
    assert.equal(app.currentPage.data.segment, spec.kind)
    assert.equal(app.storage.recordTabSegment, undefined)
  })

  test(`${spec.kind}: failed delete keeps the draft and requires fresh confirmation before retry`, async t => {
    const saved = { _id: 'kept', ...spec.payload }
    const other = { _id: 'other', ...spec.payload, [spec.dateField]: '2026-09-19',
      ...(spec.kind === 'period' ? { status: 'unknown-end' } : {}) }
    const key = draftKey(spec, saved._id)
    const otherKey = draftKey(spec, other._id)
    const otherVal = spec.kind === 'period' ? 'normal' : '2026-09-16'
    const firstVal = spec.kind === 'period' ? 'heavy' : '2026-09-18'
    const secondVal = spec.kind === 'period' ? 'light' : '2026-09-17'
    const otherDraft = JSON.stringify({ ...(spec.editFields || spec.fields), [spec.editField]: otherVal })
    const app = setup(t, { storage: { [otherKey]: otherDraft } })
    cloudRoute(app, spec, 'list').reply({ code: 0, data: [saved, other] })
    const { home, page } = await openEditor(app, spec, { id: saved._id, ...(spec.editFields || spec.fields) })
    await applyEdit(app, page, spec, firstVal)
    app.hide()
    app.show()
    cloudRoute(app, spec, 'remove').reject(new Error('network down'))
    app.respondNext('showModal', { confirm: true })
    await confirmDelete(app, page)
    assert.equal(app.wx.modals.at(-1).title, '删除失败')
    assert.equal(app.wx.modals.at(-1).content, '没有删除成功，请重试')
    assert.deepEqual(app.wx.toasts, [])
    assert.equal(app.currentPage, page)
    assert.equal(page.data.deleting, false)
    assert.equal(page.data.submitted, false)
    assert.equal(page.data[spec.editField], firstVal)
    assert.equal(JSON.parse(app.storage[key])[spec.editField], firstVal)
    assert.equal(app.storage.recordTabSegment, undefined)
    assert.equal(cell(home)[spec.marker], true)

    await applyEdit(app, page, spec, secondVal)
    const cancel = app.dispatch(page, 'delete')
    await app.settle()
    await app.dispatch(page, 'onConfirmationMask')
    await app.dispatch(page, 'onConfirmationAction', dataset({ action: 'confirm' }))
    await app.advance(200)
    await cancel
    assert.equal(writes(app).length, 1, 'an exiting cancelled sheet cannot accept a late confirm')
    assert.equal(page.data[spec.editField], secondVal)

    cloudRoute(app, spec, 'remove').reply({ code: 0 })
    cloudRoute(app, spec, 'list').reply({ code: 0, data: [other] })
    await confirmDelete(app, page)
    await app.settle()
    assert.deepEqual(writes(app).map(({ action, id }) => [action, id]), [['remove', 'kept'], ['remove', 'kept']])
    assert.equal(app.currentPage, home)
    assert.equal(cell(home)[spec.marker], false)
    assert.equal(cell(home, '2026-09-19')[spec.marker], true)
    assert.equal(app.storage[key], undefined)
    assert.equal(app.storage[otherKey], otherDraft)
    assert.equal(app.navigation.filter(item => item.method === 'navigateBack').length, 1)
  })

  test(`${spec.kind}: mask, close, drag and system back all cancel delete without native confirmation`, async (t) => {
    const app = setup(t)
    const saved = { _id: 'kept', ...spec.payload }
    cloudRoute(app, spec, 'list').reply({ code: 0, data: [saved] })
    const { home, page } = await openEditor(app, spec, { id: 'kept', ...spec.fields })
    const closes = [
      { name: 'mask', handler: 'onConfirmationMask' },
      { name: 'close button', handler: 'onConfirmationClose' },
      { name: 'drag' },
      { name: 'system back', handler: 'onSheetSystemBack' }
    ]
    for (const close of closes) {
      const cancelled = app.dispatch(page, 'delete')
      await app.settle()
      assert.equal(page.data.confirmationPhase, 'open', `${close.name} starts from an open panel`)
      if (close.name === 'drag') {
        const currentTarget = { dataset: { sheet: 'confirmation' } }
        const touch = { identifier: 1, pageX: 100, pageY: 100 }
        app.dispatch(page, 'sheetDrag.touchStart', { currentTarget, touches: [touch] })
        app.dispatch(page, 'sheetDrag.touchMove', { currentTarget, touches: [{ ...touch, pageY: 200 }] })
        await app.advance(60)
        app.dispatch(page, 'sheetDrag.touchEnd', { currentTarget, changedTouches: [{ ...touch, pageY: 200 }] })
      } else {
        await app.dispatch(page, close.handler, close.event)
      }
      assert.equal(page.data.confirmationPhase, 'leaving', `${close.name} uses the shared exit`)
      assert.deepEqual(writes(app), [], `${close.name} must not delete while leaving`)
      await app.advance(200)
      await cancelled
      assert.equal(page.data.confirmationMounted, false, `${close.name} unmounts the panel`)
      assert.equal(page.data.pageObscured, false, `${close.name} restores the background`)
      assert.equal(cell(home)[spec.marker], true, `${close.name} keeps the calendar record`)
    }
    assert.equal(app.wx.modals.length, 0)
    assert.equal(app.currentPage, page)
    assert.equal(app.navigation.filter(item => item.method === 'navigateBack').length, 0)
  })

  test(`${spec.kind}: rapid-tapping delete confirm in open and leaving phases issues one cloud write and allows retry on failure`, async (t) => {
    const app = setup(t)
    const saved = { _id: 'rapid', ...spec.payload }
    cloudRoute(app, spec, 'list').reply({ code: 0, data: [saved] })
    const { home, page } = await openEditor(app, spec, { id: 'rapid', ...spec.fields })
    const firstPending = cloudRoute(app, spec, 'remove').defer()

    const firstAttempt = app.dispatch(page, 'delete')
    await app.settle()
    assert.equal(page.data.confirmationPhase, 'open')
    await app.dispatch(page, 'onConfirmationAction', dataset({ action: 'confirm' }))
    assert.equal(page.data.confirmationPhase, 'leaving')
    await app.dispatch(page, 'onConfirmationAction', dataset({ action: 'confirm' }))
    await app.dispatch(page, 'onConfirmationAction', dataset({ action: 'cancel' }))
    await app.advance(200)
    await app.settle()

    assert.equal(writes(app).length, 1, 'rapid-tapping confirm sends exactly one cloud remove')
    assert.equal(app.rendered(page).deleting, true, 'deleting progress state is rendered while request is in flight')
    const deleteControls = wxmlOpeningTags(readSource(path.join(__dirname, `../pages/${spec.kind}/edit/edit.wxml`), 'utf8'))
    const deletingBtn = deleteControls.find(tag => tag.classes.includes('loading') && tag.classes.includes('btn-danger'))
    assert.ok(deletingBtn, 'shared delete control defines an explicit deleting loading state')
    assert.equal(deletingBtn.attrs['aria-disabled'], 'true')

    app.respondNext('showModal', { confirm: true })
    firstPending.reject(new Error('network down'))
    await firstAttempt
    assert.equal(app.wx.toasts.length, 0, 'failed delete must never claim success')
    assert.equal(page.data.deleting, false)
    assert.equal(page.data.submitted, false)
    assert.equal(cell(home)[spec.marker], true)

    cloudRoute(app, spec, 'remove').reply({ code: 0 })
    cloudRoute(app, spec, 'list').reply({ code: 0, data: [] })
    const retryAttempt = app.dispatch(page, 'delete')
    await app.settle()
    await app.dispatch(page, 'onConfirmationAction', dataset({ action: 'confirm' }))
    await app.dispatch(page, 'onConfirmationAction', dataset({ action: 'confirm' }))
    await app.advance(200)
    await retryAttempt
    await app.advance(0)
    assert.equal(writes(app).length, 2, 'retry after failure submits once more and succeeds')
    assert.equal(app.wx.toasts.at(-1).title, '已删除')
    assert.equal(app.currentPage, home)
    assert.equal(cell(home)[spec.marker], false)
  })

  async function startDelete(app, page) {
    const deleting = app.dispatch(page, 'delete')
    await app.settle()
    await app.dispatch(page, 'onConfirmationAction', dataset({ action: 'confirm' }))
    await app.advance(200)
    await app.settle()
    return { deleting }
  }

  for (const result of ['removed', 'still present', 'refetch failure', 'malformed list']) {
    test(`${spec.kind}: unconfirmed delete checks ${result} via the same RoomDataClient before reporting outcome`, async (t) => {
      const app = setup(t)
      const saved = { _id: 'target-del', ...spec.payload }
      const other = { _id: 'other-keep', ...spec.payload, [spec.dateField]: '2026-09-18',
        ...(spec.kind === 'period' ? { status: 'unknown-end' } : {}) }
      const draftVal = spec.kind === 'period' ? 'heavy' : '2026-09-17'
      cloudRoute(app, spec, 'list').reply({ code: 0, data: [saved, other] })
      const { home, page } = await openEditor(app, spec, { id: saved._id, ...(spec.editFields || spec.fields) })
      await applyEdit(app, page, spec, draftVal)
      app.hide()
      app.show()
      const key = draftKey(spec, saved._id)
      const before = app.cloud.calls.length
      const pending = cloudRoute(app, spec, 'remove').defer()
      const { deleting } = await startDelete(app, page)
      const check = cloudRoute(app, spec, 'list').defer()
      pending.reject(new Error('network down'))
      await app.settle()
      assert.deepEqual(app.cloud.calls.slice(before).map(call => [call.name, call.data?.action, call.data?.collection, call.data?.roomCode]), [
        ['dataOp', 'remove', spec.collection, 'ROOM01'],
        ['dataOp', 'list', spec.collection, 'ROOM01']
      ])
      assert.equal(page.data.deleting, true)
      assert.equal(cell(home)[spec.marker], true)
      await app.dispatch(page, 'delete')
      await app.dispatch(page, 'save')
      assert.equal(writes(app).length, 1)

      if (result === 'refetch failure') check.reject(new Error('network down'))
      else if (result === 'malformed list') check.resolve({ code: 0 })
      else check.resolve({ code: 0, data: result === 'removed' ? [other] : [saved, other] })

      if (result === 'removed') {
        await deleting
        assert.equal(app.wx.toasts.at(-1).title, '已删除')
        assert.equal(page.data.deleting, false)
        assert.equal(page.data.submitted, true)
        assert.equal(app.currentPage, page)
        assert.equal(cell(home)[spec.marker], false)
        assert.equal(cell(home, '2026-09-18')[spec.marker], true)
        assert.equal(app.storage[key], undefined)
        assert.equal(app.storage.recordTabSegment, spec.kind)
        assert.equal(app.platformCalls.vibrateShort, undefined)
        cloudRoute(app, spec, 'list').reply({ code: 0, data: [other] })
        await app.advance(0)
        assert.equal(app.currentPage, home)
      } else {
        await app.settle()
        const modal = app.wx.modals.at(-1)
        assert.deepEqual(app.wx.toasts, [], 'unconfirmed or unapplied delete must never toast success')
        assert.equal(modal.title, '删除失败')
        assert.equal(modal.showCancel, false)
        assert.equal(modal.content, result === 'still present'
          ? '没有删除成功，请重试'
          : '还不确定有没有删掉。回到列表刷新看看')
        app.respond('showModal', app.wx.modals.length - 1, { confirm: true })
        await deleting
        assert.equal(page.data.deleting, false)
        assert.equal(page.data.submitted, false)
        assert.equal(page.data[spec.editField], draftVal)
        assert.ok(app.storage[key])
        assert.equal(app.storage.recordTabSegment, undefined)
        assert.equal(cell(home)[spec.marker], true)
        assert.equal(app.currentPage, page)
      }
      assert.equal(writes(app).length, 1, 'read-back must never replay remove')
    })
  }

  test(`${spec.kind}: a timed-out delete confirmed by read-back ignores the late response, syncs Home and clears draft`, async (t) => {
    const app = setup(t)
    const saved = { _id: 'timeout-del', ...spec.payload }
    cloudRoute(app, spec, 'list').reply({ code: 0, data: [saved] })
    const { home, page } = await openEditor(app, spec, { id: saved._id, ...(spec.editFields || spec.fields) })
    await applyEdit(app, page, spec, spec.kind === 'period' ? 'heavy' : '2026-09-18')
    app.hide()
    app.show()
    const key = draftKey(spec, saved._id)
    const before = app.cloud.calls.length
    const pending = cloudRoute(app, spec, 'remove').defer()
    const check = cloudRoute(app, spec, 'list').defer()
    const { deleting } = await startDelete(app, page)
    await app.advance(15000)
    assert.equal(app.rendered(page).deleting, true)
    assert.deepEqual(app.cloud.calls.slice(before).map(call => call.data.action), ['remove', 'list'])
    check.resolve({ code: 0, data: [] })
    await deleting
    assert.equal(page.data.submitted, true)
    assert.equal(cell(home)[spec.marker], false)
    assert.equal(app.storage[key], undefined)
    pending.resolve({ code: 0 })
    await app.settle()
    assert.deepEqual(app.wx.toasts.map(toast => toast.title), ['已删除'])
    assert.equal(writes(app).length, 1)
    cloudRoute(app, spec, 'list').reply({ code: 0, data: [] })
    await app.advance(0)
    assert.equal(app.currentPage, home)
    assert.equal(app.navigation.filter(item => item.method === 'navigateBack').length, 1)
  })

  for (const response of ['success', 'read-back', 'network failure']) {
    test(`${spec.kind}: an old Room delete with a late ${response} never checks or mutates the new Room`, async (t) => {
      const app = setup(t)
      const saved = { _id: 'room-a-del', ...spec.payload }
      cloudRoute(app, spec, 'list').reply({ code: 0, data: [saved] })
      const { home, page } = await openEditor(app, spec, { id: saved._id, ...spec.fields })
      const pending = cloudRoute(app, spec, 'remove').defer()
      const { deleting } = await startDelete(app, page)
      assert.deepEqual(writes(app).map(call => call.roomCode), ['ROOM01'])
      let check
      if (response === 'read-back') {
        check = cloudRoute(app, spec, 'list').defer()
        pending.reject(new Error('response lost'))
        await app.settle()
        assert.equal(app.cloud.calls.at(-1).data.action, 'list')
        assert.equal(app.cloud.calls.at(-1).data.roomCode, 'ROOM01')
      }

      app.wx.setStorageSync('roomCode', 'ROOM02')
      const roomBRecord = { _id: saved._id, ...spec.payload }
      cloudRoute(app, spec, 'list').reply({ code: 0, data: [roomBRecord] })
      await app.dispatch(page, 'goBack')
      await app.settle()
      assert.equal(cell(home)[spec.marker], true)
      const before = app.cloud.calls.length
      if (check) check.resolve({ code: 0, data: [] })
      else if (response === 'success') pending.resolve({ code: 0 })
      else pending.reject(new Error('response lost'))
      await deleting
      await app.settle()
      assert.equal(app.cloud.calls.length, before, 'never check an old delete against the new Room')
      assert.equal(cell(home)[spec.marker], true, 'the old delete cannot remove a record in the new Room')
      assert.equal(app.storage.recordTabSegment, undefined)
      assert.deepEqual(app.wx.toasts, [])
    })
  }

  test(`${spec.kind}: leaving during delete read-back still clears the draft and syncs local state when removal is confirmed`, async (t) => {
    const app = setup(t)
    const saved = { _id: 'leave-del', ...spec.payload }
    cloudRoute(app, spec, 'list').reply({ code: 0, data: [saved] })
    const { home, page } = await openEditor(app, spec, { id: saved._id, ...(spec.editFields || spec.fields) })
    await applyEdit(app, page, spec, spec.kind === 'period' ? 'heavy' : '2026-09-18')
    const key = draftKey(spec, saved._id)
    const pending = cloudRoute(app, spec, 'remove').defer()
    const { deleting } = await startDelete(app, page)
    const check = cloudRoute(app, spec, 'list').defer()
    pending.reject(new Error('response lost'))
    await app.settle()
    assert.equal(app.cloud.calls.at(-1).data.action, 'list')
    const homeRefresh = cloudRoute(app, spec, 'list').defer()
    await app.dispatch(page, 'goBack')
    await app.settle()
    assert.equal(app.currentPage, home)
    assert.ok(app.storage[key])

    check.resolve({ code: 0, data: [] })
    await deleting
    assert.equal(cell(home)[spec.marker], false)
    assert.equal(app.storage[key], undefined)
    assert.deepEqual(app.wx.toasts, [])
    assert.equal(app.navigation.filter(item => item.method === 'navigateBack').length, 1)
    homeRefresh.resolve({ code: 0, data: [] })
    await app.settle()
  })

  test(`${spec.kind}: save from home stays busy once, applies the canonical record, and returns on the fake clock`, async (t) => {
    const app = setup(t)
    const home = app.launch(homeRoute)
    await app.flush()
    await app.dispatch(home, spec.quick)
    await app.settle()
    const page = app.currentPage
    assert.equal(page.route, `pages/${spec.kind}/edit/edit`)
    assert.deepEqual(form(page, spec), spec.fields)
    assert.equal(page.data.maxDate, '2026-09-20')
    const formVal = spec.kind === 'period' ? 'light' : '2026-09-18'
    const canonicalVal = spec.kind === 'period' ? 'normal' : '2026-09-19'
    await applyEdit(app, page, spec, formVal)
    app.hide()
    app.show()
    assert.ok(app.storage[draftKey(spec)])
    const pending = cloudRoute(app, spec, 'add').defer()
    const saving = app.dispatch(page, 'save')
    await app.settle()
    assert.equal(app.rendered(page).saving, true)
    if (spec.kind === 'period') {
      await app.dispatch(page, 'selectFlow', dataset({ value: 'heavy' }))
      await app.dispatch(page, 'toggleSymptom', dataset({ value: 'cramps' }))
      await app.dispatch(page, 'selectStatus', dataset({ value: 'unknown-end' }))
      assert.equal(page.data.flow, 'light')
      assert.deepEqual(page.data.symptoms, [])
      assert.equal(page.data.status, 'ongoing')
    }
    assert.equal(cell(home)[spec.marker], false)
    await app.dispatch(page, 'save')
    await app.dispatch(page, 'delete')
    assert.equal(writes(app).length, 1)
    assert.equal(app.wx.modals.length, 0)
    const saved = { _id: 'saved', ...spec.payload, [spec.dateField]: '2026-09-19', [spec.editField]: canonicalVal }
    pending.resolve({ code: 0, record: saved })
    await saving
    await app.settle()
    assert.equal(app.rendered(page).saving, false)
    assert.equal(app.rendered(page).submitted, true)
    assert.deepEqual(writes(app), [{ action: 'add', collection: spec.collection, data: { ...spec.payload, [spec.editField]: formVal }, id: '', roomCode: 'ROOM01' }])
    assert.equal(app.wx.toasts.at(-1).title, spec.success)
    assert.deepEqual(app.platformCalls.vibrateShort, [{ type: 'light' }], 'one light haptic follows the confirmed save')
    if (spec.kind === 'memory') assert.equal(app.wx.toasts.at(-1).icon, 'none')
    assert.equal(cell(home, '2026-09-19')[spec.marker], true, 'the calendar uses the canonical date, not the submitted date')
    assert.equal(app.storage[draftKey(spec)], undefined)
    assert.equal(app.storage.recordTabSegment, spec.kind)
    await app.dispatch(page, 'save')
    await app.dispatch(page, 'delete')
    assert.equal(writes(app).length, 1)
    assert.equal(app.wx.modals.length, 0)
    assert.deepEqual(app.platformCalls.vibrateShort, [{ type: 'light' }], 'submitted save cannot repeat the haptic')
    cloudRoute(app, spec, 'list').reply({ code: 0, data: [saved] })
    await app.advance(999)
    assert.equal(app.currentPage, page)
    await app.advance(1)
    assert.equal(app.currentPage, home)
    assert.equal(app.navigation.filter(item => item.method === 'navigateBack').length, 1)
    assert.equal(app.storage[draftKey(spec)], undefined, 'unload must not resurrect the saved draft')
    await app.dispatch(home, 'onDayTap', dataset({ date: '2026-09-19' }))
    await app.dispatch(home, 'openSelectedDay')
    await app.settle()
    const row = home.data.selectedDayDetail[spec.collection][0]
    await app.dispatch(home, 'onDayRecordTap', dataset({ kind: spec.kind, id: row.recordId }))
    await app.flush()
    assert.equal(app.currentPage.data[spec.editField], canonicalVal)
    assert.equal(app.currentPage.data[spec.dateField], '2026-09-19')
    if (spec.kind === 'period') assert.equal(app.currentPage.data.note, undefined)
    await app.dispatch(app.currentPage, 'goBack')
    await app.flush()
    app.wx.switchTab({ url: tabRoute })
    await app.flush()
    assert.equal(app.currentPage.data.segment, spec.kind)
    assert.equal(app.storage.recordTabSegment, undefined)
  })
}

// #195: the period editor reads the periods held in the app's shared Room records.
test('period: from the shown home, the editor reads no list, the save is one add, and the return refresh lists each kind once', async (t) => {
  const app = setup(t)
  const home = app.launch(homeRoute)
  await app.flush()
  const shown = app.cloud.calls.length
  const calls = () => app.cloud.calls.slice(shown).map(call => [call.name, call.data.action, call.data.collection])
  await app.dispatch(home, 'quickPeriod')
  await app.settle()
  const page = app.currentPage
  assert.equal(page.route, 'pages/period/edit/edit')
  assert.deepEqual(calls(), [], 'opening the editor from home reads nothing')
  const saved = { _id: 'saved', ...period.payload }
  cloudRoute(app, period, 'add').reply({ code: 0, record: saved })
  await app.dispatch(page, 'save')
  await app.settle()
  assert.deepEqual(calls(), [['dataOp', 'add', 'periods']], 'saving a new period only adds it')
  cloudRoute(app, period, 'list').reply({ code: 0, data: [saved] })
  await app.advance(1000)
  await app.flush()
  assert.equal(app.currentPage, home)
  assert.equal(cell(home).isPeriod, true)
  assert.deepEqual(calls(), [['dataOp', 'add', 'periods'], ['dataOp', 'list', 'periods'], ['dataOp', 'list', 'memories']])
})

const lists = app => app.cloud.calls.filter(call => call.name === 'dataOp' && call.data.action === 'list').map(call => call.data.collection)

test('period: an editor opened while the shared records are loading joins that load and hints from what it brings', async (t) => {
  const app = setup(t)
  const periods = cloudRoute(app, period, 'list').defer()
  app.launch(homeRoute)
  await app.settle()
  app.wx.navigateTo({ url: editUrl(period, { startDate: '2026-09-10', endDate: '2026-09-14' }) })
  await app.settle()
  const page = app.currentPage
  assert.deepEqual(lists(app), ['periods', 'memories'], 'the editor reads nothing of its own')
  assert.equal(page.data.periodDayCountText, '共 5 天')
  assert.equal(page.data.periodLengthHint, '', 'no history yet: the default 5 days')
  periods.resolve({ code: 0, data: [
    { _id: 'old1', startDate: '2026-05-01', endDate: '2026-05-03' },
    { _id: 'old2', startDate: '2026-06-01', endDate: '2026-06-03' }
  ] })
  await app.settle()
  assert.equal(page.data.periodLengthHint, '比你通常的 3 天长，确认一下结束日？')
  assert.deepEqual(lists(app), ['periods', 'memories'])
})

test('period: periods this device cannot read leave the default length and no overlap question', async (t) => {
  const app = setup(t)
  periodsUnread(app)
  const { page } = await openEditor(app, period, { startDate: '2026-09-03', endDate: '2026-09-09' })
  assert.deepEqual(lists(app), ['periods', 'memories', 'periods', 'memories'], 'opening asks the shared records once')
  assert.equal(page.data.periodLengthHint, '比你通常的 5 天长，确认一下结束日？')
  const saved = { _id: 'saved', ...period.payload, startDate: '2026-09-03', endDate: '2026-09-09', status: 'known-end', duration: 7 }
  cloudRoute(app, period, 'add').reply({ code: 0, record: saved })
  await app.dispatch(page, 'save')
  await app.settle()
  assert.deepEqual(lists(app).slice(4), ['periods', 'memories'], 'saving asks the shared records once more')
  assert.deepEqual(app.wx.modals, [])
  assert.deepEqual(writes(app).map(call => call.action), ['add'])
  assert.equal(page.data.submitted, true)
})

test('period: a period saved here and not yet confirmed by a list counts for the next editor', async (t) => {
  const app = setup(t)
  const { home, page } = await openEditor(app, period, { startDate: '2026-09-10', endDate: '2026-09-12' })
  const saved = { _id: 'local', ...period.payload, startDate: '2026-09-10', endDate: '2026-09-12', status: 'known-end', duration: 3 }
  cloudRoute(app, period, 'add').reply({ code: 0, record: saved })
  await app.dispatch(page, 'save')
  const refresh = cloudRoute(app, period, 'list').defer()
  await app.advance(1000)
  assert.equal(app.currentPage, home)
  app.wx.navigateTo({ url: editUrl(period, { startDate: '2026-09-11', endDate: '2026-09-15' }) })
  await app.settle()
  const next = app.currentPage
  assert.equal(next.data.periodLengthHint, '比你通常的 3 天长，确认一下结束日？')
  const saving = app.dispatch(next, 'save')
  await app.settle()
  assert.equal(next.data.confirmationTitle, '这一天已有经期')
  assert.deepEqual(app.wx.modals, [])
  await app.dispatch(next, 'onConfirmationAction', dataset({ action: 'edit' }))
  await app.advance(200)
  await saving
  await app.settle()
  assert.equal(app.currentPage.data.id, 'local')
  assert.deepEqual(writes(app).map(call => call.action), ['add'])
  refresh.resolve({ code: 0, data: [saved] })
  await app.flush()
})

test('period: a save in the editor opened through the overlap question reaches home before any refresh', async (t) => {
  const app = setup(t)
  const existing = { _id: 'covered', startDate: '2026-09-01', endDate: '2026-09-05', status: 'known-end' }
  cloudRoute(app, period, 'list').reply({ code: 0, data: [existing] })
  const { home, page } = await openEditor(app, period, { startDate: '2026-09-03' })
  const saving = app.dispatch(page, 'save')
  await app.settle()
  assert.equal(page.data.confirmationTitle, '这一天已有经期')
  assert.deepEqual(app.wx.modals, [])
  await app.dispatch(page, 'onConfirmationAction', dataset({ action: 'edit' }))
  await app.advance(200)
  await saving
  await app.settle()
  const owner = app.currentPage
  assert.equal(owner.data.id, 'covered')
  await changeEditorDate(app, owner, 'onEndChange', '2026-09-07')
  cloudRoute(app, period, 'update').reply({ code: 0, record: { ...existing, endDate: '2026-09-07' } })
  await app.dispatch(owner, 'save')
  assert.equal(cell(home, '2026-09-07').isPeriod, true)
  assert.equal(app.storage.recordTabSegment, 'period')
  assert.deepEqual(lists(app), ['periods', 'memories'], 'only the first home load has read')
})

test('period: delete confirmation describes the saved record summary and date rather than unsaved draft edits', async (t) => {
  await t.test('known-end with flow, symptoms, legacy note and paired room omits note and author', async (t) => {
    const app = setup(t)
    const saved = {
      _id: 'p-rich',
      startDate: '2026-09-15',
      endDate: '2026-09-18',
      status: 'known-end',
      flow: 'heavy',
      symptoms: ['cramps', 'tired'],
      note: '第一天喝了热姜茶，晚上早点休息舒服多了呀真好',
      createdByMe: true
    }
    cloudRoute(app, period, 'list').reply({ code: 0, data: [saved], roomStatus: 'paired' })
    const home = app.launch(homeRoute)
    await app.flush()
    await app.dispatch(home, 'onDayTap', dataset({ date: '2026-09-16' }))
    await app.dispatch(home, 'openSelectedDay')
    await app.settle()
    await app.dispatch(home, 'onDayRecordTap', dataset({ kind: 'period', id: 'p-rich' }))
    await app.settle()
    const page = app.currentPage

    await changeEditorDate(app, page, 'onEndChange', '2026-09-20')
    await app.dispatch(page, 'selectFlow', dataset({ value: 'light' }))
    await app.dispatch(page, 'toggleSymptom', dataset({ value: 'cramps' }))
    app.hide()
    app.show()

    const dismissals = [
      { name: 'cancel', run: () => app.dispatch(page, 'onConfirmationAction', dataset({ action: 'cancel' })) },
      { name: 'close', run: () => app.dispatch(page, 'onConfirmationClose') },
      { name: 'mask', run: () => app.dispatch(page, 'onConfirmationMask') },
      {
        name: 'drag',
        run: async () => {
          const currentTarget = { dataset: { sheet: 'confirmation' } }
          const touch = { identifier: 1, pageX: 100, pageY: 100 }
          app.dispatch(page, 'sheetDrag.touchStart', { currentTarget, touches: [touch] })
          app.dispatch(page, 'sheetDrag.touchMove', { currentTarget, touches: [{ ...touch, pageY: 220 }] })
          await app.advance(60)
          app.dispatch(page, 'sheetDrag.touchEnd', { currentTarget, changedTouches: [{ ...touch, pageY: 220 }] })
        }
      },
      { name: 'system back', run: () => app.dispatch(page, 'onSheetSystemBack') }
    ]

    for (const dismissal of dismissals) {
      const cancelled = app.dispatch(page, 'delete')
      await app.settle()
      assert.equal(page.data.confirmationTitle, '删除这条经期？')
      assert.equal(page.data.confirmationDateText, '9月15\u2060日\u20139月18\u2060日')
      assert.equal(
        page.data.confirmationContent,
        '4\xA0天 · 经量 量多 · 痛经、疲惫；删除后各同步设备都将移除这条记录'
      )
      assert.equal(page.data.confirmationHasDanger, true)
      assert.deepEqual(page.data.confirmationActions, [
        { id: 'confirm', text: '删除', kind: 'danger' },
        { id: 'cancel', text: '取消', kind: 'secondary' }
      ])

      await dismissal.run()
      await app.advance(200)
      await cancelled
      assert.deepEqual(writes(app), [], `${dismissal.name}: zero writes`)
      assert.equal(page.data.endDate, '2026-09-20')
      assert.equal(page.data.flow, 'light')
      assert.equal(page.data.note, undefined)
      assert.equal(JSON.parse(app.storage[draftKey(period, 'p-rich')]).flow, 'light')
      assert.equal(JSON.parse(app.storage[draftKey(period, 'p-rich')]).note, undefined)
      assert.equal(cell(home, '2026-09-16').isPeriod, true)
    }
  })

  await t.test('ongoing, unknown-end and completion intent describe the saved period status without unsaved prefilled end', async (t) => {
    for (const scenario of [
      { name: 'ongoing', options: { id: 'p-on', startDate: '2026-09-18', status: 'ongoing' }, dateText: '9月18\u2060日', summary: '进行中' },
      { name: 'unknown-end', options: { id: 'p-uk', startDate: '2026-09-18', status: 'unknown-end' }, dateText: '9月18\u2060日', summary: '结束日期不详' },
      { name: 'complete intent', options: { id: 'p-cmp', startDate: '2026-09-18', endDate: '2026-09-20', status: 'known-end', intent: 'complete' }, dateText: '9月18\u2060日', summary: '进行中' }
    ]) {
      await t.test(scenario.name, async (t) => {
        const app = setup(t)
        const { page } = await openEditor(app, period, scenario.options)
        const cancelled = app.dispatch(page, 'delete')
        await app.settle()
        assert.equal(page.data.confirmationDateText, scenario.dateText)
        assert.equal(page.data.confirmationContent, `${scenario.summary}；删除后各同步设备都将移除这条记录`)
        await app.dispatch(page, 'onConfirmationAction', dataset({ action: 'cancel' }))
        await app.advance(200)
        await cancelled
        assert.deepEqual(writes(app), [])
      })
    }
  })
})

test('memory: delete confirmation shows saved date and neutral consequence while keeping unsaved date draft on cancel', async (t) => {
  const app = setup(t)
  const saved = {
    _id: 'm-rich',
    date: '2026-09-16',
    note: '历史遗留正文',
    createdByMe: false
  }
  const memory = records[1]
  cloudRoute(app, memory, 'list').reply({ code: 0, data: [saved], roomStatus: 'waiting' })
  const { home, page } = await openEditor(app, memory, { id: saved._id, date: saved.date })

  await changeEditorDate(app, page, 'onDateChange', '2026-09-19')
  app.hide()
  app.show()

  const cancelled = app.dispatch(page, 'delete')
  await app.settle()
  assert.equal(page.data.confirmationTitle, '删除这条欢乐时光？')
  assert.equal(page.data.confirmationDateText, '9月16\u2060日')
  assert.equal(page.data.confirmationContent, '删除后各同步设备都将移除这条记录')
  assert.equal(page.data.confirmationHasDanger, true)
  assert.deepEqual(page.data.confirmationActions, [
    { id: 'confirm', text: '删除', kind: 'danger' },
    { id: 'cancel', text: '取消', kind: 'secondary' }
  ])

  await app.dispatch(page, 'onConfirmationAction', dataset({ action: 'cancel' }))
  await app.advance(200)
  await cancelled
  assert.deepEqual(writes(app), [])
  assert.equal(page.data.date, '2026-09-19')
  assert.equal(page.data.note, undefined)
  assert.equal(JSON.parse(app.storage[draftKey(memory, 'm-rich')]).date, '2026-09-19')
  assert.equal(cell(home, '2026-09-16').isMemory, true)
})

test('memory: delete confirmation includes same-day sequence from shared records without cloud reads, omits note and author, and cancels cleanly across all dismissals', async (t) => {
  const app = setup(t)
  const memory = records[1]
  const m1 = { _id: 'm-1', date: '2026-09-12', createdByMe: true }
  const m2 = { _id: 'm-2', date: '2026-09-12', createdByMe: false }
  const m3 = { _id: 'm-3', date: '2026-09-10', createdByMe: true }
  cloudRoute(app, memory, 'list').reply({ code: 0, data: [m1, m2, m3], roomStatus: 'paired' })
  const tab = app.launch(tabRoute)
  await app.flush()
  await app.dispatch(tab, 'selectSegment', dataset({ segment: 'memory' }))
  const listsBeforeOpen = lists(app).length

  await app.dispatch(tab, 'editMemory', dataset({ id: 'm-2' }))
  await app.settle()
  const page = app.currentPage
  await changeEditorDate(app, page, 'onDateChange', '2026-09-19')

  const dismissals = [
    { name: 'cancel', run: () => app.dispatch(page, 'onConfirmationAction', dataset({ action: 'cancel' })) },
    { name: 'close', run: () => app.dispatch(page, 'onConfirmationClose') },
    { name: 'mask', run: () => app.dispatch(page, 'onConfirmationMask') },
    {
      name: 'drag',
      run: async () => {
        const currentTarget = { dataset: { sheet: 'confirmation' } }
        const touch = { identifier: 1, pageX: 100, pageY: 100 }
        app.dispatch(page, 'sheetDrag.touchStart', { currentTarget, touches: [touch] })
        app.dispatch(page, 'sheetDrag.touchMove', { currentTarget, touches: [{ ...touch, pageY: 220 }] })
        await app.advance(60)
        app.dispatch(page, 'sheetDrag.touchEnd', { currentTarget, changedTouches: [{ ...touch, pageY: 220 }] })
      }
    },
    { name: 'system back', run: () => app.dispatch(page, 'onSheetSystemBack') }
  ]

  for (const dismissal of dismissals) {
    const pending = app.dispatch(page, 'delete')
    await app.settle()
    assert.equal(lists(app).length, listsBeforeOpen, `${dismissal.name}: opening delete confirmation reads no cloud list`)
    assert.equal(page.data.confirmationTitle, '删除这条欢乐时光？')
    assert.equal(page.data.confirmationDateText, '9月12\u2060日 · 第 2\xA0次')
    assert.equal(page.data.confirmationContent, '删除后各同步设备都将移除这条记录')
    assert.equal(page.data.confirmationHasDanger, true)
    await dismissal.run()
    await app.advance(200)
    await pending
    assert.equal(page.data.confirmationMounted, false, `${dismissal.name}: confirmation closes`)
    assert.equal(page.data.pageObscured, false, `${dismissal.name}: background restores`)
    assert.deepEqual(writes(app), [], `${dismissal.name}: zero writes`)
    assert.equal(page.data.date, '2026-09-19', `${dismissal.name}: preserves unsaved date`)
  }

  await app.dispatch(page, 'goBack')
  await app.flush()
  const listsAfterReturn = lists(app).length

  await app.dispatch(tab, 'editMemory', dataset({ id: 'm-1' }))
  await app.settle()
  const firstPage = app.currentPage
  const firstPending = app.dispatch(firstPage, 'delete')
  await app.settle()
  assert.equal(lists(app).length, listsAfterReturn)
  assert.equal(firstPage.data.confirmationDateText, '9月12\u2060日 · 第 1\xA0次')
  assert.equal(firstPage.data.confirmationContent, '删除后各同步设备都将移除这条记录')
  await app.dispatch(firstPage, 'onConfirmationAction', dataset({ action: 'cancel' }))
  await app.advance(200)
  await firstPending

  await app.dispatch(firstPage, 'goBack')
  await app.flush()
  await app.dispatch(tab, 'editMemory', dataset({ id: 'm-3' }))
  await app.settle()
  const singlePage = app.currentPage
  const singlePending = app.dispatch(singlePage, 'delete')
  await app.settle()
  assert.equal(singlePage.data.confirmationDateText, '9月10\u2060日')
  assert.equal(singlePage.data.confirmationContent, '删除后各同步设备都将移除这条记录')
  await app.dispatch(singlePage, 'onConfirmationAction', dataset({ action: 'cancel' }))
  await app.advance(200)
  await singlePending
  assert.deepEqual(writes(app), [])
})

test('memory: moving a record date onto an occupied date saves without overlap confirmation, updates both dates and prunes the emptied month', async (t) => {
  const app = setup(t)
  const memory = records[1]
  const mTarget = { _id: 'm-target', date: '2026-09-12', createdByMe: true }
  const mMove = { _id: 'm-move', date: '2026-08-10', createdByMe: false }
  const mJuly = { _id: 'm-july', date: '2026-07-05', createdByMe: true }
  const moved = { ...mMove, date: '2026-09-12' }
  cloudRoute(app, memory, 'list').reply({ code: 0, data: [mTarget, mMove, mJuly], roomStatus: 'paired' })

  const home = app.launch(homeRoute)
  await app.flush()
  await app.dispatch(home, 'onDayTap', dataset({ date: '2026-09-12' }))
  await app.settle()
  assert.equal(cell(home, '2026-09-12').isMemory, true)
  assert.equal(app.rendered(home).selectedDaySummary, '欢乐时光 1\xA0条')
  await app.dispatch(home, 'prevMonth')
  await app.settle()
  assert.equal(cell(home, '2026-08-10').isMemory, true)

  app.wx.switchTab({ url: tabRoute })
  await app.flush()
  const tab = app.currentPage
  await app.dispatch(tab, 'selectSegment', dataset({ segment: 'memory' }))
  await app.settle()
  assert.deepEqual(app.rendered(tab).memoryGroups.map(group => [group.key, group.expanded]), [
    ['2026-09', true],
    ['2026-08', false],
    ['2026-07', false]
  ])
  // Collapse target month and expand old month to verify auto-expand + empty-month pruning under manual choices.
  await app.dispatch(tab, 'toggleMonth', dataset({ key: '2026-09' }))
  await app.dispatch(tab, 'toggleMonth', dataset({ key: '2026-08' }))
  await app.settle()
  assert.deepEqual(app.rendered(tab).memoryGroups.map(group => [group.key, group.expanded]), [
    ['2026-09', false],
    ['2026-08', true],
    ['2026-07', false]
  ])

  await app.dispatch(tab, 'editMemory', dataset({ id: 'm-move' }))
  await app.settle()
  const editor = app.currentPage
  assert.equal(editor.data.isEdit, true)
  assert.equal(editor.data.date, '2026-08-10')
  assert.equal(editor.data.authorLabel, undefined)
  assert.equal(editor.data.memorySequenceNotice, '单次日期打点')

  await changeEditorDate(app, editor, 'onDateChange', '2026-09-12')
  cloudRoute(app, memory, 'update').reply({ code: 0, record: moved })
  await app.dispatch(editor, 'save')
  assert.equal(editor.data.confirmationMounted, false, 'moving memory onto an occupied date has no overlap confirmation')
  assert.deepEqual(app.wx.modals, [])
  assert.deepEqual(writes(app).map(call => [call.action, call.id, call.data]), [
    ['update', 'm-move', { date: '2026-09-12' }]
  ])
  assert.equal(editor.data.submitted, true)
  assert.equal(app.wx.toasts.at(-1).title, '已记录')

  cloudRoute(app, memory, 'list').reply({ code: 0, data: [mTarget, moved, mJuly], roomStatus: 'paired' })
  await app.advance(1000)
  await app.flush()
  assert.equal(app.currentPage, tab)
  const tabView = app.rendered(tab)
  assert.equal(tabView.segment, 'memory')
  assert.deepEqual(tabView.memoryGroups.map(group => [group.key, group.expanded]), [
    ['2026-09', true],
    ['2026-07', false]
  ])
  assert.deepEqual(
    tabView.memoryGroups[0].records.map(row => [row._id, row.sequenceLabel]),
    [
      ['m-target', '第 1\xA0次'],
      ['m-move', '第 2\xA0次']
    ]
  )

  // Opening the moved record for delete now shows its updated same-day sequence on 9月12日.
  await app.dispatch(tab, 'editMemory', dataset({ id: 'm-move' }))
  await app.settle()
  const movedEditor = app.currentPage
  assert.equal(movedEditor.data.memorySequenceNotice, '当天第 2\xA0次')
  const cancelDelete = app.dispatch(movedEditor, 'delete')
  await app.settle()
  assert.equal(movedEditor.data.confirmationDateText, '9月12\u2060日 · 第 2\xA0次')
  assert.equal(movedEditor.data.confirmationContent, '删除后各同步设备都将移除这条记录')
  await app.dispatch(movedEditor, 'onConfirmationAction', dataset({ action: 'cancel' }))
  await app.advance(200)
  await cancelDelete
  await app.dispatch(movedEditor, 'goBack')
  await app.flush()

  app.wx.switchTab({ url: homeRoute })
  await app.flush()
  assert.equal(app.rendered(home).year, 2026)
  assert.equal(app.rendered(home).month, 7)
  assert.equal(cell(home, '2026-08-10').isMemory, false, 'emptied old date clears its heart')
  await app.dispatch(home, 'nextMonth')
  await app.settle()
  assert.equal(cell(home, '2026-09-12').isMemory, true)
  await app.dispatch(home, 'onDayTap', dataset({ date: '2026-09-12' }))
  await app.settle()
  assert.equal(app.rendered(home).selectedDaySummary, '欢乐时光 2\xA0条')
})

test('edit pages guard save and delete against re-entry while confirmation, date picker, or save is active', async (t) => {
  for (const spec of records) {
    await t.test(spec.kind, async (t) => {
      const app = setup(t)
      const existing = { _id: 'guarded', ...(spec.editFields || spec.fields) }
      const editVal = spec.kind === 'period' ? 'heavy' : '2026-09-18'
      cloudRoute(app, spec, 'list').reply({ code: 0, data: [existing] })
      const { page } = await openEditor(app, spec, { id: existing._id, ...(spec.editFields || spec.fields) })
      await applyEdit(app, page, spec, editVal)

      // 1. Confirmation sheet mounted (open and leaving): save must be synchronously blocked.
      const cancelDelete = app.dispatch(page, 'delete', { timeStamp: 100 })
      await app.settle()
      assert.equal(page.data.confirmationMounted, true)
      assert.equal(page.data.confirmationPhase, 'open')
      assert.equal(app.dispatch(page, 'save', { timeStamp: 120 }), undefined, 'save is blocked while confirmation is open')
      assert.equal(page.data.saving, false)
      assert.deepEqual(writes(app), [])

      await app.dispatch(page, 'onConfirmationAction', { timeStamp: 130, ...dataset({ action: 'cancel' }) })
      assert.equal(page.data.confirmationPhase, 'leaving')
      assert.equal(page.data.confirmationMounted, true)
      assert.equal(app.dispatch(page, 'save', { timeStamp: 140 }), undefined, 'save stays blocked while confirmation is leaving')
      assert.deepEqual(writes(app), [])
      await app.advance(200)
      await cancelDelete
      assert.equal(page.data.confirmationMounted, false)

      // 2. Date picker mounted: both save and delete must be synchronously blocked.
      const openDateHandler = spec.kind === 'period' ? 'openStartDatePicker' : 'openMemoryDatePicker'
      await app.dispatch(page, openDateHandler, { timeStamp: 200 })
      await app.settle()
      assert.equal(page.data.datePickerMounted, true)
      assert.equal(app.dispatch(page, 'save', { timeStamp: 210 }), undefined, 'save is blocked while date picker is mounted')
      assert.equal(app.dispatch(page, 'delete', { timeStamp: 220 }), undefined, 'delete is blocked while date picker is mounted')
      assert.equal(page.data.confirmationMounted, false)
      assert.deepEqual(writes(app), [])
      await app.dispatch(page, 'onDatePickerClose', { timeStamp: 230 })
      await app.advance(200)
      assert.equal(page.data.datePickerMounted, false)

      // 3. Save in flight: repeated save and concurrent delete must be synchronously blocked.
      const pending = cloudRoute(app, spec, 'update').defer()
      const saving = app.dispatch(page, 'save', { timeStamp: 300 })
      await app.settle()
      assert.equal(page.data.saving, true)
      assert.equal(app.dispatch(page, 'save', { timeStamp: 310 }), undefined, 'repeated save is blocked while saving')
      assert.equal(app.dispatch(page, 'delete', { timeStamp: 320 }), undefined, 'delete is blocked while saving')
      assert.equal(page.data.confirmationMounted, false)
      assert.equal(writes(app).length, 1)

      // Positive control: the single in-flight save completes cleanly.
      pending.resolve({ code: 0, record: { _id: existing._id, ...spec.payload, [spec.editField]: editVal } })
      await saving
      assert.equal(page.data.saving, false)
      assert.equal(page.data.submitted, true)
      assert.equal(writes(app).length, 1)
    })
  }
})

test('edit pages scroll to the first invalid field on failed save and only re-check already-shown errors while editing', async (t) => {
  await t.test('period: scrolls to first invalid field in order and defers new errors until save', async (t) => {
    const app = setup(t)
    const { page } = await openEditor(app, period, { startDate: '2026-09-10' })
    await app.dispatch(page, 'save')
    await app.settle()
    assert.deepEqual(page.data.fieldErrors, { endDate: '请选择结束日期；还没结束可以选「进行中」' })
    assert.deepEqual(app.platformCalls.pageScrollTo.at(-1), {
      selector: '#field-endDate',
      offsetTop: -page.data.navBarHeight,
      duration: 0
    })

    // Editing another field to an invalid value before save must not introduce a new error yet.
    page.onStartChange(value('2026-09-25'))
    assert.deepEqual(page.data.fieldErrors, { endDate: '请选择结束日期；还没结束可以选「进行中」' })

    // Saving now surfaces both errors and scrolls to the first invalid field (startDate).
    await app.dispatch(page, 'save')
    await app.settle()
    assert.deepEqual(page.data.fieldErrors, {
      startDate: '开始日期不能晚于今天',
      endDate: '请选择结束日期；还没结束可以选「进行中」'
    })
    assert.deepEqual(app.platformCalls.pageScrollTo.at(-1), {
      selector: '#field-startDate',
      offsetTop: -page.data.navBarHeight,
      duration: 0
    })

    // Fixing startDate clears only startDate's shown error while retaining endDate's error.
    page.onStartChange(value('2026-09-15'))
    assert.deepEqual(page.data.fieldErrors, { endDate: '请选择结束日期；还没结束可以选「进行中」' })
    assert.deepEqual(writes(app), [])
  })

  await t.test('memory: defers error until save, scrolls to #field-date, and clears on valid edit', async (t) => {
    const app = setup(t)
    const memory = records[1]
    const { page } = await openEditor(app, memory, { date: '2026-09-20' })
    page.onDateChange(value('2026-09-25'))
    assert.deepEqual(page.data.fieldErrors, {})

    await app.dispatch(page, 'save')
    await app.settle()
    assert.deepEqual(page.data.fieldErrors, { date: '日期不能晚于今天' })
    assert.deepEqual(app.platformCalls.pageScrollTo.at(-1), {
      selector: '#field-date',
      offsetTop: -page.data.navBarHeight,
      duration: 0
    })

    page.onDateChange(value('2026-09-19'))
    assert.deepEqual(page.data.fieldErrors, {})
    assert.deepEqual(writes(app), [])
  })
})

test('edit pages block openEditDatePicker while pageHidden, deleting, or submitted while preserving leaving-reversal', async (t) => {
  for (const [spec, openHandler] of [
    [period, 'openStartDatePicker'],
    [records[1], 'openMemoryDatePicker']
  ]) {
    await t.test(spec.kind, async (t) => {
      const app = setup(t)
      const existing = { _id: 'picker-guard', ...spec.fields }
      cloudRoute(app, spec, 'list').reply({ code: 0, data: [existing] })
      const { page } = await openEditor(app, spec, { id: existing._id, ...spec.fields })

      // 1. pageHidden blocks opening the date picker.
      app.hide()
      assert.equal(page.data.pageHidden, true)
      await app.dispatch(page, openHandler, { timeStamp: 100 })
      assert.equal(page.data.datePickerMounted, false, 'pageHidden must block openEditDatePicker')
      app.show()
      await app.settle()

      // 2. leaving-reversal still works when foreground and idle.
      await app.dispatch(page, openHandler, { timeStamp: 150 })
      await app.settle()
      assert.equal(page.data.datePickerPhase, 'open')
      await app.dispatch(page, 'onDatePickerClose', { timeStamp: 160 })
      assert.equal(page.data.datePickerPhase, 'leaving')
      await app.dispatch(page, openHandler, { timeStamp: 170 })
      assert.equal(page.data.datePickerPhase, 'open', 'leaving reversal remains allowed')
      await app.dispatch(page, 'onDatePickerClose', { timeStamp: 180 })
      await app.advance(200)
      assert.equal(page.data.datePickerMounted, false)

      // 3. deleting in flight blocks opening the date picker.
      const removePending = cloudRoute(app, spec, 'remove').defer()
      const deleting = app.dispatch(page, 'delete', { timeStamp: 200 })
      await app.settle()
      await app.dispatch(page, 'onConfirmationAction', { timeStamp: 210, ...dataset({ action: 'confirm' }) })
      await app.advance(200)
      await app.settle()
      assert.equal(page.data.deleting, true)
      await app.dispatch(page, openHandler, { timeStamp: 220 })
      assert.equal(page.data.datePickerMounted, false, 'deleting must block openEditDatePicker')
      removePending.reject(new Error('abort delete'))
      cloudRoute(app, spec, 'list').replyOnce({ code: 0, data: [existing] })
      await app.settle()
      if (app.wx.modals.length) app.respond('showModal', app.wx.modals.length - 1, { confirm: true })
      await deleting
      await app.settle()
      assert.equal(page.data.deleting, false)

      // 4. submitted (awaiting navigateBack) blocks opening the date picker.
      const submitVal = spec.kind === 'period' ? 'heavy' : '2026-09-18'
      await applyEdit(app, page, spec, submitVal)
      cloudRoute(app, spec, 'update').replyOnce({ code: 0, record: { _id: existing._id, ...spec.payload, [spec.editField]: submitVal } })
      await app.dispatch(page, 'save', { timeStamp: 300 })
      assert.equal(page.data.submitted, true)
      await app.dispatch(page, openHandler, { timeStamp: 310 })
      assert.equal(page.data.datePickerMounted, false, 'submitted must block openEditDatePicker')
    })
  }
})

test('memory count stepper: new mode defaults to 1, enforces 1..9 bounds, persists and restores room+date drafts, ignores legacy note-only drafts, and discards back to 1', async (t) => {
  const memory = records[1]
  const key = draftKey(memory, 'new')
  const app = setup(t)
  const { page } = await openEditor(app, memory, { date: '2026-09-20' })

  assert.equal(page.data.isEdit, false)
  assert.equal(page.data.count, 1)
  assert.equal(page.data.note, undefined)
  assert.equal(page.data.authorLabel, undefined)
  assert.equal(page.data.noteFocused, undefined)
  assert.equal(page.data.keyboardHeight, undefined)
  assert.equal(page.data.noteCountText, undefined)
  assert.equal(page.data.memorySequenceNotice, '')

  // Lower bound: decreasing at 1 is a no-op.
  await app.dispatch(page, 'decreaseCount')
  assert.equal(page.data.count, 1)

  // Step up to 9 and clamp at upper bound 9.
  for (let expected = 2; expected <= 9; expected += 1) {
    await app.dispatch(page, 'increaseCount')
    assert.equal(page.data.count, expected)
  }
  await app.dispatch(page, 'increaseCount')
  assert.equal(page.data.count, 9)

  // Step down to 3 and leave to persist { roomCode, date, count }.
  for (let i = 0; i < 6; i += 1) await app.dispatch(page, 'decreaseCount')
  assert.equal(page.data.count, 3)
  await app.dispatch(page, 'goBack')
  await app.settle()
  assert.deepEqual(JSON.parse(app.storage[key]), { roomCode: 'ROOM01', date: '2026-09-20', count: 3 })

  // Different date does not claim 2026-09-20's draft.
  app.wx.navigateTo({ url: editUrl(memory, { date: '2026-09-18' }) })
  await app.settle()
  assert.equal(app.currentPage.data.draftRestored, false)
  assert.equal(app.currentPage.data.count, 1)
  await app.dispatch(app.currentPage, 'goBack')
  await app.settle()

  // Same room + date restores count and discards cleanly back to initial date and 1.
  app.wx.navigateTo({ url: editUrl(memory, { date: '2026-09-20' }) })
  await app.settle()
  const restored = app.currentPage
  assert.equal(restored.data.draftRestored, true)
  assert.equal(restored.data.count, 3)
  await app.dispatch(restored, 'discardDraft')
  assert.equal(restored.data.draftRestored, false)
  assert.equal(restored.data.date, '2026-09-20')
  assert.equal(restored.data.count, 1)
  assert.equal(app.storage[key], undefined)
  await app.dispatch(restored, 'goBack')
  await app.settle()

  // Legacy local draft containing only retired note is ignored.
  app.wx.setStorageSync(key, JSON.stringify({ roomCode: 'ROOM01', date: '2026-09-20', note: '旧版文字草稿' }))
  app.wx.navigateTo({ url: editUrl(memory, { date: '2026-09-20' }) })
  await app.settle()
  assert.equal(app.currentPage.data.draftRestored, false)
  assert.equal(app.currentPage.data.count, 1)
  assert.equal(app.currentPage.data.note, undefined)
  await app.dispatch(app.currentPage, 'goBack')
  await app.settle()

  // Legacy mixed draft with count > 1 restores only structured date & count without note.
  app.wx.setStorageSync(key, JSON.stringify({ roomCode: 'ROOM01', date: '2026-09-20', count: 4, note: '旧版混合' }))
  app.wx.navigateTo({ url: editUrl(memory, { date: '2026-09-20' }) })
  await app.settle()
  assert.equal(app.currentPage.data.draftRestored, true)
  assert.equal(app.currentPage.data.count, 4)
  assert.equal(app.currentPage.data.note, undefined)
})

test('memory multi-count save: count=1 sends date-only payload with 已记录 toast and preserves synced/unsynced timeout read-back', async (t) => {
  const memory = records[1]

  await t.test('normal single add sends { date } only and toasts 已记录', async (t) => {
    const app = setup(t)
    const { home, page } = await openEditor(app, memory, { date: '2026-09-20' })
    const saved = { _id: 'm-single', date: '2026-09-20', createdByMe: true }
    cloudRoute(app, memory, 'add').replyOnce({ code: 0, record: saved })
    cloudRoute(app, memory, 'list').reply({ code: 0, data: [saved] })
    await app.dispatch(page, 'save')
    assert.deepEqual(writes(app), [{ action: 'add', collection: 'memories', id: '', roomCode: 'ROOM01', data: { date: '2026-09-20' } }])
    assert.deepEqual(app.wx.toasts.at(-1), { title: '已记录', icon: 'none' })
    assert.equal(app.platformCalls.vibrateShort.length, 1)
    assert.equal(page.data.submitted, true)
    assert.equal(cell(home, '2026-09-20').isMemory, true)
    assert.equal(cell(home, '2026-09-20').memoryCountLabel, '')
    assert.match(cell(home, '2026-09-20').ariaLabel, /欢乐时光/)
    await app.advance(1000)
    assert.equal(app.currentPage, home)
    assert.equal(cell(home, '2026-09-20').isMemory, true)
  })

  await t.test('synced single add timeout reconciles unique new record to success', async (t) => {
    const app = setup(t)
    const existing = { _id: 'm-old', date: '2026-09-20', createdByMe: true }
    const reconciled = { _id: 'm-reconciled', date: '2026-09-20', createdByMe: true }
    cloudRoute(app, memory, 'list').reply({ code: 0, data: [existing] })
    const { home, page } = await openEditor(app, memory, { date: '2026-09-20' })
    cloudRoute(app, memory, 'add').reject(new Error('timeout'))
    cloudRoute(app, memory, 'list').reply({ code: 0, data: [existing, reconciled] })
    await app.dispatch(page, 'save')
    assert.equal(page.data.submitted, true)
    assert.equal(app.wx.modals.length, 0)
    assert.equal(cell(home, '2026-09-20').memoryCountLabel, '2')
    assert.match(cell(home, '2026-09-20').ariaLabel, /欢乐时光 2\xA0条/)
    await app.advance(1000)
    assert.equal(app.currentPage, home)
    assert.equal(cell(home, '2026-09-20').memoryCountLabel, '2')
  })

  await t.test('unsynced single add timeout stays conservative and never guesses success', async (t) => {
    const app = setup(t)
    cloudRoute(app, memory, 'list').reject(new Error('offline'))
    const { home, page } = await openEditor(app, memory, { date: '2026-09-20' })
    cloudRoute(app, memory, 'add').reject(new Error('timeout'))
    cloudRoute(app, memory, 'list').replyOnce({ code: 0, data: [{ _id: 'm-ambiguous', date: '2026-09-20', createdByMe: true }] })
    const saving = app.dispatch(page, 'save')
    await app.settle()
    assert.equal(page.data.submitted, false)
    assert.equal(app.wx.modals.at(-1).title, '保存失败')
    app.respond('showModal', app.wx.modals.length - 1, { confirm: true })
    await saving
    assert.equal(app.currentPage, page)
    assert.equal(cell(home, '2026-09-20').isMemory, false)
  })
})

test('memory multi-count save: count=3 writes 3 sequential independent memories, reconciles mid-batch timeout with rolling knownIds, disables stepper while saving, updates calendar & vinyl, and toasts 已记录 3 次', async (t) => {
  const memory = records[1]
  const app = setup(t)
  const existing = { _id: 'm-existing', date: '2026-09-15', createdByMe: true }
  const m1 = { _id: 'm-1', date: '2026-09-20', createdByMe: true }
  const m2 = { _id: 'm-2', date: '2026-09-20', createdByMe: true }
  const m3 = { _id: 'm-3', date: '2026-09-20', createdByMe: true }
  cloudRoute(app, memory, 'list').reply({ code: 0, data: [existing] })
  const { home, page } = await openEditor(app, memory, { date: '2026-09-20' })

  await app.dispatch(page, 'increaseCount')
  await app.dispatch(page, 'increaseCount')
  assert.equal(page.data.count, 3)

  const addRoute = cloudRoute(app, memory, 'add')
  const step1 = addRoute.defer()
  const step2 = addRoute.defer()
  addRoute.replyOnce({ code: 0, record: m3 })

  const saving = app.dispatch(page, 'save')
  await app.settle()

  // While saving: stepper buttons and repeated save are blocked.
  assert.equal(page.data.saving, true)
  assert.equal(writes(app).length, 1, 'sequential dispatch waits for step 1 before sending step 2')
  await app.dispatch(page, 'increaseCount')
  await app.dispatch(page, 'decreaseCount')
  assert.equal(page.data.count, 3)
  assert.equal(app.dispatch(page, 'save'), undefined)

  // Step 2 times out; rolling knownIds includes m-existing + m-1, uniquely identifying m-2!
  const listRoute = cloudRoute(app, memory, 'list')
  listRoute.replyOnce({ code: 0, data: [existing, m1, m2] })
  listRoute.reply({ code: 0, data: [existing, m1, m2, m3] })

  step1.resolve({ code: 0, record: m1 })
  await app.settle()
  assert.equal(writes(app).length, 2, 'step 2 dispatched only after step 1 resolved')
  assert.equal(cell(home, '2026-09-20').isMemory, true, 'step 1 immediately synced to calendar')
  step2.reject(new Error('timeout'))
  await saving
  await app.settle()

  assert.deepEqual(writes(app), [
    { action: 'add', collection: 'memories', id: '', roomCode: 'ROOM01', data: { date: '2026-09-20' } },
    { action: 'add', collection: 'memories', id: '', roomCode: 'ROOM01', data: { date: '2026-09-20' } },
    { action: 'add', collection: 'memories', id: '', roomCode: 'ROOM01', data: { date: '2026-09-20' } }
  ])
  assert.deepEqual(app.wx.toasts.at(-1), { title: '已记录 3 次', icon: 'none' })
  assert.equal(app.platformCalls.vibrateShort.length, 1)
  assert.equal(page.data.saving, false)
  assert.equal(page.data.submitted, true)
  assert.equal(app.wx.modals.length, 0)

  await app.advance(1000)
  assert.equal(app.currentPage, home)
  assert.equal(cell(home, '2026-09-20').memoryCountLabel, '3')
  assert.match(cell(home, '2026-09-20').ariaLabel, /欢乐时光 3\xA0条/)

  // Verify monthly recap & vinyl projection receive the updated 3-count day.
  await app.dispatch(home, 'openMonthlyRecap', dataset({ revision: home.data.recapEntryRevision }))
  await app.settle()
  assert.equal(home.data.monthlyRecap.memoryCount, 4)
  assert.deepEqual(home.recapContent().vinyl.hearts, [{ day: 15, count: 1 }, { day: 20, count: 3 }])
})

test('memory multi-count save: step 2 failure stops step 3, keeps step 1, updates count to remaining 2, clears total draft, and retrying saves only remaining 2 without duplicates', async (t) => {
  const memory = records[1]
  const key = draftKey(memory, 'new')

  for (const mode of ['save-not-applied', 'unconfirmed-timeout']) {
    await t.test(mode, async (t) => {
      const app = setup(t)
      const { home, page } = await openEditor(app, memory, { date: '2026-09-20' })
      await app.dispatch(page, 'increaseCount')
      await app.dispatch(page, 'increaseCount')
      assert.equal(page.data.count, 3)
      // Persist total-count draft (count=3) via hide before saving.
      app.hide()
      app.show()
      assert.deepEqual(JSON.parse(app.storage[key]), { roomCode: 'ROOM01', date: '2026-09-20', count: 3 })

      // Step 1 succeeds; step 2 fails.
      const m1 = { _id: 'm-step1', date: '2026-09-20', createdByMe: true }
      const m2 = { _id: 'm-step2', date: '2026-09-20', createdByMe: true }
      const m3 = { _id: 'm-step3', date: '2026-09-20', createdByMe: true }
      const addRoute = cloudRoute(app, memory, 'add')
      addRoute.replyOnce({ code: 0, record: m1 })
      const step2 = addRoute.defer()
      if (mode === 'save-not-applied') {
        cloudRoute(app, memory, 'list').replyOnce({ code: 0, data: [m1] })
      } else {
        cloudRoute(app, memory, 'list').reject(new Error('list offline'))
      }

      const firstAttempt = app.dispatch(page, 'save')
      await app.settle()
      assert.equal(writes(app).length, 2, 'step 2 is in flight after step 1 succeeded')
      step2.reject(new Error('network blip'))
      await app.settle()

      // Step 3 was NEVER dispatched; step 1 is preserved in Home; total-count draft cleared; form shows remaining 2.
      assert.equal(writes(app).length, 2, 'must stop immediately after step 2 fails and never dispatch step 3')
      assert.equal(cell(home, '2026-09-20').isMemory, true, 'step 1 remains synced without rollback')
      assert.equal(cell(home, '2026-09-20').memoryCountLabel, '')
      assert.match(cell(home, '2026-09-20').ariaLabel, /欢乐时光/)
      assert.equal(app.storage[key], undefined, 'original total-count draft must be cleared immediately')
      assert.equal(page.data.count, 2, 'form count updated to remaining 2')
      assert.equal(page.data.draftRestored, false)
      assert.equal(page.data.saving, true, 'saving stays true while partial-failure modal awaits user dismissal')
      assert.equal(page.data.submitted, false)
      const modal = app.wx.modals.at(-1)
      assert.ok(modal, 'partial failure shows an explicit modal')
      assert.match(modal.content, /已记录 1 次，剩余 2 次未保存/)

      // While partial-failure modal is still open, stepper and date changes must be blocked.
      await app.dispatch(page, 'increaseCount')
      assert.equal(page.data.count, 2, 'increaseCount cannot mutate count during partial-failure modal')
      await app.dispatch(page, 'decreaseCount')
      assert.equal(page.data.count, 2, 'decreaseCount cannot mutate count during partial-failure modal')
      page.onDateChange(value('2026-09-18'))
      assert.equal(page.data.date, '2026-09-20', 'changeField cannot mutate date during partial-failure modal')

      app.respond('showModal', app.wx.modals.length - 1, { confirm: true })
      await firstAttempt
      assert.equal(page.data.saving, false, 'saving clears once partial-failure modal closes')
      assert.equal(app.currentPage, page)

      // Tapping Save again dispatches ONLY the remaining 2 adds without duplicating step 1.
      const retryAdd = cloudRoute(app, memory, 'add')
      retryAdd.replyOnce({ code: 0, record: m2 })
      retryAdd.replyOnce({ code: 0, record: m3 })
      cloudRoute(app, memory, 'list').reply({ code: 0, data: [m1, m2, m3] })
      await app.dispatch(page, 'save')
      assert.equal(writes(app).length, 4, 'only 2 additional adds dispatched on retry')
      assert.deepEqual(app.wx.toasts.at(-1), { title: '已记录 2 次', icon: 'none' })
      assert.equal(page.data.submitted, true)
      await app.advance(1000)
      assert.equal(app.currentPage, home)
      assert.equal(cell(home, '2026-09-20').memoryCountLabel, '3', 'exact total of 3 records with zero duplicates')
      assert.match(cell(home, '2026-09-20').ariaLabel, /欢乐时光 3\xA0条/)
    })
  }
})

test('memory multi-count save: unloading or switching Rooms mid-batch immediately stops dispatching remaining writes', async (t) => {
  const memory = records[1]
  const key = draftKey(memory, 'new')

  await t.test('unloading during step 1 stops steps 2 and 3 and clears original total-count draft', async (t) => {
    const app = setup(t)
    const { home, page } = await openEditor(app, memory, { date: '2026-09-20' })
    await app.dispatch(page, 'increaseCount')
    await app.dispatch(page, 'increaseCount')
    const step1 = cloudRoute(app, memory, 'add').defer()
    const saving = app.dispatch(page, 'save')
    await app.settle()
    await app.dispatch(page, 'goBack')
    await app.settle()
    assert.deepEqual(JSON.parse(app.storage[key]), { roomCode: 'ROOM01', date: '2026-09-20', count: 3 })

    step1.resolve({ code: 0, record: { _id: 'm-unload-1', date: '2026-09-20', createdByMe: true } })
    await saving
    await app.settle()

    assert.equal(writes(app).length, 1, 'must not dispatch step 2 or 3 after page unload')
    assert.equal(cell(home, '2026-09-20').isMemory, true)
    assert.match(cell(home, '2026-09-20').ariaLabel, /欢乐时光/)
    assert.equal(app.storage[key], undefined, 'total-count draft cleared after partial save on unload')
    assert.deepEqual(app.wx.toasts, [])
  })

  await t.test('switching Rooms after step 1 succeeds stops steps 2 and 3 without leaking to the new Room', async (t) => {
    const app = setup(t)
    const { page } = await openEditor(app, memory, { date: '2026-09-20' })
    await app.dispatch(page, 'increaseCount')
    await app.dispatch(page, 'increaseCount')
    const step1 = cloudRoute(app, memory, 'add').defer()
    const saving = app.dispatch(page, 'save')
    await app.settle()

    app.wx.setStorageSync('roomCode', 'ROOM02')
    step1.resolve({ code: 0, record: { _id: 'm-room-1', date: '2026-09-20', createdByMe: true } })
    await saving
    await app.settle()

    assert.equal(writes(app).length, 1, 'must not dispatch step 2 or 3 after Room switch')
    assert.deepEqual(writes(app).map(w => w.roomCode), ['ROOM01'])
  })
})

test('memory multi-count save: reopened same-day draft reconciles partial saved count when in-flight step fails before Page 2 saves (path A)', async (t) => {
  const memory = records[1]
  const key = draftKey(memory, 'new')
  const app = setup(t)
  const m1 = { _id: 'm-path-a-1', date: '2026-09-20', createdByMe: true }
  const m2 = { _id: 'm-path-a-2', date: '2026-09-20', createdByMe: true }
  const m3 = { _id: 'm-path-a-3', date: '2026-09-20', createdByMe: true }

  const { home, page: page1 } = await openEditor(app, memory, { date: '2026-09-20' })
  await app.dispatch(page1, 'increaseCount')
  await app.dispatch(page1, 'increaseCount')
  assert.equal(page1.data.count, 3)

  const addRoute = cloudRoute(app, memory, 'add')
  addRoute.replyOnce({ code: 0, record: m1 })
  const step2 = addRoute.defer()
  cloudRoute(app, memory, 'list').replyOnce({ code: 0, data: [m1] })

  const page1Save = app.dispatch(page1, 'save')
  await app.settle()
  assert.equal(writes(app).length, 2, 'step 1 succeeded and step 2 is in flight')

  // Leave Page 1 while step 2 is still in flight, then reopen same-day editor (Page 2).
  await app.dispatch(page1, 'goBack')
  await app.settle()
  assert.deepEqual(JSON.parse(app.storage[key]), { roomCode: 'ROOM01', date: '2026-09-20', count: 3 })

  app.wx.navigateTo({ url: editUrl(memory, { date: '2026-09-20' }) })
  await app.settle()
  const page2 = app.currentPage
  assert.equal(page2.data.draftRestored, true)
  assert.equal(page2.data.count, 3)

  // User taps save on Page 2 BEFORE step 2 settles, then step 2 fails with save-not-applied (non-cancelled).
  const page2Save = app.dispatch(page2, 'save')
  await app.settle()
  step2.reject(new Error('network blip'))
  await page1Save
  await app.settle()

  assert.equal(writes(app).length, 2, 'reconciling Page 1 must not dispatch new writes yet')
  assert.equal(app.storage[key], undefined, 'original count=3 draft must be cleared')
  assert.equal(page2.data.count, 2, 'Page 2 deducts savedCount=1 to remaining=2')
  assert.equal(page2.data.draftRestored, false)
  assert.equal(page2.data.saving, true, 'saving stays true while partial-saved modal awaits dismissal')
  const modal = app.wx.modals.at(-1)
  assert.ok(modal, 'partial-saved modal is presented')
  assert.match(modal.content, /已记录 1 次，剩余 2 次未保存/)

  app.respond('showModal', app.wx.modals.length - 1, { confirm: true })
  await page2Save
  assert.equal(page2.data.saving, false)

  // Retrying on Page 2 writes ONLY the remaining 2 records without duplicating m1.
  const retryAdd = cloudRoute(app, memory, 'add')
  retryAdd.replyOnce({ code: 0, record: m2 })
  retryAdd.replyOnce({ code: 0, record: m3 })
  cloudRoute(app, memory, 'list').reply({ code: 0, data: [m1, m2, m3] })
  await app.dispatch(page2, 'save')
  assert.equal(writes(app).length, 4, 'only 2 remaining adds dispatched on retry')
  assert.deepEqual(app.wx.toasts.at(-1), { title: '已记录 2 次', icon: 'none' })
  await app.advance(1000)
  assert.equal(app.currentPage, home)
  assert.equal(cell(home, '2026-09-20').memoryCountLabel, '3', 'exact total of 3 records with zero duplicates')
})

test('memory multi-count save: reopened same-day draft reconciles already-settled partial save before Page 2 taps save (path B)', async (t) => {
  const memory = records[1]
  const key = draftKey(memory, 'new')

  for (const settleKind of ['unloaded-stop', 'step2-failed']) {
    await t.test(settleKind, async (t) => {
      const app = setup(t)
      const m1 = { _id: `m-path-b-${settleKind}-1`, date: '2026-09-20', createdByMe: true }
      const m2 = { _id: `m-path-b-${settleKind}-2`, date: '2026-09-20', createdByMe: true }
      const m3 = { _id: `m-path-b-${settleKind}-3`, date: '2026-09-20', createdByMe: true }

      const { home, page: page1 } = await openEditor(app, memory, { date: '2026-09-20' })
      await app.dispatch(page1, 'increaseCount')
      await app.dispatch(page1, 'increaseCount')
      assert.equal(page1.data.count, 3)

      const addRoute = cloudRoute(app, memory, 'add')
      const deferred = settleKind === 'unloaded-stop'
        ? addRoute.defer()
        : (addRoute.replyOnce({ code: 0, record: m1 }), addRoute.defer())
      if (settleKind === 'step2-failed') {
        cloudRoute(app, memory, 'list').reject(new Error('list offline'))
      }

      const page1Save = app.dispatch(page1, 'save')
      await app.settle()

      // Unload Page 1 while in flight and open Page 2 BEFORE Page 1 settles.
      await app.dispatch(page1, 'goBack')
      await app.settle()
      app.wx.navigateTo({ url: editUrl(memory, { date: '2026-09-20' }) })
      await app.settle()
      const page2 = app.currentPage
      assert.equal(page2.data.draftRestored, true)
      assert.equal(page2.data.count, 3)

      // Page 1 settles BEFORE user taps save on Page 2.
      if (settleKind === 'unloaded-stop') {
        deferred.resolve({ code: 0, record: m1 })
      } else {
        deferred.reject(new Error('timeout'))
      }
      await page1Save
      await app.settle()
      const writesBeforePage2Tap = writes(app).length

      // Now user taps save on Page 2: must reconcile savedCount=1 instead of writing 3 duplicate records.
      const page2Save = app.dispatch(page2, 'save')
      await app.settle()

      assert.equal(writes(app).length, writesBeforePage2Tap, 'must not skip reconciliation and issue fresh writes')
      assert.equal(app.storage[key], undefined)
      assert.equal(page2.data.count, 2, 'Page 2 reduces count from 3 to remaining 2')
      assert.equal(page2.data.draftRestored, false)
      assert.equal(page2.data.saving, true, 'saving stays true while partial-saved modal awaits dismissal')
      const modal = app.wx.modals.at(-1)
      assert.ok(modal)
      assert.match(modal.content, /已记录 1 次，剩余 2 次未保存/)

      app.respond('showModal', app.wx.modals.length - 1, { confirm: true })
      await page2Save
      assert.equal(page2.data.saving, false)

      // Tapping save again writes ONLY the remaining 2 records.
      const retryAdd = cloudRoute(app, memory, 'add')
      retryAdd.replyOnce({ code: 0, record: m2 })
      retryAdd.replyOnce({ code: 0, record: m3 })
      cloudRoute(app, memory, 'list').reply({ code: 0, data: [m1, m2, m3] })
      await app.dispatch(page2, 'save')
      assert.equal(writes(app).length, writesBeforePage2Tap + 2, 'only 2 remaining adds dispatched')
      assert.deepEqual(app.wx.toasts.at(-1), { title: '已记录 2 次', icon: 'none' })
      await app.advance(1000)
      assert.equal(app.currentPage, home)
      assert.equal(cell(home, '2026-09-20').memoryCountLabel, '3', 'exact total of 3 records with zero duplicates')
    })
  }
})

test('memory multi-count save: hiding or unloading reopened Page 2 without saving after Page 1 partially settled does not resurrect total-count draft', async (t) => {
  const memory = records[1]
  const key = draftKey(memory, 'new')
  const app = setup(t)
  const { page: page1, home } = await openEditor(app, memory, { date: '2026-09-20' })
  await app.dispatch(page1, 'increaseCount')
  await app.dispatch(page1, 'increaseCount')
  assert.equal(page1.data.count, 3)

  const m1 = { _id: 'm-resurrect-1', date: '2026-09-20', createdByMe: true }
  const addRoute = cloudRoute(app, memory, 'add')
  addRoute.replyOnce({ code: 0, record: m1 })
  const secondStep = addRoute.defer()
  const page1Save = app.dispatch(page1, 'save')
  await app.settle()

  // User leaves Page 1 while step 2 is in-flight -> writes count=3 draft and registers pendingDraftAdds.
  await app.dispatch(page1, 'goBack')
  await app.settle()
  assert.ok(app.storage[key], 'Page 1 persisted count=3 draft while step 2 is in-flight')

  // User immediately reopens same-date Page 2 (restores count=3 + binds restoredAdd = addEntry).
  app.wx.navigateTo({ url: editUrl(memory, { date: '2026-09-20' }) })
  await app.settle()
  const page2 = app.currentPage
  assert.equal(page2.data.count, 3)
  assert.equal(page2.data.draftRestored, true)

  // Step 2 fails while Page 2 is open without tapping save -> Page 1 settles with savedCount=1 and clears draft.
  cloudRoute(app, memory, 'list').reject(new Error('list offline'))
  secondStep.reject(new Error('network blip'))
  await page1Save
  await app.settle()
  assert.equal(app.storage[key], undefined, 'Page 1 cleared total-count draft after partial save')
  cloudRoute(app, memory, 'list').reply({ code: 0, data: [m1] })

  // User hides and then leaves Page 2 WITHOUT tapping save: must NOT resurrect the stale count=3 draft.
  page2.onHide()
  await app.settle()
  assert.equal(app.storage[key], undefined, 'onHide on Page 2 must not resurrect stale count=3 draft')
  await app.dispatch(page2, 'goBack')
  await app.settle()
  assert.equal(app.storage[key], undefined, 'onUnload on Page 2 must not resurrect stale count=3 draft')

  // Opening Page 3 starts fresh at count=1 with draftRestored=false (no stale total-count resurrection).
  app.wx.navigateTo({ url: editUrl(memory, { date: '2026-09-20' }) })
  await app.settle()
  const page3 = app.currentPage
  assert.equal(page3.data.count, 1)
  assert.equal(page3.data.draftRestored, false)
  assert.equal(cell(home, '2026-09-20').isMemory, true)
})

test('memory stepper blocks stepping while date picker, confirmation sheet, or submitted state is active, and unlocks after modal dismissal', async (t) => {
  const memory = records[1]
  const app = setup(t)
  const { page } = await openEditor(app, memory, { date: '2026-09-20' })

  // 1. Positive control: idle stepper increments/decrements normally.
  await app.dispatch(page, 'increaseCount')
  assert.equal(page.data.count, 2)

  // 2. Date picker mounted blocks both stepper buttons.
  await app.dispatch(page, 'openMemoryDatePicker', { timeStamp: 100 })
  await app.settle()
  assert.equal(page.data.datePickerMounted, true)
  await app.dispatch(page, 'increaseCount')
  assert.equal(page.data.count, 2, 'increaseCount must ignore taps while datePickerMounted is true')
  await app.dispatch(page, 'decreaseCount')
  assert.equal(page.data.count, 2, 'decreaseCount must ignore taps while datePickerMounted is true')
  await app.dispatch(page, 'onDatePickerClose', { timeStamp: 120 })
  await app.advance(200)
  assert.equal(page.data.datePickerMounted, false)

  // 3. Confirmation sheet mounted blocks both stepper buttons.
  page.setData({ confirmationMounted: true })
  await app.dispatch(page, 'increaseCount')
  assert.equal(page.data.count, 2, 'increaseCount must ignore taps while confirmationMounted is true')
  await app.dispatch(page, 'decreaseCount')
  assert.equal(page.data.count, 2, 'decreaseCount must ignore taps while confirmationMounted is true')
  page.setData({ confirmationMounted: false })

  // 4. After partial-failure modal closes, user can freely edit date and count again before retrying.
  const m1 = { _id: 'm-modal-guard-1', date: '2026-09-20', createdByMe: true }
  const addRoute = cloudRoute(app, memory, 'add')
  addRoute.replyOnce({ code: 0, record: m1 })
  const step2 = addRoute.defer()
  cloudRoute(app, memory, 'list').replyOnce({ code: 0, data: [m1] })
  const saving = app.dispatch(page, 'save')
  await app.settle()
  step2.reject(new Error('network error'))
  await app.settle()
  assert.equal(page.data.saving, true)
  assert.equal(page.data.count, 1)
  await app.dispatch(page, 'increaseCount')
  page.onDateChange(value('2026-09-18'))
  assert.equal(page.data.count, 1, 'stepper blocked during partial-failure modal')
  assert.equal(page.data.date, '2026-09-20', 'date edit blocked during partial-failure modal')
  app.respond('showModal', app.wx.modals.length - 1, { confirm: true })
  await saving
  assert.equal(page.data.saving, false)
  await app.dispatch(page, 'increaseCount')
  await changeEditorDate(app, page, 'onDateChange', '2026-09-19')
  assert.equal(page.data.count, 2, 'stepper unlocked after partial-failure modal dismissal')
  assert.equal(page.data.date, '2026-09-19', 'date edit unlocked after partial-failure modal dismissal')

  // 5. Submitted state blocks both stepper buttons and changeField.
  const m2 = { _id: 'm-modal-guard-2', date: '2026-09-19', createdByMe: true }
  const m3 = { _id: 'm-modal-guard-3', date: '2026-09-19', createdByMe: true }
  const retryAdd = cloudRoute(app, memory, 'add')
  retryAdd.replyOnce({ code: 0, record: m2 })
  retryAdd.replyOnce({ code: 0, record: m3 })
  cloudRoute(app, memory, 'list').reply({ code: 0, data: [m1, m2, m3] })
  await app.dispatch(page, 'save')
  assert.equal(page.data.submitted, true)
  await app.dispatch(page, 'increaseCount')
  assert.equal(page.data.count, 2, 'increaseCount blocked while submitted is true')
  await app.dispatch(page, 'decreaseCount')
  assert.equal(page.data.count, 2, 'decreaseCount blocked while submitted is true')
  page.onDateChange(value('2026-09-18'))
  assert.equal(page.data.date, '2026-09-19', 'changeField blocked while submitted is true')
})

test('memory edit mode: hides stepper, shows same-day sequence notice, zero-write unchanged save, moves to occupied date, and neutral delete with 3-way timeout read-back', async (t) => {
  const memory = records[1]

  await t.test('same-day sequence notice reflects multi-entry day vs single-entry day', async (t) => {
    const app = setup(t)
    const initial = [
      { _id: 'm-a', date: '2026-09-12', createdByMe: true },
      { _id: 'm-b', date: '2026-09-12', createdByMe: false },
      { _id: 'm-solo', date: '2026-09-15', createdByMe: true }
    ]
    cloudRoute(app, memory, 'list').reply({ code: 0, data: initial, roomStatus: 'paired' })
    const { home, page: second } = await openEditor(app, memory, { id: 'm-b', date: '2026-09-12' })
    assert.equal(second.data.isEdit, true)
    assert.equal(second.data.count, undefined)
    assert.equal(second.data.memorySequenceNotice, '当天第 2\xA0次')

    // Saving unchanged date triggers zero cloud writes and returns immediately.
    const backBefore = app.navigation.filter(item => item.method === 'navigateBack').length
    await app.dispatch(second, 'save')
    assert.deepEqual(writes(app), [])
    assert.deepEqual(app.wx.toasts, [])
    assert.equal(app.navigation.filter(item => item.method === 'navigateBack').length, backBefore + 1)
    assert.equal(app.currentPage, home)

    // Single-entry day shows 单次日期打点.
    app.wx.navigateTo({ url: editUrl(memory, { id: 'm-solo', date: '2026-09-15' }) })
    await app.settle()
    assert.equal(app.currentPage.data.memorySequenceNotice, '单次日期打点')

    // Moving m-solo onto occupied 2026-09-12 succeeds without overlap confirmation and updates both dates.
    const moved = { _id: 'm-solo', date: '2026-09-12', createdByMe: true }
    await changeEditorDate(app, app.currentPage, 'onDateChange', '2026-09-12')
    cloudRoute(app, memory, 'update').replyOnce({ code: 0, record: moved })
    cloudRoute(app, memory, 'list').reply({ code: 0, data: [initial[0], initial[1], moved], roomStatus: 'paired' })
    await app.dispatch(app.currentPage, 'save')
    assert.equal(app.currentPage.data.confirmationMounted, false)
    assert.deepEqual(writes(app), [{ action: 'update', collection: 'memories', id: 'm-solo', roomCode: 'ROOM01', data: { date: '2026-09-12' } }])
    await app.advance(1000)
    assert.equal(cell(home, '2026-09-15').isMemory, false)
    assert.equal(cell(home, '2026-09-12').memoryCountLabel, '3')
    assert.match(cell(home, '2026-09-12').ariaLabel, /欢乐时光 3\xA0条/)

    // Opening m-solo again on 2026-09-12 now derives 当天第 3 次.
    app.wx.navigateTo({ url: editUrl(memory, { id: 'm-solo', date: '2026-09-12' }) })
    await app.settle()
    assert.equal(app.currentPage.data.memorySequenceNotice, '当天第 3\xA0次')
  })

  await t.test('changing date before save previews target-day sequence count when target day has existing entries', async (t) => {
    const app = setup(t)
    const initial = [
      { _id: 'm-a', date: '2026-09-12', createdByMe: true },
      { _id: 'm-b', date: '2026-09-12', createdByMe: false },
      { _id: 'm-solo', date: '2026-09-15', createdByMe: true }
    ]
    cloudRoute(app, memory, 'list').reply({ code: 0, data: initial, roomStatus: 'paired' })

    const { page: soloEditor } = await openEditor(app, memory, { id: 'm-solo', date: '2026-09-15' })
    assert.equal(soloEditor.data.memorySequenceNotice, '单次日期打点')

    await changeEditorDate(app, soloEditor, 'onDateChange', '2026-09-12')
    assert.equal(soloEditor.data.memorySequenceNotice, '保存后为当天第 3\xA0次')

    await changeEditorDate(app, soloEditor, 'onDateChange', '2026-09-14')
    assert.equal(soloEditor.data.memorySequenceNotice, '单次日期打点')

    await changeEditorDate(app, soloEditor, 'onDateChange', '2026-09-15')
    assert.equal(soloEditor.data.memorySequenceNotice, '单次日期打点')

    app.wx.navigateTo({ url: editUrl(memory, { id: 'm-b', date: '2026-09-12' }) })
    await app.settle()
    const multiEditor = app.currentPage
    assert.equal(multiEditor.data.memorySequenceNotice, '当天第 2\xA0次')

    await changeEditorDate(app, multiEditor, 'onDateChange', '2026-09-15')
    assert.equal(multiEditor.data.memorySequenceNotice, '保存后为当天第 2\xA0次')

    await changeEditorDate(app, multiEditor, 'onDateChange', '2026-09-12')
    assert.equal(multiEditor.data.memorySequenceNotice, '当天第 2\xA0次')
    assert.deepEqual(writes(app), [])
  })

  await t.test('delete confirmation has neutral copy without note or author and preserves 3-way timeout read-back', async (t) => {
    for (const outcomeCase of ['removed', 'still-present', 'refetch-failed']) {
      await t.test(outcomeCase, async (t) => {
        const app = setup(t)
        const listData = [
          { _id: 'm-1', date: '2026-09-12', createdByMe: true },
          { _id: 'm-2', date: '2026-09-12', createdByMe: false }
        ]
        cloudRoute(app, memory, 'list').reply({ code: 0, data: listData, roomStatus: 'paired' })
        const { home, page } = await openEditor(app, memory, { id: 'm-2', date: '2026-09-12' })

        cloudRoute(app, memory, 'remove').reject(new Error('timeout'))
        if (outcomeCase === 'removed') {
          cloudRoute(app, memory, 'list').reply({ code: 0, data: [listData[0]], roomStatus: 'paired' })
        } else if (outcomeCase === 'still-present') {
          cloudRoute(app, memory, 'list').reply({ code: 0, data: listData, roomStatus: 'paired' })
        } else {
          cloudRoute(app, memory, 'list').reject(new Error('list down'))
        }

        const pending = app.dispatch(page, 'delete')
        await app.settle()
        assert.equal(page.data.confirmationDateText, '9月12\u2060日 · 第 2\xA0次')
        assert.equal(page.data.confirmationContent, '删除后各同步设备都将移除这条记录')
        await app.dispatch(page, 'onConfirmationAction', dataset({ action: 'confirm' }))
        await app.advance(200)
        await app.settle()

        if (outcomeCase === 'removed') {
          await pending
          assert.equal(page.data.submitted, true)
          assert.equal(app.wx.toasts.at(-1).title, '已删除')
          assert.equal(cell(home, '2026-09-12').isMemory, true)
          assert.equal(cell(home, '2026-09-12').memoryCountLabel, '')
          assert.match(cell(home, '2026-09-12').ariaLabel, /欢乐时光/)
        } else {
          const modal = app.wx.modals.at(-1)
          assert.equal(modal.title, '删除失败')
          assert.equal(
            modal.content,
            outcomeCase === 'still-present'
              ? '没有删除成功，请重试'
              : '还不确定有没有删掉。回到列表刷新看看'
          )
          app.respond('showModal', app.wx.modals.length - 1, { confirm: true })
          await pending
          assert.equal(page.data.submitted, false)
          assert.equal(cell(home, '2026-09-12').memoryCountLabel, '2')
        }
      })
    }
  })
})
