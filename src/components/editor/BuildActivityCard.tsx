import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileCode2,
  FolderPlus,
  Loader2,
  SearchCheck,
  Trash2,
  Wrench,
} from 'lucide-react';
import type { ChatBuildStep, ModelPowerLevel } from '../../types/craftsite';
import type { LiveBuildStep, StreamBuildPhase } from '../../utils/streamActivityParser';

interface BuildActivityCardProps {
  steps: Array<LiveBuildStep | ChatBuildStep>;
  narrative?: string;
  phase?: StreamBuildPhase;
  activeStepLabel?: string;
  model?: string;
  powerLevel?: ModelPowerLevel;
  startedAt?: number;
  completedAt?: number;
  isLive?: boolean;
  rawOutput?: string;
  thoughtChars?: number;
}

const POWER_LABEL: Record<ModelPowerLevel, string> = {
  fast: 'Fast',
  balanced: 'Balanced',
  high: 'High',
  max: 'Max Power',
};

function renderOpTypeIcon(op: string) {
  if (op === 'create_folder') {
    return <FolderPlus className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400 shrink-0" />;
  }
  if (op === 'delete_file' || op === 'delete_folder') {
    return <Trash2 className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400 shrink-0" />;
  }
  if (op === 'replace_file' || op === 'append_file' || op === 'rename_file' || op === 'move_file') {
    return <Wrench className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400 shrink-0" />;
  }
  if (op === 'complete_generation') {
    return <SearchCheck className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400 shrink-0" />;
  }
  return <FileCode2 className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400 shrink-0" />;
}

function renderStatusIcon(status: LiveBuildStep['status']) {
  if (status === 'completed') {
    return (
      <CheckCircle2
        aria-label="Completed"
        className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0"
      />
    );
  }
  if (status === 'error') {
    return (
      <AlertTriangle
        aria-label="Error"
        className="w-3.5 h-3.5 text-red-600 dark:text-red-400 shrink-0"
      />
    );
  }
  if (status === 'checking') {
    return (
      <Loader2
        aria-label="Checking"
        className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 animate-spin shrink-0"
      />
    );
  }
  return (
    <Loader2
      aria-label="In progress"
      className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 animate-spin shrink-0"
    />
  );
}

