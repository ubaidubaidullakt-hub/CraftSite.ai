export type BuiltinAIProviderId = 'gemini' | 'openai' | 'openrouter' | 'anthropic';

export type AIProviderId = BuiltinAIProviderId | (string & {});

export type ProviderCategory = 'official' | 'gateway' | 'custom';

export type ProviderCompatibilityType =
  | 'openai_compatible'
  | 'gemini_compatible'
  | 'anthropic_compatible'
  | 'custom_http';

export type ProviderAccessLevel = 'both' | 'free_only' | 'premium_only';

export type ProviderConnectionStatus =
  | 'connected'
  | 'unverified'
  | 'invalid_key'
  | 'auth_failed'
  | 'quota_exhausted'
  | 'rate_limited'
  | 'model_not_found'
  | 'endpoint_not_supported'
  | 'cors_restricted'
  | 'network_error'
  | 'connection_failed';

export interface ProviderConnectionConfig {
  connectionId?: string;
  compatibilityType: ProviderCompatibilityType;
  baseUrl: string;
  modelsEndpoint?: string;
  chatEndpoint?: string;
  apiVersion?: string;
  authHeaderName?: string;
  authPrefix?: string;
  customHeaders?: Record<string, string>;
}

export type GenerationMode = 'stream' | 'file-by-file';

export type ThinkingLevelOption = 'DEFAULT' | 'LOW' | 'MEDIUM' | 'HIGH' | 'XHIGH';

export type ModelPowerLevel = 'fast' | 'balanced' | 'high' | 'max';

export type DevelopmentFocusMode =
  | 'general'
  | 'website'
  | 'web-app'
  | 'browser-game'
  | 'ui-redesign'
  | 'debug'
  | 'refactor'
  | 'performance'
  | 'responsive'
  | 'accessibility'
  | 'testing';

export type TargetStackPreset =
  | 'auto'
  | 'html-static'
  | 'react-vite'
  | 'tailwind-landing'
  | 'threejs-app';

export type FloatingTriggerPlacement = 'bottom-right' | 'bottom-left' | 'top-right';

export type WorkspaceLayoutMode =
  | 'auto'
  | 'desktop-landscape'
  | 'desktop-portrait'
  | 'mobile-portrait'
  | 'mobile-landscape'
  | 'desktop'
  | 'tablet';

export interface ProjectAiConfig {
  provider?: AIProviderId;
  connectionId?: string;
  model?: string;
  powerLevel?: ModelPowerLevel;
  clarificationMode?: boolean;
  devFocus?: DevelopmentFocusMode;
  targetStack?: TargetStackPreset;
  generationMode?: GenerationMode;
  autoPreview?: boolean;
  showActivityLogs?: boolean;
  temperature?: number;
  maxTokens?: number;
}

export type PromptEnhancerStyle =
  | 'Standard'
  | 'Detailed'
  | 'Technical'
  | 'UI/UX Focused'
  | 'Bug Fix'
  | 'Feature Implementation';

export type PromptAccessType = 'both' | 'free_only' | 'premium_only';

export type CustomPromptPlacement = 'before_context' | 'after_context';

export type AIErrorCategory =
  | 'invalid_key'
  | 'expired_key'
  | 'quota_exceeded'
  | 'billing_limit'
  | 'rate_limit'
  | 'model_unavailable'
  | 'unsupported_operation'
  | 'network_error'
  | 'cors_error'
  | 'cancelled'
  | 'unknown';

export interface AIErrorDetails {
  category: AIErrorCategory;
  message: string;
  recoverableWithNewKey: boolean;
  retryable: boolean;
  httpStatus?: number;
}

export type AdminPermissionKey =
  | 'userManagement'
  | 'subscriptionManagement'
  | 'planManagement'
  | 'siteModeration'
  | 'announcementManagement'
  | 'providerConfig'
  | 'promptManagement'
  | 'analyticsAccess';

export type AdminPermissions = Record<AdminPermissionKey, boolean>;

export type SoundPresetId =
  | 'fanfare_high'
  | 'crystal_bell'
  | 'triple_ping'
  | 'warm_chord'
  | 'gentle_chime';

export interface FloatingControlCenterPrefs {
  visible?: boolean;
  placement?: FloatingTriggerPlacement;
  customPosition?: { xPct: number; yPct: number } | null;
  expanded?: boolean;
  pinnedIds?: string[];
  hiddenIds?: string[];
  orderIds?: string[];
}

