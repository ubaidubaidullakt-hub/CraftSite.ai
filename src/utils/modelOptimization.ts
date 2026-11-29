import type { ModelPowerLevel, ThinkingLevelOption } from '../types/craftsite';

export type ModelCapacityTier = 'compact' | 'standard' | 'frontier';

export type WebsiteStackPreset =
  | 'auto'
  | 'html-static'
  | 'react-vite'
  | 'tailwind-landing'
  | 'threejs-app';

export interface ModelOptimizationProfile {
  tier: ModelCapacityTier;
  isReasoningModel: boolean;
  isGemma: boolean;
  isGemini4: boolean;
  supportsThinkingLevel: boolean;
  supportsXHighThinking: boolean;
  supportsMinimalThinking: boolean;
  forbidGeminiSamplingParams: boolean;
  maxContextBudgetChars: number;
  maxPerFileChars: number;
  maxHistoryMessages: number;
  maxHistoryCharsPerMsg: number;
}

export function isGemmaModelId(modelId: string): boolean {
  return /^gemma-/i.test(modelId.trim());
}

export function isGemini4ModelId(modelId: string): boolean {
  return /^gemini-4/i.test(modelId.trim());
}

export function supportsGeminiThinkingLevel(modelId: string): boolean {
  const m = modelId.trim().toLowerCase();
  if (!m) return false;
  return /^gemini-(3|4)/i.test(m) && !/-image|-live|-tts/i.test(m);
}

export function supportsGeminiXHighThinking(modelId: string): boolean {
  const m = modelId.trim().toLowerCase();
  return m.includes('gemini-4-neon') || m.includes('gemini-4-hydrogen');
}

export function supportsGeminiMinimalThinking(modelId: string): boolean {
  const m = modelId.trim().toLowerCase();
  return m.includes('gemini-3.1-flash-lite') || m.includes('flash-lite');
}

export function resolveGeminiThinkingLevelString(
  modelId: string,
  powerLevel?: ModelPowerLevel,
  explicitThinkingLevel?: ThinkingLevelOption | string
): 'MINIMAL' | 'LOW' | 'MEDIUM' | 'HIGH' | 'XHIGH' | undefined {
  if (!supportsGeminiThinkingLevel(modelId)) return undefined;

  const canXHigh = supportsGeminiXHighThinking(modelId);
  const canMinimal = supportsGeminiMinimalThinking(modelId);
  const req = String(explicitThinkingLevel || '').trim().toUpperCase();

  if (req && req !== 'DEFAULT') {
    if (req === 'XHIGH') return canXHigh ? 'XHIGH' : 'HIGH';
    if (req === 'HIGH') return 'HIGH';
    if (req === 'MEDIUM') return 'MEDIUM';
    if (req === 'LOW') return 'LOW';
    if (req === 'MINIMAL') return canMinimal ? 'MINIMAL' : 'LOW';
  }

  const power: ModelPowerLevel =
    powerLevel === 'fast' || powerLevel === 'balanced' || powerLevel === 'high' || powerLevel === 'max'
      ? powerLevel
      : 'balanced';

  if (power === 'fast') {
    return canMinimal ? 'MINIMAL' : 'LOW';
  }
  if (power === 'balanced') {
    if (isGemini4ModelId(modelId)) return 'MEDIUM';
    return canMinimal ? 'LOW' : 'MEDIUM';
  }
  if (power === 'high') {
    return 'HIGH';
  }
  // power === 'max'
  return canXHigh ? 'XHIGH' : 'HIGH';
}

export function classifyModelProfile(
  modelId = '',
  explicitContextTokens?: number
): ModelOptimizationProfile {
  const m = modelId.trim().toLowerCase();
  const isGemma = isGemmaModelId(m);
  const isGemini4 = isGemini4ModelId(m);
  const supportsThinkingLevel = supportsGeminiThinkingLevel(m);
  const supportsXHigh = supportsGeminiXHighThinking(m);
  const supportsMinimal = supportsGeminiMinimalThinking(m);

  const isReasoningModel =
    isGemini4 ||
    supportsThinkingLevel ||
    /(?:^|\/)(?:o1|o3|o4|gpt-5|qwq|deepseek-r1|deepseek-reasoner)|thinking|reasoner/i.test(m);

  const isCompactName =
    !isGemini4 &&
    (isGemma ||
      /\b(?:flash-lite|nano|mini|haiku|small|tiny|1b|3b|4b|7b|8b|9b|instant)\b/i.test(
        m
      ));

  const isFrontierName =
    isGemini4 ||
    /gemini-3\.[5-9]-flash|gemini-3\.1-pro|claude-(?:opus|sonnet)-4|claude-3-7|gpt-5|o3|o4|deepseek-reasoner|deepseek-r1|deepseek-v3|qwen-?(?:3|2\.5)-72b|llama-3\.3-70b|llama-4/i.test(
      m
    );

  let tier: ModelCapacityTier = 'standard';
  if (isCompactName || (!isFrontierName && explicitContextTokens && explicitContextTokens <= 32768)) {
    tier = 'compact';
  } else if (
    isFrontierName ||
    (explicitContextTokens && explicitContextTokens >= 128000)
  ) {
    tier = 'frontier';
  }

  if (tier === 'compact') {
    return {
      tier,
      isReasoningModel,
      isGemma,
      isGemini4,
      supportsThinkingLevel,
      supportsXHighThinking: supportsXHigh,
      supportsMinimalThinking: supportsMinimal,
      forbidGeminiSamplingParams: isGemini4,
      maxContextBudgetChars: explicitContextTokens
        ? Math.max(8000, Math.min(24000, Math.floor(explicitContextTokens * 1.4)))
        : 18000,
      maxPerFileChars: 3500,
      maxHistoryMessages: 4,
      maxHistoryCharsPerMsg: 1400,
    };
  }

  if (tier === 'frontier') {
    return {
      tier,
      isReasoningModel,
      isGemma,
      isGemini4,
      supportsThinkingLevel,
      supportsXHighThinking: supportsXHigh,
      supportsMinimalThinking: supportsMinimal,
      forbidGeminiSamplingParams: isGemini4,
      maxContextBudgetChars: explicitContextTokens
        ? Math.max(48000, Math.min(140000, Math.floor(explicitContextTokens * 2.2)))
        : 110000,
      maxPerFileChars: 22000,
      maxHistoryMessages: 10,
      maxHistoryCharsPerMsg: 4500,
    };
  }

  return {
    tier: 'standard',
    isReasoningModel,
    isGemma,
    isGemini4,
    supportsThinkingLevel,
    supportsXHighThinking: supportsXHigh,
    supportsMinimalThinking: supportsMinimal,
    forbidGeminiSamplingParams: isGemini4,
    maxContextBudgetChars: explicitContextTokens
      ? Math.max(24000, Math.min(80000, Math.floor(explicitContextTokens * 2.0)))
      : 48000,
    maxPerFileChars: 9000,
    maxHistoryMessages: 8,
    maxHistoryCharsPerMsg: 3000,
  };
}
