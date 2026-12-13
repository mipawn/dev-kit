---
name: commit-message
description: 按本机 git cz 约定拟写、审查和拆分提交信息，或在授权后执行提交。生成文案不等于授权提交。
---

# 提交约定

`<type>(<scope>): <emoji> <中文动词开头的摘要>`，范围不明确就省略括号。摘要不超过 50 字，不加句号。沿用 ~/.czrc 的类型及图标。

| 类型 | 类型 | 类型 |
|---|---|---|
| feat ✨ 功能 | fix 🐛 修复 | refactor ♻️ 重构 |
| docs 📝 文档 | style 💄 格式 | perf ⚡ 性能 |
| test ✅ 测试 | build 📦 构建依赖 | ci 💚 CI |
| chore 🔨 维护 | revert ⏪ 回滚 | |

```text
fix(ui): 🐛 修复弹窗重新打开时残留旧值
```

- 必要时正文用两三条解释原因、影响或迁移。关联问题用 `closed: #123`，feat / fix 的破坏性变更用 `BREAKING CHANGE:`。禁止 Co-Authored-By 及任何 AI 或工具署名。
- 每仓确认分支、`git status --short`、`git diff`、`git diff --staged` 和新增文件。只暂存相关范围；已有他人暂存项需隔离，不擅自撤销。独立目的拆分，提交后核对结果。
- 没有明确授权不改历史、不推送、不建分支。发布到 dev / qa 按全局约定执行，冲突立即停。
