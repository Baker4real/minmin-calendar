const util = require('./util')
const cycle = require('./cycle')
const periodCoverage = require('./periodCoverage')
const recordPresentation = require('./recordPresentation')
const calendarInsights = require('./calendarInsights')
const recordEditRoute = require('./recordEditRoute')
const { hasPublishedHolidayYear } = require('./chinaHolidays')
const HOLIDAY_CELL_LABELS = {
  '国庆/中秋': '双节',
  '抗日战争暨世界反法西斯战争胜利70周年纪念日': '胜利日'
}

// 单日经期色带样本：图例「经期记录」和首页「记经期」、当日弹层的经期动作画的是同一段色带（issue #159）
const PERIOD_BAND_SAMPLE = {
  cellClass: 'period period-single',
  parts: [{ kind: 'band', className: 'period-band', text: '' }]
}

// 样本不取房间数据。日期与正文使用相同的槽位，密度只在模板里切换。
const CALENDAR_LEGEND_ITEMS = [
  {
    key: 'today',
    title: '今天',
    text: '圈起来的日期是今天。经期中，圈下方还会有色带。',
    cellClass: 'today',
    day: 8, lunarCellText: '廿三'
  },
  {
    key: 'selected',
    title: '选中日',
    text: '浅色底标出选中的日期。选到今天时，细圈也会保留。',
    cellClass: 'selected',
    day: 12, lunarCellText: '廿七'
  },
  {
    key: 'period',
    title: '经期记录',
    text: '色带连起经期，右端开口表示进行中。结束日期不详时只标起点。',
    day: 3, lunarCellText: '十八', periodSegment: 'single',
    ...PERIOD_BAND_SAMPLE
  },
  {
    key: 'memory',
    title: '欢乐时光',
    text: '有欢乐时光的日子单次显示一颗心，同一天记多次会在心旁显示次数（超过 9 次显示 9+）。',
    cellClass: 'memory',
    day: 16, lunarCellText: '初二', isMemory: true, memoryCount: 2, memoryCountLabel: '2'
  },
  {
    key: 'predict',
    title: '下次可能开始的日子',
    text: '「预」标出估算的下次可能开始的日子，不是经期记录。',
    cellClass: 'predict',
    day: 29, lunarCellText: '十五', isPredict: true
  },
  {
    key: 'holiday',
    title: '节日',
    text: '金色文字是节日名称，比如「中秋」。',
    cellClass: 'holiday',
    day: 25, lunarCellText: '十五', holidayName: '中秋'
  },
  {
    key: 'workday',
    title: '调休上班',
    text: '「班」表示这一天是调休上班日。',
    cellClass: 'workday',
    day: 4, lunarCellText: '十六', isWorkday: true
  }
].map(sample => ({ periodSegment: 'none', ...sample }))

const UNSYNCED_PERIODS_TEXT = '经期未同步，暂不预测'
const JUMP_YEAR_MIN = 2001
const JUMP_YEAR_MAX = 2035

