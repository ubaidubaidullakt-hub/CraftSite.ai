import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  FolderGit2,
  GitBranch,
  GitCommit,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import type {
  FileOperation,
  GitHubPushConflict,
  GitHubRepoItem,
  GitHubTreeItem,
  GitHubUserSummary,
  IntegrationsStatusSummary,
  PlanLimits,
  ProjectFile,
  ProjectSummary,
  SubscriptionPlan,
} from '../../types/craftsite';
import {
  GitHubConflictError,
  connectGitHubViaPopup,
  createGitHubRepo,
  disconnectGitHub,
  fetchIntegrationsStatus,
  getGitHubSession,
  importFromGitHubRepo,
  listGitHubBranches,
  listGitHubRepos,
  listGitHubTree,
  pushProjectToGitHub,
} from '../../services/integrations/githubService';
import { applyFileOperations } from '../../services/firebase/rtdbService';
import { canUseIntegrationFeature } from '../../utils/teamAccess';

interface GitHubSyncModalProps {
  open: boolean;
  onClose: () => void;
  effectiveOwnerUid: string;
  project: ProjectSummary;
  files: ProjectFile[];
  activePlan: SubscriptionPlan;
  limits: PlanLimits;
  isPremium: boolean;
  canModifyFiles: boolean;
  onFilesUpdated: (nextFiles: ProjectFile[]) => void;
  onLogActivity: (action: string, detail: string) => void;
}

