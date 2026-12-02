---
type: reference
title: "Issue 297 current 视觉证据"
tags: [project-docs, verification, evidence]
intent: "#297 全站模拟器视觉验收的精选 current 覆盖图与来源对账"
---

# Issue 297 current 视觉证据

2026-12-02 在当前微信开发者工具模拟器中采集，全程不切机型；实际逻辑视口均为 390×844。31/31 required 视觉格全部经图像读取工具逐张目视通过；每格一张精选图，其中 22 张来自受管采集器的 current 裁剪、9 张为完整当前帧。完整账本另采用 31 张全帧与 24 张裁剪，共 55 张 current；run-01 至 run-08 的 138 条运行采集记录全部为 current，没有 stale、runtime-unconfirmed 或 historical-unbound。run-07 中三张全帧及其裁剪因场景覆盖不足或白屏被视觉拒收，已由同源码、同 nonce 的 run-08 六张图替换，未纳入最终采用集。

- 源码范围：`app-pages-utils`；SHA-256：`0362d5bd71983a140680476a0fe5a40d0ebbeecaec0e92dd110a20d38452d5e1`。
- 编译 nonce：`59efad6a-14d8-46d2-984d-f31496080b28`；每张原图前后均从编译环境回读同一 probe，并非由 aesthetic-proof 结果补写。
- 隐私：仅替身 Room ABC123 与 standin-* 数据；公开图不含真实房间、真实记录或本机绝对路径。
- 恢复：run-01 至 run-08 八轮均逐份核对 storage hash、`wx.cloud=restored`、原 accessor、stub 清除与六个 wx 方法完整；run-08 的 storage 前后 salted SHA-256 同为 `cd28b91f034828c9256db81ab4dee8c6dc5f028ed35a8e3bb3cb751b72a79371`，并已 reLaunch 首页。完整报告位于 `.scratch/standin/issue-297/run-08/restore-report.json`，八轮摘要见 `coverage-summary.json` 的 `restoreAllRuns`。
- 对账：`coverage-summary.json` 逐格保存 required/status、route/state/density、实际 windowWidth/windowHeight、图片与源码 SHA-256、nonce、公开图和 .scratch 原图路径；完整矩阵、scope manifest、视觉账本与恢复历史保留在 `.scratch/standin/issue-297/`。