// periodsSynced / memoriesSynced：该集合在这个房间里是否成功同步过一次。投影在这里统一解释未同步：
// 本地标记、记录详情与小结保留；经期不报第几天、不预测；任一集合未同步都保留小结入口。
// recordChange：这次投影带来的那条记录变化 { collection, mode, record, before }（before 是变化前的那个集合），
// 投影据此给出记录成功反馈 recordFeedback（日期 → memory / period / both，issue #167、#222）；没有变化就是空表
function buildHomeCalendarState({
  year,
  month,
  periods = [],
  memories = [],
  today = util.formatDate(new Date()),
  targetDay,
  roomPaired = false,
  periodsSynced = true,
  memoriesSynced = true,
  recordChange = null,
  newRecordIds = []
}) {
  const prediction = cycle.predictNextPeriod(periodsSynced ? periods : [], { today })
  const predictionWindow = prediction.canPredict
    ? {
        rangeStart: prediction.rangeStart,
        rangeEnd: prediction.rangeEnd
      }
    : null
  const days = buildHomeCalendarDays({
    year,
    month,
    periods,
    memories,
    predictionWindow,
    today,
    periodsSynced
  })
  const monthlyRecap = calendarInsights.buildMonthlyRecap({
    year,
    month,
    periods,
    memories,
    periodsSynced,
    memoriesSynced,
    prediction,
    today
  })
  let predictionExplanation = calendarInsights.buildPredictionExplanation(prediction, periods, { today })
  if (!periodsSynced) {
    const lines = ['经期同步后再按记录估算']
    predictionExplanation = {
      available: false,
      title: predictionExplanation.title,
      summary: UNSYNCED_PERIODS_TEXT,
      lines,
      lineItems: [{ key: 'prediction:0', text: lines[0] }]
    }
  }

  const feedbackChanges = newRecordIds.map(({ collection, id }) => ({
    collection,
    mode: 'add',
    record: { _id: id },
    before: []
  }))
  if (recordChange) feedbackChanges.push(recordChange)

  const day = Math.min(targetDay || util.parseDate(today).getDate(), util.getDaysInMonth(year, month))
  const selectedDate = util.formatDate(new Date(year, month, day))
  const quickEntries = buildHomeQuickEntries({ periods, periodsSynced, today, selectedDate, roomPaired })
  const periodRanges = periods.map(period => periodCoverage.projectPeriodRange(period, today))
  const dayDetailsByDate = buildDayDetailsByDate(days, { periods, periodRanges, memories, today, roomPaired, periodsSynced, memoriesSynced })
  const reviewReady = periodsSynced && memoriesSynced
  const reviewDates = reviewReady ? buildReviewDates(periodRanges, memories, today) : []
  return {
    hasRecords: periods.length > 0 || memories.length > 0 || !reviewReady,
    ...buildDaySelection(selectedDate, dayDetailsByDate, today, reviewDates, { periods, periodsSynced, roomPaired, prediction }),
    reviewDates,
    reviewSyncHint: reviewReady ? '' : '同步后可回顾',
    periodQuickAction: quickEntries.periodQuickAction,
    memoryQuickAction: quickEntries.memoryQuickAction,
    legendItems: CALENDAR_LEGEND_ITEMS,
    periodBandSample: PERIOD_BAND_SAMPLE,
    predictionExplanation,
    monthSummaryLine: monthlyRecap.summaryLine,
    monthSummaryCaption: monthlyRecap.summaryCaption,
    monthlyRecap,
    days,
    recordFeedback: buildRecordFeedback(days, feedbackChanges, { periods, memories, today }),
    dayDetailsByDate
  }
}

function buildReviewDates(periodRanges, memories, today) {
  const dates = new Map()
  function add(date, kind) {
    const year = Number(date.slice(0, 4))
    if (date > today || year < JUMP_YEAR_MIN || year > JUMP_YEAR_MAX) return
    if (!dates.has(date)) dates.set(date, { date, period: false, memory: false })
    dates.get(date)[kind] = true
  }
  for (const range of periodRanges) {
    if (range) add(range.startDate, 'period')
  }
  for (const memory of memories) {
    if (memory && util.isValidDateString(memory.date)) add(memory.date, 'memory')
  }
  return [...dates.keys()].sort().map(date => dates.get(date))
}

function adjacentRecords(selected, dates) {
  function target(entry, direction) {
    if (!entry) return null
    const { date } = entry
    const dateLabel = date.slice(0, 7) === selected.slice(0, 7)
      ? util.formatDisplayDay(Number(date.slice(-2)))
      : util.formatDisplayDate(date, { today: selected })
    const yearEnd = dateLabel.indexOf('年') + 1
    const gap = Math.abs(util.civilDay(selected) - util.civilDay(date))
    const distance = util.formatQuantity(gap, '天')
    const kinds = [entry.period && '经期', entry.memory && '欢乐时光'].filter(Boolean).join('、')
    return {
      ...entry, dateLabel, gap, distance,
      yearLabel: dateLabel.slice(0, yearEnd), dayLabel: dateLabel.slice(yearEnd),
      ariaLabel: [direction, dateLabel, kinds, '相隔' + distance].join('，')
    }
  }
  const index = dates.findIndex(entry => entry.date >= selected)
  return {
    previous: target(dates[(index < 0 ? dates.length : index) - 1], '上一条'),
    next: index < 0 ? null : target(dates[dates[index].date === selected ? index + 1 : index], '下一条')
  }
}

