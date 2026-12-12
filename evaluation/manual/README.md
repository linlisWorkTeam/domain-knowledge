# TinyXML2 手动验收（Linux / WSL2）

本目录有两种执行路径。WorkPanel 用原生 Codex。另一条直接调用 [OpenCode Go](https://opencode.ai/docs/console/go/)，用于 DeepSeek V4.1 Flash，两者的时间和用量分开报告。单题 A/B 和[隐藏迁移消融](#隐藏迁移消融)各有独立协议。

## WorkPanel 与 Codex

这个入口不接 CI，不发布知识，不使用 API Key。普通 Windows 原生终端只能预检 Codex CLI，不能运行这个 WorkPanel Lab；请在 **WSL2 的 Ubuntu 或普通 Linux** 中完成下列命令。建议将三个 checkout 和输出目录都放在 Linux 的 `$HOME`，不要放到 `/mnt/c`。需要 Git、Node.js 24、仓库锁定依赖、C++17 编译器和可用的 Linux user namespace / bubblewrap。WorkPanel 源码需要按其 [本机运行文档](https://github.com/linlisWorkTeam/ohMyWorkPanel/pull/27) 完成 pnpm Web 构建和 Rust 服务构建。

- 固定上游 `leethomason/tinyxml2@8224e427b655b83dae5e2298f1e6919523a78737`，只做 `XMLUtil::ToBool`。
- 真实生成沿用 Domain Knowledge 的 Workbench GENERATE、DocGen outline/body、CAS 与 INDEX。只替换实验模型端口和这个已冻结头文件的单声明提取，不是完整原生 Clang/生产发布验收。
- 生成模块只读固定源码和对应的 DocGen 材料，不读题目或裁判。仅在候选经过原有质量判定及索引后执行对照。A/B 固定次序、同一题面/源码/模型/工具、独立 WorkPanel 群、会话和隔离目录；两边均可按需查找，只有 B 可获得摘要匹配的索引候选。六个输出由独立 C++ oracle 评分。
- 默认及 `--help` 不调用模型。`--oracle-only`、`--doctor` 也不调用模型。只有显式 `--native-run` 才使用现有 **ChatGPT 登录的常规 Codex 用量**；最多一次文档的 outline/body 和一对配对，不重试、不降级。配置名不当作实际观测；缺真实用量为 null，32,000 是事后比较阈值，不承诺服务端硬截断。目前真实生成与 A/B **仍未验证完成**。

## 先做不消耗模型的验收

从本仓库（包含此变更）的根目录执行。`TINYXML2` 和 `WORKPANEL` 均是 Linux 下的绝对 checkout 路径。

```sh
npm run bootstrap:worktree:check || npm run bootstrap:worktree
TINYXML2="$HOME/tinyxml2"
git clone https://github.com/leethomason/tinyxml2.git "$TINYXML2"  # 已存在则跳过
git -C "$TINYXML2" checkout --detach 8224e427b655b83dae5e2298f1e6919523a78737
node evaluation/manual/Tinyxml2.mjs --oracle-only --tinyxml2 "$TINYXML2"
```

WorkPanel checkout 应包含 [#27](https://github.com/linlisWorkTeam/ohMyWorkPanel/pull/27) 的评测桥；若该 PR 尚未合入，从 PR head 检出，不要用普通 main 顶替：

```sh
WORKPANEL="$HOME/ohMyWorkPanel-eval"
git clone https://github.com/linlisWorkTeam/ohMyWorkPanel.git "$WORKPANEL"  # 已存在则跳过
git -C "$WORKPANEL" fetch origin pull/27/head
git -C "$WORKPANEL" switch --detach FETCH_HEAD
(cd "$WORKPANEL" && pnpm install --frozen-lockfile && pnpm run build:web &&
  cd src-tauri && cargo build --locked --no-default-features --bin ohmyworkpanel-server)
WORKPANEL_SHA256=$(sha256sum "$WORKPANEL/src-tauri/target/debug/ohmyworkpanel-server" | cut -d ' ' -f 1)
```

使用 **同一个 WSL2/Linux 环境** 中官方 Codex CLI **0.177.1** 和正常 ChatGPT 登录。`CODEX_ELF` 必须指向发行包的 Linux 原生二进制（不是 Windows `.exe` 或 npm 的 JavaScript 包装脚本）。npm 全局安装在 x64 Linux 上可用下列命令定位原生文件，找不到请用官方发行包的绝对路径：

```sh
find "$(npm root -g)/@openai/codex" -type f -path '*/vendor/x86_64-unknown-linux-musl/bin/codex' -print
CODEX_ELF='<上一步返回的 Linux 原生 codex 绝对路径>'
NODE_USE_ENV_PROXY=0 node evaluation/manual/Tinyxml2.mjs --doctor --tinyxml2 "$TINYXML2" \
  --workpanel "$WORKPANEL" --workpanel-sha256 "$WORKPANEL_SHA256" --codex "$CODEX_ELF"
```

Doctor 只验证源码/二进制摘要、已有 ChatGPT 登录状态、目录读写权限和 Linux 基础能力，并在环回地址启动独立 WorkPanel Lab、验证临时身份后关闭，不派发任务。`PASS` 不证明账号可执行指定模型或 WorkPanel 能通过真实第一条请求。`CODEX_STATE_NOT_WRITABLE` 表示当前 Linux 运行环境不可用；请用本机正常可写安装，不要复制登录文件、转发令牌或改成 API Key。

## 明确愿意使用常规用量后，再手动运行

```sh
OUT="$HOME/tinyxml2-native-$(date +%Y%m%d-%H%M%S)"  # 必须不存在
NODE_USE_ENV_PROXY=0 node evaluation/manual/Tinyxml2.mjs --native-run --tinyxml2 "$TINYXML2" \
  --workpanel "$WORKPANEL" --workpanel-sha256 "$WORKPANEL_SHA256" --codex "$CODEX_ELF" --out "$OUT"
```

首个预检或初始化失败即停止。WorkPanel Lab 在开始消耗模型配额前完成启动和验证；若固定端口 17466 已被占用，请先检查本机服务，不要连接或接管占用者。失败请先看 `generation/generation-codex-audit.jsonl` 的脱敏状态，不要直接重跑。完整配对后看 `summary.json`；原生运行、排队和派发往返分别记录。输出仅本地；不要公开上传数据库、会话、系统环境值或跟踪文件。成功的单个配对只说明这一用例能跑通，不足以证明产品普遍收益。

## OpenCode Go 与 DeepSeek V4.1 Flash

在独立 Linux 目录完成上面的依赖检查和 `--oracle-only`，核对源码版本与六项参考结果。此路径无需 WorkPanel 或 Codex 登录。默认只显示用法。明确同意消耗 Go 用量后，在 Bash 中使用隐藏输入向独立进程传入一次性密钥。不要将密钥写入命令行、配置文件或仓库。

```bash
(
  set +x
  read -rs -p 'OpenCode Go key ' go_key || exit 1
  printf '\n'
  printf '%s' "$go_key" | node evaluation/manual/Tinyxml2Go.mjs --run \
    --tinyxml2 "$TINYXML2" --out "$HOME/tinyxml2-go-$(date +%Y%m%d-%H%M%S)"
)
```

- 模型固定为 `deepseek-v4.1-flash`。生成最多请求一次概要和一次正文。复用 Workbench 的 GENERATE、质量判定、INDEX 与候选摘要校验，题目及 C++ 裁判在生成完成后才加载。
- 两组各用独立对话历史，按 A、B 顺序提交相同题面、源码和只读工具定义。每组限时 120 秒，最多查阅一次，只有 B 主动查阅才收到卡片。每组最多两次 HTTP 请求。没有自动重试或备用模型。
- `summary.json` 记录 API 墙钟时间、工具请求、实际打开、分次用量及累计用量，不包含 WorkPanel 排队或 TaskRun 时间。未知用量为 null。32,000 token 是事后比较阈值。六项布尔结果与两处独立代码引用均正确且两组都在预算内，才比较开销。单题不证明普遍收益。
- 保留本地脱敏摘要。失败先检查目录内的阶段记录，不要把原始输出、运行数据库或密钥提交到仓库。

## 隐藏迁移消融

先读[预登记协议](blind/Protocol.md)。在 Node 24 上运行 `node --test evaluation/manual/blind/Blind.test.mjs` 不访问服务。未明确加 `--run` 不消耗模型。交接材料仅存放在批准的实验目录内，复验已经公开的题库不能作下一次盲测。

### 出题与封存

1. 实验组织者先封存公开材料。私有目录 `$PRIVATE` 放上游 Git 原始字节的 tinyxml2.cpp 和 tinyxml2.h、已核对摘要的 Tinyxml2Card.md 和 External.md，以及旧开发集 Sets.json。三份历史材料由实验归档提供，不能用新生成文件替代。运行 `node evaluation/manual/blind/Public.mjs "$PRIVATE"`，核对协议中的公开摘要。
2. 给隔离出题者的材料限于固定上游、接口、输入域和数据格式。Families.json 为数组，每个元素包含英文小驼峰 name、带行号区间的 source、说明来源的 basis 和字符串数组的数组 axes。每族用片段的笛卡尔积产生 40 至 3,000 个非空串，全池至多 15,000 个，不得重复。每族过滤后至少保留一项。出题者不得获得旧题、实验材料或组别结果。单独复核依据，保存被拒整版及原因。
3. 在 Origin.json 记录 commit、planSha、setterSha、author、isolation 和 priorAccess。后者必须为 false，摘要按 Node `JSON.stringify` 的 UTF-8 字节取 SHA-256，字段顺序保留。声明和文件摘要不能验证人员身份，需另审隔离记录。下列第一步生成 Lock.json，先独立记录输出摘要，再执行一次抽取。不要将预期值、候选或种子发给模型。

```sh
B=evaluation/manual/blind
node "$B/Seal.mjs" lock "$PRIVATE"
# 公开 Lock 摘要后，将其填入 LOCK_SHA
node "$B/Seal.mjs" draw "$PRIVATE" "$LOCK_SHA"
node "$B/Seal.mjs" verify "$PRIVATE" "$TICKET_SHA"
```

判分机使用 g++ 或 Windows 的 VS x64 Native Tools 命令环境。每次复核都在新目录重新编译上游及 Reference.cpp。Draw.json 一次写入，Seal.json 包含来源锁、双初值结果和反证。任何错误实现通过全套即停止。只有预检通过后才有 Ticket.json，单独记录其摘要 TICKET_SHA。此机制防范误用和可复核的篡改，无法排除控制全部机器的人伪造回执。

### 请求与验收

独立 Linux 请求环境只复制 `manual/Tinyxml2Inputs.mjs`、`manual/blind/Public.mjs`、`manual/blind/Run.mjs` 并保持相对路径。另建只含上述两个上游文件、两个公开 Markdown 和 Ticket.json 的新目录 `$PUBLIC`。禁止挂载私有目录、原项目或判分器。核对公开目录和独立渠道保存的票据摘要后在 Bash 执行。

```bash
(
  set +x
  read -rs -p 'OpenCode Go key ' go_key || exit 1
  printf '\n'
  printf '%s' "$go_key" | node manual/blind/Run.mjs --run "$PUBLIC" "$TICKET_SHA"
)
```

独立记录终端输出的 Receipt 摘要。把 answers 目录传回判分机的私有目录。保留所有开始记录、失败和原始回答。全批中断、错绑或篡改均不得补答。以下命令重新核验输入及回执，生成只写一次的 Scores.json。重放时使用没有 Scores.json 的归档副本。

```sh
node "$B/Score.mjs" "$PRIVATE" "$TICKET_SHA" "$RECEIPT_SHA"
```

查看 statusCounts、valid 和每份回答的 score.status 后再看分组。无有效回答时不提供因素效应。分类器只解释有序正则及显式输出，不能运行任意脚本。V 是固定练习上的验证工具观测，没有请求隐藏输入的接口。模型会话与本地复算分别留痕，不把这些观察计入 WorkPanel 验收。
