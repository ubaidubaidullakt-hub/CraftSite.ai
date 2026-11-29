import type {
  GitHubPushConflict,
  GitHubRepoItem,
  GitHubTreeItem,
  GitHubUserSummary,
  IntegrationsStatusSummary,
  ProjectFile,
} from '../../types/craftsite';
import { decodeRemoteFileToProjectEntry } from '../../utils/integrationHelpers';

const CSRF_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json',
  'X-Requested-With': 'CraftSite',
};

export async function fetchIntegrationsStatus(): Promise<IntegrationsStatusSummary> {
  const resp = await fetch('/api/integrations/status', { credentials: 'include' });
  const data = await resp.json();
  if (!resp.ok) {
    throw new Error(data?.error || 'Unable to fetch integration configuration status.');
  }
  return data as IntegrationsStatusSummary;
}

export async function getGitHubSession(): Promise<{
  connected: boolean;
  user: GitHubUserSummary | null;
  error?: string;
}> {
  const resp = await fetch('/api/oauth/github/session', { credentials: 'include' });
  const data = await resp.json();
  return {
    connected: Boolean(data?.connected),
    user: (data?.user as GitHubUserSummary) || null,
    error: data?.error,
  };
}

export async function connectGitHubViaPopup(): Promise<GitHubUserSummary> {
  const urlResp = await fetch('/api/oauth/github/url', { credentials: 'include' });
  const urlData = (await urlResp.json()) as {
    url?: string;
    error?: string;
    callbackUrl?: string;
    missingSecrets?: string[];
  };

  if (!urlResp.ok || !urlData.url) {
    throw new Error(
      urlData.error ||
        'GitHub OAuth is not configured on the server. Configure GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET.'
    );
  }

  return new Promise<GitHubUserSummary>((resolve, reject) => {
    const popup = window.open(
      urlData.url,
      'craftsite_github_oauth',
      'width=600,height=720,menubar=no,toolbar=no,location=yes,status=no'
    );
    if (!popup) {
      reject(new Error('Popup window was blocked by the browser. Allow popups for CraftSite and retry.'));
      return;
    }

    let settled = false;
    const cleanup = () => {
      window.removeEventListener('message', onMessage);
      window.clearInterval(closedTimer);
    };

    const onMessage = (event: MessageEvent) => {
      const payload = event.data as {
        type?: string;
        ok?: boolean;
        user?: GitHubUserSummary;
        error?: string;
      } | null;
      if (!payload || payload.type !== 'CRAFTSITE_GITHUB_OAUTH') return;
      settled = true;
      cleanup();
      if (payload.ok && payload.user) {
        resolve(payload.user);
      } else {
        reject(new Error(payload.error || 'GitHub authorization failed.'));
      }
    };

    window.addEventListener('message', onMessage);

    const closedTimer = window.setInterval(async () => {
      if (popup.closed && !settled) {
        settled = true;
        cleanup();
        try {
          const session = await getGitHubSession();
          if (session.connected && session.user) {
            resolve(session.user);
          } else {
            reject(new Error('GitHub authorization popup closed before connecting.'));
          }
        } catch {
          reject(new Error('GitHub authorization popup was closed.'));
        }
      }
    }, 500);
  });
}

export async function disconnectGitHub(): Promise<void> {
  const resp = await fetch('/api/oauth/github/disconnect', {
    method: 'POST',
    credentials: 'include',
    headers: CSRF_HEADERS,
  });
  if (!resp.ok) {
    const data = await resp.json().catch(() => ({}));
    throw new Error(data?.error || 'Failed to disconnect GitHub.');
  }
}

export async function listGitHubRepos(): Promise<GitHubRepoItem[]> {
  const resp = await fetch('/api/github/repos', { credentials: 'include' });
  const data = await resp.json();
  if (!resp.ok) {
    throw new Error(data?.error || 'Failed to list GitHub repositories.');
  }
  return (data.repos || []) as GitHubRepoItem[];
}

export async function createGitHubRepo(params: {
  name: string;
  description?: string;
  privateRepo?: boolean;
}): Promise<GitHubRepoItem> {
  const resp = await fetch('/api/github/repos', {
    method: 'POST',
    credentials: 'include',
    headers: CSRF_HEADERS,
    body: JSON.stringify({
      name: params.name,
      description: params.description,
      private: Boolean(params.privateRepo),
    }),
  });
  const data = await resp.json();
  if (!resp.ok) {
    throw new Error(data?.error || 'Failed to create GitHub repository.');
  }
  return data.repo as GitHubRepoItem;
}

