import express from 'express';
import type { Request, Response } from 'express';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { COMPANION_SCOPE_CATALOG } from './types.ts';
import {
  createFirebaseAuthGateway,
  parseSealedCompanionToken,
  sha256Hex,
  timingSafeEqualStr,
  type FirebaseAuthGateway,
} from './security.ts';
import { CompanionRtdbBridge, createFirebaseRtdbTransport } from './rtdbBridge.ts';

export interface CompanionMcpRouterDeps {
  firebaseApiKey: string;
  firebaseDatabaseUrl: string;
  resolveAppUrl: (req: Request) => string;
  resolveInternalApiBaseUrl?: (req: Request) => string;
  authGateway?: FirebaseAuthGateway;
  bridge?: CompanionRtdbBridge;
}

const ALLOWED_MCP_CORS_ORIGINS = new Set([
  'https://chatgpt.com',
  'https://chat.openai.com',
  'https://platform.openai.com',
]);

function isAllowedMcpOrigin(origin: string, baseUrl: string): boolean {
  if (!origin) return false;
  if (ALLOWED_MCP_CORS_ORIGINS.has(origin)) return true;
  try {
    const parsedOrigin = new URL(origin);
    if (parsedOrigin.protocol === 'https:' && parsedOrigin.hostname.endsWith('.chatgpt.com')) {
      return true;
    }
    const parsedBase = new URL(baseUrl);
    if (parsedOrigin.origin === parsedBase.origin) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

function applyMcpCors(req: Request, res: Response, baseUrl: string) {
  const origin = (req.header('origin') || '').trim();
  const allowOrigin = isAllowedMcpOrigin(origin, baseUrl) ? origin : 'https://chatgpt.com';
  res.setHeader('Access-Control-Allow-Origin', allowOrigin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Authorization, Content-Type, Mcp-Session-Id, Accept'
  );
  res.setHeader('Access-Control-Expose-Headers', 'WWW-Authenticate, Mcp-Session-Id');
}

function applyDiscoveryCors(res: Response) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Authorization, Content-Type, Mcp-Session-Id, Accept'
  );
}

