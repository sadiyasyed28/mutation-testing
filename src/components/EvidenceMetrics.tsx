import { CheckCircle2 } from 'lucide-react';

interface EvidenceMetricsProps {
  unattendedRuntime: string;
  qualifyingRequirementMet: boolean;
  qualifyingRequirementLabel: string;
  humanInterventions: number | null;
  heartbeatCoverage: number | null;
  duplicateWork: number | null;
}

export function EvidenceMetrics({
  unattendedRuntime,
  qualifyingRequirementMet,
  qualifyingRequirementLabel,
  humanInterventions,
  heartbeatCoverage,
  duplicateWork,
}: EvidenceMetricsProps) {
  return (
    <section
      aria-label="Execution verification metrics"
      className="grid grid-cols-1 gap-6 border-b border-[var(--border)] py-6 sm:grid-cols-2 sm:gap-y-6 lg:grid-cols-4 lg:gap-0"
    >
      {/* Metric 1: Unattended runtime */}
      <div className="space-y-1 lg:pr-6">
        <p className="text-[14px] text-[var(--text-secondary)]">Unattended runtime</p>
        <p className="text-[32px] font-semibold leading-[1.15] tracking-[-0.025em] text-[var(--text-primary)]">
          {unattendedRuntime}
        </p>
        {qualifyingRequirementMet ? (
          <p className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--status-success)]">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
            <span>{qualifyingRequirementLabel}</span>
          </p>
        ) : (
          <p className="text-[13px] text-[var(--text-muted)]">
            {qualifyingRequirementLabel}
          </p>
        )}
      </div>

      {/* Metric 2: Human interventions */}
      <div className="space-y-1 border-t border-[var(--border)] pt-5 sm:border-t-0 sm:pt-0 lg:border-l lg:px-6">
        <p className="text-[14px] text-[var(--text-secondary)]">Human interventions</p>
        <p className="text-[32px] font-semibold leading-[1.15] tracking-[-0.025em] text-[var(--text-primary)]">
          {humanInterventions === null ? '—' : humanInterventions}
        </p>
        <p className="text-[13px] text-[var(--text-muted)]">
          {humanInterventions === 0
            ? 'No recorded human inputs'
            : humanInterventions === null
              ? 'Audit log unavailable'
              : 'Recorded human inputs'}
        </p>
      </div>

      {/* Metric 3: Heartbeat coverage */}
      <div className="space-y-1 border-t border-[var(--border)] pt-5 lg:border-l lg:border-t-0 lg:px-6 lg:pt-0">
        <p className="text-[14px] text-[var(--text-secondary)]">Heartbeat coverage</p>
        <p className="text-[32px] font-semibold leading-[1.15] tracking-[-0.025em] text-[var(--text-primary)]">
          {heartbeatCoverage === null ? '—' : `${heartbeatCoverage}%`}
        </p>
        <p className="text-[13px] text-[var(--text-muted)]">
          {heartbeatCoverage === 100
            ? 'All expected heartbeats received'
            : heartbeatCoverage === null
              ? 'Pending heartbeat data'
              : 'Partial heartbeat coverage'}
        </p>
      </div>

      {/* Metric 4: Duplicate work */}
      <div className="space-y-1 border-t border-[var(--border)] pt-5 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
        <p className="text-[14px] text-[var(--text-secondary)]">Duplicate work</p>
        <p className="text-[32px] font-semibold leading-[1.15] tracking-[-0.025em] text-[var(--text-primary)]">
          {duplicateWork === null ? '—' : duplicateWork}
        </p>
        <p className="text-[13px] text-[var(--text-muted)]">
          {duplicateWork === 0
            ? 'No repeated completed modules'
            : duplicateWork === null
              ? 'Unavailable'
              : 'Repeated completed modules'}
        </p>
      </div>
    </section>
  );
}
