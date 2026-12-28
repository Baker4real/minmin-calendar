---
type: reference
title: "DESIGN"
tags: [project-docs, reference]
intent: "月刻 · 墨玉 现行视觉规则：色板、按压、日历格状态"
version: alpha
name: 月刻 · 墨玉
description: "月刻 · 墨玉：墨玉底、珊瑚色经期、薄荷色欢乐时光与蜂蜜金预测。主按钮为珊瑚底墨色字。"
colors:
  primary: "#FFAB9F"
  secondary: "#B1C9C1"
  tertiary: "#9DE2CF"
  accent: "#F4C57C"
  neutral: "#E3F3EB"
  canvas-jade: "#0A1B1B"
  bg-primary: "#0A1B1B"
  bg-secondary: "#143A32"
  bg-tertiary: "#091B1B"
  hairline: "#FFFFFF"
  warning-red: "#F97373"
typography:
  # 与「共享字号角色」表同值：px 是 750rpx 设计宽（375px）下的名义值，×2 即 app.wxss 的 rpx token（同 spacing）
  month-title:
    fontFamily: -apple-system, BlinkMacSystemFont, "Helvetica Neue", "PingFang SC", sans-serif
    fontSize: 22px
    fontWeight: 700
    lineHeight: 1.2
  title:
    fontFamily: -apple-system, BlinkMacSystemFont, "Helvetica Neue", "PingFang SC", sans-serif
    fontSize: 19px
    fontWeight: 700
    lineHeight: 1.2
  body-lg:
    fontFamily: -apple-system, BlinkMacSystemFont, "Helvetica Neue", "PingFang SC", sans-serif
    fontSize: 17px
    fontWeight: 400
    lineHeight: 1.6
  body:
    fontFamily: -apple-system, BlinkMacSystemFont, "Helvetica Neue", "PingFang SC", sans-serif
    fontSize: 15px
    fontWeight: 400
    lineHeight: 1.6
  caption:
    fontFamily: -apple-system, BlinkMacSystemFont, "Helvetica Neue", "PingFang SC", sans-serif
    fontSize: 13px
    fontWeight: 500
    lineHeight: 1.4
  button:
    fontFamily: -apple-system, BlinkMacSystemFont, "Helvetica Neue", "PingFang SC", sans-serif
    fontSize: 15px
    fontWeight: 600
  input:
    fontFamily: -apple-system, BlinkMacSystemFont, "Helvetica Neue", "PingFang SC", sans-serif
    fontSize: 17px
    fontWeight: 400
    lineHeight: 1.6
  calendar-date:
    fontFamily: -apple-system, BlinkMacSystemFont, "Helvetica Neue", "PingFang SC", sans-serif
    fontSize: 15px
    fontWeight: 600
  calendar-date-compact:
    fontFamily: -apple-system, BlinkMacSystemFont, "Helvetica Neue", "PingFang SC", sans-serif
    fontSize: 16px
    fontWeight: 600
  calendar-micro:
    fontFamily: -apple-system, BlinkMacSystemFont, "Helvetica Neue", "PingFang SC", sans-serif
    fontSize: 12px
    fontWeight: 500
rounded:
  sm: 12rpx
  md: 20rpx
  lg: 28rpx
  xl: 36rpx
  card: 24rpx
  full: 999rpx
  circle: 50%
spacing:
  xs: 4px
  sm: 8px
  md: 16px
  lg: 24px
  xl: 32px
  xxl: 48px
components:
  reading-surface:
    backgroundColor: "transparent"
    border: "none"
    shadow: "none"
  button-primary:
    backgroundColor: "#FFAB9F"
    textColor: "#0A1B1B"
    rounded: 20rpx
    padding: 26rpx 0
    pressScale: 0.96
    highlight: "inset 0 1px 0 rgba(255,255,255,0.30)"
    glowOpacity: "0.35 default / 0.15 pressed"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "#FFAB9F"
    border: "1.5px solid #FFAB9F"
    canvas: "#0A1B1B"
    rounded: 999rpx
    padding: 12px 28px
    pressScale: 0.95
  button-danger:
    backgroundColor: "rgba(255,255,255,0.08) + #0A1B1B"
    textColor: "#F97373"
    border: "1px solid rgba(249,115,115,0.28)"
    pressedBackground: "rgba(249,115,115,0.12) + #0A1B1B"
    rounded: 20rpx
    padding: 26rpx
    pressScale: 0.95
  calendar-cell:
    rounded: 20rpx
    textColor: "rgba(255,255,255,0.92)"
    todayCapsuleBg: "rgba(255,171,159,0)"
    todayCapsuleStroke: "2rpx solid rgba(196,160,210,0.85)"
    todayCapsuleSize: "60×38rpx full / 64×43rpx compact"
    todayText: "#FFAB9F"
    periodBand: "流光丝缎 inline SVG on transparent period-band (no solid bar/borders/pill caps); compact: 20rpx slot (100% coral peak + 2 fine strands + 4-point endpoint stars); full: 30rpx lunar-framing slot (82% coral peak, clean jade center lane); thumbnails (.action-sample) use static simplified single-fold silk over jade plates; first-tap period selection plays one-shot 600ms transform/opacity sheen inside that fold only"
    memoryMark: "#9DE2CF"
    predictMark: "#F4C57C"
    holidayTagBg: "transparent"
    holidayTagText: "#F4C57C"
    holidayTagWeight: "400"
    workdayTagBg: "rgba(255,255,255,0.12)"
  tab-bar:
    backgroundColor: "#0A1B1B"
    borderStyle: "white"
    color: "#B1C9C1"
    selectedColor: "#FFAB9F"
    iconSize: "108×108"
  input-field:
    backgroundColor: "rgba(10,27,27,0.88)"
    rounded: 20rpx
    padding: 22rpx 24rpx
    minHeight: 88rpx
    noteMinHeight: 164rpx
    border: "1px solid rgba(255,255,255,0.08)"
    insetShadow: "inset 0 2rpx 6rpx rgba(0,0,0,0.28)"
    textColor: "rgba(255,255,255,0.92)"
    focusBorder: "1px solid #FFAB9F"
    focusGlow: "0 0 0 4rpx rgba(255,171,159,0.14)"
    pickerPressedBorder: "1px solid #FFAB9F"
  modal-overlay:
    backgroundColor: "rgba(10,27,27,0.88)"
    backdropFilter: "blur(8px)"
  choice-chip:
    minTouchHeight: 44px
    rounded: 999rpx
    inactiveBg: "rgba(255,255,255,0.065)"
    activeBg: "flow: rgba(255,171,159,0.08); symptoms: rgba(255,171,159,0.16) over glass fallback"
    activeText: "#FFAB9F"
    activeGlow: "0 0 10rpx rgba(255,171,159,0.12)"
    pressScale: 0.96
---

## 单一权威

### 月刻 · 墨玉 · 2026-12-12

两个人打开日历，首先要分清日期、已记内容和估计。画布固定，不漂移。普通列表依靠留白、对齐与细分隔；只在吸顶和弹层遮挡处使用模糊。日期、房间码、统计数字换位时，不挤动相邻操作。

- 年份使用 34rpx 辅助色，月份用 44rpx 珊瑚色。完整／清爽的日期分别为 30／32rpx。周头用内缩细线分隔，不增加首屏高度。常规清爽模式的 `.day-info` 按最满一列固定 72rpx，没节日时爱心紧随色带，空白留在下方；合并模式仍是 42rpx。日期和经期带不能因邻格有无节日而错行。
- 记录按「日期、作者、状态 → 备注 → 标签」扫读。结束日期不详用中性色，只有进行中使用实色强调；刷新失败保留内容，重试先于长列表。未同步不表示零条。经量和症状选中后出现勾号，形状和颜色同时表达状态；日期标签和日期值共享整行热区。信笺计数在正文之后，避免跨过 350 字时输入位置跳动。
- 首次打开只展示双心与两种入口，选定后再露出表单。加入房间显示位数，确认六位才激活；恢复结果放在分享和进入操作之后。设置把房间与日常偏好分开，只有等待配对且有码时展示邀请；版本信息与危险操作间保留独立留白。

本文件和 `docs/motion-and-interaction.md` 一起是 月刻 · 墨玉 的唯一现行视觉说明。色板、材质与辉光、圆角、间距、字号角色、布局、tab 顶线和日历格状态以本文为准；改动效、弹层、按压、交互态或读屏语义时读 `docs/motion-and-interaction.md`，缓动与时长、两张动效注册表和这些行为规则都在那里。不要并列第二套「目标稿」或「实现基线」；已审查数值不要按旧稿回改。

现行实现约束（运行态验收范围见验证日志）：

