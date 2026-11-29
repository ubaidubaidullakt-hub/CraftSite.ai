import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  CloudUpload,
  Download,
  FolderPlus,
  HardDrive,
  Lock,
  LogOut,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import type {
  FileOperation,
  GoogleDriveFileItem,
  GoogleDriveQuotaInfo,
  GoogleDriveUserInfo,
  PlanLimits,
  ProjectFile,
  ProjectSummary,
  SubscriptionPlan,
} from '../../types/craftsite';
import {
  connectGoogleDrive,
  createDriveFolder,
  disconnectGoogleDrive,
  exportProjectBackupToDrive,
  getCachedDriveUser,
  getDriveAboutInfo,
  isGoogleDriveConnectedInMemory,
  listDriveFolderContents,
  restoreOrImportDriveFile,
  syncSelectedFilesToDrive,
} from '../../services/integrations/googleDriveService';
import { applyFileOperations } from '../../services/firebase/rtdbService';
import { canUseIntegrationFeature } from '../../utils/teamAccess';
import { formatBytes } from '../../utils/quotaEngine';

interface DriveSyncModalProps {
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

export function DriveSyncModal({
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
}: DriveSyncModalProps) {
  const policy = canUseIntegrationFeature({
    feature: 'googleDriveIntegration',
    activePlan,
  });

  const [connected, setConnected] = useState(isGoogleDriveConnectedInMemory());
  const [driveUser, setDriveUser] = useState<GoogleDriveUserInfo | null>(getCachedDriveUser());
  const [driveQuota, setDriveQuota] = useState<GoogleDriveQuotaInfo | null>(null);
  const [folderStack, setFolderStack] = useState<Array<{ id: string; name: string }>>([
    { id: 'root', name: 'My Drive' },
  ]);
  const [items, setItems] = useState<GoogleDriveFileItem[]>([]);
  const [selectedImportIds, setSelectedImportIds] = useState<Set<string>>(new Set());
  const [newFolderName, setNewFolderName] = useState('');
  const [loading, setLoading] = useState(false);
  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [progressPct, setProgressPct] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<
    | null
    | { kind: 'backup' }
    | { kind: 'sync_files' }
    | { kind: 'restore_or_import'; item: GoogleDriveFileItem }
  >(null);

  const currentFolder = folderStack[folderStack.length - 1] || { id: 'root', name: 'My Drive' };
  const realFiles = files.filter((f) => f.type === 'file');

  const refreshFolder = async (folderId = currentFolder.id) => {
    if (!isGoogleDriveConnectedInMemory()) {
      setConnected(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [about, list] = await Promise.all([
        getDriveAboutInfo(),
        listDriveFolderContents({ folderId }),
      ]);
      setConnected(true);
      setDriveUser(about.user);
      setDriveQuota(about.quota);
      setItems(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Google Drive folder.');
      if (!isGoogleDriveConnectedInMemory()) setConnected(false);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setConfirmAction(null);
    setError(null);
    setStatusMessage(null);
    const active = isGoogleDriveConnectedInMemory();
    setConnected(active);
    setDriveUser(getCachedDriveUser());
    if (active) {
      void refreshFolder('root');
    }
  }, [open]);

  if (!open) return null;

  const handleConnect = async () => {
    setLoading(true);
    setError(null);
    try {
      const about = await connectGoogleDrive();
      setConnected(true);
      setDriveUser(about.user);
      setDriveQuota(about.quota);
      setFolderStack([{ id: 'root', name: 'My Drive' }]);
      const list = await listDriveFolderContents({ folderId: 'root' });
      setItems(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Drive sign-in failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleDisconnect = async () => {
    await disconnectGoogleDrive();
    setConnected(false);
    setDriveUser(null);
    setDriveQuota(null);
    setItems([]);
    setConfirmAction(null);
    setStatusMessage('Disconnected Google Drive session.');
  };

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    setBusyMessage('Creating folder in Google Drive…');
    setError(null);
    try {
      await createDriveFolder({ name: newFolderName.trim(), parentId: currentFolder.id });
      setNewFolderName('');
      await refreshFolder(currentFolder.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create Drive folder.');
    } finally {
      setBusyMessage(null);
    }
  };

  const executeConfirmedAction = async () => {
    if (!confirmAction) return;
    const action = confirmAction;
    setConfirmAction(null);
    setError(null);
    setStatusMessage(null);

    try {
      if (action.kind === 'backup') {
        setProgressPct(10);
        setBusyMessage('Exporting .craftsite.json backup to Google Drive…');
        const uploaded = await exportProjectBackupToDrive({
          projectId: project.id,
          projectName: project.name,
          description: project.description,
          files,
          parentFolderId: currentFolder.id === 'root' ? undefined : currentFolder.id,
          onProgress: (pct, msg) => {
            setProgressPct(pct);
            setBusyMessage(msg);
          },
        });
        setStatusMessage(`Backup saved to Google Drive as "${uploaded.name}".`);
        onLogActivity('Exported backup to Google Drive', uploaded.name);
        await refreshFolder(currentFolder.id);
      } else if (action.kind === 'sync_files') {
        const subset =
          selectedImportIds.size > 0
            ? realFiles.filter((f) => selectedImportIds.has(f.path))
            : realFiles;
        setBusyMessage(`Uploading ${subset.length} file(s) to ${currentFolder.name}…`);
        setProgressPct(5);
        const res = await syncSelectedFilesToDrive({
          files: subset,
          parentFolderId: currentFolder.id,
          onProgress: (done, total, currentPath) => {
            setProgressPct(total > 0 ? Math.round((done / total) * 100) : 100);
            setBusyMessage(`Uploading (${done}/${total}): ${currentPath}`);
          },
        });
        setStatusMessage(`Uploaded ${res.uploaded.length} file(s) to "${currentFolder.name}".`);
        onLogActivity('Synced files to Google Drive', `${res.uploaded.length} file(s) -> ${currentFolder.name}`);
        await refreshFolder(currentFolder.id);
      } else if (action.kind === 'restore_or_import') {
        if (!canModifyFiles) {
          throw new Error('Viewers cannot modify project files.');
        }
        setBusyMessage(`Downloading "${action.item.name}" from Google Drive…`);
        setProgressPct(40);
        const imported = await restoreOrImportDriveFile(action.item);
        const ops: FileOperation[] = imported.files.map((entry) => ({
          op: 'write_file',
          path: entry.path,
          content: entry.content,
          encoding: entry.encoding,
        }));
        setBusyMessage(`Writing ${ops.length} file(s) into project…`);
        setProgressPct(80);
        const res = await applyFileOperations({
          uid: effectiveOwnerUid,
          projectId: project.id,
          operations: ops,
          limits,
          isPremium,
          existingFiles: files,
        });
        onFilesUpdated(res.files);
        if (res.errors.length > 0) {
          setError(res.errors.join(' '));
        } else {
          setStatusMessage(
            imported.kind === 'backup_bundle'
              ? `Restored ${ops.length} file(s) from backup "${action.item.name}".`
              : `Imported "${ops[0]?.path || action.item.name}" into project.`
          );
          onLogActivity(
            imported.kind === 'backup_bundle' ? 'Restored Drive backup' : 'Imported Drive file',
            action.item.name
          );
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Drive operation failed.');
    } finally {
      setBusyMessage(null);
      setProgressPct(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Google Drive Sync and Backup"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65"
    >
      <div className="max-w-3xl w-full max-h-[90vh] overflow-y-auto rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 space-y-5 shadow-2xl text-xs">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <HardDrive className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0" />
            <div>
              <h2 className="font-display text-lg font-bold">Google Drive Backup &amp; Sync</h2>
              <p className="text-zinc-500 mt-0.5">
                Back up projects as <code className="font-mono">.craftsite.json</code>, upload files, or restore snapshots directly with your Google account.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Google Drive modal"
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

        {statusMessage && (
          <div role="status" className="p-3 rounded-lg border border-emerald-300 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{statusMessage}</span>
          </div>
        )}

        {busyMessage && (
          <div className="p-3 rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/30 space-y-2">
            <div className="flex items-center justify-between text-blue-900 dark:text-blue-200 font-medium">
              <span>{busyMessage}</span>
              {progressPct !== null && <span className="font-mono">{progressPct}%</span>}
            </div>
            {progressPct !== null && (
              <div className="h-1.5 w-full rounded bg-blue-100 dark:bg-blue-950 overflow-hidden">
                <div
                  className="h-full bg-blue-600 transition-all"
                  style={{ width: `${Math.min(100, Math.max(5, progressPct))}%` }}
                />
              </div>
            )}
          </div>
        )}

        {confirmAction && (
          <div className="p-4 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/30 space-y-3">
            <p className="font-semibold">
              {confirmAction.kind === 'backup' &&
                `Confirm uploading a full .craftsite.json backup (${realFiles.length} files) to Google Drive?`}
              {confirmAction.kind === 'sync_files' &&
                `Confirm uploading ${selectedImportIds.size > 0 ? selectedImportIds.size : realFiles.length} file(s) into "${currentFolder.name}" on Google Drive?`}
              {confirmAction.kind === 'restore_or_import' &&
                `Confirm restoring/importing "${confirmAction.item.name}" into project "${project.name}"? Matching paths will be updated.`}
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void executeConfirmedAction()}
                className="px-4 py-1.5 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold"
              >
                Confirm Action
              </button>
            </div>
          </div>
        )}

        {!connected ? (
          <div className="p-6 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/40 text-center space-y-3">
            <Cloud className="w-8 h-8 text-blue-600 dark:text-blue-400 mx-auto" />
            <p className="font-semibold text-sm">Sign in with Google to connect Drive</p>
            <p className="text-zinc-500 max-w-md mx-auto leading-relaxed">
              CraftSite requests Google Drive OAuth scopes strictly in browser session memory and clears tokens immediately when you sign out.
            </p>
            <button
              type="button"
              disabled={!policy.allowed || loading}
              onClick={handleConnect}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold disabled:opacity-45"
            >
              <HardDrive className="w-4 h-4" />
              <span>{loading ? 'Connecting…' : 'Connect Google Drive'}</span>
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/40 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-semibold">
                  {driveUser?.displayName || 'Connected Account'}{' '}
                  <span className="font-mono text-zinc-500">{driveUser?.emailAddress}</span>
                </p>
                {driveQuota && (
                  <p className="text-[11px] text-zinc-500 mt-0.5 tabular-nums">
                    Drive usage: {formatBytes(driveQuota.usageBytes)}
                    {driveQuota.limitBytes ? ` / ${formatBytes(driveQuota.limitBytes)}` : ''}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void refreshFolder(currentFolder.id)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Refresh</span>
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

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!policy.allowed || Boolean(busyMessage)}
                  onClick={() => setConfirmAction({ kind: 'backup' })}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold disabled:opacity-45"
                >
                  <CloudUpload className="w-3.5 h-3.5" />
                  <span>Backup Project (.craftsite.json)</span>
                </button>
                <button
                  type="button"
                  disabled={!policy.allowed || Boolean(busyMessage) || realFiles.length === 0}
                  onClick={() => setConfirmAction({ kind: 'sync_files' })}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900 disabled:opacity-45"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>
                    {selectedImportIds.size > 0
                      ? `Upload ${selectedImportIds.size} Selected`
                      : `Upload All (${realFiles.length})`}
                  </span>
                </button>
              </div>

              <form onSubmit={handleCreateFolder} className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  placeholder="New Drive folder…"
                  className="h-8 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                />
                <button
                  type="submit"
                  disabled={!newFolderName.trim() || Boolean(busyMessage)}
                  className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold"
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                  <span>Create</span>
                </button>
              </form>
            </div>

            {realFiles.length > 0 && (
              <details className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-3 bg-zinc-50/60 dark:bg-zinc-900/30">
                <summary className="cursor-pointer font-semibold select-none">
                  Select specific local files to upload ({selectedImportIds.size} selected)
                </summary>
                <div className="mt-2.5 max-h-36 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {realFiles.map((f) => (
                    <label key={f.id} className="flex items-center gap-2 font-mono text-[11px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedImportIds.has(f.path)}
                        onChange={(e) => {
                          setSelectedImportIds((prev) => {
                            const next = new Set(prev);
                            if (e.target.checked) next.add(f.path);
                            else next.delete(f.path);
                            return next;
                          });
                        }}
                      />
                      <span className="truncate">{f.path}</span>
                    </label>
                  ))}
                </div>
              </details>
            )}

            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
              <div className="px-3.5 py-2 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center gap-1.5">
                {folderStack.map((crumb, idx) => (
                  <button
                    key={crumb.id}
                    type="button"
                    onClick={() => {
                      const next = folderStack.slice(0, idx + 1);
                      setFolderStack(next);
                      void refreshFolder(crumb.id);
                    }}
                    className="font-semibold hover:underline"
                  >
                    {idx > 0 ? `/ ${crumb.name}` : crumb.name}
                  </button>
                ))}
              </div>

              {loading ? (
                <p className="p-4 text-zinc-500">Loading Google Drive items…</p>
              ) : items.length === 0 ? (
                <p className="p-4 text-zinc-500">This Drive folder is empty.</p>
              ) : (
                <div className="divide-y divide-zinc-200 dark:divide-zinc-800 max-h-64 overflow-y-auto">
                  {items.map((item) => (
                    <div
                      key={item.id}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-zinc-50 dark:hover:bg-zinc-900/50"
                    >
                      <div className="min-w-0">
                        {item.isFolder ? (
                          <button
                            type="button"
                            onClick={() => {
                              setFolderStack((prev) => [...prev, { id: item.id, name: item.name }]);
                              void refreshFolder(item.id);
                            }}
                            className="font-semibold text-blue-600 dark:text-blue-400 hover:underline truncate block"
                          >
                            📁 {item.name}
                          </button>
                        ) : (
                          <p className="font-medium truncate">
                            {item.name.endsWith('.craftsite.json') ? '📦 ' : '📄 '}
                            {item.name}
                          </p>
                        )}
                        <p className="text-[10px] text-zinc-500 font-mono">
                          {item.sizeBytes ? formatBytes(item.sizeBytes) : item.isFolder ? 'Folder' : 'Google Doc'}
                          {item.modifiedTime ? ` · ${new Date(item.modifiedTime).toLocaleString()}` : ''}
                        </p>
                      </div>

                      {!item.isFolder && (
                        <button
                          type="button"
                          disabled={!canModifyFiles || Boolean(busyMessage)}
                          onClick={() => setConfirmAction({ kind: 'restore_or_import', item })}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 shrink-0"
                        >
                          <Download className="w-3 h-3" />
                          <span>
                            {item.name.endsWith('.craftsite.json') ? 'Restore Backup' : 'Import File'}
                          </span>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
