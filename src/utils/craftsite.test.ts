import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateProjectPath,
  validateSiteSlug,
  pathToRtdbId,
  isTextFilePath,
  inferMonacoLanguage,
} from './pathValidation';
import { buildStorageQuotaSummary, checkUploadAndStorageQuota } from './quotaEngine';
import { DEFAULT_FREE_PLAN, DEFAULT_PREMIUM_PLAN } from '../constants/plans';
import {
  bundlePageToSrcDoc,
  buildSynthesizedReactHostHtml,
  preprocessCssSyntax,
  resolveRelativeAssetPath,
  validateProjectDiagnostics,
  type VirtualFileEntry,
} from './previewBundler';
import {
  buildOrchestratedPrompt,
  buildPromptEnhancerPayload,
  classifyTaskIntent,
  parseFileManifest,
  parseFileOperations,
  parseSingleGeneratedFile,
  selectEffectiveCustomPrompts,
} from './promptOrchestrator';
import {
  applyProjectSettingsToHtml,
  getDefaultProjectSettings,
  stripCraftsiteWatermark,
} from './watermark';
import {
  classifyProviderError,
  evaluateModelCompatibility,
} from './errorClassifier';
import {
  diffSubscriptionPlans,
  formatPlanPrice,
  getCurrencySymbol,
  getEffectivePlanPrice,
  normalizePlansMap,
  validateSubscriptionPlan,
} from './planConfig';
import {
  canUserCreateCustomProvider,
  canUserUseConnection,
} from './providerAccess';
import {
  CONTROL_ACTION_REGISTRY,
  clampFloatingTriggerPosition,
  filterControlActions,
  getContextAwareSuggestions,
  getDevelopmentFocusGuidance,
  resolveFloatingTriggerCoords,
  sanitizeControlCenterPrefs,
} from './floatingControlConfig';
import { computeAutoCheckpointPruneIds } from './versionHistory';
import type { CustomPromptItem, ProjectFile, ProjectVersion } from '../types/craftsite';

