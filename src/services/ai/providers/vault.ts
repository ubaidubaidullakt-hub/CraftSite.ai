import type { AIModelInfo, AIProviderId } from '../../../types/craftsite';
import type { ProviderRateLimitInfo } from './types';

export interface InMemoryProviderSession {
  apiKey: string;
  verified: boolean;
  models: AIModelInfo[];
  selectedModel: string;
  testedModel?: string;
  lastError?: string;
  rateLimitInfo?: ProviderRateLimitInfo;
  updatedAt?: number;
}

type VaultListener = () => void;

const SESSION_STORAGE_KEY = 'craftsite_session_ai_keys_v2';
const LEGACY_SESSION_STORAGE_KEY = 'craftsite_session_ai_keys_v1';
const LOCAL_PERSISTENCE_FLAG_KEY = 'craftsite_local_vault_opt_in_v1';
const LOCAL_STORAGE_KEY = 'craftsite_local_ai_keys_v1';

/**
 * BYOK & Connection API Key Vault.
 *
 * Security model:
 * - Keys are ALWAYS held in browser RAM and sessionStorage (default session-only).
 * - Keys are NEVER written to Firebase RTDB, URLs, logs, or exported ZIPs.
 * - Optional browser-local persistence across restarts is OFF by default and only enabled
 *   after explicit user consent (and cleared immediately on sign-out or opt-out).
 */
class SessionApiKeyVault {
  private store = new Map<string, InMemoryProviderSession>();
  private listeners = new Set<VaultListener>();
  private persistLocally = false;

  constructor() {
    this.persistLocally = this.readLocalConsentFlag();
    this.hydrate();
  }

  private getSessionStorage(): Storage | null {
    try {
      if (typeof window !== 'undefined' && window.sessionStorage) {
        return window.sessionStorage;
      }
    } catch {
      // Restricted context
    }
    return null;
  }

  private getLocalStorage(): Storage | null {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        return window.localStorage;
      }
    } catch {
      // Restricted context
    }
    return null;
  }

  private readLocalConsentFlag(): boolean {
    const ls = this.getLocalStorage();
    if (!ls) return false;
    try {
      return ls.getItem(LOCAL_PERSISTENCE_FLAG_KEY) === 'true';
    } catch {
      return false;
    }
  }

  private ingestSnapshot(raw: string | null) {
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as Record<string, Partial<InMemoryProviderSession>>;
      if (!parsed || typeof parsed !== 'object') return;
      for (const [id, entry] of Object.entries(parsed)) {
        if (!id || !entry || typeof entry !== 'object') continue;
        this.store.set(id, {
          apiKey: typeof entry.apiKey === 'string' ? entry.apiKey : '',
          verified: Boolean(entry.verified),
          models: Array.isArray(entry.models) ? entry.models : [],
          selectedModel: typeof entry.selectedModel === 'string' ? entry.selectedModel : '',
          testedModel: entry.testedModel,
          lastError: entry.lastError,
          rateLimitInfo: entry.rateLimitInfo,
          updatedAt: entry.updatedAt,
        });
      }
    } catch {
      // Ignore corrupt vault JSON
    }
  }

  private hydrate() {
    const ls = this.getLocalStorage();
    if (this.persistLocally && ls) {
      this.ingestSnapshot(ls.getItem(LOCAL_STORAGE_KEY));
    }
    const ss = this.getSessionStorage();
    if (ss) {
      this.ingestSnapshot(ss.getItem(LEGACY_SESSION_STORAGE_KEY));
      this.ingestSnapshot(ss.getItem(SESSION_STORAGE_KEY));
    }
  }

  private persist() {
    const snapshot: Record<string, InMemoryProviderSession> = {};
    for (const [k, v] of this.store.entries()) {
      snapshot[k] = v;
    }

    const ss = this.getSessionStorage();
    if (ss) {
      try {
        if (this.store.size === 0) {
          ss.removeItem(SESSION_STORAGE_KEY);
          ss.removeItem(LEGACY_SESSION_STORAGE_KEY);
        } else {
          ss.setItem(SESSION_STORAGE_KEY, JSON.stringify(snapshot));
        }
      } catch {
        // Ignore storage quota errors
      }
    }

    const ls = this.getLocalStorage();
    if (ls) {
      try {
        if (this.persistLocally && this.store.size > 0) {
          ls.setItem(LOCAL_STORAGE_KEY, JSON.stringify(snapshot));
        } else {
          ls.removeItem(LOCAL_STORAGE_KEY);
        }
      } catch {
        // Ignore storage quota errors
      }
    }
  }

  isLocalPersistenceEnabled(): boolean {
    return this.persistLocally;
  }

  setLocalPersistenceConsent(enabled: boolean, userConfirmed: boolean) {
    if (enabled && !userConfirmed) {
      throw new Error(
        'Explicit confirmation is required before storing API keys across browser sessions.'
      );
    }
    this.persistLocally = enabled;
    const ls = this.getLocalStorage();
    if (ls) {
      try {
        if (enabled) {
          ls.setItem(LOCAL_PERSISTENCE_FLAG_KEY, 'true');
        } else {
          ls.removeItem(LOCAL_PERSISTENCE_FLAG_KEY);
          ls.removeItem(LOCAL_STORAGE_KEY);
        }
      } catch {
        // Ignore
      }
    }
    this.notify();
  }

  subscribe(listener: VaultListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify() {
    this.persist();
    this.listeners.forEach((l) => l());
  }

  get(providerOrConnectionId: AIProviderId): InMemoryProviderSession | undefined {
    return this.store.get(providerOrConnectionId);
  }

  getEffectiveKey(providerOrConnectionId: AIProviderId, explicitKey?: string): string {
    const direct = (explicitKey || '').trim();
    if (direct) return direct;
    return (this.store.get(providerOrConnectionId)?.apiKey || '').trim();
  }

  getAll(): Record<string, InMemoryProviderSession> {
    const out: Record<string, InMemoryProviderSession> = {};
    for (const [k, v] of this.store.entries()) {
      out[k] = v;
    }
    return out;
  }

  set(providerOrConnectionId: AIProviderId, session: InMemoryProviderSession) {
    this.store.set(providerOrConnectionId, { ...session, updatedAt: Date.now() });
    this.notify();
  }

  update(providerOrConnectionId: AIProviderId, patch: Partial<InMemoryProviderSession>) {
    const current = this.store.get(providerOrConnectionId);
    if (!current) {
      this.store.set(providerOrConnectionId, {
        apiKey: patch.apiKey || '',
        verified: Boolean(patch.verified),
        models: patch.models || [],
        selectedModel: patch.selectedModel || '',
        ...patch,
        updatedAt: Date.now(),
      });
    } else {
      this.store.set(providerOrConnectionId, {
        ...current,
        ...patch,
        updatedAt: Date.now(),
      });
    }
    this.notify();
  }

  remove(providerOrConnectionId: AIProviderId) {
    this.store.delete(providerOrConnectionId);
    this.notify();
  }

  clearAll() {
    this.store.clear();
    const ss = this.getSessionStorage();
    const ls = this.getLocalStorage();
    try {
      ss?.removeItem(SESSION_STORAGE_KEY);
      ss?.removeItem(LEGACY_SESSION_STORAGE_KEY);
      ls?.removeItem(LOCAL_STORAGE_KEY);
    } catch {
      // Ignore
    }
    this.notify();
  }
}

export const apiKeyVault = new SessionApiKeyVault();
