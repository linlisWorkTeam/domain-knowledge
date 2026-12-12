/**
 * Copyright (c) 2026 linlisWorkTeam
 * SPDX-License-Identifier: MIT
 * 文件功能：验证真实固定 Git 提交、目录边界、取消及仓库分析 HTTP 入口。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { GitRepositoryAnalyzer } from '../../src/infrastructure/source/GitRepositoryAnalyzer.ts';
import { IncludeGraphDiscovery } from '../../src/infrastructure/source/IncludeGraphDiscovery.ts';
import { INCLUDE_GRAPH_STRATEGY } from '../../src/domain/sourceScan/ModuleDiscovery.ts';
import { groupRepositoryModules, type RepositoryFile } from '../../src/domain/sourceScan/RepositoryAnalysis.ts';
import { createKnowledgeServer } from '../../src/interfaces/runner/Server.ts';
import { createComposition } from '../../src/interfaces/runner/Composition.ts';

function repository() {
  const root = mkdtempSync(join(tmpdir(), 'repository-analysis-'));
  const git = (args: string[]) => execFileSync('git', ['-c', 'user.name=Analysis Test', '-c', 'user.email=analysis@example.test', ...args], {
    cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' },
  }).trim();
  git(['init', '-q']); mkdirSync(join(root, 'tests'));
  writeFileSync(join(root, 'parser.c'), 'int parse(void) { return 1; }\n');
  writeFileSync(join(root, 'parser.h'), 'int parse(void);\n');
  writeFileSync(join(root, 'tests', 'parser_test.c'), '/* fixed reference test */\n');
  writeFileSync(join(root, 'convert.cpp'), 'int convert() { return 2; }\n');
  writeFileSync(join(root, 'other.py'), 'print("unsupported")\n');
  writeFileSync(join(root, 'Makefile'), 'all:\n\tcc -c parser.c\n');
  writeFileSync(join(root, 'compile_commands.json'), JSON.stringify([{ directory: root, file: 'parser.c', arguments: ['gcc', '-std=c17', '-I.', '-DFEATURE=1', '-c', 'parser.c'] }]));
  symlinkSync('/etc/passwd', join(root, 'outside.h'));
  git(['add', '.']); git(['commit', '-qm', 'Pinned input']);
  return { root, commit: git(['rev-parse', 'HEAD']), git };
}

