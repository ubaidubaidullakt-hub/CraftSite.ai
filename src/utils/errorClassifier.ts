import type {
  AIErrorCategory,
  AIErrorDetails,
  AIModelInfo,
  AIProviderId,
} from '../types/craftsite';

export function classifyProviderError(
  provider: AIProviderId,
  err: unknown,
  httpStatus?: number
): AIErrorDetails {
  if (err instanceof DOMException && err.name === 'AbortError') {
    return {
      category: 'cancelled',
      message: 'Generation cancelled by user.',
      recoverableWithNewKey: false,
      retryable: true,
    };
  }

  const raw = err instanceof Error ? err.message : String(err || '');
  const lower = raw.toLowerCase();

  if (
    err instanceof TypeError &&
    /fetch|network|cors|failed to fetch/i.test(lower)
  ) {
    const isCorsLikely = provider === 'anthropic' || /cors/i.test(lower);
    return {
      category: isCorsLikely ? 'cors_error' : 'network_error',
      message: isCorsLikely
        ? `CORS or browser security policy blocked the direct request to ${provider}. Use CraftSite server routing or verify endpoint headers.`
        : `Network failure reaching ${provider}. Check connectivity and endpoint Base URL.`,
      recoverableWithNewKey: false,
      retryable: true,
    };
  }

  if (
    httpStatus === 401 ||
    httpStatus === 403 ||
    /invalid_api_key|incorrect api key|api_key_invalid|api key not valid|invalid x-api-key|authentication_error|permission_denied|unauthorized/i.test(
      raw
    )
  ) {
    return {
      category: 'invalid_key',
      message:
        provider === 'gemini' || provider === 'Google Gemini'
          ? 'Gemini API key is invalid or unauthorized. Enter a replacement Gemini key or check GEMINI_API_KEY in Settings > Secrets.'
          : `Invalid or unauthorized ${provider} API key. Replace your API key and resume without losing project data.`,
      recoverableWithNewKey: true,
      retryable: false,
      httpStatus: httpStatus || 401,
    };
  }

  if (/expired|revoked|disabled/i.test(lower) && /key|token/i.test(lower)) {
    return {
      category: 'expired_key',
      message: `Your ${provider} API key appears expired or revoked. Replace the API key and resume without losing project progress.`,
      recoverableWithNewKey: true,
      retryable: false,
      httpStatus,
    };
  }

  if (
    httpStatus === 402 ||
    /insufficient_quota|billing|credit|balance|payment/i.test(lower)
  ) {
    return {
      category: 'billing_limit',
      message: `${provider} billing limit or credit balance reached. Add a replacement API key or switch connections to continue from your last checkpoint.`,
      recoverableWithNewKey: true,
      retryable: false,
      httpStatus: httpStatus || 402,
    };
  }

  if (/resource_exhausted|quota/i.test(lower)) {
    return {
      category: 'quota_exceeded',
      message: `${provider} API quota exceeded. Replace your API key or switch connections to resume from your saved progress.`,
      recoverableWithNewKey: true,
      retryable: true,
      httpStatus: httpStatus || 429,
    };
  }

  if (httpStatus === 429 || /rate_limit|rate limit|too many requests/i.test(lower)) {
    return {
      category: 'rate_limit',
      message: `${provider} rate limit reached. Wait briefly and retry, or swap API keys to resume immediately.`,
      recoverableWithNewKey: true,
      retryable: true,
      httpStatus: 429,
    };
  }

  if (
    httpStatus === 405 ||
    /endpoint.*not supported|method not allowed|unsupported.*endpoint|path.*not found/i.test(
      lower
    )
  ) {
    return {
      category: 'unsupported_operation',
      message: `${provider} endpoint path or operation is not supported (${raw}). Check endpoint paths or enter a manual Model ID.`,
      recoverableWithNewKey: false,
      retryable: false,
      httpStatus: httpStatus || 405,
    };
  }

  if (
    httpStatus === 404 ||
    /model.*not found|not_found|does not exist|no longer available/i.test(lower)
  ) {
    return {
      category: 'model_unavailable',
      message: `Selected model or route is unavailable on ${provider}: ${raw}`,
      recoverableWithNewKey: false,
      retryable: false,
      httpStatus: 404,
    };
  }

  if (/unsupported|not supported|context_length|maximum context/i.test(lower)) {
    return {
      category: 'unsupported_operation',
      message: `Model operation or context limit exceeded on ${provider}: ${raw}`,
      recoverableWithNewKey: false,
      retryable: false,
      httpStatus,
    };
  }

  return {
    category: 'unknown',
    message: raw || `${provider} request failed.`,
    recoverableWithNewKey: false,
    retryable: true,
    httpStatus,
  };
}

export function evaluateModelCompatibility(
  provider: AIProviderId,
  modelId: string,
  capabilities?: string[]
): {
  isCompatibleForCodeGen: boolean;
  incompatibilityReason?: string;
} {
  const id = modelId.toLowerCase();

  if (
    /embedding|embed-|text-embedding|whisper|tts|dall-e|imagen|veo|lyria|moderation|rerank|babbage|davinci-002|audio|realtime-preview|transcribe|-image|nano-banana|antigravity|deep-research|gemini-omni|computer-use|genie-|gemini-decision-|-live/i.test(
      id
    )
  ) {
    return {
      isCompatibleForCodeGen: false,
      incompatibilityReason:
        'Specialized audio, image, video, agent-only, moderation, or embedding model — incompatible with HTML/CSS/JS text generation.',
    };
  }

  if (provider === 'gemini' && /^gemini-(1\.5|2\.0|2\.5)-(flash|flash-lite|pro)/i.test(id)) {
    return {
      isCompatibleForCodeGen: false,
      incompatibilityReason:
        'Legacy or retired Gemini 1.5/2.0/2.5 model — use Gemini 3.5+, 3.1-flash-lite, or Gemini 4 models instead.',
    };
  }

  if (provider === 'gemini' && capabilities && capabilities.length > 0) {
    if (!capabilities.includes('generateContent')) {
      return {
        isCompatibleForCodeGen: false,
        incompatibilityReason:
          'Model does not advertise generateContent capability.',
      };
    }
  }

  return { isCompatibleForCodeGen: true };
}

export function formatCategoryBadge(category: AIErrorCategory): string {
  switch (category) {
    case 'invalid_key':
      return 'Invalid Key';
    case 'expired_key':
      return 'Expired Key';
    case 'quota_exceeded':
      return 'Quota Exceeded';
    case 'billing_limit':
      return 'Billing Limit';
    case 'rate_limit':
      return 'Rate Limit';
    case 'model_unavailable':
      return 'Model Unavailable';
    case 'unsupported_operation':
      return 'Unsupported Endpoint/Op';
    case 'network_error':
      return 'Network Error';
    case 'cors_error':
      return 'CORS Restriction';
    case 'cancelled':
      return 'Cancelled';
    default:
      return 'Provider Error';
  }
}

export function annotateModelsCompatibility(
  provider: AIProviderId,
  models: AIModelInfo[]
): AIModelInfo[] {
  return models.map((m) => {
    const compat = evaluateModelCompatibility(provider, m.id, m.capabilities);
    return {
      ...m,
      isCompatibleForCodeGen:
        m.isCompatibleForCodeGen ?? compat.isCompatibleForCodeGen,
      incompatibilityReason:
        m.incompatibilityReason ?? compat.incompatibilityReason,
    };
  });
}
