import { Search } from 'lucide-react';

interface LogSearchProps {
  value: string;
  onChange: (value: string) => void;
}

export function LogSearch({ value, onChange }: LogSearchProps) {
  return (
    <div className="relative flex-1 sm:w-[260px] sm:flex-initial">
      <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-[var(--text-muted)]">
        <Search className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
      </span>
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Search events..."
        aria-label="Search execution log events"
        className="h-11 w-full rounded-[6px] border border-[var(--border)] bg-[var(--bg-input)] pl-9 pr-3 text-[16px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors hover:border-[var(--border-hover)] focus:border-[var(--border-hover)] focus:outline-none sm:h-9 sm:text-[13px]"
      />
    </div>
  );
}
