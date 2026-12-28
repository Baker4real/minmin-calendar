---
type: adr
status: accepted
title: "ADR: RoomDataClient 作为唯一 records 前端 interface"
tags: [project-docs, adr]
intent: "ADR: RoomDataClient 作为唯一 records 前端 interface"
---

# ADR: RoomDataClient 作为唯一 records 前端 interface

**Status:** Accepted
**Date:** 2026-07-17

## Context

所有现有前端 records 调用者都已构造 RoomDataClient，roomRecordsSnapshot 也已有真实的 client seam。utils/cloud.js 仍暴露八个无生产调用的 legacy wrappers，形成第二个浅 module，并迫使 snapshot module 容忍两套 outcome 形状。

## Decision

RoomDataClient 是 Period record 与 Memory record 读取、写入的唯一前端 interface。删除 legacy wrappers，roomRecordsSnapshot 必须接收该 client；首页 partial-success 与 Settings 全量导出语义不变。

## Consequences

新的 records 调用者必须通过 RoomDataClient；只有出现真实的外部调用者时，才可以在实际 seam 新增有测试的定向 adapter，而不能恢复通用 legacy wrappers。

## 2026-12-28 补充

#356 收口页面层隔离后，绑定页归档房间恢复统计不再在页面中直接 `require('../../utils/cloud')` 构造 `RoomDataClient`，改为调用 `utils/roomRecordsSnapshot.js` 的定向读取入口 `loadRestoredRoomRecordCount`：它默认使用 `utils/cloud.js` 构造的 `RoomDataClient`（同时支持测试或调用方显式注入 `client`），复用 `loadSharedRecordsSnapshot` 并行读取双集合并在两集合均成功时返回总条数。`RoomDataClient` 仍是前端记录读写的唯一云接口，页面层不再直接依赖 `utils/cloud.js`。
