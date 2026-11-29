import express from 'express';
import type { Request, Response } from 'express';
import {
  COMPANION_SCOPE_CATALOG,
  PERMISSION_PRESETS,
  type CompanionAuthContext,
  type CompanionGrantRecord,
  type CompanionScope,
  type OAuthAuthorizationCodeRecord,
} from './types.ts';
import {
  createFirebaseAuthGateway,
  createSealedCompanionToken,
  generateRandomToken,
  hasRequiredScope,
  parseAndValidateScopes,
  parseSealedCompanionToken,
  resolveClientDescriptor,
  sha256Hex,
  SlidingWindowRateLimiter,
  timingSafeEqualStr,
  validateOAuthRedirectUri,
  verifyPkceCodeVerifier,
  type FirebaseAuthGateway,
} from './security.ts';
import {
  CompanionApiError,
  CompanionRtdbBridge,
  createFirebaseRtdbTransport,
  generateRtdbPushId,
} from './rtdbBridge.ts';
import { buildCompanionOpenApiSpec } from './openapi.ts';
import type { FileOperation } from '../../src/types/craftsite.ts';

const DEFAULT_ACCESS_TOKEN_TTL_MS = 60 * 60 * 1000; // 1 hour
const DEFAULT_REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const AUTH_CODE_TTL_MS = 5 * 60 * 1000; // 5 minutes

export interface CompanionRouterDeps {
  firebaseApiKey: string;
  firebaseDatabaseUrl: string;
  resolveAppUrl: (req: Request) => string;
  verifyBrowserMutationOrigin: (req: Request) => boolean;
  authGateway?: FirebaseAuthGateway;
  bridge?: CompanionRtdbBridge;
}

function applyApiCors(res: Response) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
}

