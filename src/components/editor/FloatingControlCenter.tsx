import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Archive,
  ArrowDown,
  ArrowUp,
  Bell,
  Brain,
  Check,
  CheckCircle2,
  Code2,
  Columns2,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileCode2,
  FolderGit2,
  FolderOpen,
  Globe,
  HardDrive,
  HelpCircle,
  History,
  KeyRound,
  Layers,
  LayoutTemplate,
  Maximize2,
  Minimize2,
  Monitor,
  Moon,
  Pin,
  PinOff,
  Play,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Save,
  Search,
  Settings,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Square,
  Sun,
  Tablet,
  Trash2,
  Users,
  Volume2,
  Wand2,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import type {
  AIConnectionProfile,
  AIModelInfo,
  AIProviderId,
  DevelopmentFocusMode,
  FloatingControlCenterPrefs,
  FloatingTriggerPlacement,
  GenerationMode,
  ManifestItem,
  ModelPowerLevel,
  PlanFeatures,
  PlanLimits,
  ProjectFile,
  ProjectSummary,
  ProviderTemplateRecord,
  SoundPresetId,
  StorageQuotaSummary,
  TargetStackPreset,
  WorkspaceLayoutMode,
} from '../../types/craftsite';
import {
  CONTROL_ACTION_REGISTRY,
  CONTROL_CENTER_CATEGORIES,
  DEVELOPMENT_FOCUS_PRESETS,
  TARGET_STACK_PRESETS,
  clampFloatingTriggerPosition,
  filterControlActions,
  getContextAwareSuggestions,
  resolveFloatingTriggerCoords,
  type ControlCenterCategoryId,
} from '../../utils/floatingControlConfig';
import { formatBytes } from '../../utils/quotaEngine';
import { playCompletionChime } from '../../utils/sound';
import type { PreviewConsoleEntry } from './PreviewConsoleBar';

export interface FloatingControlCenterProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  effectiveLayout:
    | 'desktop-landscape'
    | 'desktop-portrait'
    | 'mobile-portrait'
    | 'mobile-landscape'
    | 'desktop'
    | 'tablet';
  prefs: Required<FloatingControlCenterPrefs>;
  onUpdatePrefs: (next: FloatingControlCenterPrefs) => void;
  onResetPrefs: () => void;

  // Project & Quota & Plans
  project: ProjectSummary;
  files: ProjectFile[];
  limits: PlanLimits;
  planFeatures: PlanFeatures;
  quotaSummary: StorageQuotaSummary;
  onRenameProject: (newName: string) => Promise<void>;
  onDeleteProject: () => Promise<void>;
  onSaveCheckpointInline: (summary: string) => Promise<void>;
  onOpenFilesDrawer: () => void;
  onOpenMemory: () => void;
  onOpenHistory: () => void;
  onExportZip: () => void;
  onOpenPublish: () => void;
  onOpenTeam?: () => void;
  onOpenDrive?: () => void;
  onOpenGitHub?: () => void;
  projectRole?: 'owner' | 'editor' | 'viewer' | 'none';
  canModifyFiles?: boolean;
  canPublishProject?: boolean;

  // AI Provider & Model
  providerId: AIProviderId;
  activeConnection: AIConnectionProfile | null;
  activeDisplayName: string;
  connections: AIConnectionProfile[];
  permittedCatalogue: ProviderTemplateRecord[];
  availableModels: AIModelInfo[];
  selectedModel: string;
  providerVerified: boolean;
  canUseActiveProvider: { allowed: boolean; reason?: string };
  onSelectProviderOrConnection: (val: string) => void;
  onSelectModel: (modelId: string) => void;
  onRefreshModels: () => Promise<void>;
  onOpenKeyModal: () => void;

  // Generation Controls
  generationMode: GenerationMode;
  onSetGenerationMode: (mode: GenerationMode) => void;
  powerLevel: ModelPowerLevel;
  onSetPowerLevel: (power: ModelPowerLevel) => void;
  temperatureOverride?: number;
  maxTokensOverride?: number;
  onSetTemperatureOverride: (temp: number | undefined) => void;
  onSetMaxTokensOverride: (tokens: number | undefined) => void;
  autoPreviewEnabled: boolean;
  onToggleAutoPreview: () => void;
  clarificationMode: boolean;
  onToggleClarificationMode: () => void;
  showActivityLogs: boolean;
  onToggleShowActivityLogs: () => void;
  generating: boolean;
  manifestItems: ManifestItem[];
  onStopGeneration: () => void;
  onRetryFailedManifest: () => void;
  onContinueGeneration: () => void;

  // Development Mode & Stack
  targetStack: TargetStackPreset;
  onSetTargetStack: (stack: TargetStackPreset) => void;
  devFocus: DevelopmentFocusMode;
  onSetDevFocus: (focus: DevelopmentFocusMode) => void;

  // Workspace Layout & Preview
  rightTab: 'preview' | 'split' | 'code';
  onSetRightTab: (tab: 'preview' | 'split' | 'code') => void;
  fullscreenPane: 'left' | 'right' | null;
  onSetFullscreenPane: (pane: 'left' | 'right' | null) => void;
  workspaceViewMode: WorkspaceLayoutMode;
  onSetWorkspaceViewMode: (mode: WorkspaceLayoutMode) => void;
  viewport: 'desktop' | 'tablet' | 'mobile';
  onSetViewport: (vp: 'desktop' | 'tablet' | 'mobile') => void;
  previewOrientation: 'portrait' | 'landscape';
  onSetPreviewOrientation: (o: 'portrait' | 'landscape') => void;
  previewZoom: 75 | 100 | 125;
  onSetPreviewZoom: (z: 75 | 100 | 125) => void;
  onRefreshPreview: () => void;
  onOpenPreviewNewTab: () => void;

  // Code Editor Controls
  activeFilePath: string;
  isFileDirty: boolean;
  savingFile: boolean;
  onSaveCurrentFile: () => void;
  editorFontSize: number;
  editorTabSize: number;
  editorWordWrap: boolean;
  onUpdateEditorPrefs: (patch: {
    editorFontSize?: number;
    editorTabSize?: number;
    editorWordWrap?: boolean;
  }) => void;
  onEditorFind: () => void;
  onEditorFormat: () => void;

  // Diagnostics
  consoleEntries: PreviewConsoleEntry[];
  onClearConsole: () => void;
  onRecheckDiagnostics: () => Promise<string>;
  onFixConsoleWithAi: (summary: string) => void;

  // Preferences
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  uiDensity: 'comfortable' | 'compact';
  onSetUiDensity: (d: 'comfortable' | 'compact') => void;
  soundEnabled: boolean;
  soundVolume: number;
  soundPreset: SoundPresetId;
  soundHighVolume: boolean;
  browserNotifications: boolean;
  onUpdateAudioNotifyPrefs: (patch: {
    soundEnabled?: boolean;
    soundHighVolume?: boolean;
    browserNotifications?: boolean;
  }) => void;
}