test('analysis pins Git objects and does not read dirty source, test bodies or symlink targets', async () => {
  const fixture = repository(); const analyzer = new GitRepositoryAnalyzer([fixture.root], fixture.root);
  try {
    const first = await analyzer.analyze(fixture.root);
    writeFileSync(join(fixture.root, 'parser.c'), 'DIRTY_IMPLEMENTATION_MUST_NOT_APPEAR');
    writeFileSync(join(fixture.root, 'compile_commands.json'), 'DIRTY_DATABASE_MUST_NOT_APPEAR');
    const second = await analyzer.analyze(fixture.root, fixture.commit);
    assert.equal(first.commit, fixture.commit); assert.equal(first.sourceDigest, second.sourceDigest);
    assert.ok(first.files.find((file) => file.path === 'tests/parser_test.c' && file.kind === 'test'));
    assert.ok(!first.modules.some((module) => module.sourcePaths.includes('tests/parser_test.c')));
    assert.deepEqual(first.modules.find((module) => module.moduleId === 'parser')?.sourcePaths, ['parser.c', 'parser.h']);
    assert.equal(first.modules.find((module) => module.moduleId === 'parser')?.language, 'c');
    assert.equal(first.modules.find((module) => module.moduleId === 'other')?.selectedByDefault, false);
    assert.equal(first.modules.find((module) => module.moduleId === 'convert')?.language, 'cpp');
    assert.ok(!first.files.some((file) => file.path === 'outside.h'));
    assert.ok(first.warnings.some((warning) => warning.includes('outside.h')));
    assert.ok(first.buildSystems.includes('make'));
    assert.equal(first.buildCandidates?.[0]?.build.cStandard, 'c17');
    assert.deepEqual(first.buildCandidates, second.buildCandidates);
    assert.deepEqual(first.buildCandidates?.[0]?.issues, []);
    assert.ok(first.resources.availableMemoryBytes > 0 && first.resources.availableDiskBytes > 0);
    assert.ok(first.tools.some((tool) => tool.name === 'gcc'));
    assert.doesNotMatch(JSON.stringify(second), /DIRTY_IMPLEMENTATION_MUST_NOT_APPEAR|root:x:|return 1/);
    await assert.rejects(analyzer.analyze('/etc'), /SOURCE_ACCESS_DENIED/);
    await assert.rejects(analyzer.analyze(join(fixture.root, 'tests')), /REPOSITORY_ROOT_REQUIRED/);
    await assert.rejects(analyzer.analyze(fixture.root, '--help'), /REPOSITORY_REVISION_UNAVAILABLE/);
    const controller = new AbortController(); controller.abort();
    await assert.rejects(analyzer.analyze(fixture.root, 'HEAD', controller.signal));
    const source = await analyzer.readFiles(fixture.root, fixture.commit, ['parser.c']);
    assert.equal(source[0]?.content, 'int parse(void) { return 1; }\n');
    await assert.rejects(analyzer.readFiles(fixture.root, fixture.commit, ['tests/parser_test.c']), /REPOSITORY_SOURCE_SELECTION_INVALID/);
    await assert.rejects(analyzer.readFiles(fixture.root, fixture.commit, ['outside.h']), /REPOSITORY_SOURCE_SELECTION_INVALID/);
    writeFileSync(join(fixture.root, 'binary.c'), Buffer.from([0xff, 0xfe]));
    writeFileSync(join(fixture.root, 'bom.c'), '\ufeffint bom(void);\n');
    fixture.git(['add', 'binary.c', 'bom.c']); fixture.git(['commit', '-qm', 'Source encodings']);
    const encodingCommit = fixture.git(['rev-parse', 'HEAD']);
    await assert.rejects(analyzer.readFiles(fixture.root, encodingCommit, ['binary.c']), /REPOSITORY_ENCODING_UNSUPPORTED/);
    assert.equal((await analyzer.readFiles(fixture.root, encodingCommit, ['bom.c']))[0]?.content, '\ufeffint bom(void);\n');
    fixture.git(['rm', '-f', 'compile_commands.json']); fixture.git(['commit', '-qm', 'No compilation database']);
    assert.equal(Object.hasOwn(await analyzer.analyze(fixture.root), 'buildCandidates'), false, 'empty optional analysis metadata must not change legacy manifest identity');
  } finally { rmSync(fixture.root, { recursive: true, force: true }); }
});

test('project inputs survive restart, freeze source bodies and isolate changed build or source versions', async () => {
  const fixture = repository(); const runtimeDir = mkdtempSync(join(tmpdir(), 'project-input-'));
  let composition = createComposition({ runtimeDir });
  try {
    const input = { directory: fixture.root, revision: fixture.commit, moduleIds: ['parser'], build: { includeDirectories: ['.'], definitions: ['FEATURE=1'] } };
    const first = await composition.apps.workbenchProjects.create(input);
    assert.equal(first.modules.length, 1);
    assert.deepEqual(first.sourceFiles.map((file) => file.path), ['Makefile', 'compile_commands.json', 'parser.c', 'parser.h']);
    writeFileSync(join(fixture.root, 'parser.c'), 'int parse(void) { return 9; }\n');
    const repeated = await composition.apps.workbenchProjects.create(input);
    assert.deepEqual(repeated, first);
    const source = first.sourceFiles.find((file) => file.path === 'parser.c')!;
    assert.equal(Buffer.from(await composition.artifacts.get(source.ref)).toString(), 'int parse(void) { return 1; }\n');
    const otherBuild = await composition.apps.workbenchProjects.create({ ...input, build: { cStandard: 'c17' } });
    assert.notEqual(first.snapshotId, otherBuild.snapshotId); assert.equal(first.projectId, otherBuild.projectId);
    fixture.git(['add', 'parser.c']); fixture.git(['commit', '-qm', 'Changed source']);
    const changed = await composition.apps.workbenchProjects.create({ ...input, revision: 'HEAD' });
    assert.notEqual(changed.snapshotId, first.snapshotId); assert.notEqual(changed.sourceDigest, first.sourceDigest);
    assert.equal(composition.apps.workbenchProjects.store.list().length, 3);
    await assert.rejects(composition.apps.workbenchProjects.create({ ...input, build: { includeDirectories: ['../outside'] } }), /PROJECT_BUILD_INVALID/);
    await assert.rejects(composition.apps.workbenchProjects.create({ ...input, build: { command: 'make' } }), /PROJECT_BUILD_INVALID/);
    await assert.rejects(composition.apps.workbenchProjects.create({ ...input, moduleIds: ['other'] }), /PROJECT_MODULE_UNSUPPORTED/);
    await composition.close(); composition = createComposition({ runtimeDir });
    assert.deepEqual(composition.apps.workbenchProjects.store.get(first.snapshotId), first);
    assert.deepEqual(await composition.apps.workbenchProjects.create(input), first);
  } finally { await composition.close(); rmSync(runtimeDir, { recursive: true, force: true }); rmSync(fixture.root, { recursive: true, force: true }); }
});