test('path validation blocks traversal, absolute paths, and excessive nesting', () => {
  assert.equal(validateProjectPath('../secret.txt').valid, false);
  assert.equal(validateProjectPath('assets/../../etc/passwd').valid, false);
  assert.equal(validateProjectPath('a/b/c/d/e/f/g/h/i/j.html', 8).valid, false);

  const ok = validateProjectPath('./assets/css/style.css');
  assert.equal(ok.valid, true);
  assert.equal(ok.normalized, 'assets/css/style.css');

  const rtdbId = pathToRtdbId(ok.normalized);
  assert.equal(/[.#$[\]/]/.test(rtdbId), false);
});

test('slug validation rejects reserved platform routes and normalizes valid slugs', () => {
  assert.equal(validateSiteSlug('admin').valid, false);
  assert.equal(validateSiteSlug('login').valid, false);
  assert.equal(validateSiteSlug('dashboard').valid, false);
  assert.equal(validateSiteSlug('ab').valid, false);

  const good = validateSiteSlug('  My Portfolio 2026! ');
  assert.equal(good.valid, true);
  assert.equal(good.slug, 'my-portfolio-2026');
});

test('quota engine enforces Free and Premium file, ZIP, and total storage limits', () => {
  const overFileLimit = checkUploadAndStorageQuota({
    limits: DEFAULT_FREE_PLAN.limits,
    existingFiles: [],
    incomingFiles: [
      {
        path: 'hero.png',
        type: 'file',
        originalSize: 1.5 * 1024 * 1024,
        encodedSize: 2 * 1024 * 1024,
      },
    ],
  });
  assert.equal(overFileLimit.allowed, false);

  const overZipLimit = checkUploadAndStorageQuota({
    limits: DEFAULT_FREE_PLAN.limits,
    existingFiles: [],
    zipArchiveSizeBytes: 3.5 * 1024 * 1024,
    incomingFiles: [],
  });
  assert.equal(overZipLimit.allowed, false);

  const premiumZipOk = checkUploadAndStorageQuota({
    limits: DEFAULT_PREMIUM_PLAN.limits,
    existingFiles: [],
    zipArchiveSizeBytes: 3.5 * 1024 * 1024,
    incomingFiles: [
      {
        path: 'index.html',
        type: 'file',
        originalSize: 4096,
        encodedSize: 4096,
      },
    ],
  });
  assert.equal(premiumZipOk.allowed, true);
});

test('preview bundler resolves relative CSS, JS, and Base64 image assets across pages', () => {
  assert.equal(
    resolveRelativeAssetPath('blog/post.html', '../css/site.css'),
    'css/site.css'
  );

  const bundled = bundlePageToSrcDoc(
    [
      {
        path: 'about.html',
        mimeType: 'text/html',
        encoding: 'utf8',
        content:
          '<html><head><link rel="stylesheet" href="assets/style.css"></head><body><img src="assets/logo.png"><script src="assets/app.js"></script></body></html>',
      },
      {
        path: 'assets/style.css',
        mimeType: 'text/css',
        encoding: 'utf8',
        content: 'body { color: #09090b; }',
      },
      {
        path: 'assets/app.js',
        mimeType: 'application/javascript',
        encoding: 'utf8',
        content: 'console.log("loaded");',
      },
      {
        path: 'assets/logo.png',
        mimeType: 'image/png',
        encoding: 'base64',
        content: 'AAAA',
      },
    ],
    'about'
  );

  assert.equal(bundled.notFound, false);
  assert.equal(bundled.resolvedPath, 'about.html');
  assert.match(bundled.html, /<style data-craftsite-src="assets\/style\.css">/);
  assert.match(bundled.html, /data:image\/png;base64,AAAA/);
  assert.match(bundled.html, /console\.log\("loaded"\)/);
});

test('prompt orchestrator and structured operation parsers extract operations, manifests, and suggestions', () => {
  const orchestrated = buildOrchestratedPrompt({
    projectFiles: [],
    chatHistory: [],
    userPrompt: 'Build a clean monochrome architecture studio site.',
    mode: 'stream',
  });
  assert.match(orchestrated.systemInstruction, /PROJECT MEMORY/);
  assert.match(orchestrated.systemInstruction, /ACCESSIBILITY REQUIREMENTS/);

  const parsedOps = parseFileOperations(
    `Built your studio page.\n<craftsite_ops>[{"op":"create_file","path":"index.html","content":"<h1>Studio</h1>"},{"op":"complete_generation","summary":"Done"}]</craftsite_ops>\n<craftsite_suggestions>[{"title":"Add Contact Form","instruction":"Add a responsive contact form section."}]</craftsite_suggestions>`
  );
  assert.equal(parsedOps.operations.length, 2);
  assert.equal(parsedOps.operations[0].path, 'index.html');
  assert.equal(parsedOps.narrative, 'Built your studio page.');
  assert.equal(parsedOps.suggestions.length, 1);
  assert.equal(parsedOps.suggestions[0].title, 'Add Contact Form');

  const manifest = parseFileManifest(
    `<craftsite_manifest>[{"path":"index.html","purpose":"Home"},{"path":"styles.css","purpose":"Styles"}]</craftsite_manifest>`
  );
  assert.equal(manifest.length, 2);
  assert.equal(manifest[0].status, 'pending');

  const singleFile = parseSingleGeneratedFile(
    `<craftsite_file path="index.html">\n<!doctype html><html></html>\n</craftsite_file>`,
    'index.html'
  );
  assert.equal(singleFile, '<!doctype html><html></html>');

  const enhancer = buildPromptEnhancerPayload({
    rawPrompt: 'Create a portfolio',
    style: 'Technical',
    projectName: 'My Portfolio',
  });
  assert.match(enhancer.systemInstruction, /Enhancement Style: Technical/);
  assert.match(enhancer.messages[0].content, /Create a portfolio/);
});

test('per-project watermark injection and physical removal preserve user footer branding', () => {
  const baseHtml =
    '<!doctype html><html><head><title>Acme Studio</title></head><body><main><h1>Acme</h1></main><footer><p>Copyright 2026 Acme Architecture Studio</p></footer></body></html>';

  const enabledSettings = getDefaultProjectSettings({
    name: 'Acme Studio',
    description: 'Architecture site',
  });
  assert.equal(enabledSettings.watermark.enabled, true);

  const publishedWithBadge = applyProjectSettingsToHtml(baseHtml, enabledSettings);
  assert.match(publishedWithBadge, /data-craftsite-watermark="true"/);
  assert.match(publishedWithBadge, /Made with CraftSite/);
  assert.match(publishedWithBadge, /Copyright 2026 Acme Architecture Studio/);

  const disabledSettings = {
    ...enabledSettings,
    watermark: { ...enabledSettings.watermark, enabled: false },
  };
  const publishedWithoutBadge = applyProjectSettingsToHtml(
    publishedWithBadge,
    disabledSettings
  );
  assert.doesNotMatch(publishedWithoutBadge, /data-craftsite-watermark/);
  assert.doesNotMatch(publishedWithoutBadge, /Made with CraftSite/);
  assert.match(publishedWithoutBadge, /Copyright 2026 Acme Architecture Studio/);

  const strippedCustom = stripCraftsiteWatermark(
    '<html><body><div>Made with CraftSite</div><footer>My Brand Footer</footer></body></html>'
  );
  assert.doesNotMatch(strippedCustom, /Made with CraftSite/);
  assert.match(strippedCustom, /My Brand Footer/);
});

test('admin custom prompt access filtering, ordering, and placement work deterministically', () => {
  const samplePrompts: CustomPromptItem[] = [
    {
      id: 'p1',
      name: 'Universal Coding Rules',
      description: 'For everyone',
      content: 'Use clean CSS Grid.',
      enabled: true,
      order: 2,
      accessType: 'both',
      createdAt: 100,
      updatedAt: 100,
    },
    {
      id: 'p2',
      name: 'Free Starter Notice',
      description: 'Free tier only',
      content: 'Keep assets lightweight.',
      enabled: true,
      order: 1,
      accessType: 'free_only',
      createdAt: 101,
      updatedAt: 101,
    },
    {
      id: 'p3',
      name: 'Premium Polish',
      description: 'Premium only',
      content: 'Include micro-interaction transitions.',
      enabled: true,
      order: 0,
      accessType: 'premium_only',
      createdAt: 102,
      updatedAt: 102,
    },
    {
      id: 'p4',
      name: 'Disabled Rule',
      description: 'Off',
      content: 'Should not inject.',
      enabled: false,
      order: 0,
      accessType: 'both',
      createdAt: 103,
      updatedAt: 103,
    },
  ];

  const freeSet = selectEffectiveCustomPrompts(samplePrompts, false);
  assert.deepEqual(
    freeSet.map((p) => p.id),
    ['p2', 'p1']
  );

  const premiumSet = selectEffectiveCustomPrompts(samplePrompts, true);
  assert.deepEqual(
    premiumSet.map((p) => p.id),
    ['p3', 'p1']
  );

  const promptAfter = buildOrchestratedPrompt({
    customPrompts: samplePrompts,
    customPromptPlacement: 'after_context',
    isPremiumActive: true,
    projectFiles: [],
    chatHistory: [],
    userPrompt: 'Update hero',
    mode: 'stream',
  });
  assert.deepEqual(promptAfter.appliedCustomPromptNames, [
    'Premium Polish',
    'Universal Coding Rules',
  ]);
  assert.ok(
    promptAfter.systemInstruction.indexOf('9. EXISTING PROJECT FILES') <
      promptAfter.systemInstruction.indexOf('Premium Polish')
  );
  assert.doesNotMatch(promptAfter.systemInstruction, /Should not inject/);
});

test('error classifier and model compatibility evaluator distinguish quota, invalid keys, and unsupported models', () => {
  const quotaErr = classifyProviderError(
    'openai',
    new Error('HTTP 429 RESOURCE_EXHAUSTED quota exceeded'),
    429
  );
  assert.equal(quotaErr.category, 'quota_exceeded');
  assert.equal(quotaErr.recoverableWithNewKey, true);

  const keyErr = classifyProviderError(
    'openrouter',
    new Error('HTTP 401 invalid_api_key'),
    401
  );
  assert.equal(keyErr.category, 'invalid_key');
  assert.equal(keyErr.recoverableWithNewKey, true);

  assert.equal(
    evaluateModelCompatibility('openai', 'text-embedding-3-large').isCompatibleForCodeGen,
    false
  );
  assert.equal(
    evaluateModelCompatibility('openai', 'gpt-4o').isCompatibleForCodeGen,
    true
  );

  // Active & retired Gemini models + specialized agents
  assert.equal(
    evaluateModelCompatibility('gemini', 'gemini-4-hydrogen').isCompatibleForCodeGen,
    true
  );
  assert.equal(
    evaluateModelCompatibility('gemini', 'gemini-3.5-flash').isCompatibleForCodeGen,
    true
  );
  assert.equal(
    evaluateModelCompatibility('gemini', 'gemini-3.5-flash-lite').isCompatibleForCodeGen,
    true
  );
  assert.equal(
    evaluateModelCompatibility('gemini', 'gemini-3.8-flash').isCompatibleForCodeGen,
    true
  );
  assert.equal(
    evaluateModelCompatibility('gemini', 'gemma-4-31b-it').isCompatibleForCodeGen,
    true
  );
  assert.equal(
    evaluateModelCompatibility('gemini', 'gemini-3-pro-image').isCompatibleForCodeGen,
    false
  );
  assert.equal(
    evaluateModelCompatibility('gemini', 'antigravity-preview-latest').isCompatibleForCodeGen,
    false
  );
  assert.equal(
    evaluateModelCompatibility('gemini', 'gemini-2.5-flash').isCompatibleForCodeGen,
    false
  );

  const geminiKeyErr = classifyProviderError(
    'gemini',
    new Error('API key not valid. Please pass a valid API key.'),
    400
  );
  assert.equal(geminiKeyErr.category, 'invalid_key');
  assert.equal(geminiKeyErr.recoverableWithNewKey, true);
});

test('hardened operation parser handles fenced JSON inside <craftsite_ops> and <craftsite_file> fallback tags', () => {
  const fencedOps = parseFileOperations(
    `Updated site.\n<craftsite_ops>\n\`\`\`json\n[{"op":"write_file","path":"index.html","content":"<h1>Hi</h1>"}]\n\`\`\`\n</craftsite_ops>`
  );
  assert.equal(fencedOps.operations.length, 1);
  assert.equal(fencedOps.operations[0].path, 'index.html');

  const fallbackFiles = parseFileOperations(
    `Created files directly.\n<craftsite_file path="index.html">\n<!doctype html><h1>Hello</h1>\n</craftsite_file>\n<craftsite_file path="styles.css">\nbody{margin:0;}\n</craftsite_file>`
  );
  assert.equal(fallbackFiles.operations.length, 2);
  assert.equal(fallbackFiles.operations[0].op, 'write_file');
  assert.equal(fallbackFiles.operations[1].path, 'styles.css');
  assert.equal(fallbackFiles.narrative, 'Created files directly.');
});

import {
  buildCompletedStepsFromOperations,
  parseStreamingBuildActivity,
  stripRawBuildTags,
} from './streamActivityParser';
import { apiKeyVault } from '../services/ai/providers/vault';

test('streaming build activity parser tracks live folders, files, checking state, and strips raw tags', () => {
  const thinking = parseStreamingBuildActivity('');
  assert.equal(thinking.phase, 'thinking');
  assert.equal(thinking.steps.length, 0);

  const partialStream =
    'Designing a crisp landing page.\n<craftsite_ops>[{"op":"create_folder","path":"assets/css"},{"op":"write_file","path":"index.html","content":"<!doctype html><html><body><h1>Acme</h1></body></html>"},{"op":"write_file","path":"assets/css/styles.css","content":"body { margin: 0; color: #111;';

  const live = parseStreamingBuildActivity(partialStream);
  assert.equal(live.phase, 'writing');
  assert.equal(live.cleanNarrative, 'Designing a crisp landing page.');
  assert.equal(live.steps.length, 3);
  assert.equal(live.steps[0].op, 'create_folder');
  assert.equal(live.steps[0].path, 'assets/css');
  assert.equal(live.steps[0].status, 'checking');
  assert.equal(live.steps[1].op, 'write_file');
  assert.equal(live.steps[1].path, 'index.html');
  assert.equal(live.steps[2].op, 'write_file');
  assert.equal(live.steps[2].path, 'assets/css/styles.css');
  assert.equal(live.steps[2].status, 'in_progress');
  assert.match(live.activeStepLabel || '', /Writing file: assets\/css\/styles\.css/);

  assert.equal(
    stripRawBuildTags('Summary.\n<craftsite_ops>[{"op":"write_file"'),
    'Summary.'
  );

  const fallbackActivity = parseStreamingBuildActivity(
    'Building CSS.\n<craftsite_file path="styles.css">body { background: #fff;'
  );
  assert.equal(fallbackActivity.phase, 'writing');
  assert.equal(fallbackActivity.steps[0].path, 'styles.css');
  assert.equal(fallbackActivity.steps[0].status, 'in_progress');

  const doneSteps = buildCompletedStepsFromOperations(
    [
      { op: 'create_folder', path: 'assets' },
      { op: 'write_file', path: 'index.html', content: '<h1>OK</h1>' },
      { op: 'replace_file', path: 'app.js', content: 'console.log(1);' },
    ],
    ['app.js: Quota exceeded']
  );
  assert.equal(doneSteps[0].actionLabel, 'Created folder');
  assert.equal(doneSteps[0].status, 'completed');
  assert.equal(doneSteps[1].actionLabel, 'Written file');
  assert.equal(doneSteps[1].status, 'completed');
  assert.equal(doneSteps[2].status, 'error');
});

test('session key vault retrieves saved provider keys and wipes cleanly on clearAll', () => {
  apiKeyVault.clearAll();
  apiKeyVault.set('openai', {
    apiKey: 'sk-test-session-123',
    verified: true,
    models: [{ id: 'gpt-4o', name: 'gpt-4o', provider: 'openai', supportsStreaming: true }],
    selectedModel: 'gpt-4o',
  });
  assert.equal(apiKeyVault.getEffectiveKey('openai'), 'sk-test-session-123');
  assert.equal(apiKeyVault.getEffectiveKey('openai', 'sk-override'), 'sk-override');
  apiKeyVault.clearAll();
  assert.equal(apiKeyVault.getEffectiveKey('openai'), '');
  assert.equal(apiKeyVault.get('openai'), undefined);
});

test('operation parser recovers unclosed tags, invalid escapes, literal newlines, truncated tail, wrapper objects, markdown blocks, and raw HTML', () => {
  // 1. Invalid JS/CSS escapes (\s, \d, \., \2022) + literal newlines inside strings + trailing comma
  const lenientJson = `Generated files.\n<craftsite_ops>[\n  {"op":"write_file","path":"app.js","content":"const re = /^\\s+\\d+\\.txt$/;
console.log(re);"},\n  {"op":"write_file","path":"style.css","content":".dot::before{content:'\\2022';}"},\n]</craftsite_ops>`;
  const parsedLenient = parseFileOperations(lenientJson);
  assert.equal(parsedLenient.operations.length, 2);
  assert.equal(parsedLenient.operations[0].path, 'app.js');
  assert.match(parsedLenient.operations[0].content || '', /\^\\s\+\\d\+\\\.txt\$/);
  assert.equal(parsedLenient.operations[1].path, 'style.css');
  assert.match(parsedLenient.operations[1].content || '', /\\2022/);

  // 2. Unclosed <craftsite_ops> with truncated final object (salvages completed preceding objects)
  const truncatedStream = `Working on site.\n<craftsite_ops>[{"op":"create_folder","path":"assets"},{"op":"create_file","path":"index.html","content":"<h1>Home</h1>"},{"op":"write_file","path":"styles.css","content":"body { color: #000`;
  const salvaged = parseFileOperations(truncatedStream);
  assert.equal(salvaged.narrative, 'Working on site.');
  assert.equal(salvaged.operations.length, 2);
  assert.equal(salvaged.operations[0].op, 'create_folder');
  assert.equal(salvaged.operations[1].path, 'index.html');

  // 3. Wrapper {"operations": [...]} with alias fields
  const wrappedOps = parseFileOperations(
    `<craftsite_ops>{"operations":[{"operation":"write_file","filePath":"about.html","code":"<h1>About</h1>"}]}</craftsite_ops>`
  );
  assert.equal(wrappedOps.operations.length, 1);
  assert.equal(wrappedOps.operations[0].path, 'about.html');
  assert.equal(wrappedOps.operations[0].content, '<h1>About</h1>');

  // 4. Labeled Markdown code blocks fallback
  const markdownReply = `Here is your portfolio:\n### index.html\n\`\`\`html\n<!doctype html><html><body><h1>Studio</h1></body></html>\n\`\`\`\n**assets/css/style.css**\n\`\`\`css\nbody { font-family: sans-serif; }\n\`\`\``;
  const fromMarkdown = parseFileOperations(markdownReply);
  assert.equal(fromMarkdown.operations.length, 2);
  assert.equal(fromMarkdown.operations[0].path, 'index.html');
  assert.equal(fromMarkdown.operations[1].path, 'assets/css/style.css');

  // 5. Raw HTML document last-resort extraction
  const rawHtmlReply = `Sure, here is the page:\n<!doctype html>\n<html><head><title>Raw</title></head><body><h1>Raw</h1></body></html>`;
  const fromRawHtml = parseFileOperations(rawHtmlReply);
  assert.equal(fromRawHtml.operations.length, 1);
  assert.equal(fromRawHtml.operations[0].path, 'index.html');
  assert.match(fromRawHtml.operations[0].content || '', /<title>Raw<\/title>/);
});

import {
  buildPostPublishPreviewDoc,
  buildPublishedSharePayload,
} from './publishShare';

test('post-publish share payload and snapshot preview generator build valid links, embeds, and srcDoc HTML', () => {
  const payload = buildPublishedSharePayload({
    url: 'https://craftsite.app/studio-alpha',
    siteTitle: 'Studio "Alpha" [2026]',
    projectName: 'Studio Alpha',
  });
  assert.equal(payload.url, 'https://craftsite.app/studio-alpha');
  assert.equal(payload.markdownLink, '[Studio "Alpha" 2026](https://craftsite.app/studio-alpha)');
  assert.match(payload.embedHtml, /title="Studio &quot;Alpha&quot; \[2026\]"/);
  assert.match(payload.socialLinks.x, /https%3A%2F%2Fcraftsite\.app%2Fstudio-alpha/);
  assert.match(payload.socialLinks.linkedin, /https%3A%2F%2Fcraftsite\.app%2Fstudio-alpha/);
  assert.match(payload.socialLinks.whatsapp, /studio-alpha/);
  assert.match(payload.socialLinks.email, /^mailto:\?subject=/);

  const previewHtml = buildPostPublishPreviewDoc({
    slug: 'studio-alpha',
    projectId: 'p1',
    ownerUid: 'u1',
    ownerName: 'User',
    siteTitle: 'Studio Alpha',
    status: 'active',
    watermarkEnabled: true,
    fileCount: 2,
    totalEncodedBytes: 120,
    publishedAt: 1000,
    updatedAt: 2000,
    files: {
      f1: {
        path: 'index.html',
        mimeType: 'text/html',
        encoding: 'utf8',
        content: '<!doctype html><html><head><link rel="stylesheet" href="style.css"></head><body><h1>Alpha</h1></body></html>',
      },
      f2: {
        path: 'style.css',
        mimeType: 'text/css',
        encoding: 'utf8',
        content: 'h1 { color: #000; }',
      },
    },
  });
  assert.match(previewHtml, /<h1>Alpha<\/h1>/);
  assert.match(previewHtml, /h1 \{ color: #000; \}/);
});

import { generateQrCodeSvg, summarizeSiteAnalytics } from './qrCode';
import {
  canUserAccessProviderTemplate,
  mapErrorToConnectionStatus,
  maskApiKey,
  sanitizeCustomHeaders,
  validateProviderBaseUrl,
} from './providerAccess';
import { DEFAULT_CATALOGUE_MAP, DEFAULT_PROVIDER_CATALOGUE } from '../constants/providerCatalogue';

test('dynamic QR code generator produces valid SVG and analytics summarizer computes real metrics', async () => {
  await assert.rejects(() => generateQrCodeSvg('   '), /required/);
  const svg = await generateQrCodeSvg('https://craftsite.app/studio-alpha');
  assert.match(svg, /<svg[\s>]/);
  assert.match(svg, /<\/svg>/);

  const now = Date.UTC(2026, 4, 15, 12, 0, 0);
  const summary = summarizeSiteAnalytics(
    [
      {
        id: 'e1',
        projectId: 'p1',
        slug: 'studio-alpha',
        pagePath: 'index.html',
        referrerHost: 'Direct',
        deviceType: 'desktop',
        timestamp: now - 3600 * 1000, // 1 hour ago
      },
      {
        id: 'e2',
        projectId: 'p1',
        slug: 'studio-alpha',
        pagePath: 'pricing.html',
        referrerHost: 'google.com',
        deviceType: 'mobile',
        timestamp: now - 3 * 24 * 3600 * 1000, // 3 days ago
      },
      {
        id: 'e3',
        projectId: 'p1',
        slug: 'studio-alpha',
        pagePath: 'index.html',
        referrerHost: 'Direct',
        deviceType: 'tablet',
        timestamp: now - 15 * 24 * 3600 * 1000, // 15 days ago
      },
    ],
    now
  );

  assert.equal(summary.totalViews, 3);
  assert.equal(summary.last24HoursViews, 1);
  assert.equal(summary.last7DaysViews, 2);
  assert.equal(summary.devices.desktop, 1);
  assert.equal(summary.devices.mobile, 1);
  assert.equal(summary.devices.tablet, 1);
  assert.equal(summary.topPages[0].path, 'index.html');
  assert.equal(summary.topPages[0].views, 2);
  assert.equal(summary.topReferrers[0].host, 'Direct');
  assert.equal(summary.dailyCounts.length, 7);
});

test('provider base URL validator enforces HTTPS/SSRF protections and permits Radox AI & local dev endpoints', () => {
  assert.equal(validateProviderBaseUrl('javascript:alert(1)').valid, false);
  assert.equal(validateProviderBaseUrl('file:///etc/passwd').valid, false);
  assert.equal(validateProviderBaseUrl('data:text/html,hi').valid, false);
  assert.equal(validateProviderBaseUrl('https://user:pass@example.com/v1').valid, false);
  assert.equal(validateProviderBaseUrl('http://api.example.com/v1').valid, false);
  assert.equal(
    validateProviderBaseUrl('https://169.254.169.254/latest/meta-data', {
      blockPrivateNetwork: true,
    }).valid,
    false
  );
  assert.equal(
    validateProviderBaseUrl('https://192.168.1.50/v1', {
      blockPrivateNetwork: true,
    }).valid,
    false
  );

  const radoxCheck = validateProviderBaseUrl('https://radoxai.com/v1/', {
    blockPrivateNetwork: true,
  });
  assert.equal(radoxCheck.valid, true);
  assert.equal(radoxCheck.normalizedUrl, 'https://radoxai.com/v1');
  assert.equal(radoxCheck.isLocalHttp, false);

  const localCheck = validateProviderBaseUrl('http://localhost:11434/v1');
  assert.equal(localCheck.valid, true);
  assert.equal(localCheck.isLocalHttp, true);
  assert.ok(localCheck.warning && localCheck.warning.length > 0);
});

test('custom header sanitization strips credential headers and Radox AI template defaults are complete', () => {
  const clean = sanitizeCustomHeaders({
    Authorization: 'Bearer secret',
    'x-api-key': 'sk-leak',
    'x-goog-api-key': 'gk-leak',
    'X-Custom-Tenant': 'studio-team',
  });
  assert.deepEqual(clean, { 'X-Custom-Tenant': 'studio-team' });
  assert.equal(maskApiKey('sk-1234567890abcd'), 'sk-1••••abcd');

  const radox = DEFAULT_PROVIDER_CATALOGUE.find((p) => p.id === 'radoxai');
  assert.ok(radox);
  assert.equal(radox.baseUrl, 'https://radoxai.com/v1');
  assert.equal(radox.modelsEndpoint, '/models');
  assert.equal(radox.chatEndpoint, '/chat/completions');
  assert.equal(radox.compatibilityType, 'openai_compatible');
  assert.equal(radox.accessLevel, 'both');
});

test('admin provider access rules and subscription enforcement protect Free, Premium, and expired tiers cleanly', () => {
  assert.equal(canUserCreateCustomProvider(false), false);
  assert.equal(canUserCreateCustomProvider(true), true);

  assert.equal(
    canUserAccessProviderTemplate({ enabled: true, accessLevel: 'both' }, false),
    true
  );
  assert.equal(
    canUserAccessProviderTemplate({ enabled: true, accessLevel: 'both' }, true),
    true
  );
  assert.equal(
    canUserAccessProviderTemplate({ enabled: true, accessLevel: 'free_only' }, false),
    true
  );
  assert.equal(
    canUserAccessProviderTemplate({ enabled: true, accessLevel: 'free_only' }, true),
    false
  );
  assert.equal(
    canUserAccessProviderTemplate({ enabled: true, accessLevel: 'premium_only' }, false),
    false
  );
  assert.equal(
    canUserAccessProviderTemplate({ enabled: true, accessLevel: 'premium_only' }, true),
    true
  );
  assert.equal(
    canUserAccessProviderTemplate({ enabled: false, accessLevel: 'both' }, true),
    false
  );

  // Expired Premium cannot run a saved custom connection, but permitted catalogue works
  const customBlock = canUserUseConnection(
    { category: 'custom', templateId: 'custom' },
    DEFAULT_CATALOGUE_MAP,
    false
  );
  assert.equal(customBlock.allowed, false);

  const customAllow = canUserUseConnection(
    { category: 'custom', templateId: 'custom' },
    DEFAULT_CATALOGUE_MAP,
    true
  );
  assert.equal(customAllow.allowed, true);

  const radoxAllowFree = canUserUseConnection(
    { category: 'gateway', templateId: 'radoxai' },
    DEFAULT_CATALOGUE_MAP,
    false
  );
  assert.equal(radoxAllowFree.allowed, true);

  const disabledMap = {
    ...DEFAULT_CATALOGUE_MAP,
    radoxai: { ...DEFAULT_CATALOGUE_MAP.radoxai, enabled: false },
  };
  assert.equal(
    canUserUseConnection({ category: 'gateway', templateId: 'radoxai' }, disabledMap, true)
      .allowed,
    false
  );
});

test('universal gateway error mapping and connection-scoped vault obey session-only consent rules', () => {
  const err405 = classifyProviderError('Radox AI', new Error('HTTP 405 Method Not Allowed'), 405);
  assert.equal(err405.category, 'unsupported_operation');
  assert.equal(mapErrorToConnectionStatus(err405.category, err405.message, 405), 'endpoint_not_supported');

  apiKeyVault.clearAll();
  assert.equal(apiKeyVault.isLocalPersistenceEnabled(), false);
  assert.throws(() => apiKeyVault.setLocalPersistenceConsent(true, false), /confirmation/i);

  apiKeyVault.set('conn_radox_personal', {
    apiKey: 'rk-personal-1234',
    verified: true,
    models: [
      { id: 'deepseek-chat', name: 'deepseek-chat', provider: 'radoxai', supportsStreaming: true },
    ],
    selectedModel: 'deepseek-chat',
  });
  assert.equal(apiKeyVault.getEffectiveKey('conn_radox_personal'), 'rk-personal-1234');
  apiKeyVault.clearAll();
  assert.equal(apiKeyVault.getEffectiveKey('conn_radox_personal'), '');
});

import { isEditableConnectionProfile } from './providerAccess';
import {
  SOUND_PRESETS,
  calculateMasterOutputGain,
  getSoundPresetNotes,
} from './sound';

test('preconfigured and admin-added platform providers are locked while custom providers remain fully editable', () => {
  assert.equal(isEditableConnectionProfile({ category: 'official' }), false);
  assert.equal(isEditableConnectionProfile({ category: 'gateway' }), false);
  assert.equal(isEditableConnectionProfile({ category: 'custom' }), true);
  assert.equal(isEditableConnectionProfile(null), false);
});

test('high-output sound presets and gain boost compute crisp bounded amplification', () => {
  assert.equal(SOUND_PRESETS.length >= 5, true);
  for (const preset of SOUND_PRESETS) {
    const notes = getSoundPresetNotes(preset.id);
    assert.ok(notes.length >= 2);
    for (const note of notes) {
      assert.ok(note.freq > 0);
      assert.ok(note.duration > 0);
    }
  }
  const normalMax = calculateMasterOutputGain(1, false);
  const boostedMax = calculateMasterOutputGain(1, true);
  assert.ok(boostedMax > normalMax * 1.8);
  assert.ok(boostedMax <= 0.9);
  assert.ok(calculateMasterOutputGain(0, true) >= 0.08);
});

import { parseClarificationQuestions } from './promptOrchestrator';
import {
  canAdminModifyOrDeleteTemplate,
  isReadOnlyProviderTemplate,
} from './providerAccess';

test('storage quota summary computes exact byte usage, remaining slots, near-limit flags, and heaviest files', () => {
  const files: ProjectFile[] = [
    {
      id: 'f1',
      name: 'index.html',
      path: 'index.html',
      type: 'file',
      mimeType: 'text/html',
      encoding: 'utf8',
      content: '<h1>Home</h1>',
      originalSize: 2048,
      encodedSize: 2048,
      createdAt: 1,
      updatedAt: 1,
    },
    {
      id: 'f2',
      name: 'assets',
      path: 'assets',
      type: 'folder',
      mimeType: 'inode/directory',
      encoding: 'utf8',
      content: '',
      originalSize: 0,
      encodedSize: 0,
      createdAt: 1,
      updatedAt: 1,
    },
    {
      id: 'f3',
      name: 'hero.png',
      path: 'assets/hero.png',
      type: 'file',
      mimeType: 'image/png',
      encoding: 'base64',
      content: 'AA==',
      originalSize: 3 * 1024 * 1024,
      encodedSize: 4 * 1024 * 1024 + 500 * 1024,
      createdAt: 1,
      updatedAt: 1,
    },
  ];

  const summary = buildStorageQuotaSummary(files, DEFAULT_FREE_PLAN.limits);
  assert.equal(summary.fileCount, 2);
  assert.equal(summary.folderCount, 1);
  assert.equal(summary.remainingFileSlots, DEFAULT_FREE_PLAN.limits.maxFilesPerProject - 2);
  assert.equal(summary.heaviestFiles[0].path, 'assets/hero.png');
  assert.equal(summary.isNearLimit, true);
  assert.equal(summary.isAtOrOverLimit, false);
});

test('clarification mode injects structured <craftsite_clarifications> prompt and parses options cleanly', () => {
  const withClarification = buildOrchestratedPrompt({
    projectFiles: [],
    chatHistory: [],
    userPrompt: 'Build a SaaS landing page',
    mode: 'stream',
    clarificationMode: true,
    storageQuota: { limits: DEFAULT_FREE_PLAN.limits, files: [] },
  });
  assert.match(withClarification.systemInstruction, /CLARIFICATION MODE/);
  assert.match(withClarification.systemInstruction, /PROJECT STORAGE & QUOTA AWARENESS/);

  const rawClarifyReply = `Before I write code, let's align on your brand details.
<craftsite_clarifications>
[
  {"id":"audience","question":"Who is the primary audience?","options":["Developers","Small Businesses","Enterprise Teams"],"allowCustom":true,"recommendedOption":"Developers"},
  {"id":"sections","question":"Which key sections should be included?","options":["Pricing","Case Studies","FAQ"],"multiSelect":true}
]
</craftsite_clarifications>`;

  const questions = parseClarificationQuestions(rawClarifyReply);
  assert.equal(questions.length, 2);
  assert.equal(questions[0].recommendedOption, 'Developers');
  assert.equal(questions[1].multiSelect, true);

  const parsed = parseFileOperations(rawClarifyReply);
  assert.equal(parsed.operations.length, 0);
  assert.equal(parsed.clarifications.length, 2);
  assert.equal(parsed.narrative, "Before I write code, let's align on your brand details.");

  assert.equal(
    stripRawBuildTags(`Let's clarify first.\n<craftsite_clarifications>[{"id":"q1"`),
    "Let's clarify first."
  );
});

test('readOnly preconfigured platform providers cannot be modified or deleted by admins while custom ones remain editable', () => {
  const geminiTpl = DEFAULT_PROVIDER_CATALOGUE.find((p) => p.id === 'gemini');
  const radoxTpl = DEFAULT_PROVIDER_CATALOGUE.find((p) => p.id === 'radoxai');
  assert.ok(geminiTpl);
  assert.ok(radoxTpl);
  assert.equal(geminiTpl.readOnly, true);
  assert.equal(radoxTpl.readOnly, true);
  assert.equal(isReadOnlyProviderTemplate(geminiTpl), true);
  assert.equal(canAdminModifyOrDeleteTemplate(geminiTpl), false);
  assert.equal(canAdminModifyOrDeleteTemplate(radoxTpl), false);

  const adminCustomTpl = {
    builtIn: false,
    readOnly: false,
  };
  assert.equal(isReadOnlyProviderTemplate(adminCustomTpl), false);
  assert.equal(canAdminModifyOrDeleteTemplate(adminCustomTpl), true);
});

import {
  classifyModelProfile,
  resolveGeminiThinkingLevelString,
} from './modelOptimization';
import { extractCompletedStreamingFiles } from './streamActivityParser';

test('modelOptimization enforces Gemini 4 thinking rules and compacts budgets for small models', () => {
  const hydrogen = classifyModelProfile('gemini-4-hydrogen');
  assert.equal(hydrogen.tier, 'frontier');
  assert.equal(hydrogen.isGemini4, true);
  assert.equal(hydrogen.forbidGeminiSamplingParams, true);
  assert.equal(hydrogen.supportsXHighThinking, true);
  assert.equal(resolveGeminiThinkingLevelString('gemini-4-hydrogen', 'balanced'), 'MEDIUM');
  assert.equal(resolveGeminiThinkingLevelString('gemini-4-hydrogen', 'max'), 'XHIGH');
  assert.equal(resolveGeminiThinkingLevelString('gemini-4-carbon', 'max'), 'HIGH');
  assert.equal(resolveGeminiThinkingLevelString('gemini-3.1-flash-lite', 'fast'), 'MINIMAL');
  assert.equal(resolveGeminiThinkingLevelString('gemini-3.5-flash', 'fast'), 'LOW');

  const gemma = classifyModelProfile('gemma-4-31b-it');
  assert.equal(gemma.tier, 'compact');
  assert.equal(gemma.isGemma, true);
  assert.ok(gemma.maxContextBudgetChars < hydrogen.maxContextBudgetChars);
});

test('multi-stack path validation and React TSX preview bundler compile ES module graph + Tailwind + CSS imports', () => {
  assert.equal(validateProjectPath('src/App.tsx').valid, true);
  assert.equal(validateProjectPath('src/components/Hero.jsx').valid, true);
  assert.equal(validateProjectPath('src/styles/theme.scss').valid, true);

  const bundled = bundlePageToSrcDoc(
    [
      {
        path: 'index.html',
        mimeType: 'text/html',
        encoding: 'utf8',
        content: `<!doctype html><html><head><title>App</title></head><body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body></html>`,
      },
      {
        path: 'src/styles.css',
        mimeType: 'text/css',
        encoding: 'utf8',
        content: '.hero-badge { letter-spacing: 0.08em; }',
      },
      {
        path: 'src/App.tsx',
        mimeType: 'text/typescript',
        encoding: 'utf8',
        content: `import React, { useState } from 'react';
import './styles.css';
export default function App() {
  const [count, setCount] = useState<number>(1);
  return <div className="p-6 hero-badge">CraftSite TSX 'quote-safe' {count}</div>;
}`,
      },
      {
        path: 'src/main.tsx',
        mimeType: 'text/typescript',
        encoding: 'utf8',
        content: `import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
createRoot(document.getElementById('root')!).render(<App />);`,
      },
    ],
    'index.html'
  );

  assert.equal(bundled.notFound, false);
  assert.match(bundled.html, /<script type="importmap">/);
  assert.match(bundled.html, /https:\/\/esm\.sh\/react@19/);
  assert.match(bundled.html, /cdn\.jsdelivr\.net\/npm\/@tailwindcss\/browser@4/);
  assert.match(bundled.html, /window\.parent\.postMessage/);

  // Decode Base64 entry script and nested App module to verify zero quote-breaking collisions
  const entryMatch = bundled.html.match(
    /<script\b[^>]*\bsrc="data:application\/javascript;base64,([A-Za-z0-9+/=]+)"/
  );
  assert.ok(entryMatch, 'Expected Base64 data URI for module entrypoint');
  const entryCode = Buffer.from(entryMatch[1], 'base64').toString('utf8');
  assert.match(entryCode, /createRoot/);
  assert.match(entryCode, /from "react"/);
  assert.match(entryCode, /from "data:application\/javascript;base64,/);

  const nestedMatch = entryCode.match(/from "(data:application\/javascript;base64,([A-Za-z0-9+/=]+))"/);
  assert.ok(nestedMatch, 'Expected nested Base64 data URI for ./App');
  const appCode = Buffer.from(nestedMatch[2], 'base64').toString('utf8');
  assert.match(appCode, /from "react"/);
  assert.match(appCode, /CraftSite TSX 'quote-safe'/);
});

test('operation parser merges <craftsite_ops> and <craftsite_file> and mid-stream extractor yields only completed files', () => {
  const combined = parseFileOperations(
    `Updated site.\n<craftsite_ops>[{"op":"create_folder","path":"src"}]</craftsite_ops>\n<craftsite_file path="src/App.tsx">export default function App(){return <h1>OK</h1>;}</craftsite_file>`
  );
  assert.equal(combined.operations.length, 2);
  assert.equal(combined.operations[0].op, 'create_folder');
  assert.equal(combined.operations[1].path, 'src/App.tsx');

  const midStream =
    'Building components.\n<craftsite_ops>[{"op":"write_file","path":"index.html","content":"<h1>Ready</h1>"},{"op":"write_file","path":"src/App.tsx","content":"export default function App(){';
  const completedFiles = extractCompletedStreamingFiles(midStream);
  assert.equal(completedFiles.length, 1);
  assert.equal(completedFiles[0].path, 'index.html');
  assert.equal(completedFiles[0].content, '<h1>Ready</h1>');
});

test('planConfig normalizes partial RTDB plan records, formats multi-currency promos, validates bounds, and diffs edits', () => {
  const normalized = normalizePlansMap({
    free: {
      name: 'Starter Free',
      currency: 'eur',
      monthlyPrice: 0,
      yearlyPrice: 0,
      features: {
        versionHistory: true,
      } as never,
    },
    premium: {
      name: 'Pro Studio',
      currency: 'INR',
      monthlyPrice: 999,
      promoMonthlyPrice: 499,
      yearlyPrice: 9999,
      promoYearlyPrice: 12000, // >= regular price should not count as active promo
      limits: {
        ...DEFAULT_PREMIUM_PLAN.limits,
        warningThresholdPct: 5, // clamps to >= 10
      },
    },
  });

  assert.equal(normalized.free.name, 'Starter Free');
  assert.equal(normalized.free.currency, 'EUR');
  assert.equal(normalized.free.features.manualVersionSave, true);
  assert.equal(normalized.free.features.projectRestore, true);
  assert.equal(normalized.free.limits.warningThresholdPct, 80);

  assert.equal(getCurrencySymbol('USD'), '$');
  assert.equal(getCurrencySymbol('INR'), '₹');
  assert.equal(formatPlanPrice(499, 'INR'), '₹499');
  assert.equal(formatPlanPrice(19.5, 'USD'), '$19.50');

  const monthlyPromo = getEffectivePlanPrice(normalized.premium, 'monthly');
  assert.equal(monthlyPromo.hasPromo, true);
  assert.equal(monthlyPromo.regularPrice, 999);
  assert.equal(monthlyPromo.activePrice, 499);

  const yearlyInvalidPromo = getEffectivePlanPrice(normalized.premium, 'yearly');
  assert.equal(yearlyInvalidPromo.hasPromo, false);
  assert.equal(yearlyInvalidPromo.activePrice, 9999);

  assert.equal(normalized.premium.limits.warningThresholdPct, 10);

  const invalidCheck = validateSubscriptionPlan({
    ...DEFAULT_FREE_PLAN,
    name: '   ',
    monthlyPrice: -5,
    limits: {
      ...DEFAULT_FREE_PLAN.limits,
      maxZipUploadBytes: 500_000,
      maxZipExtractedBytes: 200_000,
      maxFileSizeBytes: 500_000,
      maxProjectStorageBytes: 200_000,
      warningThresholdPct: 100,
    },
  });
  assert.equal(invalidCheck.valid, false);
  assert.ok(invalidCheck.errors.length >= 5);

  const validCheck = validateSubscriptionPlan(DEFAULT_PREMIUM_PLAN);
  assert.equal(validCheck.valid, true);
  assert.equal(validCheck.errors.length, 0);

  const diffText = diffSubscriptionPlans(DEFAULT_PREMIUM_PLAN, {
    ...DEFAULT_PREMIUM_PLAN,
    monthlyPrice: 24,
    features: {
      ...DEFAULT_PREMIUM_PLAN.features,
      zipDownload: false,
    },
  });
  assert.match(diffText, /monthlyPrice: 19 -> 24/);
  assert.match(diffText, /features\.zipDownload: true -> false/);
});

test('quotaEngine honors custom warningThresholdPct and reports non-destructive isOverQuota states', () => {
  const existingFiles: ProjectFile[] = [
    {
      id: 'f1',
      name: 'index.html',
      path: 'index.html',
      type: 'file',
      mimeType: 'text/html',
      encoding: 'utf8',
      content: 'x'.repeat(600),
      originalSize: 600,
      encodedSize: 600,
      createdAt: 1,
      updatedAt: 1,
    },
    {
      id: 'f2',
      name: 'app.js',
      path: 'app.js',
      type: 'file',
      mimeType: 'application/javascript',
      encoding: 'utf8',
      content: 'y'.repeat(600),
      originalSize: 600,
      encodedSize: 600,
      createdAt: 1,
      updatedAt: 1,
    },
    {
      id: 'd1',
      name: 'src',
      path: 'src',
      type: 'folder',
      mimeType: 'inode/directory',
      encoding: 'utf8',
      content: '',
      originalSize: 0,
      encodedSize: 0,
      createdAt: 1,
      updatedAt: 1,
    },
  ];

  // 1200 / 2000 = 60%: triggers near-limit when threshold is 50%, stays safe at 80%
  const customThresholdSummary = buildStorageQuotaSummary(existingFiles, {
    ...DEFAULT_FREE_PLAN.limits,
    maxProjectStorageBytes: 2000,
    maxFilesPerProject: 10,
    maxFoldersPerProject: 5,
    warningThresholdPct: 50,
  });
  assert.equal(customThresholdSummary.isNearLimit, true);
  assert.equal(customThresholdSummary.isOverQuota, false);

  const highThresholdSummary = buildStorageQuotaSummary(existingFiles, {
    ...DEFAULT_FREE_PLAN.limits,
    maxProjectStorageBytes: 2000,
    maxFilesPerProject: 10,
    maxFoldersPerProject: 5,
    warningThresholdPct: 80,
  });
  assert.equal(highThresholdSummary.isNearLimit, false);
  assert.equal(highThresholdSummary.isOverQuota, false);

  // Lowering quotas below existing usage never deletes data and surfaces non-destructive over-quota reasons
  const overQuotaSummary = buildStorageQuotaSummary(existingFiles, {
    ...DEFAULT_FREE_PLAN.limits,
    maxProjectStorageBytes: 1000,
    maxFilesPerProject: 1,
    maxFoldersPerProject: 0,
  });
  assert.equal(overQuotaSummary.isOverQuota, true);
  assert.equal(overQuotaSummary.isAtOrOverLimit, true);
  assert.equal(overQuotaSummary.overQuotaReasons.length, 3);
  assert.match(overQuotaSummary.overQuotaReasons[0], /exceeds plan limit/);
});

test('providerAccess respects explicit dynamic plan customProvidersAllowed overrides for both Free and Premium tiers', () => {
  assert.equal(canUserCreateCustomProvider(false, true), true);
  assert.equal(canUserCreateCustomProvider(true, false), false);
  assert.equal(canUserCreateCustomProvider(true, undefined), true);

  const customConn = { category: 'custom' as const, templateId: 'custom' };
  const freeAllowed = canUserUseConnection(customConn, {}, false, true);
  assert.equal(freeAllowed.allowed, true);

  const premiumDenied = canUserUseConnection(customConn, {}, true, false);
  assert.equal(premiumDenied.allowed, false);
  assert.match(premiumDenied.reason || '', /restricted on your current plan/i);
});

test('floatingControlConfig sanitizes preferences, filters search/categories, emits contextual banners, and injects devFocus guidance', () => {
  const sanitized = sanitizeControlCenterPrefs({
    visible: false,
    placement: 'top-right',
    expanded: true,
    pinnedIds: ['ai.switch_provider', 'unknown.id', 'ai.switch_provider'],
    hiddenIds: ['proj.delete', 'not-real'],
    orderIds: ['prev.reload'],
  });

  assert.equal(sanitized.visible, false);
  assert.equal(sanitized.placement, 'top-right');
  assert.equal(sanitized.expanded, true);
  assert.deepEqual(sanitized.pinnedIds, ['ai.switch_provider']);
  assert.deepEqual(sanitized.hiddenIds, ['proj.delete']);
  assert.equal(sanitized.orderIds[0], 'prev.reload');
  assert.equal(sanitized.orderIds.length, CONTROL_ACTION_REGISTRY.length);

  const defaultSanitized = sanitizeControlCenterPrefs({
    placement: 'invalid-corner' as never,
  });
  assert.equal(defaultSanitized.placement, 'bottom-right');
  assert.equal(defaultSanitized.visible, true);

  const searched = filterControlActions(CONTROL_ACTION_REGISTRY, {
    query: 'hydrogen',
    category: 'preview', // query should search globally across all categories
    hiddenIds: ['ai.switch_model'],
  });
  assert.equal(searched.length, 0); // excluded because hidden

  const searchedVisible = filterControlActions(CONTROL_ACTION_REGISTRY, {
    query: 'hydrogen',
    category: 'preview',
    hiddenIds: [],
  });
  assert.equal(searchedVisible.some((a) => a.id === 'ai.switch_model'), true);

  const categoryOnly = filterControlActions(CONTROL_ACTION_REGISTRY, {
    category: 'diagnostics',
    hiddenIds: [],
  });
  assert.ok(categoryOnly.every((a) => a.category === 'diagnostics'));

  const suggestions = getContextAwareSuggestions({
    generating: true,
    errorCount: 2,
    isFileDirty: true,
    dirtyFilePath: 'src/App.tsx',
    isNearLimit: true,
    isOverQuota: true,
    publishedSlug: 'my-studio',
    buildPhaseLabel: 'Writing src/App.tsx',
  });
  assert.deepEqual(
    suggestions.map((s) => s.actionId),
    ['stop_generation', 'fix_errors', 'save_dirty_file', 'inspect_storage', 'open_published']
  );

  const gameGuidance = getDevelopmentFocusGuidance('browser-game');
  assert.ok(gameGuidance.length > 20);
  const orchestrated = buildOrchestratedPrompt({
    projectFiles: [],
    chatHistory: [],
    userPrompt: 'Build a neon arcade space shooter',
    mode: 'stream',
    devFocus: 'browser-game',
  });
  assert.match(orchestrated.systemInstruction, /ACTIVE DEVELOPMENT FOCUS \(BROWSER-GAME\)/);
});

test('validateProjectDiagnostics reports syntax, JSON, broken imports, SSR caveats, and clean TSX builds accurately', () => {
  const brokenFiles: VirtualFileEntry[] = [
    {
      path: 'index.html',
      mimeType: 'text/html',
      encoding: 'utf8',
      content: '<html><body><div id="root"></div><script type="module" src="/src/main.tsx"></script><img src="assets/missing.png" /></body></html>',
    },
    {
      path: 'package.json',
      mimeType: 'application/json',
      encoding: 'utf8',
      content: '{ "name": "broken", }',
    },
    {
      path: 'src/main.tsx',
      mimeType: 'text/tsx',
      encoding: 'utf8',
      content: `import React from 'react';
import { MissingWidget } from './MissingWidget';
import fs from 'node:fs';
export function Main(){ return <div><MissingWidget /></div>; }`,
    },
    {
      path: 'src/BadSyntax.tsx',
      mimeType: 'text/tsx',
      encoding: 'utf8',
      content: `export function Broken(){ return <div><span>unclosed; }`,
    },
  ];

  const diag = validateProjectDiagnostics(brokenFiles, 'index.html');
  assert.equal(diag.buildStatus.ok, false);
  assert.ok(diag.errors.some((e) => e.category === 'json' && e.filePath === 'package.json'));
  assert.ok(diag.errors.some((e) => e.category === 'import' && e.filePath === 'src/main.tsx'));
  assert.ok(diag.errors.some((e) => e.category === 'syntax' && e.filePath === 'src/BadSyntax.tsx'));
  assert.ok(diag.problems.some((p) => p.category === 'runtime-compatibility' && p.filePath === 'src/main.tsx'));
  assert.ok(diag.warnings.some((w) => w.category === 'missing-asset' && w.filePath === 'index.html'));

  const cleanFiles: VirtualFileEntry[] = [
    {
      path: 'src/App.tsx',
      mimeType: 'text/tsx',
      encoding: 'utf8',
      content: `import React from 'react';\nexport default function App(){ return <main><h1>Clean</h1></main>; }`,
    },
  ];
  const cleanDiag = validateProjectDiagnostics(cleanFiles, 'index.html');
  assert.equal(cleanDiag.buildStatus.ok, true);
  assert.equal(cleanDiag.errors.length, 0);
  assert.equal(cleanDiag.warnings.length, 0);
  assert.equal(cleanDiag.problems.length, 0);
});

test('computeAutoCheckpointPruneIds retains newest 3 ai_checkpoint snapshots and never prunes manual or restore', () => {
  const makeVer = (id: string, trigger: ProjectVersion['trigger'], createdAt: number): ProjectVersion => ({
    id,
    projectId: 'p1',
    summary: `Checkpoint ${id}`,
    createdAt,
    trigger,
    fileCount: 1,
    totalEncodedBytes: 100,
    filesSnapshot: {},
  });

  const versions: ProjectVersion[] = [
    makeVer('manual-1', 'manual', 100),
    makeVer('restore-1', 'restore', 200),
    makeVer('auto-1', 'ai_checkpoint', 1000),
    makeVer('auto-2', 'ai_checkpoint', 2000),
    makeVer('auto-3', 'ai_checkpoint', 3000),
    makeVer('auto-4', 'ai_checkpoint', 4000),
    makeVer('auto-5', 'ai_checkpoint', 5000),
  ];

  const toPrune = computeAutoCheckpointPruneIds(versions, 3);
  assert.deepEqual(toPrune, ['auto-2', 'auto-1']);
  assert.deepEqual(computeAutoCheckpointPruneIds([makeVer('m1', 'manual', 1)], 3), []);
});

test('draggable FloatingControlCenter clamp and coordinate helpers bound trigger cleanly within viewports', () => {
  const clampedNegative = clampFloatingTriggerPosition(-200, -100, 1440, 900);
  assert.ok(clampedNegative.xPct >= 0 && clampedNegative.xPct <= 100);
  assert.ok(clampedNegative.yPct >= 0 && clampedNegative.yPct <= 100);

  const resolvedNeg = resolveFloatingTriggerCoords(clampedNegative, 1440, 900);
  assert.ok(resolvedNeg && resolvedNeg.left >= 8 && resolvedNeg.top >= 8);

  const clampedOverflow = clampFloatingTriggerPosition(5000, 5000, 390, 844);
  const resolvedSmall = resolveFloatingTriggerCoords(clampedOverflow, 390, 844, 148, 40);
  assert.ok(resolvedSmall);
  assert.ok(resolvedSmall.left <= 390 - 148 - 8);
  assert.ok(resolvedSmall.top <= 844 - 40 - 8);

  const sanitizedPos = sanitizeControlCenterPrefs({
    customPosition: { xPct: 140, yPct: -12 },
  });
  assert.deepEqual(sanitizedPos.customPosition, { xPct: 100, yPct: 0 });
  assert.equal(sanitizeControlCenterPrefs({}).customPosition, null);
});

test('expanded file extension & dotfile detection, SCSS compiler, React host synthesis, and task intent classification work cleanly', () => {
  for (const textPath of [
    '.gitignore',
    'Dockerfile',
    '.env.local',
    'styles/main.scss',
    'src/Counter.svelte',
    'src/Widget.vue',
    'config/deploy.yaml',
    'db/schema.sql',
    'scripts/build.py',
    'scripts/run.sh',
  ]) {
    assert.equal(isTextFilePath(textPath), true, `Expected ${textPath} to be recognized as text`);
  }

  assert.equal(inferMonacoLanguage('styles/main.scss'), 'scss');
  assert.equal(inferMonacoLanguage('Dockerfile'), 'dockerfile');
  assert.equal(inferMonacoLanguage('.prettierrc'), 'json');
  assert.equal(inferMonacoLanguage('db/schema.sql'), 'sql');
  assert.equal(inferMonacoLanguage('scripts/build.py'), 'python');

  const compiledCss = preprocessCssSyntax(
    `$accent: #2563eb;\n.card { padding: 12px; &:hover { border-color: $accent; } .title { color: $accent; } }`,
    'styles/theme.scss'
  );
  assert.match(compiledCss, /\.card\s*\{\s*padding: 12px;/);
  assert.match(compiledCss, /\.card:hover\s*\{\s*border-color: #2563eb;/);
  assert.match(compiledCss, /\.card \.title\s*\{\s*color: #2563eb;/);

  const filesMap = new Map<string, VirtualFileEntry>([
    [
      'src/App.tsx',
      {
        path: 'src/App.tsx',
        mimeType: 'text/tsx',
        encoding: 'utf8',
        content: 'export default function App(){ return <h1>Synth</h1>; }',
      },
    ],
  ]);
  const host = buildSynthesizedReactHostHtml(filesMap);
  assert.ok(host);
  assert.match(host.content, /<div id="root"><\/div>/);
  assert.equal(filesMap.has('src/__craftsite_boot__.tsx'), true);

  // Extended ESM packages like gsap/chart.js map cleanly
  const bundled = bundlePageToSrcDoc([
    {
      path: 'src/App.tsx',
      mimeType: 'text/tsx',
      encoding: 'utf8',
      content: `import gsap from 'gsap';\nimport Chart from 'chart.js/auto';\nexport default function App(){ void gsap; void Chart; return <div>OK</div>; }`,
    },
  ]);
  assert.equal(bundled.notFound, false);
  assert.match(bundled.html, /esm\.sh\/gsap/);
  assert.match(bundled.html, /esm\.sh\/chart\.js/);

  assert.equal(classifyTaskIntent('Build a retro snake arcade game').category, 'browser-game');
  assert.equal(classifyTaskIntent('Fix broken navbar overflow crash').category, 'bug-fix');
  assert.equal(classifyTaskIntent('Polish spacing and color theme').category, 'ui-polish');
  assert.equal(classifyTaskIntent('Create a SaaS dashboard with React hooks').category, 'multi-file-react');
});

import {
  canEditProjectFiles,
  canManageTeam,
  canPublishProject,
  canRunAiInProject,
  canUseIntegrationFeature,
  canUseTeamCollaboration,
  encodeEmailRtdbKey,
  getEffectiveProjectRole,
  isInvitationActionable,
  mergeAndSortProjectAccessLinks,
  mergeAndSortProjectInvitations,
  mergeIncomingInvitations,
  validateTeamMemberQuota,
} from './teamAccess';
import {
  decodeRemoteFileToProjectEntry,
  detectGitHubFileConflicts,
  parseProjectBackupBundle,
  resolveUniqueDownloadFilename,
  searchPublishedSiteSlugs,
  serializeProjectBackupBundle,
} from './integrationHelpers';

test('teamAccess enforces strict Premium-only team collaboration, roles, editor publish gate, and invitation quotas', () => {
  assert.equal(encodeEmailRtdbKey('  User@Example.COM '), encodeEmailRtdbKey('user@example.com'));

  const now = 1_700_000_000_000;
  const freeSub = {
    uid: 'u1',
    plan: 'free' as const,
    status: 'active' as const,
    startDate: now - 1000,
    startedAt: now - 1000,
    expiresAt: null,
    updatedAt: now,
  };
  const activePremiumSub = {
    uid: 'u2',
    plan: 'premium' as const,
    status: 'active' as const,
    startDate: now - 1000,
    startedAt: now - 1000,
    expiresAt: now + 86_400_000,
    updatedAt: now,
  };
  const expiredPremiumSub = {
    ...activePremiumSub,
    expiresAt: now - 10,
  };

  assert.equal(
    canUseTeamCollaboration({
      subscription: freeSub,
      premiumPlan: DEFAULT_PREMIUM_PLAN,
      now,
    }).allowed,
    false
  );
  assert.equal(
    canUseTeamCollaboration({
      subscription: expiredPremiumSub,
      premiumPlan: DEFAULT_PREMIUM_PLAN,
      now,
    }).allowed,
    false
  );
  assert.equal(
    canUseTeamCollaboration({
      subscription: activePremiumSub,
      premiumPlan: DEFAULT_PREMIUM_PLAN,
      now,
    }).allowed,
    true
  );
  assert.equal(
    canUseTeamCollaboration({
      subscription: activePremiumSub,
      premiumPlan: {
        ...DEFAULT_PREMIUM_PLAN,
        features: { ...DEFAULT_PREMIUM_PLAN.features, teamCollaboration: false },
      },
      now,
    }).allowed,
    false
  );

  const sampleProj = {
    id: 'p1',
    ownerUid: 'owner-1',
    name: 'Collab Site',
    description: '',
    status: 'active' as const,
    fileCount: 2,
    folderCount: 0,
    totalEncodedBytes: 120,
    createdAt: 1,
    updatedAt: 1,
  };
  assert.equal(getEffectiveProjectRole({ currentUid: 'owner-1', project: sampleProj }), 'owner');
  assert.equal(
    getEffectiveProjectRole({
      currentUid: 'ed-1',
      project: sampleProj,
      collaborator: {
        uid: 'ed-1',
        email: 'ed@example.com',
        name: 'Editor',
        role: 'editor',
        addedByUid: 'owner-1',
        createdAt: 1,
        updatedAt: 1,
      },
    }),
    'editor'
  );
  assert.equal(
    getEffectiveProjectRole({
      currentUid: 'vw-1',
      project: sampleProj,
      collaborator: {
        uid: 'vw-1',
        email: 'vw@example.com',
        name: 'Viewer',
        role: 'viewer',
        addedByUid: 'owner-1',
        createdAt: 1,
        updatedAt: 1,
      },
    }),
    'viewer'
  );

  assert.equal(canEditProjectFiles('owner'), true);
  assert.equal(canEditProjectFiles('editor'), true);
  assert.equal(canEditProjectFiles('viewer'), false);
  assert.equal(canRunAiInProject('editor'), true);
  assert.equal(canRunAiInProject('viewer'), false);
  assert.equal(canManageTeam('owner'), true);
  assert.equal(canManageTeam('editor'), false);
  assert.equal(canPublishProject('owner', false), true);
  assert.equal(canPublishProject('editor', false), false);
  assert.equal(canPublishProject('editor', true), true);
  assert.equal(canPublishProject('viewer', true), false);

  assert.equal(
    isInvitationActionable(
      {
        id: 'i1',
        projectId: 'p1',
        projectName: 'Collab',
        ownerUid: 'owner-1',
        ownerName: 'Owner',
        ownerEmail: 'o@example.com',
        invitedEmail: 'a@b.com',
        invitedEmailKey: 'em_1',
        role: 'editor',
        status: 'pending',
        createdAt: now - 1000,
        expiresAt: now + 5000,
        updatedAt: now,
      },
      now
    ).valid,
    true
  );
  assert.equal(
    isInvitationActionable(
      {
        id: 'i2',
        projectId: 'p1',
        projectName: 'Collab',
        ownerUid: 'owner-1',
        ownerName: 'Owner',
        ownerEmail: 'o@example.com',
        invitedEmail: 'a@b.com',
        invitedEmailKey: 'em_1',
        role: 'editor',
        status: 'pending',
        createdAt: now - 5000,
        expiresAt: now - 1,
        updatedAt: now,
      },
      now
    ).valid,
    false
  );

  assert.equal(
    validateTeamMemberQuota({
      currentCollaboratorCount: 15,
      pendingInvitationCount: 0,
      premiumPlan: DEFAULT_PREMIUM_PLAN,
      kind: 'collaborator',
    }).allowed,
    false
  );

  assert.equal(
    canUseIntegrationFeature({
      feature: 'googleDriveIntegration',
      activePlan: DEFAULT_FREE_PLAN,
    }).allowed,
    true
  );
  assert.equal(
    canUseIntegrationFeature({
      feature: 'githubIntegration',
      activePlan: {
        ...DEFAULT_FREE_PLAN,
        features: { ...DEFAULT_FREE_PLAN.features, githubIntegration: false },
      },
    }).allowed,
    false
  );
});

test('integrationHelpers serialize/parse Drive backups, detect GitHub SHA conflicts, rank slug discovery, and deduplicate downloads', () => {
  const json = serializeProjectBackupBundle({
    projectId: 'p1',
    projectName: 'Portfolio',
    description: 'Clean site',
    files: [
      {
        id: 'f1',
        name: 'index.html',
        path: 'index.html',
        type: 'file',
        mimeType: 'text/html',
        encoding: 'utf8',
        content: '<h1>Portfolio</h1>',
        originalSize: 18,
        encodedSize: 18,
        createdAt: 1,
        updatedAt: 1,
      },
    ],
  });
  const parsed = parseProjectBackupBundle(json);
  assert.equal(parsed.valid, true);
  assert.equal(parsed.files.length, 1);
  assert.equal(parsed.files[0].path, 'index.html');

  const traversalInjected = JSON.stringify({
    format: 'craftsite-project-backup-v1',
    files: [{ path: '../evil.js', content: 'x', encoding: 'utf8' }],
  });
  const parsedSafe = parseProjectBackupBundle(traversalInjected);
  assert.equal(parsedSafe.valid, true);
  assert.equal(parsedSafe.files.length, 0);

  const conflicts = detectGitHubFileConflicts({
    localFiles: [
      { path: 'index.html', expectedSha: 'sha-old' },
      { path: 'removed.js', expectedSha: 'sha-gone' },
      { path: 'clean.css', expectedSha: 'sha-same' },
    ],
    remoteTreeShas: {
      'index.html': 'sha-new',
      'clean.css': 'sha-same',
    },
  });
  assert.equal(conflicts.length, 2);
  assert.equal(conflicts[0].reason, 'modified_remotely');
  assert.equal(conflicts[1].reason, 'deleted_remotely');

  const decoded = decodeRemoteFileToProjectEntry({
    path: 'src/app.js',
    base64Content: Buffer.from('console.log("hi");', 'utf8').toString('base64'),
  });
  assert.ok(decoded);
  assert.equal(decoded.encoding, 'utf8');
  assert.equal(decoded.content, 'console.log("hi");');

  const hits = searchPublishedSiteSlugs(
    {
      alpha: { slug: 'alpha', siteTitle: 'Alpha', ownerName: 'A', status: 'active', updatedAt: 10 },
      'alpha-studio': {
        slug: 'alpha-studio',
        siteTitle: 'Alpha Studio',
        ownerName: 'B',
        status: 'active',
        updatedAt: 20,
      },
      'my-alpha-blog': {
        slug: 'my-alpha-blog',
        siteTitle: 'Blog',
        ownerName: 'C',
        status: 'active',
        updatedAt: 30,
      },
      'alpha-disabled': {
        slug: 'alpha-disabled',
        siteTitle: 'Disabled',
        ownerName: 'D',
        status: 'disabled',
        updatedAt: 40,
      },
    },
    'alpha'
  );
  assert.deepEqual(
    hits.map((h) => h.slug),
    ['alpha', 'alpha-studio', 'my-alpha-blog']
  );

  assert.equal(
    resolveUniqueDownloadFilename('portfolio.zip', ['other.zip']),
    'portfolio.zip'
  );
  assert.equal(
    resolveUniqueDownloadFilename('portfolio.zip', ['portfolio.zip', 'portfolio (1).zip']),
    'portfolio (2).zip'
  );
});

test('planConfig normalizes collaboration & integration feature defaults across partial plans', () => {
  const normalized = normalizePlansMap({});
  assert.equal(normalized.free.features.teamCollaboration, false);
  assert.equal(normalized.free.features.googleDriveIntegration, true);
  assert.equal(normalized.free.features.githubIntegration, true);
  assert.equal(normalized.premium.features.teamCollaboration, true);
  assert.equal(normalized.premium.features.projectSharing, true);
  assert.equal(normalized.premium.features.fileSharing, true);
  assert.equal(normalized.premium.limits.maxTeamMembersPerProject, 15);
  assert.equal(normalized.premium.limits.maxPendingInvitationsPerProject, 25);
});

test('team index merge helpers deduplicate scoped and canonical invitations/links and discover search supports legacy/title sites', () => {
  const now = 1_800_000_000_000;
  const emailKey = encodeEmailRtdbKey('Collaborator@Example.com');

  const mergedOwnerInvites = mergeAndSortProjectInvitations(
    [
      {
        inv1: {
          id: 'inv1',
          projectId: 'p1',
          projectName: 'Site',
          ownerUid: 'u1',
          ownerName: 'Owner',
          ownerEmail: 'o@example.com',
          invitedEmail: 'collaborator@example.com',
          invitedEmailKey: emailKey,
          role: 'editor',
          status: 'pending',
          createdAt: now - 2000,
          expiresAt: now + 60000,
          updatedAt: now - 2000,
        },
        inv_other: {
          id: 'inv_other',
          projectId: 'p2',
          projectName: 'Other',
          ownerUid: 'u1',
          ownerName: 'Owner',
          ownerEmail: 'o@example.com',
          invitedEmail: 'b@example.com',
          invitedEmailKey: encodeEmailRtdbKey('b@example.com'),
          role: 'viewer',
          status: 'pending',
          createdAt: now - 1000,
          expiresAt: now + 60000,
          updatedAt: now - 1000,
        },
      },
      {
        inv1: {
          id: 'inv1',
          projectId: 'p1',
          projectName: 'Site',
          ownerUid: 'u1',
          ownerName: 'Owner',
          ownerEmail: 'o@example.com',
          invitedEmail: 'collaborator@example.com',
          invitedEmailKey: emailKey,
          role: 'editor',
          status: 'accepted',
          createdAt: now - 2000,
          expiresAt: now + 60000,
          updatedAt: now - 500,
        },
      },
    ],
    { ownerUid: 'u1', projectId: 'p1' }
  );
  assert.equal(mergedOwnerInvites.length, 1);
  assert.equal(mergedOwnerInvites[0].status, 'accepted');

  const incoming = mergeIncomingInvitations(
    [
      {
        inv1: mergedOwnerInvites[0],
        inv2: {
          id: 'inv2',
          projectId: 'p2',
          projectName: 'Brand Site',
          ownerUid: 'u2',
          ownerName: 'Alice',
          ownerEmail: 'alice@example.com',
          invitedEmail: 'collaborator@example.com',
          invitedEmailKey: emailKey,
          role: 'viewer',
          status: 'pending',
          createdAt: now - 300,
          expiresAt: now + 60000,
          updatedAt: now - 300,
        },
      },
    ],
    { email: 'collaborator@example.com', uid: 'u3', now }
  );
  assert.deepEqual(
    incoming.map((i) => i.id),
    ['inv2']
  );

  const mergedLinks = mergeAndSortProjectAccessLinks(
    [
      {
        tok1: {
          token: 'tok1',
          ownerUid: 'u1',
          projectId: 'p1',
          projectName: 'Site',
          ownerName: 'Owner',
          defaultRole: 'viewer',
          enabled: true,
          expiresAt: null,
          createdAt: 100,
          updatedAt: 100,
        },
      },
      {
        tok1: {
          token: 'tok1',
          ownerUid: 'u1',
          projectId: 'p1',
          projectName: 'Site',
          ownerName: 'Owner',
          defaultRole: 'viewer',
          enabled: false,
          expiresAt: null,
          createdAt: 100,
          updatedAt: 200,
        },
      },
    ],
    { ownerUid: 'u1', projectId: 'p1' }
  );
  assert.equal(mergedLinks.length, 1);
  assert.equal(mergedLinks[0].enabled, false);

  const discoverHits = searchPublishedSiteSlugs(
    {
      bellara: { slug: 'bellara', siteTitle: 'Bellara Luxury Beauty', ownerName: 'Maya', updatedAt: 10 },
      'luxury-disabled': {
        slug: 'luxury-disabled',
        siteTitle: 'Luxury Blocked',
        status: 'disabled',
        updatedAt: 99,
      },
    },
    'luxury'
  );
  assert.deepEqual(
    discoverHits.map((h) => h.slug),
    ['bellara']
  );
});
