---
name: task-workspace
description: 单独查看任务、创建或恢复断点、生成本机看板、归档、定位多仓基线与私有项目知识。无需先走需求交付。
---

# 本机工作区

- 看板、任务或接续使用[任务说明](references/tasks.md)。默认保存在 ~/.agents/workspace，支持 AI_WORKSPACE_DIR。资料只留本机，禁止放入源码、分发目录和业务仓库。
- 查项目约束或复用经验，按[知识规则](references/knowledge.md)只取命中的卡片。项目速览可用 `node ~/.agents/skills/task-workspace/scripts/inspect.mjs <目录...>`。禁用或未安装 Git 时加 --no-git，仅读依赖声明、文件入口和知识索引，缺失的仓库信息不能当作工作区干净。
- 先核对断点和实际变更。AI 直接维护 TASK.md。手改后执行 `node ~/.agents/skills/task-workspace/scripts/workflow.mjs board`，交付生成的 BOARD.html 链接。只查看任务不启动编码或测试。
