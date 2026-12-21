import type { ModuleMetadata } from '../agents/planner.js';
import type { PatrolRequest } from '../orchestrator/patrol.js';

export type ExecutionBudgetValue = '30m' | '1h' | '6h' | '7h' | '8h';

export interface FrontendPatrolSubmission {
  repositoryUrl: string;
  branch: string;
  executionBudget: ExecutionBudgetValue;
  advanced?: {
    perModuleTimeBudgetMinutes?: number;
    maxModules?: number;
  };
}

export interface InspectedRepository {
  name: string;
  workspaceDir: string;
  modules: ModuleMetadata[];
  originalSources: Record<string, string>;
}

export interface RepositoryInspector {
  inspect: (repositoryUrl: string, branch: string) => Promise<InspectedRepository>;
}

const BUDGET_TO_MS: Record<ExecutionBudgetValue, number> = {
  '30m': 30 * 60 * 1000,
  '1h': 60 * 60 * 1000,
  '6h': 6 * 60 * 60 * 1000,
  '7h': 7 * 60 * 60 * 1000,
  '8h': 8 * 60 * 60 * 1000,
};

export class RepositoryAdapterError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RepositoryAdapterError';
  }
}

export function validateRepositoryUrl(rawUrl: string): URL {
  if (!rawUrl || rawUrl.trim().length === 0 || rawUrl.includes('\0')) {
    throw new RepositoryAdapterError('Repository URL is required');
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new RepositoryAdapterError(`Invalid repository URL: ${rawUrl}`);
  }
  if (parsed.protocol !== 'https:') {
    throw new RepositoryAdapterError(`Unsupported repository URL scheme: ${parsed.protocol} (only https: is allowed)`);
  }
  if (!parsed.hostname || parsed.pathname === '/' || parsed.pathname.trim().length === 0) {
    throw new RepositoryAdapterError('Repository URL must specify a host and repository path');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '[::1]' ||
    host === '::1' ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  ) {
    throw new RepositoryAdapterError(`Disallowed private or loopback repository host: ${parsed.hostname}`);
  }
  return parsed;
}

export function validateBranchName(branch: string): string {
  const trimmed = branch?.trim() ?? '';
  if (trimmed.length === 0 || trimmed.includes('\0') || trimmed.startsWith('-') || trimmed.includes('..') || /\s/.test(trimmed)) {
    throw new RepositoryAdapterError(`Invalid branch name: ${branch}`);
  }
  return trimmed;
}

function isSafeRelativePath(p: string): boolean {
  if (!p || p.includes('\0')) return false;
  const norm = p.replace(/\\/g, '/');
  if (norm.startsWith('/') || /^[a-zA-Z]:\//.test(norm)) return false;
  return !norm.split('/').includes('..');
}

export async function buildPatrolRequestFromSubmission(
  submission: FrontendPatrolSubmission,
  inspector: RepositoryInspector
): Promise<Omit<PatrolRequest, 'runId'>> {
  const url = validateRepositoryUrl(submission.repositoryUrl);
  const branch = validateBranchName(submission.branch);

  const totalBudgetMs = BUDGET_TO_MS[submission.executionBudget];
  if (!totalBudgetMs) {
    throw new RepositoryAdapterError(`Unsupported executionBudget: ${String(submission.executionBudget)}`);
  }

  let inspected: InspectedRepository;
  try {
    inspected = await inspector.inspect(url.toString(), branch);
  } catch (err) {
    throw new RepositoryAdapterError(
      `Repository preparation failed: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  if (!inspected.modules || inspected.modules.length === 0) {
    throw new RepositoryAdapterError('No eligible modules discovered in repository');
  }

  for (const mod of inspected.modules) {
    if (!isSafeRelativePath(mod.sourcePath)) {
      throw new RepositoryAdapterError(`Unsafe module path rejected: ${mod.sourcePath}`);
    }
  }

  const primaryModule = inspected.modules[0]!;
  const maxModules = Math.min(Math.max(submission.advanced?.maxModules ?? 3, 1), inspected.modules.length);
  const perModuleMs = submission.advanced?.perModuleTimeBudgetMinutes
    ? submission.advanced.perModuleTimeBudgetMinutes * 60 * 1000
    : Math.min(Math.floor(totalBudgetMs / maxModules), 15 * 60 * 1000);

  return {
    repository: {
      name: inspected.name,
      branch,
    },
    moduleId: primaryModule.id,
    modulePath: inspected.workspaceDir,
    modules: inspected.modules,
    originalSources: inspected.originalSources,
    strykerTimeBudgetMs: perModuleMs,
    plannerConfig: {
      totalMutationBudgetMs: totalBudgetMs,
      maxModules,
      minModuleBudgetMs: Math.min(5_000, perModuleMs),
    },
    testWriterConfig: {
      tirion: {
        workspaceDir: inspected.workspaceDir,
        approvedTestRoot: 'test',
      },
    },
    sandboxConfig: {
      approvedTestRoot: 'test',
    },
  };
}
