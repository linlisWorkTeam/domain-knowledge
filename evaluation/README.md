# 同一项仓库任务，有知识可查时，Agent 能否更准确、更快地完成？

本原型固定在 `linlisWorkTeam/domain-knowledge@517bdf2392a17d6f40afc2c77a8676c78cb64d01`。所有新增文件均在 `evaluation/`，生产链不引用评测，实现不改生成、入库、发布及 CI。现有 [QualityPolicy](../src/application/services/QualityPolicy.ts) 保留在生成侧，评测不依赖其内部实现。原有[仅凭知识重建](../docs/specs/infrastructure/evaluation/Evaluation.md)可用于检查知识是否自足，不能回答日常协作是否更高效。

## 复现（仓库根目录，Node 24.24，Git 有上述提交）

```sh
npm run bootstrap:worktree:check || npm run bootstrap:worktree
node evaluation/static/Check.mjs
node evaluation/behavior/Demo.mjs heading fresh
node evaluation/behavior/Demo.mjs fence stale
node evaluation/behavior/Demo.mjs heading skip
node evaluation/behavior/WorkPanel.mjs --example > sample-evidence.json
node evaluation/behavior/WorkPanel.mjs sample-evidence.json
node --test evaluation/Evaluation.test.mjs evaluation/behavior/WorkPanelClient.test.mjs tests/unit/KnowledgeMarkdown.test.ts tests/unit/QualityPolicy.test.ts tests/integration/KnowledgeIndex.test.ts
```

**演示不是实验。** 手写样卡和预录答案只验证管线。两个子进程分别使用临时目录，共用只读基线。B 的临时实例仅监听环回地址，使用 fixture provider 和临时数据库，经真实 HTTP 候选入库、建索引、搜索与按需取正文；核对 CAS 摘要。`stale` 追加新版本但不重建索引，旧索引应被排除；`skip` 跳过检索。这里没有调用模型、连接真实 WorkPanel、从业务仓生成知识，亦未验证 Agent 会选择安全回退。`gainEstablished` 始终为 false。演示模式不是用于执行不受信代码的沙箱。

## 1. 静态阶段：能把哪几件事核实？

`node evaluation/static/Check.mjs <card.json>` 只读导出的正文与来源，格式见 [Sample.json](Sample.json)。这是阅读器题组专用规则，不是通用文档排名。静态侧复用真实网页阅读器和固定 Git 对象，未引入生成器依赖。每项独立出数：

- 来源：逐项验证版本新鲜度、相对路径、闭区间和标识符词面锚点；锚点出现不代表语义正确。缺失来源为 UNVERIFIED。
- 呈现与可读性：非空 HTML、目录、三个预期二级章节和超 400 字段落数；不声称主观易读。
- 关键事实覆盖：分母为事先冻结的 3 个探针；显式列表项 H1_DOM、H6_DOM、FENCE_TOC_COUNT 分别对应一级、六级标题的 DOM 和代码围栏内标题的目录数。只核对这些规范断言，错误算 FAIL，缺失和其余叙述算 UNVERIFIED。断言覆盖不等于正确率。
- 可复核性：固定命令出现且测试文件存在；不会执行卡片中的命令。实际运行结果见单独测试。各维度不合成总分，不据此宣告产品有效。

## 2. 行为阶段：唯一的正式执行后端是 ohMyWorkPanel

[任务集](behavior/fixtures/Tasks.json) 含两项日常问题定位：标题层级偏差、代码围栏误入目录。每题两个独立输入。只把 prompt、samples 和统一的回答格式发给执行会话：`{"source":{"path":"...","start":1,"end":2},"results":[{"toc":[1],"dom":["h2"]}]}`。每样例一个 results 元素。验收器只接收任务和匿名答案，运行固定哈希阅读器，比较目录与标签数组，要求不超过 30 行的源码引用覆盖关键行。这里检查行为预测和定位，不判断开放式解释或修复质量。

正式实验应在 WorkPanel 端事先冻结下列条件（本包不创建群、不发任务，也不依赖任何管理身份）：

1. 在暴露题目之前固定源提交、原始文档、候选版本与摘要、工具清单、模型版本与采样参数、单题时间及 token/重试上限。先用相同提交生成知识，再选留出任务；不得把题目、参考答案、隐藏用例或本目录交给生成器与答题会话。
2. 每个任务、每个重复分配独立群、会话、工作区和缓存；随机或平衡 AB/BA 顺序。A 仅原仓库和原文档，B 唯一新增权限是查询指定知识版本和按需取正文。不得强制注入，不筛掉 B 未检索的样本。区分查询、摘要命中、打开正文、引用、真正采纳。演示仅记录前三者。
3. WorkPanel 收集原始事件，外部可信导出层将其归一化为 [WorkPanel.mjs](behavior/WorkPanel.mjs) 的输入。`--example` 输出评测侧合同样本，**并非现成的 WorkPanel 原生日志协议**。真实数据设 origin 为 IMPORTED。每对绑定 pairId、taskId、taskRevision（任务 JSON 的 SHA-256）、candidate.versionId/bodySha256；每臂记录 groupId、sessionId、workspaceId、实际配置和 retrieval。每次尝试提供唯一 runId、开始与结束毫秒时间戳、status、answer、usage、人工干预次数。缺失计量填 null，不填 0。账本由可信侧保管，不采信 Agent 自报；导入器检查一致性，不能独立认证会话、预算、缓存隔离或日志完整性。
4. 完成、正确、预算内无人干预成功分别记录。ANSWER 错答为 false；TIMEOUT、INFRA_ERROR、BUDGET_EXHAUSTED、ABSTAIN 的正确性为 null，保留未完成原因。重试消耗全计，时间从首次开始至末次结束，含退避；输入含缓存读取但不重复加总，输出含推理，成本取实际账单。仅双臂都正确、未超预算且无干预时计算 B−A 配对差。计量缺失显示 null。
5. 扩大题集后先看全部已分配任务的端到端成功率与 B 独赢、A 独赢、双赢、双败，再看配对成功的 token、耗时和费用差，另报每成功任务总成本（含失败、检索和知识生成维护摊销）、人工干预和基础设施故障占比。按任务聚类估计区间，不将同题重复当成独立题。预先确定容许的正确率退化和最小效率收益后再下结论。当前只有两项公开演示题，不具备推断资格。

