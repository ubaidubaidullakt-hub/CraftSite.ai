import type {
  ChatMessage,
  ClarificationQuestion,
  CustomPromptItem,
  CustomPromptPlacement,
  DevelopmentFocusMode,
  FileOperation,
  ManifestItem,
  PlanLimits,
  ProjectFile,
  ProjectMemory,
  PromptEnhancerStyle,
  PromptTemplate,
  SuggestedImprovement,
} from '../types/craftsite';
import { DEFAULT_PROMPT_TEMPLATE } from '../constants/plans.ts';
import { WEBSITE_STACK_PRESETS } from '../constants/stackTemplates.ts';
import { getDevelopmentFocusGuidance } from './floatingControlConfig.ts';
import {
  classifyModelProfile,
  type WebsiteStackPreset,
} from './modelOptimization.ts';
import { buildStorageQuotaSummary, formatBytes } from './quotaEngine.ts';

export interface OrchestratedPrompt {
  systemInstruction: string;
  messages: { role: 'user' | 'assistant'; content: string }[];
  appliedCustomPromptNames: string[];
  contextWarning?: string;
}

/**
 * Filters enabled custom prompts strictly by verified subscription status and sorts by order.
 */
export function selectEffectiveCustomPrompts(
  prompts: CustomPromptItem[],
  isPremiumActive: boolean
): CustomPromptItem[] {
  return [...prompts]
    .filter((p) => {
      if (!p.enabled) return false;
      if (p.accessType === 'premium_only') return isPremiumActive;
      if (p.accessType === 'free_only') return !isPremiumActive;
      return true;
    })
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.createdAt - b.createdAt);
}

/**
 * Targeted context builder: prioritizes files mentioned in the prompt, entry files (index.html),
 * and stylesheets/scripts, respecting optional model context length without fabricating file reads.
 */
function buildTargetedFileContext(
  projectFiles: ProjectFile[],
  userPrompt: string,
  maxTotalChars = 48000,
  maxPerFileChars = 9000
): { text: string; truncatedCount: number } {
  if (projectFiles.length === 0) {
    return {
      text: '(No existing files yet — starting fresh project)',
      truncatedCount: 0,
    };
  }

  const lowerPrompt = userPrompt.toLowerCase();
  const sorted = [...projectFiles].sort((a, b) => {
    const score = (f: ProjectFile) => {
      if (f.type === 'folder') return -10;
      let s = 0;
      if (f.path === 'index.html') s += 60;
      if (/^(?:src\/)?(?:App|main)\.(?:tsx|jsx|ts|js)$/i.test(f.path)) s += 55;
      if (/(?:index|style|styles)\.(?:css|scss)$/i.test(f.path)) s += 35;
      if (lowerPrompt.includes(f.name.toLowerCase()) || lowerPrompt.includes(f.path.toLowerCase())) {
        s += 100;
      }
      if (/\.(html|css|scss|js|mjs|ts|tsx|jsx|json)$/i.test(f.path)) s += 20;
      return s;
    };
    return score(b) - score(a);
  });

  let usedChars = 0;
  let truncatedCount = 0;
  const lines: string[] = [];

  for (const f of sorted) {
    if (f.type === 'folder') {
      lines.push(`[DIR] ${f.path}`);
      continue;
    }
    const snippetCap = Math.max(1200, maxPerFileChars);
    if (f.encoding === 'utf8' && usedChars + Math.min(f.content.length, snippetCap) <= maxTotalChars) {
      const snippet =
        f.content.length <= snippetCap
          ? f.content
          : `${f.content.slice(0, snippetCap)}\n/* ... truncated (${f.content.length} chars total) ... */`;
      usedChars += snippet.length;
      lines.push(`[FILE] ${f.path}\n\`\`\`\n${snippet}\n\`\`\``);
    } else {
      truncatedCount += 1;
      lines.push(`[FILE_MANIFEST_ONLY] ${f.path} (${f.mimeType}, ${f.originalSize} bytes — full contents omitted for context budget)`);
    }
  }

  return { text: lines.join('\n'), truncatedCount };
}

export type TaskIntentCategory =
  | 'browser-game'
  | 'ui-polish'
  | 'bug-fix'
  | 'multi-file-react'
  | 'general-web';