| 格 | Route | 密度 | 实际视口 | 图片 SHA-256 | 精选图 | current 原始证据 |
|---|---|---:|---:|---|---|---|
| home-full-no-countdown | pages/index/index | full | 390×844 | `39d9210a118261cb50395d5c3e5b83026ba1d92c56c7de1f69f605f5e05b92bc` | [图](home-full-no-countdown-390x844.png) | `.scratch/standin/issue-297/run-07/home-full-no-countdown.png` |
| home-full-countdown | pages/index/index | full | 390×844 | `75369eeea3abb1b4e6a3ea63b11372413fddd2609e3786a244a5d765bc77fc4f` | [图](home-full-countdown-390x844.png) | `.scratch/standin/issue-297/run-07/home-full-countdown.png` |
| home-compact-no-countdown | pages/index/index | compact | 390×844 | `3afd324c0cc8f4315337a49eee44816dbcd55dd1bae2afd0ab230b12951bb095` | [图](home-compact-no-countdown-390x844.png) | `.scratch/standin/issue-297/run-07/home-compact-no-countdown.png` |
| home-compact-countdown | pages/index/index | compact | 390×844 | `4cd8233ca875ab91c81458aabd2a5a4901edd543bea97b4ddf7cad6713de7074` | [图](home-compact-countdown-390x844.png) | `.scratch/standin/issue-297/run-07/home-compact-countdown.png` |
| home-waiting-pair-negative | pages/index/index | full | 390×844 | `0efbb9fa78a8793ea951e3cefb26104f793245284700696d85faaaef7f9f0ce5` | [图](home-waiting-pair-negative-390x844.png) | `.scratch/standin/issue-297/run-07/home-waiting-pair-negative.png` |
| home-unknown-pair-negative | pages/index/index | — | 390×844 | `89a3149aa03a6622d22641599d1b368a166248868f2c59f0e33f60dfb8c21bcd` | [图](home-unknown-pair-negative-390x844.png) | `.scratch/standin/issue-297/run-07/home-unknown-pair-negative-public.png` |
| home-empty-guide | pages/index/index | full | 390×844 | `70e4bee9ccfcd2f542d6bf5a0982d96405f08aff49ef25b9b20829e20fc467a6` | [图](home-empty-guide-390x844.png) | `.scratch/standin/issue-297/run-07/home-empty-guide.png` |
| home-skeleton | pages/index/index | full | 390×844 | `091337eb297c7ea0391eaa7cca167ba9109f74f8d58ea010ba1e6c910b744d41` | [图](home-skeleton-390x844.png) | `.scratch/standin/issue-297/run-07/home-skeleton.png` |
| home-monthly-recap | pages/index/index | full | 390×844 | `b747aecc3433a3e86a3e9cbcda4b067d693003ea814c74f3eaa5ca6c29e2aaa6` | [图](home-monthly-recap-390x844.png) | `.scratch/standin/issue-297/run-08/home-monthly-recap-public.png` |
| home-prediction | pages/index/index | full | 390×844 | `7b2ba35b5f2844d149e4786f12a3a343bdd707b7b98fb3f1b55e3e8e191ecab2` | [图](home-prediction-390x844.png) | `.scratch/standin/issue-297/run-07/home-prediction-public.png` |
| home-month-picker | pages/index/index | full | 390×844 | `95c21a03f88fbec649db7b12ded3dfcbc77fe0a36c761c0543b3fbeaab13a737` | [图](home-month-picker-390x844.png) | `.scratch/standin/issue-297/run-07/home-month-picker-public.png` |
| home-day-detail-paired | pages/index/index | full | 390×844 | `d1381c7dbad3e03cb87181852ad7b24e79a8740fc41a25dcea7d1e201b06de0d` | [图](home-day-detail-paired-390x844.png) | `.scratch/standin/issue-297/run-08/home-day-detail-paired-public.png` |
| home-future-empty | pages/index/index | full | 390×844 | `c7197353438732721aefcba31dc203092fac01651bdd5d7839ee9d64909cc76f` | [图](home-future-empty-390x844.png) | `.scratch/standin/issue-297/run-07/home-future-empty-public.png` |
| records-period-data | pages/period/period | — | 390×844 | `796defc2988a4e8fb510ad39c5830aeb2896569be98aa4d6cc95e9d4747987d6` | [图](records-period-data-390x844.png) | `.scratch/standin/issue-297/run-07/records-period-data.png` |
| records-memory-data | pages/period/period | — | 390×844 | `cd78b2ddd88f7d35ba1d45857f8da6343fd72255b2d63df6749e7cfb34de5251` | [图](records-memory-data-390x844.png) | `.scratch/standin/issue-297/run-07/records-memory-data-public.png` |
| records-period-zero | pages/period/period | — | 390×844 | `2adb254a78cdb19d689465c2593095711fca0ce8a32110bb95b47d1f00e8b001` | [图](records-period-zero-390x844.png) | `.scratch/standin/issue-297/run-07/records-period-zero-public.png` |
| records-memory-zero | pages/period/period | — | 390×844 | `44aac765eba253d9dd3bf3ae6d8c7f7e5603285448f9287f5ce1dc1294a2565c` | [图](records-memory-zero-390x844.png) | `.scratch/standin/issue-297/run-07/records-memory-zero-public.png` |
| records-period-first-failure | pages/period/period | — | 390×844 | `f5ec53d419c114c8bc7616050f5b6e2f66fd03f06dd4cbb9e7bdfaa6d12f054a` | [图](records-period-first-failure-390x844.png) | `.scratch/standin/issue-297/run-07/records-period-first-failure-public.png` |
| records-memory-first-failure | pages/period/period | — | 390×844 | `91ccf3ed4c5a2f7c9e1de58bfd33d42896880f8bdc30fe09b981307ab7439315` | [图](records-memory-first-failure-390x844.png) | `.scratch/standin/issue-297/run-07/records-memory-first-failure-public.png` |
| records-period-skeleton | pages/period/period | — | 390×844 | `9a2a175b4084e1d280508cec22562e74984fabb4ac4b1e355bcd347d4e08ed7e` | [图](records-period-skeleton-390x844.png) | `.scratch/standin/issue-297/run-08/records-period-skeleton-public.png` |
| records-memory-skeleton | pages/period/period | — | 390×844 | `ce2d0580964cf7b5b1e7e266f021fc7cbabfefa4b48a846c1601c2d7fb395142` | [图](records-memory-skeleton-390x844.png) | `.scratch/standin/issue-297/run-07/records-memory-skeleton-public.png` |
| memory-letter-rest | pages/memory/edit/edit | — | 390×844 | `36bbb3b928ab7d1adeaa691d7b124a1c39e0dffb3ed7115a05c598437685440b` | [图](memory-letter-rest-390x844.png) | `.scratch/standin/issue-297/run-07/memory-letter-rest-public.png` |
| memory-letter-focus | pages/memory/edit/edit | — | 390×844 | `28323cf2c5c7dc2f46334dd99a250d7b6997286d910181b4a6efedb7fca1a952` | [图](memory-letter-focus-390x844.png) | `.scratch/standin/issue-297/run-07/memory-letter-focus-public.png` |
| memory-date-panel | pages/memory/edit/edit | — | 390×844 | `bb3fada3d9b715454bcc7458c636986a25c3af9efd7198a4eb8e9f7ea0901624` | [图](memory-date-panel-390x844.png) | `.scratch/standin/issue-297/run-07/memory-date-panel-public.png` |
| period-editor | pages/period/edit/edit | — | 390×844 | `d21c6606427c12ba4bc763742079be0fa6ebfd1a938aef2907e5b0b1b2317bdd` | [图](period-editor-390x844.png) | `.scratch/standin/issue-297/run-07/period-editor.png` |
| bind-unselected | pages/bind/bind | — | 390×844 | `31ca788c653d368a30b2f5dc8f17ef50af673c9791d76c441519cf1177a589b1` | [图](bind-unselected-390x844.png) | `.scratch/standin/issue-297/run-07/bind-unselected-public.png` |
| bind-join-incomplete | pages/bind/bind | — | 390×844 | `3263ad52dcfa682d3ff33007a33befd4069bb327eb9ca56760b3e5514fab9acd` | [图](bind-join-incomplete-390x844.png) | `.scratch/standin/issue-297/run-07/bind-join-incomplete-public.png` |
| bind-join-filled | pages/bind/bind | — | 390×844 | `3e31e62a7c97507960792cadd937e1371f7fedc1c9168622c1fb17104310d1ee` | [图](bind-join-filled-390x844.png) | `.scratch/standin/issue-297/run-07/bind-join-filled-public.png` |
| settings-density-compact | pages/settings/settings | compact | 390×844 | `78d49b5b417718491e3b5dfa5b337eed6b6a39abf81f08578de5d1acbcc8763c` | [图](settings-density-compact-390x844.png) | `.scratch/standin/issue-297/run-07/settings-density-compact-public.png` |
| settings-density-full | pages/settings/settings | full | 390×844 | `4ccbeea5e471c851a177a1425754d70c5bef204063ab8344cc3d735549963f30` | [图](settings-density-full-390x844.png) | `.scratch/standin/issue-297/run-07/settings-density-full-public.png` |
| settings-help-close | pages/settings/settings | full | 390×844 | `e62757e31ebe5b6884544dd179dcfe11b4d313ba89b6c1f76656c703aa33caa7` | [图](settings-help-close-390x844.png) | `.scratch/standin/issue-297/run-07/settings-help-close-public.png` |

## 未验证边界

selector tap 与页面公开方法只用于建立可见状态，不冒充微信实际坐标可达；本轮没有使用 OS 键鼠或通用桌面 GUI，31 格的实际坐标均记为 unverified。Memory focus 图由页面方法进入可见焦点类，原生键盘、光标与物理 focus 事件未实听/实触。骨架图证明 current 静态帧，真实脉冲时序与物理减弱动效未测量。物理真机、VoiceOver/TalkBack 实听、真实惯性、原生分享面板与微信内实际坐标均不属于本批图的通过范围。