function buildDaySelection(date, dayDetailsByDate, today, reviewDates, quickContext = {}) {
  const detail = dayDetailsByDate[date]
  const selected = util.parseDate(date)
  const year = selected.getFullYear()
  const month = selected.getMonth()
  const day = selected.getDate()
  const weekday = util.getChineseDateMeta(date).weekday
  const summaryState = resolveDaySelectionSummary(date, detail, today)
  const quickEntries = buildHomeQuickEntries({ ...quickContext, today, selectedDate: date })
  const homeStatus = buildHomeStatus({
    periods: quickContext.periods,
    periodsSynced: quickContext.periodsSynced,
    today,
    prediction: quickContext.prediction,
    selectedDate: date
  })
  return {
    selectedDate: date,
    adjacentRecords: adjacentRecords(date, reviewDates),
    selectedDateLabel: detail.title,
    dateDial: {
      digits: date.slice(-2), day, weekday,
      monthLength: util.getDaysInMonth(year, month),
      label: year + '年' + (month + 1) + '月' + day + '日 ' + weekday
    },
    selectedDaySummary: summaryState.summary,
    selectedDayActionLabel: summaryState.actionLabel,
    selectedDayAriaLabel: summaryState.ariaLabel,
    homeStatus,
    periodQuickLabel: quickEntries.periodQuickLabel,
    periodQuickAriaLabel: quickEntries.periodQuickAriaLabel,
    memoryQuickLabel: quickEntries.memoryQuickLabel,
    memoryQuickAriaLabel: quickEntries.memoryQuickAriaLabel,
    showBackToToday: date !== today
  }
}

function buildHomeStatus({ periods = [], periodsSynced = true, today, prediction, selectedDate = today } = {}) {
  const base = !periodsSynced
    ? withHomeStatusAria({ status: 'unsynced', text: UNSYNCED_PERIODS_TEXT, countdownText: '', tone: 'neutral' })
    : withHomeStatusAria(cycle.buildHomeStatusLine(periods, { today, prediction, selectedDate }))
  return { ...base, segments: cycle.buildHomeStatusSegments(base) }
}

function withHomeStatusAria(homeStatus) {
  return {
    ...homeStatus,
    ariaLabel: [homeStatus.text, homeStatus.countdownText, '点按查看预测说明'].filter(Boolean).join('，')
  }
}

// 首页与记录 tab 共用同一个经期快捷入口投影。没有进行中时始终按今天新建；有进行中时打开同一条并带记结束意图。
function buildPeriodQuickEntry(periods, { today, periodsSynced = true, roomPaired = false } = {}) {
  const quickAction = cycle.buildPeriodQuickAction(periods, { today })
  const label = periodsSynced ? quickAction.label : quickAction.mode === 'complete' ? '记结束' : '记经期'
  return {
    label,
    ariaLabel: label,
    mode: quickAction.mode,
    action: quickAction.mode === 'complete'
      ? buildPeriodEntry(periods, today, today, { completeOngoing: true, roomPaired })
      : { url: recordEditRoute.buildPeriodEditUrl({ startDate: today }) }
  }
}

// 首页底部的快捷入口始终指向今天（#335）：
// 1. 有进行中经期时优先保留「经期第 N 天 · 记结束」；
// 2. 经期未同步时仅按已知本地状态写「记结束」或「记经期」，读屏名明示指向今天；
// 3. 浏览非今天日期时快捷新增带「今天」前缀，选回今天去掉前缀；
// 4. buildPeriodQuickEntry 默认口径不变，记录 tab 不受影响。
function buildHomeQuickEntries({
  periods = [],
  periodsSynced = true,
  today,
  selectedDate = today,
  roomPaired = false
} = {}) {
  const periodEntry = buildPeriodQuickEntry(periods, { today, periodsSynced, roomPaired })
  const otherDay = Boolean(selectedDate && today && selectedDate !== today)
  let periodQuickLabel = periodEntry.label
  let periodQuickAriaLabel = periodEntry.ariaLabel
  if (!periodsSynced) {
    periodQuickAriaLabel = `今天，${periodEntry.label}`
  } else if (periodEntry.mode === 'add') {
    periodQuickLabel = otherDay ? '今天记经期' : '记经期'
    periodQuickAriaLabel = periodQuickLabel
  } else if (otherDay) {
    periodQuickAriaLabel = `今天，${periodEntry.label}`
  }
  const memoryQuickLabel = otherDay ? '今天记欢乐时光' : '记欢乐时光'
  return {
    periodQuickLabel,
    periodQuickAriaLabel,
    periodQuickAction: periodEntry.action,
    memoryQuickLabel,
    memoryQuickAriaLabel: memoryQuickLabel,
    memoryQuickAction: { url: recordEditRoute.buildMemoryEditUrl({ date: today }) }
  }
}

