---
type: reference
title: "Issue Tracker"
tags: [project-docs, reference]
intent: "Issue Tracker"
---

# Issue Tracker

## Tracker

This project uses GitHub Issues in the public repository:

```text
https://github.com/Baker4real/minmin-calendar
```

Use GitHub Issues for new tracked work, bugs, feature requests, and agent-ready implementation briefs. Keep issue titles short, label them with the triage vocabulary in `docs/agents/triage-labels.md`, and link related ADRs, source files, or tests when useful.

## Recommended Issue Shape

```markdown
# <Short Title>

## Problem

What user-visible problem or opportunity does this address?

## Expected Behavior

What should be true when this is done?

## Acceptance Checks

- [ ] Check 1
- [ ] Check 2

## Notes

Links to screenshots, ADRs, code paths, or prior commits.
```

This shape is for standalone bugs and requests. A spec (epic parent) follows the to-spec template. Its sub-tickets follow the to-tickets template: `## Parent`, `## What to build`, `## Acceptance criteria`, a two-digit order prefix in the title (`01 …`), and blockers as native `blockedBy` links instead of a body section. Acceptance criteria list only the checks specific to that ticket. Standing rules already apply to every ticket and stay out of it: `AGENTS.md`「完成标准」 (the README verification set, `git diff --check`) and the global default of no commit, push or deploy without authorization.

## Spec 发现约定

先查 `gh issue view <父票号> --json 'number,state,subIssues' --jq '{number,state,total:.subIssues.totalCount,children:[.subIssues.nodes[]|{number,state}]}'`。`subIssues` 是连接对象，PowerShell 的 `.Count` 不是子票数。若返回条目不足总数，用 `gh api --paginate 'repos/Baker4real/minmin-calendar/issues/<父票号>/sub_issues?per_page=100' --jq '.[] | [.number,.state,.title]'` 补齐，再判断是否拆过票或全部关闭。写入前另核实目标仓库、可见性、所有者和写权限，不以搜索无命中代替核验。

implement-spec 等技能无参数调用时，spec 默认取当前开放的 epic 父票：有子票以 `## Parent` 指向它、整组标记 `ready-for-agent`。只开放一个 epic 时直接采用；多个 epic 同时开放时先与用户确认目标再开工。发现阶段先取父票 `number,title,url,labels` 概要，再取各父票的子票 `number,state,title`。**至少一张子票未关闭**时才进入实施发现：把父票与所需子票正文写入仓库外 JSON 快照并记录 SHA-256，不把整组 `body` 直接输出到会话，再按改动面读取领域与设计文档。**全部子票均关闭**的 epic 是完成态，不进入实施 frontier；不要因为它仍开放或保留 `ready-for-agent` 而重新实现，也不要加载整组正文和领域／设计长文档，只读取关闭核验所需的父票、最终整合子票与验收评论，按「完成态父票关闭」处理。

spec 发布为 epic 父票后，在 `docs/specs/<发布日期>-<slug>.md` 留一份同源副本：frontmatter 照同目录最近一份填写（`title` 与 `# ` 一级标题一致，带 `label: ready-for-agent`），H1 之后一行 `**Issue:** [#<n>](<issue URL>)`，其余正文与父票一致；子票批量发布后，仅在仓库副本末尾追加 `## 拆分记录（仓库副本独有，不在父票正文里）` 记录子票编号范围与起跑顺序。父票是事实源，改父票正文时同步改副本；`to-spec` 与 `to-tickets` 发布前依次运行 `glossary_hits.py --glossary CONTEXT.md --glossary GLOSSARY.md`、`pending_hits.py`，以及公开仓库隐私与内容门禁（`scan-issue-privacy.ps1` 或 `publish-github-tickets.ps1 -DryRun`，读取本机环境变量 `TO_TICKETS_SENSITIVE_TERMS_FILE` 指向的仓库外敏感词清单，无需全文检索配置目录）。新的拆分记录默认在最终整合验收后关闭父票，让完成态退出开放 spec 发现；历史副本中的「父票保持开放」只记录当时约定，不妨碍维护者之后明确授权关闭。

### 子票发布与回填

