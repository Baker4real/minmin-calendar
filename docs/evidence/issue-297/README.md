---
type: reference
title: "Issue 297 current 视觉证据"
tags: [project-docs, verification, evidence]
intent: "#297 全站模拟器视觉验收的精选 current 覆盖图与来源对账"
---

# Issue 297 current 视觉证据

2026-12-02 按评审后的 v2 证据合同在当前微信开发者工具模拟器中重新采集，全程不切机型；实际逻辑视口均为 390×844。旧证据合同下的 31 格图没有回填或继承为 current。本轮 31/31 required 视觉格全部经图像读取工具逐张目视通过；每格一张精选图，其中 22 张来自受管采集器的 current 裁剪、9 张为完整当前帧。最终账本采用 31 张全帧与 24 张裁剪，共 55 张 current；run-01、run-02、run-03 的 59 条运行采集记录全部为 current，没有 stale、runtime-unconfirmed 或 historical-unbound。

- 源码范围：`app-pages-utils`；SHA-256：`0362d5bd71983a140680476a0fe5a40d0ebbeecaec0e92dd110a20d38452d5e1`。
- 编译 nonce：`80fc6966-e70e-4073-bf2e-e1881c8e3692`；每张原图前后均从编译环境回读同一 probe，并非由 aesthetic-proof 结果补写。
- worktree / 端口绑定：采集分支 `review/issue-288-fixes`，采集时 HEAD `6e9d1dbf828b5529b7c56df9c6759b79262b9b64`；本地 ledger 的 `runtime.projectPath` 逐条等于 proof 的规范绝对 worktree，公开投影仅记录其 SHA-256 `cbdb6f38517eb890bab2bed8613b6e0ffd387770243d41d35eceac9f3c4444c2`。每条 `runtime.wsPort` 均为解析后的实际端口 `9437`，并与 current-only context 的预期 nonce、worktree、端口同时相等才接受。
- 隐私：仅替身 Room ABC123 与 standin-* 数据；pre/post page-data scan 任一 truncated 都会拒绝采集且不写图片或账本。公开图、README 与 coverage-summary 不含真实房间、真实记录或本机绝对路径。
- 恢复：run-01、run-02、run-03 逐份核对 storage hash、`wx.cloud=restored`、原 accessor、stub 清除与六个 wx 方法完整；最终 run-03 的 storage 前后 salted SHA-256 同为 `501ed77babba3cdbda40d56f453ef11d1f34ed1e9fbf9b5b31dc86a207bb2a04`，并已 reLaunch 首页。完整报告位于 `.scratch/standin/issue-297-review-fix/run-03/restore-report.json`，逐轮摘要见 `coverage-summary.json` 的 `restoreAllRuns`。
- 对账：`coverage-summary.json` 逐格保存 required/status、route/state/density、实际 windowWidth/windowHeight、图片与源码 SHA-256、nonce、worktree 路径 hash、ws 端口、公开图和 .scratch 原图路径；完整矩阵、含规范绝对 worktree 的 scope manifest、视觉账本与恢复历史保留在 `.scratch/standin/issue-297-review-fix/`。

