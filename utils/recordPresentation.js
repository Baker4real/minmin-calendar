const util = require('./util')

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

// 欢乐时光编辑入口的读屏名（ADR-0010 / ADR-0011）：首页当日详情行和「记录」tab 月份卡行共用这一处。
// 动作 + 日期 + 同日次序（同日多条时有值）；空的部分跳过，不留多余标点。
function memoryEditAriaLabel({ dateText, sequenceLabel } = {}) {
  return ['编辑欢乐时光', dateText, sequenceLabel].filter(Boolean).join('，')
}

module.exports = {
  formatMemoryCountLabel,
  deriveMemorySameDaySequence,
  findMemorySameDaySequence,
  memoryEditAriaLabel
}
