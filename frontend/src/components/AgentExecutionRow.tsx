import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  Code2,
  FileText,
  FlaskConical,
  GitPullRequest,
  Layers,
  Loader2,
  MinusCircle,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type { AgentExecutionRecord, AgentKey, AgentStatus } from '../types/evidence';

interface AgentExecutionRowProps {
  agent: AgentExecutionRecord;
}

const AGENT_ICON: Record<AgentKey, typeof Layers> = {
  planner: Layers,
  mutator: FlaskConical,
  test_writer: Code2,
  verifier: ShieldCheck,
  pr_agent: GitPullRequest,
  reporter: FileText,
};

function AgentStatusIcon({ status }: { status: AgentStatus }) {
  if (status === 'completed') {
    return (
      <span className="inline-flex items-center gap-1.5" title="Completed">
        <CheckCircle2
          className="h-[18px] w-[18px] text-[var(--status-success)]"
          strokeWidth={1.85}
          aria-hidden="true"
        />
        <span className="sr-only">Completed</span>
      </span>
    );
  }
  if (status === 'running') {
    return (
      <span className="inline-flex items-center gap-1.5" title="Running">
        <Loader2
          className="h-[18px] w-[18px] animate-spin text-[var(--status-running)]"
          strokeWidth={1.85}
          aria-hidden="true"
        />
        <span className="sr-only">Running</span>
      </span>
    );
  }
  if (status === 'interrupted') {
    return (
      <span className="inline-flex items-center gap-1.5" title="Interrupted">
        <AlertTriangle
          className="h-[18px] w-[18px] text-[var(--status-warning)]"
          strokeWidth={1.85}
          aria-hidden="true"
        />
        <span className="sr-only">Interrupted</span>
      </span>
    );
  }
  if (status === 'failed') {
    return (
      <span className="inline-flex items-center gap-1.5" title="Failed">
        <XCircle
          className="h-[18px] w-[18px] text-[var(--status-error)]"
          strokeWidth={1.85}
          aria-hidden="true"
        />
        <span className="sr-only">Failed</span>
      </span>
    );
  }
  if (status === 'skipped') {
    return (
      <span className="inline-flex items-center gap-1.5" title="Skipped">
        <MinusCircle
          className="h-[18px] w-[18px] text-[var(--text-muted)]"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        <span className="sr-only">Skipped</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5" title="Pending">
      <Circle
        className="h-[18px] w-[18px] text-[var(--text-muted)]"
        strokeWidth={1.75}
        aria-hidden="true"
      />
      <span className="sr-only">Pending</span>
    </span>
  );
}

export function AgentExecutionRow({ agent }: AgentExecutionRowProps) {
  const Icon = AGENT_ICON[agent.key];

  return (
    <li className="grid min-h-[48px] grid-cols-[24px_1fr_auto] items-center gap-x-4 gap-y-1.5 py-3 md:grid-cols-[28px_150px_1fr_200px_28px]">
      <span className="flex items-center text-[var(--text-primary)]">
        <Icon className="h-5 w-5" strokeWidth={1.6} aria-hidden="true" />
      </span>

      <span className="text-[16px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
        {agent.name}
      </span>

      <span className="col-start-2 col-end-4 text-[14.5px] leading-snug text-[var(--text-secondary)] md:col-auto">
        {agent.description}
      </span>

      <span className="col-start-2 col-end-3 text-[14.5px] font-medium text-[var(--text-primary)] md:col-auto md:border-l md:border-[var(--border)] md:pl-5">
        {agent.result}
      </span>

      <span className="col-start-3 row-start-1 flex items-center justify-end md:col-auto md:row-auto">
        <AgentStatusIcon status={agent.status} />
      </span>
    </li>
  );
}
