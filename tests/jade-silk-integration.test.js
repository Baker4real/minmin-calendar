const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const jadeCalendar = require('./fixtures/jade-calendar.cjs')
const { createMiniProgram } = require('./helpers/miniProgram')
const { changeEditorDate } = require('./helpers/recordPages')
const { readSource } = require('./sourceFiles')
const { evaluateWxmlExpression, renderWxmlAttribute, wxmlOpeningTags } = require('./wxmlTemplate')

const repoRoot = path.join(__dirname, '..')

const bindTags = wxmlOpeningTags(readSource('pages/bind/bind.wxml'))
const rawIndexWxml = fs.readFileSync(path.join(repoRoot, 'pages/index/index.wxml'), 'utf8')
const indexTags = wxmlOpeningTags(readSource('pages/index/index.wxml'))
const memoryEditTags = wxmlOpeningTags(readSource('pages/memory/edit/edit.wxml'))
const settingsTags = wxmlOpeningTags(readSource('pages/settings/settings.wxml'))

function richJuneFixture() {
  const base = jadeCalendar()
  base.periods[0] = {
    ...base.periods[0],
    flow: 'normal',
    symptoms: ['tired'],
    note: '五月按时结束，整体平稳'
  }
  base.periods[1] = {
    ...base.periods[1],
    flow: 'heavy',
    symptoms: ['cramps', 'tired'],
    note: '六月初经期明显，注意保暖休息'
  }
  const notes = [
    '五月去公园散步吹风',
    '五月底一起做晚饭',
    '六月三日喝热可可看雨，和经期同日留念',
    '六月十二日上午一起逛旧书店买明信片',
    '六月十二日晚上江边看晚霞长文：' + '风很柔和灯光映在水面上。'.repeat(6),
    '六月二十日端午包粽子留影'
  ]
  base.memories = base.memories.map((item, idx) => ({
    ...item,
    note: notes[idx],
    createdByMe: idx % 2 === 0
  }))
  base.periods = base.periods.map((item, idx) => ({
    ...item,
    createdByMe: idx === 0
  }))
  return base
}

function attachVinylCanvas(app, width = 390) {
  const context = new Proxy({}, {
    get: () => () => {},
    set: () => true
  })
  const canvas = {
    getContext(kind) {
      assert.equal(kind, '2d')
      return context
    }
  }
  const originalCreate = app.wx.createSelectorQuery
  app.wx.createSelectorQuery = () => {
    const query = originalCreate()
    const originalSelect = query.select
    query.select = selector => {
      if (selector !== '.vinyl-canvas') return originalSelect(selector)
      return {
        fields: () => ({
          exec: fn => {
            const size = width * 510 / 750
            app.wx.nextTick(() => fn([{ node: canvas, width: size, height: size }]))
          }
        })
      }
    }
    return query
  }
}

function listRoute(app, collection, roomCode) {
  const data = { action: 'list', collection }
  if (roomCode) data.roomCode = roomCode
  return app.cloud.when({ name: 'dataOp', data })
}

function writeCalls(app) {
  return app.cloud.calls.filter(call =>
    call.name === 'dataOp' && ['add', 'update', 'remove'].includes(call.data?.action)
  )
}

function bindHeroHeight(data) {
  const content = bindTags.find(node => node.classes.includes('content'))
  assert.ok(content, 'bind page content root must exist')
  const style = renderWxmlAttribute(content.attrs.style, data)
  const match = /--hero-height:\s*([^;]+)/.exec(style)
  assert.ok(match, `missing --hero-height in ${style}`)
  return match[1].trim()
}

function dayCell(home, date) {
  const found = home.data.days.find(item => item.date === date)
  assert.ok(found, `expected day cell ${date}`)
  return found
}

function stripWj(text) {
  return String(text || '').replaceAll('\u2060', '')
}