export async function listGitHubBranches(params: {
  owner: string;
  repo: string;
}): Promise<Array<{ name: string; sha: string }>> {
  const q = new URLSearchParams({ owner: params.owner, repo: params.repo });
  const resp = await fetch(`/api/github/branches?${q.toString()}`, { credentials: 'include' });
  const data = await resp.json();
  if (!resp.ok) {
    throw new Error(data?.error || 'Failed to load repository branches.');
  }
  return (data.branches || []) as Array<{ name: string; sha: string }>;
}

export async function listGitHubTree(params: {
  owner: string;
  repo: string;
  branch: string;
}): Promise<{ commitSha: string; truncated: boolean; tree: GitHubTreeItem[] }> {
  const q = new URLSearchParams({
    owner: params.owner,
    repo: params.repo,
    branch: params.branch,
  });
  const resp = await fetch(`/api/github/tree?${q.toString()}`, { credentials: 'include' });
  const data = await resp.json();
  if (!resp.ok) {
    throw new Error(data?.error || 'Failed to inspect repository file tree.');
  }
  return {
    commitSha: String(data.commitSha || ''),
    truncated: Boolean(data.truncated),
    tree: (data.tree || []) as GitHubTreeItem[],
  };
}

export async function importFromGitHubRepo(params: {
  owner: string;
  repo: string;
  branch: string;
  paths?: string[];
}): Promise<{
  commitSha: string;
  files: Array<{ path: string; mimeType: string; encoding: 'utf8' | 'base64'; content: string; sha: string }>;
  skippedLargeOrOverflow: number;
}> {
  const resp = await fetch('/api/github/import', {
    method: 'POST',
    credentials: 'include',
    headers: CSRF_HEADERS,
    body: JSON.stringify(params),
  });
  const data = await resp.json();
  if (!resp.ok) {
    throw new Error(data?.error || 'Failed to import files from GitHub repository.');
  }
  const rawList = (data.files || []) as Array<{
    path: string;
    sha: string;
    base64Content: string;
  }>;
  const decoded: Array<{
    path: string;
    mimeType: string;
    encoding: 'utf8' | 'base64';
    content: string;
    sha: string;
  }> = [];
  for (const item of rawList) {
    const entry = decodeRemoteFileToProjectEntry({
      path: item.path,
      base64Content: item.base64Content,
    });
    if (entry) {
      decoded.push({ ...entry, sha: item.sha });
    }
  }
  return {
    commitSha: String(data.commitSha || ''),
    files: decoded,
    skippedLargeOrOverflow: Number(data.skippedLargeOrOverflow || 0),
  };
}

export class GitHubConflictError extends Error {
  conflicts: GitHubPushConflict[];
  remoteCommitSha: string;
  constructor(message: string, conflicts: GitHubPushConflict[], remoteCommitSha: string) {
    super(message);
    this.name = 'GitHubConflictError';
    this.conflicts = conflicts;
    this.remoteCommitSha = remoteCommitSha;
  }
}

export async function pushProjectToGitHub(params: {
  owner: string;
  repo: string;
  branch: string;
  commitMessage: string;
  files: ProjectFile[];
  baseCommitSha?: string;
  knownFileShas?: Record<string, string>;
  forceOverwrite?: boolean;
}): Promise<{
  commitSha: string;
  htmlUrl: string;
  fileShas: Record<string, string>;
}> {
  const payloadFiles = params.files
    .filter((f) => f.type === 'file')
    .map((f) => ({
      path: f.path,
      content: f.content,
      encoding: f.encoding,
      expectedSha: params.knownFileShas?.[f.path] || null,
    }));

  const resp = await fetch('/api/github/push', {
    method: 'POST',
    credentials: 'include',
    headers: CSRF_HEADERS,
    body: JSON.stringify({
      owner: params.owner,
      repo: params.repo,
      branch: params.branch,
      commitMessage: params.commitMessage,
      baseCommitSha: params.baseCommitSha || '',
      forceOverwrite: Boolean(params.forceOverwrite),
      files: payloadFiles,
    }),
  });
  const data = await resp.json();
  if (resp.status === 409 && data?.conflict) {
    throw new GitHubConflictError(
      data.error || 'Remote repository has conflicting updates.',
      (data.conflicts || []) as GitHubPushConflict[],
      String(data.remoteCommitSha || '')
    );
  }
  if (!resp.ok) {
    throw new Error(data?.error || 'Failed to push files to GitHub.');
  }
  return {
    commitSha: String(data.commitSha || ''),
    htmlUrl: String(data.htmlUrl || ''),
    fileShas: (data.fileShas || {}) as Record<string, string>,
  };
}
