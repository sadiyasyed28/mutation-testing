import { useState } from 'react';
import {
  ChevronDown,
  ChevronsUpDown,
  CheckCircle2,
  MinusCircle,
  XCircle,
} from 'lucide-react';
import type { ModuleResult } from '../types/report';

export type SortKey =
  | 'module'
  | 'beforeScore'
  | 'afterScore'
  | 'improvement'
  | 'mutantsKilled'
  | 'testsAdded';

export type SortDirection = 'asc' | 'desc';

interface ModuleResultsTableProps {
  rows: ModuleResult[];
  sortKey: SortKey;
  sortDirection: SortDirection;
  onSort: (key: SortKey) => void;
}

function getImprovement(row: ModuleResult): number | null {
  if (row.beforeScore === null || row.afterScore === null) return null;
  return row.afterScore - row.beforeScore;
}

export function ModuleResultsTable({
  rows,
  sortKey,
  sortDirection,
  onSort,
}: ModuleResultsTableProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const renderSortHeader = (label: string, key: SortKey, align: 'left' | 'right' = 'left') => {
    const isActive = sortKey === key;
    return (
      <th
        scope="col"
        aria-sort={
          isActive ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none'
        }
        className={`whitespace-nowrap px-3 py-3 text-[14px] font-medium leading-[1.5] text-[var(--text-muted)] first:pl-0 last:pr-0 ${
          align === 'right' ? 'text-right' : 'text-left'
        }`}
      >
        <button
          type="button"
          onClick={() => onSort(key)}
          className={`inline-flex items-center gap-1 transition-colors hover:text-[var(--text-primary)] ${
            isActive ? 'text-[var(--text-primary)]' : ''
          }`}
        >
          <span>{label}</span>
          <ChevronsUpDown className="h-3 w-3 opacity-70" strokeWidth={1.75} aria-hidden="true" />
        </button>
      </th>
    );
  };

  return (
    <>
      {/* Mobile expandable flat list */}
      <div className="md:hidden">
        {rows.length === 0 ? (
          <p className="py-6 text-center text-[14px] text-[var(--text-muted)]">
            No modules match the current filter or search.
          </p>
        ) : (
          <ul className="divide-y divide-[var(--border)] border-t border-[var(--border)]">
            {rows.map((row) => {
              const improvement = getImprovement(row);
              const isOpen = expandedId === row.id;
              return (
                <li key={row.id} className="py-1">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setExpandedId(isOpen ? null : row.id)}
                    className="flex min-h-[52px] w-full items-center justify-between gap-3 py-2.5 text-left"
                  >
                    <div className="min-w-0 space-y-1">
                      <p className="truncate font-mono text-[15px] font-medium text-[var(--text-primary)]">
                        {row.module}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono text-[13px] tabular-nums text-[var(--text-secondary)]">
                        <span>
                          {row.beforeScore === null ? '—' : `${row.beforeScore}%`} →{' '}
                          {row.afterScore === null ? '—' : `${row.afterScore}%`}
                        </span>
                        <span
                          className="font-medium"
                          style={{
                            color:
                              improvement === null || improvement === 0
                                ? 'var(--text-muted)'
                                : improvement > 0
                                  ? 'var(--status-success)'
                                  : 'var(--status-error)',
                          }}
                        >
                          {improvement === null
                            ? '—'
                            : improvement === 0
                              ? '0 pp'
                              : `${improvement > 0 ? '+' : ''}${improvement} pp`}
                        </span>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {row.status === 'accepted' ? (
                        <CheckCircle2
                          className="h-4 w-4 text-[var(--status-success)]"
                          strokeWidth={1.85}
                          aria-label="Accepted"
                        />
                      ) : row.status === 'rejected' ? (
                        <XCircle
                          className="h-4 w-4 text-[var(--status-error)]"
                          strokeWidth={1.85}
                          aria-label="Rejected"
                        />
                      ) : (
                        <MinusCircle
                          className="h-4 w-4 text-[var(--text-muted)]"
                          strokeWidth={1.75}
                          aria-label="Skipped"
                        />
                      )}
                      <ChevronDown
                        className={`h-4 w-4 text-[var(--text-muted)] transition-transform duration-150 ${
                          isOpen ? 'rotate-180' : ''
                        }`}
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    </div>
                  </button>

                  {isOpen ? (
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 pb-3.5 pt-1 text-[13.5px]">
                      <div>
                        <dt className="text-[12px] text-[var(--text-muted)]">Mutants killed</dt>
                        <dd className="font-mono tabular-nums text-[var(--text-primary)]">
                          {row.mutantsKilled === null ? '—' : row.mutantsKilled}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[12px] text-[var(--text-muted)]">Tests added</dt>
                        <dd className="font-mono tabular-nums text-[var(--text-primary)]">
                          {row.testsAdded}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[12px] text-[var(--text-muted)]">Quality gate</dt>
                        <dd
                          className={
                            row.qualityGate === 'failed'
                              ? 'text-[var(--status-error)]'
                              : row.qualityGate === 'passed'
                                ? 'text-[var(--text-primary)]'
                                : 'text-[var(--text-muted)]'
                          }
                        >
                          {row.qualityGate === 'passed'
                            ? 'Passed'
                            : row.qualityGate === 'failed'
                              ? 'Failed'
                              : '—'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[12px] text-[var(--text-muted)]">Pull request</dt>
                        <dd className="font-mono">
                          {row.prNumber && row.prUrl ? (
                            <a
                              href={row.prUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="font-medium underline-offset-4 hover:underline"
                              style={{ color: 'var(--link-accent)' }}
                            >
                              #{row.prNumber}
                            </a>
                          ) : (
                            <span className="text-[var(--text-muted)]">—</span>
                          )}
                        </dd>
                      </div>
                    </dl>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Desktop & tablet table */}
      <div className="hidden w-full overflow-x-auto md:block">
      <table className="w-full min-w-[780px] border-collapse text-left">
        <thead>
          <tr className="border-b border-[var(--border)]">
            {renderSortHeader('Module', 'module')}
            {renderSortHeader('Before', 'beforeScore')}
            {renderSortHeader('After', 'afterScore')}
            {renderSortHeader('Improvement', 'improvement')}
            {renderSortHeader('Mutants killed', 'mutantsKilled')}
            {renderSortHeader('Tests added', 'testsAdded')}
            <th
              scope="col"
              className="whitespace-nowrap px-3 py-3 text-[14px] font-medium leading-[1.5] text-[var(--text-muted)]"
            >
              Gate
            </th>
            <th
              scope="col"
              className="whitespace-nowrap px-3 py-3 text-[14px] font-medium leading-[1.5] text-[var(--text-muted)]"
            >
              Status
            </th>
            <th
              scope="col"
              className="whitespace-nowrap px-3 py-3 pr-0 text-right text-[14px] font-medium leading-[1.5] text-[var(--text-muted)]"
            >
              PR
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--border)]">
          {rows.length === 0 ? (
            <tr>
              <td
                colSpan={9}
                className="py-8 text-center text-[13px] text-[var(--text-muted)]"
              >
                No modules match the current filter or search.
              </td>
            </tr>
          ) : (
            rows.map((row) => {
              const improvement = getImprovement(row);
              return (
                <tr
                  key={row.id}
                  className="transition-colors hover:bg-[var(--bg-hover)]/60"
                >
                  <td className="whitespace-nowrap py-3 pr-3 font-mono text-[15px] font-medium leading-[1.5] text-[var(--text-primary)]">
                    {row.module}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 font-mono text-[15px] font-normal leading-[1.5] tabular-nums text-[var(--text-secondary)]">
                    {row.beforeScore === null ? '—' : `${row.beforeScore}%`}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 font-mono text-[15px] font-normal leading-[1.5] tabular-nums text-[var(--text-secondary)]">
                    {row.afterScore === null ? '—' : `${row.afterScore}%`}
                  </td>
                  <td
                    className="whitespace-nowrap px-3 py-3 font-mono text-[15px] font-medium leading-[1.5] tabular-nums"
                    style={{
                      color:
                        improvement === null || improvement === 0
                          ? 'var(--text-muted)'
                          : improvement > 0
                            ? 'var(--status-success)'
                            : 'var(--status-error)',
                    }}
                  >
                    {improvement === null
                      ? '—'
                      : improvement === 0
                        ? '0 pp'
                        : `${improvement > 0 ? '+' : ''}${improvement} pp`}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 font-mono text-[15px] font-normal leading-[1.5] tabular-nums text-[var(--text-secondary)]">
                    {row.mutantsKilled === null ? '—' : row.mutantsKilled}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 font-mono text-[15px] font-normal leading-[1.5] tabular-nums text-[var(--text-secondary)]">
                    {row.testsAdded}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-[15px] font-normal leading-[1.5]">
                    {row.qualityGate === 'passed' ? (
                      <span className="text-[var(--text-secondary)]">Passed</span>
                    ) : row.qualityGate === 'failed' ? (
                      <span className="text-[var(--status-error)]">Failed</span>
                    ) : (
                      <span className="text-[var(--text-muted)]">—</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-[14px] font-medium leading-[1.5]">
                    {row.status === 'accepted' ? (
                      <span className="inline-flex items-center gap-1.5 text-[var(--text-primary)]">
                        <CheckCircle2
                          className="h-4 w-4 text-[var(--status-success)]"
                          strokeWidth={1.85}
                          aria-hidden="true"
                        />
                        <span>Accepted</span>
                      </span>
                    ) : row.status === 'rejected' ? (
                      <span className="inline-flex items-center gap-1.5 text-[var(--status-error)]">
                        <XCircle
                          className="h-4 w-4 text-[var(--status-error)]"
                          strokeWidth={1.85}
                          aria-hidden="true"
                        />
                        <span>Rejected</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-[var(--text-muted)]">
                        <MinusCircle
                          className="h-4 w-4 text-[var(--text-muted)]"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span>Skipped</span>
                      </span>
                    )}
                  </td>
                  <td className="whitespace-nowrap py-3 pl-3 text-right font-mono text-[15px] font-medium leading-[1.5] tabular-nums">
                    {row.prNumber && row.prUrl ? (
                      <a
                        href={row.prUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-medium transition-opacity hover:opacity-80"
                        style={{ color: 'var(--link-accent)' }}
                      >
                        #{row.prNumber}
                      </a>
                    ) : (
                      <span className="text-[var(--text-muted)]">—</span>
                    )}
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
    </>
  );
}
