import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import {
  DEFAULT_FREE_PLAN,
  DEFAULT_PREMIUM_PLAN,
  DEFAULT_PROMPT_TEMPLATE,
} from '../../src/constants/plans.ts';
import {
  getUtf8ByteLength,
  inferMimeType,
  normalizeSlug,
  pathToRtdbId,
  validateProjectPath,
  validateSiteSlug,
} from '../../src/utils/pathValidation.ts';
import {
  buildSynthesizedReactHostHtml,
  bundlePageToSrcDoc,
  type VirtualFileEntry,
} from '../../src/utils/previewBundler.ts';
import {
  buildStorageQuotaSummary,
  calculateProjectMetrics,
  checkUploadAndStorageQuota,
} from '../../src/utils/quotaEngine.ts';
import {
  applyProjectSettingsToHtml,
  getDefaultProjectSettings,
} from '../../src/utils/watermark.ts';
import type {
  FileOperation,
  OperationHistoryEntry,
  PlanLimits,
  ProjectFile,
  ProjectMemory,
  ProjectSummary,
  ProjectVersion,
  PublishedSiteRecord,
  SubscriptionPlan,
  UserProfile,
  UserSubscription,
} from '../../src/types/craftsite.ts';
import type {
  CompanionAuditEntry,
  CompanionGrantRecord,
  CompanionScope,
} from './types.ts';

export class CompanionApiError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface RtdbTransport {
  get<T = unknown>(dbPath: string, authToken?: string): Promise<T | null>;
  set<T = unknown>(dbPath: string, value: T, authToken?: string): Promise<void>;
  update(dbPath: string, patch: Record<string, unknown>, authToken?: string): Promise<void>;
  remove(dbPath: string, authToken?: string): Promise<void>;
}

const PUSH_CHARS = '-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz';

export function generateRtdbPushId(): string {
  const now = Date.now();
  let tsPart = '';
  let t = now;
  for (let i = 0; i < 8; i += 1) {
    tsPart = PUSH_CHARS[t % 64] + tsPart;
    t = Math.floor(t / 64);
  }
  const bytes = crypto.randomBytes(12);
  let randPart = '';
  for (let i = 0; i < 12; i += 1) {
    randPart += PUSH_CHARS[bytes[i] % 64];
  }
  return `${tsPart}${randPart}`;
}

export function sanitizeForRtdb<T>(value: T): T {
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

export function createFirebaseRtdbTransport(databaseUrl: string): RtdbTransport {
  const base = databaseUrl.replace(/\/+$/, '');

  async function request<T>(
    method: 'GET' | 'PUT' | 'PATCH' | 'DELETE',
    dbPath: string,
    body?: unknown,
    authToken?: string
  ): Promise<T | null> {
    const cleanPath = dbPath.replace(/^\/+/, '');
    const qs = authToken ? `?auth=${encodeURIComponent(authToken)}` : '';
    const url = `${base}/${cleanPath}.json${qs}`;
    const res = await fetch(url, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(sanitizeForRtdb(body)) : undefined,
    });
    const text = await res.text();
    let parsed: unknown = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = text;
    }
    if (!res.ok) {
      const msg =
        (parsed && typeof parsed === 'object' && 'error' in parsed
          ? String((parsed as { error?: unknown }).error)
          : '') || `RTDB ${method} ${cleanPath} failed with HTTP ${res.status}`;
      if (res.status === 401 || res.status === 403) {
        throw new CompanionApiError(403, 'database_permission_denied', msg);
      }
      throw new CompanionApiError(502, 'database_error', msg);
    }
    return parsed as T | null;
  }

  return {
    get: <T = unknown>(dbPath: string, authToken?: string) =>
      request<T>('GET', dbPath, undefined, authToken),
    set: <T = unknown>(dbPath: string, value: T, authToken?: string) =>
      request<void>('PUT', dbPath, value, authToken).then(() => undefined),
    update: (dbPath: string, patch: Record<string, unknown>, authToken?: string) =>
      request<void>('PATCH', dbPath, patch, authToken).then(() => undefined),
    remove: (dbPath: string, authToken?: string) =>
      request<void>('DELETE', dbPath, undefined, authToken).then(() => undefined),
  };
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

function buildStarterEntries(
  name: string,
  description: string,
  template: 'blank' | 'landing' | 'portfolio',
  now: number
): ProjectFile[] {
  const safeTitle = name.trim();
  const safeDesc =
    description.trim() ||
    'Generated and hosted with CraftSite. Use CraftSite Companion or Studio to customize this project.';

  if (template === 'blank') {
    return [
      buildFileRecord(
        'index.html',
        `<!doctype html>\n<html lang="en">\n<head>\n  <meta charset="UTF-8" />\n  <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n  <title>${safeTitle}</title>\n</head>\n<body>\n  <main><h1>${safeTitle}</h1><p>${safeDesc}</p></main>\n</body>\n</html>`,
        now
      ),
    ];
  }

  const starterHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle}</title>
  <link rel="stylesheet" href="assets/css/style.css" />
</head>
<body>
  <header class="site-header">
    <div class="container nav-row">
      <a href="index.html" class="brand">${safeTitle}</a>
      <nav class="nav-links">
        <a href="index.html">Home</a>
        <a href="about.html">About</a>
      </nav>
    </div>
  </header>
  <main class="container hero">
    <h1>${safeTitle}</h1>
    <p>${safeDesc}</p>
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
  <title>About — ${safeTitle}</title>
  <link rel="stylesheet" href="assets/css/style.css" />
</head>
<body>
  <header class="site-header">
    <div class="container nav-row">
      <a href="index.html" class="brand">${safeTitle}</a>
      <nav class="nav-links">
        <a href="index.html">Home</a>
        <a href="about.html">About</a>
      </nav>
    </div>
  </header>
  <main class="container hero">
    <h1>About ${safeTitle}</h1>
    <p>This multi-page starter is ready for live editing, preview, and publishing.</p>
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

  return [
    buildFolderRecord('assets', now),
    buildFolderRecord('assets/css', now),
    buildFolderRecord('assets/js', now),
    buildFileRecord('index.html', starterHtml, now),
    buildFileRecord('about.html', starterAbout, now),
    buildFileRecord('assets/css/style.css', starterCss, now),
    buildFileRecord('assets/js/main.js', starterJs, now),
  ];
}

export type AiWebsiteGenerator = (params: {
  prompt: string;
  project: ProjectSummary;
  existingFiles: ProjectFile[];
  memory: ProjectMemory | null;
}) => Promise<{ summary: string; operations: FileOperation[] }>;

