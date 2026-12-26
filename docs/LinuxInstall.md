<!--
Copyright (c) 2026 linlisWorkTeam
SPDX-License-Identifier: MIT
文件功能：说明 Linux 离线安装包的构建、运行、发布和升级操作。
-->
# Linux 安装与本地发布

[v0.2.0 发行页](https://github.com/linlisWorkTeam/domain-knowledge/releases/tag/v0.2.0) 提供安装包、同名 `.sha256` 校验文件和验收报告。以下安装目标为 OpenCloudOS 9.4 x86_64。浏览器访问服务，安装包包含 Node.js、Git、Bubblewrap、Bash、prlimit、OpenSSH、DSH、应用依赖和 TypeScript 工具；安装及代表模块构建不运行 npm install。真实模型和手动 Git 同步仍需要网络。Windows 和整个桌面项目构建不在本版范围。

设计参见 [应用层](specs/application/Application.md)、[HTTP API](specs/interfaces/HttpApi.md)、[SQLite 与工件](specs/infrastructure/sqlite/Sqlite.md)。发布验收状态以同版 Release 的证据为准；有构建产物不代表真实模型验收已通过。

## 构建安装包

只想运行正式版的用户可以直接跳到[安装与启动](#安装与启动)。下面的构建命令对应 [v0.2.0 源码](https://github.com/linlisWorkTeam/domain-knowledge/tree/v0.2.0)。请在 OpenCloudOS 9.4 x86_64 上使用该标签的干净工作树，按该版本的说明完成 worktree bootstrap，再用 Node 24 执行。旧标签中的维护示例有误，升级和恢复请使用[本页的维护步骤](#停止升级和卸载)。

```sh
node scripts/release/BuildLinuxBundle.mjs 0.2.0 /tmp/knowledge-release
```

构建脚本只接受 `0.2.x` 格式的版本号，且必须与当前工作树的 `package.json` 完全一致。在其他提交上遇到 `Bundle version must match package.json` 时，请核实标签和工作树。不要修改版本号来跳过检查。

构建脚本不下载依赖，并要求工作树无修改。它从 Git 跟踪文件清单提取应用，复制当前已锁定的依赖，串行计算每个文件摘要，以 gzip 低压缩等级限制 ECS 资源占用，并去掉 gzip 时间戳以保持构建可复现。构建还验证 TypeScript 的 Linux x64 原生编译器存在，修复 Git helper 在安装布局中的相对链接，记录全部包内符号链接并拒绝越界。工具清单记录版本、SHA-256、源码提交和 lockfile 摘要。`Manifest.json`、`ThirdParty.json` 和 Node/Git/Bubblewrap 许可证随包提供，依赖自带许可证保留在 node_modules 中。

宿主必须提供 tar、gzip、cp、ldd 和安装工具的许可证路径。构建同时追踪可执行文件与 Linux x64 Node 原生扩展的动态库，安装时实际加载 node-pty 和 SQLite，避免漏掉延迟加载的库。当前实现使用匹配系统的动态库；打包机和验收机必须都为 OpenCloudOS 9.4 x86_64。实际打包、干净安装和真实模型验收应顺序执行，不与完整回归或浏览器进程并发。

## 安装与启动

以下步骤适用于 v0.2.0 的 OpenCloudOS 9.4 x86_64 离线包。下载 `.run` 和同名 `.sha256` 到同一目录，先核对 `cat /etc/os-release` 和 `uname -m`。校验失败请停止。安装目录应允许当前用户写入。其他系统可先[试用静态工作台](../README.md#先试示例工作台)。

```sh
sha256sum -c domain-knowledge-0.2.0-linux-x86_64.run.sha256 &&
sh domain-knowledge-0.2.0-linux-x86_64.run --prefix /opt/domain-knowledge &&
/opt/domain-knowledge/knowledge check &&
/opt/domain-knowledge/knowledge start
```

无权限写 `/opt` 时选择当前账户可写的绝对目录；默认路径为 `$HOME/.local/share/domain-knowledge`。不需要预装 Node、Git、DSH、TypeScript 或 npm。系统基础 shell、tar、gzip、sha256sum 和支持用户/进程/网络命名空间的内核仍是操作系统要求。

默认地址为 `http://127.0.0.1:4310`。`start` 会检查进程是否存活，网页可能稍后才可访问。刚启动时若浏览器提示连接被拒绝，稍等片刻再刷新。仍无法打开时，先[检查运行状态](#检查现有安装)，核对地址、端口和实际数据目录下的 `server.log`，无需重新安装。

首次启动生成 `data/Configuration.env`，权限为 600，包含随机访问令牌。将令牌值输入浏览器的治理模式认证框。模型 API 地址、`deepseek-v4-flash` 与 API Key 在「Agent 设置」页面配置并验证。点击连接验证会先读取模型列表，再发送一次最多 64 输出 token 的实际生成请求，可能消耗少量订阅额度；30 秒总期限包含排队。保存和读取设置不会调用模型。旧版只有列表验证的记录需要手动重新验证。密钥不应写入源码、截图或发布证据。

v0.2.0 的「飞轮批次」页选择的是服务器上的项目仓库目录。目录必须属于服务器允许范围。点击「启动知识飞轮」运行固定 markdownLite 场景，最多 3 轮、30 分钟，角色串行，复用批次进度、取消与评测证据。机器不支持隔离时，启动明确失败并记录 `data/isolation-check.log`。

目录浏览默认限于安装数据与仓库的父目录。项目位于其他位置时，管理员可在 `data/Configuration.env` 设置 `WP_KNOWLEDGE_DIRECTORY_ROOTS`，用冒号分隔已有的允许根目录，并保留数据目录所在根，例如 `WP_KNOWLEDGE_DIRECTORY_ROOTS=/srv/projects:/opt/domain-knowledge`。重启服务后即可从浏览器选择这些目录；这项设置不扩大角色沙箱的材料范围。

配置 `WP_KNOWLEDGE_HOST`、`WP_KNOWLEDGE_PORT` 可改变监听地址；远程 API 访问必须提供访问令牌。通过 SSH 端口转发或已有 HTTPS 反向代理访问，可保护传输中的令牌和模型凭据。目录浏览和本地发布设置读取在本机也需要认证。

从自己的电脑连接 ECS 时，可执行 `ssh -N -L 4310:127.0.0.1:4310 <用户>@<ECS地址>`，然后在本机浏览器打开 `http://127.0.0.1:4310`。服务器上的服务必须先启动；测试结束后可用 `knowledge stop` 释放常驻内存。

## Markdown 发布与 Git

在「Agent 设置 → 本地发布与 Git 同步」读取设置，选择独立的空知识目录。默认目录位于运行数据目录中。工作流取得领域发布凭据后，自动生成每版本 `Knowledge.md` 和 `Provenance.json`，来源提交、摘要、运行、版本和门禁证据可追踪。候选和拒绝知识不会进入此目录。

文件写入失败会保留 SQLite 中的 PENDING 发布日志；恢复操作完成原发布，保持相同路径、内容与时间。正文或来源文件遭修改会阻止恢复和同步；处理问题后重试，不得用修改预期测试的方式使候选通过。

Git 默认关闭。填写 HTTPS/SSH 仓库地址、分支和可选 HTTPS 令牌，保存后点击「立即同步 Git」。该目录由产品建立独立仓库，只提交已发布的正文、来源文件与目录标记。令牌保存在权限受限的运行数据库中，读取 API 不返回令牌；SSH 使用服务器已配置的身份。同步不自动触发，也不强制推送。认证和冲突失败不撤销本地发布；在独立知识仓库处理远端分歧后可以重试。

## 停止、升级和卸载

> **不要整段执行 v0.2.0 的旧维护示例。** 发行页附件 `LinuxInstall.md` 和安装包内的 `app/docs/LinuxInstall.md` 都把卸载放在“停止、升级和卸载”示例的最后一行。即使找不到升级包，逐行执行的 shell 也可能继续卸载所有应用版本，最终返回成功。请使用下面的检查命令。

### 检查现有安装

下文沿用 `/opt/domain-knowledge`。请替换成实际安装目录。若首次安装时设置过 `WP_FLYWHEEL_HOME`，后续操作应使用原来的数据目录和账户。

```sh
/opt/domain-knowledge/knowledge status &&
/opt/domain-knowledge/knowledge check
```

`status` 输出 `RUNNING` 或 `STOPPED`，两种状态都可能返回 0。`STOPPED` 表示启动器没有识别到当前数据目录对应的运行进程。若原来设置过 `WP_FLYWHEEL_HOME`，换终端后遗漏该变量，即使原服务仍在运行也可能看到 `STOPPED`。请先核对数据目录，再决定是否启动、升级或卸载。

`check` 校验当前版本及工具。若检查通过而服务已停止，可单独运行 `/opt/domain-knowledge/knowledge start`。需要停机时运行 `/opt/domain-knowledge/knowledge stop`。

### 升级前先校验

1. 在[发行页](https://github.com/linlisWorkTeam/domain-knowledge/releases)确认目标版本，下载对应的 `.run` 和同名 `.sha256` 文件。按上方安装步骤先完成文件校验。没有新包、校验失败或版本已安装时，到这里停止，保留现有服务和文件。
2. 选择维护时段，确认没有在途任务，再停止服务并确认状态为 `STOPPED`。备份实际数据目录，默认是安装目录下的 `data/`，其中包含配置、SQLite 数据库、正文工件和运行记录。请保护好备份。
3. 使用新包的实际文件名和原安装目录执行安装。安装成功后先执行 `knowledge check`，检查通过才启动。逐步确认结果，不要把卸载当作升级或重试步骤。

安装器将程序放在 `versions/<version>`，分别原子切换 `current` 与启动器。安装目录和独立数据目录的权限为 700，配置文件不能是符号链接。

### 失败后如何恢复

- 提示 `This version already exists` 时，先检查现有安装。重启同一版本不需要覆盖版本目录。
- 如果安装中断，先核对 `current` 指向的版本和启动器，再运行上面的检查。检查失败或版本不明时保留原文件与备份，避免直接删除目录。恢复旧版本也不能跨执行契约版本继续未完成的运行。
- 启动失败时查看实际数据目录下的 `server.log`。隔离检查失败则查 `isolation-check.log`。反馈前移除令牌、密钥及个人路径。

### 仅在明确要移除应用时卸载

**卸载没有二次确认。** v0.2.0 的 `knowledge uninstall` 会停止服务，删除安装目录内的全部应用版本、`current` 链接和启动器。先确认安装目录与备份。默认数据目录及安装目录以外的数据和知识仓库会保留。不要把数据或备份放在 `versions/` 下。

如果已误执行旧示例，先保留现有数据和日志，备份到安装目录以外。确认所用版本、账户及原数据路径后，按[安装与启动](#安装与启动)分步校验并重装同版应用。运行检查，确认原数据目录无误后再启动。不要把卸载命令的成功退出码当成升级成功的依据。

## 真实模型验收入口

先在浏览器配置并验证 `deepseek-harness` / `deepseek-v4-flash`，停止网页服务后复用同一数据目录运行验收。入口不接受 API Key 参数，不自动验证模型连接，也不使用环境变量中的未验证凭据作为后备配置。在源码工作树中使用 Node 24：

```sh
GOMAXPROCS=1 NODE_OPTIONS=--max-old-space-size=384 node scripts/release/RunMvpAcceptance.ts \
  --source /srv/ohMyWorkPanel \
  --runtime /srv/domain-knowledge-data \
  --evidence /srv/domain-knowledge-evidence
```

安装版使用 `current/tools/bin/node` 和 `current/app/scripts/release/RunMvpAcceptance.ts`，并设置与启动器一致的工具环境：

```sh
acceptance_app=/opt/domain-knowledge/current
export PATH="$acceptance_app/tools/bin:$acceptance_app/app/node_modules/.bin:$PATH"
export LD_LIBRARY_PATH="$acceptance_app/tools/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
export WP_BUNDLED_LIB_DIR="$acceptance_app/tools/lib"
export GIT_EXEC_PATH="$acceptance_app/tools/git-core"
export WP_DSH_BWRAP_BIN="$acceptance_app/tools/bin/bwrap"
GOMAXPROCS=1 NODE_OPTIONS=--max-old-space-size=384 node \
  --env-file=/opt/domain-knowledge/data/Configuration.env \
  "$acceptance_app/app/scripts/release/RunMvpAcceptance.ts" \
  --source /srv/ohMyWorkPanel --runtime /opt/domain-knowledge/data \
  --evidence /srv/domain-knowledge-evidence
```

预检核对已有配置验证状态、精确模型名称、固定源码及参考测试摘要、内核隔离、独立发布目录和证据目录可写性。预检不调用模型，失败不消耗启动次数。通过后，在调用生产 `markdownLite.start` 前先持久化 `MvpAcceptanceLedger.json` 占额；此后启动失败、取消、中断都保留已消耗次数，同一运行目录默认累计最多 3 次。不要删除账本或更换运行目录规避上限。每次仍受最多 3 轮、30 分钟预算约束；不要与打包、浏览器测试或其他飞轮并行运行。

追加授权必须来自用户明确同意；入口支持 `--authorization /绝对路径/Authorization.json`，文件包含 `authorizationId`、`approvedAt`、`previousLedgerSha256` 与 `maximumAttempts: 4`。只接受当前三次账本的精确 SHA-256，原子升级为 `mvp-real-attempts-v2` 并绑定前三次内容摘要，仅增加第四次额度；重放授权不能开放第五次。凭据不写入授权文件。旧 v1 账本保持可读。

`SIGINT` / `SIGTERM` 会取消飞轮并等待子进程关闭后退出。`SIGKILL` 等非正常终止留下的 STARTING / RUNNING 记录继续计数；下次运行在核对 `/proc` 进程身份后可回收完整的死进程锁。不完整锁或残留清理锁会失败关闭，需要管理员确认进程已退出后只处理锁文件，保留账本。

每次输出 `MvpAcceptance-<次数>.json`，只包含运行编号、固定源码与依赖摘要、门禁计数、工具摘要、证据引用和本地发布路径；不包含模型响应原文、API URL 或密钥。退出码 0 表示七角色完成、确定性门禁通过且本地发布可读取，1 表示预检或验收失败，130 表示取消。失败报告不能作为已验收 MVP 的发布依据。

## 发行验证

Release 必须来自通过验收的同一提交，核对受测 `.run` SHA-256，再上传安装包、摘要、工具清单、许可证清单和说明。干净环境应验证：断网安装与启动、浏览器配置、隔离探测、代表模块构建、运行取消、自动发布、重启恢复、升级保留、卸载保留数据。真实模型验收另行记录运行编号、固定来源与门禁摘要、结果和本地发布路径；不得将 fixture 回归标注为真实模型通过。


## 查看知识风险复核

评测详情会将“知识风险尚未解决”与“代码检查存在阻塞”分别显示。证据工件中的 `knowledge-risk-assessment-v1` 记录该版本每项风险的原始来源、复核结果和依据；已验证仅指固定及晋升案例，范围外限制仍是未验证内容。普通缺证据风险不会被 Review 的 PASS 自动清除，需要补齐材料并重新提取。

风险复核使用 `seven-role-mvp-v4` 执行契约；旧 v3 运行继续可读，但不能恢复。已经耗尽轮数或时间的运行不会因升级重新获得预算。本次代码修复尚未替换历史安装候选，也不表示新增真实模型验收已通过；当前交付状态见 [Status](Status.md)。


## 显式额度模式验收

用户明确授权“不限轮数，token 用完为止”时，验收入口接受新的摘要绑定授权：executionMode 为 provider-quota，包含 authorizationId、approvedAt 和 previousLedgerSha256。该授权把账本扩展为 mvp-real-attempts-v3，完整保留已有启动记录与其摘要；不得手改旧次数。CLI继续使用 `--authorization <授权文件>`，文件中不包含密钥。

额度模式没有全局轮数与30分钟墙钟截止，仍受每个角色阶段、网络及子进程超时、输出大小、隔离与取消约束。达到确定性门禁即结束，不为耗尽额度而继续运行。普通浏览器启动默认仍为3轮/30分钟。当前执行版本v5，旧版本运行只读不可恢复。

提供方明确返回额度机器码时停止；HTTP402作为支付拒绝停止，不能直接声称token精确用尽。普通429只表示限流，不无限重试。额度/支付停止标记保存在私有DSH数据目录，跨角色、配置revision与进程重启生效；补充额度后需重新确认并处理停止状态，应用不自动解除。不会从累计usage推算未知订阅余额。停止原因与验收结果均留证。

## 前台免登录（源码更新）

当前源码支持 `WP_KNOWLEDGE_NO_LOGIN=1`：启动服务时设置后，浏览器可直接配置模型、选择目录及操作批次，无需治理令牌。启用后公网链接同样可编辑；目录范围和密钥脱敏保持有效。未启用时，无令牌的直接本机访问也可编辑，远程令牌方式保留。此变更尚未重打 v0.2.0 安装包，上述已发行版本说明仍描述旧包行为。设计见 [界面规则](specs/totalRules/UiuxDesign.md)。
