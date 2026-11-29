import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Lock,
  MoreVertical,
  Play,
  Plus,
  RefreshCw,
  Server,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { AppShell } from '../layouts/AppShell';
import { useAuth } from '../contexts/AuthContext';
import { DEFAULT_PROVIDER_CATALOGUE } from '../constants/providerCatalogue';
import {
  apiKeyVault,
  buildConnectionConfigFromProfile,
  buildConnectionConfigFromTemplate,
  createUniversalProviderAdapter,
  type InMemoryProviderSession,
} from '../services/ai/providers';
import { updateUserDisplayName } from '../services/firebase/authService';
import {
  deleteUserAiConnection,
  listProviderCatalogue,
  listUserAiConnections,
  saveUserAiConnection,
  setDefaultUserAiConnection,
  touchAiConnectionState,
} from '../services/firebase/rtdbService';
import {
  canUserAccessProviderTemplate,
  canUserCreateCustomProvider,
  canUserUseConnection,
  formatConnectionStatusLabel,
  isEditableConnectionProfile,
  mapErrorToConnectionStatus,
  maskApiKey,
  sanitizeCustomHeaders,
  validateProviderBaseUrl,
} from '../utils/providerAccess';
import { formatCategoryBadge } from '../utils/errorClassifier';
import type {
  AIConnectionProfile,
  AIErrorDetails,
  AIModelInfo,
  ProviderCategory,
  ProviderCompatibilityType,
  ProviderConnectionConfig,
  ProviderConnectionStatus,
  ProviderTemplateRecord,
} from '../types/craftsite';

interface ConnectionFormState {
  editingId?: string;
  isCustom: boolean;
  templateId: string;
  providerName: string;
  category: ProviderCategory;
  name: string;
  baseUrl: string;
  compatibilityType: ProviderCompatibilityType;
  apiKey: string;
  modelsEndpoint: string;
  chatEndpoint: string;
  apiVersion: string;
  authHeaderName: string;
  authPrefix: string;
  customHeadersText: string;
  description: string;
  selectedModel: string;
  manualModelId: string;
  isDefault: boolean;
  verified: boolean;
  models: AIModelInfo[];
  status: ProviderConnectionStatus;
  lastError?: string;
}

function emptyCustomForm(): ConnectionFormState {
  return {
    isCustom: true,
    templateId: 'custom',
    providerName: '',
    category: 'custom',
    name: '',
    baseUrl: '',
    compatibilityType: 'openai_compatible',
    apiKey: '',
    modelsEndpoint: '/models',
    chatEndpoint: '/chat/completions',
    apiVersion: '',
    authHeaderName: 'Authorization',
    authPrefix: 'Bearer ',
    customHeadersText: '',
    description: '',
    selectedModel: '',
    manualModelId: '',
    isDefault: false,
    verified: false,
    models: [],
    status: 'unverified',
  };
}

function compatibilityLabel(t: ProviderCompatibilityType): string {
  switch (t) {
    case 'gemini_compatible':
      return 'Gemini Compatible';
    case 'anthropic_compatible':
      return 'Anthropic Compatible';
    case 'custom_http':
      return 'Custom HTTP';
    default:
      return 'OpenAI Compatible';
  }
}

function statusBadgeStyle(status: ProviderConnectionStatus): string {
  if (status === 'connected') {
    return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900';
  }
  if (status === 'unverified') {
    return 'bg-zinc-100 text-zinc-700 border-zinc-200 dark:bg-zinc-900 dark:text-zinc-300 dark:border-zinc-800';
  }
  return 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-900';
}

function parseHeadersText(raw: string): Record<string, string> | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('{')) {
    const parsed = JSON.parse(trimmed) as Record<string, string>;
    return sanitizeCustomHeaders(parsed);
  }
  const map: Record<string, string> = {};
  for (const line of trimmed.split('\n')) {
    const idx = line.indexOf(':');
    if (idx <= 0) continue;
    const k = line.slice(0, idx).trim();
    const v = line.slice(idx + 1).trim();
    if (k && v) map[k] = v;
  }
  return sanitizeCustomHeaders(map);
}