// 记录成功反馈（issue #167）只认真正新增或完成的那条记录：新增的欢乐时光；新增的经期，或给没有结束日的经期
// （进行中、结束日期不详）填上结束日（ADR 0007：填写结束日期完成同一条记录）。
// 反馈落在当月显示这条记录的格子上：欢乐时光是那一天的 ♥，经期是它投影出的每一格色带
function buildRecordFeedback(days, change, { periods, memories, today }) {
  const marked = {}
  const changes = Array.isArray(change) ? change : [change]
  for (const item of changes) {
    const id = recordIdentity(item && item.record)
    const after = !item ? null : item.collection === 'periods' ? periods : item.collection === 'memories' ? memories : null
    if (!id || !after) continue
    const previous = (item.before || []).find(record => recordIdentity(record) === id) || null
    const saved = after.find(record => recordIdentity(record) === id) || null
    const kind = recordFeedbackKind(item.collection, previous, saved, item.mode)
    const band = kind === 'period' ? periodCoverage.projectPeriodRange(saved, today) : null
    days.forEach(day => {
      if (!day || day.isEmpty || !day.date) return
      if (kind === 'memory' && day.isMemory && day.date === saved.date) markRecordFeedback(marked, day.date, 'memory')
      if (band && day.isPeriod && isPeriodActiveOnDate(band, day.date)) markRecordFeedback(marked, day.date, 'period')
    })
  }
  return marked
}

function markRecordFeedback(marked, date, kind) {
  const current = marked[date]
  marked[date] = current && current !== kind ? 'both' : kind
}

function recordFeedbackKind(collection, previous, saved, mode) {
  if (!saved) return ''
  if (collection === 'memories') return mode === 'add' && !previous ? 'memory' : ''
  if (mode === 'add') return previous ? '' : 'period'
  if (mode !== 'update' || !previous) return ''
  return periodCoverage.getPeriodStatus(previous) !== 'known-end' && periodCoverage.getPeriodStatus(saved) === 'known-end' ? 'period' : ''
}

function buildHomeCalendarDays({ year, month, periods, memories, predictionWindow, today, periodsSynced }) {
  const periodRuns = periodCoverage.buildMergedPeriodRuns(periods, today)
  const memoryCounts = new Map()
  for (const memory of memories) {
    if (!memory || !isDateString(memory.date)) continue
    memoryCounts.set(memory.date, (memoryCounts.get(memory.date) || 0) + 1)
  }
  const predictDates = collectPredictDates(year, month, predictionWindow)

  const days = util.buildCalendarDays({ year, month }).map(day => {
    if (!day || day.isEmpty) return { ...day, ariaLabel: '' }
    const isPeriod = Boolean(periodCoverage.getPeriodRunDay(periodRuns, day.date))
    const owner = isPeriod ? periodCoverage.getPeriodOnDate(periods, day.date, today) : null
    const memoryCount = memoryCounts.get(day.date) || 0
    const marked = {
      ...day,
      isToday: day.date === today,
      isPeriod,
      isOngoingPeriod: !!owner && owner.status === 'ongoing',
      isUnknownEndPeriod: !!owner && owner.status === 'unknown-end',
      isMemory: memoryCount > 0,
      memoryCount,
      memoryCountLabel: recordPresentation.formatMemoryCountLabel(memoryCount),
      isPredict: predictDates.has(day.date) && !isPeriod,
      lunarCellText: lunarCellLabel(day.lunarText),
      ...(HOLIDAY_CELL_LABELS[day.holidayName] ? { holidayShortName: HOLIDAY_CELL_LABELS[day.holidayName] } : {}),
      periodDayCount: periodsSynced && owner ? owner.day : 0
    }
    return { ...marked, ariaLabel: buildDayAriaLabel(marked, today) }
  })
  return applyPeriodSegments(days, periodRuns, {
    monthStartIndex: util.getFirstDayOfMonth(year, month)
  })
}

