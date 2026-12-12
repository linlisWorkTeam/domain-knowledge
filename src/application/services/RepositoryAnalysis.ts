/**
 * Copyright (c) 2026 linlisWorkTeam
 * SPDX-License-Identifier: MIT
 * 文件功能：固定仓库源码清单到 CAS，环境观测不污染可复用源码身份。
 */
import type { ArtifactStore } from '../ports/ApplicationPorts.ts';
import type { RepositoryAnalyzer, RepositoryDependencyDiscovery } from '../ports/RepositoryAnalysisPorts.ts';
import { createArtifactRef, type ArtifactRef } from '../../domain/Domain.ts';
import { DEFAULT_MODULE_DISCOVERY_STRATEGY, type RepositoryAnalysis } from '../../domain/sourceScan/RepositoryAnalysis.ts';
import { INCLUDE_GRAPH_STRATEGY, type ModuleDiscoveryStrategy } from '../../domain/sourceScan/ModuleDiscovery.ts';

const json = 'application/json';
type FixedReport = RepositoryAnalysis & { manifestRef: ArtifactRef; inspectedAt: string };

export class RepositoryAnalysisService {
  constructor(analyzer: RepositoryAnalyzer, artifacts: ArtifactStore, dependencyDiscovery: RepositoryDependencyDiscovery) {
    this.analyzer = analyzer;
    this.artifacts = artifacts;
    this.dependencyDiscovery = dependencyDiscovery;
  }
  private readonly analyzer: RepositoryAnalyzer;
  private readonly artifacts: ArtifactStore;
  private readonly dependencyDiscovery: RepositoryDependencyDiscovery;
  async analyze(directory: string, revision?: string, signal?: AbortSignal) {
    const report = await this.analyzer.analyze(directory, revision, signal);
    const { tools, resources, warnings, requestedRevision, ...manifest } = report;
    const manifestRef = await this.artifacts.put(Buffer.from(JSON.stringify(manifest)), json);
    return { ...report, manifestRef, inspectedAt: new Date().toISOString() };
  }

  async preview(directory: string, revision?: string, signal?: AbortSignal, strategy: ModuleDiscoveryStrategy = DEFAULT_MODULE_DISCOVERY_STRATEGY) {
    const report = await this.analyze(directory, revision, signal);
    const plan = await this.plan(report, strategy, signal);
    const previewRef = await this.artifacts.put(plan.bytes, json);
    return { ...report, modules: plan.modules, moduleDiscovery: { ...plan.details, previewRef } };
  }

  async verifyPreview(report: FixedReport, previewId: string, strategy: ModuleDiscoveryStrategy, signal?: AbortSignal) {
    const plan = await this.plan(report, strategy, signal);
    const expected = createArtifactRef(plan.bytes, json);
    if (previewId !== expected.artifactId || !await this.artifacts.verify(expected)) {
      throw new Error('PROJECT_MODULE_PREVIEW_CONFLICT');
    }
    if (strategy === DEFAULT_MODULE_DISCOVERY_STRATEGY) return { modules: plan.modules, manifestRef: report.manifestRef };
    const { tools, resources, warnings, requestedRevision, manifestRef, inspectedAt, ...manifest } = report;
    const frozen = { ...manifest, modules: plan.modules, sourceManifestRef: manifestRef, previewId };
    return { modules: plan.modules, manifestRef: await this.artifacts.put(Buffer.from(JSON.stringify(frozen)), json) };
  }

  private async plan(report: FixedReport, strategy: ModuleDiscoveryStrategy, signal?: AbortSignal) {
    signal?.throwIfAborted();
    const graph = strategy === INCLUDE_GRAPH_STRATEGY ? await this.dependencyDiscovery.discover(report, signal) : undefined;
    const contract = { schemaVersion: 'module-discovery-v1' as const, strategy };
    const bytes = Buffer.from(JSON.stringify({ ...contract, manifestRef: report.manifestRef, ...(graph && { graph }) }));
    return { bytes, modules: graph?.modules ?? report.modules, details: { ...contract, ...(graph && { graph: graph.summary }) } };
  }
}
