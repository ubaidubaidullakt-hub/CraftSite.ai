import type {
  CollaboratorRole,
  ProjectAccessLink,
  ProjectCollaborator,
  ProjectInvitation,
  ProjectRole,
  ProjectSummary,
  SubscriptionPlan,
  UserSubscription,
} from '../types/craftsite';

/**
 * Normalizes an email address and encodes it as a Firebase RTDB safe key
 * (lowercase + UTF-8 hex) so email lookups work cleanly without exposing /users lists.
 */
export function normalizeEmailAddress(email: string): string {
  return String(email || '').trim().toLowerCase();
}

export function encodeEmailRtdbKey(email: string): string {
  const normalized = normalizeEmailAddress(email);
  const bytes = new TextEncoder().encode(normalized);
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return `em_${hex}`;
}

export function isPremiumSubscriptionValid(
  sub: UserSubscription | null | undefined,
  now = Date.now()
): boolean {
  if (!sub) return false;
  if (sub.plan !== 'premium' || sub.status !== 'active') return false;
  if (sub.expiresAt !== null && sub.expiresAt !== undefined && sub.expiresAt < now) {
    return false;
  }
  return true;
}

/**
 * Team collaboration & sharing require BOTH:
 * 1) Active Premium subscription for the user
 * 2) Plan features enabled in Admin Subscription Manager (`teamCollaboration` + `projectSharing`)
 */
export function canUseTeamCollaboration(params: {
  subscription: UserSubscription | null | undefined;
  premiumPlan: SubscriptionPlan | null | undefined;
  now?: number;
}): { allowed: boolean; reason?: string } {
  const { subscription, premiumPlan, now = Date.now() } = params;
  if (!isPremiumSubscriptionValid(subscription, now)) {
    return {
      allowed: false,
      reason: 'Team collaboration and project sharing are strictly Premium-only features.',
    };
  }
  if (premiumPlan?.features?.teamCollaboration === false) {
    return {
      allowed: false,
      reason: 'Team collaboration is currently disabled in the Premium plan configuration.',
    };
  }
  if (premiumPlan?.features?.projectSharing === false) {
    return {
      allowed: false,
      reason: 'Project sharing is currently disabled in the Premium plan configuration.',
    };
  }
  return { allowed: true };
}

export function canShareFiles(params: {
  subscription: UserSubscription | null | undefined;
  premiumPlan: SubscriptionPlan | null | undefined;
  now?: number;
}): { allowed: boolean; reason?: string } {
  const base = canUseTeamCollaboration(params);
  if (!base.allowed) return base;
  if (params.premiumPlan?.features?.fileSharing === false) {
    return {
      allowed: false,
      reason: 'File sharing is disabled in the current Premium plan configuration.',
    };
  }
  return { allowed: true };
}

export function canUseIntegrationFeature(params: {
  feature: 'googleDriveIntegration' | 'githubIntegration';
  activePlan: SubscriptionPlan | null | undefined;
}): { allowed: boolean; reason?: string } {
  const flag = params.activePlan?.features?.[params.feature];
  if (flag === false) {
    return {
      allowed: false,
      reason:
        params.feature === 'googleDriveIntegration'
          ? 'Google Drive integration is disabled for your current subscription plan.'
          : 'GitHub integration is disabled for your current subscription plan.',
    };
  }
  return { allowed: true };
}

export function getEffectiveProjectRole(params: {
  currentUid: string | null | undefined;
  project: ProjectSummary | null | undefined;
  collaborator?: ProjectCollaborator | null;
}): ProjectRole {
  const { currentUid, project, collaborator } = params;
  if (!currentUid || !project) return 'none';
  if (project.ownerUid === currentUid) return 'owner';
  if (collaborator && collaborator.uid === currentUid) {
    return collaborator.role === 'editor' ? 'editor' : 'viewer';
  }
  return 'none';
}

export function canEditProjectFiles(role: ProjectRole): boolean {
  return role === 'owner' || role === 'editor';
}

export function canRunAiInProject(role: ProjectRole): boolean {
  return role === 'owner' || role === 'editor';
}

export function canManageTeam(role: ProjectRole): boolean {
  return role === 'owner';
}

export function canPublishProject(
  role: ProjectRole,
  allowEditorsPublish?: boolean
): boolean {
  if (role === 'owner') return true;
  if (role === 'editor' && allowEditorsPublish === true) return true;
  return false;
}

