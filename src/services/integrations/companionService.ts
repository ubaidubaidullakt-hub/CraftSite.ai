import { auth } from '../../config/firebase';
import type {
  CompanionAuditEntry,
  CompanionClientDescriptor,
  CompanionGrantRecord,
  CompanionScope,
  PermissionPresetId,
  ScopeDefinition,
} from '../../../server/companion/types';

export interface CompanionClientInfoResponse {
  client: CompanionClientDescriptor;
  redirectValid: boolean;
  redirectError: string | null;
  responseTypeValid: boolean;
  pkceProvided: boolean;
  pkceMethod: string | null;
  requestedScopes: CompanionScope[];
  invalidScopes: string[];
  scopeCatalog: ScopeDefinition[];
  presets: Array<{
    id: PermissionPresetId;
    label: string;
    description: string;
    scopes: CompanionScope[];
  }>;
}

export interface SanitizedCompanionGrant {
  grantId: string;
  uid: string;
  clientId: string;
  clientName: string;
  redirectUri: string;
  scopes: CompanionScope[];
  status: CompanionGrantRecord['status'];
  grantedAt: number;
  accessExpiresAt: number;
  refreshExpiresAt: number;
  lastUsedAt: number | null;
  revokedAt?: number | null;
  revokeReason?: string | null;
}

async function getVerifiedSessionTokens(): Promise<{
  idToken: string;
  refreshToken: string;
}> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('You must be signed in to CraftSite to perform this action.');
  }
  const idToken = await user.getIdToken(true);
  const refreshToken = user.refreshToken || '';
  return { idToken, refreshToken };
}

export async function fetchCompanionClientInfo(
  searchParams: URLSearchParams
): Promise<CompanionClientInfoResponse> {
  const res = await fetch(`/api/oauth/companion/client-info?${searchParams.toString()}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || data.error || 'Unable to inspect OAuth client request.');
  }
  return data as CompanionClientInfoResponse;
}

export async function approveCompanionAuthorization(params: {
  client_id: string;
  client_name?: string;
  redirect_uri: string;
  response_type: string;
  scope: string;
  scopes: CompanionScope[];
  state: string;
  code_challenge?: string;
  code_challenge_method?: string;
}): Promise<{
  ok: boolean;
  code: string;
  grantId: string;
  redirectTo: string;
  expiresInSec: number;
  scopes: CompanionScope[];
}> {
  const { idToken, refreshToken } = await getVerifiedSessionTokens();
  const res = await fetch('/api/oauth/companion/authorize', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
      'x-requested-with': 'CraftSite',
    },
    body: JSON.stringify({
      ...params,
      fb_refresh_token: refreshToken,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || data.error || 'Authorization approval failed.');
  }
  return data;
}

export async function listCompanionGrants(): Promise<SanitizedCompanionGrant[]> {
  const { idToken } = await getVerifiedSessionTokens();
  const res = await fetch('/api/oauth/companion/grants', {
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || data.error || 'Unable to load authorized AI apps.');
  }
  return (data.grants || []) as SanitizedCompanionGrant[];
}

export async function listCompanionAuditLogs(): Promise<CompanionAuditEntry[]> {
  const { idToken } = await getVerifiedSessionTokens();
  const res = await fetch('/api/oauth/companion/audit', {
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || data.error || 'Unable to load Companion activity logs.');
  }
  return (data.logs || []) as CompanionAuditEntry[];
}

export async function revokeCompanionGrant(grantId: string): Promise<void> {
  const { idToken } = await getVerifiedSessionTokens();
  const res = await fetch('/api/oauth/companion/revoke', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
      'x-requested-with': 'CraftSite',
    },
    body: JSON.stringify({ grantId }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || data.error || 'Failed to revoke authorization.');
  }
}
