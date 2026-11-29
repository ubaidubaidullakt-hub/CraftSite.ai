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

export const openaiProvider: AIProviderAdapter = {
  id: 'openai',
  name: 'OpenAI',

  async listModels(apiKey: string, signal?: AbortSignal): Promise<AIModelInfo[]> {
    return proxyListModels('openai', apiKey, signal);
  },

  async validateKey(apiKey: string, signal?: AbortSignal) {
    return proxyValidateKey('openai', apiKey, signal);
  },

  async testModel(apiKey: string, model: string, signal?: AbortSignal) {
    return proxyTestModel('openai', apiKey, model, signal);
  },

  async generate(req: AIGenerateRequest): Promise<AIGenerateResponse> {
    return proxyGenerate('openai', req);
  },

  async generateStream(
    req: AIGenerateRequest,
    onChunk: (accumulatedText: string, deltaText: string) => void,
    onStatus?: (info: AIStreamStatusInfo) => void
  ): Promise<AIGenerateResponse> {
    return proxyGenerateStream('openai', req, onChunk, onStatus);
  },

  cancelGeneration(controller: AbortController | null) {
    controller?.abort();
  },

  normalizeError: (err) =>
    classifyProviderError('openai', err, (err as { status?: number })?.status).message,
  classifyError: (err) =>
    classifyProviderError('openai', err, (err as { status?: number })?.status),
};