- 圆角 token（`app.wxss`）：`--radius-sm` / `--radius-md` / `--radius-lg` / `--radius-xl` 为 `12rpx` / `20rpx` / `28rpx` / `36rpx`，另有 `--radius-card: 24rpx`（日历块和分段轨道）、`--radius-full: 999rpx`（胶囊）、`--radius-circle: 50%`（正圆点/圆钮）和 `--radius-review-arc`（回顾长弧在自身宽度的 73.5% 处展开，落在整束的中线）。全部 WXSS 文件（含 `app.wxss` 自身）的 `border-radius` 只允许 token 与 `0` 复位；`::before` 平涂层与柔光层写 `inherit`，跟宿主同一个圆角（宿主那条照样只用 token），由 `tests/design-token-guardrail.test.js` 护栏。
- 玻璃叠层仅作遮挡：共享 `.header-gradient` 默认不透明墨玉底，支持模糊时 14px，顶部 92% 墨玉青到底部 88% 墨玉黑，底线 1px 6% 白。绑定页沉浸变体保留胶囊安全区且不绘底。另两处是 `.home-sticky`（6px，86% 至 94% 墨色）和共享 `.day-sheet-mask`（8px，88% 墨色）。`backdrop-filter` 与 `-webkit-backdrop-filter` 成对声明，增减面须更新 `tests/motion-performance.test.js` 的 `BLURRED_SURFACES`。`--glass-bg` 为 8% 白色控件平涂，`--glass-fallback` 是不透明墨玉，作为 `background` 的最后一层，不能把两个颜色直接用逗号相连。每个画布色标及实底、模糊与无模糊合成面均须满足正文、占位与次要操作 4.5:1，关键非文字 3:1。静态对比度与离线视觉证明由 `tests/contrast-guardrail.test.js` 及 `npm run verify:proofs` 复核，不能替代微信运行验收。
- 间距阶梯：名义刻度 4/8/16/24/32/48px（frontmatter spacing）在 `app.wxss` 登记为 rpx token（数值 ×2）：`--space-xs` / `--space-sm` / `--space-md` / `--space-lg` / `--space-xl` / `--space-xxl` = `8rpx` / `16rpx` / `32rpx` / `48rpx` / `64rpx` / `96rpx`。新增布局优先使用语义 token。记录、设置和两个编辑页共用一套留白：页边距 24rpx（首页 `.content` 与吸顶区同值）；首块离顶栏 24rpx；同页块间距 20rpx（分段控件与第一块之间、卡片与按钮之间、月份卡之间，两编辑页固定操作区的上内边距同值）；列表行与菜单行左右内边距 30rpx。设置页带组标题的分组间距 28rpx；页底危险区离常规分组 `--space-lg`；编辑页删除区仍是 `--space-xxl` 加分隔线。首页吸顶区与日历槽位归几何账本，绑定页是居中 hero 布局，不在此列。护栏 `tests/design-token-guardrail.test.js`。
- 字号角色：见「Typography」节的共享字号角色表，`app.wxss` 的 `--font-size-*` token 是全页面唯一来源，`tests/typography-roles.test.js` 护栏。
- 首页信息架构（issue #55、#105 的登记，issue #135、#215 修订）：首页自上而下为共享顶栏 → 固定月份导航（左右翻月、年月与下折角，选中日不在今天时内嵌「今」字胶囊）→ 圆盘及左右回顾 → 选日摘要与详情 → 吸顶状态行 → 邀请或欢迎、行内重试 → 周头/日历 → 记录入口（`.quick-actions`：选回今天时显示「记经期」「记欢乐时光」，浏览非今天日期时快捷新增带「今天」前缀显示「今天记经期」「今天记欢乐时光」（#335），有进行中经期时经期入口优先显示「经期第 N 天 · 记结束」（经期未同步时仅按本地已知状态写「记结束」或「记经期」且读屏名标明今天）；经期入口是玫瑰实色主操作，欢乐时光入口是画布墨色实底、薄荷描边与薄荷字的 button-ghost 次操作，按钮自身使用 `--radius-card`（24rpx）并带着墨色底一起按压）→ 本月小结行或空态引导。#308 起月份固定在顶栏下，#336 起翻月箭头（`.nav-btn`）、月份触发器（`.month-title-trigger`）、内嵌「今」（`.back-today-inline`）与状态行（`.home-status`）统一采用 `max(88rpx, 44px)` 高度，在 320–430px 下实际触控高度均 ≥44px；`.nav-btn` 以透明热区包裹 88×88rpx `.nav-btn-surface` 正圆，`.month-nav` 取消冗余左右 24rpx 内边距（`padding: 12rpx 0rpx`，箭头贴 `left: 0` / `right: 0`，内嵌「今」置 `right: 100rpx`），在保持月份标题严格居中的同时于标题、「今」与下一月间留出清晰间距（320px 下 ≥5px），正文吸顶占位（`calc(42rpx + max(88rpx, 44px) + 1px)`）、状态行吸顶 `top`、骨架块及 `utils/calendarRowHeight.js` 账本同步更新。状态行自占 `max(88rpx, 44px)`，滚到月份下沿后吸顶，圆盘和摘要随正文滚出。左右回顾丝束在靠近圆盘处收束后反向展开，线数仍按日期间隔和屏宽上限计算；#333 起同年相邻记录日号（`.review-date:first-child`）走 `--font-size-calendar-date-compact`（32rpx），跨年日号保留 `--font-size-body`（30rpx），`.review-weave` 整体收淡至 `opacity: 0.8`（相对原稿降低约两成），方向、类别、丝线计数和热区不变。圆盘下方居中显示 7 态选日摘要与薄荷色动作入口（#334：今天无记录「记一条」、今天有记录「查看详情」、过去有记录可补记「详情与补记」、过去无记录可补记「补记这一天」、当日有记录无补记「查看详情」、未来「查看日期说明」、集合未同步显式报「未同步」），完整日期和星期保留在圆盘与摘要的读屏名中（不泄露作者、经量、症状或正文）。圆盘上方最多留 24rpx，空间不足时先收留白，再把直径从屏宽的 46% 缩到 128px，随后按原规则合并清爽信息行。仍放不下时自然滚动，保留 44px 和格内内容下限。页面滚动超过 16px 时，停止动画并切换至与画布同源骨架、同色板（珊瑚 `#FFAB9F`、薄荷 `#9DE2CF`、珍珠白 `#E3F3EB`）的纯矢量静态丝线层（`.dial-silk`），在渲染回调中清空画布笔画，避免原生画布穿透吸顶月份或退化为纯白数字；无丝线图时才回落原生 `.dial-number`（保持 `--font-size-month-title`、`--text-primary`、`--dial-number-scale` 与 `top: 43%` 对齐字高与视觉中心），由 `node tests/tools/reviewDialProof.cjs`（纳入 `npm run verify:proofs`）核对。空画布跟随页面滚动以保持坐标同步。回到 16px 以内时直接重绘最新选日。弹层遮挡、离页和减弱动效时仍移除画布，由 `.dial-silk` 保持静态丝线外观。R5 判定（issue #228，集成 `9293bdb`、390×844、替身 Room 的 current 截图）：吸顶下沿两侧 7 组像素的 RGB 逐通道差均为 0–1，满足各通道不超过 8 的加线条件，因此 `.home-sticky` 底部画 `1px solid rgba(255,255,255,0.08)`；月份导航已无外框；这条底边单独计入 `.home-sticky-spacer` 的 1px，首屏 `FIRST_SCREEN_BORDER_PX` 与合并日历卡上下边合计为 3px，骨架沿用同一吸顶与占位类，不另画一套。图例入口在顶栏左侧，触发器以 `calc(96rpx + 2px)` 固定外槽（不小于 88rpx）包 64rpx `--radius-full` 胶囊文字钮「图例」（`.nav-tool` + `.nav-tool-surface`），外槽与标题补偿使用同一账本，不随平台字体字宽增长；不跟翻月圆钮（`.nav-btn`）同形；点按直接复用 `openLegendSheet` 打开图例，不再经过工具菜单。预测说明仍从状态行进入，本月小结仍从小结行进入。状态行由 `cycle.buildHomeStatusLine` 给出，是首页唯一状态句：经期中「经期第 N 天」，超过预期时长加「· 比预期多 M 天」（已完成记录中位数，无则五天）；窗口前主句「预计 X月X日 开始」，右侧倒数在今天显示「还有 N 天」、异日浏览时显示「距今约 N 天」（#336）；窗口内「这几天可能开始」；窗口结束次日至第 7 天「比预计晚 N 天」，第 8 天起「上次记录 X月X日 开始 · 可以补记」；记录不足时，少于两次开始日说「记两次经期后就能估下次」，没有可用间隔说「最近几次间隔差得多，再记几次就能估」，同一门槛来源供状态行、预测说明与记录 tab 空态。日期走 `formatDisplayDate`，今年省略年份、跨年带年份。主句原则上归 body-lg；issue #247 的最长推迟句账本不通过，故 `.home-status-text` 保持 32rpx 例外并加 600 控件字重，右侧倒数用 caption 蜂蜜金，行尾是与记录 tab 同款的右折角；#290 起无倒数时 `.home-status.no-countdown` 让主句 `flex: 0 1 auto`、折角以 8rpx 紧随句尾，有倒数时主句 `flex: 1`，倒数与折角成组居右；88rpx（320px 下 `max(88rpx, 44px)` 守住 44px）行高不变，读屏名为「状态句，点按查看预测说明」，窗口前连同倒数朗读。按 750rpx 设计宽度静态核算各状态最长形式（含跨年日期和右侧倒数）都在一行内，不缩字号。推迟状态沿用 `.home-status.neutral` 的 `var(--text-secondary)`，不用警示红。经期集合进房后一次都没同步上（首次加载只有经期失败，既没加载到也没有旧数据）时说「经期未同步，暂不预测」（`.home-status.neutral`），不说经期第几天、不说记录不够，日历不画预测，预测说明同样只说未同步。点状态行打开现有预测说明。首页不再显示累计条数「经期记录 N」。本月小结行文案是「本月 经期 N 天 · 欢乐时光 N 条 ›」，N 天是该月与经期投影相交的天数，N 条是该月欢乐时光条数，点按打开本月小结；没同步上的集合那一部分写「经期未同步」或「欢乐时光未同步」，另一部分照常计数，本月小结 sheet 里对应的句子也只说未同步（`calendarInsights.buildMonthlyRecap` 的 `summaryLine`）。经期临近、这几天可能开始、可能开始的日子已过、经期还未结束四类通栏提醒行及其已见存储自 #207 全部退役，首页不再渲染第二套状态表达。经期与欢乐时光列表仍由「记录」tab 分段承接，首页不放列表入口。空态引导仅在两个集合都同步上且无任何记录时出现（有集合未同步时不知道有没有记录，仍显示小结行），文案「选好日期，再点这一天开始记录」（#334）只引向今天或过去的日子（沿用 issue #152 边界），文字在其合成面（背景 + 引导卡 6% 白底，背景按画布和极光最亮处各算一次，issue #163）上 ≥4.5:1，不低于 `--text-secondary` 档。日历几何只有一个出口 `computeCalendarRowHeight`（issue #153）：按视口、顶栏、密度、当月日期格、「回到今天」、配对欢迎条与等待邀请条共用的槽位和行内重试行，一次给出行高和是否合并信息行。行高不超过上限（完整密度 160rpx，清爽密度自 #330 流光丝缎 20rpx 槽位调整为 156rpx），也不低于格内内容最小高度（完整 159rpx、清爽 154rpx、合并 116rpx，且至少 44px），不缩字、不裁切。最小高度里含 3rpx 格底留白：垂出的「预」离格子下沿至少 3rpx，碰不到下一行从格顶画起的今天胶囊和经期丝缎。这 3rpx 原是今天整格内描边的厚度，今天改成日期胶囊后继续保留；丝缎槽位加高时同步更新几何账本与骨架回退高度。清爽密度放不下常规纵排时，节日/调休并进标记行，成为日期下方的一行（`.calendar-info-merged`，日期位置与读屏名不变）；当月有一天的节日/调休加标记（含欢乐时光同日计数 `♥2`–`♥9` / `♥9+` 宽度账本）在一列宽里排不下时不合并，自动回退常规三行清爽格。内容最小高度与首屏记录入口不能兼得时，行高停在最小高度，页面自然滚动：吸顶的月份导航与状态行留在顶栏下，记录入口滚动可达。完整密度不合并、不省农历，放不下就滚动。390×844 与 375×667 上允许自然滚动以保留流光丝缎 20rpx 折内留白、44px 行高与既有字号；390×932 等较长视口仍完整保留 46% 日期圆盘与首屏记录入口。账本里的尺寸都是 `pages/index/index.wxss` 的实际槽位，`tests/narrow-screen-geometry.test.js` 与 `tests/calendar-micro-labels.test.js` 逐项核对。首次加载用日历骨架（`skeletonPulse`，减弱动效下静止），不用转圈。日历密度偏好（`calendarDensity` 存储键）的切换入口在设置页「日历显示」分组里，分段控件直接放在分组卡中，不再套一层内卡；首页 `onShow` 重读即刻生效；密度选中态走 `.segment-mint` 薄荷描边弱态，不用实色填充。记录入口按钮最小高 104rpx。进行中经期的「经期第 N 天 · 记结束」一行放不下，只在空格处折成两行（`word-break: keep-all`，不拆开「记结束」）；两行用 `--line-height-title`，按钮上下内边距 14rpx，两行仍在最小高里，按钮不变高（issue #159）。结构序、状态文案与行高账本由 `tests/index-page.test.js`、`tests/cycle-prediction.test.js`、`tests/narrow-screen-geometry.test.js` 钉住。日历日弹层对晚于今天的日期不提供记录动作（动作集合为空，记经期、补记经期、记欢乐时光、补记欢乐时光都没有），处理器遇到未来日期也不导航。弹层不因此只剩标题和关闭键：日历投影给每个未来日期一条持久说明 `futureNotice`（「未来日期不能新增记录」「到了这一天，再来记经期或欢乐时光」），排在预测、节日和调休句之后，沿用「当天无记录」的虚线空态块（issue #152）。编辑页日期上限与保存校验仍是最后防线。
- 共享顶栏几何（issue #250）：`utils/safeArea.js` 同时输出普通标题的左右对称补偿，七个页面标题落在屏幕中轴；同步胶囊挂载时不施加补偿，保留完整标题槽。首页图例是 88rpx 透明外层热区包 64rpx `--radius-full` 内层胶囊，内层水平 padding 22rpx、完整玻璃描边与圆角，不被顶栏裁切；两个编辑页返回键同样为 88rpx 透明热区包 64rpx `--radius-full` 轻玻璃圆钮，内嵌 #266 的 `ui-icon-left ui-icon-36 ui-icon-circle` 左折角，不再使用 0.92 墨色厚方框；翻月和共享关闭圆钮统一 border-box 与双向 flex 居中。
- 首页完整密度单位裁决（issue #254 评审修复）：票面「日历格最小高度 82rpx」与现行槽位账本不一致，不能按 82rpx 缩格。现行内容最小值仍是 159rpx：`4 + 32 + (2 + 34) + (0 + 38) + (4 + 30) + max(4, 42 - 30 + 3) = 159`，在 390px 视口为 82.68px；full 行高 cap 160rpx 不变，compact cap 随 #330 流光丝缎 20rpx 槽位同步为 156rpx。现有测试 `a calendar row never drops below the cell content minimum; full density scrolls instead of squeezing` 直接断言 159rpx / 82.68px / 160rpx，`period band uses the breathable full-density slot and caps the open end without animating` 核对 40/30 色带槽，不能用无法容纳现有槽位的 82rpx 取代它们。
- 首页吸顶、快捷与横幅（issue #255）：#328 起 `.home-sticky` 使用 `rgba(10,27,27,0.86)` 到 `rgba(10,27,27,0.94)` 的墨玉渐变、`blur(6px)` 与既有 1px 底线；D1 要求六行月份实际滚动后判断月份和状态行是否受穿过色带干扰，代码最终取值与证据边界登记在验证日志。静默刷新时日历、快捷、小结和空态引导使用同一透明度节拍。状态行按压有 `--radius-md` 圆角；本月小结与月历同宽，最小高度 88rpx。左侧为不含记录的装饰唱片和薄荷色标题，右侧为真实分项和箭头。长内容允许换行。等待邀请与一次性欢迎条取消额外 24rpx 外缩进，盒高仍为 103.2rpx，上下各 8rpx 外边距另计，共用 119.2rpx 几何槽，邀请按钮为 88rpx 触控的 10% 玫瑰淡底、32% 玫瑰描边、玫瑰字 `--radius-full` 胶囊。两枚快捷按钮统一 `--radius-card`，上间距为 20rpx，次操作的墨色底随按钮一起缩放。#272 起月份导航去掉外层背景、描边、内高光与径向淡光，#328 起周头和网格合并进 `.calendar-swipe` 的同一块墨玉底，保留透明边占位，按实际行高画周分隔线，周头使用次要色与内缩的 1px 分隔线；#332 起主经期入口使用 82% 墨玉底圆盘 `rgba(10,27,27,0.82)`、1px 8% 白内边与两档一致的静态单折流光丝缎缩略图（与当日经期动作、详情标记共用 `.action-sample`，缩小时减少细丝、保留主辅束交叉与折内墨玉留白，对比度 ≥3:1，移除旧实色粉条覆盖），欢乐时光心形收至 24rpx 并下移 1rpx 校准重心；本月小结只保留 6% 白弱框。
- 窄屏几何与安全区（issue #56）：所有带显式 `width` 与水平内边距的卡片/表单容器一律 `box-sizing: border-box`，宽度与内边距不得叠加出横向溢出（全 WXSS 护栏，含 `app.wxss`）。安全区运行时策略只有一套（`utils/safeArea.js`）：顶部 `--safe-top` 走状态栏高度、底部 `--safe-bottom` 走 `screenHeight − safeArea.bottom`，均由页面根节点内联注入；底部插入在无手势区设备上为 0，不制造无意义底部空白。共享顶栏：七个页面共用 `pages/shared/nav-bar.wxml` 的同一个 template 与 `pages/shared/nav-bar.wxss` 的同一份固定顶栏样式，高度等于状态栏高度加上由微信胶囊矩形推出的导航高度，右侧用 `--capsule-right` 预留胶囊宽度，顶栏固定定位，页面内容用同一个 `--nav-bar-height` 下移，起点不高于顶栏底边。胶囊矩形和顶、底安全区共用 `utils/safeArea.js` 这一个运行时出口，拿不到胶囊矩形时有兜底。左侧内容只有三类：首页「图例」文字按钮、两个编辑页的返回键、其余页面的占位；绑定页使用无标题的 `immersive` 沉浸占位变体，保留同一安全区与胶囊几何，但不画背景、模糊、底线或光斑。标题基类使用贝母白 `--text-primary`，不再有逐页颜色覆盖。底部落点：非 tab 页 `.content` 的 padding-bottom 与底部 sheet 的 padding-bottom = 基础值 + `var(--safe-bottom, env(safe-area-inset-bottom, 0px))`；tab 页内容由原生 tabBar 吸收底部插入，不重复加。底部 sheet 滚动边界 = max-height 82–86vh；外框为纵向 flex + overflow: hidden，共享 .sheet-body 使用微信原生 scroll-view（scroll-y/enhanced、show-scrollbar=false），以 flex: 0 0 auto、min-height: 0 和各面板 max-height 轨道独立滚动；短面板保持内容高，长面板的固定把手/标题不随内容移动，并隐藏滚动条，遮罩不做 overflow 裁切。issue #235 起（#360 按词法作用域拆分并消除共享层向上依赖后），跨页确认面板与自有日期面板使用 `pages/shared/confirmation-sheet.wxml` 的 `sharedBottomSheet`，首页专属弹层（信息／选月／当日）使用 `pages/index/home-sheets.wxml` 的 `homeBottomSheet`，设置「使用说明」使用 `pages/settings/help-sheet.wxml` 的 `settingsHelpBottomSheet`；三份弹层外壳共同复用 `pages/shared/confirmation-sheet.wxml` 的 `sharedSheetHead`（把手、标题、副标题与关闭键）及同名 `pages/shared/confirmation-sheet.wxss`，保持一致几何：宿主左右留边 20rpx、面板底部浮起 20rpx、基础层级 60，圆角为 `var(--radius-xl)` 上缘与 `var(--radius-lg)` 下缘，带把手、可下拉关闭；面板水平内边距为 28rpx，把手、标题、副标题与关闭键固定在滚动区外，88rpx 透明关闭热区包 64rpx 轻玻璃圆环与 #266 几何矢量叉；#295 起关闭与编辑返回表面统一为 20% 白静止描边、按压 14% 白底和 34% 白描边；首页四层弹层层级由低到高依次为当日操作（基础 60）、选月（`.month-jump-mask`，62）、信息面板（`.calendar-info-sheet`，64）与首页应用内确认层（`.home-confirmation-sheet`，66，#352）；选月与当日／确认的最大高度和渐变透明度差异也只保留在修饰类。设置帮助不再贴屏、不再使用独立 `.help-*` 几何；每页另以 `sharedSheetPage` 各挂一份减弱动效探针与原生返回守卫。日历触控目标按「高度 ≥44px」执行（compact 104rpx ≈ 44.4px@320px、full 160rpx ≈ 68.3px@320px）；320px 下七列宽 ≈42.5px 是物理上限（7×44px 放不进 320px），列整宽平铺、无水平 margin、互不重叠，不以缩小日期/农历/标记吸收。周头与日历网格左右各留 10rpx，最左列和最右列的内容不贴网格边框；色带横向铺满各自的格子，日期上下留出留白，不因这道内边距改形状。回归由 `tests/narrow-screen-geometry.test.js` 钉住。
- 自有日期面板（#243、#319）：经期开始、经期结束与欢乐时光日期共用 `sharedBottomSheet` 的 `datePickerSheetBody`。标签、日期值和修改提示整行可点，读屏名随当前字段进入滚轮。三列 `picker-view` 放在五行高、6% 淡白平涂叠 `var(--glass-fallback)` 的 `--radius-md` 滚轮槽里，文字使用 body-lg 角色与 `--text-primary`。滚动时「确定」禁用；停稳且最后一次变更渲染完成才可应用到表单。取消保留原值，包括空结束日。面板卸载前不接受保存。
- 两编辑页固定保存区与微提示条（#320、#321）：`.record-actions-fixed` 只放「保存」，已有记录的删除按钮留在表单滚动末尾。固定栏 `z-index: 20` 低于共享面板的 60，顶部 20rpx、左右 24rpx、底部 `24rpx + var(--safe-bottom, env(...))`。两页内容都为固定栏和安全区留空，备注聚焦时另按键盘高度增加滚动余量。经期页隐藏保存栏且拒绝迟到的保存事件；信笺页把保存栏移到键盘上方，不重复计算安全区。草稿恢复和开始日归属沿用 `rgba(255,171,159,0.08)` 底、`1px rgba(255,171,159,0.24)` 边、`--radius-md`、`16rpx 24rpx` 内边距的提示条。经期状态、经量和症状选项行至少 44px。修改开始日不自动改写原结束日，日期倒置时定位到结束日期并提示修正。
- 信笺抬头是一个日期按钮，展示静音的珊瑚与薄荷双心、完整月日星期和「改日期」。书写区最小高 280rpx（新建沿用整屏余量高度，编辑已有记录自 #350 起通过 `memoryEditorLayout` 的 `isEdit: true` 扣除 `.delete-zone` 与可选 `.record-author` 占高并守住 280rpx 底线，确保 320–430px 视口下短正文或无正文记录首屏同时露出顶部「改日期」与底部「删除此记录」，长文仍经 `auto-height` 自然增高且固定底栏仅留保存），#343 起空白时占位「记下想留住的小事…」，静止态透明，聚焦底色对齐墨玉 `rgba(10,27,27,0.12)` 并沿用共享玫瑰边与外环。两页备注低于 350 字不显示计数，350–500 字显示次要色 `N / 500`。信笺页尾的交织丝线（`.memory-letter-threads`，#343 收淡至 `opacity='.36'`）在正文与可选计数之后，随长文自然下移，不拦截点按或参与读屏。
- 输入控件墨玉内凹槽与双向焦点（issue #243、#252、#269、#342、#344）：绑定页房间码、两个编辑页的日期框与多行备注统一回归墨玉 `rgba(10,27,27,0.88)` 深底、`1px solid rgba(255,255,255,0.08)` 弱外缘、`--radius-md` 与 `inset 0 2rpx 6rpx rgba(0,0,0,0.28)` 顶部微内影。共享 `pages/shared/form-control.wxss` 的 `.form-control.form-control-focused` 画 1px 实线玫瑰描边，并在保留内影的同时增加 `0 0 0 4rpx rgba(255,171,159,0.14)` 外柔光环；文字与 辅助色占位符在各画布色标合成表面上均 ≥4.5:1，焦点边框 ≥3:1。房间码与备注由各自 `bindfocus` / `bindblur` 切类；日期框在对应 `datePickerMounted && datePickerName === label` 时挂载同一焦点类，面板关闭后收回。默认控件声明 border-color 与 box-shadow 的 `--duration-state` 过渡，日期框的按下描边仍走 `--duration-press`，减弱动效下全部即时。绑定页空值中文占位使用 2rpx 自然字距，非空大写房间码使用 12rpx 槽位字距。
- 经期编辑症状选中态（issue #273）：文字使用暖玫瑰 `var(--aurora-pink)`，选中底为 `linear-gradient(rgba(255,171,159,0.16), rgba(255,171,159,0.16)), var(--glass-fallback)` 的 16% 玫瑰平涂叠玻璃回退，描边为 `1px solid rgba(255,171,159,0.62)`；玻璃回退保证玫瑰字在墨玉画布与控件合成表面上均 ≥4.5:1，症状 chips 不借用欢乐时光专用的 `--color-memory` 薄荷语义。
- 经期编辑三层控件（issue #273、#342）：顶层状态复用共享三等分 `.segment-control.status-options` 与 `.segment-thumb`，轨道回归墨玉 `rgba(10,27,27,0.88)`、8% 白弱边与输入槽同款内影，子项保留 radio 语义。「选填」分组标题（`.form-section-title`）使用 `var(--text-secondary)` 辅助色。经量是三等分轻玻璃块，选中为 8% 玫瑰底、45% 玫瑰边与玫瑰字，一至三枚 8rpx 静默程度点只作装饰，再点已选项仍取消。症状使用上一条的 quiet rose outline；经量与症状选中后的柔和外光（#342 收淡至 `0 0 10rpx rgba(255,171,159,0.12)`）画在各自 `::after` 并只过渡透明度。底部「保存」是本页唯一实色玫瑰主操作。
- 阴影登记（下文「Shadow / overlay 登记」段）实行区间登记制：同族同色阴影的透明度落在登记区间内即合规，区间内免逐值登记；区间外透明度或登记表外颜色由 `tests/design-token-guardrail.test.js` 的阴影注册表护栏拒绝。阴影偏移统一用 rpx，1px 发丝线保留 px。
- 次级可点入口对比度（issue #57）：可点击箭头（`.menu-arrow`、`.form-picker-arrow`、列表/入口/弹层箭头）与次要操作（重试空态、绑定页房间码、危险按钮）的文字色不弱于 `--text-secondary`，在各自实际表面（卡片/表单/sheet 合成底）上 ≥4.5:1——基准即未选中 tab `#B1C9C1` 在画布 `#0A1B1B` 上的 4.5:1；输入占位符用 `--text-placeholder`（`#B1C9C1`，与 `--text-secondary` 同档，不弱于它；issue #144），`.input-placeholder` 的字号随 input 并入 `--font-size-body-lg`。`--text-tertiary`（0.35 白）不再用于占位符，也不再用于任何可点入口。护栏：`tests/secondary-affordance-contrast.test.js`、`tests/typography-hierarchy.test.js`。
- 一次性配对欢迎条（issue #149、#215）：加入房间后首页给一次「已和 TA 连上……」说明（`.partner-welcome`），放在吸顶占位之后、周头之前的正常文档流里，固定的月份导航和状态行盖不住它。整条欢迎条可点，点按复用 `openLegendSheet` 打开图例；文案说明以后可从左上角「图例」再看，图例底部指向「设置 → 使用说明」。它两行 caption 的盒高 103.2rpx（上下 padding 13.2 + 17.2，正文行高 1.4；padding 属于整条点按区域），上下各 8rpx 外边距另计，合计 119.2rpx 作为 `computeCalendarRowHeight` 的 `showPartnerWelcome` 输入计入行高，行高仍守 44px 下限。只有日历可显示、且欢迎条经 `setData` 渲染回调确认已提交后才记为看过；骨架屏、加载失败或未绑定画面时保持待显示。欢迎条只陪第一次显示它的那次停留：同一次停留里翻月、刷新都留着；首页隐藏（切 tab、进编辑页）时，已记为看过的欢迎条收起，再回到首页不再出现，行高同时去掉它的 119.2rpx。收起发生在画面不可见时，回来时没有跳动。护栏：`tests/narrow-screen-geometry.test.js`、`tests/index-page.test.js`。
- 首页等待邀请条（issue #219）：只在 `roomRecordsSync` 的 `roomStatus === 'waiting'` 时占用与一次性欢迎条相同的文档流槽位，未知和 paired 都不显示，两者绝不同时出现。左侧两行 caption 分别是「TA 还没加入」与「发个邀请，TA 加入后你们看的是同一本日历」，右侧是原生分享按钮「发邀请」；按钮使用 10% 玫瑰淡底、32% 玫瑰描边、玫瑰字与 `--radius-full`，保留 `share-invite` 按压契约，读屏名与可见文案一致。邀请条沿用 `.partner-welcome` 的 103.2rpx 盒高、上下各 8rpx 外边距和同一个 `CALENDAR_LEDGER.firstScreenRpx.partnerWelcome` 119.2rpx 账本项，首页把 `partnerWelcome || partnerInvite` 作为 `showPartnerWelcome` 输入，不另加槽位或高度。分享卡与设置页同由 `roomShare` 生成；非等待状态隐藏胶囊转发，意外触发也只给普通卡片。创建者 waiting → paired 时撤掉邀请条，用同一一次性标记展示欢迎条，首页不再弹「TA 已加入」toast，设置页保留。
- `tabBar.borderStyle` 为 `white`（浅色发丝）。不要改成 `black`。未选中 `tabBar.color` 为 `#B1C9C1`，选中为珊瑚 `#FFAB9F`，在画布 `#0A1B1B` 上达到 4.5:1。六张底栏图标分别绘制为 108×108 PNG（#301）。首页用顶环方格日历，记录用三行圆点和横线，设置用六齿中空轮廓。实色像素（alpha≥250）与该态文字同色，三族实色墨迹面积偏差不超过 20%。选中时加粗，在 24px 和 36px 下都能靠轮廓分辨。护栏见 `tests/tab-icons.test.js` 和 `tests/tabbar-contrast.test.js`。
- 页面底色与原生窗口同为墨玉黑，固定 `.page::before` 四边为 0，静止纵向过渡，所有装饰不接收点按；历史背景占位片段已随迁移收口清除，顶栏也不绘制漂移光斑。
- 正文与关键辅助文字：记录概览、作者、备注、月份摘要、加载失败与重试、字段名和字段后果在实际合成面上不弱于 `--text-secondary`，且 ≥4.5:1。次级操作、占位字与分组标题也必须达到 4.5:1。`tests/contrast.js` 从画布读取底色及渐变两端，`tests/contrast-guardrail.test.js` 按实际表面逐层合成并分别检查静止与按压；普通内容透明，重试、错误与分段控件在需要时用 `--glass-fallback` 托底。不能用忽略半透明层的名义色值替代测量。
- `calendar-cell` 与下文日历状态表对齐 `pages/index`。经期是位于农历行（完整模式 30rpx 槽）或日期下方独立 20rpx 槽（清爽模式）的**流光丝缎**（#330），不再铺实心底条、上下 1px 边线或逐格圆帽：每格为一折交织珊瑚丝缎（主束渐变 + 两道分离辅丝 + 暖白亮边，不引入蜂蜜金 `#F4C57C`），相邻两折经 `period-fold-even` / `period-fold-odd`（`scaleY(-1)`）上下交替并在共同边界 50% 高度无缝相接，折内保留可见墨玉底；真实可见首尾以小于折峰高度的四角星收束，进行中右端渐隐开口无星点，跨周/月界平接无伪星点。完整密度使用同折纹的浅色农历避让版（弧线贴农历上下缘展开、中心留净底），农历字仍 ≥4.5:1，丝缎主轮廓在网格及调休面上 ≥3:1；清爽密度统一采用 20rpx 槽（12rpx 原槽在 320/390px 原尺寸下即使减至两道辅丝仍糊成细线），同步行高账本（154/156/116rpx）与骨架回退高度，保留字号、≥44px 行高及 390×932 完整圆盘并允许短屏自然滚动。两档都由 `tests/contrast-guardrail.test.js`、`tests/calendar-micro-labels.test.js` 与 `tests/tools/calendarJadeProof.cjs` 断言。今天在日期数字外加一枚胶囊（`todayCapsule*`），不铺整格底、不描整格边；经期中的今天同样保留这枚胶囊，丝缎只表达经期（issue #188），#272 在完整密度胶囊下沿与丝缎槽上沿留出 2rpx 深色暗缝。
- 日历微字 `.day-tag` / `.predict-mark` 字号为 `26rpx`（caption 量级）。节日是无底金字，#336 起 `.holiday-tag` 降低至正文字重 `--font-weight-body`（400）以与带 1px 描边、`500` 辅助字重的「预」清晰分辨；调休「班」仍是低调小标签；`.day-tag` 与 `.day-tag-line` 盒高 `38rpx`（大于字号，覆盖 caption 行高），避免 CJK 被裁切。清爽密度的节日/调休标签走 `--font-size-calendar-micro`（24rpx，格内下限），盒高 34rpx，日期与标记仍都放得下，不再更小（几何账本 `CALENDAR_LEDGER.infoRowRpx.tagFont` 钉住）。#272 起标签槽仅在有节日或调休时挂载，日常日期不再保留 38/34rpx 死槽；心形与「预」在完整密度紧接农历 4rpx、清爽密度紧接丝缎槽 6rpx，双标记用 6rpx 光学补偿对齐，极端组合仍守 full 159rpx、compact 154rpx、merged 116rpx 与格底 3rpx。日期格按压叠加 6% 白圆角微亮底。

