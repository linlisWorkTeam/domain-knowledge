<!--
Copyright (c) 2026 linlisWorkTeam
SPDX-License-Identifier: MIT
文件功能：说明domain-knowledge。
-->
# domain-knowledge

`domain-knowledge` 是 Knowledge Flywheel 的运行仓库。它负责 Agent 编排、知识摄取、来源追踪、独立评测、确定性 Gate、版本发布、反馈和查询服务。原来放在 `wpKnowledge/endlessWpKnowledgeRunner/` 的 TypeScript 实现已经迁到这里；`wpKnowledge` 从此只保存可评审的知识、研究材料和运行证据。

<details lang="en">
<summary>English summary</summary>

If you already use **v0.2.0**, [check the existing installation](docs/LinuxInstall.md#停止升级和卸载) before upgrading. **Do not run the entire maintenance block** in either copy of `LinuxInstall.md` from that release (the attachment and the guide inside the `.run` package). Its final command removes all installed versions without confirmation, even if the upgrade failed. Keep your data directory and verify the new download before stopping the service.

domain-knowledge is the executable Knowledge Flywheel repository. It owns orchestration, runtime state, evaluation, gates, APIs and the Console. The separate wpKnowledge repository stores reviewed knowledge content and evidence; it no longer contains application code.

</details>

## 先选择版本

> **已有 v0.2.0 安装？** 发行页附件和 `.run` 包内的旧版 `LinuxInstall.md` 在维护示例末尾都包含卸载命令。**请勿整段执行**，升级失败后仍可能删除所有已安装版本。请按[当前维护指南](docs/LinuxInstall.md#停止升级和卸载)检查，升级无需卸载。

| 入口 | 能验证什么 |
| --- | --- |
| [v0.2.0 正式发行](https://github.com/linlisWorkTeam/domain-knowledge/releases/tag/v0.2.0) | OpenCloudOS 9.4 x86_64 离线包，下载同版校验清单和验收报告。[安装步骤](docs/LinuxInstall.md) |
| [主线 CI](https://github.com/linlisWorkTeam/domain-knowledge/actions/workflows/Ci.yml?query=branch%3Amain) | [五阶段工作台](https://github.com/linlisWorkTeam/domain-knowledge/pull/50)、[卡片阅读与版本对照](https://github.com/linlisWorkTeam/domain-knowledge/pull/54)、[Git 增量生成](https://github.com/linlisWorkTeam/domain-knowledge/pull/53) 和[模块发现](https://github.com/linlisWorkTeam/domain-knowledge/pull/55) 已合入。C/C++ 头文件依赖分组仍属实验。 |
| [评测草稿 #56](https://github.com/linlisWorkTeam/domain-knowledge/pull/56) | 尚未合入。独立实验未完成 WorkPanel 原生 Codex 配对 A/B，不能据此推断真实任务收益。 |

**主线使用路径**　固定 Git 提交 → 预览并确认模块 → 生成候选卡 → 重建与评测 → 核对发布门禁。查看[操作步骤](docs/GettingStarted.md)、[模块复测](docs/reports/ModuleDiscoveryVerification.md)与[尚未完成的验收](docs/Status.md)。

<details lang="en">
<summary>Release, main and experiments</summary>

[v0.2.0](https://github.com/linlisWorkTeam/domain-knowledge/releases/tag/v0.2.0) targets OpenCloudOS 9.4 x86_64. Main adds a five-stage workbench, card history, incremental Git generation and experimental C/C++ header grouping. Full workbench acceptance and the native WorkPanel paired trial in [draft #56](https://github.com/linlisWorkTeam/domain-knowledge/pull/56) remain open. For main, use Git, Node.js 24+ and npm with the commands below. Direct local Console access can edit data. Keep it private. For a sample-only tour, use the three commands below with Node.js 24+ and npm. No dependency install or model key is needed. Open <http://127.0.0.1:4175/prototype/>, search for `版本` and choose “文档历史” then “与上一版对比” to compare revisions. “重置示例” resets only the selected demo project. Use Ctrl+C to stop the preview.

</details>

## 先试示例工作台

只需 Git、Node.js 24+ 和 npm。已有检出可在仓库根目录直接运行最后一行。无需安装依赖、初始化数据库或填写模型密钥。

```bash
git clone --depth 1 https://github.com/linlisWorkTeam/domain-knowledge.git
cd domain-knowledge
npm run site:serve
```

打开[本机示例工作台](http://127.0.0.1:4175/prototype/)，搜索“版本”，打开“知识版本快照”，点“文档历史”后选择“与上一版对比”。可在“版本历史”里切换主版本，再点“重置示例”恢复当前项目。按 Ctrl+C 停止预览。[站点说明](site/README.md)包含手机操作和复验步骤。

| 想做什么 | 入口 | 数据范围 |
| --- | --- | --- |
| 看示例、了解操作 | [项目介绍](http://127.0.0.1:4175/) · [工作台](http://127.0.0.1:4175/prototype/) | 仅浏览器样例。搜索词会出现在网址中，勿输入私密内容 |
| 使用主线 Console | [五分钟启动](#五分钟启动) · 默认 4174 | 本机直连可以写入真实数据，勿公开转发 |
| 安装离线发行包 | [v0.2.0 安装与校验](docs/LinuxInstall.md) · 默认 4310 | 目标系统为 OpenCloudOS 9.4 x86_64 |

反馈问题时请先[查看已有讨论](https://github.com/linlisWorkTeam/domain-knowledge/issues)。注明静态演示、主线提交或发行版本，提供系统、浏览器和最短复现步骤。请移除仓库内容、路径、令牌及个人信息，漏洞按[安全说明](SECURITY.md)私下沟通。

## 仓库分工

| 仓库 | 负责 | 不负责 |
| --- | --- | --- |
| `domain-knowledge` | LangGraph 工作流、七类 Agent、Registry/CAS、评测、Gate、CLI、HTTP、Console、Spec 和测试 | 长期保存跨项目知识材料 |
| [`wpKnowledge`](https://github.com/linlisWorkTeam/wpKnowledge) | 知识正文、研究、设计材料、治理证据和知识索引 | 运行服务、Agent 编排、数据库、前台代码 |

SQLite Registry 与 CAS 是运行时事实源，默认写到本仓库 `.workpanel/`。需要扫描 `wpKnowledge` 时，通过 `WP_KNOWLEDGE_REPOSITORY` 指向它的本地检出。通过确定性门禁后，工作流自动把 Markdown 与来源记录写入独立的本地知识目录；Git 同步默认关闭，启用后由用户手动触发。

## 当前已实现

- 七类 Agent 通过 LangGraph 执行，支持并行、循环、取消和 Checkpoint 恢复；
- uiApi 统一进入 Orchestrator、Flywheel、EvalRunner、KnowledgeSearch、KnowledgeDiscovery、ContentGovernance、ProviderOperations、OperationalMetrics Application App；
- Flywheel、EvalRunner、Association Domain Service 与 Agent/工作流/持久化 Adapter 保持单向依赖；
- 候选知识绑定来源，工件使用 SHA-256 内容寻址；
- 质量 Gate 与行为发布 Gate 分开，只有完整证据和 `PASS` 能产生 `VERIFIED`；
- DeepSeek Harness 官方 SDK、Console 的 DSH 模型配置、角色工作区和 DSH Linux Bubblewrap 隔离；CodeAgent CLI Adapter 仅通过自建协议夹具，真实参数与兼容性仍待核对；
- 知识血缘与差异、评测证据与规则、来源注册与漂移、知识健康度和生成/治理观测；
- CLI、资源化 HTTP API、DSH Adapter、双主题 Console 和项目网站；
- 项目无关的场景输入、真实评测与脱敏演示证据。

Linux 离线包的安装、启动和配置见[安装指南](docs/LinuxInstall.md)。已有安装请先[检查状态和恢复步骤](docs/LinuxInstall.md#停止升级和卸载)，升级无需卸载。代表性模块的浏览器入口不要求编辑场景 JSON。当前验收状态与限制见[实施与验收记录](docs/Status.md)。

## 五分钟启动

第一次阅读或参与开发，请从[文档中心](docs/README.md)按任务进入；工程治理边界已收敛到[开发指南](docs/Development.md)和[贡献指南](CONTRIBUTING.md)。

需要 Node.js 24 或更高版本。以下命令启动本地 Console，默认本机直连可编辑，请勿公开转发。先阅读[安全边界](SECURITY.md)；浏览页面不需要模型凭据或额外的知识仓库。

```bash
git clone --branch main https://github.com/linlisWorkTeam/domain-knowledge.git
cd domain-knowledge
node --version
npm ci
npm run knowledge -- init
npm run knowledge -- status
npm run knowledge:serve
```

在运行服务的同一台电脑上打开 <http://127.0.0.1:4174>，保持启动终端运行，按 `Ctrl+C` 停止服务。新运行目录没有知识和批次数据是正常现象。

如果服务运行在远程服务器、容器或云开发环境，浏览器中的 `127.0.0.1` 指向你自己的电脑，需要先转发 4174 端口。已有检出如何更新、SSH 转发、临时 HTTPS 预览和启动排错见[快速上手](docs/GettingStarted.md)。需要扫描知识仓库时，再按该指南配置 `WP_KNOWLEDGE_REPOSITORY`。

执行项目工作流还需要有效的 DSH 配置和场景文件；它不属于页面预览步骤：

```bash
npm run knowledge -- workflow-run --scenario /path/to/scenario.json --repository /path/to/project
```

当前阶段、下一开发任务和后续队列见[开发状态](docs/Status.md)。详细配置见[快速上手](docs/GettingStarted.md)和[运维手册](docs/Operations.md)。真实运行记录与方案 PPT 保存在 [`wpKnowledge/knowledge`](https://github.com/linlisWorkTeam/wpKnowledge/tree/main/knowledge)。

## 目录

```text
domain-knowledge/
├── src/
│   ├── domain/               # 领域模型与确定性规则
│   │   ├── agents/           # 七角色步骤、契约、提示词
│   │   ├── workflow/         # 业务流程与生命周期
│   │   ├── evaluation/       # 评测判定
│   │   ├── association/      # 事实关联
│   │   ├── knowledge/        # 知识正文差异
│   │   ├── sourceScan/       # 来源扫描
│   │   ├── workspace/        # 工作空间
│   │   └── migration/        # 历史数据迁移
│   ├── application/          # Apps、Port 与用例协调服务
│   ├── infrastructure/       # LangGraph、Agent、DB/Redis Adapter 和评测
│   └── interfaces/           # uiApi、CLI、Runner 与 DSH 接口
├── docs/                     # 操作指南及按代码模块组织的 specs/ 设计
├── tests/                    # 单元、契约、集成、验收和安全测试
├── web/                      # 本地 Console
├── site/                     # GitHub Pages 静态网站
└── Runner.config.json        # 默认本地配置
```

旧仓库实现和原开放 PR 的承接关系见[仓库拆分历史](docs/HistoryEpitaph.md)。

## 开发门禁

```bash
npm run typecheck
npm run validate:specs
npm test
```

产品行为以 [Spec 总入口](docs/specs/README.md)为准，项目级开发进度以[开发状态](docs/Status.md)为唯一入口。调整 Agent 提示词前请阅读[Agent 定制指南](docs/AgentDevelopment.md)；职责、输入输出、拓扑、工具权限和发布权不能从前台替换。

固定项目评测只面向受信源码。它有临时工作区、环境净化和超时限制，但不是敌对代码沙箱，不应执行陌生仓库代码。
