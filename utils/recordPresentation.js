const util = require('./util')

// 记录作者标签：只在房间已配对且 createdByMe 为布尔值时给出「我记的 / TA 记的」。
function recordAuthorLabel(record, { paired = false } = {}) {
  if (paired !== true) return ''
  if (!record || typeof record.createdByMe !== 'boolean') return ''
  return record.createdByMe ? '我记的' : 'TA 记的'
}

// 读屏名里的备注摘要（issue #157）：折成单行，只取开头 20 个字，超出用「…」收尾；
// 空白备注返回空串，由拼读屏名的一方跳过。
const NOTE_SUMMARY_MAX_CHARS = 20

function recordNoteSummary(note) {
  const text = String(note || '').replace(/\s+/g, ' ').trim()
  const chars = Array.from(text)
  if (chars.length <= NOTE_SUMMARY_MAX_CHARS) return text
  return `${chars.slice(0, NOTE_SUMMARY_MAX_CHARS).join('').trim()}…`
}

const MEMORY_EMPTY_NOTE = '未写正文'
const EMPTY_SAME_DAY_SEQUENCE = Object.freeze({ sequence: 0, sameDayCount: 0, sequenceLabel: '' })

// 欢乐时光同日计数展示（ADR-0010）：1 条或以下为空，2–9 返回数字，超过 9 返回 '9+'。
// 日历格、几何账本与月度唱片共用这一处，不在多处重复阈值判断。
function formatMemoryCountLabel(count) {
  const value = Number(count)
  if (!Number.isFinite(value) || value < 2) return ''
  if (value > 9) return '9+'
  return String(Math.floor(value))
}

// 欢乐时光同日次序（ADR-0010）：同一公历日期仅 1 条时序号为空，有 2 条及以上时按输入顺序
// 从 1 递增派生「第 1 次」「第 2 次」；序号不写入记录，删减或改日期后按现存列表动态重算。
function deriveMemorySameDaySequence(memories) {
  if (!Array.isArray(memories) || memories.length === 0) return []
  const counts = new Map()
  for (const memory of memories) {
    const date = memory && memory.date
    if (!util.isValidDateString(date)) continue
    counts.set(date, (counts.get(date) || 0) + 1)
  }
  const seen = new Map()
  return memories.map(memory => {
    const date = memory && memory.date
    if (!util.isValidDateString(date)) return { ...EMPTY_SAME_DAY_SEQUENCE }
    const sameDayCount = counts.get(date) || 0
    if (sameDayCount < 2) return { sequence: 0, sameDayCount, sequenceLabel: '' }
    const sequence = (seen.get(date) || 0) + 1
    seen.set(date, sequence)
    return { sequence, sameDayCount, sequenceLabel: `第 ${util.formatQuantity(sequence, '次')}` }
  })
}

function findMemorySameDaySequence(memories, id) {
  const targetId = id != null ? String(id) : ''
  if (!targetId || !Array.isArray(memories)) return { ...EMPTY_SAME_DAY_SEQUENCE }
  const index = memories.findIndex(memory => memory && String(memory._id || memory.id || '') === targetId)
  if (index < 0) return { ...EMPTY_SAME_DAY_SEQUENCE }
  return deriveMemorySameDaySequence(memories)[index]
}

// 欢乐时光编辑入口的读屏名（issue #157 / ADR-0010）：首页当日详情行和「记录」tab 月份卡行共用这一处。
// 动作 + 日期 + 同日次序（同日多条时有值） + 非空备注的短摘要 + 作者（只在房间已配对时有值）；空的部分跳过，不留多余标点。
function memoryEditAriaLabel({ dateText, sequenceLabel, note, authorLabel } = {}) {
  return ['编辑欢乐时光', dateText, sequenceLabel, recordNoteSummary(note), authorLabel].filter(Boolean).join('，')
}

module.exports = {
  MEMORY_EMPTY_NOTE,
  formatMemoryCountLabel,
  deriveMemorySameDaySequence,
  findMemorySameDaySequence,
  recordAuthorLabel,
  recordNoteSummary,
  memoryEditAriaLabel
}
