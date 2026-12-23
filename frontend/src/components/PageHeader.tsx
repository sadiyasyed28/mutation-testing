export function PageHeader() {
  return (
    <div className="space-y-1.5">
      <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-[var(--text-muted)]">
        New Patrol
      </p>
      <h1 className="text-[32px] font-semibold leading-[1.15] tracking-[-0.03em] text-[var(--text-primary)] sm:text-[36px]">
        Create a Patrol
      </h1>
      <p className="text-[14px] leading-relaxed text-[var(--text-secondary)] sm:text-[15px]">
        Validate a GitHub repository and start autonomous test improvement.
      </p>
    </div>
  );
}
