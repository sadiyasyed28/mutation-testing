import { useId, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown, SlidersHorizontal } from 'lucide-react';
import type { AdvancedPatrolConfig } from '../types/patrol';

interface AdvancedSettingsProps {
  config: AdvancedPatrolConfig;
  defaults: AdvancedPatrolConfig;
  onChange: (next: AdvancedPatrolConfig) => void;
  disabled?: boolean;
}

export function AdvancedSettings({
  config,
  defaults,
  onChange,
  disabled = false,
}: AdvancedSettingsProps) {
  const [isOpen, setIsOpen] = useState(false);
  const panelId = useId();
  const triggerId = useId();

  const updateField = <K extends keyof AdvancedPatrolConfig>(
    key: K,
    value: AdvancedPatrolConfig[K],
  ) => {
    onChange({ ...config, [key]: value });
  };

  return (
    <div className="overflow-hidden rounded-[7px] border border-[var(--border-input)] bg-[var(--bg-input)]">
      <button
        id={triggerId}
        type="button"
        aria-expanded={isOpen}
        aria-controls={panelId}
        disabled={disabled}
        onClick={() => setIsOpen((prev) => !prev)}
        className="flex h-11 w-full items-center justify-between px-3.5 text-left text-[13px] font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-60"
      >
        <span className="inline-flex items-center gap-2.5">
          <SlidersHorizontal
            className="h-4 w-4 text-[var(--text-secondary)]"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span>Advanced settings</span>
        </span>
        <ChevronDown
          className={`h-4 w-4 text-[var(--text-secondary)] transition-transform duration-200 ${
            isOpen ? 'rotate-180' : ''
          }`}
          strokeWidth={1.75}
          aria-hidden="true"
        />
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
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden"
          >
            <div className="space-y-4 border-t border-[var(--border)] px-3.5 py-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <label
                    htmlFor={`${panelId}-spending-cap`}
                    className="block text-[12px] font-medium text-[var(--text-secondary)]"
                  >
                    Model spending cap ($)
                  </label>
                  <input
                    id={`${panelId}-spending-cap`}
                    type="number"
                    min="0"
                    step="0.5"
                    placeholder={
                      defaults.modelSpendingCap !== undefined
                        ? String(defaults.modelSpendingCap)
                        : 'Backend default'
                    }
                    value={config.modelSpendingCap ?? ''}
                    onChange={(e) =>
                      updateField(
                        'modelSpendingCap',
                        e.target.value === '' ? undefined : Number(e.target.value),
                      )
                    }
                    disabled={disabled}
                    className="h-9 w-full rounded-[6px] border border-[var(--border-input)] bg-[var(--bg-card)] px-3 font-mono text-[13px] text-[var(--text-primary)] placeholder:font-sans placeholder:text-[var(--text-muted)] focus:border-[var(--border-hover)] focus:outline-none disabled:opacity-60"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor={`${panelId}-module-budget`}
                    className="block text-[12px] font-medium text-[var(--text-secondary)]"
                  >
                    Per-module budget (min)
                  </label>
                  <input
                    id={`${panelId}-module-budget`}
                    type="number"
                    min="1"
                    step="1"
                    placeholder={
                      defaults.perModuleTimeBudgetMinutes !== undefined
                        ? String(defaults.perModuleTimeBudgetMinutes)
                        : 'Backend default'
                    }
                    value={config.perModuleTimeBudgetMinutes ?? ''}
                    onChange={(e) =>
                      updateField(
                        'perModuleTimeBudgetMinutes',
                        e.target.value === '' ? undefined : Number(e.target.value),
                      )
                    }
                    disabled={disabled}
                    className="h-9 w-full rounded-[6px] border border-[var(--border-input)] bg-[var(--bg-card)] px-3 font-mono text-[13px] text-[var(--text-primary)] placeholder:font-sans placeholder:text-[var(--text-muted)] focus:border-[var(--border-hover)] focus:outline-none disabled:opacity-60"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor={`${panelId}-max-modules`}
                    className="block text-[12px] font-medium text-[var(--text-secondary)]"
                  >
                    Maximum modules
                  </label>
                  <input
                    id={`${panelId}-max-modules`}
                    type="number"
                    min="1"
                    step="1"
                    placeholder={
                      defaults.maxModules !== undefined
                        ? String(defaults.maxModules)
                        : 'Backend default'
                    }
                    value={config.maxModules ?? ''}
                    onChange={(e) =>
                      updateField(
                        'maxModules',
                        e.target.value === '' ? undefined : Number(e.target.value),
                      )
                    }
                    disabled={disabled}
                    className="h-9 w-full rounded-[6px] border border-[var(--border-input)] bg-[var(--bg-card)] px-3 font-mono text-[13px] text-[var(--text-primary)] placeholder:font-sans placeholder:text-[var(--text-muted)] focus:border-[var(--border-hover)] focus:outline-none disabled:opacity-60"
                  />
                </div>
              </div>

              <div className="space-y-1.5 border-t border-[var(--border)] pt-3">
                <label
                  htmlFor={`${panelId}-delivery`}
                  className="block text-[12px] font-medium text-[var(--text-secondary)]"
                >
                  Report delivery (optional)
                </label>
                <input
                  id={`${panelId}-delivery`}
                  type="text"
                  placeholder="Configured by backend if supported"
                  value={config.reportDeliveryTarget ?? ''}
                  onChange={(e) =>
                    updateField(
                      'reportDeliveryTarget',
                      e.target.value === '' ? undefined : e.target.value,
                    )
                  }
                  disabled={disabled}
                  className="h-9 w-full rounded-[6px] border border-[var(--border-input)] bg-[var(--bg-card)] px-3 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-hover)] focus:outline-none disabled:opacity-60"
                />
              </div>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
