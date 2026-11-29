import type {
  DevelopmentFocusMode,
  FloatingControlCenterPrefs,
  FloatingTriggerPlacement,
  TargetStackPreset,
} from '../types/craftsite';

export type ControlCenterCategoryId =
  | 'ai'
  | 'generation'
  | 'devmode'
  | 'workspace'
  | 'preview'
  | 'project'
  | 'editor'
  | 'diagnostics'
  | 'preferences';

export interface ControlCenterCategoryMeta {
  id: ControlCenterCategoryId;
  label: string;
  shortLabel: string;
  description: string;
}

export const CONTROL_CENTER_CATEGORIES: ControlCenterCategoryMeta[] = [
  { id: 'ai', label: 'AI Provider & Model', shortLabel: 'AI', description: 'Switch active provider, connection, API key, or model' },
  { id: 'generation', label: 'Generation Controls', shortLabel: 'Generate', description: 'Mode, power, temperature, tokens, logs, stop/retry' },
  { id: 'devmode', label: 'Development Mode', shortLabel: 'Dev Mode', description: 'Stack target and specialized task guidance presets' },
  { id: 'workspace', label: 'Workspace Layout', shortLabel: 'Workspace', description: 'Tabs, files, fullscreen panes, memory, and device framing' },
  { id: 'preview', label: 'Preview Controls', shortLabel: 'Preview', description: 'Device size, orientation, zoom, reload, and new tab' },
  { id: 'project', label: 'Project Management', shortLabel: 'Project', description: 'Storage quota, checkpoints, publish, export, rename' },
  { id: 'editor', label: 'Code Editor', shortLabel: 'Editor', description: 'Save edits, font size, word wrap, find & format' },
  { id: 'diagnostics', label: 'Diagnostics & Repair', shortLabel: 'Diagnostics', description: 'Inspect errors, recheck bundle, or ask AI to repair' },
  { id: 'preferences', label: 'Preferences', shortLabel: 'Prefs', description: 'Theme, density, sound chime boost, notifications, customize' },
];

export interface DevelopmentFocusPreset {
  id: DevelopmentFocusMode;
  label: string;
  shortLabel: string;
  promptGuidance: string;
}

export const DEVELOPMENT_FOCUS_PRESETS: DevelopmentFocusPreset[] = [
  {
    id: 'general',
    label: 'General Studio Mode',
    shortLabel: 'General',
    promptGuidance: '',
  },
  {
    id: 'website',
    label: 'Marketing & Multi-Page Website',
    shortLabel: 'Website',
    promptGuidance:
      'Prioritize cohesive typography, editorial section hierarchy, smooth internal navigation, and clean semantic landmarks across pages.',
  },
  {
    id: 'web-app',
    label: 'Interactive Web App',
    shortLabel: 'Web App',
    promptGuidance:
      'Emphasize stateful client architecture, clear view transitions, local/session persistence where helpful, responsive toolbars, and empty/error states.',
  },
  {
    id: 'browser-game',
    label: '2D / 3D Browser Game',
    shortLabel: 'Game',
    promptGuidance:
      'Prioritize deterministic frame-rate-independent simulation loops, responsive keyboard/touch controls, crisp HUD readouts, pause/restart states, and smooth canvas sizing.',
  },
  {
    id: 'ui-redesign',
    label: 'UI Polish & Redesign',
    shortLabel: 'Redesign',
    promptGuidance:
      'Refine spacing rhythm, visual contrast, component hierarchy, and responsive polish while preserving working functionality and user data.',
  },
  {
    id: 'debug',
    label: 'Debug & Root-Cause Fix',
    shortLabel: 'Debug',
    promptGuidance:
      'Diagnose and fix runtime errors, broken imports, DOM mismatches, or CSS overlap cleanly without introducing regressions or mock stubs.',
  },
  {
    id: 'refactor',
    label: 'Clean Code Refactor',
    shortLabel: 'Refactor',
    promptGuidance:
      'Split oversized modules cleanly, remove dead code, keep state updates atomic, and maintain identical external behavior.',
  },
  {
    id: 'performance',
    label: 'Performance Optimization',
    shortLabel: 'Perf',
    promptGuidance:
      'Eliminate unnecessary re-renders, optimize heavy DOM/canvas work, lazy-load expensive assets cleanly, and minimize layout thrashing.',
  },
  {
    id: 'responsive',
    label: 'Responsive Mobile & Landscape Fit',
    shortLabel: 'Responsive',
    promptGuidance:
      'Verify zero horizontal overflow and comfortable 44px touch targets across 390px mobile portrait, mobile landscape, tablet, and desktop viewports.',
  },
  {
    id: 'accessibility',
    label: 'Accessibility Audit & Hardening',
    shortLabel: 'A11y',
    promptGuidance:
      'Enforce semantic landmarks, keyboard navigation, visible focus rings, form labels, alt descriptions, and WCAG AA contrast.',
  },
  {
    id: 'testing',
    label: 'QA Hardening & Edge Cases',
    shortLabel: 'QA / Test',
    promptGuidance:
      'Harden form validation, boundary states, offline/empty fallbacks, and defensive error handling across user interactions.',
  },
];

