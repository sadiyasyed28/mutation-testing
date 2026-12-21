import { useBackendHealth, type BackendConnectionState } from '../hooks/useBackendHealth';

const STATE_META: Record<
  BackendConnectionState,
  { label: string; color: string; pulse?: boolean }
> = {
  connected: { label: 'Connected', color: 'var(--status-success)' },
  connecting: { label: 'Connecting', color: 'var(--status-warning)', pulse: true },
  unavailable: { label: 'Unavailable', color: 'var(--status-error)' },
};

export function BackendStatusIndicator() {
  const status = useBackendHealth();
  const meta = STATE_META[status];

  return (
    <span
      role="status"
      aria-live="polite"
      title={`Backend: ${meta.label}`}
      aria-label={`Backend connection status: ${meta.label}`}
      className="inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-[12px] font-medium text-[var(--text-secondary)]"
    >
      <span
        className={`h-2 w-2 shrink-0 rounded-full ${meta.pulse ? 'animate-pulse' : ''}`}
        style={{ backgroundColor: meta.color }}
        aria-hidden="true"
      />
      <span className="hidden sm:inline">{meta.label}</span>
    </span>
  );
}
