import React, { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Archive,
  Brain,
  Code2,
  Columns2,
  ExternalLink,
  FolderGit2,
  FolderOpen,
  Globe,
  HardDrive,
  HelpCircle,
  History,
  KeyRound,
  Layers,
  Maximize2,
  Minimize2,
  Monitor,
  Play,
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
  Users,
  X,
  Zap,
} from 'lucide-react';
import { AppShell } from '../layouts/AppShell';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import {
  apiKeyVault,
  buildConnectionConfigFromProfile,
  buildConnectionConfigFromTemplate,
  getProviderAdapter,
} from '../services/ai/providers';
import {
  appendOperationHistory,
  appendProjectChat,
  applyFileOperations,
  copyProjectFile,
  createProjectFolder,
  createProjectVersion,
  deleteProject,
  deleteProjectEntry,
  getProjectChats,
  getProjectMemory,
  getProjectSummary,
  getUserSubscription,
  listEffectiveCustomPromptsForUser,
  listProjectFiles,
  listPromptTemplates,
  listProviderCatalogue,
  listUserAiConnections,
  pushNotification,
  renameOrMoveProjectEntry,
  renameProject,
  saveProjectFile,
  saveProjectMemory,
  touchAiConnectionState,
  updateProjectAiConfig,
} from '../services/firebase/rtdbService';
import {
  appendProjectActivity,
  getCollaboratorRecord,
} from '../services/firebase/teamService';
import { updateUserDisplayName } from '../services/firebase/authService';
import {
  downloadSingleProjectFile,
  exportProjectAsZip,
  extractZipIntoProject,
  uploadFilesToProject,
} from '../services/projects/zipService';
import { inferMonacoLanguage } from '../utils/pathValidation';
import { buildStorageQuotaSummary, formatBytes } from '../utils/quotaEngine';
import {
  bundlePageToSrcDoc,
  resolveRelativeAssetPath,
  validateProjectDiagnostics,
} from '../utils/previewBundler';
import {
  buildOrchestratedPrompt,
  parseFileManifest,
  parseFileOperations,
  parseSingleGeneratedFile,
} from '../utils/promptOrchestrator';
import {
  buildCompletedStepsFromOperations,
  extractCompletedStreamingFiles,
  parseStreamingBuildActivity,
  type LiveBuildStep,
} from '../utils/streamActivityParser';
import { formatCategoryBadge } from '../utils/errorClassifier';
import {
  canUserAccessProviderTemplate,
  canUserUseConnection,
  mapErrorToConnectionStatus,
} from '../utils/providerAccess';
import {
  playCompletionChime,
  playErrorAlertSound,
  triggerDevicePushNotification,
  unlockAudioForNotifications,
} from '../utils/sound';
import {
  applyProjectSettingsToHtml,
  getDefaultProjectSettings,
} from '../utils/watermark';
import {
  buildStarterTemplateFiles,
  WEBSITE_STACK_PRESETS,
} from '../constants/stackTemplates';
import type { WebsiteStackPreset } from '../utils/modelOptimization';
import { DEFAULT_PREMIUM_PLAN } from '../constants/plans';
import { sanitizeControlCenterPrefs } from '../utils/floatingControlConfig';
import {
  canEditProjectFiles,
  canPublishProject,
  canRunAiInProject,
  canUseTeamCollaboration,
  getEffectiveProjectRole,
} from '../utils/teamAccess';
import { FloatingControlCenter } from '../components/editor/FloatingControlCenter';
import { PublishModal } from '../components/editor/PublishModal';
import { VersionHistoryModal } from '../components/editor/VersionHistoryModal';
import { ProjectMemoryModal } from '../components/editor/ProjectMemoryModal';
import { PromptEnhancerModal } from '../components/editor/PromptEnhancerModal';
import { TeamCollaborationModal } from '../components/editor/TeamCollaborationModal';
import { DriveSyncModal } from '../components/editor/DriveSyncModal';
import { GitHubSyncModal } from '../components/editor/GitHubSyncModal';
import { BuildActivityCard } from '../components/editor/BuildActivityCard';
import { ClarificationCard } from '../components/editor/ClarificationCard';
import { TopFilesDrawer } from '../components/editor/TopFilesDrawer';
import {
  PreviewConsoleBar,
  type PreviewConsoleEntry,
} from '../components/editor/PreviewConsoleBar';
import { MobileStudioLayout } from '../components/editor/MobileStudioLayout';
import { MobileLandscapeStudio } from '../components/editor/MobileLandscapeStudio';
import type {
  AIConnectionProfile,
  AIErrorDetails,
  AIProviderId,
  ChatBuildStep,
  ChatMessage,
  CustomPromptItem,
  CustomPromptsConfig,
  DevelopmentFocusMode,
  FloatingControlCenterPrefs,
  GenerationMode,
  ManifestItem,
  ModelPowerLevel,
  ProjectCollaborator,
  ProjectFile,
  ProjectMemory,
  ProjectRole,
  ProjectSummary,
  PromptTemplate,
  ProviderTemplateRecord,
  SuggestedImprovement,
  ThinkingLevelOption,
  UserProfile,
  WorkspaceLayoutMode,
} from '../types/craftsite';

const MonacoEditor = lazy(() => import('@monaco-editor/react'));

