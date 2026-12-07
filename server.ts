import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { DEFAULT_CATALOGUE_MAP } from './src/constants/providerCatalogue.ts';
import {
  normalizeEndpointPath,
  sanitizeCustomHeaders,
  validateProviderBaseUrl,
} from './src/utils/providerAccess.ts';
import {
  isGemmaModelId,
  resolveGeminiThinkingLevelString,
  supportsGeminiThinkingLevel,
  supportsGeminiXHighThinking,
} from './src/utils/modelOptimization.ts';
import type {
  BuiltinAIProviderId,
  ProviderCompatibilityType,
  ProviderConnectionConfig,
} from './src/types/craftsite.ts';
import { createCompanionRouter } from './server/companion/router.ts';
import { createCompanionMcpRouter } from './server/companion/mcp.ts';
import { createFirebaseAuthGateway } from './server/companion/security.ts';
import { CompanionRtdbBridge, createFirebaseRtdbTransport } from './server/companion/rtdbBridge.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';

type AIProviderId = BuiltinAIProviderId | string;
type ModelPowerLevel = 'fast' | 'balanced' | 'high' | 'max';

interface IncomingMessage {
  role: 'user' | 'assistant';
  content: string;
}

interface ProviderRateLimitInfo {
  usageSummary?: string;
  remainingRequests?: string;
  remainingTokens?: string;
  resetAt?: string;
  keyStatus?: 'valid' | 'limited' | 'invalid';
}

interface ResolvedEndpointConfig {
  provider: string;
  compatibilityType: ProviderCompatibilityType;
  baseUrl: string;
  modelsEndpoint: string;
  chatEndpoint: string;
  apiVersion?: string;
  authHeaderName: string;
  authPrefix: string;
  customHeaders?: Record<string, string>;
  isOfficialGeminiSdk: boolean;
}

const DEPRECATED_MODELS = new Set([
  'gemini-1.5-flash',
  'gemini-1.5-pro',
  'gemini-pro',
  'gemini-2.0-flash',
  'gemini-2.0-pro',
  'gemini-2.0-flash-thinking',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.5-pro',
]);

const PREFERRED_ORDER = [
  'gemini-4-hydrogen',
  'gemini-4-neon',
  'gemini-4-carbon',
  'gemini-4-argon',
  'gemini-3.8-flash',
  'gemini-3.7-flash',
  'gemini-3.6-flash',
  'gemini-3.5-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-3.1-pro-preview',
];

function normalizeProvider(raw: unknown): AIProviderId {
  const s = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return s || 'gemini';
}

function normalizePowerLevel(raw: unknown): ModelPowerLevel {
  if (raw === 'fast' || raw === 'balanced' || raw === 'high' || raw === 'max') {
    return raw;
  }
  return 'balanced';
}

function resolveGeminiApiKey(req?: Request, bodyKey?: string): { apiKey: string; usingCustomKey: boolean } {
  const customKey = (bodyKey || req?.header('x-gemini-api-key') || '').trim();
  if (customKey) {
    return { apiKey: customKey, usingCustomKey: true };
  }
  const serverKey = (process.env.GEMINI_API_KEY || '').trim();
  return { apiKey: serverKey, usingCustomKey: false };
}

function resolveProviderApiKey(provider: AIProviderId, req?: Request, bodyKey?: unknown, isOfficialGemini = false): string {
  const fromBody = typeof bodyKey === 'string' ? bodyKey.trim() : '';
  const fromHeader = (req?.header('x-provider-api-key') || '').trim();
  if (isOfficialGemini || provider === 'gemini') {
    return resolveGeminiApiKey(req, fromBody || fromHeader).apiKey;
  }
  return fromBody || fromHeader;
}

function resolveEndpointConfig(
  rawProvider: unknown,
  rawConnectionConfig: unknown
): { config?: ResolvedEndpointConfig; error?: string } {
  const provider = normalizeProvider(rawProvider);
  const cfg =
    rawConnectionConfig && typeof rawConnectionConfig === 'object'
      ? (rawConnectionConfig as Partial<ProviderConnectionConfig>)
      : undefined;
  const tpl = DEFAULT_CATALOGUE_MAP[provider];

  const compatibilityType: ProviderCompatibilityType =
    cfg?.compatibilityType ||
    tpl?.compatibilityType ||
    (provider === 'gemini'
      ? 'gemini_compatible'
      : provider === 'anthropic'
        ? 'anthropic_compatible'
        : 'openai_compatible');

  const rawBaseUrl =
    typeof cfg?.baseUrl === 'string' && cfg.baseUrl.trim()
      ? cfg.baseUrl.trim()
      : tpl?.baseUrl || '';

  const isOfficialGeminiSdk =
    compatibilityType === 'gemini_compatible' &&
    (provider === 'gemini' || !rawBaseUrl || rawBaseUrl.startsWith('https://generativelanguage.googleapis.com'));

  if (!isOfficialGeminiSdk) {
    const check = validateProviderBaseUrl(rawBaseUrl, {
      allowEmpty: false,
      blockPrivateNetwork: true,
    });
    if (!check.valid) {
      return { error: check.error || 'Invalid provider Base API URL.' };
    }

    const defaultModelsPath = tpl?.modelsEndpoint || '/models';
    const defaultChatPath =
      tpl?.chatEndpoint ||
      (compatibilityType === 'anthropic_compatible' ? '/messages' : '/chat/completions');

    return {
      config: {
        provider,
        compatibilityType,
        baseUrl: check.normalizedUrl,
        modelsEndpoint: normalizeEndpointPath(cfg?.modelsEndpoint, defaultModelsPath),
        chatEndpoint: normalizeEndpointPath(cfg?.chatEndpoint, defaultChatPath),
        apiVersion: (cfg?.apiVersion ?? tpl?.apiVersion)?.trim() || undefined,
        authHeaderName:
          (cfg?.authHeaderName || tpl?.authHeaderName || (compatibilityType === 'anthropic_compatible' ? 'x-api-key' : compatibilityType === 'gemini_compatible' ? 'x-goog-api-key' : 'Authorization')).trim(),
        authPrefix:
          cfg?.authPrefix !== undefined
            ? String(cfg.authPrefix)
            : tpl?.authPrefix !== undefined
              ? tpl.authPrefix
              : compatibilityType === 'anthropic_compatible' || compatibilityType === 'gemini_compatible'
                ? ''
                : 'Bearer ',
        customHeaders: sanitizeCustomHeaders(cfg?.customHeaders),
        isOfficialGeminiSdk: false,
      },
    };
  }

  return {
    config: {
      provider: 'gemini',
      compatibilityType: 'gemini_compatible',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      modelsEndpoint: '/models',
      chatEndpoint: '/models/{model}:generateContent',
      authHeaderName: 'x-goog-api-key',
      authPrefix: '',
      isOfficialGeminiSdk: true,
    },
  };
}

function buildDynamicUpstreamHeaders(
  req: Request,
  endpoint: ResolvedEndpointConfig,
  apiKey: string
): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(endpoint.customHeaders || {}),
  };

  if (apiKey.trim()) {
    headers[endpoint.authHeaderName] = `${endpoint.authPrefix}${apiKey.trim()}`;
  }

  if (endpoint.compatibilityType === 'anthropic_compatible') {
    headers['anthropic-version'] = endpoint.apiVersion || '2023-06-01';
  }

  if (endpoint.baseUrl.includes('openrouter.ai')) {
    const referer = process.env.APP_URL || req.header('origin') || `http://localhost:${PORT}`;
    headers['HTTP-Referer'] = headers['HTTP-Referer'] || referer;
    headers['X-Title'] = headers['X-Title'] || 'CraftSite';
  }

  return headers;
}

function joinEndpointUrl(baseUrl: string, endpointPath: string): string {
  const b = baseUrl.replace(/\/+$/, '');
  const p = endpointPath.startsWith('/') ? endpointPath : `/${endpointPath}`;
  if (b.endsWith('/v1') && p.startsWith('/v1/')) {
    return `${b}${p.slice(3)}`;
  }
  return `${b}${p}`;
}

function parseUpstreamError(data: unknown, rawText: string, status: number, label: string): string {
  const obj = data as {
    error?: { message?: string } | string;
    message?: string;
    detail?: string;
  } | null;
  const fromJson =
    (typeof obj?.error === 'string' ? obj.error : obj?.error?.message) ||
    obj?.message ||
    obj?.detail;
  if (fromJson && String(fromJson).trim()) {
    return String(fromJson).trim();
  }
  if (rawText && rawText.trim().length > 0 && rawText.trim().length < 400) {
    return `${label} HTTP ${status}: ${rawText.trim()}`;
  }
  return `${label} returned HTTP ${status}`;
}

