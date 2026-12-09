<!--
Copyright (c) 2026 linlisWorkTeam
SPDX-License-Identifier: MIT
文件功能：记录模块发现的自动检查、基线差异及公开仓验收边界。
-->
# 模块发现验证记录

2026 年 12 月 8 日复测。受测代码包含固定版本的模块预览、项目快照确认和可选的 C/C++ 头文件依赖分组。运行环境为 Linux x86_64、Node.js 24.22.3、npm 11.19.1。公开仓语法检查使用 GCC 和 G++ 14.2.0。

| 角色 | 固定代码提交 |
| --- | --- |
| PR 基线 `main` | [`517bdf2392a17d6f40afc2c77a8676c78cb64d01`](https://github.com/linlisWorkTeam/domain-knowledge/commit/517bdf2392a17d6f40afc2c77a8676c78cb64d01) |
| 受测功能 | [`cd85d37775de99a02724b45af9c377bba98cd6c8`](https://github.com/linlisWorkTeam/domain-knowledge/commit/cd85d37775de99a02724b45af9c377bba98cd6c8) |

## 自动检查

| 验证项 | 结果 | 覆盖范围 |
| --- | --- | --- |
| TypeScript、仓库 Spec、OpenSpec 严格校验 | 通过 | 类型约束、仓库文档链接和追踪、模块发现行为规范 |
| 架构、依赖锁和相关集成测试 | 16/16 通过 | 固定 Git 对象与目录快照、策略绑定、确定性复现、超限拒绝和旧项目身份兼容 |
| Chromium 浏览器测试 | 4/4 通过（Playwright 1.55.1） | 默认项目入口、同名与实验策略切换、跨候选引用展示、冻结目录后保存和恢复、既有生成入口 |

依次运行以下命令。浏览器用例使用仓库 Playwright 配置。

```bash
npm run bootstrap:worktree:check
npm run typecheck
npm run validate:specs
OPENSPEC_TELEMETRY=0 npm exec --yes --package @fission-ai/openspec@2.3.0 -- \
  openspec validate module-discovery --type spec --strict
node --test --test-concurrency=1 \
  tests/contract/Architecture.test.ts tests/contract/DependencyLock.test.ts \
  tests/integration/RepositoryAnalysis.test.ts tests/integration/ProjectDirectoryReader.test.ts
npm run test:ui -- tests/e2e/WorkbenchEntry.spec.ts --workers=1
npm run test:ui -- tests/e2e/Console.spec.ts --grep '分析固定仓库并生成卡片' --workers=1
```

## 全量回归对照

在同一环境的两个独立 worktree 上各执行一轮 `npm test`。按测试用例全名比较失败项，保留同名用例的重复计数。

| 提交 | 总数 | 通过 | 失败 | 退出码 |
| --- | ---: | ---: | ---: | ---: |
| `517bdf2` | 741 | 680 | 61 | 1 |
| `cd85d37` | 744 | 683 | 61 | 1 |

功能提交比基线多通过 3 项测试。逐项比较结果为新增失败 0 项、仅基线失败 0 项。

两边排序后的失败用例名称摘要（SHA-256）均为 `55f134c54d5c8ff8544471ecd8b49376b07dc85578c081ceed8a94cb2005cb2e`。摘要使用排序后的用例全名，保留重复项。全量命令在此环境中以非零状态结束。在同一环境直接探测原生接口提取，返回 `PROJECT_RESOURCE_ISOLATION_UNAVAILABLE`。原生 C/C++ 验收仍需要具备资源隔离能力的环境。

在各自 worktree 中用 `npm run bootstrap:worktree` 准备独立依赖，再将 `npm test` 的标准输出与标准错误分别保存为 `main.log` 和 `feature.log`。使用同样的 Node.js 版本，以以下命令校验结果。

```bash
python3 - main.log feature.log <<'PY'
from collections import Counter
from hashlib import sha256
from pathlib import Path
import re
import sys

def failures(log):
    summary = Path(log).read_text(encoding="utf-8").split("✖ failing tests:", 1)[0]
    names = re.findall(r"^✖ (.+) \([0-9.]+ms\)$", summary, re.M)
    expected = re.search(r"^ℹ fail (\d+)$", summary, re.M)
    assert expected and len(names) == int(expected[1]), log
    print(log, sha256("\n".join(sorted(names)).encode()).hexdigest())
    return Counter(names)

baseline, feature = map(failures, sys.argv[1:])
print("新增失败", list((feature - baseline).elements()))
print("仅基线失败", list((baseline - feature).elements()))
assert feature == baseline
PY
```

## 公开仓对照

先预览固定版本的两个策略并确认代表模块，再将各自项目快照的源码和构建文件导出到独立目录。以下是代码实现阶段记录的实测结果。

| 样本 | 可选模块 | 跨模块引用 | 快照内语法检查 |
| --- | ---: | ---: | --- |
| zlib v1.3.2 | 43 → 24 | 49 → 19 | `gcc -std=c11 -fsyntax-only deflate.c` 在两种快照中都因缺少 `zutil.h` 返回 1。实验预览显示了这条引用。 |
| TinyXML2 11.0.0 | 3 → 1 | 2 → 0 | `g++ -std=c++17 -fsyntax-only tinyxml2.cpp` 在两种快照中都返回 0。实验候选还包含测试文件和示例。 |

对照记录了固定源码上的分组、候选快照和单文件语法结果。整体构建、原生评测及发布门禁需要独立验收。公开仓固定提交、父提交及候选复现结果见 [OpenSpec 公开仓验证](../../openspec/changes/archive/2026-12-08-add-include-graph-module-discovery/design.md#公开仓验证)。

### 传递头文件修复复测

在上述固定 Git 版本上，通过应用服务预览图候选、按预览摘要创建单模块快照，并用发布校验函数核对快照和候选清单。将 CAS 中的快照文件导出到独立目录后，zlib 的 deflate 快照以支持头文件带入 zconf.h、zlib.h 和 zutil.h，gcc -std=c11 -fsyntax-only deflate.c 返回 0。TinyXML2 的 tinyxml2.cpp 使用 g++ -std=c++17 -fsyntax-only 返回 0。此次检查覆盖材料准备与单文件语法；未运行模型生成或发布。
