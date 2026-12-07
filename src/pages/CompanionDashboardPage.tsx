import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  ExternalLink,
  HelpCircle,
  KeyRound,
  Plug,
  RefreshCw,
  Server,
  ShieldCheck,
  ShieldOff,
  Trash2,
  XCircle,
} from 'lucide-react';
import { AppShell } from '../layouts/AppShell';
import { useAuth } from '../contexts/AuthContext';
import {
  listCompanionAuditLogs,
  listCompanionGrants,
  revokeCompanionGrant,
  type SanitizedCompanionGrant,
} from '../services/integrations/companionService';
import {
  COMPANION_SCOPE_CATALOG,
  PERMISSION_PRESETS,
  type CompanionAuditEntry,
} from '../../server/companion/types';

type SetupTabId = 'mcp' | 'actions';

interface ConnectionCheckItem {
  id: string;
  label: string;
  url: string;
  ok: boolean;
  statusText: string;
  hint?: string;
}

const COMPANION_ENDPOINT_CATALOG: Array<{
  method: string;
  path: string;
  purpose: string;
}> = [
  { method: 'POST / OPTIONS', path: '/mcp', purpose: 'Stateless Streamable HTTP Remote MCP Server for ChatGPT' },
  {
    method: 'GET',
    path: '/.well-known/oauth-protected-resource',
    purpose: 'RFC 9728 OAuth Protected Resource metadata pointing to /mcp',
  },
  {
    method: 'GET',
    path: '/.well-known/oauth-authorization-server',
    purpose: 'RFC 8414 OAuth 2.0 Authorization Server & PKCE discovery',
  },
  {
    method: 'GET',
    path: '/.well-known/openapi.json',
    purpose: 'OpenAPI 3.1 specification (also at /api/companion/v1/openapi.json)',
  },
  { method: 'GET', path: '/oauth/authorize', purpose: 'OAuth 2.0 interactive consent UI' },
  {
    method: 'POST',
    path: '/api/oauth/companion/token',
    purpose: 'OAuth 2.0 authorization_code + PKCE & refresh_token exchange',
  },
  {
    method: 'POST',
    path: '/api/oauth/companion/revoke',
    purpose: 'RFC 7009 token & dashboard grant revocation',
  },
  { method: 'GET', path: '/api/health', purpose: 'Server health probe' },
  { method: 'GET', path: '/api/companion/v1/me', purpose: 'Authorized user profile & plan quotas' },
  { method: 'GET', path: '/api/companion/v1/projects', purpose: 'List user CraftSite projects' },
  { method: 'POST', path: '/api/companion/v1/projects', purpose: 'Create project (starter or AI prompt)' },
  { method: 'GET', path: '/api/companion/v1/projects/{projectId}', purpose: 'Inspect project metadata & manifest' },
  { method: 'GET', path: '/api/companion/v1/projects/{projectId}/files', purpose: 'List files & folders in project' },
  { method: 'POST', path: '/api/companion/v1/projects/{projectId}/files', purpose: 'Create or overwrite project file' },
  {
    method: 'GET',
    path: '/api/companion/v1/projects/{projectId}/files/{fileId}',
    purpose: 'Read a single file by ID or relative path',
  },
  {
    method: 'PUT',
    path: '/api/companion/v1/projects/{projectId}/files/{fileId}',
    purpose: 'Update content or rename/move a file',
  },
  {
    method: 'DELETE',
    path: '/api/companion/v1/projects/{projectId}/files/{fileId}',
    purpose: 'Delete a file or folder',
  },
  {
    method: 'POST',
    path: '/api/companion/v1/projects/{projectId}/folders',
    purpose: 'Create folder hierarchy inside project',
  },
  {
    method: 'POST',
    path: '/api/companion/v1/projects/{projectId}/operations',
    purpose: 'Apply atomic batch file operations or AI update',
  },
  {
    method: 'POST',
    path: '/api/companion/v1/projects/{projectId}/generate',
    purpose: 'Generate or update website code from AI prompt',
  },
  {
    method: 'POST',
    path: '/api/companion/v1/projects/{projectId}/publish',
    purpose: 'Publish or update live CraftSite site slug',
  },
  {
    method: 'GET',
    path: '/api/companion/v1/projects/{projectId}/publish-status',
    purpose: 'Check live publishing status & URL',
  },
  {
    method: 'GET',
    path: '/api/companion/v1/projects/{projectId}/versions',
    purpose: 'List saved version checkpoints (Premium)',
  },
  {
    method: 'POST',
    path: '/api/companion/v1/projects/{projectId}/versions',
    purpose: 'Create or restore a version checkpoint (Premium)',
  },
];

