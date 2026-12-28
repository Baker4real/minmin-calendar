const assert = require('node:assert/strict')
const fs = require('node:fs')
const { createMiniProgram } = require('./helpers/miniProgram')
const { listCalls, listed, markedDates } = require('./helpers/recordPages')
const path = require('node:path')
const test = require('node:test')
const { readSource } = require('./sourceFiles')
const { listWxmlFiles, parseWxssRules } = require('./designTokens')
const { evaluateWxmlExpression, renderWxmlAttribute, renderWxmlClasses, wxmlOpeningTags } = require('./wxmlTemplate')

// issue #78：房间码复制/解除绑定同屏可达、清除本地数据文案与行为对齐的页面接缝测试。
// issue #102：已绑定冷启动自动 switchTab 进首页（跳转失败才留「进入应用」兜底）；校验失败留在
// 本页给可点重试；已绑定卡不再有解除绑定（needUnbind 中间态入口保留）；创建后提示「把房间码发给 TA」；
// 加入成功后直达首页，由首页的一次性欢迎条说明配对结果。
// issue #104：绑定页收敛回 Aurora Bloom——紫粉试点 token/深紫画布/粉胶囊/粉幽灵整体移除，
// #78 的绑定页/设置页复制键像素同款契约按 DESIGN.md 重建条件恢复（fill/label/radius/padding/shadow 全等）。
// 观察用户能看见或能做到的事：哪个控件在场、哪句话显示、点按后落到哪个状态；
// 所有页面行为经共享微信平台替身驱动，真实 Room、云访问和页面 module 保持原样。

const repoRoot = path.join(__dirname, '..')

const readPageFile = (relativePath) => readSource(path.join(repoRoot, relativePath), 'utf8')
const readRawPageFile = (relativePath) => fs.readFileSync(path.join(repoRoot, relativePath), 'utf8')

