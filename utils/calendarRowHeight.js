// 首页日历几何账本（issue #153）：行高、格内内容最小高度、清爽密度是否合并信息行、记录入口是否在首屏，
// 由同一组输入一次算出。这里的数字都对应 pages/index/index.wxss 里的实际槽位，CSS 仍负责真实尺寸；
// tests/narrow-screen-geometry.test.js 与 tests/calendar-micro-labels.test.js 逐项核对两边一致。
// 换算口径：750rpx = 视口宽。流光丝缎将清爽槽位升至 20rpx 后行高上限同步增加 8rpx，下限是 44px 触控高度；
// 格内内容放不下时行高停在内容最小高度，不裁切、不缩字，记录入口改由页面自然滚动触达。

const ROW_CAP_RPX = { full: 160, compact: 156 }
const ROW_FLOOR_PX = 44
const DIAL_FLOOR_PX = 128
const STICKY_NAV_CHROME_RPX = 42
const STICKY_CONTROL_RPX = 88
const STICKY_CONTROL_FLOOR_PX = 44

// 首屏文档流：吸顶区占位、可缩圆盘（另以 px 计算）、选日摘要、可选的欢迎/邀请与行内重试、周头、网格上下内边距、记录入口。
// 月份固定占位 42rpx + max(88rpx, 44px)（375px 及以上为 130rpx），摘要后的状态行自占 max(88rpx, 44px)，
// 滚动时一起留在顶栏下；内嵌「今」不占独立行（issue #336）。
const FIRST_SCREEN_RPX = {
  stickySpacer: STICKY_NAV_CHROME_RPX + 2 * STICKY_CONTROL_RPX,
  daySummary: 88,
  // 一次性配对欢迎条与等待邀请条共用：上下外边距 8 + 8，caption 26rpx × 1.4 的两行，加内边距 13.2 + 17.2
  partnerWelcome: 119.2,
  // 行内同步重试行：最小高 88 + 下外边距 8，文案一行
  refreshRetry: 96,
  weekHeader: 50,
  gridPadding: 12,
  quickActions: 124
}
// 月份导航无外框；R5 吸顶底边 1px + 合并日历卡上下 2px。
const FIRST_SCREEN_BORDER_PX = 3

// 格内纵向槽位，自上而下：每行是上外边距 + 盒高。最后一行装标记，「预」胶囊比它高时向下垂出。
// full：日期、农历、节日/调休、标记，顶对齐；经期色带借用农历行后的绝对定位槽。
// compact：日期、经期细条、节日/调休、标记，居中；所有日期都保留细条槽以维持对齐。
// merged：清爽密度空间不足时把节日/调休和标记并成日期下的一行，顶对齐；细条仍占独立槽。
const CELL_RPX = {
  full: {
    align: 'top',
    paddingTop: 4,
    paddingBottom: 4,
    stack: [
      { gap: 0, height: 32 },
      { gap: 2, height: 34 },
      { gap: 0, height: 38 },
      { gap: 4, height: 30 }
    ]
  },
  compact: {
    align: 'center',
    paddingTop: 4,
    paddingBottom: 12,
    stack: [
      { gap: 0, height: 38 },
      { gap: 2, height: 20 },
      { gap: 2, height: 34 },
      { gap: 6, height: 30 }
    ]
  },
  merged: {
    align: 'top',
    paddingTop: 8,
    paddingBottom: 4,
    stack: [
      { gap: 0, height: 38 },
      { gap: 2, height: 20 },
      { gap: 2, height: 42 }
    ]
  }
}
const PREDICT_MARK_RPX = 42
// 格底留白：垂出的「预」底边离格子下沿至少这么多。下一行的今天胶囊和经期色带从格子顶上画起，「预」不能贴上去。
// issue #162 之前这 3rpx 留给今天的整格内描边；今天改成日期胶囊后数值不变，行高与合并判定都不变
const EDGE_CLEARANCE_RPX = 3

