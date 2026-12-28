const util = require('./util')
const cycle = require('./cycle')
const periodCoverage = require('./periodCoverage')
const recordPresentation = require('./recordPresentation')

// 周期概览只按已同步的经期计算：未同步时平均值留空，模板显示占位（--）。
// 按最近最多 6 次已完成时长中位数取值时标题为「通常持续」，回退已完成记录算术均值或无可靠统计时为「平均持续」。
function periodStats({ records = [], synced = false } = {}) {
  if (!synced) return { avgCycle: null, avgDuration: null, durationLabel: '平均持续' }
  const list = Array.isArray(records) ? records : []
  const prediction = cycle.predictNextPeriod(list)
  // 预测持续时长落在五天默认档时不冒充已知统计，只退回已完成记录的平均。
  const usesTypicalDuration = prediction.canPredict && prediction.durationSource !== 'default' && prediction.avgDuration > 0
  return {
    avgCycle: prediction.canPredict ? prediction.avgCycle : null,
    avgDuration: usesTypicalDuration ? prediction.avgDuration : calculateAverageDuration(list),
    durationLabel: usesTypicalDuration ? '通常持续' : '平均持续'
  }
}

function calculateAverageDuration(periods = []) {
  const durations = periods
    .map(cycle.getPeriodDuration)
    .filter(duration => duration > 0)

  if (!durations.length) return null
  const total = durations.reduce((sum, duration) => sum + duration, 0)
  return Math.round(total / durations.length)
}

function periodFold(title, expanded) {
  const toggleLabel = expanded ? '收起' : '展开'
  return { expanded, toggleLabel, ariaLabel: `${title}，${expanded ? '已展开' : '已收起'}，${toggleLabel}经期记录` }
}

// 收展只改命中的标题，不重新排序、装饰记录或计算月尺。
function periodFoldPatch(root, title, expanded) {
  return Object.fromEntries(Object.entries(periodFold(title, expanded)).map(([key, value]) => [`${root}.${key}`, value]))
}

// 经期月份分组（Period month group）：按年份、月份、开始日稳定倒序展示；
// 跨月、跨年记录只按开始年月归入一次，不改变记录身份、时长或日历覆盖。
// 年份与月份默认全部展开；仅页面内存显式记为 false 时收起。
function buildPeriodGroups(records, { monthChoices = {}, yearChoices = {}, today, paired = false } = {}) {
  const periods = Array.isArray(records)
    ? [...records].sort((a, b) => b.startDate.localeCompare(a.startDate))
    : []
  const monthsMap = monthChoices || {}
  const yearsMap = yearChoices || {}
  const years = []
  for (const record of periods) {
    const key = record.startDate.slice(0, 7)
    const yearKey = key.slice(0, 4)
    let year = years[years.length - 1]
    if (!year || year.key !== yearKey) {
      const title = `${yearKey}年`
      year = { key: yearKey, title, ...periodFold(title, yearsMap[yearKey] !== false), months: [] }
      years.push(year)
    }
    let month = year.months[year.months.length - 1]
    if (!month || month.key !== key) {
      const monthNumber = Number(key.slice(5))
      const title = `${monthNumber}月`
      month = {
        key,
        title,
        ...periodFold(year.title + title, monthsMap[key] !== false),
        count: 0,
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
  const authorLabel = recordPresentation.recordAuthorLabel(record, { paired })
  return {
    _id: record._id,
    status,
    dateLabel,
    durationText,
    flowLabel,
    symptomLabels,
    rangeSummary: [rangeSummary, status === 'known-end' && durationText, authorLabel, recordPresentation.recordNoteSummary(record.note)]
      .filter(Boolean).join('，'),
    note: record.note || '',
    ...(authorLabel ? { authorLabel } : {}),
    ruler: projectedRange && {
      first: Number(projectedRange.startDate.slice(8)),
      last: projectedRange.endDate.slice(0, 7) === month.key ? Number(projectedRange.endDate.slice(8)) : month.days
    }
  }
}

// 清理已删空年份和已删空月份的过期折叠选择，避免后续同伴或本人再在该月新增记录时被旧 false 键锁死在收起态。
function prunePeriodFoldChoices({ yearChoices, monthChoices, groups } = {}) {
  const existingYears = new Set()
  const existingMonths = new Set()
  for (const year of Array.isArray(groups) ? groups : []) {
    if (!year || !year.key) continue
    existingYears.add(year.key)
    for (const month of Array.isArray(year.months) ? year.months : []) {
      if (month && month.key) existingMonths.add(month.key)
    }
  }
  const nextYearChoices = {}
  for (const [key, value] of Object.entries(yearChoices || {})) {
    if (existingYears.has(key)) nextYearChoices[key] = value
  }
  const nextMonthChoices = {}
  for (const [key, value] of Object.entries(monthChoices || {})) {
    if (existingMonths.has(key)) nextMonthChoices[key] = value
  }
  return {
    yearChoices: nextYearChoices,
    monthChoices: nextMonthChoices
  }
}

module.exports = {
  periodStats,
  buildPeriodGroups,
  periodFoldPatch,
  prunePeriodFoldChoices
}
