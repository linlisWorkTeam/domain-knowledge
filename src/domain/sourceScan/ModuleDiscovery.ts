/**
 * Copyright (c) 2026 linlisWorkTeam
 * SPDX-License-Identifier: MIT
 * 文件功能：定义模块发现策略及依赖图证据契约。
 */
import { DEFAULT_MODULE_DISCOVERY_STRATEGY, type RepositoryModule } from './RepositoryAnalysis.ts';

export const INCLUDE_GRAPH_STRATEGY = 'c-quoted-includes-louvain-v1';
export type ModuleDiscoveryStrategy = typeof DEFAULT_MODULE_DISCOVERY_STRATEGY | typeof INCLUDE_GRAPH_STRATEGY;

export function moduleDiscoveryStrategy(value: unknown): ModuleDiscoveryStrategy {
  if (value === undefined || value === DEFAULT_MODULE_DISCOVERY_STRATEGY) return DEFAULT_MODULE_DISCOVERY_STRATEGY;
  if (value === INCLUDE_GRAPH_STRATEGY) return value;
  throw new Error('REPOSITORY_MODULE_STRATEGY_INVALID');
}

export interface IncludeDependency { fromPath: string; toPath: string }

export interface DependencyDiscovery {
  modules: RepositoryModule[];
  edges: IncludeDependency[];
  summary: {
    scannedFiles: number;
    defaultCandidates: number;
    graphCandidates: number;
    resolvedEdges: number;
    crossModuleEdgesBefore: number;
    crossModuleEdgesAfter: number;
    crossModuleIncludes: Array<{ moduleId: string; targetCount: number; targetPaths: string[] }>;
  };
}
