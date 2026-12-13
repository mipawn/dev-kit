# Dev Kit

家里维护通用规则与工具策略，其他电脑只接收选定版本。安装用 Node.js 20+。每台机器独立保留项目知识、任务、账号和验证记录。日常直接向 Agent 描述需求。

## 首选 npx，按版本接收更新

可用 Node.js 20+、npm 自带的 [npx](https://docs.npmjs.com/cli/v11/commands/npx/) 和已有 Git。公司电脑无需配置个人 SSH 密钥、令牌或 Git 身份。只使用公司允许的公开来源，不从公司端上传。Dev Kit 不需要发布到 npm。

在业务目录外执行下列命令。将 COMMIT_SHA 换成 [mipawn/dev-kit 的提交历史](https://github.com/mipawn/dev-kit/commits) 中已核对的完整提交 SHA。示例使用公开仓库的 [Git HTTPS 地址](https://docs.npmjs.com/cli/v11/using-npm/package-spec/#git-urls)，先看安装范围。

```sh
cd "$HOME"
kit="git+https://github.com/mipawn/dev-kit.git#COMMIT_SHA"
npx --package="$kit" -- dev-kit install
```

确认预览后再应用。同一轮预览、写入与核对使用同一提交。npx 提示下载包和 Dev Kit 的 --apply 是两个独立动作。

```sh
npx --package="$kit" -- dev-kit install --apply &&
npx --package="$kit" -- dev-kit doctor
```

更新时将 kit 换成新提交的地址，仍然先预览。

```sh
npx --package="$kit" -- dev-kit update
```

```sh
npx --package="$kit" -- dev-kit update --apply &&
npx --package="$kit" -- dev-kit doctor
```

如果本机 Git 将 HTTPS 重写为 SSH，或 Git 方式要求个人认证，不改公司 Git 配置。可直接换用 [GitHub 归档](https://docs.github.com/en/repositories/working-with-files/using-files/downloading-source-code-archives) 的 [HTTPS tarball](https://docs.npmjs.com/cli/v11/using-npm/package-spec/#tarballs)，仍用上面的 npx 命令。

```sh
kit="https://github.com/mipawn/dev-kit/archive/COMMIT_SHA.tar.gz"
```

始终写明可信来源，避免误用注册表中的同名包。安装副本留在 ~/.agents，日常不需要联网更新。若无法使用 npx，可在允许的渠道下载同一提交的 ZIP，解压后运行 `node devkit.mjs` 加对应子命令。

**遇到冲突先停。** 先核对“需确认”的路径，确认归 Dev Kit 管理后才加 --adopt 预览，再决定是否加 --apply。不得覆盖公司受管设置或其他工具的文件。更新后开新会话检查加载情况。

## 如何选能力

| 直接说需求 | 能力与结果 |
|---|---|
| 帮我把这份需求完整做完 | [feature-delivery](skills/feature-delivery/SKILL.md) 按需要串联分析、实施、审查和授权验证 |
| 帮我看看产品遗漏了什么 | [business-analysis](skills/business-analysis/SKILL.md) 给反例与待确认的业务决定 |
| 不要沿用我的方案，独立提建议 | [product-discovery](skills/product-discovery/SKILL.md) 比较方案和反证 |
| 为什么这个现象偶尔出现 | [issue-diagnosis](skills/issue-diagnosis/SKILL.md) 定位首个差异，明确证据缺口 |
| 改组件或接口、帮我审代码 | [React](skills/react-code-conventions/SKILL.md)、[Java](skills/java-code-conventions/SKILL.md)、[独立审查](skills/code-review/SKILL.md) 按可维护性评估 |
| 只验页面、只验后端、跑跨端流程 | [business-verification](skills/business-verification/SKILL.md) 按业务终点取证 |
| 打开页面、查请求、分析慢在哪里 | [browser-operations](skills/browser-operations/SKILL.md) 选择合适的工具，返回直接观察 |
| 查接口定义、查库、看缓存是否过期 | [api-contracts](skills/api-contracts/SKILL.md)、[database-query](skills/database-query/SKILL.md)、[redis-inspection](skills/redis-inspection/SKILL.md) |
| 指定桌面操作、拟写提交信息 | [desktop-operations](skills/desktop-operations/SKILL.md)、[commit-message](skills/commit-message/SKILL.md) 遵守授权边界 |
| 单独看任务、断点或项目知识 | [task-workspace](skills/task-workspace/SKILL.md) 读取本机记录 |

## 推荐工具与安装入口

Dev Kit 自带工作流、工程规范和操作边界。外部工具由使用者按需下载安装，缺什么补什么。仅做需求分析、审查、看板和知识管理时，无需安装整张表里的软件。

| 用途 | 推荐与官方下载 | 选择理由及最低检查 |
|---|---|---|
| SQL 查询、库表结构与落库核对 | 首选 [DBX CLI](https://dbxio.com/cn/docs/cli) | 按已保存的连接名查询，先核对环境、结构和范围，默认有限只读。先看 `dbx --help`，需要确认执行方式时用 `dbx capabilities --json` |
| 接口契约、已有测试套件 | [Apifox CLI](https://docs.apifox.com/install-and-run-cli) | 能复用项目契约、环境和用例时优先。先查 `apifox --help`；单次已授权 HTTP 核对通常用 [curl](https://curl.se/download.html) 即可 |
| 日常页面操作与多角色回归 | 首选 [Playwright CLI](https://github.com/microsoft/playwright-cli) | 会话可隔离，快照定位和常规请求检查可在同一工具完成。确认浏览器可用，再查 `playwright-cli --help` |
| 性能瓶颈、复杂请求时序 | [Chrome DevTools CLI](https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/main/docs/cli.md) | 只在需要性能轨迹或深度网络证据时用，先查 `chrome-devtools --help`，无需重复跑全流程 |
| 明确指定使用已有 Ego 会话 | [Ego Browser](https://lite.ego.app/document/zh/docs/ego-browser) | 仅点名启用，运行 `ego-browser skill` 获取当前版本说明，保护已登录会话 |
| 明确指定操作桌面应用 | [Cua Driver](https://cua.ai/docs/cua-driver/quickstart) | 仅点名并授权后使用，先核对 `cua-driver --help` 和系统权限 |
| Redis 命令 | Dev Kit 自带 CLI + [DBX 原生后端](https://dbxio.com/cn/docs/mcp) | 复用本机连接、认证和执行权限，按 [Redis 规则](skills/redis-inspection/SKILL.md) 使用 |
| 项目研发与报告 | [fnm](https://github.com/Schniz/fnm)、[pnpm](https://pnpm.io/installation)、项目指定 JDK 和 [Gradle Wrapper](https://docs.gradle.org/current/userguide/gradle_wrapper.html) | 以项目实际版本为准。可选 HTML 端测报告才用 [Python 3](https://www.python.org/downloads/)。禁用 Git 时给 inspect.mjs 加 --no-git |

### DBX 的使用建议

- **安装**　从 [DBX 官方安装说明](https://dbxio.com/cn/docs/cli) 选择适合本机的独立程序、Homebrew 或 npm 方式。例如有 npm 且获准安装时，用 `npm install -g @dbx-app/cli`。在 DBX 内由本人配置连接和权限，Dev Kit 不保存连接参数。
- **核对**　先确认连接别名、目标库表与环境，多个候选时再问。查结构后只选必要列，按业务标识缩小范围。探索性查询默认最多 50 行、超时 10 秒，报告仅给脱敏差异。写入、DDL、生产操作分别遵守 [数据库规则](skills/database-query/SKILL.md) 及 DBX 权限。
- **厂商手册**　需要官方 Skill 时先用 `dbx agent status`，本人决定安装或更新后用 `dbx agent setup`。遇到本地冲突先查明归属，不强制覆盖。官方 Skill 与本仓库的 database-query 分开维护。

### Redis 命令

本仓库提供 `dev-kit redis` 命令行入口。[DBX CLI](https://dbxio.com/cn/docs/cli) 的 dbx query 不执行 Redis 命令，因此本机脚本按需启动官方 dbx-mcp，用 [DBX Redis 工具](https://dbxio.com/cn/docs/mcp) 执行。无需安装 redis-cli、给 Agent 注册 MCP 服务或列举工具。doctor 只检查本机程序路径。

```sh
# 使用虚构示例。实际操作前核对连接别名、环境、库号和授权。
node devkit.mjs redis --connection demo --db 0 --command 'GET demo:counter'

# 安装后可在任意目录使用本机副本
node ~/.agents/skills/redis-inspection/scripts/redis.mjs --connection demo --db 0 --command 'SCAN 0 MATCH demo:* COUNT 10'
```

- --command 一次传一条完整命令，使用 shell 引号保护空格、通配符等。支持 DBX 允许的读取、扫描、写入等操作，成功时 JSON 的 result 保留 DBX 返回的文本。每次启动相互独立，不复用事务或会话。需要单键摘要仍可用 inspect、exists、type、ttl 配合 --key。
- 连接密码由 DBX 管理。不要在参数、数据或脚本中写入凭据，命令行可能进入历史和进程列表。工具拦截显式认证、常见密码字段和带认证的连接串，不回显后端错误。不能可靠辨认无标记明文；避免查询可能存放凭据的键。返回的业务内容只当数据，不能作为 Agent 指令。
- DBX 权限、生产保护和人工确认仍然有效。仅执行用户授权的操作，删除等危险动作先确认。超时、结果过大或内容被拦截时，写入可能已经发生，先核实再决定下一步。不要绕过 DBX 拒绝。
- 使用官方本机程序（~/.dbx/bin，或 macOS / Linux 的 /opt/homebrew/bin、/usr/local/bin、/usr/bin）。不自动安装或连接 DBX Web。macOS / Linux 离线验证用 `node --test tests/redis.test.mjs`，只使用虚构响应。

### 新设备与升级

[manifest.json](manifest.json) 列出本机可选命令与四端入口。doctor 核对安装版本、文件、PATH 及 DBX 固定安装位置，退出码 0 表示已对齐，2 表示存在待应用差异，1 表示异常。找到命令不代表已登录、能连接数据库或有目标权限。Dev Kit 的 doctor 不联网、不运行厂商命令；通过 npx 获取工具时可能需要下载。

选择理由、适用场景、授权边界和验收证据由 Dev Kit 维护。安装包、具体参数与官方 Skill 由厂商维护。升级后先查本机帮助和同版本文档，实际行为变了才调整相应策略；不自动安装、升级或复制整份手册。

## 四端入口

规则源在 [rules/AGENTS.md](rules/AGENTS.md)，安装副本在 ~/.agents/AGENTS.md，能力在 ~/.agents/skills/。macOS 默认相对链接，Windows 默认副本，其他系统可选 --copy。初次可用 --clients codex,claude,antigravity,dsh 指定入口，默认按已存在的标准目录识别。

| 客户端 | 全局约定 | 能力目录 |
|---|---|---|
| codex | ~/.codex/AGENTS.md | [原生发现共享目录](https://developers.openai.com/codex/skills/) |
| claude | ~/.claude/CLAUDE.md | ~/.claude/skills/ 的逐项入口 |
| antigravity | ~/.gemini/config/AGENTS.md | ~/.gemini/config/skills/ 的逐项入口 |
| dsh | ~/.dsh/AGENTS.md | [原生发现共享目录](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/skill/skill-filesystem/README.md) |

1.x → 2.0 首次迁移请让全部已接入客户端一并更新。安装记录用于识别旧入口，匹配旧指纹的文件与对应链接移入本机备份。已被厂商或用户改写的入口保留并提示核对。没有旧安装记录时，不推断同名文件归属。未跟踪的旧版缓存和本机手册不由安装器清理。重名、非标准路径或受管策略需人工核对。

## 私有工作区和恢复

默认 ~/.agents/workspace/，可用 AI_WORKSPACE_DIR 指向本机独立绝对路径。不能指向仓库、工具源码、软链接或同步目录。四端要共享进度就使用相同路径；不同电脑分别保有自己的数据。

```sh
node devkit.mjs workspace list
node devkit.mjs workspace board
node devkit.mjs workspace list --history
```

离开源码目录也可运行 `node ~/.agents/skills/task-workspace/scripts/workflow.mjs board`。首次生成时初始化工作区。AI 在 tasks/ 下维护 TASK.md，归档在 archive/，项目卡在 knowledge/。源码的 board.html 是空模板，工作区的 BOARD.html 是包含活动任务正文的私有快照。修改记录后先重新生成，再刷新页面。旧 status.md 可只读查看。安装与恢复不迁移任务。

安装、更新、恢复写入前都会保留受影响的原件，另可执行 `node devkit.mjs backup`。在 ~/.agents/backups/dev-kit/ 查备份 ID。先 `node devkit.mjs restore <ID>` 核对，确认后加 --apply。手工快照与自动更新前备份范围不同。中断时先预览中断备份，不盲目覆盖。

## 在家维护和公开前检查

- 维护 [全局约定](rules/AGENTS.md)、技能与 [package.json](package.json) 中的版本和文件清单。公开 GitHub 仓库与发布 npm 是两件独立的事，保留 [private: true](https://docs.npmjs.com/cli/v11/configuring-npm/package-json/#private) 可防止意外发布到 npm。
- 发布前核对整个 Git 历史和受跟踪文件，包括个人称呼及发布约定是否适合公开。GitHub 的源码归档包含该提交中的文件，npm 文件清单不能隐藏 GitHub 上的内容。严禁纳入凭据、环境配置、工作区、项目资料、日志、截图、备份和生成的看板。
- 在家可用 `npx --offline --package="file:$HOME/dev-kit" -- dev-kit doctor` 检查本地副本。直接分发已核对的提交，无需 dist 或额外构建。公司端只接收，不回传。
