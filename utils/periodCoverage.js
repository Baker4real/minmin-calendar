const util = require('./util')

// 显式状态优先；旧记录只有严格合法的结束日期才算已知结束。
function getPeriodStatus(period = {}) {
  if (isPeriodStatus(period.status)) return period.status
  return util.isValidDateString(period.endDate) ? 'known-end' : 'unknown-end'
}

function projectPeriodRange(period, today) {
  if (!period || !util.isValidDateString(period.startDate)) return null
  const end = period.endDate
  if (end !== undefined && end !== null && end !== '' && !util.isValidDateString(end)) return null
  const status = getPeriodStatus(period)
  if (status === 'ongoing') {
    if (!util.isValidDateString(today) || period.startDate > today) return null
    return { startDate: period.startDate, endDate: today, status }
  }
  if (status === 'unknown-end') {
    return { startDate: period.startDate, endDate: period.startDate, status }
  }
  if (!util.isValidDateString(end)) return null
  const range = util.normalizeDateRange(period)
  return range ? { startDate: range.startDate, endDate: range.endDate, status } : null
}

// 只在覆盖这一天的记录里选择：进行中优先，同类取开始日最晚的一条。
function getPeriodOnDate(periods, date, today) {
  if (!util.isValidDateString(date)) return null
  let owner = null
  records(periods).forEach(record => {
    const range = projectPeriodRange(record, today)
    if (!range || date < range.startDate || date > range.endDate) return
    if (!owner || prefers(record, owner.record)) {
      owner = {
        record,
        status: range.status,
        day: util.daysBetween(util.parseDate(range.startDate), util.parseDate(date)) + 1
      }
    }
  })
  return owner
}

// 将所有有效经期投影按日历并集合并为互不相交的连续覆盖段，并记录每段右端边界语义。
function buildMergedPeriodRuns(periods, today) {
  const projected = records(periods)
    .map(record => projectPeriodRange(record, today))
    .filter(Boolean)
    .sort((a, b) => (a.startDate < b.startDate ? -1 : a.startDate > b.startDate ? 1 : a.endDate < b.endDate ? -1 : a.endDate > b.endDate ? 1 : 0))

  const runs = []
  for (const range of projected) {
    const current = runs[runs.length - 1]
    if (!current || civilDay(range.startDate) > civilDay(current.endDate) + 1) {
      runs.push({
        startDate: range.startDate,
        endDate: range.endDate,
        endKind: runEndKind(range.status)
      })
      continue
    }
    if (range.endDate > current.endDate) {
      current.endDate = range.endDate
      current.endKind = runEndKind(range.status)
    } else if (range.endDate === current.endDate) {
      current.endKind = mergeRunEndKind(current.endKind, runEndKind(range.status))
    }
  }
  return runs
}

function getPeriodRunDay(runs, date) {
  if (!Array.isArray(runs) || !util.isValidDateString(date)) return null
  let low = 0
  let high = runs.length - 1
  while (low <= high) {
    const mid = (low + high) >> 1
    const run = runs[mid]
    if (date < run.startDate) {
      high = mid - 1
    } else if (date > run.endDate) {
      low = mid + 1
    } else {
      return {
        startDate: run.startDate,
        endDate: run.endDate,
        endKind: run.endKind,
        offset: civilDay(date) - civilDay(run.startDate),
        hasPrevious: date > run.startDate,
        hasNext: date < run.endDate,
        isOpenEnd: date === run.endDate && run.endKind === 'open',
        isUnknownEnd: date === run.endDate && run.endKind === 'unknown-end'
      }
    }
  }
  return null
}

// month 与日历相同，从 0 开始；先裁到所看月份，再收集并集。
function getMonthCoverage(periods, year, month, today) {
  const dates = new Set()
  const monthStart = `${year}-${String(month + 1).padStart(2, '0')}-01`
  if (!util.isValidDateString(monthStart)) return { dates, count: 0 }
  const monthEnd = util.formatDate(new Date(year, month + 1, 0))
  buildMergedPeriodRuns(periods, today).forEach(run => {
    const start = run.startDate > monthStart ? run.startDate : monthStart
    const end = run.endDate < monthEnd ? run.endDate : monthEnd
    if (start > end) return
    const date = util.parseDate(start)
    while (util.formatDate(date) <= end) {
      dates.add(util.formatDate(date))
      date.setDate(date.getDate() + 1)
    }
  })
  return { dates, count: dates.size }
}

// 被覆盖的日子打开归属记录；进行中开始日前的未覆盖日按所选日新建；其余未覆盖日重开进行中记录。
function decidePeriodRecordForDate(periods, date, { today = '' } = {}) {
  const owner = getPeriodOnDate(periods, date, today)
  if (owner) {
    const ongoing = owner.status === 'ongoing'
    return {
      action: 'open',
      reason: ongoing ? 'ongoing' : 'coverage',
      record: owner.record,
      startDate: owner.record.startDate
    }
  }
  const ongoing = records(periods).reduce((chosen, record) => {
    if (!record || getPeriodStatus(record) !== 'ongoing' || !util.isValidDateString(record.startDate)) return chosen
    return !chosen || prefers(record, chosen) ? record : chosen
  }, null)
  if (ongoing && !(util.isValidDateString(date) && date < ongoing.startDate)) {
    return { action: 'open', reason: 'ongoing', record: ongoing, startDate: ongoing.startDate }
  }
  return { action: 'create', reason: '', record: null, startDate: date }
}

function prefers(candidate, current) {
  const candidateOngoing = getPeriodStatus(candidate) === 'ongoing'
  const currentOngoing = getPeriodStatus(current) === 'ongoing'
  if (candidateOngoing !== currentOngoing) return candidateOngoing
  return candidate.startDate > current.startDate
}

function records(periods) {
  return Array.isArray(periods) ? periods : []
}

function runEndKind(status) {
  if (status === 'ongoing') return 'open'
  if (status === 'unknown-end') return 'unknown-end'
  return 'closed'
}

function mergeRunEndKind(current, next) {
  if (current === 'open' || next === 'open') return 'open'
  if (current === 'closed' || next === 'closed') return 'closed'
  return 'unknown-end'
}

function civilDay(date) {
  const [year, month, day] = date.split('-').map(Number)
  const y = month < 3 ? year - 1 : year
  const m = month < 3 ? month + 9 : month - 3
  return 365 * y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) + Math.floor((153 * m + 2) / 5) + day
}

function isPeriodStatus(value) {
  return value === 'ongoing' || value === 'unknown-end' || value === 'known-end'
}

module.exports = {
  getPeriodStatus,
  projectPeriodRange,
  getPeriodOnDate,
  buildMergedPeriodRuns,
  getPeriodRunDay,
  getMonthCoverage,
  decidePeriodRecordForDate
}
