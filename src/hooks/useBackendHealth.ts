import { useEffect, useState } from 'react';
import { getApiBaseUrl } from '../services/patrolApi';

export type BackendConnectionState = 'connected' | 'connecting' | 'unavailable';

const POLL_INTERVAL_MS = 15000;

export function useBackendHealth(): BackendConnectionState {
  const apiBaseUrl = getApiBaseUrl();
  const [state, setState] = useState<BackendConnectionState>(() =>
    apiBaseUrl ? 'connecting' : 'unavailable',
  );

  useEffect(() => {
    if (!apiBaseUrl) {
      setState('unavailable');
      return;
    }

    let cancelled = false;
    let timerId: number | undefined;

    const checkHealth = async () => {
      try {
        const res = await fetch(`${apiBaseUrl}/api/health`, {
          method: 'GET',
          cache: 'no-store',
        });
        if (!cancelled) {
          setState(res.ok ? 'connected' : 'unavailable');
        }
      } catch {
        if (!cancelled) {
          setState('unavailable');
        }
      } finally {
        if (!cancelled) {
          timerId = window.setTimeout(() => void checkHealth(), POLL_INTERVAL_MS);
        }
      }
    };

    setState('connecting');
    void checkHealth();

    return () => {
      cancelled = true;
      if (timerId !== undefined) {
        window.clearTimeout(timerId);
      }
    };
  }, [apiBaseUrl]);

  return state;
}
