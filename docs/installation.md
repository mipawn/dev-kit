# 新电脑安装指南

[返回快速开始](../README.md#快速开始) · [浏览器](#浏览器) · [数据与接口](#数据与接口) · [开发环境](#开发环境) · [其他工具](#其他工具) · [常见问题](#常见问题)

只用 Dev Kit 离线包时，准备 **Node.js 20 或更高版本** 即可。在业务项目外解压，进入 `source` 目录。下文的 `node devkit.mjs` 命令都从这个目录执行。无需先装 npm 依赖，也无需登录 GitHub。第三方工具、浏览器和账号不在包内，下载安装或更新它们通常需要联网。公司设备请使用获准的软件来源。

## 先选要用的能力

| 目标 | 需要安装 | 还要单独装官方 Skill 吗 |
|---|---|---|
| 需求分析、审查、管理本地任务 | [Node.js](#nodejs-和-fnm) 和至少一个本地客户端 | 13 个自有 Skill 随包提供 |
| 网页操作、截图、业务端测 | [Playwright CLI](#playwright-cli) 和可用浏览器 | 手册随 Bun 全局包提供 |
| 性能、深度网络分析 | [Chrome DevTools CLI](#chrome-devtools-cli) 和 Chrome | 手册随 Bun 全局包提供 |
| 点名使用 Ego | [ego(lite)](#ego-browser) | 随应用提供，完成首次设置 |
| SQL、库表结构 | [DBX CLI](#dbx-cli) | 是，执行 `dbx agent setup` |
| Redis | [DBX 原生服务](#redis-与-dbx-mcp) | 使用自有 redis-inspection |
| 维护接口文档与套件 | [Apifox CLI](#apifox-cli) | 是，在官方交互安装器选择 apifox-cli |
| 前端与 Java 开发 | [fnm、pnpm](#开发环境)、[项目 JDK](#java-和-gradle) | 用自有 React 和 Java 规范 |

### 首次接入和每次更新后的检查

1. 启动一次要用的客户端。在终端运行 `node --version`。命令不存在或版本过低时，先看 [Node.js 和 fnm](#nodejs-和-fnm)。
2. 运行 `node devkit.mjs doctor --verbose`。退出码 2 表示有计划变更，查看“需要手动处理”。只补当前任务会用到的工具。
3. 运行 `node devkit.mjs install --verbose` 检查目标路径。确认后运行 `node devkit.mjs install --apply`，再执行 `node devkit.mjs doctor`。已经接入多个客户端的旧版首次迁移时请不要限定 `--clients`。
4. 新建本地会话，检查 `feature-delivery` 和刚安装的官方 Skill。Claude Code、Antigravity CLI 可输入 `/skills`。其他客户端查看[六端目录表](../README.md#六个客户端如何共享文件)。

**区分三件事。** 能显示 CLI 版本说明终端找到了命令。共享目录有 `SKILL.md` 说明本机已有手册。只有客户端能列出并读取该 Skill，才说明当前会话已接入。登录、业务权限、外部服务连通性另行确认。

### 软链和复制模式

共享位置为 `~/.agents/skills/<名称>/SKILL.md`。macOS 终端用 `$HOME`，Windows PowerShell 用 `$HOME` 指向当前用户目录。Dev Kit 只链接自身和已支持的官方 Skill，保留其他同名入口。

| 客户端 | 默认链接模式 | Windows 默认或指定 --copy |
|---|---|---|
| Codex Desktop、DSH Desktop | 从共享目录读取 | 先确认共享目录可读 |
| Antigravity CLI、Desktop | 共用 `~/.gemini/config/skills` 的兼容入口 | 可直接发现共享目录。检查是否被优先级更高的旧副本覆盖 |
| Claude Code、Claude Desktop 本地 Code | 共用 `~/.claude/skills`，Dev Kit 按项补链 | 自有 Skill 自动复制。官方手册按下文安装到 Claude 目录，两个本地入口只需一份 |

复制模式下，Dev Kit 不复制第三方脚本。确需手动接入时，优先使用厂商的目标目录选项。若只有随包目录，用文件管理器把**完整 Skill 文件夹**复制到缺失的目标目录，保留 references 和 scripts。先确认目标位置没有同名目录或失效链接，不要合并覆盖。工具升级后按原方式刷新，独立副本可能仍提示“请核对”。

## 浏览器

### Playwright CLI

常规浏览器任务优先使用。[官方安装说明](https://github.com/microsoft/playwright-cli#installation) · [Skill 安装](https://github.com/microsoft/playwright-cli#installing-skills)

**macOS 和 Windows** 统一使用 Bun 全局安装，包目录为 `~/.bun/install/global/node_modules/@playwright/cli`。已有 CLI 时从版本检查开始。

```sh
bun add -g @playwright/cli@latest
playwright-cli --version
playwright-cli install --help
```

**接入。** 链接模式下 Dev Kit 直接软链 `~/.bun/install/global/node_modules/@playwright/cli/skills/playwright-cli` 到 `~/.agents/skills/playwright-cli`。复制模式下可运行 `playwright-cli install --skills=agents --global`（Claude 独立入口可用 `--skills=claude --global`），或由 `node devkit.mjs upgrade --apply` 刷新副本。缺少浏览器时先看 `playwright-cli install-browser --help`，按实际版本和授权选择浏览器。接入已登录的 Chrome 可能另需扩展，安装 Skill 不会建立浏览器会话。

**更新与验证。** 推荐用 `node devkit.mjs upgrade` 预览、`node devkit.mjs upgrade --apply` 升级，或手动执行 `bun add -g @playwright/cli@latest`。重跑 Dev Kit `doctor`，核对入口与随包手册是否一致。

### Chrome DevTools CLI

只在性能、请求时序或深度网络诊断时使用。[官方 CLI 和手册说明](https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/main/docs/cli.md)

**macOS 和 Windows** 先安装或确认可用的 [Chrome](https://www.google.com/chrome/)。下面统一使用 Bun 全局安装，先核对工具自身的 Node 版本要求。

```sh
bun add -g chrome-devtools-mcp@latest
chrome-devtools --help
```

**接入。** Dev Kit 直接从 `~/.bun/install/global/node_modules/chrome-devtools-mcp/skills/chrome-devtools-cli` 定位随包手册。链接模式下自动补链；复制模式下将 `chrome-devtools-cli` 文件夹按上文接入共享目录和需要独立入口的客户端（`node devkit.mjs upgrade --apply` 会自动刷新副本）。

**更新与验证。** 推荐用 `node devkit.mjs upgrade` 预览、`node devkit.mjs upgrade --apply` 升级，或手动执行 `bun add -g chrome-devtools-mcp@latest`。升级后重启 daemon（`chrome-devtools stop && chrome-devtools start`），再重跑 `doctor` 验证。诊断前按需运行 `chrome-devtools status` 查看运行状态。

### Ego Browser

仅明确点名时使用。它驱动 ego(lite) 自身的浏览器会话。[macOS 指南](https://lite.ego.app/document/zh/docs/ego-browser) · [Windows 指南](https://lite.ego.app/document/zh/docs/windows/ego-browser)

- **macOS** 从 [ego(lite)](https://lite.ego.app/) 获取适合芯片架构的应用，安装后启动并完成初始设置。重开终端，用 `command -v ego-browser` 查看路径。
- **Windows** 使用官网 Windows 安装器，完成初始设置后重开 PowerShell，用 `Get-Command ego-browser -All` 查看路径。
- **接入** 在应用首次设置时确认目标 Agent。macOS 上 Dev Kit 会尝试从 `~/.local/share/ego/ego-skills` 补共享链接。Windows 或入口缺失时，先按官方指引为目标客户端启用 Skill。没有共享目录时也可能已有厂商直连的客户端入口。
- **更新与验证** 使用应用内更新或官方新版安装器，重新打开终端和 AI 客户端。点名使用时查看 `ego-browser skill`，完整输出以 `[ego-browser:skill] end of guide` 结束。随后运行 Dev Kit 检查。不要把链接固定到含具体版本号的应用内部目录。

## 数据与接口

### DBX CLI

用于已授权的 SQL、结构和落库核对。[DBX 官方安装与 Agent 接入](https://dbxio.com/cn/docs/cli)

**macOS 和 Windows** 统一推荐 Bun 全局安装，也可从官方文档选择对应系统的原生发行包，二选一。仅使用原生包时将解压后的程序目录加入用户 PATH。

```sh
bun add -g @dbx-app/cli@latest
dbx --version
dbx agent status
dbx agent setup
dbx agent status
```

**接入。** `setup` 将内置手册安装到 `~/.agents/skills/dbx`。仅当 Claude 需要独立副本时，先确认目标没有自定义改动，再执行 `dbx agent setup --skills-dir "$HOME/.claude/skills"`。有冲突先核对归属，不加 `--force`。由本人在 DBX 设置连接与权限，不把账号或连接参数写入 Dev Kit。

**更新与验证。** 推荐用 `node devkit.mjs upgrade --apply` 一并升级并补跑 `dbx agent setup`，或手动执行 `bun add -g @dbx-app/cli@latest && dbx agent setup`。原生包按原渠道更新。再运行 `doctor` 核对入口与厂商清单一致。

### Redis 与 DBX MCP

Redis 使用随包的 `redis-inspection`。需要另装原生 `dbx-mcp`，安装 DBX CLI 不会自动满足该依赖。[DBX 原生服务与官方安装器](https://dbxio.com/cn/docs/mcp)

- **macOS** 使用 DBX 桌面端的原生服务安装入口，或通过 Homebrew 安装 `brew install t8y2/tap/dbx-mcp`。升级可用 `brew upgrade t8y2/tap/dbx-mcp`。
- **Windows** 在 DBX 桌面端安装原生服务，或按官方 Windows 指南获取并校验安装器，确认 `$HOME/.dbx/bin/dbx-mcp.exe` 存在。通过原安装渠道升级。
- **验证** 执行 `node devkit.mjs doctor --verbose`。Dev Kit 只在 `~/.dbx/bin` 和 macOS/Linux 的 `/opt/homebrew/bin`、`/usr/local/bin`、`/usr/bin` 查找。无需启动常驻服务或给客户端另外配置 MCP。

查看 `node devkit.mjs redis --help` 确认参数。只在明确授权后指定连接、库号和一条命令。不要把凭据放入命令行。写请求超时先确认实际状态。

### Apifox CLI

用于核对接口契约和已有套件。[官方 CLI 安装指引](https://apifox.com/apifox-cli-installation-guide.md) · [AI Agent 使用说明](https://docs.apifox.com/9212297m0)

**macOS 和 Windows** 在业务仓库外执行。已有 CLI 时先检查版本，无需重复安装。

```sh
bun add -g apifox-cli@latest
apifox --version
apifox --help
npx skills add https://apifox.com
```

**接入。** 最后一条命令进入交互安装器。确认来源后选择 `apifox-cli`、用户级全局范围和目标客户端，检查 `~/.agents/skills/apifox-cli/SKILL.md`。复制模式下按需为 Claude Code 选择单独入口。由本人在官方工具完成登录，不将凭据粘贴到对话、命令行或文档。

**更新与验证。** 推荐用 `node devkit.mjs upgrade` 预览远端 `index.json` 的 sha256 与 CLI 版本，`node devkit.mjs upgrade --apply` 升级并自动校验拉取 `SKILL.md`。也可手动重跑 `bun add -g apifox-cli@latest` 或通过原交互渠道刷新 Skill。运行 `doctor --verbose` 并在客户端核对。

## 开发环境

### Node.js 和 fnm

**用途。** Node.js 运行 Dev Kit。fnm 用于切换不同项目的 Node 版本，已有合适的 Node.js 时可跳过 fnm。可以直接从 [Node.js 下载页](https://nodejs.org/en/download)安装当前 LTS，或者使用 [fnm 官方安装与 Shell 配置](https://github.com/Schniz/fnm#installation)。原生安装器和版本管理器任选一种，减少 PATH 冲突。

**macOS** 已有 [Homebrew](https://brew.sh/) 的电脑，可在 zsh 中执行以下命令。无 Homebrew 时可用官方 Node.js 安装器。

```sh
brew install fnm
eval "$(fnm env --use-on-cd --shell zsh)"
fnm install --lts
fnm list
```

**Windows** 在 PowerShell 中执行 `winget install Schniz.fnm`。安装完成后重开 PowerShell，执行以下命令。

```powershell
fnm env --use-on-cd --shell powershell | Out-String | Invoke-Expression
fnm install --lts
fnm list
```

**启用与更新。** 在 `fnm list` 中选择已安装的版本。例如列出 24.x 时，可用 `fnm use 24` 切换，想设为默认时再用 `fnm default 24`。需要持久化时，将对应平台的 `fnm env` 初始化行放入用户的 `~/.zshrc` 或 PowerShell 的 `$PROFILE`，原有配置只保留一份。macOS 用 `brew upgrade fnm`，Windows 用 `winget upgrade Schniz.fnm`。更新 fnm 后独立选择 Node 版本，项目优先遵循已有版本约束。

**验证。** 重新打开终端，运行 `node --version`、`npm --version`。在线方式还要有 `npx --version`。使用 fnm 时再核对 `fnm current`。切换 Node 版本可能改变全局命令位置，重新运行 `node devkit.mjs doctor --verbose`。

### pnpm

前端项目声明使用 pnpm 时再装。macOS 和 Windows 均可参考 [pnpm 官方安装文档](https://pnpm.io/installation)。已有项目先看 `package.json` 的 `packageManager` 和锁文件，按项目版本安装。新环境无版本限制时可使用以下命令。

```sh
npm install -g pnpm@latest
pnpm --version
pnpm root -g
```

更新时沿用原渠道，npm 安装可重跑第一条。全局安装提示找不到 bin 目录时，查看 `pnpm setup --help`，确认允许修改用户 Shell 环境后再用 `pnpm setup` 并重开终端。使用 Corepack 的项目按其自身约定管理版本。pnpm 和 fnm 都不需要另装 Skill。

### Java 和 Gradle

只在 Java 项目中需要。先看仓库的工具链、JDK 版本和 Gradle Wrapper。macOS 选择与处理器架构相符的 JDK 安装包，Windows 选择对应的 MSI。可从 [Eclipse Temurin](https://adoptium.net/installation/) 或公司指定渠道获取。确认 `JAVA_HOME` 与 PATH 指向同一套 JDK。

- macOS 用 `/usr/libexec/java_home -V` 查看候选，用 `command -v javac` 核对编译器。
- Windows 用 `Get-Command java,javac -All` 查看命令，再用 `$env:JAVA_HOME` 核对路径。
- 两端均检查 `java -version` 与 `javac -version`。更新采用项目兼容的 JDK 补丁版本。使用仓库的 `./gradlew` 或 `.\gradlew.bat`，无需全局安装 Gradle。工程规范由 Dev Kit 提供。

## 其他工具

下表列出首次安装和常用检查。已有工具正常时直接跳过安装。Homebrew 安装的工具用 `brew upgrade 包名`，WinGet 安装的工具用 `winget upgrade 包名`，其他来源按原渠道更新。无需配置独立 Skill。

| 工具 | macOS | Windows PowerShell | 验证 |
|---|---|---|---|
| [Git](https://git-scm.com/install/) · 在线安装和仓库操作 | `brew install git` 或官方安装方式 | `winget install --id Git.Git -e --source winget` | `git --version` |
| [ripgrep](https://github.com/BurntSushi/ripgrep#installation) · 源码搜索 | `brew install ripgrep` | `winget install BurntSushi.ripgrep.MSVC` | `rg --version` |
| [Python](https://www.python.org/downloads/) · 仅生成 HTML 验收报告 | 官方 macOS 安装包或 `brew install python` | 官方 Python 安装管理器，安装 Python 3 | `python3 --version`，Windows 也可用 `py -3 --version` |
| [curl](https://curl.se/download.html) · 已授权的 HTTP 核对 | 先查系统命令，缺失时按官方页安装 | 先查 `Get-Command curl.exe`，缺失时用官方 Windows 包 | macOS 用 `curl --version`，Windows 用 `curl.exe --version` |

`doctor` 按命令名检查。如果 Windows 只有 `py`，可能提示未定位 `python3`。先验证 `py -3`，生成报告时按本机实际命令调用。

## 常见问题

**第一次打开只有 Node.js，先安装哪些工具？**

先执行 `node devkit.mjs install` 预览，确认后加 `--apply`。只做开发规范和需求分析时无需补全工具清单。日常端测先补 Playwright，查库再补 DBX。

**为什么命令可用，手册却显示缺失？**

CLI 与手册由不同步骤安装。先用 `doctor --verbose` 核对命令位置和共享目录，再看对应工具小节。若 CLI 已在其他终端工作，先重启客户端检查 PATH，避免重复全局安装。

**为什么 Claude Code 可以用，Claude Desktop 看不到？**

两者仅在本地 Code 会话共用 `~/.claude/skills`。检查 Desktop 当前选择的主机、会话类型和组织策略。Cowork、普通聊天、云端与 SSH 主机另行配置。

**为什么两个 Antigravity 客户端加载了不同版本？**

CLI 还会读取 `~/.gemini/antigravity-cli/skills` 和 `~/.gemini/skills`。遇到同名覆盖提示先核实实际加载路径，再决定如何处理旧副本。不要整目录替换。

**如何批量检查和升级官方 CLI 与 Skill？**

运行 `node devkit.mjs upgrade` 联网预览（比对 4 个 npm 包最新版本、Apifox 远端 `index.json` 的 sha256 与 Dev Kit 自身版本）。确认后运行 `node devkit.mjs upgrade --apply`：用一条 `bun add -g` 升级过期包，刷新非软链的过期 `dbx` / `apifox-cli` 手册（`--copy` 模式同时刷新随包副本），提示重启 `chrome-devtools` daemon，并自动重跑 `doctor` 验证六端入口。`ego-browser` 会单独提示 `ego-browser upgrade`，默认不自动重启应用。

**出现“版本未核实”，需要重装吗？**

不需要。`doctor` 为纯本地只读检查，不联网查询最新版本。需要比对远端最新版本时请使用 `node devkit.mjs upgrade`。

**看到“需确认”或“拟接管”怎么办？**

安装冲突用 `node devkit.mjs install --verbose` 核对。恢复冲突用 `node devkit.mjs restore 备份ID` 逐项核对。保留原来的命令、备份 ID 和范围参数。只有确认需要接管本次所有冲突且原件已核对，才追加 `--adopt` 预览，先不要加 `--apply`。不要覆盖公司受管配置。`--adopt` 不负责强制修复厂商文件。

**更新后怎么恢复？**

从安装输出找到本机备份 ID。先执行 `node devkit.mjs restore 备份ID`，逐项核对后追加 `--apply`。将“备份ID”换成真实目录名。恢复 Dev Kit 入口不会回退第三方工具本身。详见[私有工作区和恢复](../README.md#私有工作区和恢复)。
