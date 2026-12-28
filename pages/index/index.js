const util = require('../../utils/util')
const recordPresentation = require('../../utils/recordPresentation')
const roomRecordsSync = require('../../utils/roomRecordsSync')
const roomAccessOutcome = require('../../utils/roomAccessOutcome')
const wxPrompts = require('../../utils/wxPrompts')
const recordCommands = require('../../utils/recordCommands')
const recordEditRoute = require('../../utils/recordEditRoute')
const { buildHomeCalendarState, buildDaySelection, JUMP_YEAR_MIN, JUMP_YEAR_MAX } = require('../../utils/homeCalendarState')
const { computeCalendarRowHeight } = require('../../utils/calendarRowHeight')
const safeArea = require('../../utils/safeArea')
const { getViewportMetrics } = require('../../utils/wxWindow')
const { copyTextToClipboard, readCalendarDensity } = require('../../utils/wxPlatform')
const roomPresence = require('../../utils/roomPresence')
const roomSession = require('../../utils/room')
const { buildRoomShareCard, canInviteToRoom } = require('../../utils/roomShare')
const { withPageVisibility } = require('../../utils/pageVisibility')
const {
  probeReducedMotion,
  restoreTabBarOnShow
} = require('../../utils/sheetLifecycle')
const { syncPill } = require('../../utils/syncPill')
const { homepageSheetData, homepageSheets } = require('./homepageSheets')
const { createDateDial, renderDialSilkImage } = require('./dateDial')
const { vinylCursor } = require('./monthlyVinyl')

// issue #155：信息弹层按显示的内容命名。遮罩读「关闭」加这个名称，面板以它作对话框名。
const INFO_SHEET_NAMES = { legend: '日历图例', prediction: '预测说明', recap: '本月小结' }
// issue #165：翻月滑入的时长，与 app.wxss 的 --duration-enter 同值；这段时间内同方向再翻算接续。
// tests/index-page.test.js 从 app.wxss 读出这个 token 卡住接续的边界，两边只改一处会失配
const CALENDAR_FLIP_MS = 240
// issue #332：选日单折流光扫光的时长，与 app.wxss 的 --duration-emphasis 同值；到点清理页面级扫光记号。
const PERIOD_SHEEN_MS = 600
const INITIAL_VIEW_DATE = new Date()
const INITIAL_HOME_STATE = buildHomeCalendarState({
  year: INITIAL_VIEW_DATE.getFullYear(),
  month: INITIAL_VIEW_DATE.getMonth(),
  today: util.formatDate(INITIAL_VIEW_DATE)
})
const DEFAULT_PAGE_VIEWPORT = { viewportWidth: 390, viewportHeight: 761 }
// 原生圆盘数字走 --font-size-month-title (44rpx) 与 --font-numeric（字高约 0.67em）。
// 按实际 dialSizePx 与视口宽度反算缩放倍数，使滚动或降级切换原生数字时字高与画布丝线数字一致。
const DIAL_NUMBER_FONT_RPX = 44
const DIAL_NUMBER_CAP_RATIO = 0.67
const DIAL_NUMBER_TARGET_RATIO = 0.375

function readPageViewport() {
  // 拿不到窗口时用 390 宽、去掉底栏后的常见页高
  return getViewportMetrics() || { ...DEFAULT_PAGE_VIEWPORT }
}

// 行高与清爽密度是否合并信息行只从 utils/calendarRowHeight.js 的几何账本一次求出（issue #153）
function calendarGeometry({ viewport = DEFAULT_PAGE_VIEWPORT, days, density, navBarHeightPx, showPartnerWelcome = false, showRefreshRetry = false }) {
  const row = computeCalendarRowHeight({
    viewportWidth: viewport.viewportWidth,
    viewportHeight: viewport.viewportHeight,
    navBarHeightPx,
    density: density === 'full' ? 'full' : 'compact',
    days,
    showPartnerWelcome,
    showRefreshRetry
  })
  const baseFontPx = DIAL_NUMBER_FONT_RPX * (viewport.viewportWidth || DEFAULT_PAGE_VIEWPORT.viewportWidth) / 750
  const dialNativeScale = baseFontPx > 0
    ? Number((row.dialSizePx * DIAL_NUMBER_TARGET_RATIO / (baseFontPx * DIAL_NUMBER_CAP_RATIO)).toFixed(3))
    : 2
  return {
    calendarRowHeightPx: row.heightPx, calendarInfoMerged: row.infoMerged,
    dialSizePx: row.dialSizePx, dialGapPx: row.dialGapPx, dialNativeScale,
    reviewThreadLimit: row.reviewThreadLimit
  }
}

const DAY_CELL_TEMPLATE_FIELDS = new Set([
  'ariaLabel', 'date', 'day', 'holidayName', 'holidayShortName', 'isEmpty', 'isHoliday', 'isMemory', 'isPeriod',
  'isPredict', 'isToday', 'isWorkday', 'lunarCellText', 'memoryCountLabel', 'periodFold', 'periodOpenEnd', 'periodSegment', 'periodUnknownEnd', 'periodWrapIn', 'periodWrapOut'
])

function calendarRenderState(state) {
  const render = {
    ...state,
    days: state.days.map(day => Object.fromEntries(Object.entries(day).filter(([key]) => DAY_CELL_TEMPLATE_FIELDS.has(key))))
  }
  delete render.dayDetailsByDate
  delete render.reviewDates
  delete render.monthlyRecap
  delete render.periodQuickAction
  delete render.memoryQuickAction
  delete render.legendItems
  delete render.periodBandSample
  return render
}

function canShowLocalRecords(state, roomCode, retrying = false) {
  const retryable = state.blockedOutcome ? state.blockedOutcome.kind === 'retryable-failure' : retrying
  return !state.hasLoadedRecords && Boolean(roomCode) && retryable
    && Object.values(state.collections).some(collection => collection.records.length > 0)
}

function infoSheetContent(mode, extra = {}) {
  return { monthlyRecap: null, ...extra, infoSheetMode: mode, infoSheetName: INFO_SHEET_NAMES[mode] }
}

// 旧首页帧的事件可能与小结挂载同拍到达。离场已撤去正文，直到卸载仍要挡住背景。
function recapMounted(data) {
  return data.infoSheetMounted && data.infoSheetMode === 'recap'
}

function acceptsPanelTap(phase, content, event) {
  if (phase !== 'open' || !content) return false
  const revision = event.currentTarget.dataset.revision
  return revision === undefined || Number(revision) === content.revision
}

