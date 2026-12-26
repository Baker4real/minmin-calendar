// Empty-state writing-well geometry. All fixed slots are in rpx; the public result is px.
// 138rpx fixed save bar plus a 20rpx gap above it, also reserved for native caret scrolling.
const SAVE_CLEARANCE_RPX = 138 + 20
const LETTER_HEADER_RPX = 16 + 182 + 36 // top inset, date row, form gap
const LETTER_FOOTER_RPX = 8 + 174 + 12 // thread gap, threads, bottom inset
const FIXED_CHROME_RPX = 24 + LETTER_HEADER_RPX + LETTER_FOOTER_RPX + SAVE_CLEARANCE_RPX
// Existing records also render .delete-zone below the letter and may render .record-author below the date row.
const EDIT_DELETE_ZONE_RPX = 96 + 32 + 98 + 12 // margin-top, padding-top, danger button, border/gap clearance
const EDIT_AUTHOR_ROW_RPX = 16 + 38 // optional paired .record-author row
const EDIT_EXTRA_CHROME_RPX = EDIT_DELETE_ZONE_RPX + EDIT_AUTHOR_ROW_RPX
const MIN_NOTE_RPX = 280

function memoryNoteCursorSpacingPx(windowWidth) {
  return Math.ceil(SAVE_CLEARANCE_RPX * windowWidth / 750)
}

function memoryNoteMinHeightPx({ windowWidth, windowHeight, navBarHeight, safeBottom = 0, isEdit = false } = {}) {
  const width = Number.isFinite(windowWidth) && windowWidth > 0 ? windowWidth : 375
  const scale = width / 750
  const minimum = MIN_NOTE_RPX * scale
  if (!Number.isFinite(windowHeight) || windowHeight <= 0) return round(minimum)
  const nav = Number.isFinite(navBarHeight) && navBarHeight > 0 ? navBarHeight : 0
  const bottom = Number.isFinite(safeBottom) && safeBottom > 0 ? safeBottom : 0
  const chromeRpx = FIXED_CHROME_RPX + (isEdit ? EDIT_EXTRA_CHROME_RPX : 0)
  const available = windowHeight - nav - bottom - chromeRpx * scale
  return round(Math.max(minimum, available))
}

function round(value) {
  return Math.round(value * 100) / 100
}

module.exports = { memoryNoteCursorSpacingPx, memoryNoteMinHeightPx }
