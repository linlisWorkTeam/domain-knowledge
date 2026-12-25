<!--
Copyright (c) 2026 linlisWorkTeam
SPDX-License-Identifier: MIT
文件功能：说明快速上手。
-->
# 快速上手

> R1 已将角色执行收敛到 DSH，通用项目场景从 CLI/API/Console 传入。Pi Agent 运行依赖已移除，旧记录保留可读且拒绝恢复；CodeAgent CLI 适配后置。R2 的真实 CPU DocGen 范例和独立工作区复现已通过本地验收，PR #26 已合入；历史 v0.2.0 的 markdownLite 七角色验收仅覆盖该版本，后续工作台完整验收仍待完成。

本指南有两条路径。你可以自己运行命令，也可以把后面的 Prompt 交给 Agent，让它完成环境检查、安装、验证和启动。两条路径都不会伪造评测证据或自动发布 `VERIFIED` 知识。

<details lang="en">
<summary>English summary</summary>

To explore sample data only, run `npm run site:serve` at the repository root and visit <http://127.0.0.1:4175/prototype/>. To use the actual Console, install Git, Node.js 24+ and npm. Run `npm ci`, `npm run typecheck`, `npm run validate:specs` and `npm test`, then initialize the local runtime with `npm run knowledge -- init`. Start the local Console (direct local access can write) with `npm run knowledge:serve`. An Agent may perform these setup steps, but it must not weaken tests, fabricate evidence or manually turn `CANDIDATE` into `VERIFIED`.

For a remote server, forward port 4174 to your computer before opening localhost. A temporary HTTPS tunnel is an optional public preview. Browsing the Console does not require model credentials; executing DSH workflows does.

</details>

