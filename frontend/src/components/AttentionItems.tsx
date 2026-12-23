import { AlertTriangle, ExternalLink, Info, XCircle } from 'lucide-react';
import type { AttentionItem } from '../types/report';

interface AttentionItemsProps {
  items: AttentionItem[];
}

export function AttentionItems({ items }: AttentionItemsProps) {
  return (
    <div className="space-y-4">
      <h3 className="text-[20px] font-semibold leading-[1.3] tracking-[-0.015em] text-[var(--text-primary)]">
        Needs your attention
      </h3>

      {items.length === 0 ? (
        <p className="text-[13px] text-[var(--text-muted)]">
          No items require manual review.
        </p>
      ) : (
        <ul className="divide-y divide-[var(--border)]">
          {items.map((item) => (
            <li key={item.id} className="flex items-start gap-3 py-3 first:pt-0">
              {item.severity === 'error' ? (
                <XCircle
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-error)]"
                  strokeWidth={1.85}
                  aria-hidden="true"
                />
              ) : item.severity === 'warning' ? (
                <AlertTriangle
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-warning)]"
                  strokeWidth={1.85}
                  aria-hidden="true"
                />
              ) : (
                <Info
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-secondary)]"
                  strokeWidth={1.85}
                  aria-hidden="true"
                />
              )}
              <div className="min-w-0 space-y-1">
                <p className="text-[16px] font-medium leading-[1.5] text-[var(--text-primary)]">
                  {item.title}
                </p>
                <p className="text-[15px] leading-[1.6] text-[var(--text-secondary)]">
                  {item.description}
                </p>
                {item.actionLabel && item.actionUrl ? (
                  <a
                    href={item.actionUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 pt-0.5 text-[12.5px] font-medium transition-opacity hover:opacity-80"
                    style={{ color: 'var(--link-accent)' }}
                  >
                    <span>{item.actionLabel}</span>
                    <ExternalLink className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                  </a>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
