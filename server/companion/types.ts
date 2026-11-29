export type CompanionScope =
  | 'account:read'
  | 'projects:read'
  | 'projects:create'
  | 'files:read'
  | 'files:write'
  | 'files:delete'
  | 'projects:publish'
  | 'projects:manage'
  | 'full_access';

export interface ScopeDefinition {
  scope: CompanionScope;
  title: string;
  description: string;
  risk: 'low' | 'medium' | 'high';
}

export const COMPANION_SCOPE_CATALOG: ScopeDefinition[] = [
  {
    scope: 'account:read',
    title: 'Read account identity & plan limits',
    description: 'View your CraftSite profile name, email, active plan (Free/Premium), and storage quotas.',
    risk: 'low',
  },
  {
    scope: 'projects:read',
    title: 'List & inspect projects',
    description: 'List your CraftSite projects, inspect project metadata, preview URLs, and publish status.',
    risk: 'low',
  },
  {
    scope: 'files:read',
    title: 'Read project files & folders',
    description: 'Read HTML, CSS, JavaScript, TypeScript, JSON, and asset files inside your projects.',
    risk: 'low',
  },
  {
    scope: 'projects:create',
    title: 'Create new projects',
    description: 'Create new CraftSite websites and initialize starter templates within your plan quota.',
    risk: 'medium',
  },
  {
    scope: 'files:write',
    title: 'Create & edit files, folders & AI builds',
    description: 'Create, overwrite, patch, rename/move files, create folders, and run AI website generation.',
    risk: 'medium',
  },
  {
    scope: 'files:delete',
    title: 'Delete files & folders',
    description: 'Delete existing files or folders inside your CraftSite projects.',
    risk: 'high',
  },
  {
    scope: 'projects:publish',
    title: 'Publish & update live websites',
    description: 'Publish projects to public CraftSite slugs and update previously published websites.',
    risk: 'high',
  },
  {
    scope: 'projects:manage',
    title: 'Manage settings & version snapshots',
    description: 'Update project settings and create or restore project version checkpoints when supported.',
    risk: 'medium',
  },
  {
    scope: 'full_access',
    title: 'Full Companion access',
    description: 'Authorize all CraftSite Companion read, write, create, AI build, version, and publish actions.',
    risk: 'high',
  },
];

export const ALL_COMPANION_SCOPES = new Set<CompanionScope>(
  COMPANION_SCOPE_CATALOG.map((item) => item.scope)
);

export type PermissionPresetId =
  | 'read_only'
  | 'create_projects'
  | 'edit_projects'
  | 'publish_websites'
  | 'full_access';

export const PERMISSION_PRESETS: Array<{
  id: PermissionPresetId;
  label: string;
  description: string;
  scopes: CompanionScope[];
}> = [
  {
    id: 'read_only',
    label: 'Read only',
    description: 'Inspect account, projects, and source files without making modifications.',
    scopes: ['account:read', 'projects:read', 'files:read'],
  },
  {
    id: 'create_projects',
    label: 'Create projects',
    description: 'Read existing work, create new websites, and write initial project files.',
    scopes: ['account:read', 'projects:read', 'projects:create', 'files:read', 'files:write'],
  },
  {
    id: 'edit_projects',
    label: 'Edit projects',
    description: 'Full file CRUD, folders, AI generation, and version management (no live publishing).',
    scopes: [
      'account:read',
      'projects:read',
      'files:read',
      'files:write',
      'files:delete',
      'projects:manage',
    ],
  },
  {
    id: 'publish_websites',
    label: 'Publish websites',
    description: 'Inspect projects and publish or update live CraftSite URLs.',
    scopes: ['account:read', 'projects:read', 'files:read', 'projects:publish'],
  },
  {
    id: 'full_access',
    label: 'Full access',
    description: 'Grant all Companion permissions including creation, editing, AI generation, and publishing.',
    scopes: ['full_access'],
  },
];

export interface CompanionClientDescriptor {
  clientId: string;
  name: string;
  vendor: string;
  description: string;
  trustedFirstPartyHint: boolean;
}

export interface CompanionGrantRecord {
  grantId: string;
  uid: string;
  userEmail: string;
  userName: string;
  clientId: string;
  clientName: string;
  redirectUri: string;
  scopes: CompanionScope[];
  status: 'active' | 'revoked' | 'expired';
  accessTokenHash: string | null;
  refreshTokenHash: string | null;
  grantedAt: number;
  accessExpiresAt: number;
  refreshExpiresAt: number;
  lastUsedAt: number | null;
  revokedAt?: number | null;
  revokeReason?: string | null;
}

export interface CompanionAuditEntry {
  id: string;
  grantId?: string;
  clientId?: string;
  clientName?: string;
  action: string;
  category: 'oauth' | 'projects' | 'files' | 'publish' | 'versions' | 'security';
  status: 'success' | 'denied' | 'error';
  method?: string;
  path?: string;
  projectId?: string;
  detail: string;
  ip?: string;
  createdAt: number;
}

export interface OAuthAuthorizationCodeRecord {
  codeHash: string;
  uid: string;
  userEmail: string;
  userName: string;
  grantId: string;
  clientId: string;
  clientName: string;
  redirectUri: string;
  scopes: CompanionScope[];
  codeChallenge?: string;
  codeChallengeMethod?: 'S256';
  fbRefreshToken: string;
  createdAt: number;
  expiresAt: number;
}

export interface CompanionAuthContext {
  uid: string;
  grantId: string;
  clientId: string;
  clientName: string;
  scopes: CompanionScope[];
  fbIdToken: string;
  grant: CompanionGrantRecord;
}
