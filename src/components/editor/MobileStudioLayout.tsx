import React, { lazy, Suspense, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  Brain,
  Code2,
  ExternalLink,
  FolderGit2,
  FolderOpen,
  FolderPlus,
  Globe,
  HardDrive,
  HelpCircle,
  History,
  KeyRound,
  Layers,
  Maximize2,
  MessageSquare,
  Minimize2,
  Monitor,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  Settings,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Square,
  Tablet,
  Upload,
  Users,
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
  ManifestItem,
  ModelPowerLevel,
  PlanLimits,
  ProjectFile,
  ProjectSummary,
  ProviderTemplateRecord,
  SuggestedImprovement,
} from '../../types/craftsite';
import {
  parseStreamingBuildActivity,
  type LiveBuildStep,
} from '../../utils/streamActivityParser';
import { formatCategoryBadge } from '../../utils/errorClassifier';
import { buildStorageQuotaSummary, formatBytes } from '../../utils/quotaEngine';
import { inferMonacoLanguage } from '../../utils/pathValidation';
import { BuildActivityCard } from './BuildActivityCard';
import { ClarificationCard } from './ClarificationCard';
import { FileTreeExplorer } from './FileTreeExplorer';
import { StorageQuotaMeter } from './StorageQuotaMeter';
import { PreviewConsoleBar, type PreviewConsoleEntry } from './PreviewConsoleBar';
import { WEBSITE_STACK_PRESETS } from '../../constants/stackTemplates';
import type { WebsiteStackPreset } from '../../utils/modelOptimization';

const MonacoEditor = lazy(() => import('@monaco-editor/react'));

export type MobileStudioTab = 'chat' | 'preview' | 'files' | 'settings';

interface MobileStudioLayoutProps {
  project: ProjectSummary;
  files: ProjectFile[];
  limits: PlanLimits;
  isPremium: boolean;
  canEditCode?: boolean;
  canExportZip?: boolean;
  canModifyFiles?: boolean;
  canPublishProject?: boolean;
  showActivityLogs?: boolean;
  theme: 'light' | 'dark';
  editorFontSize?: number;
  editorTabSize?: number;
  editorWordWrap?: boolean;

  // Provider / Model / AI Controls
  providerId: AIProviderId;
  selectedConnectionId: string;
  activeConnection: AIConnectionProfile | null;
  activeDisplayName: string;
  connections: AIConnectionProfile[];
  permittedCatalogue: ProviderTemplateRecord[];
  canUseActiveProvider: { allowed: boolean; reason?: string };
  isOfficialGeminiPath: boolean;
  providerVerified: boolean;
  hasCustomKey: boolean;
  availableModels: AIModelInfo[];
  selectedModel: string;
  selectedModelInfo?: AIModelInfo;
  generationMode: GenerationMode;
  powerLevel: ModelPowerLevel;
  clarificationMode: boolean;
  targetStack: WebsiteStackPreset;

  onSelectProviderOrConnection: (value: string) => void;
  onSelectModel: (modelId: string) => void;
  onSetGenerationMode: (mode: GenerationMode) => void;
  onSetPowerLevel: (power: ModelPowerLevel) => void;
  onSetTargetStack: (stack: WebsiteStackPreset) => void;
  onLoadStarterStack: (stack: Exclude<WebsiteStackPreset, 'auto'>) => void;
  onToggleClarificationMode: () => void;
  onOpenKeyModal: () => void;

  // Chat & Generation
  chats: ChatMessage[];
  promptInput: string;
  generating: boolean;
  streamStatus: string;
  streamText: string;
  streamPhase?: 'connecting' | 'thinking' | 'streaming' | 'saving';
  thoughtChars?: number;
  contextWarning: string | null;
  manifestItems: ManifestItem[];
  runProgress: {
    runId: string;
    operation: string;
    activeFile?: string;
    startedAt: number;
    completedAt?: number;
  } | null;
  aiError: string | null;
  aiErrorDetails: AIErrorDetails | null;
  latestSuggestions: SuggestedImprovement[];
  chatBottomRef: React.RefObject<HTMLDivElement | null>;

  onPromptInputChange: (value: string) => void;
  onGenerateSubmit: (e?: React.FormEvent) => void;
  onSubmitClarificationAnswers: (messageId: string, prompt: string) => void;
  onProceedWithClarificationDefaults: (messageId: string) => void;
  onStopGeneration: () => void;
  onRetryFailedManifest: () => void;
  onOpenEnhancer: () => void;