// 同一行里相邻的经期日连成一段；换行和月界处平接，行首行尾因此不跨行相连。
// 折纹的上下朝向从全局连续覆盖并集起点逐日交替，跨周、跨月、跨年保持连贯。
// 开放端只打在进行中并集右端（今天）；结束日期不详端只打在全员为结束日期不详的并集右端。
function applyPeriodSegments(days, periodRuns, { monthStartIndex }) {
  return days.map((day, index) => {
    if (!day || day.isEmpty || !day.isPeriod) {
      return { ...day, periodSegment: 'none', periodFold: '', periodOpenEnd: false, periodUnknownEnd: false }
    }
    const runDay = periodCoverage.getPeriodRunDay(periodRuns, day.date)
    const prevCovered = Boolean(runDay && runDay.hasPrevious)
    const nextCovered = Boolean(runDay && runDay.hasNext)
    const prevContinues = prevCovered && index !== monthStartIndex && index % 7 !== 0
    const nextContinues = nextCovered && index !== days.length - 1 && index % 7 !== 6
    let periodSegment = 'single'
    if (prevContinues && nextContinues) periodSegment = 'middle'
    else if (nextContinues) periodSegment = 'start'
    else if (prevContinues) periodSegment = 'end'
    return {
      ...day,
      periodSegment,
      periodFold: runDay && runDay.offset % 2 === 1 ? 'odd' : 'even',
      periodWrapIn: prevCovered && !prevContinues,
      periodWrapOut: nextCovered && !nextContinues,
      periodOpenEnd: Boolean(runDay && runDay.isOpenEnd),
      periodUnknownEnd: Boolean(runDay && runDay.isUnknownEnd)
    }
  })
}

function collectPredictDates(year, month, predictionWindow) {
  const predictDates = new Set()
  if (!predictionWindow) return predictDates
  const date = util.parseDate(predictionWindow.rangeStart)
  const end = util.parseDate(predictionWindow.rangeEnd)
  while (date <= end) {
    if (date.getMonth() === month && date.getFullYear() === year) predictDates.add(util.formatDate(date))
    date.setDate(date.getDate() + 1)
  }
  return predictDates
}

function isDateString(value) {
  return util.isValidDateString(value)
}

function hasAddRecordAction(actions) {
  return Array.isArray(actions) && actions.some(action => action && (action.key === 'period' || action.key === 'memory' || action.key === 'quick-memory'))
}

// 选日摘要与动作的唯一投影（#334）：
// 优先级：未来日期说明 > 任一集合未同步（不推断空日）> 今日/历史按记录与可补记动作分支。
// 摘要与读屏只含日期、类别条数、同步状态与动作名，不含作者、经量、症状或正文。
function buildSelectedDaySummary({
  date,
  today,
  title,
  periodCount = 0,
  memoryCount = 0,
  periodsSynced = true,
  memoriesSynced = true,
  actions = []
}) {
  const shortDate = util.formatDisplayDate(date, { today })
  const isFuture = date > today
  const isToday = date === today
  const isPast = date < today
  const hasRecords = periodCount > 0 || memoryCount > 0
  const hasAddAction = hasAddRecordAction(actions)

  if (isFuture) {
    const actionLabel = '查看日期说明'
    return {
      summary: shortDate,
      actionLabel,
      ariaLabel: joinAriaParts([title, actionLabel])
    }
  }

  if (!periodsSynced || !memoriesSynced) {
    const summary = [
      dayRecordCount('经期', periodCount, periodsSynced),
      dayRecordCount('欢乐时光', memoryCount, memoriesSynced)
    ].filter(Boolean).join(' · ')
    const actionLabel = isPast && hasRecords && hasAddAction ? '详情与补记' : '查看详情'
    return {
      summary,
      actionLabel,
      ariaLabel: joinAriaParts([title, summary, actionLabel])
    }
  }

  if (!hasRecords) {
    const actionLabel = !hasAddAction ? '查看详情' : isToday ? '记一条' : '补记这一天'
    return {
      summary: shortDate,
      actionLabel,
      ariaLabel: joinAriaParts([title, '无记录', actionLabel])
    }
  }

  const summary = [
    dayRecordCount('经期', periodCount, true),
    dayRecordCount('欢乐时光', memoryCount, true)
  ].filter(Boolean).join(' · ')
  const actionLabel = isPast && hasAddAction ? '详情与补记' : '查看详情'
  return {
    summary,
    actionLabel,
    ariaLabel: joinAriaParts([title, summary, actionLabel])
  }
}

