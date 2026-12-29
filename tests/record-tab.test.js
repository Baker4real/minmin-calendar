const assert = require('node:assert/strict')
const path = require('node:path')
const test = require('node:test')
const { readSource } = require('./sourceFiles')
const { createMiniProgram } = require('./helpers/miniProgram')
const { changeEditorDate, confirmDelete, listCalls, listed, markedDates: marked, roomLookups } = require('./helpers/recordPages')
const { evaluateWxmlExpression, renderWxmlAttribute, wxmlElementTree } = require('./wxmlTemplate')
const { buildHomeCalendarState } = require('../utils/homeCalendarState')

const route = '/pages/period/period'
const dataset = value => ({ currentTarget: { dataset: value } })
const list = (app, collection) => app.cloud.when({ name: 'dataOp', data: { action: 'list', collection } })
const writes = (page, key) => page.setDataCalls.filter(patch => key in patch).map(patch => patch[key])
const groupAuthors = groups => groups.flatMap(group => group.records.map(row => row.authorLabel))
const periodGroupAuthors = years => years.flatMap(year => groupAuthors(year.months))
const periodRows = page => {
  const data = page.data || page
  return data.periodGroups.flatMap(year => year.months.flatMap(group => group.records))
}
const memoryRowIds = page => {
  const data = page.data || page
  return data.memoryGroups.flatMap(group => group.records.map(row => row._id))
}
const rowsFor = (page, segment) => segment === 'period'
  ? periodRows(page)
  : (page.data || page).memoryGroups.flatMap(group => group.records)

// Whether the tab's WXML draws an element for the rendered data: its own wx:if / wx:elif holds, no earlier branch
// of its chain holds (WXML draws one branch per chain), and the same goes for every element around it.
// This tests mounting. A retained panel's hidden and aria-hidden bindings are checked separately.
const tabWxml = readSource(path.join(__dirname, '../pages/period/period.wxml'), 'utf8')
const tabWxss = readSource(path.join(__dirname, '../pages/period/period.wxss'), 'utf8')
const tabTemplate = wxmlElementTree(tabWxml)
const allElements = nodes => nodes.flatMap(node => [node, ...allElements(node.children)])
function holds(node, data) {
  const expr = node.attrs['wx:if'] ?? node.attrs['wx:elif']
  return expr === undefined || Boolean(evaluateWxmlExpression(expr.replace(/^\{\{|\}\}$/g, ''), data))
}
function earlierBranches(node) {
  const siblings = node.parent ? node.parent.children : tabTemplate
  const branches = []
  for (let index = siblings.indexOf(node) - 1; index >= 0; index -= 1) {
    branches.push(siblings[index])
    if (siblings[index].attrs['wx:if'] !== undefined) break
  }
  return branches
}
function draws(data, match) {
  const element = allElements(tabTemplate).find(match)
  assert.ok(element, 'the element is in the record tab template')
  for (let node = element; node; node = node.parent) {
    if (!holds(node, data)) return false
    if (node.attrs['wx:elif'] !== undefined && earlierBranches(node).some(branch => holds(branch, data))) return false
  }
  return true
}

// No getMyRoom rule by default: the tab takes pairing from its list replies (#191), so a Room
// lookup from a bound tab fails loudly as an unprogrammed cloud call.
function setup(t, { segment = 'period', ...options } = {}) {
  const app = createMiniProgram({ now: '2026-10-20T12:00:00+08:00', ...options, storage: { roomCode: 'ROOM01', recordTabSegment: segment, ...options.storage } })
  t.after(() => app.teardown())
  list(app, 'periods').reply({ code: 0, data: [] })
  list(app, 'memories').reply({ code: 0, data: [] })
  return app
}

test('period empty state uses the current action label and cycle prediction threshold', async (t) => {
  const app = setup(t)
  const page = app.launch(route)
  await app.flush()
  assert.equal(page.data.periodQuickLabel, '记经期')
  assert.equal(page.data.predictionThresholdText, '记两次经期后就能估下次')
  assert.ok(draws(page.data, node => node.classes.includes('empty-state') && !node.classes.includes('load-failed')))
})

test('period overview reserves three fixed-height number slots throughout loading', async (t) => {
  const app = setup(t)
  const pending = list(app, 'periods').defer()
  const page = app.launch(route)
  await app.settle()
  assert.equal(page.data.loading, true)
  assert.ok(draws(page.data, node => node.classes.includes('cycle-card')))
  const placeholders = allElements(tabTemplate).filter(node => node.classes.includes('cycle-num-placeholder') && !node.classes.includes('memory-overview-placeholder'))
  assert.equal(placeholders.length, 3)
  for (const placeholder of placeholders) {
    assert.ok(draws(page.data, node => node === placeholder), 'each loading number slot is drawn')
    assert.equal(placeholder.attrs['aria-hidden'], 'true')
  }
  const valueRule = /\.cycle-value\s*\{[^}]*\}/.exec(tabWxss)
  assert.ok(valueRule, 'loaded numbers and loading placeholders share a fixed-height slot')
  assert.ok(parseFloat(/height:\s*([\d.]+)rpx/.exec(valueRule[0])[1]) >= 44, 'the placeholder must fit in the number track')
  const placeholderRule = /\.cycle-num-placeholder\s*\{[^}]*\}/.exec(tabWxss)
  assert.ok(placeholderRule, 'the loading placeholder has explicit geometry')
  assert.match(placeholderRule[0], /width:\s*88rpx/)
  assert.match(placeholderRule[0], /height:\s*44rpx/)
  pending.resolve({ code: 0, data: [] })
  await app.flush()
})

test('confirmed empty periods hide the overview and put the guide directly below the add action', async (t) => {
  const app = setup(t)
  const page = app.launch(route)
  await app.flush()
  assert.equal(page.data.hasLoaded, true)
  assert.equal(page.data.periodCount, 0)
  assert.equal(draws(page.data, node => node.classes.includes('cycle-card')), false)
  const add = allElements(tabTemplate).find(node => node.attrs.bindtap === 'addPeriod')
  const guide = allElements(tabTemplate).find(node => node.classes.includes('empty-state') && !node.classes.includes('load-failed'))
  assert.ok(add && guide)
  const siblings = add.parent.children
  const following = siblings.slice(siblings.indexOf(add) + 1)
  const nextVisible = following.find(node => draws(page.data, candidate => candidate === node))
  assert.equal(nextVisible, guide, 'the empty guide is the first visible block after the add action')
})

test('memory overview protects unsynced counts, counts the current year, and hides only after a confirmed empty list', async (t) => {
  const app = setup(t, { segment: 'memory' })
  const pending = list(app, 'memories').defer()
  const page = app.launch(route)
  await app.settle()

  const overview = allElements(tabTemplate).find(node => node.classes.includes('memory-overview'))
  assert.ok(overview, 'the memory segment has a shared-moments overview card')
  assert.ok(draws(page.data, node => node === overview), 'first loading keeps the overview mounted')
  const placeholders = allElements(tabTemplate).filter(node => node.classes.includes('memory-overview-placeholder'))
  assert.equal(placeholders.length, 2, 'total and current-year counts reserve equal-height slots')
  for (const placeholder of placeholders) assert.ok(draws(page.data, node => node === placeholder))

  pending.reject(new Error('network down'))
  await app.settle()
  assert.equal(page.data.memoryHasLoaded, false)
  assert.equal(page.data.memoryLoadFailed, true)
  assert.ok(draws(page.data, node => node === overview), 'first failure keeps the overview mounted')
  const unknownCounts = allElements(tabTemplate).filter(node => node.classes.includes('memory-overview-unknown'))
  assert.equal(unknownCounts.length, 2)
  for (const unknown of unknownCounts) assert.ok(draws(page.data, node => node === unknown), 'an unsynced count reads --, never a fabricated zero')

  list(app, 'memories').reply({ code: 0, data: [
    { _id: 'current', date: '2026-10-08', note: '散步' },
    { _id: 'january', date: '2026-01-02', note: '新年' },
    { _id: 'older', date: '2025-12-31', note: '跨年' }
  ] })
  await app.dispatch(page, 'loadMemoryData')
  await app.flush()
  assert.equal(page.data.memoryCount, 3)
  assert.equal(page.data.memoryYearCount, 2)
  assert.ok(draws(page.data, node => node === overview))

  list(app, 'memories').reply({ code: 0, data: [] })
  await app.dispatch(page, 'loadMemoryData')
  await app.flush()
  assert.equal(page.data.memoryHasLoaded, true)
  assert.equal(page.data.memoryCount, 0)
  assert.equal(draws(page.data, node => node === overview), false, 'a confirmed empty collection collapses its overview')
})

test('first loading renders skeleton-cta instead of either real record action', async (t) => {
  for (const spec of [
    { segment: 'period', collection: 'periods', loading: 'loading', loaded: 'hasLoaded', action: 'addPeriod' },
    { segment: 'memory', collection: 'memories', loading: 'memoryLoading', loaded: 'memoryHasLoaded', action: 'addMemory' }
  ]) {
    const app = setup(t, { segment: spec.segment })
    const pending = list(app, spec.collection).defer()
    const page = app.launch(route)
    await app.settle()
    assert.equal(page.data[spec.loading], true)
    assert.equal(page.data[spec.loaded], false)
    const skeleton = allElements(tabTemplate).find(node => node.classes.includes('skeleton-cta') && node.attrs['data-segment'] === spec.segment)
    assert.ok(skeleton, `${spec.segment} has its own CTA-shaped skeleton`)
    const condition = skeleton.attrs['wx:if'].replace(/^\{\{|\}\}$/g, '')
    assert.equal(Boolean(evaluateWxmlExpression(condition, page.data)), true, `${spec.segment} skeleton is visible during first load`)
    const action = allElements(tabTemplate).find(node => node.attrs.bindtap === spec.action)
    assert.ok(action, `${spec.segment} real action follows the skeleton`)
    assert.match(tabWxml, new RegExp(`class="skeleton-cta" data-segment="${spec.segment}" aria-hidden="true"></view>\\s*<view wx:else class="btn-premium button-primary" bindtap="${spec.action}"`), `${spec.segment} real action is the complementary branch, never an early solid CTA`)
    pending.resolve({ code: 0, data: [] })
    await app.flush()
    assert.equal(Boolean(evaluateWxmlExpression(condition, page.data)), false, `${spec.segment} skeleton leaves after data arrives`)
    app.teardown()
  }
})

test('pull-down refresh uses the shared navbar syncing pill and never inserts a segment status row', async (t) => {
  const app = setup(t)
  const page = app.launch(route)
  await app.flush()
  const pending = list(app, 'periods').defer()
  const refresh = page.onPullDownRefresh()
  await app.settle()
  assert.equal(page.data.refreshing, true)
  assert.equal(page.data.syncStatusText, '正在刷新')
  assert.equal(page.data.syncStatusMounted, true)
  assert.equal(page.data.syncStatusPhase, 'open')

  const pill = allElements(tabTemplate).find(node => node.classes.includes('sync-pill'))
  assert.ok(pill, 'the shared navbar renders the existing sync pill')
  assert.equal(pill.attrs['aria-role'], 'status')
  assert.equal(pill.attrs['aria-label'], '{{syncStatusText}}')
  assert.match(pill.attrs.class, /refreshing \? 'syncing' : ''/)
  assert.equal(allElements(tabTemplate).some(node => node.classes.includes('refresh-status')), false, 'no independent row can push the segment content down')

  pending.resolve({ code: 0, data: [] })
  await refresh
  await app.settle()
  assert.equal(page.data.refreshing, false)
  await app.advance(200)
  assert.equal(page.data.syncStatusMounted, false, 'the existing pill lifecycle unmounts after its exit')
})

const segments = [
  { segment: 'period', collection: 'periods', count: 'periodCount', loading: 'loading', failed: 'loadFailed', loaded: 'hasLoaded', retry: 'loadData', listClass: 'period-year-list', record: { _id: 'p1', startDate: '2026-06-01', endDate: '2026-06-05' } },
  { segment: 'memory', collection: 'memories', count: 'memoryCount', loading: 'memoryLoading', failed: 'memoryLoadFailed', loaded: 'memoryHasLoaded', retry: 'loadMemoryData', listClass: 'memory-month-list', record: { _id: 'm1', date: '2026-06-01', note: '测试记录' } }
]

test('confirmed zero empty hearts follow loading, first failure, success, and refresh failure in both segments', async (t) => {
  const hearts = allElements(tabTemplate).filter(node => node.classes.includes('record-empty-heart'))
  assert.equal(hearts.length, 2, 'each record segment owns one decorative empty-state heart')
  for (const spec of segments) {
    const heart = hearts.find(node => (node.parent.attrs['wx:elif'] || '').includes(spec.count))
    assert.ok(heart, `${spec.segment} has its own heart`)
    assert.equal(heart.attrs['aria-hidden'], 'true')
    assert.equal(heart.parent.children[0], heart, `${spec.segment} heart sits above the explanation`)
    assert.equal(heart.parent.children.filter(node => node.classes.includes('record-empty-heart')).length, 1)

    const app = setup(t, { segment: spec.segment })
    const pending = list(app, spec.collection).defer()
    const page = app.launch(route)
    await app.settle()
    assert.equal(page.data[spec.loading], true)
    assert.equal(page.data[spec.loaded], false)
    assert.equal(draws(page.data, node => node === heart), false, `${spec.segment} loading has no heart`)

    pending.reject(new Error('initial load down'))
    await app.settle()
    assert.equal(page.data[spec.loading], false)
    assert.equal(page.data[spec.loaded], false)
    assert.equal(page.data[spec.failed], true)
    assert.equal(draws(page.data, node => node === heart), false, `${spec.segment} first failure has no heart`)

    list(app, spec.collection).reply({ code: 0, data: [] })
    await app.dispatch(page, spec.retry)
    await app.flush()
    assert.equal(page.data[spec.loaded], true)
    assert.equal(page.data[spec.failed], false)
    assert.equal(page.data[spec.count], 0)
    assert.equal(draws(page.data, node => node === heart), true, `${spec.segment} confirmed zero draws one heart`)

    list(app, spec.collection).reject(new Error('refresh down'))
    await app.dispatch(page, spec.retry)
    await app.flush()
    assert.equal(page.data[spec.loaded], true)
    assert.equal(page.data[spec.failed], true)
    assert.equal(page.data[spec.count], 0)
    assert.equal(draws(page.data, node => node === heart), false, `${spec.segment} refresh failure after zero removes the heart`)
    app.teardown()
  }
})

// #194: the tab renders the app's one copy of the Room's records. What Home already read shows at once
// without leaking record authors or legacy notes, while the tab's show asks for one silent refresh of both lists.
test('after Home has read the records, the tab shows them without authors before its silent refresh lands, then updates', async (t) => {
  const app = setup(t)
  list(app, 'periods').reply({ code: 0, roomStatus: 'paired', data: [
    { _id: 'p-mine', startDate: '2026-09-01', endDate: '2026-09-03', createdByMe: true },
    { _id: 'p-theirs', startDate: '2026-08-01', endDate: '2026-08-03', createdByMe: false }
  ] })
  list(app, 'memories').reply({ code: 0, roomStatus: 'paired', data: [{ _id: 'mine', date: '2026-09-18', note: '散步', createdByMe: true }] })
  app.launch('/pages/index/index')
  await app.flush()
  const periods = list(app, 'periods').defer()
  const memories = list(app, 'memories').defer()
  app.wx.switchTab({ url: route })
  await app.settle()
  const tab = app.currentPage
  assert.equal(tab.route, 'pages/period/period')
  assert.equal(app.rendered(tab).loading, false)
  assert.deepEqual(periodRows(app.rendered(tab)).map(row => [row._id, row.authorLabel]), [['p-mine', undefined], ['p-theirs', undefined]])
  await app.dispatch(tab, 'toggleMonth', dataset({ key: '2026-09' }))
  await app.settle()
  assert.deepEqual(groupAuthors(app.rendered(tab).memoryGroups), [undefined])
  assert.deepEqual(listCalls(app).map(call => call.data.collection), ['periods', 'memories', 'periods', 'memories'])

  periods.resolve({ code: 0, roomStatus: 'paired', data: [
    { _id: 'p-new', startDate: '2026-10-01', endDate: '2026-10-04', createdByMe: false },
    { _id: 'p-mine', startDate: '2026-09-01', endDate: '2026-09-03', createdByMe: true },
    { _id: 'p-theirs', startDate: '2026-08-01', endDate: '2026-08-03', createdByMe: false }
  ] })
  memories.resolve({ code: 0, roomStatus: 'paired', data: [{ _id: 'mine', date: '2026-09-18', note: '散步', createdByMe: true }] })
  await app.settle()
  assert.deepEqual(periodRows(app.rendered(tab)).map(row => [row._id, row.authorLabel]), [['p-new', undefined], ['p-mine', undefined], ['p-theirs', undefined]])
  assert.deepEqual(listCalls(app).length, 4)
  assert.equal(roomLookups(app), 0)
})

// A save or delete reaches the other page through the shared records, not through that page's own refresh:
// each return below leaves the refresh it triggers unanswered while the other page is checked.
test('a save or delete on the record tab shows on Home before any refresh answers', async (t) => {
  const app = setup(t)
  const home = app.launch('/pages/index/index')
  await app.flush()
  app.wx.switchTab({ url: route })
  await app.flush()
  const tab = app.currentPage
  const saved = { _id: 'm-tab', date: '2026-10-08', note: '' }
  async function returnToHomeWithRefreshPending() {
    const pending = [list(app, 'periods').defer(), list(app, 'memories').defer()]
    await app.advance(1000)
    assert.equal(app.currentPage, tab)
    app.wx.switchTab({ url: '/pages/index/index' })
    await app.settle()
    assert.equal(app.currentPage, home)
    return pending
  }

  await app.dispatch(tab, 'selectSegment', dataset({ segment: 'memory' }))
  await app.dispatch(tab, 'addMemory')
  await changeEditorDate(app, app.currentPage, 'onDateChange', saved.date)
  app.cloud.when({ name: 'dataOp', data: { action: 'add', collection: 'memories' } }).reply({ code: 0, id: saved._id, record: saved })
  await app.dispatch(app.currentPage, 'save')
  let [periods, memories] = await returnToHomeWithRefreshPending()
  assert.deepEqual(marked(app, home, 'isMemory'), ['2026-10-08'])
  list(app, 'memories').reply({ code: 0, data: [saved] })
  periods.resolve({ code: 0, data: [] })
  memories.resolve({ code: 0, data: [saved] })
  await app.flush()
  assert.deepEqual(marked(app, home, 'isMemory'), ['2026-10-08'])

  app.wx.switchTab({ url: route })
  await app.flush()
  await app.dispatch(tab, 'editMemory', dataset({ id: saved._id }))
  const removing = app.cloud.when({ name: 'dataOp', data: { action: 'remove', collection: 'memories', id: saved._id } }).defer()
  const edit = app.currentPage
  const mutation = app.dispatch(edit, 'delete')
  await app.settle()
  await app.dispatch(edit, 'onConfirmationAction', dataset({ action: 'confirm' }))
  await app.advance(200)
  removing.resolve({ code: 0 })
  await mutation
  ;[periods, memories] = await returnToHomeWithRefreshPending()
  assert.deepEqual(marked(app, home, 'isMemory'), [])
  periods.resolve({ code: 0, data: [] })
  memories.resolve({ code: 0, data: [] })
  await app.settle()
  assert.deepEqual(marked(app, home, 'isMemory'), [])
})

