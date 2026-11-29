import type { SoundPresetId } from '../types/craftsite';

export interface SoundPresetMeta {
  id: SoundPresetId;
  label: string;
  description: string;
}

export const SOUND_PRESETS: SoundPresetMeta[] = [
  {
    id: 'fanfare_high',
    label: 'Fanfare High (Loud Studio Chime)',
    description: 'Four ascending harmonic notes tuned for high clarity on desktop and phone speakers.',
  },
  {
    id: 'crystal_bell',
    label: 'Crystal Studio Bell',
    description: 'Bright layered bell overtones with resonant studio sustain.',
  },
  {
    id: 'triple_ping',
    label: 'Triple Alert Ping',
    description: 'Three crisp high-cut pings that stand out in noisy environments.',
  },
  {
    id: 'warm_chord',
    label: 'Warm Harmony Chord',
    description: 'Rich major-9th chord swell capped with a bright octave note.',
  },
  {
    id: 'gentle_chime',
    label: 'Classic Gentle Chime',
    description: 'Updated two-tone chime with clean harmonic reinforcement.',
  },
];

export interface SynthNote {
  freq: number;
  start: number;
  duration: number;
  wave?: OscillatorType;
  harmonicGain?: number;
}

export function getSoundPresetNotes(preset: SoundPresetId = 'fanfare_high'): SynthNote[] {
  switch (preset) {
    case 'crystal_bell':
      return [
        { freq: 783.99, start: 0, duration: 0.22, wave: 'triangle', harmonicGain: 0.45 }, // G5
        { freq: 987.77, start: 0.09, duration: 0.22, wave: 'triangle', harmonicGain: 0.45 }, // B5
        { freq: 1174.66, start: 0.18, duration: 0.25, wave: 'triangle', harmonicGain: 0.4 }, // D6
        { freq: 1567.98, start: 0.27, duration: 0.42, wave: 'sine', harmonicGain: 0.35 }, // G6
      ];
    case 'triple_ping':
      return [
        { freq: 880, start: 0, duration: 0.14, wave: 'triangle', harmonicGain: 0.5 }, // A5
        { freq: 880, start: 0.14, duration: 0.14, wave: 'triangle', harmonicGain: 0.5 }, // A5
        { freq: 1318.51, start: 0.28, duration: 0.36, wave: 'triangle', harmonicGain: 0.45 }, // E6
      ];
    case 'warm_chord':
      return [
        { freq: 523.25, start: 0, duration: 0.42, wave: 'triangle', harmonicGain: 0.3 }, // C5
        { freq: 659.25, start: 0.03, duration: 0.4, wave: 'sine', harmonicGain: 0.3 }, // E5
        { freq: 783.99, start: 0.06, duration: 0.42, wave: 'sine', harmonicGain: 0.3 }, // G5
        { freq: 1174.66, start: 0.12, duration: 0.45, wave: 'triangle', harmonicGain: 0.35 }, // D6
      ];
    case 'gentle_chime':
      return [
        { freq: 523.25, start: 0, duration: 0.18, wave: 'triangle', harmonicGain: 0.3 }, // C5
        { freq: 783.99, start: 0.12, duration: 0.34, wave: 'triangle', harmonicGain: 0.35 }, // G5
      ];
    case 'fanfare_high':
    default:
      return [
        { freq: 523.25, start: 0, duration: 0.16, wave: 'triangle', harmonicGain: 0.45 }, // C5
        { freq: 659.25, start: 0.09, duration: 0.17, wave: 'triangle', harmonicGain: 0.45 }, // E5
        { freq: 783.99, start: 0.18, duration: 0.2, wave: 'triangle', harmonicGain: 0.45 }, // G5
        { freq: 1046.5, start: 0.28, duration: 0.44, wave: 'triangle', harmonicGain: 0.5 }, // C6
      ];
  }
}

/**
 * Pure gain calculation used by unit tests and the Web Audio synthesizer.
 * Standard mode uses ~0.42 max per-voice gain; High-Volume Boost pushes up to ~0.88
 * safely behind a DynamicsCompressorNode master limiter to prevent harsh clipping.
 */
export function calculateMasterOutputGain(
  volume: number | undefined,
  highVolume = true
): number {
  const clamped = Math.max(0.1, Math.min(1, volume ?? 0.7));
  return Number((clamped * (highVolume ? 0.88 : 0.44)).toFixed(4));
}