function getClientIp(req: Request): string {
  const fwd = req.header('x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim();
  return req.ip || 'unknown';
}

function extractBearerToken(req: Request): string | null {
  const auth = req.header('authorization') || '';
  const match = auth.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

function extractBasicClientCredentials(req: Request): {
  clientId?: string;
  clientSecret?: string;
} {
  const auth = req.header('authorization') || '';
  const match = auth.match(/^Basic\s+(.+)$/i);
  if (!match) return {};
  try {
    const decoded = Buffer.from(match[1].trim(), 'base64').toString('utf8');
    const idx = decoded.indexOf(':');
    if (idx === -1) return { clientId: decoded };
    return {
      clientId: decoded.slice(0, idx),
      clientSecret: decoded.slice(idx + 1),
    };
  } catch {
    return {};
  }
}

function sendCompanionError(res: Response, err: unknown) {
  if (err instanceof CompanionApiError) {
    res.status(err.status).json({
      error: err.code,
      message: err.message,
      ...(err.details ? { details: err.details } : {}),
    });
    return;
  }
  const message = err instanceof Error ? err.message : 'Internal Companion API error.';
  res.status(500).json({ error: 'internal_error', message });
}

export function createCompanionRouter(deps: CompanionRouterDeps): express.Router {
  const router = express.Router();
  const authGateway = deps.authGateway || createFirebaseAuthGateway(deps.firebaseApiKey);
  const bridge =
    deps.bridge ||
    new CompanionRtdbBridge(createFirebaseRtdbTransport(deps.firebaseDatabaseUrl));

  // Single-use short-lived authorization codes (5 min TTL)
  const authCodeStore = new Map<string, OAuthAuthorizationCodeRecord>();
  const oauthRateLimiter = new SlidingWindowRateLimiter(30, 60_000);
  const apiRateLimiter = new SlidingWindowRateLimiter(120, 60_000);

  function pruneExpiredAuthCodes() {
    const now = Date.now();
    for (const [k, rec] of authCodeStore.entries()) {
      if (rec.expiresAt <= now) authCodeStore.delete(k);
    }
  }

  // Middleware for authenticating Bearer Companion tokens on /api/companion/v1/*
  async function authenticateCompanionRequest(
    req: Request,
    res: Response
  ): Promise<CompanionAuthContext | null> {
    const ip = getClientIp(req);
    const token = extractBearerToken(req);
    if (!token) {
      res.setHeader('WWW-Authenticate', 'Bearer realm="CraftSite Companion"');
      res.status(401).json({
        error: 'unauthorized',
        message: 'Missing Authorization: Bearer <access_token> header.',
      });
      return null;
    }

    const envelope = parseSealedCompanionToken(token, 'access');
    if (!envelope) {
      res.setHeader('WWW-Authenticate', 'Bearer error="invalid_token"');
      res.status(401).json({
        error: 'invalid_token',
        message: 'Access token is invalid or malformed.',
      });
      return null;
    }

    const limitCheck = apiRateLimiter.check(`api:${envelope.uid}:${ip}`);
    if (!limitCheck.allowed) {
      res.setHeader('Retry-After', String(limitCheck.retryAfterSec));
      res.status(429).json({
        error: 'rate_limit_exceeded',
        message: 'Too many requests to CraftSite Companion API. Retry shortly.',
      });
      return null;
    }

    let fbIdToken: string;
    try {
      const exchanged = await authGateway.exchangeRefreshToken(envelope.fbRefreshToken);
      if (exchanged.uid !== envelope.uid) {
        throw new Error('User identity mismatch.');
      }
      fbIdToken = exchanged.idToken;
    } catch {
      res.setHeader('WWW-Authenticate', 'Bearer error="invalid_token"');
      res.status(401).json({
        error: 'invalid_token',
        message: 'Companion authorization session could not be verified. Re-authorize the connection.',
      });
      return null;
    }

    const grant = await bridge.getGrant(envelope.uid, envelope.grantId, fbIdToken).catch(() => null);
    if (!grant || grant.status !== 'active') {
      res.setHeader('WWW-Authenticate', 'Bearer error="invalid_token"');
      res.status(401).json({
        error: 'token_revoked',
        message: 'This Companion access grant has been revoked or does not exist.',
      });
      return null;
    }

    const presentedHash = sha256Hex(token);
    if (!grant.accessTokenHash || !timingSafeEqualStr(presentedHash, grant.accessTokenHash)) {
      res.setHeader('WWW-Authenticate', 'Bearer error="invalid_token"');
      res.status(401).json({
        error: 'invalid_token',
        message: 'Access token has expired or been rotated.',
      });
      return null;
    }

    if (Date.now() > grant.accessExpiresAt) {
      res.setHeader('WWW-Authenticate', 'Bearer error="invalid_token"');
      res.status(401).json({
        error: 'token_expired',
        message: 'Access token expired. Use your refresh_token at /api/oauth/companion/token.',
      });
      return null;
    }

    // Best-effort lastUsedAt update (non-blocking)
    void bridge
      .updateGrant(envelope.uid, envelope.grantId, { lastUsedAt: Date.now() }, fbIdToken)
      .catch(() => {});

    return {
      uid: envelope.uid,
      grantId: envelope.grantId,
      clientId: grant.clientId,
      clientName: grant.clientName,
      scopes: grant.scopes,
      fbIdToken,
      grant,
    };
  }

  function requireScope(
    ctx: CompanionAuthContext,
    required: CompanionScope,
    req: Request,
    res: Response
  ): boolean {
    if (hasRequiredScope(ctx.scopes, required)) {
      return true;
    }
    void bridge.appendAuditLog(ctx.uid, ctx.fbIdToken, {
      grantId: ctx.grantId,
      clientId: ctx.clientId,
      clientName: ctx.clientName,
      action: `Blocked ${req.method} ${req.path} (missing scope ${required})`,
      category: 'security',
      status: 'denied',
      method: req.method,
      path: req.path,
      detail: `Granted scopes [${ctx.scopes.join(', ')}] do not include required scope "${required}".`,
      ip: getClientIp(req),
    });
    res.status(403).json({
      error: 'insufficient_scope',
      requiredScope: required,
      grantedScopes: ctx.scopes,
      message: `This action requires the "${required}" permission scope.`,
    });
    return false;
  }

  // -------------------------------------------------------------------------
  // CORS Preflight for OAuth Token / Revoke / Discovery / Companion API
  // -------------------------------------------------------------------------

  router.options(
    [
      '/.well-known/oauth-authorization-server',
      '/.well-known/openapi.json',
      '/openapi.json',
      '/api/companion/v1/*',
      '/api/oauth/companion/token',
      '/api/oauth/companion/revoke',
    ],
    (_req: Request, res: Response) => {
      applyApiCors(res);
      res.status(204).end();
    }
  );

  // -------------------------------------------------------------------------
  // OAuth 2.0 Server Metadata (RFC 8414) & OpenAPI 3.1 Specification
  // -------------------------------------------------------------------------

  router.get('/.well-known/oauth-authorization-server', (req: Request, res: Response) => {
    applyApiCors(res);
    const baseUrl = deps.resolveAppUrl(req);
    res.json({
      issuer: baseUrl,
      authorization_endpoint: `${baseUrl}/oauth/authorize`,
      token_endpoint: `${baseUrl}/api/oauth/companion/token`,
      revocation_endpoint: `${baseUrl}/api/oauth/companion/revoke`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
      scopes_supported: COMPANION_SCOPE_CATALOG.map((s) => s.scope),
      service_documentation: `${baseUrl}/settings/integrations/companion`,
    });
  });

  router.get(
    ['/api/companion/v1/openapi.json', '/openapi.json', '/.well-known/openapi.json'],
    (req: Request, res: Response) => {
      applyApiCors(res);
      const baseUrl = deps.resolveAppUrl(req);
      res.json(buildCompanionOpenApiSpec(baseUrl));
    }
  );

  // -------------------------------------------------------------------------
  // OAuth Consent Client Descriptor (used by /oauth/authorize UI)
  // -------------------------------------------------------------------------

  router.get('/api/oauth/companion/client-info', (req: Request, res: Response) => {
    const clientId = String(req.query.client_id || 'chatgpt-companion');
    const clientName =
      typeof req.query.client_name === 'string' ? req.query.client_name : undefined;
    const redirectUri = String(req.query.redirect_uri || '');
    const rawScope = typeof req.query.scope === 'string' ? req.query.scope : '';
    const responseType = String(req.query.response_type || 'code');
    const codeChallenge =
      typeof req.query.code_challenge === 'string' ? req.query.code_challenge : '';
    const codeChallengeMethod =
      typeof req.query.code_challenge_method === 'string'
        ? req.query.code_challenge_method
        : '';

    const redirectCheck = redirectUri
      ? validateOAuthRedirectUri(redirectUri)
      : { valid: false, error: 'Missing redirect_uri parameter.' };
    const scopeParsed = parseAndValidateScopes(rawScope, { fallbackIfEmpty: true });

    res.json({
      client: resolveClientDescriptor(clientId, clientName),
      redirectValid: redirectCheck.valid,
      redirectError: redirectCheck.error || null,
      responseTypeValid: responseType === 'code',
      pkceProvided: Boolean(codeChallenge),
      pkceMethod: codeChallenge ? codeChallengeMethod || 'S256' : null,
      requestedScopes: scopeParsed.scopes,
      invalidScopes: scopeParsed.invalidScopes,
      scopeCatalog: COMPANION_SCOPE_CATALOG,
      presets: PERMISSION_PRESETS,
    });
  });

  // -------------------------------------------------------------------------
  // OAuth Authorization Decision (Signed-in CraftSite User -> Single-Use Code)
  // -------------------------------------------------------------------------

  router.post('/api/oauth/companion/authorize', async (req: Request, res: Response) => {
    const ip = getClientIp(req);
    const rate = oauthRateLimiter.check(`oauth_auth:${ip}`);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      res.status(429).json({
        error: 'rate_limit_exceeded',
        message: 'Too many authorization attempts. Wait a moment and retry.',
      });
      return;
    }

    if (!deps.verifyBrowserMutationOrigin(req)) {
      res.status(403).json({
        error: 'csrf_rejected',
        message: 'Invalid browser origin for authorization request.',
      });
      return;
    }

    const fbIdToken = extractBearerToken(req);
    if (!fbIdToken) {
      res.status(401).json({
        error: 'unauthorized',
        message: 'Sign in to CraftSite before authorizing a Companion app.',
      });
      return;
    }

    let verifiedUser;
    try {
      verifiedUser = await authGateway.verifyIdToken(fbIdToken);
      if (verifiedUser.disabled) {
        res.status(403).json({
          error: 'account_disabled',
          message: 'This CraftSite account is disabled.',
        });
        return;
      }
    } catch (err) {
      res.status(401).json({
        error: 'invalid_session',
        message: err instanceof Error ? err.message : 'Firebase session could not be verified.',
      });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const clientId = String(body.client_id || '').trim();
    const clientNameRaw = typeof body.client_name === 'string' ? body.client_name : undefined;
    const redirectUriRaw = String(body.redirect_uri || '').trim();
    const responseType = String(body.response_type || 'code').trim();
    const state = typeof body.state === 'string' ? body.state : '';
    const codeChallenge =
      typeof body.code_challenge === 'string' ? body.code_challenge.trim() : undefined;
    const codeChallengeMethodRaw =
      typeof body.code_challenge_method === 'string'
        ? body.code_challenge_method.trim().toUpperCase()
        : undefined;
    const fbRefreshToken =
      typeof body.fb_refresh_token === 'string' ? body.fb_refresh_token.trim() : '';

    if (!clientId) {
      res.status(400).json({ error: 'invalid_request', message: 'client_id is required.' });
      return;
    }
    if (responseType !== 'code') {
      res.status(400).json({
        error: 'unsupported_response_type',
        message: 'Only response_type=code is supported.',
      });
      return;
    }

    const redirectCheck = validateOAuthRedirectUri(redirectUriRaw);
    if (!redirectCheck.valid || !redirectCheck.normalized) {
      res.status(400).json({
        error: 'invalid_redirect_uri',
        message: redirectCheck.error || 'Invalid redirect_uri.',
      });
      return;
    }

    if (codeChallenge && codeChallengeMethodRaw && codeChallengeMethodRaw !== 'S256') {
      res.status(400).json({
        error: 'invalid_request',
        message: 'Only code_challenge_method=S256 is supported.',
      });
      return;
    }

    const scopeResult = parseAndValidateScopes(body.scopes ?? body.scope, {
      fallbackIfEmpty: false,
    });
    if (!scopeResult.valid || scopeResult.scopes.length === 0) {
      res.status(400).json({
        error: 'invalid_scope',
        message:
          scopeResult.invalidScopes.length > 0
            ? `Unsupported scope(s): ${scopeResult.invalidScopes.join(', ')}`
            : 'Select at least one permission scope to authorize.',
      });
      return;
    }

    if (!fbRefreshToken) {
      res.status(400).json({
        error: 'missing_refresh_credential',
        message: 'Active Firebase session refresh token is required to establish an offline OAuth grant.',
      });
      return;
    }

    // Cryptographically verify that fb_refresh_token belongs to the same verified UID
    let activeFbIdToken = fbIdToken;
    let verifiedRefreshToken = fbRefreshToken;
    try {
      const refreshed = await authGateway.exchangeRefreshToken(fbRefreshToken);
      if (refreshed.uid !== verifiedUser.uid) {
        res.status(403).json({
          error: 'identity_mismatch',
          message: 'Session refresh credential does not match the signed-in user.',
        });
        return;
      }
      activeFbIdToken = refreshed.idToken;
      verifiedRefreshToken = refreshed.refreshToken;
    } catch (err) {
      res.status(401).json({
        error: 'invalid_session',
        message:
          err instanceof Error
            ? err.message
            : 'Could not verify refresh credential with Firebase.',
      });
      return;
    }

    pruneExpiredAuthCodes();

    const clientDescriptor = resolveClientDescriptor(clientId, clientNameRaw);
    const grantId = generateRtdbPushId();
    const rawCode = generateRandomToken('csac', 32);
    const codeHash = sha256Hex(rawCode);
    const now = Date.now();

    const pendingGrant: CompanionGrantRecord = {
      grantId,
      uid: verifiedUser.uid,
      userEmail: verifiedUser.email,
      userName: verifiedUser.displayName,
      clientId: clientDescriptor.clientId,
      clientName: clientDescriptor.name,
      redirectUri: redirectCheck.normalized,
      scopes: scopeResult.scopes,
      status: 'active',
      accessTokenHash: null,
      refreshTokenHash: null,
      grantedAt: now,
      accessExpiresAt: now + DEFAULT_ACCESS_TOKEN_TTL_MS,
      refreshExpiresAt: now + DEFAULT_REFRESH_TOKEN_TTL_MS,
      lastUsedAt: null,
    };

    try {
      await bridge.saveGrant(pendingGrant, activeFbIdToken);
      await bridge.appendAuditLog(verifiedUser.uid, activeFbIdToken, {
        grantId,
        clientId: clientDescriptor.clientId,
        clientName: clientDescriptor.name,
        action: 'OAuth Authorization Approved',
        category: 'oauth',
        status: 'success',
        detail: `Approved scopes [${scopeResult.scopes.join(', ')}] for ${clientDescriptor.name}.`,
        ip,
      });
    } catch (err) {
      sendCompanionError(res, err);
      return;
    }

    authCodeStore.set(codeHash, {
      codeHash,
      uid: verifiedUser.uid,
      userEmail: verifiedUser.email,
      userName: verifiedUser.displayName,
      grantId,
      clientId: clientDescriptor.clientId,
      clientName: clientDescriptor.name,
      redirectUri: redirectCheck.normalized,
      scopes: scopeResult.scopes,
      codeChallenge,
      codeChallengeMethod: codeChallenge ? 'S256' : undefined,
      fbRefreshToken: verifiedRefreshToken,
      createdAt: now,
      expiresAt: now + AUTH_CODE_TTL_MS,
    });

    const redirectUrl = new URL(redirectCheck.normalized);
    redirectUrl.searchParams.set('code', rawCode);
    if (state) redirectUrl.searchParams.set('state', state);

    res.status(200).json({
      ok: true,
      code: rawCode,
      grantId,
      redirectTo: redirectUrl.toString(),
      expiresInSec: Math.round(AUTH_CODE_TTL_MS / 1000),
      scopes: scopeResult.scopes,
    });
  });

  // -------------------------------------------------------------------------
  // OAuth 2.0 Token Endpoint (Authorization Code + PKCE & Refresh Token)
  // -------------------------------------------------------------------------

  router.post(
    '/api/oauth/companion/token',
    express.urlencoded({ extended: false }),
    async (req: Request, res: Response) => {
      applyApiCors(res);
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Pragma', 'no-cache');

      const ip = getClientIp(req);
      const rate = oauthRateLimiter.check(`oauth_tok:${ip}`);
      if (!rate.allowed) {
        res.setHeader('Retry-After', String(rate.retryAfterSec));
        res.status(429).json({
          error: 'rate_limit_exceeded',
          error_description: 'Too many token requests.',
        });
        return;
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const basic = extractBasicClientCredentials(req);
      const grantType = String(body.grant_type || '').trim();
      const clientId = String(body.client_id || basic.clientId || '').trim();

      if (grantType === 'authorization_code') {
        const rawCode = String(body.code || '').trim();
        const redirectUri = String(body.redirect_uri || '').trim();
        const codeVerifier =
          typeof body.code_verifier === 'string' ? body.code_verifier.trim() : undefined;

        if (!rawCode) {
          res.status(400).json({
            error: 'invalid_request',
            error_description: 'Authorization code is required.',
          });
          return;
        }

        pruneExpiredAuthCodes();
        const codeHash = sha256Hex(rawCode);
        const codeRec = authCodeStore.get(codeHash);
        // Single-use: consume immediately
        authCodeStore.delete(codeHash);

        if (!codeRec || codeRec.expiresAt <= Date.now()) {
          res.status(400).json({
            error: 'invalid_grant',
            error_description: 'Authorization code is invalid, expired, or already used.',
          });
          return;
        }

        if (clientId && clientId !== codeRec.clientId) {
          res.status(400).json({
            error: 'invalid_client',
            error_description: 'client_id does not match the authorization request.',
          });
          return;
        }

        if (redirectUri && redirectUri !== codeRec.redirectUri) {
          res.status(400).json({
            error: 'invalid_grant',
            error_description: 'redirect_uri does not match the original authorization request.',
          });
          return;
        }

        const pkceCheck = verifyPkceCodeVerifier({
          codeChallenge: codeRec.codeChallenge,
          codeChallengeMethod: codeRec.codeChallengeMethod,
          codeVerifier,
        });
        if (!pkceCheck.valid) {
          res.status(400).json({
            error: 'invalid_grant',
            error_description: pkceCheck.error || 'PKCE verification failed.',
          });
          return;
        }

        try {
          const refreshed = await authGateway.exchangeRefreshToken(codeRec.fbRefreshToken);
          const currentGrant = await bridge.getGrant(
            codeRec.uid,
            codeRec.grantId,
            refreshed.idToken
          );
          if (!currentGrant || currentGrant.status !== 'active') {
            res.status(400).json({
              error: 'invalid_grant',
              error_description: 'Authorization grant was revoked before token exchange.',
            });
            return;
          }

          const accessToken = createSealedCompanionToken({
            kind: 'access',
            uid: codeRec.uid,
            grantId: codeRec.grantId,
            fbRefreshToken: refreshed.refreshToken,
          });
          const refreshToken = createSealedCompanionToken({
            kind: 'refresh',
            uid: codeRec.uid,
            grantId: codeRec.grantId,
            fbRefreshToken: refreshed.refreshToken,
          });

          const now = Date.now();
          await bridge.updateGrant(
            codeRec.uid,
            codeRec.grantId,
            {
              accessTokenHash: sha256Hex(accessToken),
              refreshTokenHash: sha256Hex(refreshToken),
              accessExpiresAt: now + DEFAULT_ACCESS_TOKEN_TTL_MS,
              refreshExpiresAt: now + DEFAULT_REFRESH_TOKEN_TTL_MS,
              lastUsedAt: now,
            },
            refreshed.idToken
          );

          await bridge.appendAuditLog(codeRec.uid, refreshed.idToken, {
            grantId: codeRec.grantId,
            clientId: codeRec.clientId,
            clientName: codeRec.clientName,
            action: 'OAuth Access Token Issued',
            category: 'oauth',
            status: 'success',
            detail: `Issued access & refresh tokens for ${codeRec.clientName}.`,
            ip,
          });

          res.json({
            token_type: 'Bearer',
            access_token: accessToken,
            refresh_token: refreshToken,
            expires_in: Math.round(DEFAULT_ACCESS_TOKEN_TTL_MS / 1000),
            scope: codeRec.scopes.join(' '),
          });
        } catch (err) {
          res.status(502).json({
            error: 'server_error',
            error_description:
              err instanceof Error ? err.message : 'Unable to finalize token exchange.',
          });
        }
        return;
      }

      if (grantType === 'refresh_token') {
        const rawRefresh = String(body.refresh_token || '').trim();
        const envelope = parseSealedCompanionToken(rawRefresh, 'refresh');
        if (!envelope) {
          res.status(400).json({
            error: 'invalid_grant',
            error_description: 'Invalid or malformed refresh_token.',
          });
          return;
        }

        try {
          const refreshed = await authGateway.exchangeRefreshToken(envelope.fbRefreshToken);
          const grant = await bridge.getGrant(envelope.uid, envelope.grantId, refreshed.idToken);
          if (!grant || grant.status !== 'active') {
            res.status(400).json({
              error: 'invalid_grant',
              error_description: 'Companion access has been revoked.',
            });
            return;
          }
          if (clientId && clientId !== grant.clientId) {
            res.status(400).json({
              error: 'invalid_client',
              error_description: 'client_id mismatch.',
            });
            return;
          }
          if (
            !grant.refreshTokenHash ||
            !timingSafeEqualStr(sha256Hex(rawRefresh), grant.refreshTokenHash)
          ) {
            res.status(400).json({
              error: 'invalid_grant',
              error_description: 'Refresh token was already rotated or revoked.',
            });
            return;
          }
          if (Date.now() > grant.refreshExpiresAt) {
            await bridge.updateGrant(
              envelope.uid,
              envelope.grantId,
              { status: 'expired' },
              refreshed.idToken
            );
            res.status(400).json({
              error: 'invalid_grant',
              error_description: 'Refresh token expired. User must re-authorize.',
            });
            return;
          }

          const newAccess = createSealedCompanionToken({
            kind: 'access',
            uid: envelope.uid,
            grantId: envelope.grantId,
            fbRefreshToken: refreshed.refreshToken,
          });
          const newRefresh = createSealedCompanionToken({
            kind: 'refresh',
            uid: envelope.uid,
            grantId: envelope.grantId,
            fbRefreshToken: refreshed.refreshToken,
          });

          const now = Date.now();
          await bridge.updateGrant(
            envelope.uid,
            envelope.grantId,
            {
              accessTokenHash: sha256Hex(newAccess),
              refreshTokenHash: sha256Hex(newRefresh),
              accessExpiresAt: now + DEFAULT_ACCESS_TOKEN_TTL_MS,
              refreshExpiresAt: now + DEFAULT_REFRESH_TOKEN_TTL_MS,
              lastUsedAt: now,
            },
            refreshed.idToken
          );

          await bridge.appendAuditLog(envelope.uid, refreshed.idToken, {
            grantId: envelope.grantId,
            clientId: grant.clientId,
            clientName: grant.clientName,
            action: 'OAuth Token Refreshed',
            category: 'oauth',
            status: 'success',
            detail: `Rotated access & refresh tokens for ${grant.clientName}.`,
            ip,
          });

          res.json({
            token_type: 'Bearer',
            access_token: newAccess,
            refresh_token: newRefresh,
            expires_in: Math.round(DEFAULT_ACCESS_TOKEN_TTL_MS / 1000),
            scope: grant.scopes.join(' '),
          });
        } catch (err) {
          res.status(400).json({
            error: 'invalid_grant',
            error_description: err instanceof Error ? err.message : 'Unable to refresh token.',
          });
        }
        return;
      }

      res.status(400).json({
        error: 'unsupported_grant_type',
        error_description: 'Supported grant_type values: authorization_code, refresh_token.',
      });
    }
  );

  // -------------------------------------------------------------------------
  // Token / Grant Revocation (RFC 7009 + Authenticated Dashboard Action)
  // -------------------------------------------------------------------------

  router.post(
    '/api/oauth/companion/revoke',
    express.urlencoded({ extended: false }),
    async (req: Request, res: Response) => {
      applyApiCors(res);
      const ip = getClientIp(req);
      const body = (req.body || {}) as Record<string, unknown>;

      // Case A: Dashboard revocation by grantId using signed-in Firebase Bearer token
      if (typeof body.grantId === 'string' && body.grantId.trim()) {
        if (!deps.verifyBrowserMutationOrigin(req)) {
          res.status(403).json({ error: 'csrf_rejected', message: 'Invalid browser origin.' });
          return;
        }
        const fbIdToken = extractBearerToken(req);
        if (!fbIdToken) {
          res.status(401).json({ error: 'unauthorized', message: 'Authentication required.' });
          return;
        }
        try {
          const verifiedUser = await authGateway.verifyIdToken(fbIdToken);
          const grantId = body.grantId.trim();
          const grant = await bridge.getGrant(verifiedUser.uid, grantId, fbIdToken);
          if (!grant) {
            res.status(404).json({ error: 'grant_not_found', message: 'Authorization not found.' });
            return;
          }
          await bridge.updateGrant(
            verifiedUser.uid,
            grantId,
            {
              status: 'revoked',
              revokedAt: Date.now(),
              revokeReason: 'Revoked by account owner in Companion Dashboard',
              accessTokenHash: null,
              refreshTokenHash: null,
            },
            fbIdToken
          );
          await bridge.appendAuditLog(verifiedUser.uid, fbIdToken, {
            grantId,
            clientId: grant.clientId,
            clientName: grant.clientName,
            action: 'Companion Access Revoked',
            category: 'oauth',
            status: 'success',
            detail: `Revoked authorization for ${grant.clientName}.`,
            ip,
          });
          res.json({ ok: true, revoked: true, grantId });
        } catch (err) {
          sendCompanionError(res, err);
        }
        return;
      }

      // Case B: Standard OAuth RFC 7009 revocation by presented access_token or refresh_token
      const rawToken = String(body.token || extractBearerToken(req) || '').trim();
      const envelope = parseSealedCompanionToken(rawToken);
      if (!envelope) {
        // RFC 7009 Section 2.2: invalid tokens succeed with 200 OK
        res.status(200).json({ ok: true, revoked: false });
        return;
      }

      try {
        const refreshed = await authGateway.exchangeRefreshToken(envelope.fbRefreshToken);
        const grant = await bridge.getGrant(envelope.uid, envelope.grantId, refreshed.idToken);
        const tokenHash = sha256Hex(rawToken);
        const matchesGrant =
          grant &&
          ((grant.accessTokenHash && timingSafeEqualStr(tokenHash, grant.accessTokenHash)) ||
            (grant.refreshTokenHash && timingSafeEqualStr(tokenHash, grant.refreshTokenHash)));

        if (grant && matchesGrant) {
          await bridge.updateGrant(
            envelope.uid,
            envelope.grantId,
            {
              status: 'revoked',
              revokedAt: Date.now(),
              revokeReason: 'Revoked via OAuth revocation endpoint',
              accessTokenHash: null,
              refreshTokenHash: null,
            },
            refreshed.idToken
          );
          await bridge.appendAuditLog(envelope.uid, refreshed.idToken, {
            grantId: envelope.grantId,
            clientId: grant.clientId,
            clientName: grant.clientName,
            action: 'OAuth Token Revoked',
            category: 'oauth',
            status: 'success',
            detail: `Client revoked ${envelope.kind} token for ${grant.clientName}.`,
            ip,
          });
        }
      } catch {
        // RFC 7009: still return 200
      }

      res.status(200).json({ ok: true, revoked: true });
    }
  );

  // -------------------------------------------------------------------------
  // Companion Dashboard Management Endpoints (Authenticated via Firebase ID Token)
  // -------------------------------------------------------------------------

  router.get('/api/oauth/companion/grants', async (req: Request, res: Response) => {
    const fbIdToken = extractBearerToken(req);
    if (!fbIdToken) {
      res.status(401).json({ error: 'unauthorized', message: 'Authentication required.' });
      return;
    }
    try {
      const verifiedUser = await authGateway.verifyIdToken(fbIdToken);
      const grants = await bridge.listGrants(verifiedUser.uid, fbIdToken);
      // Never leak token hashes to browser UI
      const sanitized = grants.map((g) => ({
        grantId: g.grantId,
        uid: g.uid,
        clientId: g.clientId,
        clientName: g.clientName,
        redirectUri: g.redirectUri,
        scopes: g.scopes,
        status: g.status,
        grantedAt: g.grantedAt,
        accessExpiresAt: g.accessExpiresAt,
        refreshExpiresAt: g.refreshExpiresAt,
        lastUsedAt: g.lastUsedAt,
        revokedAt: g.revokedAt || null,
        revokeReason: g.revokeReason || null,
      }));
      res.json({ grants: sanitized });
    } catch (err) {
      sendCompanionError(res, err);
    }
  });

  router.get('/api/oauth/companion/audit', async (req: Request, res: Response) => {
    const fbIdToken = extractBearerToken(req);
    if (!fbIdToken) {
      res.status(401).json({ error: 'unauthorized', message: 'Authentication required.' });
      return;
    }
    try {
      const verifiedUser = await authGateway.verifyIdToken(fbIdToken);
      const logs = await bridge.listAuditLogs(verifiedUser.uid, fbIdToken, 100);
      res.json({ logs });
    } catch (err) {
      sendCompanionError(res, err);
    }
  });

  // -------------------------------------------------------------------------
  // Companion REST API v1 (/api/companion/v1/*)
  // -------------------------------------------------------------------------

  router.get('/api/companion/v1/me', async (req: Request, res: Response) => {
    applyApiCors(res);
    const ctx = await authenticateCompanionRequest(req, res);
    if (!ctx) return;
    if (!requireScope(ctx, 'account:read', req, res)) return;
    try {
      const data = await bridge.getMe({
        uid: ctx.uid,
        idToken: ctx.fbIdToken,
        scopes: ctx.scopes,
        clientId: ctx.clientId,
        clientName: ctx.clientName,
        baseUrl: deps.resolveAppUrl(req),
      });
      res.json(data);
    } catch (err) {
      sendCompanionError(res, err);
    }
  });

  router.get('/api/companion/v1/projects', async (req: Request, res: Response) => {
    applyApiCors(res);
    const ctx = await authenticateCompanionRequest(req, res);
    if (!ctx) return;
    if (!requireScope(ctx, 'projects:read', req, res)) return;
    try {
      const projects = await bridge.listProjects(
        ctx.uid,
        ctx.fbIdToken,
        deps.resolveAppUrl(req)
      );
      res.json({ projects, total: projects.length });
    } catch (err) {
      sendCompanionError(res, err);
    }
  });

  router.post('/api/companion/v1/projects', async (req: Request, res: Response) => {
    applyApiCors(res);
    const ctx = await authenticateCompanionRequest(req, res);
    if (!ctx) return;
    if (!requireScope(ctx, 'projects:create', req, res)) return;
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const result = await bridge.createProject({
        uid: ctx.uid,
        idToken: ctx.fbIdToken,
        baseUrl: deps.resolveAppUrl(req),
        name: String(body.name || ''),
        description: typeof body.description === 'string' ? body.description : '',
        starterTemplate:
          body.starterTemplate === 'blank' || body.starterTemplate === 'portfolio'
            ? body.starterTemplate
            : 'landing',
        prompt: typeof body.prompt === 'string' ? body.prompt : undefined,
        files: Array.isArray(body.files)
          ? (body.files as Array<{ path: string; content: string; encoding?: 'utf8' | 'base64' }>)
          : undefined,
      });
      await bridge.appendAuditLog(ctx.uid, ctx.fbIdToken, {
        grantId: ctx.grantId,
        clientId: ctx.clientId,
        clientName: ctx.clientName,
        action: `Created project "${result.project.name}"`,
        category: 'projects',
        status: 'success',
        method: 'POST',
        path: req.path,
        projectId: result.project.id,
        detail: `Created project ${result.project.id} (${result.filesCount} files).`,
        ip: getClientIp(req),
      });
      res.status(201).json(result);
    } catch (err) {
      sendCompanionError(res, err);
    }
  });

  router.get('/api/companion/v1/projects/:projectId', async (req: Request, res: Response) => {
    applyApiCors(res);
    const ctx = await authenticateCompanionRequest(req, res);
    if (!ctx) return;
    if (!requireScope(ctx, 'projects:read', req, res)) return;
    try {
      const data = await bridge.getProject(
        ctx.uid,
        req.params.projectId,
        ctx.fbIdToken,
        deps.resolveAppUrl(req)
      );
      res.json(data);
    } catch (err) {
      sendCompanionError(res, err);
    }
  });

  router.get('/api/companion/v1/projects/:projectId/files', async (req: Request, res: Response) => {
    applyApiCors(res);
    const ctx = await authenticateCompanionRequest(req, res);
    if (!ctx) return;
    if (!requireScope(ctx, 'files:read', req, res)) return;
    try {
      const includeContent = req.query.includeContent === 'true' || req.query.includeContent === '1';
      const data = await bridge.listFiles(
        ctx.uid,
        req.params.projectId,
        ctx.fbIdToken,
        includeContent
      );
      res.json(data);
    } catch (err) {
      sendCompanionError(res, err);
    }
  });

  router.get('/api/companion/v1/projects/:projectId/files/:fileId', async (req: Request, res: Response) => {
    applyApiCors(res);
    const ctx = await authenticateCompanionRequest(req, res);
    if (!ctx) return;
    if (!requireScope(ctx, 'files:read', req, res)) return;
    try {
      const data = await bridge.getFile(
        ctx.uid,
        req.params.projectId,
        req.params.fileId,
        ctx.fbIdToken
      );
      res.json(data);
    } catch (err) {
      sendCompanionError(res, err);
    }
  });

  router.post('/api/companion/v1/projects/:projectId/files', async (req: Request, res: Response) => {
    applyApiCors(res);
    const ctx = await authenticateCompanionRequest(req, res);
    if (!ctx) return;
    if (!requireScope(ctx, 'files:write', req, res)) return;
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      if (typeof body.path !== 'string' || !body.path.trim()) {
        throw new CompanionApiError(400, 'invalid_request', '"path" is required.');
      }
      if (typeof body.content !== 'string') {
        throw new CompanionApiError(400, 'invalid_request', '"content" must be a string.');
      }
      const data = await bridge.createFile({
        uid: ctx.uid,
        projectId: req.params.projectId,
        idToken: ctx.fbIdToken,
        path: body.path,
        content: body.content,
        encoding: body.encoding === 'base64' ? 'base64' : 'utf8',
        overwrite: body.overwrite !== false,
      });
      await bridge.appendAuditLog(ctx.uid, ctx.fbIdToken, {
        grantId: ctx.grantId,
        clientId: ctx.clientId,
        clientName: ctx.clientName,
        action: `Created/wrote file "${data.file.path}"`,
        category: 'files',
        status: 'success',
        method: 'POST',
        path: req.path,
        projectId: req.params.projectId,
        detail: `Saved ${data.file.path} (${data.file.encodedSize} bytes).`,
        ip: getClientIp(req),
      });
      res.status(201).json(data);
    } catch (err) {
      sendCompanionError(res, err);
    }
  });

  router.put('/api/companion/v1/projects/:projectId/files/:fileId', async (req: Request, res: Response) => {
    applyApiCors(res);
    const ctx = await authenticateCompanionRequest(req, res);
    if (!ctx) return;
    if (!requireScope(ctx, 'files:write', req, res)) return;
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      if (body.content === undefined && body.newPath === undefined && body.path === undefined) {
        throw new CompanionApiError(
          400,
          'invalid_request',
          'Provide "content" and/or "newPath" to update the file.'
        );
      }
      const data = await bridge.updateFile({
        uid: ctx.uid,
        projectId: req.params.projectId,
        fileIdOrPath: req.params.fileId,
        idToken: ctx.fbIdToken,
        content: body.content !== undefined ? String(body.content) : undefined,
        newPath:
          typeof body.newPath === 'string'
            ? body.newPath
            : typeof body.path === 'string'
              ? body.path
              : undefined,
        encoding: body.encoding === 'base64' ? 'base64' : body.encoding === 'utf8' ? 'utf8' : undefined,
      });
      await bridge.appendAuditLog(ctx.uid, ctx.fbIdToken, {
        grantId: ctx.grantId,
        clientId: ctx.clientId,
        clientName: ctx.clientName,
        action: `Updated file "${data.file.path}"`,
        category: 'files',
        status: 'success',
        method: 'PUT',
        path: req.path,
        projectId: req.params.projectId,
        detail: `Updated ${data.file.path} (${data.file.encodedSize} bytes).`,
        ip: getClientIp(req),
      });
      res.json(data);
    } catch (err) {
      sendCompanionError(res, err);
    }
  });

  router.delete('/api/companion/v1/projects/:projectId/files/:fileId', async (req: Request, res: Response) => {
    applyApiCors(res);
    const ctx = await authenticateCompanionRequest(req, res);
    if (!ctx) return;
    if (!requireScope(ctx, 'files:delete', req, res)) return;
    try {
      const data = await bridge.deleteFile({
        uid: ctx.uid,
        projectId: req.params.projectId,
        fileIdOrPath: req.params.fileId,
        idToken: ctx.fbIdToken,
      });
      await bridge.appendAuditLog(ctx.uid, ctx.fbIdToken, {
        grantId: ctx.grantId,
        clientId: ctx.clientId,
        clientName: ctx.clientName,
        action: `Deleted ${data.deletedPaths.join(', ')}`,
        category: 'files',
        status: 'success',
        method: 'DELETE',
        path: req.path,
        projectId: req.params.projectId,
        detail: `Removed ${data.deletedCount} item(s).`,
        ip: getClientIp(req),
      });
      res.json(data);
    } catch (err) {
      sendCompanionError(res, err);
    }
  });

  router.post('/api/companion/v1/projects/:projectId/folders', async (req: Request, res: Response) => {
    applyApiCors(res);
    const ctx = await authenticateCompanionRequest(req, res);
    if (!ctx) return;
    if (!requireScope(ctx, 'files:write', req, res)) return;
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      if (typeof body.path !== 'string' || !body.path.trim()) {
        throw new CompanionApiError(400, 'invalid_request', 'Folder "path" is required.');
      }
      const data = await bridge.createFolder({
        uid: ctx.uid,
        projectId: req.params.projectId,
        idToken: ctx.fbIdToken,
        path: body.path,
      });
      await bridge.appendAuditLog(ctx.uid, ctx.fbIdToken, {
        grantId: ctx.grantId,
        clientId: ctx.clientId,
        clientName: ctx.clientName,
        action: `Created folder "${data.folder.path}"`,
        category: 'files',
        status: 'success',
        method: 'POST',
        path: req.path,
        projectId: req.params.projectId,
        detail: `Created folder ${data.folder.path}.`,
        ip: getClientIp(req),
      });
      res.status(201).json(data);
    } catch (err) {
      sendCompanionError(res, err);
    }
  });

  router.post('/api/companion/v1/projects/:projectId/operations', async (req: Request, res: Response) => {
    applyApiCors(res);
    const ctx = await authenticateCompanionRequest(req, res);
    if (!ctx) return;
    if (!requireScope(ctx, 'files:write', req, res)) return;
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const ops = Array.isArray(body.operations) ? (body.operations as FileOperation[]) : undefined;
      if (ops && ops.some((o) => o.op === 'delete_file' || o.op === 'delete_folder')) {
        if (!requireScope(ctx, 'files:delete', req, res)) return;
      }
      const data = await bridge.applyOperations({
        uid: ctx.uid,
        projectId: req.params.projectId,
        idToken: ctx.fbIdToken,
        operations: ops,
        prompt: typeof body.prompt === 'string' ? body.prompt : undefined,
        summary: typeof body.summary === 'string' ? body.summary : undefined,
      });
      await bridge.appendAuditLog(ctx.uid, ctx.fbIdToken, {
        grantId: ctx.grantId,
        clientId: ctx.clientId,
        clientName: ctx.clientName,
        action: `Applied ${data.appliedLog.length} project operation(s)`,
        category: 'files',
        status: data.errors.length > 0 && data.appliedLog.length === 0 ? 'error' : 'success',
        method: 'POST',
        path: req.path,
        projectId: req.params.projectId,
        detail: data.summary,
        ip: getClientIp(req),
      });
      res.json(data);
    } catch (err) {
      sendCompanionError(res, err);
    }
  });

  router.post('/api/companion/v1/projects/:projectId/generate', async (req: Request, res: Response) => {
    applyApiCors(res);
    const ctx = await authenticateCompanionRequest(req, res);
    if (!ctx) return;
    if (!requireScope(ctx, 'files:write', req, res)) return;
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
      if (!prompt) {
        throw new CompanionApiError(400, 'invalid_request', '"prompt" is required.');
      }
      const data = await bridge.applyOperations({
        uid: ctx.uid,
        projectId: req.params.projectId,
        idToken: ctx.fbIdToken,
        prompt,
        summary: typeof body.summary === 'string' ? body.summary : undefined,
      });
      await bridge.appendAuditLog(ctx.uid, ctx.fbIdToken, {
        grantId: ctx.grantId,
        clientId: ctx.clientId,
        clientName: ctx.clientName,
        action: 'AI Website Generation Executed',
        category: 'files',
        status: 'success',
        method: 'POST',
        path: req.path,
        projectId: req.params.projectId,
        detail: data.summary,
        ip: getClientIp(req),
      });
      res.json(data);
    } catch (err) {
      sendCompanionError(res, err);
    }
  });

  router.post('/api/companion/v1/projects/:projectId/publish', async (req: Request, res: Response) => {
    applyApiCors(res);
    const ctx = await authenticateCompanionRequest(req, res);
    if (!ctx) return;
    if (!requireScope(ctx, 'projects:publish', req, res)) return;
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const data = await bridge.publishProject({
        uid: ctx.uid,
        projectId: req.params.projectId,
        idToken: ctx.fbIdToken,
        baseUrl: deps.resolveAppUrl(req),
        slug: typeof body.slug === 'string' ? body.slug : undefined,
        siteTitle: typeof body.siteTitle === 'string' ? body.siteTitle : undefined,
      });
      await bridge.appendAuditLog(ctx.uid, ctx.fbIdToken, {
        grantId: ctx.grantId,
        clientId: ctx.clientId,
        clientName: ctx.clientName,
        action: data.isFirstPublish
          ? `Published site /${data.slug}`
          : `Updated published site /${data.slug}`,
        category: 'publish',
        status: 'success',
        method: 'POST',
        path: req.path,
        projectId: req.params.projectId,
        detail: `Live URL: ${data.liveUrl}`,
        ip: getClientIp(req),
      });
      res.json(data);
    } catch (err) {
      sendCompanionError(res, err);
    }
  });

  router.get('/api/companion/v1/projects/:projectId/publish-status', async (req: Request, res: Response) => {
    applyApiCors(res);
    const ctx = await authenticateCompanionRequest(req, res);
    if (!ctx) return;
    if (!requireScope(ctx, 'projects:read', req, res)) return;
    try {
      const data = await bridge.getPublishStatus(
        ctx.uid,
        req.params.projectId,
        ctx.fbIdToken,
        deps.resolveAppUrl(req)
      );
      res.json(data);
    } catch (err) {
      sendCompanionError(res, err);
    }
  });

  router.get('/api/companion/v1/projects/:projectId/versions', async (req: Request, res: Response) => {
    applyApiCors(res);
    const ctx = await authenticateCompanionRequest(req, res);
    if (!ctx) return;
    if (!requireScope(ctx, 'projects:read', req, res)) return;
    try {
      const data = await bridge.listVersions(ctx.uid, req.params.projectId, ctx.fbIdToken);
      res.json(data);
    } catch (err) {
      sendCompanionError(res, err);
    }
  });

  router.post('/api/companion/v1/projects/:projectId/versions', async (req: Request, res: Response) => {
    applyApiCors(res);
    const ctx = await authenticateCompanionRequest(req, res);
    if (!ctx) return;
    if (!requireScope(ctx, 'projects:manage', req, res)) return;
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const action = body.action === 'restore' ? 'restore' : 'create';
      const data = await bridge.createOrRestoreVersion({
        uid: ctx.uid,
        projectId: req.params.projectId,
        idToken: ctx.fbIdToken,
        action,
        versionId: typeof body.versionId === 'string' ? body.versionId : undefined,
        name: typeof body.name === 'string' ? body.name : undefined,
        description: typeof body.description === 'string' ? body.description : undefined,
        summary: typeof body.summary === 'string' ? body.summary : undefined,
      });
      await bridge.appendAuditLog(ctx.uid, ctx.fbIdToken, {
        grantId: ctx.grantId,
        clientId: ctx.clientId,
        clientName: ctx.clientName,
        action:
          action === 'restore'
            ? `Restored project version ${body.versionId}`
            : 'Created project version snapshot',
        category: 'versions',
        status: 'success',
        method: 'POST',
        path: req.path,
        projectId: req.params.projectId,
        detail: `Version action: ${action}`,
        ip: getClientIp(req),
      });
      res.status(action === 'create' ? 201 : 200).json(data);
    } catch (err) {
      sendCompanionError(res, err);
    }
  });

  return router;
}
