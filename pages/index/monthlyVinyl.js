const TURN = Math.PI * 2
const TOP = -Math.PI / 2
const CORAL = '#FFAB9F'
const MINT = '#9DE2CF'
const PEARL = '#E3F3EB'
const INK = '#0A1B1B'

// The two edges of each fan gather into a bright fold. Stagger the peaks
// and the inner ends to let the adjoining colour show through.
function weave(ctx) {
  const palette = [MINT, CORAL, MINT, PEARL, MINT, PEARL]
  const heights = [-268, -276, -245, -241]
  const line = new Float32Array(14)
  function trace(p) {
    ctx.beginPath()
    ctx.moveTo(p[0], p[1])
    ctx.bezierCurveTo(p[2], p[3], p[4], p[5], p[6], p[7])
    ctx.bezierCurveTo(p[8], p[9], p[10], p[11], p[12], p[13])
  }
  ctx.save()
  ctx.lineWidth = 2.3
  for (let fan = 0; fan < 12; fan++) {
    const peak = heights[fan % heights.length]
    const color = palette[fan % palette.length]
    const depth = fan % 4 < 2 ? 16 : -4
    const outer = [-142, -145, -136, -223, -112, peak - 22, -54, peak, 17, peak + 27, 54, -206, 55, -195]
    const inner = [-38, -120 - depth, -4, -130 - depth, 23, peak + 44, 40, peak + 66, 80, peak + 93, 98, -93, 95 - depth, -95 + depth]
    // Trace the inner edge backwards to close the translucent backing.
    ctx.fillStyle = color === PEARL ? CORAL : color
    ctx.globalAlpha = color === PEARL ? 0.14 : 0.09
    trace(outer)
    ctx.lineTo(inner[12], inner[13])
    ctx.bezierCurveTo(inner[10], inner[11], inner[8], inner[9], inner[6], inner[7])
    ctx.bezierCurveTo(inner[4], inner[5], inner[2], inner[3], inner[0], inner[1])
    ctx.fill()
    ctx.strokeStyle = color
    for (let strand = 0; strand < 31; strand++) {
      const t = strand / 30
      for (let i = 0; i < line.length; i++) line[i] = outer[i] + (inner[i] - outer[i]) * t
      ctx.globalAlpha = 0.34 + 0.067 * Math.cos(t * TURN)
      trace(line)
      ctx.stroke()
    }
    ctx.rotate(TURN / 12)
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
  weave(ctx)
  // Taper the three reflected lights across dates, underneath the local grooves.
  ctx.lineWidth = 70
  ctx.globalAlpha = 0.026
  for (const [angle, color] of [[-1.24, PEARL], [0.96, MINT], [3.1, CORAL]]) {
    ctx.strokeStyle = color
    const middle = angle + Math.sin(phase) * 0.16
    for (let band = 1; band <= 10; band++) {
      ctx.beginPath()
      ctx.arc(0, 0, 338, middle - band * 0.074, middle + band * 0.074)
      ctx.stroke()
    }
  }
  for (let day = 1; day <= dayCount; day++) {
    const middle = TOP + (day - 1) * step
    const span = arcs.find(arc => arc.startDay <= day && day <= arc.endDay)
    const count = hearts.find(heart => heart.day === day)?.count || 0
    const sheen = Math.cos(1.5 * middle + Math.PI / 2 + 0.2 * Math.sin(phase)) ** 6
    for (let track = 0; track < 24; track++) {
      const rim = track >= 8
      const outer = track >= 4
      const offset = outer ? (span ? span.endDay - span.startDay + 1 : 0) : count
      const wave = Math.cos(track * 2.3 + phase + middle * 3 + offset * 1.7)
      ctx.strokeStyle = outer && span ? CORAL : !outer && count ? MINT : PEARL
      ctx.globalAlpha = rim ? 0.11 + sheen * 0.27 + wave * 0.055 : (offset ? 0.15 + wave * 0.09 : 0.025)
      ctx.lineWidth = rim ? 3 : 1.5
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
  for (const { day, count = 1 } of hearts) {
    const theta = angle(day)
    const x = 295 * Math.cos(theta)
    const y = 295 * Math.sin(theta)
    ctx.fillStyle = INK
    ctx.beginPath()
    ctx.arc(x, y, 32, 0, TURN)
    ctx.fill()
    ctx.fillStyle = MINT
    ctx.beginPath()
    ctx.moveTo(x, y + 23)
    ctx.bezierCurveTo(x - 55, y - 10, x - 15, y - 37, x, y - 14)
    ctx.bezierCurveTo(x + 15, y - 37, x + 55, y - 10, x, y + 23)
    ctx.fill()
    drawHeartCountBadge(ctx, theta, count)
  }
}

function countBadgeLabel(count) {
  if (count > 9) return '9+'
  if (count >= 2) return String(count)
  return ''
}

function drawBadgePill(ctx, cx, cy, width, height) {
  const radius = height / 2
  const halfFlat = Math.max(0, width / 2 - radius)
  ctx.fillStyle = INK
  ctx.strokeStyle = MINT
  ctx.lineWidth = 2.6
  ctx.beginPath()
  if (halfFlat === 0) {
    ctx.arc(cx, cy, radius, 0, TURN)
  } else {
    ctx.arc(cx - halfFlat, cy, radius, Math.PI / 2, Math.PI * 1.5)
    ctx.arc(cx + halfFlat, cy, radius, -Math.PI / 2, Math.PI / 2)
    ctx.closePath()
  }
  ctx.fill()
  ctx.stroke()
}

// 矢量路径绘制正立数字（2–9 与 9+），避免 Canvas 文本字体差异并守住零文本绘制边界。
function drawVectorGlyph(ctx, glyph, cx, cy, scale = 1) {
  const s = scale
  if (glyph === '2') {
    ctx.beginPath()
    ctx.arc(cx, cy - 4.8 * s, 5.6 * s, Math.PI * 1.05, Math.PI * 0.16)
    ctx.lineTo(cx - 5.8 * s, cy + 10.2 * s)
    ctx.lineTo(cx + 6.0 * s, cy + 10.2 * s)
    ctx.stroke()
  } else if (glyph === '3') {
    ctx.beginPath()
    ctx.arc(cx - 0.3 * s, cy - 5.0 * s, 5.1 * s, -Math.PI * 0.84, Math.PI * 0.5)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(cx - 0.3 * s, cy + 5.0 * s, 5.5 * s, -Math.PI * 0.5, Math.PI * 0.86)
    ctx.stroke()
  } else if (glyph === '4') {
    ctx.beginPath()
    ctx.moveTo(cx + 3.0 * s, cy - 10.2 * s)
    ctx.lineTo(cx - 6.4 * s, cy + 3.4 * s)
    ctx.lineTo(cx + 6.8 * s, cy + 3.4 * s)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(cx + 3.0 * s, cy - 10.2 * s)
    ctx.lineTo(cx + 3.0 * s, cy + 10.2 * s)
    ctx.stroke()
  } else if (glyph === '5') {
    ctx.beginPath()
    ctx.moveTo(cx + 5.6 * s, cy - 10.2 * s)
    ctx.lineTo(cx - 4.8 * s, cy - 10.2 * s)
    ctx.lineTo(cx - 5.4 * s, cy - 1.4 * s)
    ctx.arc(cx - 0.2 * s, cy + 4.2 * s, 5.9 * s, -Math.PI * 0.72, Math.PI * 0.84)
    ctx.stroke()
  } else if (glyph === '6') {
    ctx.beginPath()
    ctx.arc(cx, cy + 4.2 * s, 5.9 * s, 0, TURN)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(cx + 7.6 * s, cy + 4.2 * s, 13.5 * s, Math.PI, Math.PI * 1.42)
    ctx.stroke()
  } else if (glyph === '7') {
    ctx.beginPath()
    ctx.moveTo(cx - 6.0 * s, cy - 10.2 * s)
    ctx.lineTo(cx + 6.0 * s, cy - 10.2 * s)
    ctx.lineTo(cx - 1.8 * s, cy + 10.2 * s)
    ctx.stroke()
  } else if (glyph === '8') {
    ctx.beginPath()
    ctx.arc(cx, cy - 5.2 * s, 4.9 * s, 0, TURN)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(cx, cy + 4.7 * s, 5.5 * s, 0, TURN)
    ctx.stroke()
  } else if (glyph === '9') {
    ctx.beginPath()
    ctx.arc(cx, cy - 4.2 * s, 5.9 * s, 0, TURN)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(cx - 7.6 * s, cy - 4.2 * s, 13.5 * s, 0, Math.PI * 0.42)
    ctx.stroke()
  } else if (glyph === '+') {
    ctx.beginPath()
    ctx.moveTo(cx - 5.2 * s, cy)
    ctx.lineTo(cx + 5.2 * s, cy)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(cx, cy - 5.2 * s)
    ctx.lineTo(cx, cy + 5.2 * s)
    ctx.stroke()
  }
}

function drawHeartCountBadge(ctx, theta, count) {
  const label = countBadgeLabel(count)
  if (!label) return
  const bx = 246 * Math.cos(theta)
  const by = 246 * Math.sin(theta)
  const wide = label.length > 1
  ctx.save()
  ctx.globalAlpha = 1
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  drawBadgePill(ctx, bx, by, wide ? 48 : 40, wide ? 36 : 40)
  ctx.strokeStyle = PEARL
  ctx.lineWidth = wide ? 3.8 : 4.2
  if (wide) {
    drawVectorGlyph(ctx, '9', bx - 8.2, by, 0.92)
    drawVectorGlyph(ctx, '+', bx + 9.2, by, 0.92)
  } else {
    drawVectorGlyph(ctx, label, bx, by, 1)
  }
  ctx.restore()
}

function vinylCursor(recap, index, day = recap.detailRanges[index]?.startDay || 1) {
  const count = recap.highlightItems.length
  const item = recap.highlightItems[index]
  const status = item ? `${day}日 · ${index + 1} / ${count}` : `${day}日 · 无记录`
  // 同一条长文滚走后，再点同一天仍要触发原生 scroll-into-view。
  const sequence = (recap.cursor?.sequence || 0) + 1
  const anchor = `vinyl-row-${recap.revision}-${sequence}`
  const atFirst = count > 0 && index === 0
  const atLast = count > 0 && index === count - 1
  return {
    anchor,
    scrollIntoView: index < 0 ? '' : anchor,
    sequence, index, day, status,
    label: item ? `${day}日，第${index + 1}条，共${count}条，${item.text}` : status,
    prevDisabled: index <= 0,
    nextDisabled: index >= count - 1,
    prevText: atFirst ? '已是首条' : '上一条',
    nextText: atLast ? '已是末条' : '下一条'
  }
}

module.exports = { drawMonthlyVinyl, vinylCursor }
