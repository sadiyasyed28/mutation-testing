import { execFileSync } from 'node:child_process';
import { access } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { DockerSandboxRunner } from '../src/sandbox/docker-sandbox.js';

function isDockerAvailable(): boolean {
  try {
    execFileSync('docker', ['info', '--format', '{{.ServerVersion}}'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

const describeDocker = isDockerAvailable() ? describe : describe.skip;

describeDocker('DockerSandboxRunner (live Docker Engine integration)', () => {
  it('1. verifies live Docker Engine capabilities', async () => {
    const runner = new DockerSandboxRunner();
    const caps = await runner.getIsolationCapabilities();
    expect(caps).toEqual({
      filesystemBounded: true,
      processRestricted: true,
      envSanitized: true,
      networkRestricted: true,
    });
  }, 15_000);

  it('2. executes a harmless command inside node:22-alpine', async () => {
    const runner = new DockerSandboxRunner({
      testCommand: ['node', '-e', 'console.log("hello-from-sandbox")'],
    });
    const sb = await runner.createSandbox();
    try {
      const outcome = await runner.runCandidateTest(sb, 'ignored.test.ts', 15_000);
      expect(outcome.passed).toBe(true);
      expect(outcome.exitCode).toBe(0);
      expect(outcome.summary).toContain('hello-from-sandbox');
    } finally {
      await runner.cleanup(sb);
    }
  }, 20_000);

  it('3. enforces network isolation (--network=none) inside the container', async () => {
    const runner = new DockerSandboxRunner({
      testCommand: [
        'node',
        '-e',
        'fetch("https://1.1.1.1").then(() => process.exit(0)).catch(() => process.exit(42))',
      ],
    });
    const sb = await runner.createSandbox();
    try {
      const outcome = await runner.runCandidateTest(sb, 'net.test.ts', 15_000);
      expect(outcome.passed).toBe(false);
      expect(outcome.exitCode).toBe(42);
    } finally {
      await runner.cleanup(sb);
    }
  }, 20_000);

  it('4. enforces filesystem workspace isolation and cleans up temp dir', async () => {
    const runner = new DockerSandboxRunner({
      testCommand: [
        'node',
        '-e',
        'const fs = require("fs"); if (fs.existsSync("/workspace/marker.txt") && !fs.existsSync("/workspace/package.json")) process.exit(0); process.exit(1);',
      ],
    });
    const sb = await runner.createSandbox();
    await runner.writeCandidateTest(sb, 'marker.txt', 'isolated');
    const outcome = await runner.runCandidateTest(sb, 'marker.txt', 15_000);
    await runner.cleanup(sb);

    expect(outcome.passed).toBe(true);
    await expect(access(sb.rootDir)).rejects.toThrow();
  }, 20_000);

  it('5. passes approvedEnv and excludes host process.env secrets', async () => {
    process.env.HOST_UNAPPROVED_SECRET = 'do-not-leak';
    try {
      const runner = new DockerSandboxRunner({
        approvedEnv: { APPROVED_VAR: 'allowed-value' },
        testCommand: [
          'node',
          '-e',
          'if (process.env.APPROVED_VAR === "allowed-value" && process.env.HOST_UNAPPROVED_SECRET === undefined) process.exit(0); process.exit(1);',
        ],
      });
      const sb = await runner.createSandbox();
      try {
        const outcome = await runner.runCandidateTest(sb, 'env.test.ts', 15_000);
        expect(outcome.passed).toBe(true);
      } finally {
        await runner.cleanup(sb);
      }
    } finally {
      delete process.env.HOST_UNAPPROVED_SECRET;
    }
  }, 20_000);

  it('6. terminates timed-out container and marks timedOut=true', async () => {
    const runner = new DockerSandboxRunner({
      testCommand: ['node', '-e', 'setTimeout(() => {}, 10000)'],
    });
    const sb = await runner.createSandbox();
    try {
      const outcome = await runner.runCandidateTest(sb, 'timeout.test.ts', 500);
      expect(outcome.timedOut).toBe(true);
      expect(outcome.passed).toBe(false);
    } finally {
      await runner.cleanup(sb);
    }
  }, 20_000);
});