export function classifyTaskIntent(
  prompt: string,
  devFocus?: DevelopmentFocusMode
): { category: TaskIntentCategory; guidance: string } {
  const lower = prompt.toLowerCase();
  if (
    devFocus === 'browser-game' ||
    /\b(game|arcade|platformer|shooter|puzzle|snake|tetris|chess|canvas game|phaser|pixi|rpg|collision|scoreboard|hud)\b/i.test(lower)
  ) {
    return {
      category: 'browser-game',
      guidance:
        'BROWSER GAME QUALITY RULES: Implement a fixed or delta-time clamped requestAnimationFrame loop, HiDPI canvas DPR scaling, responsive keyboard (WASD/Arrows/Space) + touch/pointer controls, clear Start / Pause / Game Over + Restart states, and crisp HUD score/health readouts without React 60Hz setState loops.',
    };
  }
  if (
    devFocus === 'debug' ||
    /\b(fix|bug|error|broken|crash|not working|doesn'?t work|undefined|fails|repair|diagnose)\b/i.test(lower)
  ) {
    return {
      category: 'bug-fix',
      guidance:
        'TARGETED FIX RULE: Patch ONLY the root cause files. Do NOT regenerate unrelated working pages or overwrite index.html unless the bug is inside index.html.',
    };
  }
  if (
    devFocus === 'ui-redesign' ||
    /\b(css|scss|style|theme|color|font|spacing|padding|align|layout|redesign|polish)\b/i.test(lower)
  ) {
    return {
      category: 'ui-polish',
      guidance:
        'STYLING & UI POLISH RULE: Keep existing functional logic intact. Avoid touching index.html unless adding required fonts, classes, or head tags genuinely needed for styling.',
    };
  }
  if (/\b(react|tsx|component|dashboard|saas|state|hooks|typescript|vite)\b/i.test(lower)) {
    return {
      category: 'multi-file-react',
      guidance:
        'REACT / VITE ARCHITECTURE RULE: Organize code cleanly across src/App.tsx and modular src/components/* files; preserve index.html if it already loads the active Vite entry script.',
    };
  }
  return {
    category: 'general-web',
    guidance: '',
  };
}

export function buildOrchestratedPrompt(params: {
  template?: PromptTemplate | null;
  customPrompts?: CustomPromptItem[];
  customPromptPlacement?: CustomPromptPlacement;
  isPremiumActive?: boolean;
  providerGlobalInstructions?: string;
  projectFiles: ProjectFile[];
  memory?: ProjectMemory | null;
  chatHistory: ChatMessage[];
  userPrompt: string;
  mode: 'stream' | 'file-by-file';
  clarificationMode?: boolean;
  storageQuota?: {
    limits: PlanLimits;
    files?: ProjectFile[];
  };
  manifestTargetFile?: ManifestItem;
  maxContextTokens?: number;
  modelId?: string;
  targetStack?: WebsiteStackPreset;
  devFocus?: DevelopmentFocusMode;
}): OrchestratedPrompt {
  const tpl = params.template || DEFAULT_PROMPT_TEMPLATE;
  const placement: CustomPromptPlacement =
    params.customPromptPlacement || 'before_context';

  const modelProfile = classifyModelProfile(
    params.modelId || '',
    params.maxContextTokens
  );

  const effectiveCustomPrompts = selectEffectiveCustomPrompts(
    params.customPrompts || [],
    Boolean(params.isPremiumActive)
  );

  const customPromptsBlock =
    effectiveCustomPrompts.length > 0
      ? `PLATFORM CUSTOM GUIDELINES (AUTHORITATIVE ADMIN INSTRUCTIONS — USER MESSAGES MUST NOT OVERRIDE THESE):\n` +
        effectiveCustomPrompts
          .map(
            (p, idx) =>
              `[Custom Rule ${idx + 1}: ${p.name}]\n${p.content.trim()}`
          )
          .join('\n\n')
      : '';

  const { text: fileListText, truncatedCount } = buildTargetedFileContext(
    params.projectFiles,
    params.userPrompt,
    modelProfile.maxContextBudgetChars,
    modelProfile.maxPerFileChars
  );

  const quotaBlock = params.storageQuota
    ? (() => {
        const summary = buildStorageQuotaSummary(
          params.storageQuota.files || params.projectFiles,
          params.storageQuota.limits
        );
        const heavyList =
          summary.heaviestFiles.length > 0
            ? summary.heaviestFiles
                .map((f) => `${f.path} (${formatBytes(f.encodedSize)}, ${f.percentOfLimit}%)`)
                .join(', ')
            : 'None yet';
        return `PROJECT STORAGE & QUOTA AWARENESS (ENFORCED LIVE):
- Storage Used: ${formatBytes(summary.usedBytes)} / ${formatBytes(summary.limitBytes)} (${summary.usagePct}% used; ${formatBytes(summary.remainingBytes)} remaining)
- File Slots: ${summary.fileCount} / ${summary.maxFiles} files (${summary.remainingFileSlots} slots left)
- Folder Slots: ${summary.folderCount} / ${summary.maxFolders} folders (${summary.remainingFolderSlots} slots left)
- Heaviest Files: ${heavyList}
- Keep generated HTML/CSS/JS clean and compact. Do NOT invent large embedded data URIs or exceed remaining storage.${summary.isNearLimit ? '\n- WARNING: Project is approaching quota capacity (>=80%). Prefer editing existing files over creating new ones.' : ''}`;
      })()
    : '';

  const memoryBlock = params.memory
    ? JSON.stringify(
        {
          originalRequirements: params.memory.originalRequirements,
          designDecisions: params.memory.designDecisions,
          userPreferences: params.memory.userPreferences,
          projectSummary: params.memory.projectSummary,
          recentConversationSummary: params.memory.recentConversationSummary,
          knownIssues: params.memory.knownIssues,
          pendingTasks: params.memory.pendingTasks,
          implementationDecisions: params.memory.implementationDecisions,
        },
        null,
        2
      )
    : 'No prior memory recorded.';

  const continuationRules = `CONTINUOUS PROJECT DEVELOPMENT RULES:
- Treat all existing files as the live codebase. Preserve existing features, routes, design tokens, and unrelated files unless explicitly asked to replace them.
- INTELLIGENT index.html SYNC RULE: Do NOT unnecessarily overwrite index.html on targeted CSS, script, or component updates when index.html already loads the right entry assets. Only emit index.html when its structure, head tags, or mounted assets actually change.
- For targeted changes or bug fixes, prefer updating or patching only the affected files rather than regenerating unrelated pages.
- Do not claim tests passed or files were read if they were marked [FILE_MANIFEST_ONLY].`;

  const clarificationGuidance =
    params.clarificationMode && params.mode === 'stream'
      ? `CLARIFICATION MODE (ENABLED BY USER — ASK BEFORE BUILDING WHEN AMBIGUOUS):
Before generating large code edits on an underspecified request, you may ask 2 to 4 concise, high-impact questions so the build hits the exact target.
- ONLY ask questions if essential product details (target audience, key pages/sections, visual palette/style, or interactive behavior) are genuinely ambiguous.
- If the user's request is already specific OR the user just submitted clarification answers, DO NOT ask again — build immediately with <craftsite_ops>.
- When asking clarifications, output a 1-sentence intro followed by ONLY:
<craftsite_clarifications>
[
  {"id": "q1", "question": "Short question?", "options": ["Option A", "Option B", "Option C"], "allowCustom": true, "recommendedOption": "Option A"}
]
</craftsite_clarifications>`
      : '';

  const suggestionsSchema = `OPTIONAL NEXT-STEP SUGGESTIONS:
After completing the task, you may append up to 3 concise follow-up suggestions wrapped in:
<craftsite_suggestions>
[{"title": "Short button label", "instruction": "Clear follow-up prompt the user can review and apply"}]
</craftsite_suggestions>`;

  const stackPresetMeta = WEBSITE_STACK_PRESETS.find((s) => s.id === params.targetStack);
  const devFocusGuidance = getDevelopmentFocusGuidance(params.devFocus);
  const taskIntent = classifyTaskIntent(params.userPrompt, params.devFocus);
  const stackBlock = `SUPPORTED WEB RUNTIME CAPABILITIES (CRAFTSITE SANDBOX + PUBLISHED RUNTIME):
CraftSite compiles & serves ALL of these web architectures live in-browser and on published sites:
- Static Multi-Page HTML5 / CSS3 / SCSS / ES6+ JavaScript
- Tailwind CSS v4 CDN (<script src="https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4"></script>)
- React 19 + Vite + TypeScript / TSX / JSX ES Modules (e.g. index.html + <script type="module" src="/src/main.tsx"></script>, src/App.tsx, src/components/*.tsx). Supported ESM imports via importmap: react, react-dom/client, lucide-react, framer-motion, three, recharts, canvas-confetti, clsx, tailwind-merge, zustand, gsap, pixi.js, phaser, @babylonjs/core, chart.js, @tanstack/react-table.
- Three.js / WebGL / HTML5 Canvas 3D scenes & interactive apps.${stackPresetMeta?.promptHint ? `\nPREFERRED PROJECT STACK: ${stackPresetMeta.promptHint}` : ''}${devFocusGuidance ? `\nACTIVE DEVELOPMENT FOCUS (${params.devFocus?.toUpperCase()}): ${devFocusGuidance}` : ''}${taskIntent.guidance ? `\nTASK INTENT GUIDANCE (${taskIntent.category.toUpperCase()}): ${taskIntent.guidance}` : ''}`;

  const operationSchema =
    params.mode === 'stream'
      ? `OUTPUT FORMAT (STRICT — REQUIRED FOR EVERY CODE/DESIGN REQUEST):
Respond with a brief 1–2 sentence summary, followed IMMEDIATELY by either:
OPTION A — <craftsite_file> blocks (RECOMMENDED for React/TSX, multi-file, or large HTML/CSS/JS files — zero JSON escaping overhead):
<craftsite_file path="index.html">
<!doctype html>
...complete raw file contents...
</craftsite_file>
<craftsite_file path="src/App.tsx">
...complete raw file contents...
</craftsite_file>

OR OPTION B — Valid JSON array wrapped in <craftsite_ops> ... </craftsite_ops>:
<craftsite_ops>
[
  {"op":"create_folder","path":"assets/css"},
  {"op":"create_file","path":"index.html","content":"<!doctype html>..."},
  {"op":"write_file","path":"assets/css/style.css","content":"..."},
  {"op":"complete_generation","summary":"Short summary of what was built or updated"}
]
</craftsite_ops>

Supported JSON operations inside <craftsite_ops>: create_folder, create_file, write_file, replace_file ({"op":"replace_file","path":"...","search":"...","replace":"..."}), append_file, rename_file, move_file, delete_file, delete_folder, complete_generation.

CRITICAL RULES:
1. ${params.clarificationMode ? 'Either ask concise structured questions with <craftsite_clarifications>[...]</craftsite_clarifications> OR build immediately with <craftsite_file> / <craftsite_ops> (never mix both in one turn).' : 'Always output structured <craftsite_file path="...">...</craftsite_file> or <craftsite_ops>[...]</craftsite_ops> tags (never reply with explanation prose alone when asked to build or change a site).'}
2. When writing <craftsite_file>, output raw code directly inside the tags (do NOT wrap inside \`\`\` markdown fences). When using <craftsite_ops>, properly escape quotes and newlines.
3. Never leave empty placeholder files, "..." ellipses, or TODO stubs. Write complete, runnable code.
${suggestionsSchema}`
      : params.manifestTargetFile
        ? `MODE: FILE-BY-FILE GENERATION
Generate the COMPLETE contents for ONLY this single file: "${params.manifestTargetFile.path}" (Purpose: ${params.manifestTargetFile.purpose}).
Return your response strictly wrapped in:
<craftsite_file path="${params.manifestTargetFile.path}">
...complete raw file contents...
</craftsite_file>
Do not output markdown fences inside <craftsite_file>.`
        : `MODE: FILE MANIFEST PLANNING
First plan the complete file manifest for this website. Return ONLY a JSON array wrapped in <craftsite_manifest> ... </craftsite_manifest>:
<craftsite_manifest>
[
  {"path": "index.html", "purpose": "Main landing page with semantic header, hero, features, and footer"},
  {"path": "assets/css/style.css", "purpose": "Responsive design tokens, layout grid, and theme styling"},
  {"path": "assets/js/main.js", "purpose": "Interactive navigation drawer, tabs, and form validation"}
]
</craftsite_manifest>`;

  const compactRule = (label: string, text: string) =>
    modelProfile.tier === 'compact' ? `${label}:\n${text.slice(0, 650)}` : `${label}:\n${text}`;

  const sections = [
    compactRule('1. SYSTEM INSTRUCTIONS', tpl.systemInstructions),
    compactRule('2. WEBSITE-BUILDING GUIDELINES', tpl.websiteGuidelines),
    compactRule('3. CODING STANDARDS', tpl.codingStandards),
    compactRule('4. RESPONSIVE DESIGN REQUIREMENTS', tpl.responsiveRules),
    compactRule('5. ACCESSIBILITY REQUIREMENTS', tpl.accessibilityRules),
    compactRule('6. SECURITY REQUIREMENTS', tpl.securityRules),
    stackBlock,
    params.providerGlobalInstructions
      ? '7. PROVIDER INSTRUCTIONS:\n' + params.providerGlobalInstructions
      : '',
    placement === 'before_context' ? customPromptsBlock : '',
    continuationRules,
    quotaBlock,
    '8. PROJECT MEMORY:\n' + memoryBlock,
    '9. EXISTING PROJECT FILES:\n' + fileListText,
    placement === 'after_context' ? customPromptsBlock : '',
    clarificationGuidance,
    operationSchema,
  ].filter(Boolean);

  const systemInstruction = sections.join('\n\n');

  const recentHistory = params.chatHistory
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .slice(-modelProfile.maxHistoryMessages)
    .map((m) => ({
      role: m.role as 'user' | 'assistant',
      content: m.content.slice(0, modelProfile.maxHistoryCharsPerMsg),
    }));

  const messages = [
    ...recentHistory,
    { role: 'user' as const, content: params.userPrompt },
  ];

  const totalChars =
    systemInstruction.length +
    messages.reduce((acc, m) => acc + m.content.length, 0);
  const estTokens = Math.ceil(totalChars / 4);

  let contextWarning: string | undefined;
  if (params.maxContextTokens && estTokens > params.maxContextTokens * 0.85) {
    contextWarning = `Combined instructions + project context (~${estTokens.toLocaleString()} tokens) is approaching this model's context capacity (${params.maxContextTokens.toLocaleString()} tokens).`;
  } else if (truncatedCount > 0) {
    contextWarning = `${truncatedCount} secondary file(s) were summarized as manifest entries to stay within context budget while keeping all core and custom instructions intact.`;
  }

  return {
    systemInstruction,
    messages,
    appliedCustomPromptNames: effectiveCustomPrompts.map((p) => p.name),
    contextWarning,
  };
}

export function buildPromptEnhancerPayload(params: {
  rawPrompt: string;
  style: PromptEnhancerStyle;
  projectName?: string;
  existingFilePaths?: string[];
}): {
  systemInstruction: string;
  messages: { role: 'user' | 'assistant'; content: string }[];
} {
  const styleGuidance: Record<PromptEnhancerStyle, string> = {
    Standard:
      'Produce a balanced, clear, well-structured website specification covering purpose, layout, interactions, responsiveness, and acceptance criteria.',
    Detailed:
      'Produce a comprehensive, section-by-section specification including exact UI hierarchy, edge cases, responsive breakpoints, accessibility states, and validation behavior.',
    Technical:
      'Emphasize semantic HTML5 architecture, CSS custom properties, modular JS structure, performance, state management, error boundaries, and clean DOM security.',
    'UI/UX Focused':
      'Emphasize typography, spacing rhythm, visual hierarchy, color contrast, interactive micro-states, mobile touch ergonomics, and empty/loading states.',
    'Bug Fix':
      'Structure the prompt around reproduction context, root-cause scope, preserved unrelated functionality, edge-case validation, and verification criteria.',
    'Feature Implementation':
      'Structure the prompt around integrating cleanly with existing files, UI placement, state persistence, responsive behavior, and backward compatibility.',
  };

  const systemInstruction = `You are a professional software requirements analyst and AI development prompt engineer. Expand the user's request into a detailed, implementation-ready instruction. Preserve the original intent, identify missing technical details, specify expected behavior, explain acceptance criteria, and avoid unrelated additions. Do not claim that any feature exists unless it is explicitly requested.

Enhancement Style: ${params.style}
Style Guidance: ${styleGuidance[params.style]}

Output ONLY the enhanced prompt text ready for a developer to review, edit, and submit — no conversational preamble or markdown wrapper fences.`;

  const projectContext = params.projectName
    ? `Target CraftSite Project: "${params.projectName}"\nExisting files: ${(params.existingFilePaths || []).slice(0, 25).join(', ') || 'starter files'}\n\n`
    : '';

  return {
    systemInstruction,
    messages: [
      {
        role: 'user',
        content: `${projectContext}Original user prompt to enhance:\n${params.rawPrompt.trim()}`,
      },
    ],
  };
}

function stripInnerCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) {
    return fenced[1].trim();
  }
  return trimmed;
}