  // Files & Code
  fileSearch: string;
  selectedFolder: string;
  activeFile: ProjectFile | null;
  activeFilePath: string;
  editorValue: string;
  isFileDirty: boolean;
  savingFile: boolean;
  fileError: string | null;
  onFileSearchChange: (q: string) => void;
  onSelectFolder: (folder: string) => void;
  onOpenFile: (path: string) => void;
  onEditDraft: (path: string, val: string) => void;
  onSaveCurrentFile: () => void;
  onNewFile: (folder: string) => void;
  onNewFolder: (folder: string) => void;
  onRenameOrMove: (entry: ProjectFile) => void;
  onCopyFile: (entry: ProjectFile) => void;
  onDeleteEntry: (entry: ProjectFile) => void;
  onDownloadFile: (entry: ProjectFile) => void;
  onDropMove: (src: string, dest: string) => void;
  onTriggerUploadFiles: () => void;
  onTriggerUploadZip: () => void;
  onExportZip: () => void;

  // Preview, Console & Modals
  previewHtml: string;
  previewPage: string;
  previewNonce: number;
  viewport: 'desktop' | 'tablet' | 'mobile';
  watermarkEnabled: boolean;
  onSetViewport: (v: 'desktop' | 'tablet' | 'mobile') => void;
  onRefreshPreview: () => void;
  onOpenPreviewNewTab: () => void;
  consoleEntries: PreviewConsoleEntry[];
  diagnostics?: {
    errors: DiagnosticIssue[];
    warnings: DiagnosticIssue[];
    problems: DiagnosticIssue[];
    buildStatus: BuildStatusSummary;
  };
  consoleExpanded: boolean;
  onToggleConsoleExpand: () => void;
  onClearConsole: () => void;
  onRecheckBuild?: () => void;
  onFixConsoleWithAi: (errorSummary: string) => void;
  onOpenPublish: () => void;
  onOpenMemory: () => void;
  onOpenHistory: () => void;
  onOpenTeam?: () => void;
  onOpenDrive?: () => void;
  onOpenGitHub?: () => void;
  isDesktopScreen?: boolean;
  onSwitchToDesktopView?: () => void;
}

