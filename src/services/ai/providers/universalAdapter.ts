import type {
  AIConnectionProfile,
  AIModelInfo,
  ProviderConnectionConfig,
  ProviderTemplateRecord,
} from '../../../types/craftsite';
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

export function buildConnectionConfigFromProfile(
  profile: AIConnectionProfile
): ProviderConnectionConfig {
  return {
    connectionId: profile.id,
    compatibilityType: profile.compatibilityType,
    baseUrl: profile.baseUrl,
    modelsEndpoint: profile.modelsEndpoint,
    chatEndpoint: profile.chatEndpoint,
    apiVersion: profile.apiVersion,
    authHeaderName: profile.authHeaderName,
    authPrefix: profile.authPrefix,
    customHeaders: profile.customHeaders,
  };
}

export function buildConnectionConfigFromTemplate(
  template: ProviderTemplateRecord,
  overrideBaseUrl?: string
): ProviderConnectionConfig {
  return {
    compatibilityType: template.compatibilityType,
    baseUrl: overrideBaseUrl?.trim() || template.baseUrl,
    modelsEndpoint: template.modelsEndpoint,
    chatEndpoint: template.chatEndpoint,
    apiVersion: template.apiVersion,
    authHeaderName: template.authHeaderName,
    authPrefix: template.authPrefix,
  };
}

export function createUniversalProviderAdapter(options: {
  id: string;
  name: string;
  connectionConfig?: ProviderConnectionConfig;
}): AIProviderAdapter {
  const { id, name, connectionConfig } = options;

  return {
    id,
    name,

    async listModels(
      apiKey: string,
      signal?: AbortSignal,
      overrideConfig?: ProviderConnectionConfig
    ): Promise<AIModelInfo[]> {
      return proxyListModels(id, apiKey, signal, overrideConfig || connectionConfig);
    },

    async validateKey(
      apiKey: string,
      signal?: AbortSignal,
      overrideConfig?: ProviderConnectionConfig
    ) {
      return proxyValidateKey(id, apiKey, signal, overrideConfig || connectionConfig);
    },

    async testModel(
      apiKey: string,
      model: string,
      signal?: AbortSignal,
      overrideConfig?: ProviderConnectionConfig
    ) {
      return proxyTestModel(id, apiKey, model, signal, overrideConfig || connectionConfig);
    },

    async generate(req: AIGenerateRequest): Promise<AIGenerateResponse> {
      return proxyGenerate(id, {
        ...req,
        connectionConfig: req.connectionConfig || connectionConfig,
      });
    },

    async generateStream(
      req: AIGenerateRequest,
      onChunk: (accumulatedText: string, deltaText: string) => void,
      onStatus?: (info: AIStreamStatusInfo) => void
    ): Promise<AIGenerateResponse> {
      return proxyGenerateStream(
        id,
        {
          ...req,
          connectionConfig: req.connectionConfig || connectionConfig,
        },
        onChunk,
        onStatus
      );
    },

    cancelGeneration(controller: AbortController | null) {
      controller?.abort();
    },

    normalizeError: (err) =>
      classifyProviderError(name || id, err, (err as { status?: number })?.status).message,
    classifyError: (err) =>
      classifyProviderError(name || id, err, (err as { status?: number })?.status),
  };
}
