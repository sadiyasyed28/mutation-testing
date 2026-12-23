import { ChevronDown, GitBranch } from 'lucide-react';

interface BranchSelectorProps {
  value: string;
  branches: string[];
  onChange: (branch: string) => void;
  disabled?: boolean;
  isLoading?: boolean;
}

export function BranchSelector({
  value,
  branches,
  onChange,
  disabled = false,
  isLoading = false,
}: BranchSelectorProps) {
  const selectId = 'target-branch';
  const options = branches.length > 0 ? branches : value ? [value] : [];

  return (
    <div className="space-y-2">
      <label
        htmlFor={selectId}
        className="block text-[13px] font-medium text-[var(--text-primary)]"
      >
        Target branch
      </label>
      <div className="relative">
        <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-[var(--text-secondary)]">
          <GitBranch className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
        </span>
        <select
          id={selectId}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled || isLoading || options.length === 0}
          className="h-11 w-full appearance-none rounded-[7px] border border-[var(--border-input)] bg-[var(--bg-input)] pl-10 pr-9 font-mono text-[16px] text-[var(--text-primary)] transition-colors hover:border-[var(--border-hover)] focus:border-[var(--border-hover)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 sm:text-[13px]"
        >
          {isLoading ? (
            <option value={value}>Loading branches…</option>
          ) : options.length > 0 ? (
            options.map((branch) => (
              <option key={branch} value={branch}>
                {branch}
              </option>
            ))
          ) : (
            <option value="">Detected automatically</option>
          )}
        </select>
        <span className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-3 text-[var(--text-secondary)]">
          <ChevronDown className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
        </span>
      </div>
    </div>
  );
}