下一批留出题优先覆盖真实代码修改：① 失效索引误命中修复，隐藏测试同时检查刷新后恢复及未改卡复用；② 需求变更后保留旧查询接口兼容性，比较 HTTP 响应、旧用例及回归；③ 用户报告的故障定位，要求重现步骤在固定版本失败、修复版本通过。上述为计划，尚无可执行评分器。

## 3. WorkPanel 原生用例联调（仅 JSONL fixture）

使用包含本机 DK 评测桥的 [ohMyWorkPanel](https://github.com/linlisWorkTeam/ohMyWorkPanel/tree/feat/ohmybot-eval-control) 独立源码副本，按照它的本机验证说明构建服务并校验二进制摘要。入口是 `POST /api/ohmybot/groups/{id}/cases`，正文仅含 requestId 和 caseDigest。持令牌本身不能提交 prompt 或指定外部查找；管理员进程先在新建权限 0700 的专用目录中准备 SHA256 命名的用例和源码文件，只有 B 的用例含候选知识 SHA256。两臂使用同一题面、同一源码 SHA256、同一工具和限额，隔离群、执行者、工作区与会话。fixture 的固定 MCP 事件只验证控制流，不代表模型自主选择了检索。`CaseSmoke.mjs` 将真实检索索引返回的样卡存为 B 可检索工件，校验服务端回执的版本、正文摘要、MCP 查找和打开标记，再把答复从管理信息分离给裁判。A 查询无内容，B 查找返回 hash 对齐的正文。

```sh
mkdir -m 700 /tmp/dk-cases-out
sh evaluation/behavior/RunBridgeSmoke.sh "$WORKPANEL_CHECKOUT" /tmp/dk-cases-out "$WORKPANEL_BINARY_SHA256"
```

`case-plan.json` 和 `case-receipt.json` 保存预注册的任务版本、源摘要、题面摘要、知识版本、两组请求 ID、用例摘要、独立的身份、状态和原生时序。JSONL fixture 即便携带模拟用量，这些值只写入 syntheticUsage；评分参数中的真实输入/输出 token 和费用仍为 null。未运行 Codex，不证明访问过 GPT-6.3 Astra 或达到效率收益。正式推理若启用，仍应依赖已登录的普通 ChatGPT/Codex 路径并记录实际 model 或明确未观察到；不能降级别的模型后仍把结果归给 Astra。

## 4. TinyXML2 独立真值夹具

固定提交和六个转换边界见 [Tinyxml2Task.json](behavior/fixtures/tinyxml2/Tinyxml2Task.json)。在受信环境固定并核对源码后，可编译独立探针，不需要模型：

```
git -C "$TINYXML2_CHECKOUT" rev-parse HEAD
c++ -std=c++17 -I"$TINYXML2_CHECKOUT" evaluation/behavior/fixtures/tinyxml2/Tinyxml2Oracle.cpp "$TINYXML2_CHECKOUT/tinyxml2.cpp" -o /tmp/dk-tinyxml2-oracle
/tmp/dk-tinyxml2-oracle '0junk' '-2' 'TrUe' 'TRUE' 'false ' 'False'
```

首位表示返回成功，第二位表示调用后输出值（初始 true）。此探针只用于经审查的固定源码，不是任意或敌对代码的沙箱。已完成一次独立的 OpenCode Go API 配对，WorkPanel 原生 Codex 配对尚未完成。正式验证必须隔离题目/裁判与生成器，不向生成器提供答案。若在正常可写的 Linux 或 WSL2 环境继续实测，先做[无模型预检及手动用量确认](manual/README.md)。

### DeepSeek V4.1 Flash 单题记录

[独立 API 入口](manual/README.md#opencode-go-与-deepseek-v41-flash) 在 TinyXML2 提交 `8224e42` 上用 GENERATE 生成一张卡片，通过候选质量检查并完成 INDEX。两组首轮请求体摘要相同，均调用了一次可选查询。A 无匹配，B 读取了索引卡片。这次实验没有经过 WorkPanel TaskRun。

| 组别 | 正确输入 | 独立引用 | 输入 token | 输出 token | 两轮请求总耗时 |
| --- | ---: | ---: | ---: | ---: | ---: |
| A 无卡片 | 3/6 | 0/2 | 55,142 | 114 | 9.065 秒 |
| B 可查卡片 | 4/6 | 0/2 | 58,121 | 114 | 10.055 秒 |

两组都未通过完整任务，且都超过每组 32,000 token 的事后比较阈值。一次查询后需再次提交源码，单次首轮输入已达 27,685 token。此结果不能证明节省时间或用量，也不能证明普遍收益。制卡另用 112,721 个输入 token 和 3,754 个输出 token。上述数字只计成功返回用量的请求。

**English summary.** This isolated evaluation prototype reports document checks separately from task outcomes. The WorkPanel tests use local fixtures. A separate DeepSeek V4.1 Flash API trial ran against the TinyXML2 C++ reference. Neither arm passed the full task or stayed within budget.