test('repository analysis API freezes a reusable manifest and rejects cross-site access', async () => {
  const fixture = repository(); const runtimeDir = mkdtempSync(join(tmpdir(), 'analysis-runtime-'));
  const instance = createKnowledgeServer({ runtimeDir, anonymousAccess: true });
  instance.server.listen(0, '127.0.0.1'); await once(instance.server, 'listening');
  const address = instance.server.address(); assert.ok(address && typeof address !== 'string');
  const url = `http://127.0.0.1:${address.port}/api/v1/repository-analyses`;
  try {
    const post = (target: string, data: unknown) => fetch(target, { method: 'POST',
      headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
    const input = { directory: fixture.root, revision: fixture.commit };
    const response = await post(url, input); assert.equal(response.status, 200);
    const first = await response.json(); const repeated = await (await post(url, input)).json();
    assert.equal(first.manifestRef.artifactId, repeated.manifestRef.artifactId);
    assert.deepEqual(first.moduleDiscovery, repeated.moduleDiscovery);
    const { previewRef } = first.moduleDiscovery;
    const preview = JSON.parse(Buffer.from(await instance.composition.artifacts.get(previewRef)).toString());
    assert.deepEqual(preview, { schemaVersion: 'module-discovery-v1', strategy: 'same-path-stem-v1', manifestRef: first.manifestRef });
    const manifest = JSON.parse(Buffer.from(await instance.composition.artifacts.get(first.manifestRef)).toString());
    assert.equal(manifest.commit, fixture.commit); assert.equal(manifest.resources, undefined);
    assert.equal(manifest.tools, undefined); assert.ok(manifest.files.length);
    const denied = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://other.test' },
      body: JSON.stringify({ directory: fixture.root }) });
    assert.equal(denied.status, 503);
    const projectsUrl = url.replace('repository-analyses', 'projects');
    const selection = { ...input, moduleIds: ['parser'], modulePreviewId: previewRef.artifactId };
    const implicit = await post(projectsUrl, { ...selection, moduleIds: undefined });
    assert.equal(implicit.status, 422);
    assert.equal((await implicit.json()).error.code, 'PROJECT_MODULE_PREVIEW_INVALID');
    const unpinned = await post(projectsUrl, { ...selection, revision: 'HEAD' });
    assert.equal(unpinned.status, 422);
    fixture.git(['commit', '--allow-empty', '-qm', 'Advance source revision']);
    const nextCommit = fixture.git(['rev-parse', 'HEAD']);
    const conflict = await post(projectsUrl, { ...selection, revision: nextCommit });
    assert.equal(conflict.status, 409);
    assert.equal((await conflict.json()).error.code, 'PROJECT_MODULE_PREVIEW_CONFLICT');
    assert.equal(instance.composition.apps.workbenchProjects.store.list().length, 0);
    const projectResponse = await post(projectsUrl, selection);
    assert.equal(projectResponse.status, 200); const project = await projectResponse.json();
    const legacy = await post(projectsUrl, { ...selection, modulePreviewId: undefined });
    assert.equal(legacy.status, 200);
    assert.deepEqual(await legacy.json(), project);
    const listed = await (await fetch(url.replace('repository-analyses', 'projects'))).json();
    assert.equal(listed.snapshots[0].snapshotId, project.snapshotId);
    const detail = await (await fetch(url.replace('repository-analyses', `projects/${project.snapshotId}`))).json();
    assert.equal(detail.commit, fixture.commit);
    const batchesUrl = url.replace('repository-analyses', 'workbench-batches');
    const batchRequest = { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': 'module-batch-create' },
      body: JSON.stringify({ snapshotId: project.snapshotId, moduleId: 'parser', schedule: { enabled: false } }) };
    const batchResponse = await fetch(batchesUrl, batchRequest); assert.equal(batchResponse.status, 201);
    const { batch } = await batchResponse.json(); assert.equal(batch.status, 'READY'); assert.equal(batch.moduleId, 'parser');
    assert.match(batch.batchId, /^parser-\d{8}-1$/);
    assert.equal((await (await fetch(batchesUrl, batchRequest)).json()).batch.batchId, batch.batchId);
    assert.equal((await (await fetch(`${batchesUrl}?projectId=${project.projectId}`)).json()).items.length, 1);
    const invalidModule = await fetch(batchesUrl, { ...batchRequest, headers: { ...batchRequest.headers, 'idempotency-key': 'invalid-module' },
      body: JSON.stringify({ snapshotId: project.snapshotId, moduleId: 'outside', schedule: { enabled: false } }) });
    assert.equal(invalidModule.status, 422);
    const crossSiteBatch = await fetch(batchesUrl, { ...batchRequest, headers: { ...batchRequest.headers, origin: 'https://other.test' } });
    assert.equal(crossSiteBatch.status, 503);
    assert.equal(instance.composition.apps.workbenchStages.store.list().length, 0, 'analysis and manual batch creation do not start generation');
  } finally {
    await instance.composition.shutdown(); instance.server.close(); await once(instance.server, 'close');
    rmSync(runtimeDir, { recursive: true, force: true }); rmSync(fixture.root, { recursive: true, force: true });
  }
});