test('a save from Home is listed on the record tab before any refresh answers', async (t) => {
  const app = setup(t)
  const home = app.launch('/pages/index/index')
  await app.flush()
  await app.dispatch(home, 'quickMemory')
  const saved = { _id: 'm-home', date: '2026-10-20', note: '' }
  app.cloud.when({ name: 'dataOp', data: { action: 'add', collection: 'memories' } }).reply({ code: 0, id: saved._id, record: saved })
  await app.dispatch(app.currentPage, 'save')
  const [periods, memories] = [list(app, 'periods').defer(), list(app, 'memories').defer()]
  await app.advance(1000)
  assert.equal(app.currentPage, home)
  app.wx.switchTab({ url: route })
  await app.settle()
  const tab = app.currentPage
  assert.equal(tab.route, 'pages/period/period')
  assert.equal(tab.data.segment, 'memory')
  await app.dispatch(tab, 'toggleMonth', dataset({ key: '2026-10' }))
  assert.deepEqual(memoryRowIds(tab), ['m-home'])
  assert.equal(listCalls(app).length, 4, 'the tab shares Home\'s refresh')
  periods.resolve({ code: 0, data: [] })
  memories.resolve({ code: 0, data: [saved] })
  await app.settle()
  assert.deepEqual(memoryRowIds(tab), ['m-home'])
})

const bothLists = loads => Array(loads).fill(['periods', 'memories']).flat()

// Spec decision 23: the other segment's records make the retry a silent refresh, yet the segment that never read
// successfully shows its loading state while the retry runs, then its rows or the failure again, with no prompt.
for (const spec of segments) {
  const other = segments.find(item => item !== spec)
  test(`${spec.segment}: a retry of the never-synced segment shows its loading state while it runs, then the failure or the rows`, async (t) => {
    const app = setup(t, spec)
    list(app, spec.collection).reject(new Error('network down'))
    list(app, other.collection).reply({ code: 0, data: [other.record] })
    const page = app.launch(route)
    await app.flush()
    assert.equal(page.data[spec.failed], true)
    const pending = list(app, spec.collection).defer()
    const retry = app.dispatch(page, spec.retry)
    await app.settle()
    assert.equal(page.data[spec.loading], true, 'the tapped segment shows progress')
    assert.equal(page.data[spec.failed], false)
    assert.equal(page.data[other.loading], false, 'the synced segment keeps its rows')
    assert.equal(page.data[other.loaded], true)
    pending.reject(new Error('network down'))
    await retry
    await app.settle()
    assert.equal(page.data[spec.loading], false)
    assert.equal(page.data[spec.failed], true)
    assert.equal(page.data[spec.loaded], false)
    assert.deepEqual(app.wx.modals, [])
    assert.deepEqual(app.wx.toasts, [])
    list(app, spec.collection).reply({ code: 0, data: [spec.record] })
    await app.dispatch(page, spec.retry)
    await app.flush()
    assert.equal(page.data[spec.failed], false)
    assert.equal(page.data[spec.loaded], true)
    if (spec.segment === 'memory') await app.dispatch(page, 'toggleMonth', dataset({ key: spec.record.date.slice(0, 7) }))
    assert.equal(rowsFor(page, spec.segment)[0]._id, spec.record._id)
  })
}

for (const spec of segments) {
  const other = segments.find(item => item !== spec)
  test(`${spec.segment}: a first read failure shows the segment's failure and retry without a prompt, while the other segment shows normally`, async (t) => {
    const app = setup(t, spec)
    const pending = list(app, spec.collection).defer()
    list(app, other.collection).reply({ code: 0, data: [other.record] })
    const page = app.launch(route)
    await app.settle()
    assert.equal(page.data[spec.loading], true)
    assert.equal(page.data[spec.loaded], false)
    pending.reject(new Error('network down'))
    await app.settle()
    assert.deepEqual(app.wx.modals, [])
    assert.deepEqual(app.wx.toasts, [])
    assert.equal(page.data[spec.failed], true)
    assert.equal(page.data[spec.loaded], false)
    assert.equal(page.data[spec.loading], false)
    assert.deepEqual(rowsFor(page, spec.segment), [])
    if (spec.segment === 'period') {
      assert.deepEqual([page.data.avgCycle, page.data.avgDuration], [null, null])
      assert.ok(draws(page.data, node => node.classes.includes('cycle-num') && node.attrs['wx:elif'] === '{{!loading}}'),
        'a first read failure keeps the -- overview placeholders')
    }
    assert.equal(page.data[other.failed], false)
    assert.equal(page.data[other.loaded], true)
    assert.equal(page.data[other.segment === 'period' ? 'periodCount' : 'memoryCount'], 1)
    list(app, spec.collection).reply({ code: 0, data: [spec.record] })
    await app.dispatch(page, spec.retry)
    await app.flush()
    assert.equal(page.data[spec.failed], false)
    assert.equal(page.data[spec.loaded], true)
    if (spec.segment === 'memory') await app.dispatch(page, 'toggleMonth', dataset({ key: spec.record.date.slice(0, 7) }))
    assert.equal(rowsFor(page, spec.segment)[0]._id, spec.record._id)
    assert.deepEqual(listCalls(app).map(call => call.data.collection), bothLists(2))
  })

  const populated = spec.segment === 'period'
    ? [spec.record, { _id: 'p2', startDate: '2026-07-03', endDate: '2026-07-07' }]
    : [spec.record]
  for (const records of [[], populated]) {
    test(`${spec.segment}: pull-down refresh keeps ${records.length ? 'rows and stats' : 'the confirmed empty state'} on screen, stops on success and failure, and a failure only offers the inline retry`, async (t) => {
      const app = setup(t, spec)
      list(app, spec.collection).reply({ code: 0, data: records })
      const page = app.launch(route)
      await app.flush()
      assert.equal(page.data[spec.loaded], true)
      if (spec.segment === 'memory' && records.length) {
        await app.dispatch(page, 'toggleMonth', dataset({ key: '2026-06' }))
      }
      const groupsKey = spec.segment === 'period' ? 'periodGroups' : 'memoryGroups'
      const before = structuredClone(page.data[groupsKey])
      assert.equal(rowsFor(page, spec.segment).length, records.length)
      const stats = [page.data.avgCycle, page.data.avgDuration]
      if (spec.segment === 'period' && records.length) assert.deepEqual(stats, [32, 5])
      const pending = list(app, spec.collection).defer()
      const refresh = page.onPullDownRefresh()
      await app.settle()
      assert.equal(page.data[spec.loading], false, 'a refresh of synced records is silent')
      assert.deepEqual(page.data[groupsKey], before)
      assert.equal(app.platformCalls.stopPullDownRefresh, undefined)
      pending.resolve({ code: 0, data: records })
      await refresh
      await app.settle()
      assert.equal(page.data[spec.loading], false)
      assert.equal(app.platformCalls.stopPullDownRefresh.length, 1)
      list(app, spec.collection).reject(new Error('network down'))
      await page.onPullDownRefresh()
      await app.settle()
      assert.equal(app.platformCalls.stopPullDownRefresh.length, 2)
      assert.deepEqual(app.wx.modals, [])
      assert.deepEqual(app.wx.toasts, [])
      assert.equal(page.data[spec.failed], true)
      assert.equal(page.data[spec.loaded], true)
      assert.equal(page.data[spec.loading], false)
      assert.deepEqual(page.data[groupsKey], before)
      assert.deepEqual([page.data.avgCycle, page.data.avgDuration], stats)
      if (spec.segment === 'period') {
        if (records.length) {
          assert.ok(draws(page.data, node => node.classes.includes('cycle-num') && node.attrs['wx:if'] === '{{!loading && (!loadFailed || hasLoaded)}}'),
            'a refresh failure keeps the previous period count visible')
        } else {
          assert.equal(draws(page.data, node => node.classes.includes('cycle-card')), false,
            'a confirmed empty overview stays hidden through a later refresh failure')
        }
      }
      assert.equal(page.data[other.failed], false)
      assert.deepEqual(listCalls(app).map(call => call.data.collection), bothLists(3))
      list(app, spec.collection).reply({ code: 0, data: records })
      await app.dispatch(page, spec.retry)
      assert.equal(page.data[spec.failed], false)
    })
  }
}

// Failure mode 7 keeps the revision gate: a list read before a local change is set aside. A collection that has no
// complete list yet is read again before the load ends, so the set-aside snapshot never looks like a read failure.
test('a memory saved during the very first load does not leave the segment failed: the shared load reads the memories again', async (t) => {
  const app = setup(t, { segment: 'memory' })
  const periods = list(app, 'periods').defer()
  const memories = list(app, 'memories').defer()
  const page = app.launch(route)
  await app.settle()
  await app.dispatch(page, 'addMemory')
  const saved = { _id: 'm-new', date: '2026-10-20', note: '新的' }
  app.cloud.when({ name: 'dataOp', data: { action: 'add', collection: 'memories' } }).reply({ code: 0, id: saved._id, record: saved })
  await app.dispatch(app.currentPage, 'save')
  await app.advance(1000)
  assert.equal(app.currentPage, page, 'back on the tab, whose show joins the load still out')
  const older = [{ _id: 'm-old', date: '2026-10-02', note: '' }, { _id: 'm-older', date: '2026-09-20', note: '' }]
  list(app, 'memories').reply({ code: 0, data: [saved, ...older] })
  periods.resolve({ code: 0, data: [] })
  memories.resolve({ code: 0, data: older })
  await app.settle()
  assert.equal(page.data.memoryLoadFailed, false)
  assert.equal(page.data.memoryHasLoaded, true)
  assert.equal(page.data.memoryLoading, false)
  await app.dispatch(page, 'toggleMonth', dataset({ key: '2026-09' }))
  assert.deepEqual(memoryRowIds(page), ['m-new', 'm-old', 'm-older'])
  assert.deepEqual(writes(page, 'memoryLoadFailed').filter(Boolean), [], 'no frame shows the memories as failed')
  assert.deepEqual(listCalls(app).map(call => call.data.collection), bothLists(2))
  assert.deepEqual(app.wx.modals, [])
})

// #194: a collection that never read successfully keeps its failure card and retry, and the records saved on this
// device are drawn under that card, not hidden behind it. The period stats stay placeholders.
for (const spec of segments) {
  test(`${spec.segment}: an unsynced list keeps its failure card and retry, and draws the record saved here under it`, async (t) => {
    const app = setup(t, spec)
    list(app, spec.collection).reject(new Error('network down'))
    const page = app.launch(route)
    await app.flush()
    assert.equal(page.data[spec.failed], true)
    const saved = spec.segment === 'period'
      ? { _id: 'saved-here', startDate: '2026-10-20', endDate: '2026-10-20', status: 'known-end' }
      : { _id: 'saved-here', date: '2026-10-20', note: '' }
    await app.dispatch(page, spec.segment === 'period' ? 'addPeriod' : 'addMemory')
    if (spec.segment === 'period') await app.dispatch(app.currentPage, 'selectStatus', dataset({ value: 'known-end' }))
    app.cloud.when({ name: 'dataOp', data: { action: 'add', collection: spec.collection } }).reply({ code: 0, id: saved._id, record: saved })
    await app.dispatch(app.currentPage, 'save')
    await app.flush()
    assert.equal(app.currentPage, page)
    const data = app.rendered(page)
    assert.deepEqual([data[spec.loading], data[spec.failed], data[spec.loaded]], [false, true, false])
    assert.ok(draws(data, node => node.classes.includes('load-failed') && node.attrs.bindtap === spec.retry), 'the failure card and its retry stay')
    assert.ok(draws(data, node => node.classes.includes(spec.listClass)), 'the list is drawn under the failure card')
    assert.deepEqual(spec.segment === 'period' ? periodRows(data).map(row => row._id) : memoryRowIds(page), ['saved-here'])
    if (spec.segment === 'period') assert.deepEqual([data.avgCycle, data.avgDuration], [null, null])
    assert.deepEqual(app.wx.modals, [])
  })
}

test('unsynced memory retry keeps local rows readable above the fold without claiming a complete count', async (t) => {
  const app = setup(t, { segment: 'memory' })
  list(app, 'memories').reject(new Error('offline'))
  const page = app.launch(route)
  await app.flush()
  await app.dispatch(page, 'addMemory')
  const saved = { _id: 'local', date: '2026-10-20', note: '海边晚餐' }
  app.cloud.when({ name: 'dataOp', data: { action: 'add', collection: 'memories' } }).reply({ code: 0, record: saved })
  await app.dispatch(app.currentPage, 'save')
  await app.flush()
  const nodes = allElements(tabTemplate)
  const listNode = nodes.find(node => node.classes.includes('memory-month-list'))
  const retries = nodes.filter(node => node.attrs.bindtap === 'loadMemoryData')
  assert.equal(retries.length, 2)
  for (const retry of retries) assert.ok(nodes.indexOf(retry) < nodes.indexOf(listNode))
  assert.ok(draws(page.data, node => node === retries[0]))
  const pending = list(app, 'memories').defer()
  const retry = app.dispatch(page, 'loadMemoryData')
  await app.settle()
  const view = app.rendered(page)
  assert.equal(view.memoryLoading, true)
  assert.equal(view.memoryHasLoaded, false)
  assert.ok(draws(view, node => node === listNode))
  assert.ok(draws(view, node => node.attrs['aria-label'] === '正在同步欢乐时光'))
  assert.equal(draws(view, node => node.attrs['aria-label'] === '正在加载欢乐时光'), false)
  assert.deepEqual(memoryRowIds(view), ['local'])
  pending.resolve({ code: 0, data: [saved, { _id: 'older', date: '2026-09-20' }] })
  await retry
  await app.flush()
  assert.equal(page.data.memoryHasLoaded, true)
  assert.deepEqual(expansion(page), [['2026-10', true], ['2026-09', false]])
  assert.equal(page.data.memoryCount, 2)
})

test('segment intent is consumed once, a show reads both lists once, switching segments sends no request, and failure states stay independent', async (t) => {
  const app = setup(t, { segment: 'memory' })
  list(app, 'periods').reject(new Error('network down'))
  const page = app.launch(route)
  await app.flush()
  assert.equal(page.data.segment, 'memory')
  assert.equal(app.storage.recordTabSegment, undefined)
  assert.deepEqual(listCalls(app).map(call => call.data.collection), bothLists(1))
  assert.equal(page.data.loadFailed, true)
  assert.equal(page.data.memoryLoadFailed, false)
  await app.dispatch(page, 'selectSegment', dataset({ segment: 'period' }))
  assert.equal(page.data.segment, 'period')
  await app.dispatch(page, 'selectSegment', dataset({ segment: 'memory' }))
  await app.dispatch(page, 'selectSegment', dataset({ segment: 'memory' }))
  await app.dispatch(page, 'selectSegment', dataset({ segment: 'unknown' }))
  await app.flush()
  assert.equal(page.data.segment, 'memory')
  assert.equal(page.data.loadFailed, true)
  assert.equal(page.data.memoryLoadFailed, false)
  assert.deepEqual(listCalls(app).map(call => call.data.collection), bothLists(1), 'switching segments reads nothing')
  assert.deepEqual(app.wx.modals, [])
  list(app, 'periods').reply({ code: 0, data: [] })
  await app.dispatch(page, 'selectSegment', dataset({ segment: 'period' }))
  app.hide()
  app.show()
  await app.flush()
  assert.equal(page.data.segment, 'period', 'consumed memory intent must not hijack the later visit')
  assert.equal(page.data.loadFailed, false)
  assert.deepEqual(listCalls(app).map(call => call.data.collection), bothLists(2))
})

test('legacy memory route redirects to the real record tab and opens its memory segment with one read of both lists', async (t) => {
  const app = setup(t)
  list(app, 'memories').reply({ code: 0, data: [{ _id: 'm1', date: '2026-06-01', note: '测试记录' }] })
  app.launch('/pages/memory/memory')
  await app.flush()
  assert.equal(app.currentPage.route, 'pages/period/period')
  assert.equal(app.currentPage.data.segment, 'memory')
  await app.dispatch(app.currentPage, 'toggleMonth', dataset({ key: '2026-06' }))
  assert.equal(app.currentPage.data.memoryGroups[0].records[0]._id, 'm1')
  assert.equal(Object.hasOwn(app.currentPage.data.memoryGroups[0].records[0], 'note'), false)
  assert.equal(app.storage.recordTabSegment, undefined)
  assert.deepEqual(listCalls(app).map(call => call.data.collection), bothLists(1))
  assert.ok(app.navigation.some(item => item.method === 'switchTab' && item.url === route))
})

test('legacy memory navigation mounts its title only on failure and retries into the same-day editor', async (t) => {
  const app = setup(t)
  const memories = [
    { _id: 'morning', date: '2026-06-12', note: '看海' },
    { _id: 'evening', date: '2026-06-12', note: '晚餐' }
  ]
  list(app, 'memories').reply({ code: 0, data: memories })
  const legacyTemplate = wxmlElementTree(readSource(path.join(__dirname, '../pages/memory/memory.wxml'), 'utf8'))
  const title = allElements(legacyTemplate).find(node => node.classes.includes('nav-bar'))
  const mounted = (node, data) => holds(node, data) && (!node.parent || mounted(node.parent, data))
  let beforeRedirect
  app.failNavigation('switchTab', () => {
    beforeRedirect = app.rendered(app.currentPage)
    return true
  })
  const legacy = app.launch('/pages/memory/memory')
  await app.flush()
  assert.equal(mounted(title, beforeRedirect), false)
  assert.equal(mounted(title, legacy.data), true)
  assert.equal(app.storage.recordTabSegment, undefined, 'a rejected redirect must not hijack a later visit')
  assert.deepEqual(listCalls(app), [])
  const retry = allElements(legacyTemplate).find(node => node.attrs['aria-label'] === '打开记录失败，点按重试')
  assert.ok(mounted(retry, legacy.data))
  app.failNavigation('switchTab', false)
  await app.dispatch(legacy, retry.attrs.bindtap)
  await app.flush()
  assert.equal(mounted(title, legacy.data), false)
  const tab = app.currentPage
  assert.equal(tab.data.segment, 'memory')
  assert.deepEqual(listCalls(app).map(call => call.data.collection), bothLists(1))
  assert.equal(app.storage.recordTabSegment, undefined)
  await app.dispatch(tab, 'editMemory', dataset({ id: 'evening' }))
  assert.deepEqual([app.currentPage.data.id, app.currentPage.data.date, app.currentPage.data.memorySequenceNotice], ['evening', '2026-06-12', '当天第 2\xA0次'])
})