export interface UserPreferences {
  theme?: 'light' | 'dark';
  defaultProvider?: AIProviderId;
  defaultConnectionId?: string;
  defaultModel?: string;
  defaultPowerLevel?: ModelPowerLevel;
  editorFontSize?: number;
  editorTabSize?: number;
  editorWordWrap?: boolean;
  soundEnabled?: boolean;
  soundVolume?: number;
  soundPreset?: SoundPresetId;
  soundHighVolume?: boolean;
  browserNotifications?: boolean;
  defaultEnhancerStyle?: PromptEnhancerStyle;
  defaultRightTab?: 'preview' | 'code';
  chatPaneRatio?: number;
  defaultClarificationMode?: boolean;
  clarificationWarningAccepted?: boolean;
  uiDensity?: 'comfortable' | 'compact';
  defaultWorkspaceLayout?: WorkspaceLayoutMode;
  floatingControlCenter?: FloatingControlCenterPrefs;
}

export interface UserProfile {
  uid: string;
  name: string;
  email: string;
  suspended: boolean;
  suspendedReason?: string;
  createdAt: number;
  updatedAt: number;
  preferences?: UserPreferences;
}

export interface PlanLimits {
  maxActiveProjects: number;
  maxFileSizeBytes: number;
  maxZipUploadBytes: number;
  maxZipExtractedBytes: number;
  maxProjectStorageBytes: number;
  maxFilesPerProject: number;
  maxFoldersPerProject: number;
  maxNestingDepth: number;
  warningThresholdPct?: number;
  maxTeamMembersPerProject?: number;
  maxPendingInvitationsPerProject?: number;
}

export interface PlanFeatures {
  manualSourceEdit: boolean;
  advancedMonaco: boolean;
  advancedFileOps: boolean;
  zipDownload: boolean;
  versionHistory: boolean;
  manualVersionSave: boolean;
  projectRestore: boolean;
  advancedDiagnostics: boolean;
  devModeControls: boolean;
  aiGeneration: boolean;
  customProviders: boolean;
  teamCollaboration?: boolean;
  projectSharing?: boolean;
  fileSharing?: boolean;
  googleDriveIntegration?: boolean;
  githubIntegration?: boolean;
}

export interface SubscriptionPlan {
  id: 'free' | 'premium' | string;
  name: string;
  tagline: string;
  description?: string;
  monthlyPrice: number;
  yearlyPrice: number;
  promoMonthlyPrice?: number | null;
  promoYearlyPrice?: number | null;
  currency: string;
  billingPeriodLabel?: string;
  enabled: boolean;
  publiclyDisplayed: boolean;
  configVersion: number;
  limits: PlanLimits;
  features: PlanFeatures;
  updatedAt: number;
  updatedByUid?: string;
}

export interface UserSubscription {
  uid: string;
  plan: 'free' | 'premium' | string;
  billingCycle?: 'monthly' | 'yearly' | 'custom';
  status: 'active' | 'expired' | 'revoked';
  startDate: number;
  expiresAt: number | null;
  grantedByUid?: string;
  activatedAt?: number;
  notes?: string;
}

export interface AdminRecord {
  uid: string;
  email: string;
  name: string;
  role: 'super_admin' | 'admin';
  active: boolean;
  permissions: AdminPermissions;
  grantedByUid: string;
  createdAt: number;
  updatedAt: number;
}

export interface WatermarkSettings {
  enabled: boolean;
  style: 'badge' | 'footer_link';
  position: 'bottom-right' | 'bottom-left';
  theme: 'auto' | 'light' | 'dark';
  text: string;
}

export interface ProjectSettings {
  websiteTitle?: string;
  websiteDescription?: string;
  faviconUrl?: string;
  themePreference?: 'auto' | 'light' | 'dark';
  customBrandingNote?: string;
  allowEditorsPublish?: boolean;
  watermark: WatermarkSettings;
  aiConfig?: ProjectAiConfig;
  updatedAt: number;
}

export interface ProjectSummary {
  id: string;
  ownerUid: string;
  name: string;
  description: string;
  templateType?: string;
  status: 'active' | 'archived';
  publishedSlug?: string | null;
  lastPublishedAt?: number | null;
  settings?: ProjectSettings;
  fileCount: number;
  folderCount: number;
  totalEncodedBytes: number;
  createdAt: number;
  updatedAt: number;
}

