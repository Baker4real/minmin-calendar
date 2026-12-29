---
type: adr
status: accepted
title: "ADR-0011: 个人主体合规收敛——零自由文本、零微信分享与中性多端同步"
tags: [project-docs, adr, compliance, memory, period, room]
intent: "确定个人主体微信小程序合规边界：移除全部自由文本输入/展示与微信分享转发接口，将欢乐时光收敛为纯日期打点与次数，同时保留基于 6 位同步码的双端云同步机制"
---

# ADR-0011: 个人主体合规收敛——零自由文本、零微信分享与中性多端同步

**Status:** Accepted（代码已实现）
**Date:** 2026-12-29

微信小程序代码审核依据《个人主体未开放类目修改指引说明（社交服务）》判定本项目「涉及用户自行生成内容的发布/分享/交流，属社交范畴，为个人主体小程序未开放类目」。核心触发面由三部分叠加构成：经期与欢乐时光的 500 字自由文本 `<textarea>` 输入及跨用户展示、微信内转发邀请与文件分享接口（`open-type="share"` / `onShareAppMessage` / `wx.showShareMenu` / `wx.shareFileMessage`），以及「两个人的专属空间 / 共享 / 发给 TA / 共同点滴 / 我记的·TA 记的」等社交关系与作者互动语义。

为了在**个人主体**下合规通过审核并**继续保留双端云同步与核心日历能力**，我们决定做如下收敛，补充并局部改写 [ADR-0008](0008-home-record-sync-and-record-edit-ownership.md) 与 [ADR-0010](0010-happy-time-multi-entry-and-quick-ops.md) 中涉及备注、作者展示与分享的条款。

## Considered Options

- **仅隐藏或注释掉入口，保留代码包内的文本框、分享函数与素材**：拒绝。微信审核同时核查前端展示与代码包，且隐藏审核开关违反平台规则。
- **彻底放弃双端同步，改为纯单人单机工具**：暂不采用。会失去两台设备查看同一份经期与打点日历的核心用途；先在保留无文字纯结构化双端同步码的基础上彻底移除 UGC 与分享，必要时再平滑收敛。
- **保留双端 6 位同步码机制，彻底移除全部自由文本（UGC）、微信分享 API 与社交/作者文案，并将欢乐时光改为纯日期打点与次数**：采用。

## Consequences

- **零自由文本输入与展示**：
  - 经期编辑页仅保留结构化字段（开始日期、经期状态三态、结束日期、经量单选、症状预设多选），完整移除备注 `<textarea>` 与键盘/字数计数逻辑。
  - 欢乐时光编辑页完整移除信笺写作区 `<textarea>` 与 `utils/memoryEditorLayout.js`，改为纯结构化「日期 + 次数」表单：新建模式支持选择日期与本次次数（`1`–`9` 次，默认 `1` 次），保存时按次数逐条写入独立 `memories` 文档（保持 [ADR-0010](0010-happy-time-multi-entry-and-quick-ops.md) 的独立记录模型、日历 `♥` / `♥2`–`♥9+`、月度唱片与当日详情快捷增删不变）；编辑模式支持改日期与删除，不再展示任何文字正文。
  - 当日详情、记录 tab、本月小结、删除确认、草稿与路由参数均不再读写、传递或展示 `note` 与 `未写正文`；设置页导出仅输出结构化字段白名单。
  - 云函数 `cloudfunctions/dataOp/roomRecords.js` 不再向客户端投影 `note`，写入时静默忽略旧客户端可能携带的 `note` 字段（新建固定写 `''`，更新不再写 `note` 以保护历史库内文档且兼容旧版），兼顾向前与向后兼容。
- **零微信转发分享 API 与素材**：
  - 完整移除启动页、首页与设置页的全部 `open-type="share"`、`onShareAppMessage`、`onShareTimeline` 与 `wx.showShareMenu`，页面保持 `wx.hideShareMenu()`；删除 `utils/roomShare.js` 与 `images/invite-card.png`。
  - 设置页数据导出移除 `wx.shareFileMessage` 与「分享」弹窗分支，确认后直接将结构化 JSON 复制到剪贴板。
- **保留双端 6 位同步码机制并全面去社交化**：
  - 保留既有 Room 生命周期云函数（`createRoom` / `joinRoom` / `getMyRoom` / `leaveRoom`）、6 位同步码复制/输入连接、归档恢复与 `waiting`/`paired` 同步状态机制，不影响现有云端数据。
  - 移除界面中全部「我记的 / TA 记的」作者标注与首页 `partnerInvite` 邀请条；保留一次性连接提示槽位并改为中性多端同步文案；全站面向用户文案收敛为中性日历与多端同步工具语言。
- **静态合规护栏**：`tests/architecture-guardrails.test.js`（Guardrail 7，搭配 `tests/helpers/personalCompliance.js` 与 `tests/helpers/packageFiles.js`）将原备注字数上限护栏替换为个人主体合规护栏，随 `npm run verify` 常驻执行，静态锁死打包范围内零 `<textarea>`、零微信分享 API（`open-type="share"` / `onShareAppMessage` / `onShareTimeline` / `wx.showShareMenu` / `wx.shareFileMessage`）、零邀请图/分享模块与零已退役社交/UGC 残留文案，并附合成违规负控用例。

## Implementation Notes

- **#365（云端无备注投影与经期纯结构化）**：`cloudfunctions/dataOp/roomRecords.js` 客户端投影剔除 `note`、写入静默忽略遗留 `note`（新建写 `''`，更新不覆写库中历史 `note`）；`pages/period/edit/`、`utils/cycle.js`、`utils/recordEditRoute.js`、`utils/recordDraft.js`、`utils/periodMonthGroups.js`、`utils/homeCalendarState.js` 与 `utils/calendarInsights.js` 经期链路去备注、去作者。
- **#366（欢乐时光日期与 1–9 次打点）**：`pages/memory/edit/` 移除 `<textarea>`、`utils/memoryEditorLayout.js` 及焦点键盘联动，新建模式提供 1–9 次整数步进器，多次保存由 `utils/recordCommands.js` 串行写入独立 `memories` 文档并支持中途失败回写剩余次数与清理原草稿；编辑模式首屏呈现日期选择、只读同日次序提示、归流删除与固定保存。
- **#367（全站展示与小结去正文去作者）**：`utils/recordPresentation.js` 移除作者标签、备注摘要与「未写正文」常量；首页当日面板、记录页「欢乐时光统计」（月份卡头去 `excerpt`）与本月小结（`copyTitle`/`copyText` 与「打点」范围提示）全面收敛为纯打点语义。
- **#368（零微信分享与中性多端同步体验）**：删除 `utils/roomShare.js` 与 `images/invite-card.png`；启动首屏、首页与设置页全面移除分享入口并维持 `wx.hideShareMenu()`；首页移除 `partnerInvite` 等待邀请条并保留中性一次性连接提示条 `partnerWelcome`；顶栏已配对读屏名改为「已多端同步」；设置页导出改为白名单裁剪结构化 JSON 直写剪贴板；全站同步与错误文案收敛为中性多端同步工具用语并保留云端旧中文错误原话识别。
- **#369（个人主体合规静态护栏与负控校验）**：`tests/architecture-guardrails.test.js` 落地 Guardrail 7 与四类合成违规负控单测。
- **#370（全链路整合与证明对齐）**：`tests/personal-compliance-integration.test.js` 在同一合成双端同步空间夹具上贯通全部 24 条用户故事，并同步对齐离线/运行时证明脚本与全部项目文档。
