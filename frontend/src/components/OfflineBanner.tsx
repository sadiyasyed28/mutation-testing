import { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';

export function OfflineBanner() {
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-center justify-center gap-2 border-b border-[var(--status-warning)]/30 bg-[var(--status-warning-bg)] px-4 py-2 text-[13px] font-medium text-[var(--status-warning)]"
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
      <span>Offline — live backend data and actions are unavailable.</span>
    </div>
  );
}
