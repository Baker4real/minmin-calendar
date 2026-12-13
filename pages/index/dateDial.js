// One continuous pen path per figure, in a 100 x 144 em. Each group after
// the starting point holds both handles and the end of a cubic segment.
const SPINES = [
  [[50, 5], [102, 5, 102, 139, 50, 139], [-2, 139, -2, 5, 50, 5]],
  [[16, 36], [35, 30, 41, 18, 50, 18], [62, 18, 52, 42, 52, 61], [52, 95, 45, 115, 55, 147]],
  [[10, 40], [17, 4, 93, 4, 80, 47], [77, 59, 64, 68, 57, 75], [42, 90, 38, 110, 6, 135], [0, 146, 4, 148, 19, 145], [42, 141, 62, 137, 86, 139]],
  [[12, 28], [26, -8, 92, 0, 84, 36], [81, 53, 65, 64, 38, 68], [105, 60, 104, 132, 55, 138], [34, 141, 16, 132, 9, 115]],
  [[97, 97], [65, 98, 34, 97, 4, 97], [21, 74, 52, 27, 70, 6], [69, 56, 69, 108, 70, 140]],
  [[88, 8], [68, 12, 41, 9, 22, 8], [20, 30, 17, 49, 15, 68], [57, 41, 97, 67, 87, 106], [78, 144, 25, 152, 10, 115]],
  [[82, 6], [33, 10, 10, 58, 13, 95], [18, 154, 87, 151, 88, 99], [89, 52, 29, 47, 14, 88]],
  [[7, 12], [28, 6, 67, 13, 92, 8], [65, 49, 42, 90, 34, 139]],
  [[50, 68], [-28, 31, 49, -21, 79, 19], [98, 45, 71, 59, 50, 68], [-43, 108, 53, 169, 82, 122], [99, 94, 72, 78, 50, 68]],
  [[19, 138], [68, 135, 91, 86, 87, 49], [82, -10, 13, -7, 12, 45], [11, 92, 71, 97, 86, 56]]
]

const THREADS = 31
const STEPS = 80
const EM = 400
const MORPH_MS = 280
const glyphs = []

function sample(spine) {
  let [x, y] = spine[0]
  const points = [{ x, y, length: 0 }]
  for (const [ax, ay, bx, by, endX, endY] of spine.slice(1)) {
    for (let step = 1; step <= 64; step++) {
      const t = step / 64
      const s = 1 - t
      const px = s ** 3 * x + 3 * s * t * (s * ax + t * bx) + t ** 3 * endX
      const py = s ** 3 * y + 3 * s * t * (s * ay + t * by) + t ** 3 * endY
      const last = points[points.length - 1]
      points.push({ x: px, y: py, length: last.length + Math.hypot(px - last.x, py - last.y) })
    }
    x = endX
    y = endY
  }
  const length = points[points.length - 1].length
  let cursor = 1
  return Array.from({ length: STEPS + 1 }, (_, i) => {
    const distance = length * (i / STEPS)
    while (points[cursor].length < distance) cursor++
    const a = points[cursor - 1]
    const b = points[cursor]
    const fraction = (distance - a.length) / (b.length - a.length)
    return { x: a.x + (b.x - a.x) * fraction, y: a.y + (b.y - a.y) * fraction }
  })
}

function glyph(digit) {
  if (glyphs[digit]) return glyphs[digit]
  const spine = sample(SPINES[digit])
  const lines = new Float32Array(THREADS * (STEPS + 1) * 2)
  // The nib opens on downstrokes. Strands cross in shallow waves, then
  // gather into the fine horizontal turns. Cache only these ten shapes.
  spine.forEach(({ x, y }, i) => {
    const a = spine[Math.max(0, i - 1)]
    const b = spine[Math.min(STEPS, i + 1)]
    const ds = Math.hypot(b.x - a.x, b.y - a.y)
    const nx = (b.y - a.y) / ds
    const ny = (a.x - b.x) / ds
    const width = 9 + 2.5 * Math.abs(nx)
    for (let strand = 0; strand < THREADS; strand++) {
      const f = strand / (THREADS - 1)
      const wave = Math.sin(Math.PI * (4 * i / STEPS + 1.5 * f))
      const offset = width * (2 * f - 1 + 0.28 * wave)
      const base = (strand * (STEPS + 1) + i) * 2
      lines[base] = x + nx * offset
      lines[base + 1] = y + ny * offset
    }
  })
  glyphs[digit] = lines
  return lines
}