export interface ProjectFile {
  id: string;
  name: string;
  path: string;
  type: 'file' | 'folder';
  mimeType: string;
  encoding: 'utf8' | 'base64';
  content: string;
  originalSize: number;
  encodedSize: number;
  createdAt: number;
  updatedAt: number;
}

export interface ProjectMemory {
  projectId: string;
  originalRequirements: string;
  designDecisions: string[];
  userPreferences: string[];
  projectSummary: string;
  recentConversationSummary: string;
  fileManifest: string[];
  knownIssues: string[];
  pendingTasks: string[];
  implementationDecisions: string[];
  updatedAt: number;
}

export interface ChatBuildStep {
  id: string;
  op: string;
  actionLabel: string;
  path?: string;
  targetPath?: string;
  status: 'in_progress' | 'checking' | 'completed' | 'error';
  detail?: string;
}

export interface ClarificationQuestion {
  id: string;
  question: string;
  options: string[];
  allowCustom?: boolean;
  multiSelect?: boolean;
  recommendedOption?: string;
}

export interface StorageQuotaFileStat {
  path: string;
  encodedSize: number;
  percentOfLimit: number;
}

export interface StorageQuotaSummary {
  usedBytes: number;
  limitBytes: number;
  remainingBytes: number;
  usagePct: number;
  fileCount: number;
  maxFiles: number;
  remainingFileSlots: number;
  folderCount: number;
  maxFolders: number;
  remainingFolderSlots: number;
  isNearLimit: boolean;
  isAtOrOverLimit: boolean;
  isOverQuota: boolean;
  overQuotaReasons: string[];
  heaviestFiles: StorageQuotaFileStat[];
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  provider?: AIProviderId;
  model?: string;
  mode?: GenerationMode;
  powerLevel?: ModelPowerLevel;
  operationsCount?: number;
  buildSteps?: ChatBuildStep[];
  clarifications?: ClarificationQuestion[];
  clarificationAnswered?: boolean;
  error?: string;
  suggestions?: SuggestedImprovement[];
  createdAt: number;
}

export interface SuggestedImprovement {
  title: string;
  instruction: string;
}

export interface ProjectVersion {
  id: string;
  projectId: string;
  name?: string;
  description?: string;
  summary: string;
  trigger: 'manual' | 'ai_checkpoint' | 'destructive_backup' | 'restore';
  fileCount: number;
  totalEncodedBytes: number;
  filesSnapshot: Record<string, ProjectFile>;
  createdAt: number;
}

export type DiagnosticSeverity = 'error' | 'warning' | 'problem';

export interface DiagnosticIssue {
  id: string;
  severity: DiagnosticSeverity;
  category: string;
  message: string;
  filePath?: string;
  line?: number;
  suggestion?: string;
}

export interface BuildStatusSummary {
  ok: boolean;
  entryPath: string | null;
  checkedAt: number;
  fileCount: number;
  errorCount: number;
  warningCount: number;
  problemCount: number;
  message: string;
}

export interface OperationHistoryEntry {
  id: string;
  projectId: string;
  userRequest: string;
  provider: AIProviderId;
  model: string;
  mode: GenerationMode;
  status: 'completed' | 'partial' | 'failed' | 'cancelled';
  filesChanged: string[];
  checkpointId?: string;
  error?: string;
  startedAt: number;
  completedAt: number;
}

export interface PublishedSiteRecord {
  slug: string;
  projectId: string;
  ownerUid: string;
  ownerName: string;
  siteTitle: string;
  status: 'active' | 'disabled';
  disabledReason?: string;
  watermarkEnabled?: boolean;
  watermarkSettings?: WatermarkSettings;
  fileCount: number;
  totalEncodedBytes: number;
  publishedAt: number;
  updatedAt: number;
  files: Record<
    string,
    {
      path: string;
      mimeType: string;
      encoding: 'utf8' | 'base64';
      content: string;
    }
  >;
}

export interface Announcement {
  id: string;
  title: string;
  message: string;
  severity: 'info' | 'warning' | 'critical';
  published: boolean;
  createdByUid: string;
  createdAt: number;
  updatedAt: number;
}

export interface AuditLogEntry {
  id: string;
  action: string;
  category:
    | 'auth'
    | 'user'
    | 'subscription'
    | 'admin'
    | 'site'
    | 'plan'
    | 'settings'
    | 'prompt'
    | 'team';
  actorUid: string;
  actorEmail: string;
  targetId?: string;
  details: string;
  createdAt: number;
}

