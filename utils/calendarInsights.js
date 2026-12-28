const cycle = require('./cycle')
const periodCoverage = require('./periodCoverage')
const recordPresentation = require('./recordPresentation')
const util = require('./util')

const CONFIDENCE_COPY = {
  high: '最近几次很规律，估得比较准',
  medium: '已经有几次记录，大致可以参考',
  low: '记录还不多，仅供参考'
}

function buildPredictionExplanation(prediction, periods = [], options = {}) {
  const today = options.today || util.formatDate(new Date())
  const status = cycle.buildHomeStatusLine(periods, { today, prediction }).status
  const leadingLine = buildOverdueLeadingLine(periods, today, status)
  if (!prediction || !prediction.canPredict) {
    const summary = [leadingLine, cycle.buildPredictionThresholdText(periods)].filter(Boolean).join('\n')
    return {
      available: false,
      title: '预测说明',
      summary,
      lines: [],
      lineItems: []
    }
  }

  if (status === 'late' || status === 'late-too-long') {
    const lateDays = util.daysBetween(util.parseDate(prediction.nextStart), util.parseDate(today))
    const lines = [
      '已经开始了就记经期；漏记了，在日历上点那一天补记',
      '根据记录估算，不是医疗建议'
    ]
    return {
      available: true,
      title: '预测说明',
      summary: `原本估在 ${prediction.nextDisplay} 前后 ${util.formatQuantity(windowDays(prediction), '天')}，现在已经过了 ${util.formatQuantity(lateDays, '天')}`,
      lines,
      lineItems: buildTextItems(lines, 'prediction'),
      periodAction: { label: '记经期' }
    }
  }

  const lines = [`参考最近 ${util.formatQuantity(prediction.usedCycleCount, '次')}有效周期`]
  lines.push(formatDurationLine(prediction))
  lines.push(spokenConfidence(prediction))

  if (prediction.ignoredCycleCount > 0) {
    lines.push(`已忽略 ${util.formatQuantity(prediction.ignoredCycleCount, '次')}波动较大的记录`)
  }

  lines.push('根据记录估算，不是医疗建议')

  return {
    available: true,
    title: '预测说明',
    // 窗口从句另起一行（<text> 里的换行即断行）：整句折行时 430px 宽下「口」会单独落在第二行
    summary: [leadingLine, `预计 ${prediction.nextDisplay} 开始，\n前后 ${util.formatQuantity(windowDays(prediction), '天')}是可能开始的窗口`].filter(Boolean).join('\n'),
    lines,
    lineItems: buildTextItems(lines, 'prediction')
  }
}

function buildOverdueLeadingLine(periods, today, status) {
  if (status !== 'in-period') return ''
  const active = periodCoverage.getPeriodOnDate(periods, today, today)
  if (!active || active.status !== 'ongoing') return ''
  const length = cycle.describeKnownPeriodLength({ startDate: active.record.startDate, endDate: today, periods })
  if (!length.exceedsExpected) return ''
  return `这次已经 ${util.formatQuantity(length.days, '天')}，比预期的 ${util.formatQuantity(length.expectedDays, '天')}多；结束了就点「记结束」`
}

