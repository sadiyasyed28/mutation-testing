import type { ExecutionLogEntry, LogLevel } from '../types/evidence';

interface LogEntryProps {
  entry: ExecutionLogEntry;
}

const LEVEL_COLOR: Record<LogLevel, string> = {
  INFO: 'var(--status-info)',
  PASS: 'var(--status-success)',
  WARN: 'var(--status-warning)',
  ERROR: 'var(--status-error)',
};

export function LogEntry({ entry }: LogEntryProps) {
  return (
    <li className="grid grid-cols-[72px_52px_92px_1fr] items-baseline gap-x-3 py-1 font-mono text-[13px] leading-[22px] sm:grid-cols-[84px_60px_108px_1fr] sm:text-[13.5px]">
      <span className="text-[var(--text-muted)]">{entry.timestamp}</span>
      <span
        className="font-medium"
        style={{ color: LEVEL_COLOR[entry.level] }}
      >
        {entry.level}
      </span>
      <span className="truncate text-[var(--text-secondary)]">{entry.source}</span>
      <span className="text-[var(--text-primary)]">{entry.message}</span>
    </li>
  );
}