function resolveDaySelectionSummary(date, detail, today) {
  if (detail && detail.actionLabel && detail.ariaLabel) {
    if (date > today || hasAddRecordAction(detail.actions) || detail.actionLabel === '查看详情') {
      return {
        summary: detail.summary,
        actionLabel: detail.actionLabel,
        ariaLabel: detail.ariaLabel
      }
    }
    const shortDate = util.formatDisplayDate(date, { today })
    const isEmptySynced = detail.summary === shortDate
    const actionLabel = '查看详情'
    return {
      summary: detail.summary,
      actionLabel,
      ariaLabel: joinAriaParts([detail.title, isEmptySynced ? '无记录' : detail.summary, actionLabel])
    }
  }
  return buildSelectedDaySummary({
    date,
    today,
    title: detail.title,
    periodCount: (detail.periods || []).length,
    memoryCount: (detail.memories || []).length,
    periodsSynced: detail.periodsSynced !== false,
    memoriesSynced: detail.memoriesSynced !== false,
    actions: detail.actions
  })
}

function dayRecordCount(label, count, synced) {
  if (!synced) return label + '未同步'
  return count ? label + ' ' + util.formatQuantity(count, '条') : ''
}

function buildDayDetailsByDate(days, { periods, periodRanges, memories, today, roomPaired, periodsSynced, memoriesSynced }) {
  const details = {}
  const periodKeys = buildStableDetailKeys(periods, 'period',
    (period, index) => buildPeriodDetailFingerprint(period, today, periodRanges[index]))
  const memoryKeys = buildStableDetailKeys(memories, 'memory', buildMemoryDetailFingerprint)
  const memorySequences = recordPresentation.deriveMemorySameDaySequence(memories)

  days.forEach(day => {
    if (!day || day.isEmpty || !day.date) return

    const periodDetails = periods
      .map((period, index) => ({ period, range: periodRanges[index], index }))
      .filter(item => isPeriodActiveOnDate(item.range, day.date))
      .map(({ period, range, index }) => {
        const detail = cycle.decoratePeriod({
          ...period,
          startDate: range.startDate,
          endDate: range.endDate
        }, { today, projectedRange: range })
        const meta = []
        if (detail.flowLabel) meta.push(`经量 ${detail.flowLabel}`)
        if (detail.symptomText) meta.push(detail.symptomText)
        const authorLabel = recordPresentation.recordAuthorLabel(period, { paired: roomPaired === true })
        const note = String(period.note || '').trim()
        return withAuthorLabel({
          key: periodKeys[index],
          recordId: recordIdentity(period),
          ...describePeriodDetail(range, authorLabel, today, recordPresentation.recordNoteSummary(note)),
          note,
          metaText: meta.join(' · ')
        }, authorLabel)
      })

    const memoryDetails = memories
      .map((memory, index) => ({ memory, index }))
      .filter(({ memory }) => isDateString(memory.date) && memory.date === day.date)
      .map(({ memory, index }) => {
        const authorLabel = recordPresentation.recordAuthorLabel(memory, { paired: roomPaired === true })
        const sequenceLabel = (memorySequences[index] && memorySequences[index].sequenceLabel) || ''
        const dateText = util.formatDisplayDate(memory.date, { today })
        const rawNote = String(memory.note || '').trim()
        const isEmptyNote = !rawNote
        return withAuthorLabel({
          key: memoryKeys[index],
          recordId: recordIdentity(memory),
          ...(sequenceLabel ? { sequenceLabel } : {}),
          isEmptyNote,
          note: isEmptyNote ? recordPresentation.MEMORY_EMPTY_NOTE : String(memory.note),
          ariaLabel: recordPresentation.memoryEditAriaLabel({
            dateText,
            sequenceLabel,
            note: memory.note,
            authorLabel
          }),
          deleteAriaLabel: joinAriaParts([
            '删除欢乐时光',
            dateText,
            sequenceLabel,
            recordPresentation.recordNoteSummary(memory.note) || recordPresentation.MEMORY_EMPTY_NOTE,
            authorLabel
          ])
        }, authorLabel)
      })
    const meanings = buildDayMeanings(day).filter(isDayDetailSentence)

    const isFuture = day.date > today
    const title = util.formatDisplayDate(day.date, { today, withWeekday: true })
    const actions = buildDayRecordActions(day, today, day.isPeriod)
    const summaryState = buildSelectedDaySummary({
      date: day.date,
      today,
      title,
      periodCount: periodDetails.length,
      memoryCount: memoryDetails.length,
      periodsSynced,
      memoriesSynced,
      actions
    })
    const periodAction = isFuture ? null : buildPeriodEntry(periods, day.date, today, { completeOngoing: true, roomPaired })
    details[day.date] = {
      title,
      summary: summaryState.summary,
      actionLabel: summaryState.actionLabel,
      ariaLabel: summaryState.ariaLabel,
      subtitle: [day.lunarText, day.holidayName].filter(Boolean).join(' · '),
      isFuture,
      periodAction,
      memoryAction: isFuture ? null : { url: recordEditRoute.buildMemoryEditUrl({ date: day.date }) },
      meanings,
      periods: periodDetails,
      memories: memoryDetails,
      actions,
      futureNotice: buildFutureDayNotice(day, today)
    }
  })

  return details
}

