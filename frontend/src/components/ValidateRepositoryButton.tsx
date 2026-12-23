import { Play } from 'lucide-react';

interface ValidateRepositoryButtonProps {
  disabled: boolean;
  label?: string;
}

export function ValidateRepositoryButton({
  disabled,
  label = 'Validate repository',
}: ValidateRepositoryButtonProps) {
  return (
    <button
      type="submit"
      disabled={disabled}
      className="inline-flex h-11 w-full items-center justify-center gap-2.5 rounded-[7px] bg-[var(--btn-primary-bg)] px-4 text-[14px] font-medium text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)] disabled:cursor-not-allowed disabled:opacity-45"
    >
      <Play className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
}