test('AC1 unified build: unbound bind -> June 2026 home silk, sheen, day summary, backfill, quick-add, future, density, midnight, retry & room switch (Stories 1-12, 24-28)', async t => {
  const fixture = richJuneFixture()
  const app = createMiniProgram({
    now: `${fixture.today}T12:00:00+08:00`,
    storage: {},
    windowInfo: { windowWidth: 390, windowHeight: 844, screenWidth: 390, screenHeight: 844, pixelRatio: 3 }
  })
  t.after(() => app.teardown())

  // 1. Unbound launch screen -> equal entries -> under-6 inert -> wrong code preserves input -> join success -> Home
  app.cloud.when('getMyRoom').reply({ code: 0, room: null })
  app.cloud.when({ name: 'joinRoom', data: { roomCode: 'WRONG1' } }).reply({ code: -1, msg: '房间码不存在' })
  app.cloud.when({ name: 'joinRoom', data: { roomCode: 'JADE26' } }).reply({ code: 0, roomCode: 'JADE26', roomStatus: 'paired' })
  listRoute(app, 'periods', 'JADE26').reply({ code: 0, data: fixture.periods, roomStatus: 'paired' })
  listRoute(app, 'memories', 'JADE26').reply({ code: 0, data: fixture.memories, roomStatus: 'paired' })

  const bind = app.launch('/pages/bind/bind')
  await app.settle()
  assert.equal(bind.data.bound, false)
  assert.equal(bind.data.revealed, true)
  assert.equal(bind.data.tab, '')
  assert.equal(bindHeroHeight(app.rendered(bind)), '586rpx', 'unbound hero starts at 586rpx with equal entries')

  await app.dispatch(bind, 'switchTab', { currentTarget: { dataset: { tab: 'create' } } })
  await app.settle()
  assert.equal(bindHeroHeight(app.rendered(bind)), '280rpx', 'create tab shrinks dual-heart hero to 280rpx')

  await app.dispatch(bind, 'switchTab', { currentTarget: { dataset: { tab: 'join' } } })
  await app.settle()
  assert.equal(bindHeroHeight(app.rendered(bind)), '360rpx', 'join tab uses 360rpx hero baseline')

  // Under-6 code stays inert (0 joinRoom calls)
  const joinCallsBefore = app.cloud.calls.filter(c => c.name === 'joinRoom').length
  await app.dispatch(bind, 'onCodeInput', { detail: { value: 'abc12' } })
  await app.settle()
  assert.equal(bind.data.joinCode, 'ABC12')
  const inertBtn = bindTags.find(node => node.classes.includes('join-code-inert'))
  assert.ok(inertBtn)
  assert.equal(evaluateWxmlExpression(inertBtn.attrs['wx:if'].slice(2, -2), app.rendered(bind)), true)
  await app.dispatch(bind, 'joinRoom')
  await app.settle()
  assert.equal(app.cloud.calls.filter(c => c.name === 'joinRoom').length, joinCallsBefore, 'under-6 code submits nothing')

  // Wrong 6-char code fails without clearing input or jumping hero height
  await app.dispatch(bind, 'onCodeInput', { detail: { value: 'WRONG1' } })
  await app.settle()
  await app.dispatch(bind, 'joinRoom')
  await app.settle()
  assert.equal(bind.data.joinCode, 'WRONG1', 'wrong code stays editable after failure')
  assert.match(bind.data.errorMsg, /房间码不存在/)
  assert.equal(bindHeroHeight(app.rendered(bind)), '360rpx', 'error toggle causes zero hero height jump on join')

  // Fix code -> join succeeds -> switches tab directly into Home
  await app.dispatch(bind, 'onCodeInput', { detail: { value: 'JADE26' } })
  await app.settle()
  assert.equal(bind.data.errorMsg, '')
  app.cloud.when('getMyRoom').reply({ code: 0, room: { roomCode: 'JADE26', status: 'active', partnerOpenid: 'partner-openid' } })
  await app.dispatch(bind, 'joinRoom')
  await app.settle()
  assert.equal(app.currentPage.route, 'pages/index/index')

  // 2. Verify Home June 2026 initial state (Stories 1, 3, 4, 6, 10, 12)
  const home = app.currentPage
  assert.equal(home.data.year, 2026)
  assert.equal(home.data.month, 5)
  assert.equal(home.data.selectedDate, '2026-06-22')
  assert.equal(home.data.dateDial.digits, '22')
  assert.equal(home.data.periodSheenDate, '', 'initial auto-select must not play silk sheen')
  assert.equal(home.data.selectedDayActionLabel, '记一条')
  assert.equal(home.data.periodQuickLabel, '记经期')
  assert.equal(home.data.memoryQuickLabel, '记欢乐时光')
  assert.equal(stripWj(home.data.homeStatus.text), '预计 6月29日 开始')
  assert.equal(home.data.homeStatus.countdownText, '还有 7\u00a0天')
  assert.equal(home.data.monthSummaryLine, '本月 经期 5\u00a0天 · 欢乐时光 4\u00a0条')

  // Prediction explanation sheet states median duration basis (Story 1, 10, 20)
  await app.dispatch(home, 'openPredictionSheet')
  await app.settle()
  assert.equal(home.data.infoSheetMode, 'prediction')
  assert.match(home.data.predictionExplanation.lines.join('\n'), /通常持续 5\u00a0天（按最近最多 6\u00a0次已完成记录中位数）/)
  await app.dispatch(home, 'closeInfoSheet')
  await app.advance(200)

  // June 1-5 five alternating silk folds with start/end stars only, June 3 heart + silk, June 12 single heart
  const junePeriodDays = ['2026-06-01', '2026-06-02', '2026-06-03', '2026-06-04', '2026-06-05'].map(d => dayCell(home, d))
  assert.deepEqual(junePeriodDays.map(d => d.periodFold), ['even', 'odd', 'even', 'odd', 'even'])
  assert.deepEqual(junePeriodDays.map(d => d.periodSegment), ['start', 'middle', 'middle', 'middle', 'end'])
  assert.deepEqual(junePeriodDays.map(d => d.periodWrapIn), [false, false, false, false, false])
  assert.deepEqual(junePeriodDays.map(d => d.periodWrapOut), [false, false, false, false, false])
  assert.deepEqual(junePeriodDays.map(d => d.periodOpenEnd), [false, false, false, false, false])
  assert.deepEqual(junePeriodDays.map(d => d.periodUnknownEnd), [false, false, false, false, false])
  assert.equal(dayCell(home, '2026-06-03').isMemory, true, 'June 3 renders both silk and heart')
  assert.equal(dayCell(home, '2026-06-12').isMemory, true, 'June 12 twin memories render one heart')
  assert.equal(dayCell(home, '2026-06-22').isToday, true)
  assert.equal(dayCell(home, '2026-06-29').isPredict, true)

  // 3. June 3 first tap -> 600ms sheen + 0 cloud writes; rapid switch to June 4 clears June 3 cleanly
  const callsBeforeBrowse = app.cloud.calls.length
  await app.dispatch(home, 'onDayTap', { currentTarget: { dataset: { date: '2026-06-03' } } })
  await app.settle()
  assert.equal(home.data.selectedDate, '2026-06-03')
  assert.equal(home.data.dayActionsMounted, false, 'first tap only selects')
  assert.equal(home.data.periodSheenDate, '2026-06-03')
  const firstToken = home.data.periodSheenToken
  assert.ok(firstToken === 'a' || firstToken === 'b')
  assert.equal(home.data.calendarEmphasis, `sheen-${firstToken}`)
  assert.equal(app.cloud.calls.length, callsBeforeBrowse, 'browsing sheen performs 0 cloud calls')

  await app.advance(120)
  await app.dispatch(home, 'onDayTap', { currentTarget: { dataset: { date: '2026-06-04' } } })
  await app.settle()
  assert.equal(home.data.selectedDate, '2026-06-04')
  assert.equal(home.data.periodSheenDate, '2026-06-04', 'rapid tap clears previous fold sheen immediately')
  assert.notEqual(home.data.periodSheenToken, firstToken)
  await app.advance(600)
  assert.equal(home.data.periodSheenDate, '', 'sheen clears cleanly after 600ms')
  assert.equal(app.cloud.calls.length, callsBeforeBrowse)

  // Story 2: intra-month & cross-month review tap June 3 -> June 1 (period start) -> May 28 (cross-month, 0 cloud writes)
  await app.dispatch(home, 'onDayTap', { currentTarget: { dataset: { date: '2026-06-03' } } })
  await app.settle()
  assert.equal(home.data.adjacentRecords.previous.date, '2026-06-01')
  await app.dispatch(home, 'onReviewTap', { currentTarget: { dataset: { side: 'previous', date: '2026-06-01' } } })
  await app.settle()
  assert.equal(home.data.selectedDate, '2026-06-01')
  assert.equal(home.data.adjacentRecords.previous.date, '2026-05-28')
  await app.dispatch(home, 'onReviewTap', { currentTarget: { dataset: { side: 'previous', date: '2026-05-28' } } })
  await app.settle()
  assert.equal(home.data.year, 2026)
  assert.equal(home.data.month, 4, 'cross-month review navigates to May 2026')
  assert.equal(home.data.selectedDate, '2026-05-28')
  assert.equal(app.cloud.calls.length, callsBeforeBrowse, 'cross-month review performs 0 cloud calls')
  await app.dispatch(home, 'jumpToToday')
  await app.settle()

  // 4. June 12 twin memories: privacy-safe summary + neighbors + today prefix + countdown + detail
  await app.dispatch(home, 'onDayTap', { currentTarget: { dataset: { date: '2026-06-12' } } })
  await app.settle()
  assert.equal(home.data.selectedDate, '2026-06-12')
  assert.equal(home.data.dateDial.digits, '12')
  assert.equal(home.data.adjacentRecords.previous.date, '2026-06-03')
  assert.equal(home.data.adjacentRecords.next.date, '2026-06-20')
  assert.equal(home.data.selectedDaySummary, '欢乐时光 2\u00a0条')
  assert.equal(home.data.selectedDayActionLabel, '详情与补记')
  assert.doesNotMatch(home.data.selectedDayAriaLabel, /旧书店|江边|我记的|TA 记的/, 'selection summary never leaks private note or author')
  assert.equal(home.data.periodQuickLabel, '今天记经期')
  assert.equal(home.data.memoryQuickLabel, '今天记欢乐时光')
  assert.equal(home.data.homeStatus.countdownText, '距今约 7\u00a0天')

  // Second tap on same date opens detail sheet showing both June 12 memories separately
  await app.dispatch(home, 'onDayTap', { currentTarget: { dataset: { date: '2026-06-12' } } })
  await app.settle()
  assert.equal(home.data.dayActionsPhase, 'open')
  assert.equal(home.data.selectedDayDetail.memories.length, 2)
  assert.deepEqual(home.data.selectedDayDetail.memories.map(m => m.recordId), ['example-3', 'example-4'])
  const oldRoomRevision = home.data.selectedDayDetail.revision
  await app.dispatch(home, 'closeDayActions')
  await app.advance(200)
  assert.equal(home.data.dayActionsMounted, false)
  assert.equal(home.data.selectedDate, '2026-06-12', 'closing day sheet preserves selected date')
  assert.equal(home.data.selectedDayDetail, null, 'closing clears private day detail plaintext')

  // 5. June 16 empty past day: backfill routes to 2026-06-16 while quick-add routes to 2026-06-22
  await app.dispatch(home, 'onDayTap', { currentTarget: { dataset: { date: '2026-06-16' } } })
  await app.settle()
  assert.equal(home.data.selectedDayActionLabel, '补记这一天')
  assert.equal(home.data.periodQuickLabel, '今天记经期')
  assert.equal(home.data.memoryQuickLabel, '今天记欢乐时光')
  assert.equal(home.data.homeStatus.countdownText, '距今约 7\u00a0天')

  await app.dispatch(home, 'openSelectedDay')
  await app.settle()
  const rev16 = home.data.selectedDayDetail.revision
  const navBefore16 = app.navigation.length
  await app.dispatch(home, 'onDayActionTap', { currentTarget: { dataset: { action: 'period', revision: rev16 } } })
  await app.settle()
  assert.equal(app.navigation[navBefore16].url, '/pages/period/edit/edit?startDate=2026-06-16')
  app.wx.navigateBack()
  await app.settle()
  assert.equal(home.data.selectedDate, '2026-06-16')

  await app.dispatch(home, 'openSelectedDay')
  await app.settle()
  const rev16m = home.data.selectedDayDetail.revision
  const navBefore16m = app.navigation.length
  await app.dispatch(home, 'onDayActionTap', { currentTarget: { dataset: { action: 'memory', revision: rev16m } } })
  await app.settle()
  assert.equal(app.navigation[navBefore16m].url, '/pages/memory/edit/edit?date=2026-06-16')
  app.wx.navigateBack()
  await app.settle()

  // Quick-add buttons while browsing June 16 MUST still target today (2026-06-22)
  const navQuickP = app.navigation.length
  await app.dispatch(home, 'quickPeriod')
  await app.settle()
  assert.equal(app.navigation[navQuickP].url, '/pages/period/edit/edit?startDate=2026-06-22')
  app.wx.navigateBack()
  await app.settle()

  const navQuickM = app.navigation.length
  await app.dispatch(home, 'quickMemory')
  await app.settle()
  assert.equal(app.navigation[navQuickM].url, '/pages/memory/edit/edit?date=2026-06-22')
  app.wx.navigateBack()
  await app.settle()

  // 6. June 28 future day: read-only notice, 0 actions, countdown '距今约 7 天'
  await app.dispatch(home, 'onDayTap', { currentTarget: { dataset: { date: '2026-06-28' } } })
  await app.settle()
  assert.equal(home.data.selectedDayActionLabel, '查看日期说明')
  assert.equal(home.data.periodQuickLabel, '今天记经期')
  assert.equal(home.data.homeStatus.countdownText, '距今约 7\u00a0天')
  await app.dispatch(home, 'openSelectedDay')
  await app.settle()
  assert.equal(home.data.selectedDayDetail.actions.length, 0)
  assert.ok(home.data.selectedDayDetail.futureNotice)
  const navFutureBefore = app.navigation.length
  await app.dispatch(home, 'onDayActionTap', { currentTarget: { dataset: { action: 'period', revision: home.data.selectedDayDetail.revision } } })
  await app.settle()
  assert.equal(app.navigation.length, navFutureBefore, 'future date cannot launch editor')
  await app.dispatch(home, 'closeDayActions')
  await app.advance(200)

  // Return to June 22 drops '今天' prefix
  await app.dispatch(home, 'jumpToToday')
  await app.settle()
  assert.equal(home.data.selectedDate, '2026-06-22')
  assert.equal(home.data.periodQuickLabel, '记经期')
  assert.equal(home.data.memoryQuickLabel, '记欢乐时光')
  assert.equal(home.data.homeStatus.countdownText, '还有 7\u00a0天')

  // 7. Density switch in Settings -> Home preserves selected day, holidays, and silk semantics
  await app.dispatch(home, 'onDayTap', { currentTarget: { dataset: { date: '2026-06-12' } } })
  await app.settle()
  app.wx.switchTab({ url: '/pages/settings/settings' })
  await app.settle()
  const settings = app.currentPage
  await app.dispatch(settings, 'setCalendarDensity', { currentTarget: { dataset: { density: 'full' } } })
  await app.settle()
  assert.equal(settings.data.calendarDensity, 'full')
  app.wx.switchTab({ url: '/pages/index/index' })
  await app.settle()
  assert.equal(home.data.calendarDensity, 'full')
  assert.equal(home.data.selectedDate, '2026-06-12', 'density switch preserves selected date')
  assert.ok(dayCell(home, '2026-06-19').holidayName, 'full density preserves public holiday')
  assert.ok(dayCell(home, '2026-06-03').lunarCellText, 'full density displays lunar text')
  assert.deepEqual(
    ['2026-06-01', '2026-06-02', '2026-06-03', '2026-06-04', '2026-06-05'].map(d => dayCell(home, d).periodFold),
    ['even', 'odd', 'even', 'odd', 'even'],
    'full density preserves silk fold semantics'
  )

  app.wx.switchTab({ url: '/pages/settings/settings' })
  await app.settle()
  await app.dispatch(settings, 'setCalendarDensity', { currentTarget: { dataset: { density: 'compact' } } })
  await app.settle()
  app.wx.switchTab({ url: '/pages/index/index' })
  await app.settle()
  assert.equal(home.data.calendarDensity, 'compact')
  assert.equal(home.data.selectedDate, '2026-06-12')
  assert.ok(dayCell(home, '2026-06-19').holidayName, 'compact density preserves public holiday')

  // 8. Failed refresh retains existing data and retries cleanly
  listRoute(app, 'periods', 'JADE26').reject(new Error('transient refresh error'))
  home.onPullDownRefresh()
  await app.settle()
  assert.equal(home.data.refreshRetryVisible, true)
  assert.equal(dayCell(home, '2026-06-03').isPeriod, true, 'failed refresh retains silk period data')
  assert.equal(dayCell(home, '2026-06-12').isMemory, true, 'failed refresh retains memories')

  listRoute(app, 'periods', 'JADE26').reply({ code: 0, data: fixture.periods, roomStatus: 'paired' })
  await app.dispatch(home, 'retryRefresh')
  await app.settle()
  assert.equal(home.data.refreshRetryVisible, false)

  // 9. Cross-midnight advance updates today, countdown, and quick-add target consistently
  await app.dispatch(home, 'jumpToToday')
  await app.settle()
  app.hide()
  await app.advance(24 * 60 * 60 * 1000)
  app.show()
  await app.settle()
  assert.equal(home.data.selectedDate, '2026-06-23', 'cross-midnight advances today automatically')
  assert.equal(home.data.homeStatus.countdownText, '还有 6\u00a0天')
  const navMidnight = app.navigation.length
  await app.dispatch(home, 'quickPeriod')
  await app.settle()
  assert.equal(app.navigation[navMidnight].url, '/pages/period/edit/edit?startDate=2026-06-23')
  app.wx.navigateBack()
  await app.settle()

  // 10. Room switch clears old data and rejects stale day-action revision
  listRoute(app, 'periods', 'ROOM2B').reply({ code: 0, data: [], roomStatus: 'waiting' })
  listRoute(app, 'memories', 'ROOM2B').reply({ code: 0, data: [], roomStatus: 'waiting' })
  app.wx.setStorageSync('roomCode', 'ROOM2B')
  app.hide()
  app.show()
  await app.settle()
  assert.equal(dayCell(home, '2026-06-03').isPeriod, false, 'room switch drops previous room periods')
  assert.equal(dayCell(home, '2026-06-12').isMemory, false, 'room switch drops previous room memories')
  assert.equal(home.data.hasRecords, false, 'synced empty room shows first-record guide')
  assert.match(rawIndexWxml, /选好日期，再点这一天开始记录/)
  const navStale = app.navigation.length
  await app.dispatch(home, 'onDayActionTap', { currentTarget: { dataset: { action: 'period', revision: oldRoomRevision } } })
  await app.settle()
  assert.equal(app.navigation.length, navStale, 'stale room revision cannot open editor')
  assert.equal(writeCalls(app).length, 0, 'entire AC1 browsing/pairing walkthrough wrote zero records')
})

