import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  ALL_COMPANION_SCOPES,
  type CompanionClientDescriptor,
  type CompanionScope,
} from './types.ts';

const DEFAULT_FALLBACK_SCOPES: CompanionScope[] = [
  'account:read',
  'projects:read',
  'files:read',
];

const KNOWN_CLIENTS: Record<string, CompanionClientDescriptor> = {
  chatgpt: {
    clientId: 'chatgpt',
    name: 'ChatGPT (Custom GPT Actions)',
    vendor: 'OpenAI',
    description: 'Authorizes a ChatGPT agent to read, generate, edit, and publish your CraftSite websites.',
    trustedFirstPartyHint: true,
  },
  'chatgpt-companion': {
    clientId: 'chatgpt-companion',
    name: 'ChatGPT CraftSite Companion',
    vendor: 'OpenAI',
    description: 'Official CraftSite Companion integration for ChatGPT Custom GPT Actions and connectors.',
    trustedFirstPartyHint: true,
  },
  'openai-connector': {
    clientId: 'openai-connector',
    name: 'OpenAI MCP / Agent Connector',
    vendor: 'OpenAI',
    description: 'External AI agent connector authenticated via OAuth 2.0 + PKCE.',
    trustedFirstPartyHint: true,
  },
};

export function resolveClientDescriptor(
  clientIdRaw: string,
  clientNameOverride?: string
): CompanionClientDescriptor {
  const clientId = (clientIdRaw || '').trim().slice(0, 120) || 'external-ai-agent';
  const known = KNOWN_CLIENTS[clientId.toLowerCase()];
  if (known) {
    return {
      ...known,
      clientId,
      name: clientNameOverride?.trim()
        ? clientNameOverride.trim().slice(0, 80)
        : known.name,
    };
  }
  const cleanName = (clientNameOverride || '').trim().slice(0, 80);
  const formattedId = clientId.replace(/[_-]+/g, ' ').trim();
  return {
    clientId,
    name: cleanName || (formattedId ? `AI Agent (${formattedId})` : 'External AI Agent'),
    vendor: 'Third-Party AI Integration',
    description: 'Requests OAuth 2.0 access to interact with your authorized CraftSite account.',
    trustedFirstPartyHint: false,
  };
}

let cachedEncryptionKey: Buffer | null = null;

export function getCompanionEncryptionKey(projectRoot = process.cwd()): Buffer {
  if (cachedEncryptionKey) return cachedEncryptionKey;
  const envSecret = (
    process.env.COMPANION_SESSION_SECRET ||
    process.env.OAUTH_SESSION_SECRET ||
    ''
  ).trim();
  if (envSecret) {
    cachedEncryptionKey = crypto.createHash('sha256').update(envSecret).digest();
    return cachedEncryptionKey;
  }

  const keyFile = path.resolve(projectRoot, '.companion-vault.key');
  try {
    if (fs.existsSync(keyFile)) {
      const hex = fs.readFileSync(keyFile, 'utf8').trim();
      if (/^[0-9a-f]{64}$/i.test(hex)) {
        cachedEncryptionKey = Buffer.from(hex, 'hex');
        return cachedEncryptionKey;
      }
    }
    const fresh = crypto.randomBytes(32);
    fs.writeFileSync(keyFile, fresh.toString('hex'), { mode: 0o600 });
    cachedEncryptionKey = fresh;
    return fresh;
  } catch {
    cachedEncryptionKey = crypto.randomBytes(32);
    return cachedEncryptionKey;
  }
}

export function setCompanionEncryptionKeyForTest(secret: string): void {
  cachedEncryptionKey = crypto.createHash('sha256').update(secret).digest();
}

export function sealEncryptedJson(payload: unknown, key = getCompanionEncryptionKey()): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [
    iv.toString('base64url'),
    tag.toString('base64url'),
    encrypted.toString('base64url'),
  ].join('.');
}

