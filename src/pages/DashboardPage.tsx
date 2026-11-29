import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  ExternalLink,
  FolderKanban,
  Globe,
  HardDrive,
  Lock,
  Plus,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { AppShell } from '../layouts/AppShell';
import { useAuth } from '../contexts/AuthContext';
import {
  listUserProjects,
  renameProject,
  deleteProject,
} from '../services/firebase/rtdbService';
import {
  listIncomingInvitationsForUser,
  listSharedProjectsForUser,
  respondToProjectInvitation,
} from '../services/firebase/teamService';
import { canUseTeamCollaboration } from '../utils/teamAccess';
import { formatBytes } from '../utils/quotaEngine';
import type { ProjectInvitation, ProjectSummary, SharedProjectRef } from '../types/craftsite';

export function DashboardPage() {
  const { firebaseUser, profile, subscription, plans, activePlan, isPremium, notifications } = useAuth();
  const navigate = useNavigate();
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [sharedProjects, setSharedProjects] = useState<SharedProjectRef[]>([]);
  const [invitations, setInvitations] = useState<ProjectInvitation[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyInviteId, setBusyInviteId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const collabPolicy = canUseTeamCollaboration({ subscription, premiumPlan: plans.premium });

  const load = async () => {
    if (!firebaseUser) return;
    setLoading(true);
    try {
      const email = profile?.email || firebaseUser.email || '';
      const [list, shared, invites] = await Promise.all([
        listUserProjects(firebaseUser.uid),
        listSharedProjectsForUser(firebaseUser.uid).catch(() => []),
        email ? listIncomingInvitationsForUser({ email, uid: firebaseUser.uid }).catch(() => []) : Promise.resolve([]),
      ]);
      setProjects(list);
      setSharedProjects(shared);
      setInvitations(invites);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load projects.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [firebaseUser?.uid, profile?.email]);

  const activeProjects = projects.filter((p) => p.status === 'active');
  const publishedProjects = projects.filter((p) => Boolean(p.publishedSlug));
  const totalBytesUsed = projects.reduce(
    (acc, p) => acc + (p.totalEncodedBytes || 0),
    0
  );

  const [dialog, setDialog] = useState<
    | null
    | {
        kind: 'rename' | 'delete';
        project: ProjectSummary;
        inputValue?: string;
      }
  >(null);
  const [dialogBusy, setDialogBusy] = useState(false);

  const handleRename = (proj: ProjectSummary) => {
    setDialog({ kind: 'rename', project: proj, inputValue: proj.name });
  };

  const handleDelete = (proj: ProjectSummary) => {
    setDialog({ kind: 'delete', project: proj });
  };

  const handleConfirmDialog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !dialog) return;
    setDialogBusy(true);
    try {
      if (dialog.kind === 'rename') {
        const next = (dialog.inputValue || '').trim();
        if (!next || next === dialog.project.name) {
          setDialog(null);
          return;
        }
        await renameProject(firebaseUser.uid, dialog.project.id, next);
      } else {
        await deleteProject(firebaseUser.uid, dialog.project.id);
      }
      setDialog(null);
      await load();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : dialog.kind === 'rename'
            ? 'Rename failed.'
            : 'Delete failed.'
      );
      setDialog(null);
    } finally {
      setDialogBusy(false);
    }
  };

  return (
    <AppShell
      title="Dashboard"
      breadcrumb="CraftSite Studio"
      actions={
        <Link
          to="/projects/new"
          className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90 whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>New Project</span>
        </Link>
      }
    >
      {error && (
        <div
          role="alert"
          className="mb-6 p-3.5 rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300"
        >
          {error}
        </div>
      )}

      {/* KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
          <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
            <span>Active Projects</span>
            <FolderKanban className="w-4 h-4" />
          </div>
          <p className="font-display text-2xl font-bold mt-2 tabular-nums">
            {activeProjects.length} / {activePlan.limits.maxActiveProjects}
          </p>
          <p className="text-xs text-zinc-500 mt-1 tabular-nums">
            {projects.length} total projects
          </p>
        </div>

        <div className="p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
          <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
            <span>Published Sites</span>
            <Globe className="w-4 h-4" />
          </div>
          <p className="font-display text-2xl font-bold mt-2 tabular-nums">
            {publishedProjects.length}
          </p>
          <p className="text-xs text-zinc-500 mt-1">Publicly reachable slugs</p>
        </div>

        <div className="p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
          <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
            <span>Total RTDB Usage</span>
            <HardDrive className="w-4 h-4" />
          </div>
          <p className="font-display text-2xl font-bold mt-2 tabular-nums">
            {formatBytes(totalBytesUsed)}
          </p>
          <p className="text-xs text-zinc-500 mt-1 tabular-nums">
            {formatBytes(activePlan.limits.maxProjectStorageBytes)} limit per project
          </p>
        </div>

        <div className="p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
          <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
            <span>Current Plan</span>
            <Sparkles className="w-4 h-4" />
          </div>
          <p className="font-display text-2xl font-bold mt-2">
            {activePlan.name}
          </p>
          <Link
            to="/billing"
            className="inline-block text-xs text-blue-600 dark:text-blue-400 hover:underline mt-1"
          >
            {isPremium ? 'Manage subscription' : 'Upgrade to Premium'}
          </Link>
        </div>
      </div>

      {/* Main Grid: Recent Projects + Recent Activity */}
      <div className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-8 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold">Recent Projects</h2>
            <Link
              to="/projects"
              className="text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-50"
            >
              View all
            </Link>
          </div>

          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="h-24 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 animate-pulse"
                />
              ))}
            </div>
          ) : projects.length === 0 ? (
            <div className="p-10 rounded-xl border border-dashed border-zinc-300 dark:border-zinc-700 text-center space-y-3">
              <h3 className="font-display text-base font-semibold">
                No websites created yet
              </h3>
              <p className="text-sm text-zinc-600 dark:text-zinc-400 max-w-md mx-auto">
                Create your first project to launch the AI Website Builder, edit files in Monaco, or upload a ZIP archive.
              </p>
              <div className="pt-2 flex flex-wrap justify-center gap-3">
                <Link
                  to="/projects/new"
                  className="px-4 py-2 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold"
                >
                  Create First Project
                </Link>
                <Link
                  to="/settings/api-keys"
                  className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-semibold"
                >
                  Configure AI Keys
                </Link>
              </div>
            </div>
          ) : (
            <div className="divide-y divide-zinc-200 dark:divide-zinc-800 border border-zinc-200 dark:border-zinc-800 rounded-xl bg-white dark:bg-zinc-950">
              {projects.slice(0, 6).map((p) => (
                <div
                  key={p.id}
                  className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-zinc-50 dark:hover:bg-zinc-900/40 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => navigate(`/editor/${p.id}`)}
                        className="font-display font-semibold text-base text-left hover:underline truncate"
                      >
                        {p.name}
                      </button>
                    </div>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 truncate">
                      {p.description || 'No description'}
                    </p>
                    <p className="text-xs font-mono text-zinc-500 dark:text-zinc-400 mt-2 tabular-nums">
                      {p.fileCount || 0} files · {formatBytes(p.totalEncodedBytes || 0)} · Updated{' '}
                      {new Date(p.updatedAt).toLocaleDateString()}
                      {p.publishedSlug ? ` · /${p.publishedSlug}` : ' · Draft'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <Link
                      to={`/editor/${p.id}`}
                      className="px-3 py-1.5 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold whitespace-nowrap"
                    >
                      Open Studio
                    </Link>
                    {p.publishedSlug && (
                      <a
                        href={`/${p.publishedSlug}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium hover:bg-zinc-100 dark:hover:bg-zinc-900"
                      >
                        <span>Live</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => handleRename(p)}
                      className="px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium hover:bg-zinc-100 dark:hover:bg-zinc-900"
                    >
                      Rename
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(p)}
                      className="px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Pending Team Invitations */}
          {invitations.length > 0 && (
            <div className="pt-4 space-y-3">
              <h2 className="font-display text-base font-semibold flex items-center gap-2">
                <Users className="w-4 h-4 text-blue-600" />
                <span>Pending Team Invitations</span>
              </h2>
              <div className="space-y-2.5">
                {invitations.map((inv) => (
                  <div
                    key={inv.id}
                    className="p-4 rounded-xl border border-blue-200 dark:border-blue-900 bg-blue-50/40 dark:bg-blue-950/20 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-sm">{inv.projectName}</p>
                      <p className="text-zinc-500 mt-0.5">
                        Invited by {inv.ownerName} as <strong className="uppercase">{inv.role}</strong>
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {!collabPolicy.allowed && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-amber-700 dark:text-amber-300 font-medium">
                          <Lock className="w-3 h-3" /> Premium required
                        </span>
                      )}
                      <button
                        type="button"
                        disabled={!collabPolicy.allowed || !firebaseUser || busyInviteId === inv.id}
                        onClick={async () => {
                          if (!firebaseUser) return;
                          setBusyInviteId(inv.id);
                          setError(null);
                          try {
                            await respondToProjectInvitation({
                              invitationId: inv.id,
                              accept: true,
                              user: {
                                uid: firebaseUser.uid,
                                email: profile?.email || firebaseUser.email || '',
                                name: profile?.name || firebaseUser.displayName || 'CraftSite User',
                              },
                            });
                            await load();
                          } catch (err) {
                            setError(err instanceof Error ? err.message : 'Unable to accept invitation.');
                          } finally {
                            setBusyInviteId(null);
                          }
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold disabled:opacity-45"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{busyInviteId === inv.id ? 'Joining…' : 'Accept'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={!firebaseUser || busyInviteId === inv.id}
                        onClick={async () => {
                          if (!firebaseUser) return;
                          setBusyInviteId(inv.id);
                          setError(null);
                          try {
                            await respondToProjectInvitation({
                              invitationId: inv.id,
                              accept: false,
                              user: {
                                uid: firebaseUser.uid,
                                email: profile?.email || firebaseUser.email || '',
                                name: profile?.name || firebaseUser.displayName || 'CraftSite User',
                              },
                            });
                            await load();
                          } catch (err) {
                            setError(err instanceof Error ? err.message : 'Unable to decline invitation.');
                          } finally {
                            setBusyInviteId(null);
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold disabled:opacity-45"
                      >
                        Decline
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Shared Team Projects */}
          {sharedProjects.length > 0 && (
            <div className="pt-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-base font-semibold flex items-center gap-2">
                  <Users className="w-4 h-4 text-blue-600" />
                  <span>Shared With Me ({sharedProjects.length})</span>
                </h2>
                {!collabPolicy.allowed && (
                  <Link to="/pricing" className="text-xs font-semibold text-amber-600 hover:underline">
                    Upgrade to Premium to collaborate
                  </Link>
                )}
              </div>
              <div className="divide-y divide-zinc-200 dark:divide-zinc-800 border border-zinc-200 dark:border-zinc-800 rounded-xl bg-white dark:bg-zinc-950">
                {sharedProjects.map((s) => (
                  <div key={s.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div>
                      <p className="font-display font-semibold text-sm">{s.projectName}</p>
                      <p className="text-zinc-500 mt-0.5">
                        Owner: {s.ownerName} · Role:{' '}
                        <span className="font-mono uppercase">{s.role}</span>
                      </p>
                    </div>
                    {collabPolicy.allowed ? (
                      <Link
                        to={`/editor/${s.projectId}?owner=${encodeURIComponent(s.ownerUid)}`}
                        className="px-3 py-1.5 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold"
                      >
                        Open Shared Studio
                      </Link>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-amber-300 dark:border-amber-900 text-amber-700 dark:text-amber-300">
                        <Lock className="w-3 h-3" /> Premium Locked
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        <aside className="lg:col-span-4 space-y-4">
          <h2 className="font-display text-lg font-semibold">Recent Activity</h2>
          <div className="border border-zinc-200 dark:border-zinc-800 rounded-xl bg-white dark:bg-zinc-950 p-4 space-y-3">
            {notifications.length === 0 ? (
              <p className="text-xs text-zinc-500 py-4 text-center">
                Activity from generations, publishing, and subscriptions will appear here.
              </p>
            ) : (
              notifications.slice(0, 8).map((n) => (
                <div
                  key={n.id}
                  className="pb-3 border-b last:border-b-0 last:pb-0 border-zinc-100 dark:border-zinc-900 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{n.title}</span>
                    <span className="text-[11px] text-zinc-500 tabular-nums">
                      {new Date(n.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                  <p className="text-zinc-600 dark:text-zinc-400 mt-1">{n.message}</p>
                  {n.projectId && (
                    <Link
                      to={`/editor/${n.projectId}`}
                      className="inline-block mt-1.5 text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      Open Project →
                    </Link>
                  )}
                </div>
              ))
            )}
          </div>
        </aside>
      </div>

      {dialog && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="dashboard-project-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <form
            onSubmit={handleConfirmDialog}
            className="w-full max-w-md rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 space-y-4 shadow-xl text-xs"
          >
            <div className="flex items-center justify-between">
              <h2 id="dashboard-project-dialog-title" className="font-display text-base font-bold">
                {dialog.kind === 'rename' ? 'Rename Project' : 'Delete Project'}
              </h2>
              <button
                type="button"
                onClick={() => setDialog(null)}
                aria-label="Close dialog"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {dialog.kind === 'rename' ? (
              <div className="space-y-2">
                <label htmlFor="dashboard-rename-input" className="block font-medium text-zinc-600 dark:text-zinc-400">
                  Project name
                </label>
                <input
                  id="dashboard-rename-input"
                  type="text"
                  autoFocus
                  required
                  value={dialog.inputValue || ''}
                  onChange={(e) =>
                    setDialog((prev) =>
                      prev ? { ...prev, inputValue: e.target.value } : prev
                    )
                  }
                  className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            ) : (
              <p className="text-zinc-600 dark:text-zinc-400">
                Permanently delete <strong>{dialog.project.name}</strong> and all of its files? This action cannot be undone.
              </p>
            )}
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDialog(null)}
                className="h-9 px-4 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={dialogBusy}
                className={`h-9 px-4 rounded-lg font-semibold ${
                  dialog.kind === 'delete'
                    ? 'bg-red-600 text-white'
                    : 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950'
                }`}
              >
                {dialogBusy
                  ? 'Working…'
                  : dialog.kind === 'delete'
                    ? 'Delete Project'
                    : 'Save Name'}
              </button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