test('AC2 unified build: monthly recap vinyl 5-item stepping, same-day twin memories, boundary labels, scope-disclosed copy & retry (Stories 13-17, 28)', async t => {
  const fixture = richJuneFixture()
  const app = createMiniProgram({
    now: `${fixture.today}T12:00:00+08:00`,
    storage: { roomCode: 'JADE26' },
    selectors: { '.vinyl-frame': { left: 50, top: 140, width: 200, height: 200 } },
    windowInfo: { windowWidth: 390, windowHeight: 844, screenWidth: 390, screenHeight: 844, pixelRatio: 3 }
  })
  t.after(() => app.teardown())
  attachVinylCanvas(app, 390)

  listRoute(app, 'periods', 'JADE26').reply({ code: 0, data: fixture.periods, roomStatus: 'paired' })
  listRoute(app, 'memories', 'JADE26').reply({ code: 0, data: fixture.memories, roomStatus: 'paired' })

  const home = app.launch('/pages/index/index')
  await app.settle()
  // Browse June 16 first to prove recap operations do not mutate Home selectedDate
  await app.dispatch(home, 'onDayTap', { currentTarget: { dataset: { date: '2026-06-16' } } })
  await app.settle()
  assert.equal(home.data.selectedDate, '2026-06-16')

  // Open Monthly Recap
  await app.dispatch(home, 'openMonthlyRecap', { currentTarget: { dataset: { revision: home.data.recapEntryRevision } } })
  await app.settle()
  const recap = () => app.rendered(home).monthlyRecap
  assert.equal(home.data.infoSheetMode, 'recap')
  assert.equal(home.data.infoSheetPhase, 'open')
  assert.equal(recap().vinylReady, true)
  assert.equal(recap().subtitle, '2026年6月')
  assert.equal(recap().highlightItems.length, 5, 'June 2026 recap has 1 period + 4 memories = 5 highlights')

  // Ready subtitle appends '点或拖刻度选日' in WXML without mutating monthlyRecap.subtitle
  const subtitleBinding = /sheetSubtitle:\s*([^,}]+),\s*maskHandler:\s*'closeInfoSheet'/.exec(rawIndexWxml)
  assert.ok(subtitleBinding, 'infoSheet sharedBottomSheet binds sheetSubtitle')
  assert.equal(
    evaluateWxmlExpression(subtitleBinding[1].trim(), app.rendered(home)),
    '2026年6月 · 点或拖刻度选日',
    'ready vinyl appends interactive subtitle hint without altering monthlyRecap.subtitle'
  )

  // Step through all 5 items verifying boundaries & June 12 twin memories without moving pointer
  const rev = recap().revision
  assert.equal(recap().cursor.index, 0)
  assert.equal(recap().cursor.prevDisabled, true)
  assert.equal(recap().cursor.prevText, '已是首条')
  assert.equal(recap().cursor.nextDisabled, false)
  assert.equal(recap().cursor.nextText, '下一条')

  // Boundary guard: tapping disabled prev at index 0 does not wrap or move
  await app.dispatch(home, 'stepRecap', { currentTarget: { dataset: { step: '-1', revision: rev } } })
  await app.settle()
  assert.equal(recap().cursor.index, 0)

  const visited = []
  for (let i = 0; i < 5; i += 1) {
    visited.push({ index: recap().cursor.index, day: recap().cursor.day, text: recap().highlightItems[recap().cursor.index].text })
    if (i < 4) {
      await app.dispatch(home, 'stepRecap', { currentTarget: { dataset: { step: '1', revision: rev } } })
      await app.settle()
    }
  }
  assert.deepEqual(visited.map(v => v.index), [0, 1, 2, 3, 4])
  // Indices 2 and 3 are BOTH June 12 memories — pointer stays on day 12 while highlight advances cleanly!
  assert.equal(visited[2].day, 12)
  assert.equal(visited[3].day, 12)
  assert.notEqual(visited[2].text, visited[3].text, 'both June 12 memories highlight distinctly')
  assert.equal(recap().cursor.nextDisabled, true)
  assert.equal(recap().cursor.nextText, '已是末条')
  assert.equal(recap().cursor.prevDisabled, false)
  assert.equal(recap().cursor.prevText, '上一条')

  // Boundary guard: tapping disabled next at last item does not wrap
  await app.dispatch(home, 'stepRecap', { currentTarget: { dataset: { step: '1', revision: rev } } })
  await app.settle()
  assert.equal(recap().cursor.index, 4)

  // Verify copy scope disclosure & ARIA before copying
  assert.equal(recap().copyLabel, '复制整月小结')
  assert.equal(recap().copyScopeHint, '含经期明细和欢乐时光正文')
  assert.equal(recap().copyAriaLabel, '复制整月小结，含经期明细和欢乐时光正文')

  // Clipboard failure stays on recap sheet and prompts retry without losing state
  app.respondNext('setClipboardData', new Error('setClipboardData:fail denied'))
  await app.dispatch(home, 'copyMonthlyRecap', { currentTarget: { dataset: { revision: rev } } })
  await app.settle()
  assert.equal(app.clipboard.length, 0)
  assert.equal(home.data.infoSheetPhase, 'open', 'failed copy keeps recap sheet open')
  assert.equal(app.wx.toasts.at(-1).title, '复制失败，请重试')

  // Retry succeeds and includes off-screen notes, flow, and symptoms
  await app.dispatch(home, 'copyMonthlyRecap', { currentTarget: { dataset: { revision: rev } } })
  await app.settle()
  assert.equal(app.clipboard.length, 1)
  assert.match(app.clipboard[0], /^2026年6月小结\n/)
  assert.match(app.clipboard[0], /经量 量多/)
  assert.match(app.clipboard[0], /痛经/)
  assert.match(app.clipboard[0], /江边看晚霞长文/)
  assert.equal(home.data.selectedDate, '2026-06-16', 'recap browsing & copy never alter Home selectedDate')

  await app.dispatch(home, 'closeInfoSheet')
  await app.advance(200)
  assert.equal(home.data.infoSheetMounted, false)
  app.teardown()

  // Story 16: partial sync suppresses vinyl canvas while keeping known text browsing & '复制已知小结'
  const appPartial = createMiniProgram({
    now: `${fixture.today}T12:00:00+08:00`,
    storage: { roomCode: 'JADE26' },
    windowInfo: { windowWidth: 390, windowHeight: 844, screenWidth: 390, screenHeight: 844, pixelRatio: 3 }
  })
  t.after(() => appPartial.teardown())
  listRoute(appPartial, 'periods', 'JADE26').reject(new Error('periods offline'))
  listRoute(appPartial, 'memories', 'JADE26').reply({ code: 0, data: fixture.memories, roomStatus: 'paired' })
  const homePartial = appPartial.launch('/pages/index/index')
  await appPartial.settle()
  await appPartial.dispatch(homePartial, 'openMonthlyRecap', { currentTarget: { dataset: { revision: homePartial.data.recapEntryRevision } } })
  await appPartial.settle()
  const partialRecap = appPartial.rendered(homePartial).monthlyRecap
  assert.equal(partialRecap.vinyl, null, 'partial sync does not draw vinyl')
  assert.equal(partialRecap.highlightItems.length, 4, 'known memories stay browsable in text mode')
  assert.equal(partialRecap.copyLabel, '复制已知小结')
  assert.match(partialRecap.copyScopeHint, /经期未同步/)
  assert.match(partialRecap.predictionSummary, /经期未同步/)
})

