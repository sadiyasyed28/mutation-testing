import { ExternalLink } from 'lucide-react';
import type { DetailedAuditLogItem } from '../types/evidence';

interface DetailedAuditLogsProps {
  items: DetailedAuditLogItem[];
}

export function DetailedAuditLogs({ items }: DetailedAuditLogsProps) {
  return (
    <div className="space-y-3">
      <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">
        Detailed audit logs
      </h3>
      {items.length === 0 ? (
        <p className="text-[13px] text-[var(--text-muted)]">
          No detailed audit records available.
        </p>
      ) : (
        <ul className="divide-y divide-[var(--border)] border-t border-[var(--border)]">
          {items.map((item) => (
            <li
              key={item.id}
              className="flex items-center justify-between gap-4 py-2.5"
            >
              <div className="min-w-0 space-y-0.5">
                <p className="text-[13px] font-medium text-[var(--text-primary)]">
                  {item.title}
                </p>
                <p className="text-[12.5px] text-[var(--text-secondary)]">
                  {item.description}
                </p>
              </div>
              {item.url ? (
                <a
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="shrink-0 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  aria-label={`Open ${item.title}`}
                >
                  <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                </a>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
