import type { HeartbeatIntervalData } from '../types/evidence';

interface HeartbeatIntervalProps {
  interval: HeartbeatIntervalData;
}

const COLOR_MAP = {
  ok: 'var(--status-success)',
  missing: 'var(--status-error)',
  interrupted: 'var(--status-warning)',
  pending: 'var(--border-input)',
};

const LABEL_MAP = {
  ok: 'Received',
  missing: 'Missing heartbeat',
  interrupted: 'Interrupted / recovered',
  pending: 'Pending',
};

export function HeartbeatInterval({ interval }: HeartbeatIntervalProps) {
  const description = `${interval.timestamp} — ${LABEL_MAP[interval.status]} (expected ${interval.expected}, received ${interval.received}, missing ${interval.missing})`;

  return (
    <span
      role="img"
      tabIndex={0}
      aria-label={description}
      title={description}
      className="h-6 flex-1 rounded-[1.5px] transition-opacity hover:opacity-75 focus-visible:opacity-75 focus-visible:outline-offset-1"
      style={{ backgroundColor: COLOR_MAP[interval.status], minWidth: '2px' }}
    />
  );
}
