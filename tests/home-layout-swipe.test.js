const test = require('node:test')
const assert = require('node:assert/strict')
const { dateDialSurface } = require('./tools/dateDialSurface.cjs')

async function gesture(t) {
  const surface = await dateDialSurface()
  const { app, home } = surface
  t.after(() => app.teardown())
  const send = (event, ...points) => {
    const key = event === 'Start' || event === 'Move' ? 'touches' : 'changedTouches'
    app.dispatch(home, `monthSwipe.touch${event}`, { [key]: points.map(([pageX, pageY = 200, identifier = 1]) => ({ pageX, pageY, identifier })) })
  }
  return { ...surface, send, grid: () => app.viewStyle(home, '.calendar-days') }
}

test('A second finger cancels the entire month swipe and a fresh single finger can still turn the month', async t => {
  const { app, data, send, grid } = await gesture(t)
  send('Start', [150])
  send('Move', [90])
  assert.equal(grid().transform, 'translateX(-16.8px)')
  send('Start', [90], [180, 200, 2])
  send('Move', [50], [200, 200, 2])
  send('End', [50])
  send('End', [200, 200, 2])
  await app.settle()
  assert.equal(grid().transform, 'translateX(0px)')
  assert.equal(data().selectedDate, '2026-06-22')
  assert.equal(data().dayActionsMounted, false)
  send('Start', [150])
  send('Move', [50])
  send('End', [50])
  await app.settle()
  assert.equal(data().selectedDate, '2026-07-22')
  assert.equal(app.cloud.calls.length, 2)
})

test('Month and grid follow at different depths only after a horizontal lock; a vertical or tied start stays scrollable', async t => {
  const { app, home, data, send, grid } = await gesture(t)
  const title = () => app.viewStyle(home, '.month-caption')
  const start = home.setDataCalls.length
  for (const y of [210, 220]) {
    send('Start', [150])
    send('Move', [140, y])
    send('Move', [50, y])
    send('End', [50, y])
    await app.settle()
    assert.equal(data().selectedDate, '2026-06-22')
  }
  send('Start', [150])
  send('Move', [145])
  assert.notEqual(grid().transform, 'translateX(-1.4px)')
  send('Move', [100])
  assert.equal(grid().transform, 'translateX(-14px)')
  assert.equal(title().transform, 'translateX(-7px)')
  send('Move', [180])
  assert.equal(grid().transform, 'translateX(8.4px)')
  assert.equal(title().transform, 'translateX(4.2px)')
  assert.equal(home.setDataCalls.length, start)
  send('Cancel', [180])
  for (const layer of [grid(), title()]) {
    assert.equal(layer.transform, 'translateX(0px)')
    assert.match(layer.transition, /var\(--duration-state\)/)
  }
})

test('A cancelled drag cannot tap through to the selected day and hiding midway discards its release', async t => {
  const { app, data, send, grid, tap } = await gesture(t)
  const date = '2026-06-20'
  await tap('day-cell', { date })
  send('Start', [150])
  send('Move', [80])
  send('Cancel', [80])
  await app.advance(16)
  await tap('day-cell', { date })
  assert.equal(data().dayActionsMounted, false)
  send('Start', [150])
  send('Move', [80])
  app.hide()
  await app.settle()
  assert.equal(grid().transform, 'translateX(0px)')
  app.show()
  await app.settle()
  send('End', [80])
  await app.settle()
  assert.equal(data().selectedDate, date)
  send('Start', [150])
  send('End', [150])
  await tap('day-cell', { date })
  assert.equal(data().dayActionsMounted, true)
})

test('Rapid month reversal keeps the latest entrance until its own frame and hide cancels the pending turn', async t => {
  const { app, home, data } = await gesture(t)
  const layers = () => ['.calendar-turn', '.month-turn'].map(selector => app.viewStyle(home, selector))
  const turn = async handler => { app.dispatch(home, handler); await app.settle() }
  await turn('nextMonth')
  assert.equal(data().selectedDate, '2026-07-22')
  const first = layers()
  assert.equal(first[0].opacity, 'var(--turn-alpha, 1)')
  assert.ok(first.every(layer => layer.transition === 'none'))
  await app.advance(8)
  await turn('prevMonth')
  assert.equal(data().selectedDate, '2026-06-22')
  const back = layers()
  assert.ok(back.every((layer, i) => layer.transform !== first[i].transform && layer.transition.includes('var(--duration-enter)')))
  await app.advance(8)
  assert.deepEqual(layers(), back, 'the first callback cannot reset the newer target')
  await app.advance(8)
  assert.ok(layers().every(layer => layer.transform === 'translateX(0px)' && layer.opacity === 1))
  await turn('nextMonth')
  app.hide()
  await app.settle()
  await app.advance(32)
  assert.ok(layers().every(layer => layer.transform === 'translateX(0px)' && layer.transition === 'none'))
  assert.equal(data().selectedDate, '2026-07-22')
})