test('record tab restores the tab bar and resumes decorations before a delayed list settles', async (t) => {
  const app = setup(t)
  const pending = list(app, 'periods').defer()
  app.wx.hideTabBar({ animation: false })
  const page = app.launch(route)
  await app.settle()
  assert.equal(app.tabBar.visible, true)
  assert.ok(!page.data.pageHidden)
  assert.equal(page.data.loading, true)
  assert.equal(page.setDataCalls.some(patch => 'pageHidden' in patch), false)
  app.hide()
  const hiddenWrites = page.setDataCalls.length
  app.hide()
  assert.equal(page.data.pageHidden, true)
  assert.equal(page.setDataCalls.slice(hiddenWrites).some(patch => 'pageHidden' in patch), false)
  const second = list(app, 'periods').defer()
  app.show()
  assert.equal(page.data.pageHidden, false)
  const shownWrites = page.setDataCalls.length
  const third = list(app, 'periods').defer()
  app.show()
  assert.equal(page.setDataCalls.slice(shownWrites).some(patch => 'pageHidden' in patch), false)
  pending.resolve({ code: 0, data: [] })
  second.resolve({ code: 0, data: [] })
  third.resolve({ code: 0, data: [] })
  await app.flush()
})

const periodCases = [
  { name: 'inclusive durations override stored numbers and enable prediction', records: [
    { _id: 'p1', startDate: '2026-06-01', endDate: '2026-06-05', duration: 2 },
    { _id: 'p2', startDate: '2026-06-30', endDate: '2026-07-04', duration: 9 }
  ], rows: [['p2', '6月30⁠日–7月4⁠日', '5 天'], ['p1', '6月1⁠日–6月5⁠日', '5 天']], cycle: 29, duration: 5, durationLabel: '通常持续' },
  { name: 'legacy unknown ends do not inflate the fallback average', records: [
    { _id: 'done', startDate: '2026-06-01', endDate: '2026-06-05', duration: 99 },
    { _id: 'unknown', startDate: '2026-08-12', duration: 9 }
  ], rows: [['unknown', '8月12⁠日', '结束日期不详'], ['done', '6月1⁠日–6月5⁠日', '5 天']], cycle: null, duration: 5, durationLabel: '平均持续' },
  { name: 'ongoing and unknown ends contribute no duration', records: [
    { _id: 'done', startDate: '2026-06-01', endDate: '2026-06-03' },
    { _id: 'unknown', startDate: '2026-07-01', status: 'unknown-end', duration: 9 },
    { _id: 'live', startDate: '2026-10-18', status: 'ongoing', duration: 9 }
  ], rows: [['live', '10月18⁠日–10月20⁠日', '进行中'], ['unknown', '7月1⁠日', '结束日期不详'], ['done', '6月1⁠日–6月3⁠日', '3 天']], duration: 3, durationLabel: '通常持续' },
  { name: 'no known end keeps the duration unknown even with a default prediction', records: [
    { _id: 'a', startDate: '2026-07-01', status: 'unknown-end', duration: 9 },
    { _id: 'b', startDate: '2026-07-29', status: 'unknown-end', duration: 9 }
  ], cycle: 28, duration: null, durationLabel: '平均持续' },
  { name: 'impossible dates do not contribute to duration', records: [
    { _id: 'valid', startDate: '2026-08-01', endDate: '2026-08-05', duration: 5 },
    { _id: 'bad-start', startDate: '2026-08-32', endDate: '2026-09-02', duration: 9 },
    { _id: 'bad-end', startDate: '2026-08-10', endDate: '2026-08-32', duration: 7 }
  ], duration: 5, durationLabel: '平均持续' }
]
for (const scenario of periodCases) {
  test(`period rows: ${scenario.name}`, async (t) => {
    const app = setup(t)
    list(app, 'periods').reply({ code: 0, data: scenario.records })
    const page = app.launch(route)
    await app.flush()
    if (scenario.rows) assert.deepEqual(periodRows(page).map(row => [row._id, row.dateLabel, row.durationText]), scenario.rows)
    assert.equal(page.data.avgDuration, scenario.duration)
    if ('durationLabel' in scenario) assert.equal(page.data.durationLabel, scenario.durationLabel)
    if ('cycle' in scenario) assert.equal(page.data.avgCycle, scenario.cycle)
    assert.equal(page.data.periodCount, scenario.records.length)
  })
}

function renderDurationOverviewItem(data) {
  const periodOverview = tabWxml.slice(
    tabWxml.indexOf('class="cycle-card glass-surface"'),
    tabWxml.indexOf('class="cycle-card memory-overview')
  )
  const durationItem = periodOverview.match(/<view class="cycle-item">[\s\S]*?<\/view>\s*<\/view>/g)[2]
  const labelTemplate = /class="cycle-label">([^<]+)<\/text>/.exec(durationItem)[1]
  const label = renderWxmlAttribute(labelTemplate, data)
  const value = data.loading ? '' : (data.avgDuration ? `${data.avgDuration} 天` : '--')
  return { label, value, spoken: value ? `${label} ${value}` : label }
}

test('duration overview shows 通常持续 with the median of recent up to 6 completed periods when prediction uses history', async (t) => {
  const threeRecords = [
    { _id: 'p3', startDate: '2026-05-27', endDate: '2026-06-02' }, // 7 days
    { _id: 'p2', startDate: '2026-04-29', endDate: '2026-05-02' }, // 4 days
    { _id: 'p1', startDate: '2026-04-01', endDate: '2026-04-04' }  // 4 days
  ]
  const beforeThree = structuredClone(threeRecords)
  const app = setup(t)
  list(app, 'periods').reply({ code: 0, data: threeRecords })
  const page = app.launch(route)
  await app.flush()

  // 4、4、7 天的中位数是 4 天（算术均值是 5 天），标签与读屏顺序同步为「通常持续 4 天」
  assert.equal(page.data.avgCycle, 28)
  assert.equal(page.data.avgDuration, 4)
  assert.equal(page.data.durationLabel, '通常持续')
  assert.deepEqual(renderDurationOverviewItem(page.data), { label: '通常持续', value: '4 天', spoken: '通常持续 4 天' })
  assert.deepEqual(threeRecords, beforeThree)

  // 超过 6 次已完成记录时，只取最近 6 个已完成时长 [3, 3, 3, 5, 8, 8] 的中位数 4（全部 7 条中位数为 5、均值为 6）
  const sevenPlusOpen = [
    { _id: 'live', startDate: '2026-10-18', status: 'ongoing', duration: 99 },
    { _id: 'unknown', startDate: '2026-07-16', status: 'unknown-end', duration: 99 },
    { _id: 'r7', startDate: '2026-06-18', endDate: '2026-06-25' }, // 8 days
    { _id: 'r6', startDate: '2026-05-21', endDate: '2026-05-28' }, // 8 days
    { _id: 'r5', startDate: '2026-04-23', endDate: '2026-04-27' }, // 5 days
    { _id: 'r4', startDate: '2026-03-26', endDate: '2026-03-28' }, // 3 days
    { _id: 'r3', startDate: '2026-02-26', endDate: '2026-02-28' }, // 3 days
    { _id: 'r2', startDate: '2026-01-29', endDate: '2026-01-31' }, // 3 days
    { _id: 'r1', startDate: '2026-01-01', endDate: '2026-01-10' }  // 10 days (older than recent 6)
  ]
  const appMany = setup(t)
  list(appMany, 'periods').reply({ code: 0, data: sevenPlusOpen })
  const pageMany = appMany.launch(route)
  await appMany.flush()
  assert.equal(pageMany.data.avgCycle, 28)
  assert.equal(pageMany.data.avgDuration, 4)
  assert.equal(pageMany.data.durationLabel, '通常持续')
  assert.deepEqual(renderDurationOverviewItem(pageMany.data), { label: '通常持续', value: '4 天', spoken: '通常持续 4 天' })
})

test('duration overview falls back to 平均持续 with arithmetic mean without valid intervals and keeps placeholders for default or unsynced data', async (t) => {
  // 同样 4、4、7 天，但各次间隔均超过 60 天无有效周期：回退算术均值 5 天，标题切回「平均持续」，未完成记录不进样本
  const appMean = setup(t)
  list(appMean, 'periods').reply({ code: 0, data: [
    { _id: 'p1', startDate: '2026-01-01', endDate: '2026-01-04' }, // 4 days
    { _id: 'p2', startDate: '2026-03-10', endDate: '2026-03-13' }, // 4 days (gap 68d)
    { _id: 'p3', startDate: '2026-05-20', endDate: '2026-05-26' }, // 7 days (gap 71d)
    { _id: 'unknown', startDate: '2026-08-01', status: 'unknown-end', duration: 99 }, // gap 73d
    { _id: 'live', startDate: '2026-10-18', status: 'ongoing', duration: 99 } // gap 78d
  ] })
  const pageMean = appMean.launch(route)
  await appMean.flush()
  assert.equal(pageMean.data.avgCycle, null)
  assert.equal(pageMean.data.avgDuration, 5)
  assert.equal(pageMean.data.durationLabel, '平均持续')
  assert.deepEqual(renderDurationOverviewItem(pageMean.data), { label: '平均持续', value: '5 天', spoken: '平均持续 5 天' })

  // 有有效周期但只有结束日期不详/进行中：预测默认 5 天绝不冒充历史统计，保留 -- 占位
  const appDefault = setup(t)
  list(appDefault, 'periods').reply({ code: 0, data: [
    { _id: 'u1', startDate: '2026-08-24', status: 'unknown-end', duration: 9 },
    { _id: 'u2', startDate: '2026-09-21', status: 'unknown-end', duration: 9 },
    { _id: 'live', startDate: '2026-10-19', status: 'ongoing', duration: 9 }
  ] })
  const pageDefault = appDefault.launch(route)
  await appDefault.flush()
  assert.equal(pageDefault.data.avgCycle, 28)
  assert.equal(pageDefault.data.avgDuration, null)
  assert.equal(pageDefault.data.durationLabel, '平均持续')
  assert.deepEqual(renderDurationOverviewItem(pageDefault.data), { label: '平均持续', value: '--', spoken: '平均持续 --' })

  // 经期未同步时即使本机有已完成记录也保留 -- 占位
  const appUnsynced = setup(t)
  list(appUnsynced, 'periods').reject(new Error('network down'))
  const pageUnsynced = appUnsynced.launch(route)
  await appUnsynced.flush()
  require('../utils/roomRecordsSync').applyRecordChange({
    collection: 'periods',
    mode: 'add',
    record: { _id: 'local-1', startDate: '2026-05-01', endDate: '2026-05-04' }
  })
  require('../utils/roomRecordsSync').applyRecordChange({
    collection: 'periods',
    mode: 'add',
    record: { _id: 'local-2', startDate: '2026-05-29', endDate: '2026-06-01' }
  })
  assert.equal(pageUnsynced.data.hasLoaded, false)
  assert.equal(pageUnsynced.data.avgCycle, null)
  assert.equal(pageUnsynced.data.avgDuration, null)
  assert.equal(pageUnsynced.data.durationLabel, '平均持续')
  assert.deepEqual(renderDurationOverviewItem(pageUnsynced.data), { label: '平均持续', value: '--', spoken: '平均持续 --' })
})

for (const status of ['paired', 'waiting', null, 'archived']) {
  test(`${status === null ? 'no status' : status}: rows omit authors and notes while same-day memories keep distinct spoken sequence labels`, async (t) => {
    const app = setup(t)
    const reply = data => listed(data, status)
    list(app, 'periods').reply(reply([
      { _id: 'p-mine', startDate: '2026-09-01', endDate: '2026-09-03', createdByMe: true, flow: 'heavy', symptoms: ['cramps'] },
      { _id: 'p-theirs', startDate: '2026-08-01', endDate: '2026-08-03', createdByMe: false },
      { _id: 'p-old', startDate: '2026-07-01', endDate: '2026-07-02' }
    ]))
    list(app, 'memories').reply(reply([
      { _id: 'mine', date: '2026-09-18', note: '散步', createdByMe: true },
      { _id: 'theirs', date: '2026-09-18', note: ' ', createdByMe: false },
      { _id: 'old', date: '2026-09-02', note: '旧记录' }
    ]))
    const page = app.launch(route)
    await app.flush()
    assert.deepEqual(periodRows(page).map(row => row.authorLabel), [undefined, undefined, undefined])
    assert.equal(periodRows(page)[0].flowLabel, '量多')
    assert.deepEqual(periodRows(page)[0].symptomLabels, ['痛经'])
    await app.dispatch(page, 'selectSegment', dataset({ segment: 'memory' }))
    await app.dispatch(page, 'toggleMonth', dataset({ key: '2026-09' }))
    const rows = page.data.memoryGroups.flatMap(group => group.records)
    const nbsp = String.fromCharCode(0x00a0)
    assert.deepEqual(rows.map(row => row.authorLabel), [undefined, undefined, undefined])
    assert.deepEqual(rows.map(row => row.ariaLabel), [
      `编辑欢乐时光，9月18⁠日，第 1${nbsp}次`,
      `编辑欢乐时光，9月18⁠日，第 2${nbsp}次`,
      '编辑欢乐时光，9月2⁠日'
    ])
    assert.doesNotMatch(JSON.stringify(page.data.memoryGroups), /散步|旧记录|我记的|TA 记的|未写正文/)
  })
}

test('each record tab show reads both lists once, looks no Room up, and an unchanged show adds no row renders', async (t) => {
  const app = setup(t)
  list(app, 'periods').reply({ code: 0, roomStatus: 'paired', data: [
    { _id: 'p-mine', startDate: '2026-09-01', endDate: '2026-09-03', createdByMe: true },
    { _id: 'p-theirs', startDate: '2026-08-01', endDate: '2026-08-03', createdByMe: false }
  ] })
  list(app, 'memories').reply({ code: 0, roomStatus: 'paired', data: [
    { _id: 'mine', date: '2026-09-18', note: '散步', createdByMe: true },
    { _id: 'theirs', date: '2026-09-02', note: '', createdByMe: false }
  ] })
  const page = app.launch(route)
  await app.flush()
  assert.deepEqual(app.cloud.calls.map(call => [call.name, call.data.action, call.data.collection]), [['dataOp', 'list', 'periods'], ['dataOp', 'list', 'memories']])
  // Only row renders count: the first show starts with nothing to list.
  const rowWrites = key => writes(page, key).filter(rows => rows.length)
  assert.deepEqual(rowWrites('periodGroups').map(periodGroupAuthors), [[undefined, undefined]])
  assert.deepEqual(rowWrites('periodGroups').map(groups => groups.flatMap(year => year.months.flatMap(month => month.records.map(row => row._id)))), [['p-mine', 'p-theirs']])
  assert.deepEqual(rowWrites('memoryGroups').map(groups => groups.map(group => group.count)), [[2]])
  await app.dispatch(page, 'selectSegment', dataset({ segment: 'memory' }))
  await app.dispatch(page, 'toggleMonth', dataset({ key: '2026-09' }))
  assert.deepEqual(groupAuthors(page.data.memoryGroups), [undefined, undefined])
  app.hide()
  app.show()
  await app.flush()
  assert.deepEqual(listCalls(app).map(call => call.data.collection), bothLists(2))
  assert.equal(rowWrites('periodGroups').length, 1, 'an unchanged show adds no period row render')
  assert.equal(rowWrites('memoryGroups').length, 1, 'an unchanged show adds no memory group render')
  assert.equal(roomLookups(app), 0)
})

test('switching rooms clears the prior Room records and loads the new Room without exposing authors', async (t) => {
  const app = setup(t)
  const memories = [{ _id: 'mine', date: '2026-09-18', note: '旧房备注', createdByMe: true }]
  list(app, 'periods').reply({ code: 0, roomStatus: 'paired', data: [] })
  list(app, 'memories').reply({ code: 0, data: memories })
  const page = app.launch(route)
  await app.flush()
  await app.dispatch(page, 'selectSegment', dataset({ segment: 'memory' }))
  await app.dispatch(page, 'toggleMonth', dataset({ key: '2026-09' }))
  await app.flush()
  assert.deepEqual(groupAuthors(page.data.memoryGroups), [undefined])
  // This device now holds another Room whose lists bring back no status.
  app.wx.setStorageSync('roomCode', 'ROOM02')
  list(app, 'periods').reply({ code: 0, data: [] })
  await page.onPullDownRefresh()
  await app.flush()
  assert.equal(listCalls(app).at(-1).data.roomCode, 'ROOM02')
  assert.deepEqual(groupAuthors(page.data.memoryGroups), [undefined])
  list(app, 'memories').reply({ code: 0, roomStatus: 'paired', data: memories })
  await page.onPullDownRefresh()
  await app.flush()
  assert.deepEqual(groupAuthors(page.data.memoryGroups), [undefined])
  assert.equal(roomLookups(app), 0)
})

test('June 12 keeps both Friday memories and editor identities without exposing authors or legacy notes in the six-entry list', async (t) => {
  const app = setup(t, { now: '2026-06-22T12:00:00+08:00' })
  list(app, 'memories').reply({ code: 0, roomStatus: 'paired', data: [
    { _id: 'may16', date: '2026-05-16' },
    { _id: 'may28', date: '2026-05-28' },
    { _id: 'jun03', date: '2026-06-03' },
    { _id: 'morning', date: '2026-06-12', note: '看海', createdByMe: true },
    { _id: 'evening', date: '2026-06-12', note: '晚餐', createdByMe: false },
    { _id: 'jun20', date: '2026-06-20', note: '散步' }
  ] })
  const page = app.launch(route)
  await app.flush()
  await app.dispatch(page, 'selectSegment', dataset({ segment: 'memory' }))
  assert.deepEqual([page.data.memoryCount, page.data.memoryYearCount], [6, 6])
  const [june, may] = page.data.memoryGroups
  assert.deepEqual([june.count, may.count], [4, 2])
  assert.deepEqual(june.records.map(row => [row._id, row.weekday, row.authorLabel, row.note]), [
    ['jun20', '周六', undefined, undefined],
    ['morning', '周五', undefined, undefined],
    ['evening', '周五', undefined, undefined],
    ['jun03', '周三', undefined, undefined]
  ])
  const row = allElements(tabTemplate).find(node => node.attrs.bindtap === 'editMemory')
  for (const [item, id, seq] of [[june.records[1], 'morning', '当天第 1\xA0次'], [june.records[2], 'evening', '当天第 2\xA0次']]) {
    await app.dispatch(page, 'editMemory', dataset({ id: renderWxmlAttribute(row.attrs['data-id'], { item }) }))
    const editor = app.currentPage
    assert.deepEqual([editor.data.id, editor.data.date, editor.data.memorySequenceNotice], [id, '2026-06-12', seq])
    await app.dispatch(editor, 'goBack')
    await app.flush()
    assert.equal(app.currentPage, page)
  }
})

