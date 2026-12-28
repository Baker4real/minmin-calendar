const util = require('./util')
const recordPresentation = require('./recordPresentation')

/**
 * 月份键（issue #107）：记录日期（合法 YYYY-MM-DD）所属的公历月份 = 日期前 7 位（YYYY-MM）。
 * 分组模块与记录 tab 的记录变化落点（period.js landOnRecordChange）共用，避免各自内联日期切片
 */
function monthKey(date) {
  return date.slice(0, 7)
}

// 卡头摘要：该月按从新到旧排列后的第一条写下的备注，折成单行。空白备注跳过
function firstNoteExcerpt(records) {
  for (const record of records) {
    const excerpt = recordPresentation.recordNoteSummary(record.note)
    if (excerpt) return excerpt
  }
  return ''
}

// 展开选择的两个取值（issue #109）：页面内存按月份键记「用户点过卡头」的月份，
// 值只有这两个；收敛为模块常量，页面写选择与这里的展开推导共用同一对值。
// 尚未产生任何手动选择时，只默认展开最近一个有记录的月份；一旦有点按或保存落点，
// 页面内存进入手动模式，未选择的月份保持收起（#274）。
const EXPANDED = 'expanded'
const COLLAPSED = 'collapsed'

/**
 * 欢乐时光月份分组（Memory month group，issue #108/#107）：
 * 「记录」tab 欢乐时光分段的显示结构——同一公历月份的 Memory record 放进一张月份卡。
 * 这只是显示归组，不是一种新记录：每条记录保留自己的日期，每月不存任何数据。
 * 条数口径 = 日期落在该月的记录条数，与首页 Monthly recap / 小结的同月计数一致。
 * 分组前提与列表一致：日期都是云端写入时校验过的合法 YYYY-MM-DD。
 * 卡头读屏名（group.ariaLabel）带展开状态，由 applyMemoryMonthExpansion 独家产出；build 不写死。
 * 行读屏名（row.ariaLabel，issue #157）由 build 产出：与首页当日详情共用 recordPresentation.memoryEditAriaLabel
 * （页面只在房间已配对时给行加作者标签）。可见行仍只显示原有字段。
 */
function buildMemoryMonthGroups(memories, options = {}) {
  const today = options.today
  const records = Array.isArray(memories) ? memories : []
  const sequences = recordPresentation.deriveMemorySameDaySequence(records)
  const groupsByKey = new Map()

  records.forEach((memory, index) => {
    const date = memory.date
    const key = monthKey(date)
    let group = groupsByKey.get(key)
    if (!group) {
      group = {
        key,
        year: Number(date.slice(0, 4)),
        month: Number(date.slice(5, 7)),
        count: 0,
        entries: []
      }
      groupsByKey.set(key, group)
    }
    group.count += 1
    group.entries.push({ memory, sequenceLabel: sequences[index].sequenceLabel })
  })

  // 月份从新到旧；组内日期从新到旧，同一天内保持输入顺序（第 1 次 → 第 2 次）
  return [...groupsByKey.values()]
    .sort((a, b) => (a.key < b.key ? 1 : a.key > b.key ? -1 : 0))
    .map(({ entries, ...group }) => {
      const records = entries
        .sort((a, b) => (a.memory.date < b.memory.date ? 1 : a.memory.date > b.memory.date ? -1 : 0))
        .map(({ memory, sequenceLabel }) => memoryRow(memory, today, sequenceLabel))
      return {
        ...group,
        records,
        excerpt: firstNoteExcerpt(records),
        title: `${group.year}年${group.month}月 · ${util.formatQuantity(group.count, '条')}`
      }
    })
}

// 原始日期只用于排序，编辑按 id 回读共享记录。日期和星期共用一次格式化。
function memoryRow(memory, today, sequenceLabel = '') {
  const [dayLabel, weekday] = util.formatDisplayDate(memory.date, { today, withWeekday: true }).split(' ')
  const { _id, authorLabel } = memory
  const note = memory.note && memory.note.trim() ? memory.note : ''
  return {
    _id, dayLabel, weekday, note,
    ...(sequenceLabel ? { sequenceLabel } : {}),
    ...(authorLabel ? { authorLabel } : {}),
    ariaLabel: recordPresentation.memoryEditAriaLabel({ dateText: dayLabel, sequenceLabel, note, authorLabel })
  }
}

// 清理已不存在月份的过期手动展开键，避免删空某月后把剩余月份全部锁在收起态。
function pruneMemoryMonthChoices(choices, groups) {
  const manual = choices || {}
  const existingKeys = new Set((Array.isArray(groups) ? groups : []).map(group => group.key))
  const next = {}
  for (const [key, value] of Object.entries(manual)) {
    if (existingKeys.has(key)) next[key] = value
  }
  return next
}

/**
 * 展开推导（issue #109 / #274）：月份卡的展开/收起是显示状态，
 * 不进数据、不落本地存储。没有任何手动选择时，排序后的首月展开，其余月份收起并露出条数与摘要；
 * 一旦用户点过卡头，未选择的月份收起，选择按月份键覆盖（页面内存持有 choices，见 period.js）。
 * 保存成功后页面把保存结果所在月份记为展开，也因此进入手动模式；之后新出现的月份同样收起。
 * 幂等：对已装饰的分组重复应用结果不变（toggle 只翻转目标月份的选择）。
 * 卡头读屏名「YYYY年M月，N 条欢乐时光，已展开/已收起」由本函数独家产出——
 * 展开态只有这里有，build 不写死一版再被覆写。
 */
function applyMemoryMonthExpansion(groups, choices) {
  const list = Array.isArray(groups) ? groups : []
  const manual = pruneMemoryMonthChoices(choices, list)
  const hasManualChoices = Object.keys(manual).length > 0
  return list.map((group, index) => {
    const expanded = hasManualChoices ? manual[group.key] === EXPANDED : index === 0
    const status = expanded ? '已展开' : '已收起'
    const detail = !expanded && group.excerpt ? `${group.excerpt}，${status}` : status
    return {
      ...group,
      expanded,
      ariaLabel: `${group.year}年${group.month}月，${util.formatQuantity(group.count, '条')}欢乐时光，${detail}`
    }
  })
}

module.exports = {
  monthKey,
  EXPANDED,
  COLLAPSED,
  buildMemoryMonthGroups,
  pruneMemoryMonthChoices,
  applyMemoryMonthExpansion
}
