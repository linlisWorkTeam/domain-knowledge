<!--
Copyright (c) 2026 linlisWorkTeam
SPDX-License-Identifier: MIT
文件功能：候选文件发现设计。
-->
# 候选文件发现设计

代码位置：[src/domain/sourceScan/SourceScan.ts](../../../../src/domain/sourceScan/SourceScan.ts)、[src/application/apps/KnowledgeDiscoveryApp.ts](../../../../src/application/apps/KnowledgeDiscoveryApp.ts)。


SourceScanner 实现 KnowledgeDiscoveryPort，只依赖最小 SourceKnowledgeReader 提供已入库正文摘要。scan 接收配置的扫描根和返回上限，输出 candidates、total、truncated；候选包含相对路径、SHA256、大小与修改时间。

扫描先将仓库根和请求根解析为真实路径，越出仓库返回 SOURCE_ROOT_DENIED；不存在的根跳过。递归跳过符号链接、忽略目录和文件，只选择 Markdown 文件。正文摘要已入库的文件不返回，候选按修改时间和路径排序后截断。

本模块是文件候选发现，不是语言分析、远程爬虫或 SearchAgent。发现不自动入库、评测或发布；Application 决定后续用例。文件系统读取在本次目录迁移中保留，接口不引用完整仓库实现。


文档关系：[设计目录](../../README.md)负责代码与设计定位；[开发指南](../../../Development.md)说明修改和交付步骤。


## 固定 Git 源码分析

RepositoryAnalysis 定义固定提交清单与模块候选。groupRepositoryModules 按同名源码/声明提出分组，仅生产源码参与默认选择，测试和示例分开保留。不支持语言、单文件超过1MiB或同名混合语言实现不默认选择；测试路径仅按名字匹配候选，不能自动成为可信门禁。

这一步尚未提取 AST、公开接口或真实编译依赖，不能把模块候选当作完整知识单元。C/C++ 头文件语言由扩展名与生产源码上下文推测，生成前仍需实际接口与构建验证。Git 分析固定到完整 commit，未提交改动可通过单独的本地目录冻结模式纳入。

## 模块预览

[RepositoryAnalysisService](../../../../src/application/services/RepositoryAnalysis.ts) 为固定源码清单生成 `module-discovery-v1` 预览工件。首版策略 `same-path-stem-v1` 按同目录同名源码及声明分组。预览工件通过 `manifestRef` 引用已有候选、源码路径和筛选原因。同一清单和策略版本产生相同预览引用，临时工具探测和检查时间不参与计算。

[WorkbenchProjects](../../../../src/application/services/WorkbenchProjects.ts) 在确认请求中校验固定版本、预览摘要及工件完整性，再复用现有模块校验和快照创建逻辑。确认后的模块身份来自所选定义。依赖图分组属于后续独立策略。机器契约见 [OpenSpec 模块发现](../../../../openspec/specs/module-discovery/spec.md)。
