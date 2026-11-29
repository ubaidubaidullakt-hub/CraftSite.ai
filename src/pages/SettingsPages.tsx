import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, Keyboard, Sparkles, Volume2 } from 'lucide-react';
import { AppShell } from '../layouts/AppShell';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { apiKeyVault } from '../services/ai/providers';
import { updateUserDisplayName } from '../services/firebase/authService';
import {
  listProviderCatalogue,
  listUserAiConnections,
  listUserProjects,
} from '../services/firebase/rtdbService';
import { formatBytes } from '../utils/quotaEngine';
import {
  canUserAccessProviderTemplate,
  canUserUseConnection,
} from '../utils/providerAccess';
import {
  getNotificationEnvironmentStatus,
  playCompletionChime,
  requestDeviceNotificationPermission,
  SOUND_PRESETS,
  triggerDevicePushNotification,
  unlockAudioForNotifications,
} from '../utils/sound';
import { formatPlanPrice } from '../utils/planConfig';
import type {
  AIConnectionProfile,
  AIProviderId,
  FloatingTriggerPlacement,
  ModelPowerLevel,
  PromptEnhancerStyle,
  ProviderTemplateRecord,
  SoundPresetId,
} from '../types/craftsite';

const ENHANCER_STYLES: PromptEnhancerStyle[] = [
  'Standard',
  'Detailed',
  'Technical',
  'UI/UX Focused',
  'Bug Fix',
  'Feature Implementation',
];

