import { DEFAULT_FREE_PLAN, DEFAULT_PREMIUM_PLAN } from '../constants/plans';
import type {
  PlanFeatures,
  PlanLimits,
  SubscriptionPlan,
} from '../types/craftsite';

export const SUPPORTED_CURRENCIES: Array<{
  code: string;
  symbol: string;
  label: string;
}> = [
  { code: 'USD', symbol: '$', label: 'USD ($)' },
  { code: 'EUR', symbol: '€', label: 'EUR (€)' },
  { code: 'GBP', symbol: '£', label: 'GBP (£)' },
  { code: 'INR', symbol: '₹', label: 'INR (₹)' },
  { code: 'AED', symbol: 'AED ', label: 'AED' },
  { code: 'CAD', symbol: 'CA$', label: 'CAD (CA$)' },
  { code: 'AUD', symbol: 'A$', label: 'AUD (A$)' },
  { code: 'JPY', symbol: '¥', label: 'JPY (¥)' },
];

export function getCurrencySymbol(currency?: string): string {
  const code = String(currency || 'USD').trim().toUpperCase();
  const match = SUPPORTED_CURRENCIES.find((c) => c.code === code);
  return match ? match.symbol : `${code} `;
}

export function formatPlanPrice(
  amount: number | null | undefined,
  currency?: string
): string {
  const safe = typeof amount === 'number' && Number.isFinite(amount) ? Math.max(0, amount) : 0;
  const symbol = getCurrencySymbol(currency);
  const formatted = Number.isInteger(safe) ? String(safe) : safe.toFixed(2);
  return `${symbol}${formatted}`;
}

export function getEffectivePlanPrice(
  plan: SubscriptionPlan,
  cycle: 'monthly' | 'yearly'
): {
  regularPrice: number;
  activePrice: number;
  hasPromo: boolean;
} {
  const regularPrice =
    cycle === 'yearly'
      ? Math.max(0, Number(plan.yearlyPrice) || 0)
      : Math.max(0, Number(plan.monthlyPrice) || 0);
  const promoRaw =
    cycle === 'yearly' ? plan.promoYearlyPrice : plan.promoMonthlyPrice;
  const hasPromo =
    typeof promoRaw === 'number' &&
    Number.isFinite(promoRaw) &&
    promoRaw >= 0 &&
    promoRaw < regularPrice;
  return {
    regularPrice,
    activePrice: hasPromo ? (promoRaw as number) : regularPrice,
    hasPromo,
  };
}

