# 断点与看板

在用户要求跟踪、跨天、跨客户端或多仓需接力时才建任务。工作区默认 ~/.agents/workspace，可用 AI_WORKSPACE_DIR 指向本机独立目录。配置更新不迁移任务。

```bash
wf=~/.agents/skills/task-workspace/scripts/workflow.mjs
node "$wf" create task-name --title "目标" --repos "web,service"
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
