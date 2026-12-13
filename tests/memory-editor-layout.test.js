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
})
