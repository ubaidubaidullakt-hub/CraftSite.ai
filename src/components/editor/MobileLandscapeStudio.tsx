import React, { lazy, Suspense, useState } from 'react';
import {
  AlertTriangle,
  Code2,
  ExternalLink,
  FolderOpen,
  Globe,
  HelpCircle,
  History,
  KeyRound,
  Maximize2,
  Minimize2,
  Play,
  RefreshCw,
  Send,
  SlidersHorizontal,
  Sparkles,
  Square,
  Wand2,
  X,
} from 'lucide-react';
import type {
  AIConnectionProfile,
  AIErrorDetails,
  AIModelInfo,
  AIProviderId,
  BuildStatusSummary,
  ChatMessage,
  DiagnosticIssue,
  GenerationMode,
  ModelPowerLevel,
  ProjectFile,
  ProjectSummary,
  ProviderTemplateRecord,
} from '../../types/craftsite';
import type { WebsiteStackPreset } from '../../utils/modelOptimization';
import { WEBSITE_STACK_PRESETS } from '../../constants/stackTemplates';
import {
  parseStreamingBuildActivity,
} from '../../utils/streamActivityParser';
import { formatCategoryBadge } from '../../utils/errorClassifier';
import { inferMonacoLanguage } from '../../utils/pathValidation';
import { BuildActivityCard } from './BuildActivityCard';
import { ClarificationCard } from './ClarificationCard';
import { PreviewConsoleBar, type PreviewConsoleEntry } from './PreviewConsoleBar';

const MonacoEditor = lazy(() => import('@monaco-editor/react'));

interface MobileLandscapeStudioProps {
  project: ProjectSummary;
  files: ProjectFile[];
  isPremium: boolean;
  canEditCode?: boolean;
  showActivityLogs?: boolean;
  theme: 'light' | 'dark';
  providerId: AIProviderId;
  activeConnection: AIConnectionProfile | null;
  activeDisplayName: string;
  connections: AIConnectionProfile[];
  permittedCatalogue: ProviderTemplateRecord[];
  providerVerified: boolean;
  availableModels: AIModelInfo[];
  selectedModel: string;
  generationMode: GenerationMode;
  powerLevel: ModelPowerLevel;
  targetStack: WebsiteStackPreset;
  onSelectProviderOrConnection: (value: string) => void;
  onSelectModel: (modelId: string) => void;
  onSetGenerationMode: (mode: GenerationMode) => void;
  onSetPowerLevel: (power: ModelPowerLevel) => void;
  onSetTargetStack: (stack: WebsiteStackPreset) => void;
  onOpenKeyModal: () => void;
  onOpenFilesDrawer: () => void;

  chats: ChatMessage[];
  promptInput: string;
  generating: boolean;
  streamStatus: string;
  streamText: string;
  streamPhase?: 'connecting' | 'thinking' | 'streaming' | 'saving';
  thoughtChars?: number;
  runProgress: { startedAt: number; completedAt?: number; operation: string } | null;
  aiError: string | null;
  aiErrorDetails: AIErrorDetails | null;
  chatBottomRef: React.RefObject<HTMLDivElement | null>;
  onPromptInputChange: (val: string) => void;
  onGenerateSubmit: (e?: React.FormEvent) => void;
  onStopGeneration: () => void;
  onOpenEnhancer: () => void;
  onSubmitClarificationAnswers: (messageId: string, prompt: string) => void;
  onProceedWithClarificationDefaults: (messageId: string) => void;

  activeFile: ProjectFile | null;
  editorValue: string;
  onEditDraft: (path: string, val: string) => void;
  previewHtml: string;
  previewPage: string;
  previewNonce: number;
  onRefreshPreview: () => void;
  onOpenPreviewNewTab: () => void;
  onOpenPublish: () => void;
  onOpenHistory?: () => void;
  clarificationMode?: boolean;
  onToggleClarificationMode?: () => void;
  consoleEntries: PreviewConsoleEntry[];
  diagnostics?: {
    errors: DiagnosticIssue[];
    warnings: DiagnosticIssue[];
    problems: DiagnosticIssue[];
    buildStatus: BuildStatusSummary;
  };
  consoleExpanded?: boolean;
  onToggleConsoleExpand?: () => void;
  onClearConsole?: () => void;
  onRecheckBuild?: () => void;
  onOpenFile?: (path: string) => void;
  canModifyFiles?: boolean;
  canPublishProject?: boolean;
  onOpenTeam?: () => void;
  onOpenDrive?: () => void;
  onOpenGitHub?: () => void;
  onFixConsoleWithAi: (errSummary: string) => void;
  onSwitchLayoutView?: () => void;
}

