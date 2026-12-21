import { useId, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown, Layers } from 'lucide-react';
import type {
  CrashRecoveryData,
  DetailedAuditLogItem,
  VerificationArtifact,
} from '../types/evidence';
import { CrashRecoveryTimeline } from './CrashRecoveryTimeline';
import { DetailedAuditLogs } from './DetailedAuditLogs';
import { VerificationArtifacts } from './VerificationArtifacts';

interface AdvancedEvidenceAccordionProps {
  crashRecovery: CrashRecoveryData | null;
  artifacts: VerificationArtifact[];
  auditLogs: DetailedAuditLogItem[];
}

export function AdvancedEvidenceAccordion({
  crashRecovery,
  artifacts,
  auditLogs,
}: AdvancedEvidenceAccordionProps) {
  const [isOpen, setIsOpen] = useState(false);
  const triggerId = useId();
  const panelId = useId();

  return (
    <section
      aria-label="Advanced evidence"
      className="rounded-[8px] border border-[var(--border)] bg-[var(--bg-card)]/40"
    >
      <button
        id={triggerId}
        type="button"
        aria-expanded={isOpen}
        aria-controls={panelId}
        onClick={() => setIsOpen((prev) => !prev)}
        className="flex min-h-[54px] w-full items-center justify-between gap-4 px-5 py-3 text-left transition-colors hover:bg-[var(--bg-hover)]/60"
      >
        <span className="inline-flex items-center gap-3">
          <Layers
            className="h-5 w-5 shrink-0 text-[var(--text-primary)]"
            strokeWidth={1.6}
            aria-hidden="true"
          />
          <span className="text-[16px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
            Advanced evidence
          </span>
        </span>

        <span className="inline-flex items-center gap-4">
          <span className="hidden text-[13px] text-[var(--text-secondary)] sm:inline">
            Crash recovery, verification artifacts and detailed logs
          </span>
          <ChevronDown
            className={`h-4 w-4 shrink-0 text-[var(--text-secondary)] transition-transform duration-200 ${
              isOpen ? 'rotate-180' : ''
            }`}
            strokeWidth={1.75}
            aria-hidden="true"
          />
        </span>
      </button>

      <AnimatePresence initial={false}>
        {isOpen ? (
          <motion.div
            id={panelId}
            role="region"
            aria-labelledby={triggerId}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden"
          >
            <div className="grid grid-cols-1 gap-10 border-t border-[var(--border)] px-5 py-7 lg:grid-cols-2 lg:gap-12">
              <CrashRecoveryTimeline recovery={crashRecovery} />

              <div className="space-y-8 border-t border-[var(--border)] pt-6 lg:border-l lg:border-t-0 lg:pl-10 lg:pt-0">
                <VerificationArtifacts artifacts={artifacts} />
                <DetailedAuditLogs items={auditLogs} />
              </div>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </section>
  );
}