const TROUBLESHOOTING_ITEMS = [
  {
    symptom: '"Couldn\'t discover OAuth settings"',
    fix: 'Ensure the ChatGPT MCP Connector URL field is set to the /mcp URL (not openapi.json). Open "OAuth advanced settings" if your workspace requires explicit Auth/Token URLs.',
  },
  {
    symptom: '401 error or redirect to a sign-in / gateway page',
    fix: 'Deploy the app and make sure the shared app URL is public without an external sign-in proxy blocking /.well-known/* or /mcp.',
  },
  {
    symptom: 'Token expired or invalid after server restart',
    fix: 'Set a persistent COMPANION_SESSION_SECRET in Settings > Secrets so encrypted Companion tokens remain valid across restarts.',
  },
  {
    symptom: 'Wrong redirect or callback error during authorization',
    fix: 'Use the exact callback URL shown by ChatGPT as-is. Do not alter or pre-register it—CraftSite validates and accepts any valid HTTPS callback URL.',
  },
];

async function copyTextSafely(value: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      // Fallback below
    }
  }
  if (typeof document !== 'undefined') {
    try {
      const ta = document.createElement('textarea');
      ta.value = value;
      ta.setAttribute('readonly', 'true');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
  return false;
}

function CopyableField({
  label,
  value,
  note,
  copyId,
  copiedKey,
  onCopy,
}: {
  label: string;
  value: string;
  note?: string;
  copyId: string;
  copiedKey: string | null;
  onCopy: (key: string, value: string) => void;
}) {
  const isCopied = copiedKey === copyId;
  return (
    <div className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/40 space-y-1.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">{label}</p>
          {note && <p className="text-[11px] text-zinc-500 leading-snug">{note}</p>}
        </div>
        <button
          type="button"
          aria-label={`Copy ${label}`}
          onClick={() => onCopy(copyId, value)}
          className="inline-flex items-center gap-1.5 min-h-[34px] px-2.5 py-1 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-[11px] font-semibold shrink-0 hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors"
        >
          {isCopied ? (
            <>
              <Check className="w-3.5 h-3.5" />
              <span>Copied!</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <div className="px-2.5 py-2 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono text-xs text-zinc-900 dark:text-zinc-100 break-all select-all">
        {value}
      </div>
    </div>
  );
}

export function CompanionDashboardPage() {
  const { activePlan } = useAuth();
  const [searchParams] = useSearchParams();
  const [grants, setGrants] = useState<SanitizedCompanionGrant[]>([]);
  const [auditLogs, setAuditLogs] = useState<CompanionAuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyGrantId, setBusyGrantId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [auditFilter, setAuditFilter] = useState<'all' | CompanionAuditEntry['category']>('all');

  // ChatGPT Setup & Diagnostics UI State
  const [activeTab, setActiveTab] = useState<SetupTabId>('mcp');
  const [endpointsOpen, setEndpointsOpen] = useState(false);
  const [troubleshootingOpen, setTroubleshootingOpen] = useState(false);
  const [testingConnection, setTestingConnection] = useState(false);
  const [connectionChecks, setConnectionChecks] = useState<ConnectionCheckItem[] | null>(null);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const mcpUrl = `${origin}/mcp`;
  const protectedResourceUrl = `${origin}/.well-known/oauth-protected-resource`;
  const metadataUrl = `${origin}/.well-known/oauth-authorization-server`;
  const openApiWellKnownUrl = `${origin}/.well-known/openapi.json`;
  const openApiUrl = `${origin}/api/companion/v1/openapi.json`;
  const authUrl = `${origin}/oauth/authorize`;
  const tokenUrl = `${origin}/api/oauth/companion/token`;

  const selfTestCode = searchParams.get('code');
  const selfTestError = searchParams.get('error');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [gList, lList] = await Promise.all([
        listCompanionGrants(),
        listCompanionAuditLogs(),
      ]);
      setGrants(gList);
      setAuditLogs(lList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Companion connections.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCopy = useCallback(async (key: string, value: string) => {
    const ok = await copyTextSafely(value);
    if (ok) {
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1800);
    }
  }, []);

  const handleCopyAllSettings = useCallback(async () => {
    const plainText =
      activeTab === 'mcp'
        ? [
            'CraftSite — ChatGPT MCP Connector Settings',
            '==========================================',
            '1. Name: CraftSite',
            '2. Description: Build, edit and publish CraftSite websites',
            `3. MCP Server URL: ${mcpUrl}`,
            '4. Authentication: OAuth',
            '',
            'OAuth Advanced Settings:',
            '- Registration method: User-Defined OAuth Client',
            '- OAuth client ID: chatgpt-companion',
            '- OAuth client secret: craftsite',
            '- Token endpoint auth method: client_secret_post',
            '- Default scopes: full_access',
            `- Auth URL: ${authUrl}`,
            `- Token URL: ${tokenUrl}`,
            '- PKCE: enabled (S256)',
            '- OIDC: leave disabled',
            '- Callback URL: use the callback URL shown by ChatGPT (auto-accepted)',
            '',
            'Discovery Metadata:',
            `- Protected Resource Metadata: ${protectedResourceUrl}`,
            `- Authorization Server Metadata: ${metadataUrl}`,
            '',
            'Test prompt: List my CraftSite projects',
          ].join('\n')
        : [
            'CraftSite — ChatGPT Custom GPT Actions Settings',
            '=================================================',
            `Import Schema URL: ${openApiWellKnownUrl}`,
            'Authentication: OAuth',
            '- Client ID: chatgpt-companion',
            '- Client Secret: craftsite',
            `- Authorization URL: ${authUrl}`,
            `- Token URL: ${tokenUrl}`,
            '- Scope: full_access',
            '- Token Exchange Method: Default (POST request)',
            '',
            'Test prompt: List my CraftSite projects',
          ].join('\n');

    await handleCopy('copy_all_settings', plainText);
  }, [activeTab, authUrl, handleCopy, mcpUrl, metadataUrl, openApiWellKnownUrl, protectedResourceUrl, tokenUrl]);

  const handleTestConnection = async () => {
    setTestingConnection(true);
    const targets: Array<{
      id: string;
      label: string;
      url: string;
      validate: (data: Record<string, unknown>) => boolean;
      failHint: string;
    }> = [
      {
        id: 'health',
        label: 'Server Health (/api/health)',
        url: `${origin}/api/health`,
        validate: (d) => Boolean(d && d.ok === true),
        failHint: 'Ensure the CraftSite Node server is running and deployed cleanly.',
      },
      {
        id: 'prm',
        label: 'MCP Protected Resource Metadata (/.well-known/oauth-protected-resource)',
        url: protectedResourceUrl,
        validate: (d) =>
          Boolean(d && typeof d.resource === 'string' && d.resource.endsWith('/mcp')),
        failHint:
          'Deploy the app and make sure the URL is public without an auth gateway blocking /.well-known routes.',
      },
      {
        id: 'asm',
        label: 'OAuth Server Metadata (/.well-known/oauth-authorization-server)',
        url: metadataUrl,
        validate: (d) =>
          Boolean(
            d &&
              typeof d.authorization_endpoint === 'string' &&
              typeof d.token_endpoint === 'string'
          ),
        failHint:
          'Deploy the app and verify /.well-known/oauth-authorization-server returns JSON instead of an HTML login page.',
      },
    ];

    const results: ConnectionCheckItem[] = [];
    for (const item of targets) {
      try {
        const res = await fetch(item.url, { headers: { Accept: 'application/json' } });
        const contentType = res.headers.get('content-type') || '';
        if (!res.ok) {
          results.push({
            id: item.id,
            label: item.label,
            url: item.url,
            ok: false,
            statusText: `HTTP ${res.status}`,
            hint: item.failHint,
          });
          continue;
        }
        if (!contentType.includes('application/json')) {
          results.push({
            id: item.id,
            label: item.label,
            url: item.url,
            ok: false,
            statusText: `Expected JSON, received ${contentType || 'HTML/unknown'}`,
            hint: item.failHint,
          });
          continue;
        }
        const json = (await res.json()) as Record<string, unknown>;
        const valid = item.validate(json);
        results.push({
          id: item.id,
          label: item.label,
          url: item.url,
          ok: valid,
          statusText: valid ? `HTTP ${res.status} OK (JSON verified)` : 'Unexpected metadata payload',
          hint: valid ? undefined : item.failHint,
        });
      } catch (err) {
        results.push({
          id: item.id,
          label: item.label,
          url: item.url,
          ok: false,
          statusText: err instanceof Error ? err.message : 'Network request failed',
          hint: item.failHint,
        });
      }
    }

    setConnectionChecks(results);
    setTestingConnection(false);
  };

  const handleRevoke = async (grant: SanitizedCompanionGrant) => {
    setBusyGrantId(grant.grantId);
    setError(null);
    setNotice(null);
    try {
      await revokeCompanionGrant(grant.grantId);
      setNotice(
        `Revoked access for ${grant.clientName}. All active tokens for this grant are invalidated immediately.`
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke connection.');
    } finally {
      setBusyGrantId(null);
    }
  };

  const activeCount = useMemo(
    () => grants.filter((g) => g.status === 'active').length,
    [grants]
  );

  const filteredLogs = useMemo(() => {
    if (auditFilter === 'all') return auditLogs;
    return auditLogs.filter((l) => l.category === auditFilter);
  }, [auditFilter, auditLogs]);

  const testConsentUrl = useMemo(() => {
    const p = new URLSearchParams({
      client_id: 'chatgpt-companion',
      redirect_uri: `${origin}/settings/integrations/companion`,
      response_type: 'code',
      scope: 'account:read projects:read projects:create files:read files:write projects:publish',
      state: 'companion-self-check',
    });
    return `/oauth/authorize?${p.toString()}`;
  }, [origin]);

  return (
    <AppShell
      title="CraftSite Companion & AI Agent OAuth"
      breadcrumb="CraftSite / Settings / Integrations / Companion"
      actions={
        <button
          type="button"
          onClick={() => void loadData()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900 disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      }
    >
      <div className="max-w-6xl space-y-6">
        {selfTestCode && (
          <div className="p-4 rounded-xl border border-zinc-950 dark:border-white bg-zinc-50 dark:bg-zinc-900 text-xs flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-semibold">OAuth Consent Callback Verified</p>
              <p className="text-zinc-600 dark:text-zinc-400 font-mono mt-0.5">
                Authorization code issued: {selfTestCode.slice(0, 18)}…
              </p>
            </div>
            <Link
              to="/settings/integrations/companion"
              className="px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 font-semibold"
            >
              Clear Notice
            </Link>
          </div>
        )}

        {selfTestError && (
          <div className="p-4 rounded-xl border border-zinc-400 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 text-xs">
            OAuth consent flow returned <code className="font-mono">{selfTestError}</code>.
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="p-3.5 rounded-xl border border-zinc-950 dark:border-zinc-200 bg-zinc-100 dark:bg-zinc-900 text-xs"
          >
            {error}
          </div>
        )}
        {notice && (
          <div className="p-3.5 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 text-xs">
            {notice}
          </div>
        )}

        {/* Metrics Summary */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
            <p className="text-[11px] font-mono text-zinc-500">Active AI Connections</p>
            <p className="font-display text-2xl font-bold mt-1 tabular-nums">{activeCount}</p>
          </div>
          <div className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
            <p className="text-[11px] font-mono text-zinc-500">Total Grants</p>
            <p className="font-display text-2xl font-bold mt-1 tabular-nums">{grants.length}</p>
          </div>
          <div className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
            <p className="text-[11px] font-mono text-zinc-500">API &amp; OAuth Events</p>
            <p className="font-display text-2xl font-bold mt-1 tabular-nums">{auditLogs.length}</p>
          </div>
          <div className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
            <p className="text-[11px] font-mono text-zinc-500">Account Plan</p>
            <p className="font-display text-lg font-bold mt-1 truncate">{activePlan.name}</p>
          </div>
        </div>

        {/* Connect CraftSite to ChatGPT Setup Guide */}
        <section
          aria-labelledby="connect-chatgpt-heading"
          className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-4 sm:p-6 space-y-5"
        >
          <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 flex items-center justify-center shrink-0">
                <Bot className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h2 id="connect-chatgpt-heading" className="font-display text-base sm:text-lg font-bold">
                  Connect CraftSite to ChatGPT
                </h2>
                <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1 leading-relaxed">
                  Connect your account via the stateless Remote MCP Server at{' '}
                  <code className="font-mono px-1 py-0.5 rounded bg-zinc-100 dark:bg-zinc-900 break-all">
                    {mcpUrl}
                  </code>{' '}
                  or import the OpenAPI 3.1 schema for Custom GPT Actions. All URLs update automatically for your current domain.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleCopyAllSettings()}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900"
              >
                {copiedKey === 'copy_all_settings' ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy all settings</span>
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={testingConnection}
                onClick={() => void handleTestConnection()}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900 disabled:opacity-50"
              >
                <Plug className={`w-3.5 h-3.5 ${testingConnection ? 'animate-pulse' : ''}`} />
                <span>{testingConnection ? 'Testing…' : 'Test connection'}</span>
              </button>

              <Link
                to={testConsentUrl}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Test OAuth Consent</span>
              </Link>
            </div>
          </div>

          {/* Connection Diagnostics Results */}
          {connectionChecks && (
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/40 p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold">Live Endpoint &amp; Discovery Check</p>
                <a
                  href="/api/companion/v1/openapi.json"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-mono underline text-zinc-600 dark:text-zinc-400"
                >
                  <span>OpenAPI JSON</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
              <div className="space-y-2">
                {connectionChecks.map((check) => (
                  <div
                    key={check.id}
                    className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 flex items-start gap-2.5 text-xs"
                  >
                    {check.ok ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <XCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold">{check.label}</span>
                        <span className="font-mono text-[11px] text-zinc-500">
                          {check.statusText}
                        </span>
                      </div>
                      <p className="font-mono text-[11px] text-zinc-500 break-all">{check.url}</p>
                      {!check.ok && check.hint && (
                        <p className="text-[11px] text-red-700 dark:text-red-300 pt-0.5">
                          Hint: {check.hint}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Security Warning */}
          <div className="p-3.5 rounded-xl border border-zinc-950 dark:border-zinc-200 bg-zinc-50 dark:bg-zinc-900/60 flex items-start gap-2.5 text-xs">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-semibold">Security Warning</p>
              <p className="text-zinc-700 dark:text-zinc-300 leading-relaxed">
                Only connect CraftSite with a ChatGPT account you trust. Granting{' '}
                <code className="font-mono px-1 py-0.5 rounded bg-zinc-200 dark:bg-zinc-800">
                  full_access
                </code>{' '}
                allows ChatGPT to edit, delete, and publish live websites on your behalf. Use{' '}
                <strong>Read only</strong> (<code className="font-mono">account:read projects:read files:read</code>) for safer inspection, and revoke access anytime from the Connected AI Agents list below.
              </p>
            </div>
          </div>

          {/* Tabs: MCP Connector vs Custom GPT Actions */}
          <div
            role="tablist"
            aria-label="ChatGPT connection method"
            className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-1 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-100/70 dark:bg-zinc-900/60"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'mcp'}
              onClick={() => setActiveTab('mcp')}
              className={`min-h-[42px] px-4 py-2 rounded-lg text-xs font-semibold text-left sm:text-center transition-colors ${
                activeTab === 'mcp'
                  ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 shadow-xs'
                  : 'text-zinc-700 dark:text-zinc-300 hover:bg-white/60 dark:hover:bg-zinc-950/60'
              }`}
            >
              MCP Connector (Recommended)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'actions'}
              onClick={() => setActiveTab('actions')}
              className={`min-h-[42px] px-4 py-2 rounded-lg text-xs font-semibold text-left sm:text-center transition-colors ${
                activeTab === 'actions'
                  ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 shadow-xs'
                  : 'text-zinc-700 dark:text-zinc-300 hover:bg-white/60 dark:hover:bg-zinc-950/60'
              }`}
            >
              Custom GPT Actions
            </button>
          </div>

          {/* TAB 1: MCP Connector (Recommended) */}
          {activeTab === 'mcp' ? (
            <div role="tabpanel" className="space-y-4">
              <div className="p-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/30 text-xs">
                <span className="font-semibold">Where to open in ChatGPT:</span>{' '}
                <span className="font-mono text-zinc-700 dark:text-zinc-300">
                  ChatGPT &gt; Settings &gt; Apps/Connectors &gt; Create (custom MCP connector)
                </span>
              </div>

              <ol className="space-y-3 text-xs">
                <li className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-2">
                  <p className="font-semibold">Step 1 &amp; 2 — Connector Name &amp; Description</p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <CopyableField
                      label="1. Name"
                      value="CraftSite"
                      copyId="mcp_name"
                      copiedKey={copiedKey}
                      onCopy={handleCopy}
                    />
                    <CopyableField
                      label="2. Description"
                      value="Build, edit and publish CraftSite websites"
                      copyId="mcp_desc"
                      copiedKey={copiedKey}
                      onCopy={handleCopy}
                    />
                  </div>
                </li>

                <li className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-2">
                  <p className="font-semibold">Step 3 &amp; 4 — MCP Server URL &amp; Authentication</p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <CopyableField
                      label="3. MCP Server URL"
                      value={mcpUrl}
                      note="Stateless Streamable HTTP endpoint (do not paste openapi.json here)."
                      copyId="mcp_url"
                      copiedKey={copiedKey}
                      onCopy={handleCopy}
                    />
                    <CopyableField
                      label="4. Authentication"
                      value="OAuth"
                      copyId="mcp_auth"
                      copiedKey={copiedKey}
                      onCopy={handleCopy}
                    />
                  </div>
                </li>

                <li className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-3">
                  <div>
                    <p className="font-semibold">Step 5 — Open &quot;OAuth advanced settings&quot; and set:</p>
                    <p className="text-[11px] text-zinc-500 mt-0.5">
                      Copy each field below into ChatGPT&apos;s OAuth advanced configuration panel.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <CopyableField
                      label="Registration method"
                      value="User-Defined OAuth Client"
                      copyId="mcp_reg"
                      copiedKey={copiedKey}
                      onCopy={handleCopy}
                    />
                    <CopyableField
                      label="OAuth client ID"
                      value="chatgpt-companion"
                      copyId="mcp_client_id"
                      copiedKey={copiedKey}
                      onCopy={handleCopy}
                    />
                    <CopyableField
                      label="OAuth client secret"
                      value="craftsite"
                      note="Any non-empty value; the server does not validate it."
                      copyId="mcp_client_secret"
                      copiedKey={copiedKey}
                      onCopy={handleCopy}
                    />
                    <CopyableField
                      label="Token endpoint auth method"
                      value="client_secret_post"
                      copyId="mcp_token_method"
                      copiedKey={copiedKey}
                      onCopy={handleCopy}
                    />
                    <CopyableField
                      label="Default scopes"
                      value="full_access"
                      note="Or use 'account:read projects:read files:read' for Read only."
                      copyId="mcp_scopes"
                      copiedKey={copiedKey}
                      onCopy={handleCopy}
                    />
                    <CopyableField
                      label="Auth URL"
                      value={authUrl}
                      copyId="mcp_auth_url"
                      copiedKey={copiedKey}
                      onCopy={handleCopy}
                    />
                    <CopyableField
                      label="Token URL"
                      value={tokenUrl}
                      copyId="mcp_token_url"
                      copiedKey={copiedKey}
                      onCopy={handleCopy}
                    />
                    <CopyableField
                      label="PKCE"
                      value="enabled (S256)"
                      copyId="mcp_pkce"
                      copiedKey={copiedKey}
                      onCopy={handleCopy}
                    />
                    <CopyableField
                      label="OIDC"
                      value="leave disabled"
                      copyId="mcp_oidc"
                      copiedKey={copiedKey}
                      onCopy={handleCopy}
                    />
                    <div className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/40 space-y-1">
                      <p className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">
                        Callback URL
                      </p>
                      <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                        Shown by ChatGPT — <strong>do not register it anywhere</strong>. The CraftSite server accepts any valid HTTPS redirect URI.
                      </p>
                    </div>
                  </div>
                </li>

                <li className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-1.5">
                  <p className="font-semibold">Step 6 — Authorize &amp; Allow</p>
                  <p className="text-zinc-600 dark:text-zinc-400 leading-relaxed">
                    Tick <strong>&quot;I understand and want to continue&quot;</strong>, tap <strong>Create</strong>, then tap <strong>Sign in</strong>, log in to your CraftSite account, review the requested scopes, and press <strong>Approve Authorization / Allow</strong>.
                  </p>
                </li>

                <li className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-2">
                  <p className="font-semibold">Step 7 — Try your first prompt in ChatGPT</p>
                  <CopyableField
                    label="Test prompt"
                    value="List my CraftSite projects"
                    copyId="mcp_test_prompt"
                    copiedKey={copiedKey}
                    onCopy={handleCopy}
                  />
                </li>
              </ol>
            </div>
          ) : (
            /* TAB 2: Custom GPT Actions */
            <div role="tabpanel" className="space-y-4">
              <div className="p-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/30 text-xs">
                <span className="font-semibold">Where to open in ChatGPT:</span>{' '}
                <span className="font-mono text-zinc-700 dark:text-zinc-300">
                  ChatGPT &gt; Create GPT &gt; Configure &gt; Create new action
                </span>
              </div>

              <ol className="space-y-3 text-xs">
                <li className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-2">
                  <p className="font-semibold">Step 1 — Import OpenAPI 3.1 Schema from URL</p>
                  <CopyableField
                    label="Import schema from URL"
                    value={openApiWellKnownUrl}
                    note={`Also available at ${openApiUrl}`}
                    copyId="actions_openapi_url"
                    copiedKey={copiedKey}
                    onCopy={handleCopy}
                  />
                </li>

                <li className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-3">
                  <p className="font-semibold">Step 2 — Set Authentication to OAuth</p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <CopyableField
                      label="Client ID"
                      value="chatgpt-companion"
                      copyId="actions_client_id"
                      copiedKey={copiedKey}
                      onCopy={handleCopy}
                    />
                    <CopyableField
                      label="Client Secret"
                      value="craftsite"
                      note="Any non-empty value; the server does not validate it."
                      copyId="actions_client_secret"
                      copiedKey={copiedKey}
                      onCopy={handleCopy}
                    />
                    <CopyableField
                      label="Authorization URL"
                      value={authUrl}
                      copyId="actions_auth_url"
                      copiedKey={copiedKey}
                      onCopy={handleCopy}
                    />
                    <CopyableField
                      label="Token URL"
                      value={tokenUrl}
                      copyId="actions_token_url"
                      copiedKey={copiedKey}
                      onCopy={handleCopy}
                    />
                    <CopyableField
                      label="Scope"
                      value="full_access"
                      copyId="actions_scope"
                      copiedKey={copiedKey}
                      onCopy={handleCopy}
                    />
                    <CopyableField
                      label="Token Exchange Method"
                      value="Default (POST request)"
                      copyId="actions_exchange_method"
                      copiedKey={copiedKey}
                      onCopy={handleCopy}
                    />
                  </div>
                </li>

                <li className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-2">
                  <p className="font-semibold">Step 3 — Save GPT &amp; Test Action</p>
                  <CopyableField
                    label="Test prompt"
                    value="List my CraftSite projects"
                    copyId="actions_test_prompt"
                    copiedKey={copiedKey}
                    onCopy={handleCopy}
                  />
                </li>
              </ol>
            </div>
          )}

          {/* Scopes & Permission Presets Table */}
          <div className="space-y-3 pt-2 border-t border-zinc-200 dark:border-zinc-800">
            <div>
              <h3 className="font-display text-sm font-bold">Scopes &amp; Permission Presets</h3>
              <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5 leading-relaxed">
                <strong>Which scope should I choose?</strong> Use{' '}
                <code className="font-mono px-1 py-0.5 rounded bg-zinc-100 dark:bg-zinc-900">
                  full_access
                </code>{' '}
                if you want ChatGPT to create, edit, AI-generate, and publish websites; choose{' '}
                <code className="font-mono px-1 py-0.5 rounded bg-zinc-100 dark:bg-zinc-900">
                  account:read projects:read files:read
                </code>{' '}
                (Read only) if you only want ChatGPT to inspect projects safely without modifying files.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
              {PERMISSION_PRESETS.map((preset) => (
                <div
                  key={preset.id}
                  className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/40 space-y-1"
                >
                  <p className="text-xs font-semibold">{preset.label}</p>
                  <p className="text-[11px] text-zinc-500 leading-snug">{preset.description}</p>
                  <p className="font-mono text-[10px] text-zinc-700 dark:text-zinc-300 break-words pt-1">
                    {preset.scopes.join(' ')}
                  </p>
                </div>
              ))}
            </div>

            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse min-w-[540px]">
                <thead className="bg-zinc-50 dark:bg-zinc-900/60 border-b border-zinc-200 dark:border-zinc-800">
                  <tr>
                    <th className="py-2.5 px-3 font-semibold">Scope</th>
                    <th className="py-2.5 px-3 font-semibold">Risk</th>
                    <th className="py-2.5 px-3 font-semibold">Capability</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                  {COMPANION_SCOPE_CATALOG.map((item) => (
                    <tr key={item.scope} className="hover:bg-zinc-50/60 dark:hover:bg-zinc-900/30">
                      <td className="py-2.5 px-3 font-mono text-[11px] whitespace-nowrap">
                        {item.scope}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 rounded font-mono text-[10px] uppercase border ${
                            item.risk === 'high'
                              ? 'border-zinc-950 bg-zinc-950 text-white dark:border-white dark:bg-white dark:text-zinc-950'
                              : item.risk === 'medium'
                                ? 'border-zinc-400 dark:border-zinc-600 text-zinc-900 dark:text-zinc-100'
                                : 'border-zinc-200 dark:border-zinc-800 text-zinc-500'
                          }`}
                        >
                          {item.risk}
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        <p className="font-semibold">{item.title}</p>
                        <p className="text-[11px] text-zinc-500">{item.description}</p>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Accordions: Endpoints & Troubleshooting */}
          <div className="space-y-2.5 pt-2 border-t border-zinc-200 dark:border-zinc-800">
            {/* Endpoints Accordion */}
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
              <button
                type="button"
                aria-expanded={endpointsOpen}
                onClick={() => setEndpointsOpen((prev) => !prev)}
                className="w-full min-h-[44px] px-4 py-3 bg-zinc-50/70 dark:bg-zinc-900/40 flex items-center justify-between gap-3 text-left text-xs font-semibold hover:bg-zinc-100/70 dark:hover:bg-zinc-900/70"
              >
                <span className="inline-flex items-center gap-2">
                  <Server className="w-4 h-4 shrink-0" />
                  <span>Endpoints Reference ({COMPANION_ENDPOINT_CATALOG.length} routes)</span>
                </span>
                <ChevronDown
                  className={`w-4 h-4 shrink-0 transition-transform ${
                    endpointsOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>
              {endpointsOpen && (
                <div className="divide-y divide-zinc-200 dark:divide-zinc-800 border-t border-zinc-200 dark:border-zinc-800">
                  {COMPANION_ENDPOINT_CATALOG.map((ep) => (
                    <div
                      key={`${ep.method}:${ep.path}`}
                      className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <span className="px-1.5 py-0.5 rounded border border-zinc-300 dark:border-zinc-700 font-mono text-[10px] font-semibold shrink-0">
                          {ep.method}
                        </span>
                        <code className="font-mono text-[11px] break-all">{ep.path}</code>
                      </div>
                      <span className="text-[11px] text-zinc-500 sm:text-right">{ep.purpose}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Troubleshooting Accordion */}
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
              <button
                type="button"
                aria-expanded={troubleshootingOpen}
                onClick={() => setTroubleshootingOpen((prev) => !prev)}
                className="w-full min-h-[44px] px-4 py-3 bg-zinc-50/70 dark:bg-zinc-900/40 flex items-center justify-between gap-3 text-left text-xs font-semibold hover:bg-zinc-100/70 dark:hover:bg-zinc-900/70"
              >
                <span className="inline-flex items-center gap-2">
                  <HelpCircle className="w-4 h-4 shrink-0" />
                  <span>Troubleshooting</span>
                </span>
                <ChevronDown
                  className={`w-4 h-4 shrink-0 transition-transform ${
                    troubleshootingOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>
              {troubleshootingOpen && (
                <div className="divide-y divide-zinc-200 dark:divide-zinc-800 border-t border-zinc-200 dark:border-zinc-800">
                  {TROUBLESHOOTING_ITEMS.map((item) => (
                    <div key={item.symptom} className="p-3.5 text-xs space-y-1">
                      <p className="font-semibold">{item.symptom}</p>
                      <p className="text-zinc-600 dark:text-zinc-400 leading-relaxed">{item.fix}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Connected AI Apps & Revocation */}
        <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4" />
              <h2 className="font-display text-base font-bold">
                Connected AI Agents &amp; Authorizations
              </h2>
            </div>
            <span className="text-[11px] font-mono text-zinc-500">{activeCount} active</span>
          </div>

          {loading ? (
            <p className="text-xs text-zinc-500 py-6 text-center">
              Loading Companion authorizations…
            </p>
          ) : grants.length === 0 ? (
            <div className="p-6 rounded-lg border border-dashed border-zinc-300 dark:border-zinc-800 text-center space-y-2 text-xs">
              <p className="font-semibold">No external AI agents connected yet</p>
              <p className="text-zinc-500 max-w-md mx-auto">
                Follow the ChatGPT MCP Connector steps above or run the OAuth Consent Check to authorize your first AI assistant.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {grants.map((grant) => (
                <div
                  key={grant.grantId}
                  className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/30 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-bold">{grant.clientName}</h3>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-mono uppercase font-semibold border ${
                            grant.status === 'active'
                              ? 'border-zinc-950 bg-zinc-950 text-white dark:border-white dark:bg-white dark:text-zinc-950'
                              : 'border-zinc-300 dark:border-zinc-700 text-zinc-500'
                          }`}
                        >
                          {grant.status}
                        </span>
                      </div>
                      <p className="text-[11px] font-mono text-zinc-500 break-all">
                        Client ID: {grant.clientId} · Grant: {grant.grantId}
                      </p>
                    </div>

                    {grant.status === 'active' ? (
                      <button
                        type="button"
                        aria-label={`Revoke access for ${grant.clientName}`}
                        disabled={busyGrantId === grant.grantId}
                        onClick={() => void handleRevoke(grant)}
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-zinc-950 dark:border-zinc-200 text-xs font-semibold hover:bg-zinc-950 hover:text-white dark:hover:bg-white dark:hover:text-zinc-950 transition-colors disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>
                          {busyGrantId === grant.grantId ? 'Revoking…' : 'Revoke Access'}
                        </span>
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] font-mono text-zinc-500">
                        <ShieldOff className="w-3.5 h-3.5" />
                        <span>
                          {grant.revokedAt
                            ? `Revoked ${new Date(grant.revokedAt).toLocaleString()}`
                            : 'Inactive'}
                        </span>
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {grant.scopes.map((sc) => (
                      <span
                        key={sc}
                        className="px-2 py-0.5 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono text-[10px]"
                      >
                        {sc}
                      </span>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800 text-[11px] text-zinc-500 font-mono">
                    <div>Connected: {new Date(grant.grantedAt).toLocaleString()}</div>
                    <div>
                      Last Activity:{' '}
                      {grant.lastUsedAt
                        ? new Date(grant.lastUsedAt).toLocaleString()
                        : 'Pending token exchange'}
                    </div>
                    <div className="truncate">Callback: {grant.redirectUri}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Authorization & API Activity Log */}
        <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4" />
              <h2 className="font-display text-base font-bold">
                Authorization &amp; Agent Activity History
              </h2>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(['all', 'oauth', 'projects', 'files', 'publish', 'versions', 'security'] as const).map(
                (cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setAuditFilter(cat)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-mono capitalize border ${
                      auditFilter === cat
                        ? 'border-zinc-950 bg-zinc-950 text-white dark:border-white dark:bg-white dark:text-zinc-950'
                        : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400'
                    }`}
                  >
                    {cat}
                  </button>
                )
              )}
            </div>
          </div>

          {filteredLogs.length === 0 ? (
            <p className="text-xs text-zinc-500 py-5 text-center">
              No Companion activity events recorded yet.
            </p>
          ) : (
            <div className="divide-y divide-zinc-200 dark:divide-zinc-800 border border-zinc-200 dark:border-zinc-800 rounded-lg overflow-hidden">
              {filteredLogs.map((entry) => (
                <div
                  key={entry.id}
                  className="p-3.5 flex flex-wrap items-start justify-between gap-3 text-xs hover:bg-zinc-50/70 dark:hover:bg-zinc-900/30"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{entry.action}</span>
                      <span className="px-1.5 py-0.5 rounded border border-zinc-200 dark:border-zinc-800 font-mono text-[10px] uppercase">
                        {entry.category}
                      </span>
                      <span className="font-mono text-[10px] text-zinc-500">
                        [{entry.status}]
                      </span>
                    </div>
                    <p className="text-[11px] text-zinc-600 dark:text-zinc-400 break-words">
                      {entry.detail}
                    </p>
                  </div>
                  <div className="text-[10px] font-mono text-zinc-500 text-right shrink-0">
                    <p>{new Date(entry.createdAt).toLocaleString()}</p>
                    {entry.clientName && <p>{entry.clientName}</p>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
