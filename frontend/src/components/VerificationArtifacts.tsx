import type { VerificationArtifact } from '../types/evidence';
import { ArtifactRow } from './ArtifactRow';

interface VerificationArtifactsProps {
  artifacts: VerificationArtifact[];
}

export function VerificationArtifacts({
  artifacts,
}: VerificationArtifactsProps) {
  return (
    <div className="space-y-3">
      <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">
        Verification artifacts
      </h3>
      <ul className="divide-y divide-[var(--border)] border-t border-[var(--border)]">
        {artifacts.map((artifact) => (
          <ArtifactRow key={artifact.id} artifact={artifact} />
        ))}
      </ul>
    </div>
  );
}
