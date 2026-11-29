import { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  History,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import type {
  OperationHistoryEntry,
  PlanFeatures,
  ProjectFile,
  ProjectVersion,
} from '../../types/craftsite';
import {
  createProjectVersion,
  deleteProjectVersion,
  listOperationHistory,
  listProjectVersions,
  restoreProjectVersion,
} from '../../services/firebase/rtdbService';
import { formatBytes } from '../../utils/quotaEngine';

interface VersionHistoryModalProps {
  open: boolean;
  onClose: () => void;
  uid: string;
  projectId: string;
  files: ProjectFile[];
  isPremium: boolean;
  planFeatures?: PlanFeatures;
  onRestored: (nextFiles: ProjectFile[]) => void;
}

export function VersionHistoryModal({
  open,
  onClose,
  uid,
  projectId,
  files,
  isPremium,
  planFeatures,
  onRestored,
}: VersionHistoryModalProps) {
  const canViewCheckpoints = planFeatures ? Boolean(planFeatures.versionHistory) : isPremium;
  const canSaveCheckpoint = planFeatures
    ? Boolean(planFeatures.versionHistory && planFeatures.manualVersionSave)
    : isPremium;
  const canRestoreCheckpoint = planFeatures
    ? Boolean(planFeatures.versionHistory && planFeatures.projectRestore)
    : isPremium;

  const [tab, setTab] = useState<'checkpoints' | 'operations'>('checkpoints');
  const [versions, setVersions] = useState<ProjectVersion[]>([]);
  const [operations, setOperations] = useState<OperationHistoryEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [summary, setSummary] = useState('');
  const [versionName, setVersionName] = useState('');
  const [versionDesc, setVersionDesc] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [restoreConfirmTarget, setRestoreConfirmTarget] =
    useState<ProjectVersion | null>(null);
  const [restoring, setRestoring] = useState(false);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [opsList, verList] = await Promise.all([
        listOperationHistory(uid, projectId).catch(() => []),
        canViewCheckpoints ? listProjectVersions(uid, projectId) : Promise.resolve([]),
      ]);
      setOperations(opsList);
      setVersions(verList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load history.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      setRestoreConfirmTarget(null);
      void load();
    }
  }, [open, canViewCheckpoints, projectId]);

  if (!open) return null;

  const handleCreate = async () => {
    if (!canSaveCheckpoint) return;
    setError(null);
    try {
      const trimmedName = versionName.trim();
      const trimmedDesc = versionDesc.trim();
      await createProjectVersion({
        uid,
        projectId,
        name: trimmedName || undefined,
        description: trimmedDesc || undefined,
        summary: trimmedName || summary.trim() || `Checkpoint (${files.length} items)`,
        trigger: 'manual',
        files,
      });
      setSummary('');
      setVersionName('');
      setVersionDesc('');
      await load();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to create checkpoint.'
      );
    }
  };

  const computeRestoreImpact = (target: ProjectVersion) => {
    const snapFiles = Object.values(target.filesSnapshot || {}).filter(
      (f) => f.type === 'file'
    );
    const snapPaths = new Set(snapFiles.map((f) => f.path));
    const currentPaths = new Set(
      files.filter((f) => f.type === 'file').map((f) => f.path)
    );

    const willRestore = snapFiles.map((f) => f.path);
    const willRemove = [...currentPaths].filter((p) => !snapPaths.has(p));
    const willRecreate = [...snapPaths].filter((p) => !currentPaths.has(p));
    return { willRestore, willRemove, willRecreate };
  };

  const handleConfirmRestore = async () => {
    if (!restoreConfirmTarget || !canRestoreCheckpoint) return;
    setRestoring(true);
    setError(null);
    try {
      // Save automatic pre-restore backup first so nothing is lost permanently
      if (canViewCheckpoints && files.length > 0) {
        await createProjectVersion({
          uid,
          projectId,
          summary: `Auto-backup before restoring "${restoreConfirmTarget.summary}"`,
          trigger: 'restore',
          files,
        }).catch(() => {});
      }
      const next = await restoreProjectVersion({
        uid,
        projectId,
        version: restoreConfirmTarget,
      });
      onRestored(next);
      setRestoreConfirmTarget(null);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Restore failed.');
    } finally {
      setRestoring(false);
    }
  };

  const handleDelete = async (v: ProjectVersion) => {
    try {
      await deleteProjectVersion(uid, projectId, v.id);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="versions-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60"
    >
      <div className="max-w-2xl w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 space-y-4 max-h-[88vh] flex flex-col shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <History className="w-5 h-5" />
            <div>
              <h2 id="versions-modal-title" className="font-display text-lg font-bold">
                Version &amp; Operation History
              </h2>
              <p className="text-xs text-zinc-500">
                Inspect AI generation logs and restore verified file checkpoints
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close history modal"
            className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-950 dark:hover:text-zinc-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab Bar */}
        <div className="flex gap-1 border-b border-zinc-200 dark:border-zinc-800 pb-2">
          <button
            type="button"
            onClick={() => {
              setTab('checkpoints');
              setRestoreConfirmTarget(null);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold ${
              tab === 'checkpoints'
                ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950'
                : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-900'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>Checkpoints ({versions.length})</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('operations');
              setRestoreConfirmTarget(null);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold ${
              tab === 'operations'
                ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950'
                : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-900'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            <span>Operation Log ({operations.length})</span>
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        {tab === 'operations' ? (
          <div className="flex-1 overflow-y-auto divide-y divide-zinc-200 dark:divide-zinc-800 border border-zinc-200 dark:border-zinc-800 rounded-lg">
            {loading ? (
              <p className="p-4 text-xs text-zinc-500">Loading operation history…</p>
            ) : operations.length === 0 ? (
              <p className="p-6 text-xs text-zinc-500 text-center">
                No AI generation runs recorded for this project yet.
              </p>
            ) : (
              operations.map((op) => (
                <div key={op.id} className="p-3.5 space-y-1.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-semibold line-clamp-2">{op.userRequest}</p>
                    <span
                      className={`shrink-0 px-2 py-0.5 rounded font-mono text-[10px] font-semibold uppercase ${
                        op.status === 'completed'
                          ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                          : op.status === 'partial'
                            ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                            : 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300'
                      }`}
                    >
                      {op.status}
                    </span>
                  </div>
                  <p className="text-[11px] font-mono text-zinc-500 tabular-nums">
                    {op.provider} / {op.model} ({op.mode}) · Started{' '}
                    {new Date(op.startedAt).toLocaleString()} · Finished{' '}
                    {new Date(op.completedAt).toLocaleTimeString()}
                  </p>
                  {op.filesChanged && op.filesChanged.length > 0 && (
                    <p className="text-[11px] font-mono text-zinc-600 dark:text-zinc-400">
                      Files ({op.filesChanged.length}): {op.filesChanged.slice(0, 6).join(', ')}
                      {op.filesChanged.length > 6 ? ` +${op.filesChanged.length - 6} more` : ''}
                    </p>
                  )}
                  {op.error && (
                    <p className="text-[11px] text-red-600 dark:text-red-400">{op.error}</p>
                  )}
                </div>
              ))
            )}
          </div>
        ) : !canViewCheckpoints ? (
          <div className="p-6 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 space-y-3 text-center">
            <p className="font-display font-semibold text-sm">
              Checkpoints &amp; Rollback Disabled on Current Plan
            </p>
            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              Your Operation Log remains visible. Upgrade your plan or contact an administrator if Checkpoints &amp; Rollback should be enabled for your account.
            </p>
            <Link
              to="/pricing"
              className="inline-block px-4 py-2 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold"
            >
              View Plans &amp; Features
            </Link>
          </div>
        ) : restoreConfirmTarget ? (
          <div className="flex-1 overflow-y-auto p-4 rounded-xl border border-amber-300 dark:border-amber-900 bg-amber-50/50 dark:bg-amber-950/20 space-y-4 text-xs">
            {(() => {
              const impact = computeRestoreImpact(restoreConfirmTarget);
              return (
                <>
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <h3 className="font-display text-sm font-bold">
                        Confirm Checkpoint Restore
                      </h3>
                      <p className="text-zinc-600 dark:text-zinc-400 mt-1">
                        Restoring <strong>{restoreConfirmTarget.summary}</strong> (saved{' '}
                        {new Date(restoreConfirmTarget.createdAt).toLocaleString()}). CraftSite will save an automatic safety backup of your current files before rolling back.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
                      <p className="font-semibold mb-1.5 flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Files restored ({impact.willRestore.length})</span>
                      </p>
                      <ul className="font-mono text-[11px] text-zinc-600 dark:text-zinc-400 space-y-0.5 max-h-32 overflow-y-auto">
                        {impact.willRestore.map((p) => (
                          <li key={p}>{p}</li>
                        ))}
                      </ul>
                    </div>

                    <div className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
                      <p className="font-semibold mb-1.5 text-red-600 dark:text-red-400">
                        Files removed by rollback ({impact.willRemove.length})
                      </p>
                      {impact.willRemove.length === 0 ? (
                        <p className="text-[11px] text-zinc-500">No newer files removed.</p>
                      ) : (
                        <ul className="font-mono text-[11px] text-red-600 dark:text-red-400 space-y-0.5 max-h-32 overflow-y-auto">
                          {impact.willRemove.map((p) => (
                            <li key={p}>{p}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setRestoreConfirmTarget(null)}
                      className="h-9 px-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold"
                    >
                      Back
                    </button>
                    <button
                      type="button"
                      disabled={restoring}
                      onClick={handleConfirmRestore}
                      className="h-9 px-4 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold disabled:opacity-50"
                    >
                      {restoring ? 'Restoring…' : 'Confirm Restore'}
                    </button>
                  </div>
                </>
              );
            })()}
          </div>
        ) : (
          <>
            {canSaveCheckpoint ? (
              <div className="space-y-2 p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={versionName}
                    onChange={(e) => setVersionName(e.target.value)}
                    placeholder="Version name (e.g. v1.2 Hero Launch)"
                    aria-label="Version name"
                    className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs"
                  />
                  <input
                    type="text"
                    value={versionDesc}
                    onChange={(e) => setVersionDesc(e.target.value)}
                    placeholder="Description / notes (optional)"
                    aria-label="Version description"
                    className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs"
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-zinc-500">
                    Keeps your newest 3 auto checkpoints + all manual checkpoints.
                  </span>
                  <button
                    type="button"
                    onClick={handleCreate}
                    className="px-4 h-9 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold whitespace-nowrap"
                  >
                    Save Checkpoint
                  </button>
                </div>
              </div>
            ) : (
              <div className="p-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-xs text-zinc-600 dark:text-zinc-400">
                Manual checkpoint creation is disabled on your active plan policy. Automatic safety checkpoints remain visible below.
              </div>
            )}

            <div className="flex-1 overflow-y-auto divide-y divide-zinc-200 dark:divide-zinc-800 border border-zinc-200 dark:border-zinc-800 rounded-lg">
              {loading ? (
                <p className="p-4 text-xs text-zinc-500">Loading checkpoints…</p>
              ) : versions.length === 0 ? (
                <p className="p-6 text-xs text-zinc-500 text-center">
                  No checkpoints saved yet. Checkpoints are created manually or before destructive AI changes.
                </p>
              ) : (
                versions.map((v) => {
                  const triggerLabel =
                    v.trigger === 'ai_checkpoint'
                      ? 'Auto (3-rolling)'
                      : v.trigger === 'restore'
                        ? 'Pre-Restore'
                        : v.trigger === 'destructive_backup'
                          ? 'Backup'
                          : 'Manual';
                  return (
                  <div
                    key={v.id}
                    className="p-3.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2">
                        <p className="font-semibold truncate">{v.name || v.summary}</p>
                        <span className="px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-[10px] font-mono text-zinc-600 dark:text-zinc-300 shrink-0">
                          {triggerLabel}
                        </span>
                      </div>
                      {(v.description || (v.name && v.summary !== v.name)) && (
                        <p className="text-[11px] text-zinc-600 dark:text-zinc-400 truncate">
                          {v.description || v.summary}
                        </p>
                      )}
                      <p className="text-[11px] font-mono text-zinc-500 tabular-nums">
                        {new Date(v.createdAt).toLocaleString()} · {v.fileCount} files ·{' '}
                        {formatBytes(v.totalEncodedBytes)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {canRestoreCheckpoint ? (
                        <button
                          type="button"
                          onClick={() => setRestoreConfirmTarget(v)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-900 font-medium"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Review &amp; Restore</span>
                        </button>
                      ) : (
                        <span className="px-2 py-1 rounded border border-zinc-200 dark:border-zinc-800 text-[10px] text-zinc-500">
                          Restore disabled
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDelete(v)}
                        aria-label={`Delete checkpoint ${v.name || v.summary}`}
                        className="p-1.5 rounded-md text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  );
                })
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