主填充按钮是玫瑰底 `#FFAB9F` + 画布墨色字 `#0A1B1B`，玫瑰填充一律写 `var(--aurora-pink)`（`.btn-premium` 与首页的 `.quick-btn`、`.jump-option.active`、`.copy-recap` 由 `tests/design-token-guardrail.test.js` 钉住单一来源，`tests/filled-cta-contrast.test.js` 钉住玫瑰底墨色字 4.5:1 对比度）。各页的实色主操作共用玫瑰色。记录页欢乐时光入口与首页同类操作一致，使用薄荷描边。护栏为 deny-by-default：任何选择器的渐变填充（linear/radial/conic）与实色玫瑰字面量填充（`#FFAB9F` / `rgb(255,171,159)` / `rgba(255,171,159,1)`）都必须落在测试登记的装饰例外白名单内，新增主操作按钮写字面量玫瑰或渐变填充会被直接拒绝。两页凭证复制胶囊不属实色主按钮，88/60 契约见上文 #271 条目。不要把白字叠玫瑰写成规范。记录 tab 进行中经期的时长胶囊（`.item-duration.ongoing`）也用这一对：画布墨色字叠 92% 玫瑰底，合成在列表卡上后文字对比度 ≥4.5:1，由 `tests/contrast-guardrail.test.js` 钉住。实色主按钮（`.btn-premium`、首页经期 `.quick-btn`、`.copy-recap`）统一带 `inset 0 1px 0 rgba(255,255,255,0.30)` 顶缘微高光，柔光层静止 `0.35`、按压 `0.15`；通用主按钮与小结复制按钮使用 `var(--radius-md)`，开始导出确认的两枚按钮使用 `var(--radius-card)`；首页两个快捷入口的外框统一为 `var(--radius-card)`（24rpx）；欢乐时光 `.quick-btn.btn-ghost` 是 button-ghost 次操作，墨色实底、1.5px 薄荷描边与薄荷字都在按钮自身并随 0.95 按压缩放，宿主不再留下静止黑边，无柔光，不属于实色主按钮。复制键和重试小按钮不是主按钮。分段控件（记录分类 `.segment-option`、设置密度 `.density-option`、绑定页创建/加入 `.tab`，以及 #273 接入的经期状态 `.status-options`）共用 `pages/shared/segmented-control.wxss`：选项统一为 caption 26rpx、未选中 `rgba(255,255,255,0.72)`、`--radius-md`、88rpx 触控高度，容器选项间距统一为 10rpx；绑定页旧的 28rpx、0.6 与无圆角形态退役。容器只有两种变体：记录 tab 在画布上使用墨色回退、5.5% 淡白平涂、4rpx 内边距与 `--radius-card`；#293 起记录、绑定、设置与经期状态的轨道统一为 4rpx 内边距和 `--radius-card` 外圆角，滑块/选项为 `--radius-md` 内圆角；两等分滑块宽 `calc((100% - 18rpx) / 2)`，三等分为 `calc((100% - 28rpx) / 3)`，位移步进仍含 10rpx 选项间距。绑定和设置的卡内轨道自 #344 起回归墨玉 `rgba(10,27,27,0.45)` 底与 `1px rgba(255,255,255,0.07)` 边；设置密度轨道（`.density-control`，#345）另保留 `grid-auto-rows: minmax(44px, auto)` 以在 320px 下守住 44px 触控高度（选项自身仍维持 `min-height: 88rpx`）。欢乐时光和设置使用共享 `.segment-mint`，薄荷字配 14% 薄荷底、45% 薄荷边，按压时边线升至 58%。其余普通选中态使用玫瑰字 `#FFAB9F`，选中底与描边由轨道底层的 `.segment-thumb` 唯一承载：`rgba(255,171,159,0.14)` 底、`1px solid rgba(255,171,159,0.48)` 与 `--radius-md` 内圆角，不用实色玫瑰填充，也不叠加第二层选中框；滑块支持两等分与三等分，激活选项按压仍加深至 14% 玫瑰底与 58% 玫瑰边。绑定首次未选入口是独立的等权态：两枚 5% 薄荷底、40% 薄荷边与贝母白正文字，间距 24rpx，未展开子表单时轨道下外边距为 0，选择后恢复普通分段态。创建表单上方留 30rpx，加入表单上方留 8rpx，房间码输入提示和失败信息共用两行空间。#293 的 `.join-code-inert` 是通用 disabled 的明确例外：未满六位且非加载时以 5% 白平涂叠玻璃回退、12% 白边和次要中性字表达禁用，`opacity: 1`、无柔光且按下不变；满六位才恢复玫瑰实色主操作。

