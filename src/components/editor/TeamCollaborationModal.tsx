import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  Copy,
  History,
  Link2,
  Lock,
  MailPlus,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserX,
  Users,
  X,
} from 'lucide-react';
import type {
  CollaboratorRole,
  ProjectAccessLink,
  ProjectAccessRequest,
  ProjectActivityEntry,
  ProjectCollaborator,
  ProjectInvitation,
  ProjectRole,
  ProjectSummary,
  SubscriptionPlan,
  UserSubscription,
} from '../../types/craftsite';
import {
  createProjectAccessLink,
  listProjectAccessLinks,
  listProjectAccessRequests,
  listProjectActivity,
  listProjectCollaborators,
  listProjectInvitationsByOwner,
  removeCollaborator,
  reviewAccessRequest,
  revokeProjectInvitation,
  sendProjectInvitation,
  toggleProjectAccessLink,
  updateCollaboratorRole,
} from '../../services/firebase/teamService';
import { canUseTeamCollaboration } from '../../utils/teamAccess';
import { copyTextReliable } from '../../utils/publishShare';

interface TeamCollaborationModalProps {
  open: boolean;
  onClose: () => void;
  effectiveOwnerUid: string;
  currentUser: {
    uid: string;
    email: string;
    name: string;
  };
  project: ProjectSummary;
  projectRole: ProjectRole;
  subscription: UserSubscription | null;
  premiumPlan: SubscriptionPlan;
  onLeftProject?: () => void;
}