function buildMonthlyRecap({
  year,
  month,
  periods = [],
  memories = [],
  periodsSynced = true,
  memoriesSynced = true,
  prediction = null,
  today = util.formatDate(new Date())
}) {
  const monthStart = `${year}-${pad2(month + 1)}-01`
  const monthEnd = `${year}-${pad2(month + 1)}-${pad2(new Date(year, month + 1, 0).getDate())}`
  const monthPeriods = periods.filter(period => overlapsMonth(period, monthStart, monthEnd, today))
  const monthMemories = memories.filter(memory => isDateString(memory.date) && memory.date >= monthStart && memory.date <= monthEnd)
  // 未同步时仍列出本地明细，只有完整集合才能给出月总数（包括零）。
  const coverage = periodsSynced ? periodCoverage.getMonthCoverage(periods, year, month, today) : null
  const periodDays = coverage ? coverage.count : null
  const memoryCount = memoriesSynced ? monthMemories.length : null
  const highlights = []
  const highlightItems = []
  const detailRanges = []
  const addHighlight = (kind, text, dateBadge, start, end = start) => {
    if (!text) return
    highlights.push(text)
    // 与明细同序，跨月范围只裁定位用的日号，不截断原文。
    detailRanges.push({
      startDay: Number((start < monthStart ? monthStart : start).slice(-2)),
      endDay: Number((end > monthEnd ? monthEnd : end).slice(-2))
    })
    const summaryStart = text.indexOf('，')
    highlightItems.push({
      key: `recap:${highlightItems.length}`,
      kind,
      text,
      dateBadge,
      summary: summaryStart < 0 ? text : text.slice(summaryStart + 1)
    })
  }

  const periodRanges = []
  monthPeriods.forEach(period => {
    const range = normalizePeriodRange(period, today)
    if (!range) return
    const dateBadge = range.status === 'unknown-end'
      ? util.formatDisplayDate(range.startDate, { today })
      : util.formatDisplayDateRange(range.startDate, range.endDate, { today })
    periodRanges.push(range)
    addHighlight('period', formatPeriodHighlight(period, monthStart, monthEnd, today), dateBadge, range.startDate, range.endDate)
  })

  formatMemoryHighlights(monthMemories, today).forEach((highlight, index) => {
    addHighlight('memory', highlight.text, highlight.dateBadge, monthMemories[index].date)
  })

  const shareTitle = `${year}年${month + 1}月小结`
  const { periodSummary, periodCaption } = periodsSynced
    ? formatPeriodSummary(monthPeriods, periodDays, monthStart, monthEnd, today)
    : { periodSummary: '本月经期未同步', periodCaption: '经期未同步' }
  const memorySummary = !memoriesSynced ? '本月欢乐时光未同步'
    : memoryCount === 0 ? '本月还没有欢乐时光'
      : `留下 ${util.formatQuantity(memoryCount, '条')}欢乐时光`
  const predictionSummary = periodsSynced ? formatPredictionSummary(prediction) : '经期未同步，暂不预测'
  const shareLines = [shareTitle, periodSummary, memorySummary, predictionSummary, ...highlights]
  const periodLabel = periodsSynced ? `经期 ${util.formatQuantity(periodDays, '天')}` : '经期未同步'
  const memoryLabel = memoriesSynced ? `欢乐时光 ${util.formatQuantity(memoryCount, '条')}` : '欢乐时光未同步'
  const summaryCaption = `${periodLabel} · ${memoryLabel}`
  const hasPeriodDetails = highlightItems.some(item => item.kind === 'period')
  const hasMemoryDetails = highlightItems.some(item => item.kind === 'memory')
  const { copyLabel, copyScopeHint, copyAriaLabel } = buildCopyDisclosure({
    periodsSynced,
    memoriesSynced,
    hasPeriodDetails,
    hasMemoryDetails
  })

  return {
    title: '本月小结',
    subtitle: `${year}年${month + 1}月`,
    shareTitle,
    periodSummary,
    periodCaption,
    memorySummary,
    memoryCaption: memoryLabel,
    predictionSummary,
    summaryCaption,
    summaryLine: `本月 ${summaryCaption}`,
    periodDays,
    memoryCount,
    highlights,
    highlightItems,
    detailRanges,
    vinylTicks: coverage && memoriesSynced ? Array.from({ length: util.getDaysInMonth(year, month) }, (_, i) => i + 1) : [],
    vinyl: coverage && memoriesSynced
      ? buildVinyl(year, month, coverage.dates, periodRanges, monthMemories.map(memory => memory.date))
      : null,
    copyLabel,
    copyScopeHint,
    copyAriaLabel,
    shareText: shareLines.filter(Boolean).join('\n')
  }
}