记录 tab 下拉刷新指示自 #274 起复用共享顶栏标题槽的 `.sync-pill`：下拉期间以 `status` 角色显示「正在刷新」，走与首页相同的 closed → open → leaving → closed 生命周期；分段控件下方不再插入独立 64rpx 状态行，列表几何保持不动。首页与记录页共用 `pages/shared/nav-bar.wxss` 的胶囊外观和减弱动效规则，并共用 `utils/syncPill.js` 的 1600ms 自动隐藏、进出生命周期与卸载清理；业务文案和 `autoHide` 决定仍来自 `roomRecordsSync`。

- 记录仪表盘与两页骨架（issue #258、#341）：周期概览严格三等分、共同点滴严格两等分；#341 起周期概览持续时长标题按实际取值分支动态绑定——按最近最多 6 次已完成经期中位数取值且可预测时显示「通常持续」，回退已完成记录算术均值或未同步占位时显示「平均持续」，预测说明同步写明「通常持续（按最近最多 6 次已完成记录中位数）」（无已完成时长时仍明示默认 5 天估计，不冒充历史结果）；#294 起后续各列只在数值区左缘画 `1px × 48rpx`、7% 白的居中短分隔，#328 起 68rpx 数字与 24rpx 次要「天」基线对齐且单位左间距 6rpx；loading 数字占位为 88×44rpx。收起经期月份显示 `· N 条`，展开不重复，作者并入日期行，行左右 30rpx，状态与箭头不收缩不换行。首页骨架格内缩为 8rpx 6rpx、5% 白填充，非本月透明，沿用无外框月份导航与合并日历卡，保留同亮度翻月圆钮和双快捷占位；首页首次切入真实内容时整块 `homeContentReveal` 淡入一次；记录页真实内容同样以 `.record-content-reveal` 共用 `fadeIn` 淡入一次，列表骨架只在父层 pulse，两个分段首次加载的真实新增按钮由等高 `.skeleton-cta` 哑光占位替代，不提前渲染可能变化的实色主操作（#274）。首次失败仅重试按钮自身缩放并复用主按钮柔光。#295 起两类确认零记录空态改为 1px solid 8% 白边，各带一枚 56rpx、72% 不透明度的单色内联 SVG 遮罩微心（经期为珊瑚，欢乐时光为薄荷），读屏隐藏且没有常驻动画；首次失败不渲染微心。首页与记录页共用的 `skeletonPulse` 中点谷值为 0.65，周期仍 2.4s 且只挂在父容器。
- 设置与使用说明：房间码左对齐，配对状态紧随「我的房间码」；「再发邀请」仅在等待期且已有房间码时出现，配对后不留空行。日历显示的选择项在说明之前；重新同步和导出归入「数据」，「使用说明」在版本号之前。帮助正文固定为「房间与配对」「记录经期与欢乐时光」「预测与日历标记」「数据同步与隐私」四个主题（`SETTINGS_HELP_TOPICS`），共用一块面板，每组以 30rpx 控件字重标题开头，主题之间用细线与留白分隔，末块不留额外底距；#345 起「记录经期与欢乐时光」明确说明补记过去日期的两步法（先点选该日，再点同一天、圆盘或摘要打开详情后补记）及首页底部快捷新增始终指向今天（有进行中经期时用「记结束」）；导出确认前明示全量范围与不能导入恢复，缺少任一完整集合不生成残缺备份。帮助与确认面板的遮挡协同见 `docs/motion-and-interaction.md`。
- 本月小结、预测说明与邀请图像（issue #257、#261、#265、#268、#338）：小结弹层标题固定为「本月小结」，副标题与唱片中心均展示浏览年月；复制文本首行仍由 `shareTitle` 输出「YYYY年M月小结」。盘面下方的经期和欢乐时光统计并排显示短句，窄屏可换行。读屏和复制保留完整句子。预测另起一行，下方一条细线分隔明细，明细以 `highlightItems` 的语义 `kind`、紧凑 `dateBadge` 与清爽 `summary` 分段渲染；经期徽标为暖玫瑰，#289 起欢乐时光徽标用 `var(--color-memory)` 薄荷，历史金色别名已移除，完整 `text` 继续服务读屏与复制，所有跨月并集天数、当月相交天数和本条持续天数规则不变。预测说明首句为蜂蜜金，底下用一条细线分隔依据。小结日期标签使用 5% 白底，长备注保留换行；#338 起复制区 `.recap-copy-area` 位于明细下方 24rpx（容器 `gap: 14rpx` + `margin-top: 10rpx`），按钮上方 10rpx 居中显示 `.recap-copy-scope`（`--font-size-caption`、`--font-weight-assist`、`--line-height-assist`、`--text-secondary`，在小结面板合成面上 ≥4.5:1），由 `buildMonthlyRecap` 与 `shareText` 同源派生 `copyLabel`（「复制整月小结」／部分同步「复制已知小结」）、`copyScopeHint`（如「含经期明细和欢乐时光正文」或点明单类与未同步缺项）和 `copyAriaLabel`（动作加范围），`.vinyl-details` 高度预算同步校准至 `1144rpx` 保证复制区完整显示；复制按压 0.96，失败留在原处以无图标 toast「复制失败，请重试」提示重试并防过期回调覆盖。静态邀请卡（#301）为 1000×800 PNG，墨玉底上以 31 枚刻度环绕珊瑚与薄荷交叠双心，主副标题为「美少女的日历 / 把这一份温柔，留给我们」。图上没有日期、记录、成员或房间码，不随房间变化。1024×1024 应用图标母版不入包。24 位邀请图与媒体合计分别超过 115 KiB、180 KiB，故采用 256 色 Floyd–Steinberg 误差扩散与索引蓝噪声微抖动；邀请图须 ≤95 KiB，入包媒体合计须 <200 KiB。复绘与大小检查用 `npm run assets:check`，实测值见 `CONTEXT.md`。

