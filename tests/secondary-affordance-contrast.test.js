const assert = require('node:assert/strict')
const path = require('node:path')
const test = require('node:test')
const { readSource } = require('./sourceFiles')

const { contrastGrounds, contrastRatio, surfaceFill } = require('./contrast')
const { parseWxssRules } = require('./designTokens')

// issue #57：可点击箭头与其他次要入口的对比度对齐「正文次级」基准 ——
// 未选中 tab `#A8A3AE` 在画布 `#15141A` 上达 4.5:1（tabbar-contrast 钉住），
// 箭头/次要入口按同一量级验收：各自表面上合成后的有效对比度 ≥ 4.5:1。

const repoRoot = path.join(__dirname, '..')
const MIN_SECONDARY_RATIO = 4.5

const readFile = (relativePath) => readSource(path.join(repoRoot, relativePath), 'utf8')

const APP_WXSS = readFile('app.wxss')

function customProperties(css) {
  return Object.fromEntries(
    [...css.matchAll(/--([a-z0-9-]+)\s*:\s*([^;]+);/gi)].map((match) => [`--${match[1]}`, match[2].trim()])
  )
}

// issue #104：绑定页 --bind-* 试点 token 整体退役，表面解析只需 app 级 token
const APP_TOKENS = customProperties(APP_WXSS)

function resolveVars(value) {
  return String(value).replace(/var\((--[a-z0-9-]+)\)/gi, (all, name) => {
    assert.ok(APP_TOKENS[name], `unknown token ${name}`)
    return APP_TOKENS[name]
  })
}

function parseColor(value) {
  const resolved = resolveVars(value).trim()
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(resolved)
  if (hex) {
    let digits = hex[1]
    if (digits.length === 3) digits = [...digits].map((ch) => ch + ch).join('')
    return {
      r: Number.parseInt(digits.slice(0, 2), 16),
      g: Number.parseInt(digits.slice(2, 4), 16),
      b: Number.parseInt(digits.slice(4, 6), 16),
      a: 1
    }
  }
  const rgba = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+)\s*)?\)$/i.exec(resolved)
  if (rgba) {
    return {
      r: Number.parseInt(rgba[1], 10),
      g: Number.parseInt(rgba[2], 10),
      b: Number.parseInt(rgba[3], 10),
      a: rgba[4] === undefined ? 1 : Number.parseFloat(rgba[4])
    }
  }
  throw new Error(`unsupported color: ${value}`)
}

function compositeOver(fg, bg) {
  return {
    r: fg.a * fg.r + (1 - fg.a) * bg.r,
    g: fg.a * fg.g + (1 - fg.a) * bg.g,
    b: fg.a * fg.b + (1 - fg.a) * bg.b,
    a: 1
  }
}

function toHex({ r, g, b }) {
  const channel = (n) => Math.round(n).toString(16).padStart(2, '0')
  return `#${channel(r)}${channel(g)}${channel(b)}`.toUpperCase()
}

// 渐变对浅色文字的最不利点是梯度里最亮的色标；本仓 sheet 渐变的亮端都在第一个色标（玫瑰 tint）
function replaceGradientsWithFirstStop(text) {
  const needle = 'linear-gradient('
  let out = ''
  let cursor = 0
  for (;;) {
    const start = text.indexOf(needle, cursor)
    if (start === -1) {
      out += text.slice(cursor)
      break
    }
    out += text.slice(cursor, start)
    let depth = 0
    let end = start + needle.length - 1
    for (; end < text.length; end += 1) {
      if (text[end] === '(') depth += 1
      else if (text[end] === ')') {
        depth -= 1
        if (depth === 0) break
      }
    }
    const inner = text.slice(start + needle.length, end)
    const firstStop = /rgba?\([^)]*\)|#[0-9a-f]{3,6}\b/i.exec(inner)
    assert.ok(firstStop, `gradient without a parseable first stop: ${inner}`)
    out += firstStop[0]
    cursor = end + 1
  }
  return out
}

