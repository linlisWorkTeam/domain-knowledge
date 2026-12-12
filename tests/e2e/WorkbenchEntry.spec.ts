/**
 * Copyright (c) 2026 linlisWorkTeam
 * SPDX-License-Identifier: MIT
 * 文件功能：验证工作台初始任务入口、前置状态及桌面和窄屏布局。
 */
import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStageTask, type StageInput } from '../../src/domain/workbench/StageTask.ts';
import { createPipeline } from '../../src/domain/workbench/WorkbenchPipeline.ts';
import { createKnowledgeServer } from '../../src/interfaces/runner/Server.ts';
import { INCLUDE_GRAPH_STRATEGY } from '../../src/domain/sourceScan/ModuleDiscovery.ts';

test('project selector owns repository inputs and overview retains historical health', async ({ page }) => {
  const root = mkdtempSync(join(tmpdir(), 'workbench-entry-browser-'));
  const instance = createKnowledgeServer({ runtimeDir: root, anonymousAccess: true });
  instance.server.listen(0, '127.0.0.1'); await once(instance.server, 'listening');
  const address = instance.server.address(); if (!address || typeof address === 'string') throw new Error('TEST_SERVER_ADDRESS_INVALID');
  try {
    await page.goto(`http://127.0.0.1:${address.port}`);
    await expect(page.getByRole('heading', { name: '历史运行与知识健康' })).toBeVisible();
    await expect(page.locator('[data-repository-form]')).toHaveCount(0);
    await expect(page.getByRole('button', { name: '一键执行全部', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: '选择项目', exact: true }).click();
    await expect(page.getByRole('heading', { name: '项目设置', exact: true })).toBeVisible();
    await expect(page.getByRole('list', { name: '知识任务的五个阶段' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '一键执行全部', exact: true })).toHaveCount(0);
    await expect(page.locator('[data-generation-panel]')).toHaveCount(0);
    await expect(page.getByText('分析结果', { exact: true })).toHaveCount(0);
    const revision = page.getByLabel('Git 版本（可选）', { exact: true });
    await expect(revision).toBeEditable();
    await expect(revision).toHaveValue('');
    expect(instance.composition.apps.workbenchStages.store.list()).toHaveLength(0);
    const input = page.getByLabel('本地代码目录', { exact: true });
    await input.fill('/tmp/example-repository');
    await expect(page.getByRole('button', { name: '读取目录', exact: true })).toBeEnabled();
    await page.screenshot({ path: test.info().outputPath('workbench-entry-desktop.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    const analyze = page.getByRole('button', { name: '读取目录', exact: true });
    await analyze.scrollIntoViewIfNeeded(); await expect(analyze).toBeInViewport();
    await input.focus(); await expect(input).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: test.info().outputPath('workbench-entry-narrow.png'), fullPage: true });
    await expect(page.locator('#primary-nav')).toBeVisible();
    await page.getByRole('button', { name: '知识库', exact: true }).click();
    await page.setViewportSize({ width: 1363, height: 936 });
    await expect(page.getByRole('button', { name: 'Agent 设置', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Agent 设置', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Agent 设置', exact: true })).toBeVisible();
  } finally {
    instance.server.closeAllConnections();
    await new Promise<void>(resolve => instance.server.close(() => resolve()));
    rmSync(root, { recursive: true, force: true });
  }
});

test('project settings previews and confirms a dependency group from a frozen directory', async ({ page }) => {
  const root = mkdtempSync(join(tmpdir(), 'graph-browser-'));
  const repository = join(root, 'source'); mkdirSync(repository);
  writeFileSync(join(repository, 'parse.c'), '#include "helper.h"\n');
  writeFileSync(join(repository, 'helper.h'), 'int helper(void);\n');
  writeFileSync(join(repository, 'helper.c'), '#include "helper.h"\n');
  writeFileSync(join(repository, 'convert.cpp'), '#include "helper.h"\n');
  const instance = createKnowledgeServer({ runtimeDir: join(root, 'runtime'), anonymousAccess: true });
  instance.server.listen(0, '127.0.0.1'); await once(instance.server, 'listening');
  const address = instance.server.address();
  if (!address || typeof address === 'string') throw new Error('TEST_SERVER_ADDRESS_INVALID');
  try {
    await page.goto(`http://127.0.0.1:${address.port}`);
    await page.getByRole('button', { name: '选择项目', exact: true }).click();
    await page.getByLabel('本地代码目录', { exact: true }).fill(repository);
    const strategy = page.getByRole('combobox', { name: '模块分组策略', exact: true });
    await expect(strategy).toHaveValue('same-path-stem-v1');
    await page.getByRole('button', { name: '读取目录', exact: true }).click();
    await expect(page.locator('[data-project-module]')).toHaveCount(3);
    await strategy.selectOption(INCLUDE_GRAPH_STRATEGY);
    await expect(page.locator('[data-repository-notice]')).toContainText('重新读取目录');
    await expect(page.locator('[data-project-form]')).toHaveCount(0);
    const analyzed = page.waitForResponse(response => response.url().endsWith('/api/v1/repository-analyses'));
    await page.getByRole('button', { name: '读取目录', exact: true }).click();
    const preview = await (await analyzed).json();
    await expect(page.locator('[data-module-graph]')).toContainText('跨模块引用 2 → 1');
    await expect(page.locator('[data-project-module]')).toHaveCount(2);
    const convert = page.locator('[data-project-module][value="convert"]');
    await expect(convert.locator('xpath=../..')).toContainText('引用其他候选中的 1 个文件，包括 helper.h');
    await convert.uncheck();
    writeFileSync(join(repository, 'parse.c'), '/* edited after preview */');
    const saved = page.waitForResponse(response => response.url().endsWith('/api/v1/projects') && response.request().method() === 'POST');
    await page.getByRole('button', { name: '保存项目输入', exact: true }).click();
    const confirmation = await saved;
    expect(confirmation.request().postDataJSON()).toMatchObject({
      revision: preview.commit, modulePreviewId: preview.moduleDiscovery.previewRef.artifactId, moduleStrategy: INCLUDE_GRAPH_STRATEGY,
    });
    expect(confirmation.status()).toBe(200);
    const project = await confirmation.json();
    expect(project.modules[0].sourcePaths).toEqual(['helper.c', 'helper.h', 'parse.c']);
    expect(project.commit).toBe(preview.commit);
    const source = project.sourceFiles.find((file: { path: string }) => file.path === 'parse.c');
    expect(Buffer.from(await instance.composition.artifacts.get(source.ref)).toString()).toBe('#include "helper.h"\n');
  } finally {
    instance.server.closeAllConnections();
    await new Promise<void>(resolve => instance.server.close(() => resolve()));
    rmSync(root, { recursive: true, force: true });
  }
});


test('project inputs only save the Git commit from the current preview', async ({ page }) => {
  const root = mkdtempSync(join(tmpdir(), 'project-revision-browser-'));
  const repository = join(root, 'source');
  mkdirSync(repository);
  const git = (...args: string[]) => execFileSync('git', [
    '-c', 'user.name=Test', '-c', 'user.email=test@example.test', ...args,
  ], { cwd: repository, encoding: 'utf8' }).trim();
  const instance = createKnowledgeServer({ runtimeDir: join(root, 'runtime'), anonymousAccess: true });
  try {
    git('init', '-q');
    writeFileSync(join(repository, 'parse.c'), 'int parse(void) { return 1; }');
    git('add', 'parse.c');
    git('commit', '-qm', 'First version');
    const first = git('rev-parse', 'HEAD');
    writeFileSync(join(repository, 'parse.c'), 'int parse(void) { return 2; }');
    git('commit', '-qam', 'Second version');
    const second = git('rev-parse', 'HEAD');

    instance.server.listen(0, '127.0.0.1');
    await once(instance.server, 'listening');
    const address = instance.server.address();
    if (!address || typeof address === 'string') throw new Error('TEST_SERVER_ADDRESS_INVALID');
    await page.goto(`http://127.0.0.1:${address.port}`);
    await page.getByRole('button', { name: '选择项目', exact: true }).click();
    const directory = page.getByLabel('本地代码目录', { exact: true });
    const revision = page.getByLabel('Git 版本（可选）', { exact: true });
    const read = page.getByRole('button', { name: '读取目录', exact: true });
    const save = page.getByRole('button', { name: '保存项目输入', exact: true });
    await directory.fill(repository);
    await revision.fill(first);
    const preview = page.waitForResponse(response => response.url().endsWith('/api/v1/repository-analyses'));
    await read.click();
    expect((await (await preview).json()).commit).toBe(first);
    await expect(save).toBeEnabled();
    await revision.fill('HEAD');
    await expect(save).toHaveCount(0);
    await read.click();
    await expect(save).toBeEnabled();
    await directory.fill(root);
    await expect(save).toHaveCount(0);
    await directory.fill(repository);
    await page.getByRole('combobox', { name: '模块分组策略', exact: true }).selectOption(INCLUDE_GRAPH_STRATEGY);
    const analyzed = page.waitForResponse(response => response.url().endsWith('/api/v1/repository-analyses'));
    await read.click();
    const target = await (await analyzed).json();
    expect(target.commit).toBe(second);
    expect(target.moduleDiscovery.strategy).toBe(INCLUDE_GRAPH_STRATEGY);
    await expect(save).toBeEnabled();

    // HEAD 移动后，保存仍须使用预览解析出的提交。
    git('commit', '--allow-empty', '-qm', 'Advance HEAD');
    const confirmation = page.waitForRequest(request => request.method() === 'POST' && request.url().endsWith('/api/v1/projects'));
    await save.click();
    expect((await confirmation).postDataJSON()).toMatchObject({
      revision: second, moduleStrategy: INCLUDE_GRAPH_STRATEGY, modulePreviewId: target.moduleDiscovery.previewRef.artifactId,
    });
    await expect(page.locator('[data-project-summary]')).toContainText('已保存 1 个模块');
    const saved = instance.composition.apps.workbenchProjects.store.list();
    expect(saved.map(snapshot => snapshot.commit)).toEqual([second]);
    await page.locator('[data-page="runs"]').click();
    await page.locator('[data-stage-operations]').click();
    await expect(page.locator('[data-generation-base]')).toBeEditable();
  } finally {
    instance.server.closeAllConnections();
    await new Promise<void>(resolve => instance.server.close(() => resolve()));
    rmSync(root, { recursive: true, force: true });
  }
});

test('project folder module saves through HTTP and restores selected project after reload', async ({ page }) => {
  const root = mkdtempSync(join(tmpdir(), 'project-module-browser-'));
  const repository = join(root, 'source'); mkdirSync(repository); mkdirSync(join(repository, 'core'));
  writeFileSync(join(repository, 'core', 'parse.c'), 'int parse(void) { return 1; }');
  writeFileSync(join(repository, 'README.md'), 'Local project without Git.');
  for (let index = 0; index < 200; index++) {
    writeFileSync(join(repository, `extra-${index}.c`), 'int stub(void);');
  }
  const instance = createKnowledgeServer({ runtimeDir: join(root, 'runtime'), anonymousAccess: true });
  instance.server.listen(0, '127.0.0.1'); await once(instance.server, 'listening');
  const address = instance.server.address(); if (!address || typeof address === 'string') throw new Error('TEST_SERVER_ADDRESS_INVALID');
  try {
    await page.goto(`http://127.0.0.1:${address.port}`);
    await page.getByRole('button', { name: '选择项目', exact: true }).click();
    await page.getByLabel('本地代码目录', { exact: true }).fill(repository);
    const analyzed = page.waitForResponse(response => response.url().endsWith('/api/v1/repository-analyses'));
    await page.getByRole('button', { name: '读取目录', exact: true }).click();
    const response = await analyzed;
    expect(response.request().postDataJSON().revision).toBe('WORKTREE');
    const preview = await response.json();
    await expect(page.locator('[data-repository-result]')).toContainText('同一目录下同名的源码和声明');
    await expect(page.locator('[data-repository-result] code').first()).toHaveAttribute('title', preview.commit);
    await page.getByRole('button', { name: '添加模块', exact: true }).click();
    await page.getByRole('button', { name: '恢复默认模块', exact: true }).click();
    await expect(page.locator('[data-project-module]:checked')).toHaveCount(200);
    await expect(page.locator('[data-build-scope] option')).toHaveCount(201);
    await page.getByLabel('模块文件夹', { exact: true }).selectOption('core');
    await page.getByLabel('模块名称', { exact: true }).fill('parser-core');
    await page.getByRole('button', { name: '添加模块', exact: true }).click();
    await expect(page.locator('[data-project-module]')).toHaveCount(1);
    await expect(page.locator('[data-project-module]')).toHaveValue('parser-core');
    const savedResponse = page.waitForResponse(response => response.url().endsWith('/api/v1/projects') && response.request().method() === 'POST');
    await page.getByRole('button', { name: '保存项目输入', exact: true }).click();
    expect((await savedResponse).request().postDataJSON()).toMatchObject({
      revision: preview.commit, modulePreviewId: preview.moduleDiscovery.previewRef.artifactId,
    });
    await expect(page.locator('[data-project-summary]')).toContainText('已保存 1 个模块');
    const saved = instance.composition.apps.workbenchProjects.store.list()[0]!;
    expect(saved.commit).toMatch(/^directory:[a-f0-9]{64}$/);
    expect(saved.moduleDefinitions).toEqual([{ moduleId: 'parser-core', directories: ['core'] }]);
    expect(saved.modules[0]!.sourcePaths).toEqual(['core/parse.c']);
    await expect(page.locator('#selected-project-name')).toHaveText('source');
    await page.reload();
    await expect(page.locator('#selected-project-name')).toHaveText('source');
    await expect(page.locator('[data-repository-form]')).toHaveCount(0);
    await page.getByRole('button', { name: '＋ 新建批次', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '新建模块批次' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel('批次所属模块', { exact: true })).toHaveValue('parser-core');
    await expect(dialog.locator('[data-frequency]')).toBeHidden();
    await dialog.locator('summary', { hasText: '固定测试' }).click();
    await dialog.locator('[name=fixedSuite]').setInputFiles({ name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from('{}') });
    await expect(dialog.getByRole('button', { name: '创建批次', exact: true })).toBeDisabled();
    await expect(dialog.locator('[data-fixed-suite-status]')).toContainText('文件无效');
    await dialog.locator('[name=fixedSuite]').setInputFiles({ name: 'fixed.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ schemaVersion: 'native-cases-v1', cases: [{ caseId: 'fixed', description: 'fixed parse', sections: ['接口'], variables: [{ name: 'result', type: 'int' }], calls: [{ function: 'parse', arguments: [], result: 'result' }], observations: [{ name: 'result', kind: 'integer', read: { variable: 'result' } }], expected: { result: '1' } }] })) });
    await expect(dialog.locator('[data-fixed-suite-status]')).toContainText('1 条固定用例');
    await dialog.locator('summary', { hasText: '接口范围' }).click();
    await dialog.getByLabel('接口入口路径', { exact: true }).fill('core/parse.c');
    await dialog.locator('summary', { hasText: '外部材料' }).click();
    await dialog.getByRole('button', { name: '刷新材料', exact: true }).click();
    await expect(dialog.locator('[data-batch-material-options]')).toContainText('暂无材料快照');
    await dialog.getByRole('button', { name: '创建批次', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('.batch-detail h2')).toHaveText(/^parser-core-\d{8}-1$/);
    await expect(page.locator('[name=repositoryRoot]')).toHaveCount(0);
    const batch = instance.composition.apps.workbenchBatches.store.list()[0]!;
    expect(batch.status).toBe('READY'); expect(batch.moduleId).toBe('parser-core');
    expect(batch.execution?.scope.entryPath).toBe('core/parse.c');
    expect(batch.execution?.fixedSuite?.cases[0]?.expected).toEqual({ result: '1' });
    await expect(page.locator('.batch-detail')).toContainText('固定测试 1 条 · 外部材料 0 份');
    await page.locator('.batch-detail summary', { hasText: '冻结输入' }).click();
    await expect(page.locator('.batch-detail')).toContainText('core/parse.c');
    const downloaded = page.waitForEvent('download');
    await page.getByRole('button', { name: '下载固定测试', exact: true }).click();
    expect((await downloaded).suggestedFilename()).toBe(`${batch.batchId}.fixed.json`);

    await page.getByRole('button', { name: '新建批次', exact: true }).click();
    await dialog.getByLabel('是否自动运行', { exact: true }).selectOption('yes');
    await expect(dialog.locator('[data-frequency]')).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(dialog.getByRole('button', { name: '创建批次', exact: true })).toBeInViewport();
    await dialog.getByRole('button', { name: '取消', exact: true }).click();
    expect(instance.composition.apps.workbenchBatches.store.list()).toHaveLength(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(instance.composition.apps.workbenchStages.store.list()).toHaveLength(0);
    const pipelines = instance.composition.apps.workbenchPipelines, stages = instance.composition.apps.workbenchStages.store;
    const originalStart = pipelines.start;
    let taskLease: ReturnType<typeof stages.claim>, pipelineLease: ReturnType<typeof pipelines.dependencies.store.claim> | undefined;
    pipelines.start = async (snapshotId, _scopes, _materials, _fixed, executionKey) => {
      const input: StageInput = { projectId: saved.projectId, stage: 'GENERATE', sourceRevision: saved.commit, sourceDigest: saved.sourceDigest,
        configurationDigest: 'browser-controlled', cardVersionIds: [], parameters: { snapshotId, executionKey: executionKey! } };
      const task = stages.insert(createStageTask(input, {}, new Date().toISOString())); taskLease = stages.claim(task.taskId);
      stages.event(task.taskId, taskLease!.leaseId, 'SOURCE_ANALYZED', { message: '已读取固定模块范围' });
      const pipeline = pipelines.dependencies.store.insert(createPipeline(input, new Date().toISOString(), 'browser-controlled'));
      pipelineLease = pipelines.dependencies.store.claim(pipeline.pipelineId); return pipelineLease!.value;
    };
    try {
      await page.getByRole('button', { name: '新增轮次', exact: true }).click();
      await expect(page.getByRole('button', { name: '第 1 轮', exact: true })).toBeVisible();
      await expect(page.locator('.batch-mini-graph')).not.toHaveAttribute('open', '');
      await page.locator('.batch-mini-graph > summary').click();
      await expect(page.locator('.batch-mini-graph .node-running')).toHaveCount(1);
      await page.locator('[data-batch-node]').first().click();
      await expect(page.locator('[data-batch-log]')).toHaveAttribute('open', '');
      await expect(page.locator('[data-batch-log]')).toContainText('开始执行');
      await expect(page.locator('[data-batch-log] .node-execution-log')).toContainText('过程说明');
      await expect(page.locator('[data-batch-log]')).toContainText('已读取固定模块范围');
      stages.finish(taskLease!.task.taskId, taskLease!.leaseId, 'SUCCEEDED', { artifactRefs: [], summary: { cards: [] } }, null);
      pipelineLease!.value.status = 'PAUSED'; pipelineLease!.value.reasonCode = 'PIPELINE_SOURCE_UNRESOLVED';
      pipelines.dependencies.store.save(pipelineLease!.value, pipelineLease!.leaseId, true);
      await expect(page.locator('.batch-detail')).toContainText('来源证据仍有未解决项', { timeout: 12_000 });
      await expect(page.locator('.batch-detail').getByText('PIPELINE_SOURCE_UNRESOLVED', { exact: true })).not.toBeVisible();
      await page.locator('.batch-detail').getByText('原始原因代码', { exact: true }).click();
      await expect(page.locator('.batch-detail').getByText('PIPELINE_SOURCE_UNRESOLVED', { exact: true })).toBeVisible();
      await expect(page.locator('.batch-mini-graph .node-running')).toHaveCount(0);
      await expect(page.locator('[data-batch-log]')).toHaveAttribute('open', '');
      await expect(page.locator('[data-batch-log] > summary')).toContainText('结束时间');
      await page.locator('[data-batch-filter=attention]').click();
      await expect(page.locator('[data-module-batch-id]')).toHaveCount(1);
      await page.locator('[data-batch-filter=verified]').click();
      await expect(page.locator('[data-module-batch-id]')).toHaveCount(0);
      expect(stages.get(taskLease!.task.taskId)!.usage.modelCalls).toBe(0);
    } finally {
      pipelines.start = originalStart;
      if (pipelineLease && ['PENDING', 'RUNNING'].includes(pipelines.get(pipelineLease.value.pipelineId).status)) {
        pipelineLease.value.status = 'PAUSED'; pipelines.dependencies.store.save(pipelineLease.value, pipelineLease.leaseId, true);
      }
    }

  } finally {
    instance.server.closeAllConnections();
    await new Promise<void>(resolve => instance.server.close(() => resolve()));
    rmSync(root, { recursive: true, force: true });
  }
});