test('legacy memory notes are ignored in the record tab and rows render 日期打点 without 未写正文', async (t) => {
  const app = setup(t, { segment: 'memory' })
  const note = '第一行\n' + 'x'.repeat(496)
  list(app, 'memories').reply({ code: 0, data: [
    { _id: 'long', date: '2025-12-31', note },
    { _id: 'blank', date: '2025-12-30', note: '  \n ' },
    { _id: 'empty', date: '2025-12-29' }
  ] })
  const page = app.launch(route)
  await app.flush()
  const [group] = page.data.memoryGroups
  const [long, blank, empty] = group.records
  assert.deepEqual([long.dayLabel, long.weekday, long.note], ['2025年12月31⁠日', '周三', undefined])
  assert.equal(allElements(tabTemplate).some(node => node.classes.includes('memory-note') || node.classes.includes('memory-no-note')), false)
  for (const item of [long, blank, empty]) {
    const data = { ...page.data, group, item }
    assert.equal(draws(data, node => node.classes.includes('memory-sequence')), true)
  }
  assert.doesNotMatch(tabWxml, /未写正文|共同点滴|memory-no-note|memory-note/)
  assert.match(tabWxml, /欢乐时光统计/)
  await app.dispatch(page, 'editMemory', dataset({ id: 'empty' }))
  assert.equal(app.currentPage.data.id, 'empty')
  assert.equal(app.currentPage.data.note, undefined)
})

test('memory month cards sort across years, preserve same-day records and match the calendar recap count', async (t) => {
  const app = setup(t, { segment: 'memory' })
  const records = [
    { _id: 'nye', date: '2025-12-31', note: '跨年烟花' },
    { _id: 'first', date: '2026-10-01', note: '十月第一天' },
    { _id: 'a1', date: '2026-10-08', note: '海边散步' },
    { _id: 'a2', date: '2026-10-08', note: '' },
    { _id: 'sep', date: '2026-09-30', note: '月末晚餐' }
  ]
  list(app, 'memories').reply({ code: 0, data: records })
  const page = app.launch(route)
  await app.flush()
  let groups = page.data.memoryGroups
  assert.deepEqual(groups.map(group => [group.key, group.title]), [
    ['2026-10', '2026年10月 · 3 次'], ['2026-09', '2026年9月 · 1 次'], ['2025-12', '2025年12月 · 1 次']
  ])
  assert.equal(groups[0].ariaLabel, '2026年10月，3 次欢乐时光，已展开')
  assert.equal(draws({ ...page.data, group: groups[1], item: groups[1].records[0] }, node => node.classes.includes('memory-sequence')), false)
  assert.equal(draws({ ...page.data, group: groups[0], item: groups[0].records[0] }, node => node.classes.includes('memory-sequence')), true)
  assert.deepEqual(groups[0].records.map(row => [row._id, row.dayLabel]), [['a1', '10月8⁠日'], ['a2', '10月8⁠日'], ['first', '10月1⁠日']])
  assert.equal(Object.hasOwn(groups[0].records[1], 'note'), false)
  await app.dispatch(page, 'toggleMonth', dataset({ key: '2025-12' }))
  groups = page.data.memoryGroups
  assert.equal(draws({ ...page.data, group: groups[0], item: groups[0].records[0] }, node => node.classes.includes('memory-sequence')), true, 'a visited month stays mounted after collapsing')
  assert.equal(draws({ ...page.data, group: groups[2], item: groups[2].records[0] }, node => node.classes.includes('memory-sequence')), true, 'first expansion mounts this month')
  assert.equal(draws({ ...page.data, group: groups[1], item: groups[1].records[0] }, node => node.classes.includes('memory-sequence')), false, 'an untouched month stays unmounted')
  assert.equal(groups[2].records[0].dayLabel, '2025年12月31⁠日')
  const { buildHomeCalendarState } = require('../utils/homeCalendarState')
  const projection = buildHomeCalendarState({ year: 2026, month: 9, today: '2026-10-20', periods: [], memories: records })
  assert.equal(projection.monthlyRecap.memorySummary, '留下 3 条欢乐时光')
  assert.equal(groups[0].count, 3)
})

test('period rulers locate May 4-8 and June 1-5 on their own month scales without changing the overview', async (t) => {
  const app = setup(t, { now: '2026-06-22T12:00:00+08:00' })
  list(app, 'periods').reply({ code: 0, data: [
    { _id: 'may', startDate: '2026-05-04', endDate: '2026-05-08' },
    { _id: 'june', startDate: '2026-06-01', endDate: '2026-06-05' }
  ] })
  const page = app.launch(route)
  await app.flush()
  const { periodGroups, periodCount, avgCycle, avgDuration } = app.rendered(page)
  assert.deepEqual(periodGroups[0].months.map(month => [month.key, month.days, month.records[0].ruler]), [
    ['2026-06', 30, { first: 1, last: 5 }],
    ['2026-05', 31, { first: 4, last: 8 }]
  ])
  assert.deepEqual([periodCount, avgCycle, avgDuration], [2, 28, 5])
})

test('period rulers clip only the drawing at month end and never invent dates or duration', async (t) => {
  const app = setup(t, { now: '2026-03-02T12:00:00+08:00' })
  list(app, 'periods').reply({ code: 0, data: [
    { _id: 'ongoing', startDate: '2026-02-27', status: 'ongoing' },
    { _id: 'unknown', startDate: '2026-02-22', status: 'unknown-end', duration: 9 },
    { _id: 'invalid', startDate: '2026-02-19', endDate: '2026-02-29' },
    { _id: 'december', startDate: '2024-12-30', endDate: '2025-01-03' },
    { _id: 'single', startDate: '2024-02-29', endDate: '2024-02-29' },
    { _id: 'leap', startDate: '2024-02-28', endDate: '2024-03-02' }
  ] })
  const page = app.launch(route)
  await app.flush()
  const months = page.data.periodGroups.flatMap(year => year.months)
  assert.deepEqual(months.map(month => [month.key, month.days]), [['2026-02', 28], ['2024-12', 31], ['2024-02', 29]])
  assert.deepEqual(periodRows(page).map(row => [row._id, row.ruler, row.durationText]), [
    ['ongoing', { first: 27, last: 28 }, '进行中'],
    ['unknown', { first: 22, last: 22 }, '结束日期不详'],
    ['invalid', null, '结束日期不详'],
    ['december', { first: 30, last: 31 }, '5 天'],
    ['single', { first: 29, last: 29 }, '1 天'],
    ['leap', { first: 28, last: 29 }, '4 天']
  ])
  assert.match(months[0].records[0].dateLabel, /^2月27⁠日.3月2⁠日$/)
  assert.match(months[1].records[0].dateLabel, /^2024年12月30⁠日.2025年1月3⁠日$/)
})

test('one silent ruler per valid period row follows Today when the tab reopens', async (t) => {
  const app = setup(t)
  list(app, 'periods').reply({ code: 0, data: [
    { _id: 'live', startDate: '2026-10-18', status: 'ongoing' },
    { _id: 'broken', startDate: '2026-10-02', endDate: '2026-10-32' }
  ] })
  const page = app.launch(route)
  await app.flush()
  const row = allElements(tabTemplate).find(node => node.attrs.bindtap === 'editPeriod')
  const rulers = allElements(row.children).filter(node => node.classes.includes('period-ruler'))
  assert.equal(rulers.length, 1)
  const [ruler] = rulers
  assert.equal(ruler.attrs['aria-hidden'], 'true')
  assert.equal(ruler.children.length, 0, 'calendar days are not a list of nodes')
  for (let node = ruler; node !== row; node = node.parent) {
    assert.equal(node.attrs['wx:for'], undefined)
    assert.equal(node.attrs.bindtap, undefined)
  }
  const scale = index => {
    const data = app.rendered(page)
    const yearGroup = data.periodGroups[0]
    const group = yearGroup.months[0]
    const scope = { ...data, yearGroup, group, item: group.records[index] }
    return draws(scope, node => node === ruler) ? renderWxmlAttribute(ruler.attrs.style, scope) : null
  }
  assert.equal(scale(0), '--month-days: 31; --first-day: 18; --last-day: 20')
  assert.equal(scale(1), null)
  app.hide()
  await app.advance(24 * 60 * 60 * 1000)
  app.show()
  await app.flush()
  assert.equal(scale(0), '--month-days: 31; --first-day: 18; --last-day: 21')
})

test('same-range period rows speak their duration without paired author or legacy note and open the chosen identity', async (t) => {
  const app = setup(t)
  const records = [
    { _id: 'mine', startDate: '2026-06-01', endDate: '2026-06-05', createdByMe: true, flow: 'light', note: '清晨' },
    { _id: 'theirs', startDate: '2026-06-01', endDate: '2026-06-05', createdByMe: false, flow: 'heavy', note: '傍晚' }
  ]
  list(app, 'periods').reply(listed(records, 'paired'))
  const page = app.launch(route)
  await app.flush()
  const { attrs } = allElements(tabTemplate).find(node => node.attrs.bindtap === 'editPeriod')
  const labels = () => periodRows(page).map(item => renderWxmlAttribute(attrs['aria-label'], { item }))
  assert.match(labels()[0], /6月1⁠日.6月5⁠日，5 天$/)
  assert.match(labels()[1], /6月1⁠日.6月5⁠日，5 天$/)
  for (const label of labels()) assert.doesNotMatch(label, /我记的|TA 记的|清晨|傍晚/)
  for (const item of periodRows(page)) {
    await app.dispatch(page, 'editPeriod', dataset({ id: renderWxmlAttribute(attrs['data-id'], { item }) }))
    const expectedFlow = records.find(record => record._id === item._id).flow
    assert.deepEqual([app.currentPage.data.id, app.currentPage.data.flow, app.currentPage.data.note], [item._id, expectedFlow, undefined])
    await app.dispatch(app.currentPage, 'goBack')
    await app.flush()
  }
  list(app, 'periods').reply(listed(records, 'waiting'))
  await page.onPullDownRefresh()
  assert.equal(labels().length, 2)
  for (const label of labels()) assert.doesNotMatch(label, /我记的|TA 记的|清晨|傍晚/)
})

test('period year and month groups use the start month once, newest first, while preserving record identity and state', async (t) => {
  const app = setup(t)
  const records = [
    { _id: 'cross-year', startDate: '2024-12-28', endDate: '2025-01-02', note: '跨年合成记录' },
    { _id: 'cross-month', startDate: '2025-03-30', endDate: '2025-04-03', flow: 'heavy', symptoms: ['cramps'], createdByMe: false },
    { _id: 'same-a', startDate: '2025-03-30', status: 'unknown-end' },
    { _id: 'early', startDate: '2025-03-01', endDate: '2025-03-02' },
    { _id: 'january', startDate: '2025-01-12', endDate: '2025-01-12' },
    { _id: 'live', startDate: '2026-09-30', status: 'ongoing', createdByMe: true }
  ]
  list(app, 'periods').reply({ code: 0, roomStatus: 'paired', data: records })
  const page = app.launch(route)
  await app.flush()
  assert.deepEqual(page.data.periodGroups.map(year => [year.title, year.months.map(month => [month.key, month.title, month.records.map(row => row._id)])]), [
    ['2026年', [['2026-09', '9月', ['live']]]],
    ['2025年', [['2025-03', '3月', ['cross-month', 'same-a', 'early']], ['2025-01', '1月', ['january']]]],
    ['2024年', [['2024-12', '12月', ['cross-year']]]]
  ])
  const rows = page.data.periodGroups.flatMap(year => year.months.flatMap(month => month.records))
  assert.equal(page.data.periodCount, records.length)
  assert.deepEqual(rows.map(row => row.durationText), ['进行中', '5 天', '结束日期不详', '2 天', '1 天', '6 天'])
  assert.equal(rows[0].authorLabel, undefined)
  assert.equal(rows[1].authorLabel, undefined)
  assert.equal(rows[1].flowLabel, '量多')
  assert.deepEqual(rows[1].symptomLabels, ['痛经'])
  assert.equal(Object.hasOwn(rows.at(-1), 'note'), false)
  assert.doesNotMatch(JSON.stringify(page.data.periodGroups), /跨年合成记录|我记的|TA 记的/)
  assert.equal(new Set(rows.map(row => row._id)).size, records.length)
})

for (const scenario of [
  { name: 'March to April', record: { _id: 'spec-cross-month', startDate: '2025-03-30', endDate: '2025-04-03' }, months: [[2025, 2, ['2025-03-30', '2025-03-31']], [2025, 3, ['2025-04-01', '2025-04-02', '2025-04-03']]] },
  { name: 'December to January', record: { _id: 'spec-cross-year', startDate: '2024-12-28', endDate: '2025-01-02' }, months: [[2024, 11, ['2024-12-28', '2024-12-29', '2024-12-30', '2024-12-31']], [2025, 0, ['2025-01-01', '2025-01-02']]] },
  { name: 'ongoing March through today in April', record: { _id: 'spec-live', startDate: '2026-03-30', status: 'ongoing' }, months: [[2026, 2, ['2026-03-30', '2026-03-31']], [2026, 3, ['2026-04-01', '2026-04-02']]] }
]) {
  test(`period grouping keeps one record while both calendar months retain coverage: ${scenario.name}`, async (t) => {
    const { buildHomeCalendarState } = require('../utils/homeCalendarState')
    const app = setup(t, { now: '2026-04-02T12:00:00+08:00' })
    list(app, 'periods').reply({ code: 0, data: [scenario.record] })
    const page = app.launch(route)
    await app.flush()
    assert.deepEqual(page.data.periodGroups.flatMap(year => year.months.map(month => [month.key, month.records.map(row => row._id)])), [[scenario.record.startDate.slice(0, 7), [scenario.record._id]]])
    for (const [year, month, dates] of scenario.months) {
      const state = buildHomeCalendarState({ year, month, today: '2026-04-02', periods: [scenario.record], memories: [] })
      assert.deepEqual(state.days.filter(day => day.isPeriod).map(day => day.date), dates)
    }
  })
}

const periodExpansion = page => page.data.periodGroups.flatMap(year => year.months.map(month => [month.key, month.expanded]))

test('period month choices are immediate, page-local and survive refresh failure and segment switches', async (t) => {
  const app = setup(t)
  const records = [
    { _id: 'recent', startDate: '2026-10-01', endDate: '2026-10-05' },
    { _id: 'older', startDate: '2025-10-01', status: 'unknown-end' }
  ]
  list(app, 'periods').reply({ code: 0, roomStatus: 'paired', data: records })
  const page = app.launch(route)
  await app.flush()
  assert.deepEqual(periodExpansion(page), [['2026-10', true], ['2025-10', true]])
  assert.equal(page.data.periodGroups[0].months[0].ariaLabel, '2026年10月，已展开，收起经期记录')
  const monthCount = allElements(tabTemplate).find(node => node.classes.includes('month-count'))
  assert.ok(monthCount, 'the collapsed period month has a visible count')
  assert.equal(monthCount.parent.classes.includes('month-header-text'), true, 'the count sits beside the month name')
  assert.equal(draws({ ...page.data, yearGroup: page.data.periodGroups[0], group: page.data.periodGroups[0].months[0] }, node => node === monthCount), false, 'expanded months do not repeat the count')
  const navigations = app.navigation.length
  const storage = structuredClone(app.storage)
  await app.dispatch(page, 'togglePeriodMonth', dataset({ key: '2026-10' }))
  assert.equal(app.navigation.length, navigations)
  assert.deepEqual(periodExpansion(page), [['2026-10', false], ['2025-10', true]])
  assert.equal(page.data.periodGroups[0].months[0].count, 1)
  assert.equal(page.data.periodGroups[0].months[0].countText, '1 条')
  assert.ok(draws({ ...page.data, yearGroup: page.data.periodGroups[0], group: page.data.periodGroups[0].months[0] }, node => node === monthCount), 'the collapsed month draws its existing count')
  assert.equal(page.data.periodGroups[0].months[0].ariaLabel, '2026年10月，已收起，展开经期记录')
  assert.equal(page.data.periodGroups[0].months[0].toggleLabel, '展开')
  assert.deepEqual(app.storage, storage)
  await app.dispatch(page, 'selectSegment', dataset({ segment: 'memory' }))
  await app.dispatch(page, 'selectSegment', dataset({ segment: 'period' }))
  await page.onPullDownRefresh()
  const before = structuredClone(page.data.periodGroups)
  list(app, 'periods').reject(new Error('network down'))
  app.respondNext('showModal', { confirm: false })
  await page.onPullDownRefresh()
  assert.deepEqual(page.data.periodGroups, before)
  list(app, 'periods').reply({ code: 0, data: records })
  await app.dispatch(page, 'loadData')
  assert.deepEqual(periodExpansion(page), [['2026-10', false], ['2025-10', true]])
  app.wx.reLaunch({ url: route })
  await app.flush()
  assert.deepEqual(periodExpansion(app.currentPage), [['2026-10', true], ['2025-10', true]])
  list(app, 'periods').reply({ code: 0, data: [] })
  await app.dispatch(app.currentPage, 'loadData')
  assert.deepEqual(app.currentPage.data.periodGroups, [])
  assert.equal(app.currentPage.data.loadFailed, false)
})