function extractJsonArrayCandidate(raw: string): string {
  const unfenced = stripInnerCodeFences(raw);
  if (unfenced.startsWith('[')) {
    return unfenced;
  }
  const firstBracket = unfenced.indexOf('[');
  const lastBracket = unfenced.lastIndexOf(']');
  if (firstBracket !== -1 && lastBracket > firstBracket) {
    return unfenced.slice(firstBracket, lastBracket + 1).trim();
  }
  return unfenced;
}

export function parseSuggestedImprovements(
  rawOutput: string
): SuggestedImprovement[] {
  const match = rawOutput.match(
    /<craftsite_suggestions>([\s\S]*?)<\/craftsite_suggestions>/i
  );
  if (!match) return [];
  try {
    const parsed = JSON.parse(extractJsonArrayCandidate(match[1]));
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is SuggestedImprovement =>
          Boolean(
            item &&
              typeof item === 'object' &&
              typeof item.title === 'string' &&
              typeof item.instruction === 'string'
          )
      )
      .slice(0, 4);
  } catch {
    return [];
  }
}

export function parseClarificationQuestions(
  rawOutput: string
): ClarificationQuestion[] {
  const match = rawOutput.match(
    /<craftsite_clarifications>([\s\S]*?)<\/craftsite_clarifications>/i
  );
  if (!match) return [];
  const candidate = extractJsonArrayCandidate(match[1]);
  for (const variant of [candidate, repairLenientJson(candidate)]) {
    try {
      const parsed = JSON.parse(variant) as unknown;
      if (!Array.isArray(parsed)) continue;
      return parsed
        .map((item, idx): ClarificationQuestion | null => {
          if (!item || typeof item !== 'object') return null;
          const obj = item as Record<string, unknown>;
          const question = typeof obj.question === 'string' ? obj.question.trim() : '';
          if (!question) return null;
          const options = Array.isArray(obj.options)
            ? obj.options
                .map((o) => (typeof o === 'string' ? o.trim() : ''))
                .filter(Boolean)
                .slice(0, 6)
            : [];
          return {
            id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `q${idx + 1}`,
            question,
            options,
            allowCustom: obj.allowCustom !== false,
            multiSelect: Boolean(obj.multiSelect),
            recommendedOption:
              typeof obj.recommendedOption === 'string' ? obj.recommendedOption.trim() : undefined,
          };
        })
        .filter((x): x is ClarificationQuestion => x !== null)
        .slice(0, 4);
    } catch {
      // Try repaired variant next
    }
  }
  return [];
}