const homePage = withPageVisibility({
  _panelRevision: 0,
  _copyRecapToken: 0,
  // null 表示跟随今天；短月只截短实际落点，不改目标日号。
  _targetDay: null,
  // 自动落点不算一次点按；只有明确选过的日期可以再点打开。
  _explicitDate: '',
  _dayDetailsByDate: INITIAL_HOME_STATE.dayDetailsByDate,
  _reviewDates: INITIAL_HOME_STATE.reviewDates,
  _periodQuickAction: INITIAL_HOME_STATE.periodQuickAction,
  _memoryQuickAction: INITIAL_HOME_STATE.memoryQuickAction,
  _hasPrediction: INITIAL_HOME_STATE.days.some(day => day.isPredict),
  // 正在播的那段翻月滑入 { direction, startedAt }（issue #165）；挂在格子层上的类名记号是 data.calendarFlip
  _flipRun: null,
  // 选日单折流光扫光的计时器与代际守卫（issue #332）
  _periodSheenTimer: null,
  _periodSheenSeq: 0,
  _periodSheenDate: '',
  // 首次 onShow 没有弹层且 tabBar 已恢复时量一次；此后所有日历提交共用这份视口（#239）
  _pageViewport: null,
  _unloaded: false,

  data: {
    safeTop: safeArea.getSafeTop(),
    safeBottom: safeArea.getSafeBottom(),
    navBarHeight: safeArea.getNavBarHeight(),
    capsuleRight: safeArea.getCapsuleRightInset(),
    ...safeArea.getNavTitlePadding('home'),
    year: INITIAL_VIEW_DATE.getFullYear(),
    month: INITIAL_VIEW_DATE.getMonth(),
    weekDays: ['日','一','二','三','四','五','六'],
    dialMarks: Array.from({ length: 31 }, (_, index) => index + 1),
    dialPainted: false,
    dialUnderHeader: false,
    dialSilkImage: renderDialSilkImage(INITIAL_HOME_STATE.dateDial.digits),
    jumpMonth: 0,
    ...buildJumpYearState(INITIAL_VIEW_DATE.getFullYear(), INITIAL_VIEW_DATE),
    ...monthNavState(INITIAL_VIEW_DATE.getFullYear(), INITIAL_VIEW_DATE.getMonth()),
    ...homepageSheetData(),
    calendarDensity: 'compact',
    roomPaired: false,
    calendarReducedMotion: false,
    // 翻月方向记号（next-a/next-b/prev-a/prev-b）挂在 .calendar-days 上，空串即不滑动（issue #165）
    calendarFlip: '',
    calendarRedirect: false,
    pageHidden: false,
    // 一次性状态强调（today-a/today-b/predict-a/predict-b/sheen），只跟着触发它的那次提交（issue #165、#332）
    calendarEmphasis: '',
    // 记录反馈：日期 → memory / period / both，只跟着那次变化的日历提交，首页隐藏时收掉（issue #167、#222）
    recordFeedback: {},
    ...calendarRenderState(INITIAL_HOME_STATE),
    // 图例和经期色带样本是常量，只随初始 data 提供；日历提交不重复携带（#240）。
    legendItems: INITIAL_HOME_STATE.legendItems,
    periodBandSample: INITIAL_HOME_STATE.periodBandSample,
    ...calendarGeometry({
      days: INITIAL_HOME_STATE.days,
      density: 'compact',
      navBarHeightPx: safeArea.getNavBarHeight()
    }),
    infoSheetMode: '',
    infoSheetName: '',
    monthlyRecap: null,
    recapEntryRevision: 0,
    daySheetMode: 'actions',
    dayDetailFade: false,
    dayActionBusy: false,
    selectedDate: '',
    selectedDateLabel: '',
    selectedDaySummary: '',
    selectedDayActionLabel: '',
    selectedDayAriaLabel: '',
    selectedDateSubtitle: '',
    selectedDateIsFuture: false,
    selectedDayDetail: null,
    loading: true,
    refreshing: false,
    hasLoadedHomeData: false,
    refreshRetryVisible: false,
    refreshRetryText: '',
    refreshRetryLabel: '',
    syncStatusVisible: false,
    syncStatusText: '',
    syncStatusMounted: false,
    syncStatusPhase: 'closed',
    noRoom: false,
    roomStatus: '',
    partnerInvite: false,
    partnerWelcome: false,
    roomStatusTitle: '',
    roomStatusDesc: '',
    roomStatusActionText: '',
    roomStatusAction: ''
  },

  onLoad() {
    this._unloaded = false
    this.refreshReducedMotion()
    this.syncRoomSharing(false)
    // 全应用共用一份 Room 记录（#193）：加载时订阅、卸载时退订，订阅回调只更新渲染数据。
    // 冷显示先保留骨架；已有快照或首次数据到达时才由 onShow / 订阅提交一次整月（#239）。
    this._unsubscribeRecords = roomRecordsSync.subscribe((state, change) => this.renderRecordsSync(state, change))
  },

  onShow(recordsState) {
    restoreTabBarOnShow(this)
    if (!this._pageViewport) this._pageViewport = readPageViewport()
    // 密度偏好在设置页切换；返回首页（tab onShow）时重读即刻生效，行高按新密度同一次重算。
    // 记录加载在这次调用里同步开始；配对状态随两份列表一起带回，不另查房间（#191）。
    const calendarDensity = readCalendarDensity()
    // 隔日回来时所有日期内容一起更新；同日静默刷新保留当前投影的反馈与动画。
    this.syncRoomSharing(this.data.partnerInvite && !roomPresence.isPartnerWelcomePending())
    const hasHomeData = recordsState.hasLoadedRecords || this.data.hasLoadedHomeData
      || canShowLocalRecords(recordsState, roomSession.getRoomCode())
    const revealSnapshot = !this.data.hasLoadedHomeData && hasHomeData
    const newRecordIds = revealSnapshot ? [] : roomRecordsSync.consumeNewRecordIds()
    // 首帧由投影采样；已有日历才需要在这里判断是否跨日。
    const today = this.data.hasLoadedHomeData ? util.formatDate(new Date()) : null
    const sameDay = today === this._calendarToday
    if (revealSnapshot) {
      // Launch 已预载好时，首个整月提交同时带上可见状态，不再先提交一帧隐藏日历（#239）。
      this.renderRecordsSync(recordsState, { calendarChanged: true, recordChange: null }, { calendarDensity })
    } else if (hasHomeData && (!sameDay || newRecordIds.length)) {
      this.applyHomeCalendarState({ today, newRecordIds }, { fields: { calendarDensity } })
    } else {
      this.commitCalendar(this.withCalendarGeometry({ calendarDensity }))
    }
    this.refreshReducedMotion()
    // 返回时可能并入保存前发起的下拉。等这次加载落地再丢弃身份，旧回调不清除下一次保存。
    const pending = this._returnFeedback
    const load = this.loadRecords('home-show')
    if (!pending) return load
    return load.finally(() => {
      if (this._returnFeedback === pending) this._returnFeedback = null
    })
  },

  onShareAppMessage() {
    const { roomStatus } = roomRecordsSync.readCurrentRoom()
    const roomCode = roomSession.getRoomCode()
    return buildRoomShareCard({
      roomCode: this._inviteRoomCode === roomCode && !roomPresence.isPartnerWelcomePending() ? roomCode : '',
      roomStatus
    })
  },

  syncRoomSharing(enabled) {
    if (this.data.pageHidden) return
    if (this._shareMenuEnabled === enabled) return
    this._shareMenuEnabled = enabled
    if (enabled) wx.showShareMenu({ menus: ['shareAppMessage'] })
    else wx.hideShareMenu()
  },

  // 首页发起的每次加载都经这里，前台还是静默刷新由共享记录自己判断（#193）
  loadRecords(source) {
    return roomRecordsSync.load(source).then(result => {
      this.presentLoadResult(result)
      return result
    })
  },

  // 提示只依据这次加载返回的结果，且只在首页仍在前台时给。创建者 waiting → paired 与加入者共用
  // 同一个一次性欢迎标记，首页不再弹「TA 已加入」toast；设置页仍保留自己的提示。加载回来时首页已被切走或盖住，
  // 就既不标记也不把这次变化记为已见，下次首页显示时的加载再带回它、再展示欢迎。显示、下拉、重试共用一次在途
  // 加载时由 claimPrompt 只处理一次。
  presentLoadResult(result) {
    if (!result || !result.roomStatus || this.data.pageHidden) return
    if (!roomRecordsSync.claimPrompt(result)) return
    if (roomPresence.rememberRoomStatus(result.roomStatus)) {
      this.revealPendingPartnerWelcome()
    } else if (result.roomStatus === 'waiting' && !this.data.partnerInvite) {
      // 这次读取已确认重新进入等待，先前尚未显示的欢迎随之失效。
      if (this.updateInvitation(result.roomStatus)) {
        this.commitCalendar(this.withCalendarGeometry({ partnerInvite: true, partnerWelcome: false }))
      }
    }
  },

  updateInvitation(roomStatus) {
    // 设置已确认配对时，旧的等待快照不能在静默刷新途中或失败后重新开放邀请。
    const waiting = roomStatus === 'waiting' && !roomPresence.isPartnerWelcomePending()
    const roomCode = waiting ? roomSession.getRoomCode() : ''
    this._inviteRoomCode = canInviteToRoom({ roomCode, roomStatus }) ? roomCode : ''
    this.syncRoomSharing(Boolean(this._inviteRoomCode))
    return Boolean(this._inviteRoomCode)
  },

  // 一次性配对欢迎（issue #149）：日历能显示时才挂上欢迎条，行高同一次 setData 计入它；
  // 渲染回调确认欢迎条已提交到视图层后才记为看过。骨架屏、失败或未绑定画面时保持待显示。
  revealPendingPartnerWelcome() {
    if (this.data.pageHidden || this.data.partnerWelcome || this.data.roomStatus === 'waiting' || !this.data.hasLoadedHomeData || this.data.noRoom) return
    if (roomRecordsSync.getState().awaitingListedStatus || !roomPresence.isPartnerWelcomePending()) return
    this.commitCalendar(
      this.withCalendarGeometry({ partnerWelcome: true, partnerInvite: false }),
      () => {
        roomPresence.markPartnerWelcomeSeen()
        this._partnerWelcomeSeen = true
      }
    )
  },

  // 欢迎条只陪第一次显示它的那次停留：已经看过的欢迎条在首页隐藏时收起（画面不可见，不跳动），
  // 再回到首页时不再出现，行高同一次 setData 去掉它
  dismissSeenPartnerWelcome() {
    if (!this.data.partnerWelcome || !this._partnerWelcomeSeen) return
    this._partnerWelcomeSeen = false
    this.commitCalendar(this.withCalendarGeometry({
      partnerWelcome: false,
      partnerInvite: Boolean(this._inviteRoomCode)
    }))
  },

  // 日历几何的唯一出口（issue #153、#272）：改动日期格、密度、顶栏、欢迎条或行内重试行的 setData
  // 都经这里，用改动后的数据一次求出行高与是否合并信息行，与这些改动同一次提交
  withCalendarGeometry(patch) {
    const next = { ...this.data, ...patch }
    return {
      ...patch,
      ...calendarGeometry({
        viewport: this._pageViewport || DEFAULT_PAGE_VIEWPORT,
        days: next.days,
        density: next.calendarDensity,
        navBarHeightPx: next.navBarHeight,
        showPartnerWelcome: next.partnerWelcome || next.partnerInvite,
        showRefreshRetry: next.refreshRetryVisible
      })
    }
  },

  onReady() {
    this._dialReady = true
    this.refreshReducedMotion()
  },

  dialSilkPatch(digits = this.data.dateDial && this.data.dateDial.digits) {
    if (!digits) return {}
    const dialSilkImage = renderDialSilkImage(digits)
    return dialSilkImage !== this.data.dialSilkImage ? { dialSilkImage } : {}
  },

  commitCalendar(patch, afterRender) {
    if (patch.hasLoadedHomeData === false || patch.calendarReducedMotion) Object.assign(patch, this.releaseDateDial({ syncSilk: false }))
    const nextDigits = (patch.dateDial && patch.dateDial.digits) || (this.data.dateDial && this.data.dateDial.digits)
    const nextDialPainted = Object.prototype.hasOwnProperty.call(patch, 'dialPainted') ? patch.dialPainted : this.data.dialPainted
    if (!nextDialPainted) Object.assign(patch, this.dialSilkPatch(nextDigits))
    this.setData(patch, () => {
      if (afterRender) afterRender()
      this.syncDateDial()
    })
  },

  releaseDateDial({ syncSilk = true } = {}) {
    this._dialQuery = null
    if (this._dial) this._dial.stop()
    this._dial = null
    return {
      ...(this.data.dialPainted ? { dialPainted: false } : {}),
      ...(syncSilk ? this.dialSilkPatch() : {})
    }
  },

  onPageScroll({ scrollTop }) {
    // 微信原生画布可能穿过吸顶月份。仅在圆盘越过吸顶边界时切换一次，滚动中不逐帧下发数据。
    // 丝线数字从盘面约 20% 处开始。按最小盘径提前留出缓冲，避免轻微滑动时闪烁。
    const dialUnderHeader = scrollTop > 16
    if (this.data.dialUnderHeader === dialUnderHeader) return
    if (dialUnderHeader) {
      // 保留空画布跟随滚动。先切到同源 SVG 丝线层再在渲染回调清空画布，避免下滑闪白或露空。
      this._dialQuery = null
      if (this._dial) this._dial.stop()
      this.setData({ dialUnderHeader, dialPainted: false, ...this.dialSilkPatch() }, () => {
        if (this._dial && this.data.dialUnderHeader) this._dial.clear()
      })
    } else this.setData({ dialUnderHeader }, () => this.syncDateDial())
  },

  syncDateDial() {
    const { hasLoadedHomeData, pageHidden, pageObscured, noRoom, calendarReducedMotion, dialSizePx } = this.data
    if (!this._dialReady || !hasLoadedHomeData || pageHidden || pageObscured || this.data.dialUnderHeader || noRoom || calendarReducedMotion || this._dialFailed) return
    const fallback = () => {
      this._dialFailed = true
      const reset = this.releaseDateDial()
      if (Object.keys(reset).length) this.setData(reset)
    }
    try {
      if (this._dial) {
        this._dial.show(this.data.dateDial.digits, dialSizePx)
        if (!this.data.dialPainted) this.setData({ dialPainted: true })
        return
      }
      if (!wx.createSelectorQuery || this._dialQuery) return
      const request = this._dialQuery = {}
      wx.createSelectorQuery().in(this).select('.dial-canvas').fields({ node: true, size: true }).exec(result => {
        if (this._dialQuery !== request) return
        this._dialQuery = null
        const node = result && result[0] && result[0].node
        if (!node) return fallback()
        try {
          this._dial = createDateDial(node, this._pageViewport.pixelRatio || 1, fallback)
          this._dial.show(this.data.dateDial.digits, this.data.dialSizePx)
          if (!this.data.dialPainted) this.setData({ dialPainted: true })
        } catch (error) {
          fallback()
        }
      })
    } catch (error) {
      fallback()
    }
  },

  refreshReducedMotion() {
    probeReducedMotion(this, reducedMotion => {
      if (this.data.calendarReducedMotion !== reducedMotion) {
        const patch = { calendarReducedMotion: reducedMotion }
        if (reducedMotion) Object.assign(patch, this.cancelPeriodSheen())
        this.commitCalendar(patch)
      } else this.syncDateDial()
    })
  },

  renderRecordsSync(state, { calendarChanged, recordChange }, extraFields = {}) {
    const roomCode = roomSession.getRoomCode()
    const roomChanged = this._calendarRoomCode !== undefined && this._calendarRoomCode !== roomCode
    this._calendarRoomCode = roomCode
    const retryingLocal = !roomChanged && this.data.hasLoadedHomeData && this.data.refreshRetryVisible
    const showLocal = canShowLocalRecords(state, roomCode, retryingLocal)
    const hasHomeData = state.hasLoadedRecords || showLocal
    const blocked = state.blockedOutcome && !showLocal
    const invalidated = this.data.hasLoadedHomeData && (roomChanged || !hasHomeData)
    if (invalidated) {
      this.invalidateCopyRecap()
      syncPill(this).clear()
      if (!blocked) homepageSheets(this).dismiss({ all: true })
    }
    // 仍有同房已确认的本机记录时，首载失败留住行内重试；重试进行中也不换回骨架。
    const fields = {
      ...extraFields,
      // 换房清空与新房首载是两次通知，中间也只显示骨架。
      loading: !hasHomeData && !blocked,
      refreshing: state.refreshing || (showLocal && state.loading),
      hasLoadedHomeData: hasHomeData,
      roomStatus: state.roomStatus,
      partnerInvite: this.updateInvitation(blocked ? '' : state.roomStatus),
      ...(invalidated ? { dayActionBusy: false } : {}),
      ...(showLocal ? roomRecordsSync.refreshRetryFields('all') : state.retry)
    }
    if (blocked) {
      this.applyRoomStatusOutcome(state.blockedOutcome, { ...fields, roomPaired: false })
      if (invalidated) {
        homepageSheets(this).dismiss({ all: true })
        this.applyHomeCalendarState({}, { fields: { hasLoadedHomeData: false } })
      }
      return
    }
    const partnerWelcome = !invalidated && this.data.partnerWelcome && state.hasLoadedRecords && state.roomStatus !== 'waiting'
    Object.assign(fields, {
      noRoom: false,
      partnerWelcome,
      roomStatusTitle: '',
      roomStatusDesc: '',
      roomStatusActionText: '',
      roomStatusAction: ''
    })
    const newRecordIds = this.data.pageHidden ? [] : roomRecordsSync.consumeNewRecordIds()
    if (invalidated || (hasHomeData && (calendarChanged || !this.data.hasLoadedHomeData))) {
      this.applyHomeCalendarState({
        followToday: invalidated,
        // 首次列表成功前不播本机记录反馈（#195）。
        recordChange: hasHomeData && !invalidated && state.hasLoadedRecords ? recordChange : null,
        newRecordIds
      }, { fields, flip: invalidated ? 'none' : undefined })
    } else {
      Object.assign(fields, this.cancelPeriodSheen())
      this.commitCalendar(this.withCalendarGeometry(fields))
    }
    if (state.pill) this.showSyncStatus(state.pill.text, state.pill)
    else this.hideSyncStatus()
    if (state.hasLoadedRecords) this.revealPendingPartnerWelcome()
  },

  // overrides 决定投影：年月、今天，以及这次的记录变化（recordChange：投影据此给出记录成功反馈，
  // 随渲染数据一起提交，issue #167）。第二个参数是跟日历同一次提交的其他东西：flip / emphasis 是这次带的
  // 一次性记号（见 _calendarMarks），fields 是其他字段（选月面板），不覆盖投影和记号
  applyHomeCalendarState(overrides = {}, { flip, emphasis, fields = {} } = {}) {
    const hasOwn = (key) => Object.prototype.hasOwnProperty.call(overrides, key)
    const { collections, roomPaired } = roomRecordsSync.getState()
    const today = hasOwn('today') ? overrides.today : util.formatDate(new Date())
    const dateChanged = this._calendarToday !== today
    const reset = !this.data.hasLoadedHomeData || fields.hasLoadedHomeData === false || overrides.followToday
    if (reset) this._targetDay = null
    else if (hasOwn('month') && this._targetDay === null) this._targetDay = util.parseDate(this.data.selectedDate).getDate()
    if (reset || hasOwn('month')) {
      this._explicitDate = ''
      this.invalidateCopyRecap()
    }

    let { year = this.data.year, month = this.data.month } = overrides
    if (this._targetDay === null) {
      const current = util.parseDate(today)
      year = current.getFullYear()
      month = current.getMonth()
    }

    // 只把这次返回待显示的本机记录与新到记录一起投影。同日两类由投影合并，已删除的 id 不再点亮。
    const { recordChange = null, newRecordIds = [] } = overrides
    if (reset || dateChanged || hasOwn('month') || recordChange) this._returnFeedback = null
    const state = buildHomeCalendarState({
      year,
      month,
      targetDay: this._targetDay,
      periods: collections.periods.records,
      memories: collections.memories.records,
      today,
      roomPaired,
      periodsSynced: collections.periods.synced,
      memoriesSynced: collections.memories.synced,
      recordChange,
      newRecordIds: this._returnFeedback ? [...newRecordIds, this._returnFeedback] : newRecordIds
    })
    if (this.data.pageHidden && recordChange && Object.keys(state.recordFeedback).length) {
      this._returnFeedback = { collection: recordChange.collection, id: recordChange.record._id }
    }
    this._calendarToday = today
    this._dayDetailsByDate = state.dayDetailsByDate
    this._reviewDates = state.reviewDates
    this._monthlyRecap = state.monthlyRecap
    this._periodQuickAction = state.periodQuickAction
    this._memoryQuickAction = state.memoryQuickAction
    this._hasPrediction = state.days.some(day => day.isPredict)

    const update = {
      ...fields,
      roomPaired,
      ...calendarRenderState(state),
      ...monthNavState(year, month),
      year,
      month,
      recapEntryRevision: this.data.recapEntryRevision + 1,
      ...(fields.hasLoadedHomeData === false ? this._clearedCalendarMarks() : this._calendarMarks({ flip, emphasis }))
    }
    if (dateChanged && this.data.monthPickerMounted && !overrides.followToday) {
      Object.assign(update, buildJumpYearState(this.data.jumpYear, util.parseDate(today)))
    }
    let closeEmptiedDay = false
    if (this.data.dayActionsVisible) {
      const deleting = this._pendingQuickDelete
      const detail = this._dayDetailsByDate[state.selectedDate]
      closeEmptiedDay = Boolean(
        deleting &&
        recordChange &&
        recordChange.collection === 'memories' &&
        recordChange.mode === 'remove' &&
        String(recordChange.record && recordChange.record._id || '') === deleting.id &&
        state.selectedDate === deleting.date &&
        (!detail || detail.periods.length + detail.memories.length === 0)
      )
      if (!closeEmptiedDay) {
        Object.assign(update, this.selectedDayState(state.selectedDate))
      }
    }
    if (this.data.infoSheetVisible && this.data.infoSheetMode === 'recap') {
      update.monthlyRecap = this.recapContent()
    }
    this.commitCalendar(this.withCalendarGeometry(update))
    if (closeEmptiedDay) this.closeDayActions()
    if (update.monthlyRecap) homepageSheets(this).refreshVinyl()
  },

  prevMonth() { this.turnMonth('prev') },
  nextMonth() { this.turnMonth('next') },

  turnMonth(direction) {
    const { year, month } = this.data
    if (recapMounted(this.data) || monthNavState(year, month)[`${direction}MonthDisabled`]) return
    const target = new Date(year, month + (direction === 'next' ? 1 : -1), 1)
    this.applyHomeCalendarState({ year: target.getFullYear(), month: target.getMonth() }, { flip: direction })
  },

  // 日历提交带的三个一次性记号（issue #165、#167）：翻月方向 calendarFlip、状态强调 calendarEmphasis、
  // 记录成功反馈 recordFeedback（投影按 recordChange 算出，随渲染数据一起提交）。
  // 强调和反馈只跟着触发它们的那次提交，之后每次日历提交都去掉，换月或节点重建不会重播。
  // 翻月记号只由翻月（flip: 'next' / 'prev'）和即时替换（flip: 'none'：选月、回到今天）改写，别的提交不带它，
  // 类名不变就不重播。进行中（CALENDAR_FLIP_MS 内）同方向再翻只换数据、动画接着播，接续不续期；
  // 反向从当前位移续接，播完再翻才从边缘进入。数据在同一次提交更新，动画不推迟操作。
  _calendarMarks({ flip, emphasis } = {}) {
    const currentEmphasis = isPeriodSheenEmphasis(this.data.calendarEmphasis) ? '' : this.data.calendarEmphasis
    const marks = {
      ...this.cancelPeriodSheen(),
      calendarEmphasis: emphasis ? nextCalendarToken(currentEmphasis, emphasis) : ''
    }
    if (flip === 'none') {
      this._flipRun = null
      marks.calendarFlip = ''
    } else if (flip) {
      const now = Date.now()
      const run = this._flipRun
      const active = run && now - run.startedAt < CALENDAR_FLIP_MS
      if (!active || run.direction !== flip) {
        marks.calendarRedirect = Boolean(active)
        this._flipRun = { direction: flip, startedAt: now }
        marks.calendarFlip = nextCalendarToken(this.data.calendarFlip, flip)
      }
    }
    return marks
  },

  // 日历被换下（未绑定、加载失败画面）：回来时是新挂载的节点，带着旧记号会重播滑入、强调或记录成功反馈
  _clearedCalendarMarks() {
    this._flipRun = null
    this.cancelPeriodSheen()
    return { calendarFlip: '', calendarEmphasis: '', recordFeedback: {} }
  },

  cancelPeriodSheen() {
    this._periodSheenSeq += 1
    this._periodSheenDate = ''
    if (this._periodSheenTimer) {
      clearTimeout(this._periodSheenTimer)
      this._periodSheenTimer = null
    }
    return isPeriodSheenEmphasis(this.data.calendarEmphasis) ? { calendarEmphasis: '' } : {}
  },

  clearPeriodSheen() {
    const patch = this.cancelPeriodSheen()
    if (Object.keys(patch).length) this.setData(patch)
  },

  startPeriodSheen(date) {
    this.cancelPeriodSheen()
    this._periodSheenDate = date
    const seq = ++this._periodSheenSeq
    const roomCode = this._calendarRoomCode
    const timer = setTimeout(() => {
      if (this._periodSheenSeq !== seq) return
      this._periodSheenTimer = null
      if (this._calendarRoomCode !== roomCode || this._periodSheenDate !== date) return
      this._periodSheenDate = ''
      if (isPeriodSheenEmphasis(this.data.calendarEmphasis)) {
        this.setData({ calendarEmphasis: '' })
      }
    }, PERIOD_SHEEN_MS)
    if (timer && typeof timer.unref === 'function') timer.unref()
    this._periodSheenTimer = timer
    return { calendarEmphasis: 'sheen' }
  },

  // WXS 已在视图层完成阻尼跟手与回弹；只有过阈值才到这里，页面仍只做一次既有翻月更新。
  onCalendarSwipe(detail) {
    if (this.data.pageHidden || this.data.pageObscured || this.data.noRoom) return
    this.clearPeriodSheen()
    const decision = util.decideMonthSwipe(detail && detail.dx, detail && detail.dy)
    if (decision === 'next') this.nextMonth()
    else if (decision === 'prev') this.prevMonth()
  },

  openMonthPicker() {
    if (recapMounted(this.data)) return
    const { year, month } = this.data
    homepageSheets(this).open('monthPicker', {
      ...this.cancelPeriodSheen(),
      jumpMonth: month,
      ...buildJumpYearState(year)
    })
  },

  closeMonthPicker() {
    homepageSheets(this).close('monthPicker')
  },

  onSheetDragRelease(detail) {
    homepageSheets(this).dragRelease(detail)
  },

  onSheetDragCancel(detail) {
    homepageSheets(this).dragCancel(detail)
  },

  shiftJumpYear(e) {
    if (recapMounted(this.data)) return
    const delta = Number(e.currentTarget.dataset.delta)
    if (Number.isNaN(delta)) return
    this.setData(buildJumpYearState(this.data.jumpYear + delta))
  },

  // 选月与回到今天：月标题和那个月的格子同一次提交（issue #165），不在渲染回调里补排格子
  selectJumpMonth(e) {
    if (recapMounted(this.data) || !this.data.monthPickerVisible) return
    const month = Number(e.currentTarget.dataset.month)
    if (!Number.isInteger(month) || month < 0 || month > 11) return
    this.applyHomeCalendarState({ year: this.data.jumpYear, month }, {
      flip: 'none',
      fields: { jumpMonth: month }
    })
    homepageSheets(this).close('monthPicker')
  },

  // 回到今天就点亮今天一次（issue #165）；已在当月再点也换记号重播
  jumpToToday() {
    if (recapMounted(this.data)) return
    const today = new Date()
    const year = today.getFullYear()
    const month = today.getMonth()
    this.applyHomeCalendarState({ today: util.formatDate(today), followToday: true }, {
      flip: 'none',
      emphasis: 'today',
      fields: { jumpMonth: month, ...buildJumpYearState(year, today) }
    })
    homepageSheets(this).close('monthPicker')
  },

  handleRoomStatusAction() {
    return wxPrompts.runAction(this.data.roomStatusAction, {
      navigateToBind: () => this.goBind(),
      retry: () => this.loadRecords()
    })
  },

  // 首页已加载后的刷新失败重试：共享记录已持有这个 Room 的数据，这次是静默刷新，失败时日历与重试句都留驻，
  // 不把已显示的日历换回整页失败画面
  retryRefresh() {
    return this.loadRecords()
  },

  onPullDownRefresh() {
    const stop = () => {
      if (typeof wx.stopPullDownRefresh === 'function') wx.stopPullDownRefresh()
    }
    if (this.data.pageObscured) {
      stop()
      return Promise.resolve()
    }
    this.clearPeriodSheen()
    const task = this.loadRecords()
    return Promise.resolve(task).then(stop, stop)
  },

  goBind() { wx.redirectTo({ url: '/pages/bind/bind' }) },

  openLegendSheet() {
    homepageSheets(this).open('infoSheet', {
      ...this.cancelPeriodSheen(),
      ...infoSheetContent('legend')
    })
  },

  openPredictionSheet() {
    if (!this.isCurrentHomeRoom()) return
    homepageSheets(this).open('infoSheet', {
      ...this.cancelPeriodSheen(),
      ...infoSheetContent('prediction')
    })
  },

  isCurrentRecapRoom() {
    return this.isCurrentHomeRoom()
  },

  isCurrentHomeRoom() {
    if (this.data.pageHidden || !this.data.hasLoadedHomeData || this.data.noRoom) return false
    // 校验当前 Room，但不发列表请求，也不要求两类集合已经同步（可能只有本机已确认记录）。
    const projectedRoom = this._calendarRoomCode
    roomRecordsSync.readCurrentRoom()
    return Boolean(projectedRoom) && projectedRoom === this._calendarRoomCode && this.data.hasLoadedHomeData && !this.data.noRoom
  },

  openMonthlyRecap(e) {
    if (!this.isCurrentRecapRoom()) return
    const revision = e.currentTarget.dataset.revision
    if (revision !== undefined && Number(revision) !== this.data.recapEntryRevision) return
    homepageSheets(this).open('infoSheet', {
      ...this.cancelPeriodSheen(),
      ...infoSheetContent('recap', {
        monthlyRecap: this.recapContent()
      })
    })
  },

  recapContent() {
    this.invalidateCopyRecap()
    const recap = this.panelContent(this._monthlyRecap)
    if (recap.vinyl) recap.vinylMonth = String(recap.vinyl.month + 1).padStart(2, '0')
    recap.cursor = vinylCursor(recap, recap.highlightItems.length ? 0 : -1)
    return recap
  },

  stepRecap(e) {
    this.seekRecap(e.currentTarget.dataset)
  },

  seekRecap({ revision, step, day }) {
    const { monthlyRecap: recap, infoSheetPhase } = this.data
    if (infoSheetPhase !== 'open' || !recap || Number(revision) !== recap.revision || !this.isCurrentRecapRoom()) return
    let index
    if (day !== undefined) {
      if (!recap.vinylReady || !Number.isInteger(day) || day < 1 || day > recap.vinyl.dayCount) return
      index = recap.detailRanges.findIndex(range => range.startDay <= day && day <= range.endDay)
    } else {
      index = recap.cursor.index + Number(step)
      if (!recap.highlightItems[index]) return
    }
    const cursor = vinylCursor(recap, index, day)
    // 微信 <scroll-view> 同拍更新子项 id 与 scroll-into-view 时，父组件先执行观察器导致找不到新 id；
    // 先挂载新 id 并清空 scroll-into-view，在渲染回调落定后再下发目标锚点，保证原生滚动定位到当前行。
    this.setData({
      'monthlyRecap.cursor': cursor.index < 0 ? cursor : { ...cursor, scrollIntoView: '' }
    }, () => {
      if (cursor.index < 0) return
      if (this.data.infoSheetPhase !== 'open' || this.data.infoSheetMode !== 'recap') return
      const current = this.data.monthlyRecap
      if (!current || current.revision !== recap.revision || !current.cursor || current.cursor.anchor !== cursor.anchor || !this.isCurrentRecapRoom()) return
      this.setData({ 'monthlyRecap.cursor.scrollIntoView': cursor.anchor })
    })
  },

  // 同日重开也要区分两次挂载，不能让上一版的点击编辑或复制当前内容。
  panelContent(content) {
    return { ...content, revision: ++this._panelRevision }
  },

  closeInfoSheet() {
    if (homepageSheets(this).isCovered('infoSheet')) return
    this.invalidateCopyRecap()
    homepageSheets(this).close('infoSheet')
  },

  invalidateCopyRecap() {
    this._copyRecapToken = (this._copyRecapToken || 0) + 1
  },

  // issue #165：关掉预测说明时把当月的「预」点亮一次，说明讲的就是这几天。只认开着的预测说明被关掉，
  // 离场途中的重复关闭不算；当月没有「预」就没有可亮的
  _predictionEmphasisPatch() {
    const { infoSheetMode, infoSheetMounted, infoSheetPhase } = this.data
    if (infoSheetMode !== 'prediction' || !infoSheetMounted || infoSheetPhase === 'leaving') return {}
    if (!this._hasPrediction) return {}
    return { calendarEmphasis: nextCalendarToken(this.data.calendarEmphasis, 'predict') }
  },

  copyMonthlyRecap(e) {
    if (!this.isCurrentRecapRoom()) return
    const recap = this.data.monthlyRecap
    if (!acceptsPanelTap(this.data.infoSheetPhase, recap, e) || !recap.shareText) return
    const token = (this._copyRecapToken || 0) + 1
    this._copyRecapToken = token
    copyTextToClipboard({
      text: recap.shareText,
      successToast: { title: '已复制小结', icon: 'none' },
      failToast: { title: '复制失败，请重试', icon: 'none' },
      isActive: () => this._copyRecapToken === token && this.data.infoSheetPhase === 'open' &&
        this.data.infoSheetMode === 'recap' && this.isCurrentRecapRoom() &&
        this.data.monthlyRecap?.revision === recap.revision
    })
  },

  onCalendarCancel(detail) {
    this._cancelledTouchAt = detail.timeStamp
    if (detail && detail.timeStamp != null) this.clearPeriodSheen()
  },

  onDayTap(e) {
    if (this.data.pageHidden || this.data.noRoom) return
    // 取消后平台可能迟一帧补发 tap。新触摸会主动解除，读屏点按也不会被长期锁住。
    const fromReview = Boolean(e.currentTarget.dataset.side)
    if (this._cancelledTouchAt != null && e.timeStamp >= this._cancelledTouchAt &&
        e.timeStamp - this._cancelledTouchAt < CALENDAR_FLIP_MS && !fromReview) return
    const date = e.currentTarget.dataset.date
    if (!Object.prototype.hasOwnProperty.call(this._dayDetailsByDate, date) || this.data.pageObscured) return
    if (date === this._explicitDate) return this.openSelectedDay()
    if (!this.isCurrentHomeRoom()) return
    this._targetDay = util.parseDate(date).getDate()
    this._explicitDate = date
    const { collections, roomPaired } = roomRecordsSync.getState()
    const day = (this.data.days || []).find(item => !item.isEmpty && item.date === date)
    const shouldSheen = Boolean(day && day.isPeriod) && !fromReview && !this.data.calendarReducedMotion
    const sheenPatch = shouldSheen ? this.startPeriodSheen(date) : this.cancelPeriodSheen()
    this.commitCalendar({
      ...buildDaySelection(date, this._dayDetailsByDate, this._calendarToday, this._reviewDates, {
        periods: collections.periods.records,
        periodsSynced: collections.periods.synced,
        roomPaired
      }),
      ...sheenPatch
    })
  },

  onReviewTap(e) {
    const { side, date } = e.currentTarget.dataset
    if (side !== 'previous' && side !== 'next') return
    if (this.data.pageObscured || this.data.pageHidden || this.data.noRoom) return
    // 共享记录先核对房间；订阅已同步替换投影，即使旧按钮还未离屏也只认当前目标。
    if (!roomRecordsSync.readCurrentRoom().hasLoadedRecords) return
    const target = this.data.adjacentRecords[side]
    if (!target || target.date !== date) return
    if (this._dayDetailsByDate[date]) return this.onDayTap(e)
    const selected = util.parseDate(date)
    this._targetDay = selected.getDate()
    this.applyHomeCalendarState({ year: selected.getFullYear(), month: selected.getMonth() }, { flip: 'none' })
    this._explicitDate = date
  },

  openSelectedDay() {
    if (recapMounted(this.data) || !this.isCurrentHomeRoom()) {
      this.clearPeriodSheen()
      return
    }
    const date = this.data.selectedDate
    if (!this._dayDetailsByDate[date] || this.data.dayActionsVisible) {
      this.clearPeriodSheen()
      return
    }
    homepageSheets(this).open('dayActions', {
      ...this.cancelPeriodSheen(),
      ...this.selectedDayState(date)
    })
  },

  dayDetailForTap(e) {
    if (!this.isCurrentHomeRoom() || this.data.dayActionBusy) return null
    const { confirmationMounted, monthPickerMounted, infoSheetMounted, selectedDayDetail, dayActionsPhase } = this.data
    if (confirmationMounted || monthPickerMounted || infoSheetMounted || !acceptsPanelTap(dayActionsPhase, selectedDayDetail, e)) return null
    return selectedDayDetail.isFuture ? null : selectedDayDetail
  },

  onDayActionTap(e) {
    const action = e.currentTarget.dataset.action
    const detail = this.dayDetailForTap(e)
    if (!detail || !detail.actions.some(item => item.key === action)) return
    if (action === 'quick-memory') {
      return this.runDayQuickAdd(this.data.selectedDate)
    }
    const entry = action === 'period' ? detail.periodAction : action === 'memory' ? detail.memoryAction : null
    if (!entry) return
    this.closeDayActions()
    this.openProjectedEntry(entry)
  },

  runDayQuickAdd(date) {
    return recordCommands.quickAddMemory({
      date,
      isActive: () => !this.data.pageHidden && !this._unloaded,
      onBusyChange: busy => this.setDayActionBusy(busy)
    })
  },

  setDayActionBusy(busy) {
    const next = Boolean(busy)
    if (this._unloaded || this.data.dayActionBusy === next) return
    this.setData({ dayActionBusy: next })
  },

  onDayRecordTap(e) {
    const detail = this.dayDetailForTap(e)
    if (!detail || this.data.daySheetMode !== 'detail') return
    const { kind, id: recordId } = e.currentTarget.dataset
    if (!recordId || (kind !== 'period' && kind !== 'memory')) return
    const collection = kind === 'memory' ? 'memories' : 'periods'
    if (!detail[collection].some(row => row.recordId === recordId)) return
    const recordsState = roomRecordsSync.getState()
    const record = recordsState.collections[collection].records.find(item => (item._id || item.id) === recordId)
    if (!record) return
    const authorLabel = recordPresentation.recordAuthorLabel(record, { paired: recordsState.roomPaired })
    const routedRecord = authorLabel ? { ...record, authorLabel } : record
    this.closeDayActions()
    wx.navigateTo({
      url: kind === 'memory'
        ? recordEditRoute.buildMemoryEditUrl(routedRecord)
        : recordEditRoute.buildPeriodEditUrl(routedRecord)
    })
  },

  closeDayActions() {
    homepageSheets(this).close('dayActions')
  },

  onDayMemoryDeleteTap(e) {
    const detail = this.dayDetailForTap(e)
    if (!detail || this.data.daySheetMode !== 'detail') return
    const recordId = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id
    if (!recordId || !detail.memories.some(row => row.recordId === recordId)) return
    const recordsState = roomRecordsSync.getState()
    const record = recordsState.collections.memories.records.find(item => (item._id || item.id) === recordId)
    if (!record) return
    const authorLabel = recordPresentation.recordAuthorLabel(record, { paired: recordsState.roomPaired })
    this._confirmationStartedAt = e && e.timeStamp
    return this.runDayQuickDelete(record, authorLabel)
  },

  async runDayQuickDelete(record, authorLabel) {
    const pendingDelete = {
      date: record && record.date ? record.date : '',
      id: record && (record._id || record.id) ? String(record._id || record.id) : ''
    }
    this._pendingQuickDelete = pendingDelete
    try {
      const outcome = await recordCommands.quickDeleteMemory({
        record,
        authorLabel,
        confirm: confirmation => homepageSheets(this).openConfirmation(confirmation),
        isActive: () => !this.data.pageHidden && !this._unloaded,
        onBusyChange: busy => this.setDayActionBusy(busy)
      })
      if (outcome && outcome.kind === 'success' && this.isCurrentHomeRoom()
        && this.data.dayActionsVisible && this.data.selectedDate === pendingDelete.date) {
        const currentDetail = this._dayDetailsByDate[this.data.selectedDate]
        if (!currentDetail || currentDetail.periods.length + currentDetail.memories.length === 0) {
          this.closeDayActions()
        }
      }
      return outcome
    } finally {
      if (this._pendingQuickDelete === pendingDelete) this._pendingQuickDelete = null
    }
  },

  onConfirmationAction(e) {
    const action = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.action
    if (this.data.pageHidden && action !== 'cancel') return
    const startedAt = this._confirmationStartedAt
    if (Number.isFinite(startedAt) && Number.isFinite(e && e.timeStamp) && e.timeStamp < startedAt) return
    if (action !== 'cancel') {
      if (this.data.confirmationPhase !== 'open') return
      if (!this.isCurrentHomeRoom()) return
    }
    homepageSheets(this).confirmationAction(action)
  },

  onConfirmationMask() {
    homepageSheets(this).cancelConfirmation()
  },

  onConfirmationClose() {
    homepageSheets(this).cancelConfirmation()
  },

  noop() {},

  // issue #134：系统返回先关掉最上层弹层，走现有离场，不离开页面。
  onSheetSystemBack() {
    homepageSheets(this).systemBack()
  },

  selectedDayState(date) {
    const projected = this._dayDetailsByDate[date]
    const detail = projected.isFuture ? { ...projected, periods: [], memories: [] } : projected
    const hasRows = detail.periods.length + detail.memories.length > 0
    return {
      daySheetMode: hasRows ? 'detail' : 'actions',
      dayDetailFade: hasRows && this.data.dayActionsPhase === 'open' && this.data.daySheetMode === 'actions',
      selectedDateSubtitle: detail.subtitle,
      selectedDateIsFuture: detail.isFuture,
      selectedDayDetail: this.panelContent(detail)
    }
  },

  openProjectedEntry(entry) {
    if (!this.isCurrentHomeRoom() || !entry) return
    wx.navigateTo({ url: entry.url })
  },
  quickPeriod() {
    this.openProjectedEntry(this._periodQuickAction)
  },
  // 记录成功反馈先于共享可见性钩子收掉（#167），避免半途暂停隐藏 ♥ 或色带。
  onHide() {
    this.invalidateCopyRecap()
    homepageSheets(this).dismiss()
    const reset = this.releaseDateDial()
    if (Object.keys(reset).length) this.setData(reset)
    this.clearPeriodSheen()
    this.clearRecordFeedback()
    this.dismissSeenPartnerWelcome()
  },

  clearRecordFeedback() {
    this._returnFeedback = null
    if (Object.keys(this.data.recordFeedback || {}).length === 0) return
    this.setData({ recordFeedback: {} })
  },

  onUnload() {
    this._unloaded = true
    this.invalidateCopyRecap()
    homepageSheets(this).dismiss({ all: true })
    this.cancelPeriodSheen()
    this._dialReady = false
    this.releaseDateDial({ syncSilk: false })
    if (this._unsubscribeRecords) this._unsubscribeRecords()
    syncPill(this).clear()
  },
  quickMemory() {
    this.openProjectedEntry(this._memoryQuickAction)
  },

  applyRoomStatusOutcome(outcome, fields) {
    return wxPrompts.present(roomAccessOutcome.presentRoomAccessFailure(outcome, 'home'), {
      showInline: presentation => this.showRoomStatus(presentation, fields)
    })
  },

  showRoomStatus({ title, content: desc, actionText, action }, fields) {
    this.hideSyncStatus()
    this.setData({
      ...fields,
      ...this._clearedCalendarMarks(),
      ...this.releaseDateDial({ syncSilk: false }),
      noRoom: true,
      roomStatusTitle: title,
      roomStatusDesc: desc,
      roomStatusActionText: actionText,
      roomStatusAction: action
    })
  },

  showSyncStatus(text, options = {}) {
    syncPill(this).show(text, options)
  },

  hideSyncStatus() {
    syncPill(this).hide()
  }
})