test('period years collapse independently, retain month choices across refresh and reset on a new page', async (t) => {
  const app = setup(t)
  const records = [
    { _id: 'oct', startDate: '2026-10-01', endDate: '2026-10-05' },
    { _id: 'sep', startDate: '2026-09-01', status: 'unknown-end' },
    { _id: 'old', startDate: '2025-12-28', endDate: '2026-01-02' }
  ]
  list(app, 'periods').reply({ code: 0, data: records })
  const page = app.launch(route)
  await app.flush()
  const years = () => page.data.periodGroups.map(year => [year.key, year.expanded])
  assert.deepEqual(years(), [['2026', true], ['2025', true]])
  await app.dispatch(page, 'togglePeriodMonth', dataset({ key: '2026-09' }))
  const storage = structuredClone(app.storage)
  const navigations = app.navigation.length
  await app.dispatch(page, 'togglePeriodYear', dataset({ key: '2026' }))
  assert.deepEqual(years(), [['2026', false], ['2025', true]])
  assert.equal(page.data.periodGroups[0].ariaLabel, '2026年，已收起，展开经期记录')
  assert.equal(page.data.periodGroups[0].toggleLabel, '展开')
  assert.equal(app.navigation.length, navigations)
  await app.dispatch(page, 'selectSegment', dataset({ segment: 'memory' }))
  await app.dispatch(page, 'selectSegment', dataset({ segment: 'period' }))
  await page.onPullDownRefresh()
  assert.deepEqual(years(), [['2026', false], ['2025', true]])
  await app.dispatch(page, 'togglePeriodYear', dataset({ key: '2026' }))
  assert.deepEqual(years(), [['2026', true], ['2025', true]])
  assert.deepEqual(periodExpansion(page), [['2026-10', true], ['2026-09', false], ['2025-12', true]])
  assert.deepEqual(app.storage, storage)
  app.wx.reLaunch({ url: route })
  await app.flush()
  assert.ok(app.currentPage.data.periodGroups.every(year => year.expanded))
  assert.ok(periodExpansion(app.currentPage).every(([, expanded]) => expanded))
})

test('only an already visited period list survives segment changes and it is hidden from touch and reading', async t => {
  const app = setup(t, { segment: 'memory' })
  const record = { _id: 'p1', startDate: '2026-08-02', endDate: '2026-08-03', note: '仅当前房间' }
  list(app, 'periods').reply(listed([record], 'paired'))
  const page = app.launch(route)
  await app.flush()
  const tree = allElements(tabTemplate).find(node => node.classes.includes('period-year-list'))
  const mounted = () => draws(page.data, node => node === tree)
  const select = segment => app.dispatch(page, 'selectSegment', dataset({ segment }))
  assert.equal(mounted(), false, 'opening memories directly does not build period rows')
  await select('period')
  assert.equal(mounted(), true)
  await select('memory')
  assert.equal(mounted(), true, 'the previously rendered period list should survive the return trip')
  const boundary = tree.parent
  assert.ok(boundary)
  for (const name of ['hidden', 'aria-hidden']) assert.equal(renderWxmlAttribute(boundary.attrs[name], page.data), 'true')
  await app.dispatch(page, 'editPeriod', dataset({ id: record._id }))
  await app.dispatch(page, 'togglePeriodYear', dataset({ key: '2026' }))
  assert.equal(app.currentPage, page)
  assert.equal(page.data.periodGroups[0].expanded, true)
  await select('period')
  for (const name of ['hidden', 'aria-hidden']) assert.equal(renderWxmlAttribute(boundary.attrs[name], page.data), 'false')
  assert.deepEqual(listCalls(app).map(call => call.data.collection), bothLists(1))
  await select('memory')
  app.storage.roomCode = 'ROOM02'
  require('../utils/roomRecordsSync').readCurrentRoom()
  await app.flush()
  assert.equal(mounted(), false)
  assert.deepEqual(page.data.periodGroups, [])
  list(app, 'periods').reply(listed([{ ...record, _id: 'p2', note: '新的房间' }], 'paired'))
  await page.onPullDownRefresh()
  assert.equal(page.data.periodCount, 1)
  assert.equal(mounted(), false, 'a different Room has not visited the period list')
})

test('a queued period action after switching to memories cannot navigate or retry either list', async t => {
  const app = setup(t)
  list(app, 'periods').reply(listed([{ _id: 'p', startDate: '2026-06-01', endDate: '2026-06-05' }], 'paired'))
  const page = app.launch(route)
  await app.flush()
  await app.dispatch(page, 'selectSegment', dataset({ segment: 'memory' }))
  await app.dispatch(page, 'loadData')
  await app.dispatch(page, 'addPeriod')
  assert.deepEqual([listCalls(app).length, app.currentPage.route], [2, 'pages/period/period'])
})

test('returning to periods keeps only visited memory rows mounted, hidden and inert', async t => {
  const app = setup(t)
  const memories = [{ _id: 'old', date: '2025-10-10', note: '旧月' }, { _id: 'new', date: '2026-10-01', note: '本月' }]
  list(app, 'memories').reply(listed(memories, 'paired'))
  const page = app.launch(route)
  await app.flush()
  const panel = allElements(tabTemplate).find(node => node.classes.includes('memory-segment'))
  const mounted = index => draws({ ...page.data, group: page.data.memoryGroups[index] }, node => node.attrs.bindtap === 'editMemory')
  const select = segment => app.dispatch(page, 'selectSegment', dataset({ segment }))
  assert.equal(mounted(0), false)
  await select('memory')
  assert.equal(mounted(0), true)
  assert.equal(mounted(1), false)
  await select('period')
  assert.equal(mounted(0), true)
  assert.equal(mounted(1), false)
  for (const name of ['hidden', 'aria-hidden']) assert.equal(renderWxmlAttribute(panel.attrs[name], page.data), 'true')
  await app.dispatch(page, 'loadMemoryData')
  await app.dispatch(page, 'addMemory')
  await app.dispatch(page, 'editMemory', dataset({ id: 'new' }))
  assert.deepEqual([listCalls(app).length, app.currentPage.route], [2, 'pages/period/period'])
  await select('memory')
  for (const name of ['hidden', 'aria-hidden']) assert.equal(renderWxmlAttribute(panel.attrs[name], page.data), 'false')
  await app.dispatch(page, 'toggleMonth', dataset({ key: '2025-10' }))
  await select('period')
  assert.equal(mounted(1), true)
  app.storage.roomCode = 'ROOM02'
  require('../utils/roomRecordsSync').readCurrentRoom()
  assert.equal(draws(page.data, node => node === panel), false)
  assert.deepEqual(page.data.memoryGroups, [])
})

for (const { segment, retry } of segments) {
  test(`hidden ${segment} panel ignores queued add, retry and segment taps after leaving for Settings`, async t => {
    const app = setup(t, { segment })
    list(app, 'periods').reply(listed([segments[0].record], 'paired'))
    list(app, 'memories').reply(listed([segments[1].record], 'paired'))
    const page = app.launch(route)
    await app.flush()
    app.cloud.when('getMyRoom').reply({ code: 0, room: { roomCode: 'ROOM01', status: 'paired' } })
    app.wx.switchTab({ url: '/pages/settings/settings' })
    await app.flush()
    assert.equal(page.data.pageHidden, true)
    const before = listCalls(app).length
    await app.dispatch(page, retry)
    await app.dispatch(page, segment === 'period' ? 'addPeriod' : 'addMemory')
    await app.dispatch(page, 'selectSegment', dataset({ segment: segment === 'period' ? 'memory' : 'period' }))
    assert.deepEqual([listCalls(app).length, app.currentPage.route, page.data.segment], [before, 'pages/settings/settings', segment])
  })
}

test('1000 records: ten switches keep folded years out of the remounted list and send no extra list requests', async (t) => {
  const { buildRecords } = await import('./tools/recordTabPerformance.mjs')
  const { periods, memories } = buildRecords(1000, '2026-09-30')
  const app = setup(t)
  list(app, 'periods').reply(listed(periods, 'paired'))
  list(app, 'memories').reply(listed(memories, 'paired'))
  const page = app.launch(route)
  await app.flush()
  assert.deepEqual(listCalls(app).map(call => call.data.collection), bothLists(1))
  assert.equal(periodRows(page).length, 400)
  assert.equal(memoryRowIds(page).length, 600)
  const year = () => page.data.periodGroups.find(group => group.key === '2025')
  const row = allElements(tabTemplate).find(node => node.attrs.bindtap === 'editPeriod')
  const mounted = () => draws({ ...page.data, yearGroup: year(), group: year().months[0] }, node => node === row)
  const toggle = () => app.dispatch(page, 'togglePeriodYear', dataset({ key: '2025' }))
  const edit = () => app.dispatch(page, 'editPeriod', dataset({ id: year().months[0].records[0]._id }))
  assert.equal(mounted(), true)
  await toggle()
  assert.equal(mounted(), true, 'content stays in the grid during collapse')
  const grid = allElements(tabTemplate).find(node => node.classes.includes('period-year')).children.find(node => node.classes.includes('fold-grid'))
  assert.equal(renderWxmlAttribute(grid.attrs['aria-hidden'], { yearGroup: year() }), 'true')
  await edit()
  assert.equal(app.currentPage.route, 'pages/period/period')
  const start = page.setDataCalls.length
  for (let i = 0; i < 10; i++) {
    const segment = i % 2 ? 'period' : 'memory'
    await app.dispatch(page, 'selectSegment', dataset({ segment }))
    assert.equal(page.data.segment, segment)
  }
  await app.flush()
  assert.deepEqual(listCalls(app).map(call => call.data.collection), bothLists(1))
  assert.equal(page.setDataCalls.slice(start).some(patch => 'periodGroups' in patch || 'memoryGroups' in patch), false)
  assert.equal(year().expanded, false)
  assert.equal(mounted(), false, 'do not rebuild a collapsed year after returning to the segment')
  await toggle()
  assert.equal(mounted(), true)
  assert.equal(renderWxmlAttribute(grid.attrs['aria-hidden'], { yearGroup: year() }), 'false')
  await edit()
  assert.equal(app.currentPage.data.id, year().months[0].records[0]._id)
})

test('1000 records: a late period tap cannot cross segments and saving reopens the exact destination year and month', async (t) => {
  const { buildRecords } = await import('./tools/recordTabPerformance.mjs')
  const { periods, memories } = buildRecords(1000, '2026-09-30')
  const app = setup(t)
  list(app, 'periods').reply(listed(periods, 'paired'))
  list(app, 'memories').reply(listed(memories, 'paired'))
  const page = app.launch(route)
  await app.flush()
  const year = () => page.data.periodGroups.find(group => group.key === '2025')
  const december = () => year().months.find(group => group.key === '2025-12')
  const edit = () => app.dispatch(page, 'editPeriod', dataset({ id: periods[0]._id }))
  await app.dispatch(page, 'togglePeriodMonth', dataset({ key: '2025-12' }))
  await app.dispatch(page, 'togglePeriodYear', dataset({ key: '2025' }))
  await app.dispatch(page, 'selectSegment', dataset({ segment: 'memory' }))
  await edit()
  assert.equal(app.currentPage.route, 'pages/period/period')
  await app.dispatch(page, 'selectSegment', dataset({ segment: 'period' }))
  assert.equal(year().expanded, false)
  assert.equal(december().expanded, false)
  const before = page.setDataCalls.length
  await edit()
  const moved = { ...periods[0], startDate: '2025-12-29', endDate: '2026-01-02' }
  assert.equal(app.currentPage.data.id, moved._id)
  await changeEditorDate(app, app.currentPage, 'onStartChange', moved.startDate)
  await changeEditorDate(app, app.currentPage, 'onEndChange', moved.endDate)
  app.cloud.when({ name: 'dataOp', data: { action: 'update', collection: 'periods', id: moved._id } }).reply({ code: 0, record: moved })
  list(app, 'periods').reply(listed([moved, ...periods.slice(1)], 'paired'))
  await app.dispatch(app.currentPage, 'save')
  await app.flush()
  assert.equal(app.currentPage, page)
  assert.equal(page.data.segment, 'period')
  assert.equal(year().expanded, true)
  assert.equal(december().expanded, true)
  assert.equal(december().records[0]._id, moved._id)
  assert.deepEqual(december().records[0].ruler, { first: 29, last: 31 })
  assert.equal(periodRows(page).filter(row => row._id === moved._id).length, 1)
  assert.equal(page.setDataCalls.slice(before).some(patch => 'memoryGroups' in patch), false)
})

test('folded period years and months ignore late taps until the row is visible again', async (t) => {
  const app = setup(t)
  list(app, 'periods').reply({ code: 0, data: [{ _id: 'late', startDate: '2026-06-01', endDate: '2026-06-05' }] })
  const page = app.launch(route)
  await app.flush()
  const year = () => app.dispatch(page, 'togglePeriodYear', dataset({ key: '2026' }))
  const month = () => app.dispatch(page, 'togglePeriodMonth', dataset({ key: '2026-06' }))
  const edit = () => app.dispatch(page, 'editPeriod', dataset({ id: 'late' }))

  await year()
  await month()
  assert.deepEqual(periodExpansion(page), [['2026-06', true]], 'hidden month keeps its choice')
  await edit()
  assert.equal(app.currentPage, page)
  await year()
  await month()
  await edit()
  assert.equal(app.currentPage, page)
  await month()
  await edit()
  assert.equal(app.currentPage.data.id, 'late')
})

test('a late period month tap after a Room change cannot collapse the new Room or retain the old ruler', async (t) => {
  const app = setup(t)
  list(app, 'periods').reply({ code: 0, data: [{ _id: 'old', startDate: '2026-06-01', endDate: '2026-06-05' }] })
  const page = app.launch(route)
  await app.flush()
  assert.equal(periodRows(page)[0]._id, 'old')
  app.wx.setStorageSync('roomCode', 'ROOM02')
  await app.dispatch(page, 'togglePeriodMonth', dataset({ key: '2026-06' }))
  assert.deepEqual(page.data.periodGroups, [])
  list(app, 'periods').reply({ code: 0, data: [{ _id: 'new', startDate: '2026-06-10', status: 'unknown-end' }] })
  await page.onPullDownRefresh()
  assert.deepEqual(periodExpansion(page), [['2026-06', true]])
  assert.deepEqual(periodRows(page).map(row => [row._id, row.ruler]), [['new', { first: 10, last: 10 }]])
})

test('period saves expand their destination month, moves remove empty years, and deletion removes the final month', async (t) => {
  const app = setup(t)
  let records = [
    { _id: 'recent', startDate: '2026-09-01', endDate: '2026-09-05' },
    { _id: 'move', startDate: '2025-12-28', endDate: '2026-01-02' }
  ]
  list(app, 'periods').reply({ code: 0, data: records })
  const page = app.launch(route)
  await app.flush()
  await app.dispatch(page, 'togglePeriodMonth', dataset({ key: '2026-09' }))
  await app.dispatch(page, 'togglePeriodYear', dataset({ key: '2026' }))
  assert.equal(page.data.periodGroups[0].expanded, false)
  await app.dispatch(page, 'editPeriod', dataset({ id: 'move' }))
  assert.equal(app.currentPage.data.startDate, '2025-12-28')
  await changeEditorDate(app, app.currentPage, 'onStartChange', '2026-09-12')
  await changeEditorDate(app, app.currentPage, 'onEndChange', '2026-09-16')
  const moved = { _id: 'move', startDate: '2026-09-12', endDate: '2026-09-16', status: 'known-end' }
  app.cloud.when({ name: 'dataOp', data: { action: 'update', collection: 'periods', id: 'move' } }).reply({ code: 0, record: moved })
  records = [records[0], moved]
  list(app, 'periods').reply({ code: 0, data: records })
  await app.dispatch(app.currentPage, 'save')
  await app.flush()
  assert.equal(app.currentPage, page)
  assert.deepEqual(periodExpansion(page), [['2026-09', true]])
  assert.equal(page.data.periodGroups[0].expanded, true)
  assert.deepEqual(page.data.periodGroups[0].months[0].records.map(row => row._id), ['move', 'recent'])
  for (const id of ['move', 'recent']) {
    await app.dispatch(page, 'editPeriod', dataset({ id }))
    assert.equal(app.currentPage.data.id, id)
    app.cloud.when({ name: 'dataOp', data: { action: 'remove', collection: 'periods', id } }).reply({ code: 0 })
    records = records.filter(record => record._id !== id)
    list(app, 'periods').reply({ code: 0, data: records })
    await confirmDelete(app)
    await app.flush()
  }
  assert.deepEqual(page.data.periodGroups, [])
  assert.deepEqual(periodRows(page), [])
})

test('period add into a collapsed February and move from March to February expand the saved month', async (t) => {
  const app = setup(t)
  let records = [
    { _id: 'feb', startDate: '2026-02-01', endDate: '2026-02-05' },
    { _id: 'march', startDate: '2026-03-10', endDate: '2026-03-14' }
  ]
  list(app, 'periods').reply({ code: 0, data: records })
  const page = app.launch(route)
  await app.flush()
  await app.dispatch(page, 'togglePeriodMonth', dataset({ key: '2026-02' }))
  await app.dispatch(page, 'addPeriod')
  await changeEditorDate(app, app.currentPage, 'onStartChange', '2026-02-20')
  await app.dispatch(app.currentPage, 'selectStatus', dataset({ value: 'known-end' }))
  await changeEditorDate(app, app.currentPage, 'onEndChange', '2026-02-24')
  const added = { _id: 'feb-added', startDate: '2026-02-20', endDate: '2026-02-24', status: 'known-end' }
  app.cloud.when({ name: 'dataOp', data: { action: 'add', collection: 'periods' } }).reply({ code: 0, record: added })
  await app.dispatch(app.currentPage, 'save')
  records = [...records, added]
  list(app, 'periods').reply({ code: 0, data: records })
  await app.flush()
  assert.equal(app.currentPage, page)
  assert.deepEqual(periodExpansion(page), [['2026-03', true], ['2026-02', true]])
  await app.dispatch(page, 'togglePeriodMonth', dataset({ key: '2026-02' }))
  await app.dispatch(page, 'editPeriod', dataset({ id: 'march' }))
  await changeEditorDate(app, app.currentPage, 'onStartChange', '2026-02-12')
  await changeEditorDate(app, app.currentPage, 'onEndChange', '2026-02-16')
  const moved = { _id: 'march', startDate: '2026-02-12', endDate: '2026-02-16', status: 'known-end' }
  app.cloud.when({ name: 'dataOp', data: { action: 'update', collection: 'periods', id: 'march' } }).reply({ code: 0, record: moved })
  records = records.map(record => record._id === 'march' ? moved : record)
  list(app, 'periods').reply({ code: 0, data: records })
  await app.dispatch(app.currentPage, 'save')
  await app.flush()
  assert.deepEqual(periodExpansion(page), [['2026-02', true]])
  assert.deepEqual(page.data.periodGroups[0].months[0].records.map(record => record._id), ['feb-added', 'march', 'feb'])
})

