import { useMemo, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import type { ExecutionLogEntry } from '../types/evidence';
import { LogEntry } from './LogEntry';
import { LogLevelFilter, type LogLevelFilterValue } from './LogLevelFilter';
import { LogSearch } from './LogSearch';

interface ExecutionLogProps {
  logs: ExecutionLogEntry[];
}

export function ExecutionLog({ logs }: ExecutionLogProps) {
  const [search, setSearch] = useState('');
  const [levelFilter, setLevelFilter] = useState<LogLevelFilterValue>('ALL');
  const [copied, setCopied] = useState(false);

  const filteredLogs = useMemo(() => {
    const query = search.trim().toLowerCase();
    return logs.filter((entry) => {
      if (levelFilter !== 'ALL' && entry.level !== levelFilter) return false;
      if (!query) return true;
      return (
        entry.message.toLowerCase().includes(query) ||
        entry.source.toLowerCase().includes(query) ||
        entry.timestamp.toLowerCase().includes(query)
      );
    });
  }, [logs, search, levelFilter]);

  const handleCopy = async () => {
    const text = filteredLogs
      .map((l) => `${l.timestamp}  ${l.level.padEnd(5)}  ${l.source.padEnd(10)}  ${l.message}`)
      .join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures in restricted environments
    }
  };

  return (
    <section aria-label="Execution log" className="space-y-4 py-7">
      <div className="flex flex-col justify-between gap-3 md:flex-row md:items-center">
        <h2 className="text-[20px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
          Execution log
        </h2>

        <div className="flex flex-wrap items-center gap-2.5">
          <LogSearch value={search} onChange={setSearch} />
          <LogLevelFilter value={levelFilter} onChange={setLevelFilter} />
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="inline-flex h-9 items-center gap-2 rounded-[6px] border border-[var(--border)] bg-[var(--bg-input)] px-3 text-[13px] font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)]"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-[var(--status-success)]" strokeWidth={2} aria-hidden="true" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5 text-[var(--text-secondary)]" strokeWidth={1.75} aria-hidden="true" />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>
      </div>

      <div className="overflow-x-auto border-t border-[var(--border)] pt-3">
        {filteredLogs.length === 0 ? (
          <p className="py-4 font-mono text-[13px] text-[var(--text-muted)]">
            No log entries match the current search or level filter.
          </p>
        ) : (
          <ul className="min-w-[540px] space-y-0.5">
            {filteredLogs.map((entry) => (
              <LogEntry key={entry.id} entry={entry} />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
