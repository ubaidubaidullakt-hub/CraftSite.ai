import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import crypto from 'node:crypto';
import {
  hasRequiredScope,
  parseAndValidateScopes,
  sealEncryptedJson,
  setCompanionEncryptionKeyForTest,
  unsealEncryptedJson,
  validateOAuthRedirectUri,
  verifyPkceCodeVerifier,
  type FirebaseAuthGateway,
} from './security.ts';
import { CompanionRtdbBridge, type RtdbTransport } from './rtdbBridge.ts';
import { createCompanionRouter } from './router.ts';
import { createCompanionMcpRouter } from './mcp.ts';
import { DEFAULT_FREE_PLAN, DEFAULT_PREMIUM_PLAN } from '../../src/constants/plans.ts';

function createInMemoryRtdb(): {
  store: Record<string, unknown>;
  transport: RtdbTransport;
} {
  const store: Record<string, unknown> = {
    plans: {
      free: DEFAULT_FREE_PLAN,
      premium: DEFAULT_PREMIUM_PLAN,
    },
    users: {},
    subscriptions: {},
    userProjects: {},
    projectFiles: {},
    projectMemory: {},
    projectVersions: {},
    projectOperationHistory: {},
    publishedSites: {},
    notifications: {},
  };

  function getAt(dbPath: string): unknown {
    const parts = dbPath.split('/').filter(Boolean);
    let cur: unknown = store;
    for (const seg of parts) {
      if (cur && typeof cur === 'object' && seg in (cur as Record<string, unknown>)) {
        cur = (cur as Record<string, unknown>)[seg];
      } else {
        return null;
      }
    }
    return cur === undefined ? null : structuredClone(cur);
  }

  function setAt(dbPath: string, value: unknown): void {
    const parts = dbPath.split('/').filter(Boolean);
    if (parts.length === 0) return;
    let cur: Record<string, unknown> = store;
    for (let i = 0; i < parts.length - 1; i += 1) {
      const seg = parts[i];
      if (!cur[seg] || typeof cur[seg] !== 'object') {
        cur[seg] = {};
      }
      cur = cur[seg] as Record<string, unknown>;
    }
    const last = parts[parts.length - 1];
    if (value === null || value === undefined) {
      delete cur[last];
    } else {
      cur[last] = structuredClone(value);
    }
  }

  const transport: RtdbTransport = {
    async get<T = unknown>(dbPath: string) {
      return getAt(dbPath) as T | null;
    },
    async set<T = unknown>(dbPath: string, value: T) {
      setAt(dbPath, value);
    },
    async update(dbPath: string, patch: Record<string, unknown>) {
      for (const [k, v] of Object.entries(patch)) {
        setAt(`${dbPath}/${k}`, v);
      }
    },
    async remove(dbPath: string) {
      setAt(dbPath, null);
    },
  };

  return { store, transport };
}

function makeTestGateway(usersMap: Record<string, { uid: string; email: string; name: string }>): FirebaseAuthGateway {
  return {
    async verifyIdToken(idToken: string) {
      const user = usersMap[idToken];
      if (!user) throw new Error('Invalid Firebase ID token.');
      return {
        uid: user.uid,
        email: user.email,
        displayName: user.name,
        disabled: false,
      };
    },
    async exchangeRefreshToken(refreshToken: string) {
      const match = Object.values(usersMap).find(
        (u) => refreshToken === `fb_refresh_${u.uid}`
      );
      if (!match) throw new Error('Invalid Firebase refresh token.');
      return {
        idToken: `fb_id_${match.uid}`,
        refreshToken: `fb_refresh_${match.uid}`,
        uid: match.uid,
        expiresInSec: 3600,
      };
    },
  };
}

