import type { VerificationChecklistData } from '../types/report';
import { VerificationChecklist } from './VerificationChecklist';

interface OvernightSummaryProps {
  narrative: string;
  verification: VerificationChecklistData;
}

export function OvernightSummary({
  narrative,
  verification,
}: OvernightSummaryProps) {
  return (
    <section
      aria-label="Overnight summary"
      className="grid grid-cols-1 gap-5 border-b border-[var(--border)] py-5 lg:grid-cols-[65%_35%] lg:items-center lg:gap-0"
    >
      <div className="space-y-2 lg:pr-10">
        <h2 className="text-[18px] font-semibold leading-[1.3] tracking-[-0.015em] text-[var(--text-primary)] sm:text-[20px]">
          Overnight summary
        </h2>
        <p className="text-[14.5px] font-normal leading-[1.5] text-[var(--text-secondary)]">
          {narrative}
        </p>
      </div>

      <div className="border-t border-[var(--border)] pt-4 lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0">
        <VerificationChecklist verification={verification} />
      </div>
    </section>
  );
}
