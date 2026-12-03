# Minmin Calendar Agent 入口

## 开始任务

1. 先读 `README.md`，以其中的项目结构、本地开发、验证和仓库卫生说明为现役入口。
2. 涉及 Room、日期、预测、日历语义、UX 或云函数时，先读 `CONTEXT.md`；按 `docs/adr/README.md` 的改动范围表读取对应 ADR，建议和实现都不得与之冲突；视觉工作同时读取 `DESIGN.md`。这些文档和 `docs/` 下的文档一段占一行，Grep 命中显示 `[Omitted long matching line]` 时加 `-o`，模式写成 `.{0,60}关键词.{0,60}` 取片段。
3. 读取相关源码和测试后再修改。源码路径、云函数依赖和测试集合以当前文件树、各云函数自己的 `package.json` / `package-lock.json` 与测试文件为事实源，不在本文件维护副本。
4. 多 worktree 或子代理运行时，`.codegraph/` 索引只在主检出里（worktree 不带索引）；结构、调用流查询指回主仓库路径做只读检索，编辑仍在各自 worktree。worktree 的依赖与 Playwright 浏览器按 `README.md`「Local Development」准备。
5. 删除代码、改签名或估影响面前，调用者以全仓 grep 为准。CodeGraph 的调用者清单在本仓库漏报过页面里的调用，也把导出行算成过调用者（2026-11-11 实测），只用它取源码。
6. 已知 WXML/WXSS 选择器或模板标记时直接搜索并局部读取，样式任务不必先跑 CodeGraph；组件级视觉或动效审计先用 `node tests/impeccableAudit.mjs --component <id> --out <路径>`（全站跨页审计用 `--component all`）定位 `DESIGN.md` 与 `docs/motion-and-interaction.md` 行号后按段读取，不重复整篇通读长文档。

## 完成标准

- 从 `README.md` 的 Verification 选择覆盖改动面的检查；日期、Room、日历或页面共享行为变化时运行完整轻量检查组合。
- UI 变化还需按 `docs/devtools-verification.md` 的「UI 收尾清单」验证布局和相关端到端流程，运行态只在模拟器当前机型上验收；实现者与评审者都核对清单，环境不可用时明确记录未验证项；写交付报告前回到清单逐项对照。
- epic 级改动（一次 implement-spec / 多张子票收口）合并前，在 `docs/verification-log.md` 文末追加一条当日条目（要点、测试数、未验证项）；单张子票或小修不追加。
- 所有适用检查通过且 `git diff --check` 无错误后才声明完成，并报告未运行检查及残余风险。

## 工作流指针

- GitHub Issues（发 issue、评论或贴证据前读）：`docs/agents/issue-tracker.md`
- Triage 标签：`docs/agents/triage-labels.md`
- 领域文档与 ADR 路由：`docs/agents/domain.md`