export function createGeminiWebsiteGenerator(): AiWebsiteGenerator {
  return async ({ prompt, project, existingFiles, memory }) => {
    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) {
      throw new CompanionApiError(
        503,
        'ai_service_unavailable',
        'Server GEMINI_API_KEY is not configured. Provide explicit file operations or configure GEMINI_API_KEY.'
      );
    }

    const ai = new GoogleGenAI({ apiKey });
    const fileContext = existingFiles
      .filter((f) => f.type === 'file' && f.encoding === 'utf8')
      .slice(0, 18)
      .map((f) => `--- FILE: ${f.path} ---\n${f.content.slice(0, 6000)}`)
      .join('\n\n');

    const systemInstruction = [
      DEFAULT_PROMPT_TEMPLATE.systemInstructions,
      DEFAULT_PROMPT_TEMPLATE.websiteGuidelines,
      DEFAULT_PROMPT_TEMPLATE.codingStandards,
      DEFAULT_PROMPT_TEMPLATE.responsiveRules,
      DEFAULT_PROMPT_TEMPLATE.accessibilityRules,
      DEFAULT_PROMPT_TEMPLATE.securityRules,
      'Return ONLY a valid JSON object (no markdown fences) with shape:',
      '{ "summary": "concise summary", "operations": [ { "op": "create_file" | "write_file" | "replace_file" | "append_file" | "delete_file" | "create_folder" | "delete_folder" | "rename_file" | "move_file", "path": "relative/path", "content": "...", "search": "...", "replace": "...", "newPath": "..." } ] }',
      'Preserve unrelated files unless asked to delete them. Always produce complete, production-ready HTML/CSS/JS.',
    ].join('\n\n');

    const userMessage = [
      `Project: "${project.name}" (${project.id})`,
      project.description ? `Description: ${project.description}` : '',
      memory?.projectSummary ? `Project Memory: ${memory.projectSummary}` : '',
      fileContext ? `Current Workspace Files:\n${fileContext}` : 'Current workspace is empty.',
      `Requested Changes / Website Goal:\n${prompt}`,
    ]
      .filter(Boolean)
      .join('\n\n');

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: userMessage,
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
      },
    });

    const rawText = (response.text || '').trim();
    const cleaned = rawText
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    let parsed: { summary?: string; operations?: FileOperation[] };
    try {
      parsed = JSON.parse(cleaned) as { summary?: string; operations?: FileOperation[] };
    } catch {
      throw new CompanionApiError(
        502,
        'ai_invalid_output',
        'AI website generator returned malformed JSON operations.'
      );
    }
    if (!Array.isArray(parsed.operations) || parsed.operations.length === 0) {
      throw new CompanionApiError(
        502,
        'ai_empty_operations',
        'AI website generator did not emit any file operations.'
      );
    }
    return {
      summary: (parsed.summary || 'AI generated website updates').trim(),
      operations: parsed.operations,
    };
  };
}

export class CompanionRtdbBridge {
  private rtdb: RtdbTransport;
  private aiGenerator: AiWebsiteGenerator;

  constructor(rtdb: RtdbTransport, aiGenerator?: AiWebsiteGenerator) {
    this.rtdb = rtdb;
    this.aiGenerator = aiGenerator || createGeminiWebsiteGenerator();
  }

  private async resolveActivePlan(
    uid: string,
    idToken: string
  ): Promise<{ plan: SubscriptionPlan; subscription: UserSubscription; isPremium: boolean }> {
    const [subRaw, freePlanRaw, premiumPlanRaw] = await Promise.all([
      this.rtdb.get<UserSubscription>(`subscriptions/${uid}`, idToken).catch(() => null),
      this.rtdb.get<SubscriptionPlan>('plans/free', idToken).catch(() => null),
      this.rtdb.get<SubscriptionPlan>('plans/premium', idToken).catch(() => null),
    ]);

    const subscription: UserSubscription = subRaw || {
      uid,
      plan: 'free',
      status: 'active',
      startDate: 0,
      expiresAt: null,
    };

    const notExpired = !subscription.expiresAt || subscription.expiresAt > Date.now();
    const isPremium =
      subscription.plan === 'premium' &&
      subscription.status === 'active' &&
      notExpired;

    const plan = isPremium
      ? premiumPlanRaw || DEFAULT_PREMIUM_PLAN
      : freePlanRaw || DEFAULT_FREE_PLAN;

    return { plan, subscription, isPremium };
  }

  private async getVerifiedUserProfile(uid: string, idToken: string): Promise<UserProfile> {
    const profile = await this.rtdb.get<UserProfile>(`users/${uid}`, idToken);
    if (!profile) {
      throw new CompanionApiError(404, 'account_not_found', 'CraftSite user profile not found.');
    }
    if (profile.suspended) {
      throw new CompanionApiError(
        403,
        'account_suspended',
        profile.suspendedReason || 'CraftSite account is suspended.'
      );
    }
    return profile;
  }

  private async syncProjectMetrics(
    uid: string,
    projectId: string,
    files: ProjectFile[],
    idToken: string
  ): Promise<void> {
    const metrics = calculateProjectMetrics(files);
    await this.rtdb.update(
      `userProjects/${uid}/${projectId}`,
      {
        fileCount: metrics.fileCount,
        folderCount: metrics.folderCount,
        totalEncodedBytes: metrics.totalEncodedBytes,
        updatedAt: Date.now(),
      },
      idToken
    );
  }

  private async pushNotification(
    uid: string,
    idToken: string,
    payload: {
      title: string;
      message: string;
      type: string;
      projectId?: string;
      projectName?: string;
    }
  ): Promise<void> {
    const id = generateRtdbPushId();
    await this.rtdb
      .set(
        `notifications/${uid}/${id}`,
        {
          id,
          ...payload,
          read: false,
          createdAt: Date.now(),
        },
        idToken
      )
      .catch(() => {});
  }

  // -------------------------------------------------------------------------
  // Companion OAuth Grants & Audit Storage
  // -------------------------------------------------------------------------

  async saveGrant(grant: CompanionGrantRecord, idToken: string): Promise<void> {
    await this.rtdb.set(
      `users/${grant.uid}/companionGrants/${grant.grantId}`,
      grant,
      idToken
    );
  }

  async getGrant(
    uid: string,
    grantId: string,
    idToken: string
  ): Promise<CompanionGrantRecord | null> {
    return this.rtdb.get<CompanionGrantRecord>(
      `users/${uid}/companionGrants/${grantId}`,
      idToken
    );
  }

  async updateGrant(
    uid: string,
    grantId: string,
    patch: Partial<CompanionGrantRecord>,
    idToken: string
  ): Promise<void> {
    await this.rtdb.update(
      `users/${uid}/companionGrants/${grantId}`,
      patch as Record<string, unknown>,
      idToken
    );
  }

