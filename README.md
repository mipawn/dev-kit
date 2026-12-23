# Dev Kit

在多台电脑上复用开发规则和 13 个通用 Skill。支持 Antigravity CLI、Antigravity Desktop、Codex Desktop、DSH Desktop、Claude Code 和 Claude Desktop 的本地 Code 会话。任务、项目知识和验证记录各自留在本机。

## 快速开始

准备 Node.js 20+、Git 和 npx。先启动一次要用的客户端，在业务仓库外打开终端。日常使用无需手动创建软链。离线包只需 Node.js 20+，请按下文离线步骤操作。

### 1. 安装或更新

```sh
npx -y github:mipawn/dev-kit install --apply
```

在线命令默认取 [GitHub 主分支](https://github.com/mipawn/dev-kit)，识别已有配置目录，安装自有规则和 Skill，补齐可识别的官方 Skill 入口。只写入发生变化的受管项，写前自动备份。去掉 `--apply` 可先预览。看到“需确认”时先停下核对，尤其是公司受管配置。

**离线使用**　解压源码包，在包含 `devkit.mjs` 的目录执行下列命令。完成后直接看第 2 步的结果说明，无需联网或运行 npm install。

```sh
node devkit.mjs install --apply
node devkit.mjs doctor
```

### 2. 检查结果

在线安装使用下列命令。离线包请始终使用包内的 `node devkit.mjs doctor`，以免检查到其他版本。

```sh
npx -y github:mipawn/dev-kit doctor
```

先看客户端入口，再看官方 Skill 与变更计划。未使用的可选工具可以跳过。安装器只检查本机文件和命令路径，不启动客户端、不登录服务、不替你下载或升级厂商工具。通过 npx 获取 Dev Kit 本身可能需要联网。

### 3. 在客户端确认

新开本地会话，查看 `feature-delivery` 是否可用。Claude Code 和 Antigravity CLI 可以用 `/skills` 查看。Claude Desktop 选 **Code → 本地会话**。也可以直接问“请列出可用的 Skill，说明 feature-delivery 适合哪些任务，不要修改文件”。

[需要手动处理的情况](#什么时候需要手动处理) · [官方工具](#可选工具和官方-skill) · [使用示例](#如何选能力) · [六端路径](#六个客户端如何共享文件) · [备份恢复](#私有工作区和恢复)

## 什么时候需要手动处理

| 提示或现象 | 建议操作 |
|---|---|
| 新增客户端或未发现标准目录 | 先启动客户端并完成初始化，再重跑安装。已确认使用标准路径时，也可用 `--clients` 明确指定 |
| 有 CLI、缺少官方手册 | 按[官方 Skill 指南](#工具自带的-skill)安装手册，再跑 Dev Kit。安装 CLI、安装手册、让客户端发现手册是三个步骤 |
| 变更计划出现“新增”链接 | 核对后执行 `install --apply`，不用手写 `ln -s` |
| 需确认、同名入口、链接失效 | 对照下面的目录表检查实际指向，保留自建或厂商管理的入口。仅在确认属 Dev Kit 且需要接管时加 `--adopt` 预览，不用它强制替换厂商链接 |
| Windows 或 `--copy` | 自有 Skill 用副本，官方 Skill 只检查。Claude 等客户端需要独立入口时，用厂商支持的安装方式接入 |
| 本机已装，桌面会话仍看不到 | 检查实际执行主机、会话类型、同名覆盖和组织策略。Claude Cowork、普通聊天、云端或 SSH 不依赖本机 Code 会话的软链 |

`doctor` 的退出码 0 表示没有受管变更，2 表示还有待处理的变更，1 表示检查异常。可选工具提示需另看。检查通过只说明文件状态，不能证明客户端已加载或服务授权可用。

## 可选工具和官方 Skill

Dev Kit 自带工作流、工程规范和操作边界。外部工具由使用者按需下载安装，缺什么补什么。仅做需求分析、审查、看板和知识管理时，无需安装整张表里的软件。

| 用途 | 推荐与官方下载 | 选择理由及最低检查 |
|---|---|---|
| SQL 查询、库表结构与落库核对 | 首选 [DBX CLI](https://dbxio.com/cn/docs/cli) | 按已保存的连接名查询，先核对环境、结构和范围，默认有限只读。先看 `dbx --help`，需要确认执行方式时用 `dbx capabilities --json` |
| 接口契约、已有测试套件 | [Apifox CLI](https://docs.apifox.com/install-and-run-cli) | 能复用项目契约、环境和用例时优先。先查 `apifox --help`；单次已授权 HTTP 核对通常用 [curl](https://curl.se/download.html) 即可 |
| 日常页面操作与多角色回归 | 首选 [Playwright CLI](https://github.com/microsoft/playwright-cli) | 会话可隔离，快照定位和常规请求检查可在同一工具完成。确认浏览器可用，再查 `playwright-cli --help` |
| 性能瓶颈、复杂请求时序 | [Chrome DevTools CLI](https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/main/docs/cli.md) | 只在需要性能轨迹或深度网络证据时用，先查 `chrome-devtools --help`，无需重复跑全流程 |
| 明确指定使用已有 Ego 会话 | [Ego Browser](https://lite.ego.app/document/zh/docs/ego-browser) | 仅点名启用，运行 `ego-browser skill` 获取当前版本说明，保护已登录会话 |
| Redis 命令 | Dev Kit 自带 CLI + [DBX 原生后端](https://dbxio.com/cn/docs/mcp) | 复用本机连接、认证和执行权限，按 [Redis 规则](skills/redis-inspection/SKILL.md) 使用 |
| 项目研发与报告 | [fnm](https://github.com/Schniz/fnm)、[pnpm](https://pnpm.io/installation)、项目指定 JDK 和 [Gradle Wrapper](https://docs.gradle.org/current/userguide/gradle_wrapper.html) | 以项目实际版本为准。可选 HTML 端测报告才用 [Python 3](https://www.python.org/downloads/)。禁用 Git 时给 inspect.mjs 加 --no-git |

### 工具自带的 Skill

Dev Kit 管理工具选择、授权和验收标准，厂商管理工具及手册。新电脑可先安装所需工具，再运行 Dev Kit。以后更换工具版本、安装目录或客户端时，先用 `doctor` 检查，核对预览后用 `install --apply` 补齐链接。缺少可选工具不会阻塞其他能力，也不会触发下载或升级。

| 工具 | Dev Kit 会做什么 | 什么时候需要手动处理 |
|---|---|---|
| Playwright CLI | 在可识别的 npm / pnpm 全局安装中对照随包 `SKILL.md` 和共享入口 | 缺失或不一致时，确认没有自定义改动，用 `playwright-cli install --help` 核对参数，再用 `playwright-cli install --skills=agents --global` 刷新 |
| Chrome DevTools CLI | 在全局安装中定位随包手册，必要时补共享软链 | 多个候选或自定义安装路径需要人工核对 |
| Ego | 可用时链接到官方稳定目录，随其切换版本 | 原有入口失效时用厂商安装器修复。依然只在点名时使用 |
| DBX | 对照厂商清单中入口文件的指纹 | 缺失或不匹配时按下节核对 |
| Apifox | 识别共享目录中同名手册，版本显示未核实 | 通过原渠道维护手册 |

- 共享入口在 `~/.agents/skills`。Claude 的两个本地入口共用一套逐项链接。Antigravity 的两个入口也共用一套兼容链接。Codex 和 DSH 使用共享目录。Windows 默认或显式 `--copy` 仅复制自有技能，官方手册仅检查，由厂商提供客户端入口。
- 只更新 Dev Kit 创建且目标未被改动的官方链接。其他同名目录或软链原样保留，异常时提示核对。链接记录单独存入本机安装记录，备份只涉及受管入口。工具升级不会自动执行 Dev Kit。
- 检测基于本地路径、手册名称和可用的入口文件摘要。匹配仅指 `SKILL.md` 内容一致，不证明全部附件、工具运行状态或线上版本。无法确定版本时看本机帮助。浏览器扩展和已登录会话另行授权。

### Playwright 示例

已安装 CLI 的电脑从第二步开始。只在需要浏览器操作且允许安装该工具时执行。没有 pnpm 时，可按 [Playwright 官方说明](https://github.com/microsoft/playwright-cli#installation)使用 npm 安装。

```sh
pnpm add -g @playwright/cli
playwright-cli install --help
playwright-cli install --skills=agents --global
```

确认官方手册出现在共享目录后，重新执行快速开始中的安装命令，再用 `doctor` 检查。Claude Code 和 Claude Desktop 的本地 Code 会话共用 `~/.claude/skills/playwright-cli`，不用再装第二份。若已存在不同版本或自定义入口，先查明归属再操作。

### DBX 的使用建议

- **安装**　从 [DBX 官方安装说明](https://dbxio.com/cn/docs/cli) 选择适合本机的独立程序、Homebrew 或 npm 方式。例如有 npm 且获准安装时，用 `npm install -g @dbx-app/cli`。在 DBX 内由本人配置连接和权限，Dev Kit 不保存连接参数。
- **核对**　按[全局授权规则](rules/AGENTS.md)和 DBX 权限操作。连接有多个候选时再问，列不明先查结构。探索性查询默认最多 50 行、超时 10 秒，只报告脱敏差异。
- **厂商手册**　需要官方 Skill 时先用 `dbx agent status`，本人决定安装或更新后用 `dbx agent setup`。遇到本地冲突先查明归属，不强制覆盖。

### Redis 命令

本仓库提供 `dev-kit redis` 命令行入口。[DBX CLI](https://dbxio.com/cn/docs/cli) 的 dbx query 不执行 Redis 命令，因此本机脚本按需启动官方 dbx-mcp，用 [DBX Redis 工具](https://dbxio.com/cn/docs/mcp) 执行。无需安装 redis-cli、给 Agent 注册 MCP 服务或列举工具。doctor 对 Redis 只检查本机程序路径。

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
| 查接口定义、查库、看缓存是否过期 | [api-contracts](skills/api-contracts/SKILL.md)、[DBX](#dbx-的使用建议)、[redis-inspection](skills/redis-inspection/SKILL.md) |
| 拟写提交信息 | [commit-message](skills/commit-message/SKILL.md) 遵守授权边界 |
| 单独看任务、断点或项目知识 | [task-workspace](skills/task-workspace/SKILL.md) 读取本机记录 |

主 Agent 直接处理简单任务。需要隔离上下文或并行推进时，按独立问题分工，先确定共享契约和修改范围。独立审查由未参与实现的只读审查者完成，主 Agent 核实结论并交付。具体触发条件见[全局协作](rules/AGENTS.md)。

## 六个客户端如何共享文件

[规则源](rules/AGENTS.md)在本机安装为 `~/.agents/AGENTS.md`，Skill 统一放在 `~/.agents/skills/`。macOS 和 Linux 默认使用相对软链，Windows 默认复制自有文件。六个客户端共用四组配置目录，安装时按目录去重。

| 客户端与参数 | 全局规则入口 | Skill 读取方式 |
|---|---|---|
| [Antigravity CLI](https://antigravity.google/docs/customization-discovery/?tab=cli) · `antigravity-cli` | `~/.gemini/config/AGENTS.md` | 共用 `~/.gemini/config/skills/` 逐项兼容链接，也能原生扫描共享目录 |
| [Antigravity Desktop](https://antigravity.google/docs/customization-discovery/) · `antigravity-desktop` | `~/.gemini/config/AGENTS.md` | 与 CLI 共用配置目录，可在项目设置的 Customizations 查看 |
| [Codex Desktop](https://developers.openai.com/codex/skills/) · `codex-desktop` | `~/.codex/AGENTS.md` | 原生读取 `~/.agents/skills/`，不重复建链 |
| [DSH Desktop](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/skill/skill-filesystem/README.md) · `dsh-desktop` | `~/.dsh/AGENTS.md` | 默认本机文件系统提供器读取共享目录，关闭默认根目录的预设需另行核对 |
| [Claude Code](https://code.claude.com/docs/en/skills) · `claude-code` | `~/.claude/CLAUDE.md` | 在 `~/.claude/skills/` 为每项 Skill 建立入口 |
| [Claude Desktop](https://code.claude.com/docs/en/desktop) · `claude-desktop` | `~/.claude/CLAUDE.md` | 本地 Code 会话与 Claude Code 读取同一目录 |

Antigravity 的 `~/.gemini/config/skills/` 比共享目录优先。CLI 还优先读取 `~/.gemini/antigravity-cli/skills/` 和 `~/.gemini/skills/`。DSH 的 `~/.dsh/skills/` 也比共享目录优先。Dev Kit 会提示这些位置中可能遮住共享 Skill 的同名入口，不会把所有 Skill 再写入 CLI 专用目录。

### 只接入指定客户端

在源码包目录中预览两个客户端的配置，确认后追加 `--apply`。

```sh
node devkit.mjs install --clients antigravity-cli,claude-desktop
```

旧参数 `antigravity`、`codex`、`dsh`、`claude` 继续有效。指定任一共用目录的客户端会同时影响使用该目录的另一端，`--clients` 不会隔离共享 Skill 或卸载未选中的客户端。默认按本机标准目录识别，不根据目录推断应用已安装。使用自定义配置根目录时请先核对，尤其是远端主机。

## 换电脑与升级

新电脑重复快速开始。以后新装客户端或更新厂商工具时，重跑 `doctor`，核对后执行 `install --apply`。各台电脑保留自己的路径、授权和安装记录。

首次迁移旧入口时，去掉 `--clients` 让已接入的客户端一起更新。从 2.2 升级会将仍匹配安装记录的 `database-query` 旧入口和关联链接移入本机备份。保留已有自定义改动和官方 DBX。没有安装记录时，不根据同名文件推断归属。

### 固定版本与备用下载方式

需要在多台机器复现同一版本时，将 `COMMIT_SHA` 换成[提交历史](https://github.com/mipawn/dev-kit/commits)中的完整提交 SHA。

```sh
npx -y github:mipawn/dev-kit#COMMIT_SHA install --apply
```

如果本机 Git 强制使用 SSH 或提示登录，可直接通过 HTTPS 获取[该提交的归档](https://docs.github.com/en/repositories/working-with-files/using-files/downloading-source-code-archives)，无需修改公司 Git 配置。

```sh
npx -y https://github.com/mipawn/dev-kit/archive/COMMIT_SHA.tar.gz install --apply
```

只使用公司允许的来源。若无法使用 npx，可下载同一提交的 ZIP，解压后运行 `node devkit.mjs install --apply`。

## 私有工作区和恢复

默认 ~/.agents/workspace/，可用 AI_WORKSPACE_DIR 指向本机独立绝对路径。不能指向仓库、工具源码、软链接或同步目录。同机各端共用此目录即可接续任务；不同电脑分别保有自己的数据。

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
