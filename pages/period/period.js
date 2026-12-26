const util = require('../../utils/util')
const cycle = require('../../utils/cycle')
const { buildPeriodQuickEntry } = require('../../utils/homeCalendarState')
const periodCoverage = require('../../utils/periodCoverage')
const recordPageSync = require('../../utils/recordPageSync')
const recordEditRoute = require('../../utils/recordEditRoute')
const memoryMonthGroups = require('../../utils/memoryMonthGroups')
const roomAccessOutcome = require('../../utils/roomAccessOutcome')
const roomRecordsSync = require('../../utils/roomRecordsSync')
const wxPrompts = require('../../utils/wxPrompts')
const safeArea = require('../../utils/safeArea')
const { restoreTabBarOnShow } = require('../../utils/sheetLifecycle')
const { syncPill } = require('../../utils/syncPill')
const { withPageVisibility } = require('../../utils/pageVisibility')

Page(withPageVisibility({
  data: { safeTop: safeArea.getSafeTop(), safeBottom: safeArea.getSafeBottom(), navBarHeight: safeArea.getNavBarHeight(), capsuleRight: safeArea.getCapsuleRightInset(), ...safeArea.getNavTitlePadding('placeholder'), segment: 'period', segmentMotion: 'a', keepPeriodPanel: false, keepMemoryPanel: false, periodCount: 0, periodGroups: [], periodQuickLabel: '记经期', periodQuickMode: 'add', periodQuickAriaLabel: '记经期', predictionThresholdText: '记两次经期后就能估下次', avgCycle: null, avgDuration: null, durationLabel: '平均持续', loading: true, refreshing: false, loadFailed: false, hasLoaded: false, memoryCount: 0, memoryYearCount: 0, memoryGroups: [], memoryContentMounts: {}, periodContentMounts: {}, memoryLoading: true, memoryLoadFailed: false, memoryHasLoaded: false, syncStatusVisible: false, syncStatusText: '', syncStatusMounted: false, syncStatusPhase: 'closed' },

  // 欢乐时光月份卡的展开选择（issue #109）：页面内存按月份键记「用户点过卡头」的月份，
  // 值为 memoryMonthGroups.EXPANDED / COLLAPSED；尚无选择时仅首月默认展开。
  // 不写本地存储，小程序重启后自然恢复默认
  memoryMonthChoices: {},
  periodMonthChoices: {},
  periodYearChoices: {},
  _renderedToday: '',
  _pendingSegment: '',

  // 全应用共用一份 Room 记录（#194）：加载时订阅、卸载时退订，订阅回调只更新渲染数据
  onLoad() {
    this._unsubscribeRecords = roomRecordsSync.subscribe((state, change) => this.renderRecords(state, change))
  },

  onUnload() {
    if (this._unsubscribeRecords) this._unsubscribeRecords()
    syncPill(this).clear()
  },

  onShow() {
    // 本页没有弹层：别的页面在弹层开着时被卸载留下的隐藏 tabBar，在这里交还
    restoreTabBarOnShow(this)
    this.consumeSegmentIntent()
    // 先请共享记录加载：它先按本机当前的房间码核对归属，换了 Room 就先清空。
    // 无变化的再次显示不多发一份分组（#224）。
    const loaded = this.loadRecords()
    this.renderRecords(roomRecordsSync.getState())
    return loaded
  },

  onPullDownRefresh() {
    this.setData({ refreshing: true })
    const task = this.loadRecords()
    const stop = () => {
      this.setData({ refreshing: false })
      if (typeof wx.stopPullDownRefresh === 'function') wx.stopPullDownRefresh()
    }
    return Promise.resolve(task).then(stop, stop)
  },

  consumeSegmentIntent() {
    const segment = recordPageSync.consumeRecordTabSegmentIntent()
    if (segment) this.showSegment(segment)
  },

  showSegment(segment) {
    if (segment !== 'period' && segment !== 'memory') return
    if (segment === this.data.segment) return
    this.setData(segmentPatch(this.data, segment))
  },

  // 两个分段渲染同一份共享记录，切换分段不读取
  selectSegment(e) {
    if (this.data.pageHidden) return
    this.showSegment(e.currentTarget.dataset.segment)
  },

  // 共享记录发布的记录变化（编辑页保存/删除成功后交给它的那一次，#195）：落到被改动记录所属分段、
  // 展开保存结果所在月份；可见时同行渲染，隐藏时留到下次显示一起补上
  landOnRecordChange(change) {
    if (change.collection === 'memories') {
      // 保存后自动展开（issue #109）：新增/修改把记录所在月份设为展开，
      // 按月份键记进页面内存，之后的渲染里保持展开；删除（record 只有 _id）不改展开状态
      if ((change.mode === 'add' || change.mode === 'update') && change.record.date) {
        this.memoryMonthChoices = {
          ...this.memoryMonthChoices,
          [memoryMonthGroups.monthKey(change.record.date)]: memoryMonthGroups.EXPANDED
        }
      }
      return { segment: 'memory' }
    }
    if ((change.mode === 'add' || change.mode === 'update') && change.record.startDate) {
      this.periodMonthChoices = { ...this.periodMonthChoices, [change.record.startDate.slice(0, 7)]: true }
      this.periodYearChoices = { ...this.periodYearChoices, [change.record.startDate.slice(0, 4)]: true }
    }
    return { segment: 'period' }
  },

  // 显示、下拉和重试都只请共享记录加载一次（两类各读一次，与在途的加载合并）。提示只依据这次加载返回的结果
  loadRecords() {
    return roomRecordsSync.load().then(result => {
      this.presentLoadResult(result)
      return result
    })
  },

  // 两个分段的重试（失败画面与行内重试行）都请共享记录加载一次
  loadData() {
    if (this.data.pageHidden || this.data.segment !== 'period') return
    return this.loadRecords()
  },

  loadMemoryData() {
    if (this.data.pageHidden || this.data.segment !== 'memory') return
    return this.loadRecords()
  },

  // 弹窗、toast 和跳转只由调用了这次加载、且仍在前台的页面执行：隐藏的页面不提示；一次加载被显示、下拉、重试
  // 或首页共用时只提示一次。呈现方式由 roomAccessOutcome 决定，行内的那几种由分段的失败画面和行内重试表达
  presentLoadResult(result) {
    if (!result || !result.outcome || this.data.pageHidden) return
    if (!roomRecordsSync.claimPrompt(result)) return
    wxPrompts.present(roomAccessOutcome.presentRoomAccessFailure(result.outcome, 'list'), {
      // 分段的失败画面与行内重试已随订阅渲染
      showInline: () => {}
    })
  },

  // 两个分段渲染共享记录：已同步的集合直接显示；未同步的不显示空态，给失败画面与重试，手里已保存的记录照常列出，
  // 经期条数和平均值显示占位；曾同步、最近一次刷新失败的保留列表并给行内重试。
  // 两类分组独立重画，记录作者随同一次渲染给出；
  // 点按入口按 id 回读共享记录，不从页面保存另一份记录副本
  renderRecords(state, { recordChange = null } = {}) {
    if (recordChange) {
      const landing = this.landOnRecordChange(recordChange)
      this._pendingSegment = landing.segment
    }
    const { periods, memories } = state.collections
    // 普通变更等 onShow 补画（#224），但换房或失权清空的旧内容不等页面再次可见。
    const cleared = !state.hasLoadedRecords && !periods.records.length && !memories.records.length &&
      (this.data.periodCount || this.data.memoryCount || this.data.hasLoaded || this.data.memoryHasLoaded)
    if (this.data.pageHidden && !cleared) return
    const today = util.formatDate(new Date())
    // 共享记录只在数据变化时替换列表。弱引用识别已画过的数组，不持有记录或副本。
    const redraw = this._renderedToday !== today || this._renderedPaired !== state.roomPaired
    const drawPeriods = redraw || this._pendingSegment === 'period' || this.data.hasLoaded !== periods.synced || !this._renderedLists.has(periods.records)
    const drawMemories = redraw || this._pendingSegment === 'memory' || !this._renderedLists.has(memories.records)
    const update = {
      ...segmentState(state, 'periods', { loading: 'loading', loaded: 'hasLoaded', failed: 'loadFailed' }),
      ...segmentState(state, 'memories', { loading: 'memoryLoading', loaded: 'memoryHasLoaded', failed: 'memoryLoadFailed' })
    }
    if (this._pendingSegment) {
      if (this._pendingSegment !== this.data.segment) Object.assign(update, segmentPatch(this.data, this._pendingSegment))
      this._pendingSegment = ''
    }
    if (drawPeriods) Object.assign(update, this.periodProjection(state, today))
    if (drawMemories) Object.assign(update, this.memoryProjection(state, today))
    if (cleared) {
      this.periodYearChoices = {}
      this.periodMonthChoices = {}
      this.memoryMonthChoices = {}
      update.periodContentMounts = {}
      update.memoryContentMounts = {}
      update.keepPeriodPanel = false
      update.keepMemoryPanel = false
    }
    const patch = changedFields(this.data, update)
    if (Object.keys(patch).length) this.setData(patch)
    if (drawPeriods || drawMemories) {
      this._renderedLists = new WeakSet([periods.records, memories.records])
      this._renderedPaired = state.roomPaired
      this._renderedToday = today
    }
    if (state.pill) this.showSyncStatus(state.pill.text, state.pill)
    else this.hideSyncStatus()
  },

  periodProjection(state, today) {
    const quickEntry = buildPeriodQuickEntry(state.collections.periods.records, {
      today,
      periodsSynced: state.collections.periods.synced,
      roomPaired: state.roomPaired
    })
    return {
      ...periodStats(state.collections.periods),
      periodCount: state.collections.periods.records.length,
      periodGroups: buildPeriodGroups(state.collections.periods.records, {
        today, paired: state.roomPaired, monthChoices: this.periodMonthChoices, yearChoices: this.periodYearChoices
      }),
      periodQuickLabel: quickEntry.label,
      periodQuickMode: quickEntry.mode,
      periodQuickAriaLabel: quickEntry.ariaLabel,
      predictionThresholdText: cycle.buildPredictionThresholdText(state.collections.periods.records)
    }
  },

  memoryProjection(state, today) {
    const memories = state.collections.memories.records
      .map(memory => withAuthorLabel(memory, state.roomPaired))
    const groups = memoryMonthGroups.buildMemoryMonthGroups(memories, { today })
    // 删空或移空某月后同步清理页面内存里已不存在月份的旧展开键，避免误将剩余月份全部锁在收起态。
    this.memoryMonthChoices = memoryMonthGroups.pruneMemoryMonthChoices(this.memoryMonthChoices, groups)
    // 欢乐时光月份分组：展开状态由页面内存选择推导；外层 0fr / 1fr 网格常驻，
    // 默认展开或首次点开的月份挂载记录行，访问过的月份由页面稀疏映射保留（#286）。
    const memoryContentMounts = preservedMemoryMounts(this.data)
    return {
      ...(memoryContentMounts ? { memoryContentMounts } : {}),
      memoryCount: memories.length,
      memoryYearCount: memories.filter(record => record.date.slice(0, 4) === today.slice(0, 4)).length,
      memoryGroups: memoryMonthGroups.applyMemoryMonthExpansion(groups, this.memoryMonthChoices)
    }
  },

  addPeriod() {
    if (this.data.pageHidden || this.data.segment !== 'period') return
    const state = roomRecordsSync.readCurrentRoom()
    const periods = state.collections.periods.records
    const today = util.formatDate(new Date())
    const quickEntry = buildPeriodQuickEntry(periods, { today, periodsSynced: state.collections.periods.synced, roomPaired: state.roomPaired })
    let entry = quickEntry.action
    if (quickEntry.mode === 'complete') {
      const decision = periodCoverage.decidePeriodRecordForDate(periods, today, { today })
      const record = findRecordById('periods', decision.record && (decision.record._id || decision.record.id))
      if (!record) return
      entry = {
        url: recordEditRoute.buildPeriodEditUrl(withAuthorLabel(record, state.roomPaired), { intent: 'complete', today })
      }
    }
    wx.navigateTo({ url: entry.url })
  },

  togglePeriodYear(e) {
    if (this.data.segment !== 'period' || this.data.pageHidden) return
    roomRecordsSync.readCurrentRoom()
    const key = e.currentTarget.dataset.key
    const yearIndex = this.data.periodGroups.findIndex(group => group.key === key)
    if (yearIndex < 0) return
    const year = this.data.periodGroups[yearIndex]
    this.periodYearChoices = { ...this.periodYearChoices, [key]: !year.expanded }
    this.setData({
      periodContentMounts: { ...this.data.periodContentMounts, [key]: true },
      ...periodFoldPatch(`periodGroups[${yearIndex}]`, year.title, !year.expanded)
    })
  },

  togglePeriodMonth(e) {
    if (this.data.segment !== 'period' || this.data.pageHidden) return
    roomRecordsSync.readCurrentRoom()
    const key = e.currentTarget.dataset.key
    const yearIndex = this.data.periodGroups.findIndex(year => year.expanded && year.months.some(group => group.key === key))
    if (yearIndex < 0) return
    const year = this.data.periodGroups[yearIndex]
    const monthIndex = year.months.findIndex(group => group.key === key)
    const month = year.months[monthIndex]
    this.periodMonthChoices = { ...this.periodMonthChoices, [key]: !month.expanded }
    const root = `periodGroups[${yearIndex}].months[${monthIndex}]`
    this.setData({
      periodContentMounts: { ...this.data.periodContentMounts, [key]: true },
      ...periodFoldPatch(root, year.title + month.title, !month.expanded)
    })
  },

  editPeriod(e) {
    if (this.data.segment !== 'period' || this.data.pageHidden) return
    const record = findRecordById('periods', e.currentTarget.dataset.id)
    if (!record) return
    if (this.periodYearChoices[record.startDate.slice(0, 4)] === false ||
        this.periodMonthChoices[record.startDate.slice(0, 7)] === false) return
    wx.navigateTo({ url: recordEditRoute.buildPeriodEditUrl(withAuthorLabel(record, roomRecordsSync.getState().roomPaired)) })
  },

  addMemory() {
    if (this.data.pageHidden || this.data.segment !== 'memory') return
    const today = util.formatDate(new Date())
    wx.navigateTo({ url: recordEditRoute.buildMemoryEditUrl({ date: today }) })
  },

  editMemory(e) {
    if (this.data.segment !== 'memory' || this.data.pageHidden) return
    // 页面不持有记录副本：按行里的 id 从共享记录取被点的那条（#224）。
    const record = findRecordById('memories', e.currentTarget.dataset.id)
    if (!record) return
    const key = memoryMonthGroups.monthKey(record.date)
    if (!this.data.memoryGroups.some(group => group.key === key && group.expanded)) return
    wx.navigateTo({ url: recordEditRoute.buildMemoryEditUrl(withAuthorLabel(record, roomRecordsSync.getState().roomPaired)) })
  },

  // 点月份卡头：切换该月展开/收起，不跳转；网格过渡由模板类与共享时长驱动。
  // 手动选择记进页面内存，重载/切分段后仍保留；不写本地存储
  toggleMonth(e) {
    if (this.data.segment !== 'memory' || this.data.pageHidden) return
    roomRecordsSync.readCurrentRoom()
    const key = e.currentTarget.dataset.key
    const index = this.data.memoryGroups.findIndex(group => group.key === key)
    if (index < 0) return
    const target = this.data.memoryGroups[index]
    this.memoryMonthChoices = {
      ...this.memoryMonthChoices,
      [key]: target.expanded ? memoryMonthGroups.COLLAPSED : memoryMonthGroups.EXPANDED
    }
    const nextGroups = memoryMonthGroups.applyMemoryMonthExpansion(this.data.memoryGroups, this.memoryMonthChoices)
    const memoryContentMounts = { ...this.data.memoryContentMounts, [key]: true }
    for (const group of this.data.memoryGroups) {
      if (group.expanded) memoryContentMounts[group.key] = true
    }
    const patch = { memoryContentMounts }
    nextGroups.forEach((next, nextIndex) => {
      const current = this.data.memoryGroups[nextIndex]
      if (current.expanded === next.expanded && current.ariaLabel === next.ariaLabel) return
      const root = `memoryGroups[${nextIndex}]`
      patch[`${root}.expanded`] = next.expanded
      patch[`${root}.ariaLabel`] = next.ariaLabel
    })
    this.setData(patch)
  },

  showSyncStatus(text, options = {}) {
    syncPill(this).show(text, options)
  },

  hideSyncStatus() {
    syncPill(this).hide()
  }
}))

