import type {
  AIConnectionProfile,
  AIErrorCategory,
  ProviderAccessLevel,
  ProviderConnectionStatus,
  ProviderTemplateRecord,
} from '../types/craftsite';

export interface BaseUrlValidationResult {
  valid: boolean;
  normalizedUrl: string;
  isLocalHttp: boolean;
  warning?: string;
  error?: string;
}

const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

function isPrivateOrMetadataIp(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (LOCAL_HOSTNAMES.has(h)) return false;
  if (/^169\.254\./.test(h)) return true; // Cloud metadata link-local
  if (/^10\./.test(h)) return true;
  if (/^192\.168\./.test(h)) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(h)) return true;
  if (/^0\.0\.0\.0$/.test(h)) return true;
  return false;
}

/**
 * Validates provider Base API URLs cleanly:
 * - Rejects javascript:, file:, data:, ftp:, embedded credentials
 * - Requires HTTPS for remote hosts
 * - Allows HTTP strictly for localhost / 127.0.0.1 with an explicit security warning
 */
export function validateProviderBaseUrl(
  rawUrl: string,
  options?: { allowEmpty?: boolean; blockPrivateNetwork?: boolean }
): BaseUrlValidationResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    if (options?.allowEmpty) {
      return { valid: true, normalizedUrl: '', isLocalHttp: false };
    }
    return {
      valid: false,
      normalizedUrl: '',
      isLocalHttp: false,
      error: 'Base API URL is required.',
    };
  }

  if (/^(javascript|file|data|vbscript|about):/i.test(trimmed)) {
    return {
      valid: false,
      normalizedUrl: '',
      isLocalHttp: false,
      error: 'Unsafe URL protocol rejected. Only HTTPS (or local dev HTTP) is supported.',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      normalizedUrl: '',
      isLocalHttp: false,
      error: 'Invalid Base API URL format. Include https:// (for example https://radoxai.com/v1).',
    };
  }

  if (parsed.username || parsed.password) {
    return {
      valid: false,
      normalizedUrl: '',
      isLocalHttp: false,
      error: 'URL must not contain embedded username or password credentials.',
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      valid: false,
      normalizedUrl: '',
      isLocalHttp: false,
      error: `Unsupported URL scheme "${parsed.protocol}". Use https://.`,
    };
  }

  const isLocal = LOCAL_HOSTNAMES.has(parsed.hostname.toLowerCase());

  if (parsed.protocol === 'http:' && !isLocal) {
    return {
      valid: false,
      normalizedUrl: '',
      isLocalHttp: false,
      error: 'Insecure http:// is only allowed for local development endpoints (localhost / 127.0.0.1). Use https://.',
    };
  }

  if (options?.blockPrivateNetwork && isPrivateOrMetadataIp(parsed.hostname)) {
    return {
      valid: false,
      normalizedUrl: '',
      isLocalHttp: false,
      error: 'Private LAN and cloud metadata IP addresses are blocked for security.',
    };
  }

  const normalizedUrl = parsed.toString().replace(/\/+$/, '');
  return {
    valid: true,
    normalizedUrl,
    isLocalHttp: parsed.protocol === 'http:' && isLocal,
    ...(parsed.protocol === 'http:' && isLocal
      ? {
          warning:
            'Security warning: Local http:// endpoints send API keys without TLS encryption and only work when reachable from the CraftSite host.',
        }
      : {}),
  };
}

export function normalizeEndpointPath(rawPath: string | undefined, fallback: string): string {
  const value = (rawPath || fallback).trim();
  if (!value) return fallback;
  if (/^https?:\/\//i.test(value)) {
    return fallback;
  }
  return value.startsWith('/') ? value : `/${value}`;
}

const SECRET_HEADER_NAMES = new Set([
  'authorization',
  'x-api-key',
  'x-goog-api-key',
  'api-key',
  'x-auth-token',
]);

/**
 * Strips any accidental secret-bearing HTTP headers before saving non-secret metadata to RTDB.
 */
export function sanitizeCustomHeaders(
  headers?: Record<string, string>
): Record<string, string> | undefined {
  if (!headers || typeof headers !== 'object') return undefined;
  const clean: Record<string, string> = {};
  for (const [key, val] of Object.entries(headers)) {
    const k = key.trim();
    const v = String(val ?? '').trim();
    if (!k || !v) continue;
    if (SECRET_HEADER_NAMES.has(k.toLowerCase())) continue;
    clean[k] = v;
  }
  return Object.keys(clean).length > 0 ? clean : undefined;
}

export function maskApiKey(apiKey: string): string {
  const clean = apiKey.trim();
  if (!clean) return 'Not set';
  if (clean.length <= 8) return '••••••••';
  return `${clean.slice(0, 4)}••••${clean.slice(-4)}`;
}

export function formatAccessLevelLabel(access: ProviderAccessLevel | undefined): string {
  if (access === 'free_only') return 'Free Users Only';
  if (access === 'premium_only') return 'Premium Users Only';
  return 'Both Free & Premium';
}

