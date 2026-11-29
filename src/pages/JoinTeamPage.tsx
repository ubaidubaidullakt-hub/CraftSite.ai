import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { CheckCircle2, Lock, ShieldCheck, Users, XCircle } from 'lucide-react';
import { AppShell } from '../layouts/AppShell';
import { useAuth } from '../contexts/AuthContext';
import {
  getProjectAccessLink,
  getProjectInvitationById,
  respondToProjectInvitation,
  submitAccessRequest,
} from '../services/firebase/teamService';
import { canUseTeamCollaboration } from '../utils/teamAccess';
import type { ProjectAccessLink, ProjectInvitation } from '../types/craftsite';

export function JoinTeamPage() {
  const { inviteId, token } = useParams<{ inviteId?: string; token?: string }>();
  const navigate = useNavigate();
  const { firebaseUser, profile, subscription, plans } = useAuth();

  const [loading, setLoading] = useState(true);
  const [invite, setInvite] = useState<ProjectInvitation | null>(null);
  const [accessLink, setAccessLink] = useState<ProjectAccessLink | null>(null);
  const [requestNote, setRequestNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [doneMessage, setDoneMessage] = useState<string | null>(null);

  const collabPolicy = canUseTeamCollaboration({
    subscription,
    premiumPlan: plans.premium,
  });

  useEffect(() => {
    setLoading(true);
    setError(null);
    if (inviteId) {
      getProjectInvitationById(inviteId)
        .then((res) => {
          if (!res) setError('Invitation not found or expired.');
          else setInvite(res);
        })
        .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load invitation.'))
        .finally(() => setLoading(false));
    } else if (token) {
      getProjectAccessLink(token)
        .then((res) => {
          if (!res) setError('Access link not found.');
          else setAccessLink(res);
        })
        .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load access link.'))
        .finally(() => setLoading(false));
    } else {
      setError('Invalid team collaboration link.');
      setLoading(false);
    }
  }, [inviteId, token]);

  const handleRespondInvite = async (accept: boolean) => {
    if (!firebaseUser || !invite) return;
    setBusy(true);
    setError(null);
    try {
      await respondToProjectInvitation({
        invitationId: invite.id,
        accept,
        user: {
          uid: firebaseUser.uid,
          email: profile?.email || firebaseUser.email || '',
          name: profile?.name || firebaseUser.displayName || 'CraftSite User',
        },
      });
      if (accept) {
        setDoneMessage(`Joined "${invite.projectName}" as ${invite.role}.`);
        setTimeout(() => {
          navigate(`/editor/${invite.projectId}?owner=${encodeURIComponent(invite.ownerUid)}`);
        }, 800);
      } else {
        setDoneMessage('Invitation declined.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to process invitation.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitAccessRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !accessLink) return;
    setBusy(true);
    setError(null);
    try {
      await submitAccessRequest({
        token: accessLink.token,
        requester: {
          uid: firebaseUser.uid,
          email: profile?.email || firebaseUser.email || '',
          name: profile?.name || firebaseUser.displayName || 'CraftSite User',
        },
        message: requestNote,
      });
      setDoneMessage(
        `Access request sent to ${accessLink.ownerName}. You will receive a notification once approved.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit access request.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AppShell
      title={inviteId ? 'Team Invitation' : 'Request Project Access'}
      breadcrumb="CraftSite / Team Collaboration"
    >
      <div className="max-w-xl mx-auto">
        {loading ? (
          <div className="h-44 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 animate-pulse" />
        ) : (
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 space-y-5 text-xs">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 flex items-center justify-center">
                <Users className="w-5 h-5 text-blue-600 dark:text-blue-400" />
              </div>
              <div>
                <h2 className="font-display text-base font-bold">
                  {invite ? invite.projectName : accessLink?.projectName || 'Team Project'}
                </h2>
                <p className="text-zinc-500">
                  Owner: {invite ? `${invite.ownerName} (${invite.ownerEmail})` : accessLink?.ownerName}
                </p>
              </div>
            </div>

            {!collabPolicy.allowed && (
              <div className="p-4 rounded-lg border border-amber-300 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200 space-y-2">
                <p className="font-semibold flex items-center gap-1.5">
                  <Lock className="w-4 h-4 shrink-0" />
                  <span>Premium Subscription Required</span>
                </p>
                <p className="leading-relaxed">
                  {collabPolicy.reason} Even when invited by a team owner, Free accounts cannot accept shared project access or collaborate.
                </p>
                <Link
                  to="/pricing"
                  className="inline-block px-3 py-1.5 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold"
                >
                  View Premium Plans
                </Link>
              </div>
            )}

            {error && (
              <div role="alert" className="p-3 rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300">
                {error}
              </div>
            )}

            {doneMessage ? (
              <div className="p-4 rounded-lg border border-emerald-300 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 space-y-2">
                <p className="font-semibold flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{doneMessage}</span>
                </p>
                <Link to="/projects" className="inline-block underline font-semibold">
                  Go to Projects
                </Link>
              </div>
            ) : invite ? (
              <div className="space-y-4">
                <div className="p-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50 space-y-1">
                  <p>
                    Invited role: <strong className="uppercase">{invite.role}</strong>
                  </p>
                  <p className="text-zinc-500">
                    Invited email: <span className="font-mono">{invite.invitedEmail}</span>
                  </p>
                  <p className="text-zinc-500">
                    Status: <span className="font-mono">{invite.status}</span> · Expires{' '}
                    {new Date(invite.expiresAt).toLocaleString()}
                  </p>
                </div>

                {invite.status === 'accepted' &&
                collabPolicy.allowed &&
                (invite.invitedUid === firebaseUser?.uid ||
                  invite.invitedEmail.toLowerCase() ===
                    (profile?.email || firebaseUser?.email || '').trim().toLowerCase()) ? (
                  <Link
                    to={`/editor/${invite.projectId}?owner=${encodeURIComponent(invite.ownerUid)}`}
                    className="w-full inline-flex items-center justify-center gap-1.5 h-10 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    <span>Open Shared Studio</span>
                  </Link>
                ) : (
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      disabled={
                        busy ||
                        !collabPolicy.allowed ||
                        invite.status !== 'pending' ||
                        (invite.expiresAt > 0 && invite.expiresAt < Date.now())
                      }
                      onClick={() => handleRespondInvite(true)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 h-10 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold disabled:opacity-45"
                    >
                      <ShieldCheck className="w-4 h-4" />
                      <span>{busy ? 'Joining…' : 'Accept & Open Studio'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy || invite.status !== 'pending'}
                      onClick={() => handleRespondInvite(false)}
                      className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold disabled:opacity-45"
                    >
                      <XCircle className="w-4 h-4" />
                      <span>Decline</span>
                    </button>
                  </div>
                )}
              </div>
            ) : accessLink ? (
              <form onSubmit={handleSubmitAccessRequest} className="space-y-4">
                {(() => {
                  const linkExpired = Boolean(accessLink.expiresAt && accessLink.expiresAt < Date.now());
                  return (
                    <>
                      <div className="p-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50 space-y-1">
                        <p>
                          Default requested role:{' '}
                          <strong className="uppercase">{accessLink.defaultRole}</strong>
                        </p>
                        <p className="text-zinc-500">
                          Link status:{' '}
                          {!accessLink.enabled
                            ? 'Disabled by owner'
                            : linkExpired
                              ? 'Expired'
                              : 'Active'}
                        </p>
                      </div>

                      <div>
                        <label htmlFor="access-note" className="block font-medium mb-1.5">
                          Message to project owner (optional)
                        </label>
                        <textarea
                          id="access-note"
                          rows={3}
                          value={requestNote}
                          onChange={(e) => setRequestNote(e.target.value)}
                          placeholder="Explain how you will collaborate on this website..."
                          className="w-full p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                        />
                      </div>

                      <button
                        type="submit"
                        disabled={busy || !collabPolicy.allowed || !accessLink.enabled || linkExpired}
                        className="w-full h-10 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold disabled:opacity-45"
                      >
                        {busy
                          ? 'Sending Request…'
                          : linkExpired
                            ? 'Access Link Expired'
                            : 'Request Team Access'}
                      </button>
                    </>
                  );
                })()}
              </form>
            ) : null}
          </div>
        )}
      </div>
    </AppShell>
  );
}
