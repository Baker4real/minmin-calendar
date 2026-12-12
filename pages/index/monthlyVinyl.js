const TURN = Math.PI * 2
const TOP = -Math.PI / 2
const CORAL = '#FFAB9F'
const MINT = '#9DE2CF'

// 两组同心沟槽随年月起伏。每一格单独决定深浅，增减某日条数不移动别处的纹路。
function engrave(ctx, { year, month, dayCount, arcs, hearts }) {
  const step = TURN / dayCount
  const phase = (year * 12 + month) * 2.4
  ctx.fillStyle = '#0A1B1B'
  ctx.beginPath()
  ctx.arc(0, 0, 378, 0, TURN)
  ctx.fill()
  for (let day = 1; day <= dayCount; day++) {
    const middle = TOP + (day - 1) * step
    const span = arcs.find(arc => arc.startDay <= day && day <= arc.endDay)
    const count = hearts.find(heart => heart.day === day)?.count || 0
    const sheen = Math.cos(2 * middle + phase) ** 8
    for (let track = 0; track < 18; track++) {
      const outer = track >= 11
      const offset = outer ? (span ? span.endDay - span.startDay + 1 : 0) : count
      const wave = Math.cos(track * 2.3 + phase + middle * 3 + offset * 1.7)
      ctx.strokeStyle = outer && span ? CORAL : !outer && count ? MINT : '#B1C9C1'
      ctx.globalAlpha = (offset ? 0.29 : 0.13) + sheen * 0.16 + wave * (offset ? 0.22 : 0.07)
      ctx.lineWidth = 4
      ctx.beginPath()
      ctx.arc(0, 0, 83 + track * 13 + (outer ? 9 : 0), middle - step / 2, middle + step / 2)
      ctx.stroke()
    }
  }
  ctx.globalAlpha = 1
  ctx.fillStyle = '#143A32'
  ctx.beginPath()
  ctx.arc(0, 0, 72, 0, TURN)
  ctx.fill()
  ctx.fillStyle = '#B1C9C1'
  ctx.beginPath()
  ctx.arc(0, 0, 13, 0, TURN)
  ctx.fill()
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
  ctx.fillStyle = MINT
  for (const { day } of hearts) {
    const x = 295 * Math.cos(angle(day))
    const y = 295 * Math.sin(angle(day))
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
