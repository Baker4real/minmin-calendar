# Minmin Calendar Agent 入口

## 开始任务

1. 先读 `README.md` 的项目结构、本地开发、验证和仓库卫生说明。源码与测试以文件树为准，云函数依赖查各自的 `package.json` / `package-lock.json`。
2. 涉及 Room、日期、预测、日历语义、UX 或云函数时，先按模块查 `CONTEXT.md`（术语见 Domain Language，职责见 Technical Shape），再按 `docs/adr/README.md` 范围表读对应 ADR。建议和实现都须符合领域约定。视觉工作同时读 `DESIGN.md`。长段落截断时用 `.{0,60}关键词.{0,60}` 取片段。
3. 多 worktree 或子代理运行时，结构与调用流只读查询主检出的 `.codegraph/` 索引，编辑留在各自 worktree。依赖与 Playwright 浏览器按 `README.md`「Local Development」准备。
4. 删除代码、改签名或评估影响面前，用全仓 grep 核对调用者。CodeGraph 可能漏报页面调用、误报导出行，只用它取源码。
5. 已知 WXML/WXSS 选择器或模板标记时直接搜索并局部读取，无需先跑 CodeGraph。组件视觉或动效审计先用 `node tests/impeccableAudit.mjs --component <id> --out <路径>`（全站跨页用 `--component all`）定位 `DESIGN.md` 与 `docs/motion-and-interaction.md` 行号，按段读取。

## 完成标准

- 从 `README.md` 的 Verification 选择覆盖改动面的检查；日期、Room、日历或页面共享行为变化时运行完整轻量检查组合。
- 涉及日历、月度唱片、弹层、编辑页或记录页视觉与文案变化时，收口前运行 `npm run verify:proofs` 复核离线 Playwright 证明脚本，防止静态证明静默漂移。
- UI 变化由实现者和评审者按 `docs/devtools-verification.md` 的「UI 收尾清单」核对布局和端到端流程。默认在微信开发者工具模拟器当前机型验收，关票和发布无需真机实测。交付前按清单披露未验证项。
- epic 级改动（一次 implement-spec / 多张子票收口）合并前，在 `docs/verification-log.md` 文末追加一条当日条目（要点、测试数、未验证项）；单张子票或小修不追加。
- 所有适用检查通过且 `git diff --check` 无错误后才声明完成，并报告未运行检查及残余风险。

## 工作流指针

- GitHub Issues（发 issue、评论或贴证据前读）：`docs/agents/issue-tracker.md`
- Triage 标签：`docs/agents/triage-labels.md`
- 领域文档与 ADR 路由：`docs/agents/domain.md`