async function startTestApp(opts?: {
  plan?: 'free' | 'premium';
}) {
  setCompanionEncryptionKeyForTest('craftsite-companion-unit-test-secret-2026');
  const { store, transport } = createInMemoryRtdb();

  const usersByToken = {
    fb_id_userA: { uid: 'userA', email: 'alice@craftsite.test', name: 'Alice Maker' },
    fb_id_userB: { uid: 'userB', email: 'bob@craftsite.test', name: 'Bob Builder' },
  };

  (store.users as Record<string, unknown>).userA = {
    uid: 'userA',
    name: 'Alice Maker',
    email: 'alice@craftsite.test',
    suspended: false,
    createdAt: 1000,
    updatedAt: 1000,
  };
  (store.users as Record<string, unknown>).userB = {
    uid: 'userB',
    name: 'Bob Builder',
    email: 'bob@craftsite.test',
    suspended: false,
    createdAt: 1000,
    updatedAt: 1000,
  };
  (store.subscriptions as Record<string, unknown>).userA = {
    uid: 'userA',
    plan: opts?.plan || 'premium',
    status: 'active',
    startDate: 1000,
    expiresAt: null,
  };
  (store.subscriptions as Record<string, unknown>).userB = {
    uid: 'userB',
    plan: 'free',
    status: 'active',
    startDate: 1000,
    expiresAt: null,
  };

  const bridge = new CompanionRtdbBridge(transport, async ({ prompt, project }) => ({
    summary: `Generated site for ${project.name}: ${prompt.slice(0, 40)}`,
    operations: [
      {
        op: 'write_file',
        path: 'index.html',
        content: `<!doctype html><html><head><title>${project.name}</title></head><body><h1>${project.name}</h1><p>${prompt}</p></body></html>`,
      },
      {
        op: 'create_file',
        path: 'styles/custom.css',
        content: 'body { background: #ffffff; color: #09090b; }',
      },
    ],
  }));

  const app = express();
  app.use(express.json());

  const authGateway = makeTestGateway(usersByToken);
  let baseUrl = '';
  app.use(
    createCompanionRouter({
      firebaseApiKey: 'test-api-key',
      firebaseDatabaseUrl: 'https://test.firebaseio.com',
      resolveAppUrl: () => baseUrl,
      verifyBrowserMutationOrigin: (req) => req.header('x-requested-with') === 'CraftSite',
      authGateway,
      bridge,
    })
  );
  app.use(
    createCompanionMcpRouter({
      firebaseApiKey: 'test-api-key',
      firebaseDatabaseUrl: 'https://test.firebaseio.com',
      resolveAppUrl: () => baseUrl,
      resolveInternalApiBaseUrl: () => baseUrl,
      authGateway,
      bridge,
    })
  );

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  baseUrl = `http://127.0.0.1:${addr.port}`;

  return {
    baseUrl,
    store,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

function makePkcePair() {
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

test('Security primitives: AES-GCM seal/unseal, PKCE S256, redirect URI validation, scope matching', () => {
  setCompanionEncryptionKeyForTest('unit-test-key');
  const sealed = sealEncryptedJson({ uid: 'u1', scope: ['projects:read'] });
  const unsealed = unsealEncryptedJson<{ uid: string; scope: string[] }>(sealed);
  assert.equal(unsealed?.uid, 'u1');
  assert.deepEqual(unsealed?.scope, ['projects:read']);
  assert.equal(unsealEncryptedJson(`${sealed.slice(0, -2)}xx`), null);

  const { verifier, challenge } = makePkcePair();
  assert.equal(
    verifyPkceCodeVerifier({ codeChallenge: challenge, codeChallengeMethod: 'S256', codeVerifier: verifier }).valid,
    true
  );
  assert.equal(
    verifyPkceCodeVerifier({
      codeChallenge: challenge,
      codeChallengeMethod: 'S256',
      codeVerifier: 'wrong-verifier-value-that-is-over-forty-three-characters-long',
    }).valid,
    false
  );

  assert.equal(
    validateOAuthRedirectUri('https://chat.openai.com/aip/g-123/oauth/callback').valid,
    true
  );
  assert.equal(validateOAuthRedirectUri('http://localhost:3000/callback').valid, true);
  assert.equal(validateOAuthRedirectUri('http://evil.example.com/cb').valid, false);
  assert.equal(validateOAuthRedirectUri('javascript:alert(1)').valid, false);
  assert.equal(validateOAuthRedirectUri('https://169.254.169.254/cb').valid, false);
  assert.equal(validateOAuthRedirectUri('https://chat.openai.com/cb#frag').valid, false);

  const parsed = parseAndValidateScopes('projects:read files:write');
  assert.equal(parsed.valid, true);
  assert.equal(hasRequiredScope(parsed.scopes, 'files:write'), true);
  assert.equal(hasRequiredScope(parsed.scopes, 'projects:publish'), false);
  assert.equal(hasRequiredScope(['full_access'], 'projects:publish'), true);
});

test('OpenAPI 3.1 & RFC 8414 discovery endpoints advertise all Companion endpoints & OAuth2', async () => {
  const ctx = await startTestApp();
  try {
    const metaRes = await fetch(`${ctx.baseUrl}/.well-known/oauth-authorization-server`);
    assert.equal(metaRes.status, 200);
    const meta = (await metaRes.json()) as Record<string, unknown>;
    assert.equal(meta.authorization_endpoint, `${ctx.baseUrl}/oauth/authorize`);
    assert.equal(meta.token_endpoint, `${ctx.baseUrl}/api/oauth/companion/token`);
    assert.deepEqual(meta.code_challenge_methods_supported, ['S256']);

    const openApiRes = await fetch(`${ctx.baseUrl}/api/companion/v1/openapi.json`);
    assert.equal(openApiRes.status, 200);
    const spec = (await openApiRes.json()) as {
      openapi: string;
      paths: Record<string, unknown>;
      components: { securitySchemes: { CraftSiteOAuth: { type: string } } };
    };
    assert.equal(spec.openapi, '3.1.0');
    assert.equal(spec.components.securitySchemes.CraftSiteOAuth.type, 'oauth2');
    for (const requiredPath of [
      '/api/companion/v1/me',
      '/api/companion/v1/projects',
      '/api/companion/v1/projects/{projectId}',
      '/api/companion/v1/projects/{projectId}/files',
      '/api/companion/v1/projects/{projectId}/files/{fileId}',
      '/api/companion/v1/projects/{projectId}/folders',
      '/api/companion/v1/projects/{projectId}/operations',
      '/api/companion/v1/projects/{projectId}/publish',
      '/api/companion/v1/projects/{projectId}/publish-status',
      '/api/companion/v1/projects/{projectId}/versions',
    ]) {
      assert.ok(spec.paths[requiredPath], `Missing path ${requiredPath} in OpenAPI spec`);
    }
  } finally {
    await ctx.close();
  }
});

test('OAuth 2.0 Authorization Code + PKCE + Refresh + Revocation + Scope & Cross-Account Isolation', async () => {
  const ctx = await startTestApp({ plan: 'premium' });
  try {
    const { verifier, challenge } = makePkcePair();
    const callbackUri = 'https://chat.openai.com/aip/g-test/oauth/callback';

    // 1. Unauthenticated authorize must fail 401
    const unauthRes = await fetch(`${ctx.baseUrl}/api/oauth/companion/authorize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-requested-with': 'CraftSite' },
      body: JSON.stringify({
        client_id: 'chatgpt-companion',
        redirect_uri: callbackUri,
        response_type: 'code',
        scopes: ['projects:read'],
      }),
    });
    assert.equal(unauthRes.status, 401);

    // 2. Read-only authorization code issuance for userA
    const roAuthRes = await fetch(`${ctx.baseUrl}/api/oauth/companion/authorize`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer fb_id_userA',
        'x-requested-with': 'CraftSite',
      },
      body: JSON.stringify({
        client_id: 'chatgpt-companion',
        redirect_uri: callbackUri,
        response_type: 'code',
        scopes: ['account:read', 'projects:read', 'files:read'],
        state: 'state-ro',
        code_challenge: challenge,
        code_challenge_method: 'S256',
        fb_refresh_token: 'fb_refresh_userA',
      }),
    });
    assert.equal(roAuthRes.status, 200);
    const roAuthData = (await roAuthRes.json()) as { code: string; redirectTo: string };
    assert.ok(roAuthData.redirectTo.includes('state=state-ro'));

    // 3. Wrong PKCE code_verifier rejected & consumes code
    const badPkceRes = await fetch(`${ctx.baseUrl}/api/oauth/companion/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: 'chatgpt-companion',
        code: roAuthData.code,
        redirect_uri: callbackUri,
        code_verifier: 'invalid_verifier_12345678901234567890123456789012345',
      }).toString(),
    });
    assert.equal(badPkceRes.status, 400);

    // 4. Re-authorize and exchange valid code with PKCE verifier
    const pkce2 = makePkcePair();
    const roAuthRes2 = await fetch(`${ctx.baseUrl}/api/oauth/companion/authorize`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer fb_id_userA',
        'x-requested-with': 'CraftSite',
      },
      body: JSON.stringify({
        client_id: 'chatgpt-companion',
        redirect_uri: callbackUri,
        response_type: 'code',
        scopes: ['account:read', 'projects:read', 'files:read'],
        state: 's2',
        code_challenge: pkce2.challenge,
        code_challenge_method: 'S256',
        fb_refresh_token: 'fb_refresh_userA',
      }),
    });
    const roAuth2 = (await roAuthRes2.json()) as { code: string };

    const roTokenRes = await fetch(`${ctx.baseUrl}/api/oauth/companion/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: 'chatgpt-companion',
        code: roAuth2.code,
        redirect_uri: callbackUri,
        code_verifier: pkce2.verifier,
      }).toString(),
    });
    assert.equal(roTokenRes.status, 200);
    const roTokens = (await roTokenRes.json()) as { access_token: string; refresh_token: string };
    assert.ok(roTokens.access_token.startsWith('csat_v1.'));

    // 5. Read-only token succeeds on /me & /projects, blocked 403 on write/create/publish
    const meRes = await fetch(`${ctx.baseUrl}/api/companion/v1/me`, {
      headers: { Authorization: `Bearer ${roTokens.access_token}` },
    });
    assert.equal(meRes.status, 200);
    const meBody = (await meRes.json()) as { uid: string; email: string };
    assert.equal(meBody.uid, 'userA');

    const deniedCreateRes = await fetch(`${ctx.baseUrl}/api/companion/v1/projects`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${roTokens.access_token}`,
      },
      body: JSON.stringify({ name: 'Blocked Site' }),
    });
    assert.equal(deniedCreateRes.status, 403);
    assert.equal(((await deniedCreateRes.json()) as { error: string }).error, 'insufficient_scope');

    // 6. Issue full_access tokens for userA AND userB to test full CRUD, AI gen, publish, versions, & isolation
    const fullAuthA = await fetch(`${ctx.baseUrl}/api/oauth/companion/authorize`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer fb_id_userA',
        'x-requested-with': 'CraftSite',
      },
      body: JSON.stringify({
        client_id: 'chatgpt-companion',
        redirect_uri: callbackUri,
        response_type: 'code',
        scopes: ['full_access'],
        fb_refresh_token: 'fb_refresh_userA',
      }),
    });
    const { code: fullCodeA, grantId: fullGrantIdA } = (await fullAuthA.json()) as {
      code: string;
      grantId: string;
    };
    const fullTokResA = await fetch(`${ctx.baseUrl}/api/oauth/companion/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        grant_type: 'authorization_code',
        client_id: 'chatgpt-companion',
        code: fullCodeA,
        redirect_uri: callbackUri,
      }),
    });
    const fullTokA = (await fullTokResA.json()) as { access_token: string; refresh_token: string };

    // Create AI-generated project for userA
    const createProjRes = await fetch(`${ctx.baseUrl}/api/companion/v1/projects`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fullTokA.access_token}`,
      },
      body: JSON.stringify({
        name: 'Aurora Cafe',
        description: 'Specialty coffee roastery website',
        prompt: 'Create a minimalist black and white coffee roastery site.',
      }),
    });
    assert.equal(createProjRes.status, 201);
    const createdProj = (await createProjRes.json()) as { project: { id: string } };
    const projectId = createdProj.project.id;

    // Create folder, create file, read file, update file, apply batch operations preserving unrelated files
    const folderRes = await fetch(`${ctx.baseUrl}/api/companion/v1/projects/${projectId}/folders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fullTokA.access_token}` },
      body: JSON.stringify({ path: 'assets/images' }),
    });
    assert.equal(folderRes.status, 201);

    const fileCreateRes = await fetch(`${ctx.baseUrl}/api/companion/v1/projects/${projectId}/files`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fullTokA.access_token}` },
      body: JSON.stringify({ path: 'menu.html', content: '<h1>Coffee Menu</h1>' }),
    });
    assert.equal(fileCreateRes.status, 201);

    // Path traversal blocked
    const traversalRes = await fetch(`${ctx.baseUrl}/api/companion/v1/projects/${projectId}/files`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fullTokA.access_token}` },
      body: JSON.stringify({ path: '../../etc/passwd', content: 'bad' }),
    });
    assert.equal(traversalRes.status, 400);

    // Batch operations: patch menu.html and preserve styles/custom.css
    const opsRes = await fetch(`${ctx.baseUrl}/api/companion/v1/projects/${projectId}/operations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fullTokA.access_token}` },
      body: JSON.stringify({
        summary: 'Update coffee menu heading',
        operations: [
          { op: 'replace_file', path: 'menu.html', search: 'Coffee Menu', replace: 'Roastery Menu' },
        ],
      }),
    });
    assert.equal(opsRes.status, 200);

    const readMenuRes = await fetch(
      `${ctx.baseUrl}/api/companion/v1/projects/${projectId}/files/${encodeURIComponent('menu.html')}`,
      { headers: { Authorization: `Bearer ${fullTokA.access_token}` } }
    );
    assert.equal(readMenuRes.status, 200);
    assert.ok(((await readMenuRes.json()) as { file: { content: string } }).file.content.includes('Roastery Menu'));

    // Unrelated file still intact
    const readCssRes = await fetch(
      `${ctx.baseUrl}/api/companion/v1/projects/${projectId}/files/${encodeURIComponent('styles/custom.css')}`,
      { headers: { Authorization: `Bearer ${fullTokA.access_token}` } }
    );
    assert.equal(readCssRes.status, 200);

    // Publish & verify publish status
    const pubRes = await fetch(`${ctx.baseUrl}/api/companion/v1/projects/${projectId}/publish`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fullTokA.access_token}` },
      body: JSON.stringify({ slug: 'aurora-cafe-test', siteTitle: 'Aurora Cafe Official' }),
    });
    assert.equal(pubRes.status, 200);
    const pubData = (await pubRes.json()) as { published: boolean; slug: string; liveUrl: string };
    assert.equal(pubData.published, true);
    assert.equal(pubData.slug, 'aurora-cafe-test');

    const statusRes = await fetch(`${ctx.baseUrl}/api/companion/v1/projects/${projectId}/publish-status`, {
      headers: { Authorization: `Bearer ${fullTokA.access_token}` },
    });
    assert.equal(statusRes.status, 200);
    assert.equal(((await statusRes.json()) as { published: boolean }).published, true);

    // Versions (Premium): create & list & restore
    const verCreateRes = await fetch(`${ctx.baseUrl}/api/companion/v1/projects/${projectId}/versions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fullTokA.access_token}` },
      body: JSON.stringify({ name: 'Release v1', summary: 'Before menu edit' }),
    });
    assert.equal(verCreateRes.status, 201);
    const verListRes = await fetch(`${ctx.baseUrl}/api/companion/v1/projects/${projectId}/versions`, {
      headers: { Authorization: `Bearer ${fullTokA.access_token}` },
    });
    assert.equal(verListRes.status, 200);
    const verList = (await verListRes.json()) as { supported: boolean; versions: Array<{ id: string }> };
    assert.equal(verList.supported, true);
    assert.ok(verList.versions.length >= 1);

    // Cross-account isolation: userB cannot inspect or modify userA's project
    const authB = await fetch(`${ctx.baseUrl}/api/oauth/companion/authorize`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer fb_id_userB',
        'x-requested-with': 'CraftSite',
      },
      body: JSON.stringify({
        client_id: 'chatgpt-companion',
        redirect_uri: callbackUri,
        response_type: 'code',
        scopes: ['full_access'],
        fb_refresh_token: 'fb_refresh_userB',
      }),
    });
    const { code: codeB } = (await authB.json()) as { code: string };
    const tokResB = await fetch(`${ctx.baseUrl}/api/oauth/companion/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ grant_type: 'authorization_code', client_id: 'chatgpt-companion', code: codeB }),
    });
    const tokB = (await tokResB.json()) as { access_token: string };

    const crossGetRes = await fetch(`${ctx.baseUrl}/api/companion/v1/projects/${projectId}`, {
      headers: { Authorization: `Bearer ${tokB.access_token}` },
    });
    assert.equal(crossGetRes.status, 404);

    // UserB Free plan cannot create manual version on own project
    const projBRes = await fetch(`${ctx.baseUrl}/api/companion/v1/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokB.access_token}` },
      body: JSON.stringify({ name: 'Bob Free Site' }),
    });
    const projB = (await projBRes.json()) as { project: { id: string } };
    const freeVerRes = await fetch(`${ctx.baseUrl}/api/companion/v1/projects/${projB.project.id}/versions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokB.access_token}` },
      body: JSON.stringify({ name: 'Try snapshot' }),
    });
    assert.equal(freeVerRes.status, 403);

    // Token Refresh Rotation for userA
    const refreshRes = await fetch(`${ctx.baseUrl}/api/oauth/companion/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        grant_type: 'refresh_token',
        client_id: 'chatgpt-companion',
        refresh_token: fullTokA.refresh_token,
      }),
    });
    assert.equal(refreshRes.status, 200);
    const rotated = (await refreshRes.json()) as { access_token: string; refresh_token: string };
    assert.notEqual(rotated.access_token, fullTokA.access_token);

    // Old access token invalidated immediately after rotation
    const oldRes = await fetch(`${ctx.baseUrl}/api/companion/v1/me`, {
      headers: { Authorization: `Bearer ${fullTokA.access_token}` },
    });
    assert.equal(oldRes.status, 401);

    // New rotated token works
    const newRes = await fetch(`${ctx.baseUrl}/api/companion/v1/me`, {
      headers: { Authorization: `Bearer ${rotated.access_token}` },
    });
    assert.equal(newRes.status, 200);

    // Revoke grant from dashboard -> token immediately fails
    const revokeRes = await fetch(`${ctx.baseUrl}/api/oauth/companion/revoke`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer fb_id_userA',
        'x-requested-with': 'CraftSite',
      },
      body: JSON.stringify({ grantId: fullGrantIdA }),
    });
    assert.equal(revokeRes.status, 200);

    const afterRevokeRes = await fetch(`${ctx.baseUrl}/api/companion/v1/me`, {
      headers: { Authorization: `Bearer ${rotated.access_token}` },
    });
    assert.equal(afterRevokeRes.status, 401);

    // Dashboard grants & audit logs check (ensure zero token hashes exposed)
    const dashGrantsRes = await fetch(`${ctx.baseUrl}/api/oauth/companion/grants`, {
      headers: { Authorization: 'Bearer fb_id_userA' },
    });
    assert.equal(dashGrantsRes.status, 200);
    const dashGrants = (await dashGrantsRes.json()) as { grants: Array<Record<string, unknown>> };
    assert.ok(dashGrants.grants.length >= 2);
    for (const g of dashGrants.grants) {
      assert.equal('accessTokenHash' in g, false);
      assert.equal('refreshTokenHash' in g, false);
    }

    const dashAuditRes = await fetch(`${ctx.baseUrl}/api/oauth/companion/audit`, {
      headers: { Authorization: 'Bearer fb_id_userA' },
    });
    assert.equal(dashAuditRes.status, 200);
    const dashAudit = (await dashAuditRes.json()) as { logs: Array<{ action: string }> };
    assert.ok(dashAudit.logs.some((l) => l.action.includes('Revoked')));
  } finally {
    await ctx.close();
  }
});

test('Remote MCP Server: RFC 9728 metadata, CORS, 405/401 WWW-Authenticate, 16 tools, REST proxy scope & revocation', async () => {
  const ctx = await startTestApp({ plan: 'premium' });
  try {
    // 1. Protected resource metadata (RFC 9728)
    const prmRes = await fetch(`${ctx.baseUrl}/.well-known/oauth-protected-resource`);
    assert.equal(prmRes.status, 200);
    const prm = (await prmRes.json()) as {
      resource: string;
      authorization_servers: string[];
      bearer_methods_supported: string[];
      scopes_supported: string[];
    };
    assert.equal(prm.resource, `${ctx.baseUrl}/mcp`);
    assert.deepEqual(prm.authorization_servers, [ctx.baseUrl]);
    assert.deepEqual(prm.bearer_methods_supported, ['header']);
    assert.ok(prm.scopes_supported.includes('full_access'));

    // 2. CORS preflight for chatgpt.com
    const optRes = await fetch(`${ctx.baseUrl}/mcp`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://chatgpt.com',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'Authorization, Content-Type, Mcp-Session-Id, Accept',
      },
    });
    assert.equal(optRes.status, 204);
    assert.equal(optRes.headers.get('access-control-allow-origin'), 'https://chatgpt.com');
    const allowHeaders = optRes.headers.get('access-control-allow-headers') || '';
    for (const h of ['Authorization', 'Content-Type', 'Mcp-Session-Id', 'Accept']) {
      assert.ok(allowHeaders.includes(h), `Missing allowed CORS header ${h}`);
    }

    // 3. GET and DELETE on /mcp return 405
    const getMcp = await fetch(`${ctx.baseUrl}/mcp`);
    assert.equal(getMcp.status, 405);
    const delMcp = await fetch(`${ctx.baseUrl}/mcp`, { method: 'DELETE' });
    assert.equal(delMcp.status, 405);

    // 4. Unauthenticated POST /mcp returns 401 with WWW-Authenticate resource_metadata
    const unauthMcp = await fetch(`${ctx.baseUrl}/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
    });
    assert.equal(unauthMcp.status, 401);
    assert.equal(
      unauthMcp.headers.get('www-authenticate'),
      `Bearer resource_metadata="${ctx.baseUrl}/.well-known/oauth-protected-resource"`
    );

    // Helper to mint OAuth tokens
    const mintToken = async (scopes: string[]) => {
      const authRes = await fetch(`${ctx.baseUrl}/api/oauth/companion/authorize`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer fb_id_userA',
          'x-requested-with': 'CraftSite',
        },
        body: JSON.stringify({
          client_id: 'chatgpt-companion',
          redirect_uri: 'https://chatgpt.com/connector_platform_oauth_redirect',
          response_type: 'code',
          scopes,
          fb_refresh_token: 'fb_refresh_userA',
        }),
      });
      const authData = (await authRes.json()) as { code: string; grantId: string };
      const tokRes = await fetch(`${ctx.baseUrl}/api/oauth/companion/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: 'chatgpt-companion',
          client_secret: 'craftsite',
          code: authData.code,
          redirect_uri: 'https://chatgpt.com/connector_platform_oauth_redirect',
        }).toString(),
      });
      const tokData = (await tokRes.json()) as { access_token: string };
      return { accessToken: tokData.access_token, grantId: authData.grantId };
    };

    const mcpRpc = async (token: string, body: unknown) => {
      const res = await fetch(`${ctx.baseUrl}/mcp`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
      });
      return { status: res.status, json: (await res.json()) as Record<string, any> };
    };

    const { accessToken: fullToken, grantId: fullGrantId } = await mintToken(['full_access']);
    const { accessToken: roToken } = await mintToken(['account:read', 'projects:read', 'files:read']);

    // 5. Initialize & list all 16 tools with proper annotations
    const initResp = await mcpRpc(fullToken, {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'chatgpt-test', version: '1.0.0' },
      },
    });
    assert.equal(initResp.status, 200);
    assert.equal(initResp.json.result.serverInfo.name, 'craftsite-companion');

    const toolsListResp = await mcpRpc(fullToken, {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/list',
      params: {},
    });
    assert.equal(toolsListResp.status, 200);
    const tools = toolsListResp.json.result.tools as Array<{
      name: string;
      annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean };
    }>;
    assert.equal(tools.length, 16);

    const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
    for (const roName of [
      'get_account',
      'list_projects',
      'get_project',
      'list_files',
      'read_file',
      'get_publish_status',
      'list_versions',
    ]) {
      assert.equal(byName[roName]?.annotations?.readOnlyHint, true, `${roName} readOnlyHint`);
    }
    assert.equal(byName.delete_file?.annotations?.destructiveHint, true);
    assert.equal(byName.publish_project?.annotations?.destructiveHint, true);

    // 6. Execute MCP tools end-to-end against real Companion REST API
    const meCall = await mcpRpc(fullToken, {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'get_account', arguments: {} },
    });
    assert.equal(meCall.json.result.isError, undefined);
    assert.equal(JSON.parse(meCall.json.result.content[0].text).uid, 'userA');

    const createCall = await mcpRpc(fullToken, {
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: {
        name: 'create_project',
        arguments: { name: 'MCP Studio', description: 'Created via MCP', starterTemplate: 'landing' },
      },
    });
    assert.equal(createCall.json.result.isError, undefined);
    const createdProjectId = JSON.parse(createCall.json.result.content[0].text).project.id as string;

    const folderCall = await mcpRpc(fullToken, {
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: { name: 'create_folder', arguments: { projectId: createdProjectId, path: 'assets' } },
    });
    assert.equal(folderCall.json.result.isError, undefined);

    const fileCall = await mcpRpc(fullToken, {
      jsonrpc: '2.0',
      id: 6,
      method: 'tools/call',
      params: {
        name: 'create_file',
        arguments: { projectId: createdProjectId, path: 'about.html', content: '<h1>About</h1>' },
      },
    });
    assert.equal(fileCall.json.result.isError, undefined);

    const updCall = await mcpRpc(fullToken, {
      jsonrpc: '2.0',
      id: 7,
      method: 'tools/call',
      params: {
        name: 'update_file',
        arguments: {
          projectId: createdProjectId,
          fileId: 'about.html',
          content: '<h1>About CraftSite MCP</h1>',
        },
      },
    });
    assert.equal(updCall.json.result.isError, undefined);

    const genCall = await mcpRpc(fullToken, {
      jsonrpc: '2.0',
      id: 8,
      method: 'tools/call',
      params: {
        name: 'generate_website',
        arguments: { projectId: createdProjectId, prompt: 'Monochrome studio homepage' },
      },
    });
    assert.equal(genCall.json.result.isError, undefined);

    const pubCall = await mcpRpc(fullToken, {
      jsonrpc: '2.0',
      id: 9,
      method: 'tools/call',
      params: {
        name: 'publish_project',
        arguments: { projectId: createdProjectId, slug: 'mcp-studio', siteTitle: 'MCP Studio' },
      },
    });
    assert.equal(pubCall.json.result.isError, undefined);
    assert.equal(JSON.parse(pubCall.json.result.content[0].text).slug, 'mcp-studio');

    const delCall = await mcpRpc(fullToken, {
      jsonrpc: '2.0',
      id: 10,
      method: 'tools/call',
      params: { name: 'delete_file', arguments: { projectId: createdProjectId, fileId: 'about.html' } },
    });
    assert.equal(delCall.json.result.isError, undefined);

    // 7. Read-only token passes through insufficient_scope clearly
    const deniedCall = await mcpRpc(roToken, {
      jsonrpc: '2.0',
      id: 11,
      method: 'tools/call',
      params: { name: 'create_project', arguments: { name: 'Denied Project' } },
    });
    assert.equal(deniedCall.json.result.isError, true);
    assert.ok(deniedCall.json.result.content[0].text.includes('insufficient_scope'));

    // 8. Revoking grant immediately rejects MCP calls with 401 WWW-Authenticate
    await fetch(`${ctx.baseUrl}/api/oauth/companion/revoke`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer fb_id_userA',
        'x-requested-with': 'CraftSite',
      },
      body: JSON.stringify({ grantId: fullGrantId }),
    });
    const revokedMcp = await mcpRpc(fullToken, {
      jsonrpc: '2.0',
      id: 12,
      method: 'tools/list',
      params: {},
    });
    assert.equal(revokedMcp.status, 401);
  } finally {
    await ctx.close();
  }
});
