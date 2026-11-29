import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowUpRight,
  Bot,
  CheckCircle2,
  Cloud,
  Folder,
  FolderPlus,
  GitBranch,
  Github,
  HardDrive,
  Lock,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { AppShell } from '../layouts/AppShell';
import { useAuth } from '../contexts/AuthContext';
import {
  connectGoogleDrive,
  createDriveFolder,
  disconnectGoogleDrive,
  getCachedDriveUser,
  getDriveAboutInfo,
  isGoogleDriveConnectedInMemory,
  listDriveFolderContents,
} from '../services/integrations/googleDriveService';
import {
  connectGitHubViaPopup,
  createGitHubRepo,
  disconnectGitHub,
  fetchIntegrationsStatus,
  getGitHubSession,
  listGitHubBranches,
  listGitHubRepos,
  listGitHubTree,
} from '../services/integrations/githubService';
import { formatBytes } from '../utils/quotaEngine';
import { canUseIntegrationFeature, canUseTeamCollaboration } from '../utils/teamAccess';
import type {
  GitHubRepoItem,
  GitHubTreeItem,
  GitHubUserSummary,
  GoogleDriveFileItem,
  GoogleDriveQuotaInfo,
  GoogleDriveUserInfo,
  IntegrationsStatusSummary,
} from '../types/craftsite';