function cellContentMinRpx(layout) {
  const cell = CELL_RPX[layout]
  const stack = cell.stack.reduce((sum, slot) => sum + slot.gap + slot.height, 0)
  const overhang = Math.max(0, PREDICT_MARK_RPX - cell.stack[cell.stack.length - 1].height)
  if (cell.align === 'center') {
    // 居中：内容盒装下整列；整列居中后，垂出的「预」底边仍要留出格底留白
    return Math.max(
      cell.paddingTop + stack + cell.paddingBottom,
      cell.paddingTop - cell.paddingBottom + stack + 2 * (overhang + EDGE_CLEARANCE_RPX)
    )
  }
  // 顶对齐：内容盒装下整列，最低处（垂出的「预」）还要留出格底留白
  return cell.paddingTop + stack + Math.max(cell.paddingBottom, overhang + EDGE_CLEARANCE_RPX)
}

// 合并信息行的横向账本：节日/调休胶囊 + 4rpx + ♥（含可选同日计数）/「预」须放进一列（格子没有水平内边距）。
// 字宽按上限算（CJK 1em、数字 0.6em、加号 0.7em），宁可少合并也不裁切。只有节日或只有标记的日子与常规清爽格对应那一行同宽，不挡合并。
const INFO_ROW_RPX = {
  contentPadding: 24,
  gridPadding: 10,
  columnPercent: 14.28,
  tagFont: 24,
  tagPadding: 8,
  heart: 24,
  memoryCountFont: 24,
  memoryCountGap: 2,
  predictFont: 26,
  predictPadding: 10,
  predictMinWidth: 36,
  marksGap: 4,
  infoGap: 4
}
const INFO_ROW_BORDER_PX = { grid: 1, workday: 1, predict: 1 }

function memoryCountLabelOf(day) {
  if (!day || (!day.isMemory && !(day.memoryCount > 0))) return ''
  if (typeof day.memoryCountLabel === 'string' && day.memoryCountLabel) return day.memoryCountLabel
  const count = Number(day.memoryCount) || 0
  if (count > 9) return '9+'
  if (count >= 2) return String(count)
  return ''
}

function infoRowFits(day, viewportWidth) {
  if (!day || day.isEmpty) return true
  const pxPerRpx = viewportWidth / 750
  const infoRpx = INFO_ROW_RPX
  const tagChars = day.holidayName ? Array.from(String(day.holidayName)).length : (day.isWorkday ? 1 : 0)
  const tagPx = tagChars
    ? (tagChars * infoRpx.tagFont + 2 * infoRpx.tagPadding) * pxPerRpx + (day.holidayName ? 0 : 2 * INFO_ROW_BORDER_PX.workday)
    : 0
  const countLabel = memoryCountLabelOf(day)
  const countCharsRpx = countLabel
    ? Array.from(countLabel).reduce((sum, ch) => sum + (/\d/.test(ch) ? 0.6 : 0.7), 0) * infoRpx.memoryCountFont
    : 0
  const heartPx = (day.isMemory || countLabel)
    ? (infoRpx.heart + (countLabel ? infoRpx.memoryCountGap + countCharsRpx : 0)) * pxPerRpx
    : 0
  const predictPx = day.isPredict
    ? Math.max(
      infoRpx.predictMinWidth * pxPerRpx,
      (infoRpx.predictFont + 2 * infoRpx.predictPadding) * pxPerRpx + 2 * INFO_ROW_BORDER_PX.predict
    )
    : 0
  const marksPx = heartPx + predictPx + (heartPx && predictPx ? infoRpx.marksGap * pxPerRpx : 0)
  if (!tagPx || !marksPx) return true
  const columnPx = (viewportWidth - 2 * (infoRpx.contentPadding + infoRpx.gridPadding) * pxPerRpx - 2 * INFO_ROW_BORDER_PX.grid) *
    infoRpx.columnPercent / 100
  return tagPx + infoRpx.infoGap * pxPerRpx + marksPx <= columnPx + 1e-6
}

function floor2(value) {
  return Math.floor(value * 100 + 1e-9) / 100
}

function ceil2(value) {
  return Math.ceil(value * 100 - 1e-9) / 100
}

