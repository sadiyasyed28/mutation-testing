import { describe, expect, it, vi } from 'vitest';
import {
  buildDockerStrykerArgs,
  runStrykerInDocker,
  toContainerConfigPath,
} from '../src/sandbox/docker-stryker.js';

describe('runStrykerInDocker', () => {
  it('1. converts Windows config path to container POSIX path', () => {
    const converted = toContainerConfigPath(
      'C:\\temp\\night-patrol-repo-1',
      'C:\\temp\\night-patrol-repo-1\\stryker.patrol.config.json'
    );
    expect(converted).toBe('/workspace/stryker.patrol.config.json');
  });

  it('2. builds hardened Docker args with --network=none and read-only node_modules volume', () => {
    const args = buildDockerStrykerArgs({
      workspaceDir: 'C:\\temp\\repo',
      containerName: 'night-patrol-stryker-abc',
      config: {
        nodeModulesVolume: 'night-patrol-nm-abc',
        configFile: 'C:\\temp\\repo\\stryker.patrol.config.json',
      },
    });

    expect(args).toContain('--network=none');
    expect(args).toContain('--cap-drop=ALL');
    expect(args).toContain('--security-opt=no-new-privileges:true');
    expect(args).toContain('night-patrol-nm-abc:/workspace/node_modules:ro');
    expect(args).toContain('/workspace/stryker.patrol.config.json');
  });

  it('3. fails explicitly when nodeModulesVolume is missing', async () => {
    const res = await runStrykerInDocker('C:\\temp\\repo', 5000, { nodeModulesVolume: '' });
    expect(res.status).toBe('FAILED');
    expect(res.errorMessage).toMatch(/nodeModulesVolume/i);
  });

  it('4. parses a valid mutation report on successful containerized execution', async () => {
    const reportJson = JSON.stringify({
      files: {
        'src/discount.ts': {
          mutants: [
            { id: '1', mutatorName: 'EqualityOperator', status: 'Killed', location: { start: { line: 2 } } },
            { id: '2', mutatorName: 'EqualityOperator', status: 'Survived', location: { start: { line: 5 } } },
          ],
        },
      },
    });

    const res = await runStrykerInDocker(
      '/tmp/repo',
      10_000,
      { nodeModulesVolume: 'night-patrol-nm-1' },
      {
        runDocker: vi.fn().mockResolvedValue({ exitCode: 0, stdout: 'done', stderr: '', timedOut: false }),
        readReport: vi.fn().mockResolvedValue(reportJson),
      }
    );

    expect(res.status).toBe('COMPLETED');
    expect(res.total).toBe(2);
    expect(res.killed).toBe(1);
    expect(res.survived).toBe(1);
    expect(res.mutationScore).toBe(50);
  });

  it('5. removes container and returns TIMED_OUT when execution times out without report', async () => {
    const runDocker = vi
      .fn()
      .mockResolvedValueOnce({ exitCode: null, stdout: '', stderr: '', timedOut: true })
      .mockResolvedValueOnce({ exitCode: 0, stdout: '', stderr: '', timedOut: false });

    const res = await runStrykerInDocker(
      '/tmp/repo',
      500,
      { nodeModulesVolume: 'night-patrol-nm-1' },
      {
        runDocker,
        readReport: vi.fn().mockRejectedValue(new Error('ENOENT')),
      }
    );

    expect(res.status).toBe('TIMED_OUT');
    expect(runDocker).toHaveBeenCalledTimes(2);
    expect(runDocker.mock.calls[1]?.[0]?.slice(0, 2)).toEqual(['rm', '-f']);
  });

  it('6. removes container and returns FAILED when AbortSignal cancels Stryker', async () => {
    const controller = new AbortController();
    const runDocker = vi
      .fn()
      .mockResolvedValueOnce({ exitCode: null, stdout: '', stderr: '', timedOut: false, aborted: true })
      .mockResolvedValueOnce({ exitCode: 0, stdout: '', stderr: '', timedOut: false });

    const res = await runStrykerInDocker(
      '/tmp/repo',
      10_000,
      { nodeModulesVolume: 'night-patrol-nm-1' },
      { runDocker, signal: controller.signal }
    );

    expect(res.status).toBe('FAILED');
    expect(res.errorMessage).toMatch(/cancelled/i);
    expect(runDocker).toHaveBeenCalledTimes(2);
    expect(runDocker.mock.calls[1]?.[0]?.slice(0, 2)).toEqual(['rm', '-f']);
  });
});
