import { CheckCircle2, Circle, XCircle } from 'lucide-react';
import type { VerificationChecklistData } from '../types/report';

interface VerificationChecklistProps {
  verification: VerificationChecklistData;
}

interface ChecklistRowProps {
  label: string;
  value: boolean | null;
}

function ChecklistRow({ label, value }: ChecklistRowProps) {
  return (
    <li className="flex items-center gap-2.5 text-[14px] font-normal leading-[1.4] text-[var(--text-primary)]">
      {value === true ? (
        <CheckCircle2
          className="h-4 w-4 shrink-0 text-[var(--status-success)]"
          strokeWidth={1.85}
          aria-hidden="true"
        />
      ) : value === false ? (
        <XCircle
          className="h-4 w-4 shrink-0 text-[var(--status-error)]"
          strokeWidth={1.85}
          aria-hidden="true"
        />
      ) : (
        <Circle
          className="h-4 w-4 shrink-0 text-[var(--text-muted)]"
          strokeWidth={1.75}
          aria-hidden="true"
        />
      )}
      <span className={value === null ? 'text-[var(--text-secondary)]' : undefined}>
        {label}
      </span>
    </li>
  );
}

export function VerificationChecklist({
  verification,
}: VerificationChecklistProps) {
  return (
    <ul className="space-y-2" aria-label="Verification checklist">
      <ChecklistRow
        label="All accepted tests passed"
        value={verification.allAcceptedTestsPassed}
      />
      <ChecklistRow
        label="SonarQube gates passed"
        value={verification.sonarqubeGatesPassed}
      />
      <ChecklistRow
        label="Production code unchanged"
        value={verification.productionCodeUnchanged}
      />
    </ul>
  );
}