test('AC2 unified build: danger confirmation cancel across all 5 dismissals (0 writes, draft preserved) & long-note memory letter + period edit validation (Stories 9, 18, 21-23, 28)', async t => {
  const fixture = richJuneFixture()
  const app = createMiniProgram({
    now: `${fixture.today}T12:00:00+08:00`,
    storage: { roomCode: 'JADE26' },
    windowInfo: { windowWidth: 390, windowHeight: 844, screenWidth: 390, screenHeight: 844, pixelRatio: 3 }
  })
  t.after(() => app.teardown())

  listRoute(app, 'periods', 'JADE26').reply({ code: 0, data: fixture.periods, roomStatus: 'paired' })
  listRoute(app, 'memories', 'JADE26').reply({ code: 0, data: fixture.memories, roomStatus: 'paired' })
  app.cloud.when('getMyRoom').reply({ code: 0, room: { roomCode: 'JADE26', status: 'active', partnerOpenid: 'partner-openid' } })

  const home = app.launch('/pages/index/index')
  await app.settle()

  // 1. Period editor: open existing June 1-5 period via real Home day detail, make unsaved draft change, cancel delete across ALL 5 dismissal paths -> 0 writes, draft preserved
  await app.dispatch(home, 'onDayTap', { currentTarget: { dataset: { date: '2026-06-03' } } })
  await app.settle()
  await app.dispatch(home, 'onDayTap', { currentTarget: { dataset: { date: '2026-06-03' } } })
  await app.settle()
  await app.dispatch(home, 'onDayRecordTap', {
    currentTarget: { dataset: { kind: 'period', id: 'june', revision: home.data.selectedDayDetail.revision } }
  })
  await app.settle()
  const pEdit = app.currentPage
  assert.equal(pEdit.route, 'pages/period/edit/edit')
  await app.dispatch(pEdit, 'onNoteInput', { detail: { value: '未保存的新草稿内容' } })
  await app.settle()

  const dismissals = [
    { name: 'cancel button', run: () => app.dispatch(pEdit, 'onConfirmationAction', { currentTarget: { dataset: { action: 'cancel' } } }) },
    { name: 'close button', run: () => app.dispatch(pEdit, 'onConfirmationClose') },
    { name: 'mask tap', run: () => app.dispatch(pEdit, 'onConfirmationMask') },
    {
      name: 'sheet drag',
      run: async () => {
        const currentTarget = { dataset: { sheet: 'confirmation' } }
        const touch = { identifier: 1, pageX: 100, pageY: 100 }
        app.dispatch(pEdit, 'sheetDrag.touchStart', { currentTarget, touches: [touch] })
        app.dispatch(pEdit, 'sheetDrag.touchMove', { currentTarget, touches: [{ ...touch, pageY: 220 }] })
        await app.advance(60)
        app.dispatch(pEdit, 'sheetDrag.touchEnd', { currentTarget, changedTouches: [{ ...touch, pageY: 220 }] })
      }
    },
    { name: 'system back', run: () => app.dispatch(pEdit, 'onSheetSystemBack') }
  ]

  for (const dismiss of dismissals) {
    const pending = app.dispatch(pEdit, 'delete')
    await app.settle()
    assert.equal(pEdit.data.confirmationPhase, 'open', `period delete opens for ${dismiss.name}`)
    assert.equal(pEdit.data.confirmationHasDanger, true)
    assert.match(pEdit.data.confirmationContent, /删除后，你和 TA 都将看不到这条记录/)
    assert.match(pEdit.data.confirmationContent, /5\u00a0天|经量 多|痛经/, 'delete confirmation summarizes saved record baseline')
    await dismiss.run()
    await app.advance(200)
    await pending
    assert.equal(pEdit.data.confirmationMounted, false)
    assert.equal(pEdit.data.pageObscured, false)
    assert.equal(pEdit.data.note, '未保存的新草稿内容', `${dismiss.name} preserves unsaved draft`)
  }
  assert.equal(writeCalls(app).length, 0, 'all 5 period delete cancellations issue 0 cloud writes')
  assert.equal(app.wx.modals.length, 0, 'in-app danger sheet never uses native showModal')

  // Period editor validation: inverted date shows field error without mutating endDate
  await app.dispatch(pEdit, 'selectStatus', { currentTarget: { dataset: { value: 'known-end' } } })
  await app.settle()
  await changeEditorDate(app, pEdit, 'onStartChange', '2026-06-10')
  assert.equal(pEdit.data.startDate, '2026-06-10')
  assert.equal(pEdit.data.endDate, '2026-06-05', 'changing startDate does not auto-rewrite endDate')
  await app.dispatch(pEdit, 'save')
  await app.settle()
  assert.ok(pEdit.data.fieldErrors.endDate, 'inverted date shows error directly on endDate field')
  assert.equal(writeCalls(app).length, 0)

  app.wx.navigateBack()
  await app.settle()

  // 2. Memory letter editor: placeholder, 349/350/500 char counter threshold, draft recovery, and delete cancel
  const textareaNode = memoryEditTags.find(node => node.tag === 'textarea')
  assert.equal(textareaNode.attrs.placeholder, '记下想留住的小事…')

  app.wx.navigateTo({ url: '/pages/memory/edit/edit?date=2026-06-16' })
  await app.settle()
  const mEdit = app.currentPage
  await app.dispatch(mEdit, 'onNoteInput', { detail: { value: '字'.repeat(349) } })
  await app.settle()
  assert.equal(mEdit.data.noteCountText, '', '349 chars keeps counter hidden')
  await app.dispatch(mEdit, 'onNoteInput', { detail: { value: '字'.repeat(350) } })
  await app.settle()
  assert.equal(mEdit.data.noteCountText, '350 / 500', '350 chars shows counter')
  await app.dispatch(mEdit, 'onNoteInput', { detail: { value: '字'.repeat(500) } })
  await app.settle()
  assert.equal(mEdit.data.noteCountText, '500 / 500', '500 chars shows max counter')

  // Leave and re-open same date -> draft restores with clear banner
  app.wx.navigateBack()
  await app.settle()
  app.wx.navigateTo({ url: '/pages/memory/edit/edit?date=2026-06-16' })
  await app.settle()
  const mEditReopen = app.currentPage
  assert.equal(mEditReopen.data.draftRestored, true)
  assert.equal(mEditReopen.data.note.length, 500)
  await app.dispatch(mEditReopen, 'discardDraft')
  await app.settle()
  assert.equal(mEditReopen.data.draftRestored, false)
  assert.equal(mEditReopen.data.note, '')
  app.wx.navigateBack()
  await app.settle()

  // Memory delete confirmation cancel via real Home day detail -> 0 writes
  await app.dispatch(home, 'onDayTap', { currentTarget: { dataset: { date: '2026-06-12' } } })
  await app.settle()
  await app.dispatch(home, 'onDayTap', { currentTarget: { dataset: { date: '2026-06-12' } } })
  await app.settle()
  await app.dispatch(home, 'onDayRecordTap', {
    currentTarget: { dataset: { kind: 'memory', id: 'example-3', revision: home.data.selectedDayDetail.revision } }
  })
  await app.settle()
  const mExisting = app.currentPage
  assert.equal(mExisting.route, 'pages/memory/edit/edit')
  const cancelMemDelete = app.dispatch(mExisting, 'delete')
  await app.settle()
  assert.equal(mExisting.data.confirmationHasDanger, true)
  assert.match(mExisting.data.confirmationContent, /旧书店/)
  assert.match(mExisting.data.confirmationContent, /删除后，你和 TA 都将看不到这条记录/)
  await app.dispatch(mExisting, 'onConfirmationAction', { currentTarget: { dataset: { action: 'cancel' } } })
  await app.advance(200)
  await cancelMemDelete
  assert.equal(writeCalls(app).length, 0)
  app.wx.navigateBack()
  await app.settle()

  // 3. Settings unbind danger confirmation across all 5 dismissals -> 0 leaveRoom calls & tabBar restored
  app.wx.switchTab({ url: '/pages/settings/settings' })
  await app.settle()
  const settings = app.currentPage
  const leaveCallsBefore = app.cloud.calls.filter(c => c.name === 'leaveRoom').length

  const settingsDismissals = [
    () => app.dispatch(settings, 'onConfirmationAction', { currentTarget: { dataset: { action: 'cancel' } } }),
    () => app.dispatch(settings, 'onConfirmationClose'),
    () => app.dispatch(settings, 'onConfirmationMask'),
    async () => {
      const currentTarget = { dataset: { sheet: 'confirmation' } }
      const touch = { identifier: 1, pageX: 100, pageY: 100 }
      app.dispatch(settings, 'sheetDrag.touchStart', { currentTarget, touches: [touch] })
      app.dispatch(settings, 'sheetDrag.touchMove', { currentTarget, touches: [{ ...touch, pageY: 220 }] })
      await app.advance(60)
      app.dispatch(settings, 'sheetDrag.touchEnd', { currentTarget, changedTouches: [{ ...touch, pageY: 220 }] })
    },
    () => app.dispatch(settings, 'onSheetSystemBack')
  ]

  for (const runDismiss of settingsDismissals) {
    const unbindPending = app.dispatch(settings, 'unbind')
    await app.settle()
    assert.equal(settings.data.confirmationPhase, 'open')
    assert.equal(settings.data.confirmationHasDanger, true)
    assert.equal(app.tabBar.visible, false, 'danger sheet hides tabBar while open')
    await runDismiss()
    await app.advance(200)
    await unbindPending
    assert.equal(settings.data.confirmationMounted, false)
    assert.equal(app.tabBar.visible, true, 'closing danger sheet restores tabBar')
  }
  assert.equal(app.cloud.calls.filter(c => c.name === 'leaveRoom').length, leaveCallsBefore, '0 leaveRoom calls across all 5 cancellations')
  assert.equal(home.data.selectedDate, '2026-06-12')
})

