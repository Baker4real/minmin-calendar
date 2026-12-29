const { getPeriodStatus } = require('./periodCoverage')

const PERIOD_EDIT_PATH = '/pages/period/edit/edit'
const MEMORY_EDIT_PATH = '/pages/memory/edit/edit'
const MEMORY_COUNT_MIN = 1
const MEMORY_COUNT_MAX = 9

function buildPeriodEditUrl(record = {}, context = {}) {
  const completing = context.intent === 'complete'
  const recordStatus = getPeriodStatus(record)
  const explicitStatus = record.status === recordStatus ? recordStatus : ''
  const status = completing ? 'known-end' : recordStatus
  return buildUrl(PERIOD_EDIT_PATH, {
    id: record.id || record._id || '',
    startDate: record.startDate || '',
    // 完成进行中记录时结束日是今天；其余只有已知结束才携带结束日期
    endDate: completing
      ? (context.today || '')
      : (status === 'known-end' ? (record.endDate || '') : ''),
    status: completing ? 'known-end' : explicitStatus,
    flow: record.flow || '',
    symptoms: Array.isArray(record.symptoms) ? record.symptoms.join(',') : '',
    intent: completing ? 'complete' : ''
  })
}

function parsePeriodEditOptions(options = {}, context = {}) {
  const today = context.today || ''
  const symptoms = parseSymptoms(options.symptoms)
  const isEdit = !!options.id
  const startDate = options.startDate || today
  const recordStatus = getPeriodStatus(options)
  // 新增按生效开始日期推导默认状态：记今天默认进行中，补记过去默认已结束。
  // 补记的结束日留空，不用开始日填上；编辑记录的状态统一问经期归属 module。
  const status = isEdit || options.status === recordStatus
    ? recordStatus
    : (startDate < today ? 'known-end' : 'ongoing')
  return {
    id: options.id || '',
    startDate,
    endDate: status === 'known-end' ? (options.endDate || '') : '',
    status,
    flow: options.flow || '',
    symptoms,
    isEdit,
    maxDate: today
  }
}

function buildMemoryEditUrl(record = {}) {
  return buildUrl(MEMORY_EDIT_PATH, {
    id: record.id || record._id || '',
    date: record.date || ''
  })
}

function parseMemoryEditOptions(options = {}, context = {}) {
  const today = context.today || ''
  const isEdit = !!options.id
  return {
    id: options.id || '',
    date: options.date || today,
    ...(isEdit ? {} : { count: parseMemoryCount(options.count) }),
    isEdit,
    maxDate: today
  }
}

function parseMemoryCount(value) {
  const numeric = Number(value)
  if (!Number.isInteger(numeric) || numeric < MEMORY_COUNT_MIN || numeric > MEMORY_COUNT_MAX) {
    return MEMORY_COUNT_MIN
  }
  return numeric
}

function buildUrl(path, query) {
  const params = Object.keys(query)
    .filter(key => query[key] !== undefined && query[key] !== null && query[key] !== '')
    .map(key => `${key}=${encodeURIComponent(String(query[key]))}`)
  return params.length ? `${path}?${params.join('&')}` : path
}

function parseSymptoms(value) {
  const decoded = decodeOption(value)
  if (!decoded) return []
  return decoded.split(',').filter(Boolean)
}

function decodeOption(value, { fallback = '' } = {}) {
  if (!value) return ''
  const stringValue = String(value)
  try {
    return decodeURIComponent(stringValue)
  } catch (error) {
    return fallback === 'raw' ? stringValue : fallback
  }
}

module.exports = {
  buildMemoryEditUrl,
  buildPeriodEditUrl,
  parseMemoryEditOptions,
  parsePeriodEditOptions
}
