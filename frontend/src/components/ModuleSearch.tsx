import { Search } from 'lucide-react';

interface ModuleSearchProps {
  value: string;
  onChange: (value: string) => void;
}

export function ModuleSearch({ value, onChange }: ModuleSearchProps) {
  return (
    <div className="relative w-full sm:w-[240px]">
      <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-[var(--text-muted)]">
        <Search className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
      </span>
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Search modules..."
        aria-label="Search modules"
        className="h-11 w-full rounded-[6px] border border-[var(--border)] bg-[var(--bg-input)] pl-9 pr-3 text-[16px] font-normal text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors hover:border-[var(--border-hover)] focus:border-[var(--border-hover)] focus:outline-none sm:h-10 sm:text-[14px]"
      />
    </div>
  );
}