// 复制按钮文案、按钮上方范围提示与读屏名同源派生，和 shareText 实际带出的明细、正文及未同步项保持一致。
function buildCopyDisclosure({ periodsSynced, memoriesSynced, hasPeriodDetails, hasMemoryDetails }) {
  const allSynced = periodsSynced && memoriesSynced
  const copyLabel = allSynced ? '复制整月小结' : '复制已知小结'
  let includedPart = ''
  if (hasPeriodDetails && hasMemoryDetails) {
    if (allSynced) includedPart = '含经期明细和欢乐时光正文'
    else if (periodsSynced) includedPart = '含经期明细和已知欢乐时光正文'
    else includedPart = '含已知经期明细和欢乐时光正文'
  } else if (hasPeriodDetails) {
    includedPart = periodsSynced ? '含经期明细' : '含已知经期明细'
  } else if (hasMemoryDetails) {
    includedPart = memoriesSynced ? '含欢乐时光正文' : '含已知欢乐时光正文'
  } else if (allSynced) {
    includedPart = '仅含本月汇总'
  } else if (periodsSynced) {
    includedPart = '仅含已知经期汇总'
  } else if (memoriesSynced) {
    includedPart = '仅含已知欢乐时光汇总'
  }

  let copyScopeHint
  if (allSynced) {
    copyScopeHint = includedPart
  } else {
    const unsyncedPart = !periodsSynced && !memoriesSynced
      ? '经期和欢乐时光未同步'
      : !periodsSynced ? '经期未同步' : '欢乐时光未同步'
    copyScopeHint = includedPart ? `${includedPart}，${unsyncedPart}` : `${unsyncedPart}，仅含同步状态`
  }

  return {
    copyLabel,
    copyScopeHint,
    copyAriaLabel: `${copyLabel}，${copyScopeHint}`
  }
}

function buildVinyl(year, month, dates, ranges, memoryDates) {
  const arcs = []
  const spans = ranges.filter(range => range.status !== 'unknown-end')
  for (const date of [...dates].sort()) {
    const day = Number(date.slice(-2))
    const last = arcs[arcs.length - 1]
    if (!spans.some(range => range.startDate <= date && date <= range.endDate)) {
      arcs.push({ startDay: day, endDay: day, openEnd: false, point: true })
      continue
    }
    const openEnd = spans.some(range => range.status === 'ongoing' && range.endDate === date)
    if (last && !last.point && last.endDay + 1 === day) {
      last.endDay = day
      last.openEnd = openEnd
    } else {
      arcs.push({ startDay: day, endDay: day, openEnd })
    }
  }
  const counts = new Map()
  for (const date of memoryDates) {
    const day = Number(date.slice(-2))
    counts.set(day, (counts.get(day) || 0) + 1)
  }
  const hearts = [...counts].sort(([a], [b]) => a - b).map(([day, count]) => ({ day, count }))
  return { year, month, dayCount: util.getDaysInMonth(year, month), arcs, hearts }
}

function spokenConfidence(prediction) {
  return CONFIDENCE_COPY[prediction.confidence] || CONFIDENCE_COPY.low
}

function windowDays(prediction) {
  return util.daysBetween(util.parseDate(prediction.nextStart), util.parseDate(prediction.rangeEnd))
}

function formatPredictionSummary(prediction) {
  if (!prediction || !prediction.canPredict) return '下次预测暂无，记录更多后会更稳'
  return `下次预测 ${prediction.nextDisplay}，区间 ${prediction.rangeDisplay}，${spokenConfidence(prediction)}`
}

// 预测持续天数按来源措辞：已知历史按最近最多 6 次已完成记录中位数取「通常持续」，
// 五天默认不冒充已知天数，写明是估计的兜底值
function formatDurationLine(prediction) {
  if (prediction.durationSource === 'default') {
    return `平均周期 ${util.formatQuantity(prediction.avgCycle, '天')}，经期时长暂无已知记录，先按默认 ${util.formatQuantity(prediction.avgDuration, '天')}估`
  }
  return `平均周期 ${util.formatQuantity(prediction.avgCycle, '天')}，通常持续 ${util.formatQuantity(prediction.avgDuration, '天')}（按最近最多 ${util.formatQuantity(6, '次')}已完成记录中位数）`
}

function formatPeriodSummary(monthPeriods, periodDays, monthStart, monthEnd, today) {
  if (!monthPeriods.length) return { periodSummary: '本月暂无经期记录', periodCaption: '暂无经期记录' }

  const spanning = monthPeriods.some(period => {
    const range = normalizePeriodRange(period, today)
    return range && !isPeriodFullyInMonth(range, monthStart, monthEnd)
  })
  const days = util.formatQuantity(periodDays, '天')
  // 跨月只报本月覆盖天数，避免把跨入的经期算作本月新增。
  if (spanning) return { periodSummary: `本月 ${days}`, periodCaption: `本月经期 ${days}` }
  const count = util.formatQuantity(monthPeriods.length, '次')
  return { periodSummary: `本月记录了 ${count}经期，共 ${days}`, periodCaption: `经期 ${count}，共 ${days}` }
}