// 按日期的经期入口只转译归属 module 的完整落点，路由默认值由 recordEditRoute 持有。
function buildPeriodEntry(periods, date, today, { completeOngoing = false, roomPaired = false } = {}) {
  const decision = periodCoverage.decidePeriodRecordForDate(periods, date, { today })
  const record = decision.action === 'open' ? decision.record : { startDate: decision.startDate }
  const routedRecord = withAuthorLabel(record, recordPresentation.recordAuthorLabel(record, { paired: roomPaired }))
  return {
    url: recordEditRoute.buildPeriodEditUrl(routedRecord,
      completeOngoing && decision.reason === 'ongoing' ? { intent: 'complete', today } : undefined)
  }
}

function withAuthorLabel(row, authorLabel) {
  if (!authorLabel) return row
  return { ...row, authorLabel }
}

function recordIdentity(record) {
  if (!record) return ''
  return record._id || record.id || ''
}

function isDayDetailSentence(meaning) {
  return meaning.key === 'predict' || meaning.key === 'holiday' || meaning.key === 'workday'
}

// 经期的编辑动作只有一个名字（CONTEXT.md「Record names」）：详情行读屏名使用这个领域动作名
const PERIOD_EDIT_ACTION = '编辑这次经期'

function buildDayRecordActions(day, today, suppressPeriod = false) {
  if (!day.date || day.date > today) return []
  const actions = []
  if (!suppressPeriod) {
    actions.push({
      key: 'period',
      label: day.date === today ? '记经期' : '补记经期'
    })
  }
  actions.push({
    key: 'quick-memory',
    label: '快速记一次'
  })
  actions.push({
    key: 'memory',
    label: day.date === today ? '记欢乐时光' : '补记欢乐时光'
  })
  return actions
}

// 晚于今天的日子没有记录动作；当日弹层用这句持久说明给出下一步，不再只剩标题和关闭键
function buildFutureDayNotice(day, today) {
  if (!day.date || day.date <= today) return null
  return {
    title: '未来日期不能新增记录',
    text: '到了这一天，再来记经期或欢乐时光'
  }
}

function isPeriodActiveOnDate(range, date) {
  if (!range) return false
  return date >= range.startDate && date <= range.endDate
}

// 经期详情行：日期和状态各只算一次。进行中写「开始日至今天」，结束日期不详只写开始日、不用空白日期表达；
// 状态文字只取 cycle.PERIOD_STATUS_OPTIONS。可见行把进行中、结束日期不详写进括号（已结束不加），
// 读屏名（issue #157）说全三种状态并接上作者（作者只在房间已配对时有值），同一天的多条各自可辨
function describePeriodDetail(range, authorLabel, today, noteSummary = '') {
  const dates = range.status === 'unknown-end'
    ? util.formatDisplayDate(range.startDate, { today })
    : util.formatDisplayDateRange(range.startDate, range.endDate, { today })
  const status = periodStatusText(range.status)
  return {
    range: range.status === 'known-end' ? dates : `${dates}（${status}）`,
    ariaLabel: joinAriaParts([PERIOD_EDIT_ACTION, dates, status, authorLabel, noteSummary])
  }
}

function periodStatusText(status) {
  const option = cycle.PERIOD_STATUS_OPTIONS.find(item => item.value === status)
  return option ? option.label : ''
}

// 空的部分直接跳过，不留多余的逗号
function joinAriaParts(parts) {
  return parts.filter(Boolean).join('，')
}

function buildStableDetailKeys(records, type, buildFingerprint) {
  const occurrences = new Map()
  return records.map((record, index) => {
    if (record && record._id) return `${type}:${record._id}`

    const fingerprint = encodeURIComponent(JSON.stringify(buildFingerprint(record || {}, index)))
    const occurrence = occurrences.get(fingerprint) || 0
    occurrences.set(fingerprint, occurrence + 1)
    return `${type}:fallback:${fingerprint}:${occurrence}`
  })
}