function computeCalendarRowHeight({
  viewportWidth,
  viewportHeight,
  navBarHeightPx = 0,
  density = 'compact',
  days = [],
  showPartnerWelcome = false,
  showRefreshRetry = false
} = {}) {
  const width = Number(viewportWidth)
  const pageHeight = Number(viewportHeight)
  const nav = Number(navBarHeightPx) || 0
  const rows = Math.max(1, Math.ceil((Array.isArray(days) ? days.length : 0) / 7))
  const layout = density === 'full' ? 'full' : 'compact'
  if (!(width > 0) || !(pageHeight > 0)) {
    return { dialGapPx: 0, dialSizePx: DIAL_FLOOR_PX, heightPx: ROW_FLOOR_PX, contentMinPx: ROW_FLOOR_PX, capPx: ROW_FLOOR_PX, floorPx: ROW_FLOOR_PX, infoMerged: false, actionsFit: false }
  }

  const pxPerRpx = width / 750
  const stickyControlPx = Math.max(STICKY_CONTROL_RPX * pxPerRpx, STICKY_CONTROL_FLOOR_PX)
  const stickyChromePx = STICKY_NAV_CHROME_RPX * pxPerRpx + 2 * stickyControlPx
  const nonStickyChromeRpx = FIRST_SCREEN_RPX.daySummary + FIRST_SCREEN_RPX.weekHeader +
    FIRST_SCREEN_RPX.gridPadding + FIRST_SCREEN_RPX.quickActions +
    (showPartnerWelcome ? FIRST_SCREEN_RPX.partnerWelcome : 0) +
    (showRefreshRetry ? FIRST_SCREEN_RPX.refreshRetry : 0)
  const chromePx = stickyChromePx + nonStickyChromeRpx * pxPerRpx + FIRST_SCREEN_BORDER_PX
  const capPx = floor2(ROW_CAP_RPX[layout] * pxPerRpx)
  // 圆盘上方只用余量留白；先收完留白，再缩盘至 128px，最后才压行高、尝试合并或滚动。
  const availablePx = pageHeight - nav - chromePx
  const dialBudget = availablePx - capPx * rows
  const dialSizePx = floor2(Math.max(DIAL_FLOOR_PX, Math.min(width * 0.46, dialBudget)))
  const dialGapPx = floor2(Math.max(0, Math.min(24 * pxPerRpx, dialBudget - dialSizePx)))
  const rawPx = (availablePx - dialSizePx - dialGapPx) / rows
  const minPxOf = cellLayout => ceil2(Math.max(ROW_FLOOR_PX, cellContentMinRpx(cellLayout) * pxPerRpx))
  // 清爽密度先用常规三行；每行放不下常规格、且这个月每一天都能并成一行时，合并信息行
  const infoMerged = layout === 'compact' && rawPx < minPxOf('compact') &&
    (Array.isArray(days) ? days : []).every(day => infoRowFits(day, width))
  const contentMinPx = minPxOf(infoMerged ? 'merged' : layout)
  const heightPx = floor2(Math.min(capPx, Math.max(contentMinPx, rawPx)))
  return {
    dialSizePx,
    dialGapPx,
    // 两侧各 44rpx 的织线槽，每根丝与间隔至少占 2px，长间隔只合并图形。
    reviewThreadLimit: Math.floor(44 * pxPerRpx / 2),
    heightPx,
    contentMinPx,
    capPx,
    floorPx: ROW_FLOOR_PX,
    infoMerged,
    actionsFit: dialGapPx + dialSizePx + heightPx * rows <= availablePx + 0.05
  }
}

module.exports = {
  computeCalendarRowHeight,
  calendarCellContentMinRpx: cellContentMinRpx,
  CALENDAR_ROW_CAP_RPX: ROW_CAP_RPX,
  CALENDAR_ROW_FLOOR_PX: ROW_FLOOR_PX,
  // 同一份账本，供样式测试逐项核对 CSS
  CALENDAR_LEDGER: {
    firstScreenRpx: FIRST_SCREEN_RPX,
    stickyNavChromeRpx: STICKY_NAV_CHROME_RPX,
    stickyControlRpx: STICKY_CONTROL_RPX,
    stickyControlFloorPx: STICKY_CONTROL_FLOOR_PX,
    firstScreenBorderPx: FIRST_SCREEN_BORDER_PX,
    cellRpx: CELL_RPX,
    predictMarkRpx: PREDICT_MARK_RPX,
    edgeClearanceRpx: EDGE_CLEARANCE_RPX,
    infoRowRpx: INFO_ROW_RPX,
    infoRowBorderPx: INFO_ROW_BORDER_PX
  }
}
