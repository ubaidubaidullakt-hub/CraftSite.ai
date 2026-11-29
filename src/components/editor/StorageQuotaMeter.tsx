import { useMemo, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, HardDrive } from 'lucide-react';
import type { PlanLimits, ProjectFile } from '../../types/craftsite';
import { buildStorageQuotaSummary, formatBytes } from '../../utils/quotaEngine';

interface StorageQuotaMeterProps {
  files: ProjectFile[];
  limits: PlanLimits;
  variant?: 'compact' | 'full';
  onInspectFile?: (path: string) => void;
}

export function StorageQuotaMeter({
  files,
  limits,
  variant = 'compact',
  onInspectFile,
}: StorageQuotaMeterProps) {
  const [expanded, setExpanded] = useState(variant === 'full');

  const summary = useMemo(
    () => buildStorageQuotaSummary(files, limits),
    [files, limits]
  );

  const barToneClass = summary.isAtOrOverLimit
    ? 'bg-red-600'
    : summary.isNearLimit
      ? 'bg-amber-500'
      : 'bg-blue-600 dark:bg-blue-500';

  return (
    <section
      aria-label="Project storage quota"
      className={`border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-900/50 ${
        variant === 'compact' ? 'px-3 py-2.5' : 'p-4 rounded-xl border'
      } space-y-2 text-xs`}
    >
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="inline-flex items-center gap-1.5 font-semibold text-zinc-800 dark:text-zinc-200 hover:text-zinc-950 dark:hover:text-white"
        >
          {expanded ? (
            <ChevronDown className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
          )}
          <HardDrive className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
          <span>Storage</span>
        </button>

        <span
          className={`text-[11px] font-mono tabular-nums font-semibold ${
            summary.isAtOrOverLimit
              ? 'text-red-600 dark:text-red-400'
              : summary.isNearLimit
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-zinc-600 dark:text-zinc-400'
          }`}
        >
          {summary.usagePct}%
        </span>
      </div>

      {/* Progress Bar */}
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(summary.usagePct)}
        aria-label="Storage usage percentage"
        className="w-full h-1.5 rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden"
      >
        <div
          style={{ width: `${Math.min(100, Math.max(0, summary.usagePct))}%` }}
          className={`h-full transition-all duration-300 ${barToneClass}`}
        />
      </div>

      {/* Metrics Summary */}
      <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-zinc-600 dark:text-zinc-400">
        <span>
          {formatBytes(summary.usedBytes)} / {formatBytes(summary.limitBytes)}
        </span>
        <span>{formatBytes(summary.remainingBytes)} free</span>
      </div>

      <div className="flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
        <span>
          {summary.fileCount}/{summary.maxFiles} files
        </span>
        <span>
          {summary.folderCount}/{summary.maxFolders} folders
        </span>
      </div>

      {(summary.isNearLimit || summary.isOverQuota) && (
        <div
          className={`p-2 rounded-lg border text-[11px] flex items-start gap-1.5 ${
            summary.isOverQuota || summary.isAtOrOverLimit
              ? 'border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300'
              : 'border-amber-300 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300'
          }`}
        >
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p>
              {summary.isOverQuota
                ? 'Project is over current plan quota. Existing files remain safely intact, but new uploads and file expansions are paused until you clean up or upgrade.'
                : summary.isAtOrOverLimit
                  ? 'Storage or file slot limit reached. Remove unused files or upgrade plan.'
                  : `Approaching plan capacity (>=${limits.warningThresholdPct ?? 80}%). Remove large unused assets if needed.`}
            </p>
            {summary.overQuotaReasons.length > 0 && (
              <ul className="list-disc pl-4 text-[10px]">
                {summary.overQuotaReasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {expanded && summary.heaviestFiles.length > 0 && (
        <div className="pt-1.5 border-t border-zinc-200/80 dark:border-zinc-800/80 space-y-1">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Largest Files
          </p>
          <ul className="space-y-1">
            {summary.heaviestFiles.map((f) => (
              <li key={f.path} className="flex items-center justify-between gap-2 text-[11px]">
                {onInspectFile ? (
                  <button
                    type="button"
                    onClick={() => onInspectFile(f.path)}
                    className="font-mono text-zinc-700 dark:text-zinc-300 hover:text-blue-600 dark:hover:text-blue-400 truncate text-left"
                    title={f.path}
                  >
                    {f.path}
                  </button>
                ) : (
                  <span className="font-mono text-zinc-700 dark:text-zinc-300 truncate" title={f.path}>
                    {f.path}
                  </span>
                )}
                <span className="font-mono tabular-nums text-[10px] text-zinc-500 shrink-0">
                  {formatBytes(f.encodedSize)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
