import type { AIModelInfo } from '../../../types/craftsite';
import { classifyProviderError } from '../../../utils/errorClassifier';
import {
  proxyGenerate,
  proxyGenerateStream,
  proxyListModels,
  proxyTestModel,
  proxyValidateKey,
} from './proxyClient';
import type {
  AIGenerateRequest,
  AIGenerateResponse,
  AIProviderAdapter,
  AIStreamStatusInfo,
} from './types';

export const openrouterProvider: AIProviderAdapter = {
  id: 'openrouter',
  name: 'OpenRouter',

  async listModels(apiKey: string, signal?: AbortSignal): Promise<AIModelInfo[]> {
    return proxyListModels('openrouter', apiKey, signal);
  },

  async validateKey(apiKey: string, signal?: AbortSignal) {
    return proxyValidateKey('openrouter', apiKey, signal);
  },

  async testModel(apiKey: string, model: string, signal?: AbortSignal) {
    return proxyTestModel('openrouter', apiKey, model, signal);
  },

  async generate(req: AIGenerateRequest): Promise<AIGenerateResponse> {
    return proxyGenerate('openrouter', req);
  },

  async generateStream(
    req: AIGenerateRequest,
    onChunk: (accumulatedText: string, deltaText: string) => void,
    onStatus?: (info: AIStreamStatusInfo) => void
  ): Promise<AIGenerateResponse> {
    return proxyGenerateStream('openrouter', req, onChunk, onStatus);
  },

  cancelGeneration(controller: AbortController | null) {
    controller?.abort();
  },

  normalizeError: (err) =>
    classifyProviderError('openrouter', err, (err as { status?: number })?.status).message,
  classifyError: (err) =>
    classifyProviderError('openrouter', err, (err as { status?: number })?.status),
};
