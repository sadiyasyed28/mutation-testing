import { useId, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown, Layers } from 'lucide-react';
import type {
  AttentionItem,
  ExecutionFailure,
  ExecutionSummaryData,
} from '../types/report';
import { AttentionItems } from './AttentionItems';
import { ExecutionFailures } from './ExecutionFailures';
import { ExecutionSummary } from './ExecutionSummary';
import { ModelUsageSection } from './ModelUsageSection';
import type { ModelUsageData } from '../types/report';

interface AdvancedReportsAccordionProps {
  attentionItems: AttentionItem[];
  failures: ExecutionFailure[];
  executionSummary: ExecutionSummaryData;
  modelUsage?: ModelUsageData | null;
  onOpenEvidence?: () => void;
}

export function AdvancedReportsAccordion({
  attentionItems,
  failures,
  executionSummary,
  modelUsage,
  onOpenEvidence,
}: AdvancedReportsAccordionProps) {
  const [isOpen, setIsOpen] = useState(false);
  const triggerId = useId();
  const panelId = useId();

  return (
    <section
      aria-label="Advanced reports"
      className="border-t border-[var(--border)]"
    >
      <button
        id={triggerId}
        type="button"
        aria-expanded={isOpen}
        aria-controls={panelId}
        onClick={() => setIsOpen((prev) => !prev)}
        className="flex min-h-[56px] w-full items-center justify-between gap-4 py-4 text-left transition-opacity hover:opacity-85"
      >
        <span className="inline-flex items-center gap-3">
          <Layers
            className="h-5 w-5 shrink-0 text-[var(--text-primary)]"
            strokeWidth={1.6}
            aria-hidden="true"
          />
          <span className="text-[20px] font-semibold leading-[1.3] tracking-[-0.015em] text-[var(--text-primary)]">
            Advanced reports
          </span>
        </span>

        <span className="inline-flex items-center gap-4">
          <span className="hidden text-[14px] font-normal leading-[1.5] text-[var(--text-secondary)] sm:inline">
            Needs your attention, what went wrong and execution summary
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
            <div className="space-y-8 border-t border-[var(--border)] py-7">
              <div className="grid grid-cols-1 gap-8 lg:grid-cols-2 lg:gap-12">
                <AttentionItems items={attentionItems} />
                <div className="border-t border-[var(--border)] pt-6 lg:border-l lg:border-t-0 lg:pl-10 lg:pt-0">
                  <ExecutionFailures
                    failures={failures}
                    onOpenEvidence={onOpenEvidence}
                  />
                </div>
              </div>

              <div className="border-t border-[var(--border)] pt-6">
                <ExecutionSummary
                  summary={executionSummary}
                  onOpenEvidence={onOpenEvidence}
                />
              </div>

              <div className="border-t border-[var(--border)] pt-6">
                <ModelUsageSection usage={modelUsage} />
              </div>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </section>
  );
}