let sharedAudioCtx: AudioContext | null = null;
let sharedCompressor: DynamicsCompressorNode | null = null;

function getAudioGraph(): { ctx: AudioContext; destination: AudioNode } | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctor();
    try {
      const comp = sharedAudioCtx.createDynamicsCompressor();
      comp.threshold.setValueAtTime(-14, sharedAudioCtx.currentTime);
      comp.knee.setValueAtTime(12, sharedAudioCtx.currentTime);
      comp.ratio.setValueAtTime(8, sharedAudioCtx.currentTime);
      comp.attack.setValueAtTime(0.003, sharedAudioCtx.currentTime);
      comp.release.setValueAtTime(0.15, sharedAudioCtx.currentTime);
      comp.connect(sharedAudioCtx.destination);
      sharedCompressor = comp;
    } catch {
      sharedCompressor = null;
    }
  }
  return {
    ctx: sharedAudioCtx,
    destination: sharedCompressor || sharedAudioCtx.destination,
  };
}

/**
 * Unlocks browser AudioContext cleanly inside a user gesture handler.
 */
export function unlockAudioForNotifications(): void {
  try {
    const graph = getAudioGraph();
    if (graph && graph.ctx.state === 'suspended') {
      void graph.ctx.resume().catch(() => {});
    }
  } catch {
    // Ignore autoplay restriction errors
  }
}

