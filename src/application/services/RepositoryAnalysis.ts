/**
 * Copyright (c) 2026 linlisWorkTeam
 * SPDX-License-Identifier: MIT
 * 文件功能：固定仓库源码清单到 CAS，环境观测不污染可复用源码身份。
 */
import type { ArtifactStore } from '../ports/ApplicationPorts.ts';
import type { RepositoryAnalyzer } from '../ports/RepositoryAnalysisPorts.ts';
import { createArtifactRef, type ArtifactRef } from '../../domain/Domain.ts';
import { DEFAULT_MODULE_DISCOVERY_STRATEGY } from '../../domain/sourceScan/RepositoryAnalysis.ts';

const moduleDiscovery = { schemaVersion: 'module-discovery-v1', strategy: DEFAULT_MODULE_DISCOVERY_STRATEGY } as const;
const json = 'application/json';

function previewContents(manifestRef: ArtifactRef): Buffer {
  return Buffer.from(JSON.stringify({ ...moduleDiscovery, manifestRef }));
}

export class RepositoryAnalysisService {
  constructor(analyzer: RepositoryAnalyzer, artifacts: ArtifactStore) { this.analyzer = analyzer; this.artifacts = artifacts; }
  private readonly analyzer: RepositoryAnalyzer;
  private readonly artifacts: ArtifactStore;
  async analyze(directory: string, revision?: string, signal?: AbortSignal) {
    const report = await this.analyzer.analyze(directory, revision, signal);
    const { tools, resources, warnings, requestedRevision, ...manifest } = report;
    const manifestRef = await this.artifacts.put(Buffer.from(JSON.stringify(manifest)), json);
    return { ...report, manifestRef, inspectedAt: new Date().toISOString() };
  }

  async preview(directory: string, revision?: string, signal?: AbortSignal) {
    const report = await this.analyze(directory, revision, signal);
    signal?.throwIfAborted();
    const previewRef = await this.artifacts.put(previewContents(report.manifestRef), json);
    return { ...report, moduleDiscovery: { ...moduleDiscovery, previewRef } };
  }

  async verifyPreview(manifestRef: ArtifactRef, previewId: string): Promise<void> {
    const expected = createArtifactRef(previewContents(manifestRef), json);
    if (previewId !== expected.artifactId || !await this.artifacts.verify(expected)) {
      throw new Error('PROJECT_MODULE_PREVIEW_CONFLICT');
    }
  }
}