export function EditorWorkspacePage() {
  const { projectId = '' } = useParams();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const initialPrompt =
    (location.state as { initialPrompt?: string })?.initialPrompt || '';

  const {
    firebaseUser,
    profile,
    subscription,
    plans,
    activePlan,
    isPremium,
    refreshUserData,
  } = useAuth();
  const { theme, toggleTheme } = useTheme();

  const requestedOwnerUid = (searchParams.get('owner') || '').trim();
  const effectiveOwnerUid =
    requestedOwnerUid && firebaseUser?.uid && requestedOwnerUid !== firebaseUser.uid
      ? requestedOwnerUid
      : firebaseUser?.uid || '';
  const isSharedWorkspace = Boolean(
    firebaseUser?.uid && effectiveOwnerUid && effectiveOwnerUid !== firebaseUser.uid
  );

  const [project, setProject] = useState<ProjectSummary | null>(null);
  const [collaboratorRecord, setCollaboratorRecord] = useState<ProjectCollaborator | null>(null);
  const [files, setFiles] = useState<ProjectFile[]>([]);
  const [memory, setMemory] = useState<ProjectMemory | null>(null);
  const [chats, setChats] = useState<ChatMessage[]>([]);
  const [activeTemplate, setActiveTemplate] = useState<PromptTemplate | null>(null);
  const [customPrompts, setCustomPrompts] = useState<CustomPromptItem[]>([]);
  const [customPromptsConfig, setCustomPromptsConfig] = useState<CustomPromptsConfig>({
    placement: 'before_context',
    updatedAt: 0,
  });
  const [catalogue, setCatalogue] = useState<ProviderTemplateRecord[]>([]);
  const [connections, setConnections] = useState<AIConnectionProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);

  // Studio Panels, Responsive Viewport, Orientation & Split Width
  const [viewportDims, setViewportDims] = useState<{ width: number; height: number }>(() =>
    typeof window !== 'undefined'
      ? { width: window.innerWidth, height: window.innerHeight }
      : { width: 1440, height: 900 }
  );
  const [workspaceViewMode, setWorkspaceViewMode] = useState<WorkspaceLayoutMode>(
    profile?.preferences?.defaultWorkspaceLayout || 'auto'
  );
  const [uiDensity, setUiDensity] = useState<'comfortable' | 'compact'>(
    profile?.preferences?.uiDensity || 'comfortable'
  );
  const [controlCenterOpen, setControlCenterOpen] = useState(false);
  const [floatingPrefs, setFloatingPrefs] = useState<Required<FloatingControlCenterPrefs>>(() =>
    sanitizeControlCenterPrefs(profile?.preferences?.floatingControlCenter)
  );
  const [filesDrawerOpen, setFilesDrawerOpen] = useState(false);
  const [rightTab, setRightTab] = useState<'preview' | 'split' | 'code'>(
    profile?.preferences?.defaultRightTab || 'preview'
  );
  const [fullscreenPane, setFullscreenPane] = useState<'left' | 'right' | null>(null);
  const [chatPanePct, setChatPanePct] = useState<number>(
    profile?.preferences?.chatPaneRatio || 60
  );
  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const draggingSplitRef = useRef(false);
  const monacoEditorRef = useRef<{
    getAction?: (id: string) => { run?: () => void } | undefined;
    trigger?: (source: string, handlerId: string, payload?: unknown) => void;
  } | null>(null);

  // AI Builder Controls (per-project persisted provider, connectionId, model, powerLevel, clarificationMode)
  const [vaultTick, setVaultTick] = useState(0);
  const [providerId, setProviderId] = useState<AIProviderId>(
    profile?.preferences?.defaultProvider || 'gemini'
  );
  const [selectedConnectionId, setSelectedConnectionId] = useState<string>(
    profile?.preferences?.defaultConnectionId || ''
  );
  const [projectModel, setProjectModel] = useState<string>(
    profile?.preferences?.defaultModel || ''
  );
  const [generationMode, setGenerationMode] = useState<GenerationMode>('stream');
  const [powerLevel, setPowerLevel] = useState<ModelPowerLevel>(
    profile?.preferences?.defaultPowerLevel || 'balanced'
  );
  const [targetStack, setTargetStack] = useState<WebsiteStackPreset>('auto');
  const [devFocus, setDevFocus] = useState<DevelopmentFocusMode>('general');
  const [temperatureOverride, setTemperatureOverride] = useState<number | undefined>(
    undefined
  );
  const [maxTokensOverride, setMaxTokensOverride] = useState<number | undefined>(
    undefined
  );
  const [autoPreviewEnabled, setAutoPreviewEnabled] = useState<boolean>(true);
  const [showActivityLogs, setShowActivityLogs] = useState<boolean>(true);
  const [clarificationMode, setClarificationMode] = useState<boolean>(
    profile?.preferences?.defaultClarificationMode ?? false
  );
  const [promptInput, setPromptInput] = useState(initialPrompt);
  const [generating, setGenerating] = useState(false);
  const [streamStatus, setStreamStatus] = useState<string>('');
  const [streamText, setStreamText] = useState<string>('');
  const [streamPhase, setStreamPhase] = useState<
    'connecting' | 'thinking' | 'streaming' | 'saving'
  >('connecting');
  const [thoughtChars, setThoughtChars] = useState<number>(0);
  const [contextWarning, setContextWarning] = useState<string | null>(null);
  const [manifestItems, setManifestItems] = useState<ManifestItem[]>([]);
  const [lastSubmittedPrompt, setLastSubmittedPrompt] = useState<string>('');
  const [runProgress, setRunProgress] = useState<{
    runId: string;
    operation: string;
    activeFile?: string;
    startedAt: number;
    completedAt?: number;
  } | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiErrorDetails, setAiErrorDetails] = useState<AIErrorDetails | null>(null);
  const [latestSuggestions, setLatestSuggestions] = useState<SuggestedImprovement[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const playedChimeRunRef = useRef<string | null>(null);
  const chatBottomRef = useRef<HTMLDivElement | null>(null);

  // Prompt Enhancer & Inline Key Replacement Modal
  const [enhancerOpen, setEnhancerOpen] = useState(false);
  const [keyReplaceOpen, setKeyReplaceOpen] = useState(false);
  const [replacementKeyInput, setReplacementKeyInput] = useState('');
  const [replacingKey, setReplacingKey] = useState(false);
  const [keyReplaceError, setKeyReplaceError] = useState<string | null>(null);

  // File Manager & Monaco State
  const [fileSearch, setFileSearch] = useState('');
  const [selectedFolder, setSelectedFolder] = useState('');
  const [openTabs, setOpenTabs] = useState<string[]>([]);
  const [activeFilePath, setActiveFilePath] = useState<string>('index.html');
  const [draftBuffers, setDraftBuffers] = useState<Record<string, string>>({});
  const [fileConflicts, setFileConflicts] = useState<Record<string, string>>({});
  const [clarificationWarningOpen, setClarificationWarningOpen] = useState(false);
  const [savingFile, setSavingFile] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const fileUploadRef = useRef<HTMLInputElement | null>(null);
  const zipUploadRef = useRef<HTMLInputElement | null>(null);

  // Preview Controls & Runtime Console
  const [viewport, setViewport] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');
  const [previewOrientation, setPreviewOrientation] = useState<'portrait' | 'landscape'>(
    'portrait'
  );
  const [previewZoom, setPreviewZoom] = useState<75 | 100 | 125>(100);
  const [previewPage, setPreviewPage] = useState<string>('index.html');
  const [previewNonce, setPreviewNonce] = useState(0);
  const [consoleEntries, setConsoleEntries] = useState<PreviewConsoleEntry[]>([]);
  const [consoleExpanded, setConsoleExpanded] = useState(false);

  // Modals
  const [publishOpen, setPublishOpen] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [teamOpen, setTeamOpen] = useState(false);
  const [driveOpen, setDriveOpen] = useState(false);
  const [githubOpen, setGithubOpen] = useState(false);
  const [fileDialog, setFileDialog] = useState<
    | null
    | {
        kind: 'new-file' | 'new-folder' | 'rename' | 'copy' | 'delete' | 'discard-tab';
        title: string;
        description?: string;
        inputValue?: string;
        target?: ProjectFile;
        tabPath?: string;
      }
  >(null);

  const projectRole: ProjectRole = useMemo(
    () =>
      getEffectiveProjectRole({
        currentUid: firebaseUser?.uid,
        project,
        collaborator: collaboratorRecord,
      }),
    [firebaseUser?.uid, project, collaboratorRecord]
  );
  const canModifyWorkspaceFiles = canEditProjectFiles(projectRole);
  const canUseWorkspaceAi = canRunAiInProject(projectRole);
  const canPublishSite = canPublishProject(projectRole, project?.settings?.allowEditorsPublish);
  const canEditCode = Boolean(activePlan.features.manualSourceEdit) && canModifyWorkspaceFiles;

  const logProjectActivity = (
    action: string,
    category: 'team' | 'file' | 'ai' | 'publish',
    detail: string
  ) => {
    if (!firebaseUser || !project || !effectiveOwnerUid) return;
    void appendProjectActivity({
      ownerUid: effectiveOwnerUid,
      projectId: project.id,
      actorUid: firebaseUser.uid,
      actorName: profile?.name || firebaseUser.email || 'CraftSite User',
      actorEmail: firebaseUser.email || '',
      action,
      category,
      detail,
    });
  };

  useEffect(() => {
    return apiKeyVault.subscribe(() => setVaultTick((t) => t + 1));
  }, []);

  // Reactive orientation + breakpoint viewport tracking
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sync = () =>
      setViewportDims({ width: window.innerWidth, height: window.innerHeight });
    sync();
    window.addEventListener('resize', sync);
    window.addEventListener('orientationchange', sync);
    return () => {
      window.removeEventListener('resize', sync);
      window.removeEventListener('orientationchange', sync);
    };
  }, []);

  // Desktop split resizer mouse handlers
  useEffect(() => {
    const onMove = (ev: MouseEvent) => {
      if (!draggingSplitRef.current || !splitContainerRef.current) return;
      const rect = splitContainerRef.current.getBoundingClientRect();
      if (rect.width <= 0) return;
      const pct = ((ev.clientX - rect.left) / rect.width) * 100;
      setChatPanePct(Math.max(34, Math.min(72, Math.round(pct))));
    };
    const onUp = () => {
      draggingSplitRef.current = false;
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, []);

  const templatesMap = useMemo<Record<string, ProviderTemplateRecord>>(
    () => Object.fromEntries(catalogue.map((t) => [t.id, t])),
    [catalogue]
  );

  const permittedCatalogue = useMemo(
    () => catalogue.filter((tpl) => canUserAccessProviderTemplate(tpl, isPremium)),
    [catalogue, isPremium]
  );

  const activeConnection = useMemo(
    () => connections.find((c) => c.id === selectedConnectionId) || null,
    [connections, selectedConnectionId]
  );

  const activeProviderTemplate = useMemo(
    () => templatesMap[activeConnection?.templateId || providerId] || null,
    [templatesMap, activeConnection?.templateId, providerId]
  );

  const vaultKey = activeConnection ? activeConnection.id : providerId;

  const activeConnectionConfig = useMemo(
    () =>
      activeConnection
        ? buildConnectionConfigFromProfile(activeConnection)
        : activeProviderTemplate
          ? buildConnectionConfigFromTemplate(activeProviderTemplate)
          : undefined,
    [activeConnection, activeProviderTemplate]
  );

  const activeAdapter = useMemo(
    () =>
      getProviderAdapter({
        providerId: activeConnection?.templateId || providerId,
        connection: activeConnection,
        template: activeProviderTemplate,
      }),
    [providerId, activeConnection, activeProviderTemplate]
  );

  const activeDisplayName = activeConnection
    ? `${activeConnection.name} (${activeConnection.providerName})`
    : activeProviderTemplate?.name || activeAdapter.name;

  const isOfficialGeminiPath =
    !activeConnection &&
    providerId === 'gemini' &&
    (!activeProviderTemplate?.baseUrl ||
      activeProviderTemplate.baseUrl.startsWith(
        'https://generativelanguage.googleapis.com'
      ));

  const providerAccessCheck = useMemo(() => {
    const customAllowed = Boolean(activePlan.features.customProviders);
    if (activeConnection) {
      return canUserUseConnection(
        activeConnection,
        templatesMap,
        isPremium,
        customAllowed
      );
    }
    const tpl = templatesMap[providerId];
    if (tpl && !canUserAccessProviderTemplate(tpl, isPremium)) {
      if (!tpl.enabled) {
        return {
          allowed: false,
          reason: `${tpl.name} is currently disabled by a CraftSite administrator. Your project files and memory remain intact.`,
        };
      }
      return {
        allowed: false,
        reason:
          tpl.accessLevel === 'premium_only'
            ? `${tpl.name} requires an active CraftSite Premium subscription.`
            : `${tpl.name} is currently restricted to Free tier accounts by administrator policy.`,
      };
    }
    return { allowed: true };
  }, [activeConnection, templatesMap, providerId, isPremium, activePlan.features.customProviders]);

  useEffect(() => {
    const existing = apiKeyVault.get(vaultKey);
    let active = true;

    const preferredManual =
      activeConnection?.manualModelId || activeConnection?.selectedModel || '';

    if (isOfficialGeminiPath) {
      if (existing?.verified && existing.models.length > 0) {
        if (
          projectModel &&
          existing.selectedModel !== projectModel &&
          existing.models.some(
            (m) => m.id === projectModel && m.isCompatibleForCodeGen !== false
          )
        ) {
          apiKeyVault.update('gemini', { selectedModel: projectModel });
        }
        return;
      }
      const key = existing?.apiKey || '';
      activeAdapter
        .listModels(key, undefined, activeConnectionConfig)
        .then((models) => {
          if (!active || models.length === 0) return;
          const compat = models.filter((m) => m.isCompatibleForCodeGen !== false);
          const preferred =
            compat.find((m) => m.id === projectModel)?.id ||
            compat.find((m) => m.id === existing?.selectedModel)?.id ||
            compat.find((m) => m.id === 'gemini-4-hydrogen')?.id ||
            compat[0]?.id ||
            models[0].id;
          apiKeyVault.set('gemini', {
            apiKey: key,
            verified: true,
            models,
            selectedModel: preferred,
            rateLimitInfo: existing?.rateLimitInfo,
          });
        })
        .catch((err) => {
          if (!active) return;
          setAiError(activeAdapter.normalizeError(err));
        });
    } else if (existing?.apiKey) {
      if (existing.verified && (existing.models.length > 0 || preferredManual)) {
        const target = projectModel || preferredManual;
        if (
          target &&
          existing.selectedModel !== target &&
          (existing.models.some(
            (m) => m.id === target && m.isCompatibleForCodeGen !== false
          ) ||
            target === preferredManual)
        ) {
          apiKeyVault.update(vaultKey, { selectedModel: target });
        }
        return;
      }
      activeAdapter
        .listModels(existing.apiKey, undefined, activeConnectionConfig)
        .then((models) => {
          if (!active) return;
          const fallbackManual =
            preferredManual &&
            !models.some((m) => m.id === preferredManual)
              ? [
                  {
                    id: preferredManual,
                    name: preferredManual,
                    provider: activeConnection?.templateId || providerId,
                    supportsStreaming:
                      activeConnection?.supportedCapabilities?.streaming ?? true,
                    isCompatibleForCodeGen: true,
                  },
                ]
              : [];
          const combined = [...models, ...fallbackManual];
          if (combined.length === 0) return;
          const compat = combined.filter((m) => m.isCompatibleForCodeGen !== false);
          const preferred =
            compat.find((m) => m.id === projectModel)?.id ||
            compat.find((m) => m.id === existing.selectedModel)?.id ||
            compat.find((m) => m.id === preferredManual)?.id ||
            compat[0]?.id ||
            combined[0].id;
          apiKeyVault.set(vaultKey, {
            ...existing,
            verified: true,
            models: combined,
            selectedModel: preferred,
          });
        })
        .catch(() => {
          if (active && preferredManual) {
            apiKeyVault.set(vaultKey, {
              ...existing,
              verified: true,
              models: [
                {
                  id: preferredManual,
                  name: preferredManual,
                  provider: activeConnection?.templateId || providerId,
                  supportsStreaming:
                    activeConnection?.supportedCapabilities?.streaming ?? true,
                  isCompatibleForCodeGen: true,
                },
              ],
              selectedModel: projectModel || preferredManual,
            });
          }
        });
    }

    return () => {
      active = false;
    };
  }, [
    vaultKey,
    providerId,
    projectModel,
    isOfficialGeminiPath,
    activeConnection?.id,
    activeConnection?.manualModelId,
    activeConnection?.selectedModel,
    activeConnectionConfig,
    activeAdapter,
  ]);

  const providerSession = useMemo(
    () => apiKeyVault.get(vaultKey),
    [vaultKey, vaultTick]
  );

  const selectedModelInfo = useMemo(
    () =>
      providerSession?.models.find((m) => m.id === providerSession.selectedModel),
    [providerSession]
  );

  const powerToThinkingLevel = (level: ModelPowerLevel): ThinkingLevelOption => {
    if (level === 'fast') return 'LOW';
    if (level === 'high') return 'HIGH';
    if (level === 'max') return 'XHIGH';
    return 'DEFAULT';
  };

  const persistUserPreferences = (patch: Partial<NonNullable<UserProfile['preferences']>>) => {
    if (!firebaseUser || !profile) return;
    void updateUserDisplayName(firebaseUser.uid, profile.name, patch)
      .then(() => refreshUserData())
      .catch(() => {});
  };

  const persistProjectAiConfig = (next: {
    provider?: AIProviderId;
    connectionId?: string;
    model?: string;
    powerLevel?: ModelPowerLevel;
    clarificationMode?: boolean;
    devFocus?: DevelopmentFocusMode;
    targetStack?: WebsiteStackPreset;
    generationMode?: GenerationMode;
    autoPreview?: boolean;
    showActivityLogs?: boolean;
    temperature?: number;
    maxTokens?: number;
  }) => {
    if (!firebaseUser || !project || !effectiveOwnerUid || !canModifyWorkspaceFiles) return;
    const resolvedConnId =
      next.connectionId !== undefined
        ? next.connectionId || undefined
        : selectedConnectionId || undefined;
    const nextConfig = {
      provider: next.provider ?? providerId,
      connectionId: resolvedConnId,
      model: next.model ?? projectModel ?? providerSession?.selectedModel,
      powerLevel: next.powerLevel ?? powerLevel,
      clarificationMode:
        next.clarificationMode !== undefined
          ? next.clarificationMode
          : clarificationMode,
      devFocus: next.devFocus ?? devFocus,
      targetStack: next.targetStack ?? targetStack,
      generationMode: next.generationMode ?? generationMode,
      autoPreview: next.autoPreview !== undefined ? next.autoPreview : autoPreviewEnabled,
      showActivityLogs:
        next.showActivityLogs !== undefined ? next.showActivityLogs : showActivityLogs,
      temperature: 'temperature' in next ? next.temperature : temperatureOverride,
      maxTokens: 'maxTokens' in next ? next.maxTokens : maxTokensOverride,
    };
    setProject((prev) =>
      prev
        ? {
            ...prev,
            settings: {
              ...getDefaultProjectSettings(prev),
              aiConfig: nextConfig,
            },
          }
        : prev
    );
    void updateProjectAiConfig({
      uid: effectiveOwnerUid,
      projectId: project.id,
      aiConfig: nextConfig,
    }).catch(() => {});
  };

  const handleSelectProviderOrConnection = (val: string) => {
    if (val.startsWith('conn:')) {
      const connId = val.slice(5);
      const conn = connections.find((c) => c.id === connId);
      const nextProv = conn?.templateId || providerId;
      const sessModel =
        apiKeyVault.get(connId)?.selectedModel ||
        conn?.selectedModel ||
        conn?.manualModelId ||
        '';
      setSelectedConnectionId(connId);
      setProviderId(nextProv);
      setProjectModel(sessModel);
      setAiError(null);
      setAiErrorDetails(null);
      persistProjectAiConfig({
        provider: nextProv,
        connectionId: connId,
        model: sessModel,
        powerLevel,
      });
    } else if (val.startsWith('prov:')) {
      const nextProv = val.slice(5) as AIProviderId;
      const sessModel = apiKeyVault.get(nextProv)?.selectedModel || '';
      setSelectedConnectionId('');
      setProviderId(nextProv);
      setProjectModel(sessModel);
      setAiError(null);
      setAiErrorDetails(null);
      persistProjectAiConfig({
        provider: nextProv,
        connectionId: '',
        model: sessModel,
        powerLevel,
      });
    }
  };

  const handleSelectModel = (nextModel: string) => {
    setProjectModel(nextModel);
    apiKeyVault.update(vaultKey, { selectedModel: nextModel });
    persistProjectAiConfig({
      provider: providerId,
      connectionId: selectedConnectionId || undefined,
      model: nextModel,
      powerLevel,
    });
    if (activeConnection && firebaseUser) {
      void touchAiConnectionState(firebaseUser.uid, activeConnection.id, {
        selectedModel: nextModel,
      });
    }
  };

  const handleSetPowerLevel = (nextPower: ModelPowerLevel) => {
    setPowerLevel(nextPower);
    persistProjectAiConfig({
      provider: providerId,
      connectionId: selectedConnectionId || undefined,
      model: providerSession?.selectedModel || projectModel,
      powerLevel: nextPower,
    });
  };

  const handleToggleClarificationMode = () => {
    const next = !clarificationMode;
    if (next && !profile?.preferences?.clarificationWarningAccepted) {
      setClarificationWarningOpen(true);
      return;
    }
    setClarificationMode(next);
    persistProjectAiConfig({ clarificationMode: next });
  };

  const confirmEnableClarificationMode = () => {
    setClarificationWarningOpen(false);
    setClarificationMode(true);
    persistProjectAiConfig({ clarificationMode: true });
    persistUserPreferences({ clarificationWarningAccepted: true });
  };

  // Load project data (owned or shared) + tier-authorized custom prompts + provider catalogue + user connections
  useEffect(() => {
    if (!firebaseUser || !projectId || !effectiveOwnerUid) return;
    let mounted = true;
    setLoading(true);
    setCollaboratorRecord(null);

    Promise.all([
      getProjectSummary(effectiveOwnerUid, projectId),
      listProjectFiles(effectiveOwnerUid, projectId),
      getProjectMemory(effectiveOwnerUid, projectId),
      getProjectChats(effectiveOwnerUid, projectId),
      listPromptTemplates().catch(() => []),
      listProviderCatalogue().catch(() => []),
      listUserAiConnections(firebaseUser.uid).catch(() => []),
      listEffectiveCustomPromptsForUser(firebaseUser.uid).catch(() => ({
        prompts: [],
        config: { placement: 'before_context' as const, updatedAt: 0 },
      })),
      isSharedWorkspace
        ? getCollaboratorRecord(effectiveOwnerUid, projectId, firebaseUser.uid)
        : Promise.resolve(null),
      isSharedWorkspace ? getUserSubscription(effectiveOwnerUid) : Promise.resolve(null),
    ])
      .then(
        ([
          proj,
          fileList,
          mem,
          chatList,
          templates,
          catList,
          connList,
          customRes,
          collabRec,
          ownerSub,
        ]) => {
          if (!mounted) return;
          if (!proj) {
            setPageError('Project not found.');
            setLoading(false);
            return;
          }

          if (isSharedWorkspace) {
            const premiumPlanConfig = plans.premium || DEFAULT_PREMIUM_PLAN;
            const myTeamCheck = canUseTeamCollaboration({
              subscription,
              premiumPlan: premiumPlanConfig,
            });
            const ownerTeamCheck = canUseTeamCollaboration({
              subscription: ownerSub,
              premiumPlan: premiumPlanConfig,
            });
            if (!collabRec) {
              setPageError(
                'You do not have collaborator access to this shared project. Ask the owner for an invitation or open an access link.'
              );
              setLoading(false);
              return;
            }
            if (!myTeamCheck.allowed) {
              setPageError(
                myTeamCheck.reason ||
                  'Your account requires an active CraftSite Premium subscription to access shared team projects.'
              );
              setLoading(false);
              return;
            }
            if (!ownerTeamCheck.allowed) {
              setPageError(
                'Shared team collaboration is temporarily unavailable because the project owner does not have an active Premium subscription.'
              );
              setLoading(false);
              return;
            }
            setCollaboratorRecord(collabRec);
          } else {
            setCollaboratorRecord(null);
          }

          setProject(proj);
          setFiles(fileList);
          setMemory(mem);
          setChats(chatList);
          setCatalogue(catList);
          setConnections(connList);

          // Apply per-project saved AI connection / provider / model / power config
          const savedAi = proj.settings?.aiConfig;
          let initialConnId = '';
          let initialProv: AIProviderId =
            savedAi?.provider || profile?.preferences?.defaultProvider || 'gemini';

          if (savedAi?.connectionId) {
            const matched = connList.find((c) => c.id === savedAi.connectionId);
            if (matched) {
              initialConnId = matched.id;
              initialProv = matched.templateId || initialProv;
            }
          } else if (!savedAi?.provider && profile?.preferences?.defaultConnectionId) {
            const prefConn = connList.find(
              (c) => c.id === profile.preferences?.defaultConnectionId
            );
            if (prefConn) {
              initialConnId = prefConn.id;
              initialProv = prefConn.templateId || initialProv;
            }
          }

          setSelectedConnectionId(initialConnId);
          setProviderId(initialProv);
          if (savedAi?.powerLevel) {
            setPowerLevel(savedAi.powerLevel);
          }
          if (typeof savedAi?.clarificationMode === 'boolean') {
            setClarificationMode(savedAi.clarificationMode);
          }
          if (savedAi?.devFocus) {
            setDevFocus(savedAi.devFocus);
          }
          if (savedAi?.targetStack) {
            setTargetStack(savedAi.targetStack);
          }
          if (savedAi?.generationMode) {
            setGenerationMode(savedAi.generationMode);
          }
          if (typeof savedAi?.autoPreview === 'boolean') {
            setAutoPreviewEnabled(savedAi.autoPreview);
          }
          if (typeof savedAi?.showActivityLogs === 'boolean') {
            setShowActivityLogs(savedAi.showActivityLogs);
          }
          if (typeof savedAi?.temperature === 'number') {
            setTemperatureOverride(savedAi.temperature);
          }
          if (typeof savedAi?.maxTokens === 'number') {
            setMaxTokensOverride(savedAi.maxTokens);
          }

          const matchedConn = connList.find((c) => c.id === initialConnId);
          const initialModel =
            savedAi?.model || matchedConn?.selectedModel || matchedConn?.manualModelId || '';
          if (initialModel) {
            setProjectModel(initialModel);
            const targetVaultKey = initialConnId || initialProv;
            const curSess = apiKeyVault.get(targetVaultKey);
            if (
              curSess?.models.some(
                (m) => m.id === initialModel && m.isCompatibleForCodeGen !== false
              )
            ) {
              apiKeyVault.update(targetVaultKey, { selectedModel: initialModel });
            }
          }

          const lastWithSug = [...chatList]
            .reverse()
            .find((m) => m.role === 'assistant' && m.suggestions && m.suggestions.length > 0);
          if (lastWithSug?.suggestions) {
            setLatestSuggestions(lastWithSug.suggestions);
          }
          const activeTpl = templates.find((t) => t.active) || templates[0] || null;
          setActiveTemplate(activeTpl);
          setCustomPrompts(customRes.prompts);
          setCustomPromptsConfig(customRes.config);

          const firstFile =
            fileList.find((f) => f.path === 'index.html') ||
            fileList.find((f) => f.type === 'file');
          if (firstFile) {
            setActiveFilePath(firstFile.path);
            setOpenTabs([firstFile.path]);
          }
          setPageError(null);
        }
      )
      .catch((err) => {
        if (!mounted) return;
        setPageError(err instanceof Error ? err.message : 'Unable to load project.');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [
    firebaseUser?.uid,
    projectId,
    effectiveOwnerUid,
    isSharedWorkspace,
    subscription?.plan,
    subscription?.status,
    plans.premium?.features?.teamCollaboration,
    plans.premium?.features?.projectSharing,
  ]);

  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chats.length, streamText]);

  // Preview multi-page link bridge + runtime console telemetry
  useEffect(() => {
    const onMsg = (ev: MessageEvent) => {
      if (ev.data?.type === 'craftsite-preview-nav' && ev.data?.href) {
        const nextPath = resolveRelativeAssetPath(
          ev.data.currentPath || previewPage,
          ev.data.href
        );
        setPreviewPage(nextPath || 'index.html');
      } else if (ev.data?.type === 'craftsite-preview-console' && ev.data?.message) {
        const msg = String(ev.data.message);
        const src = ev.data.source ? String(ev.data.source) : '';
        const rawLevel = ev.data.level;
        const level =
          rawLevel === 'warn'
            ? 'warn'
            : rawLevel === 'log' || rawLevel === 'info'
              ? 'log'
              : 'error';
        setConsoleEntries((prev) => {
          const last = prev[prev.length - 1];
          if (last && last.message === msg && Date.now() - last.timestamp < 1500) {
            return prev;
          }
          return [
            ...prev.slice(-24),
            {
              id: `con-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              level,
              message: msg,
              source: src,
              timestamp: Date.now(),
            },
          ];
        });
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [previewPage]);

  // Keyboard shortcuts: Ctrl/Cmd + S (save code) and Ctrl/Cmd + Shift + E (Prompt Enhancer) — NEVER Tab
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        if ((rightTab === 'code' || rightTab === 'split') && activeFilePath) {
          e.preventDefault();
          void handleSaveCurrentFile();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        if (promptInput.trim() && !generating) {
          setEnhancerOpen(true);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  // Unsaved changes guard before closing browser tab
  const hasUnsavedChanges = Object.keys(draftBuffers).some((p) => {
    const orig = files.find((f) => f.path === p);
    return orig && draftBuffers[p] !== orig.content;
  });

  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (hasUnsavedChanges) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [hasUnsavedChanges]);

  const activeFile = useMemo(
    () => files.find((f) => f.type === 'file' && f.path === activeFilePath) || null,
    [files, activeFilePath]
  );

  const editorValue = activeFile
    ? draftBuffers[activeFile.path] ?? activeFile.content
    : '';

  const isFileDirty = Boolean(
    activeFile &&
      draftBuffers[activeFile.path] !== undefined &&
      draftBuffers[activeFile.path] !== activeFile.content
  );

  const openFileTab = (path: string) => {
    setActiveFilePath(path);
    setOpenTabs((prev) => (prev.includes(path) ? prev : [...prev, path]));
    setRightTab((prev) => (prev === 'preview' ? 'split' : prev));
  };

  const executeCloseFileTab = (path: string) => {
    setDraftBuffers((prev) => {
      const copy = { ...prev };
      delete copy[path];
      return copy;
    });
    setOpenTabs((prev) => {
      const next = prev.filter((p) => p !== path);
      if (activeFilePath === path) {
        setActiveFilePath(next[0] || '');
      }
      return next;
    });
  };

  const closeFileTab = (path: string) => {
    const orig = files.find((f) => f.path === path);
    if (
      orig &&
      draftBuffers[path] !== undefined &&
      draftBuffers[path] !== orig.content
    ) {
      setFileDialog({
        kind: 'discard-tab',
        title: 'Discard unsaved changes?',
        description: `Closing "${path}" will discard your unsaved edits in this tab.`,
        tabPath: path,
      });
      return;
    }
    executeCloseFileTab(path);
  };

  const handleSaveCurrentFile = async () => {
    if (!firebaseUser || !project || !activeFile || !effectiveOwnerUid) return;
    if (!canModifyWorkspaceFiles) {
      setFileError('View-only collaborator role cannot save project file changes.');
      return;
    }
    if (!activePlan.features.manualSourceEdit) {
      setFileError(
        'Manual code editing requires CraftSite Premium. Free users can inspect code or use the AI Builder to update files.'
      );
      return;
    }
    const nextContent = draftBuffers[activeFile.path];
    if (nextContent === undefined || nextContent === activeFile.content) return;

    setSavingFile(true);
    setFileError(null);
    try {
      const nextFiles = await saveProjectFile({
        uid: effectiveOwnerUid,
        projectId: project.id,
        rawPath: activeFile.path,
        content: nextContent,
        limits: activePlan.limits,
        existingFiles: files,
      });
      setFiles(nextFiles);
      setDraftBuffers((prev) => {
        const copy = { ...prev };
        delete copy[activeFile.path];
        return copy;
      });
      setPreviewNonce((n) => n + 1);
      logProjectActivity('Saved source file', 'file', activeFile.path);
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSavingFile(false);
    }
  };

  // File Manager operations
  const handleNewFile = (parentFolder = selectedFolder) => {
    if (!canModifyWorkspaceFiles) {
      setFileError('Viewers cannot create new files in shared projects.');
      return;
    }
    const prefix = parentFolder ? `${parentFolder}/` : '';
    setFileDialog({
      kind: 'new-file',
      title: 'Create New File',
      description: parentFolder
        ? `Creating inside folder "${parentFolder}/".`
        : 'Enter a relative file path (e.g. contact.html or assets/css/extra.css).',
      inputValue: prefix,
    });
  };

  const handleNewFolder = (parentFolder = selectedFolder) => {
    if (!canModifyWorkspaceFiles) {
      setFileError('Viewers cannot create folders in shared projects.');
      return;
    }
    const prefix = parentFolder ? `${parentFolder}/` : '';
    setFileDialog({
      kind: 'new-folder',
      title: 'Create New Folder',
      description: parentFolder
        ? `Creating subfolder inside "${parentFolder}/".`
        : 'Enter a relative folder path (e.g. assets/images).',
      inputValue: prefix,
    });
  };

  const handleDropMoveEntry = async (
    sourcePath: string,
    destinationFolder: string
  ) => {
    if (!firebaseUser || !project || !effectiveOwnerUid || !canModifyWorkspaceFiles) return;
    const entry = files.find((f) => f.path === sourcePath);
    if (!entry) return;
    const fileName = entry.path.split('/').pop() || entry.name;
    const nextPath = destinationFolder ? `${destinationFolder}/${fileName}` : fileName;
    if (nextPath === entry.path) return;
    setFileError(null);
    try {
      const nextFiles = await renameOrMoveProjectEntry({
        uid: effectiveOwnerUid,
        projectId: project.id,
        target: entry,
        newRawPath: nextPath,
        limits: activePlan.limits,
        existingFiles: files,
      });
      setFiles(nextFiles);
      if (activeFilePath === entry.path) setActiveFilePath(nextPath);
      setOpenTabs((prev) => prev.map((p) => (p === entry.path ? nextPath : p)));
      setPreviewNonce((n) => n + 1);
      logProjectActivity('Moved file/folder', 'file', `${entry.path} -> ${nextPath}`);
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Move failed.');
    }
  };

  const handleRenameEntry = (entry: ProjectFile) => {
    if (!canModifyWorkspaceFiles) {
      setFileError('Viewers cannot rename files in shared projects.');
      return;
    }
    setFileDialog({
      kind: 'rename',
      title: `Rename or Move ${entry.type === 'folder' ? 'Folder' : 'File'}`,
      description: 'Enter the new relative path inside your project.',
      inputValue: entry.path,
      target: entry,
    });
  };

  const handleCopyEntry = (entry: ProjectFile) => {
    if (entry.type !== 'file') return;
    if (!canModifyWorkspaceFiles) {
      setFileError('Viewers cannot copy files in shared projects.');
      return;
    }
    setFileDialog({
      kind: 'copy',
      title: 'Copy File',
      description: 'Enter the destination relative path for the copy.',
      inputValue: `${entry.path}.copy`,
      target: entry,
    });
  };

  const handleDeleteEntry = (entry: ProjectFile) => {
    if (!canModifyWorkspaceFiles) {
      setFileError('Viewers cannot delete files in shared projects.');
      return;
    }
    setFileDialog({
      kind: 'delete',
      title: `Delete ${entry.type === 'folder' ? 'Folder' : 'File'}`,
      description: `Permanently delete "${entry.path}" from this project?`,
      target: entry,
    });
  };

  const handleConfirmFileDialog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fileDialog || !firebaseUser || !project || !effectiveOwnerUid) return;
    const dialog = fileDialog;
    setFileError(null);

    try {
      if (dialog.kind === 'discard-tab' && dialog.tabPath) {
        executeCloseFileTab(dialog.tabPath);
        setFileDialog(null);
        return;
      }

      if (!canModifyWorkspaceFiles) {
        setFileError('Viewers cannot modify files in shared projects.');
        setFileDialog(null);
        return;
      }

      if (dialog.kind === 'new-file') {
        const raw = (dialog.inputValue || '').trim();
        if (!raw) return;
        const nextFiles = await saveProjectFile({
          uid: effectiveOwnerUid,
          projectId: project.id,
          rawPath: raw,
          content: raw.endsWith('.html')
            ? '<!doctype html>\n<html lang="en">\n<head><meta charset="UTF-8" /><title>New Page</title></head>\n<body><main><h1>New Page</h1></main></body>\n</html>'
            : '',
          limits: activePlan.limits,
          existingFiles: files,
        });
        setFiles(nextFiles);
        const created = nextFiles.find((f) =>
          f.path.endsWith(raw.replace(/^\/+/, ''))
        );
        if (created) openFileTab(created.path);
        logProjectActivity('Created file', 'file', raw);
      } else if (dialog.kind === 'new-folder') {
        const raw = (dialog.inputValue || '').trim();
        if (!raw) return;
        const nextFiles = await createProjectFolder({
          uid: effectiveOwnerUid,
          projectId: project.id,
          rawPath: raw,
          limits: activePlan.limits,
          existingFiles: files,
        });
        setFiles(nextFiles);
        logProjectActivity('Created folder', 'file', raw);
      } else if (dialog.kind === 'rename' && dialog.target) {
        const nextPath = (dialog.inputValue || '').trim();
        if (!nextPath || nextPath === dialog.target.path) {
          setFileDialog(null);
          return;
        }
        const nextFiles = await renameOrMoveProjectEntry({
          uid: effectiveOwnerUid,
          projectId: project.id,
          target: dialog.target,
          newRawPath: nextPath,
          limits: activePlan.limits,
          existingFiles: files,
        });
        setFiles(nextFiles);
        const normalized = nextPath.replace(/^\/+/, '');
        setOpenTabs((prev) =>
          prev.map((p) => (p === dialog.target?.path ? normalized : p))
        );
        if (activeFilePath === dialog.target.path) {
          setActiveFilePath(normalized);
        }
        logProjectActivity('Renamed file/folder', 'file', `${dialog.target.path} -> ${normalized}`);
      } else if (dialog.kind === 'copy' && dialog.target) {
        const dest = (dialog.inputValue || '').trim();
        if (!dest) return;
        const nextFiles = await copyProjectFile({
          uid: effectiveOwnerUid,
          projectId: project.id,
          source: dialog.target,
          destinationRawPath: dest,
          limits: activePlan.limits,
          existingFiles: files,
        });
        setFiles(nextFiles);
        logProjectActivity('Copied file', 'file', `${dialog.target.path} -> ${dest}`);
      } else if (dialog.kind === 'delete' && dialog.target) {
        const target = dialog.target;
        const nextFiles = await deleteProjectEntry({
          uid: effectiveOwnerUid,
          projectId: project.id,
          target,
          existingFiles: files,
        });
        setFiles(nextFiles);
        setOpenTabs((prev) =>
          prev.filter((p) => p !== target.path && !p.startsWith(`${target.path}/`))
        );
        if (activeFilePath === target.path) setActiveFilePath('');
        setPreviewNonce((n) => n + 1);
        logProjectActivity('Deleted entry', 'file', target.path);
      }
      setFileDialog(null);
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'File operation failed.');
      setFileDialog(null);
    }
  };

  const handleUploadFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files;
    e.target.value = '';
    if (!selected || selected.length === 0 || !firebaseUser || !project || !effectiveOwnerUid) return;
    if (!canModifyWorkspaceFiles) {
      setFileError('Viewers cannot upload files into shared projects.');
      return;
    }
    setFileError(null);
    try {
      const nextFiles = await uploadFilesToProject({
        uid: effectiveOwnerUid,
        projectId: project.id,
        fileList: selected,
        limits: activePlan.limits,
        existingFiles: files,
      });
      setFiles(nextFiles);
      setPreviewNonce((n) => n + 1);
      logProjectActivity('Uploaded files', 'file', `${selected.length} file(s)`);
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'File upload failed.');
    }
  };

  const handleUploadZip = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const zipFile = e.target.files?.[0];
    e.target.value = '';
    if (!zipFile || !firebaseUser || !project || !effectiveOwnerUid) return;
    if (!canModifyWorkspaceFiles) {
      setFileError('Viewers cannot import ZIP archives into shared projects.');
      return;
    }
    setFileError(null);
    try {
      const res = await extractZipIntoProject({
        uid: effectiveOwnerUid,
        projectId: project.id,
        zipFile,
        limits: activePlan.limits,
        existingFiles: files,
      });
      setFiles(res.files);
      setPreviewNonce((n) => n + 1);
      setStreamStatus(`Extracted ${res.extractedCount} files from ${zipFile.name}.`);
      logProjectActivity('Imported ZIP', 'file', `${zipFile.name} (${res.extractedCount} files)`);
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'ZIP extraction failed.');
    }
  };

  const handleExportZip = async () => {
    if (!project) return;
    if (!activePlan.features.zipDownload) {
      setFileError(`Source ZIP export is disabled on the ${activePlan.name} plan.`);
      return;
    }
    await exportProjectAsZip(project.name, files);
  };

  const updateMemoryAfterGeneration = async (
    userGoal: string,
    summaryText: string,
    latestFiles: ProjectFile[],
    modelUsed?: string
  ) => {
    if (!firebaseUser || !project || !effectiveOwnerUid) return;
    const nextMemory: ProjectMemory = {
      projectId: project.id,
      originalRequirements: memory?.originalRequirements || userGoal,
      designDecisions: memory?.designDecisions || [],
      userPreferences: memory?.userPreferences || [],
      projectSummary:
        summaryText.slice(0, 400) || memory?.projectSummary || project.name,
      recentConversationSummary: `Latest prompt: "${userGoal.slice(0, 140)}".`,
      fileManifest: latestFiles
        .filter((f) => f.type === 'file')
        .map((f) => f.path),
      knownIssues: memory?.knownIssues || [],
      pendingTasks: memory?.pendingTasks || [],
      implementationDecisions: [
        ...(memory?.implementationDecisions || []).slice(-5),
        `Updated via ${providerId} (${modelUsed || providerSession?.selectedModel || ''})`,
      ],
      updatedAt: Date.now(),
    };
    await saveProjectMemory(effectiveOwnerUid, project.id, nextMemory).catch(
      () => {}
    );
    setMemory(nextMemory);
  };

  const detectAndRecordConflicts = (
    prevFiles: ProjectFile[],
    nextFiles: ProjectFile[]
  ) => {
    setFileConflicts((prevConflicts) => {
      const nextConflicts = { ...prevConflicts };
      for (const nf of nextFiles) {
        if (nf.type !== 'file') continue;
        const draft = draftBuffers[nf.path];
        if (draft === undefined) continue;
        const prev = prevFiles.find((p) => p.path === nf.path);
        const wasDirty = prev ? draft !== prev.content : true;
        if (wasDirty && nf.content !== draft && (!prev || nf.content !== prev.content)) {
          nextConflicts[nf.path] = nf.content;
        }
      }
      return nextConflicts;
    });
  };

  const runBoundedVerificationAndRepair = async (params: {
    latestFiles: ProjectFile[];
    userGoal: string;
    sessionToUse: { apiKey: string; selectedModel: string };
    controller: AbortController;
  }): Promise<{
    files: ProjectFile[];
    diag: ReturnType<typeof validateProjectDiagnostics>;
    repaired: boolean;
  }> => {
    const toVirtual = (list: ProjectFile[]) =>
      list
        .filter((f) => f.type === 'file')
        .map((f) => ({
          path: f.path,
          mimeType: f.mimeType,
          encoding: f.encoding,
          content: f.content,
        }));

    let workingFiles = params.latestFiles;
    let diag = validateProjectDiagnostics(toVirtual(workingFiles), previewPage);
    if (
      diag.errors.length === 0 ||
      params.controller.signal.aborted ||
      !firebaseUser ||
      !project
    ) {
      return { files: workingFiles, diag, repaired: false };
    }

    setStreamPhase('saving');
    setStreamStatus(
      `Verifying & repairing ${diag.errors.length} build error${diag.errors.length === 1 ? '' : 's'}…`
    );
    setRunProgress((prev) =>
      prev
        ? {
            ...prev,
            operation: `Repairing ${diag.errors.length} detected issue(s)`,
          }
        : prev
    );

    const errSummary = diag.errors
      .slice(0, 8)
      .map((e) => `- [${e.filePath || e.category}${e.line ? `:${e.line}` : ''}] ${e.message}`)
      .join('\n');

    const affectedPaths = Array.from(
      new Set(diag.errors.map((e) => e.filePath).filter((p): p is string => Boolean(p)))
    ).slice(0, 4);
    const affectedSnippets = affectedPaths
      .map((p) => {
        const f = workingFiles.find((item) => item.path === p);
        return f ? `<file path="${f.path}">\n${f.content.slice(0, 6000)}\n</file>` : '';
      })
      .filter(Boolean)
      .join('\n\n');

    try {
      const repairRes = await activeAdapter.generate({
        apiKey: params.sessionToUse.apiKey,
        model: params.sessionToUse.selectedModel,
        systemInstruction:
          'You are CraftSite automated build verifier. Fix ONLY the reported syntax, JSON, or broken relative import errors below so the project compiles cleanly in the browser. Output ONLY <craftsite_file path="...">...</craftsite_file> tags for the fixed files.',
        messages: [
          {
            role: 'user',
            content: `Original request: ${params.userGoal.slice(0, 600)}\n\nDetected build errors:\n${errSummary}\n\nAffected files:\n${affectedSnippets}`,
          },
        ],
        thinkingLevel: 'LOW',
        powerLevel: 'balanced',
        connectionConfig: activeConnectionConfig,
        signal: params.controller.signal,
      });

      const repairParsed = parseFileOperations(repairRes.text);
      if (repairParsed.operations.length > 0) {
        const beforeRepair = workingFiles;
        const appliedRepair = await applyFileOperations({
          uid: effectiveOwnerUid,
          projectId: project.id,
          operations: repairParsed.operations,
          limits: activePlan.limits,
          isPremium: Boolean(activePlan.features.versionHistory),
          existingFiles: beforeRepair,
        });
        workingFiles = appliedRepair.files;
        detectAndRecordConflicts(beforeRepair, workingFiles);
        setFiles(workingFiles);
        diag = validateProjectDiagnostics(toVirtual(workingFiles), previewPage);
        return { files: workingFiles, diag, repaired: true };
      }
    } catch {
      // Keep original files and report honest diagnostics below
    }

    return { files: workingFiles, diag, repaired: false };
  };

  const triggerSuccessFeedback = async (
    runId: string,
    summaryLine: string
  ) => {
    if (!firebaseUser || !project) return;
    if (playedChimeRunRef.current !== runId) {
      playedChimeRunRef.current = runId;
      await playCompletionChime({
        enabled: profile?.preferences?.soundEnabled !== false,
        volume: profile?.preferences?.soundVolume ?? 0.7,
        preset: profile?.preferences?.soundPreset || 'fanfare_high',
        highVolume: profile?.preferences?.soundHighVolume ?? true,
      });
      void triggerDevicePushNotification({
        enabled: Boolean(profile?.preferences?.browserNotifications),
        title: `${project.name} — Generation Complete`,
        body: summaryLine,
        url: `/editor/${project.id}`,
        tag: `craftsite-gen-${runId}`,
        onClick: () => navigate(`/editor/${project.id}`),
      });
    }
  };

  // Execute single manifest item (Mode B)
  const generateSingleManifestFile = async (
    item: ManifestItem,
    userGoal: string,
    currentFiles: ProjectFile[],
    controller: AbortController,
    sessionOverride = providerSession
  ): Promise<ProjectFile[]> => {
    if (!firebaseUser || !project || !sessionOverride) return currentFiles;
    const adapter = activeAdapter;
    setManifestItems((prev) =>
      prev.map((m) =>
        m.path === item.path ? { ...m, status: 'generating', error: undefined } : m
      )
    );
    setRunProgress((prev) =>
      prev
        ? {
            ...prev,
            operation: 'Generating file',
            activeFile: item.path,
          }
        : prev
    );

    const orchestrated = buildOrchestratedPrompt({
      template: activeTemplate,
      customPrompts,
      customPromptPlacement: customPromptsConfig.placement,
      isPremiumActive: isPremium,
      providerGlobalInstructions: activeProviderTemplate?.globalInstructions,
      projectFiles: currentFiles,
      memory,
      chatHistory: chats,
      userPrompt: userGoal,
      mode: 'file-by-file',
      storageQuota: { limits: activePlan.limits, files: currentFiles },
      manifestTargetFile: item,
      maxContextTokens: selectedModelInfo?.contextLength,
      modelId: sessionOverride.selectedModel,
      targetStack,
      devFocus,
    });
    if (orchestrated.contextWarning) {
      setContextWarning(orchestrated.contextWarning);
    }

    try {
      const response = await adapter.generate({
        apiKey: sessionOverride.apiKey,
        model: sessionOverride.selectedModel,
        systemInstruction: orchestrated.systemInstruction,
        messages: orchestrated.messages,
        thinkingLevel: powerToThinkingLevel(powerLevel),
        powerLevel,
        temperature: temperatureOverride,
        maxTokens: maxTokensOverride,
        connectionConfig: activeConnectionConfig,
        signal: controller.signal,
      });
      if (response.rateLimitInfo) {
        apiKeyVault.update(vaultKey, { rateLimitInfo: response.rateLimitInfo });
      }

      const rawCode = parseSingleGeneratedFile(response.text, item.path);
      const savedFiles = await saveProjectFile({
        uid: effectiveOwnerUid,
        projectId: project.id,
        rawPath: item.path,
        content: rawCode,
        limits: activePlan.limits,
        existingFiles: currentFiles,
      });

      detectAndRecordConflicts(currentFiles, savedFiles);
      setFiles(savedFiles);
      setManifestItems((prev) =>
        prev.map((m) => (m.path === item.path ? { ...m, status: 'completed' } : m))
      );
      return savedFiles;
    } catch (err) {
      const classified = adapter.classifyError(err);
      setAiError(classified.message);
      setAiErrorDetails(classified);
      setManifestItems((prev) =>
        prev.map((m) =>
          m.path === item.path
            ? { ...m, status: 'error', error: classified.message }
            : m
        )
      );
      throw err;
    }
  };

  // Run AI Generation (Mode A or Mode B, supporting direct clarification submissions)
  const submitGenerationPrompt = async (
    overridePrompt?: string,
    options?: { clarificationModeOverride?: boolean }
  ) => {
    if (!firebaseUser || !project || !effectiveOwnerUid) return;
    if (!canUseWorkspaceAi) {
      setAiError(
        'View-only collaborator access: you cannot run AI builds on this project. Ask the owner to upgrade your role to Editor.'
      );
      return;
    }
    const trimmed = (overridePrompt !== undefined ? overridePrompt : promptInput).trim();
    if (!trimmed) return;
    const effectiveClarificationMode =
      options?.clarificationModeOverride !== undefined
        ? options.clarificationModeOverride
        : clarificationMode;

    unlockAudioForNotifications();
    setAiError(null);
    setAiErrorDetails(null);
    setContextWarning(null);
    setLatestSuggestions([]);

    if (!activePlan.features.aiGeneration) {
      setAiError(`AI generation is currently disabled on the ${activePlan.name} plan.`);
      return;
    }

    if (!providerAccessCheck.allowed) {
      setAiError(
        providerAccessCheck.reason ||
          'This AI provider is disabled or restricted for your current plan.'
      );
      return;
    }

    const adapter = activeAdapter;
    let activeSession = apiKeyVault.get(vaultKey) || providerSession;
    const savedKey = apiKeyVault.getEffectiveKey(vaultKey, activeSession?.apiKey);

    // Require an API key unless using official CraftSite server-managed Gemini
    if (!isOfficialGeminiPath && !savedKey) {
      setAiError(
        `Connect your ${activeDisplayName} API key first (click Set Key above or open AI Connections & Keys).`
      );
      setKeyReplaceOpen(true);
      return;
    }

    const fallbackManualModel =
      activeConnection?.manualModelId || activeConnection?.selectedModel || projectModel || '';

    // Auto-validate / populate models if a saved key exists or Gemini uses server default
    if (!activeSession || !activeSession.selectedModel || activeSession.models.length === 0) {
      try {
        if (!isOfficialGeminiPath) {
          const check = await adapter.validateKey(savedKey, undefined, activeConnectionConfig);
          if (!check.valid) {
            setAiError(check.error || `${activeDisplayName} key verification failed.`);
            if (activeConnection) {
              void touchAiConnectionState(firebaseUser.uid, activeConnection.id, {
                status: 'invalid_key',
                lastError: check.error || 'Key verification failed.',
              });
            }
            return;
          }
        }
        let models: typeof activeSession extends undefined ? never : NonNullable<typeof activeSession>['models'] = [];
        try {
          models = await adapter.listModels(savedKey, undefined, activeConnectionConfig);
        } catch (listErr) {
          if (!fallbackManualModel) {
            throw listErr;
          }
        }
        if (
          fallbackManualModel &&
          !models.some((m) => m.id === fallbackManualModel)
        ) {
          models = [
            ...models,
            {
              id: fallbackManualModel,
              name: fallbackManualModel,
              provider: activeConnection?.templateId || providerId,
              supportsStreaming: activeConnection?.supportedCapabilities?.streaming ?? true,
              isCompatibleForCodeGen: true,
            },
          ];
        }
        if (models.length > 0) {
          const compat = models.filter((m) => m.isCompatibleForCodeGen !== false);
          const preferred =
            compat.find((m) => m.id === projectModel)?.id ||
            compat.find((m) => m.id === activeSession?.selectedModel)?.id ||
            compat.find((m) => m.id === fallbackManualModel)?.id ||
            (isOfficialGeminiPath
              ? compat.find((m) => m.id === 'gemini-4-hydrogen')?.id
              : undefined) ||
            compat[0]?.id ||
            models[0].id;
          activeSession = {
            apiKey: savedKey,
            verified: true,
            models,
            selectedModel: preferred,
            rateLimitInfo: activeSession?.rateLimitInfo,
          };
          apiKeyVault.set(vaultKey, activeSession);
        }
      } catch (err) {
        const classified = adapter.classifyError(err);
        setAiError(classified.message);
        setAiErrorDetails(classified);
        if (activeConnection) {
          void touchAiConnectionState(firebaseUser.uid, activeConnection.id, {
            status: mapErrorToConnectionStatus(
              classified.category,
              classified.message,
              classified.httpStatus
            ),
            lastError: classified.message,
          });
        }
        return;
      }
    }

    if (!activeSession || !activeSession.verified || !activeSession.selectedModel) {
      setAiError(
        isOfficialGeminiPath
          ? 'Unable to load Gemini models. Enter a Gemini key or check GEMINI_API_KEY in Settings > Secrets.'
          : `Connect and verify your ${activeDisplayName} API key first (click Change Key or open AI Connections & Keys).`
      );
      return;
    }

    const chosenModelMeta = activeSession.models.find(
      (m) => m.id === activeSession.selectedModel
    );
    if (chosenModelMeta && chosenModelMeta.isCompatibleForCodeGen === false) {
      setAiError(
        `Model "${chosenModelMeta.id}" cannot generate website code: ${chosenModelMeta.incompatibilityReason}`
      );
      return;
    }

    const sessionToUse = {
      ...activeSession,
      apiKey: savedKey || activeSession.apiKey,
    };
    const controller = new AbortController();
    abortRef.current = controller;
    const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const startedAt = Date.now();
    setLastSubmittedPrompt(trimmed);

    setGenerating(true);
    setStreamText('');
    setStreamPhase('connecting');
    setThoughtChars(0);
    setManifestItems([]);
    setConsoleEntries([]);
    setRunProgress({
      runId,
      operation:
        generationMode === 'stream'
          ? 'Thinking & building'
          : 'Planning file manifest',
      startedAt,
    });
    setStreamStatus(
      generationMode === 'stream'
        ? `Connecting to ${activeDisplayName} (${sessionToUse.selectedModel})…`
        : `Planning file manifest with ${activeDisplayName}…`
    );

    const userMsg = await appendProjectChat(effectiveOwnerUid, project.id, {
      role: 'user',
      content: trimmed,
      provider: activeConnection?.name || providerId,
      model: sessionToUse.selectedModel,
      mode: generationMode,
      powerLevel,
      createdAt: startedAt,
    });
    setChats((prev) => [...prev, userMsg]);
    if (overridePrompt === undefined) {
      setPromptInput('');
    }

    try {
      if (generationMode === 'stream') {
        const orchestrated = buildOrchestratedPrompt({
          template: activeTemplate,
          customPrompts,
          customPromptPlacement: customPromptsConfig.placement,
          isPremiumActive: isPremium,
          providerGlobalInstructions: activeProviderTemplate?.globalInstructions,
          projectFiles: files,
          memory,
          chatHistory: chats,
          userPrompt: trimmed,
          mode: 'stream',
          clarificationMode: effectiveClarificationMode,
          storageQuota: { limits: activePlan.limits, files },
          maxContextTokens: chosenModelMeta?.contextLength,
          modelId: sessionToUse.selectedModel,
          targetStack,
          devFocus,
        });
        if (orchestrated.contextWarning) {
          setContextWarning(orchestrated.contextWarning);
        }

        const res = await adapter.generateStream(
          {
            apiKey: sessionToUse.apiKey,
            model: sessionToUse.selectedModel,
            systemInstruction: orchestrated.systemInstruction,
            messages: orchestrated.messages,
            thinkingLevel: powerToThinkingLevel(powerLevel),
            powerLevel,
            temperature: temperatureOverride,
            maxTokens: maxTokensOverride,
            connectionConfig: activeConnectionConfig,
            signal: controller.signal,
          },
          (accumulated) => {
            setStreamText(accumulated);
          },
          (statusInfo) => {
            if (statusInfo.phase) {
              setStreamPhase(statusInfo.phase);
            }
            if (typeof statusInfo.thoughtChars === 'number') {
              setThoughtChars(statusInfo.thoughtChars);
            }
            const thoughtNote =
              statusInfo.thoughtChars && statusInfo.thoughtChars > 0
                ? ` · ${statusInfo.thoughtChars} thought chars`
                : '';
            setStreamStatus(
              `${statusInfo.phase === 'thinking' ? 'Thinking on' : 'Connected to'} ${activeDisplayName} (${statusInfo.model || sessionToUse.selectedModel}) · ${powerLevel.toUpperCase()}${thoughtNote}`
            );
          }
        );

        if (res.rateLimitInfo) {
          apiKeyVault.update(vaultKey, { rateLimitInfo: res.rateLimitInfo });
        }

        let parsed = parseFileOperations(res.text);

        // Single-pass automatic format repair when model replied conversationally or with unstructured blocks
        if (
          parsed.operations.length === 0 &&
          parsed.clarifications.length === 0 &&
          res.text.trim().length > 80 &&
          !controller.signal.aborted
        ) {
          setStreamPhase('saving');
          setStreamStatus('Structuring model output into project files…');
          setRunProgress((prev) =>
            prev ? { ...prev, operation: 'Structuring output into project files' } : prev
          );
          try {
            const repairRes = await adapter.generate({
              apiKey: sessionToUse.apiKey,
              model: sessionToUse.selectedModel,
              systemInstruction:
                'Convert the following website builder output into runnable project files. Output ONLY <craftsite_file path="...">...</craftsite_file> tags with complete file contents (such as index.html, src/App.tsx, assets/css/style.css, assets/js/main.js). Do NOT leave placeholders or prose outside the tags.',
              messages: [
                {
                  role: 'user',
                  content: `User goal: ${trimmed}\n\nPrevious draft output to convert cleanly:\n${res.text.slice(0, 26000)}`,
                },
              ],
              thinkingLevel: 'LOW',
              powerLevel: 'fast',
              connectionConfig: activeConnectionConfig,
              signal: controller.signal,
            });
            const repairedParsed = parseFileOperations(repairRes.text);
            if (repairedParsed.operations.length > 0) {
              parsed = {
                ...repairedParsed,
                narrative: parsed.narrative || repairedParsed.narrative,
                suggestions:
                  parsed.suggestions.length > 0
                    ? parsed.suggestions
                    : repairedParsed.suggestions,
              };
            }
          } catch {
            // Keep original parsed result if repair attempt fails
          }
        }

        let latestFiles = files;
        let opsLog: string[] = [];
        let applyErrors: string[] = [];

        if (parsed.operations.length > 0) {
          setStreamPhase('saving');
          setRunProgress((prev) =>
            prev
              ? { ...prev, operation: `Checking & applying ${parsed.operations.length} file changes` }
              : prev
          );
          setStreamStatus(`Checking & saving ${parsed.operations.length} operations…`);
          const applied = await applyFileOperations({
            uid: effectiveOwnerUid,
            projectId: project.id,
            operations: parsed.operations,
            limits: activePlan.limits,
            isPremium: Boolean(activePlan.features.versionHistory),
            existingFiles: files,
          });
          detectAndRecordConflicts(files, applied.files);
          latestFiles = applied.files;
          opsLog = applied.appliedLog;
          applyErrors = applied.errors;
          setFiles(latestFiles);
          if (applied.errors.length > 0) {
            setAiError(applied.errors.join(' '));
          }
        } else if (parsed.clarifications.length > 0) {
          setAiError(null);
          setAiErrorDetails(null);
        } else {
          const hasText = res.text.trim().length > 0;
          setAiError(
            hasText
              ? 'The model replied conversationally without structured file edits (<craftsite_ops>). Ask it to build or edit specific files, or switch to File-by-File mode.'
              : 'The model returned an empty response (0 characters), likely due to a timeout or thinking budget exhaustion. Try Fast or Balanced power, or File-by-File mode.'
          );
        }

        const isClarificationTurn =
          parsed.operations.length === 0 && parsed.clarifications.length > 0;

        let verificationNote = '';
        if (!isClarificationTurn && parsed.operations.length > 0 && !controller.signal.aborted) {
          const verifyRes = await runBoundedVerificationAndRepair({
            latestFiles,
            userGoal: trimmed,
            sessionToUse,
            controller,
          });
          latestFiles = verifyRes.files;
          if (verifyRes.repaired) {
            verificationNote =
              verifyRes.diag.errors.length === 0
                ? '\n\nBuild verification: auto-repaired detected syntax/import issues (0 errors).'
                : `\n\nBuild verification: attempted auto-repair, but ${verifyRes.diag.errors.length} issue(s) remain in Diagnostics.`;
          } else if (verifyRes.diag.errors.length > 0) {
            verificationNote = `\n\nBuild verification: ${verifyRes.diag.errors.length} issue(s) remain in the Diagnostics bar.`;
          }
        }

        const completedAt = Date.now();
        const completedBuildSteps: ChatBuildStep[] = buildCompletedStepsFromOperations(
          parsed.operations,
          applyErrors
        );

        const baseContent =
          parsed.narrative ||
          (isClarificationTurn
            ? 'Please answer these quick clarification questions so I can build accurately:'
            : res.text.trim().length > 0
              ? 'Generation finished.'
              : 'The model returned an empty response.');

        const assistantMsg = await appendProjectChat(effectiveOwnerUid, project.id, {
          role: 'assistant',
          content: `${baseContent}${verificationNote}`,
          provider: providerId,
          model: sessionToUse.selectedModel,
          mode: 'stream',
          powerLevel,
          operationsCount: opsLog.length,
          buildSteps: completedBuildSteps,
          clarifications: parsed.clarifications.length > 0 ? parsed.clarifications : undefined,
          clarificationAnswered: parsed.clarifications.length > 0 ? false : undefined,
          suggestions: parsed.suggestions,
          createdAt: completedAt,
        });
        setChats((prev) => [...prev, assistantMsg]);
        setLatestSuggestions(parsed.suggestions);

        await updateMemoryAfterGeneration(
          trimmed,
          parsed.narrative,
          latestFiles,
          sessionToUse.selectedModel
        );

        await appendOperationHistory(effectiveOwnerUid, project.id, {
          projectId: project.id,
          userRequest: trimmed,
          provider: providerId,
          model: sessionToUse.selectedModel,
          mode: 'stream',
          status: 'completed',
          filesChanged: parsed.operations
            .map((o) => o.path)
            .filter((p): p is string => Boolean(p)),
          startedAt,
          completedAt,
        }).catch(() => {});
        if (opsLog.length > 0) {
          logProjectActivity(
            'AI generated updates',
            'ai',
            `${opsLog.length} operations via ${sessionToUse.selectedModel}`
          );
        }

        setRunProgress((prev) =>
          prev
            ? {
                ...prev,
                operation: isClarificationTurn ? 'Awaiting clarification' : 'Completed',
                completedAt,
              }
            : prev
        );
        if (activeConnection) {
          void touchAiConnectionState(firebaseUser.uid, activeConnection.id, {
            lastUsedAt: completedAt,
            selectedModel: sessionToUse.selectedModel,
            status: 'connected',
            lastError: undefined,
          });
        }
        if (isClarificationTurn) {
          setStreamStatus('Awaiting your clarification answers…');
        } else {
          setPreviewNonce((n) => n + 1);
          setStreamStatus(
            verificationNote.includes('remain')
              ? 'Completed with diagnostics warnings — check Diagnostics bar.'
              : 'Generation complete & verified.'
          );
          const summaryLine = `Updated "${project.name}" with ${opsLog.length} file operations.`;
          await pushNotification(firebaseUser.uid, {
            title: 'Project Updated',
            message: summaryLine,
            type: 'project_updated',
            projectId: project.id,
            projectName: project.name,
          });
          await triggerSuccessFeedback(runId, summaryLine);
        }
      } else {
        // Mode B: File-by-File Manifest
        const manifestPrompt = buildOrchestratedPrompt({
          template: activeTemplate,
          customPrompts,
          customPromptPlacement: customPromptsConfig.placement,
          isPremiumActive: isPremium,
          providerGlobalInstructions: activeProviderTemplate?.globalInstructions,
          projectFiles: files,
          memory,
          chatHistory: chats,
          userPrompt: trimmed,
          mode: 'file-by-file',
          storageQuota: { limits: activePlan.limits, files },
          maxContextTokens: chosenModelMeta?.contextLength,
          modelId: sessionToUse.selectedModel,
          targetStack,
          devFocus,
        });

        const manifestRes = await adapter.generate({
          apiKey: sessionToUse.apiKey,
          model: sessionToUse.selectedModel,
          systemInstruction: manifestPrompt.systemInstruction,
          messages: manifestPrompt.messages,
          thinkingLevel: powerToThinkingLevel(powerLevel),
          powerLevel,
          temperature: temperatureOverride,
          maxTokens: maxTokensOverride,
          connectionConfig: activeConnectionConfig,
          signal: controller.signal,
        });

        const items = parseFileManifest(manifestRes.text);
        setManifestItems(items);

        let workingFiles = files;
        let failedCount = 0;
        const stepErrors: string[] = [];
        for (const item of items) {
          if (controller.signal.aborted) break;
          setStreamStatus(`Writing ${item.path}…`);
          try {
            workingFiles = await generateSingleManifestFile(
              item,
              trimmed,
              workingFiles,
              controller,
              sessionToUse
            );
          } catch (itemErr) {
            failedCount += 1;
            stepErrors.push(item.path);
            const classifiedItemErr = adapter.classifyError(itemErr);
            // Stop remaining items on fatal quota/key error so user can swap key & resume
            if (classifiedItemErr.recoverableWithNewKey) break;
          }
        }

        let manifestVerifyNote = '';
        if (!controller.signal.aborted && items.length > 0) {
          const verifyRes = await runBoundedVerificationAndRepair({
            latestFiles: workingFiles,
            userGoal: trimmed,
            sessionToUse,
            controller,
          });
          workingFiles = verifyRes.files;
          if (verifyRes.repaired) {
            manifestVerifyNote =
              verifyRes.diag.errors.length === 0
                ? ' Build verified after auto-repair (0 errors).'
                : ` Auto-repair ran; ${verifyRes.diag.errors.length} issue(s) remain in Diagnostics.`;
          } else if (verifyRes.diag.errors.length > 0) {
            manifestVerifyNote = ` ${verifyRes.diag.errors.length} diagnostic error(s) remain.`;
          }
        }

        const completedAt = Date.now();
        const completedBuildSteps: ChatBuildStep[] = items.map((item, idx) => ({
          id: `manifest-${idx}-${item.path}`,
          op: 'write_file',
          actionLabel: stepErrors.includes(item.path) ? 'Failed file' : 'Written file',
          path: item.path,
          status: stepErrors.includes(item.path) ? 'error' : 'completed',
          detail: item.purpose || undefined,
        }));

        const assistantMsg = await appendProjectChat(effectiveOwnerUid, project.id, {
          role: 'assistant',
          content: `File-by-file manifest ${failedCount > 0 ? 'partially completed' : 'completed'} for ${items.length} files.${manifestVerifyNote}`,
          provider: activeConnection?.name || providerId,
          model: sessionToUse.selectedModel,
          mode: 'file-by-file',
          powerLevel,
          operationsCount: items.length,
          buildSteps: completedBuildSteps,
          createdAt: completedAt,
        });
        setChats((prev) => [...prev, assistantMsg]);
        await updateMemoryAfterGeneration(
          trimmed,
          `Generated ${items.length - failedCount}/${items.length} files via File-by-File mode.`,
          workingFiles,
          sessionToUse.selectedModel
        );

        await appendOperationHistory(effectiveOwnerUid, project.id, {
          projectId: project.id,
          userRequest: trimmed,
          provider: activeConnection?.name || providerId,
          model: sessionToUse.selectedModel,
          mode: 'file-by-file',
          status: failedCount === 0 ? 'completed' : 'partial',
          filesChanged: items.map((i) => i.path),
          startedAt,
          completedAt,
        }).catch(() => {});
        logProjectActivity(
          'AI manifest build',
          'ai',
          `${items.length - failedCount}/${items.length} files (${sessionToUse.selectedModel})`
        );

        setRunProgress((prev) =>
          prev
            ? {
                ...prev,
                operation: failedCount === 0 ? 'Completed' : 'Partial completion',
                activeFile: undefined,
                completedAt,
              }
            : prev
        );
        if (activeConnection && failedCount === 0) {
          void touchAiConnectionState(firebaseUser.uid, activeConnection.id, {
            lastUsedAt: completedAt,
            selectedModel: sessionToUse.selectedModel,
            status: 'connected',
            lastError: undefined,
          });
        }
        setPreviewNonce((n) => n + 1);
        setStreamStatus('Manifest generation finished.');
        if (failedCount === 0 && !controller.signal.aborted) {
          const summaryLine = `Generated ${items.length} files in "${project.name}".`;
          await pushNotification(firebaseUser.uid, {
            title: 'Project Updated',
            message: summaryLine,
            type: 'project_updated',
            projectId: project.id,
            projectName: project.name,
          });
          await triggerSuccessFeedback(runId, summaryLine);
        }
      }
    } catch (err) {
      const completedAt = Date.now();
      const classified = adapter.classifyError(err);
      setAiError(classified.message);
      setAiErrorDetails(classified);
      setStreamStatus('Generation stopped.');
      setRunProgress((prev) =>
        prev ? { ...prev, operation: 'Stopped', completedAt } : prev
      );
      if (activeConnection && classified.category !== 'cancelled') {
        void touchAiConnectionState(firebaseUser.uid, activeConnection.id, {
          status: mapErrorToConnectionStatus(
            classified.category,
            classified.message,
            classified.httpStatus
          ),
          lastError: classified.message,
        });
      }

      if (classified.category !== 'cancelled') {
        void playErrorAlertSound({
          enabled: profile?.preferences?.soundEnabled !== false,
          volume: profile?.preferences?.soundVolume ?? 0.7,
          highVolume: profile?.preferences?.soundHighVolume ?? true,
        });
        const errMsg = await appendProjectChat(effectiveOwnerUid, project.id, {
          role: 'assistant',
          content: `Error (${formatCategoryBadge(classified.category)}): ${classified.message}`,
          provider: activeConnection?.name || providerId,
          model: sessionToUse.selectedModel,
          error: classified.message,
          createdAt: completedAt,
        });
        setChats((prev) => [...prev, errMsg]);
        await appendOperationHistory(effectiveOwnerUid, project.id, {
          projectId: project.id,
          userRequest: trimmed,
          provider: activeConnection?.name || providerId,
          model: sessionToUse.selectedModel,
          mode: generationMode,
          status: 'failed',
          filesChanged: [],
          error: classified.message,
          startedAt,
          completedAt,
        }).catch(() => {});
        await pushNotification(firebaseUser.uid, {
          title: 'Generation Failed',
          message: `"${project.name}": ${classified.message}`,
          type: 'generation_failed',
          projectId: project.id,
          projectName: project.name,
        });
      }
    } finally {
      setGenerating(false);
      setStreamText('');
      abortRef.current = null;
    }
  };

  const handleGenerate = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    void submitGenerationPrompt();
  };

  const handleSubmitClarificationAnswers = (
    messageId: string,
    formattedPrompt: string
  ) => {
    setChats((prev) =>
      prev.map((m) =>
        m.id === messageId ? { ...m, clarificationAnswered: true } : m
      )
    );
    void submitGenerationPrompt(formattedPrompt, {
      clarificationModeOverride: false,
    });
  };

  const handleProceedWithClarificationDefaults = (messageId: string) => {
    setChats((prev) =>
      prev.map((m) =>
        m.id === messageId ? { ...m, clarificationAnswered: true } : m
      )
    );
    void submitGenerationPrompt(
      'Proceed with your recommended defaults for the clarification questions and build the website now.',
      { clarificationModeOverride: false }
    );
  };

  const handleRetryFailedManifest = async (sessionOverride = providerSession) => {
    if (!sessionOverride || !project || !firebaseUser) return;
    const pendingOrFailed = manifestItems.filter(
      (m) => m.status === 'error' || m.status === 'pending'
    );
    if (pendingOrFailed.length === 0) return;

    unlockAudioForNotifications();
    setAiError(null);
    setAiErrorDetails(null);
    const controller = new AbortController();
    abortRef.current = controller;
    const runId = `resume-${Date.now()}`;
    const startedAt = Date.now();
    setGenerating(true);
    setRunProgress({
      runId,
      operation: 'Resuming incomplete manifest',
      startedAt,
    });

    let working = files;
    let remainingErrors = 0;
    for (const item of pendingOrFailed) {
      if (controller.signal.aborted) break;
      try {
        working = await generateSingleManifestFile(
          item,
          lastSubmittedPrompt || memory?.originalRequirements || project.name,
          working,
          controller,
          sessionOverride
        );
      } catch {
        remainingErrors += 1;
      }
    }
    const completedAt = Date.now();
    setGenerating(false);
    setRunProgress((prev) =>
      prev ? { ...prev, operation: 'Resume finished', activeFile: undefined, completedAt } : prev
    );
    setPreviewNonce((n) => n + 1);
    if (remainingErrors === 0 && !controller.signal.aborted) {
      await triggerSuccessFeedback(runId, `Completed remaining files in "${project.name}".`);
    }
  };

  const handleReplaceKeyAndResume = async (e: React.FormEvent) => {
    e.preventDefault();
    const newKey = replacementKeyInput.trim();
    if (!newKey) return;
    setReplacingKey(true);
    setKeyReplaceError(null);
    const adapter = activeAdapter;
    try {
      const check = await adapter.validateKey(newKey, undefined, activeConnectionConfig);
      if (!check.valid) {
        setKeyReplaceError(check.error || 'New API key validation failed.');
        if (activeConnection && firebaseUser) {
          void touchAiConnectionState(firebaseUser.uid, activeConnection.id, {
            status: 'invalid_key',
            lastError: check.error || 'Key validation failed.',
          });
        }
        return;
      }
      const fallbackManual =
        activeConnection?.manualModelId || activeConnection?.selectedModel || '';
      let models = await adapter
        .listModels(newKey, undefined, activeConnectionConfig)
        .catch(() => []);
      if (fallbackManual && !models.some((m) => m.id === fallbackManual)) {
        models = [
          ...models,
          {
            id: fallbackManual,
            name: fallbackManual,
            provider: activeConnection?.templateId || providerId,
            supportsStreaming:
              activeConnection?.supportedCapabilities?.streaming ?? true,
            isCompatibleForCodeGen: true,
          },
        ];
      }
      const compat = models.filter((m) => m.isCompatibleForCodeGen !== false);
      const nextModel =
        compat.find((m) => m.id === providerSession?.selectedModel)?.id ||
        compat.find((m) => m.id === fallbackManual)?.id ||
        (isOfficialGeminiPath
          ? compat.find((m) => m.id === 'gemini-4-hydrogen')?.id
          : undefined) ||
        compat[0]?.id ||
        models[0]?.id ||
        fallbackManual ||
        '';
      const nextSession = {
        apiKey: newKey,
        verified: true,
        models,
        selectedModel: nextModel,
        rateLimitInfo: check.rateLimitInfo,
      };
      apiKeyVault.set(vaultKey, nextSession);
      setProjectModel(nextModel);
      persistProjectAiConfig({
        provider: providerId,
        connectionId: selectedConnectionId || undefined,
        model: nextModel,
        powerLevel,
      });
      if (activeConnection && firebaseUser) {
        void touchAiConnectionState(firebaseUser.uid, activeConnection.id, {
          status: 'connected',
          selectedModel: nextModel,
          lastError: undefined,
        });
      }
      setReplacementKeyInput('');
      setKeyReplaceOpen(false);
      setAiError(null);
      setAiErrorDetails(null);

      // Resume manifest if pending/failed items exist, otherwise restore last prompt if needed
      if (manifestItems.some((m) => m.status === 'error' || m.status === 'pending')) {
        await handleRetryFailedManifest(nextSession);
      } else if (lastSubmittedPrompt && !promptInput.trim()) {
        setPromptInput(lastSubmittedPrompt);
      }
    } catch (err) {
      setKeyReplaceError(adapter.normalizeError(err));
    } finally {
      setReplacingKey(false);
    }
  };

  const handleRevertGeminiToServerDefault = async () => {
    if (!isOfficialGeminiPath) return;
    setReplacingKey(true);
    setKeyReplaceError(null);
    const geminiAdapter = getProviderAdapter({ providerId: 'gemini' });
    try {
      const check = await geminiAdapter.validateKey('');
      if (!check.valid) {
        setKeyReplaceError(check.error || 'Server default Gemini key unavailable.');
        return;
      }
      const models = await geminiAdapter.listModels('');
      const compat = models.filter((m) => m.isCompatibleForCodeGen !== false);
      const nextModel =
        compat.find((m) => m.id === providerSession?.selectedModel)?.id ||
        compat.find((m) => m.id === 'gemini-4-hydrogen')?.id ||
        compat[0]?.id ||
        models[0]?.id ||
        '';
      apiKeyVault.set('gemini', {
        apiKey: '',
        verified: true,
        models,
        selectedModel: nextModel,
        rateLimitInfo: check.rateLimitInfo,
      });
      setProjectModel(nextModel);
      persistProjectAiConfig({
        provider: 'gemini',
        connectionId: '',
        model: nextModel,
        powerLevel,
      });
      setReplacementKeyInput('');
      setKeyReplaceOpen(false);
      setAiError(null);
      setAiErrorDetails(null);
    } catch (err) {
      setKeyReplaceError(geminiAdapter.normalizeError(err));
    } finally {
      setReplacingKey(false);
    }
  };

  const handleStopGeneration = () => {
    activeAdapter.cancelGeneration(abortRef.current);
    setGenerating(false);
    setStreamStatus('Cancelled.');
    setRunProgress((prev) =>
      prev ? { ...prev, operation: 'Cancelled', completedAt: Date.now() } : prev
    );
  };

  // Bundled Live Preview with Live Auto-Preview during streaming + Watermark Settings
  const projectSettings = useMemo(
    () => getDefaultProjectSettings(project),
    [project]
  );

  const liveStreamCompletedFiles = useMemo(() => {
    if (!generating || !autoPreviewEnabled || generationMode !== 'stream' || !streamText) {
      return [];
    }
    return extractCompletedStreamingFiles(streamText);
  }, [generating, autoPreviewEnabled, generationMode, streamText]);

  const liveStreamSig = useMemo(
    () =>
      liveStreamCompletedFiles
        .map((f) => `${f.path}:${f.content.length}`)
        .join('|'),
    [liveStreamCompletedFiles]
  );

  const previewDoc = useMemo(() => {
    const fileMap = new Map<
      string,
      { path: string; mimeType: string; encoding: 'utf8' | 'base64'; content: string }
    >();
    for (const f of files) {
      if (f.type !== 'file') continue;
      fileMap.set(f.path, {
        path: f.path,
        mimeType: f.mimeType,
        encoding: f.encoding,
        content: draftBuffers[f.path] ?? f.content,
      });
    }
    for (const sf of liveStreamCompletedFiles) {
      const existing = fileMap.get(sf.path);
      fileMap.set(sf.path, {
        path: sf.path,
        mimeType: existing?.mimeType || 'text/plain',
        encoding: 'utf8',
        content: sf.content,
      });
    }
    const bundled = bundlePageToSrcDoc(Array.from(fileMap.values()), previewPage, {
      messageChannel: 'craftsite-preview-nav',
    });
    return {
      ...bundled,
      html: applyProjectSettingsToHtml(bundled.html, projectSettings, {
        includeWatermark: projectSettings.watermark.enabled,
      }),
    };
  }, [files, draftBuffers, liveStreamSig, previewPage, previewNonce, projectSettings]);

  const handleLoadStarterStack = async (stack: Exclude<WebsiteStackPreset, 'auto'>) => {
    if (!firebaseUser || !project || !effectiveOwnerUid) return;
    if (!canModifyWorkspaceFiles) {
      setFileError('Viewers cannot load starter templates in shared projects.');
      return;
    }
    setTargetStack(stack);
    setFileError(null);
    try {
      const starterFiles = buildStarterTemplateFiles(stack, project.name);
      const ops = starterFiles.map((f) => ({
        op: 'write_file' as const,
        path: f.path,
        content: f.content,
      }));
      const applied = await applyFileOperations({
        uid: effectiveOwnerUid,
        projectId: project.id,
        operations: ops,
        limits: activePlan.limits,
        isPremium: Boolean(activePlan.features.versionHistory),
        existingFiles: files,
      });
      setFiles(applied.files);
      setDraftBuffers({});
      setConsoleEntries([]);
      setPreviewPage('index.html');
      setPreviewNonce((n) => n + 1);
      const preferredEntry =
        applied.files.find((f) => f.path === 'src/App.tsx')?.path ||
        applied.files.find((f) => f.path === 'src/main.js')?.path ||
        'index.html';
      setActiveFilePath(preferredEntry);
      setOpenTabs((prev) => (prev.includes(preferredEntry) ? prev : [preferredEntry, ...prev]));
      setStreamStatus(`Loaded ${WEBSITE_STACK_PRESETS.find((s) => s.id === stack)?.label || stack} starter.`);
      logProjectActivity('Loaded starter stack', 'file', stack);
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Unable to load starter template.');
    }
  };

  const handleFixConsoleWithAi = (errorSummary: string) => {
    if (generating || !errorSummary.trim()) return;
    void submitGenerationPrompt(
      `Fix these runtime/bundler errors detected in the live preview without breaking existing layout:\n\n${errorSummary}`,
      { clarificationModeOverride: false }
    );
  };

  const handleOpenPreviewNewTab = () => {
    const blob = new Blob([previewDoc.html], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  };

  const quotaSummary = useMemo(
    () => buildStorageQuotaSummary(files, activePlan.limits),
    [files, activePlan.limits]
  );
  const totalUsedBytes = quotaSummary.usedBytes;

  const handleRefreshActiveModels = async () => {
    const sess = apiKeyVault.get(vaultKey);
    const key = sess?.apiKey || '';
    if (!isOfficialGeminiPath && !key) {
      setKeyReplaceOpen(true);
      return;
    }
    const models = await activeAdapter.listModels(key, undefined, activeConnectionConfig);
    if (models.length > 0) {
      const compat = models.filter((m) => m.isCompatibleForCodeGen !== false);
      const nextSelected =
        compat.find((m) => m.id === (sess?.selectedModel || projectModel))?.id ||
        compat[0]?.id ||
        models[0].id;
      apiKeyVault.set(vaultKey, {
        apiKey: key,
        verified: true,
        models,
        selectedModel: nextSelected,
        rateLimitInfo: sess?.rateLimitInfo,
      });
      setProjectModel(nextSelected);
    }
  };

  const projectDiagnostics = useMemo(() => {
    const virtualFiles = files
      .filter((f) => f.type === 'file')
      .map((f) => ({
        path: f.path,
        mimeType: f.mimeType,
        encoding: f.encoding,
        content: draftBuffers[f.path] ?? f.content,
      }));
    return validateProjectDiagnostics(virtualFiles, previewPage);
  }, [files, draftBuffers, previewPage]);

  const handleRecheckDiagnostics = async (): Promise<string> => {
    const virtualFiles = files
      .filter((f) => f.type === 'file')
      .map((f) => ({
        path: f.path,
        mimeType: f.mimeType,
        encoding: f.encoding,
        content: draftBuffers[f.path] ?? f.content,
      }));
    const diag = validateProjectDiagnostics(virtualFiles, previewPage);
    const runtimeErrors = consoleEntries.filter((e) => e.level === 'error').length;
    setPreviewNonce((n) => n + 1);
    return diag.errors.length === 0 && runtimeErrors === 0
      ? `Bundle healthy (${diag.buildStatus.fileCount} files · ${diag.warnings.length} warnings · ${diag.problems.length} problems · 0 errors).`
      : `Detected ${diag.errors.length} static error(s), ${runtimeErrors} runtime error(s), ${diag.warnings.length} warning(s).${
          diag.errors.length
            ? '\n' + diag.errors.slice(0, 6).map((e) => e.message).join('\n')
            : ''
        }`;
  };

  if (loading) {
    return (
      <AppShell title="Loading Studio…" breadcrumb="Projects / Editor">
        <div className="p-8 text-sm text-zinc-500">Loading project workspace…</div>
      </AppShell>
    );
  }

  if (pageError || !project) {
    return (
      <AppShell title="Project Unavailable" breadcrumb="Projects / Error">
        <div className="p-6 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-3 max-w-md">
          <p className="text-sm font-semibold">{pageError || 'Project not found.'}</p>
          <Link
            to="/projects"
            className="inline-block px-4 py-2 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold"
          >
            Back to Projects
          </Link>
        </div>
      </AppShell>
    );
  }

  const normalizeLayoutMode = (
    m: WorkspaceLayoutMode
  ): 'auto' | 'desktop-landscape' | 'desktop-portrait' | 'mobile-portrait' | 'mobile-landscape' =>
    m === 'desktop' ? 'desktop-landscape' : m === 'tablet' ? 'desktop-portrait' : m;

  const autoLayoutKind: 'desktop-landscape' | 'desktop-portrait' | 'mobile-portrait' | 'mobile-landscape' =
    viewportDims.height <= 540 && viewportDims.width > viewportDims.height
      ? 'mobile-landscape'
      : viewportDims.width < 768
        ? 'mobile-portrait'
        : viewportDims.width < 1024 || viewportDims.height > viewportDims.width
          ? 'desktop-portrait'
          : 'desktop-landscape';

  const normalizedViewMode = normalizeLayoutMode(workspaceViewMode);
  const effectiveLayout =
    normalizedViewMode === 'auto' ? autoLayoutKind : normalizedViewMode;

  const isLandscapeCompact = effectiveLayout === 'mobile-landscape';
  const fileCount = files.filter((f) => f.type === 'file').length;

  const renderCodeEditorPane = () => (
    <div className="flex-1 flex flex-col min-h-0 min-w-0 bg-white dark:bg-zinc-950">
      {/* Open File Tabs */}
      <div className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 shrink-0">
        <div className="flex items-center overflow-x-auto min-w-0">
          {openTabs.map((tabPath) => {
            const orig = files.find((f) => f.path === tabPath);
            const dirty =
              orig &&
              draftBuffers[tabPath] !== undefined &&
              draftBuffers[tabPath] !== orig.content;
            return (
              <div
                key={tabPath}
                className={`flex items-center gap-2 px-3 py-2 border-r border-zinc-200 dark:border-zinc-800 text-xs font-mono shrink-0 ${
                  activeFilePath === tabPath
                    ? 'bg-white dark:bg-zinc-950 text-zinc-950 dark:text-zinc-50 font-semibold'
                    : 'text-zinc-500 hover:text-zinc-950 dark:hover:text-zinc-50'
                }`}
              >
                <button type="button" onClick={() => setActiveFilePath(tabPath)}>
                  {tabPath}
                  {dirty ? ' •' : ''}
                </button>
                <button
                  type="button"
                  onClick={() => closeFileTab(tabPath)}
                  aria-label={`Close ${tabPath}`}
                  className="hover:text-red-500"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => setFilesDrawerOpen(true)}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white shrink-0 border-l border-zinc-200 dark:border-zinc-800"
        >
          <FolderOpen className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Files</span>
        </button>
      </div>

      {/* Conflict Resolution Banner when live AI updated a file with unsaved user edits */}
      {activeFile && fileConflicts[activeFile.path] !== undefined && (
        <div
          role="status"
          className="px-3 py-2 border-b border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0"
        >
          <span>
            AI generated an updated version of <code className="font-mono font-semibold">{activeFile.path}</code> while you had unsaved manual edits. Your draft was preserved.
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setFileConflicts((prev) => {
                  const copy = { ...prev };
                  delete copy[activeFile.path];
                  return copy;
                });
              }}
              className="px-2.5 py-1 rounded border border-amber-400/70 dark:border-amber-700 font-semibold hover:bg-amber-100 dark:hover:bg-amber-900/40"
            >
              Keep My Edits
            </button>
            <button
              type="button"
              onClick={() => {
                const aiContent = fileConflicts[activeFile.path];
                setDraftBuffers((prev) => {
                  const copy = { ...prev };
                  if (aiContent === activeFile.content) {
                    delete copy[activeFile.path];
                  } else {
                    copy[activeFile.path] = aiContent;
                  }
                  return copy;
                });
                setFileConflicts((prev) => {
                  const copy = { ...prev };
                  delete copy[activeFile.path];
                  return copy;
                });
              }}
              className="px-2.5 py-1 rounded bg-amber-900 text-white dark:bg-amber-300 dark:text-zinc-950 font-semibold"
            >
              Load AI Version
            </button>
          </div>
        </div>
      )}

      {/* Editor Body */}
      <div className="flex-1 min-h-0">
        {!activeFile ? (
          <div className="h-full flex flex-col items-center justify-center text-xs text-zinc-500 p-8 gap-2">
            <p>Open the top Files drawer to inspect or edit source code.</p>
            <button
              type="button"
              onClick={() => setFilesDrawerOpen(true)}
              className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900"
            >
              Open Files Drawer
            </button>
          </div>
        ) : activeFile.encoding === 'base64' ? (
          <div className="h-full flex flex-col items-center justify-center p-8 space-y-3 text-xs">
            <p className="font-mono font-semibold">{activeFile.path}</p>
            <p className="text-zinc-500 tabular-nums">
              Binary Asset · {activeFile.mimeType} · {formatBytes(activeFile.originalSize)} (Encoded:{' '}
              {formatBytes(activeFile.encodedSize)})
            </p>
            {activeFile.mimeType.startsWith('image/') && (
              <img
                src={`data:${activeFile.mimeType};base64,${activeFile.content}`}
                alt={activeFile.name}
                className="max-w-xs max-h-56 rounded-lg border border-zinc-200 dark:border-zinc-800"
              />
            )}
          </div>
        ) : (
          <Suspense
            fallback={<div className="p-6 text-xs text-zinc-500">Loading Monaco Editor…</div>}
          >
            <MonacoEditor
              height="100%"
              language={inferMonacoLanguage(activeFile.path)}
              theme={theme === 'dark' ? 'vs-dark' : 'vs'}
              value={editorValue}
              onMount={(editor) => {
                monacoEditorRef.current = editor as unknown as {
                  getAction?: (id: string) => { run?: () => void } | undefined;
                  trigger?: (source: string, handlerId: string, payload?: unknown) => void;
                };
              }}
              onChange={(val) => {
                if (!canEditCode) return;
                setDraftBuffers((prev) => ({
                  ...prev,
                  [activeFile.path]: val ?? '',
                }));
              }}
              options={{
                readOnly: !canEditCode,
                minimap: {
                  enabled:
                    Boolean(activePlan.features.advancedMonaco) &&
                    rightTab === 'code',
                },
                fontSize: profile?.preferences?.editorFontSize || 13,
                tabSize: profile?.preferences?.editorTabSize || 2,
                wordWrap: profile?.preferences?.editorWordWrap === false ? 'off' : 'on',
                automaticLayout: true,
                scrollBeyondLastLine: false,
              }}
            />
          </Suspense>
        )}
      </div>
    </div>
  );

  const renderPreviewFramePane = () => {
    const isFullscreenRight = fullscreenPane === 'right';
    const isLandscapeBox = previewOrientation === 'landscape';
    const boxWidth = isFullscreenRight
      ? viewport === 'desktop'
        ? '100%'
        : viewport === 'tablet'
          ? isLandscapeBox
            ? 'min(100%, 1024px)'
            : 'min(100%, 768px)'
          : isLandscapeBox
            ? 'min(100%, 667px)'
            : 'min(100%, 375px)'
      : viewport === 'desktop'
        ? 'min(100%, 460px)'
        : viewport === 'tablet'
          ? isLandscapeBox
            ? 'min(100%, 820px)'
            : 'min(100%, 640px)'
          : isLandscapeBox
            ? 'min(100%, 620px)'
            : 'min(100%, 375px)';

    const boxHeight = isFullscreenRight
      ? '100%'
      : viewport === 'mobile' && isLandscapeBox
        ? 'min(100%, 375px)'
        : 'min(100%, 620px)';

    const scaleRatio = previewZoom / 100;

    return (
      <div className="flex-1 flex flex-col min-h-0 min-w-0 bg-zinc-100/90 dark:bg-zinc-900">
        <div className="flex-1 p-3 sm:p-5 flex items-center justify-center overflow-auto min-h-0">
          <div
            data-testid="boxed-preview-container"
            style={{ width: boxWidth, height: boxHeight }}
            className="min-h-[300px] flex flex-col bg-white border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden shadow-md transition-all"
          >
            <div className="h-7 px-3 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 flex items-center justify-between gap-2 shrink-0 text-[10px] font-mono text-zinc-500">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="inline-flex items-center gap-1 shrink-0" aria-hidden="true">
                  <span className="w-2 h-2 rounded-full bg-zinc-300 dark:bg-zinc-700" />
                  <span className="w-2 h-2 rounded-full bg-zinc-300 dark:bg-zinc-700" />
                  <span className="w-2 h-2 rounded-full bg-zinc-300 dark:bg-zinc-700" />
                </span>
                <span className="truncate">/{previewPage}</span>
              </div>
              <span className="shrink-0 uppercase tracking-wider text-[9px] text-zinc-400 tabular-nums">
                {previewZoom !== 100 ? `${previewZoom}% · ` : ''}
                {isFullscreenRight
                  ? viewport === 'desktop'
                    ? 'Full Screen'
                    : `${viewport} ${previewOrientation}`
                  : viewport === 'desktop'
                    ? 'Preview Box'
                    : `${viewport} ${previewOrientation}`}
              </span>
            </div>
            <div className="flex-1 min-h-0 overflow-hidden bg-white">
              <iframe
                key={`${previewPage}-${previewNonce}`}
                title="CraftSite Live Preview"
                srcDoc={previewDoc.html}
                sandbox="allow-scripts allow-forms allow-modals"
                style={
                  scaleRatio === 1
                    ? undefined
                    : {
                        width: `${100 / scaleRatio}%`,
                        height: `${100 / scaleRatio}%`,
                        transform: `scale(${scaleRatio})`,
                        transformOrigin: 'top left',
                      }
                }
                className="w-full h-full border-0 bg-white"
              />
            </div>
          </div>
        </div>

        <PreviewConsoleBar
          entries={consoleEntries}
          diagnostics={projectDiagnostics}
          expanded={consoleExpanded}
          onToggleExpand={() => setConsoleExpanded((v) => !v)}
          onClear={() => setConsoleEntries([])}
          onRecheckBuild={() => void handleRecheckDiagnostics()}
          onOpenFile={(filePath) => openFileTab(filePath)}
          onFixWithAi={handleFixConsoleWithAi}
          generating={generating}
        />
      </div>
    );
  };

  return (
    <AppShell
      title={project.name}
      breadcrumb={`Studio${isSharedWorkspace ? ` · Shared (${projectRole.toUpperCase()})` : ''} · ${formatBytes(totalUsedBytes)} / ${formatBytes(activePlan.limits.maxProjectStorageBytes)}`}
      fullBleed
      collapsibleDesktopSidebar
      compactHeader={isLandscapeCompact}
      actions={
        <div className="flex items-center gap-1.5">
          {!isLandscapeCompact && (
            <button
              type="button"
              onClick={() => setFilesDrawerOpen(true)}
              title="Open Project Files & Starter Kits"
              aria-label="Open Project Files"
              className="hidden sm:inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium hover:bg-zinc-100 dark:hover:bg-zinc-900"
            >
              <FolderOpen className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              <span>Files</span>
              <span className="font-mono text-[10px] text-zinc-500 tabular-nums">
                ({fileCount})
              </span>
            </button>
          )}

          <select
            aria-label="Workspace layout mode"
            value={normalizedViewMode}
            onChange={(e) => {
              setFullscreenPane(null);
              setWorkspaceViewMode(e.target.value as WorkspaceLayoutMode);
            }}
            title="Switch between Auto, Desktop Landscape, Desktop Portrait, Mobile Portrait, and Mobile Landscape Studio UIs"
            className={`hidden md:block rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-[11px] font-medium px-2 ${
              isLandscapeCompact ? 'h-7' : 'h-8'
            }`}
          >
            <option value="auto">
              Auto (
              {autoLayoutKind === 'mobile-landscape'
                ? 'Mobile Landscape'
                : autoLayoutKind === 'mobile-portrait'
                  ? 'Mobile Portrait'
                  : autoLayoutKind === 'desktop-portrait'
                    ? 'Desktop Portrait'
                    : 'Desktop Landscape'}
              )
            </option>
            <option value="desktop-landscape">Desktop Landscape</option>
            <option value="desktop-portrait">Desktop Portrait</option>
            <option value="mobile-portrait">Mobile Portrait</option>
            <option value="mobile-landscape">Mobile Landscape</option>
          </select>

          <button
            type="button"
            onClick={() => setTeamOpen(true)}
            title="Team Collaboration (Premium)"
            aria-label="Team Collaboration"
            className={`hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium hover:bg-zinc-100 dark:hover:bg-zinc-900 ${
              isLandscapeCompact ? 'h-7 w-7 justify-center' : 'h-8 px-2.5'
            }`}
          >
            <Users className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            {!isLandscapeCompact && <span className="hidden lg:inline">Team</span>}
          </button>

          {!isLandscapeCompact && (
            <>
              <button
                type="button"
                onClick={() => setDriveOpen(true)}
                title="Google Drive Sync & Backup"
                aria-label="Google Drive Sync"
                className="hidden xl:inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium hover:bg-zinc-100 dark:hover:bg-zinc-900"
              >
                <HardDrive className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>Drive</span>
              </button>
              <button
                type="button"
                onClick={() => setGithubOpen(true)}
                title="GitHub Repository Sync"
                aria-label="GitHub Repository Sync"
                className="hidden xl:inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium hover:bg-zinc-100 dark:hover:bg-zinc-900"
              >
                <FolderGit2 className="w-3.5 h-3.5" />
                <span>GitHub</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setMemoryOpen(true)}
            title="Project Memory"
            aria-label="Project Memory"
            className={`hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium hover:bg-zinc-100 dark:hover:bg-zinc-900 ${
              isLandscapeCompact ? 'h-7 w-7 justify-center' : 'h-8 px-2.5'
            }`}
          >
            <Brain className="w-3.5 h-3.5" />
            {!isLandscapeCompact && <span className="hidden lg:inline">Memory</span>}
          </button>

          <button
            type="button"
            onClick={() => setVersionsOpen(true)}
            title="Version & Operation History"
            aria-label="Version History"
            className={`hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium hover:bg-zinc-100 dark:hover:bg-zinc-900 ${
              isLandscapeCompact ? 'h-7 w-7 justify-center' : 'h-8 px-2.5'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            {!isLandscapeCompact && <span className="hidden lg:inline">History</span>}
          </button>

          {!floatingPrefs.visible && (
            <button
              type="button"
              onClick={() => setControlCenterOpen(true)}
              title="Open Studio Control Center"
              aria-label="Open Studio Control Center"
              className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium hover:bg-zinc-100 dark:hover:bg-zinc-900"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              <span className="hidden lg:inline">Controls</span>
            </button>
          )}

          {!isLandscapeCompact && (
            <button
              type="button"
              onClick={handleExportZip}
              title={
                activePlan.features.zipDownload
                  ? 'Download source ZIP'
                  : 'ZIP Export disabled on current plan'
              }
              className="hidden xl:inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium hover:bg-zinc-100 dark:hover:bg-zinc-900"
            >
              <Archive className="w-3.5 h-3.5" />
              <span>ZIP</span>
            </button>
          )}

          {projectRole === 'owner' && (
            <Link
              to={`/projects/${project.id}/settings`}
              title="Project Settings & Watermark"
              aria-label="Project Settings"
              className={`inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium hover:bg-zinc-100 dark:hover:bg-zinc-900 ${
                isLandscapeCompact ? 'h-7 px-2' : 'h-8 px-2.5'
              }`}
            >
              <Settings className="w-3.5 h-3.5" />
              {!isLandscapeCompact && <span className="hidden lg:inline">Settings</span>}
            </Link>
          )}

          {!isLandscapeCompact && project.publishedSlug && (
            <a
              href={`/${project.publishedSlug}`}
              target="_blank"
              rel="noopener noreferrer"
              title={`Open live website at /${project.publishedSlug}`}
              className="hidden lg:inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium hover:bg-zinc-100 dark:hover:bg-zinc-900 whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Live</span>
            </a>
          )}

          {!isLandscapeCompact && canPublishSite && (
            <button
              type="button"
              onClick={() => setPublishOpen(true)}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90 whitespace-nowrap"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{project.publishedSlug ? 'Republish' : 'Publish'}</span>
            </button>
          )}
        </div>
      }
    >
      {/* Shared Hidden File & ZIP Upload Inputs */}
      <input
        ref={fileUploadRef}
        type="file"
        multiple
        onChange={handleUploadFiles}
        className="hidden"
      />
      <input
        ref={zipUploadRef}
        type="file"
        accept=".zip,application/zip"
        onChange={handleUploadZip}
        className="hidden"
      />

      {effectiveLayout === 'mobile-landscape' ? (
        <MobileLandscapeStudio
          project={project}
          files={files}
          isPremium={isPremium}
          canEditCode={canEditCode}
          canModifyFiles={canModifyWorkspaceFiles}
          canPublishProject={canPublishSite}
          showActivityLogs={showActivityLogs}
          theme={theme}
          providerId={providerId}
          activeConnection={activeConnection}
          activeDisplayName={activeDisplayName}
          connections={connections}
          permittedCatalogue={permittedCatalogue}
          providerVerified={Boolean(providerSession?.verified)}
          availableModels={providerSession?.models || []}
          selectedModel={providerSession?.selectedModel || projectModel}
          generationMode={generationMode}
          powerLevel={powerLevel}
          targetStack={targetStack}
          onSelectProviderOrConnection={handleSelectProviderOrConnection}
          onSelectModel={handleSelectModel}
          onSetGenerationMode={setGenerationMode}
          onSetPowerLevel={handleSetPowerLevel}
          onSetTargetStack={setTargetStack}
          onOpenKeyModal={() => {
            setKeyReplaceError(null);
            setKeyReplaceOpen(true);
          }}
          onOpenFilesDrawer={() => setFilesDrawerOpen(true)}
          chats={chats}
          promptInput={promptInput}
          generating={generating}
          streamStatus={streamStatus}
          streamText={streamText}
          streamPhase={streamPhase}
          thoughtChars={thoughtChars}
          runProgress={runProgress}
          aiError={aiError}
          aiErrorDetails={aiErrorDetails}
          chatBottomRef={chatBottomRef}
          onPromptInputChange={setPromptInput}
          onGenerateSubmit={handleGenerate}
          onStopGeneration={handleStopGeneration}
          onOpenEnhancer={() => setEnhancerOpen(true)}
          onSubmitClarificationAnswers={handleSubmitClarificationAnswers}
          onProceedWithClarificationDefaults={handleProceedWithClarificationDefaults}
          activeFile={activeFile}
          editorValue={editorValue}
          onEditDraft={(path, val) =>
            setDraftBuffers((prev) => ({
              ...prev,
              [path]: val,
            }))
          }
          previewHtml={previewDoc.html}
          previewPage={previewPage}
          previewNonce={previewNonce}
          onRefreshPreview={() => setPreviewNonce((n) => n + 1)}
          onOpenPreviewNewTab={handleOpenPreviewNewTab}
          onOpenPublish={() => setPublishOpen(true)}
          onOpenHistory={() => setVersionsOpen(true)}
          onOpenTeam={() => setTeamOpen(true)}
          onOpenDrive={() => setDriveOpen(true)}
          onOpenGitHub={() => setGithubOpen(true)}
          clarificationMode={clarificationMode}
          onToggleClarificationMode={handleToggleClarificationMode}
          consoleEntries={consoleEntries}
          diagnostics={projectDiagnostics}
          consoleExpanded={consoleExpanded}
          onToggleConsoleExpand={() => setConsoleExpanded((v) => !v)}
          onClearConsole={() => setConsoleEntries([])}
          onRecheckBuild={() => void handleRecheckDiagnostics()}
          onOpenFile={(path) => {
            setActiveFilePath(path);
            setOpenTabs((prev) => (prev.includes(path) ? prev : [...prev, path]));
          }}
          onFixConsoleWithAi={handleFixConsoleWithAi}
          onSwitchLayoutView={
            normalizedViewMode !== 'auto' ? () => setWorkspaceViewMode('auto') : undefined
          }
        />
      ) : effectiveLayout === 'mobile-portrait' ? (
        <MobileStudioLayout
          project={project}
          files={files}
          limits={activePlan.limits}
          isPremium={isPremium}
          canEditCode={canEditCode}
          canExportZip={Boolean(activePlan.features.zipDownload)}
          canModifyFiles={canModifyWorkspaceFiles}
          canPublishProject={canPublishSite}
          showActivityLogs={showActivityLogs}
          theme={theme}
          editorFontSize={profile?.preferences?.editorFontSize}
          editorTabSize={profile?.preferences?.editorTabSize}
          editorWordWrap={profile?.preferences?.editorWordWrap}
          providerId={providerId}
          selectedConnectionId={selectedConnectionId}
          activeConnection={activeConnection}
          activeDisplayName={activeDisplayName}
          connections={connections}
          permittedCatalogue={permittedCatalogue}
          canUseActiveProvider={providerAccessCheck}
          isOfficialGeminiPath={isOfficialGeminiPath}
          providerVerified={Boolean(providerSession?.verified)}
          hasCustomKey={Boolean(providerSession?.apiKey)}
          availableModels={providerSession?.models || []}
          selectedModel={providerSession?.selectedModel || projectModel}
          selectedModelInfo={selectedModelInfo}
          generationMode={generationMode}
          powerLevel={powerLevel}
          clarificationMode={clarificationMode}
          targetStack={targetStack}
          onSelectProviderOrConnection={handleSelectProviderOrConnection}
          onSelectModel={handleSelectModel}
          onSetGenerationMode={setGenerationMode}
          onSetPowerLevel={handleSetPowerLevel}
          onSetTargetStack={setTargetStack}
          onLoadStarterStack={handleLoadStarterStack}
          onToggleClarificationMode={handleToggleClarificationMode}
          onOpenKeyModal={() => {
            setKeyReplaceError(null);
            setKeyReplaceOpen(true);
          }}
          chats={chats}
          promptInput={promptInput}
          generating={generating}
          streamStatus={streamStatus}
          streamText={streamText}
          streamPhase={streamPhase}
          thoughtChars={thoughtChars}
          contextWarning={contextWarning}
          manifestItems={manifestItems}
          runProgress={runProgress}
          aiError={aiError}
          aiErrorDetails={aiErrorDetails}
          latestSuggestions={latestSuggestions}
          chatBottomRef={chatBottomRef}
          onPromptInputChange={setPromptInput}
          onGenerateSubmit={handleGenerate}
          onSubmitClarificationAnswers={handleSubmitClarificationAnswers}
          onProceedWithClarificationDefaults={handleProceedWithClarificationDefaults}
          onStopGeneration={handleStopGeneration}
          onRetryFailedManifest={() => void handleRetryFailedManifest()}
          onOpenEnhancer={() => setEnhancerOpen(true)}
          fileSearch={fileSearch}
          selectedFolder={selectedFolder}
          activeFile={activeFile}
          activeFilePath={activeFilePath}
          editorValue={editorValue}
          isFileDirty={isFileDirty}
          savingFile={savingFile}
          fileError={fileError}
          onFileSearchChange={setFileSearch}
          onSelectFolder={setSelectedFolder}
          onOpenFile={(path) => {
            setActiveFilePath(path);
            setOpenTabs((prev) => (prev.includes(path) ? prev : [...prev, path]));
          }}
          onEditDraft={(path, val) =>
            setDraftBuffers((prev) => ({
              ...prev,
              [path]: val,
            }))
          }
          onSaveCurrentFile={() => void handleSaveCurrentFile()}
          onNewFile={(folder) => handleNewFile(folder)}
          onNewFolder={(folder) => handleNewFolder(folder)}
          onRenameOrMove={handleRenameEntry}
          onCopyFile={handleCopyEntry}
          onDeleteEntry={handleDeleteEntry}
          onDownloadFile={downloadSingleProjectFile}
          onDropMove={(src, dest) => {
            void handleDropMoveEntry(src, dest);
          }}
          onTriggerUploadFiles={() => fileUploadRef.current?.click()}
          onTriggerUploadZip={() => zipUploadRef.current?.click()}
          onExportZip={() => void handleExportZip()}
          previewHtml={previewDoc.html}
          previewPage={previewPage}
          previewNonce={previewNonce}
          viewport={viewport}
          watermarkEnabled={projectSettings.watermark.enabled}
          onSetViewport={setViewport}
          onRefreshPreview={() => setPreviewNonce((n) => n + 1)}
          onOpenPreviewNewTab={handleOpenPreviewNewTab}
          consoleEntries={consoleEntries}
          diagnostics={projectDiagnostics}
          consoleExpanded={consoleExpanded}
          onToggleConsoleExpand={() => setConsoleExpanded((v) => !v)}
          onClearConsole={() => setConsoleEntries([])}
          onRecheckBuild={() => void handleRecheckDiagnostics()}
          onFixConsoleWithAi={handleFixConsoleWithAi}
          onOpenPublish={() => setPublishOpen(true)}
          onOpenMemory={() => setMemoryOpen(true)}
          onOpenHistory={() => setVersionsOpen(true)}
          onOpenTeam={() => setTeamOpen(true)}
          onOpenDrive={() => setDriveOpen(true)}
          onOpenGitHub={() => setGithubOpen(true)}
          isDesktopScreen={viewportDims.width >= 768}
          onSwitchToDesktopView={() => setWorkspaceViewMode('desktop-landscape')}
        />
      ) : (
        /* DESKTOP LANDSCAPE (2-Pane Split) & DESKTOP PORTRAIT (Stacked Vertical Studio) */
        <div
          ref={splitContainerRef}
          data-testid={
            effectiveLayout === 'desktop-portrait'
              ? 'desktop-portrait-studio'
              : 'desktop-studio-workspace'
          }
          className={`flex-1 flex ${
            effectiveLayout === 'desktop-portrait' ? 'flex-col' : 'flex-row'
          } h-[calc(100dvh-3.5rem)] min-h-0 overflow-hidden relative`}
        >
          {/* PROMPT & BUILDER PANEL (Left in Landscape, Top in Desktop Portrait) */}
          <section
            aria-label="AI Prompt and Answers"
            style={
              fullscreenPane === 'left' || effectiveLayout === 'desktop-portrait'
                ? undefined
                : {
                    width: `${chatPanePct}%`,
                  }
            }
            className={
              fullscreenPane === 'right'
                ? 'hidden'
                : fullscreenPane === 'left'
                  ? 'fixed inset-0 z-50 w-full flex flex-col bg-white dark:bg-zinc-950 min-h-0'
                  : effectiveLayout === 'desktop-portrait'
                    ? 'h-[46%] min-h-[340px] max-h-[55%] shrink-0 border-b border-zinc-200 dark:border-zinc-800 flex flex-col bg-white dark:bg-zinc-950 overflow-hidden'
                    : 'shrink-0 min-w-[260px] lg:min-w-[300px] border-r border-zinc-200 dark:border-zinc-800 flex flex-col bg-white dark:bg-zinc-950 min-h-0 overflow-hidden'
            }
          >
            {/* Left Panel Sub-Header */}
            <div className="h-10 px-3 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/90 dark:bg-zinc-900/60 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-600 dark:text-zinc-300 truncate">
                  Prompt &amp; Builder
                </span>
                {generating && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950/50 text-[10px] font-mono font-semibold text-blue-700 dark:text-blue-300 capitalize">
                    {streamPhase}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setAutoPreviewEnabled((v) => !v)}
                  title={
                    autoPreviewEnabled
                      ? 'Auto-Preview ON: updates live preview automatically while AI streams'
                      : 'Auto-Preview OFF'
                  }
                  aria-pressed={autoPreviewEnabled}
                  className={`inline-flex items-center gap-1 h-7 px-2 rounded-md border text-[10px] font-semibold transition-colors ${
                    autoPreviewEnabled
                      ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300'
                      : 'border-zinc-200 dark:border-zinc-800 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-900'
                  }`}
                >
                  <Zap className="w-3 h-3" />
                  <span>Auto-Preview</span>
                </button>
                <button
                  type="button"
                  onClick={() => setFullscreenPane((p) => (p === 'left' ? null : 'left'))}
                  aria-label={
                    fullscreenPane === 'left'
                      ? 'Exit prompt fullscreen'
                      : 'Fullscreen prompt panel'
                  }
                  title={
                    fullscreenPane === 'left'
                      ? 'Exit fullscreen'
                      : 'Fullscreen Left Prompt Panel'
                  }
                  className="p-1.5 rounded-md text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/70 dark:hover:bg-zinc-800"
                >
                  {fullscreenPane === 'left' ? (
                    <Minimize2 className="w-3.5 h-3.5" />
                  ) : (
                    <Maximize2 className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>

            {/* Provider / Connection, Model, Website Stack & Power Config Bar */}
            <div className="p-3 border-b border-zinc-200 dark:border-zinc-800 space-y-2.5 bg-zinc-50/70 dark:bg-zinc-900/40 shrink-0">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="ai-provider" className="block text-[11px] font-medium text-zinc-500">
                      Connection / Provider
                    </label>
                    <Link
                      to="/settings/api-keys"
                      className="text-[10px] font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      Manage →
                    </Link>
                  </div>
                  <select
                    id="ai-provider"
                    value={activeConnection ? `conn:${activeConnection.id}` : `prov:${providerId}`}
                    onChange={(e) => handleSelectProviderOrConnection(e.target.value)}
                    className="w-full h-8 px-2 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs"
                  >
                    {connections.length > 0 && (
                      <optgroup label="My AI Connections">
                        {connections.map((conn) => {
                          const perm = canUserUseConnection(
                            conn,
                            templatesMap,
                            isPremium,
                            Boolean(activePlan.features.customProviders)
                          );
                          return (
                            <option key={conn.id} value={`conn:${conn.id}`}>
                              {conn.name} · {conn.providerName}
                              {!perm.allowed ? ' (Restricted)' : ''}
                            </option>
                          );
                        })}
                      </optgroup>
                    )}
                    <optgroup label="Platform Providers">
                      {permittedCatalogue.length > 0 ? (
                        permittedCatalogue.map((tpl) => (
                          <option key={tpl.id} value={`prov:${tpl.id}`}>
                            {tpl.name}
                          </option>
                        ))
                      ) : (
                        <>
                          <option value="prov:gemini">Google Gemini</option>
                          <option value="prov:radoxai">Radox AI</option>
                          <option value="prov:openai">OpenAI</option>
                          <option value="prov:openrouter">OpenRouter</option>
                          <option value="prov:anthropic">Anthropic Claude</option>
                        </>
                      )}
                    </optgroup>
                  </select>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="ai-model" className="block text-[11px] font-medium text-zinc-500">
                      Model (Project)
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setKeyReplaceError(null);
                        setKeyReplaceOpen(true);
                      }}
                      title={`Change ${activeDisplayName} API key anytime`}
                      className="inline-flex items-center gap-1 text-[10px] font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      <KeyRound className="w-2.5 h-2.5" />
                      <span>
                        {isOfficialGeminiPath && providerSession?.apiKey
                          ? 'Custom Key'
                          : providerSession?.verified || providerSession?.apiKey
                            ? 'Change Key'
                            : 'Set Key'}
                      </span>
                    </button>
                  </div>
                  {providerSession?.verified && providerSession.models.length > 0 ? (
                    <select
                      id="ai-model"
                      value={providerSession.selectedModel}
                      onChange={(e) => handleSelectModel(e.target.value)}
                      className="w-full h-8 px-2 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs font-mono"
                    >
                      {providerSession.models.map((m) => (
                        <option
                          key={m.id}
                          value={m.id}
                          disabled={m.isCompatibleForCodeGen === false}
                        >
                          {m.isCompatibleForCodeGen === false
                            ? `[Incompatible] ${m.id}`
                            : m.id}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setKeyReplaceError(null);
                        setKeyReplaceOpen(true);
                      }}
                      className="w-full flex items-center justify-center h-8 px-2 rounded-md border border-zinc-300 dark:border-zinc-700 text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:bg-zinc-100 dark:hover:bg-zinc-900"
                    >
                      {isOfficialGeminiPath ? 'Configure Gemini Key →' : 'Connect Key →'}
                    </button>
                  )}
                </div>
              </div>

              {!providerAccessCheck.allowed && (
                <div className="p-2 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-[11px] text-amber-800 dark:text-amber-300 flex items-center justify-between gap-2">
                  <span>{providerAccessCheck.reason}</span>
                  {activeConnection?.category === 'custom' &&
                    !activePlan.features.customProviders && (
                      <Link to="/pricing" className="shrink-0 font-semibold underline">
                        Upgrade
                      </Link>
                    )}
                </div>
              )}

              {selectedModelInfo?.isCompatibleForCodeGen === false && (
                <p className="text-[11px] text-amber-700 dark:text-amber-400">
                  Selected model is incompatible with code generation: {selectedModelInfo.incompatibilityReason}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <div className="inline-flex p-0.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
                    <button
                      type="button"
                      onClick={() => setGenerationMode('stream')}
                      className={`px-2 py-1 rounded text-[11px] font-medium ${
                        generationMode === 'stream'
                          ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950'
                          : 'text-zinc-600 dark:text-zinc-400'
                      }`}
                    >
                      Stream
                    </button>
                    <button
                      type="button"
                      onClick={() => setGenerationMode('file-by-file')}
                      className={`px-2 py-1 rounded text-[11px] font-medium ${
                        generationMode === 'file-by-file'
                          ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950'
                          : 'text-zinc-600 dark:text-zinc-400'
                      }`}
                    >
                      File-by-File
                    </button>
                  </div>

                  <div className="inline-flex items-center gap-1">
                    <Layers className="w-3 h-3 text-zinc-500 hidden xl:inline" />
                    <select
                      aria-label="Target website stack"
                      value={targetStack}
                      onChange={(e) => setTargetStack(e.target.value as WebsiteStackPreset)}
                      title="Choose preferred web stack (HTML/CSS/JS, React+Vite TSX, Tailwind, 3D/Canvas)"
                      className="h-7 px-1.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-[10px] font-medium"
                    >
                      {WEBSITE_STACK_PRESETS.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Model Power Selector */}
                <div className="flex items-center gap-1">
                  <span className="text-[10px] font-medium text-zinc-500 hidden xl:inline">Power</span>
                  <div
                    role="group"
                    aria-label="Model power"
                    className="inline-flex p-0.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                  >
                    {(
                      [
                        { id: 'fast', label: 'Fast', title: 'Lowest latency & fast iterations' },
                        { id: 'balanced', label: 'Balanced', title: 'Recommended speed & quality' },
                        { id: 'high', label: 'High', title: 'Deep reasoning & larger output' },
                        { id: 'max', label: 'Max', title: 'Maximum thinking & full output budget' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        title={opt.title}
                        data-power={opt.id}
                        aria-pressed={powerLevel === opt.id}
                        onClick={() => handleSetPowerLevel(opt.id)}
                        className={`px-2 py-1 rounded text-[10px] font-semibold transition-colors ${
                          powerLevel === opt.id
                            ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950'
                            : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Chat, Clarifications & Live Build Activity Feed */}
            <div className="flex-1 overflow-y-auto p-3.5 space-y-3.5">
              {chats.length === 0 && !generating && !streamText && manifestItems.length === 0 && (
                <div className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/40 space-y-2 text-xs">
                  <p className="font-semibold">CraftSite AI Website Studio</p>
                  <p className="text-zinc-600 dark:text-zinc-400 leading-relaxed">
                    Build HTML/CSS/JS, Tailwind CSS, React + Vite TSX, or 3D Canvas websites. Prompts and answers live here on the left while the right workspace renders live changes automatically.
                  </p>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {WEBSITE_STACK_PRESETS.filter((s) => s.id !== 'auto').map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() =>
                          void handleLoadStarterStack(
                            preset.id as Exclude<WebsiteStackPreset, 'auto'>
                          )
                        }
                        className="px-2 py-1 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-[10px] font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900"
                      >
                        Scaffold {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {chats.map((msg) => (
                <div
                  key={msg.id}
                  className={`p-3.5 rounded-xl border text-xs leading-relaxed space-y-2.5 ${
                    msg.role === 'user'
                      ? 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 ml-6'
                      : msg.error
                        ? 'border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 mr-4'
                        : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 mr-4'
                  }`}
                >
                  <div className="flex items-center justify-between text-[10px] font-mono text-zinc-500">
                    <span>{msg.role === 'user' ? 'You' : `CraftSite · ${msg.model || msg.provider || ''}`}</span>
                    <span className="tabular-nums">{new Date(msg.createdAt).toLocaleTimeString()}</span>
                  </div>
                  <div className="whitespace-pre-wrap break-words">{msg.content}</div>
                  {msg.role === 'assistant' &&
                    msg.clarifications &&
                    msg.clarifications.length > 0 && (
                      <ClarificationCard
                        questions={msg.clarifications}
                        answered={msg.clarificationAnswered}
                        disabled={generating}
                        onSubmitAnswers={(ans) =>
                          handleSubmitClarificationAnswers(msg.id, ans)
                        }
                        onProceedWithDefaults={() =>
                          handleProceedWithClarificationDefaults(msg.id)
                        }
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

              {/* AI Suggested Improvements ("Add This") */}
              {!generating && latestSuggestions.length > 0 && (
                <div className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                    Suggested Next Steps
                  </p>
                  <div className="space-y-2">
                    {latestSuggestions.map((sug, i) => (
                      <div
                        key={`${sug.title}-${i}`}
                        className="p-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 flex items-start justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold">{sug.title}</p>
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 line-clamp-2">
                            {sug.instruction}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setPromptInput(sug.instruction)}
                          className="shrink-0 px-2.5 py-1 rounded-md bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-[11px] font-semibold hover:opacity-90"
                        >
                          Add This
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Mode B File Manifest Queue Activity Card */}
              {manifestItems.length > 0 && (
                <div className="space-y-2">
                  <BuildActivityCard
                    isLive={generating}
                    phase={generating ? 'writing' : 'completed'}
                    activeStepLabel={
                      generating
                        ? `Writing files (${manifestItems.filter((m) => m.status === 'completed').length}/${manifestItems.length})`
                        : undefined
                    }
                    model={providerSession?.selectedModel}
                    powerLevel={powerLevel}
                    startedAt={runProgress?.startedAt}
                    completedAt={runProgress?.completedAt}
                    steps={manifestItems.map((m, idx): LiveBuildStep => ({
                      id: `live-manifest-${idx}-${m.path}`,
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
                  {manifestItems.some((m) => m.status === 'error' || m.status === 'pending') &&
                    !generating && (
                      <button
                        type="button"
                        onClick={() => handleRetryFailedManifest()}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Resume / Retry Failed Files</span>
                      </button>
                    )}
                </div>
              )}

              {/* Mode A Live Streaming Activity Card */}
              {generating && generationMode === 'stream' && showActivityLogs && (
                (() => {
                  const activity = parseStreamingBuildActivity(streamText, {
                    phase: streamPhase,
                    thoughtChars,
                  });
                  return (
                    <BuildActivityCard
                      isLive
                      phase={activity.phase}
                      activeStepLabel={activity.activeStepLabel || runProgress?.operation}
                      narrative={activity.cleanNarrative}
                      steps={activity.steps}
                      model={providerSession?.selectedModel}
                      powerLevel={powerLevel}
                      startedAt={runProgress?.startedAt}
                      rawOutput={streamText}
                      thoughtChars={thoughtChars}
                    />
                  );
                })()
              )}

              <div ref={chatBottomRef} />
            </div>

            {/* Prompt Input Footer */}
            <form
              onSubmit={handleGenerate}
              className="p-3.5 border-t border-zinc-200 dark:border-zinc-800 space-y-2.5 bg-white dark:bg-zinc-950 shrink-0"
            >
              {contextWarning && (
                <div className="p-2 rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30 text-[11px] text-amber-800 dark:text-amber-300">
                  {contextWarning}
                </div>
              )}

              {aiError && (
                <div
                  role="alert"
                  className="p-2.5 rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-[11px] text-red-700 dark:text-red-300 space-y-2"
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      {aiErrorDetails && (
                        <span className="inline-block px-1.5 py-0.5 rounded bg-red-100 dark:bg-red-900/50 text-[10px] font-mono font-semibold uppercase">
                          {formatCategoryBadge(aiErrorDetails.category)}
                        </span>
                      )}
                      <p>{aiError}</p>
                    </div>
                  </div>
                  {aiErrorDetails?.recoverableWithNewKey && (
                    <button
                      type="button"
                      onClick={() => {
                        setKeyReplaceError(null);
                        setKeyReplaceOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold"
                    >
                      <KeyRound className="w-3 h-3" />
                      <span>Replace {activeDisplayName} Key &amp; Resume</span>
                    </button>
                  )}
                </div>
              )}

              {streamStatus && (
                <p className="text-[11px] font-mono text-zinc-500 truncate">
                  {streamStatus}
                </p>
              )}

              {/* Composer Mode & Enhancer Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  role="switch"
                  aria-checked={clarificationMode}
                  onClick={handleToggleClarificationMode}
                  title="Ask concise clarifying questions before building when requirements are ambiguous"
                  className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border text-[11px] font-medium transition-colors ${
                    clarificationMode
                      ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300'
                      : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-200'
                  }`}
                >
                  <HelpCircle className="w-3 h-3" />
                  <span>Ask Before Building</span>
                </button>

                <button
                  type="button"
                  disabled={!promptInput.trim() || generating}
                  onClick={() => setEnhancerOpen(true)}
                  title="Enhance Prompt (Ctrl + Shift + E)"
                  className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-[11px] font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40"
                >
                  <Sparkles className="w-3 h-3 text-blue-600 dark:text-blue-400" />
                  <span>Enhance</span>
                </button>
              </div>

              <textarea
                rows={3}
                value={promptInput}
                disabled={!canUseWorkspaceAi}
                onChange={(e) => setPromptInput(e.target.value)}
                placeholder={
                  canUseWorkspaceAi
                    ? 'Describe any HTML/CSS/JS, React TSX, Tailwind, or 3D website…'
                    : 'View-only collaborator mode: AI building is disabled for viewers.'
                }
                aria-label="Website builder prompt"
                className="w-full resize-none rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-3 text-xs focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:opacity-60"
              />

              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-zinc-500 tabular-nums">
                  {fileCount} files in context
                  {isSharedWorkspace ? ` · ${projectRole.toUpperCase()}` : ''}
                </span>
                {generating ? (
                  <button
                    type="button"
                    onClick={handleStopGeneration}
                    className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-red-600 text-white text-xs font-semibold"
                  >
                    <Square className="w-3 h-3" />
                    <span>Stop</span>
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!promptInput.trim() || !canUseWorkspaceAi}
                    className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold disabled:opacity-40"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{canUseWorkspaceAi ? 'Generate' : 'Read-Only'}</span>
                  </button>
                )}
              </div>
            </form>
          </section>

          {/* Desktop Landscape Resizable Split Divider */}
          {fullscreenPane === null && effectiveLayout === 'desktop-landscape' && (
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize AI panel and workspace"
              onMouseDown={() => {
                draggingSplitRef.current = true;
              }}
              className="w-1 cursor-col-resize bg-transparent hover:bg-blue-600/40 transition-colors shrink-0"
            />
          )}

          {/* RIGHT PANEL: Live Preview, Split Code+Preview, or Monaco Code Workspace */}
          <section
            aria-label="Preview and Code Workspace"
            className={
              fullscreenPane === 'left'
                ? 'hidden'
                : fullscreenPane === 'right'
                  ? 'fixed inset-0 z-50 flex flex-col min-w-0 bg-zinc-50 dark:bg-zinc-950'
                  : 'flex-1 flex flex-col min-w-0 bg-zinc-50 dark:bg-zinc-950 min-h-0 overflow-hidden'
            }
          >
            {/* Workspace Sub-Toolbar */}
            <div className="h-10 px-3 border-b border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 flex items-center justify-between gap-2 shrink-0">
              <div className="inline-flex p-0.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900">
                <button
                  type="button"
                  onClick={() => setRightTab('preview')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold ${
                    rightTab === 'preview'
                      ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  <Play className="w-3 h-3" />
                  <span>Preview</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRightTab('split')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold ${
                    rightTab === 'split'
                      ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  <Columns2 className="w-3 h-3" />
                  <span>Split</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRightTab('code')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold ${
                    rightTab === 'code'
                      ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  <Code2 className="w-3.5 h-3.5" />
                  <span>Code</span>
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                {rightTab !== 'preview' && !canEditCode && (
                  <span className="hidden xl:inline text-[11px] font-mono text-zinc-500">
                    Read-Only Code
                  </span>
                )}
                {rightTab !== 'preview' && isFileDirty && canEditCode && (
                  <button
                    type="button"
                    disabled={savingFile}
                    onClick={handleSaveCurrentFile}
                    className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold"
                  >
                    <Save className="w-3 h-3" />
                    <span>{savingFile ? 'Saving…' : 'Save'}</span>
                  </button>
                )}

                {rightTab !== 'code' && (
                  <>
                    <span className="hidden 2xl:inline text-[11px] font-mono text-zinc-500 mr-1 whitespace-nowrap">
                      {projectSettings.watermark.enabled ? 'Watermark' : 'Clean'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setViewport('desktop')}
                      aria-label="Desktop preview"
                      className={`p-1.5 rounded-md border ${
                        viewport === 'desktop'
                          ? 'border-zinc-950 dark:border-white bg-zinc-100 dark:bg-zinc-900'
                          : 'border-transparent text-zinc-500'
                      }`}
                    >
                      <Monitor className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewport('tablet')}
                      aria-label="Tablet preview"
                      className={`p-1.5 rounded-md border ${
                        viewport === 'tablet'
                          ? 'border-zinc-950 dark:border-white bg-zinc-100 dark:bg-zinc-900'
                          : 'border-transparent text-zinc-500'
                      }`}
                    >
                      <Tablet className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewport('mobile')}
                      aria-label="Mobile preview"
                      className={`p-1.5 rounded-md border ${
                        viewport === 'mobile'
                          ? 'border-zinc-950 dark:border-white bg-zinc-100 dark:bg-zinc-900'
                          : 'border-transparent text-zinc-500'
                      }`}
                    >
                      <Smartphone className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewNonce((n) => n + 1)}
                      aria-label="Refresh preview"
                      className="p-1.5 rounded-md text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-900"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={handleOpenPreviewNewTab}
                      aria-label="Open preview in new tab"
                      className="p-1.5 rounded-md text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-900"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => setFullscreenPane((p) => (p === 'right' ? null : 'right'))}
                  aria-label={
                    fullscreenPane === 'right'
                      ? 'Exit workspace fullscreen'
                      : 'Fullscreen preview panel'
                  }
                  title={
                    fullscreenPane === 'right'
                      ? 'Exit fullscreen'
                      : 'Fullscreen Right Workspace Panel'
                  }
                  className="p-1.5 rounded-md text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-900"
                >
                  {fullscreenPane === 'right' ? (
                    <Minimize2 className="w-3.5 h-3.5" />
                  ) : (
                    <Maximize2 className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>

            {rightTab === 'preview' ? (
              renderPreviewFramePane()
            ) : rightTab === 'code' ? (
              renderCodeEditorPane()
            ) : (
              <div
                className={`flex-1 min-h-0 flex overflow-hidden ${
                  chatPanePct <= 50 || fullscreenPane === 'right'
                    ? 'flex-col lg:flex-row'
                    : 'flex-col'
                }`}
              >
                <div
                  className={`flex-1 min-h-[240px] flex flex-col min-w-0 ${
                    chatPanePct <= 50 || fullscreenPane === 'right'
                      ? 'lg:min-h-0 border-b lg:border-b-0 lg:border-r border-zinc-200 dark:border-zinc-800'
                      : 'border-b border-zinc-200 dark:border-zinc-800'
                  }`}
                >
                  {renderCodeEditorPane()}
                </div>
                <div
                  className={`flex-1 min-h-[260px] flex flex-col min-w-0 ${
                    chatPanePct <= 50 || fullscreenPane === 'right' ? 'lg:min-h-0' : ''
                  }`}
                >
                  {renderPreviewFramePane()}
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {/* Top Bar Project Files Explorer + Starter Kits Drawer */}
      <TopFilesDrawer
        open={filesDrawerOpen}
        onClose={() => setFilesDrawerOpen(false)}
        files={files}
        limits={activePlan.limits}
        activeFilePath={activeFilePath}
        selectedFolder={selectedFolder}
        fileSearch={fileSearch}
        fileError={fileError}
        targetStack={targetStack}
        onFileSearchChange={setFileSearch}
        onSelectFolder={setSelectedFolder}
        onOpenFile={openFileTab}
        onNewFile={(folder) => handleNewFile(folder)}
        onNewFolder={(folder) => handleNewFolder(folder)}
        onRenameOrMove={handleRenameEntry}
        onCopyFile={handleCopyEntry}
        onDeleteEntry={handleDeleteEntry}
        onDownloadFile={downloadSingleProjectFile}
        onDropMove={(src, dest) => {
          void handleDropMoveEntry(src, dest);
        }}
        onTriggerUploadFiles={() => fileUploadRef.current?.click()}
        onTriggerUploadZip={() => zipUploadRef.current?.click()}
        onExportZip={() => void handleExportZip()}
        onLoadStarterStack={(stack) => void handleLoadStarterStack(stack)}
      />

      <PublishModal
        open={publishOpen}
        onClose={() => setPublishOpen(false)}
        uid={effectiveOwnerUid}
        actorUid={firebaseUser?.uid || ''}
        canPublish={canPublishSite}
        ownerName={profile?.name || firebaseUser?.email || 'CraftSite User'}
        project={project}
        files={files}
        onPublished={(rec) => {
          setProject((prev) =>
            prev
              ? {
                  ...prev,
                  publishedSlug: rec.slug,
                  lastPublishedAt: rec.updatedAt,
                }
              : prev
          );
          logProjectActivity('Published site', 'publish', `/${rec.slug}`);
        }}
      />

      <VersionHistoryModal
        open={versionsOpen}
        onClose={() => setVersionsOpen(false)}
        uid={effectiveOwnerUid}
        projectId={project.id}
        files={files}
        isPremium={isPremium}
        planFeatures={activePlan.features}
        onRestored={(nextFiles) => {
          setFiles(nextFiles);
          setDraftBuffers({});
          setPreviewNonce((n) => n + 1);
          logProjectActivity('Restored checkpoint', 'file', `${nextFiles.length} files restored`);
        }}
      />

      <ProjectMemoryModal
        open={memoryOpen}
        onClose={() => setMemoryOpen(false)}
        uid={effectiveOwnerUid}
        memory={memory}
        onSaved={(next) => {
          setMemory(next);
          logProjectActivity('Updated project memory', 'file', next.projectSummary || project.name);
        }}
      />

      <TeamCollaborationModal
        open={teamOpen}
        onClose={() => setTeamOpen(false)}
        effectiveOwnerUid={effectiveOwnerUid}
        currentUser={{
          uid: firebaseUser?.uid || '',
          email: firebaseUser?.email || '',
          name: profile?.name || firebaseUser?.email || 'CraftSite User',
        }}
        project={project}
        projectRole={projectRole}
        subscription={subscription}
        premiumPlan={plans.premium || DEFAULT_PREMIUM_PLAN}
        onLeftProject={() => navigate('/projects')}
      />

      <DriveSyncModal
        open={driveOpen}
        onClose={() => setDriveOpen(false)}
        effectiveOwnerUid={effectiveOwnerUid}
        project={project}
        files={files}
        activePlan={activePlan}
        limits={activePlan.limits}
        isPremium={isPremium}
        canModifyFiles={canModifyWorkspaceFiles}
        onFilesUpdated={(nextFiles) => {
          setFiles(nextFiles);
          setDraftBuffers({});
          setPreviewNonce((n) => n + 1);
        }}
        onLogActivity={(action, detail) => logProjectActivity(action, 'file', detail)}
      />

      <GitHubSyncModal
        open={githubOpen}
        onClose={() => setGithubOpen(false)}
        effectiveOwnerUid={effectiveOwnerUid}
        project={project}
        files={files}
        activePlan={activePlan}
        limits={activePlan.limits}
        isPremium={isPremium}
        canModifyFiles={canModifyWorkspaceFiles}
        onFilesUpdated={(nextFiles) => {
          setFiles(nextFiles);
          setDraftBuffers({});
          setPreviewNonce((n) => n + 1);
        }}
        onLogActivity={(action, detail) => logProjectActivity(action, 'file', detail)}
      />

      <PromptEnhancerModal
        open={enhancerOpen}
        onClose={() => setEnhancerOpen(false)}
        originalPrompt={promptInput}
        defaultStyle={profile?.preferences?.defaultEnhancerStyle || 'Standard'}
        projectName={project.name}
        existingFilePaths={files.filter((f) => f.type === 'file').map((f) => f.path)}
        onApplyPrompt={(enhancedText, mode) => {
          setPromptInput((prev) =>
            mode === 'replace'
              ? enhancedText
              : prev.trim()
                ? `${prev.trim()}\n\n${enhancedText}`
                : enhancedText
          );
        }}
      />

      {keyReplaceOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="key-replace-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <form
            onSubmit={handleReplaceKeyAndResume}
            className="w-full max-w-md rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 space-y-4 shadow-xl text-xs"
          >
            <div className="flex items-center justify-between">
              <h2 id="key-replace-title" className="font-display text-base font-bold">
                Configure {activeDisplayName} API Key
              </h2>
              <button
                type="button"
                onClick={() => setKeyReplaceOpen(false)}
                aria-label="Close key replacement dialog"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-zinc-600 dark:text-zinc-400">
              Switch or update your {activeDisplayName} API key anytime without losing project files, memory, chat history, or recovery checkpoints. Keys are never stored on CraftSite servers.
            </p>
            {keyReplaceError && (
              <div className="p-2.5 rounded border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300">
                {keyReplaceError}
              </div>
            )}
            <input
              type="password"
              autoFocus
              required
              value={replacementKeyInput}
              onChange={(e) => setReplacementKeyInput(e.target.value)}
              placeholder={`Paste ${activeDisplayName} API key`}
              className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              {isOfficialGeminiPath && providerSession?.apiKey ? (
                <button
                  type="button"
                  disabled={replacingKey}
                  onClick={handleRevertGeminiToServerDefault}
                  className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold text-blue-600 dark:text-blue-400 hover:bg-zinc-100 dark:hover:bg-zinc-900"
                >
                  Use Server Default Key
                </button>
              ) : (
                <span />
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setKeyReplaceOpen(false)}
                  className="h-9 px-4 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={replacingKey || !replacementKeyInput.trim()}
                  className="h-9 px-4 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold disabled:opacity-50"
                >
                  {replacingKey ? 'Verifying…' : 'Verify & Use Key'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {fileDialog && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="file-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <form
            onSubmit={handleConfirmFileDialog}
            className="w-full max-w-md rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h2 id="file-dialog-title" className="font-display text-base font-bold">
                {fileDialog.title}
              </h2>
              <button
                type="button"
                onClick={() => setFileDialog(null)}
                aria-label="Close dialog"
                className="p-1 rounded hover:bg-zinc-100 dark:hover:bg-zinc-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {fileDialog.description && (
              <p className="text-xs text-zinc-600 dark:text-zinc-400">
                {fileDialog.description}
              </p>
            )}
            {fileDialog.inputValue !== undefined && (
              <input
                type="text"
                autoFocus
                required
                value={fileDialog.inputValue}
                onChange={(e) =>
                  setFileDialog((prev) =>
                    prev ? { ...prev, inputValue: e.target.value } : prev
                  )
                }
                className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            )}
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setFileDialog(null)}
                className="h-9 px-4 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className={`h-9 px-4 rounded-lg text-xs font-semibold ${
                  fileDialog.kind === 'delete' || fileDialog.kind === 'discard-tab'
                    ? 'bg-red-600 text-white'
                    : 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950'
                }`}
              >
                {fileDialog.kind === 'delete'
                  ? 'Delete'
                  : fileDialog.kind === 'discard-tab'
                    ? 'Discard Changes'
                    : 'Confirm'}
              </button>
            </div>
          </form>
        </div>
      )}
      {clarificationWarningOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="clarify-cost-warn-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 space-y-4 shadow-xl text-xs">
            <h2 id="clarify-cost-warn-title" className="font-display text-base font-bold">
              Enable Ask Before Building?
            </h2>
            <p className="text-zinc-600 dark:text-zinc-400 leading-relaxed">
              Clarification Mode asks your configured AI provider to generate multiple-choice requirements before editing files. That extra pre-build request uses additional API tokens and quota. You can toggle it off anytime.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setClarificationWarningOpen(false)}
                className="h-9 px-4 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmEnableClarificationMode}
                className="h-9 px-4 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold"
              >
                Confirm &amp; Enable
              </button>
            </div>
          </div>
        </div>
      )}

      <FloatingControlCenter
        open={controlCenterOpen}
        onOpenChange={setControlCenterOpen}
        effectiveLayout={effectiveLayout}
        prefs={floatingPrefs}
        onUpdatePrefs={(next) => {
          const sanitized = sanitizeControlCenterPrefs(next);
          setFloatingPrefs(sanitized);
          persistUserPreferences({ floatingControlCenter: sanitized });
        }}
        onResetPrefs={() => {
          const reset = sanitizeControlCenterPrefs(null);
          setFloatingPrefs(reset);
          persistUserPreferences({ floatingControlCenter: reset });
        }}
        project={project}
        files={files}
        limits={activePlan.limits}
        planFeatures={activePlan.features}
        quotaSummary={quotaSummary}
        onRenameProject={async (newName) => {
          if (!firebaseUser || projectRole !== 'owner') return;
          await renameProject(effectiveOwnerUid, project.id, newName);
          setProject((prev) => (prev ? { ...prev, name: newName } : prev));
        }}
        onDeleteProject={async () => {
          if (!firebaseUser || projectRole !== 'owner') return;
          await deleteProject(effectiveOwnerUid, project.id);
          navigate('/projects');
        }}
        onSaveCheckpointInline={async (summaryText) => {
          if (!firebaseUser || !canModifyWorkspaceFiles) return;
          await createProjectVersion({
            uid: effectiveOwnerUid,
            projectId: project.id,
            summary: summaryText,
            trigger: 'manual',
            files,
          });
          logProjectActivity('Saved manual checkpoint', 'file', summaryText);
        }}
        onOpenFilesDrawer={() => setFilesDrawerOpen(true)}
        onOpenMemory={() => setMemoryOpen(true)}
        onOpenHistory={() => setVersionsOpen(true)}
        onExportZip={() => void handleExportZip()}
        onOpenPublish={() => setPublishOpen(true)}
        onOpenTeam={() => setTeamOpen(true)}
        onOpenDrive={() => setDriveOpen(true)}
        onOpenGitHub={() => setGithubOpen(true)}
        projectRole={projectRole}
        canModifyFiles={canModifyWorkspaceFiles}
        canPublishProject={canPublishSite}
        providerId={providerId}
        activeConnection={activeConnection}
        activeDisplayName={activeDisplayName}
        connections={connections}
        permittedCatalogue={permittedCatalogue}
        availableModels={providerSession?.models || []}
        selectedModel={providerSession?.selectedModel || projectModel}
        providerVerified={Boolean(providerSession?.verified)}
        canUseActiveProvider={providerAccessCheck}
        onSelectProviderOrConnection={handleSelectProviderOrConnection}
        onSelectModel={handleSelectModel}
        onRefreshModels={handleRefreshActiveModels}
        onOpenKeyModal={() => {
          setKeyReplaceError(null);
          setKeyReplaceOpen(true);
        }}
        generationMode={generationMode}
        onSetGenerationMode={(mode) => {
          setGenerationMode(mode);
          persistProjectAiConfig({ generationMode: mode });
        }}
        powerLevel={powerLevel}
        onSetPowerLevel={handleSetPowerLevel}
        temperatureOverride={temperatureOverride}
        maxTokensOverride={maxTokensOverride}
        onSetTemperatureOverride={(temp) => {
          setTemperatureOverride(temp);
          persistProjectAiConfig({ temperature: temp });
        }}
        onSetMaxTokensOverride={(tokens) => {
          setMaxTokensOverride(tokens);
          persistProjectAiConfig({ maxTokens: tokens });
        }}
        autoPreviewEnabled={autoPreviewEnabled}
        onToggleAutoPreview={() => {
          const next = !autoPreviewEnabled;
          setAutoPreviewEnabled(next);
          persistProjectAiConfig({ autoPreview: next });
        }}
        clarificationMode={clarificationMode}
        onToggleClarificationMode={handleToggleClarificationMode}
        showActivityLogs={showActivityLogs}
        onToggleShowActivityLogs={() => {
          const next = !showActivityLogs;
          setShowActivityLogs(next);
          persistProjectAiConfig({ showActivityLogs: next });
        }}
        generating={generating}
        manifestItems={manifestItems}
        onStopGeneration={handleStopGeneration}
        onRetryFailedManifest={() => void handleRetryFailedManifest()}
        onContinueGeneration={() => {
          void submitGenerationPrompt(
            'Continue completing any remaining sections, polish, or pending functionality across the website cleanly.',
            { clarificationModeOverride: false }
          );
        }}
        targetStack={targetStack}
        onSetTargetStack={(stack) => {
          setTargetStack(stack);
          persistProjectAiConfig({ targetStack: stack });
        }}
        devFocus={devFocus}
        onSetDevFocus={(focus) => {
          setDevFocus(focus);
          persistProjectAiConfig({ devFocus: focus });
        }}
        rightTab={rightTab}
        onSetRightTab={setRightTab}
        fullscreenPane={fullscreenPane}
        onSetFullscreenPane={setFullscreenPane}
        workspaceViewMode={workspaceViewMode}
        onSetWorkspaceViewMode={(mode) => {
          setWorkspaceViewMode(mode);
          persistUserPreferences({ defaultWorkspaceLayout: mode });
        }}
        viewport={viewport}
        onSetViewport={setViewport}
        previewOrientation={previewOrientation}
        onSetPreviewOrientation={setPreviewOrientation}
        previewZoom={previewZoom}
        onSetPreviewZoom={setPreviewZoom}
        onRefreshPreview={() => setPreviewNonce((n) => n + 1)}
        onOpenPreviewNewTab={handleOpenPreviewNewTab}
        activeFilePath={activeFilePath}
        isFileDirty={isFileDirty}
        savingFile={savingFile}
        onSaveCurrentFile={() => void handleSaveCurrentFile()}
        editorFontSize={profile?.preferences?.editorFontSize || 13}
        editorTabSize={profile?.preferences?.editorTabSize || 2}
        editorWordWrap={profile?.preferences?.editorWordWrap ?? true}
        onUpdateEditorPrefs={(patch) => persistUserPreferences(patch)}
        onEditorFind={() => {
          const ed = monacoEditorRef.current;
          if (ed?.getAction) {
            ed.getAction('actions.find')?.run?.();
          } else if (ed?.trigger) {
            ed.trigger('control-center', 'actions.find', null);
          }
        }}
        onEditorFormat={() => {
          const ed = monacoEditorRef.current;
          if (ed?.getAction) {
            ed.getAction('editor.action.formatDocument')?.run?.();
          }
        }}
        consoleEntries={consoleEntries}
        onClearConsole={() => setConsoleEntries([])}
        onRecheckDiagnostics={handleRecheckDiagnostics}
        onFixConsoleWithAi={handleFixConsoleWithAi}
        theme={theme}
        onToggleTheme={toggleTheme}
        uiDensity={uiDensity}
        onSetUiDensity={(d) => {
          setUiDensity(d);
          persistUserPreferences({ uiDensity: d });
        }}
        soundEnabled={profile?.preferences?.soundEnabled !== false}
        soundVolume={profile?.preferences?.soundVolume ?? 0.7}
        soundPreset={profile?.preferences?.soundPreset || 'fanfare_high'}
        soundHighVolume={profile?.preferences?.soundHighVolume ?? true}
        browserNotifications={Boolean(profile?.preferences?.browserNotifications)}
        onUpdateAudioNotifyPrefs={(patch) => persistUserPreferences(patch)}
      />
    </AppShell>
  );
}