for (const attempt of ['cancel', 'failure']) {
  test(`period changed start month preserves groups and collapse choices after ${attempt}`, async (t) => {
    const app = setup(t)
    const records = [{ _id: 'march', startDate: '2026-03-10', endDate: '2026-03-14' }, { _id: 'feb', startDate: '2026-02-01', endDate: '2026-02-05' }]
    list(app, 'periods').reply({ code: 0, data: records })
    const page = app.launch(route)
    await app.flush()
    await app.dispatch(page, 'togglePeriodMonth', dataset({ key: '2026-02' }))
    const before = structuredClone(page.data.periodGroups)
    await app.dispatch(page, 'editPeriod', dataset({ id: 'march' }))
    await changeEditorDate(app, app.currentPage, 'onStartChange', '2026-02-12')
    await changeEditorDate(app, app.currentPage, 'onEndChange', '2026-02-16')
    if (attempt === 'failure') {
      app.cloud.when({ name: 'dataOp', data: { action: 'update', collection: 'periods', id: 'march' } }).reply({ code: 400, msg: '合成保存失败' })
      app.respondNext('showModal', { confirm: true })
      await app.dispatch(app.currentPage, 'save')
      assert.notEqual(app.currentPage, page)
      assert.deepEqual(page.data.periodGroups, before)
    }
    await app.dispatch(app.currentPage, 'goBack')
    await app.flush()
    assert.equal(app.currentPage, page)
    assert.deepEqual(page.data.periodGroups, before)
  })
}

test('deleting a period removes an emptied month or year only after confirmation, while cancel or failure preserves position', async (t) => {
  const app = setup(t)
  let records = [
    { _id: 'p-sep', startDate: '2026-09-02', endDate: '2026-09-06' },
    { _id: 'p-aug', startDate: '2026-08-03', endDate: '2026-08-07' },
    { _id: 'p-cross', startDate: '2025-12-29', endDate: '2026-01-02' }
  ]
  list(app, 'periods').reply({ code: 0, data: records })
  const page = app.launch(route)
  await app.flush()
  await app.dispatch(page, 'togglePeriodMonth', dataset({ key: '2026-08' }))
  const before = structuredClone(page.data.periodGroups)

  // Cancel delete preserves the record, group hierarchy and collapse choices.
  await app.dispatch(page, 'editPeriod', dataset({ id: 'p-sep' }))
  const cancelEdit = app.currentPage
  const cancelFlow = app.dispatch(cancelEdit, 'delete')
  await app.settle()
  await app.dispatch(cancelEdit, 'onConfirmationAction', dataset({ action: 'cancel' }))
  await app.advance(200)
  await cancelFlow
  await app.dispatch(cancelEdit, 'goBack')
  await app.flush()
  assert.equal(app.currentPage, page)
  assert.deepEqual(page.data.periodGroups, before)

  // Delete failure preserves the record, group hierarchy and collapse choices.
  await app.dispatch(page, 'editPeriod', dataset({ id: 'p-sep' }))
  const failEdit = app.currentPage
  app.cloud.when({ name: 'dataOp', data: { action: 'remove', collection: 'periods', id: 'p-sep' } }).reply({ code: 400, msg: '合成删除失败' })
  app.respondNext('showModal', { confirm: true })
  await confirmDelete(app)
  assert.equal(app.currentPage, failEdit)
  await app.dispatch(failEdit, 'goBack')
  await app.flush()
  assert.equal(app.currentPage, page)
  assert.deepEqual(page.data.periodGroups, before)

  // Deleting the sole record of 2026-09 removes only that empty month while keeping 2026 and 2026-08 collapsed.
  await app.dispatch(page, 'editPeriod', dataset({ id: 'p-sep' }))
  app.cloud.when({ name: 'dataOp', data: { action: 'remove', collection: 'periods', id: 'p-sep' } }).reply({ code: 0 })
  records = records.filter(record => record._id !== 'p-sep')
  list(app, 'periods').reply({ code: 0, data: records })
  await confirmDelete(app)
  await app.flush()
  assert.equal(app.currentPage, page)
  assert.deepEqual(page.data.periodGroups.map(year => [year.key, year.months.map(month => [month.key, month.expanded])]), [
    ['2026', [['2026-08', false]]],
    ['2025', [['2025-12', true]]]
  ])

  // Deleting the sole cross-year record of 2025 removes both the empty month and the empty year.
  await app.dispatch(page, 'editPeriod', dataset({ id: 'p-cross' }))
  app.cloud.when({ name: 'dataOp', data: { action: 'remove', collection: 'periods', id: 'p-cross' } }).reply({ code: 0 })
  records = records.filter(record => record._id !== 'p-cross')
  list(app, 'periods').reply({ code: 0, data: records })
  await confirmDelete(app)
  await app.flush()
  assert.equal(app.currentPage, page)
  assert.deepEqual(page.data.periodGroups.map(year => [year.key, year.months.map(month => [month.key, month.expanded])]), [
    ['2026', [['2026-08', false]]]
  ])
})

test('emptying a collapsed period month or year prunes stale fold choices so later records auto-expand', async (t) => {
  const app = setup(t)
  const sep = { _id: 'p-sep', startDate: '2026-09-02', endDate: '2026-09-06', createdByMe: true }
  const aug = { _id: 'p-aug', startDate: '2026-08-03', endDate: '2026-08-07', createdByMe: true }
  const jul = { _id: 'p-jul', startDate: '2026-07-04', endDate: '2026-07-08', createdByMe: true }
  const old = { _id: 'p-old', startDate: '2025-12-28', endDate: '2026-01-02', createdByMe: true }
  list(app, 'periods').reply(listed([sep, aug, jul, old], 'paired'))
  const page = app.launch(route)
  await app.flush()

  // 手动收起 2026-08、2026-07（阳性对照，保持不删空）以及 2025-12 与整个 2025 年。
  await app.dispatch(page, 'togglePeriodMonth', dataset({ key: '2026-08' }))
  await app.dispatch(page, 'togglePeriodMonth', dataset({ key: '2026-07' }))
  await app.dispatch(page, 'togglePeriodMonth', dataset({ key: '2025-12' }))
  await app.dispatch(page, 'togglePeriodYear', dataset({ key: '2025' }))
  assert.deepEqual(
    page.data.periodGroups.map(year => [year.key, year.expanded, year.months.map(month => [month.key, month.expanded])]),
    [
      ['2026', true, [['2026-09', true], ['2026-08', false], ['2026-07', false]]],
      ['2025', false, [['2025-12', false]]]
    ]
  )

  // 2026-08 与 2025 年的记录被删空后刷新：空月与空年移除，同时清理其过期折叠键；仍有记录的 2026-07 保持收起。
  list(app, 'periods').reply(listed([sep, jul], 'paired'))
  await page.onPullDownRefresh()
  await app.flush()
  assert.deepEqual(
    page.data.periodGroups.map(year => [year.key, year.expanded, year.months.map(month => [month.key, month.expanded])]),
    [
      ['2026', true, [['2026-09', true], ['2026-07', false]]]
    ]
  )

  // 后续同伴（无本机 recordChange）再次在 2026-08 与 2025-12 新增经期：不再被旧折叠键锁死在收起态，自动展开且可直接点进编辑。
  const partnerAug = { _id: 'p-aug-partner', startDate: '2026-08-12', endDate: '2026-08-16', createdByMe: false }
  const partnerDec = { _id: 'p-dec-partner', startDate: '2025-12-10', endDate: '2025-12-14', createdByMe: false }
  list(app, 'periods').reply(listed([sep, partnerAug, jul, partnerDec], 'paired'))
  await page.onPullDownRefresh()
  await app.flush()
  assert.deepEqual(
    page.data.periodGroups.map(year => [year.key, year.expanded, year.months.map(month => [month.key, month.expanded])]),
    [
      ['2026', true, [['2026-09', true], ['2026-08', true], ['2026-07', false]]],
      ['2025', true, [['2025-12', true]]]
    ]
  )

  await app.dispatch(page, 'editPeriod', dataset({ id: 'p-aug-partner' }))
  assert.equal(app.currentPage.data.id, 'p-aug-partner')
  await app.dispatch(app.currentPage, 'goBack')
  await app.flush()

  await app.dispatch(page, 'editPeriod', dataset({ id: 'p-dec-partner' }))
  assert.equal(app.currentPage.data.id, 'p-dec-partner')
  await app.dispatch(app.currentPage, 'goBack')
  await app.flush()

  // 本机从首页等途径删除已收起月份 2026-07 的最后一条记录后，该空月折叠键同步清理；
  // 后续本人再在 2026-07 新增经期记录时同样自动展开。
  require('../utils/roomRecordsSync').applyRecordChange({
    collection: 'periods',
    mode: 'remove',
    record: { _id: 'p-jul' }
  })
  await app.flush()
  assert.deepEqual(
    page.data.periodGroups.map(year => [year.key, year.expanded, year.months.map(month => [month.key, month.expanded])]),
    [
      ['2026', true, [['2026-09', true], ['2026-08', true]]],
      ['2025', true, [['2025-12', true]]]
    ]
  )

  const selfJul = { _id: 'p-jul-self', startDate: '2026-07-10', endDate: '2026-07-14', createdByMe: true }
  list(app, 'periods').reply(listed([sep, partnerAug, selfJul, partnerDec], 'paired'))
  await page.onPullDownRefresh()
  await app.flush()
  assert.deepEqual(
    page.data.periodGroups.map(year => [year.key, year.expanded, year.months.map(month => [month.key, month.expanded])]),
    [
      ['2026', true, [['2026-09', true], ['2026-08', true], ['2026-07', true]]],
      ['2025', true, [['2025-12', true]]]
    ]
  )
})

const monthRecords = [
  { _id: 'sep', date: '2026-09-18', note: '九月晚餐' },
  { _id: 'aug', date: '2026-08-02', note: '八月散步' },
  { _id: 'jul', date: '2026-07-11', note: '七月骑行' },
  { _id: 'jun-empty', date: '2026-06-18', note: '' },
  { _id: 'jun', date: '2026-06-04', note: '  六月海边\n傍晚  ' },
  { _id: 'may', date: '2026-05-02', note: '   ' }
]
const expansion = page => page.data.memoryGroups.map(group => [group.key, group.expanded])

test('a late memory month tap after a Room change clears old rows and cannot fold the new journal', async (t) => {
  const app = setup(t, { segment: 'memory' })
  list(app, 'memories').reply({ code: 0, data: [{ _id: 'old', date: '2026-06-12', note: '海边' }] })
  const page = app.launch(route)
  await app.flush()
  assert.deepEqual(memoryRowIds(page), ['old'])
  app.wx.setStorageSync('roomCode', 'ROOM02')
  await app.dispatch(page, 'toggleMonth', dataset({ key: '2026-06' }))
  assert.deepEqual(page.data.memoryGroups, [])
  list(app, 'memories').reply({ code: 0, data: [{ _id: 'new', date: '2026-06-20', note: '小路' }] })
  await page.onPullDownRefresh()
  assert.deepEqual(expansion(page), [['2026-06', true]])
  assert.deepEqual(memoryRowIds(page), ['new'])
})

test('memory months open only the newest by default, then preserve manual choices and collapse newly arriving months', async (t) => {
  const app = setup(t, { segment: 'memory' })
  list(app, 'memories').reply({ code: 0, data: monthRecords })
  const page = app.launch(route)
  await app.flush()
  assert.deepEqual(expansion(page), [['2026-09', true], ['2026-08', false], ['2026-07', false], ['2026-06', false], ['2026-05', false]])
  assert.equal(page.data.memoryGroups[0].ariaLabel, '2026年9月，1 次欢乐时光，已展开')
  const june = page.data.memoryGroups[3]
  assert.equal(Object.hasOwn(june, 'excerpt'), false)
  assert.equal(june.ariaLabel, '2026年6月，2 次欢乐时光，已收起')
  assert.equal(Object.hasOwn(june, 'toggleLabel'), false, 'Memory has no visible toggle-label consumer; its ARIA name stays complete')
  assert.equal(page.data.memoryGroups[4].ariaLabel, '2026年5月，1 次欢乐时光，已收起')
  const navigationCount = app.navigation.length
  await app.dispatch(page, 'toggleMonth', dataset({ key: '2026-06' }))
  await app.dispatch(page, 'toggleMonth', dataset({ key: '2026-09' }))
  await app.dispatch(page, 'toggleMonth', dataset({ key: '2026-08' }))
  await app.dispatch(page, 'toggleMonth', dataset({ key: '2026-08' }))
  await app.dispatch(page, 'toggleMonth', dataset({ key: '2030-01' }))
  assert.equal(app.navigation.length, navigationCount)
  assert.equal(Object.hasOwn(page.data.memoryGroups[3], 'toggleLabel'), false)
  assert.equal(page.data.memoryGroups[3].ariaLabel, '2026年6月，2 次欢乐时光，已展开')
  await app.dispatch(page, 'selectSegment', dataset({ segment: 'period' }))
  await app.dispatch(page, 'selectSegment', dataset({ segment: 'memory' }))
  assert.deepEqual(expansion(page), [['2026-09', true], ['2026-08', false], ['2026-07', false], ['2026-06', true], ['2026-05', false]])
  list(app, 'memories').reply({ code: 0, data: [{ _id: 'oct', date: '2026-10-05', note: '十月' }, ...monthRecords] })
  app.hide()
  app.show()
  await app.flush()
  const expected = [['2026-10', false], ['2026-09', true], ['2026-08', false], ['2026-07', false], ['2026-06', true], ['2026-05', false]]
  assert.deepEqual(expansion(page), expected)
  list(app, 'memories').reject(new Error('network down'))
  app.respondNext('showModal', { confirm: false })
  await page.onPullDownRefresh()
  assert.deepEqual(expansion(page), expected)
  list(app, 'memories').reply({ code: 0, data: [{ _id: 'oct', date: '2026-10-05', note: '十月' }, ...monthRecords] })
  await app.dispatch(page, 'loadMemoryData')
  assert.deepEqual(expansion(page), expected)
  assert.equal(app.storage.memoryMonthChoices, undefined)
})

test('a Room repair that fails stays retryable inside the segments, without a prompt or a redirect to binding', async (t) => {
  const app = setup(t)
  const pending = list(app, 'periods').defer()
  const page = app.launch(route)
  await app.settle()
  app.cloud.when('getMyRoom').reject(new Error('network down'))
  pending.resolve({ code: -1, errorCode: 'ROOM_ACCESS_DENIED' })
  await app.settle()
  assert.deepEqual(app.wx.modals, [])
  assert.deepEqual(app.wx.toasts, [])
  assert.equal(app.navigation.length, 1, 'a repair network failure must not redirect to binding')
  assert.equal(page.data.loadFailed, true)
  assert.equal(page.data.hasLoaded, false)
  app.cloud.when('getMyRoom').reply({ code: 0, room: { roomCode: 'ROOM01' } })
  list(app, 'periods').reply({ code: 0, data: [segments[0].record] })
  await app.dispatch(page, 'loadData')
  await app.flush()
  assert.equal(page.data.loadFailed, false)
  assert.equal(periodRows(page)[0]._id, 'p1')
  assert.equal(app.storage.roomCode, 'ROOM01')
  assert.equal(listCalls(app).length, 4)
})

for (const noRoom of [false, true]) {
  test(`missing prompt APIs leave ${noRoom ? 'unbound' : 'network-failed'} list visibly retryable`, async (t) => {
    const app = setup(t, { storage: noRoom ? { roomCode: '' } : {} })
    delete app.wx.showModal
    delete app.wx.showToast
    if (noRoom) app.cloud.when('getMyRoom').reply({ code: 0, room: null })
    else list(app, 'periods').reject(new Error('network down'))
    const page = app.launch(route)
    await app.flush()
    assert.equal(page.data.loading, false)
    assert.equal(page.data.loadFailed, true)
    assert.equal(page.data.hasLoaded, false)
    assert.equal(listCalls(app).length, noRoom ? 0 : 2)
  })
}

// Two pages subscribe to the shared records: one Room change, one 「去绑定」, from the page in front.
test('when the Room needs rebinding, only the record tab in front prompts once, however many of its loads share the result', async (t) => {
  const app = setup(t)
  const home = app.launch('/pages/index/index')
  await app.flush()
  app.wx.switchTab({ url: route })
  await app.flush()
  const tab = app.currentPage
  list(app, 'periods').reply({ code: -1, errorCode: 'ROOM_ACCESS_DENIED' })
  list(app, 'memories').reply({ code: -1, errorCode: 'ROOM_ACCESS_DENIED' })
  app.cloud.when('getMyRoom').reply({ code: 1, msg: '未加入任何房间' })
  await app.dispatch(tab, 'selectSegment', dataset({ segment: 'memory' }))
  const refresh = tab.onPullDownRefresh()
  const retry = app.dispatch(tab, 'loadMemoryData')
  await Promise.all([refresh, retry])
  await app.settle()
  assert.deepEqual(app.wx.modals.map(modal => [modal.title, modal.confirmText]), [['已不在该同步空间', '去绑定']])
  assert.equal(listCalls(app).length, 6, 'the pull-down and the retry share one load')
  assert.equal(app.rendered(home).noRoom, true, 'hidden Home only renders its Room status')
  assert.equal(app.rendered(tab).loadFailed, true)
  assert.equal(app.rendered(tab).hasLoaded, false)
  app.respond('showModal', 0, { confirm: true })
  await app.settle()
  assert.equal(app.currentPage.route, 'pages/bind/bind')
})

test('a record tab that went hidden while its load ran never prompts; Home in front shows the Room status', async (t) => {
  const app = setup(t)
  const home = app.launch('/pages/index/index')
  await app.flush()
  app.wx.switchTab({ url: route })
  await app.flush()
  const tab = app.currentPage
  const periods = list(app, 'periods').defer()
  const memories = list(app, 'memories').defer()
  const refresh = tab.onPullDownRefresh()
  await app.settle()
  app.wx.switchTab({ url: '/pages/index/index' })
  await app.settle()
  assert.equal(listCalls(app).length, 6, 'Home shares the record tab\'s load')
  app.cloud.when('getMyRoom').reply({ code: 1, msg: '未加入任何房间' })
  periods.resolve({ code: -1, errorCode: 'ROOM_ACCESS_DENIED' })
  memories.resolve({ code: -1, errorCode: 'ROOM_ACCESS_DENIED' })
  await refresh
  await app.settle()
  assert.deepEqual(app.wx.modals, [])
  assert.deepEqual(app.wx.toasts, [])
  assert.equal(app.currentPage, home)
  assert.equal(app.rendered(home).noRoom, true)
  assert.equal(app.rendered(home).roomStatusActionText, '去绑定')
})