async function playSynthSequence(
  notes: SynthNote[],
  options?: { enabled?: boolean; volume?: number; highVolume?: boolean }
): Promise<boolean> {
  if (options?.enabled === false) return false;
  const peakGain = calculateMasterOutputGain(
    options?.volume,
    options?.highVolume ?? true
  );
  try {
    const graph = getAudioGraph();
    if (!graph) return false;
    const { ctx, destination } = graph;
    if (ctx.state === 'suspended') {
      await ctx.resume().catch(() => {});
    }
    if (ctx.state !== 'running') return false;

    const now = ctx.currentTime;

    for (const n of notes) {
      // Primary harmonic voice
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = n.wave || 'triangle';
      osc.frequency.setValueAtTime(n.freq, now + n.start);

      gain.gain.setValueAtTime(0.0001, now + n.start);
      gain.gain.exponentialRampToValueAtTime(peakGain, now + n.start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + n.start + n.duration);

      osc.connect(gain);
      gain.connect(destination);
      osc.start(now + n.start);
      osc.stop(now + n.start + n.duration + 0.03);

      // Octave shimmer overtone for audible richness on small speakers
      const harmonicRatio = n.harmonicGain ?? 0.4;
      if (harmonicRatio > 0) {
        const overtone = ctx.createOscillator();
        const overGain = ctx.createGain();
        overtone.type = 'sine';
        overtone.frequency.setValueAtTime(n.freq * 2, now + n.start);
        overGain.gain.setValueAtTime(0.0001, now + n.start);
        overGain.gain.exponentialRampToValueAtTime(
          peakGain * harmonicRatio,
          now + n.start + 0.012
        );
        overGain.gain.exponentialRampToValueAtTime(
          0.0001,
          now + n.start + n.duration * 0.85
        );
        overtone.connect(overGain);
        overGain.connect(destination);
        overtone.start(now + n.start);
        overtone.stop(now + n.start + n.duration + 0.03);
      }
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Plays a rich, high-volume completion chime synthesized locally via Web Audio API.
 */
export async function playCompletionChime(options?: {
  enabled?: boolean;
  volume?: number;
  preset?: SoundPresetId;
  highVolume?: boolean;
}): Promise<boolean> {
  const notes = getSoundPresetNotes(options?.preset || 'fanfare_high');
  return playSynthSequence(notes, options);
}

/**
 * Crisp audible ping for incoming real-time studio or admin notifications.
 */
export async function playNotificationPingSound(options?: {
  enabled?: boolean;
  volume?: number;
  highVolume?: boolean;
}): Promise<boolean> {
  return playSynthSequence(
    [
      { freq: 880, start: 0, duration: 0.14, wave: 'triangle', harmonicGain: 0.4 },
      { freq: 1174.66, start: 0.09, duration: 0.24, wave: 'sine', harmonicGain: 0.35 },
    ],
    options
  );
}

/**
 * Distinct descending two-note tone for failed AI generations or publishing errors.
 */
export async function playErrorAlertSound(options?: {
  enabled?: boolean;
  volume?: number;
  highVolume?: boolean;
}): Promise<boolean> {
  return playSynthSequence(
    [
      { freq: 440, start: 0, duration: 0.16, wave: 'sawtooth', harmonicGain: 0.2 },
      { freq: 311.13, start: 0.14, duration: 0.28, wave: 'triangle', harmonicGain: 0.2 },
    ],
    options
  );
}

// ---------------------------------------------------------------------------
// Service-Worker Powered Device OS Push Notifications
// ---------------------------------------------------------------------------

let swRegPromise: Promise<ServiceWorkerRegistration | null> | null = null;
const recentlyShownTags = new Map<string, number>();

export function registerNotificationServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return Promise.resolve(null);
  }
  if (!swRegPromise) {
    swRegPromise = navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then(async (reg) => {
        try {
          return await navigator.serviceWorker.ready;
        } catch {
          return reg;
        }
      })
      .catch(() => null);
  }
  return swRegPromise;
}

export function getNotificationEnvironmentStatus(): {
  supported: boolean;
  serviceWorkerSupported: boolean;
  permission: NotificationPermission | 'unsupported';
  inIframe: boolean;
} {
  const supported = typeof window !== 'undefined' && 'Notification' in window;
  const serviceWorkerSupported =
    typeof window !== 'undefined' && 'serviceWorker' in navigator;
  let inIframe = false;
  try {
    inIframe = typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    inIframe = true;
  }
  return {
    supported,
    serviceWorkerSupported,
    permission: supported ? Notification.permission : 'unsupported',
    inIframe,
  };
}

export async function requestDeviceNotificationPermission(): Promise<{
  permission: NotificationPermission | 'unsupported';
  inIframe: boolean;
  swReady: boolean;
}> {
  const env = getNotificationEnvironmentStatus();
  if (!env.supported) {
    return { permission: 'unsupported', inIframe: env.inIframe, swReady: false };
  }
  const reg = await registerNotificationServiceWorker();
  let perm: NotificationPermission = Notification.permission;
  if (perm !== 'granted') {
    try {
      perm = await Notification.requestPermission();
    } catch {
      perm = Notification.permission;
    }
  }
  return { permission: perm, inIframe: env.inIframe, swReady: Boolean(reg) };
}

export async function requestBrowserNotificationPermission(): Promise<
  NotificationPermission | 'unsupported'
> {
  const res = await requestDeviceNotificationPermission();
  return res.permission;
}

export async function triggerDevicePushNotification(params: {
  enabled?: boolean;
  title: string;
  body: string;
  url?: string;
  tag?: string;
  onClick?: () => void;
}): Promise<boolean> {
  if (!params.enabled) return false;
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;

  const tag = params.tag || `craftsite-${Date.now()}`;
  const now = Date.now();
  const prevShownAt = recentlyShownTags.get(tag);
  if (prevShownAt && now - prevShownAt < 6000) {
    return false;
  }
  recentlyShownTags.set(tag, now);
  if (recentlyShownTags.size > 40) {
    const oldestKey = recentlyShownTags.keys().next().value;
    if (oldestKey) recentlyShownTags.delete(oldestKey);
  }

  const targetUrl = params.url || '/dashboard';

  // Prefer ServiceWorkerRegistration.showNotification (works across Desktop & Android mobile Chrome/Edge)
  try {
    const reg = await registerNotificationServiceWorker();
    if (reg && typeof reg.showNotification === 'function') {
      await reg.showNotification(params.title, {
        body: params.body,
        icon: '/favicon-192x192.png',
        badge: '/favicon-192x192.png',
        tag,
        data: { url: targetUrl },
      });
      return true;
    }
  } catch {
    // Fall back to standard Notification API below
  }

  try {
    const n = new Notification(params.title, {
      body: params.body,
      icon: '/favicon-192x192.png',
      tag,
    });
    n.onclick = () => {
      try {
        window.focus();
      } catch {
        // ignore
      }
      params.onClick?.();
      n.close();
    };
    return true;
  } catch {
    return false;
  }
}

export function triggerBrowserNotification(params: {
  enabled?: boolean;
  title: string;
  body: string;
  url?: string;
  tag?: string;
  onClick?: () => void;
}): void {
  void triggerDevicePushNotification(params);
}