export function SettingsPage() {
  const { firebaseUser, profile, activePlan, isPremium, refreshUserData } = useAuth();
  const { theme, setTheme } = useTheme();
  const [fontSize, setFontSize] = useState(
    profile?.preferences?.editorFontSize || 13
  );
  const [tabSize, setTabSize] = useState(profile?.preferences?.editorTabSize || 2);
  const [wordWrap, setWordWrap] = useState(
    profile?.preferences?.editorWordWrap ?? true
  );
  const [defaultProvider, setDefaultProvider] = useState<AIProviderId>(
    profile?.preferences?.defaultProvider || 'gemini'
  );
  const [defaultConnectionId, setDefaultConnectionId] = useState<string>(
    profile?.preferences?.defaultConnectionId || ''
  );
  const [catalogue, setCatalogue] = useState<ProviderTemplateRecord[]>([]);
  const [connections, setConnections] = useState<AIConnectionProfile[]>([]);
  const [defaultPowerLevel, setDefaultPowerLevel] = useState<ModelPowerLevel>(
    profile?.preferences?.defaultPowerLevel || 'balanced'
  );
  const [defaultEnhancerStyle, setDefaultEnhancerStyle] =
    useState<PromptEnhancerStyle>(
      profile?.preferences?.defaultEnhancerStyle || 'Standard'
    );
  const [defaultRightTab, setDefaultRightTab] = useState<'preview' | 'code'>(
    profile?.preferences?.defaultRightTab || 'preview'
  );
  const [defaultClarificationMode, setDefaultClarificationMode] = useState(
    profile?.preferences?.defaultClarificationMode ?? false
  );
  const [clarificationWarningAccepted, setClarificationWarningAccepted] = useState(
    profile?.preferences?.clarificationWarningAccepted ?? false
  );
  const [clarificationConfirmOpen, setClarificationConfirmOpen] = useState(false);
  const [uiDensity, setUiDensity] = useState<'comfortable' | 'compact'>(
    profile?.preferences?.uiDensity || 'comfortable'
  );
  const [floatingVisible, setFloatingVisible] = useState(
    profile?.preferences?.floatingControlCenter?.visible ?? true
  );
  const [floatingPlacement, setFloatingPlacement] = useState<FloatingTriggerPlacement>(
    profile?.preferences?.floatingControlCenter?.placement || 'bottom-right'
  );
  const [soundEnabled, setSoundEnabled] = useState(
    profile?.preferences?.soundEnabled ?? true
  );
  const [soundVolume, setSoundVolume] = useState(
    profile?.preferences?.soundVolume ?? 0.7
  );
  const [soundPreset, setSoundPreset] = useState<SoundPresetId>(
    profile?.preferences?.soundPreset || 'fanfare_high'
  );
  const [soundHighVolume, setSoundHighVolume] = useState(
    profile?.preferences?.soundHighVolume ?? true
  );
  const [browserNotifications, setBrowserNotifications] = useState(
    profile?.preferences?.browserNotifications ?? false
  );
  const [notifEnv, setNotifEnv] = useState(() =>
    getNotificationEnvironmentStatus()
  );
  const [pushFeedback, setPushFeedback] = useState<string | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [soundFeedback, setSoundFeedback] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const geminiSession = apiKeyVault.get('gemini');

  useEffect(() => {
    let active = true;
    listProviderCatalogue()
      .then((list) => {
        if (active) setCatalogue(list);
      })
      .catch(() => {});
    if (firebaseUser?.uid) {
      listUserAiConnections(firebaseUser.uid)
        .then((conns) => {
          if (active) setConnections(conns);
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [firebaseUser?.uid]);

  const templatesMap = Object.fromEntries(catalogue.map((t) => [t.id, t]));
  const permittedCatalogue = catalogue.filter((tpl) =>
    canUserAccessProviderTemplate(tpl, isPremium)
  );

  const handlePreviewSound = async () => {
    unlockAudioForNotifications();
    const ok = await playCompletionChime({
      enabled: true,
      volume: soundVolume,
      preset: soundPreset,
      highVolume: soundHighVolume,
    });
    setSoundFeedback(
      ok
        ? `Played "${SOUND_PRESETS.find((p) => p.id === soundPreset)?.label || soundPreset}".`
        : 'Browser blocked Web Audio output until you interact with the page.'
    );
    setTimeout(() => setSoundFeedback(null), 2800);
  };

  const handleRequestDevicePush = async () => {
    setPushBusy(true);
    setPushFeedback(null);
    try {
      const res = await requestDeviceNotificationPermission();
      const updatedEnv = getNotificationEnvironmentStatus();
      setNotifEnv(updatedEnv);
      if (res.permission === 'granted') {
        setBrowserNotifications(true);
        if (firebaseUser && profile) {
          await updateUserDisplayName(firebaseUser.uid, profile.name, {
            browserNotifications: true,
          }).catch(() => {});
          await refreshUserData().catch(() => {});
        }
        await triggerDevicePushNotification({
          enabled: true,
          title: 'CraftSite Push Notifications Enabled',
          body: 'You will now receive device alerts when builds finish or sites publish.',
          url: '/settings',
          tag: `craftsite-enabled-${Date.now()}`,
        });
        setPushFeedback('Device push notifications enabled and verified.');
      } else if (res.permission === 'denied') {
        setPushFeedback(
          res.inIframe
            ? 'Blocked inside this embedded preview or browser. Open CraftSite in its own browser tab and allow notifications in Site Settings.'
            : 'Notifications are blocked in your browser Site Settings for this domain.'
        );
      } else {
        setPushFeedback('Notification permission prompt dismissed.');
      }
    } finally {
      setPushBusy(false);
    }
  };

  const handleSendTestPush = async () => {
    setPushBusy(true);
    setPushFeedback(null);
    try {
      let perm = getNotificationEnvironmentStatus().permission;
      if (perm === 'default') {
        const res = await requestDeviceNotificationPermission();
        perm = res.permission;
        setNotifEnv(getNotificationEnvironmentStatus());
      }
      if (perm !== 'granted') {
        setPushFeedback(
          perm === 'denied'
            ? 'Browser blocked notifications. Enable them in Site Settings (or open in a standalone tab).'
            : 'Permission required before sending device notifications.'
        );
        return;
      }
      setBrowserNotifications(true);
      const sent = await triggerDevicePushNotification({
        enabled: true,
        title: 'CraftSite Test Notification',
        body: 'Device push alerts are working on this browser & device.',
        url: '/dashboard',
        tag: `craftsite-test-${Date.now()}`,
      });
      setPushFeedback(
        sent
          ? 'Test device notification dispatched via Service Worker.'
          : 'Unable to dispatch OS notification in this browser context.'
      );
    } finally {
      setPushBusy(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !profile) return;
    await updateUserDisplayName(firebaseUser.uid, profile.name, {
      theme,
      defaultProvider,
      defaultConnectionId: defaultConnectionId || '',
      defaultPowerLevel,
      defaultEnhancerStyle,
      defaultRightTab,
      defaultClarificationMode,
      clarificationWarningAccepted,
      uiDensity,
      floatingControlCenter: {
        ...(profile?.preferences?.floatingControlCenter || {}),
        visible: floatingVisible,
        placement: floatingPlacement,
      },
      editorFontSize: fontSize,
      editorTabSize: tabSize,
      editorWordWrap: wordWrap,
      soundEnabled,
      soundVolume,
      soundPreset,
      soundHighVolume,
      browserNotifications,
    });
    await refreshUserData();
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
  };

  return (
    <AppShell title="Settings" breadcrumb="CraftSite / Settings">
      <form onSubmit={handleSave} className="max-w-3xl space-y-6">
        {/* Appearance & Workspace Settings */}
        <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 space-y-5">
          <h2 className="font-display text-base font-semibold">
            Workspace &amp; Editor Preferences
          </h2>

          <div>
            <span className="block text-xs font-medium mb-2">Theme</span>
            <div className="inline-flex p-1 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900">
              <button
                type="button"
                onClick={() => setTheme('light')}
                className={`px-4 py-1.5 rounded-md text-xs font-semibold ${
                  theme === 'light'
                    ? 'bg-zinc-950 text-white'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                White &amp; Black (Light)
              </button>
              <button
                type="button"
                onClick={() => setTheme('dark')}
                className={`px-4 py-1.5 rounded-md text-xs font-semibold ${
                  theme === 'dark'
                    ? 'bg-white text-zinc-950'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                Black &amp; White (Dark)
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="pref-right-tab" className="block text-xs font-medium mb-1.5">
                Default Studio Right Panel
              </label>
              <select
                id="pref-right-tab"
                value={defaultRightTab}
                onChange={(e) =>
                  setDefaultRightTab(e.target.value as 'preview' | 'code')
                }
                className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-sm"
              >
                <option value="preview">Live Preview</option>
                <option value="code">Code &amp; Files</option>
              </select>
            </div>

            <div>
              <label htmlFor="pref-font" className="block text-xs font-medium mb-1.5">
                Monaco Font Size (px)
              </label>
              <input
                id="pref-font"
                type="number"
                min={11}
                max={20}
                value={fontSize}
                onChange={(e) => setFontSize(Number(e.target.value))}
                className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-sm tabular-nums"
              />
            </div>

            <div>
              <label htmlFor="pref-tab" className="block text-xs font-medium mb-1.5">
                Tab Width
              </label>
              <select
                id="pref-tab"
                value={tabSize}
                onChange={(e) => setTabSize(Number(e.target.value))}
                className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-sm"
              >
                <option value={2}>2 spaces</option>
                <option value={4}>4 spaces</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
            <div>
              <label htmlFor="pref-density" className="block text-xs font-medium mb-1.5">
                Studio UI Density
              </label>
              <select
                id="pref-density"
                value={uiDensity}
                onChange={(e) => setUiDensity(e.target.value as 'comfortable' | 'compact')}
                className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-sm"
              >
                <option value="comfortable">Comfortable (Default)</option>
                <option value="compact">Compact (Denser Workspace)</option>
              </select>
            </div>
            <div>
              <label htmlFor="pref-float-pos" className="block text-xs font-medium mb-1.5">
                Floating Control Center Placement
              </label>
              <select
                id="pref-float-pos"
                value={floatingPlacement}
                onChange={(e) =>
                  setFloatingPlacement(e.target.value as FloatingTriggerPlacement)
                }
                className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-sm"
              >
                <option value="bottom-right">Bottom Right</option>
                <option value="bottom-left">Bottom Left</option>
                <option value="top-right">Top Right</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap gap-5">
            <label className="flex items-center gap-2.5 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={wordWrap}
                onChange={(e) => setWordWrap(e.target.checked)}
                className="rounded border-zinc-300"
              />
              <span>Enable Monaco word wrap</span>
            </label>
            <label className="flex items-center gap-2.5 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={floatingVisible}
                onChange={(e) => setFloatingVisible(e.target.checked)}
                className="rounded border-zinc-300"
              />
              <span>Show Floating Studio Control Center button</span>
            </label>
          </div>
        </section>

        {/* AI & Prompt Enhancer Settings */}
        <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h2 className="font-display text-base font-semibold">
              AI &amp; Gemini Prompt Enhancer Settings
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="pref-provider" className="block text-xs font-medium mb-1.5">
                Default AI Connection / Provider
              </label>
              <select
                id="pref-provider"
                value={
                  defaultConnectionId
                    ? `conn:${defaultConnectionId}`
                    : `prov:${defaultProvider}`
                }
                onChange={(e) => {
                  const val = e.target.value;
                  if (val.startsWith('conn:')) {
                    const cId = val.slice(5);
                    const matched = connections.find((c) => c.id === cId);
                    setDefaultConnectionId(cId);
                    setDefaultProvider(matched?.templateId || 'openai');
                  } else if (val.startsWith('prov:')) {
                    setDefaultConnectionId('');
                    setDefaultProvider(val.slice(5) as AIProviderId);
                  }
                }}
                className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-sm"
              >
                {connections.length > 0 && (
                  <optgroup label="My AI Connections">
                    {connections.map((conn) => {
                      const perm = canUserUseConnection(
                        conn,
                        templatesMap,
                        isPremium,
                        Boolean(activePlan.features.customProviders)
                      );
                      return (
                        <option
                          key={conn.id}
                          value={`conn:${conn.id}`}
                          disabled={!perm.allowed}
                        >
                          {conn.name} · {conn.providerName}
                          {!perm.allowed ? ' (Restricted)' : ''}
                        </option>
                      );
                    })}
                  </optgroup>
                )}
                <optgroup label="Platform Providers">
                  {permittedCatalogue.length > 0 ? (
                    permittedCatalogue.map((tpl) => (
                      <option key={tpl.id} value={`prov:${tpl.id}`}>
                        {tpl.name}
                      </option>
                    ))
                  ) : (
                    <>
                      <option value="prov:gemini">Google Gemini</option>
                      <option value="prov:radoxai">Radox AI</option>
                      <option value="prov:openai">OpenAI</option>
                      <option value="prov:openrouter">OpenRouter</option>
                      <option value="prov:anthropic">Anthropic Claude</option>
                    </>
                  )}
                </optgroup>
              </select>
            </div>

            <div>
              <label htmlFor="pref-power" className="block text-xs font-medium mb-1.5">
                Default Model Power
              </label>
              <select
                id="pref-power"
                value={defaultPowerLevel}
                onChange={(e) => setDefaultPowerLevel(e.target.value as ModelPowerLevel)}
                className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-sm"
              >
                <option value="fast">Fast (Lowest Latency)</option>
                <option value="balanced">Balanced (Recommended)</option>
                <option value="high">High Power</option>
                <option value="max">Max Power</option>
              </select>
            </div>

            <div>
              <label htmlFor="pref-enhancer" className="block text-xs font-medium mb-1.5">
                Default Prompt Enhancer Style (Gemini Only)
              </label>
              <select
                id="pref-enhancer"
                value={defaultEnhancerStyle}
                onChange={(e) =>
                  setDefaultEnhancerStyle(e.target.value as PromptEnhancerStyle)
                }
                className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-sm"
              >
                {ENHANCER_STYLES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <label className="flex items-start gap-2.5 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={defaultClarificationMode}
              onChange={(e) => {
                const next = e.target.checked;
                if (next && !clarificationWarningAccepted) {
                  setClarificationConfirmOpen(true);
                  return;
                }
                setDefaultClarificationMode(next);
              }}
              className="mt-0.5 rounded border-zinc-300"
            />
            <span>
              <span className="font-medium block">
                Enable &ldquo;Ask Before Building&rdquo; clarification mode by default
              </span>
              <span className="text-zinc-500">
                When enabled, CraftSite Studio can pause on underspecified requests to ask 2–4 concise multiple-choice questions before writing files. Uses an extra pre-build API request.
              </span>
            </span>
          </label>

          <div className="p-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50 text-xs space-y-1.5">
            <p className="font-medium flex items-center gap-2">
              <Keyboard className="w-3.5 h-3.5" />
              <span>
                Prompt Enhancer Shortcut: <code className="font-mono px-1.5 py-0.5 rounded bg-zinc-200 dark:bg-zinc-800">Ctrl + Shift + E</code>
              </span>
            </p>
            <p className="text-zinc-500">
              Configured Gemini model:{' '}
              <span className="font-mono text-zinc-800 dark:text-zinc-200">
                {geminiSession?.selectedModel || 'gemini-4-hydrogen (server-managed)'}
              </span>{' '}
              · Normal <code className="font-mono">Tab</code> navigation is preserved.
            </p>
          </div>
        </section>

        {/* Sound & Device Push Notification Settings */}
        <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 space-y-5">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4" />
            <h2 className="font-display text-base font-semibold">
              High-Output Sound &amp; Device Push Notifications
            </h2>
          </div>

          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2.5 font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={soundEnabled}
                  onChange={(e) => setSoundEnabled(e.target.checked)}
                />
                <span>Play audio chime when AI generation, notifications, or publish completes</span>
              </label>

              <button
                type="button"
                onClick={handlePreviewSound}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900"
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>Preview Sound</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="pref-sound-preset" className="block font-medium mb-1">
                  Sound Tone Preset
                </label>
                <select
                  id="pref-sound-preset"
                  value={soundPreset}
                  disabled={!soundEnabled}
                  onChange={(e) => setSoundPreset(e.target.value as SoundPresetId)}
                  className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs"
                >
                  {SOUND_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="pref-vol" className="block font-medium mb-1">
                  Sound Volume ({Math.round(soundVolume * 100)}%)
                </label>
                <input
                  id="pref-vol"
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.05}
                  value={soundVolume}
                  disabled={!soundEnabled}
                  onChange={(e) => setSoundVolume(Number(e.target.value))}
                  className="w-full h-10 accent-zinc-950 dark:accent-white"
                />
              </div>
            </div>

            <label className="flex items-center gap-2.5 font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={soundHighVolume}
                disabled={!soundEnabled}
                onChange={(e) => setSoundHighVolume(e.target.checked)}
              />
              <span>
                High-Volume Studio Boost (Dynamics-limited high output for laptop &amp; mobile speakers)
              </span>
            </label>

            {soundFeedback && (
              <p className="text-[11px] font-mono text-blue-600 dark:text-blue-400">
                {soundFeedback}
              </p>
            )}

            <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <label className="flex items-center gap-2.5 font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={browserNotifications}
                      disabled={notifEnv.permission === 'unsupported'}
                      onChange={(e) => setBrowserNotifications(e.target.checked)}
                    />
                    <span>Send OS / Device Push Notifications (Service Worker)</span>
                  </label>
                  <p className="text-[11px] text-zinc-500">
                    Permission status:{' '}
                    <span className="font-mono font-semibold">{notifEnv.permission}</span>
                    {notifEnv.serviceWorkerSupported ? ' · Service Worker Ready' : ''}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {notifEnv.permission !== 'granted' &&
                    notifEnv.permission !== 'unsupported' && (
                      <button
                        type="button"
                        disabled={pushBusy}
                        onClick={handleRequestDevicePush}
                        className="px-3 py-1.5 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold disabled:opacity-50"
                      >
                        {pushBusy ? 'Enabling…' : 'Enable Device Push'}
                      </button>
                    )}
                  {notifEnv.permission !== 'unsupported' && (
                    <button
                      type="button"
                      disabled={pushBusy}
                      onClick={handleSendTestPush}
                      className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-900 disabled:opacity-50"
                    >
                      Send Test Notification
                    </button>
                  )}
                </div>
              </div>

              {notifEnv.inIframe && notifEnv.permission !== 'granted' && (
                <p className="text-[11px] text-amber-700 dark:text-amber-300">
                  Preview note: Browsers sometimes block permission prompts inside embedded iframes. If enabling fails here, open CraftSite in a standalone browser tab to grant OS notification permission.
                </p>
              )}

              {pushFeedback && (
                <p className="text-[11px] font-mono text-blue-600 dark:text-blue-400">
                  {pushFeedback}
                </p>
              )}
            </div>
          </div>
        </section>

        <div className="flex items-center justify-between">
          <Link
            to="/settings/api-keys"
            className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
          >
            Manage AI Connections &amp; API Keys →
          </Link>
          <button
            type="submit"
            className="px-5 py-2.5 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold"
          >
            {saved ? 'Preferences Saved' : 'Save Preferences'}
          </button>
        </div>
      </form>

      {clarificationConfirmOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="settings-clarify-warn-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 space-y-4 shadow-xl text-xs">
            <h2 id="settings-clarify-warn-title" className="font-display text-base font-bold">
              Enable Ask Before Building?
            </h2>
            <p className="text-zinc-600 dark:text-zinc-400 leading-relaxed">
              Clarification Mode asks your configured AI model to review your prompt and generate multiple-choice requirements before editing files. That extra reasoning turn consumes additional API tokens/quota on your connected provider.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setClarificationConfirmOpen(false)}
                className="h-9 px-4 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold"
              >
                Keep Off
              </button>
              <button
                type="button"
                onClick={() => {
                  setClarificationWarningAccepted(true);
                  setDefaultClarificationMode(true);
                  setClarificationConfirmOpen(false);
                }}
                className="h-9 px-4 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold"
              >
                Enable Clarification Mode
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}

export function BillingPage() {
  const { activePlan, subscription, isPremium } = useAuth();

  return (
    <AppShell title="Billing & Subscription" breadcrumb="CraftSite / Billing">
      <div className="max-w-3xl space-y-6">
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs font-mono text-zinc-500">Current Subscription</p>
              <h2 className="font-display text-2xl font-bold mt-1">
                {activePlan.name}
              </h2>
              <p className="text-xs text-zinc-500 mt-1">
                {formatPlanPrice(activePlan.monthlyPrice, activePlan.currency)}/mo · Status:{' '}
                {subscription?.status || 'active'}
                {subscription?.expiresAt
                  ? ` · Expires ${new Date(subscription.expiresAt).toLocaleDateString()}`
                  : ' · No expiry'}
              </p>
            </div>
            {!isPremium && (
              <Link
                to="/pricing"
                className="px-4 py-2.5 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold"
              >
                Upgrade via Telegram
              </Link>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t border-zinc-200 dark:border-zinc-800 text-xs">
            <div>
              <p className="text-zinc-500">Active Projects</p>
              <p className="font-semibold mt-1 tabular-nums">
                {activePlan.limits.maxActiveProjects} max
              </p>
            </div>
            <div>
              <p className="text-zinc-500">Project Storage</p>
              <p className="font-semibold mt-1 tabular-nums">
                {formatBytes(activePlan.limits.maxProjectStorageBytes)}
              </p>
            </div>
            <div>
              <p className="text-zinc-500">Files / Folders</p>
              <p className="font-semibold mt-1 tabular-nums">
                {activePlan.limits.maxFilesPerProject} / {activePlan.limits.maxFoldersPerProject}
              </p>
            </div>
            <div>
              <p className="text-zinc-500">ZIP Upload / Extract</p>
              <p className="font-semibold mt-1 tabular-nums">
                {formatBytes(activePlan.limits.maxZipUploadBytes)} /{' '}
                {formatBytes(activePlan.limits.maxZipExtractedBytes)}
              </p>
            </div>
            <div>
              <p className="text-zinc-500">Monaco Editing</p>
              <p className="font-semibold mt-1">
                {activePlan.features.manualSourceEdit ? 'Full Edit' : 'View Only'}
              </p>
            </div>
            <div>
              <p className="text-zinc-500">Custom AI Providers</p>
              <p className="font-semibold mt-1">
                {activePlan.features.customProviders ? 'Enabled' : 'Platform Catalogue'}
              </p>
            </div>
            <div>
              <p className="text-zinc-500">Version Checkpoints</p>
              <p className="font-semibold mt-1">
                {activePlan.features.versionHistory
                  ? activePlan.features.projectRestore
                    ? 'Save & Restore'
                    : 'Auto Only'
                  : 'Disabled'}
              </p>
            </div>
            <div>
              <p className="text-zinc-500">ZIP Download</p>
              <p className="font-semibold mt-1">
                {activePlan.features.zipDownload ? 'Enabled' : 'Disabled'}
              </p>
            </div>
            <div>
              <p className="text-zinc-500">Team Collaboration</p>
              <p className="font-semibold mt-1">
                {isPremium && activePlan.features.teamCollaboration !== false
                  ? `Enabled (${activePlan.limits.maxTeamMembersPerProject ?? 15} members)`
                  : 'Premium Only'}
              </p>
            </div>
            <div>
              <p className="text-zinc-500">Drive &amp; GitHub</p>
              <p className="font-semibold mt-1">
                {[
                  activePlan.features.googleDriveIntegration !== false ? 'Drive' : null,
                  activePlan.features.githubIntegration !== false ? 'GitHub' : null,
                ]
                  .filter(Boolean)
                  .join(' · ') || 'Disabled'}
              </p>
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}

export function AccountPage() {
  const { firebaseUser, profile, activePlan, subscription, refreshUserData, signOut } =
    useAuth();
  const [name, setName] = useState(profile?.name || '');
  const [projectCount, setProjectCount] = useState(0);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setName(profile?.name || '');
    if (firebaseUser) {
      listUserProjects(firebaseUser.uid)
        .then((l) => setProjectCount(l.length))
        .catch(() => {});
    }
  }, [firebaseUser?.uid, profile?.name]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !name.trim()) return;
    await updateUserDisplayName(firebaseUser.uid, name);
    await refreshUserData();
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  return (
    <AppShell title="Account Profile" breadcrumb="CraftSite / Account">
      <div className="max-w-2xl space-y-6">
        <form
          onSubmit={handleSave}
          className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 space-y-4"
        >
          <h2 className="font-display text-base font-semibold">Profile Details</h2>

          <div>
            <label htmlFor="acc-name" className="block text-xs font-medium mb-1.5">
              Display name
            </label>
            <input
              id="acc-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs pt-2">
            <div>
              <p className="text-zinc-500">Email</p>
              <p className="font-mono mt-1">{profile?.email || firebaseUser?.email}</p>
            </div>
            <div>
              <p className="text-zinc-500">Firebase UID</p>
              <p className="font-mono mt-1 break-all">{firebaseUser?.uid}</p>
            </div>
            <div>
              <p className="text-zinc-500">Plan &amp; Expiry</p>
              <p className="font-semibold mt-1">
                {activePlan.name}
                {subscription?.expiresAt
                  ? ` (until ${new Date(subscription.expiresAt).toLocaleDateString()})`
                  : ''}
              </p>
            </div>
            <div>
              <p className="text-zinc-500">Project Usage</p>
              <p className="font-semibold mt-1 tabular-nums">
                {projectCount} / {activePlan.limits.maxActiveProjects} active slots
              </p>
            </div>
          </div>

          <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
            <button
              type="button"
              onClick={() => signOut()}
              className="px-4 py-2 rounded-lg border border-red-300 dark:border-red-900 text-red-600 dark:text-red-400 text-xs font-semibold"
            >
              Sign Out
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold"
            >
              {saved ? 'Updated' : 'Save Profile'}
            </button>
          </div>
        </form>
      </div>
    </AppShell>
  );
}