// background 声明按「顶层在前」列层；返回各层颜色（顶层在前），渐变已折叠为首个色标
function backgroundLayers(decl) {
  const flat = replaceGradientsWithFirstStop(resolveVars(decl))
  return [...flat.matchAll(/rgba?\([^)]*\)|#[0-9a-f]{6}\b|#[0-9a-f]{3}\b/gi)].map((match) => match[0])
}

const rulesCache = new Map()
function rulesFor(file) {
  if (!rulesCache.has(file)) rulesCache.set(file, parseWxssRules(readFile(file)))
  return rulesCache.get(file)
}

function declarationsFor(file, selector) {
  // 同名选择器可能出现在 @media（如 reduced-motion 兜底）中：按源码顺序级联合并
  let found = null
  for (const rule of rulesFor(file)) {
    if (rule.selectors.includes(selector)) found = { ...(found || {}), ...rule.decls }
  }
  assert.ok(found, `expected rule ${selector} in ${file}`)
  return found
}

// 表面下面的两处背景：墨玉画布各色标（issue #163，见 tests/contrast.js）
const GROUNDS = contrastGrounds(APP_WXSS).map(([, value]) => parseColor(value))

function applySurface(bg, decl) {
  const layers = backgroundLayers(decl)
  let next = bg
  for (let i = layers.length - 1; i >= 0; i -= 1) {
    next = compositeOver(parseColor(layers[i]), next)
  }
  return next
}

function effectivePair(caseItem, ground) {
  let bg = ground
  for (const [file, selector] of caseItem.surfaces) {
    bg = applySurface(bg, surfaceFill(readFile(file), selector))
  }
  const own = declarationsFor(caseItem.file, caseItem.selector)
  const ownSurface = caseItem.ownSurface ? declarationsFor(...caseItem.ownSurface) : own
  if (ownSurface.background) bg = applySurface(bg, ownSurface.background)
  assert.ok(own.color, `expected color on ${caseItem.selector} (${caseItem.file})`)
  const fg = compositeOver(parseColor(own.color), bg)
  return { fg: toHex(fg), bg: toHex(bg) }
}

// 可点击箭头与次要入口矩阵：surfaces 自下而上列出元素背后的实际表面
const CASES = [
  { file: 'pages/period/edit/edit.wxss', selector: '.form-picker-arrow', surfaces: [['app.wxss', '.premium-card'], ['pages/period/edit/edit.wxss', '.form-picker']], note: '表单 picker 箭头（经期编辑）' },
  { file: 'pages/memory/edit/edit.wxss', selector: '.form-picker-arrow', surfaces: [['app.wxss', '.premium-card'], ['pages/memory/edit/edit.wxss', '.form-picker']], note: '表单 picker 箭头（记忆编辑）' },
  { file: 'pages/settings/settings.wxss', selector: '.menu-arrow', surfaces: [['app.wxss', '.premium-card']], note: '设置菜单箭头' },
  { file: 'pages/period/period.wxss', selector: '.item-arrow', surfaces: [['app.wxss', '.premium-card']], note: '经期列表行箭头' },
  // #274：年月卡头右侧下折角沿用可点次级色，不再显示展开/收起文字。
  { file: 'pages/period/period.wxss', selector: '.fold-caret', surfaces: [['app.wxss', '.premium-card']], note: '年月卡头展开/收起下折角' },
  { file: 'pages/period/period.wxss', selector: '.memory-arrow', surfaces: [['app.wxss', '.premium-card']], note: '欢乐时光列表行箭头' },
  { file: 'pages/index/index.wxss', selector: '.sheet-action-arrow', surfaces: [['pages/index/index.wxss', '.day-action-sheet'], ['pages/index/index.wxss', '.sheet-action']], note: '弹层操作行箭头' },
  { file: 'pages/index/index.wxss', selector: '.sheet-close-surface', surfaces: [['pages/index/index.wxss', '.day-action-sheet']], note: '弹层关闭按钮' },
  // issue #235：设置「使用说明」直接复用首页的深色底部 Sheet，关闭键叠在同一表面上
  { file: 'pages/settings/settings.wxss', selector: '.sheet-close-surface', surfaces: [['pages/shared/confirmation-sheet.wxss', '.day-action-sheet']], note: '设置使用说明关闭按钮' },
  // 月份导航在吸顶区里；静态 D1 的 86%→94% 海军渐变与底层极光逐站合成（#255）
  { file: 'pages/index/index.wxss', selector: '.nav-btn', surfaces: [['pages/index/index.wxss', '.home-sticky'], ['pages/index/index.wxss', '.month-nav']], note: '月份前后切换箭头' },
  { file: 'app.wxss', selector: '.nav-back', surfaces: [['app.wxss', '.nav-back-surface']], note: '导航返回箭头' },
  { file: 'pages/index/index.wxss', selector: '.month-title', surfaces: [['pages/index/index.wxss', '.home-sticky'], ['pages/index/index.wxss', '.month-nav'], ['pages/index/index.wxss', '.month-title-trigger']], note: '月份标题' },
  { file: 'pages/index/index.wxss', selector: '.month-title-caret', surfaces: [['pages/index/index.wxss', '.home-sticky'], ['pages/index/index.wxss', '.month-nav'], ['pages/index/index.wxss', '.month-title-trigger']], note: '月份选择器 caret' },
  { file: 'pages/period/period.wxss', selector: '.record-empty', surfaces: [], note: '记录 tab 加载失败重试入口' },
  // 绑定页条目按收敛后的 Aurora 海军面验收（issue #104）：紫域画布/紫卡覆盖已删，
  // 卡片表面与其他页面同源——app 级 .premium-card（白玻璃 + 海军实底回退）
  { file: 'pages/bind/bind.wxss', selector: '.room-code-value', surfaces: [['app.wxss', '.premium-card']], note: '绑定页房间码展示文本' },
  // issue #104：成功标题回到主色玫瑰 #FFAB9F（DESIGN.md「成功态用主色玫瑰」），
  // 在海军卡合成面上钉住 ≥4.5:1
  { file: 'pages/bind/bind.wxss', selector: '.bound-status', surfaces: [['app.wxss', '.premium-card']], note: '绑定页已绑定成功标题' },
  // #271：两页复制胶囊的玫瑰字在深海票根与 14% 玫瑰淡底的实际合成面上验收。
  { file: 'pages/bind/bind.wxss', selector: '.copy-btn-surface', surfaces: [['app.wxss', '.premium-card'], ['pages/shared/room-code.wxss', '.room-credential-ticket']], note: '绑定页凭证复制胶囊' },
  { file: 'pages/settings/settings.wxss', selector: '.copy-btn-surface', surfaces: [['app.wxss', '.premium-card'], ['pages/shared/room-code.wxss', '.room-credential-ticket']], note: '设置页凭证复制胶囊' },
  { file: 'pages/settings/settings.wxss', selector: '.room-action-btn', surfaces: [], note: '设置房间恢复入口' },
  { file: 'pages/settings/settings.wxss', selector: '.room-progress', surfaces: [], note: '设置同步进度' },
  { file: 'pages/settings/settings.wxss', selector: '.settings-group-title.danger-title', surfaces: [], note: '设置危险区标题' },
  // 勾号与文字同色，选中时文字按更严格的 4.5:1 一起守住。
  { file: 'pages/settings/settings.wxss', selector: '.density-option.active', surfaces: [['pages/settings/settings.wxss', '.density-control'], ['pages/settings/settings.wxss', '.segment-thumb']], note: '设置当前密度及勾号' },
  { file: 'pages/bind/bind.wxss', selector: '.tab', surfaces: [['app.wxss', '.premium-card'], ['pages/bind/bind.wxss', '.tab-bar']], note: '绑定页未选中 tab' },
  // issue #149：刚创建房间时的幽灵「进入应用」，玫瑰字落在卡片合成面上
  { file: 'pages/bind/bind.wxss', selector: '.btn-ghost', surfaces: [['app.wxss', '.premium-card']], note: '绑定页次操作进入应用' },
  { file: 'pages/index/index.wxss', selector: '.quick-btn.btn-ghost .quick-text', surfaces: [['pages/index/index.wxss', '.quick-btn.btn-ghost']], note: '首页次操作记欢乐时光（海军底随按钮缩放）' },
  { file: 'pages/index/index.wxss', selector: '.month-summary-arrow', surfaces: [['pages/index/index.wxss', '.month-summary']], note: '本月小结横幅右箭头' },
  { file: 'pages/index/index.wxss', selector: 'button.home-share-invite', surfaces: [['pages/index/index.wxss', '.partner-invite']], note: '等待邀请横幅发邀请胶囊钮' },
  { file: 'app.wxss', selector: '.btn-danger', surfaces: [], note: '危险操作（删除记录/解除绑定）' },
  // issue #269：深海内凹槽里的实际输入与日期文字同样在两处背景上验收。
  { file: 'pages/bind/bind.wxss', selector: '.code-input', surfaces: [['app.wxss', '.premium-card']], note: '绑定页房间码输入文字' },
  { file: 'pages/period/edit/edit.wxss', selector: '.form-picker', surfaces: [['app.wxss', '.premium-card']], note: '经期编辑日期文字' },
  { file: 'pages/memory/edit/edit.wxss', selector: '.memory-date-value', surfaces: [['app.wxss', '.premium-card'], ['pages/memory/edit/edit.wxss', '.memory-date-letter']], note: '欢乐时光信笺日期文字' },
  { file: 'pages/period/edit/edit.wxss', selector: '.form-input', surfaces: [['app.wxss', '.premium-card']], note: '经期编辑备注文字' },
  { file: 'pages/memory/edit/edit.wxss', selector: '.form-input', surfaces: [['app.wxss', '.premium-card']], ownSurface: ['pages/memory/edit/edit.wxss', '.memory-note-input'], note: '欢乐时光信笺正文文字' },
  { file: 'pages/memory/edit/edit.wxss', selector: '.form-input', surfaces: [['app.wxss', '.premium-card']], ownSurface: ['pages/memory/edit/edit.wxss', '.form-control.form-control-focused'], note: '欢乐时光信笺聚焦正文文字' },
  // issue #144：备注占位符不再用 0.35 白，颜色档位不弱于次要文字，落在输入框合成面上
  { file: 'app.wxss', selector: '.input-placeholder', surfaces: [['app.wxss', '.premium-card'], ['pages/period/edit/edit.wxss', '.form-picker']], note: '经期编辑日期占位' },
  { file: 'app.wxss', selector: '.input-placeholder', surfaces: [['app.wxss', '.premium-card'], ['pages/memory/edit/edit.wxss', '.memory-date-letter']], note: '欢乐时光信笺日期占位' },
  { file: 'app.wxss', selector: '.input-placeholder', surfaces: [['app.wxss', '.premium-card'], ['pages/period/edit/edit.wxss', '.form-input']], note: '经期编辑备注占位' },
  { file: 'app.wxss', selector: '.input-placeholder', surfaces: [['app.wxss', '.premium-card'], ['pages/memory/edit/edit.wxss', '.memory-note-input']], note: '欢乐时光信笺备注占位' },
  { file: 'app.wxss', selector: '.input-placeholder', surfaces: [['app.wxss', '.premium-card'], ['pages/memory/edit/edit.wxss', '.form-control.form-control-focused']], note: '欢乐时光信笺聚焦备注占位' },
  { file: 'app.wxss', selector: '.input-placeholder', surfaces: [['app.wxss', '.premium-card'], ['pages/bind/bind.wxss', '.code-input']], note: '绑定页房间码占位' },
  // issue #139：页底解除绑定在点之前就是危险样式，红字在卡片表面上同样要读得清
  { file: 'pages/settings/settings.wxss', selector: '.menu-item.danger .menu-text', surfaces: [['app.wxss', '.premium-card']], note: '设置页解除绑定危险行文字' }
]

test('the 4.5:1 benchmark: unselected tab text on jade', () => {
  const { color, backgroundColor } = JSON.parse(readFile('app.json')).tabBar
  const ratio = contrastRatio(color, backgroundColor)
  assert.ok(ratio >= MIN_SECONDARY_RATIO, `benchmark drifted: ${ratio.toFixed(2)}:1`)
})

test('every clickable arrow and secondary entry meets the secondary-text contrast floor on its real surface', () => {
  const failures = []
  for (const caseItem of CASES) {
    for (const ground of GROUNDS) {
      const { fg, bg } = effectivePair(caseItem, ground)
      const ratio = contrastRatio(fg, bg)
      if (ratio < MIN_SECONDARY_RATIO) {
        failures.push(`${caseItem.note} ${caseItem.selector}: ${fg} on ${bg} = ${ratio.toFixed(2)}:1`)
      }
    }
  }
  assert.deepEqual(failures, [])
})

test('bind incomplete room-code action keeps neutral text at 4.5:1 on canvas and jade canvas glass', () => {
  const caseItem = {
    file: 'pages/bind/bind.wxss',
    selector: '.btn-premium.join-code-inert',
    surfaces: [['app.wxss', '.premium-card']]
  }
  assert.equal(declarationsFor(caseItem.file, caseItem.selector).color, 'var(--text-secondary)')
  const failures = []
  for (const [index, ground] of GROUNDS.entries()) {
    const { fg, bg } = effectivePair(caseItem, ground)
    const ratio = contrastRatio(fg, bg)
    if (ratio < MIN_SECONDARY_RATIO) {
      failures.push(`${index === 0 ? 'canvas' : 'aurora peak'}: ${fg} on ${bg} = ${ratio.toFixed(2)}:1`)
    }
  }
  assert.deepEqual(failures, [])
})

test('input placeholder color is a registered token no weaker than secondary text', () => {
  const design = readFile('DESIGN.md')
  assert.match(design, /--text-placeholder/)
  assert.equal(declarationsFor('app.wxss', '.input-placeholder').color, 'var(--text-placeholder)')
  const placeholder = parseColor(APP_TOKENS['--text-placeholder'])
  const secondary = parseColor(APP_TOKENS['--text-secondary'])
  assert.deepEqual(placeholder, parseColor('#B1C9C1'))
  assert.deepEqual(placeholder, secondary)
  assert.ok(
    placeholder.a + 1e-9 >= secondary.a,
    `placeholder alpha ${placeholder.a} is weaker than secondary ${secondary.a}`
  )
})

test('picker and settings menu arrows ride the secondary text token, not the decorative tertiary', () => {
  for (const [file, selector] of [
    ['pages/settings/settings.wxss', '.menu-arrow'],
    ['pages/period/edit/edit.wxss', '.form-picker-arrow'],
    ['pages/memory/edit/edit.wxss', '.form-picker-arrow']
  ]) {
    assert.equal(
      declarationsFor(file, selector).color,
      'var(--text-secondary)',
      `${selector} in ${file} must use the secondary text token`
    )
  }
})
