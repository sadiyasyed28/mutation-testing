import { GitHubIcon } from './GitHubIcon';

interface RepositoryURLInputProps {
  value: string;
  onChange: (value: string) => void;
  onBlur: () => void;
  error?: string;
  disabled?: boolean;
}

export function RepositoryURLInput({
  value,
  onChange,
  onBlur,
  error,
  disabled = false,
}: RepositoryURLInputProps) {
  const inputId = 'github-repository-url';
  const errorId = 'github-repository-url-error';

  return (
    <div className="space-y-2">
      <label
        htmlFor={inputId}
        className="block text-[13px] font-medium text-[var(--text-primary)]"
      >
        GitHub repository URL
      </label>
      <div className="relative">
        <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-[var(--text-primary)]">
          <GitHubIcon className="h-[18px] w-[18px]" />
        </span>
        <input
          id={inputId}
          type="url"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
          placeholder="https://github.com/owner/repository"
          aria-invalid={Boolean(error)}
          aria-describedby={error ? errorId : undefined}
          className={`h-11 w-full rounded-[7px] border bg-[var(--bg-input)] pl-10 pr-3.5 text-[16px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 sm:text-[14px] ${
            error
              ? 'border-[var(--status-error)] focus:border-[var(--status-error)]'
              : 'border-[var(--border-input)] hover:border-[var(--border-hover)] focus:border-[var(--border-hover)]'
          }`}
        />
      </div>
      {error ? (
        <p
          id={errorId}
          role="alert"
          className="text-[12px] text-[var(--status-error)]"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}
