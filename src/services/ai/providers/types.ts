import type {
  AIErrorDetails,
  AIModelInfo,
  AIProviderId,
  ModelPowerLevel,
  ProviderConnectionConfig,
  ThinkingLevelOption,
} from '../../../types/craftsite';

export interface AIGenerateRequest {
  apiKey: string;
  model: string;
  systemInstruction: string;
  messages: { role: 'user' | 'assistant'; content: string }[];
  thinkingLevel?: ThinkingLevelOption;
  powerLevel?: ModelPowerLevel;
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
  connectionConfig?: ProviderConnectionConfig;
}

export interface ProviderRateLimitInfo {
  usageSummary?: string;
  remainingRequests?: string;
  remainingTokens?: string;
  resetAt?: string;
  keyStatus?: 'valid' | 'limited' | 'invalid';
}

export interface AIGenerateResponse {
  text: string;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
  };
  rateLimitInfo?: ProviderRateLimitInfo;
}

export interface AIStreamStatusInfo {
  status?: string;
  phase?: 'connecting' | 'thinking' | 'streaming' | 'saving';
  provider?: AIProviderId;
  model?: string;
  powerLevel?: ModelPowerLevel;
  thoughtChars?: number;
}

export interface AIProviderAdapter {
  id: AIProviderId;
  name: string;
  validateKey(
    apiKey: string,
    signal?: AbortSignal,
    connectionConfig?: ProviderConnectionConfig
  ): Promise<{
    valid: boolean;
    error?: string;
    rateLimitInfo?: ProviderRateLimitInfo;
  }>;
  listModels(
    apiKey: string,
    signal?: AbortSignal,
    connectionConfig?: ProviderConnectionConfig
  ): Promise<AIModelInfo[]>;
  testModel(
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
  }>;
  generate(req: AIGenerateRequest): Promise<AIGenerateResponse>;
  generateStream(
    req: AIGenerateRequest,
    onChunk: (accumulatedText: string, deltaText: string) => void,
    onStatus?: (info: AIStreamStatusInfo) => void
  ): Promise<AIGenerateResponse>;
  cancelGeneration(controller: AbortController | null): void;
  normalizeError(err: unknown): string;
  classifyError(err: unknown): AIErrorDetails;
}