| 格 | Route | 密度 | 实际视口 | 图片 SHA-256 | 精选图 | current 原始证据 |
|---|---|---:|---:|---|---|---|
| home-full-no-countdown | pages/index/index | full | 390×844 | `cb5116e7c2e2bbc81202d2ac607539ea7ae051f26b6bc8cb5e4840e3c5aa5849` | [图](home-full-no-countdown-390x844.png) | `.scratch/standin/issue-297-review-fix/run-02/home-full-no-countdown.png` |
| home-full-countdown | pages/index/index | full | 390×844 | `3a530702198bd2da58c21bc68d32ae7715f416d03674a8236b03a7b138aedb1d` | [图](home-full-countdown-390x844.png) | `.scratch/standin/issue-297-review-fix/run-02/home-full-countdown.png` |
| home-compact-no-countdown | pages/index/index | compact | 390×844 | `82e077739d3d95d70350380da2acf5d862cfc434fbccd29881d804f4495d133b` | [图](home-compact-no-countdown-390x844.png) | `.scratch/standin/issue-297-review-fix/run-02/home-compact-no-countdown.png` |
| home-compact-countdown | pages/index/index | compact | 390×844 | `88ccb4ef0d0c5229132c61e45a4d02347783c1485e3210c50a2ff7799c04afe2` | [图](home-compact-countdown-390x844.png) | `.scratch/standin/issue-297-review-fix/run-02/home-compact-countdown.png` |
| home-waiting-pair-negative | pages/index/index | full | 390×844 | `51f42df9790c40a159b8b96b3e6098d9ffbbed5baac3b3348c17822e4fcda661` | [图](home-waiting-pair-negative-390x844.png) | `.scratch/standin/issue-297-review-fix/run-02/home-waiting-pair-negative.png` |
| home-unknown-pair-negative | pages/index/index | — | 390×844 | `dfe6fd1483a5bba0c78b90a8c6a86a8f9bb6dfc9ab20a46e3184c7641e3d65a5` | [图](home-unknown-pair-negative-390x844.png) | `.scratch/standin/issue-297-review-fix/run-02/home-unknown-pair-negative-public.png` |
| home-empty-guide | pages/index/index | full | 390×844 | `264399a2d50f6d93edf65633e1b34b16f6be835611236ee5f63500979f2842c4` | [图](home-empty-guide-390x844.png) | `.scratch/standin/issue-297-review-fix/run-02/home-empty-guide.png` |
| home-skeleton | pages/index/index | full | 390×844 | `90b34a09a166014e91dddf2acfd85402e29953b0740fdbd66478de4326920061` | [图](home-skeleton-390x844.png) | `.scratch/standin/issue-297-review-fix/run-02/home-skeleton.png` |
| home-monthly-recap | pages/index/index | full | 390×844 | `08b297881dab30e3e17b25bf66193a57cd3a79bd49bc84460cdee9887e6a6176` | [图](home-monthly-recap-390x844.png) | `.scratch/standin/issue-297-review-fix/run-03/home-monthly-recap-public.png` |
| home-prediction | pages/index/index | full | 390×844 | `6e21f7c1e74e3ee76bb315a215103caa6761742c7eb2a445ba159f9fdf7f957e` | [图](home-prediction-390x844.png) | `.scratch/standin/issue-297-review-fix/run-02/home-prediction-public.png` |
| home-month-picker | pages/index/index | full | 390×844 | `bac6d67cec6d941b209559843598047d04006def3c5a7a3e02fcef97d33b8914` | [图](home-month-picker-390x844.png) | `.scratch/standin/issue-297-review-fix/run-02/home-month-picker-public.png` |
| home-day-detail-paired | pages/index/index | full | 390×844 | `09f2a4421f3495b8f7db6969bde89e435f61ad8c202dec4185828d0fa36dcdd0` | [图](home-day-detail-paired-390x844.png) | `.scratch/standin/issue-297-review-fix/run-03/home-day-detail-paired-public.png` |
| home-future-empty | pages/index/index | full | 390×844 | `f51b887d85dcc0037de0a57e8b46a6d01603c41b86a8d7581a92f4a7c53e39a2` | [图](home-future-empty-390x844.png) | `.scratch/standin/issue-297-review-fix/run-02/home-future-empty-public.png` |
| records-period-data | pages/period/period | — | 390×844 | `dd9bed9deea03ce3f943ed3c3abd521afa7d2c4ada686787978ec1a3bc84d2ab` | [图](records-period-data-390x844.png) | `.scratch/standin/issue-297-review-fix/run-02/records-period-data.png` |
| records-memory-data | pages/period/period | — | 390×844 | `b94da9fb378a98f076c5cbc352523547ecf3a5c3e4a2c248a2bdb36631f882d0` | [图](records-memory-data-390x844.png) | `.scratch/standin/issue-297-review-fix/run-02/records-memory-data-public.png` |
| records-period-zero | pages/period/period | — | 390×844 | `e0fac4736b221c8379e86bb979b232cbef6e2180b8f3ea9e065df814308caf20` | [图](records-period-zero-390x844.png) | `.scratch/standin/issue-297-review-fix/run-02/records-period-zero-public.png` |
| records-memory-zero | pages/period/period | — | 390×844 | `266446a91d38059e5d41666422a7de963c4872f2ba2510924e40e29ef01f6b22` | [图](records-memory-zero-390x844.png) | `.scratch/standin/issue-297-review-fix/run-02/records-memory-zero-public.png` |
| records-period-first-failure | pages/period/period | — | 390×844 | `26d779046bd3d4b9876b44d61a8ecb6844449ab9e3da59355743e513ff6ba6b1` | [图](records-period-first-failure-390x844.png) | `.scratch/standin/issue-297-review-fix/run-02/records-period-first-failure-public.png` |
| records-memory-first-failure | pages/period/period | — | 390×844 | `61884d98551ffbb71dec707af89ca47e0ac0c129d7301d858785e016cd5a454d` | [图](records-memory-first-failure-390x844.png) | `.scratch/standin/issue-297-review-fix/run-02/records-memory-first-failure-public.png` |
| records-period-skeleton | pages/period/period | — | 390×844 | `0fd29ad9712d05b9854cd0e176f96ef5c6d9a07d6ad89ce5345c8f2c5acef4ef` | [图](records-period-skeleton-390x844.png) | `.scratch/standin/issue-297-review-fix/run-02/records-period-skeleton-public.png` |
| records-memory-skeleton | pages/period/period | — | 390×844 | `5149dcba9abd62203f586d16ef3665d839137c862be6dd70799d21b79e2438a7` | [图](records-memory-skeleton-390x844.png) | `.scratch/standin/issue-297-review-fix/run-02/records-memory-skeleton-public.png` |
| memory-letter-rest | pages/memory/edit/edit | — | 390×844 | `db1876ef370205f9bb366692f337f877b1978add9812b362b8ca279aed98ec9a` | [图](memory-letter-rest-390x844.png) | `.scratch/standin/issue-297-review-fix/run-02/memory-letter-rest-public.png` |
| memory-letter-focus | pages/memory/edit/edit | — | 390×844 | `71f76c33da6de37d4d6b471daea18305eab6a336fc979e5c882074481336ded9` | [图](memory-letter-focus-390x844.png) | `.scratch/standin/issue-297-review-fix/run-02/memory-letter-focus-public.png` |
| memory-date-panel | pages/memory/edit/edit | — | 390×844 | `eb443004f3afb613e270b6826d76c71b3d9bef6e17ff0a22f9d3d858b09da012` | [图](memory-date-panel-390x844.png) | `.scratch/standin/issue-297-review-fix/run-02/memory-date-panel-public.png` |
| period-editor | pages/period/edit/edit | — | 390×844 | `dfb05f93074e7936e0e605a63abc82d7070e53cd10194e2f3c40162031b030ea` | [图](period-editor-390x844.png) | `.scratch/standin/issue-297-review-fix/run-02/period-editor.png` |
| bind-unselected | pages/bind/bind | — | 390×844 | `da86984fab71433a9f80f9655597523847419b000a90da7bfddb170362c14fe7` | [图](bind-unselected-390x844.png) | `.scratch/standin/issue-297-review-fix/run-02/bind-unselected-public.png` |
| bind-join-incomplete | pages/bind/bind | — | 390×844 | `c0a411965bb2fe23aec41f8b943c6f2045d5e99d6059644e32e307b1b5a4df70` | [图](bind-join-incomplete-390x844.png) | `.scratch/standin/issue-297-review-fix/run-02/bind-join-incomplete-public.png` |
| bind-join-filled | pages/bind/bind | — | 390×844 | `148163b61c0a9ef72e125f3126344346253bad1efec11a5f50dccb6ff81192ae` | [图](bind-join-filled-390x844.png) | `.scratch/standin/issue-297-review-fix/run-02/bind-join-filled-public.png` |
| settings-density-compact | pages/settings/settings | compact | 390×844 | `cd0daec3b92ad5978a49cbd4a7719bf2c3e7c88b9226b1cdd12b14fddea2c5c0` | [图](settings-density-compact-390x844.png) | `.scratch/standin/issue-297-review-fix/run-02/settings-density-compact-public.png` |
| settings-density-full | pages/settings/settings | full | 390×844 | `b47bf4ff487967f243e6faf09e323ea60273355cadf000fe1d18ad79a598e990` | [图](settings-density-full-390x844.png) | `.scratch/standin/issue-297-review-fix/run-02/settings-density-full-public.png` |
| settings-help-close | pages/settings/settings | full | 390×844 | `6c098a8bdd4296d215d457260b4500079173818207527522b3e4907242c6478d` | [图](settings-help-close-390x844.png) | `.scratch/standin/issue-297-review-fix/run-02/settings-help-close-public.png` |

## 未验证边界

selector tap 与页面公开方法只用于建立可见状态，不冒充微信实际坐标可达；本轮没有使用 OS 键鼠或通用桌面 GUI，31 格的实际坐标均记为 unverified。Memory focus 图由页面方法进入可见焦点类，原生键盘、光标与物理 focus 事件未实听/实触。骨架图证明 current 静态帧，真实脉冲时序与物理减弱动效未测量。物理真机、VoiceOver/TalkBack 实听、真实惯性、原生分享面板与微信内实际坐标均不属于本批图的通过范围。