export function TeamCollaborationModal({
  open,
  onClose,
  effectiveOwnerUid,
  currentUser,
  project,
  projectRole,
  subscription,
  premiumPlan,
  onLeftProject,
}: TeamCollaborationModalProps) {
  const collabPolicy = canUseTeamCollaboration({
    subscription,
    premiumPlan,
  });
  const isOwner = projectRole === 'owner';

  const [collaborators, setCollaborators] = useState<ProjectCollaborator[]>([]);
  const [invitations, setInvitations] = useState<ProjectInvitation[]>([]);
  const [accessLinks, setAccessLinks] = useState<ProjectAccessLink[]>([]);
  const [accessRequests, setAccessRequests] = useState<ProjectAccessRequest[]>([]);
  const [activity, setActivity] = useState<ProjectActivityEntry[]>([]);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<CollaboratorRole>('editor');
  const [linkRole, setLinkRole] = useState<CollaboratorRole>('viewer');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadTeamState = async () => {
    setLoading(true);
    setError(null);
    try {
      const [collabs, acts] = await Promise.all([
        listProjectCollaborators(effectiveOwnerUid, project.id),
        listProjectActivity(effectiveOwnerUid, project.id),
      ]);
      setCollaborators(collabs);
      setActivity(acts);

      if (isOwner) {
        const [invs, links, reqs] = await Promise.all([
          listProjectInvitationsByOwner({
            ownerUid: effectiveOwnerUid,
            projectId: project.id,
          }),
          listProjectAccessLinks({
            ownerUid: effectiveOwnerUid,
            projectId: project.id,
          }),
          listProjectAccessRequests({
            ownerUid: effectiveOwnerUid,
            projectId: project.id,
          }),
        ]);
        setInvitations(invs);
        setAccessLinks(links);
        setAccessRequests(reqs);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load team collaboration details.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open || !collabPolicy.allowed) return;
    setNotice(null);
    setError(null);
    void loadTeamState();
  }, [open, project.id, effectiveOwnerUid, collabPolicy.allowed]);

  if (!open) return null;

  const handleSendInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner || !inviteEmail.trim()) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const created = await sendProjectInvitation({
        ownerUid: effectiveOwnerUid,
        ownerEmail: currentUser.email,
        ownerName: currentUser.name,
        project,
        invitedEmail: inviteEmail.trim(),
        role: inviteRole,
      });
      setInviteEmail('');
      setNotice(
        `Invitation sent to ${created.invitedEmail}. Direct invite URL copied if clipboard is available.`
      );
      await copyTextReliable(`${window.location.origin}/team/invite/${created.id}`);
      await loadTeamState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send invitation.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateLink = async () => {
    if (!isOwner) return;
    setBusy(true);
    setError(null);
    try {
      const link = await createProjectAccessLink({
        ownerUid: effectiveOwnerUid,
        ownerName: currentUser.name,
        project,
        defaultRole: linkRole,
        expiresInDays: 14,
      });
      const url = `${window.location.origin}/team/join/${link.token}`;
      await copyTextReliable(url);
      setNotice(`Shareable access link created: ${url}`);
      await loadTeamState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create access link.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Team Collaboration"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65"
    >
      <div className="max-w-3xl w-full max-h-[90vh] overflow-y-auto rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 space-y-5 shadow-2xl text-xs">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Users className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0" />
            <div>
              <h2 className="font-display text-lg font-bold">
                Team Collaboration — {project.name}
              </h2>
              <p className="text-zinc-500 mt-0.5">
                Strictly Premium-only multi-user collaboration with Owner, Editor, and Viewer roles.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Team Collaboration modal"
            className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-950 dark:hover:text-zinc-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!collabPolicy.allowed ? (
          <div className="p-5 rounded-xl border border-amber-300 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200 space-y-3">
            <p className="font-semibold text-sm flex items-center gap-2">
              <Lock className="w-4 h-4 shrink-0" />
              <span>Team Collaboration Requires Active Premium</span>
            </p>
            <p className="leading-relaxed">
              {collabPolicy.reason} Both project owners and invited collaborators must hold active Premium subscriptions.
            </p>
            <Link
              to="/pricing"
              onClick={onClose}
              className="inline-block px-4 py-2 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold"
            >
              View Premium Plans
            </Link>
          </div>
        ) : (
          <div className="space-y-5">
            {error && (
              <div role="alert" className="p-3 rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300">
                {error}
              </div>
            )}

            {notice && (
              <div role="status" className="p-3 rounded-lg border border-emerald-300 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span className="break-all">{notice}</span>
              </div>
            )}

            <div className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/40 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-semibold">
                  Your Role: <span className="uppercase font-mono">{projectRole}</span>
                </p>
                <p className="text-[11px] text-zinc-500 mt-0.5">
                  {isOwner
                    ? 'Full project, team management, publishing, and settings control.'
                    : projectRole === 'editor'
                      ? 'Can edit files, folders, and use AI Studio with your own API keys. Owner keys stay private.'
                      : 'Read-only access to project files, code editor, and live preview.'}
                </p>
              </div>
              {isOwner ? (
                <Link
                  to={`/projects/${project.id}/settings`}
                  onClick={onClose}
                  className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900"
                >
                  Publishing Permission Settings
                </Link>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await removeCollaborator({
                        ownerUid: effectiveOwnerUid,
                        projectId: project.id,
                        memberUid: currentUser.uid,
                        memberEmail: currentUser.email,
                        actorUid: currentUser.uid,
                        actorName: currentUser.name,
                        actorEmail: currentUser.email,
                      });
                      onClose();
                      onLeftProject?.();
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Unable to leave project.');
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="px-3 py-1.5 rounded-lg border border-red-300 dark:border-red-900 text-red-600 dark:text-red-400 font-semibold"
                >
                  Leave Team Project
                </button>
              )}
            </div>

            {isOwner && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <form
                  onSubmit={handleSendInvite}
                  className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-3"
                >
                  <p className="font-semibold flex items-center gap-1.5">
                    <MailPlus className="w-4 h-4" />
                    <span>Invite Collaborator by Email</span>
                  </p>
                  <input
                    type="email"
                    required
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder="teammate@example.com"
                    className="w-full h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                  />
                  <div className="flex items-center gap-2">
                    <select
                      value={inviteRole}
                      onChange={(e) => setInviteRole(e.target.value as CollaboratorRole)}
                      className="h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                    >
                      <option value="editor">Editor (edit &amp; AI)</option>
                      <option value="viewer">Viewer (read-only)</option>
                    </select>
                    <button
                      type="submit"
                      disabled={busy || !inviteEmail.trim()}
                      className="flex-1 h-9 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold disabled:opacity-45"
                    >
                      Send Invitation
                    </button>
                  </div>
                </form>

                <div className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-3">
                  <p className="font-semibold flex items-center gap-1.5">
                    <Link2 className="w-4 h-4" />
                    <span>Shareable Access Request Link</span>
                  </p>
                  <div className="flex items-center gap-2">
                    <select
                      value={linkRole}
                      onChange={(e) => setLinkRole(e.target.value as CollaboratorRole)}
                      className="h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                    >
                      <option value="viewer">Default: Viewer</option>
                      <option value="editor">Default: Editor</option>
                    </select>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleCreateLink()}
                      className="flex-1 h-9 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900"
                    >
                      Generate Link
                    </button>
                  </div>
                  {accessLinks.length > 0 && (
                    <div className="space-y-1.5 max-h-24 overflow-y-auto pt-1">
                      {accessLinks.slice(0, 3).map((l) => {
                        const url = `${window.location.origin}/team/join/${l.token}`;
                        return (
                          <div key={l.token} className="flex items-center justify-between gap-2 text-[11px] bg-zinc-50 dark:bg-zinc-900 px-2.5 py-1.5 rounded-lg">
                            <span className="font-mono truncate">
                              /{l.token.slice(0, 8)}… ({l.defaultRole})
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={async () => {
                                  await copyTextReliable(url);
                                  setNotice('Copied shareable join link.');
                                }}
                                className="px-2 py-0.5 rounded border border-zinc-200 dark:border-zinc-700"
                              >
                                <Copy className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={async () => {
                                  setBusy(true);
                                  setError(null);
                                  try {
                                    await toggleProjectAccessLink({
                                      token: l.token,
                                      enabled: !l.enabled,
                                      ownerUid: effectiveOwnerUid,
                                      projectId: project.id,
                                    });
                                    await loadTeamState();
                                  } catch (err) {
                                    setError(
                                      err instanceof Error
                                        ? err.message
                                        : 'Unable to update share link status.'
                                    );
                                  } finally {
                                    setBusy(false);
                                  }
                                }}
                                className="px-2 py-0.5 rounded border border-zinc-200 dark:border-zinc-700 font-semibold disabled:opacity-45"
                              >
                                {l.enabled ? 'Disable' : 'Enable'}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {loading ? (
              <p className="text-zinc-500">Loading team roster and activity…</p>
            ) : (
              <>
                {/* Active Collaborators */}
                <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
                  <div className="px-4 py-2.5 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 font-semibold">
                    Active Collaborators ({collaborators.length})
                  </div>
                  {collaborators.length === 0 ? (
                    <p className="p-4 text-zinc-500">No external collaborators yet.</p>
                  ) : (
                    <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
                      {collaborators.map((c) => (
                        <div key={c.uid} className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="font-semibold">{c.name}</p>
                            <p className="text-[11px] font-mono text-zinc-500">{c.email}</p>
                          </div>
                          {isOwner ? (
                            <div className="flex items-center gap-2">
                              <select
                                value={c.role}
                                disabled={busy}
                                onChange={async (e) => {
                                  setBusy(true);
                                  setError(null);
                                  try {
                                    await updateCollaboratorRole({
                                      ownerUid: effectiveOwnerUid,
                                      projectId: project.id,
                                      memberUid: c.uid,
                                      role: e.target.value as CollaboratorRole,
                                      actorName: currentUser.name,
                                      actorEmail: currentUser.email,
                                    });
                                    await loadTeamState();
                                  } catch (err) {
                                    setError(
                                      err instanceof Error
                                        ? err.message
                                        : 'Unable to update collaborator role.'
                                    );
                                  } finally {
                                    setBusy(false);
                                  }
                                }}
                                className="h-8 px-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 disabled:opacity-45"
                              >
                                <option value="editor">Editor</option>
                                <option value="viewer">Viewer</option>
                              </select>
                              <button
                                type="button"
                                disabled={busy}
                                aria-label={`Remove ${c.email}`}
                                onClick={async () => {
                                  setBusy(true);
                                  setError(null);
                                  try {
                                    await removeCollaborator({
                                      ownerUid: effectiveOwnerUid,
                                      projectId: project.id,
                                      memberUid: c.uid,
                                      memberEmail: c.email,
                                      actorUid: currentUser.uid,
                                      actorName: currentUser.name,
                                      actorEmail: currentUser.email,
                                    });
                                    await loadTeamState();
                                  } catch (err) {
                                    setError(
                                      err instanceof Error
                                        ? err.message
                                        : 'Unable to remove collaborator.'
                                    );
                                  } finally {
                                    setBusy(false);
                                  }
                                }}
                                className="p-1.5 rounded-lg border border-red-300 dark:border-red-900 text-red-600 disabled:opacity-45"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <span className="font-mono uppercase text-[11px] px-2 py-0.5 rounded border border-zinc-200 dark:border-zinc-800">
                              {c.role}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Owner Pending Access Requests & Invitations */}
                {isOwner && accessRequests.filter((r) => r.status === 'pending').length > 0 && (
                  <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
                    <div className="px-4 py-2.5 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 font-semibold">
                      Pending Access Requests
                    </div>
                    <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
                      {accessRequests
                        .filter((r) => r.status === 'pending')
                        .map((req) => (
                          <div key={req.id} className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <p className="font-semibold">
                                {req.requesterName} <span className="font-mono text-zinc-500">({req.requesterEmail})</span>
                              </p>
                              {req.message && <p className="text-[11px] text-zinc-500 mt-0.5">{req.message}</p>}
                            </div>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={async () => {
                                  setBusy(true);
                                  setError(null);
                                  try {
                                    await reviewAccessRequest({
                                      request: req,
                                      approve: true,
                                      assignedRole: 'editor',
                                      project,
                                      owner: currentUser,
                                    });
                                    await loadTeamState();
                                  } catch (err) {
                                    setError(
                                      err instanceof Error
                                        ? err.message
                                        : 'Unable to approve editor access.'
                                    );
                                  } finally {
                                    setBusy(false);
                                  }
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold disabled:opacity-45"
                              >
                                <UserCheck className="w-3 h-3" />
                                <span>Approve Editor</span>
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={async () => {
                                  setBusy(true);
                                  setError(null);
                                  try {
                                    await reviewAccessRequest({
                                      request: req,
                                      approve: true,
                                      assignedRole: 'viewer',
                                      project,
                                      owner: currentUser,
                                    });
                                    await loadTeamState();
                                  } catch (err) {
                                    setError(
                                      err instanceof Error
                                        ? err.message
                                        : 'Unable to approve viewer access.'
                                    );
                                  } finally {
                                    setBusy(false);
                                  }
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold disabled:opacity-45"
                              >
                                <ShieldCheck className="w-3 h-3" />
                                <span>Viewer</span>
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={async () => {
                                  setBusy(true);
                                  setError(null);
                                  try {
                                    await reviewAccessRequest({
                                      request: req,
                                      approve: false,
                                      project,
                                      owner: currentUser,
                                    });
                                    await loadTeamState();
                                  } catch (err) {
                                    setError(
                                      err instanceof Error
                                        ? err.message
                                        : 'Unable to decline access request.'
                                    );
                                  } finally {
                                    setBusy(false);
                                  }
                                }}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-red-300 dark:border-red-900 text-red-600 disabled:opacity-45"
                              >
                                <UserX className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        ))}
                    </div>
                  </div>
                )}

                {isOwner && invitations.filter((i) => i.status === 'pending').length > 0 && (
                  <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
                    <div className="px-4 py-2.5 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 font-semibold">
                      Pending Email Invitations
                    </div>
                    <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
                      {invitations
                        .filter((i) => i.status === 'pending')
                        .map((inv) => (
                          <div key={inv.id} className="px-4 py-2.5 flex items-center justify-between gap-2">
                            <div>
                              <p className="font-mono">{inv.invitedEmail}</p>
                              <p className="text-[11px] text-zinc-500">
                                Role: {inv.role} · Expires {new Date(inv.expiresAt).toLocaleDateString()}
                              </p>
                            </div>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={async () => {
                                setBusy(true);
                                setError(null);
                                try {
                                  await revokeProjectInvitation({
                                    invitationId: inv.id,
                                    ownerUid: effectiveOwnerUid,
                                    actorName: currentUser.name,
                                    actorEmail: currentUser.email,
                                  });
                                  await loadTeamState();
                                } catch (err) {
                                  setError(
                                    err instanceof Error
                                      ? err.message
                                      : 'Unable to revoke invitation.'
                                  );
                                } finally {
                                  setBusy(false);
                                }
                              }}
                              className="px-2.5 py-1 rounded-lg border border-red-300 dark:border-red-900 text-red-600 font-semibold disabled:opacity-45"
                            >
                              Revoke
                            </button>
                          </div>
                        ))}
                    </div>
                  </div>
                )}

                {/* Team Activity Log */}
                <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
                  <div className="px-4 py-2.5 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 font-semibold flex items-center gap-1.5">
                    <History className="w-3.5 h-3.5" />
                    <span>Project Activity Feed</span>
                  </div>
                  <div className="max-h-40 overflow-y-auto divide-y divide-zinc-200 dark:divide-zinc-800">
                    {activity.length === 0 ? (
                      <p className="p-3 text-zinc-500">No recorded team activity yet.</p>
                    ) : (
                      activity.map((a) => (
                        <div key={a.id} className="px-4 py-2 flex items-start justify-between gap-3">
                          <div>
                            <p className="font-medium">
                              {a.actorName} — <span className="text-zinc-600 dark:text-zinc-400">{a.action}</span>
                            </p>
                            <p className="text-[11px] text-zinc-500">{a.detail}</p>
                          </div>
                          <span className="text-[10px] font-mono text-zinc-400 whitespace-nowrap">
                            {new Date(a.createdAt).toLocaleTimeString()}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