export const TARGET_STACK_PRESETS: Array<{
  id: TargetStackPreset;
  label: string;
  shortLabel: string;
  hint: string;
}> = [
  { id: 'auto', label: 'Auto Detect Stack', shortLabel: 'Auto', hint: 'Matches existing project files or user request' },
  { id: 'html-static', label: 'HTML5 + CSS3 + JS', shortLabel: 'HTML/CSS/JS', hint: 'Zero-build semantic multi-file site' },
  { id: 'react-vite', label: 'React 19 + TypeScript (TSX)', shortLabel: 'React TSX', hint: 'Modular components & ES module bundle' },
  { id: 'tailwind-landing', label: 'HTML + Tailwind CSS v4', shortLabel: 'Tailwind', hint: 'Utility-styled rapid web interface' },
  { id: 'threejs-app', label: 'Three.js / WebGL / Canvas', shortLabel: '3D / Canvas', hint: 'Interactive 2D canvas or 3D spatial scene' },
];

export interface ControlActionDescriptor {
  id: string;
  category: ControlCenterCategoryId;
  label: string;
  keywords: string[];
  description: string;
  defaultPinned?: boolean;
}

export const CONTROL_ACTION_REGISTRY: ControlActionDescriptor[] = [
  { id: 'ai.switch_provider', category: 'ai', label: 'Switch AI Provider / Connection', keywords: ['provider', 'model', 'gemini', 'openai', 'radox', 'openrouter', 'claude', 'connection'], description: 'Change active AI gateway or preconfigured provider', defaultPinned: true },
  { id: 'ai.switch_model', category: 'ai', label: 'Change Active Model', keywords: ['model', 'hydrogen', 'gpt', 'claude', 'deepseek'], description: 'Pick another compatible model on the active provider', defaultPinned: true },
  { id: 'ai.refresh_models', category: 'ai', label: 'Refresh Discovered Models', keywords: ['refresh', 'models', 'sync', 'list'], description: 'Re-fetch model catalogue from the active gateway' },
  { id: 'ai.change_key', category: 'ai', label: 'Update / Verify API Key', keywords: ['api', 'key', 'token', 'secret', 'vault'], description: 'Replace or verify the session key in memory' },

  { id: 'gen.mode', category: 'generation', label: 'Generation Mode (Stream / File-by-File)', keywords: ['stream', 'file-by-file', 'manifest', 'mode'], description: 'Switch between real-time streaming or phased manifest output' },
  { id: 'gen.power', category: 'generation', label: 'Model Power & Reasoning Effort', keywords: ['power', 'fast', 'balanced', 'high', 'max', 'thinking'], description: 'Tune speed vs depth tier for compatible models' },
  { id: 'gen.temperature_tokens', category: 'generation', label: 'Temperature & Max Tokens', keywords: ['temperature', 'tokens', 'creativity', 'limit'], description: 'Optional overrides for compatible gateways' },
  { id: 'gen.clarify', category: 'generation', label: 'Ask Before Building (Clarification Mode)', keywords: ['clarify', 'questions', 'plan'], description: 'Ask structured questions before generating files' },
  { id: 'gen.auto_preview', category: 'generation', label: 'Auto-Preview After Build', keywords: ['auto', 'preview', 'focus'], description: 'Automatically refresh and focus preview on completion' },
  { id: 'gen.activity_logs', category: 'generation', label: 'Show Live Build Activity Steps', keywords: ['logs', 'activity', 'steps', 'stream'], description: 'Toggle detailed real-time file/folder build progress' },
  { id: 'gen.stop', category: 'generation', label: 'Stop AI Generation', keywords: ['stop', 'cancel', 'abort'], description: 'Abort the currently running generation stream' },
  { id: 'gen.retry_manifest', category: 'generation', label: 'Retry Failed Files', keywords: ['retry', 'manifest', 'recover'], description: 'Retry files that failed during file-by-file build' },
  { id: 'gen.continue', category: 'generation', label: 'Continue Generation', keywords: ['continue', 'resume', 'prompt'], description: 'Ask the active model to continue completing pending work' },

  { id: 'dev.stack', category: 'devmode', label: 'Website Target Stack Preset', keywords: ['stack', 'react', 'html', 'tailwind', 'threejs', 'vite'], description: 'Guide the AI toward HTML, React TSX, Tailwind, or 3D' },
  { id: 'dev.focus', category: 'devmode', label: 'Development Focus Preset', keywords: ['focus', 'game', 'debug', 'refactor', 'performance', 'responsive', 'a11y'], description: 'Tailor engineering focus (App, Game, Debug, Redesign, etc.)' },

  { id: 'ws.tabs', category: 'workspace', label: 'Switch View (Preview / Code)', keywords: ['preview', 'code', 'view', 'tab'], description: 'Toggle active right workspace pane' },
  { id: 'ws.files', category: 'workspace', label: 'Open Project Files Drawer', keywords: ['files', 'explorer', 'folder', 'upload'], description: 'Browse, upload ZIPs, create or inspect project files' },
  { id: 'ws.fullscreen', category: 'workspace', label: 'Fullscreen Pane Controls', keywords: ['fullscreen', 'expand', 'chat', 'preview'], description: 'Expand chat left pane, expand right pane, or restore split' },
  { id: 'ws.memory', category: 'workspace', label: 'Project Memory & Notes', keywords: ['memory', 'context', 'requirements'], description: 'Inspect or update persistent project architecture memory' },
  { id: 'ws.layout', category: 'workspace', label: 'Workspace Device Layout Override', keywords: ['layout', 'desktop', 'tablet', 'portrait', 'landscape'], description: 'Test or force Desktop, Tablet, or Phone layouts' },

  { id: 'prev.device', category: 'preview', label: 'Preview Box Size (Desktop / Tablet / Mobile)', keywords: ['viewport', 'device', 'mobile', 'tablet', 'desktop'], description: 'Switch preview box framing size' },
  { id: 'prev.orientation', category: 'preview', label: 'Preview Portrait / Landscape Orientation', keywords: ['orientation', 'rotate', 'portrait', 'landscape'], description: 'Flip framed Tablet/Mobile preview box between portrait and landscape' },
  { id: 'prev.zoom', category: 'preview', label: 'Preview Scale Zoom (75% / 100% / 125%)', keywords: ['zoom', 'scale', 'fit'], description: 'Adjust live preview canvas zoom inside the frame', defaultPinned: true },
  { id: 'prev.reload', category: 'preview', label: 'Reload Preview Frame', keywords: ['refresh', 'reload', 'rerun'], description: 'Re-bundle and refresh the live sandbox frame', defaultPinned: true },
  { id: 'prev.newtab', category: 'preview', label: 'Open Preview in New Tab', keywords: ['tab', 'external', 'open'], description: 'Open the bundled HTML preview in a standalone browser tab' },

  { id: 'proj.storage', category: 'project', label: 'Project Storage & File Count', keywords: ['storage', 'quota', 'bytes', 'limit'], description: 'Inspect current project byte/file quota utilization' },
  { id: 'proj.rename', category: 'project', label: 'Rename Project', keywords: ['rename', 'title', 'name'], description: 'Update the active project name inline' },
  { id: 'proj.checkpoint', category: 'project', label: 'Save Checkpoint & Version History', keywords: ['version', 'checkpoint', 'history', 'restore', 'snapshot'], description: 'Create a manual snapshot or restore prior versions', defaultPinned: true },
  { id: 'proj.export', category: 'project', label: 'Export Project ZIP', keywords: ['zip', 'download', 'export'], description: 'Download all source files as a ZIP archive' },
  { id: 'proj.publish', category: 'project', label: 'Publish / Share Live Site', keywords: ['publish', 'deploy', 'url', 'qr', 'analytics', 'share'], description: 'Deploy or open/copy/share your live CraftSite URL', defaultPinned: true },
  { id: 'proj.team', category: 'project', label: 'Team Collaboration (Premium)', keywords: ['team', 'collaborate', 'invite', 'members', 'roles'], description: 'Invite editors/viewers, manage share links & access requests' },
  { id: 'proj.drive', category: 'project', label: 'Google Drive Backup & Sync', keywords: ['google', 'drive', 'backup', 'restore', 'cloud'], description: 'Export .craftsite.json backups or sync files with Google Drive' },
  { id: 'proj.github', category: 'project', label: 'GitHub Repository Sync', keywords: ['github', 'git', 'repo', 'branch', 'commit', 'push', 'pull'], description: 'Pull branches or push commits to GitHub repositories' },
  { id: 'proj.settings', category: 'project', label: 'Project & Watermark Settings', keywords: ['settings', 'watermark', 'meta'], description: 'Open site title, favicon, and watermark controls' },
  { id: 'proj.delete', category: 'project', label: 'Delete Project', keywords: ['delete', 'remove', 'trash'], description: 'Permanently delete this project with confirmation' },

  { id: 'ed.save', category: 'editor', label: 'Save Unsaved Code Changes', keywords: ['save', 'dirty', 'file'], description: 'Persist active Monaco buffer changes to Firebase', defaultPinned: true },
  { id: 'ed.tools', category: 'editor', label: 'Find / Format Document & Font Controls', keywords: ['find', 'replace', 'format', 'wrap', 'font', 'tab'], description: 'Trigger Monaco Find/Replace, Format, Word Wrap, Font Size' },

  { id: 'diag.summary', category: 'diagnostics', label: 'Console Errors & Bundle Health', keywords: ['console', 'error', 'warning', 'diagnostics'], description: 'Inspect runtime iframe errors and broken local imports' },
  { id: 'diag.fix_ai', category: 'diagnostics', label: 'Ask AI to Fix Errors', keywords: ['fix', 'ai', 'repair', 'debug'], description: 'Send detected console/bundler issues straight to AI', defaultPinned: true },
  { id: 'diag.recheck', category: 'diagnostics', label: 'Recheck Project Bundle', keywords: ['recheck', 'lint', 'verify', 'bundle'], description: 'Re-run client bundler diagnostics & copy diagnostic report' },

  { id: 'pref.appearance', category: 'preferences', label: 'Theme & Studio UI Density', keywords: ['theme', 'dark', 'light', 'density', 'compact'], description: 'Switch light/dark theme and compact/comfortable Studio density' },
  { id: 'pref.audio_push', category: 'preferences', label: 'Sound Chime & Push Notifications', keywords: ['sound', 'volume', 'boost', 'chime', 'push', 'notification'], description: 'Control completion chimes, high-volume boost, and push alerts' },
  { id: 'pref.customize', category: 'preferences', label: 'Customize Control Center Layout', keywords: ['pin', 'hide', 'placement', 'corner', 'reset'], description: 'Move trigger corner, toggle compact/expanded, pin/hide items, reset' },
];

