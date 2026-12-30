# 断点与看板

- **默认建任务**：大多数业务需求、线上 Bug 修复，以及跨仓、偶现、需复现证据或等联调跟踪的复杂 Bug。
- **例外不建**：改文案或样式微调等极小改动、开发期随手修的零散小 Bug、纯讨论或只读查因；若中途扩大范围或本轮交付未闭环（待确认、待 CR、待验收或待发布），补建轻量卡。
- **两档细粒度**：常规单仓需求（默认 `--kind light`）与线上/复杂 Bug（`--kind bug`）用轻量卡（约 15~25 行）；多仓需求、复杂业务改造、跨仓或需修历史数据的线上故障用完整卡（`--kind full`）。

工作区默认 ~/.agents/workspace，可用 AI_WORKSPACE_DIR 指向本机独立目录。配置更新不迁移任务。

```bash
wf=~/.agents/skills/task-workspace/scripts/workflow.mjs
node "$wf" create task-name --title "目标" --repos "web,service" --kind light
node "$wf" create fix-order --title "线上订单重复" --repos "service" --kind bug
node "$wf" search "关键词" --scope all --history
node "$wf" list
node "$wf" show task-name
node "$wf" board
node "$wf" archive YYYYMMDD-task-name
```

在工具源码目录也可直接用 node devkit.mjs workspace 加同样的子命令。示例仅展示命令形式。归档时使用 list 中带日期的完整 ID。先查重，只有用户确认验收后才标 done 并归档。

- AI 直接编辑 tasks/<id>/TASK.md。文件头保持单行键值，标题 title、当前状态 status、可选仓库 repos（逗号分隔）、下一步 next。正文按需要增删，不用凑齐模板。用相对链接放本次 evidence/ 的证据。
- 随时选状态。working 处理中、decision 需决定、blocked 阻塞、review 待审查、acceptance 待验收、done 已完成。进度、审查和验证彼此独立。看板展示最后写入时间，不承诺后台运行。
- 记录目标与边界、决定及理由、各仓分支和基线、当前断点、未决反例、实际证据及缺口。验收场景注明环境和版本，区分静态、实测、未测与受阻。独立 CR 另记审查范围，不能用任务状态推断通过。
- 有重要变化、准备交接或暂停时先重读再更新，避免覆盖另一会话。更新后运行 board 重新生成本地快照。不要把业务数据、凭据和日志原文写入任务或看板。
- 恢复先 show，再按需读设计与证据，现场对照 Git 基线、未提交和新增文件，变动后重新评估受影响的结论。旧 status.md 只读兼容；需要接续时在同目录新建 TASK.md，保留历史材料并复核旧结论。

## 接续与防漂移护栏

- 新会话只说“继续”未指明目标时，即使只有一条活动任务也先列候选等确认。
- 用户确认改需求或变更范围时，在首笔代码修改前或同步写回 `TASK.md`，替换过时指令并逐条核对受影响验收项。
- 区分状态与证据：已验收、部分通过待返工、等待中（写清恢复条件）、已取消/被整单替代（保留原因不自动切目标）、证据不明（不得凭时间久远自动关单）；不得为关单弱化验收标准。
- 换会话本身不使旧验证失效：核对代码、规则和输入未变即可复用，仅重验受影响部分。
- 验收归档或线上 Bug 修完时顺带评估是否有值得复用的新约定或踩坑，有则更新 `knowledge/`，无则不写。