export function GitHubSyncModal({
  open,
  onClose,
  effectiveOwnerUid,
  project,
  files,
  activePlan,
  limits,
  isPremium,
  canModifyFiles,
  onFilesUpdated,
  onLogActivity,
}: GitHubSyncModalProps) {
  const policy = canUseIntegrationFeature({
    feature: 'githubIntegration',
    activePlan,
  });

  const [statusInfo, setStatusInfo] = useState<IntegrationsStatusSummary | null>(null);
  const [ghUser, setGhUser] = useState<GitHubUserSummary | null>(null);
  const [repos, setRepos] = useState<GitHubRepoItem[]>([]);
  const [selectedRepoFull, setSelectedRepoFull] = useState('');
  const [branches, setBranches] = useState<Array<{ name: string; sha: string }>>([]);
  const [selectedBranch, setSelectedBranch] = useState('main');
  const [treeItems, setTreeItems] = useState<GitHubTreeItem[]>([]);
  const [baseCommitSha, setBaseCommitSha] = useState('');
  const [knownFileShas, setKnownFileShas] = useState<Record<string, string>>({});
  const [commitMessage, setCommitMessage] = useState(`Update ${project.name} from CraftSite`);

  const [newRepoName, setNewRepoName] = useState('');
  const [newRepoPrivate, setNewRepoPrivate] = useState(true);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<{
    message: string;
    items: GitHubPushConflict[];
    remoteCommitSha: string;
  } | null>(null);
  const [confirmPull, setConfirmPull] = useState(false);

  const selectedRepo = repos.find((r) => r.fullName === selectedRepoFull) || null;

  const loadSessionAndRepos = async () => {
    setLoading(true);
    setError(null);
    try {
      const [status, session] = await Promise.all([
        fetchIntegrationsStatus(),
        getGitHubSession(),
      ]);
      setStatusInfo(status);
      setGhUser(session.connected ? session.user : null);
      if (session.connected) {
        const list = await listGitHubRepos();
        setRepos(list);
        if (list.length > 0 && !selectedRepoFull) {
          setSelectedRepoFull(list[0].fullName);
          setSelectedBranch(list[0].defaultBranch || 'main');
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to check GitHub connection.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setCommitMessage(`Update ${project.name} from CraftSite`);
    setConflicts(null);
    setConfirmPull(false);
    setNotice(null);
    void loadSessionAndRepos();
  }, [open]);

  const loadRepoTree = async (repo: GitHubRepoItem, branchName: string) => {
    setBusy('Loading branches & repository tree…');
    setError(null);
    try {
      const brList = await listGitHubBranches({ owner: repo.ownerLogin, repo: repo.name });
      setBranches(brList);
      const effectiveBranch =
        brList.some((b) => b.name === branchName)
          ? branchName
          : brList[0]?.name || repo.defaultBranch || 'main';
      setSelectedBranch(effectiveBranch);

      const treeData = await listGitHubTree({
        owner: repo.ownerLogin,
        repo: repo.name,
        branch: effectiveBranch,
      });
      setTreeItems(treeData.tree);
      setBaseCommitSha(treeData.commitSha);
      const shas: Record<string, string> = {};
      for (const item of treeData.tree) {
        if (item.type === 'blob') shas[item.path] = item.sha;
      }
      setKnownFileShas(shas);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load repository details.');
    } finally {
      setBusy(null);
    }
  };

  useEffect(() => {
    if (!open || !ghUser || !selectedRepo) return;
    void loadRepoTree(selectedRepo, selectedBranch || selectedRepo.defaultBranch);
  }, [selectedRepoFull, ghUser?.login]);

  if (!open) return null;

  const handleConnect = async () => {
    setBusy('Waiting for GitHub OAuth popup…');
    setError(null);
    try {
      const user = await connectGitHubViaPopup();
      setGhUser(user);
      const list = await listGitHubRepos();
      setRepos(list);
      if (list.length > 0) {
        setSelectedRepoFull(list[0].fullName);
        setSelectedBranch(list[0].defaultBranch || 'main');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'GitHub sign-in failed.');
    } finally {
      setBusy(null);
    }
  };

  const handleDisconnect = async () => {
    await disconnectGitHub();
    setGhUser(null);
    setRepos([]);
    setTreeItems([]);
    setSelectedRepoFull('');
    setNotice('GitHub account disconnected.');
  };

  const handleCreateRepo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRepoName.trim()) return;
    setBusy('Creating GitHub repository…');
    setError(null);
    try {
      const created = await createGitHubRepo({
        name: newRepoName.trim(),
        description: project.description,
        privateRepo: newRepoPrivate,
      });
      setNewRepoName('');
      const updated = [created, ...repos];
      setRepos(updated);
      setSelectedRepoFull(created.fullName);
      setSelectedBranch(created.defaultBranch || 'main');
      setNotice(`Repository "${created.fullName}" created.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create repository.');
    } finally {
      setBusy(null);
    }
  };

  const handleImportPull = async () => {
    if (!selectedRepo) return;
    if (!canModifyFiles) {
      setError('Viewers cannot overwrite or import files into this project.');
      return;
    }
    setConfirmPull(false);
    setBusy(`Importing files from ${selectedRepo.fullName}@${selectedBranch}…`);
    setError(null);
    setNotice(null);
    try {
      const imported = await importFromGitHubRepo({
        owner: selectedRepo.ownerLogin,
        repo: selectedRepo.name,
        branch: selectedBranch,
      });
      const ops: FileOperation[] = imported.files.map((f) => ({
        op: 'write_file',
        path: f.path,
        content: f.content,
        encoding: f.encoding,
      }));
      const res = await applyFileOperations({
        uid: effectiveOwnerUid,
        projectId: project.id,
        operations: ops,
        limits,
        isPremium,
        existingFiles: files,
      });
      onFilesUpdated(res.files);
      setBaseCommitSha(imported.commitSha);
      const nextShas: Record<string, string> = { ...knownFileShas };
      for (const f of imported.files) nextShas[f.path] = f.sha;
      setKnownFileShas(nextShas);
      setNotice(
        `Imported ${imported.files.length} file(s) from ${selectedRepo.fullName}@${selectedBranch}.`
      );
      onLogActivity('Imported from GitHub', `${selectedRepo.fullName}@${selectedBranch} (${imported.files.length} files)`);
      if (res.errors.length > 0) setError(res.errors.join(' '));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'GitHub import failed.');
    } finally {
      setBusy(null);
    }
  };

  const handlePush = async (forceOverwrite = false) => {
    if (!selectedRepo) return;
    if (!commitMessage.trim()) {
      setError('Enter a commit message before pushing.');
      return;
    }
    setBusy(forceOverwrite ? 'Force pushing updates to GitHub…' : 'Pushing commit to GitHub…');
    setError(null);
    setNotice(null);
    setConflicts(null);
    try {
      const res = await pushProjectToGitHub({
        owner: selectedRepo.ownerLogin,
        repo: selectedRepo.name,
        branch: selectedBranch,
        commitMessage: commitMessage.trim(),
        files,
        baseCommitSha,
        knownFileShas,
        forceOverwrite,
      });
      setBaseCommitSha(res.commitSha);
      setKnownFileShas(res.fileShas);
      setNotice(`Committed & pushed to ${selectedRepo.fullName}@${selectedBranch} (${res.commitSha.slice(0, 7)}).`);
      onLogActivity('Pushed commit to GitHub', `${selectedRepo.fullName}@${selectedBranch}: ${commitMessage.trim()}`);
      await loadRepoTree(selectedRepo, selectedBranch);
    } catch (err) {
      if (err instanceof GitHubConflictError) {
        setConflicts({
          message: err.message,
          items: err.conflicts,
          remoteCommitSha: err.remoteCommitSha,
        });
      } else {
        setError(err instanceof Error ? err.message : 'GitHub push failed.');
      }
    } finally {
      setBusy(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="GitHub Repository Sync"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65"
    >
      <div className="max-w-3xl w-full max-h-[90vh] overflow-y-auto rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 space-y-5 shadow-2xl text-xs">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <FolderGit2 className="w-5 h-5 text-zinc-950 dark:text-zinc-50 shrink-0" />
            <div>
              <h2 className="font-display text-lg font-bold">GitHub Repository Sync</h2>
              <p className="text-zinc-500 mt-0.5">
                Connect via official GitHub OAuth to browse repos, switch branches, pull code, or push commits with SHA conflict detection.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close GitHub sync modal"
            className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-950 dark:hover:text-zinc-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!policy.allowed && (
          <div className="p-4 rounded-lg border border-amber-300 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200 flex items-center gap-2">
            <Lock className="w-4 h-4 shrink-0" />
            <span>{policy.reason}</span>
          </div>
        )}

        {error && (
          <div role="alert" className="p-3 rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        {notice && (
          <div role="status" className="p-3 rounded-lg border border-emerald-300 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {conflicts && (
          <div className="p-4 rounded-xl border border-amber-300 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 space-y-3">
            <div className="flex items-start gap-2 text-amber-900 dark:text-amber-200">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Remote SHA Conflict Detected (HTTP 409)</p>
                <p className="text-[11px] mt-0.5">{conflicts.message}</p>
              </div>
            </div>
            <ul className="max-h-32 overflow-y-auto space-y-1 font-mono text-[11px] bg-white/80 dark:bg-zinc-950/80 p-2.5 rounded-lg border border-amber-200 dark:border-amber-900">
              {conflicts.items.map((c) => (
                <li key={c.path}>
                  {c.path} ({c.reason === 'deleted_remotely' ? 'deleted on remote' : 'modified on remote'})
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => selectedRepo && void loadRepoTree(selectedRepo, selectedBranch)}
                className="px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 font-semibold"
              >
                Refresh Remote SHA
              </button>
              <button
                type="button"
                onClick={() => setConflicts(null)}
                className="px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handlePush(true)}
                className="px-4 py-1.5 rounded-lg bg-amber-600 text-white font-semibold"
              >
                Confirm Overwrite Remote
              </button>
            </div>
          </div>
        )}

        {confirmPull && selectedRepo && (
          <div className="p-4 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 space-y-3">
            <p className="font-semibold">
              Confirm importing files from {selectedRepo.fullName} ({selectedBranch})? Matching local project files will be updated.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmPull(false)}
                className="px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleImportPull()}
                className="px-4 py-1.5 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold"
              >
                Confirm Import
              </button>
            </div>
          </div>
        )}

        {loading ? (
          <div className="h-32 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 animate-pulse" />
        ) : statusInfo && !statusInfo.github.configured ? (
          <div className="p-5 rounded-xl border border-amber-300 dark:border-amber-900 bg-amber-50/60 dark:bg-amber-950/20 space-y-2.5">
            <p className="font-semibold text-sm">GitHub OAuth App Not Configured on Server</p>
            <p className="text-zinc-600 dark:text-zinc-400 leading-relaxed">
              GitHub connections use official OAuth only (personal access tokens are never collected). Configure{' '}
              <code className="font-mono">GITHUB_CLIENT_ID</code> and{' '}
              <code className="font-mono">GITHUB_CLIENT_SECRET</code> on the backend with callback URL{' '}
              <code className="font-mono break-all">
                {(statusInfo.github.callbackUrls && statusInfo.github.callbackUrls[0]) || '/api/oauth/github/callback'}
              </code>.
            </p>
          </div>
        ) : !ghUser ? (
          <div className="p-6 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/40 text-center space-y-3">
            <FolderGit2 className="w-8 h-8 mx-auto text-zinc-700 dark:text-zinc-300" />
            <p className="font-semibold text-sm">Connect your GitHub Account</p>
            <p className="text-zinc-500 max-w-md mx-auto">
              Authorizes securely via GitHub OAuth 2.0 in an encrypted HttpOnly session cookie.
            </p>
            <button
              type="button"
              disabled={!policy.allowed || Boolean(busy)}
              onClick={handleConnect}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold disabled:opacity-45"
            >
              <FolderGit2 className="w-4 h-4" />
              <span>{busy ? busy : 'Connect with GitHub OAuth'}</span>
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/40 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-semibold">
                  Connected as <span className="font-mono">@{ghUser.login}</span>
                </p>
                {ghUser.name && <p className="text-[11px] text-zinc-500">{ghUser.name}</p>}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void loadSessionAndRepos()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Reload</span>
                </button>
                <button
                  type="button"
                  onClick={handleDisconnect}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-300 dark:border-red-900 text-red-600 dark:text-red-400 font-semibold"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Disconnect</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="gh-repo-sel" className="block font-semibold mb-1">
                  Repository
                </label>
                <select
                  id="gh-repo-sel"
                  value={selectedRepoFull}
                  onChange={(e) => setSelectedRepoFull(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono"
                >
                  {repos.map((r) => (
                    <option key={r.id} value={r.fullName}>
                      {r.fullName} {r.private ? '(private)' : '(public)'}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="gh-branch-sel" className="block font-semibold mb-1">
                  Branch
                </label>
                <div className="flex items-center gap-1.5">
                  <GitBranch className="w-4 h-4 text-zinc-400 shrink-0" />
                  <select
                    id="gh-branch-sel"
                    value={selectedBranch}
                    onChange={(e) => {
                      const next = e.target.value;
                      setSelectedBranch(next);
                      if (selectedRepo) void loadRepoTree(selectedRepo, next);
                    }}
                    className="flex-1 h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono"
                  >
                    {branches.length === 0 ? (
                      <option value={selectedBranch}>{selectedBranch}</option>
                    ) : (
                      branches.map((b) => (
                        <option key={b.name} value={b.name}>
                          {b.name}
                        </option>
                      ))
                    )}
                  </select>
                  {selectedRepo && (
                    <a
                      href={selectedRepo.htmlUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="Open repository on GitHub"
                      className="h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 inline-flex items-center"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              </div>
            </div>

            <form
              onSubmit={handleCreateRepo}
              className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/30 flex flex-wrap items-center gap-2"
            >
              <input
                type="text"
                value={newRepoName}
                onChange={(e) => setNewRepoName(e.target.value)}
                placeholder="Create new repo (e.g. craftsite-landing)"
                className="flex-1 min-w-[180px] h-8 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono"
              />
              <label className="inline-flex items-center gap-1.5 cursor-pointer px-2">
                <input
                  type="checkbox"
                  checked={newRepoPrivate}
                  onChange={(e) => setNewRepoPrivate(e.target.checked)}
                />
                <span>Private</span>
              </label>
              <button
                type="submit"
                disabled={!newRepoName.trim() || Boolean(busy)}
                className="inline-flex items-center gap-1 h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-semibold"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Create Repo</span>
              </button>
            </form>

            <div className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-3">
              <div>
                <label htmlFor="gh-commit-msg" className="block font-semibold mb-1">
                  Commit Message
                </label>
                <div className="flex items-center gap-2">
                  <GitCommit className="w-4 h-4 text-zinc-400 shrink-0" />
                  <input
                    id="gh-commit-msg"
                    type="text"
                    value={commitMessage}
                    onChange={(e) => setCommitMessage(e.target.value)}
                    className="flex-1 h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-zinc-500 font-mono">
                  {busy || `${treeItems.filter((t) => t.type === 'blob').length} remote file(s) · ${files.filter((f) => f.type === 'file').length} local file(s)`}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!policy.allowed || !canModifyFiles || !selectedRepo || Boolean(busy)}
                    onClick={() => setConfirmPull(true)}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900 disabled:opacity-45"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Pull / Import Branch</span>
                  </button>
                  <button
                    type="button"
                    disabled={!policy.allowed || !selectedRepo || Boolean(busy)}
                    onClick={() => void handlePush(false)}
                    className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold disabled:opacity-45"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Push Commit</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
              <div className="px-3.5 py-2 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 font-semibold">
                Repository Files ({selectedBranch})
              </div>
              <div className="max-h-44 overflow-y-auto divide-y divide-zinc-200 dark:divide-zinc-800 font-mono text-[11px]">
                {treeItems.length === 0 ? (
                  <p className="p-3 text-zinc-500 font-sans">No files indexed on this branch yet.</p>
                ) : (
                  treeItems
                    .filter((t) => t.type === 'blob')
                    .slice(0, 80)
                    .map((item) => (
                      <div key={item.path} className="px-3.5 py-1.5 flex items-center justify-between">
                        <span className="truncate">{item.path}</span>
                        <span className="text-zinc-400">{item.sha.slice(0, 7)}</span>
                      </div>
                    ))
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