export const DEFAULT_PINNED_IDS = CONTROL_ACTION_REGISTRY.filter((item) => item.defaultPinned).map(
  (item) => item.id
);

export function clampFloatingTriggerPosition(
  clientX: number,
  clientY: number,
  viewportW: number,
  viewportH: number,
  btnW = 148,
  btnH = 40
): { xPct: number; yPct: number } {
  const margin = 8;
  const maxX = Math.max(margin, viewportW - btnW - margin);
  const maxY = Math.max(margin, viewportH - btnH - margin);
  const clampedX = Math.min(maxX, Math.max(margin, clientX));
  const clampedY = Math.min(maxY, Math.max(margin, clientY));
  const spanX = Math.max(1, viewportW - btnW);
  const spanY = Math.max(1, viewportH - btnH);
  return {
    xPct: Number(((clampedX / spanX) * 100).toFixed(2)),
    yPct: Number(((clampedY / spanY) * 100).toFixed(2)),
  };
}

export function resolveFloatingTriggerCoords(
  customPosition: { xPct: number; yPct: number } | null | undefined,
  viewportW: number,
  viewportH: number,
  btnW = 148,
  btnH = 40
): { left: number; top: number } | null {
  if (
    !customPosition ||
    typeof customPosition.xPct !== 'number' ||
    typeof customPosition.yPct !== 'number' ||
    !Number.isFinite(customPosition.xPct) ||
    !Number.isFinite(customPosition.yPct)
  ) {
    return null;
  }
  const margin = 8;
  const spanX = Math.max(1, viewportW - btnW);
  const spanY = Math.max(1, viewportH - btnH);
  const rawLeft = (Math.min(100, Math.max(0, customPosition.xPct)) / 100) * spanX;
  const rawTop = (Math.min(100, Math.max(0, customPosition.yPct)) / 100) * spanY;
  return {
    left: Math.round(Math.min(Math.max(margin, viewportW - btnW - margin), Math.max(margin, rawLeft))),
    top: Math.round(Math.min(Math.max(margin, viewportH - btnH - margin), Math.max(margin, rawTop))),
  };
}