export function normalizeSubscriptionPlan(
  raw: Partial<SubscriptionPlan> | null | undefined,
  id: 'free' | 'premium' | string
): SubscriptionPlan {
  const fallback = id === 'premium' ? DEFAULT_PREMIUM_PLAN : DEFAULT_FREE_PLAN;
  const input = raw && typeof raw === 'object' ? raw : {};

  const limits: PlanLimits = {
    ...fallback.limits,
    ...(input.limits && typeof input.limits === 'object' ? input.limits : {}),
  };

  const features: PlanFeatures = {
    ...fallback.features,
    ...(input.features && typeof input.features === 'object' ? input.features : {}),
  };

  // Team collaboration and all sharing capabilities remain strictly Premium-only
  if (id === 'free') {
    features.teamCollaboration = false;
    features.projectSharing = false;
    features.fileSharing = false;
  }

  // Backfill manualVersionSave & projectRestore gracefully if an older RTDB record only stored versionHistory
  if (
    input.features &&
    typeof input.features.versionHistory === 'boolean'
  ) {
    if (typeof input.features.manualVersionSave !== 'boolean') {
      features.manualVersionSave = input.features.versionHistory;
    }
    if (typeof input.features.projectRestore !== 'boolean') {
      features.projectRestore = input.features.versionHistory;
    }
  }

  return {
    id,
    name: typeof input.name === 'string' && input.name.trim() ? input.name.trim() : fallback.name,
    tagline: typeof input.tagline === 'string' ? input.tagline : fallback.tagline,
    description:
      typeof input.description === 'string'
        ? input.description
        : fallback.description || '',
    monthlyPrice:
      typeof input.monthlyPrice === 'number' && Number.isFinite(input.monthlyPrice)
        ? Math.max(0, input.monthlyPrice)
        : fallback.monthlyPrice,
    yearlyPrice:
      typeof input.yearlyPrice === 'number' && Number.isFinite(input.yearlyPrice)
        ? Math.max(0, input.yearlyPrice)
        : fallback.yearlyPrice,
    promoMonthlyPrice:
      typeof input.promoMonthlyPrice === 'number' &&
      Number.isFinite(input.promoMonthlyPrice) &&
      input.promoMonthlyPrice >= 0
        ? input.promoMonthlyPrice
        : null,
    promoYearlyPrice:
      typeof input.promoYearlyPrice === 'number' &&
      Number.isFinite(input.promoYearlyPrice) &&
      input.promoYearlyPrice >= 0
        ? input.promoYearlyPrice
        : null,
    currency:
      typeof input.currency === 'string' && input.currency.trim()
        ? input.currency.trim().toUpperCase()
        : fallback.currency,
    billingPeriodLabel:
      typeof input.billingPeriodLabel === 'string' && input.billingPeriodLabel.trim()
        ? input.billingPeriodLabel.trim()
        : fallback.billingPeriodLabel || 'per month',
    enabled: typeof input.enabled === 'boolean' ? input.enabled : fallback.enabled,
    publiclyDisplayed:
      typeof input.publiclyDisplayed === 'boolean'
        ? input.publiclyDisplayed
        : fallback.publiclyDisplayed,
    configVersion:
      typeof input.configVersion === 'number' && Number.isFinite(input.configVersion) && input.configVersion >= 1
        ? Math.floor(input.configVersion)
        : fallback.configVersion,
    limits: {
      maxActiveProjects: Math.max(0, Number(limits.maxActiveProjects) || 0),
      maxFileSizeBytes: Math.max(1024, Number(limits.maxFileSizeBytes) || fallback.limits.maxFileSizeBytes),
      maxZipUploadBytes: Math.max(1024, Number(limits.maxZipUploadBytes) || fallback.limits.maxZipUploadBytes),
      maxZipExtractedBytes: Math.max(
        1024,
        Number(limits.maxZipExtractedBytes) || fallback.limits.maxZipExtractedBytes
      ),
      maxProjectStorageBytes: Math.max(
        1024,
        Number(limits.maxProjectStorageBytes) || fallback.limits.maxProjectStorageBytes
      ),
      maxFilesPerProject: Math.max(1, Number(limits.maxFilesPerProject) || 1),
      maxFoldersPerProject: Math.max(0, Number(limits.maxFoldersPerProject) || 0),
      maxNestingDepth: Math.max(1, Number(limits.maxNestingDepth) || 1),
      warningThresholdPct: Math.min(
        99,
        Math.max(10, Number(limits.warningThresholdPct ?? fallback.limits.warningThresholdPct ?? 80))
      ),
      maxTeamMembersPerProject:
        id === 'free'
          ? 0
          : Math.max(0, Math.min(200, Number(limits.maxTeamMembersPerProject ?? fallback.limits.maxTeamMembersPerProject ?? 15))),
      maxPendingInvitationsPerProject:
        id === 'free'
          ? 0
          : Math.max(
              0,
              Math.min(
                500,
                Number(limits.maxPendingInvitationsPerProject ?? fallback.limits.maxPendingInvitationsPerProject ?? 25)
              )
            ),
    },
    features,
    updatedAt: typeof input.updatedAt === 'number' ? input.updatedAt : fallback.updatedAt,
    updatedByUid: typeof input.updatedByUid === 'string' ? input.updatedByUid : undefined,
  };
}

export function normalizePlansMap(
  rawMap: Record<string, Partial<SubscriptionPlan>> | null | undefined
): Record<string, SubscriptionPlan> {
  const input = rawMap && typeof rawMap === 'object' ? rawMap : {};
  const result: Record<string, SubscriptionPlan> = {
    free: normalizeSubscriptionPlan(input.free, 'free'),
    premium: normalizeSubscriptionPlan(input.premium, 'premium'),
  };
  for (const [key, value] of Object.entries(input)) {
    if (key !== 'free' && key !== 'premium' && value && typeof value === 'object') {
      result[key] = normalizeSubscriptionPlan(value, key);
    }
  }
  return result;
}