  async listGrants(uid: string, idToken: string): Promise<CompanionGrantRecord[]> {
    const raw = await this.rtdb.get<Record<string, CompanionGrantRecord>>(
      `users/${uid}/companionGrants`,
      idToken
    );
    if (!raw || typeof raw !== 'object') return [];
    const now = Date.now();
    return Object.values(raw)
      .map((g) => {
        if (g.status === 'active' && g.refreshExpiresAt && g.refreshExpiresAt < now) {
          return { ...g, status: 'expired' as const };
        }
        return g;
      })
      .sort((a, b) => (b.grantedAt || 0) - (a.grantedAt || 0));
  }

  async appendAuditLog(
    uid: string,
    idToken: string,
    entry: Omit<CompanionAuditEntry, 'id' | 'createdAt'>
  ): Promise<CompanionAuditEntry> {
    const id = generateRtdbPushId();
    const record: CompanionAuditEntry = {
      ...entry,
      id,
      createdAt: Date.now(),
    };
    await this.rtdb.set(`users/${uid}/companionAudit/${id}`, record, idToken).catch(() => {});
    return record;
  }

  async listAuditLogs(uid: string, idToken: string, limit = 100): Promise<CompanionAuditEntry[]> {
    const raw = await this.rtdb.get<Record<string, CompanionAuditEntry>>(
      `users/${uid}/companionAudit`,
      idToken
    );
    if (!raw || typeof raw !== 'object') return [];
    return Object.values(raw)
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
      .slice(0, limit);
  }

  // -------------------------------------------------------------------------
  // Companion API Operations
  // -------------------------------------------------------------------------

  async getMe(params: {
    uid: string;
    idToken: string;
    scopes: CompanionScope[];
    clientId: string;
    clientName: string;
    baseUrl: string;
  }) {
    const [profile, planInfo, projects] = await Promise.all([
      this.getVerifiedUserProfile(params.uid, params.idToken),
      this.resolveActivePlan(params.uid, params.idToken),
      this.listProjects(params.uid, params.idToken, params.baseUrl),
    ]);

    return {
      uid: profile.uid,
      name: profile.name,
      email: profile.email,
      createdAt: profile.createdAt,
      plan: {
        id: planInfo.plan.id,
        name: planInfo.plan.name,
        isPremium: planInfo.isPremium,
        status: planInfo.subscription.status,
        expiresAt: planInfo.subscription.expiresAt,
        limits: planInfo.plan.limits,
        features: planInfo.plan.features,
      },
      counts: {
        totalProjects: projects.length,
        activeProjects: projects.filter((p) => p.status === 'active').length,
        publishedProjects: projects.filter((p) => Boolean(p.publishedSlug)).length,
      },
      authorization: {
        clientId: params.clientId,
        clientName: params.clientName,
        scopes: params.scopes,
      },
    };
  }

  async listProjects(
    uid: string,
    idToken: string,
    baseUrl: string
  ): Promise<Array<ProjectSummary & { previewUrl: string; liveUrl: string | null }>> {
    await this.getVerifiedUserProfile(uid, idToken);
    const raw = await this.rtdb.get<Record<string, ProjectSummary>>(`userProjects/${uid}`, idToken);
    if (!raw || typeof raw !== 'object') return [];
    return Object.values(raw)
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
      .map((p) => ({
        ...p,
        previewUrl: `${baseUrl}/editor/${p.id}`,
        liveUrl: p.publishedSlug ? `${baseUrl}/${p.publishedSlug}` : null,
      }));
  }

  async getProject(
    uid: string,
    projectId: string,
    idToken: string,
    baseUrl: string
  ) {
    await this.getVerifiedUserProfile(uid, idToken);
    const project = await this.rtdb.get<ProjectSummary>(
      `userProjects/${uid}/${projectId}`,
      idToken
    );
    if (!project || project.ownerUid !== uid) {
      throw new CompanionApiError(404, 'project_not_found', `Project "${projectId}" not found.`);
    }
    const [files, planInfo, memory] = await Promise.all([
      this.listFilesRaw(uid, projectId, idToken),
      this.resolveActivePlan(uid, idToken),
      this.rtdb.get<ProjectMemory>(`projectMemory/${uid}/${projectId}`, idToken).catch(() => null),
    ]);
    const quota = buildStorageQuotaSummary(files, planInfo.plan.limits);
    return {
      project: {
        ...project,
        previewUrl: `${baseUrl}/editor/${project.id}`,
        liveUrl: project.publishedSlug ? `${baseUrl}/${project.publishedSlug}` : null,
      },
      quota,
      fileManifest: files.map((f) => ({
        id: f.id,
        path: f.path,
        name: f.name,
        type: f.type,
        mimeType: f.mimeType,
        encodedSize: f.encodedSize,
        updatedAt: f.updatedAt,
      })),
      memory,
    };
  }

