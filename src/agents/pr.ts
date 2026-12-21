import { redactSecrets } from './verifier.js';

export interface PrCandidateInput {
  runId: string;
  moduleId: string;
  baseBranch: string;
  changedFiles: Array<{ path: string; content: string }>;
  verificationAccepted: boolean;
  sonarGatePassed: boolean;
  regressionPassed: boolean;
  mutationScoreBefore: number;
  mutationScoreAfter: number;
  coverageBefore: number;
  coverageAfter: number;
  survivorsKilled: number;
  testsAdded: number;
  runLogRef: string;
}

export interface PrGitClient {
  branchExists: (branchName: string) => Promise<boolean>;
  createBranchAndCommit: (
    branchName: string,
    baseBranch: string,
    files: Array<{ path: string; content: string }>,
    commitMessage: string
  ) => Promise<string>;
  findOpenPrByBranch: (branchName: string) => Promise<{ number: number; url: string } | null>;
  createPullRequest: (params: {
    title: string;
    body: string;
    head: string;
    base: string;
  }) => Promise<{ number: number; url: string }>;
}

export interface PrAgentResult {
  status: 'CREATED' | 'EXISTING' | 'REJECTED' | 'FAILED';
  branchName: string;
  idempotencyKey: string;
  prNumber?: number;
  prUrl?: string;
  commitSha?: string;
  rejectionReasons: string[];
  errorMessage?: string;
}

function isApprovedTestFile(filePath: string): boolean {
  const norm = filePath.replace(/\\/g, '/');
  if (norm.startsWith('/') || norm.split('/').includes('..')) {
    return false;
  }
  return /\.(test|spec)\.(ts|tsx|js|jsx|mjs|cjs)$/i.test(norm);
}

export function validatePrGates(input: PrCandidateInput): string[] {
  const reasons: string[] = [];

  if (!input.verificationAccepted) {
    reasons.push('Verifier did not accept the candidate');
  }
  if (!input.sonarGatePassed) {
    reasons.push('SonarQube quality gate did not pass');
  }
  if (!input.regressionPassed) {
    reasons.push('Regression tests did not pass');
  }
  if (input.coverageAfter < input.coverageBefore) {
    reasons.push(`Coverage dropped (${input.coverageBefore}% -> ${input.coverageAfter}%)`);
  }
  if (input.mutationScoreAfter <= input.mutationScoreBefore) {
    reasons.push(
      `Mutation score did not improve (${input.mutationScoreBefore}% -> ${input.mutationScoreAfter}%)`
    );
  }
  if (input.changedFiles.length === 0) {
    reasons.push('No test files to commit');
  }
  for (const file of input.changedFiles) {
    if (!isApprovedTestFile(file.path)) {
      reasons.push(`Diff guard rejected non-test file: ${file.path}`);
    }
  }

  return reasons;
}

export function buildPrDescription(input: PrCandidateInput): string {
  const covDelta = (input.coverageAfter - input.coverageBefore).toFixed(2);
  return [
    `## Mutation Testing Night Patrol — \`${input.moduleId}\``,
    '',
    `- **Target Module:** \`${input.moduleId}\``,
    `- **Mutation Score:** ${input.mutationScoreBefore}% → ${input.mutationScoreAfter}%`,
    `- **Survivors Killed:** ${input.survivorsKilled}`,
    `- **Tests Added:** ${input.testsAdded}`,
    `- **SonarQube Gate:** ${input.sonarGatePassed ? 'PASSED' : 'FAILED'}`,
    `- **Coverage Change:** ${input.coverageBefore}% → ${input.coverageAfter}% (${Number(covDelta) >= 0 ? '+' : ''}${covDelta}%)`,
    `- **Verification Outcome:** ${input.verificationAccepted ? 'ACCEPTED' : 'REJECTED'}`,
    `- **Run Log Reference:** \`${input.runLogRef}\``,
  ].join('\n');
}

export async function createModulePullRequest(
  input: PrCandidateInput,
  client: PrGitClient
): Promise<PrAgentResult> {
  const idempotencyKey = `${input.runId}:${input.moduleId}`;
  const branchName = `night-patrol/${input.runId}-${input.moduleId}`.replace(/[^a-zA-Z0-9/_-]/g, '-');

  const rejectionReasons = validatePrGates(input);
  if (rejectionReasons.length > 0) {
    return {
      status: 'REJECTED',
      branchName,
      idempotencyKey,
      rejectionReasons,
    };
  }

  try {
    const existingPr = await client.findOpenPrByBranch(branchName);
    if (existingPr) {
      return {
        status: 'EXISTING',
        branchName,
        idempotencyKey,
        prNumber: existingPr.number,
        prUrl: existingPr.url,
        rejectionReasons: [],
      };
    }

    const exists = await client.branchExists(branchName);
    let commitSha: string | undefined;
    if (!exists) {
      commitSha = await client.createBranchAndCommit(
        branchName,
        input.baseBranch,
        input.changedFiles,
        `test(${input.moduleId}): add mutation-killing tests [${idempotencyKey}]`
      );
    }

    const pr = await client.createPullRequest({
      title: `test(${input.moduleId}): improve mutation score (${input.mutationScoreBefore}% → ${input.mutationScoreAfter}%)`,
      body: buildPrDescription(input),
      head: branchName,
      base: input.baseBranch,
    });

    return {
      status: 'CREATED',
      branchName,
      idempotencyKey,
      prNumber: pr.number,
      prUrl: pr.url,
      ...(commitSha ? { commitSha } : {}),
      rejectionReasons: [],
    };
  } catch (err) {
    return {
      status: 'FAILED',
      branchName,
      idempotencyKey,
      rejectionReasons: [],
      errorMessage: redactSecrets(err instanceof Error ? err.message : String(err)),
    };
  }
}