export function BuildActivityCard({
  steps,
  narrative,
  phase = 'completed',
  activeStepLabel,
  model,
  powerLevel,
  startedAt,
  completedAt,
  isLive = false,
  rawOutput,
  thoughtChars = 0,
}: BuildActivityCardProps) {
  const [showRaw, setShowRaw] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());

  useEffect(() => {
    if (!isLive || !startedAt || completedAt) return;
    const timer = window.setInterval(() => setNowTick(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [isLive, startedAt, completedAt]);

  const elapsedMs = startedAt
    ? Math.max(0, (completedAt || nowTick) - startedAt)
    : undefined;
  const elapsedLabel =
    elapsedMs !== undefined ? `${(elapsedMs / 1000).toFixed(1)}s` : undefined;

  const completedCount = steps.filter((s) => s.status === 'completed').length;
  const inProgressCount = steps.filter(
    (s) => s.status === 'in_progress' || s.status === 'checking'
  ).length;

  const phaseTitle = isLive
    ? activeStepLabel ||
      (phase === 'thinking'
        ? 'Thinking…'
        : phase === 'planning'
          ? 'Planning architecture…'
          : phase === 'checking'
            ? 'Checking files & saving…'
            : 'Building workspace…')
    : `Completed ${completedCount}/${steps.length} build step${steps.length === 1 ? '' : 's'}`;

  const progressPct = !isLive
    ? 100
    : steps.length > 0
      ? Math.min(92, 35 + Math.round(((completedCount + steps.filter((s) => s.status === 'checking').length * 0.7) / steps.length) * 57))
      : phase === 'planning'
        ? 30
        : thoughtChars > 0
          ? 22
          : 12;

  return (
    <div
      data-testid={isLive ? 'live-build-activity' : 'completed-build-activity'}
      className={`rounded-xl border text-xs overflow-hidden ${
        isLive
          ? 'border-blue-300 dark:border-blue-800 bg-zinc-50/90 dark:bg-zinc-900/80'
          : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-900/40'
      }`}
    >
      {/* Header Bar */}
      <div className="px-3.5 py-2.5 border-b border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-zinc-950">
        <div className="flex items-center gap-2 min-w-0">
          {isLive ? (
            <Loader2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 animate-spin shrink-0" />
          ) : (
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          )}
          <span className="font-semibold text-zinc-950 dark:text-zinc-50 truncate">
            {phaseTitle}
          </span>
        </div>

        <div className="flex items-center gap-2 text-[10px] font-mono text-zinc-500 dark:text-zinc-400 shrink-0">
          {isLive && thoughtChars > 0 && (
            <span className="px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 tabular-nums">
              {thoughtChars >= 1000 ? `${(thoughtChars / 1000).toFixed(1)}k` : thoughtChars} thought
            </span>
          )}
          {model && <span className="truncate max-w-[140px]">{model}</span>}
          {powerLevel && (
            <span className="px-1.5 py-0.5 rounded border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300">
              {POWER_LABEL[powerLevel]}
            </span>
          )}
          {elapsedLabel && <span className="tabular-nums">{elapsedLabel}</span>}
        </div>
      </div>

      {/* Live Progress Track */}
      {isLive && (
        <div className="h-1 w-full bg-zinc-200/80 dark:bg-zinc-800 overflow-hidden">
          <div
            className="h-full bg-blue-600 dark:bg-blue-400 transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      )}

      {/* Narrative Summary */}
      {narrative && (
        <div className="px-3.5 py-2.5 border-b border-zinc-200/80 dark:border-zinc-800/80 text-zinc-700 dark:text-zinc-300 whitespace-pre-wrap break-words leading-relaxed">
          {narrative}
        </div>
      )}

      {/* Step-by-Step Folder & File Activity */}
      {steps.length > 0 ? (
        <ul className="divide-y divide-zinc-200/70 dark:divide-zinc-800/70">
          {steps.map((step) => {
            const isActive = step.status === 'in_progress' || step.status === 'checking';
            return (
              <li
                key={step.id}
                className={`px-3.5 py-2 flex items-center justify-between gap-2.5 ${
                  isActive ? 'bg-blue-50/50 dark:bg-blue-950/20' : ''
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  {renderStatusIcon(step.status)}
                  {renderOpTypeIcon(step.op)}
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className={`font-medium shrink-0 ${
                        isActive
                          ? 'text-blue-700 dark:text-blue-300'
                          : step.status === 'error'
                            ? 'text-red-700 dark:text-red-300'
                            : 'text-zinc-700 dark:text-zinc-300'
                      }`}
                    >
                      {step.actionLabel}
                    </span>
                    {step.path && (
                      <span className="font-mono text-[11px] text-zinc-950 dark:text-zinc-100 truncate">
                        {step.path}
                        {step.targetPath ? ` → ${step.targetPath}` : ''}
                      </span>
                    )}
                  </div>
                </div>

                {step.detail && (
                  <span className="text-[10px] font-mono text-zinc-500 dark:text-zinc-400 shrink-0 tabular-nums">
                    {step.detail}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        isLive && (
          <div className="px-3.5 py-2.5 text-[11px] text-zinc-500 dark:text-zinc-400 flex items-center justify-between">
            <span>
              {inProgressCount > 0
                ? 'Processing active operation…'
                : 'Awaiting structured file & folder operations…'}
            </span>
          </div>
        )
      )}

      {/* Optional Raw Stream Toggle */}
      {rawOutput && rawOutput.trim().length > 0 && (
        <div className="border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
          <button
            type="button"
            onClick={() => setShowRaw((s) => !s)}
            className="w-full px-3.5 py-1.5 flex items-center justify-between text-[10px] font-mono text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200"
          >
            <span className="inline-flex items-center gap-1">
              {showRaw ? (
                <ChevronDown className="w-3 h-3" />
              ) : (
                <ChevronRight className="w-3 h-3" />
              )}
              <span>Raw Model Output</span>
            </span>
            <span className="tabular-nums">{rawOutput.length} chars</span>
          </button>
          {showRaw && (
            <pre className="px-3.5 pb-3 pt-1 text-[11px] font-mono text-zinc-600 dark:text-zinc-400 whitespace-pre-wrap break-words max-h-48 overflow-y-auto">
              {rawOutput}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}
