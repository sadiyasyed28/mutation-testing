import { useState, type FormEvent } from 'react';
import { useAuth } from '../contexts/AuthContext';

interface AuthPromptCardProps {
  title?: string;
  description?: string;
}

export function AuthPromptCard({
  title = 'API Access Token Required',
  description = 'Enter your backend PATROL_API_TOKEN to access protected patrol routes and reports.',
}: AuthPromptCardProps) {
  const { authError, rememberForSession, authenticate } = useAuth();
  const [token, setToken] = useState('');
  const [remember, setRemember] = useState(rememberForSession);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!token.trim()) return;
    authenticate(token, remember);
    setToken('');
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] p-5 space-y-3"
    >
      <div className="space-y-1">
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">{title}</h2>
        <p className="text-xs text-[var(--text-muted)]">{description}</p>
      </div>

      {authError && (
        <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
          {authError}
        </p>
      )}

      <input
        id="patrol-api-token"
        type="password"
        autoComplete="off"
        value={token}
        onChange={(e) => setToken(e.target.value)}
        placeholder="Enter PATROL_API_TOKEN"
        className="w-full rounded border border-[var(--border)] bg-[var(--bg-page)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none focus:ring-2 focus:ring-[var(--border)]"
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer select-none">
          <input
            type="checkbox"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
            className="rounded border-[var(--border)]"
          />
          Remember for this browser session
        </label>

        <button
          type="submit"
          disabled={!token.trim()}
          className="rounded border border-[var(--border)] bg-[var(--bg-page)] px-4 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:opacity-80 disabled:opacity-50"
        >
          Authenticate
        </button>
      </div>
    </form>
  );
}