test('record tab period entry matches the home projection with and without an ongoing record', async (t) => {
  const app = setup(t)
  const closed = { _id: 'p1', startDate: '2026-08-01', endDate: '2026-08-05', note: '测试备注' }
  const ongoing = { _id: 'p2', startDate: '2026-10-18', status: 'ongoing' }
  list(app, 'periods').reply({ code: 0, data: [closed, ongoing] })
  const page = app.launch(route)
  await app.flush()
  let home = buildHomeCalendarState({ year: 2026, month: 9, today: '2026-10-20', periods: [closed, ongoing] })
  assert.equal(page.data.periodQuickLabel, home.periodQuickLabel)
  assert.equal(page.data.periodQuickAriaLabel, home.periodQuickAriaLabel)
  await app.dispatch(page, 'addPeriod')
  await app.settle()
  assert.equal(app.navigation.at(-1).url, home.periodQuickAction.url)
  assert.equal(app.navigation.at(-1).url, '/pages/period/edit/edit?id=p2&startDate=2026-10-18&endDate=2026-10-20&status=known-end&intent=complete')
  assert.deepEqual(app.wx.toasts, [])
  assert.equal(app.currentPage.data.status, 'known-end')
  assert.equal(app.currentPage.data.endDate, '2026-10-20')
  await app.dispatch(app.currentPage, 'goBack')
  await app.flush()
  await app.dispatch(page, 'editPeriod', dataset({ id: 'p1' }))
  assert.equal(app.currentPage.data.note, undefined)
  assert.equal(app.currentPage.data.startDate, '2026-08-01')
  list(app, 'periods').reply({ code: 0, data: [closed] })
  await app.dispatch(app.currentPage, 'goBack')
  await app.flush()
  home = buildHomeCalendarState({ year: 2026, month: 9, today: '2026-10-20', periods: [closed] })
  assert.equal(page.data.periodQuickLabel, '记经期')
  assert.equal(page.data.periodQuickAriaLabel, home.periodQuickAriaLabel)
  const homeOtherDay = buildHomeCalendarState({ year: 2026, month: 9, today: '2026-10-20', targetDay: 12, periods: [closed] })
  assert.equal(homeOtherDay.periodQuickLabel, '今天记经期')
  assert.equal(page.data.periodQuickLabel, '记经期', 'record tab never adds the home other-day today prefix')
  assert.equal(page.data.periodQuickAriaLabel, '记经期')
  await app.dispatch(page, 'addPeriod')
  assert.equal(app.navigation.at(-1).url, home.periodQuickAction.url)
  assert.equal(app.navigation.at(-1).url, '/pages/period/edit/edit?startDate=2026-10-20')
  assert.equal(app.currentPage.data.startDate, '2026-10-20')
  assert.equal(app.wx.toasts.length, 0)
  assert.match(tabWxml, /bindtap="addPeriod"[^>]*aria-label="\{\{periodQuickAriaLabel\}\}"[^>]*>\s*<view wx:if="\{\{periodQuickMode === 'add'\}\}" class="ui-icon ui-icon-plus ui-icon-28" aria-hidden="true"><\/view>\s*<text>\{\{periodQuickLabel\}\}<\/text>/)
})

test('record tab chooses the latest ongoing record, then creates today even when completed coverage exists', async (t) => {
  const app = setup(t)
  const closedToday = { _id: 'closed-today', startDate: '2026-10-18', endDate: '2026-10-20', status: 'known-end' }
  const records = [
    { _id: 'older-live', startDate: '2026-10-01', status: 'ongoing' },
    { _id: 'latest-live', startDate: '2026-10-15', status: 'ongoing' }, closedToday
  ]
  list(app, 'periods').reply({ code: 0, data: records })
  const page = app.launch(route)
  await app.flush()
  assert.equal(page.data.periodCount, 3)
  let home = buildHomeCalendarState({ year: 2026, month: 9, today: '2026-10-20', periods: records })
  assert.equal(page.data.periodQuickLabel, '经期第 6 天 · 记结束')
  assert.equal(page.data.periodQuickLabel, home.periodQuickLabel)
  await app.dispatch(page, 'addPeriod')
  assert.equal(app.currentPage.data.id, 'latest-live')
  assert.equal(app.navigation.at(-1).url, home.periodQuickAction.url)
  assert.equal(app.navigation.at(-1).url, '/pages/period/edit/edit?id=latest-live&startDate=2026-10-15&endDate=2026-10-20&status=known-end&intent=complete')
  assert.deepEqual(app.wx.toasts, [])
  list(app, 'periods').reply({ code: 0, data: [closedToday] })
  await app.dispatch(app.currentPage, 'goBack')
  await app.flush()
  home = buildHomeCalendarState({ year: 2026, month: 9, today: '2026-10-20', periods: [closedToday] })
  assert.equal(home.periodQuickAction.url, '/pages/period/edit/edit?startDate=2026-10-20')
  assert.equal(page.data.periodQuickLabel, '记经期')
  await app.dispatch(page, 'addPeriod')
  assert.equal(app.currentPage.data.isEdit, false)
  assert.equal(app.currentPage.data.startDate, '2026-10-20')
  assert.equal(app.navigation.at(-1).url, home.periodQuickAction.url)
  assert.equal(app.navigation.at(-1).url, '/pages/period/edit/edit?startDate=2026-10-20')
  assert.equal(app.wx.toasts.length, 0)
})

test('hidden memory rows ignore late taps after folding or switching segments and reopen by id', async (t) => {
  const app = setup(t, { segment: 'memory' })
  list(app, 'memories').reply({ code: 0, data: monthRecords })
  const page = app.launch(route)
  await app.flush()
  const tap = () => app.dispatch(page, 'editMemory', dataset({ id: 'sep' }))
  const toggle = () => app.dispatch(page, 'toggleMonth', dataset({ key: '2026-09' }))
  await toggle()
  await tap()
  assert.equal(app.currentPage.route, 'pages/period/period')
  await toggle()
  await app.dispatch(page, 'selectSegment', dataset({ segment: 'period' }))
  await tap()
  assert.equal(app.currentPage.route, 'pages/period/period')
  await app.dispatch(page, 'selectSegment', dataset({ segment: 'memory' }))
  await tap()
  assert.equal(app.currentPage.data.id, 'sep')
})

test('memory rows open the chosen same-day or older record by id, while missing ids do nothing', async (t) => {
  const app = setup(t, { segment: 'memory' })
  list(app, 'memories').reply({ code: 0, data: [
    { _id: 'm1', date: '2026-10-08', note: 'seaside walk' },
    { _id: 'm2', date: '2026-10-08', note: 'hotpot' },
    { _id: 'm3', date: '2025-12-31', note: 'newyear eve' }
  ] })
  const page = app.launch(route)
  await app.flush()
  for (const [id, url] of [
    ['m2', '/pages/memory/edit/edit?id=m2&date=2026-10-08'],
    ['m3', '/pages/memory/edit/edit?id=m3&date=2025-12-31']
  ]) {
    if (id === 'm3') await app.dispatch(page, 'toggleMonth', dataset({ key: '2025-12' }))
    await app.dispatch(page, 'editMemory', dataset({ id }))
    assert.equal(app.navigation.at(-1).url, url)
    await app.dispatch(app.currentPage, 'goBack')
    await app.flush()
  }
  const navigations = app.navigation.length
  await app.dispatch(page, 'editMemory', dataset({ id: 'gone' }))
  assert.equal(app.navigation.length, navigations)
  await app.dispatch(page, 'addMemory')
  assert.equal(app.navigation.at(-1).url, '/pages/memory/edit/edit?date=2026-10-20')
})

for (const spec of segments) {
  for (const action of ['add', 'remove']) {
    test(`${spec.segment}: confirmed ${action} lands the segment on return and refreshes once`, async (t) => {
      const other = spec.segment === 'period' ? 'memory' : 'period'
      const app = setup(t, { segment: other })
      const page = app.launch(route)
      await app.flush()
      // Enter a real edit page through platform navigation; the list stays underneath.
      const editUrl = spec.segment === 'period'
        ? `/pages/period/edit/edit?${action === 'remove' ? 'id=p1&' : ''}startDate=2026-10-20&status=ongoing`
        : `/pages/memory/edit/edit?${action === 'remove' ? 'id=m1&' : ''}date=2026-10-20`
      app.wx.navigateTo({ url: editUrl })
      await app.flush()
      const record = spec.segment === 'period'
        ? { _id: 'p1', startDate: '2026-10-20', status: 'ongoing' }
        : { _id: 'm1', date: '2026-10-20', note: '' }
      const pending = app.cloud.when({ name: 'dataOp', data: { action, collection: spec.collection } }).defer()
      const edit = app.currentPage
      const mutation = app.dispatch(edit, action === 'remove' ? 'delete' : 'save')
      await app.settle()
      if (action === 'remove') {
        await app.dispatch(edit, 'onConfirmationAction', dataset({ action: 'confirm' }))
        await app.advance(200)
        await app.settle()
      }
      assert.equal(page.data.segment, other, 'unconfirmed writes must not land a segment')
      pending.resolve({ code: 0, id: record._id, record })
      await mutation
      assert.equal(app.currentPage, edit, 'the editor stays until the return timer')
      assert.equal(page.data.segment, other, 'the hidden tab waits for its next show before landing')
      assert.equal(app.storage.recordTabSegment, spec.segment)
      const beforeReturn = listCalls(app).length
      list(app, spec.collection).reply({ code: 0, data: action === 'remove' ? [] : [record] })
      await app.flush()
      assert.equal(app.currentPage, page)
      assert.equal(page.data.segment, spec.segment)
      assert.equal(page.data[spec.segment === 'period' ? 'periodCount' : 'memoryCount'], action === 'remove' ? 0 : 1)
      assert.equal(listCalls(app).length, beforeReturn + 2)
      assert.equal(app.storage.recordTabSegment, undefined)
      await app.dispatch(page, 'selectSegment', dataset({ segment: other }))
      app.hide()
      app.show()
      await app.flush()
      assert.equal(page.data.segment, other, 'the consumed edit intent cannot land twice')
    })
  }
}

for (const attempt of ['cancel', 'failure']) {
  test('memory month expansion survives an edit ' + attempt + ' without emitting folded excerpt', async (t) => {
    const app = setup(t, { segment: 'memory' })
    const note = '沿海小路'.repeat(125)
    const records = [{ _id: 'oct', date: '2026-10-01', note }, monthRecords[0]]
    list(app, 'memories').reply({ code: 0, data: records })
    const page = app.launch(route)
    await app.flush()
    await app.dispatch(page, 'toggleMonth', dataset({ key: '2026-09' }))
    const before = structuredClone(page.data.memoryGroups)
    assert.deepEqual(expansion(page), [['2026-10', false], ['2026-09', true]])
    await app.dispatch(page, 'editMemory', dataset({ id: 'sep' }))
    await changeEditorDate(app, app.currentPage, 'onDateChange', '2026-10-02')
    if (attempt === 'failure') {
      app.cloud.when({ name: 'dataOp', data: { action: 'update', collection: 'memories', id: 'sep' } }).reply({ code: 400, msg: '保存失败' })
      app.respondNext('showModal', { confirm: true })
      await app.dispatch(app.currentPage, 'save')
      assert.equal(app.currentPage.route, 'pages/memory/edit/edit')
    }
    await app.dispatch(app.currentPage, 'goBack')
    await app.flush()
    assert.equal(app.currentPage, page)
    assert.equal(page.data.segment, 'memory')
    assert.deepEqual(page.data.memoryGroups, before)
    assert.equal(app.cloud.calls.filter(call => call.data.action === 'update').length, attempt === 'failure' ? 1 : 0)
    const folded = page.data.memoryGroups[0]
    assert.equal(Object.hasOwn(folded.records[0], 'note'), false)
    assert.equal(Object.hasOwn(folded, 'excerpt'), false)
    assert.equal(folded.ariaLabel, '2026年10月，1 次欢乐时光，已收起')
  })
}

test('500 records: moving one same-day memory across years survives retry and deleting it drops only its month', async (t) => {
  const { buildRecords } = await import('./tools/recordTabPerformance.mjs')
  const { periods, memories } = buildRecords(500, '2026-09-30')
  const [sibling, chosen] = memories
  chosen.date = sibling.date
  const app = setup(t, { segment: 'memory' })
  list(app, 'periods').reply(listed(periods, 'paired'))
  list(app, 'memories').reply(listed(memories, 'paired'))
  const page = app.launch(route)
  await app.flush()
  const month = key => page.data.memoryGroups.find(group => group.key === key)
  const tap = id => app.dispatch(page, 'editMemory', dataset({ id }))
  const rows = month('2026-09').records.filter(row => row._id === chosen._id || row._id === sibling._id)
  assert.equal(rows.length, 2)
  assert.equal(rows[0].dayLabel, rows[1].dayLabel)
  const start = page.setDataCalls.length
  await tap(rows[1]._id)
  const editor = app.currentPage
  assert.deepEqual([editor.data.id, editor.data.date], [chosen._id, chosen.date])
  const moved = { ...chosen, date: '2023-12-28' }
  await changeEditorDate(app, editor, 'onDateChange', moved.date)
  app.cloud.when({ name: 'dataOp', data: { action: 'update', collection: 'memories', id: chosen._id } }).reply({ code: 0, record: moved })
  list(app, 'memories').reject(new Error('network down'))
  await Promise.all([app.dispatch(editor, 'save'), app.dispatch(editor, 'save')])
  await app.flush()
  assert.equal(app.currentPage, page)
  assert.equal(page.data.memoryLoadFailed, true)
  const destination = () => month('2023-12')
  assert.equal(destination().expanded, true)
  assert.deepEqual(destination().records.map(row => [row._id, row.dayLabel]), [[chosen._id, '2023年12月28⁠日']])
  assert.equal(month('2026-09').records.some(row => row._id === chosen._id), false)
  assert.equal(month('2026-09').records.some(row => row._id === sibling._id), true)
  await app.dispatch(page, 'toggleMonth', dataset({ key: '2025-01' }))
  assert.equal(month('2025-01').expanded, true)
  list(app, 'memories').reply(listed(memories.map(record => record === chosen ? moved : record), 'paired'))
  await app.dispatch(page, 'loadMemoryData')
  assert.equal(page.data.memoryLoadFailed, false)
  assert.equal(page.data.segment, 'memory')
  assert.equal(month('2025-01').expanded, true)
  assert.equal(destination().expanded, true)
  assert.equal(page.data.memoryCount, 300)
  assert.deepEqual(listCalls(app).map(call => call.data.collection), bothLists(3))
  await tap(destination().records[0]._id)
  assert.deepEqual([app.currentPage.data.id, app.currentPage.data.date], [chosen._id, moved.date])
  app.cloud.when({ name: 'dataOp', data: { action: 'remove', collection: 'memories', id: chosen._id } }).reply({ code: 0 })
  list(app, 'memories').reply(listed(memories.filter(record => record !== chosen), 'paired'))
  await confirmDelete(app)
  await app.flush()
  assert.equal(app.currentPage, page)
  assert.equal(page.data.memoryCount, 299)
  assert.equal(destination(), undefined)
  assert.equal(month('2025-01').expanded, true)
  assert.equal(memoryRowIds(page).includes(sibling._id), true)
  assert.deepEqual(app.cloud.calls.filter(call => call.data.action !== 'list').map(call => [call.data.action, call.data.id]),
    [['update', chosen._id], ['remove', chosen._id]])
  assert.equal(page.setDataCalls.slice(start).filter(patch => 'periodGroups' in patch).length, 0, 'no unchanged period lists on memory edits')
})

test('memory add and move expand the saved older month after returning from the real editor', async (t) => {
  const app = setup(t, { segment: 'memory' })
  let records = monthRecords.slice(0, 5)
  list(app, 'memories').reply({ code: 0, data: records })
  const page = app.launch(route)
  await app.flush()
  assert.equal(page.data.memoryGroups.at(-1).expanded, false)
  await app.dispatch(page, 'addMemory')
  await changeEditorDate(app, app.currentPage, 'onDateChange', '2026-06-20')
  const added = { _id: 'jun-added', date: '2026-06-20', note: '补记的六月' }
  app.cloud.when({ name: 'dataOp', data: { action: 'add', collection: 'memories' } }).reply({ code: 0, record: added })
  records = [...records, added]
  list(app, 'memories').reply({ code: 0, data: records })
  await app.dispatch(app.currentPage, 'save')
  await app.flush()
  assert.equal(app.currentPage, page)
  assert.equal(page.data.memoryGroups.at(-1).expanded, true)
  assert.equal(page.data.memoryGroups.at(-1).records[0]._id, 'jun-added')
  assert.equal(Object.hasOwn(page.data.memoryGroups.at(-1).records[0], 'note'), false)
  await app.dispatch(page, 'toggleMonth', dataset({ key: '2026-09' }))
  await app.dispatch(page, 'editMemory', dataset({ id: 'sep' }))
  await changeEditorDate(app, app.currentPage, 'onDateChange', '2026-05-09')
  const moved = { _id: 'sep', date: '2026-05-09', note: '九月晚餐' }
  app.cloud.when({ name: 'dataOp', data: { action: 'update', collection: 'memories', id: 'sep' } }).reply({ code: 0, record: moved })
  records = records.map(record => record._id === moved._id ? moved : record)
  list(app, 'memories').reply({ code: 0, data: records })
  await app.dispatch(app.currentPage, 'save')
  await app.flush()
  assert.deepEqual(expansion(page), [['2026-08', false], ['2026-07', false], ['2026-06', true], ['2026-05', true]])
  assert.equal(page.data.memoryGroups.at(-1).records[0].dayLabel, '5月9⁠日')
})

test('deleting rows through the editor removes an emptied month and retains other month choices', async (t) => {
  const app = setup(t, { segment: 'memory' })
  let records = [
    { _id: 'oct', date: '2026-10-05', note: '十月' },
    { _id: 'sep1', date: '2026-09-18', note: '九月' },
    { _id: 'sep2', date: '2026-09-27', note: '九月第二条' }
  ]
  list(app, 'memories').reply({ code: 0, data: records })
  const page = app.launch(route)
  await app.flush()
  await app.dispatch(page, 'toggleMonth', dataset({ key: '2026-10' }))
  for (const id of ['sep2', 'sep1']) {
    // 从其他入口编辑收起月的记录，不模拟点按不可见的列表行。
    const record = records.find(item => item._id === id)
    app.wx.navigateTo({ url: '/pages/memory/edit/edit?id=' + id + '&date=' + record.date })
    assert.equal(app.currentPage.data.id, id)
    app.cloud.when({ name: 'dataOp', data: { action: 'remove', collection: 'memories', id } }).reply({ code: 0 })
    records = records.filter(record => record._id !== id)
    list(app, 'memories').reply({ code: 0, data: records })
    await confirmDelete(app)
    await app.flush()
    assert.equal(app.currentPage, page)
    assert.deepEqual(expansion(page), id === 'sep2' ? [['2026-10', false], ['2026-09', false]] : [['2026-10', false]])
  }
})

