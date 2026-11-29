import React, { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { CheckCircle2, Copy, ExternalLink, Lock, Plus, Search, Trash2, Users, X } from 'lucide-react';
import { AppShell } from '../layouts/AppShell';
import { useAuth } from '../contexts/AuthContext';
import {
  createProject,
  deleteProject,
  duplicateProject,
  listUserProjects,
  renameProject,
} from '../services/firebase/rtdbService';
import {
  listIncomingInvitationsForUser,
  listSharedProjectsForUser,
  respondToProjectInvitation,
} from '../services/firebase/teamService';
import { canUseTeamCollaboration } from '../utils/teamAccess';
import { formatBytes } from '../utils/quotaEngine';
import type { ProjectInvitation, ProjectSummary, SharedProjectRef } from '../types/craftsite';

export function ProjectsPage() {
  const { firebaseUser, profile, subscription, plans, activePlan } = useAuth();
  const navigate = useNavigate();
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [sharedProjects, setSharedProjects] = useState<SharedProjectRef[]>([]);
  const [invitations, setInvitations] = useState<ProjectInvitation[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'published' | 'draft' | 'archived'>('all');
  const [sortBy, setSortBy] = useState<'updated' | 'name' | 'size'>('updated');
  const [busyInviteId, setBusyInviteId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const collabPolicy = canUseTeamCollaboration({ subscription, premiumPlan: plans.premium });

  const load = async () => {
    if (!firebaseUser) return;
    setLoading(true);
    try {
      const email = profile?.email || firebaseUser.email || '';
      const [own, shared, invites] = await Promise.all([
        listUserProjects(firebaseUser.uid),
        listSharedProjectsForUser(firebaseUser.uid).catch(() => []),
        email ? listIncomingInvitationsForUser({ email, uid: firebaseUser.uid }).catch(() => []) : Promise.resolve([]),
      ]);
      setProjects(own);
      setSharedProjects(shared);
      setInvitations(invites);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load projects.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [firebaseUser?.uid, profile?.email]);

  const filtered = useMemo(() => {
    return projects
      .filter((p) => {
        if (filter === 'archived') {
          if (p.status !== 'archived') return false;
        } else {
          if (p.status === 'archived' && filter !== 'all') return false;
          if (filter === 'published' && !p.publishedSlug) return false;
          if (filter === 'draft' && p.publishedSlug) return false;
        }
        if (search.trim()) {
          const q = search.toLowerCase();
          return (
            p.name.toLowerCase().includes(q) ||
            (p.description || '').toLowerCase().includes(q) ||
            (p.publishedSlug || '').toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'name') return a.name.localeCompare(b.name);
        if (sortBy === 'size') return (b.totalEncodedBytes || 0) - (a.totalEncodedBytes || 0);
        return (b.updatedAt || 0) - (a.updatedAt || 0);
      });
  }, [projects, filter, search, sortBy]);

  const handleDuplicate = async (proj: ProjectSummary) => {
    if (!firebaseUser) return;
    setError(null);
    try {
      await duplicateProject({
        uid: firebaseUser.uid,
        sourceProjectId: proj.id,
        limits: activePlan.limits,
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Duplicate failed.');
    }
  };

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
      title="Projects"
      breadcrumb={`CraftSite · ${projects.filter((p) => p.status !== 'archived').length}/${activePlan.limits.maxActiveProjects} slots`}
      actions={
        <Link
          to="/projects/new"
          className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>New Project</span>
        </Link>
      }
    >
      {error && (
        <div
          role="alert"
          className="mb-5 p-3 rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300"
        >
          {error}
        </div>
      )}

      {/* Controls */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search projects by name, slug, or description…"
            aria-label="Search projects"
            className="w-full h-10 pl-9 pr-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex p-1 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900">
            {(['all', 'published', 'draft', 'archived'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`px-3 py-1 rounded-md text-xs font-medium capitalize ${
                  filter === tab
                    ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          <select
            aria-label="Sort projects"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'updated' | 'name' | 'size')}
            className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs font-medium"
          >
            <option value="updated">Sort: Recently Updated</option>
            <option value="name">Sort: Name (A–Z)</option>
            <option value="size">Sort: Storage Size</option>
          </select>
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-44 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 animate-pulse"
            />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="p-12 rounded-xl border border-dashed border-zinc-300 dark:border-zinc-700 text-center">
          <p className="font-display font-semibold">No matching projects found</p>
          <p className="text-xs text-zinc-500 mt-1">
            Adjust your filter or create a new CraftSite website project.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((p) => (
            <article
              key={p.id}
              className="p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 flex flex-col justify-between gap-4"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => navigate(`/editor/${p.id}`)}
                    className="font-display font-semibold text-base text-left hover:underline truncate"
                  >
                    {p.name}
                  </button>
                  {p.publishedSlug && (
                    <a
                      href={`/${p.publishedSlug}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Open published site /${p.publishedSlug}`}
                      className="text-blue-600 dark:text-blue-400 hover:opacity-80 shrink-0"
                    >
                      <ExternalLink className="w-4 h-4" />
                    </a>
                  )}
                </div>
                <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-2 line-clamp-2">
                  {p.description || 'No description added.'}
                </p>
              </div>

              <div className="space-y-3">
                <p className="text-[11px] font-mono text-zinc-500 tabular-nums">
                  {p.fileCount || 0} files · {formatBytes(p.totalEncodedBytes || 0)} ·{' '}
                  {p.publishedSlug ? `/${p.publishedSlug}` : p.status === 'archived' ? 'Archived' : 'Draft'}
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-zinc-200 dark:border-zinc-800">
                  <Link
                    to={`/editor/${p.id}`}
                    className="flex-1 text-center py-1.5 px-3 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold"
                  >
                    Open Studio
                  </Link>
                  <Link
                    to={`/projects/${p.id}/settings`}
                    className="px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium hover:bg-zinc-100 dark:hover:bg-zinc-900"
                  >
                    Settings
                  </Link>
                  <button
                    type="button"
                    onClick={() => handleDuplicate(p)}
                    aria-label={`Duplicate ${p.name}`}
                    className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-900"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRename(p)}
                    className="px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium"
                  >
                    Rename
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(p)}
                    aria-label={`Delete ${p.name}`}
                    className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {invitations.length > 0 && (
        <section className="mt-8 space-y-3">
          <h2 className="font-display text-base font-semibold flex items-center gap-2">
            <Users className="w-4 h-4 text-blue-600" />
            <span>Pending Team Invitations ({invitations.length})</span>
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            {invitations.map((inv) => (
              <div
                key={inv.id}
                className="p-4 rounded-xl border border-blue-200 dark:border-blue-900 bg-blue-50/40 dark:bg-blue-950/20 flex items-center justify-between gap-3"
              >
                <div>
                  <p className="font-semibold text-sm">{inv.projectName}</p>
                  <p className="text-zinc-500 mt-0.5">
                    From {inv.ownerName} · Role <strong className="uppercase">{inv.role}</strong>
                  </p>
                </div>
                <div className="flex items-center gap-2">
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
        </section>
      )}

      {sharedProjects.length > 0 && (
        <section className="mt-8 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold flex items-center gap-2">
              <Users className="w-4 h-4 text-blue-600" />
              <span>Shared Team Projects ({sharedProjects.length})</span>
            </h2>
            {!collabPolicy.allowed && (
              <Link to="/pricing" className="text-xs font-semibold text-amber-600 hover:underline">
                Active Premium required to collaborate
              </Link>
            )}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
            {sharedProjects.map((s) => (
              <article
                key={s.id}
                className="p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display font-semibold text-base truncate">{s.projectName}</h3>
                    <span className="font-mono uppercase text-[10px] px-2 py-0.5 rounded border border-zinc-200 dark:border-zinc-800">
                      {s.role}
                    </span>
                  </div>
                  <p className="text-zinc-500 mt-1">Owner: {s.ownerName}</p>
                </div>
                {collabPolicy.allowed ? (
                  <Link
                    to={`/editor/${s.projectId}?owner=${encodeURIComponent(s.ownerUid)}`}
                    className="text-center py-2 px-3 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold"
                  >
                    Open Shared Studio
                  </Link>
                ) : (
                  <Link
                    to="/pricing"
                    className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border border-amber-300 dark:border-amber-900 text-amber-700 dark:text-amber-300 font-semibold"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    <span>Upgrade to Access</span>
                  </Link>
                )}
              </article>
            ))}
          </div>
        </section>
      )}

      {dialog && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="projects-page-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <form
            onSubmit={handleConfirmDialog}
            className="w-full max-w-md rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 space-y-4 shadow-xl text-xs"
          >
            <div className="flex items-center justify-between">
              <h2 id="projects-page-dialog-title" className="font-display text-base font-bold">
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
                <label htmlFor="projects-rename-input" className="block font-medium text-zinc-600 dark:text-zinc-400">
                  New project name
                </label>
                <input
                  id="projects-rename-input"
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
                Permanently delete <strong>{dialog.project.name}</strong> and all of its files?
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

export function NewProjectPage() {
  const { firebaseUser, activePlan } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const initialPrompt =
    (location.state as { initialPrompt?: string })?.initialPrompt || '';

  const [name, setName] = useState('');
  const [description, setDescription] = useState(initialPrompt);
  const [starterTemplate, setStarterTemplate] = useState<'landing' | 'portfolio' | 'blank'>(
    'landing'
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setError(null);
    if (!name.trim()) {
      setError('Project name is required.');
      return;
    }
    setSubmitting(true);
    try {
      const created = await createProject({
        uid: firebaseUser.uid,
        name,
        description,
        starterTemplate,
        limits: activePlan.limits,
      });
      navigate(`/editor/${created.id}`, {
        state: initialPrompt ? { initialPrompt } : undefined,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create project.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppShell title="Create Website Project" breadcrumb="Projects / New">
      <div className="max-w-2xl">
        {error && (
          <div
            role="alert"
            className="mb-5 p-3.5 rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300"
          >
            {error}
          </div>
        )}

        <form
          onSubmit={handleCreate}
          className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 space-y-5"
        >
          <div>
            <label htmlFor="project-name" className="block text-xs font-medium mb-1.5">
              Project name
            </label>
            <input
              id="project-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Studio Portfolio 2026"
              className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div>
            <label htmlFor="project-desc" className="block text-xs font-medium mb-1.5">
              Website goal / initial prompt context
            </label>
            <textarea
              id="project-desc"
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe the website purpose, pages, audience, and visual tone..."
              className="w-full p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div>
            <span className="block text-xs font-medium mb-2">Starter structure</span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {[
                {
                  id: 'landing' as const,
                  title: 'Multi-Page Starter',
                  desc: 'index.html, about.html, CSS & JS',
                },
                {
                  id: 'portfolio' as const,
                  title: 'Portfolio Starter',
                  desc: 'Structured multi-page baseline',
                },
                {
                  id: 'blank' as const,
                  title: 'Minimal Blank',
                  desc: 'Single index.html file only',
                },
              ].map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => setStarterTemplate(tpl.id)}
                  className={`p-3.5 rounded-lg border text-left transition-colors ${
                    starterTemplate === tpl.id
                      ? 'border-zinc-950 dark:border-white bg-zinc-50 dark:bg-zinc-900'
                      : 'border-zinc-200 dark:border-zinc-800'
                  }`}
                >
                  <p className="text-xs font-semibold">{tpl.title}</p>
                  <p className="text-[11px] text-zinc-500 mt-1">{tpl.desc}</p>
                </button>
              ))}
            </div>
          </div>

          <div className="pt-3 flex items-center justify-end gap-3 border-t border-zinc-200 dark:border-zinc-800">
            <Link
              to="/projects"
              className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-semibold"
            >
              Cancel
            </Link>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90 disabled:opacity-50"
            >
              {submitting ? 'Creating…' : 'Create & Open Studio'}
            </button>
          </div>
        </form>
      </div>
    </AppShell>
  );
}