export function ApiKeysPage() {
  const { firebaseUser, profile, activePlan, isPremium, refreshUserData } = useAuth();
  const customProvidersAllowed = Boolean(activePlan.features.customProviders);

  const [catalogue, setCatalogue] = useState<ProviderTemplateRecord[]>(
    DEFAULT_PROVIDER_CATALOGUE
  );
  const [connections, setConnections] = useState<AIConnectionProfile[]>([]);
  const [sessions, setSessions] = useState<Record<string, InMemoryProviderSession>>(
    () => apiKeyVault.getAll()
  );

  // Storage consent UI
  const [localPersistEnabled, setLocalPersistEnabled] = useState<boolean>(() =>
    apiKeyVault.isLocalPersistenceEnabled()
  );
  const [persistModalOpen, setPersistModalOpen] = useState(false);
  const [persistAckChecked, setPersistAckChecked] = useState(false);

  // Platform Providers (Locked Preconfigured & Admin-Added) state
  const [catCategoryFilter, setCatCategoryFilter] = useState<
    'all' | 'official' | 'gateway'
  >('all');
  const [catSearch, setCatSearch] = useState('');
  const [platformKeyInputs, setPlatformKeyInputs] = useState<Record<string, string>>({});
  const [platformKeyShow, setPlatformKeyShow] = useState<Record<string, boolean>>({});
  const [platformModelFilters, setPlatformModelFilters] = useState<Record<string, string>>({});
  const [platformBusy, setPlatformBusy] = useState<Record<string, null | 'verify' | 'test'>>({});
  const [platformFeedback, setPlatformFeedback] = useState<
    Record<string, { ok: boolean; text: string; details?: AIErrorDetails }>
  >({});

  // User-Added Custom Providers state
  const [customSearch, setCustomSearch] = useState('');
  const [formState, setFormState] = useState<ConnectionFormState | null>(null);
  const [showFormKey, setShowFormKey] = useState(false);
  const [showAdvancedFields, setShowAdvancedFields] = useState(false);
  const [formBusy, setFormBusy] = useState<
    null | 'verify' | 'models' | 'test' | 'save'
  >(null);
  const [formModelFilter, setFormModelFilter] = useState('');
  const [formFeedback, setFormFeedback] = useState<{
    ok: boolean;
    text: string;
    details?: AIErrorDetails;
  } | null>(null);

  // Custom connection card inline actions
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [cardBusyId, setCardBusyId] = useState<string | null>(null);
  const [cardTestingId, setCardTestingId] = useState<string | null>(null);
  const [cardFeedback, setCardFeedback] = useState<
    Record<string, { ok: boolean; text: string }>
  >({});
  const [keySwapTarget, setKeySwapTarget] = useState<AIConnectionProfile | null>(null);
  const [keySwapValue, setKeySwapValue] = useState('');
  const [keySwapBusy, setKeySwapBusy] = useState(false);
  const [keySwapError, setKeySwapError] = useState<string | null>(null);
  const [premiumGateOpen, setPremiumGateOpen] = useState(false);

  const loadAll = async () => {
    const cat = await listProviderCatalogue().catch(() => DEFAULT_PROVIDER_CATALOGUE);
    setCatalogue(cat);
    if (firebaseUser) {
      const conns = await listUserAiConnections(firebaseUser.uid).catch(() => []);
      setConnections(conns);
    }
  };

  useEffect(() => {
    void loadAll();
    const geminiTpl =
      DEFAULT_PROVIDER_CATALOGUE.find((t) => t.id === 'gemini') ||
      DEFAULT_PROVIDER_CATALOGUE[0];
    if (geminiTpl && !apiKeyVault.get('gemini')?.verified) {
      void handlePlatformVerifyAndLoad(geminiTpl, true);
    }
    return apiKeyVault.subscribe(() => {
      setSessions(apiKeyVault.getAll());
      setLocalPersistEnabled(apiKeyVault.isLocalPersistenceEnabled());
    });
  }, [firebaseUser?.uid]);

  const templatesMap = useMemo(
    () => Object.fromEntries(catalogue.map((t) => [t.id, t])),
    [catalogue]
  );

  // Preconfigured + Admin-added platform providers (all locked, non-editable BYOK)
  const visiblePlatformProviders = useMemo(() => {
    const q = catSearch.trim().toLowerCase();
    return catalogue.filter((t) => {
      if (!canUserAccessProviderTemplate(t, isPremium)) return false;
      // Templates with empty baseUrl (e.g. unconfigured Anyscale placeholder) cannot operate locked without a URL
      if (!t.baseUrl?.trim() && t.id !== 'gemini') return false;
      if (catCategoryFilter !== 'all' && t.category !== catCategoryFilter) return false;
      if (
        q &&
        !t.name.toLowerCase().includes(q) &&
        !t.baseUrl.toLowerCase().includes(q) &&
        !t.description.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [catalogue, isPremium, catCategoryFilter, catSearch]);

  // Strictly User-Added Custom Providers (full freedom)
  const customConnections = useMemo(() => {
    const q = customSearch.trim().toLowerCase();
    return connections
      .filter((c) => isEditableConnectionProfile(c))
      .filter((c) => {
        if (!q) return true;
        return (
          c.name.toLowerCase().includes(q) ||
          c.providerName.toLowerCase().includes(q) ||
          c.baseUrl.toLowerCase().includes(q) ||
          (c.selectedModel || '').toLowerCase().includes(q)
        );
      });
  }, [connections, customSearch]);

  // Legacy saved non-custom profiles from older builds (read-only notice, removable only)
  const legacyLockedConnections = useMemo(
    () => connections.filter((c) => !isEditableConnectionProfile(c)),
    [connections]
  );

  // ---------------------------------------------------------------------------
  // Locked Platform & Admin Provider BYOK Handlers
  // ---------------------------------------------------------------------------

  const handlePlatformVerifyAndLoad = async (
    tpl: ProviderTemplateRecord,
    forceServerDefaultForGemini = false
  ) => {
    const isGemini = tpl.id === 'gemini';
    const existingSession = apiKeyVault.get(tpl.id);
    const typedKey = (platformKeyInputs[tpl.id] || '').trim();
    const key = forceServerDefaultForGemini
      ? ''
      : typedKey || existingSession?.apiKey?.trim() || '';

    if (!isGemini && !key) {
      setPlatformFeedback((prev) => ({
        ...prev,
        [tpl.id]: { ok: false, text: `Paste your ${tpl.name} API key first.` },
      }));
      return;
    }

    const cfg = buildConnectionConfigFromTemplate(tpl);
    const adapter = createUniversalProviderAdapter({
      id: tpl.id,
      name: tpl.name,
      connectionConfig: cfg,
    });

    setPlatformBusy((b) => ({ ...b, [tpl.id]: 'verify' }));
    setPlatformFeedback((prev) => {
      const next = { ...prev };
      delete next[tpl.id];
      return next;
    });

    try {
      const check = await adapter.validateKey(key, undefined, cfg);
      if (!check.valid) {
        const classified = adapter.classifyError(
          new Error(check.error || 'Verification failed.')
        );
        setPlatformFeedback((prev) => ({
          ...prev,
          [tpl.id]: {
            ok: false,
            text: check.error || classified.message,
            details: classified,
          },
        }));
        return;
      }

      const models = await adapter.listModels(key, undefined, cfg);
      const compat = models.filter((m) => m.isCompatibleForCodeGen !== false);
      const preferredModel =
        (existingSession?.selectedModel &&
          models.some((m) => m.id === existingSession.selectedModel) &&
          existingSession.selectedModel) ||
        (isGemini
          ? compat.find((m) => m.id === 'gemini-4-hydrogen')?.id
          : undefined) ||
        compat[0]?.id ||
        models[0]?.id ||
        '';

      apiKeyVault.set(tpl.id, {
        apiKey: key,
        verified: true,
        models,
        selectedModel: preferredModel,
        rateLimitInfo: check.rateLimitInfo,
      });

      setPlatformKeyInputs((prev) => ({ ...prev, [tpl.id]: '' }));
      setPlatformFeedback((prev) => ({
        ...prev,
        [tpl.id]: {
          ok: true,
          text:
            isGemini && !key
              ? `Server Gemini ready · ${models.length} models loaded automatically.`
              : `Verified · Loaded ${models.length} available models automatically.`,
        },
      }));
    } catch (err) {
      const classified = adapter.classifyError(err);
      setPlatformFeedback((prev) => ({
        ...prev,
        [tpl.id]: {
          ok: false,
          text: classified.message,
          details: classified,
        },
      }));
    } finally {
      setPlatformBusy((b) => ({ ...b, [tpl.id]: null }));
    }
  };

  const handlePlatformSelectModel = (tplId: string, modelId: string) => {
    const cur = apiKeyVault.get(tplId);
    if (!cur) return;
    apiKeyVault.set(tplId, {
      ...cur,
      selectedModel: modelId,
    });
  };

  const handlePlatformTestModel = async (tpl: ProviderTemplateRecord) => {
    const session = apiKeyVault.get(tpl.id);
    const modelId = session?.selectedModel?.trim();
    const isGemini = tpl.id === 'gemini';
    const key = session?.apiKey?.trim() || '';

    if (!isGemini && !key) {
      setPlatformFeedback((prev) => ({
        ...prev,
        [tpl.id]: { ok: false, text: 'Verify your API key before testing a model.' },
      }));
      return;
    }
    if (!modelId) {
      setPlatformFeedback((prev) => ({
        ...prev,
        [tpl.id]: { ok: false, text: 'Select a model to test first.' },
      }));
      return;
    }

    const cfg = buildConnectionConfigFromTemplate(tpl);
    const adapter = createUniversalProviderAdapter({
      id: tpl.id,
      name: tpl.name,
      connectionConfig: cfg,
    });

    setPlatformBusy((b) => ({ ...b, [tpl.id]: 'test' }));
    try {
      const res = await adapter.testModel(key, modelId, undefined, cfg);
      if (res.ok) {
        apiKeyVault.set(tpl.id, {
          ...session!,
          testedModel: modelId,
        });
        setPlatformFeedback((prev) => ({
          ...prev,
          [tpl.id]: {
            ok: true,
            text: `Test passed for "${modelId}" in ${res.latencyMs}ms (${res.sample || 'OK'}).`,
          },
        }));
      } else {
        setPlatformFeedback((prev) => ({
          ...prev,
          [tpl.id]: {
            ok: false,
            text: res.error || `Test failed for "${modelId}".`,
          },
        }));
      }
    } finally {
      setPlatformBusy((b) => ({ ...b, [tpl.id]: null }));
    }
  };

  const handleSetPlatformDefault = async (tpl: ProviderTemplateRecord) => {
    if (!firebaseUser || !profile) return;
    const session = apiKeyVault.get(tpl.id);
    // Clear any default custom connection flags cleanly
    if (connections.some((c) => c.isDefault)) {
      await setDefaultUserAiConnection(firebaseUser.uid, '__none__').catch(() => {});
    }
    await updateUserDisplayName(firebaseUser.uid, profile.name, {
      defaultProvider: tpl.id,
      defaultConnectionId: '',
      ...(session?.selectedModel ? { defaultModel: session.selectedModel } : {}),
    });
    await Promise.all([refreshUserData(), loadAll()]);
    setPlatformFeedback((prev) => ({
      ...prev,
      [tpl.id]: {
        ok: true,
        text: `${tpl.name} set as your default AI Studio provider.`,
      },
    }));
  };

  const handleClearPlatformKey = (tpl: ProviderTemplateRecord) => {
    apiKeyVault.remove(tpl.id);
    setPlatformKeyInputs((prev) => ({ ...prev, [tpl.id]: '' }));
    setPlatformFeedback((prev) => ({
      ...prev,
      [tpl.id]: {
        ok: true,
        text: `Cleared ${tpl.name} session key from browser vault.`,
      },
    }));
  };

  // ---------------------------------------------------------------------------
  // User-Added Custom Provider Modal Form Helpers (Full Freedom)
  // ---------------------------------------------------------------------------

  const openAddCustomProvider = () => {
    if (!canUserCreateCustomProvider(isPremium, customProvidersAllowed)) {
      setPremiumGateOpen(true);
      return;
    }
    setFormState({
      ...emptyCustomForm(),
      isDefault: false,
    });
    setShowFormKey(false);
    setShowAdvancedFields(false);
    setFormModelFilter('');
    setFormFeedback(null);
  };

  const openEditCustomConnection = (conn: AIConnectionProfile) => {
    if (!isEditableConnectionProfile(conn)) return;
    const existingSession = apiKeyVault.get(conn.id);
    setFormState({
      editingId: conn.id,
      isCustom: true,
      templateId: 'custom',
      providerName: conn.providerName,
      category: 'custom',
      name: conn.name,
      baseUrl: conn.baseUrl,
      compatibilityType: conn.compatibilityType,
      apiKey: existingSession?.apiKey || '',
      modelsEndpoint: conn.modelsEndpoint || '/models',
      chatEndpoint: conn.chatEndpoint || '/chat/completions',
      apiVersion: conn.apiVersion || '',
      authHeaderName: conn.authHeaderName || 'Authorization',
      authPrefix: conn.authPrefix ?? 'Bearer ',
      customHeadersText: conn.customHeaders
        ? JSON.stringify(conn.customHeaders, null, 2)
        : '',
      description: conn.description || '',
      selectedModel: conn.selectedModel || '',
      manualModelId: conn.manualModelId || '',
      isDefault: Boolean(conn.isDefault),
      verified: Boolean(existingSession?.verified || conn.status === 'connected'),
      models: existingSession?.models || [],
      status: conn.status,
      lastError: conn.lastError,
    });
    setShowFormKey(false);
    setShowAdvancedFields(true);
    setFormModelFilter('');
    setFormFeedback(null);
    setOpenMenuId(null);
  };

  const buildFormEndpointConfig = (
    st: ConnectionFormState
  ): { config?: ProviderConnectionConfig; error?: string } => {
    const urlCheck = validateProviderBaseUrl(st.baseUrl, { allowEmpty: false });
    if (!urlCheck.valid) {
      return { error: urlCheck.error };
    }
    let parsedHeaders: Record<string, string> | undefined;
    try {
      parsedHeaders = parseHeadersText(st.customHeadersText);
    } catch {
      return {
        error:
          'Custom Headers must be valid JSON (e.g. {"X-Org": "team"}) or Header: Value lines.',
      };
    }
    return {
      config: {
        connectionId: st.editingId,
        compatibilityType: st.compatibilityType,
        baseUrl: urlCheck.normalizedUrl,
        modelsEndpoint: st.modelsEndpoint.trim() || '/models',
        chatEndpoint:
          st.chatEndpoint.trim() ||
          (st.compatibilityType === 'anthropic_compatible'
            ? '/messages'
            : '/chat/completions'),
        apiVersion: st.apiVersion.trim() || undefined,
        authHeaderName: st.authHeaderName.trim() || 'Authorization',
        authPrefix: st.authPrefix,
        customHeaders: parsedHeaders,
      },
    };
  };

  const handleFormVerifyAndLoad = async (loadModelsToo: boolean) => {
    if (!formState) return;
    const epRes = buildFormEndpointConfig(formState);
    if (!epRes.config) {
      setFormFeedback({ ok: false, text: epRes.error || 'Invalid configuration.' });
      return;
    }

    const key = formState.apiKey.trim();
    if (!key) {
      setFormFeedback({ ok: false, text: 'Enter an API key before verifying.' });
      return;
    }

    const adapter = createUniversalProviderAdapter({
      id: 'custom',
      name: formState.providerName || formState.name || 'Custom Provider',
      connectionConfig: epRes.config,
    });

    setFormBusy(loadModelsToo ? 'models' : 'verify');
    setFormFeedback(null);

    try {
      const check = await adapter.validateKey(key, undefined, epRes.config);
      if (!check.valid) {
        const classified = adapter.classifyError(
          new Error(check.error || 'Verification failed')
        );
        const nextStatus = mapErrorToConnectionStatus(classified.category, check.error);
        setFormState((prev) =>
          prev ? { ...prev, verified: false, status: nextStatus, lastError: check.error } : prev
        );
        setFormFeedback({
          ok: false,
          text:
            check.error ||
            'Verification failed. If this endpoint does not expose /models, enter a Manual Model ID below and click Test Model.',
          details: classified,
        });
        return;
      }

      if (loadModelsToo) {
        const models = await adapter.listModels(key, undefined, epRes.config);
        const compat = models.filter((m) => m.isCompatibleForCodeGen !== false);
        const preferred =
          (formState.selectedModel &&
            models.some((m) => m.id === formState.selectedModel) &&
            formState.selectedModel) ||
          compat[0]?.id ||
          models[0]?.id ||
          formState.manualModelId;

        setFormState((prev) =>
          prev
            ? {
                ...prev,
                verified: true,
                models,
                selectedModel: preferred || prev.selectedModel,
                status: 'connected',
                lastError: undefined,
              }
            : prev
        );
        setFormFeedback({
          ok: true,
          text: `Connection verified (${epRes.config.baseUrl}). Loaded ${models.length} models.`,
        });
      } else {
        setFormState((prev) =>
          prev ? { ...prev, verified: true, status: 'connected', lastError: undefined } : prev
        );
        setFormFeedback({
          ok: true,
          text:
            check.rateLimitInfo?.usageSummary ||
            `Connection verified against ${epRes.config.baseUrl}. Click "Load Available Models" or enter a Model ID.`,
        });
      }
    } catch (err) {
      const classified = adapter.classifyError(err);
      const nextStatus = mapErrorToConnectionStatus(classified.category, classified.message);
      setFormState((prev) =>
        prev
          ? { ...prev, verified: false, status: nextStatus, lastError: classified.message }
          : prev
      );
      setFormFeedback({
        ok: false,
        text: classified.message,
        details: classified,
      });
    } finally {
      setFormBusy(null);
    }
  };

  const handleFormTestModel = async () => {
    if (!formState) return;
    const epRes = buildFormEndpointConfig(formState);
    if (!epRes.config) {
      setFormFeedback({ ok: false, text: epRes.error || 'Invalid configuration.' });
      return;
    }
    const targetModel = (
      formState.manualModelId.trim() || formState.selectedModel.trim()
    ).trim();
    if (!targetModel) {
      setFormFeedback({
        ok: false,
        text: 'Select a model or enter a Manual Model ID first.',
      });
      return;
    }
    const key = formState.apiKey.trim();
    if (!key) {
      setFormFeedback({ ok: false, text: 'Enter your API key to test this model.' });
      return;
    }

    const adapter = createUniversalProviderAdapter({
      id: 'custom',
      name: formState.providerName || formState.name || 'Custom Provider',
      connectionConfig: epRes.config,
    });
    setFormBusy('test');
    setFormFeedback(null);
    try {
      const res = await adapter.testModel(key, targetModel, undefined, epRes.config);
      if (res.ok) {
        setFormState((prev) =>
          prev
            ? {
                ...prev,
                verified: true,
                selectedModel: targetModel,
                status: 'connected',
                lastError: undefined,
              }
            : prev
        );
        setFormFeedback({
          ok: true,
          text: `Model "${targetModel}" responded cleanly in ${res.latencyMs}ms (${res.sample || 'OK'}).`,
        });
      } else {
        setFormFeedback({
          ok: false,
          text: res.error || `Test failed for "${targetModel}".`,
        });
      }
    } finally {
      setFormBusy(null);
    }
  };

  const handleSaveConnectionForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !formState) return;
    if (!canUserCreateCustomProvider(isPremium, customProvidersAllowed) && !formState.editingId) {
      setPremiumGateOpen(true);
      return;
    }

    const epRes = buildFormEndpointConfig(formState);
    if (!epRes.config) {
      setFormFeedback({ ok: false, text: epRes.error || 'Invalid Base API URL.' });
      return;
    }

    const chosenModel = (
      formState.manualModelId.trim() || formState.selectedModel.trim()
    ).trim();
    if (!formState.name.trim() || !formState.providerName.trim()) {
      setFormFeedback({
        ok: false,
        text: 'Both Provider Display Name and Connection Name are required.',
      });
      return;
    }

    const existingModels = [...formState.models];
    if (chosenModel && !existingModels.some((m) => m.id === chosenModel)) {
      existingModels.unshift({
        id: chosenModel,
        name: chosenModel,
        provider: 'custom',
        supportsStreaming: formState.compatibilityType !== 'custom_http',
      });
    }

    setFormBusy('save');
    setFormFeedback(null);

    try {
      const saved = await saveUserAiConnection(
        firebaseUser.uid,
        {
          id: formState.editingId,
          name: formState.name.trim(),
          templateId: 'custom',
          providerName: formState.providerName.trim(),
          category: 'custom',
          baseUrl: epRes.config.baseUrl,
          compatibilityType: formState.compatibilityType,
          modelsEndpoint: epRes.config.modelsEndpoint || '/models',
          chatEndpoint: epRes.config.chatEndpoint || '/chat/completions',
          apiVersion: epRes.config.apiVersion,
          authHeaderName: epRes.config.authHeaderName || 'Authorization',
          authPrefix: epRes.config.authPrefix ?? 'Bearer ',
          customHeaders: epRes.config.customHeaders,
          description: formState.description.trim() || undefined,
          selectedModel: chosenModel,
          manualModelId: formState.manualModelId.trim() || undefined,
          status: formState.verified ? 'connected' : formState.status,
          lastError: formState.lastError,
          supportedCapabilities: {
            streaming: formState.compatibilityType !== 'custom_http',
            modelDiscovery: true,
          },
          isDefault: formState.isDefault,
        },
        customProvidersAllowed
      );

      const trimmedKey = formState.apiKey.trim();
      const existingVault = apiKeyVault.get(saved.id);
      if (trimmedKey || formState.verified || existingVault) {
        apiKeyVault.set(saved.id, {
          apiKey: trimmedKey || existingVault?.apiKey || '',
          verified: formState.verified || Boolean(existingVault?.verified),
          models: existingModels.length > 0 ? existingModels : existingVault?.models || [],
          selectedModel: chosenModel || existingVault?.selectedModel || '',
          testedModel: formState.verified ? chosenModel : existingVault?.testedModel,
          rateLimitInfo: existingVault?.rateLimitInfo,
        });
      }

      if (formState.isDefault && profile) {
        await updateUserDisplayName(firebaseUser.uid, profile.name, {
          defaultConnectionId: saved.id,
          defaultProvider: 'custom',
          ...(chosenModel ? { defaultModel: chosenModel } : {}),
        }).catch(() => {});
        await refreshUserData().catch(() => {});
      }

      setFormState(null);
      await loadAll();
      setCardFeedback((prev) => ({
        ...prev,
        [saved.id]: {
          ok: true,
          text: `Saved "${saved.name}". API key remains exclusively in browser memory.`,
        },
      }));
    } catch (err) {
      setFormFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Unable to save custom provider.',
      });
    } finally {
      setFormBusy(null);
    }
  };

  // ---------------------------------------------------------------------------
  // Saved Custom Connection Card Actions
  // ---------------------------------------------------------------------------

  const handleCardVerifyAndRefresh = async (
    conn: AIConnectionProfile,
    refreshModels = true
  ) => {
    if (!firebaseUser) return;
    setOpenMenuId(null);
    const session = apiKeyVault.get(conn.id);
    const key = session?.apiKey?.trim() || '';

    if (!key) {
      setKeySwapTarget(conn);
      setKeySwapValue('');
      setKeySwapError('Enter the API key for this browser session to verify.');
      return;
    }

    const cfg = buildConnectionConfigFromProfile(conn);
    const adapter = createUniversalProviderAdapter({
      id: conn.templateId,
      name: conn.name,
      connectionConfig: cfg,
    });
    setCardBusyId(conn.id);

    try {
      const check = await adapter.validateKey(key, undefined, cfg);
      if (!check.valid) {
        const classified = adapter.classifyError(
          new Error(check.error || 'Verification failed')
        );
        const nextStatus = mapErrorToConnectionStatus(classified.category, check.error);
        await touchAiConnectionState(firebaseUser.uid, conn.id, {
          status: nextStatus,
          lastError: check.error,
        });
        setCardFeedback((prev) => ({
          ...prev,
          [conn.id]: { ok: false, text: check.error || 'Verification failed.' },
        }));
        await loadAll();
        return;
      }

      let models = session?.models || [];
      if (refreshModels) {
        models = await adapter.listModels(key, undefined, cfg);
      }
      const selectedModel =
        (conn.selectedModel && models.some((m) => m.id === conn.selectedModel)
          ? conn.selectedModel
          : undefined) ||
        models.find((m) => m.isCompatibleForCodeGen !== false)?.id ||
        conn.selectedModel;

      apiKeyVault.set(conn.id, {
        apiKey: key,
        verified: true,
        models,
        selectedModel: selectedModel || '',
        rateLimitInfo: check.rateLimitInfo,
      });

      await touchAiConnectionState(firebaseUser.uid, conn.id, {
        status: 'connected',
        lastError: '',
        selectedModel: selectedModel || conn.selectedModel,
      });

      setCardFeedback((prev) => ({
        ...prev,
        [conn.id]: {
          ok: true,
          text: refreshModels
            ? `Verified & loaded ${models.length} models.`
            : check.rateLimitInfo?.usageSummary || 'Connection verified.',
        },
      }));
      await loadAll();
    } catch (err) {
      const classified = adapter.classifyError(err);
      const nextStatus = mapErrorToConnectionStatus(classified.category, classified.message);
      await touchAiConnectionState(firebaseUser.uid, conn.id, {
        status: nextStatus,
        lastError: classified.message,
      });
      setCardFeedback((prev) => ({
        ...prev,
        [conn.id]: { ok: false, text: classified.message },
      }));
      await loadAll();
    } finally {
      setCardBusyId(null);
    }
  };

  const handleCardTestModel = async (conn: AIConnectionProfile) => {
    const session = apiKeyVault.get(conn.id);
    const key = session?.apiKey?.trim() || '';
    const modelId = (
      session?.selectedModel ||
      conn.selectedModel ||
      conn.manualModelId ||
      ''
    ).trim();
    if (!key) {
      setKeySwapTarget(conn);
      setKeySwapValue('');
      setKeySwapError('Enter your API key in this browser session to test the model.');
      return;
    }
    if (!modelId) {
      setCardFeedback((prev) => ({
        ...prev,
        [conn.id]: { ok: false, text: 'Select or set a model first.' },
      }));
      return;
    }

    const cfg = buildConnectionConfigFromProfile(conn);
    const adapter = createUniversalProviderAdapter({
      id: conn.templateId,
      name: conn.name,
      connectionConfig: cfg,
    });
    setCardTestingId(conn.id);
    try {
      const res = await adapter.testModel(key, modelId, undefined, cfg);
      if (res.ok) {
        apiKeyVault.set(conn.id, {
          ...session!,
          selectedModel: modelId,
          testedModel: modelId,
        });
        setCardFeedback((prev) => ({
          ...prev,
          [conn.id]: {
            ok: true,
            text: `Test passed for "${modelId}" in ${res.latencyMs}ms (${res.sample || 'OK'}).`,
          },
        }));
      } else {
        setCardFeedback((prev) => ({
          ...prev,
          [conn.id]: {
            ok: false,
            text: res.error || `Test failed for "${modelId}".`,
          },
        }));
      }
    } finally {
      setCardTestingId(null);
    }
  };

  const handleDuplicateConnection = async (conn: AIConnectionProfile) => {
    if (!firebaseUser || !isEditableConnectionProfile(conn)) return;
    setOpenMenuId(null);
    if (!customProvidersAllowed) {
      setPremiumGateOpen(true);
      return;
    }
    await saveUserAiConnection(
      firebaseUser.uid,
      {
        name: `${conn.name} (Copy)`,
        templateId: conn.templateId,
        providerName: conn.providerName,
        category: 'custom',
        baseUrl: conn.baseUrl,
        compatibilityType: conn.compatibilityType,
        modelsEndpoint: conn.modelsEndpoint,
        chatEndpoint: conn.chatEndpoint,
        apiVersion: conn.apiVersion,
        authHeaderName: conn.authHeaderName,
        authPrefix: conn.authPrefix,
        customHeaders: conn.customHeaders,
        description: conn.description,
        selectedModel: conn.selectedModel,
        manualModelId: conn.manualModelId,
        status: 'unverified',
        isDefault: false,
      },
      customProvidersAllowed
    );
    await loadAll();
  };

  const handleDeleteConnection = async (conn: AIConnectionProfile) => {
    if (!firebaseUser) return;
    setOpenMenuId(null);
    await deleteUserAiConnection(firebaseUser.uid, conn.id);
    apiKeyVault.remove(conn.id);
    if (profile?.preferences?.defaultConnectionId === conn.id) {
      await updateUserDisplayName(firebaseUser.uid, profile.name, {
        defaultConnectionId: '',
        defaultProvider: 'gemini',
      }).catch(() => {});
      await refreshUserData().catch(() => {});
    }
    await loadAll();
  };

  const handleSwapKeySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !keySwapTarget) return;
    const trimmed = keySwapValue.trim();
    if (!trimmed) return;
    setKeySwapBusy(true);
    setKeySwapError(null);
    const cfg = buildConnectionConfigFromProfile(keySwapTarget);
    const adapter = createUniversalProviderAdapter({
      id: keySwapTarget.templateId,
      name: keySwapTarget.name,
      connectionConfig: cfg,
    });
    try {
      const check = await adapter.validateKey(trimmed, undefined, cfg);
      if (!check.valid) {
        setKeySwapError(check.error || 'Key verification failed.');
        return;
      }
      const models = await adapter.listModels(trimmed, undefined, cfg).catch(() => []);
      const nextModel =
        (keySwapTarget.selectedModel &&
          models.some((m) => m.id === keySwapTarget.selectedModel) &&
          keySwapTarget.selectedModel) ||
        models.find((m) => m.isCompatibleForCodeGen !== false)?.id ||
        keySwapTarget.selectedModel;

      apiKeyVault.set(keySwapTarget.id, {
        apiKey: trimmed,
        verified: true,
        models,
        selectedModel: nextModel,
        rateLimitInfo: check.rateLimitInfo,
      });
      await touchAiConnectionState(firebaseUser.uid, keySwapTarget.id, {
        status: 'connected',
        lastError: '',
        selectedModel: nextModel,
      });
      setCardFeedback((prev) => ({
        ...prev,
        [keySwapTarget.id]: {
          ok: true,
          text: `API key updated in browser vault (${maskApiKey(trimmed)}).`,
        },
      }));
      setKeySwapTarget(null);
      setKeySwapValue('');
      await loadAll();
    } catch (err) {
      setKeySwapError(adapter.normalizeError(err));
    } finally {
      setKeySwapBusy(false);
    }
  };

  const modalFilteredModels = useMemo(() => {
    if (!formState) return [];
    const q = formModelFilter.trim().toLowerCase();
    return formState.models.filter(
      (m) => m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q)
    );
  }, [formState, formModelFilter]);

  const formBaseUrlCheck = useMemo(() => {
    if (!formState) return null;
    if (!formState.baseUrl.trim()) return null;
    return validateProviderBaseUrl(formState.baseUrl, { allowEmpty: false });
  }, [formState?.baseUrl]);

  return (
    <AppShell
      title="AI Providers & API Keys"
      breadcrumb="Settings / AI Connections"
      actions={
        <button
          type="button"
          onClick={openAddCustomProvider}
          className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90"
        >
          {customProvidersAllowed ? <Plus className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
          <span>Add Custom Provider</span>
        </button>
      }
    >
      {/* Top Vault Security & Persistence Banner */}
      <div className="mb-8 grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50 flex items-start gap-3">
          <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
          <div className="text-xs text-zinc-700 dark:text-zinc-300 space-y-1.5 leading-relaxed">
            <p className="font-semibold text-zinc-950 dark:text-zinc-50">
              Zero-Leak Architecture · All Gateways Routed via Backend Proxy
            </p>
            <p>
              Preconfigured and Administrator-added providers are locked BYOK integrations — simply enter your key, auto-load models, and test them. <strong>API keys never touch Firebase RTDB</strong> and route cleanly via <code className="font-mono">/api/ai/*</code>.
            </p>
          </div>
        </div>

        <div className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50 flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <KeyRound className="w-5 h-5 text-zinc-700 dark:text-zinc-300 shrink-0 mt-0.5" />
            <div className="text-xs text-zinc-700 dark:text-zinc-300 space-y-1">
              <p className="font-semibold text-zinc-950 dark:text-zinc-50">
                Browser Key Vault:{' '}
                <span className="font-mono">
                  {localPersistEnabled
                    ? 'Persistent Browser Storage (Opt-In)'
                    : 'Session-Only (Recommended)'}
                </span>
              </p>
              <p>
                {localPersistEnabled
                  ? 'API keys stay in browser localStorage across restarts on this device until cleared or signed out.'
                  : 'Keys stay in RAM & sessionStorage and automatically wipe when you close your tab or sign out.'}
              </p>
            </div>
          </div>
          <div className="shrink-0">
            {localPersistEnabled ? (
              <button
                type="button"
                onClick={() => apiKeyVault.setLocalPersistenceConsent(false, false)}
                className="px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-[11px] font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900"
              >
                Switch to Session-Only
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setPersistAckChecked(false);
                  setPersistModalOpen(true);
                }}
                className="px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-[11px] font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900"
              >
                Remember Keys Locally
              </button>
            )}
          </div>
        </div>
      </div>

      {/* SECTION 1: PLATFORM & ADMIN AI PROVIDERS (LOCKED, NON-EDITABLE BYOK) */}
      <section aria-labelledby="platform-providers-heading" className="mb-12 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="platform-providers-heading" className="font-display text-lg font-bold">
              Platform AI Providers &amp; Gateways
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Preconfigured &amp; admin-managed providers are non-editable. Paste your API key to load all available models automatically and test any model.
            </p>
          </div>
          <input
            type="search"
            value={catSearch}
            onChange={(e) => setCatSearch(e.target.value)}
            placeholder="Search platform providers…"
            className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs w-56"
          />
        </div>

        <div className="flex flex-wrap gap-1.5 text-xs">
          {(
            [
              ['all', 'All Providers'],
              ['official', 'Official Providers'],
              ['gateway', 'API Gateways'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setCatCategoryFilter(id)}
              className={`px-3 py-1.5 rounded-lg border font-medium ${
                catCategoryFilter === id
                  ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 border-zinc-950 dark:border-white'
                  : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {visiblePlatformProviders.map((tpl) => {
            const session = sessions[tpl.id];
            const isGemini = tpl.id === 'gemini';
            const hasSessionKey = Boolean(session?.apiKey?.trim());
            const isVerified = Boolean(session?.verified);
            const busyMode = platformBusy[tpl.id] || null;
            const fb = platformFeedback[tpl.id];
            const modelSearch = (platformModelFilters[tpl.id] || '').trim().toLowerCase();
            const availableModels = session?.models || [];
            const filteredModels = availableModels.filter(
              (m) =>
                !modelSearch ||
                m.id.toLowerCase().includes(modelSearch) ||
                m.name.toLowerCase().includes(modelSearch)
            );
            const isDefaultProvider =
              !profile?.preferences?.defaultConnectionId &&
              (profile?.preferences?.defaultProvider || 'gemini') === tpl.id;

            return (
              <article
                key={tpl.id}
                className="p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 flex flex-col justify-between gap-4 text-xs"
              >
                <div className="space-y-3">
                  {/* Card Header */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Server className="w-4 h-4 text-zinc-700 dark:text-zinc-300 shrink-0" />
                        <h3 className="font-display text-base font-bold">{tpl.name}</h3>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-[10px] font-mono text-zinc-600 dark:text-zinc-400">
                          <Lock className="w-2.5 h-2.5" />
                          <span>Locked</span>
                        </span>
                        {isDefaultProvider && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-[10px] font-semibold">
                            <Star className="w-2.5 h-2.5" />
                            <span>Default</span>
                          </span>
                        )}
                      </div>
                      <p className="font-mono text-[11px] text-zinc-500 break-all">
                        {tpl.baseUrl} · {compatibilityLabel(tpl.compatibilityType)}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={`px-2 py-0.5 rounded border text-[10px] font-mono font-semibold ${
                          isVerified
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900'
                            : 'bg-zinc-100 text-zinc-700 border-zinc-200 dark:bg-zinc-900 dark:text-zinc-300 dark:border-zinc-800'
                        }`}
                      >
                        {isVerified
                          ? isGemini && !hasSessionKey
                            ? 'SERVER KEY'
                            : 'CONNECTED'
                          : 'NOT SET'}
                      </span>
                    </div>
                  </div>

                  <p className="text-zinc-600 dark:text-zinc-400 leading-relaxed">
                    {tpl.description}
                  </p>

                  {/* Locked Inline API Key Input */}
                  <div className="space-y-2 pt-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-zinc-700 dark:text-zinc-300">
                        {hasSessionKey
                          ? `Session Key Loaded: ${maskApiKey(session!.apiKey)}`
                          : isGemini
                            ? 'Optional Personal Gemini Key (Server Default Ready)'
                            : `Enter ${tpl.name} API Key`}
                      </span>
                      {tpl.docsUrl && (
                        <a
                          href={tpl.docsUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-zinc-500 hover:text-zinc-950 dark:hover:text-zinc-50"
                        >
                          <span>Docs</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2">
                      <div className="relative flex-1">
                        <input
                          type={platformKeyShow[tpl.id] ? 'text' : 'password'}
                          value={platformKeyInputs[tpl.id] || ''}
                          onChange={(e) =>
                            setPlatformKeyInputs((p) => ({
                              ...p,
                              [tpl.id]: e.target.value,
                            }))
                          }
                          placeholder={
                            isGemini
                              ? 'Paste personal Gemini key (optional)'
                              : `Paste ${tpl.name} API key`
                          }
                          className="w-full h-9 pl-3 pr-8 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setPlatformKeyShow((p) => ({ ...p, [tpl.id]: !p[tpl.id] }))
                          }
                          aria-label={`Toggle ${tpl.name} key visibility`}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400"
                        >
                          {platformKeyShow[tpl.id] ? (
                            <EyeOff className="w-3.5 h-3.5" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>

                      <button
                        type="button"
                        disabled={busyMode !== null}
                        onClick={() => handlePlatformVerifyAndLoad(tpl, false)}
                        className="h-9 px-3.5 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold whitespace-nowrap disabled:opacity-50"
                      >
                        {busyMode === 'verify'
                          ? 'Loading Models…'
                          : isVerified
                            ? 'Verify & Refresh Models'
                            : 'Verify & Load Models'}
                      </button>

                      {isGemini && hasSessionKey && (
                        <button
                          type="button"
                          disabled={busyMode !== null}
                          onClick={() => handlePlatformVerifyAndLoad(tpl, true)}
                          className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900 whitespace-nowrap"
                        >
                          Use Server Key
                        </button>
                      )}

                      {!isGemini && hasSessionKey && (
                        <button
                          type="button"
                          onClick={() => handleClearPlatformKey(tpl)}
                          className="h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-500 hover:text-red-600 font-semibold"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Automatically Loaded Available Models + Direct Test Model */}
                  {availableModels.length > 0 && (
                    <div className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-900/50 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[11px]">
                          Available Models ({availableModels.length})
                        </span>
                        {availableModels.length > 12 && (
                          <input
                            type="search"
                            value={platformModelFilters[tpl.id] || ''}
                            onChange={(e) =>
                              setPlatformModelFilters((p) => ({
                                ...p,
                                [tpl.id]: e.target.value,
                              }))
                            }
                            placeholder="Filter models…"
                            className="h-7 px-2 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-[11px] w-40"
                          />
                        )}
                      </div>

                      <div className="flex flex-col sm:flex-row gap-2">
                        <select
                          aria-label={`${tpl.name} available models`}
                          value={session?.selectedModel || ''}
                          onChange={(e) =>
                            handlePlatformSelectModel(tpl.id, e.target.value)
                          }
                          className="flex-1 min-w-0 h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono text-[11px]"
                        >
                          {filteredModels.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name !== m.id ? `${m.name} (${m.id})` : m.id}
                              {m.isCompatibleForCodeGen === false ? ' [Non-CodeGen]' : ''}
                              {m.contextLength ? ` · ${m.contextLength.toLocaleString()} ctx` : ''}
                            </option>
                          ))}
                        </select>

                        <button
                          type="button"
                          disabled={busyMode !== null || !session?.selectedModel}
                          onClick={() => handlePlatformTestModel(tpl)}
                          className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900 whitespace-nowrap disabled:opacity-50"
                        >
                          <Play className="w-3 h-3" />
                          <span>{busyMode === 'test' ? 'Testing…' : 'Test Model'}</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {fb && (
                    <div
                      className={`p-2.5 rounded-lg border flex items-start gap-2 ${
                        fb.ok
                          ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200'
                          : 'border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300'
                      }`}
                    >
                      {fb.ok ? (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      ) : (
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      )}
                      <div className="space-y-1">
                        {fb.details && (
                          <span className="inline-block px-1.5 py-0.5 rounded bg-red-100 dark:bg-red-900/60 text-[10px] font-mono uppercase font-semibold">
                            {formatCategoryBadge(fb.details.category)}
                          </span>
                        )}
                        <p>{fb.text}</p>
                      </div>
                    </div>
                  )}
                </div>

                <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-zinc-500 capitalize">
                    {tpl.category === 'official' ? 'Official Platform Provider' : 'Platform Gateway'}
                  </span>
                  {!isDefaultProvider ? (
                    <button
                      type="button"
                      onClick={() => handleSetPlatformDefault(tpl)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-zinc-200 dark:border-zinc-800 font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900"
                    >
                      <Star className="w-3 h-3" />
                      <span>Set as Default</span>
                    </button>
                  ) : (
                    <span className="font-mono text-zinc-600 dark:text-zinc-400">
                      Active Studio Default
                    </span>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* SECTION 2: USER-ADDED CUSTOM AI PROVIDERS (FULL FREEDOM) */}
      <section aria-labelledby="custom-providers-heading" className="mb-10 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="custom-providers-heading" className="font-display text-lg font-bold">
              My Custom AI Providers ({customConnections.length})
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Full freedom for providers you add yourself — edit Base URLs, compatibility adapters, endpoints, custom headers, swap keys, test models, duplicate, or delete anytime.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {customConnections.length > 0 && (
              <input
                type="search"
                value={customSearch}
                onChange={(e) => setCustomSearch(e.target.value)}
                placeholder="Search custom providers…"
                className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs w-52"
              />
            )}
            <button
              type="button"
              onClick={openAddCustomProvider}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90"
            >
              {customProvidersAllowed ? <Plus className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
              <span>Add Custom Provider</span>
            </button>
          </div>
        </div>

        {customConnections.length === 0 ? (
          <div className="p-8 rounded-xl border border-dashed border-zinc-300 dark:border-zinc-700 text-center space-y-2 text-xs">
            <p className="font-semibold text-zinc-900 dark:text-zinc-100">
              No user-added custom AI providers yet
            </p>
            <p className="text-zinc-500 max-w-md mx-auto">
              Need an enterprise gateway, local Ollama/vLLM server, Anyscale deployment, or custom LLM proxy? Click &ldquo;Add Custom Provider&rdquo; to configure any endpoint with full control.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {customConnections.map((conn) => {
              const session = sessions[conn.id];
              const hasSessionKey = Boolean(session?.apiKey?.trim());
              const permCheck = canUserUseConnection(
                conn,
                templatesMap,
                isPremium,
                customProvidersAllowed
              );
              const fb = cardFeedback[conn.id];
              const effectiveStatus: ProviderConnectionStatus =
                hasSessionKey && session?.verified ? 'connected' : conn.status;
              const availableModels = session?.models || [];
              const currentModel =
                session?.selectedModel || conn.selectedModel || conn.manualModelId || '';

              return (
                <article
                  key={conn.id}
                  className="p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 space-y-3 text-xs relative"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-display text-base font-bold truncate">
                          {conn.name}
                        </h3>
                        {conn.isDefault && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-[10px] font-semibold">
                            <Star className="w-2.5 h-2.5" />
                            <span>Default</span>
                          </span>
                        )}
                        <span
                          className={`px-2 py-0.5 rounded border text-[10px] font-mono font-semibold ${statusBadgeStyle(
                            effectiveStatus
                          )}`}
                        >
                          {formatConnectionStatusLabel(effectiveStatus)}
                        </span>
                      </div>
                      <p className="text-zinc-500 dark:text-zinc-400">
                        {conn.providerName} · Custom · {compatibilityLabel(conn.compatibilityType)}
                      </p>
                    </div>

                    {/* Three-dot Full Management Menu */}
                    <div className="relative shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setOpenMenuId((cur) => (cur === conn.id ? null : conn.id))
                        }
                        aria-label={`Actions for ${conn.name}`}
                        className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-900"
                      >
                        <MoreVertical className="w-4 h-4" />
                      </button>
                      {openMenuId === conn.id && (
                        <div className="absolute right-0 mt-1 w-52 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 shadow-xl py-1 z-30">
                          <button
                            type="button"
                            onClick={() => openEditCustomConnection(conn)}
                            className="w-full px-3 py-2 text-left hover:bg-zinc-100 dark:hover:bg-zinc-900 flex items-center gap-2"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Edit Provider &amp; Endpoints</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setKeySwapTarget(conn);
                              setKeySwapValue('');
                              setKeySwapError(null);
                              setOpenMenuId(null);
                            }}
                            className="w-full px-3 py-2 text-left hover:bg-zinc-100 dark:hover:bg-zinc-900 flex items-center gap-2"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            <span>Change API Key</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCardVerifyAndRefresh(conn, false)}
                            className="w-full px-3 py-2 text-left hover:bg-zinc-100 dark:hover:bg-zinc-900 flex items-center gap-2"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Verify Connection</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCardVerifyAndRefresh(conn, true)}
                            className="w-full px-3 py-2 text-left hover:bg-zinc-100 dark:hover:bg-zinc-900 flex items-center gap-2"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            <span>Load Available Models</span>
                          </button>
                          {!conn.isDefault && firebaseUser && (
                            <button
                              type="button"
                              onClick={async () => {
                                setOpenMenuId(null);
                                await setDefaultUserAiConnection(firebaseUser.uid, conn.id);
                                if (profile) {
                                  await updateUserDisplayName(firebaseUser.uid, profile.name, {
                                    defaultConnectionId: conn.id,
                                    defaultProvider: 'custom',
                                  }).catch(() => {});
                                  await refreshUserData().catch(() => {});
                                }
                                await loadAll();
                              }}
                              className="w-full px-3 py-2 text-left hover:bg-zinc-100 dark:hover:bg-zinc-900 flex items-center gap-2"
                            >
                              <Star className="w-3.5 h-3.5" />
                              <span>Set as Default</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDuplicateConnection(conn)}
                            className="w-full px-3 py-2 text-left hover:bg-zinc-100 dark:hover:bg-zinc-900 flex items-center gap-2"
                          >
                            <Copy className="w-3.5 h-3.5" />
                            <span>Duplicate Config</span>
                          </button>
                          <div className="my-1 border-t border-zinc-200 dark:border-zinc-800" />
                          <button
                            type="button"
                            onClick={() => handleDeleteConnection(conn)}
                            className="w-full px-3 py-2 text-left text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 flex items-center gap-2"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Delete Custom Provider</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-3 rounded-lg bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200/80 dark:border-zinc-800 font-mono text-[11px]">
                    <div className="truncate">
                      <span className="text-zinc-500">URL: </span>
                      <span>{conn.baseUrl}</span>
                    </div>
                    <div className="truncate">
                      <span className="text-zinc-500">Model: </span>
                      <span>{currentModel || 'Not selected'}</span>
                    </div>
                    <div className="truncate">
                      <span className="text-zinc-500">Key: </span>
                      <span>
                        {hasSessionKey ? maskApiKey(session!.apiKey) : 'Session key not loaded'}
                      </span>
                    </div>
                    <div className="truncate">
                      <span className="text-zinc-500">Endpoints: </span>
                      <span>
                        {conn.modelsEndpoint} · {conn.chatEndpoint}
                      </span>
                    </div>
                  </div>

                  {/* Quick Model Selector + Test Button on Custom Card */}
                  {availableModels.length > 0 && (
                    <div className="flex flex-col sm:flex-row gap-2">
                      <select
                        value={currentModel}
                        onChange={async (e) => {
                          const nextModel = e.target.value;
                          if (session) {
                            apiKeyVault.set(conn.id, {
                              ...session,
                              selectedModel: nextModel,
                            });
                          }
                          if (firebaseUser) {
                            await touchAiConnectionState(firebaseUser.uid, conn.id, {
                              selectedModel: nextModel,
                            });
                          }
                        }}
                        className="flex-1 min-w-0 h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono text-[11px]"
                      >
                        {availableModels.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.id}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={cardTestingId === conn.id}
                        onClick={() => handleCardTestModel(conn)}
                        className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900 whitespace-nowrap"
                      >
                        <Play className="w-3 h-3" />
                        <span>{cardTestingId === conn.id ? 'Testing…' : 'Test Model'}</span>
                      </button>
                    </div>
                  )}

                  {!permCheck.allowed && (
                    <div className="p-2.5 rounded-lg border border-amber-300 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 flex items-start gap-2">
                      <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <p>{permCheck.reason}</p>
                        {!customProvidersAllowed && (
                          <Link to="/pricing" className="inline-block font-semibold underline">
                            View Plans &amp; Upgrade →
                          </Link>
                        )}
                      </div>
                    </div>
                  )}

                  {fb && (
                    <div
                      className={`p-2.5 rounded-lg border flex items-start gap-2 ${
                        fb.ok
                          ? 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-800 dark:text-zinc-200'
                          : 'border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300'
                      }`}
                    >
                      {fb.ok ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                      ) : (
                        <AlertTriangle className="w-3.5 h-3.5 text-red-600 shrink-0 mt-0.5" />
                      )}
                      <span>{fb.text}</span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={cardBusyId === conn.id}
                        onClick={() => handleCardVerifyAndRefresh(conn, true)}
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900 disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`w-3 h-3 ${cardBusyId === conn.id ? 'animate-spin' : ''}`}
                        />
                        <span>{hasSessionKey ? 'Refresh Models' : 'Enter Key'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditCustomConnection(conn)}
                        className="h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900"
                      >
                        Edit / Manage
                      </button>
                      {availableModels.length === 0 && (
                        <button
                          type="button"
                          disabled={cardTestingId === conn.id}
                          onClick={() => handleCardTestModel(conn)}
                          className="inline-flex items-center gap-1 h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900"
                        >
                          <Play className="w-3 h-3" />
                          <span>{cardTestingId === conn.id ? 'Testing…' : 'Test'}</span>
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteConnection(conn)}
                      aria-label={`Delete ${conn.name}`}
                      className="p-1.5 rounded-lg text-zinc-400 hover:text-red-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {/* Legacy preconfigured saved profiles notice (locked: remove-only cleanup) */}
        {legacyLockedConnections.length > 0 && (
          <div className="mt-6 p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/40 space-y-2 text-xs">
            <p className="font-semibold flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5" />
              <span>Legacy Saved Platform Profiles (Non-Editable)</span>
            </p>
            <p className="text-zinc-500">
              Preconfigured platform providers now run directly in the Platform AI Providers section above. You can remove these legacy saved wrappers cleanly below.
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              {legacyLockedConnections.map((lc) => (
                <div
                  key={lc.id}
                  className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                >
                  <span className="font-medium">{lc.name}</span>
                  <span className="text-zinc-500 font-mono">({lc.providerName})</span>
                  <button
                    type="button"
                    onClick={() => handleDeleteConnection(lc)}
                    className="text-red-600 hover:underline font-semibold"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* ADD / EDIT CUSTOM PROVIDER MODAL (STRICTLY FOR CUSTOM PROVIDERS) */}
      {formState && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="conn-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 overflow-y-auto"
        >
          <form
            onSubmit={handleSaveConnectionForm}
            className="w-full max-w-2xl rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 space-y-5 text-xs shadow-2xl my-8 max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="conn-modal-title" className="font-display text-lg font-bold">
                  {formState.editingId
                    ? `Edit Custom Provider · ${formState.name}`
                    : 'Add Custom AI Provider / Endpoint'}
                </h2>
                <p className="text-zinc-500 mt-0.5">
                  Configure any OpenAI, Anthropic, Gemini, or custom HTTP API endpoint. API keys stay strictly in your browser vault &amp; proxy transport.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFormState(null)}
                aria-label="Close custom provider dialog"
                className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-semibold mb-1">
                  Provider Display Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={formState.providerName}
                  onChange={(e) =>
                    setFormState({ ...formState, providerName: e.target.value })
                  }
                  placeholder="e.g. My Gateway, Local Ollama, Anyscale"
                  className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">
                  Connection Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={formState.name}
                  onChange={(e) => setFormState({ ...formState, name: e.target.value })}
                  placeholder="e.g. Production LLM Gateway"
                  className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-semibold mb-1">
                  Base API URL <span className="text-red-500">*</span>
                </label>
                <input
                  type="url"
                  required
                  value={formState.baseUrl}
                  onChange={(e) => setFormState({ ...formState, baseUrl: e.target.value })}
                  placeholder="https://api.example.com/v1"
                  className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono"
                />
                {formBaseUrlCheck?.error && (
                  <p className="text-[11px] text-red-600 dark:text-red-400 mt-1">
                    {formBaseUrlCheck.error}
                  </p>
                )}
                {formBaseUrlCheck?.warning && (
                  <p className="text-[11px] text-amber-700 dark:text-amber-300 mt-1">
                    {formBaseUrlCheck.warning}
                  </p>
                )}
              </div>

              <div>
                <label className="block font-semibold mb-1">
                  API Compatibility Type <span className="text-red-500">*</span>
                </label>
                <select
                  value={formState.compatibilityType}
                  onChange={(e) => {
                    const nextType = e.target.value as ProviderCompatibilityType;
                    setFormState({
                      ...formState,
                      compatibilityType: nextType,
                      chatEndpoint:
                        nextType === 'anthropic_compatible'
                          ? '/messages'
                          : nextType === 'gemini_compatible'
                            ? '/models/{model}:generateContent'
                            : '/chat/completions',
                      authHeaderName:
                        nextType === 'anthropic_compatible'
                          ? 'x-api-key'
                          : nextType === 'gemini_compatible'
                            ? 'x-goog-api-key'
                            : 'Authorization',
                      authPrefix: nextType === 'openai_compatible' ? 'Bearer ' : '',
                    });
                  }}
                  className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                >
                  <option value="openai_compatible">OpenAI-Compatible (/chat/completions)</option>
                  <option value="anthropic_compatible">Anthropic-Compatible (/messages)</option>
                  <option value="gemini_compatible">Gemini-Compatible</option>
                  <option value="custom_http">Custom HTTP JSON Endpoint</option>
                </select>
              </div>
            </div>

            {/* API Key + Verify + Load Models */}
            <div className="space-y-2">
              <label className="block font-semibold">
                API Key <span className="text-red-500">*</span>
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1">
                  <input
                    type={showFormKey ? 'text' : 'password'}
                    required={!formState.editingId}
                    value={formState.apiKey}
                    onChange={(e) => setFormState({ ...formState, apiKey: e.target.value })}
                    placeholder="Paste your API key (stored strictly in browser vault)"
                    className="w-full h-10 pl-3 pr-9 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowFormKey((s) => !s)}
                    aria-label={showFormKey ? 'Hide API key' : 'Show API key'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400"
                  >
                    {showFormKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <button
                  type="button"
                  disabled={formBusy !== null}
                  onClick={() => handleFormVerifyAndLoad(false)}
                  className="h-10 px-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900 whitespace-nowrap disabled:opacity-50"
                >
                  {formBusy === 'verify' ? 'Verifying…' : 'Verify Connection'}
                </button>
                <button
                  type="button"
                  disabled={formBusy !== null}
                  onClick={() => handleFormVerifyAndLoad(true)}
                  className="h-10 px-3.5 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold whitespace-nowrap disabled:opacity-50"
                >
                  {formBusy === 'models' ? 'Loading…' : 'Load Available Models'}
                </button>
              </div>
            </div>

            {formFeedback && (
              <div
                className={`p-3 rounded-lg border flex items-start gap-2 ${
                  formFeedback.ok
                    ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200'
                    : 'border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300'
                }`}
              >
                {formFeedback.ok ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <div className="space-y-1">
                  {formFeedback.details && (
                    <span className="inline-block px-1.5 py-0.5 rounded bg-red-100 dark:bg-red-900/60 text-[10px] font-mono uppercase font-semibold">
                      {formatCategoryBadge(formFeedback.details.category)}
                    </span>
                  )}
                  <p>{formFeedback.text}</p>
                </div>
              </div>
            )}

            {/* Model Discovery Picker + Manual Model Fallback */}
            <div className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/40 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold">
                  Model Selection ({formState.models.length} discovered)
                </span>
                {formState.models.length > 0 && (
                  <input
                    type="search"
                    value={formModelFilter}
                    onChange={(e) => setFormModelFilter(e.target.value)}
                    placeholder="Filter models…"
                    className="h-8 px-2.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 w-44"
                  />
                )}
              </div>

              {formState.models.length > 0 && (
                <select
                  value={formState.selectedModel}
                  onChange={(e) =>
                    setFormState({
                      ...formState,
                      selectedModel: e.target.value,
                      manualModelId: '',
                    })
                  }
                  className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono"
                >
                  {modalFilteredModels.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name !== m.id ? `${m.name} (${m.id})` : m.id}
                      {m.contextLength ? ` · ${m.contextLength.toLocaleString()} ctx` : ''}
                    </option>
                  ))}
                </select>
              )}

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={formState.manualModelId}
                  onChange={(e) =>
                    setFormState({ ...formState, manualModelId: e.target.value })
                  }
                  placeholder="Or enter Manual Model ID (e.g. llama-3.3-70b)"
                  className="flex-1 h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono"
                />
                <button
                  type="button"
                  disabled={formBusy !== null}
                  onClick={handleFormTestModel}
                  className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-lg border border-zinc-300 dark:border-zinc-700 font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900 disabled:opacity-50"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{formBusy === 'test' ? 'Testing…' : 'Test Model'}</span>
                </button>
              </div>
            </div>

            {/* Expandable Advanced Endpoint & Header Fields */}
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800">
              <button
                type="button"
                onClick={() => setShowAdvancedFields((v) => !v)}
                className="w-full px-4 py-3 flex items-center justify-between font-semibold"
              >
                <span>Advanced Endpoint, Auth Header &amp; Metadata Options</span>
                {showAdvancedFields ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <ChevronDown className="w-4 h-4" />
                )}
              </button>

              {showAdvancedFields && (
                <div className="p-4 pt-0 space-y-3 border-t border-zinc-200 dark:border-zinc-800 mt-1">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3">
                    <div>
                      <label className="block font-medium mb-1">Models Endpoint Path</label>
                      <input
                        type="text"
                        value={formState.modelsEndpoint}
                        onChange={(e) =>
                          setFormState({ ...formState, modelsEndpoint: e.target.value })
                        }
                        placeholder="/models"
                        className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-medium mb-1">Chat Endpoint Path</label>
                      <input
                        type="text"
                        value={formState.chatEndpoint}
                        onChange={(e) =>
                          setFormState({ ...formState, chatEndpoint: e.target.value })
                        }
                        placeholder="/chat/completions"
                        className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-medium mb-1">API Version</label>
                      <input
                        type="text"
                        value={formState.apiVersion}
                        onChange={(e) =>
                          setFormState({ ...formState, apiVersion: e.target.value })
                        }
                        placeholder="e.g. 2023-06-01"
                        className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium mb-1">Auth Header Name</label>
                      <input
                        type="text"
                        value={formState.authHeaderName}
                        onChange={(e) =>
                          setFormState({ ...formState, authHeaderName: e.target.value })
                        }
                        placeholder="Authorization"
                        className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-medium mb-1">Auth Prefix</label>
                      <input
                        type="text"
                        value={formState.authPrefix}
                        onChange={(e) =>
                          setFormState({ ...formState, authPrefix: e.target.value })
                        }
                        placeholder="Bearer "
                        className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-medium mb-1">
                      Custom Non-Secret Headers (JSON or Header: Value)
                    </label>
                    <textarea
                      rows={2}
                      value={formState.customHeadersText}
                      onChange={(e) =>
                        setFormState({ ...formState, customHeadersText: e.target.value })
                      }
                      placeholder='{"X-Project-Env": "production"}'
                      className="w-full p-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono"
                    />
                  </div>

                  <div>
                    <label className="block font-medium mb-1">Connection Description</label>
                    <input
                      type="text"
                      value={formState.description}
                      onChange={(e) =>
                        setFormState({ ...formState, description: e.target.value })
                      }
                      placeholder="Notes about deployment or rate limits…"
                      className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <label className="flex items-center gap-2 font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={formState.isDefault}
                  onChange={(e) =>
                    setFormState({ ...formState, isDefault: e.target.checked })
                  }
                />
                <span>Set as default AI connection</span>
              </label>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setFormState(null)}
                  className="h-10 px-4 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={formBusy !== null}
                  className="h-10 px-5 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold disabled:opacity-50"
                >
                  {formBusy === 'save' ? 'Saving…' : 'Save Custom Provider'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* SWAP API KEY MODAL FOR CUSTOM CONNECTION */}
      {keySwapTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <form
            onSubmit={handleSwapKeySubmit}
            className="w-full max-w-md rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 space-y-4 text-xs shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold">
                Update API Key · {keySwapTarget.name}
              </h3>
              <button
                type="button"
                onClick={() => setKeySwapTarget(null)}
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-zinc-500">
              Your new API key is stored solely in this browser vault (never in Firebase RTDB) and verified cleanly against <span className="font-mono">{keySwapTarget.baseUrl}</span>.
            </p>
            {keySwapError && (
              <div className="p-2.5 rounded border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300">
                {keySwapError}
              </div>
            )}
            <input
              type="password"
              required
              autoFocus
              value={keySwapValue}
              onChange={(e) => setKeySwapValue(e.target.value)}
              placeholder="Paste replacement API key"
              className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setKeySwapTarget(null)}
                className="h-9 px-4 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={keySwapBusy || !keySwapValue.trim()}
                className="h-9 px-4 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold disabled:opacity-50"
              >
                {keySwapBusy ? 'Verifying…' : 'Verify & Save Key'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* PERSISTENT LOCAL BROWSER STORAGE CONSENT MODAL */}
      {persistModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 space-y-4 text-xs shadow-xl">
            <div className="flex items-center gap-2 text-amber-600">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h3 className="font-display text-base font-bold text-zinc-950 dark:text-zinc-50">
                Browser Local Storage Security Notice
              </h3>
            </div>
            <p className="text-zinc-600 dark:text-zinc-400 leading-relaxed">
              By default, CraftSite holds keys in session memory so they wipe when tabs close. Enabling local browser persistence keeps keys across restarts on this computer via <code className="font-mono">localStorage</code>. Anyone with access to this browser profile could read stored keys until you sign out or disable persistence.
            </p>
            <label className="flex items-start gap-2.5 font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={persistAckChecked}
                onChange={(e) => setPersistAckChecked(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                I understand this is a private device and want CraftSite to remember my API keys across browser restarts.
              </span>
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPersistModalOpen(false)}
                className="h-9 px-4 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold"
              >
                Keep Session-Only
              </button>
              <button
                type="button"
                disabled={!persistAckChecked}
                onClick={() => {
                  apiKeyVault.setLocalPersistenceConsent(true, true);
                  setPersistModalOpen(false);
                }}
                className="h-9 px-4 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold disabled:opacity-40"
              >
                Enable Local Persistence
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PREMIUM UPGRADE GATE MODAL FOR CUSTOM PROVIDERS */}
      {premiumGateOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 space-y-4 text-xs shadow-xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                <h3 className="font-display text-base font-bold">
                  Custom Providers Require Premium
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPremiumGateOpen(false)}
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-zinc-600 dark:text-zinc-400 leading-relaxed">
              Free accounts can connect all preconfigured and admin-approved providers (such as Gemini, Radox AI, DeepSeek, and OpenAI) using personal API keys. Adding custom arbitrary API endpoints requires an active <strong>CraftSite Premium</strong> plan.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPremiumGateOpen(false)}
                className="h-9 px-4 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold"
              >
                Close
              </button>
              <Link
                to="/pricing"
                className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold"
              >
                <Globe className="w-3.5 h-3.5" />
                <span>Upgrade via Telegram</span>
              </Link>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