export function sanitizeControlCenterPrefs(
  raw?: FloatingControlCenterPrefs | null
): Required<FloatingControlCenterPrefs> {
  const placement: FloatingTriggerPlacement =
    raw?.placement === 'bottom-left' || raw?.placement === 'top-right'
      ? raw.placement
      : 'bottom-right';
  const validIds = new Set(CONTROL_ACTION_REGISTRY.map((a) => a.id));
  const pinnedIds = Array.isArray(raw?.pinnedIds)
    ? raw!.pinnedIds.filter((id) => validIds.has(id))
    : DEFAULT_PINNED_IDS;
  const hiddenIds = Array.isArray(raw?.hiddenIds)
    ? raw!.hiddenIds.filter((id) => validIds.has(id))
    : [];
  const orderIds = Array.isArray(raw?.orderIds)
    ? raw!.orderIds.filter((id) => validIds.has(id))
    : CONTROL_ACTION_REGISTRY.map((a) => a.id);

  const rawPos = raw?.customPosition;
  const customPosition =
    rawPos &&
    typeof rawPos.xPct === 'number' &&
    typeof rawPos.yPct === 'number' &&
    Number.isFinite(rawPos.xPct) &&
    Number.isFinite(rawPos.yPct)
      ? {
          xPct: Math.min(100, Math.max(0, Number(rawPos.xPct.toFixed(2)))),
          yPct: Math.min(100, Math.max(0, Number(rawPos.yPct.toFixed(2)))),
        }
      : null;

  return {
    visible: raw?.visible !== false,
    placement,
    customPosition,
    expanded: Boolean(raw?.expanded),
    pinnedIds: Array.from(new Set(pinnedIds)),
    hiddenIds: Array.from(new Set(hiddenIds)),
    orderIds: Array.from(
      new Set([...orderIds, ...CONTROL_ACTION_REGISTRY.map((a) => a.id)])
    ),
  };
}

