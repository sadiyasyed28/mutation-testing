import type { ModuleAcceptanceStatus } from '../types/report';

export type ModuleFilterValue = 'all' | ModuleAcceptanceStatus;

interface ModuleFiltersProps {
  active: ModuleFilterValue;
  counts: {
    all: number;
    accepted: number;
    rejected: number;
    skipped: number;
  };
  onChange: (value: ModuleFilterValue) => void;
}

export function ModuleFilters({ active, counts, onChange }: ModuleFiltersProps) {
  const options: { value: ModuleFilterValue; label: string; count: number }[] = [
    { value: 'all', label: 'All', count: counts.all },
    { value: 'accepted', label: 'Accepted', count: counts.accepted },
    { value: 'rejected', label: 'Rejected', count: counts.rejected },
    { value: 'skipped', label: 'Skipped', count: counts.skipped },
  ];

  return (
    <div
      role="tablist"
      aria-label="Filter modules by status"
      className="inline-flex flex-wrap items-center gap-1"
    >
      {options.map((opt) => {
        const isActive = active === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(opt.value)}
            className={`rounded-[6px] px-3 py-1.5 text-[14px] font-medium leading-[1.5] transition-colors ${
              isActive
                ? 'bg-[var(--bg-card-subtle)] text-[var(--text-primary)] ring-1 ring-[var(--border-input)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
            }`}
          >
            {opt.label} ({opt.count})
          </button>
        );
      })}
    </div>
  );
}
