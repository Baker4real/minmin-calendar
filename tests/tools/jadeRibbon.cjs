// Curves are pairs of corresponding Bézier boundaries, in the 1024 px master.
// Sweep between them instead of outlining a heart with a constant-width pen.
const arch = [
  [350, 370, 388, 184, 626, 180, 674, 370],
  [405, 420, 435, 307, 589, 307, 619, 420]
]
const loop = [
  [512, 768, 375, 740, 96, 715, 87, 498, 80, 352, 220, 286, 350, 360, 389, 378, 392, 413, 405, 420],
  [512, 768, 465, 730, 197, 625, 176, 476, 159, 339, 272, 315, 340, 393, 358, 407, 381, 404, 405, 420]
]
const crossing = [
  [350, 365, 394, 421, 320, 645, 512, 768],
  [405, 410, 344, 547, 586, 618, 616, 728]
]

function bundle(edges, paint, count) {
  return Array.from({ length: count }, (_, i) => {
    const t = i / (count - 1)
    const [x, y, ...points] = edges[0].map((v, j) => +(v + (edges[1][j] - v) * t).toFixed(2))
    const shine = .45 + .34 * Math.cos(t * 6.28) + .18 * Math.sin(i * 2.4)
    return `<path d="M${x} ${y} C${points.join(' ')}" stroke="url(#${paint})" opacity="${(.13 + .58 * shine).toFixed(3)}"/>`
  }).join('')
}

function gradient(name, colors) {
  return `<linearGradient id="${name}" x2="0" y2="1">${colors.map(([at, color]) =>
    `<stop offset="${at}" stop-color="${color}"/>`).join('')}</linearGradient>`
}

function ribbonSvg({ coral, mint, pearl }, compact = false) {
  const defs = [
    gradient('arch', [[0, '#FFF8E4'], [.4, '#C9C1AE'], [.62, '#FFF8E4'], [1, pearl]]),
    gradient('coral', [[0, coral], [.22, '#F59772'], [.48, '#FFBE9D'], [.79, '#FF8C78'], [1, '#FFF1CE']]),
    gradient('mint', [[0, mint], [.12, '#EEFFFB'], [.4, '#68BCAB'], [.65, '#6DC9C2'], [.97, '#E3FCF1']]),
    gradient('warm', [[0, pearl], [.42, '#FFE3C5'], [.68, '#D7BB94'], [1, '#FFEFDB']]),
    gradient('cool', [[0, mint], [.29, '#F3FFFF'], [.58, '#7ACDBB'], [1, '#FFFBE7']])
  ].join('')
  const marks = Array.from({ length: 31 }, (_, i) => {
    const length = i % 4 === 0 ? 31 : 20
    return `<path transform="rotate(${360 * i / 31})" d="M0 -414 v${length}"/>`
  }).join('')
  const ripple = bundle([[0, 526, 84, 596, 143, 501, 253, 582], [0, 569, 84, 507, 143, 594, 253, 527]], 'arch', 34)
  const mirror = body => `<g transform="translate(1024 0) scale(-1 1)">${body}</g>`
  const dial = `<g transform="translate(512 512)" stroke="${pearl}">
    <g opacity=".24" stroke-width="1.8"><circle r="381"/><circle r="366"/><circle r="350"/></g>
    <g stroke-width="${compact ? 16 : 2}" opacity="${compact ? .9 : .42}">${marks}</g></g>`
  return `<defs>${defs}</defs><g fill="none" stroke-width="1.65">
    ${dial}
    <g transform="translate(512 0) scale(${compact ? .74 : 1} 1) translate(-512 0)">
      ${bundle(loop, 'coral', 126)}${mirror(bundle(loop, 'mint', 126))}
      ${bundle(arch, 'arch', 160)}${mirror(bundle(crossing, 'warm', 125))}${bundle(crossing, 'cool', 125)}
      <g opacity=".28">${ripple}${mirror(ripple)}</g>
    </g>
  </g>`
}

module.exports = { ribbonSvg }