  async createProject(params: {
    uid: string;
    idToken: string;
    baseUrl: string;
    name: string;
    description?: string;
    starterTemplate?: 'blank' | 'landing' | 'portfolio';
    prompt?: string;
    files?: Array<{ path: string; content: string; encoding?: 'utf8' | 'base64' }>;
  }) {
    const profile = await this.getVerifiedUserProfile(params.uid, params.idToken);
    const cleanName = (params.name || '').trim();
    if (!cleanName || cleanName.length > 100) {
      throw new CompanionApiError(
        400,
        'invalid_project_name',
        'Project name is required and must be 1–100 characters.'
      );
    }

    const [existingProjects, planInfo] = await Promise.all([
      this.listProjects(params.uid, params.idToken, params.baseUrl),
      this.resolveActivePlan(params.uid, params.idToken),
    ]);
    const activeCount = existingProjects.filter((p) => p.status === 'active').length;
    if (activeCount >= planInfo.plan.limits.maxActiveProjects) {
      throw new CompanionApiError(
        403,
        'project_limit_reached',
        `Active project limit reached (${activeCount}/${planInfo.plan.limits.maxActiveProjects}).`
      );
    }

    const now = Date.now();
    const projectId = generateRtdbPushId();
    const template: 'blank' | 'landing' | 'portfolio' =
      params.starterTemplate === 'blank' || params.starterTemplate === 'portfolio'
        ? params.starterTemplate
        : 'landing';
    const description = (params.description || '').trim().slice(0, 500);

    let initialEntries: ProjectFile[];
    if (Array.isArray(params.files) && params.files.length > 0) {
      const map = new Map<string, ProjectFile>();
      for (const item of params.files) {
        const v = validateProjectPath(item.path, planInfo.plan.limits.maxNestingDepth);
        if (!v.valid) {
          throw new CompanionApiError(400, 'invalid_file_path', v.error || 'Invalid file path.');
        }
        const segs = v.normalized.split('/');
        for (let i = 1; i < segs.length; i += 1) {
          const folderPath = segs.slice(0, i).join('/');
          map.set(`folder:${folderPath}`, buildFolderRecord(folderPath, now));
        }
        map.set(
          `file:${v.normalized}`,
          buildFileRecord(
            v.normalized,
            String(item.content ?? ''),
            now,
            item.encoding === 'base64' ? 'base64' : 'utf8'
          )
        );
      }
      initialEntries = Array.from(map.values());
    } else {
      initialEntries = buildStarterEntries(cleanName, description, template, now);
    }

    const quota = checkUploadAndStorageQuota({
      limits: planInfo.plan.limits,
      existingFiles: [],
      incomingFiles: initialEntries.map((f) => ({
        path: f.path,
        type: f.type,
        originalSize: f.originalSize,
        encodedSize: f.encodedSize,
      })),
    });
    if (!quota.allowed) {
      throw new CompanionApiError(400, 'quota_exceeded', quota.reason || 'Quota limit exceeded.');
    }

    const metrics = calculateProjectMetrics(initialEntries);
    const summary: ProjectSummary = {
      id: projectId,
      ownerUid: params.uid,
      name: cleanName,
      description,
      templateType: template,
      status: 'active',
      publishedSlug: null,
      lastPublishedAt: null,
      settings: getDefaultProjectSettings({ name: cleanName, description }),
      fileCount: metrics.fileCount,
      folderCount: metrics.folderCount,
      totalEncodedBytes: metrics.totalEncodedBytes,
      createdAt: now,
      updatedAt: now,
    };

    const filesMap: Record<string, ProjectFile> = {};
    for (const entry of initialEntries) {
      filesMap[entry.id] = entry;
    }

    const memory: ProjectMemory = {
      projectId,
      originalRequirements: params.prompt?.trim() || description || cleanName,
      designDecisions: ['Clean responsive layout', 'Semantic HTML5 structure'],
      userPreferences: [],
      projectSummary: `Website project "${cleanName}"`,
      recentConversationSummary: 'Project initialized via CraftSite Companion API.',
      fileManifest: initialEntries.filter((e) => e.type === 'file').map((e) => e.path),
      knownIssues: [],
      pendingTasks: [],
      implementationDecisions: [],
      updatedAt: now,
    };

    await this.rtdb.set(`userProjects/${params.uid}/${projectId}`, summary, params.idToken);
    await this.rtdb.set(`projectFiles/${params.uid}/${projectId}`, filesMap, params.idToken);
    await this.rtdb.set(`projectMemory/${params.uid}/${projectId}`, memory, params.idToken);

    let aiApplied: { summary: string; appliedLog: string[] } | undefined;
    if (params.prompt && params.prompt.trim()) {
      const opRes = await this.applyOperations({
        uid: params.uid,
        projectId,
        idToken: params.idToken,
        prompt: params.prompt.trim(),
        summary: `Initial AI website build for "${cleanName}"`,
      });
      aiApplied = { summary: opRes.summary, appliedLog: opRes.appliedLog };
    }

    await this.pushNotification(params.uid, params.idToken, {
      title: 'Project Created via Companion',
      message: `"${summary.name}" was created by an authorized AI agent.`,
      type: 'project_created',
      projectId,
      projectName: summary.name,
    });

    const latestProject =
      (await this.rtdb.get<ProjectSummary>(`userProjects/${params.uid}/${projectId}`, params.idToken)) ||
      summary;
    const latestFiles = await this.listFilesRaw(params.uid, projectId, params.idToken);

    return {
      project: {
        ...latestProject,
        previewUrl: `${params.baseUrl}/editor/${projectId}`,
        liveUrl: latestProject.publishedSlug ? `${params.baseUrl}/${latestProject.publishedSlug}` : null,
      },
      owner: { uid: profile.uid, name: profile.name, email: profile.email },
      filesCount: latestFiles.filter((f) => f.type === 'file').length,
      foldersCount: latestFiles.filter((f) => f.type === 'folder').length,
      ...(aiApplied ? { aiGeneration: aiApplied } : {}),
    };
  }

  private async ensureOwnedProject(
    uid: string,
    projectId: string,
    idToken: string
  ): Promise<ProjectSummary> {
    await this.getVerifiedUserProfile(uid, idToken);
    const project = await this.rtdb.get<ProjectSummary>(
      `userProjects/${uid}/${projectId}`,
      idToken
    );
    if (!project || project.ownerUid !== uid) {
      throw new CompanionApiError(
        404,
        'project_not_found',
        `Project "${projectId}" was not found on the authorized account.`
      );
    }
    return project;
  }

  async listFilesRaw(
    uid: string,
    projectId: string,
    idToken: string
  ): Promise<ProjectFile[]> {
    const raw = await this.rtdb.get<Record<string, ProjectFile>>(
      `projectFiles/${uid}/${projectId}`,
      idToken
    );
    if (!raw || typeof raw !== 'object') return [];
    return Object.values(raw).sort((a, b) => {
      if (a.type !== b.type) return a.type === 'folder' ? -1 : 1;
      return a.path.localeCompare(b.path);
    });
  }

  async listFiles(uid: string, projectId: string, idToken: string, includeContent = false) {
    const project = await this.ensureOwnedProject(uid, projectId, idToken);
    const [files, planInfo] = await Promise.all([
      this.listFilesRaw(uid, projectId, idToken),
      this.resolveActivePlan(uid, idToken),
    ]);
    return {
      projectId: project.id,
      projectName: project.name,
      quota: buildStorageQuotaSummary(files, planInfo.plan.limits),
      items: files.map((f) => ({
        id: f.id,
        name: f.name,
        path: f.path,
        type: f.type,
        mimeType: f.mimeType,
        encoding: f.encoding,
        originalSize: f.originalSize,
        encodedSize: f.encodedSize,
        createdAt: f.createdAt,
        updatedAt: f.updatedAt,
        ...(includeContent && f.type === 'file' ? { content: f.content } : {}),
      })),
    };
  }

  private resolveTargetFile(files: ProjectFile[], fileIdOrPath: string): ProjectFile | undefined {
    const decoded = decodeURIComponent(fileIdOrPath).trim();
    const direct = files.find((f) => f.id === decoded || f.id === fileIdOrPath);
    if (direct) return direct;
    const normalized = decoded.replace(/^\/+/, '');
    const byIdFromPath = pathToRtdbId(normalized);
    return files.find(
      (f) => f.path === normalized || f.id === byIdFromPath || f.id === pathToRtdbId(`dir:${normalized}`)
    );
  }

  async getFile(uid: string, projectId: string, fileIdOrPath: string, idToken: string) {
    await this.ensureOwnedProject(uid, projectId, idToken);
    const files = await this.listFilesRaw(uid, projectId, idToken);
    const target = this.resolveTargetFile(files, fileIdOrPath);
    if (!target) {
      throw new CompanionApiError(
        404,
        'file_not_found',
        `File or folder "${fileIdOrPath}" not found in project "${projectId}".`
      );
    }
    return { projectId, file: target };
  }