export function filterControlActions(
  items: ControlActionDescriptor[],
  options: {
    query?: string;
    category?: ControlCenterCategoryId | 'all';
    hiddenIds?: string[];
    includeHidden?: boolean;
  }
): ControlActionDescriptor[] {
  const q = (options.query || '').trim().toLowerCase();
  const hiddenSet = new Set(options.hiddenIds || []);

  return items.filter((item) => {
    if (!options.includeHidden && hiddenSet.has(item.id)) return false;
    if (!q && options.category && options.category !== 'all' && item.category !== options.category) {
      return false;
    }
    if (!q) return true;
    const haystack = [
      item.label,
      item.description,
      item.category,
      ...item.keywords,
    ]
      .join(' ')
      .toLowerCase();
    return q.split(/\s+/).every((part) => haystack.includes(part));
  });
}

export interface ContextAwareSuggestion {
  id: string;
  title: string;
  subtitle: string;
  severity: 'info' | 'warning' | 'danger' | 'success';
  actionId:
    | 'stop_generation'
    | 'fix_errors'
    | 'save_dirty_file'
    | 'inspect_storage'
    | 'open_published'
    | 'publish_project';
}

export function getContextAwareSuggestions(ctx: {
  generating: boolean;
  errorCount: number;
  isFileDirty: boolean;
  dirtyFilePath?: string | null;
  isNearLimit: boolean;
  isOverQuota: boolean;
  publishedSlug?: string | null;
  buildPhaseLabel?: string;
}): ContextAwareSuggestion[] {
  const suggestions: ContextAwareSuggestion[] = [];

  if (ctx.generating) {
    suggestions.push({
      id: 'ctx-generating',
      title: 'Generation Active',
      subtitle: ctx.buildPhaseLabel || 'AI is building workspace files…',
      severity: 'info',
      actionId: 'stop_generation',
    });
  }

  if (ctx.errorCount > 0) {
    suggestions.push({
      id: 'ctx-errors',
      title: `${ctx.errorCount} Runtime/Bundle Error${ctx.errorCount === 1 ? '' : 's'} Detected`,
      subtitle: 'Send diagnostic trace directly to AI for repair',
      severity: 'danger',
      actionId: 'fix_errors',
    });
  }

  if (ctx.isFileDirty) {
    suggestions.push({
      id: 'ctx-dirty',
      title: 'Unsaved Code Edits',
      subtitle: ctx.dirtyFilePath ? `${ctx.dirtyFilePath} has unsaved changes` : 'Save editor buffer',
      severity: 'warning',
      actionId: 'save_dirty_file',
    });
  }

  if (ctx.isOverQuota || ctx.isNearLimit) {
    suggestions.push({
      id: 'ctx-quota',
      title: ctx.isOverQuota ? 'Project Over Plan Quota' : 'Approaching Storage Quota',
      subtitle: ctx.isOverQuota
        ? 'Existing files kept safely; clean up or upgrade to write new files'
        : 'Review heaviest files to keep builds fast',
      severity: ctx.isOverQuota ? 'danger' : 'warning',
      actionId: 'inspect_storage',
    });
  }

  if (ctx.publishedSlug) {
    suggestions.push({
      id: 'ctx-live',
      title: `Live at /${ctx.publishedSlug}`,
      subtitle: 'Open, copy link, or view site analytics',
      severity: 'success',
      actionId: 'open_published',
    });
  }

  return suggestions;
}

export function getDevelopmentFocusGuidance(mode?: DevelopmentFocusMode): string {
  if (!mode || mode === 'general') return '';
  return DEVELOPMENT_FOCUS_PRESETS.find((p) => p.id === mode)?.promptGuidance || '';
}