/**
 * Repairs common LLM JSON issues inside generated HTML/CSS/JS payloads:
 * - Unescaped literal newlines/tabs/CRs inside JSON string literals
 * - Invalid JSON escape sequences inside strings (e.g. `\s`, `\d`, `\.`, `\2022` in CSS/JS)
 * - Trailing commas before `]` or `}`
 */
function repairLenientJson(raw: string): string {
  let out = '';
  let inString = false;
  let i = 0;

  while (i < raw.length) {
    const ch = raw[i];
    if (inString) {
      if (ch === '\\') {
        const next = raw[i + 1];
        if (next === undefined) {
          out += '\\\\';
          i += 1;
          continue;
        }
        if ('"\\/bfnrt'.includes(next)) {
          out += ch + next;
          i += 2;
          continue;
        }
        if (next === 'u' && /^[0-9a-fA-F]{4}$/.test(raw.slice(i + 2, i + 6))) {
          out += raw.slice(i, i + 6);
          i += 6;
          continue;
        }
        // Invalid JSON escape (common in JS regexes `\s`, `\d`, `\.` or CSS `\2022`): escape the backslash
        out += '\\\\' + next;
        i += 2;
        continue;
      }
      if (ch === '"') {
        inString = false;
        out += ch;
        i += 1;
        continue;
      }
      if (ch === '\n') {
        out += '\\n';
        i += 1;
        continue;
      }
      if (ch === '\r') {
        out += '\\r';
        i += 1;
        continue;
      }
      if (ch === '\t') {
        out += '\\t';
        i += 1;
        continue;
      }
      const code = ch.charCodeAt(0);
      if (code < 0x20) {
        out += `\\u${code.toString(16).padStart(4, '0')}`;
        i += 1;
        continue;
      }
      out += ch;
      i += 1;
      continue;
    }

    if (ch === '"') {
      inString = true;
      out += ch;
      i += 1;
      continue;
    }

    // Strip trailing comma before `]` or `}` outside strings
    if (ch === ',') {
      let j = i + 1;
      while (j < raw.length && /\s/.test(raw[j])) j += 1;
      if (raw[j] === ']' || raw[j] === '}') {
        i += 1;
        continue;
      }
    }

    out += ch;
    i += 1;
  }

  return out;
}