// 先清上一个 Room 的投影，再由共用可见性钩子恢复画面与动画。
const showHomeWithVisibility = homePage.onShow
homePage.onShow = function () {
  return showHomeWithVisibility.call(this, roomRecordsSync.readCurrentRoom())
}
Page(homePage)

// 日历动画记号在 a、b 间交替：同一段动画要从头再播，类名必须变（issue #165）
function nextCalendarToken(current, kind) {
  return `${kind}-${typeof current === 'string' && current.endsWith('-a') ? 'b' : 'a'}`
}

function isPeriodSheenEmphasis(value) {
  return value === 'sheen'
}

function buildJumpYearState(year, today = new Date()) {
  const jumpYear = Math.min(JUMP_YEAR_MAX, Math.max(JUMP_YEAR_MIN, year))
  return {
    jumpYear,
    jumpYearAtMin: jumpYear <= JUMP_YEAR_MIN,
    jumpYearAtMax: jumpYear >= JUMP_YEAR_MAX,
    jumpMonths: Array.from({ length: 12 }, (_, value) => ({
      value,
      label: `${value + 1}月`,
      isRealTodayMonth: jumpYear === today.getFullYear() && value === today.getMonth()
    }))
  }
}

// issue #159：可看的月份是 JUMP_YEAR_MIN 年 1 月到 JUMP_YEAR_MAX 年 12 月。到了一端，那一侧的箭头
// 禁用（外观、读屏同一个值），翻月处理器和滑动也在这里止步：不翻月、不提示
function monthNavState(year, month) {
  return {
    prevMonthDisabled: year < JUMP_YEAR_MIN || (year === JUMP_YEAR_MIN && month <= 0),
    nextMonthDisabled: year > JUMP_YEAR_MAX || (year === JUMP_YEAR_MAX && month >= 11)
  }
}
