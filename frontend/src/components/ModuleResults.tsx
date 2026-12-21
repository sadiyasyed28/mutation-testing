import { useMemo, useState } from 'react';
import type { ModuleResult } from '../types/report';
import { ModuleFilters, type ModuleFilterValue } from './ModuleFilters';
import {
  ModuleResultsTable,
  type SortDirection,
  type SortKey,
} from './ModuleResultsTable';
import { ModuleSearch } from './ModuleSearch';

interface ModuleResultsProps {
  modules: ModuleResult[];
}

export function ModuleResults({ modules }: ModuleResultsProps) {
  const [filter, setFilter] = useState<ModuleFilterValue>('all');
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('module');
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');

  const counts = useMemo(() => {
    let accepted = 0;
    let rejected = 0;
    let skipped = 0;
    for (const m of modules) {
      if (m.status === 'accepted') accepted += 1;
      else if (m.status === 'rejected') rejected += 1;
      else skipped += 1;
    }
    return { all: modules.length, accepted, rejected, skipped };
  }, [modules]);

  const filteredAndSorted = useMemo(() => {
    const query = search.trim().toLowerCase();
    const filtered = modules.filter((m) => {
      if (filter !== 'all' && m.status !== filter) return false;
      if (query && !m.module.toLowerCase().includes(query)) return false;
      return true;
    });

    const copy = [...filtered];
    copy.sort((a, b) => {
      let valA: number | string;
      let valB: number | string;

      if (sortKey === 'module') {
        valA = a.module;
        valB = b.module;
      } else if (sortKey === 'improvement') {
        valA =
          a.beforeScore !== null && a.afterScore !== null
            ? a.afterScore - a.beforeScore
            : -Infinity;
        valB =
          b.beforeScore !== null && b.afterScore !== null
            ? b.afterScore - b.beforeScore
            : -Infinity;
      } else {
        valA = a[sortKey] ?? -Infinity;
        valB = b[sortKey] ?? -Infinity;
      }

      if (valA < valB) return sortDirection === 'asc' ? -1 : 1;
      if (valA > valB) return sortDirection === 'asc' ? 1 : -1;
      return 0;
    });

    return copy;
  }, [modules, filter, search, sortKey, sortDirection]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDirection(key === 'module' ? 'asc' : 'desc');
    }
  };

  return (
    <section aria-label="Module results" className="space-y-4 py-8">
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="text-[22px] font-semibold leading-[1.3] tracking-[-0.015em] text-[var(--text-primary)]">
          Module results
        </h2>
        <span className="font-mono text-[14px] tabular-nums text-[var(--text-muted)]">
          {modules.length} total
        </span>
      </div>

      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <ModuleFilters active={filter} counts={counts} onChange={setFilter} />
        <ModuleSearch value={search} onChange={setSearch} />
      </div>

      <ModuleResultsTable
        rows={filteredAndSorted}
        sortKey={sortKey}
        sortDirection={sortDirection}
        onSort={handleSort}
      />
    </section>
  );
}
