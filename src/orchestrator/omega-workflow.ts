import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

export type ModuleWorkflowState =
  | 'queued'
  | 'mutating'
  | 'writing'
  | 'verifying'
  | 'accepted'
  | 'rejected'
  | 'skipped'
  | 'failed';

export interface ModuleCheckpoint {
  moduleId: string;
  state: ModuleWorkflowState;
  attempts: number;
  updatedAt: string;
  idempotencyKey: string;
  errorMessage?: string;
}

export interface WorkflowCheckpoint {
  runId: string;
  createdAt: string;
  updatedAt: string;
  modules: Record<string, ModuleCheckpoint>;
  completedOrder: string[];
}

export interface WorkflowModuleHandlers {
  mutate: (moduleId: string) => Promise<{ ok: boolean; error?: string }>;
  writeTests: (moduleId: string) => Promise<{ ok: boolean; error?: string }>;
  verify: (moduleId: string) => Promise<{ accepted: boolean; error?: string }>;
  publishPr?: (moduleId: string) => Promise<void>;
}

export interface WorkflowRunResult {
  runId: string;
  resumed: boolean;
  checkpointPath: string;
  modules: Record<string, ModuleCheckpoint>;
  completedModules: string[];
  interrupted: boolean;
}

const TERMINAL_STATES = new Set<ModuleWorkflowState>([
  'accepted',
  'rejected',
  'skipped',
  'failed',
]);

async function writeCheckpointAtomic(filePath: string, data: WorkflowCheckpoint): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.tmp`;
  await writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
  await rename(tmpPath, filePath);
}

export async function loadCheckpoint(filePath: string): Promise<WorkflowCheckpoint | null> {
  try {
    const raw = await readFile(filePath, 'utf-8');
    return JSON.parse(raw) as WorkflowCheckpoint;
  } catch {
    return null;
  }
}

export async function runCheckpointedWorkflow(params: {
  runId: string;
  moduleIds: string[];
  checkpointPath: string;
  handlers: WorkflowModuleHandlers;
  signal?: AbortSignal;
}): Promise<WorkflowRunResult> {
  const { runId, moduleIds, checkpointPath, handlers, signal } = params;
  const now = () => new Date().toISOString();

  let checkpoint = await loadCheckpoint(checkpointPath);
  const resumed = checkpoint !== null;

  if (!checkpoint) {
    checkpoint = {
      runId,
      createdAt: now(),
      updatedAt: now(),
      modules: Object.fromEntries(
        moduleIds.map((id) => [
          id,
          {
            moduleId: id,
            state: 'queued' as ModuleWorkflowState,
            attempts: 0,
            updatedAt: now(),
            idempotencyKey: `${runId}:${id}`,
          },
        ])
      ),
      completedOrder: [],
    };
    await writeCheckpointAtomic(checkpointPath, checkpoint);
  }

  const updateModule = async (
    moduleId: string,
    state: ModuleWorkflowState,
    errorMessage?: string
  ) => {
    const existing = checkpoint!.modules[moduleId] ?? {
      moduleId,
      state: 'queued',
      attempts: 0,
      updatedAt: now(),
      idempotencyKey: `${runId}:${moduleId}`,
    };
    checkpoint!.modules[moduleId] = {
      ...existing,
      state,
      updatedAt: now(),
      ...(errorMessage ? { errorMessage } : {}),
    };
    if (TERMINAL_STATES.has(state) && !checkpoint!.completedOrder.includes(moduleId)) {
      checkpoint!.completedOrder.push(moduleId);
    }
    checkpoint!.updatedAt = now();
    await writeCheckpointAtomic(checkpointPath, checkpoint!);
  };

  let interrupted = false;

  for (const moduleId of moduleIds) {
    if (signal?.aborted) {
      interrupted = true;
      break;
    }

    const current = checkpoint.modules[moduleId];
    if (current && TERMINAL_STATES.has(current.state)) {
      // Do not repeat completed modules on resume.
      continue;
    }

    checkpoint.modules[moduleId] = {
      ...(current ?? {
        moduleId,
        state: 'queued',
        attempts: 0,
        updatedAt: now(),
        idempotencyKey: `${runId}:${moduleId}`,
      }),
      attempts: (current?.attempts ?? 0) + 1,
    };

    await updateModule(moduleId, 'mutating');
    const mutRes = await handlers.mutate(moduleId);
    if (!mutRes.ok) {
      await updateModule(moduleId, 'failed', mutRes.error ?? 'Mutation failed');
      continue;
    }

    if (signal?.aborted) {
      interrupted = true;
      break;
    }

    await updateModule(moduleId, 'writing');
    const writeRes = await handlers.writeTests(moduleId);
    if (!writeRes.ok) {
      await updateModule(moduleId, 'failed', writeRes.error ?? 'Test generation failed');
      continue;
    }

    if (signal?.aborted) {
      interrupted = true;
      break;
    }

    await updateModule(moduleId, 'verifying');
    const verRes = await handlers.verify(moduleId);
    if (verRes.accepted) {
      if (handlers.publishPr) {
        await handlers.publishPr(moduleId);
      }
      await updateModule(moduleId, 'accepted');
    } else {
      await updateModule(moduleId, 'rejected', verRes.error ?? 'Verification rejected');
    }
  }

  return {
    runId,
    resumed,
    checkpointPath,
    modules: checkpoint.modules,
    completedModules: checkpoint.completedOrder,
    interrupted,
  };
}