function segmentPatch(data, segment) {
  const patch = { segment, segmentMotion: data.segmentMotion === 'a' ? 'b' : 'a' }
  // 切出时保留已显示的列表，未访问的分段、月份仍延迟挂载。经期卸载仅为收起动画暂留的行。
  if (segment === 'memory') {
    if (data.periodCount && !data.loading && !data.keepPeriodPanel) patch.keepPeriodPanel = true
    if (Object.keys(data.periodContentMounts).length) patch.periodContentMounts = {}
  } else if (data.memoryCount && !data.keepMemoryPanel) {
    patch.keepMemoryPanel = true
  }
  return patch
}

function preservedMemoryMounts(data) {
  const current = data.memoryContentMounts || {}
  const keys = new Set(Object.keys(current))
  for (const group of data.memoryGroups || []) {
    if (group.expanded) keys.add(group.key)
  }
  if (keys.size === Object.keys(current).length) return null
  return Object.fromEntries([...keys].map(key => [key, true]))
}

function changedFields(data, update) {
  return Object.fromEntries(Object.entries(update).filter(([key, value]) => !Object.is(data[key], value)))
}

// 一个分段的状态：首次加载中画骨架；未同步的分段遇到任何一次加载（重试、下拉、显示时的刷新）也画骨架，另一段已同步
// 让这次加载静默时，被点的重试仍看得见在读（决定 23）。没有加载在跑时，未同步（读取失败，或 Room 被拦下）给失败画面
// 与重试；已同步、最近一次刷新失败的给行内重试并保留列表
function segmentState(state, collection, keys) {
  const { synced } = state.collections[collection]
  const loading = state.loading || (!synced && state.refreshing)
  return {
    [keys.loading]: loading,
    [keys.loaded]: synced,
    [keys.failed]: !loading && (!synced || state.failedCollections.includes(collection))
  }
}

