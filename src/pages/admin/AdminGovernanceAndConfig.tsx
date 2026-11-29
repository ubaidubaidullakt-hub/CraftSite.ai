import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  Link2,
  Lock,
  MoreVertical,
  Play,
  Plus,
  Power,
  RotateCcw,
  Shield,
  Sliders,
  Trash2,
  X,
} from 'lucide-react';
import { AdminShell } from '../../layouts/AdminShell';
import { useAuth } from '../../contexts/AuthContext';
import {
  DEFAULT_FREE_PLAN,
  DEFAULT_PREMIUM_PLAN,
  DEFAULT_TELEGRAM_SETTINGS,
  KB,
  MB,
} from '../../constants/plans';
import { DEFAULT_PROVIDER_CATALOGUE } from '../../constants/providerCatalogue';
import {
  deleteAnnouncement,
  deleteCustomPromptItem,
  deleteProviderCatalogueEntry,
  getCustomPromptsConfig,
  getMaintenanceSettings,
  getPlansMap,
  getTelegramSettings,
  listAllPublishedSites,
  listAllUserProjectsForAdmin,
  listAnnouncements,
  listAuditLogs,
  listCustomPromptsForAdmin,
  listPromptTemplates,
  listProviderCatalogue,
  releasePublishedSlug,
  reorderCustomPrompts,
  reorderProviderCatalogue,
  saveAnnouncement,
  saveCustomPromptItem,
  saveCustomPromptsConfig,
  saveMaintenanceSettings,
  savePlan,
  savePromptTemplate,
  saveProviderCatalogueEntry,
  saveTelegramSettings,
  togglePublishedSiteStatus,
} from '../../services/firebase/rtdbService';
import { AI_PROVIDERS } from '../../services/ai/providers';
import { selectEffectiveCustomPrompts } from '../../utils/promptOrchestrator';
import {
  formatAccessLevelLabel,
  isReadOnlyProviderTemplate,
  validateProviderBaseUrl,
} from '../../utils/providerAccess';
import { formatBytes } from '../../utils/quotaEngine';
import {
  SUPPORTED_CURRENCIES,
  formatPlanPrice,
  getEffectivePlanPrice,
  normalizePlansMap,
  validateSubscriptionPlan,
} from '../../utils/planConfig';
import type {
  Announcement,
  AuditLogEntry,
  CustomPromptItem,
  CustomPromptPlacement,
  MaintenanceSettings,
  ProjectSummary,
  PromptAccessType,
  PromptTemplate,
  ProviderAccessLevel,
  ProviderCompatibilityType,
  ProviderTemplateRecord,
  PublishedSiteRecord,
  SubscriptionPlan,
  TelegramSettings,
} from '../../types/craftsite';

const ADMIN_FEATURE_FIELDS: Array<{
  key: keyof SubscriptionPlan['features'];
  label: string;
  desc: string;
}> = [
  {
    key: 'aiGeneration',
    label: 'AI Website Generation',
    desc: 'Allow AI chat, streaming & file-by-file generation in Studio.',
  },
  {
    key: 'customProviders',
    label: 'Custom User AI Providers',
    desc: 'Allow adding custom OpenAI-compatible & private gateway endpoints.',
  },
  {
    key: 'manualSourceEdit',
    label: 'Manual Monaco Code Editing',
    desc: 'Allow editing generated code directly instead of read-only view.',
  },
  {
    key: 'advancedMonaco',
    label: 'Advanced Monaco Features',
    desc: 'Enable minimap, Find/Replace, and Format Document inside Studio.',
  },
  {
    key: 'advancedFileOps',
    label: 'Advanced File Operations',
    desc: 'Enable drag-and-drop moves, file copy, and ZIP archive extraction.',
  },
  {
    key: 'zipDownload',
    label: 'Source ZIP Export',
    desc: 'Allow downloading full project source bundles as .zip archives.',
  },
  {
    key: 'versionHistory',
    label: 'Version Checkpoints & History',
    desc: 'Store automatic pre-AI backups and view project checkpoint list.',
  },
  {
    key: 'manualVersionSave',
    label: 'Manual Checkpoint Creation',
    desc: 'Allow users to save named manual restore checkpoints anytime.',
  },
  {
    key: 'projectRestore',
    label: 'Checkpoint Rollback / Restore',
    desc: 'Allow rolling back files to a previous saved checkpoint.',
  },
  {
    key: 'advancedDiagnostics',
    label: 'Advanced Diagnostics & AI Repair',
    desc: 'Enable preview diagnostic copy report & one-click Ask AI to Fix Errors.',
  },
  {
    key: 'devModeControls',
    label: 'Development Focus & Target Stack Controls',
    desc: 'Expose Development Focus presets & manual stack selectors in Studio.',
  },
  {
    key: 'googleDriveIntegration',
    label: 'Google Drive Integration',
    desc: 'Allow connecting Google Drive via OAuth for project backups, imports, and file sync.',
  },
  {
    key: 'githubIntegration',
    label: 'GitHub Integration',
    desc: 'Allow connecting GitHub via OAuth for repository browsing, pulling, and atomic commits.',
  },
  {
    key: 'teamCollaboration',
    label: 'Team Collaboration (Premium-Only)',
    desc: 'Strictly Premium-only multi-user workspace collaboration with owner, editor & viewer roles.',
  },
  {
    key: 'projectSharing',
    label: 'Project Sharing & Invite Links (Premium-Only)',
    desc: 'Strictly Premium-only email invitations, shareable access links & approval workflows.',
  },
  {
    key: 'fileSharing',
    label: 'Shared Project File Operations (Premium-Only)',
    desc: 'Strictly Premium-only live file/folder & Studio workspace sharing across team members.',
  },
];