- 月度唱片（#312、#313、#337）。两类记录都同步后，在本月小结的三句汇总上方展示 510rpx 正方形盘面。1 日格心在正上方，按当月实际天数顺时针排布，每一天显示正向原生日号。中心用原生文字标出浏览月、年。交织盘面由珊瑚、薄荷和贝母色丝线绘成；#337 起将盘心织线底圆与 31 道经线透明度降低约三分之一（底圆 0.14/0.09、丝线 0.34 ± 0.067），给中心年月留净底，唱片就绪时副标题在年月旁追加「 · 点或拖刻度选日」（部分同步或画布降级时不追加，且不改动 `monthlyRecap.subtitle`）。小结面板上限为 86vh，明细区预留标题、盘面、统计、浏览与复制的空间，短屏可滚动外层。珊瑚弧表示当月经期覆盖并集，月末和月初之间留缝，进行中在今天以空心端点收尾，结束日期不详只标已知起点。薄荷心每个有欢乐时光的日期仅绘一颗锚点（`r=295`），#349 起当日有 2 条及以上时，在心形内侧径向位（`r=246`）以纯 Canvas 矢量路径（零 `fillText`/`strokeText`）绘制正立计数胶囊：`#0A1B1B` 墨玉底、`#9DE2CF` 薄荷细边与 `#E3F3EB` 贝母白矢量数字（`2`–`9`，超过 9 标 `9+`，文字对比度 15.42:1），汇总仍逐条计数。外层沟槽随覆盖分段变化，内层随当日条数变化，两层的明暗都由浏览年月确定。预测只留在文字里。画布不可用或任一集合未同步时直接阅读文字，明细与复制的口径不变。贝母白指针指向选中日，点刻度或拖动到多条日期时落至该日第 1 条明细，点上一条、下一条沿同日次序（「第 1 次」「第 2 次」…，无正文统一标「未写正文」）逐条高亮当前行（`.vinyl-details .vinyl-current`）以 7% 贝母底、`--radius-sm` 圆角、左侧 `::before` 4rpx 短竖线和 `--font-weight-assist` 贝母字强调（基础 `.recap-highlight` 维持 `--font-weight-body`）。空日显示「无记录」，清除选中行。原生翻页键可用态保留 `1px solid var(--glass-border)` 弱描边，首条左侧写「已是首条」、末条右侧写「已是末条」并同步读屏名；禁用态覆盖微信原生 `button[disabled]:not([type])` 亮灰底，改用透明底、透明边、`opacity: 1` 与 `--text-secondary`（≥4.5:1）且无按压，空日可从下一条回到列表首条，零条月份隐藏空翻页键仅保留居中状态句。中间显示日号和序号，读屏名包含对应明细。明细列表可独立滚动，无画布时仍保留逐条阅读和复制。

- 选择月份与已配对当日详情（#291、#351、#352）：选月面板不再渲染可见的「年份」「月份」小标题，但月份 `radiogroup` 与年份步进读屏名不变；真实当月圆点距按钮底边 10rpx，月份文字上移 2rpx。当日详情在首行内联展示元信息，不另画底部作者行：同日多条欢乐时光无论房间是否配对均在首行追加等宽 `.detail-sequence`（「第 N 次」，继承 `.memory-detail .detail-title` 的薄荷色 `var(--color-memory)`），已配对房间再以次要中性白 `.detail-author` 并入作者（「经期 · 我记的」「欢乐时光 · 第 1 次 · TA 记的」）；无正文时统一用 `.detail-main-empty`（caption 次要色）展示「未写正文」，完整读屏摘要不变。今天与过去日期的当日面板（空日与详情模式）在经期动作与「记欢乐时光 / 补记欢乐时光」旁并列提供薄荷语义的「快速记一次」（`.sheet-action.sheet-action-quick-memory`：14% 薄荷底、45% 薄荷边、`var(--color-memory)` 控件字重标题与 `var(--aurora-bg)` 图标盘，空日模式不带右折角；详情模式 `.compact-actions` 允许换行 `flex: 1 1 260rpx`），未来日期保持无新增入口。当日详情仅欢乐时光行拆分为 `.day-detail-memory-item` 双热区：左侧 `.detail-row-main.memory-detail` 点击进编辑页，右侧独立快捷删除键 `.detail-delete-btn`（`min-width/height: max(88rpx, 44px)`，320–430px 实测 ≥44px 且与编辑区互不串扰，内嵌 34rpx `var(--color-danger)` 矢量垃圾桶遮罩图标，带含日期/同日次序/摘要或「未写正文」/作者的独立 `deleteAriaLabel`）拉起首页顶层应用内删除确认层（`.home-confirmation-sheet`，`z-index: 66`）；经期行保持整行点进编辑页，无行内删除按钮。

元数据金 `#F4C57C` 只表示下次可能开始的日子（「预」）和节日文字，以及已登记的预测与确定性元数据（同步状态点、预测日期、详情里的预测与节日标题）。调休「班」不用金。当日详情里经期标签用玫瑰 `#FFAB9F`，欢乐时光标签用薄荷 `#9DE2CF`。实色金一律 `var(--aurora-gold)`。节日是无底金字：不铺整格金底，也不铺金底胶囊。预测说明仅结论用金，解释和风险提示使用中性色。玫瑰 → 金的 135deg 渐变曾是 CTA 误用形态，已随 issue #55 退役：`--gradient-gold` token 已从 `app.wxss` 删除，任何页面不得再引用（design-token 护栏强制）。玫瑰 → 薰衣草的 `--gradient-pink` 同样无屏上引用，已随 issue #59 一并退役；渐变填充不再以 token 形式提供。首页金色只允许落在白名单规则上（`.predict-mark`、「预」的强调光晕 `.calendar-days.calendar-emphasis-predict-a .predict-mark::after` 与 `-predict-b` 那一条（issue #165）、`.predict-date`、`.home-status-countdown`、`.prediction-summary`、`.prediction-hero`、`.holiday-tag`、`.sync-dot`、`.detail-meaning.predict`、`.detail-meaning.holiday`、`.detail-meaning.predict .detail-meaning-title`、`.detail-meaning.holiday .detail-meaning-title`），由 `tests/design-token-guardrail.test.js` 的金语义白名单钉住。页面 WXSS 不得再出现 `#F4C57C` 字面量。金的 rgba 只留给描边或辉光（「预」的描边与强调光晕），不铺节日标签底。当日详情里，可点记录行右端带与记录 tab 同款的「›」并保留按压；含义说明块无描边、不带「›」，与记录行区分（issue #216）。同步点没有光晕。

不安装、不覆盖成外部品牌设计系统。系统名仍是 月刻 · 墨玉。

## Overview

月刻 · 墨玉服务于两个人共同查看和记录的日常。日期、色带、心形和「预」是辨认信息的第一依据，颜色只作辅助。深色背景不承载额外图案，开启减弱动效时亮度和位置变化不能成为理解状态的必要条件。

## Colors

