const assert = require('node:assert/strict')
const test = require('node:test')
const { computeCalendarRowHeight } = require('../utils/calendarRowHeight')
const { buildHomeCalendarState } = require('../utils/homeCalendarState')

test('Home spends spare height on dial spacing only after preserving the dial, full rows and quick entries', () => {
  const { days } = buildHomeCalendarState({ year: 2026, month: 5, today: '2026-06-22' })
  // 390px: nav 91, existing slots 258.84, five 81.12px rows and a 179.4px dial need 934.84px.
  const measure = viewportHeight => computeCalendarRowHeight({ viewportWidth: 390, viewportHeight, navBarHeightPx: 91, days })
  const roomy = measure(953)
  const tight = measure(938)
  assert.ok(roomy.dialGapPx > tight.dialGapPx && tight.dialGapPx > 0)
  for (const row of [roomy, tight]) {
    assert.equal(row.dialSizePx, 179.4)
    assert.equal(row.heightPx, 81.12)
    assert.equal(row.actionsFit, true)
    assert.equal(row.infoMerged, false)
  }
  assert.ok(tight.dialGapPx <= 3.96)
  assert.equal(measure(910).dialGapPx, 0)
  assert.equal(measure(910).dialSizePx, 154.56)
  assert.equal(measure(870).infoMerged, true)
  assert.equal(measure(870).dialSizePx, 128)
  assert.equal(measure(770).actionsFit, false)
})
