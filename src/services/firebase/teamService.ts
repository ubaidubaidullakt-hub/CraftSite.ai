import {
  equalTo,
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
import type {
  CollaboratorRole,
  ProjectAccessLink,
  ProjectAccessRequest,
  ProjectActivityEntry,
  ProjectCollaborator,
  ProjectInvitation,
  ProjectSummary,
  SharedProjectRef,
  SubscriptionPlan,
  UserSubscription,
} from '../../types/craftsite';
import {
  canUseTeamCollaboration,
  coerceCollaboratorRole,
  encodeEmailRtdbKey,
  isInvitationActionable,
  mergeAndSortProjectAccessLinks,
  mergeAndSortProjectInvitations,
  mergeIncomingInvitations,
  normalizeEmailAddress,
  validateTeamMemberQuota,
} from '../../utils/teamAccess';
import { getPlansMap, getUserSubscription, pushNotification } from './rtdbService';

async function safeGetMap<T>(reference: ReturnType<typeof ref> | ReturnType<typeof query>): Promise<Record<string, T> | null> {
  try {
    const snap = await get(reference);
    if (!snap.exists()) return {};
    const val = snap.val();
    return val && typeof val === 'object' ? (val as Record<string, T>) : {};
  } catch {
    return null;
  }
}

export async function syncUserEmailLookupIndex(params: {
  uid: string;
  email: string;
  name: string;
}): Promise<void> {
  const email = normalizeEmailAddress(params.email);
  if (!email) return;
  const emailKey = encodeEmailRtdbKey(email);
  await set(ref(db, `userEmailIndex/${emailKey}`), {
    uid: params.uid,
    email,
    name: params.name.trim() || email.split('@')[0],
    updatedAt: Date.now(),
  }).catch(() => {});
}

export async function lookupUserByEmail(email: string): Promise<{
  uid: string;
  email: string;
  name: string;
} | null> {
  const emailKey = encodeEmailRtdbKey(email);
  const snap = await get(ref(db, `userEmailIndex/${emailKey}`));
  if (!snap.exists()) return null;
  const val = snap.val() as { uid?: string; email?: string; name?: string };
  if (!val?.uid || !val?.email) return null;
  return {
    uid: val.uid,
    email: val.email,
    name: val.name || val.email.split('@')[0],
  };
}

async function assertUserHasPremiumCollaboration(
  uid: string,
  roleLabel = 'Account'
): Promise<{ sub: UserSubscription; premiumPlan: SubscriptionPlan }> {
  const [sub, plans] = await Promise.all([getUserSubscription(uid), getPlansMap()]);
  const premiumPlan = plans.premium;
  const check = canUseTeamCollaboration({ subscription: sub, premiumPlan });
  if (!check.allowed) {
    throw new Error(`${roleLabel}: ${check.reason}`);
  }
  return { sub, premiumPlan };
}

export async function appendProjectActivity(params: {
  ownerUid: string;
  projectId: string;
  actorUid: string;
  actorName: string;
  actorEmail: string;
  action: string;
  category: 'team' | 'file' | 'ai' | 'publish';
  detail: string;
}): Promise<void> {
  const entryRef = push(ref(db, `projectActivity/${params.ownerUid}/${params.projectId}`));
  const entry: ProjectActivityEntry = {
    id: entryRef.key || String(Date.now()),
    projectId: params.projectId,
    actorUid: params.actorUid,
    actorName: params.actorName,
    actorEmail: params.actorEmail,
    action: params.action,
    category: params.category,
    detail: params.detail,
    createdAt: Date.now(),
  };
  await set(entryRef, entry).catch(() => {});
}

export async function listProjectActivity(
  ownerUid: string,
  projectId: string
): Promise<ProjectActivityEntry[]> {
  const snap = await get(ref(db, `projectActivity/${ownerUid}/${projectId}`));
  if (!snap.exists()) return [];
  const val = snap.val() as Record<string, ProjectActivityEntry>;
  return Object.values(val)
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    .slice(0, 60);
}

export async function listProjectCollaborators(
  ownerUid: string,
  projectId: string
): Promise<ProjectCollaborator[]> {
  const snap = await get(ref(db, `projectCollaborators/${ownerUid}/${projectId}`));
  if (!snap.exists()) return [];
  const val = snap.val() as Record<string, ProjectCollaborator>;
  return Object.values(val).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
}

export async function getCollaboratorRecord(
  ownerUid: string,
  projectId: string,
  memberUid: string
): Promise<ProjectCollaborator | null> {
  const snap = await get(
    ref(db, `projectCollaborators/${ownerUid}/${projectId}/${memberUid}`)
  );
  if (!snap.exists()) return null;
  return snap.val() as ProjectCollaborator;
}

export async function listSharedProjectsForUser(
  memberUid: string
): Promise<SharedProjectRef[]> {
  const snap = await get(ref(db, `sharedProjectsIndex/${memberUid}`));
  if (!snap.exists()) return [];
  const val = snap.val() as Record<string, SharedProjectRef>;
  return Object.values(val).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export async function listProjectInvitationsByOwner(params: {
  ownerUid: string;
  projectId: string;
}): Promise<ProjectInvitation[]> {
  const [ownerMap, indexedMap] = await Promise.all([
    safeGetMap<ProjectInvitation>(
      ref(db, `projectOwnerInvitations/${params.ownerUid}/${params.projectId}`)
    ),
    safeGetMap<ProjectInvitation>(
      query(ref(db, 'projectInvitations'), orderByChild('ownerUid'), equalTo(params.ownerUid))
    ),
  ]);

  let fallbackMap: Record<string, ProjectInvitation> | null = null;
  if (indexedMap === null) {
    fallbackMap = await safeGetMap<ProjectInvitation>(ref(db, 'projectInvitations'));
  }

  return mergeAndSortProjectInvitations([ownerMap, indexedMap, fallbackMap], {
    ownerUid: params.ownerUid,
    projectId: params.projectId,
  });
}

export async function listIncomingInvitationsForUser(params: {
  email: string;
  uid: string;
}): Promise<ProjectInvitation[]> {
  const emailKey = encodeEmailRtdbKey(params.email);
  const [incomingMap, indexedEmailMap] = await Promise.all([
    emailKey
      ? safeGetMap<ProjectInvitation>(ref(db, `userIncomingInvitations/${emailKey}`))
      : Promise.resolve({}),
    emailKey
      ? safeGetMap<ProjectInvitation>(
          query(ref(db, 'projectInvitations'), orderByChild('invitedEmailKey'), equalTo(emailKey))
        )
      : Promise.resolve({}),
  ]);

  let fallbackMap: Record<string, ProjectInvitation> | null = null;
  if (indexedEmailMap === null) {
    fallbackMap = await safeGetMap<ProjectInvitation>(ref(db, 'projectInvitations'));
  }

  return mergeIncomingInvitations([incomingMap, indexedEmailMap, fallbackMap], {
    email: params.email,
    uid: params.uid,
  });
}

export async function sendProjectInvitation(params: {
  ownerUid: string;
  ownerEmail: string;
  ownerName: string;
  project: ProjectSummary;
  invitedEmail: string;
  role: CollaboratorRole;
  expiresInDays?: number;
}): Promise<ProjectInvitation> {
  const { premiumPlan } = await assertUserHasPremiumCollaboration(
    params.ownerUid,
    'Project owner'
  );

  const normalizedInviteEmail = normalizeEmailAddress(params.invitedEmail);
  if (!normalizedInviteEmail || !normalizedInviteEmail.includes('@')) {
    throw new Error('Enter a valid collaborator email address.');
  }
  if (normalizedInviteEmail === normalizeEmailAddress(params.ownerEmail)) {
    throw new Error('You are already the owner of this project.');
  }

  const [existingCollabs, existingInvites, targetAccount] = await Promise.all([
    listProjectCollaborators(params.ownerUid, params.project.id),
    listProjectInvitationsByOwner({ ownerUid: params.ownerUid, projectId: params.project.id }),
    lookupUserByEmail(normalizedInviteEmail).catch(() => null),
  ]);

  if (existingCollabs.some((c) => normalizeEmailAddress(c.email) === normalizedInviteEmail)) {
    throw new Error(`${normalizedInviteEmail} is already a collaborator on this project.`);
  }

  const pendingInvites = existingInvites.filter(
    (inv) => inv.status === 'pending' && (!inv.expiresAt || inv.expiresAt >= Date.now())
  );
  const memberQuota = validateTeamMemberQuota({
    currentCollaboratorCount: existingCollabs.length,
    pendingInvitationCount: pendingInvites.length,
    premiumPlan,
    kind: 'collaborator',
  });
  if (!memberQuota.allowed) {
    throw new Error(memberQuota.reason);
  }
  const inviteQuota = validateTeamMemberQuota({
    currentCollaboratorCount: existingCollabs.length,
    pendingInvitationCount: pendingInvites.length,
    premiumPlan,
    kind: 'invitation',
  });
  if (!inviteQuota.allowed) {
    throw new Error(inviteQuota.reason);
  }

  if (targetAccount) {
    const targetSub = await getUserSubscription(targetAccount.uid);
    const targetCheck = canUseTeamCollaboration({ subscription: targetSub, premiumPlan });
    if (!targetCheck.allowed) {
      throw new Error(
        `Cannot collaborate with ${normalizedInviteEmail}: target user does not have an active Premium subscription. Team collaboration is strictly Premium-only.`
      );
    }
  }

  const now = Date.now();
  const expiresAt = now + Math.max(1, params.expiresInDays || 7) * 24 * 60 * 60 * 1000;
  const invRef = push(ref(db, 'projectInvitations'));
  const invitation: ProjectInvitation = {
    id: invRef.key || `inv_${now}`,
    ownerUid: params.ownerUid,
    projectId: params.project.id,
    projectName: params.project.name,
    ownerEmail: params.ownerEmail,
    ownerName: params.ownerName,
    invitedEmail: normalizedInviteEmail,
    invitedEmailKey: encodeEmailRtdbKey(normalizedInviteEmail),
    invitedUid: targetAccount?.uid || null,
    role: coerceCollaboratorRole(params.role),
    status: 'pending',
    expiresAt,
    createdAt: now,
    updatedAt: now,
  };

  await set(invRef, invitation);
  await Promise.all([
    set(
      ref(db, `projectOwnerInvitations/${params.ownerUid}/${params.project.id}/${invitation.id}`),
      invitation
    ).catch(() => {}),
    set(
      ref(db, `userIncomingInvitations/${invitation.invitedEmailKey}/${invitation.id}`),
      invitation
    ).catch(() => {}),
  ]);

  if (targetAccount?.uid) {
    await pushNotification(targetAccount.uid, {
      title: `Team Invitation: ${params.project.name}`,
      message: `${params.ownerName} invited you as ${invitation.role} on "${params.project.name}".`,
      type: 'team',
      projectId: params.project.id,
      projectName: params.project.name,
    }).catch(() => {});
  }

  await appendProjectActivity({
    ownerUid: params.ownerUid,
    projectId: params.project.id,
    actorUid: params.ownerUid,
    actorName: params.ownerName,
    actorEmail: params.ownerEmail,
    action: 'Sent team invitation',
    category: 'team',
    detail: `Invited ${normalizedInviteEmail} (${invitation.role})`,
  });

  return invitation;
}

export async function revokeProjectInvitation(params: {
  invitationId: string;
  ownerUid: string;
  actorName: string;
  actorEmail: string;
}): Promise<void> {
  const invRef = ref(db, `projectInvitations/${params.invitationId}`);
  const snap = await get(invRef);
  if (!snap.exists()) return;
  const inv = snap.val() as ProjectInvitation;
  if (inv.ownerUid !== params.ownerUid) {
    throw new Error('Only the project owner can revoke invitations.');
  }
  const updatedAt = Date.now();
  await update(invRef, { status: 'revoked', updatedAt });
  const emailKey = inv.invitedEmailKey || encodeEmailRtdbKey(inv.invitedEmail || '');
  await Promise.all([
    update(ref(db, `projectOwnerInvitations/${params.ownerUid}/${inv.projectId}/${inv.id}`), {
      status: 'revoked',
      updatedAt,
    }).catch(() => {}),
    emailKey
      ? update(ref(db, `userIncomingInvitations/${emailKey}/${inv.id}`), {
          status: 'revoked',
          updatedAt,
        }).catch(() => {})
      : Promise.resolve(),
  ]);
  await appendProjectActivity({
    ownerUid: params.ownerUid,
    projectId: inv.projectId,
    actorUid: params.ownerUid,
    actorName: params.actorName,
    actorEmail: params.actorEmail,
    action: 'Revoked invitation',
    category: 'team',
    detail: `Revoked invitation for ${inv.invitedEmail}`,
  });
}

export async function getProjectInvitationById(
  invitationId: string
): Promise<ProjectInvitation | null> {
  const snap = await get(ref(db, `projectInvitations/${invitationId}`));
  if (!snap.exists()) return null;
  return snap.val() as ProjectInvitation;
}

export async function respondToProjectInvitation(params: {
  invitationId: string;
  accept: boolean;
  user: { uid: string; email: string; name: string };
}): Promise<ProjectInvitation> {
  const invRef = ref(db, `projectInvitations/${params.invitationId}`);
  const snap = await get(invRef);
  if (!snap.exists()) {
    throw new Error('Invitation was not found or was removed.');
  }
  const inv = snap.val() as ProjectInvitation;

  if (normalizeEmailAddress(inv.invitedEmail) !== normalizeEmailAddress(params.user.email)) {
    throw new Error(`This invitation was issued to ${inv.invitedEmail}.`);
  }

  const actionable = isInvitationActionable(inv);
  if (!actionable.valid) {
    throw new Error(actionable.reason || 'Invitation is no longer valid.');
  }

  const { premiumPlan } = await assertUserHasPremiumCollaboration(
    params.user.uid,
    'Your account'
  );

  if (!params.accept) {
    const rejectedAt = Date.now();
    await update(invRef, {
      status: 'rejected',
      invitedUid: params.user.uid,
      updatedAt: rejectedAt,
    });
    const emailKey = inv.invitedEmailKey || encodeEmailRtdbKey(inv.invitedEmail || '');
    await Promise.all([
      update(ref(db, `projectOwnerInvitations/${inv.ownerUid}/${inv.projectId}/${inv.id}`), {
        status: 'rejected',
        invitedUid: params.user.uid,
        updatedAt: rejectedAt,
      }).catch(() => {}),
      emailKey
        ? update(ref(db, `userIncomingInvitations/${emailKey}/${inv.id}`), {
            status: 'rejected',
            invitedUid: params.user.uid,
            updatedAt: rejectedAt,
          }).catch(() => {})
        : Promise.resolve(),
    ]);
    return { ...inv, status: 'rejected', invitedUid: params.user.uid, updatedAt: rejectedAt };
  }

  await assertUserHasPremiumCollaboration(inv.ownerUid, 'Project owner');

  const existingCollabs = await listProjectCollaborators(inv.ownerUid, inv.projectId);
  const quotaCheck = validateTeamMemberQuota({
    currentCollaboratorCount: existingCollabs.length,
    pendingInvitationCount: 0,
    premiumPlan,
    kind: 'collaborator',
  });
  if (!quotaCheck.allowed) {
    throw new Error(quotaCheck.reason);
  }

  const now = Date.now();
  const collab: ProjectCollaborator = {
    uid: params.user.uid,
    email: params.user.email,
    name: params.user.name,
    role: inv.role,
    addedByUid: inv.ownerUid,
    createdAt: now,
    updatedAt: now,
  };
  const sharedRef: SharedProjectRef = {
    id: `${inv.ownerUid}__${inv.projectId}`,
    ownerUid: inv.ownerUid,
    ownerEmail: inv.ownerEmail,
    ownerName: inv.ownerName,
    projectId: inv.projectId,
    projectName: inv.projectName,
    role: inv.role,
    joinedAt: now,
    updatedAt: now,
  };

  await set(ref(db, `projectCollaborators/${inv.ownerUid}/${inv.projectId}/${params.user.uid}`), collab);
  await set(ref(db, `sharedProjectsIndex/${params.user.uid}/${sharedRef.id}`), sharedRef);
  await update(invRef, {
    status: 'accepted',
    invitedUid: params.user.uid,
    updatedAt: now,
  });
  const emailKey = inv.invitedEmailKey || encodeEmailRtdbKey(inv.invitedEmail || '');
  await Promise.all([
    update(ref(db, `projectOwnerInvitations/${inv.ownerUid}/${inv.projectId}/${inv.id}`), {
      status: 'accepted',
      invitedUid: params.user.uid,
      updatedAt: now,
    }).catch(() => {}),
    emailKey
      ? update(ref(db, `userIncomingInvitations/${emailKey}/${inv.id}`), {
          status: 'accepted',
          invitedUid: params.user.uid,
          updatedAt: now,
        }).catch(() => {})
      : Promise.resolve(),
  ]);

  await pushNotification(inv.ownerUid, {
    title: 'Team Invitation Accepted',
    message: `${params.user.name} (${params.user.email}) joined "${inv.projectName}" as ${inv.role}.`,
    type: 'team',
    projectId: inv.projectId,
    projectName: inv.projectName,
  }).catch(() => {});

  await appendProjectActivity({
    ownerUid: inv.ownerUid,
    projectId: inv.projectId,
    actorUid: params.user.uid,
    actorName: params.user.name,
    actorEmail: params.user.email,
    action: 'Joined project team',
    category: 'team',
    detail: `${params.user.email} accepted invitation as ${inv.role}`,
  });

  return { ...inv, status: 'accepted', invitedUid: params.user.uid, updatedAt: now };
}

export async function updateCollaboratorRole(params: {
  ownerUid: string;
  projectId: string;
  memberUid: string;
  role: CollaboratorRole;
  actorName: string;
  actorEmail: string;
}): Promise<void> {
  await assertUserHasPremiumCollaboration(params.ownerUid, 'Project owner');
  const now = Date.now();
  const role = coerceCollaboratorRole(params.role);
  await update(ref(db, `projectCollaborators/${params.ownerUid}/${params.projectId}/${params.memberUid}`), {
    role,
    updatedAt: now,
  });
  await update(ref(db, `sharedProjectsIndex/${params.memberUid}/${params.ownerUid}__${params.projectId}`), {
    role,
    updatedAt: now,
  }).catch(() => {});
  await appendProjectActivity({
    ownerUid: params.ownerUid,
    projectId: params.projectId,
    actorUid: params.ownerUid,
    actorName: params.actorName,
    actorEmail: params.actorEmail,
    action: 'Updated collaborator role',
    category: 'team',
    detail: `Changed member role to ${role}`,
  });
}

export async function removeCollaborator(params: {
  ownerUid: string;
  projectId: string;
  memberUid: string;
  memberEmail?: string;
  actorUid: string;
  actorName: string;
  actorEmail: string;
}): Promise<void> {
  await remove(ref(db, `projectCollaborators/${params.ownerUid}/${params.projectId}/${params.memberUid}`));
  await Promise.all([
    remove(ref(db, `sharedProjectsIndex/${params.memberUid}/${params.ownerUid}__${params.projectId}`)).catch(
      () => {}
    ),
    remove(ref(db, `sharedProjectsIndex/${params.memberUid}/${params.projectId}`)).catch(
      () => {}
    ),
  ]);
  await appendProjectActivity({
    ownerUid: params.ownerUid,
    projectId: params.projectId,
    actorUid: params.actorUid,
    actorName: params.actorName,
    actorEmail: params.actorEmail,
    action: params.actorUid === params.memberUid ? 'Left project team' : 'Removed collaborator',
    category: 'team',
    detail: `Removed ${params.memberEmail || params.memberUid} from project`,
  });
}

// ---------------------------------------------------------------------------
// Shareable Access-Request Links (Premium-only)
// ---------------------------------------------------------------------------

export async function listProjectAccessLinks(params: {
  ownerUid: string;
  projectId: string;
}): Promise<ProjectAccessLink[]> {
  const [ownerLinksMap, indexedMap] = await Promise.all([
    safeGetMap<ProjectAccessLink>(
      ref(db, `projectOwnerAccessLinks/${params.ownerUid}/${params.projectId}`)
    ),
    safeGetMap<ProjectAccessLink>(
      query(ref(db, 'projectAccessLinks'), orderByChild('ownerUid'), equalTo(params.ownerUid))
    ),
  ]);

  let fallbackMap: Record<string, ProjectAccessLink> | null = null;
  if (indexedMap === null) {
    fallbackMap = await safeGetMap<ProjectAccessLink>(ref(db, 'projectAccessLinks'));
  }

  return mergeAndSortProjectAccessLinks([ownerLinksMap, indexedMap, fallbackMap], {
    ownerUid: params.ownerUid,
    projectId: params.projectId,
  });
}

export async function createProjectAccessLink(params: {
  ownerUid: string;
  ownerName: string;
  project: ProjectSummary;
  defaultRole: CollaboratorRole;
  expiresInDays?: number | null;
}): Promise<ProjectAccessLink> {
  await assertUserHasPremiumCollaboration(params.ownerUid, 'Project owner');
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const token = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  const now = Date.now();
  const link: ProjectAccessLink = {
    token,
    ownerUid: params.ownerUid,
    projectId: params.project.id,
    projectName: params.project.name,
    ownerName: params.ownerName,
    defaultRole: coerceCollaboratorRole(params.defaultRole),
    enabled: true,
    expiresAt: params.expiresInDays ? now + params.expiresInDays * 24 * 60 * 60 * 1000 : null,
    createdAt: now,
    updatedAt: now,
  };
  await set(ref(db, `projectAccessLinks/${token}`), link);
  await set(
    ref(db, `projectOwnerAccessLinks/${params.ownerUid}/${params.project.id}/${token}`),
    link
  ).catch(() => {});
  return link;
}

export async function toggleProjectAccessLink(params: {
  token: string;
  enabled: boolean;
  ownerUid?: string;
  projectId?: string;
}): Promise<void> {
  const updatedAt = Date.now();
  await update(ref(db, `projectAccessLinks/${params.token}`), {
    enabled: params.enabled,
    updatedAt,
  });
  let ownerUid = params.ownerUid;
  let projectId = params.projectId;
  if (!ownerUid || !projectId) {
    const existing = await getProjectAccessLink(params.token).catch(() => null);
    ownerUid = existing?.ownerUid;
    projectId = existing?.projectId;
  }
  if (ownerUid && projectId) {
    await update(ref(db, `projectOwnerAccessLinks/${ownerUid}/${projectId}/${params.token}`), {
      enabled: params.enabled,
      updatedAt,
    }).catch(() => {});
  }
}

export async function getProjectAccessLink(token: string): Promise<ProjectAccessLink | null> {
  const snap = await get(ref(db, `projectAccessLinks/${token}`));
  if (!snap.exists()) return null;
  return snap.val() as ProjectAccessLink;
}

export async function submitAccessRequest(params: {
  token: string;
  requester: { uid: string; email: string; name: string };
  requestedRole?: CollaboratorRole;
  message?: string;
}): Promise<ProjectAccessRequest> {
  const link = await getProjectAccessLink(params.token);
  if (!link || !link.enabled) {
    throw new Error('This shareable access link is disabled or does not exist.');
  }
  if (link.expiresAt && link.expiresAt < Date.now()) {
    throw new Error('This shareable access link has expired.');
  }
  if (link.ownerUid === params.requester.uid) {
    throw new Error('You already own this project.');
  }

  await assertUserHasPremiumCollaboration(params.requester.uid, 'Your account');
  await assertUserHasPremiumCollaboration(link.ownerUid, 'Project owner');

  const reqRef = push(ref(db, `projectAccessRequests/${link.ownerUid}/${link.projectId}`));
  const record: ProjectAccessRequest = {
    id: reqRef.key || `req_${Date.now()}`,
    token: params.token,
    ownerUid: link.ownerUid,
    projectId: link.projectId,
    requesterUid: params.requester.uid,
    requesterEmail: params.requester.email,
    requesterName: params.requester.name,
    requestedRole: coerceCollaboratorRole(params.requestedRole || link.defaultRole),
    message: params.message?.trim().slice(0, 300) || '',
    status: 'pending',
    createdAt: Date.now(),
  };

  await set(reqRef, record);
  await pushNotification(link.ownerUid, {
    title: `Access Request: ${link.projectName}`,
    message: `${params.requester.name} requested ${record.requestedRole} access to "${link.projectName}".`,
    type: 'team',
    projectId: link.projectId,
    projectName: link.projectName,
  }).catch(() => {});

  return record;
}

export async function listProjectAccessRequests(params: {
  ownerUid: string;
  projectId: string;
}): Promise<ProjectAccessRequest[]> {
  const snap = await get(
    ref(db, `projectAccessRequests/${params.ownerUid}/${params.projectId}`)
  );
  if (!snap.exists()) return [];
  const val = snap.val() as Record<string, ProjectAccessRequest>;
  return Object.values(val).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

export async function reviewAccessRequest(params: {
  request: ProjectAccessRequest;
  approve: boolean;
  assignedRole?: CollaboratorRole;
  project: ProjectSummary;
  owner: { uid: string; email: string; name: string };
}): Promise<void> {
  const { request, project, owner } = params;
  const reqRef = ref(db, `projectAccessRequests/${owner.uid}/${project.id}/${request.id}`);
  if (!params.approve) {
    await update(reqRef, {
      status: 'rejected',
      reviewedAt: Date.now(),
      reviewedByUid: owner.uid,
    });
    return;
  }

  const { premiumPlan } = await assertUserHasPremiumCollaboration(owner.uid, 'Project owner');
  await assertUserHasPremiumCollaboration(request.requesterUid, 'Requester account');

  const existingCollabs = await listProjectCollaborators(owner.uid, project.id);
  const quotaCheck = validateTeamMemberQuota({
    currentCollaboratorCount: existingCollabs.length,
    pendingInvitationCount: 0,
    premiumPlan,
    kind: 'collaborator',
  });
  if (!quotaCheck.allowed) {
    throw new Error(quotaCheck.reason);
  }

  const role = coerceCollaboratorRole(params.assignedRole || request.requestedRole);
  const now = Date.now();
  const collab: ProjectCollaborator = {
    uid: request.requesterUid,
    email: request.requesterEmail,
    name: request.requesterName,
    role,
    addedByUid: owner.uid,
    createdAt: now,
    updatedAt: now,
  };
  const sharedRef: SharedProjectRef = {
    id: `${owner.uid}__${project.id}`,
    ownerUid: owner.uid,
    ownerEmail: owner.email,
    ownerName: owner.name,
    projectId: project.id,
    projectName: project.name,
    role,
    joinedAt: now,
    updatedAt: now,
  };

  await set(ref(db, `projectCollaborators/${owner.uid}/${project.id}/${request.requesterUid}`), collab);
  await set(ref(db, `sharedProjectsIndex/${request.requesterUid}/${sharedRef.id}`), sharedRef);
  await update(reqRef, {
    status: 'approved',
    reviewedAt: now,
    reviewedByUid: owner.uid,
  });

  await pushNotification(request.requesterUid, {
    title: `Access Approved: ${project.name}`,
    message: `${owner.name} approved your ${role} access to "${project.name}".`,
    type: 'team',
    projectId: project.id,
    projectName: project.name,
  }).catch(() => {});

  await appendProjectActivity({
    ownerUid: owner.uid,
    projectId: project.id,
    actorUid: owner.uid,
    actorName: owner.name,
    actorEmail: owner.email,
    action: 'Approved access request',
    category: 'team',
    detail: `Approved ${request.requesterEmail} as ${role}`,
  });
}