  async createFile(params: {
    uid: string;
    projectId: string;
    idToken: string;
    path: string;
    content: string;
    encoding?: 'utf8' | 'base64';
    overwrite?: boolean;
  }) {
    await this.ensureOwnedProject(params.uid, params.projectId, params.idToken);
    const [existingFiles, planInfo] = await Promise.all([
      this.listFilesRaw(params.uid, params.projectId, params.idToken),
      this.resolveActivePlan(params.uid, params.idToken),
    ]);
    const limits: PlanLimits = planInfo.plan.limits;
    const v = validateProjectPath(params.path, limits.maxNestingDepth);
    if (!v.valid) {
      throw new CompanionApiError(400, 'invalid_file_path', v.error || 'Invalid path.');
    }

    const existingSame = existingFiles.find(
      (f) => f.type === 'file' && f.path === v.normalized
    );
    if (existingSame && params.overwrite === false) {
      throw new CompanionApiError(
        409,
        'file_already_exists',
        `File "${v.normalized}" already exists.`
      );
    }

    const now = Date.now();
    const newFile = buildFileRecord(
      v.normalized,
      typeof params.content === 'string' ? params.content : '',
      now,
      params.encoding === 'base64' ? 'base64' : 'utf8'
    );
    if (existingSame) {
      newFile.createdAt = existingSame.createdAt || now;
    }

    const folderAdditions: ProjectFile[] = [];
    const segs = v.normalized.split('/');
    for (let i = 1; i < segs.length; i += 1) {
      const dirPath = segs.slice(0, i).join('/');
      if (!existingFiles.some((f) => f.type === 'folder' && f.path === dirPath)) {
        folderAdditions.push(buildFolderRecord(dirPath, now));
      }
    }

    const quota = checkUploadAndStorageQuota({
      limits,
      existingFiles,
      incomingFiles: [...folderAdditions, newFile].map((f) => ({
        path: f.path,
        type: f.type,
        originalSize: f.originalSize,
        encodedSize: f.encodedSize,
      })),
    });
    if (!quota.allowed) {
      throw new CompanionApiError(400, 'quota_exceeded', quota.reason || 'Quota limit exceeded.');
    }

    const patch: Record<string, unknown> = {};
    for (const folder of folderAdditions) {
      patch[folder.id] = folder;
    }
    patch[newFile.id] = newFile;
    await this.rtdb.update(`projectFiles/${params.uid}/${params.projectId}`, patch, params.idToken);

    const nextFiles = await this.listFilesRaw(params.uid, params.projectId, params.idToken);
    await this.syncProjectMetrics(params.uid, params.projectId, nextFiles, params.idToken);

    return { projectId: params.projectId, file: newFile, totalFiles: nextFiles.length };
  }

  async updateFile(params: {
    uid: string;
    projectId: string;
    fileIdOrPath: string;
    idToken: string;
    content?: string;
    newPath?: string;
    encoding?: 'utf8' | 'base64';
  }) {
    await this.ensureOwnedProject(params.uid, params.projectId, params.idToken);
    const [existingFiles, planInfo] = await Promise.all([
      this.listFilesRaw(params.uid, params.projectId, params.idToken),
      this.resolveActivePlan(params.uid, params.idToken),
    ]);

    const target = this.resolveTargetFile(existingFiles, params.fileIdOrPath);
    if (!target || target.type !== 'file') {
      throw new CompanionApiError(
        404,
        'file_not_found',
        `File "${params.fileIdOrPath}" not found.`
      );
    }

    const limits = planInfo.plan.limits;
    const desiredPath = params.newPath ? params.newPath : target.path;
    const v = validateProjectPath(desiredPath, limits.maxNestingDepth);
    if (!v.valid) {
      throw new CompanionApiError(400, 'invalid_file_path', v.error || 'Invalid file path.');
    }

    const now = Date.now();
    const nextContent = params.content !== undefined ? String(params.content) : target.content;
    const nextRecord = buildFileRecord(
      v.normalized,
      nextContent,
      now,
      params.encoding || target.encoding
    );
    nextRecord.createdAt = target.createdAt || now;

    const remainingExisting = existingFiles.filter((f) => f.id !== target.id);
    const folderAdditions: ProjectFile[] = [];
    const segs = v.normalized.split('/');
    for (let i = 1; i < segs.length; i += 1) {
      const dirPath = segs.slice(0, i).join('/');
      if (!remainingExisting.some((f) => f.type === 'folder' && f.path === dirPath)) {
        folderAdditions.push(buildFolderRecord(dirPath, now));
      }
    }

    const quota = checkUploadAndStorageQuota({
      limits,
      existingFiles: remainingExisting,
      incomingFiles: [...folderAdditions, nextRecord].map((f) => ({
        path: f.path,
        type: f.type,
        originalSize: f.originalSize,
        encodedSize: f.encodedSize,
      })),
    });
    if (!quota.allowed) {
      throw new CompanionApiError(400, 'quota_exceeded', quota.reason || 'Quota limit exceeded.');
    }

    const patch: Record<string, unknown> = {};
    if (nextRecord.id !== target.id) {
      patch[target.id] = null;
    }
    for (const folder of folderAdditions) {
      patch[folder.id] = folder;
    }
    patch[nextRecord.id] = nextRecord;

    await this.rtdb.update(`projectFiles/${params.uid}/${params.projectId}`, patch, params.idToken);
    const nextFiles = await this.listFilesRaw(params.uid, params.projectId, params.idToken);
    await this.syncProjectMetrics(params.uid, params.projectId, nextFiles, params.idToken);

    return { projectId: params.projectId, file: nextRecord, renamed: nextRecord.id !== target.id };
  }

  async deleteFile(params: {
    uid: string;
    projectId: string;
    fileIdOrPath: string;
    idToken: string;
  }) {
    await this.ensureOwnedProject(params.uid, params.projectId, params.idToken);
    const existingFiles = await this.listFilesRaw(params.uid, params.projectId, params.idToken);
    const target = this.resolveTargetFile(existingFiles, params.fileIdOrPath);
    if (!target) {
      throw new CompanionApiError(
        404,
        'file_not_found',
        `File or folder "${params.fileIdOrPath}" not found.`
      );
    }

    const patch: Record<string, null> = {};
    const deletedPaths: string[] = [];

    if (target.type === 'folder') {
      const prefix = `${target.path}/`;
      for (const item of existingFiles) {
        if (item.path === target.path || item.path.startsWith(prefix)) {
          patch[item.id] = null;
          deletedPaths.push(item.path);
        }
      }
    } else {
      patch[target.id] = null;
      deletedPaths.push(target.path);
    }

    await this.rtdb.update(`projectFiles/${params.uid}/${params.projectId}`, patch, params.idToken);
    const nextFiles = await this.listFilesRaw(params.uid, params.projectId, params.idToken);
    await this.syncProjectMetrics(params.uid, params.projectId, nextFiles, params.idToken);

    return {
      projectId: params.projectId,
      deletedCount: deletedPaths.length,
      deletedPaths,
    };
  }