test('Touch replay covers continuous multi-month swipes, short-drag cancel, long-to-short-to-long target day, no mis-tap and reduced-motion no drag-follow', async t => {
  const surface = await dateDialSurface({ now: '2026-01-31' })
  const { app, home, data } = surface
  t.after(() => app.teardown())
  const send = (event, ...points) => {
    const key = event === 'Start' || event === 'Move' ? 'touches' : 'changedTouches'
    app.dispatch(home, `monthSwipe.touch${event}`, {
      currentTarget: { dataset: { reducedMotion: data().calendarReducedMotion } },
      [key]: points.map(([pageX, pageY = 200, identifier = 1]) => ({ pageX, pageY, identifier }))
    })
  }
  const grid = () => app.viewStyle(home, '.calendar-days')
  const title = () => app.viewStyle(home, '.month-caption')

  // Short-drag cancel (|dx| = 30 <= 48): follows horizontally, rebounds cleanly, stays on 2026-01-31, opens no sheet.
  assert.equal(data().selectedDate, '2026-01-31')
  send('Start', [150])
  send('Move', [120])
  assert.equal(grid().transform, 'translateX(-8.4px)')
  assert.equal(title().transform, 'translateX(-4.2px)')
  send('End', [120])
  await app.settle()
  assert.equal(data().selectedDate, '2026-01-31')
  assert.equal(data().dayActionsMounted, false)
  assert.equal(grid().transform, 'translateX(0px)')
  assert.match(grid().transition, /var\(--duration-state\)/)

  // Continuous touch swipe: Jan 31 -> Feb 28 (short month clamp) -> Mar 31 (target day 31 preserved), no day sheet mis-tap.
  send('Start', [200])
  send('Move', [120])
  send('End', [120])
  await app.settle()
  assert.equal(data().selectedDate, '2026-02-28')
  assert.equal(data().dayActionsMounted, false)

  // Immediately swipe again mid-entrance (interruption / continuous flip) -> Mar 31.
  await app.advance(40)
  send('Start', [200])
  send('Move', [110])
  send('End', [110])
  await app.settle()
  assert.equal(data().selectedDate, '2026-03-31')
  assert.equal(data().dayActionsMounted, false)

  // Immediately reverse swipe back to Feb 28 mid-entrance.
  await app.advance(40)
  send('Start', [100])
  send('Move', [190])
  send('End', [190])
  await app.settle()
  assert.equal(data().selectedDate, '2026-02-28')

  // Reduced motion: horizontal drag never shifts grid or month caption, yet release still turns the month cleanly.
  const reduced = await dateDialSurface({ now: '2026-06-22', reducedMotion: true })
  t.after(() => reduced.app.teardown())
  const sendReduced = (event, x) => {
    const key = event === 'Start' || event === 'Move' ? 'touches' : 'changedTouches'
    reduced.app.dispatch(reduced.home, `monthSwipe.touch${event}`, {
      currentTarget: { dataset: { reducedMotion: true } },
      [key]: [{ pageX: x, pageY: 200, identifier: 1 }]
    })
  }
  sendReduced('Start', 200)
  sendReduced('Move', 110)
  assert.deepEqual(reduced.app.viewStyle(reduced.home, '.calendar-days'), {})
  assert.deepEqual(reduced.app.viewStyle(reduced.home, '.month-caption'), {})
  sendReduced('End', 110)
  await reduced.app.settle()
  assert.equal(reduced.data().selectedDate, '2026-07-22')
  assert.equal(reduced.data().homeStatus.countdownText, '距今约 7 天')
  assert.equal(reduced.app.viewStyle(reduced.home, '.calendar-days').transition, 'none')
  assert.equal(reduced.data().dayActionsMounted, false)
})
