export interface ParsedGitHubUrl {
  isValid: boolean;
  normalizedUrl: string;
  owner: string;
  repo: string;
  fullName: string;
  error?: string;
}

const GITHUB_SEGMENT_RE = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,98}[A-Za-z0-9])?$/;

/**
 * Trims, normalizes, and validates a GitHub repository URL.
 * Supports:
 * - https://github.com/owner/repo
 * - http://github.com/owner/repo
 * - https://github.com/owner/repo.git
 * - https://github.com/owner/repo/
 * - github.com/owner/repo
 */
export function parseGitHubRepositoryUrl(raw: string): ParsedGitHubUrl {
  const trimmed = raw.trim();

  if (!trimmed) {
    return {
      isValid: false,
      normalizedUrl: '',
      owner: '',
      repo: '',
      fullName: '',
      error: 'Enter a GitHub repository URL.',
    };
  }

  let candidate = trimmed;
  if (/^github\.com\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return {
      isValid: false,
      normalizedUrl: '',
      owner: '',
      repo: '',
      fullName: '',
      error: 'Enter a valid GitHub URL (e.g. https://github.com/owner/repository).',
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      isValid: false,
      normalizedUrl: '',
      owner: '',
      repo: '',
      fullName: '',
      error: 'Only http and https GitHub URLs are supported.',
    };
  }

  const host = parsed.hostname.toLowerCase();
  if (host !== 'github.com' && host !== 'www.github.com') {
    return {
      isValid: false,
      normalizedUrl: '',
      owner: '',
      repo: '',
      fullName: '',
      error: 'URL must point to github.com.',
    };
  }

  const segments = parsed.pathname
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length < 2) {
    return {
      isValid: false,
      normalizedUrl: '',
      owner: '',
      repo: '',
      fullName: '',
      error: 'Include both owner and repository name (owner/repository).',
    };
  }

  const owner = segments[0];
  const repo = segments[1].replace(/\.git$/i, '');

  if (!GITHUB_SEGMENT_RE.test(owner) || !GITHUB_SEGMENT_RE.test(repo)) {
    return {
      isValid: false,
      normalizedUrl: '',
      owner: '',
      repo: '',
      fullName: '',
      error: 'Repository owner or name contains invalid characters.',
    };
  }

  const normalizedUrl = `https://github.com/${owner}/${repo}`;

  return {
    isValid: true,
    normalizedUrl,
    owner,
    repo,
    fullName: `${owner}/${repo}`,
  };
}
