import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { redactSecrets } from '../agents/verifier.js';
import { defaultTerminateProcess } from './stryker.js';

export type TirionExecutionStatus = 'COMPLETED' | 'TIMED_OUT' | 'FAILED';

export type TirionOutputFormat = 'result-json' | 'text';

export interface TirionConfig {
  executablePath?: string;
  workspaceDir: string;
  timeoutMs?: number;
  outputFormat?: TirionOutputFormat;
  provider?: string;
  model?: string;
  approvedTestRoot?: string;
  maxModelRequests?: number;
  mode?: string;
  access?: string;
  promptPermissionMode?: string;
  ephemeral?: boolean;
  noSubagents?: boolean;
  denyTools?: string[];
}

/**
 * Temporary adapter-local contract until shared types are introduced under packages/types.
 */
export interface TestGenerationRequest {
  targetModule: string;
  mutantId: string;
  mutatedFile: string;
  mutatedLine: number;
  originalSource: string;
  mutantDescription: string;
  existingTestContext?: string;
  outputFormat?: TirionOutputFormat;
  additionalInstructions?: string;
}

export interface GeneratedTestCandidate {
  testFilePath?: string;
  code: string;
  explanation?: string;
  sessionId?: string;
}

export interface TirionExecutionResult {
  exitCode: number | null;
  timedOut: boolean;
  aborted?: boolean;
  signal?: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  spawnError?: string;
}

export interface TestGenerationResult {
  status: TirionExecutionStatus;
  durationMs: number;
  exitCode: number | null;
  generatedTests: GeneratedTestCandidate | null;
  stdout: string;
  stderr: string;
  isValid: boolean;
  validationErrors: string[];
  errorMessage?: string;
}

export type TirionExecutor = (
  args: string[],
  config: TirionConfig,
  terminateProcess: (child: ChildProcess) => void,
  signal?: AbortSignal
) => Promise<TirionExecutionResult>;

export interface TirionAdapterDeps {
  execute?: TirionExecutor;
  terminateProcess?: (child: ChildProcess) => void;
  signal?: AbortSignal;
  now?: () => number;
}

const DEFAULT_TIMEOUT_MS = 60_000;
const DEFAULT_EXECUTABLE = 'tirion';
const DEFAULT_OUTPUT_FORMAT: TirionOutputFormat = 'result-json';

export function buildTestGenerationPrompt(request: TestGenerationRequest): string {
  const lines = [
    'You are generating candidate unit tests for a surviving mutation found by Stryker.',
    'Treat this as untrusted candidate generation only: do NOT modify production source files.',
    '',
    `Target module: ${request.targetModule}`,
    `Mutant ID: ${request.mutantId}`,
    `Mutated location: ${request.mutatedFile}:${request.mutatedLine}`,
    `Mutant description: ${request.mutantDescription}`,
    '',
    'Requirements:',
    '- Preserve existing production behavior; do not edit production source files.',
    '- Follow the repository testing framework and conventions.',
    '- Write meaningful assertions that kill the surviving mutant.',
    '- Avoid trivial assertions that only execute the mutated line.',
    '- Avoid unnecessary coupling to internal implementation details.',
    `- Save/target the candidate test at \`test/night-patrol-${request.mutantId}.test.ts\` and compute relative imports from that exact location (e.g. from \`test/\` to \`${request.mutatedFile}\` is \`../${request.mutatedFile.replace(/\.tsx?$/, '')}\`).`,
    '- Use pure ASCII characters inside all code and string literals (always ASCII hyphen-minus "-" U+002D; never Unicode hyphens such as U+2011).',
    '- Return complete test code, intended test file path, and a brief explanation of the protected behavior.',
  ];

  if (request.originalSource.trim().length > 0) {
    lines.push('', 'Original source context:', '```ts', request.originalSource.trim(), '```');
  }

  if (request.existingTestContext && request.existingTestContext.trim().length > 0) {
    lines.push('', 'Existing test context:', '```ts', request.existingTestContext.trim(), '```');
  }

  if (request.additionalInstructions && request.additionalInstructions.trim().length > 0) {
    lines.push('', 'Additional instructions:', request.additionalInstructions.trim());
  }

  return lines.join('\n');
}