export function MobileLandscapeStudio(props: MobileLandscapeStudioProps) {
  const [rightMode, setRightMode] = useState<'preview' | 'code'>('preview');
  const [fullscreenPane, setFullscreenPane] = useState<'left' | 'right' | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [localConsoleExpanded, setLocalConsoleExpanded] = useState(false);

  const errorCount =
    props.consoleEntries.filter((e) => e.level === 'error').length +
    (props.diagnostics?.errors.length || 0);
  const latestErr = [...props.consoleEntries].reverse().find((e) => e.level === 'error');
  const firstStaticErr = props.diagnostics?.errors[0];
  const canEditCode = props.canEditCode ?? props.isPremium;
  const showActivityLogs = props.showActivityLogs ?? true;
  const isConsoleExpanded = props.consoleExpanded ?? localConsoleExpanded;
  const handleToggleConsole =
    props.onToggleConsoleExpand || (() => setLocalConsoleExpanded((v) => !v));

  return (
    <div
      data-testid="mobile-landscape-studio"
      className="flex flex-col h-[calc(100dvh-2.5rem)] bg-white dark:bg-zinc-950 overflow-hidden"
    >
      {/* Ultra-Compact Landscape Top Utility Bar (No wasted bottom tab bar!) */}
      <div className="h-9 px-2 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/90 dark:bg-zinc-900/70 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="inline-flex items-center gap-1 h-7 px-2 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-[11px] font-medium truncate max-w-[170px]"
          >
            <SlidersHorizontal className="w-3 h-3 text-blue-600 shrink-0" />
            <span className="truncate font-mono">{props.selectedModel || props.activeDisplayName}</span>
          </button>

          <button
            type="button"
            onClick={props.onOpenFilesDrawer}
            className="inline-flex items-center gap-1 h-7 px-2 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-[11px] font-medium shrink-0"
          >
            <FolderOpen className="w-3 h-3" />
            <span>Files ({props.files.filter((f) => f.type === 'file').length})</span>
          </button>

          <span className="hidden sm:inline text-[10px] font-mono px-1.5 py-0.5 rounded bg-zinc-200/70 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 uppercase">
            {props.powerLevel}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {(latestErr || firstStaticErr) && (
            <button
              type="button"
              disabled={props.generating}
              onClick={() =>
                props.onFixConsoleWithAi(
                  latestErr?.message || firstStaticErr?.message || 'Fix detected errors'
                )
              }
              className="inline-flex items-center gap-1 h-7 px-2 rounded bg-red-600 text-white text-[10px] font-semibold"
            >
              <Wand2 className="w-3 h-3" />
              <span>Fix ({errorCount})</span>
            </button>
          )}
          {props.onOpenHistory && (
            <button
              type="button"
              onClick={props.onOpenHistory}
              aria-label="Version History"
              className="inline-flex items-center justify-center h-7 w-7 rounded border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300"
            >
              <History className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setRightMode((m) => (m === 'preview' ? 'code' : 'preview'))}
            className="inline-flex items-center gap-1 h-7 px-2 rounded border border-zinc-200 dark:border-zinc-800 text-[11px] font-semibold"
          >
            {rightMode === 'preview' ? <Code2 className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            <span>{rightMode === 'preview' ? 'Code' : 'Preview'}</span>
          </button>
          {props.onSwitchLayoutView && (
            <button
              type="button"
              onClick={props.onSwitchLayoutView}
              className="h-7 px-2 rounded border border-zinc-200 dark:border-zinc-800 text-[10px] font-semibold"
            >
              Auto
            </button>
          )}
          <button
            type="button"
            disabled={props.canPublishProject === false}
            onClick={props.onOpenPublish}
            className="inline-flex items-center gap-1 h-7 px-2.5 rounded bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-[11px] font-semibold disabled:opacity-40"
          >
            <Globe className="w-3 h-3" />
            <span>Publish</span>
          </button>
        </div>
      </div>

      {/* Horizontal Split Workspace: Left Prompt & Answer + Right Live Preview */}
      <div className="flex-1 min-h-0 flex flex-row overflow-hidden">
        {/* LEFT PANEL: Prompting & AI Answer */}
        {fullscreenPane !== 'right' && (
          <section
            aria-label="Landscape AI Prompt Panel"
            className={`${
              fullscreenPane === 'left' ? 'w-full' : 'w-[54%] min-w-[280px]'
            } flex flex-col border-r border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 min-h-0`}
          >
            <div className="h-8 px-2.5 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between shrink-0 bg-zinc-50/50 dark:bg-zinc-900/30">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                AI Prompt &amp; Answers
              </span>
              <button
                type="button"
                onClick={() => setFullscreenPane((p) => (p === 'left' ? null : 'left'))}
                aria-label={fullscreenPane === 'left' ? 'Exit prompt fullscreen' : 'Fullscreen prompt panel'}
                className="p-1 rounded hover:bg-zinc-200/70 dark:hover:bg-zinc-800 text-zinc-500"
              >
                {fullscreenPane === 'left' ? (
                  <Minimize2 className="w-3.5 h-3.5" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5" />
                )}
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-2 space-y-2">
              {props.chats.length === 0 && !props.generating && (
                <p className="text-[11px] text-zinc-500 p-2">
                  Landscape Studio: prompt on left, live preview updates automatically on right.
                </p>
              )}
              {props.chats.map((msg) => (
                <div
                  key={msg.id}
                  className={`p-2 rounded-lg border text-[11px] space-y-1.5 ${
                    msg.role === 'user'
                      ? 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 ml-3'
                      : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 mr-2'
                  }`}
                >
                  <div className="whitespace-pre-wrap break-words leading-snug">
                    {msg.content}
                  </div>
                  {msg.role === 'assistant' && msg.clarifications && msg.clarifications.length > 0 && (
                    <ClarificationCard
                      questions={msg.clarifications}
                      answered={msg.clarificationAnswered}
                      disabled={props.generating}
                      onSubmitAnswers={(ans) => props.onSubmitClarificationAnswers(msg.id, ans)}
                      onProceedWithDefaults={() => props.onProceedWithClarificationDefaults(msg.id)}
                    />
                  )}
                  {msg.role === 'assistant' && msg.buildSteps && msg.buildSteps.length > 0 && (
                    <BuildActivityCard
                      steps={msg.buildSteps}
                      model={msg.model}
                      powerLevel={msg.powerLevel}
                      isLive={false}
                    />
                  )}
                </div>
              ))}

              {props.generating && props.generationMode === 'stream' && showActivityLogs && (
                (() => {
                  const activity = parseStreamingBuildActivity(props.streamText, {
                    phase: props.streamPhase,
                    thoughtChars: props.thoughtChars,
                  });
                  return (
                    <BuildActivityCard
                      isLive
                      phase={activity.phase}
                      activeStepLabel={activity.activeStepLabel || props.runProgress?.operation}
                      narrative={activity.cleanNarrative}
                      steps={activity.steps}
                      model={props.selectedModel}
                      powerLevel={props.powerLevel}
                      startedAt={props.runProgress?.startedAt}
                      rawOutput={props.streamText}
                      thoughtChars={props.thoughtChars}
                    />
                  );
                })()
              )}
              <div ref={props.chatBottomRef} />
            </div>

            <form
              onSubmit={props.onGenerateSubmit}
              className="p-2 border-t border-zinc-200 dark:border-zinc-800 space-y-1.5 shrink-0"
            >
              {props.aiError && (
                <div className="px-2 py-1 rounded bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 text-[10px] flex items-center gap-1.5">
                  <AlertTriangle className="w-3 h-3 shrink-0" />
                  <span className="truncate">
                    {props.aiErrorDetails ? `[${formatCategoryBadge(props.aiErrorDetails.category)}] ` : ''}
                    {props.aiError}
                  </span>
                </div>
              )}
              <div className="flex items-center gap-1.5">
                {props.onToggleClarificationMode && (
                  <button
                    type="button"
                    role="switch"
                    aria-checked={Boolean(props.clarificationMode)}
                    onClick={props.onToggleClarificationMode}
                    title="Ask Before Building"
                    aria-label="Toggle Ask Before Building"
                    className={`h-8 w-8 rounded-md border inline-flex items-center justify-center shrink-0 ${
                      props.clarificationMode
                        ? 'border-blue-600 bg-blue-50 text-blue-600 dark:bg-blue-950/40 dark:text-blue-400'
                        : 'border-zinc-200 dark:border-zinc-800 text-zinc-500'
                    }`}
                  >
                    <HelpCircle className="w-3.5 h-3.5" />
                  </button>
                )}
                <input
                  type="text"
                  value={props.promptInput}
                  onChange={(e) => props.onPromptInputChange(e.target.value)}
                  placeholder="Describe change…"
                  aria-label="Landscape builder prompt"
                  className="flex-1 h-8 px-2.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                <button
                  type="button"
                  disabled={!props.promptInput.trim() || props.generating}
                  onClick={props.onOpenEnhancer}
                  aria-label="Enhance prompt"
                  className="h-8 w-8 rounded-md border border-zinc-200 dark:border-zinc-800 inline-flex items-center justify-center shrink-0 disabled:opacity-40"
                >
                  <Sparkles className="w-3.5 h-3.5 text-blue-600" />
                </button>
                {props.generating ? (
                  <button
                    type="button"
                    onClick={props.onStopGeneration}
                    aria-label="Stop"
                    className="h-8 w-8 rounded-md bg-red-600 text-white inline-flex items-center justify-center shrink-0"
                  >
                    <Square className="w-3.5 h-3.5" />
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!props.promptInput.trim() || props.canModifyFiles === false}
                    aria-label="Send"
                    className="h-8 w-8 rounded-md bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 inline-flex items-center justify-center shrink-0 disabled:opacity-40"
                  >
                    <Send className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </form>
          </section>
        )}

        {/* RIGHT PANEL: Preview or Code */}
        {fullscreenPane !== 'left' && (
          <section
            aria-label="Landscape Preview Panel"
            className="flex-1 flex flex-col min-w-0 bg-zinc-100 dark:bg-zinc-900 min-h-0"
          >
            <div className="h-8 px-2.5 border-b border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 flex items-center justify-between shrink-0">
              <span className="text-[10px] font-mono text-zinc-500 truncate">
                {rightMode === 'preview' ? `/${props.previewPage}` : props.activeFile?.path || 'Code'}
              </span>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={props.onRefreshPreview}
                  aria-label="Refresh preview"
                  className="p-1 rounded hover:bg-zinc-100 dark:hover:bg-zinc-900 text-zinc-500"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={props.onOpenPreviewNewTab}
                  aria-label="Open preview tab"
                  className="p-1 rounded hover:bg-zinc-100 dark:hover:bg-zinc-900 text-zinc-500"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setFullscreenPane((p) => (p === 'right' ? null : 'right'))}
                  aria-label={fullscreenPane === 'right' ? 'Exit preview fullscreen' : 'Fullscreen preview panel'}
                  className="p-1 rounded hover:bg-zinc-100 dark:hover:bg-zinc-900 text-zinc-500"
                >
                  {fullscreenPane === 'right' ? (
                    <Minimize2 className="w-3.5 h-3.5" />
                  ) : (
                    <Maximize2 className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0 flex items-center justify-center p-2.5 bg-zinc-100/90 dark:bg-zinc-900 overflow-auto">
              {rightMode === 'preview' ? (
                <div
                  className={
                    fullscreenPane === 'right'
                      ? 'w-full h-full bg-white rounded-lg border border-zinc-200 dark:border-zinc-800 overflow-hidden shadow-sm'
                      : 'w-full max-w-[min(100%,460px)] h-full bg-white rounded-lg border border-zinc-200 dark:border-zinc-800 overflow-hidden shadow-sm'
                  }
                >
                  <iframe
                    key={`land-${props.previewPage}-${props.previewNonce}`}
                    title="CraftSite Landscape Preview"
                    srcDoc={props.previewHtml}
                    sandbox="allow-scripts allow-forms allow-modals"
                    className="w-full h-full border-0"
                  />
                </div>
              ) : props.activeFile ? (
                <div className="w-full h-full bg-white dark:bg-zinc-950 rounded-lg border border-zinc-200 dark:border-zinc-800 overflow-hidden">
                  <Suspense fallback={<div className="p-4 text-xs text-zinc-500">Loading editor…</div>}>
                    <MonacoEditor
                      height="100%"
                      language={inferMonacoLanguage(props.activeFile.path)}
                      theme={props.theme === 'dark' ? 'vs-dark' : 'vs'}
                      value={props.editorValue}
                      onChange={(val) => {
                        if (!canEditCode || !props.activeFile) return;
                        props.onEditDraft(props.activeFile.path, val ?? '');
                      }}
                      options={{
                        readOnly: !canEditCode,
                        minimap: { enabled: false },
                        fontSize: 12,
                        automaticLayout: true,
                      }}
                    />
                  </Suspense>
                </div>
              ) : (
                <div className="p-4 text-xs text-zinc-500">Open Files to select a file.</div>
              )}
            </div>

            {rightMode === 'preview' && (
              <PreviewConsoleBar
                entries={props.consoleEntries}
                diagnostics={props.diagnostics}
                expanded={isConsoleExpanded}
                onToggleExpand={handleToggleConsole}
                onClear={props.onClearConsole || (() => {})}
                onRecheckBuild={props.onRecheckBuild}
                onOpenFile={(filePath) => {
                  props.onOpenFile?.(filePath);
                  setRightMode('code');
                }}
                onFixWithAi={props.onFixConsoleWithAi}
                generating={props.generating}
              />
            )}
          </section>
        )}
      </div>

      {/* Landscape Quick Settings Modal */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3">
          <div className="w-full max-w-md rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-4 space-y-3 text-xs max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-bold">Model, Stack &amp; Power</h2>
              <button type="button" onClick={() => setDrawerOpen(false)} aria-label="Close">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-medium text-zinc-500 mb-1">Provider</label>
                <select
                  value={props.activeConnection ? `conn:${props.activeConnection.id}` : `prov:${props.providerId}`}
                  onChange={(e) => props.onSelectProviderOrConnection(e.target.value)}
                  className="w-full h-9 px-2 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs"
                >
                  {props.connections.map((c) => (
                    <option key={c.id} value={`conn:${c.id}`}>{c.name}</option>
                  ))}
                  {props.permittedCatalogue.map((t) => (
                    <option key={t.id} value={`prov:${t.id}`}>{t.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-zinc-500 mb-1">Model</label>
                <select
                  value={props.selectedModel}
                  onChange={(e) => props.onSelectModel(e.target.value)}
                  className="w-full h-9 px-2 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs font-mono"
                >
                  {props.availableModels.map((m) => (
                    <option key={m.id} value={m.id} disabled={m.isCompatibleForCodeGen === false}>
                      {m.id}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-zinc-500 mb-1">Website Stack</label>
              <select
                value={props.targetStack}
                onChange={(e) => props.onSetTargetStack(e.target.value as WebsiteStackPreset)}
                className="w-full h-9 px-2 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs"
              >
                {WEBSITE_STACK_PRESETS.map((s) => (
                  <option key={s.id} value={s.id}>{s.label}</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {(['fast', 'balanced', 'high', 'max'] as const).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => props.onSetPowerLevel(lvl)}
                  className={`h-8 rounded border font-semibold capitalize ${
                    props.powerLevel === lvl
                      ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950'
                      : 'border-zinc-200 dark:border-zinc-800'
                  }`}
                >
                  {lvl}
                </button>
              ))}
            </div>
            {(props.onOpenTeam || props.onOpenDrive || props.onOpenGitHub) && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-zinc-200 dark:border-zinc-800">
                {props.onOpenTeam && (
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      props.onOpenTeam?.();
                    }}
                    className="h-7 px-2.5 rounded border border-zinc-200 dark:border-zinc-800 font-semibold"
                  >
                    Team &amp; Share
                  </button>
                )}
                {props.onOpenDrive && (
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      props.onOpenDrive?.();
                    }}
                    className="h-7 px-2.5 rounded border border-zinc-200 dark:border-zinc-800 font-semibold"
                  >
                    Google Drive
                  </button>
                )}
                {props.onOpenGitHub && (
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      props.onOpenGitHub?.();
                    }}
                    className="h-7 px-2.5 rounded border border-zinc-200 dark:border-zinc-800 font-semibold"
                  >
                    GitHub
                  </button>
                )}
              </div>
            )}
            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={() => {
                  setDrawerOpen(false);
                  props.onOpenKeyModal();
                }}
                className="inline-flex items-center gap-1 text-blue-600 font-semibold"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>API Key</span>
              </button>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="h-8 px-4 rounded bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
