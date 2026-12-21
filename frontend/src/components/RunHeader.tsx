import { Calendar, Clock, GitBranch, Shield } from 'lucide-react';
import type { RunStatus } from '../types/patrol';
import { RunStatusIndicator } from './RunStatusIndicator';

interface RunHeaderProps {
  runNumber: string;
  date: string;
  repository: string;
  branch: string;
  runtime: string;
  humanInterventions: number;
  status: RunStatus;
}

export function RunHeader({
  runNumber,
  date,
  repository,
  branch,
  runtime,
  humanInterventions,
  status,
}: RunHeaderProps) {
  return (
    <header className="space-y-4 border-b border-[var(--border)] pb-7">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <p className="font-mono text-[13px] font-normal uppercase leading-[1.5] tracking-[0.06em] text-[var(--text-muted)]">
            Nightly run / {runNumber}
          </p>
          <h1 className="text-[36px] font-semibold leading-[1.2] tracking-[-0.025em] text-[var(--text-primary)]">
            Morning report
          </h1>
        </div>

        <div className="pt-1 sm:pt-6">
          <RunStatusIndicator status={status} />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[15px] font-normal leading-[1.5] text-[var(--text-secondary)]">
        <span className="inline-flex items-center gap-2">
          <Calendar className="h-4 w-4 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
          <span>{date}</span>
        </span>
        <span className="inline-flex items-center gap-2">
          <GitBranch className="h-4 w-4 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
          <span className="font-mono text-[15px]">
            {repository} / {branch}
          </span>
        </span>
        <span className="inline-flex items-center gap-2">
          <Clock className="h-4 w-4 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
          <span className="tabular-nums">{runtime} runtime</span>
        </span>
        <span className="inline-flex items-center gap-2">
          <Shield className="h-4 w-4 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
          <span className="tabular-nums">
            {humanInterventions} human{' '}
            {humanInterventions === 1 ? 'intervention' : 'interventions'}
          </span>
        </span>
      </div>
    </header>
  );
}