function formatPeriodHighlight(period, monthStart, monthEnd, today) {
  const range = normalizePeriodRange(period, today)
  if (!range) return ''

  const detail = cycle.decoratePeriod({
    ...period,
    startDate: range.startDate,
    endDate: range.endDate
  }, { today })

  // 进行中与结束日期不详没有精确经期时长，不写「整段 N 天」；只报本月天数
  if (range.status === 'ongoing') {
    const parts = [`经期：${util.formatDisplayDateRange(range.startDate, range.endDate, { today })}，进行中`]
    parts.push(`本月 ${util.formatQuantity(getPeriodDaysInMonth(period, monthStart, monthEnd, today), '天')}`)
    if (detail.flowLabel) parts.push(`经量 ${detail.flowLabel}`)
    if (detail.symptomText) parts.push(detail.symptomText)
    return parts.join('，')
  }
  if (range.status === 'unknown-end') {
    const parts = [`经期：${util.formatDisplayDate(range.startDate, { today })}，结束日期不详`]
    if (detail.flowLabel) parts.push(`经量 ${detail.flowLabel}`)
    if (detail.symptomText) parts.push(detail.symptomText)
    return parts.join('，')
  }

  const duration = cycle.getPeriodDuration(period)
  const parts = [`经期：${util.formatDisplayDateRange(detail.startDate, detail.endDate, { today })}`]
  if (isPeriodFullyInMonth(range, monthStart, monthEnd)) {
    parts.push(util.formatQuantity(duration, '天'))
  } else {
    parts.push(`整段 ${util.formatQuantity(duration, '天')}`, `本月 ${util.formatQuantity(getPeriodDaysInMonth(period, monthStart, monthEnd, today), '天')}`)
  }
  if (detail.flowLabel) parts.push(`经量 ${detail.flowLabel}`)
  if (detail.symptomText) parts.push(detail.symptomText)
  return parts.join('，')
}

function formatMemoryHighlights(memories, today) {
  const sequences = recordPresentation.deriveMemorySameDaySequence(memories)
  return memories.map((memory, index) => {
    const dateBadge = util.formatDisplayDate(memory.date, { today })
    const sequenceLabel = sequences[index].sequenceLabel
    return {
      text: [`欢乐时光：${dateBadge}`, sequenceLabel, normalizeMemoryNote(memory)].filter(Boolean).join('，'),
      dateBadge
    }
  })
}

function normalizeMemoryNote(memory) {
  const note = typeof memory.note === 'string' ? memory.note.trim() : ''
  return note || recordPresentation.MEMORY_EMPTY_NOTE
}

function overlapsMonth(period, monthStart, monthEnd, today) {
  const range = normalizePeriodRange(period, today)
  if (!range) return false
  return range.endDate >= monthStart && range.startDate <= monthEnd
}

function isPeriodFullyInMonth(range, monthStart, monthEnd) {
  return range.startDate >= monthStart && range.endDate <= monthEnd
}

function getPeriodDaysInMonth(period, monthStart, monthEnd, today) {
  const range = normalizePeriodRange(period, today)
  if (!range) return 0

  const startDate = range.startDate > monthStart ? range.startDate : monthStart
  const endDate = range.endDate < monthEnd ? range.endDate : monthEnd
  if (startDate > endDate) return 0
  return util.daysBetween(util.parseDate(startDate), util.parseDate(endDate)) + 1
}

function pad2(value) {
  return String(value).padStart(2, '0')
}

function buildTextItems(lines, prefix) {
  return lines.map((text, index) => ({
    key: `${prefix}:${index}`,
    text
  }))
}

function normalizePeriodRange(period, today) {
  return periodCoverage.projectPeriodRange(period, today)
}

function isDateString(value) {
  return util.isValidDateString(value)
}

module.exports = {
  buildPredictionExplanation,
  buildMonthlyRecap
}
