import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  FileCode2,
  RefreshCw,
  Search,
  Terminal,
  Trash2,
  Wand2,
} from 'lucide-react';
import type { BuildStatusSummary, DiagnosticIssue } from '../../types/craftsite';

export interface PreviewConsoleEntry {
  id: string;
  level: 'error' | 'warn' | 'log';
  message: string;
  source?: string;
  timestamp: number;
}

export type ConsoleDiagnosticTab = 'console' | 'errors' | 'warnings' | 'problems' | 'build';

interface PreviewConsoleBarProps {
  entries: PreviewConsoleEntry[];
  diagnostics?: {
    errors: DiagnosticIssue[];
    warnings: DiagnosticIssue[];
    problems: DiagnosticIssue[];
    buildStatus: BuildStatusSummary;
  };
  expanded: boolean;
  onToggleExpand: () => void;
  onClear: () => void;
  onFixWithAi: (errorSummary: string) => void;
  onOpenFile?: (filePath: string) => void;
  onRecheckBuild?: () => void;
  generating: boolean;
}

export function PreviewConsoleBar({
  entries,
  diagnostics,
  expanded,
  onToggleExpand,
  onClear,
  onFixWithAi,
  onOpenFile,
  onRecheckBuild,
  generating,
}: PreviewConsoleBarProps) {
  const [activeTab, setActiveTab] = useState<ConsoleDiagnosticTab>('console');
  const [filterText, setFilterText] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const runtimeErrors = useMemo(() => entries.filter((e) => e.level === 'error'), [entries]);
  const runtimeWarnings = useMemo(() => entries.filter((e) => e.level === 'warn'), [entries]);
  const staticErrors = diagnostics?.errors || [];
  const staticWarnings = diagnostics?.warnings || [];
  const staticProblems = diagnostics?.problems || [];
  const buildStatus = diagnostics?.buildStatus;

  const totalErrors = runtimeErrors.length + staticErrors.length;
  const totalWarnings = runtimeWarnings.length + staticWarnings.length;
  const totalProblems = staticProblems.length;
  const query = filterText.trim().toLowerCase();

  const buildHealth: 'error' | 'warning' | 'healthy' =
    totalErrors > 0 || buildStatus?.ok === false
      ? 'error'
      : totalWarnings > 0 || totalProblems > 0
        ? 'warning'
        : 'healthy';

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
    } catch {
      // Clipboard blocked in sandboxed context; fail safely without throwing
    }
  };

  const buildSummaryForAi = (): string => {
    const lines: string[] = [];
    for (const err of staticErrors.slice(0, 6)) {
      lines.push(`[Static Error${err.filePath ? ` · ${err.filePath}` : ''}] ${err.message}`);
    }
    for (const prob of staticProblems.slice(0, 4)) {
      lines.push(`[Problem${prob.filePath ? ` · ${prob.filePath}` : ''}] ${prob.message}`);
    }
    for (const rErr of runtimeErrors.slice(-4)) {
      lines.push(`[Runtime${rErr.source ? ` · ${rErr.source}` : ''}] ${rErr.message}`);
    }
    return lines.join('\n');
  };

  const canFixWithAi = totalErrors > 0 || totalProblems > 0;

  const combinedErrors = useMemo(() => {
    const merged: Array<{
      id: string;
      message: string;
      filePath?: string;
      line?: number;
      suggestion?: string;
      source?: string;
      timestamp?: number;
    }> = [
      ...staticErrors.map((e) => ({
        id: e.id,
        message: e.message,
        filePath: e.filePath,
        line: e.line,
        suggestion: e.suggestion,
        source: e.category,
      })),
      ...runtimeErrors.map((e) => ({
        id: e.id,
        message: e.message,
        source: e.source || 'runtime',
        timestamp: e.timestamp,
      })),
    ];
    if (!query) return merged;
    return merged.filter((item) =>
      `${item.filePath || ''} ${item.source || ''} ${item.message}`.toLowerCase().includes(query)
    );
  }, [staticErrors, runtimeErrors, query]);

  const combinedWarnings = useMemo(() => {
    const merged: Array<{
      id: string;
      message: string;
      filePath?: string;
      suggestion?: string;
      source?: string;
      timestamp?: number;
    }> = [
      ...staticWarnings.map((w) => ({
        id: w.id,
        message: w.message,
        filePath: w.filePath,
        suggestion: w.suggestion,
        source: w.category,
      })),
      ...runtimeWarnings.map((w) => ({
        id: w.id,
        message: w.message,
        source: w.source || 'console.warn',
        timestamp: w.timestamp,
      })),
    ];
    if (!query) return merged;
    return merged.filter((item) =>
      `${item.filePath || ''} ${item.source || ''} ${item.message}`.toLowerCase().includes(query)
    );
  }, [staticWarnings, runtimeWarnings, query]);

  const filteredProblems = useMemo(() => {
    if (!query) return staticProblems;
    return staticProblems.filter((p) =>
      `${p.filePath || ''} ${p.category} ${p.message}`.toLowerCase().includes(query)
    );
  }, [staticProblems, query]);

  const filteredConsole = useMemo(() => {
    if (!query) return entries;
    return entries.filter((e) =>
      `${e.level} ${e.source || ''} ${e.message}`.toLowerCase().includes(query)
    );
  }, [entries, query]);

  return (
    <div
      data-testid="preview-diagnostics-bar"
      className="border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 shrink-0 text-xs"
    >
      {/* Collapsed / Summary Header Bar */}
      <div className="h-9 px-3 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onToggleExpand}
          aria-expanded={expanded}
          className="inline-flex items-center gap-2 min-w-0 text-[11px] font-mono text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-100"
        >
          <Terminal className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">Diagnostics</span>

          {totalErrors > 0 ? (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300 font-semibold tabular-nums">
              <AlertTriangle className="w-3 h-3" />
              {totalErrors} error{totalErrors === 1 ? '' : 's'}
            </span>
          ) : buildHealth === 'healthy' ? (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-100/80 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-medium tabular-nums">
              <CheckCircle2 className="w-3 h-3" />
              <span>Healthy</span>
            </span>
          ) : null}

          {totalWarnings > 0 && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-100/90 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 font-semibold tabular-nums">
              {totalWarnings} warn
            </span>
          )}

          {totalProblems > 0 && (
            <span className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded bg-zinc-200/80 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 tabular-nums">
              {totalProblems} problem{totalProblems === 1 ? '' : 's'}
            </span>
          )}

          <span className="hidden md:inline text-[10px] text-zinc-400 tabular-nums">
            {entries.length} log{entries.length === 1 ? '' : 's'}
          </span>

          {expanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          {canFixWithAi && (
            <button
              type="button"
              disabled={generating}
              onClick={() => onFixWithAi(buildSummaryForAi())}
              className="inline-flex items-center gap-1 h-6 px-2 rounded bg-blue-600 text-white text-[10px] font-semibold hover:bg-blue-700 disabled:opacity-40"
            >
              <Wand2 className="w-3 h-3" />
              <span>Fix with AI</span>
            </button>
          )}
          {onRecheckBuild && (
            <button
              type="button"
              onClick={onRecheckBuild}
              aria-label="Recheck build diagnostics"
              title="Recheck project bundle & diagnostics"
              className="p-1 rounded text-zinc-500 hover:text-zinc-950 dark:hover:text-zinc-100"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          )}
          {entries.length > 0 && (
            <button
              type="button"
              onClick={onClear}
              aria-label="Clear console logs"
              title="Clear runtime console logs"
              className="p-1 rounded text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Expanded 5-Tab Diagnostics Panel */}
      {expanded && (
        <div className="border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60">
          <div className="px-2.5 py-1.5 border-b border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 overflow-x-auto">
              {(
                [
                  { id: 'console', label: 'Console', count: entries.length },
                  { id: 'errors', label: 'Errors', count: totalErrors },
                  { id: 'warnings', label: 'Warnings', count: totalWarnings },
                  { id: 'problems', label: 'Problems', count: totalProblems },
                  { id: 'build', label: 'Build Status', count: null },
                ] as const
              ).map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium whitespace-nowrap ${
                      active
                        ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold'
                        : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/70 dark:hover:bg-zinc-800'
                    }`}
                  >
                    <span>{tab.label}</span>
                    {tab.count !== null && (
                      <span
                        className={`px-1 rounded text-[10px] font-mono tabular-nums ${
                          active
                            ? 'bg-white/20 dark:bg-zinc-950/20'
                            : tab.id === 'errors' && tab.count > 0
                              ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                              : tab.id === 'warnings' && tab.count > 0
                                ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                : 'bg-zinc-200/80 dark:bg-zinc-800'
                        }`}
                      >
                        {tab.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {activeTab !== 'build' && (
              <div className="relative min-w-[140px] max-w-[220px] flex-1">
                <Search className="w-3 h-3 text-zinc-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={filterText}
                  onChange={(e) => setFilterText(e.target.value)}
                  placeholder="Filter logs or files…"
                  aria-label="Filter diagnostics"
                  className="w-full h-6 pl-6 pr-2 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-[11px]"
                />
              </div>
            )}
          </div>

          <div className="max-h-44 overflow-y-auto p-2 space-y-1.5 font-mono text-[11px]">
            {activeTab === 'console' && (
              filteredConsole.length === 0 ? (
                <p className="text-zinc-500 px-1 py-2">
                  {entries.length === 0
                    ? 'No console logs captured from the preview sandbox.'
                    : 'No console entries match your filter.'}
                </p>
              ) : (
                filteredConsole.map((entry) => (
                  <div
                    key={entry.id}
                    className={`px-2 py-1.5 rounded flex items-start justify-between gap-2 ${
                      entry.level === 'error'
                        ? 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300'
                        : entry.level === 'warn'
                          ? 'bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300'
                          : 'bg-white dark:bg-zinc-950 border border-zinc-200/70 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300'
                    }`}
                  >
                    <span className="break-words min-w-0 flex-1">
                      <span className="uppercase text-[9px] font-bold mr-1.5 opacity-75">
                        {entry.level}
                      </span>
                      {entry.source ? `[${entry.source}] ` : ''}
                      {entry.message}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleCopy(entry.id, entry.message)}
                        aria-label="Copy log entry"
                        className="p-0.5 rounded hover:bg-black/5 dark:hover:bg-white/10"
                      >
                        {copiedId === entry.id ? (
                          <Check className="w-3 h-3 text-emerald-600" />
                        ) : (
                          <Copy className="w-3 h-3 opacity-60" />
                        )}
                      </button>
                      <span className="text-[10px] opacity-60 tabular-nums">
                        {new Date(entry.timestamp).toLocaleTimeString()}
                      </span>
                    </div>
                  </div>
                ))
              )
            )}

            {activeTab === 'errors' && (
              combinedErrors.length === 0 ? (
                <p className="text-emerald-700 dark:text-emerald-300 px-1 py-2">
                  0 static or runtime errors detected.
                </p>
              ) : (
                combinedErrors.map((item) => (
                  <div
                    key={item.id}
                    className="p-2 rounded bg-red-50 dark:bg-red-950/40 border border-red-200/80 dark:border-red-900/60 text-red-800 dark:text-red-200 space-y-1"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="break-words min-w-0 flex-1">
                        {item.filePath ? `[${item.filePath}${item.line ? `:${item.line}` : ''}] ` : item.source ? `[${item.source}] ` : ''}
                        {item.message}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        {item.filePath && onOpenFile && (
                          <button
                            type="button"
                            onClick={() => onOpenFile(item.filePath!)}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white dark:bg-zinc-900 border border-red-200 dark:border-red-800 text-[10px] font-sans font-semibold"
                          >
                            <FileCode2 className="w-3 h-3" />
                            <span>Open</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleCopy(item.id, item.message)}
                          aria-label="Copy error"
                          className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/10"
                        >
                          {copiedId === item.id ? (
                            <Check className="w-3 h-3 text-emerald-600" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                        </button>
                      </div>
                    </div>
                    {item.suggestion && (
                      <p className="text-[10px] font-sans opacity-85">{item.suggestion}</p>
                    )}
                  </div>
                ))
              )
            )}

            {activeTab === 'warnings' && (
              combinedWarnings.length === 0 ? (
                <p className="text-zinc-500 px-1 py-2">No static or runtime warnings.</p>
              ) : (
                combinedWarnings.map((item) => (
                  <div
                    key={item.id}
                    className="p-2 rounded bg-amber-50 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/60 text-amber-800 dark:text-amber-200 space-y-1"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="break-words min-w-0 flex-1">
                        {item.filePath ? `[${item.filePath}] ` : item.source ? `[${item.source}] ` : ''}
                        {item.message}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        {item.filePath && onOpenFile && (
                          <button
                            type="button"
                            onClick={() => onOpenFile(item.filePath!)}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white dark:bg-zinc-900 border border-amber-200 dark:border-amber-800 text-[10px] font-sans font-semibold"
                          >
                            <FileCode2 className="w-3 h-3" />
                            <span>Open</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleCopy(item.id, item.message)}
                          aria-label="Copy warning"
                          className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/10"
                        >
                          {copiedId === item.id ? (
                            <Check className="w-3 h-3 text-emerald-600" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                        </button>
                      </div>
                    </div>
                    {item.suggestion && (
                      <p className="text-[10px] font-sans opacity-85">{item.suggestion}</p>
                    )}
                  </div>
                ))
              )
            )}

            {activeTab === 'problems' && (
              filteredProblems.length === 0 ? (
                <p className="text-zinc-500 px-1 py-2">
                  No browser runtime compatibility problems found.
                </p>
              ) : (
                filteredProblems.map((prob) => (
                  <div
                    key={prob.id}
                    className="p-2 rounded bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 space-y-1"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="break-words min-w-0 flex-1 text-zinc-800 dark:text-zinc-200">
                        [{prob.filePath || prob.category}] {prob.message}
                      </span>
                      {prob.filePath && onOpenFile && (
                        <button
                          type="button"
                          onClick={() => onOpenFile(prob.filePath!)}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-zinc-200 dark:border-zinc-700 text-[10px] font-sans font-semibold shrink-0"
                        >
                          <FileCode2 className="w-3 h-3" />
                          <span>Open</span>
                        </button>
                      )}
                    </div>
                    {prob.suggestion && (
                      <p className="text-[10px] font-sans text-zinc-500">{prob.suggestion}</p>
                    )}
                  </div>
                ))
              )
            )}

            {activeTab === 'build' && (
              <div className="p-2 rounded bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 font-sans space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-semibold text-[11px] ${
                        buildHealth === 'error'
                          ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                          : buildHealth === 'warning'
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                            : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                      }`}
                    >
                      {buildHealth === 'error'
                        ? 'Build Has Errors'
                        : buildHealth === 'warning'
                          ? 'Built With Warnings'
                          : 'Bundle Healthy'}
                    </span>
                    <span className="font-mono text-[11px] text-zinc-500">
                      Entry: {buildStatus?.entryPath || 'index.html'}
                    </span>
                  </div>
                  {onRecheckBuild && (
                    <button
                      type="button"
                      onClick={onRecheckBuild}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-zinc-200 dark:border-zinc-700 text-[11px] font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Recheck Bundle</span>
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] pt-1">
                  <div className="p-2 rounded bg-zinc-50 dark:bg-zinc-900">
                    <span className="text-zinc-500 block">Files</span>
                    <span className="font-mono font-semibold tabular-nums">
                      {buildStatus?.fileCount ?? 0}
                    </span>
                  </div>
                  <div className="p-2 rounded bg-zinc-50 dark:bg-zinc-900">
                    <span className="text-zinc-500 block">Errors</span>
                    <span className="font-mono font-semibold tabular-nums text-red-600 dark:text-red-400">
                      {totalErrors}
                    </span>
                  </div>
                  <div className="p-2 rounded bg-zinc-50 dark:bg-zinc-900">
                    <span className="text-zinc-500 block">Warnings</span>
                    <span className="font-mono font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                      {totalWarnings}
                    </span>
                  </div>
                  <div className="p-2 rounded bg-zinc-50 dark:bg-zinc-900">
                    <span className="text-zinc-500 block">Problems</span>
                    <span className="font-mono font-semibold tabular-nums">
                      {totalProblems}
                    </span>
                  </div>
                </div>

                {buildStatus?.checkedAt && (
                  <p className="text-[10px] text-zinc-400 font-mono">
                    Last static check: {new Date(buildStatus.checkedAt).toLocaleTimeString()}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

