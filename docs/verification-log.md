---
type: report
title: "Verification Log"
tags: [project-docs, report, verification]
intent: "按日期记录 epic 级改动的验证结果与未验证项"
---

# Verification Log

每个 epic 合并前在文末记录日期、要点、测试数、模拟器验收结果、未验证项和云函数部署状态。按 [UI 收尾清单](devtools-verification.md#ui-收尾清单) 区分模拟器内的验证缺口与范围外的设备能力。历史条目保留当时的结论，主线现状看最近的 CI 和本地测试。

## 云函数部署现状

这张表记现状，不是快照：每次部署云函数后改对应的行。没有部署记录就写「无记录」，不从代码或日期推断；线上实际运行的版本只有在真实云端核对之后才算已验证。

| 云函数 | 仓库最后改动 | 最后一次有记录的部署 | 依据 | 备注 |
|---|---|---|---|---|
| `createRoom`、`joinRoom`、`getMyRoom`、`leaveRoom` | `d9ffe15`（2026-12-28，#358 删除共享源与 4 份副本尾部 6 个不可达死函数，依赖仍锁 `sax@1.6.0`） | 2026-12-28（`d9ffe15`） | 按维护窗口顺序以官方 CLI（`--remote-npm-install`）分批部署：先同组发布 `createRoom`/`joinRoom`/`getMyRoom` 并待 `Active`，再发布 `leaveRoom` 并待 `Active`；部署后下载回读 4 函数全部 4 个源码/锁文件与 `d9ffe15` 逐字节 SHA-256 一致，云端实际解析 `wx-server-sdk 3.0.4`、`@cloudbase/node-sdk 2.10.0`、`@cloudbase/database 1.4.1`、`sax 1.6.0`；详见下文 2026-12-28 云函数部署补记 | 部署前已下载备份 2026-12-27（`cfbab68`）线上产物于仓库外作回滚用。模拟器真实云端零副作用探针验证 `getMyRoom`（505ms，`paired`）、`createRoom`（412ms，原样返回原活跃房）、`joinRoom`（389ms，空码拦截）均正常且房间无变动；`leaveRoom` 为保护当前真实房间未触发真实离房调用（仅核验云端回读产物、模块加载与 `Active` 状态），事务并发重试与新房间创建/加入 E2E 未实测 |
| `dataOp` | `50d288d` / `#364`（2026-12-30，#365 剔除客户端投影 `note`、写入静默忽略遗留 `note` 并保留库内历史备注，依赖仍锁 `sax@1.6.0`） | 2026-12-30（`2262e10`） | 官方 CLI（`--remote-npm-install`）独立部署 `dataOp` 并待 `Active`；部署后下载回读 5 个源码/锁文件与 `2262e10` 逐字节 SHA-256 一致，云端实际解析 `wx-server-sdk 3.0.4`、`@cloudbase/node-sdk 2.10.0`、`@cloudbase/database 1.4.1`、`sax 1.6.0`；模拟器真实云端零副作用探针验证 `list`（经期 414ms / 欢乐时光 443ms，`paired`，响应投影键不含 `note` 或任何内部字段）、带历史 `note` 的不存在 ID `update`（732ms）与 `remove`（475ms）均返回结构化 `errorCode: 'RECORD_NOT_FOUND'`、未来日期 `add` 拦截（366ms）；详见下文 2026-12-30 云函数部署补记 | 部署前已下载备份 2026-12-28（`a2839e5`）线上产物于仓库外作回滚用；其余 5 个函数自上次已记录部署以来仓库零改动，同日 `cloud-info` 复核 6/6 `Active`，模拟器零副作用探针复核 `getMyRoom`（1880ms，`paired`）、`createRoom`（383ms，原样返回活跃房）、`joinRoom`（330ms，空码拦截）与 `login`（300ms，返回有效 `openid`）均正常且真实房间零改动；未在真实云端对已有记录执行增改删回归（历史库内 `note` 保留行为由本地单测与离线集成测试覆盖） |
| `login` | `cfbab68`（2026-12-27，仅 `package.json`/`package-lock.json` 锁定 `sax@1.6.0`；`index.js` 仍同 `f89d344`） | 2026-12-27（`cfbab68`） | 官方 CLI（`--remote-npm-install`）独立部署；部署后下载回读 3 个文件与 `cfbab68` 逐字节一致，云端实际解析 `wx-server-sdk 3.0.4`、`@cloudbase/node-sdk 2.10.0`、`@cloudbase/database 1.4.1`、`sax 1.6.0`；模拟器真实云端只读调用返回有效 `openid`（305ms） | 小程序端目前没有调用它（2026-11-11 全仓检索）；部署前已下载备份线上旧包于仓库外作回滚用 |

2026-11-11 用 `npm run devtools:cli -- cloud-info` 回读真实云环境：上表六个函数都在线（`Active`），运行时 Nodejs16.13，超时 `joinRoom` 15 秒、其余 3 秒。这个查询不返回部署时间或代码摘要，所以「最后一次有记录的部署」一列仍以文档和提交为准。

## 按日期的条目

2026-08-13：`page` 上的 `auroraFlow` 已删除，理由是全屏 `background-position` 动画会每帧触发整页 repaint，页面动感改由 `.page::before` 的 `auroraPulse` 承担。`tabBar.borderStyle` 经审查保持 `white`。tab 图标 81×81 缺设计源，未做。
2026-08-14：微信开发者工具重新编译通过，启动可用；此前控制台单独出现的 `WAServiceMainContext.js` `Error: timeout` 未再复现。真机小屏目检和 tab 图标重出仍未做。

2026-09-01：修复滚动后顶部显示不全与底部色带分层。顶部：`env(safe-area-inset-top)` 在部分 Android 设备解析为 0，自定义导航栏顶进系统状态栏；现由 `utils/safeArea.js` 用 `wx.getWindowInfo()` 计算状态栏高度（px），各页面根节点内联 `--safe-top` CSS 变量注入 `.safe-top` 与 index 的 `.sync-pill`。底部：原 `page` 线性渐变随文档高度拉伸，滚动到底部回到 #0A0E27 形成色带；且 `pageEnter` 位移动画因 fill-mode both 永久保留 transform，使 `position:fixed` 的 `.page::before` 退化为相对文档定位。现 `page` 改为实色 #0A0E27 基底，渐变并入视口固定的 `.page::before` 末层，`pageEnter` 只保留淡入。真机/DevTools 目检仍未做。

2026-09-15：Aurora Bloom 可读性收口已合入 `4bd1b54`：主填充为海军字叠玫瑰、tab 未选中 `#7A7C8C`、玻璃叠层带不透明海军回退、节日标签盒高 `38rpx` 以免 CJK 裁切。`DESIGN.md` 是唯一现行视觉说明。微信开发者工具小屏目视仍未做。

2026-09-22：epic #52（issues #53–#59）已合入 `394cb4c`：共享视觉 token 契约与全页面护栏、全页面字体层级、首页 IA 重排（密度偏好迁入设置页、CTA 玫瑰+海军字、金色白名单）、窄屏几何与底部安全区运行时策略（`utils/safeArea.js` 新增 `getSafeBottom`，七页注入 `--safe-bottom`）、交互语义与次级操作对比度、动效/玻璃/reduced-motion 边界。issues #52–#67 已关闭。真机、读屏实听和系统减弱动效不是 live verified；画面证据只有 430 宽静态截图，320/375 人工视口未做。

2026-09-23：epic #68（issues #69–#70）已合入 `46dd749`：首页统计卡左半块（经期记录条数）复用 `goPeriodList` 切换到经期记录 tab，右半块（预测下次）复用 `openPredictionSheet` 打开现有预测说明；两半块带完整读屏名称（含 0 条与无日期两套文案）和 0.98 按压（已在减弱动效名单内），分隔线与整卡不可点，`pages/index/index.js` 零改动。issues #68–#70 已关闭。微信开发者工具小屏目视已于 2026-09-23 由用户本人确认无问题；真机读屏实听与减弱动效实机仍未验证。

2026-09-24：epic #71（issues #72–#81）已合入远端 `main`：日历标记、记录操作与 Room 反馈对齐。微信开发者工具小屏目检、真机、读屏实听、系统减弱动效均未验证。

2026-09-24：epic #82 子票 #83、#84 已合入远端 `main`：绑定页房间码与复制按钮同行。微信开发者工具小屏目检（issue #85）未验证；真机、读屏实听、系统减弱动效实机沿用既有未验证口径。

2026-09-25：epic #86 子票 #87–#89 已合入远端 `main`（`1f1fa10`）：绑定页紫粉试点。微信开发者工具小屏目检未验证；真机、读屏实听、系统减弱动效实机沿用既有未验证口径。

2026-09-26：epic #90 子票 #91–#93：重叠日只表达经期（投影 `isPredict` 为假，模板只按该标记画「预」）；Period duration 在起止日期都在时只按含首尾天数计算（`cycle.getPeriodDuration`，不信存库 duration）；经量/症状允许值集合由测试锁住周期 module 与云端副本一致。本地轻量检查覆盖本改动面；微信开发者工具小屏未验证，非 live verified。

2026-09-30：epic #94 子票 #95–#98：经期记录三态契约（进行中/结束日期不详/已结束且有结束日期）落地。新增默认「进行中」只填开始日期即可保存，补填结束日期完成同一条记录；同一 Room 重复新增与云端并发按确定性赢家收敛回唯一进行中，输家降为「结束日期不详」不删除；统计与预测只用已知结束的精确时长，预测结束日按「用户设置→已完成中位数→五天默认」优先级计算且绝不写回记录；超期进行中记录在首页获得一次非阻塞完成提醒（本地持久化去重，点击打开原记录）。改动覆盖 `utils/cycle.js`、`utils/homeCalendarState.js`、`utils/calendarInsights.js`、`pages/period/`（含 edit）、`pages/index/` 与 `cloudfunctions/dataOp/roomRecords.js`（云端契约已改、**尚未部署**）。584 项本地测试全绿（含四条云端并发收敛专项测试）+ 完整轻量组合通过；已知遗留：客户端领域层对 known-end+空结束日期仍单日回退（页面与云端均拦截，与云端 normalization 不完全一致）、`typicalPeriodLength` 用户配置档暂无生产设置入口——均按低危打磨项记录。微信开发者工具小屏目检、真机、读屏实听与云函数部署未做，非 live verified。

2026-10-08：epic #99 子票 #100–#106：全页面 UX 收敛。日历补记经期默认按开始日期推导（今天→进行中，更早→已结束且起止同一天），日历「记录经期」沿用快捷决策、已有进行中记录时直接打开它，未来日期不提供该入口；保存被云端合并重开（`reopened: true`）时改说明 modal 并切到被重开记录，普通成功反馈不变；已绑定冷启动直达首页（校验失败可重试，「进入应用」仅在跳转失败或创建后兜底），「解除绑定」移到设置页房间卡（警示红、二次确认文案不变、成功 reLaunch 回绑定页），创建后提示「把房间码发给 TA」、加入成功提示「已和 TA 连上」；「记录」tab 改为经期/欢乐时光分段（radio 语义、无返回键、四态行为分段保留、一次性 storage 意图落分段，独立 memory 页保留为兼容路由）；绑定页收敛回 Aurora Bloom（删除紫粉试点 token 与例外色板、DESIGN.md 登记「不推广」结论、#78 复制键同款契约重建、needUnbind 就地解除归入警示红族）；首页减负为记录入口→合并状态卡（条数+预测+提醒）→空态引导，图例/预测/小结收进月份标题「…」菜单；细节统一（♥ 字形、清除确认去 ⚠️、「补欢乐时光」术语、两个编辑页 transition 覆盖 reduced-motion、spinner 与同步胶囊可读屏）。两轮评审（Standards/Spec 双轴）后修复 5 项：编辑页保存/删除补写分段意图（修复首页快捷入口落分段缺口）、「进入应用」按跳转失败/创建后双条件门控、CONTEXT.md/README/ADR 0007 文档对齐。零云函数改动，无需部署。622 项本地测试全绿 + 完整轻量组合通过；微信开发者工具小屏目检（分段控件几何、月份菜单观感、绑定页 Aurora 收敛）、真机、读屏实听、系统减弱动效实机未做，非 live verified。

2026-10-08：epic #107 子票 #108–#109：「记录」tab 欢乐时光按月份分组。每月一张卡（卡头「YYYY年M月 · N 条」，条数与首页本月小结同口径，月份与组内记录均从新到旧，行显示「M月D日」+备注，按记录 id 定位编辑），月份键、展开选择常量与读屏名收敛到 `utils/memoryMonthGroups.js`；卡头点按展开/收起（默认只展开最近一个有记录的月份，页面内存记手动选择、切分段/重载/刷新失败保留、重启回默认，文字「展开/收起」入口登记 DESIGN.md 并澄清触控高度换算口径）；保存（新增/修改）后自动展开记录所在月份，删除不改展开状态、删光的月份卡消失。评审修复阶段补齐：删光月份消失的页面测试、ariaLabel 所有权、monthKey/魔法串收敛、DESIGN.md 触控口径澄清。634 项本地测试全绿 + 完整轻量组合通过；真机、读屏实听、减弱动效实机未做，非 live verified。2026-10-09 补：DevTools 自动化截图目检（`tests/devtoolsCapture.mjs`，`cli.bat auto --trust-project` 后 `--ws` 连接）通过——首页、记录 tab 经期与欢乐时光分段（月份卡 + 展开/收起）均正常渲染，≈375px 视口；320px 口径仍由 narrow-screen 静态账本钉住，未重截。

2026-10-09：epic #110（issues #111–#122）：动效收敛。一次性时长收成五档 token；翻月在一次页面更新里完成；按压只作用在可点控件上；设置页每次创建实例时读当时的本机房间缓存作为首帧（有码则房间码与复制/解除绑定，无码则「读取中…」，不出复制/解除绑定，也不先写「未绑定」），onShow 的云端校验仍是最终依据；绑定页在第一次房间校验出结果前只留品牌心；首页弹层共用进场与离场，工具菜单交接信息层；当日详情淡入；弹层盖住页面时暂停常驻装饰；拖动手把松手后决定关闭或回位；同步胶囊淡出，离场过程中文案保持，卸载后再清空，显示、隐藏、文案切换和 1600ms 自动隐藏的时机不变；保存和删除在回到页面之前保持禁用；玻璃着色是盖在 `var(--glass-fallback)` 上的一层平的 linear-gradient（方向 b）。676 项本地测试全绿 + 完整轻量组合通过。2026-10-09 补：微信开发者工具里，修改前玻璃面 `background-color` 为透明、`background-image` 为 none；修改后为 `rgba(18,22,61,0.92)` 加平涂 `linear-gradient`。按压底色要靠 `hover-class` 才会画出来：按住月份箭头时白层从 0.1 变成 0.2，按住设置页危险行时变成 `rgba(249,115,115,0.12)`。320px、真机拖动与橡皮筋、iOS 沿祖先链的 `:active`、Android 暂停收益、系统减弱动效仍未验证。

2026-10-10 补：上一条写的「676 项本地测试全绿」只到按压底色那次提交之前。`5b6fb52`（hover-class 并进 `:active` 选择器组）之后，设计 token 护栏与绑定页流程测试各有 1 项失败，CI 自 10-09 的两次推送起为 failure；由 #124 修复。

2026-10-10：epic #123（UI/UX 全面收敛：经期做主角、TA 看得见、默认值不再把未知结束写成事实；子票收在 `integration/123-uiux-convergence`，本票 #147 记录验证与文档对齐）。经期在日历上是连续色带；补记过去默认已结束但结束日留空，完成进行中记录时表单在保存前把结束日显示为今天，不自动关闭未经确认的记录。首页状态行和「预」都说下次可能开始的日子。房间配对后，列表和当日详情显示「我记的 / TA 记的」。DESIGN.md、ADR 0007、CONTEXT.md 里与实现相反的句子已改掉：同步点没有光晕；新增表单不再写成固定默认进行中；记录作者、预测窗口，以及 safeArea 的胶囊出口与当前代码一致。798 项本地测试全绿（`npm test`）。微信开发者工具没有截到图：`cli.bat auto --project` 本 worktree、`--auto-port 9420` 时，9420 落在本机 TCP 排除段 9373–9472，监听返回 EACCES；改到 15080 后自动化端口能打开，但 `miniprogram-automator` 的命令返回 `timeout waiting for automator response`。因此 390 和 320 两种宽度下的未绑定创建/加入、首页当月、6 行月份、各个弹层、两个编辑页、设置页都没有截图。未验证：真机、读屏实听、系统减弱动效、iOS 上 `:active` 沿祖先链的表现、390px 与 320px 实拍、低端安卓上的实际性能收益。dataOp 尚未部署。首页 `page-container` 只在弹层打开时挂上，避免隐藏的原生层吃掉页面点击；这项修复后 `npm test` 仍是 798 项全绿。

2026-10-10：工具菜单点击恢复（`4fe648e`）。本次微信运行态为 430×932，工具菜单打开、图例交接与关闭已验证，用户手动点击确认恢复；320px 微信视口未验证。

2026-11-04：retro 环境候选落地。WXML 检测入口先转 shim 并声明覆盖，真实引擎扫描 7 个 WXML → 7 个 HTML，输出到受管临时目录且受管删除返回 `completed:true / purged:true`；截图证据新增运行源码 SHA-256、具名状态、密度与版本分类；Impeccable 增加小程序评审分支和按需参考，active 受管更新成功、全根 strict closure 为 0 finding、Skills Manager auto backup 已覆盖；Agent resume 冲突由官方 PreToolUse hook 拦截，直接行为测试通过，`kimi doctor` 配置有效。`npm run verify` 通过：语法 108 文件、899/899 测试、Room artifact、坐标命中。DevTools preflight 通过，但首页采集返回 `timeout waiting for automator response`，MCP 备用路径缺少受控 token，新截图元数据未做真实采集验收；未做新的真机／读屏运行态验收；hook 在当前会话的拦截仍需 `/reload` 或新会话验证；零云函数改动或部署。

2026-11-06：epic #148（issues #149–#160：信任、无障碍与小屏）的集成分支 `feat/148-uiux-trust` 合入远端 `main`，代码终点 `0aa1f4b`，之后只有文档与证据图。配对后的欢迎条放在吸顶的月份导航和状态行下面，计入首页日历几何账本，只出现一次，离开首页再回来就移除；刚创建房间时「发给 TA」是唯一主按钮。导出分享失败时让用户在重试分享、复制 JSON、取消里选，只有选了复制才写剪贴板。只有一类记录同步失败时，首页给出写明是哪一类的行内重试；同步胶囊占顶栏标题位；经期从未同步时说「经期未同步，暂不预测」，不画「预」。未来日期的当日弹层说明为什么不能记录，空态引导今天或过去的日子。日历行高由一份几何账本决定（44px 下限到密度上限、格内内容最小高度、清爽密度合并信息行），放不下时页面滚动，月份导航和状态行吸顶；完整密度在 320、375 的所有月份和 390 的六行月份要滚动才看得到记录入口。设置页使用说明与首页弹层共用开合、系统返回、tabBar 和减弱动效规则，并有可见的关闭 ×。弹层面板和遮罩各有读屏名，打开时背后页面对读屏隐藏；微信没有程序化焦点返回，DESIGN.md 记了朗读顺序和这个限制。编辑页的日期错误留在对应字段下，不再用 toast，校验失败不写云端。当日详情和欢乐时光月份行的读屏名带日期、状态和备注摘要，配对后带作者。预测首句改为「前后 N 天是可能开始的窗口」，迟到提醒标题为「可能开始的日子已过」，关键辅助文字提到 secondary 档，周期概览标签在实际合成底上不低于 4.5:1。记录 tab 换成两态列表图标；「记经期」与当日经期动作复用图例的色带样本，色带与底的对比约 1.45–1.49:1，DESIGN.md 记了接受理由（含义由文字承担）；月份箭头在 2001-01 与 2035-12 处禁用。`npm run verify` 通过：语法 104 文件、899/899 测试、Room artifact、坐标命中。微信开发者工具运行态只在 430×932（iPhone 14/15 Pro Max，基础库 3.16.1）的替身房间里跑：#149–#152 在 `0aa1f4b` 通过；#153–#155、#157 在 `57c18ae` 通过（#153 另记一项发现，见下）；#158 的预测说明、记录页周期概览和评审修复项通过。替身裁剪图在 `docs/evidence/issue-149` 到 `issue-158`。#156 的五项，以及 #158 的编辑页提示和首页提醒、未绑定、加载失败状态没有跑成：开发者工具从 11-02 起一直开着，没有扫到 11-04 评审修复新加的 `utils/recordFieldErrors.js`，编译包里缺这个模块，两个编辑页注册失败，要重开项目后补跑。#159 也没有跑成：#158 的脚本在预测说明弹层开着时 reLaunch，之后 tabBar 一直隐藏，截不到两态图标。发现两项既有问题，没有在本 epic 修：首页弹层开着时页面被卸载，`onHide`／`onUnload` 不恢复 tabBar；开发者工具里首页弹层开合一次后 `wx.pageScrollTo` 不再生效，手指拖动能否滚动未验证。未验证：320×568、375×667、390×844 没有在开发者工具里切换实测（#153 小屏截图与 #160 四档视口回读缺）；真机；VoiceOver／TalkBack 实听；系统减弱动效；Android 系统返回；实际坐标点击（#151 行内重试、#154 关闭 ×）；键盘顶起与长备注；字体放大；真实分享面板；低端 Android 流畅度。零云函数改动，无需部署。

2026-11-06 补：上一条记的缺口补上了，另修两处。`b921953` 修了上一条记的第一项既有问题：首页、记录、设置三个 tab 页每次显示时，本页没有弹层盖着就交还原生 tabBar（`restoreTabBarOnShow`）。`cbecc40`：首页未绑定／加载失败画面的主按钮原来贴着说明文字，现在上方留 `--space-lg`。用开发者工具命令行关闭再打开项目后，`utils/recordFieldErrors.js` 进了编译包，两个编辑页恢复注册。仍在 430×932 替身房间里跑：#159 在 `b921953` 通过（两态 tab 图标、两种密度、色带样本动作、2001-01／2035-12 月份边界）；#156 在 `b921953` 通过（三个日期字段的常驻错误、改对后消失、500 字备注时错误仍在、校验失败后草稿恢复）；#158 的编辑页三态提示与时长确认、首页提醒、未绑定和加载失败状态在 `cbecc40` 通过。替身截图补在 `docs/evidence/issue-156`、`issue-158`、`issue-159`。`npm run verify` 通过：语法 104 文件、902/902 测试、Room artifact、坐标命中。仍未验证：键盘顶起时长备注与错误是否可见（开发者工具自动化测不到，要真机）；色带样本在手机屏上的可辨识度；边界处的真实滑动手势；`wx.pageScrollTo` 那项发现和其余未验证项同上一条。

2026-11-06 再补：#151 的行内重试和 #154 使用说明的关闭 ×，在开发者工具模拟器里用鼠标按实际坐标点按，通过（430×932，替身房间，`afd07d7`）。脚本只记录页面方法 `retryRefresh`、`closeHelp` 收到的事件，先用一次自动化点按确认记录有效，之后不再派发点按。两次点按点分别落在重试行和 × 内；重试读回两类集合，失败行随即消失；使用说明由 × 关闭（不是遮罩），tabBar 交还。Android 系统返回和系统减弱动效开关仍只有测试覆盖。

2026-11-06 验证范围调整：按用户决定，不再做模拟器机型切换和兼容性相关测试，以后也不做。#153 要的 320×568、375×667、390×844 实际视口截图，以及 #160 要的这三档 windowWidth／windowHeight 回读，都不做；两张单据此关闭。小屏行为只由联合几何测试覆盖（320／375／390、两种密度、五／六行和附加行）。运行态结果只有 430×932 一档。

2026-11-07：retro 环境候选落地。`tests/impeccableAudit.mjs` 提供六个组件视角的只读 JSON 定位摘要，包含 DESIGN.md 片段、选择器、动效、相关测试与截图指纹分类；检测器命中仍是待回源候选。`impeccable` 经受管事务 `f9740adccfd446ec9e3ef7cf01680cc4` 激活审美／技术审计意图门，资源闭包、catalog、结构与 active hash 回读通过；主机 PowerShell 对裸 `gh --json` 字段数组执行前拒绝，公共回归 20/20 通过。`npm run verify` 通过：语法 114 文件、921/921 测试、Room artifact、坐标命中。只验证工具与文档；未改产品 UI、未做新的微信运行态验收，现有截图账本没有首页 current 证据，零云函数改动或部署。以上改动当时只在本地，2026-11-08 随 retro 工具提交推送；skills 仓库的 `impeccable/SKILL.md` 与 `SOURCE.md` 尚未进入 auto backup 提交。

2026-11-08：epic #161（issues #162–#168，Aurora Bloom 精修）的集成分支 `feat/161-aurora-bloom`。运行源码的终点原是合并 #167 的 `a49bf4f`，#168 只改 DESIGN.md、测试、文档和证据图；同日代码评审的修复把终点推到 `5884e78`，见下一段。今天只在日期数字外加一枚胶囊（完整 60×41rpx、清爽 64×43rpx，比票面 44–52rpx 小：完整密度格顶到农历字框只有 43rpx），经期里的今天不加胶囊（#162）。整页 `auroraPulse` 缩放退役，换成三个错相的有界色团（12s、10s、8s），弹层盖住或页面不可见时暂停；模糊是逐面登记的材质选择，按文件的玻璃面和阴影棘轮退役；DESIGN.md 新增常驻动画注册表（#163）。月份胶囊最小宽 320rpx、等宽数字，翻月不变宽，页面节奏和字号、字重、行高角色收齐（#164）。箭头、滑动、选月和回到今天在同一次更新里换上标题和格子，格子从翻月方向滑入 10rpx、240ms；回到今天和关掉预测说明各有一次 600ms 光晕；DESIGN.md 新增一次性动效注册表，#137 的翻月无动画规则退役（#165）。弹层内容块晚标题 40ms 进场，按压的缩放、底色、描边和 `::before` 柔光层同一拍，禁用和加载中按下不变；`.list-retry` 叠到玻璃回退上，修掉极光最亮处约 4.25:1 的说明文字（#166）。只有云端确认写入的新增或补完才在回到首页 300ms 后播一次 ♥ 的 `recordBloom` 或色带的 `recordAppear`；绑定页首屏显现，建好房间时 ♥ 漾开一次（#167）。#168 逐段对照代码收口 DESIGN.md：frontmatter `typography` 原来是另一套 rem 阶梯，改成与共享字号角色同值（375px 设计宽下的名义 px，×2 即 rpx）；删掉不存在的 `diary-card`、`badge`，输入框、芯片、玻璃卡和日历格的数值对齐代码；时长用途、减弱动效措辞、Default／Pressed 规则对齐 #165–#167；Components 不再说柔光无过渡切换；「Shadow / overlay 登记」补齐仍在发光的几处（按压柔光层、选月当前月和经期编辑页选中的状态、经量、症状芯片的静态玫瑰光、状态 rail、三处情感装饰）。这些辉光原来就在屏幕上，本 epic 没加也没删，只是登记；维护者认可保留，作为「不可点元素不再发光」的登记例外。新增两条护栏：frontmatter `typography` 与 `app.wxss` 角色同值；有色辉光只出现在 DESIGN.md 登记的选择器上。`docs/specs/2026-10-10-uiux-convergence.md` 加了一句指向 DESIGN.md，说明翻页动画、模糊和极光三条已被 #161 取代，正文不改。`npm run verify` 通过：语法 108 文件、943/943 测试、Room artifact、坐标命中；各票合并后的 gate 依次是 914、914、920、926、933、941 项；评审修复后是语法 110 文件、953/953 测试。

代码评审修复（同日，基于集成分支 `b733ffd`）：记录 tab 的重试行改用共享的 30rpx 行内边距（S1）。「新增或补完」的判定和逐日的记录反馈标记移进日历投影 `utils/homeCalendarState.js`；首页提交日历时把翻月、强调和记录反馈三个一次性记号收成具名的一组，不再靠展开顺序盖掉算好的字段；翻月续播窗口用测试钉在 `--duration-enter` 上（S2–S5）。今天的光晕直接用胶囊的框，柔光层、平涂层和弹层内容块在 `app.wxss` 只写一次（S6）。七个页面 include 同一份 `pages/shared/aurora.wxml`，暂停规则和减弱动效名单写共有的 `.aurora-bloom`，页面经 `utils/pageVisibility.js` 的 `withPageVisibility` 注册，不再每页手写 data、根节点、onShow、onHide 四处（S7）。测试侧收拢 WXML 模板求值（`tests/wxmlTemplate.js`）、层叠后的 `declsOf`、底色归一、对比度底色（`tests/contrast.js`）和 setData 记录器（S8、S9）。今天胶囊的测试下限改由格子几何推出，DESIGN.md 写明两种密度都低于票面 44rpx 的理由，维护者已认可（P1）。回到今天的光晕只亮一圈 4rpx 薰衣草描边、不再铺玫瑰底，峰值时今天的日期在画布和极光最亮处的格子面、调休淡底和经期色带上都不低于 4.5:1，新增用例钉住（P2）。#168 采集元数据入库（P5）和 #167 失败路径的单测与运行态证据（P6）见下段。#166 去掉的返回键与日期选择框按压辉光不恢复，DESIGN.md 写明理由，维护者已认可（P7）。没有改：P3（翻月只淡入新月的解读）、S10、既有辉光、#166 的三处可见变化，维护者都认可按现状保留；P4 的鼠标实点见下段末尾。

运行态在微信开发者工具里把 worktree 当独立项目打开，当前机型 390×844（iPhone 12/13 Pro，基础库 3.16.1，没切机型），替身房间加按当天推算的替身记录。#162–#167 在各自提交上通过：#162 的胶囊几何、#163 的色团错相和暂停、#164.0–164.6、#165 的 98 项（另有 #162 回归 135 项）、#166 的弹层错相和按压、#167 的 53 项。#168 的整体验收先在 `a157508` 上跑过；评审修复后在 `c9d7ce9`（运行源码与 `5884e78` 相同）上重跑，构建标记改认修复分支的 `withPageVisibility` 和具名日历记号，168.0–168.11 与新增的 168.13 全部通过：首页普通今天和经期今天的两种密度，图例，翻到上一月落定（「回到今天」行出现时日历卡只下移、不变形，翻回后每格原位），选月、当日、工具、预测说明和本月小结弹层落定后内容块不透明度为 1、没有位移，关掉后卸载；保存欢乐时光后的 ♥ 和记结束后的色带落定在终态；绑定页首屏和建好房间；记录 tab 两段；设置页和使用说明；两个编辑页，选中的芯片带静态玫瑰光；168.13：首页、记录 tab、两个编辑页、设置页和绑定页都渲染出共享 include 的 `.aurora`（fixed、不接点按），三个色团在跑，六个首页弹层打开时色团暂停、关掉后恢复。每帧的采集元数据记着完整 HEAD，以及 `app.*`、`pages/**`、`utils/**` 共 55 个文件的 SHA-256；合并指纹是把各文件的 SHA-256 按路径排成 sha256sum 清单后再取 SHA-256，值为 `567f3cc79fdb17bae75dd9500e611966d0aa15a4d8fb183e4a9d1ad98c17037a`（修复前 54 个文件时是 `b7a81599…`），开跑和结束时一致，运行路径与 HEAD 无差异。`5884e78` 之后没有运行源码改动，所以这些证据对最终提交同样成立。精选图 21 张在 `docs/evidence/issue-168/`，全部换成这次重拍；采集元数据随图入库在同目录的 `capture-metadata.json`（完整 HEAD、55 个文件的 SHA-256 清单、各组与合并指纹、每张图出自哪一帧、怎么裁的和它自己的 SHA-256），`tests/evidence-capture-metadata.test.js` 复核指纹由清单折出、图与元数据一一对应且字节没换、清单与采集提交里的文件逐字节一致（浅克隆里没有该提交时跳过这一项）、本条引用的指纹和提交没抄错。#167 的失败路径（评审 P6）也在 `c9d7ce9` 上跑，指纹同上，替身云端对 `dataOp:add` 注入网络失败。新增欢乐时光：一次 add 被拒，随后回查列表确认没写入，编辑页留着并弹出「保存失败／没有保存成功，请重试／知道了」；编辑页在上面时首页 `pageHidden` 为真、没有标记、三个色团暂停；点知道了、返回后首页没有反馈，没有格子点亮或在播，今天没有新 ♥，色团恢复。记经期新增：重叠检查的列表、一次 add 被拒、回查列表，同样的弹窗，返回后今天没有色带；再保存一次成功，只有一次 add，首页只点亮今天，色带播完 `recordAppear` 落定。167f.1–167f.4 全部通过，证据 3 张在 `docs/evidence/issue-167/`（裁到弹窗那一条，和两张失败后的首页日历）。`impeccable:detect` 不在集成分支上，从主检出复制到 worktree 的 `.scratch` 跑 375 和 390 两档视口，没有改主检出，也没有提交检测器。390 档 53 条候选逐条对过源码：圆角候选是检测器把 frontmatter 的 rpx 圆角当成 px 来比；卡片投影 `rgba(0,0,0,0.2)` 已在 Shadow / overlay 登记，检测器只看 frontmatter 色板；字号候选在 frontmatter 改为角色值后（375 档）只剩已登记的字形和展示例外；暗底辉光和径向光晕是按压柔光层、选中态、情感装饰、极光色团和月份导航的静止淡光，都按 epic 方向保留；`.month-title-trigger` 与 `.list-retry` 的局促内边距是误报，运行态回读高 45px 和 46.33px，文字上下各留 10.5px 和 14.1px。没有照检测器改代码。另备好 #148 式的实点脚本（8 个控件：今天格、下一月箭头、月份标题、「记欢乐时光」、图例 ×、欢乐时光编辑页「保存」、记录 tab 重试行、「创建我的房间」），代理只做了干跑：每个控件用一次自动化点按确认记录器有效，并读回控件坐标，没有用鼠标实点。评审修复后在 `c9d7ce9` 上重跑干跑，8 个控件都过。「记欢乐时光」一步原来在编辑页刚打开时就返回，开发者工具常把这次 navigateBack 丢掉、页面栈卡住，集成分支源码和修复源码上都复现（同一窗口里立即返回，集成分支源码先 3 次全成、再 8 次全失败，修复源码 3 次成 1 次、8 次成 6 次），成功率在两份源码上都大幅波动，看不出与源码有关；隔 300ms、600ms、1.5s 再返回的 5 次都成功。脚本改成等编辑页落定 1s 再返回。8 个控件的鼠标实点随后在 `3f516cf` 上补做（运行源码同上，合并指纹仍是 `567f3cc7…`）：维护者让代理用电脑操控在模拟器里逐个点击。每个控件先用一次自动化点按确认记录器有效，再只等鼠标；8 个都只收到一次 tap，点按点在控件矩形内，且不是自动化点按用的中心点（今天格鼠标点在 (42.4, 329.8)，自动化点按在 (43.7, 356.2)）。今天格打开当日弹层并带上今天的日期，› 翻到下一月，月份标题打开选月面板，「记欢乐时光」打开编辑页，图例 × 关掉并卸载弹层，编辑页「保存」写入后回到首页、今天亮起新 ♥，记录 tab 重试行重新加载后消失，「创建我的房间」建好替身房间。运行结束存储还原一致，替身已撤。

未验证：失败弹窗「知道了」的实点（运行态由记录用的 mock 回答）；回到今天光晕的新描边（600ms 动画，截图抓不到峰值，只有对比度用例）；真机；VoiceOver／TalkBack 实听；系统减弱动效（开发者工具没有运行态开关，只有测试覆盖）；键盘顶起；真实手势（滑动翻月、弹层拖动、Android 系统返回）；动画进行中的点按；帧时序与低端 Android 性能；伪元素上的胶囊、光晕和柔光层只能看截图。机型切换和小屏实测按用户决定不做。隐私与证据边界：运行态只在替身房间里跑（房间码 ABC123，记录 id 以 `standin-` 开头），每次截图前后都检查页面数据里没有真实记录和真实房间码，每次运行结束核对存储还原一致。原始帧留在 worktree 的 `.scratch`，不入库；#168 的采集元数据随证据入库（见上）；入库的 #168 21 张和 #167 失败路径 3 张都是替身数据，状态栏只有模拟器时间，导航标题「美少女的日历」是源码里的应用名。零云函数改动，无需部署。

2026-11-11：epic #169（子票 #170–#185，集成代码基线 `f624126`）的本地整体验收与文档收口。经期归属、首屏投影、记录编辑会话、Room 失败呈现、首页记录同步、Room 失败原因及共用解绑、首页弹层登记各有唯一 owner。首页 Page 不再持有 records/revision 或在途加载；Today 每次投影统一采样，跨日重新显示时整次重投影，同日静默刷新保留反馈。页面行为测试共用一份微信平台 harness，保留纯 Calendar projection seam；seam 守护预算已清空，仅保留 Room lifecycle 独立部署打包结构的源码读取例外。README、CONTEXT、ADR-0007/0008 及索引与当前代码对齐，两份 2026-08-12 spec 的 superseded 状态和历史过渡说明同步。

完整 `npm run verify` 实跑通过：语法 131 文件、1123/1123 测试、Room artifacts、320/375/430 坐标命中回归；`git diff --check` 无错误。Standards 与 Spec 两轴评审各自无未解决 finding：跨日 show 的旧投影 P2 已由 `efff00e` 修复，保存前置检查未即时显示 saving 的 P2 已由 `f624126` 修复。微信原生弹窗拒绝五字确认按钮，`fff5405` 将重叠选择改为四字「编辑那条」，共享 harness 补上原生按钮限制。

微信运行态仅当前模拟器 390×844，全部隔离为替身 Room、存储与原始云应答。最终源码指纹 `a2f2b9475ed60aca0bfaab84e28739872b36f1afbf15ad4ccb1ad0f106ad6557`（app-pages-utils）：完整/清爽两密度下 F1 归属与本月覆盖并集一致、F2 未同步时无经期天数或完成提醒且重试恢复；原生下拉刷新触发首页加载，欢乐时光单集合失败时保留旧心形并给具名重试，恢复后采用空集合、显示已同步胶囊并按时隐藏；两种编辑器均走草稿恢复、保存中单次 add、首页标记、正确记录分段、确认删除中单次 remove、回到空列表。两密度各 20 个弹层状态快照覆盖四层开关、工具到图例交接、离场 guard 与 tabBar 恢复。同一最终指纹下另补验 #179：实际点原生读失败弹窗的「重试」后成功重读，实际点保存失败后的「去绑定」到绑定页且不重放写入；平台弹窗不可用时，业务核对后显示原文 toast，保存锁释放且草稿保留。各轮撤销平台替身并回到首页，最后独立观察再次确认平台替身全部移除；原始截图和运行响应只留仓库外本地证据。

交互证据分层：#183 的绑定/设置解绑入口与取消/确认、两种记录的保存/删除已有实际 OS 坐标点击证据；最终源码重跑的删除确认使用受控平台应答。最终弹层另以实际 OS 拖拽证明四层长拖关闭、工具菜单短拖回弹；MCP touch action 虽返回 success 却未驱动关闭，该失败没有算通过。系统返回的运行态证据是 page-container beforeleave 原生事件重放，不是物理系统键；多层返回优先级、叠层交接及重入由共享平台公开事件回归证明。重叠弹窗两种选择在最终源码上实测，编辑不新增、仍新建只 add 一次，前置 saving 可见。合并后的身份、日期标签及完成时长来自此前 `33d2820…` 指纹的运行态，保留为历史证据，最终代码由平台回归补证，没有重标成最终截图。

验证边界：小屏微信运行态和模拟器机型切换按维护者决定不做；真机、真实云写入、VoiceOver/TalkBack 实听、系统减弱动效实机、物理系统返回、键盘顶起及低端设备性能未验证，均不属于本次已声明的模拟器验收结论。本 epic 无云函数、schema 或远程协议改动，未部署；本次仅本地 docs 交付，未 push、关票或外发原始截图。

2026-11-11：epic #186（子票 #187、#188）本地实现与验收。记录 tab 新增开始年月分组、页面内存折叠、按记录 ID 编辑、保存后展开目标月及删除空月/空年的回流；日历完整密度把色带放到农历行，清爽密度用日期下方独立 4rpx 槽，今天在经期中也保留日期胶囊，连续段圆头、跨周分段、进行中开口和记录反馈保留。清爽日期上移 6rpx 为细条让位，原有标签和标记位置、字号、行高上限及内容最小高度保持不变。

完整 `npm run verify` 通过：语法 139 文件、1165/1165 测试、clock、Room artifacts、320/375/430 坐标命中均通过；`git diff --check` 和 `release:prepare --check-only` 通过。评审后补齐同年多月倒序、规格跨月/跨年/进行中场景在记录分组与两个月网格的一致性、向折叠月份新增、3月移到2月、取消及保存失败保留原分组；对比度改测农历文字在真实色带合成面，色带无今天描边继续按各段形态与 today 组合检查。历史 #165 截图与原描述保持历史原样，未冒充当前证据。Standards 与 Spec 两轴独立评审在补证后均通过，无未解决 finding；评审者独立复算当前源码和全部截图摘要一致，Spec 轴另独立跑完记录 tab 行为用例。

微信开发者工具 MCP 当前模拟器回读 390×844：合成记录下，两密度查看单日、同周连续、跨周、进行中末端、经期今天胶囊和爱心；另查看跨月边界、经期与国庆／调休／爱心叠加。日期格打开对应当日操作，编辑进行中记录补完后返回首页，反馈日期仅为保存记录覆盖的 11月10日、11日；回到今天触发日期强调，工具菜单到图例的样本和今天说明一致。合并信息行使用受控 setData 渲染，仅证明该布局，不宣称当前机型自然触发。记录 tab 实际查看跨年长日期、作者、经量、症状与备注，折叠后 SelectorQuery 只剩未折叠记录行；按身份跨年编辑保存、目标月展开与空年移除、确认删除空月均通过。选择器 tap 不作为物理坐标可达证据，截图只证明落定画面，动画峰值和时序仍由既有动效／对比度守卫覆盖。

当前证据在本地忽略目录 `.scratch/implement-186/final-runtime/`（9帧）与 `.scratch/implement-186/records-1794408084169/`（4帧）。各自 `captures.jsonl`、`result.json` 登记实际视口、状态、密度、时间、captureToolVersion、图片 SHA-256 和 app-pages-utils 源码指纹；全部复核为 current，起止均为 `a641dcfd9ed9012b8f59b42a00c67d654d1fbd92e7692d9be8304f24ba84a0dc`。两轮结束均恢复 cloud.callFunction、showModal 与本地存储，并回到原始首页。此前一次记录页补采的返回等待超时未计为通过，保留失败记录在 `final-records/`；同源码完整重跑通过。

带 WXML 展开扫描的 Impeccable detect 覆盖 8 个源模板、生成 7 页，产生 18 条候选并非零退出：8条 dark-glow、7条 radial-halo 均为 DESIGN.md 已登记且本次未变的 Aurora Bloom／按压辉光；3条 cramped-padding 指向既有 month-title 和两条 list-retry，控件最小高度与文字行高已留出垂直空间，属于检测器对外层零 padding 的候选，未按候选改主题。直接颜色扫描另有既有黑色投影 advisory。原始 findings 留本地受管 temp，不将扫描候选称为零警告。

边界：小屏运行态按维护者决定不做；真机、读屏实听、系统减弱动效实机、物理坐标点击、真实云写入、真实手势和低端设备性能未验证。本次未改云函数或协议，无部署；改动及验收记录留在本地工作树，保留任务前已有修改，未 commit、push、关票或外发原始截图。

2026-11-12：retro 环境候选落地（2026-11-11 #189 拆票后的回顾，共 9 个候选）。仓库内：本文件顶部新增「云函数部署现状」表，每个云函数一行，`dataOp` 无部署记录；表后附 `cloud-info` 回读说明，`README.md` 指向这张表。`AGENTS.md`「开始任务」第 5 条：删代码、改签名或估影响面时，调用者以全仓 grep 为准。`docs/agents/issue-tracker.md` 写明子票验收不重复常驻规则、spec 在 `docs/specs/` 留同源副本，#189 的副本已放进 `docs/specs/`。开发者工具 CLI 入口放行 `cloud-list`、`cloud-info` 两个只读查询；官方 CLI 查询失败也退出 0，所以入口按输出里的成功行（`√` 或 `✔`）判定，失败时 `status` 为 `failed`、退出码 1；`deploy`、`inc-deploy`、`download` 不放行。`docs/devtools-verification.md` 同步说明。

票：#190 追加两条验收，一条是云函数集合读取的条数上限静态检查，一条是 `dataOp` 在 3 秒超时内的分页说明；#199 追加一条：部署后更新部署表。仓库外：全局规则加了全仓审查时读上下文指引的分支并同步到各宿主，to-spec、to-tickets、transitions-dev、transitions-polish、storage-analyzer 五个 skill 经受管事务更新，把脚本用法和票文件格式写进 skill，并压缩了三条最长的描述。

验证：2026-11-11 实跑 `cloud-list`、`cloud-info` 都成功，未知函数名判为 `failed`、退出码 1。`node --test tests/devtools-cli.test.js` 5/5 通过。`npm run verify` 通过：依赖、语法 139 文件、1168/1168 测试、clock、Room artifacts、坐标命中；`git diff --check` 无错误。

未验证：线上 `dataOp` 跑的是哪一版、何时部署，`cloud-info` 只返回状态、超时和运行时；`cloud-info` 部分函数失败时的真实输出，现有用例是按 CLI 符号规则合成的；#190 的静态检查与分页说明尚未实现；已发布的 #190、#199 验收里仍有几条重复的常驻规则，没有回改。边界：未改云函数或协议，无部署。本条落地于 2026-11-12，当日已 commit 并推送 main。

2026-11-12：#186 后续经期年份折叠及按钮问题排查。经期年份整行可展开／收起，年／月选择相互独立；收起年份保留月份选择，刷新与分段切换保留本页选择，页面重建恢复默认；新增或修改后展开目标年与月。保留开始年月归组、按 ID 编辑和三态日期语义。年份头有至少 88rpx 触控高度、操作名和 aria-expanded，按压反馈使用现行动效 token。追加要求已登记到原 spec 与 DESIGN.md。

检查：最终 `npm run verify` 全部通过，语法 139 文件、1168/1168 测试、clock、Room artifacts、320/375/430 坐标命中；`git diff --check` 无错误。当前微信模拟器实际视口 390×844，年份折叠、独立月份选择、刷新保持和保存通知后展开目标年／月的运行态检查通过，年份头实测 366×45px。证据 `.scratch/buttons-years/year-runtime-1794473438200/` 内 result.json 登记 app-pages-utils 指纹、图片摘要及 restored:true。该脚本的保存场景驱动保存通知；完整编辑保存回流由记录 tab 自动回归覆盖，不将此脚本描述成原生保存端到端。

截至 2026-11-12 自动输入排查结束，按钮问题尚未收敛；后续人工复核见下方 2026-11-13 条目。带鼠标移出／移回的原生输入对照曾通过 22 项关键动作（`.scratch/buttons-years/native-1794473260381/result.json`）；无重入路径仍失败，选择器 tap 的成功不作为按钮可达证据。用户确认故障发生在开发者工具模拟器。获准后尝试仅调整开发者工具 2.02.2609250 的单个触摸生命周期模块，各候选均未通过验收并完整回滚；当前安装包 SHA-256 `cef1071676114f3884466cb7cba2ea299c04c31fcc3bbe3c23eb4570b7c0053a` 与原备份一致，记录在 `D:/agents/run-evidence/wechat-devtools/20261112-touch-resume/install.json`。后续校准发现前台窗口切换和辅助程序 Alt 激活会干扰输入，故触摸模式竞态仍只是候选原因；已停止桌面点按，等待人工复核，不声明永久修复完成。

清理与边界：每轮替身均恢复 cloud.callFunction 与本地存储；页面临时捕获监听、诊断方法和试验性导航变更已撤回。本次只保留年份折叠及相关测试和文档，保留任务前及并发已有工作；本条未 commit、push、部署或关闭 issue。小屏微信运行态按维护者决定不做；手机、真实云写入、读屏实听和物理系统返回未验证。

2026-11-13：按钮与年份折叠人工验收补记。Agent 停止桌面输入后，维护者在已回滚的微信开发者工具模拟器中确认首页「工具」第一次点击即可打开，无需移出再移回鼠标；随后按提示手动检查过去日期进入补记编辑页、取消返回后再次打开工具、底部记录页年份收起／展开、设置页清爽／完整切换及使用说明开关，回复“全部正常”。因此当前用户操作路径已恢复并通过人工验收；此前自动坐标输入中的失败含窗口焦点与辅助输入干扰，不能据此判定项目按钮仍失效，也不能确认触摸竞态为唯一根因。

交付保持：年份折叠及保存后展开目标年／月的实现和相关测试保留；首页诊断监听与导航试验改动均已撤回，开发者工具安装包保持原备份摘要 `cef1071676114f3884466cb7cba2ea299c04c31fcc3bbe3c23eb4570b7c0053a`，未保留任何候选补丁。最后一次项目完整检查为 2026-11-12 的 1168/1168 测试及其余 verify 门禁全通过，人工验收期间无源码修改；文档更新后再运行 `git diff --check`。不将当前恢复称为已查明根因的永久代码修复；本次未 commit、push、部署或关闭 issue。

2026-11-13：本会话 retro 四项环境改进落地。受管 Windows 输入复用统一环境的 GUI 会话 owner，新增观察令牌、所属进程／窗口／DPI／遮挡检查、无隐式 Alt 激活、失焦不再截图、两次证据失效进入 manual-review，原生按下和释放使用 try/finally；项目验证文档指向该入口。截图证据升到 version 2，磁盘指纹与编译 nonce 回读分开；旧运行产物或未确认版本不再标 current，临时编译探针由独占创建和匹配清理管理，包检查拒绝残留。Electron GUI／CLI／inspect 统一局部环境处理，新增仅认领本轮 PID、有界就绪与 finally 所属进程清理的诊断入口。定向测试复用日志入口，并拒绝 Node 的零匹配文件包装行；本机 ASAR 检索增加整批 UTF-8 字节预算与准确的遗漏计数。

验证：项目 `npm run verify` 全过，语法 143 文件、1178/1178 测试、clock、Room artifacts、坐标命中；统一环境 GUI 会话 15/15、Windows 传输 3/3、模块边界通过；ASAR fixture 1/1，并只读查询实际安装包验证预算。真实 headless Node inspector 完成协议 PID 回读及退出确认。实际 prepare→残留触发发布检查退出 1→clean 的负向烟测通过，临时文件已清理。完整证据和各文件摘要记录在 `.scratch/buttons-years/retro-implemented.json`，日志留在 `.scratch/buttons-years/retro-*` 和 `.scratch/verify/`。两个仓库 `git diff --check` 通过。

边界：未向真实桌面发送验收点击，原生传输通过 fixture 检查，不声称真实产品点击已验收；当前微信项目未打开且官方 CLI islogin 探测超时（124），没有进行微信内的编译挑战回读，也没有把本地 CommonJS 负控当成微信端通过。未修改微信安装包、全局环境变量或 instruction／skill 文件；未 commit、push 或部署，保留两个工作树原有修改。

2026-11-13：epic #189（记录取全、云端对齐与读取收敛；子票 #190、#191、#193–#198）的集成分支 `integrate/spec-189-records-read-convergence` 快进合入 `main`，代码终点 `28069e5`。部署票 #192 和收口票 #199 还没做。

`dataOp` 的 list 按 1000 条一页读到不满一页为止，按日期倒序、再按 `_id` 排成全序并去重，任何一页失败整次失败；测试改用按平台读取行为建模的云数据库替身（不指定条数时最多 100 条，单次最多 1000 条），并新增云函数集合读取条数的静态检查（#190）。list 成功应答带回 Room 配对状态 `roomStatus`（`waiting`／`paired`），不带成员标识；首页和记录 tab 的配对状态只来自列表结果，显示时不再调 `getMyRoom`（#191）。`roomRecordsSync` 成为全应用共用的一份当前 Room 记录：页面加载时订阅、卸载时退订，加载自己决定前台还是静默；加载开始、本地改动、订阅、采用列表结果、Room 修复之后，以及编辑页读经期时，都按房间码核对归属，不一致就清空，并作废上一个房间码的在途加载；提示只由发起加载、且仍在前台的页面给（#193）。记录 tab 读共享记录，切换分段不读取，未同步的分段给失败卡和重试，并照常列出本机已保存的记录（#194）。两个编辑页读共享记录，已同步时保存前不再读列表；保存、删除之后把变化交给共享记录，由它发布给首页和记录 tab（#195）。calendar-display、interaction-semantics、motion-performance 三份护栏只留不变量，README 的 Verification 写明不变量变红时改样式、钉字面量的断言变红时删断言（#196、#197）。删掉预测里不可达的手动参数分支和没人调用的导出，README 的 Project Shape 改为指向 CONTEXT（#198）。ADR-0007、ADR-0008 各加了 2026-11-13 的补充，CONTEXT 的 Technical Shape 和 Room Lifecycle Boundary 按新的归属更新。

Standards、Spec 两轴评审加一轮对抗审查之后的修复（`7475c15`、`d471412`、`f7d375c`、`30e9702`）：首页被隐藏时不提示「TA 已加入」，也不把这次变化算作已见；编辑页的保存经 Room 修复换了房间后，不再拿上一个 Room 的经期给时长提示或问「这一天已有经期」；首次加载被 revision 门作废的快照不再显示成加载失败，同一次加载结束前重读；未同步分段在加载期间显示加载中，点重试看得见在读；「回到今天」和经期年份标题补上减弱动效下的 `transition: none`，删掉豁免名单；已经没有护栏的规则，注释和文档改成直说；共享记录的命名、测试工具和配对状态取值收口。

验证：`npm run verify` 在 `28069e5` 上通过：依赖、语法 149 文件、1187/1187 测试、clock、Room artifacts、坐标命中；`git diff --check 0a990b6..HEAD` 无错误。#198 合并后第一次门禁里，`tests/electron-process.test.js` 的真实 inspector 用例 5 秒内没有就绪（并发负载），单跑该文件 5/5 通过，重跑全部通过。

`dataOp` 没有部署。经维护者授权下载线上 `dataOp` 与仓库历史逐文件比对：线上代码与 `9f02225` 一致（`dataOpHandler.js` 只差换行符），SDK 解析为 `wx-server-sdk 3.0.4`、`@cloudbase/node-sdk 2.10.0`、`@cloudbase/database 1.4.1`，与锁文件一致；什么时候部署的仍无记录。部署 `22e34a8` 之前，按本分支代码上传的小程序接的还是旧 `dataOp`：列表仍最多 100 条；不返回 `roomStatus`，已配对的成员看不到「我记的／TA 记的」，也不会收到「TA 已加入」。所以要先部署 `dataOp`，再上传小程序。

未验证：微信开发者工具运行态留给 #199：从首页进记录 tab、两个分段、下拉刷新、保存和删除后的回流、两个编辑页，以及评审修复带来的可见变化（隐藏的首页不提示、首次加载中保存不再显示失败、未同步分段加载中的骨架屏盖住本机刚存的行、两处按压在减弱动效下没有过渡、从记录 tab 新增后首页的反馈等切回首页才播）。真实云端核对（list 条数与库计数、分页、配对状态、导出、耗时）留给 #192。真机、读屏实听、系统减弱动效实机未验证；机型切换和小屏实测按维护者决定不做。#197 实现时发现、本 epic 没修的既有问题（合并前按源码复核）：绑定页 `.hero-icon` 的入场动画和 `.tab` 的过渡，欢乐时光页和经期页的 `.list-item`，设置页的 `.menu-item`，减弱动效覆盖只写在 `app.wxss`，被页面里的同名规则盖掉；经期页和欢乐时光页的减弱动效块写在 `.load-failed`、`.retry-btn`（经期页还有 `.list-retry`）的过渡之前，同样不生效。#190–#198 的票未关闭。

2026-11-14：epic #189 收口（#192 部署与真实云端核对、#199 整体验收）。上一条记下的减弱动效覆盖问题已在 `e6e5ff0` 修好：覆盖移到层叠里压得住的位置，护栏改为按层叠判断减弱动效下实际生效的值；`f35e245` 补回检查：每个可点控件带自己的 hover-class，并写进 `:active` 规则。#186–#188、#190、#191、#193–#198 已关闭，#192 部署核对后关闭。

部署：`dataOp` ← `22e34a8`（官方 CLI，只部署 `dataOp`，云端安装依赖），Room 生命周期四个函数没有部署。部署前下载线上代码比对为 `9f02225`，旧代码留作回滚；部署后下载回读，5 个文件与 `22e34a8` 逐字节一致，SDK 仍为 `3.0.4`、`2.10.0`、`1.4.1`。真实云端核对在开发者工具模拟器里做（绑定同一 Room、维护者身份，这是核对清单允许的替代）：list 条数与小程序端 `count()` 一致，`_id` 无重复，未触达分页；应答只有 `code`、`data`、`roomStatus`（`paired`），记录不含成员标识；进行中经期的新增、再新增、补结束日、删除，未来日期欢乐时光被拒，过去日期的增改删，本人一侧的「我记的」，导出条数与 list 一致，都通过；部署后首次 list 经期 2766 ms、欢乐时光 483 ms（含冷启动），热调用约 420 ms；核对时写入的替身记录全部删除并回读确认。条数和日期只留在本地。没有回滚；依赖新字段的小程序版本尚未上传。

验证：`npm run verify` 在 `f35e245` 上通过：依赖、语法 149 文件、1188/1188 测试、clock、Room artifacts、坐标命中；`git diff --check 0a990b6..HEAD` 无错误；Room 生命周期四份产物和 `_shared` 自 `0a990b6` 无改动。调用次数由 harness 钉住：`tests/home-sync.test.js` 的「each home show reads the two lists and makes no Room lookup」（首页一次显示 2 次 list、0 次 `getMyRoom`），`tests/record-edit-page.test.js` 的「period: from the shown home, the editor reads no list, the save is one add, and the return refresh lists each kind once」（从首页的记录入口到保存后回首页刷新完，合计 3 次），这两条单跑 2/2 通过。

开发者工具运行态：模拟器当前机型 iPhone 12/13 (Pro)，实际视口回读 390×844，基础库 3.18.0。用替身 Room 和替身 `dataOp` 应答（延迟 600 ms，记录全是替身，不碰真实云端；存储整份备份，结束时还原并核对一致）跑 14 项，全部通过：首页一次显示 2 次 list、0 次 `getMyRoom`，页面里只有替身记录；从首页切到记录 tab，行在云应答到达前已渲染；两个分段切换不读取；下拉刷新两类各读一次，行保留；经期编辑页打开，时长提示按共享记录给出「比你通常的 4 天长」；经期保存 1 次 add，回到记录 tab 新行已在；经期删除 1 次 remove，回到记录 tab 行已移除；「这一天已有经期」提示出现（编辑那条／仍然新建），选仍然新建只 add 一次；欢乐时光编辑页打开，保存后落到欢乐时光分段，删除后行已移除。结果在 `.scratch/close-189/runtime-result.json`，带 app-pages-utils 源码指纹。编辑页由入口照常拼 URL、交给 automator 打开：automator 驱动下由页面内 `wx.navigateTo` 打开的页面在这个模拟器里常常退不回，删除流程本身在 automator 打开的页面上 4/4 退回记录 tab，细节见 `docs/devtools-verification.md`「点击与截图验收」。

文档对齐：独立核对 README、CONTEXT、ADR-0007、ADR-0008 和 ADR 索引与代码，修正了以下几处。ADR-0008 补充漏改了「创建时接收取客户端的方式与状态回调」，读共享记录的也只有经期编辑会话。README「Verification」的设计守卫不变量清单把颜色说重了，又漏列了状态通道、动效 token、JS 时长和按压缩放区间四条。CONTEXT 缺 `memoryMonthGroups`、`pageVisibility` 两个模块，还有两处「首页」应为共享记录。ADR 索引的 0001 标题不全，0007 的范围没含两次补充。ADR-0007 与代码一致。

父规格的 37 条 Implementation Decisions 逐条核对，表在 #199 评论：35 条已实现；决定 15 里另一位成员一侧的记录作者、手机上已发布旧版的读写未验证；决定 17 的回滚没有演练。决定 6 附注：记录条数恰好是 1000 的整数倍时，会多读一次空页。

未验证：真机、读屏实听、系统减弱动效实机；另一位成员一侧的记录作者；手机上已发布的旧版对新 `dataOp` 的读写（请求形状由 `tests/data-op-list.test.js` 覆盖）；回滚；列表失败、重试、Room 需重新绑定等失败状态没有在运行态真实触发，只有 harness 覆盖；上一条列出的评审修复可见变化没有在运行态逐项核对；没有截图（项目窗口最小化）。机型切换和小屏运行态按维护者决定不做。残余风险：部署后首次 list 2766 ms 含冷启动，接近 `dataOp` 的 3 秒超时，冷启动时遇到要读多页的集合可能超时。

2026-11-21：epic #200（UI 与前端评审收口：#201–#248）集成分支 `epic/200-ui-frontend-convergence` 最终验收，390×844 模拟器运行基线 `9f32a0f`（评审修复另将经期编辑页 `.content.has-fixed-edit-actions` 底部预留由 `368rpx` 调至 `376rpx` 以覆盖 320px 与 `--font-size-body: 30rpx`，经 `tests/narrow-screen-geometry.test.js` 验收，未重跑 390×844 模拟器截图），完整门禁 `npm run release:prepare` + `npm run verify`（语法 163 文件、测试 1357/1357、clock、Room artifacts、320/375/430 坐标命中）与 `git diff --check` 通过。要点覆盖：2027 年节假日与离线生成脚本；护栏展开共享 `@import`/`include`/`template` 与 ADR 0009；新建草稿同日恢复/放弃与「记结束」路由优先；进行中经期覆盖日行入口与更早空白日补记（ADR 0007 补充）；应用内共享确认面板承载删除、开始日归属三选、解除绑定、重新同步、导出与分享失败；首页状态行统一十态并退役提醒行、推迟版预测说明与去「置信度」、本月小结主次分明且一条一行、左上角「图例」直达与可点欢迎条、当日含义句与记录行「›」、选月浏览年分离、两档色带对比度与主/ghost 记录入口、骨架同形冷显示与模板字段裁剪、TA 新记录到达亮一次；绑定页等权入口与「房间建好了」、隐私静态邀请图与设置/首页再发邀请、冷启动并行校验预载、解绑后果与回房间指引、房间失效平常话文案；记录 tab 可见投影与加载占位/零记录/弱态经量/展开同色；编辑页动作标题、必填/选填两卡、作者标注与行内归属提示；七页顶栏、房间码/复制、三页分段、三处整行玫瑰重试、底部弹层家族、表单控件、玻璃与三类按钮结构、空态/文字对/关键帧收拢；死代码与未用图标出包、sitemap 禁止收录；语义 token、五档文字透明度与新字号阶梯；保存/建房轻触感、读屏名带值与 `radiogroup`/`alert`/`status` 语义、touchcancel 复位与日期单行不拆行。

运行态证据均来自当前模拟器实际视口 390×844、替身 Room（`ABC123`）与 `standin-*` 构造数据，且均经 `compiled-module-challenge` 确认为 `current`（配置、proof 与存储快照全部恢复核对一致）：草稿恢复/放弃与记结束优先级（4/4）；进行中上月覆盖日与更早空白日补记（2/2）；六处共享确认面板打开、文案、危险键与遮罩/×取消（含经期与欢乐时光两编辑页删除面板，以及设置页重新同步确认完成并出现「已重新同步」toast）；首页十态与对应预测说明、推迟说明与「记经期」入口、本月小结主次层级与逐条成行、图例直达与欢迎条可点、预/已公布与未公布节日/调休含义句与记录行「›」、两档色带与主/ghost 操作、骨架换日历零偏移与箭头/选月同月同几何、TA 新记经期与欢乐时光回首页各亮一次且下次清空；配对等权入口、邀请直达与输入去空白加入、建房与静态邀请图、设置/首页等待再邀请、waiting→paired 转场欢迎、冷启动约 800ms 提示与并行在途复用、校验失败与无 Room 停留、非归档解绑返回指引、替身 Room 失效后的首页行内（「已不在这个房间」）与设置导出弹窗新文案；记录 tab 按钮文案、loading 三格占位、零记录、两组可见投影与年/月折叠、三处刷新/校验失败整行玫瑰重试与点击恢复（首页、记录两段、绑定）；两编辑页两卡、结束日占位、作者、行内归属与固定保存区、跨年日期范围 `2024年12月28日–2025年1月2日` 单行不拆行（实测高 27.2px）、顶栏返回键点击返回；`pages/memory/memory` 兼容路由共享顶栏「欢乐时光」与实际跳转落到记录 tab 欢乐时光分段；设置页使用说明 6 段四项主题与共享浮起几何、三页分段、房间码/复制样式与七页当前字号/五档透明度观感及几何无越界均 PASS。

R1–R10：R1 不声明 darkmode，OS 窗口观察均因失焦/遮挡拦截未能取得浅/深三项对照，三项保持 unverified；R2 观察三个原生日期滚轮均为浅色，选自有底部日期面板，三字段选择/上下限/ARIA/遮罩/×/模拟器系统返回 PASS，真实 drag 因与既有 monthPicker 健康对照同现通用 automator→WXS 接缝而 unverified；R3 首页三弹层会穿透下拉同步，加共享遮罩 `catchtouchmove`、`page-meta` 锁滚与弹层期禁下拉后复查 PASS；R4 首页与记录原生加载点均被自定义顶栏遮住，改用首页同步胶囊与记录「正在刷新」status 行后复查 PASS；R5 吸顶下沿两侧 RGB 通道差 0–1（≤8），加 1px 白色 8% 发丝线后复查 PASS；R6 三色团在首页均有露出，不改；R7 补记过去日两卡展开时保存键完全在首屏外，改经期编辑页底部固定保存/删除区并在备注 focus 隐藏/blur 恢复，真实坐标 focus/blur 复查 PASS；R8 模拟器未复现原生分享面板取消，按票面 fallback 以「会跳转」保留分享中标记；R9 因 OS 窗口失焦/遮挡拦截未取得调大微信字体后证据，按规则记 unverified 且不改实现；R10 真实聚焦发现编辑页缺玫瑰描边，改为 `bindfocus`/`bindblur` 切换共享 `.form-control-focused`，bind-code、memory-note、period-note 三字段真实坐标 focus/blur 复查 PASS。

下发体积是桌面 Node.js（v24.22.3）平台 harness 构造数据，不是手机或模拟器性能数据：记录 tab 首次显示累计 UTF-8 setData 字节原始 before→after 依次为 26,533→9,814 B（13+50）、81,766→29,997 B（39+150）、317,740→49,941 B（39+300 长备注），次数 3→2；后续共享预测门槛文案后的最终回归值为 9,894 / 30,077 / 50,021 B，仍全部低于 46 / 141 / 386 KiB 基线。

未验证：读屏实听（VoiceOver / TalkBack）；安卓实机物理返回键；真机触感；系统减弱动效实机开关（开发者工具无运行态开关）；R1 系统浅/深对照；R9 微信字体放大；真实下拉手势关闭（通用 automator→WXS 接缝，仓库真 WXS 测试覆盖但不冒充模拟器物理手势）；设置 tab 页系统返回（`wx.navigateBack` 在四处确认面板均报 `Uncaught [object Object]` 且保持 open，非有效安卓返回模拟）；原生分享面板取消与首页 `onShareAppMessage` 实际卡片；归档解绑后的「我来建房间」恢复指引；分享失败面板三选实际动作；首次进入记录 tab 仅 periods 失败时的 `--` 概览与首次失败卡实际重试；400ms 快校验绝不出现提示的独立运行采样；启动 URL 内编码空白邀请码；淡入关键帧（`pageEnter` / `recordAppear` / `dayDetailFade`）动态逐帧观感（仅验终态画面与静态定义）。选择器 `tap()` 不证明真实坐标可达；`SelectorQuery.computedStyle` 逐值读取因 automator 克隆报错未用；多机型与小屏运行态按维护者 2026-11-06 决定不做；代码质量仅有 2026-10-30 历史扫描，本轮未刷新。本 epic 未改云函数，未部署。

2026-11-24：epic #249（#250–#262）视觉/交互权威文档与最终运行观察收口。`DESIGN.md`、`docs/motion-and-interaction.md`、`CONTEXT.md` 已对齐实际落地的卡内分段轨道与激活按压、七页顶栏补偿、完整密度 40/30 色带槽与右向 1rpx 搭接、sticky/blur、双快捷圆角、邀请/欢迎与小结横幅、两编辑页单保存固定栏、玫瑰微提示条、双向输入焦点、惯性锁、把手微光、逐弹层 reset、记录仪表盘与骨架、设置名片与四大帮助、棱镜顶缘、语义 token/纯白收口、recap 导轨及 1000×800 邀请卡。运行观察发现日期滚轮 picking 时原生 disabled 按钮被 UA 灰白样式覆盖，本票以 `button.date-picker-confirm[disabled]` 保持玫瑰底/海军字作最小修复；新增断言先红后绿，运行 computedStyle 回读为 `rgb(232,144,158)`、`rgb(10,14,39)`、opacity 0.55。

自动化：`npm run verify` 实跑 PASS dependencies、166 个语法文件、1419/1419 测试、UTC 与 Asia/Taipei clock、Room artifacts、320/375/390/430 坐标命中。OKF `lint --ci` 扫描 35 份文档，34 份已迁移、0 error、2 条既有 `docs/devtools-verification.md` 外部绝对链接 warning，退出 0；motion 文档已补 reference frontmatter。Impeccable 覆盖 11 WXML→7 HTML、4 份共享 WXML 内联，31 个既有候选（14 cramped-padding、8 dark-glow、7 radial-halo、2 side-tab），当前工具退出 1，未记为零告警或通过。

D1：当前模拟器未切机型，MCP `systemInfo` 为 iPhone 12/13 (Pro)、`windowWidth=390`、`windowHeight=844`。六行 2026 年 11 月日历在主项目 9420 的替身房间中执行真实 `pageScrollTo`，fresh compiled-module current 结果回读 scrollTop=86、源码指纹 `d8cab0e13a75853cb43fc7e36fc6702dfaf6132f413453b010ddf99e9c06ab6e`；sticky 源码与静态护栏为顶部 0.86→底部 0.94 海军渐变和 `blur(6px)`，current 截图中月份与状态行在色带穿过时仍可读，未见需要升到 0.92 的干扰，因此代码与文档选择保持 0.86。证据：`docs/evidence/issue-262/home-six-row-d1-390x844.png`、`D:/agents/projects/敏敏子日历/.scratch/standin/issue-262-current/d1-check/`（含 current sidecar 与恢复报告）。

D2：上游 24 位候选 331,567B 已触发量化；本票在主项目回读未变的最终资产为 1000×800、73,940B 的 256 色有序微抖动 PNG，打包媒体总计 80,164B。整图暗部与玻璃心目视未见明显色带，最终继续选择量化版，不回退 24 位。fresh current 等待房间的分享 payload 为 `/images/invite-card.png` 和启动路径中的替身码 `ABC123`；图像为 `images/invite-card.png`，替身邀请条与 current payload 结果在 `D:/agents/projects/敏敏子日历/.scratch/standin/issue-262-current/room-slots/`。原生微信分享面板与实际卡片预览未验证。

正式运行证据全部在主项目 `D:/agents/projects/敏敏子日历`、9420 的 `withStandin` 中重新采集，只用 `ABC123` / `standin-*`，未切换模拟器机型；每张采用图的 sidecar 均为 `runtime.status=confirmed`、`method=compiled-module-challenge`，源码指纹统一为 `d8cab0e13a75853cb43fc7e36fc6702dfaf6132f413453b010ddf99e9c06ab6e`。覆盖绑定初始/创建/加入/建房凭证、首页两密度与单日/连续/跨周/今天、邀请/欢迎、快捷两路由、选月/当日/详情/图例/预测/小结、记录两分段与仪表盘、两编辑表单和固定栏、两类日期面板、删除/设置/绑定确认、设置四大帮助及双向交叉弹层、首页与记录页首次 loading→loaded。公开 12 张替身图只在 `docs/evidence/issue-262/`，均已由 fresh current 替换；原始 captures、日志和恢复文件留在主项目 `.scratch/standin/issue-262-current/`。成功阶段的恢复报告均核对存储 salted hash 一致、`wx.cloud` 与原 accessor 还原、stub 移除且关键 wx 方法存在。

环境根因与恢复：此前 probe 持续缺失不是 refresh 能修复的问题，而是主项目 `project.private.config.json` 的 `ignoreDevUnusedFiles: true` 会过滤没有业务引用的 `utils/__captureProbe.js`。本轮仅在主项目临时将该私有配置改为 false，close → runtime-proof prepare → open/auto 9420 后，`require` 返回匹配 nonce/sourceFingerprint，全部正式图重新采集，未沿用 runtime-unconfirmed 图。采集结束已 runtime-proof clean、恢复 true、close/open/auto；最终 preflight 的 CLI service/login、automator TCP、loaded project.config.json、项目窗口和最新页面启动全部 PASS，`utils/__captureProbe.js` 与 `.scratch/runtime-probe.json` 均不存在，主仓库 tracked 工作树干净。首轮 orchestration scratch（位于 `D:/agents/tmp`，现已过期，不再作为可打开证据）对账为 42 processed / 3 pending；现行可复核证据以 `docs/evidence/` 公开图片与本日志汇总为准；经下述原生 touch 补证后收束为 **43 required processed / 2 conditional optional skipped**；把手拖拽/同帧 reset 与 picker 真实惯性按父规格明确保留 unverified，不写成通过。

原生 touch 补证（均在主项目 9420、withStandin、fresh compiled current 内，非 OS 键鼠）：`.quick-btn.btn-ghost` 以 `Element.touchstart` 按住后读到 `matrix(0.95,0,0,0.95,0,0)`，按钮海军底 `rgb(10,14,39)` 随按钮缩放，宿主 `transform=none`、`background=rgba(0,0,0,0)`，current 按住图未见静止黑边；touchend 后 220ms 仍为 0.95，1120ms 恢复 `none`。导航仅用 mock 记录 URL 以保留同页测量，未替换触摸序列。证据 `docs/evidence/issue-262/quick-ghost-touchstart-390x844.png` 与 `.scratch/standin/issue-262-touch/touch-quick/`。共享把手 touchstart 由 22% 白变为 55% 玫瑰并有 current 图 `sheet-handle-touchstart-390x844.png`；但 raw touchmove/touchend、trigger、dispatchEvent、MCP changedTouches 四条路径均未驱动 WXS，transform 始终为 0、release 日志为空，双弹层读数不变不能当作 reset 通过。picker-view 的 raw 与 MCP 两路触摸均未产生 pickstart/change/pickend，`datePickerPicking=false`、draft 不变，未使用 `page.callMethod` 人工补造事件；失败图 `date-picker-touch-unverified-390x844.png` 只证明接口未产生目标手势，不能作惯性通过证据。各阶段恢复报告均核对存储哈希、wx.cloud、stub 与 wx 方法。

memory 兼容路由结论：首次 `reLaunch('/pages/memory/memory')` 后 1.8 秒采样的页面栈仍只有 memory、画面空白，`switchTab` 尚无回调；继续观察后同一个 `switchTab('/pages/period/period')` 回调为 `switchTab:ok`，页面栈进入记录 tab 欢乐时光分段，fresh current 图为 `docs/evidence/issue-262/memory-compat-390x844.png`。目标 console 过滤 `switchTab|routeDone|getPageTypeById|pages/memory/memory` 无命中，但缓存无命中不证明 console 干净。这是首次导航期间的延迟/时序现象，不是持续空白缺陷，因此未改业务代码；真实用户路径上的时延仍不 extrapolate 为真机性能结论。

未验证：真实坐标可达；把手拖拽与同帧 reset（官方注入未驱动 WXS）；真实滚轮惯性及原生 pick 事件顺序（官方注入未产生 pick 事件）；键盘完成栏、原生 toast 外观、原生分享面板与实际卡片；VoiceOver/TalkBack 实听、真机触感、系统减弱动效实机、物理系统返回、键盘顶起和低端设备性能；memory 兼容路由在真实用户路径中的时延。小屏微信运行态、多机型矩阵和真机按维护者决定不做。代码质量面板本轮未刷新（preflight 回读最近扫描为 2026-11-21，13/13、主包 555,612B）。未截取或上传真实房间画面、真实日期/备注/房间码；存储快照只由 withStandin 用于本地恢复与哈希核对。未做真实云写入；本 epic 未改云函数、未部署。

2026-11-24：#249 集成评审修复收口（#251、#253、#254、#257 与六组现行文档冲突）。日期面板保留 ended pick 的 generation/openedAt 边界，晚 final change 重锁，confirm 自身渲染屏障等待屏障前 change 后提交最终 draft，并过滤无 activePick/leaving 后事件；真实 WXS 按 sheet 保存 `{ token, instance }`，RAF 校验双重身份且 touchStart 作废旧 clear；memory 移除 `actionsHidden: noteFocused`，focus/blur 仅切玫瑰描边而固定保存区始终可见。复制键拆分设置默认实色与绑定凭证淡底胶囊，把手统一 `--duration-press`，首屏描边登记 6px、图例登记 full 胶囊、邀请淡底与快捷 ghost 海军底/24rpx、焦点只改玫瑰描边等说明均回对齐实现，未改父 spec/issue 正文。

自动化：受影响定向套件 533/533；完整 `npm run verify` 为 dependencies、166 个语法文件、1426/1426 测试、UTC 与 Asia/Taipei clock、Room artifacts、320/375/390/430 坐标命中全 PASS；OKF lint 扫描 35 份文档、0 error、2 条既有外部绝对链接 warning。图像/包内容定向 10/10。Impeccable 覆盖 11 WXML→7 HTML、4 份共享 WXML 内联，仍为 31 个既有候选（14 cramped-padding、8 dark-glow、7 radial-halo、2 side-tab），工具按既有退出码问题返回 1，未记为零候选或通过。

#254 单位裁决：票面「最小高度 82rpx」与现行账本不一致，不能缩成容纳不下槽位的 82rpx；保留 full 内容最小值 159rpx（390px=82.68px）及 full160/compact148 cap。`tests/narrow-screen-geometry.test.js` 的 `a calendar row never drops below the cell content minimum; full density scrolls instead of squeezing` 直接断言 159rpx/82.68px/160rpx，完整密度 40/30 色带槽测试继续通过。

运行证据重新绑定修复源码 commit `48e830efdcafe7d6e5c9393c4707b099be5f8cb3`、app/pages/utils 指纹 `dd4ae9066ede02cf355771a100cde14853a394b9117f92353304f6e6111e3612`。同一官方 DevTools 9420 改开修复 worktree，在 withStandin、临时 worktree 私有 `ignoreDevUnusedFiles=false` 与 compiled-module runtime-proof 下重跑完整 current/touch 场景；主检出 tracked 与私有配置未改。最终矩阵 45 格为 **43 required processed / 2 conditional optional skipped**，SHA-256 `c5b32f6e5a5e3c87854f7cea84b3f6fadb5def87e2ae5c6a75d3ceb16185cff9`；54 份采用 sidecar 全为 confirmed current，29 份 phase restore 均核对 storage hash、cloud/accessor、relaunch 与 stub 清理。16 张公开 PNG 只含 ABC123/standin 数据。

D1 保持 0.86：fresh current 六行滚动 scrollTop=86，月份与状态行可读，无需升 0.92。D2 保持 1000×800、73,940B 有序微抖动量化邀请卡，媒体总计 80,164B。日期 current 场景实测 confirm 先 picking=true，屏障前晚 change 将 draft 改为 2026-11-21，最终 startDate 同为 2026-11-21并关闭；memory current 实测 focus/blur 固定区均 display:block，新增 `memory-focus-fixed-save-390x844.png`。quick 原生 touchstart 的 0.95 缩放与海军底/宿主透明通过。把手 press 玫瑰微光成立，但 raw/trigger/dispatch 未驱动 WXS、handle MCP 两次 timeout；picker raw/MCP 均未产生 pickstart/change/pickend，真实惯性与拖拽按父规格作为 conditional optional skipped/unverified，旧指纹 MCP 图未采用；矩阵按 finite-batch 对账为 complete，但这只表示所有必需项已验收、两个条件项已记录缺口，不表示两项手势通过。

环境恢复：采集期间 automator/computedStyle 与基础库重载故障均先 close/open/auto 恢复，只有完成场景及恢复核对的结果被采用。结束后已 runtime-proof clean，worktree 私有配置恢复 true，probe/proof 不存在，关闭 worktree 并恢复主检出 open/auto 9420；最终主检出 preflight 的 CLI/login、automator TCP、loaded config、项目窗口与最新页面启动全部 PASS。未验证：平台未承诺的任意晚到原生事件完整全序、真实滚轮惯性、WXS 物理拖拽/同帧 reset、真实坐标可达、键盘完成栏、原生 toast/分享面板、VoiceOver/TalkBack、真机触感/物理返回/系统减弱动效与低端性能；小屏、多机型和真机仍按维护者决定不做。未做真实云写入或部署。

2026-11-24：首页「记经期／记欢乐时光」与编辑页左上返回键“经常没反应”复发排查，基线为已发布 main `d6adec4527becab1ad714fd74ea43ca38d956f2e`。维护者明确本次发生在 Windows 微信开发者工具模拟器，鼠标移出再移回后同一按钮立即恢复；这与 2026-11-13 的实证相同，官方社区也有同类 Windows 模拟器报告（https://developers.weixin.qq.com/community/minihome/doc/000046d5c5c270e19f445021e61400），不是本轮业务按钮或导航代码回归的证据。

本轮在 ABC123 / standin-* 替身房间中取得：39/39 事件投递（两快捷与返回连续 tap、touch 中心/边缘）；12/12 真实 navigateTo/navigateBack 与页面栈转换；59/59 真实坐标操作（中心、原边缘、返回后立即重开、弹层 leaving、后台 refreshing）；快速双击未产生重复编辑页。所有阶段均核对存储和 cloud 恢复。当前源码的普通点击、边缘按压、导航与快速双击路径均未复现产品故障，因此未加业务兼容层。

既有 DevTools 触摸恢复候选在本机当前安装包上重跑离线回归 10/10，基线/候选模块 SHA-256 与清单一致。经维护者 2026-11-24 明确授权，使用白名单脚本备份完整 app.asar、仅替换 `js/24f0d258ad7b8a2049c853385e9ad11c.js`、官方 quit/open 重开。安装后窗口捕获全黑，健康图例坐标对照不成立；回滚官方基线后同样全黑，故不能把该现象归因于补丁，也不能用 selector 结果冒充补丁有效。已按脚本回滚，当前 app.asar SHA-256 恢复 `cef1071676114f3884466cb7cba2ea299c04c31fcc3bbe3c23eb4570b7c0053a`，项目 preflight 全部 PASS，probe 未使用，未提交/推送/部署。

随后维护者选择官方修复路径：官方 `2.02.2609240 Stable` 更新说明明确包含“修复模拟器需要 touch 两次才能生效的问题”。官方 Windows x64 安装包 196,799,080 B、SHA-256 `fb416fd03b51d92b6ec82b83f56f861fe6a6b2b1ceb3f9e54fa3e7fddffe9a2c`，腾讯签名有效；已在 `D:/agents/run-evidence/wechat-devtools/20261124-stable-touch/install-before` 保留上一版完整安装副本（4241 文件、1,068,093,459 B，逐数一致）。安装后 `resources/app.asar.unpacked/package.json` 回读 `version: 2.02.2609240`，当前 app.asar SHA-256 为 `697593c4702e4d2fca2abb56635be6433dff89869249512ab0a15436ae96a08a`。项目重开与 preflight 全 PASS，真实导航 12/12、完整 verify 1426/1426 PASS。OS 窗口捕获在候选、旧基线和官方 Stable 上均全黑，因此没有继续盲点；改由维护者在 Stable 中保持鼠标不离开模拟器，连续 2–3 轮点「记欢乐时光」→左上返回、「记经期／新增经期」→左上返回，回复“全部正常”。官方修复已覆盖实际复发路径；上一版完整安装副本保留用于回滚，不擅自删除。

2026-11-24 retro / neat-freak 收尾：transcript 审计定位四类改进并全部落地。`tests/tools/actionHitTest.cjs` 接入现有 `test:hit`，在 320/375/390/430 四档覆盖首页两类快捷入口与共享返回键中心按压、可见表面边缘点击及遮挡负控；`runtimeProbe.mjs` 的 prepare/clean 自动关闭并恢复 `ignoreDevUnusedFiles`，保留其他私有配置，新增 3 项生命周期回归（先红 2 后绿 3），真实项目 smoke 回读 true、probe/proof 均不存在。文档补入官方安装器等待、原生坐标校准失败判据，历史 tmp 矩阵只保留汇总且不再声称可打开。Serena 项目记忆 `verification` 已通过正式入口更新并回读；共享知识库只更新现有 DevTools CLI 验收页，ingest 记录 `log/2026/11/20261124-192401-ingest-0bbf450d.md`，保留 pending 和其他会话 WPF 工作。最终完整 verify：168 文件语法、1429/1429 tests、clock、room-artifacts、coordinate-hit 全 PASS；本轮不改业务运行代码，无部署或云写入。

2026-11-26：epic #263 / #275 最终收口。对照当前源码、页面 harness 与测试注册表同步 DESIGN、动效与交互、CONTEXT：落定共享顶栏 14px 模糊与沉浸首屏、D2 顶光玻璃、输入槽与主按钮微高光、跨页凭证、首页减框与内嵌「今」、新槽位和今日暗缝、D1 邀请资产与六枚 108×108 底栏图标、几何图标/排印令牌、欢乐时光近月默认展开、经期三层控件、保存栏与记录页年月/顶栏刷新行为；清掉 81×81、旧 D1 数值、默认全收起、零毫秒折叠、display:none 保存栏和列表内刷新行等相互矛盾的旧规，没有另建目标稿。`npm run verify:target -- --tests 'tests/docs-index.test.js'` 为 5/5；相关文档/动效/记录/资产回归 140/140。

判定规则实测落定：D1 的 24 位邀请候选为 1,147,928B、候选打包媒体为 1,154,892B，均超过 115KB / 180KB 条件；采用 256 色 Floyd–Steinberg 误差扩散加索引蓝噪声微抖动，邀请卡 84,763B（低于 95KB），当前打包媒体 91,727B（低于 200KB）。D2 采用 `rgba(15,19,52,0.88)`，在画布 `#0A0E27` 与峰值 `#503773` 的全量文字/次级入口均 ≥4.5:1、非文字 ≥3:1，未启用 `rgba(18,22,61,0.90)`。

`npm run assets:check` 的八张 PNG 全部逐字节一致。`npm run impeccable:detect -- --target pages` 覆盖 12 份 WXML、生成 7 个页面 shim，返回 38 个 warning（cramped-padding 15、nested-cards 5、dark-glow 8、radial-halo 7、side-tab 3）。逐项回源账本在 `.scratch/standin/issue-275/detection-ledger.jsonl`：弹层 18/28/22+safe、滚轮 24rpx 侧内边距、输入槽和语义 rail 均在实际源码成立；玫瑰柔光只到已登记的主按钮/伪元素和情感装饰，radial 项是品牌极光。结合 current 画面未确认新的真实贴边或常驻粉雾缺陷，但检测器并非零告警，故不写「检测器全部清零」，也不为迎合规则改合规设计。

运行态只在微信开发者工具当前模拟器、替身 Room `ABC123` 和 `standin-*` 构造记录中执行，未转发真实云端调用。9431 上三次探针失败均未计证据；改到独立 9275 后，磁盘与编译模块 nonce `107b0854-4fb7-47ac-8597-a2daf0709f04`、app/pages/utils 源码指纹 `d3f074e3c4348b3012b78ca717e5c04eeb70820855d7cbd52f7d1b2aeced9ebc` 在截图前后一致。实际每格回读均为 `windowWidth=390`、`windowHeight=844`；最终采用 49 张 current 图，全部 65 条采集记录（含已修正的验收脚本尝试）经 `classifyCaptureEvidence` 都是 current，没有把 runtime-unconfirmed、旧包或历史图算作通过。每格 ledger、图片 hash、状态与恢复报告在 `.scratch/standin/issue-275/`。

| visual-scope 格 | 结论（均 390×844、current、有源码指纹） | current 图数 | 明确边界 |
|---|---|---:|---|
| bind-initial-created | 双琉璃心、沉浸顶栏、join/create 网格、创建后凭证与替身分享 payload 通过 | 3 | 涟漪逐帧、原生分享面板、物理输入未验证 |
| home-today-full | 完整密度普通今天与图例通过 | 2 | 选择器 tap 不等于真实坐标 |
| home-today-compact | 清爽密度普通今天与图例通过 | 2 | 同上 |
| home-period-today-full | 连续/单日经期今天通过，裁剪图见暗缝，源槽位 2rpx | 4 | 物理真机像素未验证 |
| home-period-today-compact | 清爽密度连续/单日经期今天通过 | 4 | 同上 |
| home-markers-navigation | memory+predict、holiday+memory、workday、今字回跳与稳定几何通过；官方触摸注入实测 transform `none → matrix(...,-12.6,0) → 0` | 5 | 物理手势和坐标未验证 |
| date-picker | 开始/结束/欢乐时光三字段均为 46/230/92/92px 几何，中央高亮、外置遮罩、惯性锁公开事件序列及取消通过 | 4 | 官方触摸未产生 pickstart，原生惯性与事件序未验证 |
| sheets-information | 预测主卡、结构化小结、长使用说明固定 chrome 通过 | 4 | `view.scrollTop` 不可读，真实内层滚动与 80ms 快甩未验证 |
| record-period | 首次骨架 CTA、周期概览、年折叠和顶栏「正在刷新」通过，无独立刷新行 | 4 | 物理下拉与坐标未验证 |
| record-memory | 共同点滴总数/本年、最近月默认展开、双行正文与手动网格折叠通过 | 2 | 读屏实听未验证 |
| memory-editor | 信笺、内凹书写槽、失败保留、保存、草稿恢复/放弃及确认删除回流通过 | 4 | 原生键盘/toast/失败 modal 外观未验证；modal 已显式 mock |
| period-editor | 三层控件、结束日展开、焦点保存栏状态、字段级错误与更新成功通过 | 4 | 软键盘与真实过渡帧未验证 |
| settings | 配对徽标、凭证复制回读 ABC123、数据双行卡、隐私分享及确认重同步通过 | 3 | 原生分享与坐标未验证 |
| brand-assets | 三枚原生 tab 图标 current，等待分享 payload 指向静态邀请卡；D1 与源图复核通过 | 1 | 宿主分享预览与物理高分屏未验证 |
| reduced-motion-and-semantics | 当前 ARIA role/name、弹层背景 obscured 开关及默认 reduced-motion probe=0px 通过 | 3 | 当前模拟器无法开启系统减弱动效；读屏、键盘和焦点恢复未实测 |

清理与恢复：每次 standin 均回读 storageMatches=true、`wx.cloud` 原 accessor 恢复、stub 移除、无缺方法；最终 `devtools:runtime-proof -- clean` 删除 probe/proof，临时本地 `project.private.config.json` 也已删除。最终完整 `npm run verify` 为依赖 PASS、172 个 JS 语法文件 PASS、1486/1486 tests、双时区 clock、Room artifacts 与 coordinate-hit PASS；`git diff --check` 无错误。未验证项还包括物理真机、VoiceOver/TalkBack、键盘、真实坐标与上述手势/系统边界；小屏运行态按维护者决定不做，由 320/375/390/430 坐标与几何自动化覆盖。隐私边界保持：入库日志只有替身码、构造记录和脱敏计数，不含真实房间、真实日期/备注或本机绝对路径。

### code-review 修复与最终复验

代码提交 `b73ad938ed7b488fa0ca1e476a4130ed6f6453df` 逐项处理 Standards / Spec 评审。H1 补齐共享 sheet mask、Home sticky、固定顶栏三类模糊面；H2/F2 清除折叠“即时切换”旧句并同步按压双拍；H3 将自然字距限定到按钮与非 display 标题；H4 由 `util.formatDisplayDate` 提供 `fullWeekday`，Memory 编辑会话只传选项；H5 保留已验收资产尺寸与字节，明确 108px 三倍输出和内部每像素 4×4 抗锯齿采样不是同一层口径。J1 由 `utils/syncPill` 统一持有 1600ms timer/lifecycle/clear，Home 与记录 tab 复用而业务文案仍归 `roomRecordsSync`；J2 由 `utils/wxWindow` 统一 windowWidth 的现代/legacy 回退；J3 动态条数改由 `formatQuantity` 投影，静态房间码文案使用可检索的 `\xA0` 常量，不再把 NBSP 藏进 WXML；J4 三处双层 disclosure/fold 结构通过 ADR-0009 的 `@import` 复用，ARIA/disabled 与外观修饰保留；J5 共用 high-pass；J6 只删除失效测试维度和 Memory 无消费者的 toggleLabel，Period ARIA 所需字段保留；J7 codec 仅保留有消费者的公开入口。F3 保留旧规格历史 `.92` 计算并明确当前 D2 为 `.88`，未恢复旧 token。所有结构性改动先得到旧实现失败的行为/所有权测试，再转绿；没有通过删除有效行为断言变绿。

F1 **done（当前微信开发者工具 390×844；不代表物理真机）**。追加诊断在提交 `f2343652b1d10f0fb4deef104c28b53fc0fd27ba` 修复了真实产品问题：`sharedBottomSheet` 是导入模板，`sheetDrag` 只在宿主页面声明时，模板中的 `bindtouch*` 没有进入该 WXS 作用域；现在由 `pages/shared/confirmation-sheet.wxml` 自己声明模块，宿主声明移除，页面测试展开入口同步保留模板 WXS。相同坐标和真实时间序列的 A/B 对照见 `f1-controls-before.json` / `f1-controls-after.json`：修复前 Settings 的 drag-zone、handle 和 Home owner 都保持 identity/open；修复后 Settings 两个输入目标均得到 85px 跟手并进入 `leaving/close`，Home 同样进入 `leaving/close`。这同时证明“handle 不冒泡”不是根因，未改任何拖拽阈值。最终当前模拟器复验中，停顿约 230ms 后两段约 30ms 快甩得到 80px 跟手、`leaving/close` 并最终 `closed`；过阈值 170px 后上推得到 `reset`、保持 `open` 且 transform 回到 identity。证据为 `f1-gestures.json`、`f1-results.json`、`sheet-help-pause-flick-leaving.png` 与 `sheet-help-upward-reset.png`。

内层滚动先做普通 view 红线留存：几何证明约 78.39px 溢出，公开 property 为 `view.scrollHeight/clientHeight/scrollTop not exists` 或 `null`，普通 view 的官方 `scrollTo` 返回 `Cannot read properties of undefined (reading '$$')`，合成 touch 的内容偏移为 0；`automation_evaluate` 的最小运行时探测也只有受限 document，不含可用渲染层选择/写入入口。随后在提交 `e00833cdae30f64fc3a59bf46283ac7c6a74cade` 使用微信原生 scroll-view，而不是外部或自定义组件。受控实验显示：`scrollY=true`、`scrollHeight=646` 并不足以让 flex grow/shrink 轨道产生滚动，固定 300px 且退出 flex 收缩的健康对照则能产生偏移；最终实现因此用 `flex: 0 0 auto` 和各面板自己的 max-height 轨道保留短内容高度与固定 chrome，不设置受控 scroll-top，也不改拖拽/lifecycle。最终同一 F1 路径中，官方 `element.scrollTo(0, 60)` 得到 `scrollHeight=646`、`clientHeight=565.07`、`scrollTop=60`、末条 topic 实际 viewport 偏移 60px，chrome 始终 `top=154.2604,height=69`；`sheet-help-after-touch.png` 直接显示滚动后的内容，预测/小结、日期面板、短确认与图例截图均未出现裁切、嵌套滚动或 ARIA 退化。合成 touch 仍为 0px，不把它当成原生惯性证据；MCP 对照的原始 `No current page` 只记为桥接边界。原始对照和最终数据分别保存在 `f1-overflow-results.json`、`f1-native-results.json` 与 `f1-results.json`。

原生滚动修复提交后再次重新执行全部 15 格，而不是沿用旧图：scope/required=15/15，processed=15、failed=0、pending/skipped=0；51 张最终截图与 51 条采集记录全部 current，390×844，runtime nonce 为 `ed591302-e3a4-4abf-a7de-7514a9ed02e8`，app/pages/utils 指纹为 `9f6699783adbc56cd48e58e5c6233db5f02706a8ba8981327ad905f82de2a8ea`。`audit.json` 为 `status=current`，每格均恢复 storage/cloud/stub。受影响 UI 的 bind join、Period editor 展开、Record 折叠、两档今日裁剪、固定 chrome、真实 60px 内层滚动及快甩/上推复位图已逐张目视复核。原始 38 个页面 shim 检测器 warning 及逐项披露保留在上文；原生改动后再次执行 `impeccable:detect -- --json --changed` 返回 37 个 warning，均落在原 38 项已登记的 cramped-padding、nested-cards、dark-glow、radial-halo、side-tab 五类中；共享面板 inset 已有逐页源码复核，没有据此改写或删除原 38 项账本，也没有把 shim 警告当成新运行态缺陷。

最终门禁：完整 `npm run verify` 为依赖 PASS、177 个 JS 语法文件 PASS、1493/1493 tests、双时区 clock、Room artifacts 与 coordinate-hit PASS；`npm run assets:check` 八张 PNG 逐字节一致（邀请卡 84,763B、打包媒体 91,727B）；`git diff --check` 无错误。probe/proof 与临时 `project.private.config.json` 已清理，standin 均已恢复。物理真机/原生惯性、VoiceOver/TalkBack、键盘、真实坐标、原生分享面板、系统减弱动效与真实过渡帧仍未验证；小屏运行态按维护者决定不做。

2026-11-27：epic #276 的 11 张审美与反馈子票全部落地。保留 Aurora Bloom 色板，完成首页状态关键段、经期记录内容层级、设置安静材质、欢乐时光自适应书写区、图例减框与具体关闭名、paired 双心、复制／密度失败反馈、未修改保存直接返回、大记录懒挂载与统一验收；ADR-0008/0009 的记录所有权和共享 disclosure 结构不变。未修改保存的测试驱动统一改为从修改前记录出发、经公开 UI 事件制造真实变化，失败矩阵也先修改字段，未为旧假绿场景放宽生产逻辑。

运行态仅在当前微信模拟器与替身 Room 验收。最终 15 张截图均为逻辑 390×844、编译挑战 current，app/pages/utils 指纹 `73c63083d868ee044c12756de151031dac75ecb9b686cba93a8c16410d6d8721`，nonce `7d74c4bd-7540-457d-935f-1eedd3f2c48b`；逐张检查首页、记录、编辑、设置、帮助、图例与绑定页。正式 `devtools:aesthetic-proof` 在同源指纹下确认 paired 双心 1／waiting 0、经期安静卡 3、设置安静卡 3、直接展开旧月份时记录行 2→3 且默认月保留、书写区 min-height 527.44px；每轮 storageMatches=true、stubGone=true。

大记录门槛先以 eager 测得 1000 条就绪／切换中位数 2102.86／495.84ms，触发懒挂载。最终 schema 2 复测显式使用 `mountMode=lazy`，结果为 2088.17／437.33ms，`decision=lazy-mounted-above-threshold`；总耗时仍高于 1500／300ms，故只声明按门槛实现并保留原始测量，不声明性能目标达标。每档 500／1000 条、5 次就绪与 10 次切换均完成且恢复真实存储和云访问。

当前会话 retro 三个候选全部落地：新增可复跑 `devtools:aesthetic-proof`；性能工具区分 eager/lazy，避免重复实施；临时编译探针只由 package-contents 拒绝发布，不再产生第二处文档索引噪声。DESIGN、动效交互、CONTEXT 与 DevTools 验收文档已同步，Serena 项目记忆 `verification` 经正式入口更新并回读；无新跨项目知识入库。最终完整 `npm run verify` 为依赖 PASS、185 个 JS 语法文件、1514/1514 tests、双时区 clock、Room artifacts、coordinate-hit 全 PASS。物理真机、VoiceOver/TalkBack、原生键盘／惯性／真实减弱动效和性能达标仍未验证；小屏运行态按维护者决定不做，由 320/375/390/430 坐标与几何自动化覆盖。

2026-12-02：epic #288 / #297 最终视觉与文档收口。#289–#296 的最终实现已对齐 DESIGN、动效与交互和 CONTEXT：去静态框月份与条件折角、快捷微图标、一体式信笺、同心分段、启动惰性/满码态、短分隔与只读小圆角标签、静谧空态与确认零记录微心、骨架 0.65 谷值、返回/关闭同族材质、小双心光学参数及邀请卡最终资产均已逐项回源。规格副本已有拆分记录，未重复或改写父规格。

评审修复先以红灯暴露 current-only 只验 nonce 形状、pre/post page-data 截断仍出图的问题，再统一 `createCaptureEvidenceContext({ projectPath, runtimeProof, wsEndpoint })`：probe 自动携带规范绝对 worktree，采集器自动从实际 ws URL 写入端口，current 同时要求本轮预期 nonce、worktree、端口、source fingerprint、module 与 method；`confirmRuntimeProbe` 继续比较 loaded/probe 的实际 nonce。devtoolsCapture、devtoolsStandin 与 impeccableAudit 使用同一上下文，不能只传指纹冒充 current。pre 或 post scan 截断均拒绝写图/账本，恢复完整扫描后可重采；两段 session/mp mock 已提取共享工厂且各负控独立失败。相关定向测试 30/30 PASS；最终完整 `npm run verify` 为依赖 PASS、187 个 JS 语法文件、1540/1540 tests、双时区 clock、Room artifacts 与 coordinate-hit 全 PASS。

原 31 格图是在缺 worktree/端口绑定的旧合同下采集，本次未回填 runtime/溯源字段，也不继承其 current 结论。新证据仅在当前模拟器、ABC123 与 standin-* 替身 Room 重新采集，未切机型，实际每格均为 `windowWidth=390`、`windowHeight=844`。31/31 required 格经图像读取工具逐张目视通过，最终采用 31 张全帧 + 24 张裁剪，共 55 张 current；run-01 为 compiled probe 未加载的空账本，run-02 与 run-03 合计 59 条采集记录全部 current，无 stale/runtime-unconfirmed/historical-unbound。源码指纹 `0362d5bd71983a140680476a0fe5a40d0ebbeecaec0e92dd110a20d38452d5e1`，nonce `80fc6966-e70e-4073-bf2e-e1881c8e3692`，规范 worktree 的公开路径 SHA-256 为 `cbdb6f38517eb890bab2bed8613b6e0ffd387770243d41d35eceac9f3c4444c2`，实际 ws 端口为 9437。run-02 的小结/当日详情缺同日 Memory，四张图被明确拒收，run-03 以同源码、同 nonce、同 worktree/端口的四张图替换；31 张精选公开图、逐格摘要与安全投影在 `docs/evidence/issue-297/`，完整 scope、含规范绝对 worktree 的本地账本、视觉审查和恢复历史保留于 `.scratch/standin/issue-297-review-fix/`。

`npm run assets:check` 八张 PNG 逐字节一致；最终邀请卡 95,148B、打包媒体 102,112B，SHA-256 `07bf83e742e473ef4d11f52056e3ac3b003c790bb25b0f4764d1a17c02e03b49`，图像目检未见目标暗部色带或标题间距退化。六个组件分别运行 `tests/impeccableAudit.mjs` 并显式传入本轮 proof 与 `ws://127.0.0.1:9437`；calendar/atmosphere 各 19 条、sheets 25 条、typography/feedback/motion 各 55 条匹配证据均只报告 current。此前 aesthetic-proof 与 Impeccable 静态检测结论保持其原有边界，本次未重跑 Impeccable context，也不以独立 aesthetic-proof 替代每张图自己的前后 probe。

恢复与边界：run-01 编译挑战失败但未写图/有效账本，run-01 至 run-03 每轮均逐份确认 storage 前后 salted hash 相同、wx.cloud 与原 accessor 恢复、stub 移除、六个检查的 wx 方法完整；最终 run-03 前后 hash 均为 `501ed77babba3cdbda40d56f453ef11d1f34ed1e9fbf9b5b31dc86a207bb2a04`，并 reLaunch 首页。`runtime-proof clean` 已删除 probe/proof，临时 `project.private.config.json` 已删除，最终 9437 preflight 的 CLI/login、automator TCP、项目窗口与页面启动均 PASS（项目状态文件检查按工具实际结果为 SKIP）。物理真机、系统 VoiceOver/TalkBack 实听、真实惯性、原生分享面板、微信内实际坐标、原生键盘/光标、真实脉冲时序与物理减弱动效仍未验证；selector tap/页面方法只证明可见状态流，不冒充实际坐标。小屏运行态按维护者决定不做，由静态几何和 320/375/390/430 坐标回归覆盖。`git diff --check` 无错误；未上传、push、部署或关闭 issue。

2026-12-03：retro 与 neat-freak 收尾。#288 已与全站审计改进合入本地 main；`--component all` 与单组件审计共用 nonce、规范 worktree、实际 ws 端口和 source fingerprint 的 current 合同，活选择器检查、账本发现与票据格式护栏保留。#289–#297 已带证据关闭，父规格按约定保持开放。新增 `evidence:check` 在关票前核对具名测试最终行号、提交与图片路径，真实复核九份评论共 54 个具名测试、54 张图片和 31 格 current 链接；动态模板、多行模板、嵌套模板及同行多链接误配均有回归。新增 `worktree:remove` 区分 removed、devtools-lock、remove-failed 与 orphaned-directory，只在显式授权时退出 DevTools 并重试一次，未注册或 orphan 目录不递归强删。`local-env-ops` 经 guarded wrapper 修正 Find-PathReferences 参数提示，技能资源闭包为 0 findings。

本次完整 `npm run verify` 为依赖 PASS、191 个 JavaScript 语法文件、1573/1573 tests、双时区 clock、Room artifacts 与 coordinate-hit 全 PASS；`npm run assets:check` 八张 PNG 逐字节一致，`git diff --check` 无错误。未重新部署云函数或小程序；#297 的业务源码指纹与本轮工具/文档改动保持一致，既有 current 视觉证据不因本次非业务文件改动失效。真实 IDE 锁释放时序、物理真机、系统读屏、原生键盘/惯性/分享面板、微信实际坐标与物理减弱动效仍未验证；小屏运行态按维护者决定不做。

2026-12-12：全站「晚风手账」。覆盖启动与配对、两档日历、图例与小结、记录双分段、两类编辑、设置与共享弹层，兼容入口沿用共享顶栏。更换主题和八张品牌资源；修复清爽日历节日与普通日期错位、加载格留白被背景简写重置、配对后邀请区空行。未改云端、日期与预测规则。完整 `npm run verify`：依赖、191 个 JavaScript 文件语法、1573/1573 tests、UTC 与 Asia/Taipei 跨日检查、Room artifacts、320/375/390/430 宽度 Chromium 坐标回归通过。`npm run assets:check` 八张素材逐字节一致。通用静态设计探针覆盖 12 份 WXML、7 个页面，返回 23 个警告：共用微光及背景 15 个，控件嵌套 3 个，内边距 5 个。复核后保留减弱的背景、焦点与选中反馈、分段与凭证操作边界；图例样本和滚轮使用固定槽位，菜单由行本身提供内缩。该探针不是零警告结果。

视觉证据为本地 `.scratch/ui-dec-review/` 的 23 组新旧离线投影和 `review.json`，用隔离平台测试数据、真实页面状态和模板样式，390×844 静态画布；覆盖单日、连续、跨周、今天与节日叠加、等待、空态、加载、部分同步失败等，清爽样本同周可见日期最大高差从 9.36px 降至 0。不是微信运行态截图。CLI 登录检查超时、9420 拒绝连接，MCP 也无法连接，未取得当前模拟器实际视口；微信内配对与分享、记录增改删、日期滚轮、键盘、手势、实际点按、读屏、系统减弱动效、真机和真实云端端到端流程未验证。小屏运行态按维护者决定不做。未发布小程序或部署云函数。

同日复盘后复验：`npm run verify` 通过 192 个脚本语法检查、1574/1574 项测试、双时区、Room 产物及四宽度浏览器回归。新增跨节日日期、经期带和骨架裁切实测，390px 注入旧样式能复现两类故障，移除后恢复。素材生成器共用应用色板，八张 PNG 逐字节一致；审计回执新增章节位置。设置运行证明改查偏好分组和邀请状态，模板与计数反例通过，微信实际运行仍未验证。

## 2026-12-13：月刻 · 墨玉（#298，#299–#327）

本地集成覆盖 30 条故事。九组验收分别核对日期、跨月、隐私、数据真值、房间、编辑与面板、全站视觉、性能、素材与运行。云函数、Room 协议和预测算法不变。没有推送、发布、部署、关票或发送真实分享。

- **日期与真值**　在完整和清爽两档分别核对选日、今天、目标日和跨月默认日期。合成数据支持从 6 月 1 日回顾至 5 月 28 日，6 月 12 日的两条明细可逐条阅读。六月唱片覆盖 1–5 日，四条欢乐时光分布在三日。预测日为 6 月 29 日，窗口为 6 月 26 日至 7 月 2 日，仅作文字提示。部分同步时未知项显示未同步，保留原生可读明细。
- **隐私、房间与编辑**　正文仅主动打开才挂载，退场、换房和解绑立即清除。独立复审验证了旧表单跨房、迟到旧内容、同文重复新增、已配对后的过期邀请、旧房导出和小结下方排队点击的修复。新房需要明确确认，同房可以重试并保留保存反馈。现有协议无法保证跨进程幂等。替身验证了编辑、取消、保存、删除、导出失败、解除失败与成功、主动重新加入。剩余成员访问及归档恢复使用合成数据走云函数处理路径。
- **视图与素材**　当前模拟器回读 390×762，部分无底栏或全窗视图为 390×844。核对十个运行视图和静态邀请、图标。八张资产可复绘为相同字节。邀请图 1000×800、71,989 B，入包媒体 80,351 B，应用图标母版不入包。320/375/390/430 布局、命中、合成对比单独在 Chromium 复验。微信选择器、官方 Element 触摸事件与物理坐标各自记账。
- **性能口径**　按相同数据和视口预热后，完整和静态模式各测 20 次选日、10 次翻月往返。用 `wx.getPerformance().now()` 对正确选日布局回读和 Canvas 业务绘制取 P95。测量不含触屏输入或系统合成。记录样本各覆盖 24 个月。
- **未验证范围**　物理触控和返回手势、触感、系统读屏实听、键盘光标与滚轮惯性、系统减弱动效设置、真机和真实对外分享。小屏微信运行态按维护者决定不做。IDE 旧代码质量扫描早于本轮配置，本次未上传。

业务提交 `75d2ad9fc5ef85ec677f561184cb9a382b4b8da4`，微信编译源码 SHA-256 `404a98bf9244ccfdd4f436dfac2f00e6376d61c743ab95e8b9905d90e7a9b3b3`。完整 `npm run verify` 通过 1908/1908 项测试、229 个脚本语法检查、依赖、双时区、Room 产物和四宽坐标回归。`npm run assets:check` 八张素材一致。替身已还原存储、接口及私有配置，编译探针已清除。截图与原始回放留在本地。

按[父规格](specs/2026-12-12-jade-calendar-redesign.md#L37-L72)复核。故事 1–4 见 `jade-flows`、`jade-welcome` 的启动与配对，5–18 见 `jade-home` 的两档日历、跨月、隐私与回退，19–21 见 `jade-vinyl` 的小结、逐条和复制，22–29 见 `jade-flows`、`jade-exit` 的记录、编辑、设置和退场，30 见 `jade-dial-life` 的遮挡与降级。上述目录均在 `.scratch/standin/<套件>/75d2ad9fc5ef/`，共核验 39 张替身图。早期原生截图中针尖被盘面遮住，改到透明刻度环后，1 日和 12 日对应位置均检出贝母色，拖动后原位命中为零，明细定位到 12 日第一条。共享面板的拖动与复位见 `.scratch/standin/jade-sheet-75d2ad9fc5ef/result.json`。

P01 见 `.scratch/record-performance/jade-324-75d2ad9fc5ef/summary.json`。500 条就绪/切换中位 694.83/286.85ms，1000 条 945.39/325.94ms。每档各 5 次就绪、10 次切换，累计 20 次列表请求，切换新增 0 次。折叠内容延迟挂载并复用投影后，1000 条切换仍比门槛慢 25.94ms。默认展开记录重建和自动化通道均有开销，保留原计时和阈值。**此项未达标。**

P02 见 `.scratch/standin/jade-dial/75d2ad9fc5ef/`。完整模式选日/翻月 P95 为 37.08/42.13ms，734 段绘制间隔 P95 为 8.90ms。静态为 36.15/41.07ms，无 Canvas 动画。两组空操作桥接往返 P95 各 1.07ms，独立计量。纯浏览无额外读取，静止、实际隐藏和被遮挡后绘制均为零。

### 2026-12-13 复测长列表（#324、#325、#327）

业务提交 `285a93418506fde0dff33d8db6e77cce0231ba1f`，微信编译源码 SHA-256 `b04180f67ec034b0e85c0f4ec5cdb179cc099f326d577d858dc561dc65b1147d`。首次只挂载当前分段，切换后复用已访问过且有内容的面板。隐藏分段不占布局，不接收新增、编辑或重试，离页后的切换也无效。换房立即清掉两段内容。微信验证欢乐时光首月 2 行，展开旧月后共 3 行，两次切换都只有当前分段可见。独立复审确认切到设置后的迟到操作不跳转、不读取，跨年移组、删空和按身份编辑保持正确。

**P01 两档中位数均达标。** 原有脚本、夹具、阈值和计时范围保持不变，包含自动化通信。下表按测量顺序列出就绪/分段切换中位数，单位 ms。每档 24 个月、5 次就绪、10 次切换，切换均为 0 次列表读取。运行视口统一为 390×762。

| 业务版本 | 500 条 | 1000 条 |
| --- | ---: | ---: |
| `4f41f64` 同机对照 | 711.33 / 284.91 | 1053.92 / 377.31 |
| `c7ece9f` 复用经期面板 | 746.39 / 307.99 | 1081.65 / 183.81 |
| `285a934` 复用两个面板 | 746.46 / 294.78 | 1084.79 / 218.39 |

最终原始记录见 `.scratch/record-performance/jade-324-285a93418506/summary.json`，面板验回见同目录 `panel-inspection.json`。500 条切换中位数距离上限只有 5.22ms，两档仍分别有 3 和 4 次切换超过 300ms。首个单向候选采样因运行条件不一致被拒绝，未计入。早期面板检查在展开提交完成前读取，现等待目标月已展开并核对实际行数。

P02 完整/静态选日 P95 为 37.17/45.00ms，翻月 P95 为 41.00/41.92ms，完整模式 688 段绘制间隔 P95 为 9.08ms。静态模式连同预热共 44 次原生布局回读，均无圆盘 Canvas。两档纯浏览均无额外读取，遮挡和实际隐藏后无绘制。按上文相同套件及 `285a93418506` 目录重验 39 张微信合成图、唱片指针、保存返回、设置退场和共享面板。恢复确认通过。完整检查 1913/1913、语法 229、依赖、双时区、Room 产物、四宽命中和差异检查通过。物理设备、系统能力及真实分享缺口同上。

### 2026-12-13 模拟器验收和关票核对

后续 UI 验收以微信开发者工具当前机型的模拟器为准，关票和发布无需真机实测。性能检查现在指出条件变化的字段，两次采样都缺日期时也会拒绝比较。计时和性能门槛未变。

分页回读 #298 的 30 张子票，原批次 19 张全部以 `completed` 关闭。加入仍开放的 #328 后检查按预期失败。定向测试 31/31、全量测试 1917/1917、语法 231 个文件、依赖、双时区、Room 产物及四宽坐标检查通过。本次只改验证工具和文档，未重测应用或部署云函数。

### 2026-12-13 墨玉日历整合复验（#298、#327）

应用提交 `60481829e7dd73afa1918cdd3361dd1f823ef7be`，业务源码指纹 `1d7c61ecb3b2e4d2da3ca7d669499acd6646a7dfeb236d15ef37d1f1ebf4c84d`。按[父规格的故事](specs/2026-12-12-jade-calendar-redesign.md#user-stories)和[九组验收](specs/2026-12-12-jade-calendar-redesign.md#testing-decisions)核对。以下编号可在本次本地验收记录中定位。当前微信开发者工具机型回读 390×762 和 390×844，取决于页面及原生底栏。17 组共 103 张替身图通过同一编译标记、工作树、端口、图片哈希及隐私检查，各组结束均确认恢复。图像与原始记录保留在仓库外。

| 验收组 | 故事 | 结果及证据 |
| --- | --- | --- |
| 1 日期对应 | 5–7、13–16 | `jade-home`、`navigation`、`dense` 核对首点与重复选日、五六行月份、双密度、横向翻月和取消。六行向下滚动约 271px 后月份和状态仍在顶端，盘与摘要滚出，末格、快捷入口和小结可见。月末、年界和跨午夜另有时钟及页面回归。 |
| 2 跨月回顾 | 8–12 | `jade-home` 在相邻两月往返，首尾无目标不循环，同日多条只停一次，浏览未新增读取。离线复核两侧天数、极长间隔、反转及静态入口。 |
| 3 隐私 | 3、7–8、21、29–30 | 首页预览及离场清理、跨房晚到响应、过期复制和分享资格均有反例。列表冲突先撤下作者与邀请，重试失败也不带码。系统读屏和实际分享接收端未验。 |
| 4 数据真值 | 10–11、14–21 | `jade-vinyl-stable` 核对跨月覆盖、同日多条、去重刻度、拖动、逐条浏览及复制失败重试。预测与实际记录分开，结束不详不填结束日。 |
| 5 数据与房间 | 1–4、17–18、27–29 | `jade-flows`、`jade-welcome`、`jade-sync`、`jade-exit`、`jade-routes` 覆盖加入失败与修正、创建、一次欢迎、空态、部分失败、重试、解绑和重新加入。普通同房启动每个集合各读一次，确有配对冲突时串行补读一次。跳转失败后重验、旧版缺字段与设置页并发已用离线乱序应答复核。 |
| 6 编辑与面板 | 21–30 | `editor-period`、`editor-memory`、`sheet-extra` 和 `sheet-6048182` 核对长文、计数、日期取消、保存返回、原文到底、标题固定和顶层关闭。隐藏期间允许取消，阻止迟到的写入。重开后按有效事件时间拒绝旧选择。重叠三选、草稿归属、未确认写入和重复提交另有页面回归。 |
| 7 全站视觉 | 1–30 | `views1797168738` 用同一组合成数据核对启动、首页、当日、唱片、两种列表、两种编辑、设置和导出确认，另核对邀请图和图标。三栏骨架、禁用、失败、空态、长文和减弱动效另测。四宽 48 组首页布局的 464 个离线坐标均命中。最密周两档共 56 个命中，无日期或带沿错位、裁字或碰撞。采样文字最低 5.34∶1，关键标记最低 3.33∶1。 |
| 8 性能 | 5–9、13、19、22、28、30 | `jade-dial`、`jade-dial-life`、`perf-60481829e7dd-16abd9f` 的结果见下。静态数字、无画布入口和遮挡停止绘制通过。 |
| 9 素材与运行 | 1–4、16、22–30 | 九个文件重新生成后逐字节一致。1024×1024 母版不入包，六个底栏图各 108×108，1000×800 索引邀请图 79,287 字节，入包媒体合计 185,038 字节。展开共享模板、236 个脚本语法、依赖、1,996/1,996 项测试、双时区、Room 产物、四宽坐标与差异检查通过。微信输入缺口见下。 |

两种模式分别预热后连续交替选日 20 次、往返翻月 10 次。从页面收到操作到原生视图首次回读正确选中格，完整与静态的选日 P95 为 38 和 37ms，翻月为 50 和 43ms。完整模式选日的 689 段圆盘绘制间隔 P95 为 9ms，静态模式无圆盘绘制。静止、隐藏和遮挡后未持续绘制。此计时不覆盖物理输入与整屏合成。500、1000 条记录各跑 5 次就绪和 10 次分段切换，中位数分别为 677.74/115.51ms 和 971.05/139.70ms，切换均未新增读取。

本轮未发现第二套运行主题，未降低原有守卫阈值，未改房间远程协议或预测算法。微信坐标接口返回 `App.CDPEnable unimplemented`。已验证原生滚动、页面导航、元素事件和返回处理，未验证微信实际坐标点按、原生滚轮惯性、键盘光标遮挡和系统返回键。键盘高度与滚轮变化使用事件回放。合成乱序下，旧遮罩或关闭键事件仍可能关闭重新打开的询问，未触发写入。系统读屏、真实分享、物理手势及真实双端云写入未测。其他机型按项目边界不做。#327 的运行验收仍有缺口。

#### 同日补测 · 微信窗口输入与视图反馈

集成提交 `447667d3aceea04bff39f0354dedacf4a0c2c231` 与上文应用源码指纹一致。重新编译，按相同机型回读首页 390×762、编辑与绑定 390×844。下列结果补充第 5、6、8、9 组，覆盖故事 1–4、5–9、13、15–16、23–30。每组均使用替身数据。结束后核对存储、云接口和私有配置还原，清除编译标记。

- **帮助和日期面板**（`window-proof`，`0a47e033`）。通过窗口坐标打开日历图例、关闭并进入设置。通过无障碍按钮打开使用说明，滚轮读到末尾 32.67px，标题固定。正文未到顶时下拉保持打开，回顶后下拉把手、实点遮罩和关闭键均能关闭。三个日期入口均可点按，实拖日列时整层未移动。从 `pickstart` 到 `pickend` 的一组记录为 1,472ms，期间确认键变暗，选中临时值未改表单。取消后再开仍为原闰日，未选的结束日保持为空。信笺一次确认落在 `pickend` 后 645ms，正文 361 字保留，未保存。
- **返回**（`window-proof`，`d436fc55`）。两种编辑页在日期滚轮停稳后调用 `wx.navigateBack`，微信容器拦截离页，记录到原生 `beforeleave`，仅收起面板，草稿、原日期和编辑页均保留。设置根页的导航返回未触发此事件，单独回放容器事件能关闭帮助。`Native.navigateLeft`、Escape 与模拟器边缘右滑均未证明物理系统返回。
- **键盘和配对**（`window-proof`，`4b2e723d`，`window-join`，`915fc0f9`）。窗口键盘实际输入、移光标和插字可用。当前机型外接键盘高度为零，另在聚焦时回放 280px 高度，滚到末尾实点插字。两种长文均从 364 字变为 365 字。信笺正文下沿 364px，保存栏 495–564px。经期备注下沿 440.26px，保存栏透明且不接收点击，失焦恢复。一次切窗失焦的试验不计入结果。加入表单五位时实点无请求，六位失败后保留输入，改一位错误消失，输入框位置不变。重试一次即进入已配对日历。另以 250px 高度回放核对错误与提交位置。实际软键盘顶起、系统读屏实听、设备物理手势、对外分享与真实云协作均未验证。
- **响应和降级**（`view-response`、`real-frame`、`fallback-replay`）。完整和静态各预热 4 次，随后各 20 次选日和 10 次往返翻月。以微信收到元素 `tap` 到首次回读正确日期、文字颜色、位置和可见性计，两档 P95 均为 37/41ms。693 段圆盘动画回调间隔 P95 为 9ms，逐帧与绘制对应。另计客户端命令发出至回读返回，含工具开销，完整模式 95.4/103.4ms，静态 91.5/99.1ms。完整翻月外部往返超过 100ms。绘制失败、唱片节点缺失及减弱动效下，跨月回顾、当日明细、逐条浏览及模拟复制重试均可用，浏览无额外列表读取。

## 2026-12-14：月刻 · 墨玉全站精修与流光丝缎（#329，#330–#346）

已以 `--ff-only` 将 `spec/329-jade-silk-polish` 合入 `main` 并推送至 `origin/main`（提交 `211c6a5aeef34cf59b610b22d39be21fbd3f45b0`，CI `49245843153` `success`），17 张子票（`#330`–`#346`）与父票 `#329` 均已附脱敏证据并以 `completed` 关闭，覆盖[父规格](specs/2026-12-14-jade-silk-polish.md)全部 28 条故事；临时分支已删除。云函数、Room 协议与预测算法不变；未上传小程序或部署云函数。

业务提交 `824ba3c5ba385eb9bbc167b662c3766b95d87c2c`，微信编译源码 SHA-256 `9cbb89b72631fb31eeb128135ac5cab7c80358a9745b7106a48fcb382a783f82`。

- **流光丝缎与日历语义（#330–#336）**　日历经期带切换为单一「流光丝缎」交替折面 inline SVG（清爽统一 `20rpx` 槽、行高下限/上限 `154/156rpx`、合并态 `116rpx`，完整 `30rpx` 槽；纯珊瑚/暖白/墨玉，零蜂蜜金），并由 `buildMergedPeriodRuns` 在全局并集上计算跨周/跨月/闰日/跨年折奇偶与平口折行、孤立 `unknown-end` 收尖无右星；首页底部快捷键与当日详情/动作复用单折微缩，首次点击经期日触发单次 `600ms` `.calendar-emphasis-sheen` 扫光（仅动 `transform`/`opacity`，不重发 `days[]`，零云端/存储写入，减弱动效静默）。圆盘同年首行 `32rpx`、回顾织线 `0.8` 透明、原生数字与画布字高齐平；选中日 7 态摘要/动作标签（未来态优先于未同步）、首页他日快捷区明确标注「今天记经期 / 今天记欢乐时光」（进行中保持「经期第 N 天 · 记结束」优先）、导航与状态栏 `max(88rpx, 44px)` 命中区且 320px 下「今」与「下一月」分离不串点、他日倒计时「距今约 N 天」、节假日标签正文字重。
- **月度唱片、安全确认与全站页（#337–#345）**　月度唱片盘心织线降透约 1/3、就绪副标题追加「 · 点或拖刻度选日」、当前行 7% 贝母底加左侧 `4rpx` 短竖线、首末条「已是首条 / 已是末条」透明禁用且零条隐藏空翻页键；复制区同源派生「复制整月小结 / 复制已知小结」与范围说明、校准 `.vinyl-details` 高度预算至 `1144rpx`、失败提示「复制失败，请重试」并防过期回调。危险确认取消键改为贝母白字 + 墨玉不透明底（按压由 `::before` 叠加 8% 贝母亮层，不透出面板亮底），删除确认附已保存基线简述与「删除后，你和 TA 都将看不到这条记录」，绑定页同屏解绑加防连点锁。记录页中灰绿标尺、`unknown-end` 纯文字与动态「通常持续 / 平均持续」；经期编辑页次级标题/墨玉内嵌槽/降噪胶囊光；欢乐时光信笺提示、淡化底纹与墨玉焦点；绑定页双心首屏 `586/280/360rpx` 与固定创建区防报错跳动；设置页 `44px` 密度分段与两步补记/今天快捷说明。
- **评审与实机模拟器复核（#346 及双轴评审修复）**　新增 `tests/jade-silk-integration.test.js`（5 项全链路故事集成测试）并同步收敛 `DESIGN.md`、`docs/motion-and-interaction.md` 与 `CONTEXT.md`。初轮微信开发者工具（当前模拟器 `390×762` / `390×844`，替身 Room `ABC123`）17 屏目检与双轴评审发现 `.vinyl-details` 在微信同拍更新子项 `id` 与 `scroll-into-view` 时未随步进滚动等 5 项问题；改用两拍提交（首拍挂载子行 `id` 并清空 `scroll-into-view`，渲染回调校验版本/状态/房间后再下发锚点）及相应 CSS/去重/布局回归修复后，复测实机模拟器步进至 `12日 · 4 / 5`（`scrollTop: 107`，当前行 `630..664` 居中落于列表 `610..708` 内）与 `3日 · 5 / 5`（`已是末条`）截图目检均通过；独立复审（Standards + Spec + Post-Fix Reviewer）全部 PASS。
- **验证账本**　当前源码指纹 `9cbb89b72631fb31eeb128135ac5cab7c80358a9745b7106a48fcb382a783f82` 下：`npm run devtools:aesthetic-proof`（paired/waiting）PASS，`npm run devtools:sheet-proof`（`390×762` / `390×844`、帮助原滚动 `110px`、`scroll=60/1969`、`Settings=closed`、`Home=follow`、`reset=reset`、`restore=true`）PASS，替身 E2E 截图与滚回测量 PASS，结束后存储、云接口、私有配置与编译探针均已还原清除。完整 `npm run verify`（依赖、238 个脚本语法、2093/2093 项测试、UTC+Asia/Taipei 双时区、Room 产物、320/375/390/430 四宽坐标回归含快捷按钮不截断检查）、12 项独立 Playwright 离线验证脚本、`npm run assets:check` 与 `git diff --check` 均通过。
- **未验证范围**　物理真机实测、系统 VoiceOver/TalkBack 读屏实听、真实软键盘顶起与滚轮物理惯性、真实双人云端协作写入与对外分享、系统级减弱动效开关，以及其他机型模拟器（按项目边界默认仅验收当前机型）。

### 2026-12-14 retro 与 neat-freak 收尾

基于本次 `#329` 全链路会话复盘落地 4 项确定性护栏与工具加固，并完成知识与工作区收尾：

- **工具与护栏加固**：`tests/tools/runtimeProbe.mjs` 增加参数解析与负控（同时支持 `--out <路径>` 与位置参数，未知选项或旗标形路径以退出码 2 拒绝且不写杂散文件）；`tests/tools/ticketClosureEvidence.cjs` 跳过 64 位 SHA-256 代码块以避免误报紧邻的 `docs/` 行号链接；`tests/bottom-sheet-family.test.js` 增加全仓 `.wxml` 静态守卫，禁止 `<scroll-view scroll-into-view>` 与子孙条件 `id` 绑定同一动态表达式（防微信同拍不滚动）；`tests/tools/devtoolsStandin.mjs` 的 `--restore` 支持在恢复快照缺失时仅清理孤立合成房码 `ABC123`（不动真实房码），并在 `docs/devtools-verification.md` 补录单会话组合顺序与 DevTools WebView `SelectorQuery.fields({ node: true })` 边界。
- **文档与知识对齐**：`PRODUCT.md` 视觉规范名称由旧名 `Aurora Bloom` 同步为 `月刻 · 墨玉`；同步本机项目记忆与知识库 `微信小程序共享模板 WXS 作用域与原生弹层滚动`。
- **验证与不变界**：本轮仅改测试工具与文档，应用业务源码 SHA-256 保持 `9cbb89b72631fb31eeb128135ac5cab7c80358a9745b7106a48fcb382a783f82` 不变，上文 `#329` 当前模拟器运行态证据继续有效；完整 `npm run verify`（依赖、238 个语法文件、2096/2096 项测试、双时区、Room 产物、四宽坐标回归）、`npm run assets:check` 与 `git diff --check` 全通过。未上传小程序或部署云函数。

## 2026-12-27：欢乐时光同日多次记录与误记快捷删改（#347，#348–#353）

全套实现与收口落于本地集成分支 `feat/happy-time-347`（基于 `main @ 8a4cb15`；按本次授权不修改 `main`、不 `git push`、不部署云函数 `dataOp`），覆盖[父规格](specs/2026-12-27-happy-time-multi-entry-and-quick-ops.md)全部 24 条用户故事与 ADR-0010 / ADR-0008 2026-12-27 补充。

业务源码提交 `882c20c2dc3f6869d0d9c0b04f046b4ae4941728`，微信编译源码 SHA-256 `58e6d49a9c4797f63262a45f76b8b4d953d2a02d4f28d760887c04e96ea8f46a`。

- **同日顺序、日历计数与月度唱片（#348–#349）**　`cloudfunctions/dataOp/roomRecords.js` 在分页全量读取后以内存排序实现同日按 `createdAt` 升序（无时间戳旧记录以 `_id` 升序兜底，继续剥离 `_openid`/`roomId`/`createdAt`），更新日期不改写原 `createdAt`；`utils/roomRecordsSync.js` 本地新增落到同日既有记录之后且 `stableRecordListKey` 对欢乐时光顺序敏感；`utils/cycle.js` 提供单一纯函数 `deriveMemorySameDaySequence` / `findMemorySameDaySequence`、`formatMemoryCountLabel` 与 `MEMORY_EMPTY_NOTE = '未写正文'`，记录页与本月小结统一按「第 1 次 → 第 2 次」展示且空月同步清理过期手动展开键。日历格按 `0/1/2..9/10+` 渲染无心、`♥`、`♥2`–`♥9`、`♥9+`，格内读屏念出准确条数「欢乐时光 N 条」并严守无作者/正文隐私边界，清爽合并行按实际计数宽度自动判定是否退回常规三行；月度唱片 `pages/index/monthlyVinyl.js` 保持单日单心锚点并以纯矢量路径绘制 `2`–`9`/`9+` 徽标（对比度 15.42∶1、零 `fillText`）。
- **编辑页首屏删改、当日快速记一次与行内快捷删除（#350–#352）**　`utils/memoryEditorLayout.js` 在编辑已有欢乐时光时收紧空态写作区并守住 `280rpx` 底线，使顶部「改日期」与底部「删除此记录」在短正文时与固定保存栏首屏同屏可见；改日期移入已有欢乐时光的日子直接保存无重叠拦截；删除确认读取共享记录展示日期、同日次序、摘要或「未写正文」、配对作者与共享删除后果，经期与欢乐时光共用对称三路删除超时回读核对（`confirmUnconfirmedDelete` 带 `requireListData: true`）。首页今天与过去日当日面板新增「快速记一次」（`runQuickOperation` + `dayActionBusy` 锁防连点，空日原地切详情，未同步超时绝不猜测成功，换房/失权清空关闭）；首页弹层注册表顶部接入应用内确认层（`z-index: 66`），当日详情仅欢乐时光行拆为左侧编辑与右侧 `>=44px` 独立删除键（经期行无行内删除），余条原地刷新重算序号、删空自动关闭当日面板回日历，对方先删自愈刷新，切后台/卸载/换房双重收起并清理明文。
- **双轴评审修复与独立复核（#353 及评审修复 `882c20c`）**　新增 `tests/happy-time-integration.test.js`（4 组全链路故事集成测试覆盖全部 24 条故事），对齐 `CONTEXT.md`、`DESIGN.md`、`docs/motion-and-interaction.md` 与 `docs/adr/0010-happy-time-multi-entry-and-quick-ops.md`（状态更新为 `Accepted`）。Standards + Spec 双轴独立评审捕获的 11 项发现（含确认层叠起时上层防误关/防拖拽、跨日删除自动关闭竞态、快捷删除清本条草稿、busy 态经期行禁用、确认层离场即清私密文案、`formatMemoryCountLabel` 与 `isMissingRecordFailure` 去重、新增对比度护栏及对方先删 1→0 回归）由单次独立修复实现并经独立 Post-Fix Reviewer 逐条审计 `VERIFIED CLEAN`。
- **离线门禁与 Playwright 证明**　完整 `npm run verify`（依赖、239 个脚本语法、**2156/2156** 项测试 0 失败 0 跳过、UTC + Asia/Taipei 双时区、Room 产物、320/375/390/430 四宽坐标回归含当日详情双热区不重叠校验）通过；8 项独立 Playwright 离线证明（`calendarJadeProof`、`monthlyVinylProof` 含 `2`/`3`/`9+` 3× 清晰度复核、`vinylBrowseProof`、`memoryLetterProof`、`monthlyRecapProof`、`recordListsProof`、`homeLayout`、`jadePageProof`）全 PASS；`git diff --check` 无错误。
- **微信开发者工具运行态验收（当前机型替身 Room `ABC123`）**　在 `58e6d49a9c4797f63262a45f76b8b4d953d2a02d4f28d760887c04e96ea8f46a` 编译挑战（`compiled-module-challenge`，nonce `4c754ec6-5db3-4f72-bfaa-f9b4d99e65e9` / `6f875180-0cff-43fb-860f-a7b87d1d40c0`）下实测：实际视口 `390×762`（首页，`pixelRatio=3`）与 `390×844`（编辑页）。清爽与完整两档日历 `♥` / `♥2` / `♥9+` 与农历、经期丝缎、今天胶囊共存清晰无裁切，10 条日 ARIA 精确为 `12月23日 周三 冬月十五 欢乐时光 10 条` 且零隐私泄露；月度唱片单心锚点带 `2`/`9+` 徽标且步进正常；空过去日「快速记一次」原地切入详情并显示「未写正文」；经期单日无 `.detail-delete-btn`，双欢乐时光行编辑区与 `45×45px` 删除键分离无重叠，实点删除拉起叠层确认，遮罩点击与 `onSheetSystemBack` 事件回放均仅关确认层保留 2 条，确认删 1 条原地留面板去序号，删误记日最后 1 条自动关闭当日面板并撤心；已有短记录编辑页首屏实测 `dateHeader.top=106`、`deleteBtn.bottom=713.16 <= saveBar.top=741`；记录页欢乐时光分段渲染「第 1 次」至「第 4 次」。同期 `npm run devtools:aesthetic-proof`（paired/waiting）与 `npm run devtools:sheet-proof`（`390×762`、`scroll=60/1968`、`Settings=closed`、`Home=follow`、`reset=reset`、`restore=true`）全 PASS；6 张公开替身 current 图已登记于 `docs/evidence/issue-347/`（并入 `tests/tracked-images.test.js` 白名单），存储快照、云接口、私有配置与编译探针均已还原清除。
- **未验证范围与后续依赖**　（注：`dataOp` 部署、真实云端核对与主线合入推送随后获准完成，详见下方同日补记。）物理真机实测、系统 VoiceOver/TalkBack 读屏实听、真实物理拖拽与安卓物理系统返回键（本轮确认层系统返回为 `onSheetSystemBack` 事件回放）、真机轻触感与软键盘顶起、系统级减弱动效开关，以及其他机型模拟器（按项目边界默认仅验收当前机型）。

### 2026-12-27 云函数 `dataOp` 部署、真实云端核对与主线合入

经维护者授权，仅部署 `cloudfunctions/dataOp` 至云环境 `cloud1-d8gyqvcez4e66b3da`（Room 生命周期四个函数与 `login` 均未部署），随后快进合入 `main` 并推送 `origin/main`（小程序版本未上传）。

- **部署与 `sax@2.0.0` 根因修复（`d6253c8`）**：部署前下载线上 `dataOp`，5 个文件与 `22e34a8` 逐字节一致（SDK `3.0.4` / `2.10.0` / `1.4.1`、`sax 1.6.1`），旧产物已保留于仓库外临时目录作回滚用。首轮 `--remote-npm-install` 触发真实云端 `errCode: -504002 | 145 code exit unexpected`，下载比对查明云端 `npm install` 忽略 `package-lock.json` 将 `xml2js` 无上限传递依赖 `sax`（`>=0.6.0`）升级至要求 `Node >= 22` 且引用 `WritableStream` 的 `sax@2.0.0`，在 `Nodejs16.13` 运行时冷启动即崩。提交 `d6253c8` 在 `cloudfunctions/dataOp/package.json`（`dependencies` + `overrides`）与 `package-lock.json` 显式锁定 `sax@1.6.0` 并补齐 `tests/cloudfunction-dependencies.test.js` 护栏；重部署后下载回读，5 个文件与 `d6253c8` 逐字节一致，云端实际解析 `wx-server-sdk 3.0.4`、`@cloudbase/node-sdk 2.10.0`、`@cloudbase/database 1.4.1`、`sax 1.6.0`。（注：后续若通过 `--remote-npm-install` 重部署其他 `Nodejs16.13` 云函数，亦需预先锁定 `sax` 1.x。）
- **真实云端核对（开发者工具模拟器，真实已配对 Room、维护者身份）**：
  - `list` 应答键仅为 `code`、`data`、`roomStatus`（`paired` 与 `getMyRoom` 一致），经期与欢乐时光记录投影均零 `_openid`/`roomCode`/`roomId`/`createdBy`/`createdAt` 残留。
  - 在空历史日（`2001-01-15`）按 250ms 间隔顺序写入 3 条带「核对-可删」标记（含 1 条空备注）的欢乐时光，云端 `list` 严格按录入先后 `createdAt` 升序返回且 `createdByMe=true`；未来日期 `2035-12-31` 写入被云端拒绝。
  - 在 `2001-01-16` 晚些写入第 4 条后，将最早录入的第 1 条改日期移至 `2001-01-16`，云端 `list` 在 `2001-01-16` 返回 `[M1, M4]`、在 `2001-01-15` 保留 `[M2, M3]`，证实真实云端 `update` 保留原 `createdAt` 不改写录入顺序。
  - 耗时实测：欢乐时光 `list` 494ms / 热调用 444ms、经期 `list` 491ms（远低于 3s 超时）。核对结束全部删除 4 条测试记录并回读确认总条数还原、测试残留 0 条；真实日期、条数与房间码未写入日志。
- **验证与未验证边界**：完整 `npm run verify`（依赖、239 个语法文件、**2157/2157** 测试、UTC + Asia/Taipei 双时区、Room 产物、320/375/390/430 四宽坐标回归）与 `git diff --check` 通过；应用客户端业务源码 SHA-256 保持 `58e6d49a9c4797f63262a45f76b8b4d953d2a02d4f28d760887c04e96ea8f46a` 不变。

#### 同日补测 · 云端回滚/前滚演练、旧客兼容、叠层 WXS 拖拽与减弱动效

针对上文仍可由本机环境验证的缺口逐项补测，全部通过且未改动任何应用业务源码（客户端编译源码 SHA-256 仍为 `58e6d49a9c4797f63262a45f76b8b4d953d2a02d4f28d760887c04e96ea8f46a`，云端最终版本仍为 `d6253c8`）：

- **真实云端 `dataOp` 回滚与前滚演练**：将备份的 `22e34a8` 产物连同其 `sax@1.6.1` `node_modules`（2068 文件、4.5 MB，不加 `--remote-npm-install`）上传回滚至云端 `dataOp`，下载回读 5 个源码/锁文件与 `22e34a8` 逐字节一致，真实云端 `list` 通过（欢乐时光 442ms、经期 469ms、`roomStatus: paired`，无 `-504002 / 145` 崩溃；证实回滚旧包必须带原 `node_modules` 以规避云端拉入 `sax@2.0.0`，且紧邻前滚需先等云端 `status` 从 `Updating` 回到 `Active`）。随后等待 `Active` 后以 `--remote-npm-install` 前滚重部署 `d6253c8`，下载回读 5 个文件与 `d6253c8` 逐字节一致、云端解析 `sax 1.6.0` 与三个锁定 SDK 版本。
- **旧版客户端请求形态兼容与维护者侧作者双极性**：在前滚后的真实云端 `d6253c8` 上，按旧版（`8a4cb15`）请求与响应字段形状核对经期与欢乐时光增改删查全部通过（`legacyClientMemoryCrudOk: true`、`legacyClientPeriodCrudOk: true`、`memoriesListMs: 457`、`periodsListMs: 472`）；真实已配对 Room 的内存只读校验确认维护者侧对既有历史记录同时观测到 `createdByMe: true`（本人）与 `createdByMe: false`（对方）且全部为布尔值（不输出任何真实日期、条数、备注或房间码）；中断前残留的 2 条演练测试记录与本轮全部测试记录已清扫归零并回读确认。
- **叠层确认 5 路关闭、上层护盾与真实 WXS 拖拽（微信开发者工具替身 `ABC123`，`compiled-module-challenge` 确认 `current`）**：在首页双欢乐时光当日详情上方拉起确认层，实测「取消按钮 / 关闭 × / 遮罩 / `onSheetSystemBack` / 真实 WXS 停顿 231ms 后快甩关闭（跟手 `85px`）」全部 5 路均仅关确认层、保当日面板 2 条记录零写入；确认层打开期间拦截下层 `closeDayActions` 与 `onSheetDragRelease`（`upperSheetShieldedLower: true`）；下拖超阈值至 `189px`（面板高 `328.79px`）后快速上推触发 `reset` 并回位 `matrix(1, 0, 0, 1, 0, 0)`；关闭当日面板后原生底栏恢复（视口回 `390×762`），存储快照与编译探针已清理还原。
- **Chromium 减弱动效与长确认实测**：`tests/tools/sheetHelpProof.cjs` 与新增 320/375/390/430px 减弱动效复核（`prefers-reduced-motion: reduce`）覆盖 `.memory-count`、`.detail-row-main`、`.detail-delete-btn`、`.quick-memory-action`、`.memory-sequence` 与 `.home-confirmation-sheet` 全部 10 个控件，计算样式过渡与动画时长均归零。
- **客观仍未验证（受物理设备/外部账号/发布边界限制）**：物理真机（iOS/Android 触感、软键盘自动顶起、真机拖拽惯性与安卓物理返回键）、系统 VoiceOver/TalkBack 读屏实听、另一位成员登录其本人微信账号一侧的真实云端视图、线上微信商店已发布旧版小程序在手机上的实测、开发者工具原生系统减弱动效开关（工具无此运行时开关）、小程序上传提审，以及其他机型模拟器（按项目约定仅验收当前机型）。

### 2026-12-27 retro 收尾

基于本次 `#347` 全链路复盘，已落地全部 8 项改进（提交 `cfbab68`）并随本条日志一并推送至 `origin/main`：

- **云函数与部署防线（H1、H2）**：将 `sax@1.6.0`（`dependencies` + `overrides`）与对应锁文件同步至其余 5 个 `Nodejs16.13` 云函数（`createRoom`、`getMyRoom`、`joinRoom`、`leaveRoom`、`login`），`tests/cloudfunction-dependencies.test.js` 推广为全量云函数守卫（先红后绿 4/4）；新增独立受管校验模块 `tests/tools/cloudDeployGuard.cjs` 与 `tests/cloud-deploy-guard.test.js`（4/4），按输出表格与横幅拦截官方 CLI `deploy`/`download` 失败仍退出 0 的问题并封装 `Active` 轮询，保持 `devtoolsCli.mjs` 只读边界。
- **验证覆盖与护栏（H3、H4、M1、L1）**：新增 `npm run verify:proofs`（`tests/tools/runProofs.cjs` + `tests/run-proofs.test.js`）聚合 7 项核心离线 Playwright 证明并在 `AGENTS.md` 与 `README.md` 补齐收口触发指针；`tests/home-today-actions.test.js` 新增遍历首页弹层注册表的参数化上层遮蔽护盾测试；`tests/tools/ticketClosureEvidence.cjs` 跳过跨句/分号与常见路径/分支反引号以避免非 `tests/` 链接误报（保留 `bad-doc-test` 负控）；`tests/electron-process.test.js:46` 将并发负载下就绪等待由 5000ms 放宽至 10000ms。
- **CI 加速与文档（M2、M3）**：`.github/workflows/ci.yml` 补齐 PR 级 `concurrency`（保留 `push` 按 `run_id` 不互取消）、`timeout-minutes: 15`、`setup-node` `cache: npm` 与 `.scratch/browsers` 缓存；`docs/devtools-verification.md`「替身 Room」追加 2 条异步确认入口与首页 `waitFor` 速查要点。
- **验证与不变界**：完整 `npm run verify`（依赖、243 个语法文件、**2163/2163** 测试、双时区、Room 产物、四宽坐标回归）、`npm run verify:proofs`（7/7 离线证明共 45.6s）与 `git diff --check` 全通过；应用客户端源码 SHA-256 保持 `58e6d49a9c4797f63262a45f76b8b4d953d2a02d4f28d760887c04e96ea8f46a` 不变。
- **其余 5 个云函数部署与真实云端探针（经维护者授权，提交 `cfbab68`）**：先下载备份 5 个云函数旧包于仓库外作回滚用；经 `syncRoomMembershipLifecycle.js --check` 确认四份产物一致后，按 `README.md` 维护窗口顺序分三批以 `--remote-npm-install` 部署（`createRoom`/`joinRoom`/`getMyRoom` → `leaveRoom` → `login`）并用 `cloudDeployGuard.cjs` 校验输出表格与 `Active` 状态。全部 5 个函数下载回读与 `cfbab68` 逐字节一致，云端实际解析 `wx-server-sdk 3.0.4`、`@cloudbase/node-sdk 2.10.0`、`@cloudbase/database 1.4.1` 与 `sax 1.6.0`；模拟器真实云端零副作用探针实测 `getMyRoom`（685ms，`paired`）、`createRoom`（517ms，原样返回原活跃房）、`joinRoom`（347ms，空码拦截）、`login`（305ms，返回有效 `openid`）及 `dataOp` 复核（496ms）全通过，真实房间状态零改动。未验证：`leaveRoom` 为保护当前真实房间未触发真实离房调用、Room 事务并发/新建/加入 E2E 未在真实云端重放、`ci.yml` 缓存冷热对比需待后续多次推送观察。

## 2026-12-28：架构边界收敛与模块深化（#354，#355–#363）

全套架构收敛、双轴独立 Code Review 修复与整合收口已自集成分支 `feat/issue-354-architecture-convergence` 快进合入远端 `main`（`34cd047`，GitHub Actions CI `#52292461580` 通过，临时分支与 9 个工作树已清理，`#354` 与 `#355`–`#363` 全部按 `completed` 关闭），覆盖 `#355`–`#363` 全部子票与架构护栏门禁：

- **架构护栏棘轮与基础接缝（#355–#356）**　建立 `tests/architecture-guardrails.test.js` 六类可执行架构护栏并全部收紧归零（`PAGE_ISOLATION_BUDGET = {}`、`SHARED_DIRECTION_BUDGET = {}`、`DEAD_EXPORT_BUDGET = {}`、`CYCLE_COUPLING_BUDGET = []`，生产循环依赖 0、视口直调 0、月滑动 48px 与 500 字备注跨层常量全对锁）；抽离唯一窗口/安全区兼容接缝 `utils/wxWindow.js`（补齐 `screenHeight <= 0` 回退与缺失 `pixelRatio` 向 `getSystemInfoSync` 补读）、纯叶模块 `utils/roomCode.js` 与设备本地平台适配 `utils/wxPlatform.js`（统一 `createWxStorage`、`calendarDensity` 读写与幂等守卫 `copyTextToClipboard`），绑定页归档恢复统计改经 `utils/roomRecordsSnapshot.js` 的 `loadRestoredRoomRecordCount` 使用默认/注入 `RoomDataClient`，消除页面层对 `utils/cloud.js` 及本地存储/剪贴板/视口 API 的跨层直调（ADR-0005 2026-12-28 补充）。
- **模块深化与依赖解耦（#357–#362）**　`utils/recordCommands.js` 以 `withRecordEditPage` 统一经期与欢乐时光双编辑页适配层、收私 `openRecordEditSession` 并折叠 `recordFieldErrors`（ADR-0008 2026-12-28 补充），统一前后端 500 字 UTF-16 代理对安全截断（覆盖原生 `<textarea maxlength="500">` 预截断留下的精确 500 码元末尾孤立高代理），补齐 `openEditDatePicker` 在 `pageHidden`/`saving`/`deleting`/`submitted` 下的防重入守卫并统一经 `nonHomeSheets` 处理拖拽与系统返回；清理全仓无主死导出并拆出零周期叶模块 `utils/recordPresentation.js` 与记录页经期分组纯投影 `utils/periodMonthGroups.js`，令 `monthlyVinyl`、`calendarRowHeight`、`memoryMonthGroups` 与 `recordPresentation` 的完整传递依赖闭包均与 `utils/cycle.js` 零耦合；在 `utils/sheetLifecycle.js` 抽离声明式 `createSheetRegistry` 供首页与非首页弹层共用，并按微信词法作用域将弹层外壳拆分为 `sharedBottomSheet` / `homeBottomSheet` / `settingsHelpBottomSheet`（共用 `sharedSheetHead` 与 `pages/shared/confirmation-sheet.wxss`），彻底消除 `pages/shared/**` 向上反向引用；云端 `cloudfunctions/dataOp/roomRecords.js` 与替身 `tests/tools/standinStub.mjs` 对 `update`/`remove` 缺失记录统一输出结构化 `errorCode: 'RECORD_NOT_FOUND'`，经 `utils/cloud.js` 透传至 `roomAccessOutcome`，并显式记录未确认增删回读日志；收口离线证明公共基座 `tests/tools/jadePageProof.cjs` 与 `tests/tools/runProofs.cjs`（10 项全量注册）。
- **双轴评审修复与 `vinylBrowseProof` 稳定性根因修复（#363）**　修复 `createSheetRegistry.dismiss` 误结算未命中确认层 Promise 及绕过 `onObscuredChange` 的问题（并在 `homepageSheets` 防护已卸载页面不再调度 `syncDateDial`）、清理未用 `entry.close` 钩子并让 `datePickerSheet` 与 `settings` 复用 `nonHomeRegistry.initialData`；加固 `architecture-guardrails.test.js`（词法感知顶层导出解析并清除 `calendarRowHeight.js` 9 个幽灵嵌套键豁免、扩展护栏 4 覆盖 `pages/**/*.js` 辅助模块、升级护栏 5 传递依赖闭包、修补 `stripJsComments` 模板字符串 `${...}` 扫描盲区、默认扫磁盘未跟踪生产文件）及 `docs-index.test.js` 反向存在性校验；定位并修复 `tests/tools/vinylBrowseProof.cjs` 在无头隐藏桌面下挂死根因（`.vinyl-frame` 监听未按 WXML `catch:touchstart`/`catch:touchmove` 调用 `preventDefault()`，致高速 CDP 拖动触发 Chromium 滞留 fling 并吞掉随后 `.vinyl-next` tap 的 `click` 合成，叠加假时钟冻结 Playwright 超时），同步清理 5 处冗余 `body{margin:0}` 并对齐 `CONTEXT.md`、`DESIGN.md`、`docs/motion-and-interaction.md`、`README.md` 与 ADR-0005 / ADR-0008。
- **离线门禁与 10/10 Playwright 证明**　完整 `npm run verify`（依赖审计、248 个语法文件、**2234/2234** 项测试 0 失败 0 跳过、UTC + Asia/Taipei 双时区回归、Room 产物一致性、320/375/430 坐标命中回归）通过；`npm run verify:proofs` 全量 **10/10**（`calendarJadeProof`、`monthlyVinylProof`、`vinylBrowseProof`、`memoryLetterProof`、`monthlyRecapProof`、`recordListsProof`、`sheetHelpProof`、`periodEditorProof`、`settingsProof`、`reviewDialProof`）一次通过，另连续复跑 `vinylBrowseProof.cjs` 稳定秒过；`git diff --check` 无错误。
- **微信开发者工具运行态验收（当前机型 `390×844 @3x` / `SDKVersion 3.18.0`，替身 Room `ABC123`，`compiled-module-challenge` 确认 `current`）**　业务源码指纹 `9cce1a08826a41b9678d3ddda56bdd1002fa5d75703350495e0bff7ddf5ba996`（自动化端口 `15080`，默认端口 `9420` 当时落入本机 Windows TCP 排除段 `9356–9455`）：`npm run devtools:aesthetic-proof` PASS（paired 与 waiting 双态设置页/首页/记录页/欢乐时光编辑页均通过）；`npm run devtools:sheet-proof` PASS（`viewport=390x762 scroll=60/1968 Settings=closed Home=follow reset=reset`，`restore=true`）；全弹层/全页 12 项矩阵实测全部通过（首页初始/图例 7 行/预测说明/小结唱片/选月 12 格/当日面板 + 叠层确认、设置使用说明 4 主题、记录页经期与欢乐时光双分组、经期日期选择器、欢乐时光编辑页及未绑定态绑定页）。
- **未验证范围**　云函数 `dataOp`（新增结构化 `RECORD_NOT_FOUND` 与 500 字孤立高代理截断）与 4 个房间生命周期函数未执行正式云端部署；真机物理手势、系统 VoiceOver/TalkBack 读屏实听、其他机型模拟器运行态（按项目边界默认仅验收当前机型）及开发者工具最小化窗口截图均未验证。

### 2026-12-28 retro 与洁癖收尾

基于 `#354` 全链路会话复盘（`retro` + `neat-freak`），落地 3 项环境与工具链改进并同步顶部云函数部署状态表（应用业务源码未变动，客户端编译源码 SHA-256 保持 `9cce1a08826a41b9678d3ddda56bdd1002fa5d75703350495e0bff7ddf5ba996`）：

- **Windows TCP 排除端口段前置拦截与预检诊断（H1）**：`tests/tools/devtoolsLaunchHealth.mjs` 新增中/英文 `netsh int ipv4 show excludedportrange protocol=tcp` 解析与只读探测；`tests/tools/devtoolsCli.mjs` 在执行 `auto` 前命中排除段即以 `status: "port-excluded"`、`exitCode: 1` 快速失败（不再拉起注定静默返回假 `ok` 的官方 CLI）；`tests/tools/devtoolsPreflight.mjs` 在 `automator TCP` 失败时附带具体排除段与替代端口建议，`docs/devtools-verification.md` 同步故障分诊表；已在 `tests/devtools-cli.test.js`、`tests/devtools-preflight.test.js` 先红后绿验真，并在本机 `9420` 实测命中 `9356-9455` 排除段秒级拦截。
- **离线证明超时/信号诊断增强（M1）**：`tests/tools/runProofs.cjs` 新增 `formatProofOutcome`，在证明脚本超时或异常退出时显式打印 `error` / `signal` / `exit` 明细，`tests/run-proofs.test.js` 先红后绿覆盖。
- **CI Node 24 缓存动作对齐（M2）**：`.github/workflows/ci.yml` 将 `actions/cache@v4` 升级为原生 Node 24 的 `actions/cache@v6`（实查 `v6` `action.yml` `using: 'node24'`），消除每次运行的 Node 20 弃用与 `punycode`/`url.parse` 告警，不改动任何测试与缓存键语义。
- **文档与状态表对齐**：同步本文件顶部「云函数部署现状」表，并补记下文同日 5 个云函数正式部署与实测探针结果。
- **2026-12-28 云函数部署补记（经维护者授权，覆盖 `dataOp` @ `a2839e5` 与 4 个房间生命周期函数 @ `d9ffe15`）**：先下载备份 5 个云函数旧包（`d6253c8`/`cfbab68`）至仓库外作回滚用；通过 `syncRoomMembershipLifecycle.js --check` 后，按 `README.md` 维护窗口顺序分三批以 `--remote-npm-install` 部署（`dataOp` → `createRoom`/`joinRoom`/`getMyRoom` → `leaveRoom`）并经 `cloudDeployGuard.cjs` 核验输出表格与 `Active` 状态。全部 5 个函数下载回读与当前仓库逐字节 SHA-256 一致，云端实际解析 `wx-server-sdk 3.0.4`、`@cloudbase/node-sdk 2.10.0`、`@cloudbase/database 1.4.1`、`sax 1.6.0`。模拟器真实云端零副作用探针实测 `getMyRoom`（505ms，`paired`）、`createRoom`（412ms，原样返回活跃房）、`joinRoom`（389ms，空码拦截）、`dataOp` `list`（欢乐时光 444ms / 经期 407ms，`paired`），以及合成不存在 ID 的 `dataOp` `remove`（433ms）与 `update`（440ms）均返回结构化 `errorCode: 'RECORD_NOT_FOUND'`，真实房间状态零改动；小程序端已由维护者手动提交审核。未验证：`leaveRoom` 为保护当前真实房间未触发真实离房调用、Room 事务并发/新建/加入 E2E 及真机/读屏实测。

## 2026-12-30：个人主体合规改造（#364，#365–#370）

按微信个人主体开放服务类目规范与 ADR-0011 完成全站去自由文本（UGC）、去微信分享转发与中性多端同步工具化改造（集成分支 `feat/issue-364-personal-compliance`，涵盖子票 `#365`–`#370`、双轴独立 Code Review 修复与两轮独立修复复核）：

- **云端无备注投影与经期纯结构化（#365）**：`cloudfunctions/dataOp/roomRecords.js` 客户端投影移除 `note`、写入归一化静默忽略历史 `note`（新建写空串、更新不覆写库中旧备注），保持同日 `createdAt` 升序；经期编辑页、路由、草稿、删除确认、首页当日详情、记录页经期分段与本月小结全面移除 `<textarea>`、作者与备注展示。
- **欢乐时光纯日期与 1–9 次打点（#366–#367）**：保持 ADR-0010 每条独立文档模型；欢乐时光新建页改为「日期 + 1–9 次整数步进器（默认 1）」并支持 2–9 次串行独立写入、滚动 `knownIds` 回读、中途失败/离页重开剩余次数对账与防草稿复活；编辑页隐藏步进器并在首屏展示改日期、只读同日次序（含改日期目标日预览）与归流删除；退役 `utils/memoryEditorLayout.js` 及 `recordPresentation` 作者/备注辅助；首页当日面板保留「快速记一次」（提示「已记录」）与行内快捷删除，记录页标题改为「欢乐时光统计」且收起卡头零 `excerpt`，本月小结复制提示改为「打点」并零「未写正文」。
- **零微信分享与中性多端同步（#368）**：删除 `utils/roomShare.js` 与 `images/invite-card.png`（整包媒体总字节降至 `105,751 B < 200 KB`）；启动首屏、首页与设置页全面移除 `open-type="share"`、`onShareAppMessage`、`onShareTimeline`、`wx.showShareMenu` 并维持 `wx.hideShareMenu()`，启动首屏忽略 `?roomCode=` 并以「进入应用」为建码后唯一主操作；首页移除 `partnerInvite` 等待邀请条并保留 `partnerWelcome` 一次性中性连接提示条（`119.2rpx` 账本）；设置页导出移除 `wx.shareFileMessage` 与分享重试，改为白名单结构化 JSON 直接写入剪贴板并提示「已复制到剪贴板」；启动首屏、顶栏配对读屏、设置页使用说明/状态徽标与展示层错误映射全部收敛为中性多端同步工具用语，保留云端旧中文房间错误识别与 6 位同步码协议兼容。
- **个人主体合规静态护栏与全链路整合（#369–#370）**：在 `tests/architecture-guardrails.test.js` 落地 Guardrail 7（`tests/helpers/personalCompliance.js` + `tests/helpers/packageFiles.js`，扫描上传包全部 97 个文件 0 违规）及完整负控单测（覆盖 `<textarea`、引号/无引号/动态 `open-type`、`onShareAppMessage`/`onShareTimeline`/`onAddToFavorites`/`showShareMenu`/`updateShareMenu`/`showShareImageMenu`/`shareFileMessage`/`shareVideoMessage`、`roomShare`/`memoryEditorLayout`/`invite-card`、15 条已退役社交/UGC 禁用词、`<wxs>` 注释正负控及 `roomAccessOutcome` 正控兼容）；新增 `tests/personal-compliance-integration.test.js` 在同一合成双端同步空间夹具上贯通全部 24 条用户故事；同步对齐 `CONTEXT.md`、`GLOSSARY.md`、`PRODUCT.md`、`DESIGN.md`、`docs/motion-and-interaction.md`、`README.md`、`docs/devtools-verification.md` 与 `docs/adr/0011`。
- **离线门禁与 10/10 Playwright 证明**：`npm run verify`（依赖审计、249 个语法文件、**2258/2258** 测试 0 失败、UTC + Asia/Taipei 双时区、Room 产物、320/375/390/430px 坐标命中回归）、`npm run verify:proofs`（10/10 离线 Playwright 证明全部通过）、`npm run assets:check`（`packagedMediaTotal: 105751 B`）、`node tests/impeccableAudit.mjs --component all --compact` 与 `git diff --check` 全部通过。
- **微信开发者工具模拟器运行态验收（当前机型 `iPhone 12/13 (Pro)`，`390×762 / 390×844 @3x`，端口 `15080`，替身同步空间 `ABC123`，`compiled-module-challenge` 确认 `current`）**：客户端业务源码指纹 `154ecace2f25626d40ca9195ed05aa17921e2385827a3ac90f3b53eaa225ca6b`（`nonce: c3c33e9f-16e1-48be-ae5f-e892c1074b4e`）：
  - `npm run devtools:aesthetic-proof` PASS（`ok: true`，覆盖 paired 首页/记录页/设置页/欢乐时光新建/经期新建、waiting 首页/设置页、unbound 启动首屏，全部零 `textarea`、零 `.partner-invite`、零 `[open-type="share"]`，经期状态选项 3 项、欢乐时光步进器 1 组 2 键）。
  - 7 页 10 场景全链路合规实测与模拟器截图目检 PASS（`ok: true`, `failures: []`）：启动首屏未绑与建码（6 位同步码 + 复制 + 唯一「进入应用」）、首页已连接态与一次性「已连上另一端」提示条（2 行无裁切）、首页等待态（无邀请条）、当日面板（含「快速记一次」原地写入与行内快捷删除中性确认取消）、欢乐时光新建步进器 `1 → 3` 连存 3 条与编辑页首屏（`当天第 1 次` + 删除按钮）、经期编辑页、记录页（`欢乐时光统计`、同日第 1/2/3 次升序、零 `excerpt` 与零作者/备注）、设置页（`已多端同步`、4 段中性说明及纯剪贴板结构化导出零 `shareFileMessage` / 零 `note` / 零 `createdByMe` 泄漏）。
  - `npm run devtools:sheet-proof` PASS（`viewport=390x762 scroll=60/1992 Settings=closed Home=follow reset=reset`，`runtime=confirmed/cleaned`，`restore=true`，`utils/__captureProbe.js` 与 `project.private.config.json` 已清理还原）。
- **未验证范围（如实披露）**：
  1. （注：`cloudfunctions/dataOp/roomRecords.js` 已于同日获准部署至云端并完成回读与零副作用探针验收，详见下方同日补记；真实云端针对已有记录的写入/修改/删除回归未执行，库内历史 `note` 保留行为由离线单测与集成测试覆盖）；
  2. 物理真机（iOS/Android 触感、软键盘、拖拽惯性、物理返回键）与系统读屏（VoiceOver/TalkBack）；
  3. 其他机型模拟器（按项目边界默认仅验收当前机型，小屏由离线几何与 320/375/390/430 证明覆盖）；
  4. 微信小程序平台官方人工复审结果（维护者已于 2026-12-30 重新上传最新 `main` 小程序代码包并提交微信审核，待审核方裁定）。

### 2026-12-30 云函数 `dataOp` 部署、回读核验与 retro / 洁癖收尾

经维护者授权执行云函数部署，并于同日完成 `#364` 全链路 `/retro` 与 `neat-freak` 收尾：核对全量 6 个云函数自上次已记录部署以来的代码差异，仅 `dataOp` 有源码改动（`cloudfunctions/dataOp/roomRecords.js`，最后改动提交 `50d288d`，当前主线 `2262e10`），其余 5 个函数（`createRoom`/`joinRoom`/`getMyRoom`/`leaveRoom` @ `d9ffe15`、`login` @ `cfbab68`）与当前 `main` 零差异且在线 `Active`，无需重复扰动未变更函数。

- **备份、部署与逐字节回读**：部署前下载线上 `dataOp`（`a2839e5`）旧包备份至仓库外临时目录；通过 `syncRoomMembershipLifecycle.js --check` 与 `tests/cloudfunction-dependencies.test.js`（4/4）后，以官方 CLI（`--remote-npm-install`）部署 `dataOp`（12.3s）并经 `cloudDeployGuard.cjs` 核验输出表格与 `Active` 状态。部署后下载回读 5 个源码/锁文件（`index.js`、`dataOpHandler.js`、`roomRecords.js`、`package.json`、`package-lock.json`），全部与 `2262e10` 逐字节 SHA-256 一致（`roomRecords.js`：`9c19d2520500398fd9c21920c3c7def8fefadfb2cd2df629f3a2bfdea2e786cb`），云端实际解析 `wx-server-sdk 3.0.4`、`@cloudbase/node-sdk 2.10.0`、`@cloudbase/database 1.4.1`、`sax 1.6.0`。
- **真实云端零副作用探针（`npm run devtools:cloud-probe -- --ws ws://127.0.0.1:15080`，内存态活跃房间，零写删与零隐私输出）**：
  - `dataOp` `list`：经期 `414ms`/`422ms`（样本键 `_id`/`createdByMe`/`duration`/`endDate`/`flow`/`startDate`/`status`/`symptoms`）、欢乐时光 `443ms`/`422ms`（样本键 `_id`/`createdByMe`/`date`），响应键均为 `code`/`data`/`roomStatus`（`paired`），`anyNoteKey: false`、`leakedKeys: []`（零 `note` 及零 `_openid`/`roomId`/`roomCode`/`createdBy`/`createdAt`）。
  - `dataOp` 边界与兼容性：带遗留 `note` 的不存在 ID `update`（`436ms`）与 `remove`（`410ms`）均返回结构化 `errorCode: 'RECORD_NOT_FOUND'`；未来日期 `2035-12-31` `add` 被拒绝（`472ms`）。
  - 其余在线函数复核：`getMyRoom`（`421ms`，`paired`）、`createRoom`（`1725ms`，原样返回同一活跃房）、`joinRoom`（`1772ms`，空码拦截）、`login`（`1658ms`，返回有效 `openid`）；`cloud-info` 复核 6/6 云函数均为 `Active`（`Nodejs16.13`）。
- **retro 左移候选全部落地（4 项先红后绿）**：
  1. `tests/tools/cloudDeployGuard.cjs` 新增 `errorCandidateLines`，仅在出现 `IDE server started successfully` 时放行官方 CLI 已启动 IDE 的良性前置行 `× IDE may already started at port <N>, trying to connect`，`tests/cloud-deploy-guard.test.js` 先红后绿 5/5 通过。
  2. 修复 `tests/tools/standinAutomator.mjs` 中 `selectorRect` 调用 `selectViewport().fields(...)` 在 DevTools 2.02 / 基础库 3.18.0 抛 `An object could not be cloned.` 的跨桥崩溃，改用 `selectViewport().boundingClientRect()` + `scrollOffset()`；同步修复 `tests/tools/standinSession.mjs` 中 `editRoundTrip` 未先切 `memory` 分段与 `--demo` 复测单集合失败前未冷启动隔离 `roomRecordsSync` 缓存两处陈旧前提，补齐先红后绿单测（`tests/standin-capture-evidence.test.js` 14/14）并实跑 `npm run devtools:standin -- --demo --ws ws://127.0.0.1:15080` 退出 0（裁剪图、增删往返、单集合失败与存储哈希还原全通过）。
  3. 固化零副作用真实云端部署探针为 `tests/tools/cloudLiveProbe.mjs`（`npm run devtools:cloud-probe`）及纯校验单测 `tests/cloud-live-probe.test.js`（2/2 通过，覆盖 `note`/内部字段防泄漏与 `RECORD_NOT_FOUND` 负控），并实跑通过。
  4. 仓库外技能 `implement-spec` 与 `to-tickets` 按 `audit_rules.py` 与 `writing-for-agents` 拆条与渐进披露（`to-tickets/references/github-tickets.md`），经受管事务激活并同步双宿主，严格闭包 86/86 零缺口、`audit_rules.py` 全部 0 findings。
- **验证与未验证边界**：完整 `npm run verify`（依赖、251 个语法文件、**2262/2262** 测试、UTC + Asia/Taipei 双时区、Room 产物、四宽坐标命中）与 `git diff --check` 全绿；小程序应用业务源码未改动（`app.*`/`pages/**`/`utils/**` 与 `2262e10` 一致），维护者已上传最新包提交微信审核。未验证：真实云端对已有记录的写入/修改/删除回归、`leaveRoom` 真实离房、物理真机/系统读屏与微信官方人工复审结果。
