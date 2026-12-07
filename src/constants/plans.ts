import type {
  AdminPermissionKey,
  AdminPermissions,
  BuiltinAIProviderId,
  PromptTemplate,
  ProviderSetting,
  SubscriptionPlan,
  TelegramSettings,
} from '../types/craftsite';

export const KB = 1024;
export const MB = 1024 * 1024;

export const RESERVED_PLATFORM_SLUGS = new Set([
  'login',
  'signup',
  'register',
  'forgot-password',
  'reset-password',
  'pricing',
  'dashboard',
  'projects',
  'editor',
  'settings',
  'billing',
  'account',
  'integrations',
  'team',
  'admin',
  'api',
  'assets',
  'preview',
  'shtml',
  'favicon.ico',
  'favicon.svg',
  'robots.txt',
  'sitemap.xml',
  'about-craftsite',
  'oauth',
  'mcp',
  'openapi.json',
  '.well-known',
]);

export const DEFAULT_FREE_PLAN: SubscriptionPlan = {
  id: 'free',
  name: 'Free Plan',
  tagline: 'For personal sites, prototypes, and BYOK experimentation',
  description:
    'Start designing, previewing, and publishing websites with your own AI API keys.',
  monthlyPrice: 0,
  yearlyPrice: 0,
  promoMonthlyPrice: null,
  promoYearlyPrice: null,
  currency: 'USD',
  billingPeriodLabel: 'per month',
  enabled: true,
  publiclyDisplayed: true,
  configVersion: 1,
  limits: {
    maxActiveProjects: 3,
    maxFileSizeBytes: 1 * MB,
    maxZipUploadBytes: 3 * MB,
    maxZipExtractedBytes: 4 * MB,
    maxProjectStorageBytes: 5 * MB,
    maxFilesPerProject: 50,
    maxFoldersPerProject: 20,
    maxNestingDepth: 8,
    warningThresholdPct: 80,
    maxTeamMembersPerProject: 0,
    maxPendingInvitationsPerProject: 0,
  },
  features: {
    manualSourceEdit: false,
    advancedMonaco: false,
    advancedFileOps: false,
    zipDownload: false,
    versionHistory: false,
    manualVersionSave: false,
    projectRestore: false,
    advancedDiagnostics: false,
    devModeControls: true,
    aiGeneration: true,
    customProviders: false,
    teamCollaboration: false,
    projectSharing: false,
    fileSharing: false,
    googleDriveIntegration: true,
    githubIntegration: true,
  },
  updatedAt: 0,
};

export const DEFAULT_PREMIUM_PLAN: SubscriptionPlan = {
  id: 'premium',
  name: 'Premium Plan',
  tagline: 'For shipping production client sites with full Monaco editing & version control',
  description:
    'Unlock full source editing, custom API gateways, checkpoints, ZIP exports, and higher storage quotas.',
  monthlyPrice: 19,
  yearlyPrice: 180,
  promoMonthlyPrice: null,
  promoYearlyPrice: null,
  currency: 'USD',
  billingPeriodLabel: 'per month',
  enabled: true,
  publiclyDisplayed: true,
  configVersion: 1,
  limits: {
    maxActiveProjects: 25,
    maxFileSizeBytes: 1 * MB,
    maxZipUploadBytes: 4 * MB,
    maxZipExtractedBytes: 5 * MB,
    maxProjectStorageBytes: 10 * MB,
    maxFilesPerProject: 100,
    maxFoldersPerProject: 50,
    maxNestingDepth: 8,
    warningThresholdPct: 80,
    maxTeamMembersPerProject: 15,
    maxPendingInvitationsPerProject: 25,
  },
  features: {
    manualSourceEdit: true,
    advancedMonaco: true,
    advancedFileOps: true,
    zipDownload: true,
    versionHistory: true,
    manualVersionSave: true,
    projectRestore: true,
    advancedDiagnostics: true,
    devModeControls: true,
    aiGeneration: true,
    customProviders: true,
    teamCollaboration: true,
    projectSharing: true,
    fileSharing: true,
    googleDriveIntegration: true,
    githubIntegration: true,
  },
  updatedAt: 0,
};