function parseDiscoveredModels(
  provider: string,
  compatibilityType: ProviderCompatibilityType,
  rawData: unknown
) {
  const obj = rawData as { data?: unknown[]; models?: unknown[] } | unknown[];
  const arr = Array.isArray(obj)
    ? obj
    : Array.isArray(obj?.data)
      ? obj.data
      : Array.isArray(obj?.models)
        ? obj.models
        : [];

  return arr
    .map((entry) => {
      const m = entry as {
        id?: string;
        name?: string;
        display_name?: string;
        displayName?: string;
        description?: string;
        owned_by?: string;
        context_length?: number;
        max_context_length?: number;
        context_window?: number;
        inputTokenLimit?: number;
        capabilities?: string[];
        supported_parameters?: string[];
        architecture?: { modality?: string; input_modalities?: string[] };
      };
      const rawId = String(m?.id || m?.name || '').replace(/^models\//, '').trim();
      if (!rawId) return null;

      const contextLength =
        m.context_length ??
        m.max_context_length ??
        m.context_window ??
        m.inputTokenLimit;

      const caps: string[] = Array.isArray(m.capabilities) ? [...m.capabilities] : [];
      if (
        m.architecture?.input_modalities?.includes('image') ||
        /vision|gpt-4o|claude-3|claude-4|gemini|pixtral/i.test(rawId)
      ) {
        if (!caps.includes('vision')) caps.push('vision');
      }
      if (
        Array.isArray(m.supported_parameters) &&
        m.supported_parameters.includes('tools') &&
        !caps.includes('toolCalling')
      ) {
        caps.push('toolCalling');
      }
      if (/reasoner|o1|o3|o4|r1|thinking/i.test(rawId) && !caps.includes('reasoning')) {
        caps.push('reasoning');
      }

      return {
        id: rawId,
        name: String(m.display_name || m.displayName || (m.name && m.name !== m.id ? m.name : '') || rawId),
        provider,
        description:
          m.description ||
          (m.owned_by ? `Owner: ${m.owned_by}` : undefined),
        contextLength: typeof contextLength === 'number' && contextLength > 0 ? contextLength : undefined,
        capabilities: caps.length > 0 ? caps : undefined,
        supportsStreaming:
          compatibilityType !== 'custom_http' && !/^(o1-mini|o1-preview)$/i.test(rawId),
        supportsThinking: /reasoner|o1|o3|o4|r1|thinking/i.test(rawId),
      };
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item))
    .sort((a, b) => a.id.localeCompare(b.id));
}

function getGeminiClient(req?: Request, bodyKey?: string): GoogleGenAI {
  const { apiKey } = resolveGeminiApiKey(req, bodyKey);
  if (!apiKey) {
    const err = new Error(
      'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets or enter a custom Gemini key.'
    ) as Error & { statusCode?: number };
    err.statusCode = 503;
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function unwrapErrorMessage(raw: string): string {
  let current = raw.trim();
  for (let i = 0; i < 3; i += 1) {
    if (!current.startsWith('{')) break;
    try {
      const parsed = JSON.parse(current) as {
        message?: string;
        error?: { message?: string } | string;
      };
      if (typeof parsed.error === 'string') {
        current = parsed.error.trim();
      } else if (parsed.error && typeof parsed.error.message === 'string') {
        current = parsed.error.message.trim();
      } else if (typeof parsed.message === 'string') {
        current = parsed.message.trim();
      } else {
        break;
      }
    } catch {
      break;
    }
  }
  return current;
}

function extractGeminiError(err: unknown): { status: number; message: string } {
  const anyErr = err as { statusCode?: number; status?: number; message?: string };
  const rawMessage = unwrapErrorMessage(
    err instanceof Error ? err.message : String(err || 'Gemini request failed.')
  );

  if (anyErr?.statusCode === 503 || anyErr?.status === 503 || /UNAVAILABLE|503/i.test(rawMessage)) {
    return { status: 503, message: rawMessage };
  }
  if (/API_KEY_INVALID|PERMISSION_DENIED|401|403/i.test(rawMessage) || anyErr?.status === 403 || anyErr?.status === 401) {
    return {
      status: 403,
      message:
        'Gemini API key was rejected (403/API_KEY_INVALID). Check your custom Gemini key or GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (/RESOURCE_EXHAUSTED|429|quota|rate/i.test(rawMessage) || anyErr?.status === 429) {
    return {
      status: 429,
      message:
        'Gemini rate limit or quota exceeded (429 RESOURCE_EXHAUSTED). Please wait, switch models, or enter a billing-enabled Gemini key.',
    };
  }
  if (/NOT_FOUND|404/i.test(rawMessage) || anyErr?.status === 404) {
    return {
      status: 404,
      message: `Requested Gemini model was not found: ${rawMessage}`,
    };
  }
  if (anyErr?.status === 400 || /INVALID_ARGUMENT/i.test(rawMessage)) {
    return { status: 400, message: rawMessage };
  }
  return { status: anyErr?.status || 500, message: rawMessage };
}

async function withTransientRetry<T>(
  fn: () => Promise<T>,
  shouldAbort?: () => boolean
): Promise<T> {
  const delays = [800, 1600];
  let lastError: unknown;
  for (let attempt = 0; attempt <= delays.length; attempt += 1) {
    if (shouldAbort?.()) {
      throw new Error('Request cancelled by client.');
    }
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const { status } = extractGeminiError(err);
      if ((status === 503 || status === 500) && attempt < delays.length) {
        await new Promise((r) => setTimeout(r, delays[attempt]));
        continue;
      }
      throw err;
    }
  }
  throw lastError;
}

function isGemmaModel(model: string): boolean {
  return isGemmaModelId(model);
}

function supportsThinkingLevelModel(model: string): boolean {
  return supportsGeminiThinkingLevel(model);
}

function supportsXHighThinking(model: string): boolean {
  return supportsGeminiXHighThinking(model);
}

function resolveGeminiThinkingLevel(
  model: string,
  powerLevel?: ModelPowerLevel,
  explicitThinkingLevel?: string
): ThinkingLevel | undefined {
  const levelStr = resolveGeminiThinkingLevelString(
    model,
    powerLevel,
    explicitThinkingLevel
  );
  if (!levelStr) return undefined;
  switch (levelStr) {
    case 'MINIMAL':
      return ThinkingLevel.MINIMAL;
    case 'LOW':
      return ThinkingLevel.LOW;
    case 'MEDIUM':
      return ThinkingLevel.MEDIUM;
    case 'HIGH':
      return ThinkingLevel.HIGH;
    case 'XHIGH':
      return ThinkingLevel.XHIGH;
    default:
      return undefined;
  }
}

function extractGeminiChunkDetails(chunk: unknown): {
  textDelta: string;
  thoughtCharsDelta: number;
  finishReason?: string;
} {
  const c = chunk as {
    text?: string;
    candidates?: Array<{
      finishReason?: string;
      content?: {
        parts?: Array<{ text?: string; thought?: boolean }>;
      };
    }>;
  };
  const candidate = c?.candidates?.[0];
  const finishReason = candidate?.finishReason;
  const parts = candidate?.content?.parts;
  if (Array.isArray(parts) && parts.length > 0) {
    let textDelta = '';
    let thoughtCharsDelta = 0;
    for (const part of parts) {
      const partText = typeof part?.text === 'string' ? part.text : '';
      if (!partText) continue;
      if (part.thought) {
        thoughtCharsDelta += partText.length;
      } else {
        textDelta += partText;
      }
    }
    return { textDelta, thoughtCharsDelta, finishReason };
  }
  return {
    textDelta: typeof c?.text === 'string' ? c.text : '',
    thoughtCharsDelta: 0,
    finishReason,
  };
}

function formatEmptyGeminiError(model: string, finishReason?: string): string {
  if (finishReason === 'MAX_TOKENS') {
    return `${model} reached MAX_TOKENS during internal reasoning before emitting website code. Lower Model Power to Balanced/Fast or use File-by-File mode.`;
  }
  if (finishReason === 'SAFETY' || finishReason === 'RECITATION' || finishReason === 'PROHIBITED_CONTENT') {
    return `${model} halted generation (${finishReason}). Adjust your prompt wording and retry.`;
  }
  return `${model} returned an empty response (0 characters)${finishReason ? ` [finishReason: ${finishReason}]` : ''}. Try Balanced/Fast power or retry.`;
}

function buildGeminiContents(
  messages: IncomingMessage[],
  foldedSystemInstruction?: string
) {
  const mapped = messages.map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: String(m.content || '') }],
  }));
  if (foldedSystemInstruction && foldedSystemInstruction.trim()) {
    const firstUserIdx = mapped.findIndex((m) => m.role === 'user');
    const prefix = `${foldedSystemInstruction.trim()}\n\n---\n\n`;
    if (firstUserIdx >= 0) {
      mapped[firstUserIdx] = {
        ...mapped[firstUserIdx],
        parts: [{ text: prefix + (mapped[firstUserIdx].parts[0]?.text || '') }],
      };
    } else {
      mapped.unshift({ role: 'user', parts: [{ text: prefix }] });
    }
  }
  return mapped;
}

function buildGeminiConfig(params: {
  model: string;
  systemInstruction?: string;
  thinkingLevel?: string;
  powerLevel?: ModelPowerLevel;
  temperature?: unknown;
  maxTokens?: unknown;
  abortSignal?: AbortSignal;
}) {
  const config: Record<string, unknown> = {};
  const gemma = isGemmaModel(params.model);
  if (!gemma && params.systemInstruction && params.systemInstruction.trim()) {
    config.systemInstruction = params.systemInstruction;
  }

  const level = resolveGeminiThinkingLevel(
    params.model,
    params.powerLevel,
    params.thinkingLevel
  );
  if (level) {
    config.thinkingConfig = { thinkingLevel: level };
  }
  const isGemini4 = /gemini-4/i.test(params.model);
  if (
    !isGemini4 &&
    typeof params.temperature === 'number' &&
    Number.isFinite(params.temperature) &&
    params.temperature >= 0 &&
    params.temperature <= 2
  ) {
    config.temperature = params.temperature;
  }
  if (
    typeof params.maxTokens === 'number' &&
    Number.isFinite(params.maxTokens) &&
    params.maxTokens >= 256
  ) {
    config.maxOutputTokens = Math.min(65536, Math.floor(params.maxTokens));
  } else if (isGemini4) {
    // Reserve generous output headroom on Gemini 4 models so internal thinking never starves code output
    const tierDefaults: Record<ModelPowerLevel, number> = {
      fast: 8192,
      balanced: 16384,
      high: 32768,
      max: 65536,
    };
    config.maxOutputTokens = tierDefaults[params.powerLevel || 'balanced'];
  }
  if (params.abortSignal) {
    config.abortSignal = params.abortSignal;
  }

  return Object.keys(config).length > 0 ? config : undefined;
}

function isIncompatibleCodeGenGeminiModel(id: string): boolean {
  if (!id || DEPRECATED_MODELS.has(id)) return true;
  if (
    /embedding|lyria|imagen|veo|tts|-image|nano-banana|antigravity|deep-research|gemini-omni|computer-use|live-translate|transcribe|genie-|gemini-decision-|-live/i.test(
      id
    )
  ) {
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// OpenAI / OpenRouter / Anthropic Proxy Helpers
// ---------------------------------------------------------------------------

function extractOpenAIRateLimits(headers: globalThis.Headers): ProviderRateLimitInfo | undefined {
  const remainingReq = headers.get('x-ratelimit-remaining-requests') || undefined;
  const remainingTok = headers.get('x-ratelimit-remaining-tokens') || undefined;
  const resetReq = headers.get('x-ratelimit-reset-requests') || undefined;
  if (!remainingReq && !remainingTok && !resetReq) return undefined;
  return {
    keyStatus: 'valid',
    remainingRequests: remainingReq,
    remainingTokens: remainingTok,
    resetAt: resetReq,
  };
}

function extractAnthropicRateLimits(headers: globalThis.Headers): ProviderRateLimitInfo | undefined {
  const remainingReq = headers.get('anthropic-ratelimit-requests-remaining') || undefined;
  const remainingTok = headers.get('anthropic-ratelimit-tokens-remaining') || undefined;
  const resetAt = headers.get('anthropic-ratelimit-requests-reset') || undefined;
  if (!remainingReq && !remainingTok && !resetAt) return undefined;
  return {
    keyStatus: 'valid',
    remainingRequests: remainingReq,
    remainingTokens: remainingTok,
    resetAt,
  };
}

function isOpenAIReasoningOrGpt5(model: string): boolean {
  return /^(o1|o3|o4|gpt-5)/i.test(model.trim());
}

function buildOpenAIMessages(
  model: string,
  systemInstruction: string,
  messages: IncomingMessage[]
) {
  if (/^(o1-mini|o1-preview)/i.test(model.trim())) {
    const mapped = messages.map((m) => ({ ...m }));
    if (systemInstruction.trim() && mapped.length > 0 && mapped[0].role === 'user') {
      mapped[0].content = `${systemInstruction.trim()}\n\n---\n\n${mapped[0].content}`;
    } else if (systemInstruction.trim()) {
      mapped.unshift({ role: 'user', content: systemInstruction.trim() });
    }
    return mapped;
  }
  return [
    ...(systemInstruction.trim()
      ? [
          {
            role: isOpenAIReasoningOrGpt5(model) ? 'developer' : 'system',
            content: systemInstruction,
          },
        ]
      : []),
    ...messages,
  ];
}

function buildOpenAIChatBody(params: {
  model: string;
  systemInstruction: string;
  messages: IncomingMessage[];
  powerLevel: ModelPowerLevel;
  temperature?: unknown;
  maxTokens?: unknown;
  stream: boolean;
}) {
  const payload: Record<string, unknown> = {
    model: params.model,
    messages: buildOpenAIMessages(params.model, params.systemInstruction, params.messages),
    ...(params.stream ? { stream: true } : {}),
  };

  const validCustomMaxTokens =
    typeof params.maxTokens === 'number' &&
    Number.isFinite(params.maxTokens) &&
    params.maxTokens >= 256
      ? Math.min(65536, Math.floor(params.maxTokens))
      : undefined;

  if (isOpenAIReasoningOrGpt5(params.model)) {
    const tokensByPower: Record<ModelPowerLevel, number> = {
      fast: 6144,
      balanced: 12288,
      high: 24576,
      max: 32768,
    };
    payload.max_completion_tokens = validCustomMaxTokens ?? tokensByPower[params.powerLevel];
    if (!/^(o1-mini|o1-preview)/i.test(params.model.trim())) {
      payload.reasoning_effort =
        params.powerLevel === 'fast'
          ? 'low'
          : params.powerLevel === 'high' || params.powerLevel === 'max'
            ? 'high'
            : 'medium';
    }
  } else {
    const tokensByPower: Record<ModelPowerLevel, number> = {
      fast: 4096,
      balanced: 8192,
      high: 16384,
      max: 16384,
    };
    payload.max_tokens = validCustomMaxTokens ?? tokensByPower[params.powerLevel];
    if (
      typeof params.temperature === 'number' &&
      Number.isFinite(params.temperature) &&
      params.temperature >= 0 &&
      params.temperature <= 2
    ) {
      payload.temperature = params.temperature;
    }
  }

  return payload;
}

function getAnthropicMaxTokens(model: string, powerLevel: ModelPowerLevel): number {
  const m = model.toLowerCase();
  const highCapacity = /claude-(?:3-7|sonnet-4|opus-4|haiku-4|4)/i.test(m);
  if (highCapacity) {
    const map: Record<ModelPowerLevel, number> = {
      fast: 4096,
      balanced: 8192,
      high: 16384,
      max: 32000,
    };
    return map[powerLevel];
  }
  if (/claude-3-5/i.test(m)) {
    return powerLevel === 'fast' ? 4096 : 8192;
  }
  return 4096;
}

function buildAnthropicHeaders(apiKey: string): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    'x-api-key': apiKey.trim(),
    'anthropic-version': '2023-06-01',
  };
}