test('custom folder modules freeze their identity and source range across restart', async () => {
  const fixture = repository(); const runtimeDir = mkdtempSync(join(tmpdir(), 'custom-project-modules-'));
  let composition = createComposition({ runtimeDir });
  try {
    mkdirSync(join(fixture.root, 'core')); mkdirSync(join(fixture.root, 'core-extra'));
    writeFileSync(join(fixture.root, 'core', 'value.c'), 'int value(void) { return 1; }\n');
    writeFileSync(join(fixture.root, 'core', 'value.h'), 'int value(void);\n');
    writeFileSync(join(fixture.root, 'core-extra', 'outside.c'), 'int outside(void) { return 2; }\n');
    fixture.git(['add', '.']); fixture.git(['commit', '-qm', 'Folder scopes']);
    const revision = fixture.git(['rev-parse', 'HEAD']);
    const request = { directory: fixture.root, revision, moduleDefinitions: [{ moduleId: '核心-parser', directories: ['core'] }] };
    const first = await composition.apps.workbenchProjects.create(request);
    assert.deepEqual(first.modules.map(module => [module.moduleId, module.sourcePaths]), [['核心-parser', ['core/value.c', 'core/value.h']]]);
    assert.ok(!first.sourceFiles.some(file => file.path.startsWith('core-extra/')));
    assert.deepEqual(first.moduleDefinitions, request.moduleDefinitions);
    const renamed = await composition.apps.workbenchProjects.create({ ...request, moduleDefinitions: [{ moduleId: 'new-name', directories: ['core'] }] });
    assert.notEqual(renamed.snapshotId, first.snapshotId); assert.equal(renamed.projectId, first.projectId);
    for (const directories of [['../core'], ['/core'], ['core/../core'], ['missing'], ['core/value.c']]) {
      await assert.rejects(composition.apps.workbenchProjects.create({ ...request, moduleDefinitions: [{ moduleId: 'invalid', directories }] }), /PROJECT_MODULE_(DEFINITION_INVALID|DIRECTORY_NOT_FOUND)/);
    }
    await assert.rejects(composition.apps.workbenchProjects.create({ ...request, moduleDefinitions: [...request.moduleDefinitions, ...request.moduleDefinitions] }), /PROJECT_MODULE_DEFINITION_INVALID/);
    await assert.rejects(composition.apps.workbenchProjects.create({ ...request, moduleIds: ['parser'] }), /PROJECT_MODULE_DEFINITION_INVALID/);
    await assert.rejects(composition.apps.workbenchProjects.create({ ...request, moduleDefinitions: [{ moduleId: 'mixed', directories: ['.'] }] }), /PROJECT_MODULE_UNSUPPORTED/);
    await composition.close(); composition = createComposition({ runtimeDir });
    assert.deepEqual(composition.apps.workbenchProjects.store.get(first.snapshotId), first);
    assert.deepEqual(await composition.apps.workbenchProjects.create(request), first);
  } finally { await composition.close(); rmSync(runtimeDir, { recursive: true, force: true }); rmSync(fixture.root, { recursive: true, force: true }); }
});

