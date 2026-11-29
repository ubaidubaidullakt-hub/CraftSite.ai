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

export const geminiProvider: AIProviderAdapter = {
  id: 'gemini',
  name: 'Google Gemini',

  async listModels(apiKey: string, signal?: AbortSignal): Promise<AIModelInfo[]> {
    return proxyListModels('gemini', apiKey, signal);
  },

  async validateKey(apiKey: string, signal?: AbortSignal) {
    return proxyValidateKey('gemini', apiKey, signal);
  },

  async testModel(apiKey: string, model: string, signal?: AbortSignal) {
    return proxyTestModel('gemini', apiKey, model, signal);
  },

  async generate(req: AIGenerateRequest): Promise<AIGenerateResponse> {
    return proxyGenerate('gemini', req);
  },

  async generateStream(
    req: AIGenerateRequest,
    onChunk: (accumulatedText: string, deltaText: string) => void,
    onStatus?: (info: AIStreamStatusInfo) => void
  ): Promise<AIGenerateResponse> {
    return proxyGenerateStream('gemini', req, onChunk, onStatus);
  },

  cancelGeneration(controller: AbortController | null) {
    controller?.abort();
  },

  normalizeError: (err) =>
    classifyProviderError('gemini', err, (err as { status?: number })?.status).message,
  classifyError: (err) =>
    classifyProviderError('gemini', err, (err as { status?: number })?.status),
};