test('AC2 unified build: records tab month-ruler/status/median-vs-mean & settings 5-group/help/density/full-scope export (Stories 19-20, 26-28)', async t => {
  const app = createMiniProgram({
    now: '2026-06-22T12:00:00+08:00',
    storage: { roomCode: 'JADE26' },
    windowInfo: { windowWidth: 320, windowHeight: 568, screenWidth: 320, screenHeight: 568, pixelRatio: 2 }
  })
  t.after(() => app.teardown())

  // 3 completed periods (4, 4, 7 days -> median 4 vs mean 5) + 1 unknown-end + 1 ongoing
  const medianPeriods = [
    { _id: 'p1', startDate: '2026-03-01', endDate: '2026-03-04', status: 'known-end', createdByMe: true },
    { _id: 'p2', startDate: '2026-03-29', endDate: '2026-04-01', status: 'known-end', createdByMe: false },
    { _id: 'p3', startDate: '2026-04-26', endDate: '2026-05-02', status: 'known-end', createdByMe: true },
    { _id: 'p4', startDate: '2026-05-24', endDate: '', status: 'unknown-end', createdByMe: true },
    { _id: 'p5', startDate: '2026-06-21', endDate: '', status: 'ongoing', createdByMe: true }
  ]
  const memories = [
    { _id: 'm1', date: '2026-06-12', note: '上午咖啡', createdByMe: true },
    { _id: 'm2', date: '2026-06-12', note: '晚霞散步', createdByMe: false }
  ]
  listRoute(app, 'periods', 'JADE26').reply({ code: 0, data: medianPeriods, roomStatus: 'paired' })
  listRoute(app, 'memories', 'JADE26').reply({ code: 0, data: memories, roomStatus: 'paired' })
  app.cloud.when('getMyRoom').reply({ code: 0, room: { roomCode: 'JADE26', status: 'active', partnerOpenid: 'partner-openid' } })

  // 1. Records tab: median '通常持续 4 天', ongoing vs unknown-end classes, neutral ruler CSS, cross-month single grouping
  const recordsPage = app.launch('/pages/period/period')
  await app.settle()
  assert.equal(recordsPage.data.durationLabel, '通常持续')
  assert.equal(recordsPage.data.avgDuration, 4, 'median of [4, 4, 7] is 4 (not arithmetic mean 5)')
  assert.equal(recordsPage.data.periodQuickLabel, '经期第 2\u00a0天 · 记结束')

  const flatPeriods = recordsPage.data.periodGroups.flatMap(y => y.months.flatMap(m => m.records))
  assert.equal(flatPeriods.length, 5, 'cross-month record 2026-03-29..04-01 listed exactly once by start month')
  assert.equal(flatPeriods.find(r => r._id === 'p5').status, 'ongoing')
  assert.equal(flatPeriods.find(r => r._id === 'p4').status, 'unknown-end')
  assert.equal(flatPeriods.find(r => r._id === 'p2').authorLabel, 'TA 记的', 'paired room shows author label')

  // Story 19: independent year/month collapse preserves month state when year reopens
  await app.dispatch(recordsPage, 'togglePeriodMonth', { currentTarget: { dataset: { key: '2026-04' } } })
  await app.settle()
  assert.equal(recordsPage.data.periodGroups[0].months.find(m => m.key === '2026-04').expanded, false)
  await app.dispatch(recordsPage, 'togglePeriodYear', { currentTarget: { dataset: { key: '2026' } } })
  await app.settle()
  assert.equal(recordsPage.data.periodGroups[0].expanded, false)
  await app.dispatch(recordsPage, 'togglePeriodYear', { currentTarget: { dataset: { key: '2026' } } })
  await app.settle()
  assert.equal(recordsPage.data.periodGroups[0].expanded, true)
  assert.equal(recordsPage.data.periodGroups[0].months.find(m => m.key === '2026-04').expanded, false, 'collapsing year retains independent month collapse choice')

  // Story 4 & 5: switch to Home in same app to verify cross-month, ongoing open end & isolated unknown-end silk boundaries
  app.wx.switchTab({ url: '/pages/index/index' })
  await app.settle()
  const homeBoundaries = app.currentPage
  assert.equal(dayCell(homeBoundaries, '2026-06-22').periodOpenEnd, true, 'ongoing period ends open on today with no future silk')
  assert.equal(dayCell(homeBoundaries, '2026-06-23').isPeriod, false)
  await app.dispatch(homeBoundaries, 'prevMonth')
  await app.settle()
  assert.equal(dayCell(homeBoundaries, '2026-05-01').periodWrapIn, true, 'cross-month Apr 26..May 2 wraps flat into May 1')
  assert.equal(dayCell(homeBoundaries, '2026-05-24').periodUnknownEnd, true, 'isolated unknown-end marks start only')
  app.wx.switchTab({ url: '/pages/period/period' })
  await app.settle()

  // Ongoing quick-add opens original record preselecting today without mutating until saved (Story 9)
  const navComplete = app.navigation.length
  await app.dispatch(recordsPage, 'addPeriod')
  await app.settle()
  assert.match(app.navigation[navComplete].url, /^\/pages\/period\/edit\/edit\?.*id=p5/)
  assert.equal(app.currentPage.data.status, 'known-end')
  assert.equal(app.currentPage.data.endDate, '2026-06-22', '记结束 preselects today before save')
  app.wx.navigateBack()
  await app.settle()
  assert.equal(writeCalls(app).length, 0, 'opening 记结束 and backing out keeps original ongoing record untouched')

  // Verify WXSS pins: neutral gray-green ruler + plain unknown-end text (only ongoing has solid coral pill)
  const periodWxss = readSource('pages/period/period.wxss')
  assert.match(periodWxss, /\.period-ruler::before\s*\{[^}]*background:\s*var\(--text-secondary\)/)
  assert.match(periodWxss, /\.item-duration\.unknown-end\s*\{\s*color:\s*var\(--text-secondary\);\s*\}/)
  assert.match(periodWxss, /\.item-duration\.ongoing\s*\{[^}]*background:\s*rgba\(255,171,159,0\.92\)/)

  // Switch to memories segment: twin June 12 memories open individually by _id
  await app.dispatch(recordsPage, 'selectSegment', { currentTarget: { dataset: { segment: 'memory' } } })
  await app.settle()
  const navM = app.navigation.length
  await app.dispatch(recordsPage, 'editMemory', { currentTarget: { dataset: { id: 'm2' } } })
  await app.settle()
  assert.match(app.navigation[navM].url, /^\/pages\/memory\/edit\/edit\?.*id=m2/)
  app.wx.navigateBack()
  await app.settle()

  // Fallback to arithmetic mean ('平均持续') when no valid cycle interval exists (single completed 6-day record)
  listRoute(app, 'periods', 'JADE26').reply({
    code: 0,
    data: [{ _id: 'solo', startDate: '2026-05-01', endDate: '2026-05-06', status: 'known-end', createdByMe: true }],
    roomStatus: 'paired'
  })
  recordsPage.onPullDownRefresh()
  await app.settle()
  assert.equal(recordsPage.data.durationLabel, '平均持续', 'no valid cycle falls back to arithmetic mean label')
  assert.equal(recordsPage.data.avgDuration, 6)

  // 2. Settings tab: 5 groups order, help topics explain two-step backfill & today quick-add, export refuses incomplete collection
  const groupTitles = settingsTags
    .filter(node => node.classes.includes('settings-group-title'))
    .map(node => node.classes.includes('danger-title') ? '危险操作' : 'group')
  assert.equal(groupTitles.length, 5, 'settings keeps all 5 groups in order (房间/日历显示/数据/关于/危险操作)')

  app.wx.switchTab({ url: '/pages/settings/settings' })
  await app.settle()
  const settings = app.currentPage
  await app.dispatch(settings, 'openHelp')
  await app.settle()
  const recordsHelp = settings.data.helpTopics.find(topic => topic.key === 'records')
  assert.ok(recordsHelp)
  const helpCopy = recordsHelp.paragraphs.join('\n')
  assert.match(helpCopy, /补记过去的日子分两步/)
  assert.match(helpCopy, /快捷新增按钮始终记录今天/)
  await app.dispatch(settings, 'closeHelp')
  await app.advance(200)

  // Export confirmation discloses full scope & no import restore; cancel does 0 extra reads/files; incomplete collection refuses export
  const exportCancel = app.dispatch(settings, 'exportData', { currentTarget: { dataset: { revision: settings.data.roomRevision } } })
  await app.settle()
  assert.match(settings.data.confirmationContent, /全部经期和欢乐时光/)
  assert.match(settings.data.confirmationContent, /不能导入恢复/)
  const readsBeforeExportCancel = app.cloud.calls.length
  await app.dispatch(settings, 'onConfirmationAction', { currentTarget: { dataset: { action: 'cancel' } } })
  await app.advance(200)
  await exportCancel
  assert.equal(app.cloud.calls.length, readsBeforeExportCancel, 'cancelling export triggers 0 cloud reads')
  assert.equal(app.files.length, 0)

  // Incomplete collection (memories fails) MUST refuse to write a partial backup and offer retry modal
  listRoute(app, 'periods', 'JADE26').reply({ code: 0, data: medianPeriods, roomStatus: 'paired' })
  listRoute(app, 'memories', 'JADE26').reject(new Error('memories unavailable'))
  const partialExport = app.dispatch(settings, 'exportData', { currentTarget: { dataset: { revision: settings.data.roomRevision } } })
  await app.settle()
  await app.dispatch(settings, 'onConfirmationAction', { currentTarget: { dataset: { action: 'confirm' } } })
  await app.advance(200)
  await app.settle()
  assert.equal(app.wx.modals.at(-1).title, '导出失败')
  assert.equal(app.files.length, 0, 'incomplete collection must never generate a partial backup file')
  assert.equal(app.clipboard.length, 0)
  app.respond('showModal', app.wx.modals.length - 1, { confirm: false, cancel: true })
  await partialExport

  // Complete export writes full JSON matching both collections
  listRoute(app, 'memories', 'JADE26').reply({ code: 0, data: memories, roomStatus: 'paired' })
  const fullExport = app.dispatch(settings, 'exportData', { currentTarget: { dataset: { revision: settings.data.roomRevision } } })
  await app.settle()
  await app.dispatch(settings, 'onConfirmationAction', { currentTarget: { dataset: { action: 'confirm' } } })
  await app.advance(200)
  await fullExport
  assert.equal(app.files.length, 1, 'complete export writes one backup file')
  const payload = JSON.parse(app.files[0].data)
  assert.equal(payload.periods.length, 5)
  assert.equal(payload.memories.length, 2)
})

