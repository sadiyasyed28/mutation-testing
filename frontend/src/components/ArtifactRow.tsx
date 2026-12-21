import { Download, ExternalLink, FileText, GitPullRequest, ShieldCheck } from 'lucide-react';
import type { VerificationArtifact } from '../types/evidence';

interface ArtifactRowProps {
  artifact: VerificationArtifact;
}

function getArtifactIcon(id: string) {
  if (id.includes('prs')) return GitPullRequest;
  if (id.includes('gate') || id.includes('target')) return ShieldCheck;
  return FileText;
}

export function ArtifactRow({ artifact }: ArtifactRowProps) {
  const Icon = getArtifactIcon(artifact.id);
  const ActionIcon = artifact.kind === 'download' ? Download : ExternalLink;

  const content = (
    <div className="flex w-full items-center justify-between gap-4 py-3">
      <div className="flex min-w-0 items-start gap-3">
        <Icon
          className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-secondary)]"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        <div className="min-w-0 space-y-0.5">
          <p className="text-[13.5px] font-medium text-[var(--text-primary)]">
            {artifact.title}
          </p>
          <p className="text-[12.5px] text-[var(--text-secondary)]">
            {artifact.description}
          </p>
        </div>
      </div>

      {artifact.available && artifact.url ? (
        <ActionIcon
          className="h-4 w-4 shrink-0 text-[var(--text-secondary)]"
          strokeWidth={1.75}
          aria-hidden="true"
        />
      ) : (
        <span className="shrink-0 text-[12px] text-[var(--text-muted)]">
          Unavailable
        </span>
      )}
    </div>
  );

  if (artifact.available && artifact.url) {
    return (
      <li>
        <a
          href={artifact.url}
          target={artifact.kind === 'external' ? '_blank' : undefined}
          rel={artifact.kind === 'external' ? 'noopener noreferrer' : undefined}
          download={artifact.kind === 'download' ? artifact.downloadName ?? true : undefined}
          className="block rounded-[4px] px-1 transition-colors hover:bg-[var(--bg-hover)]"
        >
          {content}
        </a>
      </li>
    );
  }

  return <li className="px-1">{content}</li>;
}