export function AdminPlansPage() {
  const { firebaseUser, hasAdminPermission } = useAuth();
  const canManagePlans = hasAdminPermission('planManagement');
  const [plans, setPlans] = useState<Record<string, SubscriptionPlan>>({
    free: DEFAULT_FREE_PLAN,
    premium: DEFAULT_PREMIUM_PLAN,
  });
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<'free' | 'premium' | null>(null);
  const [savedBanner, setSavedBanner] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [previewCycle, setPreviewCycle] = useState<'monthly' | 'yearly'>('monthly');

  useEffect(() => {
    setLoading(true);
    getPlansMap()
      .then((map) => setPlans(normalizePlansMap(map)))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const updatePlan = (
    id: 'free' | 'premium',
    updater: (cur: SubscriptionPlan) => SubscriptionPlan
  ) => {
    setPlans((prev) => ({
      ...prev,
      [id]: updater(prev[id] || (id === 'premium' ? DEFAULT_PREMIUM_PLAN : DEFAULT_FREE_PLAN)),
    }));
  };

  const handleSave = async (planId: 'free' | 'premium') => {
    if (!firebaseUser || !canManagePlans) return;
    setErrorBanner(null);
    setSavedBanner(null);
    const target = plans[planId];
    const check = validateSubscriptionPlan(target);
    if (!check.valid) {
      setErrorBanner(`${target.name}: ${check.errors.join(' ')}`);
      return;
    }
    setSavingId(planId);
    try {
      const updated = await savePlan(target, {
        uid: firebaseUser.uid,
        email: firebaseUser.email || '',
      });
      setPlans((prev) => ({ ...prev, [planId]: updated }));
      setSavedBanner(
        `${updated.name} saved (v${updated.configVersion}). Live Pricing, Studio quotas & feature gates updated.`
      );
      setTimeout(() => setSavedBanner(null), 4000);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to save plan.');
    } finally {
      setSavingId(null);
    }
  };

  const handleResetDefaults = (planId: 'free' | 'premium') => {
    const def = planId === 'premium' ? DEFAULT_PREMIUM_PLAN : DEFAULT_FREE_PLAN;
    setPlans((prev) => ({
      ...prev,
      [planId]: {
        ...def,
        configVersion: prev[planId]?.configVersion || 1,
      },
    }));
    setErrorBanner(null);
    setSavedBanner(
      `Loaded safe defaults into ${def.name} draft. Click Save ${def.name} to publish to RTDB.`
    );
  };

  if (!canManagePlans) {
    return (
      <AdminShell title="Plan & Quota Configuration">
        <div className="p-6 rounded-xl border border-amber-300 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2.5 max-w-xl">
          <Lock className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Plan Management Permission Required</p>
            <p className="mt-1">
              Your admin account does not currently have the <code className="font-mono">planManagement</code> permission enabled. Contact a Super Admin to grant access.
            </p>
          </div>
        </div>
      </AdminShell>
    );
  }

  return (
    <AdminShell title="Dynamic Free & Premium Plan System">
      {savedBanner && (
        <div className="mb-4 p-3.5 rounded-xl border border-emerald-300 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{savedBanner}</span>
        </div>
      )}
      {errorBanner && (
        <div className="mb-4 p-3.5 rounded-xl border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorBanner}</span>
        </div>
      )}

      <div className="mb-6 p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50 text-xs text-zinc-600 dark:text-zinc-400 flex flex-wrap items-center justify-between gap-3">
        <p>
          Configure pricing, promotional overrides, storage quotas, and granular Studio feature entitlements for both tiers. Changes validate cleanly, increment <code className="font-mono">configVersion</code>, record audit diffs, and sync live across Billing, Pricing, and Studio. Lowering storage limits never deletes existing user files.
        </p>
        {loading && <span className="font-mono text-[11px] text-zinc-500">Syncing RTDB…</span>}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {(['free', 'premium'] as const).map((id) => {
          const plan = plans[id] || (id === 'premium' ? DEFAULT_PREMIUM_PLAN : DEFAULT_FREE_PLAN);
          const validation = validateSubscriptionPlan(plan);

          return (
            <section
              key={id}
              aria-label={`${plan.name} configuration`}
              className="p-6 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 space-y-5 text-xs"
            >
              {/* Header */}
              <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-zinc-200 dark:border-zinc-800">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="font-display text-lg font-bold">{plan.name}</h2>
                    <span className="px-2 py-0.5 rounded font-mono text-[10px] border border-zinc-200 dark:border-zinc-800 text-zinc-500">
                      {id.toUpperCase()} · v{plan.configVersion || 1}
                    </span>
                  </div>
                  <p className="text-[11px] text-zinc-500 mt-0.5">
                    Last updated {plan.updatedAt ? new Date(plan.updatedAt).toLocaleString() : 'Default'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <label className="flex items-center gap-1.5 font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={plan.enabled}
                      onChange={(e) =>
                        updatePlan(id, (cur) => ({ ...cur, enabled: e.target.checked }))
                      }
                    />
                    <span>Enabled</span>
                  </label>
                  <label className="flex items-center gap-1.5 font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={plan.publiclyDisplayed}
                      onChange={(e) =>
                        updatePlan(id, (cur) => ({
                          ...cur,
                          publiclyDisplayed: e.target.checked,
                        }))
                      }
                    />
                    <span>Public Pricing Card</span>
                  </label>
                </div>
              </div>

              {/* Tier Identity & Copy */}
              <div className="space-y-3">
                <h3 className="font-semibold text-[11px] uppercase tracking-wider text-zinc-500">
                  Plan Identity &amp; Pricing
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block mb-1 font-medium">Display Name</label>
                    <input
                      type="text"
                      value={plan.name}
                      onChange={(e) =>
                        updatePlan(id, (cur) => ({ ...cur, name: e.target.value }))
                      }
                      className="w-full h-9 px-2.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                    />
                  </div>
                  <div>
                    <label className="block mb-1 font-medium">Tagline</label>
                    <input
                      type="text"
                      value={plan.tagline}
                      onChange={(e) =>
                        updatePlan(id, (cur) => ({ ...cur, tagline: e.target.value }))
                      }
                      className="w-full h-9 px-2.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                    />
                  </div>
                </div>
                <div>
                  <label className="block mb-1 font-medium">Description</label>
                  <textarea
                    rows={2}
                    value={plan.description || ''}
                    onChange={(e) =>
                      updatePlan(id, (cur) => ({ ...cur, description: e.target.value }))
                    }
                    className="w-full p-2.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                  />
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block mb-1 font-medium">Currency</label>
                    <select
                      value={plan.currency}
                      onChange={(e) =>
                        updatePlan(id, (cur) => ({ ...cur, currency: e.target.value }))
                      }
                      className="w-full h-9 px-2 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                    >
                      {SUPPORTED_CURRENCIES.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block mb-1 font-medium">Monthly Price</label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={plan.monthlyPrice}
                      onChange={(e) =>
                        updatePlan(id, (cur) => ({
                          ...cur,
                          monthlyPrice: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      className="w-full h-9 px-2.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block mb-1 font-medium">Yearly Price</label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={plan.yearlyPrice}
                      onChange={(e) =>
                        updatePlan(id, (cur) => ({
                          ...cur,
                          yearlyPrice: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      className="w-full h-9 px-2.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block mb-1 font-medium">Promo Monthly (opt.)</label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      placeholder="None"
                      value={plan.promoMonthlyPrice ?? ''}
                      onChange={(e) =>
                        updatePlan(id, (cur) => ({
                          ...cur,
                          promoMonthlyPrice:
                            e.target.value === '' ? null : Math.max(0, Number(e.target.value)),
                        }))
                      }
                      className="w-full h-9 px-2.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block mb-1 font-medium">Promo Yearly (opt.)</label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      placeholder="None"
                      value={plan.promoYearlyPrice ?? ''}
                      onChange={(e) =>
                        updatePlan(id, (cur) => ({
                          ...cur,
                          promoYearlyPrice:
                            e.target.value === '' ? null : Math.max(0, Number(e.target.value)),
                        }))
                      }
                      className="w-full h-9 px-2.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block mb-1 font-medium">Billing Label</label>
                    <input
                      type="text"
                      value={plan.billingPeriodLabel || 'per month'}
                      onChange={(e) =>
                        updatePlan(id, (cur) => ({
                          ...cur,
                          billingPeriodLabel: e.target.value,
                        }))
                      }
                      placeholder="per month"
                      className="w-full h-9 px-2.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                    />
                  </div>
                </div>
              </div>

              {/* Project & Storage Quotas */}
              <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 space-y-3">
                <h3 className="font-semibold text-[11px] uppercase tracking-wider text-zinc-500">
                  Project &amp; Storage Limits
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block mb-1 font-medium">Max Active Projects</label>
                    <input
                      type="number"
                      min={0}
                      value={plan.limits.maxActiveProjects}
                      onChange={(e) =>
                        updatePlan(id, (cur) => ({
                          ...cur,
                          limits: {
                            ...cur.limits,
                            maxActiveProjects: Math.max(0, Number(e.target.value) || 0),
                          },
                        }))
                      }
                      className="w-full h-9 px-2.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block mb-1 font-medium">Project Storage (MB)</label>
                    <input
                      type="number"
                      min={1}
                      step="any"
                      value={Number((plan.limits.maxProjectStorageBytes / MB).toFixed(2))}
                      onChange={(e) =>
                        updatePlan(id, (cur) => ({
                          ...cur,
                          limits: {
                            ...cur.limits,
                            maxProjectStorageBytes: Math.max(KB, Number(e.target.value) * MB),
                          },
                        }))
                      }
                      className="w-full h-9 px-2.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block mb-1 font-medium">Max Single File (KB)</label>
                    <input
                      type="number"
                      min={1}
                      value={Math.round(plan.limits.maxFileSizeBytes / KB)}
                      onChange={(e) =>
                        updatePlan(id, (cur) => ({
                          ...cur,
                          limits: {
                            ...cur.limits,
                            maxFileSizeBytes: Math.max(1, Number(e.target.value)) * KB,
                          },
                        }))
                      }
                      className="w-full h-9 px-2.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block mb-1 font-medium">Max ZIP Upload (MB)</label>
                    <input
                      type="number"
                      min={0.5}
                      step="any"
                      value={Number((plan.limits.maxZipUploadBytes / MB).toFixed(2))}
                      onChange={(e) =>
                        updatePlan(id, (cur) => ({
                          ...cur,
                          limits: {
                            ...cur.limits,
                            maxZipUploadBytes: Math.max(KB, Number(e.target.value) * MB),
                          },
                        }))
                      }
                      className="w-full h-9 px-2.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block mb-1 font-medium">Max ZIP Extracted (MB)</label>
                    <input
                      type="number"
                      min={0.5}
                      step="any"
                      value={Number((plan.limits.maxZipExtractedBytes / MB).toFixed(2))}
                      onChange={(e) =>
                        updatePlan(id, (cur) => ({
                          ...cur,
                          limits: {
                            ...cur.limits,
                            maxZipExtractedBytes: Math.max(KB, Number(e.target.value) * MB),
                          },
                        }))
                      }
                      className="w-full h-9 px-2.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block mb-1 font-medium">Warn Threshold (%)</label>
                    <input
                      type="number"
                      min={10}
                      max={99}
                      value={plan.limits.warningThresholdPct ?? 80}
                      onChange={(e) =>
                        updatePlan(id, (cur) => ({
                          ...cur,
                          limits: {
                            ...cur.limits,
                            warningThresholdPct: Number(e.target.value) || 80,
                          },
                        }))
                      }
                      className="w-full h-9 px-2.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block mb-1 font-medium">Max Files / Project</label>
                    <input
                      type="number"
                      min={1}
                      value={plan.limits.maxFilesPerProject}
                      onChange={(e) =>
                        updatePlan(id, (cur) => ({
                          ...cur,
                          limits: {
                            ...cur.limits,
                            maxFilesPerProject: Math.max(1, Number(e.target.value) || 1),
                          },
                        }))
                      }
                      className="w-full h-9 px-2.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block mb-1 font-medium">Max Folders / Project</label>
                    <input
                      type="number"
                      min={0}
                      value={plan.limits.maxFoldersPerProject}
                      onChange={(e) =>
                        updatePlan(id, (cur) => ({
                          ...cur,
                          limits: {
                            ...cur.limits,
                            maxFoldersPerProject: Math.max(0, Number(e.target.value) || 0),
                          },
                        }))
                      }
                      className="w-full h-9 px-2.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block mb-1 font-medium">Max Folder Depth</label>
                    <input
                      type="number"
                      min={1}
                      max={32}
                      value={plan.limits.maxNestingDepth}
                      onChange={(e) =>
                        updatePlan(id, (cur) => ({
                          ...cur,
                          limits: {
                            ...cur.limits,
                            maxNestingDepth: Math.max(1, Number(e.target.value) || 1),
                          },
                        }))
                      }
                      className="w-full h-9 px-2.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block mb-1 font-medium">Max Team Members / Project</label>
                    <input
                      type="number"
                      min={0}
                      max={200}
                      disabled={id === 'free'}
                      value={id === 'free' ? 0 : (plan.limits.maxTeamMembersPerProject ?? 15)}
                      onChange={(e) =>
                        updatePlan(id, (cur) => ({
                          ...cur,
                          limits: {
                            ...cur.limits,
                            maxTeamMembersPerProject: Math.max(0, Math.min(200, Number(e.target.value) || 0)),
                          },
                        }))
                      }
                      className="w-full h-9 px-2.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 tabular-nums disabled:opacity-50"
                    />
                  </div>
                  <div>
                    <label className="block mb-1 font-medium">Max Pending Invites / Project</label>
                    <input
                      type="number"
                      min={0}
                      max={500}
                      disabled={id === 'free'}
                      value={id === 'free' ? 0 : (plan.limits.maxPendingInvitationsPerProject ?? 25)}
                      onChange={(e) =>
                        updatePlan(id, (cur) => ({
                          ...cur,
                          limits: {
                            ...cur.limits,
                            maxPendingInvitationsPerProject: Math.max(
                              0,
                              Math.min(500, Number(e.target.value) || 0)
                            ),
                          },
                        }))
                      }
                      className="w-full h-9 px-2.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 tabular-nums disabled:opacity-50"
                    />
                  </div>
                </div>
              </div>

              {/* Granular Feature Permissions */}
              <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-semibold text-[11px] uppercase tracking-wider text-zinc-500">
                    Studio Feature &amp; Integration Entitlements
                  </h3>
                  {id === 'free' && (
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400">
                      Sharing strictly locked on Free
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {ADMIN_FEATURE_FIELDS.map((field) => {
                    const isStrictPremiumOnly =
                      field.key === 'teamCollaboration' ||
                      field.key === 'projectSharing' ||
                      field.key === 'fileSharing';
                    const lockedForFree = id === 'free' && isStrictPremiumOnly;
                    return (
                      <label
                        key={field.key}
                        className={`flex items-start gap-2.5 p-2.5 rounded-lg border border-zinc-200/80 dark:border-zinc-800/80 ${
                          lockedForFree
                            ? 'opacity-55 bg-zinc-50 dark:bg-zinc-900/30 cursor-not-allowed'
                            : 'hover:bg-zinc-50 dark:hover:bg-zinc-900/50 cursor-pointer'
                        }`}
                      >
                        <input
                          type="checkbox"
                          disabled={lockedForFree}
                          checked={lockedForFree ? false : Boolean(plan.features[field.key])}
                          onChange={(e) => {
                            if (lockedForFree) return;
                            updatePlan(id, (cur) => ({
                              ...cur,
                              features: {
                                ...cur.features,
                                [field.key]: e.target.checked,
                              },
                            }));
                          }}
                          className="mt-0.5"
                        />
                        <div>
                          <p className="font-semibold leading-snug">{field.label}</p>
                          <p className="text-[11px] text-zinc-500 leading-snug mt-0.5">
                            {lockedForFree ? 'Strictly Premium-only (cannot be enabled on Free).' : field.desc}
                          </p>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              {!validation.valid && (
                <div className="p-3 rounded-lg border border-amber-300 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 space-y-1">
                  <p className="font-semibold">Fix before saving:</p>
                  <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                    {validation.errors.map((err) => (
                      <li key={err}>{err}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => handleResetDefaults(id)}
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-900 font-medium"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Defaults</span>
                </button>
                <button
                  type="button"
                  disabled={!validation.valid || savingId === id}
                  onClick={() => handleSave(id)}
                  className="h-9 px-4 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold disabled:opacity-40"
                >
                  {savingId === id ? 'Saving…' : `Save ${plan.name}`}
                </button>
              </div>
            </section>
          );
        })}
      </div>

      {/* Live Public Pricing Preview */}
      <section className="mt-8 p-6 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/40 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold">
              Live Public Pricing Page Preview
            </h2>
            <p className="text-xs text-zinc-500">
              Preview reflects unsaved edits above in real time, including promo prices and visibility toggles.
            </p>
          </div>
          <div className="inline-flex p-1 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs">
            {(['monthly', 'yearly'] as const).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setPreviewCycle(c)}
                className={`px-3 py-1 rounded-md font-semibold capitalize ${
                  previewCycle === c
                    ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950'
                    : 'text-zinc-500'
                }`}
              >
                {c}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {(['free', 'premium'] as const).map((id) => {
            const p = plans[id] || (id === 'premium' ? DEFAULT_PREMIUM_PLAN : DEFAULT_FREE_PLAN);
            const pricing = getEffectivePlanPrice(p, previewCycle);
            return (
              <div
                key={id}
                className={`p-5 rounded-xl border bg-white dark:bg-zinc-950 text-xs space-y-2 ${
                  !p.enabled || !p.publiclyDisplayed
                    ? 'border-dashed border-zinc-300 dark:border-zinc-700 opacity-65'
                    : 'border-zinc-200 dark:border-zinc-800'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display text-base font-bold">{p.name}</span>
                  <span className="px-2 py-0.5 rounded font-mono text-[10px] border border-zinc-200 dark:border-zinc-800">
                    {!p.enabled
                      ? 'Disabled'
                      : !p.publiclyDisplayed
                        ? 'Hidden on /pricing'
                        : 'Live on /pricing'}
                  </span>
                </div>
                <p className="text-zinc-500">{p.tagline}</p>
                <div className="flex items-baseline gap-2 pt-1">
                  <span className="font-display text-2xl font-bold tabular-nums">
                    {formatPlanPrice(pricing.activePrice, p.currency)}
                  </span>
                  {pricing.hasPromo && (
                    <span className="line-through text-zinc-400 tabular-nums">
                      {formatPlanPrice(pricing.regularPrice, p.currency)}
                    </span>
                  )}
                  <span className="text-zinc-500">
                    /{previewCycle === 'yearly' ? 'yr' : p.billingPeriodLabel || 'mo'}
                  </span>
                </div>
                <p className="text-[11px] font-mono text-zinc-500 pt-1">
                  {p.limits.maxActiveProjects} projects ·{' '}
                  {formatBytes(p.limits.maxProjectStorageBytes)} storage ·{' '}
                  {p.limits.maxFilesPerProject} files ·{' '}
                  {Object.values(p.features).filter(Boolean).length}/{ADMIN_FEATURE_FIELDS.length}{' '}
                  features enabled
                </p>
              </div>
            );
          })}
        </div>
      </section>
    </AdminShell>
  );
}

export function AdminProjectsPage() {
  const [projects, setProjects] = useState<ProjectSummary[]>([]);

  useEffect(() => {
    listAllUserProjectsForAdmin()
      .then((map) => {
        const out: ProjectSummary[] = [];
        for (const bucket of Object.values(map)) {
          for (const p of Object.values(bucket || {})) out.push(p);
        }
        setProjects(out.sort((a, b) => b.updatedAt - a.updatedAt));
      })
      .catch(() => {});
  }, []);

  return (
    <AdminShell title="Platform Projects">
      <div className="border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900">
              <th className="py-3 px-4 font-semibold">Project</th>
              <th className="py-3 px-4 font-semibold">Owner UID</th>
              <th className="py-3 px-4 font-semibold">Files</th>
              <th className="py-3 px-4 font-semibold">Storage</th>
              <th className="py-3 px-4 font-semibold">Slug</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {projects.map((p) => (
              <tr key={`${p.ownerUid}-${p.id}`}>
                <td className="py-3 px-4 font-semibold">{p.name}</td>
                <td className="py-3 px-4 font-mono text-zinc-500">{p.ownerUid}</td>
                <td className="py-3 px-4 tabular-nums">{p.fileCount || 0}</td>
                <td className="py-3 px-4 tabular-nums">
                  {formatBytes(p.totalEncodedBytes || 0)}
                </td>
                <td className="py-3 px-4 font-mono">
                  {p.publishedSlug ? `/${p.publishedSlug}` : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </AdminShell>
  );
}

export function AdminPublishedSitesPage() {
  const { firebaseUser } = useAuth();
  const [sites, setSites] = useState<PublishedSiteRecord[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = () =>
    listAllPublishedSites()
      .then(setSites)
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load published sites.'));
  useEffect(() => {
    load();
  }, []);

  const handleToggle = async (site: PublishedSiteRecord) => {
    if (!firebaseUser) return;
    setError(null);
    const nextStatus = site.status === 'active' ? 'disabled' : 'active';
    const reason =
      nextStatus === 'disabled'
        ? window.prompt('Reason for disabling site:', 'Moderation review') || ''
        : '';
    try {
      await togglePublishedSiteStatus({
        slug: site.slug,
        status: nextStatus,
        reason,
        actor: { uid: firebaseUser.uid, email: firebaseUser.email || '' },
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update published site status.');
    }
  };

  const handleRelease = async (site: PublishedSiteRecord) => {
    if (!firebaseUser) return;
    if (!window.confirm(`Unpublish and release slug "/${site.slug}"?`)) return;
    setError(null);
    try {
      await releasePublishedSlug({
        site,
        actor: { uid: firebaseUser.uid, email: firebaseUser.email || '' },
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to release published slug.');
    }
  };

  return (
    <AdminShell title="Published Websites Moderation">
      {error && (
        <div className="mb-4 p-3 rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      <div className="border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900">
              <th className="py-3 px-4 font-semibold">Slug</th>
              <th className="py-3 px-4 font-semibold">Owner</th>
              <th className="py-3 px-4 font-semibold">Files / Size</th>
              <th className="py-3 px-4 font-semibold">Status</th>
              <th className="py-3 px-4 font-semibold text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {sites.map((s) => (
              <tr key={s.slug}>
                <td className="py-3 px-4 font-mono">
                  <a
                    href={`/${s.slug}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    /{s.slug}
                  </a>
                </td>
                <td className="py-3 px-4">{s.ownerName}</td>
                <td className="py-3 px-4 tabular-nums">
                  {s.fileCount} files · {formatBytes(s.totalEncodedBytes)}
                </td>
                <td className="py-3 px-4 font-semibold">
                  {s.status === 'active' ? 'Active' : 'Disabled'}
                </td>
                <td className="py-3 px-4 text-right space-x-2">
                  <button
                    type="button"
                    onClick={() => handleToggle(s)}
                    className="px-2.5 py-1 rounded border border-zinc-200 dark:border-zinc-800 font-semibold"
                  >
                    {s.status === 'active' ? 'Disable' : 'Restore'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRelease(s)}
                    className="px-2.5 py-1 rounded border border-red-300 dark:border-red-900 text-red-600 font-semibold"
                  >
                    Release Slug
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </AdminShell>
  );
}

export function AdminProvidersPage() {
  const { firebaseUser } = useAuth();
  const [providers, setProviders] = useState<ProviderTemplateRecord[]>(
    DEFAULT_PROVIDER_CATALOGUE
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<
    'all' | 'enabled' | 'disabled' | 'both' | 'free_only' | 'premium_only'
  >('all');
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  // Sub-modals
  const [editing, setEditing] = useState<
    | null
    | (Omit<ProviderTemplateRecord, 'createdAt' | 'updatedAt'> & { createdAt?: number })
  >(null);
  const [accessTarget, setAccessTarget] = useState<ProviderTemplateRecord | null>(null);
  const [modelsTarget, setModelsTarget] = useState<ProviderTemplateRecord | null>(null);
  const [endpointsTarget, setEndpointsTarget] = useState<ProviderTemplateRecord | null>(null);
  const [detailsTarget, setDetailsTarget] = useState<ProviderTemplateRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProviderTemplateRecord | null>(null);

  const load = async () => {
    const list = await listProviderCatalogue().catch(() => DEFAULT_PROVIDER_CATALOGUE);
    setProviders(list);
  };

  useEffect(() => {
    void load();
  }, []);

  const flashSaved = (msg: string) => {
    setErrorMsg(null);
    setSavedMsg(msg);
    setTimeout(() => setSavedMsg(null), 3000);
  };

  const openNewProviderModal = () => {
    setErrorMsg(null);
    setEditing({
      id: '',
      name: '',
      category: 'gateway',
      websiteUrl: '',
      docsUrl: '',
      baseUrl: '',
      compatibilityType: 'openai_compatible',
      modelsEndpoint: '/models',
      chatEndpoint: '/chat/completions',
      authHeaderName: 'Authorization',
      authPrefix: 'Bearer ',
      apiVersion: '',
      description: '',
      corsNote: 'Routed through CraftSite /api/ai/* proxy.',
      globalInstructions: '',
      modelConfigNotes: '',
      enabled: true,
      accessLevel: 'both', // Default per platform policy
      supportedCapabilities: {
        streaming: true,
        modelDiscovery: true,
      },
      displayOrder: providers.length + 1,
      builtIn: false,
      readOnly: false,
    });
  };

  const handleSaveProviderForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !editing) return;
    setErrorMsg(null);
    const derivedId =
      editing.id.trim() ||
      editing.name
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');

    const check = validateProviderBaseUrl(editing.baseUrl, {
      allowEmpty: derivedId === 'anyscale' || editing.compatibilityType === 'gemini_compatible',
    });
    if (!check.valid) {
      setErrorMsg(check.error || 'Invalid provider Base API URL.');
      return;
    }

    try {
      await saveProviderCatalogueEntry(
        {
          ...editing,
          id: derivedId,
          accessLevel: editing.accessLevel || 'both',
        },
        { uid: firebaseUser.uid, email: firebaseUser.email || '' }
      );
      setEditing(null);
      flashSaved(`Provider "${editing.name}" saved.`);
      await load();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save provider.');
    }
  };

  const handleToggleEnabled = async (item: ProviderTemplateRecord) => {
    if (!firebaseUser) return;
    setOpenMenuId(null);
    await saveProviderCatalogueEntry(
      { ...item, enabled: !item.enabled },
      { uid: firebaseUser.uid, email: firebaseUser.email || '' },
      `AI Provider ${item.enabled ? 'Disabled' : 'Enabled'}: ${item.name}`
    );
    flashSaved(`"${item.name}" ${item.enabled ? 'disabled' : 'enabled'}.`);
    await load();
  };

  const handleMoveOrder = async (item: ProviderTemplateRecord, dir: -1 | 1) => {
    if (!firebaseUser) return;
    const idx = providers.findIndex((p) => p.id === item.id);
    const nextIdx = idx + dir;
    if (idx < 0 || nextIdx < 0 || nextIdx >= providers.length) return;
    const nextList = [...providers];
    const [moved] = nextList.splice(idx, 1);
    nextList.splice(nextIdx, 0, moved);
    await reorderProviderCatalogue(nextList, {
      uid: firebaseUser.uid,
      email: firebaseUser.email || '',
    });
    setOpenMenuId(null);
    flashSaved(`Updated display order for "${item.name}".`);
    await load();
  };

  const filteredProviders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return providers.filter((p) => {
      if (filterMode === 'enabled' && !p.enabled) return false;
      if (filterMode === 'disabled' && p.enabled) return false;
      if (filterMode === 'both' && p.accessLevel !== 'both') return false;
      if (filterMode === 'free_only' && p.accessLevel !== 'free_only') return false;
      if (filterMode === 'premium_only' && p.accessLevel !== 'premium_only') return false;
      if (
        q &&
        !p.name.toLowerCase().includes(q) &&
        !p.id.toLowerCase().includes(q) &&
        !p.baseUrl.toLowerCase().includes(q) &&
        !p.description.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [providers, searchQuery, filterMode]);

  return (
    <AdminShell title="AI Providers & Gateway Catalogue">
      <div className="mb-5 p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-xs text-zinc-600 dark:text-zinc-400">
        Control official providers and API gateways visible in users&apos; AI Provider Catalogue, configure endpoint metadata, and set independent subscription access rules (<strong>Both Free &amp; Premium</strong>, <strong>Free Only</strong>, or <strong>Premium Only</strong>). User API keys are held in users&apos; browser vaults only and are never visible to administrators.
      </div>

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search providers, IDs, or Base URLs…"
            className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs w-64"
          />
          <div className="flex flex-wrap gap-1.5 text-[11px]">
            {(
              [
                ['all', `All (${providers.length})`],
                ['enabled', 'Enabled'],
                ['disabled', 'Disabled'],
                ['both', 'Both'],
                ['free_only', 'Free Only'],
                ['premium_only', 'Premium Only'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilterMode(k)}
                className={`px-2.5 py-1 rounded-md border font-medium ${
                  filterMode === k
                    ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 border-zinc-950 dark:border-white'
                    : 'border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={openNewProviderModal}
          className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add AI Provider</span>
        </button>
      </div>

      {savedMsg && (
        <div className="mb-4 p-3 rounded-lg border border-emerald-300 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-800 dark:text-emerald-200">
          {savedMsg}
        </div>
      )}
      {errorMsg && (
        <div className="mb-4 p-3 rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      <div className="space-y-2.5">
        {filteredProviders.map((item, idx) => {
          const isReadOnly = isReadOnlyProviderTemplate(item);
          return (
          <div
            key={item.id}
            className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 flex items-start justify-between gap-4 text-xs relative"
          >
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[10px] text-zinc-500">
                  #{item.displayOrder ?? idx + 1}
                </span>
                <h2 className="font-display text-sm font-bold">{item.name}</h2>
                <span className="px-2 py-0.5 rounded border border-zinc-200 dark:border-zinc-800 text-[10px] font-mono uppercase">
                  {item.category}
                </span>
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-mono font-semibold ${
                    item.enabled
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                      : 'bg-zinc-100 text-zinc-500 dark:bg-zinc-900'
                  }`}
                >
                  {item.enabled ? 'ENABLED' : 'DISABLED'}
                </span>
                <span className="px-2 py-0.5 rounded border border-zinc-200 dark:border-zinc-800 text-[10px] font-mono">
                  {formatAccessLevelLabel(item.accessLevel)}
                </span>
                {isReadOnly && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-zinc-200 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 text-[10px] font-mono">
                    <Lock className="w-2.5 h-2.5" />
                    <span>Preconfigured Read-Only</span>
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-zinc-500">
                <span>ID: {item.id}</span>
                <span>URL: {item.baseUrl || '(Deployment URL per user)'}</span>
                <span>Compat: {item.compatibilityType}</span>
                {item.docsUrl && (
                  <a
                    href={item.docsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    <span>Docs</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>

              <p className="text-zinc-600 dark:text-zinc-400">{item.description}</p>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                disabled={idx === 0}
                onClick={() => handleMoveOrder(item, -1)}
                aria-label={`Move ${item.name} up`}
                className="p-1.5 rounded border border-zinc-200 dark:border-zinc-800 disabled:opacity-30 hover:bg-zinc-100 dark:hover:bg-zinc-900"
              >
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={idx === filteredProviders.length - 1}
                onClick={() => handleMoveOrder(item, 1)}
                aria-label={`Move ${item.name} down`}
                className="p-1.5 rounded border border-zinc-200 dark:border-zinc-800 disabled:opacity-30 hover:bg-zinc-100 dark:hover:bg-zinc-900"
              >
                <ArrowDown className="w-3.5 h-3.5" />
              </button>

              <div className="relative">
                <button
                  type="button"
                  onClick={() =>
                    setOpenMenuId((cur) => (cur === item.id ? null : item.id))
                  }
                  aria-label={`Actions for ${item.name}`}
                  className="p-1.5 rounded border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-900"
                >
                  <MoreVertical className="w-3.5 h-3.5" />
                </button>

                {openMenuId === item.id && (
                  <div className="absolute right-0 mt-1 w-60 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 shadow-xl z-30 py-1 text-xs">
                    {!isReadOnly && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditing({ ...item });
                          setOpenMenuId(null);
                        }}
                        className="w-full px-3 py-2 text-left hover:bg-zinc-100 dark:hover:bg-zinc-900 flex items-center gap-2"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Edit Provider</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setAccessTarget(item);
                        setOpenMenuId(null);
                      }}
                      className="w-full px-3 py-2 text-left hover:bg-zinc-100 dark:hover:bg-zinc-900 flex items-center gap-2"
                    >
                      <Shield className="w-3.5 h-3.5" />
                      <span>Change Access</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleEnabled(item)}
                      className="w-full px-3 py-2 text-left hover:bg-zinc-100 dark:hover:bg-zinc-900 flex items-center gap-2"
                    >
                      <Power className="w-3.5 h-3.5" />
                      <span>{item.enabled ? 'Disable Provider' : 'Enable Provider'}</span>
                    </button>
                    {!isReadOnly && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setModelsTarget({ ...item });
                            setOpenMenuId(null);
                          }}
                          className="w-full px-3 py-2 text-left hover:bg-zinc-100 dark:hover:bg-zinc-900 flex items-center gap-2"
                        >
                          <Sliders className="w-3.5 h-3.5" />
                          <span>Configure Models</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEndpointsTarget({ ...item });
                            setOpenMenuId(null);
                          }}
                          className="w-full px-3 py-2 text-left hover:bg-zinc-100 dark:hover:bg-zinc-900 flex items-center gap-2"
                        >
                          <Link2 className="w-3.5 h-3.5" />
                          <span>Configure API Endpoints</span>
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setDetailsTarget(item);
                        setOpenMenuId(null);
                      }}
                      className="w-full px-3 py-2 text-left hover:bg-zinc-100 dark:hover:bg-zinc-900 flex items-center gap-2"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>View Provider Details</span>
                    </button>
                    {isReadOnly ? (
                      <div className="px-3 py-2 text-[11px] text-zinc-500 border-t border-zinc-200 dark:border-zinc-800 flex items-center gap-1.5">
                        <Lock className="w-3 h-3 shrink-0" />
                        <span>Core config &amp; delete locked</span>
                      </div>
                    ) : (
                      <>
                        <div className="my-1 border-t border-zinc-200 dark:border-zinc-800" />
                        <button
                          type="button"
                          onClick={() => {
                            setDeleteTarget(item);
                            setOpenMenuId(null);
                          }}
                          className="w-full px-3 py-2 text-left text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 flex items-center gap-2"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Delete Provider</span>
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
          );
        })}
      </div>

      {/* Add / Edit Provider Modal */}
      {editing && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 overflow-y-auto"
        >
          <form
            onSubmit={handleSaveProviderForm}
            className="max-w-xl w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 space-y-4 text-xs shadow-xl my-8 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold">
                {editing.builtIn || providers.some((p) => p.id === editing.id && editing.id)
                  ? `Edit Provider · ${editing.name}`
                  : 'Add New AI Provider'}
              </h2>
              <button type="button" onClick={() => setEditing(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">Provider Name *</label>
                <input
                  type="text"
                  required
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  placeholder="e.g. Radox AI"
                  className="w-full h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Provider Slug ID</label>
                <input
                  type="text"
                  disabled={Boolean(editing.builtIn)}
                  value={editing.id}
                  onChange={(e) => setEditing({ ...editing, id: e.target.value })}
                  placeholder="auto-generated if blank"
                  className="w-full h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono disabled:opacity-60"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">Base API URL</label>
                <input
                  type="url"
                  value={editing.baseUrl}
                  onChange={(e) => setEditing({ ...editing, baseUrl: e.target.value })}
                  placeholder="https://radoxai.com/v1"
                  className="w-full h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Compatibility Type</label>
                <select
                  value={editing.compatibilityType}
                  onChange={(e) => {
                    const nextCompat = e.target.value as ProviderCompatibilityType;
                    const preset =
                      nextCompat === 'gemini_compatible'
                        ? {
                            modelsEndpoint: '/models',
                            chatEndpoint: '/models/{model}:generateContent',
                            authHeaderName: 'x-goog-api-key',
                            authPrefix: '',
                          }
                        : nextCompat === 'anthropic_compatible'
                          ? {
                              modelsEndpoint: '/models',
                              chatEndpoint: '/messages',
                              authHeaderName: 'x-api-key',
                              authPrefix: '',
                            }
                          : {
                              modelsEndpoint: '/models',
                              chatEndpoint: '/chat/completions',
                              authHeaderName: 'Authorization',
                              authPrefix: 'Bearer ',
                            };
                    setEditing({
                      ...editing,
                      compatibilityType: nextCompat,
                      ...preset,
                    });
                  }}
                  className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                >
                  <option value="openai_compatible">OpenAI Compatible</option>
                  <option value="gemini_compatible">Gemini Compatible</option>
                  <option value="anthropic_compatible">Anthropic Compatible</option>
                  <option value="custom_http">Custom HTTP</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div>
                <label className="block font-semibold mb-1">Models Path</label>
                <input
                  type="text"
                  value={editing.modelsEndpoint}
                  onChange={(e) => setEditing({ ...editing, modelsEndpoint: e.target.value })}
                  className="w-full h-8 px-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono text-[11px]"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Chat Path</label>
                <input
                  type="text"
                  value={editing.chatEndpoint}
                  onChange={(e) => setEditing({ ...editing, chatEndpoint: e.target.value })}
                  className="w-full h-8 px-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono text-[11px]"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Auth Header</label>
                <input
                  type="text"
                  value={editing.authHeaderName}
                  onChange={(e) => setEditing({ ...editing, authHeaderName: e.target.value })}
                  className="w-full h-8 px-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono text-[11px]"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Auth Prefix</label>
                <input
                  type="text"
                  value={editing.authPrefix}
                  onChange={(e) => setEditing({ ...editing, authPrefix: e.target.value })}
                  className="w-full h-8 px-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono text-[11px]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold mb-1">Category</label>
                <select
                  value={editing.category}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      category: e.target.value as 'official' | 'gateway',
                    })
                  }
                  className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                >
                  <option value="official">Official Provider</option>
                  <option value="gateway">API Gateway</option>
                </select>
              </div>

              <div>
                <label className="block font-semibold mb-1">
                  Subscription Access
                </label>
                <select
                  value={editing.accessLevel}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      accessLevel: e.target.value as ProviderAccessLevel,
                    })
                  }
                  className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                >
                  <option value="both">Both (Free &amp; Premium)</option>
                  <option value="free_only">Free Users Only</option>
                  <option value="premium_only">Premium Users Only</option>
                </select>
              </div>

              <label className="flex items-center gap-2 pt-5 font-semibold">
                <input
                  type="checkbox"
                  checked={editing.enabled}
                  onChange={(e) => setEditing({ ...editing, enabled: e.target.checked })}
                />
                <span>Enabled in Catalogue</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">Website URL</label>
                <input
                  type="url"
                  value={editing.websiteUrl || ''}
                  onChange={(e) => setEditing({ ...editing, websiteUrl: e.target.value })}
                  className="w-full h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Docs URL</label>
                <input
                  type="url"
                  value={editing.docsUrl || ''}
                  onChange={(e) => setEditing({ ...editing, docsUrl: e.target.value })}
                  className="w-full h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold mb-1">Description</label>
              <textarea
                rows={2}
                value={editing.description}
                onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                className="w-full p-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
              />
            </div>

            <div>
              <label className="block font-semibold mb-1">
                Optional Global Provider Prompt Instructions
              </label>
              <textarea
                rows={2}
                value={editing.globalInstructions}
                onChange={(e) =>
                  setEditing({ ...editing, globalInstructions: e.target.value })
                }
                placeholder="Optional guidelines appended when generating via this provider…"
                className="w-full p-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="h-9 px-4 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-9 px-4 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold"
              >
                Save Provider
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Change Access Modal */}
      {accessTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60"
        >
          <div className="max-w-sm w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-5 space-y-4 text-xs shadow-xl">
            <h3 className="font-display text-base font-bold">
              Change Subscription Access · {accessTarget.name}
            </h3>
            <div className="space-y-2">
              {(
                [
                  ['both', 'Both (Free & Premium)'],
                  ['free_only', 'Free Users Only'],
                  ['premium_only', 'Premium Users Only'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={async () => {
                    if (!firebaseUser) return;
                    await saveProviderCatalogueEntry(
                      { ...accessTarget, accessLevel: val },
                      { uid: firebaseUser.uid, email: firebaseUser.email || '' },
                      `AI Provider Access Changed: ${accessTarget.name} -> ${val}`
                    );
                    setAccessTarget(null);
                    flashSaved(`Access for "${accessTarget.name}" set to ${label}.`);
                    await load();
                  }}
                  className={`w-full p-2.5 rounded-lg border text-left font-semibold ${
                    accessTarget.accessLevel === val
                      ? 'border-zinc-950 dark:border-white bg-zinc-100 dark:bg-zinc-900'
                      : 'border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setAccessTarget(null)}
              className="w-full h-9 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Configure Models & Capabilities Modal */}
      {modelsTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60"
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!firebaseUser) return;
              await saveProviderCatalogueEntry(
                modelsTarget,
                { uid: firebaseUser.uid, email: firebaseUser.email || '' },
                `AI Provider Models Configured: ${modelsTarget.name}`
              );
              setModelsTarget(null);
              flashSaved(`Model capabilities updated for "${modelsTarget.name}".`);
              await load();
            }}
            className="max-w-md w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-5 space-y-4 text-xs shadow-xl"
          >
            <h3 className="font-display text-base font-bold">
              Configure Models &amp; Capabilities · {modelsTarget.name}
            </h3>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ['streaming', 'SSE Streaming'],
                  ['modelDiscovery', '/models Discovery'],
                  ['vision', 'Vision Input'],
                  ['toolCalling', 'Tool Calling'],
                  ['reasoning', 'Reasoning'],
                  ['jsonOutput', 'JSON Output'],
                ] as const
              ).map(([capKey, capLabel]) => (
                <label key={capKey} className="flex items-center gap-2 font-medium">
                  <input
                    type="checkbox"
                    checked={Boolean(modelsTarget.supportedCapabilities?.[capKey])}
                    onChange={(e) =>
                      setModelsTarget({
                        ...modelsTarget,
                        supportedCapabilities: {
                          ...modelsTarget.supportedCapabilities,
                          streaming: modelsTarget.supportedCapabilities?.streaming ?? true,
                          modelDiscovery:
                            modelsTarget.supportedCapabilities?.modelDiscovery ?? true,
                          [capKey]: e.target.checked,
                        },
                      })
                    }
                  />
                  <span>{capLabel}</span>
                </label>
              ))}
            </div>
            <div>
              <label className="block font-semibold mb-1">Model Configuration Notes</label>
              <textarea
                rows={3}
                value={modelsTarget.modelConfigNotes || ''}
                onChange={(e) =>
                  setModelsTarget({ ...modelsTarget, modelConfigNotes: e.target.value })
                }
                placeholder="Recommended model IDs or compatibility notes…"
                className="w-full p-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModelsTarget(null)}
                className="h-9 px-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-9 px-4 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold"
              >
                Save Capabilities
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Configure API Endpoints Modal */}
      {endpointsTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60"
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!firebaseUser) return;
              await saveProviderCatalogueEntry(
                endpointsTarget,
                { uid: firebaseUser.uid, email: firebaseUser.email || '' },
                `AI Provider Endpoints Configured: ${endpointsTarget.name}`
              );
              setEndpointsTarget(null);
              flashSaved(`Endpoints updated for "${endpointsTarget.name}".`);
              await load();
            }}
            className="max-w-md w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-5 space-y-3 text-xs shadow-xl"
          >
            <h3 className="font-display text-base font-bold">
              Configure API Endpoints · {endpointsTarget.name}
            </h3>
            <div>
              <label className="block font-semibold mb-1">Base API URL</label>
              <input
                type="url"
                value={endpointsTarget.baseUrl}
                onChange={(e) =>
                  setEndpointsTarget({ ...endpointsTarget, baseUrl: e.target.value })
                }
                className="w-full h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">Models Endpoint</label>
                <input
                  type="text"
                  value={endpointsTarget.modelsEndpoint}
                  onChange={(e) =>
                    setEndpointsTarget({
                      ...endpointsTarget,
                      modelsEndpoint: e.target.value,
                    })
                  }
                  className="w-full h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Chat Endpoint</label>
                <input
                  type="text"
                  value={endpointsTarget.chatEndpoint}
                  onChange={(e) =>
                    setEndpointsTarget({
                      ...endpointsTarget,
                      chatEndpoint: e.target.value,
                    })
                  }
                  className="w-full h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono"
                />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block font-semibold mb-1">Auth Header</label>
                <input
                  type="text"
                  value={endpointsTarget.authHeaderName}
                  onChange={(e) =>
                    setEndpointsTarget({
                      ...endpointsTarget,
                      authHeaderName: e.target.value,
                    })
                  }
                  className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Auth Prefix</label>
                <input
                  type="text"
                  value={endpointsTarget.authPrefix}
                  onChange={(e) =>
                    setEndpointsTarget({
                      ...endpointsTarget,
                      authPrefix: e.target.value,
                    })
                  }
                  className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">API Version</label>
                <input
                  type="text"
                  value={endpointsTarget.apiVersion || ''}
                  onChange={(e) =>
                    setEndpointsTarget({
                      ...endpointsTarget,
                      apiVersion: e.target.value,
                    })
                  }
                  className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEndpointsTarget(null)}
                className="h-9 px-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-9 px-4 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold"
              >
                Save Endpoints
              </button>
            </div>
          </form>
        </div>
      )}

      {/* View Provider Details Modal */}
      {detailsTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60"
        >
          <div className="max-w-lg w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 space-y-3 text-xs shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold">{detailsTarget.name}</h3>
              <button type="button" onClick={() => setDetailsTarget(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 font-mono text-[11px] space-y-1">
              <p>ID: {detailsTarget.id}</p>
              <p>Base URL: {detailsTarget.baseUrl || '(User Deployment URL)'}</p>
              <p>Compatibility: {detailsTarget.compatibilityType}</p>
              <p>Models Path: {detailsTarget.modelsEndpoint}</p>
              <p>Chat Path: {detailsTarget.chatEndpoint}</p>
              <p>Auth Header: {detailsTarget.authHeaderName} ({JSON.stringify(detailsTarget.authPrefix)})</p>
              <p>Access Policy: {formatAccessLevelLabel(detailsTarget.accessLevel)}</p>
              <p>Status: {detailsTarget.enabled ? 'Enabled' : 'Disabled'}</p>
            </div>
            <p className="text-zinc-600 dark:text-zinc-400">
              {detailsTarget.description}
            </p>
            <p className="text-[11px] text-zinc-500">
              Privacy guarantee: Admins govern provider catalogue availability only and can never view or access any user&apos;s API keys.
            </p>
            <button
              type="button"
              onClick={() => setDetailsTarget(null)}
              className="w-full h-9 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* Delete Provider Confirmation */}
      {deleteTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60"
        >
          <div className="max-w-sm w-full rounded-xl border border-red-300 dark:border-red-900 bg-white dark:bg-zinc-950 p-5 space-y-4 text-xs shadow-xl">
            <h3 className="font-display text-base font-bold text-red-600 dark:text-red-400">
              Remove AI Provider
            </h3>
            <p>
              Remove <strong>{deleteTarget.name}</strong> from the platform AI catalogue? Existing user connection configs remain untouched.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="h-9 px-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (!firebaseUser) return;
                  await deleteProviderCatalogueEntry(
                    deleteTarget.id,
                    deleteTarget.name,
                    { uid: firebaseUser.uid, email: firebaseUser.email || '' }
                  );
                  setDeleteTarget(null);
                  flashSaved(`Removed "${deleteTarget.name}" from catalogue.`);
                  await load();
                }}
                className="h-9 px-4 rounded-lg bg-red-600 text-white font-semibold"
              >
                Delete Provider
              </button>
            </div>
          </div>
        </div>
      )}
    </AdminShell>
  );
}

export function AdminPromptsPage() {
  const { firebaseUser } = useAuth();
  const [sectionTab, setSectionTab] = useState<'custom' | 'base'>('custom');

  // Base Prompt Templates
  const [templates, setTemplates] = useState<PromptTemplate[]>([]);
  const [selected, setSelected] = useState<PromptTemplate | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  // Custom AI Prompts
  const [customPrompts, setCustomPrompts] = useState<CustomPromptItem[]>([]);
  const [placement, setPlacement] = useState<CustomPromptPlacement>('before_context');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<
    'all' | 'enabled' | 'disabled' | 'free_only' | 'premium_only' | 'both'
  >('all');
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [previewTier, setPreviewTier] = useState<'free' | 'premium'>('free');

  // Editor / Access / View / Delete dialogs
  const [editingPrompt, setEditingPrompt] = useState<
    | null
    | {
        id?: string;
        name: string;
        description: string;
        content: string;
        enabled: boolean;
        accessType: PromptAccessType;
        order: number;
        createdAt?: number;
      }
  >(null);
  const [accessPrompt, setAccessPrompt] = useState<CustomPromptItem | null>(null);
  const [detailsPrompt, setDetailsPrompt] = useState<CustomPromptItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CustomPromptItem | null>(null);

  // Explicit admin test prompt via server Gemini
  const [testUserInput, setTestUserInput] = useState(
    'Build a clean modern SaaS landing page with pricing table and contact form.'
  );
  const [testingPrompt, setTestingPrompt] = useState(false);
  const [testOutput, setTestOutput] = useState<string | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  const load = async () => {
    const [tplList, cPrompts, cCfg] = await Promise.all([
      listPromptTemplates().catch(() => []),
      listCustomPromptsForAdmin().catch(() => []),
      getCustomPromptsConfig().catch(
        () => ({ placement: 'before_context' as CustomPromptPlacement, updatedAt: 0 })
      ),
    ]);
    setTemplates(tplList);
    if (!selected && tplList[0]) setSelected(tplList[0]);
    setCustomPrompts(cPrompts);
    setPlacement(cCfg.placement);
  };

  useEffect(() => {
    void load();
  }, []);

  const flashSaved = (msg: string) => {
    setSaved(msg);
    setTimeout(() => setSaved(null), 3000);
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !selected) return;
    await savePromptTemplate(selected, {
      uid: firebaseUser.uid,
      email: firebaseUser.email || '',
    });
    flashSaved(`Saved template version v${selected.currentVersion + 1}.`);
    await load();
  };

  const handleSaveCustomPrompt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !editingPrompt) return;
    await saveCustomPromptItem(editingPrompt, {
      uid: firebaseUser.uid,
      email: firebaseUser.email || '',
    });
    setEditingPrompt(null);
    flashSaved('Custom AI prompt saved.');
    await load();
  };

  const handleDuplicatePrompt = async (item: CustomPromptItem) => {
    if (!firebaseUser) return;
    await saveCustomPromptItem(
      {
        name: `${item.name} (Copy)`,
        description: item.description,
        content: item.content,
        enabled: false,
        order: customPrompts.length,
        accessType: item.accessType,
      },
      { uid: firebaseUser.uid, email: firebaseUser.email || '' },
      `Custom Prompt Duplicated: ${item.name}`
    );
    setOpenMenuId(null);
    flashSaved(`Duplicated "${item.name}".`);
    await load();
  };

  const handleToggleEnabled = async (item: CustomPromptItem) => {
    if (!firebaseUser) return;
    await saveCustomPromptItem(
      { ...item, enabled: !item.enabled },
      { uid: firebaseUser.uid, email: firebaseUser.email || '' },
      item.enabled
        ? `Custom Prompt Disabled: ${item.name}`
        : `Custom Prompt Enabled: ${item.name}`
    );
    setOpenMenuId(null);
    flashSaved(
      `"${item.name}" ${item.enabled ? 'disabled' : 'enabled'}.`
    );
    await load();
  };

  const handleMoveOrder = async (item: CustomPromptItem, dir: -1 | 1) => {
    if (!firebaseUser) return;
    const idx = customPrompts.findIndex((p) => p.id === item.id);
    const targetIdx = idx + dir;
    if (idx < 0 || targetIdx < 0 || targetIdx >= customPrompts.length) return;
    const nextOrder = [...customPrompts];
    const [moved] = nextOrder.splice(idx, 1);
    nextOrder.splice(targetIdx, 0, moved);
    await reorderCustomPrompts(nextOrder, {
      uid: firebaseUser.uid,
      email: firebaseUser.email || '',
    });
    setOpenMenuId(null);
    await load();
  };

  const handleChangePlacement = async (nextPlacement: CustomPromptPlacement) => {
    if (!firebaseUser) return;
    setPlacement(nextPlacement);
    await saveCustomPromptsConfig(
      { placement: nextPlacement, updatedAt: Date.now() },
      { uid: firebaseUser.uid, email: firebaseUser.email || '' }
    );
    flashSaved(`Prompt injection placement set to "${nextPlacement}".`);
  };

  const filteredPrompts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return customPrompts.filter((p) => {
      if (filterMode === 'enabled' && !p.enabled) return false;
      if (filterMode === 'disabled' && p.enabled) return false;
      if (filterMode === 'free_only' && p.accessType !== 'free_only') return false;
      if (filterMode === 'premium_only' && p.accessType !== 'premium_only')
        return false;
      if (filterMode === 'both' && p.accessType !== 'both') return false;
      if (
        q &&
        !p.name.toLowerCase().includes(q) &&
        !p.description.toLowerCase().includes(q) &&
        !p.content.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [customPrompts, searchQuery, filterMode]);

  const effectiveForPreview = useMemo(
    () => selectEffectiveCustomPrompts(customPrompts, previewTier === 'premium'),
    [customPrompts, previewTier]
  );

  const combinedPreviewText = effectiveForPreview
    .map((p, i) => `[Custom Rule ${i + 1}: ${p.name}]\n${p.content.trim()}`)
    .join('\n\n');

  const handleRunAdminTest = async () => {
    if (!testUserInput.trim()) return;
    setTestingPrompt(true);
    setTestOutput(null);
    setTestError(null);
    try {
      const models = await AI_PROVIDERS.gemini.listModels('');
      const modelId =
        models.find((m) => m.id === 'gemini-4-hydrogen')?.id ||
        models.find((m) => m.isCompatibleForCodeGen !== false)?.id ||
        models[0]?.id;
      if (!modelId) throw new Error('No server Gemini model available.');

      const sys = [
        selected?.systemInstructions || '',
        combinedPreviewText
          ? `PLATFORM CUSTOM GUIDELINES:\n${combinedPreviewText}`
          : '',
      ]
        .filter(Boolean)
        .join('\n\n');

      const res = await AI_PROVIDERS.gemini.generate({
        apiKey: '',
        model: modelId,
        systemInstruction: sys,
        messages: [
          {
            role: 'user',
            content: `Summarize in 4 bullet points how you will follow these instructions for: "${testUserInput.trim()}"`,
          },
        ],
        thinkingLevel: 'DEFAULT',
      });
      setTestOutput(res.text);
    } catch (err) {
      setTestError(AI_PROVIDERS.gemini.normalizeError(err));
    } finally {
      setTestingPrompt(false);
    }
  };

  const accessLabel = (access: PromptAccessType) =>
    access === 'premium_only'
      ? 'Premium Only'
      : access === 'free_only'
        ? 'Free Only'
        : 'Both (Free & Premium)';

  return (
    <AdminShell title="AI Prompt & Guideline Orchestration">
      <div className="mb-5 p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-xs text-zinc-600 dark:text-zinc-400">
        Custom AI prompts are hidden from end-user UI and injected seamlessly into all CraftSite AI providers. RTDB security rules block Free users from reading <code>premium_only</code> prompt nodes directly; note that user-supplied 3P BYOK providers (OpenAI, OpenRouter, Anthropic) still transmit assembled prompts from the user&apos;s browser. Never place secrets in prompt instructions.
      </div>

      {/* Sub-navigation Tabs */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 dark:border-zinc-800 pb-3">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setSectionTab('custom')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold ${
              sectionTab === 'custom'
                ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950'
                : 'border border-zinc-200 dark:border-zinc-800'
            }`}
          >
            Custom AI Prompts ({customPrompts.length})
          </button>
          <button
            type="button"
            onClick={() => setSectionTab('base')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold ${
              sectionTab === 'base'
                ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950'
                : 'border border-zinc-200 dark:border-zinc-800'
            }`}
          >
            Base System Prompt Template
          </button>
        </div>

        {sectionTab === 'custom' && (
          <button
            type="button"
            onClick={() =>
              setEditingPrompt({
                name: '',
                description: '',
                content: '',
                enabled: true,
                accessType: 'both',
                order: customPrompts.length,
              })
            }
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Custom Prompt</span>
          </button>
        )}
      </div>

      {saved && (
        <div className="mb-4 p-3 rounded-lg border border-emerald-300 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-800 dark:text-emerald-200">
          {saved}
        </div>
      )}

      {sectionTab === 'custom' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: Prompt Manager List */}
          <div className="lg:col-span-7 space-y-4">
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search custom prompts by name, description, or text…"
                className="flex-1 h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs"
              />
              <select
                aria-label="Injection placement"
                value={placement}
                onChange={(e) =>
                  handleChangePlacement(e.target.value as CustomPromptPlacement)
                }
                className="h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs"
              >
                <option value="before_context">Inject Before Project Files</option>
                <option value="after_context">Inject After Project Files</option>
              </select>
            </div>

            <div className="flex flex-wrap gap-1.5 text-[11px]">
              {(
                [
                  ['all', 'All'],
                  ['enabled', 'Enabled'],
                  ['disabled', 'Disabled'],
                  ['both', 'Both'],
                  ['free_only', 'Free Only'],
                  ['premium_only', 'Premium Only'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilterMode(key)}
                  className={`px-2.5 py-1 rounded-md border font-medium ${
                    filterMode === key
                      ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 border-zinc-950 dark:border-white'
                      : 'border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {filteredPrompts.length === 0 ? (
              <div className="p-8 rounded-xl border border-dashed border-zinc-300 dark:border-zinc-700 text-center text-xs text-zinc-500">
                No custom AI prompts match your filters. Click &ldquo;Add Custom Prompt&rdquo; to create platform-level instructions.
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredPrompts.map((item, idx) => (
                  <div
                    key={item.id}
                    className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 flex items-start justify-between gap-3 text-xs relative"
                  >
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[10px] text-zinc-500">
                          #{item.order + 1}
                        </span>
                        <h3 className="font-display text-sm font-bold truncate">
                          {item.name}
                        </h3>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-mono font-semibold ${
                            item.enabled
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                              : 'bg-zinc-100 text-zinc-500 dark:bg-zinc-900'
                          }`}
                        >
                          {item.enabled ? 'ENABLED' : 'DISABLED'}
                        </span>
                        <span className="px-2 py-0.5 rounded border border-zinc-200 dark:border-zinc-800 text-[10px] font-mono">
                          {accessLabel(item.accessType)}
                        </span>
                      </div>
                      {item.description && (
                        <p className="text-zinc-600 dark:text-zinc-400">
                          {item.description}
                        </p>
                      )}
                      <p className="font-mono text-[11px] text-zinc-500 line-clamp-2">
                        {item.content}
                      </p>
                      <p className="text-[10px] font-mono text-zinc-400 tabular-nums">
                        {item.content.length} chars · ~{Math.ceil(item.content.length / 4)} tokens · Updated{' '}
                        {new Date(item.updatedAt).toLocaleString()}
                      </p>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => handleMoveOrder(item, -1)}
                        aria-label={`Move ${item.name} up`}
                        className="p-1.5 rounded border border-zinc-200 dark:border-zinc-800 disabled:opacity-30 hover:bg-zinc-100 dark:hover:bg-zinc-900"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === filteredPrompts.length - 1}
                        onClick={() => handleMoveOrder(item, 1)}
                        aria-label={`Move ${item.name} down`}
                        className="p-1.5 rounded border border-zinc-200 dark:border-zinc-800 disabled:opacity-30 hover:bg-zinc-100 dark:hover:bg-zinc-900"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>

                      <div className="relative">
                        <button
                          type="button"
                          onClick={() =>
                            setOpenMenuId((cur) => (cur === item.id ? null : item.id))
                          }
                          aria-label={`Actions for ${item.name}`}
                          className="p-1.5 rounded border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-900"
                        >
                          <MoreVertical className="w-3.5 h-3.5" />
                        </button>

                        {openMenuId === item.id && (
                          <div className="absolute right-0 mt-1 w-48 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 shadow-xl z-30 py-1 text-xs">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingPrompt({ ...item });
                                setOpenMenuId(null);
                              }}
                              className="w-full px-3 py-2 text-left hover:bg-zinc-100 dark:hover:bg-zinc-900 flex items-center gap-2"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>Edit Prompt</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDuplicatePrompt(item)}
                              className="w-full px-3 py-2 text-left hover:bg-zinc-100 dark:hover:bg-zinc-900 flex items-center gap-2"
                            >
                              <Copy className="w-3.5 h-3.5" />
                              <span>Duplicate Prompt</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setAccessPrompt(item);
                                setOpenMenuId(null);
                              }}
                              className="w-full px-3 py-2 text-left hover:bg-zinc-100 dark:hover:bg-zinc-900 flex items-center gap-2"
                            >
                              <Shield className="w-3.5 h-3.5" />
                              <span>Change Access</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleEnabled(item)}
                              className="w-full px-3 py-2 text-left hover:bg-zinc-100 dark:hover:bg-zinc-900 flex items-center gap-2"
                            >
                              <Power className="w-3.5 h-3.5" />
                              <span>{item.enabled ? 'Disable Prompt' : 'Enable Prompt'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setDetailsPrompt(item);
                                setOpenMenuId(null);
                              }}
                              className="w-full px-3 py-2 text-left hover:bg-zinc-100 dark:hover:bg-zinc-900 flex items-center gap-2"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>View Details</span>
                            </button>
                            <div className="my-1 border-t border-zinc-200 dark:border-zinc-800" />
                            <button
                              type="button"
                              onClick={() => {
                                setDeleteTarget(item);
                                setOpenMenuId(null);
                              }}
                              className="w-full px-3 py-2 text-left text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 flex items-center gap-2"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Delete Prompt</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Right: Live Admin Preview & Explicit Test Runner */}
          <div className="lg:col-span-5 space-y-4">
            <div className="p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-bold">
                  Combined Tier Injection Preview
                </h2>
                <div className="inline-flex p-0.5 rounded-md border border-zinc-200 dark:border-zinc-800">
                  <button
                    type="button"
                    onClick={() => setPreviewTier('free')}
                    className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                      previewTier === 'free'
                        ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950'
                        : 'text-zinc-500'
                    }`}
                  >
                    Free Tier
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewTier('premium')}
                    className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                      previewTier === 'premium'
                        ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950'
                        : 'text-zinc-500'
                    }`}
                  >
                    Premium Tier
                  </button>
                </div>
              </div>

              <p className="text-[11px] text-zinc-500">
                Active rules injected for <strong>{previewTier.toUpperCase()}</strong> users (placement: <code>{placement}</code>) · {effectiveForPreview.length} prompts · ~{Math.ceil(combinedPreviewText.length / 4)} tokens
              </p>

              <pre className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 font-mono text-[11px] whitespace-pre-wrap max-h-60 overflow-y-auto">
                {combinedPreviewText || '(No active custom prompts apply to this tier.)'}
              </pre>

              <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800 space-y-2">
                <label className="block font-semibold">
                  Explicit Prompt Test (Server Gemini)
                </label>
                <textarea
                  rows={2}
                  value={testUserInput}
                  onChange={(e) => setTestUserInput(e.target.value)}
                  className="w-full p-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs"
                />
                <button
                  type="button"
                  disabled={testingPrompt}
                  onClick={handleRunAdminTest}
                  className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold disabled:opacity-50"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{testingPrompt ? 'Testing via Gemini…' : 'Test Prompt'}</span>
                </button>

                {testError && (
                  <p className="p-2.5 rounded border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300 text-[11px]">
                    {testError}
                  </p>
                )}
                {testOutput && (
                  <pre className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 whitespace-pre-wrap text-[11px] max-h-52 overflow-y-auto">
                    {testOutput}
                  </pre>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : (
        selected && (
          <form onSubmit={handleSaveTemplate} className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <select
                aria-label="Select prompt template"
                value={selected.id}
                onChange={(e) => {
                  const found = templates.find((t) => t.id === e.target.value);
                  if (found) setSelected(found);
                }}
                className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-semibold"
              >
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} (v{t.currentVersion})
                  </option>
                ))}
              </select>
              <label className="flex items-center gap-2 font-semibold">
                <input
                  type="checkbox"
                  checked={selected.active}
                  onChange={(e) =>
                    setSelected({ ...selected, active: e.target.checked })
                  }
                />
                <span>Active Template</span>
              </label>
            </div>

            {(
              [
                ['systemInstructions', 'System Instructions'],
                ['websiteGuidelines', 'Website-Building Guidelines'],
                ['codingStandards', 'Coding Standards'],
                ['responsiveRules', 'Responsive Requirements'],
                ['accessibilityRules', 'Accessibility Requirements'],
                ['securityRules', 'Security Requirements'],
              ] as const
            ).map(([field, label]) => (
              <div key={field}>
                <label className="block font-semibold mb-1">{label}</label>
                <textarea
                  rows={3}
                  value={selected[field]}
                  onChange={(e) =>
                    setSelected({ ...selected, [field]: e.target.value })
                  }
                  className="w-full p-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono"
                />
              </div>
            ))}

            <button
              type="submit"
              className="px-5 py-2.5 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold"
            >
              Save New Template Version
            </button>
          </form>
        )
      )}

      {/* Create / Edit Custom Prompt Modal */}
      {editingPrompt && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60"
        >
          <form
            onSubmit={handleSaveCustomPrompt}
            className="max-w-xl w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 space-y-4 text-xs shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold">
                {editingPrompt.id ? 'Edit Custom Prompt' : 'New Custom Prompt'}
              </h2>
              <button
                type="button"
                onClick={() => setEditingPrompt(null)}
                aria-label="Close prompt editor"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block font-semibold mb-1">Prompt Name</label>
              <input
                type="text"
                required
                value={editingPrompt.name}
                onChange={(e) =>
                  setEditingPrompt({ ...editingPrompt, name: e.target.value })
                }
                placeholder="e.g. Strict Mobile-First Accessibility"
                className="w-full h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Description</label>
              <input
                type="text"
                value={editingPrompt.description}
                onChange={(e) =>
                  setEditingPrompt({
                    ...editingPrompt,
                    description: e.target.value,
                  })
                }
                placeholder="Short summary for admins"
                className="w-full h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">Tier Access</label>
                <select
                  value={editingPrompt.accessType}
                  onChange={(e) =>
                    setEditingPrompt({
                      ...editingPrompt,
                      accessType: e.target.value as PromptAccessType,
                    })
                  }
                  className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                >
                  <option value="both">Both (Free &amp; Premium)</option>
                  <option value="free_only">Free Only</option>
                  <option value="premium_only">Premium Only</option>
                </select>
              </div>
              <label className="flex items-center gap-2 pt-5 font-semibold">
                <input
                  type="checkbox"
                  checked={editingPrompt.enabled}
                  onChange={(e) =>
                    setEditingPrompt({
                      ...editingPrompt,
                      enabled: e.target.checked,
                    })
                  }
                />
                <span>Enabled</span>
              </label>
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="font-semibold">Prompt Instructions</label>
                <span className="font-mono text-[10px] text-zinc-500">
                  {editingPrompt.content.length} chars · ~
                  {Math.ceil(editingPrompt.content.length / 4)} tokens
                </span>
              </div>
              <textarea
                rows={6}
                required
                value={editingPrompt.content}
                onChange={(e) =>
                  setEditingPrompt({ ...editingPrompt, content: e.target.value })
                }
                className="w-full p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingPrompt(null)}
                className="h-9 px-4 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-9 px-4 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold"
              >
                Save Prompt
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Change Access Modal */}
      {accessPrompt && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60"
        >
          <div className="max-w-sm w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-5 space-y-4 text-xs">
            <h3 className="font-display text-base font-bold">
              Change Access for &ldquo;{accessPrompt.name}&rdquo;
            </h3>
            <div className="space-y-2">
              {(
                [
                  ['both', 'Both (Free & Premium)'],
                  ['free_only', 'Free Users Only'],
                  ['premium_only', 'Premium Users Only'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={async () => {
                    if (!firebaseUser) return;
                    await saveCustomPromptItem(
                      { ...accessPrompt, accessType: val },
                      {
                        uid: firebaseUser.uid,
                        email: firebaseUser.email || '',
                      },
                      `Custom Prompt Access Changed: ${accessPrompt.name} -> ${val}`
                    );
                    setAccessPrompt(null);
                    flashSaved(`Access updated to ${label}.`);
                    await load();
                  }}
                  className={`w-full p-2.5 rounded-lg border text-left font-semibold ${
                    accessPrompt.accessType === val
                      ? 'border-zinc-950 dark:border-white bg-zinc-100 dark:bg-zinc-900'
                      : 'border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setAccessPrompt(null)}
              className="w-full h-9 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* View Details Modal */}
      {detailsPrompt && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60"
        >
          <div className="max-w-lg w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold">{detailsPrompt.name}</h3>
              <button type="button" onClick={() => setDetailsPrompt(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-zinc-500">{detailsPrompt.description || 'No description.'}</p>
            <p className="font-mono text-[11px]">
              ID: {detailsPrompt.id} · Order #{detailsPrompt.order + 1} ·{' '}
              {accessLabel(detailsPrompt.accessType)} ·{' '}
              {detailsPrompt.enabled ? 'Enabled' : 'Disabled'}
            </p>
            <pre className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 font-mono text-[11px] whitespace-pre-wrap max-h-64 overflow-y-auto">
              {detailsPrompt.content}
            </pre>
            <button
              type="button"
              onClick={() => setDetailsPrompt(null)}
              className="w-full h-9 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60"
        >
          <div className="max-w-sm w-full rounded-xl border border-red-300 dark:border-red-900 bg-white dark:bg-zinc-950 p-5 space-y-4 text-xs">
            <h3 className="font-display text-base font-bold text-red-600 dark:text-red-400">
              Delete Custom Prompt
            </h3>
            <p>
              Permanently delete <strong>{deleteTarget.name}</strong>? This immediately stops injecting these instructions into new generations.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="h-9 px-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (!firebaseUser) return;
                  await deleteCustomPromptItem(
                    deleteTarget.id,
                    deleteTarget.name,
                    { uid: firebaseUser.uid, email: firebaseUser.email || '' }
                  );
                  setDeleteTarget(null);
                  flashSaved('Custom prompt deleted.');
                  await load();
                }}
                className="h-9 px-4 rounded-lg bg-red-600 text-white font-semibold"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </AdminShell>
  );
}

export function AdminAnnouncementsPage() {
  const { firebaseUser } = useAuth();
  const [items, setItems] = useState<Announcement[]>([]);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [published, setPublished] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = () =>
    listAnnouncements()
      .then(setItems)
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load announcements.'));
  useEffect(() => {
    load();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !title.trim() || !message.trim()) return;
    setError(null);
    try {
      await saveAnnouncement(
        {
          title: title.trim(),
          message: message.trim(),
          severity: 'info',
          published,
          createdByUid: firebaseUser.uid,
        },
        { uid: firebaseUser.uid, email: firebaseUser.email || '' }
      );
      setTitle('');
      setMessage('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to publish announcement.');
    }
  };

  return (
    <AdminShell title="Platform Announcements">
      {error && (
        <div className="mb-4 p-3 rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      <form
        onSubmit={handleCreate}
        className="mb-8 p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-3 text-xs"
      >
        <h2 className="font-display text-sm font-bold">Publish Announcement</h2>
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Announcement title"
          required
          className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
        />
        <textarea
          rows={3}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Announcement message shown on user dashboards…"
          required
          className="w-full p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
        />
        <div className="flex items-center justify-between">
          <label className="flex items-center gap-2 font-medium">
            <input
              type="checkbox"
              checked={published}
              onChange={(e) => setPublished(e.target.checked)}
            />
            <span>Publish immediately</span>
          </label>
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold"
          >
            Create Announcement
          </button>
        </div>
      </form>

      <div className="border border-zinc-200 dark:border-zinc-800 rounded-xl divide-y divide-zinc-200 dark:divide-zinc-800">
        {items.map((a) => (
          <div key={a.id} className="p-4 flex items-start justify-between gap-4 text-xs">
            <div>
              <p className="font-semibold">
                {a.title} · {a.published ? 'Published' : 'Draft'}
              </p>
              <p className="text-zinc-600 dark:text-zinc-400 mt-1">{a.message}</p>
            </div>
            <button
              type="button"
              onClick={async () => {
                if (!firebaseUser) return;
                setError(null);
                try {
                  await deleteAnnouncement(a.id, {
                    uid: firebaseUser.uid,
                    email: firebaseUser.email || '',
                  });
                  await load();
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Unable to remove announcement.');
                }
              }}
              className="px-3 py-1 rounded border border-red-300 dark:border-red-900 text-red-600 font-semibold"
            >
              Remove
            </button>
          </div>
        ))}
      </div>
    </AdminShell>
  );
}

export function AdminPlatformSettingsPage() {
  const { firebaseUser } = useAuth();
  const [telegram, setTelegram] = useState<TelegramSettings>(DEFAULT_TELEGRAM_SETTINGS);
  const [maint, setMaint] = useState<MaintenanceSettings>({
    enabled: false,
    message: '',
    updatedAt: 0,
  });
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getTelegramSettings().then(setTelegram).catch(() => {});
    getMaintenanceSettings().then(setMaint).catch(() => {});
  }, []);

  return (
    <AdminShell title="Platform & Telegram Settings">
      {error && (
        <div className="mb-4 p-3 rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {saved && (
        <div className="mb-4 p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs">
          {saved}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!firebaseUser) return;
            setError(null);
            try {
              await saveTelegramSettings(telegram, {
                uid: firebaseUser.uid,
                email: firebaseUser.email || '',
              });
              setSaved('Telegram settings saved.');
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Unable to save Telegram settings.');
            }
          }}
          className="p-6 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-4"
        >
          <h2 className="font-display text-base font-bold">
            Manual Telegram Subscription Settings
          </h2>
          <div>
            <label className="block font-medium mb-1">Super Admin Telegram DM URL</label>
            <input
              type="url"
              value={telegram.telegramUrl}
              onChange={(e) =>
                setTelegram({ ...telegram, telegramUrl: e.target.value })
              }
              required
              className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">
              Subscription / Payment Instruction Message
            </label>
            <textarea
              rows={4}
              value={telegram.paymentMessage}
              onChange={(e) =>
                setTelegram({ ...telegram, paymentMessage: e.target.value })
              }
              required
              className="w-full p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold"
          >
            Save Telegram Settings
          </button>
        </form>

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!firebaseUser) return;
            setError(null);
            try {
              await saveMaintenanceSettings(maint, {
                uid: firebaseUser.uid,
                email: firebaseUser.email || '',
              });
              setSaved('Maintenance settings updated.');
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Unable to save maintenance settings.');
            }
          }}
          className="p-6 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-4"
        >
          <h2 className="font-display text-base font-bold">Maintenance Mode</h2>
          <label className="flex items-center gap-2 font-semibold">
            <input
              type="checkbox"
              checked={maint.enabled}
              onChange={(e) => setMaint({ ...maint, enabled: e.target.checked })}
            />
            <span>Enable Platform Maintenance Mode (Admins still retain access)</span>
          </label>
          <div>
            <label className="block font-medium mb-1">Maintenance Notice</label>
            <textarea
              rows={4}
              value={maint.message}
              onChange={(e) => setMaint({ ...maint, message: e.target.value })}
              className="w-full p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold"
          >
            Update Maintenance Mode
          </button>
        </form>
      </div>
    </AdminShell>
  );
}

export function AdminAuditLogsPage() {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);

  useEffect(() => {
    listAuditLogs(150).then(setLogs).catch(() => {});
  }, []);

  return (
    <AdminShell title="Immutable Audit Logs">
      <div className="border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900">
              <th className="py-3 px-4 font-semibold">Timestamp</th>
              <th className="py-3 px-4 font-semibold">Action</th>
              <th className="py-3 px-4 font-semibold">Actor</th>
              <th className="py-3 px-4 font-semibold">Details</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {logs.map((l) => (
              <tr key={l.id}>
                <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap">
                  {new Date(l.createdAt).toLocaleString()}
                </td>
                <td className="py-3 px-4 font-semibold">{l.action}</td>
                <td className="py-3 px-4 font-mono text-zinc-500">{l.actorEmail}</td>
                <td className="py-3 px-4 text-zinc-600 dark:text-zinc-400">{l.details}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </AdminShell>
  );
}
