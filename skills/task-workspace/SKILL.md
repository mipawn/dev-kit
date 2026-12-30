---
name: task-workspace
description: 单独查看任务、创建或恢复断点、生成本机看板、归档、定位多仓基线与私有项目知识。无需先走需求交付。
---

# 本机工作区

- 看板、任务或接续使用[任务说明](references/tasks.md)。默认保存在 ~/.agents/workspace，支持 AI_WORKSPACE_DIR。资料只留本机，禁止放入源码、分发目录和业务仓库。建任务按细粒度分档：`create <slug>` 默认轻量需求卡、`--kind bug` 线上/复杂 Bug 卡、`--kind full` 多仓或复杂任务完整卡。
- 查项目约束、历史踩坑或复用经验，按[知识规则](references/knowledge.md)只取命中的卡片；可直接运行 `node ~/.agents/skills/task-workspace/scripts/workflow.mjs search <关键词>`（可选 `--scope knowledge|tasks`、`--history` 含归档）获取受控摘录。项目速览可用 `node ~/.agents/skills/task-workspace/scripts/inspect.mjs <目录...>`。禁用或未安装 Git 时加 --no-git，仅读依赖声明、文件入口和知识索引，缺失的仓库信息不能当作工作区干净。
- 先核对断点和实际变更。AI 直接维护 TASK.md。手改后执行 `node ~/.agents/skills/task-workspace/scripts/workflow.mjs board`，交付生成的 BOARD.html 链接。只查看任务不启动编码或测试。