test('bind and unbound Home share silent interlaced coral and mint hearts inside a tick dial', () => {
  for (const file of ['pages/bind/bind.wxml', 'pages/index/index.wxml']) {
    assert.match(readRawPageFile(file), /<import src="\/pages\/shared\/brand-hearts\.wxml" \/>/)
    const wxml = readPageFile(file)
    const badge = wxmlOpeningTags(wxml).find(tag => tag.classes.includes('brand-glass-hearts'))
    assert.ok(badge, `${file} expands the shared brand badge`)
    assert.equal(badge.attrs['aria-hidden'], 'true')
    for (const layer of ['brand-heart-rose', 'brand-heart-mint', 'brand-heart-frame']) {
      assert.ok(wxmlOpeningTags(wxml).some(tag => tag.classes.includes(layer)))
    }
    assert.doesNotMatch(wxml, /class="(?:hero-icon|no-room-icon)"[^>]*>♥</)
  }
  assert.match(readRawPageFile('app.wxss'), /@import '\.\/pages\/shared\/brand-hearts\.wxss';/)

  const ribbon = wxmlOpeningTags(readPageFile('pages/bind/bind.wxml')).find(tag => tag.classes.includes('brand-ribbon'))
  assert.equal(ribbon.attrs.src, '/images/brand-ribbon.png')
  assert.equal(ribbon.attrs.mode, 'aspectFit')
  assert.equal(ribbon.attrs['aria-hidden'], 'true')
  const css = readPageFile('pages/shared/brand-hearts.wxss')
  const frame = decodeURIComponent(findRule(css, '.brand-heart-frame')['background-image'])
  assert.match(frame, /data:image\/svg\+xml,.*<circle/)
  assert.equal((frame.match(/stroke-dasharray=/g) || []).length, 2, 'major and minor dial ticks')
  assert.equal(findRule(css, '.brand-glass-hearts')['pointer-events'], 'none')
  for (const [selector, color] of [['.brand-heart-rose', '#FFAB9F'], ['.brand-heart-mint', '#9DE2CF']]) {
    const rule = findRule(css, selector)
    const asset = /url\("(data:image\/svg\+xml,[^"]+)"\)/.exec(rule['background-image'] || '')
    assert.ok(asset, `${selector} uses an inline vector without an image request`)
    const svg = decodeURIComponent(asset[1])
    assert.match(svg, /d="M 0 82 C [^"Z]+ 0 82 Z"/, `${selector} closes at the heart tip`)
    assert.ok(svg.includes('stroke="' + color + '"'))
    assert.match(svg, /fill="none"/)
    assert.ok(new Set([...svg.matchAll(/<path [^>]*d="([^"]+)"/g)].map(match => match[1])).size >= 3, 'distinct silk strands')
    assert.doesNotMatch(svg, /(?:Gradient|filter|href=|src=|#C4A0D2)/i)
  }
})

test('bind bound screen puts the copy button in the same row as the room code, ahead of the enter-app main button', () => {
  const wxml = readPageFile('pages/bind/bind.wxml')
  const boundCard = sliceBetween(wxml, 'wx:if="{{bound}}"', 'wx:else')

  const copyButton = /class="copy-btn button-primary"[^>]*bindtap="copyRoomCode"/.exec(boundCard)
  assert.ok(copyButton, 'bound card must expose a copy button')
  assert.match(boundCard, /aria-label="复制房间码"/)

  // issue #84：房间码文本回归纯展示，已绑定屏只有复制键这一个复制入口
  assert.equal(
    (boundCard.match(/bindtap="copyRoomCode"/g) || []).length,
    1,
    'the bound screen must expose exactly one copy entry'
  )
  assert.doesNotMatch(
    boundCard,
    /class="room-code-value"[^>]*\s(?:bindtap|aria-role|aria-label)=/,
    'the room code text must stay plain display text, not a control'
  )

  // issue #83：复制键紧贴房间码正后方，两者同处一个行容器（容器开→房间码→复制键→容器闭），
  // 不再是复制键独占的居中行；#232：两页的房间码共用 shared/room-code.wxss 的同一个类。
  assert.match(
    boundCard,
    /<view class="[^"]*">\s*<text class="room-code-value"[^>]*>[^<]*<\/text>\s*<view class="copy-btn button-primary"[^>]*bindtap="copyRoomCode"[^>]*>\s*<text class="copy-btn-surface">复制<\/text>\s*<\/view>\s*<\/view>/,
    'the copy button must sit in the same row container as the room code'
  )
  const sharedRoomCode = findRule(readPageFile('pages/shared/room-code.wxss'), '.room-code-value')
  assert.equal(sharedRoomCode['font-size'], 'var(--font-size-title)')
  assert.equal(sharedRoomCode.color, 'var(--text-primary)')
  assert.equal(sharedRoomCode['letter-spacing'], 'var(--letter-spacing-room-code)')
  for (const file of ['pages/bind/bind.wxss', 'pages/settings/settings.wxss']) {
    assert.deepEqual(findRule(readPageFile(file), '.room-code-value'), sharedRoomCode, `${file} uses the shared room-code rule`)
  }

  assert.match(
    boundCard,
    /class="btn-premium button-primary"[^>]*bindtap="goHome"[^>]*aria-label="进入应用"/,
    '进入应用 stays on the bound screen as the jump-failure main button'
  )
  // issue #102：解除绑定移到设置页房间卡，已绑定卡不再有解绑入口；
  // 绑定页只保留 needUnbind 中间态（错误恢复路径）的就地解除入口
  assert.doesNotMatch(
    boundCard,
    /bindtap="unbind"/,
    'the bound card no longer offers unbind; it lives on the settings room card'
  )

  const unboundCard = wxml.slice(wxml.indexOf('wx:else', wxml.indexOf('wx:if="{{bound}}"')) + 'wx:else'.length)
  assert.doesNotMatch(
    unboundCard,
    /class="copy-btn/,
    'copy button belongs to the bound screen, not the create/join form'
  )
})

// #271：两页共用深海凭证票根；复制操作是 88rpx 透明热区包 60rpx 淡玫瑰胶囊，彻底关闭越界柔光。
test('bind and settings credential tickets share one navy slot and glow-free 88/60 rose capsule contract', () => {
  const sharedCss = readPageFile('pages/shared/room-code.wxss')
  const ticket = findRule(sharedCss, '.room-credential-ticket')
  assert.equal(ticket.display, 'flex')
  assert.equal(ticket['justify-content'], 'flex-start')
  assert.equal(ticket.padding, '20rpx 24rpx')
  assert.equal(ticket['border-radius'], 'var(--radius-md)')
  assert.equal(ticket.background, 'rgba(10,27,27,0.52)')
  assert.equal(ticket.border, '1px solid rgba(255,171,159,0.20)')
  assert.equal(ticket['box-shadow'], 'inset 0 2rpx 6rpx rgba(0,0,0,0.28)')

  const code = findRule(sharedCss, '.room-credential-ticket .room-code-value')
  assert.equal(code.flex, '1')
  assert.equal(code['min-width'], '0')
  assert.equal(code['text-align'], 'left')
  const sharedRule = findRule(sharedCss, '.copy-btn')
  assert.equal(sharedRule.background, 'transparent')
  assert.equal(sharedRule.color, 'var(--aurora-pink)')
  assert.equal(sharedRule.padding, '0')
  assert.equal(sharedRule['min-height'], '88rpx')
  assert.equal(sharedRule['box-shadow'], 'none')
  assert.equal(sharedRule['flex-shrink'], '0')
  const surface = findRule(sharedCss, '.copy-btn-surface')
  assert.equal(surface.display, 'flex')
  assert.equal(surface['align-items'], 'center')
  assert.equal(surface['justify-content'], 'center')
  assert.equal(surface.height, '60rpx')
  assert.equal(surface.padding, '0 28rpx')
  assert.equal(surface.background, 'rgba(255,171,159,0.14)')
  assert.equal(surface.color, 'var(--aurora-pink)')
  assert.equal(surface.border, '1px solid rgba(255,171,159,0.45)')
  assert.equal(surface['border-radius'], 'var(--radius-full)')
  assert.equal(surface['box-shadow'], 'none')
  assert.equal(surface['pointer-events'], 'none')
  assert.equal(findRule(sharedCss, '.copy-btn::before')['box-shadow'], 'none')
  assert.equal(findRule(sharedCss, '.copy-btn:active').transform, 'scale(0.94)')
  assert.equal(findRule(sharedCss, '.copy-btn:active::before').opacity, '0')

  for (const file of ['pages/bind/bind.wxss', 'pages/settings/settings.wxss']) {
    assert.match(readRawPageFile(file), /@import '\.\.\/shared\/room-code\.wxss';/)
    const localRules = parseWxssRules(readRawPageFile(file)).filter(rule => rule.selectors.some(selector =>
      selector.startsWith('.copy-btn') || selector.startsWith('.room-credential-ticket') || selector.startsWith('.bound-code-row')))
    assert.deepEqual(localRules, [], `${file} must not fork the credential-ticket contract`)
    for (const selector of ['.room-credential-ticket', '.copy-btn', '.copy-btn-surface']) {
      assert.deepEqual(findRule(readPageFile(file), selector), findRule(sharedCss, selector), `${file} expands ${selector} from the shared source`)
    }
  }
  for (const file of ['pages/bind/bind.wxml', 'pages/settings/settings.wxml']) {
    assert.match(readPageFile(file), /class="room-credential-ticket"/)
    assert.match(readPageFile(file), /<text class="copy-btn-surface">复制<\/text>/)
  }
})

test('created room code uses the shared ticket and coordinates enter-app rhythm with the share action', () => {
  const wxml = readPageFile('pages/bind/bind.wxml')
  const boundCard = sliceBetween(wxml, 'wx:if="{{bound}}"', 'wx:else')
  assert.match(
    boundCard,
    /<view class="room-credential-ticket">\s*<text class="room-code-value">\{\{roomCode\}\}<\/text>\s*<view class="copy-btn button-primary"/,
    'the ticket contains only the six-character code and its copy action'
  )

  const css = readPageFile('pages/bind/bind.wxss')
  const enter = findRule(css, '.btn-ghost')
  assert.equal(enter.width, '100%')
  assert.equal(enter['min-height'], '88rpx')
  assert.equal(enter.padding, '12px 28px')
  assert.equal(enter.margin, '0')
  assert.equal(enter['border-radius'], 'var(--radius-md)')
  const share = findRule(readPageFile('app.wxss'), 'button.share-invite')
  assert.equal(share['border-radius'], enter['border-radius'])
  assert.equal(share.margin, '0 0 30rpx')
})

// issue #104：粉胶囊/粉幽灵页面级覆盖整体移除——绑定页主按钮回 app 级玫瑰基类，
// 解除绑定（needUnbind 中间态就地入口）回 app 级警示红基类，红 tint Pressed 一并回归
test('bind buttons ride the app-level rose primary and warning-red danger families (issue #104)', () => {
  const css = readPageFile('pages/bind/bind.wxss')

  // 页面级覆盖不再存在：bind.wxss 不得再出现 .btn-premium / .btn-danger 及其 :active 规则
  for (const selector of ['.btn-premium', '.btn-danger', '.btn-danger:active']) {
    const pattern = new RegExp(`(?:^|\\r?\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{`)
    assert.doesNotMatch(css, pattern, `bind page must not override ${selector}; the app-level base applies`)
  }

  // app 级基类保持玫瑰主按钮与警示红危险按钮（红 tint Pressed 对 needUnbind 入口直接生效）
  const appPremium = findRule(readPageFile('app.wxss'), '.btn-premium')
  assert.equal(appPremium.background, 'var(--aurora-pink)')
  assert.equal(appPremium.color, 'var(--text-on-accent)')
  const appDangerTint = findRule(readPageFile('app.wxss'), '.btn-danger:active::before')
  assert.equal(appDangerTint['background-color'], 'rgba(249,115,115,0.12)')

  // needUnbind 中间态就地解除入口保留：布局间距在场，样式跟随 app 级警示红族
  const unbindInline = findRule(css, '.unbind-inline')
  assert.match(unbindInline['margin-top'], /^\d+rpx$/)
})

test('incomplete join action uses opaque quiet glass with no glow or pressed visual change', () => {
  const css = readPageFile('pages/bind/bind.wxss')
  const inert = findRule(css, '.btn-premium.join-code-inert')
  assert.equal(
    inert.background,
    'linear-gradient(rgba(255,255,255,0.05), rgba(255,255,255,0.05)), var(--glass-fallback)'
  )
  assert.equal(inert.border, '1px solid rgba(255,255,255,0.12)')
  assert.equal(inert.color, 'var(--text-secondary)')
  assert.equal(inert.opacity, '1')
  assert.equal(inert.transform, 'none')
  assert.equal(inert.transition, 'none')
  assert.equal(inert['box-shadow'], 'none')

  const glow = findRule(css, '.btn-premium.join-code-inert::before')
  assert.equal(glow.opacity, '0')
  assert.equal(glow['box-shadow'], 'none')
  assert.equal(
    parseWxssRules(css).some(rule => rule.selectors.includes('.btn-premium.join-code-inert:active')),
    false,
    'the inert state needs no clickable hover-class or pressed-only visual rule'
  )

  const appCss = readPageFile('app.wxss')
  const disabledPressed = findRule(appCss, '.btn-premium:active.disabled')
  assert.equal(disabledPressed.transform, 'none')
  for (const property of ['background', 'color', 'border', 'opacity', 'box-shadow']) {
    assert.equal(disabledPressed[property], undefined, `${property} stays at the quiet static value on press`)
  }
  assert.equal(
    findRule(appCss, '.btn-premium.disabled').opacity,
    '0.55',
    'the global disabled family remains unchanged for save and date-panel actions'
  )
})

// 按压底色把 :active 与 hover-class 并进同一条规则。查找任一选择器都要读到同一组声明。
test('findRule treats an :active selector and its hover-class as one rule', () => {
  const css = [
    '.btn-danger:active,',
    '.btn-danger.btn-danger-hover {',
    '  transform: scale(0.95);',
    '  background: linear-gradient(rgba(249,115,115,0.12), rgba(249,115,115,0.12)), var(--glass-fallback);',
    '}'
  ].join('\n')

  const active = findRule(css, '.btn-danger:active')
  const hover = findRule(css, '.btn-danger.btn-danger-hover')

  assert.equal(active.transform, 'scale(0.95)')
  assert.equal(active.background, 'linear-gradient(rgba(249,115,115,0.12), rgba(249,115,115,0.12)), var(--glass-fallback)')
  assert.deepEqual(hover, active)
})

// issue #104：未绑定表单域收敛回 Aurora 海军域——tab 条与输入框玻璃面回海军实底回退、
// 聚焦描边回玫瑰；输入仍用等宽数字/逐字槽位/1px 实线描边，#211 为接受含空白粘贴码去掉原始 6 字截断；
// 选中 tab 是描边玫瑰弱选中（issue #145），不再用主按钮实色填充。
// 需解绑中间态入口在场（样式跟随 app 级警示红），错误提示保持警示红族形态。
test('bind unbound form rides the navy Aurora glass while the error strip keeps the warning-red family', () => {
  const css = readPageFile('pages/bind/bind.wxss')

  // 紫粉试点整体退场：页面级 --bind-* token 与深紫画布覆盖不再存在
  assert.doesNotMatch(css, /--bind-/, 'the purple-pink pilot tokens must leave the bind page')
  assert.doesNotMatch(css, /\.page::before/, 'the dark-purple canvas override must leave the bind page')

  // #252：tab 条使用共享卡内凹轻玻璃轨道；输入框仍保留自身玻璃面。
  const tabBar = Object.assign({}, ...parseWxssRules(css)
    .filter(rule => rule.selectors.includes('.tab-bar'))
    .map(rule => rule.decls))
  assert.equal(tabBar.background, 'rgba(10,27,27,0.45)')
  assert.equal(tabBar.border, '1px solid rgba(255,255,255,0.07)')
  const codeInput = findRule(css, '.code-input')
  assert.equal(codeInput.background, 'rgba(10,27,27,0.88)')
  assert.equal(codeInput.border, '1px solid rgba(255,255,255,0.08)')

  // 卡片不再覆盖紫玻璃 tint：布局声明保留，background 交回 app 级 .premium-card
  const premiumCard = findRule(css, '.premium-card')
  assert.equal(premiumCard.background, undefined, 'the bind card must ride the app-level navy glass background')

  // 选中 tab 只保留玫瑰字，选中底与描边由共享滑块唯一承载，避免双层涂抹。
  const activeTab = findRule(css, '.tab.active')
  assert.equal(activeTab.color, 'var(--aurora-pink)')
  assert.equal(activeTab.background, 'transparent')
  assert.equal(activeTab['border-color'], 'transparent')

  // R10：原生 :focus 没有画出玫瑰，改由共享 focus/blur 类画出同一道 1px 实线。
  const focus = findRule(readPageFile('pages/shared/form-control.wxss'), '.form-control.form-control-focused')
  assert.equal(focus['border-color'], 'var(--aurora-pink)')

  // 错误提示保持警示红族（红字 + 红族浅底描边），需解绑中间态入口样式在场
  const errorMsg = findRule(css, '.error-msg')
  assert.equal(errorMsg.color, 'var(--color-danger)')
  assert.match(errorMsg.background, /rgba\(249,\s*115,\s*115,\s*0\.1\)/)
  assert.match(errorMsg.border, /1px solid rgba\(249,\s*115,\s*115,\s*0\.24\)/)
  // #234：重试不再是第二个红色错误面，整行句与首页、记录 tab 共用玫瑰可点色。
  const errorRetry = findRule(css, '.error-retry')
  assert.equal(errorRetry.color, 'var(--aurora-pink)')
  assert.equal(errorRetry.border, '1px solid rgba(255,255,255,0.1)')
  const unbindInline = findRule(css, '.unbind-inline')
  assert.match(unbindInline['margin-top'], /^\d+rpx$/)
})

test('shared form controls transition border and shadow by default and disable both under reduced motion', () => {
  const css = readPageFile('pages/shared/form-control.wxss')
  const base = findRule(css, '.form-control')
  assert.equal(base.transition, 'border-color var(--duration-state) ease, box-shadow var(--duration-state) ease')
  assert.equal(findRule(css, '.form-control.form-control-focused').transition, undefined)
  const reduced = css.slice(css.lastIndexOf('@media (prefers-reduced-motion: reduce)'))
  assert.equal(findRule(reduced, '.form-control').transition, 'none')
})

test('R10 room-code input shows the shared focused class on focus and clears it on blur', async (t) => {
  const app = bindPlatform(t)
  const page = app.launch('/pages/bind/bind')
  await app.settle()
  await app.dispatch(page, 'switchTab', { currentTarget: { dataset: { tab: 'join' } } })
  const input = wxmlOpeningTags(readPageFile('pages/bind/bind.wxml'))
    .find(tag => tag.tag === 'input' && tag.classes.includes('code-input'))
  assert.ok(input)
  assert.equal(input.attrs.bindfocus, 'onCodeFocus')
  assert.equal(input.attrs.bindblur, 'onCodeBlur')
  assert.equal(page.data.codeFocused, false)
  assert.equal(renderWxmlClasses(input.attrs.class, page.data).includes('form-control-focused'), false)

  await app.dispatch(page, 'onCodeFocus')
  assert.equal(page.data.codeFocused, true)
  assert.equal(renderWxmlClasses(input.attrs.class, page.data).includes('form-control-focused'), true)
  await app.dispatch(page, 'onCodeBlur')
  assert.equal(page.data.codeFocused, false)
  assert.equal(renderWxmlClasses(input.attrs.class, page.data).includes('form-control-focused'), false)
})

test('join form reserves the changing keyboard height only while its code field has focus', async t => {
  const app = bindPlatform(t)
  const page = app.launch('/pages/bind/bind')
  await app.settle()
  const select = tab => app.dispatch(page, 'switchTab', { currentTarget: { dataset: { tab } } })
  const resize = height => app.dispatch(page, 'onCodeKeyboardHeightChange', { detail: { height } })
  await select('join')
  await app.dispatch(page, 'onCodeFocus', { detail: { height: 250 } })
  assert.equal(page.data.keyboardHeight, 250)
  await resize(310)
  assert.equal(page.data.keyboardHeight, 310)
  await app.dispatch(page, 'onCodeBlur')
  await resize(310)
  assert.equal(page.data.keyboardHeight, 0)
  await app.dispatch(page, 'onCodeFocus', { detail: { height: 250 } })
  await select('create')
  await resize(250)
  assert.equal(page.data.keyboardHeight, 0)
  assert.equal(page.data.codeFocused, false)
})

test('join room-code input switches between 2rpx placeholder and 12rpx uppercase slot tracking', async (t) => {
  const app = bindPlatform(t)
  const page = app.launch('/pages/bind/bind')
  await app.settle()
  await app.dispatch(page, 'switchTab', { currentTarget: { dataset: { tab: 'join' } } })
  const input = wxmlOpeningTags(readPageFile('pages/bind/bind.wxml'))
    .find(tag => tag.tag === 'input' && tag.classes.includes('code-input'))
  assert.ok(input)
  assert.equal(renderWxmlAttribute(input.attrs.placeholder, page.data), '输入 6 位码')
  const classes = () => renderWxmlClasses(input.attrs.class, page.data)
  assert.equal(classes().includes('code-input-empty'), true)
  assert.equal(classes().includes('code-input-filled'), false)

  const css = readPageFile('pages/bind/bind.wxss')
  const empty = findRule(css, '.code-input.code-input-empty')
  assert.equal(empty['letter-spacing'], '2rpx')
  assert.equal(empty['text-indent'], '2rpx')
  assert.equal(empty['font-weight'], 'var(--font-weight-body)')
  const filled = findRule(css, '.code-input.code-input-filled')
  assert.equal(filled['letter-spacing'], 'var(--letter-spacing-code-input)')
  assert.equal(filled['text-indent'], 'var(--letter-spacing-code-input)')

  await app.dispatch(page, 'onCodeInput', { detail: { value: ' a b\tc 1 2 3 ' } })
  assert.equal(page.data.joinCode, 'ABC123')
  assert.equal(classes().includes('code-input-empty'), false)
  assert.equal(classes().includes('code-input-filled'), true)
  await app.dispatch(page, 'onCodeInput', { detail: { value: '' } })
  assert.equal(classes().includes('code-input-empty'), true)
  assert.equal(classes().includes('code-input-filled'), false)
})

test('join progress announces every digit and the native keyboard reserves the submit row', async t => {
  const app = bindPlatform(t)
  const page = app.launch('/pages/bind/bind')
  await app.settle()
  await app.dispatch(page, 'switchTab', { currentTarget: { dataset: { tab: 'join' } } })
  const wxml = readPageFile('pages/bind/bind.wxml')
  const input = wxmlOpeningTags(wxml).find(tag => tag.classes.includes('code-input'))
  const counter = wxmlOpeningTags(wxml).find(tag => tag.classes.includes('code-count'))
  const countText = wxml.match(/<text class="code-count [^<]*?">([^<]+)<\/text>/)[1]
  assert.equal(renderWxmlAttribute(input.attrs['adjust-position'] || '', page.data), 'true')
  assert.ok(Number(renderWxmlAttribute(input.attrs['cursor-spacing'], page.data)) >= 44)
  assert.equal(counter.attrs['aria-role'], 'status')
  for (let n = 0; n <= 7; n++) {
    await app.dispatch(page, 'onCodeInput', { detail: { value: 'ABC1234'.slice(0, n) } })
    assert.equal(renderWxmlAttribute(countText, page.data), n + ' / 6')
    assert.equal(renderWxmlAttribute(counter.attrs['aria-label'], page.data), '已输入 ' + n + ' 位，共需 6 位')
    if (n !== 6) await app.dispatch(page, input.attrs.bindconfirm)
  }
  assert.equal(app.cloud.calls.filter(call => call.name === 'joinRoom').length, 0)
})

test('join room-code action is inert at zero and five characters and submits the rose action at six', async (t) => {
  const app = bindPlatform(t)
  const page = app.launch('/pages/bind/bind')
  await app.settle()
  await app.dispatch(page, 'switchTab', { currentTarget: { dataset: { tab: 'join' } } })

  const assertInert = expectedLength => {
    const action = visibleJoinAction(page.data)
    const classes = renderWxmlClasses(action.attrs.class, page.data)
    assert.equal(page.data.joinCode.length, expectedLength)
    assert.ok(classes.includes('disabled'))
    assert.ok(classes.includes('join-code-inert'))
    assert.equal(action.attrs['aria-role'], 'button')
    assert.equal(action.attrs['aria-disabled'], 'true')
    assert.equal(action.attrs.bindtap, undefined, 'an incomplete code exposes no submit handler')
    assert.equal(action.attrs['hover-class'], undefined, 'an incomplete code exposes no press class')
  }

  assertInert(0)
  await app.dispatch(page, 'onCodeInput', { detail: { value: 'ABC12' } })
  assertInert(5)
  assert.equal(app.cloud.calls.some(call => call.name === 'joinRoom'), false)

  await app.dispatch(page, 'onCodeInput', { detail: { value: 'abc123' } })
  const action = visibleJoinAction(page.data)
  const classes = renderWxmlClasses(action.attrs.class, page.data)
  assert.equal(page.data.joinCode, 'ABC123')
  assert.equal(classes.includes('join-code-inert'), false)
  assert.equal(classes.includes('disabled'), false)
  assert.equal(classes.includes('loading'), false)
  assert.equal(action.attrs.bindtap, 'joinRoom')
  assert.equal(action.attrs['aria-label'], '加入房间')
  assert.equal(renderWxmlAttribute(action.attrs['aria-disabled'], page.data), 'false')
  await app.dispatch(page, action.attrs.bindtap)
  const join = app.cloud.calls.find(call => call.name === 'joinRoom')
  assert.equal(join.data.roomCode, 'ABC123')
})

test('pending room entry submits once and keeps the conflicting code editable for a corrected retry', async t => {
  for (const [tab, action] of [['join', 'joinRoom'], ['create', 'createRoom']]) {
    await t.test(tab, async t => {
      const app = bindPlatform(t)
      const page = app.launch('/pages/bind/bind')
      await app.settle()
      const select = tab => app.dispatch(page, 'switchTab', { currentTarget: { dataset: { tab } } })
      await select(tab)
      if (tab === 'join') await app.dispatch(page, 'onCodeInput', { detail: { value: 'room01' } })
      const pending = app.cloud.when(action).defer()
      const entering = app.dispatch(page, action)
      await app.dispatch(page, action)
      await select(tab === 'join' ? 'create' : 'join')
      const input = wxmlOpeningTags(readPageFile('pages/bind/bind.wxml')).find(tag => tag.tag === 'input')
      assert.equal(renderWxmlAttribute(input.attrs.disabled, page.data), 'true')
      assert.equal(page.data.tab, tab)
      assert.equal(app.cloud.calls.filter(call => call.name === action).length, 1)
      pending.resolve({ code: -5, msg: '你已加入其他房间，请先解除绑定' })
      await entering
      assert.equal(page.data.needUnbind, true)
      assert.equal(page.data.loading, false)
      if (tab === 'join') {
        assert.equal(page.data.joinCode, 'ROOM01')
        assert.equal(renderWxmlAttribute(input.attrs.disabled, page.data), 'false')
        await app.dispatch(page, 'onCodeInput', { detail: { value: 'room02' } })
        assert.equal(page.data.needUnbind, false, 'a new code has not been refused')
        app.cloud.when('joinRoom').reply({ code: 0, roomCode: 'ROOM02' })
        await app.dispatch(page, 'joinRoom')
        assert.deepEqual(app.cloud.calls.filter(call => call.name === action).map(call => call.data.roomCode), ['ROOM01', 'ROOM02'])
        assert.equal(homeJumps(app).length, 1)
      }
    })
  }
})

test('join loading keeps its original loading branch without the incomplete-code inert class', async (t) => {
  const app = bindPlatform(t)
  const page = app.launch('/pages/bind/bind?roomCode=ROOM05')
  await app.settle()
  const pending = app.cloud.when('joinRoom').defer()
  const joining = app.dispatch(page, 'joinRoom')
  await app.settle()

  assert.equal(page.data.loading, true)
  const action = visibleJoinAction(page.data)
  const classes = renderWxmlClasses(action.attrs.class, page.data)
  assert.ok(classes.includes('loading'))
  assert.equal(classes.includes('join-code-inert'), false)
  assert.equal(classes.includes('disabled'), false)
  assert.equal(action.attrs['aria-disabled'], 'true')
  assert.equal(action.attrs.bindtap, undefined)

  pending.resolve({ code: 0, roomCode: 'ROOM05' })
  await joining
  await app.settle()
  assert.equal(page.data.loading, false)
})

// issue #138：加入房间时六位码完整可见、在框内居中，输入框与上方说明、下方主按钮同宽。
test('join room-code field has an 88rpx line and lines up with the hint and the main button', () => {
  const css = readPageFile('pages/bind/bind.wxss')
  const codeInput = findRule(css, '.code-input')
  const baseInput = findRule(css, '.form-control')

  assert.equal(codeInput.height, '88rpx', 'the field needs an explicit height at the touch step')
  assert.equal(codeInput['line-height'], '88rpx', 'the line box must match that height so glyphs are not clipped')
  assert.equal(baseInput.width, '100%', 'the field spans the card, same as the hint and the main button')
  assert.equal(codeInput['text-align'], 'center')
  assert.equal(baseInput['box-sizing'], 'border-box')
  assert.equal(codeInput.padding, '0 20rpx', 'vertical padding must not eat the line box')

  const placeholder = findRule(readPageFile('pages/bind/bind.wxss'), '.input-placeholder')
  assert.equal(placeholder['line-height'], '88rpx', 'the placeholder uses the same line box as the code')
})

// issue #138：首屏副标题用 text 组件认识的换行符分成两句，不用 br。
test('bind subtitle breaks the two phrases with a newline inside the text', () => {
  const wxml = readPageFile('pages/bind/bind.wxml')
  const hero = /<text class="hero-desc">([\s\S]*?)<\/text>/.exec(wxml)
  assert.ok(hero, 'the launch subtitle is a text node')
  assert.equal(hero[1], '两个人的专属空间\\n共享经期与欢乐时光')
  assert.doesNotMatch(hero[1], /<br\b/i)
})

// #271：副标题已经表达双人专属，卡片不再重复同义隐私提示；两个子表单自己的操作说明保留。
test('bind card removes the privacy sentence that repeats the launch subtitle', () => {
  const wxml = readPageFile('pages/bind/bind.wxml')
  const unbound = wxml.slice(wxml.indexOf('wx:else'))
  assert.doesNotMatch(unbound, /房间只有你们两个人能看到/)
  assert.match(unbound, /生成房间码，把码发给对方加入/)
  assert.match(unbound, /输入对方给你的房间码/)
})

// issue #138：模板护栏。text 节点里出现 br 时，小程序不会换行，两句会粘在一起。
test('page templates do not put a br tag inside a text node', () => {
  const offenders = []
  for (const file of listWxmlFiles(repoRoot)) {
    const relative = path.relative(repoRoot, file).replaceAll('\\', '/')
    const wxml = readSource(file, 'utf8').replace(/<!--[\s\S]*?-->/g, '')
    for (const body of textNodeBodies(wxml)) {
      if (/<br\b/i.test(body)) offenders.push(`${relative}: ${body.trim()}`)
    }
  }
  assert.deepEqual(offenders, [])
})

test('copy buttons press instantly under reduced motion on both bind and settings', () => {
  // #232：两页经 @import 共用这一段；RM 下移除 transform 与柔光过渡，按下立即到位。
  const css = readPageFile('pages/shared/room-code.wxss')
  const rmStart = css.lastIndexOf('@media (prefers-reduced-motion: reduce)')
  assert.ok(rmStart !== -1, 'shared room-code styles must register a prefers-reduced-motion block')
  assert.match(
    css.slice(rmStart),
    /\.copy-btn[^{]*\{[^}]*transition:\s*none/,
    'shared reduced-motion block must neutralize the copy button transform transition'
  )
  assert.match(
    css.slice(rmStart),
    /\.copy-btn::before[^{]*\{[^}]*transition:\s*none/,
    'shared reduced-motion block must make the copy button glow switch instantly'
  )
})

test('bind page exposes same-screen unbind for create and join refused by another room', async (t) => {
  for (const action of ['createRoom', 'joinRoom']) {
    await t.test(action, async (t) => {
      for (const [msg, displayed] of [
        ['你目前属于另一个房间，需要退出后才能继续', '你目前属于另一个房间，需要退出后才能继续'],
        ['membership conflict', '这次没有完成，请重试'],
        ['云数据库查询超时 (15000ms)', '网络不太稳定，请重试']
      ]) {
        await t.test(msg, async (t) => {
          const app = bindPlatform(t, { [action]: { code: -5, msg } })
          const page = app.launch(action === 'joinRoom' ? '/pages/bind/bind?roomCode=ROOM01' : '/pages/bind/bind')
          await app.settle()
          await app.dispatch(page, action)
          assert.equal(page.data.errorMsg, displayed)
          assert.equal(page.data.needUnbind, true)
          assert.match(readPageFile('pages/bind/bind.wxml'), /wx:elif="\{\{needUnbind\}\}"[^>]*bindtap="unbind"/)
        })
      }
    })
  }
})

test('bind page does not offer unbind for ordinary create/join failures', async (t) => {
  const app = bindPlatform(t, {
    createRoom: { code: -1, msg: '创建失败：网络超时' },
    joinRoom: { code: -1, msg: '房间不存在，请检查房间码' }
  })
  const page = app.launch('/pages/bind/bind')
  await app.settle()
  await app.dispatch(page, 'createRoom')
  assert.equal(page.data.needUnbind, false)
  await app.dispatch(page, 'switchTab', { currentTarget: { dataset: { tab: 'join' } } })
  await app.dispatch(page, 'onCodeInput', { detail: { value: 'room01' } })
  await app.dispatch(page, 'joinRoom')
  assert.equal(page.data.joinCode, 'ROOM01')
  assert.equal(page.data.errorMsg, '房间不存在，请检查房间码')
  assert.equal(page.data.needUnbind, false)
})

test('create and join failures render their error strip with an alert role', async (t) => {
  const errorStrip = wxmlOpeningTags(readPageFile('pages/bind/bind.wxml')).find(tag => tag.classes.includes('error-msg'))
  assert.ok(errorStrip, 'bind page has an error strip')
  for (const [action, message] of [['createRoom', '创建失败'], ['joinRoom', '房间不存在，请检查房间码']]) {
    await t.test(action, async (t) => {
      const app = bindPlatform(t, { [action]: { code: -1, msg: message } })
      const page = app.launch(action === 'joinRoom' ? '/pages/bind/bind?roomCode=ROOM01' : '/pages/bind/bind')
      await app.settle()
      await app.dispatch(page, action)
      assert.equal(page.data.errorMsg, message)
      assert.equal(Boolean(evaluateWxmlExpression(errorStrip.attrs['wx:if'].slice(2, -2), page.data)), true)
      assert.equal(errorStrip.attrs['aria-role'], 'alert')
    })
  }
})

test('create and join clear the unbind entry for other failures even when the copy contains the old hint', async (t) => {
  for (const action of ['createRoom', 'joinRoom']) {
    await t.test(action, async (t) => {
      const app = bindPlatform(t, { [action]: { code: -5, msg: '你目前属于另一个房间' } })
      const page = app.launch(action === 'joinRoom' ? '/pages/bind/bind?roomCode=ROOM01' : '/pages/bind/bind')
      await app.settle()
      await app.dispatch(page, action)
      assert.equal(page.data.needUnbind, true)
      app.cloud.when(action).reply({ code: -1, msg: '请先解除绑定，再重试' })
      await app.dispatch(page, action)
      assert.equal(page.data.errorMsg, '请先解除绑定，再重试')
      assert.equal(page.data.needUnbind, false)
      app.cloud.when(action).reject(new Error('network down'))
      await app.dispatch(page, action)
      assert.equal(page.data.errorMsg, '网络不太稳定，请重试')
      assert.equal(page.data.needUnbind, false)
      assert.equal(page.data.loading, false)
    })
  }
})

test('confirming same-screen unbind uses unknown no-code copy and leaves only through the shared danger action', async (t) => {
  const app = bindPlatform(t, { createRoom: { code: -5, msg: '你已加入其他房间，请先解除绑定后再创建新房间' } })
  app.cloud.when('leaveRoom').reply({ code: 0, archivedCount: 0 })
  const page = app.launch('/pages/bind/bind')
  await app.settle()
  await app.dispatch(page, 'createRoom')
  assert.equal(page.data.needUnbind, true)
  const writes = []
  const setStorageSync = app.wx.setStorageSync
  app.wx.setStorageSync = (key, value) => {
    writes.push(key)
    return setStorageSync(key, value)
  }
  const unbinding = app.dispatch(page, 'unbind')
  await app.settle()
  assert.equal(page.data.confirmationTitle, '解除绑定？')
  assert.equal(page.data.confirmationContent, '解除后你这边看不到这本日历，记录不会删除。TA 还在房间里时，用原来的房间码加入；房间里只剩你时，在绑定页点「我来建房间」恢复')
  assert.deepEqual(page.data.confirmationActions, [
    { id: 'confirm', text: '解除绑定', kind: 'danger' },
    { id: 'cancel', text: '取消', kind: 'secondary' }
  ])
  assert.deepEqual(app.wx.modals, [])
  assert.equal(app.cloud.calls.some(call => call.name === 'leaveRoom'), false)
  await app.dispatch(page, 'onConfirmationAction', { currentTarget: { dataset: { action: 'confirm' } } })
  await app.advance(200)
  await unbinding
  await app.settle()
  assert.equal(app.cloud.calls.filter(call => call.name === 'leaveRoom').length, 1)
  assert.equal(page.data.bound, false)
  assert.equal(page.data.needUnbind, false)
  assert.equal(page.data.errorMsg, '')
  assert.equal(page.data.leaveRecoveryNotice, '想回原来的房间，用原来的房间码加入')
  assert.deepEqual(writes, [], 'same-screen outcome handoff must not write local storage')
  assert.equal(app.navigation.length, 1, 'same-screen unbind adds no route or route parameters')
  assert.deepEqual(app.wx.toasts, [], 'the existing same-screen unbind remains silent')
})

test('create resolving an already paired Room goes straight Home without inventing a waiting invitation', async t => {
  const app = bindPlatform(t, { failHome: true, createRoom: { code: 0, room: { roomCode: 'ROOM05', status: 'paired' } } })
  const page = app.launch('/pages/bind/bind')
  await app.settle()
  await app.dispatch(page, 'switchTab', { currentTarget: { dataset: { tab: 'create' } } })
  await app.dispatch(page, 'createRoom')
  assert.equal(homeJumps(app).length, 1)
  assert.deepEqual(boundCardActions(page.data), [{ tier: 'primary', label: '进入应用', action: 'goHome' }])
  assert.equal(app.share(page).path, '/pages/bind/bind')
  assert.equal(app.platformCalls.vibrateShort, undefined)
  assert.equal(app.cloud.calls.filter(call => call.name === 'dataOp').length, 0)
})

test('creation needs confirmed waiting and a six-character Room code to offer an invitation', async t => {
  for (const room of [
    { roomCode: 'ROOM05' },
    { roomCode: 'ROOM05', status: 'unknown' },
    { roomCode: 'AB', status: 'waiting' },
    { roomCode: 'AB&123', status: 'waiting' }
  ]) {
    await t.test(JSON.stringify(room), async t => {
      const app = bindPlatform(t, { failHome: true, createRoom: { code: 0, room } })
      const page = app.launch('/pages/bind/bind')
      await app.settle()
      await app.dispatch(page, 'createRoom')
      assert.equal(app.share(page).path, '/pages/bind/bind')
      assert.deepEqual(boundCardActions(page.data), [{ tier: 'primary', label: '进入应用', action: 'goHome' }])
      assert.deepEqual(app.clipboard, [])
    })
  }
})

test('created room shows the room-ready title and its next-step explanation before the code', async (t) => {
  const app = bindPlatform(t, { createRoom: { code: 0, room: { roomCode: 'ROOM05', status: 'waiting' } } })
  const page = app.launch('/pages/bind/bind')
  await app.settle()
  await app.dispatch(page, 'createRoom')

  const card = sliceBetween(readPageFile('pages/bind/bind.wxml'), 'wx:if="{{bound}}"', 'wx:else')
  const status = /<view class="bound-status">([\s\S]*?)<\/view>/.exec(card)
  const explanation = /<text wx:if="\{\{justCreated\}\}" class="info-text">([\s\S]*?)<\/text>/.exec(card)
  assert.ok(status)
  assert.ok(explanation)
  assert.equal(renderWxmlAttribute(status[1], page.data), '房间建好了')
  assert.equal(explanation[1], '把房间码发给 TA，一起共享这份日历')
  assert.ok(status.index < explanation.index)
  assert.ok(explanation.index < card.indexOf('class="room-credential-ticket"'))
})

test('creating a room leaves its code ready to copy and share, with sharing the only main action', async (t) => {
  const app = bindPlatform(t, { createRoom: { code: 0, room: { roomCode: 'ROOM05', status: 'waiting' } }, failHome: true })
  const page = app.launch('/pages/bind/bind')
  await app.settle()
  await app.dispatch(page, 'createRoom')
  assert.equal(page.data.bound, true)
  assert.equal(page.data.roomCode, 'ROOM05')
  assert.equal(page.data.needUnbind, false)
  assert.equal(page.data.justCreated, true)
  assert.equal(page.data.homeJumpFailed, false)
  assert.equal(homeJumps(app).length, 0)
  const actions = [{ tier: 'primary', label: '发给 TA', action: 'share' }, { tier: 'secondary', label: '进入应用', action: 'goHome' }]
  assert.deepEqual(boundCardActions(page.data), actions)
  await app.dispatch(page, 'copyRoomCode')
  assert.deepEqual(app.clipboard, ['ROOM05'])
  assert.deepEqual(app.wx.toasts, [{ title: '房间码已复制' }])
  await app.dispatch(page, 'goHome')
  assert.equal(page.data.homeJumpFailed, true)
  assert.deepEqual(boundCardActions(page.data), actions, 'a failed home jump does not demote sharing')
  const card = sliceBetween(readPageFile('pages/bind/bind.wxml'), 'wx:if="{{bound}}"', 'wx:else')
  assert.match(card, /wx:if="\{\{justCreated\}\}"[^>]*>\s*把房间码发给 TA，一起共享这份日历\s*<\//)
  assert.equal((card.match(/bindtap="copyRoomCode"/g) || []).length, 1)
  app.hide()
  app.show()
  await app.settle()
  assert.equal(page.data.justCreated, false)
})

test('bind page shares a fixed invite card carrying only the room code to the launch screen', async (t) => {
  const app = bindPlatform(t, { createRoom: { code: 0, room: { roomCode: 'ROOM05', status: 'waiting' } } })
  const page = app.launch('/pages/bind/bind')
  await app.settle()
  await app.dispatch(page, 'createRoom')
  const card = app.share(page)
  assert.equal(JSON.parse(readPageFile('app.json')).pages[0], 'pages/bind/bind')
  assert.equal(card.title, '邀请你加入我的日历')
  assert.equal(card.path, '/pages/bind/bind?roomCode=ROOM05')
  assert.equal(card.imageUrl, '/images/invite-card.png')
  assert.doesNotMatch(card.title, /经期|欢乐时光|记录|ROOM05/)
  assert.equal(JSON.stringify(card).replace(card.path, '').includes('ROOM05'), false)
  const boundCard = sliceBetween(readPageFile('pages/bind/bind.wxml'), 'wx:if="{{bound}}"', 'wx:else')
  const button = /<button\b[^>]*>\s*发给 TA\s*<\/button>/.exec(boundCard)
  assert.ok(button)
  assert.match(button[0], /open-type="share"/)
  assert.match(button[0], /wx:if="\{\{justCreated\}\}"/)
})

test('bind without a room code shares only the ordinary app card with static artwork', async (t) => {
  const app = bindPlatform(t)
  const page = app.launch('/pages/bind/bind')
  await app.settle()

  assert.deepEqual(app.share(page), {
    title: '美少女的日历',
    path: '/pages/bind/bind',
    imageUrl: '/images/invite-card.png'
  })
})

test('bind with a paired or unknown Room shares only the ordinary static card', async (t) => {
  for (const status of ['paired', undefined]) {
    await t.test(status || 'unknown', async (t) => {
      const app = bindPlatform(t, { room: { roomCode: 'ROOM05', status }, failHome: true })
      const page = app.launch('/pages/bind/bind')
      await app.settle()

      assert.equal(page.data.bound, true)
      const card = app.share(page)
      assert.deepEqual(card, {
        title: '美少女的日历',
        path: '/pages/bind/bind',
        imageUrl: '/images/invite-card.png'
      })
      assert.equal(JSON.stringify(card).includes('ROOM05'), false)
    })
  }
})

test('bind create and join panels breathe with two-layer grid and keep collapsed controls out of focus and screen readers', async (t) => {
  const app = bindPlatform(t)
  const page = app.launch('/pages/bind/bind')
  await app.settle()

  const wxml = readPageFile('pages/bind/bind.wxml')
  const tags = wxmlOpeningTags(wxml)
  const entries = tags.filter(tag => tag.classes[0] === 'tab')
  const tabBar = tags.find(tag => tag.classes[0] === 'tab-bar')
  const panels = tags.filter(tag => tag.classes.includes('bind-form-panel'))
  const createAction = tags.find(tag => tag.attrs.bindtap === 'createRoom')
  const joinAction = tags.find(tag => tag.attrs.bindtap === 'joinRoom')
  const input = tags.find(tag => tag.classes.includes('code-input'))
  assert.ok(tabBar)
  assert.equal(panels.length, 2, 'both subforms stay mounted for measured transitions')
  assert.ok(panels.every(panel => panel.classes.includes('disclosure-grid')))
  assert.ok(createAction && joinAction && input)
  assert.deepEqual(entries.map(tag => tag.attrs['aria-label']), ['我来建房间', '我有房间码'])
  assert.equal(page.data.tab, '')

  const panelOpen = flow => {
    const panel = panels.find(tag => tag.attrs['data-flow'] === flow)
    assert.ok(panel, `expected the ${flow} panel`)
    assert.equal(panel.attrs['wx:if'], undefined, 'the panel must not unmount during collapse')
    return renderWxmlClasses(panel.attrs.class, page.data).includes('bind-form-panel-open')
  }
  const panelHidden = flow => {
    const panel = panels.find(tag => tag.attrs['data-flow'] === flow)
    return renderWxmlAttribute(panel.attrs['aria-hidden'], page.data)
  }
  const actionDisabled = action => renderWxmlAttribute(action.attrs['aria-disabled'], page.data)
  const renderedEntryClasses = entry => renderWxmlClasses(entry.attrs.class, page.data)
  for (const flow of ['create', 'join']) {
    assert.equal(panelOpen(flow), false)
    assert.equal(panelHidden(flow), 'true')
  }
  assert.equal(actionDisabled(createAction), 'true')
  assert.equal(actionDisabled(joinAction), 'true')
  assert.equal(renderWxmlAttribute(input.attrs.disabled, page.data), 'true', 'collapsed native input cannot receive focus')
  assert.deepEqual(renderWxmlClasses(tabBar.attrs.class, page.data), ['tab-bar', 'tab-bar-unselected'])
  for (const entry of entries) {
    assert.deepEqual(renderedEntryClasses(entry), ['tab', 'tab-equal'])
    assert.equal(evaluateWxmlExpression(entry.attrs['aria-checked'].slice(2, -2), page.data), false)
  }
  const bindRawCss = readRawPageFile('pages/bind/bind.wxss')
  assert.match(bindRawCss, /@import '\.\.\/shared\/disclosure\.wxss';/)
  const bindCss = readPageFile('pages/bind/bind.wxss')
  assert.equal(findRule(bindRawCss, '.tab-bar')['margin-bottom'], '30rpx')
  assert.equal(findRule(bindRawCss, '.tab-bar.tab-bar-unselected')['margin-bottom'], '0')
  const collapsed = findRule(bindCss, '.disclosure-grid')
  assert.equal(collapsed.display, 'grid')
  assert.equal(collapsed['grid-template-rows'], '0fr')
  assert.equal(collapsed.opacity, '0')
  assert.equal(collapsed['pointer-events'], 'none')
  assert.equal(findRule(bindCss, '.bind-form-panel').transition, 'grid-template-rows var(--duration-state) var(--ease-out), opacity var(--duration-state) ease')
  const expanded = findRule(bindCss, '.disclosure-grid.bind-form-panel-open')
  assert.equal(expanded['grid-template-rows'], '1fr')
  assert.equal(expanded.opacity, '1')
  assert.equal(expanded['pointer-events'], 'auto')
  const inner = findRule(bindCss, '.disclosure-inner')
  assert.equal(inner['min-height'], '0')
  assert.equal(inner.overflow, 'hidden')
  const reduced = bindCss.slice(bindCss.lastIndexOf('@media (prefers-reduced-motion: reduce)'))
  assert.equal(findRule(reduced, '.bind-form-panel').transition, 'none')

  await app.dispatch(page, 'switchTab', { currentTarget: { dataset: { tab: 'join' } } })
  assert.equal(panelOpen('create'), false)
  assert.equal(panelOpen('join'), true)
  assert.equal(panelHidden('create'), 'true')
  assert.equal(panelHidden('join'), 'false')
  assert.equal(actionDisabled(createAction), 'true')
  assert.equal(actionDisabled(joinAction), 'false')
  assert.equal(renderWxmlAttribute(input.attrs.disabled, page.data), 'false')
  assert.deepEqual(renderWxmlClasses(tabBar.attrs.class, page.data), ['tab-bar'])
  assert.deepEqual(renderedEntryClasses(entries[0]), ['tab'])
  assert.deepEqual(renderedEntryClasses(entries[1]), ['tab', 'active'])

  await app.dispatch(page, 'switchTab', { currentTarget: { dataset: { tab: 'create' } } })
  assert.equal(panelOpen('create'), true)
  assert.equal(panelOpen('join'), false)
  assert.equal(panelHidden('create'), 'false')
  assert.equal(panelHidden('join'), 'true')
  assert.equal(actionDisabled(createAction), 'false')
  assert.equal(actionDisabled(joinAction), 'true')
  assert.equal(renderWxmlAttribute(input.attrs.disabled, page.data), 'true')
  assert.deepEqual(renderedEntryClasses(entries[0]), ['tab', 'active'])
  assert.deepEqual(renderedEntryClasses(entries[1]), ['tab'])
})

test('sharing then revalidating a paired or different Room retires the invitation and stale recovery count', async t => {
  for (const room of [{ roomCode: 'ROOM05', status: 'paired' }, { roomCode: 'ROOM02', status: 'waiting' }]) {
    await t.test(room.status, async t => {
      const app = bindPlatform(t, { createRoom: { code: 0, room: { roomCode: 'ROOM05', status: 'waiting' } } })
      const page = app.launch('/pages/bind/bind')
      await app.settle()
      const memories = app.cloud.when({ name: 'dataOp', data: { action: 'list', collection: 'memories' } }).defer()
      const creating = app.dispatch(page, 'createRoom')
      await app.settle()
      assert.equal(app.share(page).path, '/pages/bind/bind?roomCode=ROOM05')
      app.hide()
      app.cloud.when('getMyRoom').reply({ code: 0, room })
      app.show()
      await app.settle()
      memories.resolve({ code: 0, data: [{ _id: 'old' }] })
      await creating
      assert.equal(page.data.roomCode, room.roomCode)
      assert.equal(page.data.restoredNotice, '')
      assert.equal(homeJumps(app).length, 0)
      assert.deepEqual(boundCardActions(page.data), [{ tier: 'primary', label: '进入应用', action: 'goHome' }])
      await app.dispatch(page, 'goHome')
      assert.equal(homeJumps(app).length, 1)
    })
  }
})

test('a creator sees one welcome even when TA joins before the first Home visit', async t => {
  const room = { roomCode: 'JADE23', status: 'waiting' }
  const app = bindPlatform(t, { createRoom: { code: 0, room } })
  const bind = app.launch('/pages/bind/bind')
  await app.settle()
  await app.dispatch(bind, 'createRoom')
  const invite = app.share(bind)
  assert.equal(invite.path, '/pages/bind/bind?roomCode=JADE23')
  app.hide()
  const verification = app.cloud.when('getMyRoom').defer()
  app.show()
  assert.equal(app.share(bind).path, '/pages/bind/bind', 'revalidation cannot forward the earlier waiting answer')
  verification.resolve({ code: 0, room: { ...room, status: 'paired' } })
  await app.settle()
  assert.equal(app.currentPage, bind)
  assert.equal(bind.data.justCreated, false)
  assert.equal(app.share(bind).path, '/pages/bind/bind')
  assert.deepEqual(app.clipboard, [])
  app.cloud.when('dataOp').reply({ code: 0, data: [], roomStatus: 'paired' })
  const before = app.cloud.calls.length
  await app.dispatch(bind, 'goHome')
  await app.settle()
  const home = app.currentPage
  assert.equal(home.route, 'pages/index/index')
  assert.deepEqual(app.cloud.calls.slice(before).map(call => call.data.roomCode), ['JADE23', 'JADE23'])
  assert.equal(app.rendered(home).partnerWelcome, true)
  app.hide()
  app.show()
  await app.settle()
  assert.equal(app.rendered(home).partnerWelcome, false)
  app.teardown()

  // An independent device opens the actual path. No ambient room cache or manual code transfer.
  const paired = { code: 0, data: [], roomStatus: 'paired' }
  const guest = bindPlatform(t, { joinRoom: { code: 0 }, periods: paired, memories: paired })
  const landing = guest.launch(invite.path)
  await guest.settle()
  assert.equal(landing.data.joinCode, 'JADE23')
  await guest.dispatch(landing, 'joinRoom')
  await guest.settle()
  assert.equal(guest.currentPage.route, 'pages/index/index')
  assert.deepEqual(guest.cloud.calls.filter(call => call.name === 'dataOp').map(call => call.data.roomCode), ['JADE23', 'JADE23'])
  assert.equal(guest.currentPage.data.partnerWelcome, true)
  guest.hide()
  guest.show()
  await guest.settle()
  assert.equal(guest.currentPage.data.partnerWelcome, false)
})

test('cancelling invite share skips home navigation on that return show only', async (t) => {
  const app = bindPlatform(t, { createRoom: { code: 0, room: { roomCode: 'ROOM05', status: 'waiting' } } })
  const page = app.launch('/pages/bind/bind')
  await app.settle()
  await app.dispatch(page, 'createRoom')
  app.cloud.when('getMyRoom').reply({ code: 0, room: { roomCode: 'ROOM05', status: 'waiting' } })

  const card = app.share(page)
  assert.equal(card.path, '/pages/bind/bind?roomCode=ROOM05')
  app.hide()
  app.show()
  await app.settle()
  assert.equal(homeJumps(app).length, 0, 'the show that closes the share panel stays on Bind')
  assert.deepEqual(app.clipboard, [])
  assert.equal(app.storage.partnerWelcome || '', '')
  assert.equal(app.currentPage.route, 'pages/bind/bind')
  assert.equal(page.data.bound, true)
  assert.equal(page.data.justCreated, true)
  assert.deepEqual(boundCardActions(page.data), [
    { tier: 'primary', label: '发给 TA', action: 'share' },
    { tier: 'secondary', label: '进入应用', action: 'goHome' }
  ])

  app.hide()
  app.show()
  await app.settle()
  assert.equal(homeJumps(app).length, 1, 'a later show resumes the normal bound-room navigation')
  assert.equal(app.currentPage.route, 'pages/index/index')
})

test('bind page normalizes every whitespace in an invite and ignores malformed invite lengths', async (t) => {
  for (const [code, tab, joinCode] of [
    ['ROOM05', 'join', 'ROOM05'],
    [' a b\tc 1 2 3 ', 'join', 'ABC123'],
    ['ABC', '', ''],
    ['AB&123', '', '']
  ]) {
    await t.test(JSON.stringify(code), async (t) => {
      const app = bindPlatform(t)
      const page = app.launch(`/pages/bind/bind?roomCode=${encodeURIComponent(code)}`)
      await app.settle()
      assert.equal(page.data.bound, false)
      assert.equal(page.data.tab, tab)
      assert.equal(page.data.joinCode, joinCode)
      assert.equal(page.data.errorMsg, '')
      assert.equal(app.cloud.calls.some(call => call.name === 'joinRoom'), false)
      assert.equal(homeJumps(app).length, 0)
    })
  }
})

test('bind page removes all whitespace from pasted input before uppercasing and joining', async (t) => {
  const app = bindPlatform(t)
  const page = app.launch('/pages/bind/bind')
  await app.settle()
  await app.dispatch(page, 'switchTab', { currentTarget: { dataset: { tab: 'join' } } })
  await app.dispatch(page, 'onCodeInput', { detail: { value: ' a b\tc 1 2 3 ' } })
  assert.equal(page.data.joinCode, 'ABC123')
  const input = wxmlOpeningTags(readPageFile('pages/bind/bind.wxml')).find(tag => tag.classes.includes('code-input'))
  assert.notEqual(input.attrs.maxlength, '6', 'the raw input must accept whitespace around a six-character code')
  await app.dispatch(page, 'joinRoom')
  const join = app.cloud.calls.find(call => call.name === 'joinRoom')
  assert.equal(join.data.roomCode, 'ABC123')
})

test('cached-room launch validates and preloads records together, then Home joins that in-flight load', async (t) => {
  const app = bindPlatform(t, {
    storage: { roomCode: 'ROOM01' },
    room: { roomCode: 'ROOM01', status: 'waiting' }
  })
  const check = app.cloud.when('getMyRoom').defer()
  const periods = app.cloud.when({ name: 'dataOp', data: { action: 'list', collection: 'periods' } }).defer()
  const memories = app.cloud.when({ name: 'dataOp', data: { action: 'list', collection: 'memories' } }).defer()
  app.launch('/pages/bind/bind')
  await app.settle()

  assert.deepEqual(app.cloud.calls.map(call => call.name), ['getMyRoom', 'dataOp', 'dataOp'])
  assert.deepEqual(app.cloud.calls.filter(call => call.name === 'dataOp').map(call => call.data.collection), ['periods', 'memories'])
  check.resolve({ code: 0, room: { roomCode: 'ROOM01', status: 'waiting' } })
  await app.settle()
  assert.equal(app.currentPage.route, 'pages/index/index')
  const home = app.currentPage
  assert.equal(home.data.loading, true)
  assert.equal(app.cloud.calls.filter(call => call.name === 'dataOp').length, 2, 'Home must join the launch load instead of starting another')

  periods.resolve({
    code: 0,
    data: [{ _id: 'launch-p', startDate: '2026-06-20', endDate: '2026-06-20', status: 'known-end' }],
    roomStatus: 'waiting'
  })
  memories.resolve({ code: 0, data: [], roomStatus: 'waiting' })
  await app.settle()
  assert.equal(home.data.days.find(day => day.date === '2026-06-20').isPeriod, true)
  assert.equal(home.data.loading, false)
  assert.equal(app.cloud.calls.filter(call => call.name === 'dataOp').length, 2)
})

test('Home uses a completed same-Room launch once, presents its pairing and refreshes on return', async t => {
  const app = bindPlatform(t, {
    storage: { roomCode: 'ROOM01', roomStatusSeen: { roomCode: 'ROOM01', status: 'waiting' } },
    periods: listed([
      { _id: 'launch-p', startDate: '2026-06-20', endDate: '2026-06-20', status: 'known-end' }
    ], 'paired'),
    memories: listed([], 'paired')
  })
  const check = app.cloud.when('getMyRoom').defer()
  const lists = () => listCalls(app).map(call => call.data.collection)
  const bind = app.launch('/pages/bind/bind')
  await app.settle()
  assert.deepEqual(lists(), ['periods', 'memories'])
  assert.equal(bind.data.revealed, false)
  assert.equal(homeJumps(app).length, 0)

  check.resolve({ code: 0, room: { roomCode: 'ROOM01', status: 'paired' } })
  await app.settle()
  const home = app.currentPage
  assert.equal(home.route, 'pages/index/index')
  assert.deepEqual(lists(), ['periods', 'memories'])
  assert.deepEqual(markedDates(app, home, 'isPeriod'), ['2026-06-20'])
  assert.equal(home.data.partnerWelcome, true)
  assert.equal(home.data.refreshing, false)

  app.hide()
  app.show()
  await app.settle()
  assert.deepEqual(lists(), ['periods', 'memories', 'periods', 'memories'])
  assert.equal(home.data.partnerWelcome, false)
})

test('Home still displays partner welcome when cached roomCode differs only in casing or surrounding spaces', async t => {
  const app = bindPlatform(t, {
    storage: {
      roomCode: ' room01 ',
      roomStatusSeen: { roomCode: 'ROOM01', status: 'waiting' }
    },
    periods: listed([], 'paired'),
    memories: listed([], 'paired')
  })
  const home = app.launch('/pages/index/index')
  await app.settle()
  assert.equal(app.rendered(home).partnerWelcome, true)
  assert.equal(app.storage.partnerWelcome, 'seen')
  assert.deepEqual(app.storage.roomStatusSeen, { roomCode: 'ROOM01', status: 'paired' })
})

test('launch can hand Home a same-Room read it joined before validation finished', async t => {
  for (const first of ['list', 'validation']) {
    await t.test(`${first} first`, async t => {
      const { app, finish } = await launchDuringWaitingRead(t, 'waiting')
      await finish(first)
      assert.equal(app.currentPage.route, 'pages/index/index')
      assert.equal(listCalls(app).length, 2)
      assert.equal(app.currentPage.data.partnerInvite, true)
    })
  }
})

test('a newer paired launch check retires the record tab invitation until a fresh list confirms pairing', async t => {
  await checkPairedLaunch(t, { direct: false })
})

async function checkPairedLaunch(t, options) {
  for (const first of ['list', 'validation', 'overlapping replies']) {
    await t.test(first, async t => {
      const { app, finish } = await launchDuringWaitingRead(t, 'paired', options)
      app.cloud.when('dataOp').reply(listed([], 'paired'))
      const fresh = app.cloud.when({ name: 'dataOp', data: { collection: 'periods' } }).defer()
      await finish(first)
      const home = app.currentPage
      assert.equal(home.route, 'pages/index/index')
      assert.equal(app.share(home).path, '/pages/bind/bind')
      assert.ok(!home.setDataCalls.some(frame => frame.partnerInvite), 'never reveal an obsolete invitation')
      assert.equal(app.rendered(home).roomPaired, false, 'validation alone cannot enable authors')
      assert.equal(listCalls(app).length, 4)
      fresh.resolve(listed([], 'paired'))
      await app.settle()
      assert.equal(app.rendered(home).roomPaired, true)
      assert.equal(app.rendered(home).partnerWelcome, true)
      assert.equal(app.share(home).path, '/pages/bind/bind')
      assert.equal(listCalls(app).length, 4)
    })
  }
}

test('legacy launch lists without status do not duplicate reads or let validation open an invitation', async t => {
  const app = bindPlatform(t, { storage: { roomCode: 'ROOM01' } })
  const check = app.cloud.when('getMyRoom').defer()
  app.launch('/pages/bind/bind')
  await app.settle()
  check.resolve({ code: 0, room: { roomCode: 'ROOM01', status: 'waiting' } })
  await app.settle()
  assert.equal(listCalls(app).length, 2)
  assert.equal(app.rendered(app.currentPage).partnerInvite, false)
  assert.equal(app.share(app.currentPage).path, '/pages/bind/bind')
})

test('a pending same-Room welcome survives legacy lists without status in either launch order', async t => {
  for (const first of ['list', 'validation']) {
    await t.test(first, async t => {
      const app = bindPlatform(t, {
        storage: { roomCode: 'ROOM01', roomStatusSeen: { roomCode: 'ROOM01', status: 'paired' }, partnerWelcome: 'pending' }
      })
      const check = app.cloud.when('getMyRoom').defer()
      const periods = app.cloud.when({ name: 'dataOp', data: { collection: 'periods' } }).defer()
      app.launch('/pages/bind/bind')
      await app.settle()
      const validate = () => check.resolve({ code: 0, room: { roomCode: 'ROOM01', status: 'paired' } })
      if (first === 'list') periods.resolve(listed([]))
      else validate()
      await app.settle()
      assert.equal(app.storage.partnerWelcome, 'pending')
      if (first === 'list') validate()
      else periods.resolve(listed([]))
      await app.settle()
      const home = app.currentPage
      assert.equal(home.route, 'pages/index/index')
      assert.equal(app.rendered(home).partnerWelcome, true)
      assert.equal(app.storage.partnerWelcome, 'seen')
      assert.equal(app.rendered(home).roomPaired, false)
      assert.equal(app.share(home).path, '/pages/bind/bind')
      assert.equal(listCalls(app).length, 2)
    })
  }
})

test('a waiting recheck after joining retires a pending welcome until a list confirms a new pairing', async t => {
  for (const retry of ['relaunch', 'show']) {
    await t.test(retry, async t => {
      const app = bindPlatform(t, { joinRoom: { code: 0, roomCode: 'ROOM09' }, failHome: true })
      const bind = app.launch('/pages/bind/bind?roomCode=ROOM09')
      await app.settle()
      await app.dispatch(bind, 'joinRoom')
      await app.settle()
      assert.equal(bind.data.homeJumpFailed, true)
      assert.equal(app.storage.partnerWelcome, 'pending')
      assert.equal(app.storage.roomStatusSeen.status, 'paired')
      app.failNavigation('switchTab', false)
      app.cloud.when('getMyRoom').reply({ code: 0, room: { roomCode: 'ROOM09', status: 'waiting' } })
      if (retry === 'relaunch') app.launch('/pages/bind/bind')
      else {
        app.hide()
        app.show()
      }
      await app.settle()
      const home = app.currentPage
      assert.equal(home.route, 'pages/index/index')
      assert.equal(app.rendered(home).partnerWelcome, false)
      assert.equal(app.rendered(home).partnerInvite, false)
      assert.equal(app.share(home).path, '/pages/bind/bind')
      assert.equal(listCalls(app).length, 2)
      assert.equal(app.storage.roomStatusSeen.status, 'waiting')
      assert.notEqual(app.storage.partnerWelcome, 'seen')
      app.cloud.when('dataOp').reply(listed([], 'paired'))
      app.hide()
      app.show()
      await app.settle()
      assert.equal(app.rendered(home).partnerWelcome, true)
      assert.equal(app.storage.partnerWelcome, 'seen')
      assert.equal(listCalls(app).length, 4)
    })
  }
})

test('a paired validation blocks sharing conflicting waiting lists on a direct cached launch', async t => {
  await checkPairedLaunch(t, { direct: true })
})

test('one stale waiting list and one failed list get a single safe pairing refresh in either order', async t => {
  for (const first of ['list', 'validation']) {
    await t.test(`${first} first`, async t => {
      const { app, finish } = await launchDuringWaitingRead(t, 'paired', { partial: true })
      app.cloud.when('dataOp').reply(listed([], 'paired'))
      await finish(first)
      const home = app.currentPage
      assert.equal(app.share(home).path, '/pages/bind/bind')
      assert.ok(!home.setDataCalls.some(frame => frame.partnerInvite))
      assert.equal(listCalls(app).length, 4)
      assert.equal(app.rendered(home).roomPaired, true)
      assert.equal(app.rendered(home).partnerWelcome, true)
    })
  }
})

test('a failed jump keeps conflicting launch codes out of Bind and the first Home frame', async t => {
  for (const status of ['waiting', 'paired']) {
    await t.test(status, async t => {
      const old = status === 'paired' ? 'waiting' : 'paired'
      const app = bindPlatform(t, {
        storage: { roomCode: 'ROOM01' }, periods: listed([], old), memories: listed([], old), failHome: true
      })
      const check = app.cloud.when('getMyRoom').defer()
      const bind = app.launch('/pages/bind/bind')
      await app.settle()
      check.resolve({ code: 0, room: { roomCode: 'ROOM01', status } })
      await app.settle()
      assert.equal(bind.data.homeJumpFailed, true)
      assert.equal(app.share(bind).path, '/pages/bind/bind')
      app.failNavigation('switchTab', false)
      app.cloud.when('dataOp').reply(listed([], 'paired'))
      const fresh = app.cloud.when({ name: 'dataOp', data: { collection: 'periods' } }).defer()
      await app.dispatch(bind, 'goHome')
      await app.settle()
      const home = app.currentPage
      assert.equal(app.share(home).path, '/pages/bind/bind')
      assert.ok(!home.setDataCalls.some(frame => frame.partnerInvite))
      assert.equal(listCalls(app).length, 4)
      fresh.resolve(listed([], 'paired'))
      await app.settle()
      assert.equal(app.rendered(home).roomPaired, true)
      assert.equal(app.share(home).path, '/pages/bind/bind')
    })
  }
})

test('a paired recheck after a failed jump retires waiting before Home can share, even offline', async t => {
  for (const timing of ['completed', 'in flight']) {
    await t.test(timing, async t => {
      const app = bindPlatform(t, {
        storage: { roomCode: 'ROOM01' }, room: { roomCode: 'ROOM01', status: 'waiting' },
        periods: listed([], 'waiting'), memories: listed([], 'waiting'), failHome: true
      })
      const old = timing === 'in flight' && app.cloud.when({ name: 'dataOp', data: { collection: 'periods' } }).defer()
      const bind = app.launch('/pages/bind/bind')
      await app.settle()
      assert.equal(bind.data.homeJumpFailed, true)
      app.failNavigation('switchTab', false)
      app.cloud.when('getMyRoom').reply({ code: 0, room: { roomCode: 'ROOM01', status: 'paired' } })
      app.cloud.when('dataOp').reject(new Error('network down'))
      app.hide()
      app.show()
      await app.settle()
      const home = app.currentPage
      assert.equal(home.route, 'pages/index/index')
      if (old) {
        assert.equal(listCalls(app).length, 2)
        old.resolve(listed([], 'waiting'))
        await app.settle()
      }
      assert.equal(app.share(home).path, '/pages/bind/bind')
      assert.ok(!home.setDataCalls.some(frame => frame.partnerInvite))
      assert.equal(app.rendered(home).refreshRetryVisible, true)
      assert.equal(listCalls(app).length, 4)
    })
  }
})

test('manual Home entry after a failed jump only refreshes a conflicting in-flight launch', async t => {
  for (const status of ['paired', 'waiting']) {
    await t.test(status, async t => {
      const { app, validation, list } = await launchDuringWaitingRead(t, status)
      app.failNavigation('switchTab')
      validation()
      await app.settle()
      assert.equal(app.currentPage.data.homeJumpFailed, true)
      app.failNavigation('switchTab', false)
      app.cloud.when('dataOp').reply(listed([], status))
      await app.dispatch(app.currentPage, 'goHome')
      await app.settle()
      const home = app.currentPage
      assert.equal(home.route, 'pages/index/index')
      assert.equal(listCalls(app).length, 2)
      assert.equal(app.share(home).path, '/pages/bind/bind')
      list()
      await app.settle()
      assert.equal(listCalls(app).length, status === 'paired' ? 4 : 2)
      assert.equal(app.rendered(home).roomStatus, status)
      assert.equal(app.rendered(home).partnerWelcome, status === 'paired')
      assert.equal(app.rendered(home).partnerInvite, status === 'waiting')
      if (status === 'paired') {
        assert.ok(!home.setDataCalls.some(frame => frame.partnerInvite))
        assert.equal(app.share(home).path, '/pages/bind/bind')
      }
    })
  }
})

test('conflicting borrowed lists retire invitations and authors through a failed refresh and the next offline show', async t => {
  for (const status of ['waiting', 'paired']) {
    for (const settings of [false, true]) {
      await t.test(`${status}, ${settings ? 'Settings' : 'Launch'} confirmed`, async t => {
        await checkContradictoryLists(t, status, settings)
      })
    }
  }
})

async function checkContradictoryLists(t, status, settings) {
  const app = bindPlatform(t, {
    storage: { roomCode: 'ROOM01' }, periods: listed([], status), memories: listed([], status)
  })
  app.launch('/pages/period/period')
  await app.settle()
  const late = app.cloud.when({ name: 'dataOp', data: { collection: 'periods' } }).defer()
  app.hide()
  app.show()
  await app.settle()
  const check = app.cloud.when('getMyRoom').defer()
  app.launch('/pages/bind/bind')
  await app.settle()
  const current = { code: 0, room: { roomCode: 'ROOM01', status } }
  if (settings) {
    app.cloud.when('getMyRoom').reply(current)
    app.wx.switchTab({ url: '/pages/settings/settings' })
    await app.settle()
    assert.equal(app.currentPage.data.roomStatus, status)
  }
  check.resolve(current)
  await app.settle()
  const home = app.currentPage
  assert.equal(home.route, 'pages/index/index')
  assert.equal(listCalls(app).length, 4)
  assert.equal(app.rendered(home).partnerInvite, status === 'waiting')
  assert.equal(app.rendered(home).roomPaired, status === 'paired')
  app.cloud.when('dataOp').reject(new Error('network down'))
  late.resolve(listed([], status === 'waiting' ? 'paired' : 'waiting'))
  await app.settle()
  const assertPrivate = () => {
    assert.equal(app.share(home).path, '/pages/bind/bind')
    assert.equal(app.rendered(home).roomStatus, '')
    assert.equal(app.rendered(home).partnerInvite, false)
    assert.equal(app.rendered(home).roomPaired, false)
  }
  assertPrivate()
  assert.equal(listCalls(app).length, 6)
  app.hide()
  app.show()
  await app.settle()
  assertPrivate()
  assert.equal(listCalls(app).length, 8)
}

async function launchDuringWaitingRead(t, status, { direct = false, partial = false } = {}) {
  const app = bindPlatform(t, {
    storage: { roomCode: 'ROOM01', roomStatusSeen: { roomCode: 'ROOM01', status: 'waiting' } },
    memories: partial ? new Error('network down') : listed([], 'waiting')
  })
  const old = app.cloud.when({ name: 'dataOp', data: { collection: 'periods' } }).defer()
  if (!direct) {
    app.launch('/pages/period/period')
    await app.settle()
  }
  const check = app.cloud.when('getMyRoom').defer()
  app.launch('/pages/bind/bind')
  await app.settle()
  const validation = () => check.resolve({ code: 0, room: { roomCode: 'ROOM01', status } })
  const list = () => old.resolve(listed([], 'waiting'))
  async function finish(first) {
    const sequence = first === 'validation' ? [validation, list] : [list, validation]
    sequence[0]()
    if (first === 'overlapping replies') {
      for (let i = 0; i < 7; i++) await Promise.resolve()
    } else await app.settle()
    assert.equal(listCalls(app).length, 2)
    sequence[1]()
    await app.settle()
  }
  return { app, finish, validation, list }
}

test('a launch verified in a different Room reads that Room and ignores even a late old list', async t => {
  for (const timing of ['completed', 'in flight']) {
    await t.test(timing, async t => {
      const app = bindPlatform(t, { storage: { roomCode: 'ROOM01' } })
      const check = app.cloud.when('getMyRoom').defer()
      const old = app.cloud.when({ name: 'dataOp', data: { collection: 'periods', roomCode: 'ROOM01' } }).defer()
      const reply = () => old.resolve(listed([
        { _id: 'old', startDate: '2026-06-20', endDate: '2026-06-20', status: 'known-end' }
      ], 'paired'))
      app.launch('/pages/bind/bind')
      await app.settle()
      if (timing === 'completed') reply()
      await app.settle()
      check.resolve({ code: 0, room: { roomCode: 'ROOM02', status: 'waiting' } })
      await app.settle()
      const home = app.currentPage
      assert.equal(home.route, 'pages/index/index')
      assert.deepEqual(listCalls(app).map(call => call.data.roomCode),
        ['ROOM01', 'ROOM01', 'ROOM02', 'ROOM02'])
      if (timing === 'in flight') reply()
      await app.settle()
      assert.deepEqual(markedDates(app, home, 'isPeriod'), [])
      assert.ok(!home.setDataCalls.some(frame => frame.days?.some(day => day.isPeriod)), 'no old Room frame')
    })
  }
})

test('Home retries an incomplete launch even when the cached Room is confirmed', async t => {
  for (const failure of ['partial', 'both']) {
    await t.test(failure, async t => {
      const app = bindPlatform(t, {
        storage: { roomCode: 'ROOM01' },
        periods: new Error('network down'),
        memories: failure === 'both' ? new Error('network down') : listed([])
      })
      const check = app.cloud.when('getMyRoom').defer()
      app.launch('/pages/bind/bind')
      await app.settle()
      assert.equal(listCalls(app).length, 2)
      app.cloud.when('dataOp').reply(listed([], 'waiting'))
      check.resolve({ code: 0, room: { roomCode: 'ROOM01', status: 'waiting' } })
      await app.settle()
      assert.equal(listCalls(app).length, 4)
      assert.equal(app.currentPage.data.hasLoadedHomeData, true)
      assert.equal(app.currentPage.data.partnerInvite, true)
    })
  }
})

test('a newer Settings pairing cannot be undone by a completed waiting launch', async t => {
  const app = bindPlatform(t, {
    storage: { roomCode: 'ROOM01' }, periods: listed([], 'waiting'), memories: listed([], 'waiting')
  })
  const check = app.cloud.when('getMyRoom').defer()
  app.launch('/pages/bind/bind')
  await app.settle()
  const paired = { code: 0, room: { roomCode: 'ROOM01', status: 'paired' } }
  app.cloud.when('getMyRoom').reply(paired)
  app.wx.switchTab({ url: '/pages/settings/settings' })
  await app.settle()
  app.cloud.when('dataOp').reply(listed([], 'paired'))
  check.resolve(paired)
  await app.settle()
  assert.equal(app.currentPage.route, 'pages/index/index')
  assert.equal(app.currentPage.data.partnerInvite, false)
  assert.equal(app.share(app.currentPage).path, '/pages/bind/bind')
})

test('Home refreshes a launch list superseded by Settings before showing the first invitation or welcome', async t => {
  for (const [status, first] of [
    ['paired', 'list'], ['waiting', 'list'], ['paired', 'validation'], ['waiting', 'validation'],
    ['paired', 'overlapping replies'], ['waiting', 'overlapping replies']
  ]) {
    await t.test(`${status}, ${first} first`, async t => {
      const app = bindPlatform(t, {
        storage: { roomCode: 'ROOM01', roomStatusSeen: { roomCode: 'ROOM01', status: 'waiting' } },
        memories: listed([], 'waiting')
      })
      const check = app.cloud.when('getMyRoom').defer()
      const old = app.cloud.when({ name: 'dataOp', data: { collection: 'periods' } }).defer()
      app.launch('/pages/bind/bind')
      await app.settle()
      const current = { code: 0, room: { roomCode: 'ROOM01', status } }
      app.cloud.when('getMyRoom').reply(current)
      app.wx.switchTab({ url: '/pages/settings/settings' })
      await app.settle()
      assert.equal(app.rendered(app.currentPage).roomStatus, status)
      if (status === 'paired') assert.equal(app.storage.partnerWelcome, 'pending')
      app.cloud.when('dataOp').reply(listed([], status))
      if (first === 'validation') check.resolve({ code: 0, room: { roomCode: 'ROOM01', status: 'waiting' } })
      else old.resolve(listed([], 'waiting'))
      if (first === 'overlapping replies') {
        for (let i = 0; i < 7; i++) await Promise.resolve()
      } else await app.settle()
      assert.equal(listCalls(app).length, 2, 'a fresh read cannot overtake the first one')
      if (status === 'paired') assert.equal(app.storage.partnerWelcome, 'pending', 'an older check cannot revoke the Settings welcome')
      if (first === 'validation') old.resolve(listed([], 'waiting'))
      else check.resolve(current)
      await app.settle()
      const home = app.rendered(app.currentPage)
      assert.equal(app.currentPage.route, 'pages/index/index')
      assert.equal(home.roomStatus, status)
      assert.equal(home.roomPaired, status === 'paired')
      assert.equal(home.partnerInvite, status === 'waiting')
      assert.equal(home.partnerWelcome, status === 'paired')
      assert.deepEqual(listCalls(app).map(call => call.data.collection), ['periods', 'memories', 'periods', 'memories'])
    })
  }
})

test('a failed pairing refresh keeps the same-Room launch records and the retry action', async t => {
  const app = bindPlatform(t, { storage: { roomCode: 'ROOM01' }, memories: listed([], 'waiting') })
  const check = app.cloud.when('getMyRoom').defer()
  const old = app.cloud.when({ name: 'dataOp', data: { collection: 'periods' } }).defer()
  app.launch('/pages/bind/bind')
  await app.settle()
  const current = { code: 0, room: { roomCode: 'ROOM01', status: 'paired' } }
  app.cloud.when('getMyRoom').reply(current)
  app.wx.switchTab({ url: '/pages/settings/settings' })
  await app.settle()
  app.cloud.when('dataOp').reject(new Error('network down'))
  check.resolve(current)
  await app.settle()
  old.resolve(listed([{ _id: 'kept', startDate: '2026-06-20', endDate: '2026-06-20', status: 'known-end' }], 'waiting'))
  await app.settle()
  assert.equal(listCalls(app).length, 4)
  assert.deepEqual(markedDates(app, app.currentPage, 'isPeriod'), ['2026-06-20'])
  assert.equal(app.rendered(app.currentPage).refreshRetryVisible, true)
  assert.equal(app.rendered(app.currentPage).partnerInvite, false)
})

test('a confirmed edit after the launch lists landed needs a fresh read on first Home show', async t => {
  const app = bindPlatform(t, { storage: { roomCode: 'ROOM01' } })
  const check = app.cloud.when('getMyRoom').defer()
  app.launch('/pages/bind/bind')
  await app.settle()
  const added = { _id: 'late-save', date: '2026-06-15', note: 'saved' }
  require('../utils/roomRecordsSync').applyRecordChange({ collection: 'memories', mode: 'add', record: added })
  const fresh = app.cloud.when({ name: 'dataOp', data: { collection: 'memories' } }).defer()
  check.resolve({ code: 0, room: { roomCode: 'ROOM01', status: 'waiting' } })
  await app.settle()
  const home = app.currentPage
  assert.deepEqual(markedDates(app, home, 'isMemory'), ['2026-06-15'])
  assert.equal(listCalls(app).length, 4)
  fresh.resolve(listed([added, { _id: 'another', date: '2026-06-16', note: 'new' }]))
  await app.settle()
  assert.deepEqual(markedDates(app, home, 'isMemory'), ['2026-06-15', '2026-06-16'])
})

test('a failed automatic Home jump leaves the manual entry free to refresh after preload settles', async t => {
  const app = bindPlatform(t, { storage: { roomCode: 'ROOM01' }, failHome: true })
  const check = app.cloud.when('getMyRoom').defer()
  const bind = app.launch('/pages/bind/bind')
  await app.settle()
  check.resolve({ code: 0, room: { roomCode: 'ROOM01', status: 'waiting' } })
  await app.settle()
  assert.equal(bind.data.homeJumpFailed, true)
  assert.equal(listCalls(app).length, 2)
  app.failNavigation('switchTab', false)
  app.cloud.when({ name: 'dataOp', data: { collection: 'memories' } }).reply(listed([
    { _id: 'since-failure', date: '2026-06-12', note: 'new' }
  ]))
  await app.dispatch(bind, 'goHome')
  await app.settle()
  assert.equal(listCalls(app).length, 4)
  assert.deepEqual(markedDates(app, app.currentPage, 'isMemory'), ['2026-06-12'])
})

test('invalid cached-room checks discard the launch load and keep the existing failure paths', async (t) => {
  for (const [label, failure] of [['no-room', false], ['retryable-failure', true]]) {
    await t.test(label, async (t) => {
      const app = bindPlatform(t, {
        storage: { roomCode: 'ROOM01' },
        room: { roomCode: 'ROOM01', status: 'waiting' }
      })
      const check = app.cloud.when('getMyRoom').defer()
      const periods = app.cloud.when({ name: 'dataOp', data: { action: 'list', collection: 'periods' } }).defer()
      const memories = app.cloud.when({ name: 'dataOp', data: { action: 'list', collection: 'memories' } }).defer()
      const bind = app.launch('/pages/bind/bind')
      await app.settle()
      if (failure) check.reject(new Error('network down'))
      else check.resolve({ code: 0, room: null })
      await app.settle()

      assert.equal(bind.data.bound, false)
      assert.equal(bind.data.revealed, true)
      assert.equal(bind.data.verifying, false)
      assert.equal(bind.data.checkFailed, failure)
      assert.equal(bind.data.errorMsg, failure ? '网络不太稳定，请重试' : '')
      assert.equal(app.storage.roomCode, failure ? 'ROOM01' : undefined)

      periods.resolve({
        code: 0,
        data: [{ _id: 'stale-launch-p', startDate: '2026-06-20', endDate: '2026-06-20', status: 'known-end' }],
        roomStatus: 'paired'
      })
      memories.resolve({ code: 0, data: [], roomStatus: 'paired' })
      await app.settle()

      app.cloud.when('getMyRoom').reply({ code: 0, room: { roomCode: 'ROOM01', status: 'waiting' } })
      const laterPeriods = app.cloud.when({ name: 'dataOp', data: { action: 'list', collection: 'periods' } }).defer()
      const laterMemories = app.cloud.when({ name: 'dataOp', data: { action: 'list', collection: 'memories' } }).defer()
      app.hide()
      app.show()
      await app.settle()
      assert.equal(app.currentPage.route, 'pages/index/index')
      const home = app.currentPage
      assert.equal(app.cloud.calls.filter(call => call.name === 'dataOp').length, 4, 'a later valid entry must read afresh')
      assert.equal(home.data.loading, true)
      assert.equal(home.data.refreshing, false)
      assert.equal(home.data.days.find(day => day.date === '2026-06-20').isPeriod, false, 'the invalidated launch result must not render')

      laterPeriods.resolve({ code: 0, data: [], roomStatus: 'waiting' })
      laterMemories.resolve({ code: 0, data: [], roomStatus: 'waiting' })
      await app.settle()
      assert.equal(home.data.days.find(day => day.date === '2026-06-20').isPeriod, false)
    })
  }
})

test('already-bound launch ignores the invite, enters home silently and never shows the enter fallback', async (t) => {
  const app = bindPlatform(t, { room: { roomCode: 'ROOM01', status: 'waiting' } })
  const page = app.launch('/pages/bind/bind?roomCode=ROOM05')
  await app.settle()
  assert.equal(page.data.bound, true)
  assert.equal(page.data.roomCode, 'ROOM01')
  assert.equal(page.data.tab, '')
  assert.equal(page.data.joinCode, '')
  assert.equal(page.data.errorMsg, '')
  assert.equal(page.data.justCreated, false)
  assert.equal(page.data.homeJumpFailed, false)
  assert.equal(page.data.revealed, false)
  assert.equal(page.data.verifying, false)
  assert.deepEqual(boundCardActions(page.data), [])
  assert.equal(app.cloud.calls.some(call => call.name === 'joinRoom'), false)
  assert.equal(homeJumps(app).length, 1)
  assert.equal(app.currentPage.route, 'pages/index/index')
  assert.deepEqual(app.wx.toasts, [])
})

test('bind page enters the real homepage directly after a successful join without a toast', async (t) => {
  const app = bindPlatform(t, { joinRoom: { code: 0, roomCode: 'ROOM09' } })
  const page = app.launch('/pages/bind/bind?roomCode=ROOM09')
  await app.settle()
  app.cloud.when('getMyRoom').reply({ code: 0, room: { roomCode: 'ROOM09', status: 'paired' } })
  await app.dispatch(page, 'joinRoom')
  await app.settle()
  assert.deepEqual(app.wx.toasts, [])
  assert.equal(homeJumps(app).length, 1)
  assert.equal(page.data.bound, true)
  assert.equal(page.data.roomCode, 'ROOM09')
  assert.equal(app.currentPage.route, 'pages/index/index')
  assert.equal(app.currentPage.data.partnerWelcome, true)
})

test('failed home navigation reveals the bound card and keeps enter-app as its main recovery', async (t) => {
  const app = bindPlatform(t, { room: { roomCode: 'ROOM01' }, failHome: true })
  const page = app.launch('/pages/bind/bind')
  await app.settle()
  assert.equal(page.data.bound, true)
  assert.equal(page.data.roomCode, 'ROOM01')
  assert.equal(page.data.errorMsg, '')
  assert.equal(page.data.revealed, true)
  assert.equal(page.data.verifying, false)
  assert.equal(page.data.justCreated, false)
  assert.equal(page.data.homeJumpFailed, true)
  assert.deepEqual(boundCardActions(page.data), [{ tier: 'primary', label: '进入应用', action: 'goHome' }])
  await app.dispatch(page, 'goHome')
  assert.equal(homeJumps(app).length, 2)
  assert.equal(page.data.homeJumpFailed, true)
  app.failNavigation('switchTab', false)
  app.hide()
  app.show()
  await app.settle()
  assert.equal(page.data.homeJumpFailed, false)
  assert.equal(page.data.justCreated, false)
  assert.equal(homeJumps(app).length, 3)
  assert.equal(app.currentPage.route, 'pages/index/index')
})

test('verification failure stays on the bind page with filtered copy and a working retry', async (t) => {
  const app = bindPlatform(t)
  app.cloud.when('getMyRoom').reject(new Error('network down'))
  const page = app.launch('/pages/bind/bind')
  await app.settle()
  assert.equal(page.data.bound, false)
  assert.equal(page.data.needUnbind, false)
  assert.equal(page.data.errorMsg, '网络不太稳定，请重试')
  assert.equal(page.data.checkFailed, true)
  assert.equal(page.data.revealed, true)
  assert.equal(page.data.verifying, false)
  await app.dispatch(page, 'retryCheck')
  assert.equal(app.cloud.calls.filter(call => call.name === 'getMyRoom').length, 2)
  assert.equal(page.data.errorMsg, '网络不太稳定，请重试')
  assert.equal(page.data.needUnbind, false)
  assert.equal(homeJumps(app).length, 0)
  const wxml = readPageFile('pages/bind/bind.wxml')
  assert.match(wxml, /wx:if="\{\{checkFailed\}\}"[^>]*bindtap="retryCheck"/)
  assert.match(wxml, /bindtap="retryCheck"[^>]*aria-role="button"[^>]*aria-label="重试"/)
})

test('retrying validation twice keeps one check, preserves the corrected invite and enters Home once', async t => {
  const app = bindPlatform(t)
  app.cloud.when('getMyRoom').reject(new Error('network down'))
  const page = app.launch('/pages/bind/bind?roomCode=ROOM05')
  await app.settle()
  await app.dispatch(page, 'onCodeInput', { detail: { value: ' fix 123 ' } })
  const check = app.cloud.when('getMyRoom').defer()
  app.dispatch(page, 'retryCheck')
  app.dispatch(page, 'retryCheck')
  await app.settle()
  assert.equal(app.cloud.calls.filter(call => call.name === 'getMyRoom').length, 2, 'initial failure and one retry')
  assert.equal(page.data.joinCode, 'FIX123')
  const retry = wxmlOpeningTags(readPageFile('pages/bind/bind.wxml')).find(tag => tag.attrs.bindtap === 'retryCheck')
  assert.equal(renderWxmlAttribute(retry.attrs['aria-disabled'], page.data), 'true')
  await app.dispatch(page, 'joinRoom')
  assert.ok(!app.cloud.calls.some(call => call.name === 'joinRoom'))
  check.resolve({ code: 0, room: { roomCode: 'ROOM01', status: 'paired' } })
  await app.settle()
  assert.equal(homeJumps(app).length, 1)
  assert.equal(app.currentPage.route, 'pages/index/index')
})

test('first room check shows the opening hint only after 800ms and clears it when validation completes', async (t) => {
  for (const [label, delay] of [['fast', 400], ['slow', 800]]) {
    await t.test(label, async (t) => {
      const app = bindPlatform(t, {
        storage: { roomCode: 'ROOM01' },
        room: { roomCode: 'ROOM01', status: 'waiting' }
      })
      const check = app.cloud.when('getMyRoom').defer()
      const bind = app.launch('/pages/bind/bind')
      await app.settle()
      assert.equal(bind.data.openingCalendarHint, false)

      if (delay === 800) {
        await app.advance(799)
        assert.equal(bind.data.openingCalendarHint, false)
        await app.advance(1)
        assert.equal(bind.data.openingCalendarHint, true)
      } else {
        await app.advance(delay)
        assert.equal(bind.data.openingCalendarHint, false)
      }

      check.resolve({ code: 0, room: { roomCode: 'ROOM01', status: 'waiting' } })
      await app.settle()
      assert.equal(app.currentPage.route, 'pages/index/index')
      assert.equal(bind.data.openingCalendarHint, false)
      await app.advance(800)
      assert.equal(bind.data.openingCalendarHint, false, 'a completed fast check must not show a stale hint')

      const wxml = readPageFile('pages/bind/bind.wxml')
      const heartAt = wxml.indexOf('class="hero-icon"')
      const hintAt = wxml.indexOf('wx:if="{{openingCalendarHint}}"')
      assert.ok(heartAt !== -1 && hintAt > heartAt)
      assert.match(wxml.slice(hintAt), /class="hero-desc opening-calendar">正在打开日历…<\/text>/)
    })
  }
})

test('first room check keeps only the brand heart before the opening-hint delay', async (t) => {
  const app = bindPlatform(t)
  const check = app.cloud.when('getMyRoom').defer()
  const page = app.launch('/pages/bind/bind')
  await app.settle()
  assert.equal(page.data.verifying, true)
  assert.equal(page.data.revealed, false)
  const wxml = readPageFile('pages/bind/bind.wxml')
  const heartAt = wxml.indexOf('class="hero-icon"')
  const gateAt = wxml.indexOf('wx:if="{{revealed}}"')
  assert.ok(heartAt !== -1 && gateAt > heartAt)
  const gated = wxml.slice(gateAt)
  for (const marker of ['class="hero-title"', 'class="hero-desc"', 'wx:if="{{bound}}"', 'class="error-msg"', 'class="error-retry"', '我来建房间', '我有房间码']) assert.ok(gated.includes(marker))
  assert.doesNotMatch(wxml.slice(0, gateAt), /hero-title|我来建房间|我有房间码|已绑定房间|error-msg|error-retry/)
  assert.equal(findRule(readPageFile('pages/bind/bind.wxss'), '.hero-icon').animation, 'heroIn 0.6s var(--ease-out) both')
  check.resolve({ code: 0, room: null })
  await app.settle()
  assert.equal(page.data.verifying, false)
  assert.equal(page.data.revealed, true)
  assert.equal(page.data.bound, false)
  assert.equal(page.data.checkFailed, false)
})

test('later checks and retries keep revealed content while cloud responses are delayed', async (t) => {
  for (const retry of [false, true]) {
    await t.test(retry ? 'retry' : 'show', async (t) => {
      const app = bindPlatform(t)
      if (retry) app.cloud.when('getMyRoom').reject(new Error('network down'))
      const page = app.launch('/pages/bind/bind')
      await app.settle()
      const check = app.cloud.when('getMyRoom').defer()
      if (retry) app.dispatch(page, 'retryCheck')
      else { app.hide(); app.show() }
      await app.settle()
      assert.equal(page.data.verifying, false)
      assert.equal(page.data.revealed, true)
      assert.equal(page.data.bound, false)
      if (retry) {
        assert.equal(page.data.errorMsg, '网络不太稳定，请重试')
        assert.equal(page.data.checkFailed, true)
      }
      check.resolve({ code: 0, room: retry ? null : { roomCode: 'ROOM01' } })
      // Further homepage lookups after the delayed bound result use this response.
      if (!retry) app.cloud.when('getMyRoom').reply({ code: 0, room: { roomCode: 'ROOM01' } })
      await app.settle()
      assert.equal(page.data.verifying, false)
      assert.equal(page.data.revealed, true)
      assert.equal(page.data.checkFailed, false)
      assert.equal(page.data.errorMsg, '')
      assert.equal(page.data.bound, !retry)
      assert.equal(homeJumps(app).length, retry ? 0 : 1)
    })
  }
})

test('bind page reveals the card and its title with the shared enter motion', () => {
  const css = readPageFile('pages/bind/bind.wxss')
  const frames = /@keyframes bindReveal\s*\{([\s\S]*?)\n\}/.exec(css)
  assert.ok(frames)
  assert.match(frames[1], /from\s*\{[^}]*opacity:\s*0/)
  assert.match(frames[1], /from\s*\{[^}]*transform:\s*translateY\(16rpx\)/)
  assert.match(frames[1], /to\s*\{[^}]*opacity:\s*1/)
  assert.match(frames[1], /to\s*\{[^}]*transform:\s*translateY\(0\)/)
  const reveal = findRule(css, '.bind-reveal')
  assert.equal(reveal.animation, 'bindReveal var(--duration-enter) var(--ease-out) both')
  assert.equal(reveal.opacity, undefined)
  assert.equal(reveal.transform, undefined)
  assert.doesNotMatch(css, /--duration-enter\s*:/)
  const reduced = css.slice(css.lastIndexOf('@media (prefers-reduced-motion: reduce)'))
  assert.match(reduced, /\.bind-reveal[^{]*\{[^}]*animation:\s*none/)
  const wxml = readPageFile('pages/bind/bind.wxml')
  assert.match(wxml, /wx:if="\{\{revealed\}\}" class="bind-reveal"[\s\S]*wx:if="\{\{bound\}\}"[\s\S]*class="error-msg"[\s\S]*class="error-retry"/)
  assert.match(wxml, /<view wx:if="\{\{revealed\}\}" class="bind-reveal">\s*<text class="hero-title">[^<]*<\/text>\s*<text class="hero-desc">[^<]*<\/text>\s*<\/view>/)
})

test('created room ripples the secondary heart and outer ring once, failed creation does not bloom, and rechecking clears the mark', async (t) => {
  const app = bindPlatform(t, { failHome: true, createRoom: { code: -1, msg: '创建失败' } })
  const page = app.launch('/pages/bind/bind')
  await app.settle()
  const boundCard = attrs => attrs['wx:if'] === '{{bound}}'
  assert.deepEqual(renderedClasses('hero', page.data), ['hero'])
  await app.dispatch(page, 'createRoom')
  assert.equal(page.data.errorMsg, '创建失败')
  assert.deepEqual(renderedClasses('hero', page.data), ['hero'])
  app.cloud.when('createRoom').reply({ code: 0, room: { roomCode: 'ROOM05', status: 'waiting' } })
  await app.dispatch(page, 'createRoom')
  assert.deepEqual(renderedClasses('hero', page.data), ['hero', 'hero-bloom'])
  assert.deepEqual(renderedClasses('premium-card', page.data, boundCard), ['premium-card', 'glass-surface', 'bound-reveal'])
  assert.deepEqual(boundCardActions(page.data), [{ tier: 'primary', label: '发给 TA', action: 'share' }, { tier: 'secondary', label: '进入应用', action: 'goHome' }])
  app.cloud.when('getMyRoom').reply({ code: 0, room: { roomCode: 'ROOM05' } })
  app.hide()
  app.show()
  await app.settle()
  assert.equal(page.data.bound, true)
  assert.deepEqual(renderedClasses('hero', page.data), ['hero'])
  assert.deepEqual(renderedClasses('premium-card', page.data, boundCard), ['premium-card', 'glass-surface'])
  const css = readPageFile('pages/bind/bind.wxss')
  const brandCss = readPageFile('pages/shared/brand-hearts.wxss')
  const frames = /@keyframes heroBloom\s*\{([\s\S]*?)\n\}/.exec(brandCss)
  assert.ok(frames)
  assert.match(frames[1], /from\s*\{\s*opacity:\s*0\.\d+;\s*transform:\s*scale\(1\);\s*\}/)
  assert.match(frames[1], /to\s*\{\s*opacity:\s*0;\s*transform:\s*scale\(1\.\d+\);\s*\}/)
  const echo = findRule(brandCss, '.hero.hero-bloom .brand-heart-secondary-echo')
  assert.equal(echo.animation, 'heroBloom var(--duration-emphasis) var(--ease-out) both')
  assert.equal(echo.opacity, '0')
  assert.equal(echo['pointer-events'], 'none')
  const ring = findRule(brandCss, '.hero.hero-bloom .brand-heart-ring-echo')
  assert.equal(ring.animation, 'heroBloom var(--duration-emphasis) var(--ease-out) both')
  assert.equal(ring.opacity, '0')
  assert.equal(ring['pointer-events'], 'none')
  const card = findRule(css, '.premium-card.bound-reveal')
  assert.equal(card.animation, 'bindReveal var(--duration-enter) var(--ease-out) both')
  assert.equal(card.opacity, undefined)
  assert.equal(card.transform, undefined)
  for (const selector of ['.brand-heart-secondary-echo', '.brand-heart-ring-echo']) {
    const resting = Object.assign({}, ...parseWxssRules(brandCss)
      .filter(rule => rule.selectors.includes(selector))
      .map(rule => rule.decls))
    assert.equal(resting.opacity, '0', `${selector} is transparent before and after the one-shot ripple`)
  }
  const reduced = brandCss.slice(brandCss.lastIndexOf('@media (prefers-reduced-motion: reduce)'))
  for (const selector of ['.hero.hero-bloom .brand-heart-secondary-echo', '.hero.hero-bloom .brand-heart-ring-echo']) {
    assert.equal(findRule(reduced, selector).animation, 'none')
  }
  const bindReduced = css.slice(css.lastIndexOf('@media (prefers-reduced-motion: reduce)'))
  assert.equal(findRule(bindReduced, '.premium-card.bound-reveal').animation, 'none')
})

test('bind shows archived and rejoin recovery lines after settings leave using only process memory', async (t) => {
  for (const [archivedCount, recoveryText] of [
    [1, '原来的房间已经存起来，点「我来建房间」就能恢复'],
    [0, '想回原来的房间，用房间码 ROOM01 加入']
  ]) {
    await t.test(archivedCount ? 'archived' : 'not archived', async (t) => {
      const app = bindPlatform(t, { storage: { roomCode: 'ROOM01' } })
      app.cloud.when('getMyRoom').replyOnce({ code: 0, room: { roomCode: 'ROOM01', status: 'waiting' } }).reply({ code: 0, room: null })
      app.cloud.when('leaveRoom').reply({ code: 0, archivedCount })
      const settings = app.launch('/pages/settings/settings')
      await app.settle()
      const writes = []
      const setStorageSync = app.wx.setStorageSync
      app.wx.setStorageSync = (key, value) => {
        writes.push(key)
        return setStorageSync(key, value)
      }
      const unbinding = app.dispatch(settings, 'unbind')
      await app.settle()
      await app.dispatch(settings, 'onConfirmationAction', { currentTarget: { dataset: { action: 'confirm' } } })
      await app.advance(200)
      await unbinding
      await app.settle()
      const page = app.currentPage
      assert.equal(page.route, 'pages/bind/bind')
      assert.equal(page.data.leaveRecoveryNotice, recoveryText)
      assert.equal(app.navigation.at(-1).url, '/pages/bind/bind')
      assert.equal(app.navigation.at(-1).url.includes('?'), false)
      assert.deepEqual(writes, [], 'neither the archive flag nor original Room code is stored')
      assert.deepEqual(app.wx.modals, [])
      assert.deepEqual(app.wx.toasts, [{ title: '已解除绑定', icon: 'none' }])
      const wxml = readPageFile('pages/bind/bind.wxml')
      const noticeTag = wxmlOpeningTags(wxml).find(tag => tag.classes.includes('leave-recovery-notice'))
      assert.ok(noticeTag, 'the recovery line is part of the Bind template')
      assert.equal(evaluateWxmlExpression(noticeTag.attrs['wx:if'].slice(2, -2), page.data), true)
      assert.ok(wxml.indexOf('leave-recovery-notice') < wxml.indexOf('wx:if="{{bound}}"'), 'the line sits above the binding card')
      app.hide()
      app.show()
      await app.settle()
      assert.equal(page.data.leaveRecoveryNotice, recoveryText)
      assert.equal(app.wx.toasts.length, 1)
      app.cloud.when('createRoom').reply({ code: 0, room: { roomCode: 'ROOM05', status: 'waiting' } })
      await app.dispatch(page, 'createRoom')
      assert.equal(page.data.leaveRecoveryNotice, '', 'rebinding consumes the explanation')
    })
  }
})

test('settings local reset preserves an active room and only shows unbound after fresh resolution finds no room', async (t) => {
  for (const stillBound of [true, false]) {
    await t.test(String(stillBound), async (t) => {
      const app = bindPlatform(t, { room: { roomCode: 'ROOM01' } })
      const page = app.launch('/pages/settings/settings')
      await app.settle()
      assert.equal(page.data.roomCodeDisplay, 'ROOM01')
      app.cloud.when('getMyRoom').reply({ code: 0, room: stillBound ? { roomCode: 'ROOM01' } : null })
      const resyncing = app.dispatch(page, 'clearData')
      await app.settle()
      assert.equal(page.data.confirmationTitle, '重新同步房间？')
      assert.equal(page.data.confirmationContent, '重新从云端读一次你所在的房间，不会删除任何记录')
      await app.dispatch(page, 'onConfirmationAction', { currentTarget: { dataset: { action: 'confirm' } } })
      await app.advance(200)
      await resyncing
      assert.equal(app.cloud.calls.filter(call => call.name === 'getMyRoom').length, 2)
      assert.equal(app.cloud.calls.some(call => call.name === 'leaveRoom'), false)
      assert.equal(page.data.roomCode, stillBound ? 'ROOM01' : '')
      assert.equal(page.data.roomCodeDisplay, stillBound ? 'ROOM01' : '未绑定')
      assert.deepEqual(app.wx.toasts, [{ title: '已重新同步' }])
    })
  }
})

function textNodeBodies(wxml) {
  const bodies = []
  const tags = /<\/?text\b[^>]*>/gi
  const stack = []
  let match
  while ((match = tags.exec(wxml))) {
    if (match[0].startsWith('</')) {
      const start = stack.pop()
      if (start === undefined) continue
      bodies.push(wxml.slice(start, match.index))
      continue
    }
    stack.push(match.index + match[0].length)
  }
  return bodies
}

function sliceBetween(text, startMarker, endMarker) {
  const start = text.indexOf(startMarker)
  assert.ok(start !== -1, `expected ${startMarker} in the page`)
  const end = text.indexOf(endMarker, start)
  assert.ok(end !== -1, `expected ${endMarker} after ${startMarker}`)
  return text.slice(start, end)
}

// issue #149：按页面数据求值已绑定卡按钮的 wx:if / wx:elif，按文档顺序列出实际渲染的操作和主次
function boundCardActions(data) {
  const boundCard = sliceBetween(readPageFile('pages/bind/bind.wxml'), 'wx:if="{{bound}}"', 'wx:else')
  const keys = Object.keys(data).filter(key => /^[A-Za-z_$][\w$]*$/.test(key))
  const evaluate = expr => Boolean(new Function(...keys, `return (${expr})`)(...keys.map(key => data[key])))
  const actions = []
  let chainShown = false
  for (const [, , attrs, label] of boundCard.matchAll(/<(button|view)\b([^>]*)>([^<]*)<\/\1>/g)) {
    const classes = ((/(?:^|\s)class="([^"]*)"/.exec(attrs) || [])[1] || '').split(/\s+/)
    if (!classes.includes('btn-premium') && !classes.includes('btn-ghost')) continue
    const branch = /\swx:(if|elif)="\{\{(.+?)\}\}"/.exec(attrs)
    let shown = true
    if (branch && branch[1] === 'if') shown = evaluate(branch[2])
    if (branch && branch[1] === 'elif') shown = !chainShown && evaluate(branch[2])
    chainShown = branch && branch[1] === 'elif' ? chainShown || shown : shown
    if (!shown) continue
    const handler = /\sbindtap="([^"]+)"/.exec(attrs) || /\sopen-type="([^"]+)"/.exec(attrs)
    actions.push({
      tier: classes.includes('btn-premium') ? 'primary' : 'secondary',
      label: label.trim(),
      action: handler ? handler[1] : ''
    })
  }
  return actions
}

function visibleJoinAction(data) {
  const wxml = readPageFile('pages/bind/bind.wxml')
  const joinPanel = sliceBetween(wxml, 'data-flow="join"', 'wx:if="{{needUnbind && unbinding}}"')
  const actions = wxmlOpeningTags(joinPanel).filter(tag => tag.classes.includes('btn-premium'))
  assert.equal(actions.length, 3, 'incomplete, loading and ready actions remain one conditional chain')
  let chainShown = false
  for (const action of actions) {
    const condition = action.attrs['wx:if'] || action.attrs['wx:elif']
    assert.ok(condition, 'every join action belongs to the conditional chain')
    const shown = !chainShown && Boolean(evaluateWxmlExpression(condition.slice(2, -2), data))
    chainShown = chainShown || shown
    if (shown) return action
  }
  assert.fail('expected one visible join action')
}

// issue #167：bind.wxml 里类名以 firstClass 开头（并且属性满足 where）的第一个开始标签，按页面数据渲染出的类名
function renderedClasses(firstClass, data, where = () => true) {
  const tag = wxmlOpeningTags(readPageFile('pages/bind/bind.wxml'))
    .find(candidate => candidate.classes[0] === firstClass && where(candidate.attrs))
  assert.ok(tag, `expected an element whose class starts with ${firstClass}`)
  return renderWxmlClasses(tag.attrs.class, data)
}

function findRule(css, selector) {
  // :active 与 hover-class 并列时仍是同一条规则，组里任一选择器都要能查到它。
  const rule = parseWxssRules(css).find((candidate) => candidate.selectors.includes(selector))
  assert.ok(rule, `expected rule ${selector}`)
  return rule.decls
}

test('bind page reports restored records only after both collections load successfully', async (t) => {
  for (const [label, periods, memories, notice] of [
    ['restored', { code: 0, data: [{ _id: 'p1' }, { _id: 'p2' }] }, { code: 0, data: [{ _id: 'm1' }] }, '已恢复原来的房间和 3 条记录'],
    ['empty', { code: 0, data: [] }, { code: 0, data: [] }, ''],
    ['incomplete', new Error('network down'), { code: 0, data: [{ _id: 'm1' }] }, '']
  ]) {
    await t.test(label, async (t) => {
      const app = bindPlatform(t, { createRoom: { code: 0, room: { roomCode: 'ROOM05', status: 'waiting' } }, periods, memories })
      const page = app.launch('/pages/bind/bind')
      await app.settle()
      await app.dispatch(page, 'createRoom')
      assert.equal(page.data.restoredNotice, notice)
      assert.equal(page.data.justCreated, true)
      assert.match(readPageFile('pages/bind/bind.wxml'), /\{\{restoredNotice\}\}/)
    })
  }
})

test('create and join each commit their result and loading false together exactly once', async (t) => {
  for (const action of ['createRoom', 'joinRoom']) {
    for (const outcome of ['success', 'failure']) {
      await t.test(`${action} ${outcome}`, async (t) => {
        const success = outcome === 'success'
        const app = bindPlatform(t, {
          [action]: success
            ? action === 'createRoom' ? { code: 0, room: { roomCode: 'ROOM05', status: 'waiting' } } : { code: 0, roomCode: 'ROOM05' }
            : { code: -1, msg: '这次没有完成，请重试' }
        })
        const page = app.launch(action === 'joinRoom' ? '/pages/bind/bind?roomCode=ROOM05' : '/pages/bind/bind')
        await app.settle()
        const start = page.setDataCalls.length
        await app.dispatch(page, action)
        const frames = page.setDataCalls.slice(start)
        assert.equal(frames.length, 2, 'one loading frame and one combined result frame')
        assert.equal(frames[0].loading, true)
        assert.equal(frames[1].loading, false)
        assert.equal(frames.filter(frame => frame.loading === false).length, 1)
        if (success) {
          assert.equal(frames[1].bound, true)
          assert.equal(frames[1].roomCode, 'ROOM05')
          if (action === 'createRoom') assert.equal(frames[1].justCreated, true)
        } else {
          assert.equal(frames[1].errorMsg, '这次没有完成，请重试')
          assert.equal(frames[1].needUnbind, false)
        }
        assert.deepEqual(app.platformCalls.vibrateShort, success && action === 'createRoom' ? [{ type: 'light' }] : undefined,
          'only successful room creation produces one light haptic')
      })
    }
  }
})

test('restored room notice reads periods and memories in parallel without delaying the create result', async (t) => {
  const app = bindPlatform(t, { createRoom: { code: 0, room: { roomCode: 'ROOM05', status: 'waiting' } } })
  const page = app.launch('/pages/bind/bind')
  await app.settle()
  const periods = app.cloud.when({ name: 'dataOp', data: { action: 'list', collection: 'periods' } }).defer()
  const memories = app.cloud.when({ name: 'dataOp', data: { action: 'list', collection: 'memories' } }).defer()
  const start = page.setDataCalls.length
  const creating = app.dispatch(page, 'createRoom')
  await app.settle()

  const listCalls = app.cloud.calls.filter(call => call.name === 'dataOp' && call.data.action === 'list')
  assert.deepEqual(listCalls.map(call => call.data.collection).sort(), ['memories', 'periods'])
  const resultFrames = page.setDataCalls.slice(start)
  assert.equal(resultFrames.length, 2)
  assert.equal(resultFrames[1].loading, false)
  assert.equal(resultFrames[1].bound, true)
  assert.equal(Object.hasOwn(resultFrames[1], 'restoredNotice'), false)
  assert.deepEqual(app.platformCalls.vibrateShort, [{ type: 'light' }], 'creation feedback does not wait for restored-record reads')

  periods.resolve({ code: 0, data: [{ _id: 'p1' }, { _id: 'p2' }] })
  await app.settle()
  assert.equal(page.setDataCalls.slice(start).length, 2)
  memories.resolve({ code: 0, data: [{ _id: 'm1' }] })
  await creating
  await app.settle()

  const frames = page.setDataCalls.slice(start)
  assert.equal(frames.length, 3)
  assert.equal(frames[1].loading, false)
  assert.deepEqual(frames[2], { restoredNotice: '已恢复原来的房间和 3 条记录' })
})

test('bind hero height shrinks for create, uses a 360rpx baseline for join, and never shifts when errors toggle', async (t) => {
  const wxml = readPageFile('pages/bind/bind.wxml')
  const tags = wxmlOpeningTags(wxml)
  const content = tags.find(tag => tag.classes.includes('content'))
  const checkFeedback = tags.find(tag => tag.classes.includes('check-feedback'))
  const errorTags = tags.filter(tag => tag.classes.includes('error-msg'))
  assert.ok(content && checkFeedback)
  assert.ok(errorTags.length >= 3, 'check feedback, create heading and join heading each own their alert slot')

  const heroHeight = data => {
    const style = renderWxmlAttribute(content.attrs.style, data)
    const match = /--hero-height:\s*([^;]+)/.exec(style)
    assert.ok(match, `expected --hero-height in rendered style: ${style}`)
    return match[1].trim()
  }
  const checkFeedbackVisible = data =>
    Boolean(evaluateWxmlExpression(checkFeedback.attrs['wx:if'].slice(2, -2), data))
  const visibleAlerts = data => {
    const active = []
    if (checkFeedbackVisible(data) && Boolean(evaluateWxmlExpression(errorTags[0].attrs['wx:if'].slice(2, -2), data))) {
      active.push('check')
    }
    for (const tag of errorTags.slice(1)) {
      if (Boolean(evaluateWxmlExpression(tag.attrs['wx:if'].slice(2, -2), data))) {
        assert.equal(tag.attrs['aria-role'], 'alert')
        active.push(tag.attrs['wx:if'])
      }
    }
    return active
  }

  const app = bindPlatform(t, {
    createRoom: { code: -1, msg: '创建失败' },
    joinRoom: { code: -1, msg: '房间不存在，请检查房间码' }
  })
  const page = app.launch('/pages/bind/bind')
  await app.settle()
  const select = tab => app.dispatch(page, 'switchTab', { currentTarget: { dataset: { tab } } })

  // Initial unbound unselected: full 586rpx dual hearts, no error alert.
  assert.equal(heroHeight(page.data), '586rpx')
  assert.equal(checkFeedbackVisible(page.data), false)
  assert.deepEqual(visibleAlerts(page.data), [])

  // Choosing create shrinks dual hearts to 280rpx; error toggle keeps both hero height and check-feedback stable.
  await select('create')
  assert.equal(heroHeight(page.data), '280rpx')
  assert.equal(checkFeedbackVisible(page.data), false)
  assert.deepEqual(visibleAlerts(page.data), [])

  await app.dispatch(page, 'createRoom')
  assert.equal(page.data.errorMsg, '创建失败')
  assert.equal(heroHeight(page.data), '280rpx')
  assert.equal(checkFeedbackVisible(page.data), false, 'create failure stays in the fixed create heading slot')
  assert.equal(visibleAlerts(page.data).length, 1)

  // Choosing join uses the 360rpx baseline; error appearing and disappearing keep hero height and check-feedback constant.
  await select('join')
  assert.equal(heroHeight(page.data), '360rpx')
  assert.equal(checkFeedbackVisible(page.data), false)
  assert.deepEqual(visibleAlerts(page.data), [])

  await app.dispatch(page, 'onCodeInput', { detail: { value: 'WRONG1' } })
  assert.equal(heroHeight(page.data), '360rpx')
  await app.dispatch(page, 'joinRoom')
  assert.equal(page.data.errorMsg, '房间不存在，请检查房间码')
  assert.equal(heroHeight(page.data), '360rpx')
  assert.equal(checkFeedbackVisible(page.data), false, 'join failure stays in the fixed join heading slot')
  assert.equal(visibleAlerts(page.data).length, 1)

  await app.dispatch(page, 'onCodeInput', { detail: { value: 'WRONG' } })
  assert.equal(page.data.errorMsg, '')
  assert.equal(heroHeight(page.data), '360rpx')
  assert.equal(checkFeedbackVisible(page.data), false)
  assert.deepEqual(visibleAlerts(page.data), [])

  // Bound, check-failed, and leave-recovery states use the compact 280rpx hero height.
  assert.equal(heroHeight({ ...page.data, tab: '', bound: true }), '280rpx')
  assert.equal(heroHeight({ ...page.data, tab: '', checkFailed: true, errorMsg: '网络不太稳定，请重试' }), '280rpx')
  assert.equal(heroHeight({ ...page.data, tab: '', leaveRecoveryNotice: '想回原来的房间，用房间码 ROOM01 加入' }), '280rpx')
  assert.equal(visibleAlerts({ ...page.data, tab: 'join', checkFailed: true, errorMsg: '网络不太稳定，请重试' }).length, 1)
  assert.equal(visibleAlerts({ ...page.data, tab: 'create', checkFailed: true, errorMsg: '网络不太稳定，请重试' }).length, 1)

  const css = readPageFile('pages/bind/bind.wxss')
  for (const selector of ['.create-code-heading', '.join-code-heading']) {
    const heading = findRule(css, selector)
    assert.equal(heading['min-height'], 'calc(2 * var(--font-size-caption) * var(--line-height-assist) + 2px)')
  }
})

test('join replay blocks under-six input, preserves code after wrong-code failure, and deduplicates rapid retries into Home', async (t) => {
  const app = bindPlatform(t, { joinRoom: { code: -1, msg: '房间不存在，请检查房间码' } })
  const page = app.launch('/pages/bind/bind')
  await app.settle()
  await app.dispatch(page, 'switchTab', { currentTarget: { dataset: { tab: 'join' } } })

  // Under six chars: action is inert and submitting emits zero requests.
  await app.dispatch(page, 'onCodeInput', { detail: { value: 'ab12c' } })
  assert.equal(page.data.joinCode, 'AB12C')
  assert.equal(visibleJoinAction(page.data).attrs.bindtap, undefined)
  await app.dispatch(page, 'joinRoom')
  assert.equal(app.cloud.calls.filter(call => call.name === 'joinRoom').length, 0)

  // Six chars enables join; wrong-code failure keeps the code editable and shows the error.
  await app.dispatch(page, 'onCodeInput', { detail: { value: 'ab12cd' } })
  assert.equal(visibleJoinAction(page.data).attrs.bindtap, 'joinRoom')
  await app.dispatch(page, 'joinRoom')
  assert.equal(page.data.joinCode, 'AB12CD')
  assert.equal(page.data.errorMsg, '房间不存在，请检查房间码')
  assert.equal(page.data.needUnbind, false)
  assert.equal(page.data.loading, false)

  // Editing clears the error; rapid taps during loading emit only one retry and enter Home on success.
  await app.dispatch(page, 'onCodeInput', { detail: { value: 'room09' } })
  assert.equal(page.data.joinCode, 'ROOM09')
  assert.equal(page.data.errorMsg, '')
  const pending = app.cloud.when('joinRoom').defer()
  const firstTap = app.dispatch(page, 'joinRoom')
  await app.dispatch(page, 'joinRoom')
  await app.dispatch(page, 'joinRoom')
  assert.equal(page.data.loading, true)
  assert.equal(app.cloud.calls.filter(call => call.name === 'joinRoom').length, 2, 'one failed attempt plus one in-flight retry')
  app.cloud.when('getMyRoom').reply({ code: 0, room: { roomCode: 'ROOM09', status: 'paired' } })
  pending.resolve({ code: 0, roomCode: 'ROOM09' })
  await firstTap
  await app.settle()

  assert.deepEqual(
    app.cloud.calls.filter(call => call.name === 'joinRoom').map(call => call.data.roomCode),
    ['AB12CD', 'ROOM09']
  )
  assert.equal(homeJumps(app).length, 1)
  assert.equal(app.currentPage.route, 'pages/index/index')
})

test('same-screen unbind guards double-taps, shows a readable in-progress state, and allows retry after failure without false success', async (t) => {
  const app = bindPlatform(t, { createRoom: { code: -5, msg: '你已加入其他房间，请先解除绑定后再创建新房间' } })
  const page = app.launch('/pages/bind/bind')
  await app.settle()
  await app.dispatch(page, 'createRoom')
  assert.equal(page.data.needUnbind, true)
  assert.equal(page.data.unbinding, false)

  const wxml = readPageFile('pages/bind/bind.wxml')
  const unbindBranches = wxmlOpeningTags(wxml).filter(tag => tag.classes.includes('unbind-inline'))
  assert.equal(unbindBranches.length, 2, 'bind page defines loading and idle inline unbind states')
  assert.match(wxml, /<view wx:if="\{\{needUnbind && unbinding\}\}"[^>]*>正在解除绑定…<\/view>/)
  const visibleUnbindAction = data => {
    let chainShown = false
    for (const branch of unbindBranches) {
      const condition = branch.attrs['wx:if'] || branch.attrs['wx:elif']
      const shown = !chainShown && Boolean(evaluateWxmlExpression(condition.slice(2, -2), data))
      chainShown = chainShown || shown
      if (shown) return branch
    }
    return null
  }

  const firstPending = app.cloud.when('leaveRoom').defer()
  const firstAttempt = app.dispatch(page, 'unbind')
  await app.settle()
  assert.equal(page.data.confirmationPhase, 'open')
  assert.equal(page.data.confirmationHasDanger, true)
  assert.equal(page.data.pageObscured, true)

  // Tapping unbind again while the confirmation sheet is open does not duplicate or reset it.
  await app.dispatch(page, 'unbind')
  assert.equal(page.data.confirmationPhase, 'open')
  assert.equal(app.cloud.calls.filter(call => call.name === 'leaveRoom').length, 0)

  // Rapid-tapping confirm in open and leaving phases submits only one leaveRoom request.
  await app.dispatch(page, 'onConfirmationAction', { currentTarget: { dataset: { action: 'confirm' } } })
  assert.equal(page.data.confirmationPhase, 'leaving')
  await app.dispatch(page, 'onConfirmationAction', { currentTarget: { dataset: { action: 'confirm' } } })
  await app.dispatch(page, 'onConfirmationAction', { currentTarget: { dataset: { action: 'cancel' } } })
  await app.advance(200)
  await app.settle()

  assert.equal(app.cloud.calls.filter(call => call.name === 'leaveRoom').length, 1)
  assert.equal(page.data.unbinding, true)
  const inProgressAction = visibleUnbindAction(page.data)
  assert.ok(inProgressAction && inProgressAction.classes.includes('loading'))
  assert.equal(inProgressAction.attrs['aria-disabled'], 'true')
  assert.equal(inProgressAction.attrs.bindtap, undefined)

  // Concurrent taps while leaveRoom is in flight do not start another leave or room action.
  const createCallsBefore = app.cloud.calls.filter(call => call.name === 'createRoom').length
  await app.dispatch(page, 'unbind')
  await app.dispatch(page, 'createRoom')
  await app.dispatch(page, 'switchTab', { currentTarget: { dataset: { tab: 'join' } } })
  assert.equal(page.data.confirmationMounted, false)
  assert.equal(app.cloud.calls.filter(call => call.name === 'leaveRoom').length, 1)
  assert.equal(app.cloud.calls.filter(call => call.name === 'createRoom').length, createCallsBefore)

  // Failure clears the in-progress lock, reports the failure without false success, and remains retryable.
  firstPending.resolve({ code: -1, msg: '解除绑定失败，请稍后重试' })
  await firstAttempt
  await app.settle()
  assert.equal(page.data.unbinding, false)
  assert.equal(page.data.needUnbind, true)
  assert.equal(page.data.errorMsg, '解除绑定失败，请稍后重试')
  assert.equal(page.data.leaveRecoveryNotice, '')
  assert.deepEqual(app.wx.toasts, [], 'failed same-screen unbind never shows a success toast')
  const retryableAction = visibleUnbindAction(page.data)
  assert.ok(retryableAction && !retryableAction.classes.includes('loading'))
  assert.equal(retryableAction.attrs.bindtap, 'unbind')
  assert.equal(retryableAction.attrs['aria-label'], '解除绑定')

  // Retry succeeds cleanly with archived recovery explanation.
  app.cloud.when('leaveRoom').reply({ code: 0, archivedCount: 1 })
  const retryAttempt = app.dispatch(page, 'unbind')
  await app.settle()
  await app.dispatch(page, 'onConfirmationAction', { currentTarget: { dataset: { action: 'confirm' } } })
  await app.dispatch(page, 'onConfirmationAction', { currentTarget: { dataset: { action: 'confirm' } } })
  await app.advance(200)
  await retryAttempt
  await app.settle()
  assert.equal(app.cloud.calls.filter(call => call.name === 'leaveRoom').length, 2)
  assert.equal(page.data.unbinding, false)
  assert.equal(page.data.needUnbind, false)
  assert.equal(page.data.errorMsg, '')
  assert.equal(page.data.leaveRecoveryNotice, '原来的房间已经存起来，点「我来建房间」就能恢复')
})

test('same-screen unbind cancel, close, mask, drag and system back exit only the sheet with zero cloud writes', async (t) => {
  const closes = [
    { name: 'cancel button', handler: 'onConfirmationAction', event: { currentTarget: { dataset: { action: 'cancel' } } } },
    { name: 'close button', handler: 'onConfirmationClose' },
    { name: 'mask', handler: 'onConfirmationMask' },
    { name: 'drag' },
    { name: 'system back', handler: 'onSheetSystemBack' }
  ]
  for (const close of closes) {
    await t.test(close.name, async (t) => {
      const app = bindPlatform(t, { createRoom: { code: -5, msg: '你已加入其他房间，请先解除绑定后再创建新房间' } })
      const page = app.launch('/pages/bind/bind')
      await app.settle()
      await app.dispatch(page, 'createRoom')
      const unbinding = app.dispatch(page, 'unbind')
      await app.settle()
      assert.equal(page.data.confirmationPhase, 'open')
      assert.equal(page.data.pageObscured, true)
      assert.equal(page.data.sheetExitGuard, true)
      if (close.name === 'drag') {
        const currentTarget = { dataset: { sheet: 'confirmation' } }
        const touch = { identifier: 1, pageX: 100, pageY: 100 }
        app.dispatch(page, 'sheetDrag.touchStart', { currentTarget, touches: [touch] })
        app.dispatch(page, 'sheetDrag.touchMove', { currentTarget, touches: [{ ...touch, pageY: 200 }] })
        await app.advance(60)
        app.dispatch(page, 'sheetDrag.touchEnd', { currentTarget, changedTouches: [{ ...touch, pageY: 200 }] })
      } else {
        await app.dispatch(page, close.handler, close.event)
      }
      assert.equal(page.data.confirmationPhase, 'leaving')
      await app.advance(200)
      await unbinding
      assert.equal(page.data.confirmationMounted, false)
      assert.equal(page.data.confirmationHasDanger, false)
      assert.equal(page.data.pageObscured, false)
      assert.equal(page.data.sheetExitGuard, false)
      assert.equal(page.data.unbinding, false)
      assert.equal(page.data.needUnbind, true)
      assert.equal(app.cloud.calls.filter(call => call.name === 'leaveRoom').length, 0)
      assert.equal(app.currentPage, page)
    })
  }
})

// Scenario data programs only cloud responses and platform state; all pages and modules are real.
function bindPlatform(t, options = {}) {
  const app = createMiniProgram({ storage: options.storage || {} })
  t.after(() => app.teardown())
  app.cloud.when('getMyRoom').reply({ code: 0, room: options.room || null })
  app.cloud.when('createRoom').reply(options.createRoom || { code: -1, msg: '创建失败' })
  app.cloud.when('joinRoom').reply(options.joinRoom || { code: -1, msg: '加入失败' })
  for (const collection of ['periods', 'memories']) {
    const response = options[collection] || { code: 0, data: [] }
    const route = app.cloud.when({ name: 'dataOp', data: { action: 'list', collection } })
    if (response instanceof Error) route.reject(response)
    else route.reply(response)
  }
  if (options.failHome) app.failNavigation('switchTab')
  return app
}

function homeJumps(app) {
  return app.navigation.filter(call => call.method === 'switchTab' && call.url === '/pages/index/index')
}
