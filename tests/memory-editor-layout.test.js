const assert = require('node:assert/strict')
const test = require('node:test')
const { memoryNoteMinHeightPx } = require('../utils/memoryEditorLayout')

test('memory writing well leaves room for the pair header, full footer and fixed save area', () => {
  assert.equal(memoryNoteMinHeightPx({ windowWidth: 375, windowHeight: 844, navBarHeight: 88, safeBottom: 0 }), 451)
  assert.equal(memoryNoteMinHeightPx({ windowWidth: 390, windowHeight: 844, navBarHeight: 88, safeBottom: 34 }), 404.8)
})

test('memory writing well keeps its 280rpx floor on short or invalid viewports', () => {
  assert.equal(memoryNoteMinHeightPx({ windowWidth: 320, windowHeight: 320, navBarHeight: 80, safeBottom: 0 }), 119.47)
  assert.equal(memoryNoteMinHeightPx({ windowWidth: 375, windowHeight: 0, navBarHeight: 88, safeBottom: 0 }), 140)
  assert.equal(memoryNoteMinHeightPx({ windowWidth: 320, windowHeight: 320, navBarHeight: 80, safeBottom: 0, isEdit: true }), 119.47)
  assert.equal(memoryNoteMinHeightPx({ windowWidth: 375, windowHeight: 0, navBarHeight: 88, safeBottom: 0, isEdit: true }), 140)
})

test('existing memory editor reserves delete-zone and paired-author clearance so header, note, delete and save fit on screen', () => {
  // Independent CSS height ledger from edit.wxss, record-form.wxss and app.wxss:
  // content pad-top (24) + card pad-top (16) + date letter (182) + paired author (16+36.4)
  // + form gap (36) + threads (8+174) + card pad-bottom (12) + delete-zone to danger bottom (96+32+94) = 726.4rpx + 3px borders
  const NON_TEXTAREA_RPX = 726.4
  const BORDER_PX = 3
  const FIXED_SAVE_BAR_RPX = 138
  const viewports = [
    { name: '320x568', windowWidth: 320, windowHeight: 568, navBarHeight: 64, safeBottom: 0 },
    { name: '375x667', windowWidth: 375, windowHeight: 667, navBarHeight: 64, safeBottom: 0 },
    { name: '375x812', windowWidth: 375, windowHeight: 812, navBarHeight: 88, safeBottom: 34 },
    { name: '390x844', windowWidth: 390, windowHeight: 844, navBarHeight: 88, safeBottom: 34 },
    { name: '430x932', windowWidth: 430, windowHeight: 932, navBarHeight: 98, safeBottom: 34 }
  ]

  for (const vp of viewports) {
    const scale = vp.windowWidth / 750
    const floorPx = Math.round(280 * scale * 100) / 100
    const createHeight = memoryNoteMinHeightPx(vp)
    const explicitCreateHeight = memoryNoteMinHeightPx({ ...vp, isEdit: false })
    const editHeight = memoryNoteMinHeightPx({ ...vp, isEdit: true })

    assert.equal(explicitCreateHeight, createHeight, `${vp.name}: isEdit=false matches default create height`)
    assert.ok(editHeight < createHeight, `${vp.name}: edit height (${editHeight}) must be shorter than create height (${createHeight})`)
    assert.ok(editHeight >= floorPx, `${vp.name}: edit height (${editHeight}) must keep the 280rpx floor (${floorPx})`)

    const deleteBottomY = vp.navBarHeight + NON_TEXTAREA_RPX * scale + BORDER_PX + editHeight
    const saveBarTopY = vp.windowHeight - vp.safeBottom - FIXED_SAVE_BAR_RPX * scale
    assert.ok(
      deleteBottomY <= saveBarTopY,
      `${vp.name}: delete button bottom (${deleteBottomY.toFixed(2)}px) must clear fixed save bar top (${saveBarTopY.toFixed(2)}px)`
    )
  }
})
