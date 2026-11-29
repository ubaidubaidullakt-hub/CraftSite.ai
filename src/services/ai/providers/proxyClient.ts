import type {
  AIModelInfo,
  AIProviderId,
  ProviderConnectionConfig,
} from '../../../types/craftsite';
import {
  annotateModelsCompatibility,
  classifyProviderError,
} from '../../../utils/errorClassifier';
import type {
  AIGenerateRequest,
  AIGenerateResponse,
  AIStreamStatusInfo,
  ProviderRateLimitInfo,
} from './types';
import { apiKeyVault } from './vault';

export function resolveKeyForProvider(
  provider: AIProviderId,
  explicitKey?: string,
  connectionConfig?: ProviderConnectionConfig
): string {
  const direct = (explicitKey || '').trim();
  if (direct) return direct;
  if (connectionConfig?.connectionId) {
    const connKey = apiKeyVault.getEffectiveKey(connectionConfig.connectionId);
    if (connKey) return connKey;
  }
  return apiKeyVault.getEffectiveKey(provider);
}

function isOfficialGeminiTarget(
  provider: AIProviderId,
  connectionConfig?: ProviderConnectionConfig
): boolean {
  if (connectionConfig?.baseUrl) {
    return (
      connectionConfig.compatibilityType === 'gemini_compatible' &&
      connectionConfig.baseUrl.startsWith('https://generativelanguage.googleapis.com')
    );
  }
  return provider === 'gemini';
}

export async function proxyValidateKey(
  provider: AIProviderId,
  apiKey: string,
  signal?: AbortSignal,
  connectionConfig?: ProviderConnectionConfig
): Promise<{
  valid: boolean;
  error?: string;
  rateLimitInfo?: ProviderRateLimitInfo;
}> {
  const effectiveKey = resolveKeyForProvider(provider, apiKey, connectionConfig);
  const officialGemini = isOfficialGeminiTarget(provider, connectionConfig);
  if (!officialGemini && !effectiveKey) {
    return { valid: false, error: 'API key is required.' };
  }

  try {
    const res = await fetch('/api/ai/validate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider,
        apiKey: effectiveKey,
        connectionConfig,
      }),
      signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.valid) {
      const err = new Error(data?.error || `HTTP ${res.status}`) as Error & {
        status?: number;
      };
      err.status = res.status;
      return {
        valid: false,
        error:
          data?.error ||
          classifyProviderError(provider, err, res.status).message,
        rateLimitInfo: data?.rateLimitInfo || { keyStatus: 'invalid' },
      };
    }
    return {
      valid: true,
      rateLimitInfo: data?.rateLimitInfo,
    };
  } catch (err) {
    return {
      valid: false,
      error: classifyProviderError(provider, err).message,
    };
  }
}

export async function proxyListModels(
  provider: AIProviderId,
  apiKey: string,
  signal?: AbortSignal,
  connectionConfig?: ProviderConnectionConfig
): Promise<AIModelInfo[]> {
  const effectiveKey = resolveKeyForProvider(provider, apiKey, connectionConfig);
  const officialGemini = isOfficialGeminiTarget(provider, connectionConfig);
  if (!officialGemini && !effectiveKey) {
    const err = new Error(`API key is required to load ${provider} models.`) as Error & {
      status?: number;
    };
    err.status = 400;
    throw err;
  }

  const res = await fetch('/api/ai/models', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      provider,
      apiKey: effectiveKey,
      connectionConfig,
    }),
    signal,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(
      data?.error || `HTTP ${res.status} loading ${provider} models`
    ) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  const rawModels = Array.isArray(data.models) ? (data.models as AIModelInfo[]) : [];
  return annotateModelsCompatibility(provider, rawModels);
}

export async function proxyTestModel(
  provider: AIProviderId,
  apiKey: string,
  model: string,
  signal?: AbortSignal,
  connectionConfig?: ProviderConnectionConfig
): Promise<{
  ok: boolean;
  latencyMs: number;
  sample?: string;
  error?: string;
  rateLimitInfo?: ProviderRateLimitInfo;
}> {
  const started = performance.now();
  const effectiveKey = resolveKeyForProvider(provider, apiKey, connectionConfig);
  const officialGemini = isOfficialGeminiTarget(provider, connectionConfig);
  if (!officialGemini && !effectiveKey) {
    return {
      ok: false,
      latencyMs: 0,
      error: `API key is required to test ${provider}.`,
    };
  }

  try {
    const res = await fetch('/api/ai/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider,
        apiKey: effectiveKey,
        model,
        connectionConfig,
      }),
      signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      return {
        ok: false,
        latencyMs: data?.latencyMs ?? Math.round(performance.now() - started),
        error: data?.error || `HTTP ${res.status}`,
        rateLimitInfo: data?.rateLimitInfo,
      };
    }
    return {
      ok: true,
      latencyMs: data?.latencyMs ?? Math.round(performance.now() - started),
      sample: data?.sample || 'OK',
      rateLimitInfo: data?.rateLimitInfo,
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Math.round(performance.now() - started),
      error: classifyProviderError(provider, err).message,
    };
  }
}

