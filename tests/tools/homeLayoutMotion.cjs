// Replay the style writes from the real WXS binding on Home's rendered layers.
const assert = require('node:assert/strict')
const { dateDialSurface } = require('./dateDialSurface.cjs')

async function turns(reducedMotion) {
  const { app, home } = await dateDialSurface({ reducedMotion })
  const styles = () => ['.calendar-turn', '.month-turn'].map(selector => app.viewStyle(home, selector))
  try {
    app.dispatch(home, 'nextMonth')
    await app.settle()
    const start = styles()
    await app.advance(60)
    const finish = styles()
    app.dispatch(home, 'prevMonth')
    await app.settle()
    const reverse = styles()
    await app.advance(16)
    return { start, finish, reverse, settle: styles() }
  } finally { app.teardown() }
}

function sample({ start, finish, reverse, settle }) {
  const layers = ['.calendar-turn', '.month-turn'].map(selector => document.querySelector(selector))
  const read = () => layers.map(node => {
    const css = getComputedStyle(node)
    return { x: new DOMMatrix(css.transform).m41, alpha: Number(css.opacity) }
  })
  function paint(styles) {
    layers.forEach((node, i) => Object.assign(node.style, styles[i]))
    return read()
  }
  function seek(ms) {
    for (const node of layers) {
      for (const effect of node.getAnimations()) {
        const duration = effect.effect.getTiming().duration
        // CSS may shorten the remaining return leg after a reversal. The declared
        // duration and every uninterrupted entrance must still be exactly 240ms.
        const declared = getComputedStyle(node).transitionDuration.split(', ')
        if (!declared.every(time => time === '0.24s') || duration > 240 || (ms === 48 && duration !== 240)) {
          throw Error(`unexpected ${node.className} ${effect.transitionProperty} duration ${duration} at ${ms}`)
        }
        effect.pause()
        effect.currentTime = ms
      }
    }
    return read()
  }
  const entry = paint(start)
  paint(finish)
  const before = seek(48)
  const redirect = paint(reverse)
  const next = seek(16)
  paint(settle)
  const end = seek(240)
  return { entry, before, redirect, next, end }
}

async function checkTurn(page, width) {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const motion = await turns(false)
  const result = await page.evaluate(sample, motion)
  const continuous = ({ before, redirect }) => before.every(({ x, alpha }, i) =>
    Math.abs(redirect[i].x - x) < 0.01 && Math.abs(redirect[i].alpha - alpha) < 0.01)
  assert.equal(result.entry[0].alpha, 0.5)
  for (const [index, rpx] of [28, 14].entries()) {
    assert.ok(Math.abs(result.entry[index].x - rpx * width / 750) < 0.01, 'grid and header entrance distance')
    assert.ok(result.before[index].x > 0 && result.before[index].x < result.entry[index].x, 'must sample during the transition')
    assert.ok(result.next[index].x < result.before[index].x, 'reversal must move towards the opposite side')
    assert.deepEqual(result.end[index], { x: 0, alpha: 1 })
  }
  assert.ok(continuous(result), `jumped at reversal: ${JSON.stringify(result)}`)
  const restart = motion.reverse.map(style => ({ ...style, transition: 'none' }))
  assert.ok(!continuous(await page.evaluate(sample, { ...motion, reverse: restart })), 'detect the old restart at the opposite edge')
  const reduced = await page.evaluate(sample, await turns(true))
  for (const frame of Object.values(reduced)) assert.deepEqual(frame, [{ x: 0, alpha: 1 }, { x: 0, alpha: 1 }])
  await page.emulateMedia({ reducedMotion: 'reduce' })
  assert.deepEqual(await page.evaluate(sample, motion), reduced, 'media query still protects the first frame before the platform probe')
  return result
}

module.exports = { checkTurn }
