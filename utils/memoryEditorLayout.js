// Empty-state writing-well geometry. All fixed slots are in rpx; the public result is px.
// 138rpx fixed save bar plus a 20rpx gap above it, also reserved for native caret scrolling.
const SAVE_CLEARANCE_RPX = 138 + 20
const LETTER_HEADER_RPX = 16 + 182 + 36 // top inset, date row, form gap
const LETTER_FOOTER_RPX = 8 + 174 + 12 // thread gap, threads, bottom inset
const FIXED_CHROME_RPX = 24 + LETTER_HEADER_RPX + LETTER_FOOTER_RPX + SAVE_CLEARANCE_RPX
const MIN_NOTE_RPX = 280

function memoryNoteCursorSpacingPx(windowWidth) {
  return Math.ceil(SAVE_CLEARANCE_RPX * windowWidth / 750)
}

function memoryNoteMinHeightPx({ windowWidth, windowHeight, navBarHeight, safeBottom = 0 } = {}) {
  const width = Number.isFinite(windowWidth) && windowWidth > 0 ? windowWidth : 375
  const scale = width / 750
  const minimum = MIN_NOTE_RPX * scale
  if (!Number.isFinite(windowHeight) || windowHeight <= 0) return round(minimum)
  const nav = Number.isFinite(navBarHeight) && navBarHeight > 0 ? navBarHeight : 0
  const bottom = Number.isFinite(safeBottom) && safeBottom > 0 ? safeBottom : 0
  const available = windowHeight - nav - bottom - FIXED_CHROME_RPX * scale
  return round(Math.max(minimum, available))
}

function round(value) {
  return Math.round(value * 100) / 100
}

module.exports = { memoryNoteCursorSpacingPx, memoryNoteMinHeightPx }
