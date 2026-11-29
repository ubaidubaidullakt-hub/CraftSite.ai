import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  Bot,
  Check,
  ExternalLink,
  Lock,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import { PublicLayout } from '../layouts/PublicLayout';
import { useAuth } from '../contexts/AuthContext';
import {
  approveCompanionAuthorization,
  fetchCompanionClientInfo,
  type CompanionClientInfoResponse,
} from '../services/integrations/companionService';
import type { CompanionScope, PermissionPresetId } from '../../server/companion/types';

export function OAuthAuthorizePage() {
  const { firebaseUser, profile, activePlan, loading: authLoading } = useAuth();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();

  const [info, setInfo] = useState<CompanionClientInfoResponse | null>(null);
  const [infoLoading, setInfoLoading] = useState(true);
  const [selectedScopes, setSelectedScopes] = useState<CompanionScope[]>([]);
  const [activePreset, setActivePreset] = useState<PermissionPresetId | 'custom'>('custom');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const clientId = searchParams.get('client_id') || '';
  const clientName = searchParams.get('client_name') || '';
  const redirectUri = searchParams.get('redirect_uri') || '';
  const responseType = searchParams.get('response_type') || 'code';
  const rawScope = searchParams.get('scope') || '';
  const state = searchParams.get('state') || '';
  const codeChallenge = searchParams.get('code_challenge') || '';
  const codeChallengeMethod = searchParams.get('code_challenge_method') || '';

  // Redirect unauthenticated users to CraftSite sign-in while preserving exact OAuth URL
  useEffect(() => {
    if (!authLoading && !firebaseUser) {
      navigate('/login', {
        replace: true,
        state: { from: `${location.pathname}${location.search}` },
      });
    }
  }, [authLoading, firebaseUser, location.pathname, location.search, navigate]);

  useEffect(() => {
    let active = true;
    setInfoLoading(true);
    setError(null);
    fetchCompanionClientInfo(searchParams)
      .then((res) => {
        if (!active) return;
        setInfo(res);
        setSelectedScopes(res.requestedScopes);
        const matchingPreset = res.presets.find(
          (p) =>
            p.scopes.length === res.requestedScopes.length &&
            p.scopes.every((s) => res.requestedScopes.includes(s))
        );
        setActivePreset(matchingPreset ? matchingPreset.id : 'custom');
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to parse OAuth authorization request.');
      })
      .finally(() => {
        if (active) setInfoLoading(false);
      });
    return () => {
      active = false;
    };
  }, [searchParams]);

  const redirectOriginHost = useMemo(() => {
    if (!redirectUri) return null;
    try {
      const u = new URL(redirectUri);
      return u.host;
    } catch {
      return null;
    }
  }, [redirectUri]);

  const handleSelectPreset = (presetId: PermissionPresetId) => {
    const preset = info?.presets.find((p) => p.id === presetId);
    if (!preset) return;
    setActivePreset(presetId);
    setSelectedScopes([...preset.scopes]);
  };

  const toggleScope = (scope: CompanionScope) => {
    setActivePreset('custom');
    setSelectedScopes((prev) => {
      if (scope === 'full_access') {
        return prev.includes('full_access') ? ['account:read', 'projects:read'] : ['full_access'];
      }
      const withoutFull = prev.filter((s) => s !== 'full_access');
      if (withoutFull.includes(scope)) {
        return withoutFull.filter((s) => s !== scope);
      }
      return [...withoutFull, scope];
    });
  };

  const handleApprove = async () => {
    if (!info?.redirectValid || !info?.responseTypeValid || !clientId.trim()) {
      setError('Invalid OAuth client or redirect_uri configuration.');
      return;
    }
    if (selectedScopes.length === 0) {
      setError('Select at least one permission scope to authorize.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const result = await approveCompanionAuthorization({
        client_id: clientId.trim(),
        client_name: clientName || undefined,
        redirect_uri: redirectUri.trim(),
        response_type: responseType,
        scope: selectedScopes.join(' '),
        scopes: selectedScopes,
        state,
        code_challenge: codeChallenge || undefined,
        code_challenge_method: codeChallengeMethod || undefined,
      });
      window.location.assign(result.redirectTo);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authorization failed.');
      setSubmitting(false);
    }
  };

  const handleCancel = () => {
    if (info?.redirectValid && redirectUri) {
      try {
        const target = new URL(redirectUri);
        target.searchParams.set('error', 'access_denied');
        target.searchParams.set('error_description', 'User cancelled CraftSite Companion authorization.');
        if (state) target.searchParams.set('state', state);
        window.location.assign(target.toString());
        return;
      } catch {
        // Fallback below
      }
    }
    navigate('/settings/integrations/companion');
  };

  if (authLoading || (!firebaseUser && !authLoading)) {
    return (
      <PublicLayout>
        <div className="min-h-[60vh] flex items-center justify-center p-6">
          <p className="text-xs font-mono text-zinc-500">Verifying CraftSite account session…</p>
        </div>
      </PublicLayout>
    );
  }

  const missingOAuthParams = !clientId.trim() || !redirectUri.trim();

  return (
    <PublicLayout>
      <div className="max-w-2xl mx-auto px-4 py-10 sm:py-14">
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 overflow-hidden shadow-sm">
          {/* Header */}
          <div className="p-6 sm:p-8 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/40">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <img
                  src="/assets/aistudio/1795445216464_0c469b6e.png"
                  alt="CraftSite"
                  className="w-10 h-10 rounded-xl object-cover border border-zinc-200 dark:border-zinc-800"
                />
                <ArrowRight className="w-4 h-4 text-zinc-400" />
                <div className="w-10 h-10 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 flex items-center justify-center">
                  <Bot className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-[11px] font-mono uppercase tracking-wider text-zinc-500">
                    CraftSite Companion OAuth 2.0
                  </p>
                  <h1 className="font-display text-xl font-bold leading-tight">
                    Authorize {info?.client.name || 'AI Agent'}
                  </h1>
                </div>
              </div>
              {codeChallenge && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-[11px] font-mono">
                  <Lock className="w-3 h-3" />
                  <span>PKCE {codeChallengeMethod || 'S256'}</span>
                </span>
              )}
            </div>

            <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-3 leading-relaxed">
              {info?.client.description ||
                'An external AI application is requesting permission to act on your CraftSite account via the Companion API.'}
            </p>
          </div>

          <div className="p-6 sm:p-8 space-y-6">
            {/* Signed-in Identity */}
            <div className="p-4 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/30 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 flex items-center justify-center shrink-0">
                  <UserCheck className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold truncate">
                    {profile?.name || firebaseUser?.displayName || 'CraftSite Account'}
                  </p>
                  <p className="text-[11px] font-mono text-zinc-500 truncate">
                    {profile?.email || firebaseUser?.email} · {activePlan.name}
                  </p>
                </div>
              </div>
              <span className="text-[11px] font-mono text-zinc-500">
                UID: {firebaseUser?.uid.slice(0, 10)}…
              </span>
            </div>

            {missingOAuthParams && (
              <div className="p-4 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900/50 text-xs space-y-2">
                <p className="font-semibold">Missing OAuth Query Parameters</p>
                <p className="text-zinc-600 dark:text-zinc-400">
                  This endpoint is designed to be opened by an OAuth 2.0 client (such as ChatGPT Actions) with <code className="font-mono">client_id</code>, <code className="font-mono">redirect_uri</code>, <code className="font-mono">response_type=code</code>, and <code className="font-mono">scope</code>.
                </p>
                <Link
                  to="/settings/integrations/companion"
                  className="inline-flex items-center gap-1.5 font-semibold underline"
                >
                  <span>Open Companion Setup &amp; Endpoints Dashboard</span>
                  <ExternalLink className="w-3 h-3" />
                </Link>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="p-3.5 rounded-lg border border-zinc-950 dark:border-zinc-200 bg-zinc-100 dark:bg-zinc-900 text-xs flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {!infoLoading && info && !info.redirectValid && !missingOAuthParams && (
              <div
                role="alert"
                className="p-3.5 rounded-lg border border-zinc-950 dark:border-zinc-200 bg-zinc-100 dark:bg-zinc-900 text-xs"
              >
                <strong>Invalid redirect URI:</strong> {info.redirectError}
              </div>
            )}

            {/* Quick Permission Level Presets */}
            {info && (
              <>
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold">Access Level Preset</span>
                    <span className="text-[11px] font-mono text-zinc-500">
                      {selectedScopes.length} scope{selectedScopes.length === 1 ? '' : 's'} selected
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {info.presets.map((preset) => {
                      const active = activePreset === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => handleSelectPreset(preset.id)}
                          className={`p-2.5 rounded-lg border text-left transition-colors ${
                            active
                              ? 'border-zinc-950 bg-zinc-950 text-white dark:border-white dark:bg-white dark:text-zinc-950'
                              : 'border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-900'
                          }`}
                        >
                          <p className="text-xs font-semibold">{preset.label}</p>
                          <p
                            className={`text-[10px] mt-0.5 line-clamp-2 ${
                              active ? 'opacity-80' : 'text-zinc-500'
                            }`}
                          >
                            {preset.description}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Granular Permission Scopes */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold">Authorized Capabilities</span>
                    {rawScope && (
                      <span className="text-[11px] font-mono text-zinc-500">
                        Requested: {rawScope}
                      </span>
                    )}
                  </div>
                  <div className="divide-y divide-zinc-200 dark:divide-zinc-800 rounded-lg border border-zinc-200 dark:border-zinc-800 overflow-hidden">
                    {info.scopeCatalog.map((item) => {
                      const checked =
                        selectedScopes.includes('full_access') && item.scope !== 'full_access'
                          ? true
                          : selectedScopes.includes(item.scope);
                      const disabledByFull =
                        selectedScopes.includes('full_access') && item.scope !== 'full_access';
                      return (
                        <label
                          key={item.scope}
                          className="flex items-start gap-3 p-3.5 cursor-pointer hover:bg-zinc-50 dark:hover:bg-zinc-900/40"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={disabledByFull}
                            onChange={() => toggleScope(item.scope)}
                            className="mt-0.5 h-4 w-4 rounded border-zinc-400 accent-zinc-950 dark:accent-white"
                          />
                          <div className="flex-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-semibold">{item.title}</span>
                              <code className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300">
                                {item.scope}
                              </code>
                            </div>
                            <p className="text-[11px] text-zinc-500 mt-0.5 leading-snug">
                              {item.description}
                            </p>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>

                {/* Redirect Destination Verification */}
                {redirectOriginHost && (
                  <div className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/40 text-[11px] text-zinc-600 dark:text-zinc-400 flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 shrink-0" />
                    <span className="truncate">
                      After approval, you will be redirected to{' '}
                      <strong className="font-mono text-zinc-950 dark:text-zinc-50">
                        {redirectOriginHost}
                      </strong>
                    </span>
                  </div>
                )}

                {/* Action Buttons */}
                <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3 pt-2 border-t border-zinc-200 dark:border-zinc-800">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleCancel}
                    className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900 disabled:opacity-50"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Cancel</span>
                  </button>

                  <button
                    type="button"
                    disabled={
                      submitting ||
                      infoLoading ||
                      !info.redirectValid ||
                      !info.responseTypeValid ||
                      !clientId.trim() ||
                      selectedScopes.length === 0
                    }
                    onClick={handleApprove}
                    className="inline-flex items-center justify-center gap-2 h-10 px-5 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90 disabled:opacity-40"
                  >
                    <Check className="w-4 h-4" />
                    <span>{submitting ? 'Authorizing…' : 'Approve Authorization'}</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </PublicLayout>
  );
}