export function isInvitationActionable(
  invite: ProjectInvitation | null | undefined,
  now = Date.now()
): { valid: boolean; reason?: string } {
  if (!invite) {
    return { valid: false, reason: 'Invitation not found.' };
  }
  if (invite.status !== 'pending') {
    return {
      valid: false,
      reason: `This invitation has already been ${invite.status}.`,
    };
  }
  if (invite.expiresAt > 0 && invite.expiresAt < now) {
    return {
      valid: false,
      reason: 'This invitation has expired.',
    };
  }
  return { valid: true };
}

export function validateTeamMemberQuota(params: {
  currentCollaboratorCount: number;
  pendingInvitationCount: number;
  premiumPlan: SubscriptionPlan | null | undefined;
  kind: 'collaborator' | 'invitation';
}): { allowed: boolean; reason?: string } {
  const maxMembers = params.premiumPlan?.limits?.maxTeamMembersPerProject ?? 15;
  const maxPending = params.premiumPlan?.limits?.maxPendingInvitationsPerProject ?? 25;

  if (params.kind === 'collaborator' && params.currentCollaboratorCount >= maxMembers) {
    return {
      allowed: false,
      reason: `Team member limit reached (${params.currentCollaboratorCount}/${maxMembers}).`,
    };
  }
  if (params.kind === 'invitation' && params.pendingInvitationCount >= maxPending) {
    return {
      allowed: false,
      reason: `Pending invitation limit reached (${params.pendingInvitationCount}/${maxPending}).`,
    };
  }
  return { allowed: true };
}

export function coerceCollaboratorRole(raw: unknown): CollaboratorRole {
  return raw === 'editor' ? 'editor' : 'viewer';
}

export function mergeAndSortProjectInvitations(
  sources: Array<Record<string, ProjectInvitation> | null | undefined>,
  filter?: { ownerUid?: string; projectId?: string }
): ProjectInvitation[] {
  const merged = new Map<string, ProjectInvitation>();
  for (const mapObj of sources) {
    if (!mapObj || typeof mapObj !== 'object') continue;
    for (const [key, item] of Object.entries(mapObj)) {
      if (!item || typeof item !== 'object') continue;
      const id = item.id || key;
      if (!id) continue;
      if (filter?.ownerUid && item.ownerUid !== filter.ownerUid) continue;
      if (filter?.projectId && item.projectId !== filter.projectId) continue;
      const normalized = item.id ? item : { ...item, id };
      const existing = merged.get(id);
      if (!existing || (normalized.updatedAt || 0) >= (existing.updatedAt || 0)) {
        merged.set(id, normalized);
      }
    }
  }
  return Array.from(merged.values()).sort(
    (a, b) => (b.createdAt || 0) - (a.createdAt || 0)
  );
}

export function mergeIncomingInvitations(
  sources: Array<Record<string, ProjectInvitation> | null | undefined>,
  params: { email: string; uid?: string | null; now?: number }
): ProjectInvitation[] {
  const now = params.now ?? Date.now();
  const emailNorm = normalizeEmailAddress(params.email);
  const emailKey = emailNorm ? encodeEmailRtdbKey(emailNorm) : '';
  const all = mergeAndSortProjectInvitations(sources);
  return all.filter((inv) => {
    if (inv.status !== 'pending') return false;
    if (inv.expiresAt && inv.expiresAt < now) return false;
    const matchEmail =
      Boolean(emailNorm) &&
      (normalizeEmailAddress(inv.invitedEmail) === emailNorm ||
        inv.invitedEmailKey === emailKey);
    const matchUid = Boolean(params.uid) && inv.invitedUid === params.uid;
    return matchEmail || matchUid;
  });
}

export function mergeAndSortProjectAccessLinks(
  sources: Array<Record<string, ProjectAccessLink> | null | undefined>,
  filter?: { ownerUid?: string; projectId?: string }
): ProjectAccessLink[] {
  const merged = new Map<string, ProjectAccessLink>();
  for (const mapObj of sources) {
    if (!mapObj || typeof mapObj !== 'object') continue;
    for (const [key, item] of Object.entries(mapObj)) {
      if (!item || typeof item !== 'object') continue;
      const token = item.token || key;
      if (!token) continue;
      if (filter?.ownerUid && item.ownerUid !== filter.ownerUid) continue;
      if (filter?.projectId && item.projectId !== filter.projectId) continue;
      const normalized = item.token ? item : { ...item, token };
      const existing = merged.get(token);
      if (!existing || (normalized.updatedAt || 0) >= (existing.updatedAt || 0)) {
        merged.set(token, normalized);
      }
    }
  }
  return Array.from(merged.values()).sort(
    (a, b) => (b.createdAt || 0) - (a.createdAt || 0)
  );
}
