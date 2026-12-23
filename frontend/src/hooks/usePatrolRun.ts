import { useEffect, useState } from 'react';
import { patrolApi, type BackendRunStatus } from '../services/patrolApi';

export const TERMINAL_RUN_STATUSES = new Set([
  'COMPLETED',
  'PARTIAL',
  'FAILED',
  'BLOCKED',
  'INTERRUPTED',
  'CANCELLED',
]);

export interface UsePatrolRunState {
  status: BackendRunStatus | null;
  result: unknown | null;
  isLoading: boolean;
  error: string | null;
  isTerminal: boolean;
}

const POLL_INTERVAL_MS = 3000;

export function usePatrolRun(runId: string | undefined, enabled = true): UsePatrolRunState {
  const [status, setStatus] = useState<BackendRunStatus | null>(null);
  const [result, setResult] = useState<unknown | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(Boolean(runId && enabled));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!runId || !enabled) {
      setStatus(null);
      setResult(null);
      setIsLoading(false);
      setError(null);
      return;
    }

    let cancelled = false;
    let timerId: number | undefined;
    let activeController: AbortController | null = null;

    setStatus(null);
    setResult(null);
    setError(null);
    setIsLoading(true);

    const poll = async () => {
      activeController?.abort();
      const controller = new AbortController();
      activeController = controller;

      try {
        const nextStatus = await patrolApi.getRunStatus(runId, controller.signal);
        if (cancelled) return;
        setStatus(nextStatus);
        setError(null);
        setIsLoading(false);

        if (TERMINAL_RUN_STATUSES.has(nextStatus.status)) {
          if (nextStatus.status !== 'INTERRUPTED' && nextStatus.status !== 'CANCELLED') {
            try {
              const report = await patrolApi.getRunResult(runId, controller.signal);
              if (!cancelled) {
                setResult(report);
              }
            } catch (resErr) {
              if (cancelled) return;
              const msg = resErr instanceof Error ? resErr.message : String(resErr);
              // 409 means the run has not finalized its report yet; do not treat as fatal.
              if (!msg.includes('(409)')) {
                setError(msg);
              }
            }
          }
          return;
        }

        timerId = window.setTimeout(() => void poll(), POLL_INTERVAL_MS);
      } catch (err) {
        if (cancelled) return;
        setIsLoading(false);
        setError(err instanceof Error ? err.message : 'Failed to fetch patrol status.');
      }
    };

    void poll();

    return () => {
      cancelled = true;
      activeController?.abort();
      if (timerId !== undefined) {
        window.clearTimeout(timerId);
      }
    };
  }, [runId, enabled]);

  const isTerminal = status ? TERMINAL_RUN_STATUSES.has(status.status) : false;

  return {
    status,
    result,
    isLoading,
    error,
    isTerminal,
  };
}