export function IntegrationsPage() {
  const { activePlan, plans, subscription, isPremium } = useAuth();

  const [statusSummary, setStatusSummary] = useState<IntegrationsStatusSummary | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  // Google Drive State (in-memory token only)
  const [driveConnected, setDriveConnected] = useState(() => isGoogleDriveConnectedInMemory());
  const [driveUser, setDriveUser] = useState<GoogleDriveUserInfo | null>(() => getCachedDriveUser());
  const [driveQuota, setDriveQuota] = useState<GoogleDriveQuotaInfo | null>(null);
  const [driveFiles, setDriveFiles] = useState<GoogleDriveFileItem[]>([]);
  const [driveFolderStack, setDriveFolderStack] = useState<Array<{ id: string; name: string }>>([
    { id: 'root', name: 'My Drive' },
  ]);
  const [driveBusy, setDriveBusy] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [driveMessage, setDriveMessage] = useState<string | null>(null);
  const [driveLastSyncAt, setDriveLastSyncAt] = useState<number | null>(null);
  const [newFolderName, setNewFolderName] = useState('');
  const [creatingFolderOpen, setCreatingFolderOpen] = useState(false);

  // GitHub State (HttpOnly server cookie session)
  const [ghConnected, setGhConnected] = useState(false);
  const [ghUser, setGhUser] = useState<GitHubUserSummary | null>(null);
  const [ghRepos, setGhRepos] = useState<GitHubRepoItem[]>([]);
  const [selectedRepoFullName, setSelectedRepoFullName] = useState('');
  const [ghBranches, setGhBranches] = useState<Array<{ name: string; sha: string }>>([]);
  const [selectedBranch, setSelectedBranch] = useState('');
  const [ghTree, setGhTree] = useState<GitHubTreeItem[]>([]);
  const [ghBusy, setGhBusy] = useState(false);
  const [ghError, setGhError] = useState<string | null>(null);
  const [ghMessage, setGhMessage] = useState<string | null>(null);
  const [newRepoOpen, setNewRepoOpen] = useState(false);
  const [newRepoName, setNewRepoName] = useState('');
  const [newRepoPrivate, setNewRepoPrivate] = useState(true);

  const drivePolicy = canUseIntegrationFeature({
    feature: 'googleDriveIntegration',
    activePlan,
  });
  const githubPolicy = canUseIntegrationFeature({
    feature: 'githubIntegration',
    activePlan,
  });
  const teamPolicy = canUseTeamCollaboration({
    subscription,
    premiumPlan: plans.premium,
  });

  const currentDriveFolder = driveFolderStack[driveFolderStack.length - 1] || {
    id: 'root',
    name: 'My Drive',
  };

  const refreshDriveFolder = useCallback(async (folderId: string) => {
    setDriveBusy(true);
    setDriveError(null);
    try {
      const [about, files] = await Promise.all([
        getDriveAboutInfo(),
        listDriveFolderContents({ folderId }),
      ]);
      setDriveUser(about.user);
      setDriveQuota(about.quota);
      setDriveFiles(files);
      setDriveConnected(true);
      setDriveLastSyncAt(Date.now());
    } catch (err) {
      setDriveConnected(isGoogleDriveConnectedInMemory());
      setDriveError(err instanceof Error ? err.message : 'Unable to query Google Drive.');
    } finally {
      setDriveBusy(false);
    }
  }, []);

  const refreshGitHubSessionAndRepos = useCallback(async () => {
    setGhBusy(true);
    setGhError(null);
    try {
      const session = await getGitHubSession();
      setGhConnected(session.connected);
      setGhUser(session.user);
      if (session.connected) {
        const repos = await listGitHubRepos();
        setGhRepos(repos);
        if (repos.length > 0 && !selectedRepoFullName) {
          setSelectedRepoFullName(repos[0].fullName);
          setSelectedBranch(repos[0].defaultBranch || 'main');
        }
      } else {
        setGhRepos([]);
        setGhBranches([]);
        setGhTree([]);
      }
    } catch (err) {
      setGhError(err instanceof Error ? err.message : 'Unable to check GitHub session.');
    } finally {
      setGhBusy(false);
    }
  }, [selectedRepoFullName]);

  useEffect(() => {
    fetchIntegrationsStatus()
      .then(setStatusSummary)
      .catch((err) =>
        setStatusError(err instanceof Error ? err.message : 'Unable to inspect server integration status.')
      );
    void refreshGitHubSessionAndRepos();
    if (isGoogleDriveConnectedInMemory()) {
      void refreshDriveFolder('root');
    }
  }, [refreshDriveFolder, refreshGitHubSessionAndRepos]);

  useEffect(() => {
    const repo = ghRepos.find((r) => r.fullName === selectedRepoFullName);
    if (!ghConnected || !repo) {
      setGhBranches([]);
      setGhTree([]);
      return;
    }
    listGitHubBranches({ owner: repo.ownerLogin, repo: repo.name })
      .then((list) => {
        setGhBranches(list);
        const branchName = list.some((b) => b.name === repo.defaultBranch)
          ? repo.defaultBranch
          : list[0]?.name || repo.defaultBranch || 'main';
        setSelectedBranch(branchName);
      })
      .catch(() => {});
  }, [ghConnected, selectedRepoFullName, ghRepos]);

  useEffect(() => {
    const repo = ghRepos.find((r) => r.fullName === selectedRepoFullName);
    if (!ghConnected || !repo || !selectedBranch) {
      setGhTree([]);
      return;
    }
    listGitHubTree({ owner: repo.ownerLogin, repo: repo.name, branch: selectedBranch })
      .then((res) => setGhTree(res.tree))
      .catch(() => {});
  }, [ghConnected, selectedRepoFullName, selectedBranch, ghRepos]);

  const handleConnectDrive = async () => {
    if (!drivePolicy.allowed) {
      setDriveError(drivePolicy.reason || 'Disabled by plan.');
      return;
    }
    setDriveBusy(true);
    setDriveError(null);
    setDriveMessage(null);
    try {
      const info = await connectGoogleDrive();
      setDriveConnected(true);
      setDriveUser(info.user);
      setDriveQuota(info.quota);
      setDriveFolderStack([{ id: 'root', name: 'My Drive' }]);
      const files = await listDriveFolderContents({ folderId: 'root' });
      setDriveFiles(files);
      setDriveLastSyncAt(Date.now());
      setDriveMessage(`Connected Google Drive for ${info.user.emailAddress || info.user.displayName}.`);
    } catch (err) {
      setDriveError(err instanceof Error ? err.message : 'Google Drive connection failed.');
    } finally {
      setDriveBusy(false);
    }
  };

  const handleDisconnectDrive = async () => {
    setDriveBusy(true);
    setDriveError(null);
    try {
      await disconnectGoogleDrive();
      setDriveConnected(false);
      setDriveUser(null);
      setDriveQuota(null);
      setDriveFiles([]);
      setDriveMessage('Google Drive disconnected and in-memory token cleared.');
    } finally {
      setDriveBusy(false);
    }
  };

  const handleCreateDriveFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    setDriveBusy(true);
    setDriveError(null);
    try {
      await createDriveFolder({ name: newFolderName.trim(), parentId: currentDriveFolder.id });
      setNewFolderName('');
      setCreatingFolderOpen(false);
      await refreshDriveFolder(currentDriveFolder.id);
      setDriveMessage('Created folder in Google Drive.');
    } catch (err) {
      setDriveError(err instanceof Error ? err.message : 'Unable to create folder.');
    } finally {
      setDriveBusy(false);
    }
  };

  const handleConnectGitHub = async () => {
    if (!githubPolicy.allowed) {
      setGhError(githubPolicy.reason || 'Disabled by plan.');
      return;
    }
    setGhBusy(true);
    setGhError(null);
    setGhMessage(null);
    try {
      const user = await connectGitHubViaPopup();
      setGhConnected(true);
      setGhUser(user);
      const repos = await listGitHubRepos();
      setGhRepos(repos);
      if (repos[0]) {
        setSelectedRepoFullName(repos[0].fullName);
        setSelectedBranch(repos[0].defaultBranch || 'main');
      }
      setGhMessage(`Connected GitHub account @${user.login}.`);
    } catch (err) {
      setGhError(err instanceof Error ? err.message : 'GitHub authorization failed.');
    } finally {
      setGhBusy(false);
    }
  };

  const handleDisconnectGitHub = async () => {
    setGhBusy(true);
    setGhError(null);
    try {
      await disconnectGitHub();
      setGhConnected(false);
      setGhUser(null);
      setGhRepos([]);
      setGhBranches([]);
      setGhTree([]);
      setGhMessage('GitHub account disconnected.');
    } catch (err) {
      setGhError(err instanceof Error ? err.message : 'Unable to disconnect GitHub.');
    } finally {
      setGhBusy(false);
    }
  };

  const handleCreateRepo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRepoName.trim()) return;
    setGhBusy(true);
    setGhError(null);
    try {
      const created = await createGitHubRepo({
        name: newRepoName.trim(),
        privateRepo: newRepoPrivate,
      });
      setNewRepoName('');
      setNewRepoOpen(false);
      const repos = await listGitHubRepos();
      setGhRepos(repos);
      setSelectedRepoFullName(created.fullName);
      setSelectedBranch(created.defaultBranch || 'main');
      setGhMessage(`Created GitHub repository ${created.fullName}.`);
    } catch (err) {
      setGhError(err instanceof Error ? err.message : 'Failed to create repository.');
    } finally {
      setGhBusy(false);
    }
  };

  const activeRepo = ghRepos.find((r) => r.fullName === selectedRepoFullName);

  return (
    <AppShell
      title="Account Integrations & Collaboration"
      breadcrumb="CraftSite / Integrations"
      actions={
        <Link
          to="/projects"
          className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900"
        >
          <span>Open Studio Projects</span>
          <ArrowUpRight className="w-3.5 h-3.5" />
        </Link>
      }
    >
      <div className="max-w-5xl space-y-6">
        <div className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/40 text-xs text-zinc-600 dark:text-zinc-400">
          Connect external storage and repository accounts via official OAuth without creating manual personal tokens or exposing credentials. Use project-level sync directly inside any Studio workspace or test connections here.
        </div>

        {statusError && (
          <div className="p-3 rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
            {statusError}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* 1. Google Drive Integration */}
          <section className="p-6 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 flex items-center justify-center">
                  <HardDrive className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                </div>
                <div>
                  <h2 className="font-display text-base font-bold">Google Drive</h2>
                  <p className="text-xs text-zinc-500">
                    Automatic OAuth · Scopes: <code className="font-mono">drive.file</code>,{' '}
                    <code className="font-mono">drive.readonly</code>
                  </p>
                </div>
              </div>
              <span
                className={`px-2.5 py-0.5 rounded text-[11px] font-mono font-semibold ${
                  driveConnected
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                    : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400'
                }`}
              >
                {driveConnected ? 'Connected' : 'Disconnected'}
              </span>
            </div>

            {!drivePolicy.allowed && (
              <div className="p-3 rounded-lg border border-amber-300 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-800 dark:text-amber-300">
                {drivePolicy.reason}
              </div>
            )}

            {driveError && (
              <div role="alert" className="p-3 rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
                {driveError}
              </div>
            )}
            {driveMessage && (
              <div className="p-3 rounded-lg border border-emerald-300 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-800 dark:text-emerald-300">
                {driveMessage}
              </div>
            )}

            {!driveConnected ? (
              <div className="space-y-3 pt-1">
                <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                  Back up websites, restore <code className="font-mono">.craftsite.json</code> snapshots, import assets, and sync selected project files directly with your personal Google Drive storage. Tokens stay strictly in session memory.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={driveBusy || !drivePolicy.allowed || statusSummary?.googleDrive.configured === false}
                    onClick={handleConnectDrive}
                    className="inline-flex items-center gap-2.5 h-10 px-4 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-semibold hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-50"
                  >
                    <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                      <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z" />
                      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z" />
                      <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z" />
                      <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z" />
                    </svg>
                    <span>{driveBusy ? 'Connecting…' : 'Sign in with Google'}</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="p-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50 text-xs space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold">{driveUser?.displayName}</p>
                      <p className="font-mono text-[11px] text-zinc-500">{driveUser?.emailAddress}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={driveBusy}
                        onClick={() => refreshDriveFolder(currentDriveFolder.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-zinc-200 dark:border-zinc-800 font-medium hover:bg-white dark:hover:bg-zinc-950"
                      >
                        <RefreshCw className={`w-3 h-3 ${driveBusy ? 'animate-spin' : ''}`} />
                        <span>Refresh</span>
                      </button>
                      <button
                        type="button"
                        disabled={driveBusy}
                        onClick={handleDisconnectDrive}
                        className="px-2.5 py-1.5 rounded border border-red-300 dark:border-red-900 text-red-600 font-semibold"
                      >
                        Disconnect
                      </button>
                    </div>
                  </div>
                  {driveQuota && (
                    <p className="text-[11px] font-mono text-zinc-500 tabular-nums">
                      Drive storage: {formatBytes(driveQuota.usageBytes)} used
                      {driveQuota.limitBytes ? ` of ${formatBytes(driveQuota.limitBytes)}` : ''}
                      {driveLastSyncAt ? ` · Last synced ${new Date(driveLastSyncAt).toLocaleTimeString()}` : ''}
                    </p>
                  )}
                </div>

                {/* Drive Folder Explorer */}
                <div className="border border-zinc-200 dark:border-zinc-800 rounded-lg overflow-hidden text-xs">
                  <div className="px-3 py-2 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1 flex-wrap font-mono text-[11px]">
                      {driveFolderStack.map((crumb, idx) => (
                        <button
                          key={crumb.id}
                          type="button"
                          onClick={() => {
                            const nextStack = driveFolderStack.slice(0, idx + 1);
                            setDriveFolderStack(nextStack);
                            void refreshDriveFolder(crumb.id);
                          }}
                          className="hover:underline text-blue-600 dark:text-blue-400"
                        >
                          {idx > 0 ? `/ ${crumb.name}` : crumb.name}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => setCreatingFolderOpen((v) => !v)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-semibold text-[11px]"
                    >
                      <FolderPlus className="w-3 h-3" />
                      <span>New Folder</span>
                    </button>
                  </div>

                  {creatingFolderOpen && (
                    <form
                      onSubmit={handleCreateDriveFolder}
                      className="p-2.5 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/40 flex items-center gap-2"
                    >
                      <input
                        type="text"
                        value={newFolderName}
                        onChange={(e) => setNewFolderName(e.target.value)}
                        placeholder="Folder name..."
                        className="flex-1 h-8 px-2.5 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs"
                      />
                      <button
                        type="submit"
                        disabled={driveBusy}
                        className="h-8 px-3 rounded bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold text-xs"
                      >
                        Create
                      </button>
                    </form>
                  )}

                  <div className="max-h-56 overflow-y-auto divide-y divide-zinc-200 dark:divide-zinc-800">
                    {driveFiles.length === 0 ? (
                      <p className="p-4 text-center text-zinc-500">Folder is empty.</p>
                    ) : (
                      driveFiles.map((f) => (
                        <div
                          key={f.id}
                          className="px-3 py-2 flex items-center justify-between gap-2 hover:bg-zinc-50 dark:hover:bg-zinc-900/40"
                        >
                          {f.isFolder ? (
                            <button
                              type="button"
                              onClick={() => {
                                setDriveFolderStack((prev) => [...prev, { id: f.id, name: f.name }]);
                                void refreshDriveFolder(f.id);
                              }}
                              className="flex items-center gap-2 font-medium text-left truncate hover:underline"
                            >
                              <Folder className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                              <span className="truncate">{f.name}</span>
                            </button>
                          ) : (
                            <span className="flex items-center gap-2 truncate">
                              <Cloud className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                              <span className="truncate">{f.name}</span>
                            </span>
                          )}
                          <span className="text-[11px] font-mono text-zinc-500 shrink-0">
                            {f.sizeBytes ? formatBytes(f.sizeBytes) : f.isFolder ? 'Folder' : ''}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
                <p className="text-[11px] text-zinc-500">
                  Tip: Open any project in Studio and click <strong>Drive Sync</strong> to upload project backups, sync individual files, or restore <code className="font-mono">.craftsite.json</code> backups directly into a workspace.
                </p>
              </div>
            )}
          </section>

          {/* 2. GitHub Integration */}
          <section className="p-6 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 flex items-center justify-center">
                  <Github className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="font-display text-base font-bold">GitHub</h2>
                  <p className="text-xs text-zinc-500">
                    OAuth 2.0 Popup + HttpOnly Proxy · Never asks for PATs
                  </p>
                </div>
              </div>
              <span
                className={`px-2.5 py-0.5 rounded text-[11px] font-mono font-semibold ${
                  ghConnected
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                    : statusSummary?.github.configured === false
                      ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                      : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400'
                }`}
              >
                {ghConnected
                  ? 'Connected'
                  : statusSummary?.github.configured === false
                    ? 'OAuth App Needed'
                    : 'Disconnected'}
              </span>
            </div>

            {!githubPolicy.allowed && (
              <div className="p-3 rounded-lg border border-amber-300 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-800 dark:text-amber-300">
                {githubPolicy.reason}
              </div>
            )}

            {ghError && (
              <div role="alert" className="p-3 rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
                {ghError}
              </div>
            )}
            {ghMessage && (
              <div className="p-3 rounded-lg border border-emerald-300 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-800 dark:text-emerald-300">
                {ghMessage}
              </div>
            )}

            {statusSummary && !statusSummary.github.configured ? (
              <div className="p-4 rounded-lg border border-amber-300 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/20 text-xs space-y-2.5">
                <div className="flex items-center gap-2 font-semibold text-amber-900 dark:text-amber-200">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>GitHub OAuth App Registration Required</span>
                </div>
                <p className="text-amber-800 dark:text-amber-300 leading-relaxed">
                  GitHub does not allow third-party apps to register OAuth Apps automatically on your behalf. Missing server secrets:{' '}
                  <code className="font-mono font-semibold">
                    {statusSummary.github.missingSecrets.join(', ')}
                  </code>
                  . CraftSite will never ask for or store a manual Personal Access Token.
                </p>
                <div className="p-2.5 rounded bg-white/80 dark:bg-zinc-950 border border-amber-200 dark:border-amber-900/60 font-mono text-[11px] space-y-1 break-all">
                  <p className="font-sans font-semibold text-zinc-700 dark:text-zinc-300">
                    Register OAuth Callback URL in GitHub Developer Settings, then add secrets in AI Studio:
                  </p>
                  {statusSummary.github.callbackUrls.map((cb) => (
                    <p key={cb} className="text-blue-700 dark:text-blue-400">
                      {cb}
                    </p>
                  ))}
                </div>
              </div>
            ) : !ghConnected ? (
              <div className="space-y-3 pt-1">
                <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                  Authorize CraftSite via GitHub OAuth to browse repositories, create new repos, switch branches, pull updates, detect SHA conflicts, and push atomic commits. Tokens stay strictly in signed HttpOnly server cookies.
                </p>
                <button
                  type="button"
                  disabled={ghBusy || !githubPolicy.allowed}
                  onClick={handleConnectGitHub}
                  className="inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                >
                  <Github className="w-4 h-4" />
                  <span>{ghBusy ? 'Waiting for GitHub…' : 'Connect GitHub'}</span>
                </button>
              </div>
            ) : (
              <div className="space-y-4 text-xs">
                <div className="p-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50 flex items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold">@{ghUser?.login}</p>
                    {ghUser?.name && <p className="text-zinc-500">{ghUser.name}</p>}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setNewRepoOpen((v) => !v)}
                      className="px-2.5 py-1.5 rounded border border-zinc-200 dark:border-zinc-800 font-semibold"
                    >
                      New Repo
                    </button>
                    <button
                      type="button"
                      disabled={ghBusy}
                      onClick={handleDisconnectGitHub}
                      className="px-2.5 py-1.5 rounded border border-red-300 dark:border-red-900 text-red-600 font-semibold"
                    >
                      Disconnect
                    </button>
                  </div>
                </div>

                {newRepoOpen && (
                  <form
                    onSubmit={handleCreateRepo}
                    className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/40 space-y-2.5"
                  >
                    <input
                      type="text"
                      required
                      value={newRepoName}
                      onChange={(e) => setNewRepoName(e.target.value)}
                      placeholder="my-craftsite-project"
                      className="w-full h-9 px-2.5 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                    />
                    <div className="flex items-center justify-between">
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={newRepoPrivate}
                          onChange={(e) => setNewRepoPrivate(e.target.checked)}
                        />
                        <span>Private repository</span>
                      </label>
                      <button
                        type="submit"
                        disabled={ghBusy}
                        className="h-8 px-3 rounded bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold"
                      >
                        Create
                      </button>
                    </div>
                  </form>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block mb-1 font-medium">Repository ({ghRepos.length})</label>
                    <select
                      value={selectedRepoFullName}
                      onChange={(e) => setSelectedRepoFullName(e.target.value)}
                      className="w-full h-9 px-2.5 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                    >
                      {ghRepos.map((r) => (
                        <option key={r.id} value={r.fullName}>
                          {r.fullName} {r.private ? '(Private)' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block mb-1 font-medium flex items-center gap-1">
                      <GitBranch className="w-3 h-3" />
                      <span>Branch</span>
                    </label>
                    <select
                      value={selectedBranch}
                      onChange={(e) => setSelectedBranch(e.target.value)}
                      className="w-full h-9 px-2.5 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                    >
                      {ghBranches.map((b) => (
                        <option key={b.name} value={b.name}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {activeRepo && (
                  <div className="border border-zinc-200 dark:border-zinc-800 rounded-lg max-h-44 overflow-y-auto divide-y divide-zinc-200 dark:divide-zinc-800">
                    {ghTree.filter((t) => t.type === 'blob').slice(0, 40).map((item) => (
                      <div key={item.path} className="px-3 py-1.5 flex items-center justify-between font-mono text-[11px]">
                        <span className="truncate">{item.path}</span>
                        <span className="text-zinc-400 shrink-0">
                          {item.size ? formatBytes(item.size) : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
                <p className="text-[11px] text-zinc-500">
                  Open any project in Studio and click <strong>GitHub Sync</strong> to import a repository, pull updates, or push commits with conflict checking.
                </p>
              </div>
            )}
          </section>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* 3. ChatGPT Account Connection (Honest Official Support Check) */}
          <section className="p-6 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 flex items-center justify-center">
                  <Sparkles className="w-5 h-5 text-zinc-500" />
                </div>
                <div>
                  <h2 className="font-display text-base font-bold">ChatGPT Account Connection</h2>
                  <p className="text-xs text-zinc-500">
                    Official OpenAI Consumer Subscription OAuth Check
                  </p>
                </div>
              </div>
              <span className="px-2.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 text-[11px] font-mono font-semibold">
                Not Supported
              </span>
            </div>

            <div className="p-4 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50 text-xs space-y-2">
              <div className="flex items-center gap-2 font-semibold text-zinc-900 dark:text-zinc-100">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>Official Consumer Quota Delegation Unavailable</span>
              </div>
              <p className="text-zinc-600 dark:text-zinc-400 leading-relaxed">
                {statusSummary?.chatgpt.reason ||
                  'OpenAI does not provide an official third-party OAuth delegation flow allowing external web applications like CraftSite to consume a user’s ChatGPT Plus/Pro consumer subscription quota.'}
              </p>
              <p className="text-zinc-500 leading-relaxed">
                CraftSite never spoofs OAuth, collects ChatGPT passwords, or reads browser session cookies. To use GPT models inside CraftSite Studio, configure your official OpenAI Platform API key.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-[11px] text-zinc-500">
                Or connect ChatGPT TO CraftSite via Companion OAuth below
              </span>
              <Link
                to="/settings/api-keys"
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold"
              >
                <span>Use OpenAI Platform API</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </section>

          {/* 3B. CraftSite Companion AI Agent Integration (ChatGPT OAuth 2.0 + OpenAPI 3.1) */}
          <section className="p-6 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 flex items-center justify-center">
                  <Bot className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="font-display text-base font-bold">CraftSite Companion AI Agent</h2>
                  <p className="text-xs text-zinc-500">
                    OAuth 2.0 + PKCE · OpenAPI 3.1 · ChatGPT Actions &amp; Connectors
                  </p>
                </div>
              </div>
              <span className="px-2.5 py-0.5 rounded bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-[11px] font-mono font-semibold">
                OAuth Ready
              </span>
            </div>

            <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
              Authorize ChatGPT or external AI agents via OAuth 2.0 to create websites, inspect and edit files, run AI generation, manage version checkpoints, and publish CraftSite projects on your behalf with granular scope control and instant revocation.
            </p>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <a
                href="/api/companion/v1/openapi.json"
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-mono underline text-zinc-600 dark:text-zinc-400"
              >
                /api/companion/v1/openapi.json
              </a>
              <Link
                to="/settings/integrations/companion"
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold"
              >
                <span>Open Companion Dashboard</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </section>

          {/* 4. Team Collaboration (Strict Premium-Only) */}
          <section className="p-6 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 flex items-center justify-center">
                  <Users className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                </div>
                <div>
                  <h2 className="font-display text-base font-bold">
                    Team Collaboration &amp; Project Sharing
                  </h2>
                  <p className="text-xs text-zinc-500">
                    Owner, Editor &amp; Viewer roles · Strictly Premium-Only
                  </p>
                </div>
              </div>
              <span
                className={`px-2.5 py-0.5 rounded text-[11px] font-mono font-semibold ${
                  teamPolicy.allowed
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                    : 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                }`}
              >
                {teamPolicy.allowed ? 'Active (Premium)' : 'Premium Locked'}
              </span>
            </div>

            {!isPremium || !teamPolicy.allowed ? (
              <div className="p-4 rounded-lg border border-amber-300 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/20 text-xs space-y-2">
                <div className="flex items-center gap-2 font-semibold text-amber-900 dark:text-amber-200">
                  <Lock className="w-4 h-4 shrink-0" />
                  <span>Strictly Premium-Only Workspace Feature</span>
                </div>
                <p className="text-amber-800 dark:text-amber-300 leading-relaxed">
                  {teamPolicy.reason ||
                    'Team Collaboration, email invitations, shareable access links, and all project/file sharing require an active Premium subscription for both the owner and collaborator.'}
                </p>
                <Link
                  to="/pricing"
                  className="inline-flex items-center gap-1.5 mt-1 px-3 py-1.5 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold"
                >
                  <span>Upgrade to Premium</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            ) : (
              <div className="space-y-3 text-xs">
                <div className="p-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50 space-y-1.5">
                  <p className="font-semibold flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    <span>Team Collaboration Ready</span>
                  </p>
                  <p className="text-zinc-600 dark:text-zinc-400">
                    Up to {plans.premium?.limits?.maxTeamMembersPerProject ?? 15} members and{' '}
                    {plans.premium?.limits?.maxPendingInvitationsPerProject ?? 25} pending invitations per project. Enforced via Firebase Realtime Database Security Rules.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Link
                    to="/projects"
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold"
                  >
                    <span>Manage Project Teams</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </AppShell>
  );
}