function buildPeriodDetailFingerprint(period, today, range) {
  const projectedRange = range || {}
  const detail = cycle.decoratePeriod(period, { today, projectedRange: range })
  return [
    projectedRange.startDate || '',
    projectedRange.endDate || '',
    detail.status || '',
    normalizeKeyText(period.note),
    detail.flow,
    detail.symptoms
  ]
}

function buildMemoryDetailFingerprint(memory) {
  return [memory.date || '', normalizeKeyText(memory.note)]
}

function normalizeKeyText(value) {
  return value === undefined || value === null ? '' : String(value)
}

function buildDayMeanings(day = {}) {
  const meanings = []
  if (day.isToday) {
    meanings.push({
      key: 'today',
      title: '今天',
      text: '这是今天，所以日历会重点高亮。'
    })
  }
  if (day.isPeriod) {
    meanings.push({
      key: 'period',
      title: '经期记录',
      text: day.isOngoingPeriod
        ? '这一天落在进行中的经期范围内（开始日至今天）。'
        : day.isUnknownEndPeriod
          ? '这一天是结束日期不详的经期记录的已知开始日。'
          : '这一天落在已记录的经期范围内。'
    })
  }
  if (day.isMemory) {
    const count = day.memoryCount || 1
    meanings.push({
      key: 'memory',
      title: '欢乐时光',
      text: count >= 2
        ? `这一天有 ${util.formatQuantity(count, '条')}欢乐时光记录。`
        : '这一天有一条欢乐时光记录。'
    })
  }
  if (day.isPredict) {
    meanings.push({
      key: 'predict',
      title: '下次可能开始的日子',
      text: '按之前的记录估的，前后几天都有可能。'
    })
  }
  if (day.holidayName) {
    meanings.push({
      key: 'holiday',
      title: '节日',
      text: hasPublishedHolidayYear(util.parseDate(day.date).getFullYear())
        ? '法定假日，按官方安排放假'
        : '节日按历法标出，放假和调休等官方公布后更新'
    })
  } else if (day.isWorkday) {
    meanings.push({
      key: 'workday',
      title: '调休上班',
      text: '这天是周末，按官方安排调成上班'
    })
  }
  return meanings
}

const DAY_ARIA_MEANING_TEXT = {
  today: '今天',
  'period-ongoing': '经期进行中',
  'period-unknown-end': '结束日期不详',
  memory: '欢乐时光',
  predict: '下次可能开始的日子',
  workday: '调休上班'
}

function buildDayAriaLabel(day, today) {
  if (!day || day.isEmpty || !day.date) return ''
  const parts = [util.formatDisplayDate(day.date, { today, withWeekday: true })]
  if (day.lunarText) parts.push(day.lunarText)
  buildDayMeanings(day).forEach(meaning => {
    if (meaning.key === 'holiday') {
      if (day.holidayName) parts.push(day.holidayName)
      return
    }
    if (meaning.key === 'period') {
      parts.push(day.periodDayCount ? `经期第 ${util.formatQuantity(day.periodDayCount, '天')}` : '经期记录')
      if (day.isOngoingPeriod) parts.push(DAY_ARIA_MEANING_TEXT['period-ongoing'])
      else if (day.isUnknownEndPeriod) parts.push(DAY_ARIA_MEANING_TEXT['period-unknown-end'])
      return
    }
    if (meaning.key === 'memory') {
      parts.push(day.memoryCount >= 2
        ? `${DAY_ARIA_MEANING_TEXT.memory} ${util.formatQuantity(day.memoryCount, '条')}`
        : DAY_ARIA_MEANING_TEXT.memory)
      return
    }
    const text = DAY_ARIA_MEANING_TEXT[meaning.key]
    if (text) parts.push(text)
  })
  return parts.join(' ')
}

function lunarCellLabel(lunarText) {
  if (!lunarText) return ''
  if (lunarText.endsWith('初一')) return lunarText.slice(0, -2)
  return lunarText.slice(-2)
}

module.exports = {
  JUMP_YEAR_MIN,
  JUMP_YEAR_MAX,
  buildHomeCalendarState,
  buildDaySelection,
  buildHomeQuickEntries,
  buildPeriodQuickEntry
}