function getOpenRouterHeaders(req: Request, apiKey: string): Record<string, string> {
  const referer =
    process.env.APP_URL ||
    req.header('origin') ||
    `http://localhost:${PORT}`;
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey.trim()}`,
    'HTTP-Referer': referer,
    'X-Title': 'CraftSite',
  };
}

async function listGeminiModelsForKey(ai: GoogleGenAI) {
  const pager = await ai.models.list();
  const discovered: Array<{
    id: string;
    name: string;
    provider: 'gemini';
    description?: string;
    contextLength?: number;
    capabilities: string[];
    supportsStreaming: boolean;
    supportsThinking: boolean;
  }> = [];

  for await (const item of pager) {
    const actions = item.supportedActions || [];
    if (actions.length > 0 && !actions.includes('generateContent')) {
      continue;
    }
    const id = String(item.name || '').replace(/^models\//, '');
    if (isIncompatibleCodeGenGeminiModel(id)) continue;

    discovered.push({
      id,
      name: item.displayName || id,
      provider: 'gemini',
      description: item.description,
      contextLength: item.inputTokenLimit,
      capabilities: actions.length > 0 ? actions : ['generateContent'],
      supportsStreaming: true,
      supportsThinking: supportsThinkingLevelModel(id),
    });
  }

  discovered.sort((a, b) => {
    const idxA = PREFERRED_ORDER.indexOf(a.id);
    const idxB = PREFERRED_ORDER.indexOf(b.id);
    if (idxA !== -1 && idxB !== -1) return idxA - idxB;
    if (idxA !== -1) return -1;
    if (idxB !== -1) return 1;
    return a.id.localeCompare(b.id);
  });

  return discovered;
}

const OAUTH_COOKIE_SECRET = process.env.OAUTH_SESSION_SECRET
  ? crypto.createHash('sha256').update(process.env.OAUTH_SESSION_SECRET).digest()
  : crypto.randomBytes(32);

const GH_SESSION_COOKIE = 'craftsite_gh_session';
const GH_STATE_COOKIE = 'craftsite_gh_state';
const MAX_GITHUB_IMPORT_FILES = 150;
const MAX_GITHUB_IMPORT_BYTES = 8 * 1024 * 1024;

function parseCookies(req: Request): Record<string, string> {
  const header = req.header('cookie') || '';
  const out: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function sealPayload(obj: unknown): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', OAUTH_COOKIE_SECRET, iv);
  const plaintext = Buffer.from(JSON.stringify(obj), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv.toString('base64url'), tag.toString('base64url'), encrypted.toString('base64url')].join('.');
}

function unsealPayload<T>(token: string | undefined): T | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const iv = Buffer.from(parts[0], 'base64url');
    const tag = Buffer.from(parts[1], 'base64url');
    const encrypted = Buffer.from(parts[2], 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', OAUTH_COOKIE_SECRET, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
    return JSON.parse(decrypted.toString('utf8')) as T;
  } catch {
    return null;
  }
}

function formatSetCookie(name: string, value: string, maxAgeSec: number): string {
  return `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAgeSec}; HttpOnly; Secure; SameSite=None; Partitioned`;
}

function appendSetCookie(res: Response, cookieStr: string): void {
  const prev = res.getHeader('Set-Cookie');
  if (!prev) {
    res.setHeader('Set-Cookie', cookieStr);
  } else if (Array.isArray(prev)) {
    res.setHeader('Set-Cookie', [...prev, cookieStr]);
  } else {
    res.setHeader('Set-Cookie', [String(prev), cookieStr]);
  }
}

function resolveRequestAppUrl(req: Request): string {
  const envUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (envUrl && /^https?:\/\//i.test(envUrl)) {
    return envUrl;
  }
  const proto = (req.header('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim();
  const host = (req.header('x-forwarded-host') || req.header('host') || `localhost:${PORT}`).split(',')[0].trim();
  return `${proto}://${host}`;
}

function verifyMutationCsrf(req: Request): boolean {
  const customHeader = req.header('x-requested-with');
  if (customHeader === 'CraftSite') return true;
  const origin = req.header('origin');
  const host = (req.header('x-forwarded-host') || req.header('host') || '').split(',')[0].trim();
  if (origin && host) {
    try {
      const parsed = new URL(origin);
      return parsed.host === host;
    } catch {
      return false;
    }
  }
  return false;
}

function getGitHubCredentials(): { clientId: string; clientSecret: string } {
  return {
    clientId: (process.env.GITHUB_CLIENT_ID || '').trim(),
    clientSecret: (process.env.GITHUB_CLIENT_SECRET || '').trim(),
  };
}

function readFirebaseAppletOAuthMeta(): { configured: boolean; clientId?: string } {
  try {
    const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (!fs.existsSync(cfgPath)) return { configured: false };
    const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
      oAuthClientId?: string;
      apiKey?: string;
      projectId?: string;
    };
    const configured = Boolean(parsed?.oAuthClientId && parsed?.apiKey && parsed?.projectId);
    return { configured, clientId: parsed?.oAuthClientId };
  } catch {
    return { configured: false };
  }
}

interface GitHubCookieSession {
  accessToken: string;
  login: string;
  id: number;
  name?: string | null;
  avatarUrl?: string | null;
  htmlUrl?: string | null;
  issuedAt: number;
}

function getGitHubSessionFromReq(req: Request): GitHubCookieSession | null {
  const cookies = parseCookies(req);
  const parsed = unsealPayload<GitHubCookieSession>(cookies[GH_SESSION_COOKIE]);
  if (!parsed || !parsed.accessToken || !parsed.login) return null;
  return parsed;
}

function isValidGitHubSlugPart(value: string): boolean {
  return /^[A-Za-z0-9_.-]{1,100}$/.test(value) && value !== '.' && value !== '..';
}

function isValidGitHubBranch(value: string): boolean {
  return (
    Boolean(value) &&
    value.length <= 200 &&
    !/\.\.|[\x00-\x1f\x7f ~^:?*[\]\\]/.test(value) &&
    !value.startsWith('/') &&
    !value.endsWith('/')
  );
}

function isValidRepoRelativePath(value: string): boolean {
  if (!value || value.length > 500) return false;
  const normalized = value.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized) return false;
  const parts = normalized.split('/');
  return parts.every((seg) => Boolean(seg) && seg !== '.' && seg !== '..');
}