export function unsealEncryptedJson<T>(
  sealed: string | undefined | null,
  key = getCompanionEncryptionKey()
): T | null {
  if (!sealed || typeof sealed !== 'string') return null;
  const parts = sealed.split('.');
  if (parts.length !== 3) return null;
  try {
    const iv = Buffer.from(parts[0], 'base64url');
    const tag = Buffer.from(parts[1], 'base64url');
    const encrypted = Buffer.from(parts[2], 'base64url');
    if (iv.length !== 12 || tag.length !== 16 || encrypted.length === 0) {
      return null;
    }
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
    return JSON.parse(decrypted.toString('utf8')) as T;
  } catch {
    return null;
  }
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function sha256Base64Url(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('base64url');
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function generateRandomToken(prefix: string, byteLength = 32): string {
  return `${prefix}_${crypto.randomBytes(byteLength).toString('base64url')}`;
}

export function parseAndValidateScopes(
  rawScopeInput: unknown,
  options: { fallbackIfEmpty?: boolean } = {}
): { valid: boolean; scopes: CompanionScope[]; invalidScopes: string[] } {
  let parts: string[] = [];
  if (Array.isArray(rawScopeInput)) {
    parts = rawScopeInput
      .map((s) => (typeof s === 'string' ? s.trim() : ''))
      .filter(Boolean);
  } else if (typeof rawScopeInput === 'string') {
    parts = rawScopeInput
      .split(/[\s,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  if (parts.length === 0) {
    return options.fallbackIfEmpty !== false
      ? { valid: true, scopes: [...DEFAULT_FALLBACK_SCOPES], invalidScopes: [] }
      : { valid: false, scopes: [], invalidScopes: [] };
  }

  const validSet = new Set<CompanionScope>();
  const invalidScopes: string[] = [];

  for (const token of parts) {
    if (ALL_COMPANION_SCOPES.has(token as CompanionScope)) {
      validSet.add(token as CompanionScope);
    } else {
      invalidScopes.push(token);
    }
  }

  if (validSet.size === 0) {
    return { valid: false, scopes: [], invalidScopes };
  }

  return {
    valid: invalidScopes.length === 0,
    scopes: Array.from(validSet),
    invalidScopes,
  };
}

export function hasRequiredScope(
  grantedScopes: string[] | undefined | null,
  required: CompanionScope
): boolean {
  if (!Array.isArray(grantedScopes) || grantedScopes.length === 0) {
    return false;
  }
  if (grantedScopes.includes('full_access')) {
    return true;
  }
  return grantedScopes.includes(required);
}

function isPrivateOrBlockedHostname(hostname: string): boolean {
  const h = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return true;
  if (h === 'localhost' || h === '127.0.0.1' || h === '::1') return false;
  if (h === '0.0.0.0' || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (/^10\./.test(h)) return true;
  if (/^127\./.test(h)) return true;
  if (/^169\.254\./.test(h)) return true;
  if (/^192\.168\./.test(h)) return true;
  const m172 = h.match(/^172\.(\d+)\./);
  if (m172) {
    const second = Number(m172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  if (/^(fc|fd|fe80):/i.test(h)) return true;
  return false;
}

export function validateOAuthRedirectUri(rawUri: string): {
  valid: boolean;
  normalized?: string;
  error?: string;
} {
  if (!rawUri || typeof rawUri !== 'string') {
    return { valid: false, error: 'redirect_uri is required.' };
  }
  const trimmed = rawUri.trim();
  if (trimmed.length > 2048) {
    return { valid: false, error: 'redirect_uri exceeds maximum allowed length.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: 'redirect_uri must be a valid absolute URL.' };
  }

  if (parsed.hash) {
    return { valid: false, error: 'redirect_uri must not include a URL fragment (#).' };
  }
  if (parsed.username || parsed.password) {
    return { valid: false, error: 'redirect_uri must not embed user credentials.' };
  }

  const host = parsed.hostname.toLowerCase();
  const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '[::1]';

  if (parsed.protocol === 'https:') {
    if (isPrivateOrBlockedHostname(host)) {
      return { valid: false, error: 'redirect_uri cannot target private or internal network hosts.' };
    }
    return { valid: true, normalized: parsed.toString() };
  }

  if (parsed.protocol === 'http:' && isLocal) {
    return { valid: true, normalized: parsed.toString() };
  }

  return {
    valid: false,
    error: 'redirect_uri must use HTTPS (or http://localhost / http://127.0.0.1 for local testing).',
  };
}

export function verifyPkceCodeVerifier(params: {
  codeChallenge?: string;
  codeChallengeMethod?: string;
  codeVerifier?: string;
}): { valid: boolean; error?: string } {
  const { codeChallenge, codeChallengeMethod, codeVerifier } = params;
  if (!codeChallenge) {
    return { valid: true };
  }
  if (!codeVerifier || typeof codeVerifier !== 'string') {
    return { valid: false, error: 'PKCE code_verifier is required for this authorization code.' };
  }
  if (codeVerifier.length < 43 || codeVerifier.length > 128) {
    return { valid: false, error: 'PKCE code_verifier length must be between 43 and 128 characters.' };
  }
  if (!/^[A-Za-z0-9\-._~]+$/.test(codeVerifier)) {
    return { valid: false, error: 'PKCE code_verifier contains invalid characters.' };
  }
  const method = (codeChallengeMethod || 'S256').toUpperCase();
  if (method !== 'S256') {
    return { valid: false, error: 'Only S256 PKCE code_challenge_method is supported.' };
  }
  const computed = sha256Base64Url(codeVerifier);
  if (!timingSafeEqualStr(computed, codeChallenge)) {
    return { valid: false, error: 'PKCE code_verifier verification failed.' };
  }
  return { valid: true };
}

export interface CompanionTokenEnvelope {
  kind: 'access' | 'refresh';
  uid: string;
  grantId: string;
  nonce: string;
  fbRefreshToken: string;
  issuedAt: number;
}

export function createSealedCompanionToken(
  envelope: Omit<CompanionTokenEnvelope, 'nonce' | 'issuedAt'>,
  key = getCompanionEncryptionKey()
): string {
  const prefix = envelope.kind === 'access' ? 'csat_v1' : 'csrt_v1';
  const payload: CompanionTokenEnvelope = {
    ...envelope,
    nonce: crypto.randomBytes(16).toString('base64url'),
    issuedAt: Date.now(),
  };
  return `${prefix}.${sealEncryptedJson(payload, key)}`;
}

export function parseSealedCompanionToken(
  rawToken: string,
  expectedKind?: 'access' | 'refresh',
  key = getCompanionEncryptionKey()
): CompanionTokenEnvelope | null {
  if (!rawToken || typeof rawToken !== 'string') return null;
  const dotIdx = rawToken.indexOf('.');
  if (dotIdx <= 0) return null;
  const prefix = rawToken.slice(0, dotIdx);
  const body = rawToken.slice(dotIdx + 1);
  if (prefix !== 'csat_v1' && prefix !== 'csrt_v1') return null;
  const parsed = unsealEncryptedJson<CompanionTokenEnvelope>(body, key);
  if (!parsed || !parsed.uid || !parsed.grantId || !parsed.fbRefreshToken) {
    return null;
  }
  if (expectedKind && parsed.kind !== expectedKind) {
    return null;
  }
  if (prefix === 'csat_v1' && parsed.kind !== 'access') return null;
  if (prefix === 'csrt_v1' && parsed.kind !== 'refresh') return null;
  return parsed;
}

export class SlidingWindowRateLimiter {
  private buckets = new Map<string, number[]>();
  private maxRequests: number;
  private windowMs: number;
  private lastCleanupAt = Date.now();

  constructor(maxRequests: number, windowMs: number) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
  }

  check(key: string, now = Date.now()): {
    allowed: boolean;
    remaining: number;
    retryAfterSec: number;
  } {
    const cutoff = now - this.windowMs;
    const existing = (this.buckets.get(key) || []).filter((ts) => ts > cutoff);

    if (existing.length >= this.maxRequests) {
      this.buckets.set(key, existing);
      const oldest = existing[0] || now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + this.windowMs - now) / 1000));
      return {
        allowed: false,
        remaining: 0,
        retryAfterSec,
      };
    }

    existing.push(now);
    this.buckets.set(key, existing);

    if (now - this.lastCleanupAt > this.windowMs) {
      this.lastCleanupAt = now;
      for (const [k, list] of this.buckets.entries()) {
        const fresh = list.filter((ts) => ts > cutoff);
        if (fresh.length === 0) {
          this.buckets.delete(k);
        } else {
          this.buckets.set(k, fresh);
        }
      }
    }

    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - existing.length),
      retryAfterSec: 0,
    };
  }
}

export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  displayName: string;
  disabled: boolean;
}

export interface FirebaseAuthGateway {
  verifyIdToken(idToken: string): Promise<VerifiedFirebaseUser>;
  exchangeRefreshToken(refreshToken: string): Promise<{
    idToken: string;
    refreshToken: string;
    uid: string;
    expiresInSec: number;
  }>;
}

export function createFirebaseAuthGateway(apiKey: string): FirebaseAuthGateway {
  const tokenCache = new Map<
    string,
    { idToken: string; refreshToken: string; uid: string; expiresAt: number }
  >();

  return {
    async verifyIdToken(idToken: string): Promise<VerifiedFirebaseUser> {
      if (!idToken || typeof idToken !== 'string') {
        throw new Error('Missing Firebase ID token.');
      }
      const res = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken }),
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        users?: Array<{
          localId?: string;
          email?: string;
          displayName?: string;
          disabled?: boolean;
        }>;
        error?: { message?: string };
      };
      const user = data.users?.[0];
      if (!res.ok || !user?.localId) {
        throw new Error(data.error?.message || 'Invalid or expired Firebase authentication token.');
      }
      return {
        uid: user.localId,
        email: user.email || '',
        displayName: user.displayName || user.email?.split('@')[0] || 'CraftSite User',
        disabled: user.disabled === true,
      };
    },

    async exchangeRefreshToken(refreshToken: string) {
      if (!refreshToken || typeof refreshToken !== 'string') {
        throw new Error('Missing Firebase refresh credential.');
      }
      const cacheKey = sha256Hex(refreshToken);
      const cached = tokenCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now() + 120_000) {
        return {
          idToken: cached.idToken,
          refreshToken: cached.refreshToken,
          uid: cached.uid,
          expiresInSec: Math.round((cached.expiresAt - Date.now()) / 1000),
        };
      }

      const body = new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
      });
      const res = await fetch(
        `https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: body.toString(),
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        id_token?: string;
        refresh_token?: string;
        user_id?: string;
        expires_in?: string;
        error?: { message?: string };
      };

      if (!res.ok || !data.id_token || !data.user_id) {
        tokenCache.delete(cacheKey);
        throw new Error(data.error?.message || 'Unable to refresh Firebase session.');
      }

      const expiresInSec = Number(data.expires_in || '3600') || 3600;
      const entry = {
        idToken: data.id_token,
        refreshToken: data.refresh_token || refreshToken,
        uid: data.user_id,
        expiresAt: Date.now() + expiresInSec * 1000,
      };
      tokenCache.set(cacheKey, entry);
      if (entry.refreshToken !== refreshToken) {
        tokenCache.set(sha256Hex(entry.refreshToken), entry);
      }

      return {
        idToken: entry.idToken,
        refreshToken: entry.refreshToken,
        uid: entry.uid,
        expiresInSec,
      };
    },
  };
}
