/**
 * Copyright (c) 2026 linlisWorkTeam
 * SPDX-License-Identifier: MIT
 * 文件功能：从固定 C/C++ 源码提取本地 include 并确定性地聚类。
 */
import { posix } from 'node:path';
import { createRequire } from 'node:module';
import { UndirectedGraph } from 'graphology';
import type { RepositoryDependencyDiscovery, RepositorySourceReader } from '../../application/ports/RepositoryAnalysisPorts.ts';
import type { DependencyDiscovery, IncludeDependency } from '../../domain/sourceScan/ModuleDiscovery.ts';
import type { RepositoryAnalysis, RepositoryModule } from '../../domain/sourceScan/RepositoryAnalysis.ts';

// 该包在 CommonJS 运行时直接导出函数，类型声明使用默认导出。
const louvain = createRequire(import.meta.url)('graphology-communities-louvain') as typeof import('graphology-communities-louvain').default;
const maxFiles = 512;
const maxSourceBytes = 8_388_608;
const maxEdges = 10_000;
const maxShownTargets = 5;
const compare = (left: string, right: string) => left < right ? -1 : left > right ? 1 : 0;
const node = (moduleId: string) => 'module:' + moduleId;
const eligible = (module: RepositoryModule) => module.selectedByDefault && (module.language === 'c' || module.language === 'cpp');

function fileOwners(modules: RepositoryModule[]): Map<string, RepositoryModule> {
  return new Map(modules.flatMap(module => module.sourcePaths.map(path => [path, module])));
}

function possibleIncludeTargets(path: string, content: string): string[] {
  const source = content.replace(/^\uFEFF/, '').replace(/\\\r?\n/g, '');
  const tokens = /\/\*|\/\/|R"([^()\s\\]{0,16})\(|"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'/g;
  const visible: string[] = [];
  let cursor = 0;
  for (let match = tokens.exec(source); match; match = tokens.exec(source)) {
    const token = match[0];
    const rawDelimiter = match[1];
    if (!token.startsWith('/') && rawDelimiter === undefined) continue;
    const endMarker = rawDelimiter !== undefined ? ')' + rawDelimiter + '"' : token === '/*' ? '*/' : '\n';
    const end = source.indexOf(endMarker, tokens.lastIndex);
    const endOffset = end < 0 ? source.length : end + endMarker.length;
    visible.push(source.slice(cursor, match.index), source.slice(match.index, endOffset).replace(/[^\r\n]/g, ' '));
    tokens.lastIndex = cursor = endOffset;
  }
  visible.push(source.slice(cursor));
  const directives = /^[\t ]*#[\t ]*include[\t ]*"([^"\r\n]+)"/gm;
  const targets = new Set<string>();
  for (const match of visible.join('').matchAll(directives)) {
    const include = match[1]!;
    if (posix.isAbsolute(include) || include.includes('\\')) continue;
    targets.add(posix.join(posix.dirname(path), include));
  }
  return [...targets].sort(compare);
}

function clusterModules(modules: RepositoryModule[], edges: IncludeDependency[], owners: Map<string, RepositoryModule>): RepositoryModule[] {
  const graph = new UndirectedGraph<{}, { weight: number }>();
  const inbound = new Map<string, number>();
  for (const { toPath } of edges) inbound.set(toPath, (inbound.get(toPath) ?? 0) + 1);
  for (const module of modules) graph.addNode(node(module.moduleId));
  for (const { fromPath, toPath } of edges) {
    const from = owners.get(fromPath)!;
    const to = owners.get(toPath)!;
    if (from === to || from.language !== to.language) continue;
    const left = node(from.moduleId), right = node(to.moduleId);
    const existing = graph.edge(left, right);
    const weight = 1 / Math.sqrt(inbound.get(toPath)!);
    if (existing === undefined) graph.addEdge(left, right, { weight });
    else graph.updateEdgeAttribute(existing, 'weight', current => (current ?? 0) + weight);
  }
  if (graph.size === 0) return modules;
  const communities = louvain(graph, { randomWalk: false, resolution: 1 });
  const groups = new Map<number, RepositoryModule[]>();
  for (const module of modules) {
    const community = communities[node(module.moduleId)]!;
    const group = groups.get(community) ?? [];
    group.push(module);
    groups.set(community, group);
  }
  return [...groups.values()].map(group => {
    // 优先沿用层级较浅的模块身份，路径深度相同时按编码顺序取首位。
    const anchor = group.reduce((best, candidate) =>
      candidate.moduleId.split('/').length < best.moduleId.split('/').length ? candidate : best);
    if (group.length === 1) return anchor;
    return { ...anchor, reasons: [...anchor.reasons, 'INCLUDE_GRAPH_GROUP'],
      sourcePaths: group.flatMap(module => module.sourcePaths).sort(compare),
      testPaths: [...new Set(group.flatMap(module => module.testPaths))].sort(compare) };
  });
}