test('dependency preview confirms the exact grouped Git scope and rejects the wrong strategy', async () => {
  const fixture = repository();
  const runtimeDir = mkdtempSync(join(tmpdir(), 'dependency-preview-'));
  const instance = createKnowledgeServer({ runtimeDir, anonymousAccess: true });
  instance.server.listen(0, '127.0.0.1'); await once(instance.server, 'listening');
  const address = instance.server.address();
  assert.ok(address && typeof address !== 'string');
  const base = 'http://127.0.0.1:' + address.port + '/api/v1/';
  const post = (path: string, data: unknown) => fetch(base + path, { method: 'POST',
    headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
  try {
    mkdirSync(join(fixture.root, 'core'));
    writeFileSync(join(fixture.root, 'parser.c'), [
      '/*', '#include "ignored.h"', '*/', '#include "core/dep.h"', '#include "core/dep.h"', '#include <ignored.h>',
    ].join('\n'));
    writeFileSync(join(fixture.root, 'parser.h'), '#include "core/dep.h"\nint parse(void);\n');
    writeFileSync(join(fixture.root, 'ignored.h'), 'int ignored(void);\n');
    writeFileSync(join(fixture.root, 'core', 'dep.h'), 'int dependency(void);\n');
    writeFileSync(join(fixture.root, 'core', 'dep.c'), '#include \\\n"../parser.h"\n');
    writeFileSync(join(fixture.root, 'convert.cpp'), ['#include "parser.h"', 'auto text = R"doc(',
      '#include "ignored.h"', ')doc";'].join('\n'));
    fixture.git(['add', '.']); fixture.git(['commit', '-qm', 'Local includes across modules']);
    const input = { directory: fixture.root, revision: fixture.git(['rev-parse', 'HEAD']) };
    const defaultPreview = await (await post('repository-analyses', input)).json();
    const graphInput = { ...input, moduleStrategy: INCLUDE_GRAPH_STRATEGY };
    const response = await post('repository-analyses', graphInput);
    assert.equal(response.status, 200);
    const preview = await response.json();
    assert.deepEqual(preview.manifestRef, defaultPreview.manifestRef);
    assert.notEqual(preview.moduleDiscovery.previewRef.artifactId, defaultPreview.moduleDiscovery.previewRef.artifactId);
    assert.deepEqual(preview.moduleDiscovery.graph, { scannedFiles: 6, defaultCandidates: 4, graphCandidates: 3,
      resolvedEdges: 4, crossModuleEdgesBefore: 4, crossModuleEdgesAfter: 1,
      crossModuleIncludes: [{ moduleId: 'convert', targetCount: 1, targetPaths: ['parser.h'] }] });
    const evidence = JSON.parse(Buffer.from(await instance.composition.artifacts.get(preview.moduleDiscovery.previewRef)).toString());
    assert.deepEqual(evidence.graph.edges, [
      { fromPath: 'convert.cpp', toPath: 'parser.h' },
      { fromPath: 'core/dep.c', toPath: 'parser.h' },
      { fromPath: 'parser.c', toPath: 'core/dep.h' },
      { fromPath: 'parser.h', toPath: 'core/dep.h' },
    ]);
    const merged = preview.modules.find((module: { moduleId: string }) => module.moduleId === 'parser');
    assert.deepEqual(merged.sourcePaths, ['core/dep.c', 'core/dep.h', 'parser.c', 'parser.h']);
    assert.ok(!preview.modules.some((module: { moduleId: string }) => module.moduleId === 'core/dep'));
    assert.deepEqual(preview.modules.filter((module: { moduleId: string }) => ['ignored', 'other'].includes(module.moduleId)),
      defaultPreview.modules.filter((module: { moduleId: string }) => ['ignored', 'other'].includes(module.moduleId)));
    const convert = preview.modules.find((item: { moduleId: string }) => item.moduleId === 'convert');
    assert.deepEqual(convert.sourcePaths, ['convert.cpp']);
    assert.deepEqual(convert.supportHeaderPaths, ['core/dep.h', 'parser.h']);
    writeFileSync(join(fixture.root, 'parser.c'), 'int unrelated_edit(void);\n');
    const repeated = await (await post('repository-analyses', graphInput)).json();
    assert.deepEqual(repeated.moduleDiscovery, preview.moduleDiscovery);
    const selection = { ...graphInput, moduleIds: ['parser'], modulePreviewId: preview.moduleDiscovery.previewRef.artifactId };
    const mismatched = await post('projects', { ...selection, moduleStrategy: 'same-path-stem-v1' });
    assert.equal(mismatched.status, 409);
    assert.equal((await mismatched.json()).error.code, 'PROJECT_MODULE_PREVIEW_CONFLICT');
    const invalid = await post('repository-analyses', { ...input, moduleStrategy: 'unknown' });
    assert.equal(invalid.status, 422);
    assert.equal(instance.composition.apps.workbenchProjects.store.list().length, 0);
    const saved = await post('projects', selection);
    assert.equal(saved.status, 200);
    const snapshot = await saved.json();
    assert.equal(snapshot.commit, input.revision);
    assert.deepEqual(snapshot.modules, [merged]);
    const both = await post('projects', { ...selection, moduleIds: ['parser', 'convert'] });
    assert.equal(both.status, 200);
    const batch = instance.composition.apps.workbenchBatches.create({
      snapshotId: (await both.json()).snapshotId, moduleId: 'convert', schedule: { enabled: false },
    }, 'convert-headers');
    const selected = instance.composition.apps.workbenchProjects.store.get(batch.snapshotId)!;
    assert.deepEqual(selected.modules, [convert]);
    assert.deepEqual(selected.sourceFiles.filter(file => file.kind === 'source').map(file => file.path).sort(),
      ['convert.cpp', 'core/dep.h', 'parser.h']);
    assert.equal(instance.composition.apps.workbenchStages.store.list().length, 0);
  } finally {
    await instance.composition.shutdown(); instance.server.close(); await once(instance.server, 'close');
    rmSync(runtimeDir, { recursive: true, force: true });
    rmSync(fixture.root, { recursive: true, force: true });
  }
});

test('optional dependency discovery rejects inputs over its scan budget before reading source bodies', async () => {
  const files = Array.from({ length: 513 }, (_, index): RepositoryFile => ({
    path: index + '.c', kind: 'source', language: 'c', objectId: String(index), size: 1,
  }));
  const discovery = new IncludeGraphDiscovery({ readFiles: async () => assert.fail('oversized input must be rejected before reads') });
  await assert.rejects(discovery.discover({
    schemaVersion: 'repository-analysis-v1', directory: '/unused', repositoryId: 'fixture',
    requestedRevision: 'HEAD', commit: '0'.repeat(40), sourceDigest: 'unused', files, modules: groupRepositoryModules(files),
    buildSystems: [], tools: [], resources: { availableDiskBytes: 0, availableMemoryBytes: 0 }, warnings: [],
  }), /REPOSITORY_MODULE_GRAPH_TOO_LARGE/);
});
