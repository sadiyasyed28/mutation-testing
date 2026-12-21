import { ArrowRight } from 'lucide-react';
import { MutationProgressBar } from './MutationProgressBar';

interface MutationScoreSectionProps {
  beforeScore: number | null;
  afterScore: number | null;
}

export function MutationScoreSection({
  beforeScore,
  afterScore,
}: MutationScoreSectionProps) {
  const delta =
    beforeScore !== null && afterScore !== null ? afterScore - beforeScore : null;

  return (
    <section
      aria-label="Mutation score"
      className="grid grid-cols-1 items-center gap-6 border-b border-[var(--border)] py-5 lg:grid-cols-2 lg:gap-10"
    >
      <div className="space-y-1.5 lg:border-r lg:border-[var(--border)] lg:pr-10">
        <p className="text-[18px] font-semibold leading-[1.3] tracking-[-0.015em] text-[var(--text-primary)]">
          Mutation score
        </p>

        <div className="flex flex-wrap items-baseline gap-3 text-[44px] font-semibold leading-[1.05] tracking-[-0.03em] tabular-nums sm:text-[48px]">
          <span className="text-[var(--text-muted)]">
            {beforeScore === null ? '—' : `${beforeScore}%`}
          </span>
          <ArrowRight
            className="h-6 w-6 self-center text-[var(--text-secondary)] sm:h-7 sm:w-7"
            strokeWidth={2}
            aria-hidden="true"
          />
          <span className="text-[var(--text-primary)]">
            {afterScore === null ? 'Pending' : `${afterScore}%`}
          </span>
        </div>

        <p
          className="text-[14px] font-medium leading-[1.4]"
          style={{
            color:
              delta === null
                ? 'var(--text-muted)'
                : delta > 0
                  ? 'var(--status-success)'
                  : delta < 0
                    ? 'var(--status-error)'
                    : 'var(--text-secondary)',
          }}
        >
          {delta === null
            ? 'Pending final measurement'
            : `${delta > 0 ? '+' : ''}${delta} percentage ${
                Math.abs(delta) === 1 ? 'point' : 'points'
              }`}
        </p>
      </div>

      <div className="space-y-3">
        <MutationProgressBar
          label="Before patrol"
          value={beforeScore}
          tone="neutral"
        />
        <MutationProgressBar
          label="After patrol"
          value={afterScore}
          tone="success"
        />
      </div>
    </section>
  );
}
