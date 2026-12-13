const TURN = Math.PI * 2
const TOP = -Math.PI / 2
const CORAL = '#FFAB9F'
const MINT = '#9DE2CF'

const PEARL = '#E3F3EB'

// Alternate the lay of the filaments so each fan folds over its neighbour.
function weave(ctx, phase) {
  const palette = [CORAL, MINT, PEARL, MINT, CORAL, PEARL, MINT, PEARL]
  ctx.save()
  ctx.rotate(phase)
  ctx.lineWidth = 1.4
  for (const color of palette) {
    ctx.strokeStyle = color
    for (let strand = 0; strand < 31; strand++) {
      const t = strand / 30
      ctx.globalAlpha = 0.68 + 0.27 * Math.cos(t * Math.PI * 2)
      ctx.beginPath()
      ctx.moveTo(-129 + 100 * t, -67 - 67 * t)
      ctx.bezierCurveTo(-190 + 56 * t, -118 - 86 * t, -36 + 132 * t, -313 - 30 * t, 41 + 107 * t, -253 + 114 * t)
      ctx.bezierCurveTo(169 + 37 * t, -147 + 56 * t, 134 + 59 * t, -54 + 80 * t, 76 + 67 * t, -90 + 68 * t)
      ctx.stroke()
    }
    ctx.rotate(TURN / palette.length)
  }
  ctx.restore()
}

// The inner and outer engravings respond only to their own day's counts and coverage.
function engrave(ctx, { year, month, dayCount, arcs, hearts }) {
  const step = TURN / dayCount
  const phase = (year * 12 + month) * 2.4
  ctx.fillStyle = '#0A1B1B'
  ctx.beginPath()
  ctx.arc(0, 0, 378, 0, TURN)
  ctx.fill()
  weave(ctx, phase)
  for (let day = 1; day <= dayCount; day++) {
    const middle = TOP + (day - 1) * step
    const span = arcs.find(arc => arc.startDay <= day && day <= arc.endDay)
    const count = hearts.find(heart => heart.day === day)?.count || 0
    const sheen = Math.cos(2 * middle + phase) ** 8
    for (let track = 0; track < 24; track++) {
      const rim = track >= 8
      const outer = track >= 4
      const offset = outer ? (span ? span.endDay - span.startDay + 1 : 0) : count
      const wave = Math.cos(track * 2.3 + phase + middle * 3 + offset * 1.7)
      ctx.strokeStyle = outer && span ? CORAL : !outer && count ? MINT : PEARL
      ctx.globalAlpha = rim ? 0.15 + sheen * 0.47 + wave * 0.08 : (offset ? 0.2 + wave * 0.14 : 0.035)
      ctx.lineWidth = 1.7
      ctx.beginPath()
      ctx.arc(0, 0, rim ? 304 + (track - 8) * 4.5 : 160 + track * 16, middle - step / 2, middle + step / 2)
      ctx.stroke()
    }
  }
  ctx.globalAlpha = 1
  ctx.fillStyle = '#0A1B1B'
  ctx.strokeStyle = PEARL
  ctx.lineWidth = 2
  for (const radius of [377, 301, 115, 12]) {
    ctx.beginPath()
    ctx.arc(0, 0, radius, 0, TURN)
    // Leave the hub transparent so the native month and year survive Canvas compositing.
    if (radius === 115) {
      ctx.globalCompositeOperation = 'destination-out'
      ctx.fill()
      ctx.globalCompositeOperation = 'source-over'
    }
    ctx.stroke()
  }
}

// 限定输入为当月的日期和条数。盘面坐标固定为 1000，12 点方向是 1 日格心。
function drawMonthlyVinyl({ node, width }, pixelRatio, vinyl) {
  const { dayCount, arcs, hearts } = vinyl
  const size = Math.round(width * pixelRatio)
  node.width = node.height = size
  const ctx = node.getContext('2d')
  ctx.scale(size / 1000, size / 1000)
  ctx.translate(500, 500)
  engrave(ctx, vinyl)
  const step = TURN / dayCount
  const angle = day => TOP + (day - 1) * step
  ctx.lineCap = 'round'
  ctx.strokeStyle = CORAL
  for (const { startDay, endDay, openEnd, point } of arcs) {
    const end = angle(endDay)
    const x = 355 * Math.cos(end)
    const y = 355 * Math.sin(end)
    if (point) {
      ctx.fillStyle = CORAL
      ctx.beginPath()
      ctx.arc(x, y, 12, 0, TURN)
      ctx.fill()
      continue
    }
    // 圆帽也留在本日格内，即使覆盖整月也不会首尾相接。
    ctx.lineWidth = 22
    ctx.beginPath()
    ctx.arc(0, 0, 355, angle(startDay) - step * 0.22, openEnd ? end : end + step * 0.22)
    ctx.stroke()
    if (openEnd) {
      ctx.lineWidth = 8
      ctx.fillStyle = '#0A1B1B'
      ctx.beginPath()
      ctx.arc(x, y, 13, 0, TURN)
      ctx.fill()
      ctx.stroke()
    }
  }
  for (const { day } of hearts) {
    const x = 295 * Math.cos(angle(day))
    const y = 295 * Math.sin(angle(day))
    ctx.fillStyle = '#0A1B1B'
    ctx.beginPath()
    ctx.arc(x, y, 32, 0, TURN)
    ctx.fill()
    ctx.fillStyle = MINT
    ctx.beginPath()
    ctx.moveTo(x, y + 23)
    ctx.bezierCurveTo(x - 55, y - 10, x - 15, y - 37, x, y - 14)
    ctx.bezierCurveTo(x + 15, y - 37, x + 55, y - 10, x, y + 23)
    ctx.fill()
  }
}

function vinylCursor(recap, index, day = recap.detailRanges[index]?.startDay || 1) {
  const count = recap.highlightItems.length
  const item = recap.highlightItems[index]
  const status = item ? `${day}日 · ${index + 1} / ${count}` : `${day}日 · 无记录`
  // 同一条长文滚走后，再点同一天仍要触发原生 scroll-into-view。
  const sequence = (recap.cursor?.sequence || 0) + 1
  return {
    anchor: `vinyl-row-${recap.revision}-${sequence}`,
    sequence, index, day, status,
    label: item ? `${day}日，第${index + 1}条，共${count}条，${item.text}` : status,
    prevDisabled: index <= 0,
    nextDisabled: index >= count - 1
  }
}

module.exports = { drawMonthlyVinyl, vinylCursor }
