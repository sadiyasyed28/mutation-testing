import { ChevronDown, Clock } from 'lucide-react';
import {
  EXECUTION_BUDGET_OPTIONS,
  type ExecutionBudgetValue,
} from '../types/patrol';

interface ExecutionBudgetSelectorProps {
  value: ExecutionBudgetValue;
  onChange: (value: ExecutionBudgetValue) => void;
  disabled?: boolean;
}

export function ExecutionBudgetSelector({
  value,
  onChange,
  disabled = false,
}: ExecutionBudgetSelectorProps) {
  const selectId = 'execution-time-budget';

  return (
    <div className="space-y-2">
      <label
        htmlFor={selectId}
        className="block text-[13px] font-medium text-[var(--text-primary)]"
      >
        Execution time budget
      </label>
      <div className="relative">
        <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-[var(--text-secondary)]">
          <Clock className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
        </span>
        <select
          id={selectId}
          value={value}
          onChange={(e) => onChange(e.target.value as ExecutionBudgetValue)}
          disabled={disabled}
          className="h-11 w-full appearance-none rounded-[7px] border border-[var(--border-input)] bg-[var(--bg-input)] pl-10 pr-9 text-[16px] text-[var(--text-primary)] transition-colors hover:border-[var(--border-hover)] focus:border-[var(--border-hover)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 sm:text-[14px]"
        >
          {EXECUTION_BUDGET_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <span className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-3 text-[var(--text-secondary)]">
          <ChevronDown className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
        </span>
      </div>
    </div>
  );
}