export interface PromptTemplateVersion {
  version: number;
  systemInstructions: string;
  websiteGuidelines: string;
  codingStandards: string;
  responsiveRules: string;
  accessibilityRules: string;
  securityRules: string;
  updatedByUid: string;
  createdAt: number;
}

export interface PromptTemplate {
  id: string;
  name: string;
  description: string;
  active: boolean;
  currentVersion: number;
  systemInstructions: string;
  websiteGuidelines: string;
  codingStandards: string;
  responsiveRules: string;
  accessibilityRules: string;
  securityRules: string;
  versions?: Record<string, PromptTemplateVersion>;
  updatedAt: number;
}

export interface CustomPromptItem {
  id: string;
  name: string;
  description: string;
  content: string;
  enabled: boolean;
  order: number;
  accessType: PromptAccessType;
  createdAt: number;
  updatedAt: number;
}

export interface CustomPromptsConfig {
  placement: CustomPromptPlacement;
  updatedAt: number;
}

export interface ProviderSetting {
  id: AIProviderId;
  name: string;
  enabled: boolean;
  globalInstructions: string;
  corsNote: string;
}

export interface ProviderSupportedCapabilities {
  streaming: boolean;
  modelDiscovery: boolean;
  vision?: boolean;
  toolCalling?: boolean;
  reasoning?: boolean;
  jsonOutput?: boolean;
}

export interface ProviderTemplateRecord {
  id: string;
  name: string;
  category: ProviderCategory;
  websiteUrl: string;
  docsUrl?: string;
  baseUrl: string;
  compatibilityType: ProviderCompatibilityType;
  modelsEndpoint: string;
  chatEndpoint: string;
  authHeaderName: string;
  authPrefix: string;
  apiVersion?: string;
  description: string;
  corsNote: string;
  globalInstructions?: string;
  modelConfigNotes?: string;
  enabled: boolean;
  accessLevel: ProviderAccessLevel;
  supportedCapabilities: ProviderSupportedCapabilities;
  displayOrder: number;
  builtIn?: boolean;
  readOnly?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface AIConnectionProfile {
  id: string;
  uid: string;
  name: string;
  templateId: string;
  providerName: string;
  category: ProviderCategory;
  baseUrl: string;
  compatibilityType: ProviderCompatibilityType;
  modelsEndpoint: string;
  chatEndpoint: string;
  apiVersion?: string;
  authHeaderName: string;
  authPrefix: string;
  customHeaders?: Record<string, string>;
  description?: string;
  selectedModel: string;
  manualModelId?: string;
  status: ProviderConnectionStatus;
  lastError?: string;
  supportedCapabilities?: Partial<ProviderSupportedCapabilities>;
  isDefault?: boolean;
  createdAt: number;
  updatedAt: number;
  lastUsedAt?: number;
}

export interface SiteAnalyticsEvent {
  id: string;
  slug: string;
  projectId: string;
  pagePath: string;
  referrerHost: string;
  deviceType: 'desktop' | 'mobile' | 'tablet';
  timestamp: number;
}

export interface SiteAnalyticsSummary {
  totalViews: number;
  last24HoursViews: number;
  last7DaysViews: number;
  lastVisitedAt: number | null;
  topPages: Array<{ path: string; views: number }>;
  dailyCounts: Array<{ date: string; views: number }>;
  devices: { desktop: number; mobile: number; tablet: number };
  topReferrers: Array<{ host: string; views: number }>;
  recentEvents: SiteAnalyticsEvent[];
}

export interface TelegramSettings {
  telegramUrl: string;
  paymentMessage: string;
  updatedAt: number;
}

export interface MaintenanceSettings {
  enabled: boolean;
  message: string;
  updatedAt: number;
}

export type NotificationEventType =
  | 'subscription'
  | 'project_created'
  | 'generation'
  | 'project_updated'
  | 'file_generated'
  | 'publishing'
  | 'generation_failed'
  | 'publishing_failed'
  | 'announcement'
  | 'admin'
  | 'team';

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  type: NotificationEventType;
  projectId?: string;
  projectName?: string;
  read: boolean;
  createdAt: number;
}