function extractBearerToken(req: Request): string | null {
  const auth = req.header('authorization') || '';
  const match = auth.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

function formatRestErrorText(status: number, bodyText: string, parsed: unknown): string {
  if (parsed && typeof parsed === 'object') {
    const rec = parsed as Record<string, unknown>;
    const errCode = typeof rec.error === 'string' ? rec.error : `http_${status}`;
    const errMsg =
      typeof rec.message === 'string'
        ? rec.message
        : `Companion API request failed with HTTP ${status}.`;
    const parts = [`${errCode} (HTTP ${status}): ${errMsg}`];
    if (typeof rec.requiredScope === 'string') {
      parts.push(`Required scope: ${rec.requiredScope}`);
    }
    if (Array.isArray(rec.grantedScopes)) {
      parts.push(`Granted scopes: ${rec.grantedScopes.join(', ') || 'none'}`);
    }
    if (rec.details !== undefined) {
      parts.push(`Details: ${JSON.stringify(rec.details)}`);
    }
    return parts.join('\n');
  }
  return bodyText
    ? `HTTP ${status}: ${bodyText}`
    : `Companion API request failed with HTTP ${status}.`;
}

async function callCompanionRestApi(opts: {
  restBaseUrl: string;
  publicBaseUrl: string;
  authorizationHeader: string;
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  path: string;
  body?: unknown;
}): Promise<
  | { isError?: false; content: Array<{ type: 'text'; text: string }> }
  | { isError: true; content: Array<{ type: 'text'; text: string }> }
> {
  const cleanRestBase = opts.restBaseUrl.replace(/\/+$/, '');
  const targetUrl = `${cleanRestBase}/api/companion/v1${opts.path}`;

  const headers: Record<string, string> = {
    Authorization: opts.authorizationHeader,
    Accept: 'application/json',
  };

  // Preserve public host/proto so liveUrl & previewUrl match external origin over loopback calls
  try {
    const pub = new URL(opts.publicBaseUrl);
    headers['X-Forwarded-Proto'] = pub.protocol.replace(':', '');
    headers['X-Forwarded-Host'] = pub.host;
  } catch {
    // Ignore invalid publicBaseUrl fallback
  }

  let bodyStr: string | undefined;
  if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    bodyStr = JSON.stringify(opts.body);
  }

  try {
    const response = await fetch(targetUrl, {
      method: opts.method,
      headers,
      body: bodyStr,
    });

    const rawText = await response.text();
    let parsed: unknown = null;
    if (rawText) {
      try {
        parsed = JSON.parse(rawText);
      } catch {
        parsed = null;
      }
    }

    if (!response.ok) {
      return {
        isError: true,
        content: [
          {
            type: 'text',
            text: formatRestErrorText(response.status, rawText, parsed),
          },
        ],
      };
    }

    return {
      content: [
        {
          type: 'text',
          text: parsed !== null ? JSON.stringify(parsed, null, 2) : rawText || '{}',
        },
      ],
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to reach CraftSite Companion API.';
    return {
      isError: true,
      content: [{ type: 'text', text: `companion_request_failed: ${msg}` }],
    };
  }
}

const fileOperationSchema = z.object({
  op: z
    .enum([
      'create_folder',
      'create_file',
      'write_file',
      'replace_file',
      'append_file',
      'delete_file',
      'delete_folder',
      'rename_file',
      'move_file',
    ])
    .describe('Atomic file or folder operation type.'),
  path: z.string().optional().describe('Target relative project path (e.g. index.html or assets/css).'),
  content: z.string().optional().describe('File text content for create_file, write_file, or append_file.'),
  search: z.string().optional().describe('Exact text substring to replace when op is replace_file.'),
  replace: z.string().optional().describe('Replacement text when op is replace_file.'),
  newPath: z.string().optional().describe('Destination path when op is rename_file or move_file.'),
});

function createCraftSiteMcpServer(opts: {
  authorizationHeader: string;
  restBaseUrl: string;
  publicBaseUrl: string;
}): McpServer {
  const server = new McpServer(
    {
      name: 'craftsite-companion',
      version: '1.0.0',
    },
    {
      capabilities: {
        tools: {},
      },
    }
  );

  const forward = (
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    path: string,
    body?: unknown
  ) =>
    callCompanionRestApi({
      restBaseUrl: opts.restBaseUrl,
      publicBaseUrl: opts.publicBaseUrl,
      authorizationHeader: opts.authorizationHeader,
      method,
      path,
      body,
    });

  // 1. get_account -> GET /me
  server.registerTool(
    'get_account',
    {
      description: 'Get the authorized CraftSite user account profile, active plan limits, and project counts.',
      annotations: { readOnlyHint: true },
    },
    async () => forward('GET', '/me')
  );

  // 2. list_projects -> GET /projects
  server.registerTool(
    'list_projects',
    {
      description: 'List all CraftSite website projects owned by the authorized user.',
      annotations: { readOnlyHint: true },
    },
    async () => forward('GET', '/projects')
  );

  // 3. create_project -> POST /projects
  server.registerTool(
    'create_project',
    {
      description:
        'Create a new CraftSite website project, optionally using a starter template or generating multi-file code from an AI prompt.',
      inputSchema: {
        name: z.string().min(1).describe('Human-readable project name (e.g. "Studio Portfolio").'),
        description: z.string().optional().describe('Short summary of the website project.'),
        starterTemplate: z
          .enum(['blank', 'landing', 'portfolio'])
          .optional()
          .describe('Optional starter template when no custom files or AI prompt are supplied.'),
        prompt: z
          .string()
          .optional()
          .describe('Optional AI prompt to generate initial multi-file website code.'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    async ({ name, description, starterTemplate, prompt }) =>
      forward('POST', '/projects', {
        name,
        ...(description !== undefined ? { description } : {}),
        ...(starterTemplate !== undefined ? { starterTemplate } : {}),
        ...(prompt !== undefined ? { prompt } : {}),
      })
  );

  // 4. get_project -> GET /projects/:projectId
  server.registerTool(
    'get_project',
    {
      description: 'Inspect a CraftSite project including metadata, quota summary, file manifest, and preview URL.',
      inputSchema: {
        projectId: z.string().min(1).describe('CraftSite project ID.'),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ projectId }) => forward('GET', `/projects/${encodeURIComponent(projectId)}`)
  );

  // 5. list_files -> GET /projects/:projectId/files
  server.registerTool(
    'list_files',
    {
      description: 'List all files and folders inside a CraftSite project.',
      inputSchema: {
        projectId: z.string().min(1).describe('CraftSite project ID.'),
        includeContent: z
          .boolean()
          .optional()
          .describe('Set true to include file contents inline in the listing (default false).'),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ projectId, includeContent }) => {
      const qs = includeContent ? '?includeContent=true' : '';
      return forward('GET', `/projects/${encodeURIComponent(projectId)}/files${qs}`);
    }
  );

  // 6. read_file -> GET /projects/:projectId/files/:fileId
  server.registerTool(
    'read_file',
    {
      description: 'Read a single file record and its content by fileId or normalized relative path.',
      inputSchema: {
        projectId: z.string().min(1).describe('CraftSite project ID.'),
        fileId: z
          .string()
          .min(1)
          .describe('File ID or normalized relative file path (e.g. "index.html" or "assets/css/style.css").'),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ projectId, fileId }) =>
      forward(
        'GET',
        `/projects/${encodeURIComponent(projectId)}/files/${encodeURIComponent(fileId)}`
      )
  );

  // 7. create_file -> POST /projects/:projectId/files
  server.registerTool(
    'create_file',
    {
      description: 'Create or overwrite a file in a CraftSite project.',
      inputSchema: {
        projectId: z.string().min(1).describe('CraftSite project ID.'),
        path: z.string().min(1).describe('Relative project file path (e.g. "assets/css/theme.css").'),
        content: z.string().describe('UTF-8 text or base64 content for the file.'),
        encoding: z
          .enum(['utf8', 'base64'])
          .optional()
          .describe('Content encoding ("utf8" default or "base64").'),
        overwrite: z
          .boolean()
          .optional()
          .describe('Whether to overwrite if the file already exists (default true).'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    async ({ projectId, path, content, encoding, overwrite }) =>
      forward('POST', `/projects/${encodeURIComponent(projectId)}/files`, {
        path,
        content,
        ...(encoding !== undefined ? { encoding } : {}),
        ...(overwrite !== undefined ? { overwrite } : {}),
      })
  );

  // 8. update_file -> PUT /projects/:projectId/files/:fileId
  server.registerTool(
    'update_file',
    {
      description: 'Update the content and/or rename/move an existing project file.',
      inputSchema: {
        projectId: z.string().min(1).describe('CraftSite project ID.'),
        fileId: z
          .string()
          .min(1)
          .describe('Existing file ID or normalized relative file path.'),
        content: z.string().optional().describe('New file content.'),
        newPath: z.string().optional().describe('New relative path to rename or move the file.'),
        encoding: z
          .enum(['utf8', 'base64'])
          .optional()
          .describe('Content encoding ("utf8" or "base64").'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    async ({ projectId, fileId, content, newPath, encoding }) =>
      forward(
        'PUT',
        `/projects/${encodeURIComponent(projectId)}/files/${encodeURIComponent(fileId)}`,
        {
          ...(content !== undefined ? { content } : {}),
          ...(newPath !== undefined ? { newPath } : {}),
          ...(encoding !== undefined ? { encoding } : {}),
        }
      )
  );

  // 9. delete_file -> DELETE /projects/:projectId/files/:fileId
  server.registerTool(
    'delete_file',
    {
      description: 'Delete a file or folder inside a CraftSite project by fileId or relative path.',
      inputSchema: {
        projectId: z.string().min(1).describe('CraftSite project ID.'),
        fileId: z
          .string()
          .min(1)
          .describe('File ID or normalized relative path to delete.'),
      },
      annotations: { readOnlyHint: false, destructiveHint: true },
    },
    async ({ projectId, fileId }) =>
      forward(
        'DELETE',
        `/projects/${encodeURIComponent(projectId)}/files/${encodeURIComponent(fileId)}`
      )
  );

  // 10. create_folder -> POST /projects/:projectId/folders
  server.registerTool(
    'create_folder',
    {
      description: 'Create a folder (and any missing parent folders) inside a CraftSite project.',
      inputSchema: {
        projectId: z.string().min(1).describe('CraftSite project ID.'),
        path: z.string().min(1).describe('Relative folder path (e.g. "assets/images").'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    async ({ projectId, path }) =>
      forward('POST', `/projects/${encodeURIComponent(projectId)}/folders`, { path })
  );

  // 11. apply_operations -> POST /projects/:projectId/operations
  server.registerTool(
    'apply_operations',
    {
      description:
        'Apply an atomic batch of file/folder operations or update the website via an AI prompt while preserving untouched files.',
      inputSchema: {
        projectId: z.string().min(1).describe('CraftSite project ID.'),
        summary: z.string().optional().describe('Human-readable summary of the changes.'),
        prompt: z
          .string()
          .optional()
          .describe('Natural language instruction to generate or update the website.'),
        operations: z
          .array(fileOperationSchema)
          .optional()
          .describe('Ordered array of atomic file and folder operations.'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    async ({ projectId, summary, prompt, operations }) =>
      forward('POST', `/projects/${encodeURIComponent(projectId)}/operations`, {
        ...(summary !== undefined ? { summary } : {}),
        ...(prompt !== undefined ? { prompt } : {}),
        ...(operations !== undefined ? { operations } : {}),
      })
  );

  // 12. generate_website -> POST /projects/:projectId/generate
  server.registerTool(
    'generate_website',
    {
      description: 'Generate or update website code inside a CraftSite project using an AI prompt.',
      inputSchema: {
        projectId: z.string().min(1).describe('CraftSite project ID.'),
        prompt: z
          .string()
          .min(1)
          .describe('Detailed natural-language prompt describing the website to generate or update.'),
        summary: z.string().optional().describe('Optional summary label for operation history.'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    async ({ projectId, prompt, summary }) =>
      forward('POST', `/projects/${encodeURIComponent(projectId)}/generate`, {
        prompt,
        ...(summary !== undefined ? { summary } : {}),
      })
  );

  // 13. publish_project -> POST /projects/:projectId/publish
  server.registerTool(
    'publish_project',
    {
      description:
        'Publish a CraftSite project to a public URL slug or update a previously published live website.',
      inputSchema: {
        projectId: z.string().min(1).describe('CraftSite project ID.'),
        slug: z
          .string()
          .optional()
          .describe('Desired public URL slug (e.g. "acme-studio"). Uses existing slug if omitted.'),
        siteTitle: z.string().optional().describe('Public site title shown in CraftSite directory.'),
      },
      annotations: { readOnlyHint: false, destructiveHint: true },
    },
    async ({ projectId, slug, siteTitle }) =>
      forward('POST', `/projects/${encodeURIComponent(projectId)}/publish`, {
        ...(slug !== undefined ? { slug } : {}),
        ...(siteTitle !== undefined ? { siteTitle } : {}),
      })
  );

  // 14. get_publish_status -> GET /projects/:projectId/publish-status
  server.registerTool(
    'get_publish_status',
    {
      description: 'Check the current publishing status, public slug, and live URL for a project.',
      inputSchema: {
        projectId: z.string().min(1).describe('CraftSite project ID.'),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ projectId }) =>
      forward('GET', `/projects/${encodeURIComponent(projectId)}/publish-status`)
  );

  // 15. list_versions -> GET /projects/:projectId/versions
  server.registerTool(
    'list_versions',
    {
      description: 'List saved project version checkpoints when supported by the user plan.',
      inputSchema: {
        projectId: z.string().min(1).describe('CraftSite project ID.'),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ projectId }) =>
      forward('GET', `/projects/${encodeURIComponent(projectId)}/versions`)
  );

  // 16. create_version -> POST /projects/:projectId/versions
  server.registerTool(
    'create_version',
    {
      description:
        'Create or restore a project version checkpoint when supported by the user plan.',
      inputSchema: {
        projectId: z.string().min(1).describe('CraftSite project ID.'),
        action: z
          .enum(['create', 'restore'])
          .optional()
          .describe('Action to perform: "create" (default) or "restore".'),
        versionId: z
          .string()
          .optional()
          .describe('Target version ID (required when action is "restore").'),
        name: z.string().optional().describe('Version checkpoint name.'),
        description: z.string().optional().describe('Version checkpoint description.'),
        summary: z.string().optional().describe('Change summary for the checkpoint.'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    async ({ projectId, action, versionId, name, description, summary }) =>
      forward('POST', `/projects/${encodeURIComponent(projectId)}/versions`, {
        ...(action !== undefined ? { action } : {}),
        ...(versionId !== undefined ? { versionId } : {}),
        ...(name !== undefined ? { name } : {}),
        ...(description !== undefined ? { description } : {}),
        ...(summary !== undefined ? { summary } : {}),
      })
  );

  return server;
}

export function createCompanionMcpRouter(deps: CompanionMcpRouterDeps): express.Router {
  const router = express.Router();
  const authGateway = deps.authGateway || createFirebaseAuthGateway(deps.firebaseApiKey);
  const bridge =
    deps.bridge ||
    new CompanionRtdbBridge(createFirebaseRtdbTransport(deps.firebaseDatabaseUrl));

  async function validateBearerAccessToken(token: string | null): Promise<{
    valid: boolean;
    code?: string;
    message?: string;
  }> {
    if (!token) {
      return {
        valid: false,
        code: 'unauthorized',
        message: 'Missing Authorization: Bearer <access_token> header.',
      };
    }

    const envelope = parseSealedCompanionToken(token, 'access');
    if (!envelope) {
      return {
        valid: false,
        code: 'invalid_token',
        message: 'Access token is invalid or malformed.',
      };
    }

    let fbIdToken: string;
    try {
      const exchanged = await authGateway.exchangeRefreshToken(envelope.fbRefreshToken);
      if (exchanged.uid !== envelope.uid) {
        return {
          valid: false,
          code: 'invalid_token',
          message: 'User identity mismatch on Companion access token.',
        };
      }
      fbIdToken = exchanged.idToken;
    } catch {
      return {
        valid: false,
        code: 'invalid_token',
        message: 'Companion authorization session could not be verified. Re-authorize the connection.',
      };
    }

    const grant = await bridge
      .getGrant(envelope.uid, envelope.grantId, fbIdToken)
      .catch(() => null);
    if (!grant || grant.status !== 'active') {
      return {
        valid: false,
        code: 'token_revoked',
        message: 'This Companion access grant has been revoked or does not exist.',
      };
    }

    const presentedHash = sha256Hex(token);
    if (!grant.accessTokenHash || !timingSafeEqualStr(presentedHash, grant.accessTokenHash)) {
      return {
        valid: false,
        code: 'invalid_token',
        message: 'Access token has expired or been rotated.',
      };
    }

    if (Date.now() > grant.accessExpiresAt) {
      return {
        valid: false,
        code: 'token_expired',
        message: 'Access token expired. Use your refresh_token at /api/oauth/companion/token.',
      };
    }

    return { valid: true };
  }

  // RFC 9728 OAuth 2.0 Protected Resource Metadata
  router.options(
    ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp'],
    (_req: Request, res: Response) => {
      applyDiscoveryCors(res);
      res.status(204).end();
    }
  );

  router.get(
    ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp'],
    (req: Request, res: Response) => {
      applyDiscoveryCors(res);
      const baseUrl = deps.resolveAppUrl(req).replace(/\/+$/, '');
      res.json({
        resource: `${baseUrl}/mcp`,
        authorization_servers: [baseUrl],
        bearer_methods_supported: ['header'],
        scopes_supported: COMPANION_SCOPE_CATALOG.map((s) => s.scope),
      });
    }
  );

  // CORS Preflight for /mcp
  router.options('/mcp', (req: Request, res: Response) => {
    const baseUrl = deps.resolveAppUrl(req).replace(/\/+$/, '');
    applyMcpCors(req, res, baseUrl);
    res.status(204).end();
  });

  // Stateless JSON Streamable HTTP does not support GET SSE streams or DELETE session teardown
  router.get('/mcp', (req: Request, res: Response) => {
    const baseUrl = deps.resolveAppUrl(req).replace(/\/+$/, '');
    applyMcpCors(req, res, baseUrl);
    res.setHeader('Allow', 'POST, OPTIONS');
    res.status(405).json({
      jsonrpc: '2.0',
      error: {
        code: -32000,
        message: 'Method not allowed. CraftSite MCP operates in stateless POST JSON mode.',
      },
      id: null,
    });
  });

  router.delete('/mcp', (req: Request, res: Response) => {
    const baseUrl = deps.resolveAppUrl(req).replace(/\/+$/, '');
    applyMcpCors(req, res, baseUrl);
    res.setHeader('Allow', 'POST, OPTIONS');
    res.status(405).json({
      jsonrpc: '2.0',
      error: {
        code: -32000,
        message: 'Method not allowed. CraftSite MCP operates in stateless mode without sessions.',
      },
      id: null,
    });
  });

  // Stateless Streamable HTTP MCP endpoint
  router.post('/mcp', async (req: Request, res: Response) => {
    const baseUrl = deps.resolveAppUrl(req).replace(/\/+$/, '');
    applyMcpCors(req, res, baseUrl);

    const token = extractBearerToken(req);
    const authCheck = await validateBearerAccessToken(token);
    if (!authCheck.valid) {
      res.setHeader(
        'WWW-Authenticate',
        `Bearer resource_metadata="${baseUrl}/.well-known/oauth-protected-resource"`
      );
      res.status(401).json({
        error: authCheck.code || 'unauthorized',
        message: authCheck.message || 'Authentication required.',
      });
      return;
    }

    const authorizationHeader = `Bearer ${token}`;
    const restBaseUrl = (
      deps.resolveInternalApiBaseUrl ? deps.resolveInternalApiBaseUrl(req) : baseUrl
    ).replace(/\/+$/, '');

    // Normalize Accept header when a client sends application/json or */* without text/event-stream,
    // since StreamableHTTPServerTransport checks for both media types even when enableJsonResponse is true.
    const acceptHeader = (req.headers.accept || '').toLowerCase();
    if (
      !acceptHeader ||
      acceptHeader.includes('*/*') ||
      (acceptHeader.includes('application/json') && !acceptHeader.includes('text/event-stream'))
    ) {
      req.headers.accept = 'application/json, text/event-stream';
    }

    const server = createCraftSiteMcpServer({
      authorizationHeader,
      restBaseUrl,
      publicBaseUrl: baseUrl,
    });
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });

    res.on('close', () => {
      void transport.close().catch(() => {});
      void server.close().catch(() => {});
    });

    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (err) {
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: '2.0',
          error: {
            code: -32603,
            message: err instanceof Error ? err.message : 'Internal CraftSite MCP server error.',
          },
          id: null,
        });
      }
    }
  });

  return router;
}