function draw(ctx, pair) {
  ctx.clearRect(0, 0, EM, EM)
  ctx.lineJoin = 'bevel'
  ctx.lineCap = 'butt'
  ctx.lineWidth = 2.4
  pair.forEach((lines, index) => {
    const left = 93 + index * 114
    const silk = ctx.createLinearGradient(left + 20, 100, left + 72, 235)
    silk.addColorStop(0, index ? '#E3F3EB' : '#9DE2CF')
    silk.addColorStop(0.25, index ? '#FFAB9F' : '#9DE2CF')
    silk.addColorStop(0.46, index ? '#FFAB9F' : '#E3F3EB')
    silk.addColorStop(0.68, index ? '#E3F3EB' : '#FFAB9F')
    silk.addColorStop(1, '#9DE2CF')
    let p = 0
    ctx.strokeStyle = silk
    for (let strand = 0; strand < THREADS; strand++) {
      // Three pearl strands run between the two translucent halves of the ribbon.
      if (strand === 14) ctx.strokeStyle = '#E3F3EB'
      if (strand === 17) ctx.strokeStyle = silk
      ctx.globalAlpha = 0.27 + 0.25 * Math.cos(strand * Math.PI / 15) ** 4
      ctx.beginPath()
      ctx.moveTo(left + lines[p++], 94 + lines[p++])
      for (let i = 0; i < STEPS; i++) ctx.lineTo(left + lines[p++], 94 + lines[p++])
      ctx.stroke()
    }
  })
}

// Same timing as --duration-sheet and --ease-out: cubic-bezier(0.16,1,0.3,1).
function easeOut(progress) {
  if (progress <= 0) return 0
  let low = 0
  let high = 1
  for (let i = 0; i < 12; i++) {
    const t = (low + high) / 2
    const s = 1 - t
    const x = 3 * s * t * (0.16 * s + 0.3 * t) + t ** 3
    if (x < progress) low = t
    else high = t
  }
  return 1 - (1 - low) ** 3
}

function createDateDial(canvas, pixelRatio, onFailure) {
  if (typeof canvas.requestAnimationFrame !== 'function' || typeof canvas.cancelAnimationFrame !== 'function') {
    throw new Error('Canvas frame scheduling is unavailable')
  }
  const ctx = canvas.getContext('2d')
  let side
  let current, visible, frame
  let generation = 0
  function stop() {
    generation++
    if (frame != null) canvas.cancelAnimationFrame(frame)
    frame = null
  }
  return {
    stop,
    clear() {
      stop()
      current = visible = null
      try {
        ctx.clearRect(0, 0, EM, EM)
      } catch (error) {
        onFailure()
      }
    },
    show(digits, sizePx) {
      // 五、六行月切换时画布会缩放，沿用上一帧的字形坐标，不重启或跳过形变。
      const pixels = Math.round(sizePx * pixelRatio)
      if (pixels !== side) {
        side = pixels
        canvas.width = canvas.height = side
        ctx.scale(side / EM, side / EM)
        if (visible) draw(ctx, visible)
      }
      if (digits === current) return
      stop()
      current = digits
      const target = [glyph(digits[0]), glyph(digits[1])]
      if (!visible) {
        visible = target
        draw(ctx, visible)
        return
      }
      const ticket = generation
      const start = Date.now()
      const from = visible
      const next = from.map(points => new Float32Array(points.length))
      function update() {
        if (ticket !== generation) return
        frame = null
        try {
          paintFrame()
        } catch (error) {
          onFailure()
        }
      }
      function paintFrame() {
        const elapsed = Date.now() - start
        if (elapsed >= MORPH_MS) {
          visible = target
          draw(ctx, target)
          return
        }
        const t = easeOut(elapsed / MORPH_MS)
        next.forEach((points, i) => {
          const a = from[i]
          const b = target[i]
          for (let j = 0; j < points.length; j++) points[j] = a[j] + t * (b[j] - a[j])
        })
        visible = next
        draw(ctx, visible)
        frame = canvas.requestAnimationFrame(update)
      }
      frame = canvas.requestAnimationFrame(update)
    }
  }
}

module.exports = { createDateDial }