export class IncludeGraphDiscovery implements RepositoryDependencyDiscovery {
  constructor(reader: RepositorySourceReader) { this.reader = reader; }
  private readonly reader: RepositorySourceReader;

  async discover(report: RepositoryAnalysis, signal?: AbortSignal): Promise<DependencyDiscovery> {
    const candidates = report.modules.filter(eligible).sort((left, right) => compare(left.moduleId, right.moduleId));
    const owners = fileOwners(candidates);
    const files = report.files.filter(file => owners.has(file.path));
    if (files.length > maxFiles || files.reduce((sum, file) => sum + file.size, 0) > maxSourceBytes) {
      throw new Error('REPOSITORY_MODULE_GRAPH_TOO_LARGE');
    }
    const expected = new Map(files.map(file => [file.path, file.objectId]));
    const paths = [...expected.keys()].sort(compare);
    const fixed = paths.length ? await this.reader.readFiles(report.directory, report.commit, paths, signal) : [];
    if (fixed.length !== paths.length || new Set(fixed.map(file => file.path)).size !== paths.length
      || fixed.some(file => expected.get(file.path) !== file.objectId)) {
      throw new Error('REPOSITORY_MODULE_GRAPH_SOURCE_CHANGED');
    }
    const edges: IncludeDependency[] = [];
    for (const { path, content } of fixed.sort((left, right) => compare(left.path, right.path))) {
      signal?.throwIfAborted();
      for (const target of possibleIncludeTargets(path, content)) {
        if (!expected.has(target) || path === target) continue;
        if (edges.length === maxEdges) throw new Error('REPOSITORY_MODULE_GRAPH_TOO_LARGE');
        edges.push({ fromPath: path, toPath: target });
      }
    }
    const grouped = clusterModules(candidates, edges, owners).map(module => ({ ...module }));
    // Preserve ownership while providing transitive local headers for compilation.
    const includes = new Map<string, string[]>();
    for (const { fromPath, toPath } of edges) {
      if (!/\.(?:h|hpp|hh|hxx|inc|inl)$/i.test(toPath)) continue;
      const targets = includes.get(fromPath) ?? [];
      targets.push(toPath);
      includes.set(fromPath, targets);
    }
    for (const module of grouped) {
      const owned = new Set(module.sourcePaths);
      const reachable = new Set(owned);
      for (const path of reachable) {
        for (const target of includes.get(path) ?? []) reachable.add(target);
      }
      const headers = [...reachable].filter(path => !owned.has(path)).sort(compare);
      if (headers.length) module.supportHeaderPaths = headers;
    }
    const modules = [...grouped, ...report.modules.filter(module => !eligible(module))]
      .sort((left, right) => compare(left.moduleId, right.moduleId));
    const groupedOwners = fileOwners(grouped);
    let crossModuleEdgesBefore = 0, crossModuleEdgesAfter = 0;
    const outsideTargets = new Map<string, Set<string>>();
    for (const { fromPath, toPath } of edges) {
      if (owners.get(fromPath) !== owners.get(toPath)) crossModuleEdgesBefore++;
      const source = groupedOwners.get(fromPath)!;
      if (source === groupedOwners.get(toPath)) continue;
      crossModuleEdgesAfter++;
      const targets = outsideTargets.get(source.moduleId) ?? new Set();
      targets.add(toPath);
      outsideTargets.set(source.moduleId, targets);
    }
    const crossModuleIncludes = [...outsideTargets].sort(([left], [right]) => compare(left, right))
      .map(([moduleId, targets]) => ({
        moduleId, targetCount: targets.size, targetPaths: [...targets].sort(compare).slice(0, maxShownTargets),
      }));
    return { modules, edges, summary: { scannedFiles: fixed.length, defaultCandidates: candidates.length,
      graphCandidates: grouped.length, resolvedEdges: edges.length, crossModuleEdgesBefore, crossModuleEdgesAfter, crossModuleIncludes } };
  }
}