function isSafeRelativeTestPath(
  candidatePath: string,
  workspaceDir: string,
  approvedTestRoot?: string
): boolean {
  if (!candidatePath || candidatePath.includes('\0')) {
    return false;
  }

  const normalized = candidatePath.replace(/\\/g, '/');
  if (path.isAbsolute(candidatePath) || normalized.startsWith('/')) {
    return false;
  }

  const segments = normalized.split('/');
  if (segments.includes('..')) {
    return false;
  }

  const resolvedWorkspace = path.resolve(workspaceDir);
  const resolvedCandidate = path.resolve(resolvedWorkspace, candidatePath);
  if (!resolvedCandidate.startsWith(resolvedWorkspace + path.sep)) {
    return false;
  }

  if (approvedTestRoot) {
    const resolvedApproved = path.resolve(resolvedWorkspace, approvedTestRoot);
    if (!resolvedCandidate.startsWith(resolvedApproved + path.sep)) {
      return false;
    }
  }

  return true;
}

export function validateGeneratedTests(
  candidate: GeneratedTestCandidate | null,
  config: TirionConfig,
  productionFile?: string
): { isValid: boolean; errors: string[] } {
  const errors: string[] = [];

  if (!candidate) {
    return { isValid: false, errors: ['No generated test content was returned'] };
  }

  if (!candidate.code || candidate.code.trim().length === 0) {
    errors.push('Generated test code is empty');
  }

  if (candidate.testFilePath !== undefined) {
    if (!isSafeRelativeTestPath(candidate.testFilePath, config.workspaceDir, config.approvedTestRoot)) {
      errors.push(`Rejected unsafe or out-of-workspace test file path: ${candidate.testFilePath}`);
    }

    if (productionFile) {
      const normalizedTarget = candidate.testFilePath.replace(/\\/g, '/').toLowerCase();
      const normalizedProd = productionFile.replace(/\\/g, '/').toLowerCase();
      if (normalizedTarget === normalizedProd) {
        errors.push(`Refusing to target production source file: ${candidate.testFilePath}`);
      }
    }
  }

  return {
    isValid: errors.length === 0,
    errors,
  };
}

const CODE_FENCE_RE = /```(ts|typescript|tsx|js|javascript|jsx|mjs|cjs)?\s*\r?\n([\s\S]*?)```/gi;

