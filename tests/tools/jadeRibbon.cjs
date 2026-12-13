// Corresponding cubic boundaries in the 1024 px master. The loops pinch at the
// shoulders and the tip. The two stems take different paths across the fold.
const shoulder = [370, 396, 372, 192, 618, 161, 646, 396]
const rim = [
  [350, 394, 358, 209, 618, 140, 674, 394],
  shoulder
]
const arch = [
  shoulder,
  [402, 415, 426, 366, 532, 279, 623, 415]
]
const mintLoop = [
  [512, 767, 545, 760, 585, 746, 617, 725, 653, 709, 924, 674, 934, 488, 930, 373, 811, 339, 751, 341, 700, 342, 672, 348, 623, 415],
  [512, 767, 545, 750, 599, 732, 618, 718, 724, 615, 838, 574, 852, 450, 851, 388, 811, 362, 788, 352, 750, 354, 723, 361, 673, 394]
]
const coralLoop = [
  [512, 767, 475, 761, 438, 746, 410, 729, 291, 701, 88, 661, 88, 490, 86, 382, 200, 341, 275, 341, 354, 338, 362, 376, 402, 415],
  [512, 767, 478, 750, 427, 732, 405, 717, 315, 631, 176, 581, 175, 460, 172, 434, 189, 381, 234, 358, 308, 362, 338, 393, 351, 394]
]
const cool = [
  [370, 396, 365, 552, 504, 683, 512, 768],
  [402, 415, 359, 581, 566, 640, 618, 718]
]
const warm = [
  [646, 396, 651, 522, 558, 620, 512, 768],
  [623, 415, 670, 551, 438, 658, 405, 718]
]
const ripple = [
  [0, 531, 99, 581, 167, 584, 251, 567],
  [0, 567, 98, 517, 170, 512, 251, 550]
]

function bundle(edges, paint, count) {
  return Array.from({ length: count }, (_, i) => {
    const t = i / (count - 1)
    // Vary the thread spacing without moving either edge of the bundle.
    const twist = .006 * Math.sin(i * 1.7) * Math.sin(t * Math.PI)
    const [x, y, ...points] = edges[0].map((v, j) => +(v + (edges[1][j] - v) * (t + twist * Math.sin(j))).toFixed(2))
    const shine = .45 + .3 * Math.cos(t * Math.PI * 2) + .2 * Math.sin(i * 2.4)
    return `<path d="M${x} ${y} C${points.join(' ')}" stroke="url(#${paint})" opacity="${(.13 + .58 * shine).toFixed(3)}"/>`
  }).join('')
}

function gradient(name, colors, horizontal = false) {
  return `<linearGradient id="${name}" ${horizontal ? '' : 'x2="0" y2="1"'}>${colors.map(([at, color, alpha = 1]) =>
    `<stop offset="${at}" stop-color="${color}" stop-opacity="${alpha}"/>`).join('')}</linearGradient>`
}

function dial(pearl, size) {
  // The square icon uses a symmetric dial. The invite and badge keep 31 dates.
  const count = size === 'icon' ? 32 : 31
  const fine = [1, 2, 3].map(j => `<path transform="rotate(${360 * j / (4 * count)})" d="M0 -391 v8" opacity=".24"/>`).join('')
  const marks = Array.from({ length: count }, (_, i) => {
    const major = Math.min(i, count - i) % 2 === 1
    const inviteMark = major && size === 'invite'
    // Taper the exposed marks to a bright spine. Keep ordinary strokes where
    // the ribbons cross the dial so they stay translucent over the threads.
    const exposed = Math.abs(Math.cos(2 * Math.PI * i / count)) > .4
    const stroke = major && size === 'icon' && exposed
      ? '<path d="M0 -393 Q15 -376 0 -359 Q-15 -376 0 -393Z" stroke="none" fill="url(#needle)"/>'
      : `<path d="M0 -${inviteMark ? 385 : 391}v${major ? 21 : 12}" stroke-width="${major ? 3.3 : 2.5}" opacity="${inviteMark ? .6 : .28}"/>`
    return `<g transform="rotate(${360 * i / count})">${stroke}${fine}</g>`
  }).join('')
  return `<g transform="translate(512 512)" stroke="${pearl}">
    <g opacity=".25" stroke-width="1.2"><ellipse rx="405" ry="362"/><ellipse rx="396" ry="344"/><ellipse rx="388" ry="326"/></g>
    ${marks}</g>`
}

function ribbonSvg({ coral, mint, pearl }, size = 'badge') {
  const defs = [
    gradient('needle', [[0, pearl, 0], [.16, pearl, .35], [.4, pearl, .52], [.5, pearl, .92], [.6, pearl, .52], [.84, pearl, .35], [1, pearl, 0]], true),
    gradient('rim', [[0, '#DA8573'], [.45, '#E3E1CA'], [.62, '#D6F3E9'], [1, '#75C4B3']], true),
    gradient('arch', [[0, pearl], [.4, '#E4DCC7'], [.75, '#FFF8E9'], [1, '#F1FCF1']], true),
    gradient('coral', [[0, coral], [.12, '#FFC5A0'], [.39, size === 'badge' ? coral : '#DFAB88'], [.52, '#E69D76'], [.62, size === 'badge' ? coral : '#FFCB9C'], [.79, '#FF8C78'], [1, '#FFF1CE']]),
    gradient('mint', [[0, mint], [.12, '#EEFFFB'], [.4, '#96D5BE'], [.65, '#7ACDBB'], [.97, '#E3FCF1']]),
    gradient('warm', [[0, pearl], [.42, '#FFE3C5'], [.68, '#FFF5D3'], [1, '#FFEFDB']]),
    gradient('cool', [[0, mint], [.29, '#F3FFFF'], [.58, '#9AE2D3'], [.78, pearl], [1, '#FFFBE7']]),
    gradient('blush', [[0, coral, 0], [.22, '#FF9876'], [.45, '#FF936E'], [.8, '#FFEBD2', .55], [1, pearl, 0]], true),
    gradient('sea', [[0, mint, 0], [.22, mint], [.55, mint], [.8, '#D1F5EE', .55], [1, pearl, 0]], true)
  ].join('')
  const mirror = body => `<g transform="translate(1024 0) scale(-1 1)">${body}</g>`
  return `<defs>${defs}</defs><g fill="none" stroke-width="1.65">
    ${dial(pearl, size)}
    ${bundle(rim, 'rim', 25)}
    ${bundle(coralLoop, 'coral', 126)}${bundle(mintLoop, 'mint', 132)}
    ${bundle(arch, 'arch', 186)}
    ${bundle(warm, 'warm', 124)}${bundle(cool, 'cool', 124)}
    <g opacity=".62">${bundle(ripple, 'blush', 66)}${mirror(bundle(ripple, 'sea', 66))}</g>
  </g>`
}

module.exports = { ribbonSvg }
