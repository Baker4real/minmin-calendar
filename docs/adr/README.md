---
type: index
title: "Architecture Decision Records"
tags: [project-docs, index]
intent: "按改动面查找必须遵守的 ADR"
---

# Architecture Decision Records

改动落在下表左列任一范围时，先读对应 ADR；建议或实现与 ADR 冲突时，先在 ADR 追加补充再改代码。

| 改动范围 | ADR |
|---|---|
| 个人主体微信合规（零自由文本、零微信分享转发、去社交与作者文案、欢乐时光纯日期打点与次数） | [0011 个人主体合规收敛——零自由文本、零微信分享与中性多端同步](0011-personal-miniprogram-compliance-no-ugc-no-share.md) |
| 欢乐时光同日多次记录、同日次序、无正文文案、日历/唱片同日计数、当日面板快速记一次与快捷删除 | [0010 欢乐时光同日多次保持独立记录与派生次序](0010-happy-time-multi-entry-and-quick-ops.md) |
| 确认交互、底部弹层、跨页共享样式与模板、引入 UI 库或更换渲染引擎 | [0009 应用内确认与界面复用方式](0009-in-app-confirmation-and-ui-reuse.md) |
| 全应用共用的 Room 记录（首页、记录 tab、经期编辑会话读同一份）的加载、同步与 Room 归属，记录编辑会话与当日快捷增删的保存、草稿、未确认核对（含删除回读）、合并与删除 | [0008 首页记录同步与记录编辑的 module 归属](0008-home-record-sync-and-record-edit-ownership.md) |
| 经期状态（进行中 / 结束日期不详 / 已结束）、结束日期默认值、补记、时长统计、预测用到的样本，某天归哪条经期与本月覆盖天数，预期时长的来源 | [0007 经期记录允许在结束日期未知时保存](0007-open-ended-period-records.md) |
| 退出房间、解除绑定、所有权转移 | [0001 Room Leave Transfers Ownership to the Remaining Member](0001-room-leave-ownership-transfer.md) |
| 房间码生成、唯一性、`rooms.roomCode` 索引 | [0002 房间码必须使用唯一索引保护](0002-room-code-unique-index.md) |
| 一人一房间、创建 / 加入的并发冲突、`roomMembers` | [0003 用成员锁保护单用户单房间](0003-room-member-locks.md) |
| 最后一人离开、归档、创建者恢复 | [0004 空房间归档以支持恢复](0004-empty-room-archive-recovery.md) |
| 前端读写 records 的入口、页面直接调用云函数 | [0005 RoomDataClient 作为唯一 records 前端 interface](0005-room-data-client-single-records-interface.md) |
| `rooms` 身份查询、复合索引 | [0006 rooms 身份查询使用复合索引](0006-room-membership-lookup-indexes.md) |

新增 ADR 用 `NNNN-short-title.md`，并在上表加一行，写明哪些改动必须先读它。适用场景：会影响后续实现选择的决定，例如数据模型、测试运行器、云函数网关、日历标记体系。