export function FloatingControlCenter(props: FloatingControlCenterProps) {
  const { open, onOpenChange, effectiveLayout, prefs } = props;
  const [activeCategory, setActiveCategory] = useState<ControlCenterCategoryId>('ai');
  const [searchQuery, setSearchQuery] = useState('');
  const [customizeOpen, setCustomizeOpen] = useState(false);

  // Local transient UI feedback states
  const [refreshingModels, setRefreshingModels] = useState(false);
  const [renameDraft, setRenameDraft] = useState(props.project.name);
  const [renaming, setRenaming] = useState(false);
  const [checkpointDraft, setCheckpointDraft] = useState('');
  const [savingCheckpoint, setSavingCheckpoint] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletingProject, setDeletingProject] = useState(false);
  const [copiedNote, setCopiedNote] = useState<string | null>(null);
  const [diagnosticResult, setDiagnosticResult] = useState<string | null>(null);
  const [dragLiveCoords, setDragLiveCoords] = useState<{ left: number; top: number } | null>(null);
  const [viewportSize, setViewportSize] = useState<{ width: number; height: number }>(() =>
    typeof window !== 'undefined'
      ? { width: window.innerWidth, height: window.innerHeight }
      : { width: 1440, height: 900 }
  );
  const triggerBtnRef = useRef<HTMLButtonElement | null>(null);
  const suppressClickRef = useRef(false);

  useEffect(() => {
    setRenameDraft(props.project.name);
  }, [props.project.name]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () =>
      setViewportSize({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);

  // Escape key closes panel safely without touching active AI generation
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onOpenChange(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onOpenChange]);

  const errorCount = useMemo(
    () => props.consoleEntries.filter((e) => e.level === 'error').length,
    [props.consoleEntries]
  );
  const warnCount = useMemo(
    () => props.consoleEntries.filter((e) => e.level === 'warn').length,
    [props.consoleEntries]
  );

  const isTemperatureLockedByModel = /gemini-4|^(o1|o3|o4|gpt-5)/i.test(
    props.selectedModel || ''
  );

  const suggestions = useMemo(
    () =>
      getContextAwareSuggestions({
        generating: props.generating,
        errorCount,
        isFileDirty: props.isFileDirty,
        dirtyFilePath: props.activeFilePath,
        isNearLimit: props.quotaSummary.isNearLimit,
        isOverQuota: props.quotaSummary.isOverQuota,
        publishedSlug: props.project.publishedSlug,
      }),
    [
      props.generating,
      errorCount,
      props.isFileDirty,
      props.activeFilePath,
      props.quotaSummary.isNearLimit,
      props.quotaSummary.isOverQuota,
      props.project.publishedSlug,
    ]
  );

  const filteredActions = useMemo(
    () =>
      filterControlActions(CONTROL_ACTION_REGISTRY, {
        query: searchQuery,
        category: activeCategory,
        hiddenIds: prefs.hiddenIds,
      }),
    [searchQuery, activeCategory, prefs.hiddenIds]
  );

  const pinnedActions = useMemo(() => {
    const map = new Map(CONTROL_ACTION_REGISTRY.map((a) => [a.id, a]));
    const hiddenSet = new Set(prefs.hiddenIds);
    return prefs.orderIds
      .filter((id) => prefs.pinnedIds.includes(id) && !hiddenSet.has(id))
      .map((id) => map.get(id))
      .filter((item): item is NonNullable<typeof item> => Boolean(item));
  }, [prefs.orderIds, prefs.pinnedIds, prefs.hiddenIds]);

  const flashCopied = (label: string) => {
    setCopiedNote(label);
    setTimeout(() => setCopiedNote(null), 2200);
  };

  const handleCopyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      flashCopied(label);
    } catch {
      flashCopied('Copy unavailable');
    }
  };

  const runQuickPinnedAction = (actionId: string) => {
    switch (actionId) {
      case 'ai.switch_provider':
      case 'ai.switch_model':
        setActiveCategory('ai');
        setSearchQuery('');
        break;
      case 'prev.zoom': {
        const next: 75 | 100 | 125 =
          props.previewZoom === 100 ? 125 : props.previewZoom === 125 ? 75 : 100;
        props.onSetPreviewZoom(next);
        break;
      }
      case 'prev.reload':
        props.onRefreshPreview();
        break;
      case 'proj.checkpoint':
        props.onOpenHistory();
        onOpenChange(false);
        break;
      case 'proj.publish':
        props.onOpenPublish();
        onOpenChange(false);
        break;
      case 'ed.save':
        props.onSaveCurrentFile();
        break;
      case 'diag.fix_ai': {
        const latestErr = [...props.consoleEntries]
          .reverse()
          .find((e) => e.level === 'error');
        props.onFixConsoleWithAi(
          latestErr?.message || 'Audit and resolve preview runtime or HTML/TSX issues.'
        );
        onOpenChange(false);
        break;
      }
      default: {
        const meta = CONTROL_ACTION_REGISTRY.find((a) => a.id === actionId);
        if (meta) {
          setActiveCategory(meta.category);
          setSearchQuery('');
        }
      }
    }
  };

  const handleSuggestionAction = (actionId: string) => {
    switch (actionId) {
      case 'stop_generation':
        props.onStopGeneration();
        break;
      case 'fix_errors': {
        const errs = props.consoleEntries
          .filter((e) => e.level === 'error')
          .slice(-4)
          .map((e) => e.message)
          .join('\n');
        props.onFixConsoleWithAi(errs || 'Fix detected runtime errors.');
        onOpenChange(false);
        break;
      }
      case 'save_dirty_file':
        props.onSaveCurrentFile();
        break;
      case 'inspect_storage':
        setActiveCategory('project');
        setSearchQuery('');
        break;
      case 'open_published':
        if (props.project.publishedSlug) {
          props.onOpenPublish();
          onOpenChange(false);
        }
        break;
      default:
        break;
    }
  };

  const triggerPositionClass = (() => {
    if (prefs.placement === 'top-right') {
      return 'top-14 right-3 sm:right-4';
    }
    if (prefs.placement === 'bottom-left') {
      return effectiveLayout === 'mobile-portrait'
        ? 'bottom-16 left-3'
        : 'bottom-4 left-4';
    }
    return effectiveLayout === 'mobile-portrait'
      ? 'bottom-16 right-3'
      : 'bottom-4 right-4';
  })();

  const btnWidth = viewportSize.width < 640 ? 44 : 148;
  const btnHeight = 40;
  const resolvedTriggerCoords =
    dragLiveCoords ||
    resolveFloatingTriggerCoords(
      prefs.customPosition,
      viewportSize.width,
      viewportSize.height,
      btnWidth,
      btnHeight
    );

  const handleTriggerPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const el = triggerBtnRef.current;
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const originLeft = rect.left;
    const originTop = rect.top;
    let movedBeyondThreshold = false;
    let latestLeft = originLeft;
    let latestTop = originTop;

    const onPointerMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!movedBeyondThreshold && Math.hypot(dx, dy) > 6) {
        movedBeyondThreshold = true;
      }
      if (!movedBeyondThreshold) return;
      const maxX = Math.max(8, window.innerWidth - rect.width - 8);
      const maxY = Math.max(8, window.innerHeight - rect.height - 8);
      latestLeft = Math.round(Math.min(maxX, Math.max(8, originLeft + dx)));
      latestTop = Math.round(Math.min(maxY, Math.max(8, originTop + dy)));
      setDragLiveCoords({ left: latestLeft, top: latestTop });
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };

    const onPointerUp = () => {
      cleanup();
      setDragLiveCoords(null);
      if (movedBeyondThreshold) {
        suppressClickRef.current = true;
        setTimeout(() => {
          suppressClickRef.current = false;
        }, 80);
        const clampedPct = clampFloatingTriggerPosition(
          latestLeft,
          latestTop,
          window.innerWidth,
          window.innerHeight,
          rect.width,
          rect.height
        );
        props.onUpdatePrefs({ ...prefs, customPosition: clampedPct });
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
  };

  const panelPositionClass = (() => {
    if (effectiveLayout === 'mobile-portrait') {
      return 'inset-x-0 bottom-0 rounded-t-2xl max-h-[86dvh] border-t';
    }
    if (effectiveLayout === 'mobile-landscape') {
      return 'inset-x-3 inset-y-2 rounded-xl max-h-[94dvh] border';
    }
    const widthClass = prefs.expanded
      ? 'w-[min(94vw,600px)]'
      : 'w-[min(92vw,440px)]';
    const corner =
      prefs.placement === 'top-right'
        ? 'top-14 right-4'
        : prefs.placement === 'bottom-left'
          ? 'bottom-16 left-4'
          : 'bottom-16 right-4';
    return `${corner} ${widthClass} rounded-2xl max-h-[82vh] border shadow-2xl`;
  })();

  const publishedUrl = props.project.publishedSlug
    ? `${window.location.origin}/${props.project.publishedSlug}`
    : null;

  const isSearching = searchQuery.trim().length > 0;
  const categoriesToRender: ControlCenterCategoryId[] = isSearching
    ? Array.from(new Set(filteredActions.map((a) => a.category)))
    : [activeCategory];

  const togglePin = (id: string) => {
    const nextPinned = prefs.pinnedIds.includes(id)
      ? prefs.pinnedIds.filter((x) => x !== id)
      : [...prefs.pinnedIds, id];
    props.onUpdatePrefs({ ...prefs, pinnedIds: nextPinned });
  };

  const toggleHidden = (id: string) => {
    const nextHidden = prefs.hiddenIds.includes(id)
      ? prefs.hiddenIds.filter((x) => x !== id)
      : [...prefs.hiddenIds, id];
    props.onUpdatePrefs({ ...prefs, hiddenIds: nextHidden });
  };

  const moveOrder = (id: string, dir: -1 | 1) => {
    const list = [...prefs.orderIds];
    const idx = list.indexOf(id);
    if (idx < 0) return;
    const swap = idx + dir;
    if (swap < 0 || swap >= list.length) return;
    [list[idx], list[swap]] = [list[swap], list[idx]];
    props.onUpdatePrefs({ ...prefs, orderIds: list });
  };

  return (
    <>
      {/* Compact Unobtrusive Draggable Floating Studio Trigger */}
      {prefs.visible && !open && (
        <button
          ref={triggerBtnRef}
          type="button"
          data-testid="floating-control-trigger"
          aria-label="Open Studio Control Center (drag to move)"
          aria-expanded={open}
          onPointerDown={handleTriggerPointerDown}
          onClick={() => {
            if (suppressClickRef.current) {
              suppressClickRef.current = false;
              return;
            }
            onOpenChange(true);
          }}
          style={
            resolvedTriggerCoords
              ? { left: resolvedTriggerCoords.left, top: resolvedTriggerCoords.top }
              : undefined
          }
          title="Studio Control Center — Click to open or drag anywhere on screen"
          className={`fixed z-40 ${
            resolvedTriggerCoords ? '' : triggerPositionClass
          } touch-none select-none cursor-grab active:cursor-grabbing inline-flex items-center gap-2 h-10 px-3.5 rounded-full border border-zinc-200 dark:border-zinc-700 bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 shadow-lg hover:scale-[1.03] active:scale-[0.98] transition-transform text-xs font-semibold`}
        >
          <SlidersHorizontal
            className={`w-3.5 h-3.5 ${
              props.generating ? 'animate-spin text-blue-400 dark:text-blue-600' : ''
            }`}
          />
          <span className="hidden sm:inline">Control Center</span>
          {errorCount > 0 && (
            <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-mono tabular-nums">
              {errorCount}
            </span>
          )}
          {errorCount === 0 && (props.isFileDirty || props.quotaSummary.isOverQuota) && (
            <span
              className={`w-2 h-2 rounded-full ${
                props.quotaSummary.isOverQuota ? 'bg-red-500' : 'bg-amber-400'
              }`}
            />
          )}
        </button>
      )}

      {/* Control Center Modal / Sheet */}
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="CraftSite Studio Control Center"
          data-testid="floating-control-panel"
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[1px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) onOpenChange(false);
          }}
        >
          <div
            className={`fixed ${panelPositionClass} border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 flex flex-col overflow-hidden text-xs`}
          >
            {/* Header */}
            <div className="px-4 py-2.5 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/90 dark:bg-zinc-900/70 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <SlidersHorizontal className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                <div className="min-w-0">
                  <h2 className="font-display text-sm font-bold truncate">
                    Studio Control Center
                  </h2>
                  <p className="text-[10px] font-mono text-zinc-500 truncate">
                    {props.project.name} · {props.selectedModel || props.activeDisplayName}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {effectiveLayout !== 'mobile-portrait' && effectiveLayout !== 'mobile-landscape' && (
                  <button
                    type="button"
                    onClick={() =>
                      props.onUpdatePrefs({ ...prefs, expanded: !prefs.expanded })
                    }
                    title={prefs.expanded ? 'Compact panel width' : 'Expand panel width'}
                    aria-label={prefs.expanded ? 'Compact panel' : 'Expand panel'}
                    className="p-1.5 rounded-lg hover:bg-zinc-200/70 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-400"
                  >
                    {prefs.expanded ? (
                      <Minimize2 className="w-3.5 h-3.5" />
                    ) : (
                      <Maximize2 className="w-3.5 h-3.5" />
                    )}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setCustomizeOpen((v) => !v);
                    if (!customizeOpen) {
                      setActiveCategory('preferences');
                      setSearchQuery('');
                    }
                  }}
                  title="Customize pinned actions & layout"
                  aria-label="Customize Control Center"
                  className={`px-2 py-1 rounded-lg border text-[11px] font-medium ${
                    customizeOpen
                      ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300'
                      : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900'
                  }`}
                >
                  Customize
                </button>
                <button
                  type="button"
                  onClick={() => onOpenChange(false)}
                  aria-label="Close Control Center"
                  className="p-1.5 rounded-lg hover:bg-zinc-200/70 dark:hover:bg-zinc-800 text-zinc-500"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Search + Pinned Quick Bar */}
            <div className="px-4 py-2.5 border-b border-zinc-200 dark:border-zinc-800 space-y-2 shrink-0 bg-white dark:bg-zinc-950">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search commands (provider, stack, zoom, checkpoint, format, sound…)"
                  aria-label="Search studio controls"
                  className="w-full h-8 pl-8 pr-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-xs focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              {/* Pinned Shortcuts Strip */}
              {!isSearching && pinnedActions.length > 0 && (
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 shrink-0">
                    Pinned
                  </span>
                  {pinnedActions.map((act) => (
                    <button
                      key={act.id}
                      type="button"
                      onClick={() => runQuickPinnedAction(act.id)}
                      className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-[11px] font-medium"
                    >
                      <span>{act.label.split('(')[0].trim()}</span>
                    </button>
                  ))}
                </div>
              )}

              {/* Context-Aware Alerts / Suggestions Strip */}
              {suggestions.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {suggestions.map((sug) => (
                    <button
                      key={sug.id}
                      type="button"
                      onClick={() => handleSuggestionAction(sug.actionId)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-semibold ${
                        sug.severity === 'danger'
                          ? 'border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300'
                          : sug.severity === 'warning'
                            ? 'border-amber-300 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300'
                            : sug.severity === 'success'
                              ? 'border-emerald-300 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                              : 'border-blue-300 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300'
                      }`}
                    >
                      <span>{sug.title}</span>
                      <span className="opacity-75 font-normal hidden sm:inline">
                        · {sug.subtitle}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Category Navigation Bar (hidden while searching so all matches show immediately) */}
            {!isSearching && (
              <div
                role="tablist"
                aria-label="Control Center Categories"
                className="px-3 py-1.5 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/40 flex items-center gap-1 overflow-x-auto shrink-0"
              >
                {CONTROL_CENTER_CATEGORIES.map((cat) => {
                  const active = activeCategory === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setActiveCategory(cat.id)}
                      className={`shrink-0 px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                        active
                          ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950'
                          : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/60 dark:hover:bg-zinc-800'
                      }`}
                    >
                      {cat.shortLabel}
                      {cat.id === 'diagnostics' && errorCount > 0 ? ` (${errorCount})` : ''}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Main Scrollable Content Area */}
            <div className="flex-1 overflow-y-auto p-4 space-y-5">
              {copiedNote && (
                <div className="p-2 rounded-lg border border-emerald-300 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5 text-[11px] font-medium">
                  <Check className="w-3.5 h-3.5" />
                  <span>{copiedNote}</span>
                </div>
              )}

              {isSearching && categoriesToRender.length === 0 && (
                <div className="p-6 text-center text-zinc-500">
                  No matching controls found for &ldquo;{searchQuery}&rdquo;.
                </div>
              )}

              {/* A — AI PROVIDER & MODEL */}
              {categoriesToRender.includes('ai') && (
                <section aria-label="AI Provider and Model" className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-semibold text-[11px] uppercase tracking-wider text-zinc-500 flex items-center gap-1.5">
                      <Cpu className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                      <span>AI Provider &amp; Model</span>
                    </h3>
                    <Link
                      to="/settings/api-keys"
                      onClick={() => onOpenChange(false)}
                      className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      All Gateways →
                    </Link>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                        Connection / Provider
                      </label>
                      <select
                        value={
                          props.activeConnection
                            ? `conn:${props.activeConnection.id}`
                            : `prov:${props.providerId}`
                        }
                        onChange={(e) => props.onSelectProviderOrConnection(e.target.value)}
                        className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                      >
                        {props.connections.length > 0 && (
                          <optgroup label="My Custom Connections">
                            {props.connections.map((c) => (
                              <option key={c.id} value={`conn:${c.id}`}>
                                {c.name} · {c.providerName}
                              </option>
                            ))}
                          </optgroup>
                        )}
                        <optgroup label="Platform Providers">
                          {props.permittedCatalogue.map((t) => (
                            <option key={t.id} value={`prov:${t.id}`}>
                              {t.name}
                            </option>
                          ))}
                        </optgroup>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                        Active Model
                      </label>
                      <select
                        value={props.selectedModel}
                        onChange={(e) => props.onSelectModel(e.target.value)}
                        disabled={!props.providerVerified || props.availableModels.length === 0}
                        className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono disabled:opacity-50"
                      >
                        {props.availableModels.length === 0 ? (
                          <option value="">Verify API key to load models</option>
                        ) : (
                          props.availableModels.map((m) => (
                            <option
                              key={m.id}
                              value={m.id}
                              disabled={m.isCompatibleForCodeGen === false}
                            >
                              {m.id}
                            </option>
                          ))
                        )}
                      </select>
                    </div>
                  </div>

                  {!props.canUseActiveProvider.allowed && (
                    <div className="p-2.5 rounded-lg border border-amber-300 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300">
                      {props.canUseActiveProvider.reason}
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={refreshingModels}
                      onClick={async () => {
                        setRefreshingModels(true);
                        try {
                          await props.onRefreshModels();
                        } finally {
                          setRefreshingModels(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-900 font-medium disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${refreshingModels ? 'animate-spin' : ''}`}
                      />
                      <span>{refreshingModels ? 'Syncing Models…' : 'Refresh Models'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        onOpenChange(false);
                        props.onOpenKeyModal();
                      }}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-900 font-medium"
                    >
                      <KeyRound className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                      <span>{props.providerVerified ? 'Change / Verify Key' : 'Set API Key'}</span>
                    </button>
                  </div>
                </section>
              )}

              {/* B — GENERATION CONTROLS */}
              {categoriesToRender.includes('generation') && (
                <section aria-label="Generation Controls" className="space-y-3">
                  <h3 className="font-semibold text-[11px] uppercase tracking-wider text-zinc-500 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    <span>Generation Controls</span>
                  </h3>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <span className="block text-[11px] font-medium text-zinc-500 mb-1">
                        Generation Mode
                      </span>
                      <div className="grid grid-cols-2 gap-1.5">
                        {(['stream', 'file-by-file'] as const).map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => props.onSetGenerationMode(m)}
                            className={`h-8 rounded-lg border font-semibold ${
                              props.generationMode === m
                                ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 border-zinc-950 dark:border-white'
                                : 'border-zinc-200 dark:border-zinc-800'
                            }`}
                          >
                            {m === 'stream' ? 'Stream' : 'File-by-File'}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <span className="block text-[11px] font-medium text-zinc-500 mb-1">
                        Model Power Tier
                      </span>
                      <div className="grid grid-cols-4 gap-1">
                        {(['fast', 'balanced', 'high', 'max'] as const).map((lvl) => (
                          <button
                            key={lvl}
                            type="button"
                            onClick={() => props.onSetPowerLevel(lvl)}
                            className={`h-8 rounded-lg border font-semibold capitalize ${
                              props.powerLevel === lvl
                                ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 border-zinc-950 dark:border-white'
                                : 'border-zinc-200 dark:border-zinc-800'
                            }`}
                          >
                            {lvl}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Optional Temperature & Max Tokens */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/40">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-[11px] font-medium text-zinc-600 dark:text-zinc-300">
                          Temperature
                        </label>
                        <span className="font-mono text-[10px] text-zinc-500">
                          {isTemperatureLockedByModel
                            ? 'Model-managed'
                            : props.temperatureOverride !== undefined
                              ? props.temperatureOverride.toFixed(1)
                              : 'Auto'}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="range"
                          min={0}
                          max={1.4}
                          step={0.1}
                          disabled={isTemperatureLockedByModel}
                          value={props.temperatureOverride ?? 0.7}
                          onChange={(e) =>
                            props.onSetTemperatureOverride(Number(e.target.value))
                          }
                          className="flex-1 disabled:opacity-40"
                        />
                        {props.temperatureOverride !== undefined && !isTemperatureLockedByModel && (
                          <button
                            type="button"
                            onClick={() => props.onSetTemperatureOverride(undefined)}
                            className="text-[10px] font-semibold text-blue-600 dark:text-blue-400"
                          >
                            Auto
                          </button>
                        )}
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-[11px] font-medium text-zinc-600 dark:text-zinc-300">
                          Max Output Tokens
                        </label>
                        {props.maxTokensOverride !== undefined && (
                          <button
                            type="button"
                            onClick={() => props.onSetMaxTokensOverride(undefined)}
                            className="text-[10px] font-semibold text-blue-600 dark:text-blue-400"
                          >
                            Default
                          </button>
                        )}
                      </div>
                      <input
                        type="number"
                        min={512}
                        max={65536}
                        step={512}
                        placeholder="Model default"
                        value={props.maxTokensOverride ?? ''}
                        onChange={(e) =>
                          props.onSetMaxTokensOverride(
                            e.target.value === ''
                              ? undefined
                              : Math.max(512, Math.min(65536, Number(e.target.value) || 4096))
                          )
                        }
                        className="w-full h-8 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono"
                      />
                    </div>
                  </div>

                  {/* Toggles */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <button
                      type="button"
                      aria-pressed={props.autoPreviewEnabled}
                      onClick={props.onToggleAutoPreview}
                      className={`p-2.5 rounded-lg border text-left transition-colors ${
                        props.autoPreviewEnabled
                          ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/30'
                          : 'border-zinc-200 dark:border-zinc-800'
                      }`}
                    >
                      <div className="flex items-center justify-between font-semibold">
                        <span className="inline-flex items-center gap-1">
                          <Zap className="w-3 h-3 text-blue-600 dark:text-blue-400" />
                          Auto-Preview
                        </span>
                        <span>{props.autoPreviewEnabled ? 'ON' : 'OFF'}</span>
                      </div>
                    </button>

                    <button
                      type="button"
                      aria-pressed={props.clarificationMode}
                      onClick={props.onToggleClarificationMode}
                      className={`p-2.5 rounded-lg border text-left transition-colors ${
                        props.clarificationMode
                          ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/30'
                          : 'border-zinc-200 dark:border-zinc-800'
                      }`}
                    >
                      <div className="flex items-center justify-between font-semibold">
                        <span className="inline-flex items-center gap-1">
                          <HelpCircle className="w-3 h-3 text-blue-600 dark:text-blue-400" />
                          Clarify First
                        </span>
                        <span>{props.clarificationMode ? 'ON' : 'OFF'}</span>
                      </div>
                    </button>

                    <button
                      type="button"
                      aria-pressed={props.showActivityLogs}
                      onClick={props.onToggleShowActivityLogs}
                      className={`p-2.5 rounded-lg border text-left transition-colors ${
                        props.showActivityLogs
                          ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/30'
                          : 'border-zinc-200 dark:border-zinc-800'
                      }`}
                    >
                      <div className="flex items-center justify-between font-semibold">
                        <span>Build Steps</span>
                        <span>{props.showActivityLogs ? 'SHOW' : 'HIDE'}</span>
                      </div>
                    </button>
                  </div>

                  {/* Lifecycle Buttons */}
                  <div className="flex flex-wrap gap-2">
                    {props.generating && (
                      <button
                        type="button"
                        onClick={props.onStopGeneration}
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-red-600 text-white font-semibold"
                      >
                        <Square className="w-3 h-3" />
                        <span>Stop Active Generation</span>
                      </button>
                    )}
                    {!props.generating &&
                      props.manifestItems.some(
                        (m) => m.status === 'error' || m.status === 'pending'
                      ) && (
                        <button
                          type="button"
                          onClick={props.onRetryFailedManifest}
                          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-blue-600 text-blue-600 dark:text-blue-400 font-semibold"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Retry Failed Files</span>
                        </button>
                      )}
                    {!props.generating && props.planFeatures.aiGeneration && (
                      <button
                        type="button"
                        onClick={() => {
                          props.onContinueGeneration();
                          onOpenChange(false);
                        }}
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-900 font-medium"
                      >
                        <Play className="w-3 h-3" />
                        <span>Continue Last Build</span>
                      </button>
                    )}
                  </div>
                </section>
              )}

              {/* C — DEVELOPMENT MODE & STACK */}
              {categoriesToRender.includes('devmode') && (
                <section aria-label="Development Mode" className="space-y-3">
                  <h3 className="font-semibold text-[11px] uppercase tracking-wider text-zinc-500 flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    <span>Development Focus &amp; Stack</span>
                  </h3>

                  {!props.planFeatures.devModeControls ? (
                    <div className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400">
                      Development Mode &amp; Stack presets are disabled on your active subscription plan.
                    </div>
                  ) : (
                    <>
                      <div>
                        <span className="block text-[11px] font-medium text-zinc-500 mb-1.5">
                          Target Website Stack
                        </span>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                          {TARGET_STACK_PRESETS.map((st) => (
                            <button
                              key={st.id}
                              type="button"
                              onClick={() => props.onSetTargetStack(st.id)}
                              title={st.hint}
                              className={`p-2 rounded-lg border text-left transition-colors ${
                                props.targetStack === st.id
                                  ? 'border-zinc-950 bg-zinc-950 text-white dark:border-white dark:bg-white dark:text-zinc-950'
                                  : 'border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-900'
                              }`}
                            >
                              <p className="font-semibold text-[11px]">{st.shortLabel}</p>
                              <p className="text-[10px] opacity-75 truncate">{st.hint}</p>
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <span className="block text-[11px] font-medium text-zinc-500 mb-1.5">
                          AI Engineering Focus
                        </span>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                          {DEVELOPMENT_FOCUS_PRESETS.map((preset) => (
                            <button
                              key={preset.id}
                              type="button"
                              onClick={() => props.onSetDevFocus(preset.id)}
                              className={`px-2.5 py-2 rounded-lg border text-left font-medium transition-colors ${
                                props.devFocus === preset.id
                                  ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300 font-semibold'
                                  : 'border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-900'
                              }`}
                            >
                              {preset.shortLabel}
                            </button>
                          ))}
                        </div>
                      </div>
                    </>
                  )}
                </section>
              )}

              {/* D — WORKSPACE LAYOUT */}
              {categoriesToRender.includes('workspace') && (
                <section aria-label="Workspace Layout" className="space-y-3">
                  <h3 className="font-semibold text-[11px] uppercase tracking-wider text-zinc-500 flex items-center gap-1.5">
                    <LayoutTemplate className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    <span>Workspace Panels &amp; View</span>
                  </h3>

                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        props.onSetRightTab('preview');
                        onOpenChange(false);
                      }}
                      className={`h-9 rounded-lg border font-semibold inline-flex items-center justify-center gap-1.5 ${
                        props.rightTab === 'preview'
                          ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950'
                          : 'border-zinc-200 dark:border-zinc-800'
                      }`}
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>Preview</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        props.onSetRightTab('split');
                        onOpenChange(false);
                      }}
                      className={`h-9 rounded-lg border font-semibold inline-flex items-center justify-center gap-1.5 ${
                        props.rightTab === 'split'
                          ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950'
                          : 'border-zinc-200 dark:border-zinc-800'
                      }`}
                    >
                      <Columns2 className="w-3.5 h-3.5" />
                      <span>Split</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        props.onSetRightTab('code');
                        onOpenChange(false);
                      }}
                      className={`h-9 rounded-lg border font-semibold inline-flex items-center justify-center gap-1.5 ${
                        props.rightTab === 'code'
                          ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950'
                          : 'border-zinc-200 dark:border-zinc-800'
                      }`}
                    >
                      <Code2 className="w-3.5 h-3.5" />
                      <span>Code</span>
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onOpenChange(false);
                        props.onOpenFilesDrawer();
                      }}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-900 font-medium"
                    >
                      <FolderOpen className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                      <span>Files Explorer ({props.files.filter((f) => f.type === 'file').length})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onOpenChange(false);
                        props.onOpenMemory();
                      }}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-900 font-medium"
                    >
                      <Brain className="w-3.5 h-3.5" />
                      <span>Project Memory</span>
                    </button>
                  </div>

                  <div>
                    <span className="block text-[11px] font-medium text-zinc-500 mb-1.5">
                      Fullscreen Pane Toggle
                    </span>
                    <div className="grid grid-cols-3 gap-1.5">
                      <button
                        type="button"
                        onClick={() => props.onSetFullscreenPane('left')}
                        className={`h-8 rounded-lg border font-medium ${
                          props.fullscreenPane === 'left'
                            ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300'
                            : 'border-zinc-200 dark:border-zinc-800'
                        }`}
                      >
                        Expand Left
                      </button>
                      <button
                        type="button"
                        onClick={() => props.onSetFullscreenPane('right')}
                        className={`h-8 rounded-lg border font-medium ${
                          props.fullscreenPane === 'right'
                            ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300'
                            : 'border-zinc-200 dark:border-zinc-800'
                        }`}
                      >
                        Expand Right
                      </button>
                      <button
                        type="button"
                        onClick={() => props.onSetFullscreenPane(null)}
                        className={`h-8 rounded-lg border font-medium ${
                          props.fullscreenPane === null
                            ? 'border-zinc-950 dark:border-white font-semibold'
                            : 'border-zinc-200 dark:border-zinc-800'
                        }`}
                      >
                        Split View
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                      Studio UI Layout Mode
                    </label>
                    <select
                      value={props.workspaceViewMode}
                      onChange={(e) => {
                        props.onSetFullscreenPane(null);
                        props.onSetWorkspaceViewMode(e.target.value as WorkspaceLayoutMode);
                      }}
                      className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                    >
                      <option value="auto">Auto-Responsive</option>
                      <option value="desktop-landscape">Desktop Landscape IDE</option>
                      <option value="desktop-portrait">Desktop Portrait Studio</option>
                      <option value="mobile-portrait">Phone Portrait UI</option>
                      <option value="mobile-landscape">Phone Landscape UI</option>
                    </select>
                  </div>
                </section>
              )}

              {/* E — PREVIEW CONTROLS */}
              {categoriesToRender.includes('preview') && (
                <section aria-label="Preview Controls" className="space-y-3">
                  <h3 className="font-semibold text-[11px] uppercase tracking-wider text-zinc-500 flex items-center gap-1.5">
                    <Monitor className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    <span>Preview Frame &amp; Scaling</span>
                  </h3>

                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'desktop', label: 'Desktop Box', icon: Monitor },
                        { id: 'tablet', label: 'Tablet', icon: Tablet },
                        { id: 'mobile', label: 'Mobile', icon: Smartphone },
                      ] as const
                    ).map((item) => {
                      const Icon = item.icon;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => props.onSetViewport(item.id)}
                          className={`h-9 rounded-lg border font-semibold inline-flex items-center justify-center gap-1.5 ${
                            props.viewport === item.id
                              ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950'
                              : 'border-zinc-200 dark:border-zinc-800'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5" />
                          <span>{item.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <span className="block text-[11px] font-medium text-zinc-500 mb-1">
                        Device Orientation
                      </span>
                      <div className="grid grid-cols-2 gap-1.5">
                        {(['portrait', 'landscape'] as const).map((o) => (
                          <button
                            key={o}
                            type="button"
                            onClick={() => props.onSetPreviewOrientation(o)}
                            className={`h-8 rounded-lg border font-medium capitalize inline-flex items-center justify-center gap-1 ${
                              props.previewOrientation === o
                                ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300 font-semibold'
                                : 'border-zinc-200 dark:border-zinc-800'
                            }`}
                          >
                            <RotateCw className="w-3 h-3" />
                            <span>{o}</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <span className="block text-[11px] font-medium text-zinc-500 mb-1">
                        Preview Scale Zoom
                      </span>
                      <div className="grid grid-cols-3 gap-1">
                        {([75, 100, 125] as const).map((z) => (
                          <button
                            key={z}
                            type="button"
                            onClick={() => props.onSetPreviewZoom(z)}
                            className={`h-8 rounded-lg border font-mono font-semibold ${
                              props.previewZoom === z
                                ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950'
                                : 'border-zinc-200 dark:border-zinc-800'
                            }`}
                          >
                            {z}%
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={props.onRefreshPreview}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-900 font-medium"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Reload Preview</span>
                    </button>
                    <button
                      type="button"
                      onClick={props.onOpenPreviewNewTab}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-900 font-medium"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Open in New Tab</span>
                    </button>
                  </div>
                </section>
              )}

              {/* F — PROJECT MANAGEMENT */}
              {categoriesToRender.includes('project') && (
                <section aria-label="Project Management" className="space-y-3">
                  <h3 className="font-semibold text-[11px] uppercase tracking-wider text-zinc-500 flex items-center gap-1.5">
                    <Globe className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    <span>Project, Storage &amp; Publishing</span>
                  </h3>

                  {/* Quota Summary Card */}
                  <div
                    className={`p-3 rounded-xl border space-y-1.5 ${
                      props.quotaSummary.isOverQuota
                        ? 'border-red-300 dark:border-red-900 bg-red-50/60 dark:bg-red-950/30'
                        : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/40'
                    }`}
                  >
                    <div className="flex items-center justify-between font-mono text-[11px]">
                      <span className="font-semibold">
                        {formatBytes(props.quotaSummary.usedBytes)} /{' '}
                        {formatBytes(props.limits.maxProjectStorageBytes)}
                      </span>
                      <span>
                        {props.quotaSummary.fileCount}/{props.limits.maxFilesPerProject} files ·{' '}
                        {props.quotaSummary.usagePct}%
                      </span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                      <div
                        className={`h-full transition-all ${
                          props.quotaSummary.isOverQuota
                            ? 'bg-red-600'
                            : props.quotaSummary.isNearLimit
                              ? 'bg-amber-500'
                              : 'bg-blue-600'
                        }`}
                        style={{ width: `${Math.min(100, props.quotaSummary.usagePct)}%` }}
                      />
                    </div>
                    {props.quotaSummary.isOverQuota && (
                      <p className="text-[11px] text-red-700 dark:text-red-300">
                        Project Over Plan Quota — existing files remain safe; remove unused files or upgrade to add new ones.
                      </p>
                    )}
                  </div>

                  {/* Rename Project Inline */}
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!renameDraft.trim() || renameDraft.trim() === props.project.name) return;
                      setRenaming(true);
                      try {
                        await props.onRenameProject(renameDraft.trim());
                        flashCopied('Project renamed');
                      } finally {
                        setRenaming(false);
                      }
                    }}
                    className="flex gap-2"
                  >
                    <input
                      type="text"
                      value={renameDraft}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      aria-label="Project name"
                      className="flex-1 h-8 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                    />
                    <button
                      type="submit"
                      disabled={
                        renaming ||
                        !renameDraft.trim() ||
                        renameDraft.trim() === props.project.name
                      }
                      className="h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold disabled:opacity-40"
                    >
                      {renaming ? 'Saving…' : 'Rename'}
                    </button>
                  </form>

                  {/* Save Checkpoint Inline */}
                  {props.planFeatures.manualVersionSave && (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        setSavingCheckpoint(true);
                        try {
                          await props.onSaveCheckpointInline(
                            checkpointDraft.trim() || 'Control Center checkpoint'
                          );
                          setCheckpointDraft('');
                          flashCopied('Checkpoint saved');
                        } finally {
                          setSavingCheckpoint(false);
                        }
                      }}
                      className="flex gap-2"
                    >
                      <input
                        type="text"
                        value={checkpointDraft}
                        onChange={(e) => setCheckpointDraft(e.target.value)}
                        placeholder="Quick checkpoint summary…"
                        aria-label="Checkpoint summary"
                        className="flex-1 h-8 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                      />
                      <button
                        type="submit"
                        disabled={savingCheckpoint}
                        className="h-8 px-3 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold disabled:opacity-50"
                      >
                        {savingCheckpoint ? 'Saving…' : 'Save Checkpoint'}
                      </button>
                    </form>
                  )}

                  {/* Published Link Tools + Publish/Export/History/Settings */}
                  {publishedUrl && (
                    <div className="p-2.5 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/50 dark:bg-emerald-950/20 space-y-2">
                      <p className="font-mono text-[11px] truncate">{publishedUrl}</p>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleCopyText(publishedUrl, 'Live URL copied')}
                          className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-medium"
                        >
                          <Copy className="w-3 h-3" />
                          <span>Copy URL</span>
                        </button>
                        <a
                          href={`/${props.project.publishedSlug}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-medium"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>Open Site</span>
                        </a>
                        <Link
                          to={`/projects/${props.project.id}/analytics`}
                          onClick={() => onOpenChange(false)}
                          className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-medium"
                        >
                          <span>Site Analytics →</span>
                        </Link>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={props.canPublishProject === false}
                      onClick={() => {
                        onOpenChange(false);
                        props.onOpenPublish();
                      }}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold disabled:opacity-40"
                    >
                      <Globe className="w-3.5 h-3.5" />
                      <span>{props.project.publishedSlug ? 'Republish & QR' : 'Publish Site'}</span>
                    </button>
                    {props.onOpenTeam && (
                      <button
                        type="button"
                        onClick={() => {
                          onOpenChange(false);
                          props.onOpenTeam?.();
                        }}
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 font-medium"
                      >
                        <Users className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                        <span>Team</span>
                      </button>
                    )}
                    {props.onOpenDrive && (
                      <button
                        type="button"
                        onClick={() => {
                          onOpenChange(false);
                          props.onOpenDrive?.();
                        }}
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 font-medium"
                      >
                        <HardDrive className="w-3.5 h-3.5" />
                        <span>Google Drive</span>
                      </button>
                    )}
                    {props.onOpenGitHub && (
                      <button
                        type="button"
                        onClick={() => {
                          onOpenChange(false);
                          props.onOpenGitHub?.();
                        }}
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 font-medium"
                      >
                        <FolderGit2 className="w-3.5 h-3.5" />
                        <span>GitHub</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        onOpenChange(false);
                        props.onOpenHistory();
                      }}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 font-medium"
                    >
                      <History className="w-3.5 h-3.5" />
                      <span>Version History</span>
                    </button>
                    <button
                      type="button"
                      disabled={!props.planFeatures.zipDownload}
                      onClick={props.onExportZip}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 font-medium disabled:opacity-40"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>
                        {props.planFeatures.zipDownload ? 'Export ZIP' : 'ZIP Restricted'}
                      </span>
                    </button>
                    {(!props.projectRole || props.projectRole === 'owner') && (
                      <Link
                        to={`/projects/${props.project.id}/settings`}
                        onClick={() => onOpenChange(false)}
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 font-medium"
                      >
                        <Settings className="w-3.5 h-3.5" />
                        <span>Project Settings</span>
                      </Link>
                    )}
                  </div>

                  {/* Safe 2-step Delete Project (Owner Only) */}
                  {(!props.projectRole || props.projectRole === 'owner') && (
                    <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800 space-y-2">
                      <p className="text-[11px] text-red-600 dark:text-red-400 font-medium">
                        Danger Zone — Type <span className="font-mono">{props.project.name}</span> to delete project permanently:
                      </p>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={deleteConfirmText}
                          onChange={(e) => setDeleteConfirmText(e.target.value)}
                          placeholder={props.project.name}
                          aria-label="Confirm project name to delete"
                          className="flex-1 h-8 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                        />
                        <button
                          type="button"
                          disabled={
                            deletingProject ||
                            deleteConfirmText.trim() !== props.project.name.trim()
                          }
                          onClick={async () => {
                            setDeletingProject(true);
                            try {
                              await props.onDeleteProject();
                            } finally {
                              setDeletingProject(false);
                            }
                          }}
                          className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-red-600 text-white font-semibold disabled:opacity-40"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>{deletingProject ? 'Deleting…' : 'Delete'}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </section>
              )}

              {/* G — CODE EDITOR CONTROLS */}
              {categoriesToRender.includes('editor') && (
                <section aria-label="Code Editor Controls" className="space-y-3">
                  <h3 className="font-semibold text-[11px] uppercase tracking-wider text-zinc-500 flex items-center gap-1.5">
                    <FileCode2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    <span>Monaco Code Editor Controls</span>
                  </h3>

                  <div className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/40 flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-mono text-[11px] font-semibold truncate">
                        {props.activeFilePath || 'No file selected'}
                      </p>
                      <p className="text-[11px] text-zinc-500">
                        {props.planFeatures.manualSourceEdit
                          ? props.isFileDirty
                            ? 'Unsaved edits ready to save'
                            : 'Synced with RTDB'
                          : 'Read-only preview on current plan'}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          props.onSetRightTab('code');
                          onOpenChange(false);
                        }}
                        className="h-8 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 font-medium"
                      >
                        Open Code Pane
                      </button>
                      {props.isFileDirty && props.planFeatures.manualSourceEdit && (
                        <button
                          type="button"
                          disabled={props.savingFile}
                          onClick={props.onSaveCurrentFile}
                          className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold"
                        >
                          <Save className="w-3 h-3" />
                          <span>{props.savingFile ? 'Saving…' : 'Save File'}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                        Font Size ({props.editorFontSize}px)
                      </label>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            props.onUpdateEditorPrefs({
                              editorFontSize: Math.max(11, props.editorFontSize - 1),
                            })
                          }
                          className="flex-1 h-8 rounded-lg border border-zinc-200 dark:border-zinc-800 font-bold"
                        >
                          -
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            props.onUpdateEditorPrefs({
                              editorFontSize: Math.min(20, props.editorFontSize + 1),
                            })
                          }
                          className="flex-1 h-8 rounded-lg border border-zinc-200 dark:border-zinc-800 font-bold"
                        >
                          +
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                        Tab Width
                      </label>
                      <div className="grid grid-cols-2 gap-1">
                        {([2, 4] as const).map((sz) => (
                          <button
                            key={sz}
                            type="button"
                            onClick={() => props.onUpdateEditorPrefs({ editorTabSize: sz })}
                            className={`h-8 rounded-lg border font-mono font-semibold ${
                              props.editorTabSize === sz
                                ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950'
                                : 'border-zinc-200 dark:border-zinc-800'
                            }`}
                          >
                            {sz}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <span className="block text-[11px] font-medium text-zinc-500 mb-1">
                        Word Wrap
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          props.onUpdateEditorPrefs({ editorWordWrap: !props.editorWordWrap })
                        }
                        className={`w-full h-8 rounded-lg border font-semibold ${
                          props.editorWordWrap
                            ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300'
                            : 'border-zinc-200 dark:border-zinc-800'
                        }`}
                      >
                        {props.editorWordWrap ? 'Wrap ON' : 'Wrap OFF'}
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={!props.planFeatures.advancedMonaco}
                      onClick={() => {
                        props.onSetRightTab('code');
                        onOpenChange(false);
                        setTimeout(() => props.onEditorFind(), 60);
                      }}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 font-medium disabled:opacity-40"
                    >
                      <Search className="w-3.5 h-3.5" />
                      <span>Find &amp; Replace</span>
                    </button>
                    <button
                      type="button"
                      disabled={
                        !props.planFeatures.advancedMonaco ||
                        !props.planFeatures.manualSourceEdit
                      }
                      onClick={() => {
                        props.onSetRightTab('code');
                        onOpenChange(false);
                        setTimeout(() => props.onEditorFormat(), 60);
                      }}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 font-medium disabled:opacity-40"
                    >
                      <Wand2 className="w-3.5 h-3.5" />
                      <span>Format Document</span>
                    </button>
                  </div>
                </section>
              )}

              {/* H — DIAGNOSTICS & SELF-REPAIR */}
              {categoriesToRender.includes('diagnostics') && (
                <section aria-label="Diagnostics and Repair" className="space-y-3">
                  <h3 className="font-semibold text-[11px] uppercase tracking-wider text-zinc-500 flex items-center gap-1.5">
                    <Wrench className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    <span>Bundle &amp; Runtime Diagnostics</span>
                  </h3>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="p-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800">
                      <span className="text-[10px] text-zinc-500">Runtime Errors</span>
                      <p
                        className={`font-mono text-base font-bold tabular-nums ${
                          errorCount > 0 ? 'text-red-600 dark:text-red-400' : 'text-emerald-600'
                        }`}
                      >
                        {errorCount}
                      </p>
                    </div>
                    <div className="p-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800">
                      <span className="text-[10px] text-zinc-500">Console Warnings</span>
                      <p className="font-mono text-base font-bold tabular-nums">{warnCount}</p>
                    </div>
                  </div>

                  {diagnosticResult && (
                    <div className="p-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 font-mono text-[11px] whitespace-pre-wrap">
                      {diagnosticResult}
                    </div>
                  )}

                  {props.consoleEntries.length > 0 && (
                    <div className="max-h-32 overflow-y-auto rounded-lg border border-zinc-200 dark:border-zinc-800 divide-y divide-zinc-200 dark:divide-zinc-800 font-mono text-[11px]">
                      {props.consoleEntries.slice(-6).map((entry) => (
                        <div key={entry.id} className="p-2 flex items-start gap-2">
                          <span
                            className={`uppercase text-[10px] font-bold shrink-0 ${
                              entry.level === 'error'
                                ? 'text-red-600'
                                : entry.level === 'warn'
                                  ? 'text-amber-600'
                                  : 'text-zinc-500'
                            }`}
                          >
                            {entry.level}
                          </span>
                          <span className="break-words">{entry.message}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={!props.planFeatures.advancedDiagnostics}
                      onClick={async () => {
                        const summary = await props.onRecheckDiagnostics();
                        setDiagnosticResult(summary);
                      }}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 font-medium disabled:opacity-40"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Recheck Bundle</span>
                    </button>

                    <button
                      type="button"
                      disabled={
                        !props.planFeatures.advancedDiagnostics ||
                        props.generating ||
                        errorCount === 0
                      }
                      onClick={() => {
                        const summary = props.consoleEntries
                          .filter((e) => e.level === 'error')
                          .slice(-5)
                          .map((e) => `${e.message}${e.source ? ` (${e.source})` : ''}`)
                          .join('\n');
                        props.onFixConsoleWithAi(summary);
                        onOpenChange(false);
                      }}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold disabled:opacity-40"
                    >
                      <Wand2 className="w-3.5 h-3.5" />
                      <span>Ask AI to Fix Errors</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        const report = [
                          `Project: ${props.project.name} (${props.project.id})`,
                          `Stack: ${props.targetStack} · Focus: ${props.devFocus}`,
                          `Errors: ${errorCount} · Warnings: ${warnCount}`,
                          diagnosticResult ? `Bundle Check:\n${diagnosticResult}` : '',
                          props.consoleEntries
                            .map((e) => `[${e.level}] ${e.message}`)
                            .join('\n'),
                        ]
                          .filter(Boolean)
                          .join('\n\n');
                        void handleCopyText(report, 'Diagnostic report copied');
                      }}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 font-medium"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy Report</span>
                    </button>

                    {props.consoleEntries.length > 0 && (
                      <button
                        type="button"
                        onClick={props.onClearConsole}
                        className="h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 font-medium"
                      >
                        Clear Console
                      </button>
                    )}
                  </div>
                </section>
              )}

              {/* I — WORKSPACE PREFERENCES & CUSTOMIZER */}
              {categoriesToRender.includes('preferences') && (
                <section aria-label="Workspace Preferences" className="space-y-4">
                  <h3 className="font-semibold text-[11px] uppercase tracking-wider text-zinc-500 flex items-center gap-1.5">
                    <Settings className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    <span>Appearance, Audio, Notifications &amp; Customization</span>
                  </h3>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <button
                      type="button"
                      onClick={props.onToggleTheme}
                      className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 inline-flex items-center justify-center gap-1.5 font-semibold"
                    >
                      {props.theme === 'dark' ? (
                        <Sun className="w-3.5 h-3.5 text-amber-500" />
                      ) : (
                        <Moon className="w-3.5 h-3.5" />
                      )}
                      <span>{props.theme === 'dark' ? 'Light Mode' : 'Dark Mode'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        props.onSetUiDensity(
                          props.uiDensity === 'compact' ? 'comfortable' : 'compact'
                        )
                      }
                      className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold capitalize"
                    >
                      Density: {props.uiDensity}
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        props.onUpdateAudioNotifyPrefs({ soundEnabled: !props.soundEnabled })
                      }
                      className={`h-9 px-3 rounded-lg border inline-flex items-center justify-center gap-1.5 font-semibold ${
                        props.soundEnabled
                          ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300'
                          : 'border-zinc-200 dark:border-zinc-800'
                      }`}
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      <span>Sound {props.soundEnabled ? 'ON' : 'OFF'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        props.onUpdateAudioNotifyPrefs({
                          browserNotifications: !props.browserNotifications,
                        })
                      }
                      className={`h-9 px-3 rounded-lg border inline-flex items-center justify-center gap-1.5 font-semibold ${
                        props.browserNotifications
                          ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300'
                          : 'border-zinc-200 dark:border-zinc-800'
                      }`}
                    >
                      <Bell className="w-3.5 h-3.5" />
                      <span>Push {props.browserNotifications ? 'ON' : 'OFF'}</span>
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/40">
                    <label className="flex items-center gap-2 font-medium cursor-pointer">
                      <input
                        type="checkbox"
                        checked={props.soundHighVolume}
                        onChange={(e) =>
                          props.onUpdateAudioNotifyPrefs({
                            soundHighVolume: e.target.checked,
                          })
                        }
                      />
                      <span>High-Volume Sound Boost</span>
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        void playCompletionChime({
                          enabled: true,
                          volume: props.soundVolume,
                          preset: props.soundPreset,
                          highVolume: props.soundHighVolume,
                        })
                      }
                      className="h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-semibold"
                    >
                      Preview Chime
                    </button>
                  </div>

                  {/* Floating Trigger Placement + Visibility */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <span className="block text-[11px] font-medium text-zinc-500 mb-1">
                        Floating Trigger Placement
                      </span>
                      <div className="grid grid-cols-3 gap-1">
                        {(
                          [
                            { id: 'bottom-right', label: 'Bottom R' },
                            { id: 'bottom-left', label: 'Bottom L' },
                            { id: 'top-right', label: 'Top R' },
                          ] as const
                        ).map((pos) => (
                          <button
                            key={pos.id}
                            type="button"
                            onClick={() =>
                              props.onUpdatePrefs({
                                ...prefs,
                                placement: pos.id as FloatingTriggerPlacement,
                                customPosition: null,
                              })
                            }
                            className={`h-8 rounded-lg border font-medium ${
                              prefs.placement === pos.id && !prefs.customPosition
                                ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold'
                                : 'border-zinc-200 dark:border-zinc-800'
                            }`}
                          >
                            {pos.label}
                          </button>
                        ))}
                      </div>
                      {prefs.customPosition && (
                        <button
                          type="button"
                          onClick={() =>
                            props.onUpdatePrefs({ ...prefs, customPosition: null })
                          }
                          className="mt-1.5 text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                        >
                          Snap Trigger Back to Corner
                        </button>
                      )}
                    </div>

                    <div className="flex items-end gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          props.onUpdatePrefs({ ...prefs, visible: !prefs.visible })
                        }
                        className="flex-1 h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 font-medium inline-flex items-center justify-center gap-1.5"
                      >
                        {prefs.visible ? (
                          <>
                            <EyeOff className="w-3.5 h-3.5" />
                            <span>Hide Floating Trigger</span>
                          </>
                        ) : (
                          <>
                            <Eye className="w-3.5 h-3.5" />
                            <span>Show Floating Trigger</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={props.onResetPrefs}
                        className="h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 font-medium inline-flex items-center gap-1"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Reset</span>
                      </button>
                    </div>
                  </div>

                  {/* Pin / Hide / Reorder Customizer List */}
                  <div className="space-y-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[11px] uppercase tracking-wider text-zinc-500">
                        Customize Shortcuts (Pin, Hide, Reorder)
                      </span>
                      <button
                        type="button"
                        onClick={() => setCustomizeOpen((v) => !v)}
                        className="text-[11px] font-semibold text-blue-600 dark:text-blue-400"
                      >
                        {customizeOpen ? 'Collapse List' : 'Configure Items'}
                      </button>
                    </div>
                    {customizeOpen && (
                      <div className="max-h-56 overflow-y-auto divide-y divide-zinc-200 dark:divide-zinc-800 border border-zinc-200 dark:border-zinc-800 rounded-xl">
                        {prefs.orderIds.map((id) => {
                          const item = CONTROL_ACTION_REGISTRY.find((a) => a.id === id);
                          if (!item) return null;
                          const isPinned = prefs.pinnedIds.includes(id);
                          const isHidden = prefs.hiddenIds.includes(id);
                          return (
                            <div
                              key={id}
                              className="p-2.5 flex items-center justify-between gap-2 text-[11px]"
                            >
                              <div className="min-w-0">
                                <p className={`font-medium truncate ${isHidden ? 'line-through opacity-50' : ''}`}>
                                  {item.label}
                                </p>
                                <p className="text-[10px] text-zinc-500 uppercase">
                                  {item.category}
                                </p>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => moveOrder(id, -1)}
                                  aria-label={`Move ${item.label} up`}
                                  className="p-1 rounded border border-zinc-200 dark:border-zinc-800"
                                >
                                  <ArrowUp className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => moveOrder(id, 1)}
                                  aria-label={`Move ${item.label} down`}
                                  className="p-1 rounded border border-zinc-200 dark:border-zinc-800"
                                >
                                  <ArrowDown className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => togglePin(id)}
                                  aria-label={isPinned ? `Unpin ${item.label}` : `Pin ${item.label}`}
                                  className={`p-1 rounded border ${
                                    isPinned
                                      ? 'border-blue-600 bg-blue-50 text-blue-600 dark:bg-blue-950/40'
                                      : 'border-zinc-200 dark:border-zinc-800 text-zinc-500'
                                  }`}
                                >
                                  {isPinned ? (
                                    <Pin className="w-3 h-3" />
                                  ) : (
                                    <PinOff className="w-3 h-3" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => toggleHidden(id)}
                                  aria-label={isHidden ? `Show ${item.label}` : `Hide ${item.label}`}
                                  className={`p-1 rounded border ${
                                    isHidden
                                      ? 'border-amber-500 text-amber-600'
                                      : 'border-zinc-200 dark:border-zinc-800 text-zinc-500'
                                  }`}
                                >
                                  {isHidden ? (
                                    <EyeOff className="w-3 h-3" />
                                  ) : (
                                    <Eye className="w-3 h-3" />
                                  )}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </section>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
