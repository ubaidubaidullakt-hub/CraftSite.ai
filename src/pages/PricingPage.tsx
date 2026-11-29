import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Copy, ExternalLink, Send } from 'lucide-react';
import { PublicLayout } from '../layouts/PublicLayout';
import { useAuth } from '../contexts/AuthContext';
import { DEFAULT_FREE_PLAN, DEFAULT_PREMIUM_PLAN, DEFAULT_TELEGRAM_SETTINGS } from '../constants/plans';
import { getTelegramSettings } from '../services/firebase/rtdbService';
import { formatBytes } from '../utils/quotaEngine';
import { formatPlanPrice, getEffectivePlanPrice } from '../utils/planConfig';
import type { TelegramSettings } from '../types/craftsite';

export function PricingPage() {
  const { firebaseUser, plans, isPremium } = useAuth();
  const [billing, setBilling] = useState<'monthly' | 'yearly'>('monthly');
  const [telegram, setTelegram] = useState<TelegramSettings>(DEFAULT_TELEGRAM_SETTINGS);
  const [modalOpen, setModalOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    getTelegramSettings()
      .then(setTelegram)
      .catch(() => {});
  }, []);

  const freePlan = plans.free || DEFAULT_FREE_PLAN;
  const premiumPlan = plans.premium || DEFAULT_PREMIUM_PLAN;

  const freePricing = getEffectivePlanPrice(freePlan, billing);
  const premiumPricing = getEffectivePlanPrice(premiumPlan, billing);
  const billingLabel =
    billing === 'monthly'
      ? premiumPlan.billingPeriodLabel || 'per month'
      : 'per year';

  const formattedFreePrice = formatPlanPrice(freePricing.activePrice, freePlan.currency);
  const formattedFreeRegular = formatPlanPrice(freePricing.regularPrice, freePlan.currency);
  const formattedPremiumPrice = formatPlanPrice(
    premiumPricing.activePrice,
    premiumPlan.currency
  );
  const formattedPremiumRegular = formatPlanPrice(
    premiumPricing.regularPrice,
    premiumPlan.currency
  );

  const prefilledRequestMessage = `Hello CraftSite Admin, I would like to upgrade to the ${premiumPlan.name} (${formattedPremiumPrice}/${billing === 'monthly' ? 'month' : 'year'}). My CraftSite account email is: ${firebaseUser?.email || '[Enter your CraftSite email]'}`;

  const telegramHref = (() => {
    const base = (telegram.telegramUrl || 'https://t.me/craftsite_admin').replace(/\/+$/, '');
    return `${base}?text=${encodeURIComponent(prefilledRequestMessage)}`;
  })();

  const handleCopyMessage = async () => {
    try {
      await navigator.clipboard.writeText(prefilledRequestMessage);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback ignored if clipboard blocked
    }
  };

  const rows = [
    {
      label: 'Active Projects',
      free: `${freePlan.limits.maxActiveProjects} projects`,
      premium: `${premiumPlan.limits.maxActiveProjects} projects`,
    },
    {
      label: 'Total Storage per Project',
      free: formatBytes(freePlan.limits.maxProjectStorageBytes),
      premium: formatBytes(premiumPlan.limits.maxProjectStorageBytes),
    },
    {
      label: 'Max Individual File Size',
      free: formatBytes(freePlan.limits.maxFileSizeBytes),
      premium: formatBytes(premiumPlan.limits.maxFileSizeBytes),
    },
    {
      label: 'Max ZIP Upload / Extracted',
      free: `${formatBytes(freePlan.limits.maxZipUploadBytes)} / ${formatBytes(freePlan.limits.maxZipExtractedBytes)}`,
      premium: `${formatBytes(premiumPlan.limits.maxZipUploadBytes)} / ${formatBytes(premiumPlan.limits.maxZipExtractedBytes)}`,
    },
    {
      label: 'Files / Folders / Depth',
      free: `${freePlan.limits.maxFilesPerProject} files · ${freePlan.limits.maxFoldersPerProject} folders · ${freePlan.limits.maxNestingDepth} levels`,
      premium: `${premiumPlan.limits.maxFilesPerProject} files · ${premiumPlan.limits.maxFoldersPerProject} folders · ${premiumPlan.limits.maxNestingDepth} levels`,
    },
    {
      label: 'AI Website Generation',
      free: freePlan.features.aiGeneration ? 'Included (BYOK)' : 'Disabled on plan',
      premium: premiumPlan.features.aiGeneration ? 'Included (BYOK)' : 'Disabled on plan',
    },
    {
      label: 'Custom AI Providers & Private Gateways',
      free: freePlan.features.customProviders ? 'Included (Custom endpoints)' : 'Platform catalogue only',
      premium: premiumPlan.features.customProviders ? 'Unlimited custom endpoints' : 'Platform catalogue only',
    },
    {
      label: 'Monaco Source Code Editor',
      free: freePlan.features.manualSourceEdit
        ? freePlan.features.advancedMonaco
          ? 'Full manual editing (Advanced)'
          : 'Full manual editing'
        : 'Read-only viewer',
      premium: premiumPlan.features.manualSourceEdit
        ? premiumPlan.features.advancedMonaco
          ? 'Full manual editing (Advanced)'
          : 'Full manual editing'
        : 'Read-only viewer',
    },
    {
      label: 'Version History & Checkpoints',
      free: freePlan.features.versionHistory
        ? `${freePlan.features.manualVersionSave ? 'Manual save' : 'Auto checkpoints'}${freePlan.features.projectRestore ? ' & rollback' : ''}`
        : 'Not included',
      premium: premiumPlan.features.versionHistory
        ? `${premiumPlan.features.manualVersionSave ? 'Manual save' : 'Auto checkpoints'}${premiumPlan.features.projectRestore ? ' & rollback' : ''}`
        : 'Not included',
    },
    {
      label: 'Source ZIP Export',
      free: freePlan.features.zipDownload ? 'Included' : 'Not included',
      premium: premiumPlan.features.zipDownload ? 'Included' : 'Not included',
    },
    {
      label: 'Studio Diagnostics & Dev Mode Controls',
      free: `${freePlan.features.advancedDiagnostics ? 'Advanced diagnostics' : 'Basic console'}${freePlan.features.devModeControls ? ' · Dev presets' : ''}`,
      premium: `${premiumPlan.features.advancedDiagnostics ? 'Advanced diagnostics' : 'Basic console'}${premiumPlan.features.devModeControls ? ' · Dev presets' : ''}`,
    },
    {
      label: 'Google Drive & GitHub Integrations',
      free: `${freePlan.features.googleDriveIntegration !== false ? 'Drive' : 'Drive Off'} · ${freePlan.features.githubIntegration !== false ? 'GitHub' : 'GitHub Off'}`,
      premium: `${premiumPlan.features.googleDriveIntegration !== false ? 'Drive' : 'Drive Off'} · ${premiumPlan.features.githubIntegration !== false ? 'GitHub' : 'GitHub Off'}`,
    },
    {
      label: 'Team Collaboration & Project Sharing',
      free: 'Premium-Only (Not included)',
      premium:
        premiumPlan.features.teamCollaboration !== false
          ? `Up to ${premiumPlan.limits.maxTeamMembersPerProject ?? 15} members · Invite & access links`
          : 'Currently disabled by admin',
    },
  ];

  const showFreeCard = freePlan.publiclyDisplayed !== false;
  const showPremiumCard = premiumPlan.publiclyDisplayed !== false;

  return (
    <PublicLayout>
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-16">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 pb-10 border-b border-zinc-200 dark:border-zinc-800">
          <div>
            <p className="text-xs font-mono text-zinc-500 dark:text-zinc-400 mb-2">
              Plans &amp; Quotas
            </p>
            <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight">
              Simple plans with transparent RTDB quotas.
            </h1>
            <p className="mt-3 text-sm sm:text-base text-zinc-600 dark:text-zinc-400 max-w-xl">
              Bring your own AI provider keys on any permitted tier. All plan pricing, storage limits, and workspace capabilities below sync live from platform configuration.
            </p>
          </div>

          <div
            role="group"
            aria-label="Billing cycle"
            className="inline-flex items-center p-1 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 self-start"
          >
            <button
              type="button"
              onClick={() => setBilling('monthly')}
              className={`px-4 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                billing === 'monthly'
                  ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950'
                  : 'text-zinc-600 dark:text-zinc-400'
              }`}
            >
              Monthly
            </button>
            <button
              type="button"
              onClick={() => setBilling('yearly')}
              className={`px-4 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                billing === 'yearly'
                  ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950'
                  : 'text-zinc-600 dark:text-zinc-400'
              }`}
            >
              Yearly
            </button>
          </div>
        </div>

        {/* Plan Cards */}
        <div
          className={`grid grid-cols-1 ${
            showFreeCard && showPremiumCard ? 'md:grid-cols-2' : 'max-w-2xl'
          } gap-6 mt-10`}
        >
          {showFreeCard && (
            <div className="p-7 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-mono text-zinc-500 dark:text-zinc-400">
                    For personal exploration
                  </p>
                  {!freePlan.enabled && (
                    <span className="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 text-[10px] font-semibold">
                      Paused
                    </span>
                  )}
                </div>
                <h2 className="font-display text-2xl font-bold mt-1">{freePlan.name}</h2>
                <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-2">
                  {freePlan.tagline}
                </p>
                {freePlan.description && (
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1.5">
                    {freePlan.description}
                  </p>
                )}
                <div className="mt-6 flex items-baseline gap-2 flex-wrap">
                  <span className="font-display text-4xl font-bold tabular-nums">
                    {formattedFreePrice}
                  </span>
                  {freePricing.hasPromo && (
                    <span className="text-sm line-through text-zinc-400 tabular-nums">
                      {formattedFreeRegular}
                    </span>
                  )}
                  <span className="text-xs text-zinc-500">
                    {freePricing.activePrice === 0
                      ? 'forever'
                      : billing === 'monthly'
                        ? freePlan.billingPeriodLabel || 'per month'
                        : 'per year'}
                  </span>
                </div>
                <ul className="mt-6 space-y-2.5 text-sm text-zinc-700 dark:text-zinc-300 border-t border-zinc-200 dark:border-zinc-800 pt-6">
                  <li>Up to {freePlan.limits.maxActiveProjects} active projects</li>
                  <li>
                    {formatBytes(freePlan.limits.maxProjectStorageBytes)} storage ·{' '}
                    {freePlan.limits.maxFilesPerProject} files / project
                  </li>
                  <li>
                    {freePlan.features.aiGeneration
                      ? 'AI Studio generation + permitted provider catalogue'
                      : 'Static project management & publishing'}
                  </li>
                  <li>
                    {freePlan.features.manualSourceEdit
                      ? 'Manual Monaco source code editing enabled'
                      : 'Monaco read-only code viewer + live sandboxed preview'}
                  </li>
                  {freePlan.features.customProviders && (
                    <li>Custom AI providers &amp; private gateways included</li>
                  )}
                  {freePlan.features.zipDownload && <li>ZIP source archive export included</li>}
                  {freePlan.features.versionHistory && (
                    <li>Version checkpoints &amp; project history included</li>
                  )}
                  {(freePlan.features.googleDriveIntegration !== false ||
                    freePlan.features.githubIntegration !== false) && (
                    <li>
                      {[
                        freePlan.features.googleDriveIntegration !== false ? 'Google Drive backup/sync' : null,
                        freePlan.features.githubIntegration !== false ? 'GitHub OAuth repo sync' : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </li>
                  )}
                </ul>
              </div>

              <div className="mt-8">
                <Link
                  to={firebaseUser ? '/dashboard' : '/signup'}
                  className="block w-full text-center py-2.5 px-4 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors"
                >
                  {firebaseUser ? 'Go to Dashboard' : 'Create Free Account'}
                </Link>
              </div>
            </div>
          )}

          {showPremiumCard && (
            <div className="p-7 rounded-xl border-2 border-zinc-950 dark:border-zinc-100 bg-zinc-50 dark:bg-zinc-900/40 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-mono text-blue-600 dark:text-blue-400">
                    For production builders
                  </p>
                  {!premiumPlan.enabled && (
                    <span className="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 text-[10px] font-semibold">
                      Unavailable
                    </span>
                  )}
                </div>
                <h2 className="font-display text-2xl font-bold mt-1">{premiumPlan.name}</h2>
                <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-2">
                  {premiumPlan.tagline}
                </p>
                {premiumPlan.description && (
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1.5">
                    {premiumPlan.description}
                  </p>
                )}
                <div className="mt-6 flex items-baseline gap-2 flex-wrap">
                  <span className="font-display text-4xl font-bold tabular-nums">
                    {formattedPremiumPrice}
                  </span>
                  {premiumPricing.hasPromo && (
                    <span className="text-sm line-through text-zinc-400 tabular-nums">
                      {formattedPremiumRegular}
                    </span>
                  )}
                  <span className="text-xs text-zinc-500">{billingLabel}</span>
                </div>
                <ul className="mt-6 space-y-2.5 text-sm text-zinc-700 dark:text-zinc-300 border-t border-zinc-200 dark:border-zinc-800 pt-6">
                  <li>Up to {premiumPlan.limits.maxActiveProjects} active projects</li>
                  <li>
                    {formatBytes(premiumPlan.limits.maxProjectStorageBytes)} storage ·{' '}
                    {premiumPlan.limits.maxFilesPerProject} files / project
                  </li>
                  <li>
                    {premiumPlan.features.manualSourceEdit
                      ? 'Full manual Monaco Editor + file operations'
                      : 'Monaco code viewer'}
                  </li>
                  <li>
                    {premiumPlan.features.customProviders
                      ? 'Custom AI providers & private OpenAI/Gemini/Anthropic endpoints'
                      : 'Platform AI providers catalogue'}
                  </li>
                  <li>
                    {premiumPlan.features.versionHistory || premiumPlan.features.zipDownload
                      ? [
                          premiumPlan.features.versionHistory
                            ? 'Version history checkpoints & restore'
                            : null,
                          premiumPlan.features.zipDownload ? 'ZIP source export' : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')
                      : 'Standard workspace publishing'}
                  </li>
                  <li>
                    {premiumPlan.features.teamCollaboration !== false
                      ? `Team Collaboration & Project Sharing (up to ${premiumPlan.limits.maxTeamMembersPerProject ?? 15} members)`
                      : 'Solo workspace mode'}
                  </li>
                </ul>
              </div>

              <div className="mt-8">
                {isPremium ? (
                  <Link
                    to="/billing"
                    className="block w-full text-center py-2.5 px-4 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold"
                  >
                    Active Plan — View Billing
                  </Link>
                ) : !premiumPlan.enabled ? (
                  <button
                    type="button"
                    disabled
                    className="w-full py-2.5 px-4 rounded-lg bg-zinc-300 dark:bg-zinc-800 text-zinc-500 text-xs font-semibold cursor-not-allowed"
                  >
                    Signups Temporarily Paused
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setModalOpen(true)}
                    className="w-full py-2.5 px-4 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90 transition-opacity"
                  >
                    Request {premiumPlan.name} via Telegram
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Comparison Matrix */}
        <div className="mt-14 overflow-x-auto border border-zinc-200 dark:border-zinc-800 rounded-xl">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900">
                <th className="py-3.5 px-5 font-semibold">Capability / Limit</th>
                <th className="py-3.5 px-5 font-semibold">{freePlan.name}</th>
                <th className="py-3.5 px-5 font-semibold">{premiumPlan.name}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {rows.map((r) => (
                <tr key={r.label} className="hover:bg-zinc-50/70 dark:hover:bg-zinc-900/40">
                  <td className="py-3 px-5 font-medium">{r.label}</td>
                  <td className="py-3 px-5 text-zinc-600 dark:text-zinc-400 tabular-nums">
                    {r.free}
                  </td>
                  <td className="py-3 px-5 font-medium tabular-nums">{r.premium}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Telegram Manual Subscription Request Modal */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="telegram-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60"
        >
          <div className="max-w-lg w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="telegram-modal-title" className="font-display text-lg font-bold">
                  Upgrade to {premiumPlan.name}
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                  {formattedPremiumPrice} {billingLabel} · Manual Administrator Activation
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="text-xs font-medium text-zinc-500 hover:text-zinc-950 dark:hover:text-zinc-50 px-2 py-1"
              >
                Close
              </button>
            </div>

            <div className="p-4 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-xs text-zinc-700 dark:text-zinc-300 leading-relaxed">
              <p className="font-semibold text-zinc-950 dark:text-zinc-50 mb-1">
                Payment Instructions
              </p>
              <p>{telegram.paymentMessage}</p>
            </div>

            <div>
              <label
                htmlFor="telegram-prefill"
                className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1.5"
              >
                Message to send on Telegram
              </label>
              <textarea
                id="telegram-prefill"
                readOnly
                rows={3}
                value={prefilledRequestMessage}
                className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 p-3 text-xs font-mono text-zinc-800 dark:text-zinc-200"
              />
            </div>

            <div className="flex flex-col sm:flex-row gap-3">
              <a
                href={telegramHref}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Contact Super Admin on Telegram</span>
                <ExternalLink className="w-3 h-3" />
              </a>
              <button
                type="button"
                onClick={handleCopyMessage}
                className="inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied' : 'Copy Message'}</span>
              </button>
            </div>

            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Note: Clicking Telegram does not auto-activate Premium. An authorized CraftSite administrator will activate your account after verifying payment.
            </p>
          </div>
        </div>
      )}
    </PublicLayout>
  );
}
