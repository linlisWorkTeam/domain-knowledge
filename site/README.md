<!--
Copyright (c) 2026 linlisWorkTeam
SPDX-License-Identifier: MIT
文件功能：说明项目官网。
-->
# 项目官网

这里是 domain-knowledge 的 GitHub Pages 源码。它介绍 Knowledge Flywheel、LangGraph 执行层和知识治理层的边界，不读取本地 Registry，也不提供真实治理入口。`prototype/` 提供与后端隔离的示例交互。Agent 列表、节点状态和提示词配置属于本地 Console，不属于静态站点。

## 本地预览

在仓库根目录运行：

```bash
npm run site:serve
```

打开 <http://127.0.0.1:4175>。需要更换端口时设置 `WP_SITE_PORT`。

## 第一次体验与复验

仓库根目录的 `npm run site:serve` 使用 Node.js 24+ 内置模块，无需执行 `npm ci`。首页点“体验示例工作台”或直达 <http://127.0.0.1:4175/prototype/>。主线 Console 使用 4174，离线发行包 v0.2.0 默认使用 4310。预览只在本机监听。停止服务请按 Ctrl+C。

1. 在 domain-knowledge 中搜索“版本”，打开“知识版本快照”，点“文档历史”后选择“与上一版对比”。手机上按浏览器后退，检查“版本”结果列表，再前进回到原文。也可用阅读器左上角的返回按钮回到目录。桌面开启专注阅读后按 `/`，应聚焦搜索框并取消专注阅读。
2. 从“版本历史”选择旧快照。仅浏览时主版本不变。确认设为主版本，再选一个更新的版本，确认剪枝前核对列出的快照。
3. 关闭版本历史，点“重置示例”。取消应保留当前状态，确认后恢复该项目原有版本及文档目录。切换到 agent-runtime 可核对项目隔离。
4. 支持存储时，主版本、剪枝记录、近期文档与主题保存在当前浏览器。禁用存储时修改仅在当前页面有效。重置保留主题、另一示例项目及浏览器历史。搜索词会出现在网址中，请勿搜索私密信息。

## 文件

- `index.html`：语义结构、项目内容、版本更新和使用入口；
- `Styles.css`：深色/浅色主题、响应式布局和动效；
- `App.js`：主题、导航、飞轮阶段、快速入门页签和复制；
- `Mark.svg`、`SocialCard.svg`：站点图标和分享卡片；
- `ConsoleDev007Dev008.gif`：由真实 Console 与持久化接口数据录制的 DEV-007/008 操作动图；
- `ConsoleDev007Dev008Poster.webp`：为减少动态效果的访问者提供的静态替代图；
- `Release.json`：静态内容标识、对应产品基线提交和演示证据 Run，供部署验收读取；
- `DevServer.mjs`：无依赖的本地静态服务器。

页面使用相对资源路径，可以部署在 GitHub Pages 的 `/domain-knowledge/` 项目子路径下。没有 CDN、第三方字体、统计脚本或后端请求。

## 重录 Console 动图

在仓库根目录运行：

```bash
node scripts/CaptureConsoleDemo.mjs
```

脚本会启动真实的 `createKnowledgeServer`，在临时目录中通过正式 API 写入知识版本、评测证据、来源漂移和已验证的 Pi Agent 配置，并通过正式工作流观察器、治理命令和 SQLite 观测组件写入确定性验收事实，再用 Chromium 依次截取操作中心、知识血缘与差异、评测、来源、Agent 设置、治理指标和浅色主题。输出会覆盖 GIF 与静态替代图，临时数据库和来源目录在结束时删除。

这些素材展示的是已有 Preview 与确定性验收事实，不是当前 DSH 运行或真实模型效果证据。[DEV-019](../docs/Status.md) 已确认 DSH 角色运行方向；主线已切换到 DSH，旧截图只展示历史界面。

这些记录只用于复验数据链路，不代表外部生产表现。调用耗时、Token 和重试来自持久化验收事实；未配置可信模型定价时，估算成本保持显示为 `—`。

演示使用专用假密钥。录制前会检查所有密码输入框与可见文字，发现密钥值就直接失败；生成的公开资产不包含密钥。该脚本需要项目依赖已经安装，并需要 Playwright Chromium 可用。

## 发布

本目录是公开站点的唯一源码。根目录保留兼容分支/Jekyll 的薄入口，构建时嵌入本页，并把资源指向本目录；不要在根目录复制页面资产。`.github/workflows/Pages.yml` 仅允许从 Actions 页面手动运行，不随 main 推送自动部署。使用前先在 Settings → Pages 启用站点并选择 **GitHub Actions**；工作流会探测 Source，Actions 模式发布本目录，分支模式跳过。未启用 Pages 时，探测接口可能返回 404，需先完成配置。

仅在 Pages 已启用后才可使用公开地址。默认地址是 <https://linlisworkteam.github.io/domain-knowledge/>。若组织或仓库改名，要同步更新 `index.html` 中的 canonical、Open Graph URL 和文档里的访问地址。


## 小飞轮交互原型

官网“交互原型”入口及 `prototype/index.html` 可离线演示目录阅读、当前版本搜索、文档历史、示例差异、版本确认与流水线摘要。浏览器示例状态使用独立的 `flywheel-prototype-v1:*` 命名空间；不会调用正式 API，也不会修改仓库或正式版本。

视觉来源：[小飞轮 · 知识工作台](https://little-flywheel-workbench.icedblkamericano.chatgpt.site)。移植保留其原有交互，移除外部字体请求并增加同源 CSP。正式控制台的对应实现位于 `web/KnowledgeWorkspace.js` 与 `web/Workspace.css`；主分支没有知识库快照切换与剪枝接口，正式界面只展示真实卡片版本。