export function MobileStudioLayout(props: MobileStudioLayoutProps) {
  const [activeTab, setActiveTab] = useState<MobileStudioTab>('chat');
  const [configSheetOpen, setConfigSheetOpen] = useState(false);
  const [mobileInspectingFile, setMobileInspectingFile] = useState(false);
  const [fullscreenPreview, setFullscreenPreview] = useState(false);

  const quota = buildStorageQuotaSummary(props.files, props.limits);
  const canEditCode = props.canEditCode ?? props.isPremium;
  const canExportZip = props.canExportZip ?? props.isPremium;
  const showActivityLogs = props.showActivityLogs ?? true;

  return (
    <div
      data-testid="mobile-portrait-studio"
      className="flex flex-col h-[calc(100dvh-3.5rem)] min-h-[480px] bg-white dark:bg-zinc-950 overflow-hidden"
    >
      {/* Compact Sticky Studio Status Bar */}
      <div className="h-11 px-3 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/90 dark:bg-zinc-900/70 flex items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          onClick={() => setConfigSheetOpen(true)}
          className="inline-flex items-center gap-1.5 min-w-0 px-2.5 h-8 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-[11px] font-medium"
        >
          <SlidersHorizontal className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
          <span className="truncate font-mono max-w-[140px]">
            {props.selectedModel || props.activeDisplayName}
          </span>
          <span className="text-zinc-400">·</span>
          <span className="uppercase text-[10px] font-semibold text-zinc-600 dark:text-zinc-400 shrink-0">
            {props.powerLevel}
          </span>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          {props.isDesktopScreen && props.onSwitchToDesktopView && (
            <button
              type="button"
              onClick={props.onSwitchToDesktopView}
              className="h-8 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-[11px] font-medium"
            >
              Desktop IDE
            </button>
          )}
          <span
            className={`text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded ${
              quota.isOverQuota || quota.isAtOrOverLimit
                ? 'text-red-600 dark:text-red-400 font-semibold'
                : quota.isNearLimit
                  ? 'text-amber-600 dark:text-amber-400 font-semibold'
                  : 'text-zinc-500'
            }`}
          >
            {quota.usagePct}%
          </span>
          <button
            type="button"
            disabled={props.canPublishProject === false}
            onClick={props.onOpenPublish}
            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-[11px] font-semibold disabled:opacity-40"
          >
            <Globe className="w-3 h-3" />
            <span>{props.project.publishedSlug ? 'Republish' : 'Publish'}</span>
          </button>
        </div>
      </div>

      {/* Main Active Tab Canvas */}
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {activeTab === 'chat' && (
          <div className="flex-1 flex flex-col min-h-0">
            <div className="flex-1 overflow-y-auto p-3 space-y-3">
              {props.chats.length === 0 &&
                !props.generating &&
                !props.streamText &&
                props.manifestItems.length === 0 && (
                  <div className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/40 space-y-1.5 text-xs">
                    <p className="font-semibold">CraftSite Mobile Studio</p>
                    <p className="text-zinc-600 dark:text-zinc-400 leading-relaxed">
                      Describe pages, layout updates, or fixes. Toggle Ask Before Building below if you want the AI to clarify requirements first.
                    </p>
                  </div>
                )}

              {props.chats.map((msg) => (
                <div
                  key={msg.id}
                  className={`p-3 rounded-xl border text-xs leading-relaxed space-y-2 ${
                    msg.role === 'user'
                      ? 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 ml-5'
                      : msg.error
                        ? 'border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 mr-2'
                        : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 mr-2'
                  }`}
                >
                  <div className="flex items-center justify-between text-[10px] font-mono text-zinc-500">
                    <span className="truncate">
                      {msg.role === 'user' ? 'You' : `CraftSite · ${msg.model || msg.provider || ''}`}
                    </span>
                    <span className="shrink-0 tabular-nums">
                      {new Date(msg.createdAt).toLocaleTimeString()}
                    </span>
                  </div>
                  <div className="whitespace-pre-wrap break-words">{msg.content}</div>
                  {msg.role === 'assistant' &&
                    msg.clarifications &&
                    msg.clarifications.length > 0 && (
                      <ClarificationCard
                        questions={msg.clarifications}
                        answered={msg.clarificationAnswered}
                        disabled={props.generating}
                        onSubmitAnswers={(ans) =>
                          props.onSubmitClarificationAnswers(msg.id, ans)
                        }
                        onProceedWithDefaults={() =>
                          props.onProceedWithClarificationDefaults(msg.id)
                        }
                      />
                    )}
                  {msg.role === 'assistant' &&
                    msg.buildSteps &&
                    msg.buildSteps.length > 0 && (
                      <BuildActivityCard
                        steps={msg.buildSteps}
                        model={msg.model}
                        powerLevel={msg.powerLevel}
                        isLive={false}
                      />
                    )}
                </div>
              ))}

              {!props.generating && props.latestSuggestions.length > 0 && (
                <div className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 space-y-2">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    Suggested Next Steps
                  </p>
                  {props.latestSuggestions.map((sug, i) => (
                    <div
                      key={`${sug.title}-${i}`}
                      className="p-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="font-medium truncate">{sug.title}</span>
                      <button
                        type="button"
                        onClick={() => props.onPromptInputChange(sug.instruction)}
                        className="shrink-0 px-2.5 min-h-[34px] rounded-md bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-[11px] font-semibold"
                      >
                        Apply
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {props.manifestItems.length > 0 && (
                <div className="space-y-2">
                  <BuildActivityCard
                    isLive={props.generating}
                    phase={props.generating ? 'writing' : 'completed'}
                    activeStepLabel={
                      props.generating
                        ? `Writing files (${props.manifestItems.filter((m) => m.status === 'completed').length}/${props.manifestItems.length})`
                        : undefined
                    }
                    model={props.selectedModel}
                    powerLevel={props.powerLevel}
                    startedAt={props.runProgress?.startedAt}
                    completedAt={props.runProgress?.completedAt}
                    steps={props.manifestItems.map((m, idx): LiveBuildStep => ({
                      id: `mob-man-${idx}-${m.path}`,
                      op: 'write_file',
                      actionLabel:
                        m.status === 'completed'
                          ? 'Written file'
                          : m.status === 'error'
                            ? 'Failed file'
                            : m.status === 'generating'
                              ? 'Writing file'
                              : 'Queued file',
                      path: m.path,
                      status:
                        m.status === 'completed'
                          ? 'completed'
                          : m.status === 'error'
                            ? 'error'
                            : m.status === 'generating'
                              ? 'in_progress'
                              : 'checking',
                      detail: m.error || m.purpose,
                    }))}
                  />
                  {props.manifestItems.some((m) => m.status === 'error' || m.status === 'pending') &&
                    !props.generating && (
                      <button
                        type="button"
                        onClick={props.onRetryFailedManifest}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Resume Failed Files</span>
                      </button>
                    )}
                </div>
              )}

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
                      activeStepLabel={
                        activity.activeStepLabel || props.runProgress?.operation
                      }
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

            {/* Mobile Composer */}
            <form
              onSubmit={props.onGenerateSubmit}
              className="p-3 border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 space-y-2 shrink-0"
            >
              {props.contextWarning && (
                <div className="p-2 rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30 text-[11px] text-amber-800 dark:text-amber-300">
                  {props.contextWarning}
                </div>
              )}

              {props.aiError && (
                <div
                  role="alert"
                  className="p-2 rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-[11px] text-red-700 dark:text-red-300 space-y-1.5"
                >
                  <div className="flex items-start gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      {props.aiErrorDetails && (
                        <span className="font-mono font-semibold uppercase mr-1">
                          [{formatCategoryBadge(props.aiErrorDetails.category)}]
                        </span>
                      )}
                      <span>{props.aiError}</span>
                    </div>
                  </div>
                  {props.aiErrorDetails?.recoverableWithNewKey && (
                    <button
                      type="button"
                      onClick={props.onOpenKeyModal}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold"
                    >
                      <KeyRound className="w-3 h-3" />
                      <span>Replace Key</span>
                    </button>
                  )}
                </div>
              )}

              {props.streamStatus && (
                <p className="text-[10px] font-mono text-zinc-500 truncate">
                  {props.streamStatus}
                </p>
              )}

              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  role="switch"
                  aria-checked={props.clarificationMode}
                  onClick={props.onToggleClarificationMode}
                  className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border text-[11px] font-medium transition-colors ${
                    props.clarificationMode
                      ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300'
                      : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  <HelpCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>Ask Before Building</span>
                </button>

                <button
                  type="button"
                  disabled={!props.promptInput.trim() || props.generating}
                  onClick={props.onOpenEnhancer}
                  className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-[11px] font-semibold disabled:opacity-40"
                >
                  <Sparkles className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  <span>Enhance</span>
                </button>
              </div>

              <div className="flex items-end gap-2">
                <textarea
                  rows={2}
                  value={props.promptInput}
                  onChange={(e) => props.onPromptInputChange(e.target.value)}
                  placeholder="Describe pages, design, or changes…"
                  aria-label="Mobile website builder prompt"
                  className="flex-1 resize-none rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                {props.generating ? (
                  <button
                    type="button"
                    onClick={props.onStopGeneration}
                    aria-label="Stop generation"
                    className="min-h-[44px] min-w-[44px] px-3 rounded-lg bg-red-600 text-white inline-flex items-center justify-center shrink-0"
                  >
                    <Square className="w-4 h-4" />
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!props.promptInput.trim() || props.canModifyFiles === false}
                    aria-label="Generate website"
                    className="min-h-[44px] min-w-[44px] px-3 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 inline-flex items-center justify-center shrink-0 disabled:opacity-40"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                )}
              </div>
            </form>
          </div>
        )}

        {activeTab === 'preview' && (
          <div
            className={`flex-1 flex flex-col min-h-0 ${
              fullscreenPreview ? 'fixed inset-0 z-50 bg-white dark:bg-zinc-950' : ''
            }`}
          >
            <div className="h-11 px-3 border-b border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 flex items-center justify-between gap-2 shrink-0">
              <span className="text-[11px] font-mono text-zinc-500 truncate">
                /{props.previewPage} · {props.watermarkEnabled ? 'Watermark On' : 'Watermark Off'}
              </span>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => props.onSetViewport('mobile')}
                  aria-label="Mobile preview"
                  className={`p-1.5 rounded border ${
                    props.viewport === 'mobile'
                      ? 'border-zinc-950 dark:border-white bg-zinc-100 dark:bg-zinc-900'
                      : 'border-transparent text-zinc-500'
                  }`}
                >
                  <Smartphone className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => props.onSetViewport('tablet')}
                  aria-label="Tablet preview"
                  className={`p-1.5 rounded border ${
                    props.viewport === 'tablet'
                      ? 'border-zinc-950 dark:border-white bg-zinc-100 dark:bg-zinc-900'
                      : 'border-transparent text-zinc-500'
                  }`}
                >
                  <Tablet className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => props.onSetViewport('desktop')}
                  aria-label="Desktop preview"
                  className={`p-1.5 rounded border ${
                    props.viewport === 'desktop'
                      ? 'border-zinc-950 dark:border-white bg-zinc-100 dark:bg-zinc-900'
                      : 'border-transparent text-zinc-500'
                  }`}
                >
                  <Monitor className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={props.onRefreshPreview}
                  aria-label="Refresh preview"
                  className="p-1.5 rounded text-zinc-600 dark:text-zinc-400"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={props.onOpenPreviewNewTab}
                  aria-label="Open preview in new tab"
                  className="p-1.5 rounded text-zinc-600 dark:text-zinc-400"
                >
                  <ExternalLink className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setFullscreenPreview((v) => !v)}
                  aria-label={fullscreenPreview ? 'Exit fullscreen preview' : 'Fullscreen preview'}
                  className="p-1.5 rounded text-zinc-600 dark:text-zinc-400"
                >
                  {fullscreenPreview ? (
                    <Minimize2 className="w-4 h-4" />
                  ) : (
                    <Maximize2 className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <div className="flex-1 p-2 bg-zinc-100 dark:bg-zinc-900 overflow-auto flex justify-center">
              <div
                style={{
                  width:
                    props.viewport === 'desktop'
                      ? '100%'
                      : props.viewport === 'tablet'
                        ? '768px'
                        : '100%',
                  maxWidth: props.viewport === 'mobile' ? '400px' : '100%',
                }}
                className="h-full bg-white border border-zinc-200 dark:border-zinc-800 rounded-lg overflow-hidden"
              >
                <iframe
                  key={`mob-${props.previewPage}-${props.previewNonce}`}
                  title="CraftSite Mobile Live Preview"
                  srcDoc={props.previewHtml}
                  sandbox="allow-scripts allow-forms allow-modals"
                  className="w-full h-full border-0"
                />
              </div>
            </div>

            <PreviewConsoleBar
              entries={props.consoleEntries}
              diagnostics={props.diagnostics}
              expanded={props.consoleExpanded}
              onToggleExpand={props.onToggleConsoleExpand}
              onClear={props.onClearConsole}
              onRecheckBuild={props.onRecheckBuild}
              onOpenFile={(filePath) => {
                props.onOpenFile(filePath);
                setFullscreenPreview(false);
                setActiveTab('files');
                setMobileInspectingFile(true);
              }}
              onFixWithAi={(summary) => {
                props.onFixConsoleWithAi(summary);
                setFullscreenPreview(false);
                setActiveTab('chat');
              }}
              generating={props.generating}
            />
          </div>
        )}

        {activeTab === 'files' && (
          <div className="flex-1 flex flex-col min-h-0">
            {mobileInspectingFile && props.activeFile ? (
              <div className="flex-1 flex flex-col min-h-0">
                <div className="h-11 px-3 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setMobileInspectingFile(false)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-200 min-h-[36px]"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    <span>Files</span>
                  </button>
                  <span className="font-mono text-xs truncate text-zinc-600 dark:text-zinc-300">
                    {props.activeFile.path}
                  </span>
                  {props.isFileDirty && canEditCode ? (
                    <button
                      type="button"
                      disabled={props.savingFile}
                      onClick={props.onSaveCurrentFile}
                      className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold shrink-0"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{props.savingFile ? 'Saving…' : 'Save'}</span>
                    </button>
                  ) : (
                    <span className="text-[10px] font-mono text-zinc-400 shrink-0">
                      {canEditCode ? 'Editable' : 'Read-Only'}
                    </span>
                  )}
                </div>

                <div className="flex-1 min-h-0">
                  {props.activeFile.encoding === 'base64' ? (
                    <div className="h-full flex flex-col items-center justify-center p-6 space-y-2 text-xs">
                      <p className="font-mono font-semibold">{props.activeFile.path}</p>
                      <p className="text-zinc-500 tabular-nums">
                        {props.activeFile.mimeType} · {formatBytes(props.activeFile.originalSize)}
                      </p>
                      {props.activeFile.mimeType.startsWith('image/') && (
                        <img
                          src={`data:${props.activeFile.mimeType};base64,${props.activeFile.content}`}
                          alt={props.activeFile.name}
                          className="max-w-full max-h-56 rounded-lg border border-zinc-200 dark:border-zinc-800"
                        />
                      )}
                    </div>
                  ) : (
                    <Suspense
                      fallback={
                        <div className="p-6 text-xs text-zinc-500">
                          Loading Code Editor…
                        </div>
                      }
                    >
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
                          fontSize: props.editorFontSize || 12,
                          tabSize: props.editorTabSize || 2,
                          wordWrap: props.editorWordWrap === false ? 'off' : 'on',
                          automaticLayout: true,
                          scrollBeyondLastLine: false,
                        }}
                      />
                    </Suspense>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex-1 flex flex-col min-h-0">
                <div className="p-2.5 border-b border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => props.onNewFile(props.selectedFolder)}
                    className="inline-flex items-center gap-1 h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>File</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => props.onNewFolder(props.selectedFolder)}
                    className="inline-flex items-center gap-1 h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium"
                  >
                    <FolderPlus className="w-3.5 h-3.5" />
                    <span>Folder</span>
                  </button>
                  <button
                    type="button"
                    onClick={props.onTriggerUploadFiles}
                    className="inline-flex items-center gap-1 h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload</span>
                  </button>
                  <button
                    type="button"
                    onClick={props.onTriggerUploadZip}
                    className="inline-flex items-center gap-1 h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium"
                  >
                    <Archive className="w-3.5 h-3.5" />
                    <span>ZIP</span>
                  </button>
                </div>

                {props.fileError && (
                  <div className="p-2.5 bg-red-50 dark:bg-red-950/40 border-b border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                    {props.fileError}
                  </div>
                )}

                <FileTreeExplorer
                  files={props.files}
                  activeFilePath={props.activeFilePath}
                  selectedFolder={props.selectedFolder}
                  searchQuery={props.fileSearch}
                  onSearchChange={props.onFileSearchChange}
                  onSelectFolder={props.onSelectFolder}
                  onOpenFile={(path) => {
                    props.onOpenFile(path);
                    setMobileInspectingFile(true);
                  }}
                  onNewFile={props.onNewFile}
                  onNewFolder={props.onNewFolder}
                  onRenameOrMove={props.onRenameOrMove}
                  onCopyFile={props.onCopyFile}
                  onDeleteEntry={props.onDeleteEntry}
                  onDownloadFile={props.onDownloadFile}
                  onDropMove={props.onDropMove}
                />

                <StorageQuotaMeter
                  files={props.files}
                  limits={props.limits}
                  variant="compact"
                  onInspectFile={(path) => {
                    props.onOpenFile(path);
                    setMobileInspectingFile(true);
                  }}
                />
              </div>
            )}
          </div>
        )}

        {activeTab === 'settings' && (
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            <StorageQuotaMeter
              files={props.files}
              limits={props.limits}
              variant="full"
              onInspectFile={(path) => {
                props.onOpenFile(path);
                setActiveTab('files');
                setMobileInspectingFile(true);
              }}
            />

            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-4 space-y-3">
              <h3 className="font-display text-sm font-semibold">Studio Actions</h3>
              <div className="grid grid-cols-1 gap-2">
                <button
                  type="button"
                  onClick={() => setConfigSheetOpen(true)}
                  className="min-h-[44px] px-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 flex items-center justify-between text-xs font-medium"
                >
                  <span className="inline-flex items-center gap-2">
                    <SlidersHorizontal className="w-4 h-4 text-blue-600" />
                    <span>AI Model, Power &amp; Keys</span>
                  </span>
                  <span className="font-mono text-[11px] text-zinc-500 truncate max-w-[140px]">
                    {props.selectedModel || 'Configure'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={props.onOpenMemory}
                  className="min-h-[44px] px-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 flex items-center gap-2 text-xs font-medium"
                >
                  <Brain className="w-4 h-4" />
                  <span>Project Memory</span>
                </button>

                <button
                  type="button"
                  onClick={props.onOpenHistory}
                  className="min-h-[44px] px-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 flex items-center gap-2 text-xs font-medium"
                >
                  <History className="w-4 h-4" />
                  <span>Version &amp; Operation History</span>
                </button>

                {props.onOpenTeam && (
                  <button
                    type="button"
                    onClick={props.onOpenTeam}
                    className="min-h-[44px] px-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 flex items-center gap-2 text-xs font-medium"
                  >
                    <Users className="w-4 h-4 text-blue-600" />
                    <span>Team Collaboration</span>
                  </button>
                )}

                {props.onOpenDrive && (
                  <button
                    type="button"
                    onClick={props.onOpenDrive}
                    className="min-h-[44px] px-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 flex items-center gap-2 text-xs font-medium"
                  >
                    <HardDrive className="w-4 h-4" />
                    <span>Google Drive Backup &amp; Sync</span>
                  </button>
                )}

                {props.onOpenGitHub && (
                  <button
                    type="button"
                    onClick={props.onOpenGitHub}
                    className="min-h-[44px] px-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 flex items-center gap-2 text-xs font-medium"
                  >
                    <FolderGit2 className="w-4 h-4" />
                    <span>GitHub Repository Sync</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={props.onExportZip}
                  className="min-h-[44px] px-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 flex items-center justify-between text-xs font-medium"
                >
                  <span className="inline-flex items-center gap-2">
                    <Archive className="w-4 h-4" />
                    <span>Export Source ZIP</span>
                  </span>
                  {!canExportZip && (
                    <span className="text-[10px] font-mono text-zinc-500">Restricted</span>
                  )}
                </button>

                <Link
                  to={`/projects/${props.project.id}/settings`}
                  className="min-h-[44px] px-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 flex items-center justify-between text-xs font-medium"
                >
                  <span className="inline-flex items-center gap-2">
                    <Settings className="w-4 h-4" />
                    <span>Project Settings &amp; Watermark</span>
                  </span>
                  <span className="text-[11px] font-mono text-zinc-500">
                    {props.watermarkEnabled ? 'Watermark On' : 'Watermark Off'}
                  </span>
                </Link>

                <Link
                  to="/settings/api-keys"
                  className="min-h-[44px] px-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 flex items-center gap-2 text-xs font-medium"
                >
                  <KeyRound className="w-4 h-4" />
                  <span>Manage All AI Providers &amp; Keys</span>
                </Link>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Thumb Navigation Bar (>=44px touch targets) */}
      <nav
        aria-label="Mobile Studio navigation"
        className="h-14 border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 grid grid-cols-4 shrink-0"
      >
        {(
          [
            { id: 'chat', label: 'AI Chat', icon: MessageSquare },
            { id: 'preview', label: 'Preview', icon: Play },
            { id: 'files', label: 'Files', icon: FolderOpen },
            { id: 'settings', label: 'Studio', icon: Settings },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveTab(item.id);
                if (item.id !== 'files') setMobileInspectingFile(false);
              }}
              aria-current={active ? 'page' : undefined}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
                active
                  ? 'text-blue-600 dark:text-blue-400 font-semibold'
                  : 'text-zinc-500 dark:text-zinc-400'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Bottom Sheet AI Config Drawer */}
      {configSheetOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50">
          <div className="w-full max-w-lg rounded-t-2xl border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-5 space-y-4 max-h-[85vh] overflow-y-auto text-xs">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-bold">
                AI Model &amp; Generation Settings
              </h2>
              <button
                type="button"
                onClick={() => setConfigSheetOpen(false)}
                aria-label="Close AI settings"
                className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="mob-ai-provider" className="font-medium text-zinc-600 dark:text-zinc-400">
                  Connection / Provider
                </label>
                <Link
                  to="/settings/api-keys"
                  className="text-[11px] font-semibold text-blue-600 dark:text-blue-400"
                >
                  Manage Keys →
                </Link>
              </div>
              <select
                id="mob-ai-provider"
                value={
                  props.activeConnection
                    ? `conn:${props.activeConnection.id}`
                    : `prov:${props.providerId}`
                }
                onChange={(e) => props.onSelectProviderOrConnection(e.target.value)}
                className="w-full h-11 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs"
              >
                {props.connections.length > 0 && (
                  <optgroup label="My AI Connections">
                    {props.connections.map((conn) => (
                      <option key={conn.id} value={`conn:${conn.id}`}>
                        {conn.name} · {conn.providerName}
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label="Platform Providers">
                  {props.permittedCatalogue.map((tpl) => (
                    <option key={tpl.id} value={`prov:${tpl.id}`}>
                      {tpl.name}
                    </option>
                  ))}
                </optgroup>
              </select>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="mob-ai-model" className="font-medium text-zinc-600 dark:text-zinc-400">
                  Model
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setConfigSheetOpen(false);
                    props.onOpenKeyModal();
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 dark:text-blue-400"
                >
                  <KeyRound className="w-3 h-3" />
                  <span>
                    {props.isOfficialGeminiPath && props.hasCustomKey
                      ? 'Custom Key'
                      : props.providerVerified
                        ? 'Change Key'
                        : 'Set Key'}
                  </span>
                </button>
              </div>
              {props.providerVerified && props.availableModels.length > 0 ? (
                <select
                  id="mob-ai-model"
                  value={props.selectedModel}
                  onChange={(e) => props.onSelectModel(e.target.value)}
                  className="w-full h-11 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs font-mono"
                >
                  {props.availableModels.map((m) => (
                    <option
                      key={m.id}
                      value={m.id}
                      disabled={m.isCompatibleForCodeGen === false}
                    >
                      {m.isCompatibleForCodeGen === false ? `[Incompatible] ${m.id}` : m.id}
                    </option>
                  ))}
                </select>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setConfigSheetOpen(false);
                    props.onOpenKeyModal();
                  }}
                  className="w-full h-11 rounded-lg border border-zinc-300 dark:border-zinc-700 font-semibold text-blue-600 dark:text-blue-400"
                >
                  Configure API Key →
                </button>
              )}
            </div>

            {!props.canUseActiveProvider.allowed && (
              <p className="p-2.5 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300">
                {props.canUseActiveProvider.reason}
              </p>
            )}

            <div className="space-y-1.5">
              <span className="block font-medium text-zinc-600 dark:text-zinc-400">
                Generation Mode
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => props.onSetGenerationMode('stream')}
                  className={`min-h-[42px] rounded-lg border font-semibold ${
                    props.generationMode === 'stream'
                      ? 'border-zinc-950 bg-zinc-950 text-white dark:border-white dark:bg-white dark:text-zinc-950'
                      : 'border-zinc-200 dark:border-zinc-800'
                  }`}
                >
                  Live Stream
                </button>
                <button
                  type="button"
                  onClick={() => props.onSetGenerationMode('file-by-file')}
                  className={`min-h-[42px] rounded-lg border font-semibold ${
                    props.generationMode === 'file-by-file'
                      ? 'border-zinc-950 bg-zinc-950 text-white dark:border-white dark:bg-white dark:text-zinc-950'
                      : 'border-zinc-200 dark:border-zinc-800'
                  }`}
                >
                  File-by-File
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="block font-medium text-zinc-600 dark:text-zinc-400">
                Model Power
              </span>
              <div className="grid grid-cols-4 gap-1.5">
                {(['fast', 'balanced', 'high', 'max'] as const).map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => props.onSetPowerLevel(opt)}
                    className={`min-h-[40px] rounded-lg border font-semibold capitalize ${
                      props.powerLevel === opt
                        ? 'border-zinc-950 bg-zinc-950 text-white dark:border-white dark:bg-white dark:text-zinc-950'
                        : 'border-zinc-200 dark:border-zinc-800'
                    }`}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="mob-target-stack"
                className="flex items-center gap-1.5 font-medium text-zinc-600 dark:text-zinc-400"
              >
                <Layers className="w-3.5 h-3.5 text-blue-600" />
                <span>Website Architecture / Stack</span>
              </label>
              <select
                id="mob-target-stack"
                value={props.targetStack}
                onChange={(e) => props.onSetTargetStack(e.target.value as WebsiteStackPreset)}
                className="w-full h-11 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs"
              >
                {WEBSITE_STACK_PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.label}
                  </option>
                ))}
              </select>
              {props.targetStack !== 'auto' && (
                <button
                  type="button"
                  onClick={() => {
                    props.onLoadStarterStack(
                      props.targetStack as Exclude<WebsiteStackPreset, 'auto'>
                    );
                    setConfigSheetOpen(false);
                  }}
                  className="w-full h-9 rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300 font-semibold"
                >
                  Load {WEBSITE_STACK_PRESETS.find((s) => s.id === props.targetStack)?.shortLabel} Starter Files
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setConfigSheetOpen(false)}
              className="w-full min-h-[44px] rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