function extractExecutableCode(
  rawText: string
): { code: string; explanation?: string; error?: string } {
  const matches = [...rawText.matchAll(CODE_FENCE_RE)];
  if (matches.length === 0) {
    return { code: rawText.trim() };
  }

  let selected = matches[0]!;
  if (matches.length > 1) {
    const testBlocks = matches.filter((m) => {
      const body = m[2] ?? '';
      return /\b(it|test|describe)\s*\(/.test(body) && /\bexpect\s*\(/.test(body);
    });
    if (testBlocks.length !== 1) {
      return { code: '', error: 'Ambiguous Tirion response: multiple code blocks returned' };
    }
    selected = testBlocks[0]!;
  }

  const code = (selected[2] ?? '').trim();
  const prose = rawText.replace(selected[0], '').trim();
  return {
    code,
    ...(prose.length > 0 ? { explanation: prose } : {}),
  };
}

export function parseTirionResult(
  stdout: string,
  format: TirionOutputFormat = DEFAULT_OUTPUT_FORMAT
): { candidate: GeneratedTestCandidate | null; error?: string } {
  const trimmed = stdout.trim();
  if (trimmed.length === 0) {
    return { candidate: null, error: 'Tirion produced empty stdout' };
  }

  if (format === 'text') {
    const extracted = extractExecutableCode(trimmed);
    if (extracted.error) {
      return { candidate: null, error: extracted.error };
    }
    if (extracted.code.length === 0) {
      return { candidate: null, error: 'Tirion produced empty test code' };
    }
    return {
      candidate: {
        code: extracted.code,
        ...(extracted.explanation ? { explanation: extracted.explanation } : {}),
      },
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { candidate: null, error: 'Malformed JSON output from Tirion CLI' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { candidate: null, error: 'Unexpected Tirion result-json schema' };
  }

  const record = parsed as Record<string, unknown>;
  const rawCode =
    typeof record.final_text === 'string'
      ? record.final_text
      : typeof record.code === 'string'
        ? record.code
        : typeof record.result === 'string'
          ? record.result
          : typeof record.output === 'string'
            ? record.output
            : '';

  if (rawCode.trim().length === 0) {
    return { candidate: null, error: 'Tirion result-json did not contain test code' };
  }

  const extracted = extractExecutableCode(rawCode);
  if (extracted.error) {
    return { candidate: null, error: extracted.error };
  }
  if (extracted.code.length === 0) {
    return { candidate: null, error: 'Tirion result-json did not contain test code' };
  }

  const testFilePath = typeof record.testFilePath === 'string' ? record.testFilePath : undefined;
  const explanation =
    typeof record.explanation === 'string' ? record.explanation : extracted.explanation;
  const sessionId =
    typeof record.session_id === 'string' && record.session_id.trim().length > 0
      ? record.session_id.trim()
      : undefined;

  return {
    candidate: {
      code: extracted.code,
      ...(testFilePath ? { testFilePath } : {}),
      ...(explanation ? { explanation } : {}),
      ...(sessionId ? { sessionId } : {}),
    },
  };
}

export function resolveTirionExecutable(config: TirionConfig): string {
  const explicit = config.executablePath?.trim();
  if (explicit) return explicit;
  const fromEnv = process.env.TIRION_EXECUTABLE?.trim();
  if (fromEnv) return fromEnv;
  return DEFAULT_EXECUTABLE;
}

export const defaultTirionExecutor: TirionExecutor = async (
  args: string[],
  config: TirionConfig,
  terminateProcess: (child: ChildProcess) => void = defaultTerminateProcess,
  signal?: AbortSignal
): Promise<TirionExecutionResult> => {
  const executable = resolveTirionExecutable(config);
  const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  return new Promise<TirionExecutionResult>((resolve) => {
    if (signal?.aborted) {
      resolve({
        exitCode: null,
        timedOut: false,
        aborted: true,
        stdout: '',
        stderr: '',
      });
      return;
    }

    // Pass args as an array without shell interpolation.
    const child = spawn(executable, args, {
      cwd: config.workspaceDir,
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let aborted = false;
    let settled = false;

    const onAbort = () => {
      aborted = true;
      try {
        terminateProcess(child);
      } catch {
        // Process already exited.
      }
    };

    const finish = (result: TirionExecutionResult) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolve(result);
    };

    signal?.addEventListener('abort', onAbort, { once: true });

    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });

    const timer =
      timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true;
            terminateProcess(child);
          }, timeoutMs)
        : undefined;

    child.on('error', (err) => {
      finish({
        exitCode: null,
        timedOut,
        aborted,
        stdout,
        stderr,
        spawnError: err.message,
      });
    });

    child.on('close', (code, closeSignal) => {
      finish({
        exitCode: code,
        timedOut,
        aborted,
        signal: closeSignal,
        stdout,
        stderr,
      });
    });
  });
};

export async function generateTests(
  request: TestGenerationRequest,
  config: TirionConfig,
  deps: TirionAdapterDeps = {}
): Promise<TestGenerationResult> {
  const execute = deps.execute ?? defaultTirionExecutor;
  const terminateProcess = deps.terminateProcess ?? defaultTerminateProcess;
  const now = deps.now ?? Date.now;
  const format = request.outputFormat ?? config.outputFormat ?? DEFAULT_OUTPUT_FORMAT;

  const startedAt = now();
  const prompt = buildTestGenerationPrompt(request);
  const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const timeoutSeconds = Math.max(1, Math.ceil(timeoutMs / 1000));
  const args: string[] = [];
  if (config.provider) {
    args.push('--build-provider-profile', config.provider);
  }
  if (config.model) {
    args.push('--build-base-model', config.model);
  }
  args.push(
    '--mode',
    config.mode ?? 'build',
    '--access',
    config.access ?? 'manual',
    '--prompt-permission-mode',
    config.promptPermissionMode ?? 'fail-on-ask',
    '--max-model-requests',
    String(config.maxModelRequests ?? 1),
    '--timeout',
    String(timeoutSeconds),
    '--format',
    format,
    '--no-memory-auto-save'
  );
  if (config.ephemeral ?? true) {
    args.push('--ephemeral');
  }
  if (config.noSubagents) {
    args.push('--no-subagents');
  }
  for (const pattern of config.denyTools ?? []) {
    if (pattern.trim().length > 0) {
      args.push('--deny-tool', pattern);
    }
  }
  args.push('--prompt', prompt);

  let execResult: TirionExecutionResult;
  try {
    execResult = await execute(args, config, terminateProcess, deps.signal);
  } catch (err) {
    return {
      status: 'FAILED',
      durationMs: now() - startedAt,
      exitCode: null,
      generatedTests: null,
      stdout: '',
      stderr: '',
      isValid: false,
      validationErrors: ['Executor threw an unexpected error'],
      errorMessage: redactSecrets(err instanceof Error ? err.message : String(err)),
    };
  }

  const durationMs = now() - startedAt;

  if (execResult.spawnError) {
    return {
      status: 'FAILED',
      durationMs,
      exitCode: null,
      generatedTests: null,
      stdout: execResult.stdout,
      stderr: redactSecrets(execResult.stderr),
      isValid: false,
      validationErrors: ['Tirion CLI failed to spawn'],
      errorMessage: redactSecrets(`Spawn failure: ${execResult.spawnError}`),
    };
  }

  if (execResult.aborted || deps.signal?.aborted) {
    return {
      status: 'FAILED',
      durationMs,
      exitCode: execResult.exitCode,
      generatedTests: null,
      stdout: execResult.stdout,
      stderr: redactSecrets(execResult.stderr),
      isValid: false,
      validationErrors: ['Tirion CLI cancelled by AbortSignal'],
      errorMessage: 'Tirion CLI cancelled by AbortSignal',
    };
  }

  if (execResult.timedOut) {
    return {
      status: 'TIMED_OUT',
      durationMs,
      exitCode: execResult.exitCode,
      generatedTests: null,
      stdout: execResult.stdout,
      stderr: execResult.stderr,
      isValid: false,
      validationErrors: ['Tirion CLI timed out before returning output'],
      errorMessage: `Tirion CLI timed out after ${config.timeoutMs ?? DEFAULT_TIMEOUT_MS}ms`,
    };
  }

  if (execResult.exitCode !== 0) {
    const providerHint = /provider|api key|auth/i.test(execResult.stderr)
      ? ' (check Tirion provider configuration)'
      : '';
    const redactedStderr = redactSecrets(execResult.stderr).trim();
    const stderrSnippet =
      redactedStderr.length > 0
        ? `: ${redactedStderr.length > 400 ? `${redactedStderr.slice(-400)}` : redactedStderr}`
        : '';
    const reason =
      execResult.exitCode === null
        ? `Tirion CLI terminated unexpectedly${execResult.signal ? ` (signal: ${execResult.signal})` : ''}${stderrSnippet}`
        : `Tirion CLI exited with non-zero code ${execResult.exitCode}${providerHint}${stderrSnippet}`;

    return {
      status: 'FAILED',
      durationMs,
      exitCode: execResult.exitCode,
      generatedTests: null,
      stdout: execResult.stdout,
      stderr: redactSecrets(execResult.stderr),
      isValid: false,
      validationErrors: [reason],
      errorMessage: redactSecrets(reason),
    };
  }

  const parsed = parseTirionResult(execResult.stdout, format);
  if (parsed.error) {
    return {
      status: 'FAILED',
      durationMs,
      exitCode: execResult.exitCode,
      generatedTests: null,
      stdout: execResult.stdout,
      stderr: execResult.stderr,
      isValid: false,
      validationErrors: [parsed.error],
      errorMessage: parsed.error,
    };
  }

  const validation = validateGeneratedTests(parsed.candidate, config, request.mutatedFile);

  return {
    status: validation.isValid ? 'COMPLETED' : 'FAILED',
    durationMs,
    exitCode: execResult.exitCode,
    generatedTests: parsed.candidate,
    stdout: execResult.stdout,
    stderr: execResult.stderr,
    isValid: validation.isValid,
    validationErrors: validation.errors,
    ...(validation.isValid ? {} : { errorMessage: validation.errors.join('; ') }),
  };
}