只看示例时，可按[示例工作台说明](../README.md#先试示例工作台)启动 4175 端口。浏览器搜索、版本切换、剪枝和重置仅影响本地示例。若端口冲突，可在 Bash 下运行 `WP_SITE_PORT=4185 npm run site:serve`，再打开 <http://127.0.0.1:4185/prototype/>。Ctrl+C 停止服务。演示不访问 Console 或真实数据。

需要使用本地 Console 时，按 [README 的五分钟启动](../README.md#五分钟启动)操作即可，第 4、5、7 节是按需执行的数据与业务步骤。第 2 节用于验证检出版本；页面能打开不代表完整业务流程已通过验收。

## 主线工作台操作

1. 在受信的本地 Console 选择服务器上的代码目录。填写 Git 版本（如提交 SHA）后读取目录，留空将冻结目录快照。
2. 默认按同名文件分组。C/C++ 可试用“头文件依赖（实验）”。检查预览中的模块和跨模块引用，再确认项目。更换目录、版本或策略后重新预览。
3. 单独执行知识生成时，可填写同项目已成功的 Git 生成任务 ID 作为增量基线。目标也须来自 Git。留空时生成全部选中模块，共享输入或模型配置变化也可能触发全量生成。一键流程仍使用完整目标快照。
4. 从知识目录打开卡片，核对版本、来源及评测证据。卡片版本与静态原型中的整库切换有别。执行真实任务前先配置 DSH，核对[验收边界](Status.md)。

## 路径 A：使用者自己配置

### 0. 获取当前主线

首次使用：

```bash
git clone --branch main https://github.com/linlisWorkTeam/domain-knowledge.git
cd domain-knowledge
```

已有检出先确认分支与改动：

```bash
git status --short
git branch --show-current
git fetch origin main
```

工作区干净、且本地 `main` 没有需要保留的分叉提交时，再更新：

```bash
git switch main
git merge --ff-only origin/main
```

有未提交改动时先提交或备份；不要直接 `reset --hard` 或 `clean -fd`。快进失败时核对本地分叉，不要覆盖提交。切换版本前停止旧服务，更新后重新安装锁定依赖并启动，避免旧进程继续运行旧代码。

### 1. 准备环境

需要：

- Git；
- Node.js 24 或更高版本；
- npm。

确认版本并安装锁定依赖：

```bash
node --version
npm --version
npm ci
```

项目要求 Node.js 24+，SQLite Adapter 使用内置 `node:sqlite`。已安装新版本不代表当前终端正在使用它；若使用 nvm，可先执行 `nvm use 24`，再检查 `node --version`。

如果新建了 Git worktree，应在其中执行 `npm run bootstrap:worktree` 安装依赖，确认结果为 `status: READY`；后续用 `npm run bootstrap:worktree:check` 检查环境。每个 worktree 使用独立的 `node_modules`，详见[开发指南](Development.md)。

如果要导入或扫描长期知识库，请把 [`wpKnowledge`](https://github.com/linlisWorkTeam/wpKnowledge) 检出到本仓库旁边，并设置允许根目录：

```bash
git clone https://github.com/linlisWorkTeam/wpKnowledge.git ../wpKnowledge
export WP_KNOWLEDGE_REPOSITORY="$(cd ../wpKnowledge && pwd)"
```

不设置该变量时，CLI 只允许读取 domain-knowledge 自己的目录；编排、测试和 Console 仍可正常使用。

### 2. 验证检出内容

```bash
npm run typecheck
npm run validate:specs
npm test
```

三个命令都应退出 0。Node 可能打印 `node:sqlite` 的 ExperimentalWarning；警告本身不代表测试失败。

### 3. 初始化本地 Registry 和 CAS

```bash
npm run knowledge -- init
npm run knowledge -- status
```

默认运行目录是仓库根目录的 `.workpanel/`，已被 Git 忽略。`init` 会创建或打开运行存储并返回状态，不会导入演示数据；直接启动 Console 也会打开运行存储。全新目录的知识、批次和发布数量为 0 是正常现象。若需要隔离多个实验，可以显式指定：

```bash
WP_FLYWHEEL_HOME=/tmp/wpknowledge-demo npm run knowledge -- init
```

同一次实验的后续命令必须使用相同的 `WP_FLYWHEEL_HOME`。

### 4. 导入或添加候选知识

导入仓库中的旧 OKF 卡片：

```bash
npm run knowledge -- migrate-legacy --root knowledge
npm run knowledge -- list --status CANDIDATE
```

导入只创建 `CANDIDATE`。旧卡片即使标记为 `verified`，也必须重新经过行为评测和 Publication Gate。

摄取单个 Markdown 文件时使用：

```bash
npm run knowledge -- ingest \
  --module example-module \
  --file path/to/example.md \
  --source path/to/example.md \
  --source-commit <commit> \
  --pinned \
  --title "Example knowledge" \
  --description "Why this knowledge is reusable"
```

### 5. 查询知识

```bash
npm run knowledge -- query --q "workpanel"
```

默认查询只返回已通过行为门禁并发布的 `VERIFIED` 版本。全新运行目录没有结果是预期行为，不应通过降低 Gate 或手工改库来“修复”。候选检查可以使用 `list --status CANDIDATE`。

### 6. 打开 Console

```bash
npm run knowledge:serve
```

浏览器打开 <http://127.0.0.1:4174>。Console 提供“操作中心、飞轮批次、知识、工作流图、评测、来源、Agent 设置”七个页面。直接本机访问可编辑，开启免登录后远程同站访问也可编辑；其他远程部署沿用配置的令牌边界。Agent 设置页面会列出七个固定角色的职责、输入输出、工具权限和基础提示词，并展示模型服务与运行/治理指标；批次详情与工作流图显示从 LangGraph 投影而来的节点状态，而不是直接读取 checkpoint 数据库。

当前源码的 C/C++ 卡片入口：先在 Agent 设置中保存并验证模型。在「项目设置」选择服务器上的源码目录，点击「读取目录」，查看固定版本和模块候选。勾选候选或自定义文件夹模块，调整构建参数后点击「保存项目输入」。点击「生成知识库」；类模块可展开接口范围，例如 TinyXML2 使用 `tinyxml2::XMLUtil`，限定转换符号。每张卡片完成即能阅读，暂停或取消不会删除前序卡片；「恢复生成」固定使用原输入，源码或模型配置改变后应重新启动。生成完成后到知识页面展开「知识索引与试检索」，更新索引并输入问题。生成、索引及「执行代码重建」可操作：重建提供代码下载、公开接口比较和同输入恢复。重建完成后点击「执行评测」，查看参考候选验证、可信用例通过数、失败输入/预期/实际和章节版本。候选被参考拒绝时可重新生成，累计用量保留；依赖错误先检查参考构建报告。索引完成后可独立「建立关联」；可选择已捕获的外部材料，支持取消、恢复和关系索引下载。打开卡片点击「当前卡片不适用」查看实际引用片段、关联版本及适用条件；无关联时明确显示空结果，不能把引用关系视为可直接替代。规范化源码差异可在重建结果展开，修订及发布门禁已接入，完整验收仍待完成。请以对应版本的发布记录为准。现有 TypeScript 模块回归入口保留。

保持服务终端运行，按 `Ctrl+C` 停止。在服务所在机器的另一个终端检查：

```bash
curl --fail http://127.0.0.1:4174/health
curl --fail --output /dev/null --write-out '%{http_code}\n' http://127.0.0.1:4174/
curl --fail http://127.0.0.1:4174/api/v1/system/status
```

预期健康检查返回 `{"ok":true}`、首页 HTTP 200、状态 API 返回计数。这些检查证明 Web 服务可访问，不证明真实模型工作流已经执行。

<a id="remote-console"></a>

#### 从自己的电脑访问远程服务

`127.0.0.1` 只代表当前机器。服务在远程服务器上时，直接在你电脑的浏览器打开这个地址，会访问你电脑上的端口。

有 SSH 访问权限时，在你自己的电脑上运行以下命令，将 `user@server` 替换为服务器登录地址，并保持 SSH 会话运行：

```bash
ssh -N -L 4174:127.0.0.1:4174 user@server
```

然后在自己电脑上打开 <http://127.0.0.1:4174>。如果本地 4174 已被占用，改为 `-L 14174:127.0.0.1:4174`，浏览器相应访问 `http://127.0.0.1:14174`。云开发环境可使用其端口转发功能，将服务端 4174 映射到平台提供的访问地址。

需要分享临时预览且服务器已安装 `cloudflared` 时，在服务所在机器的另一个终端运行：

```bash
cloudflared tunnel --url http://127.0.0.1:4174 --no-autoupdate
```

打开输出中的 `https://<随机名称>.trycloudflare.com`，并通过该地址重新检查首页和 `/health`。这是公开的临时链接，只使用可公开的隔离数据，确认未开启 `WP_KNOWLEDGE_NO_LOGIN`，验证外部写入被拒绝再分享。不要配置 `WP_KNOWLEDGE_WRITE_TOKEN`；也要检查已有 `.env.local` 是否启用了写权限。隧道通过出站连接转发，本地服务仍可监听 `127.0.0.1`。应用或隧道停止后页面不可用，隧道重新创建时地址会变化；它不能作为长期部署地址。

#### 启动排错

| 现象 | 检查与处理 |
| --- | --- |
| 服务器本机返回 200，自己电脑打不开 | 按上文设置 SSH、平台端口转发或临时隧道；本机探测成功不代表外部可访问。 |
| `.env.local not found. Continuing without it.` | 首次本机预览没有该文件也可启动；这条提示本身不是失败。 |
| `ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX` | 核对 Node 版本、当前提交和未提交改动。主线启动脚本直接运行 TypeScript；旧工作区中的参数属性等语法可能不兼容。先修复代码或更新主线，不把临时 `--experimental-transform-types` 当成标准启动步骤。 |
| `EADDRINUSE` | 检查端口是否已有旧服务；停止已确认的旧实例，或设置 `WP_KNOWLEDGE_PORT=4184 npm run knowledge:serve`，并同步调整访问与转发端口。 |
| Console 数据为空、无法创建批次 | 空运行目录没有演示数据；检查访问方式与写权限。真实执行还需有效 DSH 配置、来源权限和场景文件，见下文。 |

#### 模型配置与写入

若仅在受信本机测试 feedback 写入：

```bash
WP_KNOWLEDGE_WRITE_TOKEN='<local-secret>' npm run knowledge:serve
```

不要把 token 提交到仓库，也不要在公网明文 HTTP 上启用写操作。公网只读部署和 TLS 要求见[运维手册](Operations.md)。

在治理模式打开“Agent 设置”，保存公开 HTTPS 的 DeepSeek Chat Completions 兼容地址、API Key 和模型，再执行“验证并启用”。探测先检查模型列表，再尝试短文本生成，可能产生费用。DSH 使用原生 sdk-minimal；验证过期或保存后未重新验证时，新批次明确失败，不切换为 Fixture。旧 Pi 设置只读显示迁移状态，需要重新输入凭据并验证 DSH。

DSH 对 JSON/Schema 非法输出做有界重试。`WP_DSH_MAX_SCHEMA_ATTEMPTS` 默认 2、范围 1..3；`WP_DSH_MAX_TOKENS` 默认 32768，`WP_DSH_CONTEXT_WINDOW` 默认 128000。每次尝试新建会话，执行参数进入非秘密摘要，恢复时不一致则拒绝。

### 7. 运行项目工作流

准备符合项目场景 Schema 的 JSON 文件和包含所需固定 commit 的受信源码仓库，然后运行（`--scenario` 必填）：

```bash
npm run knowledge -- workflow-run --scenario /path/to/scenario.json --repository /path/to/project
```

命令创建 `FlywheelRun`，由 LangGraph 调度角色、独立评测和发布。默认执行框架是 DSH，显式 `WP_FLYWHEEL_AGENT_PROVIDER=fixture` 仅用于带 Fixture Adapter 的自动化验收。通用场景禁止夹具答案字段，不能把预写资产当成真实模型输入。

运行 DSH 需要 Linux/Bubblewrap 及有效模型配置，来源目录须在 `WP_DSH_ALLOWED_ROOTS` 中；部署步骤见 [DSH 部署说明](Runtime.md)。当前七角色受控 SDK 两轮流程已经验收；真实模型质量由 S3 单独验收，旧 R1/R2 记录不作为当前业务质量结论。C/C++ 自动评测还需要 Linux x86_64、gcc/nm、未剥离的测试入口符号及可用 ptrace；配置与故障处理见 [原生评测要求](Runtime.md)。

公司 CodeAgent CLI 不是当前外部第一版的启动前提。现有 `company-codeagent-cli` 选项和 [`.env.example`](../.env.example) 记录的是 Adapter 的协议假设，不是已验证的真实 CLI 使用说明；用户反馈与其启动参数、认证字段、session 格式存在差异。后置的 DEV-010 必须先取得实际版本的帮助信息和脱敏输入输出，修正适配并验证后再提供可用步骤。不能仅配置开关就宣称接入成功。

Run 结束后，可以把完整步骤导成一个脱敏 Demo 报告：

```bash
npm run knowledge -- workflow-report --run <run-id> --output /tmp/wpknowledge-run.json
```

报告包含业务状态、节点尝试、知识版本、评测、Gate、发布回执、Checkpoint、Event、Agent 调用摘要和 CAS 完整性结果，不包含 Prompt、模型正文、Harness Session 或凭据。

查看 Agent 或为 DocGen 追加一段受信提示词：

```bash
npm run knowledge -- agents
npm run knowledge -- set-agent-prompt --agent doc-gen --prompt "优先写清适用条件和失败边界"
```

提示词配置需要与写 API 相同的受信操作边界。它只能维护 `promptAddon`，不能替换基础提示词、节点职责、Schema、拓扑或工具权限。

### 8. 下一步

- 想理解用户完整使用路径：阅读[用户用例与交互时序](specs/domainFunction/workflow/Workflow.md)。
- 想完成真实评测与发布：阅读[行为评测与发布](Operations.md)。
- 想修改实现：阅读[开发指南](Development.md)。
- 想理解为什么 Agent 不能自行发布：阅读[评测模型](specs/domainFunction/evaluation/Evaluation.md)和[发布门禁](specs/domainFunction/evaluation/Evaluation.md)。

## 路径 B：交给 Agent 配置和启动

把下面整段 Prompt 交给有终端和文件访问能力的 Agent。它要求 Agent 保留已有改动、跑真实门禁，并仅在本机启动服务。

```text
请从 0 到 1 配置并启动 domain-knowledge。你需要实际执行命令、处理可安全修复的问题，并在最后给出可核对的结果。

仓库：https://github.com/linlisWorkTeam/domain-knowledge

执行要求：
1. 如果当前目录已经是 domain-knowledge，先检查 git status、当前分支和提交，保留所有未提交改动；否则克隆 main 并进入目录。需要更新时先 fetch 并核对差异，只有工作区干净且可快进时才切到 main 更新。不要覆盖用户文件。
2. 阅读 AGENTS.md、最新 docs/epitaph/ 交接、README.md、CONTRIBUTING.md、docs/GettingStarted.md 和 docs/specs/README.md。交接只作为上下文，以本次请求为准。
3. 检查 Git、Node.js 和 npm。Node.js 必须是 24 或更高版本；版本不满足时，使用机器已有的版本管理器升级，并说明改了什么。
4. 执行 npm ci、npm run typecheck、npm run validate:specs、npm test。若新建 worktree，以 npm run bootstrap:worktree 安装并确认 status: READY，不共享 node_modules。任何门禁失败都要先定位原因；不得跳过测试、降低阈值或伪造通过结果。
5. 使用同一个运行目录初始化（.workpanel 是默认目录；若需隔离实验，三条命令都替换为同一个新路径）：
   WP_FLYWHEEL_HOME=.workpanel npm run knowledge -- init
   WP_FLYWHEEL_HOME=.workpanel npm run knowledge -- status
6. 仅在本机启动 Console：
   WP_FLYWHEEL_HOME=.workpanel npm run knowledge:serve
   检查 http://127.0.0.1:4174/health、首页和 /api/v1/system/status，并保持进程运行。
7. 除非我明确要求公网访问，否则只监听 127.0.0.1。服务在远程机器时，提供 SSH 或平台端口转发步骤；公网预览则验证实际外部链接并说明有效期。不要设置 WP_KNOWLEDGE_WRITE_TOKEN；检查环境及 .env.local 是否已有写权限配置。不要把 token、数据库、CAS 或 .workpanel 提交到 Git。
8. 不得手工把候选状态改成已验证，不得调用已经退休的评分、评测或摄取命令，也不得把确定性夹具写成真实模型质量证明。
9. 最后报告：当前分支和提交、实际 Node/npm 版本、运行过的检查及结果、服务 PID、可访问地址及转发方式、停止方法、运行目录、git status，以及仍未解决的问题。若服务无法启动，保留完整错误摘要并给出下一步。
```

### Agent 完成后，你要看什么

- 四个门禁命令是否真的退出 0，而不是只写“应该通过”；
- 服务是否通过 `/health`，访问地址是否仍是本机 `127.0.0.1`；
- `git status` 是否只包含原有改动，没有新增运行数据或密钥；
- Agent 是否把查询为空解释为“尚无 VERIFIED”，而不是绕过 Gate 手工改状态；
- 失败时是否留下命令、错误摘要和下一步，而不是降低测试或安全要求。

原生真实验收脚本 `scripts/release/RunNativeWorkbench.ts` 使用固定目标提交，依次调用生成、索引、重建、评测、关联的现有应用入口。使用 `--target jsmn|tinyxml2 --repository <本地仓库> --runtime <独立运行目录> --report <报告路径>`，失败后以 `--resume-task <原任务编号>` 保留检查点及累计用量恢复。报告区分行为通过、行为失败和未完成；关联仅来自当前库内证据，脚本成功不代表知识发布门禁通过。添加 `--mode pipeline` 可使用与操作中心相同的持久化一键入口，失败后以 `--resume-pipeline <流程编号>` 恢复。操作中心保存项目输入、确认接口范围后点击「一键执行全部」；失败时查看对应阶段产物，再按原输入恢复。v7 流程在可信行为失败后执行 Review，必要时定点修订知识并刷新索引，再重建和评测。Review 确认知识无需修改时也可使用原卡片重试 Code。迭代记录可逐轮打开评测；连续三次未减少历史最佳失败集合时暂停，恢复保留原用量。最终发布仍未接通。

外部材料先在「来源」登记允许目录中的文本文件或允许主机上的 HTTPS 地址，打开详情，填写「材料适用条件」，点击「捕获材料快照」。若内容已漂移，先刷新并确认新修订；捕获成功后可展开查看正文和材料标识。支持 UTF-8 文本、Markdown、JSON、HTML，材料最多 2 MiB；不读取 PDF/Office 二进制。捕获不会搜索其他网页，也不标记材料为已验证知识。在「知识关联」展开选材，或在操作中心「一键流程的外部材料」中选择快照；不选则只建立库内关系。卡片详情显示材料引用、来源修订与适用条件，可下载引用正文及原文。验收脚本支持 `--material-ids id1,id2`，不能与恢复参数合用，恢复保留原选材。

重建结果中的「规范化代码差异」按公开函数显示参考/生成代码变更片段及完整规范化函数体。只去除注释和空白；参数的等价内置类型写法仅用于定位，不改写函数体。相似度基于词法单元编辑距离，不能代替行为评测。若复用历史生成代码，会显示原任务并继承历史用量；旧重建输入只读，重新启动会创建含诊断契约的新任务。一键流程版本以当前任务记录为准。

评测完成后点击「查看修订依据」，按需核对可信参考结果与固定卡片章节。页面列出可交给 Review 判断的章节及失败用例；旧章节和没有行为观察的构建故障会保留未解决项。查询入口不会修改卡片。存在候选章节时可点击「执行知识修订」，查看前后正文及原因；索引失败可恢复，已完成的模型输出保留。DocGen 完成后先独立核对最终正文与固定源码；拒绝时可下载草稿及复核意见，草稿不会成为新版本。复核通过、质量接受且索引刷新后点击「重建修订版本」，再执行评测。一键流程自动推进后续轮次，保留累计用量，遇到未解决风险停止。


卡片单独修订后再次点击「一键执行全部」，会为同一源码快照的当前修订版本创建新流程，复用原生成证据；界面显示冻结的修订版本。恢复已有流程则继续使用原冻结输入，不切换到之后编辑的卡片。
