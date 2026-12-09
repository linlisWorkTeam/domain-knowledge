## Why

同目录同名适合作为默认模块划分，但跨文件的 C/C++ 依赖很难从文件名识别。提供一个基于固定源码的可选分组方式，便于比较候选范围并决定是否交给知识飞轮。

## What Changes

- 在现有模块预览中加入实验性的 C/C++ 头文件依赖分组。读取固定版本内可解析到相邻文件的带引号 include，采用确定性的 Louvain 投影归组。
- 展示依赖边数和默认分组到实验分组的变化。保存项目输入时，确认绑定同一策略、候选范围和源码版本。
- 用公开 C/C++ 仓库记录模块范围、跨模块边和相邻版本稳定性。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `module-discovery`：允许显式选择依赖图策略，并在创建项目时核对候选所属策略。

## Impact

涉及源码分析、项目快照确认、HTTP API、Console 和相关文档。实验使用固定版本的 Graphology Louvain 依赖。默认分组策略和已有快照保持兼容。