test('deleting the last memory of a manually folded month clears its stale choice key so remaining months are not locked collapsed', async (t) => {
  const app = setup(t, { segment: 'memory' })
  let records = [
    { _id: 'oct', date: '2026-10-05', note: '十月唯一' },
    { _id: 'sep', date: '2026-09-18', note: '九月唯一' }
  ]
  list(app, 'memories').reply({ code: 0, data: records })
  const page = app.launch(route)
  await app.flush()

  // 手动收起 2026-10 后删光 2026-10 最后一条：空月移除且过期展开键清理，不把剩余 2026-09 锁在收起态
  await app.dispatch(page, 'toggleMonth', dataset({ key: '2026-10' }))
  assert.deepEqual(expansion(page), [['2026-10', false], ['2026-09', false]])

  app.wx.navigateTo({ url: '/pages/memory/edit/edit?id=oct&date=2026-10-05' })
  app.cloud.when({ name: 'dataOp', data: { action: 'remove', collection: 'memories', id: 'oct' } }).reply({ code: 0 })
  records = records.filter(record => record._id !== 'oct')
  list(app, 'memories').reply({ code: 0, data: records })
  await confirmDelete(app)
  await app.flush()
  assert.equal(app.currentPage, page)
  assert.deepEqual(expansion(page), [['2026-09', true]])

  // 之后如果云端刷新再次出现 2026-10 新记录，也不会复活早已过期的折叠键
  list(app, 'memories').reply({ code: 0, data: [{ _id: 'oct-new', date: '2026-10-12', note: '十月新记' }, ...records] })
  await page.onPullDownRefresh()
  await app.flush()
  assert.deepEqual(expansion(page), [['2026-10', true], ['2026-09', false]])
})

test('same-day memory rows show chronological sequence labels, recompute across add and delete, and render 日期打点 for single entries without authors or notes', async (t) => {
  const app = setup(t, { segment: 'memory' })
  const NBSP = String.fromCharCode(0x00a0)
  let records = [
    { _id: 'm1', date: '2026-10-08', note: '', createdByMe: true }
  ]
  list(app, 'memories').reply(listed(records, 'paired'))
  const page = app.launch(route)
  await app.flush()

  // 同一天仅一条：不带序号、不带作者、不带正文，展示「日期打点」
  let rows = page.data.memoryGroups[0].records
  assert.equal(rows.length, 1)
  assert.equal(Object.hasOwn(rows[0], 'sequenceLabel'), false)
  assert.equal(Object.hasOwn(rows[0], 'authorLabel'), false)
  assert.equal(Object.hasOwn(rows[0], 'note'), false)
  assert.equal(draws({ ...page.data, group: page.data.memoryGroups[0], item: rows[0] }, node => node.classes.includes('memory-sequence')), true)

  // 同日新增第二条和第三条：立即按 第 1 次 → 第 2 次 → 第 3 次 正序落位且与刷新后一致
  for (const added of [
    { _id: 'm2', date: '2026-10-08', note: '晚饭', createdByMe: false },
    { _id: 'm3', date: '2026-10-08', note: '   ', createdByMe: true }
  ]) {
    await app.dispatch(page, 'addMemory')
    await changeEditorDate(app, app.currentPage, 'onDateChange', added.date)
    app.cloud.when({ name: 'dataOp', data: { action: 'add', collection: 'memories' } }).reply({ code: 0, id: added._id, record: added })
    records = [...records, added]
    list(app, 'memories').reply(listed(records, 'paired'))
    await app.dispatch(app.currentPage, 'save')
    await app.flush()
    assert.equal(app.currentPage, page)
  }

  rows = page.data.memoryGroups[0].records
  assert.deepEqual(rows.map(row => [row._id, row.sequenceLabel, row.note, row.authorLabel]), [
    ['m1', `第 1${NBSP}次`, undefined, undefined],
    ['m2', `第 2${NBSP}次`, undefined, undefined],
    ['m3', `第 3${NBSP}次`, undefined, undefined]
  ])
  assert.equal(draws({ ...page.data, group: page.data.memoryGroups[0], item: rows[0] }, node => node.classes.includes('memory-sequence')), true)

  // 删去三条里的第一条：剩余两条自动重算为 第 1 次、第 2 次
  await app.dispatch(page, 'editMemory', dataset({ id: 'm1' }))
  app.cloud.when({ name: 'dataOp', data: { action: 'remove', collection: 'memories', id: 'm1' } }).reply({ code: 0 })
  records = records.filter(item => item._id !== 'm1')
  list(app, 'memories').reply(listed(records, 'paired'))
  await confirmDelete(app)
  await app.flush()
  rows = page.data.memoryGroups[0].records
  assert.deepEqual(rows.map(row => [row._id, row.sequenceLabel, row.authorLabel]), [
    ['m2', `第 1${NBSP}次`, undefined],
    ['m3', `第 2${NBSP}次`, undefined]
  ])

  // 再删去一条：仅剩一条时去掉序号，回到单次日期打点
  await app.dispatch(page, 'editMemory', dataset({ id: 'm2' }))
  app.cloud.when({ name: 'dataOp', data: { action: 'remove', collection: 'memories', id: 'm2' } }).reply({ code: 0 })
  records = records.filter(item => item._id !== 'm2')
  list(app, 'memories').reply(listed(records, 'paired'))
  await confirmDelete(app)
  await app.flush()
  rows = page.data.memoryGroups[0].records
  assert.equal(rows.length, 1)
  assert.equal(rows[0]._id, 'm3')
  assert.equal(Object.hasOwn(rows[0], 'sequenceLabel'), false)
  assert.equal(Object.hasOwn(rows[0], 'authorLabel'), false)
})

function pad(value) {
  return String(value).padStart(2, '0')
}

function dateAdd(date, days) {
  const value = new Date(`${date}T00:00:00Z`)
  value.setUTCDate(value.getUTCDate() + days)
  return value.toISOString().slice(0, 10)
}

function periodsForYears(years) {
  const records = []
  for (const year of years) {
    for (let index = 0; index < 13; index += 1) {
      const month = index % 12
      const day = index < 12 ? 2 : 16
      const startDate = `${year}-${pad(month + 1)}-${pad(day)}`
      records.push({
        _id: `period-${year}-${pad(index + 1)}`,
        startDate,
        endDate: dateAdd(startDate, 4),
        note: `第 ${index + 1} 条经期记录`
      })
    }
  }
  return records
}

function memoriesForYears(years, count, longNote) {
  const months = years.flatMap(year => Array.from({ length: 12 }, (_, month) => ({ year, month: month + 1 })))
  return Array.from({ length: count }, (_, index) => {
    const slot = months[index % months.length]
    const day = Math.floor(index / months.length) % 27 + 1
    return {
      _id: `memory-${pad(index + 1)}`,
      date: `${slot.year}-${pad(slot.month)}-${pad(day)}`,
      note: longNote ? '测'.repeat(100) : `第 ${index + 1} 条欢乐时光`
    }
  })
}

// #224: same deterministic records and cumulative UTF-8 JSON byte rule as the ticket's before/after measurement.
// #317: only display fields and two day numbers per period; all three totals decrease even with rulers.
// #341: +31 bytes in the loaded patch for durationLabel ("通常持续").
// #365: period rows omit note & authorLabel, further shrinking cumulative bytes.
// #367: memory rows omit note, authorLabel & collapsed month excerpt, shrinking cumulative bytes dramatically.
const byteScenarios = [
  { title: '一年13+50累计字节', years: [2026], memoryCount: 50, longNote: false, expectedBytes: 13263, ticketBaselineKiB: 46 },
  { title: '三年39+150累计字节', years: [2024, 2025, 2026], memoryCount: 150, longNote: false, expectedBytes: 41307, ticketBaselineKiB: 141 },
  { title: '39+300长备注累计字节', years: [2024, 2025, 2026], memoryCount: 300, longNote: true, expectedBytes: 59613, ticketBaselineKiB: 386 }
]

for (const scenario of byteScenarios) {
  test(scenario.title, async (t) => {
    const periods = periodsForYears(scenario.years)
    const memories = memoriesForYears(scenario.years, scenario.memoryCount, scenario.longNote)
    const app = createMiniProgram({ now: '2026-10-20T12:00:00+08:00', storage: { roomCode: 'ROOM01' } })
    t.after(() => app.teardown())
    list(app, 'periods').reply({ code: 0, data: periods })
    list(app, 'memories').reply({ code: 0, data: memories })
    const page = app.launch(route)
    await app.flush()

    const callBytes = page.setDataCalls.map(patch => Buffer.byteLength(JSON.stringify(patch), 'utf8'))
    const totalBytes = callBytes.reduce((sum, bytes) => sum + bytes, 0)
    const callSummary = page.setDataCalls.map((patch, index) => ({ keys: Object.keys(patch), bytes: callBytes[index] }))
    assert.equal(totalBytes, scenario.expectedBytes, JSON.stringify(callSummary))
    assert.equal(page.setDataCalls.length, 2)
    assert.ok(
      totalBytes < scenario.ticketBaselineKiB * 1024,
      `${totalBytes} bytes stays below the ticket's ${scenario.ticketBaselineKiB} KB baseline`
    )
  })
}

test('record tab sends counts and complete grouped rows without flat arrays', async (t) => {
  const app = setup(t, { segment: 'memory' })
  list(app, 'periods').reply({ code: 0, data: [
    { _id: 'p2', startDate: '2026-10-01', endDate: '2026-10-05' },
    { _id: 'p1', startDate: '2026-09-01', endDate: '2026-09-05' }
  ] })
  list(app, 'memories').reply({ code: 0, data: [
    { _id: 'm2', date: '2026-10-08', note: '散步' },
    { _id: 'm1', date: '2026-09-18', note: '晚餐' }
  ] })
  const page = app.launch(route)
  await app.flush()
  assert.equal(Object.hasOwn(page.data, 'periods'), false)
  assert.equal(Object.hasOwn(page.data, 'memories'), false)
  assert.equal(page.data.periodCount, 2)
  assert.equal(page.data.memoryCount, 2)
  assert.deepEqual(periodRows(page).map(row => row._id), ['p2', 'p1'])
  assert.deepEqual(memoryRowIds(page), ['m2', 'm1'])
  assert.ok(page.setDataCalls.every(patch => !('periods' in patch) && !('memories' in patch)))
})

test('month and year folding update only expanded ARIA paths plus sparse mount keys and retain every row', async (t) => {
  const app = setup(t, { segment: 'memory' })
  list(app, 'periods').reply({ code: 0, data: [
    { _id: 'p-oct', startDate: '2026-10-01', endDate: '2026-10-05' },
    { _id: 'p-sep', startDate: '2026-09-01', endDate: '2026-09-05' }
  ] })
  list(app, 'memories').reply({ code: 0, data: [
    { _id: 'm-oct', date: '2026-10-08', note: '散步' },
    { _id: 'm-sep', date: '2026-09-18', note: '晚餐' }
  ] })
  const page = app.launch(route)
  await app.flush()

  page.setDataCalls.length = 0
  await app.dispatch(page, 'toggleMonth', dataset({ key: '2026-10' }))
  assert.equal(page.setDataCalls.length, 1)
  const memoryCollapse = page.setDataCalls[0]
  assert.equal(memoryCollapse['memoryGroups[0].expanded'], false)
  const { memoryContentMounts, ...memoryGroupPatch } = memoryCollapse
  assert.deepEqual(memoryContentMounts, { '2026-10': true })
  assert.ok(Object.keys(memoryGroupPatch).every(key => key.startsWith('memoryGroups[0].') && !key.endsWith('.records')))
  assert.deepEqual(page.data.memoryGroups[0].records.map(row => row._id), ['m-oct'])
  assert.deepEqual(page.data.memoryGroups[1].records.map(row => row._id), ['m-sep'])

  page.setDataCalls.length = 0
  await app.dispatch(page, 'toggleMonth', dataset({ key: '2026-10' }))
  assert.equal(page.setDataCalls[0]['memoryGroups[0].expanded'], true)
  assert.equal('memoryGroups' in page.setDataCalls[0], false)

  await app.dispatch(page, 'selectSegment', dataset({ segment: 'period' }))
  page.setDataCalls.length = 0
  await app.dispatch(page, 'togglePeriodMonth', dataset({ key: '2026-10' }))
  assert.equal(page.setDataCalls.length, 1)
  const periodCollapse = page.setDataCalls[0]
  assert.equal(periodCollapse['periodGroups[0].months[0].expanded'], false)
  const { periodContentMounts, ...periodGroupPatch } = periodCollapse
  assert.deepEqual(periodContentMounts, { '2026-10': true })
  assert.ok(Object.keys(periodGroupPatch).every(key => key.startsWith('periodGroups[0].months[0].') && !key.endsWith('.records')))
  assert.deepEqual(page.data.periodGroups[0].months[0].records.map(row => row._id), ['p-oct'])

  page.setDataCalls.length = 0
  await app.dispatch(page, 'togglePeriodMonth', dataset({ key: '2026-10' }))
  assert.equal(page.setDataCalls[0]['periodGroups[0].months[0].expanded'], true)
  assert.equal('periodGroups[0].months[1].records' in page.setDataCalls[0], false)

  page.setDataCalls.length = 0
  await app.dispatch(page, 'togglePeriodYear', dataset({ key: '2026' }))
  const yearCollapse = page.setDataCalls[0]
  assert.equal(yearCollapse['periodGroups[0].expanded'], false)
  assert.equal(Object.keys(yearCollapse).some(key => key.endsWith('.records')), false)
  assert.deepEqual(page.data.periodGroups[0].months[0].records.map(row => row._id), ['p-oct'])
  assert.deepEqual(page.data.periodGroups[0].months[1].records.map(row => row._id), ['p-sep'])

  page.setDataCalls.length = 0
  await app.dispatch(page, 'togglePeriodYear', dataset({ key: '2026' }))
  assert.equal(page.setDataCalls[0]['periodGroups[0].expanded'], true)
  assert.equal(Object.keys(page.setDataCalls[0]).some(key => key.endsWith('.records')), false)
})

test('collapsed grid wrappers keep row data mounted while hiding it from screen readers and pointer input', () => {
  for (const handler of ['editPeriod', 'editMemory']) {
    const row = allElements(tabTemplate).find(node => node.attrs.bindtap === handler && node.classes.includes('list-item'))
    assert.ok(row, `${handler} row exists`)
    assert.equal(row.attrs['wx:if'], undefined, `${handler} row stays mounted for the grid animation`)
    const inner = row.parent
    const grid = inner.parent
    assert.ok(inner.classes.includes('fold-inner'))
    assert.ok(inner.classes.includes('disclosure-inner'))
    assert.ok(grid.classes.includes('fold-grid'))
    assert.ok(grid.classes.includes('disclosure-grid'))
    assert.equal(grid.attrs['aria-hidden'], '{{!group.expanded}}')
    assert.equal(grid.attrs['wx:if'], undefined)
    assert.equal(grid.attrs['wx:for'], undefined)
  }
})

test('hidden record changes wait for show and redraw once, while an unchanged show sends no projection', async (t) => {
  const app = setup(t)
  const initial = [{ _id: 'm1', date: '2026-10-08', note: '散步' }]
  list(app, 'memories').reply({ code: 0, data: initial })
  const page = app.launch(route)
  await app.flush()
  await app.dispatch(page, 'selectSegment', dataset({ segment: 'memory' }))
  await app.dispatch(page, 'toggleMonth', dataset({ key: '2026-10' }))
  app.hide()
  page.setDataCalls.length = 0

  const added = { _id: 'm2', date: '2026-10-09', note: '新记录' }
  require('../utils/roomRecordsSync').applyRecordChange({ collection: 'memories', mode: 'add', record: added })
  assert.equal(page.setDataCalls.length, 0, 'a hidden tab receives no setData')
  assert.equal(page.data.segment, 'memory')

  list(app, 'memories').reply({ code: 0, data: [added, ...initial] })
  app.show()
  await app.flush()
  assert.equal(writes(page, 'memoryGroups').length, 1, 'the hidden change is painted once on show')
  assert.deepEqual(memoryRowIds(page), ['m2', 'm1'])

  app.hide()
  page.setDataCalls.length = 0
  app.show()
  await app.flush()
  assert.equal(writes(page, 'periodGroups').length, 0, 'unchanged periods send no row projection')
  assert.equal(writes(page, 'memoryGroups').length, 0, 'unchanged memories send no row projection; the navbar may still refresh its own pill')
})

test('onShow redraws ongoing rows only when Today advances', async (t) => {
  const app = setup(t)
  const periods = [{ _id: 'live', startDate: '2026-10-18', status: 'ongoing' }]
  list(app, 'periods').reply({ code: 0, data: periods })
  const page = app.launch(route)
  await app.flush()
  assert.equal(periodRows(page)[0].durationText, '进行中')
  assert.equal(page.data.periodQuickLabel, '经期第 3 天 · 记结束')

  app.hide()
  await app.advance(24 * 60 * 60 * 1000)
  page.setDataCalls.length = 0
  app.show()
  await app.flush()
  assert.equal(writes(page, 'periodGroups').length, 1)
  assert.equal(page.data.periodQuickLabel, '经期第 4 天 · 记结束')
  assert.equal(periodRows(page)[0].rangeSummary.includes('10月21⁠日'), true)

  app.hide()
  app.show()
  await app.flush()
  assert.equal(writes(page, 'periodGroups').length, 1, 'the same Today adds no row render')
})

test('period quick entry resolves the current ongoing record by id instead of a cached action', async (t) => {
  const app = setup(t)
  list(app, 'periods').reply({ code: 0, data: [{ _id: 'live', startDate: '2026-10-18', status: 'ongoing', flow: 'light', note: '旧值' }] })
  const page = app.launch(route)
  await app.flush()
  app.hide()
  require('../utils/roomRecordsSync').applyRecordChange({
    collection: 'periods', mode: 'update',
    record: { _id: 'live', startDate: '2026-10-19', status: 'ongoing', flow: 'heavy', note: '共享记录里的新值' }
  })
  await app.dispatch(page, 'addPeriod')
  assert.equal(app.currentPage, page, 'ignore stale input while hidden')
  const refresh = list(app, 'periods').defer()
  app.show()
  await app.settle()
  await app.dispatch(page, 'addPeriod')
  refresh.resolve(listed([], 'paired'))
  assert.equal(app.currentPage.data.id, 'live')
  assert.equal(app.currentPage.data.startDate, '2026-10-19')
  assert.equal(app.currentPage.data.flow, 'heavy')
  assert.equal(app.currentPage.data.note, undefined)
  assert.equal(app.currentPage.data.status, 'known-end')
  assert.equal(app.currentPage.data.endDate, '2026-10-20')
})