1. 将票稿写入 `docs/specs/<发布日期>-<slug>.tickets.txt`。有最终整合票且要逐项追溯故事时，在规格副本的 frontmatter 写入本批整合票的顺序号，如 `integration_ticket: "17"`。这个字段只属于本批，别从旧规格照抄。每张票的 `What to build` 用「覆盖故事 3–6、11、28。」这样的格式引用 `User Stories` 中从 1 连续编号的条目。
2. 运行 `node --test tests/docs-index.test.js` 校验父票、编号、依赖和末尾换行。启用故事检查后，每条故事都要有实施票承接，整合票须沿直接或间接阻塞关系覆盖本批所有实施票。只为共用资源错开写入的票仍可独立开工。
3. 检查通过后把原稿复制到仓库外的独立目录，用该副本完成术语、定案、隐私预检与实发。改稿后从仓库版本重新检查。逐张回读 GitHub 的标题、正文、parent、blockedBy 和标签。
4. 回读通过后，在规格副本的拆分表记录「顺序、Issue、标题、Blocked by」。无阻塞写「无」，多项用「、」分隔，连续编号可写成 `#100–#103`。启用故事检查时在第五列「用户故事」原样填入各票的故事编号。再跑同一测试核对表格。可参照[流光丝缎拆分记录](../specs/2026-12-14-jade-silk-polish.md#拆分记录仓库副本独有不在父票正文里)。

## 子票批次回读

关票前固定获准的父票号与子票编号。关票后用同一份清单核对分页结果，例如以下只读命令核对父票 298 下的两张子票。

```powershell
gh api --paginate --slurp 'repos/Baker4real/minmin-calendar/issues/298/sub_issues?per_page=100' | node tests/tools/checkClosureBatch.cjs 298 '300,304'
```

目标缺失、编号重复、归属不符或关闭原因不是 `completed` 时停止清场。`outsideBatch` 只统计清单外的子票，新增子票留给后续批次。另行核对每张目标票的验收评论、分支归属和合入状态。批次回读通过仅覆盖清单内子票，父票仍需核对全部子票。

## 完成态父票关闭

关闭父票前，在上面的分页命令中传入事先核准的**完整子票编号清单**，追加 `--expect-total <总数>`。总数单独从父票的 `subIssues.totalCount` 读取。以 `$parent` 和逗号分隔的 `$children` 为例，以下只读检查要求清单、分页结果和总数三者一致。若出现漏页、新增或替换的子票，先核对变动归属，保留父票开放。

```powershell
$total = gh issue view $parent --repo Baker4real/minmin-calendar --json 'subIssues' --jq '.subIssues.totalCount'
if ($LASTEXITCODE -ne 0 -or $total -notmatch '^[1-9]\d*$') { throw '未取得父票子票总数' }
$pages = gh api --paginate --slurp "repos/Baker4real/minmin-calendar/issues/$parent/sub_issues?per_page=100"
if ($LASTEXITCODE -ne 0) { throw '子票分页读取失败' }
$pages | node tests/tools/checkClosureBatch.cjs $parent $children --expect-total $total
if ($LASTEXITCODE -ne 0) { throw '子票全量核验失败' }
```

开放父票本身不是未完成工作的证据。当前任务明确要求继续处理或关闭时，依次核验：tracker 回读全部子票和最终整合票均为 `CLOSED`；最终验收评论中的完整门禁与必需运行产物齐全，逐项披露仍未验证的平台边界；最终验收与整合提交均是当前 `main` 的祖先。证据齐全后生成关票评论，按下方 `evidence:check` 合同校验，使用 `completed` 原因关闭父票并回读状态和评论。缺少或失效哪项证据就只补该项，保持父票开放，不重新实现已关闭子票。历史验收仍有效时，不为关票机械重跑完整门禁或通读领域／设计文档。

## Close and evidence fallbacks

| Trigger | First repair | Still failing |
|---|---|---|
| `gh issue close` returns GraphQL `EOF` | Retry once. If it fails again, `gh api --method PATCH repos/<owner>/<repo>/issues/<n> -f state=closed`, then post the same comment with `gh api --method POST repos/<owner>/<repo>/issues/<n>/comments`. | Stop and report the issue number. Do not say it is closed until the tracker says so. |
| Batch `gh issue create` (e.g. publishing sub-tickets) returns GraphQL `EOF` | Before retrying, list open issues and match the exact title: the issue is often already created. Reuse it if found; otherwise retry the create once. After the batch, read back every ticket's `parent` and `blockedBy` (`gh issue view <n> --json 'parent,blockedBy'`) and repair gaps with `gh issue edit <n> --parent <p>` / `--add-blocked-by '<list>'`. Quote comma lists so PowerShell passes each as one argument. | Stop at the first ticket that still fails, report the created numbers so far, and do not create later tickets that would reference it. |
| A screenshot or other file will not upload to `uploads.github.com` | Commit the file on the branch that holds the work, under `docs/evidence/issue-<n>/`, and add an image to `ALLOWED_IMAGES` in `tests/tracked-images.test.js` with a note on what it shows; push that branch, and put the raw URL in the issue comment. | Leave the ticket open and say the file is only on disk. Do not keep retrying the upload API. |

The repository and its issues are public, so anything posted to an issue or committed here is public. Crop each screenshot to the control under test, or capture on a stand-in Room (`npm run devtools:standin`, see [替身 Room](../devtools-verification.md#替身-room)): real period dates and counts, prediction ranges, memory hearts, notes, room codes, tokens, and other secrets stay off GitHub.

Evidence that names a test quotes its title exactly as written in `test('…')` and adds its `file:line`, so a reader can find the test again; check each quoted title against the file before posting. 发布关票评论前运行 `npm run evidence:check -- --commit <最终40位SHA> --files <逗号分隔评论路径>`；涉及 current 图集时加 `--expect-current-images <数量>`。工具会核对具名测试的最终行号、链接提交和图片存在性，任何改名、行号漂移、错提交或缺图都必须先修正，不能用跳过或放宽断言放行。

## Local Scratch Notes

`.scratch/` is retained only for temporary local notes or drafts that are not ready for the GitHub tracker. Do not treat `.scratch/` as the durable issue source once work is ready to track.