export async function proxyGenerate(
  provider: AIProviderId,
  req: AIGenerateRequest
): Promise<AIGenerateResponse> {
  const effectiveKey = resolveKeyForProvider(provider, req.apiKey, req.connectionConfig);
  const officialGemini = isOfficialGeminiTarget(provider, req.connectionConfig);
  if (!officialGemini && !effectiveKey) {
    const err = new Error(`API key is required for ${provider}.`) as Error & {
      status?: number;
    };
    err.status = 401;
    throw err;
  }

  const res = await fetch('/api/ai/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      provider,
      apiKey: effectiveKey,
      model: req.model,
      systemInstruction: req.systemInstruction,
      messages: req.messages,
      thinkingLevel: req.thinkingLevel,
      powerLevel: req.powerLevel || 'balanced',
      ...(typeof req.temperature === 'number' ? { temperature: req.temperature } : {}),
      ...(typeof req.maxTokens === 'number' && req.maxTokens > 0 ? { maxTokens: req.maxTokens } : {}),
      connectionConfig: req.connectionConfig,
    }),
    signal: req.signal,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.error || `HTTP ${res.status}`) as Error & {
      status?: number;
    };
    err.status = res.status;
    throw err;
  }
  return {
    text: data?.text || '',
    usage: data?.usage,
    rateLimitInfo: data?.rateLimitInfo,
  };
}

export async function proxyGenerateStream(
  provider: AIProviderId,
  req: AIGenerateRequest,
  onChunk: (accumulatedText: string, deltaText: string) => void,
  onStatus?: (info: AIStreamStatusInfo) => void
): Promise<AIGenerateResponse> {
  const effectiveKey = resolveKeyForProvider(provider, req.apiKey, req.connectionConfig);
  const officialGemini = isOfficialGeminiTarget(provider, req.connectionConfig);
  if (!officialGemini && !effectiveKey) {
    const err = new Error(`API key is required for ${provider}.`) as Error & {
      status?: number;
    };
    err.status = 401;
    throw err;
  }

  const res = await fetch('/api/ai/stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      provider,
      apiKey: effectiveKey,
      model: req.model,
      systemInstruction: req.systemInstruction,
      messages: req.messages,
      thinkingLevel: req.thinkingLevel,
      powerLevel: req.powerLevel || 'balanced',
      ...(typeof req.temperature === 'number' ? { temperature: req.temperature } : {}),
      ...(typeof req.maxTokens === 'number' && req.maxTokens > 0 ? { maxTokens: req.maxTokens } : {}),
      connectionConfig: req.connectionConfig,
    }),
    signal: req.signal,
  });

  if (!res.ok || !res.body) {
    const errBody = await res.json().catch(() => ({}));
    const err = new Error(errBody?.error || `HTTP ${res.status}`) as Error & {
      status?: number;
    };
    err.status = res.status;
    throw err;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let accumulated = '';
  let latestRateLimit: ProviderRateLimitInfo | undefined;

  const processSseLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) return;
    const payload = trimmed.slice(5).trim();
    if (!payload || payload === '[DONE]') return;
    let parsed: {
      status?: string;
      phase?: AIStreamStatusInfo['phase'];
      provider?: AIProviderId;
      model?: string;
      powerLevel?: AIGenerateRequest['powerLevel'];
      thoughtChars?: number;
      rateLimitInfo?: ProviderRateLimitInfo;
      delta?: string;
      error?: string;
      httpStatus?: number;
    } | null = null;
    try {
      parsed = JSON.parse(payload);
    } catch {
      // Skip partial SSE JSON chunk
    }
    if (parsed?.rateLimitInfo) {
      latestRateLimit = parsed.rateLimitInfo;
    }
    if (parsed?.error) {
      const err = new Error(parsed.error) as Error & { status?: number };
      if (typeof parsed.httpStatus === 'number') {
        err.status = parsed.httpStatus;
      }
      throw err;
    }
    if (parsed?.status && onStatus) {
      onStatus({
        status: parsed.status,
        phase: parsed.phase,
        provider: parsed.provider,
        model: parsed.model,
        powerLevel: parsed.powerLevel,
        thoughtChars: parsed.thoughtChars,
      });
    }
    if (parsed?.delta) {
      accumulated += parsed.delta;
      onChunk(accumulated, parsed.delta);
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) {
      buffer += decoder.decode();
      if (buffer.trim()) {
        for (const trailingLine of buffer.split('\n')) {
          processSseLine(trailingLine);
        }
      }
      break;
    }
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const line of lines) {
      processSseLine(line);
    }
  }

  return { text: accumulated, rateLimitInfo: latestRateLimit };
}