export interface AIModelInfo {
  id: string;
  name: string;
  provider: AIProviderId;
  description?: string;
  contextLength?: number;
  capabilities?: string[];
  supportsStreaming?: boolean;
  supportsThinking?: boolean;
  supportsVision?: boolean;
  supportsToolCalling?: boolean;
  supportsJsonOutput?: boolean;
  isCompatibleForCodeGen?: boolean;
  incompatibilityReason?: string;
}

export type FileOperationType =
  | 'create_file'
  | 'write_file'
  | 'replace_file'
  | 'append_file'
  | 'delete_file'
  | 'rename_file'
  | 'create_folder'
  | 'delete_folder'
  | 'move_file'
  | 'complete_generation';

export interface FileOperation {
  op: FileOperationType;
  path?: string;
  newPath?: string;
  content?: string;
  search?: string;
  replace?: string;
  summary?: string;
}

export interface ManifestItem {
  path: string;
  purpose: string;
  status: 'pending' | 'generating' | 'completed' | 'error';
  error?: string;
}

// ---------------------------------------------------------------------------
// Team Collaboration (Premium-only) & External Account Integrations
// ---------------------------------------------------------------------------

export type ProjectRole = 'owner' | 'editor' | 'viewer' | 'none';
export type CollaboratorRole = 'editor' | 'viewer';

export interface ProjectCollaborator {
  uid: string;
  email: string;
  name: string;
  role: CollaboratorRole;
  addedByUid: string;
  createdAt: number;
  updatedAt: number;
}

export interface SharedProjectRef {
  id: string; // `${ownerUid}__${projectId}`
  ownerUid: string;
  ownerEmail: string;
  ownerName: string;
  projectId: string;
  projectName: string;
  role: CollaboratorRole;
  joinedAt: number;
  updatedAt: number;
}

export interface ProjectInvitation {
  id: string;
  ownerUid: string;
  projectId: string;
  projectName: string;
  ownerEmail: string;
  ownerName: string;
  invitedEmail: string;
  invitedEmailKey: string;
  invitedUid?: string | null;
  role: CollaboratorRole;
  status: 'pending' | 'accepted' | 'rejected' | 'revoked';
  expiresAt: number;
  createdAt: number;
  updatedAt: number;
}

export interface ProjectAccessLink {
  token: string;
  ownerUid: string;
  projectId: string;
  projectName: string;
  ownerName: string;
  defaultRole: CollaboratorRole;
  enabled: boolean;
  expiresAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface ProjectAccessRequest {
  id: string;
  token: string;
  ownerUid: string;
  projectId: string;
  requesterUid: string;
  requesterEmail: string;
  requesterName: string;
  requestedRole: CollaboratorRole;
  message?: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: number;
  reviewedAt?: number;
  reviewedByUid?: string;
}

export interface ProjectActivityEntry {
  id: string;
  projectId: string;
  actorUid: string;
  actorName: string;
  actorEmail: string;
  action: string;
  category: 'team' | 'file' | 'ai' | 'publish';
  detail: string;
  createdAt: number;
}

export interface GoogleDriveQuotaInfo {
  limitBytes: number | null;
  usageBytes: number;
  usageInDriveBytes: number;
}

export interface GoogleDriveUserInfo {
  displayName: string;
  emailAddress: string;
  photoLink?: string;
}

export interface GoogleDriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes?: number;
  modifiedTime?: string;
  parents?: string[];
  webViewLink?: string;
  isFolder: boolean;
}

export interface GitHubUserSummary {
  id: number;
  login: string;
  name?: string | null;
  avatarUrl?: string | null;
  htmlUrl?: string | null;
}

export interface GitHubRepoItem {
  id: number;
  name: string;
  fullName: string;
  ownerLogin: string;
  private: boolean;
  defaultBranch: string;
  htmlUrl: string;
  description?: string | null;
  updatedAt?: string;
}

export interface GitHubTreeItem {
  path: string;
  type: 'blob' | 'tree';
  sha: string;
  size?: number;
}

export interface GitHubPushConflict {
  path: string;
  expectedSha?: string | null;
  remoteSha?: string | null;
  reason: 'modified_remotely' | 'deleted_remotely' | 'branch_head_changed';
}

export interface IntegrationsStatusSummary {
  googleDrive: {
    configured: boolean;
    clientId?: string;
    scopes: string[];
  };
  github: {
    configured: boolean;
    callbackUrls: string[];
    missingSecrets: string[];
  };
  chatgpt: {
    supported: false;
    reason: string;
  };
}


