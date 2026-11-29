import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Activity,
  Bot,
  Check,
  Copy,
  ExternalLink,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  ShieldOff,
  Trash2,
} from 'lucide-react';
import { AppShell } from '../layouts/AppShell';
import { useAuth } from '../contexts/AuthContext';
import {
  listCompanionAuditLogs,
  listCompanionGrants,
  revokeCompanionGrant,
  type SanitizedCompanionGrant,
} from '../services/integrations/companionService';
import type { CompanionAuditEntry } from '../../server/companion/types';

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

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const openApiUrl = `${origin}/api/companion/v1/openapi.json`;
  const authUrl = `${origin}/oauth/authorize`;
  const tokenUrl = `${origin}/api/oauth/companion/token`;
  const metadataUrl = `${origin}/.well-known/oauth-authorization-server`;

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

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Clipboard fallback not critical
    }
  };

  const handleRevoke = async (grant: SanitizedCompanionGrant) => {
    setBusyGrantId(grant.grantId);
    setError(null);
    setNotice(null);
    try {
      await revokeCompanionGrant(grant.grantId);
      setNotice(`Revoked access for ${grant.clientName}. All active tokens for this grant are invalidated immediately.`);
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
          <div role="alert" className="p-3.5 rounded-xl border border-zinc-950 dark:border-zinc-200 bg-zinc-100 dark:bg-zinc-900 text-xs">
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

        {/* ChatGPT & Custom GPT Action Setup Panel */}
        <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 flex items-center justify-center shrink-0">
                <Bot className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-display text-base font-bold">
                  ChatGPT &amp; AI Agent OAuth Connector
                </h2>
                <p className="text-xs text-zinc-500">
                  Import the live OpenAPI 3.1 schema and OAuth 2.0 endpoints into ChatGPT Custom GPT Actions or any PKCE-capable AI agent.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <a
                href="/api/companion/v1/openapi.json"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900"
              >
                <span>OpenAPI 3.1 JSON</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
              <Link
                to={testConsentUrl}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Test OAuth Consent</span>
              </Link>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            {[
              { key: 'openapi', label: 'OpenAPI 3.1 Schema URL', value: openApiUrl },
              { key: 'auth', label: 'OAuth 2.0 Authorization URL', value: authUrl },
              { key: 'token', label: 'OAuth 2.0 Token URL', value: tokenUrl },
              { key: 'meta', label: 'OAuth Discovery Metadata', value: metadataUrl },
            ].map((row) => (
              <div
                key={row.key}
                className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/40 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">
                    {row.label}
                  </p>
                  <p className="font-mono text-[11px] text-zinc-500 truncate mt-0.5">
                    {row.value}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label={`Copy ${row.label}`}
                  onClick={() => void handleCopy(row.key, row.value)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-[11px] font-semibold shrink-0 hover:bg-zinc-100 dark:hover:bg-zinc-900"
                >
                  {copiedKey === row.key ? (
                    <>
                      <Check className="w-3 h-3" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
            ))}
          </div>

          <div className="p-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/30 text-xs flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="font-semibold">Recommended Client ID:</span>{' '}
              <code className="font-mono px-1.5 py-0.5 rounded bg-zinc-200 dark:bg-zinc-800">
                chatgpt-companion
              </code>{' '}
              <span className="text-zinc-500">· Supports PKCE S256 &amp; Refresh Tokens</span>
            </div>
            <span className="font-mono text-[11px] text-zinc-500">
              Auth Method: OAuth 2.0 Authorization Code
            </span>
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
            <span className="text-[11px] font-mono text-zinc-500">
              {activeCount} active
            </span>
          </div>

          {loading ? (
            <p className="text-xs text-zinc-500 py-6 text-center">
              Loading Companion authorizations…
            </p>
          ) : grants.length === 0 ? (
            <div className="p-6 rounded-lg border border-dashed border-zinc-300 dark:border-zinc-800 text-center space-y-2 text-xs">
              <p className="font-semibold">No external AI agents connected yet</p>
              <p className="text-zinc-500 max-w-md mx-auto">
                Configure ChatGPT Custom GPT Actions with the OpenAPI 3.1 URL above or run the OAuth Consent Check to test authorizing an AI assistant.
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