export function validateSubscriptionPlan(plan: SubscriptionPlan): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];

  if (!plan.name.trim()) {
    errors.push('Plan name is required.');
  }
  if (!plan.currency.trim() || plan.currency.trim().length > 6) {
    errors.push('Currency code must be between 1 and 6 characters (e.g. USD, EUR, INR).');
  }
  if (!Number.isFinite(plan.monthlyPrice) || plan.monthlyPrice < 0) {
    errors.push('Monthly price must be 0 or greater.');
  }
  if (!Number.isFinite(plan.yearlyPrice) || plan.yearlyPrice < 0) {
    errors.push('Yearly price must be 0 or greater.');
  }
  if (
    plan.promoMonthlyPrice !== null &&
    plan.promoMonthlyPrice !== undefined &&
    (!Number.isFinite(plan.promoMonthlyPrice) || plan.promoMonthlyPrice < 0)
  ) {
    errors.push('Promotional monthly price must be 0 or greater.');
  }
  if (
    plan.promoYearlyPrice !== null &&
    plan.promoYearlyPrice !== undefined &&
    (!Number.isFinite(plan.promoYearlyPrice) || plan.promoYearlyPrice < 0)
  ) {
    errors.push('Promotional yearly price must be 0 or greater.');
  }

  const l = plan.limits;
  if (!Number.isFinite(l.maxActiveProjects) || l.maxActiveProjects < 0) {
    errors.push('Max active projects must be 0 or greater.');
  }
  if (!Number.isFinite(l.maxFileSizeBytes) || l.maxFileSizeBytes < 1024) {
    errors.push('Max single file size must be at least 1 KB.');
  }
  if (!Number.isFinite(l.maxZipUploadBytes) || l.maxZipUploadBytes < 1024) {
    errors.push('Max ZIP archive upload must be at least 1 KB.');
  }
  if (!Number.isFinite(l.maxZipExtractedBytes) || l.maxZipExtractedBytes < l.maxZipUploadBytes) {
    errors.push('Max extracted ZIP size must be greater than or equal to max ZIP upload size.');
  }
  if (!Number.isFinite(l.maxProjectStorageBytes) || l.maxProjectStorageBytes < l.maxFileSizeBytes) {
    errors.push('Max project storage must be greater than or equal to max single file size.');
  }
  if (!Number.isFinite(l.maxFilesPerProject) || l.maxFilesPerProject < 1) {
    errors.push('Max files per project must be at least 1.');
  }
  if (!Number.isFinite(l.maxFoldersPerProject) || l.maxFoldersPerProject < 0) {
    errors.push('Max folders per project must be 0 or greater.');
  }
  if (!Number.isFinite(l.maxNestingDepth) || l.maxNestingDepth < 1 || l.maxNestingDepth > 32) {
    errors.push('Max folder nesting depth must be between 1 and 32.');
  }
  const warn = l.warningThresholdPct ?? 80;
  if (!Number.isFinite(warn) || warn < 10 || warn > 99) {
    errors.push('Storage warning threshold percentage must be between 10% and 99%.');
  }
  const maxMembers = l.maxTeamMembersPerProject ?? 0;
  if (!Number.isFinite(maxMembers) || maxMembers < 0 || maxMembers > 200) {
    errors.push('Max team members per project must be between 0 and 200.');
  }
  const maxPending = l.maxPendingInvitationsPerProject ?? 0;
  if (!Number.isFinite(maxPending) || maxPending < 0 || maxPending > 500) {
    errors.push('Max pending invitations per project must be between 0 and 500.');
  }
  if (
    plan.id === 'free' &&
    (plan.features.teamCollaboration || plan.features.projectSharing || plan.features.fileSharing)
  ) {
    errors.push('Team collaboration and sharing features must remain strictly Premium-only.');
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

export function diffSubscriptionPlans(
  prev: SubscriptionPlan | null | undefined,
  next: SubscriptionPlan
): string {
  if (!prev) {
    return `Initialized ${next.name} (v${next.configVersion})`;
  }
  const changes: string[] = [];

  if (prev.name !== next.name) changes.push(`name: "${prev.name}" -> "${next.name}"`);
  if (prev.tagline !== next.tagline) changes.push('tagline updated');
  if ((prev.description || '') !== (next.description || '')) changes.push('description updated');
  if (prev.currency !== next.currency) changes.push(`currency: ${prev.currency} -> ${next.currency}`);
  if (prev.monthlyPrice !== next.monthlyPrice) {
    changes.push(`monthlyPrice: ${prev.monthlyPrice} -> ${next.monthlyPrice}`);
  }
  if (prev.yearlyPrice !== next.yearlyPrice) {
    changes.push(`yearlyPrice: ${prev.yearlyPrice} -> ${next.yearlyPrice}`);
  }
  if ((prev.promoMonthlyPrice ?? null) !== (next.promoMonthlyPrice ?? null)) {
    changes.push(`promoMonthlyPrice: ${prev.promoMonthlyPrice ?? 'none'} -> ${next.promoMonthlyPrice ?? 'none'}`);
  }
  if ((prev.promoYearlyPrice ?? null) !== (next.promoYearlyPrice ?? null)) {
    changes.push(`promoYearlyPrice: ${prev.promoYearlyPrice ?? 'none'} -> ${next.promoYearlyPrice ?? 'none'}`);
  }
  if (prev.enabled !== next.enabled) changes.push(`enabled: ${prev.enabled} -> ${next.enabled}`);
  if (prev.publiclyDisplayed !== next.publiclyDisplayed) {
    changes.push(`publiclyDisplayed: ${prev.publiclyDisplayed} -> ${next.publiclyDisplayed}`);
  }

  for (const key of Object.keys(next.limits) as Array<keyof PlanLimits>) {
    if (prev.limits?.[key] !== next.limits[key]) {
      changes.push(`limits.${key}: ${prev.limits?.[key]} -> ${next.limits[key]}`);
    }
  }
  for (const key of Object.keys(next.features) as Array<keyof PlanFeatures>) {
    if (prev.features?.[key] !== next.features[key]) {
      changes.push(`features.${key}: ${Boolean(prev.features?.[key])} -> ${next.features[key]}`);
    }
  }

  return changes.length > 0 ? changes.join('; ') : `Saved ${next.name} without field diff`;
}