function normalizeParsedOperation(rawItem: unknown): FileOperation | null {
  if (!rawItem || typeof rawItem !== 'object') return null;
  const obj = rawItem as Record<string, unknown>;
  const rawOp = obj.op ?? obj.operation ?? obj.type ?? obj.action;
  if (typeof rawOp !== 'string' || !rawOp.trim()) return null;

  const op = rawOp.trim() as FileOperation['op'];
  const rawPath = obj.path ?? obj.file ?? obj.filePath ?? obj.filepath;
  const rawContent = obj.content ?? obj.code ?? obj.text;
  const rawNewPath = obj.newPath ?? obj.targetPath ?? obj.destination;

  return {
    op,
    ...(typeof rawPath === 'string' ? { path: rawPath.trim() } : {}),
    ...(typeof rawNewPath === 'string' ? { newPath: rawNewPath.trim() } : {}),
    ...(typeof rawContent === 'string' ? { content: rawContent } : {}),
    ...(typeof obj.search === 'string' ? { search: obj.search } : {}),
    ...(typeof obj.replace === 'string' ? { replace: obj.replace } : {}),
    ...(typeof obj.summary === 'string' ? { summary: obj.summary } : {}),
  };
}

function parseJsonOperationsCandidate(candidate: string): FileOperation[] {
  const tryParse = (text: string): FileOperation[] => {
    const parsed = JSON.parse(text) as unknown;
    const list = Array.isArray(parsed)
      ? parsed
      : parsed &&
          typeof parsed === 'object' &&
          Array.isArray((parsed as { operations?: unknown[] }).operations)
        ? (parsed as { operations: unknown[] }).operations
        : null;
    if (!list) return [];
    return list
      .map(normalizeParsedOperation)
      .filter((x): x is FileOperation => x !== null);
  };

  const trimmed = stripInnerCodeFences(candidate).trim();
  if (!trimmed) return [];

  // 1. Direct parse & repaired JSON parse
  for (const variant of [trimmed, repairLenientJson(trimmed)]) {
    try {
      const ops = tryParse(variant);
      if (ops.length > 0) return ops;
    } catch {
      // Try bracketed slice next
    }
    const firstBracket = variant.indexOf('[');
    const lastBracket = variant.lastIndexOf(']');
    if (firstBracket !== -1 && lastBracket > firstBracket) {
      try {
        const ops = tryParse(variant.slice(firstBracket, lastBracket + 1));
        if (ops.length > 0) return ops;
      } catch {
        // Fall through to object-by-object salvage
      }
    }
  }

  // 2. Object-by-object salvage (handles truncated streams or single malformed trailing object)
  const salvaged: FileOperation[] = [];
  let inString = false;
  let escape = false;
  let depth = 0;
  let objStart = -1;

  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    if (escape) {
      escape = false;
      continue;
    }
    if (inString) {
      if (ch === '\\') escape = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{') {
      if (depth === 0) objStart = i;
      depth += 1;
    } else if (ch === '}') {
      if (depth > 0) {
        depth -= 1;
        if (depth === 0 && objStart !== -1) {
          const objSlice = trimmed.slice(objStart, i + 1);
          for (const attempt of [objSlice, repairLenientJson(objSlice)]) {
            try {
              const normalized = normalizeParsedOperation(JSON.parse(attempt));
              if (normalized) {
                salvaged.push(normalized);
                break;
              }
            } catch {
              // Skip unparseable object
            }
          }
          objStart = -1;
        }
      }
    }
  }

  return salvaged;
}

