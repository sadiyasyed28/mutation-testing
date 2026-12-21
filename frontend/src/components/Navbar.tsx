import type { Theme } from '../hooks/useTheme';
import { BackendStatusIndicator } from './BackendStatusIndicator';
import { GitHubIcon } from './GitHubIcon';
import { ThemeToggle } from './ThemeToggle';

interface NavbarProps {
  theme: Theme;
  onToggleTheme: () => void;
  sourceRepositoryUrl: string;
  onNavigateHome: () => void;
  activeTab?: 'report' | 'evidence';
  onSelectTab?: (tab: 'report' | 'evidence') => void;
}

export function Navbar({
  theme,
  onToggleTheme,
  sourceRepositoryUrl,
  onNavigateHome,
  activeTab,
  onSelectTab,
}: NavbarProps) {
  return (
    <header className="sticky top-0 z-10 w-full border-b border-[var(--border)] bg-[var(--bg-page)] pt-[env(safe-area-inset-top)]">
      <div className="flex h-16 w-full items-center justify-between px-4 sm:px-6 lg:px-8">
        <div className="flex h-full items-center gap-6 sm:gap-8">
          <button
            type="button"
            onClick={onNavigateHome}
            className="inline-flex min-h-[44px] items-center gap-2.5 rounded-md py-1 pr-2 text-left text-[var(--text-primary)] transition-opacity hover:opacity-85"
            aria-label="Night Patrol — return to New Patrol"
          >
            <svg
              viewBox="0 0 24 24"
              fill="currentColor"
              aria-hidden="true"
              className="h-[18px] w-[18px] shrink-0"
            >
              <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
            </svg>
            <span className="text-[18px] font-semibold leading-[1.2] tracking-[-0.02em] sm:text-[20px]">
              Night Patrol
            </span>
          </button>

          {activeTab ? (
            <nav aria-label="Run navigation" className="hidden h-full items-center gap-6 sm:flex">
              {(['report', 'evidence'] as const).map((tab) => {
                const isActive = activeTab === tab;
                const label = tab === 'report' ? 'Report' : 'Evidence';
                return (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => onSelectTab?.(tab)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`relative flex h-full items-center text-[15px] font-medium leading-[1.5] transition-colors ${
                      isActive
                        ? 'text-[var(--text-primary)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <span>{label}</span>
                    {isActive ? (
                      <span
                        className="absolute inset-x-0 bottom-0 h-[2px] bg-[var(--text-primary)]"
                        aria-hidden="true"
                      />
                    ) : null}
                  </button>
                );
              })}
            </nav>
          ) : null}
        </div>

        <div className="flex items-center gap-1 sm:gap-2">
          <BackendStatusIndicator />
          <ThemeToggle theme={theme} onToggle={onToggleTheme} />
          <a
            href={sourceRepositoryUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="View Night Patrol source repository on GitHub"
            title="Source repository on GitHub"
            className="inline-flex h-10 w-10 items-center justify-center rounded-md text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] sm:h-8 sm:w-8"
          >
            <GitHubIcon className="h-[18px] w-[18px]" />
          </a>
        </div>
      </div>

      {/* Compact secondary tab row on mobile only when inside an active run */}
      {activeTab ? (
        <nav
          aria-label="Run navigation"
          className="flex border-t border-[var(--border)] px-4 sm:hidden"
        >
          {(['report', 'evidence'] as const).map((tab) => {
            const isActive = activeTab === tab;
            const label = tab === 'report' ? 'Report' : 'Evidence';
            return (
              <button
                key={tab}
                type="button"
                onClick={() => onSelectTab?.(tab)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative flex min-h-[44px] flex-1 items-center justify-center text-[14px] font-medium transition-colors ${
                  isActive
                    ? 'text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span>{label}</span>
                {isActive ? (
                  <span
                    className="absolute inset-x-0 bottom-0 h-[2px] bg-[var(--text-primary)]"
                    aria-hidden="true"
                  />
                ) : null}
              </button>
            );
          })}
        </nav>
      ) : null}
    </header>
  );
}