主操作与经期使用珊瑚 #FFAB9F，欢乐时光用薄荷 #9DE2CF，预测、节日及既有确定性元数据用蜂蜜金 #F4C57C。正文 `--text-primary` 是贝母白 #E3F3EB；辅助字 `--text-secondary` 与占位 `--text-placeholder` 是 #B1C9C1。
原生窗口、底栏、首帧与主操作文字共用墨玉黑 #0A1B1B。`--glass-fallback` 也是这个不透明底色；吸顶导航只在支持模糊时叠 92% 至 88% 的墨玉渐变。无模糊仍可阅读。
Warning red: #F97373 — 唯一警示色，语义与形态见下文「警示红语义」。
成功/完成态（如绑定成功 `.bound-status`）用主色玫瑰 #FFAB9F 表达，不用薄荷色表示成功。全部 WXSS 的 hex 颜色必须落在本文件登记的色板内，由 `tests/design-token-guardrail.test.js` 护栏。
画布 `.page::before` 从上部 `--aurora-mid` (#143A32) 过渡到 `--aurora-bg` (#0A1B1B)，底部收至 `--aurora-bg2` (#091B1B)。旧名称只为兼容首页和素材工具，应用没有第二套主题。
Shadow / overlay 登记：日历网格不加投影，行末 1px 采用 8% 白色分隔线；墨色输入槽微内影 `inset 0 2rpx 6rpx rgba(0,0,0,0.28)`；浮层小投影 `rgba(0,0,0,0.12–0.15)`；首页底部 sheet 上缘投影 `rgba(0,0,0,0.34)`；旧紫墨近景阴影与编辑返回键字阴影已退役；共享面板遮罩（#302）默认用不透明的 `--glass-fallback`（`#0A1B1B`），支持背景模糊时以 `rgba(10,27,27,0.88)` 配 `blur(8px)`。本月小结和开始导出确认使用不透明的 `--aurora-mid`。导出确认两侧各留 34rpx，主次按钮高至少 94rpx，取消用薄荷描边，其他确认保留共享几何。其余底部面板在 `.day-action-sheet` 上绘制 `linear-gradient(160deg, var(--aurora-mid), var(--aurora-bg) 45%, var(--aurora-bg2))`，底色不透明，选月只单独调整高度与底距；inset 顶线高光 `rgba(255,255,255,0.08–0.32)`（实色玫瑰主按钮固定为 `inset 0 1px 0 rgba(255,255,255,0.30)`）；辉光阴影随主色走——玫瑰 `rgba(255,171,159,0.1–0.45)`、薄荷 `rgba(157,226,207,0.28–0.32)`、金 `rgba(244,197,124,0.3–0.5)`、警示红 `rgba(249,115,115,0.38)`（区间保留，现在没有控件用）。辉光只在这几处：可点主操作的按压柔光（画在 `::before` 柔光层上：通用主按钮、首页主快捷按钮与本月小结复制按钮静止 `0.35`、按压 `0.15`，两页凭证复制胶囊不挂柔光，issue #166 / #269）；输入槽焦点玫瑰光环 `0 0 0 4rpx rgba(255,171,159,0.14)`；选中态的静态玫瑰光（选月面板当前月 `.jump-option::after` 0.18，以及经期编辑页选中的状态、经量和症状芯片这一控件族：实际独立的 0.12 弱辉光伪元素只有 `.flow-chip::after` 与 `.symptom-chip::after`（`0 0 10rpx rgba(255,171,159,0.12)`，#342 收淡），两者都只过渡伪元素透明度；状态分段自身由 `.segment-thumb` 承载，不另加芯片光晕）；当日详情的色带与爱心沿用日历标记，辅助图形不发光、不参与读屏；#271 双琉璃心外圈与涟漪使用 `0 0 24rpx rgba(255,171,159,0.14)`。欢乐时光列表的 `.memory-heart` 使用薄荷切面心，无文字阴影，明暗来自上下两块裁切色面。除此之外不可点元素不再发光：月份导航没有玫瑰投影，同步点没有光晕。

### 语义 token（issue #245）

本表登记的颜色与页面节奏角色在使用处只引用 `app.wxss` 的对应 token；改一个语义层级只改对应定义。三种实色的 hex 字面量只能出现在 `app.wxss` 的 `page` token 定义块，其他 WXSS 一律写 `var(...)`。`DESIGN.md` 的色板登记与 `app.json` 的原生配置不是 WXSS 使用处；红族与薄荷族的 rgba 描边、平涂和辉光仍按「Shadow / overlay 登记」保留。

| 类别 | token | 值 | 角色 |
|---|---|---|---|
| 颜色 | `--color-danger` | `#F97373` | 危险操作、确认危险键、绑定页错误条与字段错误的文字 |
| 颜色 | `--color-memory` | `#9DE2CF` | 欢乐时光心形、统计、详情标题和首页次操作 |
| 颜色 | `--text-on-accent` | `#0A1B1B` | 玫瑰实色主按钮、选中芯片与强调胶囊上的文字 |
| 留白 | `--space-page-gutter` | `24rpx` | 首页内容、吸顶区与骨架，以及记录、设置、编辑页的左右页边距 |
| 留白 | `--space-page-first-block` | `24rpx` | 记录分段控件、设置与编辑页首块离顶栏的距离 |
| 留白 | `--space-page-block-gap` | `20rpx` | 同页块间距：分段控件与第一块、卡片与按钮、月份卡、编辑表单与保存按钮 |
| 留白 | `--space-page-row-inset` | `30rpx` | 列表行、菜单行、月份卡头、密度控件与房间码操作的左右内边距或等量缩进 |
| 留白 | `--space-settings-group-gap` | `28rpx` | 设置页带组标题的分组间距 |

issue #260 的色值收口同时约束文字和描边：页面与共享 WXSS 的裸 `#FFAB9F` 一律写 `var(--aurora-pink)`，仅根 token 定义保留 hex；普通文字不再使用裸 `#fff`，绑定页、首页与记录页真实存在的三处均归到 0.92 强调档。`tests/design-token-guardrail.test.js` 对玫瑰文字/描边和纯白文字执行 deny-by-default，已核实无引用的死选择器与未消费属性不保留。

Removed from original: neon green, hot pink, cyan, bright gold. Too aggressive for a wellness app.

## 绑定页紫域试点：结论「不推广」（issue #86-#89 → #104）

绑定页与其他页面共用同一套墨玉角色。#86–#89 的独立紫粉试点已于 #104 退役，不恢复页面级色板。

启动双心（#314）：`pages/shared/brand-hearts.wxml` 用内联 SVG 画出珊瑚与薄荷两束交叠的丝线，各用四条轮廓在心尖汇合。外围贝母色长短刻度只呼应日期圆盘，不表示进度。未绑定首页 `.no-room-icon` 显示该模板。绑定页 `.hero-icon` 只复用模板中的回声与涟漪，常驻图与信笺、已配对设置页共用透明的 `images/brand-ribbon.png`。同源的邀请卡与图标用 `tests/tools/jadeRibbon.cjs` 绘制，两侧丝带穿过刻度，缩图额外加粗刻度。整组 `aria-hidden="true"`、不拦点。小尺寸配对标记保留 44×40rpx 槽位，两束分别合为一道加粗轮廓，不带刻度、反光或动画。绑定页保留 `heroIn` 无回弹入场，首页只在大徽章容器保留既有 `pulse`；外圈及涟漪柔光为 `0 0 24rpx rgba(255,171,159,0.14)`。成功标题 `.bound-status` 使用珊瑚色，在墨玉底上 ≥4.5:1。相关行为、对比度与减弱动效由 `tests/bind-room-flow.test.js`、`tests/contrast-guardrail.test.js` 与 `tests/motion-performance.test.js` 持续护栏。

未选择绑定方式时两个入口等权且双心高 `586rpx`；#344 起选择建房（以及已绑定、校验失败或解绑恢复态）时双心收小至 `280rpx`，选择加入时双心以 `360rpx` 为基准（短屏先收紧顶部留白再缩图），且错误提示切换时双心高度、输入框与提交按钮零跳动。输入房间码时，位数以 `status` 朗读，原生键盘按 140rpx 换算像素为提交行留白。提交期间锁定入口与输入，失败后保留原码。成员冲突由用户明确确认解绑，改码时撤下旧冲突提示。重复校验不另发请求。

启动首屏校验中（issue #115）：第一次房间校验出结果前默认只渲染品牌心，`heroIn` 0.6s 入场保持不变；issue #220 起，校验持续约 800ms 后才在心形下方加一行「正在打开日历…」，校验完成即撤掉，更快完成时不出现；不渲染创建/加入卡、已绑定卡和错误条。已绑定则继续只留心并进入首页，只有跳转失败才露出已绑定卡和「进入应用」。未绑定或校验失败时，心下面的大标题和说明与卡片（失败时连同错误条和「重试」）同一刻用 `bindReveal` 显现：透明度 0→1，自 `translateY(16rpx)` 回到 0，时长 `var(--duration-enter)`，曲线 `var(--ease-out)`；大标题和说明自 issue #167 起加入这次显现，不再在卡片淡入时先硬切出来。减弱动效下这次显现立即出现，无位移、无淡入。再次 `onShow` 或点「重试」不回到只留心的校验中。

建好房间（issue #167、#271）：创建成功是真正存下的绑定，这一刻给一次回应。副心回声 `.brand-heart-secondary-echo` 与外圈 `.brand-heart-ring-echo` 向外轻漾一次（`heroBloom`：透明度 0.6→0、放大到 1.6 倍，`var(--duration-emphasis)`、`var(--ease-out)`）；两层平时和播完都透明，减弱动效下 `animation: none` 并保持静止透明。已绑定卡换下创建表单时用同一个 `bindReveal` 显现（`.premium-card.bound-reveal`），外层 `.bind-reveal` 早已播完，两段不叠加。卡里的主次和分享不变：「发给 TA」仍是唯一主按钮，「进入应用」是幽灵次按钮（issue #149）。记号是 `justCreated`：创建失败不漾开；之后再次 `onShow` 校验清掉它（R8 分享返回的那一次保留建房卡且不自动跳转，下一次显示才恢复），涟漪和卡片显现都不重播，徽章本身的 `heroIn` 也不重播。加入房间成功不弹 toast，直接进首页，由首页一次性配对欢迎条接着说明（issue #149、#211），绑定页不再加动效。护栏：`tests/bind-room-flow.test.js`、`tests/motion-performance.test.js`。

已绑定卡的主次（#149、#271、#314）：刚创建房间时「发给 TA」（原生分享按钮，整宽珊瑚实底）是唯一主操作；「进入应用」是幽灵次按钮 `.btn-ghost`，透明底、1.5px 珊瑚描边、珊瑚字，与主按钮同为整宽和 `--radius-md`，上下 12px 内边距与 88rpx 最小高度并存，320px 宽下触控高度仍 ≥44px；按下缩到 0.95，无投影，减弱动效下无过渡。刚创建后点它而跳转失败，主次不变。分享返回仅在原房间仍等待配对时保留邀请和恢复数量；已配对、状态未知或换房时改以「进入应用」为主操作。已有房间跳转失败也由同一主操作兜底。护栏：`tests/bind-room-flow.test.js`、`tests/secondary-affordance-contrast.test.js`、`tests/narrow-screen-geometry.test.js`。

#271、#344 跨页凭证契约：绑定与设置共用 `pages/shared/room-code.wxss` 的 `.room-credential-ticket` 墨玉内凹票根（`rgba(10,27,27,0.52)`、20% 玫瑰细边、`inset 0 2rpx 6rpx rgba(0,0,0,0.28)`），房间码左对齐。两处 `.copy-btn` 均为 88rpx 透明触控热区，内部 `.copy-btn-surface` 为 60rpx 高、`padding: 0 28rpx`、14% 玫瑰淡底、45% 玫瑰描边、暖玫瑰字与 `--radius-full` 的修长胶囊；外层、内层和 `::before` 全部 `box-shadow: none`，按压只缩放，不再登记实色填充或柔光层。玫瑰字在票根与淡底实际合成面上 ≥4.5:1，由 `tests/secondary-affordance-contrast.test.js` 钉住。

## Typography

System font stack for zero-bloat + excellent CJK rendering;中文继承 `app.wxss` 的 `-apple-system, BlinkMacSystemFont, 'Helvetica Neue', 'PingFang SC', sans-serif`，不声明 `@font-face`、不引入外部字体（`tests/typography-hierarchy.test.js` 护栏）。Sizes, weights and line heights come only from the shared roles below; frontmatter `typography` carries the same values as nominal px at the 375px design width (×2 = the rpx token). Week headers keep natural letter-spacing and do not add tracking. Calendar holiday tags and 「预」 stay at caption scale: `.day-tag` / `.predict-mark` are `26rpx`, and the holiday/workday `.day-tag` box is `38rpx` tall so CJK glyphs are not clipped; in the compact density the `.day-tag` drops to the `24rpx` micro role in a `34rpx` box (see 日历微字 above).

首页月份标题层级：年份 `.month-year` 使用 34rpx、500 字重与 72% 白；`.month-title` 走 `--font-size-month-title`（44rpx）与 `--font-weight-title`（700），使用 `--letter-spacing-display` 并以等值 `text-indent` 补偿居中尾白；明显高于各页共享导航标题 `.nav-title`（`--font-size-title` 38rpx / 同一标题字重 700）。层级差来自字号（≥6rpx），不来自更重的 800。`line-height: var(--line-height-title)`（1.2）+ `white-space: nowrap` 保证单行完整显示，最坏文案「2026年12月」在 750rpx 视口的月份导航行内不溢出。年月数字走 `tabular-nums`；#272 将月份触发器 `.month-title-trigger` 与骨架同形槽固定为 300rpx；#290 起静止态背景与描边透明，仅按压时浮现 14% 玫瑰底并缩放至 0.97；#336 起月份触发器、左右翻月与内嵌「今」统一以 `max(88rpx, 44px)` 守住 320px 下的实际 44px 触控高度，`.nav-btn` 由透明热区包 88×88rpx 正圆 `.nav-btn-surface`，`.month-nav` 取消内侧 24rpx 留白（`padding: 12rpx 0rpx`，左右箭头贴齐 `0`，内嵌「今」置 `right: 100rpx`）。左右翻月和非当月「今」字热区绝对定位，不占标题布局槽；320–430px 下月份胶囊中心仍严格落在屏幕中轴，最坏文案「2026年12月」留在胶囊内，标题、「今」与下一月热区互不重叠并保留 ≥5px 间隔。非当月「今」字为 88rpx × `max(88rpx, 44px)` 透明热区包 56rpx 高玫瑰细框淡底胶囊，读屏名「回到今天」，复用原跳回与今日光晕；独立 88rpx 通栏退役，吸顶与日历行高不再随月份切换改变。层级差、单行、宽度账本与稳宽由 `tests/typography-hierarchy.test.js`、`tests/narrow-screen-geometry.test.js` 与 `npm run test:hit` 钉住。

caption 家族行高策略：流式说明文字（`.form-hint`、`.symptom-group-label`、`.settings-group-title`、`.room-code-label`）统一 `line-height: var(--line-height-assist)`（1.4）与 `font-weight: var(--font-weight-assist)`（500）；单行控件（`.copy-btn`）以盒高居中——盒高 88rpx flex 居中，不另设文字行高。图例符号复用日历格标记类，不另设 `.legend-symbol`。六族统一走 `--font-size-caption`（26rpx），由 `tests/typography-hierarchy.test.js` 钉住。

首页九组「标题 + 说明」（弹层标题、未绑定、等待邀请、当日空态、标记含义、记录详情、图例、预测说明、本月小结）共用 `pages/shared/text-pair.wxss` 的 `.text-pair-title` / `.text-pair-desc` 两个结构角色，只收敛共同的块级显示；各类原来的字号、字重、行高、颜色、间距与换行策略继续由 `.sheet-title`、`.legend-text` 等修饰类承载，不改视觉。

记录 tab 空态、首页空态引导与当日详情空态（含未来日期）共用 `pages/shared/empty-state.wxss` 的 `.empty-state` 结构；#295 起首页两处保留 1px solid 8% 白边，记录页空态在墨玉底上不加外框，不使用虚线。`.record-empty`、`.empty-guide`、`.day-detail-empty` 仍保留各自的 padding、颜色、字号、圆角与布局；确认零记录的两个记录分段另挂上述 56rpx 微心，加载失败与首次加载不挂。

信息性文字下限：日历格内微字（农历、经期/欢乐时光标记、预测徽标）不小于 `24rpx`；日历格外 caption（统计标签、同步状态、说明文字）不小于 `26rpx`。低于下限的诉求靠缩短文案或调整布局吸收，不缩小字号。

### 共享文字透明度角色（issue #246）

正文与辅助角色优先使用上文的贝母白和青灰实色。下表只约束按场景迁移中的中性白透明度，距离相等时取高档，在合成面上未达标先加深底色，再提高前景对比。

| 透明度 | 角色 | 使用边界 |
|---|---|---|
| `0.92` | 强调 | 弹层标题、输入文字、日期和关键数字 |
| `0.85` | 正文 | 列表正文与常规内容 |
| `0.72` | 辅助 | 说明文字、辅助操作和次级信息 |
| `0.6` | 次要 | 格内低优先信息；仍须按实际表面通过所需对比度 |
| `0.35` | 仅装饰 | `--text-tertiary` 装饰用途；不得承载必须阅读的文字、占位符或可点入口 |

日历格内角色保持独立：普通日期数字为 0.92，农历、节日农历和调休标签均为 0.72；今天、经期、欢乐时光、预测和节日语义色不套中性白阶梯。组件的禁用、按压和动效整体 `opacity` 仍由交互规则管理，不属于这张文字颜色表。

### 共享字号角色（issue #53，`app.wxss` token 为唯一来源）

frontmatter 的 `typography` 与下表同值，写成 375px 设计宽下的名义 px（×2 即 rpx，和 spacing 一样），不是另一套目标值；实现层全部走下表 rpx 角色 token。页面 WXSS 的 `font-size` 只允许 `var(--font-size-*)`；例外必须登记在 `tests/typography-roles.test.js` 的 `TYPOGRAPHY_EXCEPTIONS`（glyph = 箭头/emoji/标记字形，尺寸随容器几何；display = 展示型大数字/大字，单点登记）。

| token | 值 | 角色 | 典型使用 |
|---|---|---|---|
| `--font-size-month-title` | `44rpx` | 首页月份大标题（高于全局导航一级） | `.month-title` |
| `--font-size-title` | `38rpx` | 标题 | `.nav-title`、`.sheet-title`、`.no-room-title` |
| `--font-size-body-lg` | `34rpx` | 正文大号、输入文字 | `.prediction-summary`、`.jump-year-value`、`.bound-status`、`.form-input`、`.form-picker`、`.input-placeholder` |
| `--font-size-body` | `30rpx` | 正文、按钮 | 列表主行、`.month-header-text`（欢乐时光月份卡头，issue #108）、`.menu-text`、`.empty-state`、`.btn-premium`、`.btn-danger` |
| `--font-size-caption` | `26rpx` | caption（页面外下限） | 说明/标签/统计文字、`.day-tag`、`.predict-mark`、`.form-label`、流量/症状 chips、`.copy-btn`、`.month-toggle`（月份卡「展开/收起」，issue #109）、三页分段选项（`.tab` / `.segment-option` / `.density-option`，issue #233）等次级小操作 |
| `--font-size-calendar-date` | `30rpx` | 日历日期（full 密度） | `.day-num` |
| `--font-size-calendar-date-compact` | `32rpx` | 日历日期（compact 密度）、同年相邻记录日号 | `.calendar-density-compact .day-num`、`.review-date:first-child` |
| `--font-size-calendar-micro` | `24rpx` | 日历格内微字（下限） | `.day-lunar`、`.memory-mark`、`.memory-count`（同日次数等宽微数字）、清爽密度的 `.day-tag` |

issue #247 起 button 并入 body（30rpx），input 并入 body-lg（34rpx），不再保留 `--font-size-button` / `--font-size-input`；sheet 确认、复制等小操作文字仍按正文/caption 角色。glyph/display 例外清单仅保留心形等装饰字形、`.hero-title` 56rpx 与 `.code-input` 40rpx 等单点。issue #266 的折角、叉号与加号全部改走共享矢量尺寸，不再登记裸字符字号例外。展示型大字不是阅读文字，新增例外必须先登记。房间码默认使用 `--font-size-title`，已配对的设置页使用 `--font-size-body-lg` 34rpx，给右侧双心徽章留出空间。

issue #247 静态几何判定后保留旧值的例外如下；它们不扩成新的角色 token，也不改变日历格内字号：

| 选择器 | 保留值 | 原拟新角色 | 几何原因 |
|---|---|---|---|
| `.home-status-text` | `32rpx` | body-lg 34rpx | 最长推迟句连同行尾在 750rpx 账本中需 731.2rpx，超过 702rpx 可用宽，保持单行与 88rpx 吸顶状态行。 |
| `.quick-text` | `28rpx` | body 30rpx | 「经期第 120 天 ·」需约 249rpx，超过半栏文字列约 236.3rpx；新值会把既定两行折成三行并超出 104rpx 按钮账本。 |

标签空间不足时缩短文案，不缩字号；除此之外，新阶梯的页面文字不通过省略或裁切吸收宽度。R9 的微信字体放大观察与后续选择属于运行态判定，不以这份静态账本预判。

### 共享文字字重、行高与字距（issue #62）

字号仍只来自上一节的 `--font-size-*`。字重、阅读行高和字距的数值只写在 `app.wxss` 下列 token；页面引用 `var(--…)`，不另写 400/500/600/700 或同义字距。文字角色不保留 800。无单位行高只能是下表四档，不写 1.25 这类近似值；rpx 盒高行高（按钮、输入框、日历格槽位）和图形符号的 `1` 不算阅读行高（issue #164）。

| token | 值 | 角色 |
|---|---|---|
| `--font-weight-body` | `400` | 正文、正文大号、输入文字、节日无底金字（`.holiday-tag`） |
| `--font-weight-assist` | `500` | 辅助说明、农历、调休与预测「预」文字 |
| `--font-weight-control` | `600` | 普通日历日期、主按钮与其他关键控件 |
| `--font-weight-title` | `700` | 月份标题、导航/页面标题 |
| `--line-height-body` | `1.6` | 流式正文 |
| `--line-height-assist` | `1.4` | 流式辅助说明、单行列表日期与表单选择框 |
| `--line-height-title` | `1.2` | 标题与单行标签：月份、使用说明和绑定页标题，同步胶囊文字，弹层动作与图例的标题行 |
| `--line-height-snug` | `1.32` | 首页双行快捷文案与多行弹层标题（issue #266） |
| `--letter-spacing-assist` | `1rpx` | 有水平余量的流式辅助说明 |
| `--letter-spacing-display` | `1rpx` | 大号粗体标题防粘连字距；居中标题以等值 text-indent 补偿尾白 |
| `--letter-spacing-control-sm` | `0.5rpx` | 小号加粗分段控件微字距；居中控件以等值 text-indent 补偿尾白 |
| `--letter-spacing-room-code` | `6rpx` | 房间码展示串，逐字核对，不是辅助说明字距 |
| `--letter-spacing-code-input` | `12rpx` | 6 位房间码输入，逐字槽位，不是辅助说明字距 |

今天（`.day-cell.today .day-num`）复用 `--font-weight-title`（700），作为相对普通日期 600 的语义强调；等宽数字仍由 `.day-num` 的 `tabular-nums` 继承。不另设第五档字重。

统计数字 `.cycle-num` 采用 68rpx 与 `--font-weight-body` 400，行槽为 86rpx 高，单位与数字基线对齐。日数 `.day-num` 和统计数字用 `--font-numeric`：本地 Times New Roman，缺字依次回退到 Menlo、Consolas、monospace。禁用字偶间距，启用等宽数字，不加载网络字体。

等宽数字（`font-variant-numeric: tabular-nums`）用在三类文字上：日历日期、统计数字和房间码；翻月就换数字的行（月份标题、状态行、本月小结、弹层副标题、选月年份）；成列扫读的数字（记录列表的日期、时长胶囊、欢乐时光月份卡头）。数字变了不改字宽，也不推动后面的字（issue #164）。登记表是 `tests/typography-roles.test.js` 的 `TABULAR_NUMERIC`；房间码输入框是原生输入控件，不在表里。

房间码在设置页与绑定页共用 `pages/shared/room-code.wxss` 的 `.room-code-value`：标题档 `--font-size-title`、主文字色 `var(--text-primary)`、控件字重 600、`tabular-nums` 与 `--letter-spacing-room-code`，不可点所以不用玫瑰色。设置页已配对时，六位房间码与双心并排，用 `--font-size-body-lg` 和 `--letter-spacing-display` 让复制按钮留在同一行。无码占位 `.room-code-value.muted` 回到正文 400，字距复位为 0。`.code-input` 是输入文字，字重 400，字距只用 `--letter-spacing-code-input`。它的盒高和行高都是 88rpx，纵向 padding 为 0，六位码在框内完整可见并水平居中；输入框通栏，与上方说明和下方主按钮对齐。占位符走同一行高。

流式辅助说明在有水平余量时使用 `--letter-spacing-assist`。格内农历、节日/调休/预测文字、单字周标题、按钮标签和非 display 标题保持自然字距，不靠加字距或缩小字号制造轻盈；`.month-title`、`.nav-title` 等 display 标题仍按上文使用 `--letter-spacing-display` 并补偿居中尾白。胶囊盒高和日历格留白不在本角色表里改。完整密度的格内农历只显示日名，农历初一显示月名（含闰月，如「闰四月」）；完整农历字符串留在日历格无障碍名称和日详情副标题。格内仍单行、不用省略号。清爽密度不显示农历。

字形例外：`.sheet-action-icon` 的心形保留既有装饰字重，避免被文字角色改写；步进折角、关闭叉号与加号自 issue #266 起均为共享矢量，不再是字形例外。经期记录动作的图标不是字形，是图例的单日色带样本（见「借入规则」的图例段）。图例样本复用格内的 `.day-tag`、`.predict-mark`、`.memory-mark`、`.day-num` 与 `.period-band`，这些状态字走各自已有的辅助字重，不另设图例符号盒。

## Components

### 2026-11-27 内容优先精修（#276）

- 首页状态行仍为同一行、同一 32rpx 字号与 88rpx 高度，只把关键日期／天数拆成 `homeStatus.segments`，强调段使用 92% 中性白与标题字重；完整 `text` 和 `ariaLabel` 不受视觉分段影响，未同步集合不显示任何部分预测强调。
- 记录与设置依靠标题、行距和细分隔组织内容，统计区不投影；`.premium-card` / `.quiet-card` / `.glass-surface` 只保留模板所需的布局和裁切。组与组之间不绘制玻璃、棱镜、外框或光晕。空态与加载骨架使用同一底面。
- 欢乐时光编辑页空白书写区仍保留 280rpx 下限，并由 `utils/memoryEditorLayout.js` 根据真实窗口、导航、安全区、固定槽位与 `isEdit` 区分计算 `noteMinHeightPx`：新建维持既有满屏余量高度，编辑已有记录额外扣除 `.delete-zone` 与可选 `.record-author` 占高，使 320–430px 下短记录首屏同时露出顶部「改日期」与底部「删除此记录」；textarea 继续 `auto-height`，长文不被视口高度截断，固定底栏仅留保存按钮。输入读屏名为「欢乐时光内容」。
- 图例行不再绘制第二层圆角行卡，只保留 20rpx 0 的行内留白和 6% 白细分隔；所有样本、符号、含义和 calendar density 类不变。使用说明主题标题使用正文尺寸与控件字重，各主题共享面板底色，主题间用细线分隔，不引入手风琴或新导航。
- 已配对首页标题前的 `brandPairMark` 占 44×40rpx，用一粗一细两组尺寸分别适配顶栏与启动页。顶栏只保留珊瑚、薄荷各一道加粗轮廓，省去刻度与反光。双心本身不参与读屏，标题朗读追加「已与 TA 共享」。等待、未配对、未知或未绑定时不显示；同步胶囊挂载时替换整个标题组，保留标题居中补偿与点击区域。

普通文字、列表、骨架和统计区不模糊，不绘制高光外框。按钮的按压柔光只属于可操作状态，加载和禁用都不缩放。

Primary fill (`.btn-premium`): rose `#FFAB9F` fill, label `#0A1B1B`; both credential-ticket copy capsules use the separate glow-free #271 contract above. Ghost / outline includes the bind page's secondary 「进入应用」: transparent, rose border and rose label on ink. 首页的 「记欢乐时光」虽沿用 `.btn-ghost` 类，实际按 #255 登记为按钮自身的 `#0A1B1B` 墨色实底、薄荷描边与薄荷字，外框是 `--radius-card`（24rpx）而非透明胶囊；墨色底随 0.95 按压缩放，半栏尺寸、最小触控高度与内边距仍沿用 `.quick-btn` 几何。

Prediction metadata and period tag chips stay compact and low-noise. Interactive chips need at least a 44px touch target; selected treatment follows each registered family rather than forcing every chip onto a solid rose block. In the Period editor, the status track uses the shared rose-glass thumb, flow uses quiet 8% rose blocks, and symptoms use 16% rose over the glass fallback with rose type (see #273 below). 记录 tab 的只读经量与症状标签自 #294 起统一为 `--radius-sm`（12rpx）且 `border: 0`：经量 `.item-tag.flow` 用 12% 玫瑰平涂与暖玫瑰字，症状用 7% 白平涂与次要中性白字；两者不再沿用可点芯片的胶囊描边。右侧进行中时长胶囊 `.item-duration.ongoing` 仍用 92% 玫瑰实底与墨色字。Calendar cell states are listed under 借入规则; a visual mark still means only one thing.

记录 tab 的经期分段（issue #187、#274）按「年份标题 → 月份分组 → 经期行」排列；只显示有记录的年月。年份收起时整行提供至少 88rpx 高的触控区，展开后与首个月份并排，两项分别点按。读屏名包含年份与展开状态。年／月默认全部展开，选择仅保留在页面内存；收起年份不改月份选择，保存成功同时展开目标年和月。#274 起年份与月份卡头右侧统一使用 24rpx 几何下折角，不再显示裸「展开／收起」文字；记录行保持在双层 `0fr → 1fr` 网格内挂载，收起时退出读屏与指针命中，动画规则见动效文档。经期行保留日期范围、状态、时长、作者、经量、症状及单行备注。每条记录的月尺按开始月实际日数等分，#340 起无覆盖刻度（`.period-ruler::before`）改用低亮中性灰绿（`var(--text-secondary)` 叠 `0.28` 不透明度，不再使用薄荷色），珊瑚高刻度（`::after`）表示当月已知覆盖，跨月只裁月尺、不截日期或时长。进行中画到今天，结束日期不详只标起点。时长列仅进行中（`.item-duration.ongoing`）保留 92% 珊瑚实底胶囊，结束日期不详（`.item-duration.unknown-end`）改为无底无框的中性次要文字（`var(--text-secondary)`）。月尺不拦截点击，读屏通过该行的文字获取信息。

欢乐时光分段（#318、#348）的「共同点滴」展示总条数与本年条数；未同步或加载中使用同高占位，确认零条后收起。默认只展开最近一个有记录的月份，其余月份展示条数与首条非空摘要。手动选择或保存后保留展开选择，新到月份保持收起；删空或移空某月最后一条记录时同步清理页面内存里已不存在月份的旧展开键，避免把剩余月份锁在收起态。月份标题沿用 88rpx 触控区，首次展开才挂载记录行。月份内按日期倒序、同日内按录入先后正序（「第 1 次 → 第 2 次」）排布；同日多条时在 `.memory-byline` 紧随心形展示薄荷等宽 caption 次序标签（`.memory-sequence`），与已配对作者以 `·` 分隔。左栏日期、星期不随正文收缩，右栏只在已配对且作者明确时显示作者。正文用 `--font-size-body`，保留原换行，长串可折行，不限行数；空白或纯空白内容统一标「未写正文」。同一天每条记录都有独立编辑入口。

欢乐时光编辑页的信笺抬头与 280rpx 书写槽见上文「两编辑页固定保存区与微提示条」。两类记录分组都只用于显示，不改记录身份、时长、日期或日历覆盖。

## 警示红语义

警示红 `#F97373` 是全色板唯一的警示色，一族只表示「需要注意的负面状态」，目前在屏上有四种形态：

| 形态 | 位置 | 表现 |
|---|---|---|
| 危险操作按钮 | `.btn-danger`（删除记录；绑定页 needUnbind 中间态的解除绑定入口；app 级基类） | 红字 + `rgba(249,115,115,0.28)` 描边，不透明墨色实底（`var(--glass-bg)` 叠 `#0A1B1B`）；Pressed 叠 `rgba(249,115,115,0.12)`、描边提亮到 `rgba(249,115,115,0.4)`、`scale(0.95)` |
| 确认面板危险键 | 共享底部确认面板 `.confirmation-panel` 内的 `.btn-danger`（issue #209、#339、#352；含首页 `.home-confirmation-sheet`，`z-index: 66`） | 沿用同一警示红字、描边、墨色实底与 Pressed；在确认面板全部深色渐变合成面上文字对比度 ≥4.5:1，不另造确认专用红色。同一危险面板（`.confirmation-danger-actions`）的取消键（`.confirmation-secondary`）改用贝母白字 `var(--text-primary)`、墨玉底 `var(--aurora-bg)` 与 `1px solid var(--glass-border)` 浅描边（按压叠 `rgba(227,243,235,0.08)`），不再与警示红并列玫瑰粉；删除确认正文列出日期（同日多条欢乐时光带 ` · 第 N 次`）、对象、已保存记录简短内容（空白统一为「未写正文」）及「删除后，你和 TA 都将看不到这条记录」 |
| 行内快捷删除键 | 首页当日详情欢乐时光行右侧 `.detail-delete-btn`（#352） | 透明底 + `var(--color-danger)` 34rpx 矢量垃圾桶遮罩图标，热区 `min-width/height: max(88rpx, 44px)`；Pressed 叠 `rgba(249,115,115,0.12)`、`scale(0.95)`；提交中 `.disabled` 降不透明度并取消按压缩放与变底 |
| 危险菜单行 | `.menu-item.danger`（设置页页底危险区：解除绑定） | 红字 + `rgba(249,115,115,0.28)` 描边 + 墨色实底；Pressed 叠 `rgba(249,115,115,0.12)`、描边提亮到 `rgba(249,115,115,0.4)`、`scale(0.95)` |
| 表单错误 | `.error-msg`（绑定页） | 红字 + `rgba(249,115,115,0.1)` 浅底（平涂层，叠在 `var(--glass-fallback)` 上，issue #163）+ `rgba(249,115,115,0.24)` 描边 |
| 字段错误 | `.field-error`（`app.wxss` 一条规则，经期 / 欢乐时光编辑页共用，issue #156） | 红字 caption 一句，紧贴所属日期 picker 下方常驻；不铺底、不描边、不做过渡 |

推迟状态不在这一族里。首页状态行只用中性次要色陈述「比预计晚 N 天」，推迟太久改写「上次记录 X月X日 开始 · 可以补记」；不写「很正常」这类安抚判断，估算的边界由预测说明里的「根据记录估算，不是医疗建议」交代。原来的推迟通栏提醒行已退役，不再另设提醒卡、导轨或辉光。

「解除绑定」属危险操作：设置页页底危险区的 `.menu-item.danger` 菜单行（issue #102 从绑定页已绑定卡迁入，issue #139 再从房间组挪到页底；有房间码才出现，解绑成功回绑定页）与绑定页 needUnbind 中间态（错误恢复路径）的就地解除入口（跟随 app 级 `.btn-danger` 基类）；issue #88 试点的粉幽灵形态已随 issue #104 收敛移除，不再存在红族之外的解除绑定样式。重新同步房间不是危险操作，不用这行样式。绑定页的校验失败重试 `.error-retry` 自 #234 起不再属于警示红族：它与首页 `.refresh-retry`、记录 tab `.list-retry` 共用 `pages/shared/retry-row.wxss`，都是与首页同形的整行玫瑰句——88rpx 触控高度、28rpx 左右内边距、`--radius-md`、玫瑰字与控件字重，墨色回退上叠 5% 淡白，按下缩到 0.98、淡白加深到 9%、描边由 10% 提亮到 14%；各页只保留自己的位置外边距。绑定页红色只留给 `.error-msg` 错误条，危险操作与字段错误的既有红色不变。

字段错误（issue #156）：编辑页能定位到字段的校验错误留在该字段下方，不弹 toast；对应 picker 的读屏名称在原名后接同一句错误，红字行标 `aria-role="alert"`。保存失败时页面无动画地滚到第一个出错字段，并让出固定导航栏的高度。已显示的错误只在用户改动后重算这几个字段，改对即消失；保存前不新增错误。无法定位到字段的整体错误仍走瞬时 toast。

同一含义共享同一红色，组件角色靠形态（按钮 / 文案条）区分，不靠颜色分叉；不引入第二种红。

与「一个符号只表一意」家规的关系：家规约束同一符号不得表二意；警示红一族是反向合规——同一含义（负面状态）复用同一符号（这个红），形态承载角色、颜色不承载区分。若给危险操作和表单错误各配一种红，同一含义裂成多个符号，反而违反家规。

## Do's and Don'ts

- Do use coral for primary actions and mint for the secondary memory entry
- Do use canvas ink `#0A1B1B` on rose for primary-fill labels
- Do use warm gold for secondary certainty/range metadata
- Do keep the reviewed tab top hairline (`tabBar.borderStyle: white`)
- Do keep animations slow (6-12s cycles)（装饰性持续动画；加载/同步等功能性指示与 reduced-motion 替代按 `docs/motion-and-interaction.md`「常驻动画注册表」执行）
- Do document Default and Pressed only (plus the inert disabled/loading variants, which show no press); press uses `scale(0.94–0.98)`
- Don't use bounce/elastic overshoot easing, and don't stack a second ambient animation layer on one element
- Don't treat white-on-rose as the button spec
- Don't fork the warning red into multiple reds; one red, distinguished by form
- Don't use neon/bright colors
- Don't use gradient text fills for body content
- Don't install an external brand design system

## 借入规则

从 awesome-design-md 的 `apple`、`cal` 只借入可在微信小程序落地的约束。系统名仍是 月刻 · 墨玉；未 `install` 品牌文件。改 UI 时对照本节与 `utils/homeCalendarState.js` 的 `CALENDAR_LEGEND_ITEMS`，颜色仍走本文件色板。

### 交互（apple，映射到本仓）

- 可点色只有玫瑰 `#FFAB9F`。金 `#F4C57C` 只表示下次可能开始的日子、节日文字，以及已登记的预测与确定性元数据，不当成第二颗 CTA，也不表示调休。
- 控件的交互态只写 Default 与 Pressed（禁用与加载中是按下不变的惰性变体）。Pressed 用 `transform: scale(0.94–0.98)`，主按钮 `.btn-premium` 为 `0.96`。
- 触控高度至少 44px。日历格在 compact 密度下仍须能读日期与标记。落地面换算（issue #107 评审澄清）：通用控件按 750rpx 设计宽执行为盒高 ≥88rpx（44px@375px），`.copy-btn`、重试入口、分段选项与「记录」tab 欢乐时光月份卡头（issue #109）同档；首页未绑定 / 加载失败画面的主按钮（`.no-room .btn-premium`）在居中列里按内容收缩，宽和高都至少 88rpx，标签左右留 `--space-lg`，与上方说明文字也隔 `--space-lg`；320px 实测 44px 下限口径登记给日历格（issue #56）、首页翻月／月份触发／内嵌「今」／状态行（`max(88rpx, 44px)`，issue #336）、首页当日详情欢乐时光行内删除按钮（`.detail-delete-btn`，`max(88rpx, 44px)`，#352）与设置密度选择。
- 卡片和正文不加装饰阴影，不叠第二套 elevation；其他已登记玻璃 inset 保持。按压柔光只属于可点控件，画在柔光层上：通用主按钮、首页主快捷按钮与小结复制按钮静止 0.35、按压 0.15，设置与绑定复制键共用 #271 的无柔光 88/60 胶囊，按压仅 `scale(0.94)`（见 `docs/motion-and-interaction.md`「按压的四路」）；实色主按钮的 1px 顶缘内高光保持静止，输入槽焦点光环与内影按登记的 `--duration-state` 过渡。「不加装饰阴影」管的是不可点的面（issue #163 划清这条线）；仍在发光的几处（输入焦点、选中态、两处情感装饰）逐个登记在「Shadow / overlay 登记」，不另开新的。

### 日历格状态与图例

| 状态 | 标记 | 格子 |
|---|---|---|
| 今天 | 透明底的薰衣草细圈、玫瑰字 | 细圈只围住日期，完整 60×38rpx，清爽 64×43rpx。调休与经期的底照常绘制；圈和下一槽至少留 2rpx。回到今天保留原有 600ms 一次性强调。 |
| 选中日 | 贝母白透镜、墨玉字 | 反光只在日期底上，下方是 2rpx 位移、4rpx 模糊的黑影。选中与今天重合时收小透镜，外面留下 1px 深色暗缝，再画今天细圈，两层都可辨。 |
| 经期 | 流光丝缎（`.period-band`） | 按覆盖并集每格绘一折珊瑚主束与两道分离细丝，相邻日借 `period-fold-even` / `period-fold-odd` 上下交替并在格边 50% 高度平接，折内保留墨玉底；无实心底条、竖缝或逐格圆帽。真实可见首尾用小于折峰的四角星收束，独立一天左右各缩 10rpx 并带双星，跨周和月界平接无伪星点；进行中只画到今天，右端渐隐开口无星点；结束日期不详仅标起点。纹样不编码经量、不拦截点按、不单独朗读。完整为农历背后 30rpx 槽、弧线贴上下缘展开、中心留净底；清爽为独立 20rpx 槽。首次点按带经期的日期格并完成选日时，只在该折内播放一次 600ms 位移与透明度微光（`periodSilkSheen`），连点换日清除旧折、再点同日立即打开详情，自动落点/翻月/刷新/滑动取消/图例与按钮不触发，遮挡/离页/换房/减弱动效取消且不补播；确认新增或补全结束日后整段可见折纹同步淡入。 |
| 欢乐时光 | 24rpx 薄荷切面心（单次）；心旁同色 24rpx 等宽数字 `2`–`9` / `9+`（同日多次，#349） | 单日 1 条仅绘一颗薄荷心，2–9 条在心形右侧以 2rpx 间距显示等宽 `var(--color-memory)` 数字，10 条及以上收口为 `9+`；格内读屏始终念出完整准确条数（「欢乐时光 N 条」，不含作者与正文）。可与经期、预测、节日或调休同格：与「预」同格时（`.day-marks-crowded`）收紧标记间距至 2rpx 且心与数字间距归 0；`♥9+` 与「预」同格时（`.day-marks-crowded-wide`）将心形缩至 20rpx 并收紧「预」左右内边距至 6rpx，计数微字维持 `--font-size-calendar-micro`（24rpx）不降字号、不裁切。清爽合并账本将同日计数宽度计入判定，放不下时当月自动回退常规三行清爽格。图例欢乐时光样本复用 `calendarCellContent` 的双条态（`♥2`）并更新说明覆盖单次与多次。保留保存成功后的淡入放大；减弱动效下只淡入。 |
| 下次可能开始的日子 | 透明底、金色「预」 | 已有经期的格子和朗读不出现预测；保留关闭预测说明后一次性强调。 |
| 节日 | 无底轻金字（400） | 两档都显示，不占日期槽；字重低于带描边的「预」以利分辨；历史长名在格内缩为「双节」「胜利日」，详情与读屏仍用全称。 |
| 调休上班 | 「班」 | 两档都显示低调小标签，格底为 3.5% 白；叠今天或选中时仍保留。 |

日期等宽数字不动列宽，月外占位没有点按和读屏入口。单一日期按钮朗读日期与状态；几何和短标不重复朗读。四宽实测由 `npm run test:hit` 运行，半透明实底上的非文字最低 3:1，微字最低 4.5:1。

图例七个静态样本与正文复用 `calendarCellContent`。样本宽 96rpx，沿用当下密度的行高上限和相同槽位，铺同款网格底；图样不参与点按或读屏，含义由右侧标题和说明单独朗读。面板正文可滚到末条，固定标题不随卷动。图例经期样本直接复用单日流光丝缎，当日详情标记、当日经期动作与首页经期快捷按钮（墨玉底圆盘 `rgba(10,27,27,0.82)`）共用 `.action-sample` 简化单折流光缩略图（减少细丝、保留主辅束交叉轮廓与折内墨玉留白，对比度 ≥3:1，全程静止、不触发扫光），默认点击与读屏仍归外层按钮且不增设其他纹样入口。密度切换不重新下发 `legendItems` 或 `periodBandSample`。

完整密度的格内农历用 `lunarCellText`：平时是日名，农历月初一是月名。`lunarText` 的完整字符串只出现在读屏名和日详情副标题。清爽密度不显示农历；节日和调休两档都显示。设置页「日历显示」写明：清爽只看日期与标记（含节日和调休），完整另外显示农历。

### 明确不借

| 来源 | 不采用 |
|---|---|
| `apple` | Action Blue、博物馆白底、禁止玻璃/渐变、具名 SF Pro、金不能做元数据 |
| `cal` | 白底、黑 CTA、Cal Sans、卡片圆角上限 16px、36–40px 触控、深色只给页脚 |

`clay`、`renault` 目录文案与模板正文不符，不作为参考。`airbnb`、`claude`、`linear.app` 本次未借入。
