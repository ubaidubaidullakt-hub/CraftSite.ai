import {
  get,
  orderByChild,
  push,
  query,
  ref,
  remove,
  set,
  update,
} from 'firebase/database';
import { db } from '../../config/firebase';
import {
  DEFAULT_FREE_PLAN,
  DEFAULT_PREMIUM_PLAN,
  DEFAULT_PROMPT_TEMPLATE,
  DEFAULT_PROVIDERS,
  DEFAULT_TELEGRAM_SETTINGS,
} from '../../constants/plans';
import { DEFAULT_PROVIDER_CATALOGUE } from '../../constants/providerCatalogue';
import type {
  AdminPermissions,
  AdminRecord,
  AIConnectionProfile,
  AIProviderId,
  Announcement,
  AuditLogEntry,
  ChatMessage,
  CustomPromptItem,
  CustomPromptsConfig,
  FileOperation,
  MaintenanceSettings,
  NotificationItem,
  OperationHistoryEntry,
  PlanLimits,
  ProjectAiConfig,
  ProjectFile,
  ProjectMemory,
  ProjectSettings,
  ProjectSummary,
  ProjectVersion,
  PromptAccessType,
  PromptTemplate,
  ProviderSetting,
  ProviderTemplateRecord,
  PublishedSiteRecord,
  SiteAnalyticsEvent,
  SiteAnalyticsSummary,
  SubscriptionPlan,
  TelegramSettings,
  UserProfile,
  UserSubscription,
} from '../../types/craftsite';
import {
  diffSubscriptionPlans,
  normalizePlansMap,
  normalizeSubscriptionPlan,
  validateSubscriptionPlan,
} from '../../utils/planConfig';
import {
  getUtf8ByteLength,
  inferMimeType,
  pathToRtdbId,
  validateProjectPath,
  validateSiteSlug,
} from '../../utils/pathValidation';
import {
  isReadOnlyProviderTemplate,
  sanitizeCustomHeaders,
  validateProviderBaseUrl,
} from '../../utils/providerAccess';
import { summarizeSiteAnalytics } from '../../utils/qrCode';
import {
  calculateProjectMetrics,
  checkUploadAndStorageQuota,
} from '../../utils/quotaEngine';
import {
  buildSynthesizedReactHostHtml,
  bundlePageToSrcDoc,
  type VirtualFileEntry,
} from '../../utils/previewBundler';
import { computeAutoCheckpointPruneIds } from '../../utils/versionHistory';
import {
  applyProjectSettingsToHtml,
  getDefaultProjectSettings,
} from '../../utils/watermark';

// ---------------------------------------------------------------------------
// Plans & Subscriptions
// ---------------------------------------------------------------------------

export async function getPlansMap(): Promise<Record<string, SubscriptionPlan>> {
  const snap = await get(ref(db, 'plans'));
  if (!snap.exists()) {
    return normalizePlansMap(null);
  }
  const val = snap.val() as Record<string, Partial<SubscriptionPlan>>;
  return normalizePlansMap(val);
}

export async function savePlan(
  plan: SubscriptionPlan,
  actor: { uid: string; email: string }
): Promise<SubscriptionPlan> {
  const existingSnap = await get(ref(db, `plans/${plan.id}`)).catch(() => null);
  const existingPlan = existingSnap?.exists()
    ? normalizeSubscriptionPlan(existingSnap.val() as Partial<SubscriptionPlan>, plan.id)
    : plan.id === 'premium'
      ? DEFAULT_PREMIUM_PLAN
      : DEFAULT_FREE_PLAN;

  const normalized = normalizeSubscriptionPlan(
    {
      ...plan,
      configVersion: Math.max(1, (existingPlan.configVersion || 1) + 1),
      updatedAt: Date.now(),
      updatedByUid: actor.uid,
    },
    plan.id
  );

  const validation = validateSubscriptionPlan(normalized);
  if (!validation.valid) {
    throw new Error(validation.errors[0] || 'Invalid plan configuration.');
  }

  const sanitized = sanitizeForRtdb(normalized);
  await set(ref(db, `plans/${plan.id}`), sanitized);
  const diffDetails = diffSubscriptionPlans(existingPlan, sanitized);
  await recordAuditLog({
    action: `Plan Updated: ${sanitized.name}`,
    category: 'plan',
    actorUid: actor.uid,
    actorEmail: actor.email,
    targetId: plan.id,
    details: `v${sanitized.configVersion}: ${diffDetails}`,
  });
  return sanitized;
}

export async function getUserSubscription(uid: string): Promise<UserSubscription> {
  const snap = await get(ref(db, `subscriptions/${uid}`));
  if (!snap.exists()) {
    return {
      uid,
      plan: 'free',
      status: 'active',
      startDate: Date.now(),
      expiresAt: null,
    };
  }
  const sub = snap.val() as UserSubscription;
  if (
    sub.plan === 'premium' &&
    sub.expiresAt !== null &&
    sub.expiresAt < Date.now()
  ) {
    return {
      ...sub,
      plan: 'free',
      status: 'expired',
    };
  }
  return sub;
}

export function isSubscriptionPremiumActive(sub: UserSubscription | null): boolean {
  if (!sub) return false;
  if (sub.plan !== 'premium' || sub.status !== 'active') return false;
  if (sub.expiresAt !== null && sub.expiresAt < Date.now()) return false;
  return true;
}

export async function grantOrUpdateSubscription(params: {
  targetUid: string;
  planId: 'free' | 'premium' | string;
  expiresAt: number | null;
  billingCycle?: 'monthly' | 'yearly' | 'custom';
  notes?: string;
  actor: { uid: string; email: string };
}): Promise<void> {
  const now = Date.now();
  const record: UserSubscription = {
    uid: params.targetUid,
    plan: params.planId,
    billingCycle: params.billingCycle || 'custom',
    status: 'active',
    startDate: now,
    expiresAt: params.expiresAt,
    grantedByUid: params.actor.uid,
    activatedAt: now,
    notes: params.notes || '',
  };
  await set(ref(db, `subscriptions/${params.targetUid}`), record);
  await pushNotification(params.targetUid, {
    title:
      params.planId === 'premium'
        ? 'Premium Plan Activated'
        : 'Subscription Updated',
    message:
      params.planId === 'premium'
        ? `Your CraftSite Premium subscription is now active${params.expiresAt ? ` until ${new Date(params.expiresAt).toLocaleDateString()}` : ''}.`
        : 'Your subscription plan was updated by an administrator.',
    type: 'subscription',
  });
  await recordAuditLog({
    action: `Subscription Set to ${params.planId.toUpperCase()}`,
    category: 'subscription',
    actorUid: params.actor.uid,
    actorEmail: params.actor.email,
    targetId: params.targetUid,
    details: params.expiresAt
      ? `Expires ${new Date(params.expiresAt).toISOString()}`
      : 'No expiration',
  });
}

export async function revokeSubscription(params: {
  targetUid: string;
  actor: { uid: string; email: string };
}): Promise<void> {
  const now = Date.now();
  const record: UserSubscription = {
    uid: params.targetUid,
    plan: 'free',
    status: 'revoked',
    startDate: now,
    expiresAt: null,
    grantedByUid: params.actor.uid,
    activatedAt: now,
  };
  await set(ref(db, `subscriptions/${params.targetUid}`), record);
  await pushNotification(params.targetUid, {
    title: 'Subscription Revoked',
    message: 'Your Premium subscription was revoked and returned to Free.',
    type: 'subscription',
  });
  await recordAuditLog({
    action: 'Subscription Revoked',
    category: 'subscription',
    actorUid: params.actor.uid,
    actorEmail: params.actor.email,
    targetId: params.targetUid,
    details: 'Reverted user to Free plan.',
  });
}

// ---------------------------------------------------------------------------
// Projects & Files
// ---------------------------------------------------------------------------

