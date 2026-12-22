import { access } from 'node:fs/promises';
import { describe, expect, it, vi } from 'vitest';
import { verifyCandidateTest } from '../src/agents/verifier.js';
import { DockerSandboxRunner } from '../src/sandbox/docker-sandbox.js';

describe('DockerSandboxRunner', () => {
  it('1. probes Docker daemon and reports full capabilities when available', async () => {
    const runner = new DockerSandboxRunner({}, {
      runDocker: vi.fn().mockResolvedValue({ exitCode: 0, stdout: '27.0.0', stderr: '', timedOut: false }),
    });
    const caps = await runner.getIsolationCapabilities();
    expect(caps).toEqual({
      filesystemBounded: true,
      processRestricted: true,
      envSanitized: true,
      networkRestricted: true,
    });
  });

  it('2. fails closed when Docker runtime is missing (ENOENT)', async () => {
    const runner = new DockerSandboxRunner({}, {
      runDocker: vi.fn().mockResolvedValue({
        exitCode: null,
        stdout: '',
        stderr: '',
        timedOut: false,
        spawnError: 'spawn docker ENOENT',
      }),
    });
    const caps = await runner.getIsolationCapabilities();
    expect(caps.networkRestricted).toBe(false);
    expect(caps.filesystemBounded).toBe(false);

    const res = await verifyCandidateTest(
      {
        candidateId: 'c1',
        candidate: {
          mutantId: 'm1',
          moduleId: 'pricing',
          sourceFile: 'src/a.ts',
          sourceLine: 1,
          testFilePath: 'test/a.test.ts',
          code: 'it("x", () => {});',
          rawStdout: '{}',
          isUntrustedCandidate: true,
        },
        originalSource: 'a',
        mutatedSource: 'b',
        sandboxConfig: { approvedTestRoot: 'test' },
      },
      { sandboxRunner: runner }
    );
    expect(res.status).toBe('BLOCKED');
    expect(res.failureClassification).toBe('BLOCKED_SANDBOX_UNAVAILABLE');
  });

  it('3. enforces filesystem boundary on writeCandidateTest', async () => {
    const runner = new DockerSandboxRunner();
    const sb = await runner.createSandbox();
    try {
      await expect(runner.writeCandidateTest(sb, '../escape.ts', 'bad')).rejects.toThrow(
        /escapes sandbox boundary/i
      );
    } finally {
      await runner.cleanup(sb);
    }
  });

  it('4. passes --network=none, --cap-drop=ALL, and only approvedEnv', async () => {
    const runDocker = vi.fn().mockResolvedValue({ exitCode: 0, stdout: 'ok', stderr: '', timedOut: false });
    const runner = new DockerSandboxRunner({ approvedEnv: { NODE_ENV: 'test' } }, { runDocker });
    const sb = await runner.createSandbox();
    try {
      await runner.runCandidateTest(sb, 'test/a.test.ts', 5000);
      const args = runDocker.mock.calls[0]?.[0] as string[];
      expect(args).toContain('--network=none');
      expect(args).toContain('--cap-drop=ALL');
      expect(args).toContain('--security-opt=no-new-privileges:true');
      expect(args).toContain('NODE_ENV=test');
    } finally {
      await runner.cleanup(sb);
    }
  });

  it('5. forces container removal on timeout and cleans up temp workspace', async () => {
    const runDocker = vi
      .fn()
      .mockResolvedValueOnce({ exitCode: null, stdout: '', stderr: '', timedOut: true })
      .mockResolvedValueOnce({ exitCode: 0, stdout: '', stderr: '', timedOut: false });

    const runner = new DockerSandboxRunner({}, { runDocker });
    const sb = await runner.createSandbox();
    const outcome = await runner.runCandidateTest(sb, 'test/a.test.ts', 100);
    await runner.cleanup(sb);

    expect(outcome.timedOut).toBe(true);
    expect(outcome.passed).toBe(false);
    expect(runDocker).toHaveBeenCalledTimes(2);
    expect(runDocker.mock.calls[1]?.[0]?.slice(0, 2)).toEqual(['rm', '-f']);
    await expect(access(sb.rootDir)).rejects.toThrow();
  });

  it('6. mounts nodeModulesVolume read-only at /workspace/node_modules:ro when provided', async () => {
    const runDocker = vi.fn().mockResolvedValue({ exitCode: 0, stdout: 'ok', stderr: '', timedOut: false });
    const runner = new DockerSandboxRunner({ nodeModulesVolume: 'night-patrol-nm-test123' }, { runDocker });
    const sb = await runner.createSandbox();
    try {
      await runner.runCandidateTest(sb, 'test/a.test.ts', 5000);
      const args = runDocker.mock.calls[0]?.[0] as string[];
      expect(args).toContain('night-patrol-nm-test123:/workspace/node_modules:ro');
    } finally {
      await runner.cleanup(sb);
    }
  });
});