  async createFolder(params: {
    uid: string;
    projectId: string;
    idToken: string;
    path: string;
  }) {
    await this.ensureOwnedProject(params.uid, params.projectId, params.idToken);
    const [existingFiles, planInfo] = await Promise.all([
      this.listFilesRaw(params.uid, params.projectId, params.idToken),
      this.resolveActivePlan(params.uid, params.idToken),
    ]);
    const v = validateProjectPath(params.path, planInfo.plan.limits.maxNestingDepth);
    if (!v.valid) {
      throw new CompanionApiError(400, 'invalid_folder_path', v.error || 'Invalid folder path.');
    }

    const now = Date.now();
    const foldersToCreate: ProjectFile[] = [];
    const segs = v.normalized.split('/');
    for (let i = 1; i <= segs.length; i += 1) {
      const dirPath = segs.slice(0, i).join('/');
      if (!existingFiles.some((f) => f.type === 'folder' && f.path === dirPath)) {
        foldersToCreate.push(buildFolderRecord(dirPath, now));
      }
    }

    if (foldersToCreate.length > 0) {
      const quota = checkUploadAndStorageQuota({
        limits: planInfo.plan.limits,
        existingFiles,
        incomingFiles: foldersToCreate.map((f) => ({
          path: f.path,
          type: 'folder',
          originalSize: 0,
          encodedSize: 0,
        })),
      });
      if (!quota.allowed) {
        throw new CompanionApiError(400, 'quota_exceeded', quota.reason || 'Quota limit exceeded.');
      }

      const patch: Record<string, ProjectFile> = {};
      for (const folder of foldersToCreate) {
        patch[folder.id] = folder;
      }
      await this.rtdb.update(`projectFiles/${params.uid}/${params.projectId}`, patch, params.idToken);
      const nextFiles = await this.listFilesRaw(params.uid, params.projectId, params.idToken);
      await this.syncProjectMetrics(params.uid, params.projectId, nextFiles, params.idToken);
    }

    const folderRecord = buildFolderRecord(v.normalized, now);
    return { projectId: params.projectId, folder: folderRecord };
  }

  async applyOperations(params: {
    uid: string;
    projectId: string;
    idToken: string;
    operations?: FileOperation[];
    prompt?: string;
    summary?: string;
  }) {
    const startedAt = Date.now();
    const project = await this.ensureOwnedProject(params.uid, params.projectId, params.idToken);
    const [existingFiles, planInfo, existingMemory] = await Promise.all([
      this.listFilesRaw(params.uid, params.projectId, params.idToken),
      this.resolveActivePlan(params.uid, params.idToken),
      this.rtdb.get<ProjectMemory>(`projectMemory/${params.uid}/${params.projectId}`, params.idToken).catch(() => null),
    ]);

    let opsToRun: FileOperation[] = Array.isArray(params.operations) ? [...params.operations] : [];
    let resolvedSummary = params.summary?.trim() || 'Companion batch file operations';

    if (params.prompt && params.prompt.trim() && opsToRun.length === 0) {
      const generated = await this.aiGenerator({
        prompt: params.prompt.trim(),
        project,
        existingFiles,
        memory: existingMemory,
      });
      opsToRun = generated.operations;
      resolvedSummary = params.summary?.trim() || generated.summary;
    }

    if (opsToRun.length === 0) {
      throw new CompanionApiError(
        400,
        'missing_operations',
        'Provide either non-empty "operations" array or a natural-language "prompt".'
      );
    }

    const workingMap = new Map<string, ProjectFile>();
    for (const f of existingFiles) {
      workingMap.set(`${f.type}:${f.path}`, f);
    }

    const hasDestructiveOp = opsToRun.some((op) =>
      ['delete_file', 'delete_folder', 'rename_file', 'move_file', 'write_file'].includes(op.op)
    );

    let checkpointId: string | undefined;
    if (
      planInfo.isPremium &&
      planInfo.plan.features.versionHistory &&
      hasDestructiveOp &&
      existingFiles.length > 0
    ) {
      try {
        const createdSnap = await this.createVersionSnapshotInternal({
          uid: params.uid,
          projectId: params.projectId,
          idToken: params.idToken,
          files: existingFiles,
          name: 'Companion Auto Checkpoint',
          summary: `Pre-agent snapshot (${existingFiles.length} items)`,
          trigger: 'ai_checkpoint',
        });
        checkpointId = createdSnap.id;
      } catch {
        // Non-fatal
      }
    }

    const appliedLog: string[] = [];
    const errors: string[] = [];
    const filesChanged = new Set<string>();
    const now = Date.now();

    for (const op of opsToRun) {
      if (op.op === 'complete_generation') {
        if (op.summary) appliedLog.push(`Completed: ${op.summary}`);
        continue;
      }
      if (!op.path) {
        errors.push(`Operation "${op.op}" missing required path.`);
        continue;
      }
      const v = validateProjectPath(op.path, planInfo.plan.limits.maxNestingDepth);
      if (!v.valid) {
        errors.push(`Rejected "${op.path}": ${v.error}`);
        continue;
      }
      const p = v.normalized;

      if (op.op === 'create_folder') {
        workingMap.set(`folder:${p}`, buildFolderRecord(p, now));
        appliedLog.push(`Created folder ${p}`);
        filesChanged.add(p);
        continue;
      }

      if (op.op === 'create_file' || op.op === 'write_file') {
        const content = op.content ?? '';
        const segs = p.split('/');
        for (let i = 1; i < segs.length; i += 1) {
          const dirPath = segs.slice(0, i).join('/');
          if (!workingMap.has(`folder:${dirPath}`)) {
            workingMap.set(`folder:${dirPath}`, buildFolderRecord(dirPath, now));
          }
        }
        workingMap.set(`file:${p}`, buildFileRecord(p, content, now));
        appliedLog.push(`${op.op === 'create_file' ? 'Created' : 'Updated'} ${p}`);
        filesChanged.add(p);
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
          errors.push(`Search snippet not found in "${p}".`);
          continue;
        }
        const nextContent = existing.content.replace(op.search, op.replace ?? '');
        workingMap.set(`file:${p}`, buildFileRecord(p, nextContent, now));
        appliedLog.push(`Patched ${p}`);
        filesChanged.add(p);
        continue;
      }

      if (op.op === 'append_file') {
        const existing = workingMap.get(`file:${p}`);
        const nextContent = `${existing?.content || ''}${op.content || ''}`;
        workingMap.set(`file:${p}`, buildFileRecord(p, nextContent, now));
        appliedLog.push(`Appended to ${p}`);
        filesChanged.add(p);
        continue;
      }

      if (op.op === 'delete_file') {
        if (workingMap.delete(`file:${p}`)) {
          appliedLog.push(`Deleted file ${p}`);
          filesChanged.add(p);
        } else {
          errors.push(`File "${p}" not found for delete_file.`);
        }
        continue;
      }

      if (op.op === 'delete_folder') {
        const prefix = `${p}/`;
        let deletedAny = false;
        for (const [key, item] of Array.from(workingMap.entries())) {
          if (item.path === p || item.path.startsWith(prefix)) {
            workingMap.delete(key);
            deletedAny = true;
          }
        }
        if (deletedAny) {
          appliedLog.push(`Deleted folder ${p}`);
          filesChanged.add(p);
        } else {
          errors.push(`Folder "${p}" not found for delete_folder.`);
        }
        continue;
      }

      if ((op.op === 'rename_file' || op.op === 'move_file') && op.newPath) {
        const nv = validateProjectPath(op.newPath, planInfo.plan.limits.maxNestingDepth);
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
          buildFileRecord(nv.normalized, existing.content, now, existing.encoding)
        );
        appliedLog.push(`Moved ${p} -> ${nv.normalized}`);
        filesChanged.add(p);
        filesChanged.add(nv.normalized);
        continue;
      }