export function canUserAccessProviderTemplate(
  template: Pick<ProviderTemplateRecord, 'enabled' | 'accessLevel'> | undefined | null,
  isPremiumActive: boolean
): boolean {
  if (!template || !template.enabled) return false;
  const level = template.accessLevel || 'both';
  if (level === 'premium_only') return isPremiumActive;
  if (level === 'free_only') return !isPremiumActive;
  return true;
}

export function canUserCreateCustomProvider(
  isPremiumActive: boolean,
  customProvidersAllowed?: boolean
): boolean {
  if (typeof customProvidersAllowed === 'boolean') {
    return customProvidersAllowed;
  }
  return Boolean(isPremiumActive);
}

/**
 * Only User-Added Custom AI Providers (`category === 'custom'`) allow editing
 * endpoints, URLs, compatibility, headers, duplication, or management.
 * All preconfigured and Admin-added providers are locked BYOK integrations.
 */
export function isEditableConnectionProfile(
  connection: Pick<AIConnectionProfile, 'category'> | null | undefined
): boolean {
  return connection?.category === 'custom';
}

/**
 * Built-in preconfigured platform providers (`readOnly: true` or `builtIn: true`)
 * are immutable in Admin configuration (cannot have endpoints edited or be deleted).
 * Admin-added providers (`!builtIn && !readOnly`) and User Custom providers are editable.
 */
export function isReadOnlyProviderTemplate(
  template: Pick<ProviderTemplateRecord, 'builtIn' | 'readOnly'> | null | undefined
): boolean {
  return Boolean(template?.readOnly || template?.builtIn);
}

export function canAdminModifyOrDeleteTemplate(
  template: Pick<ProviderTemplateRecord, 'builtIn' | 'readOnly'> | null | undefined
): boolean {
  if (!template) return false;
  return !isReadOnlyProviderTemplate(template);
}

export function canUserUseConnection(
  connection: Pick<AIConnectionProfile, 'category' | 'templateId'>,
  templatesMap: Record<string, ProviderTemplateRecord>,
  isPremiumActive: boolean,
  customProvidersAllowed?: boolean
): { allowed: boolean; reason?: string } {
  if (connection.category === 'custom') {
    const permitted =
      typeof customProvidersAllowed === 'boolean'
        ? customProvidersAllowed
        : isPremiumActive;
    if (!permitted) {
      return {
        allowed: false,
        reason:
          'Custom AI providers are restricted on your current plan. Your saved configuration is preserved — upgrade or switch to a permitted provider to continue.',
      };
    }
    return { allowed: true };
  }

  const tpl = templatesMap[connection.templateId];
  if (!tpl) {
    return {
      allowed: false,
      reason: 'This provider template is no longer present in the platform catalogue.',
    };
  }
  if (!tpl.enabled) {
    return {
      allowed: false,
      reason: `${tpl.name} is currently disabled by a CraftSite administrator. Your project files and memory remain intact — switch to another enabled provider.`,
    };
  }
  if (tpl.accessLevel === 'premium_only' && !isPremiumActive) {
    return {
      allowed: false,
      reason: `${tpl.name} requires an active Premium subscription.`,
    };
  }
  if (tpl.accessLevel === 'free_only' && isPremiumActive) {
    return {
      allowed: false,
      reason: `${tpl.name} is currently restricted to Free tier accounts by administrator policy.`,
    };
  }
  return { allowed: true };
}

export function mapErrorToConnectionStatus(
  category: AIErrorCategory,
  message?: string,
  httpStatus?: number
): ProviderConnectionStatus {
  const lower = (message || '').toLowerCase();
  if (category === 'invalid_key' || category === 'expired_key') {
    if (httpStatus === 403 && !/api key|invalid.*key|key.*invalid/i.test(lower)) {
      return 'auth_failed';
    }
    return 'invalid_key';
  }
  if (category === 'quota_exceeded' || category === 'billing_limit') {
    return 'quota_exhausted';
  }
  if (category === 'rate_limit') {
    return 'rate_limited';
  }
  if (category === 'model_unavailable') {
    return 'model_not_found';
  }
  if (category === 'cors_error') {
    return 'cors_restricted';
  }
  if (category === 'network_error') {
    return 'network_error';
  }
  if (httpStatus === 404 || httpStatus === 405 || /endpoint|not supported|not found/i.test(lower)) {
    return 'endpoint_not_supported';
  }
  return 'connection_failed';
}

export function formatConnectionStatusLabel(status: ProviderConnectionStatus): string {
  switch (status) {
    case 'connected':
      return 'Connected';
    case 'invalid_key':
      return 'Invalid API Key';
    case 'auth_failed':
      return 'Authentication Failed';
    case 'quota_exhausted':
      return 'Quota Exhausted';
    case 'rate_limited':
      return 'Rate Limited';
    case 'model_not_found':
      return 'Model Not Found';
    case 'endpoint_not_supported':
      return 'Endpoint Not Supported';
    case 'cors_restricted':
      return 'CORS Restricted';
    case 'network_error':
      return 'Network Error';
    case 'connection_failed':
      return 'Connection Failed';
    default:
      return 'Not Verified';
  }
}