export async function listUserProjects(uid: string): Promise<ProjectSummary[]> {
  const snap = await get(ref(db, `userProjects/${uid}`));
  if (!snap.exists()) return [];
  const data = snap.val() as Record<string, ProjectSummary>;
  return Object.values(data).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export async function getProjectSummary(
  uid: string,
  projectId: string
): Promise<ProjectSummary | null> {
  const snap = await get(ref(db, `userProjects/${uid}/${projectId}`));
  return snap.exists() ? (snap.val() as ProjectSummary) : null;
}

export async function createProject(params: {
  uid: string;
  name: string;
  description: string;
  starterTemplate?: 'blank' | 'landing' | 'portfolio';
  limits: PlanLimits;
}): Promise<ProjectSummary> {
  const existing = await listUserProjects(params.uid);
  const activeCount = existing.filter((p) => p.status === 'active').length;
  if (activeCount >= params.limits.maxActiveProjects) {
    throw new Error(
      `Active project limit reached (${activeCount}/${params.limits.maxActiveProjects}). Delete an existing project or upgrade to Premium.`
    );
  }

  const now = Date.now();
  const projectRef = push(ref(db, `userProjects/${params.uid}`));
  const projectId = projectRef.key!;

  const starterHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${params.name.trim()}</title>
  <link rel="stylesheet" href="assets/css/style.css" />
</head>
<body>
  <header class="site-header">
    <div class="container nav-row">
      <a href="index.html" class="brand">${params.name.trim()}</a>
      <nav class="nav-links">
        <a href="index.html">Home</a>
        <a href="about.html">About</a>
      </nav>
    </div>
  </header>
  <main class="container hero">
    <h1>${params.name.trim()}</h1>
    <p>${params.description.trim() || 'Generated and hosted with CraftSite. Use the AI Website Builder to customize this project.'}</p>
    <a href="about.html" class="btn">Learn More</a>
  </main>
  <script src="assets/js/main.js"></script>
</body>
</html>`;

  const starterAbout = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>About — ${params.name.trim()}</title>
  <link rel="stylesheet" href="assets/css/style.css" />
</head>
<body>
  <header class="site-header">
    <div class="container nav-row">
      <a href="index.html" class="brand">${params.name.trim()}</a>
      <nav class="nav-links">
        <a href="index.html">Home</a>
        <a href="about.html">About</a>
      </nav>
    </div>
  </header>
  <main class="container hero">
    <h1>About ${params.name.trim()}</h1>
    <p>This multi-page starter is ready for live AI editing, preview, and publishing.</p>
    <a href="index.html" class="btn">Back Home</a>
  </main>
</body>
</html>`;

  const starterCss = `:root {
  --bg: #ffffff;
  --fg: #09090b;
  --muted: #52525b;
  --border: #e4e4e7;
}
* { box-sizing: border-box; }
body {
  margin: 0;
  font-family: system-ui, -apple-system, sans-serif;
  background: var(--bg);
  color: var(--fg);
  line-height: 1.6;
}
.container { max-width: 1040px; margin: 0 auto; padding: 0 24px; }
.site-header { border-bottom: 1px solid var(--border); padding: 16px 0; }
.nav-row { display: flex; align-items: center; justify-content: space-between; }
.brand { font-weight: 700; text-decoration: none; color: var(--fg); }
.nav-links { display: flex; gap: 20px; }
.nav-links a { color: var(--muted); text-decoration: none; font-size: 14px; }
.nav-links a:hover { color: var(--fg); }
.hero { padding: 80px 24px; }
.hero h1 { font-size: clamp(2rem, 4vw, 3.25rem); margin: 0 0 16px; line-height: 1.1; }
.hero p { max-width: 560px; color: var(--muted); margin: 0 0 28px; }
.btn {
  display: inline-block;
  background: var(--fg);
  color: var(--bg);
  padding: 10px 20px;
  border-radius: 6px;
  text-decoration: none;
  font-size: 14px;
  font-weight: 600;
}
`;

  const starterJs = `document.addEventListener('DOMContentLoaded', () => {
  console.info('CraftSite project initialized.');
});`;

  const starterEntries: ProjectFile[] =
    params.starterTemplate === 'blank'
      ? [
          buildFileRecord('index.html', '<!doctype html>\n<html lang="en">\n<head>\n  <meta charset="UTF-8" />\n  <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n  <title>' + params.name.trim() + '</title>\n</head>\n<body>\n  <main><h1>' + params.name.trim() + '</h1></main>\n</body>\n</html>', now),
        ]
      : [
          buildFolderRecord('assets', now),
          buildFolderRecord('assets/css', now),
          buildFolderRecord('assets/js', now),
          buildFileRecord('index.html', starterHtml, now),
          buildFileRecord('about.html', starterAbout, now),
          buildFileRecord('assets/css/style.css', starterCss, now),
          buildFileRecord('assets/js/main.js', starterJs, now),
        ];

  const metrics = calculateProjectMetrics(starterEntries);
  const summary: ProjectSummary = {
    id: projectId,
    ownerUid: params.uid,
    name: params.name.trim(),
    description: params.description.trim(),
    templateType: params.starterTemplate || 'landing',
    status: 'active',
    publishedSlug: null,
    lastPublishedAt: null,
    settings: getDefaultProjectSettings({
      name: params.name.trim(),
      description: params.description.trim(),
    }),
    fileCount: metrics.fileCount,
    folderCount: metrics.folderCount,
    totalEncodedBytes: metrics.totalEncodedBytes,
    createdAt: now,
    updatedAt: now,
  };

  await set(projectRef, summary);

  const filesMap: Record<string, ProjectFile> = {};
  for (const entry of starterEntries) {
    filesMap[entry.id] = entry;
  }
  await set(ref(db, `projectFiles/${params.uid}/${projectId}`), filesMap);

  const initialMemory: ProjectMemory = {
    projectId,
    originalRequirements: params.description.trim() || params.name.trim(),
    designDecisions: ['Clean responsive layout', 'Semantic HTML5 structure'],
    userPreferences: [],
    projectSummary: `Website project "${params.name.trim()}"`,
    recentConversationSummary: 'Project initialized with starter structure.',
    fileManifest: starterEntries.filter((e) => e.type === 'file').map((e) => e.path),
    knownIssues: [],
    pendingTasks: [],
    implementationDecisions: [],
    updatedAt: now,
  };
  await set(ref(db, `projectMemory/${params.uid}/${projectId}`), initialMemory);

  await pushNotification(params.uid, {
    title: 'Project Created',
    message: `"${summary.name}" is ready in CraftSite Studio.`,
    type: 'project_created',
    projectId,
    projectName: summary.name,
  });

  return summary;
}

export function buildFileRecord(
  normalizedPath: string,
  content: string,
  timestamp = Date.now(),
  encoding: 'utf8' | 'base64' = 'utf8',
  originalSizeOverride?: number
): ProjectFile {
  const name = normalizedPath.split('/').pop() || normalizedPath;
  const encodedSize = getUtf8ByteLength(content);
  return {
    id: pathToRtdbId(normalizedPath),
    name,
    path: normalizedPath,
    type: 'file',
    mimeType: inferMimeType(normalizedPath),
    encoding,
    content,
    originalSize: originalSizeOverride ?? encodedSize,
    encodedSize,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

export function buildFolderRecord(
  normalizedPath: string,
  timestamp = Date.now()
): ProjectFile {
  const name = normalizedPath.split('/').pop() || normalizedPath;
  return {
    id: pathToRtdbId(`dir:${normalizedPath}`),
    name,
    path: normalizedPath,
    type: 'folder',
    mimeType: 'inode/directory',
    encoding: 'utf8',
    content: '',
    originalSize: 0,
    encodedSize: 0,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

export async function renameProject(
  uid: string,
  projectId: string,
  newName: string
): Promise<void> {
  await update(ref(db, `userProjects/${uid}/${projectId}`), {
    name: newName.trim(),
    updatedAt: Date.now(),
  });
}

export async function updateProjectGeneralInfo(params: {
  uid: string;
  projectId: string;
  name: string;
  description: string;
}): Promise<void> {
  await update(ref(db, `userProjects/${params.uid}/${params.projectId}`), {
    name: params.name.trim(),
    description: params.description.trim(),
    updatedAt: Date.now(),
  });
}

export async function updateProjectSettings(params: {
  uid: string;
  projectId: string;
  settings: ProjectSettings;
}): Promise<ProjectSettings> {
  const summary = await getProjectSummary(params.uid, params.projectId);
  if (!summary || summary.ownerUid !== params.uid) {
    throw new Error('Unauthorized or project not found.');
  }
  const normalized: ProjectSettings = {
    ...params.settings,
    updatedAt: Date.now(),
  };
  await update(ref(db, `userProjects/${params.uid}/${params.projectId}`), {
    settings: normalized,
    updatedAt: normalized.updatedAt,
  });
  return normalized;
}

export async function updateProjectAiConfig(params: {
  uid: string;
  projectId: string;
  aiConfig: ProjectAiConfig;
}): Promise<void> {
  const now = Date.now();
  const cleanConfig: Record<string, unknown> = {};
  if (params.aiConfig.provider !== undefined) cleanConfig.provider = params.aiConfig.provider;
  if (params.aiConfig.connectionId !== undefined) {
    cleanConfig.connectionId = params.aiConfig.connectionId || null;
  }
  if (params.aiConfig.model !== undefined) cleanConfig.model = params.aiConfig.model;
  if (params.aiConfig.powerLevel !== undefined) cleanConfig.powerLevel = params.aiConfig.powerLevel;
  if (params.aiConfig.clarificationMode !== undefined) {
    cleanConfig.clarificationMode = Boolean(params.aiConfig.clarificationMode);
  }
  if (params.aiConfig.devFocus !== undefined) cleanConfig.devFocus = params.aiConfig.devFocus;
  if (params.aiConfig.targetStack !== undefined) cleanConfig.targetStack = params.aiConfig.targetStack;
  if (params.aiConfig.generationMode !== undefined) {
    cleanConfig.generationMode = params.aiConfig.generationMode;
  }
  if (params.aiConfig.autoPreview !== undefined) {
    cleanConfig.autoPreview = Boolean(params.aiConfig.autoPreview);
  }
  if (params.aiConfig.showActivityLogs !== undefined) {
    cleanConfig.showActivityLogs = Boolean(params.aiConfig.showActivityLogs);
  }
  if (params.aiConfig.temperature !== undefined) {
    cleanConfig.temperature = params.aiConfig.temperature;
  }
  if (params.aiConfig.maxTokens !== undefined) {
    cleanConfig.maxTokens = params.aiConfig.maxTokens;
  }
  await update(
    ref(db, `userProjects/${params.uid}/${params.projectId}/settings/aiConfig`),
    sanitizeForRtdb(cleanConfig)
  );
  await update(ref(db, `userProjects/${params.uid}/${params.projectId}`), {
    'settings/updatedAt': now,
    updatedAt: now,
  });
}

export async function setProjectArchiveStatus(params: {
  uid: string;
  projectId: string;
  status: 'active' | 'archived';
}): Promise<void> {
  await update(ref(db, `userProjects/${params.uid}/${params.projectId}`), {
    status: params.status,
    updatedAt: Date.now(),
  });
}

export async function duplicateProject(params: {
  uid: string;
  sourceProjectId: string;
  limits: PlanLimits;
}): Promise<ProjectSummary> {
  const existing = await listUserProjects(params.uid);
  const activeCount = existing.filter((p) => p.status === 'active').length;
  if (activeCount >= params.limits.maxActiveProjects) {
    throw new Error(
      `Cannot duplicate: active project limit (${params.limits.maxActiveProjects}) reached.`
    );
  }
  const source = await getProjectSummary(params.uid, params.sourceProjectId);
  if (!source) throw new Error('Source project not found.');

  const sourceFiles = await listProjectFiles(params.uid, params.sourceProjectId);
  const now = Date.now();
  const newRef = push(ref(db, `userProjects/${params.uid}`));
  const newId = newRef.key!;

  const copySummary: ProjectSummary = {
    ...source,
    id: newId,
    name: `${source.name} (Copy)`,
    status: 'active',
    publishedSlug: null,
    lastPublishedAt: null,
    createdAt: now,
    updatedAt: now,
  };
  await set(newRef, copySummary);

  const fileObj: Record<string, ProjectFile> = {};
  for (const f of sourceFiles) {
    fileObj[f.id] = { ...f, createdAt: now, updatedAt: now };
  }
  await set(ref(db, `projectFiles/${params.uid}/${newId}`), fileObj);

  const mem = await getProjectMemory(params.uid, params.sourceProjectId);
  if (mem) {
    await set(ref(db, `projectMemory/${params.uid}/${newId}`), {
      ...mem,
      projectId: newId,
      updatedAt: now,
    });
  }

  return copySummary;
}

export async function deleteProject(
  uid: string,
  projectId: string
): Promise<void> {
  const summary = await getProjectSummary(uid, projectId);
  if (summary?.publishedSlug) {
    await remove(ref(db, `publishedSites/${summary.publishedSlug}`)).catch(() => {});
  }
  await remove(ref(db, `userProjects/${uid}/${projectId}`));
  await remove(ref(db, `projectFiles/${uid}/${projectId}`));
  await remove(ref(db, `projectMemory/${uid}/${projectId}`));
  await remove(ref(db, `projectChats/${uid}/${projectId}`));
  await remove(ref(db, `projectVersions/${uid}/${projectId}`));
  await remove(ref(db, `projectOperationHistory/${uid}/${projectId}`));
}

export async function listProjectFiles(
  uid: string,
  projectId: string
): Promise<ProjectFile[]> {
  const snap = await get(ref(db, `projectFiles/${uid}/${projectId}`));
  if (!snap.exists()) return [];
  const data = snap.val() as Record<string, ProjectFile>;
  return Object.values(data).sort((a, b) => {
    if (a.type !== b.type) return a.type === 'folder' ? -1 : 1;
    return a.path.localeCompare(b.path);
  });
}

async function syncProjectMetrics(
  uid: string,
  projectId: string,
  files: ProjectFile[]
): Promise<void> {
  const metrics = calculateProjectMetrics(files);
  await update(ref(db, `userProjects/${uid}/${projectId}`), {
    fileCount: metrics.fileCount,
    folderCount: metrics.folderCount,
    totalEncodedBytes: metrics.totalEncodedBytes,
    updatedAt: Date.now(),
  });
}

export async function saveProjectFile(params: {
  uid: string;
  projectId: string;
  rawPath: string;
  content: string;
  encoding?: 'utf8' | 'base64';
  originalSize?: number;
  limits: PlanLimits;
  existingFiles: ProjectFile[];
}): Promise<ProjectFile[]> {
  const v = validateProjectPath(params.rawPath, params.limits.maxNestingDepth);
  if (!v.valid) throw new Error(v.error);

  const now = Date.now();
  const encoding = params.encoding || 'utf8';
  const newFile = buildFileRecord(
    v.normalized,
    params.content,
    now,
    encoding,
    params.originalSize
  );

  // Ensure parent folder records exist
  const folderAdditions: ProjectFile[] = [];
  const segments = v.normalized.split('/');
  for (let i = 1; i < segments.length; i += 1) {
    const folderPath = segments.slice(0, i).join('/');
    if (
      !params.existingFiles.some(
        (f) => f.type === 'folder' && f.path === folderPath
      )
    ) {
      folderAdditions.push(buildFolderRecord(folderPath, now));
    }
  }

  const incoming = [...folderAdditions, newFile].map((f) => ({
    path: f.path,
    type: f.type,
    originalSize: f.originalSize,
    encodedSize: f.encodedSize,
  }));

  const quota = checkUploadAndStorageQuota({
    limits: params.limits,
    existingFiles: params.existingFiles,
    incomingFiles: incoming,
  });
  if (!quota.allowed) {
    throw new Error(quota.reason || 'Quota limit exceeded.');
  }

  const updates: Record<string, ProjectFile> = {};
  for (const folder of folderAdditions) {
    updates[`projectFiles/${params.uid}/${params.projectId}/${folder.id}`] = folder;
  }
  updates[`projectFiles/${params.uid}/${params.projectId}/${newFile.id}`] = newFile;
  await update(ref(db), updates);

  const nextFiles = await listProjectFiles(params.uid, params.projectId);
  await syncProjectMetrics(params.uid, params.projectId, nextFiles);
  return nextFiles;
}

export async function createProjectFolder(params: {
  uid: string;
  projectId: string;
  rawPath: string;
  limits: PlanLimits;
  existingFiles: ProjectFile[];
}): Promise<ProjectFile[]> {
  const v = validateProjectPath(params.rawPath, params.limits.maxNestingDepth);
  if (!v.valid) throw new Error(v.error);

  const folder = buildFolderRecord(v.normalized);
  const quota = checkUploadAndStorageQuota({
    limits: params.limits,
    existingFiles: params.existingFiles,
    incomingFiles: [
      { path: folder.path, type: 'folder', originalSize: 0, encodedSize: 0 },
    ],
  });
  if (!quota.allowed) throw new Error(quota.reason);

  await set(
    ref(db, `projectFiles/${params.uid}/${params.projectId}/${folder.id}`),
    folder
  );
  const nextFiles = await listProjectFiles(params.uid, params.projectId);
  await syncProjectMetrics(params.uid, params.projectId, nextFiles);
  return nextFiles;
}

export async function deleteProjectEntry(params: {
  uid: string;
  projectId: string;
  target: ProjectFile;
  existingFiles: ProjectFile[];
}): Promise<ProjectFile[]> {
  const updates: Record<string, null> = {};
  if (params.target.type === 'folder') {
    const prefix = `${params.target.path}/`;
    for (const f of params.existingFiles) {
      if (f.path === params.target.path || f.path.startsWith(prefix)) {
        updates[`projectFiles/${params.uid}/${params.projectId}/${f.id}`] = null;
      }
    }
  } else {
    updates[`projectFiles/${params.uid}/${params.projectId}/${params.target.id}`] =
      null;
  }

  await update(ref(db), updates);
  const nextFiles = await listProjectFiles(params.uid, params.projectId);
  await syncProjectMetrics(params.uid, params.projectId, nextFiles);
  return nextFiles;
}

export async function renameOrMoveProjectEntry(params: {
  uid: string;
  projectId: string;
  target: ProjectFile;
  newRawPath: string;
  limits: PlanLimits;
  existingFiles: ProjectFile[];
}): Promise<ProjectFile[]> {
  const v = validateProjectPath(params.newRawPath, params.limits.maxNestingDepth);
  if (!v.valid) throw new Error(v.error);

  const now = Date.now();
  const updates: Record<string, ProjectFile | null> = {};

  if (params.target.type === 'file') {
    const nextRecord = buildFileRecord(
      v.normalized,
      params.target.content,
      now,
      params.target.encoding,
      params.target.originalSize
    );
    updates[`projectFiles/${params.uid}/${params.projectId}/${params.target.id}`] =
      null;
    updates[`projectFiles/${params.uid}/${params.projectId}/${nextRecord.id}`] =
      nextRecord;
  } else {
    const oldPrefix = `${params.target.path}/`;
    for (const f of params.existingFiles) {
      if (f.path === params.target.path) {
        const nextFolder = buildFolderRecord(v.normalized, now);
        updates[`projectFiles/${params.uid}/${params.projectId}/${f.id}`] = null;
        updates[`projectFiles/${params.uid}/${params.projectId}/${nextFolder.id}`] =
          nextFolder;
      } else if (f.path.startsWith(oldPrefix)) {
        const relocated = `${v.normalized}/${f.path.slice(oldPrefix.length)}`;
        const nextItem =
          f.type === 'folder'
            ? buildFolderRecord(relocated, now)
            : buildFileRecord(
                relocated,
                f.content,
                now,
                f.encoding,
                f.originalSize
              );
        updates[`projectFiles/${params.uid}/${params.projectId}/${f.id}`] = null;
        updates[`projectFiles/${params.uid}/${params.projectId}/${nextItem.id}`] =
          nextItem;
      }
    }
  }

  await update(ref(db), updates);
  const nextFiles = await listProjectFiles(params.uid, params.projectId);
  await syncProjectMetrics(params.uid, params.projectId, nextFiles);
  return nextFiles;
}

export async function copyProjectFile(params: {
  uid: string;
  projectId: string;
  source: ProjectFile;
  destinationRawPath: string;
  limits: PlanLimits;
  existingFiles: ProjectFile[];
}): Promise<ProjectFile[]> {
  if (params.source.type !== 'file') {
    throw new Error('Only files can be copied directly.');
  }
  return saveProjectFile({
    uid: params.uid,
    projectId: params.projectId,
    rawPath: params.destinationRawPath,
    content: params.source.content,
    encoding: params.source.encoding,
    originalSize: params.source.originalSize,
    limits: params.limits,
    existingFiles: params.existingFiles,
  });
}

// ---------------------------------------------------------------------------
// Structured AI File Operations & Checkpoints
// ---------------------------------------------------------------------------

export async function applyFileOperations(params: {
  uid: string;
  projectId: string;
  operations: FileOperation[];
  limits: PlanLimits;
  isPremium: boolean;
  existingFiles: ProjectFile[];
}): Promise<{
  files: ProjectFile[];
  appliedLog: string[];
  errors: string[];
}> {
  let workingMap = new Map<string, ProjectFile>();
  for (const f of params.existingFiles) {
    workingMap.set(`${f.type}:${f.path}`, f);
  }

  const hasDestructiveOp = params.operations.some((op) =>
    ['delete_file', 'delete_folder', 'rename_file', 'move_file', 'write_file'].includes(op.op)
  );

  // Create rolling automatic checkpoint (max 3 ai_checkpoint snapshots) for Premium users
  if (params.isPremium && hasDestructiveOp && params.existingFiles.length > 0) {
    try {
      const existingVersions = await listProjectVersions(uidSafeOrUid(params.uid), params.projectId).catch(
        () => [] as ProjectVersion[]
      );
      const latestAuto = existingVersions.find((v) => v.trigger === 'ai_checkpoint');
      const currentMetrics = calculateProjectMetrics(params.existingFiles);
      const isDuplicateSnapshot =
        latestAuto &&
        latestAuto.fileCount === currentMetrics.fileCount &&
        latestAuto.totalEncodedBytes === currentMetrics.totalEncodedBytes &&
        Date.now() - (latestAuto.createdAt || 0) < 15_000;

      if (!isDuplicateSnapshot) {
        const createdAuto = await createProjectVersion({
          uid: params.uid,
          projectId: params.projectId,
          name: 'Auto Checkpoint',
          description: `Pre-AI snapshot (${params.existingFiles.length} items)`,
          summary: 'Automatic pre-AI operation checkpoint',
          trigger: 'ai_checkpoint',
          files: params.existingFiles,
        });
        const pruneIds = computeAutoCheckpointPruneIds([createdAuto, ...existingVersions], 3);
        if (pruneIds.length > 0) {
          await Promise.all(
            pruneIds.map((vid) =>
              deleteProjectVersion(params.uid, params.projectId, vid).catch(() => {})
            )
          );
        }
      }
    } catch {
      // Checkpoint failure never blocks AI file operations
    }
  }

  const appliedLog: string[] = [];
  const errors: string[] = [];
  const now = Date.now();

  for (const op of params.operations) {
    if (op.op === 'complete_generation') {
      if (op.summary) appliedLog.push(`Completed: ${op.summary}`);
      continue;
    }

    if (!op.path) continue;
    const v = validateProjectPath(op.path, params.limits.maxNestingDepth);
    if (!v.valid) {
      errors.push(`Rejected "${op.path}": ${v.error}`);
      continue;
    }

    const p = v.normalized;

    if (op.op === 'create_folder') {
      workingMap.set(`folder:${p}`, buildFolderRecord(p, now));
      appliedLog.push(`Created folder ${p}`);
      continue;
    }

    if (op.op === 'create_file' || op.op === 'write_file') {
      const content = op.content ?? '';
      // Auto-create parent folders
      const segs = p.split('/');
      for (let i = 1; i < segs.length; i += 1) {
        const dirPath = segs.slice(0, i).join('/');
        if (!workingMap.has(`folder:${dirPath}`)) {
          workingMap.set(`folder:${dirPath}`, buildFolderRecord(dirPath, now));
        }
      }
      workingMap.set(`file:${p}`, buildFileRecord(p, content, now));
      appliedLog.push(`${op.op === 'create_file' ? 'Created' : 'Updated'} ${p}`);
      continue;
    }

    if (op.op === 'replace_file') {
      const existing = workingMap.get(`file:${p}`);
      if (!existing) {
        errors.push(`Cannot replace in missing file "${p}".`);
        continue;
      }
      if (!op.search) {
        errors.push(`replace_file missing search string for "${p}".`);
        continue;
      }
      if (!existing.content.includes(op.search)) {
        errors.push(`Search snippet not found in "${p}" during patch operation.`);
        continue;
      }
      const nextContent = existing.content.replace(op.search, op.replace ?? '');
      workingMap.set(`file:${p}`, buildFileRecord(p, nextContent, now));
      appliedLog.push(`Patched ${p}`);
      continue;
    }

    if (op.op === 'append_file') {
      const existing = workingMap.get(`file:${p}`);
      const nextContent = `${existing?.content || ''}${op.content || ''}`;
      workingMap.set(`file:${p}`, buildFileRecord(p, nextContent, now));
      appliedLog.push(`Appended to ${p}`);
      continue;
    }

    if (op.op === 'delete_file') {
      workingMap.delete(`file:${p}`);
      appliedLog.push(`Deleted file ${p}`);
      continue;
    }

    if (op.op === 'delete_folder') {
      const prefix = `${p}/`;
      for (const [key, item] of Array.from(workingMap.entries())) {
        if (item.path === p || item.path.startsWith(prefix)) {
          workingMap.delete(key);
        }
      }
      appliedLog.push(`Deleted folder ${p}`);
      continue;
    }

    if ((op.op === 'rename_file' || op.op === 'move_file') && op.newPath) {
      const nv = validateProjectPath(op.newPath, params.limits.maxNestingDepth);
      if (!nv.valid) {
        errors.push(`Rejected destination "${op.newPath}": ${nv.error}`);
        continue;
      }
      const existing = workingMap.get(`file:${p}`);
      if (!existing) {
        errors.push(`Source file "${p}" not found for ${op.op}.`);
        continue;
      }
      workingMap.delete(`file:${p}`);
      workingMap.set(
        `file:${nv.normalized}`,
        buildFileRecord(nv.normalized, existing.content, now)
      );
      appliedLog.push(`Moved ${p} → ${nv.normalized}`);
    }
  }

  const nextList = Array.from(workingMap.values());
  const quota = checkUploadAndStorageQuota({
    limits: params.limits,
    existingFiles: [],
    incomingFiles: nextList.map((f) => ({
      path: f.path,
      type: f.type,
      originalSize: f.originalSize,
      encodedSize: f.encodedSize,
    })),
  });

  if (!quota.allowed) {
    throw new Error(
      `AI changes aborted to protect quotas: ${quota.reason}`
    );
  }

  const filesObj: Record<string, ProjectFile> = {};
  for (const item of nextList) {
    filesObj[item.id] = item;
  }

  await set(ref(db, `projectFiles/${params.uid}/${params.projectId}`), filesObj);
  await syncProjectMetrics(params.uid, params.projectId, nextList);

  return {
    files: nextList.sort((a, b) => a.path.localeCompare(b.path)),
    appliedLog,
    errors,
  };
}

// ---------------------------------------------------------------------------
// Project Memory & Chat History
// ---------------------------------------------------------------------------

export async function getProjectMemory(
  uid: string,
  projectId: string
): Promise<ProjectMemory | null> {
  const snap = await get(ref(db, `projectMemory/${uid}/${projectId}`));
  return snap.exists() ? (snap.val() as ProjectMemory) : null;
}

export async function saveProjectMemory(
  uid: string,
  projectId: string,
  memory: ProjectMemory
): Promise<void> {
  await set(ref(db, `projectMemory/${uid}/${projectId}`), {
    ...memory,
    updatedAt: Date.now(),
  });
}

export async function getProjectChats(
  uid: string,
  projectId: string
): Promise<ChatMessage[]> {
  const snap = await get(ref(db, `projectChats/${uid}/${projectId}`));
  if (!snap.exists()) return [];
  const val = snap.val() as Record<string, ChatMessage>;
  return Object.values(val).sort((a, b) => a.createdAt - b.createdAt);
}

function sanitizeForRtdb<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeForRtdb(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = sanitizeForRtdb(v);
      }
    }
    return out as T;
  }
  return value;
}

export async function appendProjectChat(
  uid: string,
  projectId: string,
  message: Omit<ChatMessage, 'id'>
): Promise<ChatMessage> {
  const chatRef = push(ref(db, `projectChats/${uid}/${projectId}`));
  const entry: ChatMessage = sanitizeForRtdb({
    ...message,
    id: chatRef.key!,
  });
  await set(chatRef, entry);
  return entry;
}

// ---------------------------------------------------------------------------
// Project Versioning (Premium)
// ---------------------------------------------------------------------------

export async function listProjectVersions(
  uid: string,
  projectId: string
): Promise<ProjectVersion[]> {
  const snap = await get(ref(db, `projectVersions/${uid}/${projectId}`));
  if (!snap.exists()) return [];
  const val = snap.val() as Record<string, ProjectVersion>;
  return Object.values(val).sort((a, b) => b.createdAt - a.createdAt);
}

function uidSafeOrUid(uid: string): string {
  return uid;
}

export async function createProjectVersion(params: {
  uid: string;
  projectId: string;
  summary: string;
  name?: string;
  description?: string;
  trigger: ProjectVersion['trigger'];
  files: ProjectFile[];
}): Promise<ProjectVersion> {
  const vRef = push(ref(db, `projectVersions/${params.uid}/${params.projectId}`));
  const snapshot: Record<string, ProjectFile> = {};
  for (const f of params.files) {
    snapshot[f.id] = f;
  }
  const metrics = calculateProjectMetrics(params.files);
  const cleanName = params.name?.trim();
  const cleanDescription = params.description?.trim();
  const version: ProjectVersion = sanitizeForRtdb({
    id: vRef.key!,
    projectId: params.projectId,
    ...(cleanName ? { name: cleanName } : {}),
    ...(cleanDescription ? { description: cleanDescription } : {}),
    summary: params.summary.trim() || cleanName || 'Manual checkpoint',
    trigger: params.trigger,
    fileCount: metrics.fileCount,
    totalEncodedBytes: metrics.totalEncodedBytes,
    filesSnapshot: snapshot,
    createdAt: Date.now(),
  });
  await set(vRef, version);
  return version;
}

export async function restoreProjectVersion(params: {
  uid: string;
  projectId: string;
  version: ProjectVersion;
}): Promise<ProjectFile[]> {
  await set(
    ref(db, `projectFiles/${params.uid}/${params.projectId}`),
    params.version.filesSnapshot || {}
  );
  const nextFiles = Object.values(params.version.filesSnapshot || {});
  await syncProjectMetrics(params.uid, params.projectId, nextFiles);
  return nextFiles;
}

export async function deleteProjectVersion(
  uid: string,
  projectId: string,
  versionId: string
): Promise<void> {
  await remove(
    ref(db, `projectVersions/${uid}/${projectId}/${versionId}`)
  );
}

// ---------------------------------------------------------------------------
// Project Operation History (All Plans)
// ---------------------------------------------------------------------------

export async function listOperationHistory(
  uid: string,
  projectId: string
): Promise<OperationHistoryEntry[]> {
  const snap = await get(ref(db, `projectOperationHistory/${uid}/${projectId}`));
  if (!snap.exists()) return [];
  const val = snap.val() as Record<string, OperationHistoryEntry>;
  return Object.values(val).sort((a, b) => b.startedAt - a.startedAt);
}

export async function appendOperationHistory(
  uid: string,
  projectId: string,
  entry: Omit<OperationHistoryEntry, 'id'>
): Promise<OperationHistoryEntry> {
  const hRef = push(ref(db, `projectOperationHistory/${uid}/${projectId}`));
  const record: OperationHistoryEntry = {
    ...entry,
    id: hRef.key!,
  };
  await set(hRef, record);
  return record;
}

// ---------------------------------------------------------------------------
// Website Publishing & Hosting
// ---------------------------------------------------------------------------

export async function checkSlugAvailability(
  rawSlug: string,
  currentProjectId?: string
): Promise<{ available: boolean; normalized: string; reason?: string }> {
  const validation = validateSiteSlug(rawSlug);
  if (!validation.valid) {
    return {
      available: false,
      normalized: validation.slug,
      reason: validation.error,
    };
  }
  const snap = await get(ref(db, `publishedSites/${validation.slug}`));
  if (snap.exists()) {
    const existing = snap.val() as PublishedSiteRecord;
    if (existing.projectId === currentProjectId) {
      return { available: true, normalized: validation.slug };
    }
    return {
      available: false,
      normalized: validation.slug,
      reason: `Slug "/${validation.slug}" is already claimed by another site.`,
    };
  }
  return { available: true, normalized: validation.slug };
}

export async function publishProject(params: {
  uid: string;
  actorUid?: string;
  ownerName: string;
  project: ProjectSummary;
  files: ProjectFile[];
  rawSlug: string;
  siteTitle: string;
}): Promise<{ record: PublishedSiteRecord; isFirstPublish: boolean }> {
  try {
    const fileItems = params.files.filter((f) => f.type === 'file');
    const htmlFiles = fileItems.filter(
      (f) => f.path === 'index.html' || f.path.endsWith('.html') || f.path.endsWith('.htm')
    );

    const publishSourceFiles: Array<{
      id: string;
      path: string;
      mimeType: string;
      encoding: 'utf8' | 'base64';
      content: string;
      encodedSize: number;
    }> = fileItems.map((f) => ({
      id: f.id,
      path: f.path,
      mimeType: f.mimeType,
      encoding: f.encoding,
      content: f.content,
      encodedSize: f.encodedSize || 0,
    }));

    // Synthesize index.html (and boot shim if needed) for React/Vite TSX projects missing index.html
    if (htmlFiles.length === 0) {
      const virtMap = new Map<string, VirtualFileEntry>();
      for (const f of fileItems) {
        virtMap.set(f.path.replace(/^\/+/, ''), {
          path: f.path,
          mimeType: f.mimeType,
          encoding: f.encoding,
          content: f.content,
        });
      }
      const synthesized = buildSynthesizedReactHostHtml(virtMap);
      if (!synthesized) {
        throw new Error(
          'Project must contain at least one HTML file (index.html) or a React entrypoint (src/main.tsx or src/App.tsx) before publishing.'
        );
      }
      const bootShim = virtMap.get('src/__craftsite_boot__.tsx');
      if (bootShim) {
        publishSourceFiles.push({
          id: pathToRtdbId(bootShim.path),
          path: bootShim.path,
          mimeType: bootShim.mimeType,
          encoding: bootShim.encoding,
          content: bootShim.content,
          encodedSize: getUtf8ByteLength(bootShim.content),
        });
      }
      publishSourceFiles.push({
        id: pathToRtdbId(synthesized.path),
        path: synthesized.path,
        mimeType: synthesized.mimeType,
        encoding: synthesized.encoding,
        content: synthesized.content,
        encodedSize: getUtf8ByteLength(synthesized.content),
      });
    }

    const bundleCheck = bundlePageToSrcDoc(
      publishSourceFiles.map((f) => ({
        path: f.path,
        mimeType: f.mimeType,
        encoding: f.encoding,
        content: f.content,
      })),
      ''
    );
    if (bundleCheck.notFound) {
      throw new Error('Could not resolve an entry page (index.html) for publishing.');
    }

    const check = await checkSlugAvailability(params.rawSlug, params.project.id);
    if (!check.available) {
      throw new Error(check.reason || 'Slug unavailable.');
    }

    // Always read latest saved project settings from RTDB so watermark / website settings are authoritative
    const ownerUid = params.project.ownerUid || params.uid;
    const actorUid = params.actorUid || params.uid;
    const latestSummary = await getProjectSummary(ownerUid, params.project.id);
    const effectiveProject = latestSummary || params.project;
    if (effectiveProject.ownerUid !== actorUid) {
      const collabSnap = await get(
        ref(db, `projectCollaborators/${effectiveProject.ownerUid}/${effectiveProject.id}/${actorUid}`)
      ).catch(() => null);
      const collabRole = collabSnap?.exists()
        ? (collabSnap.val() as { role?: string })?.role
        : null;
      const allowEditorPublish = effectiveProject.settings?.allowEditorsPublish === true;
      if (collabRole !== 'editor' || !allowEditorPublish) {
        throw new Error(
          'Only the project owner or an authorized editor (when permitted in Project Settings) can publish this website.'
        );
      }
    }

    const projectSettings = getDefaultProjectSettings(effectiveProject);
    const resolvedTitle =
      params.siteTitle.trim() ||
      projectSettings.websiteTitle ||
      effectiveProject.name;
    const isFirstPublish = !effectiveProject.publishedSlug;

    const now = Date.now();
    const snapshotFiles: PublishedSiteRecord['files'] = {};
    let totalEncodedBytes = 0;
    let fileCount = 0;

    for (const f of publishSourceFiles) {
      fileCount += 1;

      const isHtml =
        f.encoding === 'utf8' &&
        (f.mimeType === 'text/html' || f.path.endsWith('.html') || f.path.endsWith('.htm'));

      const finalContent = isHtml
        ? applyProjectSettingsToHtml(f.content, projectSettings, {
            overrideTitle: resolvedTitle,
            includeWatermark: projectSettings.watermark.enabled,
          })
        : f.content;

      const finalSize = isHtml
        ? getUtf8ByteLength(finalContent)
        : f.encodedSize || 0;
      totalEncodedBytes += finalSize;

      snapshotFiles[f.id] = {
        path: f.path,
        mimeType: f.mimeType,
        encoding: f.encoding,
        content: finalContent,
      };
    }

    const existingRecordSnap = !isFirstPublish
      ? await get(ref(db, `publishedSites/${check.normalized}`)).catch(() => null)
      : null;
    const originalPublishedAt = existingRecordSnap?.exists()
      ? (existingRecordSnap.val() as PublishedSiteRecord).publishedAt
      : now;

    const record: PublishedSiteRecord = sanitizeForRtdb({
      slug: check.normalized,
      projectId: effectiveProject.id,
      ownerUid: effectiveProject.ownerUid,
      ownerName: params.ownerName,
      siteTitle: resolvedTitle,
      status: 'active',
      watermarkEnabled: projectSettings.watermark.enabled,
      watermarkSettings: projectSettings.watermark,
      fileCount,
      totalEncodedBytes,
      publishedAt: originalPublishedAt || now,
      updatedAt: now,
      files: snapshotFiles,
    });

    // Write the new snapshot BEFORE releasing any previous slug so failures never leave the user without a live site
    await set(ref(db, `publishedSites/${check.normalized}`), record);

    const verifiedSnap = await getPublishedSiteBySlug(check.normalized);
    if (!verifiedSnap || verifiedSnap.status !== 'active') {
      throw new Error('Published snapshot verification failed. Please retry publishing.');
    }

    if (
      effectiveProject.publishedSlug &&
      effectiveProject.publishedSlug !== check.normalized
    ) {
      await remove(
        ref(db, `publishedSites/${effectiveProject.publishedSlug}`)
      ).catch(() => {});
    }

    await update(ref(db, `userProjects/${effectiveProject.ownerUid}/${effectiveProject.id}`), {
      publishedSlug: check.normalized,
      lastPublishedAt: now,
      updatedAt: now,
    });

    await pushNotification(effectiveProject.ownerUid, {
      title: isFirstPublish ? 'Website Published' : 'Published Website Updated',
      message: `Your project "${effectiveProject.name}" is live at /${check.normalized}.`,
      type: 'publishing',
      projectId: effectiveProject.id,
      projectName: effectiveProject.name,
    }).catch(() => {});

    return { record: verifiedSnap, isFirstPublish };
  } catch (err) {
    await pushNotification(params.actorUid || params.uid, {
      title: 'Publishing Failed',
      message: `Could not publish "${params.project.name}": ${err instanceof Error ? err.message : 'Unknown error'}`,
      type: 'publishing_failed',
      projectId: params.project.id,
      projectName: params.project.name,
    }).catch(() => {});
    throw err;
  }
}

export async function getPublishedSiteBySlug(
  slug: string
): Promise<PublishedSiteRecord | null> {
  const snap = await get(ref(db, `publishedSites/${slug.toLowerCase()}`));
  return snap.exists() ? (snap.val() as PublishedSiteRecord) : null;
}

export async function listAllPublishedSites(): Promise<PublishedSiteRecord[]> {
  const snap = await get(ref(db, 'publishedSites'));
  if (!snap.exists()) return [];
  const val = snap.val() as Record<string, PublishedSiteRecord>;
  return Object.values(val).sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function togglePublishedSiteStatus(params: {
  slug: string;
  status: 'active' | 'disabled';
  reason?: string;
  actor: { uid: string; email: string };
}): Promise<void> {
  await update(ref(db, `publishedSites/${params.slug}`), {
    status: params.status,
    disabledReason: params.reason || '',
    updatedAt: Date.now(),
  });
  await recordAuditLog({
    action:
      params.status === 'disabled'
        ? `Published Site Disabled: /${params.slug}`
        : `Published Site Restored: /${params.slug}`,
    category: 'site',
    actorUid: params.actor.uid,
    actorEmail: params.actor.email,
    targetId: params.slug,
    details: params.reason || `Status changed to ${params.status}`,
  });
}

export async function releasePublishedSlug(params: {
  site: PublishedSiteRecord;
  actor: { uid: string; email: string };
}): Promise<void> {
  await remove(ref(db, `publishedSites/${params.site.slug}`));
  await update(
    ref(db, `userProjects/${params.site.ownerUid}/${params.site.projectId}`),
    { publishedSlug: null }
  ).catch(() => {});
  await recordAuditLog({
    action: `Published Slug Released: /${params.site.slug}`,
    category: 'site',
    actorUid: params.actor.uid,
    actorEmail: params.actor.email,
    targetId: params.site.slug,
    details: `Released slug owned by ${params.site.ownerUid}`,
  });
}

// ---------------------------------------------------------------------------
// Platform Settings, Prompts, Announcements, Notifications, Admin & Audit
// ---------------------------------------------------------------------------

export async function getTelegramSettings(): Promise<TelegramSettings> {
  const snap = await get(ref(db, 'platformSettings/telegram'));
  return snap.exists()
    ? (snap.val() as TelegramSettings)
    : DEFAULT_TELEGRAM_SETTINGS;
}

export async function saveTelegramSettings(
  settings: TelegramSettings,
  actor: { uid: string; email: string }
): Promise<void> {
  await set(ref(db, 'platformSettings/telegram'), {
    ...settings,
    updatedAt: Date.now(),
  });
  await recordAuditLog({
    action: 'Telegram Subscription Settings Updated',
    category: 'settings',
    actorUid: actor.uid,
    actorEmail: actor.email,
    details: `Updated Telegram DM URL to ${settings.telegramUrl}`,
  });
}

export async function getMaintenanceSettings(): Promise<MaintenanceSettings> {
  const snap = await get(ref(db, 'platformSettings/maintenance'));
  return snap.exists()
    ? (snap.val() as MaintenanceSettings)
    : {
        enabled: false,
        message: 'CraftSite is undergoing scheduled maintenance. Please check back shortly.',
        updatedAt: 0,
      };
}

export async function saveMaintenanceSettings(
  settings: MaintenanceSettings,
  actor: { uid: string; email: string }
): Promise<void> {
  await set(ref(db, 'platformSettings/maintenance'), {
    ...settings,
    updatedAt: Date.now(),
  });
  await recordAuditLog({
    action: settings.enabled ? 'Maintenance Mode Enabled' : 'Maintenance Mode Disabled',
    category: 'settings',
    actorUid: actor.uid,
    actorEmail: actor.email,
    details: settings.message,
  });
}

export async function getProviderSettings(): Promise<Record<AIProviderId, ProviderSetting>> {
  const snap = await get(ref(db, 'platformSettings/providers'));
  if (!snap.exists()) return DEFAULT_PROVIDERS;
  return {
    ...DEFAULT_PROVIDERS,
    ...(snap.val() as Record<AIProviderId, ProviderSetting>),
  };
}

export async function saveProviderSetting(
  setting: ProviderSetting,
  actor: { uid: string; email: string }
): Promise<void> {
  await set(ref(db, `platformSettings/providers/${setting.id}`), setting);
  await recordAuditLog({
    action: `AI Provider Updated: ${setting.name}`,
    category: 'settings',
    actorUid: actor.uid,
    actorEmail: actor.email,
    targetId: setting.id,
    details: `Enabled: ${setting.enabled}`,
  });
}

export async function listAnnouncements(): Promise<Announcement[]> {
  const snap = await get(ref(db, 'announcements'));
  if (!snap.exists()) return [];
  const val = snap.val() as Record<string, Announcement>;
  return Object.values(val).sort((a, b) => b.createdAt - a.createdAt);
}

export async function saveAnnouncement(
  item: Omit<Announcement, 'id' | 'createdAt' | 'updatedAt'> & { id?: string; createdAt?: number },
  actor: { uid: string; email: string }
): Promise<void> {
  const now = Date.now();
  const targetRef = item.id
    ? ref(db, `announcements/${item.id}`)
    : push(ref(db, 'announcements'));
  const id = item.id || targetRef.key!;
  await set(targetRef, {
    ...item,
    id,
    createdAt: item.createdAt || now,
    updatedAt: now,
  });
  await recordAuditLog({
    action: item.id ? 'Announcement Updated' : 'Announcement Created',
    category: 'settings',
    actorUid: actor.uid,
    actorEmail: actor.email,
    targetId: id,
    details: item.title,
  });
}

export async function deleteAnnouncement(
  id: string,
  actor: { uid: string; email: string }
): Promise<void> {
  await remove(ref(db, `announcements/${id}`));
  await recordAuditLog({
    action: 'Announcement Removed',
    category: 'settings',
    actorUid: actor.uid,
    actorEmail: actor.email,
    targetId: id,
    details: `Removed announcement ${id}`,
  });
}

export async function listPromptTemplates(): Promise<PromptTemplate[]> {
  const snap = await get(ref(db, 'promptTemplates'));
  if (!snap.exists()) return [DEFAULT_PROMPT_TEMPLATE];
  const val = snap.val() as Record<string, PromptTemplate>;
  return Object.values(val).sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function savePromptTemplate(
  template: PromptTemplate,
  actor: { uid: string; email: string }
): Promise<void> {
  const now = Date.now();
  const nextVersion = (template.currentVersion || 0) + 1;
  const versionRecord = {
    version: nextVersion,
    systemInstructions: template.systemInstructions,
    websiteGuidelines: template.websiteGuidelines,
    codingStandards: template.codingStandards,
    responsiveRules: template.responsiveRules,
    accessibilityRules: template.accessibilityRules,
    securityRules: template.securityRules,
    updatedByUid: actor.uid,
    createdAt: now,
  };
  const updated: PromptTemplate = {
    ...template,
    currentVersion: nextVersion,
    versions: {
      ...(template.versions || {}),
      [`v${nextVersion}`]: versionRecord,
    },
    updatedAt: now,
  };
  await set(ref(db, `promptTemplates/${template.id}`), updated);
  await recordAuditLog({
    action: `Prompt Template Saved: ${template.name}`,
    category: 'prompt',
    actorUid: actor.uid,
    actorEmail: actor.email,
    targetId: template.id,
    details: `Saved version v${nextVersion}, active=${template.active}`,
  });
}

// ---------------------------------------------------------------------------
// Admin Custom AI Prompts & Tier-Filtered Injection
// ---------------------------------------------------------------------------

export async function getCustomPromptsConfig(): Promise<CustomPromptsConfig> {
  const snap = await get(ref(db, 'platformSettings/customPromptsConfig'));
  if (!snap.exists()) {
    return { placement: 'before_context', updatedAt: 0 };
  }
  return snap.val() as CustomPromptsConfig;
}

export async function saveCustomPromptsConfig(
  config: CustomPromptsConfig,
  actor: { uid: string; email: string }
): Promise<void> {
  const updated: CustomPromptsConfig = {
    ...config,
    updatedAt: Date.now(),
  };
  await set(ref(db, 'platformSettings/customPromptsConfig'), updated);
  await recordAuditLog({
    action: 'Custom Prompt Placement Updated',
    category: 'prompt',
    actorUid: actor.uid,
    actorEmail: actor.email,
    details: `Set custom prompts placement to "${config.placement}"`,
  });
}

export async function listCustomPromptsForAdmin(): Promise<CustomPromptItem[]> {
  const snap = await get(ref(db, 'platformSettings/customPrompts'));
  if (!snap.exists()) return [];
  const val = snap.val() as Record<string, CustomPromptItem>;
  return Object.values(val).sort(
    (a, b) => (a.order ?? 0) - (b.order ?? 0) || a.createdAt - b.createdAt
  );
}

/**
 * Fetches ONLY prompts authorized for the user's verified subscription state so
 * Free users never download `premium_only` prompt content from RTDB.
 */
export async function listEffectiveCustomPromptsForUser(
  uid: string
): Promise<{ prompts: CustomPromptItem[]; config: CustomPromptsConfig }> {
  const [sub, config, indexSnap] = await Promise.all([
    getUserSubscription(uid),
    getCustomPromptsConfig().catch(
      () => ({ placement: 'before_context', updatedAt: 0 }) as CustomPromptsConfig
    ),
    get(ref(db, 'platformSettings/customPromptsIndex')).catch(() => null),
  ]);

  const isPremiumActive = isSubscriptionPremiumActive(sub);
  if (!indexSnap || !indexSnap.exists()) {
    return { prompts: [], config };
  }

  const indexMap = indexSnap.val() as Record<
    string,
    { id: string; enabled: boolean; order: number; accessType: PromptAccessType }
  >;

  const permittedIds = Object.values(indexMap)
    .filter((item) => {
      if (!item || !item.enabled) return false;
      if (item.accessType === 'premium_only') return isPremiumActive;
      if (item.accessType === 'free_only') return !isPremiumActive;
      return true;
    })
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .map((item) => item.id);

  if (permittedIds.length === 0) {
    return { prompts: [], config };
  }

  const loaded = await Promise.all(
    permittedIds.map(async (id) => {
      const snap = await get(ref(db, `platformSettings/customPrompts/${id}`)).catch(
        () => null
      );
      return snap && snap.exists() ? (snap.val() as CustomPromptItem) : null;
    })
  );

  return {
    prompts: loaded
      .filter((item): item is CustomPromptItem => Boolean(item && item.enabled))
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
    config,
  };
}

export async function saveCustomPromptItem(
  item: Omit<CustomPromptItem, 'id' | 'createdAt' | 'updatedAt'> & {
    id?: string;
    createdAt?: number;
  },
  actor: { uid: string; email: string },
  auditAction?: string
): Promise<CustomPromptItem> {
  const now = Date.now();
  const isNew = !item.id;
  const targetRef = item.id
    ? ref(db, `platformSettings/customPrompts/${item.id}`)
    : push(ref(db, 'platformSettings/customPrompts'));
  const id = item.id || targetRef.key!;
  const record: CustomPromptItem = {
    id,
    name: item.name.trim(),
    description: item.description.trim(),
    content: item.content,
    enabled: item.enabled,
    order: item.order,
    accessType: item.accessType || 'both',
    createdAt: item.createdAt || now,
    updatedAt: now,
  };

  await set(targetRef, record);
  await set(ref(db, `platformSettings/customPromptsIndex/${id}`), {
    id,
    enabled: record.enabled,
    order: record.order,
    accessType: record.accessType,
  });

  await recordAuditLog({
    action: auditAction || (isNew ? `Custom Prompt Created: ${record.name}` : `Custom Prompt Edited: ${record.name}`),
    category: 'prompt',
    actorUid: actor.uid,
    actorEmail: actor.email,
    targetId: id,
    details: `enabled=${record.enabled}, access=${record.accessType}, order=${record.order}`,
  });

  return record;
}

export async function deleteCustomPromptItem(
  id: string,
  name: string,
  actor: { uid: string; email: string }
): Promise<void> {
  await remove(ref(db, `platformSettings/customPrompts/${id}`));
  await remove(ref(db, `platformSettings/customPromptsIndex/${id}`));
  await recordAuditLog({
    action: `Custom Prompt Deleted: ${name}`,
    category: 'prompt',
    actorUid: actor.uid,
    actorEmail: actor.email,
    targetId: id,
    details: `Deleted custom prompt "${name}"`,
  });
}

export async function reorderCustomPrompts(
  orderedItems: CustomPromptItem[],
  actor: { uid: string; email: string }
): Promise<void> {
  const now = Date.now();
  const updates: Record<string, unknown> = {};
  orderedItems.forEach((item, index) => {
    updates[`platformSettings/customPrompts/${item.id}/order`] = index;
    updates[`platformSettings/customPrompts/${item.id}/updatedAt`] = now;
    updates[`platformSettings/customPromptsIndex/${item.id}/order`] = index;
  });
  await update(ref(db), updates);
  await recordAuditLog({
    action: 'Custom Prompts Reordered',
    category: 'prompt',
    actorUid: actor.uid,
    actorEmail: actor.email,
    details: `Updated order for ${orderedItems.length} custom prompts`,
  });
}

export async function listAllUsers(): Promise<UserProfile[]> {
  const snap = await get(ref(db, 'users'));
  if (!snap.exists()) return [];
  const val = snap.val() as Record<string, UserProfile>;
  return Object.values(val).sort((a, b) => b.createdAt - a.createdAt);
}

export async function listAllSubscriptions(): Promise<Record<string, UserSubscription>> {
  const snap = await get(ref(db, 'subscriptions'));
  return snap.exists() ? (snap.val() as Record<string, UserSubscription>) : {};
}

export async function listAllUserProjectsForAdmin(): Promise<
  Record<string, Record<string, ProjectSummary>>
> {
  const snap = await get(ref(db, 'userProjects'));
  return snap.exists()
    ? (snap.val() as Record<string, Record<string, ProjectSummary>>)
    : {};
}

export async function setUserSuspension(params: {
  targetUid: string;
  suspended: boolean;
  reason?: string;
  actor: { uid: string; email: string };
}): Promise<void> {
  await update(ref(db, `users/${params.targetUid}`), {
    suspended: params.suspended,
    suspendedReason: params.reason || '',
    updatedAt: Date.now(),
  });
  await recordAuditLog({
    action: params.suspended ? 'User Suspended' : 'User Restored',
    category: 'user',
    actorUid: params.actor.uid,
    actorEmail: params.actor.email,
    targetId: params.targetUid,
    details: params.reason || (params.suspended ? 'Account suspended' : 'Account restored'),
  });
}

export async function getAdminRecord(uid: string): Promise<AdminRecord | null> {
  const snap = await get(ref(db, `administrators/${uid}`));
  return snap.exists() ? (snap.val() as AdminRecord) : null;
}

export async function listAdministrators(): Promise<AdminRecord[]> {
  const snap = await get(ref(db, 'administrators'));
  if (!snap.exists()) return [];
  const val = snap.val() as Record<string, AdminRecord>;
  return Object.values(val).sort((a, b) => a.createdAt - b.createdAt);
}

export async function grantOrUpdateAdmin(params: {
  targetUser: UserProfile;
  role: 'super_admin' | 'admin';
  active: boolean;
  permissions: AdminPermissions;
  actor: { uid: string; email: string };
}): Promise<void> {
  const now = Date.now();
  const existing = await getAdminRecord(params.targetUser.uid);
  const record: AdminRecord = {
    uid: params.targetUser.uid,
    email: params.targetUser.email,
    name: params.targetUser.name,
    role: params.role,
    active: params.active,
    permissions: params.permissions,
    grantedByUid: params.actor.uid,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };
  await set(ref(db, `administrators/${params.targetUser.uid}`), record);
  await recordAuditLog({
    action: existing ? 'Administrator Permissions Updated' : 'Administrator Access Granted',
    category: 'admin',
    actorUid: params.actor.uid,
    actorEmail: params.actor.email,
    targetId: params.targetUser.uid,
    details: `${params.targetUser.email} (${params.role}, active=${params.active})`,
  });
}

export async function revokeAdmin(params: {
  targetUid: string;
  targetEmail: string;
  actor: { uid: string; email: string };
}): Promise<void> {
  await remove(ref(db, `administrators/${params.targetUid}`));
  await recordAuditLog({
    action: 'Administrator Access Revoked',
    category: 'admin',
    actorUid: params.actor.uid,
    actorEmail: params.actor.email,
    targetId: params.targetUid,
    details: `Revoked administrator access for ${params.targetEmail}`,
  });
}

export async function listAuditLogs(limit = 100): Promise<AuditLogEntry[]> {
  const q = query(ref(db, 'auditLogs'), orderByChild('createdAt'));
  let snap = await get(q).catch(() => null);
  if (!snap) {
    snap = await get(ref(db, 'auditLogs'));
  }
  if (!snap.exists()) return [];
  const val = snap.val() as Record<string, AuditLogEntry>;
  return Object.values(val)
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    .slice(0, limit);
}

export async function recordAuditLog(
  entry: Omit<AuditLogEntry, 'id' | 'createdAt'>
): Promise<void> {
  const logRef = push(ref(db, 'auditLogs'));
  await set(logRef, {
    ...entry,
    id: logRef.key,
    createdAt: Date.now(),
  }).catch(() => {});
}

export async function listNotifications(uid: string): Promise<NotificationItem[]> {
  const snap = await get(ref(db, `notifications/${uid}`));
  if (!snap.exists()) return [];
  const val = snap.val() as Record<string, NotificationItem>;
  return Object.values(val).sort((a, b) => b.createdAt - a.createdAt);
}

export async function pushNotification(
  uid: string,
  item: Omit<NotificationItem, 'id' | 'read' | 'createdAt'>
): Promise<void> {
  const nRef = push(ref(db, `notifications/${uid}`));
  await set(nRef, {
    ...item,
    id: nRef.key,
    read: false,
    createdAt: Date.now(),
  }).catch(() => {});
}

export async function markNotificationRead(
  uid: string,
  notifId: string
): Promise<void> {
  await update(ref(db, `notifications/${uid}/${notifId}`), { read: true });
}

export async function markAllNotificationsRead(
  uid: string,
  notifIds: string[]
): Promise<void> {
  if (notifIds.length === 0) return;
  const updates: Record<string, boolean> = {};
  for (const id of notifIds) {
    updates[`notifications/${uid}/${id}/read`] = true;
  }
  await update(ref(db), updates);
}

export async function clearNotification(
  uid: string,
  notifId: string
): Promise<void> {
  await remove(ref(db, `notifications/${uid}/${notifId}`));
}

export async function clearAllNotifications(uid: string): Promise<void> {
  await remove(ref(db, `notifications/${uid}`));
}

// ---------------------------------------------------------------------------
// Published Site Analytics
// ---------------------------------------------------------------------------

export async function recordPublishedSiteVisit(params: {
  projectId: string;
  slug: string;
  pagePath: string;
  referrerHost: string;
  deviceType: 'desktop' | 'mobile' | 'tablet';
}): Promise<void> {
  if (!params.projectId || !params.slug) return;
  const evRef = push(ref(db, `siteAnalytics/${params.projectId}/events`));
  const event: SiteAnalyticsEvent = {
    id: evRef.key!,
    projectId: params.projectId,
    slug: params.slug,
    pagePath: (params.pagePath || 'index.html').slice(0, 180),
    referrerHost: (params.referrerHost || 'Direct').slice(0, 120),
    deviceType: params.deviceType,
    timestamp: Date.now(),
  };
  await set(evRef, event).catch(() => {});
}

export async function getProjectSiteAnalytics(
  projectId: string
): Promise<SiteAnalyticsSummary> {
  const snap = await get(ref(db, `siteAnalytics/${projectId}/events`));
  if (!snap.exists()) {
    return summarizeSiteAnalytics([]);
  }
  const val = snap.val() as Record<string, SiteAnalyticsEvent>;
  return summarizeSiteAnalytics(Object.values(val));
}

// ---------------------------------------------------------------------------
// Universal AI Provider Catalogue (Admin-Managed) & User Connections (No Keys)
// ---------------------------------------------------------------------------

export async function listProviderCatalogue(): Promise<ProviderTemplateRecord[]> {
  const [catSnap, legacySnap, delSnap] = await Promise.all([
    get(ref(db, 'platformSettings/providerCatalogue')).catch(() => null),
    get(ref(db, 'platformSettings/providers')).catch(() => null),
    get(ref(db, 'platformSettings/providerCatalogueDeleted')).catch(() => null),
  ]);

  const legacyMap = legacySnap?.exists()
    ? (legacySnap.val() as Record<string, ProviderSetting>)
    : {};
  const deletedMap = delSnap?.exists()
    ? (delSnap.val() as Record<string, boolean>)
    : {};
  const storedMap = catSnap?.exists()
    ? (catSnap.val() as Record<string, ProviderTemplateRecord>)
    : {};

  const merged = new Map<string, ProviderTemplateRecord>();

  for (const base of DEFAULT_PROVIDER_CATALOGUE) {
    const legacy = legacyMap[base.id];
    merged.set(base.id, {
      ...base,
      readOnly: true,
      builtIn: true,
      ...(legacy
        ? {
            enabled: legacy.enabled,
            globalInstructions: legacy.globalInstructions || base.globalInstructions,
            corsNote: legacy.corsNote || base.corsNote,
          }
        : {}),
    });
  }

  for (const [id, entry] of Object.entries(storedMap)) {
    if (!entry) continue;
    const builtinBase = DEFAULT_PROVIDER_CATALOGUE.find((b) => b.id === id);
    if (builtinBase) {
      // Preconfigured built-in providers keep immutable architectural definitions;
      // only operational availability, tier access, display order, and global instructions can vary.
      merged.set(id, {
        ...builtinBase,
        readOnly: true,
        builtIn: true,
        enabled: entry.enabled ?? builtinBase.enabled,
        accessLevel: entry.accessLevel || builtinBase.accessLevel || 'both',
        displayOrder: entry.displayOrder ?? builtinBase.displayOrder,
        globalInstructions: entry.globalInstructions ?? builtinBase.globalInstructions,
        updatedAt: entry.updatedAt || 0,
      });
      continue;
    }
    if (deletedMap[id]) continue;
    merged.set(id, {
      ...entry,
      id,
      readOnly: Boolean(entry.readOnly || entry.builtIn),
      accessLevel: entry.accessLevel || 'both',
      supportedCapabilities: {
        streaming: entry.supportedCapabilities?.streaming ?? true,
        modelDiscovery: entry.supportedCapabilities?.modelDiscovery ?? true,
        vision: entry.supportedCapabilities?.vision,
        toolCalling: entry.supportedCapabilities?.toolCalling,
        reasoning: entry.supportedCapabilities?.reasoning,
        jsonOutput: entry.supportedCapabilities?.jsonOutput,
      },
    });
  }

  return Array.from(merged.values()).sort(
    (a, b) => (a.displayOrder ?? 999) - (b.displayOrder ?? 999) || a.name.localeCompare(b.name)
  );
}

export async function saveProviderCatalogueEntry(
  entry: Omit<ProviderTemplateRecord, 'createdAt' | 'updatedAt'> & {
    createdAt?: number;
  },
  actor: { uid: string; email: string },
  auditAction?: string
): Promise<ProviderTemplateRecord> {
  const cleanId = entry.id
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!cleanId) {
    throw new Error('Provider ID must contain alphanumeric characters.');
  }

  const builtinBase = DEFAULT_PROVIDER_CATALOGUE.find((b) => b.id === cleanId);
  const now = Date.now();

  let record: ProviderTemplateRecord;
  if (builtinBase || isReadOnlyProviderTemplate(entry)) {
    const base = builtinBase || entry;
    record = sanitizeForRtdb({
      ...base,
      id: cleanId,
      builtIn: true,
      readOnly: true,
      enabled: Boolean(entry.enabled),
      accessLevel: entry.accessLevel || base.accessLevel || 'both',
      displayOrder: Number.isFinite(entry.displayOrder) ? entry.displayOrder : base.displayOrder,
      globalInstructions: entry.globalInstructions ?? base.globalInstructions ?? '',
      createdAt: base.createdAt || 0,
      updatedAt: now,
    });
  } else {
    const urlCheck = validateProviderBaseUrl(entry.baseUrl, {
      allowEmpty: entry.compatibilityType === 'gemini_compatible',
    });
    if (!urlCheck.valid) {
      throw new Error(urlCheck.error || 'Invalid provider Base URL.');
    }

    record = sanitizeForRtdb({
      ...entry,
      id: cleanId,
      builtIn: false,
      readOnly: false,
      name: entry.name.trim(),
      baseUrl: urlCheck.normalizedUrl,
      modelsEndpoint: entry.modelsEndpoint.trim() || '/models',
      chatEndpoint: entry.chatEndpoint.trim() || '/chat/completions',
      authHeaderName: entry.authHeaderName.trim() || 'Authorization',
      authPrefix: entry.authPrefix ?? 'Bearer ',
      accessLevel: entry.accessLevel || 'both',
      enabled: Boolean(entry.enabled),
      displayOrder: Number.isFinite(entry.displayOrder) ? entry.displayOrder : 99,
      createdAt: entry.createdAt || now,
      updatedAt: now,
    });
  }

  await set(ref(db, `platformSettings/providerCatalogue/${cleanId}`), record);
  await remove(ref(db, `platformSettings/providerCatalogueDeleted/${cleanId}`)).catch(
    () => {}
  );

  // Sync built-in legacy path for backwards compatibility
  if (
    cleanId === 'gemini' ||
    cleanId === 'openai' ||
    cleanId === 'openrouter' ||
    cleanId === 'anthropic'
  ) {
    await set(ref(db, `platformSettings/providers/${cleanId}`), {
      id: cleanId,
      name: record.name,
      enabled: record.enabled,
      globalInstructions: record.globalInstructions || '',
      corsNote: record.corsNote || '',
    }).catch(() => {});
  }

  await recordAuditLog({
    action: auditAction || `AI Provider Catalogue Updated: ${record.name}`,
    category: 'settings',
    actorUid: actor.uid,
    actorEmail: actor.email,
    targetId: cleanId,
    details: `enabled=${record.enabled}, access=${record.accessLevel}, baseUrl=${record.baseUrl || '(template)'}`,
  });

  return record;
}

export async function deleteProviderCatalogueEntry(
  id: string,
  name: string,
  actor: { uid: string; email: string }
): Promise<void> {
  const builtinBase = DEFAULT_PROVIDER_CATALOGUE.find((b) => b.id === id);
  if (builtinBase) {
    throw new Error(`Preconfigured provider "${builtinBase.name}" is read-only and cannot be deleted.`);
  }
  const existingSnap = await get(ref(db, `platformSettings/providerCatalogue/${id}`)).catch(() => null);
  if (existingSnap?.exists()) {
    const existing = existingSnap.val() as ProviderTemplateRecord;
    if (isReadOnlyProviderTemplate(existing)) {
      throw new Error(`Provider "${name}" is marked read-only and cannot be deleted.`);
    }
  }
  await remove(ref(db, `platformSettings/providerCatalogue/${id}`));
  await set(ref(db, `platformSettings/providerCatalogueDeleted/${id}`), true);
  await recordAuditLog({
    action: `AI Provider Deleted: ${name}`,
    category: 'settings',
    actorUid: actor.uid,
    actorEmail: actor.email,
    targetId: id,
    details: `Removed provider "${name}" from catalogue`,
  });
}

export async function reorderProviderCatalogue(
  orderedItems: ProviderTemplateRecord[],
  actor: { uid: string; email: string }
): Promise<void> {
  const now = Date.now();
  const updates: Record<string, unknown> = {};
  orderedItems.forEach((item, index) => {
    const nextItem: ProviderTemplateRecord = sanitizeForRtdb({
      ...item,
      displayOrder: index + 1,
      updatedAt: now,
    });
    updates[`platformSettings/providerCatalogue/${item.id}`] = nextItem;
  });
  await update(ref(db), updates);
  await recordAuditLog({
    action: 'AI Provider Catalogue Reordered',
    category: 'settings',
    actorUid: actor.uid,
    actorEmail: actor.email,
    details: `Updated display order for ${orderedItems.length} providers`,
  });
}

export async function listUserAiConnections(
  uid: string
): Promise<AIConnectionProfile[]> {
  const snap = await get(ref(db, `users/${uid}/aiConnections`));
  if (!snap.exists()) return [];
  const val = snap.val() as Record<string, AIConnectionProfile>;
  return Object.values(val).sort((a, b) => {
    if (Boolean(a.isDefault) !== Boolean(b.isDefault)) {
      return a.isDefault ? -1 : 1;
    }
    return (b.updatedAt || 0) - (a.updatedAt || 0);
  });
}

/**
 * Persists a user AI connection configuration profile in RTDB.
 * SECURITY GUARANTEE: Never persists raw API keys, tokens, or auth headers to RTDB.
 */
export async function saveUserAiConnection(
  uid: string,
  connection: Omit<AIConnectionProfile, 'id' | 'uid' | 'createdAt' | 'updatedAt'> & {
    id?: string;
    createdAt?: number;
  },
  isPremiumActive: boolean,
  customProvidersAllowed?: boolean
): Promise<AIConnectionProfile> {
  const customPermitted =
    typeof customProvidersAllowed === 'boolean'
      ? customProvidersAllowed
      : isPremiumActive;
  if (connection.category === 'custom' && !customPermitted) {
    throw new Error(
      'Custom AI providers are disabled on your active plan.'
    );
  }

  const urlCheck = validateProviderBaseUrl(connection.baseUrl, {
    allowEmpty: false,
  });
  if (!urlCheck.valid) {
    throw new Error(urlCheck.error || 'Invalid Base API URL.');
  }

  const now = Date.now();
  const targetRef = connection.id
    ? ref(db, `users/${uid}/aiConnections/${connection.id}`)
    : push(ref(db, `users/${uid}/aiConnections`));
  const id = connection.id || targetRef.key!;

  // Explicitly construct safe metadata object without any key/secret fields
  const rawRecord: Record<string, unknown> = {
    id,
    uid,
    name: connection.name.trim(),
    templateId: connection.templateId,
    providerName: connection.providerName.trim(),
    category: connection.category,
    baseUrl: urlCheck.normalizedUrl,
    compatibilityType: connection.compatibilityType,
    modelsEndpoint: connection.modelsEndpoint.trim() || '/models',
    chatEndpoint: connection.chatEndpoint.trim() || '/chat/completions',
    apiVersion: connection.apiVersion?.trim() || undefined,
    authHeaderName: connection.authHeaderName.trim() || 'Authorization',
    authPrefix: connection.authPrefix ?? 'Bearer ',
    customHeaders: sanitizeCustomHeaders(connection.customHeaders),
    description: connection.description?.trim() || undefined,
    selectedModel: connection.selectedModel.trim(),
    manualModelId: connection.manualModelId?.trim() || undefined,
    status: connection.status || 'unverified',
    lastError: connection.lastError || undefined,
    supportedCapabilities: connection.supportedCapabilities,
    isDefault: Boolean(connection.isDefault),
    createdAt: connection.createdAt || now,
    updatedAt: now,
    lastUsedAt: connection.lastUsedAt,
  };
  delete rawRecord.apiKey;
  delete rawRecord.secret;

  const cleanRecord = sanitizeForRtdb(rawRecord as unknown as AIConnectionProfile);
  await set(targetRef, cleanRecord);

  if (cleanRecord.isDefault) {
    await setDefaultUserAiConnection(uid, id);
  }

  return cleanRecord;
}

export async function deleteUserAiConnection(
  uid: string,
  connectionId: string
): Promise<void> {
  await remove(ref(db, `users/${uid}/aiConnections/${connectionId}`));
}

export async function setDefaultUserAiConnection(
  uid: string,
  connectionId: string
): Promise<void> {
  const list = await listUserAiConnections(uid);
  const updates: Record<string, unknown> = {};
  for (const conn of list) {
    updates[`users/${uid}/aiConnections/${conn.id}/isDefault`] =
      conn.id === connectionId;
  }
  if (Object.keys(updates).length > 0) {
    await update(ref(db), updates);
  }
}

export async function touchAiConnectionState(
  uid: string,
  connectionId: string,
  patch: Partial<
    Pick<AIConnectionProfile, 'lastUsedAt' | 'selectedModel' | 'status' | 'lastError' | 'supportedCapabilities'>
  >
): Promise<void> {
  const clean = sanitizeForRtdb({
    ...patch,
    updatedAt: Date.now(),
  });
  await update(ref(db, `users/${uid}/aiConnections/${connectionId}`), clean).catch(
    () => {}
  );
}