      errors.push(`Unsupported operation "${String(op.op)}".`);
    }

    const nextList = Array.from(workingMap.values());
    const quota = checkUploadAndStorageQuota({
      limits: planInfo.plan.limits,
      existingFiles: [],
      incomingFiles: nextList.map((f) => ({
        path: f.path,
        type: f.type,
        originalSize: f.originalSize,
        encodedSize: f.encodedSize,
      })),
    });
    if (!quota.allowed) {
      throw new CompanionApiError(
        400,
        'quota_exceeded',
        `Operations aborted to protect project quotas: ${quota.reason}`
      );
    }

    const filesObj: Record<string, ProjectFile> = {};
    for (const item of nextList) {
      filesObj[item.id] = item;
    }

    await this.rtdb.set(`projectFiles/${params.uid}/${params.projectId}`, filesObj, params.idToken);
    await this.syncProjectMetrics(params.uid, params.projectId, nextList, params.idToken);

    const historyId = generateRtdbPushId();
    const historyEntry: OperationHistoryEntry = {
      id: historyId,
      projectId: params.projectId,
      userRequest: params.prompt?.trim() || resolvedSummary,
      provider: 'chatgpt-companion',
      model: params.prompt ? 'gemini-4-hydrogen' : 'companion-api',
      mode: 'file-by-file',
      status: errors.length > 0 && appliedLog.length > 0 ? 'partial' : appliedLog.length > 0 ? 'completed' : 'failed',
      filesChanged: Array.from(filesChanged),
      ...(checkpointId ? { checkpointId } : {}),
      startedAt,
      completedAt: Date.now(),
    };
    await this.rtdb
      .set(`projectOperationHistory/${params.uid}/${params.projectId}/${historyId}`, historyEntry, params.idToken)
      .catch(() => {});

    return {
      projectId: params.projectId,
      summary: resolvedSummary,
      appliedLog,
      errors,
      checkpointId,
      filesCount: nextList.filter((f) => f.type === 'file').length,
      foldersCount: nextList.filter((f) => f.type === 'folder').length,
    };
  }

  async publishProject(params: {
    uid: string;
    projectId: string;
    idToken: string;
    baseUrl: string;
    slug?: string;
    siteTitle?: string;
  }) {
    const [profile, project, files] = await Promise.all([
      this.getVerifiedUserProfile(params.uid, params.idToken),
      this.ensureOwnedProject(params.uid, params.projectId, params.idToken),
      this.listFilesRaw(params.uid, params.projectId, params.idToken),
    ]);

    const fileItems = files.filter((f) => f.type === 'file');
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
        throw new CompanionApiError(
          400,
          'missing_entry_html',
          'Project must contain an HTML file (index.html) or React entrypoint (src/main.tsx or src/App.tsx) before publishing.'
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
      throw new CompanionApiError(
        400,
        'bundle_error',
        'Could not resolve an entry page (index.html) for publishing.'
      );
    }

    const rawSlug =
      (params.slug || '').trim() ||
      project.publishedSlug ||
      normalizeSlug(`${project.name}-${project.id.slice(-5)}`) ||
      `site-${project.id.slice(-6).toLowerCase()}`;

    const slugValidation = validateSiteSlug(rawSlug);
    if (!slugValidation.valid) {
      throw new CompanionApiError(
        400,
        'invalid_slug',
        slugValidation.error || 'Invalid site slug.'
      );
    }

    const existingPublished = await this.rtdb
      .get<PublishedSiteRecord>(`publishedSites/${slugValidation.slug}`, params.idToken)
      .catch(() => null);
    if (existingPublished && existingPublished.projectId !== project.id) {
      throw new CompanionApiError(
        409,
        'slug_unavailable',
        `Slug "/${slugValidation.slug}" is already claimed by another site.`
      );
    }

    const projectSettings = getDefaultProjectSettings(project);
    const resolvedTitle =
      (params.siteTitle || '').trim() ||
      projectSettings.websiteTitle ||
      project.name;
    const isFirstPublish = !project.publishedSlug;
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
      const finalSize = isHtml ? getUtf8ByteLength(finalContent) : f.encodedSize || 0;
      totalEncodedBytes += finalSize;
      snapshotFiles[f.id] = {
        path: f.path,
        mimeType: f.mimeType,
        encoding: f.encoding,
        content: finalContent,
      };
    }

    const record: PublishedSiteRecord = sanitizeForRtdb({
      slug: slugValidation.slug,
      projectId: project.id,
      ownerUid: project.ownerUid,
      ownerName: profile.name,
      siteTitle: resolvedTitle,
      status: 'active',
      watermarkEnabled: projectSettings.watermark.enabled,
      watermarkSettings: projectSettings.watermark,
      fileCount,
      totalEncodedBytes,
      publishedAt: existingPublished?.publishedAt || now,
      updatedAt: now,
      files: snapshotFiles,
    });

    await this.rtdb.set(`publishedSites/${slugValidation.slug}`, record, params.idToken);

    const verified = await this.rtdb.get<PublishedSiteRecord>(
      `publishedSites/${slugValidation.slug}`,
      params.idToken
    );
    if (!verified || verified.status !== 'active') {
      throw new CompanionApiError(
        502,
        'publish_verification_failed',
        'Published snapshot verification failed.'
      );
    }

    if (project.publishedSlug && project.publishedSlug !== slugValidation.slug) {
      await this.rtdb.remove(`publishedSites/${project.publishedSlug}`, params.idToken).catch(() => {});
    }

    await this.rtdb.update(
      `userProjects/${params.uid}/${project.id}`,
      {
        publishedSlug: slugValidation.slug,
        lastPublishedAt: now,
        updatedAt: now,
      },
      params.idToken
    );

    await this.pushNotification(params.uid, params.idToken, {
      title: isFirstPublish ? 'Website Published via Companion' : 'Published Website Updated',
      message: `Your project "${project.name}" is live at /${slugValidation.slug}.`,
      type: 'publishing',
      projectId: project.id,
      projectName: project.name,
    });

    return {
      published: true,
      isFirstPublish,
      slug: verified.slug,
      liveUrl: `${params.baseUrl}/${verified.slug}`,
      siteTitle: verified.siteTitle,
      status: verified.status,
      fileCount: verified.fileCount,
      totalEncodedBytes: verified.totalEncodedBytes,
      publishedAt: verified.publishedAt,
      updatedAt: verified.updatedAt,
    };
  }

  async getPublishStatus(
    uid: string,
    projectId: string,
    idToken: string,
    baseUrl: string
  ) {
    const project = await this.ensureOwnedProject(uid, projectId, idToken);
    if (!project.publishedSlug) {
      return {
        projectId: project.id,
        published: false,
        status: 'unpublished',
        slug: null,
        liveUrl: null,
        lastPublishedAt: project.lastPublishedAt || null,
      };
    }

    const record = await this.rtdb
      .get<PublishedSiteRecord>(`publishedSites/${project.publishedSlug}`, idToken)
      .catch(() => null);

    return {
      projectId: project.id,
      published: Boolean(record && record.status === 'active'),
      status: record?.status || 'unpublished',
      slug: project.publishedSlug,
      liveUrl: `${baseUrl}/${project.publishedSlug}`,
      siteTitle: record?.siteTitle || project.name,
      fileCount: record?.fileCount ?? project.fileCount,
      totalEncodedBytes: record?.totalEncodedBytes ?? project.totalEncodedBytes,
      publishedAt: record?.publishedAt || project.lastPublishedAt || null,
      updatedAt: record?.updatedAt || project.updatedAt,
      disabledReason: record?.disabledReason || null,
    };
  }

  private async createVersionSnapshotInternal(params: {
    uid: string;
    projectId: string;
    idToken: string;
    files: ProjectFile[];
    name?: string;
    description?: string;
    summary: string;
    trigger: ProjectVersion['trigger'];
  }): Promise<ProjectVersion> {
    const versionId = generateRtdbPushId();
    const snapshot: Record<string, ProjectFile> = {};
    for (const f of params.files) {
      snapshot[f.id] = f;
    }
    const metrics = calculateProjectMetrics(params.files);
    const cleanName = params.name?.trim();
    const cleanDesc = params.description?.trim();
    const version: ProjectVersion = sanitizeForRtdb({
      id: versionId,
      projectId: params.projectId,
      ...(cleanName ? { name: cleanName } : {}),
      ...(cleanDesc ? { description: cleanDesc } : {}),
      summary: params.summary.trim() || cleanName || 'Companion checkpoint',
      trigger: params.trigger,
      fileCount: metrics.fileCount,
      totalEncodedBytes: metrics.totalEncodedBytes,
      filesSnapshot: snapshot,
      createdAt: Date.now(),
    });
    await this.rtdb.set(
      `projectVersions/${params.uid}/${params.projectId}/${versionId}`,
      version,
      params.idToken
    );
    return version;
  }

  async listVersions(uid: string, projectId: string, idToken: string) {
    await this.ensureOwnedProject(uid, projectId, idToken);
    const [planInfo, raw] = await Promise.all([
      this.resolveActivePlan(uid, idToken),
      this.rtdb.get<Record<string, ProjectVersion>>(`projectVersions/${uid}/${projectId}`, idToken),
    ]);

    const versions = raw && typeof raw === 'object'
      ? Object.values(raw)
          .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
          .map((v) => ({
            id: v.id,
            projectId: v.projectId,
            name: v.name || null,
            description: v.description || null,
            summary: v.summary,
            trigger: v.trigger,
            fileCount: v.fileCount,
            totalEncodedBytes: v.totalEncodedBytes,
            createdAt: v.createdAt,
          }))
      : [];

    return {
      projectId,
      supported: Boolean(planInfo.plan.features.versionHistory),
      manualSaveSupported: Boolean(planInfo.plan.features.manualVersionSave),
      restoreSupported: Boolean(planInfo.plan.features.projectRestore),
      planId: planInfo.plan.id,
      versions,
    };
  }

  async createOrRestoreVersion(params: {
    uid: string;
    projectId: string;
    idToken: string;
    action?: 'create' | 'restore';
    versionId?: string;
    name?: string;
    description?: string;
    summary?: string;
  }) {
    await this.ensureOwnedProject(params.uid, params.projectId, params.idToken);
    const planInfo = await this.resolveActivePlan(params.uid, params.idToken);

    if (params.action === 'restore') {
      if (!planInfo.plan.features.versionHistory || !planInfo.plan.features.projectRestore) {
        throw new CompanionApiError(
          403,
          'plan_feature_unavailable',
          'Restoring project versions requires a CraftSite Premium plan.'
        );
      }
      if (!params.versionId) {
        throw new CompanionApiError(
          400,
          'missing_version_id',
          'versionId is required when action="restore".'
        );
      }
      const target = await this.rtdb.get<ProjectVersion>(
        `projectVersions/${params.uid}/${params.projectId}/${params.versionId}`,
        params.idToken
      );
      if (!target) {
        throw new CompanionApiError(
          404,
          'version_not_found',
          `Version "${params.versionId}" not found.`
        );
      }
      const snapshot = target.filesSnapshot || {};
      await this.rtdb.set(
        `projectFiles/${params.uid}/${params.projectId}`,
        snapshot,
        params.idToken
      );
      const nextFiles = Object.values(snapshot);
      await this.syncProjectMetrics(params.uid, params.projectId, nextFiles, params.idToken);
      return {
        action: 'restored',
        versionId: target.id,
        fileCount: nextFiles.filter((f) => f.type === 'file').length,
      };
    }

    if (!planInfo.plan.features.versionHistory || !planInfo.plan.features.manualVersionSave) {
      throw new CompanionApiError(
        403,
        'plan_feature_unavailable',
        'Creating manual project versions requires a CraftSite Premium plan with versionHistory enabled.'
      );
    }

    const files = await this.listFilesRaw(params.uid, params.projectId, params.idToken);
    const created = await this.createVersionSnapshotInternal({
      uid: params.uid,
      projectId: params.projectId,
      idToken: params.idToken,
      files,
      name: params.name,
      description: params.description,
      summary: params.summary || params.name || 'Companion snapshot',
      trigger: 'manual',
    });

    return {
      action: 'created',
      version: {
        id: created.id,
        projectId: created.projectId,
        name: created.name || null,
        description: created.description || null,
        summary: created.summary,
        trigger: created.trigger,
        fileCount: created.fileCount,
        totalEncodedBytes: created.totalEncodedBytes,
        createdAt: created.createdAt,
      },
    };
  }
}
