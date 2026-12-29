---
type: reference
title: "Minmin Calendar 补充术语"
tags: [project-docs, glossary, period, memory]
intent: "定义经期分组与欢乐时光同日多次及快捷记录的补充领域术语"
---

# Minmin Calendar 补充术语

这里记录设计确认的补充术语；既有领域语言见 [CONTEXT.md](CONTEXT.md)。

## Language

**经期月份分组 / Period month group**:
开始日期属于同一公历年月的经期记录的集合，每条记录保持独立身份。跨月、跨年的经期唯一归入开始日期所在的年月。
_Avoid_: 月度经期记录、统合经期记录

**欢乐时光同日计数 / Daily happy-time count**:
同一公历日期下全部独立**欢乐时光**记录的条数，用于表达该日发生次数，不是按天合并存储的计次记录。
_Avoid_: 单日合并记录、每日计次记录

**同日次序 / Same-day sequence**:
同一公历日期存在两条及以上**欢乐时光**时，按录入先后动态派生的展示序次（「第 1 次」「第 2 次」等）。它只用于区分同日各条记录，不代表真实发生时刻，也不作为固定编号写入记录；删减或改日期后按该日现存记录重新排定。
_Avoid_: 发生时间、时段、固定次序编号

**快速记一次 / Quick-add happy time**:
在已打开的某日面板内直接新增一条该日纯日期**欢乐时光**打点记录的动作，与打开编辑页按日期与 1–9 次步进打点的「记欢乐时光 / 补记欢乐时光」并列。二者均不存自由文字内容，且每次打点各产生一条独立的**欢乐时光**记录（见 [ADR-0010](docs/adr/0010-happy-time-multi-entry-and-quick-ops.md)、[ADR-0011](docs/adr/0011-personal-miniprogram-compliance-no-ugc-no-share.md)）。
_Avoid_: 点赞打卡、次数加一、直接改计数

**同步空间 / 同步码 / Sync space & sync code**:
面向用户的多端云同步表述（底层仍复用既有 Room 数据模型与 6 位 `roomCode`）：单台设备可先建码独立使用（「单端使用」），将 6 位同步码复制到另一台设备输入后即可双向同步同一份结构化日历（「已多端同步」）。全站不提供微信内转发分享入口，也不展示记录作者归属。
_Avoid_: 两个人的专属空间、双人共享房间、发给 TA