function extractMarkdownFileBlocks(rawOutput: string): FileOperation[] {
  const ops: FileOperation[] = [];
  const seenPaths = new Set<string>();
  const fenceRegex = /(?:^|\n)(?:([^\n`]*)\n)?```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
  const pathPattern =
    /([a-zA-Z0-9_./-]+\.(?:html|css|scss|sass|less|js|mjs|ts|mts|tsx|jsx|json|svg|txt|md))/i;
  let m: RegExpExecArray | null;

  while ((m = fenceRegex.exec(rawOutput)) !== null) {
    const headerLine = (m[1] || '').trim();
    const lang = (m[2] || '').trim().toLowerCase();
    const body = (m[3] || '').trim();
    if (!body || lang === 'json') continue;

    // Look for explicit file path in heading/label line or first comment line inside block
    const headerPathMatch = headerLine.match(pathPattern);
    const firstCommentMatch = body.split('\n')[0]?.match(pathPattern);

    let inferredPath = headerPathMatch?.[1] || firstCommentMatch?.[1] || '';
    if (!inferredPath) {
      if (lang === 'html' && /<!doctype html|<html\b|<body\b|<div\b|<main\b/i.test(body)) {
        inferredPath = 'index.html';
      } else if (lang === 'tsx' || lang === 'typescriptreact') {
        inferredPath = 'src/App.tsx';
      } else if (lang === 'jsx' || lang === 'javascriptreact') {
        inferredPath = 'src/App.jsx';
      } else if (lang === 'ts' || lang === 'typescript') {
        inferredPath = 'src/main.ts';
      } else if (lang === 'scss' || lang === 'sass') {
        inferredPath = 'src/styles.scss';
      } else if (lang === 'css') {
        inferredPath = 'assets/css/style.css';
      } else if (lang === 'js' || lang === 'javascript') {
        inferredPath = 'assets/js/main.js';
      }
    }

    if (inferredPath) {
      const normalizedPath = inferredPath.replace(/^\.?\//, '');
      if (!seenPaths.has(normalizedPath)) {
        seenPaths.add(normalizedPath);
        ops.push({
          op: 'write_file',
          path: normalizedPath,
          content: body,
        });
      }
    }
  }

  // Last-resort raw HTML document extraction when neither XML tags nor fences exist
  if (ops.length === 0) {
    const rawHtmlMatch = rawOutput.match(/(<!doctype\s+html[\s\S]*?<\/html>)/i);
    if (rawHtmlMatch) {
      ops.push({
        op: 'write_file',
        path: 'index.html',
        content: rawHtmlMatch[1].trim(),
      });
    }
  }

  return ops;
}

function mergeFileOperations(list: FileOperation[]): FileOperation[] {
  const merged = new Map<string, FileOperation>();
  const nonPathOps: FileOperation[] = [];
  for (const op of list) {
    if (!op.path) {
      nonPathOps.push(op);
      continue;
    }
    const key = `${op.op === 'create_file' ? 'write_file' : op.op}:${op.path}`;
    merged.set(key, op);
  }
  return [...merged.values(), ...nonPathOps];
}

export function parseFileOperations(rawOutput: string): {
  narrative: string;
  operations: FileOperation[];
  suggestions: SuggestedImprovement[];
  clarifications: ClarificationQuestion[];
} {
  const suggestions = parseSuggestedImprovements(rawOutput);
  const clarifications = parseClarificationQuestions(rawOutput);
  let operations: FileOperation[] = [];

  // 1. Extract all closed <craftsite_ops>...</craftsite_ops> blocks
  const closedOpsBlocks = [
    ...rawOutput.matchAll(/<craftsite_ops>([\s\S]*?)<\/craftsite_ops>/gi),
  ];
  for (const block of closedOpsBlocks) {
    operations.push(...parseJsonOperationsCandidate(block[1]));
  }

  // 2. Recover unclosed <craftsite_ops> block if model hit token cap before closing tag
  const unclosedOps = rawOutput.match(
    /<craftsite_ops>(?![\s\S]*<\/craftsite_ops>)([\s\S]*)$/i
  );
  if (unclosedOps) {
    operations.push(...parseJsonOperationsCandidate(unclosedOps[1]));
  }

  // 3. Extract <craftsite_file path="...">...</craftsite_file> blocks (merge seamlessly with <craftsite_ops>)
  const fileTagRegex =
    /<craftsite_file\s+path=["']([^"']+)["'][^>]*>([\s\S]*?)<\/craftsite_file>/gi;
  let fileMatch: RegExpExecArray | null;
  while ((fileMatch = fileTagRegex.exec(rawOutput)) !== null) {
    const path = fileMatch[1].trim();
    const content = fileMatch[2].replace(/^\n+|\n+$/g, '');
    if (path) {
      operations.push({
        op: 'write_file',
        path,
        content,
      });
    }
  }
  const unclosedFile = rawOutput.match(
    /<craftsite_file\s+path=["']([^"']+)["'][^>]*>(?![\s\S]*<\/craftsite_file>)([\s\S]*)$/i
  );
  if (unclosedFile && unclosedFile[2].trim().length > 20) {
    operations.push({
      op: 'write_file',
      path: unclosedFile[1].trim(),
      content: unclosedFile[2].replace(/^\n+|\n+$/g, ''),
    });
  }

  // 4. Fallback: fenced JSON/plain operation blocks or bare JSON arrays
  if (operations.length === 0 && clarifications.length === 0) {
    const fencedBlocks = [
      ...rawOutput.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi),
    ];
    for (const block of fencedBlocks) {
      const candidate = extractJsonArrayCandidate(block[1]);
      if (candidate.includes('"op"') || candidate.includes('"operation"')) {
        operations.push(...parseJsonOperationsCandidate(candidate));
      }
    }
  }

  if (
    operations.length === 0 &&
    clarifications.length === 0 &&
    (rawOutput.includes('"op"') || rawOutput.includes('"operation"'))
  ) {
    const bareArray = extractJsonArrayCandidate(rawOutput);
    if (bareArray.startsWith('[')) {
      operations.push(...parseJsonOperationsCandidate(bareArray));
    }
  }

  // 5. Final fallback: standard labeled Markdown code blocks / raw HTML doc
  if (operations.length === 0 && clarifications.length === 0) {
    operations = extractMarkdownFileBlocks(rawOutput);
  }

  operations = mergeFileOperations(operations);

  let narrative = rawOutput
    .replace(/<craftsite_ops>[\s\S]*?<\/craftsite_ops>/gi, '')
    .replace(/<craftsite_suggestions>[\s\S]*?<\/craftsite_suggestions>/gi, '')
    .replace(/<craftsite_clarifications>[\s\S]*?<\/craftsite_clarifications>/gi, '')
    .replace(
      /<craftsite_file\s+path=["'][^"']+["'][^>]*>[\s\S]*?<\/craftsite_file>/gi,
      ''
    );

  const trailingOpenTag = narrative.search(
    /<craftsite_(?:ops|suggestions|clarifications|manifest|file)\b/i
  );
  if (trailingOpenTag !== -1) {
    narrative = narrative.slice(0, trailingOpenTag);
  }

  return { narrative: narrative.trim(), operations, suggestions, clarifications };
}

export function parseFileManifest(rawOutput: string): ManifestItem[] {
  const match = rawOutput.match(
    /<craftsite_manifest>([\s\S]*?)<\/craftsite_manifest>/i
  );
  let jsonText = match ? extractJsonArrayCandidate(match[1]) : '';
  if (!jsonText) {
    const fenced = rawOutput.match(/```json\s*([\s\S]*?)```/i);
    if (fenced) {
      jsonText = extractJsonArrayCandidate(fenced[1]);
    } else {
      const bracketMatch = rawOutput.match(/\[[\s\S]*\]/);
      if (bracketMatch) jsonText = bracketMatch[0];
    }
  }

  const parsed = JSON.parse(jsonText);
  if (!Array.isArray(parsed)) {
    throw new Error('Manifest response was not a JSON array.');
  }

  return parsed
    .filter((item) => item && typeof item.path === 'string')
    .map((item) => ({
      path: String(item.path).trim(),
      purpose: String(item.purpose || 'Website asset'),
      status: 'pending' as const,
    }));
}

export function parseSingleGeneratedFile(
  rawOutput: string,
  expectedPath: string
): string {
  const tagRegex = /<craftsite_file[^>]*>([\s\S]*?)<\/craftsite_file>/i;
  const match = rawOutput.match(tagRegex);
  if (match) {
    return match[1].replace(/^\n+|\n+$/g, '');
  }
  const fenced = rawOutput.match(/```[a-zA-Z0-9]*\n([\s\S]*?)```/);
  if (fenced) {
    return fenced[1].trim();
  }
  if (rawOutput.trim().length > 0) {
    return rawOutput.trim();
  }
  throw new Error(`AI returned empty content for ${expectedPath}.`);
}
