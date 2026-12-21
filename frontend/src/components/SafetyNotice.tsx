import { Shield } from 'lucide-react';

export function SafetyNotice() {
  return (
    <div className="flex items-center justify-center gap-2 pt-0.5 text-center text-[13px] text-[var(--text-muted)]">
      <Shield className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
      <span>Only test files are changed. Production code remains untouched.</span>
    </div>
  );
}