// 周期概览只按已同步的经期计算：未同步时平均值留空，模板显示占位（--）。
// 按最近最多 6 次已完成时长中位数取值时标题为「通常持续」，回退已完成记录算术均值或无可靠统计时为「平均持续」。
function periodStats({ records, synced }) {
  if (!synced) return { avgCycle: null, avgDuration: null, durationLabel: '平均持续' }
  const prediction = cycle.predictNextPeriod(records)
  // 预测持续时长落在五天默认档时不冒充已知统计，只退回已完成记录的平均
  const usesTypicalDuration = prediction.canPredict && prediction.durationSource !== 'default' && prediction.avgDuration > 0
  return {
    avgCycle: prediction.canPredict ? prediction.avgCycle : null,
    avgDuration: usesTypicalDuration ? prediction.avgDuration : calculateAverageDuration(records),
    durationLabel: usesTypicalDuration ? '通常持续' : '平均持续'
  }
}

function periodFold(title, expanded) {
  const toggleLabel = expanded ? '收起' : '展开'
  return { expanded, toggleLabel, ariaLabel: `${title}，${expanded ? '已展开' : '已收起'}，${toggleLabel}经期记录` }
}

// 收展只改命中的标题，不重新排序、装饰记录或计算月尺。
function periodFoldPatch(root, title, expanded) {
  return Object.fromEntries(Object.entries(periodFold(title, expanded)).map(([key, value]) => [`${root}.${key}`, value]))
}

