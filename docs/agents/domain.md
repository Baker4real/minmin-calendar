---
type: reference
title: "Domain Docs"
tags: [project-docs, reference]
intent: "Domain Docs"
---

# Domain Docs

## Layout

This repository uses a single-context documentation layout.

| Purpose | Path |
|---------|------|
| Domain context | `CONTEXT.md` |
| 现行视觉规则（月刻 · 墨玉） | [色彩与布局](../../DESIGN.md)、[动效与交互](../motion-and-interaction.md) |
| Architecture decisions | `docs/adr/` |
| 已批准的设计记录 | `docs/specs/` |
| 历史实施分解 | `docs/plans/` |
| Agent workflow config | `docs/agents/` |

## Consumer Rules

- Read `CONTEXT.md` before making domain or UX decisions.
- Visual work follows current `DESIGN.md` rules, plus `docs/motion-and-interaction.md` for motion, sheets, press and interaction semantics. Do not keep a second target-vs-baseline track.
- Read relevant source, tests, and ADRs before touching architecture, cloud functions, date logic, or UI conventions.
- Add ADRs under `docs/adr/` for decisions that affect future implementation choices.

## Retrieval

- For `CONTEXT.md`, `DESIGN.md`, `docs/motion-and-interaction.md` and specs, locate headings or decision keywords first, then read the required line range; do not reread whole documents to answer a local question. Use the existing `docs/agents/domain.md` route before searching the repository.
- Use bounded projections for batch issue/ticket or multi-file reads instead of printing complete responses into the conversation. Follow `D:\Codex\.codex\docs\agent-guidance\context-amplification.md` when reading more than ten source files or comparing a visual matrix. Component visual audits start with `node tests/impeccableAudit.mjs --component <id>` (use `--component all` for whole-site or cross-page audits) as documented in `docs/devtools-verification.md`.
- Parallel ticket worktrees are for isolated implementation and offline gates. DevTools runtime work has one owner at a time; follow `docs/devtools-verification.md` for handoff, current-source proof and the shared sheet runtime check.

## Current Domain Boundaries

- [月刻 · 墨玉基础改版](../specs/2026-12-12-jade-calendar-redesign.md)记录圆盘、跨月回顾和月度唱片的设计依据。[全站精修与流光丝缎](../specs/2026-12-14-jade-silk-polish.md)记录后续设计与工单。两份规格中的示意图只用于设计对照。实际行为以当前代码、工单状态和微信验收记录为准。
- 核对六月样图时，运行 `node tests/fixtures/jade-calendar.cjs` 获取五月至七月的合成数据投影。日期标记按天，欢乐时光按条，跨月预测看相邻两月。

- The app is a personal calendar and menstrual-health tracking tool with multi-device cloud sync via a six-character sync code, not a public social product.
- "Happy time" is represented by memory records and should not share marker semantics with "today."
- Period prediction is a lightweight calendar estimate, not medical advice.
- On an overlap day (period + prediction), calendar projection suppresses prediction for that cell only. The homepage no longer has a 预测下次 block; the status line carries that estimate. Legend and prediction explanation remain.
- Period duration with both dates present is always the inclusive date span from `utils/cycle.js`; stored `duration` is not a second display source.
- Flow/symptom allowed-value sets must stay equal between `utils/cycle.js` labels and the self-contained cloud copy in `roomRecords.js`.
