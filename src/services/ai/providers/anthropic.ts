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

export const anthropicProvider: AIProviderAdapter = {
  id: 'anthropic',
  name: 'Anthropic Claude',

  async listModels(apiKey: string, signal?: AbortSignal): Promise<AIModelInfo[]> {
    return proxyListModels('anthropic', apiKey, signal);
  },

  async validateKey(apiKey: string, signal?: AbortSignal) {
    return proxyValidateKey('anthropic', apiKey, signal);
  },

  async testModel(apiKey: string, model: string, signal?: AbortSignal) {
    return proxyTestModel('anthropic', apiKey, model, signal);
  },

  async generate(req: AIGenerateRequest): Promise<AIGenerateResponse> {
    return proxyGenerate('anthropic', req);
  },

  async generateStream(
    req: AIGenerateRequest,
    onChunk: (accumulatedText: string, deltaText: string) => void,
    onStatus?: (info: AIStreamStatusInfo) => void
  ): Promise<AIGenerateResponse> {
    return proxyGenerateStream('anthropic', req, onChunk, onStatus);
  },

  cancelGeneration(controller: AbortController | null) {
    controller?.abort();
  },

  normalizeError: (err) =>
    classifyProviderError('anthropic', err, (err as { status?: number })?.status).message,
  classifyError: (err) =>
    classifyProviderError('anthropic', err, (err as { status?: number })?.status),
};