export const ALL_ADMIN_PERMISSIONS: {
  key: AdminPermissionKey;
  label: string;
  description: string;
}[] = [
  {
    key: 'userManagement',
    label: 'User management',
    description: 'Search users, inspect usage, suspend or restore accounts.',
  },
  {
    key: 'subscriptionManagement',
    label: 'Subscription management',
    description: 'Grant, extend, or revoke Premium access manually.',
  },
  {
    key: 'planManagement',
    label: 'Plan management',
    description: 'Edit Free and Premium quotas, pricing, and feature flags.',
  },
  {
    key: 'siteModeration',
    label: 'Published-site moderation',
    description: 'Inspect, disable, restore, or release published slugs.',
  },
  {
    key: 'announcementManagement',
    label: 'Announcement management',
    description: 'Publish or remove platform-wide dashboard announcements.',
  },
  {
    key: 'providerConfig',
    label: 'Provider configuration',
    description: 'Toggle AI providers, platform settings, and maintenance mode.',
  },
  {
    key: 'promptManagement',
    label: 'Prompt management',
    description: 'Author, version, and activate CraftSite prompt templates.',
  },
  {
    key: 'analyticsAccess',
    label: 'Analytics & audit logs',
    description: 'View platform metrics and immutable administrator audit logs.',
  },
];

export const FULL_ADMIN_PERMISSIONS: AdminPermissions = {
  userManagement: true,
  subscriptionManagement: true,
  planManagement: true,
  siteModeration: true,
  announcementManagement: true,
  providerConfig: true,
  promptManagement: true,
  analyticsAccess: true,
};

export const EMPTY_ADMIN_PERMISSIONS: AdminPermissions = {
  userManagement: false,
  subscriptionManagement: false,
  planManagement: false,
  siteModeration: false,
  announcementManagement: false,
  providerConfig: false,
  promptManagement: false,
  analyticsAccess: false,
};

export const DEFAULT_PROVIDERS: Record<BuiltinAIProviderId, ProviderSetting> = {
  gemini: {
    id: 'gemini',
    name: 'Google Gemini',
    enabled: true,
    globalInstructions: '',
    corsNote: 'Routed through CraftSite server-side @google/genai endpoints for all users.',
  },
  openai: {
    id: 'openai',
    name: 'OpenAI',
    enabled: true,
    globalInstructions: '',
    corsNote: 'Supports direct browser CORS requests to api.openai.com with your personal key.',
  },
  openrouter: {
    id: 'openrouter',
    name: 'OpenRouter',
    enabled: true,
    globalInstructions: '',
    corsNote: 'Supports direct browser CORS requests across 200+ models via openrouter.ai.',
  },
  anthropic: {
    id: 'anthropic',
    name: 'Anthropic Claude',
    enabled: true,
    globalInstructions: '',
    corsNote:
      'Requires anthropic-dangerous-direct-browser-access header; some browser environments or proxies may enforce CORS restrictions.',
  },
};

export const DEFAULT_TELEGRAM_SETTINGS: TelegramSettings = {
  telegramUrl: 'https://t.me/craftsite_admin',
  paymentMessage:
    'Send your CraftSite account email and preferred billing cycle (Monthly or Yearly) via Telegram. Your Premium plan is activated manually after payment verification.',
  updatedAt: 0,
};

export const DEFAULT_PROMPT_TEMPLATE: PromptTemplate = {
  id: 'default-web-builder',
  name: 'CraftSite Production Web Architect',
  description:
    'Structured multi-page HTML/CSS/JS generation system prompt with accessibility and responsive standards.',
  active: true,
  currentVersion: 1,
  systemInstructions:
    'You are CraftSite Builder, an expert full-stack static web architect. Generate complete, production-ready multi-file websites using clean semantic HTML5, modern CSS3 (responsive layouts, custom properties, clean typography), and modular vanilla JavaScript. Never output empty placeholder files or TODO stubs.',
  websiteGuidelines:
    'Always include an index.html entry point, structured stylesheets (e.g. assets/css/style.css), and interactive scripts (e.g. assets/js/main.js). When building multi-page sites, ensure all relative navigation links (e.g. about.html, contact.html) resolve properly within the project directory.',
  codingStandards:
    'Write valid W3C HTML5, well-structured CSS without broken imports, and strict vanilla JS wrapped safely in DOMContentLoaded or IIFEs. Keep all assets self-contained or inline SVG so published sites load reliably offline or in sandboxed iframes.',
  responsiveRules:
    'Ensure mobile-first responsiveness at 375px, 768px, and 1440px breakpoints. Include responsive navigation drawers for mobile viewports and avoid horizontal overflow.',
  accessibilityRules:
    'Use semantic landmarks (<header>, <nav>, <main>, <footer>), accessible button/form labels, alt text on images, keyboard focus states, and WCAG AA contrast ratios.',
  securityRules:
    'Never embed any user API keys, secrets, or external tracking tokens inside generated files. Sanitize any user-submitted DOM text in generated scripts using textContent instead of unsafe innerHTML.',
  updatedAt: 0,
};