test('AC3 invariants: zero continuous silk shimmer, reduced-motion disables silk sheen, and zero theme or pattern switchers exist (Stories 3, 27-28)', async t => {
  // 1. Static check: zero infinite animations on silk/period selectors across all WXSS
  const indexWxss = readSource('pages/index/index.wxss')
  assert.doesNotMatch(indexWxss, /periodSilkSheen[^;]*infinite/i, 'silk sheen must never loop continuously')
  assert.doesNotMatch(indexWxss, /\.period-band[^{]*\{[^}]*infinite/i, 'period silk must have zero continuous shimmer')

  // Verify every `infinite` animation across the entire app belongs ONLY to the 3 registered resident animations
  const walkWxss = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return walkWxss(full)
    return entry.name.endsWith('.wxss') ? [full] : []
  })
  const allowedResident = new Set(['pulse', 'syncDotPulse', 'skeletonPulse'])
  for (const file of [path.join(repoRoot, 'app.wxss'), ...walkWxss(path.join(repoRoot, 'pages'))]) {
    const css = fs.readFileSync(file, 'utf8')
    for (const match of css.matchAll(/animation\s*:\s*([A-Za-z0-9_-]+)[^;]*\binfinite\b/g)) {
      assert.ok(allowedResident.has(match[1]), `unexpected infinite animation ${match[1]} in ${file}`)
    }
  }

  // 2. Zero theme or silk pattern switcher UI exists in pages/ WXML templates
  const walkWxml = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return walkWxml(full)
    return entry.name.endsWith('.wxml') ? [full] : []
  })
  for (const file of walkWxml(path.join(repoRoot, 'pages'))) {
    const wxml = fs.readFileSync(file, 'utf8')
    assert.doesNotMatch(wxml, /切换主题|主题风格|纹样选择|经期纹样|双瓣|弯月/, `no theme/pattern switcher allowed in ${file}`)
  }

  // 3. Reduced motion runtime check: tapping June 3 period day selects cleanly without triggering silk sheen
  const fixture = richJuneFixture()
  const app = createMiniProgram({
    now: `${fixture.today}T12:00:00+08:00`,
    storage: { roomCode: 'JADE26' },
    reducedMotion: true
  })
  t.after(() => app.teardown())
  listRoute(app, 'periods', 'JADE26').reply({ code: 0, data: fixture.periods, roomStatus: 'paired' })
  listRoute(app, 'memories', 'JADE26').reply({ code: 0, data: fixture.memories, roomStatus: 'paired' })

  const home = app.launch('/pages/index/index')
  await app.settle()
  assert.equal(home.data.calendarReducedMotion, true)
  await app.dispatch(home, 'onDayTap', { currentTarget: { dataset: { date: '2026-06-03' } } })
  await app.settle()
  assert.equal(home.data.selectedDate, '2026-06-03')
  assert.equal(home.data.periodSheenDate, '', 'reduced motion suppresses silk sheen')
  assert.equal(home.data.calendarEmphasis, '')

  // Even under reduced motion, second tap still opens detail sheet cleanly
  await app.dispatch(home, 'onDayTap', { currentTarget: { dataset: { date: '2026-06-03' } } })
  await app.settle()
  assert.equal(home.data.dayActionsPhase, 'open')
  assert.equal(home.data.selectedDayDetail.periods.length, 1)
  assert.equal(home.data.selectedDayDetail.memories.length, 1)
})