async function githubFetchJson<T>(
  url: string,
  accessToken: string,
  init: RequestInit = {}
): Promise<{ ok: boolean; status: number; data: T; rawText: string }> {
  const upstream = await fetch(url, {
    ...init,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${accessToken}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'CraftSite-App',
      ...(init.headers || {}),
    },
  });
  const rawText = await upstream.text();
  let data = {} as T;
  try {
    data = JSON.parse(rawText) as T;
  } catch {
    data = {} as T;
  }
  return { ok: upstream.ok, status: upstream.status, data, rawText };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '10mb' }));

  // -------------------------------------------------------------------------
  // Legacy / Direct Gemini Endpoints (kept for backwards compatibility)
  // -------------------------------------------------------------------------

  app.get('/api/gemini/status', (req: Request, res: Response) => {
    const { apiKey, usingCustomKey } = resolveGeminiApiKey(req);
    const serverConfigured = Boolean((process.env.GEMINI_API_KEY || '').trim());
    const configured = Boolean(apiKey);
    res.json({
      configured,
      usingCustomKey,
      serverConfigured,
      defaultModel: DEFAULT_GEMINI_MODEL,
      ...(configured
        ? {}
        : {
            error:
              'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets or enter a custom Gemini key.',
          }),
    });
  });

  app.get('/api/gemini/models', async (req: Request, res: Response) => {
    try {
      const ai = getGeminiClient(req);
      const discovered = await listGeminiModelsForKey(ai);
      res.json({ models: discovered });
    } catch (err) {
      const { status, message } = extractGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/gemini/test', async (req: Request, res: Response) => {
    const started = Date.now();
    const model = String(req.body?.model || DEFAULT_GEMINI_MODEL).trim();
    try {
      const ai = getGeminiClient(req, req.body?.apiKey);
      const level = resolveGeminiThinkingLevel(model, 'fast');
      const config = level ? { thinkingConfig: { thinkingLevel: level } } : undefined;
      const response = await withTransientRetry(() =>
        ai.models.generateContent({
          model,
          contents: 'Reply with OK',
          config,
        })
      );
      const text = response.text || '';
      res.json({
        ok: true,
        latencyMs: Date.now() - started,
        sample: text.slice(0, 60) || 'OK',
      });
    } catch (err) {
      const { status, message } = extractGeminiError(err);
      res.status(status).json({
        ok: false,
        latencyMs: Date.now() - started,
        error: message,
      });
    }
  });

  app.post('/api/gemini/generate', async (req: Request, res: Response) => {
    try {
      const ai = getGeminiClient(req, req.body?.apiKey);
      const model = String(req.body?.model || DEFAULT_GEMINI_MODEL).trim();
      const messages = Array.isArray(req.body?.messages)
        ? (req.body.messages as IncomingMessage[])
        : [];
      if (messages.length === 0) {
        res.status(400).json({ error: 'At least one message is required.' });
        return;
      }

      const systemInstruction =
        typeof req.body?.systemInstruction === 'string'
          ? req.body.systemInstruction
          : undefined;
      const gemma = isGemmaModel(model);
      const powerLevel = normalizePowerLevel(req.body?.powerLevel);

      const response = await withTransientRetry(() =>
        ai.models.generateContent({
          model,
          contents: buildGeminiContents(messages, gemma ? systemInstruction : undefined),
          config: buildGeminiConfig({
            model,
            systemInstruction,
            thinkingLevel: req.body?.thinkingLevel,
            powerLevel,
          }),
        })
      );

      res.json({
        text: response.text || '',
        usage: {
          promptTokens: response.usageMetadata?.promptTokenCount,
          completionTokens: response.usageMetadata?.candidatesTokenCount,
        },
      });
    } catch (err) {
      const { status, message } = extractGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/gemini/stream', async (req: Request, res: Response) => {
    let clientClosed = false;
    let heartbeat: ReturnType<typeof setInterval> | null = null;
    const upstreamAbort = new AbortController();
    const stopHeartbeat = () => {
      if (heartbeat) {
        clearInterval(heartbeat);
        heartbeat = null;
      }
    };
    res.on('close', () => {
      if (!res.writableEnded) {
        clientClosed = true;
        upstreamAbort.abort();
      }
      stopHeartbeat();
    });

    try {
      const ai = getGeminiClient(req, req.body?.apiKey);
      const model = String(req.body?.model || DEFAULT_GEMINI_MODEL).trim();
      const messages = Array.isArray(req.body?.messages)
        ? (req.body.messages as IncomingMessage[])
        : [];
      if (messages.length === 0) {
        res.status(400).json({ error: 'At least one message is required.' });
        return;
      }

      const systemInstruction =
        typeof req.body?.systemInstruction === 'string'
          ? req.body.systemInstruction
          : undefined;
      const gemma = isGemmaModel(model);
      const powerLevel = normalizePowerLevel(req.body?.powerLevel);

      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();

      res.write(
        `data: ${JSON.stringify({ status: 'connecting', phase: 'connecting', provider: 'gemini', model, powerLevel })}\n\n`
      );
      heartbeat = setInterval(() => {
        if (!clientClosed && !res.writableEnded) {
          res.write(': ping\n\n');
        }
      }, 5000);

      const stream = await withTransientRetry(
        () =>
          ai.models.generateContentStream({
            model,
            contents: buildGeminiContents(messages, gemma ? systemInstruction : undefined),
            config: buildGeminiConfig({
              model,
              systemInstruction,
              thinkingLevel: req.body?.thinkingLevel,
              powerLevel,
              abortSignal: upstreamAbort.signal,
            }),
          }),
        () => clientClosed
      );

      if (clientClosed) return;
      res.write(
        `data: ${JSON.stringify({ status: 'thinking', phase: 'thinking', provider: 'gemini', model, powerLevel, thoughtChars: 0 })}\n\n`
      );

      let totalTextChars = 0;
      let totalThoughtChars = 0;
      let lastThoughtEmitAt = 0;
      let emittedStreamingPhase = false;
      let lastFinishReason: string | undefined;

      for await (const chunk of stream) {
        if (clientClosed) break;
        const { textDelta, thoughtCharsDelta, finishReason } = extractGeminiChunkDetails(chunk);
        if (finishReason) lastFinishReason = finishReason;

        if (thoughtCharsDelta > 0) {
          totalThoughtChars += thoughtCharsDelta;
          const now = Date.now();
          if (now - lastThoughtEmitAt >= 180) {
            lastThoughtEmitAt = now;
            res.write(
              `data: ${JSON.stringify({ status: 'thinking', phase: 'thinking', provider: 'gemini', model, powerLevel, thoughtChars: totalThoughtChars })}\n\n`
            );
          }
        }

        if (textDelta) {
          if (!emittedStreamingPhase) {
            emittedStreamingPhase = true;
            res.write(
              `data: ${JSON.stringify({ status: 'streaming', phase: 'streaming', provider: 'gemini', model, powerLevel })}\n\n`
            );
          }
          totalTextChars += textDelta.length;
          res.write(`data: ${JSON.stringify({ delta: textDelta })}\n\n`);
        }
      }

      if (!clientClosed) {
        if (totalTextChars === 0) {
          res.write(
            `data: ${JSON.stringify({ error: formatEmptyGeminiError(model, lastFinishReason) })}\n\n`
          );
        }
        res.write('data: [DONE]\n\n');
        res.end();
      }
    } catch (err) {
      if (clientClosed) return;
      const { status, message } = extractGeminiError(err);
      if (!res.headersSent) {
        res.status(status).json({ error: message });
      } else if (!clientClosed) {
        res.write(`data: ${JSON.stringify({ error: message, httpStatus: status })}\n\n`);
        res.end();
      }
    } finally {
      stopHeartbeat();
    }
  });

  // -------------------------------------------------------------------------
  // Unified Multi-Provider Backend Proxy (/api/ai/*)
  // Supports Official Providers, Preconfigured Gateways (Radox AI, DeepSeek,
  // OpenRouter, Together, Fireworks, Groq, etc.), and Custom Endpoints
  // -------------------------------------------------------------------------

  app.post('/api/ai/validate', async (req: Request, res: Response) => {
    const resolved = resolveEndpointConfig(req.body?.provider, req.body?.connectionConfig);
    if (!resolved.config) {
      res.status(400).json({
        valid: false,
        error: resolved.error || 'Invalid provider configuration.',
        rateLimitInfo: { keyStatus: 'invalid' },
      });
      return;
    }

    const ep = resolved.config;
    const provider = ep.provider;
    const apiKey = resolveProviderApiKey(provider, req, req.body?.apiKey, ep.isOfficialGeminiSdk);

    try {
      if (ep.isOfficialGeminiSdk) {
        const { apiKey: resolvedKey, usingCustomKey } = resolveGeminiApiKey(
          req,
          typeof req.body?.apiKey === 'string' ? req.body.apiKey : undefined
        );
        if (!resolvedKey) {
          res.status(503).json({
            valid: false,
            error:
              'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets or enter a custom Gemini key.',
            rateLimitInfo: { keyStatus: 'invalid' },
          });
          return;
        }
        const ai = getGeminiClient(req, usingCustomKey ? resolvedKey : undefined);
        await listGeminiModelsForKey(ai);
        res.json({
          valid: true,
          rateLimitInfo: {
            keyStatus: 'valid',
            usageSummary: usingCustomKey
              ? 'Custom Gemini key verified (session-scoped, server-routed)'
              : 'Server-managed GEMINI_API_KEY active & verified',
          },
        });
        return;
      }

      if (!apiKey) {
        res.status(400).json({
          valid: false,
          error: `An API key is required for ${provider}.`,
          rateLimitInfo: { keyStatus: 'invalid' },
        });
        return;
      }

      if (provider === 'openrouter' && ep.baseUrl === 'https://openrouter.ai/api/v1') {
        const upstream = await fetch('https://openrouter.ai/api/v1/auth/key', {
          method: 'GET',
          headers: buildDynamicUpstreamHeaders(req, ep, apiKey),
        });
        const body = await upstream.json().catch(() => ({}));
        if (!upstream.ok) {
          res.status(upstream.status).json({
            valid: false,
            error: parseUpstreamError(body, '', upstream.status, 'OpenRouter'),
            rateLimitInfo: { keyStatus: 'invalid' },
          });
          return;
        }
        const keyData = body?.data;
        res.json({
          valid: true,
          rateLimitInfo: {
            keyStatus: 'valid',
            usageSummary:
              keyData?.limit !== undefined && keyData?.limit !== null
                ? `Usage: $${Number(keyData.usage || 0).toFixed(4)} / Limit: $${Number(keyData.limit).toFixed(2)}`
                : keyData?.is_free_tier
                  ? `Free tier key · Usage: $${Number(keyData.usage || 0).toFixed(4)}`
                  : `Usage recorded: $${Number(keyData?.usage || 0).toFixed(4)}`,
            remainingRequests:
              keyData?.limit_remaining !== undefined && keyData?.limit_remaining !== null
                ? `$${Number(keyData.limit_remaining).toFixed(4)} remaining`
                : undefined,
          },
        });
        return;
      }

      const validateUrl = joinEndpointUrl(ep.baseUrl, ep.modelsEndpoint);
      const upstream = await fetch(validateUrl, {
        method: 'GET',
        headers: buildDynamicUpstreamHeaders(req, ep, apiKey),
      });
      const rawText = await upstream.text();
      let data: unknown = {};
      try {
        data = JSON.parse(rawText);
      } catch {
        data = {};
      }

      if (!upstream.ok) {
        res.status(upstream.status).json({
          valid: false,
          error: parseUpstreamError(data, rawText, upstream.status, provider),
          rateLimitInfo: { keyStatus: 'invalid' },
        });
        return;
      }

      const rateLimitInfo =
        ep.compatibilityType === 'anthropic_compatible'
          ? extractAnthropicRateLimits(upstream.headers)
          : extractOpenAIRateLimits(upstream.headers);

      res.json({
        valid: true,
        rateLimitInfo: rateLimitInfo || {
          keyStatus: 'valid',
          usageSummary: `Connection verified via ${ep.baseUrl}`,
        },
      });
    } catch (err) {
      if (ep.isOfficialGeminiSdk) {
        const { status, message } = extractGeminiError(err);
        res.status(status).json({ valid: false, error: message });
        return;
      }
      res.status(502).json({
        valid: false,
        error: err instanceof Error ? err.message : `Failed to reach ${provider}.`,
      });
    }
  });

  app.post('/api/ai/models', async (req: Request, res: Response) => {
    const resolved = resolveEndpointConfig(req.body?.provider, req.body?.connectionConfig);
    if (!resolved.config) {
      res.status(400).json({ error: resolved.error || 'Invalid provider configuration.' });
      return;
    }

    const ep = resolved.config;
    const provider = ep.provider;
    const apiKey = resolveProviderApiKey(provider, req, req.body?.apiKey, ep.isOfficialGeminiSdk);

    try {
      if (ep.isOfficialGeminiSdk) {
        const ai = getGeminiClient(
          req,
          typeof req.body?.apiKey === 'string' ? req.body.apiKey : undefined
        );
        const models = await listGeminiModelsForKey(ai);
        res.json({ models });
        return;
      }

      if (!apiKey) {
        res.status(400).json({ error: `API key is required to load ${provider} models.` });
        return;
      }

      const modelsUrl = joinEndpointUrl(ep.baseUrl, ep.modelsEndpoint);
      const upstream = await fetch(modelsUrl, {
        method: 'GET',
        headers: buildDynamicUpstreamHeaders(req, ep, apiKey),
      });
      const rawText = await upstream.text();
      let data: unknown = {};
      try {
        data = JSON.parse(rawText);
      } catch {
        data = {};
      }

      if (!upstream.ok) {
        res.status(upstream.status).json({
          error: parseUpstreamError(data, rawText, upstream.status, provider),
        });
        return;
      }

      const list = parseDiscoveredModels(provider, ep.compatibilityType, data);
      res.json({ models: list });
    } catch (err) {
      if (ep.isOfficialGeminiSdk) {
        const { status, message } = extractGeminiError(err);
        res.status(status).json({ error: message });
        return;
      }
      res.status(502).json({
        error: err instanceof Error ? err.message : `Failed to load ${provider} models.`,
      });
    }
  });

  app.post('/api/ai/test', async (req: Request, res: Response) => {
    const started = Date.now();
    const resolved = resolveEndpointConfig(req.body?.provider, req.body?.connectionConfig);
    if (!resolved.config) {
      res.status(400).json({
        ok: false,
        latencyMs: Date.now() - started,
        error: resolved.error || 'Invalid provider configuration.',
      });
      return;
    }

    const ep = resolved.config;
    const provider = ep.provider;
    const apiKey = resolveProviderApiKey(provider, req, req.body?.apiKey, ep.isOfficialGeminiSdk);
    const model = String(req.body?.model || '').trim();

    try {
      if (ep.isOfficialGeminiSdk) {
        const chosenModel = model || DEFAULT_GEMINI_MODEL;
        const ai = getGeminiClient(
          req,
          typeof req.body?.apiKey === 'string' ? req.body.apiKey : undefined
        );
        const level = resolveGeminiThinkingLevel(chosenModel, 'fast');
        const config = level ? { thinkingConfig: { thinkingLevel: level } } : undefined;
        const response = await withTransientRetry(() =>
          ai.models.generateContent({
            model: chosenModel,
            contents: 'Reply with OK',
            config,
          })
        );
        res.json({
          ok: true,
          latencyMs: Date.now() - started,
          sample: (response.text || '').slice(0, 60) || 'OK',
        });
        return;
      }

      if (!apiKey || !model) {
        res.status(400).json({
          ok: false,
          latencyMs: Date.now() - started,
          error: `Both API key and model are required to test ${provider}.`,
        });
        return;
      }

      const headers = buildDynamicUpstreamHeaders(req, ep, apiKey);

      if (ep.compatibilityType === 'gemini_compatible') {
        const chatPath = ep.chatEndpoint.replace('{model}', encodeURIComponent(model));
        const url = joinEndpointUrl(ep.baseUrl, chatPath);
        const upstream = await fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: 'Reply with OK' }] }],
          }),
        });
        const rawText = await upstream.text();
        let data: Record<string, unknown> = {};
        try {
          data = JSON.parse(rawText);
        } catch {
          data = {};
        }
        if (!upstream.ok) {
          res.status(upstream.status).json({
            ok: false,
            latencyMs: Date.now() - started,
            error: parseUpstreamError(data, rawText, upstream.status, provider),
          });
          return;
        }
        const sample =
          (data as { candidates?: { content?: { parts?: { text?: string }[] } }[] })
            ?.candidates?.[0]?.content?.parts?.[0]?.text || 'OK';
        res.json({
          ok: true,
          latencyMs: Date.now() - started,
          sample: String(sample).slice(0, 60),
        });
        return;
      }

      if (ep.compatibilityType === 'anthropic_compatible') {
        const url = joinEndpointUrl(ep.baseUrl, ep.chatEndpoint);
        const upstream = await fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model,
            max_tokens: 16,
            messages: [{ role: 'user', content: 'Reply with OK' }],
          }),
        });
        const rawText = await upstream.text();
        let data: { content?: { text?: string }[] } = {};
        try {
          data = JSON.parse(rawText);
        } catch {
          data = {};
        }
        const rateLimitInfo = extractAnthropicRateLimits(upstream.headers);
        if (!upstream.ok) {
          res.status(upstream.status).json({
            ok: false,
            latencyMs: Date.now() - started,
            error: parseUpstreamError(data, rawText, upstream.status, provider),
            rateLimitInfo,
          });
          return;
        }
        res.json({
          ok: true,
          latencyMs: Date.now() - started,
          sample: String(data?.content?.[0]?.text || 'OK').slice(0, 60),
          rateLimitInfo,
        });
        return;
      }

      if (ep.compatibilityType === 'custom_http') {
        const url = joinEndpointUrl(ep.baseUrl, ep.chatEndpoint);
        const upstream = await fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model,
            messages: [{ role: 'user', content: 'Reply with OK' }],
            stream: false,
          }),
        });
        const rawText = await upstream.text();
        let data: {
          text?: string;
          output_text?: string;
          response?: string;
          choices?: { message?: { content?: string } }[];
          content?: { text?: string }[];
        } = {};
        try {
          data = JSON.parse(rawText);
        } catch {
          data = {};
        }
        if (!upstream.ok) {
          res.status(upstream.status).json({
            ok: false,
            latencyMs: Date.now() - started,
            error: parseUpstreamError(data, rawText, upstream.status, provider),
          });
          return;
        }
        const sample =
          data.text ||
          data.output_text ||
          data.response ||
          data.choices?.[0]?.message?.content ||
          data.content?.[0]?.text ||
          'OK';
        res.json({
          ok: true,
          latencyMs: Date.now() - started,
          sample: String(sample).slice(0, 60),
        });
        return;
      }

      // openai_compatible (OpenAI, Radox AI, DeepSeek, OpenRouter, Together, Fireworks, Groq, etc.)
      const payload: Record<string, unknown> = {
        model,
        messages: [{ role: 'user', content: 'Reply with OK' }],
      };
      if (provider === 'openai' && isOpenAIReasoningOrGpt5(model)) {
        payload.max_completion_tokens = 32;
      } else {
        payload.max_tokens = 24;
      }
      const chatUrl = joinEndpointUrl(ep.baseUrl, ep.chatEndpoint);
      const upstream = await fetch(chatUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      const rawText = await upstream.text();
      let data: { choices?: { message?: { content?: string } }[] } = {};
      try {
        data = JSON.parse(rawText);
      } catch {
        data = {};
      }
      const rateLimitInfo = extractOpenAIRateLimits(upstream.headers);
      if (!upstream.ok) {
        res.status(upstream.status).json({
          ok: false,
          latencyMs: Date.now() - started,
          error: parseUpstreamError(data, rawText, upstream.status, provider),
          rateLimitInfo,
        });
        return;
      }
      res.json({
        ok: true,
        latencyMs: Date.now() - started,
        sample: String(data?.choices?.[0]?.message?.content || 'OK').slice(0, 60),
        rateLimitInfo,
      });
    } catch (err) {
      if (ep.isOfficialGeminiSdk) {
        const { status, message } = extractGeminiError(err);
        res.status(status).json({
          ok: false,
          latencyMs: Date.now() - started,
          error: message,
        });
        return;
      }
      res.status(502).json({
        ok: false,
        latencyMs: Date.now() - started,
        error: err instanceof Error ? err.message : 'Provider test request failed.',
      });
    }
  });

  app.post('/api/ai/generate', async (req: Request, res: Response) => {
    const resolved = resolveEndpointConfig(req.body?.provider, req.body?.connectionConfig);
    if (!resolved.config) {
      res.status(400).json({ error: resolved.error || 'Invalid provider configuration.' });
      return;
    }

    const ep = resolved.config;
    const provider = ep.provider;
    const apiKey = resolveProviderApiKey(provider, req, req.body?.apiKey, ep.isOfficialGeminiSdk);
    const model = String(req.body?.model || (ep.isOfficialGeminiSdk ? DEFAULT_GEMINI_MODEL : '')).trim();
    const powerLevel = normalizePowerLevel(req.body?.powerLevel);
    const systemInstruction =
      typeof req.body?.systemInstruction === 'string' ? req.body.systemInstruction : '';
    const messages = Array.isArray(req.body?.messages)
      ? (req.body.messages as IncomingMessage[])
      : [];

    if (messages.length === 0) {
      res.status(400).json({ error: 'At least one message is required.' });
      return;
    }

    try {
      if (ep.isOfficialGeminiSdk) {
        const ai = getGeminiClient(
          req,
          typeof req.body?.apiKey === 'string' ? req.body.apiKey : undefined
        );
        const gemma = isGemmaModel(model);
        const response = await withTransientRetry(() =>
          ai.models.generateContent({
            model,
            contents: buildGeminiContents(messages, gemma ? systemInstruction : undefined),
            config: buildGeminiConfig({
              model,
              systemInstruction,
              thinkingLevel: req.body?.thinkingLevel,
              powerLevel,
              temperature: req.body?.temperature,
              maxTokens: req.body?.maxTokens,
            }),
          })
        );
        res.json({
          text: response.text || '',
          usage: {
            promptTokens: response.usageMetadata?.promptTokenCount,
            completionTokens: response.usageMetadata?.candidatesTokenCount,
          },
        });
        return;
      }

      if (!apiKey || !model) {
        res.status(400).json({ error: `API key and model are required for ${provider}.` });
        return;
      }

      const headers = buildDynamicUpstreamHeaders(req, ep, apiKey);

      if (ep.compatibilityType === 'gemini_compatible') {
        const chatPath = ep.chatEndpoint.replace('{model}', encodeURIComponent(model));
        const url = joinEndpointUrl(ep.baseUrl, chatPath);
        const upstream = await fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            ...(systemInstruction.trim()
              ? { systemInstruction: { parts: [{ text: systemInstruction }] } }
              : {}),
            contents: buildGeminiContents(messages),
          }),
        });
        const rawText = await upstream.text();
        let data: {
          candidates?: { content?: { parts?: { text?: string }[] } }[];
          usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
        } = {};
        try {
          data = JSON.parse(rawText);
        } catch {
          data = {};
        }
        if (!upstream.ok) {
          res.status(upstream.status).json({
            error: parseUpstreamError(data, rawText, upstream.status, provider),
          });
          return;
        }
        const text = (data?.candidates?.[0]?.content?.parts || [])
          .map((p) => p.text || '')
          .join('');
        res.json({
          text,
          usage: {
            promptTokens: data?.usageMetadata?.promptTokenCount,
            completionTokens: data?.usageMetadata?.candidatesTokenCount,
          },
        });
        return;
      }

      if (ep.compatibilityType === 'anthropic_compatible') {
        const url = joinEndpointUrl(ep.baseUrl, ep.chatEndpoint);
        const customTemp =
          typeof req.body?.temperature === 'number' &&
          Number.isFinite(req.body.temperature) &&
          req.body.temperature >= 0 &&
          req.body.temperature <= 1
            ? req.body.temperature
            : undefined;
        const customMaxTokens =
          typeof req.body?.maxTokens === 'number' &&
          Number.isFinite(req.body.maxTokens) &&
          req.body.maxTokens >= 256
            ? Math.min(64000, Math.floor(req.body.maxTokens))
            : undefined;
        const upstream = await fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model,
            max_tokens: customMaxTokens ?? getAnthropicMaxTokens(model, powerLevel),
            ...(typeof customTemp === 'number' ? { temperature: customTemp } : {}),
            ...(systemInstruction.trim() ? { system: systemInstruction } : {}),
            messages,
          }),
        });
        const rawText = await upstream.text();
        let data: {
          content?: { type: string; text: string }[];
          usage?: { input_tokens?: number; output_tokens?: number };
        } = {};
        try {
          data = JSON.parse(rawText);
        } catch {
          data = {};
        }
        const rateLimitInfo = extractAnthropicRateLimits(upstream.headers);
        if (!upstream.ok) {
          res.status(upstream.status).json({
            error: parseUpstreamError(data, rawText, upstream.status, provider),
            rateLimitInfo,
          });
          return;
        }
        const text = (data?.content || [])
          .filter((c) => c.type === 'text')
          .map((c) => c.text)
          .join('');
        res.json({
          text,
          usage: {
            promptTokens: data?.usage?.input_tokens,
            completionTokens: data?.usage?.output_tokens,
          },
          rateLimitInfo,
        });
        return;
      }

      if (ep.compatibilityType === 'custom_http') {
        const url = joinEndpointUrl(ep.baseUrl, ep.chatEndpoint);
        const upstream = await fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model,
            system: systemInstruction,
            systemInstruction,
            messages,
            stream: false,
          }),
        });
        const rawText = await upstream.text();
        let data: {
          text?: string;
          output_text?: string;
          response?: string;
          choices?: { message?: { content?: string } }[];
          content?: { text?: string }[];
          usage?: { prompt_tokens?: number; completion_tokens?: number };
        } = {};
        try {
          data = JSON.parse(rawText);
        } catch {
          data = {};
        }
        if (!upstream.ok) {
          res.status(upstream.status).json({
            error: parseUpstreamError(data, rawText, upstream.status, provider),
          });
          return;
        }
        const text =
          data.text ||
          data.output_text ||
          data.response ||
          data.choices?.[0]?.message?.content ||
          data.content?.[0]?.text ||
          '';
        res.json({
          text,
          usage: {
            promptTokens: data?.usage?.prompt_tokens,
            completionTokens: data?.usage?.completion_tokens,
          },
        });
        return;
      }

      // openai_compatible (OpenAI + Radox AI + DeepSeek + OpenRouter + Together + Fireworks + Groq + Custom)
      const chatUrl = joinEndpointUrl(ep.baseUrl, ep.chatEndpoint);
      const isOfficialOpenAI = provider === 'openai' && ep.baseUrl.includes('api.openai.com');
      const buildGatewayBody = (includeMaxTokens: boolean): Record<string, unknown> => {
        if (isOfficialOpenAI) {
          return buildOpenAIChatBody({
            model,
            systemInstruction,
            messages,
            powerLevel,
            temperature: req.body?.temperature,
            maxTokens: req.body?.maxTokens,
            stream: false,
          });
        }
        const payload: Record<string, unknown> = {
          model,
          messages: [
            ...(systemInstruction.trim() ? [{ role: 'system', content: systemInstruction }] : []),
            ...messages,
          ],
        };
        if (
          typeof req.body?.temperature === 'number' &&
          Number.isFinite(req.body.temperature) &&
          req.body.temperature >= 0 &&
          req.body.temperature <= 2
        ) {
          payload.temperature = req.body.temperature;
        }
        if (includeMaxTokens) {
          if (
            typeof req.body?.maxTokens === 'number' &&
            Number.isFinite(req.body.maxTokens) &&
            req.body.maxTokens >= 256
          ) {
            payload.max_tokens = Math.min(65536, Math.floor(req.body.maxTokens));
          } else if (powerLevel === 'fast') payload.max_tokens = 4096;
          else if (powerLevel === 'balanced') payload.max_tokens = 8192;
          else if (powerLevel === 'high') payload.max_tokens = 16384;
        }
        return payload;
      };

      let upstream = await fetch(chatUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(buildGatewayBody(true)),
      });
      let rawText = await upstream.text();
      if (!upstream.ok && upstream.status === 400 && /max_tokens/i.test(rawText) && !isOfficialOpenAI) {
        upstream = await fetch(chatUrl, {
          method: 'POST',
          headers,
          body: JSON.stringify(buildGatewayBody(false)),
        });
        rawText = await upstream.text();
      }
      let data: {
        choices?: { message?: { content?: string } }[];
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      } = {};
      try {
        data = JSON.parse(rawText);
      } catch {
        data = {};
      }
      const rateLimitInfo = extractOpenAIRateLimits(upstream.headers);
      if (!upstream.ok) {
        res.status(upstream.status).json({
          error: parseUpstreamError(data, rawText, upstream.status, provider),
          rateLimitInfo,
        });
        return;
      }
      res.json({
        text: data?.choices?.[0]?.message?.content || '',
        usage: {
          promptTokens: data?.usage?.prompt_tokens,
          completionTokens: data?.usage?.completion_tokens,
        },
        rateLimitInfo,
      });
    } catch (err) {
      if (ep.isOfficialGeminiSdk) {
        const { status, message } = extractGeminiError(err);
        res.status(status).json({ error: message });
        return;
      }
      res.status(502).json({
        error: err instanceof Error ? err.message : `${provider} generation failed.`,
      });
    }
  });

  app.post('/api/ai/stream', async (req: Request, res: Response) => {
    const resolved = resolveEndpointConfig(req.body?.provider, req.body?.connectionConfig);
    if (!resolved.config) {
      res.status(400).json({ error: resolved.error || 'Invalid provider configuration.' });
      return;
    }

    const ep = resolved.config;
    const provider = ep.provider;
    const apiKey = resolveProviderApiKey(provider, req, req.body?.apiKey, ep.isOfficialGeminiSdk);
    const model = String(req.body?.model || (ep.isOfficialGeminiSdk ? DEFAULT_GEMINI_MODEL : '')).trim();
    const powerLevel = normalizePowerLevel(req.body?.powerLevel);
    const systemInstruction =
      typeof req.body?.systemInstruction === 'string' ? req.body.systemInstruction : '';
    const messages = Array.isArray(req.body?.messages)
      ? (req.body.messages as IncomingMessage[])
      : [];

    if (messages.length === 0) {
      res.status(400).json({ error: 'At least one message is required.' });
      return;
    }

    let clientClosed = false;
    let heartbeat: ReturnType<typeof setInterval> | null = null;
    const stopHeartbeat = () => {
      if (heartbeat) {
        clearInterval(heartbeat);
        heartbeat = null;
      }
    };
    const upstreamAbort = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        clientClosed = true;
        upstreamAbort.abort();
      }
      stopHeartbeat();
    });

    const beginSse = () => {
      if (!res.headersSent) {
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.setHeader('X-Accel-Buffering', 'no');
        res.flushHeaders?.();
      }
      res.write(
        `data: ${JSON.stringify({ status: 'connecting', phase: 'connecting', provider, model, powerLevel })}\n\n`
      );
      if (!heartbeat) {
        heartbeat = setInterval(() => {
          if (!clientClosed && !res.writableEnded) {
            res.write(': ping\n\n');
          }
        }, 5000);
      }
    };

    try {
      if (ep.isOfficialGeminiSdk) {
        const ai = getGeminiClient(
          req,
          typeof req.body?.apiKey === 'string' ? req.body.apiKey : undefined
        );
        const gemma = isGemmaModel(model);

        beginSse();

        const stream = await withTransientRetry(
          () =>
            ai.models.generateContentStream({
              model,
              contents: buildGeminiContents(messages, gemma ? systemInstruction : undefined),
              config: buildGeminiConfig({
                model,
                systemInstruction,
                thinkingLevel: req.body?.thinkingLevel,
                powerLevel,
                temperature: req.body?.temperature,
                maxTokens: req.body?.maxTokens,
                abortSignal: upstreamAbort.signal,
              }),
            }),
          () => clientClosed
        );

        if (clientClosed) return;
        res.write(
          `data: ${JSON.stringify({ status: 'thinking', phase: 'thinking', provider, model, powerLevel, thoughtChars: 0 })}\n\n`
        );

        let totalTextChars = 0;
        let totalThoughtChars = 0;
        let lastThoughtEmitAt = 0;
        let emittedStreamingPhase = false;
        let lastFinishReason: string | undefined;

        for await (const chunk of stream) {
          if (clientClosed) break;
          const { textDelta, thoughtCharsDelta, finishReason } = extractGeminiChunkDetails(chunk);
          if (finishReason) lastFinishReason = finishReason;

          if (thoughtCharsDelta > 0) {
            totalThoughtChars += thoughtCharsDelta;
            const now = Date.now();
            if (now - lastThoughtEmitAt >= 180) {
              lastThoughtEmitAt = now;
              res.write(
                `data: ${JSON.stringify({ status: 'thinking', phase: 'thinking', provider, model, powerLevel, thoughtChars: totalThoughtChars })}\n\n`
              );
            }
          }

          if (textDelta) {
            if (!emittedStreamingPhase) {
              emittedStreamingPhase = true;
              res.write(
                `data: ${JSON.stringify({ status: 'streaming', phase: 'streaming', provider, model, powerLevel })}\n\n`
              );
            }
            totalTextChars += textDelta.length;
            res.write(`data: ${JSON.stringify({ delta: textDelta })}\n\n`);
          }
        }

        if (!clientClosed) {
          if (totalTextChars === 0) {
            res.write(
              `data: ${JSON.stringify({ error: formatEmptyGeminiError(model, lastFinishReason) })}\n\n`
            );
          }
          res.write('data: [DONE]\n\n');
          res.end();
        }
        return;
      }

      if (!apiKey || !model) {
        res.status(400).json({ error: `API key and model are required for ${provider}.` });
        return;
      }

      const headers = buildDynamicUpstreamHeaders(req, ep, apiKey);
      let upstreamUrl = '';
      let upstreamBody: Record<string, unknown> = {};
      const isOfficialOpenAI =
        ep.compatibilityType === 'openai_compatible' &&
        provider === 'openai' &&
        ep.baseUrl.includes('api.openai.com');

      if (ep.compatibilityType === 'gemini_compatible') {
        const streamPath = ep.chatEndpoint
          .replace('{model}', encodeURIComponent(model))
          .replace(':generateContent', ':streamGenerateContent');
        const baseJoin = joinEndpointUrl(ep.baseUrl, streamPath);
        upstreamUrl = baseJoin.includes('?') ? `${baseJoin}&alt=sse` : `${baseJoin}?alt=sse`;
        upstreamBody = {
          ...(systemInstruction.trim()
            ? { systemInstruction: { parts: [{ text: systemInstruction }] } }
            : {}),
          contents: buildGeminiContents(messages),
        };
      } else if (ep.compatibilityType === 'anthropic_compatible') {
        upstreamUrl = joinEndpointUrl(ep.baseUrl, ep.chatEndpoint);
        const customTemp =
          typeof req.body?.temperature === 'number' &&
          Number.isFinite(req.body.temperature) &&
          req.body.temperature >= 0 &&
          req.body.temperature <= 1
            ? req.body.temperature
            : undefined;
        const customMaxTokens =
          typeof req.body?.maxTokens === 'number' &&
          Number.isFinite(req.body.maxTokens) &&
          req.body.maxTokens >= 256
            ? Math.min(64000, Math.floor(req.body.maxTokens))
            : undefined;
        upstreamBody = {
          model,
          max_tokens: customMaxTokens ?? getAnthropicMaxTokens(model, powerLevel),
          ...(typeof customTemp === 'number' ? { temperature: customTemp } : {}),
          stream: true,
          ...(systemInstruction.trim() ? { system: systemInstruction } : {}),
          messages,
        };
      } else if (ep.compatibilityType === 'custom_http') {
        upstreamUrl = joinEndpointUrl(ep.baseUrl, ep.chatEndpoint);
        upstreamBody = {
          model,
          system: systemInstruction,
          systemInstruction,
          messages,
          stream: true,
        };
      } else {
        upstreamUrl = joinEndpointUrl(ep.baseUrl, ep.chatEndpoint);
        if (isOfficialOpenAI) {
          upstreamBody = buildOpenAIChatBody({
            model,
            systemInstruction,
            messages,
            powerLevel,
            temperature: req.body?.temperature,
            maxTokens: req.body?.maxTokens,
            stream: true,
          });
        } else {
          const validCustomTokens =
            typeof req.body?.maxTokens === 'number' &&
            Number.isFinite(req.body.maxTokens) &&
            req.body.maxTokens >= 256
              ? Math.min(65536, Math.floor(req.body.maxTokens))
              : undefined;
          const validTemp =
            typeof req.body?.temperature === 'number' &&
            Number.isFinite(req.body.temperature) &&
            req.body.temperature >= 0 &&
            req.body.temperature <= 2
              ? req.body.temperature
              : undefined;
          upstreamBody = {
            model,
            stream: true,
            messages: [
              ...(systemInstruction.trim() ? [{ role: 'system', content: systemInstruction }] : []),
              ...messages,
            ],
            ...(typeof validTemp === 'number' ? { temperature: validTemp } : {}),
            ...(validCustomTokens
              ? { max_tokens: validCustomTokens }
              : powerLevel === 'fast'
                ? { max_tokens: 4096 }
                : powerLevel === 'balanced'
                  ? { max_tokens: 8192 }
                  : powerLevel === 'high'
                    ? { max_tokens: 16384 }
                    : {}),
          };
        }
      }

      // Open SSE immediately so high-latency reasoning models never time out waiting for TTFB
      beginSse();
      res.write(
        `data: ${JSON.stringify({ status: 'thinking', phase: 'thinking', provider, model, powerLevel, thoughtChars: 0 })}\n\n`
      );

      let upstream = await fetch(upstreamUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(upstreamBody),
        signal: upstreamAbort.signal,
      });

      // Automatic 400 retry fallback for OpenAI-compatible gateways that reject max_tokens / reasoning_effort
      if (!upstream.ok && upstream.status === 400 && ep.compatibilityType === 'openai_compatible') {
        const previewErrText = await upstream.text().catch(() => '');
        if (/max_tokens|max_completion_tokens|reasoning_effort|unsupported_parameter/i.test(previewErrText)) {
          const fallbackBody: Record<string, unknown> = {
            model,
            stream: true,
            messages: upstreamBody.messages,
          };
          upstream = await fetch(upstreamUrl, {
            method: 'POST',
            headers,
            body: JSON.stringify(fallbackBody),
            signal: upstreamAbort.signal,
          });
        } else {
          let errBody: unknown = {};
          try {
            errBody = JSON.parse(previewErrText);
          } catch {
            errBody = {};
          }
          const rateLimitInfo = extractOpenAIRateLimits(upstream.headers);
          if (!clientClosed) {
            res.write(
              `data: ${JSON.stringify({
                error: parseUpstreamError(errBody, previewErrText, upstream.status, provider),
                httpStatus: upstream.status,
                rateLimitInfo,
              })}\n\n`
            );
            res.end();
          }
          return;
        }
      }

      const rateLimitInfo =
        ep.compatibilityType === 'anthropic_compatible'
          ? extractAnthropicRateLimits(upstream.headers)
          : extractOpenAIRateLimits(upstream.headers);

      if (!upstream.ok || !upstream.body) {
        const rawText = await upstream.text().catch(() => '');
        let errBody: unknown = {};
        try {
          errBody = JSON.parse(rawText);
        } catch {
          errBody = {};
        }
        if (!clientClosed) {
          res.write(
            `data: ${JSON.stringify({
              error: parseUpstreamError(errBody, rawText, upstream.status || 502, provider),
              httpStatus: upstream.status || 502,
              rateLimitInfo,
            })}\n\n`
          );
          res.end();
        }
        return;
      }

      if (rateLimitInfo) {
        res.write(`data: ${JSON.stringify({ rateLimitInfo })}\n\n`);
      }

      const contentType = (upstream.headers.get('content-type') || '').toLowerCase();
      if (contentType.includes('application/json')) {
        const rawJson = await upstream.text();
        try {
          const parsed = JSON.parse(rawJson);
          const fullText =
            ep.compatibilityType === 'anthropic_compatible'
              ? (parsed?.content || []).map((c: { text?: string }) => c.text || '').join('')
              : ep.compatibilityType === 'gemini_compatible'
                ? (parsed?.candidates?.[0]?.content?.parts || [])
                    .filter((p: { thought?: boolean }) => !p.thought)
                    .map((p: { text?: string }) => p.text || '')
                    .join('')
                : parsed?.choices?.[0]?.message?.content ||
                  parsed?.text ||
                  parsed?.output_text ||
                  parsed?.response ||
                  '';
          if (fullText) {
            res.write(
              `data: ${JSON.stringify({ status: 'streaming', phase: 'streaming', provider, model, powerLevel })}\n\n`
            );
            res.write(`data: ${JSON.stringify({ delta: fullText })}\n\n`);
          }
        } catch {
          // Ignore malformed JSON
        }
        if (!clientClosed) {
          res.write('data: [DONE]\n\n');
          res.end();
        }
        return;
      }

      const reader = upstream.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let totalThoughtChars = 0;
      let lastThoughtEmitAt = 0;
      let emittedStreamingPhase = false;
      let totalDeltaChars = 0;

      const forwardUpstreamLine = (line: string) => {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) return;
        const payload = trimmed.slice(5).trim();
        if (!payload || payload === '[DONE]') return;
        try {
          const parsed = JSON.parse(payload);
          let delta = '';
          let thoughtDeltaLen = 0;

          if (ep.compatibilityType === 'anthropic_compatible') {
            if (parsed?.type === 'content_block_delta') {
              if (parsed?.delta?.type === 'thinking_delta') {
                thoughtDeltaLen = String(parsed?.delta?.thinking || '').length;
              } else {
                delta = parsed?.delta?.text || '';
              }
            }
          } else if (ep.compatibilityType === 'gemini_compatible') {
            const parts = parsed?.candidates?.[0]?.content?.parts || [];
            for (const p of parts as Array<{ text?: string; thought?: boolean }>) {
              if (!p?.text) continue;
              if (p.thought) thoughtDeltaLen += p.text.length;
              else delta += p.text;
            }
          } else if (ep.compatibilityType === 'custom_http') {
            delta =
              parsed?.delta?.content ??
              parsed?.delta ??
              parsed?.choices?.[0]?.delta?.content ??
              parsed?.text ??
              '';
          } else {
            const reasoningChunk =
              parsed?.choices?.[0]?.delta?.reasoning_content ??
              parsed?.choices?.[0]?.delta?.reasoning ??
              '';
            if (typeof reasoningChunk === 'string' && reasoningChunk.length > 0) {
              thoughtDeltaLen += reasoningChunk.length;
            }
            delta =
              parsed?.choices?.[0]?.delta?.content ??
              parsed?.choices?.[0]?.message?.content ??
              '';
          }

          if (thoughtDeltaLen > 0) {
            totalThoughtChars += thoughtDeltaLen;
            const now = Date.now();
            if (now - lastThoughtEmitAt >= 180) {
              lastThoughtEmitAt = now;
              res.write(
                `data: ${JSON.stringify({ status: 'thinking', phase: 'thinking', provider, model, powerLevel, thoughtChars: totalThoughtChars })}\n\n`
              );
            }
          }

          if (typeof delta === 'string' && delta.length > 0) {
            if (!emittedStreamingPhase) {
              emittedStreamingPhase = true;
              res.write(
                `data: ${JSON.stringify({ status: 'streaming', phase: 'streaming', provider, model, powerLevel })}\n\n`
              );
            }
            totalDeltaChars += delta.length;
            res.write(`data: ${JSON.stringify({ delta })}\n\n`);
          }
        } catch {
          // Skip partial upstream JSON line
        }
      };

      while (true) {
        if (clientClosed) break;
        const { value, done } = await reader.read();
        if (done) {
          buffer += decoder.decode();
          if (buffer.trim()) {
            for (const trailingLine of buffer.split('\n')) {
              forwardUpstreamLine(trailingLine);
            }
          }
          break;
        }
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        for (const line of lines) {
          forwardUpstreamLine(line);
        }
      }

      if (!clientClosed) {
        if (totalDeltaChars === 0) {
          res.write(
            `data: ${JSON.stringify({ error: `${model} returned an empty response (0 output characters). Try adjusting Model Power or retrying.` })}\n\n`
          );
        }
        res.write('data: [DONE]\n\n');
        res.end();
      }
    } catch (err) {
      if (clientClosed) return;
      const message = ep.isOfficialGeminiSdk
        ? extractGeminiError(err).message
        : err instanceof Error
          ? err.message
          : `${provider} streaming failed.`;
      const status = ep.isOfficialGeminiSdk ? extractGeminiError(err).status : 502;
      if (!res.headersSent) {
        res.status(status).json({ error: message });
      } else if (!clientClosed) {
        res.write(`data: ${JSON.stringify({ error: message, httpStatus: status })}\n\n`);
        res.end();
      }
    } finally {
      stopHeartbeat();
    }
  });

  // -------------------------------------------------------------------------
  // Account Integrations: Status, Google Drive config, GitHub OAuth & Proxy
  // -------------------------------------------------------------------------

  app.get('/api/integrations/status', (req: Request, res: Response) => {
    const driveMeta = readFirebaseAppletOAuthMeta();
    const { clientId, clientSecret } = getGitHubCredentials();
    const baseUrl = resolveRequestAppUrl(req);
    const missingSecrets: string[] = [];
    if (!clientId) missingSecrets.push('GITHUB_CLIENT_ID');
    if (!clientSecret) missingSecrets.push('GITHUB_CLIENT_SECRET');

    res.json({
      googleDrive: {
        configured: driveMeta.configured,
        clientId: driveMeta.clientId,
        scopes: [
          'https://www.googleapis.com/auth/drive.file',
          'https://www.googleapis.com/auth/drive.readonly',
        ],
      },
      github: {
        configured: Boolean(clientId && clientSecret),
        callbackUrls: [`${baseUrl}/api/oauth/github/callback`],
        missingSecrets,
      },
      chatgpt: {
        supported: false,
        reason:
          'OpenAI does not provide an official third-party OAuth delegation flow to consume a personal ChatGPT Plus/Pro consumer account quota inside external apps. Use an OpenAI Platform API key under Settings -> API Keys instead.',
      },
    });
  });

  app.get('/api/oauth/github/url', (req: Request, res: Response) => {
    const { clientId, clientSecret } = getGitHubCredentials();
    const baseUrl = resolveRequestAppUrl(req);
    const callbackUrl = `${baseUrl}/api/oauth/github/callback`;
    if (!clientId || !clientSecret) {
      res.status(503).json({
        error:
          'GitHub OAuth is not configured on this server. Add GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in Settings > Secrets.',
        callbackUrl,
        missingSecrets: [
          ...(!clientId ? ['GITHUB_CLIENT_ID'] : []),
          ...(!clientSecret ? ['GITHUB_CLIENT_SECRET'] : []),
        ],
      });
      return;
    }

    const state = crypto.randomBytes(24).toString('hex');
    const sealedState = sealPayload({ state, issuedAt: Date.now() });
    appendSetCookie(res, formatSetCookie(GH_STATE_COOKIE, sealedState, 600));

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: callbackUrl,
      scope: 'repo read:user',
      state,
    });
    res.json({
      url: `https://github.com/login/oauth/authorize?${params.toString()}`,
      callbackUrl,
    });
  });

  app.get(['/api/oauth/github/callback', '/api/oauth/github/callback/'], async (req: Request, res: Response) => {
    const renderPopupClose = (payload: { ok: boolean; user?: unknown; error?: string }) => {
      const safeJson = JSON.stringify({
        type: 'CRAFTSITE_GITHUB_OAUTH',
        ...payload,
      }).replace(/</g, '\\u003c');
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.send(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><title>CraftSite GitHub Authorization</title></head>
<body style="font-family:system-ui,sans-serif;padding:24px;color:#0f172a;background:#f8fafc;">
  <p>${payload.ok ? 'GitHub connected. Returning to CraftSite...' : 'GitHub authorization did not complete.'}</p>
  <script>
    try {
      if (window.opener && !window.opener.closed) {
        window.opener.postMessage(${safeJson}, '*');
      }
    } catch (e) {}
    window.close();
  </script>
</body>
</html>`);
    };

    const code = typeof req.query.code === 'string' ? req.query.code.trim() : '';
    const state = typeof req.query.state === 'string' ? req.query.state.trim() : '';
    const oauthErr = typeof req.query.error === 'string' ? req.query.error : '';

    if (oauthErr) {
      renderPopupClose({ ok: false, error: `GitHub returned: ${oauthErr}` });
      return;
    }

    const cookies = parseCookies(req);
    const savedState = unsealPayload<{ state?: string; issuedAt?: number }>(cookies[GH_STATE_COOKIE]);
    appendSetCookie(res, formatSetCookie(GH_STATE_COOKIE, '', 0));

    if (!code || !state || !savedState?.state || savedState.state !== state) {
      renderPopupClose({ ok: false, error: 'OAuth state verification failed or expired. Please retry.' });
      return;
    }

    const { clientId, clientSecret } = getGitHubCredentials();
    if (!clientId || !clientSecret) {
      renderPopupClose({ ok: false, error: 'GitHub OAuth server secrets are missing.' });
      return;
    }

    try {
      const callbackUrl = `${resolveRequestAppUrl(req)}/api/oauth/github/callback`;
      const tokenResp = await fetch('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          client_id: clientId,
          client_secret: clientSecret,
          code,
          redirect_uri: callbackUrl,
          state,
        }),
      });
      const tokenData = (await tokenResp.json()) as {
        access_token?: string;
        error?: string;
        error_description?: string;
      };
      if (!tokenResp.ok || !tokenData.access_token) {
        renderPopupClose({
          ok: false,
          error: tokenData.error_description || tokenData.error || 'Failed to exchange GitHub authorization code.',
        });
        return;
      }

      const userResp = await githubFetchJson<{
        id: number;
        login: string;
        name?: string | null;
        avatar_url?: string | null;
        html_url?: string | null;
      }>('https://api.github.com/user', tokenData.access_token);

      if (!userResp.ok || !userResp.data?.login) {
        renderPopupClose({ ok: false, error: 'Unable to fetch authenticated GitHub user profile.' });
        return;
      }

      const sessionPayload: GitHubCookieSession = {
        accessToken: tokenData.access_token,
        id: userResp.data.id,
        login: userResp.data.login,
        name: userResp.data.name || null,
        avatarUrl: userResp.data.avatar_url || null,
        htmlUrl: userResp.data.html_url || null,
        issuedAt: Date.now(),
      };
      appendSetCookie(res, formatSetCookie(GH_SESSION_COOKIE, sealPayload(sessionPayload), 60 * 60 * 24 * 7));

      renderPopupClose({
        ok: true,
        user: {
          id: sessionPayload.id,
          login: sessionPayload.login,
          name: sessionPayload.name,
          avatarUrl: sessionPayload.avatarUrl,
          htmlUrl: sessionPayload.htmlUrl,
        },
      });
    } catch (err) {
      renderPopupClose({
        ok: false,
        error: err instanceof Error ? err.message : 'GitHub OAuth callback error.',
      });
    }
  });

  app.get('/api/oauth/github/session', async (req: Request, res: Response) => {
    const session = getGitHubSessionFromReq(req);
    if (!session) {
      res.json({ connected: false, user: null });
      return;
    }
    try {
      const verify = await githubFetchJson<{
        id: number;
        login: string;
        name?: string | null;
        avatar_url?: string | null;
        html_url?: string | null;
      }>('https://api.github.com/user', session.accessToken);
      if (!verify.ok) {
        appendSetCookie(res, formatSetCookie(GH_SESSION_COOKIE, '', 0));
        res.json({ connected: false, user: null, error: 'GitHub token expired or revoked.' });
        return;
      }
      res.json({
        connected: true,
        user: {
          id: verify.data.id,
          login: verify.data.login,
          name: verify.data.name || null,
          avatarUrl: verify.data.avatar_url || null,
          htmlUrl: verify.data.html_url || null,
        },
      });
    } catch {
      res.json({
        connected: true,
        user: {
          id: session.id,
          login: session.login,
          name: session.name,
          avatarUrl: session.avatarUrl,
          htmlUrl: session.htmlUrl,
        },
      });
    }
  });

  app.post('/api/oauth/github/disconnect', (req: Request, res: Response) => {
    if (!verifyMutationCsrf(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    appendSetCookie(res, formatSetCookie(GH_SESSION_COOKIE, '', 0));
    appendSetCookie(res, formatSetCookie(GH_STATE_COOKIE, '', 0));
    res.json({ ok: true });
  });

  app.get('/api/github/repos', async (req: Request, res: Response) => {
    const session = getGitHubSessionFromReq(req);
    if (!session) {
      res.status(401).json({ error: 'GitHub is not connected.' });
      return;
    }
    const resp = await githubFetchJson<
      Array<{
        id: number;
        name: string;
        full_name: string;
        owner: { login: string };
        private: boolean;
        default_branch: string;
        html_url: string;
        description?: string | null;
        updated_at?: string;
      }>
    >('https://api.github.com/user/repos?sort=updated&per_page=100&affiliation=owner,collaborator', session.accessToken);
    if (!resp.ok) {
      res.status(resp.status).json({ error: parseUpstreamError(resp.data, resp.rawText, resp.status, 'GitHub') });
      return;
    }
    res.json({
      repos: (Array.isArray(resp.data) ? resp.data : []).map((r) => ({
        id: r.id,
        name: r.name,
        fullName: r.full_name,
        ownerLogin: r.owner?.login || session.login,
        private: Boolean(r.private),
        defaultBranch: r.default_branch || 'main',
        htmlUrl: r.html_url,
        description: r.description || null,
        updatedAt: r.updated_at || undefined,
      })),
    });
  });

  app.post('/api/github/repos', async (req: Request, res: Response) => {
    if (!verifyMutationCsrf(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const session = getGitHubSessionFromReq(req);
    if (!session) {
      res.status(401).json({ error: 'GitHub is not connected.' });
      return;
    }
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (!isValidGitHubSlugPart(name)) {
      res.status(400).json({ error: 'Enter a valid repository name (letters, numbers, -, _, .).' });
      return;
    }
    const resp = await githubFetchJson<{
      id: number;
      name: string;
      full_name: string;
      owner: { login: string };
      private: boolean;
      default_branch: string;
      html_url: string;
      description?: string | null;
      updated_at?: string;
    }>('https://api.github.com/user/repos', session.accessToken, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name,
        description: typeof req.body?.description === 'string' ? req.body.description.slice(0, 300) : 'Created with CraftSite',
        private: Boolean(req.body?.private),
        auto_init: true,
      }),
    });
    if (!resp.ok) {
      res.status(resp.status).json({ error: parseUpstreamError(resp.data, resp.rawText, resp.status, 'GitHub') });
      return;
    }
    res.json({
      repo: {
        id: resp.data.id,
        name: resp.data.name,
        fullName: resp.data.full_name,
        ownerLogin: resp.data.owner?.login || session.login,
        private: Boolean(resp.data.private),
        defaultBranch: resp.data.default_branch || 'main',
        htmlUrl: resp.data.html_url,
        description: resp.data.description || null,
        updatedAt: resp.data.updated_at || undefined,
      },
    });
  });

  app.get('/api/github/branches', async (req: Request, res: Response) => {
    const session = getGitHubSessionFromReq(req);
    if (!session) {
      res.status(401).json({ error: 'GitHub is not connected.' });
      return;
    }
    const owner = String(req.query.owner || '').trim();
    const repo = String(req.query.repo || '').trim();
    if (!isValidGitHubSlugPart(owner) || !isValidGitHubSlugPart(repo)) {
      res.status(400).json({ error: 'Valid repository owner and name are required.' });
      return;
    }
    const resp = await githubFetchJson<Array<{ name: string; commit: { sha: string } }>>(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/branches?per_page=100`,
      session.accessToken
    );
    if (!resp.ok) {
      res.status(resp.status).json({ error: parseUpstreamError(resp.data, resp.rawText, resp.status, 'GitHub') });
      return;
    }
    res.json({
      branches: (Array.isArray(resp.data) ? resp.data : []).map((b) => ({
        name: b.name,
        sha: b.commit?.sha || '',
      })),
    });
  });

  app.get('/api/github/tree', async (req: Request, res: Response) => {
    const session = getGitHubSessionFromReq(req);
    if (!session) {
      res.status(401).json({ error: 'GitHub is not connected.' });
      return;
    }
    const owner = String(req.query.owner || '').trim();
    const repo = String(req.query.repo || '').trim();
    const branch = String(req.query.branch || 'main').trim();
    if (!isValidGitHubSlugPart(owner) || !isValidGitHubSlugPart(repo) || !isValidGitHubBranch(branch)) {
      res.status(400).json({ error: 'Invalid repository or branch parameters.' });
      return;
    }
    const branchInfo = await githubFetchJson<{ commit?: { sha?: string; commit?: { tree?: { sha?: string } } } }>(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/branches/${encodeURIComponent(branch)}`,
      session.accessToken
    );
    if (!branchInfo.ok || !branchInfo.data?.commit?.sha) {
      res.status(branchInfo.status).json({
        error: parseUpstreamError(branchInfo.data, branchInfo.rawText, branchInfo.status, 'GitHub'),
      });
      return;
    }
    const commitSha = branchInfo.data.commit.sha;
    const treeResp = await githubFetchJson<{
      sha?: string;
      truncated?: boolean;
      tree?: Array<{ path: string; type: 'blob' | 'tree'; sha: string; size?: number }>;
    }>(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${encodeURIComponent(commitSha)}?recursive=1`,
      session.accessToken
    );
    if (!treeResp.ok) {
      res.status(treeResp.status).json({
        error: parseUpstreamError(treeResp.data, treeResp.rawText, treeResp.status, 'GitHub'),
      });
      return;
    }
    res.json({
      commitSha,
      truncated: Boolean(treeResp.data.truncated),
      tree: (treeResp.data.tree || []).map((item) => ({
        path: item.path,
        type: item.type,
        sha: item.sha,
        size: item.size,
      })),
    });
  });

  app.get('/api/github/file', async (req: Request, res: Response) => {
    const session = getGitHubSessionFromReq(req);
    if (!session) {
      res.status(401).json({ error: 'GitHub is not connected.' });
      return;
    }
    const owner = String(req.query.owner || '').trim();
    const repo = String(req.query.repo || '').trim();
    const branch = String(req.query.branch || 'main').trim();
    const filePath = String(req.query.path || '').trim();
    if (
      !isValidGitHubSlugPart(owner) ||
      !isValidGitHubSlugPart(repo) ||
      !isValidGitHubBranch(branch) ||
      !isValidRepoRelativePath(filePath)
    ) {
      res.status(400).json({ error: 'Invalid repository file parameters.' });
      return;
    }
    const resp = await githubFetchJson<{ sha?: string; content?: string; encoding?: string; size?: number }>(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${filePath.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(branch)}`,
      session.accessToken
    );
    if (!resp.ok) {
      res.status(resp.status).json({
        error: parseUpstreamError(resp.data, resp.rawText, resp.status, 'GitHub'),
      });
      return;
    }
    res.json({
      path: filePath,
      sha: resp.data.sha || '',
      size: resp.data.size || 0,
      contentBase64: (resp.data.content || '').replace(/\s+/g, ''),
    });
  });

  app.post('/api/github/import', async (req: Request, res: Response) => {
    if (!verifyMutationCsrf(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const session = getGitHubSessionFromReq(req);
    if (!session) {
      res.status(401).json({ error: 'GitHub is not connected.' });
      return;
    }
    const owner = String(req.body?.owner || '').trim();
    const repo = String(req.body?.repo || '').trim();
    const branch = String(req.body?.branch || 'main').trim();
    const requestedPaths = Array.isArray(req.body?.paths)
      ? (req.body.paths as string[]).filter((p) => typeof p === 'string' && isValidRepoRelativePath(p))
      : undefined;

    if (!isValidGitHubSlugPart(owner) || !isValidGitHubSlugPart(repo) || !isValidGitHubBranch(branch)) {
      res.status(400).json({ error: 'Invalid repository or branch parameters.' });
      return;
    }

    const branchInfo = await githubFetchJson<{ commit?: { sha?: string } }>(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/branches/${encodeURIComponent(branch)}`,
      session.accessToken
    );
    if (!branchInfo.ok || !branchInfo.data?.commit?.sha) {
      res.status(branchInfo.status).json({
        error: parseUpstreamError(branchInfo.data, branchInfo.rawText, branchInfo.status, 'GitHub'),
      });
      return;
    }
    const commitSha = branchInfo.data.commit.sha;

    const treeResp = await githubFetchJson<{
      tree?: Array<{ path: string; type: 'blob' | 'tree'; sha: string; size?: number }>;
    }>(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${encodeURIComponent(commitSha)}?recursive=1`,
      session.accessToken
    );
    if (!treeResp.ok) {
      res.status(treeResp.status).json({
        error: parseUpstreamError(treeResp.data, treeResp.rawText, treeResp.status, 'GitHub'),
      });
      return;
    }

    const blobs = (treeResp.data.tree || [])
      .filter((item) => item.type === 'blob' && isValidRepoRelativePath(item.path))
      .filter((item) => !requestedPaths || requestedPaths.includes(item.path))
      .slice(0, MAX_GITHUB_IMPORT_FILES);

    let totalBytes = 0;
    const imported: Array<{ path: string; sha: string; base64Content: string }> = [];
    for (const blob of blobs) {
      if ((blob.size || 0) > 1024 * 1024) continue;
      if (totalBytes + (blob.size || 0) > MAX_GITHUB_IMPORT_BYTES) break;
      const blobResp = await githubFetchJson<{ content?: string; size?: number }>(
        `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/blobs/${encodeURIComponent(blob.sha)}`,
        session.accessToken
      );
      if (!blobResp.ok || typeof blobResp.data?.content !== 'string') continue;
      totalBytes += blobResp.data.size || blob.size || 0;
      imported.push({
        path: blob.path,
        sha: blob.sha,
        base64Content: blobResp.data.content.replace(/\s+/g, ''),
      });
    }

    res.json({
      commitSha,
      files: imported,
      skippedLargeOrOverflow: Math.max(0, (treeResp.data.tree || []).filter((t) => t.type === 'blob').length - imported.length),
    });
  });

  app.post('/api/github/push', async (req: Request, res: Response) => {
    if (!verifyMutationCsrf(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const session = getGitHubSessionFromReq(req);
    if (!session) {
      res.status(401).json({ error: 'GitHub is not connected.' });
      return;
    }
    const owner = String(req.body?.owner || '').trim();
    const repo = String(req.body?.repo || '').trim();
    const branch = String(req.body?.branch || 'main').trim();
    const commitMessage =
      typeof req.body?.commitMessage === 'string' && req.body.commitMessage.trim()
        ? req.body.commitMessage.trim().slice(0, 240)
        : 'Update files from CraftSite Studio';
    const baseCommitSha =
      typeof req.body?.baseCommitSha === 'string' ? req.body.baseCommitSha.trim() : '';
    const forceOverwrite = Boolean(req.body?.forceOverwrite);
    const files = Array.isArray(req.body?.files)
      ? (req.body.files as Array<{
          path: string;
          content: string;
          encoding?: 'utf8' | 'base64';
          expectedSha?: string | null;
        }>)
      : [];

    if (
      !isValidGitHubSlugPart(owner) ||
      !isValidGitHubSlugPart(repo) ||
      !isValidGitHubBranch(branch) ||
      files.length === 0
    ) {
      res.status(400).json({ error: 'Repository, branch, and at least one file are required.' });
      return;
    }

    const safeFiles = files.filter((f) => f && isValidRepoRelativePath(f.path) && typeof f.content === 'string');
    if (safeFiles.length === 0) {
      res.status(400).json({ error: 'No valid file paths provided for push.' });
      return;
    }

    const refResp = await githubFetchJson<{ object?: { sha?: string } }>(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/ref/heads/${encodeURIComponent(branch)}`,
      session.accessToken
    );
    if (!refResp.ok || !refResp.data?.object?.sha) {
      res.status(refResp.status).json({
        error: parseUpstreamError(refResp.data, refResp.rawText, refResp.status, 'GitHub'),
      });
      return;
    }

    const remoteCommitSha = refResp.data.object.sha;
    const commitResp = await githubFetchJson<{ tree?: { sha?: string } }>(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/commits/${encodeURIComponent(remoteCommitSha)}`,
      session.accessToken
    );
    if (!commitResp.ok || !commitResp.data?.tree?.sha) {
      res.status(commitResp.status).json({
        error: parseUpstreamError(commitResp.data, commitResp.rawText, commitResp.status, 'GitHub'),
      });
      return;
    }

    const remoteTreeResp = await githubFetchJson<{
      tree?: Array<{ path: string; type: 'blob' | 'tree'; sha: string }>;
    }>(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${encodeURIComponent(remoteCommitSha)}?recursive=1`,
      session.accessToken
    );
    const remoteBlobShas: Record<string, string> = {};
    for (const item of remoteTreeResp.data?.tree || []) {
      if (item.type === 'blob') remoteBlobShas[item.path] = item.sha;
    }

    // Conflict detection before mutating remote branch
    if (!forceOverwrite) {
      const conflicts: Array<{
        path: string;
        expectedSha?: string | null;
        remoteSha?: string | null;
        reason: string;
      }> = [];
      if (baseCommitSha && baseCommitSha !== remoteCommitSha) {
        for (const f of safeFiles) {
          const remoteSha = remoteBlobShas[f.path] || null;
          if (!f.expectedSha && remoteSha) {
            conflicts.push({ path: f.path, expectedSha: null, remoteSha, reason: 'modified_remotely' });
          } else if (f.expectedSha && remoteSha !== f.expectedSha) {
            conflicts.push({
              path: f.path,
              expectedSha: f.expectedSha,
              remoteSha,
              reason: remoteSha ? 'modified_remotely' : 'deleted_remotely',
            });
          }
        }
        if (conflicts.length === 0) {
          conflicts.push({
            path: '(branch head)',
            expectedSha: baseCommitSha,
            remoteSha: remoteCommitSha,
            reason: 'branch_head_changed',
          });
        }
      } else if (!baseCommitSha) {
        for (const f of safeFiles) {
          const remoteSha = remoteBlobShas[f.path] || null;
          if (remoteSha) {
            conflicts.push({ path: f.path, expectedSha: null, remoteSha, reason: 'modified_remotely' });
          }
        }
      }

      if (conflicts.length > 0) {
        res.status(409).json({
          conflict: true,
          remoteCommitSha,
          conflicts,
          error:
            'Remote GitHub branch has conflicting changes. Confirm overwrite or pull latest changes before pushing.',
        });
        return;
      }
    }

    // Atomic Git Data commit: create blobs -> create tree -> create commit -> update ref
    const treeEntries: Array<{ path: string; mode: string; type: string; sha: string }> = [];
    for (const f of safeFiles) {
      const blobCreate = await githubFetchJson<{ sha?: string }>(
        `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/blobs`,
        session.accessToken,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            content: f.content,
            encoding: f.encoding === 'base64' ? 'base64' : 'utf-8',
          }),
        }
      );
      if (!blobCreate.ok || !blobCreate.data?.sha) {
        res.status(blobCreate.status).json({
          error: parseUpstreamError(blobCreate.data, blobCreate.rawText, blobCreate.status, 'GitHub blob upload'),
        });
        return;
      }
      treeEntries.push({
        path: f.path,
        mode: '100644',
        type: 'blob',
        sha: blobCreate.data.sha,
      });
    }

    const createTree = await githubFetchJson<{ sha?: string }>(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees`,
      session.accessToken,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          base_tree: commitResp.data.tree.sha,
          tree: treeEntries,
        }),
      }
    );
    if (!createTree.ok || !createTree.data?.sha) {
      res.status(createTree.status).json({
        error: parseUpstreamError(createTree.data, createTree.rawText, createTree.status, 'GitHub tree'),
      });
      return;
    }

    const createCommit = await githubFetchJson<{ sha?: string; html_url?: string }>(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/commits`,
      session.accessToken,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: commitMessage,
          tree: createTree.data.sha,
          parents: [remoteCommitSha],
        }),
      }
    );
    if (!createCommit.ok || !createCommit.data?.sha) {
      res.status(createCommit.status).json({
        error: parseUpstreamError(createCommit.data, createCommit.rawText, createCommit.status, 'GitHub commit'),
      });
      return;
    }

    const updateRef = await githubFetchJson<{ object?: { sha?: string } }>(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/refs/heads/${encodeURIComponent(branch)}`,
      session.accessToken,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sha: createCommit.data.sha,
          force: false,
        }),
      }
    );
    if (!updateRef.ok) {
      res.status(updateRef.status).json({
        error: parseUpstreamError(updateRef.data, updateRef.rawText, updateRef.status, 'GitHub branch ref'),
      });
      return;
    }

    const updatedShas: Record<string, string> = {};
    for (const entry of treeEntries) {
      updatedShas[entry.path] = entry.sha;
    }

    res.json({
      ok: true,
      commitSha: createCommit.data.sha,
      htmlUrl: createCommit.data.html_url || `https://github.com/${owner}/${repo}/commit/${createCommit.data.sha}`,
      fileShas: updatedShas,
    });
  });

  // Health check endpoint for Cloud Run & uptime probes
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      status: 'healthy',
      port: PORT,
      uptimeSec: Math.round(process.uptime()),
      env: process.env.NODE_ENV || 'development',
    });
  });

  // CraftSite Companion OAuth 2.0 + REST API v1 + OpenAPI 3.1 + Remote MCP Server
  const companionFirebaseApiKey =
    (process.env.FIREBASE_WEB_API_KEY || '').trim() ||
    'AIzaSyA3nqvLXVD9HO4CWmEzaOJwLVW7ueoDerg';
  const companionFirebaseDbUrl =
    (process.env.FIREBASE_DATABASE_URL || '').trim() ||
    'https://craftsite-e7780-default-rtdb.firebaseio.com';
  const companionAuthGateway = createFirebaseAuthGateway(companionFirebaseApiKey);
  const companionRtdbBridge = new CompanionRtdbBridge(
    createFirebaseRtdbTransport(companionFirebaseDbUrl)
  );

  app.use(
    createCompanionRouter({
      firebaseApiKey: companionFirebaseApiKey,
      firebaseDatabaseUrl: companionFirebaseDbUrl,
      resolveAppUrl: resolveRequestAppUrl,
      verifyBrowserMutationOrigin: verifyMutationCsrf,
      authGateway: companionAuthGateway,
      bridge: companionRtdbBridge,
    })
  );

  app.use(
    createCompanionMcpRouter({
      firebaseApiKey: companionFirebaseApiKey,
      firebaseDatabaseUrl: companionFirebaseDbUrl,
      resolveAppUrl: resolveRequestAppUrl,
      resolveInternalApiBaseUrl: () => `http://127.0.0.1:${PORT}`,
      authGateway: companionAuthGateway,
      bridge: companionRtdbBridge,
    })
  );

  // Guard unmatched /api/* routes from falling through to HTML SPA fallback
  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  // SHTML static deliverables before Vite/SPA fallback
  app.use('/SHTML', express.static(path.resolve(__dirname, 'SHTML')));

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const indexHtmlPath = path.join(distDir, 'index.html');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      if (!fs.existsSync(indexHtmlPath)) {
        res.status(503).send('CraftSite production build assets not found. Run npm run build first.');
        return;
      }
      res.sendFile(indexHtmlPath);
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CraftSite server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start CraftSite server:', err);
  process.exit(1);
});
