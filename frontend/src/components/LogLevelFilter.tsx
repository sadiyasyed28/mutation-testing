import { ChevronDown } from 'lucide-react';
import type { LogLevel } from '../types/evidence';

export type LogLevelFilterValue = 'ALL' | LogLevel;

interface LogLevelFilterProps {
  value: LogLevelFilterValue;
  onChange: (value: LogLevelFilterValue) => void;
}

export function LogLevelFilter({ value, onChange }: LogLevelFilterProps) {
  return (
    <div className="relative">
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as LogLevelFilterValue)}
        aria-label="Filter log level"
        className="h-9 appearance-none rounded-[6px] border border-[var(--border)] bg-[var(--bg-input)] pl-3 pr-8 text-[13px] text-[var(--text-primary)] transition-colors hover:border-[var(--border-hover)] focus:border-[var(--border-hover)] focus:outline-none"
      >
        <option value="ALL">All levels</option>
        <option value="INFO">INFO</option>
        <option value="PASS">PASS</option>
        <option value="WARN">WARN</option>
        <option value="ERROR">ERROR</option>
      </select>
      <span className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-2.5 text-[var(--text-secondary)]">
        <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
      </span>
    </div>
  );
}
