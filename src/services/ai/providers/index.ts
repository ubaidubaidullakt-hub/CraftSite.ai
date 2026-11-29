import type {
  AIConnectionProfile,
  BuiltinAIProviderId,
  ProviderTemplateRecord,
} from '../../../types/craftsite';
import { anthropicProvider } from './anthropic';
import { geminiProvider } from './gemini';
import { openaiProvider } from './openai';
import { openrouterProvider } from './openrouter';
import {
  buildConnectionConfigFromProfile,
  buildConnectionConfigFromTemplate,
  createUniversalProviderAdapter,
} from './universalAdapter';
import type { AIProviderAdapter, AIStreamStatusInfo, ProviderRateLimitInfo } from './types';
import { apiKeyVault, type InMemoryProviderSession } from './vault';

export const AI_PROVIDERS: Record<BuiltinAIProviderId, AIProviderAdapter> = {
  gemini: geminiProvider,
  openai: openaiProvider,
  openrouter: openrouterProvider,
  anthropic: anthropicProvider,
};

export function isBuiltinProviderId(id: string): id is BuiltinAIProviderId {
  return id === 'gemini' || id === 'openai' || id === 'openrouter' || id === 'anthropic';
}

export function getProviderAdapter(params: {
  providerId: string;
  connection?: AIConnectionProfile | null;
  template?: ProviderTemplateRecord | null;
}): AIProviderAdapter {
  const { providerId, connection, template } = params;
  if (connection) {
    return createUniversalProviderAdapter({
      id: connection.templateId || providerId,
      name: `${connection.name} (${connection.providerName})`,
      connectionConfig: buildConnectionConfigFromProfile(connection),
    });
  }
  if (isBuiltinProviderId(providerId) && (!template || !template.baseUrl)) {
    return AI_PROVIDERS[providerId];
  }
  if (template) {
    return createUniversalProviderAdapter({
      id: template.id,
      name: template.name,
      connectionConfig: buildConnectionConfigFromTemplate(template),
    });
  }
  if (isBuiltinProviderId(providerId)) {
    return AI_PROVIDERS[providerId];
  }
  return createUniversalProviderAdapter({
    id: providerId,
    name: providerId,
  });
}

export {
  apiKeyVault,
  createUniversalProviderAdapter,
  buildConnectionConfigFromProfile,
  buildConnectionConfigFromTemplate,
};
export type { InMemoryProviderSession, ProviderRateLimitInfo, AIStreamStatusInfo };