// 按开始日稳定倒序；跨月记录只按开始年月出现一次。
function buildPeriodGroups(records, { monthChoices, yearChoices, today, paired }) {
  const periods = [...records].sort((a, b) => b.startDate.localeCompare(a.startDate))
  const years = []
  for (const record of periods) {
    const key = record.startDate.slice(0, 7)
    const yearKey = key.slice(0, 4)
    let year = years[years.length - 1]
    if (!year || year.key !== yearKey) {
      const title = `${yearKey}年`
      year = { key: yearKey, title, ...periodFold(title, yearChoices[yearKey] !== false), months: [] }
      years.push(year)
    }
    let month = year.months[year.months.length - 1]
    if (!month || month.key !== key) {
      const monthNumber = Number(key.slice(5))
      const title = `${monthNumber}月`
      month = {
        key, title, ...periodFold(year.title + title, monthChoices[key] !== false), count: 0,
        days: util.getDaysInMonth(Number(yearKey), monthNumber - 1),
        records: []
      }
      year.months.push(month)
    }
    month.count += 1
    month.countText = util.formatQuantity(month.count, '条')
    month.records.push(periodRow(record, month, today, paired))
  }
  return years
}

function periodRow(record, month, today, paired) {
  const projectedRange = periodCoverage.projectPeriodRange(record, today)
  const { status, dateLabel, durationText, rangeSummary, flowLabel, symptomLabels } =
    cycle.decoratePeriod(record, { today, projectedRange })
  const authorLabel = cycle.recordAuthorLabel(record, { paired })
  return {
    _id: record._id, status, dateLabel, durationText, flowLabel, symptomLabels,
    rangeSummary: [rangeSummary, status === 'known-end' && durationText, authorLabel, cycle.recordNoteSummary(record.note)]
      .filter(Boolean).join('，'),
    note: record.note || '',
    ...(authorLabel ? { authorLabel } : {}),
    ruler: projectedRange && {
      first: Number(projectedRange.startDate.slice(8)),
      last: projectedRange.endDate.slice(0, 7) === month.key ? Number(projectedRange.endDate.slice(8)) : month.days
    }
  }
}

function findRecordById(collection, id) {
  if (!id) return null
  return roomRecordsSync.readCurrentRoom().collections[collection].records
    .find(record => (record._id || record.id) === id) || null
}

// 记录作者随列表的同一次渲染给出：共享记录的配对状态是已配对时带「我记的 / TA 记的」，未配对或状态未知时不带
function withAuthorLabel(record, paired) {
  const authorLabel = cycle.recordAuthorLabel(record, { paired })
  return authorLabel ? { ...record, authorLabel } : record
}

function calculateAverageDuration(periods = []) {
  const durations = periods
    .map(cycle.getPeriodDuration)
    .filter(duration => duration > 0)

  if (!durations.length) return null
  const total = durations.reduce((sum, duration) => sum + duration, 0)
  return Math.round(total / durations.length)
}
